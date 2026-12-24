#!/usr/bin/env python3
"""Generate Android launcher icons + splash screens for PremiumPulse.

Source artwork: public/premium-pulse-app-icon.png (6250x6250,
transparent corners) — the same olive shield + pulse tile as
public/icon.svg. Binary PNGs cannot be pushed through the
GitHub connector, so this script runs locally and in the
Android workflow (pip install pillow) before every build;
the generated PNGs are never committed.

Outputs (android/app/src/main/res/):
  mipmap-<density>/ic_launcher.png          legacy square icon
  mipmap-<density>/ic_launcher_round.png    round-mask icon
  mipmap-<density>/ic_launcher_foreground.png  adaptive foreground
  drawable-<...>/splash.png                 launch splash
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "public" / "premium-pulse-app-icon.png"
RES = ROOT / "android" / "app" / "src" / "main" / "res"

OLIVE = (151, 140, 33, 255)      # #978C21 brand olive
CREAM = (247, 242, 233, 255)     # #F7F2E9 canvas cream

# density -> (legacy icon px, adaptive foreground px)
DENSITIES = {
    "mdpi": (48, 108),
    "hdpi": (72, 162),
    "xhdpi": (96, 216),
    "xxhdpi": (144, 324),
    "xxxhdpi": (192, 432),
}

# splash: (width, height) per bucket, portrait + landscape
SPLASH = {
    "mdpi": (320, 480),
    "hdpi": (480, 800),
    "xhdpi": (720, 1280),
    "xxhdpi": (960, 1600),
    "xxxhdpi": (1280, 1920),
}


def load_source() -> Image.Image:
    im = Image.open(SRC).convert("RGBA")
    # Trim fully transparent margins so scaling is predictable.
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    # Pad back to square.
    side = max(im.size)
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
    return square


def main() -> None:
    src = load_source()

    for density, (legacy_px, fg_px) in DENSITIES.items():
        out = RES / f"mipmap-{density}"
        out.mkdir(parents=True, exist_ok=True)

        # Legacy icon: artwork full-bleed on olive (launcher
        # masks the corners itself).
        legacy = Image.new("RGBA", (legacy_px, legacy_px), OLIVE)
        legacy.alpha_composite(src.resize((legacy_px, legacy_px), Image.LANCZOS))
        legacy.save(out / "ic_launcher.png")

        # Round icon: same, circular mask.
        round_icon = legacy.copy()
        mask = Image.new("L", (legacy_px, legacy_px), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, legacy_px - 1, legacy_px - 1), fill=255)
        round_icon.putalpha(mask)
        round_icon.save(out / "ic_launcher_round.png")

        # Adaptive foreground: artwork inside the safe zone
        # (centre ~66% survives every launcher mask shape).
        fg = Image.new("RGBA", (fg_px, fg_px), (0, 0, 0, 0))
        inner = int(fg_px * 0.78)
        fg.alpha_composite(
            src.resize((inner, inner), Image.LANCZOS),
            ((fg_px - inner) // 2, (fg_px - inner) // 2),
        )
        fg.save(out / "ic_launcher_foreground.png")

    for density, (w, h) in SPLASH.items():
        for orient, (sw, sh) in (("port", (w, h)), ("land", (h, w))):
            out = RES / f"drawable-{orient}-{density}"
            out.mkdir(parents=True, exist_ok=True)
            splash = Image.new("RGBA", (sw, sh), CREAM)
            icon_px = int(min(sw, sh) * 0.42)
            splash.alpha_composite(
                src.resize((icon_px, icon_px), Image.LANCZOS),
                ((sw - icon_px) // 2, (sh - icon_px) // 2),
            )
            splash.save(out / "splash.png")

    # Default (no-density) splash fallback.
    splash = Image.new("RGBA", (720, 1280), CREAM)
    icon_px = int(720 * 0.42)
    splash.alpha_composite(
        src.resize((icon_px, icon_px), Image.LANCZOS),
        ((720 - icon_px) // 2, (1280 - icon_px) // 2),
    )
    (RES / "drawable").mkdir(parents=True, exist_ok=True)
    splash.save(RES / "drawable" / "splash.png")

    print("Android icons + splash generated from", SRC.name)


if __name__ == "__main__":
    main()
