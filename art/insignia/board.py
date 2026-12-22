"""A board of insignia on camos (#329): per insignia the patch (sewn on, menus) and the stencil (painted on, the tank).

    python3 art/insignia/board.py <out.jpg> <id> ...   (reads img/patch-<n>.png, img/stencil-<n>.png)"""
import json, os, sys
from PIL import Image, ImageChops, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
T, PAD = 200, 24
CAMOS = [1, 2, 6, 7]  # woodland, desert, night, rust


def place(tile, ins, mode):
    ins = ins.copy(); ins.thumbnail((T - 2 * PAD, T - 2 * PAD), Image.LANCZOS)
    x, y = (T - ins.width) // 2, (T - ins.height) // 2
    if mode == 'stencil':
        under = tile.crop((x, y, x + ins.width, y + ins.height)).convert('L').point(lambda v: int(205 + v * 50 / 255))
        rgb = ImageChops.multiply(ins.convert('RGB'), Image.merge('RGB', (under,) * 3))
        ins = Image.merge('RGBA', (*rgb.split(), ins.getchannel('A')))
    else:
        sh = Image.new('RGBA', ins.size, (0, 0, 0, 0)); sh.putalpha(ins.getchannel('A').point(lambda v: v * 0.55))
        tile.alpha_composite(sh.filter(ImageFilter.GaussianBlur(4)), (x + 3, y + 5))
    tile.alpha_composite(ins, (x, y))


PILOT = sys.argv[1][2:] if sys.argv[1].startswith('--') else None; args = sys.argv[2:] if PILOT else sys.argv[1:]
out, ids = args[0], args[1:]
num = {o['id']: o['n'] for o in json.load(open(os.path.join(HERE, 'insignia.json')))}
camos = [Image.open(os.path.join(ROOT, 'assets', 'ui', 'journey', f'camo-{c}.webp')).convert('RGBA').resize((T * 3, T * 3)) for c in CAMOS]
board = Image.new('RGBA', (len(ids) * T, 2 * len(CAMOS) * T + 12), (24, 26, 28, 255))
for col, i in enumerate(ids):
    for half, mode in enumerate(['patch', 'stencil']):
        pic = Image.open(os.path.join(HERE, 'img', *((PILOT, f'{mode}-{i}.png') if PILOT else (f'{mode}-{num[i]}.png',)))).convert('RGBA')
        for r, camo in enumerate(camos):
            k = col * 7 + r * 13
            tile = camo.crop((k % (2 * T), (k * 3) % (2 * T), k % (2 * T) + T, (k * 3) % (2 * T) + T))
            place(tile, pic, mode)
            board.alpha_composite(tile, (col * T, (half * len(CAMOS) + r) * T + half * 12))
board.convert('RGB').save(out, quality=88)
