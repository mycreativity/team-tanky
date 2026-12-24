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
# The first version is Rookie to Demolisher (J03t to J03ae, J07g, J07h, J10n to J10q, J05ao, J05ap). The screens with the Commander are for later.
# Their looks: art/ranks-grow-484/img/final/<rank>-2..4.png and looks.json {w, h, cx: the face, eyes, patch}; look 1 is today's figure.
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
# units destroyed since the rank began, for look 2, 3 and 4 (#484, comment 10436): every rank starts over. Commander and higher have no steps yet.
RSTEPS = {'rookie': (1, 3, 5), 'gunner': (2, 4, 7), 'corporal': (5, 14, 25), 'sergeant': (5, 14, 25), 'demolisher': (6, 18, 32), 'marine': (20, 60, 120)}
STEPS = (20, 60, 120)                   # the Commander's screens for later only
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

def fire(fierce, only=0, clear=False):
    """`only`: -1 or 1 keeps the left or the right side of it: on the versus screen the outer one, clear of the bar and the words.
    `clear`: the tank stands to the right of the figure, so the smoke keeps to the left and is thinner."""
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
        up = rnd.uniform(30, 120 if fierce else 80)
        if clear: x = mid - abs(x - mid)
        paste(smoke.resize((round(s * K), round(s * K)), Image.LANCZOS), x - s / 2, floor - up - s / 2, (1.5 if fierce else 1.25) * (.65 if clear else 1))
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
THIN = fire(True, clear=True)        # the first five ranks in the hangar and the rewards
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
LATER = ' · LATER (Commander)'
for code in list(OWN):
    if code != 'J05an': OWN[code] += LATER
FIRST = {
    'J03t': 'J03t · Hangar · Rookie, look 4', 'J03u': 'J03u · Hangar · Gunner, look 4', 'J03v': 'J03v · Hangar · Corporal, look 4',
    'J03w': 'J03w · Hangar · Sergeant, look 4', 'J03x': 'J03x · Hangar · Demolisher, look 4',
    'J03y': 'J03y · Hangar · Corporal, look 1', 'J03z': 'J03z · Hangar · Corporal, look 2', 'J03aa': 'J03aa · Hangar · Corporal, look 3',
    'J03ab': 'J03ab · Hangar · Rookie, look 4 on 667 x 375', 'J03ac': 'J03ac · Hangar · Rookie, look 4 with a notch',
    'J03ad': 'J03ad · Hangar · Demolisher, look 4 on 667 x 375', 'J03ae': 'J03ae · Hangar · Demolisher, look 4 with a notch',
    'J07g': 'J07g · Loading · Gunner look 4 against Demolisher look 4', 'J07h': 'J07h · Loading · look 4 against look 4 on 667 x 375',
    'J10n': 'J10n · Rewards · Corporal, how far the next look is',
    'J10o': 'J10o · Rewards · Corporal to Ruthless · 1 the count gets there', 'J10p': 'J10p · Rewards · Corporal to Ruthless · 2 the blast',
    'J10q': 'J10q · Rewards · Corporal to Ruthless · 3 she stands',
    'J05ao': 'J05ao · Profile · Corporal, the four looks', 'J05ap': 'J05ap · Tour of Duty · Corporal, your place on the road'}
FIRST.update({
    'J03af': 'J03af · Hangar · Marine, look 2', 'J03ag': 'J03ag · Hangar · Marine, look 3', 'J03ah': 'J03ah · Hangar · Marine, look 4',
    'J03ai': 'J03ai · Hangar · Marine, look 4 on 667 x 375', 'J10r': 'J10r · Rewards · the top look is reached',
    'J10s': 'J10s · Rewards · two looks in one battle · 1 Hardened', 'J10t': 'J10t · Rewards · two looks in one battle · 2 Ruthless',
    'J10v': 'J10v · Rewards · promotion · 1 the old rank\'s last look', 'J10w': 'J10w · Rewards · promotion · 2 the new rank in look 1',
    'J10aa': 'J10aa · Rewards · narrow screen · 1 the blast, no panel yet', 'J10ab': 'J10ab · Rewards · narrow screen · 2 the new look, no panel yet',
    'J10ac': 'J10ac · Rewards · narrow screen · 3 the panel comes in'})
OWN.update(FIRST)
for code in OWN:
    drop(*[k['id'] for k in kids(page) if k['name'].startswith(code + ' ')])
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

def versus(code, W, H, safe, them, draw=None, by=None, ranks=(RANK, RANK)):
    f = fresh('J07 ', code, W, H)
    drop(*[k['id'] for k in kids(f)])
    small = W - 2 * safe < 750
    place(f, 'Two armies · woodland and brush', ground(W, H), 0, 0, W, H, quality=86)
    k = .29 if small else .32
    cx = safe + (108 if small else 130)
    for own, n, sticker, side in ((True, 1, WOLF, ' · you'), (False, 4, SKULL, ' · them')):
        if draw: draw(f, own, cx if own else W - cx, H, small, side)
        else: stand(f, n, sticker, cx if own else W - cx, 14, k, len(kids(f)), OUTER[-1 if own else 1] if n > 1 else None, floor=H - 48, mirrored=not own, fade=True, side=side)
        iw = 80 if small else 118
        x = (safe + (196 if small else 250))
        iy = 40 if draw else 48
        e = Image.open(os.path.join(GAME, f'sticker-{sticker}.webp')).convert('RGBA')
        e = e.crop(e.getbbox())
        s = min(iw / e.width, iw * 1.1 / e.height)
        x = x + (iw - e.width * s) / 2 if own else W - x - iw + (iw - e.width * s) / 2
        i = place(f, 'Insignia · ' + ('you' if own else 'them'), e, x, iy + (iw * 1.1 - e.height * s) / 2, e.width * s, e.height * s)
        one('effect.add', ids=[i], effect={'type': 'dropShadow', 'color': '#00000099', 'offset': [0, 3], 'radius': 6, 'spread': 0, 'visible': True, 'blend': 'normal'})
    text(f, 'Battle line', 'DRY RIVER · 1 AGAINST 1 · UP TO 10 MIN', 0, 11, W, 12, weight=700, align='center', shadow=True)
    bx = safe + (96 if small else 134)
    bw, by = W - 2 * bx, by or H - 180
    new('rectangle', f, 'Band', bx, by, bw, 62, fill='#101214E0')
    new('rectangle', f, 'Band · you', bx, by, 6, 62, fill=YOU)
    new('rectangle', f, 'Band · them', bx + bw - 6, by, 6, 62, fill=BONE)
    col = min(196, bw // 2 - 66)
    for own, who, side in ((True, 'MARTEN', ' · you'), (False, them, ' · them')):
        x, al = (bx + 16, 'left') if own else (bx + bw - 16 - col, 'right')
        text(f, 'Name' + side, who, x, by + 2, col, 30, weight=800, align=al, display=True, shadow=True, letterSpacing='3%')
        text(f, 'Rank' + side, ranks[0 if own else 1], x, by + 39, col, 14, YOU if own else BONE, align=al, shadow=True)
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

f = rewards('J10j', f'{STEPS[2] - 111} to your next look')
behind(f, 3, FIERCE)
shown['J10j'] = f
note(f, f'J10j · After a battle, the rewards as J10a with one line more, under Parts: the units you destroyed and how many are left to your next look (at {", ".join(map(str, STEPS))}). The panel stays in the middle; the figure stands under it. His fire is fierce again. At look 4 the line says only the number of this battle. A promotion (J10c) shows the next person in look 1: every rank starts over. (#484)')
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
def profile(code, W, H, safe, n, count, numbers, name='MARTEN', draw=None, heads=None, steps=STEPS, who='Commander', total=None):
    f = fresh('J05d ', code, W, H)
    small = (W, H) != (844, 390)
    x0 = 214 if not small else safe + (148 if not safe else 163)
    right = W - safe - (36 if not small else 8)
    cw = right - x0
    put(kid(f, 'Hangar (the live hall) · hub-rhino'), x=(W - 844) / 2)
    put(kid(f, 'Shade'), width=W, height=H)
    old = kid(f, 'Figure · Commander'); at = position(f, old); drop(old)
    k = (378 if (W, H) != (667, 375) else 354) / 1310
    if draw: draw(f, at)
    else: stand(f, n, ANCHOR, (103 if not small else safe + (70 if not safe else 80)), 58, k, at)          # below the back button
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
    if total:                                       # one tile more: all units ever destroyed
        fourth = one('edit.duplicate', ids=[tiles[0]], dx=0, dy=0, map=True)['map'][str(tiles[0])]
        put(fourth, name='Number · Destroyed in all')
        for j, tile in enumerate(tiles + [fourth]): put(tile, y=py + j * 20, width=118, height=18)
        a, b = [c['id'] for c in kids(fourth)]
        put(a, characters=total)
        put(b, characters='destroyed in all', x=7 + get(a)['width'] + 5)
        for tile in tiles + [fourth]:
            a, b = [c['id'] for c in kids(tile)]
            put(a, fontSize=13, y=1); put(b, fontSize=11, y=3, x=7 + get(a)['width'] + 5)
    px = x0 + (100 if small else 108) + (20 if total else 0)
    pw = right - px
    p = new('frame', f, 'Looks · your four', px, py, pw, ph, fill='#1C1F22D9', stroke='#50575E', cornerRadius=8, cornerStyle='chamfer', clip=False)
    text(p, 'Count', count, 10, 2, None, 24, weight=900, display=True, letterSpacing='3%')
    text(p, 'Count · caption', f'destroyed as {who}', 10, 33, None, 12, DIM, 400)
    have = 1 + sum(int(count.replace(' ', '')) >= s for s in steps)
    tx = pw - 4 * 46 - 3 * (8 if small else 16) - 10
    if have < 4: text(p, 'To next', f'{steps[have - 1] - int(count.replace(" ", ""))} to the next', 10, 56, tx - 18, 12, GOLD, 700)
    else: text(p, 'To next', 'All four reached', 10, 56, tx - 18, 12, GOLD, 700)
    how = text(p, 'How it works', 'Every new rank starts over.', tx, 3, None, 12, BONE, 600)
    put(how, x=min(tx, pw - get(how)['width'] - 8))
    for j in range(4):
        x = tx + j * (46 + (8 if small else 16))
        head = heads[j] if heads else head_only(j + 1, 46)
        i = place(p, f'Look {j + 1}', head if j < have else ghost(head), x, 18, 46, 46)
        put(i, cornerRadius=4)
        if j < have:
            i2 = place(p, f'Look {j + 1} · ground', Image.new('RGB', (92, 92), '#646A6F'), x, 18, 46, 46, position(p, i))
            put(i2, cornerRadius=4)
        if j + 1 == have: put(i, stroke=GOLD, strokeWeight=2)
        label = 'start' if j == 0 else f'{steps[j - 1]}'
        text(p, f'Look {j + 1} · needs', label, x, 65, 46, 12, GOLD if j + 1 == have else DIM, 700 if j + 1 == have else 400, 'center')
    if safe:
        for x in (0, W - safe): new('rectangle', f, 'Notch side: nothing to tap', x, 0, safe, H, fill='#000000', opacity=.35)
        new('rectangle', f, 'Home bar: nothing to tap', safe, H - 21, W - 2 * safe, 21, fill='#000000', opacity=.2)
    shown[code] = f
    return f

f = profile('J05aj', 844, 390, 0, 3, '87', ('11', '6', '13 900'))
note(f, f'J05aj · The profile (J05d) with a quiet row of the four looks: the ones you reached in colour with yours framed, the ones ahead as dark shapes with the units destroyed they need ({", ".join(map(str, STEPS))}). Left of them your count, which the tile "Units destroyed" showed before, and how many are left. One line says how it works. A tap on the row does nothing. Battles, won and parts stay, in a narrow column. (#484)')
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

for i in shown.values():
    a = get(i).get('annotations')
    if a: note(i, a[0]['label'] + ' The Commander has no steps and no line in the first version: what this screen shows of them is a placeholder.')

# ====  the first version: Rookie, Gunner, Corporal, Sergeant, Demolisher  ===============================================
sys.path.insert(0, os.path.join(ROOT, 'tools', 'images'))
from rank_pictures import portrait
from rank_road_data import MARKS
NEW = os.path.join(ROOT, 'art', 'ranks-grow-484', 'img', 'final')
FIVE = json.load(open(os.path.join(NEW, 'looks.json')))
TODAY = {'rookie': 'rookie-3', 'gunner': 'gunner', 'corporal': 'corporal', 'sergeant': 'sergeant', 'demolisher': 'demolisher', 'marine': 'marine-2'}
# the person is the same size in every look, whatever is carried: this far from the eyes to where the drawing is cut, as today's figure in the hangar
D = 372
BOOST = {1: 1.0, 2: 1.0, 3: 1.0, 4: 1.03}
EYES = 93               # screen y of the eyes in the hangar

def five(rank, n):
    if n == 1:
        im = Image.open(os.path.join(IMG, f'ranks-final-{TODAY[rank]}.png')).convert('RGBA')
        im = im.crop(im.getbbox())
    else:
        im = Image.open(os.path.join(NEW, f'{rank}-{n}.png')).convert('RGBA')
    return im, FIVE[rank][f'look{n}']

def scale5(rank, n, d=D):
    m = FIVE[rank][f'look{n}']
    return d * BOOST[n] / (m['h'] - m['eyes'])

def dressed5(rank, n, sticker, k, mirrored=False, fade=False, cut=None):
    """As dressed(): look 1 has no patch and so no insignia. `cut`: keep this many screen px from the top."""
    im, m = five(rank, n)
    cx, patch = m['cx'], m.get('patch')
    if mirrored:
        im, cx = im.transpose(Image.FLIP_LEFT_RIGHT), m['w'] - cx
        if patch: patch = [m['w'] - patch[0]] + patch[1:]
    if patch:
        px, py, r = patch
        e = Image.open(os.path.join(GAME, f'sticker-{sticker}.webp')).convert('RGBA')
        e = e.crop(e.getbbox())
        s = r * 1.62 / max(e.size)
        e = e.resize((round(e.width * s), round(e.height * s)), Image.LANCZOS)
        im.alpha_composite(e, (px - e.width // 2, py - e.height // 2))
    w, h = m['w'] * k, m['h'] * k
    im = im.resize((round(w * 2), round(h * 2)), Image.LANCZOS)
    if cut and cut < h:
        im, h = im.crop((0, 0, im.width, round(cut * 2))), cut
    if fade:
        a = Image.new('L', (1, im.height))
        end, span = fade if isinstance(fade, tuple) else (.96, .3)
        for y in range(im.height): a.putpixel((0, y), round(255 * min(1, max(0, (end - y / im.height) / span))))
        im.putalpha(ImageChops.multiply(im.getchannel('A'), a.resize(im.size)))
    return im, cx * k, w, h

def face_x(rank, n, k, want, right, least):
    """Where the face stands: at `want`, or further left so that nothing reaches past `right` (the tank), but never left of `least` (the buttons)."""
    m = FIVE[rank][f'look{n}']
    return max(least, min(want, right - (m['w'] - m['cx']) * k))

def stand5(f, rank, n, sticker, fx, ey, k, index, flame=None, floor=345, mirrored=False, fade=False, side='', cut=None, only=None):
    im, c, w, h = dressed5(rank, n, sticker, k, mirrored, fade, cut)
    if flame is not None:
        # the figure's edges down by the floor, in screen px from the face
        row = round((floor - 25 - (ey - FIVE[rank][f'look{n}']['eyes'] * k)) * 2)
        box_ = im.getchannel('A').crop((0, max(0, row - 40), im.width, min(im.height, row + 40))).point(lambda v: 255 if v > 128 else 0).getbbox() or (0, 0, im.width, 0)
        edge = {-1: c - box_[0] / 2, 1: box_[2] / 2 - c}
        half = {-1: flame.crop((0, 0, flame.width // 2, flame.height)), 1: flame.crop((flame.width // 2, 0, flame.width, flame.height))}
        for d_ in ((-1, 1) if only is None else (only,)):
            push = min(95, max(0, edge[d_] - 72))
            x = fx - FW / 2 if d_ < 0 else fx
            place(f, f'Fire · {"nearly out" if flame is LOW else "fierce"} · {"left" if d_ < 0 else "right"}{side}', half[d_], x + d_ * push, floor + 20 - FH, FW / 2, FH, index)
            index += 1
    return place(f, f'Rank figure · {rank.title()} · look {n}' + side, im, fx - c, ey - FIVE[rank][f'look{n}']['eyes'] * k, w, h, index)

def head5(rank, n, size, bare=False):
    """The small portrait of a look: the same framing for all four."""
    if n == 1: return portrait(rank).convert('RGBA').resize((size * 4, size * 4), Image.LANCZOS)
    im, m = five(rank, n)
    side = round(.27 * (m['h'] - m['eyes']))
    top = m['eyes'] - round(side * .45)
    head = im.crop((m['cx'] - side // 2, top, m['cx'] + side // 2, top + side)).resize((size * 4, size * 4), Image.LANCZOS)
    if bare: return head
    g = Image.new('RGBA', head.size)
    d2 = ImageDraw.Draw(g)
    for y in range(g.height):
        t = y / g.height
        d2.line((0, y, g.width, y), fill=(round(112 - 44 * t), round(118 - 44 * t), round(122 - 44 * t), 255))
    g.alpha_composite(head)
    return g

# rank: number, points now, points of the rank, of the next one, its name, parts
STATE = {'rookie': (1, 30, 0, 40, 'Gunner', '90'), 'gunner': (2, 75, 40, 100, 'Corporal', '210'), 'corporal': (3, 205, 100, 350, 'Sergeant', '310'),
         'sergeant': (4, 560, 350, 600, 'Demolisher', '920'), 'demolisher': (5, 860, 600, 900, 'Marine', '1 240'), 'marine': (6, 1150, 900, 2000, 'Commander', '1 420')}
def plate5(f, rank, n, rp=None, name=None):
    """The name plate: portrait, mark, rank and points."""
    _, now, low, high, nxt, _ = STATE[rank]
    rp = rp or now
    p = kid(f, 'Plate/Profile')
    one('image.replace', ids=[kid(p, 'Avatar')], data=b64(head5(rank, n, 53), quality=90))
    t = kid(p, 'Text')
    if name:
        put(kid(t, 'Name'), characters=name)
        fit(kid(t, 'Name'), 180)
    row = kid(t, 'Rank row')
    mark, words_ = [c['id'] for c in kids(row)]
    # the mark inside the plate's instance cannot take another path: it is made see-through (it keeps its room), and the glyph of the screen is drawn anew
    put(mark, opacity=0)
    glyph = [c['id'] for c in kids(f) if c['name'] == 'Rank glyph']
    if glyph:
        g = get(glyph[0]); x, y, at = g['x'], g['y'], position(f, glyph[0])
        drop(glyph[0])
        i = new('vector', f, 'Rank glyph', x, y, path=MARKS[rank.title()], fill=GOLD)
        one('node.reparent', ids=[i], parent=f, index=at)      # in its old place: under the scrim where there is one
        b0 = get(i)
        kx = 14 / 24
        put(i, width=b0['width'] * kx, height=b0['height'] * kx)
        put(i, x=x + 7 - b0['width'] * kx / 2, y=y + 7 - b0['height'] * kx / 2)
    put(words_, characters=f'{rank.upper()} · {rp} RP')
    bar = kid(t, 'Bar · rank points')
    put(kid(bar, 'Rank points'), width=max(3, 180 * (rp - low) / (high - low)))
    put(kid(t, 'To next rank'), characters=f'{high - rp} RP to {nxt}')

def hangar5(code, rank, n, w=844, h=390, safe=0, name=None):
    src = 'J03b ' if (w, h) == (844, 390) else 'J03n ' if w == 667 else 'Edge · Hangar'
    f = fresh(src, code, w, h)
    if w == 667:
        drop(*[k['id'] for k in kids(f) if k['name'] in ('Notice', 'Closed', 'Word')])
        battle = kid(f, 'Button/Battle')
        for k_ in kids(battle): put(k_['id'], visible=True)
        put(kid(f, 'Wall lamp (battle ready)'), visible=True)
        put(battle, opacity=1)
    old = kid(f, 'Rank figure'); at = position(f, old); drop(old)
    k = scale5(rank, n)
    fx = face_x(rank, n, k, 132, 332 if w == 844 else 282, 108 if w == 844 else 96) + safe     # small and notched: as far left as the buttons allow
    ey = EYES
    if (rank, n) == ('gunner', 4):              # the machine gun is the point: smaller, feet on the bottom edge, the gun above CHANGE LOOK
        k = 336 / FIVE[rank]['look4']['h']
        fx, ey = {844: 155, 667: 140, 852: 214}[w], h - 336 + FIVE[rank]['look4']['eyes'] * k
    stand5(f, rank, n, ANCHOR, fx, ey, k, at, THIN if n > 1 else None, floor=h - 45)
    plate5(f, rank, n, name=name)
    put(kid(kid(f, 'Plate/Parts'), 'Money'), characters=STATE[rank][5])
    shown[code] = f
    return f

WHO = {'rookie': 'a tube launcher of four and a pack of rockets', 'gunner': 'a machine gun and its drum', 'corporal': 'a cut-off saw and a great wrench',
       'sergeant': 'a sledgehammer and a hook', 'demolisher': 'a bomb under his arm and the plunger in his hand', 'marine': 'a suit of leaves and netting and a long rifle'}
for code, rank in zip(('J03t', 'J03u', 'J03v', 'J03w', 'J03x'), TODAY):
    f = hangar5(code, rank, 4)
    if rank == 'corporal': plate5(f, rank, 4, rp=340)          # not her state of the story (205 RP): a later moment
    SIZE = {'gunner': 'He is smaller than in look 1 (his head about 90 %), so that the gun is in view'}
    note(f, f'{code} · The hangar, {rank.title()} in look 4, He rules ({RSTEPS[rank][2]} units destroyed as {rank.title()}): {WHO[rank]}. {SIZE.get(rank, "The person is as large as in look 1")}; what is carried may reach over the tail of the tank, behind a button or off the screen, never over the turret and gun. Every button stays on top. The insignia on the vest is the player\'s own. The small fire behind is as fierce as the last battle is recent. (#484)')
f = hangar5('J03y', 'corporal', 1)
note(f, 'J03y · Corporal, look 1: the figure of today, as it is (she still wears her headset), shown here for comparison. No patch on her clothes, so no insignia, and no fire. (#484)')
f = hangar5('J03z', 'corporal', 2)
note(f, f'J03z · Corporal, look 2, Hardened ({RSTEPS["corporal"][0]} units destroyed as Corporal). From here the player\'s insignia is on the vest and the fire burns after a battle. This is her as she stands now: 205 RP, 12 units destroyed as Corporal. (#484)')
f = hangar5('J03aa', 'corporal', 3)
plate5(f, 'corporal', 3, rp=317); put(kid(kid(f, 'Plate/Parts'), 'Money'), characters='451')
note(f, f'J03aa · Corporal, look 3, Ruthless ({RSTEPS["corporal"][1]} units destroyed as Corporal): where she gets to two battles later (J10o to J10q). (#484)')
for code, rank, w, h, safe in (('J03ab', 'rookie', 667, 375, 0), ('J03ac', 'rookie', 852, 393, 59), ('J03ad', 'demolisher', 667, 375, 0), ('J03ae', 'demolisher', 852, 393, 59)):
    f = hangar5(code, rank, 4, w, h, safe, LONG)
    note(f, f'{code} · {rank.title()} in look 4, one of the two widest, ' + ('on 667 x 375' if w == 667 else 'on a phone with a notch') + ', with the widest call sign of 16 characters. (#484)')

for code, n in (('J03af', 2), ('J03ag', 3), ('J03ah', 4)):
    f = hangar5(code, 'marine', n)
    plate5(f, 'marine', n, rp={2: 1150, 3: 1450, 4: 1850}[n])
    note(f, f'{code} · The hangar, Marine in look {n} ({RSTEPS["marine"][n - 2]} units destroyed as Marine). The insignia lies on the patch; in look 4 left of the rifle. (#484)')
f = hangar5('J03ai', 'marine', 4, 667, 375, 0, LONG)
plate5(f, 'marine', 4, rp=1850, name=LONG)
note(f, 'J03ai · Marine in look 4 on 667 x 375, with the widest call sign of 16 characters. (#484)')

# ---- versus: the widest pair
def pair(them_name):
    def draw(f, own, x, H, small, side):
        rank, sticker = ('gunner', WOLF) if own else ('demolisher', SKULL)
        d, ey = (340, 68) if small else (356, 72)
        k, fade = scale5(rank, 4, d), True
        if own:                                       # the Gunner stands higher and smaller: the gun shows above the name plate
            k, fade = (.206 if small else .21), (1.02, .14)
            ey = FIVE[rank]['look4']['eyes'] * k
        stand5(f, rank, 4, sticker, x, ey, k, len(kids(f)), FIERCE, floor=H - 48, mirrored=not own, fade=fade, side=side, only=-1 if own else 1)
    return draw
f = versus('J07g', 844, 390, 0, 'KESTREL_77', draw=pair('KESTREL_77'), by=268, ranks=('Gunner', 'Demolisher'))
note(f, 'J07g · The versus screen with the widest pair: a Gunner against a Demolisher, both in look 4. The band lies a little lower than on J07, so that it never covers an insignia on a vest. (#484)')
f = versus('J07h', 667, 375, 0, LONG, draw=pair(LONG), by=250, ranks=('Gunner', 'Demolisher'))
note(f, 'J07h · J07g on 667 x 375 with the widest call sign of 16 characters. (#484)')

# ---- after a battle: the Corporal from Hardened to Ruthless. One story, about 9 units destroyed a battle, two wins in her first five battles:
#      after battle 5: 205 RP, 43 destroyed (the hangar, the profile and the tour). 6: lost, 235 RP, 52. 7: won, 317 RP, 61 (look 3).
def rewards5(code, value, color, rp, count, before, wallet, rows={}, rank='corporal', tank=('heavy', 'Bison')):
    _, _, low, high, nxt, _ = STATE[rank]
    f = rewards(code, value, color, count)
    r = kid(f, 'Rewards')
    for k_ in kids(r):
        if k_['name'] == 'COMMANDER · 2 379 RP': put(k_['id'], characters=f'{rank.upper()} · {rp} RP')
        elif k_['name'] == '1 121 RP to Lieutenant': put(k_['id'], characters=f'{high - rp} RP to {nxt}')
        elif k_['name'] == 'Rail · before': put(k_['id'], width=446 * before / (high - low))
        elif k_['name'] == 'Rail · this battle': put(k_['id'], x=20 + 446 * before / (high - low), width=446 * (rp - low - before) / (high - low))
        elif k_['name'] == '171 RP to go': put(k_['id'], characters=f'{high - rp} RP to go')
        elif k_['name'] == 'Tank': put(k_['id'], characters=tank[1])
        elif k_['name'] in rows:
            node = get(k_['id'])
            put(k_['id'], characters=rows[k_['name']])
            if node['x'] > 100: put(k_['id'], x=node['x'] + node['width'] - get(k_['id'])['width'])     # it stays against its right edge
    card = kid(r, 'Stop · tank')
    pics = [c for c in kids(card) if 'lock' not in c['name'].lower()]
    big = max(pics, key=lambda c: get(c['id'])['width'] * get(c['id'])['height'] if c['name'] != 'Ground' else 0)
    bison = Image.open(os.path.join(IMG, 'road', f'unit-{tank[0]}.webp')).convert('RGBA')
    drop(*[c['id'] for c in kids(card) if c['name'].startswith(('tank', 'Sticker', 'insignia', 'Insignia', 'sticker'))])
    s = min(68 / bison.width, 52 / bison.height)
    place(card, 'unit · heavy', bison, (80 - bison.width * s) / 2, (74 - bison.height * s) / 2 + 2, bison.width * s, bison.height * s)
    put(kid(f, 'Plate/Parts · counting, on the hangar’s own'), opacity=1)
    money = [c for c in kids(kid(f, 'Plate/Parts · counting, on the hangar’s own')) if c['type'] == 'TEXT']
    put(money[0]['id'], characters=wallet)
    return f

def behind5(f, n, flame, rp=175, rank='corporal'):
    old = kid(f, 'Rank figure'); at = position(f, old); drop(old)
    k = scale5(rank, n)
    fig = stand5(f, rank, n, ANCHOR, 108, EYES, k, at, flame, floor=345)
    plate5(f, rank, n, rp=rp)
    return fig

LOST = {'Victory': 'Defeat', '+50 RP': '+20 RP', '3 240 damage': '1 000 damage', '+32 RP': '+10 RP', '+108': '+33'}
WON = {'rp': 317, 'count': '7 this battle', 'before': 135, 'wallet': '451'}
f = rewards5('J10n', f"{RSTEPS['corporal'][1] - 13} to your next look", BONE, 235, '1 this battle', 105, '343', LOST); behind5(f, 2, THIN, rp=235); shown['J10n'] = f
note(f, f'J10n · Later, after her sixth battle (lost): a Corporal of 235 RP with 13 units destroyed as Corporal. One line under Parts, what this battle destroyed and how far the next look is. The panel stays in the middle; the figure gives way and the face stays free. (#484)')
f = rewards5('J10o', 'New look!', GOLD, **WON); lit(f); fig = behind5(f, 2, THIN, rp=317)
sparks(f, 96, 200, 30, 112, position(f, fig) + 1); shown['J10o'] = f
note(f, f'J10o · After her seventh battle (won) the count passes {RSTEPS["corporal"][1]} (20): "New look!", sparks start. No extra screen and no extra tap; closing skips it and the hangar shows the new look. (#484)')
f = rewards5('J10p', 'New look!', GOLD, **WON); lit(f); fig = behind5(f, 3, None, rp=317)
c = Image.open(os.path.join(ROOT, 'art', 'living-items-484', 'img', 'web', 'boom.webp')).convert('RGBA')
q = c.width // 6
place(f, 'Blast · behind her', c.crop((q * 2, 0, q * 3, q)).resize((q * 8, q * 8), Image.BICUBIC), 108 - 190, 215 - 225, 380, 380, position(f, fig))
dark, c3, w3, h3 = dressed5('corporal', 3, ANCHOR, scale5('corporal', 3))
shade = Image.new('RGBA', dark.size, '#0A0806'); shade.putalpha(dark.getchannel('A').point(lambda v: round(v * .86)))
place(f, 'Blast · she is a shadow in it for a moment', shade, 108 - c3, EYES - FIVE['corporal']['look3']['eyes'] * scale5('corporal', 3), w3, h3, position(f, fig) + 1)
sparks(f, 108, 190, 60, 165, position(f, fig)); shown['J10p'] = f
note(f, 'J10p · About half a second: a blast behind her, the new figure a dark shape in it. (#484)')
f = rewards5('J10q', 'New look!', GOLD, **WON); lit(f); fig = behind5(f, 3, THIN, rp=317)
sparks(f, 108, 200, 18, 130, position(f, fig)); shown['J10q'] = f
note(f, 'J10q · She stands there as Ruthless, the fire at its fiercest; her portrait in the name plate has changed with her. (#484)')

# ---- the line at the top look
f = rewards5('J10r', 'Top look reached', BONE, 520, '4 this battle', 140, '1 020', LOST, rank='sergeant', tank=('breaker', 'Rhino'))
behind5(f, 4, THIN, rp=520, rank='sergeant'); shown['J10r'] = f
note(f, 'J10r · Another moment: a Sergeant who has all four looks. The line says "Top look reached" where the count to the next look stood. (#484)')

# ---- one battle that passes two looks: a new Gunner destroys 5 (look 2 at 2, look 3 at 4)
TWO = {'rp': 74, 'count': '5 this battle', 'before': 4, 'wallet': '150', 'rows': LOST, 'rank': 'gunner', 'tank': ('laser', 'Gecko')}
for code, n, flame, say in (('J10s', 2, None, 'the first: Hardened stands there for about a second, then the next blast follows.'),
                            ('J10t', 3, THIN, 'the highest stays: Ruthless, the fire at its fiercest.')):
    f = rewards5(code, 'New look!', GOLD, **TWO); lit(f); fig = behind5(f, n, flame, rp=74, rank='gunner')
    sparks(f, 108, 200, 30 if n == 2 else 18, 112 if n == 2 else 130, position(f, fig) + (1 if n == 2 else 0)); shown[code] = f
    note(f, f'{code} · One battle passes two looks (a new Gunner, 5 destroyed): {say} Each look is shown briefly, in turn. (#484)')

# ---- a promotion: first the old rank's last look, then the promotion screen of today with the new figure in look 1
f = rewards5('J10v', 'New look!', GOLD, 399, '6 this battle', 217, '559', rank='sergeant', tank=('breaker', 'Rhino'))
# (the rail: she was 33 RP short of Sergeant)
r = kid(f, 'Rewards')
put(kid(r, 'Rail · before'), width=0.1); put(kid(r, 'Rail · this battle'), x=20, width=446 * 49 / 250)
lit(f); fig = behind5(f, 4, THIN, rp=399)          # the Corporal still; the plate already says Sergeant
plate5(f, 'sergeant', 1, rp=399)
sparks(f, 108, 200, 18, 130, position(f, fig)); shown['J10v'] = f
note(f, 'J10v · Her eighth battle brings the promotion. It still counts for the old rank: 26 destroyed as Corporal, so first her last look as Corporal, He rules; the name plate already shows the new rank. (#484)')

f = fresh('J10c ', 'J10w')
for name, say in (('RANK 6', 'RANK 4'), ('MARINE', 'SERGEANT'), ('You have left the demolishers behind.', 'You have left the corporals behind.'), ('VIPER', None)):
    if say: put(kid(f, name), characters=say)
def swap(f, old, rank, n, cx, top, height):
    i = kid(f, old); at = position(f, i); drop(i)
    m = five(rank, n)[1]
    im = dressed5(rank, n, ANCHOR, height / m['h'])[0]
    w = im.width * height / im.height
    return place(f, f'Rank figure · {rank.title()} · look {n}', im.resize((round(w * 2), round(height * 2)), Image.LANCZOS), cx - w / 2, top, w, height, at)
swap(f, 'Figure · Demolisher, stepping back', 'corporal', 4, 58, 4, 335)
swap(f, 'Figure · Marine', 'sergeant', 1, 122, 18, 372)
unit = kid(f, 'New unit · Viper')
i = kid(unit, 'unit · atgm'); at = position(unit, i); drop(i)
bison = Image.open(os.path.join(IMG, 'road', 'unit-heavy.webp')).convert('RGBA')
k = min(170 / bison.width, 96 / bison.height)
place(unit, 'unit · heavy', bison, (226 - bison.width * k) / 2, (102 - bison.height * k) / 2, bison.width * k, bison.height * k, at)
put(unit, name='New unit · Bison'); put(kid(unit, 'VIPER'), characters='BISON'); put(kid(unit, 'Type · Tank hunter'), characters='HEAVY · BATTLE TANK')
third = [c['id'] for c in kids(unit) if c['name'] == 'Level bar']
for bar in third: put(bar, fill=GOLD)
camo = kid(f, 'New camo · Fleck')
i = kid(camo, 'Pattern · fleck'); at = position(camo, i); drop(i)
city = Image.open(os.path.join(GAME, 'camo-4.webp')).convert('RGB')
q = min(city.width / 134, city.height / 102)
place(camo, 'Pattern · city', city.crop((0, 0, round(134 * q), round(102 * q))), 0, 0, 134, 102, at)
put(camo, name='New camo · City'); put(kid(camo, 'FLECK'), characters='CITY')
shown['J10w'] = f
note(f, 'J10w · Then the promotion screen of today (J10c), with the new figure in look 1 and the old one stepping back in the last look it reached. The Sergeant starts over: 0 destroyed. (#484)')

# ---- narrow screens (under 740 px wide, landscape): the centred panel would cover the face, so the change plays first and the panel comes after
def narrow(code, n, flame, portrait=3):
    """The hangar at 667 x 375, dimmed, with the figure lit on top of it."""
    f = hangar5(code, 'corporal', n, 667, 375)
    plate5(f, 'corporal', portrait, rp=317); put(kid(kid(f, 'Plate/Parts'), 'Money'), characters='451')
    drop(*[k['id'] for k in kids(f) if k['name'].startswith(('Fire ·', 'Rank figure'))])
    place(f, 'Scrim · over the whole hangar', Image.new('RGBA', (667, 375), (13, 16, 19, 184)), 0, 0, 667, 375, len(kids(f)))
    k = scale5('corporal', n)
    fx = face_x('corporal', n, k, 132, 282, 96)
    fig = stand5(f, 'corporal', n, ANCHOR, fx, EYES, k, len(kids(f)), flame, floor=330)
    return f, fig, fx, k

f, fig, fx, k = narrow('J10aa', 3, None, portrait=2)
c = Image.open(os.path.join(ROOT, 'art', 'living-items-484', 'img', 'web', 'boom.webp')).convert('RGBA')
q = c.width // 6
place(f, 'Blast · behind her', c.crop((q * 2, 0, q * 3, q)).resize((q * 8, q * 8), Image.BICUBIC), fx - 190, 215 - 225, 380, 380, position(f, fig))
dark, c3, w3, h3 = dressed5('corporal', 3, ANCHOR, k)
shade = Image.new('RGBA', dark.size, '#0A0806'); shade.putalpha(dark.getchannel('A').point(lambda v: round(v * .86)))
place(f, 'Blast · she is a shadow in it for a moment', shade, fx - c3, EYES - FIVE['corporal']['look3']['eyes'] * k, w3, h3, position(f, fig) + 1)
sparks(f, fx, 190, 60, 165, position(f, fig))
note(f, 'J10aa · A narrow screen (under 740 px wide), Hardened to Ruthless, 0.6 s: no panel yet. The hangar is dimmed, the figure is lit at her own place and the blast goes off behind her. A tap skips to the panel. (#484)')
f, fig, fx, k = narrow('J10ab', 3, THIN)
sparks(f, fx, 200, 18, 130, position(f, fig))
note(f, 'J10ab · 1.2 s: she stands there as Ruthless, still without the panel. With two or three looks in one battle they follow each other like this, 1.2 s each. (#484)')
f, fig, fx, k = narrow('J10ac', 3, THIN)
panel = one('edit.duplicate', ids=[kid(shown['J10q'], 'Rewards')], dx=0, dy=0, map=True)['map'][str(kid(shown['J10q'], 'Rewards'))]
one('node.reparent', ids=[panel], parent=f)
put(panel, x=(667 - get(panel)['width']) / 2, y=48)
note(f, 'J10ac · 1.6 s (0.4 s after the last look stands): the panel comes in with everything filled in, centred as on J10. Without a new look the panel is there at once, as now. A promotion with a new look shows this panel too, so the points are seen; the promotion screen follows it as on a wide screen. (#484)')
shown['J10aa'], shown['J10ab'], shown['J10ac'] = [next(k_['id'] for k_ in kids(page) if k_['name'].startswith(c_ + ' ')) for c_ in ('J10aa', 'J10ab', 'J10ac')]

# ---- the profile of a Corporal of 205 RP
def profile_figure(f, at):
    k = scale5('corporal', 2, 342)
    stand5(f, 'corporal', 2, ANCHOR, 100, 92, k, at)
f = profile('J05ao', 844, 390, 0, 2, '12', ('5', '2', '400'), draw=profile_figure, heads=[head5('corporal', j, 46, bare=True) for j in (1, 2, 3, 4)],
            steps=RSTEPS['corporal'], who='Corporal', total='43')
put(kid(f, 'COMMANDER'), characters='CORPORAL'); put(kid(f, 'Rank 7 of 15'), characters='Rank 3 of 15')
put(kid(f, '2 215 rank points (RP)'), characters='205 rank points (RP)')
t = kid(f, '1 285 RP to Lieutenant'); put(t, characters='145 RP to Sergeant'); put(t, x=808 - get(t)['width'])
put(kid(kid(f, 'Bar · rank points'), 'Rank points'), width=594 * 105 / 250)
ladder = kid(f, 'Ladder · fifteen ranks')
of = {c['name'].split('· ')[1]: c['id'] for c in kids(ladder) if c['name'].startswith('Rank ·')}
def parts5(i):
    a = {c['name'].split(' · ')[0] if c['name'].startswith('Avatar') else c['name']: c['id'] for c in kids(i)}
    words_ = [c['id'] for c in kids(i) if c['type'] == 'TEXT']
    return a['Avatar'], words_, a.get('Lock')
def style(i):
    n = get(i)
    return {'fills': n.get('fills'), 'opacity': n.get('opacity', 1), 'strokes': n.get('strokes', []), 'strokeWeight': n.get('strokeWeight', 0)}
current = style(parts5(of['Commander'])[0]); here = [get(t)['fills'][0]['color'] for t in parts5(of['Commander'])[1]]
open_ = style(parts5(of['Marine'])[0]); plain = [get(t)['fills'][0]['color'] for t in parts5(of['Marine'])[1]]
shut = style(parts5(of['Lieutenant'])[0]); far = [get(t)['fills'][0]['color'] for t in parts5(of['Lieutenant'])[1]]
lock = parts5(of['Lieutenant'])[2]
order = ['Rookie', 'Gunner', 'Corporal', 'Sergeant', 'Demolisher', 'Marine', 'Commander', 'Lieutenant', 'Ace', 'Captain', 'Spy', 'Major', 'Colonel', 'Brigadier', 'General']
for j, who in enumerate(order):
    avatar_, words_, has = parts5(of[who])
    look, colours = (current, here) if who == 'Corporal' else (open_, plain) if j < 2 else (shut, far)
    put(avatar_, opacity=look['opacity'], strokeWeight=look['strokeWeight'])
    if look['strokes']: put(avatar_, stroke=look['strokes'][0]['color'])
    else: put(avatar_, stroke='none')
    for t, col in zip(words_, colours): put(t, fill=col)
    if j > 2 and not has:
        d = one('edit.duplicate', ids=[lock], dx=0, dy=0, map=True)['map'][str(lock)]
        one('node.reparent', ids=[d], parent=of[who]); put(d, x=44, y=28)
    if j <= 2 and has: drop(has)
note(f, f'J05ao · The profile of a Corporal of 205 RP: 12 units destroyed as Corporal, look 2 reached, {RSTEPS["corporal"][1] - 12} to the next; 43 destroyed in all. The four portraits are her own. (#484)')

# ---- the Tour of Duty of that Corporal: the road as tour_of_duty_487.py draws it, with her own figure on it
src = open(os.path.join(HERE, 'tour_of_duty_487.py'), encoding='utf-8').read()
src = src[src.index('BONE, GREY, YELLOW'):src.index('MADE = ')]
src = src.replace("drop(*[k['id'] for k in kids(page) if k['name'].startswith(GONE)])\n", '')
import rank_road_data, rank_pictures
ns = {k_: v for k_, v in vars(rank_road_data).items() if not k_.startswith('__')}
ns.update({k_: v for k_, v in globals().items() if k_ in ('io', 'os', 'base64', 'json', 'Image', 'one', 'get', 'kids', 'put', 'drop', 'new', 'note', 'copy', 'find', 'page', 'IMG', 'HERE', 'ROOT')})
ns.update(figure=rank_pictures.figure, portrait=rank_pictures.portrait, ASSETS=GAME, OWN={'J05ap': OWN['J05ap']}, RENAMED={}, GONE=())
exec(src, ns)
f = ns['screen']('J05ap', STATE['corporal'][1], int(STATE['corporal'][5]))
me = ns['plan'](205, 3)[1]
off = max(0, me - 844 * .3)
g = ns['road'](f, 205, off, 844, 3)
ns['goals'](f, 205, 844, 390)
old = kid(g, 'You · Corporal'); at = position(g, old); drop(old)
k = scale5('corporal', 2, 185)
top = 84 - FIVE['corporal']['look2']['eyes'] * k
stand5(g, 'corporal', 2, ANCHOR, me - off, 84, k, at, cut=266 - top)
one('image.replace', ids=[kid(kid(f, 'Button · PROFILE → J05d'), 'portrait · corporal')], data=b64(head5('corporal', 2, 32), quality=90))
note(f, 'J05ap · The Tour of Duty of the same Corporal: the figure on her place in the line wears her look, and so does the portrait on PROFILE. No fire here. (#484)')
shown['J05ap'] = f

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
