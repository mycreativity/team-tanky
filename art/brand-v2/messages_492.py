#!/usr/bin/env python3
# One family of messages (#492), look A, dark glass: the boards J12a and J12b, the notices J03j, J03l and J03n, the word J03m, the sign J03k, and
# "No connection" on the name screen, the loadout, the look and the profile (J02d, J04u, J05af, J05ag).
#
#   python3 art/brand-v2/messages_492.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# Copied from .claude/skills/figcraft-design/template.py. Runs after switches_480.py, whose J03j and J03k it changes.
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
OWN = {'J12a': 'J12a · Messages · the five kinds', 'J12b': 'J12b · Messages · no connection, outside the hangar',
       'J03l': 'J03l · Hangar · no connection', 'J03m': 'J03m · Hangar · an answer to a tap', 'J03n': 'J03n · Hangar · the longest message, on 667 x 375',
       'J02d': 'J02d · First run · your name, no connection', 'J04u': 'J04u · Loadout · no connection', 'J05af': 'J05af · Look · no connection', 'J05ag': 'J05ag · Profile · no connection'}
TMP = 'tmp · #492'                             # screens that are only photographed for the board
for k in kids(page):                           # what an earlier run made goes first, so a second run makes no doubles
    if k['name'] in OWN.values() or k['name'].startswith(TMP): drop(k['id'])

BONE, DIM, QUIET, YELLOW, RED = '#F1ECE2', '#A8A296', '#B9B4A8', '#F5C400', '#E5483B'
GLASS = '#14171AB3'                            # look A, dark glass: the owner's choice of 24 December 2026

def like(i, start):
    """The one layer directly in `i` whose name begins with `start`."""
    ids = [k['id'] for k in kids(i) if k['name'].startswith(start)]
    assert len(ids) == 1, (start, ids)
    return ids[0]
def clear(i, *starts): drop(*[k['id'] for k in kids(i) if k['name'].startswith(starts)])
def para(parent, name, s, x, y, w, size=14, color=BONE, weight=500):
    return new('text', parent, name, x, y, w, text=s, fontFamily='Chivo', fontWeight=weight, fontSize=size, fill=color, textAutoResize='height')
def head(parent, s, x, y, size=22, color=BONE):
    return new('text', parent, s, x, y, text=s, fontFamily='Big Shoulders Display', fontWeight=900, fontSize=size, fill=color)
def picture(i, path):
    one('image.place', path=path, target=i, mode='fill')
    while len(get(i)['fills']) > 1: one('fill.remove', ids=[i], index=0)

TONIGHT = 'Tonight at 22:00 the game is closed for ten minutes.'
LONGEST = 'Tonight at 22:00 the game is closed for ten minutes. A battle that runs is played to its end. See you all back in a bit.'
assert len(LONGEST) == 120, len(LONGEST)
LOST = 'No connection. Trying again…'                # the words of today (panels.js STRIP_TEXT)

# ---- the masters on the Components page: every notice and every word on a screen is an instance of one of these
comps = next(p['id'] for p in one('page.list') if p['name'].endswith('· Components'))
def on(p): one('page.select', id=p)
on(comps)
root = kids(comps)[0]['id']
MASTER = {}
def master(name, x, y, s, icon, cross):
    f = new('frame', root, name, x, y, 200, 31, fill=GLASS, cornerRadius=6, cornerStyle='chamfer', clip=False)
    if icon == 'horn': new('vector', f, 'Horn', 11, 9, path='M0 4V8.600H2.600L4 12.500H6.300L5.300 8.600H6L12 12V.600L6 4ZM13.300 4.300C14.400 5 14.400 7.600 13.300 8.300Z', fill=YELLOW, stroke='none')
    new('ellipse', f, 'Dot', 12, 11, 8, 8, fill=YELLOW)
    new('text', f, 'Text', 33, 7, text=s, fontFamily='Chivo', fontWeight=500, fontSize=13, lineHeight=18, fill=BONE)
    if cross: new('vector', f, 'Close (tap 44 x 44)', 180, 11, path='M0 0L8 8M8 0L0 8', strokes=[QUIET], fills=[], strokeWeight=1.5)
    put(f, layout='horizontal', gap=9, padding=[6, 11, 7, 11], crossAlign='center', sizingH='hug', sizingV='hug')
    if cross: put(like(f, 'Dot'), visible=False)
    one('component.create', ids=[f])
    MASTER[name] = like(root, name)
def masters():
    clear(root, 'Toast/Notice', 'Toast/Word', 'Label · NOTICE')
    master('Toast/Notice', 960, 962, TONIGHT, 'horn', True)
    master('Toast/Word', 960, 1002, 'Kestrel_77 has been challenged.', None, False)
    words(root, 'Label · NOTICE AND WORD', 'NOTICE · WORD · DARK GLASS, AS WIDE AS THEIR WORDS · A RED DOT WHEN IT IS WRONG (J12a)', 960, 1044, 11, DIM, 400)
masters()
on(page)

def lay(parent, kind, s, name, right=None, cx=None, x=None, y=None, bottom=None, maxw=490, tone=None, cross=True):
    """An instance with its own words, on as few lines as `maxw` allows and then as narrow as that number of lines can be."""
    i = one('instance.create', component=MASTER[kind], x=0, y=0, parent=parent)
    i = i.get('id') or i['ids'][0]
    part = {k['name']: k['id'] for k in kids(i)}
    put(i, name=name)
    if tone:
        put(part['Dot'], visible=True, fill=tone)
        if 'Horn' in part: put(part['Horn'], visible=False)
    if not cross: put(part['Close (tap 44 x 44)'], visible=False)
    t = part['Text']; put(t, characters=s)
    around = get(i)['width'] - get(t)['width']
    if get(i)['width'] > maxw:
        lo, hi = (maxw - around) / 2, maxw - around
        put(t, textAutoResize='height', width=hi); h = get(t)['height']
        while hi - lo > 2:
            mid = (lo + hi) / 2; put(t, width=mid)
            lo, hi = (mid, hi) if get(t)['height'] > h else (lo, mid)
        put(t, width=round(hi + .5))
        if get(i)['type'] == 'INSTANCE': put(i, crossAlign='center')
    n = get(i); w, h = n['width'], n['height']
    put(i, x=round(right - w if right is not None else cx - w / 2 if cx is not None else x), y=round(y if y is not None else bottom - h))
    return i
def notice(f, s, name='Notice', **at): return lay(f, 'Toast/Notice', s, name, **at)
def lost(f, s='No connection', **at): return lay(f, 'Toast/Notice', s, 'Notice · no connection', tone=RED, cross=False, **at)
def word(f, s, refused=False, **at): return lay(f, 'Toast/Word', s, 'Word', tone=RED if refused else None, **at)

def closed(f):
    """The sign on Into battle while the game is closed: the same glass, on the grey button without its words."""
    bay = like(f, 'Button/Battle'); n = get(bay)
    put(kid(f, 'Wall lamp (battle ready)'), visible=False); put(bay, opacity=.35)
    for q in kids(bay): put(q['id'], visible=False)
    b = new('frame', f, 'Closed', 0, 0, 178, 46, fill='#14171AD9', cornerRadius=6, cornerStyle='chamfer', clip=False)
    a = words(b, 'Title', 'Closed for a moment', 0, 6, 14); c = words(b, 'Text', 'Open again at about 22:15', 0, 25, 12, QUIET, 500)
    put(a, x=(178 - get(a)['width']) / 2); put(c, x=(178 - get(c)['width']) / 2)
    put(b, x=round(n['x'] + 137 - 89), y=round(n['y'] + 13))

# ---- the hangar. J03j and J03k are frames of switches_480.py, changed in place
j = find('J03j ')
clear(j, 'Message', 'Notice')
notice(j, TONIGHT, right=834, y=98)
note(j, 'J03j · The message to players (#480), as a notice (#492): dark glass, as wide as its words, 6 px under the name plate and in line with its right side; a small horn and a small cross (8 px, tap area 44 x 44). At most 120 characters: two lines on 844 x 390, three on 667 x 375. In the hangar only, from and until a time. The cross takes it away and that message does not come back. No battle, search or purchase waits for it. While the connection is gone J03l stands in its place, and it comes back after. Look chosen by the owner on 24 December 2026.')

k = find('J03k ')
clear(k, 'Closed')
closed(k)
note(k, 'J03k · The owner closed the game while the player is in the hangar (#480). The sign stands on the button it is about, in the glass of the notices (#492); the button is grey and without its words. Into battle cannot be tapped and a search stops; loadout, look and friends still work. When it opens the button is back by itself.')

l = copy('J03b · Hub', OWN['J03l'])
lost(l, LOST, right=834, y=98)
for n in ('Button/Battle', 'Button/Loadout', 'Button/Look'): put(like(l, n), opacity=.5)
put(kid(l, 'Wall lamp (battle ready)'), visible=False)
note(l, 'J03l · The connection is gone while the player is in the hangar (#492): the notice with a red dot and without a cross, because it goes away by itself. In place of the strip that lay over the name plate. Buttons that need the server are grey; a tap on one says so (a word with a red dot). Under maintenance: Back in a moment. We are working on the game. The other screens: J12b. During a battle: J08j.')

m = copy('J03b · Hub', OWN['J03m'])
word(m, 'Kestrel_77 has been challenged.', cx=422, bottom=296)
note(m, 'J03m · A word (#492): the short answer to a tap, or news that asks nothing. The same glass, low in the middle, just over the buttons. It goes by itself; a new one takes the place of the old one. Never something to tap. When it did not work the dot is red.')

s = copy('J03b · Hub', OWN['J03n'])
put(s, width=667, height=375)
for q in kids(s):
    if q['name'].startswith(('Hangar (the live hall)', 'Shade', 'Rank figure', 'Button/Menu', 'Button/Friends')): continue
    n = get(q['id'])
    put(q['id'], x=n['x'] - (177 if n['x'] > 250 else 0), y=n['y'] - (15 if n['y'] > 200 else 0))
put(like(s, 'Hangar (the live hall)'), x=-110)
notice(s, LONGEST, right=657, y=98, maxw=421)
closed(s)
word(s, 'You and Kestrel_77 are friends.', cx=333, bottom=281)
note(s, 'J03n · The smallest screen, with the longest message (120 characters, three lines), the closed sign and a word at once (#492). They never touch.')

# ---- no connection on the other screens: only the two words, in the one place of the head that is free on every phone
d = copy('J02a ', OWN['J02d'])
lost(d, right=830, y=15)
note(d, 'J02d · No connection while the name is chosen (#492): at the right of the head, over Next, which is grey until it is back. The strip of today stands at the foot here, under the phone keyboard.')
put(like(d, 'Button · NEXT'), opacity=.5)
u = copy('J04d ', OWN['J04u'])
clear(u, 'Needs:', 'First unit:')
lost(u, x=194, y=13)
note(u, 'J04u · No connection in the loadout (#492): in the place of the two lines about the first battle, which come back with the connection. On 667 x 375 there is no other free place in the head.')
v = copy('J05b ', OWN['J05af'])
lost(v, right=484, y=50)
note(v, 'J05af · No connection while the look is chosen (#492): against the panel, under the line of the title, over the hall. The same on every phone. The unit page has it there too.')
w = copy('J05d ', OWN['J05ag'])
lost(w, cx=103, y=348)
note(w, 'J05ag · No connection on the profile (#492): its head has no free place (the name can be 16 letters), so it stands at the foot of the figure.')

# ---- the boards
def shoot(i): return Image.open(io.BytesIO(base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data']))).convert('RGB')
def board(code, w, h, y):
    x = max(b['x'] + b['width'] for b in (get(q['id'])['absoluteBounds'] for q in kids(page))) + 120
    return new('frame', page, OWN[code], x, y, w, h, fill='#23272B')
def paste(b, name, img, x, y, w, h):
    path = os.path.join(SHOTS, '.board-492.jpg'); img.resize((round(w * 2), round(h * 2)), Image.LANCZOS).save(path, quality=88)
    r = new('rectangle', b, 'Picture · ' + name, x, y, w, h); picture(r, path); os.remove(path)
t2 = copy('J03b · Hub', TMP + ' refused'); word(t2, 'That did not work. Try again.', refused=True, cx=422, bottom=296)
shots = {'stop': shoot(find('J00d ')), 'window': shoot(find('J11c ')), 'notice': shoot(j), 'lost': shoot(l), 'word': shoot(m), 'refused': shoot(t2), 'closed': shoot(k), 'attack': shoot(find('J08f '))}
drop(t2)
for n in ('hint', 'rank'): shots[n] = Image.open(os.path.join(IMG, f'battle-says-{n}.jpg')).convert('RGB')

b = board('J12a', 1240, 1180, 3560)
head(b, 'FIVE KINDS OF MESSAGES', 24, 18, 26)
para(b, 'Lead', 'The first kind that fits is the right one: can the game not go on, does it need an answer, does it last, is it an answer to a tap, is it the battle?', 24, 52, 1192, 14, DIM, 400)
W, H = 386, 178
def cell(col, y, n, title, shot, lines_, crop=None):
    x = 24 + col * 402
    d = new('frame', b, f'Number {n} · {title}', x, y + 1, 22, 22, fill=YELLOW, cornerRadius=5, cornerStyle='chamfer')
    c = words(d, 'n', str(n), 0, 2, 14, '#101112'); put(c, x=round((22 - get(c)['width']) / 2))
    head(b, title, x + 30, y, 20)
    paste(b, title, shots[shot].crop(crop) if crop else shots[shot], x, y + 32, W, H)
    para(b, 'Text · ' + title, lines_, x, y + 32 + H + 8, W, 13, '#C9C3B6', 400)
part = lambda x, y, w=560: (x * 2, y * 2, (x + w) * 2, y * 2 + round(w * H / W) * 2)
cell(0, 88, 1, 'STOP', 'stop', 'The game cannot go on: no connection at the start, closed, too old. The whole screen, one button. Until it is over.')
cell(1, 88, 2, 'WINDOW', 'window', 'You have to answer, or it is worth stopping for: a question, a reward, your parts are back, the connection lost in a battle. In the middle, the rest dark. Until you tap; a lost connection goes by itself.')
cell(2, 88, 3, 'NOTICE', 'notice', 'Something to know that lasts. Never in a battle. Under the name plate, as wide as its words. Our message: until the cross.', part(284, 0))
cell(0, 384, 3, 'NOTICE · NO CONNECTION', 'lost', 'The same glass, a red dot, no cross: it goes when the connection is back. On the other screens only “No connection” (J12b).', part(284, 0))
cell(1, 384, 4, 'WORD', 'word', 'The answer to a tap, or news that asks nothing. Low in the middle, over the buttons. 4 seconds, 6 when it is longer than 50 characters. Never a button.', part(142, 128))
cell(2, 384, 4, 'WORD · IT DID NOT WORK', 'refused', 'The same, with a red dot. The words say why.', part(142, 128))
cell(0, 664, 4, 'WORD · IN A BATTLE', 'hint', 'The hints and refusals.')
cell(1, 664, 5, 'BATTLE LINE', 'rank', 'Something happened in the battle. Under the clock, 4 seconds.')
cell(2, 664, 5, 'BATTLE LINE · ATTACK', 'attack', 'Your base is hit where you do not look. A tap goes there. 4 seconds.', part(142, 0))
head(b, 'WHEN TWO WANT TO SHOW', 24, 930, 20)
para(b, 'Order', '1. A stop hides everything.\n2. A window: a notice stays behind it in the dark, a word waits until it is closed.\n3. One notice at a time: no connection, then the app update, then our message.\n4. A notice and a word may show together: one at the top, one low.\n5. A new word takes the place of the old one.\n6. In a battle: never a notice.', 24, 960, 580, 14, BONE, 400)
head(b, 'NOT A MESSAGE: A SIGN ON THE THING ITSELF', 636, 930, 20)
paste(b, 'sign', shots['closed'].crop((446 * 2, 296 * 2, 844 * 2, 390 * 2)), 636, 962, 240, 56.7)
para(b, 'Sign', 'NEW, OFF, a lock, a number, closed. It stands on the button or the tile it is about, as long as it is true.', 892, 962, 324, 13, '#C9C3B6', 400)
head(b, 'WHAT GOES', 636, 1036, 20)
para(b, 'Goes', 'The dark bar with the yellow edge, the strip over the name plate, the flat toast, and the three round pills of the old game: the app update becomes a notice, a new version a stop, “Lighter ground” a word without a button.', 636, 1064, 580, 14, BONE, 400)
note(b, 'J12a · Not a screen: every message the player can see, in five kinds (#492). Issue #492 lists where each one is in the code and which kind it becomes. Look A, dark glass, chosen by the owner on 24 December 2026.')

c = board('J12b', 1240, 900, 4880)
head(c, 'NO CONNECTION, OUTSIDE THE HANGAR', 24, 18, 26)
para(c, 'Lead', 'Only the two words and the red dot, 127 x 31 px, in the one place of the head that is free on every phone. Row 1: 844 x 390 (J02d, J04u, J05af, J05ag). Rows 2 and 3: tried on the screens of the running game.', 24, 52, 1192, 14, DIM, 400)
for n, (title, frame, file, says) in enumerate((('NAME', d, 'name', 'At the right, over Next.'), ('LOADOUT', u, 'loadout', 'In the place of the two lines.'), ('LOOK, UNIT PAGE', v, 'look', 'Against the panel, under the title.'), ('PROFILE', w, 'profile', 'At the foot of the figure.'))):
    x = 24 + n * 302
    head(c, title, x, 92, 18); para(c, 'Where · ' + title, says, x, 116, 286, 13, '#C9C3B6', 400)
    paste(c, title + ' 844', shoot(frame), x, 142, 286, 132)
    for r, (z, yy) in enumerate((('667', 306), ('notch', 494))):
        im = Image.open(os.path.join(IMG, f'messages-{file}-{z}.jpg'))
        paste(c, f'{title} {z}', im, x, yy, 286, round(286 * im.height / im.width))
words(c, 'Row 667', '667 x 375', 24, 284, 13, YELLOW); words(c, 'Row notch', 'A PHONE WITH A NOTCH, 852 x 393', 24, 474, 13, YELLOW)
para(c, 'Others', 'Friends, Tour of Duty and the settings: beside the title, 12 px to its right; in the settings over the dark part. The words of a tap on a grey button: “No connection. This needs the server.”', 24, 644, 1192, 14, BONE, 400)
put(c, height=700)
note(c, 'J12b · Not a screen: where “No connection” stands on every screen but the hangar (#492).')

shown = {'J12a': b, 'J12b': c, 'J03j': j, 'J03k': k, 'J03l': l, 'J03m': m, 'J03n': s, 'J02d': d, 'J04u': u, 'J05af': v, 'J05ag': w}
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
