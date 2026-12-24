#!/usr/bin/env python3
# The hub's plates (#436): nothing stands on a plate's bevelled rim any more. A steel star coin for the nut, the profile plate and Change look laid
# out on the flat part of their plate, a squarer Loadout with a thinner rim. Also makes the coin's picture for the game.
#
#   python3 art/brand-v2/plates_436.py
#
# Kept as a script for the reason given in condor_375.py. After a merge, take the other branch's .figcraft and run this again: it finds
# layers by frame and layer name and sets every one to the same place, so running it twice changes nothing.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
import argparse, base64, io, json, math, os, re, subprocess, sys

from PIL import Image, ImageDraw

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

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'plates_436', 'version': '1'}})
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

def b64(img):
    out = io.BytesIO()
    img.save(out, 'PNG')
    return base64.b64encode(out.getvalue()).decode()

GAME = os.path.join(HERE, '..', '..', 'assets', 'ui', 'journey')
asset = lambda name: Image.open(os.path.join(GAME, name + '.webp')).convert('RGBA')

# ---- the pictures, as ui.css puts them together
def coin(size=96, k=8):
    """The parts coin, of steel: the money of a battle is the yellow one. On a 24 x 24 grid: a dark edge, a lit face, a ring and a star."""
    n = size * k
    u = n / 24
    disc = lambda d, x, y, r, **kw: d.ellipse([(x - r) * u, (y - r) * u, (x + r) * u, (y + r) * u], **kw)
    out = Image.new('RGBA', (n, n))
    d = ImageDraw.Draw(out)
    disc(d, 12, 12, 11.3, fill='#14181C')
    disc(d, 12, 12, 10.3, fill='#626E78')
    face = Image.new('RGBA', (1, n))
    stops = [(0, (246, 249, 251)), (.5, (178, 188, 196)), (1, (98, 110, 120))]
    for y in range(n):
        t = min(1, max(0, (y / u - 1.9) / 19.2))
        a, b = (stops[0], stops[1]) if t < .5 else (stops[1], stops[2])
        f = (t - a[0]) / .5
        face.putpixel((0, y), tuple(round(p + (q - p) * f) for p, q in zip(a[1], b[1])) + (255,))
    mask = Image.new('L', (n, n))
    disc(ImageDraw.Draw(mask), 12, 11.5, 9.6, fill=255)
    out.paste(face.resize((n, n)), (0, 0), mask)
    disc(d, 12, 11.7, 8, outline='#626E78', width=round(.9 * u))
    r = lambda i: 5.8 * (.42 if i % 2 else 1)
    d.polygon([((12 + r(i) * math.sin(i * math.pi / 5)) * u, (12 - r(i) * math.cos(i * math.pi / 5)) * u) for i in range(10)], fill='#2E3840')
    return out.resize((size, size), Image.LANCZOS)

def steel(w, h, flip=False):
    """The plate without weld seams: the short file's two ends, the even middle and whole bolts between them."""
    ends, face, bolts = asset('plate-steel-s'), asset('plate-steel-face'), asset('plate-steel-bolts')
    W, H, L, R = round(w * 216 / h), 216, 192, 193
    out = Image.new('RGBA', (W, H))
    mid = W - L - R
    out.paste(ends.crop((L, 0, ends.width - R, H)).resize((mid, H), Image.LANCZOS), (L, 0))
    layer = Image.new('RGBA', (mid, H))
    layer.paste(face, ((mid - face.width) // 2, 0))
    fade = Image.new('L', (mid, 1))
    for x in range(mid): fade.putpixel((x, 0), round(255 * min(1, x / 30, (mid - 1 - x) / 30)))
    clear = Image.new('RGBA', (mid, H))
    clear.paste(layer, (0, 0), fade.resize((mid, H)))
    out.alpha_composite(clear, (L, 0))
    count = mid // bolts.width
    for i in range(count):
        gap = (mid - count * bolts.width) / (count - 1) if count > 1 else 0
        x = i * (bolts.width + gap) if count > 1 else (mid - bolts.width) / 2
        out.alpha_composite(bolts, (L + round(x), 0))
    out.paste(ends.crop((0, 0, L, H)), (0, 0))
    out.paste(ends.crop((ends.width - R, 0, ends.width, H)), (W - R, 0))
    return out.transpose(Image.FLIP_LEFT_RIGHT) if flip else out

def gunmetal(w=88, h=76, rim=16, k=4):
    src, c, r = asset('plate-gunmetal'), 72, rim * k
    W, H = w * k, h * k
    out = Image.new('RGBA', (W, H))
    xs, ys = [(0, c), (c, src.width - c), (src.width - c, src.width)], [(0, c), (c, src.height - c), (src.height - c, src.height)]
    xd, yd = [(0, r), (r, W - r), (W - r, W)], [(0, r), (r, H - r), (H - r, H)]
    for (x0, x1), (a0, a1) in zip(xs, xd):
        for (y0, y1), (b0, b1) in zip(ys, yd):
            out.paste(src.crop((x0, y0, x1, y1)).resize((a1 - a0, b1 - b0), Image.LANCZOS), (a0, b0))
    return out

def backplate(w, h, k=3):
    """The clean foot of the brushed plate, without the shadow of the old, wider button that is in the picture's middle."""
    src = asset('part-backplate').resize((476 * k, 344 * k), Image.LANCZOS)
    out = src.crop((0, src.height - h * k, w * k, src.height))
    ImageDraw.Draw(out).rectangle([0, 0, w * k - 1, h * k - 1], outline='#101214', width=k)
    return out

COIN = coin()
COIN.save(os.path.join(GAME, 'part-coin.webp'), quality=90, method=6)
COIN = b64(COIN)
made = {}
def picture(i, make, *size):
    key = (make.__name__, *size)
    if key not in made: made[key] = b64(make(*size))
    one('image.replace', ids=[i], data=made[key])

# ---- one plate at a time; every place is measured from the plate's own corner (profile: flat part x 13 to 337, y 14 to 77)
def free(*ids):
    """Takes the auto layout off a component's frames: these places follow the picture of the plate, not a flow. The screens' copies follow."""
    on = [i for i in ids if (get(i).get('layout') or {}).get('mode') in ('horizontal', 'vertical')]
    if on: one('layout.remove', ids=on)

def lay_profile(i):
    picture(i, steel, 349, 92, True)
    put(kid(i, 'Avatar'), x=27, y=21, width=53, height=53)
    put(kid(i, 'Chevron (opens profile)'), x=284, y=39.5)
    t = kid(i, 'Text')
    put(t, x=92, y=22, width=180, height=51, clip=False)
    for k in kids(t):
        n = get(k['id'])
        if k['name'] == 'Name': put(k['id'], y=-4.5)
        elif k['name'] == 'To next rank': put(k['id'], y=39.5)
        elif k['name'].startswith('Bar'):
            put(k['id'], y=32, width=180)
            for part in n.get('children', []): put(part['id'], width=180 if part['name'] == 'Track' else round(180 * share[i], 1))
        elif k['name'] == 'Rank row':
            put(k['id'], y=16)
            for part in n.get('children', []):
                if part['type'] == 'TEXT': put(part['id'], letterSpacing='3%')

def lay_parts(i, parent=None):
    """`parent`: the screen, for an instance (nothing can be put into one); a plain frame takes the coin itself."""
    n = get(i)
    own = [k['id'] for k in n['children'] if k['name'] == 'Plate']
    w, h = round(n['width']), round(n['height'])
    if own and w == 130:
        w = 150
        put(i, x=n['x'] - 20, width=w)
        put(own[0], width=w)
    picture(own[0] if own else i, steel, w, h, True)
    for k in n['children']:
        if k['name'] == 'Icon/Parts': put(k['id'], visible=False)
        if k['type'] == 'TEXT': put(k['id'], x=52, y=round((h - get(k['id'])['height']) / 2))
    home = parent or i
    old = [k['id'] for k in kids(home) if k['name'] == 'Icon/Coin']
    if old: drop(*old)
    at = [k['id'] for k in kids(home)].index(i) + 1 if parent else 1
    x, y = (n['x'], n['y']) if parent else (0, 0)
    c = one('node.create', type='rectangle', parent=home, name='Icon/Coin', x=x + 14, y=y + (h - 30) / 2, width=30, height=30, index=at, props={'fill': 'none', 'stroke': 'none'}, select=False)['id']
    one('image.place', data=COIN, target=c)
    if parent:
        for k in kids(parent):
            if k['name'] == 'Chevron (opens loadout)': put(k['id'], x=n['x'] + 113)

def lay_loadout(i):
    picture(i, gunmetal)
    put(i, width=88, height=76)
    for k in kids(i):
        if k['name'].startswith('Bison'): put(k['id'], x=13, y=18.5, width=62, height=19)
        if k['name'] == 'Label': put(k['id'], x=19.5, y=42)

def lay_look(i):
    put(i, width=186)
    picture(kid(i, 'Plate'), steel, 186, 46)
    put(kid(i, 'Plate'), width=186)
    put(kid(i, 'Icon'), x=28)
    put(kid(i, 'CHANGE LOOK'), x=53)

# ---- how full each rank bar is, read before the component changes: a screen's copy may follow it
share = {}
def read_share(i):
    bar = next((k['id'] for k in kids(kid(i, 'Text')) if k['name'].startswith('Bar')), None)
    if bar: share[i] = get(kid(bar, 'Rank points'))['width'] / get(kid(bar, 'Track'))['width']
for top in TOP:
    for k in kids(top['id']):
        if k['name'] == 'Plate/Profile': read_share(k['id'])

NOTE = ' Plates (#436): words, pictures and arrows stand on the flat part of a plate, never on its bevelled rim, a bolt, a hole or a seam. The parts have a steel coin with a star; yellow is the money of a battle.'
SIZES = {'Plate/Profile': ' Portrait 53 x 53 at 27, 21; the words at 92, 22 as high as the portrait; no weld seams.', 'Button/Loadout': ' Since #436: 88 x 76 px, the rim 16 px.',
         'Plate/Loadout back': ' Since #436: 106 px wide.', 'Plate/Parts': ' Coin 30 x 30 at 14, the number at 52; the picture is mirrored, so the coin covers the bullet hole.'}
def note(i, first, more):
    have = get(i).get('annotations') or []
    old = have[0]['label'] if have else first
    if '(#436)' in old:
        new = old.replace('The parts have a coin with a star.', 'The parts have a steel coin with a star; yellow is the money of a battle.')
        if new == old: return
        one('annotation.remove', id=i)
        one('annotation.add', id=i, label=new, category='custom-1')
        return
    if have: one('annotation.remove', id=i)
    one('annotation.add', id=i, label=old + NOTE + more, category='custom-1')

# ---- the components
for page in one('page.list'):
    if not page['name'].endswith('· Components'): continue
    one('page.select', id=page['id'])
    parts = {}
    def collect(i):
        for k in kids(i):
            if k['type'] == 'COMPONENT': parts[k['name']] = k['id']
            elif k['type'] in ('FRAME', 'SECTION', 'GROUP'): collect(k['id'])
    collect(page['id'])
    words = kid(parts['Plate/Profile'], 'Text')
    free(parts['Plate/Profile'], words, parts['Plate/Parts'])
    read_share(parts['Plate/Profile'])
    lay_profile(parts['Plate/Profile'])
    lay_loadout(parts['Button/Loadout'])
    back = parts['Plate/Loadout back']
    put(back, width=106); picture(back, backplate, 106, 84)
    lay_parts(parts['Plate/Parts'])
    for name, size in SIZES.items(): note(parts[name], name + ' ·', size)
one('page.select', id=screens_page)

# ---- the screens
HUB = ' Profile plate: portrait 53 x 53 at 27, 21; the words from the portrait\u2019s top to its foot, 12 px beside it; no weld seams. Loadout 88 x 76 with a rim of 16 px on a plate of 106 px; Change look 186 px wide.'
EDGE = {'Edge \u00b7 Hangar': 'S1', 'Edge \u00b7 Loadout': 'S2'}
changed = {}
for top in TOP:
    f, did, hub = top['id'], False, False
    for k in kids(f):
        name, i = k['name'], k['id']
        if name == 'Plate/Profile': lay_profile(i); hub = True
        elif name.startswith('Plate/Parts'): lay_parts(i, f if k['type'] == 'INSTANCE' else None)
        elif name.startswith('Button/Look \u00b7 Change look'): lay_look(i)
        elif name == 'Rank glyph' and any(p['name'] == 'Plate/Profile' for p in kids(f)):
            p = get(kid(f, 'Plate/Profile')); put(i, x=p['x'] + 92, y=p['y'] + 38.5, width=14, height=14)
        elif name == 'Plate/Loadout back':
            n = get(i)
            right = n['x'] + n['width']
            put(i, x=right - 106, width=106); picture(i, backplate, 106, round(n['height']))
            b = kid(f, 'Button/Loadout')
            lay_loadout(b); put(b, x=right - 100, y=n['y'] + 6)
        else: continue
        did = True
    if not did: continue
    changed[f] = next((v for s, v in EDGE.items() if top['name'].startswith(s)), top['name'].split(' ')[0])
    if changed[f] == 'Edge': changed[f] = 'S3' if top['name'].startswith('Edge \u00b7 Unit page') else None
    note(f, top['name'], HUB if hub else '')
    print(changed[f], top['name'])

tool('save_file', path=FILE)

def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

for i, key in changed.items():
    if not key: continue
    png = base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data'])
    open(os.path.join(SHOTS, key + '.jpg'), 'wb').write(jpeg(png, 86))
if not args.no_prototype:
    print(one('file.exportPrototypeHtml', page=screens_page, path=PROTO).get('warnings'))
    html = open(PROTO, encoding='utf-8').read()
    html = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
                  lambda m: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(m.group(1)), 80)).decode(), html)
    open(PROTO, 'w', encoding='utf-8').write(html)
server.stdin.close()
server.wait()
