"""
Backend tests for POST /api/debug/simulate-rtdn (Option 3: whitelist-scoped
debug RTDN simulator) + regression on POST /api/premium/rtdn.

Gating strategy:
- Class TestGatingDisabled runs FIRST and expects .env's IRONLOCK_DEBUG_TOKEN
  to be empty (production default).
- Class TestSimulatorEnabled uses a session-scoped module fixture to flip
  IRONLOCK_DEBUG_TOKEN=super-secret-abc in /app/backend/.env, restart
  the backend, and always revert at teardown (even on failure).
"""

import base64
import json
import os
import re
import subprocess
import time
import uuid

import pymongo
import pytest
import requests

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL", "https://focus-vault-15.preview.emergentagent.com"
).rstrip("/")
ENV_PATH = "/app/backend/.env"
DEBUG_TOKEN = "super-secret-abc"
MONGO_URL = "mongodb://localhost:27017"
DB_NAME = "ironlock_db"


# ------------------------- helpers ----------------------------------
def _read_env():
    with open(ENV_PATH, "r") as f:
        return f.read()


def _write_env(content: str):
    with open(ENV_PATH, "w") as f:
        f.write(content)


def _set_env_key(key: str, value: str):
    """Set/replace KEY=value in .env. Creates the key if missing."""
    content = _read_env()
    pattern = re.compile(rf"^{re.escape(key)}=.*$", re.MULTILINE)
    if pattern.search(content):
        content = pattern.sub(f"{key}={value}", content)
    else:
        if not content.endswith("\n"):
            content += "\n"
        content += f"{key}={value}\n"
    _write_env(content)


def _restart_backend():
    subprocess.run(
        ["sudo", "supervisorctl", "restart", "backend"],
        check=False,
        capture_output=True,
    )
    # wait for backend to come back
    deadline = time.time() + 30
    while time.time() < deadline:
        try:
            r = requests.get(f"{BASE_URL}/api/", timeout=3)
            if r.status_code == 200:
                return
        except Exception:
            pass
        time.sleep(0.5)
    raise RuntimeError("Backend did not come back up after restart")


@pytest.fixture(scope="session")
def mongo_db():
    client = pymongo.MongoClient(MONGO_URL, serverSelectionTimeoutMS=3000)
    yield client[DB_NAME]
    client.close()


@pytest.fixture(scope="session")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


# ===================================================================
#  PHASE 1 — GATING DISABLED (production default)
# ===================================================================
class TestGatingDisabled:
    """IRONLOCK_DEBUG_TOKEN is empty by default → endpoint must 404."""

    def test_env_default_is_empty(self):
        content = _read_env()
        m = re.search(r"^IRONLOCK_DEBUG_TOKEN=(.*)$", content, re.MULTILINE)
        assert m is not None, "IRONLOCK_DEBUG_TOKEN key missing from .env"
        assert m.group(1).strip() == "", "IRONLOCK_DEBUG_TOKEN must start empty"

    def test_404_when_kind_test(self, api):
        r = api.post(f"{BASE_URL}/api/debug/simulate-rtdn", json={"kind": "test"})
        assert r.status_code == 404, r.text

    def test_404_when_kind_subscription(self, api):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={
                "kind": "subscription",
                "notification_type": 4,
                "product_id": "ironlock_monthly",
                "purchase_token": "sim-tok-xyz",
                "device_id": "sim-off",
            },
        )
        assert r.status_code == 404, r.text

    def test_404_no_body(self, api):
        r = api.post(f"{BASE_URL}/api/debug/simulate-rtdn")
        # FastAPI will 422 on missing body BEFORE the 404 branch fires
        # because Pydantic validation happens first. Accept 404 or 422.
        assert r.status_code in (404, 422), r.text

    def test_404_even_with_bearer(self, api):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={"kind": "test"},
            headers={"Authorization": f"Bearer anything"},
        )
        assert r.status_code == 404, r.text


# ===================================================================
#  PHASE 2 — SIMULATOR ENABLED
# ===================================================================
@pytest.fixture(scope="class")
def enabled_simulator(mongo_db):
    """Enable IRONLOCK_DEBUG_TOKEN, restart backend, and always revert."""
    original = _read_env()
    try:
        _set_env_key("IRONLOCK_DEBUG_TOKEN", DEBUG_TOKEN)
        _restart_backend()
        # Cleanup any stale simulated data
        mongo_db.premium_users.delete_many(
            {"$or": [{"device_id": {"$regex": "^(sim-|test-)"}}, {"simulated": True}]}
        )
        mongo_db.rtdn_events.delete_many({"source": "debug"})
        yield DEBUG_TOKEN
    finally:
        _write_env(original)
        _restart_backend()


def _auth(token: str):
    return {"Authorization": f"Bearer {token}"}


class TestSimulatorAuth:
    def test_missing_auth_401(self, api, enabled_simulator):
        r = api.post(f"{BASE_URL}/api/debug/simulate-rtdn", json={"kind": "test"})
        assert r.status_code == 401, r.text
        assert "debug token" in r.json().get("detail", "").lower()

    def test_wrong_bearer_401(self, api, enabled_simulator):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={"kind": "test"},
            headers=_auth("wrong-token"),
        )
        assert r.status_code == 401, r.text

    def test_empty_bearer_401(self, api, enabled_simulator):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={"kind": "test"},
            headers={"Authorization": "Bearer "},
        )
        assert r.status_code == 401, r.text

    def test_whitespace_bearer_401(self, api, enabled_simulator):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={"kind": "test"},
            headers={"Authorization": "Bearer    "},
        )
        assert r.status_code == 401, r.text

    def test_correct_bearer_test_kind_200(self, api, enabled_simulator):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={"kind": "test"},
            headers=_auth(DEBUG_TOKEN),
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["ok"] is True
        assert body["handler_response"]["handled"] == "test"
        assert "audit_id" in body


class TestPrefixWhitelist:
    def test_real_uuid_400(self, api, enabled_simulator):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={
                "kind": "subscription",
                "notification_type": 4,
                "product_id": "ironlock_monthly",
                "purchase_token": "tok-uuid-1",
                "device_id": "f47e5c3e-54cf-4075-9d4d-c57103ecfebf",
            },
            headers=_auth(DEBUG_TOKEN),
        )
        assert r.status_code == 400, r.text
        detail = r.json().get("detail", "")
        assert "sim-" in detail and "test-" in detail

    def test_arbitrary_prefix_400(self, api, enabled_simulator):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={
                "kind": "subscription",
                "notification_type": 4,
                "product_id": "ironlock_monthly",
                "purchase_token": "tok-alice",
                "device_id": "alice-123",
            },
            headers=_auth(DEBUG_TOKEN),
        )
        assert r.status_code == 400, r.text

    def test_sim_prefix_ok(self, api, enabled_simulator):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={
                "kind": "subscription",
                "notification_type": 4,
                "product_id": "ironlock_monthly",
                "purchase_token": f"sim-tok-{uuid.uuid4()}",
                "device_id": "sim-alice-prefix",
            },
            headers=_auth(DEBUG_TOKEN),
        )
        assert r.status_code == 200, r.text

    def test_test_prefix_ok(self, api, enabled_simulator):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={
                "kind": "subscription",
                "notification_type": 4,
                "product_id": "ironlock_monthly",
                "purchase_token": f"sim-tok-{uuid.uuid4()}",
                "device_id": "test-bob-prefix",
            },
            headers=_auth(DEBUG_TOKEN),
        )
        assert r.status_code == 200, r.text

    def test_test_kind_no_device_needed(self, api, enabled_simulator):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={"kind": "test"},
            headers=_auth(DEBUG_TOKEN),
        )
        assert r.status_code == 200, r.text


class TestRequiredFields:
    def _post(self, api, body):
        return api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json=body,
            headers=_auth(DEBUG_TOKEN),
        )

    def test_missing_product_id_400(self, api, enabled_simulator):
        r = self._post(
            api,
            {
                "kind": "subscription",
                "notification_type": 4,
                "purchase_token": "sim-tok-a",
                "device_id": "sim-req-1",
            },
        )
        assert r.status_code == 400, r.text

    def test_missing_purchase_token_400(self, api, enabled_simulator):
        r = self._post(
            api,
            {
                "kind": "subscription",
                "notification_type": 4,
                "product_id": "ironlock_monthly",
                "device_id": "sim-req-2",
            },
        )
        assert r.status_code == 400, r.text

    def test_missing_notification_type_400(self, api, enabled_simulator):
        r = self._post(
            api,
            {
                "kind": "subscription",
                "product_id": "ironlock_monthly",
                "purchase_token": "sim-tok-b",
                "device_id": "sim-req-3",
            },
        )
        assert r.status_code == 400, r.text

    def test_unknown_product_id_400(self, api, enabled_simulator):
        r = self._post(
            api,
            {
                "kind": "subscription",
                "notification_type": 4,
                "product_id": "unknown_sku",
                "purchase_token": "sim-tok-c",
                "device_id": "sim-req-4",
            },
        )
        assert r.status_code == 400, r.text
        assert "unknown_sku" in r.json().get("detail", "").lower() or "unknown" in r.json().get("detail", "").lower()

    def test_invalid_kind_400(self, api, enabled_simulator):
        r = self._post(api, {"kind": "bogus"})
        assert r.status_code == 400, r.text


# --- Subscription lifecycle ----------------------------------------
LIFECYCLE_DEVICE = "sim-lifecycle-test"
LIFECYCLE_TOKEN = "sim-tok-lifecycle-1"
LIFECYCLE_PRODUCT = "ironlock_monthly"


def _run_sub_step(api, notification_type):
    body = {
        "kind": "subscription",
        "notification_type": notification_type,
        "product_id": LIFECYCLE_PRODUCT,
        "purchase_token": LIFECYCLE_TOKEN,
        "device_id": LIFECYCLE_DEVICE,
        "seed_purchase": True,
    }
    r = api.post(
        f"{BASE_URL}/api/debug/simulate-rtdn",
        json=body,
        headers=_auth(DEBUG_TOKEN),
    )
    return r


class TestSubscriptionLifecycle:
    """Sequential steps — pytest orders methods in file order within class."""

    @pytest.mark.dependency(name="purchased")
    def test_01_purchased(self, api, enabled_simulator, mongo_db):
        r = _run_sub_step(api, 4)  # SUBSCRIPTION_PURCHASED
        assert r.status_code == 200, r.text
        state = r.json()["premium_state_after"]
        assert state["status"] == "active"
        assert state["simulated"] is True
        assert state["tier"] == "monthly"

    def test_02_in_grace_period(self, api, enabled_simulator):
        r = _run_sub_step(api, 6)  # IN_GRACE_PERIOD
        assert r.status_code == 200, r.text
        assert r.json()["premium_state_after"]["status"] == "grace"

    def test_03_on_hold(self, api, enabled_simulator):
        r = _run_sub_step(api, 5)  # ON_HOLD
        assert r.status_code == 200, r.text
        assert r.json()["premium_state_after"]["status"] == "on_hold"

    def test_04_recovered(self, api, enabled_simulator):
        r = _run_sub_step(api, 1)  # RECOVERED
        assert r.status_code == 200, r.text
        assert r.json()["premium_state_after"]["status"] == "active"

    def test_05_canceled(self, api, enabled_simulator):
        r = _run_sub_step(api, 3)  # CANCELED
        assert r.status_code == 200, r.text
        assert r.json()["premium_state_after"]["status"] == "canceled"

    def test_06_paused(self, api, enabled_simulator):
        r = _run_sub_step(api, 10)  # PAUSED
        assert r.status_code == 200, r.text
        assert r.json()["premium_state_after"]["status"] == "paused"

    def test_07_expired(self, api, enabled_simulator):
        r = _run_sub_step(api, 13)  # EXPIRED
        assert r.status_code == 200, r.text
        assert r.json()["premium_state_after"]["status"] == "expired"

    def test_08_revoked(self, api, enabled_simulator):
        r = _run_sub_step(api, 12)  # REVOKED
        assert r.status_code == 200, r.text
        assert r.json()["premium_state_after"]["status"] == "revoked"


class TestOneTimeProduct:
    def test_lifetime_purchased(self, api, enabled_simulator, mongo_db):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={
                "kind": "one_time",
                "notification_type": 1,  # PURCHASED
                "product_id": "ironlock_lifetime",
                "purchase_token": "sim-tok-lifetime-1",
                "device_id": "sim-lifetime-test",
            },
            headers=_auth(DEBUG_TOKEN),
        )
        assert r.status_code == 200, r.text
        state = r.json()["premium_state_after"]
        assert state["status"] == "lifetime"
        assert state["simulated"] is True

    def test_lifetime_canceled(self, api, enabled_simulator):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={
                "kind": "one_time",
                "notification_type": 2,  # CANCELED
                "product_id": "ironlock_lifetime",
                "purchase_token": "sim-tok-lifetime-1",
                "device_id": "sim-lifetime-test",
            },
            headers=_auth(DEBUG_TOKEN),
        )
        assert r.status_code == 200, r.text
        state = r.json()["premium_state_after"]
        assert state["status"] == "revoked"
        assert state["simulated"] is True


class TestAuditTrail:
    def test_audit_document_created(self, api, enabled_simulator, mongo_db):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={"kind": "test"},
            headers=_auth(DEBUG_TOKEN),
        )
        assert r.status_code == 200, r.text
        audit_id = r.json()["audit_id"]
        doc = mongo_db.rtdn_events.find_one({"id": audit_id})
        assert doc is not None, "audit doc missing in db.rtdn_events"
        assert doc.get("source") == "debug"
        assert "payload" in doc

    def test_audit_for_subscription_matches_payload(self, api, enabled_simulator, mongo_db):
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={
                "kind": "subscription",
                "notification_type": 4,
                "product_id": "ironlock_monthly",
                "purchase_token": "sim-tok-audit-1",
                "device_id": "sim-audit-1",
            },
            headers=_auth(DEBUG_TOKEN),
        )
        assert r.status_code == 200, r.text
        audit_id = r.json()["audit_id"]
        doc = mongo_db.rtdn_events.find_one({"id": audit_id})
        assert doc is not None
        assert doc["source"] == "debug"
        payload = doc.get("payload", {})
        assert payload.get("subscriptionNotification", {}).get("subscriptionId") == "ironlock_monthly"
        assert payload.get("subscriptionNotification", {}).get("purchaseToken") == "sim-tok-audit-1"


class TestDualDeviceConflict:
    def test_token_bound_to_second_device_returns_409(self, api, enabled_simulator):
        # 1. Bind token to sim-a
        r1 = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={
                "kind": "subscription",
                "notification_type": 4,
                "product_id": "ironlock_monthly",
                "purchase_token": "sim-tok-x-conflict",
                "device_id": "sim-a-conflict",
            },
            headers=_auth(DEBUG_TOKEN),
        )
        assert r1.status_code == 200, r1.text

        # 2. Try same token on sim-b → must 409
        r2 = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={
                "kind": "subscription",
                "notification_type": 4,
                "product_id": "ironlock_monthly",
                "purchase_token": "sim-tok-x-conflict",
                "device_id": "sim-b-conflict",
            },
            headers=_auth(DEBUG_TOKEN),
        )
        assert r2.status_code == 409, r2.text


class TestRealRTDNRegression:
    """Refactor to shared _process_rtdn_notification must not break the real
    webhook. PUBSUB_VERIFY_TOKENS=false in current .env allows unauth calls."""

    def test_test_notification_envelope(self, api, enabled_simulator):
        # Build a real Pub/Sub envelope with base64-encoded testNotification.
        inner = json.dumps({"testNotification": {"version": "1.0"}}).encode("utf-8")
        envelope = {
            "message": {
                "data": base64.b64encode(inner).decode("ascii"),
                "messageId": f"test-{uuid.uuid4()}",
                "publishTime": "2026-01-01T00:00:00Z",
            },
            "subscription": "projects/x/subscriptions/y",
        }
        r = api.post(f"{BASE_URL}/api/premium/rtdn", json=envelope)
        assert r.status_code == 200, r.text
        assert r.json().get("handled") == "test"

    def test_subscription_notification_envelope(self, api, enabled_simulator):
        inner = json.dumps({
            "version": "1.0",
            "packageName": "com.ironlock.app",
            "eventTimeMillis": "1704067200000",
            "subscriptionNotification": {
                "version": "1.0",
                "notificationType": 4,
                "purchaseToken": "regression-real-token-1",
                "subscriptionId": "ironlock_monthly",
            },
        }).encode("utf-8")
        envelope = {
            "message": {
                "data": base64.b64encode(inner).decode("ascii"),
                "messageId": f"reg-{uuid.uuid4()}",
                "publishTime": "2026-01-01T00:00:00Z",
            },
            "subscription": "projects/x/subscriptions/y",
        }
        r = api.post(f"{BASE_URL}/api/premium/rtdn", json=envelope)
        assert r.status_code == 200, r.text
        handled = r.json().get("handled", "")
        # For a new purchase_token that doesn't exist in premium_users,
        # the shared helper logs a pending order and returns the type name.
        assert handled in ("SUBSCRIPTION_PURCHASED", "UNKNOWN(4)")

    def test_empty_envelope_returns_ignored(self, api, enabled_simulator):
        r = api.post(f"{BASE_URL}/api/premium/rtdn", json={})
        assert r.status_code == 200, r.text
        assert r.json().get("ignored") == "empty"


class TestPremiumStatusOnSimulatedDevice:
    """Full loop: simulate purchase → register device → get token →
    /premium/status returns active=true. Then revoke → active=false."""

    def test_full_loop(self, api, enabled_simulator, mongo_db):
        device_id = "sim-alice-status"
        purchase_token = "sim-tok-alice-status"

        # 1) PURCHASED
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={
                "kind": "subscription",
                "notification_type": 4,
                "product_id": "ironlock_monthly",
                "purchase_token": purchase_token,
                "device_id": device_id,
            },
            headers=_auth(DEBUG_TOKEN),
        )
        assert r.status_code == 200, r.text

        # 2) Register device to get bearer token
        reg = api.post(
            f"{BASE_URL}/api/devices/register",
            json={"device_id": device_id, "platform": "android"},
        )
        assert reg.status_code == 200, reg.text
        device_token = reg.json().get("device_token")
        assert device_token, reg.text

        # 3) /premium/status → active
        st = api.get(
            f"{BASE_URL}/api/premium/status?device_id={device_id}",
            headers=_auth(device_token),
        )
        assert st.status_code == 200, st.text
        body = st.json()
        assert body.get("active") is True
        assert body.get("tier") == "monthly"
        assert body.get("status") == "active"

        # 4) REVOKED
        r2 = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={
                "kind": "subscription",
                "notification_type": 12,  # REVOKED
                "product_id": "ironlock_monthly",
                "purchase_token": purchase_token,
                "device_id": device_id,
            },
            headers=_auth(DEBUG_TOKEN),
        )
        assert r2.status_code == 200, r2.text

        st2 = api.get(
            f"{BASE_URL}/api/premium/status?device_id={device_id}",
            headers=_auth(device_token),
        )
        assert st2.status_code == 200, st2.text
        body2 = st2.json()
        assert body2.get("active") is False
        assert body2.get("status") == "revoked"

        # Cleanup this device
        mongo_db.premium_users.delete_many({"device_id": device_id})
        mongo_db.devices.delete_many({"device_id": device_id})


# ===================================================================
#  PHASE 3 — POST-DISABLE VERIFICATION
# ===================================================================
class TestPostCleanup:
    """After enabled_simulator teardown reverts env, endpoint returns 404 again."""

    def test_disabled_returns_404(self, api, mongo_db):
        # This relies on the fact that TestSimulatorEnabled class fixture
        # tore down and restarted backend with empty debug token.
        r = api.post(
            f"{BASE_URL}/api/debug/simulate-rtdn",
            json={"kind": "test"},
            headers=_auth(DEBUG_TOKEN),
        )
        assert r.status_code == 404, r.text

    def test_cleanup_simulated_rows(self, mongo_db):
        # Housekeeping — remove any leftover sim/test rows so re-runs are clean.
        mongo_db.premium_users.delete_many(
            {"$or": [{"device_id": {"$regex": "^(sim-|test-)"}}, {"simulated": True}]}
        )
        mongo_db.premium_orders.delete_many({"source": "debug"})
        mongo_db.rtdn_events.delete_many({"source": "debug"})
        mongo_db.devices.delete_many({"device_id": {"$regex": "^(sim-|test-)"}})
