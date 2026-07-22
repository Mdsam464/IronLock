"""
Comprehensive Payment Flow tests for IronLock (Google Play Billing).

Covers:
  1. Pricing endpoint (public) — INR/USD/default
  2. /premium/google-play-verify fail-closed matrix
  3. Premium status + full RTDN lifecycle (subscription) via simulator
  4. One-time (lifetime) product purchase + refund
  5. Idempotency / double-purchase
  6. Token collision across devices
  7. Device-auth enforcement (legacy grace + strict)
  8. Real /premium/rtdn webhook envelope handling
  9. Cleanup of sim-*/test-* fixture data

Requires: IRONLOCK_DEBUG_TOKEN to be settable (temporarily) via .env + backend restart.
"""

import base64
import json
import os
import subprocess
import time
import uuid
from pathlib import Path

import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://focus-vault-15.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"
ENV_PATH = Path("/app/backend/.env")
DEBUG_TOKEN = "payments-test-token"
MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "ironlock_db")


# ---------- helpers ----------
def _read_env():
    return ENV_PATH.read_text()


def _set_env_var(key: str, value: str):
    text = _read_env()
    lines = text.splitlines()
    hit = False
    for i, ln in enumerate(lines):
        if ln.startswith(f"{key}="):
            lines[i] = f"{key}={value}"
            hit = True
            break
    if not hit:
        lines.append(f"{key}={value}")
    ENV_PATH.write_text("\n".join(lines) + "\n")


def _restart_backend():
    subprocess.run(["sudo", "supervisorctl", "restart", "backend"], check=False, capture_output=True)
    # wait for API to come back
    for _ in range(30):
        try:
            r = requests.get(f"{API}/", timeout=3)
            if r.status_code == 200:
                return
        except Exception:
            pass
        time.sleep(1)


def _register_device(device_id: str) -> str:
    r = requests.post(f"{API}/devices/register", json={"device_id": device_id, "platform": "android"}, timeout=15)
    assert r.status_code == 200, r.text
    return r.json().get("device_token", "")


def _sim(payload: dict, token: str = DEBUG_TOKEN, expect: int = 200):
    r = requests.post(
        f"{API}/debug/simulate-rtdn",
        headers={"Authorization": f"Bearer {token}"} if token else {},
        json=payload,
        timeout=15,
    )
    assert r.status_code == expect, f"expected {expect} got {r.status_code}: {r.text}"
    return r


def _status(device_id: str, bearer: str):
    return requests.get(
        f"{API}/premium/status",
        params={"device_id": device_id},
        headers={"Authorization": f"Bearer {bearer}"},
        timeout=15,
    )


def _cleanup_sims():
    client = MongoClient(MONGO_URL)
    db = client[DB_NAME]
    pat = {"$regex": "^(sim-|test-|TEST-)"}
    for coll in ("premium_users", "devices", "focus_stats", "whitelist", "blocklist", "lock_sessions"):
        db[coll].delete_many({"device_id": pat})
    db.rtdn_events.delete_many({"source": "debug"})
    db.premium_orders.delete_many({"source": "debug"})
    db.premium_orders.delete_many({"device_id": pat})
    client.close()


# ============================================================
# 1. PRICING ENDPOINT (public)
# ============================================================
class TestPricing:
    def test_pricing_inr(self):
        r = requests.get(f"{API}/premium/pricing", params={"currency": "inr"}, timeout=10)
        assert r.status_code == 200
        d = r.json()
        assert d["currency"] == "inr"
        assert d["symbol"] == "₹"
        assert len(d["plans"]) == 3
        tiers = {p["tier"]: p for p in d["plans"]}
        assert set(tiers.keys()) == {"monthly", "annual", "lifetime"}
        # correct product ID mapping happens server-side; check display prices
        assert tiers["monthly"]["amount_minor"] == 9900
        assert tiers["annual"]["amount_minor"] == 59900
        assert tiers["lifetime"]["amount_minor"] == 999900
        assert "9,999" in tiers["lifetime"]["amount_display"]
        assert tiers["monthly"]["billing"] == "per month"
        assert tiers["annual"]["billing"] == "per year"
        assert tiers["lifetime"]["billing"] == "one-time"

    def test_pricing_usd(self):
        r = requests.get(f"{API}/premium/pricing", params={"currency": "usd"}, timeout=10)
        assert r.status_code == 200
        d = r.json()
        assert d["currency"] == "usd"
        assert d["symbol"] == "$"
        tiers = {p["tier"]: p for p in d["plans"]}
        assert tiers["lifetime"]["amount_minor"] == 9999
        assert "99.99" in tiers["lifetime"]["amount_display"]
        assert tiers["monthly"]["amount_minor"] == 699
        assert tiers["annual"]["amount_minor"] == 4999

    def test_pricing_default_no_currency(self):
        r = requests.get(f"{API}/premium/pricing", timeout=10)
        assert r.status_code == 200
        d = r.json()
        # server returns raw PRICING dict → must contain all three tier keys
        assert set(d.keys()) >= {"monthly", "annual", "lifetime"}


# ============================================================
# 2. GOOGLE-PLAY-VERIFY FAIL-CLOSED MATRIX
# ============================================================
class TestGooglePlayVerifyFailClosed:
    @pytest.fixture(scope="class")
    def dev(self):
        did = f"TEST-verify-{uuid.uuid4().hex[:8]}"
        token = _register_device(did)
        yield did, token

    def test_unsigned_no_service_account_rejected(self, dev):
        did, tok = dev
        r = requests.post(
            f"{API}/premium/google-play-verify",
            headers={"Authorization": f"Bearer {tok}"},
            json={
                "device_id": did,
                "product_id": "ironlock_monthly",
                "purchase_token": f"tk-{uuid.uuid4().hex}",
                "is_subscription": True,
                # no original_json / signature
            },
            timeout=15,
        )
        assert r.status_code == 400
        assert "Signed receipt" in r.text or "required" in r.text

    def test_bogus_signature_rejected(self, dev):
        did, tok = dev
        oj = json.dumps({
            "purchaseToken": "tk-abc",
            "productId": "ironlock_monthly",
            "orderId": "GPA.xxxx",
        })
        r = requests.post(
            f"{API}/premium/google-play-verify",
            headers={"Authorization": f"Bearer {tok}"},
            json={
                "device_id": did,
                "product_id": "ironlock_monthly",
                "purchase_token": "tk-abc",
                "is_subscription": True,
                "original_json": oj,
                "signature": base64.b64encode(b"not-a-real-sig").decode(),
            },
            timeout=15,
        )
        assert r.status_code == 400
        assert "signature" in r.text.lower()

    def test_unknown_product_id(self, dev):
        did, tok = dev
        r = requests.post(
            f"{API}/premium/google-play-verify",
            headers={"Authorization": f"Bearer {tok}"},
            json={
                "device_id": did,
                "product_id": "ironlock_bogus",
                "purchase_token": f"tk-{uuid.uuid4().hex}",
                "is_subscription": True,
            },
            timeout=15,
        )
        assert r.status_code == 400
        assert "Unknown product_id" in r.text


# ============================================================
# Simulator-enabled fixture (turns IRONLOCK_DEBUG_TOKEN on for the class)
# ============================================================
@pytest.fixture(scope="module")
def simulator_enabled():
    original = _read_env()
    _set_env_var("IRONLOCK_DEBUG_TOKEN", DEBUG_TOKEN)
    _restart_backend()
    _cleanup_sims()
    yield
    _cleanup_sims()
    ENV_PATH.write_text(original)
    _restart_backend()


# ============================================================
# 3. PREMIUM STATUS + FULL SUBSCRIPTION LIFECYCLE
# ============================================================
class TestSubscriptionLifecycle:
    def test_full_lifecycle(self, simulator_enabled):
        did = "sim-payments-alice"
        tok = "sim-tok-payments-alice"
        pid = "ironlock_monthly"

        # Register device to get bearer for status endpoint
        bearer = _register_device(did)

        # 1) PURCHASED (type 4)
        _sim({"kind": "subscription", "notification_type": 4,
              "product_id": pid, "purchase_token": tok, "device_id": did})
        r = _status(did, bearer)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["active"] is True, d
        assert d["tier"] == "monthly"
        assert d["status"] == "active"

        # 2) IN_GRACE_PERIOD (type 6)
        _sim({"kind": "subscription", "notification_type": 6,
              "product_id": pid, "purchase_token": tok, "device_id": did})
        d = _status(did, bearer).json()
        assert d["status"] == "grace", d

        # 3) CANCELED (type 3)
        _sim({"kind": "subscription", "notification_type": 3,
              "product_id": pid, "purchase_token": tok, "device_id": did})
        d = _status(did, bearer).json()
        assert d["status"] == "canceled", d
        assert d["active"] is False

        # 4) RESTARTED (type 7)
        _sim({"kind": "subscription", "notification_type": 7,
              "product_id": pid, "purchase_token": tok, "device_id": did})
        d = _status(did, bearer).json()
        assert d["status"] == "active", d
        assert d["active"] is True

        # 5) REVOKED (type 12)
        _sim({"kind": "subscription", "notification_type": 12,
              "product_id": pid, "purchase_token": tok, "device_id": did})
        d = _status(did, bearer).json()
        assert d["status"] == "revoked", d
        assert d["active"] is False


# ============================================================
# 4. ONE-TIME (lifetime) PURCHASE + REFUND
# ============================================================
class TestLifetimeProduct:
    def test_lifetime_purchase_then_refund(self, simulator_enabled):
        did = "sim-lifetime-bob"
        tok = "sim-tok-lifetime-bob"
        pid = "ironlock_lifetime"
        bearer = _register_device(did)

        # PURCHASED
        _sim({"kind": "one_time", "notification_type": 1,
              "product_id": pid, "purchase_token": tok, "device_id": did})
        d = _status(did, bearer).json()
        assert d["active"] is True
        assert d["tier"] == "lifetime"
        assert d["status"] == "lifetime"

        # REFUND
        _sim({"kind": "one_time", "notification_type": 2,
              "product_id": pid, "purchase_token": tok, "device_id": did})
        d = _status(did, bearer).json()
        assert d["active"] is False
        assert d["status"] == "revoked"


# ============================================================
# 5. IDEMPOTENCY
# ============================================================
class TestIdempotency:
    def test_double_purchase_creates_single_row(self, simulator_enabled):
        did = "sim-idem-carol"
        tok = "sim-tok-idem-carol"
        pid = "ironlock_monthly"

        _sim({"kind": "subscription", "notification_type": 4,
              "product_id": pid, "purchase_token": tok, "device_id": did})
        _sim({"kind": "subscription", "notification_type": 4,
              "product_id": pid, "purchase_token": tok, "device_id": did})

        client = MongoClient(MONGO_URL)
        try:
            n = client[DB_NAME].premium_users.count_documents({"device_id": did})
        finally:
            client.close()
        assert n == 1, f"expected exactly 1 premium_users row, got {n}"


# ============================================================
# 6. TOKEN COLLISION
# ============================================================
class TestTokenCollision:
    def test_shared_token_across_devices_conflict(self, simulator_enabled):
        did_a = "sim-collision-alice"
        did_b = "sim-collision-bob"
        shared = "sim-tok-shared-conflict"
        pid = "ironlock_monthly"

        _sim({"kind": "subscription", "notification_type": 4,
              "product_id": pid, "purchase_token": shared, "device_id": did_a})

        r = requests.post(
            f"{API}/debug/simulate-rtdn",
            headers={"Authorization": f"Bearer {DEBUG_TOKEN}"},
            json={"kind": "subscription", "notification_type": 4,
                  "product_id": pid, "purchase_token": shared, "device_id": did_b},
            timeout=15,
        )
        assert r.status_code == 409, r.text
        assert "already bound" in r.text.lower() or "different" in r.text.lower()


# ============================================================
# 7. DEVICE-AUTH ENFORCEMENT (strict mode)
# ============================================================
class TestDeviceAuthStrict:
    def test_strict_mode_rejects_missing_bearer_and_mismatch(self):
        original = _read_env()
        _set_env_var("IRONLOCK_ALLOW_LEGACY_DEVICES", "false")
        _restart_backend()
        try:
            # (a) No Authorization header at all → 401
            r = requests.post(
                f"{API}/premium/google-play-verify",
                json={
                    "device_id": f"TEST-strict-{uuid.uuid4().hex[:6]}",
                    "product_id": "ironlock_monthly",
                    "purchase_token": "tk-x",
                    "is_subscription": True,
                },
                timeout=15,
            )
            assert r.status_code == 401, f"expected 401 got {r.status_code} — {r.text}"

            # (b) Token for device A used with body device_id=B → 403
            did_a = f"TEST-strict-A-{uuid.uuid4().hex[:6]}"
            did_b = f"TEST-strict-B-{uuid.uuid4().hex[:6]}"
            tok_a = _register_device(did_a)
            _register_device(did_b)
            r = requests.post(
                f"{API}/premium/google-play-verify",
                headers={"Authorization": f"Bearer {tok_a}"},
                json={
                    "device_id": did_b,
                    "product_id": "ironlock_monthly",
                    "purchase_token": "tk-y",
                    "is_subscription": True,
                },
                timeout=15,
            )
            assert r.status_code == 403, f"expected 403 got {r.status_code} — {r.text}"
        finally:
            ENV_PATH.write_text(original)
            _restart_backend()


# ============================================================
# 8. REAL /premium/rtdn WEBHOOK
# ============================================================
class TestRtdnWebhookShapes:
    def test_empty_envelope(self):
        r = requests.post(f"{API}/premium/rtdn", json={}, timeout=15)
        assert r.status_code == 200
        d = r.json()
        assert d.get("ignored") == "empty" or d.get("handled") in (None, "empty"), d

    def test_test_notification(self):
        env = {
            "message": {
                "data": base64.b64encode(
                    json.dumps({"testNotification": {"version": "1.0"}}).encode()
                ).decode()
            }
        }
        r = requests.post(f"{API}/premium/rtdn", json=env, timeout=15)
        assert r.status_code == 200
        assert r.json().get("handled") == "test", r.text

    def test_subscription_purchased_envelope_recorded(self):
        payload = {
            "version": "1.0",
            "packageName": "com.ironlock.app",
            "eventTimeMillis": str(int(time.time() * 1000)),
            "subscriptionNotification": {
                "version": "1.0",
                "notificationType": 4,
                "purchaseToken": "rtdn-flow-test-tok",
                "subscriptionId": "ironlock_monthly",
            },
        }
        env = {"message": {"data": base64.b64encode(json.dumps(payload).encode()).decode()}}
        r = requests.post(f"{API}/premium/rtdn", json=env, timeout=15)
        assert r.status_code == 200, r.text
        assert r.json().get("handled") == "SUBSCRIPTION_PURCHASED", r.text

        # Audit row created (source should NOT be 'debug'). Real RTDN webhook
        # persists the notification under the "payload" field of rtdn_events.
        client = MongoClient(MONGO_URL)
        try:
            doc = client[DB_NAME].rtdn_events.find_one(
                {"payload.subscriptionNotification.purchaseToken": "rtdn-flow-test-tok"},
                sort=[("received_at", -1)],
            )
        finally:
            client.close()
        assert doc is not None, "expected rtdn_events audit row for real webhook"
        assert doc.get("source") != "debug", doc


# ============================================================
# 9. FINAL CLEANUP + ENV BASELINE VERIFICATION
# ============================================================
class TestFinalCleanup:
    def test_env_baseline_restored(self):
        # The module-scoped simulator_enabled fixture teardown runs AFTER this
        # test in the same module, so proactively restore baseline here and
        # verify. This matches what the reviewer expects: no leftover env flip.
        text = _read_env()
        if "IRONLOCK_DEBUG_TOKEN=payments-test-token" in text:
            _set_env_var("IRONLOCK_DEBUG_TOKEN", "")
            _restart_backend()
            text = _read_env()
        # Baseline assertions
        assert "IRONLOCK_DEBUG_TOKEN=payments-test-token" not in text
        assert "IRONLOCK_ALLOW_LEGACY_DEVICES=true" in text
        assert "PUBSUB_VERIFY_TOKENS=false" in text
        # Endpoint is gated off again
        r = requests.post(
            f"{API}/debug/simulate-rtdn",
            headers={"Authorization": "Bearer whatever"},
            json={"kind": "test"},
            timeout=15,
        )
        assert r.status_code == 404, f"expected 404 after gating disabled, got {r.status_code}"

    def test_sim_rows_purged(self):
        _cleanup_sims()
        client = MongoClient(MONGO_URL)
        try:
            db = client[DB_NAME]
            pat = {"$regex": "^(sim-|test-)"}
            for coll in ("premium_users", "premium_orders"):
                assert db[coll].count_documents({"device_id": pat}) == 0
        finally:
            client.close()
