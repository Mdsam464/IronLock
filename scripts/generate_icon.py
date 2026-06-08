"""
IronLock app icon generator.

Design: A minimalist geometric padlock formed by a shackle (negative space)
sitting atop a solid blue square. Anchored by a single 'circuit' notch on the
right-bottom edge to hint at the tamper-proof / digital-discipline brand.

Outputs:
  - icon.png            (1024x1024, full bleed dark BG + centered mark)
  - adaptive-icon.png   (1024x1024, transparent or solid BG; foreground only,
                         the actual safe area is the inner ~66%)
  - favicon.png         (256x256)
  - splash-icon.png     (1024x1024, same mark, sized for splash)
  - ironlock-icon-512.png (512x512 quick share asset)
  - ironlock-icon-1024.png (1024x1024 quick share asset)
"""
from PIL import Image, ImageDraw, ImageFilter
from pathlib import Path

OUT = Path("/app/frontend/assets/images")
OUT.mkdir(parents=True, exist_ok=True)
SHARE_OUT = Path("/app/backend/static/icons")
SHARE_OUT.mkdir(parents=True, exist_ok=True)

BG = (5, 5, 5, 255)        # #050505
BRAND = (0, 180, 255, 255)  # #00B4FF
SHACKLE = (0, 180, 255, 255)
INK = (5, 5, 5, 255)


def rounded_rect(draw, xy, radius, fill):
    """Draw a rounded rectangle."""
    draw.rounded_rectangle(xy, radius=radius, fill=fill)


def render_mark(size: int, padding_ratio: float = 0.16, bg=BG) -> Image.Image:
    """
    Render the IronLock mark at the given square size.

    Composition:
      - Square dark background (rounded slightly for soft edge feel)
      - A solid electric-blue square ('the vault') taking ~52% of the inner area
      - A shackle: U-shaped arc cut as outlined rectangle above the vault
      - Tiny notch cut from the bottom-right corner of the vault to give a 'circuit' feel
    """
    img = Image.new("RGBA", (size, size), bg)
    d = ImageDraw.Draw(img)

    # Inner padding for the mark
    pad = int(size * padding_ratio)
    inner = size - pad * 2

    # Vault body — bottom 60% of the inner area
    vault_w = int(inner * 0.66)
    vault_h = int(inner * 0.50)
    vault_x = (size - vault_w) // 2
    vault_y = pad + int(inner * 0.42)
    vault_r = int(vault_w * 0.10)

    rounded_rect(d, (vault_x, vault_y, vault_x + vault_w, vault_y + vault_h),
                 radius=vault_r, fill=BRAND)

    # Shackle — drawn as outlined rounded rectangle sitting on top of vault
    sh_w = int(vault_w * 0.66)
    sh_h = int(vault_h * 1.05)
    sh_x = (size - sh_w) // 2
    sh_y = vault_y - int(sh_h * 0.85)
    stroke = max(8, int(size * 0.045))
    sh_r = sh_w // 2

    # Draw outer arc as rounded rectangle in brand color
    rounded_rect(d, (sh_x, sh_y, sh_x + sh_w, sh_y + sh_h),
                 radius=sh_r, fill=BRAND)
    # Cut the inner area to make it a U-shape
    rounded_rect(d,
                 (sh_x + stroke, sh_y + stroke,
                  sh_x + sh_w - stroke, sh_y + sh_h + stroke),
                 radius=max(1, sh_r - stroke), fill=bg)
    # Cover the bottom half so the shackle ends are open ends sitting on the vault
    d.rectangle((sh_x - 2, sh_y + sh_h - sh_r, sh_x + sh_w + 2, sh_y + sh_h + 2),
                fill=bg)
    # Now restore the very ends of the shackle as small rectangles on top of the vault top
    end_w = stroke
    end_h = int(sh_r * 0.55)
    end_y_top = sh_y + sh_h - sh_r - 4
    end_y_bot = vault_y + 2
    d.rectangle((sh_x, end_y_top, sh_x + end_w, end_y_bot), fill=BRAND)
    d.rectangle((sh_x + sh_w - end_w, end_y_top, sh_x + sh_w, end_y_bot), fill=BRAND)

    # Keyhole — small slot in the vault center, in dark
    kh_w = max(6, int(vault_w * 0.10))
    kh_h = max(20, int(vault_h * 0.38))
    kh_x = (size - kh_w) // 2
    kh_y = vault_y + (vault_h - kh_h) // 2 + int(vault_h * 0.05)
    # Top circle
    kh_top_r = kh_w * 1.0
    d.ellipse((kh_x - kh_top_r // 2 + kh_w // 2 - kh_top_r // 2,
               kh_y,
               kh_x + kh_w // 2 + kh_top_r // 2,
               kh_y + int(kh_top_r))
              , fill=INK)
    # Slot below
    d.rectangle((kh_x, kh_y + int(kh_top_r * 0.6),
                 kh_x + kh_w, kh_y + kh_h), fill=INK)

    # Bottom-right 'circuit' notch — small square removed
    notch = max(6, int(vault_w * 0.08))
    nx = vault_x + vault_w - notch
    ny = vault_y + vault_h - notch
    d.rectangle((nx, ny, vault_x + vault_w, vault_y + vault_h), fill=bg)

    # Subtle inner edge glow on the vault
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.rounded_rectangle((vault_x - 4, vault_y - 4,
                          vault_x + vault_w + 4, vault_y + vault_h + 4),
                         radius=vault_r + 4, outline=(0, 180, 255, 90),
                         width=3)
    glow = glow.filter(ImageFilter.GaussianBlur(radius=max(2, size // 200)))
    img.alpha_composite(glow)

    return img


def render_splash(size: int = 1024) -> Image.Image:
    """Splash screen mark — same mark with extra breathing space."""
    img = Image.new("RGBA", (size, size), BG)
    inner = render_mark(int(size * 0.55), padding_ratio=0.05, bg=BG)
    off = (size - inner.size[0]) // 2
    img.alpha_composite(inner, dest=(off, off))
    return img


def render_adaptive(size: int = 1024) -> Image.Image:
    """
    Adaptive icon foreground: the actual visible area on Android is the inner
    ~66% safe zone, the rest may be masked into a circle/squircle/etc. by the
    launcher. So we render the mark smaller, centered.
    """
    img = Image.new("RGBA", (size, size), BG)
    inner = render_mark(int(size * 0.62), padding_ratio=0.08, bg=BG)
    off = (size - inner.size[0]) // 2
    img.alpha_composite(inner, dest=(off, off))
    return img


def save(img: Image.Image, name: str):
    expo = OUT / name
    share = SHARE_OUT / name
    img.save(expo, "PNG", optimize=True)
    img.save(share, "PNG", optimize=True)
    print(f"  -> {expo}  ({img.size[0]}x{img.size[1]})")


# --- Generate ---
print("Generating IronLock icon set...")

# Main icon (1024) — used by Expo for app icon
save(render_mark(1024, padding_ratio=0.14), "icon.png")

# Adaptive icon foreground
save(render_adaptive(1024), "adaptive-icon.png")

# Favicon (256)
save(render_mark(256, padding_ratio=0.14), "favicon.png")

# Splash icon (1024)
save(render_splash(1024), "splash-icon.png")

# Share assets (extra sizes for the user to download)
save(render_mark(512, padding_ratio=0.14), "ironlock-icon-512.png")
save(render_mark(1024, padding_ratio=0.14), "ironlock-icon-1024.png")

print("\nDone. Files at:")
print(f"  Expo assets:  {OUT}")
print(f"  Backend share: {SHARE_OUT}")
