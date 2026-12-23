"""The swatches of the camos with a shape of their own (#313): art/brand-v2/img/camo-<n>.jpg, the same rules as
src/render/tank_view.js lookShaped (the shapes of looks.js CAMO_SHAPES; flames and fade, which run along a whole unit, are squeezed into the square) on a 3 m square (y up, z = 0), in the tones of src/journey/data/looks.js.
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
    along = (x - (x.min() + x.max()) / 2) * 3 / (x.max() - x.min())  # -1.5 to 1.5 over the picture, for the shapes that run along a whole unit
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
    elif name == 'cracked':
        qx, qy = x * 1.7, y * 1.7; cx, cy = np.floor(qx), np.floor(qy); d1 = np.full_like(x, 9.0); d2 = d1.copy(); ix, iy = cx.copy(), cy.copy()
        for i in range(9):
            ox, oy = i % 3 - 1.0, i // 3 - 1.0; h = h3(cx + ox, cy + oy, z + 4); g = h * 57.31
            d = np.hypot(ox + 0.15 + 0.7 * h - (qx - cx), oy + 0.15 + 0.7 * (g - np.floor(g)) - (qy - cy)); near = d < d1
            d2 = np.where(near, d1, np.minimum(d2, d)); d1 = np.where(near, d, d1); ix, iy = np.where(near, cx + ox, ix), np.where(near, cy + oy, iy)
        n = np.where(d2 - d1 < 0.1, 0.9, np.where(h3(ix, iy, z + 8) < 0.55, 0.2, 0.6)); cut = (0.5, 0.8)
    elif name == 'contour':
        h = noise(x * 0.8, y * 0.8, z) * 0.7 + noise(x * 1.7 + 17, y * 1.7 + 17, z + 17) * 0.3; l = h * 9 - np.floor(h * 9)
        n = np.where(np.abs(l - 0.5) < 0.13, 0.9, np.where(h < 0.5, 0.2, 0.6)); cut = (0.5, 0.8)
    elif name == 'rain':
        cx = np.floor(x / 0.13); n = np.where(h3(cx + 5, np.floor(y / 0.55 + h3(cx, z + 3, z) * 3) + 5, z + 5) < 0.24, 0.9, noise(x * 0.9, y * 0.9, z)); cut = (0.52, 0.8)
    elif name == 'flames':
        u = y * 1.35 + noise(x * 0.7, y * 0.7, z) * 0.8; n = 0.5 + along * 0.32 + (np.abs(u - np.floor(u) - 0.5) - 0.25) * 1.7; cut = (0.5, 1.05)
    elif name == 'plates':
        qy = y / 0.75; row = np.floor(qy); qx = x / 1.15 + h3(row, z + 2, z + 5); fx, fy = np.abs(qx - np.floor(qx) - 0.5), np.abs(qy - row - 0.5)
        n = np.where(np.maximum(fx + 0.022, fy) > 0.462, 0.9, np.where(h3(np.floor(qx), row, z + 6) < 0.55, 0.2, 0.6)); cut = (0.5, 0.8)
    elif name == 'scales':
        qx, qy = x / 0.46, y / 0.27; row = np.floor(qy); k = np.zeros_like(x); ix, iy = k.copy(), k.copy()
        for i in range(2):
            r = row + 1 - i; a = qx + 0.5 * np.mod(r, 2); d = np.hypot(a - np.floor(a) - 0.5, (qy - r - 0.55) * 0.5); hit = (k < 0.5) & (d < 0.54)
            ix, iy = np.where(hit, np.floor(a), ix), np.where(hit, r, iy); k = np.where(hit, np.where(d > 0.43, 2.0, 1.0), k)
        n = np.where((k > 1.5) | (k < 0.5), 0.9, np.where(h3(ix, iy, z + 3) < 0.6, 0.2, 0.6)); cut = (0.5, 0.8)
    elif name == 'chevron':
        t = y * 0.45; t = (x + np.abs(t - np.floor(t) - 0.5) * 1.9) * 0.62; n = t - np.floor(t); cut = (0.5, 0.8)
    elif name == 'veins':
        a = noise(x * 0.85, y * 0.85, z); b = noise(x * 1.9 + a * 2 + 17, y * 1.9 + a * 2 + 17, z + a * 2 + 17)
        n = np.where(np.minimum(np.abs(a - 0.5), np.abs(b - 0.5) * 0.7) < 0.022, 0.9, a * 0.6 + b * 0.4); cut = (0.55, 0.8)
    elif name == 'scorched':
        x, z = x + 3, z + 1.11  # another piece of the same paint: at 0 it is burnt nearly all over
        n = noise(x * 1.25 + 4, y * 1.25 + 4, z + 4) + (noise(x * 6, y * 6, z) - 0.5) * 0.42 + (1.1 - y) * 0.06; cut = (0.54, 0.74)
    elif name == 'diamond':
        d = np.abs(x / 0.95 - np.floor(x / 0.95) - 0.5) + np.abs(y / 1.25 - np.floor(y / 1.25) - 0.5); n = np.where(d < 0.17, 0.9, np.where(d < 0.42, 0.6, 0.2)); cut = (0.5, 0.8)
    elif name == 'stars':
        cx, cy = np.floor(x / 0.5), np.floor(y / 0.5); fx = x / 0.5 - cx - 0.5 - (h3(cx, cy, z + 1) - 0.5) * 0.5; fy = y / 0.5 - cy - 0.5 - (h3(cx, cy, z + 2) - 0.5) * 0.5
        n = np.where(np.sqrt(np.abs(fx)) + np.sqrt(np.abs(fy)) < 0.3 + 0.32 * h3(cx, cy, z + 5), 0.9, noise(x * 0.8, y * 0.8, z) * 0.75); cut = (0.42, 0.8)
    elif name == 'fade':
        bx, by = np.floor(x / 0.21), np.floor(y / 0.21)
        n = 0.56 - along * 0.14 + (h3(bx + 7, by + 7, z + 7) - 0.5) * 0.62 + (noise(bx * 0.4, by * 0.4, z) - 0.5) * 0.5; cut = (0.44, 0.78)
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
