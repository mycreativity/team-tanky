#!/usr/bin/env python3
# Emotes (#503): a mark on your own portrait in every battle, new J08av, J08aw, J08ax, J08ay, J09h, J05as, J05ar, J10x and J10y; the choice on J09a to J09e; a row in J03e and J08h.
#
#   python3 art/brand-v2/emotes_503.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# Copied from .claude/skills/figcraft-design/template.py. The emotes are the stills of the game (assets/ui/emotes) and img/emotes-steps.jpg, rendered from src/ui/emotes.js.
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
OWN = {'J08av': 'J08av · Battle · emotes: the choice', 'J08aw': 'J08aw · Battle · emotes: what both players see', 'J08ax': 'J08ax · Battle · emotes on 667 x 375',
       'J08ay': 'J08ay · Battle · the four emotes, step by step', 'J09h': 'J09h · End · emotes, the buttons count down',
       'J05as': 'J05as · Tour of Duty · a tap on an emote', 'J05ar': 'J05ar · Tour of Duty · the emotes on the road', 'J10x': 'J10x · Rewards · an emote earned', 'J10y': 'J10y · Rewards · emotes, for who was past their stops'}
for name in OWN.values():                      # what an earlier run made goes first, so a second run makes no doubles
    drop(*[k['id'] for k in kids(page) if k['name'] == name])

BONE, DIM, YELLOW, GREEN = '#F1ECE2', '#A8A296', '#F5C400', '#5FD38A'
EMOTES = [('salute', 'Salute'), ('locked', 'Locked on'), ('crushed', 'Crushed'), ('skull', 'Iron skull')]
REPO = os.path.dirname(os.path.dirname(HERE))
def like(i, start):
    """The one layer directly in `i` whose name begins with `start`."""
    ids = [k['id'] for k in kids(i) if k['name'].startswith(start)]
    assert len(ids) == 1, (start, ids)
    return ids[0]
def clear(i, *starts): drop(*[k['id'] for k in kids(i) if k['name'].startswith(starts)])
def para(parent, name, s, x, y, w, size=14, color=BONE, weight=400, align='left'):
    return new('text', parent, name, x, y, w, text=s, fontFamily='Chivo', fontWeight=weight, fontSize=size, fill=color, textAutoResize='height', textAlign=align)
def head(parent, name, s, x, y, size=22, color=BONE):
    return new('text', parent, name, x, y, text=s, fontFamily='Big Shoulders Display', fontWeight=900, fontSize=size, fill=color)
def picture(i, path, mode='fill'):
    one('image.place', path=path, target=i, mode=mode)
    while len(get(i)['fills']) > 1: one('fill.remove', ids=[i], index=0)
def emote(parent, id, x, y, size, name=None):
    """An emote's still, `size` px square."""
    path = os.path.join(SHOTS, '.emote-503.png')
    Image.open(os.path.join(REPO, 'assets', 'ui', 'emotes', id + '.webp')).save(path)
    r = new('rectangle', parent, name or f'Emote · {id}', x, y, size, size)
    picture(r, path); os.remove(path)
    return r
def lock(parent, x, y):
    new('ellipse', parent, 'Locked', x, y, 18, 18, fill='#0B0E12')
    new('rectangle', parent, 'Lock', x + 5, y + 8, 8, 6, fill=BONE, cornerRadius=1)
    new('ellipse', parent, 'Lock', x + 6, y + 4, 6, 7, fill='#0B0E1200', stroke=BONE, strokeWeight=1.5)
def tile(parent, id, x, y, size=44, locked=False):
    t = new('frame', parent, f'Emote choice · {id}', x, y, size, size, fill='#2A323C', stroke='#56616E', strokeWeight=1, cornerRadius=6, clip=True)
    e = emote(t, id, -5, -5, size + 10)
    if locked: put(e, opacity=.3); lock(t, size - 20, 2)
    return t
def glass(parent, name, x, y, w, h):
    return new('frame', parent, name, x, y, w, h, fill='#14181DE6', stroke='#56616E', strokeWeight=1, cornerRadius=8)
def grid(parent, right, top, ids, least):
    """The choice in a battle: two by two, under your portrait, its right side in line with it."""
    cols = min(2, len(ids)); w = 4 + cols * 48; h = 4 + -(-len(ids) // 2) * 48
    g = glass(parent, 'Emotes · choice', max(least, right - w), top, w, h)
    for n, id in enumerate(ids): tile(g, id, 4 + n % 2 * 48, 4 + n // 2 * 48)
    return g
def strip(parent, x, y, owned=('salute', 'locked', 'crushed', 'skull')):
    g = glass(parent, 'Emotes · choice', x, y, 196, 52)
    for n, (id, _) in enumerate(EMOTES): tile(g, id, 4 + n * 48, 4, locked=id not in owned)
    return g

# ---- the mark on your own portrait: in the component, and in the bars that are no instance of it
def mark(match):
    a = [k for k in kids(match) if k['name'].startswith('Avatar') and k['x'] < 20]
    if len(a) != 1 or a[0]['type'] == 'INSTANCE': return print('no portrait for the mark in', match)
    clear(match, 'Emote mark')
    m = new('frame', match, 'Emote mark (tap your portrait)', a[0]['x'] + a[0]['width'] - 7, a[0]['y'] + a[0]['height'] - 9, 11, 10, fill='#00000000', clip=False)
    new('polygon', m, 'Tail', 2, 5, 5, 5, fill=BONE, rotation=180)
    new('rectangle', m, 'Bubble', 0, 0, 11, 8, fill=BONE, stroke='#14181D', strokeWeight=1, cornerRadius=2.5)
    for n in range(3): new('ellipse', m, 'Dot', 2.2 + n * 2.6, 3.3, 1.5, 1.5, fill='#14181D')
def bars(i, depth):
    for k in kids(i):
        if k['name'] == 'Match' and k['type'] == 'FRAME': mark(k['id'])
        elif k['type'] == 'FRAME' and depth: bars(k['id'], depth - 1)
comps = next(p['id'] for p in one('page.list') if p['name'].endswith('· Components'))
one('page.select', id=comps)
mark(kid(like(kids(comps)[0]['id'], 'Dock/Top'), 'Match'))
one('page.select', id=page)
for k in kids(page):
    if k['name'].startswith('J08'): bars(k['id'], 2)

# ---- the battle: the choice, and what both see
f = copy('J08e · Battle', OWN['J08av'])
grid(f, 336, 36, [e for e, _ in EMOTES], 64)
note(f, 'J08av · A tap on your own portrait (it and your name, 44 px high) opens the emotes you have, two by two under it: 44 px each. Only what is yours; one you do not have is on the Tour of Duty, not here. It closes after a choice, a tap beside it or 4 seconds. The small mark on the portrait says it can be tapped; there is no new button on the map. For 4 seconds after an emote the mark is grey and the portrait does nothing. No portrait in a battle against yourself or in a replay: then no mark.')
f = copy('J08e · Battle', OWN['J08aw'])
emote(f, 'locked', 336 - 84, 36, 84, 'Emote · yours'); emote(f, 'skull', 608, 36, 84, 'Emote · theirs')
note(f, 'J08aw · Both players see both, each on his own side: yours under your portrait at the left, theirs under their portrait at the right. 84 px, nothing behind it, 2.4 seconds: it hits within 0.3 seconds, holds and is gone. It plays outside the lines under the clock, so it covers no message; taps go through it to the field. While the banner of the last three minutes stands (J08w) it plays under that; while the opening banner stands it is 64 px, so the names stay free. With reduced motion a still, for as long. One emote per player per 4 seconds; the server counts. With "Opponent\'s emotes" off (J08h) theirs is not shown and not heard.')
f = copy('J08aj ', OWN['J08ax'])
clear(f, 'Range', 'Blast', 'Route', 'Target', 'Handle', 'Strike', 'Hint', 'Dock/Actions')
grid(f, 147, 36, [e for e, _ in EMOTES], 64); emote(f, 'crushed', 419, 36, 84, 'Emote · theirs')
note(f, 'J08ax · The same on the smallest phone. The choice keeps right of the box button; an emote stays within the screen and left of the power plate.')

# ---- the board: every emote at eight moments
spots = [get(k['id'])['absoluteBounds'] for k in kids(page)]
at = find('J08e · Battle'); s = get(at)['absoluteBounds']
f = one('node.create', type='frame', parent=page, name=OWN['J08ay'], x=max(b['x'] + b['width'] for b in spots) + 120, y=s['y'], width=984, height=512, props={'fill': '#14181D'}, select=False)['id']
r = new('rectangle', f, 'Steps', 160, 48, 800, 400)
picture(r, os.path.join(IMG, 'emotes-steps.jpg'))
for n, t in enumerate(['0.08 s', '0.18 s', '0.3 s', '0.7 s', '1.1 s', '1.5 s', '1.95 s', '2.2 s']): words(f, 'Time', t, 160 + n * 100 + 30, 24, size=12, color=DIM, weight=400)
for n, (id, name) in enumerate(EMOTES):
    head(f, name, name.upper(), 24, 66 + n * 100, 24)
    para(f, 'Says', ['A gun comes up and fires one blank. Respect.', 'A tank turns its gun on you; the bore burns red.', 'Tracks flatten a wreck. That went well.', 'A steel skull, eyes on fire, the jaw drops.'][n], 24, 96 + n * 100, 124, 12, DIM)
para(f, 'Foot', 'Worn steel, fire and smoke; no faces that laugh, no words. Each reads on bright sand and on dark ground at 84 px, hits within 0.3 seconds and is gone after 2.4. One short heavy sound each.', 160, 462, 800, 13, DIM)
note(f, 'J08ay · The four emotes. 1 Salute, from the start. 2 Locked on. 3 Crushed. 4 Iron skull. Layers cut from one generated sheet per emote (art/emotes), moved, turned, scaled and faded only.')

# ---- the end: the choice beside the card, on every end screen where they may still be there
for c in ('J09a ', 'J09b ', 'J09c ', 'J09d ', 'J09e '):
    e = find(c); clear(e, 'Emotes · choice'); strip(e, 456, 317, ('salute', 'locked', 'crushed'))
f = copy('J09a ', OWN['J09h'])
clear(f, 'Emote · ')
for b, s in (('Button · REMATCH', 'REMATCH  3'), ('Button · CONTINUE', 'CONTINUE  3')):
    b = like(like(f, 'End card'), b); put(b, opacity=.6); put(next(k['id'] for k in kids(b) if k['type'] == 'TEXT'), characters=s)
emote(f, 'crushed', 28 + 292 - 42, 16 + 6, 84, 'Emote · yours'); emote(f, 'salute', 28 + 380 - 42, 16 + 6, 84, 'Emote · theirs')
note(f, 'J09h · The first 3 seconds after a battle: Rematch and Continue count 3, 2, 1 and then work, so an emote can be sent and seen. It never happens twice for one battle, and not when the opponent is gone (J09f, J09g): then both work at once. The moment they leave during the count, it stops. Your emotes stand right of the card for as long as they are there; one you do not have yet has a lock, and a tap on it says where on your Tour of Duty it is. An emote plays above the portrait of who sent it, over nothing you must read.')

# ---- the setting
def switch(sheet, after, y):
    clear(sheet, 'Row · Opponent')
    src = like(sheet, 'Row · Battle log')
    new_ = one('edit.duplicate', ids=[src], dx=0, dy=0, map=True)['map'][str(src)]
    put(new_, name="Row · Opponent's emotes", y=y)
    put(next(k['id'] for k in kids(new_) if k['type'] == 'TEXT'), characters="Opponent's emotes")
for c in ('J08h ', 'J03e '):
    sheet = like(find(c), 'Settings sheet'); log = get(like(sheet, 'Row · Battle log'))['y']
    switch(sheet, 'Row · Battle log', log + 44)
    put(like(sheet, 'Row · Show hints'), y=log + 88)
    if c == 'J08h ': put(like(sheet, 'Button · LEAVE'), y=log + 140)
note(find('J08h '), "J08h · Settings in a battle. Since #503 \"Opponent's emotes\" (on): off, and their emotes are not shown and not heard; you can still send yours. Kept on this device.")

# ---- the road: a tap on an emote, and the three stops
f = copy('J05q ', OWN['J05as'])
d = like(f, 'The stop'); put(like(d, 'Pattern'), name='Window · emote', fill='#1B2129')
emote(d, 'skull', 47, 37, 200)
put(like(d, 'ON YOUR TOUR'), characters='ON YOUR TOUR AT 4 100 RP'); put(like(d, 'SHADOW'), characters='IRON SKULL'); put(like(d, 'CAMO'), characters='EMOTE')
put(next(k['id'] for k in kids(d) if k['name'].startswith('Shown on')), characters='Tap your portrait in a battle to send it. You both see it.')
b = like(d, 'Button · SHOW'); put(b, name='Button · PLAY IT', interactions=[]); put(kids(b)[0]['id'], characters='PLAY IT')
note(f, 'J05as · A tap on an emote on the road, yours or not yet: the picture stands still; it plays once when this opens and again with "Play it", with its sound. Not yet yours: the RP to go instead of "Yours".')

spots = [get(k['id'])['absoluteBounds'] for k in kids(page)]; s = get(find('J05q '))['absoluteBounds']
f = one('node.create', type='frame', parent=page, name=OWN['J05ar'], x=max(b['x'] + b['width'] for b in spots) + 120, y=s['y'], width=844, height=300, props={'fill': '#14181D'}, select=False)['id']
head(f, 'Title', 'THE EMOTES ON THE TOUR OF DUTY', 24, 16, 26)
para(f, 'Text', 'Salute is everybody\'s from the start. The other three have a stop of their own, between the stops that were there; nothing moved.', 24, 50, 790, 13, DIM)
new('rectangle', f, 'Rail', 0, 219, 844, 10, fill='#3A434E')
for n, (id, name, rp, near, state) in enumerate([('locked', 'Locked on', '130', 'after Corporal', 'yours'), ('crushed', 'Crushed', '1 150', 'after Marine', 'next'), ('skull', 'Iron skull', '4 100', 'before Ace', 'far')]):
    x = 140 + n * 242
    new('rectangle', f, 'Post', x + 37, 190, 6, 32, fill='#56616E')
    t = new('frame', f, f'Stop {rp} · {id}', x, 114, 80, 76, fill='#2A323C', stroke={'yours': GREEN, 'next': YELLOW, 'far': '#56616E'}[state], strokeWeight=2, cornerRadius=8)
    emote(t, id, 6, 4, 68)
    if state == 'far': lock(t, 58, 4)
    if state == 'yours': new('ellipse', t, 'Yours', 56, 4, 20, 20, fill='#14532D', stroke=GREEN, strokeWeight=1.5); words(t, 'Tick', '✓', 61, 5, 12, GREEN)
    new('ellipse', f, 'Bolt', x + 31, 215, 18, 18, fill='#14181D', stroke='#56616E', strokeWeight=2)
    words(f, 'Points', rp, x, 240, 13, BONE); para(f, 'Name', f'{name} · emote, {near}', x, 256, 210, 12, DIM)
note(f, 'J05ar · Where the emotes stand. The first is early (a few battles), the second in the long stretch before Commander, the third near Ace, so there is always one to look at. Who is past a stop already has it, and reads it once (J10x).')

# ---- the reward
f = copy('J10e ', OWN['J10x'])
r = like(f, 'Rewards'); t = like(r, 'Stop · 250'); clear(t, 'coin', '+250'); emote(t, 'locked', 9, 5, 62)
put(like(r, '250 parts'), characters='Locked on')
note(f, 'J10x · An emote earned in a battle: a stop like every other. A player who was past the stop when emotes came reads it once in the hangar: J10y.')

f = copy('J10f ', OWN['J10y'])
put(like(f, 'You destroyed') if any(k['name'].startswith('You destroyed') for k in kids(f)) else next(k['id'] for k in kids(f) if k['type'] == 'TEXT' and round(k['y']) == 96), characters='New: emotes. Tap your portrait in a battle to send one.')
put(like(f, 'DEED DONE'), characters='COMMANDER · RANK 7 OF 15')
b = like(f, 'What you passed'); drop(*[k['id'] for k in kids(b)])
for n, (id, name) in enumerate([('locked', 'Locked on emote'), ('crushed', 'Crushed emote')]):
    emote(b, id, 134 + n * 194, 10, 134); para(b, name, name, 111 + n * 194, 148, 180, 12, BONE, align='center')
note(f, 'J10y · Once, for who was past the stops of the emotes when they came: J10f with only what is new. Without parts and insignia the pictures take the whole panel, and the line says how an emote is sent. See your tour opens the road.')

shown = {c: find(n) for c, n in OWN.items()}  # code -> frame: the pictures to write, also of changed screens of others
shown.update({c: find(c + ' ') for c in ('J08e', 'J08h', 'J03e', 'J09a', 'J09b', 'J09c', 'J09d', 'J09e')})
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
