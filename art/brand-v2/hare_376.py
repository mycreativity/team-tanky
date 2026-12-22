#!/usr/bin/env python3
# The Hare is an MRAP (#376): its new picture on every screen of the design that shows it.
#
#   python3 art/brand-v2/hare_376.py
#
# The journey screens are edited in figcraft/team-tanky-brand-v2.figcraft itself (build.mjs does not make them and
# would drop them), and that file is binary. So this change is kept as a script, as condor_375.py: after a merge, take
# the other branch's .figcraft and run it again. It replaces the image in the layers "Picture · Hare" (each keeps its
# place), then writes the pictures of those screens and figcraft/prototype.html.
# img/hare-*.png are the game's own unit cards (src/journey/stage/cards.js) in the look of each screen.
import base64, io, json, os, re, subprocess, sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
C = os.environ.get('FIGCRAFT_CLI', '/Applications/FigCraft.app/Contents/MacOS/figcraft-cli')
FILE = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(HERE, 'figcraft', 'team-tanky-brand-v2.figcraft')
SHOTS = os.path.join(HERE, 'screens')
PROTO = os.path.join(HERE, 'figcraft', 'prototype.html')
# the look of a screen, by its code; every other screen shows the player's Woodland and Anchor
LOOK = {'J05a': 'woodland-wolf', 'J05b': 'desert-wolf', 'J05c': 'woodland-eagle', 'J05e': 'rust-wolf', 'J05f': 'desert-wolf'}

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

rpc('initialize', {'protocolVersion': '2025-06-18', 'capabilities': {}, 'clientInfo': {'name': 'hare_376', 'version': '1'}})
tool('open_file', path=FILE)
screens_page = next(p['id'] for p in one('page.list') if p['name'].endswith('· Screens'))
one('page.select', id=screens_page)

def get(i):
    return one('node.get', id=i)

def replace(i, path):
    data = base64.b64encode(open(path, 'rb').read()).decode()
    assert one('image.replace', ids=[i], data=data)['changed'], i

# the screens: every top-level frame with its place, to know which one a layer is on
frames = {}
for i in one('node.find', name='·', type='frame', limit=1000)['ids']:
    n = get(i)
    if re.match(r'J\d\d[a-z]? · ', n['name']): frames[i] = {**n, 'code': n['name'].split(' · ')[0]}
    elif n['name'] == 'Edge · Loadout on a phone with a notch': frames[i] = {**n, 'code': 'S2'}
changed = {}
for i in one('node.find', name='Picture · Hare', type='rectangle', limit=100)['ids']:
    b = get(i)['absoluteBounds']
    on = [(k, n) for k, n in frames.items() for f in [n['absoluteBounds']]
          if f['x'] <= b['x'] < f['x'] + f['width'] and f['y'] <= b['y'] < f['y'] + f['height']]
    assert len(on) == 1, (i, [n['name'] for _, n in on])
    code = on[0][1]['code']
    replace(i, os.path.join(HERE, 'img', f"hare-{LOOK.get(code, 'woodland-anchor')}.png"))
    changed[code] = on[0][0]
print('screens:', ' '.join(sorted(changed)))
tool('save_file', path=FILE)

def jpeg(png, quality):
    out = io.BytesIO()
    Image.open(io.BytesIO(png)).convert('RGB').save(out, 'JPEG', quality=quality)
    return out.getvalue()

for code, i in changed.items():
    png = base64.b64decode(one('file.export', ids=[i], format='png', scale=2)['data'])
    open(os.path.join(SHOTS, code + '.jpg'), 'wb').write(jpeg(png, 86))
print(one('file.exportPrototypeHtml', page=screens_page, path=PROTO).get('warnings'))
page = open(PROTO, encoding='utf-8').read()
page = re.sub(r'data:image/png;base64,([A-Za-z0-9+/=]+)',
              lambda x: 'data:image/jpeg;base64,' + base64.b64encode(jpeg(base64.b64decode(x.group(1)), 80)).decode(), page)
open(PROTO, 'w', encoding='utf-8').write(page)
server.stdin.close()
server.wait()
