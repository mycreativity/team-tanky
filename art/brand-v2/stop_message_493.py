#!/usr/bin/env python3
# A stop page of the Tour of Duty keeps its button free of the message, and a call sign of 16 characters can be read (#493): J05ah, J05ai, J04v (the message on the unit page), the note of J05aa.
#
#   python3 art/brand-v2/stop_message_493.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# Copied from .claude/skills/figcraft-design/template.py.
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
OWN = {'J05ah': 'J05ah · Tour of Duty · a message on a stop page',     # the screens this script makes: code -> full name
       'J05ai': 'J05ai · Profile · a call sign of 16 characters',
       'J04v': 'J04v · Unit · a message'}
LONGEST = 'WWWWWWWWWWWWWWWW'                 # sixteen of the widest letter: the widest call sign there can be

for name in OWN.values():                      # what an earlier run made goes first, so a second run makes no doubles
    drop(*[k['id'] for k in kids(page) if k['name'] == name])

def layer(i, name):
    """The first layer called `name` under `i`, however deep."""
    for k in kids(i):
        if k['name'] == name: return k['id']
        found = layer(k['id'], name)
        if found: return found
    return None

# the message: a strip over the whole foot, under the stop, in the place of the two goals that lie dimmed behind it
f = copy('J05aa ·', OWN['J05ah'])
strip = new('frame', f, 'Message (foot)', 0, 342, 844, 48, fill='#1B1E21')
said = words(strip, 'Message', 'The Mantis is in your loadout, off for now.', 0, 16, size=13, weight=400)
put(said, x=(844 - get(said)['width']) / 2)
note(f, 'J05ah · #493. The line after PUT IN LOADOUT for a unit that is off, and after a save that did not work. On a stop page it is a strip over the whole foot, under the stop: it covers no word and no button of the stop, and the two goals behind it give way until it goes, after 3.5 s. Taps go through it. Same place on 667 x 375.')

# the longest call sign: the letter gets smaller until it fits between the figure and CHANGE LOOK
f2 = copy('J05d ·', OWN['J05ai'])
title = layer(f2, 'MARTEN')
ROOM = 588 - 12 - get(title)['x']
text_props = {'characters': LONGEST}
put(title, text=LONGEST)
size = get(title)['fontSize']
width = get(title)['width']
if width > ROOM:
    size = int(size * ROOM / width)
    put(title, fontSize=size)
assert get(title)['width'] <= ROOM and size >= 12, (size, get(title)['width'], ROOM)
note(f2, 'J05ai · #493. A call sign is up to 16 characters and is always shown in full: a long one is drawn in a smaller letter, on one line, on the same spot. A short one is as in J05d. On 667 x 375 the room is smaller, so the letter is too.')

# the message on the unit page: at the top of what the panel leaves free, beside Back and under the strip of a lost connection
f3 = copy('J04e ·', OWN['J04v'])
box = new('frame', f3, 'Message (top)', 0, 48, 300, 36, fill='#1B1E21', cornerRadius=7)
said = words(box, 'Message', 'The server did not answer. Try again.', 18, 10, size=13, weight=400)
wide = get(said)['width'] + 36
put(box, width=wide, x=(60 + 540 - wide) / 2)    # between Back and the panel
note(f3, 'J04v · #493. The line after PUT IN LOADOUT for a unit that is off, and after a save that did not work, on the unit page (J04e): at the top of what the panel leaves free, beside Back and under the strip of a lost connection. It covers no word and no button, also on 667 x 375 and beside a notch. Taps go through it; it goes after 3.5 s.')

# what a player feels on the stop page, without a change in the picture
aa = find('J05aa ·')
ADD = ' #493: a second tap within half a second of PUT IN LOADOUT does nothing, though TO THE LOADOUT stands there already. When the save worked and only its answer was lost, no line stays once the unit is in.'
old = ''.join(a['label'] for a in get(aa).get('annotations', []))
if '#493' not in old: note(aa, old + ADD)

shown = {'J05ah': f, 'J05ai': f2, 'J04v': f3}           # code -> frame: the pictures to write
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
