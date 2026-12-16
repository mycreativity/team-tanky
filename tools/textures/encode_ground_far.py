#!/usr/bin/env python3
"""Encodes the far bake's rendered levels (tools/textures/bake_ground_far.mjs, issue #213) to one ASTC file.

    encode_ground_far.py <work> <width> <height> <levels> --block 6x6 --out <file.tktx>
    encode_ground_far.py <work> <width> <height> <levels> --measure     PSNR and bytes per block size

<work> holds level_<k>.f32 (linear RGB float32, row 0 at the level's minZ) for k < <levels>. The smaller
mip levels are area averages of the last one, in linear. Every level is converted to sRGB bytes and encoded
with astcenc in its sRGB profile; the container is encode_astc.py's .tktx (src/render/astc_container.js).
"""
import argparse
import os
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from encode_astc import QUALITY, astcenc, container, encode, psnr  # noqa: E402


def to_srgb8(lin):
    lin = np.clip(lin, 0.0, 1.0)
    s = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)
    return np.floor(s * 255 + 0.5).astype(np.uint8)


def area_matrix(old, new):
    """Rows of box-filter weights from `old` samples to `new` (any ratio, partial texels by overlap)."""
    m = np.zeros((new, old))
    r = old / new
    for i in range(new):
        a, b = i * r, (i + 1) * r
        for j in range(int(np.floor(a)), min(old, int(np.ceil(b)))):
            m[i, j] = max(0.0, min(b, j + 1) - max(a, j))
    return m / m.sum(axis=1, keepdims=True)


def load_levels(work, width, height, rendered):
    """Every mip level's linear RGB, the rendered ones from disk, the rest averaged from the last."""
    n = int(np.floor(np.log2(max(width, height)))) + 1
    levels = []
    for k in range(n):
        w, h = max(1, width >> k), max(1, height >> k)
        if k < rendered:
            a = np.fromfile(os.path.join(work, f'level_{k}.f32'), dtype='<f4').reshape(h, w, 3).astype(np.float64)
        else:
            p = levels[-1]
            a = np.einsum('ij,jkc->ikc', area_matrix(p.shape[0], h), p)
            a = np.einsum('ij,kjc->kic', area_matrix(p.shape[1], w), a)
        levels.append(a)
    return levels


def rgba(lin):
    out = np.full(lin.shape[:2] + (4,), 255, np.uint8)
    out[..., :3] = to_srgb8(lin)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('work')
    ap.add_argument('width', type=int)
    ap.add_argument('height', type=int)
    ap.add_argument('levels', type=int)
    ap.add_argument('--block', default='6x6')
    ap.add_argument('--out')
    ap.add_argument('--measure', action='store_true')
    args = ap.parse_args()
    levels = load_levels(args.work, args.width, args.height, args.levels)
    a = levels[0]
    over = np.mean(np.any(a > 1.0, axis=2))
    print(f'albedo: linear max {a.max():.3f}, mean {a.mean():.4f}; {over * 100:.4f} % of texels above 1 (clipped)')
    exe = astcenc()
    images = [rgba(l) for l in levels]
    if args.measure:
        print('level  block   PSNR dB   max |d|   bytes (all levels)')
        for block in ['4x4', '5x5', '6x6', '8x8']:
            bx, by = map(int, block.split('x'))
            total = sum(-(-im.shape[1] // bx) * -(-im.shape[0] // by) * 16 for im in images)
            for k in (0, 1, 2):
                src, dst = os.path.join(args.work, f'src_{k}.png'), os.path.join(args.work, f'dec_{block}_{k}.png')
                Image.fromarray(images[k], 'RGBA').save(src)
                subprocess.run([exe, '-ts', src, dst, block, QUALITY, '-silent'], check=True, stdout=subprocess.DEVNULL)
                dec = np.asarray(Image.open(dst).convert('RGB'))
                d = np.abs(dec.astype(int) - images[k][..., :3].astype(int))
                print(f'{k:5d}  {block:5s}  {psnr(images[k][..., :3], dec):7.2f}  {d.max():8d}   {total if k == 0 else ""}')
        return
    bx, by = map(int, args.block.split('x'))
    with tempfile.TemporaryDirectory() as tmp:
        data = [encode(exe, im, (bx, by), tmp, f'l{k}') for k, im in enumerate(images)]
    blob = container((bx, by), args.width, args.height, 1, data)
    with open(args.out, 'wb') as f:
        f.write(blob)
    print(f'{args.out}: {len(blob)} bytes, {sum(map(len, data))} bytes on the GPU')


if __name__ == '__main__':
    main()
