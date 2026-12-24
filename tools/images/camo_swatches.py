"""The swatches of the camos with a shape of their own (#313): art/brand-v2/img/camo-<n>.jpg, the same rules as
src/render/tank_view.js lookShaped (the ten shapes of looks.js CAMO_SHAPES) on a 3 m square (y up, z = 0), in the tones of src/journey/data/looks.js.
Then `python3 tools/images/journey_assets.py camos` makes the webp. The camos without a shape are camo-woodland.png in their tones.

    python3 tools/images/camo_swatches.py

camo_wide.py (#456) draws the same shapes larger, for the versus screen.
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
def shape(name, x, y, z):
    """The tone (0, 1, 2) of the camo shape `name` at the points x, y, z (metres)."""
    if name == 'digital':
        s = 1.6
        qx, qy, qz = [(np.floor(a / 0.15) + 0.5) * 0.15 * s for a in (x, y, z)]
        n = noise(qx, qy, qz) * 0.62 + noise(qx * 2.13 + 17, qy * 2.13 + 17, qz * 2.13 + 17) * 0.38; cut = (0.483, 0.618)
    elif name == 'splinter':
        a = np.floor((x * 0.82 + y * 0.31 + z * 0.48) * 1.1); b = np.floor((-x * 0.46 + y * 0.62 + z * 0.86) * 1.3); c = np.floor((x * 0.21 - y * 0.88 + z * 0.42) * 0.9)
        n = h3(a + 7, b + 7, c + 7); cut = (0.4, 0.72)
    elif name == 'tiger':
        t = (x * 0.9 + y * 0.5 + z * 0.25 + noise(x * 0.9, y * 0.9, z * 0.9) * 1.6) * 0.8; n = t - np.floor(t); cut = (0.55, 0.78)
    elif name == 'fleck':
        c = np.floor(np.stack([x, y, z], -1) / 0.24 + 0.5); cx, cy, cz = c[..., 0], c[..., 1], c[..., 2]
        f = [a / 0.24 + 0.5 - np.floor(a / 0.24 + 0.5) - 0.5 - (h3(cx + d, cy + d, cz + d) - 0.5) * 0.5 for a, d in ((x, 1), (y, 2), (z, 3))]
        dot = (np.sqrt(f[0] ** 2 + f[1] ** 2 + f[2] ** 2) < 0.3) & (h3(cx + 5, cy + 5, cz + 5) < 0.6)
        n = np.where(dot, 0.9, noise(x * 1.3, y * 1.3, z * 1.3) * 0.62 + noise(x * 2.8 + 17, y * 2.8 + 17, z * 2.8 + 17) * 0.38); cut = (0.5, 0.8)
    elif name == 'brushstroke':
        qx, qy, qz = x * 0.45, y * 3.2, z * 2.4
        n = noise(qx, qy, qz) * 0.62 + noise(qx * 2.13 + 17, qy * 2.13 + 17, qz * 2.13 + 17) * 0.38; cut = (0.47, 0.62)
    elif name == 'hex':
        qx, qy = (x + z * 0.5) / 0.22, (y + z * 0.3) / 0.22; rx, ry = 1.0, 1.7320508
        ax, ay = np.mod(qx, rx) - rx / 2, np.mod(qy, ry) - ry / 2
        bx, by = np.mod(qx - rx / 2, rx) - rx / 2, np.mod(qy - ry / 2, ry) - ry / 2
        near = ax * ax + ay * ay < bx * bx + by * by
        ix, iy = np.where(near, qx - ax, qx - bx), np.where(near, qy - ay, qy - by)
        n = h3(np.floor(ix * 2 + 0.5), np.floor(iy * 2 + 0.5), np.ones_like(x)); cut = (0.45, 0.75)
    elif name == 'urban':
        row = np.floor(y * 3.2)
        n = h3(np.floor(x * 1.6 + h3(row, row * 0 + 2, row * 0 + 5) * 3), row, np.floor(z * 1.6 + h3(row, row * 0 + 7, row * 0 + 1) * 3)); cut = (0.45, 0.75)
    elif name == 'ripple':
        t = y * 2.4 + np.sin(x * 2.6 + z * 1.9) * 0.28 + noise(x * 1.4, y * 1.4, z * 1.4) * 0.5; n = t - np.floor(t); cut = (0.5, 0.75)
    elif name == 'leopard':
        c = np.floor(np.stack([x, y, z], -1) / 0.5 + 0.5); cx, cy, cz = c[..., 0], c[..., 1], c[..., 2]
        f = [a / 0.5 + 0.5 - np.floor(a / 0.5 + 0.5) - 0.5 - (h3(cx + d, cy + d, cz + d) - 0.5) * 0.4 for a, d in ((x, 1), (y, 2), (z, 3))]
        d = np.sqrt(f[0] ** 2 + f[1] ** 2 + f[2] ** 2) * (0.8 + noise(x * 6, y * 6, z * 6) * 0.4)
        n = np.where(h3(cx + 9, cy + 9, cz + 9) < 0.2, 0.2, np.where(d < 0.2, 0.6, np.where(d < 0.32, 0.9, 0.2))); cut = (0.5, 0.8)
    else:  # dazzle
        cx = np.floor((x * 0.82 + y * 0.31 + z * 0.48) * 0.55); cy = np.floor((-x * 0.46 + y * 0.62 + z * 0.86) * 0.65); cz = np.floor((x * 0.21 - y * 0.88 + z * 0.42) * 0.45)
        h = h3(cx + 3, cy + 3, cz + 3); a = h * 6.2832
        s = (x * np.cos(a) + y * np.sin(a) * 0.7 + z * np.sin(a) * 0.7) * 1.4 + h * 5; s = s - np.floor(s)
        n = np.where(h3(cx + 11, cy + 11, cz + 11) < 0.25, 0.6, (s >= 0.5).astype(float)); cut = (0.55, 0.7)
    return (n >= cut[0]).astype(int) + (n >= cut[1]).astype(int)
hexrgb = lambda h: [int(h[i:i + 2], 16) for i in (1, 3, 5)]
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
looks = open(os.path.join(ROOT, 'src', 'journey', 'data', 'looks.js')).read()
CAMOS = [(int(m[2]), m[1], re.findall(r'#[0-9a-f]{6}', m[3]), m[4]) for m in  # number, id, tones, shape (None: the mask's bands)
         re.finditer(r"look\('(\w+)', '[^']*', 'camo-(\d+)\.webp', \{[^}]*\}, \[([^\]]*)\](?:, '(\w+)')?", looks)]
def paint(tones, zone): return np.array([hexrgb(t) for t in tones], np.uint8)[zone]
if __name__ == '__main__':
    N, M = 192, 3.0
    y, x = np.mgrid[0:N, 0:N] * (M / N); y = M - y; z = np.zeros_like(x)
    for num, _, tones, name in CAMOS:
        if not name: continue
        k = shape(name, x, y, z)
        Image.fromarray(paint(tones, k)).save(os.path.join(ROOT, 'art', 'brand-v2', 'img', f'camo-{num}.jpg'), quality=92)
        print(f'camo-{num}', name, [round(float((k == i).mean()), 2) for i in range(3)])
