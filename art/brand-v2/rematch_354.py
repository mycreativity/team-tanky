#!/usr/bin/env python3
# A rematch on the card with the result, and the score between two players (#354): J09a to J09c get two buttons and the score,
# J09d to J09f show the other states of the card, J07 gets the score under VS and J07b is the versus screen of a rematch.
#
#   python3 art/brand-v2/rematch_354.py
#
# Kept as a script for the reason given in condor_375.py: the journey screens live in the binary .figcraft and
# build.mjs would drop them. After a merge, take the other branch's .figcraft and run this again. It finds what it changes
# by name and skips what is already done; when nothing was left to do it does not save the file.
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
        sys.exit(f'{name} {str(arguments)[:300]}: {str(answer)[:600]}')
    return json.loads(result['content'][0]['text'])

def one(command, **params):
    return tool('run_command', command=command, params=params)

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'rematch_354', 'version': '1'}})
tool('open_file', path=FILE)
screens_page = next(p['id'] for p in one('page.list') if p['name'].endswith('· Screens'))
one('page.select', id=screens_page)

def get(i): return one('node.get', id=i)
def kids(i): return get(i).get('children', [])
def kid(i, name): return next(k['id'] for k in kids(i) if k['name'] == name)
def like(i, start): return next(k['id'] for k in kids(i) if k['name'].startswith(start))
def put(i, **props): one('node.set', ids=[i], props=props)
def drop(*ids): one('edit.delete', ids=list(ids))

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

def note(frame, label):
    if get(frame).get('annotations'): one('annotation.remove', id=frame)
    one('annotation.add', id=frame, label=label, category='custom-1')

def goto(i, dest):
    put(i, interactions=[{'trigger': {'type': 'onClick'}, 'actions': [{'type': 'navigate', 'dest': dest}], 'transition': {'type': 'dissolve'}, 'duration_ms': 150, 'easing': 'easeOut'}])


changed = False
def top(): return kids(screens_page)
def find(start):
    """A top-level frame by the beginning of its name; None when there is none."""
    ids = [k['id'] for k in top() if k['name'].startswith(start)]
    assert len(ids) < 2, (start, ids)
    return ids[0] if ids else None
def has(i, start): return next((k['id'] for k in kids(i) if k['name'].startswith(start)), None)
def clicks(i): return [a.get('dest') for x in get(i).get('interactions') or [] for a in x.get('actions') or []]

INK, GREY, GOLD, BLUE, FREE, DARK = '#F1ECE2', '#A8A296', '#F5C400', '#4BA8F0', '#7BD88F', '#101112'
THEM = 'Kestrel_77'
CARD_X, CARD_W, BUTTON_Y, BUTTON_W, BUTTON_H, GAP = 24, 372, 288, 180, 54, 12
SLOT_Y = 261  # the line of state and its bar stand between the last row of numbers and the buttons, in every state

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


def plates():
    box = like(find('J03f '), 'Dialog')
    return {True: like(box, 'Button · BACK'), False: like(box, 'Button · GIVE')}

def button(card, label, x, main, dest=None, name=None):
    """One of the two buttons of the card: the plate of the dialog, cut to size."""
    b = copy(plates()[main], card, x, BUTTON_Y, 'Button · ' + (name or label))
    put(b, width=BUTTON_W, height=BUTTON_H, interactions=[])
    plate = like(b, 'Plate')
    put(plate, x=0, y=0, width=BUTTON_W, height=BUTTON_H)
    one('image.replace', ids=[plate], data=cut(plate, BUTTON_W, BUTTON_H))
    t = next(k['id'] for k in kids(b) if k['type'] == 'TEXT')
    put(t, characters=label, name=label, fontSize=22, x=0, width=BUTTON_W)
    put(t, y=round((BUTTON_H - get(t)['height']) / 2))
    if dest: goto(b, dest)
    return b

def buttons(card, rematch_main, rematch='REMATCH', rematch_to=None, continue_to=None, dim=None):
    """REMATCH on the left, CONTINUE on the right, always; only the plates say which of the two is asked for."""
    drop(*[k['id'] for k in kids(card) if k['name'].startswith('Button')])
    r = button(card, rematch, CARD_X, rematch_main, rematch_to, 'REMATCH')
    if dim: put(r, opacity=dim)
    button(card, 'CONTINUE', CARD_X + BUTTON_W + GAP, not rematch_main, continue_to)

def score(parent, x, y, w, mine, theirs, draws=0, caption='Battles between you two', centred=False, quiet=GREY):
    """Yours first, in the blue of You; theirs in white; draws apart, small, only when there are any."""
    f = new('frame', parent, 'Score · between you', x, y, w, 58, fill='none', clip=False)
    parts = [(str(mine), BLUE, 'Score · yours'), ('-', GREY, 'Score · dash'), (str(theirs), INK, 'Score · theirs')]
    ids = [text(f, s, 0, 0, None, 34, c, display=True, name=n) for s, c, n in parts]
    widths = [get(i)['width'] for i in ids]
    extra = text(f, f'{draws} draw' + ('s' if draws > 1 else ''), 0, 20, None, 12, GREY, name='Score · draws') if draws else None
    total = sum(widths) + 16 + (get(extra)['width'] + 12 if extra else 0)
    at = round((w - total) / 2) if centred else 0
    for i, wide in zip(ids, widths):
        put(i, x=at)
        at += wide + 8
    if extra: put(extra, x=at + 4)
    if quiet == INK:  # over a picture: the dash white too, and a shadow under every part
        put(ids[1], fill=INK)
        for i in ids + ([extra] if extra else []):
            one('effect.add', ids=[i], effect={'type': 'dropShadow', 'color': '#000000e6', 'offset': [0, 1], 'radius': 4, 'spread': 0, 'visible': True, 'blend': 'normal'})
    text(f, caption, 0, 42, w, 12, quiet, 'center' if centred else 'left', name='Score · caption')

def state(card, line, color, left=None):
    """The line of state above the buttons, and under it the bar of the 20 seconds (`left` is what remains, 0 to 1)."""
    f = new('frame', card, 'Rematch · state', CARD_X, SLOT_Y, CARD_W, 23, fill='none', clip=False)
    text(f, line, 0, 3 if left is None else 0, CARD_W, 14, color, 'center', 700, name='Rematch · line')  # without a bar: in the middle
    if left is not None:
        new('rectangle', f, 'Rematch · track', 0, 20, CARD_W, 3, fill='#000000')
        new('rectangle', f, 'Rematch · time left', 0, 20, round(CARD_W * left), 3, fill=GOLD)
    return f

def add_note(f, add, old=None, new_=None):
    have = get(f).get('annotations') or []
    label = have[0]['label'] if have else ''
    if '(#354)' in label: return
    if old: label = re.sub(old, new_, label)
    note(f, label + add)

a, b, c, versus = find('J09a '), find('J09b '), find('J09c '), find('J07 ')

# ---- J09a to J09c: the score, room for the line of state, two buttons
for code, frame, mine, theirs, draws in (('J09a', a, 3, 2, 0), ('J09b', b, 2, 3, 0), ('J09c', c, 2, 2, 1)):
    card = like(frame, 'End card')
    if has(card, 'Button · REMATCH'): continue
    changed = True
    to = clicks(like(card, 'Button · CONTINUE'))
    # the portraits move 4 px up and the rows of numbers close up to 29 px, so that the line and the bar fit above the
    # buttons; the card keeps its height
    for k in kids(card):
        n = get(k['id'])
        if 115 < n['y'] < BUTTON_Y and not k['name'].startswith('Button'): put(k['id'], y=n['y'] - 4 - sum(n['y'] >= edge for edge in (180, 205, 210, 236, 242)))
    for k in kids(card):  # a battle lasts 10 minutes at most since the small valley (#292)
        if k['type'] == 'TEXT' and re.search('11:42|13:20', words := get(k['id'])['characters']):
            put(k['id'], characters=words.replace('11:42', '7:42').replace('13:20', '8:20'))
    score(card, CARD_X, 113, 200, mine, theirs, draws)
    buttons(card, False, continue_to=to[0] if to else None)

# ---- J09d to J09f: the other states of the same card
made = {}
for code, title, y in (('J09d', 'they ask for a rematch', 4480), ('J09e', 'you asked, waiting', 4940), ('J09f', 'they are back in the hangar', 5400)):
    f = find(code + ' ')
    if not f:
        changed = True
        box = get(a)['absoluteBounds']
        d = one('edit.duplicate', ids=[a], dx=7392 - box['x'], dy=y - box['y'], map=True)
        f = d['map'][str(a)]
        put(f, name=f'{code} · End · {title}', interactions=[])
        if get(f).get('annotations'): one('annotation.remove', id=f)
        made[code] = f
    made.setdefault(code, f)
d, e, f = made['J09d'], made['J09e'], made['J09f']

# ---- J07: the score between the two, under VS
if not has(versus, 'Score · between you'):
    changed = True
    score(versus, 322, 188, 200, 2, 2, centred=True, quiet=INK)  # on the picture of the valley grey is too faint

# ---- J07b: the versus screen of a rematch
again = find('J07b ')
if not again:
    changed = True
    box = get(versus)['absoluteBounds']
    again = one('edit.duplicate', ids=[versus], dx=5544 - box['x'], dy=3560 - box['y'], map=True)['map'][str(versus)]
    put(again, name='J07b · Loading · a rematch')
    if get(again).get('annotations'): one('annotation.remove', id=again)
    drop(like(again, 'Score · between you'))
    score(again, 322, 188, 200, 3, 2, centred=True, quiet=INK)
    text(again, '+25 RP · +124 parts', 246, 302, None, 12.5, GOLD, weight=700, name='Rematch · earned')

# ---- the clicks and the notes
if changed:
    to_a = next(x for x in [clicks(like(like(a, 'End card'), 'Button · CONTINUE'))] if x)[0]
    for code, frame in (('J09d', d), ('J09e', e), ('J09f', f)):
        card = like(frame, 'End card')
        if has(card, 'Rematch · state'): continue
        if code == 'J09d':
            buttons(card, True, rematch_to=again, continue_to=to_a)
            state(card, f'{THEM} wants a rematch', FREE)
        if code == 'J09e':
            buttons(card, False, rematch='ASKED', continue_to=to_a, dim=0.55)
            line = state(card, f'Waiting for {THEM}', INK, 0.7)
            goto(line, again)  # in the prototype: the other says yes
        if code == 'J09f':
            buttons(card, False, continue_to=to_a, dim=0.35)
            state(card, f'{THEM} is back in the hangar', GREY)
    for frame in (a, b, c):
        goto(like(like(frame, 'End card'), 'Button · REMATCH'), e)
    way = get(versus).get('interactions')
    if way: put(again, interactions=way)

    add_note(a, ' (#354) Two buttons: Rematch (steel) and Continue (yellow). Left of the portraits the score of the battles you two finished against each other, yours first in blue; after your first one it reads 1 - 0 or 0 - 1. A name too long for its column is cut with three dots; the line above the buttons shows it in full. The other states of the card: J09d, J09e, J09f. When one of you left the battle, or the server stopped it, Rematch is dimmed from the start.',
             r'One button: the rewards come first \(J10\), the next battle starts from there or from the hangar\.', 'Continue goes to the rewards (J10); the next battle starts from the hangar, or at once with a rematch.')
    add_note(b, ' (#354) The same two buttons and the score as on J09a.')
    add_note(c, ' (#354) The same two buttons as on J09a. Draws stand apart beside the score, small, and only when there are any.')
    note(d, 'J09d · The other asks first: the line is green, and Rematch is now the yellow button, Continue the steel one. The buttons stay where they are. Rematch: the versus screen (J07b) at once. (#354)')
    note(e, 'J09e · You asked: a bar under the line runs out in 20 seconds. The button says Asked and does nothing. Continue still works and takes the question back. The other says yes: J07b at once. No answer in time: the line reads \'No answer from Kestrel_77\' and Rematch is dimmed, as on J09f. (#354)')
    note(f, 'J09f · The other tapped Continue: the line says so, Rematch is dimmed and cannot be tapped, Continue is yellow. (#354)')
    add_note(versus, ' (#354) Under VS the score of the battles you two finished against each other, yours first in blue, theirs in white; draws apart, small, only when there are any. On your first battle against each other nothing stands there.')
    note(again, 'J07b · The versus screen of a rematch: as J07, with the score as it stands now and, under your own rank, what the battle before gave you. A new rank or new units (J10c, J10d) wait until you are back in the hangar. (#354)')

def export(i, scale): return base64.b64decode(one('file.export', ids=[i], format='png', scale=scale)['data'])
def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

# ---- the map of the journey: J07b under J07, and the column after the battle in order
flow = find('Flow ·')
m = {k['name']: k['id'] for k in kids(flow)}
if 'Screen · J09d' not in m:
    changed = True
    words = [(k['id'], get(k['id'])) for k in kids(flow) if k['type'] == 'TEXT']
    def captions(rect):
        r = get(rect)
        return [i for i, n in words if abs(n['y'] - r['y'] - 102) < 3 and r['x'] - 2 < n['x'] < r['x'] + 60]
    def put_in_map(code, frame, like_, x, y, says):
        r = copy(m['Screen · ' + like_], flow, x, y, 'Screen · ' + code)
        picture_of(r, frame)
        text(flow, code, x, y + 102, None, 11, GOLD, weight=700)
        text(flow, says, x + 34, y + 102, 181, 11, INK)
        return r
    def picture_of(rect, frame):
        one('image.replace', ids=[rect], data=base64.b64encode(jpeg(export(frame, 0.75), 84)).decode())
    top_y = get(m['Screen · J09a'])['y']
    for n, code in enumerate(('J10a', 'J10b', 'J10c', 'J10d')):
        rect = m['Screen · ' + code]
        mine = captions(rect)
        y = top_y + 140 * (6 + n)
        put(rect, y=y)
        for i in mine: put(i, y=y + 102)
    for n, (code, frame, says) in enumerate((('J09d', d, 'They ask for a rematch'), ('J09e', e, 'You asked: waiting'), ('J09f', f, 'Back in the hangar'))):
        put_in_map(code, frame, 'J09c', 1872, top_y + 140 * (3 + n), says)
    j07 = get(m['Screen · J07'])
    put_in_map('J07b', again, 'J07', j07['x'], j07['y'] + 140, 'A rematch')
    for code, frame in (('J07', versus), ('J09a', a), ('J09b', b), ('J09c', c)):
        picture_of(m['Screen · ' + code], frame)
    lowest = max(get(k['id'])['y'] + get(k['id'])['height'] for k in kids(flow))
    put(flow, height=max(get(flow)['height'], lowest + 34))

if changed: tool('save_file', path=FILE)

for key, i in (('J07', versus), ('J07b', again), ('J09a', a), ('J09b', b), ('J09c', c), ('J09d', d), ('J09e', e), ('J09f', f)):
    open(os.path.join(SHOTS, key + '.jpg'), 'wb').write(jpeg(export(i, 2), 86))
if not args.no_prototype:
    print(one('file.exportPrototypeHtml', page=screens_page, path=PROTO).get('warnings'))
    html = open(PROTO, encoding='utf-8').read()
    html = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
                  lambda m_: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(m_.group(1)), 80)).decode(), html)
    open(PROTO, 'w', encoding='utf-8').write(html)
print('changed' if changed else 'nothing to do')
server.stdin.close()
server.wait()
