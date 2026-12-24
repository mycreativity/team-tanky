"""The Armadillo (unit id picket, #431; wiki Spec-2026-12-23-armadillo-design), from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/picket.py -- \\
        [--no-render] [--hub] [--save-blend shots/blend/picket/NN-<step>.blend] [--check] [--seeds]

Built with the Viper's module (atgm.py), as the Gecko's (laser.py): this one gives it another unit's names, nodes, plates and marks. Parts:
tools/sculta/units/picket/lod<N>/picket_{hull,turret,gun}*.sculta, in the vehicle's frame. The running gear is the Lynx's, GEAR_SCALE of its length and
height. Nodes: hull > turret > gun > muzzle.

The bank of earth it digs itself in behind is a part of the hull's mesh, _PART EARTH (17): stored RISE m under its place, so it lies under the ground while
the unit drives, and the game's shader lifts it by the digging (src/render/tank_view.js, src/render/picket_pose.js), so it costs no draw call. Its colour is
its own (no camo, no mask). The hub model has none: it never digs. `--check` writes check pictures to shots/tanks/picket_check_*.png, driving and dug in.
"""

import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import atgm as base  # noqa: E402
import model_files as mf  # noqa: E402
import paint_mask  # noqa: E402
import props as kit  # noqa: E402
import tanks  # noqa: E402

ID, KIND = "picket", "tank_picket"
NODES = {"hull": (None, (0.0, 0.0, 0.0)), "turret": ("hull", (0.55, 0.0, 1.16)), "gun": ("turret", (1.05, 0.0, 1.58))}
MUZZLE = (2.05, 0.0, 1.58)
GEAR_SCALE, GEAR_DX = 0.88, -0.14  # the Lynx's running gear: its length and height; its width stays
EARTH, SINK, RISE = 17, 0.55, 1.7  # the bank's _PART; how deep the hull sinks; how far under its place the bank is stored (twins: src/render/picket_pose.js)

base.ID, base.KIND = ID, KIND
base.PARTS = os.path.join(kit.ROOT, "tools", "sculta", "units", ID)
HUB_LIMITS = {"picket": 16000}  # triangles (the design page)
LIMITS = {"picket": (3500, 1400)}  # lod1, lod2; lod3: model_files.py LOD3
base.HUB_LIMITS, base.LIMITS = HUB_LIMITS, LIMITS
base.NODES, base.MUZZLE = NODES, MUZZLE
paint_mask.DEAD_PARTS |= {EARTH}
base.TONES.update({
    "fit": tanks.paint(tone=tanks.NEUTRAL, grime=0.1),
    "army": tanks.paint(grime=0.2, ao_lo=0.7), "army2": tanks.paint(tone=kit.mul3(tanks.NEUTRAL, 0.94), grime=0.14, ao_lo=0.7),
    "shell": tanks.paint(tone=kit.mul3(tanks.NEUTRAL, 1.2), grime=0.0, ao_lo=0.62),  # the round back a little lighter, every second plate less, so its ribs read from far
    "shell2": tanks.paint(tone=kit.mul3(tanks.NEUTRAL, 1.02), grime=0.0, ao_lo=0.62),
    "edge": tanks.metal(kit.hexc("#8b8a83"), 0.7),
})


def gear(geo, lod):
    """The Lynx's running gear (as atgm.lynx_gear), GEAR_SCALE of its length and height (the Gecko's way, laser.py)."""
    src = kit.Geo()
    keep, base.GEAR_DX = base.GEAR_DX, 0.0
    _lynx_gear(src, lod, closed=lod == 0)
    base.GEAR_DX = keep
    ids, shaders = [], {}

    def scaled(shader):  # its shaders know the wheels by their place on the Lynx
        def shade(c):
            p = c.p
            c.p = Vector(((p.x - GEAR_DX) / GEAR_SCALE, p.y, p.z / GEAR_SCALE))
            try:
                return shader(c)
            finally:
                c.p = p
        return shade
    for v, part in zip(src.v, src.part):
        ids.append(geo.vert(Vector((v.x * GEAR_SCALE + GEAR_DX, v.y, v.z * GEAR_SCALE)), part))
    for i, f in enumerate(src.f):
        sh = src.shader[i]
        geo.f.append(tuple(ids[k] for k in f))
        geo.shader.append(shaders.setdefault(id(sh), scaled(sh)))
        geo.nmode.append(src.nmode[i])
        geo.cid.append(src.cid[i])
    geo.uv += src.uv
    geo.uv2 += src.uv2


_lynx_gear, base.lynx_gear = base.lynx_gear, gear

EARTH_DARK, EARTH_LIGHT = kit.hexc("#574329"), kit.hexc("#86703f")


def _lump(x, y):
    """-1..1, the lumps in the thrown-up earth; the same at every level."""
    return (math.sin(3.1 * x + 1.3) * math.sin(2.7 * y + 0.4) + 0.6 * math.sin(6.3 * x - 4.1 * y)) / 1.6


def _earth(c):
    k = 0.5 + 0.35 * _lump(1.7 * c.p.x, 1.7 * c.p.y) + 0.35 * (c.fn.z - 0.6)
    return kit.lerp3(EARTH_DARK, EARTH_LIGHT, max(0.0, min(1.0, k)))


def bank(geo, lod):
    """The bank of earth: a horseshoe round the front and the sides, open behind, highest ahead of the blade, lumpy. Heights over the ground, dug in."""
    n = {1: 26, 2: 13, 3: 8}[lod]
    rows = []
    for i in range(n + 1):
        u = 2.0 * i / n - 1.0  # -1 the right end behind, 0 ahead, 1 the left end
        a = u * math.radians(146)
        ca, sa = math.cos(a), math.sin(a)
        end = max(0.0, abs(u) - 0.72) / 0.28  # it runs out behind
        wob = _lump(2.1 * ca, 2.1 * sa)
        high = (0.36 + 0.36 * max(0.0, ca) ** 0.8) * (1.0 - 0.8 * end) * (1.0 + 0.2 * wob)

        def at(r, z):
            return Vector((0.05 + ca * r * (1.26 if ca > 0 else 1.12), sa * r, z + SINK - RISE))
        wide = (1.0 - 0.35 * end) * (1.0 + 0.09 * wob)
        ring = [(1.62, -0.25), (1.62 + 0.46 * wide, high), (1.62 + 0.86 * wide, 0.55 * high * (1.0 - 0.25 * wob)), (1.62 + (1.62 if lod == 3 else 1.5) * wide, -0.4)]  # the far one's few corners reach a little further: the same outer box
        if lod == 3:
            del ring[2]
        rows.append([geo.vert(at(r, z), EARTH) for r, z in ring])
    for i in range(n):
        for j in range(len(rows[0]) - 1):
            a, b, c, d = rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]
            geo.tri(a, b, c, _earth, "smooth")
            geo.tri(a, c, d, _earth, "smooth")


NUMBER = (-0.35, 0.65, 0.24)  # the number plates on the skirts: x, z, height


def plates(geos, lod):
    """The two-digit number on both skirts, the side's logo on the crown of the third plate."""
    sh = base.TONES["army"]
    for s in (1, -1):
        tanks.number_plate(geos["hull"], (NUMBER[0], s * 1.329, NUMBER[1]), (0, s, 0), NUMBER[2], 0, sh)
    slope = Vector((-0.047, 0.0, 1.0)).normalized()
    tanks.logo_plate(geos["hull"], (-1.3, 0.0, 1.362), tuple(slope), 0.4, 0, base.TONES["shell"], right=(0, -1, 0))  # read with the front up


base.plates = plates


def build(lod):
    """{node: geo} at level `lod`, in the vehicle's frame, driving."""
    out = {}
    for node in NODES:
        g = out[node] = kit.Geo()
        base.place(g, node, lod)
        first = None
        if node == "hull":
            if lod == 0:
                first = len(g.f)  # the running gear, seen from inside and from below on the hub (#479)
            gear(g, lod)
        base.cull(g, node, gear=first)
    plates(out, lod)
    if lod:
        bank(out["hull"], lod)
    kit.finalize([out["hull"]], 0.0, 1.2)
    kit.finalize([out["turret"], out["gun"]], None, 0.6)
    for g in out.values():
        tanks.unjitter(g, every=True)
    return out


def pose(objs, *_, yaw=0.0, **__):
    """Turn the turret `yaw` radians (left +)."""
    objs["turret"].rotation_euler = (0.0, 0.0, yaw)
    bpy.context.view_layer.update()


def unseen(geo, lod):
    return set()


base.build, base.pose, base.unseen = build, pose, unseen
_bake = base.bake
base.bake = lambda lods, path, size: _bake(lods, path, size, kind=KIND)  # its default is the Viper's


# ---------------------------------------------------------------------------
# The mask's markings (G), functions of the place in the vehicle's frame
# ---------------------------------------------------------------------------

LIPS = (-0.42, -1.04, -1.62)  # x of the rear edges of the first three plates


def _marks(p, n, part, texel):
    x, y, z = p.x, p.y, p.z
    hub = texel < 0.0125  # only the hub's mask is that fine
    if hub:
        seam = lambda d: paint_mask._hub_seam(d, texel)  # noqa: E731
        bolt = lambda u, u0, pitch, v: paint_mask._hub_bolt(paint_mask._along(u, u0, pitch), v, texel)  # noqa: E731
    else:
        w, b = max(0.018, 1.05 * texel), max(0.018, 0.8 * texel)
        seam = lambda d: base.LINE_G if abs(d) < w / 2 else None  # noqa: E731
        bolt = lambda u, u0, pitch, v: base.BOLT_G if math.hypot(paint_mask._along(u, u0, pitch), v) < b else None  # noqa: E731
    side, top, g = abs(n.y) > 0.9, n.z > 0.7, None
    first = paint_mask._first
    if part == 0 and side and abs(y) > 1.3:  # the skirts: panel seams, bolts, a stencil
        g = first(seam(x + 1.0), seam(x - 0.3), bolt(x, -1.8, 0.24, z - 0.79) if x < 1.2 else None)
        if g is None and base._stencil(x if y < 0 else -x, z, -1.75 if y < 0 else -1.05, 0.58, 0.07, (2, 3)):
            g = base.PALE_G
    elif part == 0 and x < 0.25 and z > 0.86 and n.z > 0.15:  # the round back: bolts along each plate's lip, a seam along its middle line of rivets, the hatch
        if math.hypot(x + 0.7, y) < 0.3 and z > 1.3:
            r = math.hypot(x + 0.7, y)
            g = first(seam(r - 0.2), bolt(math.atan2(y, x + 0.7) * r, 0.0, math.pi / 4 * r, r - 0.235) if hub else None)
        else:
            around = math.atan2(z - 0.6, y) * 1.1
            for lip in LIPS:
                g = g or first(bolt(around, 0.0, 0.17, x - lip - 0.07), seam(x - lip - 0.13) if hub else None)
            g = g or bolt(around, 0.0, 0.2, x + 2.04)
    elif part == 0 and top and abs(y) > 0.8 and 0.25 < x < 0.95:  # the shelves: tread plate where a man steps
        g = base._tread(x, y, texel)
    elif part == 0 and n.z > 0.4 and x > 0.45 and abs(y) < 1.15 and z > 0.9:  # the brow: seams round a service lid, bolts
        g = first(seam(abs(y) - 0.7), bolt(y, -1.05, 0.21, x - 1.02) if abs(y) < 1.1 else None)
    elif part == 0 and n.z > 0.4 and x > 1.35:  # the nose: a grille
        g = base.SLAT_G if abs(y) < 0.42 and 1.5 < x < 1.78 and (x * 22) % 1 < 0.45 else None
    elif part == 0 and x > 2.0:  # the blade: weld seams, chevrons rubbed off by the earth low down
        g = first(seam(abs(y) - 0.42), seam(abs(y) - 0.86), bolt(y, -1.15, 0.23, z - 0.84))
    elif part == 2 and top:
        g = None  # no seams or bolts on the roof: the insignia lies here
    elif part == 2:
        g = first(seam(x - 0.45) if abs(y) > 0.35 else None, bolt(x, 0.0, 0.16, z - 1.45) if abs(y) > 0.4 and x < 0.7 else None)
    elif part == 3:
        g = seam(x - 1.77)
    return base.NONE_G if g is None else 33 if hub and g == paint_mask.HUB_SEAM_G else g


paint_mask.MARKS[KIND] = _marks
paint_mask.WEAR[KIND] = (0.05, 0.6)


def _paint(objs, tint, **kw):
    for o in objs.values():
        if o.type == "MESH":
            o.data.materials[0] = tanks.mask_material(KIND, tint, **kw)
    bpy.context.view_layer.update()


def dig(objs, share):
    """Pose the objects dug in by `share` (0..1): the hull sinks, the bank comes up."""
    objs["hull"].location.z = -SINK * share
    me = objs["hull"].data
    part = me.attributes["_PART"].data
    for v in me.vertices:
        if round(part[v.index].value) == EARTH:
            v.co.z += RISE * share
    bpy.context.view_layer.update()


def buy_picture(cam):
    """assets/ui/units/picket.png, as laser.buy_picture; without the bank."""
    sc, ground = bpy.context.scene, bpy.data.objects.get("ground")
    sc.render.film_transparent, sc.render.image_settings.color_mode = True, "RGBA"
    if ground is not None:
        ground.hide_render = True
    objs = base.objects(1, ((1.0, 1.0, 1.0),) + tanks.NEUTRAL_SIDE[1:], "u_")
    _no_bank(objs)
    objs["hull"].rotation_euler.z = math.radians(212)
    _paint(objs, "steel", plates=False)
    kit.frame_camera(cam, list(objs.values()), elevation=30, res=(160, 100), margin=1.04)
    kit.render(mf.buy_picture(mf.UNITS, ID))
    base.remove(objs)
    sc.render.film_transparent, sc.render.image_settings.color_mode = False, "RGB"
    if ground is not None:
        ground.hide_render = False


base.buy_picture = buy_picture


def _no_bank(objs):
    import bmesh
    me = objs["hull"].data
    bm = bmesh.new()
    bm.from_mesh(me)
    layer = bm.verts.layers.float["_PART"]
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if round(v[layer]) == EARTH], context="VERTS")
    bm.to_mesh(me)
    bm.free()


def check(cam):
    """Close pictures of a level in both sides' paint: the front driving, the rear driving, dug in."""
    lod = 0 if "--hub" in kit.ARGS else 1
    for name, tint, yaw, share, turn in (("front", "west", 218, 0, 0.0), ("rear", "east", 40, 0, 0.5), ("dug", "west", 218, 1, -0.3)):
        if share and not lod:
            continue
        objs = base.objects(lod, None, "c_")
        if share:
            dig(objs, share)
        elif lod:
            _no_bank(objs)
        objs["hull"].rotation_euler.z = math.radians(yaw)
        base.pose(objs, yaw=turn)
        _paint(objs, tint, hub=lod == 0)
        kit.frame_camera(cam, list(objs.values()), elevation=28, res=(900, 620), margin=1.06)
        kit.render(os.path.join(base.SHOT_DIR, "picket_check%s_%s.png" % ("" if lod else "_hub", name)))
        base.remove(objs)


def save_blend(path, lods):
    for i, n in enumerate(lods):
        base.objects(n, tanks.side_colours()[0], "lod%d_" % n)["hull"].location = (0, i * 7.0, 0)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))


base.save_blend = save_blend


def seeds():
    """The camouflage seeds whose shares come nearest 45 / 33 / 22 % on the painted faces of the near model, with one tone under each number plate."""
    half, spots = tanks.DIGIT_ASPECT * NUMBER[2], []
    under = [Vector((NUMBER[0] + u * half, s * 1.32, NUMBER[1] + v * NUMBER[2] / 2)) for s in (1, -1) for u in (-1, 0, 1) for v in (-1, 0, 1)]
    for node in NODES:
        g = kit.Geo()
        base.place(g, node, 1)
        base.cull(g, node)
        for f in g.f:
            a, b, c = (g.v[k] for k in f)
            if int(round(g.part[f[0]])) in (0, 2, 3) and (b - a).cross(c - a).z > -1e-4:
                area = (b - a).cross(c - a).length / 2
                spots += [(a * u + b * v + c * (1 - u - v), area / 4) for u, v in ((0.6, 0.2), (0.2, 0.6), (0.2, 0.2), (0.33, 0.33))]
    rows = []
    for seed in range(1, 400):
        paint_mask.CAMO[KIND]["seed"] = seed
        t = [0.0, 0.0, 0.0]
        for q, area in spots:
            t[paint_mask.camo_zone(q, KIND)] += area
        s = [v / sum(t) for v in t]
        rows.append((sum(paint_mask.camo_zone(q, KIND) != 0 for q in under), max(abs(v - want) for v, want in zip(s, (0.45, 0.33, 0.22))), seed, s))
    for off, worst, seed, s in sorted(rows, key=lambda r: 0.05 * r[0] + r[1])[:6]:
        print("SEED %3d  plate corners off %2d  worst %.3f  %s" % (seed, off, worst, " / ".join("%2.0f" % (100 * v) for v in s)))


if __name__ == "__main__":
    if "--seeds" in kit.ARGS:
        seeds()
    else:
        base.main()
        if "--check" in kit.ARGS:
            check(bpy.context.scene.camera)
