"""The four approved looks of the Commander (Destruction) as layers: img/final/look1..4.png with a blank patch, all 1310 px high, and img/final/looks.json:
size, middle of the cap (cx) and place and radius of the patch for the player's insignia, in px of each picture. Preview with an insignia: shots/final.png."""
import json, os, cv2, numpy as np
from PIL import Image, ImageDraw, ImageFilter
os.chdir(os.path.dirname(os.path.abspath(__file__))); os.makedirs('img/final', exist_ok=True)
src = open('../living-items-484/cut.py').read(); exec(src[src.index('def key'):src.index('for sheet, rows')])
S = Image.open('img/raw/commander-final.png').convert('RGB'); k = 1376 / 2576; K = 2752 / 2576
# the last man was drawn without his patch: the middle man's, who stands on the same lines
A = np.asarray(S); t = A[round(480 * K):round(680 * K), round(1290 * K):round(1420 * K)]; ox, oy = round(2130 * K), round(450 * K)
_, v, _, (x, y) = cv2.minMaxLoc(cv2.matchTemplate(A[oy:oy + 300, ox:ox + 280], t, cv2.TM_CCOEFF_NORMED)); dx, dy = ox + x - round(1290 * K), oy + y - round(480 * K); print('shift', dx, dy, round(float(v), 3))
px, py, r = round(1260 * K), round(551 * K), round(46 * K); m = Image.new('L', S.size); ImageDraw.Draw(m).ellipse((px + dx - r, py + dy - r, px + dx + r, py + dy + r), fill=255); sh = Image.new('RGB', S.size); sh.paste(S, (dx, dy)); S = Image.composite(sh, S, m.filter(ImageFilter.GaussianBlur(1.5)))
def cut(im, want):
    a = key(np.array(im)); p = np.clip(np.minimum(a[..., 0], a[..., 2]) - a[..., 1], 0, 1); a[..., 0] -= p; a[..., 2] -= p
    n, lab, st, ce = cv2.connectedComponentsWithStats(cv2.dilate((a[..., 3] > .35).astype(np.uint8), np.ones((3, 3), np.uint8))); L = sorted((i for i in range(1, n) if st[i][4] > 100000), key=lambda i: ce[i][0]); assert len(L) == want, len(L); out = []
    for i in L:
        x, y, w, h, _ = st[i]; c = a[y:y + h, x:x + w].copy(); c[..., 3] *= cv2.dilate((lab[y:y + h, x:x + w] == i).astype(np.uint8), np.ones((3, 3), np.uint8)); out.append((Image.fromarray((c * 255).clip(0, 255).astype(np.uint8), 'RGBA'), x, y))
    return out
f1 = 1536 / 1438; one = cut(Image.open('img/raw/commander-first.png').convert('RGB'), 1); three = cut(S, 3)
places = [(782 * f1, 995 * f1, 80 * f1, 712 * f1), (460 * K, 537 * K, 34 * K, 428 * K), (px, py, r * .93, 1286 * K), (px + dx, py + dy, r * .93, 2140 * K)]
J, W = {}, Image.new('RGB', (3000, 1330), (120, 132, 140)); at = 20
for i, ((g, x, y), (cx, cy, rr, cap)) in enumerate(zip(one + three, places), 1):
    q = 1310 / g.height; g = g.resize((round(g.width * q), 1310), Image.LANCZOS); g.save(f'img/final/look{i}.png'); J[f'look{i}'] = d = dict(w=g.width, h=1310, cx=round((cap - x) * q), patch=[round((cx - x) * q), round((cy - y) * q), round(rr * q)])
    e = Image.open('../../assets/ui/journey/sticker-7.webp').convert('RGBA'); e = e.crop(e.getbbox()); s = d['patch'][2] * 1.62 / max(e.size); e = e.resize((round(e.width * s), round(e.height * s)), Image.LANCZOS); g.alpha_composite(e, (d['patch'][0] - e.width // 2, d['patch'][1] - e.height // 2)); W.paste(g, (at, 20), g); at += g.width + 40
json.dump(J, open('img/final/looks.json', 'w'), indent=1); W.crop((0, 0, at, 1330)).save('shots/final.png'); print(J)
