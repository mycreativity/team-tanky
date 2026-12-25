#!/usr/bin/env python3
# The guided first battle (#520): J08ba to J08bm, J07i, J09i and J05at.
#
#   python3 art/brand-v2/guide_520.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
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
OWN = {
    'J08ba': 'J08ba · Battle · first battle: tap your HQ',
    'J08bb': 'J08bb · Battle · first battle: pick a building',
    'J08bc': 'J08bc · Battle · first battle: look around',
    'J08bd': 'J08bd · Battle · first battle: the first enemy',
    'J08be': 'J08be · Battle · first battle: the enemy HQ',
    'J08bf': 'J08bf · Battle · first battle on 667 x 375, a build bar open',
    'J08bg': 'J08bg · Battle · first battle: the banner',
    'J08bh': 'J08bh · Battle · first battle: put it down',
    'J08bi': 'J08bi · Battle · first battle: buy two Jackals',
    'J08bj': 'J08bj · Battle · first battle: select them',
    'J08bk': 'J08bk · Battle · first battle: drive',
    'J08bl': 'J08bl · Battle · first battle: the target is off the screen',
    'J08bm': 'J08bm · Battle · first battle: skip, are you sure',
    'J07i': 'J07i · Loading · first battle: you against Training',
    'J09i': 'J09i · End · first battle won',
    'J05at': 'J05at · Settings · How to play, with the first battle again',
}
for name in OWN.values():                      # what an earlier run made goes first, so a second run makes no doubles
    drop(*[k['id'] for k in kids(page) if k['name'] == name])

GOLD, PALE, STEPS, ROW = '#F5C400', '#F1ECE2', 8, 25100

def at(start, code, x, banner=False):
    """A copy of a screen, at (x, ROW)."""
    f = copy(start, OWN[code])
    one('node.set', ids=[f], props={'x': x, 'y': ROW})
    for k in kids(f):
        if (k['name'] == 'Banner' and not banner) or k['name'].startswith(('Strike', 'Word')): drop(k['id'])
    return f

def field(f, picture):
    data = base64.b64encode(open(os.path.join(IMG, picture + '.jpg'), 'rb').read()).decode()
    one('image.replace', ids=[kid(f, 'Background')], data=data)

def bar(f, money, units):
    """The words of the top bar: against 'Training', without a face and without a clock (nothing runs out here)."""
    top = kid(kid(f, 'Top row'), 'Dock/Top')
    match = kid(top, 'Match')
    drop(kid(match, 'Avatar/enemy'), kid(match, 'Emote mark (tap your portrait)'))
    put(kid(match, 'Name/enemy'), characters='Training')
    put(kid(match, 'Clock'), characters='VS')
    put(kid(top, '201K'), characters=money)
    put(kid(top, '3/8'), characters=units)

def power(f, text): put(kid(kid(f, 'Power'), 'Used / made'), characters=text)

def shade(i): one('effect.add', ids=[i], effect={'type': 'dropShadow', 'color': '#000000d9', 'offset': [0, 0], 'radius': 4, 'spread': 0, 'visible': True, 'blend': 'normal', 'showBehind': False})

def guide(f, step, title, line):
    """What to do now: one thing, why, and how far the lesson is."""
    g = new('frame', f, 'Guide', 72, 44, 290, 62, fill='#1C1F22E6', cornerRadius=6, cornerStyle='chamfer')
    new('text', g, 'Title', 12, 5, text=title.upper(), fontFamily='Big Shoulders Display', fontWeight=800, fontSize=22, letterSpacing='3%', fill=PALE)
    words(g, 'Line', line, 12, 33, 13, PALE, 500)
    for n in range(STEPS):
        new('rectangle', g, f'Step {n + 1}', 12 + n * 33.6, 54, 30, 3, fill=GOLD if n < step else '#FFFFFF33')

def skip(f, w):
    s = new('frame', f, 'Button/Skip', w - 88, 68, 76, 44, fill='#1C1F22E6', cornerRadius=6, cornerStyle='chamfer')
    new('text', s, 'Label', 0, 14, 76, 16, text='SKIP', fontFamily='Chivo', fontWeight=700, fontSize=13, letterSpacing='6%', fill=PALE, textAlign='center')

def arrow(f, x, y, turn='down'):
    """The one mark of the lesson: a yellow arrow whose tip is at (x, y)."""
    path = {'down': 'M0 0H34L17 22Z', 'left': 'M22 0V34L0 17Z', 'up': 'M0 22H34L17 0Z'}[turn]
    v = one('vector.create', path=path, parent=f, name='Arrow · tap here', x=0, y=0, props={'fill': GOLD, 'stroke': '#101112', 'strokeWeight': 1.5}, select=False)['id']
    put(v, **({'x': x - 17, 'y': y - 22} if turn == 'down' else {'x': x - 17, 'y': y} if turn == 'up' else {'x': x, 'y': y - 17}))
    shade(v)

def wheeled_only(f):
    """The first loadout has units on wheels only: no TRACKED tile (as J08ak)."""
    d = kid(f, 'Dock/Actions')
    drop(kid(d, 'Tile · TRACKED'))
    for name in ('PLANT', 'BADGER', 'HORNET'):
        i = kid(d, 'Tile · ' + name)
        put(i, x=get(i)['x'] - 76, opacity=0.45) # not yet
    put(kid(kid(d, 'Tile · HORNET'), '200K'), fill=GOLD)
    g = get(d)
    put(d, x=g['x'] + 76, width=g['width'] - 76)
    return get(d)['x']

X = 6468
ba = at('J08a ', 'J08ba', X); field(ba, 'guide-start'); bar(ba, '300K', '0/15')
guide(ba, 1, 'Tap your HQ', 'You build everything from here.'); skip(ba, 844); arrow(ba, 422, 156)
note(ba, 'J08ba · The first battle of a new player (#520): Into battle opens it by itself, once. For 3 seconds the banner says YOUR FIRST BATTLE · Destroy their HQ, we show you how. '
     'Then eight steps, one at a time. The panel says what to do and why; the yellow arrow points at the thing to tap and moves up and down. A step goes on only when it is done. '
     'Skip asks once, then the hangar; the next Into battle finds an opponent as always. The opponent is called Training and has no face: it is never shown as a person. There is no clock: nothing runs out.')

bb = at('J08c ', 'J08bb', X + 964); bar(bb, '300K', '0/15')
left = wheeled_only(bb)
guide(bb, 2, 'Tap Wheeled', 'This building makes your units.'); skip(bb, 844); arrow(bb, left + 42, 306)
line = next(k['id'] for k in kids(bb) if k['name'].startswith('Power:')); put(line, x=get(line)['x'] + 20)
note(bb, 'J08bb · Step 2 of 8. The arrow stands over the tile. The other tiles are dim: only this one can be tapped now. Step 3 is Build, on the bar of J08b, with the arrow over BUILD: the outline is already at a good spot.')

bc = at('J08a ', 'J08bc', X + 1928); field(bc, 'guide-start'); bar(bc, '240K', '0/15')
guide(bc, 4, 'Drag to look around', 'Use two fingers to zoom.'); skip(bc, 844)
y = 300
for d, x in (('M14 0V24L0 12Z', 352), ('M0 0V24L14 12Z', 478)):
    v = one('vector.create', path=d, parent=bc, name='Way', x=0, y=0, props={'fill': GOLD, 'stroke': 'none'}, select=False)['id']; put(v, x=x, y=y - 12); shade(v)
shade(new('rectangle', bc, 'Trail', 370, y - 1.5, 104, 3, fill=GOLD))
shade(new('ellipse', bc, 'Finger', 400, y - 22, 44, 44, fill='#F1ECE255', stroke=PALE, strokeWeight=2))
note(bc, 'J08bc · Step 4 of 8, while the building goes up (6 s): no waiting. The finger moves from side to side. Done after a drag of a third of the screen; the zoom is said, not asked. The camera then goes back to the new building. '
     'Then step 5: tap the new building, then JACKAL, twice (arrow on the building, then on the tile of J08d; the other tiles are dim). Step 6: double tap a Jackal to select both, then tap the ground at the arrow.')

bd = at('J08a ', 'J08bd', X + 2892); field(bd, 'guide-hare'); bar(bd, '160K', '2/15'); power(bd, '1 / 2')
guide(bd, 7, 'Tap the enemy Hare', 'Your Jackals drive up and attack it.'); skip(bd, 844); arrow(bd, 416, 62)
note(bd, 'J08bd · Step 7 of 8. The directed moment: as soon as the two Jackals arrive, one enemy Hare drives up the road. It shoots, but cannot destroy a Jackal. The arrow follows it. With nothing selected the panel first says: Double tap a Jackal. The step is done when the Hare is destroyed, also when the Jackals did it by themselves.')

be = at('J08a ', 'J08be', X + 3856); field(be, 'guide-hq'); bar(be, '330K', '2/15'); power(be, '1 / 2')
guide(be, 8, 'Tap the enemy HQ', 'Destroy it and you win.'); skip(be, 844); arrow(be, 482, 124, 'left')
note(be, 'J08be · Step 8 of 8. After the Hare the camera flies to the enemy HQ once and back; when the HQ is off the screen the arrow stands at the edge and a tap on it goes there. Where the bar leaves no room above, the arrow stands beside. '
     'This HQ has less health and does not shoot; it falls with the big blast of every HQ. Then J09a, the rewards (J10c: Gunner, with the Lynx and the Desert camo), and the hangar.')

bf = at('J08q ', 'J08bf', X + 4820); bar(bf, '300K', '0/15')
left = wheeled_only(bf)
guide(bf, 2, 'Tap Wheeled', 'This building makes your units.'); skip(bf, 667); arrow(bf, left + 42, 291)
note(bf, 'J08bf · The smallest screen, 667 x 375: the panel, Skip, the arrow and the open bar stay clear of each other.')

# The steps between, the way in and the way out.
bg = at('J08a ', 'J08bg', X + 5784, banner=True); field(bg, 'guide-start'); bar(bg, '300K', '0/15')
b = kid(bg, 'Banner'); put(kid(b, 'Players'), characters='Your first battle'); put(kid(b, 'Goal'), characters='Destroy their HQ. We show you how.')
skip(bg, 844)
note(bg, 'J08bg · The start of the first battle, 3 seconds: the banner of every battle with other words. Then the panel of step 1 (J08ba). Skip is there from the first moment.')

bh = at('J08b ', 'J08bh', X + 6748); bar(bh, '300K', '0/15')
guide(bh, 3, 'Tap Build', 'This is a good spot.'); skip(bh, 844)
d = get(kid(bh, 'Dock/Actions')); arrow(bh, d['x'] + 186, d['y'] - 8)
note(bh, 'J08bh · Step 3 of 8. The outline already stands on a good spot; the player may still move or turn it. Cancel goes back to step 2.')

bi = at('J08d ', 'J08bi', X + 7712); bar(bi, '240K', '0/15'); power(bi, '0 / 2')
d = kid(bi, 'Dock/Actions'); drop(kid(d, 'Tile · SCORPION'))
for name in ('HARE', 'BEETLE'): put(kid(d, 'Tile · ' + name), opacity=0.45)
plain, hare = get(kid(d, 'Tile · BEETLE')), kid(d, 'Tile · HARE')   # nothing is being built yet
put(hare, stroke=plain['strokes'][0]['color'] if plain.get('strokes') else 'none', strokeWeight=plain.get('strokeWeight', 1))
drop(*[k['id'] for k in kids(hare) if k['name'] in ('Progress track', 'Progress', 'Queue')])
g = get(d); put(d, x=g['x'] + 76, width=g['width'] - 76)
put(kid(bi, 'Selection'), characters='Power: 0 of 2 used')
guide(bi, 5, 'Buy two Jackals', 'Tap Jackal twice.'); skip(bi, 844); arrow(bi, g['x'] + 76 + 194, g['y'] - 6)
note(bi, 'J08bi · Step 5 of 8. The camera is back on the building. First the arrow stands on the building ("Tap the new building, then Jackal."); once it is selected the panel says "Tap Jackal twice." and the arrow stands over the tile. Hare and Beetle are dim. Done when two Jackals are ordered; step 6 begins when both are outside.')

bj = at('J08a ', 'J08bj', X + 8676); field(bj, 'guide-jackals'); bar(bj, '60K', '2/15'); power(bj, '1 / 2')
guide(bj, 6, 'Double tap a Jackal', 'That selects both.'); skip(bj, 844); arrow(bj, 454, 142)
note(bj, 'J08bj · Step 6 of 8, first half. The arrow stands over one of the two. Selected in another way (the box at the top left) counts too.')

bk = at('J08a ', 'J08bk', X + 9640); field(bk, 'guide-selected'); bar(bk, '75K', '2/15'); power(bk, '1 / 2')
guide(bk, 6, 'Tap the ground', 'They drive there.'); skip(bk, 844); arrow(bk, 432, 92)
note(bk, 'J08bk · Step 6 of 8, second half: the arrow stands on the road ahead. Any spot is right. After the first order to drive the Hare comes (J08bd).')

bl = at('J08a ', 'J08bl', X + 10604); field(bl, 'guide-edge'); bar(bl, '330K', '2/15'); power(bl, '1 / 2')
guide(bl, 8, 'Tap the enemy HQ', 'Tap the arrow to go there.'); skip(bl, 844); arrow(bl, 452, 42, 'up')
note(bl, 'J08bl · A target that is off the screen: the arrow stands at the edge, points the way, and a tap on it takes the camera there. The line says so. Here step 8; the same in every step. The arrow keeps clear of the panel, Skip and the bar.')

bm = at('J08i ', 'J08bm', X + 11568); field(bm, 'guide-start'); bar(bm, '300K', '0/15'); drop(kid(bm, 'Battle log')); power(bm, '0 / 2')
q = kid(bm, 'Dialog · LEAVE THE BATTLE?'); put(q, name='Dialog · SKIP THE FIRST BATTLE?')
put(kid(q, 'LEAVE THE BATTLE?'), characters='SKIP THE FIRST BATTLE?')
put(next(k['id'] for k in kids(q) if k['name'].startswith('You lose this')), characters='You can play it again from How to play.')
for old, text in (('Button · STAY → J08e', 'PLAY ON'), ('Button · LEAVE → J09b', 'SKIP')):
    i = kid(q, old); put(i, name='Button · ' + text, interactions=[]); put(next(k['id'] for k in kids(i) if k['name'] != 'Plate'), characters=text)
note(bm, 'J08bm · Skip, and Leave in the menu, ask this. Play on closes it. Skip goes to the hangar without an end card: no defeat and no rewards. It does not come back by itself; How to play has the row "Play the first battle again".')

v = at('J07 ', 'J07i', X + 12532)
figures = [k['id'] for k in kids(v) if k['name'] == 'Figure · Commander']
you, them = sorted(figures, key=lambda i: get(i)['x'])
one('image.replace', ids=[you], data=base64.b64encode(open(os.path.join(IMG, 'rookie-final.png'), 'rb').read()).decode()); put(you, name='Figure · Rookie')
drop(them, kid(v, 'Insignia · them'), kid(v, 'Rank · them'), kid(v, 'Score · between you'))
put(kid(v, 'Battle line'), characters='DRY RIVER · YOUR FIRST BATTLE')
put(kid(v, 'Rank · you'), characters='Rookie'); put(kid(v, 'Name · them'), characters='TRAINING')
i = kid(v, 'Name · them'); put(i, x=694 - get(i)['width'], y=get(i)['y'] + 7)
i = kid(v, 'Battle line'); put(i, x=422 - get(i)['width'] / 2)
i = kid(v, 'Tip · 1'); put(i, characters='Destroy their HQ. We show you how.'); put(i, x=422 - get(i)['width'] / 2); drop(kid(v, 'Tip · 2'))
note(v, 'J07i · The versus screen of the first battle: you against Training, without a figure, a rank, an insignia or a score on the other side. No search and no horn before it. It goes when the level is loaded.')

w = at('J09a ', 'J09i', X + 13496)
drop(kid(w, 'Emotes · choice'))
c = kid(w, 'End card')
drop(kid(c, 'Score · between you'), kid(c, 'Button · REMATCH'), kid(c, 'Avatar · Marine'), kid(c, 'Kestrel_77'), kid(c, '7.9K'))
put(kid(c, 'BATTLE RESULT · AFTER 11:42'), characters='YOUR FIRST BATTLE · AFTER 3:42')
put(next(k['id'] for k in kids(c) if k['name'].startswith('Their HQ')), characters='Their HQ is gone. Now you know how it works.')
for k in kids(c):                              # one column: Training has no numbers
    if k['name'] in ('You', '12.4K', '12', '7') or k['name'].startswith('Avatar ·'):
        if k['name'] in ('12', '7') and get(k['id'])['x'] > 300: drop(k['id']); continue
        put(k['id'], x=get(k['id'])['x'] + 88)
for name, text in (('12.4K', '1640'), ('12', '1'), ('7', '0')): put(kid(c, name), characters=text)
one('image.replace', ids=[kid(c, 'Avatar · Commander')], data=base64.b64encode(open(os.path.join(IMG, 'rookie-avatar-l.jpg'), 'rb').read()).decode())
i = kid(c, 'Button · CONTINUE'); put(i, x=24 + (372 - get(i)['width']) / 2)
note(w, 'J09i · The end of the first battle: the card of J09a with your own numbers only. No score, no Rematch, no emotes. Continue goes to the rewards (J10c: Gunner, with the Lynx and the Desert camo), and then the hangar. Played again from How to play: the same card, then the hangar at once.')

t = at('J08a ', 'J05at', X + 14460); field(t, 'guide-howto')      # the real sheet of the game, with room for the row
drop(*[k['id'] for k in kids(t) if k['name'] != 'Background'])
row = new('frame', t, 'Button · PLAY THE FIRST BATTLE AGAIN', 13, 109, 818, 48, fill='#1C1F22', stroke='#50575E', strokeWeight=1, cornerRadius=6, cornerStyle='chamfer')
words(row, 'Label', 'Play the first battle again', 12, 15, 14, PALE, 700)
new('text', row, 'Value', 706, 15, 100, 18, text='Start', fontFamily='Chivo', fontWeight=700, fontSize=14, fill=GOLD, textAlign='right')
note(t, 'J05at · How to play, opened from the hangar: one row above the cards starts the guided first battle again, for everybody and as often as they like, without rewards. Opened in a battle the row is not there. #516 gives it its final place.')

shown = {'J05at': t, 'J08ba': ba, 'J08bb': bb, 'J08bc': bc, 'J08bd': bd, 'J08be': be, 'J08bf': bf, 'J08bg': bg, 'J08bh': bh, 'J08bi': bi, 'J08bj': bj, 'J08bk': bk, 'J08bl': bl, 'J08bm': bm, 'J07i': v, 'J09i': w}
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
