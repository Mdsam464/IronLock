"""Broker adapters + circuit-breaker engine for IronLock Smart Features
(Trader Pro tier).

This module is db-agnostic: it holds the broker HTTP adapters and the *pure*
decision logic. Persistence + FastAPI wiring live in server.py.

Each broker client exposes a uniform interface so the engine stays broker
agnostic:
    get_account()         -> {equity, last_equity, cash, currency, status}
    get_positions()       -> [{symbol, qty(+ve), side('long'|'short')}]
    get_open_orders()     -> [{id, symbol, side('buy'|'sell'), qty, filled_qty, ...}]
    cancel(order)         -> cancels the given normalized order
    get_clock()           -> {is_open, next_close(iso), timestamp(iso)}
    get_fill_activities(after) -> [{activity_type:'FILL', symbol, side, order_id, transaction_time}]

Reduce-only enforcement cancels any open order that OPENS/INCREASES a
position; orders that CLOSE/REDUCE a position are left untouched so the trader
can always exit.
"""
from __future__ import annotations

import hashlib
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional, Tuple

import httpx

EPS = 1e-9

SUPPORTED_BROKERS = ("alpaca", "zerodha", "ibkr")
# Brokers wired for live monitoring + enforcement. IBKR needs a persistent
# local gateway session, so it remains a coming-soon connector.
LIVE_BROKERS = ("alpaca", "zerodha")

IST = timezone(timedelta(hours=5, minutes=30))


class BrokerError(Exception):
    def __init__(self, message: str, *, status: Optional[int] = None):
        super().__init__(message)
        self.status = status


# ---------------------------------------------------------------------------
# Alpaca adapter
# ---------------------------------------------------------------------------
class AlpacaClient:
    def __init__(self, key_id: str, secret_key: str, paper: bool = True):
        self.base = (
            "https://paper-api.alpaca.markets/v2" if paper else "https://api.alpaca.markets/v2"
        )
        self._headers = {
            "APCA-API-KEY-ID": key_id,
            "APCA-API-SECRET-KEY": secret_key,
            "accept": "application/json",
        }

    async def _req(self, method: str, path: str, **kw) -> Any:
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                r = await client.request(method, f"{self.base}{path}", headers=self._headers, **kw)
        except httpx.HTTPError as e:
            raise BrokerError(f"Could not reach Alpaca: {e}") from e
        if r.status_code in (401, 403):
            raise BrokerError("Alpaca rejected these API keys.", status=401)
        if r.status_code == 429:
            raise BrokerError("Alpaca rate limit hit. Try again shortly.", status=429)
        if r.status_code >= 400:
            try:
                msg = (r.json() or {}).get("message", "")
            except Exception:
                msg = r.text[:120]
            raise BrokerError(f"Alpaca error ({r.status_code}): {msg}", status=r.status_code)
        return r.json() if r.content else None

    async def get_account(self) -> Dict[str, Any]:
        a = await self._req("GET", "/account")
        return {
            "equity": _f(a.get("equity")),
            "last_equity": _f(a.get("last_equity")),
            "cash": _f(a.get("cash")),
            "currency": a.get("currency", "USD"),
            "status": a.get("status"),
            "account_number": a.get("account_number"),
        }

    async def get_positions(self) -> List[Dict[str, Any]]:
        raw = await self._req("GET", "/positions") or []
        out = []
        for p in raw:
            qty = _f(p.get("qty"))
            if qty == 0:
                continue
            out.append({"symbol": p.get("symbol"), "qty": abs(qty), "side": (p.get("side") or "long").lower()})
        return out

    async def get_open_orders(self) -> List[Dict[str, Any]]:
        raw = await self._req("GET", "/orders", params={"status": "open", "limit": 500}) or []
        return [
            {
                "id": o.get("id"),
                "symbol": o.get("symbol"),
                "side": (o.get("side") or "").lower(),
                "qty": _f(o.get("qty")),
                "filled_qty": _f(o.get("filled_qty")),
            }
            for o in raw
        ]

    async def cancel(self, order: Dict[str, Any]) -> None:
        await self._req("DELETE", f"/orders/{order.get('id')}")

    async def get_clock(self) -> Dict[str, Any]:
        c = await self._req("GET", "/clock")
        return {"is_open": bool(c.get("is_open")), "next_close": c.get("next_close"), "timestamp": c.get("timestamp")}

    async def get_fill_activities(self, after: datetime) -> List[Dict[str, Any]]:
        iso = after.astimezone(timezone.utc).isoformat()
        raw = await self._req("GET", "/account/activities/FILL", params={"after": iso, "page_size": 100}) or []
        return [
            {
                "activity_type": "FILL",
                "symbol": a.get("symbol"),
                "side": (a.get("side") or "").lower(),
                "order_id": a.get("order_id") or a.get("id"),
                "transaction_time": a.get("transaction_time"),
            }
            for a in raw
        ]


# ---------------------------------------------------------------------------
# Zerodha Kite Connect adapter
# ---------------------------------------------------------------------------
_KITE_OPEN_STATUSES = {
    "OPEN", "TRIGGER PENDING", "OPEN PENDING", "VALIDATION PENDING",
    "PUT ORDER REQ RECEIVED", "MODIFY PENDING", "AMO REQ RECEIVED",
}


def nse_clock(now_utc: datetime) -> Dict[str, Any]:
    """Approximate NSE/BSE regular-session clock (09:15–15:30 IST, Mon–Fri).
    Ignores exchange holidays (acceptable for the cool-off deadline)."""
    ist = now_utc.astimezone(IST)
    open_t = ist.replace(hour=9, minute=15, second=0, microsecond=0)
    close_t = ist.replace(hour=15, minute=30, second=0, microsecond=0)
    weekday = ist.weekday() < 5
    is_open = weekday and open_t <= ist <= close_t
    if weekday and ist <= close_t:
        nc = close_t
    else:
        d = ist
        for _ in range(7):
            d = d + timedelta(days=1)
            if d.weekday() < 5:
                nc = d.replace(hour=15, minute=30, second=0, microsecond=0)
                break
    return {"is_open": is_open, "next_close": nc.astimezone(timezone.utc).isoformat(), "timestamp": ist.isoformat()}


class KiteClient:
    BASE = "https://api.kite.trade"

    def __init__(self, api_key: str, access_token: str):
        self.api_key = api_key
        self._headers = {
            "X-Kite-Version": "3",
            "Authorization": f"token {api_key}:{access_token}",
        }

    async def _req(self, method: str, path: str, **kw) -> Any:
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                r = await client.request(method, f"{self.BASE}{path}", headers=self._headers, **kw)
        except httpx.HTTPError as e:
            raise BrokerError(f"Could not reach Zerodha: {e}") from e
        try:
            body = r.json()
        except Exception:
            body = {}
        if r.status_code in (401, 403) or (body.get("error_type") == "TokenException"):
            raise BrokerError("Zerodha session expired — log in again.", status=403)
        if r.status_code >= 400 or body.get("status") == "error":
            raise BrokerError(f"Zerodha error: {body.get('message') or r.status_code}", status=r.status_code)
        return body.get("data")

    async def get_account(self) -> Dict[str, Any]:
        m = await self._req("GET", "/user/margins") or {}
        opening = 0.0
        day_pnl = 0.0
        cash = 0.0
        for seg in ("equity", "commodity"):
            s = m.get(seg) or {}
            avail = s.get("available") or {}
            util = s.get("utilised") or {}
            opening += _f(avail.get("opening_balance"))
            cash += _f(avail.get("live_balance"))
            day_pnl += _f(util.get("m2m_realised")) + _f(util.get("m2m_unrealised"))
        return {
            "equity": opening + day_pnl,
            "last_equity": opening,
            "cash": cash,
            "currency": "INR",
            "status": "active",
        }

    async def get_positions(self) -> List[Dict[str, Any]]:
        d = await self._req("GET", "/portfolio/positions") or {}
        out = []
        for p in (d.get("net") or []):
            q = _f(p.get("quantity"))
            if q == 0:
                continue
            out.append({"symbol": p.get("tradingsymbol"), "qty": abs(q), "side": "long" if q > 0 else "short"})
        return out

    async def _all_orders(self) -> List[Dict[str, Any]]:
        return await self._req("GET", "/orders") or []

    async def get_open_orders(self) -> List[Dict[str, Any]]:
        out = []
        for o in await self._all_orders():
            if (o.get("status") or "").upper() in _KITE_OPEN_STATUSES:
                out.append({
                    "id": o.get("order_id"),
                    "symbol": o.get("tradingsymbol"),
                    "side": (o.get("transaction_type") or "").lower(),
                    "qty": _f(o.get("quantity")),
                    "filled_qty": _f(o.get("filled_quantity")),
                    "_variety": o.get("variety") or "regular",
                })
        return out

    async def cancel(self, order: Dict[str, Any]) -> None:
        variety = order.get("_variety") or "regular"
        await self._req("DELETE", f"/orders/{variety}/{order.get('id')}")

    async def get_clock(self) -> Dict[str, Any]:
        return nse_clock(datetime.now(timezone.utc))

    async def get_fill_activities(self, after: datetime) -> List[Dict[str, Any]]:
        out = []
        for o in await self._all_orders():
            if (o.get("status") or "").upper() != "COMPLETE":
                continue
            ts = o.get("order_timestamp") or o.get("exchange_timestamp")
            if isinstance(ts, str) and ts and "+" not in ts:
                ts = ts.replace(" ", "T") + "+05:30"
            out.append({
                "activity_type": "FILL",
                "symbol": o.get("tradingsymbol"),
                "side": (o.get("transaction_type") or "").lower(),
                "order_id": o.get("order_id"),
                "transaction_time": ts,
            })
        return out

    @staticmethod
    async def exchange_token(api_key: str, api_secret: str, request_token: str) -> Dict[str, Any]:
        checksum = hashlib.sha256((api_key + request_token + api_secret).encode()).hexdigest()
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                r = await client.post(
                    f"{KiteClient.BASE}/session/token",
                    headers={"X-Kite-Version": "3"},
                    data={"api_key": api_key, "request_token": request_token, "checksum": checksum},
                )
        except httpx.HTTPError as e:
            raise BrokerError(f"Could not reach Zerodha: {e}") from e
        try:
            body = r.json()
        except Exception:
            body = {}
        if r.status_code >= 400 or body.get("status") != "success":
            raise BrokerError(f"Zerodha login failed: {body.get('message') or r.status_code}", status=r.status_code)
        return body.get("data") or {}


def make_client(conn: Dict[str, Any], *, kite_api_key: Optional[str] = None):
    broker = conn.get("broker")
    cred = conn.get("cred") or {}
    if broker == "alpaca":
        return AlpacaClient(cred.get("key_id", ""), cred.get("secret_key", ""), bool(conn.get("paper", True)))
    if broker == "zerodha":
        if not kite_api_key:
            raise BrokerError("Zerodha app key is not configured on the server.")
        return KiteClient(kite_api_key, cred.get("access_token", ""))
    raise BrokerError(f"{broker} live monitoring isn't enabled yet.")


# ---------------------------------------------------------------------------
# Pure decision logic
# ---------------------------------------------------------------------------
def _f(v: Any, default: float = 0.0) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def signed_position_qty(positions: List[Dict[str, Any]]) -> Dict[str, float]:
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
    equity = _f(account.get("equity"))
    last_equity = _f(account.get("last_equity"))
    if last_equity <= 0:
        return None
    return (equity - last_equity) / last_equity * 100.0


def count_round_trips_last_hour(fills: List[Dict[str, Any]], now: Optional[datetime] = None) -> int:
    now = now or datetime.now(timezone.utc)
    cutoff = now - timedelta(hours=1)
    by_symbol: Dict[str, Dict[str, set]] = {}
    for a in fills:
        at = a.get("activity_type")
        if at is not None and str(at).upper() != "FILL":
            continue
        when = _parse_iso(a.get("transaction_time") or a.get("date"))
        if when is None or when < cutoff:
            continue
        sym = a.get("symbol")
        side = (a.get("side") or "").lower()
        oid = a.get("order_id") or a.get("id") or f"{sym}-{side}-{a.get('transaction_time')}"
        if not sym or side not in ("buy", "sell"):
            continue
        slot = by_symbol.setdefault(sym, {"buy": set(), "sell": set()})
        slot[side].add(oid)
    return sum(min(len(s["buy"]), len(s["sell"])) for s in by_symbol.values())


def order_opens_position(order: Dict[str, Any], pos_by_symbol: Dict[str, float]) -> bool:
    """True when filling this order would OPEN or INCREASE a position (must be
    cancelled while tripped). Orders that only reduce/close a position -> False."""
    sym = order.get("symbol")
    side = (order.get("side") or "").lower()
    remaining = _f(order.get("qty")) - _f(order.get("filled_qty"))
    if remaining <= EPS:
        remaining = _f(order.get("qty"))
    pos = pos_by_symbol.get(sym, 0.0)
    if side == "buy":
        if pos < -EPS:
            return remaining > abs(pos) + EPS  # excess flips long = opening
        return True
    if side == "sell":
        if pos > EPS:
            return remaining > pos + EPS       # excess flips short = opening
        return True
    return True


def evaluate_breach(config: Dict[str, Any], pnl_pct: Optional[float], round_trips: int) -> Optional[Tuple[str, str]]:
    dd = config.get("max_daily_drawdown_pct")
    if dd is not None and pnl_pct is not None and pnl_pct <= -abs(float(dd)) + EPS:
        return ("drawdown", f"Down {pnl_pct:.2f}% today — past your -{abs(float(dd)):.2f}% limit")
    rt = config.get("max_round_trips_per_hour")
    if rt is not None and int(rt) > 0 and round_trips >= int(rt):
        return ("frequency", f"{round_trips} round-trips this hour — at your {int(rt)}/hour limit")
    return None


def _parse_iso(s: Any) -> Optional[datetime]:
    if not isinstance(s, str) or not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None
