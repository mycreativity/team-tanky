"""The Vulture (id airstrike, #437): a large heavy bomber on request, from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/airstrike.py -- \\
        [--hub] [--no-render] [--save-blend shots/blend/airstrike/NN-<step>.blend]

In the way of bomber.py. It is no unit of kinds.js: it never stands on the ground, so it has no wreck, number or wheels. Sculta makes the shapes, per level in
tools/sculta/units/airstrike/lod<N>/: airstrike_body, and for the near level airstrike_door (the left bay door), airstrike_fan and airstrike_bomb, each at its own
origin. This script adds _PART (from the material's name, p<_PART>_<tone>), the baked occlusion, the side's logo on both wings, the camouflage and paint mask with
their UVs, the node tree and the export: assets/models/units/airstrike/airstrike_lod1.glb (near), _lod2.glb (medium) and _lod3.glb (far) with one 512 px mask, and
airstrike_bomb.glb, the falling bomb, on a place of its own in the same mask.

Nodes, near (NODES: name -> parent, pivot, half round): `body`; `door_left` and `door_right`, about x at the belly's edge, 0 shut, OPEN hanging down; `fan_1` to
`fan_4`, about x. The doors share one mesh, and so do the fans. Medium and far have `body` only: the bay is shut and the fans stand still.

The hub model, airstrike_lod0.glb with a 1024 px mask of its own, is not the aircraft (30 m wide): it is what stands on the hangar's lift, a cart with its eight
bombs and a sign that shows what it does (lod0/airstrike_cart_lod0.sculta), one node `hull` as the hangar asks of a unit. `--hub` builds only that.
"""

import math
import os
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import model_files as mf  # noqa: E402
import paint_mask  # noqa: E402
import props as kit  # noqa: E402
import tanks  # noqa: E402
import uav  # noqa: E402  (the shared steps: cull, the marks' helpers)

Geo, hexc, mul3 = kit.Geo, kit.hexc, kit.mul3
paint, metal, glow = tanks.paint, tanks.metal, tanks.glow
ID, KIND = "airstrike", "tank_airstrike"
PARTS = os.path.join(kit.ROOT, "tools", "sculta", "units", ID)
SHOT_DIR = os.path.join(kit.ROOT, "shots", "tanks")
LIMITS = (3000, 1200, 500)  # triangles drawn: lod1 (with both doors and four fans), lod2, lod3 (the design page)

OPEN = math.radians(95)
HINGE = (1.5, 0.75, -1.55)  # the left door's; the right one's is across the body
ENGINES = [(2.3, 5.0, -0.45), (2.3, -5.0, -0.45), (0.4, 9.2, -0.3), (0.4, -9.2, -0.3)]
FAN_X = 1.1  # the fan's disc before its engine's middle
NODES = {"body": (None, (0.0, 0.0, 0.0), 0), "door_left": ("body", HINGE, 0), "door_right": ("body", (HINGE[0], -HINGE[1], HINGE[2]), 1)}
NODES.update({"fan_%d" % (i + 1): ("body", (x + FAN_X, y, z), 0) for i, (x, y, z) in enumerate(ENGINES)})
MESH_OF = {"door_left": "door", "door_right": "door", "fan_1": "fan", "fan_2": "fan", "fan_3": "fan", "fan_4": "fan"}
BOMB_AT = (0.0, 0.0, -20.0)  # where the bomb is painted: clear of the body, whose marks go by place

TONES = {
    "army": paint(grime=0.0, ao_lo=0.72), "army2": paint(tone=mul3(tanks.NEUTRAL, 0.93), grime=0.0, ao_lo=0.72), "cowl": paint(tone=mul3(tanks.NEUTRAL, 1.0), grime=0.0, ao_lo=0.7),
    "steel": metal(hexc("#a9aaa5"), 0.8), "steel2": metal(hexc("#5d6062"), 0.8), "burnt": metal(hexc("#4a4541"), 0.8), "dark": metal(hexc("#1b1d1e"), 0.8),
    "glass": glow(tanks.GLASS), "rearlamp": glow(tanks.REAR_LAMP), "accent": paint(tone=hexc("#e6e6e6"), grime=0.0, ao_lo=0.8), "yellow": paint(tone=hexc("#d8ab1c"), grime=0.0, ao_lo=0.8),
}

HUB_LIMIT = 16000  # triangles of the cart with its sign (the design page)
_army, _dust = mul3(tanks.NEUTRAL, 0.92), lambda lo, hi: lambda z: 1.0 - kit.smooth(lo, hi, z)
_wheel = lambda tone, dust: lambda c: mul3(kit.lerp3(tone, tanks.TRACK_MUD, dust * _dust(0.05, 0.7)(c.p.z)), kit.lerp(0.5, 1.06, kit.smooth(0.08, 0.6, c.ao)))  # noqa: E731
HUB_TONES = {
    "army": paint(tone=_army, grime=0.2, ao_lo=0.6), "army2": paint(tone=mul3(tanks.NEUTRAL, 0.84), grime=0.2, ao_lo=0.6), "bomb": paint(tone=hexc("#6b7150"), grime=0.0, ao_lo=0.55),
    "accent": TONES["accent"], "yellow": TONES["yellow"], "board": paint(tone=hexc("#d9a516"), grime=0.0, ao_lo=0.85), "floor": paint(tone=hexc("#5d5a4c"), grime=0.0, ao_lo=0.5),
    "tyre": _wheel(hexc("#34322f"), 0.45), "rim": _wheel(hexc("#6d7159"), 0.3), "nut": _wheel(hexc("#a3a495"), 0.2),
    "steel": metal(hexc("#8f908b"), 0.7), "steel2": metal(hexc("#4d5153"), 0.6), "dark": metal(hexc("#26292a"), 0.6), "saddle": metal(hexc("#34373a"), 0.55), "fin": metal(hexc("#5f6552"), 0.6),
    "brass": metal(hexc("#a8894a"), 0.8), "strap": metal(hexc("#8d8058"), 0.75), "hose": metal(hexc("#1c1c1b"), 0.8), "rearlamp": glow(tanks.REAR_LAMP), "lamp": glow(tanks.LAMP),
    "ink": metal(hexc("#191a1a"), 0.85), "red": metal(hexc("#b3261b"), 0.9), "flame": metal(hexc("#f0a528"), 0.9),
}


# ---------------------------------------------------------------------------
# From Sculta to the kit
# ---------------------------------------------------------------------------


def place(part, lod, at=(0.0, 0.0, 0.0)):
    """Sculta part `part` of level `lod` as a Geo, moved to `at`."""
    geo = Geo()
    for mat, pos, tris in tanks.sculta_part("%s_%s%s" % (ID, part, "" if lod == 1 else "_lod%d" % lod), os.path.join(PARTS, "lod%d" % lod)):
        p, _, tone = mat.partition("_")
        ids = [geo.vert(q + Vector(at), int(p[1:])) for q in pos]
        for a, b, c in tris:
            if (geo.v[ids[b]] - geo.v[ids[a]]).cross(geo.v[ids[c]] - geo.v[ids[a]]).length > 1e-7:
                geo.tri(ids[a], ids[b], ids[c], (TONES if lod else HUB_TONES)[tone], "smooth")
    return geo


def logos(geo):
    """The side's logo on both wings, front up as seen from above, between the inner and the outer engine: on the wing's flat back, lifted clear of its slight twist."""
    bvh = BVHTree.FromPolygons(geo.v, geo.f, all_triangles=True)
    size, half = 1.75, 1.75 / 2
    for s in (1, -1):
        x, y = -0.15, s * 6.9
        pts = [bvh.ray_cast(Vector((x + a * half, y + b * half, 5.0)), Vector((0, 0, -1)))[0] for a in (-1, 1) for b in (-1, 1)]
        n = (pts[3] - pts[0]).cross(pts[2] - pts[1])
        n = n.normalized() * (1 if n.z > 0 else -1)
        mid = sum(pts, Vector()) / 4
        grid = [bvh.ray_cast(Vector((x + a * half / 4, y + b * half / 4, 5.0)), Vector((0, 0, -1)))[0] for a in range(-4, 5) for b in range(-4, 5)]  # the far wing has a ridge under it
        tanks.logo_plate(geo, mid + n * (max((p - mid).dot(n) for p in grid) + 0.01), n, size, 0, TONES["army"], right=(0, -1, 0))


# ---------------------------------------------------------------------------
# The mask's markings (G), functions of the place on the aircraft
# ---------------------------------------------------------------------------

NONE_G, LINE_G, SLAT_G, BOLT_G, EDGE_G = paint_mask.NONE_G, paint_mask.LINE_G, paint_mask.SLAT_G, paint_mask.BOLT_G, paint_mask.EDGE_G
PALE_G = 205  # worn white stencil marks
_rect, _row = uav._rect, uav._row


def _wing(x, ay, w, b, top):
    """The wing's skin: flaps, ailerons, spoilers, slats, the sheets' seams, a walkway."""
    le, te = 4.6 - 6.2 / 14 * ay, -1.4 - 0.05 * ay if ay < 4 else -1.6 - 0.2 * (ay - 4)
    c = le - te
    k = (x - te) / c  # 0 the trailing edge, 1 the nose
    near = lambda v, at: abs(v - at) < w / 2  # noqa: E731
    if ay < 13.6 and near(x, te + 0.27 * c) or k < 0.27 and any(near(ay, y) for y in (1.7, 5.0, 8.4, 8.8, 13.6)):
        return LINE_G  # flaps to 8.4 m, the aileron outside
    if near(x, le - 0.12 * c):
        return LINE_G
    if k > 0.88:
        return LINE_G if any(near(ay, y) for y in (3.2, 6.0, 9.2, 12.0)) else EDGE_G  # the slats, their paint worn by the air
    if not top:
        return NONE_G
    if 2.0 < ay < 8.2 and 0.27 < k < 0.4:  # spoilers
        return LINE_G if any(near(ay, y) for y in (2.05, 3.6, 5.1, 6.6, 8.15)) else NONE_G
    if 2.0 < ay < 8.2 and near(x, te + 0.4 * c) or any(near(ay, y) for y in (3.2, 5.6, 8.4, 11.2)):
        return LINE_G
    if _row(ay, x - te - 0.62 * c, 1.8, 13.6, 34, 0.0, b):
        return BOLT_G
    if _rect(x, ay, te + 0.46 * c, te + 0.56 * c, 1.7, 3.0, w):  # the walkway at the root
        return PALE_G
    return NONE_G


def _marks(p, n, part, texel):
    x, y, z, ay = p.x, p.y, p.z, abs(p.y)
    w, b = max(0.05, 1.1 * texel), max(0.045, 0.9 * texel)
    if part != 0 or z < -10:
        return NONE_G
    near = lambda v, at: abs(v - at) < w / 2  # noqa: E731
    if x < -5.4 and z > 1.0 and ay < 0.3:  # the fin: its rudder in two parts, a seam
        le, te = -5.6 - (z - 0.3) * 1.4 if z < 1.3 else -7.0 - (z - 1.3) * 0.71, -10.65 - 0.08 * (z - 1.0)
        hinge = te + 0.3 * (le - te)
        return LINE_G if near(x, hinge) or x < hinge and near(z, 2.7) or x > hinge and near(z, 3.4) else NONE_G
    if x < -7.4 and ay > 0.45 and 0.0 < z < 0.6:  # the tail plane: its elevators
        le, te = -7.6 - 2.0 / 5.2 * ay, -10.4 - 0.6 / 5.2 * ay
        return LINE_G if near(x, te + 0.32 * (le - te)) or x < te + 0.32 * (le - te) and near(ay, 3.0) or near(ay, 1.3) and x > te + 0.32 * (le - te) else NONE_G
    if ay > 1.36 and z > 0.42 + 0.02 * ay and abs(n.z) > 0.3 and not (ay > 4 and z < 0.55):
        return _wing(x, ay, w, b, n.z > 0)
    if ay > 4.0:  # an engine: where its cowl opens
        ex = 2.3 if ay < 7 else 0.4
        return LINE_G if near(x, ex + 0.75) or near(x, ex - 0.1) or -0.1 < x - ex < 0.75 and near(ay, 5.0 if ay < 7 else 9.2) and z > 0 else NONE_G
    # the body: rings where its sections join, a seam along both shoulders, hatches on the back
    if any(near(x, s) for s in (8.35, 6.9, 4.9, 2.4, -0.4, -2.9, -5.2, -7.4, -9.4)):
        return LINE_G
    if z > 0 and near(ay, 0.62) and -5.2 < x < 4.9:
        return LINE_G
    if n.z > 0.5:
        if _rect(x, y, -2.4, -1.5, -0.32, 0.32, w) or _rect(x, y, 0.4, 1.7, -0.32, 0.32, w):
            return LINE_G
        if _rect(x, y, 7.55, 8.2, -0.24, 0.24, w) or near(y, 0.0) and 7.55 < x < 8.2:  # where a tanker's boom goes in
            return PALE_G
    if any(_row(ay, x - s, 0.0, 1.45, 9, 0.12, b) for s in (6.9, 4.9, -5.2)):
        return BOLT_G
    return NONE_G


def _cart_marks(p, n, part, texel):
    """The hub model's: a locker door's outline and screws, the frame's bolts, tread on the deck, the bombs' joints."""
    x, y, z, ay = p.x, p.y, p.z, abs(p.y)
    w, b = max(0.014, 2.0 * texel), max(0.014, 1.6 * texel)
    if part == 7:
        if z > 0.85 and x > -2:  # a bomb: the seams where its tail cone and its nose join
            k = min((x + 0.55, x - 1.65), key=abs)
            return LINE_G if min(abs(k + 0.36), abs(k - 0.47)) < w / 2 else NONE_G
        return uav._tread(x, y, texel) if n.z > 0.7 and z < 0.8 else NONE_G
    if part != 0:
        return NONE_G
    if abs(n.y) > 0.7 and z < 0.76:
        if ay > 1.1 and 0.2 < z < 0.64:
            return LINE_G if _rect(x, z, -0.24, 1.24, 0.255, 0.585, w) else BOLT_G if _row(x, z, -0.2, 1.2, 9, 0.232, b) else NONE_G
        if 0.8 < ay < 0.9 and z > 0.5:
            return BOLT_G if _row(x, z, -1.8, 2.8, 24, 0.7, b) or _row(x, z, -1.8, 2.8, 24, 0.575, b) else NONE_G
    return NONE_G


paint_mask.MARKS[KIND] = _marks
paint_mask.WEAR[KIND] = (0.07, 0.35)
CART = KIND + "_cart"  # the hub model's mask: the same camouflage in patches for a cart of 5 m instead of 30 m of wing
paint_mask.CAMO[CART] = {**paint_mask.CAMO[KIND], "cell": 1.1}
paint_mask.MARKS[CART], paint_mask.WEAR[CART] = _cart_marks, paint_mask.WEAR[KIND]


# ---------------------------------------------------------------------------
# Building a level
# ---------------------------------------------------------------------------

_BUILT = {}


def build(lod):
    """{mesh: geo} at level `lod`, each at its own origin but for the bomb (BOMB_AT). The occlusion of each alone."""
    out = {"body": place("body", lod)}
    if lod == 1:
        out.update(door=place("door", 1), fan=place("fan", 1), bomb=place("bomb", 1, BOMB_AT))
    for name, g in out.items():
        uav.cull(g, name, 3.0)  # the wings, pylons and domes go deep into the body
    logos(out["body"])
    for name, g in out.items():
        kit.finalize([g], None, 1.0 if name == "body" else 0.3)
        if name == "door":  # it opens: both sides are seen, neither lies in a corner
            g.colours = [mul3(tanks.NEUTRAL, 0.8)] * len(g.colours)
        for i, f in enumerate(g.f):  # rounded skin has no edges that chip: only the wings', the tail's and the fin's do
            if g.nmode[i] != "plate" and (name == "bomb" or name == "body" and all(abs(g.v[k].y) < 1.5 and g.v[k].z < 1.6 and (g.v[k].x > -7.4 or abs(g.v[k].y) < 0.9) for k in f)):
                g.nmode[i] = "soft"
        tanks.unjitter(g, every=True)
    return out


def build_hub():
    """The cart with its bombs and the sign as one Geo, unwrapped over a 1024 px mask of its own; the side's logo on both locker doors."""
    if 0 not in _BUILT:
        g = place("cart", 0)
        uav.cull(g, "cart", 1.2)
        for s in (1, -1):
            tanks.logo_plate(g, (0.5, s * 1.163, 0.42), (0, s, 0), 0.31, 0, HUB_TONES["army2"])
        kit.finalize([g], None, 0.6)
        tanks.unjitter(g, every=True)
        paint_mask.unwrap([g], paint_mask.HUB_REGION, tanks.HUB_MASK_SIZE, pack=paint_mask.pack_skyline)
        _BUILT[0] = {"hull": g}
    return _BUILT[0]["hull"]


def hub():
    """airstrike_lod0.glb and its mask; False when something is wrong with it."""
    geo, path = build_hub(), mf.mask_png(mf.UNITS, ID, 0)
    img = paint_mask.bake_mask([geo], [], CART, path, size=tanks.HUB_MASK_SIZE)
    paint_mask.write_preview(os.path.join(SHOT_DIR, "%s_lod0_mask_channels.png" % ID), img, tanks.HUB_MASK_SIZE)
    o = tanks.make_object_painted("hull", geo, Vector((0.0, 0.0, 0.0)), None)
    kit.export([o], glb(0), texcoords=True)
    tanks.remove_tank([o])
    info = kit.inspect_glb(glb(0))
    m = info["meshes"].get("hull", {"attrs": set(), "bad_normals": 0, "lo": [0], "hi": [0]})
    ok = info["tris"] <= HUB_LIMIT and set(info["meshes"]) == {"hull"} and m["attrs"] == {"POSITION", "NORMAL", "COLOR_0", "_PART", "TEXCOORD_0", "TEXCOORD_1"} and not m["bad_normals"]
    print("%-18s %6d %6d  %s  box %s..%s" % (ID + "_lod0", info["tris"], HUB_LIMIT, "OK" if ok else "!! %s" % info, [round(v, 2) for v in m["lo"]], [round(v, 2) for v in m["hi"]]))
    return ok


def unseen(geo, name):
    """Painted faces nobody sees from above get no texels of their own, so the rest gets more of the mask: they keep the plain base paint."""
    skip = set()
    for i, f in enumerate(geo.f):
        if geo.nmode[i] == "plate" or int(round(geo.part[f[0]])) not in (0, 7):
            continue
        a, b, c = (geo.v[k] for k in f)
        high = (b - a).cross(c - a).length / max((b - a).length, (c - b).length, (a - c).length)
        if name == "door" or paint_mask._face_normal(geo, i).z < -0.35 or high < 0.04:
            skip.add(i)
    geo.mask_skip = skip


def built(lod):
    """build(), once: the three levels unwrapped into their regions of one 512 px mask."""
    if lod not in _BUILT:
        for n, region in enumerate(paint_mask.level_regions(lod3=True), 1):
            b = _BUILT[n] = build(n)
            for name, g in b.items():
                unseen(g, name)
            paint_mask.unwrap(list(b.values()), region, paint_mask.SIZE, pack=paint_mask.pack_skyline)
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


def pose(objs, doors=0.0, spin=0.0):
    """Pose the objects (check images, renders): the doors open by `doors` 0..1, the fans turned `spin` radians."""
    for name, o in objs.items():
        o.rotation_mode = "XYZ"
        if name.startswith("door"):  # half round about z first, so both swing down with the same sign
            o.rotation_euler = (OPEN * doors, 0.0, math.pi * NODES[name][2])
        elif name.startswith("fan"):
            o.rotation_euler = (spin, 0.0, 0.0)
    bpy.context.view_layer.update()


def objects(lod, colours=None, prefix=""):
    """{node: Blender object} of a level, the bay shut, with the node tree; nodes of one kind share their mesh."""
    out, mesh, b = {}, {}, built(lod)
    for node, (parent, at, _half) in NODES.items():
        name = MESH_OF.get(node, node)
        if name not in b:
            continue
        if name in mesh:
            o = mesh[name].copy()
            o.name = prefix + node
            bpy.context.scene.collection.objects.link(o)
        else:
            o = mesh[name] = tanks.make_object_painted(prefix + node, b[name], Vector((0.0, 0.0, 0.0)), colours)
        out[node] = o
        if parent:
            o.parent = out[parent]
            o.location = Vector(at)
    pose(out)
    return out


def glb(lod):
    return mf.glb(mf.model_name(mf.UNITS, ID, lod))


def bomb_glb():
    return mf.glb("%s/%s/%s_bomb" % (mf.UNITS, ID, ID))


def export_bomb():
    o = kit.make_object("bomb", built(1)["bomb"], Vector(BOMB_AT))
    o.location = (0.0, 0.0, 0.0)
    kit.export([o], bomb_glb(), texcoords=True)
    tanks.remove_tank([o])


def clearances():
    """The doors pass through nothing over their whole travel, and the fans turn free in their engines."""
    from mathutils import Matrix
    b, bad = built(1), []
    body = BVHTree.FromPolygons(b["body"].v, b["body"].f, all_triangles=True)
    tree = lambda name, m: BVHTree.FromPolygons([m @ v for v in b[name].v], b[name].f, all_triangles=True)  # noqa: E731
    for node, (parent, at, half) in NODES.items():
        name = MESH_OF.get(node)
        if not name:
            continue
        for k in range(0, 21):
            turn = Matrix.Rotation(OPEN * k / 20 if name == "door" else math.radians(45) * k / 20, 4, "X")
            if tree(name, Matrix.Translation(Vector(at)) @ Matrix.Rotation(math.pi * half, 4, "Z") @ turn).overlap(body):
                bad.append("%s touches the body at step %d" % (node, k))
                break
    return bad


def verify():
    ok, box = True, None
    print("\n%-18s %6s %6s  %s" % ("file", "tris", "limit", "meshes"))
    for n in (1, 2, 3):
        info = kit.inspect_glb(glb(n))
        problems = clearances() if n == 1 else []
        if set(info["meshes"]) != (set(NODES) if n == 1 else {"body"}):
            problems.append("meshes %s" % sorted(info["meshes"]))
        if info["tris"] > LIMITS[n - 1]:
            problems.append("over the limit")
        body = info["meshes"]["body"]
        size = [round(v, 2) for v in body["lo"] + body["hi"]]
        box = box or size
        if any(abs(a - b) > 0.06 for a, b in zip(size, box) if a != size[1]):  # the chin's eye and the belly are near's own
            problems.append("box %s, near %s" % (size, box))
        for name, m in info["meshes"].items():
            if m["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART", "TEXCOORD_0", "TEXCOORD_1"}:
                problems.append("%s attributes %s" % (name, sorted(m["attrs"])))
            if m["bad_normals"]:
                problems.append("%s: %d non-unit normals" % (name, m["bad_normals"]))
        print("%-18s %6d %6d  %s%s" % ("%s_lod%d" % (ID, n), info["tris"], LIMITS[n - 1], ", ".join("%s %d" % (k, v["tris"]) for k, v in sorted(info["meshes"].items())),
                                       ("  !! " + "; ".join(problems)) if problems else ""))
        ok = ok and not problems
    print("%-18s %6d" % (ID + "_bomb", kit.inspect_glb(bomb_glb())["tris"]))
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


def camo_share():
    """The share of the near model's painted skin per camouflage tone (paint_mask.py CAMO: about 45 / 35 / 20 %)."""
    area = [0.0, 0.0, 0.0]
    g = built(1)["body"]
    for i, f in enumerate(g.f):
        if i in g.mask_skip or int(round(g.part[f[0]])) != 0:
            continue
        a, b, c = (g.v[k] for k in f)
        s = (b - a).cross(c - a).length / 2
        for u, v in ((0.33, 0.33), (0.6, 0.2), (0.2, 0.6), (0.2, 0.2), (0.1, 0.45), (0.45, 0.1), (0.45, 0.45)):
            area[paint_mask.camo_zone(a + (b - a) * u + (c - a) * v, KIND)] += s
    return [round(100 * a / sum(area)) for a in area]


def wing_specks():
    """How restless the camouflage is on top of the wings: the half metres where the first tone meets the third (a hairline of the second shows there) and those in a patch under 3 m2."""
    z = {}
    for j in range(-28, 29):
        ay = abs(j) / 2
        for i in range(-8, 10):
            if -1.6 - 0.2 * max(0, ay - 4) < i / 2 < 4.6 - 6.2 / 14 * ay and ay > 1.4:
                z[i, j] = paint_mask.camo_zone((i / 2, j / 2, 0.98), KIND)
    near = lambda i, j: [k for k in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)) if k in z]  # noqa: E731
    bad = sum(1 for k in z for m in near(*k) if z[k] == 0 and z[m] == 2)
    left = set(z)
    while left:
        patch, todo = set(), [left.pop()]
        while todo:
            k = todo.pop()
            patch.add(k)
            for m in near(*k):
                if m in left and z[m] == z[k]:
                    left.remove(m)
                    todo.append(m)
        bad += len(patch) if len(patch) < 12 else 0
    return bad


def main():
    cam = kit.setup_scene()  # noqa: F841
    if "--seeds" in kit.ARGS:  # a camouflage whose tones have about the shares of the others'
        best = []
        built(1)
        for seed in range(1, 121):
            paint_mask.CAMO[KIND]["seed"] = seed
            c = camo_share()
            best.append((abs(c[0] - 45) + abs(c[1] - 35) + abs(c[2] - 20) + wing_specks(), seed, c))
        print("SEEDS", sorted(best)[:8])
        return
    if not hub():
        raise SystemExit(1)
    if "--hub" in kit.ARGS:
        return
    bake([1, 2, 3], mf.mask_png(mf.UNITS, ID, 1), paint_mask.SIZE)
    print("camouflage", camo_share())
    for n in (1, 2, 3):
        objs = objects(n)
        kit.export(list(objs.values()), glb(n), texcoords=True)
        tanks.remove_tank(list(objs.values()))
    export_bomb()
    ok = verify()
    if "--save-blend" in kit.ARGS:
        path = os.path.abspath(kit.ARGS[kit.ARGS.index("--save-blend") + 1])
        for n in (1, 2, 3):
            objs = objects(n, tanks.side_colours()[0], "lod%d_" % n)
            pose(objs, 0.5)
            objs["body"].location = (0.0, 36.0 * n, 0.0)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=path)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
