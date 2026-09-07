"""
IronLock app icon generator — creates 3 variations using Gemini Nano Banana.

Design brief (locked in by user):
  • Direction: SLEEK FINTECH — matte black canvas, premium indigo→cyan gradient
  • Language: PREMIUM & MINIMAL — friendlier for broad Play Store appeal
  • Format: 1024×1024 PNG, subject centered with safe-zone padding, no text

Output: /tmp/ironlock_icon_v{1,2,3}.png
"""
import asyncio
import base64
import os
import sys
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from emergentintegrations.llm.chat import LlmChat, UserMessage  # noqa: E402

OUT_DIR = Path("/tmp")
OUT_DIR.mkdir(exist_ok=True)

# Three tightly-scoped prompts — all share the same brand DNA but explore
# different angles on the padlock silhouette so the user has real choice.
PROMPTS = {
    "v1_classic_lock": (
        "A minimalist premium mobile app icon of a modern padlock, dead-center "
        "on a matte black square canvas. The padlock body is rendered as a "
        "smooth, chunky, rounded-square shape with subtle bevel edges, filled "
        "with a rich metallic gradient going from deep indigo (top-left, "
        "#1E1B4B) to bright cyan (bottom-right, #22D3EE). The shackle (the "
        "curved top part) is a thick rounded arc in cool silver-blue "
        "(#94A3B8). A tiny cyan glow sits inside a small circular keyhole in "
        "the center of the lock body. The whole padlock takes up ~65% of the "
        "canvas with generous padding on all sides (safe-zone for Android "
        "adaptive icons). Deep matte-black background (#050505) with a very "
        "subtle radial vignette behind the lock so it feels premium and "
        "trustworthy. No text, no letters, no border. Flat vector app-icon "
        "style, sharp clean edges, banking-app aesthetic like Revolut, N26, "
        "Cred. Ultra crisp 1024x1024 output."
    ),
    "v2_shield_lock": (
        "A minimalist premium mobile app icon combining a hexagonal shield "
        "with a subtle padlock silhouette inside. The hexagonal shield is "
        "dead-center on a matte black square canvas, taking up ~65% of the "
        "canvas with generous safe-zone padding on all sides. The shield is "
        "filled with a rich metallic gradient from deep indigo (top-left, "
        "#1E1B4B) to bright cyan (bottom-right, #22D3EE), with a soft glossy "
        "highlight in the top-left corner. Inside the shield, an elegant "
        "minimal keyhole shape in a slightly lighter cyan (#67E8F9) hints at "
        "a padlock without being literal. Very thin cool-silver border "
        "(#94A3B8) traces the hexagon edge for premium feel. Deep matte-"
        "black background (#050505) with a subtle radial vignette. No text, "
        "no letters, no wordmark. Flat vector app-icon style, ultra clean "
        "edges, banking / fintech aesthetic like Revolut, N26, Cred. "
        "1024x1024 output."
    ),
    "v3_timelock": (
        "A minimalist premium mobile app icon of a stylized padlock where "
        "the shackle (top curved arc) is subtly shaped like an incomplete "
        "clock face — the two ends of the shackle look like clock hands "
        "pointing at 12 and 3, hinting at 'time-lock' without being cluttered. "
        "Dead-center on a matte black square canvas, ~65% canvas coverage "
        "with generous safe-zone padding. The padlock body is a smooth "
        "rounded-square filled with a metallic gradient from deep indigo "
        "(top-left, #1E1B4B) to bright cyan (bottom-right, #22D3EE). The "
        "shackle-clock is rendered in cool silver-blue (#94A3B8) with the "
        "two 'hour marks' as tiny cyan dots. A small circular keyhole sits "
        "in the lower center of the lock body with a soft cyan inner glow. "
        "Deep matte-black background (#050505) with a subtle radial vignette. "
        "No text, no letters, no numerals visible. Flat vector app-icon "
        "style, sharp clean edges, premium banking-app feel. 1024x1024 output."
    ),
}


async def generate_one(session_id: str, name: str, prompt: str) -> Path:
    """Generate a single variation. Returns saved path or raises."""
    api_key = os.getenv("EMERGENT_LLM_KEY")
    if not api_key:
        raise RuntimeError("EMERGENT_LLM_KEY not set in backend/.env")
    chat = LlmChat(
        api_key=api_key,
        session_id=session_id,
        system_message="You are a premium mobile app icon designer.",
    )
    chat.with_model("gemini", "gemini-3.1-flash-image-preview").with_params(
        modalities=["image", "text"]
    )
    msg = UserMessage(text=prompt)
    text, images = await chat.send_message_multimodal_response(msg)
    if not images:
        raise RuntimeError(f"No image returned for {name}. Text: {text[:200]}")
    img = images[0]
    out_path = OUT_DIR / f"ironlock_icon_{name}.png"
    with open(out_path, "wb") as f:
        f.write(base64.b64decode(img["data"]))
    return out_path


async def main() -> None:
    print("Generating 3 IronLock icon variations (sleek fintech + premium minimal)…")
    print("=" * 68)
    results = []
    # Run sequentially to avoid rate-limit collisions on the LLM key.
    for i, (name, prompt) in enumerate(PROMPTS.items(), start=1):
        print(f"[{i}/{len(PROMPTS)}] {name} …", end=" ", flush=True)
        try:
            path = await generate_one(f"icon-gen-{name}", name, prompt)
            size = path.stat().st_size
            print(f"OK  → {path}  ({size:,} bytes)")
            results.append(path)
        except Exception as e:
            print(f"FAIL: {e}")
    print("=" * 68)
    print(f"Saved {len(results)}/{len(PROMPTS)} icons to {OUT_DIR}/")
    for p in results:
        print(f"  • {p}")


if __name__ == "__main__":
    asyncio.run(main())
