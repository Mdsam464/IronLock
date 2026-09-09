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
    "A minimalist stylized illustration of blue watercolor mountains with a "
    "small red flag planted on the tallest summit. The mountains overlap in "
    "layered peaks — 3 to 4 peaks arranged left-to-right with the tallest "
    "in the center-left, using shades from deep navy (#1E3A8A) at the back "
    "to soft baby blue (#DBEAFE) at the front. Each peak has crisp geometric "
    "edges and clean flat-color fills, NOT photorealistic. The flag is a "
    "small triangular red pennant (#DC2626) on a slender dark pole atop the "
    "tallest peak. Wide banner/panoramic composition — 3:1 aspect ratio, "
    "16:9 or wider. The background is pure transparent (alpha channel), NO "
    "sky, NO clouds, NO sun, NO ground below the mountains. Only the "
    "mountain silhouettes and flag are drawn. Flat vector art style, sharp "
    "clean edges, motivational-app aesthetic like Duolingo achievement art. "
    "Ultra-crisp, high resolution."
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
