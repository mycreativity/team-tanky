#!/usr/bin/env python3
# The balance of all units and prices (#501): what a second earns (every battle screen), the prices of the Plant and the turrets (the HQ's dock), the power one Plant gives, the Bison's damage a second (J04e, J04v), the hint about
# the Plant (J08g, J08aa), the words beside the HQ's dock clear of the log (J08az, new) an edge marker beside the battle's word (J08am), and that a Viper
# needs somebody to see for it (J04j).
#
#   python3 art/brand-v2/balance_501.py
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
OWN = {'J08az': 'J08az · Battle · HQ selected, short of power: two lines beside the log'}

for name in OWN.values():                      # what an earlier run made goes first, so a second run makes no doubles
    drop(*[k['id'] for k in kids(page) if k['name'] == name])

shown = {}
code = lambda name: name.split(' · ')[0]
def text(i): return get(i).get('characters') or ''
def show(frame): shown[{'Edge': 'S4'}.get(code(get(frame)['name']), code(get(frame)['name']))] = frame
def walk(i):
    yield (n := get(i))
    for k in n.get('children', []): yield from walk(k['id'])

# What a second earns: 5000 at 0:00 to 7000 at 10:00 (4000 to 6000 before), double in the final phase. No new value is an old one too, so a second run changes nothing.
RATE = {'+4K/s': '+5K/s', '+4.4K/s': '+5.4K/s', '+4.5K/s': '+5.5K/s', '+5.2K/s': '+6.2K/s', '+10.8K/s': '+12.8K/s', '+11K/s': '+13K/s', '+11.8K/s': '+13.8K/s', '+12K/s': '+14K/s'}
PRICE = {'Tile · PLANT': '60K', 'Tile · BADGER': '120K', 'Tile · HORNET': '160K'}
MONEY = {'172K': '152K', '167K': '147K'}       # so that the Hornet of 160K is still the one that costs too much
HINT = ('Power is used up: build a Plant', 'Turrets need power: build a Plant first')

screens_unit = [find('J04e · Unit'), find('J04v · Unit')]
screens = [k['id'] for k in kids(page) if re.match(r'J08|Edge · Battle', k['name'])]
for f in screens:
    rates = [i for i in one('node.find', root=f, type='text', text='K/s', limit=20)['ids']]
    for i in rates:
        if get(f)['name'].startswith('J08y'): break
        if text(i) in RATE: put(i, characters=RATE[text(i)]); show(f)
    for i in one('node.find', root=f, type='text', text=HINT[0], limit=9)['ids']:
        put(i, characters=text(i).replace(*HINT)); show(f)
    docks = [n for n in walk(f) if n['name'] == 'Dock/Actions'] if any(one('node.find', root=f, type='text', text='HORNET', limit=1)['ids']) else []
    for d in docks:
        for tile in kids(d['id']):
            if tile['name'] in PRICE: put([k for k in kids(tile['id']) if 'characters' in get(k['id'])][-1]['id'], characters=PRICE[tile['name']]); show(f)
        for n in walk(f):
            if n.get('characters') in MONEY: put(n['id'], characters=MONEY[n['characters']])

# A Plant makes 2 (4 before): one Plant and the HQ feed 4. J08w and J08x use 5 of 6: that is two Plants, so it stays.
for f in screens:
    for q in (' / 6', 'of 6 used'):
        for i in one('node.find', root=f, type='text', text=q, limit=20)['ids']:
            if not text(i).startswith('5'): put(i, characters=text(i).replace(' / 6', ' / 4').replace('of 6 used', 'of 4 used')); show(f)

parts = next(p['id'] for p in one('page.list') if p['name'].endswith('· Components'))
one('page.select', id=parts)
for i in one('node.find', root=parts, type='text', text='2 / 6', limit=20)['ids']: put(i, characters='2 / 4')
one('page.select', id=page)

# J08y has every state of the bar, among them 5.4K at 7:00, which is a new value elsewhere: its six are set in order.
y = find('J08y · Battle')
for i, s in zip(sorted(one('node.find', root=y, type='text', text='K/s', limit=20)['ids'], key=lambda i: get(i)['absoluteBounds']['y']), ('+5K/s', '+6.2K/s', '+6.4K/s', '+13K/s', '+13.8K/s', '+14K/s'), strict=True): put(i, characters=s)
show(y)

# The Bison fires once in 2.9 s, not 2.6: its damage a second on the unit page.
for i in screens_unit:
    for t in one('node.find', root=i, type='text', text='19.2 /s', limit=9)['ids']: put(t, characters='17.2 /s', name='17.2 /s')
    row = [get(k) for k in one('node.find', root=i, type='text', text='17.2 /s', limit=9)['ids']]
    for n in walk(i):
        if n['name'] == 'Value' and any(abs(n['absoluteBounds']['y'] - r['absoluteBounds']['y'] - 5) < 2 for r in row): put(n['id'], width=95)
    show(i)

# J08az: the HQ's words in two lines, always right of the log.
f = copy('J08c · Battle', OWN['J08az'])
line = next(n for n in walk(f) if (n.get('characters') or '').startswith('Power: '))
put(line['id'], characters='Power: 3 of 2 used\nStopped: Badger', name='Power, and what stopped', y=line['y'] - 8)
log = one('edit.duplicate', ids=[kid(find('J08ao · Battle'), 'Battle log')], map=True)['map']
log = next(iter(log.values()))
one('node.reparent', ids=[log], parent=f)
put(log, x=0, y=228)
SAID = [('7:31', 'You', 'built a Hare'), ('7:29', 'Your Lynx', 'is destroyed'), ('7:20', 'Your Plant', 'is under attack'), ('7:18', 'Your Plant', 'is destroyed'), ('7:18', 'Your Badger', 'has no power')]
lines = sorted((n for n in kids(log) if n['name'].startswith('Line')), key=lambda n: -int(n['name'].split()[1]))
drop(*[n['id'] for n in lines[:len(lines) - len(SAID)]])
for row, said in zip(lines[-len(SAID):], SAID):
    for k, s in zip(kids(row['id']), said): put(k['id'], characters=s, name=s)
    who, what = (get(k['id']) for k in kids(row['id'])[1:3])
    put(what['id'], x=who['x'] + who['width'] + 4)
for n in walk(f):
    if re.fullmatch(r'\d:\d\d', n.get('characters') or '') and n['fontSize'] > 14: put(n['id'], characters='7:18')
note(f, "J08az · Your HQ is selected while you are short of power (#501). The words beside the dock take two lines: the power, and under it what stopped. They stand between the log and the dock and never run over the log; with "
        "too little room there they go above the dock. Building a Plant, or taking a building down, brings the power back.")

# J08am: a marker at the foot of the screen stands beside the battle's word, not on it.
am = find('J08am · Battle')
drop(*[k['id'] for k in kids(am) if k['name'].startswith('Edge marker')])
mark = next(iter(one('edit.duplicate', ids=[next(k['id'] for k in kids(find('J08ai · Battle')) if k['name'].startswith('Edge marker'))], map=True)['map'].values()))
one('node.reparent', ids=[mark], parent=am)
word = next(get(k['id']) for k in kids(am) if k['name'] == 'Word')
put(mark, name='Edge marker · beside the word (#501)', x=word['x'] + word['width'] + 8, y=390 - 44)
show(f); show(am)

# J04j: a gun fires only at what its side sees, so the Hare lets the Viper shoot further; the Viper gets its card.
t = find('J04j · Texts')
drop(*[k['id'] for k in kids(t) if k['name'] == 'Panel (glass) · Viper · field'])
for i in one('node.find', root=t, type='text', text='Beetle and Scorpion: they', limit=9)['ids']: put(i, characters='Beetle, Viper and Scorpion: they fire at what the Hare sees.')
src = get(kid(t, 'Panel (glass) · Lynx · field'))
v = one('edit.duplicate', ids=[src['id']], dx=992 - src['x'], dy=306 - src['y'], map=True)['map'][str(src['id'])]
put(v, name='Panel (glass) · Viper · field')
says = ['VIPER', 'MEDIUM · AMBUSH', None, 'Park it where Bisons will come, and leave it. After 5\xa0s it is set up and hidden. It fires by itself at Bisons first, then medium units.',
        None, 'A Hare in front: the Viper sees 50\xa0m and shoots 70\xa0m. A Lynx keeps Hares off.',
        None, 'Each shot shows it for 4\xa0s. Blind inside 15\xa0m; fast Hares dodge it.']
top = None
for k, word_ in zip([get(k['id']) for k in kids(v) if 'characters' in get(k['id'])], says, strict=True):
    if word_: put(k['id'], characters=word_, name=word_)
    if k['y'] > 60:                              # the texts under each other, 6 px between two parts
        top = k['y'] if top is None else top
        put(k['id'], y=top)
        top += get(k['id'])['height'] + (6 if word_ else -1.5)
show(t)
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
