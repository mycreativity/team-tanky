"""The Viper (unit id atgm, #262): the missile tank hunter, from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/atgm.py -- \\
        [--no-render] [--save-blend shots/blend/atgm/NN-<step>.blend]

A module of its own beside tanks.py (the pattern of airdefence.py): its launcher rides on an arm. Sculta makes the shapes, one file per node and
per level, tools/sculta/units/atgm/lod<N>/atgm_<node>.sculta (lod2 and lod3: atgm_<node>_lod<N>), in the vehicle's frame as it drives (the
launcher folded flat on the rear deck). This script adds _PART (from the material's name, p<_PART>_<tone>), the baked occlusion, the number and
logo plates, the camouflage and paint mask with their UVs, the node tree and the export. Files as every unit's (model_files.py):
assets/models/units/atgm/atgm_lod1.glb (near), _lod2.glb (medium) and _lod3.glb (far) with one 512 px mask, and assets/ui/units/atgm.png.
The hub model (lod0) is a follow-up of its own.

Nodes (NODES: name -> parent, pivot). How they move: src/render/atgm_pose.js, whose numbers are the twins of those here.
    hull                the car
      arm               about Y at its hinge behind the cab: 0 lying back along the deck, ARM_UP standing up
      turret            the launcher head, pivot the arm's tip (the knuckle) folded. Not a child of the arm: it turns back on the knuckle by the
                        arm's angle, so it stays level; the pose moves it along the arm's arc and turns it about Z to aim
        gun             the four tubes, fixed in the launcher; muzzle: the middle of their mouths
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
LIMITS = {"atgm": (4000, 1600)}  # triangles: lod1, lod2 (#262); lod3: model_files.py LOD3

# ---- the nodes ----
NODES = {  # name -> (parent, pivot in the vehicle's frame, folded)
    "hull": (None, (0.0, 0.0, 0.0)),
    "arm": ("hull", (-0.85, 0.0, 1.4)),
    "turret": ("hull", (-2.75, 0.0, 1.4)),
    "gun": ("turret", (-2.75, 0.0, 1.4)),
}
MUZZLE = (-1.52, 0.0, 1.48)

# ---- the pose (twins of src/render/atgm_pose.js; tests/atgm_pose.test.js keeps them equal) ----
ARM_UP = math.radians(84)
HINGE = (-0.85, 1.4)  # x, z of the arm's hinge
KNUCKLE = (-2.75, 1.4)  # x, z of the arm's tip, folded: the launcher's pivot
STEPS = {"arm": (0.0, 0.85), "aim": (0.85, 1.0)}

WHEELS = [(x, 0.46, 0.46) for x in (1.42, -1.42)]  # x, height, radius


def wheel_shader(c):
    """A tyre with dust on its lower half round an olive rim: what lies within 0.6 of the radius and slopes in or out."""
    x, z, r = min(WHEELS, key=lambda w: abs(w[0] - c.p.x))
    d, dust = math.hypot(c.p.x - x, c.p.z - z) / r, 0.45 * (1.0 - kit.smooth(0.1, 0.7, c.p.z))
    flat = abs(c.fn.y)
    tone = hexc("#6d7159") if d < 0.6 and (flat < 0.93 or d < 0.3) else hexc("#34322f")
    return mul3(kit.lerp3(tone, tanks.TRACK_MUD, dust), kit.lerp(0.5, 1.06, kit.smooth(0.08, 0.6, c.ao)))


TONES = {
    "army": paint(grime=0.22), "army2": paint(tone=mul3(tanks.NEUTRAL, 0.9), grime=0.15), "tube": metal(hexc("#8a8c70"), 0.5), "fit": paint(tone=tanks.NEUTRAL, grime=0.1),
    "wheel": wheel_shader, "deck": paint(tone=mul3(tanks.NEUTRAL, 1.06), grime=0.1, ao_lo=0.72), "steel": metal(tanks.METAL),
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


def cull(geo, node, reach=0.4):
    """Drop the faces no one ever sees: every ray from several points of the face hits the same node within `reach` (a box's foot in what it
    stands on); the wheels' inner sides; the undersides of small parts. Sculta's parts are closed, so there are many. Large undersides stay: the
    shadow pass draws the back faces."""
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
        if n.z < -0.9 and area < 0.1 and True and c.z > 0.1:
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
    """The two-digit number on both sides of the body under the doors, the side's logo on the cab's roof."""
    sh = TONES["army"]
    for s in (1, -1):
        tanks.number_plate(geos["hull"], (0.3, s * 0.823, 0.79), (0, s, 0), 0.22, 0, sh)
    tanks.logo_plate(geos["hull"], (0.36, 0.24, 1.802), (0, 0, 1), 0.4, 0, TONES["army2"], right=(0, -1, 0))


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
    side, top, front = abs(n.y) > 0.6, n.z > 0.7, n.x > 0.6
    if part == 0 and z > 1.18 and -0.7 < x < 1.12:  # the cab: doors, roof seams, the window frames' rims
        if side and z < 1.74:
            if _rect(x, z, -0.5, 0.42, 1.14, 1.68, w) or abs(x - 0.42) < w / 2 and z < 1.7:
                return LINE_G
            if _rect(x, z, -0.16, 0.42, 1.36, 1.6, w):  # the window's frame
                return EDGE_G
            if abs(x - 0.28) < 0.07 and abs(z - 1.29) < 0.022:  # the handle
                return SLAT_G
            if _row(x, z, -0.44, 0.36, 7, 1.18, b):
                return BOLT_G
        elif top and z > 1.76:
            if _rect(x, y, -0.5, 0.66, -0.64, 0.64, w) or _row(x, y, -0.45, 0.6, 8, 0.6, b) or _row(x, y, -0.45, 0.6, 8, -0.6, b):
                return LINE_G
        elif front and z > 1.2:  # round the windscreen
            if abs(y) < w / 2 or _rect(y, z, -0.66, 0.66, 1.26, 1.66, w):
                return EDGE_G
        elif n.x < -0.6:
            if _rect(y, z, -0.38, 0.38, 1.4, 1.7, w):
                return EDGE_G
        return NONE_G
    if part == 0 and x > 0.98 and z > 0.9:  # the bonnet: its panel, hinges, a stencil
        if top or n.z > 0.5:
            if _rect(x, y, 1.08, 1.94, -0.66, 0.66, w) or abs(y) < w / 2 and x < 1.94:
                return LINE_G
            if _row(y, x, -0.6, 0.6, 2, 1.1, 2.2 * b):
                return BOLT_G
            if _stencil(y if True else -y, x, -0.3, 1.5, 0.08, (3, 2)) and y < 0.3:
                return PALE_G
        return NONE_G
    if part == 0 and x > 2.15 and front:  # the nose: the painted grille between the lamps, its frame
        if abs(y) < 0.4 and 0.66 < z < 0.98:
            if _rect(y, z, -0.4, 0.4, 0.66, 0.98, w):
                return LINE_G
            return SLAT_G if ((z - 0.66) / 0.06) % 1.0 < 0.5 else NONE_G
        return NONE_G
    if part == 0 and z < 1.12:  # the body's sides and rear: panel seams, a rear door, a stencil
        if side:
            if abs(z - 0.93) < w / 2 or (abs(x + 0.68) < w / 2 and z > 0.62):
                return LINE_G
            if _row(x, z, -2.15, -0.8, 6, 1.02, b) or _row(x, z, -0.6, 0.85, 7, 1.02, b):
                return BOLT_G
            if _stencil(x if y < 0 else -x, z, -1.95 if y < 0 else 1.3, 0.68, 0.08, (2, 4)):
                return PALE_G
        elif n.x < -0.6:
            if _rect(y, z, -0.5, 0.5, 0.48, 1.06, w):
                return LINE_G
            if abs(y + 0.3) < 0.05 and abs(z - 0.8) < 0.02:
                return SLAT_G
        return NONE_G
    if part == 0 and top and z < 1.2 and x < -0.6:  # the rear deck: tread plate
        return _tread(x, y, texel)
    if part == 2:  # the launcher: the centre block's lid, bolts, the sight's hood
        if top and z > 1.7:
            if _rect(x, y, -3.0, -2.26, -0.44, 0.44, w) or abs(x - 2.63 * -1) < w / 2:
                return LINE_G
            if _row(x, y, -2.98, -2.3, 6, 0.4, b) or _row(x, y, -2.98, -2.3, 6, -0.4, b):
                return BOLT_G
            if -2.2 < x < -1.7 and _rect(x, y, -2.16, -1.74, -0.18, 0.18, w):
                return LINE_G
        if side and x > -2.2 and abs(z - 1.64) < 0.02 and abs(x + 1.95) < 0.16:
            return SLAT_G
        if abs(n.x) > 0.6 and abs(abs(y) - 1.07) < 0.4 and z > 1.42:
            if abs(z - 1.49) < w / 2:
                return LINE_G
        return NONE_G
    if part == 7:  # the tubes: a seam ring near each end, a pale stencil and a line along the top
        for c in (-3.22, -1.68, -2.45):
            if abs(x - c) < w / 2:
                return LINE_G
        c = min((-1.36, -0.78, 0.78, 1.36), key=lambda q: abs(y - q))
        if z > 1.66 and abs(y - c) < 0.15:
            if _stencil(x, y - c, -3.1, -0.04, 0.08, (2, 3)):
                return PALE_G
            if abs(x + 1.84) < 0.03:
                return PALE_G
        if abs(n.y) > 0.75 and z > 1.4 and _stencil(x if y < 0 else -x, z, -3.1 if y < 0 else 2.0, 1.52, 0.1, (4, 2)):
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
    # occlusion per mover, so none leaves a dark print on another: the launcher and its tubes always stay together
    kit.finalize([out["hull"]], 0.0, 1.2)
    kit.finalize([out["arm"]], None, 0.5)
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


def pose(objs, unfold=0.0, yaw=0.0):
    """Pose the objects (check images, renders; in the game atgm_pose.js): the arm up by `unfold` 0..1, the launcher riding on its tip, level,
    turned `yaw` radians (left +) once the arm is up."""
    a = ARM_UP * _step(unfold, *STEPS["arm"])
    objs["arm"].rotation_euler = (0.0, a, 0.0)  # + about Y: the tip behind the hinge rises
    x, z = knuckle(unfold)
    objs["turret"].location = Vector((x, 0.0, z))
    objs["turret"].rotation_euler = (0.0, 0.0, yaw * _step(unfold, *STEPS["aim"]))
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
