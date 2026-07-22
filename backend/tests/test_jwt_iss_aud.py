"""P3: JWT iss/aud + required-claims verification.

The backend now enforces:
  - HS256
  - required claims {exp, iat, iss, aud, sub}
  - iss == "ironlock"
  - aud == "ironlock-app"

on every device + user token decode. This module verifies that:
  (a) a device token minted by /devices/register decodes successfully;
  (b) tokens with wrong aud → 401;
  (c) tokens with wrong iss → 401;
  (d) tokens missing aud/iss claims → 401;
  (e) unsigned / bogus tokens → 401.
"""
import os
import time
import uuid
from datetime import datetime, timezone, timedelta
from pathlib import Path

import jwt as _jwt
import requests
from dotenv import load_dotenv

load_dotenv(Path("/app/backend/.env"))

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://focus-vault-15.preview.emergentagent.com",
).rstrip("/")
SECRET = os.environ["IRONLOCK_JWT_SECRET"]

ISS_GOOD = "ironlock"
AUD_GOOD = "ironlock-app"


def _mint(claims: dict) -> str:
    return _jwt.encode(claims, SECRET, algorithm="HS256")


def _base_claims(device_id: str) -> dict:
    now = int(time.time())
    return {
        "sub": device_id,
        "typ": "device",
        "iat": now,
        "exp": now + 3600,
        "iss": ISS_GOOD,
        "aud": AUD_GOOD,
    }


def _register(did: str) -> dict:
    r = requests.post(f"{BASE_URL}/api/devices/register",
                      json={"device_id": did, "platform": "android"})
    assert r.status_code == 200, r.text
    return r.json()


class TestValidTokenWorks:
    def test_register_issued_token_accepted(self):
        did = f"TEST-{uuid.uuid4()}"
        j = _register(did)
        r = requests.get(
            f"{BASE_URL}/api/lock/status",
            params={"device_id": did},
            headers={"Authorization": f"Bearer {j['device_token']}"},
        )
        assert r.status_code == 200, r.text

    def test_manually_minted_correct_claims_accepted(self):
        did = f"TEST-{uuid.uuid4()}"
        _register(did)
        tok = _mint(_base_claims(did))
        r = requests.get(
            f"{BASE_URL}/api/lock/status",
            params={"device_id": did},
            headers={"Authorization": f"Bearer {tok}"},
        )
        assert r.status_code == 200, r.text


class TestWrongClaimsRejected:
    def test_wrong_audience_401(self):
        did = f"TEST-{uuid.uuid4()}"
        _register(did)
        claims = _base_claims(did)
        claims["aud"] = "attacker"
        tok = _mint(claims)
        r = requests.get(
            f"{BASE_URL}/api/lock/status",
            params={"device_id": did},
            headers={"Authorization": f"Bearer {tok}"},
        )
        assert r.status_code == 401, r.text
        assert "Invalid session token" in r.text or "invalid" in r.text.lower()

    def test_wrong_issuer_401(self):
        did = f"TEST-{uuid.uuid4()}"
        _register(did)
        claims = _base_claims(did)
        claims["iss"] = "malicious"
        tok = _mint(claims)
        r = requests.get(
            f"{BASE_URL}/api/lock/status",
            params={"device_id": did},
            headers={"Authorization": f"Bearer {tok}"},
        )
        assert r.status_code == 401, r.text

    def test_missing_aud_and_iss_401(self):
        did = f"TEST-{uuid.uuid4()}"
        _register(did)
        claims = _base_claims(did)
        claims.pop("aud", None)
        claims.pop("iss", None)
        tok = _mint(claims)
        r = requests.get(
            f"{BASE_URL}/api/lock/status",
            params={"device_id": did},
            headers={"Authorization": f"Bearer {tok}"},
        )
        assert r.status_code == 401, r.text

    def test_missing_only_aud_401(self):
        did = f"TEST-{uuid.uuid4()}"
        _register(did)
        claims = _base_claims(did)
        claims.pop("aud", None)
        tok = _mint(claims)
        r = requests.get(
            f"{BASE_URL}/api/lock/status",
            params={"device_id": did},
            headers={"Authorization": f"Bearer {tok}"},
        )
        assert r.status_code == 401

    def test_missing_only_iss_401(self):
        did = f"TEST-{uuid.uuid4()}"
        _register(did)
        claims = _base_claims(did)
        claims.pop("iss", None)
        tok = _mint(claims)
        r = requests.get(
            f"{BASE_URL}/api/lock/status",
            params={"device_id": did},
            headers={"Authorization": f"Bearer {tok}"},
        )
        assert r.status_code == 401

    def test_expired_token_401(self):
        did = f"TEST-{uuid.uuid4()}"
        _register(did)
        claims = _base_claims(did)
        claims["exp"] = int(time.time()) - 60
        claims["iat"] = int(time.time()) - 3600
        tok = _mint(claims)
        r = requests.get(
            f"{BASE_URL}/api/lock/status",
            params={"device_id": did},
            headers={"Authorization": f"Bearer {tok}"},
        )
        assert r.status_code == 401

    def test_bogus_token_401(self):
        did = f"TEST-{uuid.uuid4()}"
        _register(did)
        r = requests.get(
            f"{BASE_URL}/api/lock/status",
            params={"device_id": did},
            headers={"Authorization": "Bearer not.a.real.jwt"},
        )
        assert r.status_code == 401
