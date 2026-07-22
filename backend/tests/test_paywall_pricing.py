# Paywall pricing endpoint changes (iteration 8):
#   - Annual plan must expose trial_days=30, trial_copy, and updated badge
#   - Trial copy differs per currency (USD vs INR)
#   - All 3 tiers still present with correct product_ids and amounts
#   - `currency` omitted → returns the raw PRICING dict (regression: shape unchanged)
import os
import requests

BASE_URL = os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL",
    "https://focus-vault-15.preview.emergentagent.com",
).rstrip("/")


def _get(currency=None):
    params = {"currency": currency} if currency else None
    r = requests.get(f"{BASE_URL}/api/premium/pricing", params=params, timeout=15)
    assert r.status_code == 200, r.text
    return r.json()


def _find(plans, tier):
    for p in plans:
        if p["tier"] == tier:
            return p
    raise AssertionError(f"tier {tier} not found in {plans}")


class TestPricingUSD:
    def test_usd_shape_and_amounts(self):
        data = _get("usd")
        assert data["currency"] == "usd"
        assert data["symbol"] == "$"
        plans = data["plans"]
        assert {p["tier"] for p in plans} == {"monthly", "annual", "lifetime"}

        m = _find(plans, "monthly")
        assert m["amount_minor"] == 699
        assert m["amount_display"] == "$6.99"
        assert m["billing"] == "per month"

        a = _find(plans, "annual")
        assert a["amount_minor"] == 4999
        assert a["amount_display"] == "$49.99"
        assert a["billing"] == "per year"

        l = _find(plans, "lifetime")
        assert l["amount_minor"] == 9999
        assert l["amount_display"] == "$99.99"
        assert l["billing"] == "one-time"

    def test_annual_trial_fields_usd(self):
        a = _find(_get("usd")["plans"], "annual")
        assert a.get("trial_days") == 30
        assert a.get("trial_copy") == "1 month free, then $49.99/year"
        assert a.get("badge") == "Save 50% · 1 month free"

    def test_lifetime_badge_best_value(self):
        l = _find(_get("usd")["plans"], "lifetime")
        assert l.get("badge") == "Best Value"

    def test_monthly_no_trial(self):
        m = _find(_get("usd")["plans"], "monthly")
        assert "trial_days" not in m or not m.get("trial_days")
        assert not m.get("trial_copy")


class TestPricingINR:
    def test_inr_shape_and_amounts(self):
        data = _get("inr")
        assert data["currency"] == "inr"
        assert data["symbol"] == "₹"
        plans = data["plans"]

        m = _find(plans, "monthly")
        assert m["amount_minor"] == 9900
        assert m["amount_display"] == "₹99"

        a = _find(plans, "annual")
        assert a["amount_minor"] == 59900
        assert a["amount_display"] == "₹599"

        l = _find(plans, "lifetime")
        assert l["amount_minor"] == 999900
        assert l["amount_display"] == "₹9,999"

    def test_annual_trial_copy_inr(self):
        a = _find(_get("inr")["plans"], "annual")
        assert a.get("trial_days") == 30
        assert a.get("trial_copy") == "1 month free, then ₹599/year"
        assert a.get("badge") == "Save 50% · 1 month free"


class TestPricingProductIds:
    """Product IDs are not returned in the /pricing response but the backend
    PRICING dict (returned when currency is omitted) must still carry them."""

    def test_currency_omitted_returns_raw_pricing_with_product_ids(self):
        data = _get(None)
        # Raw PRICING dict fallback: keys are tier names
        assert set(data.keys()) == {"monthly", "annual", "lifetime"}
        assert data["monthly"]["product_id"] == "ironlock_monthly"
        assert data["annual"]["product_id"] == "ironlock_annual"
        assert data["lifetime"]["product_id"] == "ironlock_lifetime"
        # Annual carries trial_days at the raw level as well
        assert data["annual"].get("trial_days") == 30
        # USD amounts (raw minor units) match spec
        assert data["monthly"]["usd"] == 699
        assert data["annual"]["usd"] == 4999
        assert data["lifetime"]["usd"] == 9999


class TestPricingRegression:
    def test_invalid_currency_falls_back_to_raw(self):
        # Non-inr/usd currency must fall back to the raw PRICING dict (not 400)
        data = _get("eur")
        assert "monthly" in data and "annual" in data and "lifetime" in data

    def test_google_play_verify_fails_closed_on_unsigned(self):
        # Regression: unsigned receipts must still be rejected (from iteration-7)
        r = requests.post(
            f"{BASE_URL}/api/premium/google-play-verify",
            json={
                "device_id": "TEST-unsigned-check",
                "product_id": "ironlock_monthly",
                "purchase_token": "totally-fake-token",
                "is_subscription": True,
            },
            timeout=15,
        )
        # Should either be rejected (4xx) or return verified=false / signature_verified=false
        if r.status_code == 200:
            j = r.json()
            assert not (j.get("verified") and j.get("signature_verified")), j
        else:
            assert r.status_code in (400, 401, 403, 422), r.text
