"""Insignia concept board (#328): the current sticker, the stencil and the patch on four camos.

    python3 art/insignia/compose.py   ->  art/insignia/img/board.jpg

Keys the flat green out of the generated sheets (img/raw/*-sheet.png), cuts each cell along the magenta gutters and places it.
The stencil is tinted by the camo's light and dark (painted on); the patch gets a small shadow (sewn on). Needs Pillow."""
import os
from PIL import Image, ImageChops, ImageFilter, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
T, PAD = 240, 30


def cells(sheet):
    im = Image.open(os.path.join(HERE, 'img', 'raw', sheet)).convert('RGB')
    W, H = im.size
    px = im.load()
    mag = lambda x: sum(1 for y in range(0, H, 4) if px[x, y][0] > 200 and px[x, y][1] < 80 and px[x, y][2] > 200) > H / 8
    cols, start = [], None
    for x in range(W):
        if not mag(x) and start is None: start = x
        if mag(x) and start is not None:
            if x - start > 40: cols.append((start, x))
            start = None
    out = []
    for a, b in cols:
        c = im.crop((a + 10, 14, b - 10, H - 14))
        r, g, bl = c.split()
        # green where g leads both r and b; soft edge over 40 levels
        lead = ImageChops.subtract(g, ImageChops.lighter(r, bl))
        alpha = ImageOps.invert(lead.point(lambda v: 0 if v < 60 else min(255, (v - 60) * 6)))
        g2 = ImageChops.darker(g, ImageChops.lighter(r, bl).point(lambda v: v + 20))  # despill
        rgba = Image.merge('RGBA', (r, g2, bl, alpha))
        out.append(rgba.crop(alpha.point(lambda v: 255 if v > 128 else 0).getbbox()))
    return out


def fit(im, size):
    im = im.copy(); im.thumbnail((size, size), Image.LANCZOS); return im


def current(n):
    return Image.open(os.path.join(ROOT, 'art', 'brand-v2', 'img', f'sticker-cut-{n}.png')).convert('RGBA')


def place(tile, ins, mode):
    ins = fit(ins, T - 2 * PAD)
    x, y = (T - ins.width) // 2, (T - ins.height) // 2
    if mode == 'stencil':
        under = tile.crop((x, y, x + ins.width, y + ins.height)).convert('L')
        light = under.point(lambda v: int(170 + v * 85 / 255))  # the camo's own light and dark show through the paint
        rgb = ImageChops.multiply(ins.convert('RGB'), Image.merge('RGB', (light,) * 3))
        ins = Image.merge('RGBA', (*rgb.split(), ins.getchannel('A').point(lambda v: v * 0.92)))
    if mode == 'patch':
        sh = Image.new('RGBA', ins.size, (0, 0, 0, 0)); sh.putalpha(ins.getchannel('A').point(lambda v: v * 0.55))
        tile.alpha_composite(sh.filter(ImageFilter.GaussianBlur(4)), (x + 3, y + 5))
    tile.alpha_composite(ins, (x, y))


CAMOS = [(1, 'woodland'), (2, 'desert'), (6, 'night'), (7, 'rust')]
SUBJ = [10, 7, 25]  # wolf, skull, dragon
stencil, patch = cells('stencil-sheet.png'), cells('patch-sheet.png')
assert len(stencil) == len(patch) == 3, (len(stencil), len(patch))
GAP = 16
board = Image.new('RGBA', (9 * T + 2 * GAP, 4 * T), (24, 26, 28, 255))
for row, (n, _) in enumerate(CAMOS):
    camo = Image.open(os.path.join(ROOT, 'assets', 'ui', 'journey', f'camo-{n}.webp')).convert('RGBA')
    for group, (mode, items) in enumerate([('now', [current(s) for s in SUBJ]), ('stencil', stencil), ('patch', patch)]):
        for i, ins in enumerate(items):
            tile = camo.resize((T * 2, T * 2)).crop((i * 60, row * 40, i * 60 + T, row * 40 + T))
            place(tile, ins, mode)
            board.alpha_composite(tile, ((group * 3 + i) * T + group * GAP, row * T))
board.convert('RGB').save(os.path.join(HERE, 'img', 'board.jpg'), quality=90)
