"""
Admin Dashboard endpoint tests
  - GET /api/admin/whoami (anon, garbage, admin JWT, non-admin JWT)
  - GET /api/admin/version-gate (no auth vs admin)
  - POST /api/admin/version-gate (happy path + semver + min>latest validation)
  - GET /api/admin/business-metrics?currency=usd|inr (no auth vs admin)
  - GET /api/app-version-gate?platform=android&version=1.0.0 (public)
"""

import os
import uuid
import pytest
import requests
import jwt as _jwt
from datetime import datetime, timezone, timedelta
from dotenv import load_dotenv
from pymongo import MongoClient

# Load backend .env for JWT secret, ADMIN_EMAILS, Mongo config
load_dotenv("/app/backend/.env")

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://focus-vault-15.preview.emergentagent.com",
).rstrip("/")

JWT_SECRET = os.environ["IRONLOCK_JWT_SECRET"]
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
ADMIN_EMAILS_RAW = os.environ.get("ADMIN_EMAILS", "")
ADMIN_EMAIL = "md.salman.fb73@gmail.com"

JWT_ISSUER = "ironlock"
JWT_AUDIENCE = "ironlock-app"


# -----------------------------------------------------------------------------
# Helpers
# -----------------------------------------------------------------------------
def _mint_jwt(sub: str) -> str:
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
    return _jwt.encode(payload, JWT_SECRET, algorithm="HS256")


@pytest.fixture(scope="module")
def mongo_db():
    client = MongoClient(MONGO_URL)
    yield client[DB_NAME]
    client.close()


@pytest.fixture(scope="module")
def admin_user(mongo_db):
    """Seed a user in db.users with an ADMIN allowlist email and return JWT."""
    google_sub = f"TEST-admin-{uuid.uuid4()}"
    mongo_db.users.insert_one({
        "google_sub": google_sub,
        "user_id": google_sub,
        "email": ADMIN_EMAIL,
        "name": "Test Admin",
        "created_at": datetime.now(timezone.utc),
    })
    token = _mint_jwt(google_sub)
    yield {"sub": google_sub, "email": ADMIN_EMAIL, "token": token}
    mongo_db.users.delete_one({"google_sub": google_sub})


@pytest.fixture(scope="module")
def non_admin_user(mongo_db):
    """Seed a user with a non-allowlisted email and return JWT."""
    google_sub = f"TEST-user-{uuid.uuid4()}"
    email = f"TEST-nonadmin-{uuid.uuid4()}@example.com"
    mongo_db.users.insert_one({
        "google_sub": google_sub,
        "user_id": google_sub,
        "email": email,
        "name": "Test NonAdmin",
        "created_at": datetime.now(timezone.utc),
    })
    token = _mint_jwt(google_sub)
    yield {"sub": google_sub, "email": email, "token": token}
    mongo_db.users.delete_one({"google_sub": google_sub})


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _auth_headers(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


# -----------------------------------------------------------------------------
# /api/admin/whoami
# -----------------------------------------------------------------------------
class TestAdminWhoami:

    def test_env_admin_emails_configured(self):
        # sanity check the fixture allowlist itself
        assert ADMIN_EMAIL in ADMIN_EMAILS_RAW, (
            f"ADMIN_EMAILS in /app/backend/.env does not include {ADMIN_EMAIL}: "
            f"got {ADMIN_EMAILS_RAW!r}"
        )

    def test_whoami_anonymous_returns_200_not_admin(self, api):
        r = api.get(f"{BASE_URL}/api/admin/whoami")
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("is_admin") is False
        assert data.get("email") is None

    def test_whoami_garbage_token_returns_401(self, api):
        r = api.get(
            f"{BASE_URL}/api/admin/whoami",
            headers={"Authorization": "Bearer this-is-not-a-jwt"},
        )
        assert r.status_code == 401, r.text

    def test_whoami_admin_jwt_returns_is_admin_true(self, api, admin_user):
        r = api.get(
            f"{BASE_URL}/api/admin/whoami",
            headers=_auth_headers(admin_user["token"]),
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("is_admin") is True, data
        assert data.get("email") == ADMIN_EMAIL, data

    def test_whoami_non_admin_jwt_returns_is_admin_false(self, api, non_admin_user):
        r = api.get(
            f"{BASE_URL}/api/admin/whoami",
            headers=_auth_headers(non_admin_user["token"]),
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("is_admin") is False, data
        assert data.get("email") == non_admin_user["email"], data


# -----------------------------------------------------------------------------
# /api/admin/version-gate
# -----------------------------------------------------------------------------
class TestAdminVersionGate:

    def test_get_version_gate_no_auth_returns_401(self, api):
        r = api.get(f"{BASE_URL}/api/admin/version-gate")
        assert r.status_code == 401, r.text

    def test_get_version_gate_non_admin_returns_403(self, api, non_admin_user):
        r = api.get(
            f"{BASE_URL}/api/admin/version-gate",
            headers=_auth_headers(non_admin_user["token"]),
        )
        assert r.status_code == 403, r.text

    def test_get_version_gate_admin_returns_config(self, api, admin_user):
        r = api.get(
            f"{BASE_URL}/api/admin/version-gate",
            headers=_auth_headers(admin_user["token"]),
        )
        assert r.status_code == 200, r.text
        cfg = r.json()
        assert "android" in cfg and isinstance(cfg["android"], dict)
        assert "ios" in cfg and isinstance(cfg["ios"], dict)
        assert "min_version" in cfg["android"]
        assert "latest_version" in cfg["android"]

    def test_post_version_gate_happy_path(self, api, admin_user):
        payload = {
            "android_min_version": "1.0.0",
            "android_latest_version": "1.2.3",
            "android_message": "TEST — update available",
        }
        r = api.post(
            f"{BASE_URL}/api/admin/version-gate",
            headers=_auth_headers(admin_user["token"]),
            json=payload,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("ok") is True
        cfg = body.get("config", {})
        assert cfg["android"]["min_version"] == "1.0.0"
        assert cfg["android"]["latest_version"] == "1.2.3"
        assert cfg["android"]["message"] == "TEST — update available"

        # Persistence check: GET should reflect the change
        r2 = api.get(
            f"{BASE_URL}/api/admin/version-gate",
            headers=_auth_headers(admin_user["token"]),
        )
        assert r2.status_code == 200
        got = r2.json()
        assert got["android"]["latest_version"] == "1.2.3"
        assert got["android"]["message"] == "TEST — update available"

    def test_post_version_gate_min_gt_latest_400(self, api, admin_user):
        # After previous test the stored latest_version is 1.2.3. Sending
        # min=2.0.0 without also sending latest should fail ordering check
        # against merged config. Also send explicit latest 1.0.0 to be sure.
        payload = {
            "android_min_version": "2.0.0",
            "android_latest_version": "1.0.0",
        }
        r = api.post(
            f"{BASE_URL}/api/admin/version-gate",
            headers=_auth_headers(admin_user["token"]),
            json=payload,
        )
        assert r.status_code == 400, r.text

    def test_post_version_gate_bad_semver_400(self, api, admin_user):
        payload = {"android_min_version": "garbage"}
        r = api.post(
            f"{BASE_URL}/api/admin/version-gate",
            headers=_auth_headers(admin_user["token"]),
            json=payload,
        )
        assert r.status_code == 400, r.text


# -----------------------------------------------------------------------------
# /api/admin/business-metrics
# -----------------------------------------------------------------------------
class TestAdminBusinessMetrics:

    def test_metrics_no_auth_returns_401(self, api):
        r = api.get(f"{BASE_URL}/api/admin/business-metrics?currency=usd")
        assert r.status_code == 401, r.text

    def test_metrics_admin_usd_shape(self, api, admin_user):
        r = api.get(
            f"{BASE_URL}/api/admin/business-metrics?currency=usd",
            headers=_auth_headers(admin_user["token"]),
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("currency") == "USD"

        totals = data.get("totals") or {}
        for k in ("trials_active", "trials_expiring_7d", "active_paid", "lifetime"):
            assert k in totals, f"totals missing key {k}: {totals}"

        revenue = data.get("revenue") or {}
        assert "mrr_display" in revenue
        assert isinstance(revenue["mrr_display"], str)
        assert revenue["mrr_display"].startswith("$"), (
            f"USD mrr_display should start with '$': {revenue['mrr_display']!r}"
        )

        conversion = data.get("conversion") or {}
        assert "trial_to_paid_30d_pct" in conversion

        churn = data.get("churn") or {}
        assert "churn_30d_pct" in churn

        assert "by_tier" in data and isinstance(data["by_tier"], dict)

    def test_metrics_admin_inr_currency_prefix(self, api, admin_user):
        r = api.get(
            f"{BASE_URL}/api/admin/business-metrics?currency=inr",
            headers=_auth_headers(admin_user["token"]),
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("currency") == "INR"
        revenue = data.get("revenue") or {}
        assert isinstance(revenue.get("mrr_display"), str)
        assert revenue["mrr_display"].startswith("₹"), (
            f"INR mrr_display should start with '₹': {revenue['mrr_display']!r}"
        )


# -----------------------------------------------------------------------------
# /api/app-version-gate (public)
# -----------------------------------------------------------------------------
class TestPublicAppVersionGate:

    def test_public_version_gate_status_field(self, api):
        r = api.get(f"{BASE_URL}/api/app-version-gate?platform=android&version=1.0.0")
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("status") in ("current", "outdated", "blocked"), data
        assert "min_version" in data
        assert "latest_version" in data
        assert data.get("current_version") == "1.0.0"

    def test_public_version_gate_below_min_blocked(self, api, admin_user):
        # Force min=1.5.0 latest=1.5.0 then check version 1.0.0 → blocked
        api.post(
            f"{BASE_URL}/api/admin/version-gate",
            headers=_auth_headers(admin_user["token"]),
            json={"android_min_version": "1.5.0", "android_latest_version": "1.5.0"},
        )
        r = api.get(f"{BASE_URL}/api/app-version-gate?platform=android&version=1.0.0")
        assert r.status_code == 200
        assert r.json().get("status") == "blocked"

        # Reset to safe defaults so we don't break subsequent test runs
        api.post(
            f"{BASE_URL}/api/admin/version-gate",
            headers=_auth_headers(admin_user["token"]),
            json={"android_min_version": "1.0.0", "android_latest_version": "1.0.0",
                  "android_message": ""},
        )
