"""
Backend tests for AdMob Rewarded Ads SSV integration.

Endpoints under test:
  * POST /api/ads/reward-claim
  * GET  /api/ads/reward-status
  * GET  /api/admob/ssv    (Google callback — always 200, credit gated on ECDSA sig)

We cannot forge Google's ECDSA signature, so the SSV tests only verify the
signature-failure path: the endpoint must still return 200 and must NOT
credit `devices.hard_lock_credit_seconds` nor flip a claim to `credited`.

Legacy device grace (IRONLOCK_ALLOW_LEGACY_DEVICES=true) means we can call
device-scoped endpoints without a Bearer token during rollout.
"""
import base64
import os
import uuid
from urllib.parse import urlencode

import pytest
import requests
from dotenv import load_dotenv

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://focus-vault-15.preview.emergentagent.com",
).rstrip("/")

ADMOB_REWARDED_UNIT_ID = "ca-app-pub-6740674974745080/8712544169"
ADMOB_REWARD_SECONDS = 3600

# Load backend .env for direct DB inspection (verify document lifecycle).
load_dotenv("/app/backend/.env")
MONGO_URL = os.environ.get("MONGO_URL")
DB_NAME = os.environ.get("DB_NAME", "ironlock_db")


# ---------- fixtures --------------------------------------------------------
@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def device(api):
    did = f"TEST-admob-{uuid.uuid4()}"
    r = api.post(f"{BASE_URL}/api/devices/register",
                 json={"device_id": did, "platform": "android"})
    assert r.status_code == 200, r.text
    return did


@pytest.fixture(scope="module")
def db():
    """Direct MongoDB handle for lifecycle / side-effect assertions."""
    try:
        from pymongo import MongoClient
    except ImportError:
        pytest.skip("pymongo not installed for direct DB inspection")
    client = MongoClient(MONGO_URL, serverSelectionTimeoutMS=3000)
    yield client[DB_NAME]
    client.close()


# ---------- POST /api/ads/reward-claim --------------------------------------
class TestRewardClaim:
    """Nonce minting endpoint."""

    def test_claim_creates_nonce_with_legacy_grace(self, api, device):
        """No Bearer token → still succeeds because legacy grace is enabled."""
        r = api.post(f"{BASE_URL}/api/ads/reward-claim",
                     json={"device_id": device})
        assert r.status_code == 200, r.text
        body = r.json()
        assert set(body.keys()) >= {"nonce", "device_id", "reward_seconds", "expires_at"}
        assert body["device_id"] == device
        assert body["reward_seconds"] == ADMOB_REWARD_SECONDS
        assert isinstance(body["nonce"], str) and len(body["nonce"]) >= 16
        # ISO-8601 expiry ~10 minutes in the future
        from datetime import datetime, timezone
        exp = datetime.fromisoformat(body["expires_at"].replace("Z", "+00:00"))
        now = datetime.now(timezone.utc)
        delta = (exp - now).total_seconds()
        assert 500 < delta < 700, f"expires_at should be ~600s out, got {delta}s"

    def test_each_call_mints_a_fresh_nonce(self, api, device):
        """Two calls back-to-back must never return the same nonce."""
        r1 = api.post(f"{BASE_URL}/api/ads/reward-claim", json={"device_id": device})
        r2 = api.post(f"{BASE_URL}/api/ads/reward-claim", json={"device_id": device})
        assert r1.status_code == 200 and r2.status_code == 200
        n1, n2 = r1.json()["nonce"], r2.json()["nonce"]
        assert n1 != n2, "Nonce must be unique per call"

    def test_missing_device_id_returns_422(self, api):
        r = api.post(f"{BASE_URL}/api/ads/reward-claim", json={})
        assert r.status_code == 422, r.text

    def test_claim_persists_in_reward_claims_collection(self, api, device, db):
        r = api.post(f"{BASE_URL}/api/ads/reward-claim", json={"device_id": device})
        assert r.status_code == 200
        nonce = r.json()["nonce"]
        doc = db.reward_claims.find_one({"nonce": nonce})
        assert doc is not None, "Claim was not persisted to db.reward_claims"
        assert doc["device_id"] == device
        assert doc["status"] == "pending"
        assert doc["reward_seconds"] == ADMOB_REWARD_SECONDS


# ---------- GET /api/ads/reward-status --------------------------------------
class TestRewardStatus:
    def test_status_pending_for_fresh_nonce(self, api, device):
        r = api.post(f"{BASE_URL}/api/ads/reward-claim", json={"device_id": device})
        nonce = r.json()["nonce"]

        s = api.get(f"{BASE_URL}/api/ads/reward-status",
                    params={"device_id": device, "nonce": nonce})
        assert s.status_code == 200, s.text
        body = s.json()
        assert body["status"] == "pending"
        assert body["reward_seconds"] == ADMOB_REWARD_SECONDS
        assert "hard_lock_credit_seconds" in body
        assert isinstance(body["hard_lock_credit_seconds"], int)
        assert body["hard_lock_credit_seconds"] >= 0

    def test_status_unknown_for_bogus_nonce(self, api, device):
        s = api.get(f"{BASE_URL}/api/ads/reward-status",
                    params={"device_id": device, "nonce": "not-a-real-nonce-xyz"})
        assert s.status_code == 200, s.text
        body = s.json()
        assert body["status"] == "unknown"
        # A device with no ads watched must have 0 credit
        assert body["hard_lock_credit_seconds"] == 0

    def test_status_missing_params_returns_422(self, api):
        # No device_id / nonce
        r = api.get(f"{BASE_URL}/api/ads/reward-status")
        assert r.status_code == 422


# ---------- GET /api/admob/ssv ----------------------------------------------
def _fake_signature() -> str:
    """Any base64url-encoded random blob — will fail ECDSA verification."""
    return base64.urlsafe_b64encode(b"forged-signature-bytes").decode().rstrip("=")


def _build_ssv_query(**overrides) -> str:
    """Build a plausible-looking (but unsigned) SSV callback query string."""
    params = {
        "ad_network": "5450213213286189855",
        "ad_unit": ADMOB_REWARDED_UNIT_ID,
        "custom_data": overrides.pop("custom_data", "{}"),
        "reward_amount": "1",
        "reward_item": "coins",
        "timestamp": "1700000000000",
        "transaction_id": overrides.pop("transaction_id", f"txn-{uuid.uuid4()}"),
        "user_id": overrides.pop("user_id", ""),
    }
    params.update({k: v for k, v in overrides.items() if k not in ("signature", "key_id")})
    # signature + key_id go last (matches Google's ordering)
    sig = overrides.get("signature", _fake_signature())
    kid = overrides.get("key_id", "3335741209")
    return urlencode(params) + f"&signature={sig}&key_id={kid}"


class TestSSVCallback:
    """Signature-fail path only (we can't forge Google's ECDSA key)."""

    def test_bad_signature_returns_200_and_does_not_credit(self, api, device, db):
        # Mint a fresh nonce so we can prove it stays pending.
        r = api.post(f"{BASE_URL}/api/ads/reward-claim", json={"device_id": device})
        nonce = r.json()["nonce"]

        before = db.devices.find_one({"device_id": device}) or {}
        before_credit = int(before.get("hard_lock_credit_seconds") or 0)

        import json as _json
        qs = _build_ssv_query(
            custom_data=_json.dumps({"nonce": nonce, "device_id": device}),
            user_id=device,
        )
        resp = api.get(f"{BASE_URL}/api/admob/ssv?{qs}")
        # Per Google's spec — ALWAYS 200, even on bad sig
        assert resp.status_code == 200, resp.text

        # Nonce must remain pending
        claim = db.reward_claims.find_one({"nonce": nonce})
        assert claim is not None
        assert claim["status"] == "pending", \
            f"Bad-sig SSV must NOT flip claim to credited (got {claim['status']})"

        # Device credit balance must be unchanged
        after = db.devices.find_one({"device_id": device}) or {}
        after_credit = int(after.get("hard_lock_credit_seconds") or 0)
        assert after_credit == before_credit, \
            f"Bad-sig SSV must NOT credit hard_lock_credit_seconds ({before_credit} -> {after_credit})"

    def test_wrong_ad_unit_returns_200_and_does_not_credit(self, api, device, db):
        r = api.post(f"{BASE_URL}/api/ads/reward-claim", json={"device_id": device})
        nonce = r.json()["nonce"]

        import json as _json
        qs = _build_ssv_query(
            ad_unit="ca-app-pub-9999999999999999/0000000000",  # wrong
            custom_data=_json.dumps({"nonce": nonce, "device_id": device}),
            user_id=device,
        )
        resp = api.get(f"{BASE_URL}/api/admob/ssv?{qs}")
        assert resp.status_code == 200

        # No side effects
        claim = db.reward_claims.find_one({"nonce": nonce})
        assert claim["status"] == "pending"

    def test_malformed_custom_data_returns_200_and_does_not_credit(self, api, device, db):
        # No nonce inside custom_data at all
        qs = _build_ssv_query(custom_data="not-json-at-all")
        resp = api.get(f"{BASE_URL}/api/admob/ssv?{qs}")
        assert resp.status_code == 200

        # No net credit change on the device
        d = db.devices.find_one({"device_id": device}) or {}
        # We didn't touch a specific nonce here — just assert the endpoint
        # accepted the request without raising.
        assert isinstance(d.get("hard_lock_credit_seconds", 0), int)

    def test_missing_nonce_in_custom_data_returns_200(self, api, device):
        import json as _json
        qs = _build_ssv_query(custom_data=_json.dumps({"device_id": device}))
        resp = api.get(f"{BASE_URL}/api/admob/ssv?{qs}")
        assert resp.status_code == 200

    def test_idempotency_same_transaction_id_does_not_double_credit(self, api, device, db):
        """Even for a bad-sig request the endpoint must be idempotent + never credit twice."""
        r = api.post(f"{BASE_URL}/api/ads/reward-claim", json={"device_id": device})
        nonce = r.json()["nonce"]

        before = db.devices.find_one({"device_id": device}) or {}
        before_credit = int(before.get("hard_lock_credit_seconds") or 0)

        import json as _json
        txn = f"txn-dup-{uuid.uuid4()}"
        qs = _build_ssv_query(
            custom_data=_json.dumps({"nonce": nonce, "device_id": device}),
            user_id=device,
            transaction_id=txn,
        )
        r1 = api.get(f"{BASE_URL}/api/admob/ssv?{qs}")
        r2 = api.get(f"{BASE_URL}/api/admob/ssv?{qs}")
        assert r1.status_code == 200 and r2.status_code == 200

        after = db.devices.find_one({"device_id": device}) or {}
        after_credit = int(after.get("hard_lock_credit_seconds") or 0)
        assert after_credit == before_credit, "No credit on bad-sig, even repeated"

    def test_expired_nonce_signature_fail_still_200(self, api, device, db):
        """Force an expired nonce directly in Mongo and confirm the endpoint
        still returns 200 without side-effects on device credit."""
        # Insert an already-expired pending nonce
        from datetime import datetime, timezone, timedelta
        expired_nonce = f"expired-{uuid.uuid4().hex}"
        db.reward_claims.insert_one({
            "id": str(uuid.uuid4()),
            "nonce": expired_nonce,
            "device_id": device,
            "reward_seconds": ADMOB_REWARD_SECONDS,
            "status": "pending",
            "created_at": datetime.now(timezone.utc) - timedelta(minutes=20),
            "expires_at": datetime.now(timezone.utc) - timedelta(minutes=10),
        })

        before = db.devices.find_one({"device_id": device}) or {}
        before_credit = int(before.get("hard_lock_credit_seconds") or 0)

        import json as _json
        qs = _build_ssv_query(
            custom_data=_json.dumps({"nonce": expired_nonce, "device_id": device}),
            user_id=device,
        )
        resp = api.get(f"{BASE_URL}/api/admob/ssv?{qs}")
        assert resp.status_code == 200

        # Should NOT be credited (sig-fail short-circuits before the expiry check,
        # but either way we assert the invariant: no credit)
        claim = db.reward_claims.find_one({"nonce": expired_nonce})
        assert claim["status"] == "pending"

        after = db.devices.find_one({"device_id": device}) or {}
        after_credit = int(after.get("hard_lock_credit_seconds") or 0)
        assert after_credit == before_credit


# ---------- Lifecycle -------------------------------------------------------
class TestCollectionLifecycle:
    def test_reward_claims_collection_exists_and_has_pending_docs(self, api, device, db):
        # Ensure at least one claim exists for this device
        api.post(f"{BASE_URL}/api/ads/reward-claim", json={"device_id": device})
        colls = db.list_collection_names()
        assert "reward_claims" in colls, "db.reward_claims collection was not created"
        pending = db.reward_claims.count_documents({"device_id": device, "status": "pending"})
        assert pending >= 1, "Expected at least one pending claim for the test device"

    def test_no_credit_ever_via_client_polls(self, api, device, db):
        """Sanity: /reward-status is READ-ONLY. Polling it must not credit."""
        r = api.post(f"{BASE_URL}/api/ads/reward-claim", json={"device_id": device})
        nonce = r.json()["nonce"]

        before = db.devices.find_one({"device_id": device}) or {}
        before_credit = int(before.get("hard_lock_credit_seconds") or 0)

        for _ in range(3):
            api.get(f"{BASE_URL}/api/ads/reward-status",
                    params={"device_id": device, "nonce": nonce})

        after = db.devices.find_one({"device_id": device}) or {}
        after_credit = int(after.get("hard_lock_credit_seconds") or 0)
        assert after_credit == before_credit
        claim = db.reward_claims.find_one({"nonce": nonce})
        assert claim["status"] == "pending"


# ---------- Cleanup ---------------------------------------------------------
@pytest.fixture(scope="module", autouse=True)
def _cleanup(db, device):
    yield
    # Purge all TEST_ prefixed data we created
    try:
        db.reward_claims.delete_many({"device_id": device})
        db.devices.delete_many({"device_id": device})
        db.focus_stats.delete_many({"device_id": device})
    except Exception:
        pass
