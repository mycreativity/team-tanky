"""The looks of the first six ranks as judged by the owner: cuts them to img/final/<rank>-2..4.png, moves the Gunner's patch free of his belt, and lays them out
(shots/ranks-final.jpg) and in the hangar at the size of a phone, 844 x 390 at 2x (shots/ranks-hangar.jpg). Run from anywhere."""
import cv2, os, numpy as np
from PIL import Image, ImageDraw, ImageFont
os.chdir(os.path.dirname(os.path.abspath(__file__))); os.makedirs('img/final', exist_ok=True)
src = open('../living-items-484/cut.py').read(); exec(src[src.index('def key'):src.index('for sheet, rows')])
R = dict(rookie='rookie-3', gunner='gunner', corporal='corporal', sergeant='sergeant', demolisher='demolisher', marine='marine')
# sheet, which figure from the left
SRC = {('rookie', 2): ('hardened-c', 0), ('rookie', 3): ('rookie-own', 0), ('rookie', 4): ('rookie-fix', 1), ('gunner', 2): ('hardened-b', 0), ('gunner', 3): ('gunner-own', 0), ('gunner', 4): ('gunner-fix', 1),
       ('corporal', 2): ('hardened-c', 1), ('corporal', 3): ('corporal-own', 0), ('corporal', 4): ('corporal-own', 1), ('sergeant', 2): ('hardened-b', 1), ('sergeant', 3): ('sergeant-own', 0), ('sergeant', 4): ('sergeant-own', 1),
       ('demolisher', 2): ('hardened-a', 2), ('demolisher', 3): ('demolisher-own', 0), ('demolisher', 4): ('demolisher-own', 1),
       ('marine', 2): ('marine-own', 0), ('marine', 3): ('marine-own', 1), ('marine', 4): ('marine-own', 2)}
raw = lambda n: np.array(Image.open(f'img/raw/{n}.png').convert('RGB'))
def disc():
    a = raw('hardened-b'); cx, cy, r = 807, 665, 66; c = a[cy - r:cy + r + 1, cx - r:cx + r + 1].astype(np.float32); c[:, r + 1:] = c[:, :r][:, ::-1]; return c
def move_patch(a, c0, c1):
    D, r = disc(), 66; y, x = np.mgrid[:a.shape[0], :a.shape[1]]; i = a.astype(int)
    m = ((x - c0[0]) ** 2 + (y - c0[1]) ** 2 < 69 ** 2) & (x < 860) & ~(i[..., 0] - i[..., 2] > 55); a = cv2.inpaint(a, m.astype(np.uint8), 9, cv2.INPAINT_TELEA)
    yy, xx = np.mgrid[-r:r + 1, -r:r + 1]; w = np.clip(62.5 - np.hypot(xx, yy), 0, 1)[..., None]; s = np.s_[c1[1] - r:c1[1] + r + 1, c1[0] - r:c1[0] + r + 1]; a[s] = (a[s] * (1 - w) + D * w).astype(np.uint8); return a
def marine(a):  # the rifle lies over his patch: a whole one, a little to the left; the rifle stays as it is
    cx, cy, r, dx = 2300, 604, 76, -40; c = a[cy - r:cy + r + 1, cx - r:cx + r + 1].astype(np.float32); c[:, r + 1:] = c[:, :r][:, ::-1]; y, x = np.mgrid[:a.shape[0], :a.shape[1]]
    m = ((x - cx) ** 2 + (y - cy) ** 2 < 78 ** 2) & ((x - cx) * .844 + (y - cy) * .537 < 43); f = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 2)[..., None] * m[..., None]; b = (a * (1 - f) + np.array([66, 44, 36], np.float32) * f).astype(np.uint8); yy, xx = np.mgrid[-r:r + 1, -r:r + 1]
    d = np.hypot(xx, yy); s = np.s_[cy - r:cy + r + 1, cx + dx - r:cx + dx + r + 1]; w = np.clip(74.5 - d, 0, 1)[..., None]; b[s] = (b[s] * (1 - w) + c * w).astype(np.uint8); return b
MOVE = {'hardened-b': ((807, 665), (770, 668)), 'gunner-own': ((808, 667), (788, 722))}; sheets = {}
for n in {s for s, _ in SRC.values()}:
    a = raw(n); a = key(move_patch(a, *MOVE[n]) if n in MOVE else marine(a) if n == 'marine-own' else a); p = np.clip(np.minimum(a[..., 0], a[..., 2]) - a[..., 1], 0, 1); a[..., 0] -= p; a[..., 2] -= p
    k, lab, st, ce = cv2.connectedComponentsWithStats(cv2.dilate((a[..., 3] > .35).astype(np.uint8), np.ones((3, 3), np.uint8))); sheets[n] = a, lab, st, sorted((j for j in range(1, k) if st[j][4] > 200000), key=lambda j: ce[j][0])
F = {}
for (r, j), (n, i) in SRC.items():
    a, lab, st, big = sheets[n]; m = big[i]; x, y, w, h, _ = st[m]; c = a[y:y + h, x:x + w].copy(); c[..., 3] *= cv2.dilate((lab[y:y + h, x:x + w] == m).astype(np.uint8), np.ones((3, 3), np.uint8))
    F[r, j] = Image.fromarray((c * 255).clip(0, 255).astype(np.uint8), 'RGBA'); F[r, j].save(f'img/final/{r}-{j}.png')
for r, f in R.items(): t = Image.open(f'../brand-v2/img/ranks-final-{f}.png').convert('RGBA'); F[r, 1] = t.crop(t.getbbox())
def font(n, s, w=800):
    f = ImageFont.truetype(f'../../assets/fonts/{n}-VF.woff2', s); f.set_variation_by_axes([w] if n != 'Chivo' else [400]); return f
B, C = font('BigShouldersDisplay', 52), font('Chivo', 25); CW, RH, L = 560, 640, 270
S = Image.new('RGB', (L + len(R) * CW + 20, 150 + 4 * RH + 20), (20, 24, 27)); d = ImageDraw.Draw(S)
for j, (a, b) in enumerate([('TODAY', 'from the start'), ('HARDENED', '20 units wrecked'), ('RUTHLESS', '120 units wrecked'), ('HE RULES', '500 units wrecked')]): d.text((24, 150 + j * RH + 230), a, font=B, fill=(245, 196, 0)); d.text((24, 150 + j * RH + 296), b, font=C, fill=(217, 213, 203))
for i, r in enumerate(R):
    X = L + i * CW; d.text((X + (CW - d.textlength(r.upper(), font=B)) / 2, 50), r.upper(), font=B, fill=(240, 236, 226))
    for j in range(1, 5):
        g = F[r, j]; cell = Image.new('RGB', (CW - 10, RH - 10), (112, 124, 132)); q = min((700 if j == 1 else 610) / g.height, (CW - 20) / g.width); g = g.resize((round(g.width * q), round(g.height * q)), Image.LANCZOS)
        cell.paste(g, ((CW - 10 - g.width) // 2, 20 if j == 1 else RH - 10 - g.height), g); S.paste(cell, (X, 150 + (j - 1) * RH))
S.save('shots/ranks-final.jpg', quality=90)
# the hangar, looks 2 to 4 of the widest: as high as today's figure, unless the free 270 px (540 at 2x) beside the tank stops it; at most 40 over the tank's tail
H = Image.open('../../../t484/art/commander-grows-484/img/web/hangar-empty.jpg').convert('RGB'); T = Image.new('RGB', (3 * 1010, len(R) * 790), (20, 24, 27))
for i, r in enumerate(R):
    for j in (2, 3, 4):
        g = F[r, j]; q = min(740 / g.height, 580 / g.width); g = g.resize((round(g.width * q), round(g.height * q)), Image.LANCZOS); h = H.copy(); h.paste(g, (max(4, 285 - g.width // 2), 780 - g.height), g); T.paste(h.crop((0, 0, 1000, 780)), ((j - 2) * 1010, i * 790)); print(r, j, 'height', g.height // 2, 'width', g.width // 2)
T.save('shots/ranks-hangar.jpg', quality=88)
