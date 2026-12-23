#!/usr/bin/env python3
"""Derive the lightweight images the page downloads from the untouched masters (requires Pillow).

    python3 scripts/pack_web_images.py --write   # re-encode everything into assets/web/ and refresh its manifest
    python3 scripts/pack_web_images.py --check   # exit 1 unless every derived file is current and faithful

Masters are never modified: the film-direction PNGs in assets/film/, the portrait in assets/brand/, the owner's drawing in assets/brief/ and the rendered RGBA
strips of the one scene the site shows (study-1) in assets/people/scenes/. Photos keep their pixel size, saved as WebP;
the monogram is reduced to LOGO_SIDE because it is never shown larger than 66 CSS px. Each strip is cut into consecutive
segments of whole frames. Side by side the segments cover exactly the strip's own pixel space, so frame timing and
placement are unchanged, while no file exceeds the 4096 px side that phones can draw (a whole strip is 30720 px wide)
and only the last segment, which holds the rest pose, has to load before the scene plays.
After --write run: python3 scripts/build_scene_overlays.py --write
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "assets" / "web"
MANIFEST = WEB / "manifest.json"
MAX_SIDE = 4096
STRIP_OPTIONS = {"quality": 80, "alpha_quality": 95, "method": 6}
PHOTO_OPTIONS = {"quality": 86, "method": 6}
LOGO_OPTIONS = {"lossless": True, "method": 6}
LOGO = "assets/brand/king-chingaya-graphite-sage.png"  # made by scripts/recolor_logo.py
LOGO_SIDE = 264  # four device pixels per CSS pixel at the largest displayed size
PHOTOS = tuple(f"assets/film/{name}.png" for name in (
    "rose-dining", "restaurant-booths", "back-entry", "sunken-living-room", "restaurant-window", "bedroom-terrace-sunny",
    "bedroom-artwork", "bathroom-wide", "restaurant-counter", "noel-living-room-soft",
)) + ("assets/brand/heather-king-chingaya.jpg", "assets/brief/heron-mural-section.jpg")
Image.MAX_IMAGE_PIXELS = None  # trusted local renders, 30720 px wide


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def frames_per_segment(frame_width: int, frame_count: int) -> int:
    """Largest whole-frame segment that divides the strip evenly and fits MAX_SIDE."""
    return max(k for k in range(1, frame_count + 1) if frame_count % k == 0 and k * frame_width <= MAX_SIDE)


def jobs() -> list[tuple[str, dict]]:
    scenes = json.loads((ROOT / "assets/people/scenes.json").read_text(encoding="utf-8"))["scenes"]
    strips = [(a["strip"], json.loads((ROOT / a["metadata"]).read_text(encoding="utf-8"))) for a in scenes[0]["actors"]]
    return strips + [(source, {}) for source in (*PHOTOS, LOGO)]


def web_path(source: str) -> str:
    """The derived file of a photo or the monogram: assets/film/x.png -> assets/web/film/x.webp."""
    path = Path(source)
    return f"assets/web/{path.parent.name}/{path.stem}.webp"


def prepare(source: str, image: Image.Image, area: tuple[int, int, int, int]) -> Image.Image:
    part = image.crop(area)
    return part.resize((LOGO_SIDE, LOGO_SIDE), Image.LANCZOS) if source == LOGO else part


def boxes(meta: dict, size: tuple[int, int]) -> list[tuple[int, int, int, int]]:
    if not meta:
        return [(0, 0, *size)]
    step = frames_per_segment(meta["frame_width"], meta["frame_count"]) * meta["frame_width"]
    return [(x, 0, x + step, size[1]) for x in range(0, size[0], step)]


def pack(job: tuple[str, dict]) -> tuple[str, dict]:
    source, meta = job
    path = ROOT / source
    files = []
    with Image.open(path) as image:
        areas = boxes(meta, image.size)
        for index, area in enumerate(areas, start=1):
            target = ROOT / (f"assets/web/scenes/{path.stem}-{index:02d}.webp" if meta else web_path(source))
            target.parent.mkdir(parents=True, exist_ok=True)
            part = prepare(source, image, area)
            part.save(target, "WEBP", icc_profile=image.info.get("icc_profile"), **(STRIP_OPTIONS if meta else LOGO_OPTIONS if source == LOGO else PHOTO_OPTIONS))
            files.append({"file": target.relative_to(ROOT).as_posix(), "x": area[0], "width": part.width,
                          "height": part.height, "sha256": digest(target)})
    return source, {"source_sha256": digest(path), "files": files}


def verify(job: tuple[str, dict], record: dict | None) -> list[str]:
    source, meta = job
    path = ROOT / source
    if not record or record["source_sha256"] != digest(path):
        return [f"{source}: derived files are missing or older than the master"]
    problems = []
    with Image.open(path) as image:
        areas = boxes(meta, image.size)
        if [f["x"] for f in record["files"]] != [area[0] for area in areas]:
            return [f"{source}: segments do not tile the master"]
        for entry, area in zip(record["files"], areas):
            target = ROOT / entry["file"]
            if not target.is_file() or digest(target) != entry["sha256"]:
                problems.append(f"{entry['file']}: missing or changed")
                continue
            # Compare what a visitor sees: both versions composited on mid grey.
            pair = []
            with Image.open(target) as derived:
                master = prepare(source, image, area)
                if not derived.size == master.size == (entry["width"], entry["height"]):
                    problems.append(f"{entry['file']}: wrong size {derived.size}")
                    continue
                for part in (master, derived):
                    part = part.convert("RGBA")
                    pair.append(Image.alpha_composite(Image.new("RGBA", part.size, (128, 128, 128, 255)), part).convert("RGB"))
            error = max(ImageStat.Stat(ImageChops.difference(*pair)).rms)
            if error > 6:
                problems.append(f"{entry['file']}: differs visibly from its master (rms {error:.1f} of 255)")
    return problems


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--write", action="store_true")
    mode.add_argument("--check", action="store_true")
    args = parser.parse_args()
    work = jobs()
    with ProcessPoolExecutor() as pool:
        if args.write:
            records = dict(pool.map(pack, work))
            MANIFEST.write_text(json.dumps({"note": "Generated by scripts/pack_web_images.py; do not edit.", "images": records}, indent=1) + "\n", encoding="utf-8")
        else:
            records = json.loads(MANIFEST.read_text(encoding="utf-8"))["images"] if MANIFEST.is_file() else {}
        problems = [p for found in pool.map(verify, work, [records.get(source) for source, _ in work]) for p in found]
    listed = {entry["file"] for record in records.values() for entry in record["files"]}
    present = {p.relative_to(ROOT).as_posix() for p in WEB.rglob("*.webp")}
    problems += [f"{name}: not in the manifest" for name in sorted(present - listed)]
    if set(records) != {source for source, _ in work}:
        problems.append("manifest sources differ from the masters")
    if problems:
        print("FAIL: " + "\n      ".join(problems), file=sys.stderr)
        return 1
    size = sum((ROOT / name).stat().st_size for name in listed)
    print(f"OK: {len(listed)} web images ({size / 1e6:.1f} MB) match {len(records)} masters")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
