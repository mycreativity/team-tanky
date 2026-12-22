#!/usr/bin/env python3
# The Condor's screens and the strike buttons at the right edge (#375, #378): J08l to J08q on the journey page.
#
#   python3 art/brand-v2/condor_375.py
#
# The journey screens are edited in figcraft/team-tanky-brand-v2.figcraft itself (build.mjs does not make them and
# would drop them), and that file is binary. So this change is kept as a script: after a merge, take the other
# branch's .figcraft and run it again. It finds layers by frame and layer name, removes its own six frames first
# (a second run makes no doubles), touches no other frame, and writes screens/J08l..q.jpg and figcraft/prototype.html.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
# img/condor-*.png are cut from the concept art/winged-drone/img/raw/views-d.png (#372), the map ones mirrored.
import argparse, base64, io, json, os, re, subprocess, sys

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
       'J08p · Battle · Condor: the truck\u2019s own bar', 'J08q · Battle · strike buttons on 667 x 375, a build bar open']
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

def rings(f, strength):
    a = circle(f, 'Range · 90 m', T, 90, 1, fill='none', stroke=f'#F1ECE2{strength[0]}', strokeWeight=1.5)
    b = circle(f, 'Range · 40 m', T, 40, 2, fill='none', stroke=f'#F1ECE2{strength[1]}', strokeWeight=1.5, dashes=[6, 6])
    glow(a); glow(b)

def truck(f, index, health):
    sel = new('ellipse', f, 'Selected', T[0] - 37, T[1] - 18, 74, 46, index, fill='none', stroke='#F5C400', strokeWeight=2)
    picture(f, 'Condor (stand-in)', IMG + '/condor-map-loaded.png', T[0] - 30, T[1] - 24, 60, 36, index + 1)
    put(health, x=T[0] - 18, y=T[1] - 33)

def base_screen(name, y):
    """A battle screen made from J08e: its top bar and box control, another ground, one unit selected."""
    src = find('J08e · Battle · fighting')
    s = get(src)
    d = one('edit.duplicate', ids=[src], dx=X - s['absoluteBounds']['x'], dy=y - s['absoluteBounds']['y'], map=True)
    f = d['map'][str(src)]
    put(f, name=name, interactions=[])
    bars = [k['id'] for k in kids(f) if k['name'] == 'Health bar']
    drop = bars[1:] + [k['id'] for k in kids(f) if k['name'] in ('Selected', 'Battle log')]
    one('edit.delete', ids=drop)
    one('image.replace', ids=[kid(f, 'Background')], path=IMG + '/match-wide.jpg')
    return f, bars[0]

below = get(find('J08k · Battle'))['absoluteBounds']
X, Y = below['x'], below['y'] + 460  # under J08k, in the column of the battle screens


# ---- the strike column (#378): two fixed places at the right edge, [Drone] above [Condor]
BW, GAP, TOP, EDGE = 64, 12, 92, 12
COND_Y = TOP + BW + GAP

def quad_icon(f, x, y, col):   # the Kestrel's drone from above: two arms and four rotors
    vector(f, 'Arms', f'M{x + 6} {y + 6}L{x + 16} {y + 16}M{x + 16} {y + 6}L{x + 6} {y + 16}', stroke=col, strokeWeight=2.4, strokeCap='round')
    for dx, dy in ((0, 0), (14, 0), (0, 14), (14, 14)):
        new('ellipse', f, 'Rotor', x + dx + 0.5, y + dy + 0.5, 7, 7, fill='none', stroke=col, strokeWeight=2)

def delta_icon(f, x, y, col):  # the Condor from above: a delta wing with fins on its tips
    pts = lambda dx, dy: f'{x + dx} {y + dy}'
    vector(f, 'Delta', f'M{pts(12, 1)}L{pts(23, 19)}L{pts(23, 14)}M{pts(12, 1)}L{pts(1, 19)}L{pts(1, 14)}M{pts(1, 19)}L{pts(8, 16.5)}L{pts(12, 20)}L{pts(16, 16.5)}L{pts(23, 19)}',
           stroke=col, strokeWeight=2.4, strokeCap='round', strokeJoin='round')

def button(parent, x, y, kind, state='ready', third=''):
    grey, armed = state == 'grey', state == 'armed'
    f = new('frame', parent, f'Strike · {kind} · {state}', x, y, BW, BW, fill='#1C1F22E6', clip=True, cornerRadius=6, cornerStyle='chamfer',
            stroke='#F5C400' if armed else '#50575E', strokeWeight=3 if armed else 1, strokeAlign='inside')
    col = '#8A857C' if grey else '#F1ECE2'
    iy, ly = (7, 31) if third else (11, 38)
    if kind == 'Drone': quad_icon(f, 21, iy, col)
    else: delta_icon(f, 20, iy, col)
    text(f, kind.upper(), kind.upper(), 0, ly, BW, 12, col, 'center')
    if third: text(f, 'Number', third, 0, 46, BW, 14, '#F1ECE2' if grey else '#F5C400', 'center')
    return f

def column(parent, w, drone=('ready', '2'), condor=('ready', ''), dx=0, dy=0):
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
    one('edit.delete', ids=[kid(f, n) for n in ('Dock/Actions', '2 Bisons', 'Label ground (glass)')] + list(extra))

def stage(name, y):
    f, hp = base_screen(name, y)
    no_bar(f, hp)
    return f

T2 = (140, 132)

# ---- J08l: the strike buttons, ready; nothing selected
l = stage('J08l · Battle · strike buttons: Drone and Condor', Y)
plain_truck(l, T, 1)
drone_l, condor_l = column(l, 844)

# ---- J08m: [Condor] armed, two loaded trucks: the reach of each, no truck selected
m = stage('J08m · Battle · Condor armed: the reach of each loaded truck', Y + 460)
for at in (T, T2):
    for metres, col, dashes in ((90, '#F1ECE2b3', None), (40, '#F1ECE280', [6, 6])):
        extra = {'dashes': dashes} if dashes else {}
        glow(circle(m, f'Range · {metres} m', at, metres, 1, fill='none', stroke=col, strokeWeight=1.5, **extra))
plain_truck(m, T, 5)
plain_truck(m, T2, 6)
drone_m, condor_m = column(m, 844, condor=('armed', '2'))
aim = new('rectangle', m, 'Tap the target', 410, 130, 60, 60, fill='#00000000')

# ---- J08n: planning the launch
n = stage('J08n · Battle · Condor: planning the launch', Y + 920)
for metres, col, dashes in ((90, '#F1ECE280', None), (40, '#F1ECE259', [6, 6])):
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
glow(text(n, 'Hint', 'Drag the line to bend it', 360, 345, 298, align='right'))

def sheet(name, y, cols, rows, PW, PH):
    return one('node.create', type='frame', name=name, x=X, y=y, width=16 + cols * (PW + 16), height=8 + rows * (PH + 40),
               props={'fills': [{'type': 'solid', 'color': '#101112'}], 'clip': True}, select=False)['id']

def panel(s, i, cols, PW, PH, caption):
    x, y = 16 + (i % cols) * (PW + 16), 8 + (i // cols) * (PH + 40)
    text(s, 'Caption', f'{i + 1} · {caption}', x, y + 10, size=13, color='#A8A296')
    return new('frame', s, 'State · ' + caption, x, y + 34, PW, PH, fill='#000000', clip=True)

# ---- J08o: every state of the column, each the right edge of the 844 screen at 1:1
o = sheet('J08o · Battle · strike buttons: every state', Y + 1380, 4, 2, 300, 180)
states = [
    ('Ready', dict()),
    ('Drone armed', dict(drone=('armed', '2'))),
    ('Condor armed, two trucks', dict(condor=('armed', '2'))),
    ('No drone ready: seconds', dict(drone=('grey', '12 s'), condor=('ready', '2'))),
    ('Tap the grey Drone', dict(drone=('grey', '12 s'))),
    ('Target out of reach', dict(condor=('armed', ''))),
    ('Condor launched: it goes', dict(condor=None)),
    ('No Kestrel: Condor keeps its place', dict(drone=None)),
]
for i, (caption, st) in enumerate(states):
    p = panel(o, i, 4, 300, 180, caption)
    picture(p, 'Background', IMG + '/match-wide.jpg', 300 - 844, -76, 844, 390, mode='fill')
    column(p, 300, dy=-76, **st)
    if caption == 'Tap the grey Drone': reason(p, 'Next drone in 12 s', 300 - EDGE - BW - 10, TOP - 76 + 24)
    if caption == 'Target out of reach':
        new('ellipse', p, 'Tap', 55, 75, 14, 14, fill='#F1ECE233', stroke='#F1ECE2', strokeWeight=1.5)
        reason(p, 'Drive the Condor closer', 300 - EDGE - BW - 10, COND_Y - 76 + 24)

def drone_tile(dock, state):
    off = state in ('away', 'money')
    paused, loading = state == 'paused', state == 'loading'
    t = new('frame', dock, 'Tile · DRONE · ' + state, 6, 6, 72, 66, fill='#1C1F22E6', clip=True, cornerRadius=6, cornerStyle='chamfer',
            stroke='#F5C400' if loading else '#50575E', strokeWeight=3 if loading else 1, strokeAlign='inside')
    w = new('frame', t, 'Window', 0, 0, 72, 39, fill='#4A5056' if off or loading or paused else '#9A9C98', clip=True)
    if loading or paused:   # the ground turns light from the left as the drone is loaded
        new('rectangle', w, 'Loaded so far', 0, 0, 43, 39, fill='#9A9C98' if loading else '#6E7276')
    pic = picture(w, 'Picture · drone', IMG + '/condor-drone.png', 5, 3, 62, 32)
    if off: put(pic, opacity=0.4)
    if loading or paused:
        new('rectangle', w, 'Bar track', 0, 34, 72, 5, fill='#000000A6')
        new('rectangle', w, 'Bar', 0, 34, 43, 5, fill='#F5C400' if loading else '#A8A296')
    text(t, 'DRONE', 'DRONE', 0, 39.5, 72, 12, '#A8A296' if off or paused else '#F1ECE2', 'center')
    foot, col = {'hq': ('100K', '#F5C400'), 'away': ('At your HQ', '#A8A296'), 'loading': ('4 s', '#F5C400'), 'paused': ('Paused', '#A8A296'), 'money': ('100K', '#F05A44')}[state]
    text(t, 'Foot', foot, 0, 52, 72, 12, col, 'center')
    return t


# ---- J08p: the truck's own bar, each the bottom right corner of the screen at 1:1
PW, PH = 400, 180
q = sheet('J08p · Battle · Condor: the truck\u2019s own bar', Y + 1890, 3, 2, PW, PH)
panels = [
    ('At your own HQ: tap to buy a drone', 'hq', 'match-base.jpg'),
    ('Loading, 10 s', 'loading', 'match-base.jpg'),
    ('Loaded: no button, launch at the edge', 'loaded', 'match-base.jpg'),
    ('Empty, away from the HQ', 'away', 'match-wide.jpg'),
    ('Driven away while loading', 'paused', 'match-wide.jpg'),
    ('At the HQ, short of money', 'money', 'match-base.jpg'),
]
tiles = {}
for i, (caption, state, ground) in enumerate(panels):
    p = panel(q, i, 3, PW, PH, caption)
    picture(p, 'Background', f'{IMG}/{ground}', PW - 844, PH - 390, 844, 390, mode='fill')
    new('ellipse', p, 'Selected', 96, 74, 130, 74, fill='none', stroke='#F5C400', strokeWeight=2)
    picture(p, 'Condor (stand-in)', IMG + ('/condor-map-loaded.png' if state == 'loaded' else '/condor-map-empty.png'), 108, 58, 106, 72)
    if state == 'loaded':   # the selection's line alone, as for any unit without an option
        glow(text(p, 'Condor', 'Condor', PW - 112, PH - 28, 100, align='right'))
        continue
    tw, th = 72, 66
    dw, dh = tw + 12, th + 12
    new('rectangle', p, 'Label ground (glass)', PW - 70, PH - dh - 25, 70, 25, fill='#1C1F22CC')
    text(p, 'Condor', 'Condor', PW - 70, PH - dh - 20, 62, align='right')
    dock = new('frame', p, 'Dock/Actions', PW - dw, PH - dh, dw, dh, fill='#1C1F22BF', stroke='#50575E', strokeWeight=1, strokeAlign='inside', clip=False)
    tiles[state] = drone_tile(dock, state)

# ---- J08q: the smallest screen, 667 x 375, with the widest bar open
src = find('J08c · Battle')
s = get(src)
d = one('edit.duplicate', ids=[src], dx=0, dy=Y + 2390 - s['absoluteBounds']['y'], map=True)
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

# ---- the clicks of the prototype and the notes
goto(condor_l, m)
goto(aim, n)
goto(condor_m, l)
goto(cancel, l)
goto(build, l)

note(l, "J08l · The strike buttons at the right edge (#378): Drone for the Kestrel, Condor for the Condor, nothing selected. Each is 64 x 64 px, 12 px from the safe right edge; Drone at 92 px from the top, Condor at 168 px, on every screen size. The places are fixed: a button that comes or goes never moves the other. Drone shows while the side has a Kestrel, with the drones ready. Condor shows while a Condor with a drone aboard lives, also while it drives or raises its rail; with two such trucks it shows 2. The truck is a flat stand-in from the concept art.")
note(m, "J08m · Condor tapped: it is armed (yellow ring) and no truck needs to be selected. Every loaded truck shows its reach on the ground: solid at 90 m, dashed at 40 m. Here two, so the button says 2. Next: tap the place or the enemy; the nearest loaded truck that reaches it goes. A second tap on the button puts it away, and so does arming Drone. The picture is 200 m wide; a ring does not fit, the rest is found by panning.")
note(n, "J08n · The target is tapped: only the truck that goes keeps its ring. A tap on an enemy unit means the place where it stands now; the drone does not follow it. The line is the route; dragging it pulls one bend, and the handle stays where the finger let go (touch area 44 px). Without a drag it flies straight. The circle is the blast, 14 m radius. The route stops growing at 130 m and the target stays within 90 m. Cross: stop, nothing is launched. Tick: launch; no calling it back. The two sit in the bottom bar, J08b's without Turn, well below the column. Only your own side sees the line and the circle; your circle stays on the target until the drone lands. A truck whose rail is down first raises it (3 s), then launches.")
note(o, "J08o · Every state of the strike buttons; the right edge of the screen at real size. 1: ready, the number of drones ready under Drone. 2 and 3: armed, a yellow ring; only one is armed at a time. 4: no drone ready, Drone is grey with the seconds until the next one. 5: a tap on a grey button arms nothing and says why, in one line beside it. 6: a target out of reach says 'Drive the Condor closer'; Condor stays armed. 7: Condor has no grey state: launched, destroyed or empty it goes, and it is back when a drone is loaded. 8: without a Kestrel, Condor keeps its own place.")
note(q, "J08p · The truck's own bar. Launch is not in it: that is the Condor button at the edge (J08l). 1: empty, within 20 m of your own HQ: Drone, 100K, paid at once. 2: loading takes 10 s; the picture's ground fills from the left with a yellow bar, the seconds left stand in place of the price, ringed in yellow as a unit being built (J08d). The truck must stand still. 3: loaded: only its name, no tile. 4: empty elsewhere: grey, 'At your HQ' in place of the price. 5: driven away while loading: 'Paused', the bar grey. 6: less than 100K: the price is red, as in J08c. Loading takes no place in a build queue.")
note(r, "J08q · The smallest screen, 667 x 375, with a build bar open. The column ends 232 px from the top; a bar with its name line begins at 272 px, the top bar ends at 32 px. The buttons cover no other control here or at 844 x 390.")
tool('save_file', path=FILE)
def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

for key, i in (('J08l', l), ('J08m', m), ('J08n', n), ('J08o', o), ('J08p', q), ('J08q', r)):
    png = base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data'])
    open(os.path.join(SHOTS, key + '.jpg'), 'wb').write(jpeg(png, 86))
print(one('file.exportPrototypeHtml', page=screens_page, path=PROTO).get('warnings'))
page = open(PROTO, encoding='utf-8').read()
page = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
              lambda x: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(x.group(1)), 80)).decode(), page)
open(PROTO, 'w', encoding='utf-8').write(page)
server.stdin.close()
server.wait()
