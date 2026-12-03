"""Builds assets/watermark/shot-on-reaper.png, the export mark every renderer composites.

Run with Pillow installed: python3 scripts/gen-watermark.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "assets" / "fonts"
OUT = ROOT / "assets" / "watermark" / "shot-on-reaper.png"

HEIGHT = 160
SUPER = 4
INK_ALPHA = 0.86
SHADOW_ALPHA = 0.5


def main() -> None:
    h = HEIGHT * SUPER
    display = ImageFont.truetype(str(FONTS / "Knewave-Regular.ttf"), int(h * 0.56))
    label = ImageFont.truetype(str(FONTS / "Geist.ttf"), int(h * 0.2))
    label.set_variation_by_axes([500])
    probe = ImageDraw.Draw(Image.new("L", (1, 1)))
    lb = probe.textbbox((0, 0), "Shot on", font=label, anchor="ls")
    db = probe.textbbox((0, 0), "REAPER", font=display, anchor="ls")
    gap = int(h * 0.07)
    pad = int(h * 0.2)
    width = pad * 2 + (lb[2] - lb[0]) + gap + (db[2] - db[0])
    baseline = pad + (-db[1]) + int(h * 0.02)
    height = baseline + db[3] + pad
    ink = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(ink)
    x = pad - lb[0]
    draw.text((x, baseline - int(h * 0.03)), "Shot on", font=label, fill=255, anchor="ls")
    x += (lb[2] - lb[0]) + gap - db[0]
    draw.text((x, baseline), "REAPER", font=display, fill=255, anchor="ls")

    shadow = ink.filter(ImageFilter.GaussianBlur(h * 0.05))
    shadow = Image.eval(shadow, lambda v: int(v * SHADOW_ALPHA))
    shifted = Image.new("L", (width, height), 0)
    shifted.paste(shadow, (0, int(h * 0.02)))
    ink_a = Image.eval(ink, lambda v: int(v * INK_ALPHA))

    rgba = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    rgba.putalpha(shifted)
    white = Image.new("RGBA", (width, height), (255, 255, 255, 0))
    white.putalpha(ink_a)
    rgba = Image.alpha_composite(rgba, white)
    target = (round(width / SUPER / 2) * 2, round(height / SUPER / 2) * 2)
    rgba = rgba.resize(target, Image.Resampling.LANCZOS)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    rgba.save(OUT, optimize=True)
    print(f"{OUT.relative_to(ROOT)} {target[0]}x{target[1]}")


if __name__ == "__main__":
    main()
