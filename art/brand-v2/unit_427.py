#!/usr/bin/env python3
# The unit page is only about its unit (#427): Back, the panel with a handle, and Buy or the lock's plate where they apply (J04e to J04l,
# the unit page's edge sheet), and the panel slid out of the picture in place of the full screen (J04o). Your look has the same handle
# (J05a to J05f) and the same view with the panel out (J05g).
#
#   python3 art/brand-v2/hall_406.py && python3 art/brand-v2/unit_427.py
#
# Always after hall_406.py, which puts the buttons of #408 back that this takes away. Kept as a script for the reason given there; it
# finds layers by frame and layer name and can run again.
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

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'unit_427', 'version': '1'}})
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

HALL = os.path.join(IMG, 'hall')
ICONS = open(os.path.join(HERE, 'lib', 'icons_solid.mjs'), encoding='utf-8').read()
icon = lambda name: re.search(rf"^  {name}: '([^']+)'", ICONS, re.M).group(1)

GLASS = [{'type': 'solid', 'color': '#1C1F22', 'opacity': 0.878}]
LINE = [{'type': 'solid', 'color': '#50575E'}]
changed = {}
UNIT = {'J04e ': 'J04e', 'J04f ': 'J04f', 'J04g ': 'J04g', 'J04h ': 'J04h', 'J04i ': 'J04i', 'J04k ': 'J04k', 'J04l ': 'J04l', 'Edge · Unit page': 'S3'}
GONE = ('Button/Full screen', 'Button/Roller door', 'Previous and next unit', 'Plate/Parts', 'Button · PUT IN LOADOUT', 'Button · TAKE OUT', 'Handle')
ARROW = {'right': 'M5.6 3 L14.6 12 L5.6 21 L3 18.3 L9.4 12 L3 5.7 Z', 'left': 'M12 3 L3 12 L12 21 L14.6 18.3 L8.2 12 L14.6 5.7 Z'}

def handle(f, x, y, width, way, index=None):
    """The panel's handle: glass as the panel, 28 px of it in sight and 76 high; a finger has 44 px."""
    h = new('frame', f, 'Handle · panel ' + ('out' if way == 'right' else 'in'), x, y, width, 76, index, cornerRadius=8, cornerStyle='chamfer', fills=GLASS, strokes=LINE, strokeWeight=1, strokeAlign='inside')
    one('vector.create', path=ARROW[way], parent=h, name='Icon', x=6, y=26, props={'fill': '#F1ECE2', 'stroke': 'none'}, select=False)
    return h

full = find('J04o ')
for start, key in UNIT.items():
    f = find(start)
    old = [k['id'] for k in kids(f) if k['name'].startswith(GONE)]
    if old: drop(*old)
    p = get(like(f, 'Panel'))
    h = handle(f, p['x'] - 27, p['y'] + p['height'] / 2 - 38, 28, 'right')
    if start != 'J04k ': goto(h, full)
    for i in [k['id'] for k in kids(f) if k['name'].startswith(('Dimmed', 'Dialog'))]: one('node.reparent', ids=[i], parent=f) # J04k: the question stays over all of it
    short = [k['id'] for k in kids(f) if k['name'] == 'Short of money']
    for i in short: put(i, y=8) # J04l: where the parts plate was
    changed[f] = key

# ---- J04o: the panel slid out
drop(*[k['id'] for k in kids(full) if k['name'].startswith(('Line · how to leave', 'Handle', 'Button/Back'))])
put(full, name='J04o · Unit · the panel slid out')
back = like(find('J04e '), 'Button/Back')
b = one('edit.duplicate', ids=[back], map=True)['map'][str(back)]
one('node.reparent', ids=[b], parent=full)
put(b, x=6, y=6)
put(full, clip=True)
h = handle(full, 817, 157, 36, 'left')
goto(h, find('J04e '))
changed[full] = 'J04o'

# ---- your look: the same handle, and J05g with the panel out
for k in kids(screens_page):
    if k['name'].startswith('J05g '): drop(k['id'])
TOP = kids(screens_page)
LOOKS = ['J05a ', 'J05b ', 'J05c ', 'J05e ', 'J05f ']
b = [get(find(s))['absoluteBounds'] for s in LOOKS]
last = max(b, key=lambda q: (q['y'], q['x']))
low = max(q['y'] + q['height'] for q in (get(k['id'])['absoluteBounds'] for k in TOP) if q['x'] < b[0]['x'] + b[0]['width'] and q['x'] + q['width'] > b[0]['x'])
g = frame_from('J05a ', 'J05g · Look · the panel slid out', b[0]['x'], low + 70)
drop(*[k['id'] for k in kids(g) if not k['name'].startswith(('Hangar', 'Button/Back'))])
layer = like(g, 'Hangar')
one('image.replace', ids=[layer], data=base64.b64encode(open(os.path.join(HALL, 'look-slid-out.jpg'), 'rb').read()).decode())
put(layer, name='Hangar (the live hall) · look-slid-out')
put(g, clip=True)
goto(handle(g, 817, 157, 36, 'left'), find('J05a '))
changed[g] = 'J05g'
for s in LOOKS:
    f = find(s)
    old = [k['id'] for k in kids(f) if k['name'].startswith('Handle')]
    if old: drop(*old)
    p = get(like(f, 'Panel'))
    goto(handle(f, p['x'] - 27, p['y'] + p['height'] / 2 - 38, 28, 'right'), g)
    changed[f] = s.strip()

# ---- the notes
def renote(start, *swaps):
    f = find(start)
    old = get(f)['annotations'][0]['label']
    for a, b in swaps:
        if a in old: old = old.replace(a, b)
        else: assert b in old, (start, a)
    note(f, old)
renote('J04e ',
    ("The parts plate stands left of the panel; the walk to the other units and the main button are one row at the bottom.", "Nothing else is on the page (#427): Back, the panel with its handle, and one plate left of the panel's foot, only for a unit the player does not have."),
    ("The main button follows the state: Buy (price; grey with what is missing when there is too few parts) / Put in loadout / Remove / Opens at the name of the rank. Previous and next (the names above the buttons, the count between them) walk through all units in the order of the overview, through the lift (J04h). Back returns", "That plate is Buy with the price (grey when there are too few parts, J04l) or Opens at the name of the rank (J04i); this page is the only place to buy. Putting in and taking out is done in the loadout. No parts plate, no walk to other units. Back is always in sight and returns"),
    ("Beside Back, 8 px apart, two more steel buttons of 52 x 52 px: Full screen (J04o) and Roller door.", "The handle: 28 x 76 px of the panel's glass on the middle of its left edge, an arrow of 12 x 18 px, 44 px wide for a finger. A tap on it, or a swipe to the right over the panel, slides the panel out (J04o)."))
renote('J04f ', ("Just bought: the button changed from Buy to Put in loadout, with a free place it goes in at once; full: J04c.", "Just bought: the Buy plate is gone; the unit waits in the loadout's list (#427)."), ("The tab stays chosen while walking to the next unit. ", "The tab stays as chosen when the panel slides out and in. "))
renote('J04g ', ("A unit that is in the loadout says so beside its name, and the button takes it out. The last unit cannot be taken out: the button is then grey.", "A unit that is in the loadout says so beside its name; there is no button for it here (#427)."))
renote('J04h ', ("then the lod0 of the unit shown, then of its neighbours in the row (1.1 to 1.4 MB each)", "then the lod0 of the unit shown (1.1 to 1.4 MB)"), ("Fast tapping: taps during the move only change the target; the platform goes down once and brings up the last one.", "The lift moves when a unit's page opens; there is no walk from unit to unit any more (#427)."), ("At the bottom: lod0 if it is there, else lod1, exchanged for lod0 when it arrives.", "At the bottom: it waits 1.5 s for the lod0, else lod1 comes up and the lod0 comes in over it (#426)."))
renote('J04k ', ("the price drops out of the parts plate, and the button on the page becomes Put in loadout (J04f)", "and the Buy plate goes (J04f)"))
renote('J04l ', ("the line under the parts plate says", "the line at the top, left of the panel, says"))
renote('J04m ', (" (also 'Put in loadout' on a unit's page, with room or without)", ""))
renote('Edge · Unit page', ("; the parts plate, the walk and the main button are inside that too)", "; its handle and the Buy plate are inside that too)"))
note(full, "J04o · The panel slid out (#427, in place of the full screen of #408): a tap on the handle or a swipe to the right over the panel. The panel goes out to the right in 240 ms, the Buy plate or the lock's plate with it; the handle comes to rest on the edge of the screen (inside the safe edge), its arrow turned. A tap on it, or a swipe to the left from it, brings the panel back as it was. Back stays in sight and leaves the page, as always. The unit glides to the middle of the screen, seen from where the player stood. The same drag, pinch and double tap. Without a finger for 2.6 s the camera strolls round the unit, 7 degrees a second (not with reduced motion: there the panel goes and comes at once).")

f = find('J05a ')
old = get(f)['annotations'][0]['label']
if '(#427)' not in old: note(f, old + ' The panel has the handle of the unit page (J04e, #427): a tap on it, or a swipe to the right over the panel, slides the panel out (J05g).')
note(g, 'J05g · Your look with the panel slid out (#427), as on the unit page (J04o): the panel goes out to the right in 240 ms, the title, the line and the cards of the units go too; the handle comes to rest on the edge of the screen. Only the unit in its look, the flag and Back are left. A tap on the handle, or a swipe to the left from it, brings everything back as it was, a preview of a locked look too. Back leaves the screen, as always. The unit glides to the middle; drag, pinch and the slow stroll as in J04o.')
tool('save_file', path=FILE)

def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

for i, key in changed.items():
    png = base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data'])
    open(os.path.join(SHOTS, key + '.jpg'), 'wb').write(jpeg(png, 86))
print(len(changed), 'screens:', ' '.join(sorted(changed.values())))
if not args.no_prototype:
    print(one('file.exportPrototypeHtml', page=screens_page, path=PROTO).get('warnings'))
    html = open(PROTO, encoding='utf-8').read()
    html = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
                  lambda m: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(m.group(1)), 80)).decode(), html)
    open(PROTO, 'w', encoding='utf-8').write(html)
server.stdin.close()
server.wait()
