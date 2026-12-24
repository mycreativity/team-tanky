"""From the two edited sheets to layers (issue #484, second direction). Per outfit in img/web/:
    <n>.webp         the figure with the fire taken OUT of it: every glowing edge is charcoal; today's own head is laid back over it, so the face is the original
    <n>-glow.webp    only those edges, soft, for a layer whose opacity breathes
  flames.webp        12 frames of a drawn flame, 6 x 2 cells
Prints how far each edited head had moved and differed from the original BEFORE it was replaced. Needs Pillow, numpy, OpenCV."""
import cv2, os, sys, json, numpy as np
from PIL import Image, ImageDraw, ImageFilter
os.chdir(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, '../living-items-484'); os.makedirs('img/web', exist_ok=True); os.makedirs('img/cut', exist_ok=True)
HERE = os.getcwd(); src = open('../living-items-484/cut.py').read(); exec(src[src.index('def key'):src.index('for sheet, rows')])
W, H, FH = 2752, 1536, 1310
ref = Image.open('../brand-v2/img/ranks-final-commander.png').convert('RGBA'); k = FH / ref.height
head = ref.convert('RGBa').resize((round(ref.width * k), FH), Image.LANCZOS).convert('RGBA'); fw = head.width
P = [(735,180),(745,120),(790,50),(850,-9),(1000,-9),(1090,50),(1168,190),(1140,215),(1142,385),(1135,415),(1120,445),(1080,497),(1000,508),(930,495),(850,425),(832,362),(790,352),(735,310)]
poly = [(((x - 600) / 1.9 + 60) * k, y / 1.905 * k) for x, y in P]
m = Image.new('L', head.size); ImageDraw.Draw(m).polygon(poly, fill=255); m = m.filter(ImageFilter.GaussianBlur(2.2)); mask = np.array(m) / 255.
info, dims = {}, {}
def grow(sheet, names):
    raw = np.array(Image.open(f'img/raw/{sheet}.png').convert('RGB')); a = key(raw)
    n, lab, st, ce = cv2.connectedComponentsWithStats(cv2.dilate((a[..., 3] > .35).astype(np.uint8), np.ones((3, 3), np.uint8)))
    three = np.array(Image.open('img/ref/three.png').convert('L')); g = cv2.cvtColor(raw, cv2.COLOR_RGB2GRAY)
    for i, name in enumerate(names):
        x0, y0 = round((i + .5) * W / 3 - fw / 2), H - FH
        cx = x0 + fw // 2; owner = lab[y0 + 700, cx]; keep = np.zeros(n, bool); keep[owner] = True
        for j in range(1, n):
            if j != owner and st[j, 4] > 60 and abs(ce[j][0] - cx) < W / 6: keep[j] = True
        f = a.copy(); f[..., 3] *= keep[lab]
        # the head: where did it go, and how much is it still him
        box = (y0 + 8, y0 + 262, x0 + 70, x0 + 345); T = three[box[0]:box[1], box[2]:box[3]]; S = g[box[0] - 14:box[1] + 14, box[2] - 14:box[3] + 14]
        r = cv2.matchTemplate(S, T, cv2.TM_CCOEFF_NORMED); _, best, _, at = cv2.minMaxLoc(r); dx, dy = at[0] - 14, at[1] - 14
        info[name] = dict(moved=[dx, dy], likeness=round(float(best), 3))
        hy, hx = y0 + dy, x0 + dx; h = np.array(head).astype(np.float32) / 255; mm = (mask * h[..., 3])[:H - hy]
        reg = f[hy:hy + mm.shape[0], hx:hx + fw]; hh = h[:mm.shape[0]]
        al = reg[..., 3] * (1 - mm) + mm; reg[..., :3] = (reg[..., :3] * (reg[..., 3] * (1 - mm))[..., None] + hh[..., :3] * mm[..., None]) / np.maximum(al, 1e-3)[..., None]; reg[..., 3] = al
        # the fire out of the figure
        c = f[..., :3]; R, G, B = c[..., 0], c[..., 1], c[..., 2]; hot = np.zeros(R.shape, np.float32)
        if name.startswith('d'):
            hot = np.clip((R - .4) / .2, 0, 1) * np.clip((R - B - .3) / .16, 0, 1) * np.clip((R - G - .19) / .1, 0, 1); hot[hy:hy + 300, hx + 60:hx + 360] *= 1 - np.clip(mask[:300, 60:360] * 2, 0, 1)
            hot *= f[..., 3] > .4; soft = cv2.GaussianBlur(cv2.dilate(hot, np.ones((5, 5))), (0, 0), 2)[..., None]; ash = (c.mean(-1, keepdims=True) * .22 + .04) * np.array([1.05, .95, .9]); cold = c * (1 - soft) + ash * soft
        else: cold = c
        if name == 'w5':  # the sheet cut the banner and the cloak off at its edge: a waving end of their own
            ex = W - 26 + 16 * np.sin(np.arange(H) / 38.) ; X = np.arange(W)[None]; d = ex[:, None] - X; f[..., 3] *= np.clip(d, 0, 1); cold = np.where((d < 5)[..., None], .07, cold)
        pink = np.clip(np.minimum(cold[..., 0], cold[..., 2]) - cold[..., 1] - .03, 0, 1); cold = cold.copy(); cold[..., 0] -= pink; cold[..., 2] -= pink  # what is left of the magenta behind him
        out = np.dstack([cold, f[..., 3]]); ys, xs = np.where(out[..., 3] > .3); L, Rr, Tt = xs.min() - 4, xs.max() + 5, max(ys.min() - 4, 0); L = max(L, 0)
        im = Image.fromarray((np.clip(out[Tt:, L:Rr], 0, 1) * 255).astype(np.uint8), 'RGBA'); im.save(f'img/cut/{name}.png')
        q = .5; size = (round(im.width * q * 1.4), round(im.height * q * 1.4)); im.convert('RGBa').resize(size, Image.LANCZOS).convert('RGBA').save(f'img/web/{name}.webp', quality=80, method=4)
        b = os.path.getsize(f'img/web/{name}.webp')
        if hot.any():
            h2 = hot[Tt:, L:Rr]; col = c[Tt:, L:Rr] * h2[..., None]; bl = lambda x, s: cv2.GaussianBlur(x, (0, 0), s); e = bl(h2, 1.2) + bl(h2, 9) * 1.3 + bl(h2, 26) * .9; cc = bl(col, 1.2) + bl(col, 9) * 1.3 + bl(col, 26) * .9
            gl = np.dstack([np.clip(cc / np.maximum(e, 1e-3)[..., None] * 1.15, 0, 1), np.clip(e, 0, 1)]); G2 = Image.fromarray((gl * 255).astype(np.uint8), 'RGBA').resize((im.width // 3, im.height // 3), Image.BILINEAR); G2.save(f'img/web/{name}-glow.webp', quality=60, method=4); b += os.path.getsize(f'img/web/{name}-glow.webp')
        dims[name] = dict(w=im.width, h=im.height, cx=float(x0 + fw / 2 - L), up=int(y0 - Tt), kb=round(b / 1024))
grow('commander-steps-234', ['d2', 'd3', 'd4']); grow('commander-tops', ['d5', 'v5', 'w5'])
h1 = head.copy(); h1.save('img/cut/d1.png'); h1.resize((round(fw * .7), round(FH * .7)), Image.LANCZOS).save('img/web/d1.webp', quality=80, method=4); dims['d1'] = dict(w=fw, h=FH, cx=fw / 2, up=0, kb=round(os.path.getsize('img/web/d1.webp') / 1024))
# a flame that loops: noise that rises, in the hard steps of a drawing
rng = np.random.default_rng(4); w, hh, N = 128, 192, 12; tex = []
for s in (4, 8, 16):
    t = rng.random((s, s)).astype(np.float32); t = np.vstack([t, t, t]); t = np.hstack([t, t[:, :1]]); tex.append((cv2.resize(t, (w, hh * 3), interpolation=cv2.INTER_CUBIC), s))
sheet = Image.new('RGBA', (w * 6, hh * 2)); yy, xx = np.mgrid[0:hh, 0:w]; u = (xx / w - .5) * 2; v = 1 - yy / hh
for i in range(N):
    z = sum(np.roll(t, -round(hh * i / N), 0)[hh:hh * 2] * a for (t, s), a in zip(tex, (.5, .32, .18)))
    body = 1 - np.abs(u + .16 * np.sin(v * 5 + i / N * 6.283) * v) / np.maximum(.86 * (1 - v) ** .62 * np.minimum(1, v * 5 + .55), .02); f = body * .62 + (z - .5) * 1.5 * (.4 + v) + .1 - v * .2
    a = np.clip((f - .06) * 9, 0, 1) * np.clip(v * 14, 0, 1); col = np.zeros((hh, w, 3)) + [.85, .16, .03]
    for lim, cc in ((.2, [1, .4, .05]), (.4, [1, .68, .14]), (.62, [1, .93, .55])): m2 = np.clip((f - lim) * 14, 0, 1)[..., None]; col = col * (1 - m2) + np.array(cc) * m2
    sheet.paste(Image.fromarray((np.dstack([col, a * .95]) * 255).astype(np.uint8), 'RGBA'), (i % 6 * w, i // 6 * hh))
sheet.save('img/web/flames.webp', quality=80, method=4); dims['flames'] = round(os.path.getsize('img/web/flames.webp') / 1024)
print(json.dumps(info)); print(json.dumps(dims)); open('dims.js', 'w').write('// process.py: px of the sheet; up: how far something rises above his cap, cx: his middle\nvar DIMS = ' + json.dumps(dims) + ';\n')
