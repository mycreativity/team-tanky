#!/usr/bin/env python3
# The Condor's screens and the strike buttons at the right edge (#375, #378, #395), and what the Kestrel's drones show (#396, #397): J08l to J08r on the journey page.
#
#   python3 art/brand-v2/condor_375.py
#
# The journey screens are edited in figcraft/team-tanky-brand-v2.figcraft itself (build.mjs does not make them and
# would drop them), and that file is binary. So this change is kept as a script: after a merge, take the other
# branch's .figcraft and run it again. It finds layers by frame and layer name, removes its own seven frames first
# (a second run makes no doubles), touches no other frame, and writes screens/J08l..r.jpg and figcraft/prototype.html.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
# img/condor-*.png are cut from the concept art/winged-drone/img/raw/views-d.png (#372), the map ones mirrored.
import argparse, base64, io, json, math, os, re, subprocess, sys

from PIL import Image   # the pictures are JPEG as the other screens' (86), the prototype's too (80)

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

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'condor_375', 'version': '1'}})
tool('open_file', path=FILE)
screens_page = next(p['id'] for p in one('page.list') if p['name'].endswith('· Screens'))
one('page.select', id=screens_page)

def get(i):
    return one('node.get', id=i)

def find(name):
    """A top-level frame by its name (ids differ between branches)."""
    ids = one('node.find', name=name, type='frame', limit=10)['ids']
    assert len(ids) == 1, (name, ids)
    return ids[0]

OWN = ['J08l · Battle · strike buttons: Drone and Condor', 'J08m · Battle · Condor armed: the reach of each loaded truck',
       'J08n · Battle · Condor: planning the launch', 'J08o · Battle · strike buttons: every state',
       'J08p · Battle · Condor: the truck\u2019s own bar', 'J08q · Battle · strike buttons on 667 x 375, a build bar open',
       'J08r · Battle · the Kestrel\u2019s drones: buying, and what one was sent at']
for own in OWN:   # what an earlier run made goes first
    for i in one('node.find', name=own, type='frame', limit=100)['ids']:
        one('edit.delete', ids=[i])

def kids(i):
    return get(i).get('children', [])

def kid(i, name):
    return next(k['id'] for k in kids(i) if k['name'] == name)

def new(type, parent, name, x, y, w=None, h=None, index=None, text=None, **props):
    p = {'type': type, 'parent': parent, 'name': name, 'x': x, 'y': y, 'props': props, 'select': False}
    if w is not None: p['width'] = w
    if h is not None: p['height'] = h
    if index is not None: p['index'] = index
    if text is not None: p['text'] = text
    return one('node.create', **p)['id']

def put(i, **props):
    one('node.set', ids=[i], props=props)

def vector(parent, name, path, index=None, **props):
    p = {'path': path, 'parent': parent, 'name': name, 'x': 0, 'y': 0, 'props': {'fill': 'none', **props}, 'select': False}
    i = one('vector.create', **p)['id']
    if index is not None: one('node.reorder', id=i, index=index)
    return i

def picture(parent, name, path, x, y, w, h, index=None, mode='fit'):
    i = one('image.place', path=path, parent=parent, x=x, y=y, width=w, height=h, mode=mode)['id']
    put(i, name=name, x=x, y=y, width=w, height=h)
    if index is not None: one('node.reorder', id=i, index=index)
    return i

def glow(i):
    """The soft dark edge that keeps a thin line or a word readable on any ground."""
    one('effect.add', ids=[i], effect={'type': 'dropShadow', 'color': '#000000d9', 'offset': [0, 0], 'radius': 3, 'spread': 0, 'visible': True, 'blend': 'normal', 'showBehind': False})

def note(frame, label):
    if get(frame).get('annotations'): one('annotation.remove', id=frame)
    one('annotation.add', id=frame, label=label, category='custom-1')

def goto(i, dest):
    put(i, interactions=[{'trigger': {'type': 'onClick'}, 'actions': [{'type': 'navigate', 'dest': dest}], 'transition': {'type': 'dissolve'}, 'duration_ms': 150, 'easing': 'easeOut'}])

def text(parent, name, s, x, y, w=None, size=13, color='#F1ECE2', align='left', font='Chivo', weight=700, index=None):
    props = dict(fontFamily=font, fontWeight=weight, fontSize=size, fill=color, textAlign=align)
    if w: props['textAutoResize'] = 'height'
    return new('text', parent, name, x, y, w, None, index, s, **props)

# The truck stands at T; the picture is drawn 200 m wide: 4.22 px per metre, ground circles squashed by sin 50 deg.
PXM, KY = 844 / 200, 0.766
T = (170, 258)

def circle(parent, name, c, metres, index, **props):
    rx, ry = metres * PXM, metres * PXM * KY
    return new('ellipse', parent, name, c[0] - rx, c[1] - ry, 2 * rx, 2 * ry, index, **props)

def base_screen(name, y):
    """A battle screen made from J08e: its top bar and box control, another ground, one unit selected."""
    src = find('J08e · Battle · fighting')
    s = get(src)
    d = one('edit.duplicate', ids=[src], dx=X - s['absoluteBounds']['x'], dy=y - s['absoluteBounds']['y'], map=True)
    f = d['map'][str(src)]
    put(f, name=name, interactions=[])
    gone = [k['id'] for k in kids(f) if k['name'] in ('Health bar', 'Selected', 'Selection', 'Battle log')]
    if gone: one('edit.delete', ids=gone)
    one('image.replace', ids=[kid(f, 'Background')], path=IMG + '/match-wide.jpg')
    return f

below = get(find('J08j · Battle'))['absoluteBounds']
X, Y = below['x'], below['y'] + 920  # in the column of the battle screens, one place under J08j (J08k went with #410)


# ---- the strike column (#378): two fixed places at the right edge, [Drone] above [Condor]
BW, GAP, TOP, EDGE = 64, 12, 92, 12
COND_Y = TOP + BW + GAP

# The icons, drawn after the drones' models (#395): 44 x 44 units, 38 px with a number, a price or a bar under them, 50 px alone. DARK is the button's own ground.
DARK = '#1C1F22'

def scaled(path, x, y, k):
    """An SVG path (M L H V C and their small letters, z) moved to (x, y) and scaled by k."""
    out, up = [], None
    for tok in re.findall(r'[A-Za-z]|-?\d*\.?\d+', path):
        if tok.isalpha():
            up, n = tok, 0
            out.append(tok)
            continue
        v = float(tok) * k
        if up.isupper(): v += {'H': x, 'V': y}.get(up, (x, y)[n % 2])
        n += 1
        out.append(f'{v:.3f}')
    return ' '.join(out)

def quad_icon(f, x, y, px, col):   # the Kestrel's drone from above: a slim body, four arms, four rotors with a blade
    k = px / 44
    line = lambda name, d, c, w, **o: vector(f, name, scaled(d, x, y, k), stroke=c, strokeWeight=w * k, **o)
    def disc(name, cx, cy, r, **o): new('ellipse', f, name, x + (cx - r) * k, y + (cy - r) * k, 2 * r * k, 2 * r * k, **o)
    corners = ((10, 10), (34, 10), (10, 34), (34, 34))
    line('Arms', ''.join(f'M22 22L{a} {b}' for a, b in corners), col, 3)
    for (a, b), turn in zip(corners, (35, -35, -35, 35)):
        dx, dy = 7.4 * math.cos(math.radians(turn)), 7.4 * math.sin(math.radians(turn))
        disc('Rotor ground', a, b, 8.6, fill=DARK)
        disc('Rotor', a, b, 8.6, fill=col + '38', stroke=col, strokeWeight=1.5 * k, strokeAlign='center')
        line('Blade', f'M{a - dx:.2f} {b - dy:.2f}L{a + dx:.2f} {b + dy:.2f}', col, 2.2, strokeCap='round')
        disc('Hub', a, b, 2.1, fill=col)
    line('Body', 'M19.4 8.5h5.2l3.4 6v15l-2.4 6h-7.2l-2.4-6v-15z', DARK, 1.4, fill=col)
    disc('Camera', 22, 13.6, 2, fill=DARK)
    line('Seams', 'M18.6 19h6.8M18.6 28.5h6.8', DARK, 1.3)
    vector(f, 'Hatch', scaled('M20 21.8h4v4h-4z', x, y, k), fill=DARK + '8C')

def delta_icon(f, x, y, px, col):  # the Condor's drone from above: a slim body, the delta wing with its fins, the propeller behind
    k = px / 44
    line = lambda name, d, c, w, **o: vector(f, name, scaled(d, x, y, k), stroke=c, strokeWeight=w * k, **o)
    vector(f, 'Wing', scaled('M22 13L2.6 31.6v4.2L22 32.2l19.4 3.6v-4.2z', x, y, k), fill=col + '9E')
    line('Leading edge', 'M22 12.4L2.6 31.2M22 12.4L41.4 31.2', col, 2.2)
    line('Flaps', 'M6.5 32.6l10.5-2.2M37.5 32.6l-10.5-2.2M11.5 25.8v5.6M32.5 25.8v5.6', DARK, 1.1)
    line('Fins', 'M2.4 28.8v9M41.6 28.8v9', col, 2.4)
    line('Propeller', 'M15.5 40.6h13', col, 2, strokeCap='round')
    line('Body', 'M22 1.8c2.4 1.6 3.9 5 3.9 9.2v16.6l-1.5 9.4-1 3.8h-2.8l-1-3.8-1.5-9.4V11c0-4.2 1.5-7.6 3.9-9.2z', DARK, 1.3, fill=col)
    line('Seam', 'M18.7 10.5h6.6', DARK, 1.3)
    vector(f, 'Hatch', scaled('M20.3 28.5h3.4l-.6 6h-2.2z', x, y, k), fill=DARK + '99')

def button(parent, x, y, kind, state='ready', third=''):
    """One button, without a word: 'ready' or 'armed' with a number or nothing; 'empty' with its price; 'short': the price, too little money; 'loading' with how far it is, 0..1."""
    grey, armed = state in ('empty', 'short', 'loading'), state == 'armed'
    f = new('frame', parent, f'Strike · {kind} · {state}', x, y, BW, BW, fill='#1C1F22E6', clip=True, cornerRadius=6, cornerStyle='chamfer',
            stroke='#F5C400' if armed else '#50575E', strokeWeight=3 if armed else 1, strokeAlign='inside')
    px = 38 if third else 50
    (quad_icon if kind == 'Drone' else delta_icon)(f, (BW - px) / 2, 5 if third else 7, px, '#8A857C' if grey else '#F1ECE2')
    if state == 'loading':
        new('rectangle', f, 'Bar track', 9, 48, 46, 6, fill='#4A4F54')
        new('rectangle', f, 'Bar', 9, 48, 46 * third, 6, fill='#F5C400')
    elif third: text(f, 'Price' if grey else 'Number', third, 0, 42, BW, 14, '#F05A44' if state == 'short' else '#F5C400', 'center')
    return f

def column(parent, w, drone=('ready', '4'), condor=('ready', ''), dx=0, dy=0):
    x = w - EDGE - BW + dx
    d = button(parent, x, TOP + dy, 'Drone', *drone) if drone else None
    c = button(parent, x, COND_Y + dy, 'Condor', *condor) if condor else None
    return d, c

def reason(parent, s, right, y):
    i = text(parent, 'Reason', s, right - 260, y, 260, 13, '#F1ECE2', 'right')
    glow(i)
    return i

def plain_truck(f, at, index, name='Condor (stand-in)'):
    return picture(f, name, IMG + '/condor-map-loaded.png', at[0] - 30, at[1] - 24, 60, 36, index)

def no_bar(f, *extra):
    gone = [k['id'] for k in kids(f) if k['name'] in ('Dock/Actions', '2 Bisons', 'Label ground (glass)')] + list(extra)
    if gone: one('edit.delete', ids=gone)

def stage(name, y):
    f = base_screen(name, y)
    no_bar(f)
    return f

T2 = (140, 132)

# ---- J08l: the strike buttons, ready; nothing selected
l = stage('J08l · Battle · strike buttons: Drone and Condor', Y)
plain_truck(l, T, 1)
drone_l, condor_l = column(l, 844)

# ---- J08m: [Condor] armed, two loaded trucks: the reach of each, no truck selected
m = stage('J08m · Battle · Condor armed: the reach of each loaded truck', Y + 460)
for at in (T, T2):
    for metres, col, dashes in ((90, '#F1ECE2b3', None), (60, '#F1ECE280', [6, 6])):
        extra = {'dashes': dashes} if dashes else {}
        glow(circle(m, f'Range · {metres} m', at, metres, 1, fill='none', stroke=col, strokeWeight=1.5, **extra))
plain_truck(m, T, 5)
plain_truck(m, T2, 6)
drone_m, condor_m = column(m, 844, condor=('armed', '2'))
aim = new('rectangle', m, 'Tap the target', 410, 130, 60, 60, fill='#00000000')

# ---- J08n: planning the launch
n = stage('J08n · Battle · Condor: planning the launch', Y + 920)
for metres, col, dashes in ((90, '#F1ECE280', None), (60, '#F1ECE259', [6, 6])):
    extra = {'dashes': dashes} if dashes else {}
    glow(circle(n, f'Range · {metres} m', T, metres, 1, fill='none', stroke=col, strokeWeight=1.5, **extra))
B = (440, 160)   # the target
H = (284, 128)   # where the finger let go: the bend
ctrl = (2 * H[0] - (T[0] + B[0]) / 2, 2 * H[1] - (T[1] + B[1]) / 2)
glow(circle(n, 'Blast · 14 m', B, 14, 3, fill='#F5C40033', stroke='#F5C400', strokeWeight=2))
glow(vector(n, 'Route', f'M{T[0]} {T[1] - 6}Q{ctrl[0]} {ctrl[1]} {B[0]} {B[1]}', index=4, stroke='#F5C400', strokeWeight=2.5, strokeCap='round'))
new('ellipse', n, 'Target', B[0] - 4, B[1] - 4, 8, 8, 5, fill='#F5C400', stroke='#101112', strokeWeight=1.5)
plain_truck(n, T, 6)
plain_truck(n, T2, 7)
glow(new('ellipse', n, 'Handle (touch 44 px)', H[0] - 11, H[1] - 11, 22, 22, 8, fill='#1C1F22', stroke='#F5C400', strokeWeight=3))
new('ellipse', n, 'Handle dot', H[0] - 3.5, H[1] - 3.5, 7, 7, 9, fill='#F1ECE2')
drone_n, condor_n = column(n, 844, condor=('armed', '2'))
src = find('J08b · Battle · placing')
bdock = kid(src, 'Dock/Actions')
d = one('edit.duplicate', ids=[bdock], map=True)
dock = d['map'][str(bdock)]
one('node.reparent', ids=[dock], parent=n)
turn = kid(dock, 'Tile · TURN')
cancel = next(k['id'] for k in kids(dock) if 'CANCEL' in k['name'])
build = next(k['id'] for k in kids(dock) if 'BUILD' in k['name'])
one('edit.delete', ids=[turn])
put(dock, x=670, y=316, width=174, height=74)
put(cancel, name='Tile · CANCEL → J08l', x=6, y=6)
put(build, name='Tile · LAUNCH → J08l', x=72, y=6)
put(kid(build, 'BUILD'), characters='LAUNCH', name='LAUNCH')
glow(text(n, 'Hint', 'Drag the line to bend it', 538, 294, 298, align='right'))

def sheet(name, y, cols, rows, PW, PH):
    return one('node.create', type='frame', name=name, x=X, y=y, width=16 + cols * (PW + 16), height=8 + rows * (PH + 40),
               props={'fills': [{'type': 'solid', 'color': '#101112'}], 'clip': True}, select=False)['id']

def panel(s, i, cols, PW, PH, caption):
    x, y = 16 + (i % cols) * (PW + 16), 8 + (i // cols) * (PH + 40)
    text(s, 'Caption', f'{i + 1} · {caption}', x, y + 10, size=13, color='#A8A296')
    return new('frame', s, 'State · ' + caption, x, y + 34, PW, PH, fill='#000000', clip=True)

# ---- J08o: every state of the column, each the right edge of the 844 screen at 1:1
o = sheet('J08o · Battle · strike buttons: every state', Y + 1380, 4, 4, 300, 180)
states = [
    ('Ready', dict()),
    ('Drone armed', dict(drone=('armed', '4'))),
    ('Condor armed, two trucks loaded', dict(condor=('armed', '2'))),
    ('Two trucks, one of them loaded', dict(condor=('ready', '1'))),
    ('Empty: a tap buys', dict(drone=('empty', '100K'), condor=('empty', '100K'))),
    ('Loading', dict(drone=('loading', 0.35), condor=('loading', 0.7))),
    ('Empty, too little money: tapped', dict(condor=('short', '100K'))),
    ('Tapped while it loads', dict(condor=('loading', 0.7))),
    ('Target out of reach', dict(condor=('armed', ''))),
    ('No Kestrel: Condor keeps its place', dict(drone=None)),
    ('No Condor: Drone keeps its place', dict(condor=None)),
    ('Target too close', dict(condor=('armed', ''))),
    ('Target in the fog', dict(condor=('armed', ''))),
    ('No connection: tapped', dict(condor=('empty', '100K'))),
]
REFUSED = {'Target out of reach': 'Drive the Condor closer', 'Target too close': 'Too close: at least 60 m', 'Target in the fog': 'Only at a place you see',
           'No connection: tapped': 'Not connected'}
for i, (caption, st) in enumerate(states):
    p = panel(o, i, 4, 300, 180, caption)
    picture(p, 'Background', IMG + '/match-wide.jpg', 300 - 844, -76, 844, 390, mode='fill')
    column(p, 300, dy=-76, **st)
    if 'too little' in caption: reason(p, 'Not enough money', 300 - EDGE - BW - 10, COND_Y - 76 + 24)
    if caption == 'Tapped while it loads': reason(p, 'Drone aboard in 8 s', 300 - EDGE - BW - 10, COND_Y - 76 + 24)
    if caption in REFUSED:
        if caption.startswith('Target'): new('ellipse', p, 'Tap', 55, 75, 14, 14, fill='#F1ECE233', stroke='#F1ECE2', strokeWeight=1.5)
        reason(p, REFUSED[caption], 300 - EDGE - BW - 10, COND_Y - 76 + 24)

# ---- J08p: the truck's own bar, each the bottom right corner of the screen at 1:1
PW, PH = 400, 180
q = sheet('J08p · Battle · Condor: the truck\u2019s own bar', Y + 2330, 2, 1, PW, PH)
for i, (caption, truck, ground) in enumerate([('With its drone', 'loaded', 'match-base.jpg'), ('Empty, or loading: the same', 'empty', 'match-wide.jpg')]):
    p = panel(q, i, 2, PW, PH, caption)
    picture(p, 'Background', f'{IMG}/{ground}', PW - 844, PH - 390, 844, 390, mode='fill')
    new('ellipse', p, 'Selected', 96, 74, 130, 74, fill='none', stroke='#F5C400', strokeWeight=2)
    picture(p, 'Condor (stand-in)', f'{IMG}/condor-map-{truck}.png', 108, 58, 106, 72)
    glow(text(p, 'Condor', 'Condor', PW - 112, PH - 28, 100, align='right'))   # the selection's line alone, as for any unit without an option

# ---- J08q: the smallest screen, 667 x 375, with the widest bar open
src = find('J08c · Battle')
s = get(src)
d = one('edit.duplicate', ids=[src], dx=0, dy=Y + 2610 - s['absoluteBounds']['y'], map=True)
r = d['map'][str(src)]
put(r, name='J08q · Battle · strike buttons on 667 x 375, a build bar open', interactions=[], width=667, height=375, x=X)
put(kid(r, 'Background'), x=-88, y=-8)
put(kid(r, 'Top row'), width=667)
keep = {'Background', 'Top row', 'Control/Box', 'icon/select', 'Dock/Actions'}
rest = [k for k in kids(r) if k['name'] not in keep]
if rest: one('edit.delete', ids=[k['id'] for k in rest])
dk = get(kid(r, 'Dock/Actions'))
put(dk['id'], x=667 - dk['width'], y=375 - dk['height'])
column(r, 667)

# ---- J08r: the Kestrel's drones (#396, #397): what [Drone] says in the air, and the mark on what a drone was sent at; the right part of the 844 screen at 1:1
KW, KH, OFF = 460, 180, 844 - 460
u = sheet('J08r · Battle · the Kestrel\u2019s drones: buying, and what one was sent at', Y + 2610 + 375 + 85, 3, 3, KW, KH)
ENEMY, PLACE, ORANGE = (485 - OFF, 157 - 76), (200, 120), '#FF7A2E'   # ORANGE: the ring every attack order puts on its target

def unit_ring(p, at, dashed=False):
    """The ring of an attack order (render/tank_view.js ATTACK_RING): round the enemy, dashed while your side does not see it."""
    glow(new('ellipse', p, 'Target', at[0] - 17, at[1] - 13, 34, 26, fill='none', stroke=ORANGE, strokeWeight=2.6, **({'dashes': [4.5, 3.5]} if dashed else {})))

def place_ring(p, at):
    """The Condor's circle on the ground, at the size of the circle a watching drone flies: 6 m."""
    rx, ry = 6 * PXM, 6 * PXM * KY
    glow(new('ellipse', p, 'Place · 6 m', at[0] - rx, at[1] - ry, 2 * rx, 2 * ry, fill='#F5C40033', stroke='#F5C400', strokeWeight=2))

def flying(p, at):
    quad_icon(p, at[0] - 8, at[1] - 8, 16, '#F1ECE2')

for i, (caption, st, said) in enumerate([
    ('Rack empty, two drones still in the air: two places', ('empty', '50K'), None),
    ('Too little money: tapped', ('short', '100K'), 'Not enough money'),
    ('All four in the air: tapped', ('empty', ''), 'All drones are in the air'),
    ('Tapped while the rack loads', ('loading', 0.52), 'Drones aboard in 12 s'),
    ('Sent at an enemy: the mark stays on it', ('ready', '3'), None),
    ('That enemy is out of sight: where the drone goes', ('ready', '3'), None),
    ('Sent to a place: the mark on the ground', ('ready', '3'), None),
    ('Tapped an enemy just gone into the fog', ('armed', '4'), 'Not a target you see'),
    ('Tapped a place too far away', ('armed', '4'), "Out of the drones' reach"),
]):
    p = panel(u, i, 3, KW, KH, caption)
    picture(p, 'Background', IMG + '/match-wide.jpg', -OFF, -76, 844, 390, mode='fill')
    if i == 4: unit_ring(p, ENEMY); flying(p, (40, 40))
    if i == 5: unit_ring(p, (150, 60), dashed=True); flying(p, (90, 95))
    if i == 6: place_ring(p, PLACE); flying(p, (150, 70))
    if i >= 7: glow(new('ellipse', p, 'Refused', PLACE[0] - 13, PLACE[1] - 10, 26, 20, fill='none', stroke='#D9483B', strokeWeight=3))
    button(p, KW - EDGE - BW, TOP - 76, 'Drone', *st)
    if said: reason(p, said, KW - EDGE - BW - 10, TOP - 76 + 24)

# ---- the clicks of the prototype and the notes
goto(condor_l, m)
goto(aim, n)
goto(condor_m, l)
goto(cancel, l)
goto(build, l)

note(l, "J08l · The strike buttons at the right edge (#378, #395): the Kestrel's drone above, the Condor's below, nothing selected. Each is 64 x 64 px, 12 px from the safe right edge; the upper at 92 px from the top, the lower at 168 px, on every screen size. They carry no words: the icons are drawn after the drones' models. The places are fixed: a button that comes or goes never moves the other, and it changes its state in place. The upper shows while the side has a Kestrel, with the drones ready; the lower while it has a Condor. The truck is a flat stand-in from the concept art.")
note(m, "J08m · The Condor's button tapped: it is armed (yellow ring) and no truck needs to be selected. Every loaded truck shows its reach on the ground: solid at 90 m, dashed at 60 m. Here two are loaded, so the button says 2. Next: tap the place or the enemy; the nearest loaded truck that reaches it goes. A second tap on the button puts it away, and so does arming the Drone's. The picture is 200 m wide; a ring does not fit, the rest is found by panning.")
note(n, "J08n · The target is tapped: only the truck that goes keeps its ring. A tap on an enemy unit means the place where it stands now; the drone does not follow it. The line is the route; dragging it pulls one bend, and the handle stays where the finger let go (touch area 44 px). Without a drag it flies straight. The circle is the blast, 14 m radius. The route stops growing at 130 m and the target stays within 90 m. Cross: stop, nothing is launched. Tick: launch; no calling it back. The two sit in the bottom bar, J08b's without Turn, well below the column. Only your own side sees the line and the circle; your circle stays on the target until the drone lands.")
note(o, "J08o · Every state of the strike buttons; the right edge of the screen at real size. Ready: the icon, with the number ready; the Condor shows a number only with two trucks, and then how many are loaded. Armed: a yellow ring; only one is armed at a time. Empty: a grey icon and the price; a tap buys, paid at once: a new winged drone for 100K, a rack of four small ones for 100K, 25K for each empty place (J08r). Loading: a grey icon and a yellow bar that fills, no seconds. Too little money: the price is red and a tap says why, in one line beside the button. A tap while it loads says how long; with a second, empty truck it buys that one's drone. With both trucks empty each tap loads one; the bar is that of the first to be ready. A target out of reach says 'Drive the Condor closer' and the button stays armed; so does one nearer than 60 m or in the fog. Every refusal is one such line, never a word in the button. Lines for a tap that crosses a change on the server: 'No Condor with a drone', 'It has a drone already', 'That bend makes the route too long'. Without a Kestrel or without a Condor the other keeps its own place.")
note(q, "J08p · The truck's own bar: only its name, with a drone, without one and while one loads. Launching and buying are both the button at the edge (J08l, J08o). The truck stays where it launched; the next drone loads anywhere, also while it drives.")
note(r, "J08q · The smallest screen, 667 x 375, with a build bar open. The column ends 232 px from the top; a bar with its name line begins at 272 px, the top bar ends at 32 px. The buttons cover no other control here or at 844 x 390.")
note(u, "J08r · What the Kestrel's drones show (#396, #397). The truck comes with four and makes none itself. With none aboard the button is grey with the price of the empty places, 25K each: 100K for a whole rack, less while drones are in the air, because they keep their place (1). A tap buys, paid at once; all of them come aboard together after 25 s, also while the truck drives. A tap that does nothing says why in one line (2, 3, 4). With two Kestrels the number is that of both together; with both empty each tap loads one. A tap within 44 px of an enemy sends the drone at the nearest one, and a unit beside a building goes before the building: the ring of every attack order stays on it until the drone has struck, turns back or is lost (5), and dashed at the place the drone flies to while your side does not see the enemy (6). Such a drone attacks nothing else. A tap clear of every enemy is a place: the Condor's circle on the ground, 6 m, as wide as the drone circles (7); there the drone picks its own target. A tap on an enemy that went out of sight a moment ago sends nothing and says so; the button stays armed (8). The same for a place no truck's drones reach (9). A tap just as the last drone leaves: 'No drone ready'. Only your own side sees the marks.")
tool('save_file', path=FILE)
def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

for key, i in (('J08l', l), ('J08m', m), ('J08n', n), ('J08o', o), ('J08p', q), ('J08q', r), ('J08r', u)):
    png = base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data'])
    open(os.path.join(SHOTS, key + '.jpg'), 'wb').write(jpeg(png, 86))
print(one('file.exportPrototypeHtml', page=screens_page, path=PROTO).get('warnings'))
page = open(PROTO, encoding='utf-8').read()
page = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
              lambda x: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(x.group(1)), 80)).decode(), page)
open(PROTO, 'w', encoding='utf-8').write(page)
server.stdin.close()
server.wait()
