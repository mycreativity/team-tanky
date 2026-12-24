#!/usr/bin/env python3
# Tour of Duty, the second round of the rank road (#487): the name, the player on the line with the distance to the next rank (J05h to J05n, J05z), a camo
# as its pattern everywhere (J05q, J10c, J10f), units that are locked or yours and never bought (J04, J05p, J05aa, J04s; J04k, J04l, J05x and J05y
# are gone), the parts that come back (J10i), new prices of the camos (J05b to J05v) and four looks with two ways (J05ab, J05ac, J05ad).
#
#   python3 art/brand-v2/tour_of_duty_487.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again;
# always after rank_road_453.py and more_rewards_472.py, whose screens it changes.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# The stops and the prices come from rank_road_data.py. Pictures: those of #453 and #472; img/hall/look-toxic-wolf.jpg and img/units/*-toxic-wolf.webp are
# the live stage and the game's own unit cards (?journey=1&screen=J05a-stage, src/journey/stage/cards.js) in that look.
import argparse, base64, io, json, os, re, subprocess, sys

from PIL import Image

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tools', 'images'))
from rank_pictures import figure, portrait
from rank_road_data import BOTH, LOOP_PARTS, LOOP_STEP, RANKS, STOPS, UNITS, deed_battles, looks, node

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
OWN = {'J05ae': 'J05ae · Tour of Duty · scrolled away, on 667 x 375', 'J05z': 'J05z · Tour of Duty · scrolled away, the way back to you', 'J05aa': 'J05aa · Tour of Duty · the unit just put in the loadout',
       'J05ab': 'J05ab · Tour of Duty · a stop ahead that is yours already', 'J05ac': 'J05ac · Tour of Duty · a tap on a look that is yours by its deed', 'J05ad': 'J05ad · Look · a camo with two ways to get it',
       'J04s': 'J04s · Loadout · full, after PUT IN LOADOUT', 'J10i': 'J10i · Rewards · your parts are back'}
RENAMED = {'J05h': 'on the way', 'J05i': 'a new player', 'J05j': 'a new rank is near', 'J05k': 'General, the road without end', 'J05l': 'a tap on a unit to come', 'J05m': 'on 667 x 375',
           'J05n': 'all of it', 'J05p': 'a tap on a unit that is yours', 'J05q': 'a tap on a look that is yours'}
GONE = ('J04k ', 'J04l ', 'J05x ', 'J05y ')     # buying a unit, too few parts for a unit, units for sale before their stop
BONE, GREY, YELLOW, GREEN, INK = '#F1ECE2', '#A8A296', '#F5C400', '#7BD88F', '#101112'
LINE = '#6B747C'                               # the rim of what is still locked
LOCK = 'M2 5V3.5A3 3 0 0 1 8 3.5V5H9.2V12H0.8V5ZM3.4 5H6.6V3.5A1.6 1.6 0 0 0 3.4 3.5Z'
TICK = 'M1 5L4.2 8.2L10 1.6'
ALL = looks(); NAMES = {w: {x['id']: x for x in l} for w, l in ALL.items()}
AT = {(g[0], g[1]): s[0] for s in STOPS for g in s[1:] if g[0] in ('camo', 'insignia')}
RANK_AT = {p: n for n, p in RANKS}
spaced = lambda n: f'{n:,}'.replace(',', ' ')
rank_of = lambda rp: [n for n, p in RANKS if p <= rp][-1]
rank_no = lambda rp: sum(p <= rp for _, p in RANKS)
drop(*[k['id'] for k in kids(page) if k['name'].startswith(GONE)])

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

RAIL, TOP = 262, 60                            # the rail's upper edge, the panels' upper edge
def look_of(state): return {'done': GREEN, 'next': YELLOW, 'far': LINE}[state]
GLOW = [{'type': 'dropShadow', 'color': '#F5C40099', 'offset': [0, 0], 'radius': 16, 'spread': 1}]
def walk(i):
    for k in kids(i):
        yield k
        yield from walk(k['id'])
def goto(i, dest): put(i, interactions=[{'trigger': {'type': 'onClick'}, 'actions': [{'type': 'navigate', 'dest': dest}], 'transition': {'type': 'dissolve'}, 'duration_ms': 150, 'easing': 'easeOut'}])
def like(f, start): return next(k['id'] for k in kids(f) if k['name'].startswith(start))
def say(i, old, fresh):
    """The one text that says `old`, or `fresh` already."""
    k = next((k['id'] for k in walk(i) if k['type'] == 'TEXT' and get(k['id'])['characters'] in (old, fresh)), None)
    assert k, (get(i)['name'], old); put(k, characters=fresh, name=fresh); return k
def pattern(parent, i, x, y, w, h):
    """A camo is its pattern, edge to edge; never a painted unit (#487)."""
    return one('image.place', data=bytes_of('swatch', i)[0], parent=parent, name=f'Pattern · {i}', x=x, y=y, width=w, height=h, mode='fill')['id']
def looks_name(what, i): return f'+{spaced(i)} parts' if what == 'parts' else UNITS[i][0] if what == 'unit' else f'{NAMES[what][i]["name"]} {what}'

# ---- the stops
def big_w(gives): n = sum(w == 'unit' for w, _ in gives); return 512 if n > 1 else 292
def rank_card(parent, x, rp, gives, state):
    """A rank's stop: the unit on steel, the camo as a field of its pattern. No figure on it: the only person on the line is the player. Returns its width."""
    who = RANK_AT[rp]; units = [i for w, i in gives if w == 'unit']; camo = next(i for w, i in gives if w == 'camo')
    parts, pin = next((i for w, i in gives if w == 'parts'), 0), next((i for w, i in gives if w == 'insignia'), None)
    w, h, cw = big_w(gives), 190, 104
    p = box(parent, f'Stop {spaced(rp)} · {who}', x, TOP, w, h, down('#47525C', '#23292F'), 12, look_of(state) if state == 'next' else '#8B949C' if state == 'done' else LINE, 3 if state == 'next' else 1.6, clip=True, **({'effects': GLOW} if state == 'next' else {}))
    picture(p, 'portrait', who.lower(), 9, 8, 32, 32, f'Portrait · {who}', cornerRadius=5, cornerStyle='chamfer'); title(p, who.upper(), 49, 9, 23, YELLOW if state == 'next' else BONE)
    pattern(p, camo, w - cw - 2, 46, cw, h - 48)
    new('rectangle', p, 'Name plate', w - cw - 2, h - 44, cw, 42, fill='#14171AE6'); title(p, NAMES['camo'][camo]['name'].upper(), w - cw + 7, h - 42, 17); text(p, 'camo and 6 insignia' if rp == 0 else 'camo', w - cw + 7, h - 21, 12 if rp else 12, '#C9C6BF', name='Kind') if rp else text(p, '+ 6 insignia', w - cw + 7, h - 21, 12, '#C9C6BF', name='Kind')
    uw = 132 if len(units) > 1 else w - cw - 12
    for k, u in enumerate(units):
        ux = 8 + k * uw
        picture(p, 'unit', u, ux, 46, uw - 6, 84, f'Unit · {UNITS[u][0]}', foot=True); title(p, UNITS[u][0].upper(), ux + 4, 132, 21); type_line(p, u, ux + 4, 160)
    if not units:
        if pin: picture(p, 'insignia', pin, 18, 52, 62, 62); text(p, NAMES['insignia'][pin]['name'], 12, 118, 13, BONE, 700, name='Insignia'); text(p, 'insignia', 12, 135, 12, '#C9C6BF'); coin(p, parts, 100, 74, 17, YELLOW); text(p, 'parts', 122, 97, 12, '#C9C6BF')
        else: picture(p, 'coin', '', 60, 56, 58, 58, 'Icon/Coin'); text(p, f'+{spaced(parts)}', 8, 120, 26, YELLOW, 900, w=164, align='center'); text(p, 'parts', 8, 154, 12, '#C9C6BF', w=164, align='center')
    badge(p, w - 28, 12, state)
    return w
SMALL = {'camo': 100, 'unit': 116, 'parts': 80, 'insignia': 80}
def small_stop(parent, x, rp, gives, state):
    """A small stop: one thing. A camo fills its tile, a unit stands on steel, an insignia and a coin lie on it."""
    what, i = gives[0]; w = SMALL[what]; h = 84 if what in ('camo', 'unit') else 76; y = RAIL - 26 - h
    new('rectangle', parent, 'Post', x + w / 2 - 3, RAIL - 28, 6, 30, fill=YELLOW if state == 'done' else '#59636C')
    p = box(parent, f'Stop {spaced(rp)} · {i}', x, y, w, h, down('#3F4A54', '#22282E'), 10, look_of(state) if state == 'next' else '#8B949C' if state == 'done' else LINE, 3 if state == 'next' else 1.6, clip=True, **({'effects': GLOW} if state == 'next' else {}))
    if what == 'parts': picture(p, 'coin', '', w / 2 - 19, 9, 38, 38, 'Icon/Coin'); text(p, f'+{i}', 0, 50, 15, BONE, 700, w=w, align='center')
    elif what == 'insignia': picture(p, 'insignia', i, 10, 8, w - 20, h - 16)
    elif what == 'unit': picture(p, 'unit', i, 7, 12, w - 14, h - 20, foot=True)
    else: pattern(p, i, 0, 0, w, h)
    badge(p, w - 24, 4, state)
    return w

LOOP_FROM = 17000
def road_stops(rp, loops=0):
    first = LOOP_FROM + LOOP_STEP * max(1, (rp - LOOP_FROM) // LOOP_STEP)
    return [(s[0], s[1:], False) for s in STOPS] + [(first + k * LOOP_STEP, (('parts', LOOP_PARTS),), True) for k in range(loops)]
def is_big(s): return s[0] in RANK_AT and not s[2]
ME, ROOM = 160, 172                            # the player's own place on the line; the room the distance needs before a rank's card
def plan(rp, loops, mine=()):
    """Where everything stands: [(x, width, stop, state)], the middle of the player's place, the length. `mine`: looks he has by their deed already."""
    x, out, me, nxt = 24, [], None, None
    every = road_stops(rp, loops); wide = lambda s: big_w(s[1]) if is_big(s) else SMALL[s[1][0][0]]
    for n, s in enumerate(every):
        if s[0] > rp and me is None:
            me = x + ME / 2; x += ME; free = 0
            for t in every[n:]:
                if is_big(t) or free >= ROOM: break
                free += wide(t) + 22
            x += max(0, ROOM - free)
        have = s[0] <= rp or s[1][0] in mine
        if not have and nxt is None: nxt = s
        out.append((x, wide(s), s, 'done' if have else 'next' if s is nxt else 'far')); x += wide(s) + 22
    return out, me, x

def goal_of(rp):
    """What the large number beside the player counts to: the next rank, or at General the next stop of the road without end."""
    n = next(((p, q) for q, p in RANKS if p > rp), None)
    if n: return n[0] - rp, f'to {n[1]}'
    return LOOP_STEP - (rp - LOOP_FROM) % LOOP_STEP, f'to +{LOOP_PARTS} parts'
def you(g, x, rp):
    """The player on the line: the figure of the rank, larger than any stop, on a lit stand, and beside it how far the next rank is."""
    new('ellipse', g, 'You · light', x - 110, TOP + 2, 220, 220, fills=[{'type': 'radialGradient', 'stops': ['#F5C40080', '#F5C40033', '#F5C40000'], 'from': [.5, .5], 'to': [1, .5]}])
    picture(g, 'figure', rank_of(rp).lower(), x - 84, TOP - 6, 168, RAIL - TOP + 10, f'You · {rank_of(rp)}', foot=True)
    new('vector', g, 'You · stand', x - 46, RAIL - 1, path='M8 0H84L92 24H0Z', fill=YELLOW)
    b = box(g, 'You · points', x - 60, RAIL + 22, 120, 25, down('#FFD93B', '#E0B000'), 6); text(b, f'YOU · {spaced(rp)} RP', 0, 4, 14, INK, 900, w=120, align='center')
    n, to = goal_of(rp); t = new('frame', g, 'Distance', x + 74, TOP + 2, 190, 74, fills=[], clip=False)
    title(t, f'{spaced(n)} RP', 0, 0, 40, YELLOW); text(t, to, 1, 46, 16, BONE, 700)
def road(parent, rp, off, W, loops=0, last=None, mine=()):
    """The line as it stands at `off`, W wide: only what is in sight is made, as in the game."""
    spots, me, end = plan(rp, loops, mine); g = new('frame', parent, 'Road (scrolls)', 0, 0, W, 330, fills=[], clip=False); edge = min(W, last - off) if last else W
    here = me - off
    if here > 0: new('rectangle', g, 'Behind you · lit', 0, TOP - 4, min(edge, here), RAIL - TOP + 4, fills=down('#F5C40008', '#F5C4002E'))
    if here < edge: new('rectangle', g, 'Ahead · dark', max(0, here), TOP - 4, edge - max(0, here), RAIL - TOP + 4, fill='#07080A66')
    new('rectangle', g, 'Rail · steel', 0, RAIL - 3, edge, 20, fills=down('#7A858F', '#2B3238'), stroke='#0E1012', strokeWeight=1, strokeAlign='inside'); new('rectangle', g, 'Rail · track', 0, RAIL + 2, edge, 10, fill='#0E1012')
    if here > 0: new('rectangle', g, 'Rail · your way so far', 0, RAIL - 1, min(edge, here), 16, fills=down('#FFD93B', '#D9A900'))
    for x, w, s, state in spots:
        if (x + w < off - 30 or x > off + edge + 20) if last is None else (x < off or x >= last): continue
        (rank_card if is_big(s) else small_stop)(g, x - off, s[0], s[1], state); c = x + w / 2 - off
        new('ellipse', g, 'Bolt', c - 9, RAIL - 2, 18, 18, fill=GREEN if state == 'done' else '#14171A', stroke='#0E1012' if state == 'done' else look_of(state), strokeWeight=2, strokeAlign='inside')
        if state == 'done': new('vector', g, 'Tick', c - 5.5, RAIL + 2, path=TICK, strokes=[INK], fills=[], strokeWeight=2.4)
        what, i = s[1][0]; under = f'Rank {rank_no(s[0])}' if is_big(s) else 'Parts' if what == 'parts' else UNITS[i][0] + ' · unit' if what == 'unit' else NAMES[what][i]['name'] + (' camo' if what == 'camo' else '')
        if s[0] > rp and state == 'done': under = NAMES[what][i]['name'] + ' · yours'
        text(g, spaced(s[0]), c - w / 2 - 20, RAIL + 21, 13, YELLOW if state == 'next' else BONE if state == 'done' else '#C9C6BF', 700, w=w + 40, align='center'); text(g, under, c - w / 2 - 20, RAIL + 37, 12, GREEN if under.endswith('yours') else GREY, w=w + 40, align='center')
    if -90 < here < edge + 90 and (last is None or off <= me < last): you(g, here, rp)
    return g
def goals(f, rp, W, H, mine=()):
    """The bar that stays: the next stop and the next unit. No price: a unit is given at its stop."""
    y, h = H - 54, 54; half = W / 2
    bar = box(f, 'Your goals (stays)', 0, y, W, h, down('#2B3238', '#14171A'), stroke='#75808A', sw=1.2)
    spots, _, _ = plan(rp, 3, mine); nxt = next(s for _, _, s, st in spots if st == 'next'); before = max(s[0] for _, _, s, _ in spots if s[0] <= rp)
    if nxt[2]: before = rp - (rp - LOOP_FROM) % LOOP_STEP
    def cell(x, head, what, i, need, share):
        picture(bar, 'coin' if what == 'parts' else what, '' if what == 'parts' else i, x + 14, 6, 52, 42) if what != 'camo' else put(pattern(bar, i, x + 20, 7, 40, 40), cornerRadius=5, cornerStyle='chamfer')
        text(bar, head, x + 74, 6, 12, GREY, 700, letterSpacing='4%'); t = title(bar, looks_name(what, i).upper(), x + 74, 21, 18)
        if what == 'unit': text(bar, UNITS[i][1].upper(), x + 82 + get(t)['width'], 25, 12, BONE, 700)
        text(bar, f'{spaced(need)} RP', x + half - 132, 7, 19, YELLOW, 900, w=112, align='right'); text(bar, 'to go', x + half - 132, 31, 12, GREY, w=112, align='right')
        new('rectangle', bar, 'Way · track', x + 74, 45, half - 94, 4, fill='#0E1012'); new('rectangle', bar, 'Way · done', x + 74, 45, max(2, (half - 94) * share), 4, fill=YELLOW)
    what, i = next((g for g in nxt[1] if g[0] == 'unit'), nxt[1][0]); cell(0, 'NEXT STOP', what, i, nxt[0] - rp, (rp - before) / (nxt[0] - before)); new('rectangle', bar, 'Seam', half - 1, 8, 2, 38, fill='#4A535B')
    coming = [(s[0], g[1]) for s in STOPS if s[0] > rp for g in s[1:] if g[0] == 'unit' and s[0] != nxt[0]]
    if coming:
        p, u = coming[0]; last = max(s[0] for s in STOPS if s[0] <= rp and any(g[0] == 'unit' for g in s[1:])); cell(half, 'NEXT UNIT' if what != 'unit' else 'THE UNIT AFTER IT', 'unit', u, p - rp, (rp - last) / (p - last))
    else:
        picture(bar, 'coin', '', half + 14, 6, 52, 42); text(bar, 'THE TOUR GOES ON WITHOUT END', half + 74, 6, 12, GREY, 700, letterSpacing='4%'); title(bar, f'+{LOOP_PARTS} PARTS EVERY {LOOP_STEP} RP', half + 74, 21, 18)

# ---- the screens of the road, each in the frame it had; a new one on the next free place
def frame_of(code, like_code='J05h '):
    name = OWN.get(code) or f'{code} · Tour of Duty · {RENAMED[code]}'
    f = next((k['id'] for k in kids(page) if k['name'].startswith(code + ' ')), None) or copy(like_code, name)
    put(f, name=name); return f
R = {}
def screen(code, rp, parts, W=844, H=390, back=None):
    """An empty road screen: the ground, the way back, the name, the parts and the profile; `back`: the player is out of sight, on that side."""
    f = R[code] = frame_of(code); put(f, width=W, height=H)
    drop(*[k['id'] for k in kids(f) if not k['name'].startswith(('Ground ·', 'Button/Back'))])
    title(f, 'TOUR OF DUTY', 68, 6, 26); text(f, f'{rank_of(rp).upper()} · {spaced(rp)} RP', 68, 38, 13, YELLOW, 700)
    b = box(f, 'Button · PROFILE → J05d', W - 118, 7, 108, 46, down('#4A5661', '#2A3138'), 9, '#8B949C', 1.6)
    picture(b, 'portrait', rank_of(rp).lower(), 7, 7, 32, 32, cornerRadius=5, cornerStyle='chamfer'); title(b, 'PROFILE', 46, 13, 16)
    c = box(f, 'Parts', W - 236, 7, 108, 46, '#14171ACC', 9, '#59636C', 1.2); coin(c, parts, 0, 13, 17, plus=False, w=108)
    if back:
        b = box(f, 'Button · BACK TO YOU → J05h', W - 412, 7, 166, 46, down('#FFD93B', '#E0B000'), 9)
        new('vector', b, 'Arrow', 12 if back == 'left' else 144, 15, path='M9 0L0 8L9 16' if back == 'left' else 'M0 0L9 8L0 16', strokes=[INK], fills=[], strokeWeight=3.5)
        picture(b, 'portrait', rank_of(rp).lower(), 30 if back == 'left' else 104, 7, 32, 32, cornerRadius=5, cornerStyle='chamfer'); title(b, 'BACK TO YOU', 72 if back == 'left' else 12, 13, 17, INK)
    return f
def road_screen(code, rp, parts, words_, W=844, H=390, loops=3, at=None, back=None, mine=()):
    f = screen(code, rp, parts, W, H, back); spots, me, end = plan(rp, loops, mine)
    road(f, rp, max(0, min(end - W, me - W * .3)) if at is None else at, W, loops, mine=mine); goals(f, rp, W, H, mine); note(f, words_ + ' Not in the game yet (#487).'); return f
MADE = 'The figure, its light and the two grounds (lit behind, dark ahead) are still pictures that move along with the line; nothing on it moves by itself, so scrolling costs no more than before.'
road_screen('J05h', 2215, 1240, "J05h · Tour of Duty (#453, #487): one line from Rookie to General, moved with a finger. Opens from the name plate in the hangar, at the player's own place. The player stands ON the line as the figure of the rank, larger than any stop, on a lit stand with YOU and the points; beside it, large, how far the next rank is. What lies behind is lit, the rail yellow and every stop ticked; what lies ahead is dark, with a lock on each stop and its picture in full colour, because that is what the player plays for. The next stop has a yellow rim. A camo is its own pattern, edge to edge; a unit always means a unit; an insignia is a patch; parts are the coin. A rank's card has the unit on the left and the camo on the right, no figure: the only person on the line is you. A unit is given at its stop, so there is no price. A tap on a stop: J05l, J05p, J05q. Scrolled away: J05z. " + MADE)
road_screen('J05i', 0, 0, "J05i · Tour of Duty for a new player (#453, #487). The start is Rookie with the Hare, the Jackal and the Beetle; the Lynx at Gunner is the first on tracks. When a rank's card comes close behind the player, the line leaves room for the distance.", at=plan(0, 3)[1] - 560)
road_screen('J05j', 4430, 1980, "J05j · A new rank is near (#453, #487): the Ace with the Kestrel, one win away. The distance stands between the player and the lit card. When a unit is the next stop, the right half of the bar shows the unit after it.")
road_screen('J05k', 17420, 5310, f"J05k · At General (#453, #487) there is no next rank: the large number counts to the next stop of the road without end, {LOOP_PARTS} parts every {LOOP_STEP} rank points (it was 200). Of the passed ones only the last stays on the line, and four to come.", loops=5)
road_screen('J05m', 2215, 1240, 'J05m · Tour of Duty on the smallest screen, 667 x 375 (#453, #487): the same sizes, less of the line in sight.', W=667, H=375, at=plan(2215, 3)[1] - 170)
road_screen('J05z', 2215, 1240, 'J05z · Scrolled away (#487): as soon as the figure is out of sight, BACK TO YOU stands in the head, with your face and an arrow to the side where you are; 166 x 46 px, and there is room for it on 667 x 375 too (between the name and the parts). A tap brings the line back to your own place in 300 ms, at once with reduced motion. It goes when you are in sight again.', at=next(x for x, _, s, _ in plan(2215, 3)[0] if s[0] == 4500) - 276, back='left')
road_screen('J05ae', 16480, 28750, 'J05ae · J05z on the smallest screen, 667 x 375 (#487), with the longest line under the name and five figures of parts: BACK TO YOU stands between them, 166 x 46 px. Here the player is ahead, so the arrow stands on the right and points there.', W=667, H=375, at=next(x for x, _, s, _ in plan(16480, 3)[0] if s[0] == 12000) - 150, back='right')
TOXIC = (('camo', 'toxic'),)
road_screen('J05ab', 9200, 3120, "J05ab · A stop ahead whose look you have by its deed already (#487). Four looks have two ways: the Owl insignia (180 battles, or 6 800 RP), and the camos Toxic (125 wins, or 9 550 RP), Leopard (330 battles, or 12 400 RP) and Dazzle (400 battles, or 14 050 RP); whichever comes first gives it. Here Toxic: ticked as yours though it lies ahead, and the next stop is the one after it. When the player passes it nothing is given or counted: it is not in the rewards (J10e) and gives no screen of its own.", mine=TOXIC)

# ---- a tap on a stop
SAYS = node("import { adviceOf } from 'ROOT/src/journey/data/advice.js'; console.log(JSON.stringify(Object.fromEntries(['howitzer', 'airdefence'].map((k) => [k, adviceOf(k).how]))));")
def dialog(code, head, name, art, button=None, rp=2215, parts=1240, steel=False, mine=()):
    f = screen(code, rp, parts); spots, me, end = plan(rp, 3, mine); road(f, rp, me - 844 * .3, 844, 3, mine=mine); goals(f, rp, 844, 390, mine)
    new('rectangle', f, 'Scrim · over the road', 0, 0, 844, 390, fill='#0A0B0C', opacity=.72)
    d = box(f, 'The stop', 132, 58, 580, 274, down('#4A5661', '#23292F'), 12, '#8B949C', 2, clip=True)
    if art[0] == 'camo': pattern(d, art[1], 0, 0, 294, 274)
    else: new('rectangle', d, 'Window', 2, 2, 292, 270, fills=down('#D2D0C9', '#A5A49E')); picture(d, *art, 14, 40, 268, 190)
    title(d, head, 312, 18, 17, YELLOW); title(d, name, 312, 38, 44)
    if button:
        b = box(d, f'Button · {button}', 312, 215, 248, 48, down('#4A5661', '#2A3138') if steel else down('#FFD93B', '#E0B000'), 9, '#8B949C' if steel else None); title(b, button.split(' →')[0], 0, 12, 18, BONE if steel else INK, w=248, align='center')
    x = box(f, 'Button/Close', 662, 50, 52, 52, down('#4A5661', '#2A3138'), 9, '#C9D0D6', 2); new('vector', x, 'Icon', 18, 18, path='M0 0L16 16M16 0L0 16', strokes=[BONE], fills=[], strokeWeight=4)
    return f, d
def yours(d, s, y=186): text(d, s, 330, y, 13, GREEN, 700); new('vector', d, 'Tick', 313, y + 3, path=TICK, strokes=[GREEN], fills=[], strokeWeight=2.4)
def with_camo(d, camo, y): put(pattern(d, camo, 478, y, 28, 28), cornerRadius=4, cornerStyle='chamfer'); text(d, NAMES['camo'][camo]['name'], 512, y + 1, 12); text(d, 'camo', 512, y + 14, 12, GREY)
f, d = dialog('J05l', 'LIEUTENANT · RANK 8', 'HERON', ('unit', 'howitzer'))
type_line(d, 'howitzer', 312, 92); text(d, SAYS['howitzer'], 312, 112, 13, BONE, w=250, lineHeight='140%')
new('vector', d, 'Lock', 313, 189, path=LOCK, fill=BONE); text(d, 'Heron unlocks at 3 500 RP', 330, 187, 15, BONE, 700)
new('rectangle', d, 'Way · track', 312, 213, 248, 8, fill='#0E1012', stroke='#75808A', strokeWeight=1, strokeAlign='outside'); new('rectangle', d, 'Way · done', 312, 213, 248 * 215 / 1500, 8, fill=YELLOW)
text(d, '1 285 RP to go', 312, 233, 15, YELLOW, 700); with_camo(d, 'arctic', 230)
note(f, "J05l · A tap on a unit to come (#453, #487): what it is, large; its type; what the unit page says about it; where it unlocks, and how far that is. No price: at its stop it is yours. With the camo of the rank. A swipe left or right goes to the next stop; Rookie's three units have a page each. The cross, Back or a tap beside it closes it. A camo or an insignia to come has the same lines, a camo as its pattern in the whole window. Not in the game yet (#487).")
f, d = dialog('J05p', 'COMMANDER · RANK 7', 'MANTIS', ('unit', 'airdefence'), 'PUT IN LOADOUT → J05aa')
type_line(d, 'airdefence', 312, 92); text(d, SAYS['airdefence'], 312, 112, 13, BONE, w=250, lineHeight='130%'); yours(d, 'Yours', 188); with_camo(d, 'splinter', 180)
note(f, 'J05p · A unit whose stop is passed (#487): "Yours", and PUT IN LOADOUT in one tap. With a free place it goes in the first free one, saved at once, and the page stays: J05aa. With six in the loadout: J04s, where you choose the tile to replace. In the loadout already: J05aa from the start. When the save fails, the button is back and a line says why. A unit that is off for now (#480) goes in all the same and keeps its place; a line says "The Viper is in your loadout, off for now." Not in the game yet (#487).')
f, d = dialog('J05aa', 'COMMANDER · RANK 7', 'MANTIS', ('unit', 'airdefence'), 'TO THE LOADOUT → J04b', steel=True)
type_line(d, 'airdefence', 312, 92); text(d, SAYS['airdefence'], 312, 112, 13, BONE, w=250, lineHeight='130%'); yours(d, 'In your loadout', 188); with_camo(d, 'splinter', 180)
note(f, 'J05aa · J05p after the tap, or for a unit that is in the loadout already (#487): the tick says so, one click of steel, and the button becomes the steel TO THE LOADOUT (J04). Not in the game yet (#487).')
f, d = dialog('J05q', 'ON YOUR TOUR AT 740 RP', 'SHADOW', ('camo', 'shadow'), 'SHOW MY LOOK → J05b')
text(d, 'CAMO', 312, 92, 12, BONE, 700); text(d, 'Shown on all your units, to you and to the one you play against.', 312, 112, 13, BONE, w=250, lineHeight='140%'); yours(d, 'Yours')
note(f, 'J05q · A camo or an insignia that is yours (#453, #487): the camo as its pattern in the whole window, "Yours", and SHOW MY LOOK (J05b for a camo, J05a for an insignia). Parts that were paid have the tick and no button. Not in the game yet (#487).')
f, d = dialog('J05ac', 'ON YOUR TOUR AT 9 550 RP', 'TOXIC', ('camo', 'toxic'), 'SHOW MY LOOK → J05b', rp=9200, parts=3120, mine=TOXIC)
text(d, 'CAMO', 312, 92, 12, BONE, 700); text(d, 'Shown on all your units, to you and to the one you play against.', 312, 112, 13, BONE, w=250, lineHeight='140%'); yours(d, 'Yours, for winning 125 battles')
note(f, 'J05ac · A tap on a stop ahead whose look is yours by its deed (#487): the line says which deed gave it, no points to go. While it is locked the page has both ways: "Toxic unlocks at 9 550 RP" and under it "or win 125 battles · 34 of 125". Not in the game yet (#487).')

# ---- J05n: all of the road, in rows
f = R['J05n'] = frame_of('J05n'); drop(*[k['id'] for k in kids(f)])
spots, me, end = plan(2215, 4); W = 1688; cuts, start = [], 0
while start < end - 30:
    stop = max([x + w + 11 for x, w, _, _ in spots if x + w + 11 <= start + W] + [0]); cuts.append((start, stop)); start = stop
    if stop >= spots[-1][0] + spots[-1][1]: break
put(f, width=W, height=len(cuts) * 270 + 20, fill='#1B1F23')
for k, (a, b) in enumerate(cuts):
    g = new('frame', f, f'Row {k + 1}', 0, k * 270 - 44, W, 330, fills=[], clip=False); road(g, 2215, a, W, 4, last=b)
note(f, 'J05n · Not a screen: the whole Tour of Duty from Rookie to General and on, cut in rows, with every stop (#453, #487). The player stands at 2 215 points. The list is art/brand-v2/rank_road_data.py. New with #487: Owl at 6 800, Toxic at 9 550, Leopard at 12 400 and Dazzle at 14 050 in the place of parts, and 750 and 1 000 parts at Brigadier and General. The Vulture (#437) stands at Major. Not in the game yet (#487).')

# ---- J05d: the tile that leads to it
src05 = find('J05d'); lad = kid(src05, 'Ladder · fifteen ranks'); b = like(lad, 'Button · T'); put(b, name='Button · TOUR OF DUTY → J05h')
drop(*[k['id'] for k in kids(b) if k['type'] == 'TEXT']); title(b, 'TOUR OF', 0, 36, 15, w=69, align='center'); title(b, 'DUTY', 0, 53, 15, w=69, align='center')
R['J05d'] = src05

# ---- the rewards
for code in ('J10a', 'J10b', 'J10e', 'J10g', 'J10h'): R[code] = f = find(code + ' '); say(f, 'ON YOUR ROAD', 'ON YOUR TOUR OF DUTY')
f = R['J10c'] = find('J10c '); drop(*[k['id'] for k in kids(f) if k['name'] in ('New unit · Viper', 'New camo · Fleck')])
u = box(f, 'New unit · Viper', 235, 158, 226, 148, '#23272B', 8, '#8B949C', 2, clip=True); new('rectangle', u, 'Window', 0, 0, 226, 102, fills=down('#D2D0C9', '#A5A49E')); picture(u, 'unit', 'atgm', 10, 4, 206, 96, foot=True); title(u, 'VIPER', 12, 106, 20); type_line(u, 'atgm', 12, 129)
u = box(f, 'New camo · Fleck', 475, 158, 134, 148, '#23272B', 8, '#8B949C', 2, clip=True); pattern(u, 'fleck', 0, 0, 134, 102); title(u, 'FLECK', 12, 106, 20); text(u, 'Camo', 12, 129, 12, '#C9C6BF')
b = like(f, 'Button · SEE THE VIPER') if any(k['name'].startswith('Button · SEE') for k in kids(f)) else like(f, 'Button · PUT IN LOADOUT'); put(b, name='Button · PUT IN LOADOUT → J03b'); say(b, 'SEE THE VIPER', 'PUT IN LOADOUT')
note(f, 'J10c · A new rank (#453, #487): the rank, its unit and its camo on one screen, centred, after the count of J10a. The unit is yours at once, without a price; the camo is its pattern. PUT IN LOADOUT: with a free place the unit goes in it and the hangar comes, with the line "The Viper is in your loadout."; with six in the loadout J04s comes first. The line and the way on come after the answer of the server: when the save fails, this screen stays with the message, and the button works again. A unit that is off for now (#480) goes in all the same and keeps its place; the line says "The Viper is in your loadout, off for now." LATER: the hangar, with NEW on the loadout (J03g). A rank without a unit has SHOW MY LOOK. Not in the game yet (#487).')
f = R['J10f'] = find('J10f '); put(f, name='J10f · Rewards · Tour of Duty opens for a player who was here before')
for a, b in (('THE RANK ROAD', 'TOUR OF DUTY'), ('SEE THE ROAD', 'SEE YOUR TOUR')): say(f, a, b)
put(like(f, 'Button · SEE'), name='Button · SEE YOUR TOUR → J05h'); q = kid(f, 'What you passed'); drop(*[k['id'] for k in kids(q) if k['name'].startswith(('camo ·', 'Pattern ·'))])
for k, i in enumerate(('rust', 'shadow', 'splinter')): put(pattern(q, i, 41 + k * 194, 70, 130, 78), cornerRadius=8, cornerStyle='chamfer', stroke='#8B949C', strokeWeight=1.4, strokeAlign='inside')
note(f, 'J10f · Once, at the first visit after the Tour of Duty came (#453, #487), for a player who had rank points already: one screen with everything of the stops that were passed and was not owned yet, however many. Here a Commander with 2 215 points: 1 000 parts, two insignia and three camos, each camo as its pattern; the others were his already by a rank or a deed. SEE YOUR TOUR opens J05h; LATER: the hangar, with NEW on Change look. Parts that come back for units have their own screen (J10i). Not in the game yet (#487).')
f = R['J10i'] = next((k['id'] for k in kids(page) if k['name'].startswith('J10i ')), None) or copy('J10f ', OWN['J10i'])
drop(*[k['id'] for k in kids(f) if k['type'] == 'TEXT']); q = kid(f, 'What you passed') if any(k['name'] == 'What you passed' for k in kids(f)) else kid(f, 'What came back'); put(q, name='What came back'); drop(*[k['id'] for k in kids(q)])
text(f, 'UNITS COST NOTHING NOW', 142, 16, 17, YELLOW, 900, w=560, align='center', font='Big Shoulders Display', letterSpacing='3%'); title(f, 'YOUR PARTS ARE BACK', 142, 36, 44, w=560, align='center')
text(f, 'A unit is yours at its stop on your Tour of Duty. You get back what you paid, and keep the units.', 102, 98, 14, BONE, w=640, align='center')
picture(q, 'coin', '', 196, 14, 50, 50); text(q, '+1 700', 256, 14, 34, YELLOW, 900); text(q, 'parts', 372, 32, 13, GREY)
for k, u in enumerate(('heavy', 'atgm', 'airdefence')):
    t = box(q, f'Unit · {UNITS[u][0]}', 60 + k * 164, 76, 152, 90, down('#4A5661', '#2A3138'), 8, '#8B949C', 1.4, clip=True); picture(t, 'unit', u, 14, 6, 124, 58, foot=True); title(t, UNITS[u][0].upper(), 10, 66, 16); badge(t, 126, 6, 'done')
b = like(f, 'Button · SE') if any(k['name'].startswith('Button · SEE YOUR') for k in kids(f)) else like(f, 'Button · SEE CAMOS'); put(b, name='Button · SEE CAMOS → J05b'); say(b, 'SEE YOUR TOUR', 'SEE CAMOS')
note(f, 'J10i · Once, in the hangar, for a player who ever paid parts for a unit (#487), in the form of J10f: the parts that came back, and why. They are in the parts plate already. Here the Bison, the Viper and the Mantis, 500 + 600 + 600; the units stay in the loadout as they were. More than three: two units and "+3 more". SEE CAMOS opens the camos, which are what parts are for now; LATER goes to the hangar. Seen only when the player answers it; before J10f when both wait. A player who never bought a unit does not see it. Not in the game yet (#487).')

# ---- the loadout: locked or yours, nothing for sale
ROLE = {v[0]: v[1] for v in UNITS.values()}; KIND = {v[0]: k for k, v in UNITS.items()}
def owned_tiles(f):
    """Every tile that said BUY is the player's: bright, with its type under the name."""
    tiles = [k for k in walk(f) if k['name'].startswith('Tile/Unit ·')]; ground = lambda t: next(k['id'] for k in walk(t) if k['name'] == 'Ground')
    role = lambda t: next((k['id'] for k in kids(t) if k['type'] == 'TEXT' and get(k['id'])['y'] > 66), None)
    model = next((t['id'] for t in tiles if role(t['id']) and re.fullmatch(r'MORTAR|LASER|NEW UNIT', get(role(t['id']))['characters'])), None)
    for t in tiles:
        i = role(t['id'])
        if i and get(i)['characters'].startswith('BUY '):
            s = ROLE.get(re.split(' · | → ', t['name'])[1], 'New unit').upper(); put(i, characters=s, name=s)
            if model: put(i, fills=get(role(model))['fills'], fontWeight=get(role(model)).get('fontWeight', 400)); put(ground(t['id']), fills=get(ground(model))['fills'])
def clear_of_rim(f):
    """The two lines of a tile stand 3.5 px higher, on every tile, so that the yellow rim of the chosen one (3 px, inside) stays clear of the type and nothing jumps."""
    for t in [k for k in walk(f) if k['name'].startswith('Tile/Unit ·')]:
        low = [(k, get(k['id'])) for k in kids(t['id'])]; low = [(k, g) for k, g in low if g['y'] > 50 and k['name'] != 'Foot']; up = min(g['y'] for _, g in low) - 53.5 if low else 0
        for k, g in low:
            if up: put(k['id'], y=g['y'] - up)
            if k['name'] == 'AIR DEFENCE': put(k['id'], letterSpacing='-4%')
    for t in [k for k in walk(f) if re.match(r'Place \d ·', k['name'])]:   # the same for the name in the six places
        for k in kids(t['id']):
            if k['type'] == 'TEXT' and get(k['id'])['y'] > 60: put(k['id'], y=73)
YOURS = 'A unit is locked or yours (#487): a locked one says the rank or the points of its stop, a unit of yours its type. Nothing is for sale. The two lines of a tile stand 3.5 px higher than before, on every tile, so the yellow rim of a chosen one stays clear of the type.'
def add_note(f, s, *swaps):
    old = (get(f).get('annotations') or [{'label': ''}])[0]['label'].split(' [#487] ')[0]
    for a, b in swaps: old = re.sub(a, b, old)
    note(f, old + ' [#487] ' + s + ' Not in the game yet.')
for code in ('J04a', 'J04b', 'J04c', 'J04d', 'J04m', 'J04n', 'J04q', 'J04r', 'S2'):
    R[code] = f = find('Edge · Loadout' if code == 'S2' else code + ' '); owned_tiles(f); clear_of_rim(f)
    if code != 'S2': add_note(f, YOURS, (r' A Commander: the Viper is bought, the Mantis is for sale since this rank, the Scorpion comes at Colonel\.', ' A Commander: the Mantis came with this rank, the Scorpion comes at Colonel.'))
for k in walk(R['S2']):   # 73 px wide beside a notch: the longest type stays on one line
    if k['type'] == 'TEXT' and k['name'] == 'AIR DEFENCE': put(k['id'], letterSpacing='-4%', x=-3, width=79)
f = R['J04s'] = next((k['id'] for k in kids(page) if k['name'].startswith('J04s ')), None)
if not f:
    f = R['J04s'] = copy('J04m ', OWN['J04s'])
    a, b = (next(k['id'] for k in walk(f) if k['name'].startswith(f'Tile/Unit · {n}')) for n in ('Beetle', 'Mantis')); ga, gb = get(a), get(b)
    for i, s in ((a, gb), (b, ga)): put(i, strokes=s['strokes'], strokeWeight=s['strokeWeight'], effects=s.get('effects', []))
    say(f, 'PLACE THE BEETLE', 'PLACE THE MANTIS'); say(f, 'Tap a place.', 'Full. Tap the unit it replaces.')
clear_of_rim(f)
note(f, 'J04s · After PUT IN LOADOUT (J05p, J04e, J10c) with six units in the loadout (#487): the loadout opens with the unit chosen, as if it was tapped there (J04m). The six places are lit; a tap on one puts the unit there, and the one that stood there goes back to its list. CANCEL or Back: back to where you came from, nothing changed. Not in the game yet (#487).')

# ---- the unit page: PUT IN LOADOUT in the place of BUY
def put_plate(f, dest='J04g'):
    b = like(f, 'Button · BUY') if any(k['name'].startswith('Button · BUY') for k in kids(f)) else like(f, 'Button · PUT IN LOADOUT'); put(b, name=f'Button · PUT IN LOADOUT → {dest}', interactions=[])
    t = next(k['id'] for k in kids(b) if k['type'] == 'TEXT'); put(t, characters='PUT IN LOADOUT', name='PUT IN LOADOUT'); return b
f = R['J04e'] = find('J04e '); put(f, name='J04e · Unit · numbers, yours'); plate_ = put_plate(f)
note(f, 'J04e · The page of a unit that is yours and not in the loadout (#487): PUT IN LOADOUT, one tap, saved at once. With a free place the plate goes and the page says IN LOADOUT with a tick (J04g); with six in the loadout J04s comes. A unit that is off for now (#480) goes in all the same and keeps its place; a line says "The Viper is in your loadout, off for now." Units have no price in parts any more, so BUY, its question (J04k) and the line about too few parts (J04l) are gone. The numbers and the rest of the page as they were. Not in the game yet (#487).')
f = R['J04f'] = find('J04f '); put(f, name='J04f · Unit · in the field, yours')
if not any(k['name'].startswith('Button · PUT') for k in kids(f)):
    i = one('edit.duplicate', ids=[plate_], map=True)['map'][str(plate_)]; one('node.reparent', ids=[i], parent=f); put(i, x=332, y=326)
add_note(f, 'The plate PUT IN LOADOUT of J04e stands on this tab too.', (r'(?i)just bought', 'yours'))
f = R['J04i'] = find('J04i '); say(f, 'OPENS AT COLONEL', 'UNLOCKS AT COLONEL'); put(like(f, 'Button · '), name='Button · UNLOCKS AT COLONEL')
add_note(f, 'The plate says where the unit unlocks, and is no button: a rank, or for a unit on a small stop its points ("UNLOCKS AT 2 850 RP"). At that stop the unit is yours, without a price.')
f = R['J04q']
for k in list(walk(f)):
    if k['type'] == 'TEXT' and get(k['id'])['characters'].startswith('BUY ·'): put(k['id'], characters='PUT IN LOADOUT', name='PUT IN LOADOUT')
f = find('Edge · Unit page'); S3 = f
for k in list(walk(f)):
    if k['type'] == 'TEXT' and get(k['id'])['characters'].startswith('BUY ·'): put(k['id'], characters='PUT IN LOADOUT', name='PUT IN LOADOUT'); R['S3'] = f

# ---- your look: the name, the prices, two ways for four looks
MARINE, COMMANDER = (950, {'battles': 64, 'won': 34, 'destroyed': 980}), (2215, {'battles': 64, 'won': 34, 'destroyed': 980})
def swatch(w, x):
    im = Image.open(os.path.join(ASSETS, x['file'])); out = io.BytesIO(); im.save(out, 'WEBP', quality=84); return base64.b64encode(out.getvalue()).decode()
def grid(f, w, chosen, worn, line, who, bought=(), scroll=None):
    """The list of #472: yours first, then what you can buy now (its price on the tile), then the locked ones in the order in which they come."""
    rp, deeds = who
    def owned(x):
        g = x['get']; k, n = next(iter(g.items()))
        return 'start' in g or x['id'] in bought or AT.get((w, x['id']), 1e9) <= rp or (((w, x['id']) not in AT or x['id'] in BOTH) and k in deeds and deeds[k] >= n)
    sale = lambda x: 'price' in x['get'] and x['get']['from'] <= rank_no(rp) and not owned(x)
    points = lambda x: AT[w, x['id']] if (w, x['id']) in AT else RANKS[x['get']['from'] - 1][1] if 'price' in x['get'] else deed_battles(x['get']) * 55 if 'start' not in x['get'] else 0
    every = sorted(ALL[w], key=lambda x: (0 if owned(x) else 1 if sale(x) else 2, x['get'].get('price', 0) if sale(x) else points(x)))
    ids = [x['id'] for x in every]; pan = like(f, 'Panel (glass)'); l = kid(pan, 'List (scrolls)')
    tiles = sorted((k['id'] for k in kids(l) if k['name'].startswith('Tile ·')), key=lambda i: (get(i)['y'], get(i)['x']))
    if scroll is None or not scroll * 5 <= ids.index(chosen) < scroll * 5 + 25: scroll = max(0, ids.index(chosen) // 5 - 3)
    part = every[scroll * 5:scroll * 5 + 25]; marked = next(i for i in tiles if get(i)['strokeWeight'] > 1)
    while len(tiles) > len(part): i = next(t for t in reversed(tiles) if t != marked); tiles.remove(i); drop(i)
    while len(tiles) < len(part):
        src = next(i for i in tiles if i != marked); n = one('edit.duplicate', ids=[src], map=True)['map'][str(src)]; one('node.reparent', ids=[n], parent=l); tiles.append(n)
    rest = iter([i for i in tiles if i != marked])
    for n, x in enumerate(part):
        i = marked if x['id'] == chosen else next(rest); word = 'Sticker' if w == 'insignia' else 'Camo'
        put(i, name=f"Tile · {x['name']}", x=12 + n % 5 * 54, y=n // 5 * 54)
        for k in kids(i):
            if k['name'].startswith(word + ' ·'):
                one('image.replace', ids=[k['id']], data=swatch(w, x)); f0 = get(k['id'])['fills'][0]; put(k['id'], name=f"{word} · {x['name']}", fills=[{**f0, 'opacity': 1 if owned(x) or sale(x) else .8}])
        drop(*[k['id'] for k in kids(i) if k['name'] in ('Lock', 'Price', 'On your tanks', 'Icon')])
        if sale(x):
            tag = new('frame', i, 'Price', 3, 29, 42, 16, cornerRadius=4, cornerStyle='chamfer', fills=[{'type': 'solid', 'color': '#14181B', 'opacity': 0.92}]); text(tag, spaced(x['get']['price']), 0, 1, 12, BONE, 700, w=42, align='center')
        elif not owned(x): new('vector', i, 'Lock', 35, 32, path=LOCK, fill=BONE)
        if x['id'] == worn != chosen: new('rectangle', i, 'On your tanks', 30, 0, 18, 18, fill=GREEN); new('vector', i, 'Icon', 34.5, 6, path='M0 3.5L3.2 7L9 0', strokes=[INK], fills=[], strokeWeight=2.2)
    drop(*[k['id'] for k in kids(pan) if k['name'] == 'The other way'])
    for k in kids(pan):
        if k['type'] == 'TEXT':
            t = get(k['id'])
            if k['name'] == 'Count': put(k['id'], characters=f'{sum(map(owned, every))} of {len(every)}')
            elif t['y'] > 80: put(k['id'], characters=line, name=line)
            else: put(k['id'], characters=NAMES[w][chosen]['name'].upper(), name=NAMES[w][chosen]['name'].upper())
WOLF, DESERT, EAGLE = 'Earned on your Tour of Duty, 820 RP', 'Earned on your Tour of Duty, 40 RP', 'On your Tour of Duty at 7 600 RP'
LOOK_NOTE = 'The line of a look of a stop says "Earned on your Tour of Duty, 820 RP" or "On your Tour of Duty at 7 600 RP". The camos for sale have new prices, from 150 parts at Corporal to 6 000 at General: parts buy camos only.'
for code, w, chosen, worn, line, who, bought, scroll in (
        ('J05a', 'insignia', 'wolf', 'wolf', WOLF, MARINE, (), 0), ('J05b', 'camo', 'desert', 'desert', DESERT, MARINE, (), 0), ('J05f', 'camo', 'desert', 'desert', DESERT, MARINE, (), 0),
        ('J05c', 'insignia', 'eagle', 'wolf', EAGLE, MARINE, (), None), ('J05e', 'camo', 'zebra', 'desert', 'Destroy 2 700 enemy units · 980 of 2 700', MARINE, (), None),
        ('J05r', 'camo', 'patchwork', 'desert', 'For sale for 300 parts', COMMANDER, (), None), ('J05s', 'camo', 'patchwork', 'desert', 'For sale for 300 parts', COMMANDER, (), None),
        ('J05t', 'camo', 'patchwork', 'desert', '160 short: about 2 battles.', COMMANDER, (), None), ('J05u', 'camo', 'galaxy', 'desert', 'For sale for 3 300 parts, from Colonel', COMMANDER, (), None),
        ('J05v', 'camo', 'patchwork', 'patchwork', 'Bought for 300 parts', COMMANDER, ('patchwork',), None), ('J05w', 'insignia', 'roadhare', 'wolf', 'Win 5 battles with the Hare · 2 of 5', COMMANDER, (), None)):
    R[code] = f = find(code + ' '); grid(f, w, chosen, worn, line, who, bought, scroll); add_note(f, LOOK_NOTE)
    for k in list(walk(f)):
        if k['type'] == 'TEXT':
            s = get(k['id'])['characters']; t = s.replace('BUY · 600', 'BUY · 300').replace('600 parts. You keep 640.', '300 parts. You keep 940.')
            if s != t: put(k['id'], characters=t, name=t)
        elif 'BUY · 600' in k['name']: put(k['id'], name=k['name'].replace('BUY · 600', 'BUY · 300'))
f = R['J05ad'] = next((k['id'] for k in kids(page) if k['name'].startswith('J05ad ')), None) or copy('J05e ', OWN['J05ad'])
grid(f, 'camo', 'toxic', 'desert', 'On your Tour of Duty at 9 550 RP,', COMMANDER); pan = like(f, 'Panel (glass)'); first = next(k['id'] for k in kids(pan) if k['name'] == 'On your Tour of Duty at 9 550 RP,'); g = get(first)
text(pan, 'or win 125 battles · 34 of 125', 12, 99, g.get('fontSize', 12), YELLOW, g.get('fontWeight', 400), name='The other way'); l = kid(pan, 'List (scrolls)'); put(l, y=120, height=246)
h = like(f, 'Hangar (the live hall)'); one('image.replace', ids=[h], data=file64('hall/look-toxic-wolf.jpg')); put(h, name='Hangar (the live hall) · look-toxic-wolf')
for k in list(walk(like(f, 'Units of your loadout'))):
    if k['name'].startswith('Picture · '): one('image.replace', ids=[k['id']], data=file64(f"units/{k['name'][10:].lower()}-toxic-wolf.webp")); put(k['id'], x=2, y=2, width=82, height=57)
note(f, 'J05ad · A look with two ways (#487), still locked: the line under the name says the stop of the Tour of Duty, and a second one the deed with how far it is. Whichever comes first gives it. Only the Owl insignia and the camos Toxic, Leopard and Dazzle have two ways. When it is yours, the line says how it came: "Earned on your Tour of Duty, 9 550 RP" or "Earned for winning 125 battles". Not in the game yet (#487).')

# ---- what a tap opens, and the words of the notes of other screens
goto(kid(R['J05z'], 'Button · BACK TO YOU → J05h'), R['J05h']); goto(kid(R['J05ae'], 'Button · BACK TO YOU → J05h'), R['J05m'])
for code in ('J03a', 'J03b', 'J03d', 'J03g', 'J03j', 'J03k', 'J11d', 'Edge · Hangar'):   # parts buy camos only, so the hangar's parts plate leads there
    f = find(code if code.startswith('Edge') else code + ' '); goto(like(f, 'Plate/Parts'), R['J05b'])
    old = (get(f).get('annotations') or [{'label': ''}])[0]['label'].split(' [#487] ')[0]
    old = re.sub(r'a tap opens the loadout \((?:J04a|J04b|the loadout)\)', 'a tap opens your look on its camo tab (J05b), because parts buy camos only (#487)', old).replace('the plate with the parts (display only for now)', 'the plate with the parts')
    note(f, old + ' [#487] A tap on the parts plate opens your look on its camo tab (J05b); Back comes back here. It opened the loadout. Not in the game yet.')
for code in ('J05h', 'J05i', 'J05j', 'J05k', 'J05m', 'J05z', 'J05ab', 'J05ae'):
    f = R[code]; goto(kid(f, 'Button · PROFILE → J05d'), src05); goto(like(f, 'Button/Back'), find('J03b '))
for k in kids(kid(R['J05h'], 'Road (scrolls)')):
    if k['name'].startswith('Stop '): goto(k['id'], R['J05p'] if 'Commander' in k['name'] else R['J05l'])
for k in kids(kid(R['J05ab'], 'Road (scrolls)')):
    if k['name'].endswith('· toxic'): goto(k['id'], R['J05ac'])
for code in ('J05l', 'J05p', 'J05aa', 'J05q'): goto(kid(R[code], 'Button/Close'), R['J05h'])
goto(kid(R['J05ac'], 'Button/Close'), R['J05ab'])
goto(kid(kid(R['J05p'], 'The stop'), 'Button · PUT IN LOADOUT → J05aa'), R['J05aa']); goto(kid(kid(R['J05aa'], 'The stop'), 'Button · TO THE LOADOUT → J04b'), R['J04b'])
goto(plate_, find('J04g ')); goto(like(R['J04f'], 'Button · PUT'), find('J04g ')); goto(like(R['J10c'], 'Button · PUT'), find('J03b ')); goto(like(R['J10i'], 'Button · SEE CAMOS'), R['J05b']); goto(like(R['J10f'], 'Button · SEE YOUR TOUR'), R['J05h'])
goto(kid(lad, 'Button · TOUR OF DUTY → J05h'), R['J05h'])
SENTENCES = (   # what the notes said about buying a unit, and the old name
    (r" When a unit is for sale that the player cannot pay yet, one small line sits under the plates \(#342\):.*?No line when the player can pay everything that is for sale\.", ''),
    (r" When a unit is for sale that the player cannot pay yet, one small line sits under the plates \(#342\):.*?under the profile plate\.", ''),
    (r" Here the player can pay everything that is for sale, so the line under the plates is not shown\.", ''),
    (r" When the cheapest unit for sale is still out of reach, (?:the line of #342 shows|one small line shows under the counting plate).*?so none shows here\.", ''),
    (r"or a bought unit that was never placed", 'or a unit of yours that was never placed'),
    (r"a tap on a unit to buy or locked does too", 'a tap on a locked unit does too'),
    (r"what is at home, to buy and locked,", 'what is at home and locked,'),
    (r" A price the player cannot pay is grey \(#A8A296\), one they can pay stays bright; only a unit locked by rank is dim\.", ' Only a locked unit is dim.'),
    (r"Tile name and price lines", 'The two lines of a tile'),
    (r"the Buy plate is gone; the unit waits in the loadout's list \(#427\)\.", "the unit waits in the loadout's list (#427)."),
    (r"the Buy plate or the lock's plate with it", "the plate PUT IN LOADOUT or the lock's plate with it"),
    (r"its handle and the Buy plate are inside", 'its handle and the plate PUT IN LOADOUT are inside'),
    (r"the Buy plate of the unit page \(J04e\)", 'the Buy plate, where J04e has PUT IN LOADOUT'),
    (r"The question of the unit page \(J04k\), for a camo:", 'The question before a camo is bought:'), (r"Too few parts, as J04l:", 'Too few parts for a camo:'),
    (r"A look of the road says", 'A look of the Tour of Duty says'), (r"a stop of the road or a deed", 'a stop of the Tour of Duty or a deed'),
    (r"[Tt]he piece of the road", lambda m: m[0][:3] + ' piece of the Tour of Duty'), (r"is the way to the road \(J05h\); a tap on a rank opens the road at", 'is the way to the Tour of Duty (J05h); a tap on a rank opens it at'))
SALE_LINE = re.compile(r' The line under the plates \("Heron: 600 short, about 7 battles"\)[^.]*?(?:\.[^.]*?)?does not see it\.')
for k in kids(page):
    a = get(k['id']).get('annotations')
    if not a: continue
    s = a[0]['label']; t = SALE_LINE.sub('', s)
    for x, y in (('the rank road', 'the Tour of Duty'), ('The rank road', 'The Tour of Duty'), ('rank road', 'Tour of Duty'), ('opens the road (J05h)', 'opens the Tour of Duty (J05h)')): t = t.replace(x, y)
    for x, y in SENTENCES: t = re.sub(x, y, t)
    if t != s: note(k['id'], t)

# ---- the map of the whole journey: the pictures of what looks different, and the name
f = find('Flow ·')
for k in kids(f):
    if k['type'] == 'TEXT' and get(k['id'])['characters'] == 'The rank road': put(k['id'], characters='Tour of Duty', name='Tour of Duty')
    m = re.fullmatch(r'Screen · (J\w+)', k['name'])
    if m and m[1] in R: one('image.replace', ids=[k['id']], data=base64.b64encode(jpeg(base64.b64decode(one('file.export', ids=[R[m[1]]], format='png', scale=1)['data']), 84)).decode())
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
