"""Broker adapters + circuit-breaker engine for IronLock Smart Features
(Trader Pro tier).

This module is intentionally db-agnostic: it contains the broker HTTP
adapters and the *pure* decision logic. All persistence + FastAPI wiring
lives in server.py. The circuit breaker reads live account state from the
connected broker and decides:

  1. Whether a tilt threshold has been breached (daily loss %, or
     round-trips per rolling hour).
  2. Which currently-open orders OPEN / INCREASE a position (and must be
     cancelled to enforce a reduce-only regime) versus which CLOSE /
     REDUCE a position (left untouched so the trader can always get out).

Honest limitation: IronLock is not the order router. It cannot block an
order the instant it is placed inside the broker's own app. It enforces
reduce-only by polling and cancelling any position-opening order within a
few seconds, and by keeping the account in that regime until the cool-off
(market close) elapses.
"""
from __future__ import annotations

from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional, Tuple

import httpx

EPS = 1e-9


# ---------------------------------------------------------------------------
# Supported brokers
# ---------------------------------------------------------------------------
SUPPORTED_BROKERS = ("alpaca", "zerodha", "ibkr")

# Brokers that are fully wired for live monitoring + enforcement today.
# The others are present as connectors the user can activate with their own
# keys once we add their (interactive-login) auth flows.
LIVE_BROKERS = ("alpaca",)


class BrokerError(Exception):
    """Raised when a broker call fails (bad creds, network, API error)."""

    def __init__(self, message: str, *, status: Optional[int] = None):
        super().__init__(message)
        self.status = status


# ---------------------------------------------------------------------------
# Alpaca adapter
# ---------------------------------------------------------------------------
class AlpacaClient:
    """Thin async REST client for Alpaca's Trading API v2."""

    def __init__(self, key_id: str, secret_key: str, paper: bool = True):
        self.key_id = key_id
        self.secret_key = secret_key
        self.paper = paper
        self.base = (
            "https://paper-api.alpaca.markets/v2"
            if paper
            else "https://api.alpaca.markets/v2"
        )
        self._headers = {
            "APCA-API-KEY-ID": key_id,
            "APCA-API-SECRET-KEY": secret_key,
            "accept": "application/json",
        }

    async def _req(self, method: str, path: str, **kw) -> Any:
        url = f"{self.base}{path}"
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                r = await client.request(method, url, headers=self._headers, **kw)
        except httpx.HTTPError as e:
            raise BrokerError(f"Could not reach Alpaca: {e}") from e
        if r.status_code in (401, 403):
            raise BrokerError("Alpaca rejected these API keys.", status=401)
        if r.status_code == 429:
            raise BrokerError("Alpaca rate limit hit. Try again shortly.", status=429)
        if r.status_code >= 400:
            msg = ""
            try:
                msg = (r.json() or {}).get("message", "")
            except Exception:
                msg = r.text[:120]
            raise BrokerError(f"Alpaca error ({r.status_code}): {msg}", status=r.status_code)
        if not r.content:
            return None
        return r.json()

    async def get_account(self) -> Dict[str, Any]:
        return await self._req("GET", "/account")

    async def get_positions(self) -> List[Dict[str, Any]]:
        return await self._req("GET", "/positions") or []

    async def get_open_orders(self) -> List[Dict[str, Any]]:
        return await self._req("GET", "/orders", params={"status": "open", "limit": 500}) or []

    async def cancel_order(self, order_id: str) -> None:
        await self._req("DELETE", f"/orders/{order_id}")

    async def get_clock(self) -> Dict[str, Any]:
        return await self._req("GET", "/clock")

    async def get_fill_activities(self, after: datetime) -> List[Dict[str, Any]]:
        iso = after.astimezone(timezone.utc).isoformat()
        return await self._req(
            "GET", "/account/activities/FILL", params={"after": iso, "page_size": 100}
        ) or []


def make_client(conn: Dict[str, Any]) -> AlpacaClient:
    """Build a live broker client from a stored connection document."""
    broker = conn.get("broker")
    cred = conn.get("cred") or {}
    if broker == "alpaca":
        return AlpacaClient(cred.get("key_id", ""), cred.get("secret_key", ""), bool(conn.get("paper", True)))
    raise BrokerError(
        f"{broker} is connected but live monitoring for it isn't enabled yet. "
        "Alpaca is fully supported today."
    )


# ---------------------------------------------------------------------------
# Pure decision logic
# ---------------------------------------------------------------------------
def _f(v: Any, default: float = 0.0) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def signed_position_qty(positions: List[Dict[str, Any]]) -> Dict[str, float]:
    """Map symbol -> signed qty (long positive, short negative)."""
    out: Dict[str, float] = {}
    for p in positions:
        sym = p.get("symbol")
        if not sym:
            continue
        qty = _f(p.get("qty"))
        side = (p.get("side") or "long").lower()
        out[sym] = qty if side == "long" else -abs(qty)
    return out


def daily_pnl_pct(account: Dict[str, Any]) -> Optional[float]:
    """Today's P&L as a percentage of the previous close equity.
    Negative means a loss. Returns None if it can't be computed."""
    equity = _f(account.get("equity"))
    last_equity = _f(account.get("last_equity"))
    if last_equity <= 0:
        return None
    return (equity - last_equity) / last_equity * 100.0


def count_round_trips_last_hour(
    fills: List[Dict[str, Any]], now: Optional[datetime] = None
) -> int:
    """Approximate completed round-trips in the trailing 60 minutes.

    A round-trip = an entry fill matched with an exit fill on the same
    symbol. We dedupe partial fills by order_id, then per symbol take
    min(distinct buy orders, distinct sell orders). This is a pragmatic
    proxy, not a FIFO P&L reconstruction.
    """
    now = now or datetime.now(timezone.utc)
    cutoff = now - timedelta(hours=1)
    by_symbol: Dict[str, Dict[str, set]] = {}
    for a in fills:
        if (a.get("activity_type") or "").upper() != "FILL" and a.get("activity_type") is not None:
            # /activities/FILL only returns fills, but be defensive.
            continue
        ts = a.get("transaction_time") or a.get("date")
        when = _parse_iso(ts)
        if when is None or when < cutoff:
            continue
        sym = a.get("symbol")
        side = (a.get("side") or "").lower()
        oid = a.get("order_id") or a.get("id") or f"{sym}-{side}-{ts}"
        if not sym or side not in ("buy", "sell"):
            continue
        slot = by_symbol.setdefault(sym, {"buy": set(), "sell": set()})
        slot[side].add(oid)
    total = 0
    for slot in by_symbol.values():
        total += min(len(slot["buy"]), len(slot["sell"]))
    return total


def order_opens_position(order: Dict[str, Any], pos_by_symbol: Dict[str, float]) -> bool:
    """True when filling this order would OPEN or INCREASE a position
    (and therefore must be cancelled while the breaker is tripped).
    Orders that only reduce/close an existing position return False."""
    sym = order.get("symbol")
    side = (order.get("side") or "").lower()
    remaining = _f(order.get("qty")) - _f(order.get("filled_qty"))
    if remaining <= EPS:
        remaining = _f(order.get("qty"))
    pos = pos_by_symbol.get(sym, 0.0)

    if side == "buy":
        if pos < -EPS:
            # Short position → a buy closes it, but only up to its size.
            return remaining > abs(pos) + EPS  # excess would flip to long = opening
        return True  # flat or long → buying opens/increases a long
    if side == "sell":
        if pos > EPS:
            # Long position → a sell closes it, up to its size.
            return remaining > pos + EPS  # excess would flip to short = opening
        return True  # flat or short → selling opens/increases a short
    # Unknown side → treat conservatively as opening.
    return True


def evaluate_breach(
    config: Dict[str, Any],
    pnl_pct: Optional[float],
    round_trips: int,
) -> Optional[Tuple[str, str]]:
    """Return (reason, human_detail) if a threshold is breached, else None."""
    dd = config.get("max_daily_drawdown_pct")
    if dd is not None and pnl_pct is not None and pnl_pct <= -abs(float(dd)) + EPS:
        return ("drawdown", f"Down {pnl_pct:.2f}% today — past your -{abs(float(dd)):.2f}% limit")
    rt = config.get("max_round_trips_per_hour")
    if rt is not None and round_trips >= int(rt) and int(rt) > 0:
        return ("frequency", f"{round_trips} round-trips this hour — at your {int(rt)}/hour limit")
    return None


def _parse_iso(s: Any) -> Optional[datetime]:
    if not isinstance(s, str) or not s:
        return None
    try:
        v = s.replace("Z", "+00:00")
        dt = datetime.fromisoformat(v)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None
