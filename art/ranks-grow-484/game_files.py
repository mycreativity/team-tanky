#!/usr/bin/env python3
"""The game's files of the growing rank figure (#484), out of img/final (final.py), art/commander-grows-484 and art/living-items-484:

    python3 art/ranks-grow-484/game_files.py

  assets/ui/journey/figure-<rank>-<2..4>.webp     the looks of the first six ranks; look 1 is figure-<rank>.webp, which stays as it is (tools/images/journey_assets.py)
  assets/ui/journey/portrait-<rank>-<2..4>.webp   their heads, see-through round them: the screen has the ground (ui.css .rf-ground)
  assets/ui/journey/fire/*.webp                   the fire, the smoke, the blast and the sparks, shared by all figures
  src/journey/data/rank_looks.js                  the numbers between `// places` and `// end of places`

Sizes: 2.2 file px for each px of the hangar, where the figure is largest. The numbers follow art/brand-v2/rank_figure_484.md. Needs Pillow with webp.
"""
import json, os, random, re, sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
sys.path.insert(0, os.path.join(ROOT, 'tools', 'images'))
from rank_pictures import W, SLIM, WIDEST, cut

OUT, FINAL = os.path.join(ROOT, 'assets', 'ui', 'journey'), os.path.join(HERE, 'img', 'final')
RANKS = ('rookie', 'gunner', 'corporal', 'sergeant', 'demolisher', 'marine')
LOOKS = json.load(open(os.path.join(FINAL, 'looks.json')))
D, SHARP, BOOST = 372, 2.2, {4: 1.03}   # px from the eyes to the foot of the picture in the hangar; look 4 stands a little larger
total = 0


def save(im, name, q=72):
    global total
    p = os.path.join(OUT, name + '.webp')
    os.makedirs(os.path.dirname(p), exist_ok=True)
    im.save(p, 'WEBP', quality=q, alpha_quality=75, method=6)
    total += os.path.getsize(p)
    print(f'{name:26} {im.width:5} x {im.height:<5} {os.path.getsize(p) / 1000:7.1f} KB')


def fit(im, w, h):
    return im.convert('RGBa').resize((round(w), round(h)), Image.LANCZOS).convert('RGBA')   # weighted by alpha: no dark rim


# ---- the figures, their heads, and where they stand. `reach`: how far the picture reaches round a height, left and right of the face, in px of the source
def reach(im, cx, y, near):
    y, near = round(y), round(near)
    box = im.getchannel('A').crop((0, max(0, y - near), im.width, max(1, min(im.height, y + near)))).point(lambda v: 255 if v > 128 else 0).getbbox() or (0, 0, im.width, 0)
    return cx - box[0], box[2] - cx


def push(im, m, s, eyes, floor):
    """The fire's halves move out so far that they stand beside the figure (rank_figure_484.md, 9)."""
    return [round(min(95, max(0, e * s - 72))) for e in reach(im, m['cx'], m['eyes'] + (floor - 25 - eyes) / s, 20 / s)]


places = {}
for rank in RANKS:
    rows = []
    for n in (1, 2, 3, 4):
        m = LOOKS[rank][f'look{n}']
        unit = m['h'] - m['eyes']     # every number is a share of this: from the eyes to the foot
        if n == 1:                    # today's file: the picture in the middle of a canvas of 610 (rank_pictures.py figure)
            im = cut(rank)
            wide = W / min(W / im.width, SLIM)
            rows.append([m['h'], [wide, m['h'], m['cx'] + (wide - im.width) / 2, m['eyes']], None, None])
        else:
            im = Image.open(os.path.join(FINAL, f'{rank}-{n}.png')).convert('RGBA')
            assert im.size == (m['w'], m['h']), (rank, n)
            k = SHARP * D * BOOST.get(n, 1) / unit
            save(fit(im, im.width * k, im.height * k), f'figure-{rank}-{n}')
            side = round(.27 * unit)
            top, left = m['eyes'] - round(side * .45), m['cx'] - side // 2
            save(fit(im.crop((left, top, left + side, top + side)), 168, 168), f'portrait-{rank}-{n}')
            s, feet = D * BOOST.get(n, 1) / unit, (rank, n) == ('gunner', 4)
            fire = []
            for h in (390, 375):      # the hangar at 844 and at 667
                q = 336 / m['h'] if feet else s
                fire += push(im, m, q, h - 336 + m['eyes'] * q if feet else 93, h - 45)
            for h, d, ey, q4 in ((390, 356, 72, .21), (375, 340, 68, .206)):    # versus: the outer side only
                q = q4 if feet else d * BOOST.get(n, 1) / unit
                fire.append(push(im, m, q, m['eyes'] * q if feet else ey, h - 48)[0])
            rows.append([m['h'], [m['w'], m['h'], m['cx'], m['eyes']], m['patch'], fire])
    out = []
    for h, box, patch, fire in rows:
        unit = h - box[3]
        out.append('{ box: [%s]%s }' % (', '.join(f'{v / unit:.4f}' for v in box), f", patch: [{', '.join(f'{v / unit:.4f}' for v in patch)}], fire: {fire}" if patch else ''))
    places[rank] = '  %s: [\n    %s,\n  ],' % (rank, ',\n    '.join(out))
data = os.path.join(ROOT, 'src', 'journey', 'data', 'rank_looks.js')
src = open(data, encoding='utf-8').read()
src = re.sub(r'(// places[^\n]*\n)[\s\S]*?(// end of places)', lambda k: k[1] + 'const PLACES = {\n' + '\n'.join(places.values()) + '\n};\n' + k[2], src)
open(data, 'w', encoding='utf-8').write(src)

# ---- the fire: rank_figure_484.py fire(), in parts that move. One side, for the right of a figure; the left is its mirror picture.
rnd = random.Random(484)
sheet = lambda p: Image.open(os.path.join(ROOT, 'art', p)).convert('RGBA')
flames, puff, boom = sheet('commander-grows-484/img/web/flames.webp'), sheet('commander-grows-484/img/web/smoke.webp'), sheet('living-items-484/img/web/boom.webp')
HOT, COLD = ('#ff7a1a', '#ffb347', '#c8390c'), ('#a8320c', '#7a2408', '#d8601a')


def dots(w, h, k, many):
    """Embers with a soft light round them: `many` yields (x, y, r, colour)."""
    im = Image.new('RGBA', (w * k, h * k))
    d = ImageDraw.Draw(im)
    for x, y, r, col in many: d.ellipse(((x - r) * k, (y - r) * k, (x + r) * k, (y + r) * k), fill=col)
    out = im.filter(ImageFilter.GaussianBlur(3 * k))
    out.alpha_composite(im)
    return out


def smoke(w, h, k, puffs, alpha):
    im = Image.new('RGBA', (w * k, h * k))
    for x, y, s in puffs:
        p = puff.resize((round(s * k), round(s * k)), Image.LANCZOS)
        p.putalpha(p.getchannel('A').point(lambda v: min(255, round(v * alpha))))
        layer = Image.new('RGBA', im.size)
        layer.paste(p, (round((x - s / 2) * k), round((y - s / 2) * k)))
        im.alpha_composite(layer)
    return im


# flames: 8 frames beside each other, 90 x 60 px each at 2x; three flames of 32, 50 and 37 px high, each in a frame of its own
FW, FH, K, N = 90, 60, 2, 8
cell = (flames.width // 6, flames.height // 2)
soft = Image.new('L', cell)
ImageDraw.Draw(soft).ellipse((cell[0] * .04, cell[1] * .12, cell[0] * .96, cell[1] * 1.25), fill=255)
soft = soft.filter(ImageFilter.GaussianBlur(5))
strip = Image.new('RGBA', (FW * K * N, FH * K))
for f in range(N):
    for x, h, at in ((22, 40, 0), (44, 54, 5), (66, 31, 2), (80, 21, 7)):
        i = (f * 12 // N + at) % 12
        c = flames.crop((i % 6 * cell[0], i // 6 * cell[1], i % 6 * cell[0] + cell[0], i // 6 * cell[1] + cell[1]))
        c.putalpha(ImageChops.multiply(c.getchannel('A'), soft).point(lambda v: round(v * .86)))
        w = h * .74
        c = c.resize((round(w * K), round(h * K)), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.2))
        layer = Image.new('RGBA', (FW * K, FH * K))
        layer.paste(c, (round((x - w / 2) * K), round((FH - h) * K)))
        strip.alpha_composite(layer, (f * FW * K, 0))
foot = Image.new('L', strip.size, 255)   # no hard edge where they stand
for y in range(16): ImageDraw.Draw(foot).line((0, foot.height - 1 - y, foot.width, foot.height - 1 - y), fill=round(255 * y / 16))
strip.putalpha(ImageChops.multiply(strip.getchannel('A'), foot))
save(strip, 'fire/flames', 70)
save(dots(110, 28, 2, [(rnd.uniform(8, 102), 14 + rnd.uniform(-4, 9), rnd.uniform(.8, 2.4), rnd.choice(HOT)) for _ in range(23)]), 'fire/bed', 70)
save(dots(100, 190, 2, [(rnd.uniform(8, 92), rnd.uniform(6, 184), rnd.uniform(.7, 2), rnd.choice(('#ff8a20', '#ffc35a'))) for _ in range(17)]), 'fire/rise', 70)
save(smoke(170, 190, 1, [(rnd.uniform(56, 114), rnd.uniform(56, 134), rnd.uniform(70, 105)) for _ in range(5)], 1.5), 'fire/smoke', 70)
low = smoke(130, 130, 2, [(rnd.uniform(38, 92), rnd.uniform(40, 88), rnd.uniform(46, 70)) for _ in range(2)], 1.25)
low.alpha_composite(dots(130, 130, 2, [(rnd.uniform(12, 108), 112 + rnd.uniform(-4, 9), rnd.uniform(.8, 2.4), rnd.choice(COLD)) for _ in range(11)] + [(rnd.uniform(14, 100), rnd.uniform(44, 104), rnd.uniform(.7, 2), rnd.choice(('#ff8a20', '#ffc35a'))) for _ in range(3)]))
save(low, 'fire/low', 70)
# the blast: two pictures of it that grow over each other; and a burst of sparks
c = boom.width // 6
for name, i in (('early', 2), ('late', 5)):
    save(boom.crop((i % 6 * c, i // 6 * c, i % 6 * c + c, i // 6 * c + c)).resize((c * 4, c * 4), Image.BICUBIC), f'fire/blast-{name}', 60)
import math
rnd, burst = random.Random(7), Image.new('RGBA', (720, 720))
d = ImageDraw.Draw(burst)
for _ in range(60):
    a, v = rnd.uniform(0, 6.283), rnd.uniform(.35, 1) * 165
    x, y, s = 180 + math.cos(a) * v, 180 + math.sin(a) * v * .9, rnd.uniform(1, 2.6)
    d.line(((x - math.cos(a) * s * 4) * 2, (y - math.sin(a) * s * 4) * 2, x * 2, y * 2), fill='#ffb347', width=round(s * 2))
burst.alpha_composite(burst.filter(ImageFilter.GaussianBlur(6)))
save(burst.resize((540, 540), Image.LANCZOS), 'fire/sparks', 70)
print(f'together {total / 1e6:.2f} MB')
