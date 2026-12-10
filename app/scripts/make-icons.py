#!/usr/bin/env python3
"""Launcher icons and splash screens for the Android app, from the game's web icons.

  python3 app/scripts/make-icons.py      (needs Pillow; run again when assets/icons/ changes)

Adaptive icon (API 26+): the foreground is icon-maskable-512.png scaled to 75 % of the 108 dp
layer, so its yellow badge fits the 66 dp safe circle of any launcher mask and its dark gradient
still covers the 72 dp that shows; the background is the gradient's middle colour. Legacy icons
(API 24-25): icon-512.png, square and cut to a circle. Splash: the badge on the game's
background colour (#101112).
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
RES = ROOT / 'app/android/app/src/main/res'
ICONS = ROOT / 'assets/icons'
DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
BACKGROUND = '#272A2E'  # the middle of the maskable icon's gradient
SPLASH_BG = '#101112'   # manifest.webmanifest background_color
FOREGROUND_SCALE = 0.75

maskable = Image.open(ICONS / 'icon-maskable-512.png').convert('RGBA')
square = Image.open(ICONS / 'icon-512.png').convert('RGBA')


def resized(im, size):
    return im.resize((size, size), Image.LANCZOS)


def circle(im):
    mask = Image.new('L', im.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, im.size[0] - 1, im.size[1] - 1), fill=255)
    out = Image.new('RGBA', im.size, (0, 0, 0, 0))
    out.paste(im, (0, 0), mask)
    return out


for name, k in DENSITIES.items():
    folder = RES / f'mipmap-{name}'
    layer = round(108 * k)
    fg = Image.new('RGBA', (layer, layer), (0, 0, 0, 0))
    inner = round(layer * FOREGROUND_SCALE)
    fg.paste(resized(maskable, inner), ((layer - inner) // 2, (layer - inner) // 2))
    fg.save(folder / 'ic_launcher_foreground.png')
    legacy = round(48 * k)
    resized(square, legacy).save(folder / 'ic_launcher.png')
    circle(resized(maskable, legacy)).save(folder / 'ic_launcher_round.png')

(RES / 'values/ic_launcher_background.xml').write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
    f'    <color name="ic_launcher_background">{BACKGROUND}</color>\n</resources>\n')

for splash in RES.glob('drawable*/splash.png'):
    w, h = Image.open(splash).size
    out = Image.new('RGB', (w, h), SPLASH_BG)
    badge = resized(maskable, round(min(w, h) * 0.4))
    out.paste(badge, ((w - badge.size[0]) // 2, (h - badge.size[1]) // 2), badge)
    out.save(splash)

print('icons and splash screens written under', RES.relative_to(ROOT))
