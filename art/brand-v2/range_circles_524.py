#!/usr/bin/env python3
# A switch that hides the range circles (#524): "Range circles" on the settings tab Display, on by default. New screens J08bn (battle) and
# J03aj (hangar) show that tab; the board "Settings · Display" gets the same row.
#
#   python3 art/brand-v2/range_circles_524.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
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
OWN = {'J08bn': 'J08bn · Battle · settings, Display', 'J03aj': 'J03aj · Hangar · settings, Display'}
INK, LIGHT, TILE, DIM = '#101112', '#F1ECE2', '#2B3036', '#A8A296'
ROWS = [('Show frame rate', False), ('Unit symbols when zoomed out', True), ('Range circles', True)]   # under Quality, as the sheet has them

for name in OWN.values():                      # what an earlier run made goes first, so a second run makes no doubles
    drop(*[k['id'] for k in kids(page) if k['name'] == name])

def switch(toggle, on):
    put(toggle, fills=[{'type': 'solid', 'color': '#F5C400' if on else TILE}])
    put(kid(toggle, 'Knob'), x=27 if on else 4, fills=[{'type': 'solid', 'color': INK if on else DIM}])

def display(code, source, label):
    f = copy(source, OWN[code])
    sheet = kid(f, 'Settings sheet')
    for tab, fill, ink in (('Tab · Display', LIGHT, INK), ('Tab · Game', TILE, LIGHT)):
        t = kid(sheet, tab)
        put(t, fills=[{'type': 'solid', 'color': fill}])
        put(kids(t)[0]['id'], fills=[{'type': 'solid', 'color': ink}])
    hints = kid(sheet, 'Row · Hints')          # the model of a row with a switch
    for i, (words_, on) in enumerate(ROWS):
        d = one('edit.duplicate', ids=[hints], dx=0, dy=0, map=True)
        row = d['map'][str(hints)]
        put(row, name='Row · ' + words_, x=0, y=108 + 44 * (i + 1))
        t = next(k['id'] for k in kids(row) if k['name'] == 'Hints')
        put(t, name=words_, characters=words_)
        switch(kid(row, 'Toggle'), on)
    drop(*[k['id'] for k in kids(sheet) if k['name'].startswith('Row · ') and k['name'][6:] not in [r for r, _ in ROWS]])
    q = new('frame', sheet, 'Row · Quality', 0, 108, 380, 44, fills=[])
    words(q, 'Quality', 'Quality', 18, 13, size=14, weight=400)
    x = 380 - 18 - 4 * 56 - 3 * 3
    for i, choice in enumerate(('Auto', 'High', 'Medium', 'Low')):
        b = new('frame', q, 'Choice · ' + choice, x + i * 59, 0, 56, 44, fills=[{'type': 'solid', 'color': LIGHT if i == 0 else TILE}])
        w = words(b, choice, choice, 0, 15, size=12, color=INK if i == 0 else LIGHT)
        put(w, textAutoResize='height', width=56, textAlign='center')
    new('rectangle', q, 'Line', 18, 43, 344, 1, fills=[{'type': 'solid', 'color': '#50575E'}])
    note(f, label)
    return f

a = display('J08bn', 'J08h · Battle', "J08bn · The settings in the battle (J08h) on the tab Display. 'Range circles' is on by default; off, the yellow range ring and the red minimum ring "
            "of selected units and turrets are not drawn, at once. The selection mark stays, and so do the circles of placing a building and of aiming the Condor, Kestrel and Vulture. Kept on the device. (#524)")
b = display('J03aj', 'J03e · Hangar', "J03aj · The same tab Display in the hangar's settings sheet (J03e). The values are the battle's own (J08bn). (#524)")

# The board of the three tabs (page Settings and debug): the same row on Display, under Show frame rate.
screens_page = page
page = next(p['id'] for p in one('page.list') if p['name'].endswith('· Settings and debug'))
one('page.select', id=page)
sheets = next(k['id'] for k in kids(page) if k['name'] == 'Forged · Settings and debug')
board = kid(sheets, 'B / Settings · Display')
body = kid(kid(board, 'Settings sheet'), 'Body (scrolls)')
drop(*[k['id'] for k in kids(body) if k['name'].startswith('Range circles')])
parts = {k['name']: [] for k in kids(body)}
for k in kids(body): parts[k['name']].append(k['id'])
for i in parts['Toggle']:                      # Full screen's switch and its line move one row down
    if get(i)['y'] > 90: put(i, y=142)
put(parts['Full screen'][0], y=147)
for i in parts['Rectangle']:
    if get(i)['y'] > 120: put(i, y=177)
words(body, 'Range circles', 'Range circles', 18, 103, size=get(parts['Show frame rate'][0])['fontSize'], weight=400)
new('rectangle', body, 'Range circles line', 18, 133, 344, 1, fills=get(parts['Rectangle'][0])['fills'])
game = kid(sheets, 'B / Settings · Game')
def on_toggle(i):
    g = get(i)
    if g['name'] == 'Toggle': return i
    for c in g.get('children', []):
        hit = on_toggle(c['id'])
        if hit: return hit
model = on_toggle(game)
d = one('edit.duplicate', ids=[model], dx=0, dy=0, map=True)
t = d['map'][str(model)]
one('node.reparent', ids=[t], parent=body)
put(t, name='Range circles switch', x=310, y=98)
page = screens_page
one('page.select', id=page)

shown = {'J08bn': a, 'J03aj': b}              # code -> frame: the pictures to write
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
