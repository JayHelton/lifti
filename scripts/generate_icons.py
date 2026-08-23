#!/usr/bin/env python3
"""Generate the Lifti pixel-art mascot, favicon and PWA icons.

The mascot is a pixel-art martial artist mid kick, drawn on a 32x32 grid. The
sprite is written out as ASCII art in `SPRITE` below, one character per pixel,
with the characters mapped to colours by `PALETTE`. Edit the art, not the SVG.
A final pass traces a one pixel outline around every filled area, which is what
gives the sprite its Game Boy sprite look, so keep the art inside rows and
columns 1..30 and leave the border free.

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
SKIN = "#f6c9a0"
SKIN_SHADOW = "#c98a5f"
HAIR = "#6b3f22"
HAIR_LIGHT = "#93602f"
BLUE = "#3f74d8"
BLUE_DARK = "#2a4c9e"
BLUE_LIGHT = "#79a6f2"
CLOTH_WHITE = "#f2f2f2"
CLOTH_SHADOW = "#b3bac7"
EYE = "#171018"

# App background palette (kept in sync with style.css).
BG_DEEP = "#1e2027"
BG_PURPLE = "#5b3fa5"
BG_PURPLE_LIGHT = "#8c6ad4"
GOLD = "#ffd23f"

PALETTE = {
    ".": None,
    "k": OUTLINE,
    "s": SKIN,
    "d": SKIN_SHADOW,
    "h": HAIR,
    "H": HAIR_LIGHT,
    "b": BLUE,
    "B": BLUE_DARK,
    "l": BLUE_LIGHT,
    "g": GOLD,
    "w": CLOTH_WHITE,
    "W": CLOTH_SHADOW,
    "e": EYE,
}

# 32x32. Facing right, planted on the left leg, right leg swung up in a kick.
SPRITE = [
    "................................",
    ".......w.........w..............",
    ".......HHH......HHH.............",
    "......HHhh......HHhh............",
    "......hhhh.hhhh.hhhh............",
    ".........hhhhhhhh...............",
    ".........hssssssh...............",
    ".........hsessesh...............",
    ".........hssssssh...............",
    "..........ssssss..ss............",
    "..........dssssd..ww............",
    "............ss....ss............",
    "..........gggggggsss......www...",
    "........ssBbbbblbss....wwwwww...",
    ".......sssBbbbblb...ssswwwwww...",
    "......sss.BbbbblbsssssswwwWWW...",
    ".....sss..BbbbblbssssssWWW......",
    "....www...gggggggssssss.........",
    "....sss..bbbbbbbbsss............",
    "........bbbbbbbbb...............",
    "........ggggggggg...............",
    "...........ssss.................",
    "...........ssss.................",
    "..........ssss..................",
    "..........ssss..................",
    "..........wwwww.................",
    "..........wwwww.................",
    ".........wwwwww.................",
    ".........WWWWWW.................",
    "................................",
    "................................",
    "................................",
]


def sprite_pixels():
    if len(SPRITE) != GRID:
        raise ValueError(f"sprite has {len(SPRITE)} rows, expected {GRID}")
    pixels = [[None] * GRID for _ in range(GRID)]
    for y, row in enumerate(SPRITE):
        if len(row) != GRID:
            raise ValueError(f"sprite row {y} is {len(row)} wide, expected {GRID}")
        for x, char in enumerate(row):
            if char not in PALETTE:
                raise ValueError(f"unknown sprite character {char!r} at row {y}, column {x}")
            pixels[y][x] = PALETTE[char]
    trace_outline(pixels, OUTLINE)
    return pixels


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

    sprite = trim(sprite_image(pixels, max(1, int(size * 0.72 * safe_scale) // GRID)))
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
    pixels = sprite_pixels()

    write(os.path.join(ICONS, "mascot.svg"), sprite_svg(pixels, title="Lifti mascot"))
    write(
        os.path.join(ROOT, "favicon.svg"),
        sprite_svg(pixels, background=BG_PURPLE, frame=GOLD, pad=2, title="Lifti"),
    )

    for name, size, safe_scale in (
        ("icon-192.png", 192, 1.0),
        ("icon-512.png", 512, 1.0),
        ("icon-maskable-512.png", 512, 0.85),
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
