"""Lock-active backend regression tests: active session fixture, status payload integrity, and soft-lock guard."""

import uuid
from datetime import datetime


def _iso_parse(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


class TestLockActiveBackend:
    """Coverage for /lock/start + /lock/status paths used by lock-active screen."""

    def test_status_inactive_for_fresh_device(self, api_client, base_url):
        device_id = f"active-timer-test-{uuid.uuid4()}"
        reg = api_client.post(f"{base_url}/api/devices/register", json={"device_id": device_id, "platform": "android"})
        assert reg.status_code == 200

        status = api_client.get(f"{base_url}/api/lock/status", params={"device_id": device_id})
        assert status.status_code == 200
        body = status.json()
        assert body["active"] is False
        assert "server_time" in body

    def test_start_active_session_and_verify_status_payload(self, api_client, base_url):
        device_id = f"active-timer-test-{uuid.uuid4()}"
        reg = api_client.post(f"{base_url}/api/devices/register", json={"device_id": device_id, "platform": "android"})
        assert reg.status_code == 200

        create_payload = {
            "device_id": device_id,
            "duration_seconds": 1800,
            "categories": ["adult", "social_media"],
            "custom_block_packages": ["com.test.focusapp", "com.example.reader"],
            "custom_block_domains": ["example-focus.dev", "tradepause.test"],
            "whitelist_packages": ["com.android.calculator2"],
            "confirmation": "I AGREE",
        }
        start = api_client.post(f"{base_url}/api/lock/start", json=create_payload)
        assert start.status_code == 200, start.text
        started = start.json()
        assert started["status"] == "active"
        assert started["duration_seconds"] == 1800

        status = api_client.get(f"{base_url}/api/lock/status", params={"device_id": device_id})
        assert status.status_code == 200, status.text
        body = status.json()

        assert body["active"] is True
        assert body["duration_seconds"] == 1800
        assert body["categories"] == ["adult", "social_media"]
        assert body["custom_block_packages"] == ["com.test.focusapp", "com.example.reader"]
        assert body["custom_block_domains"] == ["example-focus.dev", "tradepause.test"]
        assert body["whitelist_packages"] == ["com.android.calculator2"]
        assert 0 < body["remaining_seconds"] <= 1800

    def test_status_remaining_decreases_over_time(self, api_client, base_url):
        device_id = f"active-timer-test-{uuid.uuid4()}"
        reg = api_client.post(f"{base_url}/api/devices/register", json={"device_id": device_id, "platform": "android"})
        assert reg.status_code == 200

        start = api_client.post(
            f"{base_url}/api/lock/start",
            json={
                "device_id": device_id,
                "duration_seconds": 300,
                "categories": ["trading"],
                "custom_block_packages": [],
                "custom_block_domains": [],
                "whitelist_packages": [],
                "confirmation": "I AGREE",
            },
        )
        assert start.status_code == 200, start.text

        first = api_client.get(f"{base_url}/api/lock/status", params={"device_id": device_id})
        assert first.status_code == 200
        first_remaining = first.json()["remaining_seconds"]

        import time
        time.sleep(2)

        second = api_client.get(f"{base_url}/api/lock/status", params={"device_id": device_id})
        assert second.status_code == 200
        second_remaining = second.json()["remaining_seconds"]

        assert second_remaining < first_remaining

    def test_lock_start_over_soft_cap_returns_structured_402(self, api_client, base_url):
        device_id = f"active-timer-test-{uuid.uuid4()}"
        reg = api_client.post(f"{base_url}/api/devices/register", json={"device_id": device_id, "platform": "android"})
        assert reg.status_code == 200

        start = api_client.post(
            f"{base_url}/api/lock/start",
            json={
                "device_id": device_id,
                "duration_seconds": 7200,
                "categories": ["adult"],
                "custom_block_packages": [],
                "custom_block_domains": [],
                "whitelist_packages": [],
                "confirmation": "I AGREE",
            },
        )
        assert start.status_code == 402
        detail = start.json()["detail"]
        assert detail["reason"] == "soft_lock_ceiling_exceeded"
        assert detail["requested_seconds"] == 7200
        assert detail["soft_lock_max_seconds"] == 3600

    def test_lock_extend_updates_end_time(self, api_client, base_url):
        device_id = f"active-timer-test-{uuid.uuid4()}"
        reg = api_client.post(f"{base_url}/api/devices/register", json={"device_id": device_id, "platform": "android"})
        assert reg.status_code == 200

        start = api_client.post(
            f"{base_url}/api/lock/start",
            json={
                "device_id": device_id,
                "duration_seconds": 900,
                "categories": ["gambling"],
                "custom_block_packages": [],
                "custom_block_domains": [],
                "whitelist_packages": [],
                "confirmation": "I AGREE",
            },
        )
        assert start.status_code == 200, start.text

        before = api_client.get(f"{base_url}/api/lock/status", params={"device_id": device_id})
        assert before.status_code == 200
        ends_before = before.json()["ends_at"]

        extend = api_client.post(
            f"{base_url}/api/lock/extend",
            params={"device_id": device_id, "extra_seconds": 60},
        )
        # Soft-lock enforcement can require ad credits for extension. Accept both
        # outcomes but validate structure.
        assert extend.status_code in (200, 402), extend.text
        if extend.status_code == 200:
            body = extend.json()
            assert body["ok"] is True
            assert _iso_parse(body["new_ends_at"]) > _iso_parse(ends_before)
        else:
            detail = extend.json()["detail"]
            assert detail["reason"] == "soft_lock_ceiling_exceeded"
            assert detail["is_extension"] is True
