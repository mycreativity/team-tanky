"""Writes lib/icons_solid.mjs: direction B's filled icon set (owner, 10 December 2026: icons filled, not outlined).
Each icon is one SVG path on a 24 grid, closed shapes only; holes are cut with the even-odd rule.
Round parts are fine polygons, so the path has only M, L and Z (the icon scaler scales every number)."""
import math

def f(v): return f'{v:.2f}'.rstrip('0').rstrip('.')
def poly(pts): return 'M' + 'L'.join(f'{f(x)} {f(y)}' for x, y in pts) + 'Z'
def arc(cx, cy, r, a0, a1, n=None):
    n = n or max(6, int(abs(a1 - a0) / 8))
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
def circle(cx, cy, r): return poly(arc(cx, cy, r, 0, 360, 48)[:-1])
def ring(cx, cy, r0, r1, a0, a1): return poly(arc(cx, cy, r1, a0, a1) + arc(cx, cy, r0, a1, a0))
def rect(x, y, w, h): return poly([(x, y), (x + w, y), (x + w, y + h), (x, y + h)])
def bar(x0, y0, x1, y1, t):  # a straight bar of thickness t between two points
    dx, dy = x1 - x0, y1 - y0; L = math.hypot(dx, dy); nx, ny = -dy / L * t / 2, dx / L * t / 2
    return poly([(x0 + nx, y0 + ny), (x1 + nx, y1 + ny), (x1 - nx, y1 - ny), (x0 - nx, y0 - ny)])
def gear(cx, cy, r_out, r_in, teeth, hole):
    pts = []
    for i in range(teeth):
        a = 360 / teeth * i
        for da, r in [(-11, r_in), (-7, r_out), (7, r_out), (11, r_in)]:
            pts.append((cx + r * math.cos(math.radians(a + da)), cy + r * math.sin(math.radians(a + da))))
    return poly(pts) + circle(cx, cy, hole)

def pod(px, py, length, thick, angle):
    """A launcher pod hinged at (px, py) on its lower right corner, pointing left and `angle` degrees up, with three tube mouths cut out at its far end."""
    a = math.radians(angle); ux, uy = -math.cos(a), -math.sin(a); nx, ny = -uy, ux  # along the pod, and across it (upwards, away from the bed)
    pt = lambda s, t: (px + ux * s + nx * t, py + uy * s + ny * t)
    body = poly([pt(0, 0), pt(length, 0), pt(length, thick), pt(0, thick)])
    holes = ''.join(poly([(x + 0.75 * math.cos(math.radians(k)), y + 0.75 * math.sin(math.radians(k))) for k in range(0, 360, 30)])
                    for x, y in [pt(length - 1.6, thick * f) for f in (0.22, 0.5, 0.78)])
    return body + holes

def stadium(x, y, w, h):  # a coin seen from the side: a bar with round ends
    r = h / 2
    return poly(arc(x + w - r, y + r, r, -90, 90, 8) + arc(x + r, y + r, r, 90, 270, 8))

def turn(path, deg, cx=12, cy=12):
    """Turn an M/L/Z path by `deg` degrees about (cx, cy)."""
    import re
    a = math.radians(deg); nums = iter(re.findall(r'-?\d*\.?\d+', path)); out = []
    for tok in re.findall(r'[MLZ][^MLZ]*', path):
        if tok[0] == 'Z': out.append('Z'); continue
        x, y = float(next(nums)), float(next(nums)); x, y = x - cx, y - cy
        out.append(f'{tok[0]}{f(cx + x * math.cos(a) - y * math.sin(a))} {f(cy + x * math.sin(a) + y * math.cos(a))}')
    return ''.join(out)

W = 'M4.72 16.74L11.86 9.6C11.01 7.62 11.29 5.35 12.78 3.87C13.56 3.09 14.47 2.6 15.46 2.45L15.75 5.99L18.01 8.25L21.55 8.54C21.4 9.53 20.91 10.44 20.13 11.22C18.65 12.71 16.38 12.99 14.4 12.14L7.26 19.28C6.41 20.13 3.87 17.59 4.72 16.74Z'
ICONS = {
  'bolt': poly([(13.5, 2), (5, 13.5), (11, 13.5), (9.5, 22), (19, 10), (13, 10)]),
  'cable': rect(7.5, 2, 3, 6) + rect(13.5, 2, 3, 6) + rect(5.5, 8, 13, 5.5) + rect(10.5, 13.5, 3, 8.5),
  'hq': rect(2, 12, 20, 9.5) + rect(8, 6, 8, 6) + rect(11.5, 2, 1.2, 4),
  'mule': rect(2, 11, 14, 6) + poly([(16, 11), (16, 7.5), (19.5, 7.5), (22, 11), (22, 17), (16, 17)]) + rect(4, 17, 4, 4) + rect(15, 17, 4, 4),
  'menu': rect(3, 5, 18, 3) + rect(3, 10.5, 18, 3) + rect(3, 16, 18, 3),
  'close': bar(5, 5, 19, 19, 3.2) + bar(19, 5, 5, 19, 3.2),
  'settings': gear(12, 12, 10, 7.6, 8, 3.2),
  'fullscreen': poly([(3, 3), (10, 3), (10, 6), (6, 6), (6, 10), (3, 10)]) + poly([(21, 3), (21, 10), (18, 10), (18, 6), (14, 6), (14, 3)])
              + poly([(21, 21), (14, 21), (14, 18), (18, 18), (18, 14), (21, 14)]) + poly([(3, 21), (3, 14), (6, 14), (6, 18), (10, 18), (10, 21)]),
  'rollerDoor': rect(2, 3, 20, 3.5) + rect(3.5, 7.5, 2.5, 13.5) + rect(18, 7.5, 2.5, 13.5) + rect(7, 7.5, 10, 2) + rect(7, 10.5, 10, 2) + poly([(10.8, 21), (10.8, 18), (8.6, 18), (12, 14), (15.4, 18), (13.2, 18), (13.2, 21)]),  # the hangar's roller door going up (#408)
  'clock': circle(12, 12, 9.5) + poly([(11, 6), (13, 6), (13, 11.4), (16.8, 13.6), (15.8, 15.3), (11, 12.6)]),
  'supply': rect(2.5, 4, 19, 4) + rect(3.5, 9, 17, 11) + rect(9, 11.5, 6, 2.2),
  # money: a stack of three coins seen from the side, one coin face-on beside it with a struck rim
  'money': ''.join(stadium(1, y, 10.2, 3) for y in (17.6, 13.9, 10.2)) + circle(17.3, 13.5, 6) + circle(17.3, 13.5, 4.6) + circle(17.3, 13.5, 3.8),
  'unit': poly([(1.5, 14), (22.5, 14), (19.5, 19.5), (4.5, 19.5)]) + poly([(5.5, 13), (6.5, 9.5), (15, 9.5), (15.5, 13)]) + rect(15, 10.6, 7.5, 1.8),
  'sound': poly([(3, 9), (7, 9), (12.5, 4.5), (12.5, 19.5), (7, 15), (3, 15)]) + ring(12.5, 12, 4.2, 6.2, -45, 45) + ring(12.5, 12, 7.6, 9.6, -50, 50),
  'target': ring(12, 12, 5.2, 7.6, 0, 360) + rect(10.8, 1.5, 2.4, 5) + rect(10.8, 17.5, 2.4, 5) + rect(1.5, 10.8, 5, 2.4) + rect(17.5, 10.8, 5, 2.4) + circle(12, 12, 2),
  'next': poly([(8.2, 3), (18, 12), (8.2, 21), (5.6, 18.3), (12.4, 12), (5.6, 5.7)]),  # a chevron to the right (#280: the attack alert says a tap goes somewhere)
  'alert': poly([(12, 2), (23, 21.5), (1, 21.5)]) + rect(10.8, 8.5, 2.4, 7) + rect(10.8, 17, 2.4, 2.4),
  'repair': W,
  'auto': ring(12, 12, 6, 9, -40, 250) + poly([(12 + 7.5 * math.cos(math.radians(-40)) + 3.6, 12 + 7.5 * math.sin(math.radians(-40)) + 2.4),
                                               (12 + 7.5 * math.cos(math.radians(-40)) - 3.6, 12 + 7.5 * math.sin(math.radians(-40)) + 2.4),
                                               (12 + 7.5 * math.cos(math.radians(-40)) + 0.6, 12 + 7.5 * math.sin(math.radians(-40)) - 4.4)]),
  # the Scorpion's rocket pod (three tubes) on its truck bed: raised with an arrow up (Deploy), lying flat with an arrow down (Fold)
  'deploy': rect(1.5, 18.5, 17, 3) + pod(15, 17.5, 13, 5.6, 38) + rect(19.6, 7, 2.4, 7) + poly([(17, 8), (23.4, 8), (20.8, 3.5)]),
  'fold': rect(1.5, 18.5, 17, 3) + pod(16.5, 16.5, 14, 5.6, 0) + rect(19.6, 3, 2.4, 6.5) + poly([(17, 8.5), (23.4, 8.5), (20.8, 13)]),
  'lock': rect(4.5, 10.5, 15, 11) + poly(arc(12, 8.5, 5, 180, 360) + [(17, 10.5), (14.6, 10.5)] + arc(12, 8.5, 2.6, 360, 180) + [(9.4, 10.5), (7, 10.5)]) + rect(10.9, 13.5, 2.2, 5),
  # the Workshop's upgrades (src/ui/options_bar.js): Upgrade, two chevrons up; Rocket rack, three rockets on a rail
  'upgrade': poly([(3, 10), (12, 3), (21, 10), (21, 13.6), (12, 6.6), (3, 13.6)]) + poly([(3, 17.4), (12, 10.4), (21, 17.4), (21, 21), (12, 14), (3, 21)]),
  'rack': rect(2, 19.5, 20, 2.5) + ''.join(rect(x, 8, 4, 9) + poly([(x, 8), (x + 2, 3), (x + 4, 8)]) + poly([(x - 1.2, 18.5), (x, 15), (x + 4, 15), (x + 5.2, 18.5)]) for x in (3, 10, 17)),
  # the game's own (src/ui/icons.js): a tick, the two tank kinds, the plateau with its flag, the rotate-your-phone picture
  'check': bar(4, 12.5, 9.5, 18, 3.4) + bar(9.5, 18, 20.5, 6.5, 3.4),
  # the bar while a building is placed (#400, J08b), in the design's thinner line, 2.4 px at 20 px: the tick on [Build] ('check' is the hangar's,
  # heavier because it is drawn at 12 to 14 px) and Turn, a quarter turn to the right ('rotate' is the picture of the phone)
  'tick': poly([(2.58, 13.26), (9.4, 20.08), (21.46, 6.97), (19.34, 5.03), (9.32, 15.92), (4.62, 11.22)]),
  'turn': ring(12.15, 12.63, 5.76, 8.64, 17, 315) + rect(15.86, 2.73, 2.88, 7.5) + rect(11.24, 7.35, 7.5, 2.88),
  'tankLight': poly([(2.5, 14.5), (21.5, 14.5), (19, 19.5), (5, 19.5)]) + poly([(6.5, 13.5), (7.5, 10.5), (14.5, 10.5), (15.5, 13.5)]) + rect(14.5, 11.2, 7, 1.7),
  'tankHeavy': poly([(1, 14.5), (23, 14.5), (20, 20.5), (4, 20.5)]) + poly([(4.5, 13.5), (6, 8.5), (16, 8.5), (17.5, 13.5)]) + rect(16, 9.6, 7.5, 2.2),
  'plateau': poly([(1.5, 21), (6, 13), (18, 13), (22.5, 21)]) + rect(11, 3.5, 2, 9.5) + poly([(13, 3.5), (19.5, 5.9), (13, 8.3)]),
  'rotate': rect(2, 12, 15, 9) + rect(4.2, 14.2, 10.6, 4.6) + ring(12, 12, 6.6, 8.8, -90, -14) + poly([(17.6, 9.8), (23.6, 9.8), (20.6, 14.4)]),
  'wreck': rect(2, 18, 20, 2.5) + poly([(5.5, 17.5), (8, 12.5), (16, 12.5), (18.5, 17.5)]) + circle(10, 8, 2.6) + circle(13.5, 5.5, 2) + circle(14.5, 9.5, 1.6),
  # [Box] (src/ui/hud.js, issue #161): a dashed selection frame round a small tank
  'select': ''.join(poly(pts) for pts in ([(3, 3), (8, 3), (8, 5), (5, 5), (5, 8), (3, 8)], [(21, 3), (21, 8), (19, 8), (19, 5), (16, 5), (16, 3)],
                                         [(21, 21), (16, 21), (16, 19), (19, 19), (19, 16), (21, 16)], [(3, 21), (3, 16), (5, 16), (5, 19), (8, 19), (8, 21)]))
            + rect(10, 3, 4, 2) + rect(10, 19, 4, 2) + rect(3, 10, 2, 4) + rect(19, 10, 2, 4)
            + poly([(7, 14), (17, 14), (15.5, 16.5), (8.5, 16.5)]) + poly([(8.5, 13), (9.2, 10.5), (13.3, 10.5), (14, 13)]) + rect(13.3, 11.2, 3.7, 1.1),
}
# the clock face, the gear, the target and the alert carry holes: even-odd
EVENODD = ['money', 'clock', 'settings', 'supply', 'alert', 'lock', 'deploy', 'fold', 'rotate']
with open('lib/icons_solid.mjs', 'w') as out:
    out.write('// Generated by solid_icons.py: direction B\'s filled icons, one path each on a 24 grid. Do not edit by hand.\n')
    out.write('export const ICONS_SOLID = {\n' + ''.join(f"  {k}: '{v}',\n" for k, v in ICONS.items()) + '};\n')
    out.write(f'export const EVENODD = new Set({EVENODD});\n')
print('ok', len(ICONS))
