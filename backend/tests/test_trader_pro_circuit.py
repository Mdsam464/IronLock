# Trader Pro Smart Features: gating, circuit config CRUD, broker connect/sync error paths, pricing regression
import os
import uuid
import pytest
import requests
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[2] / "frontend" / ".env")
BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
API = f"{BASE_URL}/api"
PRO_DEVICE = "qa-pro-1792987310"


def _register(did):
    r = requests.post(f"{API}/devices/register", json={"device_id": did, "platform": "android"}, timeout=20)
    assert r.status_code == 200, r.text
    return r.json()["device_token"]


@pytest.fixture(scope="module")
def free_dev():
    did = f"TEST-free-{uuid.uuid4()}"
    tok = _register(did)
    return did, {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def pro_dev():
    tok = _register(PRO_DEVICE)
    h = {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}
    # snapshot original config to restore
    orig = requests.get(f"{API}/smart/circuit/config", params={"device_id": PRO_DEVICE}, headers=h, timeout=20)
    yield PRO_DEVICE, h
    if orig.status_code == 200:
        c = orig.json()["config"]
        requests.put(f"{API}/smart/circuit/config", headers=h, timeout=20, json={
            "device_id": PRO_DEVICE, "enabled": c.get("enabled", False),
            "max_daily_drawdown_pct": c.get("max_daily_drawdown_pct") or 0,
            "max_round_trips_per_hour": c.get("max_round_trips_per_hour") or 0,
        })


def _body(did, **kw):
    b = {"device_id": did, "broker": "", "key_id": "", "secret_key": "", "paper": True}
    b.update(kw)
    return b


# ---- Gating ----
class TestGating:
    @pytest.mark.parametrize("method,path,kind", [
        ("GET", "/smart/broker/status", "q"),
        ("GET", "/smart/circuit/config", "q"),
        ("PUT", "/smart/circuit/config", "cfg"),
        ("POST", "/smart/broker/connect", "b"),
        ("POST", "/smart/broker/disconnect", "b"),
        ("POST", "/smart/circuit/sync", "b"),
        ("POST", "/smart/circuit/panic", "b"),
    ])
    def test_non_pro_403(self, free_dev, method, path, kind):
        did, h = free_dev
        if kind == "q":
            r = requests.request(method, f"{API}{path}", params={"device_id": did}, headers=h, timeout=20)
        elif kind == "cfg":
            r = requests.request(method, f"{API}{path}", json={"device_id": did, "enabled": True}, headers=h, timeout=20)
        else:
            r = requests.request(method, f"{API}{path}", json=_body(did, broker="alpaca", key_id="x", secret_key="y"), headers=h, timeout=20)
        assert r.status_code == 403, r.text
        assert r.json()["detail"]["reason"] == "trader_pro_required"

    def test_pro_endpoint_without_token_rejected(self):
        r = requests.get(f"{API}/smart/circuit/config", params={"device_id": PRO_DEVICE}, timeout=20)
        assert r.status_code in (401, 403), r.text

    def test_pro_device_with_other_token_rejected(self, free_dev):
        _, h = free_dev
        r = requests.get(f"{API}/smart/circuit/config", params={"device_id": PRO_DEVICE}, headers=h, timeout=20)
        assert r.status_code in (401, 403), r.text


# ---- Config CRUD ----
class TestCircuitConfig:
    def test_get_config(self, pro_dev):
        did, h = pro_dev
        r = requests.get(f"{API}/smart/circuit/config", params={"device_id": did}, headers=h, timeout=20)
        assert r.status_code == 200, r.text
        c = r.json()["config"]
        assert c["device_id"] == did
        for k in ("enabled", "max_daily_drawdown_pct", "max_round_trips_per_hour"):
            assert k in c
        assert "_id" not in c

    def test_put_persists(self, pro_dev):
        did, h = pro_dev
        r = requests.put(f"{API}/smart/circuit/config", headers=h, timeout=20, json={
            "device_id": did, "enabled": True, "max_daily_drawdown_pct": 2.5, "max_round_trips_per_hour": 6})
        assert r.status_code == 200, r.text
        c = r.json()["config"]
        assert c["enabled"] is True and c["max_daily_drawdown_pct"] == 2.5 and c["max_round_trips_per_hour"] == 6
        g = requests.get(f"{API}/smart/circuit/config", params={"device_id": did}, headers=h, timeout=20).json()["config"]
        assert g["enabled"] is True and g["max_daily_drawdown_pct"] == 2.5 and g["max_round_trips_per_hour"] == 6

    def test_put_zero_negative_clears(self, pro_dev):
        did, h = pro_dev
        requests.put(f"{API}/smart/circuit/config", headers=h, timeout=20, json={
            "device_id": did, "max_daily_drawdown_pct": 3, "max_round_trips_per_hour": 4})
        r = requests.put(f"{API}/smart/circuit/config", headers=h, timeout=20, json={
            "device_id": did, "max_daily_drawdown_pct": 0, "max_round_trips_per_hour": -5})
        assert r.status_code == 200
        g = requests.get(f"{API}/smart/circuit/config", params={"device_id": did}, headers=h, timeout=20).json()["config"]
        assert g["max_daily_drawdown_pct"] is None and g["max_round_trips_per_hour"] is None

    def test_put_clamps(self, pro_dev):
        did, h = pro_dev
        r = requests.put(f"{API}/smart/circuit/config", headers=h, timeout=20, json={
            "device_id": did, "max_daily_drawdown_pct": 500, "max_round_trips_per_hour": 10000})
        c = r.json()["config"]
        assert c["max_daily_drawdown_pct"] == 90.0 and c["max_round_trips_per_hour"] == 500

    def test_put_null_clears_like_frontend(self, pro_dev):
        """Frontend commitThresholds sends null for an emptied field — expects it to clear."""
        did, h = pro_dev
        requests.put(f"{API}/smart/circuit/config", headers=h, timeout=20, json={
            "device_id": did, "max_daily_drawdown_pct": 3, "max_round_trips_per_hour": 4})
        r = requests.put(f"{API}/smart/circuit/config", headers=h, timeout=20, json={
            "device_id": did, "max_daily_drawdown_pct": None, "max_round_trips_per_hour": None})
        c = r.json()["config"]
        assert c["max_daily_drawdown_pct"] is None and c["max_round_trips_per_hour"] is None, c


# ---- Broker connect / sync error paths ----
class TestBroker:
    def test_status_not_connected(self, pro_dev):
        did, h = pro_dev
        requests.post(f"{API}/smart/broker/disconnect", json=_body(did), headers=h, timeout=20)
        r = requests.get(f"{API}/smart/broker/status", params={"device_id": did}, headers=h, timeout=20)
        assert r.status_code == 200 and r.json()["connected"] is False

    def test_sync_no_broker(self, pro_dev):
        did, h = pro_dev
        r = requests.post(f"{API}/smart/circuit/sync", json=_body(did), headers=h, timeout=20)
        assert r.status_code == 400 and r.json()["detail"]["reason"] == "no_broker"

    def test_panic_no_broker(self, pro_dev):
        did, h = pro_dev
        r = requests.post(f"{API}/smart/circuit/panic", json=_body(did), headers=h, timeout=20)
        assert r.status_code == 400 and r.json()["detail"]["reason"] == "no_broker"

    @pytest.mark.parametrize("paper", [True, False])
    def test_connect_alpaca_bad_keys(self, pro_dev, paper):
        did, h = pro_dev
        r = requests.post(f"{API}/smart/broker/connect", headers=h, timeout=40,
                          json=_body(did, broker="alpaca", key_id="PKINVALIDTEST000", secret_key="invalidsecret", paper=paper))
        assert r.status_code == 400, r.text
        d = r.json()["detail"]
        assert d["reason"] == "broker_connect_failed" and "Alpaca" in d["message"]
        s = requests.get(f"{API}/smart/broker/status", params={"device_id": did}, headers=h, timeout=20).json()
        assert s["connected"] is False

    def test_connect_zerodha_not_live(self, pro_dev):
        did, h = pro_dev
        r = requests.post(f"{API}/smart/broker/connect", headers=h, timeout=20,
                          json=_body(did, broker="zerodha", key_id="a", secret_key="b"))
        assert r.status_code == 400 and r.json()["detail"]["reason"] == "broker_not_live"

    def test_connect_ibkr_not_live(self, pro_dev):
        did, h = pro_dev
        r = requests.post(f"{API}/smart/broker/connect", headers=h, timeout=20, json=_body(did, broker="ibkr"))
        assert r.status_code == 400 and r.json()["detail"]["reason"] == "broker_not_live"

    def test_connect_unknown_broker(self, pro_dev):
        did, h = pro_dev
        r = requests.post(f"{API}/smart/broker/connect", headers=h, timeout=20, json=_body(did, broker="robinhood", key_id="a", secret_key="b"))
        assert r.status_code == 400

    def test_connect_alpaca_empty_keys(self, pro_dev):
        did, h = pro_dev
        r = requests.post(f"{API}/smart/broker/connect", headers=h, timeout=20, json=_body(did, broker="alpaca", key_id=" ", secret_key=""))
        assert r.status_code == 400

    def test_disconnect_ok(self, pro_dev):
        did, h = pro_dev
        r = requests.post(f"{API}/smart/broker/disconnect", json=_body(did), headers=h, timeout=20)
        assert r.status_code == 200 and r.json() == {"ok": True}

    def test_disconnect_minimal_body(self, pro_dev):
        """broker field is required by BrokerConnectIn — check minimal body behaviour."""
        did, h = pro_dev
        r = requests.post(f"{API}/smart/broker/disconnect", json={"device_id": did}, headers=h, timeout=20)
        assert r.status_code == 200, r.text


# ---- Pricing regression ----
class TestPricing:
    @pytest.mark.parametrize("cur", ["usd", "inr"])
    def test_pricing_has_trader_pro(self, cur):
        r = requests.get(f"{API}/premium/pricing", params={"currency": cur}, timeout=20)
        assert r.status_code == 200
        d = r.json()
        tiers = {p["tier"] for p in d["plans"]}
        assert {"monthly", "annual", "lifetime", "trader_pro"} <= tiers, tiers
        assert len(d.get("day_passes") or []) >= 1
        tp = next(p for p in d["plans"] if p["tier"] == "trader_pro")
        assert tp["amount_minor"] == (14999 if cur == "usd" else 1499900)

    def test_pro_premium_status(self, pro_dev):
        did, h = pro_dev
        r = requests.get(f"{API}/premium/status", params={"device_id": did}, headers=h, timeout=20)
        assert r.status_code == 200
        d = r.json()
        assert d.get("tier") == "trader_pro" and d.get("active") is True, d
