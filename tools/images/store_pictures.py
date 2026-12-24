#!/usr/bin/env python3
"""The pictures of the Play Store listing (#478): the icon, the feature graphic and the screenshots with a line above them, in English and Dutch.

    python3 tools/images/store_pictures.py      (needs Pillow)

Reads art/store/src (pictures of the game: tools/film/store_scenes.js and tools/screenshot.mjs; the commands are on the wiki page Art-Play-Store) and writes art/store/play.
Google's sizes (support.google.com/googleplay/android-developer/answer/9866151): icon 512 PNG of 1 MB at most, feature graphic 1024 x 500 without
transparency, phone 16:9 from 1920 x 1080 (2 to 8), tablets 16:9 from 1080 px (at least 4). No "best", "new", "free", no call to install.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
SRC, OUT, FONT = ROOT / 'art/store/src', ROOT / 'art/store/play', ROOT / 'art/brand-v2/fonts/BigShouldersDisplay-VF.ttf'
YELLOW, LIGHT, DARK = '#F5C400', '#F4EFE4', '#101112'
# the white words, then the yellow ones
LINES = {
    'en-US': {'clash': ('Ten minutes.', 'One valley.'), 'siege': ('Take their HQ', 'before they take yours'), 'base': ('Build your base,', 'pick your army'),
              'hangar': ('Your units,', 'your hangar'), 'camo': ('70 camos.', 'Make it yours'), 'barrage': ('Let the', 'big guns talk'),
              'versus': ('You against', 'their best plan'), 'ranks': ('From Rookie', 'to General')},
    'nl-NL': {'clash': ('Tien minuten.', 'Eén vallei.'), 'siege': ('Pak hun HQ', 'voor ze dat van jou pakken'), 'base': ('Bouw je basis,', 'kies je leger'),
              'hangar': ('Jouw units,', 'jouw hangar'), 'camo': ("70 camo's.", 'Maak het van jou'), 'barrage': ('Laat het', 'zware geschut spreken'),
              'versus': ('Jij tegen', 'hun beste plan'), 'ranks': ('Van Rookie', 'tot General')},
}
PHONE = ['clash', 'siege', 'base', 'hangar', 'camo', 'barrage', 'versus', 'ranks']
TABLET = ['clash', 'siege', 'base', 'hangar', 'camo', 'barrage']


def font(size, weight=800):
    f = ImageFont.truetype(str(FONT), size)
    f.set_variation_by_axes([weight])
    return f


def two(draw, xy, words, f, gap):
    """White words and yellow ones on one line, from xy (left, middle); returns the width."""
    x = xy[0]
    for s, colour in zip(words, (LIGHT, YELLOW)):
        if draw is not None: draw.text((x, xy[1]), s.upper(), font=f, fill=colour, anchor='lm')
        x += f.getlength(s.upper()) + gap
    return x - gap - xy[0]


def chamfer(size, c):
    w, h = size
    m = Image.new('L', (w * 2, h * 2), 0)
    ImageDraw.Draw(m).polygon([(2 * a, 2 * b) for a, b in [(c, 0), (w - c, 0), (w, c), (w, h - c), (w - c, h), (c, h), (0, h - c), (0, c)]], fill=255)
    return m.resize(size, Image.LANCZOS)


def card(src, words, out):
    shot = Image.open(src).convert('RGB')
    W, H = shot.size
    k = H / 1080
    back = shot.resize((W // 8, H // 8)).filter(ImageFilter.GaussianBlur(14)).resize((W, H))
    page = Image.blend(back, Image.new('RGB', (W, H), DARK), 0.72)
    d = ImageDraw.Draw(page)
    f = font(round(92 * k))
    width = two(None, (0, 0), words, f, 24 * k)
    two(d, ((W - width) / 2, 72 * k), words, f, 24 * k)
    s = 0.858
    small = shot.resize((round(W * s), round(H * s)), Image.LANCZOS)
    x, y, b = (W - small.width) // 2, round(H - small.height - 18 * k), round(4 * k)
    edge = (small.width + 2 * b, small.height + 2 * b)
    page.paste(Image.new('RGB', edge, YELLOW), (x - b, y - b), chamfer(edge, round(26 * k)))
    page.paste(small, (x, y), chamfer(small.size, round(24 * k)))
    out.parent.mkdir(parents=True, exist_ok=True)
    page.save(out, quality=92)


def feature(out):
    art = Image.open(ROOT / 'assets/ui/keyart/forged.jpg').convert('RGB')
    art = art.resize((round(art.width * 500 / art.height), 500), Image.LANCZOS)
    art = art.crop((art.width - 1024 - 48, 0, art.width - 48, 500))
    shade = Image.new('L', (1024, 1))
    for x in range(1024): shade.putpixel((x, 0), round(225 * max(0, 1 - x / 640) ** 0.8))
    art.paste(Image.new('RGB', art.size, DARK), (0, 0), shade.resize(art.size))
    d = ImageDraw.Draw(art)
    f = font(104, 900)
    d.text((60, 182), 'WOLFRAM', font=f, fill=LIGHT, anchor='lm')
    d.text((60, 280), 'VALLEY', font=f, fill=YELLOW, anchor='lm')
    d.text((63, 352), 'STEEL, SMOKE AND ONE VALLEY', font=font(27, 700), fill=LIGHT, anchor='lm')
    art.save(out)


OUT.mkdir(parents=True, exist_ok=True)
Image.open(ROOT / 'art/store/img/appicon-1.png').convert('RGBA').resize((512, 512), Image.LANCZOS).save(OUT / 'icon-512.png', optimize=True)
feature(OUT / 'feature-graphic-1024x500.png')
for lang, lines in LINES.items():
    for kind, names in (('phone', PHONE), ('tablet', TABLET)):
        for i, n in enumerate(names, 1): card(SRC / f'{kind}-{n}.jpg', lines[n], OUT / lang / f'{kind}-{i}-{n}.jpg')
print('written under', OUT.relative_to(ROOT))
