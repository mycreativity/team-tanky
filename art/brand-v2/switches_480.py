#!/usr/bin/env python3
# What a player sees of the owner's switches (#480): J00d, J00e, J03j, J03k and J04r.
#
#   python3 art/brand-v2/switches_480.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# Copied from .claude/skills/figcraft-design/template.py.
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
OWN = {'J00d': 'J00d · Closed for maintenance', 'J00e': 'J00e · Update the game', 'J03j': 'J03j · Hangar · a message of ours',
       'J03k': 'J03k · Hangar · closed for a moment', 'J04r': 'J04r · Loadout · a unit that is off for now'}

for name in OWN.values():                      # what an earlier run made goes first, so a second run makes no doubles
    drop(*[k['id'] for k in kids(page) if k['name'] == name])

def named(parent, start):
    """The one layer directly in `parent` whose name begins with `start`."""
    ids = [k['id'] for k in kids(parent) if k['name'].startswith(start)]
    assert len(ids) == 1, (start, ids)
    return ids[0]

def start_screen(code, line, text, button, below, says):
    f = copy('J00c · No connection', OWN[code])
    put(named(f, 'STEEL'), characters=line)
    put(named(f, 'Building'), characters=text)
    b = named(f, 'Button · TRY AGAIN')
    put(kid(b, 'TRY AGAIN'), characters=button)
    put(named(f, 'It tries'), characters=below)
    note(f, says)
    return f

AT = 'Open again at about 22:15.'
d = start_screen('J00d', 'CLOSED FOR A MOMENT', f'We are working on the game. {AT}', 'TRY AGAIN', 'The game opens by itself when we are done.',
    'J00d · The owner closed the game for maintenance (#480), and the player opens the app. The time only when the owner gave one. It asks again every 10 seconds by itself, or at once with Try again; then the hangar, J03b. A battle that runs is played to its end.')
e = start_screen('J00e', 'UPDATE THE GAME', 'This version is too old to play with others.', 'UPDATE', 'You keep your rank, your units and your look.',
    'J00e · The app is older than the oldest version that may play (#480). Update: the download of J00b, or the page of the game in the store when the app itself is too old. Never during a battle.')

# the hangar with a message
j = copy('J03b · Hub', OWN['J03j'])
bar = new('frame', j, 'Message · from us', 262, 98, 570, 46, fill='#1C1F22F2', stroke='#50575E', strokeWeight=1, strokeAlign='inside', cornerRadius=8, cornerStyle='chamfer', clip=False)
new('rect', bar, 'Edge', 1, 8, 3, 30, fill='#F5C400')
words(bar, 'Text', 'Tonight at 22:00 the game is closed for ten minutes.', 18, 15, 13)
words(bar, 'Close', '×', 543, 7, 24, '#A8A296', 400)
note(j, 'J03j · A message of the owner (#480), at most 120 characters: on two lines when it does not fit on one. In the hangar only, from and until a time. The cross takes it away, and that message does not come back. No battle, search or purchase waits for it.')

# the hangar while the game is closed
k = copy('J03b · Hub', OWN['J03k'])
put(kid(k, 'Wall lamp (battle ready)'), visible=False)
put(kid(k, 'Button/Battle'), opacity=0.35)
plate = new('frame', k, 'Closed', 572, 322, 264, 56, fill='#1C1F22F2', stroke='#50575E', strokeWeight=1, strokeAlign='inside', cornerRadius=8, cornerStyle='chamfer', clip=False)
words(plate, 'Title', 'Closed for a moment', 16, 10, 15)
words(plate, 'Text', AT, 16, 31, 13, '#A8A296', 400)
note(k, 'J03k · The owner closed the game while the player is in the hangar (#480). Into battle cannot be tapped and a search stops; loadout, look and friends still work. When it opens the button is back by itself. In place of the line at the top of today.')

# a unit that is off
u = copy('J04c · Loadout', OWN['J04r'])
six = named(u, 'Loadout · six places')
place = named(six, 'Place 2')
put(named(place, 'Picture'), opacity=0.3)
off = new('frame', place, 'Off', 21, 36, 40, 20, fill='#1C1F22F2', stroke='#F5C400', strokeWeight=1, strokeAlign='inside', cornerRadius=5, cornerStyle='chamfer', clip=False)
words(off, 'Text', 'OFF', 9, 3, 12, '#F5C400')
put(named(six, '2 · JACKAL'), characters='2 · JACKAL, OFF FOR NOW')
put(named(six, 'Tap another unit'), characters='Not in new battles. You keep it, and its place.')
note(u, 'J04r · The owner switched a unit off (#480): it keeps its place and cannot be taken into a new battle; the player starts with the others. Everywhere the unit has a tile it says OFF. When it is on again nothing has to be done. In a loadout with only units that are off, Into battle asks for another unit first.')

shown = {'J00d': d, 'J00e': e, 'J03j': j, 'J03k': k, 'J04r': u}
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
