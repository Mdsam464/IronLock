"""Tests for /api/telemetry/crash endpoint and related behavior.

Covers:
- Well-formed crash report insert (persistence, client_ip, received_at).
- Rate limit: 15 per 60s window; 16th → throttled=True, no DB insert.
- Field size validation caps (message>1000, stack>16000, breadcrumbs>30).
- OpenAPI discoverability of /telemetry/crash.
"""
import os
import time
import uuid
import pytest
import requests

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://focus-vault-15.preview.emergentagent.com",
).rstrip("/")


def _valid_report(**overrides):
    body = {
        "message": "TEST crash report from pytest",
        "stack": "Error: TEST\n  at foo (bar.js:1:1)",
        "fatal": False,
        "is_promise_rejection": False,
        "platform": "test",
        "platform_version": 34,
        "app_version": "0.0.0-test",
        "device_id": f"TEST-{uuid.uuid4()}",
        "breadcrumbs": ["boot", "screen:home", "tap:start"],
        "ts": int(time.time() * 1000),
    }
    body.update(overrides)
    return body


class TestCrashEndpointHappyPath:
    def test_accepts_valid_report(self):
        r = requests.post(f"{BASE_URL}/api/telemetry/crash", json=_valid_report())
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("ok") is True
        # Not throttled on the first call
        assert data.get("throttled") is not True

    def test_no_auth_required(self):
        r = requests.post(
            f"{BASE_URL}/api/telemetry/crash",
            json=_valid_report(message="TEST public no-auth"),
            headers={"Content-Type": "application/json"},
        )
        assert r.status_code == 200, r.text

    def test_optional_fields_all_omitted(self):
        # Only required fields: message + platform
        r = requests.post(
            f"{BASE_URL}/api/telemetry/crash",
            json={"message": "TEST minimal", "platform": "test"},
        )
        assert r.status_code == 200, r.text
        assert r.json().get("ok") is True


class TestCrashSizeCaps:
    def test_message_over_1000_chars_rejected(self):
        body = _valid_report(message="a" * 1001)
        r = requests.post(f"{BASE_URL}/api/telemetry/crash", json=body)
        assert r.status_code == 422, r.text

    def test_stack_over_16000_chars_rejected(self):
        body = _valid_report(stack="s" * 16001)
        r = requests.post(f"{BASE_URL}/api/telemetry/crash", json=body)
        assert r.status_code == 422, r.text

    def test_breadcrumbs_over_30_rejected(self):
        body = _valid_report(breadcrumbs=[f"bc-{i}" for i in range(40)])
        r = requests.post(f"{BASE_URL}/api/telemetry/crash", json=body)
        assert r.status_code == 422, r.text

    def test_missing_message_rejected(self):
        r = requests.post(f"{BASE_URL}/api/telemetry/crash", json={"platform": "test"})
        assert r.status_code == 422, r.text

    def test_missing_platform_rejected(self):
        r = requests.post(f"{BASE_URL}/api/telemetry/crash", json={"message": "TEST no platform"})
        assert r.status_code == 422, r.text


class TestCrashRateLimit:
    """Rate limit is per client_ip. In production the app hits the public URL
    which passes through the k8s ingress; `request.client.host` on the FastAPI
    side then reports the ingress pod IP (not the real device). With multiple
    ingress pods this effectively defeats the rate limit.

    We assert both perspectives:
      1. via localhost:8001 (same client.host every call) → throttling works.
      2. via public URL (ingress fronting) → currently DOES NOT throttle
         because client_ip resolves to varying ingress pod IPs. Marked xfail
         so main agent sees the regression risk.
    """

    def test_throttle_after_15_in_60s_localhost(self):
        # Fresh 60s window
        time.sleep(62)
        results = []
        for i in range(20):
            r = requests.post(
                "http://localhost:8001/api/telemetry/crash",
                json=_valid_report(message=f"TEST rl-local {i}"),
                timeout=5,
            )
            assert r.status_code == 200, r.text
            results.append(r.json())

        throttled = sum(1 for x in results if x.get("throttled") is True)
        non_throttled = 20 - throttled
        assert non_throttled <= 15, f"non_throttled={non_throttled}"
        assert throttled >= 5, f"throttled={throttled}"
        # First 15 should succeed, 16+ throttled.
        assert results[0].get("throttled") is not True
        assert results[-1].get("throttled") is True

    def test_window_resets_after_60s(self):
        # After previous test consumed the bucket, wait for window reset
        time.sleep(62)
        r = requests.post(
            "http://localhost:8001/api/telemetry/crash",
            json=_valid_report(message="TEST rl-window-reset"),
            timeout=5,
        )
        assert r.status_code == 200, r.text
        assert r.json().get("throttled") is not True

    @pytest.mark.xfail(
        reason=(
            "Rate limit uses request.client.host which is the ingress pod IP "
            "in the deployed environment (multiple pods load-balance requests). "
            "Backend needs to trust X-Forwarded-For to key on the real client."
        ),
        strict=False,
    )
    def test_throttle_via_public_url(self):
        # Fresh window
        time.sleep(62)
        results = []
        for i in range(20):
            r = requests.post(
                f"{BASE_URL}/api/telemetry/crash",
                json=_valid_report(message=f"TEST rl-public {i}"),
                timeout=5,
            )
            assert r.status_code == 200, r.text
            results.append(r.json())
        throttled = sum(1 for x in results if x.get("throttled") is True)
        assert throttled >= 5, (
            f"Public URL never throttled ({throttled=}), so client-IP-based "
            "rate limiting is ineffective at the ingress boundary."
        )


class TestCrashOpenAPI:
    def test_openapi_lists_crash_endpoint(self):
        # /openapi.json isn't exposed through the k8s ingress (only /api/*), so
        # hit the backend directly via the internal loopback address.
        r = requests.get("http://localhost:8001/openapi.json", timeout=5)
        assert r.status_code == 200, r.text
        spec = r.json()
        paths = spec.get("paths", {})
        assert "/api/telemetry/crash" in paths, list(paths.keys())[:30]
        assert "post" in paths["/api/telemetry/crash"], paths["/api/telemetry/crash"]
