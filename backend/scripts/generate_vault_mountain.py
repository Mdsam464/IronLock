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
    "A soft painterly illustration of overlapping layered mountains rendered "
    "in cool blues, with a SMALL BLUE TRIANGULAR FLAG (not red) planted on "
    "the tallest peak. The mountains are ROUNDED and gentle, not sharp — "
    "each peak has a slight snow-cap edge and soft curved silhouettes. "
    "4 to 5 overlapping peaks arranged with the tallest peak in the "
    "center-left, using a palette from deep steel blue (#3B82F6) at the "
    "back to very pale sky blue (#DBEAFE / #E0F2FE) at the front. Each "
    "layer has a subtle vertical gradient (darker at the bottom, lighter "
    "at the top) to give an airy watercolor feel. The flag is a small "
    "triangular pennant in medium blue (#2563EB) on a slender dark navy "
    "pole atop the tallest peak. Wide panoramic composition, ~3:1 aspect "
    "ratio. Background is PURE TRANSPARENT (alpha channel) — no sky, no "
    "clouds, no sun, no ground below the mountains. Only the mountain "
    "silhouettes and flag are drawn. Soft painterly flat-illustration "
    "style like Duolingo achievement art or Headspace onboarding — NOT "
    "sharp geometric triangles. Ultra crisp high resolution."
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
