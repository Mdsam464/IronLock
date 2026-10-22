"""Keep the supplied timer artwork, replacing only values that must stay live."""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from prepare_welcome_art import archive

FIELDS = {
    "countdown": (245, 403, 613, 480),
    "progress_label": (280, 812, 657, 847),
    "progress_track": (128, 854, 725, 879),
    "quote": (148, 958, 612, 1048),
    "category": (369, 1160, 544, 1200),
    "category_description": (126, 1226, 727, 1265),
    "status_banner": (133, 1629, 705, 1670),
}


def clear_field(image, rect):
    left, top, right, bottom = rect
    sample = np.array(image.crop((left - 1, top - 1, right + 1, bottom + 1)), dtype=np.float32)
    height, width = sample.shape[:2]
    blend = np.linspace(0, 1, height)[:, None, None]
    sample[1:-1, 1:-1] = ((1 - blend) * sample[0:1] + blend * sample[-1:])[1:-1, 1:-1]
    # Harmonic interpolation removes glyphs without generating replacement art.
    for _ in range(650):
        sample[1:-1, 1:-1] = (sample[:-2, 1:-1] + sample[2:, 1:-1]
                              + sample[1:-1, :-2] + sample[1:-1, 2:]) * 0.25
    patch = Image.fromarray(np.clip(sample[1:-1, 1:-1], 0, 255).astype("uint8"))
    image.paste(patch, (left, top))


def prepare(source, output):
    image = Image.open(source).convert("RGB")
    if image.size != (852, 1846):
        raise ValueError("Expected the supplied 852×1846 timer artwork")
    for rect in FIELDS.values():
        clear_field(image, rect)
    # Exclude the screenshot's status bar and home indicator, not app artwork.
    art = image.crop((0, 65, 852, 1740))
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