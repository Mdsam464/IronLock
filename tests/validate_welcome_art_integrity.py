from pathlib import Path

from PIL import Image, ImageChops


SOURCE = Path("/tmp/welcome-full-reference.png")
ACTUAL = Path("/app/frontend/src/assets/welcome-reference-art.png")


def remove_skip(image: Image.Image) -> None:
    left, top, right, bottom = 263, 44, 291, 61
    width, height = right - left, bottom - top
    grid = [[list(map(float, image.getpixel((left + x, top + y))))
             for x in range(width + 2)] for y in range(height + 2)]
    for y in range(1, height + 1):
        for x in range(1, width + 1):
            grid[y][x] = [(grid[y][0][c] + grid[y][-1][c]) / 2 for c in range(3)]
    for _ in range(350):
        for y in range(1, height + 1):
            for x in range(1, width + 1):
                grid[y][x] = [
                    (grid[y - 1][x][c] + grid[y + 1][x][c] + grid[y][x - 1][c] + grid[y][x + 1][c]) / 4
                    for c in range(3)
                ]
    for y in range(1, height + 1):
        for x in range(1, width + 1):
            image.putpixel((left + x, top + y), tuple(round(c) for c in grid[y][x]))


def build_expected(source: Path) -> Image.Image:
    image = Image.open(source).convert("RGB")
    if image.size != (309, 577):
        raise ValueError(f"Unexpected source size: {image.size}")
    remove_skip(image)
    art = image.crop((8, 34, 307, 274)).convert("RGBA")
    alpha = Image.new("L", art.size, 255)
    for y in range(art.height):
        for x in range(art.width):
            fade = min(1, x / 7, (art.width - 1 - x) / 7, y / 8, (art.height - 1 - y) / 9)
            alpha.putpixel((x, y), round(255 * max(0, fade)))
    art.putalpha(alpha)
    return art


def main() -> None:
    expected = build_expected(SOURCE)
    actual = Image.open(ACTUAL).convert("RGBA")

    print({"actual_size": actual.size, "expected_size": expected.size})
    if actual.size != (299, 240):
        raise AssertionError(f"Expected output size (299, 240), got {actual.size}")

    diff = ImageChops.difference(actual, expected)
    bbox = diff.getbbox(alpha_only=False)
    if bbox is None:
        print({"pixel_match": True, "diff_bbox": None, "nonzero_pixels": 0, "max_channel_diff": 0})
    else:
        data = diff.getdata()
        nonzero = 0
        max_diff = 0
        for px in data:
            d = max(px)
            if d > 0:
                nonzero += 1
                if d > max_diff:
                    max_diff = d
        print({"pixel_match": False, "diff_bbox": bbox, "nonzero_pixels": nonzero, "max_channel_diff": max_diff})
        raise AssertionError("Bundled welcome-reference-art.png does not match expected extracted output")


if __name__ == "__main__":
    main()
