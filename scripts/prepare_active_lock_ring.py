"""Extract reference-matched glossy ring textures, without fixed progress dots."""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from prepare_welcome_art import archive

# Original screenshot coordinates. The app image crops away its first 65 rows.
CENTER = (429, 442)
CROP = (139, 152, 719, 732)


def radial_profile(image, angles, radii):
    theta = np.deg2rad(np.array(angles))[:, None]
    x = np.rint(CENTER[0] + np.sin(theta) * radii).astype(int)
    y = np.rint(CENTER[1] - np.cos(theta) * radii).astype(int)
    return np.median(image[y, x, :3], axis=0)


def prepare(source, output_dir):
    original = Image.open(source).convert("RGB")
    if original.size != (852, 1846):
        raise ValueError("Expected the approved 852×1846 timer reference")
    image = np.array(original, dtype=float)
    radii = np.arange(217, 282)
    profiles = {
        "remaining": radial_profile(image, [12, 18, 24, 65, 75, 85, 105, 115, 125], radii),
        "elapsed": radial_profile(image, [270, 280, 295, 310, 325, 340], radii),
    }
    x, y = np.meshgrid(np.arange(CROP[0], CROP[2]), np.arange(CROP[1], CROP[3]))
    distance = np.sqrt((x - CENTER[0]) ** 2 + (y - CENTER[1]) ** 2)
    theta = np.arctan2(x - CENTER[0], CENTER[1] - y)
    # Preserve decorative outer rims and inner ticks. Fully replace the broad
    # data ring, including both fixed progress knobs printed in the screenshot.
    alpha = np.minimum(np.clip((distance - 217) / 5, 0, 1), np.clip((281 - distance) / 7, 0, 1))
    output_dir.mkdir(parents=True, exist_ok=True)
    results = []
    for name, profile in profiles.items():
        rgb = np.stack([np.interp(distance, radii, profile[:, channel]) for channel in range(3)], axis=-1)
        # A restrained upper-left sheen keeps the curved-glass depth of the art.
        sheen = 0.96 + 0.04 * np.cos(theta + 0.35)
        rgb *= sheen[..., None]
        rgba = np.concatenate([np.clip(rgb, 0, 255), (alpha * 255)[..., None]], axis=-1).astype("uint8")
        output = output_dir / f"active-lock-ring-{name}.png"
        Image.fromarray(rgba).save(output, optimize=True)
        results.append(output)
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output_dir", type=Path)
    parser.add_argument("--archive", action="store_true")
    args = parser.parse_args()
    for file in prepare(args.source, args.output_dir):
        print(json.dumps({"file": file.name, "dimensions": [580, 580], **(archive(file) if args.archive else {})}))