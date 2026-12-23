#!/usr/bin/env python3
# The battle screens as the game is today (#410): no Mule, no Workshop, no cable, no repair, 10 minutes, 15 units.
#
#   python3 art/brand-v2/battle_410.py
#
# Changes, in this order: the masters on the Components page (top bar, battle log, opening words, tiles, power, hint), the example and the rules on the
# Atoms page, the words on the Small screens page, J08a and J08d to J08j, S4, the new sheet J08aa (what the corners say), the map of the journey, and the
# minutes in J06 and J07. J08k (the HQ makes a Mule) and the page HUD states (ten states of the old rules) go. J08b and J08c belong to #400, J08l and on to
# their own issues: only the masters change under them.
# Kept as a script for the reason given in condor_375.py: the journey screens live in the binary .figcraft and build.mjs would drop them. After a merge,
# take the other branch's .figcraft and run this again: every step looks for what it changes by name and skips what is already done.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
# The backgrounds are pictures of the game on Dry River (22 December 2026, 844 x 390 at 2x): two pages in a real battle on a real server, img/bg-battle-*.jpg
# and img/battle-says-*.jpg, with the explosions of #359. Rings, health bars, unit symbols and the mark NO POWER are part of those pictures.
import argparse, base64, io, json, os, re, subprocess, sys, tempfile

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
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
TMP = tempfile.mkdtemp(prefix='battle410-')

roots = sorted({HERE, os.path.dirname(FILE), SHOTS, os.path.dirname(PROTO), TMP, os.path.join(REPO, 'assets', 'ui', 'units')})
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
        sys.exit(f'{name} {str(arguments)[:300]}: {str(answer)[:600]}')
    return json.loads(result['content'][0]['text'])

def one(command, **params):
    return tool('run_command', command=command, params=params)

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'battle_410', 'version': '1'}})
tool('open_file', path=FILE)
PAGES = {p['name'].split('·')[-1].strip(): p['id'] for p in one('page.list')}
def on(name): one('page.select', id=PAGES[name]); return PAGES[name]

INK, DARK, GOLD, RED, GREY, GLASS, RIM = '#F1ECE2', '#101112', '#F5C400', '#F05A44', '#A8A296', '#1C1F22', '#50575E'
MONO, DISPLAY = 'Chivo Mono', 'Big Shoulders Display'
get = lambda i: one('node.get', id=i)
kids = lambda i: get(i).get('children') or []
named = lambda i: {k['name']: k['id'] for k in kids(i)}
def put(i, **props): one('node.set', ids=[i], props=props)
def drop(*ids): one('edit.delete', ids=list(ids))
def like(i, start): return next((k['id'] for k in kids(i) if k['name'].startswith(start)), None)
def every(i, start): return [k['id'] for k in kids(i) if k['name'].startswith(start)]
def deep(i, want):
    """Every layer under `i` for which want(node) holds, in document order."""
    out, n = [], get(i)
    if want(n): out.append(n)
    for k in n.get('children') or []: out += deep(k['id'], want)
    return out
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
def picture(i, path, mode='fill'):
    one('image.place', path=path, target=i, mode=mode)
    while len(get(i)['fills']) > 1: one('fill.remove', ids=[i], index=0)
def art(file): return os.path.join(HERE, 'img', file)
def goes(i, dest): put(i, interactions=[{'actions': [{'dest': dest, 'type': 'navigate'}], 'duration_ms': 150, 'easing': 'easeOut', 'transition': {'type': 'dissolve'}, 'trigger': {'type': 'onClick'}}] if dest else [])
def note(i, label):
    if get(i).get('annotations'): one('annotation.remove', id=i)
    one('annotation.add', id=i, label=label, category='custom-1')
def shadowed(i): put(i, effects=[{'type': 'dropShadow', 'color': {'r': 0, 'g': 0, 'b': 0, 'a': 0.95}, 'offset': [0, 1], 'radius': 3, 'spread': 0, 'visible': True, 'blend': 'normal'}])
FADE = {'type': 'radialGradient', 'stops': ['#14171AF0', '#14171ABF', '#14171A00'], 'from': [0, 1], 'to': [1, 1], 'width': [0, 0]}

# ---------------------------------------------------------------- the page of the old states
if 'HUD states' in PAGES:
    if get(PAGES['HUD states']): one('page.delete', id=PAGES.pop('HUD states'))

# ---------------------------------------------------------------- the masters
screens = PAGES['Screens']
comps = on('Components')
root = kids(comps)[0]['id']
part = lambda name: next((k['id'] for k in kids(root) if k['name'] == name), None)

top = part('Dock/Top')
words = {k['name']: k['id'] for k in kids(top) if k['type'] == 'TEXT'}
match = named(named(top)['Match'])
put(match['Clock'], characters='7:41')
put(named(top)['Match'], width=336); put(match['Name/enemy'], x=240.4); put(match['Avatar/enemy'], x=311)  # a name of ten letters touched its bar and its picture
put(words['201K'], characters='201K'); put(words['+2.5K/s'], characters='+4.4K/s'); put(words['3/8'], characters='9/15')
put(named(part('Banner'))['Goal'], characters='Destroy the enemy HQ.')

LOG = [('7:51', 'You', 'built a Bison'), ('7:48', 'Your Hare', 'was destroyed'), ('7:46', 'Your Bison', 'destroyed a Jackal'), ('7:44', 'Your HQ', 'is under attack'),
       ('7:42', 'Your Gecko', 'destroyed a Lynx')]
LOG_W = 320  # the longest line of today ("9:41 Your Wheeled extension is under attack") at 12 px
def lines(box, log):
    """The lines of battle log `box`, oldest first, as the game words them: (time, who in bold, what). A row is an auto layout: its words close up by themselves."""
    rows = named(box)
    for n in range(1, 9):
        row = rows.get(f'Line {n}')
        if row is None: continue
        put(row, visible=n <= len(log))
        if n > len(log): continue
        t, who, what = log[len(log) - n]
        for extra in every(row, 'Whom'): drop(extra)
        r = named(row)
        put(r['Time'], characters=t); put(r['Who'], characters=who); put(r['What'], characters=what)
log_set = part('Battle log')
log_open = like(log_set, 'State=Open')
put(log_open, width=LOG_W); put(log_set, width=LOG_W + 42)
for n in (6, 7, 8):  # at most five lines
    if like(log_open, f'Line {n}'): drop(like(log_open, f'Line {n}'))
put(log_open, fills=[FADE])  # the game's dark corner: without it the oldest lines are lost on sand
lines(log_open, LOG)

card = part('Island card')
for n in deep(card, lambda n: n['type'] == 'TEXT' and 'up to 15 min' in n['characters']) if card else []: put(n['id'], characters=n['characters'].replace('15 min', '10 min'))

for gone in ('Tile/Repair', 'Tile/Automatic', 'Tile/Upgrade', 'Tile/Fire', 'Tile/Rocket rack'):
    if part(gone): drop(part(gone))
put(part('Tile/Deploy'), x=440, y=526)
for k in deep(root, lambda n: n['type'] == 'COMPONENT' and n['name'] == 'Health=Repair'): drop(k['id'])
for k in kids(root):
    if k['type'] != 'TEXT': continue
    s = get(k['id'])['characters']
    for start, t in (('health bar', 'Health bar · only over a damaged unit; white at full, yellow at half, red near death'),
                     ('context tiles', 'Tiles bottom right · rest, being built, too dear, at its maximum · or Deploy, Fold'),
                     ('words ·', 'Words · one set, words on the island as the HQ alert, smaller (16 px) · tone: plain, accent, alert')):
        if s.lower().startswith(start): put(k['id'], characters=t.upper() if s.isupper() else t)
for k in deep(root, lambda n: n['type'] == 'COMPONENT' and 'Host' in n['name']): drop(k['id'])

for k in every(root, 'Dock/Power') + every(root, 'Toast/Hint') + every(root, 'Label · '): drop(k)
def bolt(parent, x, y, color): one('vector.create', path='M5.2 0 L0 7 L3.4 7 L2.4 12 L8 4.8 L4.4 4.8 Z', x=x, y=y, parent=parent, name='icon/power', props={'fill': color, 'stroke': 'none'}, select=False)
def power_master(name, x, y, s, color):
    g = new('frame', root, name, x, y, 76, 24, fill=GLASS + 'BF', cornerRadius=6, cornerStyle='chamfer')
    bolt(g, 11, 6, color)
    text(g, s, 26, 4, 44, 13.3, INK, 'center', 600, MONO, 'Used / made')
    one('component.create', ids=[g])
    return next(k['id'] for k in kids(root) if k['name'] == name)
POWER, SHORT = power_master('Dock/Power', 1140, 252, '2 / 6', GOLD), power_master('Dock/Power short', 1232, 252, '3 / 2', RED)
label = lambda s, x, y, w=340: text(root, s, x, y, w, 11, GREY, 'left', 700, name='Label · ' + s[:20])
label('POWER · USED / MADE · RED WHEN SHORT', 1140, 282)

def hint_master(x, y, s):
    g = new('frame', root, 'Toast/Hint', x, y, 300, 40, fill=GLASS + 'BF', stroke=RIM, strokeWeight=1, cornerRadius=8, cornerStyle='chamfer')
    eye = new('frame', g, 'icon/host', 6, 6, 28, 28, fill=DARK, cornerRadius=4, cornerStyle='chamfer')
    new('ellipse', eye, 'Ring', 3, 1.5, 22, 22, fill='#00000000', stroke=GOLD, strokeWeight=2.4)
    new('ellipse', eye, 'Dot', 10.6, 9.1, 6.8, 6.8, fill=GOLD)
    one('vector.create', path='M0 0 Q10 5 20 0', x=4, y=24, parent=eye, name='Base', props={'fill': 'none', 'stroke': GOLD, 'strokeWeight': 1.6}, select=False)
    text(g, s, 42, 11, None, 14, INK, 'left', 500, 'Chivo', 'Hint')
    one('component.create', ids=[g])
    return next(k['id'] for k in kids(root) if k['name'] == 'Toast/Hint')
HINT = hint_master(940, 330, 'Tap your HQ, then an extension')
label('HINT · THE HOST SPEAKS: 40 PX, LOW IN THE MIDDLE, OR UNDER THE CLOCK WHEN SOMETHING IS SELECTED THERE', 940, 376, 380)

# ---------------------------------------------------------------- the screens
page = on('Screens')
def find(start):
    ids = [k['id'] for k in kids(page) if k['name'].startswith(start)]
    assert len(ids) == 1, (start, ids)
    return ids[0]
def place(master, parent, x, y, name=None):
    i = one('instance.create', component=master, x=0, y=0)['id']
    one('node.reparent', ids=[i], parent=parent)
    put(i, x=x, y=y, **({'name': name} if name else {}))
    return i
def bar(frame, clock, money, rate, units, hq=(1, 1)):
    """The top bar of a screen: the clock, the money, the units, and what is left of both HQs (0 to 1)."""
    dock = like(like(frame, 'Top row'), 'Dock/Top')
    right = get(like(frame, 'Top row'))['width']
    m = named(named(dock)['Match'])
    t = [k['id'] for k in kids(dock) if k['type'] == 'TEXT']
    put(m['Clock'], characters=clock)
    for i, s in zip(t, (money, rate, units)): put(i, characters=s)
    w = get(m['track/you'])['width']  # an instance keeps the places of its master: a width and a layer switched off are all it may change
    put(m['fill/you'], width=max(0.1, w * hq[0]))
    put(m['lost/enemy'], visible=hq[1] < 1, width=max(0.1, w * (1 - hq[1])))
    put(dock, x=right - get(dock)['width'])
def energy(frame, s, right=832, short=False):
    for i in every(frame, 'Power'):
        if get(i)['type'] != 'TEXT': drop(i)
    i = place(SHORT if short else POWER, frame, right - 76, 38, 'Power')
    put(named(i)['Used / made'], characters=s)
def back(frame, file): picture(like(frame, 'Background'), art(file))
def hint(frame, s, y, mid=422):
    for i in every(frame, 'Toast/Hint'): drop(i)
    i = place(HINT, frame, 0, y, 'Toast/Hint')
    t = named(i)['Hint']
    put(t, characters=s)
    w = get(t)['width'] + 42 + 18
    put(i, width=w, x=mid - w / 2)
def said(frame, s, right, y, name='Selection'):
    """The words left of the dock, or in the corner itself: no panel, only the shadow."""
    for i in every(frame, name): drop(i)
    i = text(frame, s, right - 400, y, 400, 14, INK, 'right', 600, 'Chivo', name)
    shadowed(i)
    return i
def log(frame, log_lines):
    """A log of its own on this screen, detached from the master."""
    for i in every(frame, 'Battle log'): drop(i)
    i = place(log_open, frame, 0, 0, 'Battle log')
    one('component.detach', ids=[i])
    lines(i, log_lines)
    put(i, y=390 - get(i)['height'])
def wipe(frame, *starts):
    for s in starts:
        for i in every(frame, s): drop(i)
def cut_out(file):
    """The game's picture of a unit without the empty edge round it, as the tiles show it."""
    im = Image.open(os.path.join(REPO, 'assets', 'ui', 'units', file)).convert('RGBA')
    im = im.crop(im.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox())
    out = os.path.join(TMP, file)
    im.save(out)
    return out, im.width / im.height
def tile(src, dock, x, name, price, picture_file=None):
    i = copy(src, dock, x, 6, f'Tile · {name}')
    t = [k for k in kids(i) if k['type'] == 'TEXT']
    put(t[0]['id'], characters=name, name=name); put(t[1]['id'], characters=price, name=price)
    if picture_file:
        p = next(k['id'] for k in kids(like(i, 'Window')) if k['name'].startswith('Picture'))
        file, ratio = cut_out(picture_file)
        w = min(66, 37 * ratio)
        put(p, x=36 - w / 2, y=20 - w / ratio / 2, width=w, height=w / ratio, name=f'Picture · {name.capitalize()}')
        picture(p, file)
    return i

A, D, E, F, G, H, I, J = (find(f'J08{c} ') for c in 'adefghij')
MENU, END = find('J08c '), find('J09a ')

# J08a: the HQ stands, the opening words
put(A, name='J08a · Battle · the start: your HQ stands')
back(A, 'bg-battle-start.jpg')
wipe(A, 'Ground (glass)', 'DESTROY THEIR BASE', 'Take out their', 'Label ground', 'Dock/Actions', 'Start here', 'Banner')
banner = place(part('Banner'), A, 0, 104, 'Banner')
put(banner, x=422 - get(banner)['width'] / 2)
bar(A, '10:00', '300K', '+4K/s', '0/15'); energy(A, '0 / 2'); goes(A, MENU)

# J08d: a hall builds
back(D, 'bg-battle-hall.jpg')
bar(D, '9:49', '264K', '+4K/s', '1/15'); energy(D, '1 / 2'); goes(D, E)
wipe(D, 'Building:')
said(D, 'Building: Hare 75 % · Power: 1 of 2 used', 520, 342)
hare = like(like(D, 'Dock/Actions'), 'Tile · HARE')
for i in every(hare, 'Queue') + every(hare, 'Progress'): drop(i)
new('rectangle', hare, 'Progress track', 0, 0, 72, 3, fill='#00000099')
new('rectangle', hare, 'Progress', 0, 0, 54, 3, fill=GOLD)
q = new('frame', hare, 'Queue', 51, 5, 18, 13, fill=GLASS + 'E6', cornerRadius=2, cornerStyle='chamfer')
text(q, '×1', 0, 0, 18, 10.5, GOLD, 'center', 600, MONO)

# J08e: a fight, two Bisons selected
back(E, 'bg-battle-fight.jpg')
wipe(E, 'Health bar', 'Selected', 'Label ground', 'Dock/Actions', '2 Bisons')
bar(E, '7:41', '201K', '+4.4K/s', '9/15'); energy(E, '4 / 6')
said(E, '#14 #15', 838, 372)

# J08f: an attack outside the view
back(F, 'bg-battle-attack.jpg')
wipe(F, 'Health bar')
bar(F, '7:41', '96K', '+4.4K/s', '9/15', (0.79, 1)); energy(F, '4 / 6')
said(F, '#14 #15', 838, 372)

# J08g: a building without power
put(G, name='J08g · Battle · a building without power')
back(G, 'bg-battle-power.jpg')
wipe(G, 'Ground (glass)', 'NO POWER', 'The cable is cut', 'Badge', 'Label ground', 'Nearest Mule', 'Dock/Actions')
bar(G, '9:41', '275K', '+4K/s', '1/15'); energy(G, '3 / 2', short=True)
dock = copy(like(D, 'Dock/Actions'), G, 684, 312, 'Dock/Actions')
put(dock, width=160)
beetle = like(dock, 'Tile · BEETLE')
tile(beetle, dock, 6, 'LYNX', '90K', 'lynx.png'); tile(beetle, dock, 82, 'GECKO', '60K', 'laser.png')
for k in kids(dock):
    if k['name'] not in ('Tile · LYNX', 'Tile · GECKO'): drop(k['id'])
said(G, 'No power: 3 needed, 2 made', 672, 342)
hint(G, 'Power is used up: build a Plant', 83)
log(G, [('9:49', 'Your Badger', 'is started'), ('9:47', 'You', 'built a Hare'), ('9:42', 'Your Badger', 'is built'), ('9:41', 'Your Tracked extension', 'has no power')])

# J08h, J08i, J08j: the same fight behind a panel
for f in (H, I, J):
    back(f, 'bg-battle-fight.jpg')
    bar(f, '7:41', '201K', '+4.4K/s', '9/15')
    for i in every(f, 'Power'): drop(i)
    i = place(POWER, f, 756, 38, 'Power'); put(named(i)['Used / made'], characters='4 / 6')
    at = [k['id'] for k in kids(f)].index(like(f, 'Dimmed'))
    one('node.reparent', ids=[i], parent=f, index=at)

# J08b, J08c: the first seconds of a battle, so both HQs are whole; the rest of these two is #400's
for c in 'bc':
    m = named(named(like(like(find(f'J08{c} '), 'Top row'), 'Dock/Top'))['Match'])
    put(m['fill/you'], width=get(m['track/you'])['width']); put(m['lost/enemy'], visible=False)

# the log is five lines high now: on every screen that has one it stands on the bottom edge again (the Condor's and the Owl's too)
for k in kids(page):
    for i in every(k['id'], 'Battle log'):
        if get(i)['type'] == 'INSTANCE': put(i, y=get(k['id'])['height'] - get(i)['height'])

# J08k goes: the HQ makes no Mules
for k in kids(page):
    if k['name'].startswith('J08k '): drop(k['id'])

# S4: the menu of the HQ on a phone with a notch
S4 = find('Edge · Battle')
back(S4, 'bg-battle-hq.jpg')
wipe(S4, 'Label ground', 'Dock/Actions', 'Mule', 'Power 0 of 2', 'Power: 0 of 2')
src = like(MENU, 'Dock/Actions')
w = get(src)['width']
dock = copy(src, S4, 793 - w, 372 - get(src)['height'], 'Dock/Actions')
for k in kids(dock): put(k['id'], interactions=[])
hornet = like(dock, 'Tile · HORNET')  # 308K buys one: not greyed here
window = named(like(hornet, 'Window'))
put(window['Ground'], fill='#9A9C98'); put(window['Picture · Hornet'], opacity=1); one('fill.set', ids=[window['Picture · Hornet']], index=0, opacity=1)
put([k['id'] for k in kids(hornet) if k['type'] == 'TEXT'][1], fill=GOLD)
bar(S4, '9:53', '308K', '+4K/s', '0/15'); put(like(like(S4, 'Top row'), 'Dock/Top'), x=734 - get(like(like(S4, 'Top row'), 'Dock/Top'))['width'])
energy(S4, '0 / 2', 793)
said(S4, 'Power: 0 of 2 used', 793 - w - 12, 324)

# the tiles of today as masters: J08d's, in the four states
on('Components')
for old in ('Tile/Build', 'Tile/Unit'):
    if part(old): drop(part(old))
from_d = like(D, 'Dock/Actions')
states = []
for n, (state, start) in enumerate((('Rest', 'Tile · BEETLE'), ('Being built', 'Tile · HARE'), ('Too dear', 'Tile · SCORPION'), ('At its maximum', 'Tile · SCORPION'))):
    i = copy(like(from_d, start), root, 68 + 84 * n, 546, f'State={state}')
    put(i, interactions=[])
    if state == 'At its maximum':
        t = [k['id'] for k in kids(i) if k['type'] == 'TEXT']
        put(t[0], characters='UNIT'); put(t[1], characters='Max 1', fill=GREY)
    one('component.create', ids=[i])
    states.append(next(k['id'] for k in kids(root) if k['name'] == f'State={state}'))
one('component.combineVariants', ids=states)
put(next(k['id'] for k in kids(root) if k['type'] == 'COMPONENT_SET' and like(k['id'], 'State=Being built')), name='Tile/Unit')
on('Screens')

# ---------------------------------------------------------------- J08aa: what the corners say
for k in kids(page):
    if k['name'].startswith('J08aa '): drop(k['id'])
AA = new('frame', page, 'J08aa · Battle · what the corner, the hints and the lines say', 6468, 16120, 1240, 1180, fill='#23272B')
text(AA, 'BOTTOM RIGHT: WHAT IS SELECTED', 24, 18, None, 22, INK, 'left', 900, DISPLAY)
def crop(n, y, file, title, sub):
    x = 24 + n * 402
    text(AA, title, x, y, 386, 14, INK, 'left', 700)
    r = new('rectangle', AA, title, x, y + 22, 386, 176, fill=DARK)
    picture(r, art(file))
    text(AA, sub, x, y + 204, 386, 12.5, GREY, 'left', 400)
crop(0, 56, 'battle-says-several.jpg', 'Several units: their numbers', 'The numbers on their plates, at most five, then "+2". No panel.')
crop(1, 56, 'battle-says-one.jpg', 'One unit: name, number, rank', 'Its chevrons stand above the words.')
crop(2, 56, 'battle-says-packed.jpg', 'A Scorpion or a Mantis: Deploy', 'It fires only when it stands deployed.')
crop(0, 300, 'battle-says-deploying.jpg', 'Deploying', 'The tile is yellow and says Fold: a tap packs it up again.')
crop(1, 300, 'battle-says-ready.jpg', 'Deployed: it fires by itself', 'Auto · Firing, Auto · Reloading 12 s, or Waiting: targets too fast.')
x = 24 + 2 * 402
text(AA, 'The Mantis, the same tile', x, 300, 386, 14, INK, 'left', 700)
text(AA, 'Deploy to protect\nDeploying 40 %\n4 of 4 rockets\n3 of 4 rockets · next in 4 s\nFolding', x, 324, 386, 14, INK, 'left', 400)
text(AA, 'HINTS AND LINES', 24, 552, None, 22, INK, 'left', 900, DISPLAY)
crop(0, 590, 'battle-says-hint.jpg', 'A hint: low in the middle', 'The Host speaks. It goes away when you have done it.')
crop(1, 590, 'battle-says-close.jpg', 'Under the clock when a unit stands there', 'A hint never covers a unit you have selected.')
crop(2, 590, 'battle-says-rank.jpg', 'A line: words under the clock, 4 seconds', 'No panel. Only an attack has one (J08f), because you can tap it.')
text(AA, 'Every hint, in this order', 24, 838, 386, 14, INK, 'left', 700)
text(AA, 'Tap your HQ, then an extension\nTap your extension to buy a unit\nPower is used up: build a Plant\nTap one of your tanks to select it\nTap the ground to send it there\nTap an enemy to attack it\nYou can only hit what you can see\nHills slow you down\nDestroy the enemy HQ to win\nDouble tap a tank: its kind. Double tap ground: let go', 24, 862, 390, 13.5, INK, 'left', 400)
text(AA, 'When it matters', 426, 838, 386, 14, INK, 'left', 700)
text(AA, 'No route there (red edge)\nToo close: Viper cannot fire inside 15 m\nA Scorpion alone never fires: it sees 30 m, hits nothing nearer than 25 m\nA Viper fires after 5 s standing still, then hides: park it where Bisons come', 426, 862, 380, 13.5, INK, 'left', 400)
text(AA, 'Every line under the clock', 828, 838, 386, 14, INK, 'left', 700)
text(AA, 'YOUR HQ IS UNDER ATTACK (J08f)\nYOUR BADGER IS UNDER ATTACK\nWHEELED EXTENSION READY\nTRACKED EXTENSION READY\nBISON #15 REACHED RANK 1\nONE MINUTE LEFT', 828, 862, 386, 13.5, INK, 'left', 400)
put(AA, height=1066)

NOTES = {
    A: "J08a · The start. Your HQ stands and the camera is on it. For 3 seconds the words say who plays and what to do; then the first hint comes: 'Tap your HQ, then an extension' (J08aa). A tap on the HQ opens its menu (J08c). The two bars beside the clock are the health of both HQs. Top right, under the money: the power your buildings use and what you make.",
    D: "J08d · A wheeled extension selected. Only the units of your own loadout that it makes; the tracked ones come from the tracked extension. They stand in the order of your loadout bar, left to right (#386). The same tiles as J08c: name above price, the tile grows with a long name. Tapping a tile adds one to the queue, up to 5; holding it removes one. The one being built is ringed in yellow, a thin bar along its top shows how far it is, and the mark at its corner counts the queue. A price in red = not enough money yet. At a unit's maximum the tile is grey and says why ('Max 1') in place of the price. Left of the dock the extension's line: what it builds, and the power.",
    E: "J08e · The middle of a battle. Drag a box or use the box control (top left) to select, tap the ground to drive, tap an enemy to attack. Yellow rings = selected; bars = health, only over a damaged unit; blue is yours. The corner at the bottom right says who is selected (J08aa): the numbers on their plates, or the name, number and rank of one unit. Only a Scorpion and a Mantis have a button there: Deploy. Nothing is repaired. Seen from 100 m wide and more (the battle starts at 130 m) every unit has a small symbol of its kind just above it, in its side's colour (#260, #364; fading in from 80 m); on by default. Battle log (#342): 12 px on a dark corner, at most five lines, so it never climbs over your own units; each stays 12 seconds; it can be turned off in the settings.",
    F: "J08f · An attack outside your view: the alert shows 4 seconds, with a sound and a short vibration. Tap it and the camera goes there. At most one alert every 10 seconds per building. The same alert serves every building ('Your Badger is under attack').",
    G: "J08g · More power used than made: the building that was finished last stops first. The plate top right turns red, over that building stands NO POWER, it builds nothing and a turret does not fire. Selected, its line says how much is missing ('No power: 3 needed, 2 made'). The hint names the way out: build a Plant. A Plant that falls does the same. There are no cables (#294).",
    AA: "J08aa · What the battle says in words, besides the screens: bottom right who is selected and what it can do, the hints of the Host, and the lines under the clock. Pictures of the game of 22 December 2026, with the new explosions (#359). It replaces the page HUD states, which showed the rules of the island.",
}
for i, s in NOTES.items(): note(i, s)
for k in kids(page):  # the minutes, wherever a screen or its note still says 15
    n = get(k['id'])
    for a in n.get('annotations') or []:
        s = re.sub(r'after 15 minutes', 'after 10 minutes', a['label'])
        if s != a['label']: note(k['id'], s)
    if n['type'] == 'TEXT' and 'UP TO 15 MIN' in n['characters']: put(k['id'], characters=n['characters'].replace('15 MIN', '10 MIN'))
more = []
for start in ('J06 ', 'J07 '):
    for n in deep(find(start), lambda n: n['type'] == 'TEXT' and re.search('up to 15 min', n['characters'], re.I)):
        put(n['id'], characters=re.sub('15( min)', r'10\1', n['characters'], flags=re.I)); more.append(start.strip())
for n in deep(find('J04j '), lambda n: n['type'] == 'TEXT' and 'Mules' in n['characters']):  # the game's own words since #294 (src/journey/data/advice.js)
    s = n['characters'].replace(' Fast enough to hunt Mules.', '').replace('go for Mules, Beetles', 'go for Beetles')
    put(n['id'], characters=s); more.append('J04j')

# ---------------------------------------------------------------- the map of the journey: the battle's column again
def export(i, scale): return base64.b64decode(one('file.export', ids=[i], format='png', scale=scale)['data'])
def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()
flow = find('Flow ·')
m = {k['name']: k['id'] for k in kids(flow)}
order = [(c, find(f'J08{c} ')) for c in 'abcdefghij']
says = dict(a='The start: your HQ stands', b='Placing a building', c='HQ selected: what it can build', d='An extension selected: its units', e='Fighting, units selected', f='Your HQ is under attack',
            g='A building without power', h='Settings', i='Leave, are you sure', j='Connection lost')
top_y = get(m['Screen · J08a'])['y']
captions = [k for k in (get(j['id']) for j in kids(flow) if j['type'] == 'TEXT') if 1600 < k['x'] < 1830 and k['y'] > top_y]
for k in captions: drop(k['id'])
if 'Screen · J08k' in m: drop(m['Screen · J08k'])
for n, (c, i) in enumerate(order):
    y = top_y + 140 * n
    r = m[f'Screen · J08{c}']
    put(r, y=y)
    p = os.path.join(TMP, f'map-{c}.jpg')
    open(p, 'wb').write(jpeg(export(i, 0.75), 84))
    picture(r, p)
    text(flow, f'J08{c}', 1608, y + 102, None, 11, GOLD, 'left', 700)
    text(flow, says[c], 1642, y + 102, 181, 11, INK, 'left', 400)
lowest = max(get(k['id'])['y'] + get(k['id'])['height'] for k in kids(flow))
put(flow, height=lowest + 34)

# ---------------------------------------------------------------- the example, the icons and the rules on the Atoms page
atoms = on('Atoms')
for n in deep(atoms, lambda n: n['type'] == 'TEXT'):
    s = n['characters']
    for old, now in ((r'^14:59$', '9:59'), (r'^( *)3/8$', r'\g<1>9/15'), ('Buy tile 86 × 66', 'Buy tile 72 × 66, wider with a long name'), ('REPAIR · AUTO · FOLD', 'DEPLOY · FOLD'), (r'^Destroy the enemy\. Every hit counts, on tanks and on buildings\.$', 'Destroy the enemy HQ to win; lose yours and you lose.')):
        if re.search(old, s): put(n['id'], characters=re.sub(old, now, s))
    if s.lower().startswith('in use ·'): put(n['id'], characters=re.sub('the hud states and screens place', lambda m: 'THE SCREENS PLACE' if m.group(0).isupper() else 'the screens place', s, flags=re.I))
    if s.startswith('1. The island is the screen.'):
        t = s.replace('Bottom right shows build tiles when a building is selected and actions when units are selected; never both, nothing when nothing is selected.',
                      'Bottom right shows build tiles for a building, and in words who is selected for units, with a button only for what can deploy (J08aa).')
        t = t.replace('a new piece goes on both, and the game wins when they differ.', 'the design leads: change it here first, then the game (#409).')
        put(n['id'], characters=t)
use = next((n['id'] for n in deep(atoms, lambda n: n['name'] == 'On the island')), None)
if use:
    d = like(use, 'Dock/Actions (units selected)')
    for i in every(d, 'Tile/Repair') + every(d, 'Tile/Automatic') + every(d, 'Tile/Fire'): drop(i)
    for i in every(d, 'Tile/Deploy'): put(i, x=6)
    put(d, width=64)
    d = like(use, 'Dock/Build')
    for k in kids(d): drop(k['id'])
    x = get(d)['x'] + get(d)['width']
    masters = named(part('Tile/Unit'))
    put(d, width=312, height=78, x=x - 312, y=480 - 78)
    for n, state in enumerate(('Rest', 'Being built', 'Too dear', 'At its maximum')): place(masters[f'State={state}'], d, 6 + 76 * n, 6)
    say = like(use, 'Building: Bison')
    if say: put(say, x=x - 312 - 12 - get(say)['width'])
    dock, box = like(use, 'Dock/Top'), like(use, 'Battle log')
    put(dock, x=1504 - get(dock)['width']); put(box, y=480 - get(box)['height'])
sheet = kids(atoms)[0]['id']
moved = False
for icon in ('repair', 'auto'):
    i = like(sheet, f'icon/{icon}')
    if i is None: continue
    n = get(i)
    drop(i, *[k['id'] for k in kids(sheet) if k['type'] == 'TEXT' and abs(get(k['id'])['y'] - n['y'] - 40) < 14 and abs(get(k['id'])['x'] - n['x']) < 30 and get(k['id'])['characters'] == icon])
    moved = True
if moved:
    row = [get(k['id']) for k in kids(sheet)]
    row = [k for k in row if 2725 < k['y'] < 2790 and k['x'] > 900]
    for k in row: put(k['id'], x=k['x'] - 144)

# ---------------------------------------------------------------- the words of How to play on the Small screens page: the game's own
small = on('Small screens')
WORDS = [('Destroy the enemy. Every hit counts', 'Your HQ stands from the start. Destroy the enemy HQ to win; lose yours and you lose. If 10 minutes run out first, the side whose HQ took more damage loses.'),
         ('Tap your HQ to buy units', 'Tap your HQ to place buildings and extensions. Tap an extension to buy units. Buildings need power: build a Plant.'),
         ('Wrecks and scrap are worth money', 'After a battle you earn rank points and parts for the damage you did. Leaving a battle is a defeat.')]
for n in deep(small, lambda n: n['type'] == 'TEXT'):
    for start, s in WORDS:
        if n['characters'].startswith(start): put(n['id'], characters=s)

on('Screens')
tool('save_file', path=FILE)

# ---------------------------------------------------------------- the pictures
OUT = [(f'J08{c}', i) for c, i in zip('adefghij', (A, D, E, F, G, H, I, J))] + [('J08aa', AA), ('S4', S4)] + [(k, find(k + ' ')) for k in sorted(set(more))]
for key, i in OUT:
    open(os.path.join(SHOTS, key + '.jpg'), 'wb').write(jpeg(export(i, 1.5 if key == 'J08aa' else 2), 86))
gone = os.path.join(SHOTS, 'J08k.jpg')
if os.path.exists(gone): os.remove(gone)
if not args.no_prototype:
    print(one('file.exportPrototypeHtml', page=page, path=PROTO).get('warnings'))
    html = open(PROTO, encoding='utf-8').read()
    html = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
                  lambda m: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(m.group(1)), 80)).decode(), html)
    open(PROTO, 'w', encoding='utf-8').write(html)
server.stdin.close()
server.wait()
