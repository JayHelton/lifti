#!/usr/bin/env python3
"""Generate the Lifti pixel-art mascot, favicon and PWA icons.

The mascot is a buff dog drawn on a 32x32 pixel grid. Shapes are defined for
the left half of the grid only and mirrored, so the sprite stays symmetric.
A final pass traces a one pixel outline around every filled area, which is what
gives the sprite its Game Boy sprite look.

Outputs:
  icons/mascot.svg              transparent sprite used in the app UI
  favicon.svg                   sprite on the purple app background
  icons/icon-192.png            PWA icon
  icons/icon-512.png            PWA icon
  icons/icon-maskable-512.png   PWA maskable icon (sprite inside the safe zone)

Run with: python3 scripts/generate_icons.py
"""
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS = os.path.join(ROOT, "icons")

GRID = 32

OUTLINE = "#20140d"
FUR = "#cf9052"
FUR_DARK = "#9c6134"
FUR_LIGHT = "#eab777"
CREAM = "#f7e4c4"
EYE = "#171018"
GLINT = "#ffffff"
MOUTH = "#7a3b3b"

# App background palette (kept in sync with style.css).
BG_DEEP = "#1e2027"
BG_PURPLE = "#5b3fa5"
BG_PURPLE_LIGHT = "#8c6ad4"
GOLD = "#ffd23f"

# Left-half spans, written as (y, x_start, x_end) with x_end inclusive.
HEAD = [
    (3, 12, 15),
    (4, 11, 15),
    (5, 10, 15),
    (6, 10, 15),
    (7, 10, 15),
    (8, 10, 15),
    (9, 10, 15),
    (10, 10, 15),
    (11, 10, 15),
    (12, 10, 15),
    (13, 10, 15),
    (14, 11, 15),
    (15, 12, 15),
]

EARS = [
    (5, 9, 10),
    (6, 8, 10),
    (7, 8, 10),
    (8, 8, 10),
    (9, 8, 10),
    (10, 8, 10),
    (11, 8, 10),
    (12, 9, 10),
]

MUZZLE = [
    (10, 13, 15),
    (11, 12, 15),
    (12, 12, 15),
    (13, 12, 15),
    (14, 13, 15),
]

TORSO = [
    (16, 10, 15),
    (17, 9, 15),
    (18, 9, 15),
    (19, 10, 15),
    (20, 10, 15),
    (21, 11, 15),
    (22, 11, 15),
    (23, 11, 15),
    (24, 12, 15),
    (25, 12, 15),
]

ARM = [
    # fist
    (4, 2, 6),
    (5, 1, 6),
    (6, 1, 6),
    (7, 2, 6),
    # forearm
    (8, 2, 6),
    (9, 2, 6),
    (10, 2, 6),
    (11, 2, 6),
    (12, 2, 6),
    # bicep / upper arm sweeping down to the shoulder
    (13, 3, 7),
    (14, 3, 8),
    (15, 3, 9),
    (16, 4, 10),
    (17, 5, 10),
    (18, 6, 9),
]

LEGS = [
    (26, 11, 14),
    (27, 11, 14),
    (28, 11, 14),
    (29, 11, 14),
    (30, 10, 14),
]

CHEST_PATCH = [
    (17, 13, 15),
    (18, 13, 15),
    (19, 14, 15),
    (20, 14, 15),
]

BICEP_HIGHLIGHT = [(13, 4, 6), (14, 4, 6)]
BROW = [(6, 11, 13)]
EYES = [(7, 11, 12), (8, 11, 12)]
GLINTS = [(7, 11, 11)]
NOSE = [(10, 14, 15), (11, 14, 15)]
MOUTH_LINE = [(12, 15, 15), (13, 13, 14)]
FUR_SHADING = [(25, 12, 15), (30, 10, 14), (18, 6, 9)]
ABS = [(21, 15, 15), (22, 15, 15), (23, 15, 15), (24, 15, 15), (22, 13, 14)]


def blank():
    return [[None] * GRID for _ in range(GRID)]


def paint(pixels, spans, color, mirror=True):
    for y, x0, x1 in spans:
        for x in range(x0, x1 + 1):
            pixels[y][x] = color
            if mirror:
                pixels[y][GRID - 1 - x] = color


def trace_outline(pixels, color):
    """Set every transparent pixel touching a filled pixel to the outline color."""
    filled = {(y, x) for y in range(GRID) for x in range(GRID) if pixels[y][x]}
    edges = set()
    for y, x in filled:
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < GRID and 0 <= nx < GRID and not pixels[ny][nx]:
                edges.add((ny, nx))
    for y, x in edges:
        pixels[y][x] = color


def mascot_pixels():
    pixels = blank()
    paint(pixels, ARM, FUR)
    paint(pixels, LEGS, FUR)
    paint(pixels, TORSO, FUR)
    paint(pixels, EARS, FUR_DARK)
    paint(pixels, HEAD, FUR)
    paint(pixels, FUR_SHADING, FUR_DARK)
    paint(pixels, BICEP_HIGHLIGHT, FUR_LIGHT)
    paint(pixels, MUZZLE, CREAM)
    paint(pixels, CHEST_PATCH, CREAM)
    paint(pixels, ABS, FUR_DARK)
    paint(pixels, BROW, FUR_DARK)
    paint(pixels, EYES, EYE)
    paint(pixels, NOSE, EYE)
    paint(pixels, MOUTH_LINE, MOUTH)
    trace_outline(pixels, OUTLINE)
    paint(pixels, GLINTS, GLINT)
    return pixels


def runs(pixels):
    """Collapse the grid into horizontal same-color runs to keep the SVG small."""
    for y in range(GRID):
        x = 0
        while x < GRID:
            color = pixels[y][x]
            if not color:
                x += 1
                continue
            width = 1
            while x + width < GRID and pixels[y][x + width] == color:
                width += 1
            yield x, y, width, color
            x += width


def sprite_svg(pixels, *, background=None, frame=None, pad=0, title="Lifti"):
    size = GRID + pad * 2
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" '
        f'width="{size * 8}" height="{size * 8}" shape-rendering="crispEdges" '
        f'role="img" aria-label="{title}">'
    ]
    if background:
        parts.append(f'<rect width="{size}" height="{size}" fill="{background}"/>')
    if frame:
        parts.append(
            f'<path fill="{frame}" d="M0 0h{size}v2H0z M0 {size - 2}h{size}v2H0z '
            f'M0 0h2v{size}H0z M{size - 2} 0h2v{size}h-2z"/>'
        )
    for x, y, width, color in runs(pixels):
        parts.append(f'<rect x="{x + pad}" y="{y + pad}" width="{width}" height="1" fill="{color}"/>')
    parts.append("</svg>")
    return "".join(parts)


def sprite_image(pixels, scale):
    image = Image.new("RGBA", (GRID, GRID), (0, 0, 0, 0))
    for y in range(GRID):
        for x in range(GRID):
            color = pixels[y][x]
            if color:
                image.putpixel((x, y), hex_to_rgba(color))
    return image.resize((GRID * scale, GRID * scale), Image.NEAREST)


def hex_to_rgba(value):
    value = value.lstrip("#")
    return (int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16), 255)


def icon_png(pixels, size, *, safe_scale=1.0):
    """Compose the sprite on the purple app tile at the requested pixel size.

    Everything is drawn as axis aligned blocks sized in whole `unit` steps so
    the icon stays crisp at any of the exported sizes.
    """
    unit = size // 64
    canvas = Image.new("RGBA", (size, size), hex_to_rgba(BG_PURPLE))

    band = 3 * unit
    fill(canvas, band, band, size - band, size - band, BG_PURPLE_LIGHT)
    frame = 5 * unit
    fill(canvas, frame, frame, size - frame, size - frame, GOLD)
    panel = 6 * unit
    fill(canvas, panel, panel, size - panel, size - panel, BG_DEEP)

    sprite = trim(sprite_image(pixels, max(1, int(size * 0.62 * safe_scale) // GRID)))
    canvas.alpha_composite(sprite, ((size - sprite.width) // 2, (size - sprite.height) // 2))
    return canvas


def fill(image, x0, y0, x1, y1, color):
    block = Image.new("RGBA", (x1 - x0, y1 - y0), hex_to_rgba(color))
    image.paste(block, (x0, y0))


def trim(image):
    box = image.getbbox()
    return image.crop(box) if box else image


def main():
    os.makedirs(ICONS, exist_ok=True)
    pixels = mascot_pixels()

    write(os.path.join(ICONS, "mascot.svg"), sprite_svg(pixels, title="Lifti mascot"))
    write(
        os.path.join(ROOT, "favicon.svg"),
        sprite_svg(pixels, background=BG_PURPLE, frame=GOLD, pad=2, title="Lifti"),
    )

    for name, size, safe_scale in (
        ("icon-192.png", 192, 1.0),
        ("icon-512.png", 512, 1.0),
        ("icon-maskable-512.png", 512, 0.72),
    ):
        icon_png(pixels, size, safe_scale=safe_scale).save(os.path.join(ICONS, name))
        print(f"wrote icons/{name} ({size}x{size})")

    print("wrote icons/mascot.svg")
    print("wrote favicon.svg")


def write(path, text):
    with open(path, "w") as handle:
        handle.write(text + "\n")


if __name__ == "__main__":
    main()
