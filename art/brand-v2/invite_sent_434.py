#!/usr/bin/env python3
# After sharing the invite link (#434): the message 12 on J11e, and the notes of J11a, J11b and J11e.
#
#   python3 art/brand-v2/invite_sent_434.py
#
# Kept as a script for the reason given in friends_391.py; after a run of that one (it makes J11 anew), run this again.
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

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'invite_sent_434', 'version': '1'}})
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

SAY = 'Invite sent. You will be notified when your friend is in.'

def message(parent, s, x, y, w):
    m = new('frame', parent, 'Message', x, y, w, 40, fill='#1C1F22F2', stroke='#50575E', strokeWeight=1, strokeAlign='inside', cornerRadius=8, cornerStyle='chamfer', clip=False)
    text(m, s, 0, 11, w, 14, align='center')
    return m

# ---- J11e: 12, after sharing
e, a, b = find('J11e '), find('J11a '), find('J11b ')
drop(*[k['id'] for k in kids(e) if k['name'].startswith('12 ·') or any(t.get('characters') == SAY for t in k.get('children', []))]) if any(k['name'].startswith('12 ·') for k in kids(e)) else None
put(e, height=850)
text(e, '12 · You shared your link: back in the hangar, for 6 seconds', 16, 756, None, 13, '#A8A296')
message(e, SAY, 16, 778, 440)

def add(frame, old, new_):
    label = get(frame)['annotations'][0]['label']
    if new_ not in label: note(frame, label.replace(old, new_) if old else label + new_)
    assert new_ in get(frame)['annotations'][0]['label'], label
add(a, 'after it the player is back here and nothing waits.', 'after it the player is back in the hangar with the message 12 of J11e, and nothing waits; closed without a choice, the player stays here.')
add(b, None, ' After sharing: the hangar, as on J11a.')
add(e, None, ' 12: after the share sheet of Invite a friend; the text is the owner\'s (#434).')

tool('save_file', path=FILE)

def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

shots = [('J11e', e)]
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
