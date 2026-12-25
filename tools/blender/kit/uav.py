"""The Kestrel (unit id uav, #263): the drone truck, from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/uav.py -- \\
        [--no-render] [--hub] [--save-blend shots/blend/uav/NN-<step>.blend]

A module of its own beside tanks.py (the pattern of atgm.py and airdefence.py). Sculta makes the shapes, per level in
tools/sculta/units/uav/lod<N>/ (lod2 and lod3: <part>_lod<N>): uav_hull (the truck), uav_bank (the left launch bank, standing closed; mirrored
here for the right one) and uav_drone (the drone, at its own origin; the rack holds four at RACK_SCALE of it). This script adds _PART (from the
material's name, p<_PART>_<tone>), the baked occlusion, the number and logo plates, the camouflage and paint mask with their UVs, the node
tree and the export. Files as every unit's (model_files.py): assets/models/units/uav/uav_lod1.glb (near), _lod2.glb (medium) and _lod3.glb
(far) with one 512 px mask, assets/ui/units/uav.png, and the flying drone assets/models/units/uav/uav_drone.glb (one mesh, no mask: the
game draws every drone in the air with it in one draw call, src/render/drone_view.js).
The hub model uav_lod0.glb (#290, the hangar's, with a 1024 px mask of its own) has the same nodes, pivots and outer box, from the parts in lod0/;
its six wheels are the Condor's (bomber_wheel_lod0, the same 0.54 m), its hooks, rear lamps and aerial come from units/_shared/lod0. `--hub` builds
it alone and leaves the match's files as they are.

Nodes (NODES: name -> parent, pivot). How they move: src/render/uav_pose.js, whose numbers are the twins of those here.
    hull                the truck
      bank_l            the left launch bank, about X at its hinge: 0 standing closed, OPEN (76 degrees) out to the left
        drone_1         a drone in its front cell, drone_3 in its rear cell: hidden one by one as they leave
      bank_r            the right one, mirrored: drone_2 front, drone_4 rear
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
ID, KIND = "uav", "tank_uav"
PARTS = os.path.join(kit.ROOT, "tools", "sculta", "units", ID)
SHOT_DIR = os.path.join(kit.ROOT, "shots", "tanks")
LIMITS = {"uav": (5000, 2000)}  # triangles: lod1, lod2 (#263); lod3: model_files.py LOD3
HUB_LIMITS = {"uav": 16000}  # the hub model (#290; owner, 20 December 2026)
DRONE_LIMIT = 270  # the flying drone (uav_drone.glb)

# ---- the nodes and the pose (twins of src/render/uav_pose.js; tests/uav_pose.test.js keeps them equal) ----
OPEN = math.radians(76)
HINGE = (-1.275, 0.58, 1.52)  # the left bank's hinge line (x is only where its pivot sits along it); the right one at -y
RACK_SCALE = 0.75
CELLS = {"drone_1": ("bank_l", -0.26), "drone_3": ("bank_l", -2.29), "drone_2": ("bank_r", -0.26), "drone_4": ("bank_r", -2.29)}
RACK_Y, RACK_Z = 0.21, 2.55  # a rack drone's middle: y out from the middle of the truck (left +), z up
NODES = {"hull": (None, (0.0, 0.0, 0.0)), "bank_l": ("hull", HINGE), "bank_r": ("hull", (HINGE[0], -HINGE[1], HINGE[2]))}
for _n, (_b, _x) in CELLS.items():
    NODES[_n] = (_b, (_x, RACK_Y if _b == "bank_l" else -RACK_Y, RACK_Z))

WHEELS = [(x, 0.54, 0.54) for x in (2.55, -1.3, -2.6)]  # x, height, radius


def wheel_shader(c):
    """A tyre with dust on its lower half round an olive rim: what lies within 0.6 of the radius and slopes in or out."""
    x, z, r = min(WHEELS, key=lambda w: abs(w[0] - c.p.x))
    d, dust = math.hypot(c.p.x - x, c.p.z - z) / r, 0.45 * (1.0 - kit.smooth(0.1, 0.8, c.p.z))
    flat = abs(c.fn.y)
    tone = hexc("#6d7159") if d < 0.6 and (flat < 0.93 or d < 0.3) else hexc("#34322f")
    return mul3(kit.lerp3(tone, tanks.TRACK_MUD, dust), kit.lerp(0.5, 1.06, kit.smooth(0.08, 0.6, c.ao)))


def wheel_tone(tone, dust, lo=0.5):
    """A tone of a hub model's wheels: `tone` with `dust` on the lower half, dark where the occlusion is deep."""
    return lambda c: mul3(kit.lerp3(tone, tanks.TRACK_MUD, dust * (1.0 - kit.smooth(0.1, 0.9, c.p.z))), kit.lerp(lo, 1.06, kit.smooth(0.08, 0.6, c.ao)))


HUB_WHEEL_Y, HUB_WHEEL_SCALE = 1.04, 0.9  # the wheel part has a radius of 0.6 m
HUB_WHEEL_TONES = {  # the tones of bomber_wheel_lod0, for every truck that has it
    "tyre": wheel_tone(hexc("#34322f"), 0.45), "tread": wheel_tone(hexc("#3b3935"), 0.55, 0.7), "rim": wheel_tone(hexc("#7b7f66"), 0.3, 0.6),
    "nut": wheel_tone(hexc("#a3a495"), 0.2, 0.75), "hole": wheel_tone(hexc("#1a1a18"), 0.0),
}

TONES = {
    "army": paint(grime=0.22), "army2": paint(tone=mul3(tanks.NEUTRAL, 0.9), grime=0.15), "fit": paint(tone=tanks.NEUTRAL, grime=0.1),
    "wheel": wheel_shader, "deck": paint(tone=mul3(tanks.NEUTRAL, 1.06), grime=0.1, ao_lo=0.72), "steel": metal(tanks.METAL),
    "dark": metal(hexc("#1f2122"), 0.7), "glass": glow(tanks.GLASS), "lamp": glow(tanks.LAMP), "rearlamp": glow(tanks.REAR_LAMP),
    "accent": paint(tone=hexc("#e6e6e6"), grime=0.1, ao_lo=0.6),
    # the drone: dark olive (owner, 18 December 2026), near-black arms and rotor discs; its own colours on every side (_PART 5)
    "drone": metal(hexc("#3a4130"), 0.85), "grey": metal(hexc("#26282a"), 0.8), "rotor": metal(hexc("#1b1c1d"), 0.9),
    # the hub model's own: the drone's lid, bright steel, bolts, hoses, the rusty exhaust, the beacon
    "drone2": metal(hexc("#464e3b"), 0.85), "steellight": metal(tanks.METAL_LIGHT), "galv": metal(hexc("#7f827f"), 0.8), "hose": metal(hexc("#1c1c1b"), 0.8),
    "tray": paint(tone=mul3(tanks.NEUTRAL, 1.05), grime=0.0, ao_lo=1.0),  # the cells' floors: one even tone in the shade of the walls
    "case": paint(grime=0.0, ao_lo=0.85), "case2": paint(tone=mul3(tanks.NEUTRAL, 0.88), grime=0.0, ao_lo=0.8),  # the launch console
    "rust": metal(hexc("#453a32"), 0.75), "amber": glow(hexc("#b46a1e")),
}


# ---------------------------------------------------------------------------
# From Sculta to the kit
# ---------------------------------------------------------------------------


def suffix(lod):
    return "" if lod == 1 else "_lod%d" % lod


def place(geo, part, lod, m=None, under=True):
    """Add Sculta part `part` (hull, bank, drone) at level `lod` to `geo`, through the 4 x 4 matrix `m` (it may mirror). Without `under` the faces
    that look straight down in the part's own frame are left out (a hub drone's, against its tray)."""
    m = m or Matrix.Identity(4)
    flip = m.determinant() < 0
    for mat, pos, tris in tanks.sculta_part("%s_%s%s" % (ID, part, suffix(lod)), os.path.join(PARTS, "lod%d" % lod)):
        p, _, tone = mat.partition("_")
        ids = [geo.vert(m @ q, int(p[1:])) for q in pos]
        for a, b, c in tris:
            if not under:
                n = (pos[b] - pos[a]).cross(pos[c] - pos[a])
                if n.z < -0.9 * n.length:
                    continue
            if flip:
                b, c = c, b
            if (geo.v[ids[b]] - geo.v[ids[a]]).cross(geo.v[ids[c]] - geo.v[ids[a]]).length > 1e-7:
                geo.tri(ids[a], ids[b], ids[c], TONES[tone], "smooth")
    return geo


def _closed(q, tone):
    """A corner of the wheel part, moved so that nothing gapes where faces are left out, for no extra triangles: the inner tread blocks slope down to
    the tyre at the truck's side, the rim's lip lies level with the tyre's bead."""
    if tone == "tread" and q.y < -0.18:
        r = math.hypot(q.x, q.z)
        k = min(1.0, 0.571 / r)
        return Vector((q.x * k, max(q.y, -0.195), q.z * k))
    if tone == "rim" and q.y > 0.2125:
        return Vector((q.x, 0.2125, q.z))
    return q


def truck_wheels(geo, places, wheel_y, tones=HUB_WHEEL_TONES, scale=HUB_WHEEL_SCALE, closed=False):
    """A hub model's truck wheels (bomber_wheel_lod0) at `places` (x, height, ..), both sides, `wheel_y` out, without the faces inside them: the blocks'
    and nuts' undersides, the blocks' ends at the tyre's middle and on the truck's side, the rim's back in the tyre. The tyre's back stays (#479). `closed`: see _closed."""
    for mat, pos, tris in tanks.sculta_part("bomber_wheel_lod0", os.path.join(kit.ROOT, "tools", "sculta", "units", "bomber", "lod0")):
        tone = mat.partition("_")[2]
        keep = []
        for a, b, c in tris:
            n = (pos[b] - pos[a]).cross(pos[c] - pos[a])
            if n.length < 1e-9:
                continue
            n.normalize()
            m = (pos[a] + pos[b] + pos[c]) / 3.0
            r = math.hypot(m.x, m.z)
            out = (n.x * m.x + n.z * m.z) / max(r, 1e-6)  # 1: away from the axle
            inside = {"tread": out < -0.7 or n.y < -0.7 or n.y > 0.7 and m.y < 0.1, "nut": n.y < -0.7, "hole": n.y < 0.7, "rim": n.y < -0.7 or out > 0.7 and r > 0.36,
                      "tyre": out < -0.7 and r < 0.4 or n.y > 0.7 and r < 0.37}[tone]
            if not inside:
                keep.append((a, b, c))
        if closed:
            pos = [_closed(q, tone) for q in pos]
        for x, z, _r in places:
            for s in (1, -1):
                ids = [geo.vert(Vector((x + s * scale * q.x, s * (wheel_y + scale * q.y), z + scale * q.z)), 1) for q in pos]
                for a, b, c in keep:
                    geo.tri(ids[a], ids[b], ids[c], tones[tone], "smooth")


def shared_parts(geo):
    """The hub model's fittings from units/_shared/lod0: tow hooks in front and behind, the rear lamps, the aerial on the cab."""
    for s in (1, -1):
        tanks.hub_part(geo, "tow_hook", (3.775, s * 0.7, 0.64), scale=0.8, hide=(-1.0, 0.0, 0.0), unit=tanks.SHARED)
        tanks.hub_part(geo, "tow_hook", (-3.68, s * 0.72, 0.9), tanks._FACE_BACK, 0.7, hide=(1.0, 0.0, 0.0), unit=tanks.SHARED)
        tanks.hub_part(geo, "rear_lamp", (-3.68, s * 0.98, 0.93), tanks._FACE_BACK, hide=(1.0, 0.0, 0.0), unit=tanks.SHARED)
    tanks.hub_part(geo, "antenna", (2.04, -0.92, 2.5), scale=0.85, hide=(0.0, 0.0, -1.0), unit=tanks.SHARED)


MIRROR = Matrix.Scale(-1.0, 4, (0.0, 1.0, 0.0))


def rack_matrix(node):
    """Where a rack drone lies: in its cell, its top facing the other bank (closed) or the sky (open), RACK_SCALE of the flying one."""
    at = Vector(NODES[node][1])
    turn = 90.0 if NODES[node][0] == "bank_l" else -90.0  # + about x turns the drone's top (+z) to -y: inwards for the left bank
    return Matrix.Translation(at) @ Matrix.Rotation(math.radians(turn), 4, "X") @ Matrix.Scale(RACK_SCALE, 4)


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
        if part == 1 and node == "hull" and n.y * (1 if c.y > 0 else -1) < -0.9:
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


def plates(geos, lod):
    """The two-digit number on both cab sides and on the back of each bank, the side's logo on the cab's roof."""
    for s in (1, -1):
        tanks.number_plate(geos["hull"], (2.28, s * 1.203, 1.36), (0, s, 0), 0.26, 0, TONES["army"])
    tanks.number_plate(geos["bank_l"], (-1.6, 0.583, 2.55), (0, 1, 0), 0.42, 0, TONES["army2"])
    tanks.number_plate(geos["bank_r"], (-1.6, -0.583, 2.55), (0, -1, 0), 0.42, 0, TONES["army2"])
    tanks.logo_plate(geos["hull"], (2.22, -0.45, 2.506), (0, 0, 1), 0.4, 0, TONES["army2"], right=(0, -1, 0))


# ---------------------------------------------------------------------------
# The mask's markings (G), functions of the place in the vehicle's frame, closed
# ---------------------------------------------------------------------------

NONE_G, LINE_G, SLAT_G, BOLT_G, EDGE_G = paint_mask.NONE_G, paint_mask.LINE_G, paint_mask.SLAT_G, paint_mask.BOLT_G, paint_mask.EDGE_G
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
    side, top, front = abs(n.y) > 0.6, n.z > 0.7, n.x > 0.6
    if part != 0:
        return NONE_G
    if x > 1.9 and z > 0.8:  # the cab: doors, roof panels, the grille
        if side and z < 2.36:
            if _rect(x, z, 2.08, 3.02, 0.92, 2.3, w):  # the door
                return LINE_G
            if _rect(x, z, 2.2, 2.92, 1.68, 2.24, w):  # the window's frame
                return EDGE_G
            if abs(x - 2.18) < 0.09 and abs(z - 1.6) < 0.025:  # the handle
                return SLAT_G
            if _row(x, z, 2.12, 2.98, 6, 0.96, b):
                return BOLT_G
        elif top and z > 2.44:
            if _rect(x, y, 1.98, 3.02, -1.06, 1.06, w) or abs(x - 2.5) < w / 2:
                return LINE_G
            if _row(x, y, 2.02, 2.98, 8, 1.0, b) or _row(x, y, 2.02, 2.98, 8, -1.0, b):
                return BOLT_G
        elif front and z < 1.64:
            if abs(y) < 0.66 and 0.95 < z < 1.5:  # the grille, painted
                if _rect(y, z, -0.66, 0.66, 0.95, 1.5, w):
                    return LINE_G
                return SLAT_G if ((z - 0.95) / 0.07) % 1.0 < 0.5 else NONE_G
            if _stencil(y, z, 0.5, 0.86, 0.07, (2, 3)):
                return PALE_G
        elif n.x < -0.6 and z > 1.0:
            if _rect(y, z, -0.9, 0.9, 1.0, 2.3, w):
                return EDGE_G
        return NONE_G
    if top and abs(z - 1.3) < 0.05 and x < 0.8:  # the bed: tread plate where it shows
        return _tread(x, y, texel)
    if abs(x - 0.86) < 0.08 and n.x > 0.6:  # the headboard: bolts
        return BOLT_G if _row(y, z, -1.1, 1.1, 10, 1.84, b) else NONE_G
    if 1.5 < z < 3.6 and -3.32 < x < 0.77 and abs(y) > 0.02:  # a launch bank
        ay = abs(y)
        if side and ay > 0.55:  # its back, the outer face: panel seams, lifting points, a stencil
            if _rect(x, z, -3.24, 0.69, 1.6, 3.5, w) or abs(x + 1.275) < w / 2:
                return LINE_G
            if _row(x, z, -3.1, 0.55, 12, 3.42, b) or _row(x, z, -3.1, 0.55, 12, 1.68, b):
                return BOLT_G
            if _stencil(x if y < 0 else -x, z, -3.0 if y < 0 else 0.2, 1.8, 0.09, (3, 2, 4)):
                return PALE_G
            return NONE_G
        if side and ay < 0.5:  # a cell's floor: the pad's ring and cross, seen once its drone has gone
            cx = -0.26 if x > -1.275 else -2.29
            r = math.hypot(x - cx, z - 2.55)
            if abs(r - 0.72) < w * 0.8 or (r < 0.6 and (abs(x - cx) < w / 2 or abs(z - 2.55) < w / 2)):
                return PALE_G
            if _rect(x, z, cx - 0.92, cx + 0.92, 1.68, 3.42, w):
                return LINE_G
        return NONE_G
    return NONE_G


def _hub_marks(p, n, part, texel):
    """The hub model's marks (1024 px): the near model's, thinner, without what it has as geometry (handles, grille, window frames, the banks' ribs),
    and the rows of bolts and seams the near mask has no room for."""
    if part != 0:
        return NONE_G
    x, y, z, ay = p.x, p.y, p.z, abs(p.y)
    w, b = max(0.015, 2.0 * texel), max(0.016, 1.5 * texel)
    side, top, front = abs(n.y) > 0.6, n.z > 0.7, n.x > 0.6
    if x > 1.9 and z > 0.8:  # the cab
        if side and ay > 1.0:
            if _rect(x, z, 2.08, 3.06, 1.21, 2.34, w):  # the door
                return LINE_G
            if _row(x, z, 2.16, 3.0, 9, 1.66, b):
                return BOLT_G
        elif top and z > 2.44:
            if _rect(x, y, 1.98, 3.02, -1.06, 1.06, w):
                return LINE_G
            if _row(x, y, 2.04, 2.96, 9, 1.0, b) or _row(x, y, 2.04, 2.96, 9, -1.0, b) or _row(y, x, -0.86, 0.86, 13, 2.98, b):
                return BOLT_G
        elif front and 0.82 < z < 1.62:
            if _row(y, z, -1.0, 1.0, 15, 1.58, b):
                return BOLT_G
            if _stencil(y, z, 0.72, 1.36, 0.07, (2, 3)):
                return PALE_G
        elif n.x < -0.6 and _rect(y, z, -0.9, 0.9, 1.0, 2.3, w):
            return LINE_G
        return NONE_G
    if top and 1.25 < z < 1.34 and x < 0.9:
        return _tread(x, y, texel)
    if abs(x - 0.87) < 0.1 and abs(n.x) > 0.6 and z > 1.3:  # the headboard: three panels between its posts
        if _row(y, z, -1.05, 1.05, 16, 1.82, b) or _row(y, z, -1.05, 1.05, 16, 1.36, b):
            return BOLT_G
        return NONE_G
    if 1.5 < z < 3.6 and -3.32 < x < 0.77 and ay > 0.02:  # a launch bank
        cx = -0.26 if x > -1.275 else -2.29
        if side and ay > 0.55:  # its back
            if _rect(x, z, -3.24, 0.69, 1.6, 3.5, w) or abs(x + 1.275) < w / 2:
                return LINE_G
            if _row(x, z, -3.18, 0.63, 24, 3.44, b) or _row(x, z, -3.18, 0.63, 24, 1.88, b) or _row(z, x, 2.05, 3.05, 7, -1.33, b) or _row(z, x, 2.05, 3.05, 7, -1.22, b):
                return BOLT_G
            if _stencil(x if y < 0 else -x, z, -3.05 if y < 0 else 0.45, 1.68, 0.09, (3, 2, 4)):
                return PALE_G
            return NONE_G
        if side and 0.4 < ay < 0.5:  # a cell's floor: the pad's ring and cross, corner marks, the seam round it
            r = math.hypot(x - cx, z - 2.55)
            if abs(r - 0.72) < 0.02 or (r < 0.6 and (abs(x - cx) < 0.013 or abs(z - 2.55) < 0.013)):
                return PALE_G
            if _rect(x, z, cx - 0.92, cx + 0.92, 1.68, 3.42, w):
                return LINE_G
            if _row(x, z, cx - 0.86, cx + 0.86, 11, 3.37, b) or _row(x, z, cx - 0.86, cx + 0.86, 11, 1.73, b):
                return BOLT_G
            if _stencil(-x if y > 0 else x, z, -cx + 0.42 if y > 0 else cx + 0.42, 3.24, 0.07, (3, 2)):
                return PALE_G
            return NONE_G
        if side and ay < 0.06:  # the lip round the cells' mouths
            if _row(x, z, -3.2, 0.65, 22, 3.5, b) or _row(x, z, -3.2, 0.65, 22, 1.6, b) or any(_row(z, x, 1.75, 3.35, 9, at, b) for at in (0.7, -1.275, -3.25)):
                return BOLT_G
            return NONE_G
        if abs(n.x) > 0.6 or abs(n.z) > 0.6:  # the walls: a seam along the mouth, bolts along the floor
            u = x if abs(n.z) > 0.6 else z
            if abs(ay - 0.12) < w / 2:
                return LINE_G
            if abs(ay - 0.4) < b and math.hypot(u / 0.16 - round(u / 0.16), (ay - 0.4) / 0.16) * 0.16 < b:
                return BOLT_G
        return NONE_G
    if side and ay > 1.1 and 1.16 < z < 1.43 and x < 0.97:  # the bed's outer side
        if abs(z - 1.3) < w / 2:
            return LINE_G
        if _row(x, z, -3.5, 0.85, 28, 1.385, b):
            return BOLT_G
        return NONE_G
    if top and 1.45 < z < 1.54 and ay < 0.3:  # the console's lids
        if any(_rect(x, y, at - 0.4, at + 0.4, -0.15, 0.15, w) for at in (0.05, -1.05, -2.15)):
            return LINE_G
        if any(_stencil(-x, y, -at - 0.3, -0.04, 0.08, (3, 2)) for at in (0.05, -1.05, -2.15)):
            return PALE_G
        return NONE_G
    if side and y < -1.15 and -0.25 < x < 0.75 and 0.6 < z < 1.1:  # the stowage box's lid
        if _rect(x, z, -0.16, 0.66, 0.71, 0.97, w):
            return LINE_G
        if _stencil(x, z, 0.0, 0.8, 0.08, (3, 4)):
            return PALE_G
    return NONE_G


HUB_G = {LINE_G: 48, BOLT_G: 56}  # thin seams and screws a step deeper (bomber.py's): on dark camouflage the match's tones hardly show
HUB_TEXEL = 0.013  # only the hub's mask is that fine


def _any_marks(p, n, part, texel):
    if texel >= HUB_TEXEL:
        return _marks(p, n, part, texel)
    g = _hub_marks(p, n, part, texel)
    return HUB_G.get(g, g)


paint_mask.MARKS[KIND] = _any_marks
paint_mask.WEAR[KIND] = (0.055, 0.6)
# the camo's seed (a search over seeds 1-199, area-weighted on the painted faces of all three levels): 127 gives about 38 / 30 / 32 % near,
# 39 / 30 / 31 medium and 35 / 33 / 32 far; 71 (the Mantis') left the third tone on 14 % (#263)
assert paint_mask.CAMO[KIND]["seed"] == 127  # set in paint_mask.CAMO itself


# ---------------------------------------------------------------------------
# Building a level
# ---------------------------------------------------------------------------


def levels():
    """The match levels whose Sculta parts are there (lod1 always)."""
    return [1] + [n for n in (2, 3) if os.path.isdir(os.path.join(PARTS, "lod%d" % n))]


_BUILT = {}


def has_hub():
    return os.path.isdir(os.path.join(PARTS, "lod0"))


def build(lod):
    """{node: geo} at level `lod`: in the vehicle's frame, closed."""
    out = {n: Geo() for n in NODES}
    place(out["hull"], "hull", lod)
    place(out["bank_l"], "bank", lod)
    place(out["bank_r"], "bank", lod, MIRROR)
    for node in CELLS:
        place(out[node], "drone", lod, rack_matrix(node), under=lod != 0)
    for node, g in out.items():
        if node in ("hull", "bank_l", "bank_r") or lod == 0:
            cull(g, node)
    if lod == 0:  # after the cull, which would take the tyres' backs (#479)
        truck_wheels(out["hull"], WHEELS, HUB_WHEEL_Y, closed=True)
        shared_parts(out["hull"])
    plates(out, lod)
    # occlusion per mover: the hull alone; each bank with its own two drones, baked alone (closed, the banks' cells face each other a hand's
    # width apart, and would bake black)
    kit.finalize([out["hull"]], 0.0, 1.2)
    kit.finalize([out["bank_l"], out["drone_1"], out["drone_3"]], None, 0.5)
    kit.finalize([out["bank_r"], out["drone_2"], out["drone_4"]], None, 0.5)
    for g in out.values():
        tanks.unjitter(g, every=True)
    return out


def unseen(geo, lod):
    """Give the painted faces that show no markings no texels of their own (atgm.py's rule), so the rest gets more of the mask."""
    skip = set()
    for i, f in enumerate(geo.f):
        part, n = int(round(geo.part[f[0]])), paint_mask._face_normal(geo, i)
        if geo.nmode[i] == "plate" or part not in (0, 2, 3, 7):
            continue
        a, b, c = (geo.v[k] for k in f)
        thin = (b - a).cross(c - a).length / max((b - a).length, (c - b).length, (a - c).length) < {0: 0.02, 1: 0.045, 2: 0.17, 3: 0.3}[lod]
        dim = sum(sum(geo.colours[3 * i + k]) for k in range(3)) / 9.0 < 0.5
        under = n.z < -0.45
        if (thin or dim or under and (a.z + b.z + c.z) / 3.0 > 0.9) and not _plain(a, b, c):
            continue
        if thin or dim or under:
            skip.add(i)
    geo.mask_skip = skip


def _plain(a, b, c):
    """True when the face lies in the base camo zone throughout (atgm.py's rule): skipped, it looks the same as painted."""
    m = (a + b + c) / 3.0
    return all(paint_mask.camo_zone(p, KIND) == 0 for p in (a, b, c, m, (a + b) / 2, (b + c) / 2, (c + a) / 2))


def built(lod):
    """build(), once; lod1, lod2 and lod3 unwrapped into their regions of one 512 px mask, the hub model (lod0) alone in its own 1024 px one."""
    if lod not in _BUILT:
        if lod == 0:
            jobs = {0: (paint_mask.HUB_REGION, tanks.HUB_MASK_SIZE)}
        else:
            jobs = {n: (r, paint_mask.SIZE) for n, r in enumerate(paint_mask.level_regions(lod3=True), 1) if n in levels()}
        for n, (region, size) in jobs.items():
            b = _BUILT[n] = build(n)
            for g in b.values():
                unseen(g, n)
            paint_mask.unwrap(list(b.values()), region, size, pack=paint_mask.pack_skyline)
    return _BUILT[lod]


def bake(lods, path, size, kind=KIND):
    """One mask PNG of `size` px for the levels `lods`, each already unwrapped into its own region (atgm.py's bake)."""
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
    paint_mask.write_preview(os.path.join(SHOT_DIR, "%s_lod%d_mask_channels.png" % (ID, lods[0])), img, size)


def pose(objs, unfold=0.0):
    """Pose the objects (check images, renders; in the game uav_pose.js): both banks out by `unfold` 0..1 of OPEN."""
    a = OPEN * min(1.0, max(0.0, unfold))
    objs["bank_l"].rotation_euler = (-a, 0.0, 0.0)  # - about X: the left bank's top goes out to +y
    objs["bank_r"].rotation_euler = (a, 0.0, 0.0)
    bpy.context.view_layer.update()


def objects(lod, colours=None, prefix=""):
    """{node: Blender object} of a level, closed, with the node tree."""
    out = {}
    for node, g in built(lod).items():
        out[node] = tanks.make_object_painted(prefix + node, g, Vector(NODES[node][1]), colours)
    for node, o in out.items():
        parent, at = NODES[node]
        if parent:
            o.parent = out[parent]
            o.location = Vector(at) - Vector(NODES[parent][1])
    pose(out)
    return out


def remove(objs):
    tanks.remove_tank(list(objs.values()))


def glb(lod):
    return mf.glb(mf.model_name(mf.UNITS, ID, lod))


def drone_glb():
    return mf.glb("%s/%s/%s_drone" % (mf.UNITS, ID, ID))


def limit(lod):
    return HUB_LIMITS[ID] if lod == 0 else mf.lod3_limit(mf.UNITS, ID) if lod == 3 else LIMITS[ID][lod - 1]


def export_drone():
    """The flying drone, one mesh `drone` with _PART and its baked occlusion, no mask and no plates: assets/models/units/uav/uav_drone.glb."""
    g = Geo()
    place(g, "drone", 1)
    kit.finalize([g], None, 0.4)
    tanks.unjitter(g, every=True)
    o = kit.make_object("drone", g, Vector((0.0, 0.0, 0.0)))
    kit.export([o], drone_glb(), texcoords=False)
    tanks.remove_tank([o])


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
    if 1 not in lods:  # --hub: the flying drone's file is left alone
        print("ALL OK" if ok else "PROBLEMS FOUND")
        return ok
    info = kit.inspect_glb(drone_glb())
    problems = [] if info["tris"] <= DRONE_LIMIT and set(info["meshes"]) == {"drone"} else ["tris %d, meshes %s" % (info["tris"], sorted(info["meshes"]))]
    for name, m in info["meshes"].items():
        if m["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART"}:
            problems.append("%s attributes %s" % (name, sorted(m["attrs"])))
    print("%-18s %6d %6d  %s" % ("uav_drone", info["tris"], DRONE_LIMIT, ("  !! " + "; ".join(problems)) if problems else ""))
    ok = ok and not problems
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


def buy_picture(cam):
    """assets/ui/units/uav.png, as tanks.render_ui: 160 x 100, transparent, the near model, open (its drones show)."""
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
        for k, unfold in enumerate((0.0, 0.5, 1.0)):
            objs = objects(n, tanks.side_colours()[0], "lod%d_%d_" % (n, k))
            pose(objs, unfold)
            objs["hull"].location = (k * 9.0, i * 8.0, 0)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))


def main():
    cam = kit.setup_scene()
    lods = levels() + ([0] if has_hub() else [])
    if "--hub" in kit.ARGS:  # only the hub model: the match models, the drone's file and the picture stay as they are
        lods = [0]
    else:
        bake(levels(), mf.mask_png(mf.UNITS, ID, 1), paint_mask.SIZE)
    if 0 in lods:
        paint_mask.WEAR[KIND] = (0.032, 0.75)  # seen close by: thin worn edges, not patches
        bake([0], mf.mask_png(mf.UNITS, ID, 0), tanks.HUB_MASK_SIZE)
    for n in lods:
        objs = objects(n)
        kit.export(list(objs.values()), glb(n), texcoords=True)
        remove(objs)
    if 1 in lods:
        export_drone()
    ok = verify(lods)
    if kit.RENDER and 1 in lods:
        buy_picture(cam)
    if "--save-blend" in kit.ARGS:
        save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], lods)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
