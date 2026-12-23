"""The Viper (unit id atgm, #262; the unmanned tracked shape of #326): the missile tank hunter, from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/atgm.py -- \\
        [--no-render] [--hub] [--save-blend shots/blend/atgm/NN-<step>.blend]

A module of its own beside tanks.py (the pattern of airdefence.py): its launcher rides on an arm. Sculta makes the shapes, one file per node and
per level, tools/sculta/units/atgm/lod<N>/atgm_<node>.sculta (lod2 and lod3: atgm_<node>_lod<N>), in the vehicle's frame as it drives (the
launcher box flush in the deck). This script adds _PART (from the material's name, p<_PART>_<tone>), the baked occlusion, the number and
logo plates, the camouflage and paint mask with their UVs, the node tree and the export. Files as every unit's (model_files.py):
assets/models/units/atgm/atgm_lod1.glb (near), _lod2.glb (medium) and _lod3.glb (far) with one 512 px mask, and assets/ui/units/atgm.png.
The hub model is atgm_lod0.glb with a 1024 px mask of its own.

Nodes (NODES: name -> parent, pivot). How they move: src/render/atgm_pose.js, whose numbers are the twins of those here.
    hull                the unmanned carrier, with the recess in its deck
      arm               about Y at its hinge in the recess: 0 lying back under the box, ARM_UP standing up
      turret            the launcher's foot, pivot the arm's tip (the knuckle) folded. Not a child of the arm: the pose moves it along the arm's arc,
                        tilts it by TILT (the missile end up) and turns it about Z, all the way round, to aim
        gun             the launcher box, fixed on the foot; muzzle: the middle of its missile end
      radar             a small panel, flat in its bed on the front deck; it stands up by RADAR_UP about Y and turns about Z while the Viper is set up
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
ID, KIND = "atgm", "tank_atgm"
PARTS = os.path.join(kit.ROOT, "tools", "sculta", "units", ID)
SHOT_DIR = os.path.join(kit.ROOT, "shots", "tanks")
HUB_LIMITS = {"atgm": 16000}
LIMITS = {"atgm": (4000, 1600)}  # triangles: lod1, lod2 (#262); lod3: model_files.py LOD3

# ---- the nodes ----
NODES = {  # name -> (parent, pivot in the vehicle's frame, folded)
    "hull": (None, (0.0, 0.0, 0.0)),
    "arm": ("hull", (-1.2, 0.0, 0.8)),
    "turret": ("hull", (-2.1, 0.0, 0.8)),
    "gun": ("turret", (-2.1, 0.0, 0.8)),
    "radar": ("hull", (1.5, 0.5, 1.17)),
}
MUZZLE = (0.78, 0.0, 1.135)

# ---- the pose (twins of src/render/atgm_pose.js; tests/atgm_pose.test.js keeps them equal) ----
ARM_UP = math.radians(65)
TILT = math.radians(35)  # the raised box: its missile end up
HINGE = (-1.2, 0.8)  # x, z of the arm's hinge
KNUCKLE = (-2.1, 0.8)  # x, z of the arm's tip, folded: the launcher's pivot
RADAR_UP = math.radians(72)  # from lying on the sloping deck to standing
STEPS = {"arm": (0.0, 0.85), "aim": (0.85, 1.0), "radar": (0.1, 0.7)}

GEAR_DX = -0.33  # the Lynx's running gear under this hull: moved back this far (m)


def lynx_gear(geo, lod, closed=False):
    """Add the Lynx's tracks, wheels and suspension arms at level `lod` (owner, #326: one chassis under both). The hub: the Bison's finer wheels
    and links (tools/sculta/units/heavy/lod0) on the Lynx's places and sizes, with its suspension arms. `closed`: the hub's wheels and links keep
    their inner sides (#458)."""
    if lod == 0:
        moved_to = lambda c: (c[0] + GEAR_DX, c[1], c[2])  # noqa: E731
        road = [moved_to(c) for c in tanks.LYNX_ROAD]
        tanks.heavy_hub_running_gear(geo, road, moved_to(tanks.LYNX_IDLER), moved_to(tanks.LYNX_SPROCKET), tanks.LYNX_TRACK_Y, tanks.LYNX_TRACK_W, 0.24, closed=closed)
        for side in (1, -1):
            for x, z, r in road:
                y = side * tanks.LYNX_ARM_Y
                tanks.board(geo, (x, y, z), (x + 0.45, y, z + 0.25), 0.13, 0.07, (0.0, 1.0, 0.0), tanks.P_TRACK, metal(tanks.METAL_LIGHT, ao_lo=0.7))
        return
    src = tanks.lynx_hull(tanks.SPECS["tank_lynx"], lod == 3, mid=lod == 2)
    keep = [i for i, f in enumerate(src.f) if int(round(src.part[f[0]])) == tanks.P_TRACK]
    move, moved, ids = Vector((GEAR_DX, 0.0, 0.0)), {}, {}

    def shifted(shader):  # its shaders know the wheels by their place on the Lynx
        def shade(c):
            c.p = c.p - move
            try:
                return shader(c)
            finally:
                c.p = c.p + move
        return shade
    for i in keep:
        for k in src.f[i]:
            if k not in ids:
                ids[k] = geo.vert(src.v[k] + move, tanks.P_TRACK)
        sh = src.shader[i]
        geo.f.append(tuple(ids[k] for k in src.f[i]))
        geo.shader.append(moved.setdefault(id(sh), shifted(sh)))
        geo.nmode.append(src.nmode[i])
        geo.cid.append(src.cid[i])
        geo.uv += src.uv[3 * i:3 * i + 3]
        geo.uv2 += src.uv2[3 * i:3 * i + 3]


TONES = {
    # the launcher box: a little lighter than the hull, so the Viper is told from the Lynx at 200 m (#326); the game gives it the side's camo as one plain colour (camo_tones.js lidTone; tank_view.js LID_GREY is this tone's brightness)
    "lid": metal(hexc("#6e7156"), 0.4), "lid2": metal(hexc("#585b45"), 0.4),
    "army": paint(grime=0.22), "army2": paint(tone=mul3(tanks.NEUTRAL, 0.9), grime=0.15), "tube": metal(hexc("#8a8c70"), 0.5), "fit": paint(tone=tanks.NEUTRAL, grime=0.1),
    "nose": metal(hexc("#cfc49c"), 0.5),  # the tips of the missiles, just inside the tubes (owner, #326)
    "radar": metal(hexc("#8d9186"), 0.5), "steel2": metal(hexc("#3b3f3c"), 0.6), "deck": paint(tone=mul3(tanks.NEUTRAL, 1.06), grime=0.1, ao_lo=0.72), "steel": metal(tanks.METAL),
    "dark": metal(hexc("#1f2122"), 0.7), "glass": glow(tanks.GLASS), "lamp": glow(tanks.LAMP), "rearlamp": glow(tanks.REAR_LAMP),
    "accent": paint(tone=hexc("#e6e6e6"), grime=0.1, ao_lo=0.6),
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


def cull(geo, node, reach=0.4, backs=False, gear=None):
    """Drop the faces no one ever sees: every ray from several points of the face hits the same node within `reach` (a box's foot in what it
    stands on); the wheels' inner sides (`backs`: only the small faces there, the tyres' own backs stay, #441); the undersides of small parts.
    Sculta's parts are closed, so there are many. Large undersides stay: the shadow pass draws the back faces. From face `gear` on (the running
    gear, seen from inside and from below, #458) only what the rays never leave goes."""
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromPolygons(geo.v, geo.f, all_triangles=True)
    keep, dirs = [], kit._ao_dirs()
    for i, f in enumerate(geo.f):
        n = paint_mask._face_normal(geo, i)
        p = [geo.v[k] for k in f]
        c = (p[0] + p[1] + p[2]) / 3.0
        area = (p[1] - p[0]).cross(p[2] - p[0]).length / 2
        part = int(round(geo.part[f[0]]))
        open_side = gear is not None and i >= gear
        if not open_side and part == 1 and node == "hull" and n.y * (1 if c.y > 0 else -1) < -0.9 and not (backs and area > 0.01):
            continue
        if not open_side and n.z < -0.9 and area < 0.1 and c.z > 0.1:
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
    """The two-digit number on both skirts, the side's logo on the front deck. A plate is plain base paint, so each lies where the camo is that too: on the
    right that is under the large sticker of a look (tank_view.js STICKERS_AT), which then covers it."""
    sh = TONES["army"]
    out = 1.368 if lod == 0 else 1.353  # the hub's skirt panels stand 1.5 cm proud
    for s in (1, -1):
        tanks.number_plate(geos["hull"], (-0.79 if s < 0 else 0.85 if lod else 0.63, s * out, 0.83), (0, s, 0), 0.22, 0, sh)
    tanks.logo_plate(geos["hull"], (1.88, 0.0, 1.063) if lod else (1.99, -0.02, 1.0445), (0.3162, 0, 0.9487), 0.4, 0, TONES["army"], right=(0, -1, 0))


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


def _hub_marks(p, n, part, texel):
    """The hub's marks (1024 px): the near model's in the hub's tones (a groove with a lit edge, round bolt heads), and rows of bolts it has no room for.
    What the hub models itself (the skirts' and the rear door's outlines, the grille) is not painted again."""
    x, y, z = p.x, p.y, p.z
    seam = lambda d: paint_mask._hub_seam(d, texel)  # noqa: E731
    bolts = lambda u, u0, pitch, v: paint_mask._hub_bolt(paint_mask._along(u, u0, pitch), v, texel)  # noqa: E731
    side, top = abs(n.y) > 0.9, n.z > 0.7
    g = None
    if part == 0 and side and abs(y) > 1.3:
        ends = ((-2.34, -1.7), (-1.54, -0.64), (-0.48, 0.06), (0.22, 1.04), (1.2, 2.06))
        for a, b in ends:  # each panel: a row of bolts along its top and its bottom
            if a - 0.03 <= x <= b + 0.03:
                step = (b - a) / 4
                g = bolts(x, a, step, z - 0.66)
                if g is None and x < 1.1:
                    g = bolts(x, a, step, z - (1.1 if x < 0.7 else 1.02))
        if g is None and _stencil(x if y < 0 else -x, z, -2.2 if y < 0 else 1.75, 0.8, 0.08, (2, 3)):
            g = PALE_G
    elif part == 0 and top and x > 0.9 and abs(y) < 1.0:  # the front deck: the panels' seams, the lid's bolts, a stencil
        if abs(y) < 0.34 and 1.7 < x < 2.3:  # the lid itself
            if abs(x - 2.0) < 0.2 and abs(y + 0.02) < 0.2:
                return NONE_G  # the logo's place
            g = paint_mask._first(bolts(y, -0.27, 0.125, x - 1.79), bolts(y, -0.27, 0.125, x - 2.25))
        elif 1.45 < x < 2.27 and abs(y) < 0.97:
            g = paint_mask._first(seam(x - 1.52), seam(x - 2.25), seam(abs(y) - 0.94) if 1.52 < x < 2.25 else None, bolts(x, 1.6, 0.13, abs(y) - 0.9))
        elif 0.9 < x < 1.52 and y > 0.1:
            g = seam(max(0.93 - x, 0.15 - y, y - 0.85))
        elif x < 1.52 and y < 0.1:
            if _stencil(-y, x, 0.62, 1.38, 0.07, (3, 2)):
                g = PALE_G
    elif part == 0 and top and x < 0.9 and z > 1.3 and abs(y) > 0.75:  # the strips beside the recess
        g = paint_mask._first(bolts(x, -2.3, 0.2, abs(y) - 0.8), seam(x + 1.42), seam(x - 0.1))
    elif part == 0 and side is False and top is False and abs(y) > 1.0 and z > 1.1 and x < 0.9:  # the bevel over the skirts
        g = paint_mask._first(seam(x + 1.42), seam(x - 0.1))
    elif part == 0 and top and x > 0.86 and abs(y) > 0.98:
        g = seam(x - 1.52)
    elif part == 0 and n.x < -0.9 and x < -2.4:  # the rear door
        g = paint_mask._first(bolts(y, -0.32, 0.128, z - 0.68), bolts(y, -0.32, 0.128, z - 1.02)) if abs(y) < 0.38 else None
    elif part == 7:  # the launcher box: a lid over each missile pair, bolts, a stencil and a pale line at the missile end
        if top:
            g = paint_mask._first(seam(x + 0.74), seam(x - 0.58), bolts(x, -2.2, 0.16, abs(y) - 0.61))
            if g is None and (y < -0.1 and _stencil(x, y, -1.4, -0.4, 0.09, (2, 4)) or 0.615 < x < 0.65):
                g = PALE_G
        elif side:
            g = paint_mask._first(seam(z - 1.135) if x < 0.05 else None, seam(x + 0.74), bolts(x, -2.2, 0.16, z - 1.32))
            if g is None and _stencil(x if y < 0 else -x, z, -0.6 if y < 0 else 0.1, 1.2, 0.09, (3, 2)):
                g = PALE_G
    return NONE_G if g is None else 33 if g == paint_mask.HUB_SEAM_G else g  # 33: about half of the paint (tank_view.js HAZARD_G), as the Rhino's seams


def _marks(p, n, part, texel):
    if texel < 0.013:  # only the hub's mask is that fine
        return _hub_marks(p, n, part, texel)
    x, y, z = p.x, p.y, p.z
    w = max(0.018, 1.05 * texel)
    b = max(0.018, 0.8 * texel)
    side, top = abs(n.y) > 0.9, n.z > 0.7
    if part == 0 and side and abs(y) > 1.3:  # the skirts: panel seams, bolts, a stencil
        if any(abs(x - c) < w / 2 for c in (-1.62, -0.56, 0.14, 1.12)) or abs(z - 0.62) < w / 2 and -2.3 < x < 2.1:
            return LINE_G
        if _row(x, z, -2.2, 0.5, 12, 1.1, b):
            return BOLT_G
        if _stencil(x if y < 0 else -x, z, -2.2 if y < 0 else 1.75, 0.7, 0.08, (2, 3)):
            return PALE_G
        return NONE_G
    if part == 0 and top and x > 0.9 and abs(y) < 0.98:  # the front deck: the engine's lid, a service panel under the sensor head
        if _rect(x, y, 0.93, 1.62, 0.13, 0.87, w) or _rect(x, y, 1.45, 2.24, -0.94, 0.94, w):
            return LINE_G
        if _row(x, y, 1.52, 2.18, 6, 0.87, b) or _row(x, y, 1.52, 2.18, 6, -0.87, b):
            return BOLT_G
        if _stencil(-y, x, 0.3, 1.74, 0.08, (3, 2)):
            return PALE_G
        return NONE_G
    if part == 0 and top and x < 0.9 and z > 1.3:  # the strips beside the recess, its rim
        if abs(abs(y) - 0.76) < w / 2 and -2.44 < x < 0.86 or abs(x - 0.84) < w / 2 and abs(y) < 0.76:
            return EDGE_G
        if _row(x, y, -2.0, 0.7, 9, 0.88, b) or _row(x, y, -2.0, 0.7, 9, -0.88, b):
            return BOLT_G
        return NONE_G
    if part == 0 and n.x < -0.9 and x < -2.4:  # the rear: a service door
        if _rect(y, z, -0.5, 0.5, 0.58, 1.12, w):
            return LINE_G
        if abs(y - 0.3) < 0.05 and abs(z - 0.85) < 0.02:
            return SLAT_G
        return NONE_G
    if part in (2, 7):  # the launcher box: a lid over each missile pair, bolts, a stencil and a pale line at the missile end
        if top:
            if abs(x + 0.74) < w / 2 or abs(x - 0.6) < w / 2:
                return LINE_G
            if _row(x, abs(y), -1.45, 0.0, 6, 0.6, b):
                return BOLT_G
            if y < -0.1 and _stencil(x, y, -1.4, -0.4, 0.09, (2, 4)):
                return PALE_G
            if abs(x - 0.68) < 0.025:
                return PALE_G
        elif side:
            if abs(z - 1.135) < w / 2 and x < -0.1 or abs(x + 0.74) < w / 2:
                return LINE_G
            if _stencil(x if y < 0 else -x, z, -0.6 if y < 0 else 0.1, 1.2, 0.09, (3, 2)):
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
# the camo's seed, picked as paint_mask.CAMO's comment says (a search over seeds 1-160, area-weighted on the painted faces that get texels, all
# three levels): 5 gives about 48 / 27 / 24 % near, 47 / 29 / 24 medium and 44 / 32 / 24 far. The entry there kept the heavy's 71, which left the
# third tone on 13-15 % (#262). paint_mask.CAMO["tank_atgm"] carries it.
assert paint_mask.CAMO[KIND]["seed"] == 5  # set in paint_mask.CAMO itself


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
    """{node: geo} at level `lod`: in the vehicle's frame, folded."""
    out = {}
    for node in NODES:
        g = Geo()
        place(g, node, lod)
        gear = None
        if node == "hull":
            if lod == 0:
                gear = len(g.f)
            lynx_gear(g, lod, closed=True)
        cull(g, node, gear=gear)
        out[node] = g
    plates(out, lod)
    # occlusion per mover, so none leaves a dark print on another: the launcher and its tubes always stay together
    kit.finalize([out["hull"]], 0.0, 1.2)
    kit.finalize([out["arm"]], None, 0.5)
    kit.finalize([out["radar"]], None, 0.5)
    kit.finalize([out["turret"], out["gun"]], None, 0.6)
    for g in out.values():
        tanks.unjitter(g, every=True)
    return out


def unseen(geo, lod):
    """Give the painted faces that show no markings no texels of their own (paint_mask `mask_skip`: plain base paint), so the rest gets more of
    the mask: undersides, what lies deep in the shade, and thin strips (near: under 4.5 cm: window frames, edges), which would each take six texels."""
    skip = set()
    for i, f in enumerate(geo.f):
        part, n = int(round(geo.part[f[0]])), paint_mask._face_normal(geo, i)
        if geo.nmode[i] == "plate" or part not in (0, 2, 3, 7):
            continue
        a, b, c = (geo.v[k] for k in f)
        thin = (b - a).cross(c - a).length / max((b - a).length, (c - b).length, (a - c).length) < {0: 0.02, 1: 0.045, 2: 0.17, 3: 0.3}[lod]
        dim = sum(sum(geo.colours[3 * i + k]) for k in range(3)) / 9.0 < 0.56 and part != 7  # deep in the occlusion: between the wheels, behind the cab
        under = part != 2 and n.z < -0.45
        if (thin or dim or under and (a.z + b.z + c.z) / 3.0 > 0.9) and not _plain(a, b, c):
            continue  # it shows the second or third tone: a skipped face would be base paint there, unlike the other levels
        if thin or dim or under:
            skip.add(i)
    geo.mask_skip = skip


def _plain(a, b, c):
    """True when the face (corners a, b, c) lies in the base camo zone throughout (corners, middle, edge midpoints): skipped, it looks the same
    as painted. The levels differ in which faces are thin or dim, so only such faces may go without texels, or lod2 and lod3 show base paint
    where lod1 shows a band (#262)."""
    m = (a + b + c) / 3.0
    return all(paint_mask.camo_zone(p, KIND) == 0 for p in (a, b, c, m, (a + b) / 2, (b + c) / 2, (c + a) / 2))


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


def _step(k, a, b):
    t = min(1.0, max(0.0, (k - a) / (b - a)))
    return t * t * (3 - 2 * t)


def knuckle(unfold):
    """The launcher's pivot (x, z) in the vehicle's frame at `unfold` (atgm_pose.js knuckleAt)."""
    a = ARM_UP * _step(unfold, *STEPS["arm"])
    rx, rz = KNUCKLE[0] - HINGE[0], KNUCKLE[1] - HINGE[1]
    return HINGE[0] + rx * math.cos(a) + rz * math.sin(a), HINGE[1] - rx * math.sin(a) + rz * math.cos(a)


def pose(objs, unfold=0.0, yaw=0.0, spin=0.6):
    """Pose the objects (check images, renders; in the game atgm_pose.js): the arm up by `unfold` 0..1, the launcher riding on its tip,
    tilted by TILT as the arm rises, turned `yaw` radians (left +) once the arm is up; the radar up, turned `spin` radians."""
    objs["radar"].rotation_euler = (0.0, RADAR_UP * _step(unfold, *STEPS["radar"]), spin * _step(unfold, *STEPS["aim"]))
    a = ARM_UP * _step(unfold, *STEPS["arm"])
    objs["arm"].rotation_euler = (0.0, a, 0.0)  # + about Y: the tip behind the hinge rises
    x, z = knuckle(unfold)
    objs["turret"].location = Vector((x, 0.0, z))
    objs["turret"].rotation_euler = (0.0, -TILT * _step(unfold, *STEPS["arm"]), yaw * _step(unfold, *STEPS["aim"]))
    bpy.context.view_layer.update()


def objects(lod, colours=None, prefix=""):
    """{node: Blender object} of a level, folded, with the node tree."""
    out = {}
    for node, g in built(lod).items():
        out[node] = tanks.make_object_painted(prefix + node, g, Vector(NODES[node][1]), colours)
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
    """assets/ui/units/atgm.png, as tanks.render_ui: 160 x 100, transparent, the near model, ready (so the raised launcher shows)."""
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    sc.render.film_transparent, sc.render.image_settings.color_mode = True, "RGBA"
    if ground is not None:
        ground.hide_render = True
    objs = objects(1, ((1.0, 1.0, 1.0),) + tanks.NEUTRAL_SIDE[1:], "u_")
    pose(objs, 1.0, math.radians(-15))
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
        for k, unfold in enumerate((0.0, 0.42, 1.0)):
            objs = objects(n, tanks.side_colours()[0], "lod%d_%d_" % (n, k))
            pose(objs, unfold, 0.4 if unfold == 1.0 else 0.0)
            objs["hull"].location = (k * 8.0, i * 6.0, 0)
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
        paint_mask.WEAR[KIND] = (0.022, 0.6)  # seen close by: thin worn edges, not patches
        bake([0], mf.mask_png(mf.UNITS, ID, 0), tanks.HUB_MASK_SIZE)
    for n in lods:
        objs = objects(n)
        kit.export(list(objs.values()), glb(n), texcoords=True)
        remove(objs)
    ok = verify(lods)
    if kit.RENDER and 1 in lods:
        buy_picture(cam)
    if "--save-blend" in kit.ARGS:
        save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], lods)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
