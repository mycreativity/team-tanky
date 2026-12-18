"""The repair bay (structure kind repairBay, folder repair_bay, #242), from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/repair_bay.py -- \\
        [--ruin] [--no-render] [--save-blend shots/blend/repair_bay/NN-<step>.blend]

Made as the Tank Works and the Plant (power_buildings.py, whose tones, flag and culling it uses); a module of its own because its arms nest. Sculta
makes the shapes, tools/sculta/buildings/repair_bay/lod<N>/repair_bay_<part>.sculta (lod0, lod2, lod3: _lod<N>): base, lights, and one arm in three
parts (carriage, upper, fore) drawn for the +Y side at x = 0; this script makes the four arms of them. Files: assets/models/buildings/repair_bay/
repair_bay_lod0.glb (hub) with a 1024 px mask, _lod1.glb, _lod2.glb, _lod3.glb with one 1024 px mask, and assets/ui/buildings/repair_bay.png.

Nodes (how the arms move: src/render/repair_arms.js, whose numbers are the twins of those here):
    base        all that stands still: the sun's static caster
    arm_lf, arm_lr, arm_rf, arm_rr    a carriage on the side beam's rail (left +Y, right -Y, front +X, rear -X); slides along X
      arm_*_upper                     the upper arm, about X at the shoulder; at rest 20 degrees out
        arm_*_fore                    the fore arm and the torch, about X at the elbow; at rest 25 degrees in; the tip is 2.45 m from the elbow
    lights      the lit glass of the work lamps, hidden without power (dark glass lies behind it)
    flag        as the Tank Works': pivot on the pole, the cloth _PART 6 and a sticker plate on both sides

The ruin (--ruin makes it alone) goes the way of #255: tools/sculta/buildings/repair_bay/ruin/, power_buildings.py's ruin steps, one node `base`.
"""

import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import airdefence as ad  # noqa: E402  (bake: one mask for several levels)
import buildings as bk  # noqa: E402
import model_files as mf  # noqa: E402
import paint_mask  # noqa: E402
import power_buildings as pb  # noqa: E402
import props as kit  # noqa: E402
import tanks  # noqa: E402

Geo, hexc, mul3 = kit.Geo, kit.hexc, kit.mul3
metal, glow, streaked = tanks.metal, tanks.glow, pb.streaked
ID = "repair_bay"
PARTS = os.path.join(kit.ROOT, "tools", "sculta", "buildings", ID)
LIMITS = {"repair_bay": (6000, 2500)}  # triangles: lod1, lod2 (the owner, 17 December 2026); lod3: model_files.py LOD3
HUB_LIMITS = {"repair_bay": 16000}
MASK_SIZE = 1024

SHOULDER, ELBOW = (3.15, 4.6), (3.834, 2.721)  # y, z on the +Y side
ARMS = {"lf": (2.2, 1), "lr": (-2.2, 1), "rf": (2.2, -1), "rr": (-2.2, -1)}  # x, side
NODES = {"base": (None, (0.0, 0.0, 0.0))}
for _n, (_x, _s) in ARMS.items():
    NODES["arm_" + _n] = (None, (_x, _s * SHOULDER[0], SHOULDER[1]))
    NODES["arm_%s_upper" % _n] = ("arm_" + _n, (_x, _s * SHOULDER[0], SHOULDER[1]))
    NODES["arm_%s_fore" % _n] = ("arm_%s_upper" % _n, (_x, _s * ELBOW[0], ELBOW[1]))
NODES["lights"] = (None, (0.0, 0.0, 0.0))

pb.FLAGS[ID] = {"foot": (-4.6, 3.85, 5.5), "top": 9.0, "cloth": (3.0, 1.9), "dir": -1}
FLAG_AT = (pb.FLAGS[ID]["foot"][0], pb.FLAGS[ID]["foot"][1], pb.FLAGS[ID]["top"] - 0.12)

TONES = dict(pb.TONES, **{
    "floor": streaked(hexc("#74787a"), dirt=0.12), "grate": metal(hexc("#565a5b"), 0.7), "concrete": streaked(hexc("#a39e92")), "robot": streaked(hexc("#ae8a42"), dirt=0.06),
    "yellow": streaked(hexc("#a98a45"), dirt=0.08), "hazard": streaked(hexc("#b08f45"), dirt=0.05), "timber": metal(hexc("#7d6a4c")), "plate": streaked(hexc("#8d9191"), dirt=0.05),
    "primer": streaked(hexc("#70493b"), dirt=0.0), "frame": metal(hexc("#565c60")), "cloth": metal(hexc("#4d5548")),
    "framedim": metal(hexc("#3f4446")), "cables": metal(hexc("#303334")), "pit": metal(hexc("#34373a"), 0.7),  # medium and far, as the near model looks from afar: the grating over its pit, the beams' shaded webs and the cables in their tray, in one tone
})
pb.RUIN_LIMITS[ID] = {1: 2200, 3: 520}  # near under 40 % of lod1, far under the standing lod3
pb.RUIN_GROUND[ID] = lambda g, model, lod: None  # it stands on no plinth: its floor is in the Sculta part


def suffix(lod):
    return "" if lod == 1 else "_lod%d" % lod


def place(geo, part, lod, m=None):
    """Add the Sculta part at level `lod` to `geo`, through the matrix `m` (it may mirror)."""
    m = m or Matrix.Identity(4)
    flip = m.determinant() < 0
    for mat, pos, tris in tanks.sculta_part("%s_%s%s" % (ID, part, suffix(lod)), os.path.join(PARTS, "lod%d" % lod)):
        k, _, tone = mat.partition("_")
        ids = [geo.vert(m @ p, int(k[1:])) for p in pos]
        for a, b, c in tris:
            if flip:
                b, c = c, b
            if (geo.v[ids[b]] - geo.v[ids[a]]).cross(geo.v[ids[c]] - geo.v[ids[a]]).length > 1e-7:
                geo.tri(ids[a], ids[b], ids[c], TONES[tone], "smooth")


# ---------------------------------------------------------------------------
# The mask's markings
# ---------------------------------------------------------------------------

NONE_G, LINE_G, RIM_G, SLAT_G = bk.NONE_G, bk.LINE_G, bk.RIM_G, bk.SLAT_G
PALE_G = 205
LEAN = {"upper": math.radians(20), "fore": math.radians(-25)}


def _marks(p, n, part, texel):
    x, y, z = p.x, p.y, p.z
    if part != 7:
        return NONE_G
    ay, w, b = abs(y), max(0.02, 1.05 * texel), max(0.022, 0.8 * texel)
    rect, row = ad._rect, ad._row
    if n.z > 0.6 and z < 0.32 and ay < 2.75:  # the lane: plates, the grating, wheel marks
        if abs(x) < 3.82 and ay < 0.53:
            if texel > 0.04:  # medium and far: the bars are thinner than a texel, the pit stays the dark strip it is near
                return 40
            return SLAT_G if (x / max(0.12, 2.6 * texel)) % 1.0 < 0.5 or (y / 0.26) % 1.0 < 0.12 else 112
        if abs(x) < 4.7 and (pb._grid(x + 0.0, 1.88, texel, 0.015) or abs(ay - 1.62) < w / 2):
            return LINE_G
        if abs(x) < 4.7 and any(row(x, ay, -4.5, 4.5, 25, v, b) for v in (1.5, 1.74)):
            return RIM_G
        if abs(ay - 1.15) < 0.24 and kit.vnoise(Vector((x * 0.9, y * 6.0, 0.0)), 1.0, 11) > 0.42:  # where the tyres and tracks run
            return 104
        return ad._tread(x, y, texel) if abs(x) < 4.7 and ay > 1.62 else NONE_G
    if abs(ay - 2.58) < 0.12 and z < 0.5:  # the kerbs: hazard stripes
        return 58 if ((x + ay) / 0.5) % 1.0 < 0.5 else NONE_G
    if abs(abs(x) - 4.6) < 0.3 and abs(ay - 3.85) < 0.3 and z > 0.3:  # the posts' guards
        return 58 if ((x + y + z) / 0.36) % 1.0 < 0.5 else NONE_G
    if n.z > 0.6 and z < 0.32:  # the decks: concrete slabs, the rail plates, an outlined bay round each stand
        if abs(ay - 3.12) < 0.24:
            return RIM_G if row(x, ay, -4.1, 4.1, 21, 2.97, b) or row(x, ay, -4.1, 4.1, 21, 3.27, b) else NONE_G
        if pb._grid(x, 2.5, texel, 0.016) or pb._grid(ay - 3.9, 1.1, texel, 0.016):
            return LINE_G
        return 118 if kit.vnoise(Vector((x, y, 0.0)), 1.6, 23) > 0.66 else NONE_G
    if abs(n.z) < 0.3 and z < 0.3:
        return LINE_G if pb._grid(x if abs(n.y) > 0.5 else y, 2.5, texel, 0.016) else NONE_G
    if 2.4 < z < 5.0 and abs(abs(x) - 2.2) < 0.7 or (0.3 < z < 5.0 and abs(abs(x) - 2.2) < 0.5 and 2.6 < ay < 4.1):  # an arm: plates, bolts, a number
        dx = abs(x) - 2.2
        s = math.hypot(ay - SHOULDER[0], z - SHOULDER[1])
        if abs(n.x) > 0.7 and z > 2.7:
            if any(abs(s - q) < w / 2 for q in (0.5, 1.55)):
                return LINE_G
            lean = math.radians(20)
            u, v = (ay - SHOULDER[0]) * math.cos(lean) + (z - SHOULDER[1]) * math.sin(lean), (SHOULDER[1] - z) * math.cos(lean) + (ay - SHOULDER[0]) * math.sin(lean)
            if rect(u, v, -0.1, 0.1, 0.62, 0.98, w) or rect(u, v, -0.08, 0.08, 1.1, 1.42, w):
                return SLAT_G
        if abs(n.y) > 0.6 and z > 2.7 and s < 0.95 and s > 0.6 and abs(dx) < 0.16:
            return 62 if ((dx + z) / 0.16) % 1.0 < 0.5 else NONE_G
        return NONE_G
    if abs(abs(x) - 1.5) < 1.15 and x > 0 and y < -4.1 and z < 1.66:  # the tool cabinet: its drawers
        if n.y > 0.6 and (any(rect(x, z, c - 0.5, c + 0.5, 0.42, 1.62, w) for c in (0.98, 2.02)) or any(abs(z - q) < w / 2 for q in (0.8, 1.1, 1.4))):
            return LINE_G
        return NONE_G
    if x < -3.3 and y < -4.1 and z > 0.3 and z < 1.8:  # the power box: louvres, a warning triangle
        if abs(n.x) > 0.6 and 1.2 < z < 1.6 and abs(y + 4.5) < 0.2:
            return SLAT_G if (z / 0.09) % 1.0 < 0.5 else NONE_G
        if n.y > 0.6 and abs(x + 3.75) < 0.33 and abs(z - 1.07) < w / 2:
            return LINE_G
    if abs(n.y) > 0.6 and 0.4 < z < 1.12 and (abs(x + 3.5) < 0.36 or abs(x - 3.4) < 0.36):  # the welding sets: louvres
        c = -3.5 if x < 0 else 3.4
        return SLAT_G if abs(x - c) < 0.24 and 0.48 < z < 0.66 and (x / 0.07) % 1.0 < 0.5 else NONE_G
    return NONE_G


paint_mask.NO_CAMO.add(ID)
paint_mask.MARKS[ID] = _marks
paint_mask.WEAR[ID] = (0.06, 0.6)
_mask_path = tanks.mask_path
tanks.mask_path = lambda kind, hub=False: mf.mask_png(mf.BUILDINGS, ID, 0 if hub else 1) if kind == ID else _mask_path(kind, hub)


# ---------------------------------------------------------------------------
# Building a level
# ---------------------------------------------------------------------------


def levels():
    return [1] + [n for n in (2, 3) if os.path.isdir(os.path.join(PARTS, "lod%d" % n))]


def has_hub():
    return os.path.isdir(os.path.join(PARTS, "lod0"))


_BUILT = {}


def build(lod):
    """{node: (geo in the building's frame, pivot)} of a level."""
    out = {}
    for node, (_, pivot) in NODES.items():
        g = Geo()
        if node.startswith("arm_"):
            corner = node.split("_")[1]
            x, s = ARMS[corner]
            part = node.split("_")[2] if node.count("_") > 1 else "carriage"
            place(g, part, lod, Matrix.Translation((x, 0, 0)) @ Matrix.Diagonal((1 if x > 0 else -1, s, 1, 1)))
        else:
            place(g, node, lod)
        if node == "base":
            pb.flag_pole(g, ID, max(1, lod))
        if node != "lights":
            pb.cull_buried(g)
        out[node] = (g, Vector(pivot))
    out["flag"] = pb.flag(ID, max(1, lod), follow=True)
    kit.finalize([out["base"][0]], 0.0, 1.6)
    for corner in ARMS:
        for part in ("", "_upper", "_fore"):
            kit.finalize([out["arm_" + corner + part][0]], None, 0.4)
    for node in ("lights", "flag"):
        kit.finalize([out[node][0]], None, 0.5)
    for g, _ in out.values():
        tanks.unjitter(g, every=True)
    return out


def unseen(geo, lod):
    """No texels for what shows no markings (paint_mask `mask_skip`): undersides and thin strips."""
    skip = set()
    for i, f in enumerate(geo.f):
        if geo.nmode[i] == "plate" or int(round(geo.part[f[0]])) not in (0, 7):
            continue
        a, b, c = (geo.v[k] for k in f)
        thin = (b - a).cross(c - a).length / max((b - a).length, (c - b).length, (a - c).length) < {0: 0.02, 1: 0.05, 2: 0.12, 3: 0.2}[lod]
        if thin or paint_mask._face_normal(geo, i).z < -0.6:
            skip.add(i)
    geo.mask_skip = skip


def built(lod):
    """build(), once; the match levels share one mask, the hub has its own. The flag has no place in either (its TEXCOORD_0 is the cloth's own)."""
    if lod not in _BUILT:
        jobs = {0: paint_mask.HUB_REGION} if lod == 0 else {n: r for n, r in enumerate(paint_mask.level_regions(MASK_SIZE, lod3=True), 1) if n in levels()}
        for n, region in jobs.items():
            b = _BUILT[n] = build(n)
            for g, _ in b.values():
                unseen(g, n)
            paint_mask.unwrap(masked_geos(n), region, MASK_SIZE, pack=paint_mask.pack_skyline)
    return _BUILT[lod]


def masked_geos(lod):
    return [g for node, (g, _) in _BUILT[lod].items() if node != "flag"]


def bake(lods):
    for n in lods:
        built(n)
    ad.bake(lods, mf.mask_png(mf.BUILDINGS, ID, 0 if lods == [0] else 1), MASK_SIZE, ID, masked_geos)


def objects(lod, colours=None, prefix=""):
    """{node: Blender object} of a level at rest, with the node tree."""
    out = {}
    for node, (g, pivot) in built(lod).items():
        out[node] = tanks.make_object_painted(prefix + node, g, pivot, colours) if colours else kit.make_object(prefix + node, g, pivot)
    for node, (parent, pivot) in NODES.items():
        if parent:
            out[node].parent = out[parent]
            out[node].location = Vector(pivot) - Vector(NODES[parent][1])
    bpy.context.view_layer.update()
    return out


def glb(lod):
    return mf.glb(mf.model_name(mf.BUILDINGS, ID, lod))


def limit(lod):
    return HUB_LIMITS[ID] if lod == 0 else mf.lod3_limit(mf.BUILDINGS, ID) if lod == 3 else LIMITS[ID][lod - 1]


def verify(lods):
    ok = True
    print("\n%-18s %6s %6s  %s" % ("file", "tris", "limit", "meshes"))
    for n in lods:
        info = kit.inspect_glb(glb(n))
        problems = []
        if set(info["meshes"]) != set(NODES) | {"flag"}:
            problems.append("meshes %s" % sorted(info["meshes"]))
        if info["tris"] > limit(n):
            problems.append("over the limit")
        if info["materials"] != 1 or info["textures"]:
            problems.append("materials %d, textures %d" % (info["materials"], info["textures"]))
        for name, m in info["meshes"].items():
            if m["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART", "TEXCOORD_0", "TEXCOORD_1"}:
                problems.append("%s attributes %s" % (name, sorted(m["attrs"])))
        print("%-18s %6d %6d  %s%s" % ("%s_lod%d" % (ID, n), info["tris"], limit(n), ", ".join("%s %d" % (k, v["tris"]) for k, v in sorted(info["meshes"].items())),
                                       ("  !! " + "; ".join(problems)) if problems else ""))
        ok = ok and not problems
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


def buy_picture(cam):
    """assets/ui/buildings/repair_bay.png: 160 x 100, transparent, the near model with its lights on, in the neutral paint."""
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    sc.render.film_transparent, sc.render.image_settings.color_mode = True, "RGBA"
    if ground is not None:
        ground.hide_render = True
    objs = objects(1, bk.unpainted(tanks.NEUTRAL_SIDE), "u_")
    objs["flag"].name = "flag"
    pb.drop_plates([objs["flag"]])
    bk.masked(objs.values(), ID, "steel")
    root = bpy.data.objects.new("root", None)
    sc.collection.objects.link(root)
    for o in objs.values():
        if o.parent is None:
            o.parent = root
    root.rotation_euler.z = math.radians(212)
    bpy.context.view_layer.update()
    kit.frame_camera(cam, list(objs.values()), elevation=32, res=(160, 100), margin=1.04)
    kit.render(mf.buy_picture(mf.BUILDINGS, ID))
    bpy.data.objects.remove(root)
    kit.remove_objects(list(objs.values()))
    sc.render.film_transparent, sc.render.image_settings.color_mode = False, "RGB"
    if ground is not None:
        ground.hide_render = False


def save_blend(path, lods):
    for i, n in enumerate(lods):
        for o in objects(n, tanks.side_colours()[0], "lod%d_" % n).values():
            if o.parent is None:
                o.location.x += i * 18.0
    for i, n in enumerate(pb.RUIN_LEVELS):
        kit.make_object("%s_ruin_lod%d" % (ID, n), pb.ruin_built(ID)[n], Vector(((len(lods) + i) * 18.0, 0, 0)))
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))


def main():
    cam = kit.setup_scene()
    fine = pb.ruin_files(ID)
    if "--ruin" in kit.ARGS:
        raise SystemExit(0 if fine else 1)
    hub = has_hub()
    lods = levels() + ([0] if hub else [])
    bake(levels())
    if hub:
        bake([0])
    for n in lods:
        objs = objects(n)
        kit.export(list(objs.values()), glb(n), texcoords=True)
        kit.remove_objects(list(objs.values()))
    ok = verify(lods) and fine
    if kit.RENDER:
        buy_picture(cam)
    if "--save-blend" in kit.ARGS:
        save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], lods)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
