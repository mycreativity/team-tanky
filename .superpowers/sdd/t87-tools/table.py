# table.py <dir>: the matrix JSONs (measure.js) as markdown rows: per run and view, calls / triangles and ms
# (cached sun map, redrawn every frame) for models, impostors and none, and the far pines' cost before and after.
import json, os, sys
d = sys.argv[1]
print('| Run | View | Buffer | Switch | Calls models / impostors | Triangles models / impostors | ms cached: models / impostors / none | Far pines cached: before / after | ms sun-map redraw: models / impostors / none |')
print('|---|---|---|---|---|---|---|---|---|')
for name in ['laptop-high', 'laptop-medium', 'laptop-low', 'phone-high', 'phone-medium', 'phone-low', 'laptop-high-main', 'phone-medium-main']:
    f = os.path.join(d, name + '.json')
    if not os.path.exists(f) or os.path.getsize(f) == 0: continue
    j = json.loads(open(f).read())
    K = 'cachedMin' if '--min' in sys.argv else 'cached'; R = 'redrawMin' if '--min' in sys.argv else 'redraw'
    buf = 'x'.join(map(str, j['buffer'])); sw = j['impostorDistance']; sw = 'off' if sw is None or sw > 1e8 else f'{sw:.0f} m'
    for v in j['views']:
        m, i, n = v.get('models'), v.get('impostors'), v.get('none')
        if i is None:
            print(f"| {name} (main) | {v['view']} ({v['width']}) | {buf} | - | {m['calls']} | {m['tris']/1e6:.2f} M | {m[K]} | - | {m[R]} |")
            continue
        print(f"| {name} | {v['view']} ({v['width']}) | {buf} | {sw} | {m['calls']} / {i['calls']} | {m['tris']/1e6:.2f} / {i['tris']/1e6:.2f} M | {m[K]} / {i[K]} / {n[K]} | {m[K]-n[K]:.2f} / {i[K]-n[K]:.2f} | {m[R]} / {i[R]} / {n[R]} |")
