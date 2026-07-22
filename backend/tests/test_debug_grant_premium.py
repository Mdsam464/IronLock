"""
Backend tests for POST /api/debug/grant-premium (dev/QA endpoint).

Gating strategy mirrors test_debug_rtdn_simulator.py:
- TestGatingDisabled runs FIRST — expects IRONLOCK_DEBUG_TOKEN empty (prod default).
- TestGrantEnabled uses a class fixture to flip IRONLOCK_DEBUG_TOKEN in .env,
  restart backend, and always revert on teardown (even on failure).
- TestSec003EndToEnd additionally flips IRONLOCK_ENFORCE_PREMIUM=true.
- TestPostCleanup verifies teardown restored .env + purges dev_grant rows.
"""

import os
import re
import subprocess
import time
import uuid
from datetime import datetime, timezone, timedelta

import pymongo
import pytest
import requests

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL", "https://focus-vault-15.preview.emergentagent.com"
).rstrip("/")
ENV_PATH = "/app/backend/.env"
DEBUG_TOKEN = "paywall-test-token"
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
        check=False, capture_output=True,
    )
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


def _auth(token: str):
    return {"Authorization": f"Bearer {token}"}


GRANT_URL = f"{BASE_URL}/api/debug/grant-premium"


# ===================================================================
#  PHASE 1 — GATING DISABLED (production default)
# ===================================================================
class TestGatingDisabled:
    """IRONLOCK_DEBUG_TOKEN empty by default → endpoint must 404."""

    def test_env_default_empty(self):
        m = re.search(r"^IRONLOCK_DEBUG_TOKEN=(.*)$", _read_env(), re.MULTILINE)
        assert m is not None, "IRONLOCK_DEBUG_TOKEN missing from .env"
        assert m.group(1).strip() == "", "IRONLOCK_DEBUG_TOKEN must start empty"

    def test_404_valid_body_no_bearer(self, api):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-off-1", "tier": "lifetime", "confirm": "GRANT"
        })
        assert r.status_code == 404, r.text

    def test_404_valid_body_with_bearer(self, api):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-off-2", "tier": "lifetime", "confirm": "GRANT"
        }, headers=_auth("anything"))
        assert r.status_code == 404, r.text

    def test_404_no_body(self, api):
        r = api.post(GRANT_URL)
        # Pydantic 422 may fire first — either is acceptable proof endpoint is gated
        assert r.status_code in (404, 422), r.text


# ===================================================================
#  PHASE 2 — ENDPOINT ENABLED
# ===================================================================
@pytest.fixture(scope="class")
def enabled_grant(mongo_db):
    """Enable IRONLOCK_DEBUG_TOKEN, restart backend, cleanup + revert."""
    original = _read_env()
    try:
        _set_env_key("IRONLOCK_DEBUG_TOKEN", DEBUG_TOKEN)
        _restart_backend()
        # Wipe any stale dev_grant rows so idempotency tests are deterministic
        mongo_db.premium_users.delete_many({"dev_grant": True})
        mongo_db.rtdn_events.delete_many({"source": "debug-grant"})
        yield DEBUG_TOKEN
    finally:
        _write_env(original)
        _restart_backend()


class TestAuth:
    def test_missing_authorization_401(self, api, enabled_grant):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-auth-1", "tier": "lifetime", "confirm": "GRANT"
        })
        assert r.status_code == 401, r.text
        assert "debug token" in r.json().get("detail", "").lower()

    def test_wrong_bearer_401(self, api, enabled_grant):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-auth-2", "tier": "lifetime", "confirm": "GRANT"
        }, headers=_auth("wrong-token"))
        assert r.status_code == 401, r.text

    def test_empty_bearer_401(self, api, enabled_grant):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-auth-3", "tier": "lifetime", "confirm": "GRANT"
        }, headers={"Authorization": "Bearer "})
        assert r.status_code == 401, r.text

    def test_whitespace_bearer_401(self, api, enabled_grant):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-auth-4", "tier": "lifetime", "confirm": "GRANT"
        }, headers={"Authorization": "Bearer     "})
        assert r.status_code == 401, r.text

    def test_constant_time_error_uniform(self, api, enabled_grant):
        """All invalid tokens surface the same error message (no timing/length hints)."""
        details = []
        for tok in ["", "x", "wrong", "paywall-test-tokeX"]:
            hdr = {"Authorization": f"Bearer {tok}"} if tok else {}
            r = api.post(GRANT_URL, json={
                "device_id": "qa-ct", "tier": "lifetime", "confirm": "GRANT"
            }, headers=hdr)
            assert r.status_code == 401, r.text
            details.append(r.json().get("detail"))
        assert len(set(details)) == 1, f"Errors differ: {details}"


class TestConfirmPhrase:
    def test_missing_confirm_400(self, api, enabled_grant):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-conf-1", "tier": "lifetime"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 400, r.text
        assert "GRANT" in r.json().get("detail", "")

    def test_empty_confirm_400(self, api, enabled_grant):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-conf-2", "tier": "lifetime", "confirm": ""
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 400, r.text

    def test_wrong_confirm_400(self, api, enabled_grant):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-conf-3", "tier": "lifetime", "confirm": "delete"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 400, r.text

    def test_confirm_case_insensitive_and_trimmed(self, api, enabled_grant):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-conf-4", "tier": "lifetime", "confirm": "  grant  "
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 200, r.text


class TestTierValidation:
    def test_invalid_tier_400(self, api, enabled_grant):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-tier-1", "tier": "foobar", "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 400, r.text
        assert "monthly" in r.json().get("detail", "").lower()

    def test_missing_tier_defaults_lifetime(self, api, enabled_grant):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-tier-2", "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["tier"] == "lifetime"
        assert body["status"] == "lifetime"
        assert body["current_period_end"] is None

    def test_tier_case_insensitive(self, api, enabled_grant):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-tier-3", "tier": "MONTHLY", "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 200, r.text
        assert r.json()["tier"] == "monthly"


class TestLifetimeGrant:
    def test_lifetime_response_shape_and_db(self, api, enabled_grant, mongo_db):
        did = "qa-lifetime-1"
        r = api.post(GRANT_URL, json={
            "device_id": did, "tier": "lifetime", "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["ok"] is True
        assert body["tier"] == "lifetime"
        assert body["status"] == "lifetime"
        assert body["current_period_end"] is None
        assert body["simulated"] is True
        assert body["dev_grant"] is True
        assert body["device_id"] == did

        # DB row
        row = mongo_db.premium_users.find_one({"device_id": did})
        assert row is not None
        assert row["tier"] == "lifetime"
        assert row["status"] == "lifetime"
        assert row["current_period_end"] is None
        assert row["dev_grant"] is True
        assert row["simulated"] is True
        assert row["verified"] is True

    def test_lifetime_reflects_in_premium_status(self, api, enabled_grant, mongo_db):
        did = "qa-lifetime-2"
        r = api.post(GRANT_URL, json={
            "device_id": did, "tier": "lifetime", "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 200, r.text

        reg = api.post(f"{BASE_URL}/api/devices/register",
                       json={"device_id": did, "platform": "android"})
        assert reg.status_code == 200, reg.text
        dev_tok = reg.json().get("device_token")
        assert dev_tok

        st = api.get(f"{BASE_URL}/api/premium/status?device_id={did}",
                     headers=_auth(dev_tok))
        assert st.status_code == 200, st.text
        b = st.json()
        assert b.get("active") is True
        assert b.get("tier") == "lifetime"
        mongo_db.devices.delete_many({"device_id": did})


class TestSubscriptionGrant:
    def test_monthly_with_duration_14d(self, api, enabled_grant, mongo_db):
        did = "qa-monthly-1"
        before = datetime.now(timezone.utc)
        r = api.post(GRANT_URL, json={
            "device_id": did, "tier": "monthly", "duration_days": 14, "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["tier"] == "monthly"
        assert body["status"] == "active"
        assert body["current_period_end"] is not None
        expected = before + timedelta(days=14)
        got = datetime.fromisoformat(body["current_period_end"].replace("Z", "+00:00"))
        delta = abs((got - expected).total_seconds())
        assert delta < 120, f"cpe off by {delta}s"

        row = mongo_db.premium_users.find_one({"device_id": did})
        assert row["status"] == "active"
        assert row["current_period_end"] is not None

    def test_annual_default_duration(self, api, enabled_grant):
        did = "qa-annual-1"
        before = datetime.now(timezone.utc)
        r = api.post(GRANT_URL, json={
            "device_id": did, "tier": "annual", "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["tier"] == "annual"
        assert body["status"] == "active"
        # Default duration in server code is 30 days
        expected = before + timedelta(days=30)
        got = datetime.fromisoformat(body["current_period_end"].replace("Z", "+00:00"))
        assert abs((got - expected).total_seconds()) < 120

    def test_duration_zero_coerced(self, api, enabled_grant):
        """duration_days=0 must not produce an already-expired cpe."""
        did = "qa-dur-zero"
        before = datetime.now(timezone.utc)
        r = api.post(GRANT_URL, json={
            "device_id": did, "tier": "monthly",
            "duration_days": 0, "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 200, r.text
        got = datetime.fromisoformat(r.json()["current_period_end"].replace("Z", "+00:00"))
        assert got > before, "cpe should not be in the past when duration=0"

    def test_duration_huge_clamped(self, api, enabled_grant):
        did = "qa-dur-big"
        before = datetime.now(timezone.utc)
        r = api.post(GRANT_URL, json={
            "device_id": did, "tier": "monthly",
            "duration_days": 999999, "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 200, r.text
        got = datetime.fromisoformat(r.json()["current_period_end"].replace("Z", "+00:00"))
        max_expected = before + timedelta(days=365 * 10 + 1)
        assert got <= max_expected, f"cpe {got} exceeds clamp"


class TestIdempotency:
    def test_repeat_lifetime_upserts_single_row(self, api, enabled_grant, mongo_db):
        did = "qa-idempotent"
        for _ in range(2):
            r = api.post(GRANT_URL, json={
                "device_id": did, "tier": "lifetime", "confirm": "GRANT"
            }, headers=_auth(DEBUG_TOKEN))
            assert r.status_code == 200, r.text

        rows = list(mongo_db.premium_users.find({"device_id": did}))
        assert len(rows) == 1, f"expected 1 row, got {len(rows)}"

    def test_flip_lifetime_to_monthly_updates_same_row(self, api, enabled_grant, mongo_db):
        did = "qa-idempotent"
        # This device is currently lifetime from previous test
        r = api.post(GRANT_URL, json={
            "device_id": did, "tier": "monthly",
            "duration_days": 7, "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 200, r.text
        rows = list(mongo_db.premium_users.find({"device_id": did}))
        assert len(rows) == 1
        assert rows[0]["tier"] == "monthly"
        assert rows[0]["status"] == "active"
        assert rows[0]["current_period_end"] is not None


class TestAuditTrail:
    def test_audit_doc_created(self, api, enabled_grant, mongo_db):
        did = "qa-audit-1"
        r = api.post(GRANT_URL, json={
            "device_id": did, "tier": "lifetime", "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 200, r.text
        audit_id = r.json()["audit_id"]

        doc = mongo_db.rtdn_events.find_one({"id": audit_id})
        assert doc is not None, "audit doc missing"
        assert doc["source"] == "debug-grant"
        assert doc["payload"]["device_id"] == did
        assert doc["payload"]["tier"] == "lifetime"


class TestArbitraryDeviceId:
    def test_real_uuid_shape_accepted(self, api, enabled_grant):
        did = "f47e5c3e-54cf-4075-9d4d-c57103ecfebf"
        r = api.post(GRANT_URL, json={
            "device_id": did, "tier": "lifetime", "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 200, r.text
        assert r.json()["device_id"] == did

    def test_unicode_device_id_accepted(self, api, enabled_grant):
        did = "qa-üñïçødé-🔒"
        r = api.post(GRANT_URL, json={
            "device_id": did, "tier": "lifetime", "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 200, r.text
        assert r.json()["device_id"] == did

    def test_simulator_still_enforces_prefix(self, api, enabled_grant):
        """Regression: /debug/simulate-rtdn still requires sim-/test- prefix."""
        r = api.post(f"{BASE_URL}/api/debug/simulate-rtdn", json={
            "kind": "subscription",
            "notification_type": 4,
            "product_id": "ironlock_monthly",
            "purchase_token": "tok-arbitrary",
            "device_id": "f47e5c3e-54cf-4075-9d4d-c57103ecfebf",
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 400, r.text
        assert "sim-" in r.json().get("detail", "")


# ===================================================================
#  PHASE 3 — SEC-003 END-TO-END (enforce_premium + grant-premium)
# ===================================================================
@pytest.fixture(scope="class")
def enforce_and_grant(mongo_db):
    """Enable BOTH IRONLOCK_DEBUG_TOKEN and IRONLOCK_ENFORCE_PREMIUM."""
    original = _read_env()
    try:
        _set_env_key("IRONLOCK_DEBUG_TOKEN", DEBUG_TOKEN)
        _set_env_key("IRONLOCK_ENFORCE_PREMIUM", "true")
        _restart_backend()
        mongo_db.premium_users.delete_many({"dev_grant": True})
        yield DEBUG_TOKEN
    finally:
        _write_env(original)
        _restart_backend()


class TestSec003EndToEnd:
    def test_grant_then_lock_start_succeeds(self, api, enforce_and_grant, mongo_db):
        did = f"qa-sec003-{uuid.uuid4()}"

        # 1) Register device to get device JWT
        reg = api.post(f"{BASE_URL}/api/devices/register",
                       json={"device_id": did, "platform": "android"})
        assert reg.status_code == 200, reg.text
        dev_tok = reg.json()["device_token"]

        # 2) Without premium, lock/start should 402
        r_pre = api.post(f"{BASE_URL}/api/lock/start",
                         json={"device_id": did, "duration_seconds": 60,
                               "confirmation": "I AGREE"},
                         headers=_auth(dev_tok))
        assert r_pre.status_code == 402, f"expected 402 pre-grant, got {r_pre.status_code}: {r_pre.text}"

        # 3) Grant lifetime via debug
        g = api.post(GRANT_URL, json={
            "device_id": did, "tier": "lifetime", "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert g.status_code == 200, g.text

        # 4) Now lock/start succeeds
        r_post = api.post(f"{BASE_URL}/api/lock/start",
                          json={"device_id": did, "duration_seconds": 60,
                                "confirmation": "I AGREE"},
                          headers=_auth(dev_tok))
        assert r_post.status_code == 200, f"expected 200 post-grant, got {r_post.status_code}: {r_post.text}"

        # cleanup lock session + device
        mongo_db.lock_sessions.delete_many({"device_id": did})
        mongo_db.devices.delete_many({"device_id": did})
        mongo_db.focus_stats.delete_many({"device_id": did})


# ===================================================================
#  PHASE 4 — POST CLEANUP VERIFICATION
# ===================================================================
class TestPostCleanup:
    def test_env_restored(self):
        content = _read_env()
        m = re.search(r"^IRONLOCK_DEBUG_TOKEN=(.*)$", content, re.MULTILINE)
        assert m and m.group(1).strip() == "", "IRONLOCK_DEBUG_TOKEN not restored to empty"
        m2 = re.search(r"^IRONLOCK_ENFORCE_PREMIUM=(.*)$", content, re.MULTILINE)
        assert m2 and m2.group(1).strip().lower() == "false", "IRONLOCK_ENFORCE_PREMIUM not restored to false"

    def test_endpoint_back_to_404(self, api):
        r = api.post(GRANT_URL, json={
            "device_id": "qa-post", "tier": "lifetime", "confirm": "GRANT"
        }, headers=_auth(DEBUG_TOKEN))
        assert r.status_code == 404, r.text

    def test_purge_dev_grant_artifacts(self, mongo_db):
        pu = mongo_db.premium_users.delete_many({"dev_grant": True})
        ev = mongo_db.rtdn_events.delete_many({"source": "debug-grant"})
        # sanity: subsequent finds are empty
        assert mongo_db.premium_users.count_documents({"dev_grant": True}) == 0
        assert mongo_db.rtdn_events.count_documents({"source": "debug-grant"}) == 0
        print(f"Purged {pu.deleted_count} premium_users + {ev.deleted_count} rtdn_events")
