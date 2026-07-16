"""
IronLock backend security hardening tests (SEC-001, SEC-002, SEC-003)
plus regression coverage for existing endpoints.

Env-var toggle tests (strict-mode) are handled here by editing /app/backend/.env
and restarting the backend via supervisorctl, then reverting at teardown.
"""
import os
import re
import time
import uuid
import json
import base64
import subprocess
from pathlib import Path
from typing import Dict, Any, Optional

import pytest
import requests

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://focus-vault-15.preview.emergentagent.com",
).rstrip("/")

ENV_PATH = Path("/app/backend/.env")

# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def _register_device(api_client, did: Optional[str] = None) -> Dict[str, Any]:
    did = did or f"TEST-{uuid.uuid4()}"
    r = api_client.post(f"{BASE_URL}/api/devices/register",
                        json={"device_id": did, "platform": "android"})
    assert r.status_code == 200, r.text
    return r.json()


def _jwt_payload(token: str) -> Dict[str, Any]:
    parts = token.split(".")
    assert len(parts) == 3, "not a well-formed JWT"
    pad = "=" * (-len(parts[1]) % 4)
    raw = base64.urlsafe_b64decode(parts[1] + pad)
    return json.loads(raw)


def _restart_backend():
    subprocess.run(["sudo", "supervisorctl", "restart", "backend"],
                   check=False, capture_output=True)
    # wait for backend to come back
    for _ in range(30):
        try:
            r = requests.get(f"{BASE_URL}/api/", timeout=3)
            if r.status_code == 200:
                return
        except Exception:
            pass
        time.sleep(1)
    raise RuntimeError("backend did not come back up after restart")


def _set_env(key: str, value: str):
    text = ENV_PATH.read_text()
    if re.search(rf"^{re.escape(key)}=.*$", text, flags=re.M):
        text = re.sub(rf"^{re.escape(key)}=.*$", f"{key}={value}", text, flags=re.M)
    else:
        text += f"\n{key}={value}\n"
    ENV_PATH.write_text(text)


# ---------------------------------------------------------------------------
# REGRESSION — public endpoints (no auth)
# ---------------------------------------------------------------------------
class TestPublicRegression:
    def test_root_ok(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/")
        assert r.status_code == 200
        j = r.json()
        assert j["status"] == "ok"

    def test_server_time_ok(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/server-time")
        assert r.status_code == 200
        j = r.json()
        assert "server_time" in j
        assert isinstance(j["epoch_ms"], int)

    def test_quote_random(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/quote/random")
        assert r.status_code == 200
        assert "quote" in r.json()

    def test_blocklist_preset(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/blocklist/preset")
        assert r.status_code == 200
        j = r.json()
        assert "social_media" in j and "adult" in j and "gambling" in j

    def test_pricing_default(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/premium/pricing")
        assert r.status_code == 200
        j = r.json()
        assert set(j.keys()) == {"monthly", "annual", "lifetime"}

    def test_pricing_usd(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/premium/pricing?currency=usd")
        assert r.status_code == 200
        j = r.json()
        assert j["currency"] == "usd"
        tiers = [p["tier"] for p in j["plans"]]
        assert tiers == ["monthly", "annual", "lifetime"]


# ---------------------------------------------------------------------------
# REGRESSION — /devices/register returns device_token JWT
# ---------------------------------------------------------------------------
class TestDeviceRegister:
    def test_register_new_returns_device_token(self, api_client):
        did = f"TEST-{uuid.uuid4()}"
        j = _register_device(api_client, did)
        assert j["device_id"] == did
        assert "device_token" in j
        tok = j["device_token"]
        assert isinstance(tok, str)
        assert tok.count(".") == 2, "device_token should be a JWT (3 segments)"
        assert len(tok) > 100
        payload = _jwt_payload(tok)
        assert payload["sub"] == did
        assert payload["typ"] == "device"
        assert payload["iss"] == "ironlock"

    def test_register_existing_reissues_token(self, api_client):
        did = f"TEST-{uuid.uuid4()}"
        j1 = _register_device(api_client, did)
        j2 = _register_device(api_client, did)
        assert j2["new"] is False
        assert "device_token" in j2
        assert _jwt_payload(j2["device_token"])["sub"] == did


# ---------------------------------------------------------------------------
# SEC-002 — device ownership auth (legacy grace mode is current .env state)
# ---------------------------------------------------------------------------
class TestSec002LegacyMode:
    """IRONLOCK_ALLOW_LEGACY_DEVICES=true — unauth allowed with warning."""

    @pytest.fixture(scope="class")
    def dev(self, api_client):
        did = f"TEST-{uuid.uuid4()}"
        j = _register_device(api_client, did)
        return {"device_id": did, "token": j["device_token"]}

    @pytest.fixture(scope="class")
    def other_dev(self, api_client):
        did = f"TEST-{uuid.uuid4()}"
        j = _register_device(api_client, did)
        return {"device_id": did, "token": j["device_token"]}

    def _auth(self, token: str):
        return {"Authorization": f"Bearer {token}"}

    # Legacy: unauthenticated allowed
    def test_lock_status_no_auth_legacy_allowed(self, api_client, dev):
        r = api_client.get(f"{BASE_URL}/api/lock/status",
                           params={"device_id": dev["device_id"]})
        assert r.status_code == 200

    def test_stats_no_auth_legacy_allowed(self, api_client, dev):
        r = api_client.get(f"{BASE_URL}/api/stats",
                           params={"device_id": dev["device_id"]})
        assert r.status_code == 200

    # With valid device token: works
    def test_lock_status_with_valid_token(self, api_client, dev):
        r = api_client.get(
            f"{BASE_URL}/api/lock/status",
            params={"device_id": dev["device_id"]},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 200

    def test_stats_with_valid_token(self, api_client, dev):
        r = api_client.get(
            f"{BASE_URL}/api/stats",
            params={"device_id": dev["device_id"]},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 200
        assert r.json()["device_id"] == dev["device_id"]

    # Mismatch: token for A, request for B → 403
    def test_lock_status_token_mismatch_403(self, api_client, dev, other_dev):
        r = api_client.get(
            f"{BASE_URL}/api/lock/status",
            params={"device_id": other_dev["device_id"]},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 403, r.text

    def test_stats_token_mismatch_403(self, api_client, dev, other_dev):
        r = api_client.get(
            f"{BASE_URL}/api/stats",
            params={"device_id": other_dev["device_id"]},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 403, r.text

    def test_whitelist_get_mismatch_403(self, api_client, dev, other_dev):
        r = api_client.get(
            f"{BASE_URL}/api/whitelist",
            params={"device_id": other_dev["device_id"]},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 403

    def test_blocklist_get_mismatch_403(self, api_client, dev, other_dev):
        r = api_client.get(
            f"{BASE_URL}/api/blocklist",
            params={"device_id": other_dev["device_id"]},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 403

    def test_premium_status_mismatch_403(self, api_client, dev, other_dev):
        r = api_client.get(
            f"{BASE_URL}/api/premium/status",
            params={"device_id": other_dev["device_id"]},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 403

    def test_whitelist_post_mismatch_403(self, api_client, dev, other_dev):
        r = api_client.post(
            f"{BASE_URL}/api/whitelist",
            json={"device_id": other_dev["device_id"], "packages": ["com.a"]},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 403

    def test_blocklist_post_mismatch_403(self, api_client, dev, other_dev):
        r = api_client.post(
            f"{BASE_URL}/api/blocklist",
            json={"device_id": other_dev["device_id"],
                  "categories": ["social_media"], "custom_packages": []},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 403

    def test_lock_start_mismatch_403(self, api_client, dev, other_dev):
        r = api_client.post(
            f"{BASE_URL}/api/lock/start",
            json={"device_id": other_dev["device_id"], "duration_seconds": 60,
                  "categories": [], "custom_block_packages": [],
                  "whitelist_packages": [], "confirmation": "I AGREE"},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 403

    def test_lock_extend_mismatch_403(self, api_client, dev, other_dev):
        r = api_client.post(
            f"{BASE_URL}/api/lock/extend",
            params={"device_id": other_dev["device_id"], "extra_seconds": 60},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 403

    def test_account_link_mismatch_403(self, api_client, dev, other_dev):
        r = api_client.post(
            f"{BASE_URL}/api/account/link",
            json={"device_id": other_dev["device_id"], "email": "TEST_x@example.com"},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 403

    def test_account_delete_mismatch_403(self, api_client, dev, other_dev):
        r = api_client.post(
            f"{BASE_URL}/api/account/delete",
            json={"device_id": other_dev["device_id"], "confirm": "DELETE"},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 403

    def test_google_play_verify_mismatch_403(self, api_client, dev, other_dev):
        r = api_client.post(
            f"{BASE_URL}/api/premium/google-play-verify",
            json={"device_id": other_dev["device_id"],
                  "product_id": "ironlock_monthly",
                  "purchase_token": "TEST-tok",
                  "is_subscription": True},
            headers=self._auth(dev["token"]),
        )
        assert r.status_code == 403

    def test_invalid_bearer_token_401(self, api_client, dev):
        r = api_client.get(
            f"{BASE_URL}/api/lock/status",
            params={"device_id": dev["device_id"]},
            headers={"Authorization": "Bearer not-a-jwt"},
        )
        assert r.status_code == 401


# ---------------------------------------------------------------------------
# SEC-001 — google-play-verify must fail-closed
# ---------------------------------------------------------------------------
class TestSec001GooglePlayVerify:
    def test_unverified_receipt_rejected_400(self, api_client):
        """No service account + no signature → 400 Signed receipt required."""
        did = f"TEST-{uuid.uuid4()}"
        j = _register_device(api_client, did)
        r = api_client.post(
            f"{BASE_URL}/api/premium/google-play-verify",
            json={"device_id": did, "product_id": "ironlock_monthly",
                  "purchase_token": f"tok-{uuid.uuid4()}",
                  "is_subscription": True},
            headers={"Authorization": f"Bearer {j['device_token']}"},
        )
        # Since public key IS configured (see .env) but no service account,
        # backend should return 400 "Signed receipt required" (not 200!).
        assert r.status_code == 400, r.text
        assert "signed" in r.text.lower() or "signature" in r.text.lower()

    def test_bad_signature_rejected_400(self, api_client):
        did = f"TEST-{uuid.uuid4()}"
        j = _register_device(api_client, did)
        original = json.dumps({"purchaseToken": "tok-x",
                               "productId": "ironlock_monthly"})
        r = api_client.post(
            f"{BASE_URL}/api/premium/google-play-verify",
            json={"device_id": did, "product_id": "ironlock_monthly",
                  "purchase_token": "tok-x", "is_subscription": True,
                  "original_json": original,
                  "signature": base64.b64encode(b"bogus" * 64).decode()},
            headers={"Authorization": f"Bearer {j['device_token']}"},
        )
        assert r.status_code == 400, r.text

    def test_unknown_product_id_400(self, api_client):
        did = f"TEST-{uuid.uuid4()}"
        j = _register_device(api_client, did)
        r = api_client.post(
            f"{BASE_URL}/api/premium/google-play-verify",
            json={"device_id": did, "product_id": "not_a_tier",
                  "purchase_token": "x", "is_subscription": True},
            headers={"Authorization": f"Bearer {j['device_token']}"},
        )
        assert r.status_code == 400


# ---------------------------------------------------------------------------
# SEC-003 — RTDN webhook in current mode (PUBSUB_VERIFY_TOKENS=false)
# ---------------------------------------------------------------------------
class TestSec003RtdnLenientMode:
    def test_rtdn_empty_accepted_with_warning(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/premium/rtdn", json={})
        assert r.status_code == 200
        assert r.json().get("ok") is True

    def test_rtdn_test_notification(self, api_client):
        # {"testNotification": {"version": "1.0"}}
        raw = json.dumps({"testNotification": {"version": "1.0"}}).encode()
        env = {"message": {"data": base64.b64encode(raw).decode(),
                           "messageId": "TEST-mid"}}
        r = api_client.post(f"{BASE_URL}/api/premium/rtdn", json=env)
        assert r.status_code == 200
        assert r.json().get("handled") == "test"


# ---------------------------------------------------------------------------
# REGRESSION — /account/delete works with blake2b hashed audit log
# ---------------------------------------------------------------------------
class TestAccountDelete:
    def test_delete_ok(self, api_client):
        did = f"TEST-{uuid.uuid4()}"
        j = _register_device(api_client, did)
        r = api_client.post(
            f"{BASE_URL}/api/account/delete",
            json={"device_id": did, "reason": "regression test",
                  "confirm": "DELETE"},
            headers={"Authorization": f"Bearer {j['device_token']}"},
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["ok"] is True
        assert "deleted" in body
        assert isinstance(body["deleted"], dict)
        # devices row should be counted as deleted
        assert body["deleted"]["devices"] >= 1
        # verify device gone: register-again should be "new"
        again = _register_device(api_client, did)
        assert again["new"] is True

    def test_delete_wrong_confirm_400(self, api_client):
        did = f"TEST-{uuid.uuid4()}"
        j = _register_device(api_client, did)
        r = api_client.post(
            f"{BASE_URL}/api/account/delete",
            json={"device_id": did, "confirm": "NOPE"},
            headers={"Authorization": f"Bearer {j['device_token']}"},
        )
        assert r.status_code == 400


# ---------------------------------------------------------------------------
# STRICT MODE — flip envs, restart, test, revert
# ---------------------------------------------------------------------------
@pytest.fixture(scope="module")
def _saved_env():
    original = ENV_PATH.read_text()
    yield original
    # ALWAYS revert
    ENV_PATH.write_text(original)
    _restart_backend()


class TestSec002StrictMode:
    """Temporarily flip IRONLOCK_ALLOW_LEGACY_DEVICES=false → all device
    endpoints must 401 without a Bearer token."""

    @classmethod
    def setup_class(cls):
        cls._original = ENV_PATH.read_text()
        _set_env("IRONLOCK_ALLOW_LEGACY_DEVICES", "false")
        _restart_backend()

    @classmethod
    def teardown_class(cls):
        ENV_PATH.write_text(cls._original)
        _restart_backend()

    def test_lock_status_no_auth_strict_401(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/lock/status",
                           params={"device_id": f"TEST-{uuid.uuid4()}"})
        assert r.status_code == 401, r.text

    def test_stats_no_auth_strict_401(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/stats",
                           params={"device_id": f"TEST-{uuid.uuid4()}"})
        assert r.status_code == 401

    def test_whitelist_get_no_auth_strict_401(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/whitelist",
                           params={"device_id": f"TEST-{uuid.uuid4()}"})
        assert r.status_code == 401

    def test_blocklist_get_no_auth_strict_401(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/blocklist",
                           params={"device_id": f"TEST-{uuid.uuid4()}"})
        assert r.status_code == 401

    def test_premium_status_no_auth_strict_401(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/premium/status",
                           params={"device_id": f"TEST-{uuid.uuid4()}"})
        assert r.status_code == 401

    def test_lock_start_no_auth_strict_401(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/lock/start",
                            json={"device_id": "x", "duration_seconds": 60,
                                  "confirmation": "I AGREE"})
        assert r.status_code == 401

    def test_whitelist_post_no_auth_strict_401(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/whitelist",
                            json={"device_id": "x", "packages": []})
        assert r.status_code == 401

    def test_blocklist_post_no_auth_strict_401(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/blocklist",
                            json={"device_id": "x", "categories": [],
                                  "custom_packages": []})
        assert r.status_code == 401

    def test_account_link_no_auth_strict_401(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/account/link",
                            json={"device_id": "x", "email": "a@b.com"})
        assert r.status_code == 401

    def test_account_delete_no_auth_strict_401(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/account/delete",
                            json={"device_id": "x", "confirm": "DELETE"})
        assert r.status_code == 401

    def test_google_play_verify_no_auth_strict_401(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/premium/google-play-verify",
                            json={"device_id": "x",
                                  "product_id": "ironlock_monthly",
                                  "purchase_token": "t"})
        assert r.status_code == 401

    def test_valid_token_still_works_strict(self, api_client):
        did = f"TEST-{uuid.uuid4()}"
        j = _register_device(api_client, did)
        r = api_client.get(
            f"{BASE_URL}/api/lock/status",
            params={"device_id": did},
            headers={"Authorization": f"Bearer {j['device_token']}"},
        )
        assert r.status_code == 200


class TestSec003StrictMode:
    """Flip PUBSUB_VERIFY_TOKENS=true → RTDN webhook must reject without
    a valid OIDC bearer."""

    @classmethod
    def setup_class(cls):
        cls._original = ENV_PATH.read_text()
        _set_env("PUBSUB_VERIFY_TOKENS", "true")
        _set_env("PUBSUB_OIDC_AUDIENCE", "https://test.example.com/rtdn")
        _restart_backend()

    @classmethod
    def teardown_class(cls):
        ENV_PATH.write_text(cls._original)
        _restart_backend()

    def test_rtdn_no_auth_header_401(self, api_client):
        r = api_client.post(f"{BASE_URL}/api/premium/rtdn", json={})
        assert r.status_code == 401, r.text

    def test_rtdn_invalid_bearer_401(self, api_client):
        r = api_client.post(
            f"{BASE_URL}/api/premium/rtdn",
            json={},
            headers={"Authorization": "Bearer invalid-jwt"},
        )
        assert r.status_code == 401, r.text

    def test_rtdn_bad_header_format_401(self, api_client):
        r = api_client.post(
            f"{BASE_URL}/api/premium/rtdn",
            json={},
            headers={"Authorization": "Basic foo"},
        )
        assert r.status_code == 401
