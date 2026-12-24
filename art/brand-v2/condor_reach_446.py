#!/usr/bin/env python3
# The Condor's reach, 80 to 150 m with a route of at most 200 m (#446): J08m, J08n and J08o changed, J08ai and J08aj new.
# And the truck of today, 5.9 m long (#469): photographed again, and at its own size in J08l and J08p.
#
#   python3 art/brand-v2/condor_reach_446.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# The pictures img/condor-reach-*.jpg and the lines over them (condor_reach_446.json) come from the game itself, valley_04.
# How they were staged, in ?sandbox&debug&preset=high&level=valley_04 through tools/screenshot.mjs --phone --scale 2, the page's own buttons hidden:
#   wide   view=105,118,270  844 x 390  trucks (112,172) and (144,176)  target (80,57), on the enemy that was tapped  bend (56,120)
#   small  view=105,118,270  667 x 375  trucks (112,184) and (144,176)  the same target and bend
#   near   view=84,66,130    844 x 390  trucks (112,186) and (144,176)  target (76,54), no bend
#   units:[[0,'heavy',92,138,-1.5],[0,'lynx',128,128,-1.6],[0,'light',62,84,-1.2],[0,'light',118,82,-1.9],[0,'airdefence',84,156,-1.5],[1,'lynx',70,60,1.6],[1,'heavy',80,57,1.3],[1,'mortar',76,47,1.6],[1,'laser',99,90,1.7]]   (side, kind, x, z, heading; the trucks head -1.57)
# On a busy machine the game lowers its own resolution and the picture is soft: check that tanky.renderer.getPixelRatio() is 2 when it is taken.
# The first truck goes, for it is the nearest of the two that reach the target (sim/bomber.js checkLaunch): 119, 131 and 137 m; the second stands at 135, 135 and 140 m.
# Made from .claude/skills/figcraft-design/template.py. Run it after condor_375.py and airstrike_437.py, should those ever run again,
# and after condor_size_469.py, whose trucks in J08l and J08p it only sets to size.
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
OWN = {'J08ai': 'J08ai · Battle · Condor: a target far from the truck, which is off the screen',
       'J08aj': 'J08aj · Battle · Condor: planning the launch on 667 x 375'}
FAR, NEAR = 150, 80                            # metres from the truck: RULES.bomber reachMax and reachMin; the route at most 200 m (the owner, 23 December 2026)
BONE, YELLOW, YOU = '#F1ECE2', '#F5C400', '#38A6EE'
# What the game itself draws, on valley_04 in the pictures img/condor-reach-*.jpg: its rings, route, blast and handle over the ground, in px of the screen
# (sim/bomber.js launchPlace and routePoints through the game's camera, with the new numbers). "view": metres across the screen.
SEEN = json.load(open(os.path.join(HERE, 'condor_reach_446.json')))

for name in OWN.values():                      # what an earlier run made goes first, so a second run makes no doubles
    drop(*[k['id'] for k in kids(page) if k['name'] == name])

def glow(i):
    """The soft dark edge that keeps a thin line readable on any ground."""
    one('effect.add', ids=[i], effect={'type': 'dropShadow', 'color': '#000000d9', 'offset': [0, 0], 'radius': 3, 'spread': 0, 'visible': True, 'blend': 'normal', 'showBehind': False})
    return i

def goto(i, dest):
    put(i, interactions=[{'trigger': {'type': 'onClick'}, 'actions': [{'type': 'navigate', 'dest': dest}], 'transition': {'type': 'dissolve'}, 'duration_ms': 150, 'easing': 'easeOut'}])

def line(f, name, parts, index, closed=False, **props):
    path = ''.join('M' + 'L'.join(f'{x} {y}' for x, y in p) + ('Z' if closed else '') for p in parts)
    i = one('vector.create', path=path, parent=f, name=name, x=0, y=0, props={'fill': 'none', **props}, select=False)['id']
    one('node.reorder', id=i, index=index)
    return glow(i)

def dot(f, name, at, d, index, **props):
    i = new('ellipse', f, name, at[0] - d / 2, at[1] - d / 2, d, d, **props)
    one('node.reorder', id=i, index=index)
    return i

MARKS = ('Range ·', 'Blast ·', 'Route', 'Target', 'Condor (', 'Handle')   # airstrike_437.py drops the same ones from its copy of J08n

def ground(f, picture, trucks, plan):
    """The ground of a battle screen: the picture, the reach of the first `trucks` loaded trucks, and with `plan` the launch of the first one. The trucks are in the picture."""
    s, i = SEEN[picture], 1
    drop(*[k['id'] for k in kids(f) if k['name'].startswith(MARKS)])
    b = kid(f, 'Background')
    one('image.replace', ids=[b], path=f'{IMG}/condor-reach-{picture}.jpg')
    put(b, x=0, y=0, width=s['size'][0], height=s['size'][1])
    for ring in s['rings'][:trucks]:
        for metres, col, extra in ((FAR, '80' if plan else 'B3', {}), (NEAR, '59' if plan else '80', {'dashes': [5, 5]})):
            if ring[str(metres)]: line(f, f'Range · {metres} m', ring[str(metres)], i, stroke=BONE + col, strokeWeight=1.5, **extra); i += 1
    if plan:
        line(f, 'Blast · 14 m', [s['blast']], i, True, fill=YELLOW + '33', stroke=YELLOW, strokeWeight=2)
        line(f, 'Route', [s['route']], i + 1, stroke=YELLOW, strokeWeight=2.5, strokeCap='round')
        dot(f, 'Target', s['target'], 8, i + 2, fill=YELLOW, stroke='#101112', strokeWeight=1.5)
        if s['handle'][1] < s['size'][1]:
            glow(dot(f, 'Handle (touch 44 px)', s['handle'], 22, i + 3, fill='#1C1F22', stroke=YELLOW, strokeWeight=3))
            dot(f, 'Handle dot', s['handle'], 7, i + 4, fill=BONE)
    return s

def says(f, *changes):
    """The frame's note with each old sentence replaced by the new one, whatever else others changed in it. A note that has the new one already stays."""
    a = b = get(f)['annotations'][0]['label']
    for old, now in changes:
        if now in b: continue
        assert b.count(old) == 1, (old, b)
        b = b.replace(old, now)
    if b != a: note(f, b)

# ---- J08m: armed, the widest view the level allows
m = find('J08m · Battle')
s = ground(m, 'wide', 2, False)
aim = kid(m, 'Tap the target')
put(aim, x=s['target'][0] - 30, y=s['target'][1] - 30)
says(m, ('solid at 90 m, dashed at 60 m.', 'solid at 150 m, dashed at 80 m (#446; first 90 and 60).'),
     ('The picture is 200 m wide; a ring does not fit, the rest is found by panning.',
      "The picture is 270 m wide, the widest the live level allows; a battle opens at 200 m. The camera does not move by itself: a pinch, a pan and a tap on the Owl's map (J08ab) leave the button armed. Straight ahead, a truck and a target up to 146 m apart fit in this view, 176 m on 667 x 375 (J08aj); further apart, or closer in: J08ai."))

# ---- J08n: planning, the same view
n = find('J08n · Battle')
ground(n, 'wide', 1, True)
says(n, ('The route stops growing at 130 m and the target stays within 90 m.',
         'The route stops growing at 200 m and the target stays 80 to 150 m from the truck (#446; first 130, 60 and 90). Any part of the line on the screen can be dragged, not only the handle.'),
     ('The target is tapped: only the truck that goes keeps its ring.', 'The target is tapped: only the truck that goes keeps its ring. Here that is the one in the middle, 119 m away; the other reaches the target too, but stands at 135 m.'))

# ---- J08o: the line for a target too close
o = find('J08o · Battle')
near = [t['id'] for p in kids(o) if p['name'].startswith('State ·') for t in kids(p['id']) if t['name'] == 'Reason' and get(t['id'])['characters'].startswith('Too close')]
assert len(near) == 1, near
put(near[0], characters=f'Too close: at least {NEAR} m')
says(o, ('nearer than 60 m', f'nearer than {NEAR} m'))

# ---- J08l and J08p: the truck of #469 at its own size on the ground it stands on (it had the 1.5 times of the stand-in before it)
l = find('J08l · Battle')
truck = kid(l, 'Condor (model)')
TW = 26                                        # px: 5.9 m where 200 m are 844 px
put(truck, x=170 - TW / 2, y=252 - TW * 236 / 321 / 2, width=TW, height=TW * 236 / 321)
p = find('J08p · Battle')                      # both on the ground of the first: on that of the second it was as large as three trees
one('image.replace', ids=[kid(kid(p, 'State · Empty, or loading: the same'), 'Background')], path=f'{IMG}/match-base.jpg')

# ---- J08ai: an ordinary view at the target; the truck is off the screen
ai = copy('J08n · Battle', OWN['J08ai'])
ground(ai, 'near', 1, True)
at = (472, 360)                                # where the game's own edge marker comes for a truck there (ui/awareness.js)
mark = new('frame', ai, 'Edge marker · the truck (touch 44 px)', at[0] - 22, at[1] - 22, 44, 44, fill='#00000000')
new('frame', mark, 'Edge pill', 9, 10, 26, 24, fill='#1C1F22E6', cornerRadius=6, cornerStyle='chamfer', stroke=YELLOW, strokeWeight=1, strokeAlign='inside')
new('ellipse', mark, 'Edge dot', 15.5, 15.5, 13, 13, fill=YOU, stroke=YELLOW, strokeWeight=1.5, strokeAlign='inside')
goto(mark, n)
note(ai, "J08ai · A target tapped in an ordinary view, 130 m wide; the truck stands 137 m away, off the screen (#446). New here is only the marker at the screen's edge: while the button is armed, every loaded truck outside the view has one, and once a target is chosen only the truck that goes. It is the marker the game has for selected units outside the view (your colour, a yellow ring, 44 px to tap); arming deselects (#457), so nothing pointed at the truck any more, and with 80 and 150 m there is often no circle in view either. A tap on it glides the camera to the truck; the button stays armed and the target stays. It keeps clear of the buttons and of the words above CANCEL and LAUNCH. The line runs off the screen to the truck. Its handle lies outside the view too, but any part of the line can be dragged. The thin line behind the enemy's base is the end of the reach. A target out of reach, too close or in the fog is answered in one line beside the button, as in J08o.")

# ---- J08aj: the smallest screen, the widest view
aj = copy('J08n · Battle', OWN['J08aj'])
W, H = SEEN['small']['size']
put(aj, width=W, height=H)
ground(aj, 'small', 1, True)
for k in kids(aj):
    if k['name'] == 'Top row': put(k['id'], width=W)
    elif k['name'] == 'Power' or k['name'].startswith('Strike ·'): put(k['id'], x=get(k['id'])['x'] - (844 - W))
    elif k['name'] in ('Dock/Actions', 'Hint'): put(k['id'], x=get(k['id'])['x'] - (844 - W), y=get(k['id'])['y'] - (390 - H))
note(aj, "J08aj · J08n on the smallest screen, 667 x 375, in the widest view of 270 m (#446). It shows more of the field from front to back than 844 x 390 does: up to 176 m, so a target at 150 m and its truck fit in one view. The buttons, the bar and the line above it have the places and sizes of J08n, from the right and the bottom edge.")

shown = {'J08l': l, 'J08p': p, 'J08m': m, 'J08n': n, 'J08o': o, 'J08ai': ai, 'J08aj': aj}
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
