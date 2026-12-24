"""Cuts the five sheets into figures (img/cut/<rank>-<look>.png, looks 2 to 4) and lays them beside today's figures for the owner: shots/ranks.jpg."""
import cv2, os, numpy as np
from PIL import Image, ImageDraw, ImageFont
os.chdir(os.path.dirname(os.path.abspath(__file__))); [os.makedirs(d, exist_ok=True) for d in ('img/cut', 'shots')]
src = open('../living-items-484/cut.py').read(); exec(src[src.index('def key'):src.index('for sheet, rows')])
R = dict(rookie='rookie-3', gunner='gunner', corporal='corporal', sergeant='sergeant', demolisher='demolisher'); CW, RH, L = 440, 620, 250
S = Image.new('RGB', (L + 5 * CW + 20, 150 + 4 * RH + 20), (20, 24, 27)); d = ImageDraw.Draw(S)
def font(n, s, w=800):
    f = ImageFont.truetype(f'../../assets/fonts/{n}-VF.woff2', s); f.set_variation_by_axes([w] if n != 'Chivo' else [400]); return f
B, C = font('BigShouldersDisplay', 52), font('Chivo', 25)
rows = [('TODAY', 'from the start'), ('HARDENED', '20 units wrecked'), ('RUTHLESS', '120 units wrecked'), ('HE RULES', '500 units wrecked:\nnobody gets there\nin these ranks')]
for j, (a, b) in enumerate(rows): d.text((24, 150 + j * RH + 230), a, font=B, fill=(245, 196, 0)); d.multiline_text((24, 150 + j * RH + 296), b, font=C, fill=(217, 213, 203), spacing=6)
for i, (r, f) in enumerate(R.items()):
    a = key(np.array(Image.open(f'img/raw/{r}.png').convert('RGB'))); p = np.clip(np.minimum(a[..., 0], a[..., 2]) - a[..., 1], 0, 1); a[..., 0] -= p; a[..., 2] -= p
    n, lab, st, ce = cv2.connectedComponentsWithStats(cv2.dilate((a[..., 3] > .35).astype(np.uint8), np.ones((3, 3), np.uint8))); big = sorted((k for k in range(1, n) if st[k][4] > 100000), key=lambda k: ce[k][0]); assert len(big) == 3, (r, len(big))
    t = Image.open(f'../brand-v2/img/ranks-final-{f}.png').convert('RGBA'); figs = [t.crop(t.getbbox())]
    for k, m in enumerate(big, 2):
        x, y, w, h, _ = st[m]; c = a[y:y + h, x:x + w].copy(); c[..., 3] *= cv2.dilate((lab[y:y + h, x:x + w] == m).astype(np.uint8), np.ones((3, 3), np.uint8)); g = Image.fromarray((c * 255).clip(0, 255).astype(np.uint8), 'RGBA'); g.save(f'img/cut/{r}-{k}.png'); figs.append(g)
    X = L + i * CW; d.text((X + (CW - d.textlength(r.upper(), font=B)) / 2, 50), r.upper(), font=B, fill=(240, 236, 226))
    for j, g in enumerate(figs):
        cell = Image.new('RGB', (CW - 10, RH - 10), (112, 124, 132)); q = 720 / g.height; g = g.resize((round(g.width * q), 720), Image.LANCZOS); cell.paste(g, ((CW - 10 - g.width) // 2, 24), g); S.paste(Image.blend(cell, Image.new('RGB', cell.size, (20, 24, 27)), .6) if j == 3 else cell, (X, 150 + j * RH))
S.save('shots/ranks.jpg', quality=90); print(S.size)
