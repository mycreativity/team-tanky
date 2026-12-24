#!/usr/bin/env python3
# The rank road (#453) with 15 ranks (#452): new J05h to J05o, J10e, J10f and J08ak; changed: every screen that showed ten ranks, the old start
# or an old price (the hangar J03, the loadout and the unit page J04, the look J05, the rewards J10, J11d). J07 and J07b are #456's.
#
#   python3 art/brand-v2/rank_road_453.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# The stops come from rank_road_data.py (the wiki's Spec-2026-12-23-rank-road shows the same list). Pictures: img/road/unit-*.webp and camo-*.webp
# are the game's own unit cards (src/journey/stage/cards.js, drawn three times as large), a Bison for each camo; the insignia are the game's
# files; the figures and portraits those of #451 (tools/images/rank_pictures.py). Nothing is drawn for this by an image model.
# img/road/ground.webp, behind the road: the hall's own picture, strongly blurred, as a glimmer above plain steel (background C, the owner's choice).
# img/hall/hub-three-units, hub-rhino, hub-rhino-door-shut, drive-in-three-units, look-zebra-jackal: the live stage without its screens (states.js,
# J03a-stage, J03b-stage, J03d-stage and the look), with the units these players have now; img/units/*-zebra-wolf.webp: the unit cards in that look.
import argparse, base64, io, json, os, re, subprocess, sys

from PIL import Image

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tools', 'images'))
from rank_pictures import figure, portrait
from rank_road_data import node, LOOP_PARTS, LOOP_STEP, MARKS, RANKS, RATES, STOPS, UNITS, deed_battles, looks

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
ASSETS = os.path.abspath(os.path.join(HERE, '..', '..', 'assets', 'ui', 'journey'))
roots = sorted({HERE, ASSETS, os.path.dirname(FILE), SHOTS, os.path.dirname(PROTO)})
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

def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

# ====  the change  ====================================================================================================
OWN = {'J05h': 'J05h · Rank road · on the way, a stop is near', 'J05i': 'J05i · Rank road · a new player', 'J05j': 'J05j · Rank road · a big unlock is near',
       'J05k': 'J05k · Rank road · General, the road without end', 'J05l': 'J05l · Rank road · a tap on a stop', 'J05m': 'J05m · Rank road · on 667 x 375',
       'J05n': 'J05n · Rank road · all of it', 'J05o': 'J05o · Ranks · the fifteen marks', 'J05p': 'J05p · Rank road · a tap on a unit that is open', 'J05q': 'J05q · Rank road · a tap on a look that is yours', 'J05x': 'J05x · Rank road · units for sale before their stop', 'J05y': 'J05y · Rank road · a tap on a unit for sale before its stop', 'J08ak': 'J08ak · Battle · HQ selected, no unit on tracks in the loadout', 'J10e': 'J10e · Rewards · stops passed', 'J10f': 'J10f · Rewards · the road opens for a player who was here before',
       'J10g': 'J10g · Rewards · the other one left too soon', 'J10h': 'J10h · Rewards · against the computer you chose'}
BONE, GREY, YELLOW, GREEN, INK = '#F1ECE2', '#A8A296', '#F5C400', '#7BD88F', '#101112'
LINE = '#6B747C'                               # the rim of what is still locked
LOCK = 'M2 5V3.5A3 3 0 0 1 8 3.5V5H9.2V12H0.8V5ZM3.4 5H6.6V3.5A1.6 1.6 0 0 0 3.4 3.5Z'
TICK = 'M1 5L4.2 8.2L10 1.6'
NAMES = {w: {x['id']: x for x in l} for w, l in looks().items()}
POINTS = dict(RANKS)
spaced = lambda n: f'{n:,}'.replace(',', ' ')
rank_of = lambda rp: [n for n, p in RANKS if p <= rp][-1]

for name in OWN.values():                      # what an earlier run made goes first, so a second run makes no doubles
    drop(*[k['id'] for k in kids(page) if k['name'] == name])

def text(parent, s, x, y, size=13, color=BONE, weight=400, w=None, align=None, font='Chivo', name=None, **more):
    """One line; with `w` in a box of that width, set by `align`."""
    box = {'w': w, 'textAlign': align or 'left', 'textAutoResize': 'height'} if w else {}
    return new('text', parent, name or s, x, y, text=s, fontFamily=font, fontWeight=weight, fontSize=size, fill=color, **box, **more)
def title(parent, s, x, y, size, color=BONE, w=None, align=None, name=None):
    return text(parent, s, x, y, size, color, 900, w, align, 'Big Shoulders Display', name, letterSpacing='3%')
def box(parent, name, x, y, w, h, fill, r=0, stroke=None, sw=1.5, kind='frame', **more):
    p = {'fill': fill} if isinstance(fill, str) else {'fills': fill}
    if r: p.update(cornerRadius=r, cornerStyle='chamfer')
    if stroke: p.update(stroke=stroke, strokeWeight=sw, strokeAlign='inside')
    return new(kind, parent, name, x, y, w, h, **p, **more)
def down(*stops): return [{'type': 'linearGradient', 'stops': list(stops), 'from': [.5, 0], 'to': [.5, 1]}]

def file64(path): return base64.b64encode(open(os.path.join(IMG, path), 'rb').read()).decode()
ready = {}
def bytes_of(what, i):
    """(base64, width / height) of a picture, small enough for its place at 3 x."""
    if (what, i) not in ready:
        out = io.BytesIO()
        if what == 'figure':
            im = figure(i); im = im.crop((0, 0, im.width, round(im.width * 1.28))); im.thumbnail((400, 520), Image.LANCZOS); im.save(out, 'WEBP', quality=86)
        elif what == 'portrait':
            im = portrait(i).resize((168, 168), Image.LANCZOS); im.save(out, 'JPEG', quality=88)
        else:
            path = {'unit': f'{IMG}/road/unit-{i}.webp', 'camo': f'{IMG}/road/camo-{i}.webp', 'coin': f'{ASSETS}/part-coin.webp'}.get(what) or f"{ASSETS}/{NAMES[what if what == 'insignia' else 'camo'][i]['file']}"
            im = Image.open(path); im.load()
            if what == 'insignia': im = im.crop(im.getbbox()); im.thumbnail((190, 190), Image.LANCZOS)
            if what == 'insignia': im.save(out, 'WEBP', quality=88)
            else: out.write(open(path, 'rb').read())
        ready[what, i] = base64.b64encode(out.getvalue()).decode(), im.width / im.height
    return ready[what, i]
def picture(parent, what, i, x, y, w, h, name=None, foot=False, **more):
    """The picture, whole, in the middle of the box x, y, w, h (foot: standing on its lower edge)."""
    data, a = bytes_of(what, i)
    pw, ph = (w, w / a) if w / a <= h else (h * a, h)
    r = one('image.place', data=data, parent=parent, name=name or f'{what} · {i}', x=x + (w - pw) / 2, y=y + (h - ph if foot else (h - ph) / 2), width=pw, height=ph, mode='fill')['id']
    if more: put(r, **more)
    return r

def badge(parent, x, y, state):
    """The mark in a corner: a tick for what is yours, a lock for what is not yet."""
    if state == 'next': return
    b = new('ellipse', parent, 'Yours' if state == 'done' else 'Locked', x, y, 20, 20, fill='#1C3B27' if state == 'done' else '#14171A', stroke=GREEN if state == 'done' else LINE, strokeWeight=1.2, strokeAlign='inside')
    if state == 'done': new('vector', parent, 'Tick', x + 4.5, y + 5, path=TICK, strokes=[GREEN], fills=[], strokeWeight=2.2)
    else: new('vector', parent, 'Lock', x + 5, y + 3.8, path=LOCK, fill=BONE)

RAIL, TOP = 262, 60                            # the rail's upper edge, the panels' upper edge
def look_of(state): return {'done': GREEN, 'next': YELLOW, 'far': LINE}[state]
GLOW = [{'type': 'dropShadow', 'color': '#F5C40099', 'offset': [0, 0], 'radius': 16, 'spread': 1}]

def coin(parent, n, x, y, size=16, color=BONE, plus=True, w=None):
    """A coin and a number of parts; centred in `w`."""
    s = ('+' if plus else '') + spaced(n); wide = size + 4 + len(s) * size * .56
    x0 = x + (w - wide) / 2 if w else x
    picture(parent, 'coin', '', x0, y, size + 2, size + 2, 'Icon/Coin')
    text(parent, s, x0 + size + 6, y + 1 - size * .08, size, color, 700)

def type_line(parent, u, x, y, color=BONE):
    """The type as the loadout and the unit page say it: the bars of the level, then "MEDIUM · HOWITZER"."""
    v = UNITS[u]
    for k in range(3): new('rectangle', parent, 'Level bar', x + k * 5, y + 9 - k * 3, 4, 4 + k * 3, fill=YELLOW if k < v[6] else '#6B747C')
    text(parent, f'{v[5]} · {v[1]}'.upper(), x + 18, y, 12, color, 700, name=f'Type · {v[1]}')
EARLY = set()                                  # units that are for sale before their stop (J05x)
def price_tag(parent, u, right, y):
    """What it costs to unlock, set to the right: the coin and the parts, or FREE; for sale now although its stop is still to come: BUY on yellow."""
    if u in EARLY:
        b = box(parent, 'For sale now', right - 66, y - 4, 66, 21, down('#FFD93B', '#E0B000'), 5); text(b, f'BUY {spaced(UNITS[u][4])}', 0, 2, 12, INK, 900, w=66, align='center')
    elif UNITS[u][4]: coin(parent, UNITS[u][4], right - 47, y - 1, 14, plus=False)
    else: text(parent, 'FREE', right - 60, y, 13, GREEN, 700, w=60, align='right')

def rank_panel(parent, x, rp, gives, state):
    """A rank's stop: who you are then, the unit as the big prize, the camo. Returns its width."""
    who = RANK_AT[rp]; units = [i for w, i in gives if w == 'unit']; camo = next(i for w, i in gives if w == 'camo')
    parts, pin = next((i for w, i in gives if w == 'parts'), 0), next((i for w, i in gives if w == 'insignia'), None)
    w = 512 if len(units) > 1 else 292; h = 190
    p = box(parent, f'Stop {spaced(rp)} · {who}', x, TOP, w, h, down('#47525C', '#23292F'), 12, look_of(state) if state == 'next' else '#8B949C' if state == 'done' else LINE, 3 if state == 'next' else 1.6, clip=True, **({'effects': GLOW} if state == 'next' else {}))
    new('rectangle', p, 'Light behind', 2, 2, 104, h - 4, fills=down('#6E7A84', '#343C44'))
    picture(p, 'figure', who.lower(), 2, 10, 108, h - 12, f'Figure · {who}', foot=True)
    new('rectangle', p, 'Floor', 0, h - 38, w, 38, fills=down('#14171A00', '#14171AF2'))
    title(p, who.upper(), 114, 7, 23, YELLOW if state == 'next' else BONE)
    if len(units) > 1:
        for k, u in enumerate(units):
            ux = 114 + k * 132
            picture(p, 'unit', u, ux, 34, 122, 82, f'Unit · {UNITS[u][0]}', foot=True)
            title(p, UNITS[u][0].upper(), ux, 118, 20); price_tag(p, u, ux + 118, 123); type_line(p, u, ux, 143)
        picture(p, 'swatch', camo, 114, 164, 19, 19, f'Camo · {camo}', cornerRadius=4, cornerStyle='chamfer')
        text(p, f"{NAMES['camo'][camo]['name']} camo and 6 insignia", 140, 166, 12)
    else:
        rx, rw = 108, w - 114
        if units:
            u = units[0]; tall = 5 if u == 'radar' else 0
            picture(p, 'unit', u, rx + 6 * tall, 32 - tall, rw, 88 + tall, f'Unit · {UNITS[u][0]}', foot=True)
            title(p, UNITS[u][0].upper(), rx + 6, 118, 21); price_tag(p, u, w - 10, 124); type_line(p, u, rx + 6, 144)
            picture(p, 'swatch', camo, rx + 6, 164, 19, 19, f'Camo · {camo}', cornerRadius=4, cornerStyle='chamfer')
            text(p, f"{NAMES['camo'][camo]['name']} camo", rx + 32, 166, 12)
        else:
            picture(p, 'camo', camo, rx, 33, rw - (44 if pin else 0), 92, f'Camo · {camo}', foot=True)
            if pin: picture(p, 'insignia', pin, w - 56, 40, 50, 50)
            title(p, f"{NAMES['camo'][camo]['name']} camo".upper(), rx + 6, 127, 20)
            if parts: coin(p, parts, rx + 6, 158, 14 if pin else 16, YELLOW)
            if pin: text(p, NAMES['insignia'][pin]['name'], rx + 80, 161, 12, name='Insignia')
    badge(p, w - 27, 8, state)
    return w

def small_stop(parent, x, rp, gives, state):
    """A small stop: one thing on a tile of 76 (a camo: 112), its name under the rail."""
    what, i = gives[0]; wide = what in ('camo', 'unit'); w = 112 if wide else 80; h = 84 if wide else 76; y = RAIL - 26 - h
    new('rectangle', parent, 'Post', x + w / 2 - 3, RAIL - 28, 6, 30, fill=YELLOW if state == 'done' else '#59636C')
    p = box(parent, f'Stop {spaced(rp)} · {i}', x, y, w, h, down('#3F4A54', '#22282E'), 10, look_of(state) if state == 'next' else '#8B949C' if state == 'done' else LINE, 3 if state == 'next' else 1.6, clip=True, **({'effects': GLOW} if state == 'next' else {}))
    if what == 'parts': picture(p, 'coin', '', w / 2 - 19, 9, 38, 38, 'Icon/Coin'); text(p, f'+{i}', 0, 50, 15, BONE, 700, w=w, align='center')
    elif what == 'insignia': picture(p, 'insignia', i, 10, 8, w - 20, h - 16)
    elif what == 'unit': picture(p, 'unit', i, 6, 4, w - 12, 56, foot=True); price_tag(p, i, w - 23 if i in EARLY else w - 32, 65)
    else: picture(p, 'camo', i, 6, 8, w - 12, h - 18, foot=True)
    badge(p, w - 24, 4, state)
    return w

def label(parent, x, w, rp, gives, state, loop=False):
    """Under the rail: the points and what the stop is."""
    what, i = gives[0]; big = rp in RANK_AT and not loop
    s = '' if big else 'Parts' if what == 'parts' else UNITS[i][0] if what == 'unit' else NAMES[what][i]['name']
    text(parent, f'{spaced(rp)}', x - 20, RAIL + 21, 13, YELLOW if state == 'next' else BONE if state == 'done' else '#C9C6BF', 700, w=w + 40, align='center')
    if big: s = f'Rank {[p for _, p in RANKS].index(rp) + 1}'
    text(parent, s, x - 20, RAIL + 37, 12, GREY, w=w + 40, align='center')

RANK_AT = {p: n for n, p in RANKS}
def road_stops(rp, loops=0):
    """The stops, and after General `loops` of the endless ones: [(points, gives, endless)]."""
    first = 17000 + LOOP_STEP * max(1, (rp - 17000) // LOOP_STEP)
    return [(s[0], s[1:], False) for s in STOPS] + [(first + k * LOOP_STEP, (('parts', LOOP_PARTS),), True) for k in range(loops)]

def plan(rp, loops):
    """Where everything stands: [(x, width, stop, state)], the player's place, the length. The stretch where the player stands has room for the marker."""
    x, out, me, nxt = 24, [], None, None
    for s in road_stops(rp, loops):
        if s[0] > rp and nxt is None: me, x, nxt = x + 42, x + 100, s
        w = (512 if s[0] == 0 else 292) if s[0] in RANK_AT and not s[2] else 112 if s[1][0][0] in ('camo', 'unit') else 80
        out.append((x, w, s, 'done' if s[0] <= rp else 'next' if s is nxt else 'far')); x += w + 22
    return out, me, x

def road(parent, rp, off, W, loops=0, marker=True, last=None):
    """The road as it stands at `off`, W wide: only what is in sight is made, as in the game."""
    spots, me, end = plan(rp, loops)
    g = new('frame', parent, 'Road (scrolls)', 0, 0, W, 330, fills=[], clip=False)
    edge = (min(W, last - off) if last else W)
    new('rectangle', g, 'Rail · steel', 0, RAIL - 3, edge, 20, fills=down('#7A858F', '#2B3238'), stroke='#0E1012', strokeWeight=1, strokeAlign='inside')
    new('rectangle', g, 'Rail · track', 0, RAIL + 2, edge, 10, fill='#0E1012')
    if off < me: new('rectangle', g, 'Rail · your way so far', 0, RAIL + 2, min(edge, me - off), 10, fills=down('#FFD93B', '#D9A900'))
    for x, w, s, state in spots:
        if (x + w < off - 30 or x > off + edge + 20) if last is None else (x < off or x >= last): continue
        (rank_panel if s[0] in RANK_AT and not s[2] else small_stop)(g, x - off, s[0], s[1], state)
        c = x + w / 2 - off
        new('rectangle', g, 'Bolt', c - 8, RAIL - 1, 16, 16, fill=YELLOW if state == 'done' else '#14171A', stroke='#0E1012' if state == 'done' else look_of(state), strokeWeight=2, strokeAlign='inside', cornerRadius=5, cornerStyle='chamfer')
        label(g, x - off, w, s[0], s[1], state, s[2])
    if marker and off - 60 < me < off + edge + 60: you(g, me - off, rp)
    return g

def you(g, x, rp):
    """The player's own place on the road."""
    new('rectangle', g, 'You · pole', x - 2, RAIL - 60, 4, 76, fill=YELLOW)
    text(g, 'YOU', x - 40, RAIL - 142, 13, YELLOW, 700, w=80, align='center')
    i = picture(g, 'portrait', rank_of(rp).lower(), x - 30, RAIL - 122, 60, 60, 'You · portrait')
    put(i, cornerRadius=8, cornerStyle='chamfer', stroke=YELLOW, strokeWeight=3, strokeAlign='inside')
    new('vector', g, 'You · point', x - 9, RAIL - 62, path='M0 0H18L9 10Z', fill=YELLOW)
    text(g, f'{spaced(rp)}', x - 45, RAIL + 20, 16, YELLOW, 900, w=90, align='center')
    text(g, 'your points', x - 45, RAIL + 38, 12, YELLOW, w=90, align='center')

def goals(f, rp, W, H):
    """The bar that stays: the next stop and the next unit, with the way to go."""
    y, h = H - 54, 54; half = W / 2
    bar = box(f, 'Your goals (stays)', 0, y, W, h, down('#2B3238', '#14171A'), stroke='#75808A', sw=1.2)
    spots, _, _ = plan(rp, 3); nxt = next(s for _, _, s, st in spots if st == 'next')
    before = max([s[0] for _, _, s, st in spots if st == 'done'])
    if nxt[2]: before = rp - (rp - 17000) % LOOP_STEP
    def cell(x, head, draw, name, need, share, kind=None):
        draw(x + 14)
        text(bar, head, x + 74, 6, 12, GREY, 700, letterSpacing='4%'); t = title(bar, name, x + 74, 21, 18)
        if kind: text(bar, UNITS[kind][1], x + 74 + get(t)['width'] + 8, 27, 12, GREY)
        text(bar, f'{spaced(need)} RP', x + half - 132, 7, 19, YELLOW, 900, w=112, align='right'); text(bar, 'to go', x + half - 132, 31, 12, GREY, w=112, align='right')
        new('rectangle', bar, 'Way · track', x + 74, 45, half - 94, 4, fill='#0E1012'); new('rectangle', bar, 'Way · done', x + 74, 45, max(2, (half - 94) * share), 4, fill=YELLOW)
    what, i = next((g for g in nxt[1] if g[0] == 'unit'), nxt[1][0])
    words_of = lambda w, k: f'+{spaced(k)} parts' if w == 'parts' else UNITS[k][0] if w == 'unit' else f"{NAMES[w][k]['name']} {w}"
    art = lambda w, k: (lambda x: picture(bar, 'coin' if w == 'parts' else w, '' if w == 'parts' else k, x, 6, 52, 42))
    cell(0, 'NEXT STOP', art(what, i), words_of(what, i).upper(), nxt[0] - rp, (rp - before) / (nxt[0] - before), i if what == 'unit' else None)
    new('rectangle', bar, 'Seam', half - 1, 8, 2, 38, fill='#4A535B')
    unit = next(((s[0], g[1]) for s in STOPS if s[0] > rp for g in s[1:] if g[0] == 'unit' and g[1] not in EARLY), None)
    if unit and unit[0] == nxt[0]: unit = next(((s[0], g[1]) for s in STOPS if s[0] > unit[0] for g in s[1:] if g[0] == 'unit' and g[1] not in EARLY), None)
    if unit:
        last = max(s[0] for s in STOPS if s[0] <= rp and any(g[0] == 'unit' for g in s[1:]))
        cell(half, 'NEXT UNIT' if what != 'unit' else 'THE UNIT AFTER IT', art('unit', unit[1]), UNITS[unit[1]][0].upper(), unit[0] - rp, (rp - last) / (unit[0] - last), unit[1])
    else:
        art('parts', 0)(half + 14)
        text(bar, 'THE ROAD GOES ON WITHOUT END', half + 74, 6, 12, GREY, 700, letterSpacing='4%'); title(bar, f'+{LOOP_PARTS} PARTS EVERY {LOOP_STEP} RP', half + 74, 21, 18)

src05, src10 = find('J05d'), find('J10a')
shown = {}                                     # code -> frame: the pictures to write, also of changed screens of others
def renote(f, add, *swaps):
    """The note of a screen that exists: words swapped, and what #453 adds at its end (once)."""
    old = ((get(f).get('annotations') or [{'label': get(f)['name']}])[0]['label']).split(' (#453) ')[0]
    for a, b in swaps:
        assert a in old or b in old, (get(f)['name'], a)
        old = old if b and b in old else old.replace(a, b)
    note(f, old + (' (#453) ' + add if add else ''))
def goto(i, dest): put(i, interactions=[{'trigger': {'type': 'onClick'}, 'actions': [{'type': 'navigate', 'dest': dest}], 'transition': {'type': 'dissolve'}, 'duration_ms': 150, 'easing': 'easeOut'}])
# the hall behind the screens, with the units these players have now: no Lynx for a new player, the Rhino in place of the Scorpion for the Commander
def behind(f, picture):
    i = next(k['id'] for k in kids(f) if k['name'].startswith('Hangar (the live hall)')); one('image.replace', ids=[i], data=file64(f'hall/{picture}.jpg')); put(i, name=f'Hangar (the live hall) · {picture}')
HALL = {'hub-new-player': 'hub-three-units', 'drive-in': 'drive-in-three-units', 'hub': 'hub-rhino', 'hub-door-shut': 'hub-rhino-door-shut'}
for k in kids(page):
    was = next((c['name'].split(' · ')[-1] for c in (kids(k['id']) if k['type'] == 'FRAME' else []) if c['name'].startswith('Hangar (the live hall)')), None)
    if was in HALL or was in HALL.values():
        if was in HALL: behind(k['id'], HALL[was])
        code = k['name'].split(' ')[0]; shown[{'Edge · Hangar': 'S1', 'Edge · Loadout': 'S2'}.get(k['name'][:14].strip(), {'Edge · Hangar on a phone with a notch': 'S1'}.get(k['name'], code))] = k['id']

right = max(get(k['id'])['absoluteBounds']['x'] + get(k['id'])['absoluteBounds']['width'] for k in kids(page)) + 120
row = get(src05)['absoluteBounds']['y']
def beside(src):
    """A copy of the screen `src` on the next free place, right of everything."""
    at = get(src)['absoluteBounds']
    return one('edit.duplicate', ids=[src], dx=right - at['x'], dy=row - at['y'], map=True)['map'][str(src)]
def screen(code, rp, parts, W=844, H=390):
    """An empty road screen: the hangar behind, the way back, the title, the parts and the profile."""
    global right
    f = beside(src05)
    put(f, name=OWN[code], interactions=[]); right += max(W, 844) + 120
    keep = ('Hangar (the live hall)', 'Button/Back')
    drop(*[k['id'] for k in kids(f) if not k['name'].startswith(keep)])
    put(f, width=W, height=H)
    g = next(k['id'] for k in kids(f) if k['name'].startswith('Hangar')); one('image.replace', ids=[g], data=file64('road/ground.webp'))
    put(g, name='Ground · a glimmer of the hangar above, plain steel below', x=(W - 844) / 2)
    title(f, 'RANK ROAD', 68, 6, 26)
    text(f, f'{rank_of(rp).upper()} · {spaced(rp)} RP', 68, 38, 13, YELLOW, 700)
    b = box(f, 'Button · PROFILE → J05d', W - 118, 7, 108, 46, down('#4A5661', '#2A3138'), 9, '#8B949C', 1.6)
    picture(b, 'portrait', rank_of(rp).lower(), 7, 7, 32, 32, cornerRadius=5, cornerStyle='chamfer'); title(b, 'PROFILE', 46, 13, 16)
    c = box(f, 'Parts', W - 236, 7, 108, 46, '#14171ACC', 9, '#59636C', 1.2)
    coin(c, parts, 0, 13, 17, plus=False, w=108)
    return f

def road_screen(code, rp, parts, at=None, W=844, H=390, loops=3, note_text=''):
    f = screen(code, rp, parts, W, H)
    spots, me, end = plan(rp, loops)
    off = max(0, min(end - W, me - W * .36)) if at is None else at
    g = road(f, rp, off, W, loops)
    goals(f, rp, W, H)
    note(f, note_text)
    return f

R = {}
R['J05h'] = road_screen('J05h', 2215, 1240, note_text="J05h · The rank road (#453): one line from Rookie to General, moved with a finger. Opens from the name plate in the hangar and stands at the player's own place: left what is earned (tick), then YOU on the rail, then the next stop (yellow rim, lit), then what is still locked, in full colour with only a lock, because that is what the player plays for. The rail is filled up to the player. A rank's stop is large: the figure, the unit as the prize with its name, its type in the words and bars of the loadout (MEDIUM · HOWITZER) and the parts to unlock it or FREE, and the camo. The price in a battle is not on the road, so the two are never mixed up; it is on the unit page (J04e). Between the ranks one small thing at a time: parts, an insignia or a camo. The bar below stays and says the two goals: the next stop and the next unit, with the rank points to go. A tap on a stop: J05l. A tap on YOU or on the bar brings the player back to the own place. PROFILE: J05d. Back: the hangar. Behind it one small still picture (844 x 390, 2 KB): a glimmer of the hall above, plain steel below; no live blur, and the 3D hangar is not drawn while the road is open. The stops are a list: one more stop, insignia or camo is one more line in it, and nothing on this screen changes.")
R['J05i'] = road_screen('J05i', 0, 0, at=0, note_text='J05i · The road of a new player (#453). The start is Rookie with the Hare, the Jackal and the Beetle (owner, 23 December 2026): one scouts, one goes for tanks, one fires over hills. All three have wheels; the Lynx at Gunner is the first on tracks. The first small stop is at 20 points, so also a lost first battle gives something; the Lynx comes after one or two battles.')
R['J05j'] = road_screen('J05j', 4430, 1980, note_text='J05j · A big unlock is near (#453): the Ace with the Kestrel, one win away. The whole panel is lit. When a unit is the next stop, the right half of the bar shows the unit after it.')
R['J05k'] = road_screen('J05k', 17420, 5310, loops=5, note_text=f'J05k · At General (#453) everything on the road is earned. The rail goes on: every {LOOP_STEP} rank points another {LOOP_PARTS} parts, without end. Passed loop stops are not kept on the screen: only the last one, and four to come.')
R['J05m'] = road_screen('J05m', 2215, 1240, at=plan(2215, 3)[1] - 285, W=667, H=375, note_text='J05m · The rank road on the smallest screen, 667 x 375 (#453): the same sizes, less of the road in sight.')

# ---- J05l, J05p, J05q: a tap on a stop
SAYS = node("import { adviceOf } from 'ROOT/src/journey/data/advice.js'; console.log(JSON.stringify(Object.fromEntries(['howitzer', 'atgm'].map((k) => [k, adviceOf(k).how]))));")  # the unit page's own words (In the field)
def dialog(code, head, name, art, button=None, rp=2215, parts=1240):
    f = R[code] = screen(code, rp, parts)
    spots, me, end = plan(rp, 3); road(f, rp, max(0, me - 844 * .36), 844, 3); goals(f, rp, 844, 390)
    new('rectangle', f, 'Scrim · over the road', 0, 0, 844, 390, fill='#0A0B0C', opacity=.72)
    d = box(f, 'The stop', 132, 58, 580, 274, down('#4A5661', '#23292F'), 12, '#8B949C', 2, clip=True)
    new('rectangle', d, 'Window', 2, 2, 292, 270, fills=down('#D2D0C9', '#A5A49E')); picture(d, *art, 14, 40, 268, 190)
    title(d, head, 312, 18, 17, YELLOW); title(d, name, 312, 38, 44)
    if button:
        b = box(d, f'Button · {button}', 312, 217, 248, 46, down('#FFD93B', '#E0B000'), 9); title(b, button.split(' →')[0], 0, 11, 18, INK, w=248, align='center')
        text(d, 'Yours', 330, 182, 13, GREEN, 700); new('vector', d, 'Tick', 313, 185, path=TICK, strokes=[GREEN], fills=[], strokeWeight=2.4)
    x = box(f, 'Button/Close', 662, 50, 52, 52, down('#4A5661', '#2A3138'), 9, '#C9D0D6', 2); new('vector', x, 'Icon', 18, 18, path='M0 0L16 16M16 0L0 16', strokes=[BONE], fills=[], strokeWeight=4)
    return f, d
def with_camo(d, camo, y): picture(d, 'swatch', camo, 476, y, 28, 28, cornerRadius=4, cornerStyle='chamfer'); text(d, NAMES['camo'][camo]['name'], 510, y + 8, 12)
f, d = dialog('J05l', 'LIEUTENANT · RANK 8', 'HERON', ('unit', 'howitzer'))
type_line(d, 'howitzer', 312, 92); text(d, SAYS['howitzer'], 312, 112, 13, BONE, w=250, lineHeight='140%')
new('rectangle', d, 'Way · track', 312, 192, 248, 8, fill='#0E1012', stroke='#75808A', strokeWeight=1, strokeAlign='outside')
new('rectangle', d, 'Way · done', 312, 192, 248 * 215 / 1500, 8, fill=YELLOW)
text(d, '1 285 RP to go', 312, 205, 15, YELLOW, 700); text(d, 'opens at 3 500', 430, 207, 12, GREY, w=130, align='right')
text(d, 'To unlock:', 312, 238, 13, BONE); coin(d, UNITS['howitzer'][4], 384, 235, 16, plus=False); with_camo(d, 'arctic', 230)
note(f, "J05l · A tap on a stop (#453): what it is, large; its type; what the unit page says about it (In the field); the rank points to go, and the parts to unlock it or FREE, with the camo of the rank. An insignia shows as the patch, a camo on the Bison. A stop that is reached: J05p, J05q. A swipe left or right goes to the next stop; Rookie's three units have a page each. The cross, Back or a tap beside it closes it.")
f, d = dialog('J05p', 'MARINE · RANK 6', 'VIPER', ('unit', 'atgm'), 'SEE THE VIPER → J04e')
drop(kid(d, 'Yours'), kid(d, 'Tick'))
type_line(d, 'atgm', 312, 92); text(d, SAYS['atgm'], 312, 112, 13, BONE, w=250, lineHeight='130%')
text(d, 'To unlock:', 312, 193, 13, BONE); coin(d, UNITS['atgm'][4], 384, 190, 16, plus=False); with_camo(d, 'fleck', 185)
note(f, 'J05p · J05l for a unit that is open but not bought (#453): no way to go any more; the yellow button leads to its page (J04e), where it is bought. A unit that is the player\'s says "Yours" with a tick in place of the price, and the button is TO THE LOADOUT (J04a).')
f, d = dialog('J05q', 'ON THE ROAD AT 740 RP', 'SHADOW', ('camo', 'shadow'), 'SHOW MY LOOK → J05b')
text(d, 'CAMO', 312, 92, 12, BONE, 700); text(d, 'Shown on all your units, to you and to the one you play against.', 312, 112, 13, BONE, w=250, lineHeight='140%')
note(f, 'J05q · J05l for a camo or an insignia that is the player\'s (#453): "Yours" with a tick, and SHOW MY LOOK (J05b for a camo, J05a for an insignia). Parts that were paid have the tick and no button.')

# ---- J05n: all of the road, in rows
f = R['J05n'] = screen('J05n', 2215, 1240, 1688, 100)
drop(*[k['id'] for k in kids(f)])
spots, me, end = plan(2215, 4); W = 1688; cuts, start = [], 0
while start < end - 30:
    stop = max([x + w + 11 for x, w, _, _ in spots if x + w + 11 <= start + W] + [0]); cuts.append((start, stop)); start = stop
    if stop >= spots[-1][0] + spots[-1][1]: break
put(f, width=W, height=len(cuts) * 270 + 20, fill='#1B1F23')
for k, (a, b) in enumerate(cuts):
    g = new('frame', f, f'Row {k + 1}', 0, k * 270 - 44, W, 330, fills=[], clip=False); road(g, 2215, a, W, 4, last=b)
right += W; note(f, 'J05n · Not a screen: the whole road from Rookie to General and on, cut in rows, with every stop (#453). The player stands at 2 215 points. The list is art/brand-v2/rank_road_data.py; why each thing stands where it does is on the wiki page Spec-2026-12-23-rank-road.')

# ---- J05d: fifteen ranks, and the way to the road
f = src05; at = lambda i, *names: next(k['id'] for k in kids(i) if k['name'] in names)
put(at(f, 'Rank 5 of 10', 'Rank 7 of 15'), name='Rank 7 of 15', characters='Rank 7 of 15')
old = at(f, 'Ladder · ten ranks', 'Ladder · fifteen ranks'); drop(old)
l = new('frame', f, 'Ladder · fifteen ranks', 218, 134, 586, 160, fills=[])
for n, (who, p) in enumerate(RANKS):
    c = new('frame', l, f'Rank · {who}', n % 8 * 73.25, n // 8 * 84, 73, 76, fills=[]); now = who == 'Commander'
    picture(c, 'portrait', who.lower(), 14.5, 0, 44, 44, f'Avatar · {who}', cornerRadius=5.3, cornerStyle='chamfer', stroke=YELLOW if now else LINE, strokeWeight=3 if now else 1.2, strokeAlign='inside', opacity=1 if p <= 2215 else .6)
    if p > 2215: new('vector', c, 'Lock', 44, 28, path=LOCK, fill=BONE)
    text(c, who, -4, 48, 12, YELLOW if now else BONE, w=81, align='center', letterSpacing='-3%'); text(c, spaced(p), 0, 62, 12, GREY, w=73, align='center')
c = box(l, 'Button · THE ROAD → J05h', 7 * 73.25 + 2, 84, 69, 76, down('#4A5661', '#2A3138'), 8, YELLOW, 1.6)
new('vector', c, 'Icon', 13, 16, path='M0 6H43M6 0V12M21 0V12M36 0V12', strokes=[YELLOW], fills=[], strokeWeight=4); title(c, 'THE ROAD', 0, 42, 15, w=69, align='center')
note(f, "J05d · Opens from the rank road (PROFILE) and from the friends' list (own name). Left your figure: it follows the rank, you do not choose it. The ladder shows all fifteen ranks (#452) in two rows, eight and seven; the ones to come are dim but visible. The sixteenth place is the way to the road (J05h); a tap on a rank opens the road at that rank. Rank points only go up. Not signed in: the green line becomes the button KEEP YOUR PROGRESS (J03c). Change look is top right, the four numbers are one row under the ladder.")

# ---- J10c: a new rank and what it brings, on one screen
f = find('J10c'); own = at
fig = lambda i, who: one('image.replace', ids=[i], data=bytes_of_whole(who))
def bytes_of_whole(who):
    out = io.BytesIO(); figure(who).save(out, 'WEBP', quality=88, alpha_quality=95); return base64.b64encode(out.getvalue()).decode()
i = own(f, 'Figure · Sergeant, stepping back', 'Figure · Demolisher, stepping back'); fig(i, 'demolisher')
a = figure('demolisher'); put(i, name='Figure · Demolisher, stepping back', x=-70, y=390 - 182 * a.height / a.width, width=182, height=182 * a.height / a.width)
put(own(f, 'RANK 4', 'RANK 6'), name='RANK 6', characters='RANK 6', y=16); put(own(f, 'MARINE'), y=36)
i = next(k['id'] for k in kids(f) if k['name'].startswith('You have left the')); put(i, name='You have left the demolishers behind.', characters='You have left the demolishers behind.', y=110)
put(own(f, 'ALSO NEW', 'NEW WITH THIS RANK'), name='NEW WITH THIS RANK', characters='NEW WITH THIS RANK', y=138)
drop(*[k['id'] for k in kids(f) if k['name'] in ('Sticker · Wolf', 'Camo · Swamp', 'The Wolf insignia and the Swamp camo', 'New unit · Viper', 'New camo · Fleck')])
u = box(f, 'New unit · Viper', 235, 158, 226, 148, '#23272B', 8, '#8B949C', 2, clip=True); new('rectangle', u, 'Window', 0, 0, 226, 102, fills=down('#D2D0C9', '#A5A49E')); picture(u, 'unit', 'atgm', 10, 4, 206, 96, foot=True)
title(u, 'VIPER', 12, 106, 20); type_line(u, 'atgm', 12, 129); price_tag(u, 'atgm', 216, 112)
u = box(f, 'New camo · Fleck', 475, 158, 134, 148, '#23272B', 8, '#8B949C', 2, clip=True); new('rectangle', u, 'Window', 0, 0, 134, 102, fills=down('#D2D0C9', '#A5A49E')); picture(u, 'camo', 'fleck', 6, 10, 122, 88, foot=True)
title(u, 'FLECK', 12, 106, 20); text(u, 'Camo', 12, 129, 12, '#C9C6BF')
b = next(k['id'] for k in kids(f) if k['name'].startswith(('Button · SHOW MY LOOK', 'Button · SEE THE VIPER'))); put(b, name='Button · SEE THE VIPER → J04e'); put(next(k['id'] for k in kids(b) if get(k['id'])['type'] == 'TEXT'), characters='SEE THE VIPER', name='SEE THE VIPER')
note(f, 'J10c · A new rank (#453): the rank, its unit and its camo on ONE screen, after the count of J10a; J10d no longer comes for a rank. Here a player goes from Demolisher to Marine, rank 6 of 15. The old figure steps back, the new one steps into the light, with one heavy drum hit. The yellow button is about the unit: SEE THE VIPER (J04e) when it is for sale, TO THE LOADOUT when it is free, SHOW MY LOOK when the rank has no unit. Two ranks in one battle: the highest on this screen, the units and looks of both. More than two new things: smaller cards, two on a row; more than four: the last says how many more. The words and buttons stand in one centred column (#308; owner, 22 December 2026); the figures give way.')

# ---- J10d: what a deed opens
f = find('J10d'); put(f, name='J10d · Rewards · a new look for a deed')
put(own(f, 'RANK 5 · COMMANDER', 'DEED DONE'), name='DEED DONE', characters='DEED DONE'); put(own(f, 'TWO NEW UNITS', 'NEW CAMO'), name='NEW CAMO', characters='NEW CAMO')
i = next(k['id'] for k in kids(f) if k['name'].startswith(('They are yours', 'You destroyed'))); put(i, name='You destroyed 1 200 units. The Urban camo is yours.', characters='You destroyed 1 200 units.\nThe Urban camo is yours.')
drop(*[k['id'] for k in kids(f) if k['name'] in ('New units', 'New camo · Urban')])
u = box(f, 'New camo · Urban', 329, 176, 186, 124, '#23272B', 8, '#8B949C', 2, clip=True); i = picture(u, 'swatch', 'urban', 0, -48, 186, 186); title(u, 'URBAN', 12, 97, 18, name='URBAN')
new('rectangle', u, 'Name plate', 0, 92, 186, 32, fill='#23272B'); drop(kid(u, 'URBAN')); title(u, 'URBAN', 12, 97, 18); text(u, 'Camo', 120, 101, 12, '#C9C6BF', w=54, align='right')
b = next(k['id'] for k in kids(f) if k['name'].startswith(('Button · TO THE LOADOUT', 'Button · SHOW MY LOOK'))); put(b, name='Button · SHOW MY LOOK → J05b'); put(next(k['id'] for k in kids(b) if get(k['id'])['type'] == 'TEXT'), characters='SHOW MY LOOK', name='SHOW MY LOOK')
note(f, 'J10d · A camo or an insignia for a deed (battles played, won, units destroyed), after the count of J10a. Since #453 the units come with their rank on J10c. Several deeds in one battle stand side by side on this one screen; more than eight: the last ones earned, and the words say how many more. The words and buttons stand centred as on J10c (#308; owner, 22 December 2026).')

# ---- J10a, J10b, J10e: the count, one panel for the three
def walk(i):
    for k in kids(i):
        yield k
        yield from walk(k['id'])
def plate(f, rp, parts):
    """The hangar's own name plate and the counting parts, dimmed behind or lit: the same numbers as the panel."""
    to, name = next((p, n) for n, p in RANKS if p > rp); have = POINTS[rank_of(rp)]
    for k in walk(next(k['id'] for k in kids(f) if k['name'] == 'Plate/Profile')):
        if k['name'] == 'Rank' and get(k['id'])['type'] == 'TEXT': put(k['id'], characters=f'{rank_of(rp).upper()} · {spaced(rp)} RP')
        if k['name'] == 'To next rank': put(k['id'], characters=f'{spaced(to - rp)} RP to {name}')
        if k['name'] == 'Rank points': put(k['id'], width=180 * (rp - have) / (to - have))
    put(next(j['id'] for k in kids(f) if k['name'].startswith('Plate/Parts · counting') for j in kids(k['id']) if get(j['id'])['type'] == 'TEXT'), characters=spaced(parts))
def rewards(f, head, lines, before, after):
    """The panel: what was earned, the rank, and the piece of the road of this battle with the stops passed and the next one."""
    p = kid(f, 'Rewards'); shut = next(k['id'] for k in kids(p) if k['name'].startswith('Button/Close')); drop(*[k['id'] for k in kids(p) if k['id'] != shut])
    put(p, x=179, y=84, width=486, height=296); put(shut, x=436)
    title(p, head, 20, 10, 26)
    for k, (a, b, c) in enumerate(lines):
        y = 53 + k * 22; text(p, a, 20, y, 13.5); text(p, b, 170, y, 13.5, GREY, w=140, align='right') if b else None; text(p, c, 330, y - 2, 16, YELLOW, 700, w=136, align='right')
    to, name = next((q, n) for n, q in RANKS if q > after)
    new('rectangle', p, 'Line', 20, 119, 446, 1, fill='#75808A')
    text(p, f'{rank_of(after).upper()} · {spaced(after)} RP', 20, 127, 13, BONE, 700); text(p, f'{spaced(to - after)} RP to {name}', 266, 128, 12, GREY, w=200, align='right')
    title(p, 'ON YOUR ROAD', 20, 150, 18, YELLOW)
    passed = [s for s in STOPS if before < s[0] <= after]; nxt = next(s for s in STOPS if s[0] > after); last = max(s[0] for s in STOPS if s[0] <= before)
    at = [(last, 20)] + ([(passed[0][0], 152), (nxt[0], 330)] if passed else [(nxt[0], 243)])      # points -> place on the rail
    def x_of(rp): (a, xa), (b, xb) = next((m, n) for m, n in zip(at, at[1:]) if rp <= n[0]); return xa + (xb - xa) * (rp - a) / (b - a)
    x0, x1 = x_of(before), x_of(after)
    new('rectangle', p, 'Rail', 20, 262, 446, 10, fill='#0E1012', stroke='#75808A', strokeWeight=1, strokeAlign='outside')
    new('rectangle', p, 'Rail · before', 20, 262, max(1, x0 - 20), 10, fill=YELLOW)
    if x1 > x0: new('rectangle', p, 'Rail · this battle', x0, 262, max(2, x1 - x0), 10, fill=BONE)
    for (what, i), state, x, line in [(q[1], 'done', at[1][1], 'New') for q in passed] + [(nxt[1], 'far', at[-1][1], f'{spaced(nxt[0] - after)} RP to go')]:
        new('rectangle', p, 'Post', x - 3, 250, 6, 14, fill=YELLOW if state == 'done' else '#59636C')
        t = box(p, f'Stop · {i}', x - 40, 178, 80, 74, down('#3F4A54', '#22282E'), 10, GREEN if state == 'done' else LINE, 2.5 if state == 'done' else 1.6, clip=True)
        if what == 'parts': picture(t, 'coin', '', 14, 8, 52, 40); text(t, f'+{i}', 0, 50, 15, BONE, 700, w=80, align='center')
        else: picture(t, what, i, 14, 8, 52, 58)
        badge(t, 57, 4, state)
        a, b = ('New', f'{i} parts') if state == 'done' and what == 'parts' else (f'{i} parts' if what == 'parts' else NAMES[what][i]['name'], line)
        text(p, a, x + 48, 196, 15, GREEN if state == 'done' else BONE, 700); text(p, b, x + 48, 216, 12, GREY)
def battle(won, damage): return RATES['win' if won else 'loss'] + damage // RATES['rpPer'], damage // RATES['partsPer']
def lines_of(won, damage):
    d = f'{spaced(damage)} damage'; return [('Victory' if won else 'Defeat', '', f"+{RATES['win' if won else 'loss']} RP"), ('Score', d, f"+{damage // RATES['rpPer']} RP"), ('Parts', d, f"+{damage // RATES['partsPer']}")]
ROAD_LINE = 'Under the lines stands the piece of the rank road of this battle: the yellow rail grows by the white part, and the next stop stands there with the points to go, so every battle shows what comes nearer; a tap on it opens the road (J05h). The panel is 486 x 296 px, one form for J10a, J10b and J10e.'
f = src10; plate(f, 2379, 1706); rewards(f, 'YOU EARNED', lines_of(True, 3240), 2297, 2379)
renote(f, ROAD_LINE + ' Here the battle after J10e.', ('Panel 446 px wide, 98 px from the top', 'Panel 486 px wide, 84 px from the top'), ('Win = 20 rank points, plus points from the score (damage / 900)', 'Win = 50 rank points, a draw 30, a defeat 20 (from 100 damage on), plus points from the score (damage / 100)'), ('J10c and J10d come by themselves', 'J10c, and J10d for a deed, come by themselves'))
shown['J10a'] = f
f = find('J10b '); plate(f, 2244, 1270); rewards(f, 'YOU STILL EARNED', lines_of(False, 900), 2215, 2244)
renote(f, ROAD_LINE + ' A defeat gives 20 rank points from 100 damage on, and the score.', ('only fewer lines', 'with the same three lines')); shown['J10b'] = f

f = R['J10e'] = beside(src10)
right += 964; put(f, name=OWN['J10e'], interactions=[]); plate(f, 2297, 1598); rewards(f, 'YOU EARNED', lines_of(True, 3240), 2215, 2297)
assert battle(True, 3240) == (82, 108) and battle(False, 900) == (29, 30)
note(f, 'J10e · The count of J10a or J10b when the battle passed one or more small stops (#453): no screen of its own. Under the lines the piece of the road of this battle: the yellow rail grows by the white part, a stop that is passed gets its tick with one click of steel, and the next one stands beside it with the points to go. The parts of the stops are in the parts plate. Up to three passed stops stand side by side; more: "+4 more". A new rank follows on J10c. No stop passed: only the next one stands here (J10a, J10b). A tap on it opens the road (J05h).')

# ---- J10g, J10h: why a battle gave less (one short line, in the place of the damage)
f = R['J10g'] = beside(src10); right += 964; put(f, name=OWN['J10g'], interactions=[]); plate(f, 2229, 1254)
rewards(f, 'YOU EARNED', [('Victory', 'they left too soon', '+10 RP'), ('Score', '420 damage', '+4 RP'), ('Parts', '420 damage', '+14')], 2215, 2229)
note(f, 'J10g · J10a when the other one gave up before it was a real battle (#452, #453): less than 1 000 damage done and shorter than the least time. The win pays 10 rank points, and the word beside it says why: "they left too soon". Nothing else changes.')
f = R['J10h'] = beside(src10); right += 964; put(f, name=OWN['J10h'], interactions=[]); plate(f, 2215, 1348)
rewards(f, 'YOU EARNED', [('Victory', 'against the computer', 'No RP'), ('Parts', '3 240 damage', '+108')], 2215, 2215)
note(f, 'J10h · J10a, or J10b after a defeat, for a battle against the computer the player chose (#453): parts only. The line says so: "against the computer · No RP". The piece of the road stands still, without a white part. Never for a computer that came by itself: that one counts, and is not told.')

# ---- J10f: once, for a player who was here before the road
f = R['J10f'] = beside(find('J10d'))
right += 964; put(f, name=OWN['J10f'], interactions=[])
put(kid(f, 'DEED DONE'), characters='COMMANDER · RANK 7 OF 15', y=14); put(kid(f, 'NEW CAMO'), characters='THE RANK ROAD', y=34)
put(next(k['id'] for k in kids(f) if k['name'].startswith('You destroyed')), characters='You had come a long way already. All you passed is yours, at once.', x=142, y=96, width=560)
drop(kid(f, 'New camo · Urban'))
q = box(f, 'What you passed', 122, 126, 600, 176, down('#3A444DF2', '#1D2227F7'), 10, '#75808A', 2)
picture(q, 'coin', '', 28, 12, 50, 50); text(q, '+1 000', 90, 10, 28, YELLOW, 900); text(q, 'parts', 90, 43, 12, GREY)
for k, i in enumerate(('grenade', 'bayonet')):
    picture(q, 'insignia', i, 262 + k * 160, 10, 52, 52); text(q, NAMES['insignia'][i]['name'], 322 + k * 160, 28, 13)
for k, i in enumerate(('rust', 'shadow', 'splinter')):
    picture(q, 'camo', i, 16 + k * 194, 68, 180, 84, foot=True); text(q, f"{NAMES['camo'][i]['name']} camo", 16 + k * 194, 154, 12, w=180, align='center')
b = next(k['id'] for k in kids(f) if k['name'].startswith('Button · SHOW MY LOOK')); put(b, name='Button · SEE THE ROAD → J05h'); put(next(k['id'] for k in kids(b) if get(k['id'])['type'] == 'TEXT'), characters='SEE THE ROAD')
note(f, 'J10f · Once, at the first visit after the road came (#453), for a player who had rank points already: one screen with everything of the stops that were passed and was not owned yet, however many. Here a Commander with 2 215 points: 1 000 parts, two insignia and three camos; the others of the road were his already by a rank or a deed. More than fits: the last place says "+12 more". SEE THE ROAD opens J05h; Later: the hangar, with NEW on Change look. When a unit he bought costs less now, the parts that came back are in the same number, and the line under "parts" says so: "500 came back: a unit costs less now". Never again after that.')

# ---- the screens that showed ten ranks, the old start or an old price. Each change sets a value, so a second run changes nothing more.
def words_of(f, swaps):
    """Texts by what they say: {old: new}. Stops when a text is neither old nor new any more."""
    seen = {}
    for k in walk(f):
        if k['type'] == 'TEXT': seen.setdefault(get(k['id'])['characters'], []).append(k['id'])
    for old, fresh in swaps.items():
        if old not in seen and fresh not in seen: sys.exit(f"{get(f)['name']}: no text '{old}' or '{fresh}'")
        for i in seen.get(old, []): put(i, characters=fresh)
def tops(*starts): return [(s, find(s + ' ')) for s in starts]

# the name plate leads to the road; a new player's first rank is 40 points away, and nothing is for sale yet, so no line under the plates
PLATE = 'The name plate opens the rank road (J05h), and PROFILE there the profile (J05d); the figure still opens the profile.'
for code, f in tops('J03a', 'J03b', 'J03d', 'J03g', 'J11d') + [('S1', find('Edge · Hangar'))]:
    goto(kid(f, 'Plate/Profile'), R['J05h']); shown[code] = f
    if code in ('J03a', 'J03d', 'J11d'):
        words_of(f, {'100 RP to Corporal': '40 RP to Gunner'}); drop(*[k['id'] for k in kids(f) if k['name'] == 'Short of money'])
        renote(f, PLATE + ' A new player has the Hare, the Jackal and the Beetle (owner, 23 December 2026): the Jackal stands on the lift, the Beetle in a bay, the Hare behind the Jackal. The line under the plates ("Heron: 600 short, about 7 battles") speaks of a unit that is for sale at the rank of the player; the first one is the Bison, from Sergeant on, so a new player does not see it.')
    else: renote(f, PLATE + (' The Commander has the Rhino in the bay where the Scorpion stood: the Scorpion now comes at Colonel.' if code == 'J03b' else ''))
f = find('J03i '); words_of(f, {'Rookie, 40 RP, 240 parts. On this phone.': 'Rookie, 20 RP, 240 parts. On this phone.'}); shown['J03i'] = f

# the loadout: the units in the order of the road, what is not open yet with its rank
ORDER = [g[1] for s in STOPS for g in s[1:] if g[0] == 'unit']; UNIT_AT = {g[1]: s[0] for s in STOPS for g in s[1:] if g[0] == 'unit'}
KIND = {v[0]: k for k, v in UNITS.items()}
rank_no = lambda rp: [n for n, _ in RANKS].index(rank_of(rp)) + 1
def bring(src, parent, name):
    """A copy of the layer `src` in `parent`."""
    d = one('edit.duplicate', ids=[src], dx=0, dy=0, map=True)['map'][str(src)]; one('node.reparent', ids=[d], parent=parent); put(d, name=name); return d
locked_tile = kid(kid(kid(find('J04a '), 'Level · Heavy'), 'List'), 'Tile/Unit · Rhino → J04i')
def unit_picture(window, u, w, dim=None):
    drop(*[k['id'] for k in kids(window) if k['name'].startswith('Picture ·')])
    picture(window, 'unit', u, 4, 4, w - 8, 48, f'Picture · {UNITS[u][0]}', foot=True, **({'opacity': dim} if dim else {}))
def column(f, level, status):
    """The tiles of one level: {unit: 'own' | 'buy' | 'locked'}, placed in the order of the road."""
    col = kid(f, f'Level · {level}'); l = kid(col, 'List'); wide = get(col)['width']; tw = 84 if wide > 250 else 72.7; step = 88 if wide > 250 else 76.7
    units = [u for u in ORDER if u in status]
    drop(*[k['id'] for k in kids(l) if k['name'].startswith('Tile/Unit') and KIND[re.split(' · | → ', k['name'])[1]] not in units])
    if units: drop(*[k['id'] for k in kids(l) if k['name'] == 'All in your loadout'])
    for n, u in enumerate(units):
        name = UNITS[u][0]; t = next((k['id'] for k in kids(l) if k['name'].split(' → ')[0] == f'Tile/Unit · {name}'), None)
        line = {'own': UNITS[u][1].upper(), 'buy': f'BUY {spaced(UNITS[u][4])}', 'locked': f'RANK {rank_no(UNIT_AT[u])}' if UNIT_AT[u] in RANK_AT else f'{spaced(UNIT_AT[u])} RP'}[status[u]]
        if t and not any(get(k['id']).get('characters') == line for k in kids(t)): drop(t); t = None
        if not t and status[u] == 'locked':
            t = bring(locked_tile, l, f'Tile/Unit · {name} → J04i'); put(t, width=tw)
            win = kid(t, 'Window'); put(win, width=tw); put(kid(win, 'Ground'), width=tw); put(kid(t, 'Foot'), width=tw)
            old = next(k['id'] for k in kids(win) if k['name'].startswith('Picture ·')); dim = get(old).get('opacity')
            unit_picture(win, u, tw, dim)
            put(kid(t, 'RHINO'), name=name.upper(), characters=name.upper(), width=tw)
            i = next(k['id'] for k in kids(t) if get(k['id']).get('characters', '').startswith('RANK ')); put(i, name=line, characters=line)
            g = get(i)['width'] + 14; put(kid(t, 'Lock'), x=(tw - g) / 2); put(i, x=(tw - g) / 2 + 14)
        assert t, (get(f)['name'], u, status[u])
        put(t, x=5 + n % 3 * step, y=n // 3 * 88)
def place(f, n, u, tail=''):
    """Place n of the rack holds the unit u."""
    rack = kid(f, 'Loadout · six places'); p = next(k['id'] for k in kids(rack) if k['name'].startswith(f'Place {n} ·')); was = re.split(' · | → ', get(p)['name'])[1]; name, w = UNITS[u][0], get(p)['width']
    if was == name: return
    put(p, name=get(p)['name'].replace(was, name)); drop(*[k['id'] for k in kids(p) if k['name'].startswith('Picture ·')])
    i = picture(p, 'unit', u, 4, 18, w - 8, 54, f'Picture · {name}', foot=True)
    t = next(k['id'] for k in kids(p) if k['name'] == was.upper()); put(t, name=name.upper(), characters=name.upper())
    b = next(k['id'] for k in kids(p) if k['name'].startswith('Level · ')); put(b, name=f'Level · {UNITS[u][5]}')
    for m, k in enumerate(kids(b)): put(k['id'], fill=YELLOW if m < UNITS[u][6] else '#5B6369')
def stand(have, rack, parts_seen):
    """{level: {unit: status}} of a player with `have` units and `rack` in the loadout, at `parts_seen` rank points."""
    out = {'Light': {}, 'Medium': {}, 'Heavy': {}}
    for u in ORDER:
        if u not in rack: out[UNITS[u][5]][u] = 'own' if u in have else 'buy' if UNIT_AT[u] <= parts_seen else 'locked'
    return out
LOAD = 'The units stand in the order of the rank road, so the next one to come is the first that is locked; a locked one says its rank of the fifteen (#452). "First unit" is the dearest thing a first battle asks: the hall and the cheapest unit of the loadout.'
FIRST = ('First unit: 160K with building', 'First unit: 140K with building')
f = find('J04a ')
rack = kid(f, 'Loadout · six places')
if any(k['name'].startswith('Place 3 · Lynx') for k in kids(rack)):          # the start: Hare, Jackal, Beetle, three places free
    lynx, jackal, beetle = (next(k['id'] for k in kids(rack) if k['name'].startswith(f'Place {n} · ')) for n in (3, 4, 2)); xs = [get(i)['x'] for i in (beetle, lynx, jackal)]
    put(beetle, x=xs[1], name='Place 3 · Beetle'); put(next(k['id'] for k in kids(beetle) if k['name'] == '2'), name='3', characters='3')
    put(jackal, x=xs[0], name='Place 2 · Jackal → J04c'); put(next(k['id'] for k in kids(jackal) if k['name'] == '4'), name='2', characters='2')
    put(lynx, name='x'); drop(lynx); free = next(k['id'] for k in kids(rack) if k['name'] == 'Place 5 · free')
    four = bring(free, rack, 'Place 4 · free'); put(four, x=xs[2], y=get(free)['y']); put(next(k['id'] for k in kids(four) if k['name'] == '5'), name='4', characters='4')
words_of(f, {'ROOM FOR 2 MORE': 'ROOM FOR 3 MORE', FIRST[0]: FIRST[1]})
START = ['buggy', 'light', 'mortar']
for level, status in stand(START, START, 0).items(): column(f, level, status)
renote(f, LOAD + ' A new player: the Hare, the Jackal and the Beetle, all in the rack; all three have wheels, so the first battle needs one hall. The seventh medium unit, the Condor (rank 11), stands a row further down: the list scrolls.', ("Here the new player's four units are all in, so Light says 'All in your loadout'. ", ''), FIRST); shown['J04a'] = f
HAVE = START + ['lynx', 'laser', 'heavy', 'breaker', 'atgm']; FIVE = ['buggy', 'light', 'heavy', 'breaker', 'atgm']
for code, rack_ in (('J04b', FIVE), ('J04c', FIVE), ('J04d', FIVE + ['lynx']), ('J04m', FIVE + ['lynx']), ('S2', FIVE)):
    f = find('Edge · Loadout' if code == 'S2' else code + ' '); shown[code] = f; words_of(f, {FIRST[0]: FIRST[1]}); place(f, 5, 'atgm')
    for level, status in stand(HAVE, rack_, 2215).items():
        if 'laser' in status and not any(k['name'].startswith('Tile/Unit · Gecko') for k in kids(kid(kid(f, 'Level · Light'), 'List'))):   # the Gecko is at home: a tile as the Beetle's
            l = kid(kid(f, 'Level · Light'), 'List'); src = next(k['id'] for k in kids(l) if k['name'].startswith('Tile/Unit · Beetle')); g = bring(src, l, get(src)['name'].replace('Beetle', 'Gecko'))
            unit_picture(kid(g, 'Window'), 'laser', get(g)['width'])
            plain = get(locked_tile); put(g, strokes=plain['strokes'], strokeWeight=plain['strokeWeight'], effects=[])
            texts = [k['id'] for k in kids(g) if k['type'] == 'TEXT']; put(next(i for i in texts if get(i)['characters'] == 'BEETLE'), name='GECKO', characters='GECKO'); put(next(i for i in texts if get(i)['characters'] == 'MORTAR'), name=UNITS['laser'][1].upper(), characters=UNITS['laser'][1].upper())
        column(f, level, status)
    if code != 'S2': renote(f, LOAD + ' A Commander: the Viper is bought, the Mantis is for sale since this rank, the Scorpion comes at Colonel.', *([FIRST]))

# the unit page: the Bison is the first thing to buy, for 500 parts, and costs 220K in a battle
for code in ('J04e', 'J04f', 'J04k', 'J04l'):
    f = find(code + ' '); shown[code] = f; words_of(f, {'Tracked extension · 250K · 9 s': 'Tracked extension · 220K · 9 s', **({} if code == 'J04f' else {'BUY · 1 000': 'BUY · 500'})})
    if code == 'J04k': words_of(f, {'1 000 parts. You keep 200. The Bison is yours for good; it is not in your loadout yet.': '500 parts. You keep 700. The Bison is yours for good; it is not in your loadout yet.'})
f = find('J04i '); words_of(f, {'OPENS AT COMMANDER': 'OPENS AT COLONEL'}); shown['J04i'] = f
renote(f, 'The Scorpion is free with the rank of Colonel, rank 13 of 15 (owner, 23 December 2026); who had it before keeps it.', ('; rank 5 is what it needs', '; the rank is what it needs'))

# your look: a Marine (950 points, 64 battles). Yours first, then the locked ones in the order in which they come; the tiles are the game's whole list
MARINE_RP, DEEDS = 950, {'battles': 64, 'won': 34, 'destroyed': 980}; A_BATTLE = 55     # rank points of a battle, half of them won
LOOK_AT = {(g[0], g[1]): s[0] for s in STOPS for g in s[1:] if g[0] in ('camo', 'insignia')}
def owned(w, x):
    if 'start' in x['get']: return True
    if (w, x['id']) in LOOK_AT: return LOOK_AT[w, x['id']] <= MARINE_RP
    k, n = next(iter(x['get'].items())); return DEEDS.get(k, 0) >= n
def when(w, x): return 0 if 'start' in x['get'] else LOOK_AT[w, x['id']] / A_BATTLE if (w, x['id']) in LOOK_AT else deed_battles(x['get'])
def grid(f, w, chosen, worn, line, scroll=0):
    """The 5 wide list of the look screen, its header and its count."""
    every = sorted(NAMES[w].values(), key=lambda x: (not owned(w, x), when(w, x))); have = sum(owned(w, x) for x in every)
    pan = next(k['id'] for k in kids(f) if k['name'].startswith('Panel (glass)')); l = kid(pan, 'List (scrolls)')
    tiles = sorted((k['id'] for k in kids(l) if k['name'].startswith('Tile ·')), key=lambda i: (get(i)['y'], get(i)['x'])); part = every[scroll * 5:scroll * 5 + len(tiles)]
    assert any(x['id'] == chosen for x in part), chosen
    looks_of = lambda i: get(i)['strokeWeight'] > 1
    marked = next(i for i in tiles if looks_of(i)); tick = next((i for i in tiles if any(k['name'] == 'On your tanks' for k in kids(i)) and i != marked), None)
    spot_of = {x['id']: n for n, x in enumerate(part)}; left = [i for i in tiles if i not in (marked, tick)]; put_at = {spot_of[chosen]: marked}
    if tick and worn in spot_of: put_at[spot_of[worn]] = tick
    elif tick: drop(tick); part = part[:-1]
    left = iter(left)
    for n, x in enumerate(part):
        i = put_at.get(n) or next(left); word = 'Sticker' if w == 'insignia' else 'Camo'
        put(i, name=f"Tile · {x['name']}", x=12 + n % 5 * 54, y=n // 5 * 54)
        for k in kids(i):
            if k['name'].startswith(word + ' ·'):
                one('image.replace', ids=[k['id']], data=bytes_of(w if w == 'insignia' else 'swatch', x['id'])[0]); put(k['id'], name=f"{word} · {x['name']}")
        lock = [k['id'] for k in kids(i) if k['name'] == 'Lock']
        if owned(w, x): drop(*lock)
        elif not lock: new('vector', i, 'Lock', 35, 32, path=LOCK, fill=BONE)
    for k in kids(pan):
        if k['type'] == 'TEXT':
            t = get(k['id'])
            if k['name'] == 'Count': put(k['id'], characters=f'{have} of {len(every)}')
            elif t['y'] > 80: put(k['id'], characters=line, name=line)
            else: put(k['id'], characters=NAMES[w][chosen]['name'].upper(), name=NAMES[w][chosen]['name'].upper())
ROAD_LOOK = 'A look of the road says its points: "Earned on the rank road, 820 RP" or "On the rank road at 7 600 RP"; a deed says its deed and how far it is ("Destroy 2 700 enemy units · 980 of 2 700"). Looks of a deed are not sold. Yours stand first, then the locked ones in the order in which a player who wins half the battles gets them. New looks and new stops join the list without a change here.'
earned = lambda w, i: f"Earned on the rank road, {spaced(LOOK_AT[w, i])} RP"
for code, w, chosen, worn, line, scroll in (('J05a', 'insignia', 'wolf', 'wolf', earned('insignia', 'wolf'), 0), ('J05b', 'camo', 'desert', 'desert', earned('camo', 'desert'), 0), ('J05f', 'camo', 'desert', 'desert', earned('camo', 'desert'), 0),
                                            ('J05c', 'insignia', 'eagle', 'wolf', f"On the rank road at {spaced(LOOK_AT['insignia', 'eagle'])} RP", None), ('J05e', 'camo', 'zebra', 'desert', 'Destroy 2 700 enemy units · 980 of 2 700', None)):
    f = find(code + ' '); shown[code] = f
    if scroll is None: scroll = max(0, sorted(NAMES[w].values(), key=lambda x: (not owned(w, x), when(w, x))).index(NAMES[w][chosen]) // 5 - 2)
    grid(f, w, chosen, worn, line, scroll)
    for k in list(walk(f)):                                         # a Marine has no Heron yet: the Rhino in its place
        if k['name'] == 'Card · Heron': put(k['id'], name='Card · Rhino')
        if k['name'] == 'HERON': put(k['id'], name='RHINO', characters='RHINO')
        if k['name'] == 'Picture · Heron': put(k['id'], name='Picture · Rhino'); one('image.replace', ids=[k['id']], data=file64(f"units/rhino-{'zebra' if code == 'J05e' else 'woodland' if w == 'insignia' else 'desert'}-{'eagle' if code == 'J05c' else 'wolf'}.webp"))
    if code == 'J05e':                                              # the Rust is this player's own now: the preview is a camo of a deed
        behind(f, 'look-zebra-jackal')
        for k in walk(f):
            if k['name'].startswith('Picture · '): one('image.replace', ids=[k['id']], data=file64(f"units/{k['name'][10:].lower()}-zebra-wolf.webp"))
        note(f, 'J05e · A camo the player does not have yet, on another unit of the loadout: the unit on the lift and all the cards wear it, the player keeps the own one. (#453) ' + ROAD_LOOK)
    elif code == 'J05f': note(f, 'J05f · The own camo on another unit of the loadout: a tap on a card puts that unit on the lift. (#453) ' + ROAD_LOOK)
    else: renote(f, ROAD_LOOK)

# the profile is a step beside the road; every tap of the road
goto(next(k['id'] for k in kids(src05) if k['name'].startswith('Button/Back')), R['J05h']); put(next(k['id'] for k in kids(src05) if k['name'].startswith('Button/Back')), name='Button/Back (steel) → J05h')
goto(kid(kid(src05, 'Ladder · fifteen ranks'), 'Button · THE ROAD → J05h'), R['J05h'])
for code in ('J05h', 'J05i', 'J05j', 'J05k', 'J05m'):
    f = R[code]; goto(kid(f, 'Button · PROFILE → J05d'), src05); goto(next(k['id'] for k in kids(f) if k['name'].startswith('Button/Back')), find('J03b '))
    for k in kids(kid(f, 'Road (scrolls)')):
        if k['name'].startswith('Stop ') and code == 'J05h': goto(k['id'], R['J05l'])
goto(kid(R['J05l'], 'Button/Close'), R['J05h'])
goto(next(k['id'] for k in kids(R['J10f']) if k['name'].startswith('Button · SEE THE ROAD')), R['J05h'])

# ---- J05o: the fifteen marks
f = R['J05o'] = new('frame', page, OWN['J05o'], right, row, 1240, 640, fill='#1B1F23'); right += 1360
title(f, 'THE FIFTEEN RANK MARKS', 32, 22, 30); text(f, '24 x 24, one colour, one path (fill-rule evenodd), as the ten that were there. New: Gunner, Demolisher, Ace, Major, Brigadier. Large, at 20 px, and at 14 px as on the name plate.', 32, 62, 13, GREY)
NEW = ('Gunner', 'Demolisher', 'Ace', 'Major', 'Brigadier')
def mark(parent, who, x, y, size, color):
    """One mark: the vector is as large as its own drawing, so it is set back to its place in the 24 x 24 field."""
    i = new('vector', parent, f'Mark · {who}', 0, 0, path=MARKS[who], fill=color); g = get(i)
    if who == 'Spy': i = drop(i) or new('vector', parent, f'Mark · {who}', 0, 0, path=MARKS[who].split('ZM')[0] + 'Z', fill=color); g = get(i)     # FigCraft fills the eye: its iris and pupil are laid on it
    x0, y0 = MARK_AT[who]; put(i, x=x + x0 * size / 24, y=y + y0 * size / 24, width=g['width'] * size / 24, height=g['height'] * size / 24)
    for q, c in ((4.6, '#23292F'), (2, color)) if who == 'Spy' else (): new('ellipse', parent, 'Eye', x + (12 - q) * size / 24, y + (12 - q) * size / 24, q * size / 12, q * size / 12, fill=c)
MARK_AT = {'Rookie': (2, 7.5), 'Gunner': (2, 4.5), 'Corporal': (2, 4.5), 'Sergeant': (2, 2), 'Demolisher': (3, .6), 'Marine': (2, .5), 'Commander': (3, 10), 'Lieutenant': (3, 6.5), 'Ace': (.3, 6.4), 'Captain': (3, 3), 'Spy': (1.5, 7.25), 'Major': (3, 2), 'Colonel': (1.54, 1.8), 'Brigadier': (3, .84), 'General': (.68, 6.7)}
for n, (who, p) in enumerate(RANKS):
    c = box(f, f'Rank {n + 1} · {who}', 32 + n % 5 * 236, 96 + n // 5 * 176, 224, 164, '#23292F', 10, YELLOW if who in NEW else '#59636C', 2 if who in NEW else 1.2)
    mark(c, who, 20, 22, 72, YELLOW); mark(c, who, 122, 30, 20, YELLOW); mark(c, who, 160, 33, 14, YELLOW)
    text(c, who.upper(), 122, 62, 12, BONE, 700); title(c, who, 20, 112, 22); text(c, f'Rank {n + 1} · {spaced(p)} RP' + (' · new' if who in NEW else ''), 20, 140, 12, GREY)
note(f, 'J05o · Not a screen: the marks of the fifteen ranks (#452), MARKS in art/brand-v2/rank_road_data.py. A mark stands before the rank on the name plate in the hangar (J03a, J03b, J03d, J03g, J11d and behind J10a, J10b, J10e), 14 px, yellow. The ten that were there are unchanged.')

# ---- J08ak: the HQ's menu when no unit of the loadout runs on tracks
f = R['J08ak'] = beside(find('J08c ')); right += 964; put(f, name=OWN['J08ak'], interactions=[])
d = kid(f, 'Dock/Actions'); drop(kid(d, 'Tile · TRACKED'))
for n, k in enumerate(k for k in kids(d) if k['name'].startswith('Tile ·')): put(k['id'], x=6 + n * 76)
put(d, x=844 - 312, width=312); i = kid(f, 'Power: 0 of 2 used'); put(i, x=get(i)['x'] + 76)
HALLS = "A hall stands in the HQ's menu only when the loadout has a unit that comes from it (owner, 23 December 2026): with no unit on tracks there is no TRACKED, with no unit on wheels no WHEELED. The second hall comes by itself in the first battle after a unit of it is in the loadout: for a new player that is the Lynx, at Gunner."
note(f, "J08ak · J08c for a loadout without a unit on tracks, as every new player's (Hare, Jackal, Beetle). (#453) " + HALLS + " The other tiles close up, the dock is 76 px narrower and stays in the corner; the HQ's line stands beside it. The loadout cannot change during a battle, so the menu does not either.")
renote(find('J08c '), HALLS + ' Without one: J08ak.'); shown['J08c'] = find('J08c ')

# ---- J05x, J05y: a player from before the fifteen ranks may buy seven units before their stop
EARLY.update(u for u in ('heavy', 'atgm', 'airdefence', 'howitzer', 'uav', 'radar', 'bomber'))
R['J05x'] = road_screen('J05x', 162, 700, at=next(x for x, _, s, _ in plan(162, 3)[0] if s[0] == 350) - 300, note_text="J05x · The road of a player from before the fifteen ranks (#453), who may buy seven units before their stop (#452). The stop keeps its lock, because its camo is still to come; the unit has BUY with its price on yellow, as in the loadout. The bar's next unit skips what is for sale or yours. A tap: J05y.")
f, d = dialog('J05y', 'LIEUTENANT · RANK 8', 'HERON', ('unit', 'howitzer'), 'SEE THE HERON → J04e', rp=162, parts=700)
drop(kid(d, 'Yours'), kid(d, 'Tick')); type_line(d, 'howitzer', 312, 92); text(d, SAYS['howitzer'], 312, 112, 13, BONE, w=250, lineHeight='130%')
text(d, 'To unlock:', 312, 193, 13, BONE); coin(d, UNITS['howitzer'][4], 384, 190, 16, plus=False)
picture(d, 'swatch', 'arctic', 452, 185, 28, 28, cornerRadius=4, cornerStyle='chamfer'); text(d, 'Arctic', 486, 184, 12); text(d, 'at 3 500 RP', 486, 199, 12, GREY)
note(f, 'J05y · J05p for a unit that is for sale before its stop (#453): the price and the button, and with the camo the points at which that comes.'); EARLY.clear()

# ---- the map of the whole journey: the road, and what J10d is now
f = find('Flow ·'); words_of(f, {'New units at Commander': 'A new look for a deed', 'Your rank and the ladder': 'Your profile and the ladder'})
drop(*[k['id'] for k in kids(f) if k['name'] in ('Screen · J05h', 'J05h', 'The rank road')])
i = one('image.place', data=base64.b64encode(jpeg(base64.b64decode(one('file.export', ids=[R['J05h']], format='png', scale=1)['data']), 84)).decode(), parent=f, name='Screen · J05h', x=1080, y=718, width=211, height=98, mode='fill')['id']; goto(i, R['J05h'])
new('text', f, 'J05h', 1080, 820, text='J05h', fontFamily='Chivo', fontWeight=700, fontSize=11, fill=YELLOW); new('text', f, 'The rank road', 1114, 820, text='The rank road', fontFamily='Chivo', fontWeight=400, fontSize=11, fill=BONE)

# ---- the page Ranks: a sheet for each of the fifteen, in the order of the ladder. What a rank gives stands on the road only.
SHEET = {'Rookie': 'A worn field shirt and a padded helmet. Every player starts here.', 'Gunner': 'Bare arms, ear protection and a shell to carry.', 'Corporal': 'Overalls tied at the waist, a red scarf and a heavy wrench.', 'Sergeant': 'Knows the crew by name. The beard is allowed.',
         'Demolisher': 'A padded bomb suit, goggles up, the detonator in hand.', 'Marine': 'Wild card: face paint, a full pack, no uniform rules.', 'Commander': 'Eye patch, field vest, arms crossed.', 'Lieutenant': 'A clean jacket, a scarf and a map. From here on the clothes get neat.',
         'Ace': 'A yellow scarf, goggles up and a quick salute.', 'Captain': 'A long coat, a field phone at the ear.', 'Spy': 'Wild card: nobody knows how this one got here.', 'Major': 'Round glasses and a tube full of maps. Thinks first.',
         'Colonel': 'Dress jacket, polished belt, not a crease.', 'Brigadier': 'A cream dress jacket and pearls, the green coat over one arm.', 'General': 'Full dress uniform. There is nothing above this.'}
sheets = next(p['id'] for p in one('page.list') if p['name'].endswith('· Ranks')); one('page.select', id=sheets)
def b64(im, kind, **how): out = io.BytesIO(); im.save(out, kind, **how); return base64.b64encode(out.getvalue()).decode()
for n, (who, rp) in enumerate(RANKS):
    have = {k['name']: k['id'] for k in kids(sheets)}; name = f'Rank · {who}'
    if name not in have:                                            # a copy of the Corporal's sheet, with this one's pictures
        have[name] = one('edit.duplicate', ids=[have['Rank · Corporal']], dx=0, dy=0, map=True)['map'][str(have['Rank · Corporal'])]; put(have[name], name=name)
        for k in kids(have[name]):
            if k['name'].startswith('Avatar ·'): one('image.replace', ids=[k['id']], data=b64(portrait(who.lower()), 'JPEG', quality=90)); put(k['id'], name=f'Avatar · {who}')
            if k['name'].startswith('Figure ·'):
                im = figure(who.lower()); g = get(k['id']); w = round(g['height'] * im.width / im.height)
                one('image.replace', ids=[k['id']], data=b64(im, 'WEBP', quality=88, alpha_quality=95)); put(k['id'], name=f'Figure · {who}', x=g['x'] + (g['width'] - w) / 2, width=w)
    f = have[name]; put(f, x=n % 5 * 600, y=n // 5 * 660); after = f'Next: {RANKS[n + 1][0]} at {spaced(RANKS[n + 1][1])} RP' if n < 14 else 'The highest rank'
    lines = sorted((k['id'] for k in kids(f) if k['type'] == 'TEXT'), key=lambda i: get(i)['y'])     # rank, name, from, next, sizes, a word about him
    for i, s in zip(lines, (f'RANK {n + 1}', who.upper(), f'From {spaced(rp)} RP', after, None, SHEET[who]), strict=True):
        if s: put(i, characters=s, name=s)
if args.out:                                                        # for a look, not a screen
    open(os.path.join(SHOTS, 'ranks.png'), 'wb').write(base64.b64decode(one('file.export', ids=[k['id'] for k in kids(sheets)], format='png', scale=.6)['data']))
one('page.select', id=page)

shown = {**shown, **R, 'J05d': src05, 'J10c': find('J10c'), 'J10d': find('J10d')}
# ======================================================================================================================

# A screen on top of another one is invisible in `info`: stop before the file is saved.
boxes = {k['id']: (k['name'], get(k['id'])['absoluteBounds']) for k in kids(page)}
for i in shown.values():
    name, a = boxes[i]
    for j, (other, b) in boxes.items():
        if j != i and a['x'] < b['x'] + b['width'] and b['x'] < a['x'] + a['width'] and a['y'] < b['y'] + b['height'] and b['y'] < a['y'] + a['height']:
            sys.exit(f'"{name}" lies on "{other}": move it; nothing was saved')

tool('save_file', path=FILE)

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
