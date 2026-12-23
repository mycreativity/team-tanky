#!/usr/bin/env python3
"""The phone icon (#474): every size of it, from the two pictures in art/store/img.

    python3 tools/images/app_icon.py      (needs Pillow and numpy; then app/scripts/make-icons.py and make-ios-icons.py)

appicon-1.png is the square icon (a phone or a store rounds its corners). raw/appicon-wide.png has more sky: it makes the icon that a
launcher cuts to any shape. The tank is too wide in it for a round mask, so it is set smaller and its flat edges run on.
The mark in the game (assets/ui/mark.svg), the favicon and icon.svg stay the silhouette (art/brand-v2/make_game_marks.py).
"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
ART, ICONS = ROOT / 'art/store/img', ROOT / 'assets/icons'
DP = 10                       # pixels per dp of the adaptive icon's layer of 108 dp
SIDE, CENTRE_Y = 64, 42       # the picture's size and the height of its middle in that layer, in dp: the tank fills the circle of 72 dp

square = Image.open(ART / 'appicon-1.png').convert('RGB')
wide = Image.open(ART / 'raw/appicon-wide.png').convert('RGB').resize((SIDE * DP, SIDE * DP), Image.LANCZOS)
left, top = (108 - SIDE) * DP // 2, CENTRE_Y * DP - SIDE * DP // 2
layer = Image.fromarray(np.pad(np.array(wide), ((top, 108 * DP - top - SIDE * DP), (left, left), (0, 0)), mode='edge'))
layer.save(ART / 'appicon-adaptive.png', optimize=True)

def out(im, size, path, mode='RGB'): im.convert(mode).resize((size, size), Image.LANCZOS).save(path, optimize=True)

out(square, 192, ICONS / 'icon-192.png')
out(square, 512, ICONS / 'icon-512.png')
out(square, 180, ICONS / 'apple-touch-icon.png')
m = 10 * DP                   # a web icon shows a circle of 80 % at least: 88 of the 108 dp
out(layer.crop((m, m, 108 * DP - m, 108 * DP - m)), 512, ICONS / 'icon-maskable-512.png')
print('icons written; now app/scripts/make-icons.py and app/scripts/make-ios-icons.py')
