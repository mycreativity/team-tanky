"""Cuts commander-evil.png into three figures (img/cut/e2..e4.png, and .webp in img/web/) for the owner's sheet (evil.html)."""
import json, cv2, numpy as np
from PIL import Image
src = open('../living-items-484/cut.py').read(); exec(src[src.index('def key'):src.index('for sheet, rows')])
im = key(np.array(Image.open('img/raw/commander-evil.png').convert('RGB'))); H, W = im.shape[:2]
p = np.clip(np.minimum(im[..., 0], im[..., 2]) - im[..., 1], 0, 1); im[..., 0] -= p; im[..., 2] -= p  # nothing on him is pink: what is left of the magenta goes
n, lab, st, ce = cv2.connectedComponentsWithStats(cv2.dilate((im[..., 3] > .35).astype(np.uint8), np.ones((3, 3), np.uint8)))
big = sorted((i for i in range(1, n) if st[i][4] > 50000), key=lambda i: ce[i][0]); assert len(big) == 3, len(big)
for name, i in zip(('e2', 'e3', 'e4'), big):
    x, y, w, h, _ = st[i]; c = im[y:y + h, x:x + w].copy(); c[..., 3] *= cv2.dilate((lab[y:y + h, x:x + w] == i).astype(np.uint8), np.ones((3, 3), np.uint8))
    p = Image.fromarray((c * 255).clip(0, 255).astype(np.uint8), 'RGBA'); p.save(f'img/cut/{name}.png'); p.save(f'img/web/{name}.webp', quality=85); print(name, p.size)

D = json.loads(open('dims.js').read().split('DIMS = ')[1].rstrip(';\n')); k = 1310 / 1395  # as high as today's figure
for name, cx in (('e2', 271), ('e3', 386), ('e4', 473)):
    w, h = Image.open(f'img/cut/{name}.png').size; D[name] = dict(w=round(w * k), h=round(h * k), cx=round(cx * k), up=0, kb=60)
top = open('dims.js').read().split('var DIMS')[0]; open('dims.js', 'w').write(top + 'var DIMS = ' + json.dumps(D) + ';\n')
