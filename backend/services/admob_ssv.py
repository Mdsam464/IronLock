"""
AdMob Server-Side Verification (SSV) helpers.

Google sends signed callbacks to our /api/admob/ssv endpoint after a
rewarded ad completes. We MUST verify the ECDSA signature against
Google's public keys before crediting the user.

Reference: https://developers.google.com/admob/android/ssv

Callback query params:
  ad_network, ad_unit, custom_data, key_id, reward_amount, reward_item,
  signature, timestamp, transaction_id, user_id

Signature covers the query string EXCLUDING `signature` + `key_id`,
in the ORIGINAL order sent by Google.
"""
from __future__ import annotations

import base64
import hashlib
import logging
import time
from typing import Dict, Optional
from urllib.parse import urlencode

import httpx
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import load_der_public_key
from cryptography.exceptions import InvalidSignature

logger = logging.getLogger(__name__)

GOOGLE_PUBLIC_KEYS_URL = "https://www.gstatic.com/admob/reward/verifier-keys.json"

# Small in-process cache. Google recommends refreshing at least daily.
_KEYS_CACHE: Dict[str, Dict] = {}
_KEYS_CACHE_TS: float = 0.0
_KEYS_CACHE_TTL_SEC = 24 * 60 * 60  # 24h


async def _refresh_public_keys() -> Dict[str, Dict]:
    """Fetch Google's current SSV verifier keys. Returns dict keyed by
    key_id (as string) → {public_key: PEM-decoded, base64: str, key_id}."""
    global _KEYS_CACHE, _KEYS_CACHE_TS

    now = time.time()
    if _KEYS_CACHE and (now - _KEYS_CACHE_TS) < _KEYS_CACHE_TTL_SEC:
        return _KEYS_CACHE

    async with httpx.AsyncClient(timeout=10, follow_redirects=True) as client:
        resp = await client.get(GOOGLE_PUBLIC_KEYS_URL)
    resp.raise_for_status()
    data = resp.json()

    keys = {}
    for entry in data.get("keys", []):
        kid = str(entry.get("keyId"))
        base64_der = entry.get("base64")
        if not kid or not base64_der:
            continue
        try:
            der_bytes = base64.b64decode(base64_der)
            pub_key = load_der_public_key(der_bytes)
            keys[kid] = {"public_key": pub_key, "base64": base64_der}
        except Exception as e:  # noqa: BLE001
            logger.warning("Failed to parse SSV key_id=%s: %s", kid, e)
            continue

    _KEYS_CACHE = keys
    _KEYS_CACHE_TS = now
    logger.info("AdMob SSV: refreshed %d public keys", len(keys))
    return keys


def _canonical_message(query_string: str) -> Optional[bytes]:
    """Strip `signature=...&key_id=...` from the ORIGINAL query string.

    Per Google's spec, the signed message is exactly the raw query string
    with `&signature=X&key_id=Y` removed — order and encoding preserved.
    We locate the substring boundary so we don't reorder anything.
    """
    idx = query_string.find("signature=")
    if idx < 0:
        return None
    # Trim trailing `&` if present just before signature=
    if idx > 0 and query_string[idx - 1] == "&":
        idx -= 1
    return query_string[:idx].encode("utf-8")


async def verify_ssv_callback(
    query_string: str,
    params: Dict[str, str],
) -> bool:
    """Verify Google's ECDSA-P256 signature on an SSV callback.

    Args:
      query_string: raw query string as received (WITHOUT the leading `?`)
      params: parsed params dict (must contain signature + key_id)

    Returns True iff the signature verifies against a known Google key.
    """
    sig_b64 = params.get("signature")
    key_id = params.get("key_id")
    if not sig_b64 or not key_id:
        logger.warning("SSV callback missing signature or key_id")
        return False

    message = _canonical_message(query_string)
    if message is None:
        logger.warning("SSV callback missing signature separator")
        return False

    # Google returns urlsafe base64 without padding.
    try:
        sig_bytes = base64.urlsafe_b64decode(sig_b64 + "=" * (-len(sig_b64) % 4))
    except Exception as e:  # noqa: BLE001
        logger.warning("SSV signature b64 decode failed: %s", e)
        return False

    keys = await _refresh_public_keys()
    entry = keys.get(str(key_id))
    if not entry:
        logger.warning("SSV callback used unknown key_id=%s", key_id)
        return False

    pub_key: ec.EllipticCurvePublicKey = entry["public_key"]
    try:
        # AdMob signs with ECDSA over SHA-256 (P-256 curve).
        pub_key.verify(sig_bytes, message, ec.ECDSA(hashes_sha256()))
        return True
    except InvalidSignature:
        logger.warning("SSV signature verification FAILED for key_id=%s", key_id)
        return False
    except Exception as e:  # noqa: BLE001
        logger.warning("SSV verify raised: %s", e)
        return False


# Small helper so we can defer `from cryptography.hazmat.primitives import hashes`
# until module init (avoids an import loop with type-checkers).
def hashes_sha256():
    from cryptography.hazmat.primitives import hashes
    return hashes.SHA256()
