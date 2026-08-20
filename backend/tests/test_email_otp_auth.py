"""
Tests for the Email OTP authentication endpoints (POST /api/auth/email/*).
Uses a direct pymongo connection to (a) inspect the email_otps collection
and (b) inject known OTP docs for the happy-path (Resend actually sends
real email otherwise).
"""
import os
import hashlib
import time
import uuid
from datetime import datetime, timezone, timedelta

import pytest
import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL", "https://focus-vault-15.preview.emergentagent.com"
).rstrip("/")
API = f"{BASE_URL}/api"

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
JWT_SECRET = os.environ["IRONLOCK_JWT_SECRET"].strip()

_mongo = MongoClient(MONGO_URL)
_db = _mongo[DB_NAME]


def _hash_otp(otp: str, email: str) -> str:
    return hashlib.sha256(f"{otp}|{email}|{JWT_SECRET}".encode()).hexdigest()


def _now():
    return datetime.now(timezone.utc)


# ---------------- Fixtures ----------------
@pytest.fixture(scope="module")
def s():
    ses = requests.Session()
    ses.headers.update({"Content-Type": "application/json"})
    return ses


@pytest.fixture(autouse=True)
def _cleanup_between():
    yield
    # Best-effort cleanup of test emails after each test
    _db.email_otps.delete_many({"email": {"$regex": r"@(ironlock\.dev|resend\.dev)$"}})


@pytest.fixture(scope="module", autouse=True)
def _module_cleanup():
    yield
    _db.email_otps.delete_many({"email": {"$regex": r"@ironlock\.dev$"}})
    _db.users.delete_many({"email": {"$regex": r"@ironlock\.dev$"}})
    _db.devices.delete_many({"device_id": {"$regex": r"^test-(happy|otp)"}})
    _db.focus_stats.delete_many({"device_id": {"$regex": r"^test-(happy|otp)"}})


# ---------------- request-otp ----------------
class TestRequestOtp:
    def test_request_otp_success(self, s):
        # Resend blocks fake domains ("undeliverable recipient"); use their
        # sink address so we actually exercise the send transport.
        email = "delivered@resend.dev"
        _db.email_otps.delete_many({"email": email})
        r = s.post(
            f"{API}/auth/email/request-otp",
            json={"email": email, "device_id": "test-device-otp-1"},
        )
        # If Resend transport is down we accept 502 but must NOT accept 500
        if r.status_code == 502:
            pytest.skip(f"Emergent Resend proxy returned 502: {r.text}")
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["ok"] is True
        assert body["email"] == email
        assert body["expires_in"] == 600
        assert body["cooldown_sec"] == 60

        # Mongo doc should exist with all required fields
        doc = _db.email_otps.find_one({"email": email})
        assert doc is not None
        assert doc["otp_hash"] and isinstance(doc["otp_hash"], str)
        assert doc["attempts"] == 0
        assert doc["last_sent_at"] is not None
        assert doc["expires_at"] > _now().replace(tzinfo=None)

    def test_request_otp_invalid_email(self, s):
        r = s.post(
            f"{API}/auth/email/request-otp",
            json={"email": "not-an-email", "device_id": "d1"},
        )
        assert r.status_code == 400
        assert "valid email" in r.json()["detail"].lower()

    def test_request_otp_cooldown_429(self, s):
        email = "delivered@resend.dev"
        _db.email_otps.delete_many({"email": email})
        r1 = s.post(f"{API}/auth/email/request-otp", json={"email": email})
        if r1.status_code == 502:
            pytest.skip("Resend 502 on first request")
        assert r1.status_code == 200, r1.text
        # Immediate second request → 429 (cooldown)
        r2 = s.post(f"{API}/auth/email/request-otp", json={"email": email})
        assert r2.status_code == 429, r2.text
        assert "wait" in r2.json()["detail"].lower()


# ---------------- verify-otp validation ----------------
class TestVerifyOtpValidation:
    def test_verify_no_active_code(self, s):
        email = f"noactive-{uuid.uuid4().hex[:6]}@ironlock.dev"
        _db.email_otps.delete_many({"email": email})
        r = s.post(
            f"{API}/auth/email/verify-otp",
            json={"email": email, "otp": "123456"},
        )
        assert r.status_code == 400
        assert "no active code" in r.json()["detail"].lower()

    def test_verify_malformed_otp(self, s):
        r = s.post(
            f"{API}/auth/email/verify-otp",
            json={"email": "test@ironlock.dev", "otp": "12"},
        )
        assert r.status_code == 400
        assert "6-digit" in r.json()["detail"]

    def test_verify_wrong_otp_decrements_and_locks(self, s):
        email = f"brute-{uuid.uuid4().hex[:6]}@ironlock.dev"
        # Seed a valid otp doc directly so we don't spam Resend
        _db.email_otps.delete_many({"email": email})
        now = _now()
        _db.email_otps.insert_one({
            "email": email,
            "otp_hash": _hash_otp("999999", email),
            "expires_at": now + timedelta(minutes=10),
            "attempts": 0,
            "last_sent_at": now,
            "hourly_sent": 1,
            "hourly_window_started_at": now,
            "created_at": now,
            "updated_at": now,
        })

        # Wrong OTP #1
        r = s.post(f"{API}/auth/email/verify-otp", json={"email": email, "otp": "000000"})
        assert r.status_code == 400
        assert "incorrect code" in r.json()["detail"].lower()
        assert "4 attempts left" in r.json()["detail"]

        # Attempts 2..5
        for expected_left in (3, 2, 1, 0):
            r = s.post(f"{API}/auth/email/verify-otp", json={"email": email, "otp": "000000"})
            assert r.status_code == 400, r.text
            assert f"{expected_left} attempts left" in r.json()["detail"]

        # 6th attempt should hit the attempts>=5 cap → 429
        r6 = s.post(f"{API}/auth/email/verify-otp", json={"email": email, "otp": "000000"})
        assert r6.status_code == 429, r6.text
        assert "too many failed" in r6.json()["detail"].lower()
        # Doc must be deleted after the lockout
        assert _db.email_otps.find_one({"email": email}) is None


# ---------------- Happy path + device merge ----------------
class TestHappyPathAndMerge:
    email = "happy@ironlock.dev"
    device_id = "test-happy-device"

    def _seed_otp(self, otp="123456"):
        _db.email_otps.delete_many({"email": self.email})
        now = _now()
        _db.email_otps.insert_one({
            "email": self.email,
            "otp_hash": _hash_otp(otp, self.email),
            "expires_at": now + timedelta(minutes=10),
            "attempts": 0,
            "last_sent_at": now,
            "hourly_sent": 1,
            "hourly_window_started_at": now,
            "created_at": now,
            "updated_at": now,
        })

    def test_00_register_device_first(self, s):
        # Clean any leftover from previous runs
        _db.devices.delete_many({"device_id": self.device_id})
        _db.focus_stats.delete_many({"device_id": self.device_id})
        _db.users.delete_many({"google_sub": f"email:{self.email}"})

        r = s.post(f"{API}/devices/register", json={"device_id": self.device_id, "platform": "android"})
        assert r.status_code == 200, r.text
        # Confirm device row exists WITHOUT google_sub
        dev = _db.devices.find_one({"device_id": self.device_id})
        assert dev is not None
        assert dev.get("google_sub") is None

    def test_01_happy_path_verify(self, s):
        self._seed_otp("123456")
        r = s.post(
            f"{API}/auth/email/verify-otp",
            json={"email": self.email, "otp": "123456", "device_id": self.device_id},
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["token_type"] == "bearer"
        assert body["access_token"] and isinstance(body["access_token"], str)
        user = body["user"]
        assert user["email"] == self.email
        assert user["google_sub"] == f"email:{self.email}"
        assert user["auth_provider"] == "email"
        assert isinstance(body["migration"], dict)

        # OTP doc must be deleted (single-use)
        assert _db.email_otps.find_one({"email": self.email}) is None

        # Users doc created
        u = _db.users.find_one({"google_sub": f"email:{self.email}"})
        assert u is not None
        assert u["auth_provider"] == "email"
        assert u["email"] == self.email

        # Device merge: devices row should now have the email_sub attached
        dev = _db.devices.find_one({"device_id": self.device_id})
        assert dev is not None
        assert dev.get("google_sub") == f"email:{self.email}"
        assert dev.get("linked_at") is not None

        # Stash token/user_id on the class for later tests
        TestHappyPathAndMerge._access_token = body["access_token"]
        TestHappyPathAndMerge._user_id = user["id"]

    def test_02_auth_me_with_jwt(self, s):
        token = getattr(TestHappyPathAndMerge, "_access_token", None)
        assert token, "prior happy-path test must have set token"
        r = s.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 200, r.text
        me = r.json()
        assert me["email"] == self.email
        assert me["google_sub"] == f"email:{self.email}"
        assert me["auth_provider"] == "email"

    def test_03_idempotency_same_user(self, s):
        # Fresh OTP for same email — should return SAME user_id, no duplicate row
        self._seed_otp("654321")
        r = s.post(
            f"{API}/auth/email/verify-otp",
            json={"email": self.email, "otp": "654321", "device_id": self.device_id},
        )
        assert r.status_code == 200, r.text
        user = r.json()["user"]
        assert user["id"] == getattr(TestHappyPathAndMerge, "_user_id"), \
            "Idempotent login must return the same user_id"

        # And only ONE users row exists
        count = _db.users.count_documents({"google_sub": f"email:{self.email}"})
        assert count == 1, f"Duplicate users row created ({count})"


# ---------------- Non-regression: /auth/google shape ----------------
class TestGoogleAuthNonRegression:
    def test_google_auth_rejects_invalid_token_shape_unchanged(self, s):
        # We can't produce a real Google ID token, but we can confirm the
        # endpoint STILL exists and rejects garbage with 401 (not 500), and
        # that the request-schema unchanged (id_token + device_id).
        r = s.post(
            f"{API}/auth/google",
            json={"id_token": "definitely-not-a-jwt", "device_id": "test-device-x"},
        )
        assert r.status_code == 401, r.text
        assert "invalid" in r.json()["detail"].lower()

    def test_auth_me_requires_bearer(self, s):
        r = s.get(f"{API}/auth/me")
        assert r.status_code == 401
