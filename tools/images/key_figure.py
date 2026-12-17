#!/usr/bin/env python3
"""Cut one figure out of its flat magenta background, without a coloured edge.

    python3 tools/images/key_figure.py <img/raw/figure.png> <img/figure.png>

Alpha comes from how magenta a pixel is; the magenta is taken out of the half-covered edge pixels,
and what tint is left there (pink or green) is made neutral. The result is trimmed to the figure.
Refuses an output that exists. Needs Pillow and numpy.
"""
import pathlib, sys
import numpy as np
from PIL import Image, ImageFilter


def shrink(alpha, size):
    return np.asarray(Image.fromarray((alpha * 255).astype("uint8")).filter(ImageFilter.MinFilter(size))) / 255


def main():
    src, out = sys.argv[1:3]
    if pathlib.Path(out).exists():
        sys.exit(f"{out} exists: pick a new name")
    a = np.asarray(Image.open(src).convert("RGB")).astype(float)
    bg = np.median(np.concatenate([a[:20].reshape(-1, 3), a[:, :20].reshape(-1, 3)]), axis=0)
    excess = np.minimum(a[..., 0], a[..., 2]) - a[..., 1]
    full = min(bg[0], bg[2]) - bg[1]
    alpha = np.clip(1 - (excess - 12) / (full * 0.85 - 12), 0, 1)
    alpha[alpha < 0.1] = 0
    alpha = (alpha + shrink(alpha, 3)) / 2  # half a pixel in, so no mixed pixel stays opaque
    al = alpha[..., None]
    c = np.clip((a - (1 - al) * bg) / np.maximum(al, 0.25), 0, 255)
    edge = shrink(alpha, 9) < 0.98
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    pink = np.maximum(np.minimum(r, b) - g, 0) * edge
    green = np.maximum(g - np.maximum(r, b), 0) * edge
    c = np.dstack([r - pink, g - green, b - pink])
    im = Image.fromarray(np.dstack([c, alpha * 255]).round().astype("uint8"), "RGBA")
    # Trim on solid rows and columns, so a stray pixel at the image's border does not count.
    solid = alpha > 0.5
    xs = np.where(solid.sum(0) > 8)[0]; ys = np.where(solid.sum(1) > 8)[0]
    im = im.crop((max(xs[0] - 2, 0), max(ys[0] - 2, 0), min(xs[-1] + 3, im.width), min(ys[-1] + 3, im.height)))
    im.save(out, optimize=True)
    print(out, im.size)


main()
