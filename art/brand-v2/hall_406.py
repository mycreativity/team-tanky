#!/usr/bin/env python3
# The hangar as a real hall (#405, #406): its pictures behind every screen that shows the hangar, the roller door, the camera that goes
# round on the unit page (J04e to J04l) and the full screen (J04o).
#
#   python3 art/brand-v2/hall_406.py
#
# Kept as a script for the reason given in condor_375.py: the journey screens live in the binary .figcraft and build.mjs would drop them.
# After a merge, take the other branch's .figcraft and run this again: it finds layers by frame and layer name and removes what an earlier
# run made first. img/hall/*.jpg are the live stage without its screens (?journey=1&screen=J03b and so on, the layers hidden).
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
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

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'hall_406', 'version': '1'}})
tool('open_file', path=FILE)
screens_page = next(p['id'] for p in one('page.list') if p['name'].endswith('· Screens'))
one('page.select', id=screens_page)

def get(i): return one('node.get', id=i)
def kids(i): return get(i).get('children', [])
def kid(i, name): return next(k['id'] for k in kids(i) if k['name'] == name)
def like(i, start): return next(k['id'] for k in kids(i) if k['name'].startswith(start))
def put(i, **props): one('node.set', ids=[i], props=props)
def drop(*ids): one('edit.delete', ids=list(ids))

TOP = kids(screens_page)
def find(start):
    """A top-level frame by the beginning of its name."""
    ids = [k['id'] for k in TOP if k['name'].startswith(start)]
    assert len(ids) == 1, (start, ids)
    return ids[0]

def new(type, parent, name, x, y, w=None, h=None, index=None, text=None, **props):
    p = {'type': type, 'parent': parent, 'name': name, 'x': x, 'y': y, 'props': props, 'select': False}
    if w is not None: p['width'] = w
    if h is not None: p['height'] = h
    if index is not None: p['index'] = index
    if text is not None: p['text'] = text
    return one('node.create', **p)['id']

def text(parent, s, x, y, w=None, size=14, color='#F1ECE2', align='left', weight=400, display=False, name=None, index=None):
    props = dict(fontFamily='Big Shoulders Display' if display else 'Chivo', fontWeight=900 if display else weight, fontSize=size, fill=color, textAlign=align)
    if w: props['textAutoResize'] = 'height'
    return new('text', parent, name or s, x, y, w, None, index, s, **props)

def copy(src, parent, x, y, name=None):
    d = one('edit.duplicate', ids=[src], map=True)
    i = d['map'][str(src)]
    one('node.reparent', ids=[i], parent=parent)
    put(i, x=x, y=y, **({'name': name} if name else {}))
    return i

def frame_from(start, name, x, y):
    src = find(start)
    b = get(src)['absoluteBounds']
    d = one('edit.duplicate', ids=[src], dx=x - b['x'], dy=y - b['y'], map=True)
    i = d['map'][str(src)]
    put(i, name=name, interactions=[])
    if get(i).get('annotations'): one('annotation.remove', id=i)
    return i

def note(frame, label):
    if get(frame).get('annotations'): one('annotation.remove', id=frame)
    one('annotation.add', id=frame, label=label, category='custom-1')

def goto(i, dest):
    put(i, interactions=[{'trigger': {'type': 'onClick'}, 'actions': [{'type': 'navigate', 'dest': dest}], 'transition': {'type': 'dissolve'}, 'duration_ms': 150, 'easing': 'easeOut'}])

def glow(i, radius=3):
    one('effect.add', ids=[i], effect={'type': 'dropShadow', 'color': '#000000d9', 'offset': [0, 0], 'radius': radius, 'spread': 0, 'visible': True, 'blend': 'normal', 'showBehind': False})

HALL = os.path.join(IMG, 'hall')
ICONS = open(os.path.join(HERE, 'lib', 'icons_solid.mjs'), encoding='utf-8').read()
icon = lambda name: re.search(rf"^  {name}: '([^']+)'", ICONS, re.M).group(1)

# ---- what an earlier run made goes first
for k in TOP:
    if k['name'].startswith('J04o '): drop(k['id'])
TOP = kids(screens_page)

# ---- the hall behind the screens: the picture's layer keeps its place, its name says what it is now
BEHIND = {
    'hub-new-player': ['J03a ', 'J11d ', 'J04a ', 'J03c ', 'J03i '],
    'drive-in': ['J03d '],
    'hub': ['J03b ', 'J03g ', 'Edge · Hangar', 'J10a ', 'J10b ', 'J10c ', 'J03e ', 'J03f ', 'J03h ', 'J11a ', 'J11b ', 'J11c ', 'J05d ', 'J04b ', 'J04c ', 'J04d ', 'J04m ', 'J04n ', 'Edge · Loadout'],
    'hub-door-shut': ['J06 '],
    'unit': ['J04e ', 'J04f ', 'J04k ', 'J04l '],
    'unit-from-behind': ['J04g ', 'Edge · Unit page'],
    'lift': ['J04h '],
    'unit-locked': ['J04i ', 'J10d '],
    'first-look': ['J02b '], 'look-wolf': ['J05a '], 'look-desert': ['J05b '], 'look-eagle': ['J05c '], 'look-rust-jackal': ['J05e '], 'look-desert-jackal': ['J05f '],
}
NAMES = ('Hangar', 'Background')
changed = {}
def behind(frame, picture):
    layer = next(k['id'] for k in kids(frame) if k['name'].startswith(NAMES) and k['type'] == 'RECTANGLE')
    data = base64.b64encode(open(os.path.join(HALL, picture + '.jpg'), 'rb').read()).decode()
    one('image.replace', ids=[layer], data=data)
    put(layer, name=f'Hangar (the live hall) · {picture}')
for picture, starts in BEHIND.items():
    for start in starts:
        f = find(start)
        behind(f, picture)
        changed[f] = {'Edge · Hangar': 'S1', 'Edge · Loadout': 'S2', 'Edge · Unit page': 'S3'}.get(start, start.strip())

# ---- the unit page: Full screen and Roller door beside Back; the hint
def steel(f, back, name, picture, x):
    b = copy(back, f, x, 6, name)
    put(b, interactions=[], clip=False)
    drop(kid(b, 'Icon'))
    v = one('vector.create', path=icon(picture), parent=b, name='Icon', x=0, y=0, props={'fill': '#F1ECE2', 'stroke': 'none'}, select=False)['id']
    g = get(v)
    put(v, x=(52 - g['width']) / 2, y=(52 - g['height']) / 2)
    return b
UNIT = ['J04e ', 'J04f ', 'J04g ', 'J04h ', 'J04i ', 'J04k ', 'J04l ', 'Edge · Unit page']
fulls = []
for start in UNIT:
    f = find(start)
    old = [k['id'] for k in kids(f) if k['name'].startswith(('Button/Full screen', 'Button/Roller door'))]
    if old: drop(*old)
    back = like(f, 'Button/Back')
    x = get(back)['x']
    fulls.append(steel(f, back, 'Button/Full screen (steel) → J04o', 'fullscreen', x + 60))
    steel(f, back, 'Button/Roller door (steel)', 'rollerDoor', x + 120)
    dim = [k['id'] for k in kids(f) if k['name'].startswith(('Dimmed', 'Dialog'))] # J04k: the question stays over all of it
    for i in dim: one('node.reparent', ids=[i], parent=f)
    turn = [k['id'] for k in kids(f) if k['name'] == 'Turn']
    if start in ('J04g ', 'Edge · Unit page'): # looked round already: the hint has done its work
        if turn: drop(*turn)
        continue
    for t in turn:
        words = next(k['id'] for k in kids(t) if k['type'] == 'TEXT')
        if get(words)['characters'] != 'DRAG TO LOOK ROUND':
            arrows = [k['id'] for k in kids(t) if k['name'] == 'Icon']
            put(words, characters='DRAG TO LOOK ROUND')
            put(t, x=170, width=200)
            put(words, width=200)
            left, right = sorted(arrows, key=lambda i: get(i)['x'])
            put(left, x=8); put(right, x=186)

# ---- J04o: the full screen
src = get(find('J04e '))['absoluteBounds']
low = max(b['y'] + b['height'] for b in (get(k['id'])['absoluteBounds'] for k in TOP) if b['x'] < src['x'] + src['width'] and b['x'] + b['width'] > src['x'])
o = frame_from('J04e ', 'J04o · Unit · full screen', src['x'], low + 70)
drop(*[k['id'] for k in kids(o) if not k['name'].startswith('Hangar')])
behind(o, 'full-screen')
tag = new('frame', o, 'Line · how to leave (goes after 3.6 s)', 354, 350, 136, 24, fill='#101112B8', cornerRadius=6, cornerStyle='chamfer')
put(text(tag, 'TAP TO GO BACK', 0, 5, 136, 12, align='center', weight=700), letterSpacing=1.2)
goto(o, find('J04e '))
for b in fulls: goto(b, o)
changed[o] = 'J04o'

# ---- the notes
HALL_NOTE = ' The hall (#405): a modelled hangar with baked light in place of the painting and the turntable; units stand on a flat lift in the floor, nose to the player, and the camera goes round.'
def renote(start, *swaps, add=''):
    f = find(start)
    have = get(f).get('annotations') or []
    old = have[0]['label'] if have else start.strip() + ' ·'
    for a, b in swaps: old = old.replace(a, b)
    if '(#405)' not in old: old += HALL_NOTE + add
    note(f, old)
ON = (('on the turntable', 'on the lift'), ('onto the turntable', 'onto the lift'), ('The turntable is empty', 'The lift is empty'), ('the turntable can be dragged', 'the camera can be dragged'), ('Turntable and bays', 'Lift and bays'), ('Camera fixed.', 'The camera stands still.'))
HUB = ' The hub is a fairly full hangar: five bays, crates, drums, tools, a ladder. Drag: the camera goes 42 degrees to either side and 16 up. A tap on the roller door opens or shuts it (1.5 s up, 1.9 s down, with its motor) and that is kept.'
for start in ('J03a ', 'J03b ', 'J03g ', 'Edge · Hangar'): renote(start, *ON, add=HUB)
renote('J03d ', *ON, add=' A shut roller door goes up first: 0.85 s before the unit drives, and it shuts again behind it.')
renote('J06 ', *ON, add=' The roller door rolls down while the search runs and goes up when the opponent is there; after Cancel it is as the player left it.')
renote('J04e ', ('drag = 360 degrees, with a little run-out', 'a drag sideways takes the camera all the way round it, a drag up or down lower or higher, both with a little run-out; two fingers (or the wheel) come closer; a double tap goes back to the first view'), *ON,
       add=' On this page the hall is empty: no parked units, no equipment. Beside Back, 8 px apart, two more steel buttons of 52 x 52 px: Full screen (J04o) and Roller door. The hint "Drag to look round" goes at the first drag and stays away.')
renote('J04g ', ('Turned by hand: the angle shows while dragging, then the hint returns.', 'Looked round by hand: here from behind and a little above; the hint is gone. No angle in degrees any more: it is the camera that moves.'))
renote('J04h ', ('The turntable is also a lift', 'The plate in the floor is a lift'), ('the gap in the ring glows amber', 'the gap in the floor glows amber'), *ON)
renote('J04i ', *ON)
renote('J02b ', ('The tank can be turned by dragging.', 'A drag takes the camera round the tank.'))
renote('J05a ', ('Drag to turn the tank.', 'Drag to look round the tank.'))
renote('J10d ', *ON)
renote('Edge · Unit page', ('the turntable stays in the middle of what is left', 'the unit stays in the middle of what is left'))
note(o, 'J04o · Full screen, from the button beside Back on the unit page (#408). Every plate and button goes (240 ms) and the unit glides to the middle of the screen, seen from where the player stood. The same drag, pinch and double tap. Without a finger for 2.6 s the camera strolls round the unit, 7 degrees a second (not with reduced motion). "Tap to go back" stands there for 3.6 s. A tap, or the phone\'s back button, brings the page back as it was.')

tool('save_file', path=FILE)

def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

for i, key in changed.items():
    png = base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data'])
    open(os.path.join(SHOTS, key + '.jpg'), 'wb').write(jpeg(png, 86))
print(len(changed), 'screens:', ' '.join(sorted(changed.values())))
if not args.no_prototype:
    print(one('file.exportPrototypeHtml', page=screens_page, path=PROTO).get('warnings'))
    html = open(PROTO, encoding='utf-8').read()
    html = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
                  lambda m: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(m.group(1)), 80)).decode(), html)
    open(PROTO, 'w', encoding='utf-8').write(html)
server.stdin.close()
server.wait()
