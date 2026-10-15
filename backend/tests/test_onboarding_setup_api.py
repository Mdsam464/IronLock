"""Onboarding setup API coverage: auth ownership, validation, persistence, and lock-domain carry-through."""
import os
import uuid

import pytest
import requests


# Module: onboarding setup + lock status integration checks
BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL")


def _valid_setup_payload() -> dict:
    return {
        "version": 1,
        "primaryGoal": "trading",
        "additionalGoals": ["study"],
        "tradingApps": ["com.robinhood.android"],
        "dailyTradeLimit": 3,
        "cooldownMinutes": 15,
        "tradingHours": {
            "openHour": 9,
            "openMinute": 15,
            "closeHour": 15,
            "closeMinute": 30,
            "includeWeekends": False,
        },
        "focusRules": {
            "study": {
                "blockedApps": ["com.instagram.android"],
                "blockedWebsites": ["social_media"],
                "sessionMinutes": 60,
                "breakMinutes": 10,
            },
            "productivity": {
                "blockedApps": ["com.google.android.youtube"],
                "blockedWebsites": ["entertainment"],
                "sessionMinutes": 45,
                "breakMinutes": 10,
            },
            "adult": {
                "blockedApps": [],
                "blockedWebsites": ["adult"],
                "sessionMinutes": 60,
                "breakMinutes": 10,
            },
        },
        "lockMinutes": 60,
    }


@pytest.fixture(scope="module")
def api_client():
    if not BASE_URL:
        pytest.skip("EXPO_PUBLIC_BACKEND_URL missing")
    session = requests.Session()
    session.headers.update({"Content-Type": "application/json"})
    return session


def _register_device(api_client, prefix="onboarding-test"):
    device_id = f"{prefix}-{uuid.uuid4()}"
    res = api_client.post(
        f"{BASE_URL.rstrip('/')}/api/devices/register",
        json={"device_id": device_id, "platform": "android"},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    return device_id, body["device_token"]


def _auth(token: str):
    return {"Authorization": f"Bearer {token}"}


def test_onboarding_put_get_persists_exact_setup(api_client):
    device_id, token = _register_device(api_client)
    setup = _valid_setup_payload()

    put_res = api_client.put(
        f"{BASE_URL.rstrip('/')}/api/onboarding/setup",
        json={"device_id": device_id, "setup": setup},
        headers=_auth(token),
    )
    assert put_res.status_code == 200, put_res.text
    put_body = put_res.json()
    assert put_body["setup"]["primaryGoal"] == "trading"
    assert put_body["setup"]["lockMinutes"] == 60
    assert put_body["updated_at"]

    get_res = api_client.get(
        f"{BASE_URL.rstrip('/')}/api/onboarding/setup",
        params={"device_id": device_id},
        headers=_auth(token),
    )
    assert get_res.status_code == 200, get_res.text
    get_body = get_res.json()
    assert get_body["setup"] == setup
    assert get_body["updated_at"]


def test_onboarding_get_cross_device_rejected_403(api_client):
    owner_device, owner_token = _register_device(api_client)
    intruder_device, _intruder_token = _register_device(api_client)

    res = api_client.get(
        f"{BASE_URL.rstrip('/')}/api/onboarding/setup",
        params={"device_id": intruder_device},
        headers=_auth(owner_token),
    )
    assert res.status_code == 403, res.text

    # sanity: owner token can still access owner device
    ok = api_client.get(
        f"{BASE_URL.rstrip('/')}/api/onboarding/setup",
        params={"device_id": owner_device},
        headers=_auth(owner_token),
    )
    assert ok.status_code == 200, ok.text


def test_onboarding_put_cross_device_rejected_403(api_client):
    owner_device, owner_token = _register_device(api_client)
    victim_device, _victim_token = _register_device(api_client)

    res = api_client.put(
        f"{BASE_URL.rstrip('/')}/api/onboarding/setup",
        json={"device_id": victim_device, "setup": _valid_setup_payload()},
        headers=_auth(owner_token),
    )
    assert res.status_code == 403, res.text

    # sanity: owner still able to write to own row
    own_write = api_client.put(
        f"{BASE_URL.rstrip('/')}/api/onboarding/setup",
        json={"device_id": owner_device, "setup": _valid_setup_payload()},
        headers=_auth(owner_token),
    )
    assert own_write.status_code == 200, own_write.text


def test_onboarding_rejects_duplicate_goals_422(api_client):
    device_id, token = _register_device(api_client)
    bad = _valid_setup_payload()
    bad["additionalGoals"] = ["trading"]

    res = api_client.put(
        f"{BASE_URL.rstrip('/')}/api/onboarding/setup",
        json={"device_id": device_id, "setup": bad},
        headers=_auth(token),
    )
    assert res.status_code == 422, res.text


def test_onboarding_rejects_invalid_lock_minutes_enum_422(api_client):
    device_id, token = _register_device(api_client)
    bad = _valid_setup_payload()
    bad["lockMinutes"] = 90

    res = api_client.put(
        f"{BASE_URL.rstrip('/')}/api/onboarding/setup",
        json={"device_id": device_id, "setup": bad},
        headers=_auth(token),
    )
    assert res.status_code == 422, res.text


def test_onboarding_rejects_invalid_package_name_422(api_client):
    device_id, token = _register_device(api_client)
    bad = _valid_setup_payload()
    bad["tradingApps"] = ["badpackage"]

    res = api_client.put(
        f"{BASE_URL.rstrip('/')}/api/onboarding/setup",
        json={"device_id": device_id, "setup": bad},
        headers=_auth(token),
    )
    assert res.status_code == 422, res.text


def test_onboarding_rejects_mutation_during_active_lock_409(api_client):
    device_id, token = _register_device(api_client)
    start = api_client.post(
        f"{BASE_URL.rstrip('/')}/api/lock/start",
        json={
            "device_id": device_id,
            "duration_seconds": 1200,
            "categories": ["social_media"],
            "custom_block_packages": ["com.instagram.android"],
            "custom_block_domains": ["instagram.com"],
            "whitelist_packages": [],
            "confirmation": "I AGREE",
        },
        headers=_auth(token),
    )
    assert start.status_code == 200, start.text

    mutate = api_client.put(
        f"{BASE_URL.rstrip('/')}/api/onboarding/setup",
        json={"device_id": device_id, "setup": _valid_setup_payload()},
        headers=_auth(token),
    )
    assert mutate.status_code == 409, mutate.text


def test_lock_status_preserves_custom_block_domains(api_client):
    device_id, token = _register_device(api_client)
    custom_domains = ["onboarding-test.example.com", "sub.onboarding-test.example.com"]
    start = api_client.post(
        f"{BASE_URL.rstrip('/')}/api/lock/start",
        json={
            "device_id": device_id,
            "duration_seconds": 1200,
            "categories": ["social_media"],
            "custom_block_packages": ["com.instagram.android"],
            "custom_block_domains": custom_domains,
            "whitelist_packages": [],
            "confirmation": "I AGREE",
        },
        headers=_auth(token),
    )
    assert start.status_code == 200, start.text

    status = api_client.get(
        f"{BASE_URL.rstrip('/')}/api/lock/status",
        params={"device_id": device_id},
        headers=_auth(token),
    )
    assert status.status_code == 200, status.text
    body = status.json()
    assert body["active"] is True
    returned = body.get("custom_block_domains") or []
    assert sorted(returned) == sorted(custom_domains)
