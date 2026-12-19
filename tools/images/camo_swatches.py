"""The swatches of the camos with a shape of their own (#313): art/brand-v2/img/camo-<n>.jpg, the same rules as
src/render/tank_view.js lookShaped on a 3 m square (y up, z = 0), in the tones of src/journey/data/looks.js.
Then `python3 tools/images/journey_assets.py camos` makes the webp. The camos without a shape are camo-woodland.png in their tones.

    python3 tools/images/camo_swatches.py
"""
import os, re
import numpy as np
from PIL import Image
def h3(x, y, z):
    p = np.stack([x, y, z], -1) * 0.1031; p = p - np.floor(p)
    d = (p * (p[..., [2, 1, 0]] + 31.32)).sum(-1, keepdims=True); p = p + d
    v = (p[..., 0] + p[..., 1]) * p[..., 2]; return v - np.floor(v)
def noise(x, y, z):
    ix, iy, iz = np.floor(x), np.floor(y), np.floor(z); fx, fy, fz = x - ix, y - iy, z - iz
    fx, fy, fz = [f * f * (3 - 2 * f) for f in (fx, fy, fz)]
    L = lambda a, b, t: a + (b - a) * t
    c = lambda dx, dy, dz: h3(ix + dx, iy + dy, iz + dz)
    return L(L(L(c(0,0,0), c(1,0,0), fx), L(c(0,1,0), c(1,1,0), fx), fy), L(L(c(0,0,1), c(1,0,1), fx), L(c(0,1,1), c(1,1,1), fx), fy), fz)
N, M = 192, 3.0
y, x = np.mgrid[0:N, 0:N] * (M / N); y = M - y; z = np.zeros_like(x)
def shape(name):
    if name == 'digital':
        s = 1.6
        qx, qy, qz = [(np.floor(a / 0.15) + 0.5) * 0.15 * s for a in (x, y, z)]
        n = noise(qx, qy, qz) * 0.62 + noise(qx * 2.13 + 17, qy * 2.13 + 17, qz * 2.13 + 17) * 0.38; cut = (0.483, 0.618)
    elif name == 'splinter':
        a = np.floor((x * 0.82 + y * 0.31 + z * 0.48) * 1.1); b = np.floor((-x * 0.46 + y * 0.62 + z * 0.86) * 1.3); c = np.floor((x * 0.21 - y * 0.88 + z * 0.42) * 0.9)
        n = h3(a + 7, b + 7, c + 7); cut = (0.4, 0.72)
    elif name == 'tiger':
        t = (x * 0.9 + y * 0.5 + z * 0.25 + noise(x * 0.9, y * 0.9, z * 0.9) * 1.6) * 0.8; n = t - np.floor(t); cut = (0.55, 0.78)
    else:  # dazzle
        cx = np.floor((x * 0.82 + y * 0.31 + z * 0.48) * 0.55); cy = np.floor((-x * 0.46 + y * 0.62 + z * 0.86) * 0.65); cz = np.floor((x * 0.21 - y * 0.88 + z * 0.42) * 0.45)
        h = h3(cx + 3, cy + 3, cz + 3); a = h * 6.2832
        s = (x * np.cos(a) + y * np.sin(a) * 0.7 + z * np.sin(a) * 0.7) * 1.4 + h * 5; s = s - np.floor(s)
        n = np.where(h3(cx + 11, cy + 11, cz + 11) < 0.25, 0.6, (s >= 0.5).astype(float)); cut = (0.55, 0.7)
    return (n >= cut[0]).astype(int) + (n >= cut[1]).astype(int)
hexrgb = lambda h: [int(h[i:i + 2], 16) for i in (1, 3, 5)]
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
looks = open(os.path.join(ROOT, 'src', 'journey', 'data', 'looks.js')).read()
for m in re.finditer(r"'camo-(\d+)\.webp', \{[^}]*\}, \[([^\]]*)\], '(\w+)'", looks):
    num, tones, name = int(m[1]), re.findall(r"'(#[0-9a-f]{6})'", m[2]), m[3]
    k = shape(name); pal = np.array([hexrgb(t) for t in tones], np.uint8)
    Image.fromarray(pal[k]).save(os.path.join(ROOT, 'art', 'brand-v2', 'img', f'camo-{num}.jpg'), quality=92)
    print(f'camo-{num}', name, [round(float((k == i).mean()), 2) for i in range(3)])
