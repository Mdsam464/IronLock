"""
IronLock Backend — Server-synced Nuclear Timer + AI Quotes + Google Play Billing + Whitelist/Blocklist.
All MongoDB responses exclude _id. All times in UTC.
"""
from fastapi import FastAPI, APIRouter, HTTPException, Header, Request, Depends
from fastapi.responses import JSONResponse, FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
import asyncio
import random
import uuid
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any, Set, Literal, Tuple
from datetime import datetime, timezone, timedelta
import json as _json_module

from emergentintegrations.llm.chat import LlmChat, UserMessage

# Push notifications (Firebase Cloud Messaging). Uses firebase-admin under
# the hood — see services/push.py. Import is safe even without credentials;
# the module sets `is_available()=False` and every send silently no-ops.
from services import push as push_service
from services.onboarding_setup import create_setup_router

# Email OTP (Emergent-managed Resend). Only used by /auth/email/*.
from services.email_otp import send_login_otp as _send_login_otp

# Broker circuit-breaker (Trader Pro Smart Features). Adapters + pure logic.
from services import circuit as circuit_svc

# -------- Setup --------
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY", "")
GOOGLE_PLAY_PACKAGE_NAME = os.environ.get("GOOGLE_PLAY_PACKAGE_NAME", "com.ironlock.app")
GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = os.environ.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON", "")

# Admin emails — any Google-linked user whose email matches one of these
# gets access to the admin dashboard (version-gate control + future admin
# operations). Comma-separated. Empty = no admins (safe default).
ADMIN_EMAILS = {
    e.strip().lower()
    for e in os.environ.get("ADMIN_EMAILS", "").split(",")
    if e.strip()
}


def _is_admin(user: Optional[Dict[str, Any]]) -> bool:
    """True if the given authenticated user is on the admin allowlist."""
    if not user or not ADMIN_EMAILS:
        return False
    email = (user.get("email") or "").strip().lower()
    return bool(email) and email in ADMIN_EMAILS

app = FastAPI(title="IronLock API")
api_router = APIRouter(prefix="/api")

# -------- Constants --------
QUOTE_POOL_TARGET = 30  # keep at least this many AI quotes cached

# All major browser package names — locked alongside social_media & adult categories.
# Blocking the browser at the app level is genuinely un-bypassable on non-rooted Android.
_BROWSERS = [
    {"package": "com.android.chrome", "name": "Chrome"},
    {"package": "com.chrome.beta", "name": "Chrome Beta"},
    {"package": "com.chrome.dev", "name": "Chrome Dev"},
    {"package": "com.chrome.canary", "name": "Chrome Canary"},
    {"package": "org.mozilla.firefox", "name": "Firefox"},
    {"package": "org.mozilla.fennec_aurora", "name": "Firefox Nightly"},
    {"package": "org.mozilla.focus", "name": "Firefox Focus"},
    {"package": "com.brave.browser", "name": "Brave"},
    {"package": "com.brave.browser_beta", "name": "Brave Beta"},
    {"package": "com.opera.browser", "name": "Opera"},
    {"package": "com.opera.mini.native", "name": "Opera Mini"},
    {"package": "com.opera.touch", "name": "Opera Touch"},
    {"package": "com.opera.gx", "name": "Opera GX"},
    {"package": "com.microsoft.emmx", "name": "Microsoft Edge"},
    {"package": "com.microsoft.emmx.beta", "name": "Edge Beta"},
    {"package": "com.sec.android.app.sbrowser", "name": "Samsung Internet"},
    {"package": "com.sec.android.app.sbrowser.beta", "name": "Samsung Internet Beta"},
    {"package": "com.duckduckgo.mobile.android", "name": "DuckDuckGo"},
    {"package": "com.kiwibrowser.browser", "name": "Kiwi Browser"},
    {"package": "com.vivaldi.browser", "name": "Vivaldi"},
    {"package": "com.ecosia.android", "name": "Ecosia"},
    {"package": "com.UCMobile.intl", "name": "UC Browser"},
    {"package": "com.uc.browser.en", "name": "UC Browser EN"},
    {"package": "com.tencent.mtt", "name": "QQ Browser"},
    {"package": "com.cloudmosa.puffinFree", "name": "Puffin"},
    {"package": "mark.via.gp", "name": "Via Browser"},
    {"package": "com.aloha.browser", "name": "Aloha"},
    {"package": "org.adblockplus.browser", "name": "Adblock Browser"},
    {"package": "com.qihoo.browser", "name": "360 Browser"},
    {"package": "com.coloros.browser", "name": "ColorOS Browser"},
    {"package": "com.heytap.browser", "name": "HeyTap Browser"},
    {"package": "com.mi.globalbrowser", "name": "Mi Browser"},
    {"package": "com.android.browser", "name": "AOSP Browser"},
    {"package": "com.yandex.browser", "name": "Yandex Browser"},
    {"package": "com.tor.android", "name": "Tor Browser"},
    {"package": "org.torproject.torbrowser", "name": "Tor Browser"},
    {"package": "com.kiwibrowser.lemur", "name": "Kiwi Lemur"},
    {"package": "com.naver.whale", "name": "Whale Browser"},
    {"package": "com.cake.browser", "name": "Cake Browser"},
    {"package": "com.dolphin.browser.android", "name": "Dolphin"},
    {"package": "com.firefox.sec", "name": "Firefox Sec"},
    {"package": "us.spotco.fennec_dos", "name": "Mull Browser"},
]

# App stores — blocked during locks so user can't install a fresh browser to bypass.
_APP_STORES = [
    {"package": "com.android.vending", "name": "Google Play Store"},
    {"package": "com.sec.android.app.samsungapps", "name": "Galaxy Store"},
    {"package": "com.amazon.venezia", "name": "Amazon Appstore"},
    {"package": "com.huawei.appmarket", "name": "Huawei AppGallery"},
    {"package": "com.xiaomi.market", "name": "Mi Apps Store"},
    {"package": "com.heytap.market", "name": "OPPO Software Store"},
    {"package": "com.bbk.appstore", "name": "Vivo App Store"},
    {"package": "com.aurora.store", "name": "Aurora Store"},
    {"package": "org.fdroid.fdroid", "name": "F-Droid"},
    {"package": "com.aurora.adroid", "name": "Aurora Droid"},
    {"package": "com.android.packageinstaller", "name": "Package Installer"},
    {"package": "com.google.android.packageinstaller", "name": "Package Installer"},
    {"package": "com.samsung.android.packageinstaller", "name": "Samsung Installer"},
]

PRESET_BLOCKLIST = {
    "social_media": [
        {"package": "com.instagram.android", "name": "Instagram"},
        {"package": "com.zhiliaoapp.musically", "name": "TikTok"},
        {"package": "com.facebook.katana", "name": "Facebook"},
        {"package": "com.facebook.lite", "name": "Facebook Lite"},
        {"package": "com.twitter.android", "name": "X (Twitter)"},
        {"package": "com.snapchat.android", "name": "Snapchat"},
        {"package": "com.reddit.frontpage", "name": "Reddit"},
        {"package": "com.google.android.youtube", "name": "YouTube"},
        {"package": "com.google.android.apps.youtube.music", "name": "YouTube Music"},
        {"package": "com.linkedin.android", "name": "LinkedIn"},
        {"package": "com.pinterest", "name": "Pinterest"},
        {"package": "com.discord", "name": "Discord"},
        {"package": "com.whatsapp", "name": "WhatsApp"},
        # ↓↓ Block every browser too — browsing instagram.com / x.com / tiktok.com
        # would otherwise be a one-tap bypass of this category.
        *_BROWSERS,
        *_APP_STORES,
    ],
    "adult": [
        # Domain-level (DNS sinkhole fallback for non-DoH apps)
        {"domain": "pornhub.com"},
        {"domain": "xvideos.com"},
        {"domain": "xnxx.com"},
        {"domain": "redtube.com"},
        {"domain": "youporn.com"},
        {"domain": "xhamster.com"},
        {"domain": "onlyfans.com"},
        {"domain": "stripchat.com"},
        {"domain": "chaturbate.com"},
        {"domain": "spankbang.com"},
        {"domain": "tnaflix.com"},
        # ↓↓ App-level lockdown — un-bypassable. Browsers are how adult sites
        # are actually accessed; blocking them removes the only realistic
        # bypass path. App stores are also blocked so a new browser cannot
        # be installed mid-lock.
        *_BROWSERS,
        *_APP_STORES,
    ],
    "gambling": [
        {"domain": "bet365.com"},
        {"domain": "dafabet.com"},
        {"domain": "1xbet.com"},
        {"domain": "pokerstars.com"},
        {"domain": "draftkings.com"},
        {"domain": "fanduel.com"},
        {"domain": "betway.com"},
        {"domain": "parimatch.com"},
        # ↓↓ Browser + store lockdown — same rationale as adult category.
        *_BROWSERS,
        *_APP_STORES,
    ],
    # ---- TRADING ------------------------------------------------------------
    # Blocks stock brokers, crypto exchanges, forex/CFD platforms, and the
    # chart-staring apps that fuel over-trading (TradingView, Investing.com).
    # Same lockdown pattern as other categories — the web bypass path is
    # closed off by also locking every browser and app store.
    "trading": [
        # Stock brokers — US
        {"package": "com.robinhood.android", "name": "Robinhood"},
        {"package": "com.webull", "name": "WeBull"},
        {"package": "com.webull.pad", "name": "WeBull Pad"},
        {"package": "com.etrade.mobilepro.activity", "name": "E*TRADE"},
        {"package": "com.fidelity.android", "name": "Fidelity"},
        {"package": "com.schwab.mobile", "name": "Schwab"},
        {"package": "com.tdameritrade.mobile3", "name": "TD Ameritrade"},
        {"package": "atws.app", "name": "Interactive Brokers (IBKR)"},
        {"package": "com.m1finance.m1", "name": "M1 Finance"},
        {"package": "com.public.publicapp", "name": "Public"},
        {"package": "com.sofi.mobile", "name": "SoFi"},
        {"package": "com.squareup.cash", "name": "Cash App"},
        # Stock brokers — Europe / UK
        {"package": "com.trading212.app", "name": "Trading 212"},
        {"package": "com.etoro.openbook", "name": "eToro"},
        {"package": "com.revolut.revolut", "name": "Revolut"},
        {"package": "com.freetrade.app", "name": "Freetrade"},
        {"package": "web.degiro.mobile", "name": "DEGIRO"},
        {"package": "com.saxo.mobile.tradergo", "name": "Saxo Trader"},
        # Stock brokers — India
        {"package": "com.zerodha.kite3", "name": "Zerodha Kite"},
        {"package": "com.nextbillion.groww", "name": "Groww"},
        # Upstox: current Play Store package is `in.upstox.app`. The
        # legacy `in.upstox.pro` / `com.rksv.upstox` names are kept as
        # fallbacks for older installs.
        {"package": "in.upstox.app", "name": "Upstox"},
        {"package": "in.upstox.pro", "name": "Upstox (legacy)"},
        {"package": "com.rksv.upstox", "name": "Upstox Pro (legacy)"},
        {"package": "com.msf.angelmobile", "name": "Angel One"},
        {"package": "com.icicibank.imobile", "name": "ICICI Direct"},
        {"package": "com.hdfcsec.hsl", "name": "HDFC Securities"},
        {"package": "com.cloudtradetech.sky", "name": "HDFC Sky"},
        {"package": "com.dhan.live", "name": "Dhan"},
        {"package": "com.fyers.trader", "name": "Fyers"},
        {"package": "in.indwealth", "name": "INDmoney"},
        {"package": "com.fivepaisa.trade", "name": "5paisa"},
        {"package": "com.kotak.neo", "name": "Kotak Neo (Securities)"},
        {"package": "com.msf.emt.mobile", "name": "Nuvama / Edelweiss"},
        {"package": "com.sharekhan.classicnew", "name": "Sharekhan"},
        {"package": "com.motilaloswal.mostrader", "name": "Motilal Oswal"},
        {"package": "com.iifl.markets", "name": "IIFL Markets"},
        {"package": "com.paytmmoney.pgmoney", "name": "Paytm Money"},
        # Crypto exchanges
        {"package": "com.coinbase.android", "name": "Coinbase"},
        {"package": "com.coinbase.pro", "name": "Coinbase Advanced"},
        {"package": "com.coinbase.wallet", "name": "Coinbase Wallet"},
        {"package": "com.binance.dev", "name": "Binance"},
        {"package": "com.binance.us", "name": "Binance US"},
        {"package": "com.kraken.trade", "name": "Kraken"},
        {"package": "co.mona.android", "name": "Crypto.com"},
        {"package": "com.kucoin.android", "name": "KuCoin"},
        {"package": "com.gemini.android", "name": "Gemini"},
        {"package": "com.bybit.app", "name": "Bybit"},
        {"package": "com.okinc.okex.gp", "name": "OKX"},
        {"package": "com.gateio.gateio", "name": "Gate.io"},
        {"package": "com.mexc.platform", "name": "MEXC"},
        {"package": "com.bitfinex.exchange", "name": "Bitfinex"},
        {"package": "com.bitstamp.app", "name": "Bitstamp"},
        {"package": "com.wazirx.android", "name": "WazirX"},
        {"package": "com.coindcx", "name": "CoinDCX"},
        {"package": "com.coinswitchkuber.customer", "name": "CoinSwitch"},
        {"package": "com.zebpay.android", "name": "ZebPay"},
        {"package": "co.hodlnaut.hodlnaut", "name": "Hodlnaut"},
        {"package": "com.delta.exchange", "name": "Delta Exchange"},
        {"package": "com.bitbns.app", "name": "BitBNS"},
        {"package": "com.mudrex.mudrex", "name": "Mudrex"},
        # Forex / CFD / MT4/5
        {"package": "net.metaquotes.metatrader4", "name": "MetaTrader 4"},
        {"package": "net.metaquotes.metatrader5", "name": "MetaTrader 5"},
        {"package": "com.oanda.fxtrade", "name": "OANDA fxTrade"},
        {"package": "com.forex.forex", "name": "FOREX.com"},
        {"package": "com.igindexltd.igmobile", "name": "IG Trading"},
        {"package": "com.plus500.pro", "name": "Plus500"},
        {"package": "com.xmglobal.mt5", "name": "XM"},
        {"package": "com.pepperstone.mt4", "name": "Pepperstone"},
        # Charts + market data (feeds over-trading via chart-staring)
        {"package": "com.tradingview.tradingviewapp", "name": "TradingView"},
        {"package": "com.fusionmedia.investing", "name": "Investing.com"},
        {"package": "com.yahoo.mobile.client.android.finance", "name": "Yahoo Finance"},
        {"package": "com.bloomberg.android.plus", "name": "Bloomberg"},
        {"package": "com.cnbc.client", "name": "CNBC"},
        {"package": "com.moneycontrol.mmc.android", "name": "Moneycontrol"},
        # Domain-level fallback (Safe Browser + DNS sinkhole)
        {"domain": "robinhood.com"},
        {"domain": "webull.com"},
        {"domain": "etrade.com"},
        {"domain": "fidelity.com"},
        {"domain": "schwab.com"},
        {"domain": "tdameritrade.com"},
        {"domain": "interactivebrokers.com"},
        {"domain": "m1.com"},
        {"domain": "public.com"},
        {"domain": "sofi.com"},
        {"domain": "cash.app"},
        {"domain": "trading212.com"},
        {"domain": "etoro.com"},
        {"domain": "freetrade.io"},
        {"domain": "degiro.com"},
        {"domain": "home.saxo"},
        {"domain": "zerodha.com"},
        {"domain": "kite.zerodha.com"},
        {"domain": "groww.in"},
        {"domain": "upstox.com"},
        {"domain": "angelone.in"},
        {"domain": "icicidirect.com"},
        {"domain": "hdfcsec.com"},
        {"domain": "hdfcsky.com"},
        {"domain": "dhan.co"},
        {"domain": "fyers.in"},
        {"domain": "indmoney.com"},
        {"domain": "5paisa.com"},
        {"domain": "kotaksecurities.com"},
        {"domain": "neo.kotaksecurities.com"},
        {"domain": "nuvamawealth.com"},
        {"domain": "edelweiss.in"},
        {"domain": "sharekhan.com"},
        {"domain": "motilaloswal.com"},
        {"domain": "iifl.com"},
        {"domain": "paytmmoney.com"},
        {"domain": "coinbase.com"},
        {"domain": "binance.com"},
        {"domain": "binance.us"},
        {"domain": "kraken.com"},
        {"domain": "crypto.com"},
        {"domain": "kucoin.com"},
        {"domain": "gemini.com"},
        {"domain": "bybit.com"},
        {"domain": "okx.com"},
        {"domain": "gate.io"},
        {"domain": "mexc.com"},
        {"domain": "bitfinex.com"},
        {"domain": "bitstamp.net"},
        {"domain": "wazirx.com"},
        {"domain": "coindcx.com"},
        {"domain": "coinswitch.co"},
        {"domain": "zebpay.com"},
        {"domain": "delta.exchange"},
        {"domain": "bitbns.com"},
        {"domain": "oanda.com"},
        {"domain": "forex.com"},
        {"domain": "ig.com"},
        {"domain": "plus500.com"},
        {"domain": "xm.com"},
        {"domain": "pepperstone.com"},
        {"domain": "fxtm.com"},
        {"domain": "metatrader4.com"},
        {"domain": "metatrader5.com"},
        {"domain": "mql5.com"},
        {"domain": "tradingview.com"},
        {"domain": "investing.com"},
        {"domain": "finance.yahoo.com"},
        {"domain": "bloomberg.com"},
        {"domain": "moneycontrol.com"},
        # ↓↓ Browser + store lockdown so tradingapp.com can't be reached via
        # Chrome and a new broker app can't be installed mid-lock.
        *_BROWSERS,
        *_APP_STORES,
    ],
}

PRICING = {
    "monthly": {"inr": 9900, "usd": 199, "label": "Monthly Momentum", "product_id": "ironlock_monthly"},
    "annual": {"inr": 49900, "usd": 999, "label": "Annual Mastery", "product_id": "ironlock_annual", "trial_days": 30},
    "lifetime": {"inr": 999900, "usd": 9999, "label": "Lifetime Freedom", "product_id": "ironlock_lifetime"},
    # Trader Pro — the top tier. Everything in Lifetime PLUS the Smart
    # Features: live broker integration + the tilt circuit breaker (daily
    # drawdown / round-trip kill switch with reduce-only enforcement).
    # Two billing options, both grant the SAME "trader_pro" entitlement.
    # Prices here are only fallbacks — the paywall shows live Google Play
    # prices when running on a real build.
    "trader_pro": {"inr": 999900, "usd": 11999, "label": "Trader Pro (Annual)", "product_id": "ironlock_traderpro", "grants": "trader_pro", "trial_days": 0},
    "trader_pro_monthly": {"inr": 99900, "usd": 1199, "label": "Trader Pro (Monthly)", "product_id": "traderpro_monthly", "grants": "trader_pro", "trial_days": 0},
    # Short-duration one-time day passes — low-friction hook for
    # traders / occasional users who don't want to commit to a subscription.
    # These are Google Play CONSUMABLE products so the user can re-purchase
    # once the timer expires. Tier is stamped on the premium_users row and
    # the time-based expiration check does the rest.
    "day1": {"inr": 1200, "usd": 25,  "label": "1-Day Pass",  "product_id": "ironlock_1d", "duration_days": 1,  "is_pass": True},
    "day3": {"inr": 1800, "usd": 50,  "label": "3-Day Pass",  "product_id": "ironlock_3d", "duration_days": 3,  "is_pass": True},
    "day7": {"inr": 3000, "usd": 75,  "label": "7-Day Pass",  "product_id": "ironlock_7d", "duration_days": 7,  "is_pass": True},
}

# Map Play Store product IDs back to the entitlement tier they grant. Some
# plans (e.g. monthly/annual Trader Pro) are separate products/prices but
# grant the same entitlement, so honor an explicit "grants" override.
PRODUCT_ID_TO_TIER = {v["product_id"]: v.get("grants", tier) for tier, v in PRICING.items()}
# Tiers that come from a one-time CONSUMABLE product (not subscription, not
# lifetime). Server grants a fixed duration and lets the standard time-based
# expiration check downgrade them once `current_period_end` passes.
DAY_PASS_TIERS = {t for t, v in PRICING.items() if v.get("is_pass")}

# -------- Models --------
class DeviceRegister(BaseModel):
    device_id: Optional[str] = None
    platform: Optional[str] = "android"


class LockStart(BaseModel):
    device_id: str
    duration_seconds: int = Field(gt=0, le=60 * 60 * 24 * 365)
    categories: List[str] = []  # social_media, adult, gambling, trading
    custom_block_packages: List[str] = []
    custom_block_domains: List[str] = Field(default_factory=list, max_length=300)
    whitelist_packages: List[str] = []  # max 3
    confirmation: str  # must be "I AGREE"


class WhitelistSet(BaseModel):
    device_id: str
    packages: List[str] = Field(max_length=3)


class BlocklistSet(BaseModel):
    device_id: str
    categories: List[str] = []
    custom_packages: List[str] = []


class CheckoutRequest(BaseModel):
    device_id: str
    tier: str  # monthly | annual | lifetime


class GooglePlayVerify(BaseModel):
    device_id: str
    product_id: str       # e.g. "ironlock_monthly"
    purchase_token: str   # opaque token from Play Store
    is_subscription: bool = True
    receipt_dump: Optional[Dict[str, Any]] = None  # raw purchase obj from expo-iap, kept for audit
    # --- Local signature verification (Google Play Licensing) ---
    # `original_json` = the exact JSON string Google Play returned in the
    # `originalJson` / `INAPP_PURCHASE_DATA` field. `signature` = the
    # `signature` field. When both are provided we verify the signature
    # against GOOGLE_PLAY_PUBLIC_KEY before hitting the Google Play API.
    original_json: Optional[str] = None
    signature: Optional[str] = None


class AccountLink(BaseModel):
    device_id: str
    email: str


class AccountDelete(BaseModel):
    device_id: str
    reason: Optional[str] = None
    confirm: str  # must be "DELETE"


class WebDeleteRequest(BaseModel):
    email: Optional[str] = None
    device_id: Optional[str] = None
    note: Optional[str] = None


class DebugSimulateRTDN(BaseModel):
    """Payload for POST /api/debug/simulate-rtdn (dev-only). See docs on the
    endpoint for allowed values."""
    kind: str  # "subscription" | "one_time" | "test"
    notification_type: Optional[int] = None
    product_id: Optional[str] = None
    purchase_token: Optional[str] = None
    device_id: Optional[str] = None       # required for subscription/one_time


# --- Push notification models -------------------------------------------
class PushRegister(BaseModel):
    device_id: str
    fcm_token: str
    platform: Optional[str] = "android"
    # Optional client-declared segments (server also derives some from state).
    topics: Optional[List[str]] = None


class PushTopicRequest(BaseModel):
    device_id: str
    topic: str
    subscribe: bool = True   # False = unsubscribe


class PushSettingsUpdate(BaseModel):
    device_id: str
    # Individual category toggles. Users can silence a subset.
    lock_reminders: Optional[bool] = None
    streak_nudges: Optional[bool] = None
    trial_reminders: Optional[bool] = None
    promotional: Optional[bool] = None


class PushDebugSend(BaseModel):
    """Dev-only. Fires a real FCM push to a specific device or topic.
    Gated by IRONLOCK_DEBUG_TOKEN."""
    target_type: str   # "device" | "topic"
    target: str        # device_id  OR  topic name
    title: str
    body: str
    deeplink: Optional[str] = None
    channel_id: Optional[str] = "default"
    expiry_ms: Optional[int] = None       # override subscription expiry
    seed_purchase: bool = True            # auto-create premium_users row on first call


class DebugGrantPremium(BaseModel):
    """Payload for POST /api/debug/grant-premium (dev/QA — grants an entitlement
    to any device_id so testers can walk past the hard paywall).
    Does NOT go through Google Play — the resulting row is flagged simulated=true
    + dev_grant=true so it can be audited/purged before launch."""
    device_id: str
    tier: str = "lifetime"          # "monthly" | "annual" | "lifetime"
    duration_days: int = 30         # ignored for lifetime
    confirm: str = ""               # must be "GRANT" — belt-and-braces


# -------- Utility --------
def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.replace(tzinfo=timezone.utc).isoformat() if dt.tzinfo is None else dt.isoformat()


def clean(doc: Dict[str, Any]) -> Dict[str, Any]:
    """Remove MongoDB _id and convert datetimes to iso strings."""
    if not doc:
        return doc
    out = {}
    for k, v in doc.items():
        if k == "_id":
            continue
        if isinstance(v, datetime):
            out[k] = iso(v)
        else:
            out[k] = v
    return out


# -------- AI Quote Pool --------
FALLBACK_QUOTES = [
    "You chose this. Stay the course.",
    "Discipline is freedom you give your future self.",
    "The lock holds. So do you.",
    "Boredom is the doorway to focus.",
    "You are not missing anything important right now.",
    "Every minute you wait, you grow.",
]


async def ensure_quote_pool():
    count = await db.quotes_pool.count_documents({})
    if count >= QUOTE_POOL_TARGET:
        return
    needed = QUOTE_POOL_TARGET - count
    try:
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"ironlock-quotes-{uuid.uuid4()}",
            system_message=(
                "You write short, calming, stoic-style quotes for a digital discipline app called IronLock. "
                "Tone: reassuring, monk-like, never punishing. Themes: focus, self-mastery, patience, "
                "delayed gratification, presence. Length: 8-18 words. No hashtags, no quotes marks, no author. "
                "Each quote on its own line. No numbering."
            ),
        ).with_model("anthropic", "claude-haiku-4-5-20251001")

        msg = UserMessage(
            text=f"Write {needed} unique short quotes. Each on its own line. No bullets, no numbers."
        )
        resp_text = ""
        async for ev in chat.stream_message(msg):
            from emergentintegrations.llm.chat import TextDelta, StreamDone
            if isinstance(ev, TextDelta):
                resp_text += ev.content
            elif isinstance(ev, StreamDone):
                break

        lines = [line.strip(" -•\"'") for line in resp_text.split("\n") if line.strip()]
        lines = [line for line in lines if 3 < len(line) < 200]
        inserted = 0
        for q in lines:
            doc = {"id": str(uuid.uuid4()), "text": q, "created_at": utcnow()}
            await db.quotes_pool.update_one({"text": q}, {"$setOnInsert": doc}, upsert=True)
            inserted += 1
        logger.info(f"Quote pool generated {inserted} new quotes")
    except Exception as e:
        logger.warning(f"AI quote generation failed, seeding fallbacks: {e}")
        for q in FALLBACK_QUOTES:
            doc = {"id": str(uuid.uuid4()), "text": q, "created_at": utcnow()}
            await db.quotes_pool.update_one({"text": q}, {"$setOnInsert": doc}, upsert=True)


# -------- Endpoints --------
@api_router.get("/")
async def root():
    return {"app": "IronLock", "status": "ok", "server_time": iso(utcnow())}


# =============================================================================
# GOOGLE SIGN-IN (custom OAuth, user's own GCP project)
# =============================================================================
# Flow:
#   1. Native app calls GoogleSignin.signIn() → gets ID token
#   2. App POSTs {id_token, device_id} to /api/auth/google
#   3. We verify the ID token via google-auth (JWKS + audience check)
#   4. Upsert users collection keyed by google_sub
#   5. Migrate existing anonymous device_id data → owned by google_sub
#   6. Issue our own HS256 JWT (30 days) for subsequent /api calls
# =============================================================================
import jwt as _jwt  # PyJWT
from google.oauth2 import id_token as _google_id_token
from google.auth.transport import requests as _google_requests

GOOGLE_WEB_CLIENT_ID = os.environ.get("GOOGLE_WEB_CLIENT_ID", "").strip()
IRONLOCK_JWT_SECRET = os.environ.get("IRONLOCK_JWT_SECRET", "").strip()
JWT_ALGO = "HS256"
JWT_EXP_DAYS = 30


class GoogleAuthIn(BaseModel):
    id_token: str
    device_id: Optional[str] = None


JWT_ISSUER = "ironlock"
JWT_AUDIENCE = "ironlock-app"

# ----- Sign in with Apple (iOS) -----
# Verify Apple's identity JWT against Apple's JWKS, then reuse the SAME
# google_sub-keyed user model (like email auth uses "email:<addr>"): Apple
# users are keyed "apple:<apple_sub>" so every existing query, migration and
# premium gate works unchanged.
APPLE_AUDIENCES = [a.strip() for a in os.environ.get("APPLE_AUDIENCES", "").split(",") if a.strip()]
APPLE_ISSUER = "https://appleid.apple.com"
_apple_jwk_client = None

# ----- Apple server-to-server credentials (for refresh-token revocation) -----
# Needed so we can call Apple's /auth/revoke when a user deletes their account
# (Apple App Store Review Guideline 5.1.1(v)). Build a client-secret JWT
# (ES256) signed with the Sign in with Apple private key (.p8).
APPLE_TEAM_ID = os.environ.get("APPLE_TEAM_ID", "").strip()
APPLE_KEY_ID = os.environ.get("APPLE_KEY_ID", "").strip()
# .p8 contents; tolerate "\n"-escaped single-line form from env.
APPLE_PRIVATE_KEY = os.environ.get("APPLE_PRIVATE_KEY", "").strip().replace("\\n", "\n")
# For a native iOS app the Sign in with Apple client_id is the app bundle id.
APPLE_SIGNIN_CLIENT_ID = (
    os.environ.get("APPLE_SIGNIN_CLIENT_ID", "").strip() or "com.ironlockus.app"
)
APPLE_TOKEN_URL = "https://appleid.apple.com/auth/token"
APPLE_REVOKE_URL = "https://appleid.apple.com/auth/revoke"


def _apple_signin_configured() -> bool:
    return bool(APPLE_TEAM_ID and APPLE_KEY_ID and APPLE_PRIVATE_KEY)


def _apple_client_secret() -> str:
    """Build the short-lived ES256 client-secret JWT Apple requires for the
    /auth/token and /auth/revoke endpoints."""
    now = utcnow()
    return _jwt.encode(
        {
            "iss": APPLE_TEAM_ID,
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=30)).timestamp()),
            "aud": "https://appleid.apple.com",
            "sub": APPLE_SIGNIN_CLIENT_ID,
        },
        APPLE_PRIVATE_KEY,
        algorithm="ES256",
        headers={"kid": APPLE_KEY_ID, "alg": "ES256"},
    )


async def _apple_exchange_code(code: str) -> Optional[str]:
    """Exchange the one-time authorization code for a refresh_token we can
    store and later revoke. Returns None (best-effort) if not configured or
    the exchange fails — sign-in must still succeed."""
    if not _apple_signin_configured():
        return None
    import httpx
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.post(APPLE_TOKEN_URL, data={
                "client_id": APPLE_SIGNIN_CLIENT_ID,
                "client_secret": _apple_client_secret(),
                "grant_type": "authorization_code",
                "code": code,
            })
        if r.status_code == 200:
            return r.json().get("refresh_token")
        logger.warning("Apple token exchange failed: %s %s", r.status_code, r.text[:300])
    except Exception as e:
        logger.warning("Apple token exchange error: %s", e)
    return None


async def _apple_revoke_token(refresh_token: str) -> bool:
    """Revoke the Apple refresh token (and thus the user's Sign in with Apple
    grant). Returns True on HTTP 200."""
    if not (_apple_signin_configured() and refresh_token):
        return False
    import httpx
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.post(APPLE_REVOKE_URL, data={
                "client_id": APPLE_SIGNIN_CLIENT_ID,
                "client_secret": _apple_client_secret(),
                "token": refresh_token,
                "token_type_hint": "refresh_token",
            })
        if r.status_code == 200:
            return True
        logger.warning("Apple token revoke failed: %s %s", r.status_code, r.text[:300])
    except Exception as e:
        logger.warning("Apple token revoke error: %s", e)
    return False



def _get_apple_jwks():
    global _apple_jwk_client
    if _apple_jwk_client is None:
        _apple_jwk_client = _jwt.PyJWKClient("https://appleid.apple.com/auth/keys")
    return _apple_jwk_client


def _apple_sub(sub: str) -> str:
    return f"apple:{sub}"


class AppleAuthIn(BaseModel):
    identity_token: str
    device_id: Optional[str] = None
    # Apple returns name/email ONLY on the first authorization — the client
    # forwards them then; null on subsequent sign-ins.
    full_name: Optional[str] = None
    email: Optional[str] = None
    # Short-lived authorization code (also only on the first authorization).
    # Exchanged server-side for a refresh_token so we can REVOKE the Apple
    # grant when the user deletes their account (App Store requirement).
    authorization_code: Optional[str] = None




def _issue_session_jwt(google_sub: str, user_id: str) -> str:
    now = utcnow()
    payload = {
        "sub": google_sub,
        "uid": user_id,
        "typ": "user",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(days=JWT_EXP_DAYS)).timestamp()),
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
    }
    return _jwt.encode(payload, IRONLOCK_JWT_SECRET, algorithm=JWT_ALGO)


async def _migrate_device_to_user(device_id: str, google_sub: str) -> Dict[str, int]:
    """Attach google_sub to every collection currently keyed by device_id.
    Idempotent — safe to call multiple times.
    """
    updates = {"$set": {"google_sub": google_sub, "linked_at": utcnow()}}
    r1 = await db.premium_users.update_many({"device_id": device_id}, updates)
    r2 = await db.devices.update_many({"device_id": device_id}, updates)
    r3 = await db.lock_sessions.update_many({"device_id": device_id}, updates)
    r4 = await db.focus_stats.update_many({"device_id": device_id}, updates) \
        if hasattr(db, "focus_stats") else None
    return {
        "premium_users": r1.modified_count,
        "devices": r2.modified_count,
        "lock_sessions": r3.modified_count,
        "focus_stats": (r4.modified_count if r4 else 0),
    }


@api_router.post("/auth/google")
async def auth_google(body: GoogleAuthIn):
    if not GOOGLE_WEB_CLIENT_ID:
        raise HTTPException(500, "GOOGLE_WEB_CLIENT_ID not configured on server")
    if not IRONLOCK_JWT_SECRET or IRONLOCK_JWT_SECRET.startswith("change-me"):
        raise HTTPException(500, "IRONLOCK_JWT_SECRET not configured on server")

    # 1. Verify the ID token against Google's JWKS.
    try:
        info = _google_id_token.verify_oauth2_token(
            body.id_token,
            _google_requests.Request(),
            GOOGLE_WEB_CLIENT_ID,
        )
    except ValueError as e:
        raise HTTPException(401, f"Invalid Google ID token: {e}")

    if info.get("iss") not in ("accounts.google.com", "https://accounts.google.com"):
        raise HTTPException(401, "Invalid token issuer")

    google_sub = info.get("sub")
    if not google_sub:
        raise HTTPException(401, "Token missing sub claim")
    email = info.get("email")
    name = info.get("name")
    picture = info.get("picture")
    now = utcnow()

    # 2. Upsert user record.
    existing = await db.users.find_one({"google_sub": google_sub}, {"_id": 0})
    if existing:
        await db.users.update_one(
            {"google_sub": google_sub},
            {"$set": {
                "email": email, "name": name, "picture": picture,
                "last_login_at": now, "updated_at": now,
            },
             "$addToSet": {"device_ids": body.device_id} if body.device_id else {}},
        )
        user_id = existing["id"]
    else:
        user_id = str(uuid.uuid4())
        await db.users.insert_one({
            "id": user_id,
            "google_sub": google_sub,
            "email": email,
            "name": name,
            "picture": picture,
            "device_ids": [body.device_id] if body.device_id else [],
            "created_at": now,
            "updated_at": now,
            "last_login_at": now,
        })

    # 3. Migrate anonymous device data to this user (idempotent).
    migration_summary = {}
    if body.device_id:
        migration_summary = await _migrate_device_to_user(body.device_id, google_sub)

    # 4. Issue our own JWT session token.
    session_token = _issue_session_jwt(google_sub, user_id)

    return {
        "access_token": session_token,
        "token_type": "bearer",
        "user": {
            "id": user_id,
            "google_sub": google_sub,
            "email": email,
            "name": name,
            "picture": picture,
        },
        "migration": migration_summary,
    }


@api_router.post("/auth/apple")
async def auth_apple(body: AppleAuthIn):
    """Verify a Sign in with Apple identity token and issue an IronLock session.

    The identity token is a JWT signed by Apple; we validate it against Apple's
    JWKS (RS256), checking audience (our bundle id / Expo Go) and issuer. The
    client CANNOT forge it. Users are keyed "apple:<sub>" to reuse the existing
    google_sub user model, so premium status / device migration work unchanged.
    """
    if not IRONLOCK_JWT_SECRET or IRONLOCK_JWT_SECRET.startswith("change-me"):
        raise HTTPException(500, "IRONLOCK_JWT_SECRET not configured on server")
    if not APPLE_AUDIENCES:
        raise HTTPException(500, "APPLE_AUDIENCES not configured on server")

    try:
        signing_key = _get_apple_jwks().get_signing_key_from_jwt(body.identity_token)
        claims = _jwt.decode(
            body.identity_token,
            signing_key.key,
            algorithms=["RS256"],
            audience=APPLE_AUDIENCES,
            issuer=APPLE_ISSUER,
        )
    except Exception as e:
        raise HTTPException(401, f"Invalid Apple identity token: {e}")

    apple_sub = claims.get("sub")
    if not apple_sub:
        raise HTTPException(401, "Apple token missing subject")
    user_sub = _apple_sub(apple_sub)

    # Apple only returns email in the token on the first authorization; after
    # that the client forwards what it cached (if anything).
    email = claims.get("email") or (body.email or None)
    name = (body.full_name or "").strip() or None

    now = utcnow()
    existing = await db.users.find_one({"google_sub": user_sub}, {"_id": 0})
    if existing:
        set_fields = {
            "last_login_at": now,
            "updated_at": now,
            "auth_provider": "apple",
            "apple_sub": apple_sub,
        }
        # Never overwrite a saved email/name with a later null.
        if email and not existing.get("email"):
            set_fields["email"] = email
        if name and not existing.get("name"):
            set_fields["name"] = name
        update_ops: Dict[str, Any] = {"$set": set_fields}
        if body.device_id:
            update_ops["$addToSet"] = {"device_ids": body.device_id}
        await db.users.update_one({"google_sub": user_sub}, update_ops)
        user_id = existing["id"]
        email = existing.get("email") or email
        name = existing.get("name") or name
    else:
        user_id = str(uuid.uuid4())
        await db.users.insert_one({
            "id": user_id,
            "google_sub": user_sub,
            "apple_sub": apple_sub,
            "auth_provider": "apple",
            "email": email,
            "name": name,
            "picture": None,
            "device_ids": [body.device_id] if body.device_id else [],
            "created_at": now,
            "updated_at": now,
            "last_login_at": now,
        })

    migration_summary: Dict[str, int] = {}
    if body.device_id:
        migration_summary = await _migrate_device_to_user(body.device_id, user_sub)

    # Exchange the one-time authorization code for a refresh_token and store it
    # so account deletion can revoke the Apple grant (best-effort; never blocks
    # sign-in). Apple only returns the code on the first authorization.
    if body.authorization_code:
        refresh_token = await _apple_exchange_code(body.authorization_code)
        if refresh_token:
            await db.users.update_one(
                {"google_sub": user_sub},
                {"$set": {"apple_refresh_token": refresh_token}},
            )

    session_token = _issue_session_jwt(user_sub, user_id)

    return {
        "access_token": session_token,
        "token_type": "bearer",
        "user": {
            "id": user_id,
            "google_sub": user_sub,
            "email": email,
            "name": name,
            "picture": None,
            "auth_provider": "apple",
        },
        "migration": migration_summary,
    }


# =============================================================================
# FIREBASE PHONE AUTH — India-only (+91) SMS OTP sign-in
# =============================================================================
# Flow (client-side, using @react-native-firebase/auth):
#   1. User taps "Sign in with Phone" (only visible when SIM/device region=IN)
#   2. App: `auth().signInWithPhoneNumber("+91XXXXXXXXXX")` — Firebase sends SMS
#   3. User enters the 6-digit code
#   4. App: `confirmation.confirm(code)` → signed in on Firebase's side
#   5. App: `user.getIdToken()` → JWT signed by Firebase
#   6. App POSTs {firebase_id_token, device_id} to this endpoint
#   7. Server verifies token via firebase-admin, enforces +91 prefix,
#      upserts users collection, issues our own HS256 session JWT.
#
# Why +91 gate on the server (belt-and-suspenders, alongside the client
# region gate): a jailbroken/modified client could bypass the UI check
# but cannot forge a Firebase ID token — Firebase itself signed it and
# the phone number in the token is what Firebase saw at OTP time.
# =============================================================================
from firebase_admin import auth as _firebase_auth
from services import push as _fb_push  # ensures firebase_admin.initialize_app() ran


class PhoneAuthIn(BaseModel):
    firebase_id_token: str
    device_id: Optional[str] = None


async def _migrate_device_to_phone_user(device_id: str, firebase_uid: str, phone_number: str) -> Dict[str, int]:
    """Same shape as `_migrate_device_to_user` but stamps phone-user
    identifiers instead of `google_sub`. Kept as a separate helper so
    the two auth flows don't step on each other's fields."""
    updates = {"$set": {
        "firebase_uid": firebase_uid,
        "phone_number": phone_number,
        "linked_at": utcnow(),
    }}
    r1 = await db.premium_users.update_many({"device_id": device_id}, updates)
    r2 = await db.devices.update_many({"device_id": device_id}, updates)
    r3 = await db.lock_sessions.update_many({"device_id": device_id}, updates)
    return {
        "premium_users": r1.modified_count,
        "devices": r2.modified_count,
        "lock_sessions": r3.modified_count,
    }


@api_router.post("/auth/phone/verify")
async def auth_phone_verify(body: PhoneAuthIn):
    """Verify a Firebase Phone Auth ID token and issue an IronLock session.

    The ID token is signed by Firebase itself — the client CANNOT forge
    a phone_number claim. Firebase writes the exact E.164 number that
    was verified via SMS into the token; we just read it out.
    """
    if not _fb_push.is_available():
        # push.py holds the shared firebase_admin init; if it failed at boot,
        # verify_id_token will also fail. Surface a clean 5xx.
        raise HTTPException(503, "Firebase Admin SDK not initialized on server")
    if not IRONLOCK_JWT_SECRET or IRONLOCK_JWT_SECRET.startswith("change-me"):
        raise HTTPException(500, "IRONLOCK_JWT_SECRET not configured on server")

    # 1. Verify token — auth.verify_id_token also checks signature,
    #    expiry, issuer, and audience. Raises ValueError on any failure.
    try:
        decoded = _firebase_auth.verify_id_token(body.firebase_id_token, check_revoked=False)
    except Exception as e:
        # firebase_admin raises a mix of AuthError subclasses; surface as 401.
        raise HTTPException(401, f"Invalid Firebase ID token: {e}")

    firebase_uid: Optional[str] = decoded.get("uid") or decoded.get("user_id")
    phone_number: Optional[str] = decoded.get("phone_number")
    if not firebase_uid:
        raise HTTPException(401, "Token missing uid claim")
    if not phone_number:
        # Only phone-signin tokens have `phone_number`. A Google or
        # anonymous Firebase token would land here — refuse.
        raise HTTPException(400, "Not a phone-verified token (missing phone_number)")

    # 2. INDIA-ONLY GATE (server-side enforcement).
    # E.164 rule: numbers always start with +, then country code.
    # +91 = India. This blocks anyone bypassing the client-side region
    # check via a modified build or a rooted device.
    if not phone_number.startswith("+91"):
        logger.warning(
            "phone_verify.rejected_non_indian phone=%s uid=%s",
            phone_number, firebase_uid,
        )
        raise HTTPException(
            403,
            "Phone sign-in is currently available for Indian (+91) numbers only.",
        )

    now = utcnow()

    # 3. Upsert user record — keyed by firebase_uid (stable across
    # re-installs) with phone_number as the human-readable handle.
    existing = await db.users.find_one({"firebase_uid": firebase_uid}, {"_id": 0})
    if existing:
        update_ops: Dict[str, Any] = {
            "$set": {
                "phone_number": phone_number,
                "last_login_at": now,
                "updated_at": now,
            },
        }
        if body.device_id:
            update_ops["$addToSet"] = {"device_ids": body.device_id}
        await db.users.update_one({"firebase_uid": firebase_uid}, update_ops)
        user_id = existing["id"]
    else:
        user_id = str(uuid.uuid4())
        await db.users.insert_one({
            "id": user_id,
            "firebase_uid": firebase_uid,
            "phone_number": phone_number,
            "auth_method": "phone",
            "device_ids": [body.device_id] if body.device_id else [],
            "created_at": now,
            "updated_at": now,
            "last_login_at": now,
        })

    # 4. Migrate anonymous device data → this user (idempotent).
    migration_summary: Dict[str, int] = {}
    if body.device_id:
        migration_summary = await _migrate_device_to_phone_user(
            body.device_id, firebase_uid, phone_number,
        )

    # 5. Issue our own JWT. `sub` claim carries the firebase_uid so the
    # rest of the auth middleware (which just checks `sub`) works
    # unchanged. Reuse the existing helper — it doesn't care whether
    # sub is a Google sub or a Firebase uid.
    session_token = _issue_session_jwt(firebase_uid, user_id)

    return {
        "access_token": session_token,
        "token_type": "bearer",
        "user": {
            "id": user_id,
            "firebase_uid": firebase_uid,
            "phone_number": phone_number,
            "auth_method": "phone",
        },
        "migration": migration_summary,
    }


# =============================================================================
# EMAIL OTP SIGN-IN (Emergent Resend)
# =============================================================================
# Flow:
#   1. App POSTs {email, device_id?} to /api/auth/email/request-otp
#   2. We rate-limit (60s cooldown per email, max 5 requests / hour),
#      generate a fresh 6-digit code, HASH it, store {email, otp_hash,
#      expires_at, attempts} in `email_otps` (single active doc per email).
#   3. Email is sent through the Emergent Resend proxy via services/email_otp.py
#      (all G1-G4 guardrails enforced there).
#   4. App POSTs {email, otp, device_id?} to /api/auth/email/verify-otp
#   5. We verify hash + expiry + attempt count, upsert users doc keyed by
#      `email_sub` = "email:<lowercase_email>", migrate anonymous device
#      data to that user_sub, issue our HS256 session JWT (30 days).
#
# NOTE ON USER_SUB: For email-only users we store `google_sub = "email:<email>"`
# on the users doc AND on migrated collection docs. This keeps the codebase's
# existing google_sub-keyed queries (users, premium_users, devices, etc.)
# working unchanged. Google subs are all-digit strings; the "email:" prefix
# is a safe namespace collision-free marker.
# =============================================================================
import hashlib as _hashlib
import secrets as _secrets
import re as _re

# Timing knobs — safe defaults, tunable via env if we hit abuse.
_OTP_TTL_SECONDS = 10 * 60          # 10 minutes
_OTP_COOLDOWN_SECONDS = 60           # anti-abuse: wait 60s between requests
_OTP_MAX_REQUESTS_PER_HOUR = 5       # per email
_OTP_MAX_ATTEMPTS = 5                # per issued OTP

_EMAIL_RE = _re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _normalize_email(raw: str) -> str:
    """Lowercase + trim. Downstream email_sub is deterministic so users can
    sign in from any device with the same email string."""
    return (raw or "").strip().lower()


def _email_sub(email_norm: str) -> str:
    """Namespaced subject for email-only users. Kept short and stable."""
    return f"email:{email_norm}"


def _hash_otp(otp_code: str, email_norm: str) -> str:
    """SHA-256(otp | email | server_secret). We never store the raw OTP."""
    salt = IRONLOCK_JWT_SECRET or "ironlock-otp-salt"
    return _hashlib.sha256(f"{otp_code}|{email_norm}|{salt}".encode()).hexdigest()


class EmailOtpRequestIn(BaseModel):
    email: str
    device_id: Optional[str] = None


class EmailOtpVerifyIn(BaseModel):
    email: str
    otp: str
    device_id: Optional[str] = None


@api_router.post("/auth/email/request-otp")
async def auth_email_request_otp(body: EmailOtpRequestIn):
    email = _normalize_email(body.email)
    if not _EMAIL_RE.match(email) or len(email) > 254:
        raise HTTPException(400, "Please enter a valid email address")
    if not IRONLOCK_JWT_SECRET or IRONLOCK_JWT_SECRET.startswith("change-me"):
        raise HTTPException(500, "IRONLOCK_JWT_SECRET not configured on server")

    now = utcnow()
    doc = await db.email_otps.find_one({"email": email}, {"_id": 0})

    # 60s cooldown between requests (soft-limit abuse).
    if doc and doc.get("last_sent_at"):
        last = doc["last_sent_at"]
        if isinstance(last, datetime) and last.tzinfo is None:
            last = last.replace(tzinfo=timezone.utc)
        cooldown_left = _OTP_COOLDOWN_SECONDS - int((now - last).total_seconds())
        if cooldown_left > 0:
            raise HTTPException(429, f"Please wait {cooldown_left}s before requesting a new code")

    # Sliding hourly cap.
    if doc and (doc.get("hourly_window_started_at") or None):
        hstart = doc["hourly_window_started_at"]
        if isinstance(hstart, datetime) and hstart.tzinfo is None:
            hstart = hstart.replace(tzinfo=timezone.utc)
        if (now - hstart) < timedelta(hours=1):
            if int(doc.get("hourly_sent", 0)) >= _OTP_MAX_REQUESTS_PER_HOUR:
                raise HTTPException(429, "Too many codes sent. Try again in 1 hour.")
        else:
            # window has rolled over
            doc = {**doc, "hourly_window_started_at": now, "hourly_sent": 0}

    # Fresh 6-digit code (secrets.randbelow avoids modulo bias).
    otp_code = f"{_secrets.randbelow(1_000_000):06d}"
    otp_hash = _hash_otp(otp_code, email)

    hourly_started = doc.get("hourly_window_started_at") if doc else None
    if not hourly_started:
        hourly_started = now
    hourly_sent = int(doc.get("hourly_sent", 0)) + 1 if doc else 1

    await db.email_otps.update_one(
        {"email": email},
        {"$set": {
            "email": email,
            "otp_hash": otp_hash,
            "expires_at": now + timedelta(seconds=_OTP_TTL_SECONDS),
            "attempts": 0,
            "last_sent_at": now,
            "hourly_window_started_at": hourly_started,
            "hourly_sent": hourly_sent,
            "device_id_hint": body.device_id,
            "updated_at": now,
        }, "$setOnInsert": {"created_at": now}},
        upsert=True,
    )

    # Send via Emergent Resend. If EMERGENT_EMAIL_KEY is unset this silently
    # returns None (dev preview) — the OTP is still valid in Mongo.
    try:
        await _send_login_otp(email, otp_code)
    except HTTPException:
        # Bubble up transport failures so the client can retry cleanly.
        raise
    except Exception as e:
        logger.error("[otp] send failed: %s", e)
        raise HTTPException(502, "Failed to send verification code. Please try again.")

    return {
        "ok": True,
        "email": email,
        "expires_in": _OTP_TTL_SECONDS,
        "cooldown_sec": _OTP_COOLDOWN_SECONDS,
    }


@api_router.post("/auth/email/verify-otp")
async def auth_email_verify_otp(body: EmailOtpVerifyIn):
    email = _normalize_email(body.email)
    if not _EMAIL_RE.match(email):
        raise HTTPException(400, "Invalid email")
    otp_code = (body.otp or "").strip()
    if not otp_code.isdigit() or len(otp_code) != 6:
        raise HTTPException(400, "Enter the 6-digit code")
    if not IRONLOCK_JWT_SECRET or IRONLOCK_JWT_SECRET.startswith("change-me"):
        raise HTTPException(500, "IRONLOCK_JWT_SECRET not configured on server")

    doc = await db.email_otps.find_one({"email": email})
    if not doc:
        raise HTTPException(400, "No active code for this email. Request a new one.")

    # Attempts cap (defense against brute-force).
    attempts = int(doc.get("attempts", 0))
    if attempts >= _OTP_MAX_ATTEMPTS:
        await db.email_otps.delete_one({"email": email})
        raise HTTPException(429, "Too many failed attempts. Request a new code.")

    # Expiry.
    exp = doc.get("expires_at")
    if isinstance(exp, datetime) and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if not exp or exp < utcnow():
        await db.email_otps.delete_one({"email": email})
        raise HTTPException(400, "This code has expired. Request a new one.")

    if _hash_otp(otp_code, email) != doc.get("otp_hash"):
        await db.email_otps.update_one({"email": email}, {"$inc": {"attempts": 1}})
        remaining = max(0, _OTP_MAX_ATTEMPTS - (attempts + 1))
        raise HTTPException(400, f"Incorrect code. {remaining} attempts left.")

    # Success — burn the OTP so it can never be replayed.
    await db.email_otps.delete_one({"email": email})

    now = utcnow()
    user_sub = _email_sub(email)

    # Upsert users doc. If the same email had earlier linked via
    # /account/link → we may already have a users row; we keep its id.
    existing = await db.users.find_one({"google_sub": user_sub}, {"_id": 0})
    if existing:
        await db.users.update_one(
            {"google_sub": user_sub},
            {"$set": {
                "email": email,
                "last_login_at": now,
                "updated_at": now,
                "auth_provider": "email",
            },
             "$addToSet": {"device_ids": body.device_id} if body.device_id else {}},
        )
        user_id = existing["id"]
    else:
        user_id = str(uuid.uuid4())
        await db.users.insert_one({
            "id": user_id,
            "google_sub": user_sub,
            "auth_provider": "email",
            "email": email,
            "name": None,
            "picture": None,
            "device_ids": [body.device_id] if body.device_id else [],
            "created_at": now,
            "updated_at": now,
            "last_login_at": now,
        })

    # Merge anonymous device data (idempotent).
    migration_summary: Dict[str, int] = {}
    if body.device_id:
        migration_summary = await _migrate_device_to_user(body.device_id, user_sub)

    session_token = _issue_session_jwt(user_sub, user_id)

    return {
        "access_token": session_token,
        "token_type": "bearer",
        "user": {
            "id": user_id,
            "google_sub": user_sub,
            "email": email,
            "name": None,
            "picture": None,
            "auth_provider": "email",
        },
        "migration": migration_summary,
    }




# -------- Auth dependency (for protected endpoints) --------
async def get_current_user_optional(
    authorization: Optional[str] = Header(default=None),
) -> Optional[Dict[str, Any]]:
    """Returns the authenticated user dict or None. Endpoints that ACCEPT
    but don't REQUIRE auth (e.g. hybrid device+auth endpoints) use this."""
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    token = authorization.split(" ", 1)[1].strip()
    if not IRONLOCK_JWT_SECRET or IRONLOCK_JWT_SECRET.startswith("change-me"):
        return None
    try:
        payload = _jwt.decode(
            token,
            IRONLOCK_JWT_SECRET,
            algorithms=[JWT_ALGO],
            audience=JWT_AUDIENCE,
            issuer=JWT_ISSUER,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
    except _jwt.ExpiredSignatureError:
        raise HTTPException(401, "Session expired")
    except _jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid session token")
    google_sub = payload.get("sub")
    if not google_sub:
        return None
    user = await db.users.find_one({"google_sub": google_sub}, {"_id": 0})
    return user


async def get_current_user(
    authorization: Optional[str] = Header(default=None),
) -> Dict[str, Any]:
    user = await get_current_user_optional(authorization)
    if not user:
        raise HTTPException(401, "Authentication required")
    return user


# =============================================================================
# DEVICE-SCOPED SESSION TOKENS (SEC-002 hardening)
# =============================================================================
# Anonymous UUID-first flow: on /devices/register we mint a HS256 JWT that
# binds a specific device_id to a bearer token. Every device-scoped endpoint
# then requires the caller to present either:
#   (a) a device JWT whose `sub` == device_id, OR
#   (b) a Google user JWT whose linked user owns device_id (via users.device_ids).
# =============================================================================
DEVICE_JWT_TTL_DAYS = int(os.environ.get("DEVICE_JWT_TTL_DAYS", "365"))
ALLOW_LEGACY_DEVICES = os.environ.get("IRONLOCK_ALLOW_LEGACY_DEVICES", "false").lower() == "true"

# --- Server-side hard-paywall enforcement (SEC-003) ---
# When true, /lock/start and /lock/extend require an active premium
# subscription/lifetime purchase. Blocks deep-link + modified-client bypasses.
# Currently defaults to false for rollout compatibility with pre-hardening
# clients + existing test suites. MUST flip to true before Play Store launch;
# the startup banner will warn while this remains false.
ENFORCE_PREMIUM_SERVER_SIDE = os.environ.get("IRONLOCK_ENFORCE_PREMIUM", "false").lower() == "true"


def _issue_device_jwt(device_id: str) -> str:
    now = utcnow()
    payload = {
        "sub": device_id,
        "typ": "device",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(days=DEVICE_JWT_TTL_DAYS)).timestamp()),
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
    }
    return _jwt.encode(payload, IRONLOCK_JWT_SECRET, algorithm=JWT_ALGO)


def _decode_bearer(authorization: Optional[str]) -> Optional[Dict[str, Any]]:
    """Decode a Bearer JWT (device or user typ). Returns payload or None if header
    is missing/empty. Raises 401 on invalid/expired/wrong-audience token."""
    if not authorization or not authorization.lower().startswith("bearer "):
        return None
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        return None
    if not IRONLOCK_JWT_SECRET:
        return None
    try:
        # audience + issuer are enforced by PyJWT here — protects against a
        # token signed for a different service on the same secret.
        return _jwt.decode(
            token,
            IRONLOCK_JWT_SECRET,
            algorithms=[JWT_ALGO],
            audience=JWT_AUDIENCE,
            issuer=JWT_ISSUER,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
    except _jwt.ExpiredSignatureError:
        raise HTTPException(401, "Session expired")
    except _jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid session token")


async def require_device_owner(
    device_id: str,
    authorization: Optional[str],
) -> Dict[str, Any]:
    """Enforce that the caller owns `device_id`. Returns a small dict with the
    resolved context. Raises 401/403 otherwise.
    Ordering:
      1. If Bearer token present, validate it (device or user typ).
      2. If ALLOW_LEGACY_DEVICES=true and no token, permit with a warning
         (temporary migration window — MUST be false in production).
    """
    payload = _decode_bearer(authorization)
    if payload:
        typ = payload.get("typ")
        if typ == "device":
            if payload.get("sub") == device_id:
                return {"device_id": device_id, "auth": "device"}
            raise HTTPException(403, "Device token does not match device_id")
        if typ == "user":
            google_sub = payload.get("sub")
            if google_sub:
                user = await db.users.find_one(
                    {"google_sub": google_sub, "device_ids": device_id},
                    {"_id": 0},
                )
                if user:
                    return {"device_id": device_id, "auth": "user", "user": user}
                raise HTTPException(403, "Device is not linked to your account")
        raise HTTPException(401, "Unrecognized token type")
    if ALLOW_LEGACY_DEVICES:
        logger.warning(
            "LEGACY device call for %s... (no auth token) — flip "
            "IRONLOCK_ALLOW_LEGACY_DEVICES=false before Play Store launch",
            device_id[:8],
        )
        return {"device_id": device_id, "auth": "legacy"}
    raise HTTPException(401, "Authentication required for this device")


# Status values that grant access to premium-gated features.
_PREMIUM_ACTIVE_STATUSES = {"active", "lifetime", "grace"}

# "Trial" is a first-timer full-premium pass granted the moment the user
# picks their intent in onboarding (or hits Skip). It lasts
# TRIAL_DURATION_DAYS (default 30) — a fixed-window trial that the standard
# time-based expiry check in `_is_device_premium` downgrades automatically
# once `current_period_end` passes. No per-lock consumption; the timer
# runs regardless of usage.
TRIAL_DURATION_DAYS = int(os.environ.get("IRONLOCK_TRIAL_DURATION_DAYS", "30"))


# --- Server-side Soft/Hard Lock enforcement (P1 — freemium gating) ---
# Free-tier users are capped at SOFT_LOCK_MAX_SECONDS per lock session.
# Beyond that, they need either (a) an active premium subscription or
# (b) enough `hard_lock_credit_seconds` earned via rewarded ads.
# ENFORCE_SOFT_LOCK defaults to false during rollout so existing free
# users on live builds aren't suddenly rate-limited. Flip to true at
# Play Store launch.
ENFORCE_SOFT_LOCK = os.environ.get("IRONLOCK_ENFORCE_SOFT_LOCK", "false").lower() == "true"
SOFT_LOCK_MAX_SECONDS = int(os.environ.get("IRONLOCK_SOFT_LOCK_MAX_SECONDS", "3600"))


async def _is_device_premium(device_id: str) -> bool:
    """Non-raising premium check. Mirrors require_active_premium's logic
    but never throws — used by the soft-lock gate + entitlements endpoint."""
    doc = await db.premium_users.find_one(
        {"device_id": device_id},
        {"_id": 0, "tier": 1, "status": 1, "current_period_end": 1},
    )
    if not doc:
        return False
    if doc.get("status") not in _PREMIUM_ACTIVE_STATUSES:
        return False
    if doc.get("tier") != "lifetime":
        cpe = doc.get("current_period_end")
        if cpe:
            if isinstance(cpe, datetime) and cpe.tzinfo is None:
                cpe = cpe.replace(tzinfo=timezone.utc)
            if cpe < utcnow():
                return False
    return True


async def enforce_lock_duration(
    device_id: str,
    requested_seconds: int,
    *,
    is_extension: bool = False,
) -> Dict[str, Any]:
    """
    Enforce the Soft/Hard Lock split for a lock-start or lock-extend
    request.
    Behavior:
      * If ENFORCE_SOFT_LOCK is false → returns {'tier': 'unenforced'} and
        the caller proceeds without any cap. Used during rollout / for
        legacy clients.
      * If the device is premium → returns {'tier': 'premium'}, no cap.
      * Otherwise (free tier): the maximum permissible session length is
        `SOFT_LOCK_MAX_SECONDS + hard_lock_credit_seconds`. Requests over
        that ceiling raise 402 with a structured `detail` so the client
        can render "Watch ad" or "Get Premium" contextually. Portion
        above SOFT_LOCK_MAX_SECONDS is consumed from the credit bank
        atomically.

    For extensions (`is_extension=True`), the requested_seconds is the
    ADDITIONAL time being added — same ceiling logic applies to the delta.
    """
    if not ENFORCE_SOFT_LOCK:
        return {"tier": "unenforced", "credits_consumed": 0}

    if await _is_device_premium(device_id):
        return {"tier": "premium", "credits_consumed": 0}

    dev = await db.devices.find_one(
        {"device_id": device_id},
        {"_id": 0, "hard_lock_credit_seconds": 1},
    ) or {}
    credits = int(dev.get("hard_lock_credit_seconds") or 0)
    # For a fresh /lock/start the free-tier baseline is SOFT_LOCK_MAX_SECONDS.
    # For an /lock/extend the baseline is 0 — the user already spent their
    # soft-lock allowance on /start, so any extension must come entirely
    # from the ad-credit bank (or premium bypasses this branch entirely).
    ceiling = credits if is_extension else SOFT_LOCK_MAX_SECONDS + credits

    if requested_seconds > ceiling:
        gap = requested_seconds - ceiling
        raise HTTPException(
            status_code=402,
            detail={
                "reason": "soft_lock_ceiling_exceeded",
                "message": (
                    f"Free tier is capped at {SOFT_LOCK_MAX_SECONDS // 60} minutes. "
                    f"Watch {(-(-gap // SOFT_LOCK_MAX_SECONDS))} more ad(s) to unlock enough time, "
                    "or upgrade to Premium for unlimited Hard Lock."
                ),
                "requested_seconds": requested_seconds,
                "ceiling_seconds": ceiling,
                "soft_lock_max_seconds": SOFT_LOCK_MAX_SECONDS,
                "hard_lock_credit_seconds": credits,
                "gap_seconds": gap,
                "is_extension": is_extension,
            },
        )

    # Credits to consume: the portion above the soft-lock baseline.
    # For extensions we treat the entire extra_seconds as consuming credit
    # (since the base soft-lock allotment was already spent on the start).
    if is_extension:
        to_consume = requested_seconds
    else:
        to_consume = max(0, requested_seconds - SOFT_LOCK_MAX_SECONDS)

    if to_consume > 0:
        # Atomic decrement — the { $gte: to_consume } guard prevents a
        # race with a concurrent request from spending the same credit.
        result = await db.devices.update_one(
            {
                "device_id": device_id,
                "hard_lock_credit_seconds": {"$gte": to_consume},
            },
            {
                "$inc": {"hard_lock_credit_seconds": -to_consume},
                "$set": {"updated_at": utcnow()},
            },
        )
        if result.modified_count != 1:
            # Credit balance changed under us — force the client to refetch.
            raise HTTPException(
                status_code=409,
                detail={
                    "reason": "credit_balance_changed",
                    "message": "Your Hard Lock credit balance was just updated. Please try again.",
                },
            )

    return {
        "tier": "free",
        "credits_consumed": to_consume,
        "credit_balance_after": max(0, credits - to_consume),
        "soft_lock_max_seconds": SOFT_LOCK_MAX_SECONDS,
    }


async def require_active_premium(device_id: str) -> Dict[str, Any]:
    """SEC-003 defense-in-depth: verify server-side that a device has an
    active subscription or lifetime purchase before allowing premium-gated
    actions (starting/extending a hard lock, etc.). Rejects with 402 so the
    client can distinguish "not paid" from "not authenticated"."""
    if not ENFORCE_PREMIUM_SERVER_SIDE:
        return {"tier": "unenforced", "status": "bypass"}
    doc = await db.premium_users.find_one(
        {"device_id": device_id},
        {"_id": 0, "tier": 1, "status": 1, "current_period_end": 1},
    )
    if not doc:
        raise HTTPException(402, "Premium subscription required")
    status_val = doc.get("status")
    if status_val not in _PREMIUM_ACTIVE_STATUSES:
        raise HTTPException(402, "Premium subscription is not active")
    # Time-based check for subscriptions (lifetime has no end date)
    if doc.get("tier") != "lifetime":
        cpe = doc.get("current_period_end")
        if cpe:
            # PyMongo returns BSON dates as offset-naive UTC. Normalize before
            # comparing to our offset-aware utcnow() to avoid TypeError.
            if isinstance(cpe, datetime) and cpe.tzinfo is None:
                cpe = cpe.replace(tzinfo=timezone.utc)
            if cpe < utcnow():
                raise HTTPException(402, "Premium subscription has expired")
    return doc


@api_router.get("/auth/me")
async def auth_me(user: Dict[str, Any] = Depends(get_current_user)):
    """Returns the current signed-in user."""
    return {
        "id": user["id"],
        "google_sub": user["google_sub"],
        "email": user.get("email"),
        "name": user.get("name"),
        "picture": user.get("picture"),
        "auth_provider": user.get("auth_provider") or (
            "apple" if (user.get("google_sub") or "").startswith("apple:")
            else "email" if (user.get("google_sub") or "").startswith("email:")
            else "google"
        ),
    }


@api_router.post("/auth/logout")
async def auth_logout(user: Dict[str, Any] = Depends(get_current_user)):
    """Server-side logout hook. For stateless JWT we just ack; client is
    responsible for wiping local session_token + calling GoogleSignin.signOut()."""
    return {"ok": True, "goodbye": user.get("email")}


# =============================================================================
# USER FEEDBACK / SUGGESTIONS
# =============================================================================
# Lightweight collector — write-only from the app, read via Admin dashboard.
# One document per submission. NO auth required (guests can submit too), but
# we DO stamp the anonymous device_id + optional user session for correlation.
# =============================================================================
_FEEDBACK_CATEGORIES = {"suggestion", "bug", "praise", "other"}
_FEEDBACK_MIN_LEN = 4
_FEEDBACK_MAX_LEN = 4000
_FEEDBACK_COOLDOWN_SECONDS = 30   # per device — cheap flood protection


class FeedbackIn(BaseModel):
    device_id: str
    category: str
    message: str
    contact_email: Optional[str] = None
    app_version: Optional[str] = None
    platform: Optional[str] = None


@api_router.post("/feedback")
async def submit_feedback(
    body: FeedbackIn,
    authorization: Optional[str] = Header(default=None),
):
    device_id = (body.device_id or "").strip()
    if not device_id:
        raise HTTPException(400, "device_id is required")

    category = (body.category or "").strip().lower()
    if category not in _FEEDBACK_CATEGORIES:
        raise HTTPException(
            400,
            f"category must be one of {sorted(_FEEDBACK_CATEGORIES)}",
        )

    message = (body.message or "").strip()
    if len(message) < _FEEDBACK_MIN_LEN:
        raise HTTPException(400, "Please share a little more detail (min 4 chars)")
    if len(message) > _FEEDBACK_MAX_LEN:
        raise HTTPException(400, f"Message too long (max {_FEEDBACK_MAX_LEN} chars)")

    contact_email = (body.contact_email or "").strip().lower() or None
    if contact_email and (not _EMAIL_RE.match(contact_email) or len(contact_email) > 254):
        raise HTTPException(400, "Invalid contact email")

    now = utcnow()

    # Cheap flood protection — one feedback per device per 30s.
    last = await db.feedback.find_one(
        {"device_id": device_id},
        {"_id": 0, "created_at": 1},
        sort=[("created_at", -1)],
    )
    if last and last.get("created_at"):
        prev = last["created_at"]
        if isinstance(prev, datetime) and prev.tzinfo is None:
            prev = prev.replace(tzinfo=timezone.utc)
        wait_left = _FEEDBACK_COOLDOWN_SECONDS - int((now - prev).total_seconds())
        if wait_left > 0:
            raise HTTPException(429, f"Slow down — try again in {wait_left}s")

    # Attach the authenticated user if the caller happens to be signed in.
    # Non-fatal on failure — anonymous submissions are still allowed.
    user_ctx: Dict[str, Any] = {}
    try:
        maybe_user = await get_current_user_optional(authorization)
        if maybe_user:
            user_ctx = {
                "user_id": maybe_user.get("id"),
                "user_google_sub": maybe_user.get("google_sub"),
                "user_email": maybe_user.get("email"),
            }
    except Exception:
        pass

    doc = {
        "id": str(uuid.uuid4()),
        "device_id": device_id,
        "category": category,
        "message": message,
        "contact_email": contact_email,
        "app_version": (body.app_version or "").strip() or None,
        "platform": (body.platform or "").strip().lower() or None,
        "status": "new",
        "created_at": now,
        **user_ctx,
    }
    await db.feedback.insert_one(doc)
    return {"ok": True, "id": doc["id"]}


@api_router.get("/server-time")
async def server_time():
    """Authoritative server time — used by client for anti-cheat verification."""
    now = utcnow()
    return {"server_time": iso(now), "epoch_ms": int(now.timestamp() * 1000)}


# =============================================================================
# APP VERSION GATE — Force-update mechanism
# =============================================================================
# Config is stored in a single doc `app_config` with _id="version_gate":
#   {
#     _id: "version_gate",
#     android: { min_version: "1.0.0", latest_version: "1.0.0",
#                update_url: null, message: null },
#     ios:     { min_version: "1.0.0", latest_version: "1.0.0",
#                update_url: null, message: null }
#   }
# To force an update, bump min_version in the doc (via Mongo shell / admin
# tool). App on cold start / foreground calls this endpoint and compares
# its own semver against `min_version` (hard block) and `latest_version`
# (soft nudge). update_url is a per-platform override — if null we fall
# back to a default (Play Store / App Store deeplink).
_DEFAULT_ANDROID_STORE_URL = f"https://play.google.com/store/apps/details?id={GOOGLE_PLAY_PACKAGE_NAME}"
_DEFAULT_IOS_STORE_URL = "https://apps.apple.com/app/id0000000000"  # replace when you publish

def _parse_semver(v: str) -> tuple[int, int, int]:
    """Best-effort semver parse. Missing components → 0. Non-numeric → 0."""
    if not v or not isinstance(v, str):
        return (0, 0, 0)
    # Strip any trailing "-beta.1" / "+build.42" style annotations.
    core = v.split("-", 1)[0].split("+", 1)[0]
    parts = core.split(".")
    out: List[int] = []
    for i in range(3):
        try:
            out.append(int(parts[i]) if i < len(parts) else 0)
        except (ValueError, TypeError):
            out.append(0)
    return (out[0], out[1], out[2])


def _cmp_semver(a: str, b: str) -> int:
    """Returns -1 if a<b, 0 if equal, 1 if a>b."""
    ta, tb = _parse_semver(a), _parse_semver(b)
    if ta < tb: return -1
    if ta > tb: return 1
    return 0


async def _get_version_gate_config() -> dict:
    doc = await db.app_config.find_one({"_id": "version_gate"}, {"_id": 0}) or {}
    # Ensure both platform blocks are present with safe defaults.
    for platform in ("android", "ios"):
        if platform not in doc or not isinstance(doc[platform], dict):
            doc[platform] = {}
        doc[platform].setdefault("min_version", "1.0.0")
        doc[platform].setdefault("latest_version", "1.0.0")
        doc[platform].setdefault("update_url", None)
        doc[platform].setdefault("message", None)
    return doc


@api_router.get("/app-version-gate")
async def app_version_gate(platform: str, version: str):
    """
    Returns whether the caller's app version is:
      - blocked   → below min_version (hard update required)
      - outdated  → below latest_version (soft nudge, dismissible)
      - current   → up-to-date
    Never throws for unknown platforms — treats them as "current" so we
    never accidentally brick web / dev clients.
    """
    platform = (platform or "").lower()
    if platform not in ("android", "ios"):
        return {
            "status": "current",
            "min_version": version,
            "latest_version": version,
            "update_url": None,
            "message": None,
            "current_version": version,
        }
    cfg = await _get_version_gate_config()
    pcfg = cfg[platform]
    min_v = str(pcfg["min_version"])
    latest_v = str(pcfg["latest_version"])
    update_url = pcfg.get("update_url") or (
        _DEFAULT_ANDROID_STORE_URL if platform == "android" else _DEFAULT_IOS_STORE_URL
    )
    if _cmp_semver(version, min_v) < 0:
        status = "blocked"
    elif _cmp_semver(version, latest_v) < 0:
        status = "outdated"
    else:
        status = "current"
    return {
        "status": status,
        "min_version": min_v,
        "latest_version": latest_v,
        "update_url": update_url,
        "message": pcfg.get("message"),
        "current_version": version,
    }


# =============================================================================
# ADMIN DASHBOARD
# =============================================================================
# Auth model: any authenticated user (Google-signed-in) whose email is on the
# ADMIN_EMAILS allowlist in .env can call these endpoints. On the frontend,
# the admin row in Settings is hidden unless /api/admin/whoami returns
# {is_admin: true}. Endpoints themselves also enforce the check server-side.
async def require_admin(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
    """FastAPI dependency — 403s any non-admin request."""
    if not _is_admin(user):
        raise HTTPException(403, "Admin access required")
    return user


@api_router.get("/admin/whoami")
async def admin_whoami(user: Optional[Dict[str, Any]] = Depends(get_current_user_optional)):
    """Frontend uses this to decide whether to render the admin UI at all.
    Returns is_admin=false for anonymous / non-admin users (no 401)."""
    return {
        "is_admin": _is_admin(user),
        "email": user.get("email") if user else None,
    }


@api_router.get("/admin/version-gate")
async def admin_get_version_gate(_: Dict[str, Any] = Depends(require_admin)):
    """Returns the FULL version-gate config (both platforms)."""
    cfg = await _get_version_gate_config()
    return cfg


class AdminVersionGatePayload(BaseModel):
    """Partial update — send only the platforms you want to change.
    Any field left as None is preserved from the existing config."""
    android_min_version: Optional[str] = None
    android_latest_version: Optional[str] = None
    android_update_url: Optional[str] = None
    android_message: Optional[str] = None
    ios_min_version: Optional[str] = None
    ios_latest_version: Optional[str] = None
    ios_update_url: Optional[str] = None
    ios_message: Optional[str] = None


@api_router.post("/admin/version-gate")
async def admin_set_version_gate(
    payload: AdminVersionGatePayload,
    admin: Dict[str, Any] = Depends(require_admin),
):
    """Update the version gate. Only fields the admin explicitly sends are
    modified — omitted fields preserve the existing value. Semver values
    are validated (any garbage → 400 to protect users from getting stuck)."""
    def _validate_semver(v: Optional[str], label: str) -> None:
        if v is None:
            return
        if not isinstance(v, str) or not v.strip():
            raise HTTPException(400, f"{label} must be a non-empty string")
        parsed = _parse_semver(v)
        if parsed == (0, 0, 0) and v.strip() not in ("0.0.0",):
            raise HTTPException(400, f"{label} must be a valid semver (e.g. 1.2.3)")

    _validate_semver(payload.android_min_version, "android_min_version")
    _validate_semver(payload.android_latest_version, "android_latest_version")
    _validate_semver(payload.ios_min_version, "ios_min_version")
    _validate_semver(payload.ios_latest_version, "ios_latest_version")

    # Sanity check: min_version must be ≤ latest_version. Reject upside-down
    # configs before they lock everyone out.
    def _check_ordering(min_v: Optional[str], latest_v: Optional[str], label: str) -> None:
        if min_v and latest_v and _cmp_semver(min_v, latest_v) > 0:
            raise HTTPException(400, f"{label}: min_version cannot be greater than latest_version")

    # Merge with existing config so we can validate the FINAL doc, not just deltas.
    current = await _get_version_gate_config()
    merged = {
        "android": dict(current.get("android", {})),
        "ios": dict(current.get("ios", {})),
    }
    if payload.android_min_version is not None: merged["android"]["min_version"] = payload.android_min_version
    if payload.android_latest_version is not None: merged["android"]["latest_version"] = payload.android_latest_version
    if payload.android_update_url is not None: merged["android"]["update_url"] = payload.android_update_url or None
    if payload.android_message is not None: merged["android"]["message"] = payload.android_message or None
    if payload.ios_min_version is not None: merged["ios"]["min_version"] = payload.ios_min_version
    if payload.ios_latest_version is not None: merged["ios"]["latest_version"] = payload.ios_latest_version
    if payload.ios_update_url is not None: merged["ios"]["update_url"] = payload.ios_update_url or None
    if payload.ios_message is not None: merged["ios"]["message"] = payload.ios_message or None

    _check_ordering(merged["android"].get("min_version"), merged["android"].get("latest_version"), "android")
    _check_ordering(merged["ios"].get("min_version"), merged["ios"].get("latest_version"), "ios")

    await db.app_config.update_one(
        {"_id": "version_gate"},
        {"$set": {
            "android": merged["android"],
            "ios": merged["ios"],
            "updated_at": utcnow(),
            "updated_by": admin.get("email"),
        }},
        upsert=True,
    )

    logging.info(
        "admin.version_gate updated by %s → android=%s ios=%s",
        admin.get("email"),
        merged["android"],
        merged["ios"],
    )
    return {"ok": True, "config": merged, "updated_by": admin.get("email")}


# =============================================================================
# ADMIN — BROADCAST PUSH NOTIFICATIONS
# =============================================================================
# Fan-out a single push notification to every device with a valid FCM token.
# Uses the existing `send_multicast` service which handles FCM's 500-token
# per-call limit + surfaces unregistered tokens for pruning. Invalid tokens
# are cleaned up server-side so a future broadcast doesn't hit them again.
#
# Rate limit: one broadcast every RATE_LIMIT_SECONDS (default 60s) per admin
# — hard-coded in-memory guard sufficient for a single-tenant admin surface.

class AdminBroadcastPayload(BaseModel):
    title: str
    body: str
    deeplink: Optional[str] = None  # e.g. "ironlock://open/stats"
    dry_run: bool = False  # if true, return the audience count only — do NOT send


_LAST_BROADCAST_AT: Dict[str, datetime] = {}
_BROADCAST_RATE_LIMIT_SECONDS = 60


@api_router.get("/admin/broadcast-audience")
async def admin_broadcast_audience(_: Dict[str, Any] = Depends(require_admin)):
    """Preview how many devices would receive a broadcast right now.

    Counts distinct devices with a non-empty `fcm_token`. Cheap Mongo query
    so the UI can call it on every keystroke if it likes.
    """
    count = await db.devices.count_documents({
        "fcm_token": {"$exists": True, "$nin": [None, ""]},
    })
    return {"eligible_devices": count}


@api_router.post("/admin/broadcast-push")
async def admin_broadcast_push(
    payload: AdminBroadcastPayload,
    admin: Dict[str, Any] = Depends(require_admin),
):
    """Send `payload.title` / `payload.body` to every FCM-eligible device.

    Payload validation:
      * title: 1-64 chars (Android limit is ~65 for a comfy display)
      * body: 1-240 chars (fits standard notification tray without truncation)
      * deeplink: optional, must be a URL-like string
    """
    title = (payload.title or "").strip()
    body = (payload.body or "").strip()
    if not title or len(title) > 64:
        raise HTTPException(400, "title must be 1-64 chars")
    if not body or len(body) > 240:
        raise HTTPException(400, "body must be 1-240 chars")
    if payload.deeplink and len(payload.deeplink) > 256:
        raise HTTPException(400, "deeplink too long")

    # Rate limit — per-admin, in-memory.
    email = str(admin.get("email") or "unknown")
    now = utcnow()
    last = _LAST_BROADCAST_AT.get(email)
    if last and not payload.dry_run:
        delta = (now - last).total_seconds()
        if delta < _BROADCAST_RATE_LIMIT_SECONDS:
            raise HTTPException(
                429,
                detail={
                    "reason": "rate_limited",
                    "message": f"Please wait {int(_BROADCAST_RATE_LIMIT_SECONDS - delta)}s before broadcasting again.",
                    "retry_after_seconds": int(_BROADCAST_RATE_LIMIT_SECONDS - delta),
                },
            )

    # Gather the audience.
    tokens: list[str] = []
    async for doc in db.devices.find(
        {"fcm_token": {"$exists": True, "$nin": [None, ""]}},
        {"_id": 0, "fcm_token": 1},
    ):
        tok = str(doc.get("fcm_token") or "")
        if tok:
            tokens.append(tok)

    if payload.dry_run:
        return {"ok": True, "dry_run": True, "eligible_devices": len(tokens)}

    if not tokens:
        return {
            "ok": True,
            "success_count": 0,
            "failure_count": 0,
            "invalid_tokens_pruned": 0,
            "eligible_devices": 0,
            "note": "No devices have registered FCM tokens yet.",
        }

    # `push_service` is imported at module top. This local alias matches
    # the naming used by the tests + keeps monkeypatching centralized.
    push_svc = push_service
    if not push_svc.is_available():
        raise HTTPException(
            503,
            "Firebase Cloud Messaging is not configured on this environment.",
        )

    result = push_svc.send_multicast(
        tokens=tokens,
        title=title,
        body=body,
        deeplink=payload.deeplink,
        data={"campaign": "admin_broadcast"},
    )

    # Prune tokens that FCM rejected as unregistered so subsequent
    # broadcasts don't attempt to re-send to dead devices.
    pruned = 0
    if result.get("invalid_tokens"):
        prune_res = await db.devices.update_many(
            {"fcm_token": {"$in": result["invalid_tokens"]}},
            {"$unset": {"fcm_token": ""}, "$set": {"fcm_token_pruned_at": now}},
        )
        pruned = prune_res.modified_count

    # Persist an audit record so admins can see broadcast history + which
    # emails triggered what. Never contains PII beyond the admin email.
    await db.admin_broadcasts.insert_one({
        "id": str(uuid.uuid4()),
        "created_at": now,
        "sent_by": email,
        "title": title,
        "body": body,
        "deeplink": payload.deeplink,
        "eligible_devices": len(tokens),
        "success_count": result.get("success_count", 0),
        "failure_count": result.get("failure_count", 0),
        "invalid_tokens_pruned": pruned,
    })

    _LAST_BROADCAST_AT[email] = now
    logging.info(
        "admin.broadcast by %s — sent=%d fail=%d pruned=%d",
        email,
        result.get("success_count", 0),
        result.get("failure_count", 0),
        pruned,
    )

    return {
        "ok": True,
        "eligible_devices": len(tokens),
        "success_count": result.get("success_count", 0),
        "failure_count": result.get("failure_count", 0),
        "invalid_tokens_pruned": pruned,
        "sent_by": email,
    }


@api_router.get("/admin/broadcast-history")
async def admin_broadcast_history(
    limit: int = 20,
    _: Dict[str, Any] = Depends(require_admin),
):
    """Recent broadcasts (most recent first). Used by admin dashboard to
    show the last N campaigns. `limit` is clamped to 100."""
    limit = max(1, min(100, limit))
    cursor = db.admin_broadcasts.find({}, {"_id": 0}).sort("created_at", -1).limit(limit)
    items = [clean(doc) async for doc in cursor]
    return {"items": items}


# =============================================================================
# ADMIN — BUSINESS METRICS DASHBOARD
# =============================================================================
# Live subscription analytics computed from `premium_users`. All heavy work
# is done via MongoDB aggregation pipelines — no per-user Play API calls.
# Assumes the RTDN handler + purchase-verify have populated the new fields
# (`subscription_state`, `is_trial`, `trial_end`, `payment_state`, etc.).
#
# For docs missing the new fields (pre-Option-B rows), we back-compute
# `subscription_state` on the fly from legacy `status` + `tier`.

def _fallback_monthly_price_minor(tier: Optional[str], currency: str = "usd") -> int:
    """Best-effort monthly-price fallback (in currency minor units) used when
    Play API access isn't configured yet. Zero for lifetime / unknown tiers."""
    if not tier:
        return 0
    return _FALLBACK_MONTHLY_PRICE_MINOR.get(tier, {}).get(currency, 0)


# =====================================================================
# Test-device exclusion — keep the admin dashboard clean of QA/dev data.
# =====================================================================
# The founder / QA testers install the app on their own devices to test
# subscription and trial flows. Those devices otherwise show up in the
# `trials_active` / `active_paid` / `MRR` metrics and skew every dashboard
# number. The exclusion runs at metric-computation time (not at
# insertion) so we never lose the underlying premium_users row — flipping
# a device off the test list restores it to the metrics instantly.
#
# Test devices can be flagged by ANY of three identifiers:
#   1. device_id            — canonical row key
#   2. install_fingerprint  — SHA-256(ANDROID_ID + salt); survives reinstall
#   3. email                — resolved to device_ids on the fly from
#                             `users.email` / `devices.linked_email`
#
# Sources (all merged):
#   • Env vars (comma-separated):
#       IRONLOCK_TEST_DEVICE_EMAILS
#       IRONLOCK_TEST_DEVICE_IDS
#       IRONLOCK_TEST_INSTALL_FINGERPRINTS
#   • MongoDB collection `test_devices` (managed via /api/admin/test-devices)


def _split_csv_env(name: str) -> Set[str]:
    """Parse an env var like 'a@b.com, c@d.com' into a lowercased set."""
    raw = os.environ.get(name, "") or ""
    return {p.strip().lower() for p in raw.split(",") if p.strip()}


async def _resolve_test_device_exclusions() -> Dict[str, Set[str]]:
    """Return {device_ids, install_fingerprints, emails} to exclude from
    admin metrics. Merges env-var seeds with the `test_devices` collection
    and resolves emails → device_ids by scanning `users` + `devices`.

    Emitted set semantics:
      device_ids           — direct match on `premium_users.device_id`
      install_fingerprints — direct match on `premium_users.install_fingerprint`
      emails               — INFORMATIONAL only; already resolved into
                             device_ids at query time (kept for logs).
    """
    ids: Set[str] = _split_csv_env("IRONLOCK_TEST_DEVICE_IDS")
    fps: Set[str] = {v.lower() for v in _split_csv_env("IRONLOCK_TEST_INSTALL_FINGERPRINTS")}
    emails: Set[str] = _split_csv_env("IRONLOCK_TEST_DEVICE_EMAILS")

    # Merge the `test_devices` collection on top.
    try:
        async for row in db.test_devices.find({}, {"_id": 0}):
            if row.get("device_id"):
                ids.add(str(row["device_id"]).strip())
            if row.get("install_fingerprint"):
                fps.add(str(row["install_fingerprint"]).strip().lower())
            if row.get("email"):
                emails.add(str(row["email"]).strip().lower())
    except Exception as _e:  # pragma: no cover — missing collection is fine
        logger.debug("test_devices collection unavailable: %s", _e)

    # Resolve each excluded email → its linked device_id(s) so we can
    # match by device_id at the premium_users layer. Users can have
    # multiple linked devices; we grab them all.
    if emails:
        # 1. Match users.email (canonical) and users.linked_email variants
        async for u in db.users.find(
            {"$or": [
                {"email": {"$in": list(emails)}},
                {"linked_email": {"$in": list(emails)}},
            ]},
            {"_id": 0, "device_id": 1, "linked_devices": 1},
        ):
            if u.get("device_id"):
                ids.add(str(u["device_id"]).strip())
            for d in (u.get("linked_devices") or []):
                ids.add(str(d).strip())
        # 2. Match devices.linked_email
        async for d in db.devices.find(
            {"linked_email": {"$in": list(emails)}},
            {"_id": 0, "device_id": 1, "install_fingerprint": 1},
        ):
            if d.get("device_id"):
                ids.add(str(d["device_id"]).strip())
            if d.get("install_fingerprint"):
                fps.add(str(d["install_fingerprint"]).strip().lower())

    return {"device_ids": ids, "install_fingerprints": fps, "emails": emails}


def _is_test_device(doc: Dict[str, Any], excl: Dict[str, Set[str]]) -> bool:
    """True when a premium_users row should be treated as a test device
    and therefore EXCLUDED from every admin dashboard metric."""
    if (doc.get("device_id") or "").strip() in excl["device_ids"]:
        return True
    fp = (doc.get("install_fingerprint") or "").strip().lower()
    if fp and fp in excl["install_fingerprints"]:
        return True
    return False


async def _compute_business_metrics(now: datetime, currency: str = "usd") -> Dict[str, Any]:
    """Aggregate premium_users into the metrics the admin dashboard displays."""
    # Resolve test-device exclusions ONCE per call (email→device_id lookup
    # is a bit chatty, we don't want it inside the main loop).
    excl = await _resolve_test_device_exclusions()
    excluded_count = 0

    total_all = await db.premium_users.count_documents({})

    # Bucket every user into a subscription_state — on-the-fly derivation
    # so legacy rows (pre-Option-B) are still counted correctly.
    state_counts: Dict[str, int] = {s: 0 for s in _ALL_SUB_STATES}
    tier_counts: Dict[str, int] = {}
    tier_state_counts: Dict[str, Dict[str, int]] = {}
    mrr_minor = 0
    trial_end_soon = 0
    seven_days_out = now + timedelta(days=7)

    async for doc in db.premium_users.find({}, {"_id": 0}):
        # 🧪 Test-device exclusion — skip QA/dev devices before ANY
        # counting so they never appear in totals, MRR, conversion,
        # churn, or trial buckets. Captured in `excluded_count` for
        # transparency on the dashboard.
        if _is_test_device(doc, excl):
            excluded_count += 1
            continue

        # ALWAYS re-derive on the fly for the admin dashboard. We used
        # to prefer the stored `subscription_state` for perf, but that
        # let stale/buggy stored states (e.g. trial rows accidentally
        # tagged ACTIVE_PAID by a pre-fix write path) leak into the
        # totals. Re-deriving on a few thousand rows is cheap and
        # self-heals any inconsistency the moment the admin loads
        # the page. See 2026-09 trial-miscount fix for context.
        state = _derive_subscription_state(doc, now)

        # 🚨 Trial-fingerprint gate: only count as active trial if the row
        # was created with a real native ANDROID_ID fingerprint. Rows
        # without fingerprint (web-preview visitors, Expo Go sessions,
        # pre-fingerprint legacy rows) are counted separately as
        # `trials_unfingerprinted` — never as `trials_active`. This kills
        # the "trials_active grows every publish" bug at the metric layer.
        if state == SUB_STATE_TRIAL and not (doc.get("install_fingerprint") or "").strip():
            state = SUB_STATE_EXPIRED  # bucket unfingerprinted trials as expired
        state_counts[state] = state_counts.get(state, 0) + 1

        tier = doc.get("tier") or "unknown"
        tier_counts[tier] = tier_counts.get(tier, 0) + 1
        tier_state_counts.setdefault(tier, {})[state] = tier_state_counts.setdefault(tier, {}).get(state, 0) + 1

        # MRR contribution: paying users only (exclude trials, expired, revoked, lifetime).
        if state in (SUB_STATE_ACTIVE_PAID, SUB_STATE_GRACE, SUB_STATE_CANCELED_ACTIVE):
            # Prefer the Play-reported price when we have it.
            play_micros = doc.get("price_amount_micros")
            if play_micros and isinstance(play_micros, (int, float)) and play_micros > 0:
                # Play returns TOTAL price for the billing period. Convert
                # annual → monthly by dividing by 12; monthly stays as-is.
                monthly_micros = play_micros // 12 if tier == "annual" else play_micros
                mrr_minor += monthly_micros // 10_000  # micros → minor (÷ 10 000)
            else:
                # Fallback approximation from our own pricing table.
                mrr_minor += _fallback_monthly_price_minor(tier, currency)

        # Trials expiring in next 7 days
        if state == SUB_STATE_TRIAL:
            trial_end = doc.get("trial_end") or doc.get("current_period_end")
            if trial_end is not None:
                # Legacy rows may be tz-naive; coerce to UTC for compare.
                if trial_end.tzinfo is None:
                    trial_end = trial_end.replace(tzinfo=timezone.utc)
                if now < trial_end <= seven_days_out:
                    trial_end_soon += 1

    # Build a Mongo filter fragment that EXCLUDES any test-device row.
    # Used across all `count_documents()` calls below so churn / conversion
    # / active-30d denominators all match the loop-based totals above.
    _test_exclude_filter: Dict[str, Any] = {}
    if excl["device_ids"] or excl["install_fingerprints"]:
        _test_exclude_filter = {
            "$and": [
                {"device_id": {"$nin": list(excl["device_ids"])}},
                {"$or": [
                    {"install_fingerprint": {"$exists": False}},
                    {"install_fingerprint": None},
                    {"install_fingerprint": {"$nin": list(excl["install_fingerprints"])}},
                ]},
            ]
        }

    # --- Conversion rate: trials → paid over last 30 days -------------
    thirty_days_ago = now - timedelta(days=30)
    # Trials that STARTED >30 days ago (their trial-end window has passed by now).
    trials_started_30d = await db.premium_users.count_documents({
        **_test_exclude_filter,
        "$or": [
            {"is_trial": True, "created_at": {"$gte": thirty_days_ago}},
            # Also count docs where trial has since ended but was a trial.
            {"payment_state": 2, "created_at": {"$gte": thirty_days_ago}},
        ]
    })
    # Of trials created in that window, how many became ACTIVE_PAID today?
    trials_converted_30d = await db.premium_users.count_documents({
        **_test_exclude_filter,
        "created_at": {"$gte": thirty_days_ago},
        "$or": [
            {"payment_state": 2, "subscription_state": SUB_STATE_ACTIVE_PAID},
            {"payment_state": 2, "is_trial": False, "status": "active"},
        ],
    })
    conversion_pct = (
        round(100.0 * trials_converted_30d / trials_started_30d, 1)
        if trials_started_30d else None
    )

    # --- Churn: canceled/revoked/expired in last 30 days ---------------
    churned_30d = await db.premium_users.count_documents({
        **_test_exclude_filter,
        "status": {"$in": ["canceled", "expired", "revoked"]},
        "updated_at": {"$gte": thirty_days_ago},
    })
    # Users who were active 30 days ago (rough denominator).
    active_30d_ago = await db.premium_users.count_documents({
        **_test_exclude_filter,
        "created_at": {"$lt": thirty_days_ago},
    })
    churn_pct = (
        round(100.0 * churned_30d / active_30d_ago, 1) if active_30d_ago else None
    )

    # `total` = real users, i.e. total_all minus test-device rows we excluded.
    total = total_all - excluded_count

    return {
        "generated_at": iso(now),
        "currency": currency.upper(),
        "totals": {
            "premium_users": total,
            "trials_active": state_counts.get(SUB_STATE_TRIAL, 0),
            "trials_expiring_7d": trial_end_soon,
            "active_paid": state_counts.get(SUB_STATE_ACTIVE_PAID, 0),
            "canceled_active": state_counts.get(SUB_STATE_CANCELED_ACTIVE, 0),
            "grace": state_counts.get(SUB_STATE_GRACE, 0),
            "on_hold": state_counts.get(SUB_STATE_ON_HOLD, 0),
            "paused": state_counts.get(SUB_STATE_PAUSED, 0),
            "expired": state_counts.get(SUB_STATE_EXPIRED, 0),
            "revoked": state_counts.get(SUB_STATE_REVOKED, 0),
            "lifetime": state_counts.get(SUB_STATE_LIFETIME, 0),
        },
        "test_devices": {
            "excluded_count": excluded_count,
            "device_ids_flagged": len(excl["device_ids"]),
            "fingerprints_flagged": len(excl["install_fingerprints"]),
            "emails_flagged": len(excl["emails"]),
        },
        "revenue": {
            "mrr_minor": mrr_minor,
            "mrr_display": _format_minor(mrr_minor, currency),
            "arr_minor": mrr_minor * 12,
            "arr_display": _format_minor(mrr_minor * 12, currency),
            "note": (
                "Estimate. Uses Play-reported prices when available, else falls "
                "back to the app's PRICING table."
            ),
        },
        "conversion": {
            "trial_to_paid_30d_pct": conversion_pct,
            "trials_started_30d": trials_started_30d,
            "trials_converted_30d": trials_converted_30d,
        },
        "churn": {
            "churn_30d_pct": churn_pct,
            "churned_30d": churned_30d,
            "active_30d_ago": active_30d_ago,
        },
        "by_tier": tier_counts,
        "by_tier_state": tier_state_counts,
    }


def _format_minor(amount_minor: int, currency: str) -> str:
    """Format a minor-unit amount into a display string like '$4.99' or '₹399'."""
    sym = {"usd": "$", "inr": "₹", "eur": "€", "gbp": "£"}.get(currency.lower(), "")
    major = amount_minor / 100
    return f"{sym}{major:,.2f}" if sym else f"{major:,.2f} {currency.upper()}"


@api_router.get("/admin/business-metrics")
async def admin_business_metrics(
    currency: str = "usd",
    _: Dict[str, Any] = Depends(require_admin),
):
    """Live subscription analytics (Option B business dashboard)."""
    if currency.lower() not in ("usd", "inr", "eur", "gbp"):
        currency = "usd"
    return await _compute_business_metrics(utcnow(), currency=currency)


# =====================================================================
# Test-device management — flag QA/dev devices so they're excluded
# from all admin metrics (active trials, paid, MRR, conversion, churn).
# =====================================================================
class TestDeviceAdd(BaseModel):
    device_id: Optional[str] = None
    install_fingerprint: Optional[str] = None
    email: Optional[str] = None
    note: Optional[str] = None


@api_router.get("/admin/test-devices")
async def admin_list_test_devices(
    admin: Dict[str, Any] = Depends(require_admin),
):
    """List every device flagged as a test device.

    Merges the `test_devices` collection with the env-var seeds and
    returns the resolved device_id / fingerprint / email sets so the
    admin can see the exact exclusion surface.
    """
    excl = await _resolve_test_device_exclusions()
    # Also enumerate the raw `test_devices` rows so the admin can
    # delete a specific one by id.
    rows: List[Dict[str, Any]] = []
    async for row in db.test_devices.find({}, {"_id": 0}):
        # Sanitize datetime -> iso for JSON.
        for k, v in list(row.items()):
            if isinstance(v, datetime):
                row[k] = iso(v)
        rows.append(row)
    # Count how many premium_users rows are currently masked by the
    # combined exclusion set — matches the dashboard's excluded_count.
    excluded_count = 0
    async for doc in db.premium_users.find({}, {"_id": 0}):
        if _is_test_device(doc, excl):
            excluded_count += 1
    return {
        "rows": rows,
        "env_seeds": {
            "IRONLOCK_TEST_DEVICE_IDS": sorted(_split_csv_env("IRONLOCK_TEST_DEVICE_IDS")),
            "IRONLOCK_TEST_INSTALL_FINGERPRINTS": sorted(_split_csv_env("IRONLOCK_TEST_INSTALL_FINGERPRINTS")),
            "IRONLOCK_TEST_DEVICE_EMAILS": sorted(_split_csv_env("IRONLOCK_TEST_DEVICE_EMAILS")),
        },
        "resolved": {
            "device_ids": sorted(excl["device_ids"]),
            "install_fingerprints": sorted(excl["install_fingerprints"]),
            "emails": sorted(excl["emails"]),
        },
        "premium_users_excluded_count": excluded_count,
    }


@api_router.post("/admin/test-devices")
async def admin_add_test_device(
    payload: TestDeviceAdd,
    admin: Dict[str, Any] = Depends(require_admin),
):
    """Register a device/email as a test device.

    At least ONE of `device_id`, `install_fingerprint`, or `email` must
    be supplied. All three can be combined for maximum coverage —
    device_id matches an existing premium_users row directly,
    fingerprint survives uninstall/reinstall, and email auto-attaches
    to any device that ever links this email via signup/phone-auth.
    """
    dev = (payload.device_id or "").strip()
    fp = (payload.install_fingerprint or "").strip().lower()
    email = (payload.email or "").strip().lower()
    if not (dev or fp or email):
        raise HTTPException(
            status_code=400,
            detail="Provide at least one of device_id, install_fingerprint, or email.",
        )
    if email and "@" not in email:
        raise HTTPException(status_code=400, detail="Invalid email format.")

    # Upsert on (device_id, install_fingerprint, email) so the same
    # human calling twice doesn't create duplicate rows.
    key = {
        "device_id": dev or None,
        "install_fingerprint": fp or None,
        "email": email or None,
    }
    now = utcnow()
    doc = {
        **key,
        "note": (payload.note or "").strip() or None,
        "added_by": admin.get("email") or admin.get("id"),
        "added_at": now,
        "updated_at": now,
    }
    await db.test_devices.update_one(key, {"$set": doc}, upsert=True)
    logger.info(
        "admin.test_device_added by=%s device_id=%s fp=%s email=%s note=%s",
        admin.get("email"), dev, fp, email, doc["note"],
    )
    # Return the freshly-resolved exclusion set so the caller can see
    # exactly how many rows will be masked from metrics after the add.
    excl = await _resolve_test_device_exclusions()
    excluded_count = 0
    async for prem in db.premium_users.find({}, {"_id": 0}):
        if _is_test_device(prem, excl):
            excluded_count += 1
    return {
        "ok": True,
        "created": True,
        "row": {**doc, "added_at": iso(now), "updated_at": iso(now)},
        "premium_users_excluded_count": excluded_count,
    }


@api_router.delete("/admin/test-devices")
async def admin_remove_test_device(
    device_id: Optional[str] = None,
    install_fingerprint: Optional[str] = None,
    email: Optional[str] = None,
    admin: Dict[str, Any] = Depends(require_admin),
):
    """Un-flag a test device. Match by exactly one identifier at a time.

    Only removes from the `test_devices` collection — env-var seeds
    stay put (they're managed by ops, not by the admin UI)."""
    query: Dict[str, Any] = {}
    if device_id:
        query["device_id"] = device_id.strip()
    elif install_fingerprint:
        query["install_fingerprint"] = install_fingerprint.strip().lower()
    elif email:
        query["email"] = email.strip().lower()
    else:
        raise HTTPException(
            status_code=400,
            detail="Provide exactly one of device_id, install_fingerprint, or email.",
        )
    result = await db.test_devices.delete_many(query)
    logger.info(
        "admin.test_device_removed by=%s query=%s deleted=%d",
        admin.get("email"), query, result.deleted_count,
    )
    return {"ok": True, "deleted": result.deleted_count}


@api_router.post("/devices/register")
async def register_device(payload: DeviceRegister):
    device_id = payload.device_id or str(uuid.uuid4())
    existing = await db.devices.find_one({"device_id": device_id}, {"_id": 0})
    if existing:
        await db.devices.update_one(
            {"device_id": device_id},
            {"$set": {"last_seen": utcnow()}},
        )
        # Always re-issue token so clients can recover from a lost/expired one.
        device_token = _issue_device_jwt(device_id)
        return {"device_id": device_id, "new": False, "device_token": device_token}
    doc = {
        "device_id": device_id,
        "platform": payload.platform or "android",
        "created_at": utcnow(),
        "last_seen": utcnow(),
    }
    await db.devices.insert_one(doc)
    # initialize stats
    await db.focus_stats.insert_one({
        "device_id": device_id,
        "total_focus_seconds": 0,
        "sessions_completed": 0,
        "longest_session_seconds": 0,
        "updated_at": utcnow(),
    })
    device_token = _issue_device_jwt(device_id)
    return {"device_id": device_id, "new": True, "device_token": device_token}


# ============================================================
#  Push Notifications (Firebase Cloud Messaging)
# ============================================================
#
# Flow overview:
#   1. Frontend requests POST_NOTIFICATIONS permission (Android 13+)
#   2. Frontend fetches FCM token via @react-native-firebase/messaging
#   3. Frontend calls POST /api/push/register  with {device_id, fcm_token}
#   4. Backend stores it on the device doc and auto-subscribes to
#      the "all_users" topic + tier-derived topics (premium/free).
#   5. Backend can now send:
#        - Direct   via services.push.send_to_device(fcm_token, …)
#        - Segment  via services.push.send_to_topic(topic, …)
#        - Bulk     via services.push.send_multicast(tokens, …)
#
# Category-toggle model:
#   Each device stores {push_settings: {lock_reminders, streak_nudges,
#   trial_reminders, promotional}}. Send helpers should CHECK the relevant
#   flag before firing — Play policy requires user-level opt-out for
#   promotional pushes.

DEFAULT_PUSH_SETTINGS = {
    "lock_reminders": True,
    "streak_nudges": True,
    "trial_reminders": True,
    "promotional": True,
}


def _tier_topic(tier: Optional[str]) -> str:
    """Map internal tier → FCM topic. Used to auto-segment users."""
    if not tier:
        return "free_users"
    if tier in ("monthly", "annual", "lifetime"):
        return "premium_users"
    return "free_users"


@api_router.post("/push/register")
async def push_register(
    payload: PushRegister,
    authorization: Optional[str] = Header(default=None),
):
    """Register or refresh a device's FCM token.

    Idempotent — safe to call on every app open (tokens rotate).
    Also auto-subscribes the device to the `all_users` topic and the
    current tier topic (`premium_users` or `free_users`).
    """
    await require_device_owner(payload.device_id, authorization)

    dev = await db.devices.find_one({"device_id": payload.device_id}, {"_id": 0})
    if not dev:
        raise HTTPException(404, "Device not registered — call /devices/register first")

    now = utcnow()
    settings = dev.get("push_settings") or DEFAULT_PUSH_SETTINGS
    await db.devices.update_one(
        {"device_id": payload.device_id},
        {
            "$set": {
                "fcm_token": payload.fcm_token,
                "fcm_platform": payload.platform or "android",
                "fcm_token_updated_at": now,
                "push_settings": settings,
                "last_seen": now,
            }
        },
    )

    # Auto-subscribe to base topics. Failures here are non-fatal.
    base_topics = {"all_users"}
    prem = await db.premium_users.find_one({"device_id": payload.device_id}, {"_id": 0})
    tier = prem.get("tier") if prem and prem.get("status") == "active" else None
    base_topics.add(_tier_topic(tier))
    if payload.topics:
        base_topics.update(t.strip().lower() for t in payload.topics if t.strip())

    subscribed: List[str] = []
    if push_service.is_available():
        for t in base_topics:
            try:
                r = push_service.subscribe_to_topic([payload.fcm_token], t)
                if r.get("success_count", 0) > 0:
                    subscribed.append(t)
            except Exception:
                pass

    return {
        "registered": True,
        "topics_subscribed": subscribed,
        "push_settings": settings,
    }


@api_router.post("/push/topic")
async def push_topic(
    payload: PushTopicRequest,
    authorization: Optional[str] = Header(default=None),
):
    """Subscribe / unsubscribe a device to an FCM topic."""
    await require_device_owner(payload.device_id, authorization)
    dev = await db.devices.find_one({"device_id": payload.device_id}, {"_id": 0})
    if not dev or not dev.get("fcm_token"):
        raise HTTPException(400, "device has no FCM token — call /push/register first")

    topic = payload.topic.strip().lower()
    if not topic or not topic.replace("_", "").replace("-", "").isalnum():
        raise HTTPException(400, "invalid topic name")

    if payload.subscribe:
        r = push_service.subscribe_to_topic([dev["fcm_token"]], topic)
    else:
        r = push_service.unsubscribe_from_topic([dev["fcm_token"]], topic)
    return {"topic": topic, "subscribed": payload.subscribe, **r}


@api_router.post("/push/settings")
async def push_settings(
    payload: PushSettingsUpdate,
    authorization: Optional[str] = Header(default=None),
):
    """Update per-device notification category toggles."""
    await require_device_owner(payload.device_id, authorization)
    updates: Dict[str, Any] = {}
    for k in ("lock_reminders", "streak_nudges", "trial_reminders", "promotional"):
        v = getattr(payload, k)
        if v is not None:
            updates[f"push_settings.{k}"] = bool(v)
    if not updates:
        raise HTTPException(400, "no settings provided")
    updates["push_settings_updated_at"] = utcnow()
    await db.devices.update_one({"device_id": payload.device_id}, {"$set": updates})
    dev = await db.devices.find_one({"device_id": payload.device_id}, {"_id": 0})
    return {"push_settings": dev.get("push_settings") or DEFAULT_PUSH_SETTINGS}


@api_router.get("/push/settings")
async def push_settings_get(
    device_id: str,
    authorization: Optional[str] = Header(default=None),
):
    """Read current push category toggles for a device."""
    await require_device_owner(device_id, authorization)
    dev = await db.devices.find_one({"device_id": device_id}, {"_id": 0})
    if not dev:
        raise HTTPException(404, "device not found")
    return {"push_settings": dev.get("push_settings") or DEFAULT_PUSH_SETTINGS}


@api_router.get("/push/health")
async def push_health():
    """Public health check — is Firebase Admin SDK ready?
    Safe to leave open: doesn't leak credentials, just a boolean."""
    return {
        "fcm_available": push_service.is_available(),
    }


@api_router.post("/lock/start")
async def lock_start(
    payload: LockStart,
    authorization: Optional[str] = Header(default=None),
):
    await require_device_owner(payload.device_id, authorization)
    await require_active_premium(payload.device_id)
    # Free-tier / soft-hard split enforcement. No-op when
    # IRONLOCK_ENFORCE_SOFT_LOCK=false. When enforced, premium users bypass;
    # free users are capped at SOFT_LOCK_MAX_SECONDS + banked ad credits.
    # Consumes credits atomically for the portion above the soft cap.
    tier_ctx = await enforce_lock_duration(
        payload.device_id, payload.duration_seconds, is_extension=False,
    )
    if payload.confirmation.strip().upper() != "I AGREE":
        raise HTTPException(status_code=400, detail="Confirmation phrase mismatch")

    # check existing active lock
    active = await db.lock_sessions.find_one(
        {"device_id": payload.device_id, "status": "active"}, {"_id": 0}
    )
    if active:
        raise HTTPException(status_code=409, detail="A lock is already active")

    now = utcnow()
    ends_at = now + timedelta(seconds=payload.duration_seconds)
    session = {
        "id": str(uuid.uuid4()),
        "device_id": payload.device_id,
        "started_at": now,
        "ends_at": ends_at,
        "duration_seconds": payload.duration_seconds,
        "categories": payload.categories,
        "custom_block_packages": payload.custom_block_packages,
        "custom_block_domains": payload.custom_block_domains,
        "whitelist_packages": payload.whitelist_packages[:3],
        "status": "active",
        "created_at": now,
        # Tier context for analytics + client display.
        "tier_used": tier_ctx.get("tier"),
        "credits_consumed_seconds": tier_ctx.get("credits_consumed", 0),
    }
    await db.lock_sessions.insert_one(session)

    # snapshot whitelist
    await db.whitelist.update_one(
        {"device_id": payload.device_id},
        {"$set": {"packages": payload.whitelist_packages[:3], "updated_at": now}},
        upsert=True,
    )
    return clean(session)


@api_router.get("/lock/entitlements")
async def lock_entitlements(
    device_id: str,
    authorization: Optional[str] = Header(default=None),
):
    """Returns the caller's current lock tier + max permissible lock
    duration. Used by the frontend lock-setup screen to render the
    correct CTAs ("Watch ad" / "Get Premium") without having to compute
    the math itself.

    Response shape:
      * tier: 'premium' | 'free' | 'unenforced'
      * soft_lock_max_seconds: baseline free-tier cap (or null when unenforced/premium)
      * hard_lock_credit_seconds: banked reward credits (0 for premium)
      * max_lock_seconds: what the client can request without a 402
                         (null = unlimited)
      * ads_per_credit_hour: for UI hints on how many ads to watch
    """
    await require_device_owner(device_id, authorization)
    is_prem = await _is_device_premium(device_id)
    if not ENFORCE_SOFT_LOCK:
        # Rollout mode — cap is not enforced. Advertise "unlimited" so
        # the client doesn't render a phantom locked-tier ceiling.
        return {
            "tier": "premium" if is_prem else "unenforced",
            "soft_lock_max_seconds": None,
            "hard_lock_credit_seconds": 0,
            "max_lock_seconds": None,
            "ads_per_credit_hour": 1,
            "enforce_soft_lock": False,
        }
    if is_prem:
        return {
            "tier": "premium",
            "soft_lock_max_seconds": None,
            "hard_lock_credit_seconds": 0,
            "max_lock_seconds": None,
            "ads_per_credit_hour": 1,
            "enforce_soft_lock": True,
        }
    dev = await db.devices.find_one(
        {"device_id": device_id},
        {"_id": 0, "hard_lock_credit_seconds": 1},
    ) or {}
    credits = int(dev.get("hard_lock_credit_seconds") or 0)
    return {
        "tier": "free",
        "soft_lock_max_seconds": SOFT_LOCK_MAX_SECONDS,
        "hard_lock_credit_seconds": credits,
        "max_lock_seconds": SOFT_LOCK_MAX_SECONDS + credits,
        # 1 ad = ADMOB_REWARD_SECONDS (default 3600). Used by client to
        # phrase "Watch N more ads to unlock this duration".
        "ads_per_credit_hour": 1,
        "enforce_soft_lock": True,
    }


@api_router.get("/lock/status")
async def lock_status(
    device_id: str,
    authorization: Optional[str] = Header(default=None),
):
    """Server-authoritative status. Ignores client clock entirely."""
    await require_device_owner(device_id, authorization)
    now = utcnow()
    session = await db.lock_sessions.find_one(
        {"device_id": device_id, "status": "active"}, {"_id": 0}
    )
    if not session:
        return {"active": False, "server_time": iso(now)}

    ends_at = session["ends_at"]
    if isinstance(ends_at, str):
        ends_at = datetime.fromisoformat(ends_at)
    if ends_at.tzinfo is None:
        ends_at = ends_at.replace(tzinfo=timezone.utc)

    remaining = int((ends_at - now).total_seconds())
    if remaining <= 0:
        # lock expired — finalize
        completed_duration = session.get("duration_seconds", 0)
        await db.lock_sessions.update_one(
            {"id": session["id"]},
            {"$set": {"status": "completed", "completed_at": now}},
        )
        await db.focus_stats.update_one(
            {"device_id": device_id},
            {
                "$inc": {
                    "total_focus_seconds": completed_duration,
                    "sessions_completed": 1,
                },
                "$max": {"longest_session_seconds": completed_duration},
                "$set": {"updated_at": now},
            },
            upsert=True,
        )
        return {"active": False, "just_completed": True, "server_time": iso(now)}

    return {
        "active": True,
        "session_id": session["id"],
        "remaining_seconds": remaining,
        "duration_seconds": session.get("duration_seconds", 0),
        "ends_at": iso(ends_at),
        "started_at": iso(session["started_at"]) if isinstance(session["started_at"], datetime) else session["started_at"],
        "categories": session.get("categories", []),
        "custom_block_packages": session.get("custom_block_packages", []),
        "custom_block_domains": session.get("custom_block_domains", []),
        "whitelist_packages": session.get("whitelist_packages", []),
        "server_time": iso(now),
    }


@api_router.post("/lock/extend")
async def lock_extend(
    device_id: str,
    extra_seconds: int,
    authorization: Optional[str] = Header(default=None),
):
    """Add time to an active lock. CANNOT reduce — Nuclear."""
    await require_device_owner(device_id, authorization)
    await require_active_premium(device_id)
    if extra_seconds <= 0:
        raise HTTPException(status_code=400, detail="Can only extend, never reduce")
    # Verify an active session EXISTS before running the Soft/Hard split
    # check — otherwise we'd burn credit + fail with 404. Order matters.
    session = await db.lock_sessions.find_one(
        {"device_id": device_id, "status": "active"}, {"_id": 0}
    )
    if not session:
        raise HTTPException(status_code=404, detail="No active lock")
    # Soft/Hard split: extensions ALWAYS consume from the credit bank
    # (or require premium). No free extension baseline.
    await enforce_lock_duration(device_id, extra_seconds, is_extension=True)
    ends_at = session["ends_at"]
    if isinstance(ends_at, str):
        ends_at = datetime.fromisoformat(ends_at)
    new_ends = ends_at + timedelta(seconds=extra_seconds)
    await db.lock_sessions.update_one(
        {"id": session["id"]},
        {
            "$set": {"ends_at": new_ends},
            "$inc": {"duration_seconds": extra_seconds},
        },
    )
    return {"ok": True, "new_ends_at": iso(new_ends)}


@api_router.get("/lock/streak")
async def lock_streak(
    device_id: str,
    tz_offset_minutes: int = 0,
    authorization: Optional[str] = Header(default=None),
):
    """Trading-streak signal for the Vault widget. Counts sessions
    that ran to completion (status = "completed") and returns:

      * clean_sessions_week:  completed sessions in the past 7 days
      * clean_sessions_today: completed sessions today (device-local)
      * current_streak_days:  consecutive days ending today that had
                              at least one completed session

    A "clean session" is one the user did NOT bail on mid-lock — i.e.
    the countdown fully expired. Aborted/pending locks don't count.

    `tz_offset_minutes` is the client's offset from UTC (positive west
    for JS `Date.getTimezoneOffset()`; we invert so that IST +5:30 →
    +330 here). Used only for day-bucketing; if omitted we bucket by
    UTC which is fine for the weekly count but slightly off for the
    "today" and "streak" buckets.
    """
    await require_device_owner(device_id, authorization)
    now = utcnow()
    week_ago = now - timedelta(days=7)

    cursor = db.lock_sessions.find(
        {
            "device_id": device_id,
            "status": "completed",
            "completed_at": {"$gte": week_ago},
        },
        {"_id": 0, "completed_at": 1, "duration_seconds": 1},
    ).sort("completed_at", -1).limit(200)

    docs = await cursor.to_list(length=200)

    # Bucket completions into the caller's local day.
    # Offset is applied as minutes; converting UTC → local by add.
    offset = timedelta(minutes=int(tz_offset_minutes or 0))
    def _local_date_str(dt: datetime) -> str:
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        local = dt.astimezone(timezone.utc) + offset
        return local.strftime("%Y-%m-%d")

    today_local = _local_date_str(now)

    by_day: dict[str, int] = {}
    for d in docs:
        ca = d.get("completed_at")
        if not isinstance(ca, datetime):
            continue
        key = _local_date_str(ca)
        by_day[key] = by_day.get(key, 0) + 1

    clean_sessions_week = len(docs)
    clean_sessions_today = by_day.get(today_local, 0)

    # Walk backwards from today until we hit a day with 0 completions.
    streak = 0
    cursor_day = now + offset  # shift into caller's local frame
    if cursor_day.tzinfo is None:
        cursor_day = cursor_day.replace(tzinfo=timezone.utc)
    for _ in range(31):  # cap at 31 days to bound work
        key = cursor_day.strftime("%Y-%m-%d")
        if by_day.get(key, 0) > 0:
            streak += 1
            cursor_day = cursor_day - timedelta(days=1)
        else:
            # Special case: no session today yet, but yesterday had one —
            # we still want to display an active streak. So on the FIRST
            # iteration only, tolerate a zero and step back once.
            if streak == 0 and key == today_local:
                cursor_day = cursor_day - timedelta(days=1)
                continue
            break

    return {
        "clean_sessions_week": clean_sessions_week,
        "clean_sessions_today": clean_sessions_today,
        "current_streak_days": streak,
        "server_time": iso(now),
    }



@api_router.get("/stats")
async def get_stats(
    device_id: str,
    authorization: Optional[str] = Header(default=None),
):
    await require_device_owner(device_id, authorization)
    s = await db.focus_stats.find_one({"device_id": device_id}, {"_id": 0})
    if not s:
        return {
            "device_id": device_id,
            "total_focus_seconds": 0,
            "sessions_completed": 0,
            "longest_session_seconds": 0,
        }
    return clean(s)


@api_router.get("/quote/random")
async def random_quote():
    await ensure_quote_pool()
    count = await db.quotes_pool.count_documents({})
    if count == 0:
        return {"quote": random.choice(FALLBACK_QUOTES)}
    skip = random.randint(0, max(count - 1, 0))
    cursor = db.quotes_pool.find({}, {"_id": 0, "text": 1}).skip(skip).limit(1)
    doc = await cursor.to_list(length=1)
    if not doc:
        return {"quote": random.choice(FALLBACK_QUOTES)}
    return {"quote": doc[0]["text"]}


@api_router.get("/blocklist/preset")
async def blocklist_preset():
    return PRESET_BLOCKLIST


@api_router.get("/whitelist")
async def get_whitelist(
    device_id: str,
    authorization: Optional[str] = Header(default=None),
):
    await require_device_owner(device_id, authorization)
    w = await db.whitelist.find_one({"device_id": device_id}, {"_id": 0})
    if not w:
        return {"device_id": device_id, "packages": []}
    return clean(w)


@api_router.post("/whitelist")
async def set_whitelist(
    payload: WhitelistSet,
    authorization: Optional[str] = Header(default=None),
):
    await require_device_owner(payload.device_id, authorization)
    if len(payload.packages) > 3:
        raise HTTPException(status_code=400, detail="Max 3 whitelist apps")
    await db.whitelist.update_one(
        {"device_id": payload.device_id},
        {"$set": {"packages": payload.packages, "updated_at": utcnow()}},
        upsert=True,
    )
    return {"ok": True, "packages": payload.packages}


@api_router.get("/blocklist")
async def get_blocklist(
    device_id: str,
    authorization: Optional[str] = Header(default=None),
):
    await require_device_owner(device_id, authorization)
    b = await db.blocklist.find_one({"device_id": device_id}, {"_id": 0})
    if not b:
        return {
            "device_id": device_id,
            "categories": ["social_media", "adult"],
            "custom_packages": [],
        }
    return clean(b)


@api_router.post("/blocklist")
async def set_blocklist(
    payload: BlocklistSet,
    authorization: Optional[str] = Header(default=None),
):
    await require_device_owner(payload.device_id, authorization)
    await db.blocklist.update_one(
        {"device_id": payload.device_id},
        {
            "$set": {
                "categories": payload.categories,
                "custom_packages": payload.custom_packages,
                "updated_at": utcnow(),
            }
        },
        upsert=True,
    )
    return {"ok": True}


# -------- Stripe / Premium --------
@api_router.get("/premium/pricing")
async def get_pricing(currency: Optional[str] = None):
    """Return pricing in requested currency or both."""
    if currency in ("inr", "usd"):
        c = currency
        # Compute annual savings vs monthly × 12 dynamically so the badge
        # stays accurate as prices change (e.g., USD dropped from $49.99 to
        # $19.99 → savings went from ~40% to ~58%).
        monthly_annualized = PRICING["monthly"][c] * 12
        annual_price = PRICING["annual"][c]
        savings_pct = 0
        if monthly_annualized > 0 and annual_price < monthly_annualized:
            savings_pct = round((monthly_annualized - annual_price) * 100 / monthly_annualized)
        annual_badge = (
            f"Save {savings_pct}% · 1 month free" if savings_pct > 0 else "1 month free"
        )
        return {
            "currency": c,
            "symbol": "₹" if c == "inr" else "$",
            "plans": [
                {
                    "tier": "monthly",
                    "label": PRICING["monthly"]["label"],
                    "amount_minor": PRICING["monthly"][c],
                    "amount_display": _format_amount(PRICING["monthly"][c], c),
                    "billing": "per month",
                },
                {
                    "tier": "annual",
                    "label": PRICING["annual"]["label"],
                    "amount_minor": PRICING["annual"][c],
                    "amount_display": _format_amount(PRICING["annual"][c], c),
                    "billing": "per year",
                    "trial_days": PRICING["annual"].get("trial_days", 0),
                    "trial_copy": "1 month free, then " + _format_amount(PRICING["annual"][c], c) + "/year",
                    "badge": annual_badge,
                },
                {
                    "tier": "lifetime",
                    "label": PRICING["lifetime"]["label"],
                    "amount_minor": PRICING["lifetime"][c],
                    "amount_display": _format_amount(PRICING["lifetime"][c], c),
                    "billing": "one-time",
                    "badge": "Best Value",
                },
                {
                    "tier": "trader_pro",
                    "label": PRICING["trader_pro"]["label"],
                    "amount_minor": PRICING["trader_pro"][c],
                    "amount_display": _format_amount(PRICING["trader_pro"][c], c),
                    "billing": "per year",
                    "badge": "Smart Features",
                },
                {
                    "tier": "trader_pro_monthly",
                    "label": PRICING["trader_pro_monthly"]["label"],
                    "amount_minor": PRICING["trader_pro_monthly"][c],
                    "amount_display": _format_amount(PRICING["trader_pro_monthly"][c], c),
                    "billing": "per month",
                    "badge": "Smart Features",
                },
            ],
            # Short-duration one-time consumable products. Rendered as a
            # low-friction "Try a Day Pass" section at the top of the
            # paywall — great for traders who want to try IronLock for
            # exactly one market session.
            "day_passes": [
                {
                    "tier": t,
                    "label": PRICING[t]["label"],
                    "duration_days": PRICING[t]["duration_days"],
                    "amount_minor": PRICING[t][c],
                    "amount_display": _format_amount(PRICING[t][c], c),
                    "product_id": PRICING[t]["product_id"],
                }
                for t in ("day1", "day3", "day7")
            ],
        }
    return PRICING


def _format_amount(minor: int, currency: str) -> str:
    if currency == "inr":
        return f"₹{minor // 100:,}" + (f".{minor % 100:02d}" if minor % 100 else "")
    return f"${minor / 100:,.2f}"


@api_router.post("/premium/google-play-verify")
async def google_play_verify(
    payload: GooglePlayVerify,
    authorization: Optional[str] = Header(default=None),
):
    """
    Validate a Google Play purchase made via expo-iap and grant premium.

    FAIL-CLOSED policy (SEC-001):
      - PRIMARY: Google Play Developer API server-side verification (via service
        account). If configured and successful → grant.
      - FALLBACK when service account is NOT configured: require a valid RSA
        signature over the client-provided originalJson. If missing or invalid,
        reject.
      - If NEITHER path can verify (no service account AND no RSA public key),
        return 503 — this endpoint must never grant premium blindly.
    """
    await require_device_owner(payload.device_id, authorization)

    tier = PRODUCT_ID_TO_TIER.get(payload.product_id)
    if not tier:
        raise HTTPException(status_code=400, detail=f"Unknown product_id: {payload.product_id}")

    # 1. Prevent token re-use across devices
    existing_owner = await db.premium_users.find_one(
        {"play_purchase_token": payload.purchase_token},
        {"_id": 0, "device_id": 1},
    )
    if existing_owner and existing_owner.get("device_id") != payload.device_id:
        raise HTTPException(status_code=409, detail="Purchase token already claimed by another device")

    # 2. LOCAL RSA signature verification (defense-in-depth against tampered receipts).
    local_sig_ok: Optional[bool] = None
    if payload.original_json and payload.signature:
        local_sig_ok = verify_play_receipt_signature(payload.original_json, payload.signature)
        if not local_sig_ok:
            logger.warning(
                f"Rejecting receipt for device {payload.device_id[:8]}...: signature mismatch"
            )
            raise HTTPException(
                status_code=400,
                detail="Receipt signature verification failed",
            )
        # Also verify the signed originalJson references the same purchaseToken
        # and productId the client claimed — prevents swapping IDs post-signing.
        try:
            _oj = _json_module.loads(payload.original_json)
            if str(_oj.get("purchaseToken", "")) != payload.purchase_token:
                raise HTTPException(400, "Signed purchaseToken mismatch")
            if str(_oj.get("productId", "")) != payload.product_id:
                raise HTTPException(400, "Signed productId mismatch")
        except HTTPException:
            raise
        except Exception:
            raise HTTPException(400, "Malformed originalJson")

    verified = False
    expiry_ms: Optional[int] = None
    play_resp: Dict[str, Any] = {}
    if GOOGLE_PLAY_SERVICE_ACCOUNT_JSON:
        try:
            verified, expiry_ms, play_resp = await _verify_google_play(
                product_id=payload.product_id,
                purchase_token=payload.purchase_token,
                is_subscription=payload.is_subscription,
            )
        except Exception as e:
            logger.error(f"Google Play verify failed: {e}")
            raise HTTPException(status_code=400, detail=f"Verification failed: {e}")
        # Service account is the authoritative source of truth. If it says the
        # purchase isn't valid, reject even if the RSA signature matched.
        if not verified:
            raise HTTPException(
                status_code=400,
                detail="Purchase not verified by Google Play Developer API",
            )
    else:
        # No service account configured. FAIL CLOSED unless local RSA
        # verification succeeded.
        if local_sig_ok is not True:
            logger.error(
                "Rejecting purchase: no service account configured AND no valid "
                "RSA signature provided. Configure GOOGLE_PLAY_SERVICE_ACCOUNT_JSON "
                "or ensure the client sends originalJson+signature."
            )
            # If we don't even have a public key we can never verify — surface
            # this to ops with a 503; a signed receipt would still work.
            if not _load_play_public_key():
                raise HTTPException(
                    status_code=503,
                    detail="Purchase verification service not configured",
                )
            raise HTTPException(
                status_code=400,
                detail="Signed receipt (originalJson + signature) required",
            )
        # Local RSA verification passed and matched token/product; that's our
        # only proof so we mark verified=true.
        verified = True

    now = utcnow()
    current_period_end = (
        datetime.fromtimestamp(expiry_ms / 1000, tz=timezone.utc) if expiry_ms else None
    )

    # ---- Day-pass handling ------------------------------------------------
    # One-time consumable products (ironlock_1d/3d/7d) don't come with a
    # Play-side expiry. Instead we compute `now + duration_days`, extending
    # any existing entitlement rather than clobbering it. If the user is
    # already on a longer-term subscription/lifetime we keep that tier so
    # a $0.25 purchase can never downgrade a $99 lifetime.
    day_pass_duration = PRICING.get(tier, {}).get("duration_days") if tier in DAY_PASS_TIERS else None
    if day_pass_duration:
        # Idempotency guard — if we've already credited this exact
        # purchase token on this device, don't extend again. Prevents a
        # client retry (or a rogue actor replaying a receipt) from
        # stacking free bonus days.
        already_credited = await db.premium_orders.find_one(
            {
                "device_id": payload.device_id,
                "play_purchase_token": payload.purchase_token,
                "status": "active",
            },
            {"_id": 0, "id": 1},
        )
        existing = await db.premium_users.find_one(
            {"device_id": payload.device_id},
            {"_id": 0, "tier": 1, "current_period_end": 1, "status": 1},
        ) or {}
        existing_tier = existing.get("tier")
        existing_end = existing.get("current_period_end")
        if isinstance(existing_end, str):
            try:
                existing_end = datetime.fromisoformat(existing_end)
            except ValueError:
                existing_end = None
        if existing_end and existing_end.tzinfo is None:
            existing_end = existing_end.replace(tzinfo=timezone.utc)
        # Lifetime never expires — day passes are a no-op there.
        if existing.get("status") == "lifetime" or existing_tier == "lifetime":
            current_period_end = None  # keep null (lifetime)
            # CRITICAL: also preserve the higher tier — a $0.25 day-pass
            # buy must never silently downgrade a $99 lifetime account.
            # Without this line the subsequent upsert would stamp
            # `tier: "day1"` over the lifetime row (regression 3e).
            tier = existing_tier or "lifetime"
        elif already_credited:
            # Second call for the same token — return the entitlement we
            # already computed rather than re-crediting.
            current_period_end = existing_end
            tier = existing_tier or tier
        else:
            base = max(now, existing_end) if existing_end else now
            current_period_end = base + timedelta(days=day_pass_duration)
            # Preserve a longer-term tier (monthly/annual) so we never
            # downgrade the user's plan label on a small day-pass buy.
            if existing_tier in ("monthly", "annual") and existing_end and existing_end > now:
                # keep the higher tier, but the extended end date reflects
                # the day-pass bonus days on top.
                tier = existing_tier

    # Extract trial + billing metadata for analytics (Option B — business dashboard).
    meta = _extract_subscription_metadata(play_resp if payload.is_subscription else {})

    status_value = "lifetime" if tier == "lifetime" else "active"

    # Build the doc we'll upsert so we can also compute subscription_state
    # on the freshly-normalized values.
    fresh_doc = {
        "device_id": payload.device_id,
        "tier": tier,
        "status": status_value,
        "current_period_end": current_period_end,
        "is_trial": bool(meta["is_trial"]),
        "trial_end": current_period_end if meta["is_trial"] else None,
        "payment_state": meta["payment_state"],
        "auto_renewing": meta["auto_renewing"],
        "price_amount_micros": meta["price_amount_micros"],
        "price_currency_code": meta["price_currency_code"],
    }
    fresh_doc["subscription_state"] = _derive_subscription_state(fresh_doc, now)

    await db.premium_users.update_one(
        {"device_id": payload.device_id},
        {
            "$set": {
                "device_id": payload.device_id,
                "tier": tier,
                "status": status_value,
                "play_product_id": payload.product_id,
                "play_purchase_token": payload.purchase_token,
                "current_period_end": current_period_end,
                "verified": verified,
                "updated_at": now,
                # --- new subscription analytics fields (Option B) ---
                "is_trial": fresh_doc["is_trial"],
                "trial_end": fresh_doc["trial_end"],
                "payment_state": fresh_doc["payment_state"],
                "auto_renewing": fresh_doc["auto_renewing"],
                "price_amount_micros": fresh_doc["price_amount_micros"],
                "price_currency_code": fresh_doc["price_currency_code"],
                "subscription_state": fresh_doc["subscription_state"],
            },
            "$setOnInsert": {"created_at": now},
        },
        upsert=True,
    )

    await db.premium_orders.insert_one({
        "id": str(uuid.uuid4()),
        "device_id": payload.device_id,
        "tier": tier,
        "play_product_id": payload.product_id,
        "play_purchase_token": payload.purchase_token,
        "verified": verified,
        "signature_verified": local_sig_ok,
        "play_response": play_resp,
        "raw_receipt": payload.receipt_dump,
        "status": "active" if verified else "unverified",
        "created_at": now,
    })

    # ----- Redundant Mixpanel event (server-side safety net) -----
    # The client also fires `paywall_purchase_completed`, but client events
    # can be lost when the app is killed before the local SQLite buffer
    # flushes (~60s window). Firing here from the backend guarantees every
    # verified purchase is recorded in Mixpanel — closes the ~14/15 gap.
    # Fire-and-forget: never block the response on analytics.
    try:
        from services.mixpanel_server import track_event as _mp_track
        # Convert micros → major units for the `amount` field (parity with
        # client). Google Play returns price in micros; e.g. 9_990_000 → $9.99
        _amount_major: Optional[float] = None
        _price_micros = fresh_doc.get("price_amount_micros")
        if isinstance(_price_micros, (int, float)) and _price_micros > 0:
            _amount_major = round(float(_price_micros) / 1_000_000, 4)

        asyncio.create_task(_mp_track(
            event="paywall_purchase_completed",
            distinct_id=payload.device_id,
            properties={
                "tier": tier,
                "product_id": payload.product_id,
                "verified": bool(verified),
                "signature_verified": bool(local_sig_ok) if local_sig_ok is not None else None,
                "amount": _amount_major,
                "price_micros": _price_micros,
                "currency": fresh_doc.get("price_currency_code"),
                "is_trial": bool(fresh_doc.get("is_trial")),
                "payment_state": fresh_doc.get("payment_state"),
                "auto_renewing": fresh_doc.get("auto_renewing"),
                # Match the play_purchase_token so we can find the event
                # later if we need to reconcile a specific purchase.
                "play_purchase_token_prefix": payload.purchase_token[:16] if payload.purchase_token else None,
            },
        ))
    except Exception as _e:
        logger.debug("[mixpanel-server] scheduling failed (non-fatal): %s", _e)

    return {
        "ok": True,
        "verified": verified,
        "signature_verified": local_sig_ok,
        "tier": tier,
        "current_period_end": iso(current_period_end) if current_period_end else None,
    }


class AppleEntitlementIn(BaseModel):
    """Client-confirmed Apple/RevenueCat subscription → recorded server-side so
    server-enforced features (Trader Pro broker kill-switch) stay trustworthy.

    iOS purchases flow through RevenueCat (StoreKit). After a successful
    purchase/restore the signed-in client posts the active entitlement here.
    `tier` is our vocabulary (monthly|annual|trader_pro|trader_pro_monthly);
    `expires_at` is RevenueCat's entitlement expiration (authoritative period
    end); `is_trial` is true when the entitlement is in its intro/trial phase.
    """
    device_id: str
    tier: str
    product_id: Optional[str] = None
    is_trial: bool = False
    expires_at: Optional[str] = None
    rc_app_user_id: Optional[str] = None


@api_router.post("/premium/apple-entitlement")
async def apple_entitlement(
    payload: AppleEntitlementIn,
    authorization: Optional[str] = Header(default=None),
):
    # Sign-in is required for iOS purchases, so the device is owned by the
    # buyer's account — this enforces that ownership before granting.
    await require_device_owner(payload.device_id, authorization)

    meta = PRICING.get(payload.tier)
    if not meta:
        raise HTTPException(status_code=400, detail=f"Unknown tier: {payload.tier}")
    stored_tier = meta.get("grants", payload.tier)

    now = utcnow()
    cpe: Optional[datetime] = None
    if payload.expires_at:
        try:
            cpe = datetime.fromisoformat(payload.expires_at.replace("Z", "+00:00"))
            if cpe.tzinfo is None:
                cpe = cpe.replace(tzinfo=timezone.utc)
        except Exception:
            cpe = None
    if not cpe:
        # No/unparseable RC expiry — fall back to a conservative window by
        # billing period so the entitlement still activates. A later app-open
        # re-sync replaces this with the authoritative RevenueCat value.
        is_annual = payload.tier in ("annual", "trader_pro")
        days = 7 if payload.is_trial else (367 if is_annual else 32)
        cpe = now + timedelta(days=days)

    fresh_doc = {
        "device_id": payload.device_id,
        "tier": stored_tier,
        "status": "active",
        "current_period_end": cpe,
        "is_trial": bool(payload.is_trial),
        "trial_end": cpe if payload.is_trial else None,
        "payment_state": None,
        "auto_renewing": None,
        "price_amount_micros": None,
        "price_currency_code": None,
    }
    fresh_doc["subscription_state"] = _derive_subscription_state(fresh_doc, now)

    await db.premium_users.update_one(
        {"device_id": payload.device_id},
        {
            "$set": {
                "device_id": payload.device_id,
                "tier": stored_tier,
                "status": "active",
                "platform": "ios",
                "apple_product_id": payload.product_id,
                "rc_app_user_id": payload.rc_app_user_id,
                "current_period_end": cpe,
                "verified": True,
                "updated_at": now,
                "is_trial": fresh_doc["is_trial"],
                "trial_end": fresh_doc["trial_end"],
                "subscription_state": fresh_doc["subscription_state"],
            },
            "$setOnInsert": {"created_at": now},
        },
        upsert=True,
    )

    await db.premium_orders.insert_one({
        "id": str(uuid.uuid4()),
        "device_id": payload.device_id,
        "tier": stored_tier,
        "apple_product_id": payload.product_id,
        "rc_app_user_id": payload.rc_app_user_id,
        "source": "apple_revenuecat",
        "is_trial": bool(payload.is_trial),
        "verified": True,
        "status": "active",
        "created_at": now,
    })

    return {
        "ok": True,
        "tier": stored_tier,
        "current_period_end": iso(cpe) if cpe else None,
        "is_trial": bool(payload.is_trial),
    }



# =============================================================================
# LOCAL RECEIPT SIGNATURE VERIFICATION (Google Play Licensing / Billing)
# =============================================================================
# Google returns two blobs with every purchase:
#   INAPP_PURCHASE_DATA (a JSON string)  \u2014 the "originalJson"
#   INAPP_DATA_SIGNATURE (Base64 RSA-SHA1 signature of the above)
#
# We verify signature = RSA-SHA1(originalJson) using the Base64 DER public key
# from Play Console \u2192 Monetization \u2192 Licensing. This runs BEFORE the network
# call to Google's Play Developer API and catches tampered receipts instantly.
# =============================================================================
GOOGLE_PLAY_PUBLIC_KEY = os.environ.get("GOOGLE_PLAY_PUBLIC_KEY", "").strip()

_PLAY_PUBLIC_KEY_OBJ = None  # lazily loaded cryptography public key


def _load_play_public_key():
    """Load and cache the RSA public key. Returns None if not configured or invalid."""
    global _PLAY_PUBLIC_KEY_OBJ
    if _PLAY_PUBLIC_KEY_OBJ is not None:
        return _PLAY_PUBLIC_KEY_OBJ
    if not GOOGLE_PLAY_PUBLIC_KEY:
        return None
    try:
        import base64 as _b64
        from cryptography.hazmat.primitives.serialization import load_der_public_key
        der = _b64.b64decode(GOOGLE_PLAY_PUBLIC_KEY)
        _PLAY_PUBLIC_KEY_OBJ = load_der_public_key(der)
        return _PLAY_PUBLIC_KEY_OBJ
    except Exception as e:
        logger.error(f"Play Public Key load failed: {e}")
        return None


def verify_play_receipt_signature(original_json: str, signature_b64: str) -> bool:
    """Verify Google Play IAP receipt signature. Returns True on match.

    Uses RSA-SHA1 as specified by the Google Play Billing spec (yes, still SHA-1
    even in 2026 \u2014 that's what Play Services signs with)."""
    key = _load_play_public_key()
    if not key:
        # If no key is configured, we can't verify \u2014 caller decides whether to fail
        # open (allow) or closed (deny). We fail OPEN here so the endpoint still
        # works when the key isn't set (dev environments).
        return False
    try:
        import base64 as _b64
        from cryptography.hazmat.primitives.asymmetric import padding
        from cryptography.hazmat.primitives import hashes
        sig = _b64.b64decode(signature_b64)
        key.verify(
            sig,
            original_json.encode("utf-8"),
            padding.PKCS1v15(),
            hashes.SHA1(),
        )
        return True
    except Exception as e:
        logger.warning(f"Play signature verify failed: {e}")
        return False


async def _verify_google_play(
    product_id: str,
    purchase_token: str,
    is_subscription: bool,
) -> tuple[bool, Optional[int], Dict[str, Any]]:
    """
    Verify a purchase token with Google Play Developer API.

    Requires the `google-api-python-client` and a Service Account JSON with
    "Financial data, orders, and cancellation survey responses" permission on
    the IronLock app in Play Console.
    """
    import json
    from google.oauth2 import service_account  # type: ignore
    from googleapiclient.discovery import build  # type: ignore

    creds_info = json.loads(GOOGLE_PLAY_SERVICE_ACCOUNT_JSON)
    creds = service_account.Credentials.from_service_account_info(
        creds_info,
        scopes=["https://www.googleapis.com/auth/androidpublisher"],
    )
    service = build("androidpublisher", "v3", credentials=creds, cache_discovery=False)

    if is_subscription:
        resp = service.purchases().subscriptions().get(
            packageName=GOOGLE_PLAY_PACKAGE_NAME,
            subscriptionId=product_id,
            token=purchase_token,
        ).execute()
        # paymentState 1 = received, 2 = free trial, 3 = pending deferred upgrade/downgrade
        paid = int(resp.get("paymentState", 0)) in (1, 2)
        ack = int(resp.get("acknowledgementState", 0)) == 1
        expiry = int(resp.get("expiryTimeMillis", "0"))
        return (paid and ack, expiry, resp)
    else:
        resp = service.purchases().products().get(
            packageName=GOOGLE_PLAY_PACKAGE_NAME,
            productId=product_id,
            token=purchase_token,
        ).execute()
        # purchaseState 0 = purchased, 1 = canceled, 2 = pending
        purchased = int(resp.get("purchaseState", 1)) == 0
        ack = int(resp.get("acknowledgementState", 0)) == 1
        return (purchased and ack, None, resp)


# ---- Subscription-state derivation & billing metadata extraction -----
# These helpers extract normalized fields from a Play API subscription
# response so the rest of our code doesn't need to know Play's schema.
def _extract_subscription_metadata(play_resp: Dict[str, Any]) -> Dict[str, Any]:
    """Pull normalized billing/trial fields from a Play API subscription doc.
    Safe on empty dicts (returns all-None) so it can be called even when we
    have no Play API access."""
    if not play_resp:
        return {
            "payment_state": None,
            "is_trial": False,
            "auto_renewing": None,
            "price_amount_micros": None,
            "price_currency_code": None,
            "cancel_reason": None,
            "user_cancellation_time": None,
        }
    ps = play_resp.get("paymentState")
    try:
        ps_int = int(ps) if ps is not None else None
    except (ValueError, TypeError):
        ps_int = None
    # paymentState == 2 means the subscription is in the free trial period.
    is_trial = ps_int == 2

    # priceAmountMicros is a string in Play's response — cast safely.
    micros_raw = play_resp.get("priceAmountMicros")
    try:
        price_micros = int(micros_raw) if micros_raw is not None else None
    except (ValueError, TypeError):
        price_micros = None

    # userCancellationTimeMillis is present when the user has cancelled.
    ucm = play_resp.get("userCancellationTimeMillis")
    try:
        ucm_dt = datetime.fromtimestamp(int(ucm) / 1000, tz=timezone.utc) if ucm else None
    except (ValueError, TypeError):
        ucm_dt = None

    return {
        "payment_state": ps_int,
        "is_trial": is_trial,
        "auto_renewing": bool(play_resp.get("autoRenewing")) if "autoRenewing" in play_resp else None,
        "price_amount_micros": price_micros,
        "price_currency_code": play_resp.get("priceCurrencyCode"),
        "cancel_reason": play_resp.get("cancelReason"),
        "user_cancellation_time": ucm_dt,
    }


# Our normalized subscription-state enum. This is what we surface to the
# admin dashboard so business logic never has to grok Google's raw states.
SUB_STATE_TRIAL = "TRIAL"
SUB_STATE_ACTIVE_PAID = "ACTIVE_PAID"
SUB_STATE_GRACE = "GRACE"                    # payment failed, still access
SUB_STATE_ON_HOLD = "ON_HOLD"                # payment failed, no access
SUB_STATE_PAUSED = "PAUSED"                  # user paused
SUB_STATE_CANCELED_ACTIVE = "CANCELED_ACTIVE"  # canceled but period still valid
SUB_STATE_EXPIRED = "EXPIRED"
SUB_STATE_REVOKED = "REVOKED"                # refunded
SUB_STATE_LIFETIME = "LIFETIME"              # one-time purchase, no expiry

_ALL_SUB_STATES = {
    SUB_STATE_TRIAL, SUB_STATE_ACTIVE_PAID, SUB_STATE_GRACE, SUB_STATE_ON_HOLD,
    SUB_STATE_PAUSED, SUB_STATE_CANCELED_ACTIVE, SUB_STATE_EXPIRED,
    SUB_STATE_REVOKED, SUB_STATE_LIFETIME,
}


def _derive_subscription_state(user_doc: Dict[str, Any], now: datetime) -> str:
    """Compute a subscription_state enum value from the fields we persist.
    Order matters — return the FIRST applicable state (most specific wins).
    Safe against naive vs aware datetimes from legacy Mongo rows."""
    def _lt(a: Optional[datetime], b: datetime) -> bool:
        # Legacy rows may have tz-naive datetimes; coerce to UTC before compare.
        if a is None:
            return False
        if a.tzinfo is None:
            a = a.replace(tzinfo=timezone.utc)
        return a < b

    def _gt(a: Optional[datetime], b: datetime) -> bool:
        if a is None:
            return False
        if a.tzinfo is None:
            a = a.replace(tzinfo=timezone.utc)
        return a > b

    tier = user_doc.get("tier")
    status = (user_doc.get("status") or "").lower()
    is_trial = bool(user_doc.get("is_trial"))
    auto_renewing = user_doc.get("auto_renewing")
    period_end = user_doc.get("current_period_end")

    # Lifetime is terminal & unambiguous
    if tier == "lifetime" or status == "lifetime":
        return SUB_STATE_LIFETIME

    # Explicit terminal states first
    if status == "revoked":
        return SUB_STATE_REVOKED
    if status in ("expired",):
        return SUB_STATE_EXPIRED
    if status == "on_hold":
        return SUB_STATE_ON_HOLD
    if status == "paused":
        return SUB_STATE_PAUSED
    if status == "grace":
        return SUB_STATE_GRACE

    # If period ended already, treat as expired regardless of stale status
    if _lt(period_end, now):
        return SUB_STATE_EXPIRED

    # Trial trumps everything else while active. We check BOTH the
    # explicit `is_trial` flag (set by Play-verified trials) AND the
    # `tier == "trial"` marker (set by our first-timer /trial/start
    # endpoint). Historically the endpoint only set `tier` — so the
    # tier check is what stops legacy trial rows from being miscounted
    # as ACTIVE_PAID. If you're changing this, DOUBLE-check that trial
    # rows aren't leaking into the admin's `active_paid` bucket.
    if (is_trial or tier == "trial") and (period_end is None or _gt(period_end, now)):
        return SUB_STATE_TRIAL

    # Canceled but still within the paid period they already bought
    if status == "canceled" and _gt(period_end, now):
        return SUB_STATE_CANCELED_ACTIVE
    if status == "canceled":
        return SUB_STATE_EXPIRED  # canceled AND past period end

    # Also treat auto_renewing=False as canceled-active if still within period
    if auto_renewing is False and _gt(period_end, now):
        return SUB_STATE_CANCELED_ACTIVE

    # Default happy path
    if status == "active":
        return SUB_STATE_ACTIVE_PAID
    return SUB_STATE_EXPIRED


# Approximate monthly-price mapping when Play API access isn't configured
# yet. Used only as a fallback for MRR estimates on pre-launch environments.
# Values are in the currency's minor unit (paisa / cents).
# Keep in sync with the PRICING dict elsewhere in this file.
_FALLBACK_MONTHLY_PRICE_MINOR = {
    "monthly": {"usd": 499, "inr": 39900},        # ~$4.99 / ₹399
    "annual":  {"usd": 4999 // 12, "inr": 249900 // 12},  # ~ $49.99/yr → per month
    "lifetime": {"usd": 0, "inr": 0},              # not recurring
}


# =============================================================================
# GOOGLE PLAY REAL-TIME DEVELOPER NOTIFICATIONS (RTDN)
# =============================================================================
# Play Store pushes lifecycle events (renewals, cancellations, refunds, holds,
# expiry, etc.) to a Pub/Sub topic. Pub/Sub then forwards those messages to
# THIS endpoint via HTTP POST. We re-fetch the authoritative subscription state
# from the Play Developer API and update our MongoDB.
#
# Setup (one-time):
#   1. Play Console  \u2192 Monetization setup  \u2192 Real-time developer notifications
#      Topic name:  projects/ironlock-502610/topics/play-billing-notifications
#   2. GCP Console   \u2192 Pub/Sub  \u2192 Subscriptions  \u2192 Create push subscription
#      Push endpoint: https://<YOUR-BACKEND-DOMAIN>/api/premium/rtdn
#      Enable authentication (recommended) \u2014 pick your invoker service account.
#   3. (optional) Set env  RTDN_VERIFY_TOKEN=some-random-secret
#      Then in the Pub/Sub subscription "push endpoint URL" use:
#        https://<host>/api/premium/rtdn?token=some-random-secret
#      Any request without that token is rejected.
# =============================================================================

# Enum from Google Play RTDN spec
_SUB_NOTIF_TYPES = {
    1: "SUBSCRIPTION_RECOVERED",
    2: "SUBSCRIPTION_RENEWED",
    3: "SUBSCRIPTION_CANCELED",
    4: "SUBSCRIPTION_PURCHASED",
    5: "SUBSCRIPTION_ON_HOLD",
    6: "SUBSCRIPTION_IN_GRACE_PERIOD",
    7: "SUBSCRIPTION_RESTARTED",
    8: "SUBSCRIPTION_PRICE_CHANGE_CONFIRMED",
    9: "SUBSCRIPTION_DEFERRED",
    10: "SUBSCRIPTION_PAUSED",
    11: "SUBSCRIPTION_PAUSE_SCHEDULE_CHANGED",
    12: "SUBSCRIPTION_REVOKED",
    13: "SUBSCRIPTION_EXPIRED",
}
_ONE_TIME_NOTIF_TYPES = {
    1: "ONE_TIME_PRODUCT_PURCHASED",
    2: "ONE_TIME_PRODUCT_CANCELED",
}

# Types after which the user should NO LONGER have active premium.
_INACTIVE_SUB_TYPES = {3, 5, 12, 13}  # canceled, on hold, revoked, expired
_INACTIVE_ONE_TIME_TYPES = {2}         # canceled/refunded

RTDN_VERIFY_TOKEN = os.environ.get("RTDN_VERIFY_TOKEN", "")

# --- Google Pub/Sub push OIDC verification (SEC-003) ---
# Google Cloud Pub/Sub push subscriptions can attach an OIDC id-token in the
# Authorization header. We verify it using google-auth against Google's public
# keys, checking issuer + audience + service-account email.
PUBSUB_VERIFY_TOKENS = os.environ.get("PUBSUB_VERIFY_TOKENS", "false").lower() == "true"
PUBSUB_OIDC_AUDIENCE = os.environ.get("PUBSUB_OIDC_AUDIENCE", "").strip()
PUBSUB_OIDC_SERVICE_ACCOUNT_EMAIL = os.environ.get("PUBSUB_OIDC_SERVICE_ACCOUNT_EMAIL", "").strip()

# --- Debug RTDN Simulator (dev/CI only — env-gated + prefix-whitelisted) ---
IRONLOCK_DEBUG_TOKEN = os.environ.get("IRONLOCK_DEBUG_TOKEN", "").strip()
# Zerodha Kite Connect app credentials (IronLock owns one Kite app; each user
# logs in to mint their own access_token). api_secret must stay server-side.
KITE_API_KEY = os.environ.get("KITE_API_KEY", "").strip()
KITE_API_SECRET = os.environ.get("KITE_API_SECRET", "").strip()
SIMULATED_DEVICE_PREFIXES = ("sim-", "test-")


async def _process_rtdn_notification(
    notif: Dict[str, Any],
    source: str,          # "rtdn" (real) | "debug" (simulator)
    now: datetime,
) -> Dict[str, Any]:
    """Pure state-machine step: takes a decoded RTDN notification and applies
    the resulting DB mutation. Shared between the real Pub/Sub webhook and
    the debug simulator so both exercise identical code."""

    # --- Test notifications (Play Console "Send test notification") ---------
    if "testNotification" in notif:
        logger.info(f"RTDN[{source}]: testNotification version={notif['testNotification'].get('version')}")
        return {"ok": True, "handled": "test"}

    # --- Subscription lifecycle ---------------------------------------------
    sub_notif = notif.get("subscriptionNotification")
    if sub_notif:
        n_type = int(sub_notif.get("notificationType", 0))
        n_name = _SUB_NOTIF_TYPES.get(n_type, f"UNKNOWN({n_type})")
        product_id = sub_notif.get("subscriptionId", "")
        purchase_token = sub_notif.get("purchaseToken", "")
        logger.info(f"RTDN[{source}] subscription: {n_name} product={product_id} token=...{purchase_token[-8:] if purchase_token else '?'}")

        user = await db.premium_users.find_one(
            {"play_purchase_token": purchase_token},
            {"_id": 0},
        )

        # Re-fetch authoritative state from Play (source of truth). Skipped in
        # debug simulations because we have no real purchase to look up.
        expiry_ms: Optional[int] = None
        verified = False
        play_resp: Dict[str, Any] = {}
        if source == "rtdn" and GOOGLE_PLAY_SERVICE_ACCOUNT_JSON and product_id and purchase_token:
            try:
                verified, expiry_ms, play_resp = await _verify_google_play(
                    product_id=product_id,
                    purchase_token=purchase_token,
                    is_subscription=True,
                )
            except Exception as e:
                logger.warning(f"RTDN[{source}]: Play API refetch failed: {e}")
        elif source == "debug":
            # For simulations, honour an explicit expiry override if the
            # payload set one on the sub notification.
            sim_expiry = sub_notif.get("_sim_expiry_ms")
            if sim_expiry:
                expiry_ms = int(sim_expiry)
            verified = True  # simulated = trusted for state-machine purposes

        current_period_end = (
            datetime.fromtimestamp(expiry_ms / 1000, tz=timezone.utc) if expiry_ms else None
        )
        should_be_active = (n_type not in _INACTIVE_SUB_TYPES) and (
            (current_period_end is None) or (current_period_end > now)
        )
        new_status = "active" if should_be_active else "expired"
        if n_type == 5:  new_status = "on_hold"
        if n_type == 6:  new_status = "grace"
        if n_type == 10: new_status = "paused"
        if n_type == 12: new_status = "revoked"
        if n_type == 3:  new_status = "canceled"

        if user:
            # Extract fresh trial/billing metadata from the re-verified Play resp.
            meta = _extract_subscription_metadata(play_resp)

            merged_for_state = {
                **user,
                "status": new_status,
                "current_period_end": current_period_end,
                "is_trial": bool(meta["is_trial"]) if meta["payment_state"] is not None else bool(user.get("is_trial")),
                "auto_renewing": meta["auto_renewing"] if meta["auto_renewing"] is not None else user.get("auto_renewing"),
            }
            sub_state = _derive_subscription_state(merged_for_state, now)

            update_set = {
                "status": new_status,
                "verified": verified,
                "current_period_end": current_period_end,
                "last_rtdn_type": n_name,
                "last_rtdn_at": now,
                "updated_at": now,
                "subscription_state": sub_state,
            }
            # Only overwrite trial/billing fields when Play gave us fresh values.
            if meta["payment_state"] is not None:
                update_set["is_trial"] = bool(meta["is_trial"])
                update_set["payment_state"] = meta["payment_state"]
                update_set["trial_end"] = current_period_end if meta["is_trial"] else None
            if meta["auto_renewing"] is not None:
                update_set["auto_renewing"] = meta["auto_renewing"]
            if meta["price_amount_micros"] is not None:
                update_set["price_amount_micros"] = meta["price_amount_micros"]
                update_set["price_currency_code"] = meta["price_currency_code"]

            if source == "debug":
                update_set["simulated"] = True
            await db.premium_users.update_one(
                {"play_purchase_token": purchase_token},
                {"$set": update_set},
            )
        else:
            logger.info(f"RTDN[{source}]: no local user for token; storing pending record")
            await db.premium_orders.insert_one({
                "id": str(uuid.uuid4()),
                "device_id": None,
                "tier": PRODUCT_ID_TO_TIER.get(product_id),
                "play_product_id": product_id,
                "play_purchase_token": purchase_token,
                "verified": verified,
                "play_response": play_resp,
                "status": "pending_client_verify",
                "source": source,
                "created_at": now,
            })
        return {"ok": True, "handled": n_name}

    # --- One-time product lifecycle -----------------------------------------
    ot_notif = notif.get("oneTimeProductNotification")
    if ot_notif:
        n_type = int(ot_notif.get("notificationType", 0))
        n_name = _ONE_TIME_NOTIF_TYPES.get(n_type, f"UNKNOWN({n_type})")
        product_id = ot_notif.get("sku", "")
        purchase_token = ot_notif.get("purchaseToken", "")
        logger.info(f"RTDN[{source}] one-time: {n_name} product={product_id} token=...{purchase_token[-8:] if purchase_token else '?'}")

        verified = False
        play_resp: Dict[str, Any] = {}
        if source == "rtdn" and GOOGLE_PLAY_SERVICE_ACCOUNT_JSON and product_id and purchase_token:
            try:
                verified, _, play_resp = await _verify_google_play(
                    product_id=product_id,
                    purchase_token=purchase_token,
                    is_subscription=False,
                )
            except Exception as e:
                logger.warning(f"RTDN[{source}]: Play API one-time refetch failed: {e}")
        elif source == "debug":
            verified = True

        new_status = "revoked" if n_type in _INACTIVE_ONE_TIME_TYPES else "lifetime"

        update_set = {
            "status": new_status,
            "verified": verified,
            "last_rtdn_type": n_name,
            "last_rtdn_at": now,
            "updated_at": now,
        }
        if source == "debug":
            update_set["simulated"] = True
        await db.premium_users.update_one(
            {"play_purchase_token": purchase_token},
            {"$set": update_set},
        )
        return {"ok": True, "handled": n_name}

    # --- Unknown payload ----------------------------------------------------
    logger.warning(f"RTDN[{source}]: unrecognized payload keys={list(notif.keys())}")
    return {"ok": True, "ignored": "unknown"}


def _verify_pubsub_oidc_token(authorization_header: Optional[str]) -> Dict[str, Any]:
    """Verify a Google Cloud Pub/Sub OIDC push token. Raises HTTPException on
    failure. Returns the token payload on success (empty dict when disabled)."""
    if not PUBSUB_VERIFY_TOKENS:
        # Verification disabled globally. Log once per request so ops sees it.
        logger.warning(
            "RTDN: PUBSUB_VERIFY_TOKENS=false — webhook is UNAUTHENTICATED. "
            "MUST be flipped to true before Play Store launch."
        )
        return {}

    if not authorization_header:
        raise HTTPException(401, "Missing Authorization header on RTDN request")

    parts = authorization_header.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise HTTPException(401, "Invalid Authorization header format")

    token = parts[1].strip()
    if not token:
        raise HTTPException(401, "Empty bearer token")

    if not PUBSUB_OIDC_AUDIENCE:
        # Fail-safe: if we're supposed to verify but audience isn't configured,
        # we can't validate binding. Refuse rather than silently trusting.
        raise HTTPException(500, "PUBSUB_OIDC_AUDIENCE not configured")

    try:
        request_adapter = _google_requests.Request()
        payload = _google_id_token.verify_oauth2_token(
            token, request_adapter, audience=PUBSUB_OIDC_AUDIENCE
        )
    except Exception as e:
        logger.warning(f"RTDN: OIDC token verification failed: {e}")
        raise HTTPException(401, "Invalid Pub/Sub OIDC token")

    iss = payload.get("iss")
    if iss not in ("https://accounts.google.com", "accounts.google.com"):
        raise HTTPException(401, f"Unexpected issuer: {iss}")

    if PUBSUB_OIDC_SERVICE_ACCOUNT_EMAIL:
        email = payload.get("email")
        email_verified = payload.get("email_verified")
        if email != PUBSUB_OIDC_SERVICE_ACCOUNT_EMAIL or not email_verified:
            logger.warning(
                f"RTDN: rejecting token; email={email} verified={email_verified}"
            )
            raise HTTPException(401, "Token email does not match expected service account")

    return payload


@api_router.post("/premium/rtdn")
async def rtdn_webhook(request: Request):
    """
    Pub/Sub push endpoint for Google Play Real-Time Developer Notifications.

    Authentication order (SEC-003 hardening):
      1. If PUBSUB_VERIFY_TOKENS=true → require & verify Google OIDC id-token
         in Authorization: Bearer header (audience + iss + service-account
         email checked).
      2. Fallback legacy: query-string token via RTDN_VERIFY_TOKEN.

    Pub/Sub delivers a JSON body like:
        {
          "message": {
            "data": "<base64-encoded-json>",
            "messageId": "...",
            "publishTime": "..."
          },
          "subscription": "projects/.../subscriptions/..."
        }

    We always return 200 quickly so Pub/Sub does not retry \u2014 even on our internal
    errors \u2014 and log everything to db.rtdn_events for audit.
    """
    # --- 1a. OIDC id-token verification (primary) ---------------------------
    _verify_pubsub_oidc_token(request.headers.get("Authorization"))

    # --- 1b. Legacy query-string token guard (secondary) --------------------
    if RTDN_VERIFY_TOKEN:
        token = request.query_params.get("token", "")
        if token != RTDN_VERIFY_TOKEN:
            logger.warning("RTDN: bad legacy token, rejecting")
            raise HTTPException(status_code=401, detail="Invalid RTDN token")

    # --- 2. Parse the Pub/Sub envelope ---------------------------------------
    try:
        envelope = await request.json()
    except Exception as e:
        logger.error(f"RTDN: could not parse JSON body: {e}")
        # 400 tells Pub/Sub the delivery is malformed \u2014 don't retry.
        raise HTTPException(status_code=400, detail="Invalid JSON envelope")

    msg = envelope.get("message") or {}
    data_b64 = msg.get("data") or ""
    if not data_b64:
        # Empty data = test ping from Pub/Sub itself. Ack it.
        logger.info("RTDN: empty message body (Pub/Sub health ping)")
        return {"ok": True, "ignored": "empty"}

    import base64
    import json as _json
    try:
        raw = base64.b64decode(data_b64)
        notif = _json.loads(raw.decode("utf-8"))
    except Exception as e:
        logger.error(f"RTDN: could not decode message data: {e}")
        raise HTTPException(status_code=400, detail="Invalid base64 or JSON")

    now = utcnow()

    # --- 3. Audit log -------------------------------------------------------
    try:
        await db.rtdn_events.insert_one({
            "id": str(uuid.uuid4()),
            "message_id": msg.get("messageId"),
            "publish_time": msg.get("publishTime"),
            "envelope_subscription": envelope.get("subscription"),
            "payload": notif,
            "received_at": now,
        })
    except Exception as e:
        logger.warning(f"RTDN: audit insert failed (continuing): {e}")

    # --- 4. Delegate to shared state-machine helper -------------------------
    return await _process_rtdn_notification(notif, source="rtdn", now=now)


# =============================================================================
# DEBUG RTDN SIMULATOR (dev/CI only) — Option 3: whitelist-scoped
# =============================================================================
# Purpose:
#   Exercise the RTDN state machine without configuring Google Cloud Pub/Sub
#   or making real Play Store purchases. Runs the SAME handler code as the
#   real webhook, so behavior is 1:1 identical.
#
# Safety layers (defense-in-depth):
#   1. Endpoint returns 404 when IRONLOCK_DEBUG_TOKEN is empty — zero attack
#      surface in production if the env var isn't set.
#   2. Bearer token match uses constant-time compare (blocks timing attacks).
#   3. device_id MUST start with "sim-" or "test-". Real production UUIDs
#      look like "f47e5c3e-54cf-4075-9d4d-c57103ecfebf" and never match, so
#      even a leaked debug token cannot grant premium to real users.
#   4. All simulated state carries `simulated: true` in the DB row and every
#      call is audited in db.rtdn_events with source="debug".
# =============================================================================
@api_router.post("/debug/simulate-rtdn")
async def simulate_rtdn(
    payload: DebugSimulateRTDN,
    authorization: Optional[str] = Header(default=None),
):
    # 1. Endpoint disabled unless a debug token is configured.
    if not IRONLOCK_DEBUG_TOKEN:
        raise HTTPException(status_code=404, detail="Not found")

    # 2. Constant-time bearer check.
    import secrets as _secrets
    header_tok = ""
    if authorization and authorization.lower().startswith("bearer "):
        header_tok = authorization.split(" ", 1)[1].strip()
    if not header_tok or not _secrets.compare_digest(header_tok, IRONLOCK_DEBUG_TOKEN):
        raise HTTPException(status_code=401, detail="Invalid debug token")

    # 3. Basic input validation.
    kind = (payload.kind or "").lower()
    if kind not in ("subscription", "one_time", "test"):
        raise HTTPException(400, "kind must be 'subscription' | 'one_time' | 'test'")

    if kind == "test":
        # No device binding needed.
        notif = {"testNotification": {"version": "1.0"}}
    else:
        # 4. Device-ID prefix whitelist — the blast-radius firewall.
        if not payload.device_id or not payload.device_id.startswith(SIMULATED_DEVICE_PREFIXES):
            raise HTTPException(
                400,
                f"device_id must start with one of {SIMULATED_DEVICE_PREFIXES} — refusing to touch real users",
            )
        if not payload.product_id or not payload.purchase_token:
            raise HTTPException(400, "product_id and purchase_token are required")
        if payload.notification_type is None:
            raise HTTPException(400, "notification_type is required")

        tier = PRODUCT_ID_TO_TIER.get(payload.product_id)
        if not tier:
            raise HTTPException(400, f"Unknown product_id: {payload.product_id}")

        # 5. If asked, seed a premium_users row so the state-machine can
        #    find the device on lookup. This mimics what /premium/google-play-verify
        #    normally does after a real purchase.
        if payload.seed_purchase:
            existing = await db.premium_users.find_one(
                {"play_purchase_token": payload.purchase_token},
                {"_id": 0, "device_id": 1},
            )
            if existing and existing.get("device_id") != payload.device_id:
                raise HTTPException(
                    409,
                    "Purchase token already bound to a different simulated device",
                )
            if not existing:
                seed_now = utcnow()
                await db.premium_users.update_one(
                    {"device_id": payload.device_id},
                    {
                        "$set": {
                            "device_id": payload.device_id,
                            "tier": tier,
                            "status": "active" if tier != "lifetime" else "lifetime",
                            "play_product_id": payload.product_id,
                            "play_purchase_token": payload.purchase_token,
                            "verified": True,
                            "simulated": True,
                            "updated_at": seed_now,
                        },
                        "$setOnInsert": {"created_at": seed_now},
                    },
                    upsert=True,
                )

        # 6. Build the notification dict that the state-machine expects.
        if kind == "subscription":
            notif = {
                "version": "1.0",
                "packageName": GOOGLE_PLAY_PACKAGE_NAME,
                "eventTimeMillis": str(int(utcnow().timestamp() * 1000)),
                "subscriptionNotification": {
                    "version": "1.0",
                    "notificationType": int(payload.notification_type),
                    "purchaseToken": payload.purchase_token,
                    "subscriptionId": payload.product_id,
                    # non-standard shim so the helper honours our expiry override:
                    "_sim_expiry_ms": payload.expiry_ms,
                },
            }
        else:  # one_time
            notif = {
                "version": "1.0",
                "packageName": GOOGLE_PLAY_PACKAGE_NAME,
                "eventTimeMillis": str(int(utcnow().timestamp() * 1000)),
                "oneTimeProductNotification": {
                    "version": "1.0",
                    "notificationType": int(payload.notification_type),
                    "purchaseToken": payload.purchase_token,
                    "sku": payload.product_id,
                },
            }

    now = utcnow()
    audit_id = str(uuid.uuid4())

    # 7. Audit log first so failures are still traceable.
    try:
        await db.rtdn_events.insert_one({
            "id": audit_id,
            "source": "debug",
            "message_id": f"sim-{audit_id[:8]}",
            "publish_time": iso(now),
            "envelope_subscription": None,
            "payload": notif,
            "received_at": now,
        })
    except Exception as e:
        logger.warning(f"simulate-rtdn: audit insert failed (continuing): {e}")

    # 8. Run the real state-machine.
    handler_response = await _process_rtdn_notification(notif, source="debug", now=now)

    # 9. Read the resulting DB state for convenient inspection.
    state_after: Optional[Dict[str, Any]] = None
    if payload.device_id:
        state_after = await db.premium_users.find_one(
            {"device_id": payload.device_id}, {"_id": 0}
        )
        if state_after:
            state_after = clean(state_after)

    return {
        "ok": True,
        "audit_id": audit_id,
        "handler_response": handler_response,
        "premium_state_after": state_after,
    }


# =============================================================================
# DEBUG PREMIUM GRANT (dev/QA — walk past the hard paywall while testing)
# =============================================================================
# Purpose:
#   During pre-launch QA the hard paywall blocks internal testers from
#   reaching /(tabs). Rather than exposing an EAS build with a real Play
#   purchase every time, this endpoint lets an authorized dev grant
#   premium to any device_id. The resulting `premium_users` row is
#   flagged `simulated: true, dev_grant: true` so it's auditable and
#   trivially purgeable before Play Store release.
#
# Safety model (same as /debug/simulate-rtdn):
#   1. Endpoint returns 404 when IRONLOCK_DEBUG_TOKEN is empty — no
#      attack surface unless explicitly opted-in.
#   2. Bearer token match uses constant-time compare.
#   3. Body must include confirm="GRANT" so a stray curl can't do this.
#   4. Every grant logs an event in db.rtdn_events with source="debug-grant"
#      so ops can see it.
#
# Difference vs /debug/simulate-rtdn:
#   Simulate-rtdn requires device_id to start with sim-/test- (hard security
#   firewall). This endpoint deliberately drops that restriction so QA can
#   grant to their real device — which is the whole point.
# =============================================================================
@api_router.post("/debug/grant-premium")
async def debug_grant_premium(
    payload: DebugGrantPremium,
    authorization: Optional[str] = Header(default=None),
):
    if not IRONLOCK_DEBUG_TOKEN:
        raise HTTPException(status_code=404, detail="Not found")

    import secrets as _secrets
    header_tok = ""
    if authorization and authorization.lower().startswith("bearer "):
        header_tok = authorization.split(" ", 1)[1].strip()
    if not header_tok or not _secrets.compare_digest(header_tok, IRONLOCK_DEBUG_TOKEN):
        raise HTTPException(status_code=401, detail="Invalid debug token")

    if payload.confirm.strip().upper() != "GRANT":
        raise HTTPException(status_code=400, detail="confirm must be 'GRANT'")

    tier = payload.tier.strip().lower()
    if tier not in ("monthly", "annual", "lifetime", "trader_pro"):
        raise HTTPException(status_code=400, detail="tier must be monthly | annual | lifetime | trader_pro")

    now = utcnow()
    if tier == "lifetime":
        status_val = "lifetime"
        cpe = None
    else:
        status_val = "active"
        days = max(1, min(int(payload.duration_days or 30), 365 * 10))
        cpe = now + timedelta(days=days)

    # Upsert the premium_users row. Marked simulated + dev_grant for audit.
    await db.premium_users.update_one(
        {"device_id": payload.device_id},
        {
            "$set": {
                "device_id": payload.device_id,
                "tier": tier,
                "status": status_val,
                "current_period_end": cpe,
                "verified": True,
                "simulated": True,
                "dev_grant": True,
                "updated_at": now,
            },
            "$setOnInsert": {"created_at": now},
        },
        upsert=True,
    )

    audit_id = str(uuid.uuid4())
    try:
        await db.rtdn_events.insert_one({
            "id": audit_id,
            "source": "debug-grant",
            "message_id": f"grant-{audit_id[:8]}",
            "publish_time": iso(now),
            "envelope_subscription": None,
            "payload": {
                "device_id": payload.device_id,
                "tier": tier,
                "status": status_val,
                "current_period_end": iso(cpe) if cpe else None,
            },
            "received_at": now,
        })
    except Exception as e:
        logger.warning(f"debug-grant audit insert failed (continuing): {e}")

    logger.warning(
        "DEBUG GRANT: device=%s tier=%s status=%s expires=%s — remember to purge before launch",
        payload.device_id[:12], tier, status_val, iso(cpe) if cpe else "never",
    )

    return {
        "ok": True,
        "audit_id": audit_id,
        "device_id": payload.device_id,
        "tier": tier,
        "status": status_val,
        "current_period_end": iso(cpe) if cpe else None,
        "simulated": True,
        "dev_grant": True,
    }


# ------------------------------------------------------------------
#  Debug: send a real FCM push (device or topic)
# ------------------------------------------------------------------
#  Same safety pattern as /debug/simulate-rtdn:
#    * Endpoint returns 404 unless IRONLOCK_DEBUG_TOKEN is set
#    * Bearer-token gated
#    * For target_type="device", the device_id must start with a simulated
#      prefix so we never accidentally spam real users during QA.
@api_router.post("/debug/push-send")
async def debug_push_send(
    payload: PushDebugSend,
    authorization: Optional[str] = Header(default=None),
):
    if not IRONLOCK_DEBUG_TOKEN:
        raise HTTPException(status_code=404, detail="Not found")
    import secrets as _secrets
    header_tok = ""
    if authorization and authorization.lower().startswith("bearer "):
        header_tok = authorization.split(" ", 1)[1].strip()
    if not header_tok or not _secrets.compare_digest(header_tok, IRONLOCK_DEBUG_TOKEN):
        raise HTTPException(status_code=401, detail="Invalid debug token")

    if not push_service.is_available():
        raise HTTPException(503, "FCM Admin SDK not initialized — check FIREBASE_ADMIN_CREDENTIALS")

    tt = (payload.target_type or "").lower()
    if tt not in ("device", "topic"):
        raise HTTPException(400, "target_type must be 'device' or 'topic'")

    if tt == "device":
        # For safety in dev, allow any device_id — but log it.
        dev = await db.devices.find_one({"device_id": payload.target}, {"_id": 0})
        if not dev or not dev.get("fcm_token"):
            raise HTTPException(404, "device has no FCM token registered")
        msg_id = push_service.send_to_device(
            fcm_token=dev["fcm_token"],
            title=payload.title,
            body=payload.body,
            deeplink=payload.deeplink,
            android_channel_id=payload.channel_id or "default",
        )
        return {"sent": bool(msg_id), "message_id": msg_id, "target": "device"}
    else:
        msg_id = push_service.send_to_topic(
            topic=payload.target.strip().lower(),
            title=payload.title,
            body=payload.body,
            deeplink=payload.deeplink,
            android_channel_id=payload.channel_id or "default",
        )
        return {"sent": bool(msg_id), "message_id": msg_id, "target": "topic"}


@api_router.get("/premium/status")
async def premium_status(
    device_id: str,
    authorization: Optional[str] = Header(default=None),
):
    await require_device_owner(device_id, authorization)
    doc = await db.premium_users.find_one({"device_id": device_id}, {"_id": 0})
    if not doc:
        # Even users with no premium_users row can be test devices
        # (e.g. flagged by email allowlist before they've ever hit
        # /trial/start). Resolve exclusions and check by device_id.
        try:
            _excl = await _resolve_test_device_exclusions()
            _is_test = device_id.strip() in _excl["device_ids"]
        except Exception:
            _is_test = False
        return {"active": False, "tier": None, "trial_available": True, "is_test_device": _is_test}
    status = doc.get("status")
    cpe = doc.get("current_period_end")
    if cpe:
        if isinstance(cpe, str):
            try:
                cpe = datetime.fromisoformat(cpe)
            except Exception:
                cpe = None
        if cpe and cpe.tzinfo is None:
            cpe = cpe.replace(tzinfo=timezone.utc)

    # ---- Auto-extend legacy 7-day trials to 30 days --------------------
    # When the trial window was bumped from 7d → 30d, we auto-upgrade any
    # trial that was granted under the old duration. Recompute the target
    # end from `trial_started_at + TRIAL_DURATION_DAYS`; if that's later
    # than the currently-stored `current_period_end`, extend the row so
    # legacy trial users get the same 30-day allowance as new signups.
    # Also revives trials that already "expired" under the 7-day rule
    # but still fall inside the new 30-day window.
    trial_started = doc.get("trial_started_at")
    if (
        doc.get("tier") == "trial"
        and isinstance(trial_started, datetime)
        and not doc.get("fixed_trial_days")
    ):
        ts = trial_started if trial_started.tzinfo else trial_started.replace(tzinfo=timezone.utc)
        target_end = ts + timedelta(days=TRIAL_DURATION_DAYS)
        # Only auto-extend if the target is later than what we have AND
        # the new target is still in the future — never resurrect trials
        # that legitimately timed out per the new duration too.
        needs_extend = (cpe is None) or (target_end > cpe)
        if needs_extend and target_end > utcnow():
            update: Dict[str, Any] = {
                "current_period_end": target_end,
                "updated_at": utcnow(),
            }
            # Also flip an expired-by-old-rule trial back to active.
            if status != "active":
                update["status"] = "active"
                status = "active"
            await db.premium_users.update_one(
                {"device_id": device_id},
                {"$set": update},
            )
            cpe = target_end

    if cpe and cpe < utcnow() and status == "active":
        await db.premium_users.update_one(
            {"device_id": device_id},
            {"$set": {"status": "expired", "updated_at": utcnow()}},
        )
        status = "expired"
    active = status in ("active", "lifetime")
    is_trial = doc.get("tier") == "trial" and status == "active"
    # Trial is "expired" (consumed) when it was a trial row but the
    # time-based expiry check has already flipped `status` off active,
    # OR the row simply became inactive with the trial tier stamp.
    is_trial_expired = doc.get("tier") == "trial" and not active
    # Resolve test-device flag so the client can tag it as an analytics
    # user property (`is_test_device=true`) — lets you filter QA sessions
    # out of any GA4 / Mixpanel dashboard, funnel, or cohort.
    try:
        _excl = await _resolve_test_device_exclusions()
        is_test_device = _is_test_device(doc, _excl)
    except Exception:
        is_test_device = False
    return {
        "active": active,
        "tier": doc.get("tier"),
        "status": status,
        "verified": doc.get("verified", False),
        "current_period_end": iso(cpe) if isinstance(cpe, datetime) else None,
        # Trial-mode fields — the client uses these to render the
        # countdown chip and to decide when to route to the paywall.
        "is_trial": is_trial,
        # A fresh 7-day trial can only be granted when NO premium_users row
        # exists yet (trial/start is idempotent — any existing trial/paid row
        # blocks a new trial). The client uses this to show trial-first copy
        # only when a trial is actually available.
        "trial_available": False,
        # NOTE: `trial_consumed` retained for backwards compat with
        # older clients — same semantics as the new `is_trial_expired`.
        "trial_consumed": is_trial_expired,
        "is_trial_expired": is_trial_expired,
        "trial_started_at": iso(doc["trial_started_at"]) if isinstance(doc.get("trial_started_at"), datetime) else None,
        "trial_ends_at": iso(cpe) if is_trial and isinstance(cpe, datetime) else None,
        # Test-device flag — set to True for admin/QA devices flagged
        # via IRONLOCK_TEST_DEVICE_EMAILS or the `test_devices` collection.
        "is_test_device": is_test_device,
    }


# =============================================================================
# TRIAL — first-timer full-premium pass
# =============================================================================
# Design: the moment a user picks their intent on the intent picker, the
# client calls `POST /api/trial/start`. That creates a premium_users row
# with tier="trial", status="active", current_period_end=None. From that
# point forward every premium-gated feature (nuclear, unlimited duration,
# no ads, market-hours presets) works exactly as if they'd paid.
#
# Consumption: the first lock session that runs for at least
# TRIAL_LOCK_CONSUME_SECONDS (60s by default) flips `status` to "consumed".
# The client sees this on its next `premium/status` poll and routes to
# the paywall. If the user skips the paywall, they land on the Vault at
# the standard free tier (soft-lock only, ads, 1h cap).

class TrialStart(BaseModel):
    device_id: str
    intent: Optional[str] = None  # trading | productivity | both
    # SHA-256(salt + ANDROID_ID). Persists across uninstall/reinstall of
    # the same signed APK — used to detect the "uninstall to reset trial"
    # loophole. Null on Expo Go / web preview / non-Android platforms.
    install_fingerprint: Optional[str] = None
    offer: Optional[Literal["onboarding_7d"]] = None


@api_router.get("/trial/offer")
async def onboarding_trial_offer():
    """Informational only: dates are estimates until /trial/start confirms."""
    now = utcnow()
    return {"offer": "onboarding_7d", "days": 7, "auto_renews": False,
            "server_time": iso(now), "estimated_end": iso(now + timedelta(days=7))}


@api_router.post("/trial/start")
async def trial_start(
    payload: TrialStart,
    authorization: Optional[str] = Header(default=None),
):
    """Grants a first-timer trial. Idempotent — a second call for a
    device that already has ANY entitlement (trial or paid) is a no-op.

    Anti-abuse: if the request carries an install_fingerprint AND that
    fingerprint has already been used to start a trial on ANY device_id,
    we return the existing (consumed) trial as-is and set
    `fingerprint_reused=True`. This blocks the "uninstall & reinstall
    to get a fresh 7-day trial" loophole because ANDROID_ID survives
    reinstall of the same signed APK.
    """
    await require_device_owner(payload.device_id, authorization)
    now = utcnow()

    # ---- 0. Fingerprint required (anti web-preview trial pollution) --
    # Real Android builds ALWAYS return a SHA-256 install fingerprint
    # from `IronLockNativeModule.getInstallFingerprint()`. If the client
    # is missing one, it's either:
    #   (a) a web-preview / Expo Go / non-android runtime, OR
    #   (b) a factory-reset device with a garbage ANDROID_ID.
    # Either way the fingerprint anti-abuse gate can't work — we'd
    # insert a rogue row that inflates trials_active on every visit and
    # provides zero real value. Refuse the insert; client stays on free.
    fp = (payload.install_fingerprint or "").strip()
    if not fp:
        logger.info(
            "trial_start.refused_no_fingerprint device_id=%s intent=%s",
            payload.device_id, payload.intent,
        )
        return {
            "ok": True,
            "created": False,
            "reason": "install_fingerprint_required",
            "tier": "free",
            "status": "free",
            "trial_started_at": None,
            "current_period_end": None,
        }

    # ---- 1. Same-device idempotency (unchanged) ----------------------
    existing = await db.premium_users.find_one(
        {"device_id": payload.device_id},
        {"_id": 0, "tier": 1, "status": 1, "trial_started_at": 1, "current_period_end": 1},
    )
    if existing:
        # If the user already has any entitlement — trial (unused OR
        # expired) or paid — don't clobber it. Return the current shape.
        return {
            "ok": True,
            "created": False,
            "tier": existing.get("tier"),
            "status": existing.get("status"),
            "trial_started_at": iso(existing.get("trial_started_at")) if isinstance(existing.get("trial_started_at"), datetime) else None,
            "current_period_end": iso(existing.get("current_period_end")) if isinstance(existing.get("current_period_end"), datetime) else None,
        }

    # ---- 2. Fingerprint-based anti-abuse -----------------------------
    # Same physical device, but a fresh device_id (i.e. the user just
    # reinstalled the app). Refuse a second trial by attaching the OLD
    # trial's fields to the new device_id and setting fingerprint_reused.
    if fp:
        prior = await db.premium_users.find_one(
            # Any existing trial or paid entitlement tied to this
            # fingerprint. `install_fingerprint` was ONLY added for
            # anti-abuse — rows created before this feature won't have
            # it, and that's fine (they can't collide).
            {"install_fingerprint": fp},
            {"_id": 0, "tier": 1, "status": 1, "trial_started_at": 1,
             "current_period_end": 1, "device_id": 1, "fixed_trial_days": 1},
        )
        if prior:
            # Mirror the prior entitlement onto THIS device_id so the
            # client's premium_status polls resolve to the same value.
            # We copy — not move — so the original device (if the user
            # still has it) keeps working too. This is safe because
            # premium is a per-device row and both point at the same
            # `current_period_end`, which is the real gate.
            mirror_doc = {
                "id": str(uuid.uuid4()),
                "device_id": payload.device_id,
                "tier": prior.get("tier") or "trial",
                "status": prior.get("status") or "active",
                # Mirror the trial flag when the prior row was a trial —
                # otherwise the admin dashboard would miscount the mirror
                # as ACTIVE_PAID once `is_trial` is required (2026-09 fix).
                "is_trial": (prior.get("tier") or "trial") == "trial",
                "current_period_end": prior.get("current_period_end"),
                "verified": False,
                "trial_started_at": prior.get("trial_started_at"),
                "fixed_trial_days": prior.get("fixed_trial_days"),
                "trial_intent": payload.intent,
                "install_fingerprint": fp,
                # Anti-abuse audit trail — how many times has this
                # fingerprint tried to restart the trial?
                "fingerprint_reused_from": prior.get("device_id"),
                "created_at": now,
                "updated_at": now,
            }
            await db.premium_users.insert_one(mirror_doc)
            logger.info(
                "trial_start.fingerprint_reused device_id=%s prior_device=%s",
                payload.device_id, prior.get("device_id"),
            )
            return {
                "ok": True,
                "created": False,
                "fingerprint_reused": True,
                "tier": mirror_doc["tier"],
                "status": mirror_doc["status"],
                "trial_started_at": iso(mirror_doc["trial_started_at"]) if isinstance(mirror_doc["trial_started_at"], datetime) else None,
                "current_period_end": iso(mirror_doc["current_period_end"]) if isinstance(mirror_doc["current_period_end"], datetime) else None,
            }

    # ---- 3. Fresh trial ---------------------------------------------
    trial_days = 7 if payload.offer == "onboarding_7d" else TRIAL_DURATION_DAYS
    trial_end = now + timedelta(days=trial_days)
    doc = {
        "id": str(uuid.uuid4()),
        "device_id": payload.device_id,
        "tier": "trial",
        "status": "active",
        # Explicit trial marker. Both `tier == "trial"` and this flag
        # feed into `_derive_subscription_state()` — belt-and-suspenders
        # so the admin dashboard NEVER miscounts trials as ACTIVE_PAID
        # (which happened before this flag was added — see 2026-09 fix).
        "is_trial": True,
        # The trial timer (30 days). The standard time-based expiry
        # check in `_is_device_premium` auto-downgrades the user once
        # now crosses this timestamp — no scheduled job required.
        "current_period_end": trial_end,
        "verified": False,
        "trial_started_at": now,
        "trial_intent": payload.intent,
        "fixed_trial_days": trial_days if payload.offer == "onboarding_7d" else None,
        # Store the fingerprint (if present) so subsequent reinstalls of
        # this same device are caught by step 2 above.
        "install_fingerprint": fp or None,
        "created_at": now,
        "updated_at": now,
    }
    await db.premium_users.insert_one(doc)
    return {
        "ok": True,
        "created": True,
        "fingerprint_reused": False,
        "tier": "trial",
        "status": "active",
        "trial_started_at": iso(now),
        "current_period_end": iso(trial_end),
    }


@api_router.post("/account/link")
async def link_account(
    payload: AccountLink,
    authorization: Optional[str] = Header(default=None),
):
    """Optionally link an email to a device for cross-device premium restore."""
    await require_device_owner(payload.device_id, authorization)
    if "@" not in payload.email:
        raise HTTPException(status_code=400, detail="Invalid email")
    await db.devices.update_one(
        {"device_id": payload.device_id},
        {"$set": {"linked_email": payload.email.lower(), "linked_at": utcnow()}},
        upsert=True,
    )
    return {"ok": True, "email": payload.email.lower()}


@api_router.post("/account/delete")
async def delete_account(
    payload: AccountDelete,
    authorization: Optional[str] = Header(default=None),
):
    """
    Hard-delete every record tied to a Device ID. Required by Google Play.
    Active premium subscriptions are NOT canceled here — user must cancel in Play Store
    (Google does not allow third parties to cancel subscriptions on behalf of users).
    """
    await require_device_owner(payload.device_id, authorization)
    if payload.confirm.strip().upper() != "DELETE":
        raise HTTPException(status_code=400, detail="Confirmation phrase mismatch — type DELETE")
    did = payload.device_id

    # If this device belongs to a Sign in with Apple account, revoke the Apple
    # grant first (App Store Review Guideline 5.1.1(v)) and delete the user row.
    apple_revoked: Optional[bool] = None
    user_doc = await db.users.find_one({"device_ids": did})
    if user_doc:
        if (user_doc.get("google_sub") or "").startswith("apple:"):
            rt = user_doc.get("apple_refresh_token")
            if rt:
                apple_revoked = await _apple_revoke_token(rt)
        await db.users.delete_one({"id": user_doc["id"]})

    deleted = {}
    for coll in ("devices", "lock_sessions", "focus_stats", "premium_users",
                 "whitelist", "blocklist", "premium_orders"):
        res = await getattr(db, coll).delete_many({"device_id": did})
        deleted[coll] = res.deleted_count
    if user_doc:
        deleted["users"] = 1

    # audit trail (no PII — only timestamp + counts + optional anonymous reason).
    # Use a keyed hash so the device_id can't be brute-force reversed from the log.
    import hashlib as _hashlib
    _hmac_key = (IRONLOCK_JWT_SECRET or "ironlock-audit").encode("utf-8")
    _did_hash = _hashlib.blake2b(did.encode("utf-8"), key=_hmac_key, digest_size=16).hexdigest()
    await db.deletion_log.insert_one({
        "id": str(uuid.uuid4()),
        "device_id_hash": _did_hash,
        "reason": (payload.reason or "")[:200],
        "deleted": deleted,
        "apple_revoked": apple_revoked,
        "deleted_at": utcnow(),
    })

    return {"ok": True, "deleted": deleted, "apple_revoked": apple_revoked}


@api_router.post("/account/web-delete-request")
async def web_delete_request(payload: WebDeleteRequest):
    """
    Public web endpoint for users who already uninstalled. Logs a request that
    operators process manually within 30 days (per Play Store policy).
    """
    if not payload.email and not payload.device_id:
        raise HTTPException(status_code=400, detail="Provide at least an email or device_id")
    await db.deletion_requests.insert_one({
        "id": str(uuid.uuid4()),
        "email": (payload.email or "").lower().strip(),
        "device_id": payload.device_id,
        "note": (payload.note or "")[:500],
        "status": "pending",
        "received_at": utcnow(),
    })
    return {"ok": True, "message": "Your deletion request has been received. We will process it within 30 days and email you a confirmation."}


# =============================================================================
# CRASH TELEMETRY (public — but rate-limited and size-capped)
# =============================================================================
# Receives JS crash reports from the mobile client (see
# /app/frontend/src/lib/crash-reporter.ts). Stored so Play Console's opaque
# `com.facebook.react.common.JavascriptException` signature can be resolved
# to a real JS stack trace on our side.
# =============================================================================
class CrashReportIn(BaseModel):
    message: str = Field(max_length=1000)
    stack: Optional[str] = Field(default=None, max_length=16000)
    fatal: bool = False
    is_promise_rejection: bool = False
    platform: str = Field(max_length=32)
    platform_version: Optional[Any] = None
    app_version: Optional[str] = Field(default=None, max_length=64)
    device_id: Optional[str] = Field(default=None, max_length=64)
    breadcrumbs: List[str] = Field(default_factory=list, max_length=30)
    ts: Optional[int] = None


# Simple in-memory rate limiter per-IP (best-effort — resets on restart).
_CRASH_RL_WINDOW_S = 60
_CRASH_RL_MAX_PER_WINDOW = 15
_CRASH_RL_MAX_KEYS = 5000  # cap dict growth so a churn of IPs can't OOM the process
_crash_rl_state: Dict[str, List[float]] = {}


def _real_client_ip(request: Request) -> str:
    """Resolve the client IP behind the k8s ingress.

    Security note (SEC-103 hardening): the k8s ingress-nginx APPENDS to
    X-Forwarded-For rather than replacing it — so an attacker who sets
    `X-Forwarded-For: spoofed` gets rewritten to `spoofed, real-client`
    by the ingress. The RIGHT-most entry is the value the trusted proxy
    added; anything to the left is client-supplied and MUST NOT be used
    as a security key.

    Order of trust:
      1. `X-Real-IP` — set by the ingress, single value, hardest to spoof.
      2. Right-most `X-Forwarded-For` entry — the ingress-appended hop.
      3. Socket peer (`request.client.host`) — the ingress pod itself.
    """
    xri = request.headers.get("x-real-ip") or request.headers.get("X-Real-IP")
    if xri:
        return xri.strip()
    xff = request.headers.get("x-forwarded-for") or request.headers.get("X-Forwarded-For")
    if xff:
        # Take the RIGHT-most entry: this is what our trusted proxy inserted.
        parts = [p.strip() for p in xff.split(",") if p.strip()]
        if parts:
            return parts[-1]
    return request.client.host if request.client else "unknown"


def _rate_limit_crash(client_ip: str) -> bool:
    import time as _time
    now = _time.time()

    # Guard against unbounded dict growth from IP churn. When the bag is full,
    # drop the oldest half — this is O(n) but only runs on overflow.
    if len(_crash_rl_state) > _CRASH_RL_MAX_KEYS:
        cutoff = now - _CRASH_RL_WINDOW_S
        # remove any IPs whose newest hit is outside the current window
        stale = [ip for ip, buf in _crash_rl_state.items() if not buf or buf[-1] < cutoff]
        for ip in stale:
            _crash_rl_state.pop(ip, None)
        # if still too big, drop arbitrarily to make room
        while len(_crash_rl_state) > _CRASH_RL_MAX_KEYS:
            _crash_rl_state.pop(next(iter(_crash_rl_state)), None)

    bucket = _crash_rl_state.setdefault(client_ip, [])
    # trim entries outside the window
    bucket[:] = [t for t in bucket if now - t < _CRASH_RL_WINDOW_S]
    if len(bucket) >= _CRASH_RL_MAX_PER_WINDOW:
        return False
    bucket.append(now)
    return True


@api_router.post("/telemetry/crash")
async def telemetry_crash(payload: CrashReportIn, request: Request):
    """Receive a client-side JS crash report and persist it for later review."""
    client_ip = _real_client_ip(request)
    if not _rate_limit_crash(client_ip):
        # 200 keeps client happy (fire-and-forget) but we quietly drop.
        return {"ok": True, "throttled": True}

    now = utcnow()
    try:
        await db.crash_logs.insert_one({
            "id": str(uuid.uuid4()),
            "message": payload.message,
            "stack": payload.stack,
            "fatal": payload.fatal,
            "is_promise_rejection": payload.is_promise_rejection,
            "platform": payload.platform,
            "platform_version": payload.platform_version,
            "app_version": payload.app_version,
            "device_id": payload.device_id,
            "breadcrumbs": payload.breadcrumbs[-30:],  # hard cap in DB too
            "client_ip": client_ip,
            "client_ts": payload.ts,
            "received_at": now,
        })
    except Exception as e:
        logger.warning(f"crash_logs insert failed: {e}")

    logger.warning(
        f"CRASH[{payload.platform}] {payload.message[:200]} "
        f"(fatal={payload.fatal}, promise={payload.is_promise_rejection})"
    )
    return {"ok": True}


@api_router.get("/assets/icon-gallery")
async def icon_gallery():
    """List downloadable icon assets for the in-app + Play Console upload."""
    items = []
    icon_dir = Path("/app/backend/static/icons")
    if icon_dir.exists():
        for f in sorted(icon_dir.iterdir()):
            if f.suffix.lower() == ".png":
                items.append({
                    "name": f.name,
                    "size_bytes": f.stat().st_size,
                    "url": f"/api/assets/icons/{f.name}",
                })
    return {"icons": items}


# =============================================================================
# ADMOB REWARDED ADS — Server-Side Verification + Hard Lock time crediting
# =============================================================================
# Business rules:
#   * Free-tier users can only run Soft Lock sessions (duration <= 1h).
#   * To unlock Hard Lock time WITHOUT upgrading, they watch a rewarded ad.
#   * Each fully-watched ad grants `ADMOB_REWARD_SECONDS` (60 min) of Hard
#     Lock credit — banked in `devices.hard_lock_credit_seconds`.
#   * Crediting happens ONLY via Google's SSV callback (ECDSA-verified). The
#     client-side "watched" event is UI-only.
#   * Nonces are single-use, per-device, expire in 10 min, dedup on
#     transaction_id.
# =============================================================================
from services import admob_ssv as _admob_ssv  # noqa: E402

ADMOB_REWARDED_UNIT_ID = os.environ.get(
    "ADMOB_REWARDED_UNIT_ID",
    "ca-app-pub-6740674974745080/8712544169",
)
ADMOB_REWARD_SECONDS = int(os.environ.get("ADMOB_REWARD_SECONDS", "3600"))  # 60 min
ADMOB_CLAIM_TTL_SEC = int(os.environ.get("ADMOB_CLAIM_TTL_SEC", "600"))  # 10 min


class AdRewardClaimRequest(BaseModel):
    device_id: str


class AdRewardClaimResponse(BaseModel):
    nonce: str
    device_id: str
    reward_seconds: int
    expires_at: str


@api_router.post("/ads/reward-claim", response_model=AdRewardClaimResponse)
async def create_reward_claim(
    payload: AdRewardClaimRequest,
    authorization: Optional[str] = Header(default=None),
):
    """Create a single-use nonce that will be echoed back by AdMob SSV.
    Client authenticates as the device owner. Nonce expires in 10 min."""
    await require_device_owner(payload.device_id, authorization)
    now = utcnow()
    nonce = _secrets.token_urlsafe(24)
    expires_at = now + timedelta(seconds=ADMOB_CLAIM_TTL_SEC)
    await db.reward_claims.insert_one({
        "id": str(uuid.uuid4()),
        "nonce": nonce,
        "device_id": payload.device_id,
        "reward_seconds": ADMOB_REWARD_SECONDS,
        "status": "pending",  # pending → credited | expired
        "created_at": now,
        "expires_at": expires_at,
    })
    return AdRewardClaimResponse(
        nonce=nonce,
        device_id=payload.device_id,
        reward_seconds=ADMOB_REWARD_SECONDS,
        expires_at=expires_at.isoformat(),
    )


@api_router.get("/ads/reward-status")
async def get_reward_status(
    device_id: str,
    nonce: str,
    authorization: Optional[str] = Header(default=None),
):
    """Client polls this after showing the ad. Returns whether the SSV
    callback landed and the current bank of hard-lock credit seconds."""
    await require_device_owner(device_id, authorization)
    claim = await db.reward_claims.find_one(
        {"nonce": nonce, "device_id": device_id},
        {"_id": 0, "status": 1, "reward_seconds": 1, "expires_at": 1},
    )
    dev = await db.devices.find_one({"device_id": device_id}, {"_id": 0}) or {}
    return {
        "status": (claim or {}).get("status", "unknown"),
        "reward_seconds": (claim or {}).get("reward_seconds", 0),
        "expires_at": (claim or {}).get("expires_at"),
        "hard_lock_credit_seconds": int(dev.get("hard_lock_credit_seconds") or 0),
    }


@app.get("/api/admob/ssv")
async def admob_ssv_callback(request: Request):
    """Google AdMob SSV callback endpoint.

    Google appends signed query params. We verify the ECDSA signature
    against Google's public keys, then atomically credit the device's
    hard-lock time.

    Returns 200 to Google to prevent unnecessary retries even when we
    decline to credit — see https://developers.google.com/admob/android/ssv
    """
    q = dict(request.query_params)
    raw_qs = request.url.query or ""

    # 1. Verify ad unit matches ours.
    ad_unit = q.get("ad_unit")
    if ad_unit and ad_unit != ADMOB_REWARDED_UNIT_ID:
        logger.warning("SSV callback for wrong ad_unit=%s", ad_unit)
        return JSONResponse({"ok": True}, status_code=200)

    # 2. Verify Google's signature.
    try:
        ok = await _admob_ssv.verify_ssv_callback(raw_qs, q)
    except Exception as e:  # noqa: BLE001
        # Defense-in-depth: Google spec REQUIRES 200 on all SSV callbacks
        # (non-200 triggers retries + can leak internals). Any verifier
        # exception (key-fetch failure, malformed sig bytes, etc.) → decline
        # to credit but still 200.
        logger.warning("SSV verifier raised exception, declining to credit: %s", e)
        return JSONResponse({"ok": True}, status_code=200)
    if not ok:
        logger.warning("SSV signature verification failed")
        # Return 200 so Google doesn't retry — but we don't credit.
        return JSONResponse({"ok": True}, status_code=200)

    # 3. Parse custom_data → { nonce, device_id }
    custom_raw = q.get("custom_data") or ""
    try:
        custom = _json_module.loads(custom_raw)
    except Exception:
        custom = {}
    nonce = str(custom.get("nonce") or "")
    device_id = str(custom.get("device_id") or q.get("user_id") or "")
    txn_id = q.get("transaction_id") or ""
    if not nonce or not device_id or not txn_id:
        logger.warning("SSV missing nonce/device_id/txn_id (custom=%s)", custom_raw)
        return JSONResponse({"ok": True}, status_code=200)

    # 4. Idempotency: if we've already processed this transaction_id, ack + skip.
    dup = await db.reward_claims.find_one({"transaction_id": txn_id}, {"_id": 1})
    if dup:
        logger.info("SSV duplicate txn_id=%s — ignoring", txn_id)
        return JSONResponse({"ok": True}, status_code=200)

    now = utcnow()
    # 5. Atomically flip the claim from pending → credited.
    upd = await db.reward_claims.update_one(
        {
            "nonce": nonce,
            "device_id": device_id,
            "status": "pending",
            "expires_at": {"$gt": now},
        },
        {
            "$set": {
                "status": "credited",
                "transaction_id": txn_id,
                "credited_at": now,
                "ssv_reward_amount": q.get("reward_amount"),
                "ssv_reward_item": q.get("reward_item"),
            },
        },
    )
    if upd.modified_count != 1:
        logger.warning("SSV nonce not found or already used (nonce=%s...)", nonce[:8])
        return JSONResponse({"ok": True}, status_code=200)

    # 6. Credit the device with reward_seconds worth of Hard Lock.
    seconds_to_credit = ADMOB_REWARD_SECONDS
    await db.devices.update_one(
        {"device_id": device_id},
        {
            "$inc": {"hard_lock_credit_seconds": seconds_to_credit},
            "$set": {"updated_at": now},
        },
        upsert=True,
    )
    logger.info(
        "SSV credited device=%s... +%ds (txn=%s)",
        device_id[:8], seconds_to_credit, txn_id,
    )
    return JSONResponse({"ok": True}, status_code=200)


# =============================================================================
# SMART FEATURES — Broker Integration & Circuit Breaker (Trader Pro only)
# =============================================================================
# Highest-tier ("trader_pro") users can connect a brokerage account and arm a
# tilt circuit breaker. When a daily-loss or round-trip-frequency threshold is
# breached, IronLock puts the account into a server-authoritative REDUCE-ONLY
# regime (cancels any order that would open/increase a position; leaves
# position-closing orders alone) and keeps it there until today's market close
# (asymmetric cool-off). Alpaca is wired live; Zerodha / IBKR are connectors.

class BrokerConnectIn(BaseModel):
    device_id: str
    broker: str = ""               # alpaca | zerodha | ibkr (blank for disconnect/sync/panic)
    key_id: str = ""               # alpaca: API key id
    secret_key: str = ""           # alpaca: API secret
    paper: bool = True             # alpaca paper vs live


class CircuitConfigIn(BaseModel):
    device_id: str
    enabled: Optional[bool] = None
    max_daily_drawdown_pct: Optional[float] = None   # e.g. 2.0 → trips at -2%
    max_round_trips_per_hour: Optional[int] = None


async def _device_tier_active(device_id: str) -> Tuple[Optional[str], bool]:
    """Return (tier, is_active) for a device's premium row."""
    doc = await db.premium_users.find_one(
        {"device_id": device_id},
        {"_id": 0, "tier": 1, "status": 1, "current_period_end": 1},
    )
    if not doc:
        return (None, False)
    active = doc.get("status") in _PREMIUM_ACTIVE_STATUSES
    if active and doc.get("tier") not in ("lifetime",):
        cpe = doc.get("current_period_end")
        if isinstance(cpe, datetime):
            if cpe.tzinfo is None:
                cpe = cpe.replace(tzinfo=timezone.utc)
            if cpe < utcnow():
                active = False
    return (doc.get("tier"), active)


async def require_trader_pro(device_id: str, authorization: Optional[str]) -> Dict[str, Any]:
    """Ownership + Trader Pro entitlement gate for Smart Features."""
    ctx = await require_device_owner(device_id, authorization)
    # Smart Features touch broker credentials + an irreversible kill switch,
    # so we never honor the legacy no-token grace window here.
    if ctx.get("auth") == "legacy":
        raise HTTPException(status_code=401, detail="Authentication required for Smart Features")
    tier, active = await _device_tier_active(device_id)
    if tier != "trader_pro" or not active:
        raise HTTPException(
            status_code=403,
            detail={
                "reason": "trader_pro_required",
                "message": "Smart Features are available on the Trader Pro plan.",
            },
        )
    return {"device_id": device_id, "tier": tier}


# Broker secrets are encrypted at rest with a key derived from the app's JWT
# secret (never stored in plaintext in Mongo). Legacy plaintext values still
# decrypt transparently (the decrypt helper returns the input on failure).
def _broker_fernet():
    import base64, hashlib
    from cryptography.fernet import Fernet
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(IRONLOCK_JWT_SECRET.encode()).digest()))


def _enc_secret(s: str) -> str:
    try:
        return _broker_fernet().encrypt(s.encode()).decode()
    except Exception:
        return s


def _dec_secret(s: str) -> str:
    try:
        return _broker_fernet().decrypt(s.encode()).decode()
    except Exception:
        return s


def _mask_tail(s: Optional[str], keep: int = 4) -> Optional[str]:
    if not s:
        return None
    s = str(s)
    return ("•" * max(0, len(s) - keep)) + s[-keep:] if len(s) > keep else s


def _default_circuit_config(device_id: str) -> Dict[str, Any]:
    return {
        "device_id": device_id,
        "enabled": False,
        "max_daily_drawdown_pct": None,
        "max_round_trips_per_hour": None,
    }


def _default_circuit_state(device_id: str) -> Dict[str, Any]:
    return {
        "device_id": device_id,
        "tripped": False,
        "trip_reason": None,
        "trip_detail": None,
        "tripped_at": None,
        "cooloff_until": None,
        "session_date": None,
        "canceled_orders": 0,
    }


def _broker_status_public(conn: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if not conn:
        return {"connected": False, "broker": None}
    cred = conn.get("cred") or {}
    return {
        "connected": conn.get("status") == "connected",
        "broker": conn.get("broker"),
        "paper": bool(conn.get("paper", True)),
        "live_supported": conn.get("broker") in circuit_svc.LIVE_BROKERS,
        "account_masked": _mask_tail(conn.get("account_number")),
        "key_masked": _mask_tail(cred.get("key_id")),
        "last_error": conn.get("last_error"),
        "connected_at": iso(conn["connected_at"]) if isinstance(conn.get("connected_at"), datetime) else None,
    }


@api_router.post("/smart/broker/connect")
async def smart_broker_connect(
    payload: BrokerConnectIn,
    authorization: Optional[str] = Header(default=None),
):
    await require_trader_pro(payload.device_id, authorization)
    broker = payload.broker.strip().lower()
    if broker not in circuit_svc.SUPPORTED_BROKERS:
        raise HTTPException(400, f"Unsupported broker. Choose one of: {', '.join(circuit_svc.SUPPORTED_BROKERS)}")
    if broker == "zerodha":
        raise HTTPException(
            400,
            detail={"reason": "use_zerodha_login", "message": "Connect Zerodha with the Login with Zerodha button."},
        )
    if broker not in circuit_svc.LIVE_BROKERS:
        raise HTTPException(
            400,
            detail={
                "reason": "broker_not_live",
                "message": f"{broker} is coming soon. Alpaca is fully supported today.",
            },
        )
    if not payload.key_id.strip() or not payload.secret_key.strip():
        raise HTTPException(400, "API key and secret are required.")

    now = utcnow()
    conn = {
        "device_id": payload.device_id,
        "broker": broker,
        "paper": bool(payload.paper),
        "cred": {"key_id": payload.key_id.strip(), "secret_key": payload.secret_key.strip()},
    }
    # Validate the keys by fetching the account before we persist.
    try:
        client = circuit_svc.make_client(conn)
        account = await client.get_account()
    except circuit_svc.BrokerError as e:
        raise HTTPException(400, detail={"reason": "broker_connect_failed", "message": str(e)})

    conn.update({
        "status": "connected",
        "last_error": None,
        "account_number": account.get("account_number"),
        "connected_at": now,
        "updated_at": now,
        # Persist the secret encrypted, never in plaintext.
        "cred": {"key_id": payload.key_id.strip(), "secret_key": _enc_secret(payload.secret_key.strip()), "enc": True},
    })
    await db.broker_connections.update_one(
        {"device_id": payload.device_id},
        {"$set": conn, "$setOnInsert": {"created_at": now}},
        upsert=True,
    )
    logger.info("TraderPro broker connected device=%s broker=%s paper=%s", payload.device_id[:8], broker, payload.paper)
    return _broker_status_public(await db.broker_connections.find_one({"device_id": payload.device_id}, {"_id": 0}))


@api_router.get("/smart/broker/status")
async def smart_broker_status(
    device_id: str,
    authorization: Optional[str] = Header(default=None),
):
    await require_trader_pro(device_id, authorization)
    conn = await db.broker_connections.find_one({"device_id": device_id}, {"_id": 0})
    return _broker_status_public(conn)


@api_router.post("/smart/broker/disconnect")
async def smart_broker_disconnect(
    payload: BrokerConnectIn,
    authorization: Optional[str] = Header(default=None),
):
    await require_trader_pro(payload.device_id, authorization)
    await db.broker_connections.delete_one({"device_id": payload.device_id})
    # Disconnecting also clears any armed breaker state.
    await db.circuit_state.delete_one({"device_id": payload.device_id})
    return {"ok": True}


@api_router.get("/smart/circuit/config")
async def smart_circuit_config_get(
    device_id: str,
    authorization: Optional[str] = Header(default=None),
):
    await require_trader_pro(device_id, authorization)
    cfg = await db.circuit_config.find_one({"device_id": device_id}, {"_id": 0}) or _default_circuit_config(device_id)
    return {"config": cfg}


@api_router.put("/smart/circuit/config")
async def smart_circuit_config_put(
    payload: CircuitConfigIn,
    authorization: Optional[str] = Header(default=None),
):
    await require_trader_pro(payload.device_id, authorization)
    cur = await db.circuit_config.find_one({"device_id": payload.device_id}, {"_id": 0}) or _default_circuit_config(payload.device_id)
    sent = payload.model_fields_set
    if "enabled" in sent and payload.enabled is not None:
        cur["enabled"] = bool(payload.enabled)
    # A field present in the request body always applies — an explicit null
    # clears that limit (so the user can switch it off from the app).
    if "max_daily_drawdown_pct" in sent:
        dd = payload.max_daily_drawdown_pct
        cur["max_daily_drawdown_pct"] = None if dd is None or float(dd) <= 0 else round(min(float(dd), 90.0), 2)
    if "max_round_trips_per_hour" in sent:
        rt = payload.max_round_trips_per_hour
        cur["max_round_trips_per_hour"] = None if rt is None or int(rt) <= 0 else min(int(rt), 500)
    cur["device_id"] = payload.device_id
    cur["updated_at"] = utcnow()
    await db.circuit_config.update_one({"device_id": payload.device_id}, {"$set": cur}, upsert=True)
    return {"config": {k: v for k, v in cur.items() if k != "updated_at"}}


async def _run_circuit_sync(device_id: str, *, force_trip: bool = False) -> Dict[str, Any]:
    """Core circuit-breaker evaluation + reduce-only enforcement."""
    conn = await db.broker_connections.find_one({"device_id": device_id}, {"_id": 0})
    if not conn or conn.get("status") != "connected":
        raise HTTPException(400, detail={"reason": "no_broker", "message": "Connect a broker first."})

    cfg = await db.circuit_config.find_one({"device_id": device_id}, {"_id": 0}) or _default_circuit_config(device_id)
    state = await db.circuit_state.find_one({"device_id": device_id}, {"_id": 0}) or _default_circuit_state(device_id)
    now = utcnow()

    try:
        conn_dec = {**conn, "cred": {**(conn.get("cred") or {})}}
        if conn_dec["cred"].get("enc"):
            if conn_dec["cred"].get("secret_key"):
                conn_dec["cred"]["secret_key"] = _dec_secret(conn_dec["cred"]["secret_key"])
            if conn_dec["cred"].get("access_token"):
                conn_dec["cred"]["access_token"] = _dec_secret(conn_dec["cred"]["access_token"])
        client = circuit_svc.make_client(conn_dec, kite_api_key=KITE_API_KEY)
        account = await client.get_account()
        positions = await client.get_positions()
        open_orders = await client.get_open_orders()
        clock = await client.get_clock()
        fills = await client.get_fill_activities(now - timedelta(hours=1))
    except circuit_svc.BrokerError as e:
        upd = {"last_error": str(e), "updated_at": now}
        # Zerodha access tokens expire ~6am daily — flag for re-login.
        if e.status == 403 and conn.get("broker") == "zerodha":
            upd["status"] = "needs_relogin"
        await db.broker_connections.update_one({"device_id": device_id}, {"$set": upd})
        raise HTTPException(502, detail={"reason": "broker_error", "message": str(e)})

    pnl_pct = circuit_svc.daily_pnl_pct(account)
    round_trips = circuit_svc.count_round_trips_last_hour(fills, now)
    market_open = bool(clock.get("is_open"))
    next_close = circuit_svc._parse_iso(clock.get("next_close"))
    market_ts = circuit_svc._parse_iso(clock.get("timestamp")) or now
    session_date = market_ts.date().isoformat()

    # New market day → reset the day's metrics/baseline, but preserve an
    # active cool-off that hasn't elapsed yet (so an after-hours trip still
    # holds the account until the close it was set to).
    if state.get("session_date") != session_date:
        prev = state
        state = _default_circuit_state(device_id)
        state["session_date"] = session_date
        pco = prev.get("cooloff_until")
        if isinstance(pco, datetime) and pco.tzinfo is None:
            pco = pco.replace(tzinfo=timezone.utc)
        if prev.get("tripped") and isinstance(pco, datetime) and now < pco:
            state["tripped"] = True
            state["trip_reason"] = prev.get("trip_reason")
            state["trip_detail"] = prev.get("trip_detail")
            state["tripped_at"] = prev.get("tripped_at")
            state["cooloff_until"] = pco
            state["canceled_orders"] = int(prev.get("canceled_orders") or 0)

    cooloff_until = state.get("cooloff_until")
    if isinstance(cooloff_until, datetime) and cooloff_until.tzinfo is None:
        cooloff_until = cooloff_until.replace(tzinfo=timezone.utc)

    # Asymmetric unlock: a tripped breaker only clears once today's close passes.
    if state.get("tripped") and isinstance(cooloff_until, datetime) and now >= cooloff_until:
        state["tripped"] = False
        state["trip_reason"] = None
        state["trip_detail"] = None

    # Evaluate a new breach (only when not already tripped).
    if not state.get("tripped"):
        breach = None
        if force_trip:
            breach = ("manual", "You hit the panic kill switch")
        elif cfg.get("enabled"):
            breach = circuit_svc.evaluate_breach(cfg, pnl_pct, round_trips)
        if breach:
            reason, detail = breach
            state["tripped"] = True
            state["trip_reason"] = reason
            state["trip_detail"] = detail
            state["tripped_at"] = now
            # Cool-off until today's close (fallback: 4h) — asymmetric lock.
            state["cooloff_until"] = next_close or (now + timedelta(hours=4))
            logger.warning("CIRCUIT TRIPPED device=%s reason=%s (%s)", device_id[:8], reason, detail)

    # Enforce reduce-only while tripped.
    canceled = 0
    pos_by_symbol = circuit_svc.signed_position_qty(positions)
    if state.get("tripped"):
        for o in open_orders:
            if circuit_svc.order_opens_position(o, pos_by_symbol):
                try:
                    await client.cancel(o)
                    canceled += 1
                except circuit_svc.BrokerError:
                    pass
        state["canceled_orders"] = int(state.get("canceled_orders") or 0) + canceled

    co = state.get("cooloff_until")
    if isinstance(co, datetime) and co.tzinfo is None:
        co = co.replace(tzinfo=timezone.utc)
    seconds_until_close = max(0, int((co - now).total_seconds())) if (state.get("tripped") and isinstance(co, datetime)) else 0

    state["device_id"] = device_id
    state["updated_at"] = now
    await db.circuit_state.update_one({"device_id": device_id}, {"$set": state}, upsert=True)

    return {
        "server_time": iso(now),
        "broker": conn.get("broker"),
        "paper": bool(conn.get("paper", True)),
        "account": {
            "equity": circuit_svc._f(account.get("equity")),
            "last_equity": circuit_svc._f(account.get("last_equity")),
            "cash": circuit_svc._f(account.get("cash")),
            "currency": account.get("currency", "USD"),
            "status": account.get("status"),
        },
        "metrics": {
            "daily_pnl_pct": round(pnl_pct, 2) if pnl_pct is not None else None,
            "round_trips_last_hour": round_trips,
            "open_positions": len(positions),
            "open_orders": len(open_orders),
        },
        "market": {"is_open": market_open, "next_close": iso(next_close) if next_close else None},
        "config": {
            "enabled": bool(cfg.get("enabled")),
            "max_daily_drawdown_pct": cfg.get("max_daily_drawdown_pct"),
            "max_round_trips_per_hour": cfg.get("max_round_trips_per_hour"),
        },
        "breaker": {
            "tripped": bool(state.get("tripped")),
            "reason": state.get("trip_reason"),
            "detail": state.get("trip_detail"),
            "tripped_at": iso(state["tripped_at"]) if isinstance(state.get("tripped_at"), datetime) else None,
            "cooloff_until": iso(co) if isinstance(co, datetime) else None,
            "seconds_until_close": seconds_until_close,
            "canceled_orders_total": int(state.get("canceled_orders") or 0),
            "canceled_now": canceled,
        },
    }


@api_router.post("/smart/circuit/sync")
async def smart_circuit_sync(
    payload: BrokerConnectIn,
    authorization: Optional[str] = Header(default=None),
):
    await require_trader_pro(payload.device_id, authorization)
    return await _run_circuit_sync(payload.device_id)


@api_router.post("/smart/circuit/panic")
async def smart_circuit_panic(
    payload: BrokerConnectIn,
    authorization: Optional[str] = Header(default=None),
):
    await require_trader_pro(payload.device_id, authorization)
    return await _run_circuit_sync(payload.device_id, force_trip=True)


# --- Zerodha Kite Connect login flow ---------------------------------------
# IronLock owns one Kite Connect app. The user logs in via Kite; Kite redirects
# to our callback with a request_token (plus the device_id we passed through
# `redirect_params`). The callback exchanges it for a per-user access_token
# using our server-side api_secret, stores it (encrypted), and bounces the
# in-app browser back to the app via its return_url.

@api_router.get("/smart/broker/zerodha/login-url")
async def smart_zerodha_login_url(
    device_id: str,
    return_url: str,
    authorization: Optional[str] = Header(default=None),
):
    await require_trader_pro(device_id, authorization)
    if not KITE_API_KEY or not KITE_API_SECRET:
        raise HTTPException(
            400,
            detail={"reason": "kite_not_configured", "message": "Zerodha isn't configured on the server yet."},
        )
    from urllib.parse import urlencode, quote
    # These come back to our registered redirect URL as query params.
    redirect_params = urlencode({"device_id": device_id, "return_url": return_url})
    login_url = (
        f"https://kite.zerodha.com/connect/login?v=3&api_key={KITE_API_KEY}"
        f"&redirect_params={quote(redirect_params)}"
    )
    return {"login_url": login_url}


def _kite_bounce_html(return_url: str, status: str, message: str = "") -> str:
    from urllib.parse import urlencode
    sep = "&" if "?" in return_url else "?"
    target = f"{return_url}{sep}{urlencode({'broker': 'zerodha', 'status': status})}"
    safe_target = target.replace("'", "%27")
    return (
        "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
        "<title>IronLock</title></head>"
        "<body style='font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#0B0B0F;color:#fff;"
        "display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;padding:24px'>"
        f"<h2 style='margin:0 0 8px'>{'Zerodha connected' if status == 'success' else 'Zerodha login failed'}</h2>"
        f"<p style='color:#9CA3AF;margin:0 0 24px'>{message or 'Returning to IronLock…'}</p>"
        f"<a href='{safe_target}' style='background:#F59E0B;color:#000;text-decoration:none;padding:14px 22px;border-radius:999px;font-weight:700'>Return to IronLock</a>"
        f"<script>setTimeout(function(){{window.location.replace('{safe_target}')}},400);</script>"
        "</body></html>"
    )


@api_router.get("/smart/broker/zerodha/callback")
async def smart_zerodha_callback(
    request: Request,
    request_token: Optional[str] = None,
    status: Optional[str] = None,
    device_id: Optional[str] = None,
    return_url: Optional[str] = None,
):
    # Kite hits this URL directly (no app auth header). Safety comes from the
    # request_token being single-use, short-lived, and only exchangeable with
    # our server-side api_secret.
    from fastapi.responses import HTMLResponse
    ret = return_url or "ironlock://zerodha"
    if status != "success" or not request_token or not device_id:
        return HTMLResponse(_kite_bounce_html(ret, "error", "Login was cancelled or failed."))
    # Only bind to a real, entitled device.
    tier, active = await _device_tier_active(device_id)
    dev = await db.devices.find_one({"device_id": device_id}, {"_id": 1})
    if not dev or tier != "trader_pro" or not active:
        return HTMLResponse(_kite_bounce_html(ret, "error", "This device isn't on Trader Pro."))
    try:
        data = await circuit_svc.KiteClient.exchange_token(KITE_API_KEY, KITE_API_SECRET, request_token.strip())
    except circuit_svc.BrokerError as e:
        logger.warning("Kite exchange failed device=%s: %s", device_id[:8], e)
        return HTMLResponse(_kite_bounce_html(ret, "error", str(e)))
    now = utcnow()
    access_token = data.get("access_token", "")
    await db.broker_connections.update_one(
        {"device_id": device_id},
        {
            "$set": {
                "device_id": device_id,
                "broker": "zerodha",
                "paper": False,
                "cred": {"access_token": _enc_secret(access_token), "enc": True},
                "status": "connected",
                "last_error": None,
                "account_number": data.get("user_id"),
                "connected_at": now,
                "updated_at": now,
            },
            "$setOnInsert": {"created_at": now},
        },
        upsert=True,
    )
    logger.info("TraderPro Zerodha connected device=%s user=%s", device_id[:8], data.get("user_id"))
    return HTMLResponse(_kite_bounce_html(ret, "success", "You can head back to IronLock."))



# --- Server-side background enforcement -------------------------------------
# The whole point of the circuit breaker is to sit in the order-flow loop
# server-side, not only while the app screen is open. This loop periodically
# re-evaluates every armed/connected (or already-tripped) device and enforces
# reduce-only even if the phone is closed or the user is trading in the
# broker's own app. Interval is env-tunable; disabled when set to 0.
CIRCUIT_BG_INTERVAL = int(os.environ.get("IRONLOCK_CIRCUIT_INTERVAL_SECONDS", "60"))


async def _circuit_background_loop():
    logger.info("Circuit breaker background loop started (interval=%ss)", CIRCUIT_BG_INTERVAL)
    while True:
        try:
            ids: List[str] = []
            async for d in db.circuit_config.find({"enabled": True}, {"_id": 0, "device_id": 1}):
                if d.get("device_id"):
                    ids.append(d["device_id"])
            async for s in db.circuit_state.find({"tripped": True}, {"_id": 0, "device_id": 1}):
                did = s.get("device_id")
                if did and did not in ids:
                    ids.append(did)
            for did in ids:
                try:
                    await _run_circuit_sync(did)
                except HTTPException:
                    pass  # no_broker / broker_error for this device — skip
                except Exception as e:
                    logger.warning("circuit bg sync failed device=%s: %s", str(did)[:8], e)
        except Exception as e:
            logger.warning("circuit bg loop iteration error: %s", e)
        await asyncio.sleep(max(15, CIRCUIT_BG_INTERVAL))


@app.on_event("startup")
async def _start_circuit_loop():
    if CIRCUIT_BG_INTERVAL > 0:
        asyncio.create_task(_circuit_background_loop())



# -------- App wiring --------
api_router.include_router(create_setup_router(db, require_device_owner))
app.include_router(api_router)

# Static icon downloads (serves /api/assets/icons/*.png from /app/backend/static/icons)
_ICON_DIR = Path("/app/backend/static/icons")
if _ICON_DIR.exists():
    app.mount("/api/assets/icons", StaticFiles(directory=str(_ICON_DIR)), name="icons")

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger("ironlock")


@app.on_event("startup")
async def on_startup():
    # --- SECURITY POSTURE STARTUP CHECK (SEC-101/102 mitigation) ---
    _security_warnings: List[str] = []
    if ALLOW_LEGACY_DEVICES:
        _security_warnings.append(
            "IRONLOCK_ALLOW_LEGACY_DEVICES=true — device-scoped endpoints accept "
            "unauthenticated calls. Safe for pre-launch rollout, MUST be false for "
            "any production/paid deployment (see SEC-101)."
        )
    if not PUBSUB_VERIFY_TOKENS:
        _security_warnings.append(
            "PUBSUB_VERIFY_TOKENS=false — Google Play RTDN webhook accepts "
            "unauthenticated notifications. Safe for staging, MUST be true for "
            "any production/paid deployment (see SEC-102)."
        )
    if IRONLOCK_DEBUG_TOKEN:
        _security_warnings.append(
            "IRONLOCK_DEBUG_TOKEN is SET — /api/debug/simulate-rtdn is EXPOSED. "
            "This should be empty in production Play Store builds."
        )
    if not GOOGLE_PLAY_SERVICE_ACCOUNT_JSON:
        _security_warnings.append(
            "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON not configured — purchases can only "
            "be verified via client-provided RSA signatures. Configure a service "
            "account before production launch for authoritative verification."
        )
    if not ENFORCE_PREMIUM_SERVER_SIDE:
        _security_warnings.append(
            "IRONLOCK_ENFORCE_PREMIUM=false — premium enforcement is DISABLED "
            "server-side. /lock/start and /lock/extend will grant access without "
            "checking subscription status (SEC-003)."
        )
    if _security_warnings:
        banner = "\n" + "=" * 74 + "\n"
        logger.warning(
            banner
            + "IRONLOCK SECURITY POSTURE — REVIEW BEFORE PRODUCTION LAUNCH\n"
            + banner
            + "\n".join(f"  ⚠  {w}" for w in _security_warnings)
            + "\n" + "=" * 74
        )
    else:
        logger.info("IronLock startup — security posture: production-ready ✓")

    # Indexes
    await db.devices.create_index("device_id", unique=True)
    await db.lock_sessions.create_index([("device_id", 1), ("status", 1)])
    await db.lock_sessions.create_index("id", unique=True)
    await db.focus_stats.create_index("device_id", unique=True)
    await db.premium_users.create_index("device_id", unique=True)
    await db.premium_users.create_index("play_purchase_token", sparse=True)
    # Anti-trial-abuse: lookup by fingerprint on every trial/start call.
    # Sparse — old rows (pre-fingerprint feature) don't carry the field.
    await db.premium_users.create_index("install_fingerprint", sparse=True)
    await db.users.create_index("google_sub", unique=True, sparse=True)
    await db.users.create_index("email", sparse=True)
    # Firebase Phone Auth users are keyed by firebase_uid (E.164 phone
    # is a secondary attribute; uid is the stable Firebase identifier).
    await db.users.create_index("firebase_uid", unique=True, sparse=True)
    await db.users.create_index("phone_number", sparse=True)
    await db.rtdn_events.create_index("message_id", sparse=True)
    await db.rtdn_events.create_index("received_at")
    await db.quotes_pool.create_index("text", unique=True)
    # warm quote pool in background (don't block startup)
    asyncio.create_task(ensure_quote_pool())

    # ---- One-shot data heal: trial rows miscounted as ACTIVE_PAID -----
    # Pre-fix, /trial/start wrote rows with `tier: "trial"` but not
    # `is_trial: True`. Some code paths then stored
    # `subscription_state: "ACTIVE_PAID"` on those rows, so the admin
    # dashboard reported inflated paid counts. This backfill patches
    # both fields on any legacy trial row. Runs once per boot, idempotent,
    # cheap (few thousand rows tops). Remove after production data is
    # confirmed clean.
    asyncio.create_task(_heal_trial_rows())


async def _heal_trial_rows() -> None:
    try:
        # Ensure is_trial=True on every trial-tier row that lacks it.
        r1 = await db.premium_users.update_many(
            {"tier": "trial", "is_trial": {"$ne": True}},
            {"$set": {"is_trial": True, "updated_at": utcnow()}},
        )
        # Any stored `subscription_state = "ACTIVE_PAID"` on a trial row
        # is stale — force re-derive by clearing it (the admin dashboard
        # now always re-derives, but clearing prevents other callers
        # from reading the wrong value).
        r2 = await db.premium_users.update_many(
            {"tier": "trial", "subscription_state": "ACTIVE_PAID"},
            {"$unset": {"subscription_state": ""}, "$set": {"updated_at": utcnow()}},
        )
        if r1.modified_count or r2.modified_count:
            logger.info(
                "trial-row heal: flagged is_trial=True on %d rows, cleared "
                "stale ACTIVE_PAID state on %d rows",
                r1.modified_count, r2.modified_count,
            )
    except Exception as e:  # noqa: BLE001
        logger.warning("trial-row heal failed: %s", e)


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
