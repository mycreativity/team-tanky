#!/usr/bin/env python3
# The Owl's small map, the enemy Owl's mark and a Viper's targets (#390): J08ab and J08s to J08u on the journey page.
#
#   python3 art/brand-v2/owl_390.py
#
# As condor_375.py: the journey screens live in figcraft/team-tanky-brand-v2.figcraft, which is binary, so this change is
# kept as a script. After a merge, take the other branch's .figcraft and run it again. It finds layers by frame and layer
# name, removes its own four frames first (a second run makes no doubles), touches no other frame, and writes
# screens/J08ab.jpg, J08s..u.jpg and figcraft/prototype.html.
#   --file F.figcraft   edit another copy      --out DIR   write the pictures there instead, and no prototype
#   --pictures          first make img/owl-*.jpg and owl-map-ground.png again: the battle from the game's sandbox on valley_03
#                       (needs Chrome and Node), the map's ground from the level's ground weights (read only)
# img/owl-host.png is the icon of the game's hint line, cut from a screenshot.
import argparse, base64, functools, http.server, io, json, math, os, re, subprocess, sys, threading

from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
C = os.environ.get('FIGCRAFT_CLI', '/Applications/FigCraft.app/Contents/MacOS/figcraft-cli')
IMG = os.path.join(HERE, 'img')
ap = argparse.ArgumentParser()
ap.add_argument('--file', default=os.path.join(HERE, 'figcraft', 'team-tanky-brand-v2.figcraft'))
ap.add_argument('--out')
ap.add_argument('--pictures', action='store_true')
args = ap.parse_args()
FILE = os.path.abspath(args.file)
SHOTS = os.path.abspath(args.out) if args.out else os.path.join(HERE, 'screens')
PROTO = os.path.join(HERE, 'figcraft', 'prototype.html')
os.makedirs(SHOTS, exist_ok=True)

# ---- the battle, in metres of valley_03 (210 x 252, x to the right, z down the screen, the own HQ at the bottom)
FIELD = (210, 252)
OWL, VIPER, MANTIS = (134, 163), (98, 160), (68, 152)
OWN = [(109, 146), (130, 143), (88, 146), (112, 163), VIPER, MANTIS, (150, 150)]   # as SCENE spawns them
EXTRA = [(122, 184), (40, 192)]            # J08u: a Kestrel, and a Condor out of view
SEEN = [(118, 118)]                        # an enemy the side sees
CONTACTS = [(62, 88), (84, 78), (122, 76), (152, 92), (150, 66), (200, 128), (196, 176)]
REACH = (15, 90)                           # metres a set-up Viper with an Owl fires at a contact
TAPPED = CONTACTS[2]
ENEMY_OWL = (46, 72)                       # 127 m from the Owl: outside its circle
HQ, ENEMY_HQ, BUILDINGS = (105, 201), (105, 51), [(78, 214)]   # the halls are one base with the HQ (#385)
TURN = 3                                   # seconds of one turn of the beam
CAMERA = {'battle': (108, 135.809, 232.850), 'far': (108, 135.809, 228.850), 'base': (105, 83.886, 252.436)}   # as the page gave them
TILT, FOV, GROUND_Y = math.radians(50), math.radians(30), 3

SCENE = r'''
async function scene({select, range, more = []}) {
  const t = window.tanky, s = t.sandbox, m = s.match;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const S = await import('/src/sim/structures.js'), { RULES } = await import('/src/sim/rules.js');
  if (range) RULES.atgm.range = range;
  m.time = 171; m.money[0] = 146000;
  const hq = m.structures.find((b) => b.side === 0 && b.kind === 'hq');
  const add = (kind, fp) => { const b = S.addStructure(m, 0, kind, fp, { cost: 0, buildTime: 1 }); const x = b?.id ? b : m.structures.at(-1); x.built = 1; x.hp = RULES.structure[kind].hp; return x; };
  const ext = S.extensionSpot(hq, 'extWheeled'); add('extWheeled', ext);
  add('plant', S.footprint(t.level, 'plant', 78, 214));
  const U = Math.PI / 2; // up the screen
  const own = [['heavy',109,146,U],['heavy',130,143,U+.2],['laser',88,146,U-.2],['mortar',112,163,U],['atgm',98,160,U-.3],['airdefence',68,152,U+.1],['mortar',150,150,U+.4]];
  own.push(...more);
  const ids = own.map(([k,x,z,h]) => s.spawn(0, k, x, z, h));
  const foe = s.spawn(1, 'light', 118, 118, -U);
  const held = m.tanks.map((u) => [u, { x: u.x, z: u.z, heading: u.heading, turret: u.heading, speed: 0, path: null, dest: null, target: null, chase: null, reload: 1e6, ...('unfold' in u ? { deploy: 2, unfold: 1 } : {}) }]);
  const hold = () => { held.forEach(([u, at]) => Object.assign(u, at)); m.time = Math.min(m.time, 172); };
  hold(); setInterval(hold, 10);
  if (select) s.select([ids[select]]);
  const css = document.createElement('style');
  css.textContent = 'body > *:not(#view):not(#health-bars) { display: none !important; }';
  document.head.append(css);
  await wait(4500);
  return { camera: t.camera.position.toArray() };
}
'''

class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 256   # the page asks for some hundred modules at once; the default of 5 drops them

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

def make_pictures():
    import numpy as np
    root = os.path.abspath(os.path.join(HERE, '..', '..'))
    web = Server(('127.0.0.1', 0), functools.partial(Quiet, directory=root))
    threading.Thread(target=web.serve_forever, daemon=True).start()
    for name, view, size, options in (('battle', '108,122,200', '844,390', '{}'), ('far', '108,118,200', '844,390', '{select: 4, range: 90}'),
                                      ('base', '105,185,100', '667,375', "{more: [['uav', 122, 184, 1.8]]}")):
        png = os.path.join(IMG, f'owl-{name}.png')
        run = subprocess.run(['node', os.path.join(root, 'tools', 'screenshot.mjs'), f'sandbox&debug&preset=high&level=valley_03&view={view}', png, size,
                              '--phone', '--scale', '2', '--eval', f'({SCENE})({options})'], env={**os.environ, 'PORT': str(web.server_port)}, capture_output=True, text=True)
        if '"camera"' not in run.stdout:
            sys.exit(f'{name}: {run.stdout}{run.stderr}')
        print(name, run.stdout.split('\n')[0])
        Image.open(png).convert('RGB').save(png[:-4] + '.jpg', quality=88)
        os.remove(png)
    web.shutdown()
    # five flat tones by the strongest ground: grass, desert, the dry river, the roads, the rock round the field (level.json `ground.channels`)
    level = os.path.join(root, 'levels', 'valley_03')
    a, b = (np.asarray(Image.open(os.path.join(level, f)).convert('RGBA')).astype(float) for f in ('ground_a.png', 'ground_b.png'))
    grass, desert, river, road, rock = a[..., 0] + a[..., 1], a[..., 2] + b[..., 1], b[..., 2] + 0.6 * b[..., 0], a[..., 3], b[..., 3]
    soft = lambda w, r: np.asarray(Image.fromarray(np.clip(w, 0, 255).astype('uint8')).filter(ImageFilter.GaussianBlur(r)).resize((420, 504), Image.BICUBIC)).astype(float)
    layers = [soft(grass, 3), soft(desert, 3), soft(river, 2.5) * 1.5, soft(road, 1.2) * 1.6, soft(rock, 4)]
    tones = np.array([(62, 70, 48), (92, 76, 54), (116, 101, 76), (128, 113, 90), (54, 52, 47)], 'uint8')
    Image.fromarray(tones[np.argmax(layers, 0)]).filter(ImageFilter.SMOOTH).quantize(16).save(os.path.join(IMG, 'owl-map-ground.png'), optimize=True)

if args.pictures:
    make_pictures()

def project(p, camera, w, h):
    """The place on a w x h screen of ground point p, as camera_rig.js looks at it."""
    dx, dy, dz = p[0] - camera[0], GROUND_Y - camera[1], p[1] - camera[2]
    ahead = -dy * math.sin(TILT) - dz * math.cos(TILT)
    up = dy * math.cos(TILT) - dz * math.sin(TILT)
    k = h / 2 / math.tan(FOV / 2) / ahead
    return w / 2 + dx * k, h / 2 - up * k

def view_on_ground(camera, w, h):
    """The four corners of the screen on the ground, in metres: top left, top right, bottom right, bottom left."""
    out, t = [], math.tan(FOV / 2)
    for sx, sy in ((-1, 1), (1, 1), (1, -1), (-1, -1)):
        x, y = sx * t * w / h, sy * t
        down, away = math.sin(TILT) - y * math.cos(TILT), math.cos(TILT) + y * math.sin(TILT)
        k = (camera[1] - GROUND_Y) / down
        out.append((camera[0] + x * k, camera[2] - away * k))
    return out

# One FigCraft session without a window (never the open app), spoken to over MCP on stdio.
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

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'owl_390', 'version': '1'}})
tool('open_file', path=FILE)
screens_page = next(p['id'] for p in one('page.list') if p['name'].endswith('· Screens'))
one('page.select', id=screens_page)

def get(i):
    return one('node.get', id=i)

def find(name):
    """A top-level frame by its name (ids differ between branches)."""
    ids = one('node.find', name=name, type='frame', limit=10)['ids']
    assert len(ids) == 1, (name, ids)
    return ids[0]

NAMES = ['J08ab · Battle · Owl: contacts on the small map', 'J08s · Battle · Owl: the mast is down',
         'J08t · Battle · Owl: the targets of a Viper', 'J08u · Battle · Owl: the small map on 667 x 375, a build bar open']
OLD = ['J08r · Battle · Owl: contacts on the small map', 'J08r · Battle · Owl: the small map and the contacts', 'J08t · Battle · Owl: a contact too far for the Viper']   # their earlier names; J08r is a screen of #396
for own in NAMES + OLD:   # what an earlier run made goes first
    for i in one('node.find', name=own, type='frame', limit=100)['ids']:
        one('edit.delete', ids=[i])

def kids(i):
    return get(i).get('children', [])

def kid(i, name):
    return next(k['id'] for k in kids(i) if k['name'] == name)

def new(type, parent, name, x, y, w=None, h=None, index=None, text=None, **props):
    p = {'type': type, 'parent': parent, 'name': name, 'x': x, 'y': y, 'props': props, 'select': False}
    if w is not None: p['width'] = w
    if h is not None: p['height'] = h
    if index is not None: p['index'] = index
    if text is not None: p['text'] = text
    return one('node.create', **p)['id']

def put(i, **props):
    one('node.set', ids=[i], props=props)

def vector(parent, name, path, index=None, **props):
    p = {'path': path, 'parent': parent, 'name': name, 'x': 0, 'y': 0, 'props': {'fill': 'none', **props}, 'select': False}
    i = one('vector.create', **p)['id']
    if index is not None: one('node.reorder', id=i, index=index)
    return i

def picture(parent, name, path, x, y, w, h, index=None, mode='fit'):
    i = one('image.place', path=path, parent=parent, x=x, y=y, width=w, height=h, mode=mode)['id']
    put(i, name=name, x=x, y=y, width=w, height=h)
    if index is not None: one('node.reorder', id=i, index=index)
    return i

def glow(i):
    """The soft dark edge that keeps a thin line or a word readable on any ground."""
    one('effect.add', ids=[i], effect={'type': 'dropShadow', 'color': '#000000d9', 'offset': [0, 0], 'radius': 3, 'spread': 0, 'visible': True, 'blend': 'normal', 'showBehind': False})

def note(frame, label):
    if get(frame).get('annotations'): one('annotation.remove', id=frame)
    one('annotation.add', id=frame, label=label, category='custom-1')

def goto(i, dest):
    put(i, interactions=[{'trigger': {'type': 'onClick'}, 'actions': [{'type': 'navigate', 'dest': dest}], 'transition': {'type': 'dissolve'}, 'duration_ms': 150, 'easing': 'easeOut'}])

def text(parent, name, s, x, y, w=None, size=13, color='#F1ECE2', align='left', font='Chivo', weight=700, index=None):
    props = dict(fontFamily=font, fontWeight=weight, fontSize=size, fill=color, textAlign=align)
    if w: props['textAutoResize'] = 'height'
    return new('text', parent, name, x, y, w, None, index, s, **props)

# ---- the colours of style.css: --you, --enemy, --on-glass, --glass, --panel-border, --accent; --target, the ring of an attack order
YOU, ENEMY, BONE, GLASS, LINE, YELLOW, TARGET, RIM = '#38A6EE', '#EEF0F3', '#F1ECE2', '#1C1F22', '#50575E', '#F5C400', '#FF7A2E', '#101112'
alpha = lambda colour, a: colour + f'{round(255 * a):02X}'

last = get(find('J08q · Battle · strike buttons on 667 x 375, a build bar open'))['absoluteBounds']
X, Y = last['x'], last['y'] + 6750   # the column of the battle screens, below J08aa: the frames of #396, #356 and #410 stand between

def dot(parent, name, x, y, r, colour, a=1.0, rim=1):
    i = new('ellipse', parent, name, x - r - rim, y - r - rim, 2 * (r + rim), 2 * (r + rim), fill=colour, stroke=RIM, strokeWeight=rim, strokeAlign='inside')
    if a < 1: put(i, opacity=round(a, 2))
    return i

def bearing(a, b):
    """Degrees clockwise from the top of the screen, as the beam turns."""
    return math.degrees(math.atan2(b[0] - a[0], a[1] - b[1])) % 360

def light(p, beam):
    """How bright a contact still is: 1 when the beam passes, 0 a whole turn later."""
    return 1 - ((beam - bearing(OWL, p)) % 360) / 360

# ---- the small map
def map_mast(m, p):
    """The enemy Owl's mast, 13 x 12 px, its foot on the place: white on a dark edge, one wave on each side."""
    g = new('frame', m, 'Enemy radar here', p[0] - 9, p[1] - 13, 18, 16, fill='#00000000')
    path = 'M6 13L9 6L12 13M4.4 2.6A5.6 5.6 0 0 0 4.4 9.4M13.6 2.6A5.6 5.6 0 0 1 13.6 9.4'
    for name, colour, weight in (('Edge', RIM, 3.75), ('Mast', ENEMY, 1.75)):
        vector(g, name, path, stroke=colour, strokeWeight=weight, strokeCap='round', strokeJoin='round')
        new('ellipse', g, 'Head', 9 - weight, 6 - weight, 2 * weight, 2 * weight, fill=colour)

def small_map(f, x, y, w, camera, screen, beam=None, extra=()):
    k = w / FIELD[0]
    h = round(FIELD[1] * k)
    m = new('frame', f, 'Small map', x, y, w, h, fill=GLASS, clip=True, cornerRadius=6, cornerStyle='chamfer', stroke=LINE, strokeWeight=1, strokeAlign='inside')
    at = lambda p: (p[0] * k, p[1] * k)
    picture(m, 'Ground', IMG + '/owl-map-ground.png', 0, 0, w, h, mode='fill')
    if beam is not None:
        def ring(name, p, metres, fill, line, weight):
            c, r = at(p), metres * k
            new('ellipse', m, name, c[0] - r, c[1] - r, 2 * r, 2 * r, fill=alpha(YOU, fill), stroke=alpha(YOU, line), strokeWeight=weight)
        ring('Radar · Owl 110 m', OWL, 110, 0.10, 1, 1.25)
        ring('Radar · Mantis 60 m', MANTIS, 60, 0, 0.4, 0.75)
        ring('Radar · Viper 70 m', VIPER, 70, 0, 0.4, 0.75)
        c, r = at(OWL), 110 * k
        tip = lambda deg: (c[0] + r * math.sin(math.radians(deg)), c[1] - r * math.cos(math.radians(deg)))
        for back, a in ((36, 0.16), (18, 0.22)):   # the light it leaves behind
            p, q = tip(beam - back), tip(beam)
            vector(m, 'Beam · trail', f'M{c[0]:.2f} {c[1]:.2f}L{p[0]:.2f} {p[1]:.2f}A{r:.2f} {r:.2f} 0 0 1 {q[0]:.2f} {q[1]:.2f}Z', fill=alpha(YOU, a))
        q = tip(beam)
        vector(m, 'Beam', f'M{c[0]:.2f} {c[1]:.2f}L{q[0]:.2f} {q[1]:.2f}', stroke='#A9DBFA', strokeWeight=1.5)
    corners = [at(p) for p in view_on_ground(camera, *screen)]
    vector(m, 'What the camera shows', 'M' + 'L'.join(f'{a:.2f} {b:.2f}' for a, b in corners) + 'Z', stroke=alpha(BONE, 0.75), strokeWeight=1)
    for name, p, colour, size in [('Building', b, YOU, 5) for b in BUILDINGS] + [('HQ · yours', HQ, YOU, 9), ('HQ · theirs', ENEMY_HQ, ENEMY, 9)]:
        c = at(p)
        new('rectangle', m, name, c[0] - size / 2 - 1, c[1] - size / 2 - 1, size + 2, size + 2, fill=colour, stroke=RIM, strokeWeight=1, strokeAlign='inside')
    for p in OWN + [OWL] + list(extra):
        dot(m, 'Own unit', *at(p), 2, YOU)
    for p in SEEN:
        dot(m, 'Enemy in sight', *at(p), 2.5, ENEMY)
    if beam is None:
        tag = new('frame', m, 'Setting up', (w - 70) / 2, 2, 70, 16, fill=alpha(GLASS, 0.9), cornerRadius=3)
        text(tag, 'Setting up', 'Setting up', 0, 0.5, 70, 12, BONE, 'center')
    else:
        for p in CONTACTS:
            dot(m, 'Contact', *at(p), 2.5, ENEMY, light(p, beam))
    map_mast(m, at(ENEMY_OWL))
    return m, h

# ---- on the ground
def contact(f, p, a=1.0):
    """A place, not a unit: a disc in a ring, flat on the ground, the same for every unit."""
    g = new('frame', f, 'Contact', p[0] - 16, p[1] - 13, 32, 26, fill='#00000000')
    glow(new('ellipse', g, 'Ring', 3, 3, 26, 20, fill=alpha(ENEMY, 0.16), stroke=ENEMY, strokeWeight=1.75))
    glow(new('ellipse', g, 'Disc', 11, 9, 10, 8, fill=ENEMY))
    if a < 1: put(g, opacity=round(a, 2))
    return g

def enemy_radar(f, p):
    """The enemy's Owl gives itself away: a mast that sends, upright, its foot on the place."""
    g = new('frame', f, 'Enemy radar here', p[0] - 18, p[1] - 28, 36, 32, fill='#00000000')
    line = dict(stroke=ENEMY, strokeWeight=2.5, strokeCap='round', strokeJoin='round')
    glow(vector(g, 'Mast', 'M12 28L18 11L24 28M14.5 21L21.5 21', **line))
    for side in (-1, 1):
        for r in (7, 12.5):
            dx, dy = r * math.cos(math.radians(42)), r * math.sin(math.radians(42))
            glow(vector(g, 'Wave', f'M{18 + side * dx:.2f} {11 - dy:.2f}A{r} {r} 0 0 {1 if side > 0 else 0} {18 + side * dx:.2f} {11 + dy:.2f}', **line))
    new('ellipse', g, 'Head', 15, 8, 6, 6, fill=ENEMY)
    return g

def owl(f, p):
    """No picture of the model yet: a plain grey block with its name."""
    new('ellipse', f, 'Owl (stand-in) · shadow', p[0] - 16, p[1] - 5, 30, 14, fill='#00000066')
    new('rectangle', f, 'Owl (stand-in)', p[0] - 8, p[1] - 11, 16, 20, fill='#8A8C86', stroke=RIM, strokeWeight=1, cornerRadius=2)
    tag = new('frame', f, 'Owl (stand-in) · name', p[0] - 18, p[1] - 30, 36, 16, fill=alpha(GLASS, 0.75), cornerRadius=3)
    text(tag, 'OWL', 'OWL', 0, 0.5, 36, 12, BONE, 'center')

# ---- the interface of today (style.css, battle_log.js), at the design's text size of 12 px and up
LOG = [('7:19', 'Your Plant', 'is built'), ('7:18', 'You', 'built a Viper'), ('7:16', 'Enemy Hare', 'was destroyed'), ('7:15', 'Your HQ', 'is under attack'),
       ('7:13', 'Your Beetle', 'was destroyed'), ('7:12', 'Enemy Badger', 'is built'), ('7:10', 'You', 'built a Bison'), ('7:09', 'You', 'built an Owl')]

def battle_log(f, height):
    g = new('frame', f, 'Battle log', 0, height - 162, 260, 162, fill='#00000000', clip=False)
    for n, (time, who, what) in enumerate(LOG):
        row = new('frame', g, f'Line {8 - n}', 8, 16 + 18 * n, 244, 14, fill='#00000000', clip=False)
        x = 0
        for name, s, weight, colour in (('Time', time, 400, alpha(BONE, 0.72)), ('Who', who, 700, BONE), ('What', what, 400, BONE)):
            glow(text(row, name, s, x, 0, size=12, color=colour, font='Chivo Mono', weight=weight))
            x += 7.26 * (len(s) + 1)
        if n < 7: put(row, opacity=round(0.3 + 0.1 * n, 1))
    return g

def set_text(i, old, s):
    """Every text under i that matches `old` becomes s."""
    n = get(i)
    if n['type'] == 'TEXT' and re.fullmatch(old, n.get('characters', '')): put(i, characters=s)
    for c in n.get('children', []): set_text(c['id'], old, s)

def base_screen(name, src, y, w, h, camera, units, keep=()):
    """The top bar and [Box] of an older battle screen, with the numbers, the places and the ground of the game today."""
    s = get(src)
    d = one('edit.duplicate', ids=[src], dx=X - s['absoluteBounds']['x'], dy=y - s['absoluteBounds']['y'], map=True)
    f = d['map'][str(src)]
    put(f, name=name, interactions=[], width=w, height=h)
    rest = [k['id'] for k in kids(f) if k['name'] not in {'Background', 'Top row', 'Control/Box', *keep}]
    if rest: one('edit.delete', ids=rest)
    one('image.replace', ids=[kid(f, 'Background')], path=f'{IMG}/owl-{camera}.jpg')
    put(kid(f, 'Background'), x=0, y=0, width=w, height=h)
    top = kid(f, 'Top row')
    put(top, width=w)
    set_text(top, r'\d+:\d\d', '7:08')
    set_text(top, r'\d+K', '167K')
    set_text(top, r'\+[\d.]+K/s', '+4.5K/s')
    set_text(top, r'\d+/\d+', f'{units}/15')
    put(kid(f, 'Control/Box'), y=40)
    pill = new('frame', f, 'Power', w - 88, 38, 76, 24, fill=alpha(GLASS, 0.75), cornerRadius=6, cornerStyle='chamfer')
    vector(pill, 'Bolt', 'M17 5L11.5 13L15 13L13.5 19L19.5 10.5L16 10.5Z', fill=YELLOW)
    text(pill, '1 / 6', '1 / 6', 26, 4, size=13.333, font='Chivo Mono', weight=600)
    battle_log(f, h)
    return f

fight = find('J08e · Battle · fighting')
BIG, SMALL = (844, 390), (667, 375)
MAP_X, MAP_Y = 12, 96   # [Box] ends at 88; the log begins at 228, on the small screen at 213

def in_reach(p):
    return REACH[0] <= math.dist(VIPER, p) <= REACH[1]

def targets(f, beam, dim=1.0, dx=0, dy=0):
    """The contacts the selected Viper can reach; the others stand on the small map only."""
    for p in filter(in_reach, CONTACTS):
        x, y = project(p, CAMERA['far'], *BIG)
        contact(f, (x + dx, y + dy), dim * light(p, beam))

# ---- J08ab: a working Owl, nothing selected
r = base_screen(NAMES[0], fight, Y, *BIG, 'battle', 8)
enemy_radar(r, project(ENEMY_OWL, CAMERA['battle'], *BIG))
owl(r, project(OWL, CAMERA['battle'], *BIG))
small_map(r, MAP_X, MAP_Y, 100, CAMERA['battle'], BIG, 150)

# ---- J08s: the mast is down
s = base_screen(NAMES[1], fight, Y + 460, *BIG, 'battle', 8)
enemy_radar(s, project(ENEMY_OWL, CAMERA['battle'], *BIG))
owl(s, project(OWL, CAMERA['battle'], *BIG))
small_map(s, MAP_X, MAP_Y, 100, CAMERA['battle'], BIG)

# ---- J08t: a set-up Viper selected, one of its targets tapped; beside it the same place while it reloads
PANEL, CROP = (330, 330), (225, 60)
t = one('node.create', type='frame', name=NAMES[2], x=X, y=Y + 920, width=16 + BIG[0] + 16 + PANEL[0] + 16, height=42 + BIG[1] + 16,
        props={'fills': [{'type': 'solid', 'color': '#101112'}], 'clip': True}, select=False)['id']
for x, s_ in ((16, '1 · Ready: one target is tapped'), (32 + BIG[0], '2 · While it reloads: a tap says why')):
    text(t, 'Caption', s_, x, 16, size=13, color='#A8A296')
t1 = base_screen('Screen · a Viper selected', fight, Y + 920, *BIG, 'far', 8)
one('node.reparent', ids=[t1], parent=t)
put(t1, x=16, y=42)
targets(t1, 20)
fx, fy = project(TAPPED, CAMERA['far'], *BIG)
glow(new('ellipse', t1, 'Attack order', fx - 21, fy - 16, 42, 32, fill='none', stroke=TARGET, strokeWeight=3))
enemy_radar(t1, project(ENEMY_OWL, CAMERA['far'], *BIG))
owl(t1, project(OWL, CAMERA['far'], *BIG))
small_map(t1, MAP_X, MAP_Y, 100, CAMERA['far'], BIG, 20)
t2 = new('frame', t, 'State · reloading', 32 + BIG[0], 42, *PANEL, fill='#000000', clip=True)
picture(t2, 'Background', IMG + '/owl-far.jpg', -CROP[0], -CROP[1], *BIG, mode='fill')
targets(t2, 20, 0.4, -CROP[0], -CROP[1])
hint = new('frame', t2, 'Hint', 422 - 64 - CROP[0], 273 - CROP[1], 128, 42, fill=alpha(GLASS, 0.75), stroke=LINE, strokeWeight=1, strokeAlign='inside', cornerRadius=10, cornerStyle='chamfer')
picture(hint, 'Host', IMG + '/owl-host.png', 7, 7, 28, 28)
text(hint, 'Reloading', 'Reloading', 43, 12, size=14, weight=500)

# ---- J08u: the smallest screen, with the widest bar open and both strike buttons
u = base_screen(NAMES[3], find('J08q · Battle'), Y + 1400, *SMALL, 'base', 10, keep=('Dock/Actions', 'Strike · Drone · ready', 'Strike · Condor · ready'))
owl(u, project(OWL, CAMERA['base'], *SMALL))
small_map(u, MAP_X, MAP_Y, 90, CAMERA['base'], SMALL, 150, EXTRA)
dock = kid(u, 'Dock/Actions')
wheeled = next(k['id'] for k in kids(dock) if 'WHEELED' in k['name'])
put(kid(wheeled, 'Window'), opacity=0.4)
put(kid(wheeled, 'WHEELED'), fill='#A8A296')
set_text(wheeled, '80K', 'Max 1')
put(kid(wheeled, '80K'), fill=BONE)
glow(text(u, 'Power line', 'Power: 1 of 6 used', 667 - 8 - 200, get(dock)['y'] - 22, 200, align='right'))

note(r, "J08ab · A working Owl, nothing selected. What the radar finds stands on the small map only; the field stays empty. The map stands on the left edge under Box: 100 x 120 px at x 12, y 96, 8 px under Box and 12 px above the battle log's eight lines. With the camera island on the left it moves to x 52, clear of it. The markers at the screen's edge (a unit under fire) go round it. It shows the whole field with your own base at the bottom, for both players. Blue: yours, white: theirs (each the player's own colour). Large squares are the bases, small ones the other buildings you know of, dots the units. The strong circle is the Owl's radar, 110 m, with the beam: one turn in 3 s, clockwise. The thin, light circles are a Mantis (60 m) and a Viper (70 m) that help. An enemy you see and a contact are the same dot; a contact fades until the beam comes round again. The thin frame is what the camera shows. A tap on the map glides the camera there and never gives an order. The sending mast is an enemy Owl at work: it gives itself away once a turn, wherever it stands, in the field and on the map. A player without an Owl sees it in the field too. Your own Owl is a grey stand-in: its model is not made yet.")
note(s, "J08s · The mast is down: the Owl drives, or the mast is still rising (4 s). The map stays in its place with 'Setting up'; the circles and the beam go at once, no new contacts come and the last ones fade within 3 s. Your own units, the buildings and the enemies you see yourself stay on it. The enemy Owl's mast also stays, in the field and on the map: it does not need your radar. Without an Owl of your own there is no map.")
note(t, "J08t · 1: a Viper that is set up is selected. Only now do contacts stand in the field: those it can reach, 15 to 90 m away and inside a radar circle, as targets to tap, for as long as it stays selected. A target is a disc in a ring, flat on the ground, the same for every unit, and it fades as its dot on the map does. Three contacts further away stand on the map and not in the field. The yellow line is the Viper's reach. One target is tapped: the orange ring of every attack order, and one missile goes to that place. With more Vipers selected the targets are those that at least one can reach. 2: while the Viper reloads the targets are dimmed, and a tap on one says 'Reloading' in the line of the Host at the bottom centre. A target that is too old says 'Contact lost' there.")
note(u, "J08u · The smallest screen, 667 x 375, with the HQ's build bar and both strike buttons. The map is 90 x 108 px here, at the same x 12, y 96: 8 px under Box and 9 px above the battle log. It covers no other control. Every dot, line and the mast keep their size; only the field gets smaller.")

# nothing may stand on the map: Box, the log, the bar, the strike buttons, the power
for f in (r, s, t1, u):
    b = {k['name']: k for k in map(lambda k: get(k['id']), kids(f))}
    m = b['Small map']
    for name in ('Top row', 'Control/Box', 'Battle log', 'Power', 'Dock/Actions', 'Strike · Drone · ready', 'Strike · Condor · ready', 'Hint'):
        if o := b.get(name):
            clear = o['x'] >= m['x'] + m['width'] or m['x'] >= o['x'] + o['width'] or o['y'] >= m['y'] + m['height'] or m['y'] >= o['y'] + o['height']
            assert clear, (get(f)['name'], name)

tool('save_file', path=FILE)
def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

for key, i in (('J08ab', r), ('J08s', s), ('J08t', t), ('J08u', u)):
    png = base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data'])
    open(os.path.join(SHOTS, key + '.jpg'), 'wb').write(jpeg(png, 86))
if not args.out:
    print(one('file.exportPrototypeHtml', page=screens_page, path=PROTO).get('warnings'))
    page = open(PROTO, encoding='utf-8').read()
    page = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
                  lambda x: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(x.group(1)), 80)).decode(), page)
    open(PROTO, 'w', encoding='utf-8').write(page)
server.stdin.close()
server.wait()
