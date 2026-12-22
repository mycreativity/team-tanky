#!/usr/bin/env python3
# Friends, challenges and the invite page (#391, part of #389): J11a to J11g on the journey page, the way in to
# Friends on the hangar screens (J03a, J03b, J03d, J03g) and Notifications in the settings (J03e).
#
#   python3 art/brand-v2/friends_391.py
#
# Kept as a script for the reason given in condor_375.py: the journey screens live in the binary .figcraft and
# build.mjs would drop them. After a merge, take the other branch's .figcraft and run this again. It finds layers by
# frame and layer name, removes what an earlier run made first, and writes the pictures and figcraft/prototype.html.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
import argparse, base64, io, json, os, re, subprocess, sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
C = os.environ.get('FIGCRAFT_CLI', '/Applications/FigCraft.app/Contents/MacOS/figcraft-cli')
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

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'friends_391', 'version': '1'}})
tool('open_file', path=FILE)
screens_page = next(p['id'] for p in one('page.list') if p['name'].endswith('· Screens'))
one('page.select', id=screens_page)

def get(i): return one('node.get', id=i)
def kids(i): return get(i).get('children', [])
def kid(i, name): return next(k['id'] for k in kids(i) if k['name'] == name)
def like(i, start): return next(k['id'] for k in kids(i) if k['name'].startswith(start))
def put(i, **props): one('node.set', ids=[i], props=props)
def drop(*ids): one('edit.delete', ids=list(ids))

TOP = kids(screens_page)
def find(start):
    """A top-level frame by the beginning of its name."""
    ids = [k['id'] for k in TOP if k['name'].startswith(start)]
    assert len(ids) == 1, (start, ids)
    return ids[0]

def new(type, parent, name, x, y, w=None, h=None, index=None, text=None, **props):
    p = {'type': type, 'parent': parent, 'name': name, 'x': x, 'y': y, 'props': props, 'select': False}
    if w is not None: p['width'] = w
    if h is not None: p['height'] = h
    if index is not None: p['index'] = index
    if text is not None: p['text'] = text
    return one('node.create', **p)['id']

def text(parent, s, x, y, w=None, size=14, color='#F1ECE2', align='left', weight=400, display=False, name=None, index=None):
    props = dict(fontFamily='Big Shoulders Display' if display else 'Chivo', fontWeight=900 if display else weight, fontSize=size, fill=color, textAlign=align)
    if w: props['textAutoResize'] = 'height'
    return new('text', parent, name or s, x, y, w, None, index, s, **props)

def copy(src, parent, x, y, name=None):
    d = one('edit.duplicate', ids=[src], map=True)
    i = d['map'][str(src)]
    one('node.reparent', ids=[i], parent=parent)
    put(i, x=x, y=y, **({'name': name} if name else {}))
    return i

def frame_from(start, name, x, y):
    src = find(start)
    b = get(src)['absoluteBounds']
    d = one('edit.duplicate', ids=[src], dx=x - b['x'], dy=y - b['y'], map=True)
    i = d['map'][str(src)]
    put(i, name=name, interactions=[])
    if get(i).get('annotations'): one('annotation.remove', id=i)
    return i

def note(frame, label):
    if get(frame).get('annotations'): one('annotation.remove', id=frame)
    one('annotation.add', id=frame, label=label, category='custom-1')

def goto(i, dest):
    put(i, interactions=[{'trigger': {'type': 'onClick'}, 'actions': [{'type': 'navigate', 'dest': dest}], 'transition': {'type': 'dissolve'}, 'duration_ms': 150, 'easing': 'easeOut'}])

def glow(i, radius=3):
    one('effect.add', ids=[i], effect={'type': 'dropShadow', 'color': '#000000d9', 'offset': [0, 0], 'radius': radius, 'spread': 0, 'visible': True, 'blend': 'normal', 'showBehind': False})

# ---- what an earlier run made goes first
for k in TOP:
    if k['name'].startswith('J11') or k['name'].startswith('11 · FRIENDS'): drop(k['id'])
TOP = kids(screens_page)
HUBS = [find(s) for s in ('J03a ', 'J03b ', 'J03d ', 'J03g ', 'Edge · Hangar')]
for f in HUBS:
    old = [k['id'] for k in kids(f) if k['name'].startswith('Button/Friends')]
    if old: drop(*old)

# ---- the parts that are copied
ask = find('J03f ')
ask_box = like(ask, 'Dialog')
YELLOW, STEEL = like(ask_box, 'Button · BACK'), like(ask_box, 'Button · GIVE')
profile = find('J05d ')
ladder = like(profile, 'Ladder · ten')
FACES = {k['name'].split(' · ')[1]: like(k['id'], 'Avatar') for k in kids(ladder)}
BACK = like(profile, 'Button/Back')
MENU = like(find('J03b '), 'Button/Menu')

PLATES = {}
def cut(layer, w, h):
    """The plate's picture in another shape: the ends with their bolts stay as they are, only the middle is stretched."""
    key = get(layer)['fills'][0]['image']
    if (key, w, h) not in PLATES:
        src = Image.open(io.BytesIO(base64.b64decode(one('image.data', image=key)['data']))).convert('RGBA')
        W, H = src.size
        full, end = round(H * w / h), 130
        out = Image.new('RGBA', (full, H))
        out.paste(src.crop((0, 0, end, H)), (0, 0))
        out.paste(src.crop((end, 0, W - end, H)).resize((full - 2 * end, H), Image.LANCZOS), (end, 0))
        out.paste(src.crop((W - end, 0, W, H)), (full - end, 0))
        png = io.BytesIO()
        out.save(png, 'PNG')
        PLATES[key, w, h] = base64.b64encode(png.getvalue()).decode()
    return PLATES[key, w, h]

def button(parent, label, x, y, w, h=54, main=False, size=20):
    b = copy(YELLOW if main else STEEL, parent, x, y, 'Button · ' + label)
    put(b, width=w, height=h, interactions=[])
    plate = like(b, 'Plate')
    put(plate, x=0, y=0, width=w, height=h)
    one('image.replace', ids=[plate], data=cut(plate, w, h))
    t = next(k['id'] for k in kids(b) if k['type'] == 'TEXT')
    put(t, characters=label, name=label, fontSize=size, x=0, width=w)
    put(t, y=round((h - get(t)['height']) / 2))
    return b

def face(parent, rank, x, y, size=44):
    i = copy(FACES[rank], parent, x, y, 'Avatar · ' + rank)
    put(i, width=size, height=size, opacity=1, stroke='#6B747C', strokeWeight=1.2)  # yellow is only for your own rank on the ladder
    return i

PEOPLE = 'M7 9.5a3.6 3.6 0 1 0 0 -7.2a3.6 3.6 0 0 0 0 7.2ZM0 19c0 -4.4 3 -7.2 7 -7.2s7 2.8 7 7.2ZM16.4 9.9a3.1 3.1 0 1 0 0 -6.2a3.1 3.1 0 0 0 0 6.2ZM15.8 19c0 -2.6 -.8 -4.8 -2.2 -6.4c.9 -.5 1.800 -.7 2.800 -.7c3.500 0 6.100 2.600 6.100 7.100Z'

def friends_button(f, count=None, at=None):
    if at is None:
        m = get(like(f, 'Button/Menu'))
        at = (m['x'], m['y'] + 58)
    b = copy(MENU, f, *at, 'Button/Friends (steel) → J11a')
    put(b, interactions=[], clip=False)
    drop(kid(b, 'Icon'))
    v = one('vector.create', path=PEOPLE, parent=b, name='Icon', x=0, y=0, props={'fill': '#F1ECE2', 'stroke': 'none'}, select=False)['id']
    put(v, x=14.5, y=17)
    if count:
        n = new('frame', b, 'Badge · challenges', 34, -6, 22, 22, fill='#F5C400', cornerRadius=5, cornerStyle='chamfer')
        text(n, str(count), 0, 3, 22, 13, '#101112', 'center', 700)
    return b

X, Y, STEP = 9240, 3100, 460
new('text', screens_page, '11 · FRIENDS', X, 3060, None, None, None, '11 · FRIENDS · A LINK, A CHALLENGE, A BATTLE', fontFamily='Chivo', fontWeight=700, fontSize=12, fill='#A8A296')

# ---- the way in, on every picture of the hangar
ways = [friends_button(f) for f in HUBS]

# ---- J11a: the list
def shell(name, y):
    """The ground, the shade and the back button of the profile."""
    f = frame_from('J05d ', name, X, y)
    keep = ('Background', 'Shade', 'Button/Back')
    drop(*[k['id'] for k in kids(f) if not k['name'].startswith(keep)])
    text(f, 'FRIENDS', 70, 8, None, 38, display=True)
    return f

a = shell('J11a · Friends · the list', Y)
invite = button(a, 'INVITE A FRIEND', 612, 6, 220, 56, main=True)
panel = new('frame', a, 'List (scrolls)', 12, 72, 820, 310, fill='#101112B8', stroke='#50575E', strokeWeight=1, strokeAlign='inside', cornerRadius=10, cornerStyle='chamfer', clip=True)
FREE, BUSY, AWAY, HOT = '#7BD88F', '#F5C400', '#6E7276', '#F5C400'
rows = [('KESTREL_77', 'Marine', 'Ready to play now', '#7BD88F', FREE, 'PLAY NOW'),
        ('HARRIER_5', 'Corporal', 'In the hangar', '#F1ECE2', FREE, 'CHALLENGE'),
        ('OSPREY', 'Sergeant', 'In a battle', '#F1ECE2', BUSY, 'CHALLENGE'),
        ('WREN_9', 'Rookie', 'Last seen 3 hours ago', '#A8A296', AWAY, None)]
play_a = None
for i, (who, rank, state, col, dot, act) in enumerate(rows):
    r = new('frame', panel, 'Row · ' + who, 0, i * 62, 820, 62, fill='none', clip=False)
    face(r, rank, 12, 9)
    text(r, who, 70, 8, None, 22, display=True)
    text(r, rank, 70, 37, None, 12, '#A8A296')
    new('ellipse', r, 'Dot', 290, 27, 9, 9, fill=dot)
    text(r, state, 308, 22, None, 14, col)
    if act:
        b = button(r, act, 580, 8, 170, 46, main=act == 'PLAY NOW', size=18)
        if act == 'PLAY NOW': play_a = b
    else:
        text(r, 'Challenged', 580, 22, 170, 14, '#F5C400', 'center', 700)
    more = new('frame', r, 'More → J11f', 764, 9, 44, 44, fill='none', clip=False)
    for k in range(3): new('ellipse', more, 'Dot', 11 + 9 * k, 20, 4, 4, fill='#F1ECE2')
    if i == 0: more_a = more
    new('rectangle', r, 'Line', 12, 61, 796, 1, fill='#50575E')
foot = new('frame', panel, 'Row · your link', 0, 248, 820, 62, fill='none', clip=False)
text(foot, 'Your link stays the same', 12, 12, None, 14)
text(foot, 'With the wrong people? Make a new one.', 12, 32, None, 12, '#A8A296')
link_a = new('frame', foot, 'New link → J11f', 690, 9, 118, 44, fill='none', clip=False)
text(link_a, 'NEW LINK', 0, 15, 118, 12, '#F5C400', 'right', 700)

# ---- J11b: nobody yet
b_ = shell('J11b · Friends · nobody yet', Y + STEP)
card = copy(ask_box, b_, 202, 92, 'Panel · nobody yet')
drop(*[k['id'] for k in kids(card) if k['type'] == 'TEXT' or k['name'].startswith('Button')])
text(card, 'PLAY SOMEBODY YOU KNOW', 24, 18, None, 30, display=True)
text(card, 'Send your link. Whoever opens it becomes your friend and challenges you at once.', 24, 60, 392, 14)
invite_b = button(card, 'INVITE A FRIEND', 107, 142, 226, 54, main=True)

# ---- J11c: the question
def question(parent, title, who, rank, state, col, yes='PLAY NOW', no='NOT NOW', at=None):
    q = copy(ask_box, parent, *(at or (202, 86)), name='Dialog · ' + title)
    drop(*[k['id'] for k in kids(q) if k['type'] == 'TEXT' or k['name'].startswith('Button')])
    text(q, title, 24, 14, None, 30, display=True)
    face(q, rank, 24, 66, 56)
    text(q, who, 92, 64, None, 26, display=True)
    text(q, rank + ' · ' + state, 92, 100, None, 14, col)
    y = button(q, yes, 24, 142, 226, main=True)
    n = button(q, no, 264, 142, 152)
    return q, y, n

c = frame_from('J03f ', 'J11c · Hangar · you are challenged', X, Y + 2 * STEP)
drop(like(c, 'Dialog'))
_, play_c, not_c = question(c, 'YOU ARE CHALLENGED', 'KESTREL_77', 'Marine', 'ready to play now', '#7BD88F')

# ---- J11d: a new player came in through Marten's link
def message(parent, s, x, y, w):
    m = new('frame', parent, 'Message', x, y, w, 40, fill='#1C1F22F2', stroke='#50575E', strokeWeight=1, strokeAlign='inside', cornerRadius=8, cornerStyle='chamfer', clip=False)
    text(m, s, 0, 11, w, 14, align='center')
    return m

d = frame_from('J03a ', 'J11d · Hangar · come in through a link', X, Y + 3 * STEP)
put(kid(kid(like(d, 'Plate/Profile'), 'Text'), 'Name'), characters='WREN_9')
message(d, 'You and Marten are friends. Marten has been challenged.', 248, 258, 460)

# ---- J11e: what both read after that
def sheet(name, y, w, h):
    return one('node.create', type='frame', name=name, x=X, y=y, width=w, height=h, props={'fills': [{'type': 'solid', 'color': '#101112'}], 'clip': True}, select=False)['id']

e = sheet('J11e · Friends · what both read', Y + 4 * STEP, 1000, 750)
text(e, '1 · Play now, later than 2 minutes: the other gets this question', 16, 14, None, 13, '#A8A296')
question(e, 'READY TO PLAY', 'MARTEN', 'Commander', 'ready to play now', '#7BD88F', at=(16, 38))
text(e, '2 · Opened the app later: the same question with the time', 544, 14, None, 13, '#A8A296')
question(e, 'YOU ARE CHALLENGED', 'KESTREL_77', 'Marine', 'was ready at 20:14', '#A8A296', at=(544, 38))
says = [('Play now, the other is in a battle', 'Marten is in a battle. You will hear when Marten is free.'),
        ('Play now, the other is gone', 'Marten will hear that you are ready.'),
        ('You tapped Challenge', 'Kestrel_77 has been challenged.'),
        ('The other said Not now', 'Kestrel_77 cannot play now.'),
        ('A phone did not load', 'The battle did not start. The challenge stays open.'),
        ('An old or wrong link', 'This invite no longer works.')]
for i, (when, s) in enumerate(says):
    x, y = 16 + (i % 2) * 528, 280 + (i // 2) * 76
    text(e, f'{i + 3} · {when}', x, y, None, 13, '#A8A296')
    message(e, s, x, y + 22, 440)
for i, (when, s, more_) in enumerate([('Android, app closed: a challenge', 'Marten challenges you', 'Tap to play'), ('Android, app closed: the other is ready', 'Marten is ready to play', 'Tap to play')]):
    x, y = 16 + i * 528, 520
    text(e, f'{i + 9} · {when}', x, y, None, 13, '#A8A296')
    n = new('frame', e, 'Notification (Android draws it)', x, y + 24, 440, 76, fill='#2B3036', cornerRadius=20, clip=False)
    ic = new('ellipse', n, 'App icon', 16, 20, 36, 36, fill='#F5C400')
    text(n, 'TT', 16, 27, 36, 18, '#101112', 'center', display=True)
    text(n, 'Team Tanky · now', 66, 10, None, 12, '#A8A296')
    text(n, s, 66, 27, None, 15, weight=700)
    text(n, more_, 66, 48, None, 13)

text(e, '11 · Friends who wait for your answer: the number on the people button, until you answered', 16, 648, None, 13, '#A8A296')
friends_button(e, 2, at=(22, 682))

# ---- J11f: the questions of the list
g = sheet('J11f · Friends · the questions of the list', Y + 4 * STEP + 820, 1000, 260)
def plain(parent, at, title, body, yes, no):
    q = copy(ask_box, parent, *at, name='Dialog · ' + title)
    drop(*[k['id'] for k in kids(q) if k['type'] == 'TEXT' or k['name'].startswith('Button')])
    text(q, title, 24, 18, None, 30, display=True)
    text(q, body, 24, 60, 392, 14)
    return button(q, yes, 24, 142, 226, main=True), button(q, no, 264, 142, 152)
remove_f, keep_f = plain(g, (16, 20), 'REMOVE KESTREL_77?', 'You are no longer friends, and Kestrel_77 cannot come back through your link.', 'REMOVE', 'KEEP')
newlink_f, old_f = plain(g, (544, 20), 'MAKE A NEW LINK?', 'The link you sent before stops working. Your friends stay your friends.', 'NEW LINK', 'KEEP')

# ---- J11g: the page behind the link, for a phone without the app
W = 1688
p = sheet('J11g · Web page · the link on a phone without the app', Y + 4 * STEP + 1150, W, 1390)
start = find('J01 ')
MARK, WORD = like(start, 'Mark'), like(start, 'Wordmark')

def page(parent, caption, x, y, w, h, who, title, line, buttons, small=None):
    text(parent, caption, x, y - 24, None, 13, '#A8A296')
    f = new('frame', parent, 'Page · ' + caption, x, y, w, h, fill='#101112', clip=True)
    pic = one('image.place', path=IMG + '/b-keyart.jpg', parent=f, x=0, y=0, width=w, height=h, mode='fill')['id']
    put(pic, name='Key art', x=0, y=0, width=w, height=h)
    flat = w > h
    new('rectangle', f, 'Shade', 0, 0, w, h, fill='#0A0B0C99')
    copy(MARK, f, 24, 24); copy(WORD, f, *((92, 25) if flat else (22, 90)))
    left, wide = (24, 380) if flat else (24, w - 48)
    top = 120 if flat else 300
    if who:
        face(f, 'Commander', left, top, 64)
        text(f, who, left + 80, top - 4, None, 38, display=True)
        text(f, title, left + 80, top + 42, None, 16)
        top += 88
    else:
        text(f, title, left, top, wide, 34, display=True)
        top += 88
    text(f, line, left, top, wide, 15)
    bx, by = (444, 120) if flat else (left, top + 70)
    for label, main in buttons:
        button(f, label, bx, by, 352 if flat else wide, 66, main=main, size=24); by += 80
    if small: text(f, small, bx, by + 2, 352 if flat else wide, 13, '#A8A296', 'center')
    return f

INV = 'You become friends and Marten hears that you are ready to play.'
page(p, 'Android', 16, 40, 390, 844, 'MARTEN', 'challenges you', INV, [('INSTALL', True), ('OPEN TEAM TANKY', False)], 'Installed? Come back here and tap Open.')
page(p, 'iPhone', 438, 40, 390, 844, 'MARTEN', 'challenges you', INV, [('OPEN TEAM TANKY', True)], 'The iPhone app cannot be downloaded yet.')
page(p, 'The link no longer works', 860, 40, 390, 844, None, 'THIS INVITE NO LONGER WORKS', 'Ask your friend for a new link. You can play without one too.', [('INSTALL', True), ('OPEN TEAM TANKY', False)])
page(p, 'Not a phone', 876, 940, 796, 390, 'MARTEN', 'challenges you', 'Open this link on your phone.', [])
page(p, 'Android, held flat', 16, 940, 844, 390, 'MARTEN', 'challenges you', INV, [('INSTALL', True), ('OPEN TEAM TANKY', False)], 'Installed? Come back here and tap Open.')

# ---- J03e: Notifications under Game
s = find('J03e ')
sh = like(s, 'Settings sheet')
if not any(k['name'] == 'Row · Notifications' for k in kids(sh)):
    hints = kid(sh, 'Row · Hints')
    for k in kids(sh):
        if k['name'].startswith('Row ·') and not k['name'].startswith('Row · Account'): put(k['id'], y=get(k['id'])['y'] + 44)
    r = copy(hints, sh, 0, 152, 'Row · Notifications')
    t = next(k['id'] for k in kids(r) if k['type'] == 'TEXT')
    put(t, characters='Notifications', name='Notifications', y=6)
    text(r, 'When a friend challenges you or is ready', 18, 24, None, 12, '#A8A296')
    v = next(k['id'] for k in kids(sh) if k['name'].startswith('Version'))
    put(v, x=124, y=19)
    acc = like(sh, 'Row · Account')
    put(next(k['id'] for k in kids(acc) if k['name'] == 'Signed in with Apple'), characters='Signed in with Google', name='Signed in with Google')

# ---- the clicks of the prototype
hub, versus = find('J03b '), find('J07 ')
for w_ in ways: goto(w_, a)
for f in (a, b_): goto(like(f, 'Button/Back'), hub)
for i in (play_a, play_c): goto(i, versus)
goto(not_c, hub)
goto(more_a, g); goto(link_a, g)
for i in (remove_f, keep_f, newlink_f, old_f): goto(i, a)

note(a, "J11a · Friends, from the people button under the menu button in the hangar (J03b). Invite a friend opens the phone's own share sheet with the link; after it the player is back here and nothing waits. One row a friend: rank portrait, name, rank, where they are (green: in the hangar; yellow: in a battle; grey: last seen) and one button. Order: who is ready to play with you, who is there, in a battle, the rest by last seen. A friend with an open challenge to you has the yellow Play now; one you challenged says Challenged until there is an answer. The three dots open Remove (J11f). The list scrolls; the row about your link is always the last one.")
note(b_, "J11b · Friends without friends: what the link does, in two lines, and the one button.")
note(c, "J11c · The question, on every screen outside a battle: from a link, or from Challenge in the list. The same dialog as J03f. After a battle it waits until the rewards are closed. Play now when the other said yes less than 2 minutes ago: straight to J07. A tap beside the dialog closes it without an answer; the challenge stays in the list and on the people button. Not now ends it. Names up to 16 characters stand on their own line.")
note(d, "J11d · What somebody sees who came in through Marten's link: the hangar, as always, with one message that leaves by itself after 6 seconds. A new player comes here after name and first look. All buttons work: nobody waits.")
note(e, "J11e · All other texts. 1 and 2 are J11c with another title or state. 3 to 8 are the message of J11d, on the screen where the player is. 9 and 10 are drawn by Android; a tap opens J11c. 11: the number on the people button in the hangar. No message is shown in a battle.")
note(g, "J11f · Left: from the three dots of a friend. Right: from New link at the end of the list.")
note(p, "J11g · The web page, only for a device without the app: with the app installed the link opens the app. No game is played here. Install downloads the app; the page stays and keeps Open Team Tanky for after the installation, so the invite comes along. On an iPhone there is no Install yet. Until the phones can open the link themselves (test environment), a phone with the app also lands here and taps Open Team Tanky.")
for f, code in zip(HUBS, ('J03a', 'J03b', 'J03d', 'J03g', 'S1')):
    have = get(f).get('annotations') or []
    add = ' People button (#391): 52 x 52 px, 6 px under the menu button, opens Friends (J11a). A yellow number on it counts the friends who wait for your answer.'
    old = have[0]['label'] if have else code
    if 'People button (#391)' not in old: note(f, old + add)

tool('save_file', path=FILE)

def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

shots = list(zip(('J03a', 'J03b', 'J03d', 'J03g', 'S1'), HUBS)) + [('J03e', s), ('J11a', a), ('J11b', b_), ('J11c', c), ('J11d', d), ('J11e', e), ('J11f', g), ('J11g', p)]
for key, i in shots:
    png = base64.b64decode(one('file.export', ids=[i], format='png', scale=1 if key == 'J11g' else 2)['data'])
    open(os.path.join(SHOTS, key + '.jpg'), 'wb').write(jpeg(png, 86))
if not args.no_prototype:
    print(one('file.exportPrototypeHtml', page=screens_page, path=PROTO).get('warnings'))
    html = open(PROTO, encoding='utf-8').read()
    html = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
                  lambda m: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(m.group(1)), 80)).decode(), html)
    open(PROTO, 'w', encoding='utf-8').write(html)
server.stdin.close()
server.wait()
