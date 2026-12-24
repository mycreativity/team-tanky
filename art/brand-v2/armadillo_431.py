#!/usr/bin/env python3
# The Armadillo (#431): its words, its tiles, its symbol and how it looks in the ground, on one sheet of the journey page: J04w.
#
#   python3 art/brand-v2/armadillo_431.py
#
# The journey screens are edited in figcraft/team-tanky-brand-v2.figcraft itself (build.mjs does not make them and
# would drop them), and that file is binary. So this change is kept as a script, as fox_429.py: after a merge, take
# the other branch's .figcraft and run it again. It removes its own frame first, touches no other frame, and writes
# screens/J04w.jpg and figcraft/prototype.html. Nothing new is drawn: the panel is J04f's, the tiles are J04a's and J08d's.
#   --file F.figcraft   edit another copy      --out DIR   write the picture and prototype.html there instead
# img/armadillo-card.webp is the unit's own card as the game draws it from the model (src/journey/stage/cards.js), in the anchor and Woodland.
import argparse, base64, io, json, os, re, subprocess, sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
C = os.environ.get('FIGCRAFT_CLI', '/Applications/FigCraft.app/Contents/MacOS/figcraft-cli')
IMG = os.path.join(HERE, 'img')
ap = argparse.ArgumentParser()
ap.add_argument('--file', default=os.path.join(HERE, 'figcraft', 'team-tanky-brand-v2.figcraft'))
ap.add_argument('--out')
ap.add_argument('--no-prototype', action='store_true')
args = ap.parse_args()
FILE = os.path.abspath(args.file)
SHOTS = os.path.abspath(args.out) if args.out else os.path.join(HERE, 'screens')
PROTO = os.path.join(os.path.abspath(args.out) if args.out else os.path.join(HERE, 'figcraft'), 'prototype.html')
os.makedirs(SHOTS, exist_ok=True)

# One FigCraft session without a window (never the open app), spoken to over MCP on stdio.
roots = sorted({HERE, os.path.abspath(os.path.join(HERE, '..', '..', 'assets', 'ui', 'journey')), os.path.dirname(FILE), SHOTS, os.path.dirname(PROTO)})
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

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'armadillo_431', 'version': '1'}})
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

OWN = 'J04w · Unit · the Armadillo: its words, tiles, symbol and hole'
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

def own_picture(window):
    k = next(k['id'] for k in kids(window) if k['name'].startswith('Picture'))
    data = base64.b64encode(open(os.path.join(HERE, 'img', 'armadillo-card.webp'), 'rb').read()).decode()
    assert one('image.replace', ids=[k], data=data)['changed']
    put(k, name='Picture · Armadillo')

NB = '\u00a0'
HOW = f'Place it where the enemy will pass. It digs itself in within 4{NB}s and fires from there.'
GOOD = 'A Jackal behind it, to chase what drives past.'
WATCH = 'While it drives it cannot fire. Beetles and Herons hit it from above, and a Bison breaks it. At most 4 a side.'

above = get(find('J04q · Unit'))['absoluteBounds']   # in the column of the unit's screens, under the Owl's sheet, its last one
sheet = one('node.create', type='frame', name=OWN, x=above['x'], y=above['y'] + above['height'] + 60, width=844, height=800,
            props={'fills': [{'type': 'solid', 'color': '#101112'}], 'clip': True}, select=False)['id']

# ---- 1: the unit page's second tab (J04f's panel)
field = find('J04f · Unit')
text('Caption', '1 · Unit page, in the field (J04f)', 16, 14, color='#A8A296', weight=700)
panel = copy(kid(field, 'Panel (glass) · Bison · field'), 'Panel (glass) · Armadillo · field', 16, 40)
say(panel, 'BISON', 'ARMADILLO')
say(panel, 'HEAVY · BATTLE TANK', 'LIGHT · GUARD')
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
put(at['Tracked extension · price · time']['id'], characters='Tracked extension · 70K · 4 s')

# ---- 2: its tiles: in the lists of the loadout, in the rack, and in the tracked extension's bar
X2 = 330
text('Caption', '2 · Loadout: list and rack (J04a), and the battle (J08d)', X2, 14, color='#A8A296', weight=700)
loadout, hall = find('J04a · Loadout'), find('J08d · Battle')
heron = next(i for i in one('node.find', name='Tile/Unit · Heron', type='frame', limit=20)['ids'] if get(i)['absoluteBounds']['y'] < get(loadout)['absoluteBounds']['y'] + 390 and get(i)['absoluteBounds']['y'] >= get(loadout)['absoluteBounds']['y'])
tile = copy(heron, 'Tile/Unit · Armadillo', X2, 40)
own_picture(kid(tile, 'Window'))
say(tile, 'HERON', 'ARMADILLO')
one('edit.delete', ids=[k['id'] for k in kids(tile) if k['name'] == 'Lock'])   # yours: its type where a locked one says what it waits for
line = next(k['id'] for k in kids(tile) if re.match(r'RANK |BUY |HOWITZER', k['name']))
put(line, characters='GUARD', name='GUARD')
text_at = get(line)
put(line, x=round((get(tile)['width'] - text_at['width']) / 2, 1))
place = copy(kid(kid(loadout, 'Loadout · six places'), 'Place 1 · Hare'), 'Place 6 · Armadillo', X2 + 110, 40)
PLACE_LAYERS = kids(place)
def deep(i, test):
    for k in kids(i):
        if test(k): return k['id']
        d = deep(k['id'], test)
        if d: return d
pic = deep(place, lambda k: k['name'].startswith('Picture'))
own_picture(next(i for i in [place] + [k['id'] for k in PLACE_LAYERS] if any(k['id'] == pic for k in kids(i))))
put(deep(place, lambda k: k['name'] == 'HARE'), characters='ARMADILLO', name='ARMADILLO')
put(deep(place, lambda k: k['name'] == '1'), characters='6', name='6')
buy = copy(kid(kid(hall, 'Dock/Actions'), 'Tile · JACKAL'), 'Tile · ARMADILLO', X2 + 217, 40)
own_picture(kid(buy, 'Window'))
put(say(buy, 'JACKAL', 'ARMADILLO'), letterSpacing=0)   # nine letters: without the space between them they stay off the edges
say(buy, '100K', '70K')

# ---- 3: the symbol over a zoomed-out unit (src/ui/unit_symbols.js): a round back in the ground
SX, SY = 660, 40
text('Caption', '3 · Symbol, zoomed out', SX, 14, color='#A8A296', weight=700)
def symbol(x, y, k, dug):   # driving and digging: an open arc; dug in: a filled back on the ground
    p = lambda a, b: f'{x + a * k:.2f} {y + b * k:.2f}'
    dome = f'M{p(5.2, 11.2)}C{p(5.2, 9.101)} {p(6.901, 7.4)} {p(9, 7.4)}C{p(11.099, 7.4)} {p(12.8, 9.101)} {p(12.8, 11.2)}Z'
    arc = f'M{p(4, 12.6)}C{p(4, 9.84)} {p(6.24, 7.6)} {p(9, 7.6)}C{p(11.76, 7.6)} {p(14, 9.84)} {p(14, 12.6)}'
    for color, w in (('#10151A99', 3.6), ('#58A6E8', 1.8)):
        for d in (dome, f'M{p(3.4, 13.8)}L{p(14.6, 13.8)}') if dug else (arc,):
            one('vector.create', path=d, parent=sheet, name='Symbol · Armadillo · ' + ('dug in' if dug else 'on the way, digging'), x=0, y=0, props={'fill': '#58A6E8' if dug and d is dome and w == 1.8 else 'none', 'stroke': color, 'strokeWeight': w * k, 'strokeCap': 'round', 'strokeJoin': 'round'}, select=False)
new('rectangle', sheet, 'Grass', SX, SY, 160, 90, fill='#6E7340')
for x, dug, s in ((SX, False, 'Not ready'), (SX + 80, True, 'Dug in, fires')):
    symbol(x + 2, SY + 2, 3, dug)
    symbol(x + 56, SY + 22, 15 / 18, dug)
    text('State · ' + s, s, x + 6, SY + 68, size=11, weight=700)

# ---- 4: the other words
def words(rows, x, y, w):
    for title, s in rows:
        text(title, title, x, y, size=12, color='#F5C400', weight=700)
        i = text('Text · ' + title, s, x, y + 17, w)
        y += 17 + get(i)['height'] + 10
text('Caption', '4 · The other words', X2, 150, color='#A8A296', weight=700)
words([
    ('STRONG POINT (unit page, numbers)', 'Dug in, a straight shot does it only half the damage.'),
    ('WEAK POINT', 'Fires only when it is dug in. What falls from above does full damage.'),
    ('TIP (before a battle, J07)', f'An Armadillo fires only when it is dug in. Place it where they must pass and let it dig for 4{NB}s.'),
    ('HOLDING ITS TILE (battle)', f'Digs itself in: place it where the enemy will pass. After 4{NB}s it stands in the ground, takes half of the damage of straight shots and fires up to 45{NB}m. It never fires while it drives or digs. A move order brings it out in 1.5{NB}s. Shells and bombs from above do full damage: Beetles and Herons beat it, and so does a Bison. At most 4 a side. Built at the tracked extension.'),
], X2, 176, 490)

# ---- 5: how it looks in the battle: on the way and dug in (the game's own picture)
text('Caption', '5 · In the battle: on the way, and dug in behind its bank of earth', 16, 444, color='#A8A296', weight=700)
photo = new('rectangle', sheet, 'Picture · on the way and dug in', 16, 468, 812, 190, fill='#6E7340')
one('image.place', path=os.path.join(IMG, 'armadillo-dug.jpg'), target=photo, mode='fill')

# ---- 6: its insignia, at the end of the list of the Look screen (J05a, J05w)
text('Caption', '6 · Its insignia: the last in the list (J05a), earned like that of the other units (J05w)', 16, 672, color='#A8A296', weight=700)
patch = new('rectangle', sheet, 'Insignia · Dug in', 16, 696, 104, 88, fill='#2B3036', cornerRadius=6)
one('image.place', path=os.path.join(HERE, '..', '..', 'assets', 'ui', 'journey', 'sticker-118.webp'), target=patch, mode='fit')
text('Name', 'Dug in', 136, 712, size=16, weight=700)
text('Rule', 'Win 5 battles in which you built an Armadillo.', 136, 736, 600)

if get(sheet).get('annotations'): one('annotation.remove', id=sheet)
one('annotation.add', id=sheet, category='custom-1', label="J04w · Not a screen: what the Armadillo (#431) adds to screens that exist. No new button, plate or gesture. The panel is J04f's, the tiles are J04a's and J08d's; it stands with the light units and comes with a stop of its own on the Tour of Duty, at 1 350 points (J05n). The picture on the tiles is its own card, as the game draws it from the model. In the battle nobody taps to dig: where it stands for a moment it goes into the ground by itself in 4 s, with dust and a motor sound, and a bank of earth rises round it; a move order brings it out first. Both players see the bank, so both see whether it can fire. Every number comes from RULES: when one changes, the text follows. The symbol is a round back in the ground, and it tells whether it is ready: an open arc while it drives, digs or comes out (it cannot fire and has no protection), filled and on its line once it is dug in. Both players see it.")
# ---- where the design names what the tracked extension builds, the Armadillo belongs in the list
for i in one('node.find', name='An extension of your HQ that builds the tracked units', type='text', limit=20)['ids']:
    t = get(i).get('characters') or ''
    if 'tracked units: Gecko' in t: put(i, characters=t.replace('tracked units: Gecko', 'tracked units: Armadillo, Gecko'))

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
open(os.path.join(SHOTS, 'J04w.jpg'), 'wb').write(jpeg(png, 86))
if args.no_prototype:
    server.stdin.close(); server.wait(); sys.exit()
print(one('file.exportPrototypeHtml', page=screens_page, path=PROTO).get('warnings'))
page = open(PROTO, encoding='utf-8').read()
page = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
              lambda x: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(x.group(1)), 80)).decode(), page)
open(PROTO, 'w', encoding='utf-8').write(page)
server.stdin.close()
server.wait()
