#!/usr/bin/env python3
# The rank figure grows with what you destroy (#484), design only. New screens, all copies; no screen that exists is changed:
# J03o to J03s (hangar: looks, the fire, 667 x 375, notch), J07d to J07f (versus: look 1 against look 4), J10j to J10m (rewards: the line and the
# new look), J05aj to J05al (profile: the four looks), J05am (the Tour of Duty marker), J05an (CHANGE LOOK with themes: later, not the first version).
#
#   python3 art/brand-v2/rank_figure_484.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# Figures: <folder>/look1..4.png and looks.json (art/commander-grows-484/final_cut.py). The insignia is the game's own sticker, laid on the blank patch.
# The fire is a picture of its own, always BEHIND the figure: the figure's colours are never touched.
import argparse, base64, io, json, os, re, subprocess, sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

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
ROOT = os.path.join(HERE, '..', '..')
GAME = os.path.join(ROOT, 'assets', 'ui', 'journey')

# ---- what the owner still judges, and what a new rank swaps
STEPS = (20, 120, 500)                  # units destroyed for look 2, 3 and 4 (proposals)
RANK = 'Commander'                      # whose figures the screens show
FIGURES = {'Commander': os.path.join(ROOT, 'art', 'commander-grows-484', 'img', 'final')}   # per rank: look1..4.png + looks.json {w, h, cx, patch}

YOU, BONE, GOLD, DIM, MUTED = '#38A6EE', '#F1ECE2', '#F5C400', '#A8A296', '#6B727A'
ANCHOR, WOLF, SKULL = 1, 10, 7          # stickers: the hangar's flag, and the two of the versus screen
LONG = 'WWWWWWWWWWWWWWWW'               # the widest call sign of 16 characters

DIR = FIGURES[RANK]
LOOKS = json.load(open(os.path.join(DIR, 'looks.json')))
random = __import__('random')

def b64(im, fmt='WEBP', **o):
    out = io.BytesIO()
    im.save(out, fmt, **o)
    return base64.b64encode(out.getvalue()).decode()

def art(n):
    return Image.open(os.path.join(DIR, f'look{n}.png')).convert('RGBA'), LOOKS[f'look{n}']

def dressed(n, sticker, k, mirrored=False, fade=False):
    """The figure at 2x of screen scale `k` (screen px per px of the drawing), with the insignia on its vest. Returns picture, cap middle x, width, height."""
    im, d = art(n)
    cx, (px, py, r) = d['cx'], d['patch']
    if mirrored:
        im, cx, px = im.transpose(Image.FLIP_LEFT_RIGHT), d['w'] - cx, d['w'] - px
    e = Image.open(os.path.join(GAME, f'sticker-{sticker}.webp')).convert('RGBA')
    e = e.crop(e.getbbox())
    s = r * 1.62 / max(e.size)
    e = e.resize((round(e.width * s), round(e.height * s)), Image.LANCZOS)
    im.alpha_composite(e, (px - e.width // 2, py - e.height // 2))
    w, h = d['w'] * k, d['h'] * k
    im = im.resize((round(w * 2), round(h * 2)), Image.LANCZOS)
    if fade:
        a = Image.new('L', (1, im.height))
        for y in range(im.height): a.putpixel((0, y), round(255 * min(1, max(0, (.96 - y / im.height) / .3))))
        im.putalpha(ImageChops.multiply(im.getchannel('A'), a.resize(im.size)))
    return im, cx * k, w, h

# ---- the fire: flames low beside the legs, embers on the floor and rising, a little smoke. Its own picture, behind the figure.
FW, FH = 360, 240       # screen px; the floor line lies 20 px above the bottom, the figure's middle in the middle

def fire(fierce, only=0):
    """`only`: -1 or 1 keeps the left or the right side of it: on the versus screen the outer one, clear of the bar and the words."""
    rnd = random.Random(484)
    K = 2
    im = Image.new('RGBA', (FW * K, FH * K))
    sheet = lambda p: Image.open(os.path.join(ROOT, 'art', p)).convert('RGBA')
    flames, smoke = sheet('commander-grows-484/img/web/flames.webp'), sheet('commander-grows-484/img/web/smoke.webp')
    mid, floor = FW / 2, FH - 20
    def paste(p, x, y, alpha=1.0):
        if alpha != 1: p.putalpha(p.getchannel('A').point(lambda v: min(255, round(v * alpha))))
        if only and (x + p.width / K / 2 - mid) * only < 0: return
        layer = Image.new('RGBA', im.size)
        layer.paste(p, (round(x * K), round(y * K)))
        im.alpha_composite(layer)
    for i in range(7 if fierce else 4):
        s = rnd.uniform(60, 105) if fierce else rnd.uniform(46, 70)
        x = mid + (-1 if i % 2 else 1) * rnd.uniform(62, 112)
        paste(smoke.resize((round(s * K), round(s * K)), Image.LANCZOS), x - s / 2, floor - rnd.uniform(30, 120 if fierce else 80) - s / 2, 1.5 if fierce else 1.25)
    if fierce:
        cell = (flames.width // 6, flames.height // 2)
        mask = Image.new('L', cell)
        ImageDraw.Draw(mask).ellipse((cell[0] * .04, cell[1] * .12, cell[0] * .96, cell[1] * 1.25), fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(5))
        for i, (dx, h) in enumerate(((-114, 32), (-94, 50), (-72, 37), (70, 40), (92, 54), (114, 31), (130, 21))):
            f = flames.crop((i % 6 * cell[0], i % 2 * cell[1], i % 6 * cell[0] + cell[0], i % 2 * cell[1] + cell[1]))
            f.putalpha(ImageChops.multiply(f.getchannel('A'), mask))
            w = h * .74
            paste(f.resize((round(w * K), round(h * K)), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.2)), mid + dx - w / 2, floor - h + rnd.uniform(-2, 5), .86)
    dots = Image.new('RGBA', im.size)
    d = ImageDraw.Draw(dots)
    def dot(x, y, r, col):
        if not only or (x - mid) * only > 0: d.ellipse(((x - r) * K, (y - r) * K, (x + r) * K, (y + r) * K), fill=col)
    for i in range(46 if fierce else 22):               # the bed on the floor
        x = mid + (-1 if i % 2 else 1) * rnd.uniform(52, 140)
        dot(x, floor + rnd.uniform(-4, 9), rnd.uniform(.8, 2.4), rnd.choice(('#ff7a1a', '#ffb347', '#c8390c') if fierce else ('#a8320c', '#7a2408', '#d8601a')))
    for i in range(34 if fierce else 6):                # and what rises from it
        x = mid + (-1 if i % 2 else 1) * rnd.uniform(58, 132)
        dot(x, floor - rnd.uniform(8, 185 if fierce else 70), rnd.uniform(.7, 2.0), rnd.choice(('#ff8a20', '#ffc35a')))
    halo = dots.filter(ImageFilter.GaussianBlur(3 * K))
    im.alpha_composite(halo)
    im.alpha_composite(dots)
    return im

FIERCE, LOW = fire(True), fire(False)
OUTER = {-1: fire(True, -1), 1: fire(True, 1)}

# ---- layers
def place(f, name, im, x, y, w, h, index=None, **enc):
    i = one('image.place', data=b64(im, quality=enc.get('quality', 88)), parent=f, name=name, x=x, y=y, width=w, height=h, mode='fill')['id']
    if index is not None: one('node.reparent', ids=[i], parent=f, index=index)
    return i

def position(f, i): return [k['id'] for k in kids(f)].index(i)

def figure_name(n): return f'Rank figure · {RANK} · look {n}'

def stand(f, n, sticker, cx, top, k, index, flame=None, floor=345, mirrored=False, fade=False, side=''):
    """The fire (if any) and over it the figure, at place `index` among the layers of the screen."""
    if flame is not None:
        place(f, f'Fire · {"nearly out" if flame is LOW else "fierce"}{side}', flame, cx - FW / 2, floor + 20 - FH, FW, FH, index)
        index += 1
    im, c, w, h = dressed(n, sticker, k, mirrored, fade)
    return place(f, figure_name(n) + side, im, cx - c, top, w, h, index)

def avatar(n, size=53):
    im, d = art(n)
    a = im.getchannel('A')
    top = next(y for y in range(d['h']) if a.crop((d['cx'] - 20, y, d['cx'] + 20, y + 1)).getextrema()[1] > 128)
    side = 250
    head = im.crop((d['cx'] - side // 2, top - 14, d['cx'] + side // 2, top - 14 + side)).resize((size * 4, size * 4), Image.LANCZOS)
    g = Image.new('RGBA', head.size)
    d2 = ImageDraw.Draw(g)
    for y in range(g.height):
        t = y / g.height
        d2.line((0, y, g.width, y), fill=(round(112 - 44 * t), round(118 - 44 * t), round(122 - 44 * t), 255))
    g.alpha_composite(head)
    return g

def ghost(head):
    """A look not reached yet: its dark shape with a thin light edge."""
    a = head.getchannel('A').point(lambda v: 255 if v > 90 else 0)
    edge = ImageChops.subtract(a, a.filter(ImageFilter.MinFilter(7)))
    g = Image.new('RGBA', head.size, '#22272B')
    g.paste('#0B0D0F', (0, 0), a)
    g.paste(MUTED, (0, 0), edge)
    return g

def head_only(n, size):
    im, d = art(n)
    a = im.getchannel('A')
    top = next(y for y in range(d['h']) if a.crop((d['cx'] - 20, y, d['cx'] + 20, y + 1)).getextrema()[1] > 128)
    return im.crop((d['cx'] - 190, top - 20, d['cx'] + 190, top + 360)).resize((size * 4, size * 4), Image.LANCZOS)

def plate(f, n, name=None):
    """The name plate of this screen: the avatar follows the look; a long call sign is set smaller."""
    p = kid(f, 'Plate/Profile')
    one('image.replace', ids=[kid(p, 'Avatar')], data=b64(avatar(n), quality=90))
    if name:
        t = kid(kid(p, 'Text'), 'Name')
        put(t, characters=name)
        fit(t, 180)

def fit(i, width, lowest=12):
    size = get(i)['fontSize']
    while get(i)['width'] > width and size > lowest:
        size -= 1
        put(i, fontSize=size)
    return i

def text(f, name, s, x, y, w=None, size=13, color=BONE, weight=600, align='left', display=False, shadow=False, **props):
    i = new('text', f, name, x, y, text=s, fontFamily='Big Shoulders Display' if display else 'Chivo', fontWeight=weight, fontSize=size, fill=color, **props)
    if w is not None:
        fit(i, w)
        put(i, x=x + (w - get(i)['width']) * {'left': 0, 'center': .5, 'right': 1}[align])
    if shadow: one('effect.add', ids=[i], effect={'type': 'dropShadow', 'color': '#000000d9', 'offset': [0, 1], 'radius': 3, 'spread': 0, 'visible': True, 'blend': 'normal'})
    return i

def fresh(src, code, w=844, h=390):
    f = copy(src, OWN[code])
    if (w, h) != (844, 390): put(f, width=w, height=h)
    return f

OWN = {
    'J03o': 'J03o · Hangar · the rank figure, look 1',
    'J03p': 'J03p · Hangar · look 4, right after a battle',
    'J03q': 'J03q · Hangar · look 4, some days later',
    'J03r': 'J03r · Hangar · look 4 on 667 x 375',
    'J03s': 'J03s · Hangar · look 4 with a notch',
    'J07d': 'J07d · Loading · look 1 against look 4',
    'J07e': 'J07e · Loading · the looks on 667 x 375',
    'J07f': 'J07f · Loading · the looks with a notch',
    'J10j': 'J10j · Rewards · how far the next look is',
    'J10k': 'J10k · Rewards · a new look · 1 the count gets there',
    'J10l': 'J10l · Rewards · a new look · 2 the blast',
    'J10m': 'J10m · Rewards · a new look · 3 he stands',
    'J05aj': 'J05aj · Profile · the four looks',
    'J05ak': 'J05ak · Profile · the four looks on 667 x 375',
    'J05al': 'J05al · Profile · the four looks with a notch',
    'J05am': 'J05am · Tour of Duty · your marker wears your look',
    'J05an': 'J05an · Look · themes · LATER, not in the first version',
}
for name in OWN.values():
    drop(*[k['id'] for k in kids(page) if k['name'] == name])
shown = {}

# ---- the hangar. Looks 1 to 3 stand where today's figure stands; look 4 stands further right: its shell clears the buttons at the top left.
K, TOP = 412 / 1310, 41
def hangar(code, src, n, flame, w=844, h=390, dx=0, name=None, top=TOP):
    f = fresh(src, code, w, h) if src else None
    old = kid(f, 'Rank figure')
    at = position(f, old)
    drop(old)
    stand(f, n, ANCHOR, (153 if n == 4 else 129) + dx, top, K, at, flame, floor=h - 45)
    plate(f, n, name)
    shown[code] = f
    return f

f = hangar('J03o', 'J03b ', 1, None)
note(f, 'J03o · The hangar with the figure of today (look 1): no headset any more, and the insignia you chose on his vest, the same one as on the flag. No fire at look 1. The small picture in the name plate is his head. A tap on him does nothing new. (#484)')
f = hangar('J03p', 'J03b ', 4, FIERCE)
note(f, f'J03p · Look 4 ({STEPS[2]} units destroyed and more), right after a battle: the small fire behind and low beside him is at its fiercest. It is a layer of its own: his colours never change. It dies down by itself, quickly first and then ever more slowly: about 60 % after an hour, 30 % after a day, 15 % after a week, never out. A loss never lowers it. (#484)')
f = hangar('J03q', 'J03b ', 4, LOW)
note(f, 'J03q · The same player some days without a battle: the fire is nearly out, a few embers and a little smoke. Nothing else changes: the look is never lost. The next battle brings the fire back. (#484)')

# 667 x 375: from the hangar of J03n, without its message, closed plate and word
f = fresh('J03n ', 'J03r', 667, 375)
drop(*[k['id'] for k in kids(f) if k['name'] in ('Notice', 'Closed', 'Word')])
battle = kid(f, 'Button/Battle')
for k in kids(battle): put(k['id'], visible=True)
put(kid(f, 'Wall lamp (battle ready)'), visible=True)
put(battle, opacity=1)
old = kid(f, 'Rank figure'); at = position(f, old); drop(old)
stand(f, 4, ANCHOR, 153, 62, K, at, FIERCE, floor=330)     # lower: the cap stays clear of the parts plate
plate(f, 4, LONG)
shown['J03r'] = f
note(f, 'J03r · J03p on the smallest screen, 667 x 375, with the widest call sign of 16 characters: the name is set smaller. The figure lies under every button. (#484)')
f = hangar('J03s', 'Edge · Hangar', 4, FIERCE, 852, 393, dx=59, name=LONG)
note(f, 'J03s · J03p on a phone with a notch: the figure moves in with the buttons. (#484)')

# ---- the versus screen: your look against theirs, each with their own insignia on the vest
LEAN = 46
def ground(W, H, mine=1, theirs=27):
    w, h = W * 2, H * 2
    def half(camo):
        im = Image.open(os.path.join(GAME, f'wide-{camo}.webp')).convert('RGB')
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
    return im

def versus(code, W, H, safe, them):
    f = fresh('J07 ', code, W, H)
    drop(*[k['id'] for k in kids(f)])
    small = W - 2 * safe < 750
    place(f, 'Two armies · woodland and brush', ground(W, H), 0, 0, W, H, quality=86)
    k = .29 if small else .32
    cx = safe + (108 if small else 130)
    for own, n, sticker, side in ((True, 1, WOLF, ' · you'), (False, 4, SKULL, ' · them')):
        stand(f, n, sticker, cx if own else W - cx, 14, k, len(kids(f)), OUTER[-1 if own else 1] if n > 1 else None, floor=H - 48, mirrored=not own, fade=True, side=side)
        iw = 80 if small else 118
        x = (safe + (196 if small else 250))
        e = Image.open(os.path.join(GAME, f'sticker-{sticker}.webp')).convert('RGBA')
        e = e.crop(e.getbbox())
        s = min(iw / e.width, iw * 1.1 / e.height)
        x = x + (iw - e.width * s) / 2 if own else W - x - iw + (iw - e.width * s) / 2
        i = place(f, 'Insignia · ' + ('you' if own else 'them'), e, x, 48 + (iw * 1.1 - e.height * s) / 2, e.width * s, e.height * s)
        one('effect.add', ids=[i], effect={'type': 'dropShadow', 'color': '#00000099', 'offset': [0, 3], 'radius': 6, 'spread': 0, 'visible': True, 'blend': 'normal'})
    text(f, 'Battle line', 'DRY RIVER · 1 AGAINST 1 · UP TO 10 MIN', 0, 11, W, 12, weight=700, align='center', shadow=True)
    bx = safe + (96 if small else 134)
    bw, by = W - 2 * bx, H - 180
    new('rectangle', f, 'Band', bx, by, bw, 62, fill='#101214E0')
    new('rectangle', f, 'Band · you', bx, by, 6, 62, fill=YOU)
    new('rectangle', f, 'Band · them', bx + bw - 6, by, 6, 62, fill=BONE)
    col = min(196, bw // 2 - 66)
    for own, who, side in ((True, 'MARTEN', ' · you'), (False, them, ' · them')):
        x, al = (bx + 16, 'left') if own else (bx + bw - 16 - col, 'right')
        text(f, 'Name' + side, who, x, by + 2, col, 30, weight=800, align=al, display=True, shadow=True, letterSpacing='3%')
        text(f, 'Rank' + side, RANK, x, by + 39, col, 14, YOU if own else BONE, align=al, shadow=True)
    text(f, 'VS', 'VS', 0, 92 if small else 78, W, 80 if small else 100, GOLD, 900, 'center', True, True)
    for name, s, c, x in (('Score · yours', '2', YOU, -34), ('Score · dash', '–', BONE, -9), ('Score · theirs', '2', BONE, 16)):
        text(f, name, s, W / 2 + x, by - 1, 18, 36, c, 800, 'center', True, True)
    text(f, 'Score · caption', 'Battles between you two', W / 2 - 74, by + 40, 148, 12, align='center', shadow=True)
    new('rectangle', f, 'Loading · track', W / 2 - 200, H - 55, 400, 10, fill='#0E1012', stroke='#8D939B', cornerRadius=3)
    new('rectangle', f, 'Loading · done', W / 2 - 199, H - 54, 231, 8, fill=GOLD, cornerRadius=2)
    for i, s in enumerate(('A Hare sees 85 m but shoots only 25 m. Send it ahead and let', 'your tanks fire.')):
        text(f, f'Tip · {i + 1}', s, 0, H - 39 + 15 * i, W, 13, align='center', shadow=True)
    if safe:
        for x in (0, W - safe): new('rectangle', f, 'Notch side: nothing to tap', x, 0, safe, H, fill='#000000', opacity=.35)
    shown[code] = f
    return f

f = versus('J07d', 844, 390, 0, 'KESTREL_77')
note(f, 'J07d · The versus screen (J07) with the looks: each player stands in the look they have reached, mirrored for the opponent, with their own insignia on the vest and the large one beside it as before. A figure with a look above 1 has its own small fire behind it, as fierce as that player\'s is now. The figures land with a bang, as agreed for the animation; nothing here waits for a tap. (#484)')
f = versus('J07e', 667, 375, 0, LONG)
note(f, 'J07e · J07d on 667 x 375 with the widest call sign of 16 characters: the name is set smaller. (#484)')
f = versus('J07f', 852, 393, 59, LONG)
note(f, 'J07f · J07d on a phone with a notch: everything stays between the two sides. (#484)')

# ---- after a battle. The panel stays in the middle; the figure stands under it and under every button, and gives way.
def scrim(W=844, H=390):
    a = Image.new('L', (W, 1))
    for x in range(W): a.putpixel((x, 0), round(255 * (.14 + .52 * min(1, max(0, (x - 165) / 70)))))
    im = Image.new('RGBA', (W, H), '#0D1013')
    im.putalpha(a.resize((W, H)))
    return im

def rewards(code, value, color=BONE, count='9 this battle'):
    f = fresh('J10a ', code)
    r = kid(f, 'Rewards')
    for k in kids(r):
        y = get(k['id'])['y']
        if y >= 119: put(k['id'], y=y + 22)
    put(r, y=68, height=318)
    for name, s, x in (('Parts', 'Destroyed', 20), ('3 240 damage', count, 170), ('+50 RP', value, 266)):
        src = [k['id'] for k in kids(r) if k['name'] == name][-1]
        d = one('edit.duplicate', ids=[src], dx=0, dy=0, map=True)['map'][str(src)]
        b = get(d)
        put(d, name='Look · ' + ('label' if s == 'Destroyed' else 'count' if s == count else 'next'), characters=s)
        put(d, y=119 if name == 'Parts' else (119 if name == '3 240 damage' else 117))
        if name == '+50 RP': put(d, x=266, width=200, fill=color, fontSize=13.5 if color == BONE else 16)
    return f

def behind(f, n, flame, top=TOP, cx=116):
    old = kid(f, 'Rank figure')
    at = position(f, old)
    drop(old)
    fig = stand(f, n, ANCHOR, cx, top, K, at, flame, floor=345)
    plate(f, n)
    return fig

def lit(f):
    """The dark over the hangar, lighter where he stands."""
    s = kid(f, 'Scrim · over the hangar')
    at = position(f, s)
    i = place(f, 'Scrim · over the hangar, lighter left', scrim(), 0, 0, 844, 390, at)
    drop(s)

def sparks(f, cx, cy, n, reach, index):
    rnd = random.Random(7)
    math = __import__('math')
    im = Image.new('RGBA', (720, 720))
    d = ImageDraw.Draw(im)
    for i in range(n):
        a, v = rnd.uniform(0, 6.283), rnd.uniform(.35, 1) * reach
        x, y, s = 180 + math.cos(a) * v, 180 + math.sin(a) * v * .9, rnd.uniform(1, 2.6)
        d.line(((x - math.cos(a) * s * 4) * 2, (y - math.sin(a) * s * 4) * 2, x * 2, y * 2), fill='#ffb347', width=round(s * 2))
    im.alpha_composite(im.filter(ImageFilter.GaussianBlur(6)))
    place(f, 'Sparks', im, cx - 180, cy - 180, 360, 360, index)

f = rewards('J10j', f'{STEPS[2] - 349} to your next look')
behind(f, 3, FIERCE)
shown['J10j'] = f
note(f, f'J10j · After a battle, the rewards as J10a with one line more, under Parts: the units you destroyed and how many are left to your next look (at {", ".join(map(str, STEPS))}). The panel stays in the middle; the figure stands under it. His fire is fierce again. At look 4 the line says only the number of this battle. A promotion (J10c) shows the next person in the same look. (#484)')
f = rewards('J10k', 'New look!', GOLD)
lit(f); behind(f, 3, FIERCE)
sparks(f, 108, 200, 30, 112, position(f, kid(f, figure_name(3))) + 1)
shown['J10k'] = f
note(f, 'J10k · A new look, moment 1 (0.0 s): the line says "New look!", the dark beside him lifts and sparks start behind him. It plays by itself on the rewards screen: no extra screen and no extra tap. The close button works all the time; closing skips it, and the hangar then shows the new look. Shown once, after the battle that reached it. (#484)')
f = rewards('J10l', 'New look!', GOLD)
lit(f); fig = behind(f, 4, None, top=66)
boom = Image.open(os.path.join(ROOT, 'art', 'living-items-484', 'img', 'web', 'boom.webp')).convert('RGBA')
c = boom.width // 6
im = boom.crop((c * 2, 0, c * 3, c)).resize((c * 8, c * 8), Image.BICUBIC)
place(f, 'Blast · behind him', im, 116 - 215, 215 - 250, 430, 430, position(f, fig))
dark, c4, w4, h4 = dressed(4, ANCHOR, K)
shade = Image.new('RGBA', dark.size, '#0A0806')
shade.putalpha(dark.getchannel('A').point(lambda v: round(v * .86)))
i = place(f, 'Blast · he is a shadow in it for a moment', shade, 116 - c4, 66, w4, h4, position(f, fig) + 1)
sparks(f, 116, 190, 60, 165, position(f, fig))
shown['J10l'] = f
note(f, 'J10l · Moment 2 (0.6 s): a blast behind him, about half a second; the new figure is a dark shape in it. The blast and the sparks are layers shared by all figures. (#484)')
f = rewards('J10m', 'New look!', GOLD)
lit(f); fig = behind(f, 4, FIERCE, top=66)
sparks(f, 116, 200, 18, 130, position(f, fig))
shown['J10m'] = f
note(f, 'J10m · Moment 3 (1.2 s and on): he stands there in the new look, his fire at its fiercest. The avatar in the name plate has changed with him. This picture stays until the player closes the rewards. (#484)')

# ---- the profile: a quiet row of the four looks. The three numbers become a narrow column; "units destroyed" moves into the row.
def profile(code, W, H, safe, n, count, numbers, name='MARTEN'):
    f = fresh('J05d ', code, W, H)
    small = (W, H) != (844, 390)
    x0 = 214 if not small else safe + (148 if not safe else 163)
    right = W - safe - (36 if not small else 8)
    cw = right - x0
    put(kid(f, 'Hangar (the live hall) · hub-rhino'), x=(W - 844) / 2)
    put(kid(f, 'Shade'), width=W, height=H)
    old = kid(f, 'Figure · Commander'); at = position(f, old); drop(old)
    k = (378 if (W, H) != (667, 375) else 354) / 1310
    stand(f, n, ANCHOR, (103 if not small else safe + (70 if not safe else 80)), 58, k, at)          # below the back button
    put(kid(f, 'Button/Back (steel) → J05h'), x=safe + 6)
    t = kid(f, 'MARTEN'); put(t, characters=name, x=x0)
    fit(t, cw - 236)
    put(kid(f, 'COMMANDER'), x=x0); put(kid(f, 'Rank 7 of 15'), x=x0 + 120)
    bar = kid(f, 'Bar · rank points'); put(bar, x=x0, width=cw); put(kid(bar, 'Track'), width=cw); put(kid(bar, 'Rank points'), width=cw * 85 / 594)
    put(kid(f, '2 215 rank points (RP)'), x=x0)
    t = kid(f, '1 285 RP to Lieutenant'); put(t, x=right - get(t)['width'])
    put(kid(f, 'Button · CHANGE LOOK → J05a'), x=right - 220)
    s = kid(f, 'Signed in with Apple: your progress is safe.'); put(s, x=right - 250); put(kid(f, 'Icon'), x=right - 263)
    gy, row = (126, 84) if not small else (120, 80)
    ground_ = kid(f, 'Ladder ground'); put(ground_, x=x0, y=gy, width=cw, height=176 if not small else 164)
    ladder = kid(f, 'Ladder · fifteen ranks'); put(ladder, x=x0 + 4, y=gy + (8 if not small else 4), width=cw - 8)
    pitch = (cw - 8) / 8
    for c in kids(ladder):
        node = get(c['id'])
        col = round(node['x'] / 73.3); line = 1 if node['y'] > 40 else 0
        nudge = 3 if (W, H) == (667, 375) and col == 7 and line == 0 else 0     # "Commander" and "Lieutenant" are long words
        put(c['id'], x=round(col * pitch + (pitch - node['width']) / 2) + nudge, y=line * row)
    drop(kid(f, 'Number · Units destroyed'))
    py, ph = (306, 80) if not small else (288, 80)
    # the numbers of today, in a narrow column
    nx = x0
    tiles = [kid(f, f'Number · {s}') for s in ('Battles', 'Won', 'Parts earned')]
    for j, (tile, value) in enumerate(zip(tiles, numbers)):
        put(tile, x=nx, y=py + j * 28, width=92 if small else 100, height=24)
        a, b = [c['id'] for c in kids(tile)]
        put(a, characters=value, fontSize=15, x=7, y=3)
        label = ('battles', 'won', 'parts')[j]
        put(b, characters=label, x=7 + get(a)['width'] + 5, y=6)
    px = x0 + (100 if small else 108)
    pw = right - px
    p = new('frame', f, 'Looks · your four', px, py, pw, ph, fill='#1C1F22D9', stroke='#50575E', cornerRadius=8, cornerStyle='chamfer', clip=False)
    text(p, 'Count', count, 10, 2, None, 24, weight=900, display=True, letterSpacing='3%')
    text(p, 'Count · caption', 'units destroyed', 10, 33, None, 12, DIM, 400)
    have = 1 + sum(int(count.replace(' ', '')) >= s for s in STEPS)
    tx = pw - 4 * 46 - 3 * (8 if small else 16) - 10
    if have < 4: text(p, 'To next', f'{STEPS[have - 1] - int(count.replace(" ", ""))} to the next', 10, 56, tx - 18, 12, GOLD, 700)
    else: text(p, 'To next', 'All four reached', 10, 56, tx - 18, 12, GOLD, 700)
    how = text(p, 'How it works', 'Destroy units: your figure gets more brutal.', tx, 3, None, 12, BONE, 600)
    put(how, x=min(tx, pw - get(how)['width'] - 8))
    for j in range(4):
        x = tx + j * (46 + (8 if small else 16))
        head = head_only(j + 1, 46)
        i = place(p, f'Look {j + 1}', head if j < have else ghost(head), x, 18, 46, 46)
        put(i, cornerRadius=4)
        if j < have:
            i2 = place(p, f'Look {j + 1} · ground', Image.new('RGB', (92, 92), '#646A6F'), x, 18, 46, 46, position(p, i))
            put(i2, cornerRadius=4)
        if j + 1 == have: put(i, stroke=GOLD, strokeWeight=2)
        label = 'start' if j == 0 else f'{STEPS[j - 1]}'
        text(p, f'Look {j + 1} · needs', label, x, 65, 46, 12, GOLD if j + 1 == have else DIM, 700 if j + 1 == have else 400, 'center')
    if safe:
        for x in (0, W - safe): new('rectangle', f, 'Notch side: nothing to tap', x, 0, safe, H, fill='#000000', opacity=.35)
        new('rectangle', f, 'Home bar: nothing to tap', safe, H - 21, W - 2 * safe, 21, fill='#000000', opacity=.2)
    shown[code] = f
    return f

f = profile('J05aj', 844, 390, 0, 3, '340', ('37', '22', '13 900'))
note(f, f'J05aj · The profile (J05d) with a quiet row of the four looks: the ones you reached in colour with yours framed, the ones ahead as dark shapes with the units destroyed they need ({", ".join(map(str, STEPS))}; proposals). Left of them your count, which the tile "Units destroyed" showed before, and how many are left. One line says how it works. A tap on the row does nothing. Battles, won and parts stay, in a narrow column. (#484)')
f = profile('J05ak', 667, 375, 0, 4, '1 010', ('141', '84', '13 900'), LONG)
note(f, 'J05ak · J05aj on 667 x 375, at look 4 and with the widest call sign of 16 characters. The ladder is set closer; the figure gives way behind it. (#484)')
f = profile('J05al', 852, 393, 59, 1, '9', ('3', '2', '400'), LONG)
note(f, 'J05al · J05aj on a phone with a notch, a player who just started: look 1, the other three still dark shapes. (#484)')

# ---- the Tour of Duty: the marker of the player, and the head on the PROFILE button
f = fresh('J05h ', 'J05am')
road = kid(f, 'Road (scrolls)')
old = kid(road, 'You · Commander'); at = position(road, old); drop(old)
im, c, w, h = dressed(4, ANCHOR, .225)
top = 56
im = im.crop((0, 0, im.width, (266 - top) * 2))
place(road, figure_name(4), im, 243 - c, top, w, 266 - top, at)
one('image.replace', ids=[kid(kid(f, 'Button · PROFILE → J05d'), 'portrait · commander')], data=b64(avatar(4, 32), quality=90))
shown['J05am'] = f
note(f, 'J05am · The Tour of Duty (J05h): the figure that marks your place on the line wears your look, and so does the head on PROFILE. No fire here. Nothing else changes. (#484)')

# ---- LATER, not in the first version: a third choice in CHANGE LOOK
f = fresh('J05a ', 'J05an')
drop(*[k['id'] for k in kids(f) if k['name'] in ('Units of your loadout', 'Line · what a tap does', 'Handle · panel out')])
hall = base64.b64decode(one('file.export', ids=[kid(find('J03b '), 'Hangar (the live hall) · hub-rhino')], format='png', scale=2)['data'])
one('image.replace', ids=[kid(f, 'Hangar (the live hall) · look-wolf')], data=b64(Image.open(io.BytesIO(hall)).convert('RGB'), 'JPEG', quality=86))
panel = kid(f, 'Panel (glass) · Sticker')
stand(f, 4, ANCHOR, 270, TOP, K, position(f, panel), FIERCE, floor=345)
drop(*[k['id'] for k in kids(panel) if k['name'] not in ('Tab · Sticker', 'Tab · Camo')])
third = one('edit.duplicate', ids=[kid(panel, 'Tab · Camo')], dx=0, dy=0, map=True)['map'][str(kid(panel, 'Tab · Camo'))]
put(third, name='Tab · Theme', interactions=[])
for j, tab in enumerate((kid(panel, 'Tab · Sticker'), kid(panel, 'Tab · Camo'), third)):
    put(tab, x=10 + j * 90, width=88)
    t = kids(tab)[0]['id']
    put(t, width=88, x=0)
put(kid(panel, 'Tab · Sticker'), fill='#2B3036'); put(kids(kid(panel, 'Tab · Sticker'))[0]['id'], fill=BONE)
put(third, fill=BONE); put(kids(third)[0]['id'], fill='#101112', characters='THEME')
THEMES = (('Destruction', 'Grows with units you destroy', 'In use', True),
          ('Veteran', 'Grows with battles you fight', 'At Lieutenant · 3 500 RP', False),
          ('Winner', 'Grows with battles you win', 'At Captain · 5 500 RP', False))
for j, (title, how, state, mine) in enumerate(THEMES):
    y = 66 + j * 100
    row = new('frame', panel, f'Theme · {title}', 10, y, 268, 92, fill='#2B3036', stroke=GOLD if mine else '#50575E', cornerRadius=8, cornerStyle='chamfer', clip=False)
    if mine: put(row, strokeWeight=2)
    head = head_only(4, 64)
    if mine: place(row, 'Head · ground', Image.new('RGB', (128, 128), '#646A6F'), 10, 14, 64, 64)
    # no figures of these themes are drawn yet: a plain dark outline of him as he is today
    place(row, 'Head', head if mine else ghost(head_only(1, 64)), 10, 14, 64, 64)
    text(row, 'Title', title.upper(), 86, 6, None, 22, weight=800, display=True)
    text(row, 'How', how, 86, 36, 174, 12, DIM, 400)
    if mine: text(row, 'State', state, 86, 66, 174, 12, GOLD, 700)
    else:
        text(row, 'Lock', 'Locked · Tour of Duty', 86, 54, None, 12, BONE, 700)
        text(row, 'State', state, 86, 70, 176, 12, DIM, 400)
one('node.reparent', ids=[kid(f, 'YOUR LOOK')], parent=f)       # the title stays on top of the figure
later = new('rectangle', f, 'Later · ground', 140, 52, 270, 24, fill=GOLD, cornerRadius=4)
text(f, 'Later', 'LATER · NOT IN THE FIRST VERSION', 140, 57, 270, 12, '#101112', 700, 'center')
shown['J05an'] = f
note(f, 'J05an · LATER, not in the first version: CHANGE LOOK gets a third choice beside insignia and camo: the theme of your figure. Destruction is what everybody has; Veteran and Winner open at stops of the Tour of Duty (proposed: Lieutenant and Captain). All themes count all the time, so a theme opens at the look already earned; changing is free. No figures for Veteran and Winner exist yet. (#484)')

# new screens of one family in a row, so they are easy to find in the app
base = max(get(k['id'])['absoluteBounds']['y'] + get(k['id'])['absoluteBounds']['height'] for k in kids(page) if k['id'] not in shown.values())
x0 = 0
for j, code in enumerate(OWN):
    put(shown[code], x=(j % 6) * 920, y=base + 300 + (j // 6) * 460)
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
