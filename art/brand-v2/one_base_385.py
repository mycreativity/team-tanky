#!/usr/bin/env python3
# One base (#385): J08z shows what a player sees now that the HQ and its halls are one building, and the end cards name only the HQ.
#
#   python3 art/brand-v2/one_base_385.py
#
# Kept as a script for the reason given in condor_375.py: the journey screens live in the binary .figcraft and build.mjs would drop them.
# After a merge, take the other branch's .figcraft and run this again; it removes what an earlier run made first.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
# The pictures are of the game itself on Dry River: img/one-base-*.jpg.
import argparse, base64, io, json, os, re, subprocess, sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
C = os.environ.get('FIGCRAFT_CLI', '/Applications/FigCraft.app/Contents/MacOS/figcraft-cli')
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

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'one_base_385', 'version': '1'}})
tool('open_file', path=FILE)
page = next(p['id'] for p in one('page.list') if p['name'].endswith('· Screens'))
one('page.select', id=page)
INK, GREY = '#F1ECE2', '#A8A296'
get = lambda i: one('node.get', id=i)
kids = lambda i: get(i).get('children') or []
def new(type, parent, name, x, y, w=None, h=None, text=None, **props):
    p = {'type': type, 'parent': parent, 'name': name, 'x': x, 'y': y, 'props': props, 'select': False}
    if w is not None: p['width'] = w
    if h is not None: p['height'] = h
    if text is not None: p['text'] = text
    return one('node.create', **p)['id']
def text(parent, s, x, y, w=None, size=13.5, color=INK, weight=400, font='Chivo'):
    props = dict(fontFamily=font, fontWeight=weight, fontSize=size, fill=color, textAlign='left')
    if w: props['textAutoResize'] = 'height'
    return new('text', parent, s[:60], x, y, w, None, s, **props)
title = lambda parent, s, x, y: text(parent, s, x, y, None, 22, INK, 900, 'Big Shoulders Display')
def picture(parent, file, x, y, w, h):
    r = new('rectangle', parent, file, x, y, w, h, cornerRadius=6)
    one('image.place', path=os.path.join(HERE, 'img', file), target=r, mode='fill')
    while len(get(r)['fills']) > 1: one('fill.remove', ids=[r], index=0)

for k in kids(page):
    if k['name'].startswith('J08z ·'): one('edit.delete', ids=[k['id']])

Z = new('frame', page, 'J08z · Battle · one base: the HQ and its halls', 6468, 15060, 1240, 880, fill='#23272B')
title(Z, 'ONE BASE: THE HQ AND ITS HALLS', 24, 18)
picture(Z, 'one-base-ring.jpg', 24, 60, 590, 272.5)
text(Z, 'A tap on any part attacks the base', 24, 342, None, 14, INK, 700)
text(Z, 'An orange ring goes round all of it, 0.7 seconds, then it is gone. The same ring for a Plant, a turret and a drone’s target. Red when the order is refused. On a hall of your own a tap still opens its units.', 24, 362, 590, 13.5, GREY)
picture(Z, 'one-base-rising.jpg', 626, 60, 590, 272.5)
text(Z, 'One health bar, over the HQ', 626, 342, None, 14, INK, 700)
text(Z, 'It is the health of the whole base, and so is the bar beside the clock. A hall has no bar; while it is built its dark slot shows how far it is. “No power” stays on the hall itself.', 626, 362, 590, 13.5, GREY)
title(Z, 'WHEN THE BASE FALLS', 24, 450)
for n, (when, what) in enumerate((('0 s', 'the HQ blows up'), ('0.5 s', 'the first hall goes'), ('1.1 s', 'the second hall goes'), ('4 s', 'three ruins burn; then the end card'))):
    picture(Z, f'one-base-fall-{n + 1}.jpg', 24 + n * 300, 488, 292, 135)
    text(Z, when, 24 + n * 300, 630, None, 14, INK, 700)
    text(Z, what, 24 + n * 300 + (34 if n in (0, 3) else 46), 630.5, None, 13.5, GREY)
title(Z, 'THE WORDS', 24, 672)
WORDS = [('A hit on a hall', 'Your HQ is under attack   (was: Your Wheeled extension is under attack)'),
         ('The end card', 'Their HQ is gone.   (the halls are not named)'),
         ('How to play', 'Tap the enemy HQ to attack it. You must see it to hit it. Its extensions are part of it: a hit on one is a hit on the HQ, and they fall together.'),
         ('Help, the HQ', 'Hp 2000. Its extensions are part of it: one health, and they fall with it.'),
         ('Help, a hall', 'Part of the HQ: a hit on it is a hit on the HQ.')]
for n, (where, words) in enumerate(WORDS):
    text(Z, where, 24, 712 + n * 26, 150, 13.5, GREY, 700)
    text(Z, words, 180, 712 + n * 26, None, 13.5, INK)
one('node.set', ids=[Z], props={'height': 712 + len(WORDS) * 26 + 16})
one('annotation.add', id=Z, category='custom-1', label='J08z · One base (#385). The HQ and its two halls are one building: one health (2000), one target, one ring, one bar. A hit on a hall is a hit on the HQ. When the HQ goes, the halls go after it, half a second and about a second later; which one is first differs per battle and is the same on both phones. A hall that nobody of your side has seen yet is not drawn.')

# the end card names only the HQ
changed = []
def words(i, a, b):
    n = get(i)
    if n['type'] == 'TEXT' and n.get('characters') == a:
        one('node.set', ids=[i], props={'characters': b}); changed.append(i)
    for k in n.get('children') or []: words(k['id'], a, b)
card = {m.group(1): k['id'] for k in kids(page) if (m := re.match(r'(J09[ab]) ·', k['name']))}
words(card['J09a'], 'Their HQ, Workshop and Tank Works are gone.', 'Their HQ is gone.')

tool('save_file', path=FILE)

def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

for key, i in [('J08z', Z), ('J09a', card['J09a'])]:
    png = base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data'])
    open(os.path.join(SHOTS, key + '.jpg'), 'wb').write(jpeg(png, 86))
print('end card changed:', len(changed))
if not args.no_prototype:
    print(one('file.exportPrototypeHtml', page=page, path=PROTO).get('warnings'))
    html = open(PROTO, encoding='utf-8').read()
    html = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
                  lambda m: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(m.group(1)), 80)).decode(), html)
    open(PROTO, 'w', encoding='utf-8').write(html)
server.stdin.close()
server.wait()
