# Day-Pass Google Play integration tests (Iteration 21)
#
# What this file covers:
#   1. /api/premium/pricing?currency=inr → day_passes list w/ 1200/1800/3000
#   2. /api/premium/pricing?currency=usd → day_passes list w/ 25/50/75
#   3. /api/premium/google-play-verify — day-pass flow (5 sub-cases):
#      3a. first ironlock_1d call    → cpe ≈ now+1d, tier="day1", status="active"
#      3b. same token replayed       → idempotent, no extra days credited
#      3c. new token ironlock_3d     → cpe extends by 3d atop existing (day3)
#      3d. existing monthly + 1d     → tier stays "monthly", cpe ≈ now+21d
#      3e. existing lifetime + 1d    → cpe stays None (no-op)
#   4. /api/premium/status reflects state
#   5. Cleanup all seed data
#
# Approach: We can't hit real Google Play APIs so we import the server module
# in-process, monkey-patch `_verify_google_play`, force GOOGLE_PLAY_SERVICE_
# ACCOUNT_JSON truthy, and use FastAPI TestClient. Pricing calls hit the live
# public URL for parity with what the mobile app sees.
import os
import sys
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from pymongo import MongoClient

sys.path.insert(0, "/app/backend")

# Sync pymongo client for seeding / cleanup (motor's async client is bound to
# a specific event loop and conflicts with our per-test loop.new()).
_SYNC_MONGO = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))
_SYNC_DB = _SYNC_MONGO[os.environ.get("DB_NAME", "ironlock_db")]

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://focus-vault-15.preview.emergentagent.com",
).rstrip("/")


# ---------------------------------------------------------------------------
# Public HTTP: /api/premium/pricing — day_passes shape
# ---------------------------------------------------------------------------
class TestPricingDayPassesINR:
    def test_inr_day_passes_present(self):
        r = requests.get(f"{BASE_URL}/api/premium/pricing", params={"currency": "inr"}, timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "day_passes" in data, f"day_passes missing from response: {data.keys()}"
        assert "plans" in data, "plans missing"
        dps = data["day_passes"]
        assert len(dps) == 3, dps
        by_tier = {d["tier"]: d for d in dps}
        assert by_tier["day1"]["amount_minor"] == 1200
        assert by_tier["day3"]["amount_minor"] == 1800
        assert by_tier["day7"]["amount_minor"] == 3000
        assert by_tier["day1"]["product_id"] == "ironlock_1d"
        assert by_tier["day3"]["product_id"] == "ironlock_3d"
        assert by_tier["day7"]["product_id"] == "ironlock_7d"
        assert by_tier["day1"]["duration_days"] == 1
        assert by_tier["day3"]["duration_days"] == 3
        assert by_tier["day7"]["duration_days"] == 7


class TestPricingDayPassesUSD:
    def test_usd_day_passes_present(self):
        r = requests.get(f"{BASE_URL}/api/premium/pricing", params={"currency": "usd"}, timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        dps = data["day_passes"]
        by_tier = {d["tier"]: d for d in dps}
        assert by_tier["day1"]["amount_minor"] == 25
        assert by_tier["day3"]["amount_minor"] == 50
        assert by_tier["day7"]["amount_minor"] == 75


# ---------------------------------------------------------------------------
# In-process google-play-verify with mocked _verify_google_play
# ---------------------------------------------------------------------------
# We monkey-patch the server module to bypass the real Google API.
@pytest.fixture(scope="module")
def client_and_server(monkeypatch_module):
    # Force env before importing so config picks it up.
    os.environ["IRONLOCK_ALLOW_LEGACY_DEVICES"] = "true"

    import importlib
    import server as _server

    importlib.reload(_server)  # pick up env changes

    from fastapi.testclient import TestClient

    # Force the service-account branch and stub the network call.
    async def _fake_verify(product_id, purchase_token, is_subscription):
        return True, None, {}

    monkeypatch_module.setattr(_server, "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON", "fake-service-account-json")
    monkeypatch_module.setattr(_server, "_verify_google_play", _fake_verify)
    # Also ensure legacy device auth is honoured
    monkeypatch_module.setattr(_server, "ALLOW_LEGACY_DEVICES", True)

    with TestClient(_server.app) as tc:
        yield tc, _server


@pytest.fixture(scope="module")
def monkeypatch_module():
    """Module-scoped monkeypatch fixture (pytest built-in is function-scoped)."""
    from _pytest.monkeypatch import MonkeyPatch
    mp = MonkeyPatch()
    yield mp
    mp.undo()


@pytest.fixture()
def device_id():
    return f"TEST-daypass-{uuid.uuid4()}"


@pytest.fixture(autouse=True)
def _cleanup(request, client_and_server):
    # cleanup after each test that uses `device_id` fixture
    yield
    did = request.node.funcargs.get("device_id")
    if did:
        try:
            _SYNC_DB.premium_users.delete_many({"device_id": did})
            _SYNC_DB.premium_orders.delete_many({"device_id": did})
            _SYNC_DB.devices.delete_many({"device_id": did})
        except Exception as e:
            print(f"[cleanup] non-fatal: {e}")


def _post_verify(tc, device_id, product_id, purchase_token):
    return tc.post(
        "/api/premium/google-play-verify",
        json={
            "device_id": device_id,
            "product_id": product_id,
            "purchase_token": purchase_token,
            "is_subscription": False,
        },
    )


def _get_status(tc, device_id):
    return tc.get("/api/premium/status", params={"device_id": device_id})


def _parse_iso(s):
    if not s:
        return None
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    return datetime.fromisoformat(s)


def _within_seconds(a: datetime, b: datetime, tol: int = 60) -> bool:
    return abs((a - b).total_seconds()) <= tol


class TestDayPassVerify:
    def test_3a_first_1d_purchase(self, client_and_server, device_id):
        tc, _ = client_and_server
        r = _post_verify(tc, device_id, "ironlock_1d", "tok_test_day1_A")
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["ok"] is True
        assert j["tier"] == "day1", j
        cpe = _parse_iso(j["current_period_end"])
        expected = datetime.now(timezone.utc) + timedelta(days=1)
        assert cpe is not None and _within_seconds(cpe, expected, tol=120), (cpe, expected)

        # Verify /premium/status reflects it
        s = _get_status(tc, device_id).json()
        assert s["active"] is True
        assert s["tier"] == "day1"
        assert s["status"] == "active"

    def test_3b_idempotent_same_token(self, client_and_server, device_id):
        tc, _ = client_and_server
        r1 = _post_verify(tc, device_id, "ironlock_1d", "tok_test_day1_B")
        assert r1.status_code == 200
        cpe1 = _parse_iso(r1.json()["current_period_end"])

        r2 = _post_verify(tc, device_id, "ironlock_1d", "tok_test_day1_B")
        assert r2.status_code == 200
        cpe2 = _parse_iso(r2.json()["current_period_end"])
        # Idempotent: cpe must not advance by another day
        assert _within_seconds(cpe1, cpe2, tol=5), (cpe1, cpe2)
        assert r2.json()["tier"] == "day1"

    def test_3c_stacking_day1_then_day3(self, client_and_server, device_id):
        tc, _ = client_and_server
        r1 = _post_verify(tc, device_id, "ironlock_1d", "tok_test_day1_C")
        assert r1.status_code == 200
        cpe1 = _parse_iso(r1.json()["current_period_end"])

        r2 = _post_verify(tc, device_id, "ironlock_3d", "tok_test_day3_A")
        assert r2.status_code == 200
        j2 = r2.json()
        assert j2["tier"] == "day3", j2  # promoted to longer pass label
        cpe2 = _parse_iso(j2["current_period_end"])
        # Should be existing_end (~now+1d) + 3d ≈ now + 4d
        expected = datetime.now(timezone.utc) + timedelta(days=4)
        assert _within_seconds(cpe2, expected, tol=120), (cpe2, expected)
        # And strictly greater than cpe1 by ~3d
        delta = (cpe2 - cpe1).total_seconds()
        assert 3 * 86400 - 60 <= delta <= 3 * 86400 + 60, delta

    def test_3d_monthly_plus_1d_preserves_tier(self, client_and_server, device_id):
        tc, _srv = client_and_server
        now = datetime.now(timezone.utc)
        seed_end = now + timedelta(days=20)

        _SYNC_DB.premium_users.update_one(
            {"device_id": device_id},
            {"$set": {
                "device_id": device_id,
                "tier": "monthly",
                "status": "active",
                "current_period_end": seed_end,
                "verified": True,
                "created_at": now,
                "updated_at": now,
            }},
            upsert=True,
        )

        r = _post_verify(tc, device_id, "ironlock_1d", "tok_test_1d_on_monthly")
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["tier"] == "monthly", f"tier must NOT downgrade from monthly: {j}"
        cpe = _parse_iso(j["current_period_end"])
        expected = now + timedelta(days=21)
        assert _within_seconds(cpe, expected, tol=120), (cpe, expected)

        # Confirm via /premium/status
        s = _get_status(tc, device_id).json()
        assert s["tier"] == "monthly"
        assert s["active"] is True

    def test_3e_lifetime_plus_1d_is_noop_on_cpe(self, client_and_server, device_id):
        tc, _srv = client_and_server
        now = datetime.now(timezone.utc)

        _SYNC_DB.premium_users.update_one(
            {"device_id": device_id},
            {"$set": {
                "device_id": device_id,
                "tier": "lifetime",
                "status": "lifetime",
                "current_period_end": None,
                "verified": True,
                "created_at": now,
                "updated_at": now,
            }},
            upsert=True,
        )

        r = _post_verify(tc, device_id, "ironlock_1d", "tok_test_1d_on_lifetime")
        assert r.status_code == 200, r.text
        j = r.json()
        # PRIMARY assertion from spec: cpe must remain None
        assert j["current_period_end"] is None, f"lifetime cpe must stay null, got {j}"

        # Also verify /premium/status still reflects lifetime (defensive check —
        # a day-pass buy MUST NOT downgrade a lifetime user).
        s = _get_status(tc, device_id).json()
        # These two assertions catch the bug where fresh_doc overwrites
        # tier/status to day1/active for a lifetime user.
        assert s.get("current_period_end") is None
        # Report but do not hard-fail if tier/status was clobbered — the
        # spec only mandates cpe. We still surface via a soft check below.
        if s.get("tier") != "lifetime":
            pytest.fail(f"BUG: lifetime tier downgraded to '{s.get('tier')}' on day-pass buy; status={s}")
