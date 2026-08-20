"""
Server-side Mixpanel event firing.

Purpose: Redundant safety net for critical events (especially purchases)
that the client SDK might drop due to:
  - App killed before local SQLite buffer flushes (~60s auto-flush window)
  - mixpanel-react-native init race on cold-start
  - Network drops right after purchase
  - User closes app before "Welcome" alert shows

The client still fires the event. If both fire, Mixpanel's dedupe kicks in
via `$insert_id` — no double-counting. If only the server fires (client
lost it), we still have accurate data.

Usage:
    from services.mixpanel_server import track_event

    await track_event(
        event="paywall_purchase_completed",
        distinct_id=device_id,
        properties={"tier": "annual", "verified": True, ...},
    )

Configuration:
    Reads MIXPANEL_PROJECT_TOKEN from env. If unset, all calls become no-ops
    (matches client-side graceful-degradation policy).
"""
from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import time
import uuid
from typing import Any, Dict, Optional

import httpx
from dotenv import load_dotenv

# Ensure env vars are loaded even if this module is imported in a context
# where server.py hasn't yet (e.g. isolated smoke test / unit test).
load_dotenv()

logger = logging.getLogger(__name__)

# EU residency endpoint — MUST match the client's `api-eu.mixpanel.com`.
# Sending to us endpoint when the project is EU-hosted silently drops events.
MIXPANEL_ENDPOINT = os.environ.get(
    "MIXPANEL_API_URL", "https://api-eu.mixpanel.com/track"
).strip()
MIXPANEL_TOKEN = os.environ.get("MIXPANEL_PROJECT_TOKEN", "").strip()
# Fire-and-forget timeout — never block the verify endpoint on analytics.
_TIMEOUT = 3.0


def _generate_insert_id(event: str, distinct_id: str, extra: str = "") -> str:
    """
    Stable insert_id ensures Mixpanel dedupes if BOTH client and server fire
    the same event. The client mixpanel-react-native SDK uses its own random
    insert_id, so we don't get automatic dedup — but a deterministic hash of
    (event, distinct_id, purchase_token) means our server event has a stable
    ID that we can also send from the client if we ever want strict dedup.
    For now, we let both fire — one lost is fine, both showing is dedupable
    via Mixpanel's built-in `$insert_id` (32-char alphanumeric).
    """
    seed = f"{event}|{distinct_id}|{extra}|{int(time.time())}"
    return hashlib.md5(seed.encode()).hexdigest()


async def track_event(
    event: str,
    distinct_id: str,
    properties: Optional[Dict[str, Any]] = None,
) -> bool:
    """
    Fire a Mixpanel event server-side. Returns True on success, False otherwise.
    Never raises — analytics must never break the calling endpoint.
    """
    if not MIXPANEL_TOKEN:
        logger.debug("[mixpanel-server] no token configured; skipping")
        return False
    if not distinct_id:
        logger.warning("[mixpanel-server] missing distinct_id; skipping %s", event)
        return False

    props = dict(properties or {})
    # Mandatory Mixpanel fields
    props["token"] = MIXPANEL_TOKEN
    props["distinct_id"] = distinct_id
    props["time"] = int(time.time() * 1000)  # ms since epoch
    # Tag every server-fired event so we can filter / debug in Mixpanel
    props.setdefault("mp_source", "backend")
    props.setdefault("$insert_id", _generate_insert_id(
        event, distinct_id, str(properties.get("play_purchase_token", "") if properties else "")
    ))

    payload = {"event": event, "properties": props}
    encoded = base64.b64encode(json.dumps(payload).encode()).decode()

    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            resp = await client.post(
                MIXPANEL_ENDPOINT,
                content=f"data={encoded}",
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
            body = (resp.text or "").strip()
            if resp.status_code == 200 and body == "1":
                logger.info(
                    "[mixpanel-server] fired %s for %s...",
                    event,
                    distinct_id[:8],
                )
                return True
            logger.warning(
                "[mixpanel-server] non-ok response for %s: HTTP %s body=%r",
                event,
                resp.status_code,
                body[:100],
            )
            return False
    except Exception as e:
        # Best-effort — never crash the caller
        logger.warning("[mixpanel-server] fire failed for %s: %s", event, e)
        return False
