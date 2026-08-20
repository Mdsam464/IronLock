"""
Email OTP sender for IronLock — uses Emergent-managed Resend proxy.

Guardrails followed (see integration playbook):
  G1 — sender is our own brand "IronLock", never third-party.
  G2 — email only DELIVERS a code; never asks recipient for a code/password back.
  G3 — the only link is our own privacy policy on the app domain, absolute https.
  G4 — recipient + subject + html come from server-side templates, not caller input.

Never store raw OTPs; the caller is responsible for hashing before persistence.
This module ONLY sends.
"""
from __future__ import annotations

import ipaddress
import logging
import os
import re
from html import escape
from html.parser import HTMLParser
from urllib.parse import urlparse

import httpx
from dotenv import load_dotenv
from fastapi import HTTPException

load_dotenv()
logger = logging.getLogger(__name__)

# Emergent managed email proxy — CONSTANT (never read from env, survives deploy).
EMAIL_BASE_URL = "https://integrations.emergentagent.com"
EMAIL_KEY = os.environ.get("EMERGENT_EMAIL_KEY", "").strip()
EMAIL_FROM_NAME = os.environ.get("EMAIL_FROM_NAME", "IronLock").strip() or "IronLock"
EMAIL_REPLY_TO = os.environ.get("EMAIL_REPLY_TO", "").strip() or None


# ---- Guardrail gate (copied verbatim from playbook, G2 + G3 defense-in-depth) ----
_SHORTENERS = ("bit.ly", "tinyurl.com", "t.co", "is.gd", "cutt.ly", "goo.gl", "rebrand.ly")
_CRED_ASK = (
    "reply with your password", "reply with the code", "send your password", "cvv",
    "send us your password", "enter your password below", "confirm your card number",
    "your full card number", "seed phrase", "recovery phrase", "verify your card",
    "social security number", "confirm your bank details",
)
_HOSTISH = re.compile(r"\b(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})", re.I)


def _host_ok(host: str) -> bool:
    if not host or "xn--" in host:
        return False
    try:
        ipaddress.ip_address(host)
        return False
    except ValueError:
        pass
    return not any(host == s or host.endswith("." + s) for s in _SHORTENERS)


def _same_site(shown: str, real: str) -> bool:
    return shown == real or real.endswith("." + shown) or shown.endswith("." + real)


class _EmailScan(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tags, self.urls, self.anchors = set(), [], []
        self._href, self._text = None, []

    def handle_starttag(self, tag, attrs):
        self.tags.add(tag.lower())
        self.urls += [v for k, v in attrs if k.lower() in ("href", "src") and v]
        if tag.lower() == "a":
            self._href = dict((k.lower(), v) for k, v in attrs).get("href")
            self._text = []

    def handle_data(self, data):
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "a" and self._href is not None:
            self.anchors.append((self._href, "".join(self._text)))
            self._href, self._text = None, []


def _assert_safe_email(subject: str, html: str) -> None:
    scan = _EmailScan()
    scan.feed(html)
    if scan.tags & {"form", "input", "textarea", "select"}:
        raise ValueError("No forms or input fields in email (G2)")
    body = f"{subject}\n{html}".lower()
    for p in _CRED_ASK:
        if p in body:
            raise ValueError(f"Email asks for credentials: {p!r} (G2)")
    for url in scan.urls:
        low = url.strip().lower()
        if low.startswith(("mailto:", "tel:", "cid:", "#")):
            continue
        if not low.startswith("https://"):
            raise ValueError(f"Email links must be absolute https: {url!r} (G3)")
        host = urlparse(low).hostname or ""
        if not _host_ok(host) or urlparse(low).username is not None:
            raise ValueError(f"Shortened/numeric-host/creds-in-URL: {url!r} (G3)")
    for href, text in scan.anchors:
        real = urlparse(href.strip().lower()).hostname or ""
        if not real:
            continue
        for m in _HOSTISH.finditer(text):
            if not _same_site(m.group(1).lower(), real):
                raise ValueError(f"Anchor text {m.group(1)!r} ≠ real host {real!r} (G3)")


async def _send(to: str, subject: str, html: str) -> str | None:
    if not EMAIL_KEY:
        logger.warning("[email] EMERGENT_EMAIL_KEY not configured; skipping send to %s", to[:3])
        return None
    _assert_safe_email(subject, html)
    payload = {"to": [to], "subject": subject, "html": html, "from_name": EMAIL_FROM_NAME}
    if EMAIL_REPLY_TO:
        payload["contact_email"] = EMAIL_REPLY_TO
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(
                f"{EMAIL_BASE_URL}/api/v1/email/send",
                headers={"X-Email-Key": EMAIL_KEY},
                json=payload,
            )
        resp.raise_for_status()
        return (resp.json() or {}).get("id")
    except httpx.HTTPStatusError as e:
        logger.error("[email] send failed: %s %s", e.response.status_code, e.response.text[:200])
        raise HTTPException(status_code=502, detail="Failed to send email")
    except Exception as e:
        logger.error("[email] error: %s", e)
        raise HTTPException(status_code=500, detail="Failed to send email")


async def send_login_otp(to_email: str, otp_code: str) -> str | None:
    """Send a login-code email. Never accepts caller HTML (G4 open-relay defense)."""
    if not otp_code or not otp_code.isdigit() or len(otp_code) != 6:
        raise ValueError("otp_code must be a 6-digit string")
    subject = f"Your {EMAIL_FROM_NAME} login code"
    # Design: mono-spaced large OTP with IronLock blue accent.
    # Note: we DELIVER the code — we never ask the recipient to reply with it.
    html = (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        'style="background:#F7F8FA;padding:32px 0;font-family:Arial,Helvetica,sans-serif;">'
        '<tr><td align="center">'
        '<table role="presentation" width="480" cellpadding="0" cellspacing="0" '
        'style="background:#FFFFFF;border-radius:12px;box-shadow:0 1px 3px rgba(15,23,42,.06);'
        'padding:32px;">'
        f'<tr><td style="text-align:center;font-size:22px;font-weight:700;color:#0F172A;'
        f'padding-bottom:8px;">{escape(EMAIL_FROM_NAME)}</td></tr>'
        '<tr><td style="text-align:center;font-size:14px;color:#475569;padding-bottom:24px;">'
        'Sign in to your account with the code below.</td></tr>'
        '<tr><td align="center" style="padding:20px 0;">'
        '<div style="display:inline-block;font-family:monospace;font-size:36px;letter-spacing:12px;'
        f'font-weight:700;color:#2E7CF6;background:#EFF6FF;padding:16px 24px;border-radius:10px;'
        f'border:1px solid #DBEAFE;">{escape(otp_code)}</div>'
        '</td></tr>'
        '<tr><td style="text-align:center;font-size:13px;color:#64748B;padding-top:24px;">'
        'This code expires in <strong>10 minutes</strong>. If you didn\'t request it, '
        'you can safely ignore this email — no changes will be made.</td></tr>'
        '<tr><td style="border-top:1px solid #E2E8F0;margin-top:24px;padding-top:16px;'
        'font-size:11px;color:#94A3B8;text-align:center;">'
        f'Sent by {escape(EMAIL_FROM_NAME)}. We will never ask you to share this code, '
        'your password, or your payment details by email.</td></tr>'
        '</table></td></tr></table>'
    )
    return await _send(to_email, subject, html)
