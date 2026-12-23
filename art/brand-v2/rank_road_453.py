#!/usr/bin/env python3
# The rank road (#453) with 15 ranks (#452): J05h to J05n, and J05d, J10c to J10f.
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
import argparse, base64, io, json, os, re, subprocess, sys

from PIL import Image

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tools', 'images'))
from rank_pictures import figure, portrait
from rank_road_data import LOOP_PARTS, LOOP_STEP, RANKS, STOPS, UNITS, looks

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

# ====  the change  ====================================================================================================
OWN = {'J05h': 'J05h · Rank road · on the way, a stop is near', 'J05i': 'J05i · Rank road · a new player', 'J05j': 'J05j · Rank road · a big unlock is near',
       'J05k': 'J05k · Rank road · General, the road without end', 'J05l': 'J05l · Rank road · a tap on a stop', 'J05m': 'J05m · Rank road · on 667 x 375',
       'J05n': 'J05n · Rank road · all of it', 'J10e': 'J10e · Rewards · stops passed', 'J10f': 'J10f · Rewards · the road opens for a player who was here before'}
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

ready = {}
def bytes_of(what, i):
    """(base64, width / height) of a picture, small enough for its place at 3 x."""
    if (what, i) not in ready:
        out = io.BytesIO()
        if what == 'figure':
            im = figure(i); im = im.crop((0, 0, im.width, round(im.width * 1.28))); im.thumbnail((400, 520), Image.LANCZOS); im.save(out, 'WEBP', quality=86, method=6)
        elif what == 'portrait':
            im = portrait(i).resize((168, 168), Image.LANCZOS); im.save(out, 'JPEG', quality=88)
        else:
            path = {'unit': f'{IMG}/road/unit-{i}.webp', 'camo': f'{IMG}/road/camo-{i}.webp', 'coin': f'{ASSETS}/part-coin.webp'}.get(what) or f"{ASSETS}/{NAMES[what if what == 'insignia' else 'camo'][i]['file']}"
            im = Image.open(path); im.load()
            if what == 'insignia': im = im.crop(im.getbbox()); im.thumbnail((190, 190), Image.LANCZOS)
            im.save(out, 'WEBP', quality=88, method=6)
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
def price_tag(parent, u, right, y):
    """What it costs to unlock, set to the right: the coin and the parts, or FREE."""
    if UNITS[u][4]: coin(parent, UNITS[u][4], right - 47, y - 1, 14, plus=False)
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
    what, i = gives[0]; w = 112 if what == 'camo' else 80; h = 84 if what == 'camo' else 76; y = RAIL - 26 - h
    new('rectangle', parent, 'Post', x + w / 2 - 3, RAIL - 28, 6, 30, fill=YELLOW if state == 'done' else '#59636C')
    p = box(parent, f'Stop {spaced(rp)} · {i}', x, y, w, h, down('#3F4A54', '#22282E'), 10, look_of(state) if state == 'next' else '#8B949C' if state == 'done' else LINE, 3 if state == 'next' else 1.6, clip=True, **({'effects': GLOW} if state == 'next' else {}))
    if what == 'parts': picture(p, 'coin', '', w / 2 - 19, 9, 38, 38, 'Icon/Coin'); text(p, f'+{i}', 0, 50, 15, BONE, 700, w=w, align='center')
    elif what == 'insignia': picture(p, 'insignia', i, 10, 8, w - 20, h - 16)
    else: picture(p, 'camo', i, 6, 8, w - 12, h - 18, foot=True)
    badge(p, w - 24, 4, state)
    return w

def label(parent, x, w, rp, gives, state, loop=False):
    """Under the rail: the points and what the stop is."""
    what, i = gives[0]; big = rp in RANK_AT and not loop
    s = '' if big else 'Parts' if what == 'parts' else NAMES[what][i]['name']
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
        w = (512 if s[0] == 0 else 292) if s[0] in RANK_AT and not s[2] else 112 if s[1][0][0] == 'camo' else 80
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
    unit = next(((s[0], g[1]) for s in STOPS if s[0] > rp for g in s[1:] if g[0] == 'unit'), None)
    if unit and unit[0] == nxt[0]: unit = next(((s[0], g[1]) for s in STOPS if s[0] > unit[0] for g in s[1:] if g[0] == 'unit'), None)
    if unit:
        last = max(s[0] for s in STOPS if s[0] <= rp and any(g[0] == 'unit' for g in s[1:]))
        cell(half, 'NEXT UNIT' if what != 'unit' else 'THE UNIT AFTER IT', art('unit', unit[1]), UNITS[unit[1]][0].upper(), unit[0] - rp, (rp - last) / (unit[0] - last), unit[1])
    else:
        art('parts', 0)(half + 14)
        text(bar, 'THE ROAD GOES ON WITHOUT END', half + 74, 6, 12, GREY, 700, letterSpacing='4%'); title(bar, f'+{LOOP_PARTS} PARTS EVERY {LOOP_STEP} RP', half + 74, 21, 18)

src05, src10 = find('J05d'), find('J10a')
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
    keep = ('Hangar (the live hall)', 'Shade', 'Button/Back')
    drop(*[k['id'] for k in kids(f) if not k['name'].startswith(keep)])
    put(f, width=W, height=H)
    put(next(k['id'] for k in kids(f) if k['name'].startswith('Hangar')), x=(W - 844) / 2)
    put(kid(f, 'Shade'), fills=down('#0A0B0CC8', '#0A0B0C8C', '#0A0B0CD8'), opacity=1, width=W, height=H)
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
R['J05h'] = road_screen('J05h', 2215, 1240, note_text="J05h · The rank road (#453): one line from Rookie to General, moved with a finger. Opens from the name plate in the hangar and stands at the player's own place: left what is earned (tick), then YOU on the rail, then the next stop (yellow rim, lit), then what is still locked, in full colour with only a lock, because that is what the player plays for. The rail is filled up to the player. A rank's stop is large: the figure, the unit as the prize with its name, its type in the words and bars of the loadout (MEDIUM · HOWITZER) and the parts to unlock it or FREE, and the camo. The price in a battle is not on the road, so the two are never mixed up; it is on the unit page (J04e). Between the ranks one small thing at a time: parts, an insignia or a camo. The bar below stays and says the two goals: the next stop and the next unit, with the rank points to go. A tap on a stop: J05l. A tap on YOU or on the bar brings the player back to the own place. PROFILE: J05d. Back: the hangar.")
R['J05i'] = road_screen('J05i', 0, 0, at=0, note_text='J05i · The road of a new player (#453). The start is Rookie with the Hare, the Jackal and the Beetle (owner, 23 December 2026): one scouts, one goes for tanks, one fires over hills. All three have wheels; the Lynx at Gunner is the first on tracks. The first small stop is at 20 points, so also a lost first battle gives something; the Lynx comes after one or two battles.')
R['J05j'] = road_screen('J05j', 4430, 1980, note_text='J05j · A big unlock is near (#453): the Ace with the Kestrel, one win away. The whole panel is lit. When a unit is the next stop, the right half of the bar shows the unit after it.')
R['J05k'] = road_screen('J05k', 17420, 5310, loops=5, note_text=f'J05k · At General (#453) everything on the road is earned. The rail goes on: every {LOOP_STEP} rank points another {LOOP_PARTS} parts, without end. Passed loop stops are not kept on the screen: only the last one, and four to come. Parts buy the looks that are still locked (J05c, J05e).')
R['J05m'] = road_screen('J05m', 2215, 1240, at=plan(2215, 3)[1] - 285, W=667, H=375, note_text='J05m · The rank road on the smallest screen, 667 x 375 (#453): the same sizes, less of the road in sight.')

# ---- J05l: a tap on a stop
f = R['J05l'] = screen('J05l', 2215, 1240)
spots, me, end = plan(2215, 3); road(f, 2215, me - 844 * .36, 844, 3); goals(f, 2215, 844, 390)
new('rectangle', f, 'Scrim · over the road', 0, 0, 844, 390, fill='#0A0B0C', opacity=.72)
d = box(f, 'The stop', 132, 58, 580, 274, down('#4A5661', '#23292F'), 12, '#8B949C', 2, clip=True)
new('rectangle', d, 'Window', 2, 2, 292, 270, fills=down('#D2D0C9', '#A5A49E')); picture(d, 'unit', 'howitzer', 14, 40, 268, 190, 'Unit · Heron')
title(d, 'LIEUTENANT · RANK 8', 312, 18, 17, YELLOW); title(d, 'HERON', 312, 38, 44)
type_line(d, 'howitzer', 312, 92)
text(d, 'Fires over hills at what your units see, up to 95 m away. Breaks turrets and tanks that hold a line.', 312, 114, 13, BONE, w=250, lineHeight='140%')
new('rectangle', d, 'Way · track', 312, 186, 248, 8, fill='#0E1012', stroke='#75808A', strokeWeight=1, strokeAlign='outside')
new('rectangle', d, 'Way · done', 312, 186, 248 * 215 / 1500, 8, fill=YELLOW)
text(d, '1 285 RP to go', 312, 200, 15, YELLOW, 700); text(d, 'opens at 3 500', 430, 202, 12, GREY, w=130, align='right')
text(d, 'To unlock:', 312, 234, 13, BONE); coin(d, UNITS['howitzer'][4], 384, 231, 16, plus=False)
picture(d, 'swatch', 'arctic', 476, 226, 28, 28, cornerRadius=4, cornerStyle='chamfer'); text(d, 'Arctic', 510, 234, 12)
x = box(f, 'Button/Close', 662, 50, 52, 52, down('#4A5661', '#2A3138'), 9, '#C9D0D6', 2); new('vector', x, 'Icon', 18, 18, path='M0 0L16 16M16 0L0 16', strokes=[BONE], fills=[], strokeWeight=4)
note(f, "J05l · A tap on a stop (#453): what it is, large, in the player's own camo and insignia; what it does, in one or two sentences; the rank points to go; its type, and the parts to unlock it. An earned unit has the button TO THE LOADOUT here, one for sale SEE THE UNIT (J04e), an earned camo or insignia SHOW MY LOOK (J05a, J05b). An insignia shows as the patch and on the side of a unit, a camo on the unit of the lift. A swipe left or right goes to the next stop. The cross, Back or a tap beside it closes it.")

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
    out = io.BytesIO(); figure(who).save(out, 'WEBP', quality=88, alpha_quality=95, method=6); return base64.b64encode(out.getvalue()).decode()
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
note(f, 'J10c · A new rank (#453): the rank, its unit and its camo on ONE screen, after the count of J10a; J10d no longer comes for a rank. Here a player goes from Demolisher to Marine, rank 6 of 15. The old figure steps back, the new one steps into the light, with one heavy drum hit. The yellow button is about the unit: SEE THE VIPER (J04e) when it is for sale, TO THE LOADOUT when it is free, SHOW MY LOOK when the rank has no unit. Two ranks in one battle: the highest on this screen, the units and camos of both. The words and buttons stand in one centred column (#308; owner, 22 December 2026); the figures give way.')

# ---- J10d: what a deed opens
f = find('J10d'); put(f, name='J10d · Rewards · a new look for a deed')
put(own(f, 'RANK 5 · COMMANDER', 'DEED DONE'), name='DEED DONE', characters='DEED DONE'); put(own(f, 'TWO NEW UNITS', 'NEW CAMO'), name='NEW CAMO', characters='NEW CAMO')
i = next(k['id'] for k in kids(f) if k['name'].startswith(('They are yours', 'You destroyed'))); put(i, name='You destroyed 1 200 units. The Urban camo is yours.', characters='You destroyed 1 200 units.\nThe Urban camo is yours.')
drop(*[k['id'] for k in kids(f) if k['name'] in ('New units', 'New camo · Urban')])
u = box(f, 'New camo · Urban', 329, 176, 186, 124, '#23272B', 8, '#8B949C', 2, clip=True); i = picture(u, 'swatch', 'urban', 0, -48, 186, 186); title(u, 'URBAN', 12, 97, 18, name='URBAN')
new('rectangle', u, 'Name plate', 0, 92, 186, 32, fill='#23272B'); drop(kid(u, 'URBAN')); title(u, 'URBAN', 12, 97, 18); text(u, 'Camo', 120, 101, 12, '#C9C6BF', w=54, align='right')
b = next(k['id'] for k in kids(f) if k['name'].startswith(('Button · TO THE LOADOUT', 'Button · SHOW MY LOOK'))); put(b, name='Button · SHOW MY LOOK → J05b'); put(next(k['id'] for k in kids(b) if get(k['id'])['type'] == 'TEXT'), characters='SHOW MY LOOK', name='SHOW MY LOOK')
note(f, 'J10d · A camo or an insignia for a deed (battles played, won, units destroyed), after the count of J10a. Since #453 the units come with their rank on J10c. Several deeds in one battle stand side by side on this one screen. The words and buttons stand centred as on J10c (#308; owner, 22 December 2026).')

# ---- J10e: stops passed, in the count itself
f = R['J10e'] = beside(src10)
right += 964; put(f, name=OWN['J10e'], interactions=[]); drop(kid(f, 'Rewards'))
put(next(j['id'] for k in kids(f) if k['name'].startswith('Plate/Parts · counting') for j in kids(k['id']) if get(j['id'])['type'] == 'TEXT'), characters='1 598')
def words_in(i): return [k for k in kids(i) for k in ([k['id']] if get(k['id'])['type'] == 'TEXT' else words_in(k['id']))]
for i in words_in(f):                          # the hangar's own profile plate, dimmed behind, says the same as the panel
    new_words = {'COMMANDER · 2 240 RP': 'COMMANDER · 2 297 RP', '1 260 RP to Lieutenant': '1 203 RP to Lieutenant'}.get(get(i)['characters'])
    if new_words: put(i, characters=new_words)
p = box(f, 'Rewards', 179, 84, 486, 296, down('#3A444DF2', '#1D2227F7'), 10, '#75808A', 2)
title(p, 'YOU EARNED', 20, 10, 26)
for k, (a, b, c) in enumerate([('Victory', '', '+50 RP'), ('Score', '3 240 damage', '+32 RP'), ('Parts', '3 240 damage', '+108')]):
    y = 53 + k * 22; text(p, a, 20, y, 13.5); text(p, b, 170, y, 13.5, GREY, w=140, align='right') if b else None; text(p, c, 330, y - 2, 16, YELLOW, 700, w=136, align='right')
new('rectangle', p, 'Line', 20, 119, 446, 1, fill='#75808A')
text(p, 'COMMANDER · 2 297 RP', 20, 127, 13, BONE, 700); text(p, '1 203 RP to Lieutenant', 266, 128, 12, GREY, w=200, align='right')
title(p, 'ON YOUR ROAD', 20, 150, 18, YELLOW)
new('rectangle', p, 'Rail', 20, 262, 446, 10, fill='#0E1012', stroke='#75808A', strokeWeight=1, strokeAlign='outside'); new('rectangle', p, 'Rail · before', 20, 262, 92, 10, fill=YELLOW); new('rectangle', p, 'Rail · this battle', 112, 262, 75, 10, fill=BONE)
def spot(x, what, i, state, a, b):
    w, h = 80, 74; new('rectangle', p, 'Post', x + 37, 250, 6, 14, fill=YELLOW if state == 'done' else '#59636C')
    t = box(p, f'Stop · {a}', x, 178, w, h, down('#3F4A54', '#22282E'), 10, GREEN if state == 'done' else LINE, 2.5 if state == 'done' else 1.6, clip=True)
    picture(t, what, i, 14, 8, 52, 40 if what == 'coin' else 58)
    if what == 'coin': text(t, a, 0, 50, 15, BONE, 700, w=80, align='center')
    badge(t, 57, 4, state); text(p, a if what != 'coin' else 'New', x + 88, 196, 15, BONE if state == 'far' else GREEN, 700); text(p, b, x + 88, 216, 12, GREY)
spot(112, 'coin', '', 'done', '+250', '250 parts'); spot(290, 'insignia', 'tank', 'far', 'Tank', '253 RP to go')
c = box(p, 'Button/Close', 434, 4, 46, 46, down('#4A5661', '#2A3138'), 9, '#C9D0D6', 2); new('vector', c, 'Icon', 16, 16, path='M0 0L14 14M14 0L0 14', strokes=[BONE], fills=[], strokeWeight=3.5)
note(f, 'J10e · The count of J10a or J10b when the battle passed one or more small stops (#453): no screen of its own. Under the lines the piece of the road of this battle: the yellow rail grows by the white part, a stop that is passed gets its tick with one click of steel, and the next one stands beside it with the points to go. The parts of the stops are in the parts plate. Up to three passed stops stand side by side; more: "+4 more". A new rank follows on J10c. No stop passed: only the next one stands here, so a defeat also shows what comes nearer. A tap on it opens the road (J05h).')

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
note(f, 'J10f · Once, at the first visit after the road came (#453), for a player who had rank points already: one screen with everything of the stops that were passed and was not owned yet, however many. Here a Commander with 2 215 points: 1 000 parts, two insignia and three camos; the others of the road were his already by a rank or a deed. More than fits: the last place says "+12 more". SEE THE ROAD opens J05h; Later: the hangar, with NEW on Change look. Never again after that.')

shown = {**R, 'J05d': src05, 'J10c': find('J10c'), 'J10d': find('J10d')}   # code -> frame: the pictures to write, also of changed screens of others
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
