#!/usr/bin/env python3
# The result stands over the battlefield (#454): J09a to J09f get the ruins of the battle behind the card, and J09g is the result without its battle.
#
#   python3 art/brand-v2/result_field_454.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# The backgrounds img/result-field-*.jpg are pictures of the game itself (level valley_04, preset high, 844 x 390 at 2x) without card and shade.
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
OWN = {'J09g': 'J09g · End · the result without its battle'}     # the screens this script makes: code -> full name

for name in OWN.values():                      # what an earlier run made goes first, so a second run makes no doubles
    drop(*[k['id'] for k in kids(page) if k['name'] == name])

def layer(frame, name): return next(k['id'] for k in kids(frame) if k['name'] == name)

def side(*stops):
    """The shade under the card: dark on the left, gone where the ruins lie. `stops`: (alpha, place)."""
    return lambda c: {'type': 'gradient', 'kind': 'linear', 'from': [0, 0.5], 'to': [1, 0.5], 'width': [0, 1.5], 'stops': [paint(c, a, p) for a, p in stops]}

def paint(color, alpha, position):
    r, g, b = (int(color[i:i + 2], 16) / 255 for i in (1, 3, 5))
    return {'position': position, 'color': {'r': r, 'g': g, 'b': b, 'a': alpha}}

def around(rx, ry, inner, outer):
    """The mood: an oval round the ruins at 74% and 52%, `inner` and `outer` as (colour, alpha, place)."""
    return {'type': 'gradient', 'kind': 'radial', 'from': [0.74, 0.52], 'to': [0.74 + rx, 0.52], 'width': [0.74, 0.52 + ry], 'stops': [paint(*inner), paint(*outer)]}

# The game has the same numbers: --j-end-win, --j-end-loss and --j-end-draw in src/journey/journey.css. The first fill is the lowest.
MOOD = {
    'win': [around(0.75, 0.95, ('#F5A628', 0, 0.45), ('#D67814', 0.3, 1)), side((0.5, 0), (0.34, 0.48), (0, 0.66))('#140E06')],
    'loss': [around(0.7, 0.9, ('#1A3052', 0.2, 0.4), ('#0A1220', 0.5, 1)), side((0.62, 0), (0.46, 0.48), (0.04, 0.66))('#080C12')],
    'draw': [around(0.75, 0.95, ('#3C3E42', 0.14, 0.45), ('#101112', 0.4, 1)), side((0.5, 0), (0.34, 0.48), (0, 0.66))('#101112')],
}

def picture(name): return base64.b64encode(open(os.path.join(IMG, f'result-field-{name}.jpg'), 'rb').read()).decode()

def behind(frame, field, mood):
    one('image.replace', ids=[layer(frame, 'Background')], data=picture(field))
    put(layer(frame, 'Shade'), fills=MOOD[mood])

def line(frame, now, *was):
    """One text on the card, found by what it says now or said before."""
    says = {get(k['id'])['characters']: k['id'] for k in kids(layer(frame, 'End card')) if k['type'] == 'TEXT'}
    i = next(says[s] for s in (*was, now) if s in says)
    put(i, characters=now, name=now)

def say(frame, code, text, was=None):
    """This issue's part of the note, after what the earlier ones said; `was` (a pattern) is no longer true and goes."""
    label = (get(frame).get('annotations') or [{'label': code + ' ·'}])[0]['label'].split(' (#454)')[0]
    note(frame, (re.sub(was, '', label) if was else label) + ' (#454) ' + text)

a, b, c, d, e, f = (find(f'J09{x} ') for x in 'abcdef')
for frame, field in ((a, 'win'), (b, 'loss'), (c, 'draw'), (d, 'win'), (e, 'win'), (f, 'win')): behind(frame, field, field)

g = one('edit.duplicate', ids=[a], dx=0, dy=6 * 460, map=True)['map'][str(a)]
put(g, name=OWN['J09g'], interactions=[])
one('image.replace', ids=[layer(g, 'Background')], data=picture('hangar'))

# what the game says since the HQ decides (#294), and a draw that fits its picture: on the clock, no HQ fell
line(b, 'Your HQ is gone. They did more damage, too.', 'Your base is gone. They did more damage, too.')
line(c, 'Time is up. The damage is equal.', 'Both bases fell in the same moment.')
line(c, 'BATTLE RESULT · AFTER 10:00', 'BATTLE RESULT · AFTER 8:20')
line(c, 'Base damage done', 'Damage done')
line(c, '640', '9.6K')
line(c, '640', '9.2K')

say(a, 'J09a', 'Behind the card is the battlefield itself, not a picture: the view stands beside the card on the HQ that fell and moves on very slowly for a minute (not with reduced motion). '
    'Its fires burn for 45 seconds and then go out; after two minutes the picture stands still. The clock, the bars, the markers and the hints of the battle are gone. A soft warm shade at the edges; '
    'nothing lies over the ruins. After the time, or when the other left, the same: his HQ falls. On a phone narrower than 740 the card is 380 wide and stands at 16, and the view stands a little wider, so that the HQ is seen whole.',
    r' ?The battle stays visible behind the card for 2 seconds before the picture fades in\.')
say(b, 'J09b', 'As J09a: your own HQ in ruins, in a cold, darker shade. Who leaves the battle gets the card at once, and behind it the place where most was destroyed until then, as on J09c: his HQ does not fall for him.')
say(c, 'J09c', 'A draw blows up no HQ: the view goes to the place where most was destroyed (ruins count most, then burnt spots, then craters), with a few fires on it; was nothing destroyed, it stays where you looked. '
    'A grey, quiet shade. The same for a battle that the server stopped.')
for frame, code in ((d, 'J09d'), (e, 'J09e'), (f, 'J09f')): say(frame, code, 'The battlefield stays behind the card as on J09a, for as long as you wait.')
note(g, 'J09g · The same card without its battle: the app was closed or the battle gone before the result was seen. Behind it stands your own hangar, with its buttons and bars away, in the shade of the ending. '
        'The card and its buttons do the same as on J09a to J09f. (#454)')

# ---- the map of the journey: these pictures anew, J09g under J09f and the rewards one place lower
def export(i, scale): return base64.b64decode(one('file.export', ids=[i], format='png', scale=scale)['data'])
def small(i):
    out = io.BytesIO()
    Image.open(io.BytesIO(export(i, 0.75))).convert('RGB').save(out, 'JPEG', quality=84)
    return base64.b64encode(out.getvalue()).decode()
flow = find('Flow ·')
def in_map(): return {k['name']: k['id'] for k in kids(flow) if k['name'].startswith('Screen · ')}
m = in_map()
if 'Screen · J09g' not in m:
    texts = [(k['id'], get(k['id'])) for k in kids(flow) if k['type'] == 'TEXT']
    def captions(rect):
        r = get(rect)
        return [(i, n) for i, n in texts if abs(n['y'] - r['y'] - 102) < 3 and r['x'] - 2 < n['x'] < r['x'] + 60]
    last = m['Screen · J09f']
    x, y, under = get(last)['x'], get(last)['y'], captions(last)
    for code in ('J10a', 'J10b', 'J10c', 'J10d'):
        r = m['Screen · ' + code]
        for i, n in captions(r): put(i, y=n['y'] + 140)
        put(r, y=get(r)['y'] + 140)
    for i, n in [(last, get(last))] + under:
        made = one('edit.duplicate', ids=[i], dx=0, dy=140, map=True)['map'][str(i)]
        if i == last: put(made, name='Screen · J09g')
        elif n['characters'] == 'J09f': put(made, characters='J09g', name='J09g')
        else: put(made, characters='Without its battle', name='Without its battle')
    lowest = max(get(k['id'])['y'] + get(k['id'])['height'] for k in kids(flow))
    put(flow, height=max(get(flow)['height'], lowest + 34))
m = in_map()
shown = {'J09a': a, 'J09b': b, 'J09c': c, 'J09d': d, 'J09e': e, 'J09f': f, 'J09g': g}
for code, frame in shown.items(): one('image.replace', ids=[m['Screen · ' + code]], data=small(frame))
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
