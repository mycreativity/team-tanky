"""The 15 rank pictures (#451): the figure and the portrait of a rank out of its cut final, art/brand-v2/img/ranks-final-*.png.

Used by journey_assets.py (the game's files) and art/brand-v2/rank_pictures_451.py (the design), so both show the same.

figure(rank)    RGBA, 610 wide: the hub draws every figure 209 px wide, so all stand on one width and nobody's gear reaches over the unit.
                A slim person is not blown up to that width (SLIM), so the heads stay about the same size; a wide one is drawn at most
                4.4 % slimmer (WIDEST), so that he still reaches the bottom of the hub on a phone of 430 px high.
portrait(rank)  RGB, 336 square: the head and shoulders on one even grey.
"""
import os

from PIL import Image

IMG = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'art', 'brand-v2', 'img')
W, SLIM, WIDEST = 610, 0.92, 0.543
GREY = (112, 116, 119)
# The ladder. rank: (final, the middle of the head in it, the portrait's size in it), in px of the cut final.
FINALS = {
    'rookie': ('rookie-3', 330, 380), 'gunner': ('gunner', 340, 390), 'corporal': ('corporal', 370, 380),
    'sergeant': ('sergeant', 356, 380), 'demolisher': ('demolisher', 364, 390), 'marine': ('marine-2', 390, 390),
    'commander': ('commander', 262, 380), 'lieutenant': ('lieutenant', 350, 390), 'ace': ('ace-2', 405, 390),
    'captain': ('captain', 335, 380), 'spy': ('spy', 306, 400), 'major': ('major', 286, 380),
    'colonel': ('colonel', 324, 400), 'brigadier': ('brigadier', 356, 380), 'general': ('general-2', 390, 430),
}
NEW = ('gunner', 'demolisher', 'ace', 'major', 'brigadier')  # not in the game before #452


def cut(rank):
    return Image.open(os.path.join(IMG, f'ranks-final-{FINALS[rank][0]}.png')).convert('RGBA')


def figure(rank):
    im = cut(rank)
    k = min(W / im.width, SLIM)
    w, h = round(im.width * k), max(round(im.height * k), round(W / WIDEST) if im.width * k > W - 1 else 0)
    im = im.convert('RGBa').resize((w, h), Image.LANCZOS).convert('RGBA')  # weighted by alpha: no dark rim
    out = Image.new('RGBA', (W, h))
    out.paste(im, ((W - w) // 2, 0))
    return out


def portrait(rank):
    im, (_, x, size) = cut(rank), FINALS[rank]
    out = Image.new('RGBA', (size, size), GREY + (255,))
    layer = Image.new('RGBA', (size, size))
    layer.paste(im, (size // 2 - x, size // 20))
    out.alpha_composite(layer)
    return out.convert('RGB').resize((336, 336), Image.LANCZOS)
