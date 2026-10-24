"""Smart Trading Lock backend tests: /lock/start with broker packages+domains (Bearer auth) persisted in /lock/status."""
import uuid

import pytest
from pymongo import MongoClient
import os
from dotenv import load_dotenv
from pathlib import Path

load_dotenv(Path(__file__).resolve().parents[1] / ".env")

BROKER_PKGS = ["com.robinhood.android", "com.zerodha.kite3", "com.nextbillion.groww", "in.upstox.app"]
BROKER_DOMAINS = ["robinhood.com", "zerodha.com", "kite.zerodha.com", "groww.in", "upstox.com"]


def _register(api_client, base_url, device_id):
    r = api_client.post(f"{base_url}/api/devices/register", json={"device_id": device_id, "platform": "android"})
    assert r.status_code == 200, r.text
    tok = r.json().get("device_token")
    assert isinstance(tok, str) and tok
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    c = MongoClient(os.environ["MONGO_URL"])
    db = c[os.environ["DB_NAME"]]
    q = {"device_id": {"$regex": "^TEST_smart-trading-"}}
    for col in ("lock_sessions", "devices", "focus_stats", "whitelist"):
        db[col].delete_many(q)
    c.close()


class TestSmartTradingLock:
    # Smart trading: rest-of-day trade-limit lock with broker packages + domains
    def test_start_with_broker_packages_and_domains_persisted(self, api_client, base_url):
        did = f"TEST_smart-trading-{uuid.uuid4()}"
        h = _register(api_client, base_url, did)
        payload = {
            "device_id": did,
            "duration_seconds": 3600,
            "categories": ["trading"],
            "custom_block_packages": BROKER_PKGS,
            "custom_block_domains": BROKER_DOMAINS,
            "whitelist_packages": [],
            "confirmation": "I AGREE",
        }
        r = api_client.post(f"{base_url}/api/lock/start", json=payload, headers=h)
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "active"

        s = api_client.get(f"{base_url}/api/lock/status", params={"device_id": did}, headers=h)
        assert s.status_code == 200, s.text
        b = s.json()
        assert b["active"] is True
        assert b["categories"] == ["trading"]
        assert b["custom_block_packages"] == BROKER_PKGS
        assert b["custom_block_domains"] == BROKER_DOMAINS
        assert 3500 <= b["remaining_seconds"] <= 3600

    # Smart trading: second start while active is rejected (no override)
    def test_second_start_rejected_409(self, api_client, base_url):
        did = f"TEST_smart-trading-{uuid.uuid4()}"
        h = _register(api_client, base_url, did)
        payload = {"device_id": did, "duration_seconds": 600, "categories": ["trading"],
                   "custom_block_packages": BROKER_PKGS[:1], "custom_block_domains": BROKER_DOMAINS[:1],
                   "confirmation": "I AGREE"}
        assert api_client.post(f"{base_url}/api/lock/start", json=payload, headers=h).status_code == 200
        r2 = api_client.post(f"{base_url}/api/lock/start", json=payload, headers=h)
        assert r2.status_code == 409, r2.text

    # Smart trading: market-hours preset with empty domains (blockSites off)
    def test_start_with_empty_domains(self, api_client, base_url):
        did = f"TEST_smart-trading-{uuid.uuid4()}"
        h = _register(api_client, base_url, did)
        payload = {"device_id": did, "duration_seconds": 900, "categories": ["trading"],
                   "custom_block_packages": BROKER_PKGS, "custom_block_domains": [],
                   "confirmation": "I AGREE"}
        r = api_client.post(f"{base_url}/api/lock/start", json=payload, headers=h)
        assert r.status_code == 200, r.text
        b = api_client.get(f"{base_url}/api/lock/status", params={"device_id": did}, headers=h).json()
        assert b["custom_block_packages"] == BROKER_PKGS
        assert b["custom_block_domains"] == []

    # Smart trading: wrong bearer token for another device is rejected
    def test_foreign_token_rejected(self, api_client, base_url):
        a = f"TEST_smart-trading-{uuid.uuid4()}"
        b = f"TEST_smart-trading-{uuid.uuid4()}"
        _register(api_client, base_url, a)
        hb = _register(api_client, base_url, b)
        payload = {"device_id": a, "duration_seconds": 600, "categories": ["trading"],
                   "custom_block_packages": BROKER_PKGS, "custom_block_domains": BROKER_DOMAINS,
                   "confirmation": "I AGREE"}
        r = api_client.post(f"{base_url}/api/lock/start", json=payload, headers=hb)
        assert r.status_code in (401, 403), r.text
