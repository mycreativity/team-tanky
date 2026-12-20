"""Cut an insignia sheet (#329) into keyed RGBA pictures: the cells along the magenta gutters, the flat green keyed out.

    python3 art/insignia/cut.py <raw-sheet.png> <patch|stencil> <id> x10   ->  art/insignia/img/<kind>-<n>.png (n from insignia.json)
Never overwrites a file that exists. Needs Pillow."""
import json, os, sys
from PIL import Image, ImageChops, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))


def runs(flags, min_len=40):
    out, start = [], None
    for i, f in enumerate(flags + [True]):
        if not f and start is None: start = i
        if f and start is not None:
            if i - start > min_len: out.append((start, i))
            start = None
    return out


def key(c):
    r, g, b = c.split()
    rb = ImageChops.lighter(r, b)
    lead = ImageChops.subtract(g, rb)
    alpha = ImageOps.invert(lead.point(lambda v: 0 if v < 60 else min(255, (v - 60) * 6)))
    g2 = ImageChops.darker(g, rb.point(lambda v: v + 20))  # despill
    out = Image.merge('RGBA', (r, g2, b, alpha))
    return out.crop(alpha.point(lambda v: 255 if v > 128 else 0).getbbox())


def cells(path):
    im = Image.open(path).convert('RGB'); W, H = im.size; px = im.load()
    mag = lambda p: p[0] > 150 and p[1] < 120 and p[2] > 150 and p[0] - p[1] > 80
    cols = runs([sum(mag(px[x, y]) for y in range(0, H, 4)) > H / 12 for x in range(W)])
    rows = runs([sum(mag(px[x, y]) for x in range(0, W, 4)) > W / 12 for y in range(H)])
    return [key(im.crop((a + 8, t + 8, b - 8, u - 8))) for t, u in rows for a, b in cols]


if __name__ == '__main__':
    sheet, kind, ids = sys.argv[1], sys.argv[2], sys.argv[3:]
    num = {o['id']: o['n'] for o in json.load(open(os.path.join(HERE, 'insignia.json')))}
    got = cells(sheet)
    assert len(got) == len(ids), f'{len(got)} cells for {len(ids)} ids'
    for c, i in zip(got, ids):
        out = os.path.join(HERE, 'img', f'{kind}-{num[i]}.png')
        assert not os.path.exists(out), f'{out} exists: never overwrite'
        c.save(out)
    print(len(got), 'cut')
