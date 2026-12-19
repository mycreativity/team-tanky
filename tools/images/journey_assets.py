#!/usr/bin/env python3
"""The images of the player journey (#267): assets/ui/journey/*.webp out of art/brand-v2/img and art/hub/img.

    python3 tools/images/journey_assets.py            all of them
    python3 tools/images/journey_assets.py plates     one set: figures, portraits, plates, parts, stickers, camos, scenes

Sizes are what a screen shows at 3x. Nothing in art/ is written. Needs Pillow with webp and numpy.

The steel plates. A plate of any width may stretch neither its bolts nor its holes, welds and dents, so a plate is
three files, put together by src/journey/ui/ui.css (.plate-art):
  plate-<colour>-<s|m|l>  left end, 8 px of even middle, right end. The middle is the same in every column, so it can be
                          drawn at any width (border-image). s has no weld, m one, l two (yellow has no welds: s and l): ui.css picks by the plate's shape.
  plate-<colour>-bolts    one bolt above and one below in an empty tile, repeated with background-repeat: space.
  plate-<colour>-face     the scratches and worn paint of the real middle, faded out at both sides, drawn at its own shape.
The numbers are positions in the source (279 high): each cut lies half a bolt distance (67) past the last bolt of its end.
"""
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
IMG = os.path.join(ROOT, 'art', 'brand-v2', 'img')
OUT = os.path.join(ROOT, 'assets', 'ui', 'journey')
PLATE_H = 216  # px: 72 px at 3x, the highest plate ([Into battle])
PITCH = 134  # px in the source between two bolts of the middle
MID = 8  # px of even middle in a file

RANKS = {  # id: (figure, portrait); the order and the names are src/journey/data/ranks.js
    'rookie': ('rookie-final-c', 'rookie-avatar-l-2'), 'corporal': ('corporal-final', 'ranks-ladder-1'),
    'sergeant': ('sergeant-final', 'ranks-ladder-2'), 'marine': ('marine-final', 'ranks-special-1'),
    'commander': ('commander-final-d', 'commander-avatar-l-2'), 'lieutenant': ('lieutenant-final', 'ranks-ladder-3'),
    'captain': ('captain-final', 'ranks-ladder-6'), 'spy': ('spy-final', 'ranks-special-2'),
    'colonel': ('colonel-final', 'ranks-special-3'), 'general': ('general-final', 'ranks-special-4'),
}
# colour: source, the clean middle (x from, to), its bolts (top, bottom: x, y), the ends (left cut, right cut)
PLATES = {
    'steel': dict(src='plate-steel-b', clean=(382, 782), bolts=((582, 22), (582, 255)), ends=dict(s=(249, 914), m=(249, 782), l=(382, 782))),
    'yellow': dict(src='plate-yellow', clean=(420, 806), bolts=((582, 22), (582, 256)), ends=dict(s=(249, 914), l=(344, 820))),
}


def load(name, folder=IMG):
    for ext in ('.png', '.jpg'):
        p = os.path.join(folder, name + ext)
        if os.path.exists(p):
            return Image.open(p)
    raise SystemExit(f'no source {name}')


def save(im, name, q=82):
    os.makedirs(OUT, exist_ok=True)
    p = os.path.join(OUT, name + '.webp')
    im.save(p, 'WEBP', quality=q, alpha_quality=90, method=6)
    print(f'{name:26} {im.width:5} x {im.height:<5} {os.path.getsize(p) / 1000:7.1f} KB')


def fit(im, w, h=None):
    h = h or round(im.height * w / im.width)
    return im if im.size == (w, h) else im.resize((w, h), Image.LANCZOS)


def high(im):
    """To PLATE_H, with the colour weighted by alpha so the holes get no dark rim."""
    w = round(im.width * PLATE_H / im.height)
    return im.convert('RGBa').resize((w, PLATE_H), Image.LANCZOS).convert('RGBA')


def ramp(n):
    t = (np.arange(n) + 0.5) / n
    return (t * t * (3 - 2 * t))[None, :, None]


def plates():
    for colour, p in PLATES.items():
        a = np.asarray(load(p['src']).convert('RGBA')).astype(float)
        a0, a1 = p['clean']
        free = np.ones(a.shape[1], bool)  # columns of the clean middle without a bolt
        free[:a0] = free[a1:] = False
        for x in range(p['bolts'][0][0] - 4 * PITCH, a.shape[1], PITCH):
            free[max(0, x - 26):x + 26] = False
        even = np.median(a[:, free], axis=1)[:, None]  # one column: the plate with no scratch, bolt or chip
        even[:, :, 3] = np.where(even[:, :, 3] > 127, 255, 0)
        for size, (left, right) in p['ends'].items():
            l, r, n = a[:, :left].copy(), a[:, right:].copy(), 46
            t = ramp(n)
            l[:, -n:] = l[:, -n:] * (1 - t) + even * t  # the end runs out into the even column
            r[:, :n] = even * (1 - t) + r[:, :n] * t
            mid = np.repeat(even, MID, axis=1)
            # Scaled apart, so no mixing over the cuts: the slices in ui.css are exact.
            parts = [high(Image.fromarray(np.clip(x, 0, 255).astype('uint8'))) for x in (l, mid, r)]
            parts[1] = parts[1].resize((MID, PLATE_H))
            im = Image.new('RGBA', (sum(x.width for x in parts), PLATE_H))
            x = 0
            for part in parts:
                im.paste(part, (x, 0))
                x += part.width
            save(im, f'plate-{colour}-{size}', 86)
            print(f'    slices: left {parts[0].width}, right {parts[2].width} of {PLATE_H}; from {(parts[0].width + parts[2].width) / PLATE_H:.2f} times as wide as high')
        # the bolts: cut round, a soft edge over the paint
        w = PITCH
        tile = np.zeros((a.shape[0], w, 4))
        yy, xx = np.mgrid[:a.shape[0], :w]
        for x, y in p['bolts']:
            src = a[:, x - w // 2:x - w // 2 + w]
            m = np.clip((17.5 - np.hypot(xx - w / 2, yy - y)) / 3, 0, 1)
            tile[..., :3] = np.where(m[..., None] > 0, src[..., :3], tile[..., :3])
            tile[..., 3] = np.maximum(tile[..., 3], m * 255)
        save(high(Image.fromarray(tile.astype('uint8'))), f'plate-{colour}-bolts', 86)
        # the face: the real middle where it differs from the even column, its bolts taken out, faded to both sides
        f = a[:, a0:a1].copy()
        for x in range(p['bolts'][0][0] - 4 * PITCH, a.shape[1], PITCH):
            for y in (p['bolts'][0][1], p['bolts'][1][1]):
                yy, xx = np.mgrid[:f.shape[0], :f.shape[1]]
                m = np.clip((24 - np.hypot(xx + a0 - x, yy - y)) / 6, 0, 1)[..., None]
                f[..., :3] = f[..., :3] * (1 - m) + even[..., :3] * m
        diff = np.abs(f[..., :3] - even[..., :3]).max(axis=2)
        alpha = np.clip(diff / 12, 0, 1) * 255
        alpha = np.asarray(Image.fromarray(alpha.astype('uint8')).filter(ImageFilter.GaussianBlur(1.2))).astype(float)
        n = 60
        alpha[:, :n] *= ramp(n)[..., 0]
        alpha[:, -n:] *= ramp(n)[..., 0][:, ::-1]
        f[..., 3] = np.minimum(alpha, f[..., 3])
        save(high(Image.fromarray(np.clip(f, 0, 255).astype('uint8'))), f'plate-{colour}-face', 76)
    save(fit(load('plate-gunmetal').convert('RGBa'), round(344 * PLATE_H / 279), PLATE_H).convert('RGBA'), 'plate-gunmetal', 86)


def parts():
    save(fit(load('part-avatar-frame').convert('RGBA'), 168), 'part-frame', 86)  # the menu and back button: 52 px
    save(fit(load('part-strap').convert('RGBA'), 130), 'part-strap', 84)
    save(fit(load('part-hazard-stripes').convert('RGB'), 257), 'part-hazard', 74)
    save(fit(load('part-lamp').convert('RGBA'), 114), 'part-lamp', 86)


def figures():
    for rank, (figure, _) in RANKS.items():
        im = load(figure).convert('RGBA')
        save(im if im.width <= 610 else fit(im, 610), f'figure-{rank}', 80)


def portraits():
    for rank, (_, portrait) in RANKS.items():
        im = load(portrait).convert('RGB')
        s = min(im.size)
        save(fit(im.crop(((im.width - s) // 2, 0, (im.width + s) // 2, s)), 168), f'portrait-{rank}', 80)


def stickers():
    for i in range(1, 31):
        save(load(f'sticker-cut-{i}').convert('RGBA'), f'sticker-{i}', 80)


def camos():
    for i in range(1, 16):
        save(fit(load(f'camo-{i}').convert('RGB'), 192), f'camo-{i}', 74)


def scenes():
    save(load('hangar-4', os.path.join(ROOT, 'art', 'hub', 'img')).convert('RGB'), 'hangar', 80)
    for name in ('end-victory', 'end-defeat', 'match-wide'): # J09a, J09b (#281); J07 (#279) and J09c (#281)
        save(load(name).convert('RGB'), name, 72)


SETS = dict(plates=plates, parts=parts, figures=figures, portraits=portraits, stickers=stickers, camos=camos, scenes=scenes)
for name in sys.argv[1:] or SETS:
    SETS[name]()
total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
print(f'assets/ui/journey: {total / 1e6:.2f} MB of 4 MB')
