#!/usr/bin/env python3
"""Cuts the emotes' sheets (#503) into parts and packs them for the game.

    python3 art/emotes/cut.py            writes assets/ui/emotes/parts.webp and src/ui/emote_parts.js; prints every part's size

A steel part stands on magenta: that colour becomes transparent and is taken out of the edge. A glow (fire, flash, sparks, dust) stands on black: how bright it is
becomes how solid it is. Every part is drawn for a box of 84 px (100 units) at 3 pixels each: what the sharpest phone shows, and no more. Needs Pillow and numpy."""
import json, math, os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..', '..')
PX = 84 * 3 / 100 # pixels for one unit
A = [(6, 8, 414, 416), (430, 8, 836, 416), (850, 8, 1256, 416)]
B = [(8, 432, 414, 838), (430, 432, 836, 838), (850, 432, 1256, 838)]
# part: (sheet, cell, 'key' | 'glow', width in units, how much brighter: a glow more solid, steel lighter, so it stands out from the smoke at this size)
PARTS = {
    'skull': ('skull', A[0], 'key', 66), 'jaw': ('skull', A[1], 'key', 52), 'smoke': ('skull', A[2], 'key', 104),
    'eye': ('skull', B[0], 'glow', 27, 1.3), 'sparks': ('skull', B[1], 'glow', 60, 1.6), 'fire': ('skull', B[2], 'glow', 84, 1.4),
    'turret': ('salute', A[0], 'key', 54, 1.2), 'barrel': ('salute', A[1], 'key', 50, 1.2), 'plume': ('salute', A[2], 'key', 40),
    'flash': ('salute', (140, 470, 414, 780), 'glow', 44, 1.3), 'ring': ('salute', B[1], 'glow', 70, 1.2), 'embers': ('salute', B[2], 'glow', 56, 1.6),
    'front': ('locked', A[0], 'key', 88), 'side': ('locked', A[1], 'key', 88), 'muzzle': ('locked', (846, 8, 1262, 416), 'key', 84),
    'laser': ('locked', B[0], 'glow', 44, 1.2), 'glow': ('locked', B[1], 'glow', 74, 1.2), 'streak': ('locked', B[2], 'glow', 100, 1.4),
    'track': ('crushed', (10, 8, 630, 416), 'key', 84), 'wreck': ('crushed', (740, 8, 1240, 236), 'key', 72, 1.55), 'flat': ('crushed', (740, 270, 1250, 416), 'key', 78, 1.6),
    'dust': ('crushed', (10, 440, 624, 838), 'glow', 100, 1.5), 'impact': ('crushed', (640, 432, 936, 830), 'glow', 62, 1.4), 'plates': ('crushed', (956, 432, 1250, 838), 'glow', 56, 2.4),
}

def cut(sheet, box, how, bright=1.0):
    a = np.asarray(Image.open(os.path.join(HERE, 'img', 'raw', f'{sheet}.png')).convert('RGB').crop(box)).astype(float)
    if how == 'key':
        m = np.minimum(a[..., 0], a[..., 2]) - a[..., 1]
        alpha = 1 - np.clip((m - 24) / 190, 0, 1)
        rgb = (a - (1 - alpha[..., None]) * np.array([255., 0, 255.])) / np.maximum(alpha[..., None], .02)
        spill = np.clip(np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1] - 6, 0, None) # what is still pink at the edge
        rgb[..., 0] -= spill; rgb[..., 2] -= spill
        alpha = np.clip((alpha - .12) / .8, 0, 1)
        rgb = 255 * (np.clip(rgb, 0, 255) / 255) ** (1 / bright)
    else:
        top = a.max(axis=2)
        alpha = np.clip((top - 9) / 246 * bright, 0, 1)
        rgb = a / np.maximum(top[..., None], 1) * np.clip(top[..., None] / np.maximum(alpha[..., None], .02), 0, 255)
    im = np.dstack([np.clip(rgb, 0, 255), alpha * 255]).astype(np.uint8)
    solid = alpha > .04
    # stray specks of one or two pixels do not count for the size
    ys, xs = np.where(solid.sum(1) > 2)[0], np.where(solid.sum(0) > 2)[0]
    return Image.fromarray(im[ys[0]:ys[-1] + 1, xs[0]:xs[-1] + 1], 'RGBA')

def small(im, w, h): # with the colour weighed by how solid it is, so no dark edge comes
    a = np.asarray(im).astype(float); al = a[..., 3:] / 255
    pre = Image.fromarray(np.dstack([a[..., :3] * al, a[..., 3:]]).clip(0, 255).astype(np.uint8), 'RGBA')
    chans = [c.resize((w, h), Image.LANCZOS) for c in pre.split()]
    p = np.dstack([np.asarray(c) for c in chans]).astype(float)
    p[..., :3] = p[..., :3] / np.maximum(p[..., 3:] / 255, 1 / 255)
    return Image.fromarray(p.clip(0, 255).astype(np.uint8), 'RGBA')

made = {}
for name, (sheet, box, how, units, *more) in PARTS.items():
    im = cut(sheet, box, how, *more)
    if name == 'track': # the sheet cuts the hull off straight: it fades there
        a = np.asarray(im).copy(); n = im.width // 4; a[:, :n, 3] = a[:, :n, 3] * np.linspace(0, 1, n) ** 1.5; im = Image.fromarray(a, 'RGBA')
    w = round(units * PX)
    made[name] = small(im, w, round(im.height * w / im.width))

WIDTH, x, y, row, rects = 1024, 0, 0, 0, {}
for name in sorted(made, key=lambda n: -made[n].height): # rows, the highest parts first; 2 px between two
    w, h = made[name].size
    if x + w > WIDTH: x, y, row = 0, y + row + 2, 0
    rects[name] = [x, y, w, h]; x += w + 2; row = max(row, h)
sheet = Image.new('RGBA', (WIDTH, y + row))
for name, (x, y, _, _) in rects.items(): sheet.paste(made[name], (x, y))
out = os.path.join(ROOT, 'assets', 'ui', 'emotes'); os.makedirs(out, exist_ok=True)
sheet.save(os.path.join(out, 'parts.webp'), quality=78, method=6, alpha_quality=85)
with open(os.path.join(ROOT, 'src', 'ui', 'emote_parts.js'), 'w') as f:
    f.write('// Written by art/emotes/cut.py (#503); do not change it by hand. Where every part of the emotes stands in assets/ui/emotes/parts.webp: [x, y, width, height] in pixels.\n')
    f.write('// SCALE pixels are one unit; an emote is a box of 100 units.\n')
    f.write(f'export const SCALE = {PX};\nexport const PARTS = {{\n' + ''.join(f'  {n}: {json.dumps(rects[n])},\n' for n in PARTS) + '};\n')
print(sheet.size, os.path.getsize(os.path.join(out, 'parts.webp')), 'bytes'); print(json.dumps(rects))
