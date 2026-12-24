"""Cuts the sheets of issue #484 into sprites with real transparency: every free-standing thing on the magenta becomes img/cut/<name>.png.
    python3 cut.py [sheet]    needs Pillow, numpy and OpenCV
The magenta is taken out of the soft edges too (unmixed), so no pink rim stays."""
import cv2, numpy as np, os, sys
from PIL import Image
os.chdir(os.path.dirname(os.path.abspath(__file__))); os.makedirs('img/cut', exist_ok=True)
SHEETS = {  # names in reading order, by the centres of the pieces: (sheet, rows, names per row)
  'scrap-beast-a': [['beast-1', 'beast-2', None, None], ['beast-4', 'beast-6', 'beast-7', 'beast-7-roar']],
  'later-a': [['beast-3', 'beast-5', 'engine-early', 'engine-late'], ['ball-early', 'ball-late', 'shell-early', 'shell-late']],
  'iron-tortoise-a': [['iron-1', 'iron-2', 'iron-3', 'iron-4'], ['iron-5', 'iron-6', 'iron-7', '*dent']],
  'victory-dragon-a': [['dragon-1', 'dragon-2', 'dragon-3', 'dragon-4', None], ['dragon-5', 'dragon-6', 'dragon-7', 'dragon-7-roar']],
  'medals-and-bits-a': [['medal-blitz', 'medal-horseshoe', 'medal-triple', 'medal-arrow'], ['medal-hourglass', 'medal-hare', 'medal-trap', 'medal-tags'],
                        ['bit-wheel', 'bit-barrel', 'bit-turret', 'bit-track'], ['bit-ribbon', 'bit-pennant', 'bit-patch', 'bit-shell']],
}
def key(rgb):
    a = rgb.astype(np.float32) / 255; r, g, b = a[..., 0], a[..., 1], a[..., 2]
    m = np.clip(np.minimum(r, b) - g, 0, 1)            # how much magenta is in it
    m = np.where((r > .55) & (b > .55), m, np.where(b > r * .75, m * .8, 0))  # reds and oranges have little blue: they stay whole
    alpha = np.clip((1 - m - .06) / .84, 0, 1)
    al = np.maximum(alpha, .02)[..., None]
    c = np.clip((a - (1 - al) * np.array([1, 0, 1])) / al, 0, 1)
    spill = np.clip(np.minimum(c[..., 0], c[..., 2]) - c[..., 1], 0, 1) * (alpha < .98)
    c[..., 0] -= spill * .9; c[..., 2] -= spill * .9
    return np.dstack([c, alpha])
for sheet, rows in SHEETS.items():
    if sys.argv[1:] and sheet not in sys.argv[1:]: continue
    if not os.path.exists(f'img/raw/{sheet}.png'): continue
    im = key(np.array(Image.open(f'img/raw/{sheet}.png').convert('RGB'))); H, W = im.shape[:2]
    if len(rows) > 2:  # this sheet came with black lines between its cells
        for k in range(1, 4): c = k * H // 4; im[c - 10:c + 10, :, 3] = 0; im[:, c - 10:c + 10, 3] = 0
    solid = (im[..., 3] > .35).astype(np.uint8)
    lab_n, lab, st, ce = cv2.connectedComponentsWithStats(cv2.dilate(solid, np.ones((7, 7), np.uint8)))
    for y, names in enumerate(rows):
        big = [i for i in range(1, lab_n) if st[i, 4] > (3500 if '*dent' in names or len(rows) > 2 else 12000) and int(ce[i][1] * len(rows) / H) == y]
        big.sort(key=lambda i: ce[i][0])
        stars = []
        if names[-1] == '*dent': stars = [i for i in big if ce[i][0] > W * .76]; big = [i for i in big if i not in stars]; names = names[:-1]
        print(sheet, y, len(big), 'pieces for', len(names))
        small = [i for i in range(1, lab_n) if i not in big and i not in stars and int(ce[i][1] * len(rows) / H) == y and 60000 > st[i, 4] > 400]
        take = {i: [i] for i in big + stars}
        for s in small:  # loose crumbs go with the nearest big piece
            n = min(big, key=lambda i: max(st[i, 0] - ce[s][0], ce[s][0] - st[i, 0] - st[i, 2], 0) + max(st[i, 1] - ce[s][1], ce[s][1] - st[i, 1] - st[i, 3], 0)); take[n].append(s)
        for i, name in list(zip(big, names)) + [(i, f'dent-{k + 1}') for k, i in enumerate(stars)]:
            if not name: continue
            lut = np.zeros(lab_n, bool); lut[take[i]] = True; m = lut[lab]; ys, xs = np.where(m); p = 4
            box = slice(max(0, ys.min() - p), ys.max() + p), slice(max(0, xs.min() - p), xs.max() + p)
            out = im[box].copy(); out[..., 3] *= m[box]
            if not name.startswith('shell'):  # what is still pink: a lamp's beam or a hot dent that lay over the magenta
                e = np.clip(np.minimum(out[..., 0], out[..., 2]) - out[..., 1], 0, 1); hot = name.startswith('dent')
                out[..., 2] -= e * (1.3 if hot else 1); out[..., 0] -= 0 if hot else e * .6; out = np.clip(out, 0, 1)
            if name.startswith('iron'):  # a searchlight's beam, half through: warm white
                soft = (out[..., 3] < .9) & (out[..., :3].max(-1) > .45) & (out[..., 0] >= out[..., 2] - .1); out[soft, :3] = [1, .94, .7]
            Image.fromarray((out * 255).round().astype(np.uint8), 'RGBA').save(f'img/cut/{name}.png')
