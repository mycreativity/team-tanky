#!/usr/bin/env python3
# The player places the halls (#400): J08b shows an extension being placed beside the HQ, J08c what a tap on a tile does.
#
#   python3 art/brand-v2/halls_400.py
#
# Kept as a script for the reason given in condor_375.py: the journey screens live in the binary .figcraft and
# build.mjs would drop them. After a merge, take the other branch's .figcraft and run this again. It finds the frames by
# name and changes only their background, their words and their note.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
# The backgrounds are pictures of the game on Dry River with the halls placed: img/bg-halls-place.jpg and img/bg-halls-menu.jpg.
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

NOTES = {
 'J08b': "J08b \u00b7 Placing, the same for every building, the two extensions too (#400). An extension's outline starts beside the HQ, against its wall: Build at once and it stands there. Or drag it elsewhere, up to about 12 m from the HQ. Dragging the outline moves it, dragging beside it moves the map. The outline stays under the finger by the point it was grabbed at, at every size, and does not move until the finger does (#363). The arrow shows where units drive out. Turn is a quarter turn. When it does not fit, only the squares in the way turn rust, the reason stands beside the outline ('Too far from your HQ', 'Too close to a door') and Build is grey. Turn, Cancel and Build stand at the bottom right, where the tiles were, so they never cover the base.",
 'J08c': "J08c \u00b7 HQ selected. The dock at the bottom right shows what the HQ can build, in this order: the two extensions (on their tiles 'Wheeled' and 'Tracked'), Plant, Badger, Hornet. A tap on any tile starts placing it (J08b); an extension is no longer built at once in a fixed place (#400). Every tile has its picture on light steel and, on the dark foot, its name (white capitals, 12 px) above its price (yellow, 12 px) (#360). A price in red = not enough money yet; it turns yellow by itself when the money is there. Left of the dock the HQ's line: 'Power: 0 of 2 used'. The long-press tooltip and the screen reader use the full names.",
}

PLACE = {'14:54': '9:55', '150K': '300K', '+2.5K/s': '+4K/s', '1/20': '0/15', 'PLACE YOUR HQ': 'WHEELED EXTENSION',
         'Drag it, or tap a spot. The arrow shows the front.': 'Drag it, or tap a spot. Units drive out at the arrow.'}
MENU = {'14:38': '9:46', '+2.5K/s': '+4K/s', '1/20': '0/15'}
SCREENS = (('J08b', 'bg-halls-place.jpg', PLACE), ('J08c', 'bg-halls-menu.jpg', MENU))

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

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'halls_400', 'version': '1'}})
tool('open_file', path=FILE)
page = next(p['id'] for p in one('page.list') if p['name'].endswith('· Screens'))
one('page.select', id=page)
kids = lambda i: one('node.get', id=i).get('children') or []
frames = {}
for k in kids(page):
    m = re.match(r'(J08[bc]) ·', str(k.get('name')))
    if m: frames[m.group(1)] = k['id']
assert len(frames) == 2, frames

def texts(i, found):
    n = one('node.get', id=i)
    if n['type'] == 'TEXT': found[n['characters']] = n['id']
    for k in n.get('children') or []: texts(k['id'], found)
    return found

for key, picture, words in SCREENS:
    frame = frames[key]
    back = next(k['id'] for k in kids(frame) if k['name'] == 'Background')
    one('image.place', path=os.path.join(HERE, 'img', picture), target=back, mode='fill')
    while len(one('node.get', id=back)['fills']) > 1: one('fill.remove', ids=[back], index=0)
    found = texts(frame, {})
    for a, b in words.items():
        if a in found: one('node.set', ids=[found[a]], props={'characters': b})
        else: assert b in found, (key, a)  # an earlier run changed it already
    if one('node.get', id=frame).get('annotations'): one('annotation.edit', id=frame, index=0, label=NOTES[key])
    else: one('annotation.add', id=frame, label=NOTES[key])

tool('save_file', path=FILE)

def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

for key, i in sorted(frames.items()):
    png = base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data'])
    open(os.path.join(SHOTS, key + '.jpg'), 'wb').write(jpeg(png, 86))
if not args.no_prototype:
    print(one('file.exportPrototypeHtml', page=page, path=PROTO).get('warnings'))
    html = open(PROTO, encoding='utf-8').read()
    html = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
                  lambda m: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(m.group(1)), 80)).decode(), html)
    open(PROTO, 'w', encoding='utf-8').write(html)
server.stdin.close()
server.wait()
