"""The Mantis (unit id airdefence, #246): the air defence truck with its trailer, from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/airdefence.py -- \\
        [--no-render] [--hub] [--save-blend shots/blend/airdefence/NN-<step>.blend]

A module of its own beside tanks.py, because its nodes nest deeper than a tank's. Sculta makes the shapes: one file per node and per level,
tools/sculta/units/airdefence/lod<N>/airdefence_<node>.sculta (lod0, lod2 and lod3: airdefence_<node>_lod<N>), in the vehicle's frame, as it
drives (the leg, the foot and the two cylinders at their own origin). This script adds _PART (from the material's name, p<_PART>_<tone>), the
baked occlusion, the number and logo plates, the camouflage and paint mask with their UVs, the node tree and the export. Files as every
unit's (model_files.py): assets/models/units/airdefence/airdefence_lod0.glb (hub) with its 1024 px mask, _lod1.glb (near), _lod2.glb (medium)
and _lod3.glb (far) with one 512 px mask, and assets/ui/units/airdefence.png.

Nodes (NODES: name -> parent, pivot). How they move: src/render/airdefence_pose.js, whose numbers are the twins of those here.
    hull                              the truck
      radar_yaw                       turns about the vertical, all the time while deployed
        radar_mast                    up 78 degrees
          radar                       slides 1.1 m out along the mast
        mast_lift                     the radar's cylinder: turns at its foot and stretches along its own x to the pin on the mast
      trailer                         about the hitch, in a bend
        turret                        the launcher, to the threat
          gun                         the four tubes, up 60 degrees; muzzle: the middle of their mouths
          lift                        its two cylinders, as mast_lift
        leg_fl, leg_fr, leg_rl, leg_rr    75 degrees out; foot_*: 0.93 m down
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
ID, KIND = "airdefence", "tank_airdefence"
PARTS = os.path.join(kit.ROOT, "tools", "sculta", "units", ID)
SHOT_DIR = os.path.join(kit.ROOT, "shots", "tanks")
LIMITS = {"airdefence": (7000, 2800)}  # triangles: lod1, lod2 (the owner, 17 December 2026); lod3: model_files.py LOD3
HUB_LIMITS = {"airdefence": 20000}

# ---- the nodes ----
LEG_X, LEG_Y, LEG_Z = (-2.3, -5.3), 1.5, 1.05  # the legs' hinges: front and rear, left and right
JACK = 1.25  # from a leg's hinge to its jack
NODES = {  # name -> (parent, pivot in the vehicle's frame, folded)
    "hull": (None, (0.0, 0.0, 0.0)),
    "radar_yaw": ("hull", (0.95, 0.0, 1.28)),
    "radar_mast": ("radar_yaw", (1.15, 0.0, 2.28)),
    "radar": ("radar_mast", (1.15, 0.0, 2.28)),
    "mast_lift": ("radar_yaw", (0.55, 0.0, 1.6)),
    "trailer": ("hull", (-1.2, 0.0, 0.9)),
    "turret": ("trailer", (-3.8, 0.0, 1.15)),
    "gun": ("turret", (-5.0, 0.0, 1.65)),
    "lift": ("turret", (-3.05, 0.0, 1.5)),
}
LEGS = {"fl": (LEG_X[0], 1), "fr": (LEG_X[0], -1), "rl": (LEG_X[1], 1), "rr": (LEG_X[1], -1)}
for _n, (_x, _s) in LEGS.items():
    _in = -1 if _x == LEG_X[0] else 1  # folded, a leg points to the middle of the trailer
    NODES["leg_" + _n] = ("trailer", (_x, _s * LEG_Y, LEG_Z))
    NODES["foot_" + _n] = ("leg_" + _n, (_x + _in * JACK, _s * LEG_Y, LEG_Z))
MUZZLE = (-1.9, 0.0, 1.98)

# ---- the pose (twins of src/render/airdefence_pose.js; tests/airdefence_pose.test.js keeps them equal) ----
GUN_UP, MAST_UP, RADAR_OUT, LEG_OUT, FOOT_DOWN = math.radians(60), math.radians(78), 1.1, math.radians(75), 0.93
LIFT = {"foot": (-3.05, 1.5), "pin": (-3.9, 1.72), "pivot": (-5.0, 1.65), "length": 1.85}  # x, z; the pin on the folded cradle; the length drawn
MAST_LIFT = {"foot": (0.55, 1.6), "pin": (0.3, 2.2), "pivot": (1.15, 2.28), "length": 1.53}

WHEELS = [(x, 0.55, 0.55) for x in (4.5, 3.2, 0.7, -0.55)] + [(x, 0.45, 0.45) for x in (-3.3, -4.35)]  # x, height, radius
SPARE = (-0.42, 0.66, 0.5)  # x, y, radius: flat on the deck


def wheel_shader(c):
    """A tyre with dust on its lower half round an olive rim: what lies within 0.63 of the radius and slopes in or out."""
    if c.p.z > 1.25:
        d, dust, flat = math.hypot(c.p.x - SPARE[0], c.p.y - SPARE[1]) / SPARE[2], 0.15, abs(c.fn.z)
    else:
        x, z, r = min(WHEELS, key=lambda w: abs(w[0] - c.p.x))
        d, dust = math.hypot(c.p.x - x, c.p.z - z) / r, 0.45 * (1.0 - kit.smooth(0.1, 0.8, c.p.z))
        flat = abs(c.fn.y)
    back = c.p.z <= 1.25 and c.fn.y * c.p.y < -0.9 * abs(c.p.y)  # the inner side: all rubber (#441)
    tone = hexc("#6d7159") if d < 0.63 and (flat < 0.93 or d < 0.3) and not back else hexc("#34322f")
    return mul3(kit.lerp3(tone, tanks.TRACK_MUD, dust), kit.lerp(0.5, 1.06, kit.smooth(0.08, 0.6, c.ao)))


TONES = {
    "army": paint(grime=0.22), "army2": paint(tone=mul3(tanks.NEUTRAL, 0.9), grime=0.15), "tube": metal(hexc("#84876e"), 0.5), "nut": metal(hexc("#7c806a")), "fit": paint(tone=tanks.NEUTRAL, grime=0.1),
    "wheel": wheel_shader, "deck": paint(tone=mul3(tanks.NEUTRAL, 1.06), grime=0.1, ao_lo=0.72), "steel": metal(tanks.METAL), "galv": metal(hexc("#767a78")),
    "chrome": metal(hexc("#9b9f9e")), "dark": metal(hexc("#1f2122"), 0.7), "glass": glow(tanks.GLASS), "lamp": glow(tanks.LAMP), "rearlamp": glow(tanks.REAR_LAMP),
    "accent": paint(tone=hexc("#e6e6e6"), grime=0.1, ao_lo=0.6), "pale": metal(hexc("#aaa698")), "radar": metal(hexc("#b2b4a5"), 0.95),
}


# ---------------------------------------------------------------------------
# From Sculta to the kit
# ---------------------------------------------------------------------------


def suffix(lod):
    return "" if lod == 1 else "_lod%d" % lod


def place(geo, node, lod, m=None):
    """Add the Sculta part of `node` at level `lod` to `geo`, through the 4 x 4 matrix `m` (it may mirror)."""
    m = m or Matrix.Identity(4)
    flip = m.determinant() < 0
    for mat, pos, tris in tanks.sculta_part("%s_%s%s" % (ID, node, suffix(lod)), os.path.join(PARTS, "lod%d" % lod)):
        part, _, tone = mat.partition("_")
        ids = [geo.vert(m @ p, int(part[1:])) for p in pos]
        for a, b, c in tris:
            if flip:
                b, c = c, b
            if (geo.v[ids[b]] - geo.v[ids[a]]).cross(geo.v[ids[c]] - geo.v[ids[a]]).length > 1e-7:
                geo.tri(ids[a], ids[b], ids[c], TONES[tone], "smooth")  # Sculta splits the vertices along its sharp edges
    return geo


def cull(geo, node, reach=0.4, backs=False):
    """Drop the faces no one ever sees: every ray from several points of the face hits the same node within `reach` (a box's foot in what it
    stands on); the wheels' inner sides (`backs`: only the small faces there, the tyres' own backs stay, #441); the undersides of small parts.
    Sculta's parts are closed, so there are many. Large undersides stay: the shadow pass draws the back faces."""
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromPolygons(geo.v, geo.f, all_triangles=True)
    keep, dirs = [], kit._ao_dirs()
    for i, f in enumerate(geo.f):
        n = paint_mask._face_normal(geo, i)
        p = [geo.v[k] for k in f]
        c = (p[0] + p[1] + p[2]) / 3.0
        area = (p[1] - p[0]).cross(p[2] - p[0]).length / 2
        part = int(round(geo.part[f[0]]))
        if part == 1 and node in ("hull", "trailer") and n.y * (1 if c.y > 0 else -1) < -0.9 and not (backs and area > 0.01):
            continue
        if n.z < -0.9 and area < 0.1 and node != "radar" and c.z > 0.1:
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


def plates(geos, lod):
    """The two-digit number on both doors, the side's logo on the cab's roof unit and on the radar's back."""
    sh = TONES["army"]
    for s in (1, -1):
        tanks.number_plate(geos["hull"], (4.6, s * 1.42, 1.49), (0, s, 0), 0.36, 0, sh)
    tanks.logo_plate(geos["hull"], (4.4, 0.52, 2.965), (0, 0, 1), 0.58, 0, sh, right=(0, -1, 0))
    if lod == 3:  # far: the number and the roof's logo, as the other units' far models
        return
    tanks.logo_plate(geos["radar"], (-0.2, 0.5, 2.315), (0, 0, -1), 0.4, 2, sh, right=(0, -1, 0))


# ---------------------------------------------------------------------------
# The mask's markings (G), functions of the place in the vehicle's frame, folded
# ---------------------------------------------------------------------------

NONE_G, LINE_G, RIM_G, SLAT_G, BOLT_G, EDGE_G, STENCIL_G = (paint_mask.NONE_G, paint_mask.LINE_G, paint_mask.RIM_G, paint_mask.SLAT_G,
                                                            paint_mask.BOLT_G, paint_mask.EDGE_G, paint_mask.STENCIL_G)
PALE_G = 205  # worn white stencil marks


def _rect(u, v, u0, u1, v0, v1, w):
    """True on the outline, `w` wide, of a rectangle."""
    d = max(u0 - u, u - u1, v0 - v, v - v1)
    return abs(d) < w / 2


def _row(u, v, u0, u1, n, v0, r):
    """True on one of `n` bolt heads of radius `r` in a row along u at v0."""
    if abs(v - v0) > r or not u0 - r <= u <= u1 + r:
        return False
    step = (u1 - u0) / max(1, n - 1)
    k = min(n - 1, max(0, round((u - u0) / step)))
    return math.hypot(u - u0 - k * step, v - v0) < r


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


def _marks(p, n, part, texel):
    x, y, z = p.x, p.y, p.z
    w = max(0.018, 1.05 * texel)
    b = max(0.018, 0.8 * texel)
    side, top = abs(n.y) > 0.6, n.z > 0.7
    if part == 7 and x > -1.8:  # the radar's face: the array's cells, with four wider joints
        if n.z > 0.9 and abs(x + 0.2) < 1.02 and 2.62 < z < 2.66:
            pitch = max(0.125, 3.2 * texel)
            u, v = (x + 0.2) / pitch, y / pitch
            if abs(y) < 0.02 + texel / 2 or abs(x + 0.2) < 0.02 + texel / 2:
                return 94
            du, dv = abs(u - math.floor(u) - 0.5), abs(v - math.floor(v) - 0.5)
            if max(du, dv) > 0.5 - 0.5 * texel / pitch - 0.04:
                return 114  # faint: the medium and far face have no cells, and the colour may not jump
            return 158 if kit.hash01(math.floor(u), math.floor(v), 3) > 0.5 else 144
        return NONE_G
    if part == 0 and x > 3.45:  # the cab
        if side and z < 2.74:
            if _rect(x, z, 4.3, 5.3, 1.22, 2.6, w) or (abs(x - 3.6) < w / 2 and z < 1.85) or (abs(z - 1.86) < w / 2 and x < 4.3):
                return LINE_G
            if abs(x - 4.4) < 0.07 and abs(z - 1.8) < 0.022:
                return SLAT_G
            if _row(x, z, 3.68, 4.2, 5, 1.28, b) or _row(x, z, 3.68, 4.2, 5, 1.8, b):
                return BOLT_G
            if _stencil(x if y < 0 else -x, z, 3.7 if y < 0 else -4.2, 1.5, 0.1, (4, 3)):
                return PALE_G
        elif top and z > 2.72:
            if abs(y) < w / 2 or abs(x - 4.92) < w / 2 or _row(y, x, -1.05, 1.05, 12, 3.66, b):
                return LINE_G
            if 2.85 < z and _rect(x, y, 4.08, 4.72, 0.18, 0.86, w):
                return LINE_G
        elif n.x > 0.6:
            if abs(z - 1.83) < w / 2 or _rect(y, z, -0.86, 0.86, 1.2, 1.8, w) or _row(y, z, -1.2, 1.2, 9, 1.21, b):
                return LINE_G
            if z < 1.1 and _rect(y, z, -0.3, 0.3, 0.92, 1.02, w):
                return EDGE_G
        elif n.x < -0.6 and (_rect(y, z, -0.9, 0.9, 1.3, 2.5, w)):
            return LINE_G
    elif part == 0 and x > 1.6 and z > 1.1:  # the generator
        if side:
            if any(_rect(x, z, c - 0.36, c + 0.36, 1.56, 2.29, w) for c in (2.12, 2.88)) or abs(x - 2.5) < w / 2:
                return LINE_G
            if _row(x, z, 1.75, 3.25, 11, 1.42, b) or _row(x, z, 1.75, 3.25, 11, 1.2, b):
                return BOLT_G
            if any(abs(x - c) < 0.02 and abs(z - 1.92) < 0.06 for c in (2.46, 2.54)):
                return SLAT_G
        elif top:
            if abs(y) < w / 2 or _rect(x, y, 1.78, 3.22, -1.2, 1.2, w):
                return LINE_G
            if _row(x, abs(y), 1.85, 3.15, 9, 1.14, b):
                return BOLT_G
        elif n.x < -0.6:
            if _rect(y, z, -1.05, -0.1, 1.35, 2.3, w) or _rect(y, z, 0.1, 1.05, 1.35, 2.3, w):
                return LINE_G
            if _rect(y, z, 0.3, 0.85, 1.75, 2.1, w) or (0.3 < y < 0.85 and 1.75 < z < 2.1 and (z / 0.07) % 1.0 < 0.5):
                return SLAT_G
            if _stencil(-y, z, 0.2, 2.0, 0.1, (3, 5)):
                return PALE_G
    elif part == 0 and x > 1.3 and z < 1.1:  # the fuel tank and the tool box
        if side and y < 0 and _rect(x, z, 1.46, 2.44, 0.52, 0.76, w):
            return LINE_G
        if side and y > 0 and _stencil(-x, z, -2.12, 0.74, 0.1, (6,)):
            return PALE_G
    elif part == 0 and x > -1.3:  # the rear deck: tread plate, and the cabinet
        if x < 0.06 and y < -0.28 and 1.3 < z < 2.03:
            if (n.x > 0.6 or n.x < -0.6) and (_rect(y, z, -1.12, -0.36, 1.34, 1.94, w) or abs(y + 0.74) < w / 2):
                return LINE_G
            if side and _rect(x, z, -0.6, -0.04, 1.34, 1.94, w):
                return LINE_G
            return NONE_G
        if top and z < 1.33:
            return _tread(x, y, texel)
    elif part == 0:  # the trailer
        if top and abs(z - 1.1) < 0.02:
            if abs(x + 3.8) < w / 2 or abs(abs(y) - 1.02) < w / 2:
                return LINE_G
            return _tread(x, y, texel)
        if side and z > 0.95 and _row(x, z, -5.4, -2.3, 21, 1.08, b):
            return BOLT_G
        if side and z < 0.95 and (_rect(x, z, -2.67, -2.33, 0.64, 0.92, w) or _rect(x, z, -5.37, -5.03, 0.64, 0.92, w)):
            return LINE_G
        if n.x < -0.6 and z > 0.95:  # the rear edge: slanted warning stripes
            return 60 if ((y + z) / 0.16) % 1.0 < 0.5 else 190
    elif part == 2 and x > -2.0:  # the radar: its back, its frame
        if n.z < -0.6 and z > 2.47:
            if abs(y) < w / 2 or _row(x, abs(y), -1.1, 0.7, 12, 1.2, b) or _row(x, abs(y), -1.1, 0.7, 12, 0.86, b):
                return LINE_G
        if n.z < -0.6 and z < 2.35 and y < 0 and abs(x + 0.2) < 0.24 and 0.36 < -y < 0.64:
            return SLAT_G if (x / 0.07) % 1.0 < 0.5 else EDGE_G
        if n.z > 0.9 and z > 2.67:
            if _row(x, abs(y), -1.2, 0.8, 13, 1.3, b) or _row(y, abs(x + 0.2), -1.2, 1.2, 15, 1.05, b):
                return BOLT_G
        if side and z > 2.5 and _row(x, z, -1.1, 0.7, 10, 2.55, b):
            return BOLT_G
    elif part == 2:  # the launcher's platform
        if top and z < 1.48:
            return _tread(x, y, texel)
        if side and _row(x, z, -5.0, -3.2, 12, 1.4, b):
            return BOLT_G
    elif part == 3:  # the tubes' clamps and beams
        if abs(x + 2.7) < 0.1 or abs(x + 4.4) < 0.1:
            if z > 2.28 and _row(y, x, -1.15, 1.15, 12, -2.7 if x > -3.5 else -4.4, b):
                return BOLT_G
            if abs(n.y) > 0.6 and abs(z - 1.97) < w / 2:
                return SLAT_G
    elif part == 7:  # the tubes, in their own pale olive
        for c in (-5.2, -3.95, -3.55, -2.35):
            if abs(x - c) < w / 2:
                return LINE_G
        if z > 2.1 and any(abs(y - c) < 0.16 for c in (-0.99, -0.33, 0.33, 0.99)):  # along each tube's top: a white line and text
            c = min((-0.99, -0.33, 0.33, 0.99), key=lambda q: abs(y - q))
            if _stencil(x, y - c, -3.4, -0.05, 0.1, (2, 4)):
                return PALE_G
            if abs(x + 2.22) < 0.035:
                return PALE_G
            if abs(y - c) < 0.012 + texel / 4 and (-5.1 < x < -4.55 or -4.2 < x < -4.0):
                return LINE_G
        if abs(n.y) > 0.75 and _stencil(x if y < 0 else -x, z, -3.4 if y < 0 else 2.5, 1.95, 0.13, (3, 4)):
            return PALE_G
    return NONE_G


def _tread(x, y, texel):
    """Tread plate: raised diamonds, or with a coarse texel a lighter field."""
    if texel > 0.034:
        return 136 if (math.floor(x / 0.3) + math.floor(y / 0.3)) % 2 else 122
    a, c = (x + y) / 0.11, (x - y) / 0.11
    return EDGE_G if abs(a - round(a)) < 0.2 and abs(c - math.floor(c) - 0.5) < 0.32 else 120


paint_mask.MARKS[KIND] = _marks
paint_mask.WEAR[KIND] = (0.055, 0.6)


# ---------------------------------------------------------------------------
# Building a level
# ---------------------------------------------------------------------------


def levels():
    """The match levels whose Sculta parts are there (lod1 always)."""
    return [1] + [n for n in (2, 3) if os.path.isdir(os.path.join(PARTS, "lod%d" % n))]


def has_hub():
    return os.path.isdir(os.path.join(PARTS, "lod0"))


_BUILT = {}


def build(lod):
    """{node: geo} at level `lod`: in the vehicle's frame, folded; the two cylinders along +X from their own origin."""
    out = {}
    for node in NODES:
        _, pivot = NODES[node]
        g = Geo()
        kind, _, corner = node.partition("_")
        if kind in ("leg", "foot"):
            x, s = LEGS[corner]
            m = Matrix.Translation(Vector(pivot)) @ Matrix.Diagonal((-1 if x == LEG_X[0] else 1, s, 1, 1))
            place(g, kind, lod, m)
        else:
            place(g, node, lod)
        cull(g, node, backs=lod == 0)
        out[node] = g
    plates(out, lod)
    # occlusion per mover, so none leaves a dark print on another: only what always stays together is shaded together
    for names, ground in ((["hull"], 0.0), (["trailer"], 0.0), (["turret"], 1.09), (["radar_yaw"], 1.27)):
        kit.finalize([out[n] for n in names], ground, 1.2 if ground == 0.0 else 0.8)
    for n, g in out.items():
        if n not in ("hull", "trailer", "turret", "radar_yaw"):
            kit.finalize([g], None, 0.5)
        tanks.unjitter(g, every=True)
    return out


def unseen(geo, lod):
    """Give the painted faces that show no markings no texels of their own (paint_mask `mask_skip`: plain base paint), so the rest gets more of
    the mask: undersides (but not the radar's back), what lies deep in the shade, and thin strips (near: under 4.5 cm: window frames, edges), which would each take six texels."""
    skip = set()
    for i, f in enumerate(geo.f):
        part, n = int(round(geo.part[f[0]])), paint_mask._face_normal(geo, i)
        if geo.nmode[i] == "plate" or part not in (0, 2, 3, 7):
            continue
        a, b, c = (geo.v[k] for k in f)
        thin = (b - a).cross(c - a).length / max((b - a).length, (c - b).length, (a - c).length) < {0: 0.02, 1: 0.045, 2: 0.17, 3: 0.3}[lod]
        dim = sum(sum(geo.colours[3 * i + k]) for k in range(3)) / 9.0 < 0.56 and part != 7  # deep in the occlusion: between the wheels, behind the cab
        if thin or dim or (part != 2 and n.z < -0.45):
            skip.add(i)
    geo.mask_skip = skip


def built(lod):
    """build(), once; lod1, lod2 and lod3 unwrapped into their regions of one 512 px mask, the hub into the whole of its own."""
    if lod not in _BUILT:
        if lod == 0:
            jobs = {0: (paint_mask.HUB_REGION, tanks.HUB_MASK_SIZE, paint_mask.pack_skyline)}
        else:
            jobs = {n: (r, paint_mask.SIZE, paint_mask.pack_skyline) for n, r in enumerate(paint_mask.level_regions(lod3=True), 1) if n in levels()}
        for n, (region, size, pack) in jobs.items():
            b = _BUILT[n] = build(n)
            for g in b.values():
                unseen(g, n)
            paint_mask.unwrap(list(b.values()), region, size, pack=pack)
    return _BUILT[lod]


def bake(lods, path, size, kind=KIND, geos_of=None):
    """One mask PNG of `size` px for the levels `lods`, each already unwrapped into its own region (`geos_of(lod)`: its geos; repair_bay.py uses it too)."""
    geos_of = geos_of or (lambda n: list(built(n).values()))
    img, owner = [paint_mask.EMPTY] * (size * size), [None] * (size * size)
    for n in lods:
        geos = geos_of(n)
        for geo in geos:
            dead = next((i for i in range(len(geo.f)) if paint_mask._dead(geo, i)), None)
            if dead is not None:
                u, v = geo.uv[3 * dead]
                cx, cy = int(round(u * size)), int(round((1.0 - v) * size))
                for y in range(cy - 2, cy + 2):
                    for x in range(cx - 2, cx + 2):
                        owner[y * size + x] = Vector((1e6, 1e6, 1e6))
        clashes = paint_mask._raster(geos, kind, size, img, owner)
        if clashes:
            raise SystemExit("%s: %d mask texels claimed by two faces (lod%d)" % (kind, clashes, n))
    paint_mask._dilate(img, owner, size, paint_mask.DILATE)
    paint_mask.write_png(path, size, size, img, channels=3)
    os.makedirs(SHOT_DIR, exist_ok=True)
    paint_mask.write_preview(os.path.join(SHOT_DIR, "%s_lod%d_mask_channels.png" % (kind.replace("tank_", ""), lods[0])), img, size)


def aim(c, up):
    """(angle about Y, stretch) of a cylinder `c` (LIFT, MAST_LIFT) when what it lifts stands `up` radians: from its foot to its pin."""
    px, pz = c["pin"][0] - c["pivot"][0], c["pin"][1] - c["pivot"][1]
    sx, sz = (math.cos(up), math.sin(up)) if c is LIFT else (math.cos(up), -math.sin(up))  # the tubes' front goes up, the mast's rear
    x, z = c["pivot"][0] + px * sx - pz * sz - c["foot"][0], c["pivot"][1] + px * sz + pz * sx - c["foot"][1]
    return -math.atan2(z, x), math.hypot(x, z) / c["length"]


def pose(objs, unfold=0.0, yaw=0.0, radar=0.0, bend=0.0):
    """Pose the objects (check images; in the game airdefence_pose.js): all parts `unfold` 0..1 at once, angles in radians."""
    o = {k: v for k, v in objs.items()}

    def turn(n, axis, a):
        if n in o:
            o[n].rotation_euler = [a if k == axis else 0.0 for k in range(3)]

    turn("trailer", 2, bend)
    turn("turret", 2, yaw)
    turn("gun", 1, -GUN_UP * unfold)
    turn("radar_yaw", 2, radar)
    turn("radar_mast", 1, MAST_UP * unfold)
    o["radar"].location.x = -RADAR_OUT * unfold
    for n, c, up in (("lift", LIFT, GUN_UP), ("mast_lift", MAST_LIFT, MAST_UP)):
        a, s = aim(c, up * unfold)
        turn(n, 1, a)
        o[n].scale = (s, 1, 1)
    for n, (x, s) in LEGS.items():
        turn("leg_" + n, 2, (-1 if x == LEG_X[0] else 1) * s * LEG_OUT * unfold)
        if "foot_" + n in o:
            o["foot_" + n].location.z = -FOOT_DOWN * unfold
    bpy.context.view_layer.update()


def objects(lod, colours=None, prefix=""):
    """{node: Blender object} of a level, folded, with the node tree."""
    out = {}
    for node, g in built(lod).items():
        origin = Vector((0, 0, 0)) if node.endswith("lift") else Vector(NODES[node][1])
        out[node] = tanks.make_object_painted(prefix + node, g, origin, colours)
    mz = out["muzzle"] = bpy.data.objects.new(prefix + "muzzle", None)
    bpy.context.scene.collection.objects.link(mz)
    for node, o in out.items():
        parent, at = NODES.get(node, ("gun", MUZZLE))
        if parent:
            o.parent = out[parent]
            o.location = Vector(at) - Vector(NODES[parent][1])
    pose(out)
    return out


def remove(objs):
    tanks.remove_tank(list(objs.values()))


def glb(lod):
    return mf.glb(mf.model_name(mf.UNITS, ID, lod))


def limit(lod):
    return HUB_LIMITS[ID] if lod == 0 else mf.lod3_limit(mf.UNITS, ID) if lod == 3 else LIMITS[ID][lod - 1]


def verify(lods):
    ok = True
    print("\n%-18s %6s %6s  %s" % ("file", "tris", "limit", "meshes"))
    for n in lods:
        info = kit.inspect_glb(glb(n))
        problems = []
        if set(info["meshes"]) != set(NODES):
            problems.append("meshes %s" % sorted(info["meshes"]))
        if info["tris"] > limit(n):
            problems.append("over the limit")
        if info["materials"] != 1 or info["textures"]:
            problems.append("materials %d, textures %d" % (info["materials"], info["textures"]))
        for name, m in info["meshes"].items():
            if m["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART", "TEXCOORD_0", "TEXCOORD_1"}:
                problems.append("%s attributes %s" % (name, sorted(m["attrs"])))
            if m["bad_normals"]:
                problems.append("%s: %d non-unit normals" % (name, m["bad_normals"]))
        print("%-18s %6d %6d  %s%s" % ("%s_lod%d" % (ID, n), info["tris"], limit(n), ", ".join("%s %d" % (k, v["tris"]) for k, v in sorted(info["meshes"].items())),
                                       ("  !! " + "; ".join(problems)) if problems else ""))
        ok = ok and not problems
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


def buy_picture(cam):
    """assets/ui/units/airdefence.png, as tanks.render_ui: 160 x 100, transparent, the near model, deployed (so the radar and the tubes show)."""
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    sc.render.film_transparent, sc.render.image_settings.color_mode = True, "RGBA"
    if ground is not None:
        ground.hide_render = True
    objs = objects(1, ((1.0, 1.0, 1.0),) + tanks.NEUTRAL_SIDE[1:], "u_")
    pose(objs, 1.0)
    objs["hull"].rotation_euler.z = math.radians(212)
    for o in objs.values():
        if o.type == "MESH":
            o.data.materials[0] = tanks.mask_material(KIND, "steel", plates=False)
    bpy.context.view_layer.update()
    kit.frame_camera(cam, list(objs.values()), elevation=30, res=(160, 100), margin=1.04)
    kit.render(mf.buy_picture(mf.UNITS, ID))
    remove(objs)
    sc.render.film_transparent, sc.render.image_settings.color_mode = False, "RGB"
    if ground is not None:
        ground.hide_render = False


def save_blend(path, lods):
    for i, n in enumerate(lods):
        for k, unfold in enumerate((0.0, 1.0)):
            objs = objects(n, tanks.side_colours()[0], "lod%d_%d_" % (n, k))
            pose(objs, unfold)
            objs["hull"].location = (k * 14.0, i * 9.0, 0)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))


def main():
    cam = kit.setup_scene()
    lods = levels() + ([0] if has_hub() else [])
    if "--hub" in kit.ARGS:  # only the hub model: the match models stay as they are
        lods = [0]
    else:
        bake(levels(), mf.mask_png(mf.UNITS, ID, 1), paint_mask.SIZE)
    if 0 in lods:
        bake([0], mf.mask_png(mf.UNITS, ID, 0), tanks.HUB_MASK_SIZE)
    for n in lods:
        objs = objects(n)
        kit.export(list(objs.values()), glb(n), texcoords=True)
        remove(objs)
    ok = verify(lods)
    if kit.RENDER:
        buy_picture(cam)
    if "--save-blend" in kit.ARGS:
        save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], lods)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
