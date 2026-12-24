#!/usr/bin/env python3
# An insignia for the Fox, and three drawn again (#486): J05aq, and the lists of J05a, J05c and J05w.
#
#   python3 art/brand-v2/insignia_486.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# The list is the game's own (src/journey/screens/look/model.js) for the made-up players of src/journey/debug/states.js. Pictures: img/hall/look-woodland-foxfire.jpg
# is the live stage without its screens, img/units/<unit>-woodland-foxfire.webp the game's own cards (src/journey/stage/cards.js).
import argparse, base64, io, json, os, re, subprocess, sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CLI = os.environ.get('FIGCRAFT_CLI', '/Applications/FigCraft.app/Contents/MacOS/figcraft-cli')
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

# One FigCraft session without a window (never the open app), over MCP on stdio.
roots = sorted({HERE, os.path.dirname(FILE), SHOTS, os.path.dirname(PROTO)})
server = subprocess.Popen([CLI, 'mcp', '--headless'] + [a for r in roots for a in ('--automation-read-root', r, '--automation-write-root', r)],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
seq = 0

def rpc(method, params):
    global seq
    seq += 1
    server.stdin.write(json.dumps({'jsonrpc': '2.0', 'id': seq, 'method': method, 'params': params}) + '\n')
    server.stdin.flush()
    while True:
        line = server.stdout.readline()
        if not line: sys.exit('figcraft-cli stopped')
        answer = json.loads(line)
        if answer.get('id') == seq: return answer

def tool(name, **arguments):
    answer = rpc('tools/call', {'name': name, 'arguments': arguments})
    result = answer.get('result')
    if result is None or result.get('isError'): sys.exit(f'{name} {arguments}: {answer}')
    return json.loads(result['content'][0]['text'])

def one(command, **params): return tool('run_command', command=command, params=params)

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': os.path.basename(__file__), 'version': '1'}})
tool('open_file', path=FILE)
page = next(p['id'] for p in one('page.list') if p['name'].endswith('· Screens'))
one('page.select', id=page)
missing = [f['family'] for f in one('file.fontReport')['fonts'] if not f['available']]
if missing: sys.exit(f'install these from art/brand-v2/fonts first, or the words are drawn in another font: {missing}')

# ---- helpers. Ids differ between branches: always find a layer by its name.
def get(i): return one('node.get', id=i)
def kids(i): return get(i).get('children', [])
def kid(i, name): return next(k['id'] for k in kids(i) if k['name'] == name)
def put(i, **props): one('node.set', ids=[i], props=props)
def drop(*ids):
    if ids: one('edit.delete', ids=list(ids))

def find(start):
    """The one top-level frame whose name begins with `start`."""
    ids = [k['id'] for k in kids(page) if k['name'].startswith(start)]
    assert len(ids) == 1, (start, ids)
    return ids[0]

def new(type, parent, name, x, y, w=None, h=None, text=None, **props):
    p = {'type': type, 'parent': parent, 'name': name, 'x': x, 'y': y, 'props': props, 'select': False}
    if w is not None: p['width'] = w
    if h is not None: p['height'] = h
    if text is not None: p['text'] = text
    return one('node.create', **p)['id']

def words(parent, name, s, x, y, size=13, color='#F1ECE2', weight=700):
    return new('text', parent, name, x, y, text=s, fontFamily='Chivo', fontWeight=weight, fontSize=size, fill=color)

def note(frame, label):
    if get(frame).get('annotations'): one('annotation.remove', id=frame)
    one('annotation.add', id=frame, label=label, category='custom-1')

def copy(start, name):
    """A new screen made from the one whose name begins with `start`, on a free spot right of everything on the page."""
    src, boxes = find(start), [get(k['id'])['absoluteBounds'] for k in kids(page)]
    s = get(src)['absoluteBounds']
    d = one('edit.duplicate', ids=[src], dx=max(b['x'] + b['width'] for b in boxes) + 120 - s['x'], dy=0, map=True)
    f = d['map'][str(src)]
    put(f, name=name, interactions=[])
    return f

# ====  the change  ====================================================================================================
OWN = {'J05aq': 'J05aq · Look · the insignia of the Fox'}
ROOT = os.path.join(HERE, '..', '..')
LOCK = next(l for l in open(os.path.join(HERE, 'rank_road_453.py'), encoding='utf-8') if l.startswith('LOCK')).split("'")[1]
CODES = ('J05a', 'J05c', 'J05w', 'J05aq')
# what the game's own list shows for these players: the order, what is locked, the count, the name and the line
js = """const { STATES } = await import('%s/src/journey/debug/states.js'), { view } = await import('%s/src/journey/screens/look/model.js');
console.log(JSON.stringify(Object.fromEntries(%s.map((c) => [c, view(STATES[c].state, STATES[c].params)]))));""" % (ROOT, ROOT, json.dumps(CODES))
VIEW = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', js]))

for name in OWN.values(): drop(*[k['id'] for k in kids(page) if k['name'] == name])
like = lambda f, start: next(k['id'] for k in kids(f) if k['name'].startswith(start))
def b64(path): return base64.b64encode(open(path, 'rb').read()).decode()
def deep(i):
    for k in kids(i): yield k; yield from deep(k['id'])

def fill(f, v, scroll=None):
    """The list of insignia as the game shows it: five wide, five rows in sight."""
    pan = like(f, 'Panel (glass)'); l = kid(pan, 'List (scrolls)'); every = v['tiles']
    tiles = sorted((k['id'] for k in kids(l) if k['name'].startswith('Tile ·')), key=lambda i: (get(i)['y'], get(i)['x']))
    old = [get(i)['name'][7:] for i in tiles]; names = [t['name'] for t in every]
    if scroll is None: scroll = names.index(old[0]) // 5
    part = every[scroll * 5:scroll * 5 + len(tiles)]; assert len(part) == len(tiles), (len(part), len(tiles))
    marked = next(i for i in tiles if get(i)['strokeWeight'] > 1); rest = iter([i for i in tiles if i != marked])
    for n, x in enumerate(part):
        i = marked if x['selected'] or x['inspected'] else next(rest)
        put(i, name='Tile · ' + x['name'], x=12 + n % 5 * 54, y=n // 5 * 54)
        k = next(k['id'] for k in kids(i) if k['name'].startswith('Sticker ·')); one('image.replace', ids=[k], data=b64(os.path.join(ROOT, x['src'].replace('small/', ''))))
        put(k, name='Sticker · ' + x['name'], fills=[{**get(k)['fills'][0], 'opacity': .8 if x['locked'] else 1}])
        drop(*[k['id'] for k in kids(i) if k['name'] in ('Lock', 'On your tanks', 'Icon')])
        if x['locked']: new('vector', i, 'Lock', 35, 32, path=LOCK, fill='#F1ECE2')
        if x['chosen']: new('rectangle', i, 'On your tanks', 30, 0, 18, 18, fill='#7BD88F'); new('vector', i, 'Icon', 34.5, 6, path='M0 3.5L3.2 7L9 0', strokes=['#101112'], fills=[], strokeWeight=2.2)
    for k in kids(pan):
        if k['type'] == 'TEXT':
            t, count = get(k['id']), f"{v['count']['have']} of {v['count']['total']}"
            if k['name'] == 'Count': put(k['id'], characters=count)
            elif t['y'] > 80: put(k['id'], characters=v['head']['line'], name=v['head']['line'])
            else: put(k['id'], characters=v['head']['name'].upper(), name=v['head']['name'].upper())

R = {}
for code in ('J05a', 'J05c', 'J05w'): R[code] = find(code + ' '); fill(R[code], VIEW[code])
R['J05aq'] = f = copy('J05w ', OWN['J05aq'])
row = next(n for n, t in enumerate(VIEW['J05aq']['tiles']) if t['inspected']) // 5
fill(f, VIEW['J05aq'], row - 2)
h = like(f, 'Hangar (the live hall)'); one('image.replace', ids=[h], data=b64(f'{IMG}/hall/look-woodland-foxfire.jpg')); put(h, name='Hangar (the live hall) · look-woodland-foxfire')
for k in list(deep(like(f, 'Units of your loadout'))):
    if k['name'].startswith('Picture · '): one('image.replace', ids=[k['id']], data=b64(f"{IMG}/units/{k['name'][10:].lower()}-woodland-foxfire.webp"))
note(f, "J05aq · The insignia of the Fox (#486), for winning 5 battles in which you built the Fox: a fox with the six rockets of its launcher behind it. A tap shows it on the unit, the flag and the cards, as every look you do not have yet (J05w). Every new unit comes with an insignia of its own. In the same issue Flanker, Long shot and Steel wing were drawn again, with the real Jackal (eight wheels, a turret), Lynx (flat, a wedge turret) and Condor drone (a swept wing) in them.")
for k in kids(page):     # the number of insignia in the notes
    for x in get(k['id']).get('annotations') or []:
        if '116 insignia' in x['label']: note(k['id'], x['label'].replace('116 insignia', '117 insignia'))
shown = R
# ======================================================================================================================

# A screen on top of another one is invisible in `info`: stop before the file is saved.
boxes = {k['id']: (k['name'], get(k['id'])['absoluteBounds']) for k in kids(page)}
for i in shown.values():
    name, a = boxes[i]
    for j, (other, b) in boxes.items():
        if j != i and a['x'] < b['x'] + b['width'] and b['x'] < a['x'] + a['width'] and a['y'] < b['y'] + b['height'] and b['y'] < a['y'] + a['height']:
            sys.exit(f'"{name}" lies on "{other}": move it; nothing was saved')

tool('save_file', path=FILE)

def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

for code, i in shown.items():
    png = base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data'])
    open(os.path.join(SHOTS, code + '.jpg'), 'wb').write(jpeg(png, 86))
    print('picture', code)
if not args.no_prototype:
    print(one('file.exportPrototypeHtml', page=page, path=PROTO).get('warnings'))
    html = open(PROTO, encoding='utf-8').read()
    html = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
                  lambda m: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(m.group(1)), 80)).decode(), html)
    open(PROTO, 'w', encoding='utf-8').write(html)
server.stdin.close()
server.wait()
