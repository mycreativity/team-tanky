"""The power economy's buildings (#240): the Tank Works and the Plant, from their Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/power_buildings.py -- \\
        [--only tank_works|plant] [--ruins] [--no-render] [--save-blend shots/blend/<id>/NN-<step>.blend]

Sculta makes the shapes: one file per node and per level, tools/sculta/buildings/<id>/lod<N>/<id>_<node>.sculta (lod2 and lod3:
<id>_<node>_lod<N>), at the node's own origin. This script adds what Sculta cannot: _PART per vertex (from the material's name,
p<_PART>_<tone>), the baked occlusion, the paint mask and its UVs, the plinth, the Tank Works' roller doors (buildings.py door_geo: the same
doors as the Workshop's), the flag with its sticker plates, the node tree and the export. Files as every building's (model_files.py):
assets/models/buildings/<id>/<id>_lod1.glb (near), _lod2.glb (medium), _lod3.glb (far), <id>_lod1_mask.png (one mask for the three
levels), assets/ui/buildings/<id>.png.

Nodes (flat, as loadKitModel gives them; src/render/power_look.js says how the game moves and hides them):
    base            all that stands still: the sun's static caster
    door_build, door_repair   (Tank Works) pivot the middle of the top edge, as the Workshop's
    crane_bridge    (Tank Works) rides along x on the runway; crane_trolley rides along y on the bridge and carries the hull (both are moved by
                    the bridge's x)
    lights          the lit glass and lamps, hidden without power (dark glass lies behind each). The green working lamp is glass in the base
                    (tone `signal`); src/render/signal_lamps.js lights it
    flag            pivot on the pole: the cloth (_PART 6, the player's colour) and a sticker plate on each side (_PART 0, TEXCOORD_1 u 4..5:
                    the player's emblem, not mirrored). The cloth's TEXCOORD_0 runs 0..1 across it, the same way up and not mirrored on
                    both sides, for the flag designs of #124 (a _PART 6 face never reads the mask, so the channel is free).
The ruin (#255) is a model of its own: tools/sculta/buildings/<id>/ruin/<id>_ruin.sculta (near) and _ruin_lod3 (far), one node `base`, written
to <id>_ruin_lod1.glb, <id>_ruin_lod3.glb and <id>_ruin_lod1_mask.png (512 px, for both). No player's colour, no flag, no lights.
Colours: muted, weathered industrial tones; the player's colour is _PART 6 (bands, door frames, a hatch), 2 to 5 % of what is seen.
"""

import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import buildings as bk  # noqa: E402  (its helpers; nothing in it is changed)
import model_files as mf  # noqa: E402
import paint_mask  # noqa: E402
import props as kit  # noqa: E402
import shapes  # noqa: E402
import tanks  # noqa: E402

Geo, hexc, mul3, UP = kit.Geo, kit.hexc, kit.mul3, kit.UP
paint, metal, glow = tanks.paint, tanks.metal, tanks.glow
FLOOR, FOOT_DROP = bk.FLOOR, bk.FOOT_DROP
P_PAINT, P_GROUND, P_METAL, P_FLAG, P_MARKED = 0, 1, 5, 6, paint_mask.MARKED_PART
NONE_G, LINE_G, RIM_G, SLAT_G, SIGN_G = bk.NONE_G, bk.LINE_G, bk.RIM_G, bk.SLAT_G, bk.SIGN_G

RUIN_LIMITS = {"tank_works": {1: 2200, 3: 520}, "plant": {1: 2000, 3: 520}}  # #255: near under a third of lod1, far about half of lod3
SHOT_DIR = os.path.join(kit.ROOT, "shots", "buildings")
PARTS = os.path.join(kit.ROOT, "tools", "sculta", "buildings")
LENGTH_WIDTH = {"tank_works": (14.0, 12.0), "plant": (10.0, 10.0)}  # the footprints (the spec)
LIMITS = {m: (*near, mf.lod3_limit(mf.BUILDINGS, m)) for m, near in {"tank_works": (7000, 2500), "plant": (6000, 2500)}.items()}  # triangles: lod1, lod2, lod3 (#240)
NODES = {"tank_works": ["base", "crane_bridge", "crane_trolley", "lights"], "plant": ["base", "lights"]}  # the Sculta nodes
LOD3_NODES = ["base", "lights"]  # the far model stands still: the crane is part of its base
PIVOTS = {"crane_bridge": Vector((3.0, -4.0, 6.74)), "crane_trolley": Vector((3.0, -4.0, 7.5))}  # at rest, in the building
DOORS = {"door_build": ("x", bk.BUILD_DOOR, Vector((7.1, 2.0, FLOOR + 4.6))), "door_repair": ("y", bk.REPAIR_DOOR, Vector((-2.0, 6.0, FLOOR + 4.6)))}
MASK_SIZE = 1024
# the flag: the pole's foot (x, y, z), its top, the cloth (length, height); it flies along -y or +y, square to the player's view from behind
FLAGS = {"tank_works": {"foot": (2.2, 5.6, 8.5), "top": 12.6, "cloth": (4.0, 2.5), "dir": -1}, "plant": {"foot": (-4.75, 4.75, 0.1), "top": 9.6, "cloth": (3.6, 2.3), "dir": -1}}
STICKER = 0.86  # the sticker's side over the cloth's height


def lit(tone):
    """Glass with a light behind it: the tone as it is, no occlusion."""
    return lambda c: tone


def accent(c):
    """The player's colour as worn paint: a little darker than the flag's."""
    return mul3((0.8, 0.8, 0.8), kit.lerp(0.6, 1.0, kit.smooth(0.08, 0.6, c.ao)))


def streaked(tone, ao_lo=0.5, dirt=0.16, seed=5):
    """Concrete and sheet metal: the tone, darker in occlusion, towards the foot, and in soft stains down the faces (per vertex)."""
    def sh(c):
        f = kit.lerp(ao_lo, 1.04, kit.smooth(0.08, 0.6, c.ao))
        if c.fn.z < -0.45:
            f *= 0.76
        f *= 1.0 - dirt * (1.0 - kit.smooth(0.2, 2.2, c.p.z))
        f *= 0.95 + 0.1 * kit.vnoise(Vector((c.p.x * 0.6, c.p.y * 0.6, c.p.z * 0.25)), 1.0, seed)
        return mul3(tone, f)
    return sh


TONES = {
    "wall": paint(grime=0.2, ao_lo=0.5), "trim": paint(tone=mul3(tanks.NEUTRAL, 0.82), grime=0.1, ao_lo=0.5),
    "concrete": streaked(hexc("#a39e92")), "concdark": streaked(hexc("#807c72")), "pale": streaked(hexc("#bdb8ab"), dirt=0.1),
    "sheet": streaked(hexc("#80847f"), dirt=0.0), "red": streaked(hexc("#8a4a3e"), dirt=0.0), "primer": metal(hexc("#70493b")),
    "yellow": metal(hexc("#a98a45")), "xformer": metal(hexc("#6b736d")), "pad": bk.concrete(hexc("#857f74")),
    "galv": metal(hexc("#8b9090")), "steel": metal(tanks.METAL), "dark": metal(hexc("#191b1c"), 0.8), "glass": glow(hexc("#33403f")),
    "lampglass": glow(hexc("#59544a")), "ceramic": metal(hexc("#9c978a")), "crate": paint(grime=0.0, ao_lo=0.5),
    "accent": accent, "lit": lit(hexc("#f0cb86")), "signal": glow(hexc("#24402f")),
}


def burnt(tone, dust=0.35, soot=0.7, broken=None, seed=9):
    """A ruin's material: its own tone, pale dust on what faces up, soot in soft patches and in the deep corners; `broken` the colour of the
    faces of a wall's broken top."""
    ash = hexc("#a79b87")

    def sh(c):
        col = broken if broken is not None and c.fn.z > 0.22 and c.p.z > 0.5 else kit.lerp3(tone, ash, dust * kit.smooth(0.25, 0.9, c.fn.z))
        n = kit.vnoise(Vector((c.p.x * 0.45, c.p.y * 0.45, c.p.z * 0.35)), 1.0, seed)
        f = (1.0 - soot * kit.smooth(0.52, 0.8, n)) * kit.lerp(0.4, 1.05, kit.smooth(0.05, 0.6, c.ao))
        return mul3(col, f * (0.8 if c.fn.z < -0.4 else 1.0))
    return sh


TONES.update({  # the ruins' (#255)
    "wallbreak": burnt(hexc("#8b8375"), broken=hexc("#c6bda9")), "break": burnt(hexc("#b3a996"), soot=0.55, seed=4), "debris": burnt(hexc("#766c5d"), soot=0.45),
    "scorch": metal(hexc("#1c1a18"), 0.7), "rust": burnt(hexc("#7a4527"), dust=0.1, soot=0.4), "burnt": burnt(hexc("#6d6c68"), dust=0.25), "sheetrust": burnt(hexc("#74604f"), dust=0.2),
    "deadsteel": burnt(hexc("#4b4e4a"), dust=0.3, soot=0.5), "burntyellow": burnt(hexc("#97763a"), dust=0.1, soot=0.5), "burntprimer": burnt(hexc("#6b4032"), dust=0.2, soot=0.5),
    "burntred": burnt(hexc("#86453a"), dust=0.15, soot=0.4), "burntpale": burnt(hexc("#b6ae9f"), dust=0.0, soot=0.4),
})


# ---------------------------------------------------------------------------
# From Sculta to the kit
# ---------------------------------------------------------------------------


def place(geo, model, node, lod, at=Vector((0, 0, 0)), folder=None):
    """Add the Sculta part of `node` at level `lod` to `geo`, moved to `at`."""
    name = "%s_%s%s" % (model, node, "" if lod == 1 else "_lod%d" % lod)
    for mat, pos, tris in tanks.sculta_part(name, os.path.join(PARTS, model, folder or "lod%d" % lod)):
        part, _, tone = mat.partition("_")
        ids = [geo.vert(at + p, int(part[1:])) for p in pos]
        for a, b, c in tris:
            if (geo.v[ids[b]] - geo.v[ids[a]]).cross(geo.v[ids[c]] - geo.v[ids[a]]).length > 1e-7:
                geo.tri(ids[a], ids[b], ids[c], TONES[tone], "smooth")  # Sculta splits the vertices along its sharp edges
    return geo


def cull_buried(geo, reach=0.35, below=-2.0):
    """Drop the faces no one can ever see: every ray from several points of the face hits the same node within `reach` (a box's foot in
    the slab it stands on, a pipe's end in a wall). Sculta's parts are closed, so there are many. Faces whose normal
    points down past `below` go too (a far model: the camera always looks down). Returns how many went."""
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromPolygons(geo.v, geo.f, all_triangles=True)
    keep = []
    dirs = kit._ao_dirs()
    for i, f in enumerate(geo.f):
        n = paint_mask._face_normal(geo, i)
        if n.z < below:
            continue
        rot = n.to_track_quat("Z", "Y").to_matrix()
        p = [geo.v[k] for k in f]
        c = (p[0] + p[1] + p[2]) / 3.0
        spots = [c] + [c.lerp(q, t) for q in p for t in (0.5, 0.96)] + [p[a].lerp(p[(a + 1) % 3], 0.5).lerp(c, 0.04) for a in range(3)]
        seen = any(bvh.ray_cast(s + n * 0.004, rot @ d, reach)[0] is None for s in spots for d in dirs[::2])
        if seen:
            keep.append(i)
    gone = len(geo.f) - len(keep)
    for name, per in (("f", 1), ("shader", 1), ("nmode", 1), ("cid", 1), ("uv", 3), ("uv2", 3)):
        old = getattr(geo, name)
        setattr(geo, name, [old[i * per + k] for i in keep for k in range(per)])
    used = sorted({k for f in geo.f for k in f})
    new = {k: i for i, k in enumerate(used)}
    geo.v, geo.part = [geo.v[k] for k in used], [geo.part[k] for k in used]
    geo.f = [tuple(new[k] for k in f) for f in geo.f]
    return gone


def plinth(g, model, lod):
    """The slab on sloped earth sides reaching below the floor, as the Workshop's (buildings.py plinth), for this footprint."""
    hx, hy = LENGTH_WIDTH[model][0] / 2, LENGTH_WIDTH[model][1] / 2
    r, k = (0.3, 2) if lod == 1 else (0.0, 1)
    bk.block(g, [(-FOOT_DROP, hx + 0.9, hy + 0.9, 0, 0), (-0.1, hx + 0.06, hy + 0.06, 0, 0)], P_GROUND, bk.concrete(bk.EARTH, 0.6), r, k, close_ends=False)
    rings = [(-0.1, hx + 0.06, hy + 0.06, 0, 0), (FLOOR - 0.05, hx + 0.06, hy + 0.06, 0, 0), (FLOOR, hx, hy, 0, 0)]
    bk.block(g, rings if lod == 1 else rings[1:], P_GROUND, bk.concrete(hexc("#938e83")), r, k, soft=(1,) if lod == 1 else ())


def flag_pole(g, model, lod):
    f = FLAGS[model]
    x, y, z = f["foot"]
    shapes.revolve(g, (x, y, z), UP, [(0.09, 0.0), (0.05, f["top"] - z)], {1: 8, 2: 5, 3: 3}[lod], P_METAL, TONES["galv"])
    if lod == 1:
        shapes.revolve(g, (x, y, z), UP, [(0.24, 0.0), (0.24, 0.1), (0.14, 0.2)], 10, P_METAL, TONES["steel"])
        shapes.revolve(g, (x, y, f["top"]), UP, [(0.08, 0.0), (0.11, 0.07), (0.05, 0.17)], 8, P_METAL, TONES["galv"])


def flag(model, lod, follow=False):
    """The flag (its own node, pivot on the pole at the cloth's top): the cloth's two faces with TEXCOORD_0 0..1 across each, read from its own
    side, and a sticker plate 2 cm in front of each face (TEXCOORD_1 u 4..5). In the building's frame; returns (geo, pivot). `follow` bends the
    sticker where the cloth bends; without it the cloth comes through the sticker at lod2 (the Tank Works and the Plant still have that)."""
    g = Geo()
    f = FLAGS[model]
    x, y, _ = f["foot"]
    length, height = f["cloth"]
    zt, d = f["top"] - 0.12, f["dir"]
    cloth = paint(grime=0.0, ao_lo=0.9)
    n = {1: 10, 2: 5, 3: 2}[lod]

    def wave(s, off):  # s metres from the pole; `off` out of the cloth along x
        a = s / length
        return Vector((x + off + 0.2 * a ** 0.5 * math.sin(a * math.pi * 1.7) * (lod < 3), y + d * (0.07 + s), 0.0))

    def on_cloth(s, off):  # the same on the cloth's straight pieces
        k = min(int(s / length * n), n - 1)
        return wave(length * k / n, off).lerp(wave(length * (k + 1) / n, off), s / length * n - k)

    def sheet(s0, s1, z0, z1, off, face, part, nmode, steps, uv2):
        at, cuts = wave, [k / steps for k in range(steps + 1)]
        if uv2 and follow:
            bends = [(length * k / n - s0) / (s1 - s0) for k in range(n + 1)]
            at, cuts = on_cloth, [0.0] + [t for t in bends if 1e-3 < t < 1 - 1e-3] + [1.0]
        for t0, t1 in zip(cuts, cuts[1:]):
            a, b = at(s0 + (s1 - s0) * t0, off), at(s0 + (s1 - s0) * t1, off)
            pts = [a + Vector((0, 0, z0)), b + Vector((0, 0, z0)), b + Vector((0, 0, z1)), a + Vector((0, 0, z1))]
            # u runs to the right as seen from the face's own side: +x looks at it from the front (right is +y), -x from behind (right is -y)
            right = 1 if face > 0 else -1
            u0, u1 = (t0, t1) if d * right > 0 else (1 - t0, 1 - t1)
            uv = [(u0, 0.0), (u1, 0.0), (u1, 1.0), (u0, 1.0)]
            ids = [g.vert(p, part) for p in pts]
            for tri in ((0, 1, 2), (0, 2, 3)):
                plate = [(4.0 + uv[q][0], uv[q][1]) for q in tri] if uv2 else None
                g.tri(*(ids[q] for q in tri), cloth, nmode, outward=Vector((face, 0, 0)), uv=[uv[q] for q in tri], uv2=plate)

    side = STICKER * height
    for face in (1, -1):
        sheet(0.0, length, zt - height, zt, 0.012 * face, face, P_FLAG, "flat", n, False)
        if lod < 3:  # the sticker, in the middle of the cloth
            s0 = (length - side) / 2
            sheet(s0, s0 + side, zt - height / 2 - side / 2, zt - height / 2 + side / 2, 0.035 * face, face, P_PAINT, "plate", max(2, n // 2), True)
    return g, Vector((x, y, zt))


# ---------------------------------------------------------------------------
# The mask's markings
# ---------------------------------------------------------------------------


def _grid(v, pitch, texel, half=0.02):
    t = v / pitch
    return bk._line((t - round(t)) * pitch, texel, half)


def _marks(p, n, part, texel):
    """Both buildings' G: the roller doors' ribs, the sheet walls' ribs and seams, the roofs' standing seams, the concrete's shutter
    joints with their tie holes, the crane's plates and stripes."""
    return _MARKS_OF["tank_works"](p, n, part, texel)


def _concrete_joints(u, z, texel, pu=1.5, pz=1.2):
    if _grid(z - FLOOR, pz, texel, 0.018) or _grid(u, pu, texel, 0.018):
        return LINE_G
    du, dz = (u / pu - math.floor(u / pu)) * pu, ((z - FLOOR) / pz - math.floor((z - FLOOR) / pz)) * pz
    if texel < 0.09 and min(abs(du - 0.35), abs(du - pu + 0.35)) < max(0.05, 0.6 * texel) and min(abs(dz - 0.3), abs(dz - pz + 0.3)) < max(0.05, 0.6 * texel):
        return RIM_G
    return NONE_G


def _wall_marks(u, z, top, texel):
    """Sheet metal: a seam between the sheets every 1.2 m, a lap every 2.1 m up, faint ribs between where the texel allows."""
    if _grid(u, 1.2, texel, 0.025) or _grid(z - 1.2, 2.1, texel, 0.02):
        return LINE_G
    t = u / 0.3
    if texel < 0.08 and abs(t - round(t)) * 0.3 < max(0.04, 0.55 * texel):
        return 112
    return NONE_G


def _tank_works_marks(p, n, part, texel):
    x, y, z = p.x, p.y, p.z
    along = x if abs(n.y) > abs(n.x) else y
    if part == P_PAINT:
        d, r = bk.BUILD_DOOR, bk.REPAIR_DOOR
        if (n.x > 0.9 and x > 7.12 and abs(y - d["y"]) < d["w"] / 2 and z < FLOOR + d["h"]) or (n.y > 0.9 and y > 6.02 and abs(x - r["x"]) < r["w"] / 2 and z < FLOOR + r["h"]):
            t = (z - FLOOR) / 0.23
            return bk.SLAT_DOOR if t - math.floor(t) < 0.3 else NONE_G
        return _wall_marks(along, z, 5.5, texel) if abs(n.z) < 0.3 else NONE_G
    if part != P_MARKED:
        return NONE_G
    sx, sy = x + 5.65, y - 4.65
    if z > 6.9 and math.hypot(sx, sy) < 1.25:  # the stack: hoops and lift joints
        if z > 9.6:
            return NONE_G
        return LINE_G if _grid(z - 7.35, 0.75, texel, 0.02) else NONE_G
    if n.z > 0.3 and z > 5.4 and abs(n.y) < 0.2 and y > -2.2:  # the roofs: standing seams up the slopes
        return LINE_G if _grid(y + 2.15, 0.6, texel, 0.025) else (112 if _grid(z, 1.35, texel, 0.02) else NONE_G)
    if y < -2.45:  # the yard: the crane, the hull, the turret
        if z > 6.5 and abs(n.x) > 0.9 and n.z < 0.3:  # the girders' stiffeners
            return LINE_G if _grid(y + 4.0, 0.65, texel, 0.025) else NONE_G
        if 1.9 < z < 4.0 and n.z > 0.9:  # the hull's deck: hatches and a grille behind the ring
            lx, ly = x - 3.0, y + 4.0
            if -3.2 < lx < -1.9 and abs(ly) < 0.6:
                t = lx / 0.2
                return SLAT_G if t - math.floor(t) < 0.45 else NONE_G
            if abs(max(abs(lx - 1.35) - 0.32, abs(ly) - 0.36)) < max(0.03, 0.55 * texel):
                return RIM_G
        return NONE_G
    return _concrete_joints(along, z, texel) if abs(n.z) < 0.3 else NONE_G


def _plant_marks(p, n, part, texel):
    x, y, z = p.x, p.y, p.z
    along = x if abs(n.y) > abs(n.x) else y
    if part == P_PAINT:
        return _wall_marks(along - 0.3, z, 2.7, texel) if abs(n.z) < 0.3 else NONE_G
    if part != P_MARKED:
        return NONE_G
    rx, ry = x - 1.5, y - 1.5
    r = math.hypot(rx, ry)
    if r < 3.15 and z > 0.9:  # the reactor: lift joints round the drum, the dome's meridians and rings
        a = math.degrees(math.atan2(ry, rx))
        if z > 5.2:
            if z > 7.6:
                return NONE_G
            arc = math.radians(abs((a / 22.5) - round(a / 22.5)) * 22.5) * r
            return LINE_G if arc < max(0.02, 0.6 * texel) or any(bk._line(z - h, texel, 0.02) for h in (6.0, 7.05)) else NONE_G
        if n.z < 0.3 and r < 3.05:
            arc = math.radians(abs((a / 15.0) - round(a / 15.0)) * 15.0) * r
            return LINE_G if _grid(z - 0.95, 0.9, texel, 0.02) or arc < max(0.015, 0.55 * texel) else NONE_G
        return NONE_G
    tx, ty = x + 2.75, y + 2.75
    r = math.hypot(tx, ty)
    if r < 2.2 and z > 0.9:  # the cooling tower: fine shutter rings and ribs
        a = math.degrees(math.atan2(ty, tx))
        arc = math.radians(abs((a / 15.0) - round(a / 15.0)) * 15.0) * r
        return LINE_G if arc < max(0.02, 0.55 * texel) else 112 if _grid(z, 0.6, texel, 0.02) else NONE_G
    if x < -1.8 and y > 0.1 and z > 2.6 and n.z > 0.3:  # the turbine house's roof
        return LINE_G if _grid(y - 0.14, 0.59, texel, 0.025) else NONE_G
    if y < -2.4 and x > -0.1:  # the transformers: a lid line and a plate
        return LINE_G if abs(n.z) < 0.3 and bk._line(z - 1.25, texel, 0.02) else NONE_G
    return _concrete_joints(along, z, texel) if abs(n.z) < 0.3 else NONE_G


_MARKS_OF = {"tank_works": _tank_works_marks, "plant": _plant_marks}
MODELS = list(NODES)
paint_mask.NO_CAMO.update(MODELS)
paint_mask.MARKS.update(_MARKS_OF)
paint_mask.WEAR.update({m: (0.1, 0.7) for m in MODELS})
_unit_mask_path = tanks.mask_path
tanks.mask_path = lambda kind, hub=False: mf.mask_png(mf.BUILDINGS, kind, 1) if kind in MODELS else _unit_mask_path(kind, hub)  # mask_material (check images) looks there


# ---------------------------------------------------------------------------
# Building a level
# ---------------------------------------------------------------------------


def levels():
    """The levels whose Sculta parts are there (lod1 always)."""
    return [1] + [n for n in (2, 3) if all(os.path.isdir(os.path.join(PARTS, m, "lod%d" % n)) for m in MODELS)]


_BUILT = {}


def build(model, lod):
    """{node: (geo in the building's frame, pivot)} of `model` at level 1, 2 or 3."""
    out = {}
    for node in (NODES[model] if lod < 3 else LOD3_NODES):
        g = Geo()
        pivot = PIVOTS.get(node, Vector((0, 0, 0)))
        if node == "base":
            plinth(g, model, lod)
            flag_pole(g, model, lod)
        place(g, model, node, lod, pivot)
        if node != "lights":
            cull_buried(g)
        out[node] = (g, pivot)
    if model == "tank_works":
        for name, (axis, door, pivot) in DOORS.items():
            if lod == 1:
                g = bk.door_geo(axis, door["w"], door["h"])
            elif lod == 2:
                g = Geo()
                size = (0.18, door["w"], door["h"]) if axis == "x" else (door["w"], 0.18, door["h"])
                kit.box_at(g, (0, 0, -door["h"] / 2), size, P_PAINT, paint(grime=0.1, ao_lo=0.6))
            else:
                continue
            g.v = [v + pivot for v in g.v]
            out[name] = (g, pivot)
    out["flag"] = flag(model, lod)
    geos = [g for g, _ in out.values()]
    kit.finalize(geos, FLOOR, 2.0)
    for g in geos:
        tanks.unjitter(g, every=True)
    return out


def built(model, lod):
    """build(), once; every level is unwrapped into its own region of the one mask (paint_mask.level_regions: lod1 the top three quarters, lod2
    and lod3 each half of the bottom quarter)."""
    if not _BUILT.get(model):
        s = MASK_SIZE
        region = dict(enumerate(paint_mask.level_regions(s, lod3=True), 1))
        _BUILT[model] = {}
        for n in levels():
            b = _BUILT[model][n] = build(model, n)
            for node, (g, _) in b.items():
                bk.skip_unseen(g, bk.underside)
            paint_mask.unwrap([g for node, (g, _) in b.items() if node != "flag"], region[n], s)
    return _BUILT[model][lod]


def bake(model):
    geos = {n: [g for node, (g, _) in built(model, n).items() if node != "flag"] for n in levels()}
    img = [paint_mask.EMPTY] * (MASK_SIZE * MASK_SIZE)
    path = mf.mask_png(mf.BUILDINGS, model, 1)
    # one _raster per level (each level has its own metres a texel), then bake_mask's own last steps
    owner = [None] * len(img)
    for n in levels():
        for geo in geos[n]:
            dead = next((i for i in range(len(geo.f)) if paint_mask._dead(geo, i)), None)
            if dead is not None:
                u, v = geo.uv[3 * dead]
                cx, cy = int(round(u * MASK_SIZE)), int(round((1.0 - v) * MASK_SIZE))
                for y in range(cy - 2, cy + 2):
                    for x in range(cx - 2, cx + 2):
                        owner[y * MASK_SIZE + x] = Vector((1e6, 1e6, 1e6))
        clashes = paint_mask._raster(geos[n], model, MASK_SIZE, img, owner)
        if clashes:
            raise SystemExit("power_buildings: %d mask texels claimed by two faces (%s lod%d)" % (clashes, model, n))
    paint_mask._dilate(img, owner, MASK_SIZE, paint_mask.DILATE)
    paint_mask.write_png(path, MASK_SIZE, MASK_SIZE, img, channels=3)
    os.makedirs(SHOT_DIR, exist_ok=True)
    paint_mask.write_preview(os.path.join(SHOT_DIR, model + "_mask_channels.png"), img, MASK_SIZE)


# ---------------------------------------------------------------------------
# The ruin (#255): one node, two levels, one small mask of its own
# ---------------------------------------------------------------------------

RUIN_LEVELS = (1, 3)
RUIN_GROUND = {}  # id -> f(geo, model, lod): what a ruin stands on, if not the plinth (turret_ruins.py)
RUIN_MASK_SIZE = 512


def _ruin_marks(p, n, part, texel):
    """Cracks: the thin line where a smooth noise passes its middle, in two sizes."""
    for scale, half, seed in ((0.8, 0.035, 11), (1.7, 0.05, 12)):
        if abs(kit.vnoise(p * scale, 1.0, seed) - 0.5) < max(half, 0.35 * texel * scale):
            return SLAT_G if kit.vnoise(p * 0.6, 1.0, seed + 5) > 0.35 else NONE_G
    return NONE_G


_RUINS = {}


def ruin_key(model):
    return model + "_ruin"


def ruin_built(model):
    """{1: geo, 3: geo}, once: near in the top three quarters of the ruin's mask, far in the rest."""
    if model not in _RUINS:
        key = ruin_key(model)
        paint_mask.NO_CAMO.add(key)
        paint_mask.MARKS[key] = _ruin_marks
        paint_mask.WEAR[key] = (0.1, 0.5)
        _RUINS[model] = {}
        for lod, region in zip(RUIN_LEVELS, paint_mask.level_regions(RUIN_MASK_SIZE)):
            g = Geo()
            RUIN_GROUND.get(model, plinth)(g, model, lod if model in RUIN_GROUND else 3)
            place(g, model, "ruin", lod, folder="ruin")
            cull_buried(g, *((0.35,) if lod == 1 else (1.0, -0.35)))
            kit.finalize([g], FLOOR, 2.0)
            tanks.unjitter(g, every=True)
            bk.skip_unseen(g, bk.underside)
            paint_mask.unwrap([g], region, RUIN_MASK_SIZE)
            _RUINS[model][lod] = g
    return _RUINS[model]


def ruin_files(model):
    """Bakes the ruin's mask and writes its two models; returns True when they pass."""
    geos, n = ruin_built(model), RUIN_MASK_SIZE
    img, owner = [paint_mask.EMPTY] * (n * n), [None] * (n * n)
    for lod in RUIN_LEVELS:
        if paint_mask._raster([geos[lod]], ruin_key(model), n, img, owner):
            raise SystemExit("power_buildings: ruin mask texels claimed by two faces (%s lod%d)" % (model, lod))
    paint_mask._dilate(img, owner, n, paint_mask.DILATE)
    paint_mask.write_png(mf.out(os.path.join(mf.MODELS, mf.ruin_name(model, 1) + "_mask.png")), n, n, img, channels=3)
    ok = True
    for lod in RUIN_LEVELS:
        path = mf.glb(mf.ruin_name(model, lod))
        o = kit.make_object("base", geos[lod], Vector((0, 0, 0)))
        o.name = "base"
        kit.export([o], path, texcoords=True)
        kit.remove_objects([o])
        tris, limit = kit.inspect_glb(path)["tris"], RUIN_LIMITS[model][lod]
        top = max(v.z for v in geos[lod].v)
        print("%-24s %5d of %5d triangles, %.1f m high%s" % (os.path.basename(path), tris, limit, top, "" if tris <= limit else "  !! over the limit"))
        ok = ok and tris <= limit
    return ok


def objects(model, lod, colours=None, skip=()):
    out = []
    for node, (g, pivot) in built(model, lod).items():
        if node in skip:
            continue
        o = tanks.make_object_painted(node, g, pivot, colours) if colours else kit.make_object(node, g, pivot)
        o.name = node
        out.append(o)
    return out


def glb(model, lod):
    return mf.glb(mf.model_name(mf.BUILDINGS, model, lod))


def verify(models):
    ok = True
    print("\n%-18s %6s %6s  %s" % ("file", "tris", "limit", "meshes"))
    for model in models:
        for n in levels():
            info = kit.inspect_glb(glb(model, n))
            want = set(NODES[model] if n < 3 else LOD3_NODES) | {"flag"} | (set(DOORS) if model == "tank_works" and n < 3 else set())
            problems = []
            if set(info["meshes"]) != want:
                problems.append("meshes %s" % sorted(info["meshes"]))
            if info["tris"] > LIMITS[model][n - 1]:
                problems.append("over the limit")
            if info["materials"] != 1 or info["textures"]:
                problems.append("materials %d, textures %d" % (info["materials"], info["textures"]))
            for name, m in info["meshes"].items():
                if m["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART", "TEXCOORD_0", "TEXCOORD_1"}:
                    problems.append("%s attributes %s" % (name, sorted(m["attrs"])))
            print("%-18s %6d %6d  %s%s" % ("%s_lod%d" % (model, n), info["tris"], LIMITS[model][n - 1], ", ".join("%s %d" % (k, v["tris"]) for k, v in sorted(info["meshes"].items())),
                                           ("  !! " + ", ".join(problems)) if problems else ""))
            ok = ok and not problems
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


def drop_plates(objs):
    """The sticker plates out of a check image's flag (only the game's shader cuts the emblem out of them)."""
    for o in objs:
        if o.name.startswith("flag"):
            me = o.data
            part = [d.value for d in me.attributes["_PART"].data]
            import bmesh
            bm = bmesh.new()
            bm.from_mesh(me)
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if part[f.verts[0].index] == P_PAINT], context="FACES")
            bm.to_mesh(me)
            bm.free()


def masked(model, lod, colours, tint):
    objs = objects(model, lod, bk.unpainted(colours))
    drop_plates(objs)
    return bk.masked(objs, model, tint)


def pictures(cam, models):
    """The buy pictures (as buildings.py render_ui: 160 x 100, transparent, the neutral paint) and one check image per model."""
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    for model in models:
        objs = masked(model, 1, tanks.side_colours()[0], "west")
        turn = Matrix.Rotation(math.radians(148.0), 4, "Z")  # a look from behind, the player's side
        bpy.context.view_layer.update()
        for o in objs:
            o.matrix_world = turn @ o.matrix_world
        bpy.context.view_layer.update()
        kit.frame_camera(cam, objs, elevation=35, res=(1500, 1100), margin=1.05)
        kit.render(os.path.join(SHOT_DIR, model + "_back.png"))
        kit.remove_objects(objs)
        sc.render.film_transparent = True
        sc.render.image_settings.color_mode = "RGBA"
        if ground is not None:
            ground.hide_render = True
        try:
            objs = masked(model, 1, tanks.NEUTRAL_SIDE, "steel")
            kit.frame_camera(cam, objs, elevation=30, res=(160, 100), margin=1.04)
            kit.render(mf.buy_picture(mf.BUILDINGS, model))
            kit.remove_objects(objs)
        finally:
            sc.render.film_transparent = False
            sc.render.image_settings.color_mode = "RGB"
            if ground is not None:
                ground.hide_render = False


def save_blend(path, models):
    x = 0.0
    for model in models:
        for n in levels():
            for o in objects(model, n, tanks.side_colours()[0]):
                o.name = "%s_lod%d_%s" % (model, n, o.name)
                o.location.x += x
            x += 20.0
    save_ruins(path, models, x)


def save_ruins(path, models, x=0.0):
    for model in models:
        for n in RUIN_LEVELS:
            o = kit.make_object("base", ruin_built(model)[n], Vector((x, 0, 0)))
            o.name = "%s_ruin_lod%d" % (model, n)
            x += 20.0
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))


def main():
    models = [m for m in MODELS if not kit.ONLY or m in kit.ONLY]
    cam = kit.setup_scene()
    fine = [ruin_files(m) for m in models]
    if "--ruins" in kit.ARGS:  # the ruins alone (#255)
        raise SystemExit(0 if all(fine) else 1)
    for model in models:
        bake(model)
        for n in levels():
            objs = objects(model, n)
            kit.export(objs, glb(model, n), texcoords=True)
            kit.remove_objects(objs)
    ok = verify(models) and all(fine)
    if kit.RENDER:
        pictures(cam, models)
    if "--save-blend" in kit.ARGS:
        save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], models)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
