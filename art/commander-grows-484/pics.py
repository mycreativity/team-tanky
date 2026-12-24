"""Pieces for the owner's sheet: the General of today beside the themes, and the head of every step at the same place (for the check of the face)."""
from PIL import Image; import json
D = json.loads(open('dims.js').read().split('DIMS = ')[1].rstrip(';\n'))
g = Image.open('../brand-v2/img/ranks-final-general-2.png').convert('RGBA'); g = g.crop(g.getbbox()); g = g.resize((round(g.width * 1310 / g.height), 1310), Image.LANCZOS); g.resize((round(g.width * .7), 917), Image.LANCZOS).save('img/web/gen.webp', quality=80)
D['gen'] = dict(w=g.width, h=1310, cx=g.width / 2, up=0, kb=43)
top = open('dims.js').read().split('var DIMS')[0]; open('dims.js', 'w').write(top + 'var DIMS = ' + json.dumps(D) + ';\n')
# the yellow mark on the blue pennant says nothing and might be read as a flag: painted blue
import numpy as np
w = Image.open('img/cut/w5.png'); A = np.asarray(w).copy(); y0, y1, x0, x1 = 1056, 1122, 406, 439; P = A[y0:y1, x0:x1, :3].astype(float); m = np.clip((P[..., 0] - P[..., 2] - 10) / 50, 0, 1)[..., None]; A[y0:y1, x0:x1, :3] = P * (1 - m) + (np.array([58, 112, 205]) * (P.mean(-1, keepdims=True) / 190).clip(.5, 1.1)) * m
w = Image.fromarray(A, 'RGBA'); w.save('img/cut/w5.png'); w.convert('RGBa').resize((round(w.width * .7), round(w.height * .7)), Image.LANCZOS).convert('RGBA').save('img/web/w5.webp', quality=80); w.crop((330, 1000, 480, 1200)).resize((600, 800)).save('shots/pennant.png')
raw = {n: (f, i) for f, l in (('steps-234', ['d2', 'd3', 'd4']), ('tops', ['d5', 'v5', 'w5'])) for i, n in enumerate(l)}
S = Image.new('RGB', (7 * 420, 860), (64, 70, 76))
for i, n in enumerate(['d1', 'd2', 'd3', 'd4', 'd5', 'v5', 'w5']):
    d = D[n]; a = Image.open(f'img/cut/{n}.png'); x = int(d['cx'] - 240); y = d['up'] - 10
    c = Image.new('RGBA', (420, 420)); c.paste(a.crop((max(0, x), max(0, y), x + 420, y + 420)), (max(0, -x), max(0, -y))); f = Image.new('RGB', (420, 420), (64, 70, 76)); f.paste(c, (0, 0), c); S.paste(f, (i * 420, 0)); f.resize((360, 360), Image.LANCZOS).save(f'shots/face-{n}.jpg', quality=92)
    if n in raw:
        r = Image.open(f'img/raw/commander-{raw[n][0]}.png').convert('RGB'); cx = int((raw[n][1] + .5) * r.width / 3); S.paste(r.crop((cx - 240, r.height - 1310 - 10 - 0, cx + 180, r.height - 1310 + 410)), (i * 420, 435))
S.save('shots/heads.jpg', quality=92)
# one puff of smoke, soft and lumpy; every puff on the screen is this one, turned and scaled
import numpy as np, cv2
r = np.random.default_rng(7); n = sum(cv2.resize(r.random((s, s)).astype(np.float32), (128, 128), interpolation=cv2.INTER_CUBIC) * a for s, a in ((5, .5), (9, .3), (17, .2))); yy, xx = np.mgrid[-1:1:128j, -1:1:128j]
a = np.clip(1 - np.hypot(xx, yy) - (.5 - n) * .55, 0, 1); a = a * a * (3 - 2 * a) * np.clip((1 - np.hypot(xx, yy)) * 5, 0, 1); tone = 92 + 70 * n + 26 * -yy
Image.fromarray(np.dstack([tone * 1.04, tone, tone * .95, a * 255]).clip(0, 255).astype(np.uint8), 'RGBA').save('img/web/smoke.webp', quality=70)
