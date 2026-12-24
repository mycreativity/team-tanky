#!/usr/bin/env python3
# The Vulture, a bomber on request (#437): J08ad to J08ag. And every strike button 48 x 48 in place of 64 x 64, on the Condor's and the Owl's screens too.
# After condor_375.py or owl_390.py, run this one again: they make the buttons at the old size.
#
#   python3 art/brand-v2/airstrike_437.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
import argparse, base64, io, json, math, os, re, subprocess, sys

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
OWN = {'J08ad': 'J08ad · Battle · Vulture: drawing the strip', 'J08ae': 'J08ae · Battle · Vulture: the strip lies, send it',
       'J08af': 'J08af · Battle · Vulture: every state, and what the opponent sees', 'J08ag': 'J08ag · Battle · Vulture: three strike buttons on 667 x 375, a build bar open'}

for name in OWN.values():                      # what an earlier run made goes first, so a second run makes no doubles
    drop(*[k['id'] for k in kids(page) if k['name'] == name])

DARK, PALE, GREY, YELLOW, RED = '#1C1F22', '#F1ECE2', '#8A857C', '#F5C400', '#F05A44'
BW, GAP, TOP, EDGE = 48, 8, 92, 12             # the strike column: three places, the last ends at 252 px
LOW, LAST = TOP + BW + GAP, TOP + 2 * (BW + GAP)
WAS, WAS_LOW = 64, 168                         # condor_375.py's size and its lower place
PXM, KY = 844 / 200, 0.766                     # the picture is 200 m wide, ground circles squashed (condor_375.py)
LONG, WIDE, BOMBS, STEP = 80, 24, 8, 8         # metres: the strip with its blasts; its bombs

def shape(parent, name, path, **props):
    return one('vector.create', path=path, parent=parent, name=name, x=0, y=0, props={'fill': 'none', **props}, select=False)['id']

def glow(i):
    one('effect.add', ids=[i], effect={'type': 'dropShadow', 'color': '#000000d9', 'offset': [0, 0], 'radius': 3, 'spread': 0, 'visible': True, 'blend': 'normal', 'showBehind': False})
    return i

def line(parent, name, s, right, y, w=300, color=PALE):
    """One line of words that ends at `right`."""
    return glow(new('text', parent, name, right - w, y, w, text=s, fontFamily='Chivo', fontWeight=700, fontSize=13, fill=color, textAlign='right', textAutoResize='height'))

def turned(pts, x, y, k, a=0.0, ky=1.0):
    """Points of the 44 x 44 icon round its middle, scaled by k, turned by `a`, at (x, y), as a closed path."""
    c, s = math.cos(a), math.sin(a)
    out = [(x + ((px - 22) * c - (py - 22) * s) * k, y + ((px - 22) * s + (py - 22) * c) * k * ky) for px, py in pts]
    return 'M' + 'L'.join(f'{px:.2f} {py:.2f}' for px, py in out) + 'Z'

def plan(pts):
    """Outline points of the block-out (tools/sculta/units/airstrike/blockout, metres, x its nose, y its wing) in the 44 x 44 icon, nose up."""
    return [(22 + 1.4 * y, 22 - 1.4 * x) for x, y in pts]
both = lambda pts: pts + [(x, -y) for x, y in reversed(pts)]
WING = plan(both([(4.6, 0), (-2.05, 15), (-3.75, 15), (-1.6, 4)]))
TAIL = plan(both([(-7.4, 0), (-9.6, 5.2), (-11, 5.2), (-10.4, 0)]))
BODY = plan(both([(11, 0), (10.1, .9), (8.4, 1.4), (-1, 1.6), (-5, 1.4), (-11, .5)]))
FIN = plan([(-6.4, .4), (-6.4, -.4), (-11, -.4), (-11, .4)])
ENGINES = [plan([(x + 1.9, y - .9), (x + 1.9, y + .9), (x - 1.6, y + .9), (x - 1.6, y - .9)]) for x, y in ((2.3, 5), (2.3, -5), (.4, 9.2), (.4, -9.2))]
TIPS = [plan([(-1.6, 14 * e), (-2.05, 15 * e), (-3.75, 15 * e), (-3.6, 14 * e)]) for e in (1, -1)]
ARMY = '#6B7857'                               # the aircraft itself, for the button's icon PALE or GREY
REAL = PXM / 1.4                               # the scale at which it is 22 x 30 m in the picture

def vulture(f, x, y, k, col, a=0.0, ky=1.0, flat=None):
    """The Vulture from above, its middle at (x, y): a large bomber with swept wings, four engines under them and one fin. `flat`: one colour, for its shadow."""
    p = lambda name, pts, **o: shape(f, name, turned(pts, x, y, k, a, ky), **o)
    if flat:
        for name, pts in [('Wing', WING), ('Tail', TAIL), ('Body', BODY)] + [('Engine', e) for e in ENGINES]: p('Shadow · ' + name, pts, fill=flat)
        return
    side = {PALE: '#B7B2A8', ARMY: '#4A573C'}.get(col, '#66625B')
    for pts in ENGINES: p('Engine', pts, fill=col)
    p('Wing', WING, fill=side)
    p('Tail', TAIL, fill=side)
    p('Body', BODY, fill=col, stroke=DARK, strokeWeight=min(1.2 * k, 1.5))
    p('Fin', FIN, fill=DARK)
    if k > 1:
        for pts in TIPS: p('Player colour', pts, fill='#4FB7F5')

def button(parent, x, y, state='ready', far=0.5):
    """[Vulture], without a word: its price in every state but loading, then a bar."""
    grey, armed = state in ('short', 'loading'), state == 'armed'
    f = new('frame', parent, f'Strike · Vulture · {state}', x, y, BW, BW, fill='#1C1F22E6', clip=True, cornerRadius=6, cornerStyle='chamfer',
            stroke=YELLOW if armed else '#50575E', strokeWeight=3 if armed else 1, strokeAlign='inside')
    vulture(f, BW / 2, 17, 28 / 44, GREY if grey else PALE)
    if state == 'loading':
        new('rectangle', f, 'Bar track', 7, 36, 34, 5, fill='#4A4F54')
        new('rectangle', f, 'Bar', 7, 36, 34 * far, 5, fill=YELLOW)
    else:
        new('text', f, 'Price', 0, 30, BW, text='250K', fontFamily='Chivo', fontWeight=700, fontSize=12, fill=RED if state == 'short' else YELLOW, textAlign='center', textAutoResize='height')
    return f

def strip(parent, start, deg, metres=LONG, col=YELLOW):
    """The strip on the ground: from `start` (screen px, the middle of its first edge) in the direction `deg` on the ground, with its bombs and an arrow."""
    a = math.radians(deg); c, s = math.cos(a), math.sin(a)
    at = lambda u, v: (start[0] + (u * c - v * s) * PXM, start[1] + (u * s + v * c) * PXM * KY)
    path = lambda pts, end='': 'M' + 'L'.join(f'{x:.2f} {y:.2f}' for x, y in pts) + end
    r, arc = WIDE / 2, [math.pi * i / 12 for i in range(13)]
    edge = [at(r - r * math.sin(t), -r * math.cos(t)) for t in reversed(arc)] + [at(metres - r + r * math.sin(t), -r * math.cos(t)) for t in arc]
    glow(shape(parent, f'Strip · {LONG} x {WIDE} m', path(edge, 'Z'), fill=col + '33', stroke=col, strokeWeight=2))
    for i in range(BOMBS):
        x, y = at(r + i * STEP, 0)
        new('ellipse', parent, 'Bomb', x - 3, y - 2.4, 6, 4.8, fill=col)
    tip = metres + 9
    glow(shape(parent, 'Direction', path([at(metres + 1.5, 0), at(tip, 0)]) + path([at(tip - 4, -3.5), at(tip, 0), at(tip - 4, 3.5)]), stroke=col, strokeWeight=3, strokeCap='round'))
    return at

def deep(i, said):
    """The text layer below `i` that reads `said`."""
    n = get(i)
    if n.get('characters', n.get('text')) == said or (n.get('type') == 'text' and n.get('name') == said): return i
    return next((d for d in (deep(k['id'], said) for k in n.get('children', [])) if d), None)

def smaller(parent):
    """Every strike button of condor_375.py right below `parent` at the new size and place, and the line beside it. True when one changed; one that is small already stays."""
    done = False
    for k in kids(parent):
        if not k['name'].startswith('Strike ·'): continue
        b = get(k['id'])
        if round(b['width']) != WAS: continue
        low = 'Condor' in k['name']
        one('transform.scale', ids=[k['id']], factor=BW / WAS)
        put(k['id'], x=b['x'] + WAS - BW, y=b['y'] - (WAS_LOW - LOW if low else 0), strokeWeight=3 if 'armed' in k['name'] else 1)
        for t in kids(k['id']):
            if t['name'] in ('Price', 'Number'): put(t['id'], fontSize=12, x=0, y=30, width=BW)
        for t in kids(parent):
            if t['name'] != 'Reason': continue
            q = get(t['id'])
            if abs(q['y'] - b['y'] - 24) < 2: put(t['id'], x=q['x'] + WAS - BW, y=q['y'] - 8 - (WAS_LOW - LOW if low else 0))
        done = True
    return done

def battle(name):
    """J08n without everything of the Condor's plan; its bottom bar stays."""
    f = copy('J08n · Battle', name)
    gone = ('Range ·', 'Blast ·', 'Route', 'Target', 'Condor (', 'Handle', 'Strike ·', 'Hint')
    drop(*[k['id'] for k in kids(f) if k['name'].startswith(gone)])
    b = kid(f, 'Background')                   # J08n stands on another ground since #446: the strip was drawn on this one
    one('image.replace', ids=[b], path=os.path.join(IMG, 'match-wide.jpg'))
    put(deep(f, '201K'), characters='301K')    # enough for a flight
    return f

def goto(i, dest):
    put(i, interactions=[{'trigger': {'type': 'onClick'}, 'actions': [{'type': 'navigate', 'dest': dest}], 'transition': {'type': 'dissolve'}, 'duration_ms': 150, 'easing': 'easeOut'}])

# ---- the buttons that are there already
changed = {}
for k in kids(page):
    if not k['name'].startswith('J08'): continue
    hit = smaller(k['id'])
    for p in kids(k['id']):
        if p['name'].startswith('State ·'): hit = smaller(p['id']) or hit
    if hit or k['name'][:5].rstrip(' ·') in ('J08l', 'J08m', 'J08n', 'J08o', 'J08q', 'J08r', 'J08u'): changed[k['name'].split(' ')[0]] = k['id']
for code, i in changed.items():
    a = (get(i).get('annotations') or [{}])[0].get('label', '')
    b = a.replace('Each is 64 x 64 px, 12 px from the safe right edge; the upper at 92 px from the top, the lower at 168 px', 'Each is 48 x 48 px (#437; first 64), 12 px from the safe right edge; the upper at 92 px from the top, the lower at 148 px')
    b = b.replace('The column ends 232 px from the top;', 'The column ends 196 px from the top, with the Vulture 252 px (J08ag);')
    if b != a: note(i, b)

RIGHT = 844 - EDGE - BW
START, DEG = (330, 262), -24                   # where the finger went down, and the way it was drawn

# ---- J08ad: armed, the finger still down
ad = battle(OWN['J08ad'])
drop(kid(ad, 'Dock/Actions'))
at = strip(ad, START, DEG)
fx, fy = at(50, 0)
glow(new('ellipse', ad, 'Finger', fx - 22, fy - 22, 44, 44, fill='#F1ECE233', stroke=PALE, strokeWeight=2))
bad = button(ad, RIGHT, TOP, 'armed')
line(ad, 'Hint', 'Drag the way it must fly', RIGHT - 10, TOP + 16)

# ---- J08ae: the strip lies there
ae = battle(OWN['J08ae'])
strip(ae, START, DEG)
bae = button(ae, RIGHT, TOP, 'armed')
dock = kid(ae, 'Dock/Actions')
cancel, send = (next(k['id'] for k in kids(dock) if w in k['name']) for w in ('CANCEL', 'LAUNCH'))
put(kid(send, 'LAUNCH'), characters='SEND · 250K', name='SEND')
put(send, name='Tile · SEND')
line(ae, 'Hint', 'Drag again to change it', 836, 294)

# ---- J08af: every state; the right part of the 844 screen at 1:1
PW, PH, COLS = 400, 200, 3
boxes = [get(k['id'])['absoluteBounds'] for k in kids(page)]
panels = ['Ready: a tap arms it, nothing is paid yet', 'Too little money: tapped', 'Loading, also from 0:00 to 2:00: tapped',
          'Middle of the strip out of sight: SEND refused', 'With a Kestrel and a Condor in the loadout', 'Sent: your strip stays until the last bomb',
          'The opponent: only the aircraft and its shadow', 'Hit by a Mantis: smoke', 'No connection: tapped']
af = new('frame', page, OWN['J08af'], max(b['x'] + b['width'] for b in boxes) + 120, get(ae)['absoluteBounds']['y'], 16 + COLS * (PW + 16), 8 + 3 * (PH + 40), fill='#101112', clip=True)
condor, drone = (kid(find('J08l · Battle'), f'Strike · {k} · ready') for k in ('Condor', 'Drone'))

def borrow(i, parent, x, y):
    """A copy of a button of condor_375.py."""
    d = one('edit.duplicate', ids=[i], map=True)['map'][str(i)]
    one('node.reparent', ids=[d], parent=parent)
    put(d, x=x, y=y, interactions=[])
    return d

for i, caption in enumerate(panels):
    x, y = 16 + (i % COLS) * (PW + 16), 8 + (i // COLS) * (PH + 40)
    words(af, 'Caption', f'{i + 1} · {caption}', x, y + 10, color='#A8A296')
    p = new('frame', af, 'State · ' + caption, x, y + 34, PW, PH, fill='#000000', clip=True)
    b = one('image.place', path=IMG + '/match-wide.jpg', parent=p, x=PW - 844, y=-76, width=844, height=390, mode='fill')['id']
    put(b, name='Background', x=PW - 844, y=-76, width=844, height=390)
    bx, by = PW - EDGE - BW, TOP - 76
    say = lambda s, left=bx: line(p, 'Reason', s, left - 10, by + 16)
    if i == 0: button(p, bx, by)
    if i == 1: button(p, bx, by, 'short'); say('Not enough money')
    if i == 2: button(p, bx, by, 'loading', 0.8); say('Ready in 24 s')
    if i == 3: strip(p, (40, 150), -14, col='#D9483B'); button(p, bx, by, 'armed'); say('Your side must see the middle')
    if i == 4: borrow(drone, p, bx, by); borrow(condor, p, bx, LOW - 76); button(p, bx, LAST - 76)
    if i == 5: strip(p, (30, 160), -10); button(p, bx, by, 'loading', 0.06)
    if i in (6, 7):
        a = math.radians(66)                   # nose up in the icon: this way it flies as the strip of J08ad
        vulture(p, 205, 146, REAL, ARMY, a, KY, flat='#00000066')
        if i == 7:
            for n in range(6): new('ellipse', p, 'Smoke', 88 - 17 * n, 96 + 6 * n, 20 + 5 * n, 18 + 4 * n, fill=f'#2A2826{0xC0 - 0x1C * n:02X}')
        vulture(p, 150, 78, REAL, ARMY, a, KY)
    if i == 8: button(p, bx, by); say('Not connected')

# ---- J08ag: the smallest screen with all three
ag = copy('J08q · Battle', OWN['J08ag'])
button(ag, 667 - EDGE - BW, LAST, 'loading', 14 / 120)   # the clock says 9:46

goto(bad, find('J08l · Battle')); goto(bae, find('J08l · Battle')); goto(cancel, find('J08l · Battle')); goto(send, find('J08l · Battle'))
note(ad, "J08ad · The Vulture's button tapped (#437): it is armed (yellow ring) and nothing is paid. The button is there from the start of the battle when the Vulture is in the loadout. Press where the strip begins and drag the way the bomber must fly: the strip turns with the finger. Its length is fixed, 80 x 24 m with the blasts; the dots are the 8 bombs, the arrow the way it flies. While the button is armed one finger draws; two fingers still move and zoom the camera. A strip that would leave the field moves inwards. A second tap on the button puts it away.")
note(ae, "J08ae · The finger is up: the strip lies there. A new press and drag replaces it. Tick: 250K is paid and the bomber comes; the first bomb falls 10 s later and there is no calling it back. Cross, or a tap on the button: stop, nothing is paid. Only your own side sees the strip, until the last bomb.")
note(af, "J08af · Every state of the Vulture's button, without words. Ready and armed show the price of a flight. Too little money: grey, the price red. Loading: grey with a bar, 120 s from the payment (the owner, 24 December 2026; first 60 s), and from 0:00 to 2:00 for the first flight. What a tap says stands in one line beside it. The middle of the strip must be a place your side sees, or an enemy building it has seen; else the strip is red and Send says why. It is 48 x 48 px as the others and has a place of its own, the third in the column at 204 px from the top; without a Kestrel and a Condor in the loadout it stands in the upper one (5). The opponent sees the aircraft and its shadow from the request on, also over the fog, and hears it; never the strip (7).")
note(ag, "J08ag · The smallest screen, 667 x 375, with a build bar open and all three strike weapons in the loadout. The column ends at 252 px, 20 px above the bar's name line at 272 px.")

shown = {**changed, 'J08ad': ad, 'J08ae': ae, 'J08af': af, 'J08ag': ag}
# ======================================================================================================================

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
