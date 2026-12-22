#!/usr/bin/env python3
"""Encode the ground textures and the decal atlas to ASTC for the phone presets (issue #135).

    python3 tools/textures/encode_astc.py            write assets/compressed/
    python3 tools/textures/encode_astc.py --check    encode again into a temporary folder and
                                                     compare byte for byte (exit 1 on a difference)
    python3 tools/textures/encode_astc.py --measure  PSNR per texture and block size (no files)

Developer tool, laptop only: it needs ARM's astcenc (official release binary, see README
"Compressed textures"; ASTCENC=<path> or `astcenc` on PATH; version ASTCENC_VERSION) and
Pillow + numpy, as tools/textures/prepare.py. The game never runs it; the files it writes are
committed and loaded by src/render/textures.js (compression:astc, the medium and low presets).

What it writes, in assets/compressed/:
  ground.tktx   the ground texture array exactly as textures.js loadGroundTextures builds it at
                the medium size (TEXTURE_SIZES.medium, 512): 8 channels then 7 `_2` variants,
                sRGB colour, the painted height in alpha (variants: their brightness mapped onto
                the channel's 2..98 % height range), every mip level down to 1 x 1
  ground.json   what the shader needs that came from the pixels: {size, layers, variant, means}
                (means: linear mean colour per layer, as textures.js linearMean)
  atlas.tktx    the decal atlas at ATLAS_SIZES.medium (1024), straight alpha, every mip level
  tread.png     the two tread bands wear_map.js cuts from the atlas (512 x 128), so the wear map
                needs no CPU copy of the atlas

Mip levels are made here (the GPU cannot make them for a compressed texture): a 2 x 2 box in
linear light for colour, a plain average for alpha, as WebGL's generateMipmap does for an
sRGB texture. Each mip level of each layer is one astcenc run; the container (src/render/
astc_container.js) holds them per level, layers one after another.

Block sizes (BLOCKS) were chosen by --measure, see README. The output is deterministic: Pillow
and numpy are deterministic, astcenc's output does not depend on its thread count, and nothing
writes a time stamp; --check proves it.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
TEX = os.path.join(ROOT, 'assets', 'textures')
DECALS = os.path.join(ROOT, 'assets', 'decals')
OUT = os.path.join(ROOT, 'assets', 'compressed')

ASTCENC_VERSION = '5.7.1'
GROUND_SIZE = 512  # textures.js TEXTURE_SIZES.medium
ATLAS_SIZE = 1024  # textures.js ATLAS_SIZES.medium
ATLAS_FULL = 4096
VARIANTS = ['grass', 'earth', 'path', 'mud', 'sand', 'sand_wet', 'rock']  # textures.js VARIANTS
BLOCKS = {'ground': (4, 4), 'atlas': (4, 4)}
QUALITY = '-thorough'
# wear_map.js: TREAD_W x TREAD_ROWS per band, TREAD_BAND as fractions of the decal's height
TREAD_W, TREAD_ROWS = 512, 64
TREAD_BAND = {'tread_dry': (76 / 519, 188 / 519), 'tread_wet': (88 / 449, 206 / 449)}

MAGIC = b'TKTX'
VERSION = 1
FLAG_SRGB = 1

SRGB_TO_LINEAR = np.array([(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
                           for c in (np.arange(256) / 255.0)], dtype=np.float64)


def ground_channels():
    """src/world/level.js GROUND, read from the source so the two never drift apart."""
    text = open(os.path.join(ROOT, 'src', 'world', 'level.js'), encoding='utf8').read()
    m = re.search(r"export const GROUND = \[([^\]]*)\]", text)
    return re.findall(r"'(\w+)'", m.group(1))


def astcenc():
    exe = os.environ.get('ASTCENC') or shutil.which('astcenc') or os.path.expanduser('~/.local/bin/astcenc')
    if not exe or not os.path.exists(exe):
        sys.exit('astcenc not found: install the official release (README, "Compressed textures") or set ASTCENC=<path>')
    out = subprocess.run([exe, '-version'], capture_output=True, text=True).stdout
    if f'v{ASTCENC_VERSION}' not in out:
        sys.exit(f'astcenc {ASTCENC_VERSION} is needed for identical bytes; found: {out.splitlines()[0] if out else "?"}')
    return exe


def resized(path, size, mode):
    img = Image.open(path)
    img = img.convert(mode)
    return np.asarray(img.resize((size, size), Image.LANCZOS))


def percentiles(values):
    """textures.js percentiles: the 2 % and 98 % points of a list of bytes."""
    hist = np.bincount(values.ravel(), minlength=256)
    n = values.size
    lo, hi, acc = 0, 255, 0
    for v in range(256):
        acc += int(hist[v])
        if acc < n * 0.02:
            lo = v + 1
        if acc <= n * 0.98:
            hi = v + 1
    return min(lo, 255), min(hi, 255)


def js_round(x):
    """Math.round: halves go up."""
    return np.floor(x + 0.5)


def linear_mean(rgba):
    """textures.js linearMean: every 7th pixel, in linear light."""
    px = rgba.reshape(-1, 4)[::7]
    return [float(SRGB_TO_LINEAR[px[:, k]].mean()) for k in range(3)]


def build_ground(size=GROUND_SIZE):
    """The layers of textures.js loadGroundTextures: (list of size x size x 4 uint8, variant, means)."""
    ground = ground_channels()
    files = [(f'{c}.jpg', f'{c}_height.jpg') for c in ground] + [(f'{c}_2.jpg', None) for c in VARIANTS]
    layers, means, ranges = [], [], []
    for layer, (albedo, height) in enumerate(files):
        rgb = resized(os.path.join(TEX, albedo), size, 'RGB')
        out = np.empty((size, size, 4), np.uint8)
        out[..., :3] = rgb
        if height:
            h = resized(os.path.join(TEX, height), size, 'L')
            out[..., 3] = h
            ranges.append(percentiles(h))
        else:
            r, g, b = (rgb[..., k].astype(np.int32) for k in range(3))
            lum = ((r * 54 + g * 183 + b * 19) >> 8).astype(np.uint8)
            lo, hi = percentiles(lum)
            tlo, thi = ranges[ground.index(VARIANTS[layer - len(ground)])]
            span = max(1, hi - lo)
            t = np.clip((lum.astype(np.float64) - lo) / span, 0, 1)
            out[..., 3] = js_round(tlo + t * (thi - tlo)).astype(np.uint8)
        layers.append(out)
        means.append(linear_mean(out))
    variant = [len(ground) + VARIANTS.index(c) if c in VARIANTS else i for i, c in enumerate(ground)]
    return layers, variant, means


def build_atlas(size=ATLAS_SIZE):
    img = Image.open(os.path.join(DECALS, 'atlas.png')).convert('RGBA')
    return np.asarray(img.resize((size, size), Image.LANCZOS))


def build_tread(atlas):
    """wear_map.js makeTreadTexture's bands, cut from the atlas at its loaded size (512 x 128)."""
    kinds = json.load(open(os.path.join(DECALS, 'atlas.json'), encoding='utf8'))
    img = Image.fromarray(atlas, 'RGBA')
    s = atlas.shape[0] / ATLAS_FULL
    out = Image.new('RGBA', (TREAD_W, 2 * TREAD_ROWS))
    for k, kind in enumerate(['tread_dry', 'tread_wet']):
        r = kinds[kind]
        b0, b1 = TREAD_BAND[kind]
        box = (r['x'] * s, (r['y'] + r['h'] * b0) * s, (r['x'] + r['w']) * s, (r['y'] + r['h'] * b1) * s)
        out.paste(img.resize((TREAD_W, TREAD_ROWS), Image.BILINEAR, box=box), (0, k * TREAD_ROWS))
    return out


def mip_chain(rgba):
    """Every mip level down to 1 x 1 (square, power of two): colour boxed in linear light, alpha plainly averaged."""
    n = rgba.shape[0]
    assert rgba.shape[1] == n and n & (n - 1) == 0, 'a square power-of-two image'
    levels = [rgba]
    lin = SRGB_TO_LINEAR[rgba[..., :3]]
    alpha = rgba[..., 3].astype(np.float64)
    while n > 1:
        n //= 2
        lin = lin.reshape(n, 2, n, 2, 3).mean(axis=(1, 3))
        alpha = alpha.reshape(n, 2, n, 2).mean(axis=(1, 3))
        srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)
        out = np.empty((n, n, 4), np.uint8)
        out[..., :3] = np.clip(js_round(srgb * 255), 0, 255)
        out[..., 3] = np.clip(js_round(alpha), 0, 255)
        levels.append(out)
    return levels


def encode(exe, rgba, block, work, name, srgb=True):
    """One image through astcenc (sRGB profile, or linear with srgb=False): the block data without astcenc's 16-byte header."""
    src = os.path.join(work, name + '.png')
    dst = os.path.join(work, name + '.astc')
    Image.fromarray(rgba, 'RGBA').save(src)
    subprocess.run([exe, '-cs' if srgb else '-cl', src, dst, f'{block[0]}x{block[1]}', QUALITY, '-silent'], check=True)
    data = open(dst, 'rb').read()
    assert data[:4] == b'\x13\xab\xa1\x5c', 'not an astcenc .astc file'
    bx, by = data[4], data[5]
    w = data[7] | data[8] << 8 | data[9] << 16
    h = data[10] | data[11] << 8 | data[12] << 16
    assert (bx, by, w, h) == (block[0], block[1], rgba.shape[1], rgba.shape[0])
    body = data[16:]
    assert len(body) == -(-w // bx) * -(-h // by) * 16
    return body


def container(block, width, height, layers, levels_data, srgb=True):
    """The .tktx bytes (format in src/render/astc_container.js)."""
    n = len(levels_data)
    header = struct.pack('<4s8I', MAGIC, VERSION, block[0], block[1], width, height, layers, n, FLAG_SRGB if srgb else 0)
    offset = len(header) + 8 * n
    table, body = b'', b''
    for data in levels_data:
        table += struct.pack('<2I', offset, len(data))
        offset += len(data)
        body += data
    return header + table + body


def encode_set(exe, images, block, work, prefix):
    """A list of same-size images (layers) -> container bytes, every mip level."""
    chains = [mip_chain(img) for img in images]
    levels_data = []
    for lv in range(len(chains[0])):
        levels_data.append(b''.join(encode(exe, chain[lv], block, work, f'{prefix}_{i}_{lv}') for i, chain in enumerate(chains)))
    return container(block, images[0].shape[1], images[0].shape[0], len(images), levels_data)


def write_all(out_dir):
    exe = astcenc()
    os.makedirs(out_dir, exist_ok=True)
    layers, variant, means = build_ground()
    atlas = build_atlas()
    with tempfile.TemporaryDirectory() as work:
        ground = encode_set(exe, layers, BLOCKS['ground'], work, 'ground')
        atl = encode_set(exe, [atlas], BLOCKS['atlas'], work, 'atlas')
    open(os.path.join(out_dir, 'ground.tktx'), 'wb').write(ground)
    open(os.path.join(out_dir, 'atlas.tktx'), 'wb').write(atl)
    meta = {'size': GROUND_SIZE, 'layers': len(layers), 'variant': variant,
            'means': [[round(v, 6) for v in m] for m in means],
            'block': list(BLOCKS['ground']), 'atlasBlock': list(BLOCKS['atlas']), 'atlasSize': ATLAS_SIZE}
    with open(os.path.join(out_dir, 'ground.json'), 'w', encoding='utf8') as f:
        f.write(json.dumps(meta, separators=(',', ':')) + '\n')
    build_tread(atlas).save(os.path.join(out_dir, 'tread.png'), optimize=False)
    return sorted(os.listdir(out_dir))


def psnr(a, b):
    mse = np.mean((a.astype(np.float64) - b.astype(np.float64)) ** 2)
    return 99.0 if mse == 0 else 10 * np.log10(255 ** 2 / mse)


def measure():
    """PSNR of colour and alpha per texture and block size (top mip level), and the bytes."""
    exe = astcenc()
    layers, _, _ = build_ground()
    names = ground_channels() + [f'{c}_2' for c in VARIANTS]
    images = list(zip(names, layers)) + [('atlas', build_atlas())]
    with tempfile.TemporaryDirectory() as work:
        print('texture        block  rgb dB  alpha dB  max|d| rgb  max|d| a')
        for name, img in images:
            src = os.path.join(work, 'in.png')
            Image.fromarray(img, 'RGBA').save(src)
            for bx, by in [(4, 4), (5, 5), (6, 6), (8, 8)]:
                dst = os.path.join(work, 'out.png')
                subprocess.run([exe, '-ts', src, dst, f'{bx}x{by}', QUALITY, '-silent'], check=True, stdout=subprocess.DEVNULL)
                dec = np.asarray(Image.open(dst).convert('RGBA'))
                mask = img[..., 3] > 0 if name == 'atlas' else np.ones(img.shape[:2], bool)
                d = np.abs(dec.astype(int) - img.astype(int))
                print(f'{name:14s} {bx}x{by}   {psnr(img[mask][:, :3], dec[mask][:, :3]):6.2f}  {psnr(img[..., 3], dec[..., 3]):7.2f}'
                      f'  {d[..., :3].max():10d}  {d[..., 3].max():8d}')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--check', action='store_true', help='encode into a temporary folder and compare with assets/compressed')
    ap.add_argument('--measure', action='store_true', help='PSNR per texture and block size')
    args = ap.parse_args()
    if args.measure:
        measure()
        return
    if args.check:
        with tempfile.TemporaryDirectory() as tmp:
            files = write_all(tmp)
            bad = []
            for f in files:
                a = open(os.path.join(tmp, f), 'rb').read()
                path = os.path.join(OUT, f)
                b = open(path, 'rb').read() if os.path.exists(path) else b''
                print(f'{f:14s} {hashlib.sha256(a).hexdigest()[:16]}  {"same" if a == b else "DIFFERENT"}')
                if a != b:
                    bad.append(f)
            sys.exit(1 if bad else 0)
    for f in write_all(OUT):
        print(os.path.join('assets', 'compressed', f), os.path.getsize(os.path.join(OUT, f)))


if __name__ == '__main__':
    main()
