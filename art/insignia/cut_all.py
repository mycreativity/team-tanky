"""Cut every insignia (#329) from the sheet that holds its final version: img/patch-<n>.png and img/stencil-<n>.png.

    python3 art/insignia/cut_all.py
A later sheet wins: the nine sets, pilot 2, then the redone ones (fix: subject; rim: a light or coloured outer rim)."""
import json, os
from PIL import Image
import cut

HERE = os.path.dirname(os.path.abspath(__file__))
# (patch sheet, stencil sheet, ids in cell order); a sheet with more cells than ids uses its first cells
SHEETS = [(f'patch-{n}', f'stencil-{n}', ids.split()) for n, ids in (l.split(None, 1) for l in open(os.path.join(HERE, 'sheets.txt')))] + [
    ('patch-pilot-2', 'stencil-pilot-2', 'wolf skull helmet eagle tank grizzly gunship crocodile knight griffin'.split()),
    ('patch-fix', 'stencil-fix', 'star blast goldsword goldtank flaregun'.split()),
    ('patch-rim-1', 'stencil-rim-1', 'wolf skull helmet crocodile knight'.split()),
    ('patch-rim-2b', 'stencil-rim-2', 'mortar hedgehog rocket trident barracuda'.split()),
    ('patch-rim-3b', 'stencil-rim-3', 'lion mammoth rhino vulture map'.split()),
]
GOLD = (238, 184, 48)


def tint(pic, colour):
    """The picture's light and dark in one paint colour."""
    r, g, b, a = pic.split()
    light = pic.convert('RGB').convert('L')
    return Image.merge('RGBA', (*[light.point(lambda v, c=c: min(255, v * c // 225)) for c in colour], a))


num = {o['id']: o['n'] for o in json.load(open(os.path.join(HERE, 'insignia.json')))}
final = {}
for p, s, ids in SHEETS:
    for i, k in zip(ids, range(len(ids))): final[i] = (p, s, k)
assert len(final) == 100
for kind, at in (('patch', 0), ('stencil', 1)):
    got = {}
    for sheet in sorted({v[at] for v in final.values()}):
        got[sheet] = cut.cells(os.path.join(HERE, 'img', 'raw', sheet + '.png'))
    for i, v in final.items():
        pic = got[v[at]][v[2]]
        if (kind, i) == ('stencil', 'goldtank'): pic = tint(pic, GOLD)  # its sheet painted it bone white
        pic.save(os.path.join(HERE, 'img', f'{kind}-{num[i]}.png'))
print('100 patches and 100 stencils')
