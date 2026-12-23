#!/usr/bin/env python3
# The rank pictures as painted game characters (#451): the ten figures and portraits, on the page Ranks and on every screen that shows one.
#
#   python3 art/brand-v2/rank_pictures_451.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# Every layer that shows a rank is found by its picture: the page "Ranks" holds each rank's figure and portrait, and the same picture
# elsewhere is that rank. So screens that another branch adds are renewed too. OLD: three older copies with a picture of their own.
# The pictures come from tools/images/rank_pictures.py, as the game's. The five new ranks are not in the design yet: #452.
import argparse, base64, io, json, os, re, subprocess, sys

from PIL import Image

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tools', 'images'))
from rank_pictures import FINALS, NEW, figure, portrait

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
RANKS = [r for r in FINALS if r not in NEW]
OLD = {'b0c9073b1d': ('Avatar', 'rookie'), '3f1d5bf783': ('Figure', 'sergeant')}
EDGE = {'Edge · Hangar': 'S1', 'Edge · Loadout': 'S2', 'Edge · Unit page': 'S3', 'Edge · Battle': 'S4'}

def picture(node):
    """The picture that fills this layer (its hash), or None."""
    return next((f['image'] for f in node.get('fills') or [] if f.get('type') == 'image'), None)

def under(i):
    n = get(i)
    yield n
    for k in n.get('children', []): yield from under(k['id'])

def data(kind, rank):
    out = io.BytesIO()
    if kind == 'Avatar': portrait(rank).save(out, 'JPEG', quality=90)
    else: figure(rank).save(out, 'WEBP', quality=88, alpha_quality=95, method=6)
    return base64.b64encode(out.getvalue()).decode()

def resize(node, rank, where):
    """The layer in the new figure's shape. The hub, the name and J07 hold the width and the top; the Ranks page, J05d and J10c the height, the middle and the bottom."""
    w, h = figure(rank).size
    x, y, bw, bh = (node[k] for k in ('x', 'y', 'width', 'height'))
    if where == 'Ranks' or where.startswith(('J05d', 'J10c')):
        nw, nh, nx = round(bh * w / h), bh, None
        nx, ny = x + (bw - nw) / 2, y
    else:
        nw = 184 if where.startswith('J07') else bw           # versus.css: both the same size
        nh, ny = round(nw * h / w), y
        nx = x + bw - nw if x > 400 else x                    # the foe keeps his right side
    if abs(nw - bw) > 1 or abs(nh - bh) > 1: put(node['id'], x=nx, y=ny, width=nw, height=nh)

pages = {p['name'].split('· ')[-1]: p['id'] for p in one('page.list')}
one('page.select', id=pages['Ranks'])
ranks = [n for k in kids(pages['Ranks']) for n in under(k['id'])]
known = {}                                    # picture -> (kind, rank)
for n in ranks:
    for kind in ('Figure', 'Avatar'):
        for r in RANKS:
            if n['name'] == f'{kind} · {r.capitalize()}' and picture(n): known[picture(n)] = (kind, r)
assert len(known) == 2 * len(RANKS), known
def rank_of(n):
    p = picture(n)
    return p and (known.get(p) or next((v for old, v in OLD.items() if p.startswith(old)), None))

ready = {}
shown, changed = {}, 0                        # code -> frame: the pictures to write, also of changed screens of others
for name, p in pages.items():
    one('page.select', id=p)
    for top in kids(p):
        hits = [(n, rank_of(n)) for n in under(top['id'])]
        hits = [(n, who) for n, who in hits if who]
        for n, (kind, rank) in hits:
            if (kind, rank) not in ready: ready[kind, rank] = data(kind, rank)
            one('image.replace', ids=[n['id']], data=ready[kind, rank])
            if kind == 'Figure': resize(n, rank, name if name == 'Ranks' else top['name'])
            changed += 1
        if hits and name == 'Screens':
            code = next((c for start, c in EDGE.items() if top['name'].startswith(start)), top['name'].split(' ')[0])
            assert code not in shown, code
            shown[code] = top['id']
print(changed, 'layers on', len(shown), 'screens:', *shown)
one('page.select', id=page)
# ======================================================================================================================

# A screen on top of another one is invisible in `info`. This script moves no screen, so what it finds was there before: it tells and goes on.
boxes = {k['id']: (k['name'], get(k['id'])['absoluteBounds']) for k in kids(page)}
for i in shown.values():
    name, a = boxes[i]
    for j, (other, b) in boxes.items():
        if j != i and a['x'] < b['x'] + b['width'] and b['x'] < a['x'] + a['width'] and a['y'] < b['y'] + b['height'] and b['y'] < a['y'] + a['height']:
            print(f'"{name}" lies on "{other}" (it did before this script)')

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
