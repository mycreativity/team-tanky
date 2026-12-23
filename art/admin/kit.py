# The parts of the admin's design (#455): colours, type, and small functions that return layers as plain dicts.
# Nothing here talks to FigCraft; build.py does. Positions are relative to the parent frame.
import math, os, re
from PIL import ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
UI = os.path.join(ROOT, 'assets', 'ui')

COLOURS = {  # variable name -> value; the build uses the same names as CSS tokens
    'ground': '#121416', 'rail': '#0C0E0F', 'panel': '#1B1E21', 'raised': '#262A2E', 'field': '#0F1112',
    'line': '#30363B', 'edge': '#50575E', 'steel': '#A9A69F',
    'ink': '#F1ECE2', 'ink-2': '#B9B3A8', 'ink-3': '#989287', 'dark': '#101112',
    'accent': '#F5C400', 'accent-dim': '#3A3210',
    'blue': '#38A6EE', 'blue-dim': '#173448', 'violet': '#B794FF', 'teal': '#45C2A6',
    'good': '#9FD36A', 'good-dim': '#283819', 'warn': '#F0A23A', 'warn-dim': '#42300F',
    'alert': '#FF7F6B', 'alert-dim': '#47211C',
}
FILES = {'Chivo': 'Chivo-VF.ttf', 'Chivo Mono': 'ChivoMono-VF.ttf', 'Big Shoulders Display': 'BigShouldersDisplay-VF.ttf'}
_fonts = {}

def width(s, size, weight=400, font='Chivo', spacing=0):
    key = (font, size, weight)
    if key not in _fonts:
        f = ImageFont.truetype(os.path.join(ROOT, 'art', 'brand-v2', 'fonts', FILES[font]), 100)
        f.set_variation_by_axes([weight])
        _fonts[key] = f
    return max(_fonts[key].getlength(l) for l in s.split('\n')) * size / 100 + spacing * len(s)

def col(c): return {'$var': c} if c in COLOURS else c

def T(x, y, s, size=14, color='ink', weight=400, w=None, align='left', font='Chivo', lh=None, spacing=0, name=None):
    """Text with its top left at x, y. `w` gives a fixed box: it wraps there, and `align` works inside it."""
    assert size >= 12, s
    p = dict(fontFamily=font, fontWeight=weight, fontSize=size, fill=col(color), textAlign=align, lineHeight=lh or round(size * 1.4))
    if spacing: p['letterSpacing'] = spacing
    if w: p['textAutoResize'] = 'height'
    d = dict(type='text', name=name or s[:40], x=x, y=y, text=s, props=p, _color=color, _size=size, _weight=weight)
    if w: d['width'] = w
    return d

def H(x, y, s, size=34, color='ink', **k): return T(x, y, s, size, color, 800, font='Big Shoulders Display', lh=round(size * 1.12), **k)
def M(x, y, s, size=13, color='ink-2', **k): return T(x, y, s, size, color, k.pop('weight', 400), font='Chivo Mono', **k)

def R(x, y, w, h, fill='panel', r=0, stroke=None, name='Box', opacity=None, chamfer=False, dash=None):
    p = dict(fill=col(fill) if fill else None)
    if r: p['cornerRadius'] = r
    if r and chamfer: p['cornerStyle'] = 'chamfer'
    if stroke: p.update(stroke=col(stroke), strokeWeight=1, strokeAlign='inside')
    if dash: p['dashes'] = dash
    if opacity is not None: p['opacity'] = opacity
    return dict(type='rectangle', name=name, x=x, y=y, width=max(w, .5), height=max(h, .5), props=p)

def F(x, y, w, h, kids, fill=None, r=0, stroke=None, name='Group', goto=None, clip=False, sw=1):
    p = dict(fill=col(fill) if fill else None, clip=clip)
    if r: p.update(cornerRadius=r, cornerStyle='chamfer')
    if stroke: p.update(stroke=col(stroke), strokeWeight=sw, strokeAlign='inside')
    return dict(type='frame', name=name, x=x, y=y, width=w, height=h, props=p, children=[k for k in flat(kids) if k], _fill=fill, _goto=goto)

def flat(kids):
    for k in kids:
        if isinstance(k, (list, tuple)): yield from flat(k)
        else: yield k

def V(path, color='ink', sw=2, fill=None, x=0, y=0, name='Line', dash=None, opacity=None, rule=None):
    p = dict(fill=col(fill) if fill else None, stroke=col(color) if color else None)
    if color: p.update(strokeWeight=sw, strokeJoin='round', strokeCap='round', strokeAlign='center')
    if dash: p['dashes'] = dash
    if opacity is not None: p['opacity'] = opacity
    return dict(type='vector', name=name, x=x, y=y, path=path, props=p)

def L(x1, y1, x2, y2, color='line', sw=1, dash=None, name='Rule'): return V(f'M{x1} {y1}L{x2} {y2}', color, sw, name=name, dash=dash)
def O(cx, cy, r, fill='blue', stroke=None, sw=2, name='Dot'):
    p = dict(fill=col(fill))
    if stroke: p.update(stroke=col(stroke), strokeWeight=sw, strokeAlign='outside')
    return dict(type='ellipse', name=name, x=cx - r, y=cy - r, width=2 * r, height=2 * r, props=p)
def P(x, y, w, h, file, name=None, mode='fit', r=0):
    return dict(type='rectangle', name=name or os.path.basename(file), x=x, y=y, width=w, height=h, props=dict(cornerRadius=r, cornerStyle='chamfer') if r else {}, _image=(file, mode))

ICON = {  # 24 x 24, strokes
    'menu': 'M4 6.5H20M4 12H20M4 17.5H20',
    'overview': 'M3 12L12 4L21 12M6 10V20H18V10', 'players': 'M9 11A3.5 3.5 0 1 0 9 4A3.5 3.5 0 1 0 9 11M2.5 20C2.5 16 5 14 9 14S15.5 16 15.5 20M16 4.5A3.5 3.5 0 0 1 16 10.7M18 14.5C20.3 15.3 21.5 17.2 21.5 20',
    'battles': 'M4 4L15 15M20 4L9 15M4 14L10 20M20 14L14 20M6 18L3.5 20.5M18 18L20.5 20.5', 'balance': 'M12 4V20M7 20H17M4 7H20M4 7L1.8 13H6.2ZM20 7L17.8 13H22.2Z',
    'speed': 'M4 18A9 9 0 1 1 20 18M12 14L16.5 8.5', 'alerts': 'M12 3.5L22 20.5H2ZM12 10V14.5M12 17.3V17.5', 'rules': 'M4 6H12M17 6H20M4 12H6M11 12H20M4 18H13M18 18H20M14.5 3.7V8.3M8.5 9.7V14.3M15.5 15.7V20.3',
    'progress': 'M4 20V15H9V10H14V5H20M16.5 2L20 5L16.5 8', 'controls': 'M8 7H16A5 5 0 0 1 16 17H8A5 5 0 0 1 8 7ZM16 14.2A2.2 2.2 0 1 0 16 9.8A2.2 2.2 0 1 0 16 14.2',
    'releases': 'M12 2.5L20.5 7V17L12 21.5L3.5 17V7ZM3.5 7L12 11.5L20.5 7M12 11.5V21.5', 'logs': 'M4 5H20M4 10H15M4 15H20M4 20H11', 'audit': 'M12 7V12L15.5 14M4 12A8 8 0 1 0 6.5 6.2M4 3.5V7H7.5',
    'sounds': 'M4 9.5V14.5H7.5L12.5 18.5V5.5L7.5 9.5ZM16 9A4 4 0 0 1 16 15M18.5 6.5A8 8 0 0 1 18.5 17.5', 'search': 'M10.5 17A6.5 6.5 0 1 0 10.5 4A6.5 6.5 0 1 0 10.5 17M15.5 15.5L21 21',
    'down': 'M6 9.5L12 15.5L18 9.5', 'right': 'M9.5 6L15.5 12L9.5 18', 'left': 'M14.5 6L8.5 12L14.5 18', 'close': 'M5.5 5.5L18.5 18.5M18.5 5.5L5.5 18.5', 'check': 'M4.5 12.5L10 18L20 6.5', 'refresh': 'M19.5 12A7.5 7.5 0 1 1 17 6.4M17.5 2.5V6.8H13.2',
    'undo': 'M8.5 4.5L4 9L8.5 13.5M4 9H14A5.5 5.5 0 0 1 14 20H9', 'copy': 'M8 8H20V20H8ZM16 8V4H4V16H8', 'lock': 'M5 11H19V20.5H5ZM8 11V7.5A4 4 0 0 1 16 7.5V11', 'user': 'M12 11.5A4 4 0 1 0 12 3.5A4 4 0 1 0 12 11.5M4 20.5C4 16.5 7 14.5 12 14.5S20 16.5 20 20.5',
    'loop': 'M4 11V9A3 3 0 0 1 7 6H20M16.5 2.5L20 6L16.5 9.5M20 13V15A3 3 0 0 1 17 18H4M7.5 14.5L4 18L7.5 21.5', 'download': 'M12 4V15M7 10.5L12 15.5L17 10.5M4 20H20', 'info': 'M12 21A9 9 0 1 0 12 3A9 9 0 1 0 12 21M12 11V16.5M12 7.5V7.7',
}
def I(name, x, y, size=20, color='ink', sw=1.8):
    s = size / 24
    p = re.sub(r'([MLHVCSAZ])([^MLHVCSAZ]*)', lambda m: _scaled(m, s), ICON[name])
    return F(x, y, size, size, [V(p, color, sw, name='Shape')], name='Icon/' + name)
def _scaled(m, s):
    c, n = m[1], [float(v) for v in re.findall(r'-?[\d.]+', m[2])]
    if c == 'A': n = [v if i % 7 in (2, 3, 4) else v * s for i, v in enumerate(n)]
    else: n = [v * s for v in n]
    return c + ' '.join(f'{v:.3f}'.rstrip('0').rstrip('.') for v in n)
def PLAY(x, y, size, color): return V(f'M0 0L{size} {size * .58:.1f}L0 {size * 1.16:.1f}Z', None, fill=color, x=x, y=y, name='Play')

# ---- controls
def button(x, y, s, kind='plain', icon=None, goto=None, h=38, w=None):
    ink = {'go': 'dark', 'plain': 'ink', 'quiet': 'ink-2', 'danger': 'alert', 'off': 'ink-3'}[kind]
    fill = {'go': 'accent', 'plain': 'raised', 'quiet': None, 'danger': 'alert-dim', 'off': 'panel'}[kind]
    tw = width(s, 14, 700)
    full = w or round(tw + 32 + (24 if icon else 0))
    x0 = (full - tw - (24 if icon else 0)) / 2
    b = F(x, y, full, h, [icon and I(icon, x0, h / 2 - 9, 18, ink), T(x0 + (24 if icon else 0), h / 2 - 10, s, 14, ink, 700, lh=20)], fill, 7, {'plain': 'edge', 'off': 'line'}.get(kind), 'Button · ' + s, goto)
    b['_ground'] = fill
    return b
def chip(x, y, s, tone='plain', dot=False):
    ink, fill = {'plain': ('ink-2', 'raised'), 'good': ('good', 'good-dim'), 'warn': ('warn', 'warn-dim'), 'alert': ('alert', 'alert-dim'), 'blue': ('blue', 'blue-dim'), 'accent': ('accent', 'accent-dim')}[tone]
    w = round(width(s, 12, 700) + 18 + (12 if dot else 0))
    return F(x, y, w, 22, [dot and O(13, 11, 3.5, ink), T(9 + (12 if dot else 0), 3, s, 12, ink, 700, lh=16)], fill, 5, name='Chip · ' + s)
def select(x, y, label, value, w=None):
    a, b = width(label, 13), width(value, 14, 700)
    w = w or round(a + b + 58)
    return F(x, y, w, 38, [T(12, 10, label, 13, 'ink-2', lh=18), T(20 + a, 9, value, 14, 'ink', 700, lh=20), I('down', w - 27, 11, 16, 'ink-2')], 'panel', 7, 'edge', f'Select · {label}')
def tabs(x, y, names, on, gotos=None):
    out, at = [], 4
    for n in names:
        w = round(width(n, 14, 700) + 28)
        out.append(F(at, 4, w, 30, [T(14, 5, n, 14, 'dark' if n == on else 'ink-2', 700, lh=20)], 'ink' if n == on else None, 5, name='Tab · ' + n, goto=(gotos or {}).get(n)))
        at += w + 2
    return F(x, y, at + 2, 38, out, 'panel', 7, 'edge', 'Tabs')
def field(x, y, w, value, tone=None, mono=True, h=36, hint=False, icon=None):
    fn = M if mono else T
    return F(x, y, w, h, [icon and I(icon, 11, h / 2 - 8, 16, 'ink-2'), fn(12 + (24 if icon else 0), h / 2 - 10, value, 14, 'ink-2' if hint else 'ink', lh=20, weight=400 if hint else 600)], 'field', 6, tone or 'edge', 'Field · ' + value, sw=2 if tone else 1)
def switch(x, y, on): return F(x, y, 44, 24, [R(23 if on else 3, 3, 18, 18, 'dark' if on else 'ink-2', 4, name='Knob', chamfer=True)], 'good' if on else 'field', 6, None if on else 'edge', 'Switch · ' + ('on' if on else 'off'))
def card(x, y, w, h, title, sub=None, kids=(), right=None, goto=None):
    return F(x, y, w, h, [T(20, 15, title, 16, 'ink', 700, lh=22), sub and T(20, 38, sub, 13, 'ink-2', lh=18), right, *kids], 'panel', 10, 'line', 'Card · ' + title, goto)

# ---- charts
def nice(v): return f'{v:,.0f}'.replace(',', ' ') if abs(v) >= 1000 else f'{v:g}'
class Plot:
    """A plot area at x, y in its card. `lo`..`hi` is the scale; grid lines and their labels come with it."""
    def __init__(s, x, y, w, h, lo, hi, ticks=(), fmt=nice, n=None):
        s.x, s.y, s.w, s.h, s.lo, s.hi, s.n, s.out = x, y, w, h, lo, hi, n, []
        for t in ticks:
            s.out += [L(x, s.v(t), x + w, s.v(t), 'line'), T(x - 48, s.v(t) - 8, fmt(t), 12, 'ink-3', w=40, align='right', lh=16)]
    def v(s, val): return round(s.y + s.h - (val - s.lo) / (s.hi - s.lo) * s.h, 1)
    def u(s, i): return round(s.x + s.w * (i / (s.n - 1)), 1)
    def pts(s, vals): return [(s.u(i), s.v(v)) for i, v in enumerate(vals) if v is not None]
    def line(s, vals, color='blue', sw=2.5, dash=None, end=True):
        p = s.pts(vals)
        s.out.append(V('M' + 'L'.join(f'{a} {b}' for a, b in p), color, sw, name='Series', dash=dash))
        if end: s.out.append(O(*p[-1], 4, color, 'panel'))
        return s
    def area(s, vals, color='blue', opacity=.16, low=None):
        top = s.pts(vals); bottom = s.pts(low) if low else [(top[0][0], s.y + s.h), (top[-1][0], s.y + s.h)]
        s.out.append(V('M' + 'L'.join(f'{a} {b}' for a, b in top + bottom[::-1]) + 'Z', None, fill=color, opacity=opacity, name='Area'))
        return s
    def bars(s, stacks, colors, gap=.3):
        n = len(stacks); step = s.w / n; bw = step * (1 - gap)
        for i, st in enumerate(stacks):
            base = s.y + s.h
            for v, c in zip(st, colors):
                h = v / (s.hi - s.lo) * s.h
                if v: s.out.append(R(round(s.x + i * step + step * gap / 2, 1), round(base - h + (1 if base < s.y + s.h else 0), 1), round(bw, 1), round(max(h - 1, 1), 1), c, name='Bar'))
                base -= h
        return s
    def below(s, labels, at=None):
        for i, l in enumerate(labels):
            c = s.x + (s.w * (i + .5) / len(labels) if at is None else s.w * at[i])
            if l: s.out.append(T(round(c - 45, 1), s.y + s.h + 7, l, 12, 'ink-3', w=90, align='center', lh=16))
        return s
    def mark(s, frac, label, color='accent', dy=0):
        x = round(s.x + s.w * frac, 1); w = round(width(label, 12, 700) + 12)
        s.out += [L(x, s.y - 4 + dy, x, s.y + s.h, color, 1.2, [4, 4], 'Marker'), F(x - w / 2, s.y - 22 + dy, w, 20, [T(6, 2, label, 12, color, 700, lh=16)], 'accent-dim' if color == 'accent' else 'raised', 4, name='Marker · ' + label)]
        return s
def legend(x, y, items):
    out = []
    for s, c in items:
        out += [R(x, y + 4, 10, 10, c, 2, name='Key'), T(x + 16, y, s, 13, 'ink-2', lh=18)]
        x += round(width(s, 13) + 38)
    return out
def spark(x, y, w, h, vals, color='blue'):
    lo, hi = min(vals), max(vals); p = Plot(x, y, w, h, lo, hi if hi > lo else lo + 1, n=len(vals))
    return p.area(vals, color, .14).line(vals, color, 2).out
def hbar(x, y, w, share, color='blue', h=10, ground='raised'): return [R(x, y, w, h, ground, 2, name='Track'), share and R(x, y, round(w * share, 1), h, color, 2, name='Value')]
def row_line(y, w, x=20): return L(x, y, w - x, y)
