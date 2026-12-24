"""The camos large, for the two halves of the versus screen (#456): assets/ui/journey/wide-<n>.webp, 720 x 600, no seams.

The camos with a shape of their own: the rule of camo_swatches.py on a larger piece. The plain ones: the bands that the units wear in the
battle (tools/blender/kit/paint_mask.py `_bands`: the nearest of jittered points in a turned, stretched frame, so every border is a
straight line; 45 / 35 / 20 % of the three tones), each with its own seed, so two plain camos side by side do not show one pattern twice.

    python3 tools/images/camo_wide.py            all of them (a few minutes)
    python3 tools/images/camo_wide.py 46 70      those numbers
"""
import os, sys
import numpy as np
from PIL import Image
from camo_swatches import CAMOS, ROOT, h3, noise, paint, shape

W, H, SS = 720, 600, 2          # drawn twice as large and halved: smooth edges
METRE = 90                      # pixels of the picture
CELL, STRETCH, TURN, WARP = 1.2, 1.9, 0.5, 0.1
SHARE = (0.45, 0.35, 0.2)
NEARER = {'scales': 1.8, 'cracked': 1.4, 'stars': 1.3}  # #472: small drawings, seen from nearer by: calmer behind the names, and half the bytes


def bands(x, y, seed):
    """The tone (0, 1, 2) at x, y (metres): bands about CELL x CELL * STRETCH, as on the tanks."""
    c, s = np.cos(TURN), np.sin(TURN)
    x, y, o = x * c + y * s, -x * s + y * c, np.zeros_like(x) + seed * 7.31
    x, y = x + (noise(x * 0.45, y * 0.45, o) - 0.5) * 2 * WARP, y + (noise(x * 0.45, y * 0.45, o + 9) - 0.5) * 2 * WARP
    qx, qy = x / STRETCH / CELL, y / CELL
    gx, gy = np.floor(qx), np.floor(qy)
    best, pick = np.full_like(x, 1e9), np.zeros_like(x)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            ix, iy = gx + dx, gy + dy
            d = (qx - ix - 0.15 - 0.7 * h3(ix + 50, iy + 50, o)) ** 2 + (qy - iy - 0.15 - 0.7 * h3(ix + 50, iy + 50, o + 1)) ** 2
            near = d < best
            best, pick = np.where(near, d, best), np.where(near, h3(ix + 50, iy + 50, o + 2), pick)
    return (pick >= SHARE[0]).astype(int) + (pick >= SHARE[0] + SHARE[1])


def best_seed(num, x, y):
    """The first seeds of this camo, and of those the one whose shares come nearest to SHARE (paint_mask.py picks its seeds so too)."""
    def off(seed):
        k = bands(x[::8, ::8], y[::8, ::8], seed)
        return sum(abs((k == i).mean() - SHARE[i]) for i in range(3))
    return min(range(num * 40, num * 40 + 40), key=off)


if __name__ == '__main__':
    y, x = np.mgrid[0:H * SS, 0:W * SS] / (METRE * SS)
    y = 3.0 - y
    total = 0
    lo, hi = [int(a) for a in sys.argv[1:3]] or (1, 999)
    for num, name, tones, form in CAMOS:
        if not lo <= num <= hi: continue
        near = NEARER.get(form, 1)
        zone = shape(form, x / near, y / near, np.zeros_like(x)) if form else bands(x, y, best_seed(num, x, y))
        out = os.path.join(ROOT, 'assets', 'ui', 'journey', f'wide-{num}.webp')
        Image.fromarray(paint(tones, zone)).resize((W, H), Image.LANCZOS).save(out, quality=60, method=6)
        total += os.path.getsize(out)
    print('together', total // 1024, 'KB')
