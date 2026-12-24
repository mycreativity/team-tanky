"""Cuts the sheets into figures and lays them beside today's for the owner: shots/ranks-own.jpg. Look 2 is img/cut/<rank>-2.png (sheet.py); looks 3 and 4 come from
img/raw/<rank>-own.png and are written as img/cut/<rank>-own-3.png and -4.png."""
import cv2, os, numpy as np
from PIL import Image, ImageDraw, ImageFont
os.chdir(os.path.dirname(os.path.abspath(__file__))); [os.makedirs(d, exist_ok=True) for d in ('img/cut', 'shots')]
src = open('../living-items-484/cut.py').read(); exec(src[src.index('def key'):src.index('for sheet, rows')])
R = dict(rookie='rookie-3', gunner='gunner', corporal='corporal', sergeant='sergeant', demolisher='demolisher'); CW, RH, L = 560, 640, 270
S = Image.new('RGB', (L + 5 * CW + 20, 150 + 4 * RH + 20), (20, 24, 27)); d = ImageDraw.Draw(S)
def font(n, s, w=800):
    f = ImageFont.truetype(f'../../assets/fonts/{n}-VF.woff2', s); f.set_variation_by_axes([w] if n != 'Chivo' else [400]); return f
B, C = font('BigShouldersDisplay', 52), font('Chivo', 25)
rows = [('TODAY', 'from the start'), ('HARDENED', '20 units wrecked'), ('RUTHLESS', '120 units wrecked'), ('HE RULES', '500 units wrecked')]
for j, (a, b) in enumerate(rows): d.text((24, 150 + j * RH + 230), a, font=B, fill=(245, 196, 0)); d.multiline_text((24, 150 + j * RH + 296), b, font=C, fill=(217, 213, 203), spacing=6)
for i, (r, f) in enumerate(R.items()):
    a = key(np.array(Image.open(f'img/raw/{r}-own.png').convert('RGB'))); p = np.clip(np.minimum(a[..., 0], a[..., 2]) - a[..., 1], 0, 1); a[..., 0] -= p; a[..., 2] -= p
    n, lab, st, ce = cv2.connectedComponentsWithStats(cv2.dilate((a[..., 3] > .35).astype(np.uint8), np.ones((3, 3), np.uint8))); big = sorted((k for k in range(1, n) if st[k][4] > 200000), key=lambda k: ce[k][0]); assert len(big) == 2, (r, len(big))
    t = Image.open(f'../brand-v2/img/ranks-final-{f}.png').convert('RGBA'); figs = [t.crop(t.getbbox()), Image.open(f'img/cut/{r}-2.png')]
    for k, m in enumerate(big, 3):
        x, y, w, h, _ = st[m]; c = a[y:y + h, x:x + w].copy(); c[..., 3] *= cv2.dilate((lab[y:y + h, x:x + w] == m).astype(np.uint8), np.ones((3, 3), np.uint8)); g = Image.fromarray((c * 255).clip(0, 255).astype(np.uint8), 'RGBA'); g.save(f'img/cut/{r}-own-{k}.png'); figs.append(g); print(r, k, g.size)
    X = L + i * CW; d.text((X + (CW - d.textlength(r.upper(), font=B)) / 2, 50), r.upper(), font=B, fill=(240, 236, 226))
    for j, g in enumerate(figs):
        cell = Image.new('RGB', (CW - 10, RH - 10), (112, 124, 132)); q = min(700 / g.height, (CW - 20) / g.width) if j < 2 else min(610 / g.height, (CW - 20) / g.width); g = g.resize((round(g.width * q), round(g.height * q)), Image.LANCZOS); cell.paste(g, ((CW - 10 - g.width) // 2, 20 if j < 2 else RH - 10 - g.height), g); S.paste(cell, (X, 150 + j * RH))
S.save('shots/ranks-own.jpg', quality=90); print(S.size)
