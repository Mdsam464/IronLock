"""
Generate the mountain illustration for the redesigned Vault screen footer.

Matches the screenshots: soft blue watercolor mountains with a red flag on
the summit, transparent background so it can sit on the light-blue Vault
background without a seam.
"""
import asyncio
import base64
import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from emergentintegrations.llm.chat import LlmChat, UserMessage  # noqa: E402

OUT = Path("/app/frontend/assets/images/vault-mountain.png")

PROMPT = (
    "A soft flat vector illustration of gently overlapping LAYERED MOUNTAINS "
    "in a pale, airy light-blue palette, with a SMALL BLUE TRIANGULAR PENNANT "
    "FLAG on a slender dark-navy pole planted on the tallest peak. The tallest "
    "peak sits in the CENTER-LEFT and is the most saturated (a light steel "
    "blue around #5EA0FB / #82B8FD) with soft white snow-cap highlights near "
    "the summit; the peaks BEHIND and to the RIGHT get progressively PALER, "
    "fading through #C8E0FD to a very pale #E8F1FD at the far right, giving a "
    "calm hazy depth. 4-5 rounded, smooth, curved peaks — soft and gentle, "
    "NOT sharp geometric triangles. Each layer has a subtle vertical gradient, "
    "slightly darker at the base and lighter toward the ridge. The flag "
    "pennant is medium blue (#2E77EE). Wide panoramic composition, roughly "
    "3:1 aspect ratio, mountains anchored to the bottom edge. Background is "
    "PURE TRANSPARENT (alpha channel) — no sky, no clouds, no sun, no ground, "
    "no text. Only the pale-blue mountain silhouettes and the small flag are "
    "drawn. Modern minimalist mobile-app illustration style like Headspace / "
    "Duolingo onboarding art. Ultra crisp high resolution."
)


async def main() -> None:
    api_key = os.getenv("EMERGENT_LLM_KEY")
    if not api_key:
        raise RuntimeError("EMERGENT_LLM_KEY not set")
    chat = LlmChat(
        api_key=api_key,
        session_id="vault-mountain-illustration",
        system_message="You are a mobile app illustration designer.",
    )
    chat.with_model("gemini", "gemini-3.1-flash-image-preview").with_params(
        modalities=["image", "text"]
    )
    text, images = await chat.send_message_multimodal_response(UserMessage(text=PROMPT))
    if not images:
        raise RuntimeError(f"No image returned. Text: {text[:200]}")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(base64.b64decode(images[0]["data"]))
    print(f"Saved {OUT} ({OUT.stat().st_size:,} bytes)")


if __name__ == "__main__":
    asyncio.run(main())
