"""The base's buildings made of Sculta parts: the Tank Works and the Plant (#240), the HQ and the Workshop (#241), the HQ's two annexes (#295:
ext_wheeled, ext_tracked), from their parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/power_buildings.py -- \\
        [--only tank_works|plant|base_hq|ext_wheeled,ext_tracked] [--ruins] [--no-render] [--save-blend shots/blend/<id>/NN-<step>.blend]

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
    launcher > launcher_head   (HQ) the rocket launcher of base_hq.py, unchanged: the pivot hq_defence.js MOUNT, the trunnion 1.05 m above it
    door_build, door_salvage, door_repair, opening_repair   (HQ, lod1 only: base_view.js draws the near doors at every distance) the roller doors and
                    the repair door's dark opening with its frame on a whole wall: leave the two `_repair` nodes out and no hole is left (#242)
    gantry, radar, new_mule   (HQ) the crane over the yard, the radar on the tower, the Mule on the stocks (src/render/hq_look.js)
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
import base_hq as hqk  # noqa: E402  (the HQ's rocket launcher)
import buildings as bk  # noqa: E402  (its helpers)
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

RUIN_LIMITS = {"tank_works": {1: 2200, 3: 520}, "plant": {1: 2000, 3: 520}, "base_hq": {1: 2300, 3: 416}, "workshop": {1: 2300, 3: 460},
               "ext_wheeled": {1: 480, 3: 160}, "ext_tracked": {1: 480, 3: 160}}  # #255: near under a third of lod1, far about half of lod3
SHOT_DIR = os.path.join(kit.ROOT, "shots", "buildings")
PARTS = os.path.join(kit.ROOT, "tools", "sculta", "buildings")
LENGTH_WIDTH = {"tank_works": (14.0, 12.0), "plant": (10.0, 10.0), "base_hq": (12.0, 16.0), "workshop": (14.0, 12.0), "ext_wheeled": (10.0, 8.0), "ext_tracked": (10.0, 8.0)}
# The HQ's annexes (#295): built onto the HQ's side walls, one long side (y = +4 or -4) against the HQ, so that side is plain; no flag (the HQ has one)
ANNEXES = ("ext_wheeled", "ext_tracked")  # the footprints (the spec)
LIMITS = {m: (*near, mf.lod3_limit(mf.BUILDINGS, m)) for m, near in {"tank_works": (7000, 2500), "plant": (6000, 2500), "base_hq": (8000, 3000), "workshop": (7800, 2500), "ext_wheeled": (5000, 2000), "ext_tracked": (5000, 2000)}.items()}  # triangles: lod1, lod2, lod3 (the spec)
NODES = {"tank_works": ["base", "crane_bridge", "crane_trolley", "lights"], "plant": ["base", "lights"],
         "base_hq": ["base", "gantry", "radar", "new_mule", "lights", "opening_repair"],
         "workshop": ["base", "lvl2", "crane_arm", "lights", "lights_lvl2", "opening_repair"], "ext_wheeled": ["base", "lights"], "ext_tracked": ["base", "lights"]}  # the Sculta nodes
LOD2_NODES = {"base_hq": ["base", "gantry", "radar", "new_mule", "lights"]}  # where they differ from NODES
LOD3_NODES = {"tank_works": ["base", "lights"], "plant": ["base", "lights"], "base_hq": LOD2_NODES["base_hq"], "workshop": NODES["workshop"], "ext_wheeled": ["base", "lights"], "ext_tracked": ["base", "lights"]}  # the Tank Works' far crane stands still in its base
PIVOTS = {"crane_bridge": Vector((3.0, -4.0, 6.74)), "crane_trolley": Vector((3.0, -4.0, 7.5)),
          "gantry": Vector((-2.7, 4.8, FLOOR)), "radar": Vector((-3.0, -4.9, 12.4)), "crane_arm": Vector((-6.3, -5.5, 8.4))}  # at rest, in the building
# per model, name: (the axis it faces, {w, h} of the leaf, the middle of its top edge, the levels that have it)
DOORS = {"tank_works": {"door_build": ("x", bk.BUILD_DOOR, Vector((7.1, 2.0, FLOOR + 4.6)), (1, 2)), "door_repair": ("y", bk.REPAIR_DOOR, Vector((-2.0, 6.0, FLOOR + 4.6)), (1, 2))},
         "base_hq": {"door_build": ("x", {"w": 4.6, "h": 4.56}, Vector((0.45, 4.9, 4.68)), (1,)), "door_salvage": ("-y", {"w": 4.0, "h": 4.4}, Vector((-3.4, -7.73, FLOOR + 4.4)), (1,)),
                     "door_repair": ("y", {"w": 4.0, "h": 4.4}, Vector((-3.0, 7.72, FLOOR + 4.4)), (1,))},
         "workshop": {"door_build": ("x", bk.BUILD_DOOR, Vector((7.1, 2.0, FLOOR + 4.6)), (1, 2)), "door_repair": ("y", bk.REPAIR_DOOR, Vector((-2.0, 6.1, FLOOR + 4.6)), (1, 2))},
         "ext_wheeled": {"door_build": ("x", {"w": 5.0, "h": 4.2}, Vector((4.78, 0.0, FLOOR + 4.2)), (1, 2))},  # lod3 shows it closed in its base
         "ext_tracked": {"door_build": ("x", {"w": 5.0, "h": 4.6}, Vector((4.75, 0.0, FLOOR + 4.6)), (1, 2))}}
MASK_SIZE = 1024
MASK_SIZES = {m: 512 for m in ANNEXES}  # a small building's mask (the skill build-units); the others 1024


def mask_size(model):
    return MASK_SIZES.get(model, MASK_SIZE)
LEVEL2_NODES, LEVEL2_LIMIT = {"workshop": ("lvl2", "crane_arm", "lights_lvl2")}, 1800  # the near Workshop: level 1 6000 + level 2 1800 (the spec)
# the flag: the pole's foot (x, y, z), its top, the cloth (length, height); it flies along -y or +y, square to the player's view from behind
FLAGS = {"tank_works": {"foot": (2.2, 5.6, 8.5), "top": 12.6, "cloth": (4.0, 2.5), "dir": -1}, "plant": {"foot": (-4.75, 4.75, 0.1), "top": 9.6, "cloth": (3.6, 2.3), "dir": -1},
         "base_hq": {"foot": (5.5, 0.6, 0.1), "top": 9.2, "cloth": (3.6, 2.3), "dir": 1},
         "workshop": {"foot": (6.75, -1.8, 0.1), "top": 8.8, "cloth": (3.4, 2.2), "dir": -1}}  # on the plinth by the big door, flying over the bay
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
    "teal": streaked(hexc("#4d6161"), dirt=0.2), "rust": streaked(hexc("#754c3b"), dirt=0.2), "drab": streaked(hexc("#736e54"), dirt=0.2), "mark": metal(hexc("#b8b29e"), 0.8),
    "rubber": metal(hexc("#212122"), 0.8), "hub": metal(hexc("#94907f")), "xrim": metal(hexc("#807a69")), "roof": streaked(hexc("#a9a99a"), ao_lo=0.65, dirt=0.0),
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
    "burntwall": burnt(hexc("#6f6d5d"), dust=0.3, soot=0.6), "burntteal": burnt(hexc("#4b5d5c"), dust=0.2, soot=0.5), "burntdrab": burnt(hexc("#6b6552"), dust=0.25, soot=0.5),
    "burntred": burnt(hexc("#86453a"), dust=0.15, soot=0.4), "burntpale": burnt(hexc("#b6ae9f"), dust=0.0, soot=0.4), "burntroof": burnt(hexc("#615f57"), dust=0.15, soot=0.75),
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


cull_buried = paint_mask.cull_buried


def plinth(g, model, lod):
    """The slab on sloped earth sides reaching below the floor, as the Workshop's (buildings.py plinth), for this footprint."""
    hx, hy = LENGTH_WIDTH[model][0] / 2, LENGTH_WIDTH[model][1] / 2
    if model in ANNEXES:  # its lip ends on the footprint's long sides, where it meets the HQ's slab (no overlap to flicker)
        hy -= 0.06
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


def _in_door(model, p, n):
    """Whether `p` (normal `n`) is on the outer face of one of the model's roller doors."""
    for axis, d, at, _ in DOORS.get(model, {}).values():
        u, out, facing = (p.y - at.y, p.x - at.x, n.x) if axis == "x" else (p.x - at.x, (p.y - at.y) * (-1 if axis == "-y" else 1), n.y * (-1 if axis == "-y" else 1))
        if facing > 0.9 and 0.02 < out < 0.12 and abs(u) < d["w"] / 2 and -d["h"] < p.z - at.z < 0:
            return True
    return False


def _door_ribs(z):
    t = (z - FLOOR) / 0.23
    return bk.SLAT_DOOR if t - math.floor(t) < 0.3 else NONE_G


def _louvres(v, pitch=0.16):
    t = v / pitch
    return SLAT_G if t - math.floor(t) < 0.45 else NONE_G


def _hq_marks(p, n, part, texel):
    """The HQ's G: the doors' ribs, plate seams on the block, the yard's sheet wall, the containers' corrugation, the air units' louvres, shutter joints."""
    x, y, z = p.x, p.y, p.z
    along = x if abs(n.y) > abs(n.x) else y
    if part == P_PAINT:
        if _in_door("base_hq", p, n):
            return _door_ribs(z)
        lx, lz = hqk.LAUNCHER[0], hqk.LAUNCHER[2] + hqk.TRUNNION
        if abs(x - lx) < 0.8 and abs(y) < 0.9 and z > hqk.LAUNCHER[2] + 0.3:  # the launcher: its housing's seam, a chevron each side
            if abs(n.y) > 0.8 and abs(y) < 0.62:
                g = bk._chevron_g(x - lx + 0.05, z - lz, half=0.18, depth=0.12, arm=0.035)
                if g is not None:
                    return g
            return LINE_G if bk._line(x - lx + 0.2, texel) and abs(y) < 0.62 else NONE_G
        if y > 7.0:
            return _wall_marks(along, z, 4.8, texel) if abs(n.z) < 0.3 else NONE_G
        if z < 4.7 and y < 1.7:  # the block: armour plates with a bolt by each corner
            if n.z > 0.9:
                return LINE_G if _grid(y, 1.55, texel, 0.02) or _grid(x + 5.6, 1.6, texel, 0.02) else NONE_G
            return LINE_G if _grid(along + 0.35, 1.9, texel, 0.02) or bk._line(z - 2.35, texel, 0.02) else NONE_G
        return NONE_G
    if part != P_MARKED:
        return NONE_G
    if x > 0.58 and y < -3.2 and z < 4.6:  # the containers: corrugated sides and roofs, a seam between the doors
        if n.x > 0.9:
            return LINE_G if _grid(y + 0.55, 1.1, texel, 0.02) and abs(n.z) < 0.3 else NONE_G
        t = x / 0.36
        return (96 if t - math.floor(t) < 0.42 else NONE_G) if texel < 0.12 else NONE_G
    if x < -5.4 and 0.95 < z < 2.25 and y > -3.4 and abs(n.z) < 0.3:  # the air units on the back wall
        return _louvres(z) if abs(n.x) > 0.9 else NONE_G
    if abs(x + 4.6) < 0.7 and abs(y + 2.75) < 0.65 and 4.55 < z < 5.1 and abs(n.z) < 0.3:  # the roof's vent unit
        return _louvres(z)
    if y > 1.6 and z > 5.2:  # the gantry: the girders' stiffeners
        return LINE_G if abs(n.x) > 0.9 and _grid(y - 4.8, 0.75, texel, 0.025) else NONE_G
    if x < -1.5 and y < -3.3 and 4.4 < z < 9.2:  # the tower's shaft: lift joints
        return LINE_G if _grid(z - 4.6, 1.15, texel, 0.02) else NONE_G
    return _concrete_joints(along, z, texel) if abs(n.z) < 0.3 and z < 5.4 else NONE_G


def _workshop_marks(p, n, part, texel):
    """The Workshop's G: the doors' ribs, the sheet walls' seams, standing seams up the round roof, the gables' louvres, the coolers' grilles, shutter joints."""
    x, y, z = p.x, p.y, p.z
    along = x if abs(n.y) > abs(n.x) else y
    if part == P_PAINT:
        if _in_door("workshop", p, n):
            return _door_ribs(z)
        return _wall_marks(along, z, 5.0, texel) if abs(n.z) < 0.3 else NONE_G
    if part != P_MARKED:
        return NONE_G
    if 4.9 < z < 6.65 and -2.4 < y < 6.4 and n.z > 0.25 and -5.6 < x < 6.95:  # the roof: a seam every 0.6 m over the arch, a lap between
        return LINE_G if _grid(x + 0.1, 0.6, texel, 0.025) else (112 if _grid(y - 1.95, 2.1, texel, 0.02) else NONE_G)
    if abs(n.x) > 0.9 and 5.15 < z < 6.2 and 0.6 < y < 3.35:  # the gables' louvres
        return _louvres(z)
    if n.x > 0.9 and x > 6.9 and -5.4 < y < -2.6 and z < 2.75:  # the annex's roller door
        return _door_ribs(z)
    if n.z > 0.9 and 3.9 < z < 4.05 and y < -2.0:  # the annex's flat roof
        return LINE_G if _grid(x + 1.3, 1.2, texel, 0.025) else NONE_G
    if abs(n.z) < 0.3 and ((y > 6.0 and 2.1 < z < 3.1 and 3.6 < x < 5.0) or (5.0 < x < 6.5 and -4.4 < y < -2.8 and 3.95 < z < 4.75)):  # the coolers
        return _louvres(z)
    return _concrete_joints(along, z, texel) if abs(n.z) < 0.3 and z < 1.12 else NONE_G


def _annex_marks(model):
    """An annex's G (#295): the door's ribs, the sheet walls' seams, the roof's corrugation, the concrete's joints, the louvres."""
    def marks(p, n, part, texel):
        x, y, z = p.x, p.y, p.z
        along = x if abs(n.y) > abs(n.x) else y
        if part == P_PAINT:
            if _in_door(model, p, n):
                return _door_ribs(z)
            return _wall_marks(along, z, 4.8, texel) if abs(n.z) < 0.3 else NONE_G
        if part != P_MARKED:
            return NONE_G
        if n.z > 0.3 and z > 4.4:  # the roofs: a standing seam every 0.9 m along, faint corrugation between
            return LINE_G if _grid(x, 0.9, texel, 0.025) else (112 if texel < 0.08 and _grid(x, 0.225, texel, 0.012) else NONE_G)
        if abs(n.z) < 0.3 and n.x < -0.9 and x < -4.8 and ((model == "ext_wheeled" and abs(y + 1.8) < 0.65) or (model == "ext_tracked" and 1.3 < abs(y) < 2.5)) and z < 2.6:
            return _louvres(z)  # the air unit, the louvres
        return _concrete_joints(along, z, texel) if abs(n.z) < 0.3 and z < 1.6 else NONE_G
    return marks


_MARKS_OF = {"workshop": _workshop_marks, "tank_works": _tank_works_marks, "plant": _plant_marks, "base_hq": _hq_marks, **{m: _annex_marks(m) for m in ANNEXES}}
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
    """The match levels of every building here."""
    return [1, 2, 3]


_BUILT = {}


def nodes_of(model, lod):
    """The Sculta nodes of a level."""
    return LOD3_NODES[model] if lod == 3 else LOD2_NODES.get(model, NODES[model]) if lod == 2 else NODES[model]


def doors_of(model, lod):
    return {name: d for name, d in DOORS.get(model, {}).items() if lod in d[3]}


def _seen_pane(c, n):
    """Whether a face of the Workshop's lit glass (its centre, its normal) looks up or out of its wall, or down out of a lamp."""
    return n.z > 0.3 or (c.x > 7.0 and n.z < -0.9) or (abs(c.x - 0.7) > 5.9 and n.x * (c.x - 0.7) > 0.9) or (abs(c.y - 1.95) > 3.7 and n.y * (c.y - 1.95) > 0.9)


def build(model, lod):
    """{node: (geo in the building's frame, pivot)} of `model` at level 1, 2 or 3."""
    out = {}
    for node in nodes_of(model, lod):
        g = Geo()
        pivot = PIVOTS.get(node, Vector((0, 0, 0)))
        if node == "base":
            plinth(g, model, lod)
            if model in FLAGS:
                flag_pole(g, model, lod)
        place(g, model, node, lod, pivot)
        if not node.startswith("lights"):
            cull_buried(g)
        elif model == "base_hq" and lod > 1:  # only its panes' outer faces are ever seen: they lean back, or look out of the back wall
            paint_mask.keep_faces(g, [i for i, n in enumerate(paint_mask._face_normal(g, k) for k in range(len(g.f))) if 0.1 < n.z < 0.9 or n.x < -0.9])
        elif model == "workshop":
            paint_mask.keep_faces(g, [i for i in range(len(g.f)) if _seen_pane(sum((g.v[k] for k in g.f[i]), Vector()) / 3.0, paint_mask._face_normal(g, i))])
        out[node] = (g, pivot)
    for name, (axis, door, pivot, _) in doors_of(model, lod).items():
        axis = axis[-1]
        if lod == 1:
            g = bk.door_geo(axis, door["w"], door["h"])
        else:
            g = Geo()
            size = (0.18, door["w"], door["h"]) if axis == "x" else (door["w"], 0.18, door["h"])
            kit.box_at(g, (0, 0, -door["h"] / 2), size, P_PAINT, paint(grime=0.1, ao_lo=0.6))
        g.v = [v + pivot for v in g.v]
        out[name] = (g, pivot)
    if model == "base_hq":
        out["launcher"] = (hqk.launcher(lod > 1), Vector(hqk.LAUNCHER))
        out["launcher_head"] = (hqk.launcher_head(lod > 1), Vector(hqk.LAUNCHER) + Vector((0, 0, hqk.TRUNNION)))
    if model in FLAGS:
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
        s = mask_size(model)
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
    MASK_SIZE = mask_size(model)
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
    head, yaw = ([o for o in out if o.name == n] for n in ("launcher_head", "launcher"))
    if head and yaw:  # what tips hangs on what turns
        head[0].location -= yaw[0].location
        head[0].parent = yaw[0]
        bpy.context.view_layer.update()
    return out


def glb(model, lod):
    return mf.glb(mf.model_name(mf.BUILDINGS, model, lod))


def verify(models):
    ok = True
    print("\n%-18s %6s %6s  %s" % ("file", "tris", "limit", "meshes"))
    for model in models:
        for n in levels():
            info = kit.inspect_glb(glb(model, n))
            want = set(nodes_of(model, n)) | ({"flag"} if model in FLAGS else set()) | set(doors_of(model, n)) | ({"launcher", "launcher_head"} if model == "base_hq" else set())
            problems = []
            if set(info["meshes"]) != want:
                problems.append("meshes %s" % sorted(info["meshes"]))
            if info["tris"] > LIMITS[model][n - 1]:
                problems.append("over the limit")
            if model in LEVEL2_NODES and n == 1:  # the spec's split: what level 1 draws, and what the upgrade adds
                l2 = sum(info["meshes"][k]["tris"] for k in LEVEL2_NODES[model])
                if l2 > LEVEL2_LIMIT or info["tris"] - l2 > LIMITS[model][0] - LEVEL2_LIMIT:
                    problems.append("level 1 %d of %d, level 2 %d of %d" % (info["tris"] - l2, LIMITS[model][0] - LEVEL2_LIMIT, l2, LEVEL2_LIMIT))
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


def masked(model, lod, colours, tint, skip=()):
    objs = objects(model, lod, bk.unpainted(colours), skip)
    drop_plates(objs)
    return bk.masked(objs, model, tint)


CARD_SKIP = {"workshop": ("lvl2", "crane_arm", "lights_lvl2")}  # the card shows level 1
CARD_TURN = {"base_hq": 112.0, "workshop": 20.0, "ext_wheeled": -68.0, "ext_tracked": -68.0}  # the annexes show their door  # degrees a model turns for its buy picture (the others show their side as they stand), and is framed by its real outline


def spin(objs, degrees):
    """Turn `objs` about the building's axis (a child follows its parent)."""
    turn = Matrix.Rotation(math.radians(degrees), 4, "Z")
    bpy.context.view_layer.update()
    for o in [o for o in objs if o.parent is None]:
        o.matrix_world = turn @ o.matrix_world
    bpy.context.view_layer.update()


def fit(cam, objs, aspect, margin=1.05):
    """Move and scale the orthographic camera to the vertices of `objs` as it sees them (frame_camera takes the boxes round them)."""
    inv = cam.matrix_world.inverted()
    pts = [inv @ (o.matrix_world @ v.co) for o in objs for v in o.data.vertices]
    x0, x1, y0, y1 = min(p.x for p in pts), max(p.x for p in pts), min(p.y for p in pts), max(p.y for p in pts)
    cam.location += cam.matrix_world.to_3x3() @ Vector(((x0 + x1) / 2, (y0 + y1) / 2, 0.0))
    cam.data.ortho_scale = max(x1 - x0, (y1 - y0) * aspect) * margin


def pictures(cam, models):
    """The buy pictures (as buildings.py render_ui: 160 x 100, transparent, the neutral paint) and one check image per model."""
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    for model in models:
        objs = masked(model, 1, tanks.side_colours()[0], "west")
        spin(objs, 148.0)  # a look from behind, the player's side
        kit.frame_camera(cam, objs, elevation=35, res=(1500, 1100), margin=1.05)
        kit.render(os.path.join(SHOT_DIR, model + "_back.png"))
        kit.remove_objects(objs)
        sc.render.film_transparent = True
        sc.render.image_settings.color_mode = "RGBA"
        if ground is not None:
            ground.hide_render = True
        try:
            objs = masked(model, 1, tanks.NEUTRAL_SIDE, "steel", CARD_SKIP.get(model, ()))
            if model in CARD_TURN:
                spin(objs, CARD_TURN[model])
            kit.frame_camera(cam, objs, elevation=30, res=(160, 100), margin=1.04)
            if model in CARD_TURN:
                fit(cam, objs, 1.6)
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
    save_ruins(path, [m for m in models if m in mf.RUINS], x)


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
    fine = [ruin_files(m) for m in models if m in mf.RUINS]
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
