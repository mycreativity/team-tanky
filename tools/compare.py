#!/usr/bin/env python3
"""Board crops and side-by-side comparison (developer tool; needs Pillow).

  tools/compare.py --make-crops
      Cut every entry of tools/crops/crops.json out of the reference board (or out of the image
      its optional "source" names, e.g. an owner's sheet) into art/crops/<name>.png.
  tools/compare.py <screenshot.png> <crop-name> <out.png> [x y w h]
      Place the region of the screenshot (default: whole image) left of the named board crop,
      both scaled to the same height, with a thin gap.
"""
import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
BOARD = ROOT / "art/boards/r2-B-gestileerd-warm_REFERENTIE.jpeg"
CROPS_JSON = ROOT / "tools/crops/crops.json"
CROPS_DIR = ROOT / "art/crops"
GAP = 8
HEIGHT = 600


def make_crops():
    images = {}
    CROPS_DIR.mkdir(parents=True, exist_ok=True)
    entries = json.loads(CROPS_JSON.read_text())
    for e in entries:
        src = ROOT / e["source"] if "source" in e else BOARD
        if src not in images:
            images[src] = Image.open(src).convert("RGB")
        board = images[src]
        x, y, w, h = e["box"]
        if x < 0 or y < 0 or x + w > board.width or y + h > board.height:
            sys.exit(f"crop {e['name']}: box {e['box']} outside {src.name} {board.size}")
        board.crop((x, y, x + w, y + h)).save(CROPS_DIR / f"{e['name']}.png", optimize=True)
    print(f"wrote {len(entries)} crops to {CROPS_DIR}")


def fit_height(im, height):
    return im.resize((max(1, round(im.width * height / im.height)), height), Image.LANCZOS)


def compare(shot, name, out, region):
    crop_path = CROPS_DIR / f"{name}.png"
    if not crop_path.exists():
        sys.exit(f"no crop named {name}: run tools/compare.py --make-crops first")
    left = Image.open(shot).convert("RGB")
    if region:
        x, y, w, h = region
        left = left.crop((x, y, x + w, y + h))
    left = fit_height(left, HEIGHT)
    right = fit_height(Image.open(crop_path).convert("RGB"), HEIGHT)
    sheet = Image.new("RGB", (left.width + GAP + right.width, HEIGHT), (255, 255, 255))
    sheet.paste(left, (0, 0))
    sheet.paste(right, (left.width + GAP, 0))
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out)
    print(f"wrote {out} (game left, board right)")


def main(argv):
    if argv == ["--make-crops"]:
        return make_crops()
    if len(argv) in (3, 7):
        region = [int(v) for v in argv[3:]] if len(argv) == 7 else None
        return compare(argv[0], argv[1], argv[2], region)
    sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
