#!/usr/bin/env python3
"""Writes the draft brand SVGs of wiki Art-Brand into art/brand/: the Team Tanky mark (app icon),
the mark glyph alone, the Host's eye, and the wordmark outlined from Rubik Dirt for dark and
light grounds.
Run: python3 art/brand/make_svgs.py (needs fontTools). Kerning is not applied (the font's
capitals need none at this size); check the result by eye after changing the text."""
import xml.etree.ElementTree as ET
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.recordingPen import RecordingPen
from fontTools.pens.areaPen import AreaPen

HERE = Path(__file__).parent
MIN_SPECK = 900  # font units squared (1000 per em): dirt holes smaller than this are left out
LIME, LIME_ON_LIGHT, GLASS, ON = '#c8f03c', '#56700a', '#0d0e11', '#f2f2ec'

# The Host's eye, hand-drawn: a marker ring that overshoots its start (same path as directions.js).
RING = open(HERE / 'directions.js').read().split("const RING = '")[1].split("'")[0]
def eye(color):
    return (f'<path d="{RING}" fill="none" stroke="{color}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<ellipse cx="91" cy="80" rx="16" ry="15" transform="rotate(-12 91 80)" fill="{color}"/>'
            f'<path d="M52 146c14 9 26 13 39 12s24-6 37-16" fill="none" stroke="{color}" stroke-width="10" stroke-linecap="round"/>')

def tank(L, D):
    # Mirror of TANK_MARK in directions.js: a rounded tank seen from the front, barrel looking at you.
    return (f'<rect x="20" y="112" width="140" height="42" rx="21" fill="{L}"/>'
            f'<g fill="{D}"><circle cx="44" cy="133" r="8"/><circle cx="74" cy="133" r="8"/><circle cx="106" cy="133" r="8"/><circle cx="136" cy="133" r="8"/></g>'
            f'<path d="M34 106L48 84Q51 80 56 80H124Q129 80 132 84L146 106Z" fill="{L}"/>'
            f'<path d="M56 75Q56 40 90 40Q124 40 124 75Z" fill="{L}"/>'
            f'<circle cx="90" cy="62" r="15" fill="{D}"/><circle cx="90" cy="62" r="6" fill="{L}"/>'
            f'<path d="M112 46L123 20" stroke="{L}" stroke-width="5" stroke-linecap="round"/><path d="M123 20l15 5-12 7z" fill="{L}"/>'
            f'<path d="M30 167C70 160 110 171 150 162" fill="none" stroke="{L}" stroke-width="5" stroke-linecap="round"/>')

mark = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="180" height="180">
<title>Team Tanky</title>
<defs><filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5"/></filter></defs>
<rect width="180" height="180" rx="40" fill="{GLASS}"/>
<g opacity="0.5" filter="url(#glow)">{tank(LIME, LIME)}</g>
{tank(LIME, GLASS)}
</svg>
'''
glyph = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="14 14 152 162" width="152" height="162">
<title>Team Tanky</title>
<defs><mask id="cut"><rect x="0" y="0" width="180" height="180" fill="#fff"/>{tank('none', '#000')}</mask></defs>
<g mask="url(#cut)">{tank('currentColor', 'currentColor')}</g>
</svg>
'''
host = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="180" height="180">
<title>The Host</title>
<defs><filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5"/></filter></defs>
<rect width="180" height="180" rx="40" fill="{GLASS}"/>
<g opacity="0.55" filter="url(#glow)">{eye(LIME)}</g>
{eye(LIME)}
</svg>
'''

font = TTFont(HERE / 'fonts' / 'RubikDirt-Regular.ttf')
gs, cmap, hmtx = font.getGlyphSet(), font.getBestCmap(), font['hmtx']
upm, asc, desc = font['head'].unitsPerEm, font['hhea'].ascent, font['hhea'].descent

def word(text, x0):
    """Paths for text starting at x0 (font units, baseline y=0, y down after the flip)."""
    paths, x = [], x0
    for ch in text:
        name = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        rec = RecordingPen()
        gs[name].draw(rec)
        contour = []
        for op, args in rec.value:
            contour.append((op, args))
            if op in ('closePath', 'endPath'):
                area = AreaPen(gs)
                for o, a in contour: getattr(area, o)(*a)
                if area.value < 0 or area.value >= MIN_SPECK:  # outer shapes keep; only the smallest dirt holes go (they turn to noise)
                    t = TransformPen(pen, (1, 0, 0, -1, x, 0))
                    for o, a in contour: getattr(t, o)(*a)
                contour = []
        if pen.getCommands():
            paths.append(pen.getCommands())
        x += hmtx[name][0]
    return ' '.join(paths), x

def wordmark(ink, accent):
    a, x = word('TEAM ', 0)
    b, x = word('TANKY', x)
    cap = font['OS/2'].sCapHeight or asc
    pad = 40
    vb = f'{-pad} {-cap - pad} {x + 2 * pad} {cap + 2 * pad}'
    h = 64
    w = round(h * (x + 2 * pad) / (cap + 2 * pad))
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" width="{w}" height="{h}">
<title>Team Tanky</title>
<path fill="{ink}" d="{a}"/>
<path fill="{accent}" d="{b}"/>
</svg>
'''

(HERE / 'mark.svg').write_text(mark)
(HERE / 'mark-glyph.svg').write_text(glyph)
(HERE / 'host.svg').write_text(host)
(HERE / 'wordmark-dark.svg').write_text(wordmark(ON, LIME))
(HERE / 'wordmark-light.svg').write_text(wordmark(GLASS, LIME_ON_LIGHT))
for f in ['mark.svg', 'mark-glyph.svg', 'host.svg', 'wordmark-dark.svg', 'wordmark-light.svg']:
    ET.parse(HERE / f)  # fails loudly on invalid XML, which browsers refuse to draw
    print(f, (HERE / f).stat().st_size, 'bytes')
