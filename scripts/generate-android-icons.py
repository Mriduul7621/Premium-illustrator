#!/usr/bin/env python3
"""Generate Android launcher icons + splash screens for PremiumPulse.

Source artwork: public/icon.svg — the prototype calculator mark
(Mahadi 2027-01-01: top nav, favicon and app icon all carry the
same olive tile + cream calculator glyph). The SVG shapes are
simple, so they are redrawn here with Pillow at 4x supersampling
from the exact SVG coordinates (viewBox 512) — CI only needs
pillow, no SVG renderer. Keep the coordinates below in sync with
public/icon.svg and scripts/generate-pwa-icons.mjs.

Outputs (android/app/src/main/res/):
  mipmap-<density>/ic_launcher.png          legacy square icon
  mipmap-<density>/ic_launcher_round.png    round-mask icon
  mipmap-<density>/ic_launcher_foreground.png  adaptive foreground
  drawable-<...>/splash.png                 launch splash

Binary PNGs cannot be pushed through the GitHub connector, so
this script runs locally and in the Android workflow
(pip install pillow) before every build; the generated PNGs
are never committed.
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "android" / "app" / "src" / "main" / "res"

OLIVE = (151, 140, 33, 255)      # #978C21 brand olive
CREAM = (247, 242, 233, 255)     # #F7F2E9 canvas cream

SS = 4  # supersampling factor for antialiasing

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


def draw_mark(draw, scale, ox, oy):
    """Calculator glyph, scaled from 512 units (see public/icon.svg)."""
    def box(x, y, w, h):
        return (ox + x * scale, oy + y * scale,
                ox + (x + w) * scale, oy + (y + h) * scale)

    # Outline: SVG rect 168,120 176x272 rx28 stroke-width 26 —
    # Pillow strokes inward, so expand the box by half the stroke.
    draw.rounded_rectangle(
        box(155, 107, 202, 298), radius=41 * scale,
        outline=CREAM, width=max(1, round(26 * scale)),
    )
    # Display bar.
    draw.rounded_rectangle(box(208, 166, 96, 24), radius=12 * scale, fill=CREAM)
    # Keys: 3x2 dots.
    for cy in (244, 304):
        for cx in (216, 256, 296):
            r = 13 * scale
            draw.ellipse(
                (ox + cx * scale - r, oy + cy * scale - r,
                 ox + cx * scale + r, oy + cy * scale + r),
                fill=CREAM,
            )


def render_tile(px):
    """Full favicon tile (rounded olive square + mark), px x px."""
    big = px * SS
    im = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)
    draw.rounded_rectangle(
        (0, 0, big - 1, big - 1), radius=128 / 512 * big, fill=OLIVE
    )
    draw_mark(draw, big / 512, 0, 0)
    return im.resize((px, px), Image.LANCZOS)


def render_legacy(px):
    """Legacy icon: olive full-bleed (launcher masks corners)."""
    big = px * SS
    im = Image.new("RGBA", (big, big), OLIVE)
    draw_mark(ImageDraw.Draw(im), big / 512, 0, 0)
    return im.resize((px, px), Image.LANCZOS)


def render_foreground(px):
    """Adaptive foreground: mark only, inside the safe zone.

    Background colour is @color/ic_launcher_background (#978C21),
    so the olive tile itself is not drawn. Calculator bbox in the
    favicon is x155-357, y107-405. The launcher only shows the
    centre 72dp of the 108dp foreground canvas and masks it
    (circle/squircle), so the glyph is scaled to 45% of the
    canvas height — about two-thirds of the visible icon, with
    clear padding on every side. At 62% it filled ~93% of the
    visible height and the mask cut into its sides on-device
    (Mahadi 2027-01-01).
    """
    big = px * SS
    im = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    scale = (big * 0.45) / (405 - 107)
    ox = big / 2 - 256 * scale
    oy = big / 2 - ((107 + 405) / 2) * scale
    draw_mark(ImageDraw.Draw(im), scale, ox, oy)
    return im.resize((px, px), Image.LANCZOS)


def main() -> None:
    for density, (legacy_px, fg_px) in DENSITIES.items():
        out = RES / f"mipmap-{density}"
        out.mkdir(parents=True, exist_ok=True)

        legacy = render_legacy(legacy_px)
        legacy.save(out / "ic_launcher.png")

        round_icon = legacy.copy()
        mask = Image.new("L", (legacy_px * SS, legacy_px * SS), 0)
        ImageDraw.Draw(mask).ellipse(
            (0, 0, legacy_px * SS - 1, legacy_px * SS - 1), fill=255
        )
        round_icon.putalpha(mask.resize((legacy_px, legacy_px), Image.LANCZOS))
        round_icon.save(out / "ic_launcher_round.png")

        render_foreground(fg_px).save(out / "ic_launcher_foreground.png")

    for density, (w, h) in SPLASH.items():
        for orient, (sw, sh) in (("port", (w, h)), ("land", (h, w))):
            out = RES / f"drawable-{orient}-{density}"
            out.mkdir(parents=True, exist_ok=True)
            splash = Image.new("RGBA", (sw, sh), CREAM)
            icon_px = int(min(sw, sh) * 0.42)
            tile = render_tile(icon_px)
            splash.alpha_composite(tile, ((sw - icon_px) // 2, (sh - icon_px) // 2))
            splash.save(out / "splash.png")

    # Default (no-density) splash fallback.
    splash = Image.new("RGBA", (720, 1280), CREAM)
    icon_px = int(720 * 0.42)
    splash.alpha_composite(render_tile(icon_px), ((720 - icon_px) // 2, (1280 - icon_px) // 2))
    (RES / "drawable").mkdir(parents=True, exist_ok=True)
    splash.save(RES / "drawable" / "splash.png")

    # 512px preview of the launcher tile for visual checks.
    render_tile(512).save(ROOT / "android-icon-preview-512.png")

    print("Android icons + splash generated from public/icon.svg artwork")


if __name__ == "__main__":
    main()
