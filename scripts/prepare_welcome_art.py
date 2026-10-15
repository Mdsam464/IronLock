"""Extract the approved welcome artwork without redrawing its contents.

The original screenshot remains in managed customer-asset storage. This script
archives the derived PNG in managed object storage and bundles identical bytes
so the first-launch illustration works offline on Android/iOS.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
from uuid import uuid4

import requests
from dotenv import load_dotenv
from PIL import Image


def remove_skip(image):
    """Interpolate only the small UI-label rectangle using its own border pixels."""
    left, top, right, bottom = 263, 44, 291, 61
    width, height = right - left, bottom - top
    grid = [[list(map(float, image.getpixel((left + x, top + y))))
             for x in range(width + 2)] for y in range(height + 2)]
    # Fixed border, harmonic fill inside: no generative alterations to the art.
    for y in range(1, height + 1):
        for x in range(1, width + 1):
            grid[y][x] = [(grid[y][0][c] + grid[y][-1][c]) / 2 for c in range(3)]
    for _ in range(350):
        for y in range(1, height + 1):
            for x in range(1, width + 1):
                grid[y][x] = [(grid[y - 1][x][c] + grid[y + 1][x][c]
                               + grid[y][x - 1][c] + grid[y][x + 1][c]) / 4
                              for c in range(3)]
    for y in range(1, height + 1):
        for x in range(1, width + 1):
            image.putpixel((left + x, top + y), tuple(round(c) for c in grid[y][x]))


def prepare(source, output):
    image = Image.open(source).convert("RGB")
    if image.size != (309, 577):
        raise ValueError("Expected the approved 309×577 full reference screenshot")
    remove_skip(image)
    # Status bar/phone frame and title/controls remain outside this crop.
    art = image.crop((8, 34, 307, 274)).convert("RGBA")
    # Feather only the edge background to avoid a rectangular image seam.
    alpha = Image.new("L", art.size, 255)
    for y in range(art.height):
        for x in range(art.width):
            fade = min(1, x / 7, (art.width - 1 - x) / 7,
                       y / 8, (art.height - 1 - y) / 9)
            alpha.putpixel((x, y), round(255 * max(0, fade)))
    art.putalpha(alpha)
    output.parent.mkdir(parents=True, exist_ok=True)
    art.save(output, optimize=True)
    return art.size


def archive(output):
    load_dotenv(Path(__file__).resolve().parents[1] / "backend" / ".env")
    key = os.environ.get("EMERGENT_LLM_KEY")
    if not key:
        raise RuntimeError("Managed storage credential not available")
    base = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
    url = base.rstrip("/") + "/objstore/api/v1/storage"
    init = requests.post(f"{url}/init", json={"emergent_key": key}, timeout=30)
    init.raise_for_status()
    headers = {"X-Storage-Key": init.json()["storage_key"], "Content-Type": "image/png"}
    path = f"ironlock/uploads/design-assets/{uuid4()}.png"
    data = output.read_bytes()
    response = requests.put(f"{url}/objects/{path}", headers=headers, data=data, timeout=120)
    response.raise_for_status()
    result = response.json()
    fetched = requests.get(f"{url}/objects/{result['path']}", headers=headers, timeout=60)
    fetched.raise_for_status()
    if fetched.content != data:
        raise RuntimeError("Managed-storage asset verification failed")
    return {"storage_path": result["path"], "sha256": hashlib.sha256(data).hexdigest(), "size": len(data)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--archive", action="store_true")
    args = parser.parse_args()
    dimensions = prepare(args.source, args.output)
    print(json.dumps({"dimensions": dimensions, **(archive(args.output) if args.archive else {})}))