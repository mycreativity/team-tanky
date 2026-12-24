#!/usr/bin/env python3
# More looks, and buying one for parts (#472): J05r to J05w, and the lists of J05a, J05b, J05c, J05e and J05f with 70 camos and 116 insignia.
#
#   python3 art/brand-v2/rank_road_453.py && python3 art/brand-v2/more_rewards_472.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# Always after rank_road_453.py, whose look screens this one fills further. The buying is that of a unit (J04e, J04i, J04k, J04l): the same plates
# and the same question, taken from those screens. Pictures: img/hall/look-<camo>-<insignia>.jpg is the live stage without its screens
# (?journey=1&screen=J05a-stage, 844 x 390 at 2x), img/units/<unit>-<camo>-<insignia>.webp the game's own cards (src/journey/stage/cards.js).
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
from rank_road_data import STOPS, RANKS, looks, deed_battles
OWN = {'J05r': 'J05r · Look · a camo for sale', 'J05s': 'J05s · Look · buy a camo, are you sure', 'J05t': 'J05t · Look · a camo for sale, not enough parts',
       'J05u': 'J05u · Look · a camo for sale from a later rank', 'J05v': 'J05v · Look · the camo just bought', 'J05w': 'J05w · Look · an insignia for winning with a unit'}
spaced = lambda n: f'{n:,}'.replace(',', ' ')
LOCK = next(l for l in open(os.path.join(HERE, 'rank_road_453.py'), encoding='utf-8') if l.startswith('LOCK')).split("'")[1]
AT = {(g[0], g[1]): s[0] for s in STOPS for g in s[1:] if g[0] in ('camo', 'insignia')}
ALL = looks(); NAME = {(w, x['id']): x['name'] for w in ALL for x in ALL[w]}
MARINE, COMMANDER = (950, {'battles': 64, 'won': 34, 'destroyed': 980}), (2215, {'battles': 64, 'won': 34, 'destroyed': 980})  # the players of J05a to J05f, and of J05h
rank_no = lambda rp: sum(p <= rp for _, p in RANKS)

for name in OWN.values(): drop(*[k['id'] for k in kids(page) if k['name'] == name])
frames = lambda f: [k for k in kids(f) if k['type'] == 'FRAME']
# the tab's name is the game's: Insignia
def texts(i):
    for k in kids(i):
        if k['type'] == 'TEXT': yield k['id']
        elif k['type'] in ('FRAME', 'GROUP', 'INSTANCE', 'COMPONENT'): yield from texts(k['id'])
TABS = [k for k in kids(page) if re.match(r'J02b |J05[a-g] |J05[r-w] ', k['name'])]
for k in TABS:
    for i in texts(k['id']):
        if get(i)['characters'] in ('STICKER', 'STICKERS'): put(i, name='INSIGNIA', characters='INSIGNIA')
like = lambda f, start: next(k['id'] for k in kids(f) if k['name'].startswith(start))
def webp(path): return base64.b64encode(open(path, 'rb').read()).decode()
def swatch(w, x):
    im = Image.open(os.path.join(HERE, '..', '..', 'assets', 'ui', 'journey', x['file'])); out = io.BytesIO(); im.save(out, 'WEBP', quality=84); return base64.b64encode(out.getvalue()).decode()

def grid(f, w, chosen, worn, line, who, bought=(), scroll=None):
    """The five wide list: yours first, then what you can buy now (its price on the tile), then the locked ones in the order in which they come."""
    rp, deeds = who
    def owned(x):
        g = x['get']
        return 'start' in g or x['id'] in bought or (AT[w, x['id']] <= rp if (w, x['id']) in AT else deeds.get(next(iter(g)), 0) >= next(iter(g.values())))
    sale = lambda x: 'price' in x['get'] and x['get']['from'] <= rank_no(rp) and not owned(x)
    points = lambda x: AT[w, x['id']] if (w, x['id']) in AT else RANKS[x['get']['from'] - 1][1] if 'price' in x['get'] else deed_battles(x['get']) * 55 if 'start' not in x['get'] else 0
    every = sorted(ALL[w], key=lambda x: (0 if owned(x) else 1 if sale(x) else 2, x['get'].get('price', 0) if sale(x) else points(x)))
    ids = [x['id'] for x in every]; pan = like(f, 'Panel (glass)'); l = kid(pan, 'List (scrolls)')
    tiles = sorted((k['id'] for k in kids(l) if k['name'].startswith('Tile ·')), key=lambda i: (get(i)['y'], get(i)['x']))
    if scroll is None: scroll = max(0, ids.index(chosen) // 5 - 3)
    part = every[scroll * 5:scroll * 5 + 25]; spot = {x['id']: n for n, x in enumerate(part)}
    marked = next(i for i in tiles if get(i)['strokeWeight'] > 1)
    drop(*tiles[len(part):] if marked not in tiles[len(part):] else []); tiles = tiles if marked in tiles[len(part):] else tiles[:len(part)]
    while len(tiles) < len(part):
        src = next(i for i in tiles if i != marked); n = one('edit.duplicate', ids=[src], map=True)['map'][str(src)]; one('node.reparent', ids=[n], parent=l); tiles.append(n)
    rest = iter([i for i in tiles if i != marked])
    for n, x in enumerate(part):
        i = marked if x['id'] == chosen else next(rest); word = 'Sticker' if w == 'insignia' else 'Camo'
        put(i, name=f"Tile · {x['name']}", x=12 + n % 5 * 54, y=n // 5 * 54)
        for k in kids(i):
            if k['name'].startswith(word + ' ·'):
                one('image.replace', ids=[k['id']], data=swatch(w, x)); f0 = get(k['id'])['fills'][0]
                put(k['id'], name=f"{word} · {x['name']}", fills=[{**f0, 'opacity': 1 if owned(x) or sale(x) else .8}])  # as the game dims a locked one here
        drop(*[k['id'] for k in kids(i) if k['name'] in ('Lock', 'Price', 'On your tanks', 'Icon')])
        if sale(x):
            tag = new('frame', i, 'Price', 3, 29, 42, 16, cornerRadius=4, cornerStyle='chamfer', fills=[{'type': 'solid', 'color': '#14181B', 'opacity': 0.92}])
            new('text', tag, spaced(x['get']['price']), 0, 1, 42, text=spaced(x['get']['price']), fontFamily='Chivo', fontWeight=700, fontSize=12, fill='#F1ECE2', textAlign='center', textAutoResize='height')
        elif not owned(x): new('vector', i, 'Lock', 35, 32, path=LOCK, fill='#F1ECE2')
        if x['id'] == worn != chosen: new('rectangle', i, 'On your tanks', 30, 0, 18, 18, fill='#7BD88F'); new('vector', i, 'Icon', 34.5, 6, path='M0 3.5L3.2 7L9 0', strokes=['#101112'], fills=[], strokeWeight=2.2)
    for k in kids(pan):
        if k['type'] == 'TEXT':
            t = get(k['id'])
            if k['name'] == 'Count': put(k['id'], characters=f'{sum(map(owned, every))} of {len(every)}')
            elif t['y'] > 80: put(k['id'], characters=line, name=line)
            else: put(k['id'], characters=NAME[w, chosen].upper(), name=NAME[w, chosen].upper())

def goto(i, dest): put(i, interactions=[{'trigger': {'type': 'onClick'}, 'actions': [{'type': 'navigate', 'dest': dest}], 'transition': {'type': 'dissolve'}, 'duration_ms': 150, 'easing': 'easeOut'}])
def deep(i):
    for k in kids(i): yield k; yield from deep(k['id'])
def dress(f, camo, insignia):
    """The hall and the unit cards in another look; the Bison stands on the lift."""
    h = like(f, 'Hangar (the live hall)'); one('image.replace', ids=[h], data=webp(f'{IMG}/hall/look-{camo}-{insignia}.jpg')); put(h, name=f'Hangar (the live hall) · look-{camo}-{insignia}')
    for k in list(deep(like(f, 'Units of your loadout'))):
        if k['name'].startswith('Picture · '):
            w = get(k['id']); one('image.replace', ids=[k['id']], data=webp(f"{IMG}/units/{k['name'][10:].lower()}-{camo}-{insignia}.webp")); put(k['id'], x=2, y=2, width=82, height=57)
def standing(f, unit):
    cards = [k['id'] for k in kids(like(f, 'Units of your loadout'))]; on = next(i for i in cards if get(i)['strokeWeight'] > 1); want = next(i for i in cards if get(i)['name'] == f'Card · {unit}')
    if on == want: return
    a, b = get(on), get(want)
    for i, s, o in ((on, b, a), (want, a, b)): put(i, strokes=s['strokes'], strokeWeight=s['strokeWeight'])
    wa, wb = [next(k['id'] for k in kids(i) if k['name'] == 'Window') for i in (on, want)]; fa, fb = get(wa)['fills'], get(wb)['fills']; put(wa, fills=fb); put(wb, fills=fa)
    ta, tb = [next(k['id'] for k in kids(i) if k['type'] == 'TEXT') for i in (on, want)]; ca, cb = get(ta)['fills'], get(tb)['fills']; put(ta, fills=cb); put(tb, fills=ca)
def bring(src, parent, x, y, name=None):
    i = one('edit.duplicate', ids=[src], map=True)['map'][str(src)]; one('node.reparent', ids=[i], parent=parent); put(i, x=x, y=y, interactions=[], **({'name': name} if name else {})); return i
def say(i, old, new_words):
    k = next(k['id'] for k in deep(i) if k['type'] == 'TEXT' and old in get(k['id'])['characters']); put(k, characters=new_words, name=new_words)
PLATE = {'buy': ('J04e ', 'Button · BUY'), 'short': ('J04l ', 'Button · BUY'), 'locked': ('J04i ', 'Button · OPENS')}
def plate(f, mode, label):
    """The unit page's own plate, over the cards at the right: 208 x 56."""
    src = like(find(PLATE[mode][0]), PLATE[mode][1]); i = bring(src, f, 332, 238, 'Button · ' + label)
    t = next(k['id'] for k in kids(i) if k['type'] == 'TEXT'); put(t, characters=label, name=label); return i
def another(start, code, label=None):
    f = copy(start, OWN[code]); return f

# ---- the look screens of now, with the new looks in their lists
R = {}
WOLF, DESERT, EAGLE = 'Earned on the rank road, 820 RP', 'Earned on the rank road, 40 RP', 'On the rank road at 7 600 RP'
for code, w, chosen, worn, line, scroll in (('J05a', 'insignia', 'wolf', 'wolf', WOLF, 0), ('J05b', 'camo', 'desert', 'desert', DESERT, 0), ('J05f', 'camo', 'desert', 'desert', DESERT, 0),
                                            ('J05c', 'insignia', 'eagle', 'wolf', EAGLE, None), ('J05e', 'camo', 'zebra', 'desert', 'Destroy 2 700 enemy units · 980 of 2 700', None)):
    R[code] = f = find(code + ' '); grid(f, w, chosen, worn, line, MARINE, scroll=scroll)
    old = get(f)['annotations'][0]['label'].split(' (#472)')[0]
    note(f, old + ' (#472) 70 camos and 116 insignia. After your own come the camos you can buy now, the cheapest first, with their price in parts on the tile (J05r); a lock means that a rank, a stop of the road or a deed is still to come.')

# ---- buying a look: as buying a unit (J04e to J04l)
def shop(code, start, chosen, line, bought=()):
    R[code] = f = another(start, code); grid(f, 'camo', chosen, chosen if bought else 'desert', line, COMMANDER, bought); dress(f, chosen, 'wolf'); standing(f, 'Bison'); return f
f = shop('J05r', 'J05e ', 'patchwork', 'For sale for 600 parts'); buy = plate(f, 'buy', 'BUY · 600')
note(f, "J05r · A camo that is for sale (#472): the tile shows the price instead of a lock. A tap shows it on the unit, the flag and the cards, as every look you do not have (J05e), and brings the Buy plate of the unit page (J04e), over the cards at the right; the panel takes the plate along when it slides out. Buy asks first (J05s). Only camos are for sale, for parts, never for money; a camo never makes an army stronger.")
f = shop('J05s', 'J05e ', 'patchwork', 'For sale for 600 parts'); plate(f, 'buy', 'BUY · 600')
ask = find('J04k '); d0 = like(ask, 'Dimmed'); bring(d0, f, 0, 0); d = bring(like(ask, 'Dialog'), f, 202, 86, 'Dialog · BUY PATCHWORK?')
say(d, 'BUY THE', 'BUY PATCHWORK?'); say(d, 'You keep', '600 parts. You keep 640. The Patchwork camo is yours for good, and your whole army wears it at once.'); say(d, 'BUY ·', 'BUY · 600')
note(f, 'J05s · The question of the unit page (J04k), for a camo: the price, what is left, and that it is yours for good. Buy: the plate waits for the server, a second tap sends nothing. Cancel: back to J05r, still looking at it.')
f = shop('J05t', 'J05e ', 'patchwork', '360 short: about 4 battles.'); plate(f, 'short', 'BUY · 600')
note(f, "J05t · Too few parts, as J04l: the price stays readable, the plate is grey and gives a dull click, and the line under the name says how far it still is, counted with the last five battles.")
f = shop('J05u', 'J05e ', 'galaxy', 'For sale for 2 000 parts, from Colonel'); plate(f, 'locked', 'OPENS AT COLONEL')
note(f, 'J05u · A camo that is for sale from a later rank: its tile has a lock, the line says the price and the rank, and the plate says when, as J04i. It is not a button. You can look at it as long as you like.')
f = shop('J05v', 'J05b ', 'patchwork', 'Bought for 600 parts', bought=('patchwork',))
note(f, 'J05v · Just bought: a short clang, the plate goes, the tile stands with your own ones and the whole army wears it. Another tile of yours takes it off again; it stays yours.')
f = R['J05w'] = another('J05c ', 'J05w'); grid(f, 'insignia', 'roadhare', 'wolf', 'Win 5 battles with the Hare · 2 of 5', COMMANDER); dress(f, 'woodland', 'roadhare')
note(f, "J05w · An insignia of the game's own (#472): one for each unit, for winning 5 battles in which you built that unit; HQ down for destroying 10 enemy HQs (\"Destroy 10 enemy HQs · 3 of 10\"); Dry River for playing 100 battles. They cannot be bought. When one is earned it comes on J10d, one screen for all looks of that battle.")
goto(buy, R['J05s'])
for k in list(deep(d)):
    if k['name'].startswith('Button · CANCEL'): goto(k['id'], R['J05r']); put(k['id'], name='Button · CANCEL → J05r')
    elif k['name'].startswith('Button · BUY'): goto(k['id'], R['J05v']); put(k['id'], name='Button · BUY · 600 → J05v')
shown = R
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
