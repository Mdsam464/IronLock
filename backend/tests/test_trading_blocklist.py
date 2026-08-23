"""
Backend tests for the new `trading` blocklist category.

Covers:
1. GET /api/blocklist/preset — trading key present, curated packages + domains + browsers + stores
2. POST /api/lock/start — accepts categories=["trading"]
3. POST /api/lock/start — accepts multiple categories ["trading", "social_media"]
4. Non-regression — categories=["social_media"] still works

Cleanup uses MongoDB directly (no /lock/end endpoint exists in server.py).
"""
import os
import uuid
import pytest
import requests
from pymongo import MongoClient

BASE_URL = "http://localhost:8001/api"
MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "ironlock_db")

TEST_DEVICE_ID = "test-trading-device"


@pytest.fixture(scope="module")
def mongo():
    client = MongoClient(MONGO_URL)
    db = client[DB_NAME]
    yield db
    # Final cleanup — remove any test artifacts
    db.lock_sessions.delete_many({"device_id": {"$regex": "^test-trading"}})
    db.devices.delete_many({"device_id": {"$regex": "^test-trading"}})
    db.focus_stats.delete_many({"device_id": {"$regex": "^test-trading"}})
    db.whitelist.delete_many({"device_id": {"$regex": "^test-trading"}})
    client.close()


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def device_token(api, mongo):
    """Register the test device — returns bearer token."""
    # Pre-clean
    mongo.lock_sessions.delete_many({"device_id": TEST_DEVICE_ID})
    mongo.devices.delete_many({"device_id": TEST_DEVICE_ID})
    mongo.focus_stats.delete_many({"device_id": TEST_DEVICE_ID})

    r = api.post(f"{BASE_URL}/devices/register", json={"device_id": TEST_DEVICE_ID, "platform": "android"})
    assert r.status_code == 200, f"devices/register failed: {r.status_code} {r.text}"
    body = r.json()
    assert body["device_id"] == TEST_DEVICE_ID
    return body.get("device_token")


def _clean_active_lock(mongo):
    mongo.lock_sessions.delete_many({"device_id": TEST_DEVICE_ID})


# ---------------------------------------------------------------------------
# 1. GET /api/blocklist/preset
# ---------------------------------------------------------------------------
class TestBlocklistPresetTrading:
    def test_returns_200_and_trading_key_present(self, api):
        r = api.get(f"{BASE_URL}/blocklist/preset")
        assert r.status_code == 200, r.text
        data = r.json()
        assert isinstance(data, dict)
        # All four categories present
        for key in ("social_media", "adult", "gambling", "trading"):
            assert key in data, f"missing category key: {key}"

    def test_trading_total_entries_around_184(self, api):
        r = api.get(f"{BASE_URL}/blocklist/preset")
        data = r.json()
        trading = data["trading"]
        assert isinstance(trading, list)
        # Review says ~184 (75 apps + 60 domains + browsers + stores).
        # Allow a generous ±25 window to avoid brittleness.
        assert 160 <= len(trading) <= 210, f"trading count out of range: {len(trading)}"

    def test_key_broker_packages_present(self, api):
        r = api.get(f"{BASE_URL}/blocklist/preset")
        trading = r.json()["trading"]
        packages = {e.get("package") for e in trading if "package" in e}
        expected_packages = [
            "com.robinhood.android",              # Robinhood
            "com.coinbase.android",               # Coinbase
            "com.zerodha.kite3",                  # Zerodha Kite
            "net.metaquotes.metatrader4",         # MetaTrader 4
            "com.tradingview.tradingviewapp",     # TradingView
        ]
        for pkg in expected_packages:
            assert pkg in packages, f"missing package in trading list: {pkg}"

    def test_key_domains_present(self, api):
        r = api.get(f"{BASE_URL}/blocklist/preset")
        trading = r.json()["trading"]
        domains = {e.get("domain") for e in trading if "domain" in e}
        for d in ("robinhood.com", "tradingview.com", "kite.zerodha.com"):
            assert d in domains, f"missing domain fallback: {d}"

    def test_browsers_and_stores_included_in_trading(self, api):
        """Bypass prevention — browser + app-store lockdown must be part of the
        trading category, same pattern as social_media/adult/gambling."""
        r = api.get(f"{BASE_URL}/blocklist/preset")
        trading = r.json()["trading"]
        packages = {e.get("package") for e in trading if "package" in e}
        # A handful of representative browsers/stores that MUST be present
        must_have = [
            "com.android.chrome",
            "org.mozilla.firefox",
            "com.brave.browser",
            "com.microsoft.emmx",
            "com.android.vending",       # Google Play Store
            "com.sec.android.app.samsungapps",  # Galaxy Store
        ]
        for pkg in must_have:
            assert pkg in packages, f"browser/store lockdown missing: {pkg}"


# ---------------------------------------------------------------------------
# 2. POST /api/lock/start with categories=["trading"]
# ---------------------------------------------------------------------------
class TestLockStartTrading:
    def test_lock_start_trading_only(self, api, device_token, mongo):
        _clean_active_lock(mongo)
        headers = {"Authorization": f"Bearer {device_token}"} if device_token else {}
        payload = {
            "device_id": TEST_DEVICE_ID,
            "duration_seconds": 300,
            "categories": ["trading"],
            "custom_block_packages": [],
            "whitelist_packages": [],
            "confirmation": "I AGREE",
        }
        r = api.post(f"{BASE_URL}/lock/start", json=payload, headers=headers)
        assert r.status_code == 200, f"lock/start failed: {r.status_code} {r.text}"
        session = r.json()
        assert session["status"] == "active"
        assert session["categories"] == ["trading"]
        assert session["duration_seconds"] == 300
        assert session["device_id"] == TEST_DEVICE_ID

        # Verify persistence
        db_doc = mongo.lock_sessions.find_one({"device_id": TEST_DEVICE_ID, "status": "active"})
        assert db_doc is not None
        assert db_doc["categories"] == ["trading"]

        # Cleanup
        _clean_active_lock(mongo)

    def test_lock_start_trading_plus_social_media(self, api, device_token, mongo):
        _clean_active_lock(mongo)
        headers = {"Authorization": f"Bearer {device_token}"} if device_token else {}
        payload = {
            "device_id": TEST_DEVICE_ID,
            "duration_seconds": 300,
            "categories": ["trading", "social_media"],
            "custom_block_packages": [],
            "whitelist_packages": [],
            "confirmation": "I AGREE",
        }
        r = api.post(f"{BASE_URL}/lock/start", json=payload, headers=headers)
        assert r.status_code == 200, f"lock/start (multi) failed: {r.status_code} {r.text}"
        session = r.json()
        assert set(session["categories"]) == {"trading", "social_media"}
        _clean_active_lock(mongo)


# ---------------------------------------------------------------------------
# 3. Non-regression — social_media only
# ---------------------------------------------------------------------------
class TestLockStartSocialMediaRegression:
    def test_lock_start_social_media_only_still_works(self, api, device_token, mongo):
        _clean_active_lock(mongo)
        headers = {"Authorization": f"Bearer {device_token}"} if device_token else {}
        payload = {
            "device_id": TEST_DEVICE_ID,
            "duration_seconds": 300,
            "categories": ["social_media"],
            "custom_block_packages": [],
            "whitelist_packages": [],
            "confirmation": "I AGREE",
        }
        r = api.post(f"{BASE_URL}/lock/start", json=payload, headers=headers)
        assert r.status_code == 200, f"regression social_media lock failed: {r.status_code} {r.text}"
        session = r.json()
        assert session["categories"] == ["social_media"]
        _clean_active_lock(mongo)
