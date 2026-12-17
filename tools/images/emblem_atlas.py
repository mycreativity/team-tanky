"""The logos' emblem atlas (issue #111): assets/models/units/_shared/emblems.png from the cut emblem sheets in art/emblems.

    python3 tools/images/emblem_atlas.py

The emblems are generated art (art/emblems/prompts, the generate-images skill), cut from their sheets
(tools/images/cut_sheet.py) into art/emblems/img/emblem-<sheet>-<n>.jpg. Here each becomes a clean one-colour stencil:
thresholded, closed (gaps and spikes thinner than CLOSE of the emblem's size melt into the shape, so nothing thin is
left to vanish at a few pixels), specks dropped, fitted into its cell and anti-aliased by downsampling.

The atlas: COLS x ROWS cells of CELL px (src/ui/logos.js EMBLEMS order, row by row from the top left), opaque RGB, no
alpha (a premultiplying decoder, WebKit, would wipe RGB under alpha 0): R the emblem's ink, G its keyline area (the ink
grown by KEYLINE px: the shader draws the keyline colour where G is and R is not, so the logo reads on any camo), B 0.
MARGIN px round every cell stay empty, so linear filtering and the mips do not mix cells. Needs Pillow (as cut_sheet.py).
Deterministic for the same input files.
"""
import os

from PIL import Image, ImageChops, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ART = os.path.join(ROOT, 'art', 'emblems', 'img')
OUT = os.path.join(ROOT, 'assets', 'models', 'units', '_shared', 'emblems.png')
COLS, ROWS, CELL = 6, 4, 64
MARGIN, KEYLINE = 3, 5  # px of the cell; the keyline about 8 % of the cell, so it survives at a few pixels
WORK = 512  # the working size of one emblem before the downsample
CLOSE = 0.03  # share of WORK: white gaps and black spikes thinner than this melt (a closing, then an opening)
CLOSE_OF = {'anchor': 0.02, 'peak': 0.012, 'kraken': 0.05, 'wrench': 0.02}  # per emblem: the kraken's small suckers
# close, the anchor, the peak's snow-cap cut and the cog's teeth stay crisp. The anchor is the first sheet's (no chain):
# the chained anchor of sheet a turned to noise at the game's size

# src/ui/logos.js EMBLEMS, in order: (id, the cut file)
SOURCES = [
    ('anchor', 'emblem-1'), ('peak', 'emblem-c-5'), ('bolt', 'emblem-c-6'), ('wolf', 'emblem-a-2'),
    ('swords', 'emblem-c-7'), ('skull', 'emblem-a-3'), ('eagle', 'emblem-c-8'), ('wingstar', 'emblem-a-4'),
    ('dragon', 'emblem-a-5'), ('scorpion', 'emblem-a-6'), ('shark', 'emblem-a-7'), ('kraken', 'emblem-a-8'),
    ('phoenix', 'emblem-b-1'), ('cobra', 'emblem-b-2'), ('rhino', 'emblem-b-3'), ('bull', 'emblem-b-4'),
    ('owl', 'emblem-b-5'), ('raven', 'emblem-b-6'), ('wrench', 'emblem-b-7'), ('grenade', 'emblem-b-8'),
    ('ace', 'emblem-c-1'), ('crown', 'emblem-c-2'), ('mammoth', 'emblem-c-3'), ('claw', 'emblem-c-4'),
]


def _odd(n):
    n = max(3, int(round(n)))
    return n if n % 2 else n + 1


def stencil(path, close=CLOSE):
    """The emblem at `path` as a clean binary ink image (L, 255 ink), cropped to its ink, on a square of WORK px."""
    im = Image.open(path).convert('L')
    ink = im.point(lambda v: 255 if v < 128 else 0)
    box = ink.getbbox()
    ink = ink.crop(box)
    w, h = ink.size
    s = WORK / max(w, h) * 0.9
    ink = ink.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS).point(lambda v: 255 if v >= 128 else 0)
    sq = Image.new('L', (WORK, WORK), 0)
    sq.paste(ink, ((WORK - ink.size[0]) // 2, (WORK - ink.size[1]) // 2))
    k = _odd(close * WORK)
    sq = sq.filter(ImageFilter.MaxFilter(k)).filter(ImageFilter.MinFilter(k))  # close: thin white gaps fill
    sq = sq.filter(ImageFilter.MinFilter(k)).filter(ImageFilter.MaxFilter(k))  # open: thin black spikes and specks go
    return sq


def cell_image(ink):
    """(R ink, G keyline area) of one cell, CELL px, the ink inside MARGIN + KEYLINE."""
    inner = CELL - 2 * (MARGIN + KEYLINE)
    scale = WORK / inner
    pad = round(KEYLINE * scale)
    big = Image.new('L', (WORK + 2 * pad, WORK + 2 * pad), 0)
    big.paste(ink, (pad, pad))
    grown = big.filter(ImageFilter.MaxFilter(_odd(2 * pad)))
    out = []
    for layer in (big, grown):
        small = layer.resize((inner + 2 * KEYLINE, inner + 2 * KEYLINE), Image.BOX)
        c = Image.new('L', (CELL, CELL), 0)
        c.paste(small, (MARGIN, MARGIN))
        out.append(c)
    return out


def main():
    r = Image.new('L', (COLS * CELL, ROWS * CELL), 0)
    g = Image.new('L', (COLS * CELL, ROWS * CELL), 0)
    for i, (name, src) in enumerate(SOURCES):
        ink = stencil(os.path.join(ART, src + '.jpg'), CLOSE_OF.get(name, CLOSE))
        ci, cg = cell_image(ink)
        x, y = (i % COLS) * CELL, (i // COLS) * CELL
        r.paste(ci, (x, y))
        g.paste(ImageChops.lighter(cg, ci), (x, y))
    Image.merge('RGB', (r, g, Image.new('L', r.size, 0))).save(OUT, optimize=False)
    print('wrote', OUT, r.size, len(SOURCES), 'emblems')


if __name__ == '__main__':
    main()
