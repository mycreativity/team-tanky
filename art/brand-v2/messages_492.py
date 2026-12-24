#!/usr/bin/env python3
# One family of messages (#492): the board J12a, the notices J03j, J03l and J03n, the word J03m and the sign J03k.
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
OWN = {'J12a': 'J12a · Messages · the five kinds', 'J03l': 'J03l · Hangar · no connection', 'J03m': 'J03m · Hangar · an answer to a tap',
       'J03n': 'J03n · Hangar · the longest message, on 667 x 375'}
TMP = 'tmp · #492'                             # screens that are only photographed for the board
for k in kids(page):                           # what an earlier run made goes first, so a second run makes no doubles
    if k['name'] in OWN.values() or k['name'].startswith(TMP): drop(k['id'])

BONE, DIM, YELLOW, RED = '#F1ECE2', '#A8A296', '#F5C400', '#E5483B'
STEEL = [{'type': 'linearGradient', 'stops': ['#3A444D', '#1D2328'], 'from': [0.5, 0], 'to': [0.5, 1]}]   # the window's own (J03f, J11c)
SHADOW = [{'type': 'dropShadow', 'color': '#000000cc', 'offset': [0, 3], 'radius': 6, 'spread': 0, 'visible': True, 'blend': 'normal', 'showBehind': False}]

def like(i, start):
    """The one layer directly in `i` whose name begins with `start`."""
    ids = [k['id'] for k in kids(i) if k['name'].startswith(start)]
    assert len(ids) == 1, (start, ids)
    return ids[0]
def clear(i, *starts):
    drop(*[k['id'] for k in kids(i) if k['name'].startswith(starts)])
def para(parent, name, s, x, y, w, size=14, color=BONE, weight=500):
    return new('text', parent, name, x, y, w, text=s, fontFamily='Chivo', fontWeight=weight, fontSize=size, fill=color, textAutoResize='height')
def head(parent, s, x, y, size=22, color=BONE):
    return new('text', parent, s, x, y, text=s, fontFamily='Big Shoulders Display', fontWeight=900, fontSize=size, fill=color)
def picture(i, path):
    one('image.place', path=path, target=i, mode='fill')
    while len(get(i)['fills']) > 1: one('fill.remove', ids=[i], index=0)

HORN = 'M0 6V13H4L6 19H9.500L8 13H9L18 18V1L9 6ZM20 6.500C21.600 7.500 21.600 11.500 20 12.500Z'
def steel(parent, name, x, y, w, h):
    """A sheet of the steel every window is made of, with a bolt in each corner."""
    p = new('frame', parent, name, x, y, w, h, fills=STEEL, stroke='#75808A', strokeWeight=1.5, strokeAlign='inside', cornerRadius=8, cornerStyle='chamfer', effects=SHADOW, clip=False)
    for bx in (6, w - 10):
        for by in (6, h - 10): new('ellipse', p, 'Bolt', bx, by, 4, 4, fill='#8B949C')
    return p

def notice(parent, s, x, y, w, kind='message', hang=()):
    """3 · A notice: the steel sheet that hangs on two straps from what is above it. kind 'message': a horn and a cross; 'lost': the red lamp, no cross. `hang`: (x, top) of the straps: each begins on the plate it hangs from."""
    left, right = 48, 52 if kind == 'message' else 20
    p = steel(parent, 'Notice · ' + kind, x, y, w, 52)
    t = para(p, 'Text', s, left, 0, w - left - right)
    th = get(t)['height']
    h = max(52, round(th + 22))
    put(p, height=h); put(t, y=round((h - th) / 2))
    for n, b in enumerate(k['id'] for k in kids(p) if k['name'] == 'Bolt'): put(b, y=6 if n % 2 == 0 else h - 10)
    if kind == 'message':
        new('vector', p, 'Icon · from us', 16, round((h - 19) / 2), path=HORN, fill=YELLOW, stroke='none')
        new('vector', p, 'Close (44 x 44)', w - 34, h / 2 - 7, path='M0 0L14 14M14 0L0 14', strokes=[BONE], fills=[], strokeWeight=3)
    else:
        new('ellipse', p, 'Lamp', 20, h / 2 - 6, 12, 12, fill=RED, effects=[{'type': 'dropShadow', 'color': '#e5483bcc', 'offset': [0, 0], 'radius': 8, 'spread': 1, 'visible': True, 'blend': 'normal', 'showBehind': True}])
    for sx, top in hang:
        long = y + 11 - top
        r = new('rectangle', parent, 'Notice · strap', sx, top, 11, long)
        path = os.path.join(SHOTS, '.strap-492.png')
        strap(long).save(path); picture(r, path); os.remove(path)
    return p, h

def word(parent, s, cx, bottom, refused=False):
    """4 · A word: the bubble of the battle's hints (Toast/Hint), as wide as its words."""
    b = new('frame', parent, 'Word', 0, bottom - 40, 300, 40, fill='#1C1F22E6', stroke=RED if refused else '#50575E', strokeWeight=1.5 if refused else 1, strokeAlign='inside', cornerRadius=8, cornerStyle='chamfer')
    i = new('frame', b, 'icon/host', 6, 6, 28, 28, fill='#101112', cornerRadius=4, cornerStyle='chamfer')
    new('ellipse', i, 'Ring', 3, 1.5, 22, 22, fills=[], stroke=YELLOW, strokeWeight=2, strokeAlign='inside')
    new('ellipse', i, 'Dot', 10.6, 9.1, 6.8, 6.8, fill=YELLOW)
    new('rectangle', i, 'Base', 7, 24.5, 14, 2, fill=YELLOW)
    t = new('text', b, 'Text', 42, 11, text=s, fontFamily='Chivo', fontWeight=500, fontSize=14, fill=BONE)
    w = round(get(t)['width']) + 58
    put(b, width=w, x=round(cx - w / 2))
    return b

def closed(f, bay_x, bay_y):
    """The sign on Into battle while the game is closed: the same steel."""
    put(kid(f, 'Wall lamp (battle ready)'), visible=False); put(kid(f, 'Button/Battle'), opacity=0.35)
    p = steel(f, 'Closed', bay_x, bay_y, 264, 56)
    head(p, 'CLOSED FOR A MOMENT', 18, 7, 20)
    words(p, 'Text', 'Open again at about 22:15.', 18, 32, 13, '#C9C3B6', 500)

# the strap of the plates (part-strap.png), turned to hang
def strap(long):
    """11 px wide and `long` px: the ends with their bolts as they are, only the middle is stretched."""
    a = Image.open(os.path.join(IMG, 'part-strap.png')).rotate(90, expand=True)
    a = a.resize((55, round(a.height * 55 / a.width)), Image.LANCZOS)
    end, H = min(50, a.height // 2 - 2, long * 5 // 2 - 2), long * 5
    out = Image.new('RGBA', (55, H))
    out.paste(a.crop((0, end, 55, a.height - end)).resize((55, H - 2 * end), Image.LANCZOS), (0, end))
    out.paste(a.crop((0, 0, 55, end)), (0, 0)); out.paste(a.crop((0, a.height - end, 55, a.height)), (0, H - end))
    return out
TONIGHT = 'Tonight at 22:00 the game is closed for ten minutes.'
LONGEST = 'Tonight at 22:00 the game is closed for some ten minutes. A battle that runs is played to its end. See you in a bit.'
assert len(LONGEST) <= 120, len(LONGEST)
LOST = 'No connection. Trying again by itself.'
UNDER = dict(x=334, y=100, w=502, hang=((392, 59), (760, 80)))   # under the parts and the name plate, as wide as both

# J03j: the message to players, in place (the frame is of switches_480.py)
j = find('J03j ')
clear(j, 'Message', 'Notice', 'Word')
notice(j, TONIGHT, **UNDER)
note(j, 'J03j · The message to players (#480), as a notice (#492): a sheet of the steel of the windows, on two straps under the name plate. At most 120 characters, on one, two or three lines. In the hangar only, from and until a time. The cross (44 x 44) takes it away and that message does not come back. No battle, search or purchase waits for it. While the connection is gone J03l hangs in its place, and it comes back after.')

# J03k: the sign on the button, in the same steel
k = find('J03k ')
clear(k, 'Closed')
closed(k, 572, 322)
note(k, 'J03k · The owner closed the game while the player is in the hangar (#480). The sign hangs on the button it is about, in the steel of the notices (#492). Into battle cannot be tapped and a search stops; loadout, look and friends still work. When it opens the button is back by itself.')

# J03l: no connection
l = copy('J03b · Hub', OWN['J03l'])
notice(l, LOST, kind='lost', **UNDER)
for n in ('Button/Battle', 'Button/Loadout', 'Button/Look'): put(like(l, n), opacity=0.5)
put(kid(l, 'Wall lamp (battle ready)'), visible=False)
note(l, 'J03l · The connection is gone while the player is in the hangar (#492): the same notice with the red lamp and without a cross, because it goes away by itself. It takes the place of the strip that lay over the name plate. Buttons that need the server are grey; a tap on one says so (J03m). Under maintenance the words are: Back in a moment. We are working on the game. On every other screen it hangs from the top edge, in the middle. During a battle: J08j.')

# J03m: a word
m = copy('J03b · Hub', OWN['J03m'])
word(m, 'Kestrel_77 has been challenged.', 422, 294)
note(m, 'J03m · A word (#492): the short answer to a tap, or news that asks nothing. The bubble of the hints in the battle, low in the middle, just over the buttons. It goes by itself after 4 seconds, after 6 when it is longer than 50 characters; a new one takes the place of the old one. Never something to tap. A refusal has a red edge.')

# J03n: the smallest screen with everything it can have at once
s = copy('J03b · Hub', OWN['J03n'])
put(s, width=667, height=375)
for q in kids(s):
    if q['name'].startswith(('Hangar (the live hall)', 'Shade', 'Rank figure', 'Button/Menu', 'Button/Friends')): continue
    n = get(q['id'])
    put(q['id'], x=n['x'] - (177 if n['x'] > 250 else 0), y=n['y'] - (15 if n['y'] > 200 else 0))
put(like(s, 'Hangar (the live hall)'), x=-110)
notice(s, LONGEST, 238, 100, 421, hang=((264, 59), (583, 80)))
closed(s, 395, 307)
word(s, 'You and Kestrel_77 are friends.', 333, 279)
note(s, 'J03n · The smallest screen, with the longest message (120 characters, three lines), the closed sign and a word at once (#492). They never touch: a notice hangs from the name plate, a word stands over the buttons, a sign is on its button.')

# the masters
comps = next(p['id'] for p in one('page.list') if p['name'].endswith('· Components'))
one('page.select', id=comps)
root = kids(comps)[0]['id']
clear(root, 'Notice', 'Word', 'Label · NOTICE')
notice(root, TONIGHT, 960, 976, 502, hang=((1018, 959), (1386, 959)))
words(root, 'Label · NOTICE AND WORD', 'NOTICE · IN THE HANGAR (J12a) · A WORD IS TOAST/HINT', 960, 1040, 12, DIM, 400)
one('page.select', id=page)

# J12a: the board
def shoot(i):
    return Image.open(io.BytesIO(base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data']))).convert('RGB')
def tmp(start):
    i = copy(start, TMP + ' ' + start)
    return i
t1 = tmp('J11a '); notice(t1, LOST, 257, 10, 330, kind='lost', hang=((285, -6), (548, -6)))
t2 = tmp('J03b · Hub'); word(t2, 'That did not work. Try again.', 422, 294, refused=True)
shots = {'stop': shoot(find('J00d ')), 'window': shoot(find('J11c ')), 'notice': shoot(j), 'lost': shoot(t1), 'word': shoot(m), 'refused': shoot(t2), 'closed': shoot(k), 'attack': shoot(find('J08f '))}
says = lambda n: Image.open(os.path.join(IMG, f'battle-says-{n}.jpg')).convert('RGB')
shots['hint'], shots['line'] = says('hint'), says('rank')
drop(t1, t2)
far = max(b['x'] + b['width'] for b in (get(q['id'])['absoluteBounds'] for q in kids(page))) + 120
b = new('frame', page, OWN['J12a'], far, 3560, 1240, 1216, fill='#23272B')
head(b, 'FIVE KINDS OF MESSAGES', 24, 18, 26)
para(b, 'Lead', 'The first kind that fits is the right one: can the game not go on, does it need an answer, does it last, is it an answer to a tap, is it the battle?', 24, 52, 1192, 14, DIM, 400)
W, H = 386, 178
def cell(col, y, n, title, shot, lines_, crop=None):
    x = 24 + col * 402
    head(b, title, x + (30 if n else 0), y, 20)
    if n:
        d = new('frame', b, f'Number {n}', x, y + 1, 22, 22, fill=YELLOW, cornerRadius=5, cornerStyle='chamfer')
        c = words(d, 'n', str(n), 0, 2, 14, '#101112'); put(c, x=round((22 - get(c)['width']) / 2))
    pic = shots[shot]
    if crop: pic = pic.crop(crop)
    path = os.path.join(SHOTS, '.board-492.jpg'); pic.resize((W * 2, H * 2), Image.LANCZOS).save(path, quality=88)
    r = new('rectangle', b, 'Picture · ' + title, x, y + 32, W, H); picture(r, path); os.remove(path)
    para(b, 'Text · ' + title, lines_, x, y + 32 + H + 8, W, 13, '#C9C3B6', 400)
part = lambda x, y, w=560: (x * 2, y * 2, (x + w) * 2, y * 2 + round(w * H / W) * 2)
cell(0, 92, 1, 'STOP', 'stop', 'The game cannot go on: no connection at the start, closed, too old, a new version. The whole screen, one button. Until it is over.')
cell(1, 92, 2, 'WINDOW', 'window', 'You have to answer, or it is worth stopping for: a question, a challenge, a reward, your parts are back, the connection lost in a battle. In the middle, the rest dark. Until you tap; a lost connection goes by itself.')
cell(2, 92, 3, 'NOTICE', 'notice', 'Something you should know and that lasts. Outside a battle, on two straps under the name plate. A message of ours: until the cross.', part(284, 0))
cell(0, 392, 3, 'NOTICE · NO CONNECTION', 'lost', 'The same sheet with a red lamp and no cross: it goes when the connection is back. On other screens than the hangar it hangs from the top edge.', part(150, 0))
cell(1, 392, 4, 'WORD', 'word', 'The answer to a tap, or news that asks nothing. Low in the middle, over the buttons. 4 seconds; 6 when it is longer than 50 characters. Never a button.', part(142, 128))
cell(2, 392, 4, 'WORD · REFUSED', 'refused', 'It did not work, and why. The same bubble with a red edge.', part(142, 128))
cell(0, 680, 4, 'WORD · IN A BATTLE', 'hint', 'The hints and refusals of today, unchanged. A hint stays until you have done it.')
cell(1, 680, 5, 'BATTLE LINE', 'line', 'Something happened in the battle. Words under the clock, no panel, 4 seconds. As it is today.')
cell(2, 680, 5, 'BATTLE LINE · ATTACK', 'attack', 'Under attack: with a red panel, because a tap goes there. 4 seconds. As it is today.', part(142, 0))
head(b, 'WHEN TWO WANT TO SHOW', 24, 968, 20)
para(b, 'Order', '1. A stop hides everything.\n2. A window: a notice stays behind it in the dark, a word waits until it is closed.\n3. One notice at a time: no connection goes before our message, which comes back after.\n4. A notice and a word may show together: one hangs at the top, one stands low.\n5. A new word takes the place of the old one.\n6. In a battle: never a notice. What happened outside waits for the hangar.', 24, 998, 580, 14, BONE, 400)
head(b, 'NOT A MESSAGE: A SIGN ON THE THING ITSELF', 636, 968, 20)
path = os.path.join(SHOTS, '.board-492.jpg'); shots['closed'].crop((446 * 2, 296 * 2, 844 * 2, 390 * 2)).save(path, quality=88)
r = new('rectangle', b, 'Picture · sign', 636, 1000, 240, 56.7); picture(r, path); os.remove(path)
para(b, 'Sign', 'NEW, OFF, a lock, a number, CLOSED. It stands on the button or the tile it is about, as long as it is true.', 892, 1000, 324, 13, '#C9C3B6', 400)
head(b, 'WHAT GOES', 636, 1080, 20)
para(b, 'Goes', 'The dark bar with the yellow edge (our message), the strip over the name plate, the flat toast, and the three round glass pills of the old game:\n“Update the app” becomes a notice, “New version” a stop, “Lighter ground” a word without a button.', 636, 1110, 580, 14, BONE, 400)
para(b, 'Same', 'Words are 14 px, the small line on a sign 13 px. One steel, one bubble; yellow is from the game, red is wrong.', 24, 1158, 580, 14, DIM, 400)
note(b, 'J12a · Not a screen: every message the player can see, in five kinds (#492). Issue #492 lists where each one is in the code and which kind it becomes.')

shown = {'J12a': b, 'J03j': j, 'J03k': k, 'J03l': l, 'J03m': m, 'J03n': s}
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
