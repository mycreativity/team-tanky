"""The Bat (unit id jammer, #264): the blackout truck, from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/jammer.py -- \\
        [--no-render] [--sweep] [--save-blend shots/blend/jammer/NN-<step>.blend]

A module of its own beside tanks.py (the pattern of atgm.py and airdefence.py): its two masts fold. Sculta makes the shapes, one file per node and per
level, tools/sculta/units/jammer/lod<N>/jammer_<part>.sculta (lod2 and lod3: jammer_<part>_lod<N>), in the vehicle's frame as it drives (both masts
lying forward on the roof, the paddles flat over the cab). The left mast's parts are modelled once; the right ones are their mirror through y = 0.
This script adds _PART (from the material's name, p<_PART>_<tone>), the baked occlusion, the number and logo plates, the camouflage and paint
mask with their UVs, the node tree and the export. Files as every unit's (model_files.py): assets/models/units/jammer/jammer_lod1.glb (near),
_lod2.glb (medium) and _lod3.glb (far) with one 512 px mask, and assets/ui/units/jammer.png. The hub model (lod0) is a follow-up of its own.
--sweep checks that no mast passes through the body, the other mast or its own hinge over its whole travel (every mix of rise and lean).

Nodes, equal in every level (NODES: name -> parent, pivot). Pivots in the kit's frame (x forward, y left, z up) and in the GLB's (x forward,
y up, z right: the GLB's (x, y, z) is the kit's (x, z, -y)):
    hull                    the truck                                       kit (0, 0, 0)               GLB (0, 0, 0)
      turret                a roof vent; never turns (the Bat is unarmed)   kit (-1.9, 0, 3.5)          GLB (-1.9, 3.5, 0)
        gun                 the GPS aerial on it; never moves               kit (-1.9, 0, 3.72)         GLB (-1.9, 3.72, 0)
          muzzle            an empty at its top (no mesh)                   kit (-1.9, 0, 3.9)          GLB (-1.9, 3.9, 0)
      splay_l               the left lean hinge                             kit (-3.2, 0.8, 3.8)        GLB (-3.2, 3.8, -0.8)
        mast_l              the left mast with its paddle                   kit (-3.2, 0.8, 3.8)        GLB (-3.2, 3.8, -0.8)
          coil_l            the coil ring, pivot at its centre (the glow)   kit (1.45, 0.8, 3.94)       GLB (1.45, 3.94, -0.8)
      splay_r, mast_r, coil_r   the same with y (kit) or z (GLB) negated:   kit y -0.8                  GLB z +0.8

How they move (rotations of the nodes in their parents' frames, from the driving pose, which is the model's rest):
    mast_l, mast_r          about the cross axis: kit Y by -MAST_UP (-82 degrees), GLB z by +82 degrees ("+ about z lifts the front").
                            0 lying forward on the roof, 82 degrees standing up (8 degrees short of vertical, the paddle a little forward).
    splay_l                 about the long axis X (the same in both frames) by -SPLAY (-25 degrees): the standing mast leans out to the left.
    splay_r                 about X by +SPLAY (+25 degrees): out to the right.
    coil_l, coil_r          do not move in their mast.
Ready (--sweep measures it): the paddles' tops 10.6 m high and 8.75 m apart at their outer edges, as the design page asks (it said 15 degrees;
with the approved block-out's masts 15 gave only 6.6 m, so the lean is 25). Driving: 4.3 m high (4.16 m to the masts' tops), 3.1 m wide.
The order: STEPS (rise first, the lean starting halfway) is what the kit's pictures use; --sweep shows any mix is clear.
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
ID, KIND = "jammer", "tank_jammer"
PARTS = os.path.join(kit.ROOT, "tools", "sculta", "units", ID)
SHOT_DIR = os.path.join(kit.ROOT, "shots", "tanks")
LIMITS = {"jammer": (4500, 1800)}  # triangles: lod1, lod2 (#264); lod3: model_files.py LOD3

# ---- the nodes ----
HINGE = (-3.2, 0.8, 3.8)  # the left mast's foot: lean (X) and rise (Y) hinges cross here
COIL = (1.45, 0.8, 3.94)  # the left coil ring's centre
NODES = {  # name -> (parent, pivot in the vehicle's frame, folded)
    "hull": (None, (0.0, 0.0, 0.0)),
    "turret": ("hull", (-1.9, 0.0, 3.5)),
    "gun": ("turret", (-1.9, 0.0, 3.72)),
    "splay_l": ("hull", HINGE),
    "mast_l": ("splay_l", HINGE),
    "coil_l": ("mast_l", COIL),
    "splay_r": ("hull", (HINGE[0], -HINGE[1], HINGE[2])),
    "mast_r": ("splay_r", (HINGE[0], -HINGE[1], HINGE[2])),
    "coil_r": ("mast_r", (COIL[0], -COIL[1], COIL[2])),
}
MUZZLE = (-1.9, 0.0, 3.9)
SOURCE = {n: (n[:-2] if n.endswith(("_l", "_r")) else n, n.endswith("_r")) for n in NODES}  # node -> (Sculta part, mirrored)
MOVERS = {"splay_l", "mast_l", "coil_l", "splay_r", "mast_r", "coil_r"}

# ---- the pose ----
MAST_UP = math.radians(82)
SPLAY = math.radians(25)  # 15 in the design page; 25 reaches its ~8.7 m across the paddles (the orchestrator, #264)
STEPS = {"mast": (0.0, 0.75), "splay": (0.35, 1.0)}  # shares of `unfold`

WHEELS = [(x, 0.55, 0.55) for x in (2.75, -1.5, -2.85)]  # x, height, radius


def wheel_shader(c):
    """A tyre with dust on its lower half round an olive rim: what lies within 0.62 of the radius and slopes in or out."""
    x, z, r = min(WHEELS, key=lambda w: abs(w[0] - c.p.x))
    d, dust = math.hypot(c.p.x - x, c.p.z - z) / r, 0.45 * (1.0 - kit.smooth(0.1, 0.8, c.p.z))
    flat = abs(c.fn.y)
    tone = hexc("#6d7159") if d < 0.62 and (flat < 0.93 or d < 0.3) else hexc("#34322f")
    return mul3(kit.lerp3(tone, tanks.TRACK_MUD, dust), kit.lerp(0.5, 1.06, kit.smooth(0.08, 0.6, c.ao)))


TONES = {
    "army": paint(grime=0.22), "army2": paint(tone=mul3(tanks.NEUTRAL, 0.9), grime=0.15), "fit": paint(tone=tanks.NEUTRAL, grime=0.1),
    "wheel": wheel_shader, "steel": metal(tanks.METAL), "dark": metal(hexc("#1f2122"), 0.7), "coil": metal(hexc("#4f3626"), 0.5),
    "glass": glow(tanks.GLASS), "lamp": glow(tanks.LAMP), "rearlamp": glow(tanks.REAR_LAMP),
    "accent": paint(tone=hexc("#e6e6e6"), grime=0.1, ao_lo=0.6),
}

def upright(tone, ao_lo=0.45):
    """Paint for the masts: as tanks.paint without the darker undersides and the grime low down: standing, a folded mast's underside faces
    forward, and it is always high up."""
    def sh(c):
        return mul3(tone, kit.lerp(ao_lo, 1.04, kit.smooth(0.08, 0.6, c.ao)))
    return sh


def upright_metal(tone, ao_lo=0.5):
    def sh(c):
        return mul3(tone, kit.lerp(ao_lo, 1.06, kit.smooth(0.08, 0.6, c.ao)))
    return sh


MOVER_TONES = dict(TONES, army=upright(tanks.NEUTRAL), army2=upright(mul3(tanks.NEUTRAL, 0.9)), accent=upright(hexc("#e6e6e6"), 0.6),
                   steel=upright_metal(tanks.METAL), dark=upright_metal(hexc("#1f2122"), 0.7), coil=upright_metal(hexc("#4f3626")))

# camouflage in bands as the Mantis and the Viper. The seed: candidates from a search over seeds 1-200 (area-weighted zone shares on the painted
# faces that get texels, all three levels, near the bands' 45 / 35 / 20 %), then measured by tests/tanks_kit.test.js: 14 gives 47 / 33 / 21 %
# near, 44 / 36 / 21 medium and 45 / 30 / 25 far (the Mantis' 71 left the medium model's third tone on 6 %). Registered here, not in
# paint_mask.CAMO, so the Viper's and the Kestrel's branches merge round it.
paint_mask.CAMO[KIND] = {"style": "bands", "cell": 1.9, "stretch": 1.9, "warp": 0.1, "share": (0.45, 0.35), "seed": 14, "turn": (0.55, 0.2, -0.12)}
assert KIND in tanks.CAMO_KINDS  # set in tanks.CAMO_KINDS itself (tools/check_unit.mjs reads it); src/ui/sides.js CAMO_KINDS must list 'jammer' too


# ---------------------------------------------------------------------------
# From Sculta to the kit
# ---------------------------------------------------------------------------


def suffix(lod):
    return "" if lod == 1 else "_lod%d" % lod


MIRROR = Matrix.Diagonal((1.0, -1.0, 1.0, 1.0))


def place(geo, node, lod):
    """Add the Sculta part of `node` at level `lod` to `geo` (the right side's: the left one's mirror)."""
    part_name, mirrored = SOURCE[node]
    m = MIRROR if mirrored else Matrix.Identity(4)
    for mat, pos, tris in tanks.sculta_part("%s_%s%s" % (ID, part_name, suffix(lod)), os.path.join(PARTS, "lod%d" % lod)):
        part, _, tone = mat.partition("_")
        ids = [geo.vert(m @ p, int(part[1:])) for p in pos]
        for a, b, c in tris:
            if mirrored:
                b, c = c, b
            if (geo.v[ids[b]] - geo.v[ids[a]]).cross(geo.v[ids[c]] - geo.v[ids[a]]).length > 1e-7:
                geo.tri(ids[a], ids[b], ids[c], (MOVER_TONES if node in MOVERS else TONES)[tone], "smooth")  # Sculta splits the vertices along its sharp edges
    return geo


def cull(geo, node, reach=0.4):
    """Drop the faces no one ever sees: every ray from several points of the face hits the same node within `reach` (a box's foot in what it
    stands on); the wheels' inner sides; the undersides of small parts of the body (not of the masts: standing, their undersides face forward)."""
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromPolygons(geo.v, geo.f, all_triangles=True)
    keep, dirs = [], kit._ao_dirs()
    for i, f in enumerate(geo.f):
        n = paint_mask._face_normal(geo, i)
        p = [geo.v[k] for k in f]
        c = (p[0] + p[1] + p[2]) / 3.0
        area = (p[1] - p[0]).cross(p[2] - p[0]).length / 2
        part = int(round(geo.part[f[0]]))
        if part == 1 and node == "hull" and n.y * (1 if c.y > 0 else -1) < -0.9:
            continue
        if node not in MOVERS and n.z < -0.9 and area < 0.1 and c.z > 0.1:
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


PLATE_AT = (0.75, 1.252, 2.95)  # the number on both sides of the shelter, high up at the front
LOGO_AT = (-0.55, 0.0, 3.502)  # the side's logo on the shelter's roof between the masts


def plates(geos, lod):
    sh = TONES["army"]
    for s in (1, -1):
        tanks.number_plate(geos["hull"], (PLATE_AT[0], s * PLATE_AT[1], PLATE_AT[2]), (0, s, 0), 0.3, 0, sh)
    tanks.logo_plate(geos["hull"], LOGO_AT, (0, 0, 1), 0.5, 0, TONES["army2"], right=(0, -1, 0))


# ---------------------------------------------------------------------------
# The mask's markings (G), functions of the place in the vehicle's frame, folded
# ---------------------------------------------------------------------------

NONE_G, LINE_G, RIM_G, SLAT_G, BOLT_G, EDGE_G, STENCIL_G = (paint_mask.NONE_G, paint_mask.LINE_G, paint_mask.RIM_G, paint_mask.SLAT_G,
                                                            paint_mask.BOLT_G, paint_mask.EDGE_G, paint_mask.STENCIL_G)
PALE_G = 205  # worn white stencil marks
ELEMENTS = [(2.05, 0.72), (2.3, 0.82), (2.55, 0.92), (2.8, 1.02), (3.05, 1.12), (3.3, 1.22), (3.55, 1.3), (3.8, 1.36)]  # the paddle's elements: x, length
PADDLE = [(1.7, 0.45), (3.75, 0.05), (4.0, 0.05), (4.0, 1.25), (3.7, 1.55), (1.7, 1.15)]  # its outline (x, y of the left one)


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


def _poly_edge(u, v, poly, w):
    """True within `w` / 2 of the outline of the polygon `poly` [(u, v)]."""
    for (a, b), (c, d) in zip(poly, poly[1:] + poly[:1]):
        eu, ev = c - a, d - b
        t = max(0.0, min(1.0, ((u - a) * eu + (v - b) * ev) / (eu * eu + ev * ev)))
        if math.hypot(u - a - t * eu, v - b - t * ev) < w / 2:
            return True
    return False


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


SEAMS = (-2.05, -0.5, 0.95)  # the shelter's panel joints along x


def _shelter(x, y, z, n, w, b):
    side, top = abs(n.y) > 0.6, n.z > 0.7
    if side:
        if any(abs(x - s) < w / 2 for s in SEAMS) and not (y < 0 and -3.1 < x < -2.1):
            return LINE_G
        if _row(x, z, -3.4, 1.5, 26, 3.3, b) or _row(x, z, -3.4, 1.5, 26, 1.36, b):
            return BOLT_G
        if y < 0:  # the door on the right side: its outline, hinges, handle, a small window
            if _rect(x, z, -3.05, -2.15, 1.32, 3.05, w):
                return LINE_G
            if any(abs(x + 3.02) < 0.05 and abs(z - h) < 0.09 for h in (1.62, 2.75)):
                return SLAT_G
            if abs(x + 2.27) < 0.035 and abs(z - 2.12) < 0.1:
                return SLAT_G
            if _rect(x, z, -2.85, -2.35, 2.55, 2.9, w):
                return EDGE_G
            if _stencil(-x, z, 1.6, 2.2, 0.09, (4, 3)):
                return PALE_G
        else:  # the left side: louvres of the air intake over the generator, a stencil
            if 0.1 < x < 0.9 and 1.5 < z < 1.95:
                if _rect(x, z, 0.1, 0.9, 1.5, 1.95, w):
                    return LINE_G
                return SLAT_G if ((z - 1.5) / 0.075) % 1.0 < 0.45 else NONE_G
            if _stencil(x, z, -3.1, 2.2, 0.09, (3, 5, 2)):
                return PALE_G
        return NONE_G
    if top:  # the roof: seams across, rivets along the edges, an anti-slip walk by the mast feet
        if any(abs(x - s) < w / 2 for s in SEAMS) and abs(y) < 1.2:
            return LINE_G
        if _row(x, y, -3.4, 1.5, 22, 1.18, b) or _row(x, y, -3.4, 1.5, 22, -1.18, b):
            return BOLT_G
        if x < -2.4 and abs(y) < 0.55:
            return _tread(x, y, 2 * w)
        return NONE_G
    if n.x < -0.6:  # the rear wall: the ladder's shadow lines (the medium model's ladder has no rungs), a hatch outline, its bolts
        if 0.47 < y < 0.93 and any(abs(z - r) < 0.03 for r in (1.45, 1.8, 2.15, 2.5, 2.85, 3.2)):
            return LINE_G
        if _rect(y, z, -0.9, 0.2, 1.6, 3.0, w):
            return LINE_G
        if _row(y, z, -1.15, 1.15, 10, 3.3, b):
            return BOLT_G
        return NONE_G
    if n.x > 0.6:  # the front wall round the cooler
        if _row(y, z, -1.15, 1.15, 10, 3.3, b) or _row(y, z, -1.15, 1.15, 10, 1.36, b):
            return BOLT_G
    return NONE_G


def _marks(p, n, part, texel):
    x, y, z = p.x, p.y, p.z
    w = max(0.018, 1.05 * texel)
    b = max(0.018, 0.8 * texel)
    side, top, front = abs(n.y) > 0.6, n.z > 0.7, n.x > 0.6
    if part == 0 and -3.6 < x < 1.62 and 1.28 < z < 3.52 and (abs(y) > 1.2 or z > 3.37 or n.x < -0.6 or (n.x > 0.6 and x > 1.55)):
        return _shelter(x, y, z, n, w, b)
    if part == 0 and 1.6 < x < 2.12 and 2.2 < z < 3.15:  # the cooling unit: two fans and a grille on its front, louvres on its sides
        if front:
            for c in (0.32, -0.32):
                d = math.hypot(y - c, z - 2.66)
                if abs(d - 0.24) < w / 2:
                    return LINE_G
                if d < 0.24:
                    return SLAT_G if (abs(y - c) < 0.03 or abs(z - 2.66) < 0.03 or d < 0.06) else (70 if ((z - 2.42) / 0.06) % 1.0 < 0.5 else NONE_G)
            if _rect(y, z, -0.62, 0.62, 2.26, 3.06, w):
                return EDGE_G
        if side and 2.35 < z < 2.95:
            return SLAT_G if ((z - 2.35) / 0.07) % 1.0 < 0.45 else NONE_G
        return NONE_G
    if part == 0 and x > 2.15 and 1.1 < z < 2.7:  # the cab: doors, window frames, the windscreen's pillar, the roof's seams
        if side:
            if _rect(x, z, 2.28, 3.08, 1.2, 2.44, w) or (abs(x - 3.08) < w / 2 and z < 2.44):
                return LINE_G
            if _rect(x, z, 2.38, 3.06, 1.82, 2.38, w):
                return EDGE_G
            if abs(x - 2.4) < 0.07 and abs(z - 1.72) < 0.022:
                return SLAT_G
            if _stencil(x if y < 0 else -x, z, 2.4 if y < 0 else -3.0, 1.35, 0.07, (2, 3)):
                return PALE_G
        elif top and z > 2.5:
            if _rect(x, y, 2.2, 3.08, -1.12, 1.12, w):
                return LINE_G
        elif n.x > 0.3 and z > 1.7:  # the sloped front: the windscreen's frame and middle pillar
            if abs(y) < 0.03 or _rect(y, z, -1.06, 1.06, 1.8, 2.52, w):
                return EDGE_G
        elif front:  # the cab's lower front: a fold line
            if abs(z - 1.4) < w / 2:
                return LINE_G
        return NONE_G
    if part == 0 and x > 3.25 and z < 1.2 and front:  # the nose: the painted grille between the lamps
        if abs(y) < 0.66 and 0.74 < z < 1.12:
            if _rect(y, z, -0.66, 0.66, 0.74, 1.12, w):
                return LINE_G
            return SLAT_G if ((y + 0.66) / 0.08) % 1.0 < 0.45 else NONE_G
        return NONE_G
    if part == 0 and abs(abs(y) - 0.8) < 0.16 and 3.78 < z < 4.1 and -2.52 < x < 1.72:  # a mast's boom: its lattice, painted
        u, v = x, (z - 3.81 if abs(n.y) > 0.6 else abs(y) - 0.67)
        if abs(v) < w or abs(v - 0.26) < w:
            return LINE_G  # the corner tubes
        k = ((u - v) / 0.26) % 1.0 if math.floor(u / 0.26) % 2 else ((u + v) / 0.26) % 1.0
        if abs(k - 0.5) < 0.5 * w / 0.26 + 0.02:
            return LINE_G
        return NONE_G
    if part == 0 and x > 1.68 and 3.9 < z < 3.99:  # a paddle: its frame; the elements painted on the face without them
        ay = abs(y)
        if _poly_edge(x, ay, PADDLE, 1.6 * w):
            return EDGE_G
        if n.z < -0.6:
            for ex, ln in ELEMENTS:
                if abs(x - ex) < 0.03 and abs(ay - 0.8) < ln / 2:
                    return LINE_G
            if abs(ay - 0.8) < 0.04:
                return LINE_G
        return NONE_G
    if part == 7:  # the coil: its windings
        a = math.atan2(z - COIL[2], abs(y) - COIL[1])
        if abs(n.x) < 0.7:
            return LINE_G if (a / (2 * math.pi / 28)) % 1.0 < 0.38 else NONE_G
        return EDGE_G if abs(math.hypot(z - COIL[2], abs(y) - COIL[1]) - 0.27) < w / 2 else NONE_G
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


_BUILT = {}


def build(lod):
    """{node: geo} at level `lod`: in the vehicle's frame, folded."""
    out = {}
    for node in NODES:
        g = Geo()
        place(g, node, lod)
        cull(g, node)
        out[node] = g
    plates(out, lod)
    # occlusion per mover, so none leaves a dark print on another (the roof none on the paddles)
    kit.finalize([out["hull"]], 0.0, 1.2)
    kit.finalize([out["turret"], out["gun"]], None, 0.4)
    for s in "lr":
        kit.finalize([out["splay_" + s]], None, 0.3)
        kit.finalize([out["mast_" + s], out["coil_" + s]], None, 0.5)
    for g in out.values():
        tanks.unjitter(g, every=True)
    return out


def unseen(geo, node, lod):
    """Give the painted faces that show no markings no texels of their own (paint_mask `mask_skip`: plain base paint), so the rest gets more of
    the mask: the body's undersides, what lies deep in its shade, and thin strips. Never on the masts: standing, their undersides face forward."""
    skip = set()
    for i, f in enumerate(geo.f):
        part, n = int(round(geo.part[f[0]])), paint_mask._face_normal(geo, i)
        if geo.nmode[i] == "plate" or part not in (0, 2, 3, 7):
            continue
        a, b, c = (geo.v[k] for k in f)
        thin = (b - a).cross(c - a).length / max((b - a).length, (c - b).length, (a - c).length) < {0: 0.02, 1: 0.045, 2: 0.17, 3: 0.3}[lod]
        if node in MOVERS:
            if thin and _plain(a, b, c):
                skip.add(i)
            continue
        dim = sum(sum(geo.colours[3 * i + k]) for k in range(3)) / 9.0 < 0.56 and part != 7
        under = n.z < -0.45
        if (thin or dim or under and (a.z + b.z + c.z) / 3.0 > 0.9) and not _plain(a, b, c):
            continue  # it shows the second or third tone: a skipped face would be base paint there, unlike the other levels
        if thin or dim or under:
            skip.add(i)
    geo.mask_skip = skip


def _plain(a, b, c):
    """True when the face (corners a, b, c) lies in the base camo zone throughout (corners, middle, edge midpoints)."""
    m = (a + b + c) / 3.0
    return all(paint_mask.camo_zone(p, KIND) == 0 for p in (a, b, c, m, (a + b) / 2, (b + c) / 2, (c + a) / 2))


def built(lod):
    """build(), once; lod1, lod2 and lod3 unwrapped into their regions of one 512 px mask."""
    if lod not in _BUILT:
        jobs = {n: (r, paint_mask.SIZE, paint_mask.pack_skyline) for n, r in enumerate(paint_mask.level_regions(lod3=True), 1) if n in levels()}
        for n, (region, size, pack) in jobs.items():
            b = _BUILT[n] = build(n)
            for node, g in b.items():
                unseen(g, node, n)
            paint_mask.unwrap(list(b.values()), region, size, pack=pack)
    return _BUILT[lod]


def bake(lods, path, size, kind=KIND):
    """One mask PNG of `size` px for the levels `lods`, each already unwrapped into its own region."""
    img, owner = [paint_mask.EMPTY] * (size * size), [None] * (size * size)
    for n in lods:
        geos = list(built(n).values())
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


def _step(k, a, b):
    t = min(1.0, max(0.0, (k - a) / (b - a)))
    return t * t * (3 - 2 * t)


def angles(unfold):
    """(rise, lean) in radians at `unfold` 0..1: how far the masts stand up and lean out."""
    return MAST_UP * _step(unfold, *STEPS["mast"]), SPLAY * _step(unfold, *STEPS["splay"])


def set_angles(objs, rise, lean):
    """Pose the objects in the kit's frame: both masts up by `rise`, leaning out by `lean` (radians)."""
    for s, sign in (("l", -1.0), ("r", 1.0)):
        objs["splay_" + s].rotation_euler = (sign * lean, 0.0, 0.0)  # left: - about X; right: + about X
        objs["mast_" + s].rotation_euler = (0.0, -rise, 0.0)  # - about the kit's Y stands it up
    bpy.context.view_layer.update()


def pose(objs, unfold=0.0):
    set_angles(objs, *angles(unfold))


def objects(lod, colours=None, prefix=""):
    """{node: Blender object} of a level, folded, with the node tree."""
    out = {}
    for node, g in built(lod).items():
        out[node] = tanks.make_object_painted(prefix + node, g, Vector(NODES[node][1]), colours)
    mz = out["muzzle"] = bpy.data.objects.new(prefix + "muzzle", None)
    bpy.context.scene.collection.objects.link(mz)
    for node, o in out.items():
        o.rotation_mode = "XYZ"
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
    return mf.lod3_limit(mf.UNITS, ID) if lod == 3 else LIMITS[ID][lod - 1]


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


def _world_bvh(objs_list, away=None):
    """A BVH of the objects' faces in the world; with `away` (centre, radius in the objects' frame) only the faces with a corner outside it."""
    from mathutils.bvhtree import BVHTree
    verts, faces = [], []
    for o in objs_list:
        if o.type != "MESH":
            continue
        k = len(verts)
        verts += [o.matrix_world @ v.co for v in o.data.vertices]
        local = [v.co for v in o.data.vertices]  # in the object's own frame: its origin is its pivot
        faces += [tuple(k + i for i in p.vertices) for p in o.data.polygons
                  if away is None or any((local[i] - away[0]).length > away[1] for i in p.vertices)]
    return BVHTree.FromPolygons(verts, faces)


def measure(objs):
    """(height, width across the paddles' outer edges, the left mast's paddle box) of the posed model, in metres."""
    pts = [o.matrix_world @ v.co for s in "lr" for o in (objs["mast_" + s],) for v in o.data.vertices]
    return max(p.z for p in pts), max(p.y for p in pts) - min(p.y for p in pts)


def sweep(lod, steps=12):
    """Check every mix of rise (0..MAST_UP) and lean (0..SPLAY) on a grid: no mast, coil or hinge overlaps the body, the vent, the other side's
    mover or (the mast and its coil) its own lean hinge. Returns the clashes [(rise deg, lean deg, what)]."""
    objs = objects(lod, prefix="sweep_")
    clashes = []
    for i in range(steps + 1):
        for j in range(steps + 1):
            rise, lean = MAST_UP * i / steps, SPLAY * j / steps
            set_angles(objs, rise, lean)
            body = _world_bvh([objs["hull"], objs["turret"], objs["gun"]])
            side = {s: _world_bvh([objs["mast_" + s], objs["coil_" + s]]) for s in "lr"}
            hinge = {s: _world_bvh([objs["splay_" + s]]) for s in "lr"}
            # against its own lean hinge, the mast without its knuckle: the knuckle (about Y) and the barrel (about X) cross at the pivot, the
            # two arms of one universal joint
            arms = {s: _world_bvh([objs["mast_" + s]], (Vector((0.0, 0.0, 0.0)), 0.21)) for s in "lr"}
            pairs = [("mast_l/body", side["l"], body), ("mast_r/body", side["r"], body), ("splay_l/body", hinge["l"], body),
                     ("splay_r/body", hinge["r"], body), ("mast_l/mast_r", side["l"], side["r"]), ("mast_l/splay_l", arms["l"], hinge["l"]),
                     ("mast_r/splay_r", arms["r"], hinge["r"]), ("mast_l/splay_r", side["l"], hinge["r"])]
            for what, a, b in pairs:
                if a.overlap(b):
                    clashes.append((round(math.degrees(rise), 1), round(math.degrees(lean), 1), what))
    set_angles(objs, MAST_UP, SPLAY)
    h, w = measure(objs)
    set_angles(objs, 0.0, 0.0)
    h0, w0 = measure(objs)
    body = [o.matrix_world @ v.co for o in objs.values() if o.type == "MESH" for v in o.data.vertices]
    print("SWEEP lod%d: %d clashes %s" % (lod, len(clashes), clashes))
    print("SIZE lod%d: driving %.2f m high (masts), %.2f m wide (all: %.2f high, %.2f wide); ready %.2f m high, %.2f m across the paddles" % (
        lod, h0, w0, max(p.z for p in body), max(p.y for p in body) - min(p.y for p in body), h, w))
    remove(objs)
    return clashes


def buy_picture(cam):
    """assets/ui/units/jammer.png, as tanks.render_ui: 160 x 100, transparent, the near model, ready (the bat ears are the unit)."""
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
    kit.frame_camera(cam, list(objs.values()), elevation=24, res=(160, 100), margin=1.04)
    kit.render(mf.buy_picture(mf.UNITS, ID))
    remove(objs)
    sc.render.film_transparent, sc.render.image_settings.color_mode = False, "RGB"
    if ground is not None:
        ground.hide_render = False


def save_blend(path, lods):
    for i, n in enumerate(lods):
        for k, unfold in enumerate((0.0, 0.45, 1.0)):
            objs = objects(n, tanks.side_colours()[0], "lod%d_%d_" % (n, k))
            pose(objs, unfold)
            objs["hull"].location = (k * 12.0, i * 14.0, 0)
            for o in objs.values():
                if o.type == "MESH":
                    o.data.materials[0] = tanks.mask_material(KIND, "west")
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))


def main():
    cam = kit.setup_scene()
    lods = levels()
    bake(lods, mf.mask_png(mf.UNITS, ID, 1), paint_mask.SIZE)
    for n in lods:
        objs = objects(n)
        kit.export(list(objs.values()), glb(n), texcoords=True)
        remove(objs)
    ok = verify(lods)
    if "--sweep" in kit.ARGS:
        for n in lods:
            ok = not sweep(n) and ok
    if kit.RENDER:
        buy_picture(cam)
    if "--save-blend" in kit.ARGS:
        save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], lods)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
