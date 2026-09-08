"""
Regression tests for the /api/premium/status `is_test_device` field
plus the test-device admin CRUD and /api/trial/start install_fingerprint gate.

Covers request items 1-10 in the review request.
"""
import os
import uuid
import time
from datetime import datetime, timezone, timedelta
from typing import Dict, Any

import jwt
import pytest
import requests
from dotenv import load_dotenv
from pymongo import MongoClient

# Load backend .env so we can sign JWTs & talk to Mongo directly
load_dotenv("/app/backend/.env")

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://focus-vault-15.preview.emergentagent.com",
).rstrip("/")
API = f"{BASE_URL}/api"

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
JWT_SECRET = os.environ["IRONLOCK_JWT_SECRET"]
ADMIN_EMAILS = [
    e.strip().lower() for e in os.environ.get("ADMIN_EMAILS", "").split(",") if e.strip()
]
ADMIN_EMAIL = ADMIN_EMAILS[0] if ADMIN_EMAILS else "md.salman.fb73@gmail.com"

JWT_ISSUER = "ironlock"
JWT_AUDIENCE = "ironlock-app"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _mint_user_jwt(sub: str) -> str:
    """Mint a user session JWT matching get_current_user's decode config."""
    now = datetime.now(timezone.utc)
    payload = {
        "sub": sub,
        "uid": sub,
        "typ": "user",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=1)).timestamp()),
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


@pytest.fixture(scope="session")
def mongo():
    client = MongoClient(MONGO_URL)
    db = client[DB_NAME]
    yield db
    client.close()


@pytest.fixture(scope="session")
def api_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def admin_headers(mongo) -> Dict[str, str]:
    """Ensure an admin user row exists (google_sub used as JWT sub) and mint token."""
    sub = "test-admin-premium-status"
    mongo.users.update_one(
        {"google_sub": sub},
        {"$set": {
            "google_sub": sub,
            "email": ADMIN_EMAIL,
            "auth_provider": "test",
            "updated_at": datetime.now(timezone.utc),
        }},
        upsert=True,
    )
    tok = _mint_user_jwt(sub)
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


@pytest.fixture()
def fresh_device(api_client):
    """Register a fresh device and return (device_id, bearer_headers)."""
    did = f"TEST-{uuid.uuid4()}"
    r = api_client.post(f"{API}/devices/register", json={"device_id": did, "platform": "android"})
    assert r.status_code == 200, r.text
    token = r.json().get("device_token")
    assert token, "device_token missing from /devices/register response"
    hdrs = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    yield did, hdrs
    # Cleanup will be done via mongo fixture in individual tests when needed


# ---------------------------------------------------------------------------
# 1. /premium/status for a device with NO premium_users row
# ---------------------------------------------------------------------------
class TestPremiumStatusUnknownDevice:
    def test_unknown_device_returns_defaults_and_is_test_device_bool(self, api_client, fresh_device):
        device_id, hdrs = fresh_device
        r = api_client.get(f"{API}/premium/status", params={"device_id": device_id}, headers=hdrs)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["active"] is False
        assert data["tier"] is None
        assert "is_test_device" in data
        assert isinstance(data["is_test_device"], bool)
        # A fresh random device_id must not be in the test allowlist
        assert data["is_test_device"] is False


# ---------------------------------------------------------------------------
# 2. /premium/status for a device WITH a premium_users row (active trial)
# ---------------------------------------------------------------------------
class TestPremiumStatusActiveTrial:
    def test_active_trial_response_shape(self, api_client, fresh_device, mongo):
        device_id, hdrs = fresh_device
        fp = f"fp-{uuid.uuid4().hex}"

        # Start a trial via API so we exercise the same insert path prod uses.
        r = api_client.post(
            f"{API}/trial/start",
            json={"device_id": device_id, "intent": "trading", "install_fingerprint": fp},
            headers=hdrs,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("ok") is True
        assert body.get("created") is True or body.get("tier") == "trial"

        # Now fetch status
        s = api_client.get(f"{API}/premium/status", params={"device_id": device_id}, headers=hdrs)
        assert s.status_code == 200, s.text
        data = s.json()

        required_fields = {
            "active", "tier", "is_trial", "is_trial_expired",
            "trial_started_at", "trial_ends_at", "current_period_end",
            "status", "verified", "is_test_device",
        }
        missing = required_fields - set(data.keys())
        assert not missing, f"Missing fields in premium/status: {missing}. Got: {list(data.keys())}"

        assert isinstance(data["is_test_device"], bool)
        assert data["tier"] == "trial"
        assert data["active"] is True
        assert data["is_trial"] is True
        assert data["is_trial_expired"] is False
        # trial_ends_at should be ~30 days out
        assert data["trial_ends_at"] is not None
        assert data["current_period_end"] is not None

        # Cleanup
        mongo.premium_users.delete_one({"device_id": device_id})


# ---------------------------------------------------------------------------
# 3. is_test_device correctness for an email-linked device
# ---------------------------------------------------------------------------
class TestIsTestDeviceEmailLinked:
    def test_email_allowlist_device_flagged(self, api_client, fresh_device, mongo):
        device_id, hdrs = fresh_device
        fp = f"fp-{uuid.uuid4().hex}"

        # Create a users row that links this device to the admin email.
        # _resolve_test_device_exclusions() looks up users.email OR users.linked_email
        # and pulls users.device_id + users.linked_devices.
        mongo.users.update_one(
            {"google_sub": f"test-link:{device_id}"},
            {"$set": {
                "google_sub": f"test-link:{device_id}",
                "email": "md.salman.fb73@gmail.com",
                "device_id": device_id,
                "linked_devices": [device_id],
                "auth_provider": "test",
            }},
            upsert=True,
        )

        try:
            # Start a trial to create a premium_users row (so `doc` branch runs)
            r = api_client.post(
                f"{API}/trial/start",
                json={"device_id": device_id, "install_fingerprint": fp},
                headers=hdrs,
            )
            assert r.status_code == 200, r.text

            s = api_client.get(f"{API}/premium/status", params={"device_id": device_id}, headers=hdrs)
            assert s.status_code == 200, s.text
            data = s.json()
            assert data["is_test_device"] is True, (
                f"Expected is_test_device=True for email-linked device but got: {data}"
            )
        finally:
            mongo.users.delete_one({"google_sub": f"test-link:{device_id}"})
            mongo.premium_users.delete_one({"device_id": device_id})

    def test_email_allowlist_device_flagged_no_premium_row(self, api_client, fresh_device, mongo):
        """Even without a premium_users doc, an email-linked device should
        still be flagged as is_test_device (the `if not doc:` branch)."""
        device_id, hdrs = fresh_device
        mongo.users.update_one(
            {"google_sub": f"test-link-nopu:{device_id}"},
            {"$set": {
                "google_sub": f"test-link-nopu:{device_id}",
                "email": "md.salman.fb73@gmail.com",
                "device_id": device_id,
                "linked_devices": [device_id],
                "auth_provider": "test",
            }},
            upsert=True,
        )
        try:
            s = api_client.get(f"{API}/premium/status", params={"device_id": device_id}, headers=hdrs)
            assert s.status_code == 200, s.text
            data = s.json()
            # Only active/tier/is_test_device are returned on the no-doc branch
            assert data["active"] is False
            assert data["tier"] is None
            assert data["is_test_device"] is True
        finally:
            mongo.users.delete_one({"google_sub": f"test-link-nopu:{device_id}"})


# ---------------------------------------------------------------------------
# 4. /trial/start with null install_fingerprint refuses insert
# ---------------------------------------------------------------------------
class TestTrialStartRequiresFingerprint:
    def test_null_fingerprint_returns_free_and_no_row(self, api_client, fresh_device, mongo):
        device_id, hdrs = fresh_device

        # Ensure no pre-existing row
        mongo.premium_users.delete_many({"device_id": device_id})

        r = api_client.post(
            f"{API}/trial/start",
            json={"device_id": device_id, "install_fingerprint": None},
            headers=hdrs,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["ok"] is True
        assert body["created"] is False
        assert body["reason"] == "install_fingerprint_required"
        assert body["tier"] == "free"

        # Assert no row was inserted
        row = mongo.premium_users.find_one({"device_id": device_id})
        assert row is None, f"Row should NOT be inserted when fingerprint missing, got: {row}"

    def test_empty_string_fingerprint_also_refused(self, api_client, fresh_device, mongo):
        device_id, hdrs = fresh_device
        mongo.premium_users.delete_many({"device_id": device_id})
        r = api_client.post(
            f"{API}/trial/start",
            json={"device_id": device_id, "install_fingerprint": "   "},
            headers=hdrs,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["created"] is False
        assert body["reason"] == "install_fingerprint_required"
        assert mongo.premium_users.find_one({"device_id": device_id}) is None


# ---------------------------------------------------------------------------
# 5. /trial/start with a real fingerprint works
# ---------------------------------------------------------------------------
class TestTrialStartHappyPath:
    def test_real_fingerprint_creates_30_day_trial(self, api_client, fresh_device, mongo):
        device_id, hdrs = fresh_device
        fp = f"fp-{uuid.uuid4().hex}"
        r = api_client.post(
            f"{API}/trial/start",
            json={"device_id": device_id, "intent": "trading", "install_fingerprint": fp},
            headers=hdrs,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["ok"] is True
        assert body.get("created") is True

        row = mongo.premium_users.find_one({"device_id": device_id})
        assert row is not None
        assert row.get("tier") == "trial"
        assert row.get("status") == "active"
        cpe = row.get("current_period_end")
        assert cpe is not None
        if cpe.tzinfo is None:
            cpe = cpe.replace(tzinfo=timezone.utc)
        delta_days = (cpe - datetime.now(timezone.utc)).days
        assert 28 <= delta_days <= 31, f"Expected ~30-day trial, got delta_days={delta_days}"

        mongo.premium_users.delete_one({"device_id": device_id})


# ---------------------------------------------------------------------------
# 10. /trial/start idempotency (same device_id + fingerprint)
# ---------------------------------------------------------------------------
class TestTrialStartIdempotency:
    def test_second_call_returns_existing_row(self, api_client, fresh_device, mongo):
        device_id, hdrs = fresh_device
        fp = f"fp-{uuid.uuid4().hex}"

        r1 = api_client.post(
            f"{API}/trial/start",
            json={"device_id": device_id, "install_fingerprint": fp},
            headers=hdrs,
        )
        assert r1.status_code == 200, r1.text
        assert r1.json().get("created") is True

        r2 = api_client.post(
            f"{API}/trial/start",
            json={"device_id": device_id, "install_fingerprint": fp},
            headers=hdrs,
        )
        assert r2.status_code == 200, r2.text
        b2 = r2.json()
        assert b2.get("created") is False
        assert b2.get("tier") == "trial"

        # Only one row in premium_users for that device_id
        count = mongo.premium_users.count_documents({"device_id": device_id})
        assert count == 1, f"Duplicate row inserted: count={count}"

        mongo.premium_users.delete_one({"device_id": device_id})


# ---------------------------------------------------------------------------
# 6. /admin/business-metrics — auth + test_devices object
# ---------------------------------------------------------------------------
class TestAdminBusinessMetricsTestDevices:
    def test_requires_auth(self, api_client):
        r = api_client.get(f"{API}/admin/business-metrics", params={"currency": "inr"})
        assert r.status_code in (401, 403), r.text

    def test_response_contains_test_devices_object(self, api_client, admin_headers):
        r = api_client.get(
            f"{API}/admin/business-metrics",
            params={"currency": "inr"},
            headers=admin_headers,
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert "test_devices" in data, f"Missing test_devices key: {list(data.keys())}"
        td = data["test_devices"]
        for field in ("excluded_count", "device_ids_flagged", "fingerprints_flagged", "emails_flagged"):
            assert field in td, f"test_devices missing {field}: {td}"
            assert isinstance(td[field], int), f"{field} not int: {type(td[field])}"


# ---------------------------------------------------------------------------
# 7. GET /admin/test-devices
# ---------------------------------------------------------------------------
class TestAdminListTestDevices:
    def test_requires_auth(self, api_client):
        r = api_client.get(f"{API}/admin/test-devices")
        assert r.status_code in (401, 403)

    def test_returns_expected_shape(self, api_client, admin_headers):
        r = api_client.get(f"{API}/admin/test-devices", headers=admin_headers)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "rows" in data and isinstance(data["rows"], list)
        assert "env_seeds" in data
        for k in ("IRONLOCK_TEST_DEVICE_IDS", "IRONLOCK_TEST_INSTALL_FINGERPRINTS", "IRONLOCK_TEST_DEVICE_EMAILS"):
            assert k in data["env_seeds"]
        assert "resolved" in data
        for k in ("device_ids", "install_fingerprints", "emails"):
            assert k in data["resolved"]
        assert "premium_users_excluded_count" in data
        assert isinstance(data["premium_users_excluded_count"], int)
        # Env seeds must include the seeded admin email
        assert "md.salman.fb73@gmail.com" in data["resolved"]["emails"]


# ---------------------------------------------------------------------------
# 8 + 9. POST/DELETE /admin/test-devices
# ---------------------------------------------------------------------------
class TestAdminTestDeviceCRUD:
    TEST_EMAIL = "TEST_pytest_testdev@example.com"

    def test_post_requires_auth(self, api_client):
        r = api_client.post(f"{API}/admin/test-devices", json={"email": "x@y.com"})
        assert r.status_code in (401, 403)

    def test_delete_requires_auth(self, api_client):
        r = api_client.delete(f"{API}/admin/test-devices", params={"email": "x@y.com"})
        assert r.status_code in (401, 403)

    def test_add_and_remove_roundtrip(self, api_client, admin_headers, mongo):
        # Clean any prior residue
        mongo.test_devices.delete_many({"email": self.TEST_EMAIL.lower()})

        # ADD
        r = api_client.post(
            f"{API}/admin/test-devices",
            json={"email": self.TEST_EMAIL, "note": "pytest regression"},
            headers=admin_headers,
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["ok"] is True
        assert data["created"] is True
        assert "row" in data
        assert data["row"]["email"] == self.TEST_EMAIL.lower()
        assert data["row"]["note"] == "pytest regression"
        assert isinstance(data["premium_users_excluded_count"], int)

        # LIST should include it
        lst = api_client.get(f"{API}/admin/test-devices", headers=admin_headers)
        assert lst.status_code == 200
        emails_in_rows = {r_.get("email") for r_ in lst.json()["rows"]}
        assert self.TEST_EMAIL.lower() in emails_in_rows

        # DELETE
        d = api_client.delete(
            f"{API}/admin/test-devices",
            params={"email": self.TEST_EMAIL},
            headers=admin_headers,
        )
        assert d.status_code == 200, d.text
        db_data = d.json()
        assert db_data["ok"] is True
        assert db_data["deleted"] >= 1

        # Verify gone from mongo
        assert mongo.test_devices.find_one({"email": self.TEST_EMAIL.lower()}) is None

    def test_add_requires_at_least_one_identifier(self, api_client, admin_headers):
        r = api_client.post(f"{API}/admin/test-devices", json={"note": "no id"}, headers=admin_headers)
        assert r.status_code == 400


# ---------------------------------------------------------------------------
# Additional: is_test_device via test_devices collection (not just env)
# ---------------------------------------------------------------------------
class TestIsTestDeviceViaCollection:
    def test_direct_device_id_flag_via_admin_add(self, api_client, admin_headers, fresh_device, mongo):
        device_id, hdrs = fresh_device
        fp = f"fp-{uuid.uuid4().hex}"

        # Start a trial to create a premium_users row
        r = api_client.post(
            f"{API}/trial/start",
            json={"device_id": device_id, "install_fingerprint": fp},
            headers=hdrs,
        )
        assert r.status_code == 200

        # Not yet flagged
        s1 = api_client.get(f"{API}/premium/status", params={"device_id": device_id}, headers=hdrs)
        assert s1.status_code == 200
        assert s1.json()["is_test_device"] is False

        # Flag it via admin endpoint
        add = api_client.post(
            f"{API}/admin/test-devices",
            json={"device_id": device_id, "note": "pytest"},
            headers=admin_headers,
        )
        assert add.status_code == 200, add.text

        try:
            s2 = api_client.get(f"{API}/premium/status", params={"device_id": device_id}, headers=hdrs)
            assert s2.status_code == 200
            assert s2.json()["is_test_device"] is True
        finally:
            mongo.test_devices.delete_many({"device_id": device_id})
            mongo.premium_users.delete_one({"device_id": device_id})
