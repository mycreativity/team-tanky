#!/usr/bin/env python3
# The lead line in the family's dark glass, and the app update text on more screens (#498): J08x, J08y, the boards J08aq, J12a and J12b, and new J01c and J02e.
#
#   python3 art/brand-v2/lead_line_498.py
#
# The journey screens live in the binary .figcraft, so this change is kept as a script. After a merge, take main's .figcraft and run this again.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures and prototype.html there instead
#   --no-prototype      pictures only (faster, for a try)
#
# Copied from .claude/skills/figcraft-design/template.py. Runs after messages_492.py and last_minutes_356.py, whose boards and lines it changes.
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
OWN = {'J01c': 'J01c · Start · update the app', 'J02e': 'J02e · First run · your name, update the app'}
for name in OWN.values():                      # what an earlier run made goes first, so a second run makes no doubles
    drop(*[k['id'] for k in kids(page) if k['name'] == name])

BONE, DIM, YELLOW = '#F1ECE2', '#A8A296', '#F5C400'
YOU, ENEMY = '#38A6EE', '#EEF0F3'              # the two sides, as in last_minutes_356.py
def like(i, start):
    """The one layer directly in `i` whose name begins with `start`."""
    ids = [k['id'] for k in kids(i) if k['name'].startswith(start)]
    assert len(ids) == 1, (start, ids)
    return ids[0]
def clear(i, *starts): drop(*[k['id'] for k in kids(i) if k['name'].startswith(starts)])
def para(parent, name, s, x, y, w, size=14, color=BONE, weight=400):
    return new('text', parent, name, x, y, w, text=s, fontFamily='Chivo', fontWeight=weight, fontSize=size, fill=color, textAutoResize='height')
def head(parent, name, s, x, y, size=22, color=BONE):
    return new('text', parent, name, x, y, text=s, fontFamily='Big Shoulders Display', fontWeight=900, fontSize=size, fill=color)
def picture(i, path):
    one('image.place', path=path, target=i, mode='fill')
    while len(get(i)['fills']) > 1: one('fill.remove', ids=[i], index=0)

comps = next(p['id'] for p in one('page.list') if p['name'].endswith('· Components'))
one('page.select', id=comps)
root = kids(comps)[0]['id']
MASTER = {n: like(root, n) for n in ('Toast/Word', 'Toast/Notice')}
one('page.select', id=page)
def lay(parent, kind, s, name, y, cx=None, x=None, right=None, dot=None):
    """An instance of the family's message, with its own words on one line."""
    i = one('instance.create', component=MASTER[kind], x=0, y=0, parent=parent)
    i = i.get('id') or i['ids'][0]
    part = {k['name']: k['id'] for k in kids(i)}
    put(i, name=name)
    put(part['Dot'], visible=True); put(kids(part['Dot'])[0]['id'], fill=dot or YELLOW)
    if 'Horn' in part: put(part['Horn'], visible=False); put(part['Close (tap 44 x 44)'], visible=False)
    put(part['Text'], characters=s)
    w = get(i)['width']
    put(i, x=round(x if x is not None else right - w if right is not None else cx - w / 2), y=y)
    return i

# ---- the lead line: a line of the family, with a dot in the colour of whoever takes the lead
x8 = find('J08x ')
clear(x8, 'Lead ground', 'Line')
lay(x8, 'Toast/Word', 'You take the lead', 'Line · lead', 50, cx=422, dot=YOU)
note(x8, 'J08x · The lead changes in the last three minutes (#356): one line, 2.5 seconds, on both phones, with a sound and a short vibration. Since #498 a line like the others under the clock (J08an): the same dark glass, letters and height; its dot has the colour of whoever takes the lead, blue for you, white for the enemy. Never more than one line at a time, and at most one change of lead every 5 seconds; then the newest counts. Nothing to tap. Before the last three minutes only the plate moves to the other number.')
y8 = find('J08y ')
top = [get(k['id'])['y'] for k in kids(y8) if k['name'].startswith('When the lead changes')][0]
clear(y8, 'Lead ground', 'Line')
g = lay(y8, 'Toast/Word', 'You take the lead', 'Line · lead, you', round(top - 7), x=300, dot=YOU)
lay(y8, 'Toast/Word', 'Kestrel_77 takes the lead', 'Line · lead, enemy', round(top - 7), x=300 + get(g)['width'] + 12, dot=ENEMY)

def shoot(i): return Image.open(io.BytesIO(base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data']))).convert('RGB')
def paste(r, img, w, h):
    path = os.path.join(SHOTS, '.board-498.jpg'); img.resize((round(w * 2), round(h * 2)), Image.LANCZOS).save(path, quality=88)
    picture(r, path); os.remove(path)
def say(board, start, s):
    """New words in a layer that is there; its name stays, so the next run finds it."""
    put(like(board, start), characters=s)
def swap(board, start, *pairs):
    i = like(board, start); s = get(i)['characters']
    for old, now in pairs:
        assert old in s or now in s, (start, old)
        s = s if now in s else s.replace(old, now)
    put(i, characters=s)

aq = find('J08aq ')
paste(like(aq, 'Picture · You take the lead'), shoot(x8).crop((404, 0, 404 + 880, round(440 * 132 / 286) * 2)), 286, 132)
say(aq, 'Text · You take the lead', 'J08x. The dot has the colour of whoever takes it. 2.5 seconds, in the last three minutes.')
say(aq, 'THE LINES: IN GLASS', 'THE LINES: IN GLASS')
swap(aq, 'Goes', (' The capitals under the clock, but for a lead.', ' The capitals under the clock.'))

# ---- the app update text outside the hangar: in the place of "No connection", with a yellow dot
WHOLE, SHORT = 'Update the app in the Play Store', 'Update the app'
s1 = copy('J01 · Start', OWN['J01c'])
lay(s1, 'Toast/Notice', WHOLE, 'Notice · update', 8, cx=422)
note(s1, 'J01c · The app is too old for the files of the server (#498): the notice of the hangar, at the top in the middle, with its whole line. Nothing to tap, and it stays. On an iPhone: Install a new build of the app. The other lines of the app stand here too: Update ready: close and reopen the app, The server has a broken update; try again later, and Updating… (only when the server speaks another protocol, never at a normal start). No connection goes first.')
s2 = copy('J02a ', OWN['J02e'])
lay(s2, 'Toast/Notice', SHORT, 'Notice · update', 15, right=830)
note(s2, 'J02e · The same while the name is chosen (#498), in the place of No connection (J02d). On 667 x 375 there is room for a few words only, so every screen but the hangar and the start has the short words: Update the app, Reopen the app, Update failed, Updating…')

a = find('J12a ')
swap(a, 'Text · NOTICE · NO CONNECTION', ('On the other screens only “No connection” (J12b).', 'On the other screens only “No connection”; the app update stands there too, in short words (J12b).'))

b = find('J12b ')
clear(b, '#498')
put(b, height=1880)
n8 = lambda s: '#498 · ' + s
head(b, n8('Title'), 'THE APP IS TOO OLD, OUTSIDE THE HANGAR', 24, 716, 26)
para(b, n8('Lead'), 'The app update text (#498) stands in the place of “No connection”, with a yellow dot; “No connection” goes first. The start has the whole line, as the hangar has. The other screens have room for a few words only. Tried on the screens of the running game: 844 x 390, and under it 667 x 375.', 24, 750, 1192, 14, DIM)
SCREENS = (('START', 'start', 'The whole line, in the middle (J01c).'), ('NAME', 'name', 'Over Next (J02e).'), ('FIRST LOOK', 'first-look', 'Under both lines of the title.'), ('LOOK', 'look', 'Against the panel.'),
           ('UNIT PAGE', 'unit', 'Against the panel.'), ('PROFILE', 'profile', 'At the foot of the figure.'), ('FRIENDS', 'friends', 'Beside the title.'), ('TOUR OF DUTY', 'tour', 'Beside the title.'), ('SETTINGS', 'settings', 'Over the dark part.'))
for n, (title, file, where) in enumerate(SCREENS):
    x, y = 24 + n % 4 * 302, 804 + n // 4 * 358
    head(b, n8('Name ' + title), title, x, y, 18); para(b, n8('Where ' + title), where, x, y + 24, 286, 13, '#C9C3B6')
    for size, dy in (('844', 44), ('667', 184)):
        path = os.path.join(IMG, f'update-{file}-{size}.jpg'); im = Image.open(path)
        r = new('rectangle', b, n8(f'Picture {title} {size}'), x, y + dy, 286, round(286 * im.height / im.width)); picture(r, path)
x, y = 326, 804 + 2 * 358
head(b, n8('Words head'), 'THE WORDS', x, y, 18)
para(b, n8('Words'), 'Update the app in the Play Store  /  Install a new build of the app (iPhone)  →  Update the app\nUpdate ready: close and reopen the app  →  Reopen the app\nThe server has a broken update; try again later  →  Update failed\nUpdating…  →  Updating…', x, y + 26, 890, 14)
head(b, n8('Not head'), 'WHERE IT DOES NOT STAND', x, y + 124, 18)
para(b, n8('Not'), 'The loadout: it would cover the two lines about the extensions and the first unit, and there is no other free place in the head on 667 x 375. The result: a window over the battlefield. A battle and the screen before it: never. Behind every other window it waits in the dark.', x, y + 150, 890, 14)
note(b, 'J12b · Not a screen: where “No connection” (#492) and the app update text (#498) stand on every screen but the hangar.')

shown = {'J08x': x8, 'J08y': y8, 'J08aq': aq, 'J01c': s1, 'J02e': s2, 'J12a': a, 'J12b': b}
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
