"""Generate PWA icons from the existing hero_player upgrade art.

Run: python scripts/generate_icons.py
Produces public/icons/icon-192.png, icon-512.png, apple-touch-icon.png (180x180).
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
HERO_SRC = ROOT / "public" / "assets" / "upgrade" / "hero_player.png"
OUT_DIR = ROOT / "public" / "icons"
OUT_DIR.mkdir(parents=True, exist_ok=True)

# Palette lifted from style.css's dark forest theme.
BG_TOP = (18, 48, 24)      # #123018
BG_BOTTOM = (5, 16, 10)    # #05100a
BORDER = (75, 122, 59)     # #4b7a3b (canvas border)


def vertical_gradient(size, top, bottom):
    img = Image.new("RGB", (size, size))
    for y in range(size):
        t = y / (size - 1)
        r = round(top[0] + (bottom[0] - top[0]) * t)
        g = round(top[1] + (bottom[1] - top[1]) * t)
        b = round(top[2] + (bottom[2] - top[2]) * t)
        for x in range(size):
            img.putpixel((x, y), (r, g, b))
    return img


def make_icon(size, border_px, hero_scale):
    base = vertical_gradient(size, BG_TOP, BG_BOTTOM).convert("RGBA")
    draw = ImageDraw.Draw(base)
    draw.rectangle(
        [border_px // 2, border_px // 2, size - 1 - border_px // 2, size - 1 - border_px // 2],
        outline=BORDER,
        width=border_px,
    )

    hero = Image.open(HERO_SRC).convert("RGBA")
    target_h = int(size * hero_scale)
    scale = target_h / hero.height
    target_w = int(hero.width * scale)
    hero_resized = hero.resize((target_w, target_h), Image.NEAREST)

    px = (size - target_w) // 2
    py = size - target_h - int(size * 0.06)
    base.alpha_composite(hero_resized, (px, py))

    return base


def make_maskable(size, hero_scale):
    """Same composition but content kept inside the ~80% safe zone, no border."""
    base = vertical_gradient(size, BG_TOP, BG_BOTTOM).convert("RGBA")
    hero = Image.open(HERO_SRC).convert("RGBA")
    target_h = int(size * hero_scale)
    scale = target_h / hero.height
    target_w = int(hero.width * scale)
    hero_resized = hero.resize((target_w, target_h), Image.NEAREST)
    px = (size - target_w) // 2
    py = size - target_h - int(size * 0.14)
    base.alpha_composite(hero_resized, (px, py))
    return base


icon512 = make_icon(512, border_px=16, hero_scale=0.82)
icon512.save(OUT_DIR / "icon-512.png")

icon192 = make_icon(192, border_px=6, hero_scale=0.82)
icon192.save(OUT_DIR / "icon-192.png")

apple = make_icon(180, border_px=6, hero_scale=0.82)
apple.convert("RGB").save(OUT_DIR / "apple-touch-icon.png")

maskable512 = make_maskable(512, hero_scale=0.66)
maskable512.save(OUT_DIR / "icon-512-maskable.png")

print("Wrote icons to", OUT_DIR)
