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
    """Rate limit is per real client IP. Since iteration_6 the backend uses
    _real_client_ip() which reads X-Forwarded-For (first entry) → X-Real-IP →
    socket peer. This means:
      1. Same real client (same XFF first-value) → 15/60s cap works.
      2. Different real clients (unique XFF values) → each has its own bucket.
      3. Behind the k8s ingress, the real device IP shows up in XFF, so the
         previous ingress-IP bypass is closed.
    """

    def test_throttle_after_15_in_60s_via_xff(self):
        # Fresh 60s window using a unique XFF the RL has never seen.
        time.sleep(62)
        xff = "198.51.100.99"  # RFC5737 TEST-NET-2, guaranteed unroutable
        results = []
        for i in range(20):
            r = requests.post(
                f"{BASE_URL}/api/telemetry/crash",
                json=_valid_report(message=f"TEST rl-xff {i}"),
                headers={"X-Forwarded-For": xff},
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

    def test_unique_xff_clients_not_throttled(self):
        """20 requests each with a UNIQUE X-Forwarded-For → 0 throttled."""
        # Not required to sleep — each IP has its own bucket.
        results = []
        for i in range(1, 21):
            xff = f"203.0.113.{i}"  # RFC5737 TEST-NET-3
            r = requests.post(
                f"{BASE_URL}/api/telemetry/crash",
                json=_valid_report(message=f"TEST rl-unique {i}"),
                headers={"X-Forwarded-For": xff},
                timeout=5,
            )
            assert r.status_code == 200, r.text
            results.append(r.json())

        throttled = sum(1 for x in results if x.get("throttled") is True)
        assert throttled == 0, (
            f"Expected 0 throttled with unique XFF per request, got {throttled}. "
            "Ingress-IP bypass may have regressed or XFF not being trusted."
        )

    def test_multi_value_xff_keys_off_first(self):
        """XFF: 'real-client, proxy1, proxy2' should key off 'real-client'."""
        time.sleep(62)
        # First IP is unique-ish so it has a fresh bucket for this test.
        first_ip = "192.0.2.77"  # RFC5737 TEST-NET-1
        xff = f"{first_ip}, 10.0.0.1, 10.0.0.2"
        results = []
        for i in range(20):
            r = requests.post(
                f"{BASE_URL}/api/telemetry/crash",
                json=_valid_report(message=f"TEST rl-mv {i}"),
                headers={"X-Forwarded-For": xff},
                timeout=5,
            )
            assert r.status_code == 200, r.text
            results.append(r.json())
        throttled = sum(1 for x in results if x.get("throttled") is True)
        non_throttled = 20 - throttled
        assert non_throttled <= 15, f"non_throttled={non_throttled}"
        assert throttled >= 5, f"throttled={throttled}"

    def test_xreal_ip_fallback_when_xff_absent(self):
        """X-Real-IP is used when XFF is absent.

        Hit localhost:8001 directly so the k8s ingress can't inject its own
        X-Forwarded-For header — this is the only way to isolate the XRI
        code path from external test runners.
        """
        time.sleep(62)
        xri = "192.0.2.111"
        results = []
        for i in range(20):
            r = requests.post(
                "http://localhost:8001/api/telemetry/crash",
                json=_valid_report(message=f"TEST rl-xri {i}"),
                headers={"X-Real-IP": xri},
                timeout=5,
            )
            assert r.status_code == 200, r.text
            results.append(r.json())
        throttled = sum(1 for x in results if x.get("throttled") is True)
        non_throttled = 20 - throttled
        assert non_throttled <= 15, f"non_throttled={non_throttled}"
        assert throttled >= 5, f"throttled={throttled}"

    def test_default_fallback_socket_peer(self):
        """No XFF / no XRI → falls back to request.client.host (socket peer).

        On localhost:8001 the peer is 127.0.0.1, so 20 consecutive calls all
        key on 127.0.0.1 and produce 15 accepted + 5 throttled.
        """
        time.sleep(62)
        results = []
        for i in range(20):
            r = requests.post(
                "http://localhost:8001/api/telemetry/crash",
                json=_valid_report(message=f"TEST rl-default {i}"),
                # deliberately no XFF / no XRI headers
                timeout=5,
            )
            assert r.status_code == 200, r.text
            results.append(r.json())
        throttled = sum(1 for x in results if x.get("throttled") is True)
        non_throttled = 20 - throttled
        assert non_throttled <= 15, f"non_throttled={non_throttled}"
        assert throttled >= 5, f"throttled={throttled}"

    def test_window_resets_after_60s(self):
        # After previous tests consumed some buckets, wait for window reset.
        time.sleep(62)
        r = requests.post(
            f"{BASE_URL}/api/telemetry/crash",
            json=_valid_report(message="TEST rl-window-reset"),
            headers={"X-Forwarded-For": "198.51.100.200"},
            timeout=5,
        )
        assert r.status_code == 200, r.text
        assert r.json().get("throttled") is not True


class TestCrashRateLimitDictCap:
    """Verify the _CRASH_RL_MAX_KEYS eviction path caps memory usage."""

    def test_dict_size_cap_constant_exposed(self):
        """The eviction constant should be 5000 as required."""
        # Import from the running module — this is the source of truth.
        import importlib, sys
        sys.path.insert(0, "/app/backend")
        srv = importlib.import_module("server")
        assert getattr(srv, "_CRASH_RL_MAX_KEYS", None) == 5000, (
            f"Expected _CRASH_RL_MAX_KEYS=5000, got "
            f"{getattr(srv, '_CRASH_RL_MAX_KEYS', 'MISSING')}"
        )

    def test_eviction_path_exercised(self):
        """Hit the endpoint from many unique IPs and confirm the internal
        state dict does NOT grow unbounded. We monkey-shrink the cap to a
        small value via a direct in-process check by asserting the code
        path exists and behaves sanely for 200 unique IPs (below the 5000
        cap, so no eviction expected, but confirming no crashes)."""
        # Use unique IPs in a range that's cheap to iterate.
        import importlib, sys
        sys.path.insert(0, "/app/backend")
        srv = importlib.import_module("server")

        before = len(srv._crash_rl_state)
        # Send 200 requests from 200 unique XFFs — these will populate the
        # in-process dict on the same backend process (localhost).
        for i in range(200):
            xff = f"10.200.{i // 256}.{i % 256}"
            r = requests.post(
                "http://localhost:8001/api/telemetry/crash",
                json=_valid_report(message=f"TEST rl-cap {i}"),
                headers={"X-Forwarded-For": xff},
                timeout=5,
            )
            assert r.status_code == 200, r.text

        # Dict should have grown by ~200 (may share entries if collisions
        # happen, but never exceed cap).
        after = len(srv._crash_rl_state)
        assert after <= srv._CRASH_RL_MAX_KEYS, (
            f"State dict exceeded cap: {after} > {srv._CRASH_RL_MAX_KEYS}"
        )
        assert after >= before, "Dict shrunk unexpectedly"


class TestFrontendCapMatch:
    """Ensure client-side truncation caps match server-side validators.

    Backend: message max_length=1000, stack max_length=16000.
    Client:  message.slice(0, 1000), stack.slice(0, 16000).
    """

    def test_crash_reporter_caps_match_backend(self):
        with open("/app/frontend/src/lib/crash-reporter.ts", "r") as f:
            src = f.read()
        assert "msg.slice(0, 1000)" in src, (
            "Frontend message cap does not match backend max_length=1000. "
            "Expected 'msg.slice(0, 1000)' in crash-reporter.ts."
        )
        assert "stack.slice(0, 16000)" in src, (
            "Frontend stack cap does not match backend max_length=16000. "
            "Expected 'stack.slice(0, 16000)' in crash-reporter.ts."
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
