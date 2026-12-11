#!/usr/bin/env python3
"""App icon and launch image for the iOS app, from the game's web icon.

  python3 app/scripts/make-ios-icons.py      (needs Pillow; run again when assets/icons/ changes)

iOS wants one 1024 px opaque square in the asset catalog and rounds the corners itself, so the
icon is assets/icons/icon.svg drawn full bleed: its gradient over the whole square (no rounded
corners), the yellow octagon and the tank cut to it. The SVG uses only a vertical gradient, a
polygon and a path of straight lines, so Pillow draws it directly, at 4x and then scaled down.
The launch image is the maskable badge on the game's background colour, as on Android
(make-icons.py).
"""
import re
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
ICONS = ROOT / 'assets/icons'
CATALOG = ROOT / 'app/ios/App/App/Assets.xcassets'
SIZE = 1024
SUPERSAMPLE = 4
SPLASH_BG = '#101112'   # manifest.webmanifest background_color

svg = (ICONS / 'icon.svg').read_text()
view = float(re.search(r'viewBox="0 0 ([\d.]+) ', svg).group(1))
top, bottom = re.findall(r'<stop offset="[\d.]+" stop-color="(#[0-9a-fA-F]{6})"', svg)
octagon = re.search(r'<polygon points="([^"]+)" fill="(#[0-9a-fA-F]{6})"', svg)
tank = re.search(r'fill="(#[0-9a-fA-F]{6})" d="([^"]+)"', svg)

big = SIZE * SUPERSAMPLE
k = big / view


def rgb(hex_colour):
    return tuple(int(hex_colour[i:i + 2], 16) for i in (1, 3, 5))


def points(text):
    nums = [float(n) for n in re.findall(r'-?[\d.]+', text)]
    return [(nums[i] * k, nums[i + 1] * k) for i in range(0, len(nums), 2)]


assert re.fullmatch(r'M[\d.L\s]+Z', tank.group(2)), 'the tank path is no longer straight lines only'

a, b = rgb(top), rgb(bottom)
icon = Image.new('RGB', (big, big))
draw = ImageDraw.Draw(icon)
for y in range(big):
    t = y / (big - 1)
    draw.line([(0, y), (big, y)], fill=tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3)))

badge = points(octagon.group(1))
draw.polygon(badge, fill=rgb(octagon.group(2)))
clip = Image.new('L', (big, big), 0)
ImageDraw.Draw(clip).polygon(badge, fill=255)
shape = Image.new('L', (big, big), 0)
ImageDraw.Draw(shape).polygon(points(tank.group(2)), fill=255)
icon.paste(Image.new('RGB', (big, big), rgb(tank.group(1))), (0, 0), Image.composite(shape, clip, clip))

icon = icon.resize((SIZE, SIZE), Image.LANCZOS)
icon.save(CATALOG / 'AppIcon.appiconset/AppIcon-512@2x.png')

maskable = Image.open(ICONS / 'icon-maskable-512.png').convert('RGBA')
for splash in sorted((CATALOG / 'Splash.imageset').glob('splash-*.png')):
    w, h = Image.open(splash).size
    out = Image.new('RGB', (w, h), SPLASH_BG)
    side = round(min(w, h) * 0.2)
    mark = maskable.resize((side, side), Image.LANCZOS)
    out.paste(mark, ((w - side) // 2, (h - side) // 2), mark)
    out.save(splash)

print('app icon and launch images written under', CATALOG.relative_to(ROOT))
