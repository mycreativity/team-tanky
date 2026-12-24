#!/usr/bin/env python3
# The Vulture, a bomber on request (#437): J08ad to J08ag in the battle, J04t in the hangar. And every strike button 48 x 48 in place of 64 x 64, on the Condor's and the Owl's screens too.
# Its button is a meter that fighting fills; it is used once a battle and costs no money (the owner, 24 December 2026).
# img/vulture-hangar.jpg is the game's hangar with the cart on the lift, img/vulture-card.webp the unit's card as the hangar draws it.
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
       'J08af': 'J08af · Battle · Vulture: every state, and what the opponent sees', 'J08ag': 'J08ag · Battle · Vulture: three strike buttons on 667 x 375, a build bar open',
       'J04t': 'J04t · Unit · the Vulture: its page, its places in the loadout and its words'}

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

COMPS = next(p['id'] for p in one('page.list') if p['name'].endswith('· Components'))
WORD = kid(kids(COMPS)[0]['id'], 'Battle/Word')   # messages_492.py: the battle's word, a dot and no plate

def line(parent, name, s, right, y, dot=YELLOW):
    """The battle's word (#492) with its own words, ending at `right`."""
    i = one('instance.create', component=WORD, x=0, y=0, parent=parent)
    i = i.get('id') or i['ids'][0]
    part = {k['name']: k['id'] for k in kids(i)}
    put(kids(part['Dot'])[0]['id'], fill=dot)
    put(part['Text'], characters=s)
    put(i, name=name, x=round(right - get(i)['width']), y=y)
    return i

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
    side = {PALE: '#B7B2A8', ARMY: '#4A573C', DARK: '#34383C'}.get(col, '#66625B')
    for pts in ENGINES: p('Engine', pts, fill=col)
    p('Wing', WING, fill=side)
    p('Tail', TAIL, fill=side)
    p('Body', BODY, fill=col, stroke=DARK, strokeWeight=min(1.2 * k, 1.5))
    p('Fin', FIN, fill=YELLOW if col == DARK else DARK)
    if k > 1:
        for pts in TIPS: p('Player colour', pts, fill='#4FB7F5')

def button(parent, x, y, state='full', far=1.0):
    """[Vulture], without a word. `filling`: a grey aircraft before a level that rises with the fighting; `full`: the whole button yellow; `armed`: as the others; `gone`: in the air, grey."""
    armed, full = state == 'armed', state == 'full'
    f = new('frame', parent, f'Strike · Vulture · {state}', x, y, BW, BW, fill=YELLOW if full else '#1C1F22E6', clip=True, cornerRadius=6, cornerStyle='chamfer',
            stroke=YELLOW if armed or full else '#50575E', strokeWeight=3 if armed else 1, strokeAlign='inside')
    if state == 'filling' and far:
        top = round((BW - 2) * (1 - far), 1) + 1
        new('rectangle', f, 'Level', 1, top, BW - 2, BW - 1 - top, fill=YELLOW + '59')
        new('rectangle', f, 'Level line', 1, top, BW - 2, 2, fill=YELLOW)
    vulture(f, BW / 2, BW / 2, 38 / 44, DARK if full else PALE if armed else GREY)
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
            if abs(q['y'] - b['y'] - 24) < 4: put(t['id'], x=q['x'] + WAS - BW, y=q['y'] - 8 - (WAS_LOW - LOW if low else 0))
        done = True
    return done

def battle(name):
    """J08n without everything of the Condor's plan; its bottom bar stays."""
    f = copy('J08n · Battle', name)
    gone = ('Range ·', 'Blast ·', 'Route', 'Target', 'Condor (', 'Handle', 'Strike ·', 'Hint')
    drop(*[k['id'] for k in kids(f) if k['name'].startswith(gone)])
    b = kid(f, 'Background')                   # J08n stands on another ground since #446: the strip was drawn on this one
    one('image.replace', ids=[b], path=os.path.join(IMG, 'match-wide.jpg'))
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
ao = find('J08ao ')                            # messages_492.py puts both buttons at their places by hand
for q, y in (('Strike · Drone', TOP), ('Strike · Condor', LOW)):
    for k in kids(ao):
        if k['name'].startswith(q): put(k['id'], x=RIGHT, y=y)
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
put(kid(send, 'LAUNCH'), characters='SEND', name='SEND')
put(send, name='Tile · SEND')
glow(new('text', ae, 'Hint', 536, 294, 300, text='Drag again to change it', fontFamily='Chivo', fontWeight=700, fontSize=13, fill=PALE, textAlign='right', textAutoResize='height'))   # the words at a bar are no message (#492)

# ---- J08af: every state; the right part of the 844 screen at 1:1
PW, PH, COLS = 400, 200, 3
boxes = [get(k['id'])['absoluteBounds'] for k in kids(page)]
panels = ['0:00: the meter is empty', 'Fighting fills it: tapped', 'Full: it may go, once this battle',
          'Middle of the strip out of sight: SEND refused', 'With a Kestrel and a Condor in the loadout', 'Sent: your strip stays until the last bomb',
          'After the last bomb: the button is gone', 'The opponent: only the aircraft and its shadow', 'Hit by a Mantis: smoke']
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
    say = lambda s, dot=YELLOW: line(p, 'Reason', s, bx - 10, by + 16, dot)
    if i == 0: button(p, bx, by, 'filling', 0)
    if i == 1: button(p, bx, by, 'filling', 0.62); say('Fight to fill it · 62%', RED)
    if i == 2: button(p, bx, by); say('Vulture ready')
    if i == 3: strip(p, (40, 150), -14, col='#D9483B'); button(p, bx, by, 'armed'); say('Your side must see the middle', RED)
    if i == 4: borrow(drone, p, bx, by); borrow(condor, p, bx, LOW - 76); button(p, bx, LAST - 76, 'filling', 0.35)
    if i == 5: strip(p, (30, 160), -10); button(p, bx, by, 'gone')
    if i in (7, 8):
        a = math.radians(66)                   # nose up in the icon: this way it flies as the strip of J08ad
        vulture(p, 205, 146, REAL, ARMY, a, KY, flat='#00000066')
        if i == 8:
            for n in range(6): new('ellipse', p, 'Smoke', 88 - 17 * n, 96 + 6 * n, 20 + 5 * n, 18 + 4 * n, fill=f'#2A2826{0xC0 - 0x1C * n:02X}')
        vulture(p, 150, 78, REAL, ARMY, a, KY)

# ---- J08ag: the smallest screen with all three
ag = copy('J08q · Battle', OWN['J08ag'])
button(ag, 667 - EDGE - BW, LAST, 'filling', 0.12)   # 14 s played

goto(bad, find('J08l · Battle')); goto(bae, find('J08l · Battle')); goto(cancel, find('J08l · Battle')); goto(send, find('J08l · Battle'))
note(ad, "J08ad · The Vulture's button tapped (#437): it is armed (yellow ring). The button is there from the start of the battle, only for a player who has the Vulture in the loadout; it can be armed when its meter is full (J08af), and it costs no money. Press where the strip begins and drag the way the bomber must fly: the strip turns with the finger. Its length is fixed, 80 x 24 m with the blasts; the dots are the 8 bombs, the arrow the way it flies. While the button is armed one finger draws; two fingers still move and zoom the camera. A strip that would leave the field moves inwards. A second tap on the button puts it away.")
note(ae, "J08ae · The finger is up: the strip lies there. A new press and drag replaces it. Tick: the bomber comes; the first bomb falls 10 s later, there is no calling it back, and it was the only one of this battle. Cross, or a tap on the button: stop, the meter stays full. Only your own side sees the strip, until the last bomb.")
note(af, "J08af · The Vulture's button (the owner, 24 December 2026: earned by fighting, once a battle, no money). Only who has the Vulture in the loadout has it. The meter fills the button from the bottom: damage you do to enemy units and buildings fills it, damage you take fills it 1.5 times as fast; damage by your own side does not count. A tap before it is full says how far it is (2). Full: the whole button is yellow, pulses three times, and 'Vulture ready' stands beside it for 4 s (3); it waits as long as you like. Sent: grey while it flies and your strip stays, then the button is gone for the rest of the battle, also when it was shot down (6, 7). The middle of the strip must be a place your side sees, or an enemy building it has seen; else the strip is red and Send says why (4). It is 48 x 48 px as the others, the third in the column at 204 px from the top; without a Kestrel and a Condor in the loadout it stands in the upper one (5). Without a connection a tap says 'Not connected', as the others. The opponent sees the aircraft and its shadow from the request on, also over the fog, and hears it; never the strip or the meter (8).")
note(ag, "J08ag · The smallest screen, 667 x 375, with a build bar open and all three strike weapons in the loadout. The column ends at 252 px, 20 px above the bar's name line at 272 px.")

# ---- J04t: the unit page, both tabs; its tiles; its words. After owl_390.py's J04q
NB = '\u00a0'
def begins(i, start): return next(k['id'] for k in kids(i) if k['name'].startswith(start))
def say_as(i, old, s, **props):
    k = kid(i, old)
    put(k, characters=s, name=s, **props)
    return k
def quiet(i):
    """Nothing in a copy on a sheet goes to another screen."""
    n = get(i)
    if n.get('interactions'): put(i, interactions=[])
    for k in n.get('children', []): quiet(k['id'])
def lay(i, parent, name, x, y):
    d = one('edit.duplicate', ids=[i], map=True)['map'][str(i)]
    one('node.reparent', ids=[d], parent=parent)
    put(d, name=name, x=x, y=y)
    quiet(d)
    return d
def picture(i):
    k = begins(i, 'Picture')
    one('image.replace', ids=[k], path=os.path.join(IMG, 'vulture-card.webp'))
    put(k, name='Picture · Vulture')
def pairs(parent, rows, x, y, w):
    for title, body in rows:
        words(parent, title, title, x, y, size=12, color=YELLOW)
        t = new('text', parent, 'Text · ' + title, x, y + 17, w, text=body, fontFamily='Chivo', fontWeight=400, fontSize=12, fill=PALE, textAutoResize='height')
        y += 17 + get(t)['height'] + 10

boxes = [get(k['id'])['absoluteBounds'] for k in kids(page)]
hs = new('frame', page, OWN['J04t'], max(b['x'] + b['width'] for b in boxes) + 120, get(find('J04o · Unit'))['absoluteBounds']['y'], 1180, 704, fill='#101112', clip=True)
head = lambda s, x, y: words(hs, 'Caption', s, x, y, color='#A8A296')
head('1 · Unit page, numbers (J04e)', 16, 14)
page1 = lay(find('J04e · Unit'), hs, 'Screen · the Vulture, yours', 16, 40)
one('image.replace', ids=[begins(page1, 'Hangar')], path=os.path.join(IMG, 'vulture-hangar.jpg'))
glass = begins(page1, 'Panel (glass)')
put(glass, name='Panel (glass) · Vulture · numbers')
layers = kids(glass)
order = [k['id'] for k in layers]
values, tracks = ([k['id'] for k in layers if k['name'] == n] for n in ('Value', 'Track'))
figures = [order[order.index(v) + 1] for v in values]
for (old, label), figure, value in zip((('HEALTH', 'BOMBS'), ('DAMAGE', 'DAMAGE'), ('RANGE', 'STRIP'), ('SPEED', 'ARRIVES'), ('SIGHT', 'HEALTH')), figures,
                                       ('8', f'160 a bomb, 12{NB}m round', f'80 x 24{NB}m, where you see', f'after 10{NB}s', '3 hits of a Mantis')):
    say_as(glass, old, label + ' ')            # the space keeps a new HEALTH from being found as the old one
    put(figure, x=100, width=176, characters=value, name=value)
drop(*values, *tracks)                         # nothing here compares with a unit on the ground: no bars
say_as(glass, 'BISON', 'VULTURE')
say_as(glass, 'HEAVY · BATTLE TANK', 'HEAVY · BOMBER')
say_as(glass, 'Most health of all units, and fells single pines.', 'Eight heavy bombs in a row, on the place and in the direction you draw.')
say_as(glass, 'One of the slowest units.', 'Only one a battle, and you must earn it first.')
say_as(glass, 'Tank Works · 250K · 15 s', 'No building, no money: fill its meter')
drop(begins(page1, 'Button · PUT IN LOADOUT'))            # nothing is for sale (#487), and a unit goes into the loadout on the loadout screen only (the owner, 24 December 2026)

head('2 · In the field (J04f)', 876, 14)
glass = lay(begins(find('J04f · Unit'), 'Panel (glass)'), hs, 'Panel (glass) · Vulture · field', 876, 40)
say_as(glass, 'BISON', 'VULTURE')
say_as(glass, 'HEAVY · BATTLE TANK', 'HEAVY · BOMBER')
say_as(glass, 'Tracked extension · price · time', 'No building, no money: fill its meter')
layers = kids(glass)
y = get(kid(glass, 'HOW TO USE IT'))['y']
for title, body in (('HOW TO USE IT', 'Damage you do and damage you take fill its button. Full? Tap it and draw the strip over what stands still.'),
                    ('GOOD WITH', 'A Hare in front: you must see the middle of the strip.'),
                    ('WATCH OUT', f'You have one a battle. The first bomb falls after 10{NB}s and everybody hears it come. The bombs hit your own units too.')):
    n = [k['name'] for k in layers].index(title)
    put(layers[n]['id'], y=y)
    put(layers[n + 1]['id'], characters=body, name=body, y=y + 17)
    y += 17 + get(layers[n + 1]['id'])['height'] + 10
assert y - 10 <= 317, ('the field text ends at', y - 10)

head('3 · Loadout (J04a): the heavy units, and in the rack', 16, 448)
load = find('J04a · Loadout')
column = lay(kid(load, 'Level · Heavy'), hs, 'Level · Heavy', 16, 474)
board = kid(column, 'List')
tiles = [k['id'] for k in kids(board) if k['name'].startswith('Tile/Unit')]
tile = lay(tiles[-1], board, 'Tile/Unit · Vulture', min(get(t)['x'] for t in tiles), max(get(t)['y'] for t in tiles) + 88)
say_as(tile, 'SCORPION', 'VULTURE')
say_as(tile, 'RANK 13', 'RANK 12')
picture(kid(tile, 'Window'))
heavy = next(k['id'] for k in kids(kid(find('J04d · Loadout'), 'Loadout · six places')) if 'Bison' in k['name'])
place = lay(heavy, hs, 'Place 6 · Vulture', 306, 474)
say_as(place, 'BISON', 'VULTURE')
say_as(place, '3', '6')
picture(place)

head('4 · Its other words', 420, 448)
pairs(hs, [('TIP (before a battle, J07)', 'Damage you do and damage you take fill the Vulture. You have one a battle: keep it for the moment that counts.')], 420, 474, 356)
pairs(hs, [('ITS BUTTON, HELD (battle)', f'A heavy bomber, once a battle. Fighting fills its button: damage you do, and damage you take even faster. Full? Tap it, then drag a strip of 80 x 24{NB}m: where the bombs fall and which way it flies. Your side must see the middle. '
           f'The first bomb falls 10{NB}s later. The bombs hit friend and foe, not your own buildings. A Mantis shoots it down with 3 hits.')], 800, 474, 364)
note(hs, "J04t · Not a screen: what the Vulture (#437) adds to the hangar's screens. No new button, plate or gesture: 1 is J04e, 2 is J04f's panel, 3 is J04a's column and a place of the rack. It is a unit as the others: given at its stop and never bought (#487), one of the six places of the loadout. Its page has no plate: a unit goes into the loadout on the loadout screen only (the owner, 24 December 2026); and only who has it in the loadout has its button in the battle (J08af). On the lift stands a cart with its eight bombs and a sign that shows what it does, for the aircraft is 30 m wide; the tile, the rack and the button show the aircraft. Its page has no bars: none of its numbers compares with a unit on the ground. It opens at rank 12, Major, which gives no unit today [call]. J04s is #487's.")

shown = {**changed, 'J08ao': ao, 'J08ap': find('J08ap '), 'J08ad': ad, 'J08ae': ae, 'J08af': af, 'J08ag': ag, 'J04t': hs}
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
