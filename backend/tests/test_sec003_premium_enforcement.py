"""
SEC-003 — Server-side hard-paywall enforcement tests.

Tests both:
  - Rollout mode (IRONLOCK_ENFORCE_PREMIUM=false, current default): /lock/start
    must succeed for a non-premium device (backward compat).
  - Enforcement mode (=true): /lock/start & /lock/extend must return 402 unless
    the device has an active premium row.

We drive the flag by re-writing /app/backend/.env and hitting the LIVE public
URL via requests (backend is restarted between mode flips).
"""
import os
import time
import uuid
import subprocess
from datetime import datetime, timezone, timedelta
from pathlib import Path

import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "https://focus-vault-15.preview.emergentagent.com").rstrip("/")
ENV_PATH = Path("/app/backend/.env")
MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "ironlock_db")


def _read_env() -> str:
    return ENV_PATH.read_text()


def _write_flag(enforce: bool) -> None:
    text = _read_env()
    new_line = f"IRONLOCK_ENFORCE_PREMIUM={'true' if enforce else 'false'}"
    lines = []
    replaced = False
    for line in text.splitlines():
        if line.startswith("IRONLOCK_ENFORCE_PREMIUM="):
            lines.append(new_line)
            replaced = True
        else:
            lines.append(line)
    if not replaced:
        lines.append(new_line)
    ENV_PATH.write_text("\n".join(lines) + "\n")


def _restart_backend() -> None:
    subprocess.run(["sudo", "supervisorctl", "restart", "backend"], check=False, capture_output=True)
    # Wait for backend to come up
    for _ in range(30):
        try:
            r = requests.get(f"{BASE_URL}/api/", timeout=5)
            if r.status_code == 200:
                return
        except Exception:
            pass
        time.sleep(1)
    raise RuntimeError("backend did not restart in time")


@pytest.fixture(scope="module")
def mongo():
    c = MongoClient(MONGO_URL)
    yield c[DB_NAME]
    c.close()


@pytest.fixture(scope="module")
def original_enforce_value():
    """Ensure we restore the .env file after this module runs."""
    text = _read_env()
    orig = "false"
    for line in text.splitlines():
        if line.startswith("IRONLOCK_ENFORCE_PREMIUM="):
            orig = line.split("=", 1)[1].strip()
            break
    yield orig
    # Restore
    _write_flag(orig == "true")
    _restart_backend()


def _register_device() -> tuple[str, str]:
    did = f"TEST-sec003-{uuid.uuid4()}"
    r = requests.post(f"{BASE_URL}/api/devices/register", json={"device_id": did, "platform": "android"}, timeout=10)
    assert r.status_code == 200, r.text
    return did, r.json()["device_token"]


def _start_lock(device_id: str, token: str) -> requests.Response:
    return requests.post(
        f"{BASE_URL}/api/lock/start",
        json={
            "device_id": device_id,
            "duration_seconds": 60,
            "categories": ["social_media"],
            "custom_block_packages": [],
            "whitelist_packages": [],
            "confirmation": "I AGREE",
        },
        headers={"Authorization": f"Bearer {token}"},
        timeout=10,
    )


def _seed_premium(mongo, device_id: str, *, tier: str = "monthly", status: str = "active", days: int = 30) -> None:
    now = datetime.now(timezone.utc)
    doc = {
        "device_id": device_id,
        "tier": tier,
        "status": status,
        "verified": True,
        "updated_at": now,
        "created_at": now,
    }
    if tier != "lifetime":
        doc["current_period_end"] = now + timedelta(days=days)
    mongo.premium_users.replace_one({"device_id": device_id}, doc, upsert=True)


# --- Feature: Rollout mode (flag off) ---
class TestRolloutModeOff:
    """With IRONLOCK_ENFORCE_PREMIUM=false, /lock/start must succeed for non-premium devices."""

    def test_lock_start_succeeds_without_premium(self, original_enforce_value, mongo):
        _write_flag(False)
        _restart_backend()
        did, tok = _register_device()
        # Ensure no premium row exists
        mongo.premium_users.delete_many({"device_id": did})
        r = _start_lock(did, tok)
        assert r.status_code == 200, f"Expected 200 (rollout), got {r.status_code}: {r.text}"
        assert r.json().get("status") == "active"


# --- Feature: Enforcement mode (flag on) ---
class TestEnforcementModeOn:
    """With IRONLOCK_ENFORCE_PREMIUM=true, /lock/start requires active premium."""

    @classmethod
    def setup_class(cls):
        _write_flag(True)
        _restart_backend()

    def test_no_premium_row_returns_402(self, mongo):
        did, tok = _register_device()
        mongo.premium_users.delete_many({"device_id": did})
        r = _start_lock(did, tok)
        assert r.status_code == 402, f"Expected 402, got {r.status_code}: {r.text}"
        assert "Premium subscription required" in r.text

    def test_status_canceled_returns_402(self, mongo):
        did, tok = _register_device()
        _seed_premium(mongo, did, status="canceled")
        r = _start_lock(did, tok)
        assert r.status_code == 402, r.text
        assert "not active" in r.text.lower()

    def test_status_expired_returns_402(self, mongo):
        did, tok = _register_device()
        _seed_premium(mongo, did, status="expired")
        r = _start_lock(did, tok)
        assert r.status_code == 402

    def test_active_subscription_succeeds(self, mongo):
        did, tok = _register_device()
        _seed_premium(mongo, did, tier="monthly", status="active", days=30)
        r = _start_lock(did, tok)
        assert r.status_code == 200, r.text

    def test_lifetime_succeeds(self, mongo):
        did, tok = _register_device()
        _seed_premium(mongo, did, tier="lifetime", status="lifetime")
        r = _start_lock(did, tok)
        assert r.status_code == 200, r.text

    def test_active_but_period_end_past_returns_402(self, mongo):
        did, tok = _register_device()
        now = datetime.now(timezone.utc)
        mongo.premium_users.replace_one(
            {"device_id": did},
            {
                "device_id": did,
                "tier": "monthly",
                "status": "active",
                "current_period_end": now - timedelta(days=1),
                "verified": True,
                "updated_at": now,
            },
            upsert=True,
        )
        r = _start_lock(did, tok)
        assert r.status_code == 402, r.text
        assert "expired" in r.text.lower()

    def test_grace_status_allowed(self, mongo):
        did, tok = _register_device()
        _seed_premium(mongo, did, status="grace", days=30)
        r = _start_lock(did, tok)
        assert r.status_code == 200, r.text

    def test_lock_extend_also_enforced(self, mongo):
        # First start a lock as premium user
        did, tok = _register_device()
        _seed_premium(mongo, did, status="active", days=30)
        r = _start_lock(did, tok)
        assert r.status_code == 200, r.text

        # Downgrade to no premium and try to extend
        mongo.premium_users.delete_many({"device_id": did})
        r2 = requests.post(
            f"{BASE_URL}/api/lock/extend",
            params={"device_id": did, "extra_seconds": 30},
            headers={"Authorization": f"Bearer {tok}"},
            timeout=10,
        )
        assert r2.status_code == 402, f"Expected 402 on extend, got {r2.status_code}: {r2.text}"


# --- Feature: Startup banner logging ---
class TestStartupBanner:
    def test_banner_shows_enforce_warning_when_flag_off(self, original_enforce_value):
        _write_flag(False)
        _restart_backend()
        time.sleep(2)
        log = subprocess.run(
            ["tail", "-n", "200", "/var/log/supervisor/backend.err.log"],
            capture_output=True, text=True,
        ).stdout
        assert "IRONLOCK_ENFORCE_PREMIUM=false" in log, "Missing warning banner entry"
        assert "SEC-003" in log

    def test_banner_absent_when_flag_on(self, original_enforce_value):
        _write_flag(True)
        _restart_backend()
        time.sleep(2)
        log = subprocess.run(
            ["tail", "-n", "80", "/var/log/supervisor/backend.err.log"],
            capture_output=True, text=True,
        ).stdout
        # After the most recent restart, no fresh IRONLOCK_ENFORCE_PREMIUM=false warning line
        # (older banner entries may still be in the log tail — check last banner block)
        # Simplify: ensure the last-flush block does NOT contain the SEC-003 warning by looking at
        # tail after the most recent 'IRONLOCK SECURITY POSTURE' header (if any).
        last_marker = log.rfind("IRONLOCK SECURITY POSTURE")
        tail = log[last_marker:] if last_marker >= 0 else log
        # Either no banner at all (production-ready) or banner exists but without ENFORCE_PREMIUM warning
        assert "IRONLOCK_ENFORCE_PREMIUM=false" not in tail
