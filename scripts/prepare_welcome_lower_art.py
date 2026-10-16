"""Bundle the exact lower welcome artwork without phone chrome."""
import argparse
import json
from pathlib import Path

from PIL import Image
from prepare_welcome_art import archive


def prepare(source, output):
    image = Image.open(source).convert("RGBA")
    if image.size != (301, 283):
        raise ValueError("Expected the supplied 301×283 lower welcome screenshot")
    # Keep all typography, benefits, CTA and sign-in artwork. Remove phone edges
    # and the baked-in home indicator; the actual OS draws its own navigation UI.
    art = image.crop((5, 0, 296, 267))
    alpha = Image.new("L", art.size, 255)
    for y in range(art.height):
        for x in range(art.width):
            fade = min(1, x / 9, (art.width - 1 - x) / 9,
                       y / 6, (art.height - 1 - y) / 8)
            alpha.putpixel((x, y), round(255 * max(0, fade)))
    art.putalpha(alpha)
    output.parent.mkdir(parents=True, exist_ok=True)
    art.save(output, optimize=True)
    return art.size


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--archive", action="store_true")
    args = parser.parse_args()
    size = prepare(args.source, args.output)
    print(json.dumps({"dimensions": size, **(archive(args.output) if args.archive else {})}))