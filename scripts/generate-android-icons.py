#!/usr/bin/env python3
"""Generate Android launcher icons + splash screens for PremiumPulse.

Source artwork: public/icon.svg — the browser favicon (Mahadi
2026-12-24: "App logo ta hobe html e browser e je logo ta ase
oita"). Olive rounded tile, cream shield, olive pulse line,
orange node. The SVG shapes are simple, so they are redrawn
here with Pillow at 4x supersampling from the exact SVG
coordinates (viewBox 512) — CI only needs pillow, no SVG
renderer. Keep the coordinates below in sync with
public/icon.svg if the favicon ever changes.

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
ORANGE = (243, 112, 33, 255)     # #F37021 sunset orange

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


def cubic(p0, p1, p2, p3, steps=48):
    """Sample a cubic Bezier segment (SVG C command)."""
    pts = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1 - t
        x = mt**3 * p0[0] + 3 * mt**2 * t * p1[0] + 3 * mt * t**2 * p2[0] + t**3 * p3[0]
        y = mt**3 * p0[1] + 3 * mt**2 * t * p1[1] + 3 * mt * t**2 * p2[1] + t**3 * p3[1]
        pts.append((x, y))
    return pts


def shield_points():
    """Shield outline from icon.svg, in 512 viewBox units."""
    pts = []
    pts += cubic((256, 92), (296, 112), (340, 124), (384, 132))
    pts += [(384, 252)]
    pts += cubic((384, 252), (384, 336), (330, 396), (256, 424))
    pts += cubic((256, 424), (182, 396), (128, 336), (128, 252))
    pts += [(128, 132)]
    pts += cubic((128, 132), (172, 124), (216, 112), (256, 92))
    return pts


def draw_mark(draw, scale, ox, oy):
    """Shield + pulse + orange node, scaled from 512 units."""
    def pt(x, y):
        return (ox + x * scale, oy + y * scale)

    draw.polygon([pt(x, y) for x, y in shield_points()], fill=CREAM)

    pulse = [(168, 272), (212, 272), (236, 214), (280, 330), (304, 272), (344, 272)]
    width = max(1, round(30 * scale))
    draw.line([pt(x, y) for x, y in pulse], fill=OLIVE, width=width, joint="curve")
    # Round caps/joins: circles at every vertex.
    r = width / 2
    for x, y in pulse:
        cx, cy = pt(x, y)
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=OLIVE)

    cx, cy = pt(236, 214)
    r = 21 * scale
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=ORANGE)


def render_tile(px):
    """Full favicon tile (rounded olive square + mark), px x px."""
    big = px * SS
    im = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)
    draw.rounded_rectangle(
        (0, 0, big - 1, big - 1), radius=112 / 512 * big, fill=OLIVE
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
    so the olive tile itself is not drawn. Shield bbox in the
    favicon is x128-384, y92-424; scale it to ~60% of the canvas
    height so no launcher mask shape clips it.
    """
    big = px * SS
    im = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    scale = (big * 0.60) / (424 - 92)
    ox = big / 2 - 256 * scale
    oy = big / 2 - ((92 + 424) / 2) * scale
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
