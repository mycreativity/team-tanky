"""The insignia's atlas (#275, #330): assets/models/units/_shared/stickers.webp from the painted stencils in art/insignia/img.

    python3 tools/images/sticker_atlas.py

A player's look puts its insignia on every unit (src/render/tank_view.js): in full colour on the logo plates that face up (the
roof, the deck) and on the buildings' flags, and as a one-colour mark on the small plates on the sides. This atlas holds both, in
the emblem atlas's cell size and margin (src/ui/logos.js EMBLEM_CELL, EMBLEM_MARGIN; tools/images/emblem_atlas.py), so the shader
samples it as it samples the emblems:

  COLS x ROWS cells of CELL px, row by row from the top left; cell n - 1 is stencil-<n>.png (src/journey/data/looks.js `file`):
  - the upper half, cells 0 to 119 (118 in use; at 120 the grid needs a row more, in both halves): the stencil in full colour, RGBA (straight alpha). Under alpha 0 the colour of the nearest edge
    is carried outward, so filtering and the mips give no dark fringe where a decoder keeps it (WebKit premultiplies and loses it:
    the shader cuts at alpha 0.5, so only the anti-aliased edge is a little darker there).
  - the lower half, from cell 120: the one-colour mark in the emblem atlas's code, opaque (alpha 255): R the ink, G the keyline area.
    The ink is the light part of the stencil inside its silhouette (BORDER: a stencil has no die-cut border to take off), so its drawing stays (a wolf
    keeps its eyes and teeth); a sticker whose light part is small (a red star) keeps all but its dark lines, and one that is dark
    all over (the raven) its whole silhouette. The keyline is the whole silhouette. The shader draws the ink in the sticker ink colour over the
    keyline colour.
Never writes in art/. Needs Pillow. Deterministic for the same input files.
"""
import os

from PIL import Image, ImageChops, ImageFilter, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ART = os.path.join(ROOT, 'art', 'insignia', 'img')
OUT = os.path.join(ROOT, 'assets', 'models', 'units', '_shared', 'stickers.webp')
COUNT = 118
COLS, ROWS, CELL, MARGIN = 10, 24, 64, 3  # = STICKER_GRID, EMBLEM_CELL, EMBLEM_MARGIN (src/ui/logos.js)
HALF = COLS * ROWS // 2  # the cell of the first mark
WORK = 512  # the working size of a sticker before the downsample
BORDER = 0.0  # share of WORK: a border taken off the silhouette for the one-colour ink; the stencils have no die-cut border
DARK, SHARE = 60, 0.25  # below DARK a line; the ink covers at least SHARE of the inside, else the next rule
KEYLINE = 0.018  # share of WORK: the keyline left round the ink where the ink meets the silhouette's edge


def _odd(n):
    n = max(3, int(round(n)))
    return n if n % 2 else n + 1


def square(path):
    """The sticker at `path` fitted into WORK x WORK (RGBA), its alpha's box centred and as large as the cell allows."""
    im = Image.open(path).convert('RGBA')
    box = im.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
    im = im.crop(box)
    w, h = im.size
    s = WORK / max(w, h)
    im = im.resize((max(1, round(w * s)), max(1, round(h * s))), Image.LANCZOS)
    sq = Image.new('RGBA', (WORK, WORK), (0, 0, 0, 0))
    sq.paste(im, ((WORK - im.size[0]) // 2, (WORK - im.size[1]) // 2))
    return sq


def bleed(cell):
    """The colour under alpha 0 taken from the nearest opaque texels, a few rings out (the alpha stays as it is)."""
    rgb, a = cell.convert('RGB'), cell.getchannel('A')
    solid = a.point(lambda v: 255 if v >= 128 else 0)
    out = Image.composite(rgb, Image.new('RGB', rgb.size, (0, 0, 0)), solid)
    have = solid
    for _ in range(6):
        grown = out.filter(ImageFilter.MaxFilter(3))
        ring = ImageChops.subtract(have.filter(ImageFilter.MaxFilter(3)), have)
        out = Image.composite(grown, out, ring)
        have = ImageChops.lighter(have, ring)
    out.putalpha(a)
    return out


def otsu(values):
    """The threshold (0..255) that splits `values` (a histogram of 256) into two groups best."""
    total = sum(values)
    s_all = sum(i * v for i, v in enumerate(values))
    best, best_t, w0, s0 = -1.0, 128, 0, 0.0
    for t in range(256):
        w0 += values[t]
        if w0 == 0 or w0 == total:
            continue
        s0 += t * values[t]
        m0, m1 = s0 / w0, (s_all - s0) / (total - w0)
        between = w0 * (total - w0) * (m0 - m1) ** 2
        if between > best:
            best, best_t = between, t
    return best_t


def mono(sq):
    """(R ink, G keyline area), WORK px: the light part of the sticker inside its silhouette less the border, and the silhouette."""
    a = sq.getchannel('A').point(lambda v: 255 if v >= 128 else 0)
    inside = a.filter(ImageFilter.MinFilter(_odd(BORDER * WORK))) if BORDER else a
    light = ImageOps.grayscale(sq.convert('RGB'))
    level = otsu(light.histogram(mask=inside))
    area = max(1, inside.histogram()[255])
    for cut in (level, DARK, -1):  # a dark sticker (a red star, a black raven): its lines alone, else its whole silhouette
        ink = ImageChops.multiply(light.point(lambda v, c=cut: 255 if v > c else 0), inside)
        if ink.histogram()[255] >= SHARE * area:
            break
    ink = ink.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))  # specks go
    ink = ImageChops.multiply(ink, a.filter(ImageFilter.MinFilter(_odd((BORDER + KEYLINE) * WORK))))
    return ink, a


def place(img, atlas, i, mode):
    inner = CELL - 2 * MARGIN
    small = img.resize((inner, inner), Image.BOX if mode == 'L' else Image.LANCZOS)
    atlas.paste(small, ((i % COLS) * CELL + MARGIN, (i // COLS) * CELL + MARGIN))


def main():
    colour = Image.new('RGBA', (COLS * CELL, ROWS * CELL), (0, 0, 0, 0))
    r = Image.new('L', colour.size, 0)
    g = Image.new('L', colour.size, 0)
    for n in range(1, COUNT + 1):
        sq = square(os.path.join(ART, f'stencil-{n}.png'))
        place(sq, colour, n - 1, 'RGBA')
        ink, area = mono(sq)
        place(ink, r, HALF + n - 1, 'L')
        place(ImageChops.lighter(area, ink), g, HALF + n - 1, 'L')
    top = ROWS // 2 * CELL
    full = bleed(colour.crop((0, 0, COLS * CELL, top)))
    marks = Image.merge('RGBA', (r, g, Image.new('L', r.size, 0), Image.new('L', r.size, 255))).crop((0, top, COLS * CELL, ROWS * CELL))
    atlas = Image.new('RGBA', colour.size, (0, 0, 0, 0))
    atlas.paste(full, (0, 0))
    atlas.paste(marks, (0, top))
    atlas.save(OUT, lossless=True, quality=100, method=6, exact=True)  # lossless WebP: every pixel of the PNG it was until #486, also the colour under alpha 0, in 28 % fewer bytes
    print('wrote', OUT, atlas.size, COUNT, 'stickers', os.path.getsize(OUT), 'bytes')


if __name__ == '__main__':
    main()
