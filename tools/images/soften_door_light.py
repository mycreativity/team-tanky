#!/usr/bin/env python3
"""Take the blue wash off the door side of the Rookie and the Marine (#451), without a paid call.

    python3 tools/images/soften_door_light.py [<out folder>]

The model washed the whole right arm, hip and leg with pale blue, so they looked half transparent in the hangar. Per material (cloth, skin)
the washed part takes its colours and its contrast from the same material on the unwashed side of the same figure: a brightness there keeps
its rank, and gets the colour that brightness has on the good side. How much, follows how blue a place is. A thin cool edge stays.
Reads ranks-final-<name>.png, writes ranks-final-<new name>.png; refuses an output that exists. Needs Pillow and numpy.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw

IMG = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'art', 'brand-v2', 'img')
OUT = sys.argv[1] if len(sys.argv) > 1 else IMG
LUM = np.array([0.2126, 0.7152, 0.0722])
JOBS = {  # name: (new name, [(material's washed outline, the box of the same material on the good side, its warmth (r - b) / brightness)])
    'rookie-2': ('rookie-3', [
        ([(392, 275), (640, 275), (640, 1300), (392, 1300)], (150, 700, 380, 1200), 0.40),
        ([(420, 425), (505, 432), (522, 530), (592, 552), (600, 610), (566, 662), (492, 640), (472, 565), (424, 505)], (90, 470, 340, 640), 0.42)]),
    'marine': ('marine-2', [
        ([(478, 292), (640, 292), (640, 592), (505, 604), (497, 520), (512, 420), (478, 330)], (50, 290, 200, 470), 0.30),
        ([(503, 594), (566, 578), (590, 728), (548, 742), (512, 668)], (20, 480, 180, 570), 0.42)]),
}


def blur(a, r):
    n = int(r * 3)
    k = np.exp(-0.5 * (np.arange(-n, n + 1) / r) ** 2)
    k /= k.sum()
    for axis in (0, 1):
        a = np.apply_along_axis(lambda v: np.convolve(v, k, 'same'), axis, a)
    return a


for name, (new, parts) in JOBS.items():
    out = os.path.join(OUT, f'ranks-final-{new}.png')
    if os.path.exists(out):
        sys.exit(f'{out} exists: pick a new name')
    im = np.asarray(Image.open(os.path.join(IMG, f'ranks-final-{name}.png')).convert('RGBA')).astype(float)
    rgb, solid = im[..., :3], im[..., 3] > 250
    lum = rgb @ LUM
    warm = blur((rgb[..., 0] - rgb[..., 2] + 60) * solid, 7) / np.maximum(blur(solid * 100.0, 7) / 100, 1e-3) - 60
    warm = warm / np.maximum(blur(lum * solid, 7) / np.maximum(blur(solid * 100.0, 7) / 100, 1e-3), 8)
    # the thin edge on the door's side that keeps its light: how far to the empty background on the right
    gap = np.zeros(lum.shape)
    run = np.zeros(lum.shape[0])
    for x in range(lum.shape[1] - 1, -1, -1):
        run = np.where(im[:, x, 3] > 128, run + 1, 0)
        gap[:, x] = run
    inside = np.clip((blur(np.minimum(gap, 40), 1.5) - 4) / 8, 0, 1)
    res, taken = rgb.copy(), np.zeros(lum.shape)
    for shape, (x0, y0, x1, y1), goal in reversed(parts):  # skin before cloth: it lies on it
        area = Image.new('L', (im.shape[1], im.shape[0]), 0)
        ImageDraw.Draw(area).polygon(shape, fill=255)
        hard = np.asarray(area) > 0
        area = blur(np.asarray(area).astype(float), 3) / 255 * (1 - taken)
        taken = np.maximum(taken, hard * 1.0)
        wash = np.clip((goal * 0.95 - warm) / (goal * 0.45), 0, 1)
        k = blur(wash * 255, 4) / 255 * area * inside * solid
        good = np.zeros(lum.shape, bool)
        good[y0:y1, x0:x1] = True
        good &= solid & (warm > goal * 0.75)
        ref, rl = rgb[good], lum[good]
        here = lum[hard & solid & (k > 0.4)]
        q = np.linspace(0, 100, 41)
        same = np.interp(lum, np.maximum.accumulate(np.percentile(here, q) + q * 1e-6), np.percentile(rl, q))  # the same rank in brightness
        target = lum * 0.35 + same * 0.65
        bins = np.clip((rl / 6).astype(int), 0, 42)
        have = [b for b in range(43) if (bins == b).sum() > 40]
        ramp = np.array([ref[bins == b].mean(0) for b in have])
        at = np.array(have) * 6 + 3.0
        col = np.dstack([np.interp(target, at, ramp[:, c]) for c in range(3)])
        col *= (target / np.maximum(col @ LUM, 1))[..., None]
        res = res * (1 - k[..., None]) + col * k[..., None]
    if name == 'marine':  # the netting that hangs from his hat holds the magenta of the background: olive again
        l = res @ LUM
        net = np.zeros(lum.shape, bool)
        net[85:215, 235:292] = net[125:255, 455:540] = True
        net &= (res[..., 2] > res[..., 1] * 0.9) & (res[..., 0] > res[..., 1])
        res = np.where(net[..., None], l[..., None] * np.array([1.0, 1.03, 0.72]), res)
    Image.fromarray(np.dstack([np.clip(res, 0, 255), im[..., 3]]).round().astype('uint8'), 'RGBA').save(out, optimize=True)
    print(out)
