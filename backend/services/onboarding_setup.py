"""Validated onboarding preferences; no permissions or lock status supplied by clients."""
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field, model_validator

Goal = Literal["trading", "study", "productivity", "adult"]
Website = Literal["social_media", "entertainment", "news", "adult"]


class FocusRules(BaseModel):
    model_config = ConfigDict(extra="forbid")
    blockedApps: list[str] = Field(default_factory=list, max_length=100)
    blockedWebsites: list[Website] = Field(default_factory=list, max_length=4)
    sessionMinutes: int = Field(default=60, ge=5, le=240)
    breakMinutes: int = Field(default=10, ge=1, le=60)


class TradingHours(BaseModel):
    model_config = ConfigDict(extra="forbid")
    openHour: int = Field(default=9, ge=0, le=23)
    openMinute: int = Field(default=15, ge=0, le=59)
    closeHour: int = Field(default=15, ge=0, le=23)
    closeMinute: int = Field(default=30, ge=0, le=59)
    includeWeekends: bool = False


class Setup(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: Literal[1] = 1
    primaryGoal: Goal
    additionalGoals: list[Goal] = Field(default_factory=list, max_length=3)
    tradingApps: list[str] = Field(default_factory=list, max_length=100)
    dailyTradeLimit: int = Field(default=3, ge=1, le=100)
    cooldownMinutes: int = Field(default=15, ge=5, le=120)
    tradingHours: TradingHours
    focusRules: dict[Literal["study", "productivity", "adult"], FocusRules]
    lockMinutes: Literal[30, 60, 120, 240] = 120

    @model_validator(mode="after")
    def validate_choices(self):
        if set(self.focusRules) != {"study", "productivity", "adult"}:
            raise ValueError("All three focus profiles are required")
        if self.primaryGoal in self.additionalGoals or len(set(self.additionalGoals)) != len(self.additionalGoals):
            raise ValueError("Goals must be unique")
        packages = self.tradingApps + [p for rule in self.focusRules.values() for p in rule.blockedApps]
        if any(not p or len(p) > 180 or "." not in p or not all(c.isalnum() or c in "._" for c in p) for p in packages):
            raise ValueError("Invalid Android package name")
        return self


class SaveSetup(BaseModel):
    model_config = ConfigDict(extra="forbid")
    device_id: str = Field(min_length=8, max_length=200)
    setup: Setup


class SetupResponse(BaseModel):
    setup: Setup | None = None
    updated_at: str | None = None


def create_setup_router(db, require_device_owner):
    router = APIRouter(prefix="/onboarding")

    @router.get("/setup", response_model=SetupResponse)
    async def read_setup(device_id: str, authorization: str | None = Header(default=None)):
        await require_device_owner(device_id, authorization)
        doc = await db.devices.find_one({"device_id": device_id}, {"_id": 0, "onboarding_setup": 1, "setup_updated_at": 1}) or {}
        return SetupResponse(setup=doc.get("onboarding_setup"), updated_at=doc.get("setup_updated_at"))

    @router.put("/setup", response_model=SetupResponse)
    async def save_setup(payload: SaveSetup, authorization: str | None = Header(default=None)):
        await require_device_owner(payload.device_id, authorization)
        active = await db.lock_sessions.find_one({"device_id": payload.device_id, "status": "active"}, {"_id": 0, "ends_at": 1})
        if active:
            end = active["ends_at"]
            if isinstance(end, str):
                end = datetime.fromisoformat(end)
            if end.replace(tzinfo=end.tzinfo or timezone.utc) > datetime.now(timezone.utc):
                raise HTTPException(409, "Your rules cannot change during an active lock.")
        now = datetime.now(timezone.utc).isoformat()
        result = await db.devices.update_one({"device_id": payload.device_id}, {"$set": {"onboarding_setup": payload.setup.model_dump(), "setup_updated_at": now}})
        if not result.matched_count:
            raise HTTPException(404, "Register this device before saving setup.")
        return SetupResponse(setup=payload.setup, updated_at=now)

    return router