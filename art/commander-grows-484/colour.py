"""Cuts commander-colour.png into three figures (img/cut/f2..f4.png, and .webp in img/web/) for the owner's sheet (colour.html)."""
import json, cv2, numpy as np
from PIL import Image
src = open('../living-items-484/cut.py').read(); exec(src[src.index('def key'):src.index('for sheet, rows')])
im = key(np.array(Image.open('img/raw/commander-colour.png').convert('RGB'))); H, W = im.shape[:2]
p = np.clip(np.minimum(im[..., 0], im[..., 2]) - im[..., 1], 0, 1); im[..., 0] -= p; im[..., 2] -= p  # nothing on him is pink: what is left of the magenta goes
edge = (im[..., 3] > .5) & (cv2.erode((im[..., 3] > .5).astype(np.uint8), np.ones((19, 19), np.uint8)) == 0)  # the rest of the orange rim
rim = edge & (im[..., 0] > .35) & (im[..., 1] < im[..., 0] * .7) & (im[..., 2] < im[..., 0] * .48); im[rim, :3] = im[rim, :3].mean(-1, keepdims=True) * np.array([.42, .42, .3])
n, lab, st, ce = cv2.connectedComponentsWithStats(cv2.dilate((im[..., 3] > .35).astype(np.uint8), np.ones((3, 3), np.uint8)))
big = sorted((i for i in range(1, n) if st[i][4] > 50000), key=lambda i: ce[i][0]); assert len(big) == 3, len(big)
for name, i in zip(('f2', 'f3', 'f4'), big):
    x, y, w, h, _ = st[i]; c = im[y:y + h, x:x + w].copy(); c[..., 3] *= cv2.dilate((lab[y:y + h, x:x + w] == i).astype(np.uint8), np.ones((3, 3), np.uint8))
    p = Image.fromarray((c * 255).clip(0, 255).astype(np.uint8), 'RGBA'); p.save(f'img/cut/{name}.png'); p.save(f'img/web/{name}.webp', quality=85); print(name, p.size)

D = json.loads(open('dims.js').read().split('DIMS = ')[1].rstrip(';\n')); k = 1310 / 1395  # as high as today's figure
for name, cx in (('f2', 271), ('f3', 386), ('f4', 400)):
    w, h = Image.open(f'img/cut/{name}.png').size; D[name] = dict(w=round(w * k), h=round(h * k), cx=round(cx * k), up=0, kb=60)
top = open('dims.js').read().split('var DIMS')[0]; open('dims.js', 'w').write(top + 'var DIMS = ' + json.dumps(D) + ';\n')
