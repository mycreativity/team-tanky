#!/usr/bin/env python3
# One small insignia on each side of a unit and a smaller one on the flag (#450): new pictures of the game behind the hangar's and the
# battle's screens, and on the unit tiles.
#
#   python3 art/brand-v2/insignia_450.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# It only puts another picture in layers that exist, found by name; figures, portraits, words and buttons are not touched:
#   "Hangar (the live hall) · <picture>"   img/hall/<picture>.jpg: the live stage without its screens (as unit_colours_439.py)
#   "Picture · <unit>"                     img/units/<unit>-<camo>-<sticker>.webp: the game's own unit cards (src/journey/stage/cards.js, drawn
#                                          three times as large) in the look of the screen, as large as the picture they replace
#   "Background" of the screens in FIELD   img/bg-battle-*.jpg, img/bg-halls-*.jpg: the scenes of battle_410.py and halls_400.py, taken again
#   "one-base-rising.jpg" in J08z          the scene of one_base_385.py
# Left as they are: the pictures with an Owl (the game has no Owl on this branch), match-wide.jpg and the sheet J08aa (units too small),
# J08g's two tiles and J04q's Viper, Kestrel and Condor (they show no insignia), the thumbnails of the journey's map.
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

# ====  the change  ====================================================================================================
MARK = 'Hangar (the live hall) · '
EDGE = {'Edge · Hangar': 'S1', 'Edge · Loadout': 'S2', 'Edge · Unit page': 'S3', 'Edge · Battle': 'S4'}
# the look of a screen, by its code; every other screen shows the player's Woodland and Anchor
LOOK = {'J05a': 'woodland-wolf', 'J05b': 'desert-wolf', 'J05c': 'woodland-eagle', 'J05e': 'rust-wolf', 'J05f': 'desert-wolf'}
UNITS = ('jackal', 'bison', 'hare', 'beetle', 'lynx', 'scorpion', 'heron', 'rhino', 'mantis')
FIELD = {'J08a': 'bg-battle-start', 'J08b': 'bg-halls-place', 'J08c': 'bg-halls-menu', 'J08q': 'bg-halls-menu', 'J08ag': 'bg-halls-menu', 'J08d': 'bg-battle-hall',
         'J08e': 'bg-battle-fight', 'J08h': 'bg-battle-fight', 'J08i': 'bg-battle-fight', 'J08j': 'bg-battle-fight', 'J08f': 'bg-battle-attack', 'J08g': 'bg-battle-power',
         'S4': 'bg-battle-hq'}
shown = {}                                    # code -> frame: the pictures to write, also of changed screens of others
count = {'hall': 0, 'unit': 0, 'field': 0}

def code_of(name): return next((c for start, c in EDGE.items() if name.startswith(start)), name.split(' ')[0])

def fresh(kind, layer, file):
    """The picture `file` in an existing layer: its place, size and name stay."""
    one('image.replace', ids=[layer], data=base64.b64encode(open(os.path.join(IMG, file), 'rb').read()).decode())
    count[kind] += 1

def under(i):
    for k in kids(i):
        yield k
        yield from under(k['id'])

def units(top, code):
    """The unit tiles below `top`; True when there are any."""
    found = [(k['id'], k['name'][len('Picture · '):].lower()) for k in under(top) if k['name'].startswith('Picture · ')]
    found = [(i, unit) for i, unit in found if unit in UNITS]
    for i, unit in found: fresh('unit', i, f'units/{unit}-{LOOK.get(code, "woodland-anchor")}.webp')
    return bool(found)

frames = {code_of(f['name']): f['id'] for f in kids(page) if f['type'] == 'FRAME' and not f['name'].startswith('Flow')}
missing = set(FIELD) - set(frames)
if missing: sys.exit(f'no screen {missing}')
for code, f in frames.items():
    changed = False
    for k in kids(f):
        if k['name'].startswith(MARK):
            fresh('hall', k['id'], f'hall/{k["name"][len(MARK):]}.jpg'); changed = True
        elif k['name'] == 'Background' and code in FIELD:
            fresh('field', k['id'], FIELD[code] + '.jpg'); changed = True
    if code == 'J08z':
        fresh('field', next(k['id'] for k in under(f) if k['name'] == 'one-base-rising.jpg'), 'one-base-rising.jpg'); changed = True
    if code != 'J08g' and units(f, code): changed = True
    if changed: shown[code] = f

masters = next(p['id'] for p in one('page.list') if p['name'].endswith('· Components'))
one('page.select', id=masters)
units(masters, '')
one('page.select', id=page)
print(len(shown), 'screens;', count)
# ======================================================================================================================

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
