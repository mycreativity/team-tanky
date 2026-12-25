"""The Rhino (unit id breaker, #180), the Heron (howitzer, #179) and the Bear (superheavy, #433): heavy tracked units, from their Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/tracked_units.py -- \\
        --only breaker [--no-render] [--save-blend shots/blend/breaker/NN-<step>.blend]

A module of its own beside tanks.py, because they have more moving nodes than a tank (a ram, a recoiling barrel, a travel lock, a spade, a roof gun).
Sculta makes the shapes: one file per node and per level, tools/sculta/units/<id>/lod<N>/<id>_<node>.sculta (lod0, lod2 and lod3:
<id>_<node>_lod<N>), in the vehicle's frame, as it drives (a cylinder that stretches, *_lift: along +X from its own origin). This script adds
_PART (from the material's name, p<_PART>_<tone>), the baked occlusion, the number and logo plates, the camouflage and paint mask with their UVs,
the node tree and the export. Files as every unit's (model_files.py): <id>_lod0.glb (hub) with its 1024 px mask, _lod1.glb (near), _lod2.glb
(medium) and _lod3.glb (far) with one 512 px mask, and assets/ui/units/<id>.png.

How the nodes move: src/render/breaker_pose.js, howitzer_pose.js and bear_pose.js, whose numbers are the twins of those in UNITS here.
"""

import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import model_files as mf  # noqa: E402
import paint_mask  # noqa: E402
import props as kit  # noqa: E402
import tanks  # noqa: E402

Geo, hexc, mul3, UP = kit.Geo, kit.hexc, kit.mul3, kit.UP
paint, metal, glow = tanks.paint, tanks.metal, tanks.glow
SHOT_DIR = os.path.join(kit.ROOT, "shots", "tanks")

# ---------------------------------------------------------------------------
# The units: nodes (name -> parent, pivot in the vehicle's frame as it drives), wheels (x, z, radius), the bore (axis height, radius,
# x of the mouth), the movers shaded together, and the numbers of the pose
# ---------------------------------------------------------------------------

LIMITS = {"breaker": (6000, 2400), "howitzer": (6000, 2400), "superheavy": (6000, 2400)}  # triangles, near and medium (far: model_files.py LOD3)
HUB_LIMITS = {"breaker": 20000, "howitzer": 20000, "superheavy": 20000}

UNITS = {
    "breaker": {
        "nodes": {
            "hull": (None, (0.0, 0.0, 0.0)),
            "turret": ("hull", (-0.4, 0.0, 1.98)),
            "gun": ("turret", (0.7, 0.0, 2.68)),
            "barrel": ("gun", (0.7, 0.0, 2.68)),
            "blade": ("hull", (2.05, 0.0, 0.86)),
            "blade_lift": ("hull", (2.85, 0.0, 1.36)),
        },
        "muzzle": (3.0, 0.0, 2.68),
        "wheels": [(x, 0.53, 0.4) for x in (-3.1, -2.12, -1.14, -0.16, 0.82, 1.8)],
        "bore": (2.68, 0.36, 3.0),
        "ground": {"hull": 0.0, "turret": 1.97, "gun": None, "barrel": None, "blade": 0.0, "blade_lift": None},
        # the pose: the ram's angle about its pins (down is positive) in each state, the cylinder from its foot to its pin, the recoil
        "ram": {"raised": -12.0, "drive": 0.0, "down": 8.0},
        "lift": {"foot": (2.85, 1.36), "pin": (3.44, 1.0), "pivot": (2.05, 0.86), "length": 0.69},
        "recoil": 0.45,
    },
    "howitzer": {
        "nodes": {
            "hull": (None, (0.0, 0.0, 0.0)),
            "turret": ("hull", (-1.7, 0.0, 1.6)),
            "gun": ("turret", (-0.2, 0.0, 2.42)),
            "barrel": ("gun", (-0.2, 0.0, 2.42)),
            "travel_lock": ("hull", (2.62, 0.0, 1.42)),
            "spade": ("hull", (-3.93, 0.0, 0.6)),
        },
        "muzzle": (6.8, 0.0, 2.42),
        "wheels": [(x, 0.47, 0.36) for x in (-2.55, -1.75, -0.95, -0.15, 0.65, 1.45, 2.2)] + [(x, 1.03, 0.12) for x in (-1.9, -0.5, 0.9)],
        "bore": (2.42, 0.11, 6.8),
        "ground": {"hull": 0.0, "turret": 1.59, "gun": None, "barrel": None, "travel_lock": None, "spade": 0.0},
        # the pose: how far the travel lock folds forward and the spade swings back and down, the recoil
        "lock": 101.0, "spade": 118.0,
        "recoil": 0.7,
    },
    "superheavy": {
        "nodes": {
            "hull": (None, (0.0, 0.0, 0.0)),
            "turret": ("hull", (-0.6, 0.0, 2.02)),
            "gun": ("turret", (1.5, 0.0, 2.48)),  # the barrel: it slides back in its shield, which is part of the turret
            "roof_gun": ("turret", (-1.5, -0.72, 3.12)),
        },
        "muzzle": (6.3, 0.0, 2.48),
        "wheels": [(-3.1 + 0.98 * i, 0.52, 0.42) for i in range(7)],
        "bore": (2.48, 0.125, 6.3),
        "ground": {"hull": 0.0, "turret": 2.01, "gun": None, "roof_gun": None},
        "recoil": 0.5,
    },
}
MUD = hexc("#6a5a45")


def wheel_shader(wheels):
    """A rubber tyre round a painted disc, mud on the lower half."""
    def sh(c):
        x, z, r = min(wheels, key=lambda w: abs(w[0] - c.p.x))
        d = math.hypot(c.p.x - x, c.p.z - z) / r
        tone = kit.lerp3(hexc("#6f725e"), hexc("#2c2b29"), kit.smooth(0.76, 0.9, d))
        tone = kit.lerp3(tone, MUD, 0.55 * (1.0 - kit.smooth(0.1, 0.75, c.p.z)))
        return mul3(tone, kit.lerp(0.5, 1.06, kit.smooth(0.08, 0.6, c.ao)))
    return sh


def track(c):
    """Worn steel with rubber pads; earth in it low down."""
    tone = kit.lerp3(hexc("#453f39"), hexc("#6a5b48"), 0.65 * (1.0 - kit.smooth(0.05, 0.75, c.p.z)))
    return mul3(tone, kit.lerp(0.5, 1.1, kit.smooth(0.08, 0.6, c.ao)))


def muddy(tone, z0, z1, share):
    """Bare metal with earth on it from z1 down to z0."""
    base = metal(tone)

    def sh(c):
        f = kit.lerp(0.55, 1.04, kit.smooth(0.08, 0.6, c.ao))
        return kit.lerp3(base(c), mul3(MUD, f), share * (1.0 - kit.smooth(z0, z1, c.p.z)))
    return sh


def gun_steel(tone, bore):
    """The barrel: its own dark steel, black inside the bore, sooty at the mouth."""
    base = metal(tone, 0.62)

    def sh(c):
        r = math.hypot(c.p.y, c.p.z - bore[0])
        if c.p.x > 0 and r < bore[1] - 0.005 and ((c.fn.x > 0.6 and c.p.x < bore[2] - 0.2) or c.fn.y * c.p.y + c.fn.z * (c.p.z - bore[0]) < 0):
            return hexc("#0b0b0b")
        return kit.lerp3(base(c), hexc("#232322"), 0.55 * kit.smooth(bore[2] - 0.5, bore[2], c.p.x))
    return sh


def exhaust(c):
    """Rusty, black at the mouth."""
    top = kit.smooth(2.2, 2.5, c.p.z)
    return mul3(kit.lerp3(hexc("#5f4c41"), hexc("#1e1b19"), top), kit.lerp(0.6, 1.05, kit.smooth(0.08, 0.6, c.ao)))


def tones(u):
    n = tanks.NEUTRAL
    return {
        "army": paint(grime=0.22), "army2": paint(tone=mul3(n, 0.9), grime=0.15), "block": paint(tone=mul3(n, 1.06), grime=0.3), "light": paint(tone=mul3(n, 1.1), grime=0.1),
        "track": track, "wheel": wheel_shader(u["wheels"]), "rubber": muddy(hexc("#262524"), 0.7, 1.3, 0.5),
        "steel": metal(tanks.METAL), "galv": metal(hexc("#7f8482")), "chrome": metal(hexc("#a2a6a5")), "dark": metal(hexc("#1f2122"), 0.7), "grille": metal(hexc("#34393a"), 0.6),
        "brass": metal(hexc("#8d7440")), "wood": metal(hexc("#7a6344")), "glass": glow(tanks.GLASS), "lamp": glow(tanks.LAMP), "rearlamp": glow(tanks.REAR_LAMP),
        "accent": paint(tone=hexc("#e6e6e6"), grime=0.1, ao_lo=0.6), "can": paint(tone=hexc("#98a38c"), grime=0.1), "canvas": paint(tone=hexc("#e6dfc8"), grime=0.1),
        "ram": muddy(hexc("#54585a"), 0.35, 1.25, 0.6), "ramedge": muddy(hexc("#83878a"), 0.3, 0.85, 0.35), "gunsteel": gun_steel(hexc("#4b4f51"), u["bore"]), "gunlight": metal(hexc("#5b614b"), 0.62),
        "gundark": gun_steel(hexc("#34383a"), u["bore"]), "bore": metal(hexc("#0b0b0b")), "exhaust": exhaust,
    }


# ---------------------------------------------------------------------------
# From Sculta to the kit (the same steps as airdefence.py's)
# ---------------------------------------------------------------------------


def suffix(lod):
    return "" if lod == 1 else "_lod%d" % lod


def folder(ident, lod):
    return os.path.join(kit.ROOT, "tools", "sculta", "units", ident, "lod%d" % lod)


def place(geo, ident, node, lod, table):
    """Add the Sculta part of `node` at level `lod` to `geo`."""
    for mat, pos, tris in tanks.sculta_part("%s_%s%s" % (ident, node, suffix(lod)), folder(ident, lod)):
        part, _, tone = mat.partition("_")
        ids = [geo.vert(p, int(part[1:])) for p in pos]
        for a, b, c in tris:
            if (geo.v[ids[b]] - geo.v[ids[a]]).cross(geo.v[ids[c]] - geo.v[ids[a]]).length > 1e-7:
                geo.tri(ids[a], ids[b], ids[c], table[tone], "smooth")  # Sculta splits the vertices along its sharp edges


def cull(geo, node, reach=0.4, hub=False):
    """Drop the faces no one ever sees: every ray from several points of the face hits the same node within `reach` (a box's foot in what it
    stands on); the tracks' and wheels' inner sides; the undersides of small parts. Sculta's parts are closed, so there are many. Large
    undersides stay: the shadow pass draws the back faces. `hub`: the running gear (part 1) is seen from inside and from below, so of it only
    what the rays never leave goes (#479)."""
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromPolygons(geo.v, geo.f, all_triangles=True)
    keep, dirs = [], kit._ao_dirs()
    for i, f in enumerate(geo.f):
        n = paint_mask._face_normal(geo, i)
        p = [geo.v[k] for k in f]
        c = (p[0] + p[1] + p[2]) / 3.0
        area = (p[1] - p[0]).cross(p[2] - p[0]).length / 2
        part = int(round(geo.part[f[0]]))
        gear = hub and part == 1
        if not gear and part == 1 and n.y * (1 if c.y > 0 else -1) < -0.8:
            continue
        if not gear and n.z < -0.9 and area < 0.1 and (part == 1 or c.z > 0.5):
            continue
        rot = n.to_track_quat("Z", "Y").to_matrix()
        spots = [c] + [c.lerp(q, t) for q in p for t in (0.5, 0.96)] + [p[a].lerp(p[(a + 1) % 3], 0.5).lerp(c, 0.04) for a in range(3)]
        if any(bvh.ray_cast(s + n * 0.004, rot @ d, reach)[0] is None for s in spots for d in dirs[::2]):
            keep.append(i)
    for name, per in (("f", 1), ("shader", 1), ("nmode", 1), ("cid", 1), ("uv", 3), ("uv2", 3)):
        old = getattr(geo, name)
        setattr(geo, name, [old[i * per + k] for i in keep for k in range(per)])
    used = sorted({k for f in geo.f for k in f})
    new = {k: i for i, k in enumerate(used)}
    geo.v, geo.part = [geo.v[k] for k in used], [geo.part[k] for k in used]
    geo.f = [tuple(new[k] for k in f) for f in geo.f]


def breaker_plates(g, lod, sh):
    """The number on both sides of the turret and on the glacis' right block, the side's logo on its left block and on the turret's roof."""
    lean = math.radians(16)
    for s in (1, -1):
        tanks.number_plate(g["turret"], (-0.2, s * (1.55 + 0.11 * math.cos(lean)), 2.53 + 0.11 * math.sin(lean)), (0, s * math.cos(lean), math.sin(lean)), 0.42, 2, sh)
        tanks.logo_plate(g["turret"], (-0.98, s * (1.55 + 0.11 * math.cos(lean)), 2.53 + 0.11 * math.sin(lean)), (0, s * math.cos(lean), math.sin(lean)), 0.48, 2, sh)
    a = math.radians(23.6)
    up = (math.sin(a), 0, math.cos(a))
    tanks.number_plate(g["hull"], (2.3 + 0.1 * up[0], -0.64, 1.82 + 0.1 * up[2]), up, 0.46, 0, sh)
    tanks.logo_plate(g["hull"], (2.3 + 0.1 * up[0], 0.64, 1.82 + 0.1 * up[2]), up, 0.6, 0, sh)
    tanks.logo_plate(g["turret"], (0.07, 0.06, 3.12), (0, 0, 1), 0.64, 2, sh, right=(0, -1, 0))


def howitzer_plates(g, lod, sh):
    """The number on both side bins and the right cheek, the side's logo on both doors, the left cheek and the roof."""
    for s in (1, -1):
        tanks.number_plate(g["turret"], (-2.95, s * 1.77, 2.32), (0, s, 0), 0.46, 2, sh)
        tanks.logo_plate(g["turret"], (-1.5, s * 1.555, 2.62), (0, s, 0), 0.56, 2, sh)
    a = math.radians(56.4)
    up = (math.sin(a), 0, math.cos(a))
    tanks.number_plate(g["turret"], (0.04 * up[0], -0.99, 2.82 + 0.04 * up[2]), up, 0.4, 2, sh)
    tanks.logo_plate(g["turret"], (0.04 * up[0], 0.99, 2.82 + 0.04 * up[2]), up, 0.5, 2, sh)
    tanks.logo_plate(g["turret"], (-1.52, 0.0, 3.3), (0, 0, 1), 0.64, 2, sh, right=(0, -1, 0))


def superheavy_plates(g, lod, sh):
    """The number on both sides of the bustle and on the right plate of the front, the side's logo on its left plate, the second skirts and the roof."""
    for s in (1, -1):
        tanks.logo_plate(g["hull"], (-1.32, s * 2.2, 1.3), (0, s, 0), 0.66, 0, sh)
    a = math.radians(16.9)
    n = (math.sin(a), 0, math.cos(a))
    tanks.number_plate(g["hull"], (2.98 + 0.08 * n[0], -1.26, 1.74 + 0.08 * n[2]), n, 0.5, 0, sh)
    tanks.logo_plate(g["hull"], (2.98 + 0.08 * n[0], 1.26, 1.74 + 0.08 * n[2]), n, 0.66, 0, sh)
    for s in (1, -1):
        lean = math.atan2(0.42, 0.55)  # the turret's upper side, at x = -2.2
        c, d = math.cos(lean), math.sin(lean)
        yaw = 0.16
        n = Vector((-yaw * c, s * c, d)).normalized()
        tanks.number_plate(g["turret"], (-2.35, s * 1.52, 2.775), n, 0.46, 2, sh)
    tanks.logo_plate(g["turret"], (-2.3, -0.1, 3.05), (0, 0, 1), 0.7, 2, sh, right=(0, -1, 0))


PLATES = {"breaker": breaker_plates, "howitzer": howitzer_plates, "superheavy": superheavy_plates}

# ---------------------------------------------------------------------------
# The masks' markings (G), functions of the place in the vehicle's frame, as it drives
# ---------------------------------------------------------------------------

# The game darkens the paint by at most a fifth over G 52 to 128, and steeply to near black below 43 (tank_view.js HAZARD_G). These two units carry
# much in the mask, so their seams, bolts and slots use that lower part: about 0.65, 0.5 and 0.3 of the paint.
NONE_G, LINE_G, RIM_G, SLAT_G, BOLT_G, EDGE_G, PALE_G = paint_mask.NONE_G, 34, 33, 27, 31, 190, 255
COARSE = 0.05  # metres a texel: from here (lod2, lod3) bolts and stencils are left out and lines are faint, or they would read as dirt
COARSE_G = {BOLT_G: NONE_G, PALE_G: NONE_G, LINE_G: 84, RIM_G: 70, SLAT_G: 56}


def _rect(u, v, u0, u1, v0, v1, w):
    """True on the outline, `w` wide, of a rectangle."""
    return abs(max(u0 - u, u - u1, v0 - v, v - v1)) < w / 2


def _row(u, v, u0, u1, n, v0, r):
    """True on one of `n` bolt heads of radius `r` in a row along u at v0."""
    if abs(v - v0) > r or not u0 - r <= u <= u1 + r:
        return False
    step = (u1 - u0) / max(1, n - 1)
    k = min(n - 1, max(0, round((u - u0) / step)))
    return math.hypot(u - u0 - k * step, v - v0) < r


def _ring(u, v, rad, n, r):
    """True on one of `n` bolt heads of radius `r` on a circle of radius `rad` round (0, 0)."""
    d = math.hypot(u, v)
    if abs(d - rad) > r:
        return False
    a = math.atan2(v, u) / (2 * math.pi) * n
    k = round(a) * 2 * math.pi / n
    return math.hypot(u - rad * math.cos(k), v - rad * math.sin(k)) < r


def _corners(u, v, hu, hv, r):
    """True on the four bolt heads at (+-hu, +-hv)."""
    return math.hypot(abs(u) - hu, abs(v) - hv) < r


def _stencil(u, v, u0, v0, h, words):
    """True on a line of stencilled text that no one can read: blocks `h` high, the widths of `words` in letters."""
    if not 0.0 <= v - v0 <= h:
        return False
    x, w = u - u0, 0.62 * h
    for n in words:
        if 0.0 <= x < n * w:
            k = int(x / w)
            return (x - k * w) < 0.78 * w and (kit.hash01(k, n, 7) > 0.35 or not 0.3 * h < v - v0 < 0.62 * h)
        x -= (n + 1) * w
    return False


def _tread(x, y, texel):
    """Tread plate: raised diamonds, or with a coarse texel a lighter field."""
    if texel > 0.034:
        return 136 if (math.floor(x / 0.3) + math.floor(y / 0.3)) % 2 else 122
    a, c = (x + y) / 0.11, (x - y) / 0.11
    return EDGE_G if abs(a - round(a)) < 0.2 and abs(c - math.floor(c) - 0.5) < 0.32 else 120


def _breaker_marks(p, n, part, texel):
    x, y, z = p.x, p.y, p.z
    ay, sy = abs(y), 1 if y > 0 else -1
    w, b = max(0.018, 1.05 * texel), max(0.02, 0.85 * texel) if texel > 0.025 else 1.5 * texel
    side, top = abs(n.y) > 0.6, n.z > 0.7
    if part == 0:
        if side and ay > 2.05:  # the skirts: two plates welded, bolted top and bottom, a lifting slot
            c = min((-3.55, -2.13, -0.71, 0.71, 2.13), key=lambda q: abs(x - q))
            u = x - c
            if _row(u, z, -0.5, 0.5, 5, 1.58, b) or _row(u, z, -0.5, 0.5, 5, 1.0, b) or _row(u, z, -0.36, 0.36, 4, 0.66, b):
                return BOLT_G
            if abs(z - 1.1) < w / 2 and abs(u) < 0.62:
                return LINE_G
            if abs(abs(u) - 0.25) < 0.07 and abs(z - 1.42) < 0.025:
                return SLAT_G
            if c == -2.13 and _stencil(u * -sy, z, -0.4, 1.2, 0.11, (3, 5)):
                return PALE_G
            return NONE_G
        if n.x > 0.25 and n.z > 0.6 and x > 1.8:  # the glacis' blocks
            u = (x - 2.34) / 0.916
            for cy, hw in ((1.57, 0.33), (0.64, 0.54)):
                v = ay - cy
                if abs(v) < hw:
                    if _corners(u, v, 0.4, hw - 0.1, b * 1.25) or (hw > 0.4 and _corners(u, v, 0.4, 0.15, b)):
                        return BOLT_G
                    if hw < 0.4 and abs(u) < w / 2:
                        return LINE_G
            return NONE_G
        if n.x < -0.6:  # the rear: its two blocks, the plate behind them
            if x < -4.48:
                if _corners(ay - 0.52, z - 1.56, 0.39, 0.17, b * 1.2):
                    return BOLT_G
                return LINE_G if abs(ay - 0.52) < w / 2 else NONE_G
            return BOLT_G if _row(y, z, -1.8, 1.8, 19, 1.4, b) else NONE_G
        if not top:
            if side and 2.0 < z and abs(z - 2.15) < w / 2:
                return LINE_G  # the bins' lids
            return NONE_G
        d = math.hypot(x - 1.3, y - 1.22)
        if d < 0.4:  # the driver's hatch
            if _ring(x - 1.3, y - 1.22, 0.32, 10, b):
                return BOLT_G
            return RIM_G if 0.26 < d < 0.29 else EDGE_G if d < 0.12 else NONE_G
        if z > 2.18:  # lids
            return LINE_G if abs((x * 2.0) - round(x * 2.0)) < w else NONE_G
        if z > 2.06:
            return BOLT_G if _corners(x + 3.02, ay - 1.78, 0.23, 0.1, b) else NONE_G
        if z > 2.02:  # the frames round the louvres, the fan's rim
            return BOLT_G if _row(x, ay, -3.6, -2.7, 6, 0.12, b) or _row(x, ay, -3.6, -2.7, 6, 1.12, b) else NONE_G
        if ay > 1.6:
            return LINE_G if ay < 1.6 + w else _tread(x, y, texel)
        if abs(x + 2.52) < w / 2 or (x < -2.52 and ay < w / 2) or abs(x - 1.02) < w / 2 or (x > 1.02 and abs(y - 0.72) < w / 2):
            return LINE_G
        if _row(y, x, -1.45, 1.45, 16, -2.44, b) or _row(y, x, -1.4, 0.6, 11, 1.1, b):
            return BOLT_G
        if 1.2 < x < 1.66 and -1.3 < y < 0.6:
            return _tread(x, y, texel)
        return NONE_G
    if part == 2:
        if z > 3.3 and top:  # the sight's roof, the cupola's lid
            return LINE_G if _rect(x, y, 0.08, 0.36, -0.82, -0.5, w) else NONE_G
        if n.z > 0.8 and z > 3.05:  # the roof: weld seams, bolt rings, the hatches
            a, c = math.hypot(x + 0.75, y - 0.62), math.hypot(x + 0.75, y + 0.64)
            if a < 0.4 or c < 0.4:
                d = min(a, c)
                return RIM_G if 0.275 < d < 0.3 else LINE_G if abs(d - 0.18) < w / 2 else NONE_G
            if _ring(x + 0.75, y - 0.62, 0.49, 16, b) or _ring(x + 0.75, y + 0.64, 0.45, 14, b):
                return BOLT_G
            if abs(x - 0.42) < w / 2 or (abs(x + 1.12) < w / 2 and ay < 1.1) or (abs(ay - 0.13) < w / 2 and -1.1 < x < -0.2):
                return LINE_G
            if _ring(x + 1.34, y, 0.28, 10, b):
                return BOLT_G
            return _tread(x, y, texel) if -0.2 < x < 0.36 and 0.34 < y < 0.96 else NONE_G
        if x > 0.6 and ay > 0.9:  # the cheeks
            t = -(x - 0.86) * 0.72 + (ay - 1.26) * 0.69
            return BOLT_G if _corners(t, z - 2.55, 0.21, 0.23, b * 1.2) else LINE_G if abs(t) < w / 2 else NONE_G
        if side and ay > 1.4:  # the side blocks
            for c, hw in ((-0.98, 0.28), (-0.2, 0.46)):
                if abs(x - c) < hw:
                    if _corners(x - c, z - 2.55, hw - 0.09, 0.25, b * 1.2):
                        return BOLT_G
                    if c == -0.98 and _stencil((x - c) * -sy, z, -0.16, 2.62, 0.09, (5,)):
                        return PALE_G
                    if c == -0.98 and abs(z - 2.5) < w / 2:
                        return LINE_G
            return NONE_G
        if n.x < -0.5:
            return LINE_G if abs(z - 2.86) < w / 2 else BOLT_G if _row(y, z, -0.8, 0.8, 10, 2.92, b) else NONE_G
        return LINE_G if abs(z - 2.9) < w / 2 else NONE_G
    if part == 3:  # the mantlet and its collar
        if n.x > 0.6:
            if x > 1.42:
                return BOLT_G if _ring(y, z - 2.68, 0.53, 14, b) else NONE_G
            return BOLT_G if _row(y, z, -0.48, 0.48, 7, 2.93, b) or _row(y, z, -0.48, 0.48, 7, 2.46, b) else NONE_G
        if abs(x - 1.12) < w / 2:
            return LINE_G
        if top and _row(y, x, -0.5, 0.5, 8, 1.2, b):
            return BOLT_G
        return NONE_G
    if part == 7 and x < -3.0:  # the exhausts: a pierced sleeve
        a = math.atan2(ay - 1.42, x + 3.88) / (2 * math.pi) * 12
        return SLAT_G if 2.05 < z < 2.42 and abs(a - round(a)) < 0.22 and (z / 0.11) % 1.0 < 0.6 else NONE_G
    if part == 7 and z > 2.2:  # the barrel
        a = math.atan2(z - 2.68, y) / (2 * math.pi)
        if 1.5 < x < 1.8 and abs(a * 10 - math.floor(a * 10) - 0.5) < 0.13:
            return SLAT_G
        if abs(x - 1.46) < w / 2 or abs(x - 1.86) < w / 2 or abs(x - 2.32) < w / 2 or abs(x - 2.5) < w / 2:
            return LINE_G
        if abs(x - 2.11) < b and abs(a * 16 - round(a * 16)) * 0.185 < b:
            return BOLT_G
        if abs(x - 2.8) < b and abs(a * 12 - round(a * 12)) * 0.26 < b * 1.3:
            return SLAT_G
        return NONE_G
    if part == 7:  # the ram: plates welded side by side, bolted to the cutting edge, scraped bright where it pushes
        if side and ay > 2.28:
            return 44 if ((x + z) / 0.24) % 1.0 < 0.5 else 190
        if n.x > 0.2:
            if ay > 0.2 and (_row(ay, z, 0.36, 2.24, 12, 0.52, b) or _row(ay, z, 0.36, 2.24, 12, 1.47, b)):
                return SLAT_G
            if 0.6 < z < 1.5 and min(abs(ay - 0.86), abs(ay - 1.5)) < w / 2:
                return LINE_G
            if kit.vnoise(Vector((y * 1.6, z * 26.0, 3.0)), 1.0, 611) > 0.7 and z < 1.2:
                return 172
            return NONE_G
        if x < 3.2 and side and _corners(x - 2.4, z - 0.86, 0.3, 0.06, b):
            return BOLT_G
        if 0.6 < z < 1.5 and min(abs(ay - 0.86), abs(ay - 1.5)) < w / 2:
            return LINE_G
    return NONE_G


def _howitzer_marks(p, n, part, texel):
    x, y, z = p.x, p.y, p.z
    ay, sy = abs(y), 1 if y > 0 else -1
    w, b = max(0.018, 1.05 * texel), max(0.02, 0.85 * texel) if texel > 0.025 else 1.5 * texel
    side, top = abs(n.y) > 0.6, n.z > 0.7
    if part == 0:
        if side and ay > 1.66:  # the skirts; the bin's side
            if z > 1.6:
                return LINE_G if abs(z - 1.79) < w / 2 else NONE_G
            c = min((-2.9, -1.32, 0.26), key=lambda q: abs(x - q))
            if abs(x - c) < 0.75:
                if _row(x - c, z, -0.62, 0.62, 6, 1.06, b) or _row(x - c, z, -0.62, 0.62, 6, 1.34, b):
                    return BOLT_G
                if c == -1.32 and _stencil((x - c) * -sy, z, -0.4, 1.14, 0.11, (3, 5)):
                    return PALE_G
            elif x > 1.1 and _row(x, z + 0.24 * (x - 1.1), 1.25, 2.05, 4, 1.34, b):
                return BOLT_G
            return NONE_G
        if n.x < -0.6:  # the rear: a grille under the spade, bolts round the plate
            if ay < 0.62 and 0.86 < z < 1.3:
                return SLAT_G if (z / 0.09) % 1.0 < 0.5 else EDGE_G
            return BOLT_G if _row(y, z, -1.0, 1.0, 11, 1.5, b) or _row(y, z, -1.0, 1.0, 11, 0.7, b) else NONE_G
        if n.x > 0.5:  # the nose
            return BOLT_G if _row(y, z, -1.0, 1.0, 11, 0.98, b) or _row(y, z, -1.0, 1.0, 11, 0.5, b) else NONE_G
        if not top:
            return NONE_G
        if x > 1.1:  # the sloping front deck
            h = z - (1.6 - (x - 1.1) * 0.2245)  # above the deck
            d = math.hypot(x - 1.82, y - 0.62)
            if d < 0.4 and h > 0.02:
                if _ring(x - 1.82, y - 0.62, 0.33, 10, b):
                    return BOLT_G
                return RIM_G if 0.27 < d < 0.3 else EDGE_G if d < 0.12 else NONE_G
            if ay > 1.1:
                return LINE_G if ay < 1.1 + w else _tread(x, y, texel)
            if h > 0.015:
                return BOLT_G if _corners(x - 2.74, y - 0.62, 0.19, 0.29, b) or _row(y, x, -0.96, -0.2, 5, 1.29, b) or _row(y, x, -0.96, -0.2, 5, 3.17, b) else NONE_G
            if abs(x - 2.3) < w / 2 or abs(y - 0.02) < w / 2 or abs(x - 3.32) < w / 2:
                return LINE_G
            if _row(y, x, -1.0, 1.0, 13, 3.42, b) or _row(x, y, 1.3, 3.2, 11, 1.04, b):
                return BOLT_G
            return _tread(x, y, texel) if 2.36 < x < 3.26 and 0.08 < y < 0.24 else NONE_G
        if z > 1.8:
            return LINE_G if abs(x - 1.08) < w / 2 or _rect(x, y, 0.73, 1.43, 1.25, 1.59, w) else NONE_G
        if ay > 1.1:
            return LINE_G if ay < 1.1 + w else _tread(x, y, texel)
        if abs(x - 0.78) < w / 2 or abs(y) < w / 2:
            return LINE_G
        return BOLT_G if _row(y, x, -1.0, 1.0, 13, 0.98, b) else NONE_G
    if part == 2:
        if n.x < -0.6:  # the rear doors and the plate round them
            if z > 1.95 and (abs(ay - 0.6) < 0.4 and _rect(ay, z, 0.22, 0.98, 2.1, 2.9, w)):
                return LINE_G
            if _row(y, z, -1.36, 1.36, 17, 3.1, b) or _row(z, ay, 2.1, 2.95, 6, 1.36, b):
                return BOLT_G
            return PALE_G if _stencil(-y, z, 0.28, 2.66, 0.09, (4, 3)) else NONE_G
        if side:
            if -3.71 < x < -2.19 and 2.0 < z < 2.73 and ay > 1.7:  # the bins
                return LINE_G if abs(z - 2.62) < w / 2 or abs(x + 2.95) < w / 2 else BOLT_G if _corners(x + 2.95, z - 2.36, 0.67, 0.28, b) else NONE_G
            if ay > 1.54 and abs(x + 1.5) < 0.44:  # the doors
                if _rect(x, z, -1.85, -1.15, 1.98, 2.92, w):
                    return LINE_G
                return PALE_G if _stencil(-x * sy, z, 1.28 if sy > 0 else -1.74, 2.1, 0.09, (3, 2)) else NONE_G
            if x > -0.7:  # the cheeks
                if abs(x + 0.62) < w / 2:
                    return LINE_G
                return BOLT_G if _row(x, z, -0.5, 0.1, 4, 1.84, b) or _row(x, z, -0.62, -0.36, 2, 3.14, b) else NONE_G
            if abs(z - 3.04) < w / 2 or abs(z - 1.9) < w / 2 or abs(x + 2.08) < w / 2:
                return LINE_G
            return BOLT_G if _row(x, z, -3.75, -0.9, 20, 3.12, b) or _row(x, z, -3.4, -0.9, 18, 1.82, b) else NONE_G
        if n.x > 0.4 and n.z > 0.2:  # the bolted plates on the cheeks
            u = (z - 2.85) / 0.833
            return BOLT_G if _corners(u, ay - 0.99, 0.39, 0.34, b * 1.2) or _corners(u, ay - 0.99, 0.39, 0.0, b * 1.2) else NONE_G
        if top:  # the roof
            a, c = math.hypot(x + 1.5, y - 0.78), math.hypot(x + 1.6, y + 0.78)
            if a < 0.42 or c < 0.4:
                d = min(a, c)
                return RIM_G if 0.28 < d < 0.305 else LINE_G if abs(d - 0.18) < w / 2 else NONE_G
            if _ring(x + 1.5, y - 0.78, 0.5, 16, b) or _ring(x + 1.6, y + 0.78, 0.46, 14, b):
                return BOLT_G
            if -3.68 < x < -2.72 and ay < 0.76:
                return BOLT_G if _corners(x + 3.2, ay - 0.36, 0.42, 0.3, b) else NONE_G
            if abs(x + 2.2) < w / 2 or abs(x + 2.62) < w / 2 or (abs(x + 0.86) < w / 2 and ay < 1.4):
                return LINE_G
            if _row(x, ay, -3.6, -0.6, 20, 1.38, b) or _row(y, x, -1.25, 1.25, 14, -2.12, b):
                return BOLT_G
            return _tread(x, y, texel) if ay > 0.84 and -3.6 < x < -2.66 else NONE_G
        return NONE_G
    if part == 3:  # the cradle and its collar
        if side and (abs(x - 0.3) < w / 2 or _row(x, z, 0.36, 0.64, 3, 2.62, b) or _row(x, z, 0.36, 0.64, 3, 2.22, b)):
            return BOLT_G
        if abs(x - 1.0) < w / 2:
            return LINE_G
        return BOLT_G if top and _row(y, x, -0.28, 0.28, 5, 0.42, b) else NONE_G
    if part == 7 and x < -3.5:  # the spade: ribs bolted on, scraped bright low down
        if _row(y, z, -1.2, 1.2, 13, 1.48, b) or _row(y, z, -1.2, 1.2, 13, 1.12, b):
            return SLAT_G
        return 170 if kit.vnoise(Vector((y * 1.6, z * 26.0, 3.0)), 1.0, 611) > 0.7 else NONE_G
    if part == 7 and z < 2.12 and ay > 1.2:  # the silencer: a pierced shell
        return SLAT_G if 0.82 < x < 1.52 and (x / 0.09) % 1.0 < 0.5 and (math.atan2(z - 1.72, ay - 1.42) * 2.2) % 1.0 < 0.5 else NONE_G
    if part == 7:  # the barrel
        for c in (0.9, 2.18, 3.94, 4.52):
            if abs(x - c) < w / 2:
                return LINE_G
        if abs(x - 4.23) < b:
            a = math.atan2(z - 2.42, y) / (2 * math.pi) * 12
            return BOLT_G if abs(a - round(a)) * 0.15 < b else NONE_G
        if abs(x - 3.2) < 0.03 or abs(x - 3.1) < 0.03:
            return PALE_G
        if 2.6 < x < 3.0 and side and _stencil(-x * sy, z, 2.64 if sy > 0 else -2.96, 2.38, 0.08, (5,)):
            return PALE_G
    return NONE_G


def _superheavy_marks(p, n, part, texel):
    x, y, z = p.x, p.y, p.z
    ay, sy = abs(y), 1 if y > 0 else -1
    w, b = max(0.018, 1.05 * texel), max(0.02, 0.85 * texel) if texel > 0.025 else 1.5 * texel
    side, top = abs(n.y) > 0.6, n.z > 0.7
    if part == 0:
        if side and ay > 2.1:  # the skirts: blocks bolted on, a seam across, a lifting slot
            c, hw = min(((-3.3, 0.9), (-1.32, 0.94), (0.62, 0.94), (2.4, 0.78)), key=lambda q: abs(x - q[0]))
            u = x - c
            if _row(u, z, -hw + 0.12, hw - 0.12, 7, 1.84, b) and z < 1.94 - max(0.0, x - 1.75) * 0.303 - 0.05:
                return BOLT_G
            if _row(u, z, -hw + 0.12, hw - 0.12, 7, 0.72, b):
                return BOLT_G
            if c != -1.32 and abs(z - 1.3) < w / 2:
                return LINE_G
            if c != -1.32 and abs(u) < w / 2 and z < 1.7:
                return LINE_G
            if c == 0.62 and _stencil(u * -sy, z, -0.75, 1.42, 0.12, (3, 5)):
                return PALE_G
            if abs(abs(u) - 0.45) < 0.08 and abs(z - 1.68) < 0.028 and x < 2.0:
                return SLAT_G
            return NONE_G
        if n.x > 0.2 and n.z > 0.6 and x > 1.8:  # the front's plates
            u = (x - 2.98) / 0.957
            if 0.65 < ay < 1.87:
                v = ay - 1.26
                if _corners(u, v, 0.74, 0.5, b * 1.25) or _corners(u, v, 0.74, 0.0, b * 1.25) or _corners(u, v, 0.0, 0.5, b * 1.25):
                    return BOLT_G
                return LINE_G if _rect(u, v, -0.66, 0.66, -0.42, 0.42, w) else NONE_G
            if ay < 0.57:
                return LINE_G if abs(y) < w / 2 else BOLT_G if _corners(x - 3.26, ay, 0.4, 0.46, b) else NONE_G
            return NONE_G
        if n.x < -0.6:
            return BOLT_G if _row(y, z, -1.9, 1.9, 20, 1.4, b) else NONE_G
        if not top:
            return LINE_G if side and z > 2.0 and abs(z - 2.15) < w / 2 else NONE_G
        d = math.hypot(x - 1.95, y)
        if d < 0.37:  # the driver's hatch
            return BOLT_G if _ring(x - 1.95, y, 0.31, 10, b) else RIM_G if 0.24 < d < 0.27 else NONE_G
        if z > 2.15:  # the bins' lids
            return LINE_G if abs(x + 3.5) < w / 2 else NONE_G
        f = math.hypot(x + 3.72, ay - 0.68)
        if f < 0.52:
            return BOLT_G if _ring(x + 3.72, ay - 0.68, 0.45, 12, b) else NONE_G
        if -3.1 < x < -2.35 and ay < 1.25:  # the louvres in front of the fans
            return LINE_G if ay < w / 2 or ay > 1.25 - w else SLAT_G if (x / 0.1) % 1.0 < 0.45 else EDGE_G
        if ay > 1.62:
            return LINE_G if ay < 1.62 + w else _tread(x, y, texel)
        if abs(x + 2.28) < w / 2 or abs(x - 1.35) < w / 2 or (x < -3.1 and ay < w / 2):
            return LINE_G
        return BOLT_G if _row(y, x, -1.5, 1.5, 16, 1.5, b) or _row(y, x, -1.5, 1.5, 16, -4.18, b) else NONE_G
    if part == 2:
        if z > 3.2 and top:
            return LINE_G if _rect(x, y, -0.56, -0.28, -0.78, -0.46, w) or (abs(math.hypot(x + 1.2, y - 0.66) - 0.2) < w / 2) else NONE_G
        if n.z > 0.8 and z > 3.02:  # the roof: weld seams, hatches, bolts
            a = math.hypot(x + 1.2, y - 0.66)
            if a < 0.62:
                return BOLT_G if _ring(x + 1.2, y - 0.66, 0.54, 16, b) else NONE_G
            if _ring(x + 1.5, y + 0.72, 0.47, 14, b):
                return BOLT_G
            if _rect(x, y, -2.75, -1.95, 0.4, 1.06, w) or abs(x + 0.28) < w / 2 or (abs(x + 2.82) < w / 2 and ay < 1.1):
                return LINE_G
            return _tread(x, y, texel) if -0.2 < x < 0.3 and ay < 0.42 else NONE_G
        if n.x > 0.35 and n.z > 0.2:  # the wedge: bolted plates, a seam between
            return LINE_G if abs(z - 2.62) < w / 2 else BOLT_G if _row(ay, z, 0.6, 1.5, 6, 2.72, b) or _row(ay, z, 0.5, 1.3, 6, 2.95, b) else NONE_G
        if side or ay > 1.2:
            if n.z > 0 and -1.24 < x < 0.0 and ay > 1.5 + (2.79 - z) * 0.72:  # the hung plates
                return BOLT_G if _corners(x + 0.62, z - 2.8, 0.48, 0.15, b * 1.3) else NONE_G
            if n.z > 0 and (abs(x + 1.6) < w / 2 or (x < -1.7 and _row(x, z, -3.2, -1.8, 9, 2.98, b))):
                return LINE_G if abs(x + 1.6) < w / 2 else BOLT_G
            if x < -2.72 and _stencil(-x * sy, z, 2.78 if sy > 0 else -3.2, 2.72, 0.08, (4,)):
                return PALE_G
            return LINE_G if abs(z - 2.32) < w / 2 else NONE_G
        return LINE_G if n.x < -0.5 and abs(z - 2.8) < w / 2 else NONE_G
    if part == 3:  # the gun's shield
        if n.x > 0.5:
            return BOLT_G if _row(y, z, -0.36, 0.36, 5, 2.7, b) or _row(y, z, -0.36, 0.36, 5, 2.27, b) else RIM_G if 0.27 < math.hypot(y, z - 2.48) < 0.3 else NONE_G
        if top:
            return BOLT_G if _row(y, x, -0.36, 0.36, 5, 1.2, b) else LINE_G if abs(x - 1.32) < w / 2 else NONE_G
        return LINE_G if side and abs(x - 1.32) < w / 2 else NONE_G
    if part == 7 and x < -3.0:  # the exhausts: a pierced box
        return SLAT_G if top and (x / 0.07) % 1.0 < 0.5 else NONE_G
    if part == 7 and x > 1.0:  # the barrel
        for c in (2.0, 2.45, 3.7, 4.1, 4.9):
            if abs(x - c) < w / 2:
                return LINE_G
        if abs(x - 3.0) < 0.035 or abs(x - 3.13) < 0.035:
            return PALE_G
        if x > 5.4 and side:
            return SLAT_G if min(abs(x - 5.62), abs(x - 6.1)) < 0.09 and abs(z - 2.48) < 0.12 else NONE_G
    return NONE_G


MARKERS = {"breaker": _breaker_marks, "howitzer": _howitzer_marks, "superheavy": _superheavy_marks}


def _by_texel(marks):
    def sh(p, n, part, texel):
        g = marks(p, n, part, texel)
        return COARSE_G.get(g, g) if texel > COARSE else g
    return sh


for _id, _f in MARKERS.items():
    paint_mask.MARKS["tank_" + _id] = _by_texel(_f)
    paint_mask.WEAR["tank_" + _id] = (0.05, 0.6)


# ---------------------------------------------------------------------------
# One unit
# ---------------------------------------------------------------------------


def aim(c, down):
    """(angle about Y, stretch) of the cylinder `c` when what it moves has turned `down` radians (front down) about c["pivot"]."""
    px, pz = c["pin"][0] - c["pivot"][0], c["pin"][1] - c["pivot"][1]
    x = c["pivot"][0] + px * math.cos(down) + pz * math.sin(down) - c["foot"][0]
    z = c["pivot"][1] - px * math.sin(down) + pz * math.cos(down) - c["foot"][1]
    return -math.atan2(z, x), math.hypot(x, z) / c["length"]


class Unit:
    def __init__(self, ident):
        self.id, self.kind, self.u, self.tones, self._built = ident, "tank_" + ident, UNITS[ident], tones(UNITS[ident]), {}

    def levels(self):
        """The match levels whose Sculta parts are there (lod1 always)."""
        return [1] + [n for n in (2, 3) if os.path.isdir(folder(self.id, n))]

    def has_hub(self):
        return os.path.isdir(folder(self.id, 0))

    def build(self, lod):
        """{node: geo} at level `lod`, as it drives, in the vehicle's frame."""
        out = {}
        for node in self.u["nodes"]:
            g = out[node] = Geo()
            place(g, self.id, node, lod, self.tones)
            cull(g, node, 0.6 if node == "hull" else 0.4, hub=lod == 0)
        print("%s lod%d: %s" % (self.id, lod, ", ".join("%s %d" % (k, len(g.f)) for k, g in out.items())), sum(len(g.f) for g in out.values()), flush=True)
        if lod < 3:
            PLATES[self.id](out, lod, self.tones["army"])
        for node, g in out.items():  # occlusion per mover, so none leaves a dark print on another
            ground = self.u["ground"][node]
            kit.finalize([g], ground, 0.5 if ground is None else 1.2 if node == "hull" else 0.8)
            tanks.unjitter(g, every=True)
            self.unseen(g)
        return out

    def unseen(self, geo):
        """Faces that show no markings get no texels of their own (paint_mask `mask_skip`: plain base paint), so the rest gets more of the mask:
        undersides, the backs of the skirts, what stands behind the tracks, and strips thinner than 9 cm, which would each take six texels (they
        borrow their neighbour's, borrow())."""
        skip, inside = set(), set()
        for i, f in enumerate(geo.f):
            part, n = int(round(geo.part[f[0]])), paint_mask._face_normal(geo, i)
            if geo.nmode[i] == "plate" or part not in (0, 2, 3, 7):
                continue
            a, b, c = (geo.v[k] for k in f)
            m = (a + b + c) / 3
            bore = self.u["bore"]
            if m.x > 0 and part == 7 and math.hypot(m.y, m.z - bore[0]) < bore[1] and (n.x > 0.9 or n.y * m.y + n.z * (m.z - bore[0]) < 0) and m.x < bore[2] - 0.03:
                skip.add(i)  # inside the barrel
                inside.add(i)
                continue
            inward = n.y * m.y < -0.6 * abs(m.y) and abs(m.y) > 1.3 and m.z < 1.95
            behind = abs(n.y) > 0.9 and part == 0 and abs(m.y) < 1.2 and m.z < 1.4
            if n.z < -0.45 or inward or behind or (b - a).cross(c - a).length / max((b - a).length, (c - b).length, (a - c).length) < (0.15 if part == 7 and n.z > 0.5 else 0.09):
                skip.add(i)
        geo.mask_skip, geo.inside = skip, inside

    def borrow(self, geo):
        """The thin painted strips without texels of their own take the paint of the face beside them: on the edge they share the same UV, at their
        far corners the UV of the nearest corner that has one. So camouflage and wear run on over a bevel."""
        todo = [i for i in sorted(geo.mask_skip - geo.inside) if paint_mask._face_normal(geo, i).z >= -0.45]
        at = {}
        for i in range(len(geo.f)):
            if not paint_mask._dead(geo, i) and geo.nmode[i] != "plate":
                for k in range(3):
                    at.setdefault(paint_mask._key(geo.v[geo.f[i][k]]), (geo.uv[3 * i + k], geo.part[geo.f[i][0]]))
        geo.borrowed = set()
        for _ in range(3):
            rest, new = [], {}
            for i in todo:
                part, keys = geo.part[geo.f[i][0]], [paint_mask._key(geo.v[k]) for k in geo.f[i]]
                got = [at[q][0] if q in at and at[q][1] == part else None for q in keys]
                have = [k for k in range(3) if got[k] is not None]
                if not have:
                    rest.append(i)
                    continue
                geo.borrowed.add(i)
                first = min(have)  # one UV for the whole strip triangle: its corners' UVs may lie in different islands
                for k in range(3):
                    geo.uv[3 * i + k] = got[first]
                    new.setdefault(keys[k], (got[first], part))
            for q, v in new.items():
                at.setdefault(q, v)
            todo = rest

    def built(self, lod):
        """build(), once; lod1 to lod3 unwrapped into their regions of one 512 px mask, the hub into the whole of its own."""
        if lod not in self._built:
            if lod == 0:
                jobs = {0: (paint_mask.HUB_REGION, tanks.HUB_MASK_SIZE)}
            else:
                jobs = {n: (r, paint_mask.SIZE) for n, r in enumerate(paint_mask.level_regions(lod3=True), 1) if n in self.levels()}
            for n, (region, size) in jobs.items():
                self._built[n] = self.build(n)
                paint_mask.unwrap(list(self._built[n].values()), region, size, pack=paint_mask.pack_skyline)
                for g in self._built[n].values():
                    self.borrow(g)
        return self._built[lod]

    def bake(self, lods, path, size):
        img, owner = [paint_mask.EMPTY] * (size * size), [None] * (size * size)
        for n in lods:
            geos = list(self.built(n).values())
            for geo in geos:
                dead = next((i for i in range(len(geo.f)) if paint_mask._dead(geo, i) and i not in geo.borrowed), None)
                if dead is not None:
                    u, v = geo.uv[3 * dead]
                    cx, cy = int(round(u * size)), int(round((1.0 - v) * size))
                    for y in range(cy - 2, cy + 2):
                        for x in range(cx - 2, cx + 2):
                            owner[y * size + x] = Vector((1e6, 1e6, 1e6))
            clashes = paint_mask._raster(geos, self.kind, size, img, owner)
            if clashes:
                raise SystemExit("%s: %d mask texels claimed by two faces (lod%d)" % (self.id, clashes, n))
        paint_mask._dilate(img, owner, size, paint_mask.DILATE)
        paint_mask.write_png(path, size, size, img, channels=3)
        os.makedirs(SHOT_DIR, exist_ok=True)
        paint_mask.write_preview(os.path.join(SHOT_DIR, "%s_lod%d_mask_channels.png" % (self.id, lods[0])), img, size)

    def pose(self, o, yaw=0.0, up=0.0, recoil=0.0, ram=0.0, dug_in=0.0, roof=0.0):
        """Pose the objects (check images; in the game <id>_pose.js): angles in degrees, recoil and dug_in (the Heron's lock and spade) 0..1. The
        Bear's roof gun turns by `roof` against the turret, and its whole gun slides back."""
        o["turret"].rotation_euler.z = math.radians(yaw)
        o["gun"].rotation_euler.y = -math.radians(up)
        if self.id == "superheavy":
            nodes = self.u["nodes"]
            o["gun"].location.x = nodes["gun"][1][0] - nodes["turret"][1][0] - self.u["recoil"] * recoil
            o["roof_gun"].rotation_euler.z = math.radians(roof)
            bpy.context.view_layer.update()
            return
        o["barrel"].location.x = -self.u["recoil"] * recoil
        if self.id == "breaker":
            o["blade"].rotation_euler.y = math.radians(ram)
            a, s = aim(self.u["lift"], math.radians(ram))
            o["blade_lift"].rotation_euler.y, o["blade_lift"].scale = a, (s, 1, 1)
        else:
            o["travel_lock"].rotation_euler.y = math.radians(self.u["lock"]) * dug_in
            o["spade"].rotation_euler.y = -math.radians(self.u["spade"]) * dug_in
        bpy.context.view_layer.update()

    def objects(self, lod, colours=None, prefix=""):
        """{node: Blender object} of a level, as it drives, with the node tree."""
        out, nodes = {}, self.u["nodes"]
        for node, g in self.built(lod).items():
            origin = Vector((0, 0, 0)) if node.endswith("lift") else Vector(nodes[node][1])
            out[node] = tanks.make_object_painted(prefix + node, g, origin, colours)
        mz = out["muzzle"] = bpy.data.objects.new(prefix + "muzzle", None)
        bpy.context.scene.collection.objects.link(mz)
        for node, o in out.items():
            parent, at = nodes.get(node, ("gun", self.u["muzzle"]))
            if parent:
                o.parent = out[parent]
                o.location = Vector(at) - Vector(nodes[parent][1])
        self.pose(out)
        return out

    def glb(self, lod):
        return mf.glb(mf.model_name(mf.UNITS, self.id, lod))

    def limit(self, lod):
        return HUB_LIMITS[self.id] if lod == 0 else mf.lod3_limit(mf.UNITS, self.id) if lod == 3 else LIMITS[self.id][lod - 1]

    def verify(self, lods):
        ok = True
        print("\n%-18s %6s %6s  %s" % ("file", "tris", "limit", "meshes"))
        for n in lods:
            info = kit.inspect_glb(self.glb(n))
            problems = []
            if set(info["meshes"]) != set(self.u["nodes"]):
                problems.append("meshes %s" % sorted(info["meshes"]))
            if info["tris"] > self.limit(n):
                problems.append("over the limit")
            if info["materials"] != 1 or info["textures"]:
                problems.append("materials %d, textures %d" % (info["materials"], info["textures"]))
            for name, m in info["meshes"].items():
                if m["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART", "TEXCOORD_0", "TEXCOORD_1"}:
                    problems.append("%s attributes %s" % (name, sorted(m["attrs"])))
                if m["bad_normals"]:
                    problems.append("%s: %d non-unit normals" % (name, m["bad_normals"]))
            print("%-18s %6d %6d  %s%s" % ("%s_lod%d" % (self.id, n), info["tris"], self.limit(n), ", ".join("%s %d" % (k, v["tris"]) for k, v in sorted(info["meshes"].items())),
                                           ("  !! " + "; ".join(problems)) if problems else ""))
            ok = ok and not problems
        print("ALL OK" if ok else "PROBLEMS FOUND")
        return ok

    def buy_picture(self, cam):
        """assets/ui/units/<id>.png, as tanks.render_ui: 160 x 100, transparent, the near model."""
        sc, ground = bpy.context.scene, bpy.data.objects.get("ground")
        sc.render.film_transparent, sc.render.image_settings.color_mode = True, "RGBA"
        if ground is not None:
            ground.hide_render = True
        objs = self.objects(1, ((1.0, 1.0, 1.0),) + tanks.NEUTRAL_SIDE[1:], "u_")
        objs["hull"].rotation_euler.z = math.radians(212)
        for o in objs.values():
            if o.type == "MESH":
                o.data.materials[0] = tanks.mask_material(self.kind, "steel", plates=False)
        bpy.context.view_layer.update()
        kit.frame_camera(cam, list(objs.values()), elevation=30, res=(160, 100), margin=1.04)
        kit.render(mf.buy_picture(mf.UNITS, self.id))
        tanks.remove_tank(list(objs.values()))
        sc.render.film_transparent, sc.render.image_settings.color_mode = False, "RGB"
        if ground is not None:
            ground.hide_render = False

    def save_blend(self, path, lods):
        for i, n in enumerate(lods):
            objs = self.objects(n, tanks.side_colours()[0], "lod%d_" % n)
            objs["hull"].location = (0, i * 9.0, 0)
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))

    def make(self, cam):
        lods = self.levels() + ([0] if self.has_hub() else [])
        self.bake(self.levels(), mf.mask_png(mf.UNITS, self.id, 1), paint_mask.SIZE)
        if self.has_hub():
            self.bake([0], mf.mask_png(mf.UNITS, self.id, 0), tanks.HUB_MASK_SIZE)
        for n in lods:
            objs = self.objects(n)
            kit.export(list(objs.values()), self.glb(n), texcoords=True)
            tanks.remove_tank(list(objs.values()))
        ok = self.verify(lods)
        if kit.RENDER:
            self.buy_picture(cam)
        if "--save-blend" in kit.ARGS:
            self.save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], lods)
        return ok


def main():
    cam = kit.setup_scene()
    ids = [kit.ARGS[kit.ARGS.index("--only") + 1]] if "--only" in kit.ARGS else list(UNITS)
    if not all([Unit(i).make(cam) for i in ids]):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
