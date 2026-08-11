"""
Admin Broadcast Push Notification endpoint tests.

Covers:
  - GET  /api/admin/broadcast-audience
  - POST /api/admin/broadcast-push  (dry_run + real + rate limit + validation)
  - GET  /api/admin/broadcast-history

Uses FastAPI TestClient so we can monkeypatch `services.push.is_available`
and `services.push.send_multicast` without needing live FCM credentials.
Auth is exercised end-to-end by minting real HS256 JWTs that match
`ADMIN_EMAILS` in /app/backend/.env.
"""

import os
import uuid
import asyncio
import pytest
import pytest_asyncio
import jwt as _jwt
import httpx
from datetime import datetime, timezone, timedelta
from dotenv import load_dotenv
from pymongo import MongoClient

# Load backend .env before importing server
load_dotenv("/app/backend/.env")

import services.push as push_module  # noqa: E402
from server import app, _LAST_BROADCAST_AT  # noqa: E402

# Share a single event loop across the module so Motor's client (which was
# bound to a loop at server.py import time) doesn't hit "Event loop is
# closed" between tests.
pytestmark = pytest.mark.asyncio(loop_scope="module")

JWT_SECRET = os.environ["IRONLOCK_JWT_SECRET"]
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
ADMIN_EMAILS_RAW = os.environ.get("ADMIN_EMAILS", "")
ADMIN_EMAIL = "md.salman.fb73@gmail.com"

JWT_ISSUER = "ironlock"
JWT_AUDIENCE = "ironlock-app"


# -----------------------------------------------------------------------------
# Helpers / fixtures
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


def _auth_headers(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(scope="module")
def mongo_db():
    client = MongoClient(MONGO_URL)
    yield client[DB_NAME]
    client.close()


@pytest_asyncio.fixture(scope="module", loop_scope="module")
async def client():
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


@pytest.fixture(scope="module")
def admin_user(mongo_db):
    google_sub = f"TEST-admin-bcast-{uuid.uuid4()}"
    mongo_db.users.insert_one({
        "google_sub": google_sub,
        "id": google_sub,
        "email": ADMIN_EMAIL,
        "name": "Test Admin BCast",
        "created_at": datetime.now(timezone.utc),
    })
    token = _mint_jwt(google_sub)
    yield {"sub": google_sub, "email": ADMIN_EMAIL, "token": token}
    mongo_db.users.delete_one({"google_sub": google_sub})


@pytest.fixture(scope="module")
def non_admin_user(mongo_db):
    google_sub = f"TEST-user-bcast-{uuid.uuid4()}"
    email = f"TEST-nonadmin-bcast-{uuid.uuid4()}@example.com"
    mongo_db.users.insert_one({
        "google_sub": google_sub,
        "id": google_sub,
        "email": email,
        "name": "Test NonAdmin BCast",
        "created_at": datetime.now(timezone.utc),
    })
    token = _mint_jwt(google_sub)
    yield {"sub": google_sub, "email": email, "token": token}
    mongo_db.users.delete_one({"google_sub": google_sub})


TEST_TOKEN_PREFIX = "TEST_BCAST_TOKEN_"


@pytest.fixture(autouse=True)
def _clean_test_state(mongo_db):
    """Wipe TEST_-prefixed devices, TEST-flagged broadcasts, and reset the
    in-memory per-admin rate-limit cache before every test."""
    mongo_db.devices.delete_many({"device_id": {"$regex": "^TEST_BCAST_"}})
    mongo_db.devices.delete_many({"fcm_token": {"$regex": f"^{TEST_TOKEN_PREFIX}"}})
    mongo_db.admin_broadcasts.delete_many({"title": {"$regex": "^TEST_BCAST"}})
    _LAST_BROADCAST_AT.clear()
    yield
    mongo_db.devices.delete_many({"device_id": {"$regex": "^TEST_BCAST_"}})
    mongo_db.devices.delete_many({"fcm_token": {"$regex": f"^{TEST_TOKEN_PREFIX}"}})
    mongo_db.admin_broadcasts.delete_many({"title": {"$regex": "^TEST_BCAST"}})
    _LAST_BROADCAST_AT.clear()


def _seed_devices(mongo_db, with_tokens: int = 0, without_tokens: int = 0):
    docs = []
    for i in range(with_tokens):
        docs.append({
            "device_id": f"TEST_BCAST_D_TOK_{i}_{uuid.uuid4()}",
            "fcm_token": f"{TEST_TOKEN_PREFIX}{i}_{uuid.uuid4()}",
            "platform": "android",
            "created_at": datetime.now(timezone.utc),
        })
    for i in range(without_tokens):
        docs.append({
            "device_id": f"TEST_BCAST_D_NO_{i}_{uuid.uuid4()}",
            "platform": "android",
            "created_at": datetime.now(timezone.utc),
        })
    if docs:
        mongo_db.devices.insert_many(docs)
    return docs


# =============================================================================
# 1. Auth guards
# =============================================================================
class TestAuthGuards:

    async def test_audience_unauth_401(self, client):
        r = await client.get("/api/admin/broadcast-audience")
        assert r.status_code == 401, r.text

    async def test_audience_non_admin_403(self, client, non_admin_user):
        r = await client.get(
            "/api/admin/broadcast-audience",
            headers=_auth_headers(non_admin_user["token"]),
        )
        assert r.status_code == 403, r.text

    async def test_audience_admin_200(self, client, admin_user):
        r = await client.get(
            "/api/admin/broadcast-audience",
            headers=_auth_headers(admin_user["token"]),
        )
        assert r.status_code == 200, r.text
        assert "eligible_devices" in r.json()

    async def test_push_unauth_401(self, client):
        r = await client.post("/api/admin/broadcast-push",
                        json={"title": "T", "body": "B"})
        assert r.status_code == 401, r.text

    async def test_push_non_admin_403(self, client, non_admin_user):
        r = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(non_admin_user["token"]),
            json={"title": "T", "body": "B"},
        )
        assert r.status_code == 403, r.text

    async def test_history_unauth_401(self, client):
        r = await client.get("/api/admin/broadcast-history")
        assert r.status_code == 401, r.text

    async def test_history_non_admin_403(self, client, non_admin_user):
        r = await client.get(
            "/api/admin/broadcast-history",
            headers=_auth_headers(non_admin_user["token"]),
        )
        assert r.status_code == 403, r.text


# =============================================================================
# 2. Audience count
# =============================================================================
class TestAudienceCount:

    async def test_audience_counts_only_devices_with_fcm_token(
        self, client, admin_user, mongo_db,
    ):
        baseline_resp = await client.get(
            "/api/admin/broadcast-audience",
            headers=_auth_headers(admin_user["token"]),
        )
        baseline = baseline_resp.json()["eligible_devices"]

        _seed_devices(mongo_db, with_tokens=3, without_tokens=5)
        # Also add a device with empty-string token — must be excluded
        mongo_db.devices.insert_one({
            "device_id": f"TEST_BCAST_D_EMPTY_{uuid.uuid4()}",
            "fcm_token": "",
            "platform": "android",
        })

        r = await client.get(
            "/api/admin/broadcast-audience",
            headers=_auth_headers(admin_user["token"]),
        )
        assert r.status_code == 200, r.text
        assert r.json()["eligible_devices"] == baseline + 3


# =============================================================================
# 3. Payload validation
# =============================================================================
class TestPayloadValidation:

    @pytest.mark.parametrize("bad_title", ["", "   ", "x" * 65])
    async def test_invalid_title_400(self, client, admin_user, bad_title):
        r = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={"title": bad_title, "body": "valid body"},
        )
        assert r.status_code == 400, r.text
        assert "title" in r.json().get("detail", "").lower()

    @pytest.mark.parametrize("bad_body", ["", "   ", "x" * 241])
    async def test_invalid_body_400(self, client, admin_user, bad_body):
        r = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={"title": "valid", "body": bad_body},
        )
        assert r.status_code == 400, r.text
        assert "body" in r.json().get("detail", "").lower()

    async def test_deeplink_too_long_400(self, client, admin_user):
        r = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={
                "title": "valid",
                "body": "valid",
                "deeplink": "ironlock://" + ("x" * 260),
            },
        )
        assert r.status_code == 400, r.text
        assert "deeplink" in r.json().get("detail", "").lower()

    async def test_title_at_max_64_and_body_at_max_240_pass(
        self, client, admin_user, monkeypatch,
    ):
        # No devices → short-circuits before FCM check.
        monkeypatch.setattr(push_module, "is_available", lambda: True)
        monkeypatch.setattr(push_module, "send_multicast",
                            lambda **kw: {"success_count": 0, "failure_count": 0, "invalid_tokens": []})
        r = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={"title": "x" * 64, "body": "y" * 240},
        )
        assert r.status_code == 200, r.text


# =============================================================================
# 4. Dry run
# =============================================================================
class TestDryRun:

    async def test_dry_run_does_not_send_or_record(
        self, client, admin_user, mongo_db, monkeypatch,
    ):
        called = {"count": 0}

        def _boom(**kwargs):
            called["count"] += 1
            return {"success_count": 999, "failure_count": 0, "invalid_tokens": []}

        monkeypatch.setattr(push_module, "is_available", lambda: True)
        monkeypatch.setattr(push_module, "send_multicast", _boom)

        _seed_devices(mongo_db, with_tokens=4)

        r = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={"title": "TEST_BCAST dry", "body": "hello", "dry_run": True},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True
        assert data.get("dry_run") is True
        assert data.get("eligible_devices") == 4
        assert called["count"] == 0, "FCM must NOT be called on dry_run"

        # No audit record persisted
        assert mongo_db.admin_broadcasts.count_documents(
            {"title": "TEST_BCAST dry"}
        ) == 0

    async def test_dry_run_ignores_rate_limit(
        self, client, admin_user, mongo_db, monkeypatch,
    ):
        monkeypatch.setattr(push_module, "is_available", lambda: True)
        monkeypatch.setattr(push_module, "send_multicast",
                            lambda **kw: {"success_count": 1, "failure_count": 0, "invalid_tokens": []})
        _seed_devices(mongo_db, with_tokens=1)

        # First a real send to set the rate-limit clock
        r1 = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={"title": "TEST_BCAST real1", "body": "hello"},
        )
        assert r1.status_code == 200, r1.text

        # A follow-up dry_run must NOT trigger 429
        r2 = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={"title": "TEST_BCAST dry2", "body": "hello", "dry_run": True},
        )
        assert r2.status_code == 200, r2.text
        assert r2.json().get("dry_run") is True


# =============================================================================
# 5. Rate limit
# =============================================================================
class TestRateLimit:

    async def test_second_real_send_within_60s_returns_429(
        self, client, admin_user, mongo_db, monkeypatch,
    ):
        monkeypatch.setattr(push_module, "is_available", lambda: True)
        monkeypatch.setattr(push_module, "send_multicast",
                            lambda **kw: {"success_count": 1, "failure_count": 0, "invalid_tokens": []})
        _seed_devices(mongo_db, with_tokens=1)

        r1 = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={"title": "TEST_BCAST rl-1", "body": "b"},
        )
        assert r1.status_code == 200, r1.text

        r2 = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={"title": "TEST_BCAST rl-2", "body": "b"},
        )
        assert r2.status_code == 429, r2.text
        detail = r2.json().get("detail") or {}
        assert isinstance(detail, dict), f"expected structured detail, got {detail!r}"
        assert detail.get("reason") == "rate_limited"
        assert isinstance(detail.get("retry_after_seconds"), int)
        assert 0 <= detail["retry_after_seconds"] <= 60


# =============================================================================
# 6. Empty audience
# =============================================================================
class TestEmptyAudience:

    async def test_empty_audience_short_circuits_without_fcm_call(
        self, client, admin_user, mongo_db, monkeypatch,
    ):
        # Even if FCM is "unavailable", empty audience should return 200.
        monkeypatch.setattr(push_module, "is_available", lambda: False)
        called = {"count": 0}
        monkeypatch.setattr(push_module, "send_multicast",
                            lambda **kw: called.__setitem__("count", called["count"] + 1))

        # Wipe any residual tokens so the audience really is 0.
        mongo_db.devices.update_many({}, {"$unset": {"fcm_token": ""}})

        r = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={"title": "TEST_BCAST empty", "body": "b"},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True
        assert data.get("success_count") == 0
        assert data.get("eligible_devices") == 0
        assert "No devices" in (data.get("note") or "")
        assert called["count"] == 0

        # No audit record for the empty-audience short-circuit either.
        assert mongo_db.admin_broadcasts.count_documents(
            {"title": "TEST_BCAST empty"}
        ) == 0


# =============================================================================
# 7. History
# =============================================================================
class TestHistory:

    async def test_history_only_records_non_dry_run_sorted_desc(
        self, client, admin_user, mongo_db, monkeypatch,
    ):
        monkeypatch.setattr(push_module, "is_available", lambda: True)
        monkeypatch.setattr(push_module, "send_multicast",
                            lambda **kw: {"success_count": 2, "failure_count": 0, "invalid_tokens": []})
        _seed_devices(mongo_db, with_tokens=2)

        # Dry run first (should NOT appear in history)
        r_dry = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={"title": "TEST_BCAST hist-dry", "body": "b", "dry_run": True},
        )
        assert r_dry.status_code == 200

        # One real send
        r_real = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={"title": "TEST_BCAST hist-real", "body": "b"},
        )
        assert r_real.status_code == 200

        r = await client.get(
            "/api/admin/broadcast-history?limit=5",
            headers=_auth_headers(admin_user["token"]),
        )
        assert r.status_code == 200, r.text
        items = r.json().get("items") or []
        assert isinstance(items, list)

        titles = [it.get("title") for it in items]
        assert "TEST_BCAST hist-real" in titles
        assert "TEST_BCAST hist-dry" not in titles

        # created_at desc ordering across our test entries
        our = [it for it in items if str(it.get("title", "")).startswith("TEST_BCAST")]
        created_ats = [it["created_at"] for it in our]
        assert created_ats == sorted(created_ats, reverse=True), (
            f"expected desc order, got {created_ats}"
        )

        # Row shape
        row = next(it for it in items if it.get("title") == "TEST_BCAST hist-real")
        for k in ("id", "created_at", "sent_by", "success_count",
                  "failure_count", "eligible_devices"):
            assert k in row, f"history row missing {k}: {row}"
        assert row["sent_by"] == ADMIN_EMAIL


# =============================================================================
# 8. FCM not configured
# =============================================================================
class TestFcmNotConfigured:

    async def test_real_send_returns_503_when_fcm_unavailable(
        self, client, admin_user, mongo_db, monkeypatch,
    ):
        monkeypatch.setattr(push_module, "is_available", lambda: False)
        monkeypatch.setattr(push_module, "send_multicast",
                            lambda **kw: pytest.fail("send_multicast should not be called"))

        _seed_devices(mongo_db, with_tokens=2)

        r = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={"title": "TEST_BCAST 503", "body": "b"},
        )
        assert r.status_code == 503, r.text

        # No history recorded on failure
        assert mongo_db.admin_broadcasts.count_documents(
            {"title": "TEST_BCAST 503"}
        ) == 0


# =============================================================================
# 9. Token pruning
# =============================================================================
class TestTokenPruning:

    async def test_invalid_tokens_are_pruned_from_devices(
        self, client, admin_user, mongo_db, monkeypatch,
    ):
        _seed_devices(mongo_db, with_tokens=3)

        # Grab the actual seeded tokens so we can mark two of them invalid.
        seeded = list(mongo_db.devices.find(
            {"fcm_token": {"$regex": f"^{TEST_TOKEN_PREFIX}"}},
            {"_id": 0, "device_id": 1, "fcm_token": 1},
        ))
        assert len(seeded) == 3
        invalid = [seeded[0]["fcm_token"], seeded[1]["fcm_token"]]

        monkeypatch.setattr(push_module, "is_available", lambda: True)
        monkeypatch.setattr(push_module, "send_multicast",
                            lambda **kw: {
                                "success_count": 1,
                                "failure_count": 2,
                                "invalid_tokens": invalid,
                            })

        r = await client.post(
            "/api/admin/broadcast-push",
            headers=_auth_headers(admin_user["token"]),
            json={"title": "TEST_BCAST prune", "body": "b"},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["success_count"] == 1
        assert data["failure_count"] == 2
        assert data["invalid_tokens_pruned"] == 2

        # The two invalid tokens must be unset in the DB
        still_there = mongo_db.devices.count_documents(
            {"fcm_token": {"$in": invalid}}
        )
        assert still_there == 0
        # The one good token is still there
        assert mongo_db.devices.count_documents(
            {"fcm_token": seeded[2]["fcm_token"]}
        ) == 1
