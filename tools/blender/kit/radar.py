"""The Owl (unit id radar, #390, #404): the unmanned radar vehicle, from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/radar.py -- \\
        [--no-render] [--hub-only] [--save-blend shots/blend/radar/NN-<step>.blend]

A module of its own beside tanks.py (the pattern of uav.py). Sculta makes the shapes, per level in tools/sculta/units/radar/lod<N>/ (lod2 and
lod3: <part>_lod<N>), drawn with the mast up and the panel upright: radar_hull, radar_mast (the four tubes; the tone's digit is the node's),
radar_turn, radar_panel and radar_wing (the left wing). This script adds _PART (from the material's name, p<_PART>_<tone>), the baked occlusion, the number and logo
plates, the camouflage and paint mask with their UVs, the node tree and the export. Files as every unit's (model_files.py):
assets/models/units/radar/radar_lod1.glb (near), _lod2.glb (medium) and _lod3.glb (far) with one 512 px mask, and assets/ui/units/radar.png.
The hub model (lod0, for the screens before a match) has parts of its own in lod0/ and a 1024 px mask of its own; --hub-only makes just that and leaves the match's files alone.

The antenna is the owner's choice of 23 December 2026: a middle panel with two folding wings (tools/sculta/units/radar/choices/ keeps the three they saw).
It is _PART 7 (marked metal): its own fixed colour, the same for both sides, that takes the mask's markings and wear but no camouflage.

Nodes (NODES: name -> parent, pivot). How they move: src/render/radar_pose.js, whose numbers are the twins of those here.
    hull                      the vehicle
      mast_1 .. mast_4        a telescope, each tube in the one before: 0 up, STEP down each when folded
        turn                  the turntable, about Z: the panel's direction
          panel               about Y at the pin: tilted back 15 degrees at work, 90 folded (face up on the four posts, its long side along the hull)
            wing_l, wing_r    about Z at their hinges: 22 degrees back at work, turned FOLD over onto the middle panel when folded

Every mesh is a draw call and one more for its shadow, however many Owls there are. So the right wing is the left wing's mesh turned half round (one
pool, src/render/tank_view.js lookFor), the medium model carries its tubes in pairs and the turntable on the last tube, and the far one the whole mast on
the last tube (CARRIED). All nodes stay; those without a mesh are empty. Up and folded they look the same: folded, a carried tube reaches lower, under the
belly, where the hull hides it.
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

Geo, hexc, mul3 = kit.Geo, kit.hexc, kit.mul3
paint, metal, glow = tanks.paint, tanks.metal, tanks.glow
ID, KIND = "radar", "tank_radar"
PARTS = os.path.join(kit.ROOT, "tools", "sculta", "units", ID)
SHOT_DIR = os.path.join(kit.ROOT, "shots", "tanks")
HUB_LIMITS = {"radar": 16000}  # the hub model (lod0)
LIMITS = {"radar": (5000, 1800)}  # triangles: lod1, lod2 (#404); lod3: model_files.py LOD3

# ---- the nodes and the pose (twins of src/render/radar_pose.js; tests/radar_pose.test.js keeps them equal) ----
MAST_X = 0.03
STEP = 0.5415  # how far each tube slides into the one before
TOP = 1.02  # the tubes' tops, folded
PIN_Z = 3.42  # the panel's pin, up
TILT_UP, TILT_FOLDED = 15.0, 90.0  # degrees back
HINGE_X, HINGE_Y = 0.36, 0.84  # the wings' hinges from the pin
FOLD = 202.0  # degrees a wing turns from its place at work onto the middle panel
TILT_BY = 0.6  # the panel is flat after this share of the way down
PIN = (MAST_X, 0.0, PIN_Z)
NODES = {"hull": (None, (0.0, 0.0, 0.0))}
for _k in range(1, 5):
    NODES["mast_%d" % _k] = ("mast_%d" % (_k - 1) if _k > 1 else "hull", (MAST_X, 0.0, TOP + _k * STEP))
NODES["turn"], NODES["panel"] = ("mast_4", PIN), ("turn", PIN)
NODES["wing_l"] = ("panel", (MAST_X + HINGE_X, HINGE_Y, PIN_Z))
NODES["wing_r"] = ("panel", (MAST_X + HINGE_X, -HINGE_Y, PIN_Z))
TWIN = {"wing_r": "wing_l"}  # the same mesh, turned half round about the forward axis

CARRIED = {0: {}, 1: {}, 2: {"mast_1": "mast_2", "mast_3": "mast_4", "turn": "mast_4"},
           3: {"mast_1": "mast_4", "mast_2": "mast_4", "mast_3": "mast_4", "turn": "mast_4"}}  # lod: {node: whose mesh its shape is in}

WHEELS = [(x, 0.48, 0.48) for x in (1.42, 0.0, -1.42)]  # x, height, radius
ORANGE = hexc("#ab6238")  # the owner's choice, 23 December 2026: the same for both sides


def wheel_shader(c):
    """A tyre with dust on its lower half round an olive rim (uav.py's)."""
    x, z, r = min(WHEELS, key=lambda w: abs(w[0] - c.p.x))
    d, dust = math.hypot(c.p.x - x, c.p.z - z) / r, 0.45 * (1.0 - kit.smooth(0.1, 0.8, c.p.z))
    flat = abs(c.fn.y)
    tone = hexc("#6d7159") if d < 0.6 and (flat < 0.93 or d < 0.3) else hexc("#34322f")
    return mul3(kit.lerp3(tone, tanks.TRACK_MUD, dust), kit.lerp(0.5, 1.06, kit.smooth(0.08, 0.6, c.ao)))


def tyre_shader(c):
    """The near model's tyre: twelve lugs, dusty and worn, with dark gaps between them (the game's shader takes no mask on wheels), a plain side."""
    x, z, _ = min(WHEELS, key=lambda w: abs(w[0] - c.p.x))
    r, dust = math.hypot(c.p.x - x, c.p.z - z), 0.4 * (1.0 - kit.smooth(0.1, 0.8, c.p.z))
    if abs(c.fn.y) > 0.75:
        tone = hexc("#2c2a27")
    else:
        tone = kit.lerp3(hexc("#151412"), hexc("#6a6355"), kit.smooth(0.44, 0.48, r))
        dust *= kit.smooth(0.44, 0.48, r)
    return mul3(kit.lerp3(tone, tanks.TRACK_MUD, dust), kit.lerp(0.55, 1.06, kit.smooth(0.08, 0.6, c.ao)))


def orange(k, dusty=0.3):
    """The antenna's paint: `k` of ORANGE, dustier towards its lower edge (not on a wing: the right one is the left one upside down)."""
    def sh(c):
        f = k * kit.lerp(0.72, 1.03, kit.smooth(0.08, 0.6, c.ao))
        low = 1.0 - kit.smooth(-0.76, 0.1, c.p.z - PIN_Z)
        return mul3(kit.lerp3(ORANGE, tanks.TRACK_MUD, dusty * low), f)
    return sh


def fixed(tone, lo=0.5):
    """A part of a wheel in one tone, dusty low down."""
    def sh(c):
        return mul3(kit.lerp3(tone, tanks.TRACK_MUD, 0.35 * (1.0 - kit.smooth(0.1, 0.8, c.p.z))), kit.lerp(lo, 1.06, kit.smooth(0.08, 0.6, c.ao)))
    return sh


TONES = {
    # the hub model's own
    "side": tyre_shader, "back": fixed(hexc("#2c2a27")), "rimpaint": fixed(hexc("#6d7159"), 0.8), "hole": fixed(hexc("#141412")), "nut": fixed(hexc("#8b8d86")), "lens": glow(hexc("#3d5a66")),
    "webbing": metal(hexc("#5b553d"), 0.8), "wood": metal(hexc("#8a6a42"), 0.75), "burnt": metal(hexc("#4b3c33"), 0.7),
    "strip1": metal(hexc("#5f6466"), 0.7), "strip2": metal(hexc("#6f7476"), 0.7), "strip3": metal(hexc("#5f6466"), 0.7), "strip4": metal(hexc("#6f7476"), 0.7),
    # the antenna's back is what faces the hangar's door: at the match's brightness its orange burnt out to yellow there
    "wing_hubskin": orange(0.62, 0.0), "flange": orange(0.62),
    # every level's
    "army": paint(grime=0.3), "army2": paint(tone=mul3(tanks.NEUTRAL, 0.9), grime=0.25), "wheel": wheel_shader, "tyre": tyre_shader,
    "steel": metal(tanks.METAL), "steel2": metal(hexc("#565a5b")), "dark": metal(hexc("#1f2122"), 0.7), "frame": metal(hexc("#262a2a"), 0.75),
    "well": metal(hexc("#161818"), 0.8), "rubber": metal(hexc("#141414"), 0.8), "glass": glow(tanks.GLASS), "lamp": glow(tanks.LAMP),
    "rearlamp": glow(tanks.REAR_LAMP), "box": metal(hexc("#6b6f60"), 0.7),
    "tube1": metal(hexc("#4a4e50"), 0.7), "tube2": metal(hexc("#5a5e60"), 0.7), "tube3": metal(hexc("#4a4e50"), 0.7), "tube4": metal(hexc("#5a5e60"), 0.7),
    "rim1": metal(hexc("#7d807d"), 0.8), "rim2": metal(hexc("#7d807d"), 0.8), "rim3": metal(hexc("#7d807d"), 0.8),
    "orange": orange(0.9), "face": orange(1.08), "edge": orange(0.72), "rib": orange(0.62),
    "wing_orange": orange(0.9, 0.0), "wing_face": orange(1.08, 0.0), "wing_edge": orange(0.72, 0.0), "wing_rib": orange(0.62, 0.0), "wing_skin": orange(1.12, 0.0), "accent": paint(tone=hexc("#e6e6e6"), grime=0.1, ao_lo=0.6),
}


# ---------------------------------------------------------------------------
# From Sculta to the kit
# ---------------------------------------------------------------------------


def suffix(lod):
    return "" if lod == 1 else "_lod%d" % lod


def place(out, part, lod):
    """Add Sculta part `part` (hull, mast, turn, panel, wing) at level `lod` to its node's geo in `out`; a mast's tone ends in its tube's number."""
    for mat, pos, tris in tanks.sculta_part("%s_%s%s" % (ID, part, suffix(lod)), os.path.join(PARTS, "lod%d" % lod)):
        p, _, tone = mat.partition("_")
        node = "mast_" + tone[-1] if part == "mast" else "wing_l" if part == "wing" else part
        geo = out[CARRIED[lod].get(node, node)]
        ids = [geo.vert(q, int(p[1:])) for q in pos]
        for a, b, c in tris:
            n = (geo.v[ids[b]] - geo.v[ids[a]]).cross(geo.v[ids[c]] - geo.v[ids[a]])
            if tone == "face" and n.x < -0.5 * n.length or tone in ("skin", "hubskin") and n.x > 0.5 * n.length:
                continue  # the underside of a plate that lies on something: the shadow pass draws back faces, and 2 or 3 cm under the plate's top it striped it
            if n.length > 1e-7:
                geo.tri(ids[a], ids[b], ids[c], TONES["wing_" + tone if part == "wing" and "wing_" + tone in TONES else tone], "flat" if lod == 0 and p in ("p0", "p7") else "smooth")


def cull(geo, node, reach=0.4, eye=99.0):
    """Drop the faces no one ever sees (atgm.py's rule): every ray from several points of the face hits the same node within `reach`; the
    wheels' inner sides (but the hub tyre's back, a face of its own); the undersides of small parts. Large undersides stay: the shadow pass draws the back faces.
    `eye`: the height above which a small underside is seen (the hangar's camera goes down to 0.42 m)."""
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromPolygons(geo.v, geo.f, all_triangles=True)
    keep, dirs = [], kit._ao_dirs()
    for i, f in enumerate(geo.f):
        n = paint_mask._face_normal(geo, i)
        p = [geo.v[k] for k in f]
        c = (p[0] + p[1] + p[2]) / 3.0
        area = (p[1] - p[0]).cross(p[2] - p[0]).length / 2
        part = int(round(geo.part[f[0]]))
        if geo.shader[i] is TONES["back"]:  # the hub tyre's back (#479): the two faces of its thin disc (from inside, and through the tread's grooves), not its edge
            if abs(n.y) > 0.9:
                keep.append(i)
            continue
        if part == 1 and n.y * (1 if c.y > 0 else -1) < -0.9:
            continue
        if node == "hull" and n.z < -0.9 and area < 0.1 and 0.1 < c.z < eye:
            continue
        rot = n.to_track_quat("Z", "Y").to_matrix()
        if geo.shader[i] is tanks.HUB_TONES["lamp"] and abs(n.x) > 0.9:  # the lens of a headlamp behind its guard: seen between the bars
            keep.append(i)
            continue
        spots = [c] + [c.lerp(q, t) for q in p for t in (0.5, 0.96)] + [p[a].lerp(p[(a + 1) % 3], 0.5).lerp(c, 0.04) for a in range(3)]
        if any(bvh.ray_cast(s + n * 0.004, rot @ d, reach)[0] is None for s in spots for d in dirs[::2 if eye > 9 else 1]):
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

NONE_G, BOLT_G = paint_mask.NONE_G, paint_mask.BOLT_G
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


def _slats(v, pitch):
    """True in the gaps of a grille whose slats are `pitch` apart along v."""
    return (v / pitch) % 1.0 < 0.45


def _marks(p, n, part, texel):
    x, y, z = p.x, p.y, p.z
    w = max(0.02, 1.05 * texel)
    b = max(0.02, 0.8 * texel) if texel < 0.04 else 0.0  # a bolt of one coarse texel only chews the edges
    if part == 7:
        if y > 0.81:
            c, s = math.cos(math.radians(FOLD - 180)), math.sin(math.radians(FOLD - 180))
            dx, dy = x - MAST_X - HINGE_X, y - HINGE_Y
            return _wing_marks(dy * c - dx * s, z - PIN_Z, n.x * c + n.y * s, w, b, texel < 0.012)
        return _panel_marks(x - MAST_X, y, z - PIN_Z, n, w, b, texel < 0.012)
    if part != 0:
        return NONE_G
    ay, top = abs(y), n.z > 0.7
    if z > 1.225 and top and ay < 0.48 and 0.7 < x < 1.52:  # the front cover: a seam inside its edge, bolts; the side's sign lies on it
        if _rect(x, y, 0.79, 1.46, -0.42, 0.42, w):
            return SEAM_G
        return BOLT_G if _row(y, x, -0.36, 0.36, 5, 0.84, b) else NONE_G
    if z > 1.225 and top and ay < 0.48 and -1.33 < x < -0.68:  # the rear cover: the cooler's grille
        if _rect(x, y, -1.26, -0.76, -0.4, 0.4, w):
            return SEAM_G
        return DEEP_G if -1.22 < x < -0.8 and ay < 0.36 and _slats(y + 0.36, 0.09) else NONE_G
    if x < -1.5 and ay < 0.53 and z > 1.0:  # the generator's box: a lid with bolts on top, a door with vents in each side
        if n.z > 0.5:
            if abs(x + 1.66) < w / 2 or abs(x + 2.16) < w / 2:
                return SEAM_G
            return BOLT_G if _row(y, x, -0.46, 0.46, 6, -1.6, b) else NONE_G
        if abs(n.y) > 0.6:
            if _rect(x, z, -2.2, -1.62, 1.1, 1.4, w):
                return SEAM_G
            return DEEP_G if -2.12 < x < -1.7 and 1.18 < z < 1.36 and _slats(z - 1.18, 0.06) else NONE_G
        return NONE_G
    if n.z > 0.5 and ay > 0.93 and z > 0.98 and not (n.z < 0.85 and ay < 1.0) and not (-1.21 < x < -0.41 and y < -0.79):  # the mudguards: seams between their lengths, bolts at the seams
        k = min((-1.42, -0.71, 0.0, 0.71, 1.42), key=lambda q: abs(x - q))
        if abs(x - k) < w / 2:
            return SEAM_G
        return BOLT_G if abs(abs(x - k) - 0.07) < b and abs(ay - 1.13) < b else NONE_G
    if n.z > 0.3 and z < 1.21 and ay > 0.5 and x < 1.46:  # the sloping shoulders: plates and a bolted lower edge, a filler cap on the left
        if any(abs(x - k) < w / 2 for k in (-1.4, -0.3, 0.42, 1.12)):
            return SEAM_G
        if _row(x, z, -1.9, 1.38, 24, 1.03, b):
            return BOLT_G
        if y > 0 and abs(math.hypot(x + 1.05, (z - 1.1) * 1.41) - 0.085) < w * 0.6:
            return SEAM_G
        return DIRT_G if kit.vnoise(Vector((x * 7.0, 0.5, z * 1.4)), 1.0, 43) > 0.8 else NONE_G
    if n.z > 0.3 and x > 1.4 and z < 1.21:  # the nose: a hatch each side of the sensor, a bolted seam along the front
        if _rect(x, ay, 1.72, 2.12, 0.3, 0.52, w) or abs(x - 2.24) < w / 2:
            return SEAM_G
        return BOLT_G if _row(y, x, -0.52, 0.52, 9, 2.29, b) else NONE_G
    if abs(n.y) > 0.6 and z < 1.0 and ay < 0.8:  # the tub between the wheels: plates and bolts
        if any(abs(x - k) < w / 2 for k in (-0.71, 0.71)):
            return SEAM_G
        return BOLT_G if _row(x, z, -1.9, 1.9, 20, 0.86, b) else NONE_G
    if n.x > 0.6 and z < 1.0 and x > 2.2:  # the front plate
        return PALE_G if _stencil(y, z, -0.17, 0.92, 0.06, (3, 2)) else NONE_G
    return NONE_G


def _dirt(y, z):
    """True where rain has drawn dirt down the panel: narrow upright streaks, more of them towards the lower edge."""
    return kit.vnoise(Vector((y * 7.0, 0.5, z * 0.9)), 1.0, 41) > 0.74 + 0.12 * z


def _module(du, dv, w, fine):
    """One module of the face, `du` and `dv` from its middle in shares of its half sizes: a sunk field in each of its four quarters."""
    if min(abs(du), abs(dv)) < w:
        return SEAM_G
    if fine:  # the hub model, whose quarters are tiles of their own: four by two elements in each, in lines two texels wide
        a, b = (abs(du) - 0.05) / 0.93 * 4.0, (abs(dv) - 0.05) / 0.93 * 2.0
        return DIRT_G if 0.4 < a < 3.6 and abs(a - round(a)) < 4.0 * w and 0.1 < b < 1.9 or 0.1 < a < 3.9 and abs(b - 1.0) < 3.0 * w else NONE_G
    return FIELD_G if 0.2 < abs(du) < 0.8 and 0.24 < abs(dv) < 0.76 else NONE_G


def _panel_marks(u, y, z, n, w, b, fine):
    """The middle panel, upright: `u` forward, `y` left and `z` up from its pin: 2 by 3 modules in a bolted frame."""
    ay, az = abs(y), abs(z)
    if n.x > 0.6:
        if ay < 0.7 and az < 0.65:
            row = min((-0.44, 0.0, 0.44), key=lambda k: abs(z - k))
            if ay < 0.025 or ay > 0.665 or abs(z - row) > 0.2:
                return SEAM_G if u < 0.33 else NONE_G
            return _module((ay - 0.345) / 0.32, (z - row) / 0.2, 0.5 * w / 0.26, fine)
        return BOLT_G if _row(y, az, -0.74, 0.74, 8, 0.71, b) or _row(z, ay, -0.55, 0.55, 6, 0.76, b) else NONE_G
    if n.x < -0.6:  # the back between the ribs: a stencil, dirt
        if u > 0.24 and _stencil(-y, z, -0.62, 0.52, 0.08, (2, 3)):
            return PALE_G
        return DIRT_G if _dirt(y + 5.0, z) else NONE_G
    v = z if abs(n.y) > 0.6 else y  # its narrow sides
    if abs(u - 0.29) < w / 2:
        return SEAM_G
    return NONE_G


def _wing_marks(y, z, nx, w, b, fine):
    """A wing in its own plane: `y` outwards from its hinge, `z` up, `nx` its normal's share forward. The same above and below its middle: the right wing
    is the left one turned half round."""
    az = abs(z)
    edge = min(y - 0.05, 0.75 - az, 0.79 - y, (1.35 - y - az) / math.sqrt(2.0))  # how far inside its outline
    if nx > 0.6:
        if 0.145 < y < 0.69 and 0.03 < az < 0.64:
            return _module((y - 0.4175) / 0.2725, (az - 0.335) / 0.305, 0.5 * w / 0.28, fine)
        return NONE_G
    if nx < -0.6:  # the cover: one line inside its edge, bolts outside it; nothing else, so that the folded antenna is calm
        if abs(edge - 0.13) < w / 2:
            return SEAM_G
        return BOLT_G if edge > 0.05 and _row(az, y, 0.08, 0.68, 5, 0.12, b * 0.9) else NONE_G
    return NONE_G


paint_mask.MARKS[KIND] = _marks
WEAR, HUB_WEAR = (0.055, 0.6), (0.026, 0.45)  # worn edges: how far in (m), how much of them; the hub's many small edges less, or its tiles look smeared
paint_mask.WEAR[KIND] = WEAR


# ---------------------------------------------------------------------------
# Building a level
# ---------------------------------------------------------------------------


def _outside(n, c):
    """True when a tube's face looks up or away from the mast's middle."""
    return n.z > 0.5 or n.z > -0.5 and n.x * (c.x - MAST_X) + n.y * c.y > 0.0


def plates(geos, lod):
    """The two-digit number on both shoulders and on the generator's lid, the side's logo on the front cover (free of the folded antenna)."""
    for s in (1, -1):
        tanks.number_plate(geos["hull"], (0.06, s * 0.875, 1.125), (0, s, 0.98), 0.2, 0, TONES["army"])
    tanks.logo_plate(geos["hull"], (1.2, 0.0, 1.2375), (0, 0, 1), 0.44, 0, TONES["army"], right=(0, -1, 0))
    tanks.number_plate(geos["hull"], (-1.9, -0.2, 1.48 if lod < 3 else 1.44), (0, 0, 1), 0.3, 0, TONES["army"], right=(0, -1, 0))


def levels():
    """The match levels whose Sculta parts are there (lod1 always)."""
    return [1] + [n for n in (2, 3) if os.path.isdir(os.path.join(PARTS, "lod%d" % n))]


_BUILT = {}


def has_hub():
    return os.path.isdir(os.path.join(PARTS, "lod0"))


def hub_extras(geos):
    """The parts the hub models share (tools/sculta/units/_shared/lod0/): headlamps in their trays, rear lamps, tow hooks at both ends."""
    back = Matrix.Rotation(math.pi, 3, "Z")
    for s in (1, -1):
        for name, at, rot, scale in (("headlamp", (2.355, s * 0.4, 0.86), None, 0.72), ("rear_lamp", (-2.275, s * 0.66, 0.935), back, 0.7),
                                     ("tow_hook", (2.205, s * 0.36, 0.745), None, 0.75), ("tow_hook", (-2.165, s * 0.3, 0.77), back, 0.75)):
            tanks.hub_part(geos["hull"], name, at, rot, scale, unit=tanks.SHARED)


def shapes(geos):
    """The nodes that have a mesh."""
    return {n: g for n, g in geos.items() if g.f}


def build(lod):
    """{node: geo} at level `lod`: in the vehicle's frame, the mast up."""
    out = {n: Geo() for n in NODES}
    for part in ("hull", "mast", "turn", "panel", "wing"):
        place(out, part, lod)
    if lod == 0:
        hub_extras(out)
    for node, g in out.items():
        if not g.f:
            continue
        cull(g, node, eye=99.0 if lod else 0.6)
        if lod != 1 and node.startswith("mast_"):  # no one looks into the 15 mm between two tubes
            paint_mask.keep_faces(g, [i for i, f in enumerate(g.f) if _outside(paint_mask._face_normal(g, i), (g.v[f[0]] + g.v[f[1]] + g.v[f[2]]) / 3.0)])
    plates(out, lod)
    # occlusion per mover: the hull alone, so its deck is lit as it is with the mast up (folded, the panel covers it); each tube alone
    kit.finalize([out["hull"]], 0.0, 0.9)
    for k in range(1, 5):
        if out["mast_%d" % k].f:
            kit.finalize([out["mast_%d" % k]], None, 0.4)
    kit.finalize([out[n] for n in ("turn", "panel", "wing_l") if out[n].f], None, 0.4)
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
        thin = (b - a).cross(c - a).length / max((b - a).length, (c - b).length, (a - c).length) < {0: 0.026, 1: 0.045, 2: 0.1, 3: 0.2}[lod]
        if part == 7:
            if thin:
                skip.add(i)
            continue
        under = n.z < -0.45
        small = (b - a).cross(c - a).length / 2 < 0.03  # a sliver of a long side shows the camo as much as the rest of that side
        if thin and (small or _plain(a, b, c)) or under and (low < (0.9 if lod < 2 else 0.6) or _plain(a, b, c)):
            skip.add(i)
    geo.mask_skip = skip


def _plain(a, b, c):
    """True when the face lies in the base camo zone throughout: skipped, it looks the same as painted."""
    m = (a + b + c) / 3.0
    return all(paint_mask.camo_zone(p, KIND) == 0 for p in (a, b, c, m, (a + b) / 2, (b + c) / 2, (c + a) / 2))


def built(lod):
    """build(), once; lod1, lod2 and lod3 unwrapped into their regions of one 512 px mask, the hub into the whole of its own."""
    if lod not in _BUILT:
        jobs = {n: (r, paint_mask.SIZE) for n, r in enumerate(paint_mask.level_regions(lod3=True), 1) if n in levels()}
        if lod == 0:
            jobs = {0: (paint_mask.HUB_REGION, tanks.HUB_MASK_SIZE)}
        for n, (region, size) in jobs.items():
            b = _BUILT[n] = build(n)
            for g in shapes(b).values():
                unseen(g, n)
            paint_mask.unwrap(list(shapes(b).values()), region, size, pack=paint_mask.pack_skyline)
    return _BUILT[lod]


def bake(lods, path, size, kind=KIND):
    """One mask PNG of `size` px for the levels `lods`, each already unwrapped into its own region (atgm.py's bake)."""
    img, owner = [paint_mask.EMPTY] * (size * size), [None] * (size * size)
    paint_mask.WEAR[kind] = HUB_WEAR if lods == [0] else WEAR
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


def wing_of(unfold):
    """The wings: 0 folded over the middle panel, 1 at work (radar_pose.js wingPose)."""
    t = min(1.0, max(0.0, (unfold - 0.625) / 0.375))
    return t * t * (3.0 - 2.0 * t)


def pose(objs, unfold=1.0, yaw=0.0):
    """Pose the objects (check images, renders; in the game radar_pose.js): `yaw` degrees of the panel against the hull; below 0.625 it is lengthwise and the wings are folded."""
    f, tilt = sink_of(unfold)
    for k in range(1, 5):
        node = "mast_%d" % k
        at, up = NODES[node][1], NODES[NODES[node][0]][1]
        objs[node].location.z = at[2] - up[2] - STEP * f
    objs["turn"].rotation_euler = (0.0, 0.0, math.radians(yaw if unfold >= 0.625 else 90.0))
    objs["panel"].rotation_euler = (0.0, -math.radians(tilt), 0.0)
    fold = math.radians(FOLD) * (1.0 - wing_of(unfold))
    objs["wing_l"].rotation_euler, objs["wing_r"].rotation_euler = (0.0, 0.0, -fold), (math.pi, 0.0, fold)
    bpy.context.view_layer.update()


def objects(lod, colours=None, prefix=""):
    """{node: Blender object} of a level with the node tree, every node at 0: the mast up, the panel upright, the wings open (what is exported)."""
    out = {}
    for node, g in built(lod).items():
        if node in TWIN:
            out[node] = bpy.data.objects.new(prefix + node, out[TWIN[node]].data)
            out[node].rotation_euler.x = math.pi
            bpy.context.scene.collection.objects.link(out[node])
        elif g.f:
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
    return HUB_LIMITS[ID] if lod == 0 else mf.lod3_limit(mf.UNITS, ID) if lod == 3 else LIMITS[ID][lod - 1]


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
    match = [] if "--hub-only" in kit.ARGS else levels()
    lods = match + ([0] if has_hub() else [])
    if match:
        bake(match, mf.mask_png(mf.UNITS, ID, 1), paint_mask.SIZE)
    if has_hub():
        bake([0], mf.mask_png(mf.UNITS, ID, 0), tanks.HUB_MASK_SIZE)
    for n in lods:
        objs = objects(n)
        kit.export(list(objs.values()), glb(n), texcoords=True)
        remove(objs)
    ok = verify(lods)
    if kit.RENDER and match:
        buy_picture(cam)
    if "--save-blend" in kit.ARGS:
        save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], lods)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
