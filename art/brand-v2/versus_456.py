#!/usr/bin/env python3
# The versus screen as two armies (#456, direction B, chosen by the owner): J07 and J07b drawn anew, J07c "your camo changed" is new.
#
#   python3 art/brand-v2/versus_456.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# The camos are the game's own files (assets/ui/journey/wide-<n>.webp, tools/images/camo_wide.py), as are the figures and the insignia.
import argparse, base64, io, json, os, re, subprocess, sys

from PIL import Image, ImageChops, ImageDraw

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
GAME = os.path.join(HERE, '..', '..', 'assets', 'ui', 'journey')
YOU, BONE, GOLD, DARK, DIM = '#38A6EE', '#F1ECE2', '#F5C400', '#101214', '#B9B4AA'
W, H, LEAN = 844, 390, 46      # the front leans LEAN to each side of the middle
CAMO = {'woodland': 1, 'desert': 2, 'brush': 27}
STICKER = {'wolf': 10, 'skull': 7}

def b64(im, fmt='WEBP', **o):
    out = io.BytesIO()
    im.save(out, fmt, **o)
    return base64.b64encode(out.getvalue()).decode()

def ground(mine, theirs):
    """Both halves in their camo, the shade over them and the front between them, at 2x."""
    w, h, k = W * 2, H * 2, 2
    def half(camo):
        im = Image.open(os.path.join(GAME, f'wide-{CAMO[camo]}.webp')).convert('RGB')
        return im.resize((940, 783), Image.LANCZOS).crop((0, 0, 940, h))
    im = Image.new('RGB', (w, h))
    im.paste(half(mine), (0, 0))
    right = Image.new('L', (w * 2, h * 2))
    ImageDraw.Draw(right).polygon([((W / 2 + LEAN) * 4, 0), (w * 2, 0), (w * 2, h * 2), ((W / 2 - LEAN) * 4, h * 2)], fill=255)
    other = Image.new('RGB', (w, h))
    other.paste(half(theirs), (w - 940, 0))
    im.paste(other, (0, 0), right.resize((w, h), Image.LANCZOS))
    front = Image.new('L', (w * 2, h * 2))
    ImageDraw.Draw(front).polygon([((W / 2 + x) * 4, y) for x, y in ((LEAN - 5, 0), (LEAN + 5, 0), (5 - LEAN, h * 2), (-5 - LEAN, h * 2))], fill=255)
    two = Image.new('RGB', (w, h), BONE)
    two.paste(YOU, (0, 0, w // 2, h))
    shade = Image.new('L', (1, h))
    stops = [(0, .5), (.14, 0), (.48, 0), (.8, .86), (1, .94)]
    for y in range(h):
        at = y / h
        (p, a), (q, b) = next((s, e) for s, e in zip(stops, stops[1:]) if at <= e[0])
        shade.putpixel((0, y), round(255 * (a + (b - a) * (at - p) / (q - p))))
    dark = Image.new('RGB', (w, h), '#0A0C0E')
    im = Image.blend(im, dark, .26)
    im.paste(two, (0, 0), front.resize((w, h), Image.LANCZOS))
    im.paste(dark, (0, 0), shade.resize((w, h)))
    return b64(im, 'JPEG', quality=86)

def figure(rank, mirrored):
    im = Image.open(os.path.join(GAME, f'figure-{rank}.webp')).convert('RGBA')
    fade = Image.new('L', (1, im.height))
    for y in range(im.height): fade.putpixel((0, y), round(255 * min(1, max(0, (.96 - y / im.height) / .3))))
    im.putalpha(ImageChops.multiply(im.getchannel('A'), fade.resize(im.size)))
    return im.transpose(Image.FLIP_LEFT_RIGHT) if mirrored else im

def place(f, name, im, x, y, w, h, shadow=False):
    """The picture inside the box, whole, in the middle."""
    k = min(w / im.width, h / im.height)
    i = one('image.place', data=b64(im, quality=84), parent=f, name=name, x=x + (w - im.width * k) / 2, y=y + (h - im.height * k) / 2, width=im.width * k, height=im.height * k, mode='fill')['id']
    if shadow: one('effect.add', ids=[i], effect={'type': 'dropShadow', 'color': '#00000099', 'offset': [0, 3], 'radius': 6, 'spread': 0, 'visible': True, 'blend': 'normal'})
    return i

def text(f, name, s, x, y, w, size, color=BONE, weight=600, align='left', display=False, **props):
    i = new('text', f, name, x, y, text=s, fontFamily='Big Shoulders Display' if display else 'Chivo', fontWeight=weight, fontSize=size, fill=color, **props)
    box = get(i)
    put(i, x=x + (w - box['width']) * {'left': 0, 'center': .5, 'right': 1}[align])
    one('effect.add', ids=[i], effect={'type': 'dropShadow', 'color': '#000000d9', 'offset': [0, 1], 'radius': 3, 'spread': 0, 'visible': True, 'blend': 'normal'})
    return i

def draw(f, me, foe, score, gain=None, change=None):
    """`me`, `foe`: (name, rank, insignia, camo)."""
    drop(*[k['id'] for k in kids(f)])
    one('image.place', data=ground(me[3], foe[3]), parent=f, name=f'Two armies · {me[3]} and {foe[3]}', x=0, y=0, width=W, height=H, mode='fill')
    for own, p in ((True, me), (False, foe)):
        im = figure(p[1].lower(), not own)
        fw = 212
        place(f, f'Figure · {p[1]}', im, 22 if own else W - 22 - fw, 12, fw, fw * im.height / im.width)
        ins = Image.open(os.path.join(GAME, f'sticker-{STICKER[p[2]]}.webp')).convert('RGBA')
        place(f, 'Insignia · ' + ('you' if own else 'them'), ins, 214 if own else W - 214 - 136, 44, 136, 150, shadow=True)
    text(f, 'Battle line', 'DRY RIVER · 1 AGAINST 1 · UP TO 10 MIN', 0, 11, W, 12, weight=700, align='center')
    tall = 74 if gain else 62
    new('rectangle', f, 'Band', 134, 210, W - 268, tall, fill='#101214E0')
    new('rectangle', f, 'Band · you', 134, 210, 6, tall, fill=YOU)
    new('rectangle', f, 'Band · them', W - 140, 210, 6, tall, fill=BONE)
    for own, p in ((True, me), (False, foe)):
        x, side = (150, 'left') if own else (W - 150 - 196, 'right')
        text(f, 'Name · ' + ('you' if own else 'them'), p[0].upper(), x, 212, 196, 30, weight=800, align=side, display=True, letterSpacing='3%')
        text(f, 'Rank · ' + ('you' if own else 'them'), p[1], x, 246, 196, 14, YOU if own else BONE, align=side)
    if gain: text(f, 'Rematch · earned', gain, 150, 264, 196, 13, GOLD, 700)
    text(f, 'VS', 'VS', 0, 78, W, 100, GOLD, 900, 'center', True)
    s = new('frame', f, 'Score · between you', W / 2 - 80, 209, 160, 58, fill='none', clip=False)
    ids = [text(s, n, c, 0, 0, 0, 36, col, 800, display=True) for n, c, col in (('Score · yours', str(score[0]), YOU), ('Score · dash', '–', BONE), ('Score · theirs', str(score[1]), BONE))]
    wide = [get(i)['width'] for i in ids]
    at = (160 - sum(wide) - 18) / 2
    for i, w in zip(ids, wide):
        put(i, x=at)
        at += w + 9
    text(s, 'Score · caption', 'Battles between you two', 0, 40, 160, 12, align='center')
    if change:
        t = text(f, 'Camo · changed', change, 150, 210 + tall + 3, 250, 13)
        w = get(t)['width'] + 26
        r = new('rectangle', f, 'Camo · ground', 134, 210 + tall, w, 22, fill='#101214E0')
        e = new('rectangle', f, 'Camo · edge', 134, 210 + tall, 6, 22, fill=YOU)
        one('node.reparent', ids=[t], parent=f)
    new('rectangle', f, 'Loading · track', 222, 335, 400, 10, fill='#0E1012', stroke='#8D939B', cornerRadius=3)
    new('rectangle', f, 'Loading · done', 223, 336, 231, 8, fill=GOLD, cornerRadius=2)
    for k, s in enumerate(('A Hare sees 85 m but shoots only 25 m. Send it ahead and let', 'your tanks fire.')):
        text(f, f'Tip · {k + 1}', s, 0, 351 + 15 * k, W, 13, align='center')

MARTEN, KESTREL = ('Marten', 'Commander', 'wolf', 'woodland'), ('Kestrel_77', 'Commander', 'skull', 'brush')
CHANGED = 'J07c · Loading · your camo changed'
versus, again = find('J07 '), find('J07b ')
way = get(versus).get('interactions')
draw(versus, MARTEN, KESTREL, (2, 2))
draw(again, MARTEN, KESTREL, (3, 2), gain='+25 RP · +124 parts')

drop(*[k['id'] for k in kids(page) if k['name'] == CHANGED])
b = get(again)['absoluteBounds']
others = [get(k['id'])['absoluteBounds'] for k in kids(page)]
y = b['y'] + 460                                # the first free place under J07b
while any(o['x'] < b['x'] + W and b['x'] < o['x'] + o['width'] and o['y'] < y + H and y < o['y'] + o['height'] for o in others): y += 460
changed = one('edit.duplicate', ids=[again], dx=0, dy=y - b['y'], map=True)['map'][str(again)]
put(changed, name=CHANGED, interactions=way or [])
draw(changed, MARTEN[:3] + ('desert',), KESTREL[:3] + ('woodland',), (2, 2), change='Same camo: you wear Desert this battle')

note(versus, 'J07 · While the valley loads: two armies (#456). Each half of the screen wears the camo of its player, with a slanting front between them, blue on your side and white on theirs. Before it the figure of the rank (the opponent\'s is mirrored, so the two face each other) and, large, the insignia: two players of one rank are told apart at once. Insignia and camo are those the battle shows. On the dark band the names, the ranks and the score of the battles you two finished against each other, yours first in blue; draws under it, small, only when there are any; a long name is set smaller, never cut off; on your first battle against each other no score (#354). The bar is real progress, the tip one line from the field advice of a unit in your own loadout. Both ready: 3, 2, 1 in the place of VS, and the battle starts for both at once. Until a camo\'s picture is there its half shows the camo\'s main colour. No insignia or camo known: a plain half, blue-grey for you, grey for them.')
note(again, 'J07b · The versus screen of a rematch: as J07, with the score as it stands now and, under your own rank, what the battle before gave you. A new rank or new units (J10c, J10d) wait until you are back in the hangar. (#354, #456)')
note(changed, 'J07c · As J07, when the two camos are too alike to tell the armies apart and yours is the one that changes: one line under the band, on your own half. Only you see it, not your opponent. The camo is another one of your own: "Same camo: you wear Desert this battle". Do neither of you have another that is clear enough (two new players), then a plain one is lent: "Same camo: Desert, lent for this battle". Two different camos that look too much alike: "Camos alike: you wear Desert this battle". Your choice in the hangar does not change. Under the band of a rematch it is the same line. (#456)')

# the map of the journey: the three pictures, and J07c under J07b when that place is free
flow = find('Flow ·')
if flow:
    for code, frame in (('J07', versus), ('J07b', again)):
        r = next((k['id'] for k in kids(flow) if k['name'] == 'Screen · ' + code), None)
        if r: one('image.replace', ids=[r], data=base64.b64encode((lambda p: (lambda o: (Image.open(io.BytesIO(p)).convert('RGB').save(o, 'JPEG', quality=84), o.getvalue())[1])(io.BytesIO()))(base64.b64decode(one('file.export', ids=[frame], format='png', scale=.75)['data']))).decode())
    drop(*[k['id'] for k in kids(flow) if k['name'] in ('Screen · J07c', 'J07c', 'J07c · words')])
    r = next((k['id'] for k in kids(flow) if k['name'] == 'Screen · J07b'), None)
    if r:
        p = get(r)
        x, y = p['x'], p['y'] + 140
        if not any(o['x'] < x + 211 and x < o['x'] + o['width'] and o['y'] < y + 118 and y < o['y'] + o['height'] for o in (get(k['id']) for k in kids(flow))):
            png = Image.open(io.BytesIO(base64.b64decode(one('file.export', ids=[changed], format='png', scale=.75)['data']))).convert('RGB')
            i = one('image.place', data=b64(png, 'JPEG', quality=84), parent=flow, name='Screen · J07c', x=x, y=y, width=211, height=98, mode='fill')['id']
            put(i, cornerRadius=4)
            new('text', flow, 'J07c', x, y + 102, text='J07c', fontFamily='Chivo', fontWeight=700, fontSize=11, fill=GOLD)
            new('text', flow, 'J07c · words', x + 34, y + 102, text='Your camo changed', fontFamily='Chivo', fontWeight=400, fontSize=11, fill=BONE)

shown = {'J07': versus, 'J07b': again, 'J07c': changed}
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
