"""
IronLock Backend — Server-synced Nuclear Timer + AI Quotes + Stripe Premium + Whitelist/Blocklist.
All MongoDB responses exclude _id. All times in UTC.
"""
from fastapi import FastAPI, APIRouter, HTTPException, Header, Request
from fastapi.responses import JSONResponse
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
from typing import List, Optional, Dict, Any
from datetime import datetime, timezone, timedelta

import stripe
from emergentintegrations.llm.chat import LlmChat, UserMessage

# -------- Setup --------
ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY", "")
STRIPE_API_KEY = os.environ.get("STRIPE_API_KEY", "")
STRIPE_WEBHOOK_SECRET = os.environ.get("STRIPE_WEBHOOK_SECRET", "")
stripe.api_key = STRIPE_API_KEY

app = FastAPI(title="IronLock API")
api_router = APIRouter(prefix="/api")

# -------- Constants --------
QUOTE_POOL_TARGET = 30  # keep at least this many AI quotes cached

PRESET_BLOCKLIST = {
    "social_media": [
        {"package": "com.instagram.android", "name": "Instagram"},
        {"package": "com.zhiliaoapp.musically", "name": "TikTok"},
        {"package": "com.facebook.katana", "name": "Facebook"},
        {"package": "com.twitter.android", "name": "X (Twitter)"},
        {"package": "com.snapchat.android", "name": "Snapchat"},
        {"package": "com.reddit.frontpage", "name": "Reddit"},
        {"package": "com.google.android.youtube", "name": "YouTube"},
        {"package": "com.linkedin.android", "name": "LinkedIn"},
        {"package": "com.pinterest", "name": "Pinterest"},
    ],
    "adult": [
        # Domain-level — VPN sinkhole handles these. App package list intentionally minimal.
        {"domain": "pornhub.com"},
        {"domain": "xvideos.com"},
        {"domain": "xnxx.com"},
        {"domain": "redtube.com"},
        {"domain": "youporn.com"},
        {"domain": "xhamster.com"},
        {"domain": "onlyfans.com"},
        {"domain": "stripchat.com"},
    ],
    "gambling": [
        {"domain": "bet365.com"},
        {"domain": "dafabet.com"},
        {"domain": "1xbet.com"},
        {"domain": "pokerstars.com"},
        {"domain": "draftkings.com"},
        {"domain": "fanduel.com"},
    ],
}

PRICING = {
    "monthly": {"inr": 9900, "usd": 699, "label": "Monthly Momentum"},
    "annual": {"inr": 59900, "usd": 4999, "label": "Annual Mastery"},
    "lifetime": {"inr": 199900, "usd": 9999, "label": "Lifetime Freedom"},
}

# -------- Models --------
class DeviceRegister(BaseModel):
    device_id: Optional[str] = None
    platform: Optional[str] = "android"


class LockStart(BaseModel):
    device_id: str
    duration_seconds: int = Field(gt=0, le=60 * 60 * 24 * 365)
    categories: List[str] = []  # social_media, adult, gambling
    custom_block_packages: List[str] = []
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
    currency: str = "usd"  # inr | usd
    success_url: str
    cancel_url: str


class AccountLink(BaseModel):
    device_id: str
    email: str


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


@api_router.get("/server-time")
async def server_time():
    """Authoritative server time — used by client for anti-cheat verification."""
    now = utcnow()
    return {"server_time": iso(now), "epoch_ms": int(now.timestamp() * 1000)}


@api_router.post("/devices/register")
async def register_device(payload: DeviceRegister):
    device_id = payload.device_id or str(uuid.uuid4())
    existing = await db.devices.find_one({"device_id": device_id}, {"_id": 0})
    if existing:
        await db.devices.update_one(
            {"device_id": device_id},
            {"$set": {"last_seen": utcnow()}},
        )
        return {"device_id": device_id, "new": False}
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
    return {"device_id": device_id, "new": True}


@api_router.post("/lock/start")
async def lock_start(payload: LockStart):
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
        "whitelist_packages": payload.whitelist_packages[:3],
        "status": "active",
        "created_at": now,
    }
    await db.lock_sessions.insert_one(session)

    # snapshot whitelist
    await db.whitelist.update_one(
        {"device_id": payload.device_id},
        {"$set": {"packages": payload.whitelist_packages[:3], "updated_at": now}},
        upsert=True,
    )
    return clean(session)


@api_router.get("/lock/status")
async def lock_status(device_id: str):
    """Server-authoritative status. Ignores client clock entirely."""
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
        "whitelist_packages": session.get("whitelist_packages", []),
        "server_time": iso(now),
    }


@api_router.post("/lock/extend")
async def lock_extend(device_id: str, extra_seconds: int):
    """Add time to an active lock. CANNOT reduce — Nuclear."""
    if extra_seconds <= 0:
        raise HTTPException(status_code=400, detail="Can only extend, never reduce")
    session = await db.lock_sessions.find_one(
        {"device_id": device_id, "status": "active"}, {"_id": 0}
    )
    if not session:
        raise HTTPException(status_code=404, detail="No active lock")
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


@api_router.get("/stats")
async def get_stats(device_id: str):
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
async def get_whitelist(device_id: str):
    w = await db.whitelist.find_one({"device_id": device_id}, {"_id": 0})
    if not w:
        return {"device_id": device_id, "packages": []}
    return clean(w)


@api_router.post("/whitelist")
async def set_whitelist(payload: WhitelistSet):
    if len(payload.packages) > 3:
        raise HTTPException(status_code=400, detail="Max 3 whitelist apps")
    await db.whitelist.update_one(
        {"device_id": payload.device_id},
        {"$set": {"packages": payload.packages, "updated_at": utcnow()}},
        upsert=True,
    )
    return {"ok": True, "packages": payload.packages}


@api_router.get("/blocklist")
async def get_blocklist(device_id: str):
    b = await db.blocklist.find_one({"device_id": device_id}, {"_id": 0})
    if not b:
        return {
            "device_id": device_id,
            "categories": ["social_media", "adult"],
            "custom_packages": [],
        }
    return clean(b)


@api_router.post("/blocklist")
async def set_blocklist(payload: BlocklistSet):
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
                    "badge": "Save 50%",
                },
                {
                    "tier": "lifetime",
                    "label": PRICING["lifetime"]["label"],
                    "amount_minor": PRICING["lifetime"][c],
                    "amount_display": _format_amount(PRICING["lifetime"][c], c),
                    "billing": "one-time",
                    "badge": "Best Value",
                },
            ],
        }
    return PRICING


def _format_amount(minor: int, currency: str) -> str:
    if currency == "inr":
        return f"₹{minor // 100:,}" + (f".{minor % 100:02d}" if minor % 100 else "")
    return f"${minor / 100:,.2f}"


@api_router.post("/premium/checkout")
async def create_checkout(payload: CheckoutRequest, request: Request):
    if payload.tier not in PRICING:
        raise HTTPException(status_code=400, detail="Invalid tier")
    currency = payload.currency.lower()
    if currency not in ("inr", "usd"):
        raise HTTPException(status_code=400, detail="Invalid currency")
    if not STRIPE_API_KEY:
        raise HTTPException(status_code=500, detail="Stripe not configured")

    amount = PRICING[payload.tier][currency]
    label = PRICING[payload.tier]["label"]
    mode = "payment" if payload.tier == "lifetime" else "subscription"

    line_item = {
        "quantity": 1,
        "price_data": {
            "currency": currency,
            "product_data": {"name": f"IronLock — {label}"},
            "unit_amount": amount,
        },
    }
    if mode == "subscription":
        line_item["price_data"]["recurring"] = {
            "interval": "month" if payload.tier == "monthly" else "year"
        }

    try:
        session = stripe.checkout.Session.create(
            mode=mode,
            success_url=payload.success_url + "?session_id={CHECKOUT_SESSION_ID}",
            cancel_url=payload.cancel_url,
            line_items=[line_item],
            client_reference_id=payload.device_id,
            metadata={
                "device_id": payload.device_id,
                "tier": payload.tier,
                "currency": currency,
            },
        )
    except Exception as e:
        logger.error(f"Stripe checkout error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

    # log pending order
    await db.premium_orders.insert_one({
        "id": str(uuid.uuid4()),
        "device_id": payload.device_id,
        "tier": payload.tier,
        "currency": currency,
        "amount_minor": amount,
        "stripe_session_id": session.id,
        "status": "pending",
        "created_at": utcnow(),
    })

    return {"session_id": session.id, "url": session.url}


@api_router.get("/premium/session-status")
async def premium_session_status(session_id: str):
    """Mobile client polls this after returning from Stripe Checkout to confirm payment."""
    if not STRIPE_API_KEY:
        raise HTTPException(status_code=500, detail="Stripe not configured")
    try:
        session = stripe.checkout.Session.retrieve(session_id)
    except Exception as e:
        raise HTTPException(status_code=404, detail=str(e))

    paid = session.payment_status == "paid"
    if paid:
        device_id = (session.metadata or {}).get("device_id")
        tier = (session.metadata or {}).get("tier")
        currency = (session.metadata or {}).get("currency", "usd")
        if device_id and tier:
            now = utcnow()
            current_period_end = None
            if tier != "lifetime" and session.subscription:
                try:
                    sub = stripe.Subscription.retrieve(session.subscription)
                    if sub.get("current_period_end"):
                        current_period_end = datetime.fromtimestamp(sub["current_period_end"], tz=timezone.utc)
                except Exception:
                    pass

            await db.premium_users.update_one(
                {"device_id": device_id},
                {
                    "$set": {
                        "device_id": device_id,
                        "tier": tier,
                        "currency": currency,
                        "status": "active" if tier != "lifetime" else "lifetime",
                        "stripe_subscription_id": session.subscription,
                        "stripe_customer_id": session.customer,
                        "current_period_end": current_period_end,
                        "updated_at": now,
                    },
                    "$setOnInsert": {"created_at": now},
                },
                upsert=True,
            )
            await db.premium_orders.update_one(
                {"stripe_session_id": session_id},
                {"$set": {"status": "paid", "paid_at": now}},
            )
    return {"paid": paid, "payment_status": session.payment_status}


@api_router.post("/premium/webhook")
async def stripe_webhook(request: Request, stripe_signature: str = Header(None, alias="Stripe-Signature")):
    body = await request.body()
    try:
        if STRIPE_WEBHOOK_SECRET and STRIPE_WEBHOOK_SECRET != "whsec_test_placeholder":
            event = stripe.Webhook.construct_event(body, stripe_signature, STRIPE_WEBHOOK_SECRET)
        else:
            import json
            event = json.loads(body)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Webhook error: {e}")

    etype = event.get("type")
    data_obj = event.get("data", {}).get("object", {})

    if etype == "checkout.session.completed":
        metadata = data_obj.get("metadata") or {}
        device_id = metadata.get("device_id")
        tier = metadata.get("tier")
        currency = metadata.get("currency", "usd")
        if device_id and tier:
            now = utcnow()
            await db.premium_users.update_one(
                {"device_id": device_id},
                {
                    "$set": {
                        "tier": tier,
                        "currency": currency,
                        "status": "active" if tier != "lifetime" else "lifetime",
                        "stripe_subscription_id": data_obj.get("subscription"),
                        "stripe_customer_id": data_obj.get("customer"),
                        "updated_at": now,
                    },
                    "$setOnInsert": {"device_id": device_id, "created_at": now},
                },
                upsert=True,
            )
    elif etype == "customer.subscription.deleted":
        sub_id = data_obj.get("id")
        if sub_id:
            await db.premium_users.update_one(
                {"stripe_subscription_id": sub_id},
                {"$set": {"status": "canceled", "updated_at": utcnow()}},
            )
    return {"ok": True}


@api_router.get("/premium/status")
async def premium_status(device_id: str):
    doc = await db.premium_users.find_one({"device_id": device_id}, {"_id": 0})
    if not doc:
        return {"active": False, "tier": None}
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
        if cpe and cpe < utcnow() and status == "active":
            await db.premium_users.update_one(
                {"device_id": device_id},
                {"$set": {"status": "expired", "updated_at": utcnow()}},
            )
            status = "expired"
    active = status in ("active", "lifetime")
    return {
        "active": active,
        "tier": doc.get("tier"),
        "currency": doc.get("currency"),
        "status": status,
        "current_period_end": iso(cpe) if isinstance(cpe, datetime) else None,
    }


@api_router.post("/account/link")
async def link_account(payload: AccountLink):
    """Optionally link an email to a device for cross-device premium restore."""
    if "@" not in payload.email:
        raise HTTPException(status_code=400, detail="Invalid email")
    await db.devices.update_one(
        {"device_id": payload.device_id},
        {"$set": {"linked_email": payload.email.lower(), "linked_at": utcnow()}},
        upsert=True,
    )
    return {"ok": True, "email": payload.email.lower()}


# -------- App wiring --------
app.include_router(api_router)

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
    # Indexes
    await db.devices.create_index("device_id", unique=True)
    await db.lock_sessions.create_index([("device_id", 1), ("status", 1)])
    await db.lock_sessions.create_index("id", unique=True)
    await db.focus_stats.create_index("device_id", unique=True)
    await db.premium_users.create_index("device_id", unique=True)
    await db.quotes_pool.create_index("text", unique=True)
    # warm quote pool in background (don't block startup)
    asyncio.create_task(ensure_quote_pool())


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
