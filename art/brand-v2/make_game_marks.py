"""Writes the game's mark and app icons (issue #105) from the B mark in lib/skin.mjs: the traced silhouette of app icon
concept 2 in black on a hazard-yellow tile with small chamfers. Run from the repository root: python3 art/brand-v2/make_game_marks.py"""
import re, math
from PIL import Image, ImageDraw

src = open('art/brand-v2/lib/skin.mjs').read()
SIL = re.search(r"const SIL = '([^']+)'", src).group(1)
pts = [tuple(map(float, p.split())) for p in SIL.strip('MZ').split('L')]
YELLOW, INK, TOP, BOT = '#f5c400', '#121212', (51, 55, 60), (27, 29, 32)
TX, TY, CH = 4, 17, 3.5  # the silhouette's offset on the 64 grid, the tile's chamfer (as in mark())

def tile_poly(x, y, s, c):
    return [(x + c, y), (x + s - c, y), (x + s, y + c), (x + s, y + s - c), (x + s - c, y + s), (x + c, y + s), (x, y + s - c), (x, y + c)]

def svg_mark(x=0, y=0, s=64):
    k = s / 64
    tile = ' '.join(f'{a:.2f},{b:.2f}' for a, b in tile_poly(x, y, s, max(1.5, CH * k)))
    d = 'M' + 'L'.join(f'{x + (px + TX) * k:.2f} {y + (py + TY) * k:.2f}' for px, py in pts) + 'Z'
    # the tank runs off the tile's right edge (the turret is cropped, as in the concept): clip it to the tile
    return f'<clipPath id="t"><polygon points="{tile}"/></clipPath><polygon points="{tile}" fill="{YELLOW}"/><path clip-path="url(#t)" fill="{INK}" d="{d}"/>'

open('assets/ui/mark.svg', 'w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><title>Team Tanky</title>{svg_mark()}</svg>\n')
open('assets/icons/icon.svg', 'w').write(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="180" height="180"><title>Team Tanky</title>'
    '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#33373c"/><stop offset="1" stop-color="#1b1d20"/></linearGradient></defs>'
    f'<rect width="180" height="180" rx="40" fill="url(#g)"/>{svg_mark(22, 22, 136)}</svg>\n')

def raster(size, *, bg=True, scale=0.76, rounded=False, alpha=True):
    S = 4  # supersampling
    W = size * S
    im = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    if bg:
        g = Image.new('RGBA', (1, W))
        for yy in range(W):
            t = yy / (W - 1)
            g.putpixel((0, yy), tuple(round(TOP[i] + (BOT[i] - TOP[i]) * t) for i in range(3)) + (255,))
        g = g.resize((W, W))
        if rounded:
            m = Image.new('L', (W, W), 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, W - 1, W - 1], radius=W * 40 / 180, fill=255)
            im.paste(g, (0, 0), m)
        else:
            im = g
    s = W * scale; o = (W - s) / 2; k = s / 64
    tile = tile_poly(o, o, s, max(1.5 * S, CH * k))
    m = Image.new('L', (W, W), 0); ImageDraw.Draw(m).polygon(tile, fill=255)
    tank = Image.new('L', (W, W), 0); ImageDraw.Draw(tank).polygon([(o + (px + TX) * k, o + (py + TY) * k) for px, py in pts], fill=255)
    layer = Image.new('RGBA', (W, W), YELLOW); im.paste(layer, (0, 0), m)
    inkm = Image.fromarray(__import__('numpy').minimum(__import__('numpy').array(m), __import__('numpy').array(tank)))
    im.paste(Image.new('RGBA', (W, W), INK), (0, 0), inkm)
    im = im.resize((size, size), Image.LANCZOS)
    return im if alpha else im.convert('RGB')

raster(192).save('assets/icons/icon-192.png', optimize=True)
raster(512).save('assets/icons/icon-512.png', optimize=True)
raster(512, scale=0.6).save('assets/icons/icon-maskable-512.png', optimize=True)  # the safe zone: a circle of 80 %
raster(180, alpha=False).save('assets/icons/apple-touch-icon.png', optimize=True)
raster(32, bg=False, scale=1).save('assets/icons/favicon-32.png', optimize=True)
raster(512, rounded=True).save('art/brand-v2/out/app-icon-preview.png')
print('ok')
