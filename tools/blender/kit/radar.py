"""The Owl (unit id radar, #390, #404): the unmanned radar vehicle, from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/radar.py -- \\
        [--no-render] [--save-blend shots/blend/radar/NN-<step>.blend]

A module of its own beside tanks.py (the pattern of uav.py). Sculta makes the shapes, per level in tools/sculta/units/radar/lod<N>/ (lod2 and
lod3: <part>_lod<N>), drawn with the mast up and the panel upright: radar_hull, radar_mast (the four tubes; the tone's digit is the node's),
radar_turn and radar_panel. This script adds _PART (from the material's name, p<_PART>_<tone>), the baked occlusion, the number and logo
plates, the camouflage and paint mask with their UVs, the node tree and the export. Files as every unit's (model_files.py):
assets/models/units/radar/radar_lod1.glb (near), _lod2.glb (medium) and _lod3.glb (far) with one 512 px mask, and assets/ui/units/radar.png.
The hub model (lod0) is a follow-up of its own.

The panel and the recess of the deck are _PART 7 (marked metal): their own fixed colour, the same for both sides, that takes the mask's
markings and wear but no camouflage.

Nodes (NODES: name -> parent, pivot). How they move: src/render/radar_pose.js, whose numbers are the twins of those here.
    hull                      the vehicle
      mast_1 .. mast_4        a telescope, each tube in the one before: 0 up, STEP down each when folded
        turn                  the turntable, about Z: the panel's direction
          panel               about Y at the pin: tilted back 15 degrees at work, 90 folded (face up in the tray, its long side along the hull)

Every mesh is a draw call and one more for its shadow, however many Owls there are, so the medium and the far model carry their tubes in pairs and the
far one its turntable on the last tube (CARRIED). All nodes stay; those without a mesh are empty. Up and folded they look the same: folded, a carried
tube reaches 0.5 m lower, under the belly, where the hull hides it.
"""

import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import model_files as mf  # noqa: E402
import paint_mask  # noqa: E402
import props as kit  # noqa: E402
import tanks  # noqa: E402

Geo, hexc, mul3 = kit.Geo, kit.hexc, kit.mul3
paint, metal, glow = tanks.paint, tanks.metal, tanks.glow
ID, KIND = "radar", "tank_radar"
PARTS = os.path.join(kit.ROOT, "tools", "sculta", "units", ID)
SHOT_DIR = os.path.join(kit.ROOT, "shots", "tanks")
LIMITS = {"radar": (4500, 1800)}  # triangles: lod1, lod2 (#404); lod3: model_files.py LOD3

# ---- the nodes and the pose (twins of src/render/radar_pose.js; tests/radar_pose.test.js keeps them equal) ----
MAST_X = 0.03
STEP = 0.5415  # how far each tube slides into the one before
TOP = 1.02  # the tubes' tops, folded
PIN_Z = 3.286  # the panel's pin, up
TILT_UP, TILT_FOLDED = 15.0, 90.0  # degrees back
TILT_BY = 0.6  # the panel is flat after this share of the way down
PIN = (MAST_X, 0.0, PIN_Z)
NODES = {"hull": (None, (0.0, 0.0, 0.0))}
for _k in range(1, 5):
    NODES["mast_%d" % _k] = ("mast_%d" % (_k - 1) if _k > 1 else "hull", (MAST_X, 0.0, TOP + _k * STEP))
NODES["turn"], NODES["panel"] = ("mast_4", PIN), ("turn", PIN)

CARRIED = {1: {}, 2: {"mast_1": "mast_2", "mast_3": "mast_4"}, 3: {"mast_1": "mast_2", "mast_3": "mast_4", "turn": "mast_4"}}  # lod: {node: whose mesh its shape is in}

WHEELS = [(x, 0.48, 0.48) for x in (1.42, 0.0, -1.42)]  # x, height, radius
ORANGE = hexc("#ab6238")  # the owner's choice, 23 December 2026: the same for both sides


def wheel_shader(c):
    """A tyre with dust on its lower half round an olive rim (uav.py's)."""
    x, z, r = min(WHEELS, key=lambda w: abs(w[0] - c.p.x))
    d, dust = math.hypot(c.p.x - x, c.p.z - z) / r, 0.45 * (1.0 - kit.smooth(0.1, 0.8, c.p.z))
    flat = abs(c.fn.y)
    tone = hexc("#6d7159") if d < 0.6 and (flat < 0.93 or d < 0.3) else hexc("#34322f")
    return mul3(kit.lerp3(tone, tanks.TRACK_MUD, dust), kit.lerp(0.5, 1.06, kit.smooth(0.08, 0.6, c.ao)))


def orange(k):
    """The panel's paint: `k` of ORANGE, dustier towards its lower edge."""
    def sh(c):
        f = k * kit.lerp(0.72, 1.03, kit.smooth(0.08, 0.6, c.ao))
        low = 1.0 - kit.smooth(-0.76, 0.1, c.p.z - PIN_Z)
        return mul3(kit.lerp3(ORANGE, tanks.TRACK_MUD, 0.3 * low), f)
    return sh


TONES = {
    "army": paint(grime=0.3), "army2": paint(tone=mul3(tanks.NEUTRAL, 0.9), grime=0.25), "wheel": wheel_shader,
    "steel": metal(tanks.METAL), "steel2": metal(hexc("#565a5b")), "dark": metal(hexc("#1f2122"), 0.7), "frame": metal(hexc("#262a2a"), 0.75),
    "well": metal(hexc("#161818"), 0.8), "rubber": metal(hexc("#141414"), 0.8), "glass": glow(tanks.GLASS), "lamp": glow(tanks.LAMP),
    "rearlamp": glow(tanks.REAR_LAMP), "tray": metal(hexc("#5b5f58"), 0.7), "pocket": metal(hexc("#474b48"), 0.62), "box": metal(hexc("#6b6f60"), 0.7),
    "tube1": metal(hexc("#4a4e50"), 0.7), "tube2": metal(hexc("#5a5e60"), 0.7), "tube3": metal(hexc("#4a4e50"), 0.7), "tube4": metal(hexc("#5a5e60"), 0.7),
    "rim1": metal(hexc("#7d807d"), 0.8), "rim2": metal(hexc("#7d807d"), 0.8), "rim3": metal(hexc("#7d807d"), 0.8),
    "orange": orange(1.0), "face": orange(1.05), "accent": paint(tone=hexc("#e6e6e6"), grime=0.1, ao_lo=0.6),
}


# ---------------------------------------------------------------------------
# From Sculta to the kit
# ---------------------------------------------------------------------------


def suffix(lod):
    return "" if lod == 1 else "_lod%d" % lod


def place(out, part, lod):
    """Add Sculta part `part` (hull, mast, turn, panel) at level `lod` to its node's geo in `out`; a mast's tone ends in its tube's number."""
    for mat, pos, tris in tanks.sculta_part("%s_%s%s" % (ID, part, suffix(lod)), os.path.join(PARTS, "lod%d" % lod)):
        p, _, tone = mat.partition("_")
        node = "mast_" + tone[-1] if part == "mast" else part
        geo = out[CARRIED[lod].get(node, node)]
        ids = [geo.vert(q, int(p[1:])) for q in pos]
        for a, b, c in tris:
            n = (geo.v[ids[b]] - geo.v[ids[a]]).cross(geo.v[ids[c]] - geo.v[ids[a]])
            if tone == "face" and n.x < -0.5 * n.length or tone == "tray" and n.z < -0.5 * n.length:
                continue  # the underside of a plate that lies on something: the shadow pass draws back faces, and 2 or 3 cm under the plate's top it striped it
            if n.length > 1e-7:
                geo.tri(ids[a], ids[b], ids[c], TONES[tone], "smooth")


def cull(geo, node, reach=0.4):
    """Drop the faces no one ever sees (atgm.py's rule): every ray from several points of the face hits the same node within `reach`; the
    wheels' inner sides; the undersides of small parts. Large undersides stay: the shadow pass draws the back faces."""
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromPolygons(geo.v, geo.f, all_triangles=True)
    keep, dirs = [], kit._ao_dirs()
    for i, f in enumerate(geo.f):
        n = paint_mask._face_normal(geo, i)
        p = [geo.v[k] for k in f]
        c = (p[0] + p[1] + p[2]) / 3.0
        area = (p[1] - p[0]).cross(p[2] - p[0]).length / 2
        part = int(round(geo.part[f[0]]))
        if part == 1 and n.y * (1 if c.y > 0 else -1) < -0.9:
            continue
        if node == "hull" and n.z < -0.9 and area < 0.1 and c.z > 0.1:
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


# ---------------------------------------------------------------------------
# The mask's markings (G), functions of the place in the vehicle's frame, the mast up
# ---------------------------------------------------------------------------

NONE_G, LINE_G, SLAT_G, BOLT_G, EDGE_G = paint_mask.NONE_G, paint_mask.LINE_G, paint_mask.SLAT_G, paint_mask.BOLT_G, paint_mask.EDGE_G
PALE_G = 205  # worn white stencil marks
DEEP_G, SEAM_G = 30, 36  # gaps between plates: about 0.45 and 0.7 of the paint (tank_view.js HAZARD_G starts there), so they read at 50 m on a phone
DIRT_G, FIELD_G = 56, 40  # dirt in the paint; the sunk fields of the antenna's modules (0.83 of the paint)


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


def _tread(x, y, texel):
    """Tread plate: raised diamonds, or with a coarse texel a lighter field."""
    if texel > 0.034:
        return 136 if (math.floor(x / 0.3) + math.floor(y / 0.3)) % 2 else 122
    a, c = (x + y) / 0.11, (x - y) / 0.11
    return EDGE_G if abs(a - round(a)) < 0.2 and abs(c - math.floor(c) - 0.5) < 0.32 else 120


def _marks(p, n, part, texel):
    x, y, z = p.x, p.y, p.z
    w = max(0.02, 1.05 * texel)
    b = max(0.02, 0.8 * texel)
    side, top = abs(n.y) > 0.6, n.z > 0.7
    if part == 7 and z > 2.0:
        return _panel_marks(x - MAST_X, y, z - PIN_Z, n, w, b)
    if part == 7:
        u = x - MAST_X
        if top and z > 1.2:  # the tray's floor: tread plate, a worn white line round the pocket, a drain in each corner
            if abs(max(abs(u) - 0.92, abs(y) - 0.55)) < w * 0.7:
                return PALE_G
            if math.hypot(abs(u) - 1.38, abs(y) - 0.71) < 0.05:
                return DEEP_G
            return _tread(u, y, texel)
        if top and z < 1.05:  # the pocket's floor: ribs across, bolts round the well
            r = math.hypot(u, y)
            if r < 0.42:
                return BOLT_G if r > 0.36 and abs(((math.degrees(math.atan2(y, u)) + 15) % 30) - 15) < 4 else NONE_G
            return EDGE_G if abs(abs(u) - 0.52) < w * 0.6 or abs(abs(y) - 0.2) < w * 0.5 else NONE_G
        if not top and 1.0 < z < 1.24:  # its walls: a cable run
            return SEAM_G if abs(z - 1.16) < w * 0.6 else NONE_G
        return NONE_G
    if part != 0:
        return NONE_G
    if top and x > 1.6 and z > 0.95 and abs(y) < 0.98:  # the nose: a service hatch on its left half, a seam and bolts over its whole width
        if _rect(x, y, 1.76, 2.2, 0.3, 0.84, w):
            return SEAM_G
        if _row(y, x, 0.36, 0.78, 4, 1.81, b) or _row(y, x, 0.36, 0.78, 4, 2.15, b):
            return BOLT_G
        if abs(x - 2.32) < w / 2:
            return SEAM_G
        if _row(y, x, -0.9, 0.9, 13, 2.37, b):
            return BOLT_G
        return NONE_G
    if n.z > 0.5 and x < -1.5 and z > 0.95 and abs(y) < 0.98:  # the rear slope: the cooler's grille on its right half
        if -0.86 < y < -0.12 and -2.1 < x < -1.68:
            if _rect(x, y, -2.1, -1.68, -0.86, -0.12, w):
                return SEAM_G
            return DEEP_G if ((y + 0.86) / 0.082) % 1.0 < 0.5 else NONE_G
        if abs(x + 2.15) < w / 2:
            return SEAM_G
        return NONE_G
    if side and z < 1.0 and abs(y) < 0.8:  # the tub between the wheels: plates and bolts
        if any(abs(x - k) < w / 2 for k in (-0.71, 0.71)):
            return SEAM_G
        if _row(x, z, -1.9, 1.9, 20, 0.95, b):
            return BOLT_G
        return NONE_G
    if n.z > 0.5 and abs(y) > 0.96:  # the mudguards: seams between their lengths, bolts at the seams
        k = min((-1.42, -0.71, 0.0, 0.71, 1.42), key=lambda q: abs(x - q))
        if abs(x - k) < w / 2:
            return SEAM_G
        if abs(abs(x - k) - 0.06) < b and abs(abs(y) - 1.13) < b:
            return BOLT_G
        return NONE_G
    if n.x > 0.6 and z < 1.0 and x > 2.2:  # the front plate
        return PALE_G if _stencil(y, z, -0.17, 0.92, 0.06, (3, 2)) else NONE_G
    return NONE_G


def _dirt(y, z):
    """True where rain has drawn dirt down the panel: narrow upright streaks, more of them towards the lower edge."""
    return kit.vnoise(Vector((y * 7.0, 0.5, z * 0.9)), 1.0, 41) > 0.74 + 0.12 * z


def _panel_marks(u, y, z, n, w, b):
    """The antenna, upright: `u` forward, `y` left and `z` up from its pin. The face is a field of modules in a bolted frame."""
    ay, az = abs(y), abs(z)
    if w > 0.04:
        b = 0.0  # a bolt would be a whole texel of 6 cm: they chew the edges
    if n.x > 0.6:
        if ay < 1.28 and az < 0.61:
            coarse = w > 0.04  # lod2 and lod3: one texel, fainter, comes to the same tone
            w *= 1.0 if coarse else 1.8  # near two texels: one is lost in the mipmaps at 50 m, and then a field with only its long seams looks like planks
            du, dv = abs(y / 0.64 - round(y / 0.64)) * 0.64, abs(z)  # 4 by 2 modules
            if min(1.28 - ay, 0.61 - az) < w or du < w / 2 or dv < w / 2:
                return SEAM_G if coarse else DEEP_G
            inset = min(du, 0.64 / 2 - abs(du - 0.32), 0.61 - az, az)
            return FIELD_G if inset > 0.1 else NONE_G  # each with a sunk field in its middle
        if _row(y, az, -1.3, 1.3, 14, 0.675, b) or _row(z, ay, -0.55, 0.55, 6, 1.35, b):
            return BOLT_G
        return NONE_G
    if n.x < -0.6:  # the back: stiffening ribs, bolts, a stencil
        if any(abs(ay - k) < w / 2 for k in (0.18, 0.9)) or az < w / 2 and ay > 0.9:
            return SEAM_G
        if _row(y, az, -1.3, 1.3, 12, 0.66, b):
            return BOLT_G
        if _stencil(-y, z, 0.96, 0.3, 0.09, (2, 3)):
            return PALE_G
        return DIRT_G if _dirt(y + 5.0, z) else NONE_G
    if abs(n.y) > 0.6 or abs(n.z) > 0.6:  # its narrow sides: a seam along the middle, slats at the ends
        v = z if abs(n.y) > 0.6 else y
        if abs(n.y) > 0.6 and az < 0.36:
            return DEEP_G if 0.24 < u < 0.56 and (v / 0.09) % 1.0 < 0.45 else NONE_G
        if abs(u - 0.4) < w / 2:
            return SEAM_G
        return BOLT_G if abs(abs(u - 0.4) - 0.12) < b and abs(v / 0.24 - round(v / 0.24)) * 0.24 < b else NONE_G
    return NONE_G


paint_mask.MARKS[KIND] = _marks
paint_mask.WEAR[KIND] = (0.055, 0.6)


# ---------------------------------------------------------------------------
# Building a level
# ---------------------------------------------------------------------------


def _outside(n, c):
    """True when a tube's face looks up or away from the mast's middle."""
    return n.z > 0.5 or n.z > -0.5 and n.x * (c.x - MAST_X) + n.y * c.y > 0.0


def plates(geos, lod):
    """The two-digit number on both sides of the frame and on the rear slope, the side's logo on the nose."""
    for s in (1, -1):
        tanks.number_plate(geos["hull"], (0.62, s * 0.953, 1.235), (0, s, 0), 0.22, 0, TONES["army"])
    front, rear = Vector((0.34, 0.0, 0.82)).normalized(), Vector((-0.34, 0.0, 0.68)).normalized()
    at = Vector((2.02, -0.56, 1.0 + (2.4 - 2.02) * 0.34 / 0.82)) + front * 0.003
    tanks.logo_plate(geos["hull"], tuple(at), tuple(front), 0.42, 0, TONES["army"], right=(0, -1, 0))
    at = Vector((-1.9, 0.44, 1.0 + (2.2 - 1.9) * 0.34 / 0.68)) + rear * 0.003
    tanks.number_plate(geos["hull"], tuple(at), tuple(rear), 0.36, 0, TONES["army"], right=(0, -1, 0))


def levels():
    """The match levels whose Sculta parts are there (lod1 always)."""
    return [1] + [n for n in (2, 3) if os.path.isdir(os.path.join(PARTS, "lod%d" % n))]


_BUILT = {}


def shapes(geos):
    """The nodes that have a mesh."""
    return {n: g for n, g in geos.items() if g.f}


def build(lod):
    """{node: geo} at level `lod`: in the vehicle's frame, the mast up."""
    out = {n: Geo() for n in NODES}
    for part in ("hull", "mast", "turn", "panel"):
        place(out, part, lod)
    for node, g in out.items():
        if not g.f:
            continue
        cull(g, node)
        if lod > 1 and node.startswith("mast_"):  # from 80 m on no one looks into the 15 mm between two tubes
            paint_mask.keep_faces(g, [i for i, f in enumerate(g.f) if _outside(paint_mask._face_normal(g, i), (g.v[f[0]] + g.v[f[1]] + g.v[f[2]]) / 3.0)])
    plates(out, lod)
    # occlusion per mover: the hull alone, so its recess is lit as it is with the mast up (folded, the panel covers it); each tube alone
    kit.finalize([out["hull"]], 0.0, 0.9)
    for k in range(1, 5):
        if out["mast_%d" % k].f:
            kit.finalize([out["mast_%d" % k]], None, 0.4)
    kit.finalize([out[n] for n in ("turn", "panel") if out[n].f], None, 0.4)
    for g in shapes(out).values():
        tanks.unjitter(g, every=True)
    return out


def unseen(geo, lod):
    """Give the painted faces that show no markings no texels of their own (uav.py's rule), so the rest gets more of the mask."""
    skip = set()
    for i, f in enumerate(geo.f):
        part, n = int(round(geo.part[f[0]])), paint_mask._face_normal(geo, i)
        if geo.nmode[i] == "plate" or part not in (0, 7):
            continue
        a, b, c = (geo.v[k] for k in f)
        low = (a.z + b.z + c.z) / 3.0
        thin = (b - a).cross(c - a).length / max((b - a).length, (c - b).length, (a - c).length) < {1: 0.045, 2: 0.1, 3: 0.2}[lod]
        if part == 7:
            if thin:
                skip.add(i)
            continue
        under = n.z < -0.45
        small = (b - a).cross(c - a).length / 2 < 0.03  # a sliver of a long side shows the camo as much as the rest of that side
        if thin and (small or _plain(a, b, c)) or under and (low < 0.9 or _plain(a, b, c)):
            skip.add(i)
    geo.mask_skip = skip


def _plain(a, b, c):
    """True when the face lies in the base camo zone throughout: skipped, it looks the same as painted."""
    m = (a + b + c) / 3.0
    return all(paint_mask.camo_zone(p, KIND) == 0 for p in (a, b, c, m, (a + b) / 2, (b + c) / 2, (c + a) / 2))


def built(lod):
    """build(), once; lod1, lod2 and lod3 unwrapped into their regions of one 512 px mask."""
    if lod not in _BUILT:
        jobs = {n: r for n, r in enumerate(paint_mask.level_regions(lod3=True), 1) if n in levels()}
        for n, region in jobs.items():
            b = _BUILT[n] = build(n)
            for g in shapes(b).values():
                unseen(g, n)
            paint_mask.unwrap(list(shapes(b).values()), region, paint_mask.SIZE, pack=paint_mask.pack_skyline)
    return _BUILT[lod]


def bake(lods, path, size, kind=KIND):
    """One mask PNG of `size` px for the levels `lods`, each already unwrapped into its own region (atgm.py's bake)."""
    img, owner = [paint_mask.EMPTY] * (size * size), [None] * (size * size)
    for n in lods:
        geos = list(shapes(built(n)).values())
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
    paint_mask.write_preview(os.path.join(SHOT_DIR, "%s_lod%d_mask_channels.png" % (ID, lods[0])), img, size)


def sink_of(unfold):
    """How far the mast is down (0 up, 1 folded) and the panel's tilt in degrees, for `unfold` 1 (up) to 0: radar_pose.js mastPose."""
    f = 1.0 - min(1.0, max(0.0, unfold / 0.625))
    f = f * f * (3.0 - 2.0 * f)
    return f, TILT_UP + (TILT_FOLDED - TILT_UP) * min(1.0, f / TILT_BY)


def pose(objs, unfold=1.0, yaw=0.0):
    """Pose the objects (check images, renders; in the game radar_pose.js): `yaw` degrees of the panel against the hull; below 0.625 it is lengthwise."""
    f, tilt = sink_of(unfold)
    for k in range(1, 5):
        node = "mast_%d" % k
        at, up = NODES[node][1], NODES[NODES[node][0]][1]
        objs[node].location.z = at[2] - up[2] - STEP * f
    objs["turn"].rotation_euler = (0.0, 0.0, math.radians(yaw if unfold >= 0.625 else 90.0))
    objs["panel"].rotation_euler = (0.0, -math.radians(tilt), 0.0)
    bpy.context.view_layer.update()


def objects(lod, colours=None, prefix=""):
    """{node: Blender object} of a level with the node tree, every node at 0: the mast up, the panel upright (what is exported)."""
    out = {}
    for node, g in built(lod).items():
        if g.f:
            out[node] = tanks.make_object_painted(prefix + node, g, Vector(NODES[node][1]), colours)
        else:
            out[node] = bpy.data.objects.new(prefix + node, None)
            bpy.context.scene.collection.objects.link(out[node])
    for node, o in out.items():
        parent, at = NODES[node]
        if parent:
            o.parent = out[parent]
            o.location = Vector(at) - Vector(NODES[parent][1])
    bpy.context.view_layer.update()
    return out


def remove(objs):
    tanks.remove_tank([o for o in objs.values() if o.type == "MESH"])
    for o in [o for o in bpy.data.objects if o.type == "EMPTY" and o.name.split("_", 1)[-1] in NODES or o.name in NODES]:
        bpy.data.objects.remove(o)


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
        if set(info["meshes"]) != set(NODES) - set(CARRIED[n]):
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
    """assets/ui/units/radar.png, as tanks.render_ui: 160 x 100, transparent, the near model, the mast up and the panel towards the viewer."""
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    sc.render.film_transparent, sc.render.image_settings.color_mode = True, "RGBA"
    if ground is not None:
        ground.hide_render = True
    objs = objects(1, ((1.0, 1.0, 1.0),) + tanks.NEUTRAL_SIDE[1:], "u_")
    pose(objs, 1.0, 42.0)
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
        for k, unfold in enumerate((0.0, 0.5, 1.0)):
            objs = objects(n, tanks.side_colours()[0], "lod%d_%d_" % (n, k))
            pose(objs, unfold)
            objs["hull"].location = (k * 9.0, i * 8.0, 0)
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
    if kit.RENDER:
        buy_picture(cam)
    if "--save-blend" in kit.ARGS:
        save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], lods)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
