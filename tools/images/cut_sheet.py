"""Cut a generated sheet into its cells along the flat magenta (#FF00FF) gutters.

    python3 tools/images/cut_sheet.py --dir art/<folder> img/raw/<sheet>.png <out-prefix> [--inset 8]

Paths are inside the art folder. Writes img/<out-prefix>-<n>.jpg there, row by row, each the centred
square of its cell (inset by --inset px so no magenta fringe is left). Needs Pillow."""
import argparse, os
from PIL import Image
ap = argparse.ArgumentParser()
ap.add_argument('--dir', required=True)
ap.add_argument('sheet'); ap.add_argument('prefix')
ap.add_argument('--inset', type=int, default=8)
a = ap.parse_args()
os.chdir(a.dir)
src, prefix, inset = a.sheet, a.prefix, a.inset
im = Image.open(src).convert('RGB'); W, H = im.size; px = im.load()
mag = lambda p: p[0] > 200 and p[1] < 80 and p[2] > 200
def runs(n, line):
    out, start = [], None
    for i in range(n):
        content = line(i) < 0.6
        if content and start is None: start = i
        if not content and start is not None:
            if i - start > 40: out.append((start, i))
            start = None
    if start is not None and n - start > 40: out.append((start, n))
    return out
cols = runs(W, lambda x: sum(mag(px[x, y]) for y in range(0, H, 4)) / len(range(0, H, 4)))
rows = runs(H, lambda y: sum(mag(px[x, y]) for x in range(0, W, 4)) / len(range(0, W, 4)))
n = 0
for (y0, y1) in rows:
    for (x0, x1) in cols:
        n += 1
        x0i, y0i, x1i, y1i = x0 + inset, y0 + inset, x1 - inset, y1 - inset
        s = min(x1i - x0i, y1i - y0i); cx, cy = (x0i + x1i) // 2, (y0i + y1i) // 2
        im.crop((cx - s // 2, cy - s // 2, cx - s // 2 + s, cy - s // 2 + s)).save(f'img/{prefix}-{n}.jpg', quality=90)
print('cols', cols, 'rows', rows, 'cells', n)
