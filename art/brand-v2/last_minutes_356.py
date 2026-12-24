#!/usr/bin/env python3
# The last three minutes (#356): the score in the battle's top bar, the start of the last three minutes, a change of lead, and every state of the bar.
# Three and not two (23 December 2026): from 2:00 on no more HQs fell than without it, in 3200 battles of the computer; from 3:00 on 69 % instead of 59 %.
#
#   python3 art/brand-v2/last_minutes_356.py
#
# Makes J08v to J08y on the Screens page, from copies of J08f and J08a, and puts the rule in the words of J08a, J09a to J09g and How to play (Small screens
# page). The bar in J08v to J08y is a copy of its own: the shared component stays as it is until the owner has seen it in the game. Kept as a script for the
# reason given in condor_375.py: the journey screens live in the binary .figcraft and build.mjs
# would drop them. After a merge, take the other branch's .figcraft and run this again; it removes what an earlier run made first.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
# The backgrounds are pictures of the game on Dry River, real fights with real orders: img/bg-minutes-*.jpg.
import argparse, base64, io, json, os, re, subprocess, sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
C = os.environ.get('FIGCRAFT_CLI', '/Applications/FigCraft.app/Contents/MacOS/figcraft-cli')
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

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'last_minutes_356', 'version': '1'}})
tool('open_file', path=FILE)
page = next(p['id'] for p in one('page.list') if p['name'].endswith('· Screens'))
one('page.select', id=page)

BLUE, WHITE, INK, DARK, RED, GOLD, GREEN, GREY = '#38A6EE', '#EEF0F3', '#F1ECE2', '#101112', '#F05A44', '#E9B949', '#9FD36A', '#A8A296'
get = lambda i: one('node.get', id=i)
kids = lambda i: get(i).get('children') or []
named = lambda i: {k['name']: k['id'] for k in kids(i)}
def put(i, **props): one('node.set', ids=[i], props=props)
def drop(*ids): one('edit.delete', ids=list(ids))
def find(start):
    ids = [k['id'] for k in kids(page) if k['name'].startswith(start)]
    assert len(ids) == 1, (start, ids)
    return ids[0]
def like(i, start): return next(k['id'] for k in kids(i) if k['name'].startswith(start))
def new(type, parent, name, x, y, w=None, h=None, text=None, index=None, **props):
    p = {'type': type, 'parent': parent, 'name': name, 'x': x, 'y': y, 'props': props, 'select': False}
    if w is not None: p['width'] = w
    if h is not None: p['height'] = h
    if text is not None: p['text'] = text
    if index is not None: p['index'] = index
    return one('node.create', **p)['id']
def text(parent, s, x, y, w=None, size=12, color=INK, align='left', weight=700, font='Chivo', name=None):
    props = dict(fontFamily=font, fontWeight=weight, fontSize=size, fill=color, textAlign=align)
    if w: props['textAutoResize'] = 'height'
    return new('text', parent, name or s, x, y, w, None, s, **props)
def copy(src, parent, x, y, name=None):
    i = one('edit.duplicate', ids=[src], map=True)['map'][str(src)]
    one('node.reparent', ids=[i], parent=parent)
    put(i, x=x, y=y, **({'name': name} if name else {}))
    return i
def frame_from(start, name, x, y):
    src = find(start)
    b = get(src)['absoluteBounds']
    i = one('edit.duplicate', ids=[src], dx=x - b['x'], dy=y - b['y'], map=True)['map'][str(src)]
    put(i, name=name, interactions=[])
    if get(i).get('annotations'): one('annotation.remove', id=i)
    return i
MONO, WIDE = 'Chivo Mono', 0.6  # one character of the clock's typeface is 0.6 of its size wide
long = lambda s, size: len(s) * size * WIDE

def bar(dock, clock, you, enemy, hq, money, rate, units, late=False, last=False):
    """The top bar in one state, in the detached copy `dock` (a row that hugs its content). `you` / `enemy` the damage done, `hq` the health of both HQs (0 to 1)."""
    right = get(dock)['x'] + get(dock)['width']
    d = named(dock)
    m = named(d['Match'])
    lead = 0 if you == enemy else 1 if you > enemy else 2
    put(dock, clip=False)
    put(d['Match'], clip=False, width=332)  # 5 px more than the component: a name of ten letters no longer touches the picture
    put(m['Avatar/enemy'], x=307.2)
    texts = {k['name']: k['id'] for k in kids(dock) if k['type'] == 'TEXT'}
    put(texts['201K'], characters=money); put(texts['+2.5K/s'], characters=rate); put(texts['3/8'], characters=units)
    if late:
        at = [k['id'] for k in kids(dock)].index(texts['+2.5K/s']) + 1
        x2 = new('frame', dock, 'Double money', 0, 0, 22, 15, index=at, fill=GOLD, cornerRadius=3)
        text(x2, 'x2', 0, 0.2, 22, 12, DARK, 'center', 700, MONO)
    # the health of both HQs: each hugs its own side
    a, b2, w = (93, 199, 39) if late else (96, 192, 42.7)
    drop(m['lost/enemy'])
    put(m['track/you'], x=a, y=13.8, width=w, height=4.4); put(m['fill/you'], x=a, y=13.8, width=max(0.1, w * hq[0]), height=4.4)
    put(m['track/enemy'], x=b2, y=13.8, width=w, height=4.4); put(m['fill/enemy'], x=b2 + w * (1 - hq[1]), y=13.8, width=max(0.1, w * hq[1]), height=4.4)
    # the score: under the name, and in the name's place in the last three minutes
    size, high, top = ((17 if max(you, enemy) < 10000 else 14.5), 22, 5) if late else (12, 13.4, 15.8)
    for side, score, color, name in ((1, you, BLUE, 'you'), (2, enemy, WHITE, 'enemy')):
        s = str(score); tw = long(s, size); cw = tw + (10 if late else 7)
        x = 33.5 if side == 1 else 302.5 - cw
        if lead == side: new('rectangle', d['Match'], f'Lead/{name}', x, top, cw, high, fill=color, cornerRadius=3.5 if late else 3)
        tx = x + (cw - tw) / 2 if late or lead == side else (33.8 if side == 1 else 302.2 - tw)
        text(d['Match'], s, tx, top + (high - size * 1.2) / 2 + 0.2, None, size, DARK if lead == side else color, 'left', 700, MONO, f'Score/{name}')
        n = m[f'Name/{name}']
        if late: drop(n)
        else: put(n, y=1.8, x=33.8 if side == 1 else 302.2 - get(n)['width'])
    # the clock
    c = m['Clock']
    if late:
        x, w, h, px = (134.5, 62.5, 41, 23) if last else (136, 59.5, 37, 20.5)
        new('rectangle', d['Match'], 'Clock ground', x, 0.4, w, h, fill=RED, cornerRadius=[0, 0, 5, 5], cornerStyle='chamfer')
        drop(c)
        text(d['Match'], clock, x + (w - long(clock, px)) / 2, 0.4 + (h - px * 1.2) / 2, None, px, DARK, 'left', 700, MONO, 'Clock')
    else:
        put(c, characters=clock)
    put(dock, x=right - get(dock)['width'])  # the bar stays against the right side of the screen

def log(frame, lines):
    """The battle log, newest line at the bottom, as the game words it: (time, who, what)."""
    box = like(frame, 'Battle log')
    one('component.detach', ids=[box])
    rows = named(box)
    for n in range(1, 9):
        row = rows.get(f'Line {n}')  # five rows since #410, eight before
        if row is None: continue
        if n > len(lines): drop(row); continue
        t, who, what = lines[len(lines) - n]
        r = named(row)
        for extra in [k['id'] for k in kids(row) if k['name'] == 'Whom']: drop(extra)
        put(r['Time'], characters=t); put(r['Who'], characters=who); put(r['What'], characters=what, x=33 + long(who, 12) + 7)

def power(frame, s):
    g = new('frame', frame, 'Power', 756, 38, 76, 24, fill='#1C1F22BF', cornerRadius=6, cornerStyle='chamfer')
    one('vector.create', path='M5.2 0 L0 7 L3.4 7 L2.4 12 L8 4.8 L4.4 4.8 Z', x=10, y=6, parent=g, name='icon/power', props={'fill': '#F5C400', 'stroke': 'none'}, select=False)
    text(g, s, 24, 3.6, 48, 13.3, INK, 'center', 600, MONO)

def battle(code, title, y, picture, state, lines, energy):
    f = frame_from('J08f ', f'{code} · Battle · {title}', 6468, y)
    back = like(f, 'Background')
    one('image.place', path=os.path.join(HERE, 'img', picture), target=back, mode='fill')
    while len(get(back)['fills']) > 1: one('fill.remove', ids=[back], index=0)
    drop(*[k['id'] for k in kids(f) if k['name'].startswith(('Health bar', 'Alert ground', 'Toast/Alert', 'Power', 'Selection'))])
    dock = like(like(f, 'Top row'), 'Dock/Top')
    one('component.detach', ids=[dock])
    put(like(f, 'Top row'), clip=False)
    bar(dock, **state)
    log(f, lines)
    power(f, energy)
    return f

def plate(frame, s, mid, y, color):
    """A line under the clock: who takes the lead. Nothing to tap, so no arrow to the right as an alert has."""
    size = 19.6
    probe = text(frame, s, 0, 0, None, size, INK, 'left', 800, 'Big Shoulders Display')
    w = get(probe)['width'] + 62
    drop(probe)
    g = new('frame', frame, 'Lead ground (glass)', mid - w / 2, y, w, 42, fill='#1C1F22E0', stroke=color, strokeWeight=1.4, cornerRadius=8, cornerStyle='chamfer')
    text(g, s, 44, 9.5, None, size, INK, 'left', 800, 'Big Shoulders Display')
    one('vector.create', path='M0 7 L7 0 L14 7 M0 14 L7 7 L14 14', x=17, y=14, parent=g, name='icon/lead', props={'fill': 'none', 'stroke': color, 'strokeWeight': 2.6}, select=False)
    return g

def banner(frame, title, sub, mid=422, y=50):
    w = 470
    g = new('frame', frame, 'Banner ground (glass)', mid - w / 2, y, w, 68, fill='#1C1F22D9', cornerRadius=8, cornerStyle='chamfer')
    text(g, title, 0, 4, w, 30, INK, 'center', 900, 'Big Shoulders Display')
    text(g, sub, 0, 42, w, 13.5, INK, 'center', 700)
    return g

for k in kids(page):
    if re.match(r'J08[vwxy] ·', k['name']): drop(k['id'])

V = battle('J08v', 'the score in the top bar', 12900, 'bg-minutes-fight.jpg',
           dict(clock='4:12', you=2303, enemy=1160, hq=(0.86, 0.71), money='212K', rate='+5.2K/s', units='7/15'),
           [('4:23', 'You', 'built a Lynx'), ('4:19', 'Your Bison', 'destroyed a Hare'), ('4:15', 'Your Lynx', 'destroyed a Lynx'), ('4:12', 'Your Jackal', 'was destroyed')], '4 / 6')
W = battle('J08w', 'the last three minutes begin', 13360, 'bg-minutes-river.jpg',
           dict(clock='2:59', you=4170, enemy=4193, hq=(0.62, 0.55), money='96K', rate='+10.8K/s', units='6/15', late=True),
           [('3:09', 'Enemy Jackal', 'was destroyed'), ('3:04', 'You', 'built a Bison'), ('3:01', 'Your Jackal', 'was destroyed')], '5 / 6')
banner(W, 'LAST 3 MINUTES', 'Double money, and the HQs take double damage.')
X = battle('J08x', 'you take the lead', 13820, 'bg-minutes-hq.jpg',
           dict(clock='0:47', you=5312, enemy=5180, hq=(0.41, 0.22), money='38K', rate='+11.8K/s', units='8/15', late=True),
           [('0:58', 'Your Lynx', 'destroyed a Jackal'), ('0:55', 'Your Lynx', 'was destroyed'), ('0:50', 'You', 'built a Bison')], '5 / 6')
plate(X, 'YOU TAKE THE LEAD', 422, 50, BLUE)

# ---- J08y: the bar in every state, and every line
Y = new('frame', page, 'J08y · Battle · the score: every state of the bar and every line', 6468, 14280, 1010, 640, fill='#23272B')
text(Y, 'THE TOP BAR, STATE BY STATE', 24, 18, None, 22, INK, 'left', 900, 'Big Shoulders Display')
STATES = [('The start: nothing hit yet', dict(clock='10:00', you=0, enemy=0, hq=(1, 1), money='300K', rate='+4K/s', units='0/15')),
          ('You did more damage', dict(clock='4:12', you=2303, enemy=1160, hq=(0.86, 0.71), money='212K', rate='+5.2K/s', units='7/15')),
          ('They did more damage', dict(clock='3:05', you=2840, enemy=3417, hq=(0.86, 0.71), money='54K', rate='+5.4K/s', units='9/15')),
          ('The last three minutes, you are ahead', dict(clock='2:31', you=4630, enemy=4193, hq=(0.62, 0.55), money='96K', rate='+11K/s', units='8/15', late=True)),
          ('The last three minutes, they are ahead', dict(clock='1:12', you=4630, enemy=4881, hq=(0.48, 0.55), money='41K', rate='+11.8K/s', units='7/15', late=True)),
          ('The last ten seconds: the clock beats', dict(clock='0:08', you=11934, enemy=11480, hq=(0.12, 0.2), money='120K', rate='+12K/s', units='6/15', late=True, last=True))]
src = like(like(find('J08f '), 'Top row'), 'Dock/Top')
for n, (label, state) in enumerate(STATES):
    y = 62 + n * 54
    text(Y, label, 24, y + 8, None, 14, INK, 'left', 700)
    dock = copy(src, Y, 1010 - 24 - 535.4, y, f'Bar · {label}')
    one('component.detach', ids=[dock])
    put(dock, fill='#1C1F22', cornerRadius=[0, 0, 5.3, 5.3])
    bar(dock, **state)
y = 62 + 6 * 54 + 16
text(Y, 'EVERY LINE', 24, y, None, 22, INK, 'left', 900, 'Big Shoulders Display')
def line(y, when, *what):
    text(Y, when, 24, y, 260, 13.5, GREY, 'left', 700)
    for n, s in enumerate(what): text(Y, s, 300, y + n * 19, None, 13.5, INK, 'left', 400)
line(y + 38, 'At 3:00, 4 seconds')
banner(Y, 'LAST 3 MINUTES', 'Double money, and the HQs take double damage.', 535, y + 34)
line(y + 128, 'When the lead changes, 2.5 seconds')
g = plate(Y, 'YOU TAKE THE LEAD', 395, y + 114, BLUE)
plate(Y, 'KESTREL_77 TAKES THE LEAD', 395 + get(g)['width'] / 2 + 138, y + 114, WHITE)
line(y + 176, 'The opening banner', 'Destroy their HQ. After 10 minutes, most damage wins.')
line(y + 202, 'The end card, first row', 'Damage done: the same two numbers as in the bar.')
line(y + 228, 'The end card, on the clock', 'Time is up. You did more damage.  /  They did more damage.  /  The damage is equal.')
put(Y, height=y + 264)

NOTES = {
    V: "J08v · The score in the top bar, the whole battle (#356). Under each name stands all damage that player did: to units and to buildings. After 10 minutes the higher number wins. The number of whoever is ahead stands on a plate in that player's colour, so you see it without reading. The bars beside the clock stay what they are: the health of each HQ; an HQ that falls ends the battle at once. The number counts up with every hit. It also counts a hit in the fog: you learn that you hit something, not what or where (approved by the owner, 23 December 2026).",
    W: "J08w · The last three minutes begin (#356). The names make way for the scores, the clock gets a red plate, both players earn double (the mark x2 behind the money) and both HQs take double damage. The banner stands 4 seconds; who is ahead stands in the bar. The computer attacks in these minutes when it is behind.",
    X: "J08x · The lead changes in the last three minutes (#356): one line, 2.5 seconds, on both phones, with a sound and a short vibration. Never more than one line at a time, and at most one change of lead every 5 seconds; then the newest counts. Nothing to tap. Before the last three minutes only the plate moves to the other number.",
    Y: "J08y · The bar in every state and every line of #356. In the last ten seconds the clock grows a little and beats once a second.",
}
for i, label in NOTES.items(): one('annotation.add', id=i, label=label, category='custom-1')

# ---- the same rule in the words of other screens: the opening, the end card, the rules
def texts_in(i, out=None):
    out = [] if out is None else out
    n = get(i)
    if n['type'] == 'TEXT': out.append((i, n.get('characters') or n['name']))
    for k in n.get('children') or []: texts_in(k['id'], out)
    return out
shown = {'J08v': V, 'J08w': W, 'J08x': X, 'J08y': Y}
A = find('J08a ·')
for i, s in texts_in(A):
    if s == 'Destroy the enemy HQ.': put(i, characters='Destroy their HQ. After 10 minutes, most damage wins.')
shown['J08a'] = A
FULL = {'12.4K': '12431', '7.9K': '7904'}
for code in ('J09a', 'J09b', 'J09c', 'J09d', 'J09e', 'J09f', 'J09g'):
    f = find(f'{code} ·')
    changed = False
    for i, s in texts_in(f):
        to = 'Damage done' if s == 'Base damage done' else FULL.get(s) or (str(int(float(s[:-1]) * 1000) + 3) if re.fullmatch(r'\d+(\.\d+)?K', s) else None)
        if to: put(i, characters=to); changed = True
    shown[code] = f
small = next(p['id'] for p in one('page.list') if p['name'].endswith('· Small screens'))
one('page.select', id=small)
for k in kids(small):
    for i, s in texts_in(k['id']):
        if s.startswith('Your HQ stands from the start.'):
            put(i, characters='Your HQ stands from the start. Destroy the enemy HQ to win; lose yours and you lose. If 10 minutes run out first, the side that did most damage wins: units and buildings both count. In the last 3 minutes money is doubled, and the HQs take double damage.')
one('page.select', id=page)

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

for key, i in shown.items():
    png = base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data'])
    open(os.path.join(SHOTS, key + '.jpg'), 'wb').write(jpeg(png, 86))
if not args.no_prototype:
    print(one('file.exportPrototypeHtml', page=page, path=PROTO).get('warnings'))
    html = open(PROTO, encoding='utf-8').read()
    html = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
                  lambda m: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(m.group(1)), 80)).decode(), html)
    open(PROTO, 'w', encoding='utf-8').write(html)
server.stdin.close()
server.wait()
