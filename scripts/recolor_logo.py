#!/usr/bin/env python3
"""Redraw the owner's two-colour monogram in the approved palette (requires Pillow).

    python3 scripts/recolor_logo.py

Reads the untouched assets/film/king-chingaya-original.png (dark green on warm stone) and writes
assets/brand/king-chingaya-graphite-sage.png. Shapes and edges stay exactly as supplied: every pixel keeps its position
between the two old colours and is mixed from the two new ones. Then run scripts/pack_web_images.py --write.
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets/film/king-chingaya-original.png"
OUTPUT = ROOT / "assets/brand/king-chingaya-graphite-sage.png"
OLD_DARK, OLD_LIGHT = (78, 85, 59), (229, 221, 212)
GRAPHITE, DRY_SAGE = (0x3B, 0x3A, 0x38), (0xA9, 0xB1, 0x8F)


def main() -> None:
    # The green channel separates the two old colours cleanly; +-3 levels of scanner noise snap to the pure colour.
    low, high = OLD_DARK[1] + 3, OLD_LIGHT[1] - 3
    share = [min(1.0, max(0.0, (value - low) / (high - low))) for value in range(256)]
    level = Image.open(SOURCE).convert("RGB").getchannel("G")
    channels = [level.point([round(d + (l - d) * s) for s in share]) for d, l in zip(GRAPHITE, DRY_SAGE)]
    Image.merge("RGB", channels).save(OUTPUT, optimize=True)


if __name__ == "__main__":
    main()
