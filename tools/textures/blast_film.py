#!/usr/bin/env python3
"""The sheet of the simulated explosion (issue #355): the pictures Blender drew (tools/blender/blast_film.py), packed for the game.

    python3 tools/textures/blast_film.py <folder with r_001.exr …>      write assets/effects/ (explosion.png, explosion.tktx, explosion.json)
    python3 tools/textures/blast_film.py <folder> --look <file.jpg>     only a picture of every frame as the game colours it, over the valley's ground

Developer tool, laptop only: Pillow, numpy, OpenCV (it reads the EXR files) and astcenc (as encode_astc.py). What the files hold: src/render/blast_film.js.

Every picture is cut to the part that holds something and that part fills its cell, so the small bright first pictures get as many texels as the big last ones and
the game never draws an empty edge. explosion.json keeps per picture the part it was cut to (`box`: left, top, right, bottom, 0..1 of the whole picture) and
when it was taken (`at`, seconds). explosion.tktx (ASTC, every mip level) is what a phone loads, explosion.png what a GPU without ASTC loads.
"""
import argparse, glob, json, os, re, sys, tempfile
import numpy as np
from PIL import Image

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
OUT = os.path.join(ROOT, 'assets', 'effects')
COLS, ROWS, CELL = 8, 4, 256
PAD = 4  # texels left empty round the picture in its cell: neighbours do not bleed in, down to the third mip level
FPS = 30  # of the simulation
VIEW, AIM = 11.5, 3.8  # metres across a whole picture, metres above the ground at its middle (blast_film.py)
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


def pack(folder):
    files = sorted(glob.glob(os.path.join(folder, 'r_*.exr')))
    assert 1 < len(files) <= COLS * ROWS, f'{len(files)} pictures in {folder}'
    pics = [soft_edge(read(f)) for f in files]
    at = [round((int(re.search(r'r_(\d+)', os.path.basename(f)).group(1)) - 1) / FPS, 4) for f in files]
    solid = [p[..., 3] > 0.5 for p in pics]
    fire = max(np.percentile(p[..., 1][s], 99) for p, s in zip(pics, solid) if s.any())
    light = max(np.percentile(p[..., [0, 2]][s], 99.5) for p, s in zip(pics, solid) if s.any())
    sheet = np.zeros((ROWS * CELL, COLS * CELL, 4), np.uint8); boxes = []
    for i, p in enumerate(pics):
        n = p.shape[0]
        c = np.stack([np.clip(p[..., 0] / light, 0, 1), np.sqrt(np.clip(p[..., 1] / fire, 0, 1)), np.clip(p[..., 2] / light, 0, 1), p[..., 3]], -1)
        on = (c[..., 3] > 0.012) | (c[..., 1] > 0.03)
        xs, ys = np.where(on.any(0))[0], np.where(on.any(1))[0]
        box = [int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1]
        inner = scaled(c, box, CELL - 2 * PAD)
        y, x = divmod(i, COLS)
        sheet[y * CELL + PAD:(y + 1) * CELL - PAD, x * CELL + PAD:(x + 1) * CELL - PAD] = np.round(np.clip(inner, 0, 1) * 255)
        grow = PAD / (CELL - 2 * PAD)  # the box the whole cell stands for, its empty border too
        w, h = box[2] - box[0], box[3] - box[1]
        boxes.append([round((box[0] - w * grow) / n, 4), round((box[1] - h * grow) / n, 4), round((box[2] + w * grow) / n, 4), round((box[3] + h * grow) / n, 4)])
    return sheet, {'cols': COLS, 'rows': ROWS, 'view': VIEW, 'aim': AIM, 'at': at, 'box': boxes}, dict(fire=round(float(fire), 3), light=round(float(light), 3))


def main():
    a = argparse.ArgumentParser(); a.add_argument('folder'); a.add_argument('--png-only', action='store_true'); o = a.parse_args()
    sheet, meta, scale = pack(o.folder)
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray(sheet, 'RGBA').save(os.path.join(OUT, 'explosion.png'), optimize=True)
    json.dump(meta, open(os.path.join(OUT, 'explosion.json'), 'w'), separators=(',', ':'))
    print(len(meta['at']), 'pictures,', scale, 'mean share of a picture that is drawn', round(float(np.mean([(b[2] - b[0]) * (b[3] - b[1]) for b in meta['box']])), 2))
    if o.png_only: return
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import encode_astc as E
    exe = E.astcenc(); levels = [sheet.astype(np.float64)]
    while max(levels[-1].shape[:2]) > 1:  # plain means: the channels are amounts of light times the opacity, not colours
        p = levels[-1]; h, w = p.shape[:2]
        p = p.reshape(h // 2 if h > 1 else 1, 2 if h > 1 else 1, w // 2 if w > 1 else 1, 2 if w > 1 else 1, 4).mean((1, 3)); levels.append(p)
    with tempfile.TemporaryDirectory() as work:
        data = [E.encode(exe, np.round(p).astype(np.uint8), BLOCK, work, f'l{k}', srgb=False) for k, p in enumerate(levels)]
    out = E.container(BLOCK, sheet.shape[1], sheet.shape[0], 1, data, srgb=False)
    open(os.path.join(OUT, 'explosion.tktx'), 'wb').write(out)
    print('explosion.tktx', len(out), 'bytes, png', os.path.getsize(os.path.join(OUT, 'explosion.png')))


if __name__ == '__main__':
    main()
