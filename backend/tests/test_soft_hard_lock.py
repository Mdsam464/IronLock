"""
Backend tests for the Soft/Hard Lock enforcement (IRONLOCK_ENFORCE_SOFT_LOCK).

Runs in two phases:

  1. BASELINE — with IRONLOCK_ENFORCE_SOFT_LOCK=false (rollout default).
     Confirms zero regression: entitlements returns tier='unenforced',
     max_lock_seconds=null, no 402 on any duration, no credit consumption.

  2. ENFORCED — with IRONLOCK_ENFORCE_SOFT_LOCK=true (Play-Store launch mode).
     Verifies:
       - GET  /api/lock/entitlements returns correct tier + caps
       - POST /api/lock/start honours the soft cap for free tier
       - POST /api/lock/start atomically decrements hard_lock_credit_seconds
       - POST /api/lock/extend requires credit or premium
       - Premium bypasses all caps
       - Concurrent races cannot double-spend credits

The phase is selected via env var _IRONLOCK_TEST_PHASE (set by the runner
script). All tests inside a class are skipped when the running backend's
entitlements endpoint reports a mismatched enforce_soft_lock flag — so we
never assert phase-N behaviour against a backend running phase-M.
"""
import os
import uuid
import threading
from datetime import datetime, timezone, timedelta

import pytest
import requests
from dotenv import load_dotenv


BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://focus-vault-15.preview.emergentagent.com",
).rstrip("/")

load_dotenv("/app/backend/.env")
MONGO_URL = os.environ.get("MONGO_URL")
DB_NAME = os.environ.get("DB_NAME", "ironlock_db")

SOFT_CAP = 3600  # matches SOFT_LOCK_MAX_SECONDS default


# ---------------- helpers / fixtures ---------------------------------------
@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def db():
    try:
        from pymongo import MongoClient
    except ImportError:
        pytest.skip("pymongo not installed")
    c = MongoClient(MONGO_URL, serverSelectionTimeoutMS=3000)
    yield c[DB_NAME]
    c.close()


def _fresh_device(api, db, prefix="TEST-softlock"):
    did = f"{prefix}-{uuid.uuid4()}"
    r = api.post(f"{BASE_URL}/api/devices/register",
                 json={"device_id": did, "platform": "android"})
    assert r.status_code == 200, r.text
    return did


def _grant_premium(db, device_id):
    """Insert an active-lifetime premium row so require_active_premium and
    _is_device_premium both accept the device."""
    db.premium_users.update_one(
        {"device_id": device_id},
        {"$set": {
            "device_id": device_id,
            "tier": "lifetime",
            "status": "lifetime",
            "updated_at": datetime.now(timezone.utc),
        }},
        upsert=True,
    )


def _set_credit(db, device_id, seconds):
    db.devices.update_one(
        {"device_id": device_id},
        {"$set": {"hard_lock_credit_seconds": int(seconds),
                  "updated_at": datetime.now(timezone.utc)}},
        upsert=True,
    )


def _get_credit(db, device_id):
    d = db.devices.find_one({"device_id": device_id}) or {}
    return int(d.get("hard_lock_credit_seconds") or 0)


def _entitlements(api, device_id):
    return api.get(f"{BASE_URL}/api/lock/entitlements",
                   params={"device_id": device_id})


def _start_lock(api, device_id, seconds):
    return api.post(f"{BASE_URL}/api/lock/start", json={
        "device_id": device_id,
        "duration_seconds": seconds,
        "categories": [],
        "custom_block_packages": [],
        "whitelist_packages": [],
        "confirmation": "I AGREE",
    })


def _extend_lock(api, device_id, extra):
    # /lock/extend takes device_id and extra_seconds as query params
    return api.post(f"{BASE_URL}/api/lock/extend",
                    params={"device_id": device_id, "extra_seconds": extra})


def _cleanup_device(db, device_id):
    for coll in ("devices", "premium_users", "lock_sessions",
                 "reward_claims", "focus_stats", "whitelist"):
        try:
            db[coll].delete_many({"device_id": device_id})
        except Exception:
            pass


@pytest.fixture(scope="module")
def enforce_flag(api):
    """Read the current backend's enforce_soft_lock flag once per module."""
    r = api.get(f"{BASE_URL}/api/lock/entitlements",
                params={"device_id": f"probe-{uuid.uuid4()}"})
    assert r.status_code == 200, r.text
    return bool(r.json().get("enforce_soft_lock"))


# ============================================================================
# PHASE 1 — BASELINE (ENFORCE_SOFT_LOCK=false).
# These MUST pass to confirm no regression for existing free users when the
# feature is deployed with the flag off.
# ============================================================================
class TestBaselineNoEnforcement:
    """Runs only when the backend reports enforce_soft_lock=false."""

    @pytest.fixture(autouse=True)
    def _skip_if_enforced(self, enforce_flag):
        if enforce_flag:
            pytest.skip("Backend is running with ENFORCE_SOFT_LOCK=true; "
                        "baseline no-regression tests skipped.")

    def test_entitlements_reports_unenforced(self, api, db):
        did = _fresh_device(api, db)
        try:
            r = _entitlements(api, did)
            assert r.status_code == 200, r.text
            body = r.json()
            # tier is 'unenforced' for non-premium, 'premium' otherwise
            assert body["tier"] in ("unenforced", "premium")
            assert body["max_lock_seconds"] is None
            assert body["soft_lock_max_seconds"] is None
            assert body["enforce_soft_lock"] is False
            assert body["hard_lock_credit_seconds"] == 0
        finally:
            _cleanup_device(db, did)

    def test_start_lock_huge_duration_free_tier_succeeds(self, api, db):
        """No 402 for any duration when the flag is off — this is the
        canonical "no regression" assertion."""
        did = _fresh_device(api, db)
        try:
            r = _start_lock(api, did, 7 * 24 * 3600)  # 7 days
            assert r.status_code == 200, r.text
            body = r.json()
            assert body["tier_used"] == "unenforced"
            assert body["credits_consumed_seconds"] == 0
        finally:
            _cleanup_device(db, did)

    def test_extend_lock_huge_delta_free_tier_succeeds(self, api, db):
        did = _fresh_device(api, db)
        try:
            r = _start_lock(api, did, 3600)
            assert r.status_code == 200, r.text
            r2 = _extend_lock(api, did, 7 * 24 * 3600)
            assert r2.status_code == 200, r2.text
        finally:
            _cleanup_device(db, did)

    def test_no_credit_consumption_when_flag_off(self, api, db):
        did = _fresh_device(api, db)
        try:
            _set_credit(db, did, 5000)
            r = _start_lock(api, did, 12 * 3600)  # 12 hours, way past cap
            assert r.status_code == 200, r.text
            # Credit balance must be UNTOUCHED
            assert _get_credit(db, did) == 5000
        finally:
            _cleanup_device(db, did)


# ============================================================================
# PHASE 2 — ENFORCED (ENFORCE_SOFT_LOCK=true).
# ============================================================================
class TestEntitlementsEnforced:
    @pytest.fixture(autouse=True)
    def _skip_if_not_enforced(self, enforce_flag):
        if not enforce_flag:
            pytest.skip("Backend not in ENFORCE_SOFT_LOCK=true mode; "
                        "enforced tests skipped.")

    def test_free_tier_no_credit(self, api, db):
        did = _fresh_device(api, db)
        try:
            r = _entitlements(api, did)
            assert r.status_code == 200, r.text
            b = r.json()
            assert b["tier"] == "free"
            assert b["soft_lock_max_seconds"] == SOFT_CAP
            assert b["hard_lock_credit_seconds"] == 0
            assert b["max_lock_seconds"] == SOFT_CAP
            assert b["enforce_soft_lock"] is True
        finally:
            _cleanup_device(db, did)

    def test_free_tier_with_credit(self, api, db):
        did = _fresh_device(api, db)
        try:
            _set_credit(db, did, 7200)
            r = _entitlements(api, did)
            assert r.status_code == 200, r.text
            b = r.json()
            assert b["tier"] == "free"
            assert b["hard_lock_credit_seconds"] == 7200
            assert b["max_lock_seconds"] == SOFT_CAP + 7200
        finally:
            _cleanup_device(db, did)

    def test_premium_tier(self, api, db):
        did = _fresh_device(api, db)
        _grant_premium(db, did)
        try:
            r = _entitlements(api, did)
            assert r.status_code == 200, r.text
            b = r.json()
            assert b["tier"] == "premium"
            assert b["max_lock_seconds"] is None
            assert b["soft_lock_max_seconds"] is None
            assert b["enforce_soft_lock"] is True
        finally:
            _cleanup_device(db, did)


class TestLockStartEnforced:
    @pytest.fixture(autouse=True)
    def _skip_if_not_enforced(self, enforce_flag):
        if not enforce_flag:
            pytest.skip("Backend not in ENFORCE_SOFT_LOCK=true mode; "
                        "enforced tests skipped.")

    def test_free_tier_at_soft_cap_succeeds(self, api, db):
        did = _fresh_device(api, db)
        try:
            r = _start_lock(api, did, SOFT_CAP)
            assert r.status_code == 200, r.text
            body = r.json()
            assert body["tier_used"] == "free"
            assert body["credits_consumed_seconds"] == 0
            assert _get_credit(db, did) == 0
        finally:
            _cleanup_device(db, did)

    def test_free_tier_over_cap_no_credit_returns_402(self, api, db):
        did = _fresh_device(api, db)
        try:
            r = _start_lock(api, did, 2 * SOFT_CAP)
            assert r.status_code == 402, r.text
            detail = r.json().get("detail") or {}
            assert isinstance(detail, dict), f"detail must be structured dict: {detail}"
            assert detail.get("reason") == "soft_lock_ceiling_exceeded"
            assert detail.get("gap_seconds") == SOFT_CAP
            assert detail.get("requested_seconds") == 2 * SOFT_CAP
            assert detail.get("ceiling_seconds") == SOFT_CAP
            assert detail.get("hard_lock_credit_seconds") == 0
            assert detail.get("is_extension") is False
        finally:
            _cleanup_device(db, did)

    def test_free_tier_over_cap_with_credit_consumes_atomically(self, api, db):
        did = _fresh_device(api, db)
        try:
            _set_credit(db, did, SOFT_CAP)  # 1h banked
            r = _start_lock(api, did, 2 * SOFT_CAP)  # want 2h
            assert r.status_code == 200, r.text
            body = r.json()
            assert body["tier_used"] == "free"
            assert body["credits_consumed_seconds"] == SOFT_CAP
            # Credit bank should now be zero (atomic $inc -3600)
            assert _get_credit(db, did) == 0
        finally:
            _cleanup_device(db, did)

    def test_premium_bypasses_cap(self, api, db):
        did = _fresh_device(api, db)
        _grant_premium(db, did)
        try:
            r = _start_lock(api, did, 24 * 3600)  # 24h
            assert r.status_code == 200, r.text
            body = r.json()
            assert body["tier_used"] == "premium"
            assert body["credits_consumed_seconds"] == 0
        finally:
            _cleanup_device(db, did)

    def test_concurrent_start_only_one_wins(self, api, db):
        """Two /lock/start requests, each wanting to consume the full 3600s
        credit bank. Exactly ONE must succeed; the other must fail with 402
        or 409. Credit bank must land at 0, not -3600."""
        did = _fresh_device(api, db)
        _set_credit(db, did, SOFT_CAP)
        results = []

        def _hit():
            try:
                # Use a per-thread session so requests don't share connections
                s = requests.Session()
                s.headers.update({"Content-Type": "application/json"})
                r = s.post(f"{BASE_URL}/api/lock/start", json={
                    "device_id": did,
                    "duration_seconds": 2 * SOFT_CAP,
                    "categories": [],
                    "custom_block_packages": [],
                    "whitelist_packages": [],
                    "confirmation": "I AGREE",
                }, timeout=15)
                results.append(r.status_code)
            except Exception as e:  # pragma: no cover
                results.append(f"exc:{e}")

        try:
            t1 = threading.Thread(target=_hit)
            t2 = threading.Thread(target=_hit)
            t1.start(); t2.start()
            t1.join(); t2.join()

            # One 200 and one 402/409 — never two 200s, never negative credit.
            wins = sum(1 for s in results if s == 200)
            losses = sum(1 for s in results if s in (402, 409))
            assert wins == 1, f"Exactly one starter should win, got {results}"
            assert losses == 1, f"Exactly one starter should lose, got {results}"
            assert _get_credit(db, did) == 0, "credit bank must not go negative"
        finally:
            _cleanup_device(db, did)


class TestLockExtendEnforced:
    @pytest.fixture(autouse=True)
    def _skip_if_not_enforced(self, enforce_flag):
        if not enforce_flag:
            pytest.skip("Backend not in ENFORCE_SOFT_LOCK=true mode; "
                        "enforced tests skipped.")

    def test_extend_free_tier_no_credit_returns_402(self, api, db):
        did = _fresh_device(api, db)
        try:
            # start a valid free-tier lock first so /extend has something to extend
            r = _start_lock(api, did, SOFT_CAP)
            assert r.status_code == 200, r.text
            r2 = _extend_lock(api, did, 1800)
            assert r2.status_code == 402, r2.text
            detail = r2.json().get("detail") or {}
            assert detail.get("reason") == "soft_lock_ceiling_exceeded"
            assert detail.get("is_extension") is True
        finally:
            _cleanup_device(db, did)

    def test_extend_free_tier_with_credit_consumes_and_succeeds(self, api, db):
        did = _fresh_device(api, db)
        try:
            _set_credit(db, did, SOFT_CAP)
            r = _start_lock(api, did, SOFT_CAP)
            assert r.status_code == 200, r.text
            # Credit still 3600 (start at cap consumed 0)
            assert _get_credit(db, did) == SOFT_CAP
            r2 = _extend_lock(api, did, 1800)
            assert r2.status_code == 200, r2.text
            # Extension consumes full extra_seconds from credit bank
            assert _get_credit(db, did) == SOFT_CAP - 1800
        finally:
            _cleanup_device(db, did)

    def test_extend_premium_bypasses_cap(self, api, db):
        did = _fresh_device(api, db)
        _grant_premium(db, did)
        try:
            r = _start_lock(api, did, 3600)
            assert r.status_code == 200, r.text
            r2 = _extend_lock(api, did, 24 * 3600)
            assert r2.status_code == 200, r2.text
        finally:
            _cleanup_device(db, did)
