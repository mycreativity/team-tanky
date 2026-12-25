#!/usr/bin/env python3
"""The images of the player journey (#267): assets/ui/journey/*.webp out of art/brand-v2/img and art/hub/img.

    python3 tools/images/journey_assets.py            all of them
    python3 tools/images/journey_assets.py plates     one set: figures, portraits, plates, parts, welded, stickers, camos, scenes, road

The looks 2 to 4 of a rank figure and the fire (#484) come from art/ranks-grow-484/game_files.py.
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
from PIL import Image, ImageDraw, ImageFilter

from rank_pictures import FINALS, figure, portrait

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
IMG = os.path.join(ROOT, 'art', 'brand-v2', 'img')
OUT = os.path.join(ROOT, 'assets', 'ui', 'journey')
PLATE_H = 216  # px: 72 px at 3x, the highest plate ([Into battle])
PITCH = 134  # px in the source between two bolts of the middle
MID = 8  # px of even middle in a file

RANKS = list(FINALS)  # the ranks in the game: src/journey/data/ranks.js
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


def save(im, name, q=82, alpha=90):
    p = os.path.join(OUT, name + '.webp')
    os.makedirs(os.path.dirname(p), exist_ok=True)
    im.save(p, 'WEBP', quality=q, alpha_quality=alpha, method=6)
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


def welded():
    """The steel plate behind Loadout and the weld to the hazard bay (#319), made at 4x and saved at 3x. 84 px show; the rest, to 120, lies under a phone's unsafe edge."""
    k, shown, h = 4, 84 * 4, 120 * 4
    rng = np.random.default_rng(7)

    def wobble(step):
        xs = np.arange(0, h + step, step)
        return np.interp(np.arange(h), xs, rng.normal(size=len(xs)))[:, None]

    def lit(height, steep):  # light from the top left, as on the other plates
        gy, gx = np.gradient(height)
        n = np.dstack([-gx * steep, -gy * steep, np.ones_like(height)])
        return np.clip(n / np.linalg.norm(n, axis=2, keepdims=True) @ np.array([-.45, -.7, .56]), 0, 1)

    def soft(mask, r):
        return np.asarray(mask.filter(ImageFilter.GaussianBlur(r)), float) / 255

    # the plate: brushed gunmetal, lighter than the button on it, its top left corner cut
    w, cut = 166 * k, 10 * k
    steel = np.asarray(load('tex-gunmetal').convert('RGB').resize((w * 2, w * 2)).crop((w // 2, 60, w // 2 + w, 60 + h)), float)
    scorch = np.asarray(load('tex-scorched').convert('RGB').resize((w * 3 // 2, w * 3 // 2)).crop((0, 0, w, h)), float)
    t = steel * .88 + scorch * .12
    t = (t - t.mean()) * 1.5 + np.array([104, 110, 116])
    grain = np.apply_along_axis(lambda r: np.convolve(r, np.ones(41) / 41, 'same'), 1, rng.random((h, w)) * 255)
    t += (grain - grain.mean())[..., None] * .55
    shape = Image.new('L', (w, h), 0)
    ImageDraw.Draw(shape).polygon([(cut, 0), (w, 0), (w, h), (0, h), (0, cut)], fill=255)
    wide = Image.fromarray(np.pad(np.asarray(shape), ((0, 0), (0, 20)), mode='edge'))  # no bevel at the seam
    t *= (.45 + lit(soft(wide, 5)[:, :w] * 14, 1) / .56 * .55)[..., None]
    button = Image.new('L', (w, h), 0)  # 140 x 72 at (14, 10): grime on the plate around it
    ImageDraw.Draw(button).polygon([(x * k, y * k) for x, y in ((28, 10), (140, 10), (154, 24), (154, 68), (140, 82), (28, 82), (14, 68), (14, 24))], fill=255)
    t *= (1 - .38 * soft(button, 7))[..., None]
    t *= np.interp(np.arange(h), [0, shown], [1.12, .72])[:, None, None]
    im = Image.fromarray(np.clip(t, 0, 255).astype('uint8')).convert('RGBA')
    im.putalpha(shape)
    ImageDraw.Draw(im).line([(0, h), (0, cut), (cut, 0), (w, 0)], fill=(16, 19, 22, 255), width=6)
    save(fit(im, 166 * 3), 'part-backplate', 80)

    # the weld: a rippled bead on the seam (x = 18) and the colours the heat left beside it
    w = 36 * k
    y, x = np.mgrid[0:h, 0:w].astype(float)
    off = np.abs(x - w / 2 - wobble(22) * 1.6)
    half = 3.3 * k + wobble(13) * 1.8
    u = off / half
    body = np.sqrt(np.clip(1 - u * u, 0, 1))
    ripple = ((y + wobble(30) * 3) / (2.3 * k) + .55 * u * u) % 1
    bead = body * 9 + np.sqrt(body) * ripple * 3.2
    light = lit(sum(np.roll(bead, (i, j), (0, 1)) for i in (-1, 0, 1) for j in (-1, 0, 1)) / 9, .55)[..., None]
    rgb = np.array([118, 121, 124]) * (.25 + 1.15 * light) + np.clip(light - .86, 0, 1) * 260
    alpha = np.clip((1 - u) * half / 2, 0, 1)[..., None]
    heat, heat_a = np.zeros((h, w, 3)), np.zeros((h, w, 1))
    away = off / k * (1 + .12 * wobble(40))
    for colour, at, spread, strength in (((30, 22, 18), 3.3, 2, .6), ((150, 92, 38), 6.3, 2.4, .34), ((58, 70, 120), 9.8, 3, .26)):
        g = (np.exp(-((away - at) / spread) ** 2) * strength)[..., None]
        total = g + heat_a * (1 - g)
        heat = (np.array(colour) * g + heat * heat_a * (1 - g)) / np.maximum(total, 1e-6)
        heat_a = total
    heat_a = heat_a * np.clip((w / 2 - np.abs(x - w / 2)) / 14, 0, 1)[..., None]
    a = alpha + heat_a * (1 - alpha)
    rgb = (rgb * alpha + heat * heat_a * (1 - alpha)) / np.maximum(a, 1e-6)
    save(fit(Image.fromarray(np.dstack([np.clip(rgb, 0, 255), a * 255]).astype('uint8'), 'RGBA'), 36 * 3), 'part-weld', 84)


def figures():
    for rank in RANKS:
        save(figure(rank), f'figure-{rank}', 80)


def portraits():
    for rank in RANKS:
        save(fit(portrait(rank), 168), f'portrait-{rank}', 80)


def stickers():
    """The 119 insignia (#330, #472, #486, #431, #433): the embroidered patches of art/insignia/img, for the menus, as sticker-<n>.webp; and small/sticker-<n>.webp
    for the lists, whose tiles are 40 px: 120 px at 3x, a quarter of the bytes and of the memory."""
    for i in range(1, 120):
        im = load(f'patch-{i}', os.path.join(ROOT, 'art', 'insignia', 'img')).convert('RGBA')
        if i > 100: im.thumbnail((408, 408), Image.LANCZOS)  # #472: 136 px at 3x, the largest a screen shows (J07)
        if i > 117: im.thumbnail((280, 280), Image.LANCZOS)  # #431, #433: a dense drawing; at 408 px and quality 80 it was 39 KB, twice the others, and the menu pictures have a limit (now 12 KB)
        save(im, f'sticker-{i}', *((80, 90) if i < 118 else (46, 40)))
        k = 120 / max(im.size)
        save(im.convert('RGBa').resize((round(im.width * k), round(im.height * k)), Image.LANCZOS).convert('RGBA'), f'small/sticker-{i}', 60, 60)


def camos():
    for i in range(1, 71):  # the 70 camos of src/journey/data/looks.js (#331, #472)
        save(fit(load(f'camo-{i}').convert('RGB'), 192), f'camo-{i}', 74)


def scenes():
    save(load('hangar-4', os.path.join(ROOT, 'art', 'hub', 'img')).convert('RGB'), 'hangar', 80)
    for name in ('match-wide',): # behind the name (J02); J09 stands over the battlefield itself (#454)
        save(load(name).convert('RGB'), name, 72)


def road():
    """Tour of Duty (#453, #487): what it draws at 108 to 268 px wide, as files of its own, each loaded when its stop comes near. The units are
    the design's pictures (art/brand-v2/img/road); the rank figures to the waist, 324 wide. A camo is its own pattern (camos())."""
    src = os.path.join(IMG, 'road')
    os.makedirs(os.path.join(OUT, 'road'), exist_ok=True)
    for f in sorted(os.listdir(src)):
        if f.startswith('camo-'):
            continue
        im = Image.open(os.path.join(src, f))
        save(fit(im, 440) if im.width > 440 and f.startswith('unit-') else im, 'road/' + f[:-5], 76)
    for rank in RANKS:
        im = figure(rank)
        save(fit(im.crop((0, 0, im.width, round(im.width * 1.28))), 324), f'road/figure-{rank}', 76)


SETS = dict(plates=plates, parts=parts, welded=welded, figures=figures, portraits=portraits, stickers=stickers, camos=camos, scenes=scenes, road=road)
for name in sys.argv[1:] or SETS:
    SETS[name]()
total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
print(f'assets/ui/journey: {total / 1e6:.2f} MB of 6.8 MB')
