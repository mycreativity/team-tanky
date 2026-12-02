#!/usr/bin/env python3
"""Light statistics of named regions in an image (developer tool; needs Pillow and numpy).

  tools/light_stats.py <image.png> <regions.json> <set> [--sheet out.png]

regions.json holds {"<set>": {"<name>": [[x, y, w, h], ...], ...}, ...}: per set (one image's
regions, e.g. "board" or "vignette"), per region name the boxes in pixels of that image. A
region may also be {"boxes": [...], "pct": [lo, hi]}: only the pixels whose L* lies between
those percentiles of the pooled boxes count (e.g. the lit or the shaded clumps of a box that
holds nothing but tree crowns). For every name the pixels of all its boxes are pooled and
printed:

  L      mean CIE L* (0..100, D65, from sRGB)
  p10    10th percentile of L*;  p90  90th percentile
  sat    mean HSV saturation (0..1)
  C      mean CIE LCh chroma
  h      hue angle of the mean a*, b* (degrees; 90 = yellow, 135 = yellow-green, 180 = green)
  hex    the mean colour (sRGB)

--sheet writes the image with the boxes drawn on it, to check what was measured.
Used to calibrate the light against the board (see the look-pass report, review (a)).
"""
import json
import sys

import numpy as np
from PIL import Image, ImageDraw


def srgb_to_lab(rgb):
    c = rgb / 255.0
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    m = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = lin @ m.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    L = 116 * f[:, 1] - 16
    a = 500 * (f[:, 0] - f[:, 1])
    b = 200 * (f[:, 1] - f[:, 2])
    return L, a, b


def stats(pixels):
    rgb = pixels.astype(np.float64)
    L, a, b = srgb_to_lab(rgb)
    mx, mn = rgb.max(axis=1), rgb.min(axis=1)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-9), 0.0)
    mean = rgb.mean(axis=0)
    return {
        "L": float(L.mean()), "p10": float(np.percentile(L, 10)), "p90": float(np.percentile(L, 90)),
        "sat": float(sat.mean()), "C": float(np.hypot(a, b).mean()),
        "h": float(np.degrees(np.arctan2(b.mean(), a.mean())) % 360),
        "hex": "#%02x%02x%02x" % tuple(int(round(v)) for v in mean), "n": int(len(rgb)),
    }


def measure(image, boxes_by_name):
    arr = np.asarray(image.convert("RGB"))
    out = {}
    for name, spec in boxes_by_name.items():
        boxes, pct = (spec["boxes"], spec.get("pct")) if isinstance(spec, dict) else (spec, None)
        px = np.concatenate([arr[y:y + h, x:x + w].reshape(-1, 3) for x, y, w, h in boxes])
        if pct:
            L = srgb_to_lab(px.astype(np.float64))[0]
            lo, hi = np.percentile(L, pct[0]), np.percentile(L, pct[1])
            px = px[(L >= lo) & (L <= hi)]
        out[name] = stats(px)
    return out


def main(argv):
    sheet = None
    if "--sheet" in argv:
        i = argv.index("--sheet")
        sheet = argv[i + 1]
        argv = argv[:i] + argv[i + 2:]
    if len(argv) != 3:
        sys.exit(__doc__)
    image = Image.open(argv[0])
    regions = json.load(open(argv[1]))[argv[2]]
    res = measure(image, regions)
    print(f"{'region':16s} {'L':>5s} {'p10':>5s} {'p90':>5s} {'sat':>5s} {'C':>5s} {'h':>4s}  hex")
    for name, s in res.items():
        print(f"{name:16s} {s['L']:5.1f} {s['p10']:5.1f} {s['p90']:5.1f} {s['sat']:5.2f} {s['C']:5.1f} {s['h']:4.0f}  {s['hex']}")
    if sheet:
        im = image.convert("RGB")
        d = ImageDraw.Draw(im)
        for name, spec in regions.items():
            for x, y, w, h in (spec["boxes"] if isinstance(spec, dict) else spec):
                d.rectangle([x, y, x + w, y + h], outline=(255, 0, 255), width=2)
                d.text((x + 2, y + 2), name, fill=(255, 255, 255))
        im.save(sheet)


if __name__ == "__main__":
    main(sys.argv[1:])
