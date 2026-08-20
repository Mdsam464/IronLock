"""
Tests for POST /api/feedback (IronLock user feedback / suggestions collector).

Covered:
    1. Happy path - 200 + doc persisted in Mongo with status=new, created_at, all fields.
    2. Invalid category -> 400 with valid-category list in detail.
    3. Missing device_id -> 400.
    4. Message too short -> 400.
    5. Message too long -> 400.
    6. Invalid contact_email -> 400.
    7. Cooldown per-device (2 submissions within 30s -> second returns 429).
    8. Different device_id can submit within same 30s window (no 429).
    9. Auth attachment: with Bearer JWT, doc contains user_id / user_google_sub / user_email.
   10. Self-cleanup on teardown (deletes inserted feedback docs).
"""
import os
import uuid
import time
from datetime import datetime, timezone, timedelta

import pytest
import requests
import jwt as _jwt
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://focus-vault-15.preview.emergentagent.com",
).rstrip("/")
API = f"{BASE_URL}/api"

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
JWT_SECRET = os.environ["IRONLOCK_JWT_SECRET"].strip()

JWT_ISSUER = "ironlock"
JWT_AUDIENCE = "ironlock-app"
JWT_ALGO = "HS256"

_mongo = MongoClient(MONGO_URL)
_db = _mongo[DB_NAME]

# Track device_ids we submit under so teardown can wipe them.
_TEST_DEVICE_IDS: set[str] = set()
# Track user rows we create so teardown can wipe them.
_TEST_USER_IDS: set[str] = set()


def _register_device(device_id: str) -> str:
    _TEST_DEVICE_IDS.add(device_id)
    return device_id


def _now():
    return datetime.now(timezone.utc)


def _mint_user_jwt(google_sub: str, user_id: str) -> str:
    now = _now()
    payload = {
        "sub": google_sub,
        "uid": user_id,
        "typ": "user",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(days=1)).timestamp()),
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
    }
    return _jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGO)


# ---------------- Fixtures ----------------
@pytest.fixture(scope="module")
def s():
    ses = requests.Session()
    ses.headers.update({"Content-Type": "application/json"})
    return ses


@pytest.fixture(autouse=True)
def _wipe_cooldown_between_tests():
    """Ensure each test starts with no prior cooldown for its device_ids
    by wiping any docs that may have been created by earlier tests
    for that device_id right before yielding — safest is to clear
    at start too, but we only wipe on teardown."""
    yield
    # After each test, do best-effort cleanup of any tracked device rows.
    if _TEST_DEVICE_IDS:
        _db.feedback.delete_many({"device_id": {"$in": list(_TEST_DEVICE_IDS)}})


@pytest.fixture(scope="module", autouse=True)
def _module_teardown():
    yield
    # Final belt-and-braces cleanup.
    if _TEST_DEVICE_IDS:
        _db.feedback.delete_many({"device_id": {"$in": list(_TEST_DEVICE_IDS)}})
    if _TEST_USER_IDS:
        _db.users.delete_many({"id": {"$in": list(_TEST_USER_IDS)}})


# ---------------- Tests ----------------
class TestFeedbackHappyPath:
    def test_happy_path_persists_all_fields(self, s):
        device_id = _register_device("test-fb-happy")
        # Ensure no prior cooldown from a previous run.
        _db.feedback.delete_many({"device_id": device_id})

        payload = {
            "device_id": device_id,
            "category": "suggestion",
            "message": "Please add dark mode",
            "contact_email": "user@example.com",
            "app_version": "1.0.0",
            "platform": "android",
        }
        r = s.post(f"{API}/feedback", json=payload)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["ok"] is True
        assert isinstance(body["id"], str) and len(body["id"]) >= 8
        uuid.UUID(body["id"])  # must be a valid UUID

        # Verify Mongo persistence.
        doc = _db.feedback.find_one({"id": body["id"]})
        assert doc is not None
        assert doc["device_id"] == device_id
        assert doc["category"] == "suggestion"
        assert doc["message"] == "Please add dark mode"
        assert doc["contact_email"] == "user@example.com"
        assert doc["app_version"] == "1.0.0"
        assert doc["platform"] == "android"
        assert doc["status"] == "new"
        assert isinstance(doc["created_at"], datetime)


class TestFeedbackValidation:
    def test_invalid_category_returns_400_with_valid_list(self, s):
        device_id = _register_device(f"test-fb-invcat-{uuid.uuid4().hex[:8]}")
        r = s.post(
            f"{API}/feedback",
            json={"device_id": device_id, "category": "spam", "message": "abc def"},
        )
        assert r.status_code == 400, r.text
        detail = r.json().get("detail", "")
        # Must list the four valid categories.
        for cat in ("suggestion", "bug", "praise", "other"):
            assert cat in detail, f"missing category {cat!r} in detail: {detail}"

    def test_missing_device_id_returns_400(self, s):
        r = s.post(
            f"{API}/feedback",
            json={"device_id": "", "category": "bug", "message": "hello world"},
        )
        assert r.status_code == 400, r.text
        assert "device_id is required" in r.json().get("detail", "")

    def test_message_too_short_returns_400(self, s):
        device_id = _register_device(f"test-fb-short-{uuid.uuid4().hex[:8]}")
        r = s.post(
            f"{API}/feedback",
            json={"device_id": device_id, "category": "bug", "message": "hi"},
        )
        assert r.status_code == 400, r.text
        detail = r.json().get("detail", "").lower()
        assert "min" in detail or "detail" in detail or "4" in detail

    def test_message_too_long_returns_400(self, s):
        device_id = _register_device(f"test-fb-long-{uuid.uuid4().hex[:8]}")
        big = "a" * 4001
        r = s.post(
            f"{API}/feedback",
            json={"device_id": device_id, "category": "bug", "message": big},
        )
        assert r.status_code == 400, r.text
        detail = r.json().get("detail", "").lower()
        assert "long" in detail or "max" in detail or "4000" in detail

    def test_invalid_contact_email_returns_400(self, s):
        device_id = _register_device(f"test-fb-bademail-{uuid.uuid4().hex[:8]}")
        r = s.post(
            f"{API}/feedback",
            json={
                "device_id": device_id,
                "category": "praise",
                "message": "great app love it",
                "contact_email": "not-an-email",
            },
        )
        assert r.status_code == 400, r.text
        assert "Invalid contact email" in r.json().get("detail", "")


class TestFeedbackCooldown:
    def test_same_device_within_30s_second_returns_429(self, s):
        device_id = _register_device(f"test-fb-cool-{uuid.uuid4().hex[:8]}")
        _db.feedback.delete_many({"device_id": device_id})

        r1 = s.post(
            f"{API}/feedback",
            json={
                "device_id": device_id,
                "category": "bug",
                "message": "first submission ok",
            },
        )
        assert r1.status_code == 200, r1.text

        r2 = s.post(
            f"{API}/feedback",
            json={
                "device_id": device_id,
                "category": "bug",
                "message": "second submission should be rate-limited",
            },
        )
        assert r2.status_code == 429, r2.text
        detail = r2.json().get("detail", "").lower()
        assert "slow" in detail or "try again" in detail

    def test_different_device_within_same_window_allowed(self, s):
        # Fire two distinct devices in quick succession — both should 200.
        d1 = _register_device(f"test-fb-devA-{uuid.uuid4().hex[:8]}")
        d2 = _register_device(f"test-fb-devB-{uuid.uuid4().hex[:8]}")
        _db.feedback.delete_many({"device_id": {"$in": [d1, d2]}})

        r1 = s.post(
            f"{API}/feedback",
            json={"device_id": d1, "category": "other", "message": "device A hello"},
        )
        assert r1.status_code == 200, r1.text

        r2 = s.post(
            f"{API}/feedback",
            json={"device_id": d2, "category": "other", "message": "device B hello"},
        )
        assert r2.status_code == 200, r2.text


class TestFeedbackAuthAttachment:
    def test_bearer_token_attaches_user_context(self, s):
        # Create a stub user row so get_current_user_optional can resolve it.
        google_sub = f"test-sub-{uuid.uuid4().hex[:8]}"
        user_id = str(uuid.uuid4())
        _TEST_USER_IDS.add(user_id)
        _db.users.insert_one({
            "id": user_id,
            "google_sub": google_sub,
            "email": "authuser@ironlock.dev",
            "name": "Auth User",
            "picture": None,
            "device_ids": [],
            "created_at": _now(),
            "updated_at": _now(),
            "last_login_at": _now(),
        })

        token = _mint_user_jwt(google_sub, user_id)
        device_id = _register_device(f"test-fb-auth-{uuid.uuid4().hex[:8]}")
        _db.feedback.delete_many({"device_id": device_id})

        r = s.post(
            f"{API}/feedback",
            json={
                "device_id": device_id,
                "category": "suggestion",
                "message": "authenticated feedback submission",
            },
            headers={"Authorization": f"Bearer {token}"},
        )
        assert r.status_code == 200, r.text
        fb_id = r.json()["id"]

        doc = _db.feedback.find_one({"id": fb_id})
        assert doc is not None
        assert doc.get("user_id") == user_id
        assert doc.get("user_google_sub") == google_sub
        assert doc.get("user_email") == "authuser@ironlock.dev"
