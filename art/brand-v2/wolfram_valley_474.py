#!/usr/bin/env python3
# The game is called Wolfram Valley (#474): the wordmark on the Atoms page, J00a, J00b, J00c, J01 and J11g, the notifications of J11e.
#
#   python3 art/brand-v2/wolfram_valley_474.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# Copied from .claude/skills/figcraft-design/template.py. It only sets values, so a second run changes nothing.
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
before = {k['id']: k['name'] for k in kids(page)}
places = {i: get(i)['absoluteBounds'] for i in before}
WAS, NOW = ('Team', 'Tanky'), ('Wolfram', 'Valley')
atoms = next(p['id'] for p in one('page.list') if p['name'].endswith('· Atoms'))

def under(i):
    """Every layer below i."""
    for k in kids(i):
        yield k
        yield from under(k['id'])

def say(i, s, **props): put(i, characters=s, name=s, **props)

def wordmark(mark, size=None, width=None):
    """The two words of one Wordmark, at a font size or as wide as `width` (never larger than it was)."""
    row = kid(mark, 'Row')
    words_ = [k['id'] for k in kids(row) if k['name'] in WAS + NOW]
    assert len(words_) == 2, (mark, words_)
    for i, s in zip(words_, NOW): say(i, s, **({'fontSize': size} if size else {}))
    if width:
        for i in words_: put(i, fontSize=60)
        size = int(60 * width / get(row)['width'] * 2) / 2
        for i in words_: put(i, fontSize=size)

def screen(start, **size):
    f = find(start)
    for k in list(under(f)):
        if k['name'] == 'Wordmark': wordmark(k['id'], **size)
    return f

for k in list(under(atoms)):
    if k['name'] == 'Wordmark': wordmark(k['id'], size=54 if k['height'] > 40 else 28)
    if k['name'] in ('TEAM TANKY', 'WOLFRAM VALLEY'): say(k['id'], 'WOLFRAM VALLEY')

shown = {}
for code, start in {'J00a': 'J00a · ', 'J00b': 'J00b · ', 'J00c': 'J00c · '}.items(): shown[code] = screen(start, size=54)
shown['J01'] = screen('J01 · ', size=56)      # stays left of the tank's gun

f = shown['J11g'] = find('J11g · ')
for p in kids(f):
    if not p['name'].startswith('Page · '): continue
    wordmark(kid(p['id'], 'Wordmark'), **({'width': 342} if get(p['id'])['width'] < 400 else {'size': 56}))
    for b in kids(p['id']):
        if b['name'] in ('Button · OPEN TEAM TANKY', 'Button · OPEN WOLFRAM VALLEY'):
            put(b['id'], name='Button · OPEN WOLFRAM VALLEY')
            for x in kids(b['id']):
                if x['type'] == 'TEXT': say(x['id'], 'OPEN WOLFRAM VALLEY')
old = get(f).get('annotations') or []
if old and 'Tanky' in old[0]['label']: note(f, old[0]['label'].replace('Team Tanky', 'Wolfram Valley'))

f = shown['J11e'] = find('J11e · ')
for k in list(under(f)):
    if k['name'] in ('Team Tanky · now', 'Wolfram Valley · now'): say(k['id'], 'Wolfram Valley · now')
# ======================================================================================================================

# This script moves no screen (J11e and J11f lay on each other by 30 px before it): stop when a frame has another place or size.
moved = [n for i, n in before.items() if get(i)['absoluteBounds'] != places[i]]
if moved: sys.exit(f'moved or resized: {moved}; nothing was saved')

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
