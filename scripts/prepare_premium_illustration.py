"""Preserve the supplied hero illustration, not its low-resolution UI text.

This is a conservative resample/sharpen, not recovered or invented detail.
All typography and other paywall UI now render natively at device density.
"""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageFilter
from prepare_welcome_art import archive


def prepare(source: Path, destination: Path, store: bool):
    original = Image.open(source).convert("RGB")
    if original.size != (1536, 1024):
        raise ValueError("Use the original Premium contact sheet")
    crop = (13, 78, 298, 271)
    hero = original.crop(crop).resize((1140, 772), Image.Resampling.LANCZOS)
    hero = hero.filter(ImageFilter.UnsharpMask(radius=1.2, percent=115, threshold=3))
    destination.parent.mkdir(parents=True, exist_ok=True)
    hero.save(destination, optimize=True)
    return {"crop": crop, "dimensions": hero.size, "method": "4x Lanczos + conservative unsharp mask; no generated details",
            **(archive(destination) if store else {})}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--archive", action="store_true")
    args = parser.parse_args()
    print(json.dumps(prepare(args.source, args.destination, args.archive), indent=2))