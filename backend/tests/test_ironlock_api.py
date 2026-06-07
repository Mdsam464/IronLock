"""IronLock backend regression tests covering all endpoints described in the review request."""
import time
import uuid
import re
import pytest


def _no_mongo_id(obj):
    """Recursively assert no _id field exists in response."""
    if isinstance(obj, dict):
        assert "_id" not in obj, f"_id field leaked: keys={list(obj.keys())}"
        for v in obj.values():
            _no_mongo_id(v)
    elif isinstance(obj, list):
        for it in obj:
            _no_mongo_id(it)


# ---------------- Health ----------------
class TestHealth:
    def test_root(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/")
        assert r.status_code == 200
        d = r.json()
        assert d["app"] == "IronLock"
        assert d["status"] == "ok"
        assert "server_time" in d
        _no_mongo_id(d)

    def test_server_time(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/server-time")
        assert r.status_code == 200
        d = r.json()
        assert "server_time" in d and "epoch_ms" in d
        assert isinstance(d["epoch_ms"], int)
        # ISO string
        assert re.match(r"^\d{4}-\d{2}-\d{2}T", d["server_time"])


# ---------------- Devices ----------------
class TestDevices:
    def test_register_new(self, api_client, base_url):
        did = f"TEST-{uuid.uuid4()}"
        r = api_client.post(f"{base_url}/api/devices/register", json={"device_id": did})
        assert r.status_code == 200
        d = r.json()
        assert d["device_id"] == did
        assert d["new"] is True

    def test_register_idempotent(self, api_client, base_url):
        did = f"TEST-{uuid.uuid4()}"
        api_client.post(f"{base_url}/api/devices/register", json={"device_id": did})
        r = api_client.post(f"{base_url}/api/devices/register", json={"device_id": did})
        assert r.status_code == 200
        assert r.json()["new"] is False

    def test_register_without_device_id(self, api_client, base_url):
        r = api_client.post(f"{base_url}/api/devices/register", json={})
        assert r.status_code == 200
        d = r.json()
        assert d["device_id"]
        assert d["new"] is True


# ---------------- Quotes ----------------
class TestQuotes:
    def test_random_quote(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/quote/random")
        assert r.status_code == 200
        d = r.json()
        assert "quote" in d
        assert isinstance(d["quote"], str) and len(d["quote"]) > 3


# ---------------- Blocklist Preset + CRUD ----------------
class TestBlocklist:
    def test_preset(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/blocklist/preset")
        assert r.status_code == 200
        d = r.json()
        for cat in ("social_media", "adult", "gambling"):
            assert cat in d
            assert isinstance(d[cat], list) and len(d[cat]) > 0

    def test_set_and_get(self, api_client, base_url, device_id):
        payload = {"device_id": device_id, "categories": ["social_media"], "custom_packages": ["com.test.app"]}
        r = api_client.post(f"{base_url}/api/blocklist", json=payload)
        assert r.status_code == 200 and r.json()["ok"] is True
        g = api_client.get(f"{base_url}/api/blocklist", params={"device_id": device_id})
        assert g.status_code == 200
        d = g.json()
        assert d["categories"] == ["social_media"]
        assert d["custom_packages"] == ["com.test.app"]
        _no_mongo_id(d)


# ---------------- Whitelist ----------------
class TestWhitelist:
    def test_set_too_many_returns_400(self, api_client, base_url, device_id):
        r = api_client.post(
            f"{base_url}/api/whitelist",
            json={"device_id": device_id, "packages": ["a", "b", "c", "d"]},
        )
        # Pydantic max_length=3 → 422 typically, but app uses Field(max_length=3) which returns 422
        assert r.status_code in (400, 422), r.text

    def test_set_valid_and_get(self, api_client, base_url, device_id):
        r = api_client.post(
            f"{base_url}/api/whitelist",
            json={"device_id": device_id, "packages": ["com.maps", "com.phone"]},
        )
        assert r.status_code == 200
        g = api_client.get(f"{base_url}/api/whitelist", params={"device_id": device_id})
        assert g.status_code == 200
        assert g.json()["packages"] == ["com.maps", "com.phone"]
        _no_mongo_id(g.json())


# ---------------- Stats ----------------
class TestStats:
    def test_initial_stats_zero(self, api_client, base_url):
        did = f"TEST-{uuid.uuid4()}"
        api_client.post(f"{base_url}/api/devices/register", json={"device_id": did})
        r = api_client.get(f"{base_url}/api/stats", params={"device_id": did})
        assert r.status_code == 200
        d = r.json()
        assert d["total_focus_seconds"] == 0
        assert d["sessions_completed"] == 0
        assert d["longest_session_seconds"] == 0
        _no_mongo_id(d)


# ---------------- Lock lifecycle ----------------
class TestLock:
    @pytest.fixture(scope="class")
    def lock_device(self, api_client, base_url):
        did = f"TEST-LOCK-{uuid.uuid4()}"
        api_client.post(f"{base_url}/api/devices/register", json={"device_id": did})
        return did

    def test_wrong_confirmation_returns_400(self, api_client, base_url, lock_device):
        r = api_client.post(
            f"{base_url}/api/lock/start",
            json={
                "device_id": lock_device,
                "duration_seconds": 3600,
                "confirmation": "i agree to lock",
            },
        )
        assert r.status_code == 400

    def test_start_lock_success(self, api_client, base_url, lock_device):
        r = api_client.post(
            f"{base_url}/api/lock/start",
            json={
                "device_id": lock_device,
                "duration_seconds": 7200,
                "categories": ["social_media"],
                "whitelist_packages": ["com.maps"],
                "confirmation": "I AGREE",
            },
        )
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["status"] == "active"
        assert "id" in d
        _no_mongo_id(d)

    def test_status_returns_remaining(self, api_client, base_url, lock_device):
        r = api_client.get(f"{base_url}/api/lock/status", params={"device_id": lock_device})
        assert r.status_code == 200
        d = r.json()
        assert d["active"] is True
        assert d["remaining_seconds"] > 0
        assert d["remaining_seconds"] <= 7200
        _no_mongo_id(d)

    def test_second_start_returns_409(self, api_client, base_url, lock_device):
        r = api_client.post(
            f"{base_url}/api/lock/start",
            json={
                "device_id": lock_device,
                "duration_seconds": 3600,
                "confirmation": "I AGREE",
            },
        )
        assert r.status_code == 409

    def test_extend_zero_returns_400(self, api_client, base_url, lock_device):
        r = api_client.post(
            f"{base_url}/api/lock/extend",
            params={"device_id": lock_device, "extra_seconds": 0},
        )
        assert r.status_code == 400

    def test_extend_negative_returns_400(self, api_client, base_url, lock_device):
        r = api_client.post(
            f"{base_url}/api/lock/extend",
            params={"device_id": lock_device, "extra_seconds": -100},
        )
        assert r.status_code == 400

    def test_extend_success_increases_ends_at(self, api_client, base_url, lock_device):
        before = api_client.get(f"{base_url}/api/lock/status", params={"device_id": lock_device}).json()
        ends_before = before["ends_at"]
        r = api_client.post(
            f"{base_url}/api/lock/extend",
            params={"device_id": lock_device, "extra_seconds": 600},
        )
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["ok"] is True
        assert d["new_ends_at"] > ends_before


# ---------------- Pricing ----------------
class TestPricing:
    def test_inr(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/premium/pricing", params={"currency": "inr"})
        assert r.status_code == 200
        d = r.json()
        assert d["currency"] == "inr"
        assert d["symbol"] == "₹"
        plans = {p["tier"]: p for p in d["plans"]}
        assert plans["monthly"]["amount_minor"] == 9900
        assert plans["annual"]["amount_minor"] == 59900
        assert plans["lifetime"]["amount_minor"] == 199900

    def test_usd(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/premium/pricing", params={"currency": "usd"})
        assert r.status_code == 200
        d = r.json()
        assert d["currency"] == "usd"
        plans = {p["tier"]: p for p in d["plans"]}
        # Review says monthly $6.99 = 699, annual 4999 = $49.99, lifetime 9999 = $99.99
        assert plans["monthly"]["amount_minor"] == 699
        assert plans["annual"]["amount_minor"] == 4999
        assert plans["lifetime"]["amount_minor"] == 9999

    def test_unknown_currency_returns_all(self, api_client, base_url):
        r = api_client.get(f"{base_url}/api/premium/pricing", params={"currency": "eur"})
        assert r.status_code == 200
        d = r.json()
        # Should return full PRICING dict
        assert "monthly" in d and "annual" in d and "lifetime" in d


# ---------------- Stripe Checkout ----------------
@pytest.mark.parametrize("tier", ["monthly", "annual", "lifetime"])
@pytest.mark.parametrize("currency", ["usd", "inr"])
def test_checkout_creates_session(api_client, base_url, device_id, tier, currency):
    r = api_client.post(
        f"{base_url}/api/premium/checkout",
        json={
            "device_id": device_id,
            "tier": tier,
            "currency": currency,
            "success_url": "https://example.com/success",
            "cancel_url": "https://example.com/cancel",
        },
    )
    assert r.status_code == 200, r.text
    d = r.json()
    assert "session_id" in d and d["session_id"].startswith("cs_")
    assert "url" in d and d["url"].startswith("https://")
    _no_mongo_id(d)


# ---------------- Account Link ----------------
class TestAccountLink:
    def test_invalid_email(self, api_client, base_url, device_id):
        r = api_client.post(
            f"{base_url}/api/account/link",
            json={"device_id": device_id, "email": "not-an-email"},
        )
        assert r.status_code == 400

    def test_valid_email(self, api_client, base_url, device_id):
        r = api_client.post(
            f"{base_url}/api/account/link",
            json={"device_id": device_id, "email": "TEST_user@example.com"},
        )
        assert r.status_code == 200
        assert r.json()["email"] == "test_user@example.com"
