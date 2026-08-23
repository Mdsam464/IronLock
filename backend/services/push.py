# Firebase Cloud Messaging (FCM) push notification service.
#
# WHY THIS EXISTS
#   IronLock sends four categories of pushes:
#     1. Lock reminders  ("Your Deep Focus lock starts in 5 min")
#     2. Streak / habit  ("7-day streak — one more day to unlock the badge")
#     3. Trial / billing ("Free trial ends in 3 days")
#     4. Broadcast       (marketing, feature drops — segmented by topic)
#
#   All four go through this module. The FastAPI routes call `send_to_device`,
#   `send_to_topic`, `subscribe_to_topic`, etc. — none of them import
#   `firebase_admin` directly, which keeps the SDK bootstrap in one place.
#
# INITIALIZATION
#   `firebase_admin.initialize_app(cred)` is called exactly once at module load.
#   If credentials are missing (e.g. local dev without secrets), the SDK is
#   marked `_available = False` and every helper returns a soft failure.
#   Push failure NEVER crashes the caller — the primary business operation
#   (lock started, trial expiring, etc.) must always succeed.
#
# TOPICS WE USE
#   Convention:  <purpose>_<segment>  →  lowercase, snake_case
#     all_users            — everyone with notification permission
#     premium_users        — active subscribers only
#     free_users           — no active subscription
#     locale_in / _us      — country segments
#     category_social      — devices with a Social lock category enabled
#     category_adult       — devices with Adult content lock active
#     category_gambling    — devices with Gambling lock active
#     category_trading     — devices with Trading Apps lock active
#   Topics are subscribed/unsubscribed via /api/push/topic-subscribe.

from __future__ import annotations

import base64
import json
import logging
import os
from pathlib import Path
from typing import Any, Optional

# Load .env FIRST — services/push.py may be imported by server.py before its
# own load_dotenv() call runs (module-level import ordering). Calling it
# again is idempotent when the env vars are already set.
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

import firebase_admin
from firebase_admin import credentials, messaging

log = logging.getLogger("ironlock.push")

_available: bool = False
_project_id: Optional[str] = None


def _load_credentials() -> Optional[credentials.Certificate]:
    """Load the Firebase Admin service-account credential.

    Resolution order (highest priority first):
      1. FIREBASE_ADMIN_CREDENTIALS_B64  — base64-encoded JSON (preferred for
         production; secrets managers / K8s / Emergent deploy expect single-line
         env vars).
      2. FIREBASE_ADMIN_CREDENTIALS_JSON — raw JSON string (works but multi-line
         env vars can be finicky).
      3. FIREBASE_ADMIN_CREDENTIALS      — filesystem path (dev-only fallback,
         relative to backend/ if not absolute). Never commit this file.

    Returns a Certificate or None if not configured / malformed.
    """
    # (1) base64-encoded JSON — production secret pattern
    b64 = os.environ.get("FIREBASE_ADMIN_CREDENTIALS_B64")
    if b64:
        try:
            data = json.loads(base64.b64decode(b64).decode("utf-8"))
            return credentials.Certificate(data)
        except Exception as e:  # pragma: no cover
            log.exception("FIREBASE_ADMIN_CREDENTIALS_B64 decode failed: %s", e)
            return None

    # (2) raw JSON string in env
    raw_json = os.environ.get("FIREBASE_ADMIN_CREDENTIALS_JSON")
    if raw_json:
        try:
            data = json.loads(raw_json)
            return credentials.Certificate(data)
        except Exception as e:  # pragma: no cover
            log.exception("FIREBASE_ADMIN_CREDENTIALS_JSON parse failed: %s", e)
            return None

    # (3) filesystem path fallback (dev)
    raw_path = os.environ.get("FIREBASE_ADMIN_CREDENTIALS")
    if raw_path:
        p = Path(raw_path)
        if not p.is_absolute():
            p = Path(__file__).resolve().parent.parent / raw_path
        if p.exists():
            return credentials.Certificate(str(p))
        log.warning("FIREBASE_ADMIN_CREDENTIALS points to missing file: %s", p)

    return None


def _init_once() -> None:
    """Idempotent firebase_admin initialization. Safe to call at import."""
    global _available, _project_id
    if _available:
        return
    cred = _load_credentials()
    if cred is None:
        log.warning(
            "Firebase Admin credentials not configured "
            "(FIREBASE_ADMIN_CREDENTIALS_B64 / _JSON / path all empty) — FCM sends disabled."
        )
        return
    try:
        # firebase_admin refuses to init twice — guard on the default app.
        try:
            firebase_admin.get_app()
        except ValueError:
            firebase_admin.initialize_app(cred)
        _project_id = os.environ.get("FIREBASE_PROJECT_ID")
        _available = True
        log.info("Firebase Admin SDK initialized (project=%s)", _project_id)
    except Exception as e:  # pragma: no cover — misconfiguration is fatal only in prod
        log.exception("Firebase Admin SDK init failed: %s", e)
        _available = False


_init_once()


def is_available() -> bool:
    """True if the SDK is ready to send. False silences all sends soft-fail."""
    return _available


# --- Notification payload builder ---------------------------------------
def _build_message(
    title: str,
    body: str,
    data: Optional[dict[str, str]] = None,
    *,
    android_channel_id: str = "default",
    deeplink: Optional[str] = None,
) -> dict[str, Any]:
    """Return keyword-arg dict for messaging.Message.

    We use FCM's `notification` block so Android renders the alert in the
    system tray while the app is backgrounded/killed (no SDK code path).
    `data` values MUST be strings — FCM rejects other types.
    """
    payload_data: dict[str, str] = {}
    if data:
        payload_data.update({k: str(v) for k, v in data.items() if v is not None})
    if deeplink:
        payload_data["deeplink"] = deeplink

    return dict(
        notification=messaging.Notification(title=title, body=body),
        data=payload_data,
        android=messaging.AndroidConfig(
            priority="high",
            notification=messaging.AndroidNotification(
                channel_id=android_channel_id,
                sound="default",
                # Icon is resolved from Android res/drawable at runtime;
                # `notification_icon` in app.json / meta-data sets the default.
            ),
        ),
    )


# --- Send helpers -------------------------------------------------------
def send_to_device(
    fcm_token: str,
    title: str,
    body: str,
    data: Optional[dict[str, str]] = None,
    *,
    android_channel_id: str = "default",
    deeplink: Optional[str] = None,
) -> Optional[str]:
    """Send to a single device token.

    Returns the FCM message-id on success, None on soft-failure.
    Never raises — push failure must not break the caller.
    """
    if not _available:
        return None
    if not fcm_token:
        return None
    try:
        msg = messaging.Message(
            token=fcm_token,
            **_build_message(title, body, data, android_channel_id=android_channel_id, deeplink=deeplink),
        )
        return messaging.send(msg)
    except messaging.UnregisteredError:
        log.info("FCM token %s… unregistered — caller should delete it", fcm_token[:12])
        return None
    except Exception as e:
        log.warning("send_to_device failed for %s… : %s", fcm_token[:12], e)
        return None


def send_multicast(
    tokens: list[str],
    title: str,
    body: str,
    data: Optional[dict[str, str]] = None,
    *,
    android_channel_id: str = "default",
    deeplink: Optional[str] = None,
) -> dict[str, Any]:
    """Send the same push to <= 500 devices at once.

    Returns { success_count, failure_count, invalid_tokens } — caller can
    use `invalid_tokens` to prune the DB.
    """
    result = {"success_count": 0, "failure_count": 0, "invalid_tokens": []}
    if not _available or not tokens:
        return result
    # FCM caps multicast at 500 tokens per call.
    chunks = [tokens[i : i + 500] for i in range(0, len(tokens), 500)]
    for chunk in chunks:
        try:
            msg = messaging.MulticastMessage(
                tokens=chunk,
                **_build_message(title, body, data, android_channel_id=android_channel_id, deeplink=deeplink),
            )
            resp = messaging.send_each_for_multicast(msg)
            result["success_count"] += resp.success_count
            result["failure_count"] += resp.failure_count
            for idx, r in enumerate(resp.responses):
                if not r.success and r.exception is not None:
                    # Unregistered / invalid tokens: prune from DB upstream.
                    if isinstance(r.exception, messaging.UnregisteredError):
                        result["invalid_tokens"].append(chunk[idx])
        except Exception as e:
            log.warning("send_multicast chunk of %d failed: %s", len(chunk), e)
            result["failure_count"] += len(chunk)
    return result


def send_to_topic(
    topic: str,
    title: str,
    body: str,
    data: Optional[dict[str, str]] = None,
    *,
    android_channel_id: str = "default",
    deeplink: Optional[str] = None,
) -> Optional[str]:
    """Broadcast to every device subscribed to `topic`.

    Topics are the cheapest way to segment (no per-device token lookup).
    Naming convention: snake_case, no leading `/topics/` prefix.
    """
    if not _available:
        return None
    if not topic or not topic.replace("_", "").replace("-", "").isalnum():
        raise ValueError(f"invalid topic name: {topic!r}")
    try:
        msg = messaging.Message(
            topic=topic,
            **_build_message(title, body, data, android_channel_id=android_channel_id, deeplink=deeplink),
        )
        return messaging.send(msg)
    except Exception as e:
        log.warning("send_to_topic %s failed: %s", topic, e)
        return None


def subscribe_to_topic(tokens: list[str], topic: str) -> dict[str, int]:
    """Subscribe FCM tokens to a topic. Returns success/failure counts."""
    if not _available or not tokens:
        return {"success_count": 0, "failure_count": 0}
    try:
        resp = messaging.subscribe_to_topic(tokens, topic)
        return {"success_count": resp.success_count, "failure_count": resp.failure_count}
    except Exception as e:
        log.warning("subscribe_to_topic %s failed: %s", topic, e)
        return {"success_count": 0, "failure_count": len(tokens)}


def unsubscribe_from_topic(tokens: list[str], topic: str) -> dict[str, int]:
    """Reverse of subscribe_to_topic."""
    if not _available or not tokens:
        return {"success_count": 0, "failure_count": 0}
    try:
        resp = messaging.unsubscribe_from_topic(tokens, topic)
        return {"success_count": resp.success_count, "failure_count": resp.failure_count}
    except Exception as e:
        log.warning("unsubscribe_from_topic %s failed: %s", topic, e)
        return {"success_count": 0, "failure_count": len(tokens)}
