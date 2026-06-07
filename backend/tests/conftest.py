import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://focus-vault-15.preview.emergentagent.com").rstrip("/")


@pytest.fixture(scope="session")
def base_url():
    return BASE_URL


@pytest.fixture(scope="session")
def api_client():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="session")
def device_id(api_client):
    did = f"TEST-{uuid.uuid4()}"
    r = api_client.post(f"{BASE_URL}/api/devices/register", json={"device_id": did, "platform": "android"})
    assert r.status_code == 200, r.text
    return did
