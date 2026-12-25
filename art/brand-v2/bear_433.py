#!/usr/bin/env python3
# The Bear (#433): its words, its tiles (also the one that waits for a Plant), its symbol and how it looks in a fight, on one sheet of the journey page: J04x.
#
#   python3 art/brand-v2/bear_433.py
#
# The journey screens are edited in figcraft/team-tanky-brand-v2.figcraft itself (build.mjs does not make them and
# would drop them), and that file is binary. So this change is kept as a script, as armadillo_431.py: after a merge, take
# the other branch's .figcraft and run it again. It removes its own frame first, touches no other frame, and writes
# screens/J04x.jpg and figcraft/prototype.html. Nothing new is drawn: the panel is J04f's, the tiles are J04a's and J08d's.
#   --file F.figcraft   edit another copy      --out DIR   write the picture and prototype.html there instead
# img/bear-card.webp is the unit's own card as the game draws it from the model (src/journey/stage/cards.js), in the anchor and Woodland.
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

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'bear_433', 'version': '1'}})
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

OWN = 'J04x · Unit · the Bear: its words, tiles and symbol'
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
    data = base64.b64encode(open(os.path.join(HERE, 'img', 'bear-card.webp'), 'rb').read()).decode()
    assert one('image.replace', ids=[k], data=data)['changed']
    put(k, name='Picture · Bear')

NB = '\u00a0'
# The words, with the numbers of RULES in them: the unit page, the help and the tip come from one place, so the design and the game never differ.
js = """const at = (f) => import('%s/src/' + f + '.js'); const { STATES } = await at('journey/debug/states'), { view } = await at('journey/screens/unit/model');
const { helpText, ...H } = await at('ui/help'), s = STATES.J04x; console.log(JSON.stringify({ page: view(s.state, s.params), role: H.ROLE.superheavy, all: Object.fromEntries(['heavy', 'mortar', 'artillery'].map((k) => [k, view(s.state, { ...s.params, kind: k, tab: 'main' })])) }));""" % os.path.abspath(os.path.join(HERE, '..', '..'))
GAME = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', js]))
HOW, GOOD, WATCH = (p['text'] for p in GAME['page']['field'])

above = get(find('J04w · Unit'))['absoluteBounds']   # in the column of the unit's screens, under the Armadillo's sheet, its last one
sheet = one('node.create', type='frame', name=OWN, x=above['x'], y=above['y'] + above['height'] + 60, width=844, height=1180,
            props={'fills': [{'type': 'solid', 'color': '#101112'}], 'clip': True}, select=False)['id']

# ---- 1: the unit page's second tab (J04f's panel)
field = find('J04f · Unit')
text('Caption', '1 · Unit page, in the field (J04f)', 16, 14, color='#A8A296', weight=700)
panel = copy(kid(field, 'Panel (glass) · Bison · field'), 'Panel (glass) · Bear · field', 16, 40)
say(panel, 'BISON', 'BEAR')
say(panel, 'HEAVY · BATTLE TANK', 'HEAVY · BIG GUN')
texts = [k for k in kids(panel) if k['type'].lower() == 'text']
at = {k['name']: k for k in texts}
body = lambda after: texts[[k['name'] for k in texts].index(after) + 1]['id']
y = get(at['HOW TO USE IT']['id'])['y']
for title, s in (('HOW TO USE IT', HOW), ('GOOD WITH', GOOD), ('WATCH OUT', WATCH)):   # as in J04f: 17 px from the title to its text, 10 px between the parts
    t = body(title)
    put(at[title]['id'], y=y)
    put(t, characters=s, name=s, y=y + 17)
    y += 17 + get(t)['height'] + 10
put(at['Tracked extension · price · time']['id'], characters=GAME['page']['building'])

# ---- 2: its tiles: in the lists of the loadout, in the rack, and in the tracked extension's bar: ready, and waiting for a Plant
X2 = 330
text('Caption', '2 · Loadout: list, rack (J04a); battle (J08d): to buy, without a Plant', X2, 14, color='#A8A296', weight=700)
loadout, hall = find('J04a · Loadout'), find('J08d · Battle')
heron = next(i for i in one('node.find', name='Tile/Unit · Heron', type='frame', limit=20)['ids'] if get(i)['absoluteBounds']['y'] < get(loadout)['absoluteBounds']['y'] + 390 and get(i)['absoluteBounds']['y'] >= get(loadout)['absoluteBounds']['y'])
tile = copy(heron, 'Tile/Unit · Bear', X2, 40)
own_picture(kid(tile, 'Window'))
say(tile, 'HERON', 'BEAR')
one('edit.delete', ids=[k['id'] for k in kids(tile) if k['name'] == 'Lock'])   # yours: its type where a locked one says what it waits for
line = next(k['id'] for k in kids(tile) if re.match(r'RANK |BUY |HOWITZER', k['name']))
put(line, characters='BIG GUN', name='BIG GUN')
put(line, x=round((get(tile)['width'] - get(line)['width']) / 2, 1))
place = copy(kid(kid(loadout, 'Loadout · six places'), 'Place 1 · Hare'), 'Place 6 · Bear', X2 + 110, 40)
def deep(i, test):
    for k in kids(i):
        if test(k): return k['id']
        d = deep(k['id'], test)
        if d: return d
pic = deep(place, lambda k: k['name'].startswith('Picture'))
own_picture(next(i for i in [place] + [k['id'] for k in kids(place)] if any(k['id'] == pic for k in kids(i))))
put(deep(place, lambda k: k['name'] == 'HARE'), characters='BEAR', name='BEAR')
put(deep(place, lambda k: k['name'] == '1'), characters='6', name='6')
for b in kids(deep(place, lambda k: k['name'].startswith('Level ·'))): put(b['id'], fill='#F5C400')   # heavy: all three bars
def buy_tile(name, x):
    b = copy(kid(kid(hall, 'Dock/Actions'), 'Tile · JACKAL'), name, x, 40)
    own_picture(kid(b, 'Window'))
    say(b, 'JACKAL', 'BEAR'); say(b, '100K', '400K')
    return b
buy_tile('Tile · BEAR', X2 + 217)
wait = buy_tile('Tile · BEAR · needs a Plant', X2 + 299)   # as the game's locked tiles: the picture faded, a lock, the reason on two lines in place of the price, the foot a line higher
LOCK = next(l for l in open(os.path.join(HERE, 'rank_road_453.py'), encoding='utf-8') if l.startswith('LOCK')).split("'")[1]
window = kid(wait, 'Window')
put(next(k['id'] for k in kids(window) if k['name'].startswith('Picture')), opacity=.25)
new('vector', window, 'Lock', 30, 9, path=LOCK, fill='#F1ECE2')
put(window, height=27)
put(kid(wait, 'BEAR'), fill='#A8A296', y=27)
put(say(wait, '400K', 'NEEDS\nPLANT'), y=39, lineHeight=12, letterSpacing=-0.6, fill='#F1ECE2')

# ---- 3: the symbol over a zoomed-out unit (src/ui/unit_symbols.js): a broad hull with its gun
SX, SY = 734, 40
text('Caption', '3 · Symbol', SX + 14, 14, color='#A8A296', weight=700)
def symbol(x, y, k):
    p = lambda a, b: f'{x + a * k:.2f} {y + b * k:.2f}'
    hull = f'M{p(3.8, 9.4)}L{p(6, 6.4)}L{p(12, 6.4)}L{p(14.2, 9.4)}L{p(14.2, 13.4)}L{p(3.8, 13.4)}Z'
    gun = f'M{p(9, 6.4)}L{p(9, 3.4)}'
    for color, w in (('#10151A99', 3.6), ('#58A6E8', 1.8)):
        for d in (hull, gun):
            one('vector.create', path=d, parent=sheet, name='Symbol · Bear', x=0, y=0, props={'fill': '#58A6E8' if d is hull and w == 1.8 else 'none', 'stroke': color, 'strokeWeight': w * k, 'strokeCap': 'round', 'strokeJoin': 'round'})
new('rectangle', sheet, 'Grass', SX, SY, 94, 66, fill='#6E7340')
symbol(SX + 2, SY + 5, 3)
symbol(SX + 66, SY + 25, 15 / 18)

# ---- 4: the other words
def words(rows, x, y, w):
    for title, s in rows:
        text(title, title, x, y, size=12, color='#F5C400', weight=700)
        i = text('Text · ' + title, s, x, y + 17, w)
        y += 17 + get(i)['height'] + 10
text('Caption', '4 · The other words', X2, 150, color='#A8A296', weight=700)
words([
    ('STRONG POINT (unit page, numbers)', GAME['page']['plus']),
    ('WEAK POINT', GAME['page']['minus']),
    ('TIP (before a battle, J07)', 'A Bear needs a Plant and 400K. Save for it, and keep Beetles and Vipers away from it.'),
    ('HOLDING ITS TILE (battle)', GAME['role']),
    ('ITS TILE WITHOUT A PLANT', 'Needs Plant. The same words as the other tiles that wait for a building ("Needs Tracked extension"); it opens by itself when a Plant stands.'),
], X2, 176, 490)

# ---- 5: how it looks in the battle: the two guns each at a target of their own (the game's own picture)
text('Caption', '5 · In the battle: two guns, each at a target of its own', 16, 492, color='#A8A296', weight=700)
photo = new('rectangle', sheet, 'Picture · two guns, two targets', 16, 516, 812, 190, fill='#6E7340')
one('image.place', path=os.path.join(IMG, 'bear-battle.jpg'), target=photo, mode='fill')

# ---- 6: its insignia, at the end of the list of the Look screen (J05a, J05w)
text('Caption', '6 · Its insignia: the last in the list (J05a), earned like that of the other units (J05w)', 16, 724, color='#A8A296', weight=700)
patch = new('rectangle', sheet, 'Insignia · Roar', 16, 748, 104, 88, fill='#2B3036', cornerRadius=6)
one('image.place', path=os.path.join(HERE, '..', '..', 'assets', 'ui', 'journey', 'sticker-119.webp'), target=patch, mode='fit')
text('Name', 'Roar', 136, 764, size=16, weight=700)
text('Rule', 'Win 5 battles with the Bear.', 136, 788, 600)

# ---- 7: its stop's popup on the Tour of Duty (J05l): the only stop with a unit, parts and a camo; the parts stand beside the camo, the row ends where the text ends
text('Caption', '7 · Its stop on the Tour of Duty, tapped (J05l): parts beside the camo', 16, 856, color='#A8A296', weight=700)
stop = copy(kid(find('J05l · Tour of Duty'), 'The stop'), 'The stop · Bear', 132, 882)
def inside(name):
    return kid(stop, name)
def words_of(start, s):
    k = next(k['id'] for k in kids(stop) if k['name'].startswith(start))
    put(k, characters=s, name=s)
    return k
art = next(k['id'] for k in kids(stop) if k['name'].startswith('unit ·'))
assert one('image.replace', ids=[art], data=base64.b64encode(open(os.path.join(IMG, 'bear-card.webp'), 'rb').read()).decode())['changed']
put(art, name='unit · superheavy')
words_of('LIEUTENANT', 'BRIGADIER · RANK 14')
words_of('HERON', 'BEAR')
words_of('Type ·', 'HEAVY · BIG GUN')
for b in kids(stop):
    if b['name'] == 'Level bar': put(b['id'], fill='#F5C400')
words_of('Stop it beyond', HOW)
words_of('Heron unlocks', 'Bear unlocks at 14 500 RP')
words_of('1 285 RP', '400 RP to go')
put(inside('Way · done'), width=50)
swatch = next(k['id'] for k in kids(stop) if k['name'].startswith('Pattern ·'))
royal = next(i for i in one('node.find', name='Pattern · royal', limit=50)['ids'])
new_swatch = copy(royal, 'Pattern · royal', 0, 0)
one('node.reparent', ids=[new_swatch], parent=stop)
put(new_swatch, x=494, y=230, width=28, height=28, cornerRadius=4)
one('edit.delete', ids=[swatch])
words_of('Arctic', 'Royal')
for n, x in (('Royal', 528), ('camo', 528)):
    put(inside(n), x=x)
coin = copy(kid(kid(find('J05l · Tour of Duty'), 'Parts'), 'Icon/Coin'), 'Icon/Coin', 0, 0)
one('node.reparent', ids=[coin], parent=stop)
put(coin, x=424, y=235, width=17, height=17)
new('text', stop, '+750', 447, 235, text='+750', fontFamily='Chivo', fontWeight=700, fontSize=15, fill='#F1ECE2', textAlign='left')

if get(sheet).get('annotations'): one('annotation.remove', id=sheet)
one('annotation.add', id=sheet, category='custom-1', label="J04x · Not a screen: what the Bear (#433) adds to screens that exist. No new button, plate or gesture. The panel is J04f's, the tiles are J04a's and J08d's; it stands with the heavy units and comes at Brigadier on the Tour of Duty, 14 500 points (J05n). The picture on the tiles is its own card, as the game draws it from the model. New is only the reason on its tile in the battle: it needs a Plant, the building that gives power, and says so with the words every waiting tile has. The gun on the roof picks light units by itself; nobody taps for it. Every number comes from RULES: when one changes, the text follows. The symbol is a broad hull with its gun.")
# ---- where the design names what the tracked extension builds, the Bear belongs in the list
for i in one('node.find', name='An extension of your HQ that builds the tracked units', type='text', limit=20)['ids']:
    t = get(i).get('characters') or ''
    if 'Heron and Rhino' in t: put(i, characters=t.replace('Heron and Rhino', 'Heron, Rhino and Bear'))

# ---- the pages with numbers: the bars are measured against the most of all units, and that is the Bear now (health, damage)
PAGES = {'J04e': ('J04e · Unit', 'heavy'), 'J04h': ('J04h · Unit', 'mortar'), 'J04i': ('J04i · Unit', 'artillery'), 'J04v': ('J04v · Unit', 'heavy')}
for start, kind in PAGES.values():
    v, panel2 = GAME['all'][kind], next(k['id'] for k in kids(find(start)) if k['name'].startswith('Panel (glass)'))
    layers, rows = kids(panel2), {n['name'].upper(): n for n in v['numbers']}
    for n, k in enumerate(layers):
        if k['name'] in rows and layers[n + 1]['name'] == 'Track':
            row = rows[k['name']]
            put(layers[n + 2]['id'], width=round(122 * row['bar'], 1))
            put(layers[n + 3]['id'], characters=row['value'], name=row['value'])
        if k['name'] in ('Plus', 'Minus'): put(layers[n + 1]['id'], characters=v[k['name'].lower()], name=v[k['name'].lower()])
    last = next((k for k in layers if re.search(r' · \d+K · ', k['name'])), None)
    if last: put(last['id'], characters=v['building'], name=v['building'])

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
open(os.path.join(SHOTS, 'J04x.jpg'), 'wb').write(jpeg(png, 86))
for code, (start, _) in PAGES.items():
    open(os.path.join(SHOTS, code + '.jpg'), 'wb').write(jpeg(base64.b64decode(one('file.export', ids=[find(start)], format='png', scale=2)['data']), 86))
if args.no_prototype:
    server.stdin.close(); server.wait(); sys.exit()
print(one('file.exportPrototypeHtml', page=screens_page, path=PROTO).get('warnings'))
page = open(PROTO, encoding='utf-8').read()
page = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
              lambda x: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(x.group(1)), 80)).decode(), page)
open(PROTO, 'w', encoding='utf-8').write(page)
server.stdin.close()
server.wait()
