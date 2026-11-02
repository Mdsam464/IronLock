# Paywall entitlement states: GET /api/premium/status trial_available for fresh / lapsed / paid / trader_pro devices.
import os
import subprocess
import sys

import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", os.environ.get("EXPO_BACKEND_URL", "")).rstrip("/")
SEED = os.path.join(os.path.dirname(__file__), "seed_paywall_devices.py")


@pytest.fixture(scope="module", autouse=True)
def seeded():
    subprocess.run([sys.executable, SEED], check=True)
    yield
    subprocess.run([sys.executable, SEED, "--cleanup"], check=True)


def status(did):
    r = requests.get(f"{BASE_URL}/api/premium/status", params={"device_id": did}, timeout=20)
    assert r.status_code == 200, r.text
    return r.json()


# Fresh device (no row) -> trial available
def test_fresh_device_trial_available():
    d = status("TEST_pw_fresh_new")
    assert d["active"] is False and d["tier"] is None
    assert d["trial_available"] is True
    assert "_id" not in d


# Lapsed paid subscriber -> no trial, inactive
def test_lapsed_paid_trial_unavailable():
    d = status("TEST_pw_lapsed_paid")
    assert d["active"] is False
    assert d["tier"] == "monthly"
    assert d["status"] == "expired"
    assert d["trial_available"] is False
    assert d["trial_consumed"] is False


# Active paid Premium -> active, not trial, trial unavailable
def test_paid_active_premium():
    d = status("TEST_pw_paid_active")
    assert d["active"] is True and d["is_trial"] is False
    assert d["tier"] == "annual"
    assert d["trial_available"] is False


# Trader Pro (top tier)
def test_trader_pro_active():
    d = status("TEST_pw_trader_pro")
    assert d["active"] is True and d["tier"] == "trader_pro"
    assert d["trial_available"] is False


# Random never-seen device id also gets trial_available true
def test_unknown_device_trial_available():
    d = status("TEST_pw_never_seen_xyz")
    assert d["trial_available"] is True
