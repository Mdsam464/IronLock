"""Extract the user's ten original paywall panels; no generated replacement art."""
import argparse
import json
from pathlib import Path

from PIL import Image
from prepare_active_lock_art import clear_field
from prepare_welcome_art import archive

# Original 1536x1024 contact sheet: strip only OS chrome and outside gutters.
CROPS = [(8, 33, 306, 558), (322, 33, 617, 561), (635, 33, 925, 561),
         (941, 33, 1229, 561), (1247, 33, 1532, 561),
         (10, 612, 304, 1007), (323, 612, 625, 1007), (642, 612, 928, 1007),
         (944, 612, 1228, 1007), (1247, 612, 1528, 1007)]

# Remove only live/legal copy. Coordinates refer to the ORIGINAL contact sheet.
# Original iconography, illustrations, card surfaces, titles and CTA surfaces remain.
FIELDS = {
    2: [(397, 303, 598, 337)],
    4: [(1017, 347, 1209, 380), (1016, 405, 1209, 469)],
    5: [(1310, 286, 1499, 325), (1309, 370, 1500, 397), (1356, 424, 1508, 505)],
    6: [(201, 669, 251, 683), (103, 740, 250, 787), (103, 837, 250, 880), (73, 900, 263, 948)],
    7: [(367, 685, 531, 913)],
    8: [(679, 746, 905, 760), (711, 850, 909, 880), (711, 920, 909, 946)],
    9: [(967, 696, 1204, 735)],
    10: [(1281, 783, 1498, 810), (1318, 834, 1498, 921)],
}


def prepare(source, output, store=False, panels=None):
    original = Image.open(source).convert("RGB")
    if original.size != (1536, 1024):
        raise ValueError("Expected supplied 1536x1024 premium contact sheet")
    output.mkdir(parents=True, exist_ok=True)
    records = []
    for number, crop in enumerate(CROPS, 1):
        if panels and number not in panels:
            continue
        panel = original.copy()
        for rect in FIELDS.get(number, []):
            clear_field(panel, rect)
        path = output / f"premium-{number:02d}.png"
        panel.crop(crop).save(path, optimize=True)
        records.append({"panel": number, "crop": crop, "cleared": FIELDS.get(number, []),
                        **(archive(path) if store else {})})
    return records


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--archive", action="store_true")
    parser.add_argument("--panels", type=int, nargs="+")
    args = parser.parse_args()
    print(json.dumps(prepare(args.source, args.output, args.archive, args.panels), indent=2))