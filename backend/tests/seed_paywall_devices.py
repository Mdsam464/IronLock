# Seeds TEST_ premium_users rows for paywall entitlement-state UI tests (paid-active, lapsed-paid, trader_pro, fresh/no-row).
import asyncio
import os
import sys
from datetime import datetime, timedelta, timezone

from motor.motor_asyncio import AsyncIOMotorClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")

DEVICES = {
    "TEST_pw_paid_active": {"tier": "annual", "status": "active", "days": 300},
    "TEST_pw_lapsed_paid": {"tier": "monthly", "status": "expired", "days": -10},
    "TEST_pw_trader_pro": {"tier": "trader_pro", "status": "active", "days": 300},
    "TEST_pw_fresh_new": None,  # no premium_users row at all
}


async def main(cleanup: bool):
    db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    for did, cfg in DEVICES.items():
        await db.premium_users.delete_many({"device_id": did})
        await db.devices.delete_many({"device_id": did})
        if cleanup or cfg is None:
            continue
        now = datetime.now(timezone.utc)
        await db.premium_users.insert_one({
            "device_id": did, "tier": cfg["tier"], "status": cfg["status"], "verified": True,
            "current_period_end": now + timedelta(days=cfg["days"]), "created_at": now, "updated_at": now,
        })
    print("cleaned" if cleanup else "seeded", list(DEVICES))


if __name__ == "__main__":
    asyncio.run(main("--cleanup" in sys.argv))
