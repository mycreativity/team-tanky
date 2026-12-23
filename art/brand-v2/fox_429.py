#!/usr/bin/env python3
# The Fox (#429): its words, its tiles and its symbol, on one sheet of the journey page: J04p.
#
#   python3 art/brand-v2/fox_429.py
#
# The journey screens are edited in figcraft/team-tanky-brand-v2.figcraft itself (build.mjs does not make them and
# would drop them), and that file is binary. So this change is kept as a script, as condor_375.py: after a merge, take
# the other branch's .figcraft and run it again. It removes its own frame first, touches no other frame, and writes
# screens/J04p.jpg and figcraft/prototype.html. Nothing new is drawn: the panel is J04f's, the tiles are J04a's and J08d's.
#   --file F.figcraft   edit another copy      --out DIR   write the picture and prototype.html there instead
# img/fox-card.webp is the unit's own card as the game draws it from the model (src/journey/stage/cards.js), in the anchor and Woodland.
import argparse, base64, io, json, os, re, subprocess, sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
C = os.environ.get('FIGCRAFT_CLI', '/Applications/FigCraft.app/Contents/MacOS/figcraft-cli')
IMG = os.path.join(HERE, 'img')
ap = argparse.ArgumentParser()
ap.add_argument('--file', default=os.path.join(HERE, 'figcraft', 'team-tanky-brand-v2.figcraft'))
ap.add_argument('--out')
args = ap.parse_args()
FILE = os.path.abspath(args.file)
SHOTS = os.path.abspath(args.out) if args.out else os.path.join(HERE, 'screens')
PROTO = os.path.join(os.path.abspath(args.out) if args.out else os.path.join(HERE, 'figcraft'), 'prototype.html')
os.makedirs(SHOTS, exist_ok=True)

# One FigCraft session without a window (never the open app), spoken to over MCP on stdio.
roots = sorted({HERE, os.path.dirname(FILE), SHOTS, os.path.dirname(PROTO)})
server = subprocess.Popen([C, 'mcp', '--headless'] + [a for r in roots for a in ('--automation-read-root', r, '--automation-write-root', r)],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
seq = 0

def rpc(method, params):
    global seq
    seq += 1
    server.stdin.write(json.dumps({'jsonrpc': '2.0', 'id': seq, 'method': method, 'params': params}) + '\n')
    server.stdin.flush()
    while True:
        line = server.stdout.readline()
        if not line:
            sys.exit('figcraft-cli stopped')
        answer = json.loads(line)
        if answer.get('id') == seq:
            return answer

def tool(name, **arguments):
    answer = rpc('tools/call', {'name': name, 'arguments': arguments})
    result = answer.get('result')
    if result is None or result.get('isError'):
        sys.exit(f'{name} {arguments}: {answer}')
    return json.loads(result['content'][0]['text'])

def one(command, **params):
    return tool('run_command', command=command, params=params)

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'fox_429', 'version': '1'}})
tool('open_file', path=FILE)
screens_page = next(p['id'] for p in one('page.list') if p['name'].endswith('· Screens'))
one('page.select', id=screens_page)

def get(i):
    return one('node.get', id=i)

def find(name):
    """A top-level frame by its name (ids differ between branches)."""
    ids = [i for i in one('node.find', name=name, type='frame', limit=20)['ids'] if get(i)['name'].startswith(name)]
    assert len(ids) == 1, (name, ids)
    return ids[0]

OWN = 'J04p · Unit · the Fox: its words, tiles and symbol'
for i in one('node.find', name=OWN, type='frame', limit=100)['ids']:   # what an earlier run made goes first
    one('edit.delete', ids=[i])

def kids(i):
    return get(i).get('children', [])

def kid(i, name):
    return next(k['id'] for k in kids(i) if k['name'] == name)

def put(i, **props):
    one('node.set', ids=[i], props=props)

def new(type, parent, name, x, y, w=None, h=None, text=None, **props):
    p = {'type': type, 'parent': parent, 'name': name, 'x': x, 'y': y, 'props': props, 'select': False}
    if w is not None: p['width'] = w
    if h is not None: p['height'] = h
    if text is not None: p['text'] = text
    return one('node.create', **p)['id']

def text(name, s, x, y, w=None, size=12, color='#F1ECE2', weight=400):
    props = dict(fontFamily='Chivo', fontWeight=weight, fontSize=size, fill=color, textAlign='left')
    if w: props['textAutoResize'] = 'height'
    return new('text', sheet, name, x, y, w, None, s, **props)

def copy(i, name, x, y):
    """A copy of layer `i` on the sheet, without its clicks."""
    c = one('edit.duplicate', ids=[i], map=True)['map'][str(i)]
    one('node.reparent', ids=[c], parent=sheet)
    put(c, name=name, x=x, y=y, interactions=[])
    return c

def say(i, old, s):
    k = kid(i, old)
    put(k, characters=s, name=s)
    return k

def fox_picture(window):
    k = next(k['id'] for k in kids(window) if k['name'].startswith('Picture'))
    data = base64.b64encode(open(os.path.join(HERE, 'img', 'fox-card.webp'), 'rb').read()).decode()
    assert one('image.replace', ids=[k], data=data)['changed']
    put(k, name='Picture · Fox')

NB = '\u00a0'
HOW = 'Fire all six rockets at a Bison or a Viper, then drive away. It drives while it reloads.'
GOOD = 'A Hare in front, to find a Bison or a Viper on its own.'
WATCH = f'Cannot fire at an enemy closer than 12{NB}m. Nothing to fire for 10{NB}s after a burst, so never stay. Hares, Geckos and Lynxes beat it.'

above = get(find('J04o · Unit'))['absoluteBounds']   # in the column of the unit's screens, under its last one
sheet = one('node.create', type='frame', name=OWN, x=above['x'], y=above['y'] + 460, width=844, height=430,
            props={'fills': [{'type': 'solid', 'color': '#101112'}], 'clip': True}, select=False)['id']

# ---- 1: the unit page's second tab (J04f's panel)
field = find('J04f · Unit')
text('Caption', '1 · Unit page, in the field (J04f)', 16, 14, color='#A8A296', weight=700)
panel = copy(kid(field, 'Panel (glass) · Bison · field'), 'Panel (glass) · Fox · field', 16, 40)
say(panel, 'BISON', 'FOX')
say(panel, 'HEAVY · BATTLE TANK', 'LIGHT · STRIKER')
bars = kids(kid(panel, 'Level'))
for b in bars[1:]: put(b['id'], fill='#5A6066')
texts = [k for k in kids(panel) if k['type'].lower() == 'text']
at = {k['name']: k for k in texts}
body = lambda after: texts[[k['name'] for k in texts].index(after) + 1]['id']
y = get(at['HOW TO USE IT']['id'])['y']
for title, s in (('HOW TO USE IT', HOW), ('GOOD WITH', GOOD), ('WATCH OUT', WATCH)):   # as in J04f: 17 px from the title to its text, 10 px between the parts
    t = body(title)
    put(at[title]['id'], y=y)
    put(t, characters=s, name=s, y=y + 17)
    y += 17 + get(t)['height'] + 10
put(at['Tracked extension · price · time']['id'], characters='Wheeled extension · 70K · 4 s', name='Wheeled extension · price · time')

# ---- 2: its tiles: in the lists of the loadout, in the rack, and in the wheeled extension's bar
X2 = 330
text('Caption', '2 · Loadout: list and rack (J04a), and the battle (J08d)', X2, 14, color='#A8A296', weight=700)
loadout, hall = find('J04a · Loadout'), find('J08d · Battle')
heron = next(i for i in one('node.find', name='Tile/Unit · Heron', type='frame', limit=20)['ids'] if get(i)['absoluteBounds']['y'] < get(loadout)['absoluteBounds']['y'] + 390 and get(i)['absoluteBounds']['y'] >= get(loadout)['absoluteBounds']['y'])
tile = copy(heron, 'Tile/Unit · Fox', X2, 40)
fox_picture(kid(tile, 'Window'))
say(tile, 'HERON', 'FOX')
say(tile, 'BUY 600', 'STRIKER')   # "HIT AND RUN" ran to both edges of the tile
place = copy(kid(kid(loadout, 'Loadout · six places'), 'Place 1 · Hare'), 'Place 6 · Fox', X2 + 110, 40)
PLACE_LAYERS = kids(place)
def deep(i, test):
    for k in kids(i):
        if test(k): return k['id']
        d = deep(k['id'], test)
        if d: return d
pic = deep(place, lambda k: k['name'].startswith('Picture'))
fox_picture(next(i for i in [place] + [k['id'] for k in PLACE_LAYERS] if any(k['id'] == pic for k in kids(i))))
put(deep(place, lambda k: k['name'] == 'HARE'), characters='FOX', name='FOX')
put(deep(place, lambda k: k['name'] == '1'), characters='6', name='6')
buy = copy(kid(kid(hall, 'Dock/Actions'), 'Tile · JACKAL'), 'Tile · FOX', X2 + 217, 40)
fox_picture(kid(buy, 'Window'))
say(buy, 'JACKAL', 'FOX')
say(buy, '100K', '70K')

# ---- 3: the symbol over a zoomed-out unit (src/ui/unit_symbols.js): it goes there and comes back
SX, SY = 660, 40
text('Caption', '3 · Symbol, zoomed out', SX, 14, color='#A8A296', weight=700)
def symbol(x, y, k):
    for color, w in (('#10151A99', 3.6), ('#58A6E8', 1.8)):
        for d in ('M5.4 13.4V8.2a3.6 3.6 0 0 1 7.2 0V13', 'M10 10.6 12.6 13.4 15.2 10.6'):
            i = one('vector.create', path=moved(d, x, y, k), parent=sheet, name='Symbol · Fox', x=0, y=0, props={'fill': 'none', 'stroke': color, 'strokeWeight': w * k, 'strokeCap': 'round', 'strokeJoin': 'round'}, select=False)
def moved(d, x, y, k):
    """The path (M, L, V, one a) at (x, y), scaled by k."""
    p = lambda a, b: f'{x + a * k:.2f} {y + b * k:.2f}'
    if 'a' in d:   # up, half round, down
        return f'M{p(5.4, 13.4)}L{p(5.4, 8.2)}C{p(5.4, 6.212)} {p(7.012, 4.6)} {p(9, 4.6)}C{p(10.988, 4.6)} {p(12.6, 6.212)} {p(12.6, 8.2)}L{p(12.6, 13)}'
    n = [float(v) for v in re.findall(r'[\d.]+', d)]
    return f'M{p(n[0], n[1])}L{p(n[2], n[3])}L{p(n[4], n[5])}'
new('rectangle', sheet, 'Grass', SX, SY, 160, 90, fill='#6E7340')
symbol(SX + 12, SY + 9, 4)
symbol(SX + 118, SY + 37, 15 / 18)

# ---- 4: the other words
def words(rows, x, y, w):
    for title, s in rows:
        text(title, title, x, y, size=12, color='#F5C400', weight=700)
        i = text('Text · ' + title, s, x, y + 17, w)
        y += 17 + get(i)['height'] + 10
text('Caption', '4 · The other words', X2, 150, color='#A8A296', weight=700)
words([
    ('STRONG POINT (unit page, numbers)', 'Six rockets in one burst, best against Bisons and Vipers.'),
    ('WEAK POINT', f'Then nothing to fire for 10{NB}s. Cannot fire closer than 12{NB}m.'),
    ('RANGE (unit page, numbers)', f'12–40{NB}m'),
    ('TIP (before a battle, J07)', f'A Fox fires 6 rockets, then reloads for 10{NB}s. Hit a Bison, drive away, and come back loaded.'),
    ('HOLDING ITS TILE (battle)', f'Hit and run: six straight rockets in one burst, at 12 to 40{NB}m, never closer, then 10{NB}s in which it can only drive. Good against Bisons and Vipers. Hares, Geckos and Lynxes beat it, and Jackals when it stays. Built at the wheeled extension.'),
], X2, 176, 490)

if get(sheet).get('annotations'): one('annotation.remove', id=sheet)
one('annotation.add', id=sheet, category='custom-1', label="J04p · Not a screen: what the Fox (#429) adds to screens that exist. No new button, plate or gesture. The panel is J04f's, the tiles are J04a's and J08d's; it stands with the light units, after the Beetle. The picture on the tiles is its own card, as the game draws it from the model. It has a smallest distance, 12 m: in the words here, and in the battle as the red ring the Scorpion and the Viper already have. Every number comes from RULES: when one changes, the text follows. The symbol is a turn-back arrow: it goes there and comes back.")
# ---- the Owl's sheet (J04q, #390) names what the wheeled extension builds: the Fox belongs in that list
owl = find('J04q')
held = [k['id'] for k in kids(owl) if (get(k['id']).get('characters') or '').startswith('An extension of your HQ that builds the wheeled units:')]
assert len(held) == 1, held
put(held[0], characters='An extension of your HQ that builds the wheeled units: Hare, Fox, Jackal, Beetle, Scorpion, Mantis, Kestrel, Condor and Owl.')

# A screen on top of another one is invisible in `info`: stop before the file is saved.
boxes = {k['id']: (k['name'], get(k['id'])['absoluteBounds']) for k in kids(screens_page)}
a = boxes[sheet][1]
for j, (other, b) in boxes.items():
    if j != sheet and a['x'] < b['x'] + b['width'] and b['x'] < a['x'] + a['width'] and a['y'] < b['y'] + b['height'] and b['y'] < a['y'] + a['height']:
        sys.exit(f'"{OWN}" lies on "{other}": move it; nothing was saved')

tool('save_file', path=FILE)
def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

png = base64.b64decode(one('file.export', ids=[sheet], format='png', scale=2)['data'])
open(os.path.join(SHOTS, 'J04p.jpg'), 'wb').write(jpeg(png, 86))
png = base64.b64decode(one('file.export', ids=[owl], format='png', scale=2)['data'])
open(os.path.join(SHOTS, 'J04q.jpg'), 'wb').write(jpeg(png, 86))
print(one('file.exportPrototypeHtml', page=screens_page, path=PROTO).get('warnings'))
page = open(PROTO, encoding='utf-8').read()
page = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
              lambda x: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(x.group(1)), 80)).decode(), page)
open(PROTO, 'w', encoding='utf-8').write(page)
server.stdin.close()
server.wait()
