"""The sixteen chosen insignia of #472: cut from their sheets, and the reference sheets for their stencils.

    python3 art/insignia/game/cut_game.py refs       ->  game/patch-<id>.png, game/stencil-ref-<1|2>.png (4 x 2)
    python3 art/insignia/game/cut_game.py stencils   ->  game/stencil-<id>.png, from img/raw/game-stencil-<1|2>.png
    python3 art/insignia/game/cut_game.py numbers     ->  copies them to img/patch-<n>.png and img/stencil-<n>.png, n from 101 on (src/journey/data/looks.js)"""
import os, shutil, sys
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import cut

# id: (sheet, row, cell in the row), in the order of the units on the rank road, then the battle's own
PICK = {'roadhare': ('game-patch-1', 0, 0), 'flanker': ('game-patch-3', 1, 3), 'tubebeetle': ('game-patch-fix-b', 0, 0), 'longshot': ('game-patch-3', 0, 1),
        'redgaze': ('game-patch-fix-b', 0, 1), 'ironbison': ('game-patch-fix-b', 0, 4), 'ironhorn': ('game-patch-1', 0, 4), 'coil': ('game-patch-1', 1, 0),
        'shellcatcher': ('game-patch-1', 1, 1), 'longbeak': ('game-patch-3', 0, 0), 'dronehawk': ('game-patch-2', 0, 0), 'nightwatch': ('game-patch-1', 1, 3),
        'steelwing': ('game-patch-2', 0, 1), 'stingrack': ('game-patch-fix-b', 0, 2), 'hqdown': ('game-patch-2', 0, 4), 'dryriver': ('game-patch-fix-b', 0, 3)}
MORE = {'oneonone': ('game-patch-3', 1, 2), 'poppedtop': ('game-patch-3', 1, 4), 'badgerden': ('game-patch-2', 1, 0)}  # good too, kept in reserve


def rows(sheet):
    """The cells of a raw sheet row by row; the columns of each row by themselves (one sheet came with rows of 4 and 5)."""
    im = Image.open(os.path.join(HERE, '..', 'img', 'raw', sheet + '.png')).convert('RGB'); W, H = im.size; px = im.load()
    mag = lambda p: p[0] > 150 and p[1] < 120 and p[2] > 150 and p[0] - p[1] > 80
    out = []
    for t, u in cut.runs([sum(mag(px[x, y]) for x in range(0, W, 4)) > W / 12 for y in range(H)]):
        cols = cut.runs([sum(mag(px[x, y]) for y in range(t, u, 3)) > (u - t) / 6 for x in range(W)])
        out.append([cut.key(im.crop((a + 5, t + 5, b - 5, u - 5))) for a, b in cols])
    return out


def fill(c):
    """Close the holes inside the figure: the keying took two light patches of the rhino's back for a rim. The colour is still there."""
    from scipy import ndimage
    import numpy as np
    a = np.array(c); a[ndimage.binary_fill_holes(a[..., 3] > 127), 3] = 255
    return Image.fromarray(a)


LIGHTER = {'tubebeetle': (50, 110, 215), 'ironbison': (50, 110, 215), 'stingrack': (46, 90, 200)}  # too dark at 30 px on dark paint: from, to, top


def lighter(c, lo, hi, top):
    """The fills lighter and the dark lines as they are: what is lighter than `lo` goes towards `top`, all the way from `hi` on."""
    import numpy as np
    a = np.array(c).astype(float); l = a[..., :3].mean(-1, keepdims=True)
    want = l + (top - l) * np.clip((l - lo) / (hi - lo), 0, 1) ** 0.8 * (l < top)
    a[..., :3] = np.clip(a[..., :3] * want / np.maximum(l, 1), 0, 255)
    return Image.fromarray(a.astype(np.uint8))


def finish(i, c):
    if i == 'ironhorn': c = fill(c)
    return lighter(c, *LIGHTER[i]) if i in LIGHTER else c


if __name__ == '__main__':
    ids = list(PICK)
    if sys.argv[1] == 'numbers':
        for k, i in enumerate(ids):
            for kind in ('patch', 'stencil'): shutil.copyfile(os.path.join(HERE, f'{kind}-{i}.png'), os.path.join(HERE, '..', 'img', f'{kind}-{101 + k}.png'))
    elif sys.argv[1] == 'refs':
        got = {s: rows(s) for s in {v[0] for v in [*PICK.values(), *MORE.values()]}}
        for i, (s, r, c) in {**PICK, **MORE}.items(): got[s][r][c].save(os.path.join(HERE, f'patch-{i}.png'))
        for n in (0, 1):
            ref = Image.new('RGB', (4 * 330 + 60, 2 * 330 + 36), (255, 0, 255))
            for k, i in enumerate(ids[n * 8:n * 8 + 8]):
                cell = Image.new('RGB', (330, 330), (0, 255, 0)); im = Image.open(os.path.join(HERE, f'patch-{i}.png'))
                im.thumbnail((270, 270), Image.LANCZOS); cell.paste(im, ((330 - im.width) // 2, (330 - im.height) // 2), im)
                ref.paste(cell, (12 + k % 4 * 342, 12 + k // 4 * 342))
            ref.save(os.path.join(HERE, f'stencil-ref-{n + 1}.png'))
    else:
        for n in (0, 1):
            cells = [c for r in rows(f'game-stencil-{n + 1}') for c in r]
            assert len(cells) == 8, len(cells)
            for i, c in zip(ids[n * 8:], cells): finish(i, c).save(os.path.join(HERE, f'stencil-{i}.png'))
