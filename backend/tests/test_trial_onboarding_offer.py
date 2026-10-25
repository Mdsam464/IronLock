"""Trial onboarding offer API regression: offer contract, ownership, idempotency, and fixed-7-day safeguards."""

import os
import uuid
from datetime import datetime, timezone

import pytest
import requests
from dotenv import load_dotenv
from pathlib import Path

try:
    from pymongo import MongoClient
except Exception:  # pragma: no cover
    MongoClient = None


# Module: /trial/offer + /trial/start + /premium/status critical contract tests
load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
BASE_URL = (os.environ.get("EXPO_PUBLIC_BACKEND_URL") or "").rstrip("/")
MONGO_URL = os.environ.get("MONGO_URL")
DB_NAME = os.environ.get("DB_NAME")


def _parse_iso(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(timezone.utc)


@pytest.fixture(scope="module")
def api_client():
    if not BASE_URL:
        pytest.skip("EXPO_PUBLIC_BACKEND_URL missing")
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def db_collection():
    if MongoClient is None or not MONGO_URL or not DB_NAME:
        return None
    client = MongoClient(MONGO_URL)
    return client[DB_NAME].premium_users


@pytest.fixture(scope="module")
def trial_fixture_state(db_collection):
    state = {"device_ids": set(), "fingerprints": set(), "inserted_ids": set()}
    yield state
    if db_collection is None:
        return
    dids = list(state["device_ids"])
    fps = list(state["fingerprints"])
    ids = list(state["inserted_ids"])
    if dids:
        db_collection.delete_many({"device_id": {"$in": dids}})
        db_collection.database.devices.delete_many({"device_id": {"$in": dids}})
    if fps:
        db_collection.delete_many({"install_fingerprint": {"$in": fps}})
    if ids:
        db_collection.delete_many({"id": {"$in": ids}})


def _register_device(api_client, state):
    device_id = f"premium-onboarding-test-{uuid.uuid4()}"
    res = api_client.post(f"{BASE_URL}/api/devices/register", json={"device_id": device_id, "platform": "android"})
    assert res.status_code == 200, res.text
    body = res.json()
    state["device_ids"].add(device_id)
    return device_id, body.get("device_token")


def _auth(token: str):
    return {"Authorization": f"Bearer {token}"}


def test_trial_offer_returns_7_days_and_no_auto_renew(api_client):
    res = api_client.get(f"{BASE_URL}/api/trial/offer")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["days"] == 7
    assert body["auto_renews"] is False
    delta = (_parse_iso(body["estimated_end"]) - _parse_iso(body["server_time"])).total_seconds()
    assert 6.9 * 86400 <= delta <= 7.1 * 86400


def test_trial_start_refuses_missing_fingerprint(api_client, trial_fixture_state):
    device_id, token = _register_device(api_client, trial_fixture_state)
    res = api_client.post(
        f"{BASE_URL}/api/trial/start",
        json={"device_id": device_id, "intent": "trading", "offer": "onboarding_7d"},
        headers=_auth(token),
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["created"] is False
    assert body["reason"] == "install_fingerprint_required"
    assert body["tier"] == "free"


def test_trial_start_invalid_offer_returns_422(api_client, trial_fixture_state):
    device_id, token = _register_device(api_client, trial_fixture_state)
    res = api_client.post(
        f"{BASE_URL}/api/trial/start",
        json={"device_id": device_id, "install_fingerprint": f"premium-onboarding-test-fp-{uuid.uuid4()}", "offer": "bad_offer"},
        headers=_auth(token),
    )
    assert res.status_code == 422, res.text


def test_trial_start_cross_device_token_rejected_403(api_client, trial_fixture_state):
    owner_device, owner_token = _register_device(api_client, trial_fixture_state)
    victim_device, _victim_token = _register_device(api_client, trial_fixture_state)
    res = api_client.post(
        f"{BASE_URL}/api/trial/start",
        json={"device_id": victim_device, "install_fingerprint": f"premium-onboarding-test-fp-{uuid.uuid4()}", "offer": "onboarding_7d"},
        headers=_auth(owner_token),
    )
    assert res.status_code == 403, res.text
    assert owner_device != victim_device


def test_onboarding_7d_fixed_trial_idempotent_and_not_auto_extended(api_client, trial_fixture_state):
    device_id, token = _register_device(api_client, trial_fixture_state)
    fp = f"premium-onboarding-test-fp-{uuid.uuid4()}"
    trial_fixture_state["fingerprints"].add(fp)

    create = api_client.post(
        f"{BASE_URL}/api/trial/start",
        json={"device_id": device_id, "intent": "trading", "install_fingerprint": fp, "offer": "onboarding_7d"},
        headers=_auth(token),
    )
    assert create.status_code == 200, create.text
    b1 = create.json()
    assert b1["created"] is True

    idem = api_client.post(
        f"{BASE_URL}/api/trial/start",
        json={"device_id": device_id, "intent": "trading", "install_fingerprint": fp, "offer": "onboarding_7d"},
        headers=_auth(token),
    )
    assert idem.status_code == 200, idem.text
    b2 = idem.json()
    assert b2["created"] is False
    assert b2["tier"] == "trial"

    status = api_client.get(f"{BASE_URL}/api/premium/status", params={"device_id": device_id}, headers=_auth(token))
    assert status.status_code == 200, status.text
    st = status.json()
    assert st["active"] is True
    assert st["is_trial"] is True
    span_days = (_parse_iso(st["trial_ends_at"]) - _parse_iso(st["trial_started_at"])).total_seconds() / 86400
    assert 6.9 <= span_days <= 7.1


def test_same_fingerprint_mirrors_trial_on_new_device(api_client, trial_fixture_state):
    device_a, token_a = _register_device(api_client, trial_fixture_state)
    fp = f"premium-onboarding-test-fp-{uuid.uuid4()}"
    trial_fixture_state["fingerprints"].add(fp)

    start_a = api_client.post(
        f"{BASE_URL}/api/trial/start",
        json={"device_id": device_a, "intent": "trading", "install_fingerprint": fp, "offer": "onboarding_7d"},
        headers=_auth(token_a),
    )
    assert start_a.status_code == 200, start_a.text

    st_a = api_client.get(f"{BASE_URL}/api/premium/status", params={"device_id": device_a}, headers=_auth(token_a))
    assert st_a.status_code == 200, st_a.text
    end_a = st_a.json().get("trial_ends_at")
    assert end_a

    device_b, token_b = _register_device(api_client, trial_fixture_state)
    start_b = api_client.post(
        f"{BASE_URL}/api/trial/start",
        json={"device_id": device_b, "intent": "trading", "install_fingerprint": fp, "offer": "onboarding_7d"},
        headers=_auth(token_b),
    )
    assert start_b.status_code == 200, start_b.text
    b = start_b.json()
    assert b["created"] is False
    assert b.get("fingerprint_reused") is True

    st_b = api_client.get(f"{BASE_URL}/api/premium/status", params={"device_id": device_b}, headers=_auth(token_b))
    assert st_b.status_code == 200, st_b.text
    end_b = st_b.json().get("trial_ends_at")
    assert end_b == end_a


def test_legacy_offer_without_onboarding_flag_stays_configured_duration(api_client, trial_fixture_state):
    device_id, token = _register_device(api_client, trial_fixture_state)
    fp = f"premium-onboarding-test-fp-{uuid.uuid4()}"
    trial_fixture_state["fingerprints"].add(fp)
    res = api_client.post(
        f"{BASE_URL}/api/trial/start",
        json={"device_id": device_id, "intent": "study", "install_fingerprint": fp},
        headers=_auth(token),
    )
    assert res.status_code == 200, res.text

    st = api_client.get(f"{BASE_URL}/api/premium/status", params={"device_id": device_id}, headers=_auth(token))
    assert st.status_code == 200, st.text
    body = st.json()
    assert body["active"] is True
    span_days = (_parse_iso(body["trial_ends_at"]) - _parse_iso(body["trial_started_at"])).total_seconds() / 86400
    assert 29.5 <= span_days <= 30.5


def test_existing_paid_row_untouched_when_trial_start_called(api_client, trial_fixture_state, db_collection):
    if db_collection is None:
        pytest.skip("Mongo fixture unavailable for paid-row preservation test")
    device_id, token = _register_device(api_client, trial_fixture_state)
    fp = f"premium-onboarding-test-fp-{uuid.uuid4()}"
    trial_fixture_state["fingerprints"].add(fp)

    paid_id = str(uuid.uuid4())
    trial_fixture_state["inserted_ids"].add(paid_id)
    now = datetime.now(timezone.utc)
    paid_end = now.replace(microsecond=0) if now.tzinfo else now
    paid_end = paid_end.replace(year=paid_end.year + 1)
    db_collection.insert_one(
        {
            "id": paid_id,
            "device_id": device_id,
            "tier": "annual",
            "status": "active",
            "is_trial": False,
            "verified": True,
            "current_period_end": paid_end,
            "trial_started_at": None,
            "install_fingerprint": "paid-fixture-ignore",
            "created_at": now,
            "updated_at": now,
        }
    )

    res = api_client.post(
        f"{BASE_URL}/api/trial/start",
        json={"device_id": device_id, "intent": "trading", "install_fingerprint": fp, "offer": "onboarding_7d"},
        headers=_auth(token),
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["created"] is False
    assert body["tier"] == "annual"
    assert body["status"] == "active"
