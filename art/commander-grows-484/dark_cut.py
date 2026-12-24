"""The three repaired dark figures as layers: img/web/g2..g4 (blank patch), h2..h4 with the skull and k2..k4 with the anchor on the patch, for dark.html and the hangar."""
import json, cv2, numpy as np
from PIL import Image
src = open('../living-items-484/cut.py').read(); exec(src[src.index('def key'):src.index('for sheet, rows')])
big = Image.open('img/cut/dark-repaired.png'); big = big.resize((big.width * 2, big.height * 2), Image.LANCZOS); im = key(np.array(big))
p = np.clip(np.minimum(im[..., 0], im[..., 2]) - im[..., 1], 0, 1); im[..., 0] -= p; im[..., 2] -= p
n, lab, st, ce = cv2.connectedComponentsWithStats(cv2.dilate((im[..., 3] > .35).astype(np.uint8), np.ones((3, 3), np.uint8)))
bigs = sorted((i for i in range(1, n) if st[i][4] > 50000), key=lambda i: ce[i][0]); assert len(bigs) == 3
D = json.loads(open('dims.js').read().split('DIMS = ')[1].rstrip(';\n')); spots = [(246, 287.5, 19, 230), (674.5, 294, 22, 690), (1137, 297, 22, 1148)]
for num, i, (px, py, r, cap) in zip('234', bigs, spots):
    x, y, w, h, _ = st[i]; c = im[y:y + h, x:x + w].copy(); c[..., 3] *= cv2.dilate((lab[y:y + h, x:x + w] == i).astype(np.uint8), np.ones((3, 3), np.uint8)); g = Image.fromarray((c * 255).clip(0, 255).astype(np.uint8), 'RGBA')
    for pre, s in (('g', 0), ('h', 7), ('k', 1)):
        f = g.copy()
        if s:
            e = Image.open(f'../../assets/ui/journey/sticker-{s}.webp').convert('RGBA'); e = e.crop(e.getbbox()); k = 2 * r * 1.62 / max(e.size); e = e.resize((round(e.width * k), round(e.height * k)), Image.LANCZOS); a = np.asarray(e).astype(float); a[..., :3] *= .86; e = Image.fromarray(a.astype(np.uint8), 'RGBA')
            f.alpha_composite(e, (round(px * 2 - x - e.width / 2), round(py * 2 - y - e.height / 2)))
        f.save(f'img/web/{pre}{num}.webp', quality=88); k = 1310 / h; D[pre + num] = dict(w=round(w * k), h=1310, cx=round((cap * 2 - x) * k), up=0, kb=60)
    print(num, g.size)
top = open('dims.js').read().split('var DIMS')[0]; open('dims.js', 'w').write(top + 'var DIMS = ' + json.dumps(D) + ';\n')
