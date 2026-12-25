"""Neutral scrap: a rusty civilian car wreck (polish task t38).

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/scrap.py

Options after `--` as for props.py: `--no-render` skips the check images. The helpers come from props.py and
tanks.py, imported as modules. props.py keeps the file when it cleans assets/models (it does not build it).

Output (assets/models/, only this file is written): scrap_car.glb, one
mesh node `scrap`, in the kit conventions (Blender Z-up exported as glTF Y-up, base at the origin, metres,
one material, no textures, POSITION, NORMAL, COLOR_0, _PART). Check images go to shots/scrap/.

The game draws it as a wreck (src/render/tank_view.js, with the char shader: soot over the vertex colours), so
the colours here are the clean, rusted steel; _PART is 5 on everything (own colours: no side paint).
    car   about 4.2 m long and 1.8 m wide: a small saloon on its axles (wheels gone), hood ajar, glass gone,
          one door missing, rust and a dented roof

The script is deterministic: fixed seeds, nothing depends on time; running it twice gives byte-identical files.
"""

import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as kit  # noqa: E402
import tanks  # noqa: E402  (cyl)

Geo, add_hull, add_box, box_at, board = kit.Geo, kit.add_hull, kit.add_box, kit.box_at, kit.board
hexc, lerp, lerp3, mul3, smooth = kit.hexc, kit.lerp, kit.lerp3, kit.mul3, kit.smooth
UP = kit.UP
cyl = tanks.cyl

OUT_DIR = kit.OUT_DIR
SHOT_DIR = os.path.join(kit.ROOT, "shots", "scrap")
KINDS = ["car"]
NAMES = ["scrap_" + k for k in KINDS]
LIMITS = 1500  # triangles
P = 5  # _PART: own colours

RUST = [hexc(h) for h in ("#7a4a2e", "#6a4029", "#8a5a38", "#5b3827")]
STEEL = [hexc(h) for h in ("#555a5c", "#43474a", "#6b6e6c")]
PAINT = [hexc(h) for h in ("#7d8a8d", "#8d7f5e", "#6c7f72")]  # a washed-out car colour
DARK = hexc("#2a2c2e")
GLASS = hexc("#222c30")


def steel(tone, rust=0.0, ao_lo=0.45):
    """Plate: the tone, dark in occlusion and on undersides; `rust` blends the rust brown in, patchy by position."""

    def sh(c):
        f = lerp(ao_lo, 1.05, smooth(0.08, 0.6, c.ao))
        if c.fn.z < -0.45:
            f *= 0.75
        col = tone
        if rust > 0.0:
            n = 0.5 + 0.5 * math.sin(c.p.x * 4.1 + c.p.y * 2.3) * math.sin(c.p.y * 5.7 - c.p.z * 3.1 + 1.3)
            col = lerp3(tone, RUST[int(abs(c.p.x * 7 + c.p.y * 3)) % len(RUST)], min(1.0, rust * (0.35 + n)))
        return mul3(col, f)

    return sh


def car(g, rng):
    paint = PAINT[1]
    body = steel(paint, 0.55)
    dark = steel(DARK, 0.0, 0.7)
    # sills and floor on their axles (the wheels are gone): the body rests low
    add_hull(g, [Vector((sx * 2.1, sy * 0.88, 0.22)) for sx in (-1, 1) for sy in (-1, 1)]
             + [Vector((sx * 2.0, sy * 0.85, 0.6)) for sx in (-1, 1) for sy in (-1, 1)], P, body)
    # the lower body: a hood and a boot with a belt line
    add_hull(g, [Vector((-2.1, -0.88, 0.45)), Vector((-2.1, 0.88, 0.45)), Vector((-0.45, 0.9, 0.45)), Vector((-0.45, -0.9, 0.45)),
                 Vector((-2.0, -0.82, 0.88)), Vector((-2.0, 0.82, 0.88)), Vector((-0.45, 0.88, 0.95)), Vector((-0.45, -0.88, 0.95))], P, body)
    add_hull(g, [Vector((0.4, -0.9, 0.45)), Vector((0.4, 0.9, 0.45)), Vector((2.1, 0.88, 0.45)), Vector((2.1, -0.88, 0.45)),
                 Vector((0.4, -0.88, 0.95)), Vector((0.4, 0.88, 0.95)), Vector((2.0, 0.82, 0.9)), Vector((2.0, -0.82, 0.9))], P, body)
    # the cabin: dented roof, pillars, dark openings where the glass was
    add_hull(g, [Vector((-0.5, -0.88, 0.9)), Vector((-0.5, 0.88, 0.9)), Vector((0.5, 0.88, 0.9)), Vector((0.5, -0.88, 0.9)),
                 Vector((-0.1, -0.7, 1.55)), Vector((-0.1, 0.7, 1.5)), Vector((0.95, 0.7, 1.55)), Vector((0.95, -0.7, 1.58))], P, steel(paint, 0.6))
    for sy in (-1, 1):
        box_at(g, (0.2, sy * 0.8, 1.2), (1.2, 0.05, 0.4), P, steel(GLASS, 0.0, 0.9), Matrix.Rotation(sy * 0.0, 3, "X"))
    box_at(g, (-0.55, 0.0, 1.2), (0.05, 1.3, 0.38), P, steel(GLASS, 0.0, 0.9), Matrix.Rotation(-0.55, 3, "Y"))
    box_at(g, (0.62, 0.0, 1.2), (0.05, 1.3, 0.38), P, steel(GLASS, 0.0, 0.9), Matrix.Rotation(0.5, 3, "Y"))
    # the roof dent: a darker, lower patch
    box_at(g, (0.3, 0.1, 1.5), (0.6, 0.6, 0.05), P, steel(RUST[0], 0.8), Matrix.Rotation(0.08, 3, "Y"))
    # the hood ajar: hinged at the windscreen, its far edge up
    box_at(g, (-1.3, 0.0, 1.15), (1.5, 1.6, 0.05), P, steel(paint, 0.7), Matrix.Rotation(-0.55, 3, "Y"))
    # engine bay, a bumper hanging on one end, an exhaust, axles and bare rims
    box_at(g, (-1.3, 0.0, 0.7), (1.2, 1.2, 0.3), P, dark)
    box_at(g, (-2.25, 0.0, 0.42), (0.14, 1.7, 0.16), P, steel(STEEL[2], 0.3), Matrix.Rotation(0.12, 3, "Y"))
    box_at(g, (2.2, 0.55, 0.3), (0.12, 0.9, 0.14), P, steel(STEEL[0], 0.5), Matrix.Rotation(-0.35, 3, "Z"))
    for sx in (-1.3, 1.25):
        cyl(g, Vector((sx, -0.95, 0.24)), Vector((sx, 0.95, 0.24)), 0.07, 0.07, 6, P, dark)
        for sy in (-1, 1):
            cyl(g, Vector((sx, sy * 0.9, 0.24)), Vector((sx, sy * 0.99, 0.24)), 0.24, 0.24, 8, P, steel(STEEL[1], 0.5))
    # one door missing: the opening on the near side shows the dark inside; the other door hangs open
    box_at(g, (0.15, -0.9, 0.68), (1.0, 0.04, 0.45), P, dark)
    box_at(g, (0.15, 1.05, 0.7), (0.95, 0.05, 0.55), P, steel(paint, 0.6), Matrix.Rotation(-0.55, 3, "Z"))
    # seats and a steering wheel in the cabin
    box_at(g, (0.1, 0.35, 0.85), (0.5, 0.55, 0.5), P, steel(DARK, 0.0, 0.8))
    cyl(g, Vector((-0.3, -0.35, 1.0)), Vector((-0.4, -0.35, 1.08)), 0.18, 0.18, 8, P, dark)


BUILDERS = {"car": car}
SEEDS = {"car": 38202}


def build(kind):
    g = Geo()
    BUILDERS[kind](g, random.Random(SEEDS[kind]))
    kit.finalize([g], 0.0, 1.8)
    tanks.unjitter(g)
    return g


_BUILT = {}


def built(kind):
    if kind not in _BUILT:
        _BUILT[kind] = build(kind)
    return _BUILT[kind]


def verify(names):
    ok = True
    print("\n%-14s %6s %6s  %s" % ("file", "tris", "limit", "extent (glTF x, y, z)"))
    for name in names:
        info = kit.inspect_glb(os.path.join(OUT_DIR, name + ".glb"))
        problems = []
        if info["tris"] > LIMITS:
            problems.append("over triangle limit")
        if info["materials"] != 1 or info["textures"]:
            problems.append("materials %d, textures %d" % (info["materials"], info["textures"]))
        for mname, mi in sorted(info["meshes"].items()):
            if mi["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART"}:
                problems.append("%s attributes %s" % (mname, sorted(mi["attrs"])))
        print("%-14s %6d %6d  ymax %.2f%s" % (name, info["tris"], LIMITS, info["ymax"], ("  !! " + ", ".join(problems)) if problems else ""))
        ok = ok and not problems
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


def render_checks(cam):
    objs = []
    for i, kind in enumerate(KINDS):
        o = kit.make_object("scrap_" + kind, built(kind), Vector((0, 0, 0)))
        o.location = ((i - 1) * 6.0, 0, 0)
        o.rotation_euler = (0, 0, math.radians(-30))
        objs.append(o)
    bpy.context.view_layer.update()
    kit.frame_camera(cam, objs, elevation=38, res=(1600, 700), margin=1.1)
    kit.render(os.path.join(SHOT_DIR, "scrap_row.png"))
    for o in objs:
        o.rotation_euler = (0, 0, math.radians(150))
    bpy.context.view_layer.update()
    kit.frame_camera(cam, objs, elevation=22, res=(1600, 700), margin=1.1)
    kit.render(os.path.join(SHOT_DIR, "scrap_row_low.png"))
    kit.remove_objects(objs)


def run(cam=None, render=None):
    render = kit.RENDER if render is None else render
    os.makedirs(OUT_DIR, exist_ok=True)
    for kind in KINDS:
        obj = kit.make_object("scrap", built(kind))
        kit.export([obj], os.path.join(OUT_DIR, "scrap_%s.glb" % kind))
        kit.remove_objects([obj])
    ok = verify(NAMES)
    if render:
        render_checks(cam if cam is not None else kit.setup_scene())
    return ok


def main():
    cam = kit.setup_scene()
    if not run(cam):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
