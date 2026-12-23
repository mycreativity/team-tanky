#!/usr/bin/env python3
"""The sheet of the simulated explosions (issues #355, #359): the pictures Blender drew (tools/blender/blast_film.py), packed for the game.

    python3 tools/textures/blast_film.py fuel=<folder> earth=<folder>      put those films (folders with r_001.exr …) in the sheet, assets/effects/ (explosion.png,
                                                                            explosion.tktx, explosion.json); a film that is not named stays as it is, to the texel
    python3 tools/textures/blast_film.py fuel=<folder> --png-only           without the ASTC file (a quick look in the game with ?textures=png)
    … --out <folder>                                                        write there instead (a try-out); it starts from the sheet that is there, else from the game's

Developer tool, laptop only: Pillow, numpy, OpenCV (it reads the EXR files) and astcenc (as encode_astc.py). What the files hold: src/render/blast_film.js.

Every picture is cut to the part that holds something and that part fills its cell, so the small bright first pictures get as many texels as the big last ones and
the game never draws an empty edge. explosion.json keeps per film where its cells lie, and per picture the part it was cut to (`box`: left, top, right, bottom,
0..1 of the whole picture) and when it was taken (`at`, seconds). The amounts of light are set to each film's own brightest (a new film leaves the others alone).
explosion.tktx (ASTC, every mip level) is what a phone loads, explosion.png what a GPU without ASTC loads.
"""
import argparse, glob, json, os, re, sys, tempfile
import numpy as np
from PIL import Image

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'assets', 'effects')
# The sheet, and where each film lies in it: its first cell (x, y), texels across a cell, cells in a row, cells in all. The HQ's explosion is seen large: large cells.
# `earth`, `grain`: how much of its smoke is earth, and how strong the game's fine noise over it is (the HQ's 1; less on a small fire, which holds enough itself; more on earth: clods).
WIDTH, HEIGHT = 2048, 1632
FILMS = {
    'hq': dict(x=0, y=0, cell=256, cols=8, count=32),
    'fuel': dict(x=0, y=1024, cell=160, cols=6, count=18, grain=0.6),
    'cook': dict(x=960, y=1024, cell=160, cols=6, count=18, grain=0.6),
    'earth': dict(x=0, y=1504, cell=128, cols=16, count=16, earth=1, grain=1.3),
}
PAD = 4  # texels left empty round the picture in its cell: neighbours do not bleed in, down to the third mip level
BLOCK = (5, 5)


def read(path):
    os.environ['OPENCV_IO_ENABLE_OPENEXR'] = '1'
    import cv2
    p = cv2.imread(path, cv2.IMREAD_UNCHANGED).astype(np.float64)
    return np.stack([p[..., 2], p[..., 1], p[..., 0], np.clip(p[..., 3], 0, 1)], -1)


def soft_edge(p, share=0.05):
    """The picture fades to nothing at its own border: smoke that drifts out of the frame does not end in a line."""
    n = p.shape[0]
    r = np.clip(np.minimum(np.arange(n), np.arange(n)[::-1]) / (n * share), 0, 1)
    return p * np.minimum.outer(r, r)[..., None]


def scaled(p, box, size):
    """The part `box` (pixels: l, t, r, b) of picture `p` as size x size, each texel the mean of what it covers."""
    l, t, r, b = box
    def weights(a, z, n):  # rows: texels, columns: pixels
        e = np.linspace(a, z, size + 1); w = np.zeros((size, n))
        for i in range(size):
            lo, hi = e[i], e[i + 1]
            if hi - lo < 1: hi = lo = (lo + hi) / 2; lo -= 0.5; hi += 0.5
            for k in range(max(0, int(lo)), min(n, int(np.ceil(hi)))):
                w[i, k] = max(0, min(hi, k + 1) - max(lo, k))
        return w / np.maximum(w.sum(1, keepdims=True), 1e-9)
    return np.einsum('ij,jkc->ikc', weights(t, b, p.shape[0]), np.einsum('ij,kjc->kic', weights(l, r, p.shape[1]), p))


def bare(heat, alpha):
    """The heat of the fire itself. In a drawn picture an edge that covers half a pixel has half the heat: the game would show it as a dark red line round the fire. So the heat is
    divided by how much is covered, and carried on a little past the edge, where the game mixes texels."""
    import cv2
    soft = lambda v: cv2.GaussianBlur(v, (0, 0), 3)
    near = soft(heat) / np.maximum(soft(alpha), 1e-3)
    k = np.clip((alpha - 0.1) / 0.3, 0, 1)
    return np.where(soft(alpha) > 0.004, near * (1 - k) + heat / np.maximum(alpha, 0.1) * k, 0)


def pack(folder, spot):
    """The pictures of one film: the texels of its cells ({number: cell}), and its part of explosion.json."""
    files = sorted(glob.glob(os.path.join(folder, 'r_*.exr')))
    assert 1 < len(files) <= spot['count'], f'{len(files)} pictures in {folder}, room for {spot["count"]}'
    about = {'fps': 30, 'view': 11.5, 'aim': 3.8}  # metres across a whole picture, metres above the ground at its middle (blast_film.py writes them down)
    if os.path.exists(os.path.join(folder, 'film.json')): about.update(json.load(open(os.path.join(folder, 'film.json'))))
    pics = [soft_edge(read(f)) for f in files]
    for p in pics: p[..., 1] = bare(p[..., 1], p[..., 3])
    at = [round((int(re.search(r'r_(\d+)', os.path.basename(f)).group(1)) - 1) / about['fps'], 4) for f in files]
    solid = [p[..., 3] > 0.5 for p in pics]
    fire = max(np.percentile(p[..., 1][s], 99) for p, s in zip(pics, solid) if s.any())
    light = max(np.percentile(p[..., [0, 2]][s], 99.5) for p, s in zip(pics, solid) if s.any())
    size, cells, boxes, across = spot['cell'], [], [], 0
    for p in pics:
        n = p.shape[0]
        c = np.stack([np.clip(p[..., 0] / light, 0, 1), np.sqrt(np.clip(p[..., 1] / fire, 0, 1)), np.clip(p[..., 2] / light, 0, 1), p[..., 3]], -1)
        on = c[..., 3] > 0.012
        big = c[..., 3] > 0.5 if spot.get('earth') else (c[..., 1] ** 2 > 0.08) & (c[..., 3] > 0.3)  # what the eye takes for the size of it: the fire, of earth all of it
        across = max(across, 2 * np.sqrt(big.sum() / np.pi) / n)
        xs, ys = np.where(on.any(0))[0], np.where(on.any(1))[0]
        box = [int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1]
        cell = np.zeros((size, size, 4), np.uint8)
        cell[PAD:size - PAD, PAD:size - PAD] = np.round(np.clip(scaled(c, box, size - 2 * PAD), 0, 1) * 255)
        cells.append(cell)
        grow = PAD / (size - 2 * PAD)  # the box the whole cell stands for, its empty border too
        w, h = box[2] - box[0], box[3] - box[1]
        boxes.append([round((box[0] - w * grow) / n, 4), round((box[1] - h * grow) / n, 4), round((box[2] + w * grow) / n, 4), round((box[3] + h * grow) / n, 4)])
    meta = {k: spot[k] for k in ('x', 'y', 'cell', 'cols')}
    meta.update(view=about['view'], aim=about['aim'], fire=round(float(across), 3), at=at, box=boxes)
    meta.update({k: spot[k] for k in ('earth', 'grain') if k in spot})
    drawn = np.mean([(b[2] - b[0]) * (b[3] - b[1]) for b in boxes])
    print(f"{os.path.basename(os.path.normpath(folder))}: {len(at)} pictures of {size}, {at[-1]:.2f} s, fire {across:.2f} of a picture across, brightest fire {fire:.3f} light {light:.3f}, {drawn:.2f} of a picture drawn")
    return cells, meta


def halved(p):
    """The next mip level: half the size, rounded down (as WebGL counts them), each texel the mean of what it covers. The channels are amounts of light times the opacity, not colours."""
    for axis in (0, 1):
        n = p.shape[axis]; m = max(1, n // 2)
        if n == 1: continue
        if n % 2 == 0:
            p = p.reshape(p.shape[:axis] + (m, 2) + p.shape[axis + 1:]).mean(axis + 1); continue
        e = np.linspace(0, n, m + 1); w = np.zeros((m, n))
        for i in range(m):
            for k in range(int(e[i]), min(n, int(np.ceil(e[i + 1])))): w[i, k] = min(e[i + 1], k + 1) - max(e[i], k)
        p = np.moveaxis(np.tensordot(w / w.sum(1, keepdims=True), p, (1, axis)), 0, axis)
    return p


def main():
    a = argparse.ArgumentParser(); a.add_argument('films', nargs='*', metavar='film=folder'); a.add_argument('--png-only', action='store_true'); a.add_argument('--out', default=OUT); o = a.parse_args()
    new = dict(f.split('=', 1) for f in o.films)
    assert all(n in FILMS for n in new), f'films: {", ".join(FILMS)}'
    os.makedirs(o.out, exist_ok=True)
    there = o.out if os.path.exists(os.path.join(o.out, 'explosion.png')) else OUT
    old, was = np.asarray(Image.open(os.path.join(there, 'explosion.png')).convert('RGBA')), json.load(open(os.path.join(there, 'explosion.json')))
    sheet, films = np.zeros((HEIGHT, WIDTH, 4), np.uint8), {}
    for name, spot in FILMS.items():
        size = spot['cell']
        if name in new: cells, meta = pack(new[name], spot)
        elif name in was['films'] and was['films'][name]['cell'] == size:  # as it was, wherever it lay
            meta = dict(was['films'][name]); cells = []
            for i in range(len(meta['at'])):
                y, x = divmod(i, meta['cols']); y, x = meta['y'] + y * size, meta['x'] + x * size
                cells.append(old[y:y + size, x:x + size])
            meta.update(x=spot['x'], y=spot['y'], cols=spot['cols'])
        else: print(f'{name}: not in the sheet yet'); continue
        for i, cell in enumerate(cells):
            y, x = divmod(i, spot['cols']); y, x = spot['y'] + y * size, spot['x'] + x * size
            sheet[y:y + size, x:x + size] = cell
        films[name] = meta
    Image.fromarray(sheet, 'RGBA').save(os.path.join(o.out, 'explosion.png'), optimize=True)
    json.dump({'width': WIDTH, 'height': HEIGHT, 'films': films}, open(os.path.join(o.out, 'explosion.json'), 'w'), separators=(',', ':'))
    print('explosion.png', os.path.getsize(os.path.join(o.out, 'explosion.png')), 'bytes')
    if o.png_only: return
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import encode_astc as E
    exe = E.astcenc(); levels = [sheet.astype(np.float64)]
    while max(levels[-1].shape[:2]) > 1: levels.append(halved(levels[-1]))
    with tempfile.TemporaryDirectory() as work:
        data = [E.encode(exe, np.round(p).astype(np.uint8), BLOCK, work, f'l{k}', srgb=False) for k, p in enumerate(levels)]
    out = E.container(BLOCK, WIDTH, HEIGHT, 1, data, srgb=False)
    open(os.path.join(o.out, 'explosion.tktx'), 'wb').write(out)
    print('explosion.tktx', len(out), 'bytes')


if __name__ == '__main__':
    main()
