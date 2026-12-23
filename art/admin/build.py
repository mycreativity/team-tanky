#!/usr/bin/env python3
# The design of the admin (#455): makes art/admin/figcraft/team-tanky-admin.figcraft anew, with the pictures and a prototype to click through.
#
#   python3 art/admin/build.py                 the real file
#   python3 art/admin/build.py --out DIR       everything in DIR instead (a try); --only A05,A08a for the pictures of some screens
#
# This script owns the WHOLE file: a change made by hand in the FigCraft app is lost at the next run. Change screens.py or kit.py instead.
# It stops when a text leaves its frame, lies on another text, or is hard to read on its ground. The game's own design is art/brand-v2.
import argparse, base64, io, json, os, re, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from PIL import Image
import kit
from screens import SHOWN, NOTES, W, H_

ap = argparse.ArgumentParser(); ap.add_argument('--out'); ap.add_argument('--only'); args = ap.parse_args()
CLI = os.environ.get('FIGCRAFT_CLI', '/Applications/FigCraft.app/Contents/MacOS/figcraft-cli')
OUT = os.path.abspath(args.out) if args.out else kit.HERE
SHOTS, FIG = os.path.join(OUT, 'screens'), os.path.join(OUT, 'figcraft')
for d in (SHOTS, FIG): os.makedirs(d, exist_ok=True)
FILE = os.path.join(FIG, 'team-tanky-admin.figcraft')

server = subprocess.Popen([CLI, 'mcp', '--headless', '--automation-read-root', OUT, '--automation-write-root', OUT], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
seq = 0
def rpc(method, params):
    global seq; seq += 1
    server.stdin.write(json.dumps({'jsonrpc': '2.0', 'id': seq, 'method': method, 'params': params}) + '\n'); server.stdin.flush()
    while True:
        line = server.stdout.readline()
        if not line: sys.exit('figcraft-cli stopped')
        a = json.loads(line)
        if a.get('id') == seq: return a
def one(command, **params):
    a = rpc('tools/call', {'name': 'run_command', 'arguments': {'command': command, 'params': params}}); r = a.get('result')
    if r is None or r.get('isError'): sys.exit(f'{command} {str(params)[:120]}: {str(a)[:600]}')
    return json.loads(r['content'][0]['text'])
rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'admin', 'version': '1'}})

# ---- checks on the plan, before anything is drawn
def lum(c):
    v = [int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)]; v = [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in v]
    return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]
def contrast(a, b): a, b = sorted((lum(kit.COLOURS.get(a, a)), lum(kit.COLOURS.get(b, b)))); return (b + .05) / (a + .05)
problems = []
def check(d, code, ground):
    if d.get('_skip'): return
    g = d.get('_fill') or ground
    if d['type'] == 'text' and contrast(d['_color'], g) < 4.5 and '· off' not in code: problems.append(f'{code}: "{d["text"][:40]}" {d["_color"]} on {g}: {contrast(d["_color"], g):.1f}')
    for k in d.get('children', []): check(k, code, g)
for c, s in SHOWN.items(): check(s, c, 'ground')

one('file.new', name='Wolfram Valley · Admin')
one('variable.createCollection', name='Admin', modes=['Forged'])
for n, v in kit.COLOURS.items(): one('variable.create', collection='Admin', name=n, type='color', value=v)
missing = []

images, trash = {}, []
def image(path):
    if path not in images:
        m = Image.open(path); b = io.BytesIO()
        if m.mode in ('RGBA', 'LA', 'P'): m = m.convert('RGBA')
        if max(m.size) > 1600: m.thumbnail((1600, 1600))
        m.save(b, 'PNG') if m.mode == 'RGBA' else m.convert('RGB').save(b, 'JPEG', quality=85)
        r = one('image.place', data=base64.b64encode(b.getvalue()).decode(), x=-9000, y=0); images[path] = r['image']; trash.append(r['id'])
    return images[path]
def plain(d):
    out = {k: v for k, v in d.items() if not k.startswith('_') and k != 'children'}
    if '_image' in d: out['props'] = {**d['props'], 'fills': [{'type': 'image', 'image': image(d['_image'][0]), 'mode': d['_image'][1]}]}
    if d.get('children'): out['children'] = [plain(k) for k in d['children']]
    return out
ids, links = {}, []
def match(d, r):
    d['_id'] = r['id']
    if d.get('_goto'): links.append((r['id'], d['_goto']))
    for a, b in zip(d.get('children', []), r.get('children', [])): match(a, b)

one('page.rename', id=one('page.list')[0]['id'], name='Admin · Screens')
rows, last = {}, None
for code, s in SHOWN.items(): rows.setdefault(code[:3], []).append(code)
for r, codes in enumerate(rows.values()):
    for c, code in enumerate(codes):
        p = plain(SHOWN[code]); p.update(x=c * (W + 160), y=r * (H_ + 200), select=False)
        match(SHOWN[code], one('node.create', **p)); ids[code] = SHOWN[code]['_id']
        one('annotation.add', id=ids[code], label=NOTES[code], category='Interaction')
if trash: one('edit.delete', ids=trash)
for i, to in links:
    if to in ids: one('node.set', ids=[i], props={'interactions': [{'trigger': {'type': 'onClick'}, 'actions': [{'type': 'navigate', 'dest': ids[to]}], 'transition': {'type': 'instant'}}]})
missing = [f['family'] for f in one('file.fontReport')['fonts'] if not f['available']]
if missing: sys.exit(f'install these from art/brand-v2/fonts first: {missing}')

# ---- checks on what FigCraft really drew: a text stays in its frames and off other texts
def walk(d, box, code, texts):
    if d.get('_skip'): return
    if d['type'] in ('text', 'frame'):
        b = one('node.get', id=d['_id'])['absoluteBounds']; b = (b['x'], b['y'], b['x'] + b['width'], b['y'] + b['height'])
        if d['type'] == 'text':
            real = kit.width(d['text'], d['_size'], d['_weight'], d['props']['fontFamily'])   # a box may be wider than its words
            if d.get('width') and '\n' not in d['text'] and real < b[2] - b[0]:
                a = d['props']['textAlign']; s = (b[2] - b[0] - real) * {'left': 0, 'center': .5, 'right': 1}[a]; b = (b[0] + s, b[1], b[0] + s + real, b[3])
            if b[0] < box[0] - 1 or b[1] < box[1] - 1 or b[2] > box[2] + 1 or b[3] > box[3] + 1: problems.append(f'{code}: "{d["text"][:40]}" leaves its frame by {[round(v) for v in (box[0] - b[0], box[1] - b[1], b[2] - box[2], b[3] - box[3])]}')
            texts.append((d['text'], b))
        else: box = b
    for k in d.get('children', []): walk(k, box, code, texts)
for code, s in SHOWN.items():
    if args.only and code not in args.only.split(','): continue
    t = []; walk(s, None, code, t) if not s.get('_skip') else None
    for i, (a, p) in enumerate(t):
        for b, q in t[i + 1:]:
            if p[0] < q[2] - 1 and q[0] < p[2] - 1 and p[1] < q[3] - 2 and q[1] < p[3] - 2: problems.append(f'{code}: "{a[:30]}" lies on "{b[:30]}"')
print(*problems, sep='\n'); print(len(problems), 'problems')

rpc('tools/call', {'name': 'run_command', 'arguments': {'command': 'file.save', 'params': {'path': FILE, 'overwrite': True}}})
def jpeg(png, q):
    o = io.BytesIO(); Image.open(io.BytesIO(png)).convert('RGB').save(o, 'JPEG', quality=q); return o.getvalue()
for code, i in ids.items():
    if args.only and code not in args.only.split(','): continue
    open(os.path.join(SHOTS, code + '.jpg'), 'wb').write(jpeg(base64.b64decode(one('file.export', ids=[i], format='png', scale=1.5)['data']), 88))
if not args.only:
    proto = os.path.join(FIG, 'prototype.html'); print(one('file.exportPrototypeHtml', path=proto).get('warnings'))
    html = open(proto, encoding='utf-8').read()
    html = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)', lambda m: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(m[1]), 85)).decode(), html)
    open(proto, 'w', encoding='utf-8').write(html)
server.stdin.close(); server.wait()
print(len(SHOWN), 'screens', os.path.getsize(FILE) // 1024, 'KB'); sys.exit(1 if problems else 0)
