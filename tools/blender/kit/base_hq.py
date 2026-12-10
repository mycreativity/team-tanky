"""The base building, the same for both sides: a compact field headquarters (polish task 16).

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/base_hq.py

Options after `--` as for props.py: `--no-render` skips the check images. The helpers come from
props.py and tanks.py (the shaders, the side paint), imported as modules. props.py keeps these
files when it cleans assets/models (it does not build them).

Output (assets/models/, only these files are written): base_hq.glb and base_hq_far.glb, two mesh
nodes each, `base` and `launcher` (the HQ's rocket launcher, owner 6 December 2026; its node
translation is the pivot on the command block's roof, LAUNCHER, = src/sim/hq_defence.js MOUNT; the view turns
it about the vertical axis; its front is +x), in the kit conventions (Blender Z-up exported as glTF Y-up, metres, one
material, no textures, POSITION, NORMAL, COLOR_0, _PART). Check images go to shots/base/.

The building (an original design): a low armoured command block with a sloped front and roof,
slit windows and a door, a radio mast on its back corner; beside it a vehicle bay, open to the
front, under a sloped roof; in front of both a concrete apron with markings, where task 17's
bought tanks will roll out; concrete barriers along the apron's sides, sandbag walls at the
corners, crates and drums by the bay, and a flag in the side colour on a pole at the apron's
front corner. It all stands on a concrete plinth with sloped earth sides that reaches FOOT_DROP
below the floor, so on uneven ground (tools/base_sites.mjs allows 1 m under the footprint) the
view can stand it on the highest ground under it and no corner floats.

Frame: the floor (the plinth's top) at y = 0; the footprint is level.js BASE_HQ: 12 m along x
(LENGTH; the front, the apron, at +x, as a tank's front, so the sim's heading turns it as a tank)
and 16 m along z (WIDTH), centred on the origin. The command block's roof is at most BASE_HQ.height
(3.6 m; the collider's height for line of sight); the mast and the flag stand above it.

_PART as tanks.py (the tank shader in src/render/tank_view.js paints it by side): 0 the walls
and roofs (the side's paint), 1 concrete, earth and sandbags (own colours), 4 crates (the side's
fittings colour), 5 metal, glass, doors and markings (own colours), 6 the flag (the side's mark
colour).
"""

import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as kit  # noqa: E402
import tanks  # noqa: E402  (the shaders and the side paint)

Geo, add_hull, add_box, box_at, board = kit.Geo, kit.add_hull, kit.add_box, kit.box_at, kit.board
hexc, lerp, mul3 = kit.hexc, kit.lerp, kit.mul3
UP = kit.UP
paint, metal, glow, cyl = tanks.paint, tanks.metal, tanks.glow, tanks.cyl
P_PAINT, P_GROUND, P_FIT, P_METAL, P_FLAG = 0, 1, 4, 5, 6

OUT_DIR = kit.OUT_DIR
SHOT_DIR = os.path.join(kit.ROOT, "shots", "base")
KINDS = ["base_hq"]
NAMES = KINDS + [k + "_far" for k in KINDS]
LIMITS = (5250, 700)  # triangles, near and far (near 1.5 times the blocky shape's 3500)
LENGTH, WIDTH, ROOF = 12.0, 16.0, 4.6  # level.js BASE_HQ (width, length); the roof is raised (story 13) so the tallest unit, the Mule with its jib up (4.4 m), fits the salvage door
BAY_BACK, BAY_FRONT_TOP = 5.0, 4.7  # the bay roof slab's underside at its back and its front: clear of that unit above the floor
FOOT_DROP = 1.2  # tools/base_sites.mjs FOOT_DROP
L, W = LENGTH / 2, WIDTH / 2

CONCRETE = hexc("#a9a59b")
CONCRETE_DARK = hexc("#8a877f")
EARTH = hexc("#7d6a4f")
SANDBAG = hexc("#b19f78")
MARKING = hexc("#d8d2bc")
DOOR = hexc("#33363a")


def concrete(tone=CONCRETE, ao_lo=0.5):
    def sh(c):
        f = lerp(ao_lo, 1.03, kit.smooth(0.08, 0.6, c.ao))
        if c.fn.z < -0.45:
            f *= 0.75
        return mul3(tone, f)

    return sh


def plinth(g, far):
    # the slab, sloped earth sides down to FOOT_DROP below the floor
    add_hull(g, [Vector((sx * L, sy * W, 0.12)) for sx in (-1, 1) for sy in (-1, 1)]
             + [Vector((sx * (L + 0.05), sy * (W + 0.05), -0.1)) for sx in (-1, 1) for sy in (-1, 1)], P_GROUND, concrete())
    add_hull(g, [Vector((sx * (L + 0.05), sy * (W + 0.05), -0.1)) for sx in (-1, 1) for sy in (-1, 1)]
             + [Vector((sx * (L + 0.9), sy * (W + 0.9), -FOOT_DROP)) for sx in (-1, 1) for sy in (-1, 1)], P_GROUND, concrete(EARTH, 0.6))
    if far:
        return
    # apron markings: an edge line and a broad arrow towards the front
    mk = metal(MARKING, 0.8)
    for y in (-W + 0.6, 2.0):
        box_at(g, (3.1, y, 0.125), (5.6, 0.18, 0.01), P_METAL, mk)
    for k in range(3):
        x = 1.2 + k * 1.6
        board(g, (x, -3.6, 0.125), (x + 0.7, -2.95, 0.125), 0.2, 0.01, UP, P_METAL, mk)
        board(g, (x, -2.3, 0.125), (x + 0.7, -2.95, 0.125), 0.2, 0.01, UP, P_METAL, mk)


def command_block(g, far):
    pt = paint(grime=0.2, ao_lo=0.5)
    y0, y1 = -W + 0.4, 1.6
    x_back, x_front = -L + 0.4, -0.2
    # the armoured block: vertical back and sides, a sloped front plate over a short wall, the
    # roof falling from the back to the front
    pts = []
    for y in (y0, y1):
        pts += [Vector((x_back, y, 0.12)), Vector((x_front, y, 0.12)), Vector((x_front, y, 1.25)), Vector((x_front - 1.3, y, ROOF - 0.1)),
                Vector((x_back, y, ROOF))]
    add_hull(g, pts, P_PAINT, pt)
    # the door in the short front wall, a step
    box_at(g, (x_front + 0.03, -3.4, 0.68), (0.06, 1.2, 1.1), P_METAL, metal(DOOR))
    box_at(g, (x_front + 0.35, -3.4, 0.17), (0.6, 1.6, 0.1), P_GROUND, concrete(CONCRETE_DARK))
    # slit windows along the sloped front
    rise = ROOF - 0.1 - 1.25
    slope = Vector((-1.3, 0.0, rise)).normalized()
    nrm = Vector((rise, 0.0, 1.3)).normalized()
    for y in (-6.0, -1.0, 0.6) if not far else ():
        c = Vector((x_front, y, 1.25)) + slope * 1.35 + nrm * 0.02
        add_hull(g, [c + Vector((0, dy, 0)) + slope * ds for dy in (-0.6, 0.6) for ds in (-0.1, 0.1)]
                 + [c + nrm * 0.03 + Vector((0, dy, 0)) + slope * ds for dy in (-0.6, 0.6) for ds in (-0.1, 0.1)], P_METAL,
                 glow(tanks.GLASS))
    # the radio mast on the back corner, with arms; it sets the building's height
    mx, my = x_back + 0.6, y0 + 0.6
    add_hull(g, [Vector((mx + dx, my + dy, ROOF)) for dx in (-0.22, 0.22) for dy in (-0.22, 0.22)]
             + [Vector((mx + dx, my + dy, 11.0)) for dx in (-0.06, 0.06) for dy in (-0.06, 0.06)], P_METAL, metal(tanks.METAL_LIGHT))
    if far:
        return
    for z, w in ((7.0, 1.6), (9.2, 1.1)):
        box_at(g, (mx, my, z), (0.08, w, 0.08), P_METAL, metal(tanks.METAL))
    box_at(g, (mx, my, ROOF + 0.15), (0.7, 0.7, 0.3), P_METAL, metal(tanks.METAL))
    # roof: a hatch, a vent unit, a sandbag ring with a periscope
    box_at(g, (x_back + 1.6, -1.8, ROOF - 0.12), (0.9, 0.9, 0.22), P_PAINT, pt)
    box_at(g, (x_back + 1.4, -4.2, ROOF + 0.05), (1.0, 1.4, 0.5), P_METAL, metal(tanks.METAL))
    for k in range(4):
        board(g, (x_back + 1.0, -4.85 + k * 0.42, ROOF + 0.31), (x_back + 1.8, -4.85 + k * 0.42, ROOF + 0.31), 0.08, 0.02, UP, P_METAL,
              metal(tanks.GRILLE))


LAUNCHER = (-3.4, 0.0, ROOF - 0.24)  # pivot on the command block's roof (sim MOUNT u, v; roof height there)


def launcher(far):
    """The rocket launcher in base coordinates (the node origin is LAUNCHER): a turntable, a yoke
    and a housing with two tubes pointing forward and up."""
    g = Geo()
    px, py, pz = LAUNCHER
    pt = paint(grime=0.2, ao_lo=0.5)
    mt = metal(tanks.METAL)
    cyl(g, (px, py, pz - 0.05), (px, py, pz + 0.3), 0.75, 0.7, 6 if far else 10, P_METAL, metal(tanks.METAL_LIGHT))
    box_at(g, (px - 0.1, py, pz + 0.75), (1.3, 1.2, 0.7), P_PAINT, pt)
    for dy in (-0.32, 0.32):
        cyl(g, (px - 0.5, py + dy, pz + 0.95), (px + 1.5, py + dy, pz + 1.75), 0.2, 0.2, 5 if far else 8, P_METAL, mt)
        if not far:
            cyl(g, (px + 1.5, py + dy, pz + 1.75), (px + 1.55, py + dy, pz + 1.77), 0.14, 0.14, 8, P_METAL, metal(DOOR))
    return g


def vehicle_bay(g, far):
    pt = paint(grime=0.2, ao_lo=0.45)
    y0, y1 = 2.2, W - 0.4
    xb, xf = -L + 0.4, 0.6
    t = 0.35
    box_at(g, ((xb + xb + t) / 2, (y0 + y1) / 2, (BAY_BACK + 0.12) / 2), (t, y1 - y0, BAY_BACK - 0.12), P_PAINT, pt)  # back wall
    for y in (y0 + t / 2, y1 - t / 2):
        add_hull(g, [Vector((x, y + dy, 0.12)) for x in (xb, xf) for dy in (-t / 2, t / 2)]
                 + [Vector((xb, y + dy, BAY_BACK + 0.02)) for dy in (-t / 2, t / 2)] + [Vector((xf, y + dy, BAY_FRONT_TOP + 0.05)) for dy in (-t / 2, t / 2)], P_PAINT, pt)
    # the roof slab, falling to the front, overhanging it
    add_hull(g, [Vector((xb - 0.1, y, z)) for y in (y0 - 0.15, y1 + 0.15) for z in (BAY_BACK, BAY_BACK + 0.22)]
             + [Vector((xf + 0.5, y, z)) for y in (y0 - 0.15, y1 + 0.15) for z in (BAY_FRONT_TOP, BAY_FRONT_TOP + 0.2)], P_PAINT, pt)
    if far:
        box_at(g, (xb + t + 0.02, (y0 + y1) / 2, (BAY_FRONT_TOP + 0.12) / 2), (0.02, y1 - y0 - 2 * t, BAY_FRONT_TOP - 0.12), P_METAL, metal(DOOR))
        return
    # the dark inside: a back panel and the floor's oil-stained concrete
    box_at(g, (xb + t + 0.02, (y0 + y1) / 2, (BAY_FRONT_TOP + 0.12) / 2), (0.02, y1 - y0 - 2 * t, BAY_FRONT_TOP - 0.12), P_METAL, metal(DOOR))
    box_at(g, ((xb + xf) / 2, (y0 + y1) / 2, 0.125), (xf - xb - t, y1 - y0 - 2 * t, 0.01), P_GROUND, concrete(CONCRETE_DARK))
    # crates (the side's fittings colour) and drums along the outer wall, a lamp over the bay
    fit = paint(grime=0.0, ao_lo=0.5)
    for i, (x, y, s) in enumerate(((-3.6, y1 - 0.9, 1.0), (-2.5, y1 - 0.85, 0.8), (-3.5, y1 - 0.95, 0.7))):
        z = 0.12 + s / 2 + (1.0 if i == 2 else 0.0)
        box_at(g, (x, y, z), (s, s, s), P_FIT, fit)
    for k in range(3):
        cyl(g, (-1.2 + k * 0.7, y1 - 0.7, 0.12), (-1.2 + k * 0.7, y1 - 0.7, 1.0), 0.3, 0.3, 8, P_METAL, metal(hexc("#4f5a3e")))
    box_at(g, (xf + 0.2, (y0 + y1) / 2, BAY_FRONT_TOP - 0.05), (0.2, 0.5, 0.14), P_METAL, glow(tanks.LAMP))


def barriers(g, far):
    # concrete barriers along the apron's sides, sandbag walls at the front corners
    cs = concrete()
    if far:
        for side in (1, -1):
            box_at(g, (3.1, side * (W - 0.35), 0.52), (5.4, 0.5, 0.8), P_GROUND, cs)
        return
    for side in (1, -1):
        y = side * (W - 0.35)
        for k in range(3):
            x = 1.2 + k * 1.85
            add_hull(g, [Vector((x + dx, y + dy, 0.12)) for dx in (-0.8, 0.8) for dy in (-0.32, 0.32)]
                     + [Vector((x + dx, y + dy, 0.92)) for dx in (-0.8, 0.8) for dy in (-0.12, 0.12)], P_GROUND, cs)
    # sandbags: courses of rounded bags in front of the block's door, an L at the bay's corner
    sb = concrete(SANDBAG, 0.45)
    for (x0, y0, x1, y1) in ((0.9, -5.2, 0.9, -1.8), (1.2, 2.0, 2.6, 2.0)):
        n = max(2, int(round(math.hypot(x1 - x0, y1 - y0) / 0.62)))
        for row in range(3):
            for i in range(n - (row % 2)):
                t = (i + 0.5 * (row % 2) + 0.5) / n
                c = Vector((lerp(x0, x1, t), lerp(y0, y1, t), 0.24 + row * 0.22))
                d = Vector((x1 - x0, y1 - y0, 0)).normalized()
                s = Vector((-d.y, d.x, 0))
                add_hull(g, [c + d * dx + s * dy + Vector((0, 0, dz)) for dx in (-0.29, 0.29) for dy in (-0.2, 0.2) for dz in (-0.1, 0.1)]
                         + [c + d * dx * 0.8 + s * dy * 0.8 + Vector((0, 0, 0.12)) for dx in (-0.29, 0.29) for dy in (-0.2, 0.2)], P_GROUND, sb)


def flag(g, far):
    # the pole at the apron's front corner, the flag flying to the side
    px, py = L - 0.5, -W + 1.0
    top = 7.2
    box_at(g, (px, py, (0.12 + top) / 2), (0.12, 0.12, top - 0.12), P_METAL, metal(tanks.METAL_LIGHT))
    fl = paint(grime=0.0, ao_lo=0.85)
    zt, zb = top - 0.1, top - 1.3
    pts = []
    for k in range(4 if far else 7):
        t = k / (3 if far else 6)
        y = py + 0.08 + t * 2.0
        x = px + 0.12 * math.sin(t * math.pi * 1.5)
        pts.append([Vector((x, y, zt)), Vector((x, y, zb - 0.05 * t))])
    for a, b in zip(pts[:-1], pts[1:]):
        quad = a + b
        add_box(g, [quad[0] + Vector((-0.02, 0, 0)), quad[2] + Vector((-0.02, 0, 0)), quad[3] + Vector((-0.02, 0, 0)), quad[1] + Vector((-0.02, 0, 0)),
                    quad[0] + Vector((0.02, 0, 0)), quad[2] + Vector((0.02, 0, 0)), quad[3] + Vector((0.02, 0, 0)), quad[1] + Vector((0.02, 0, 0))],
                P_FLAG, fl)


def build(far):
    g = Geo()
    plinth(g, far)
    command_block(g, far)
    vehicle_bay(g, far)
    barriers(g, far)
    flag(g, far)
    lg = launcher(far)
    kit.finalize([g, lg], 0.12, 2.0)
    tanks.unjitter(g)
    tanks.unjitter(lg)
    return g, lg


def verify(names):
    ok = True
    print("\n%-16s %6s %6s  %s" % ("file", "tris", "limit", "extent (glTF x, y, z)"))
    boxes = {}
    for name in names:
        info = kit.inspect_glb(os.path.join(OUT_DIR, name + ".glb"))
        lim = LIMITS[1 if name.endswith("_far") else 0]
        problems = []
        if info["tris"] > lim:
            problems.append("over triangle limit")
        if info["materials"] != 1 or info["textures"]:
            problems.append("materials %d, textures %d" % (info["materials"], info["textures"]))
        for mname, mi in sorted(info["meshes"].items()):
            if mi["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART"}:
                problems.append("%s attributes %s" % (mname, sorted(mi["attrs"])))
        boxes[name] = info["ymax"]
        print("%-16s %6d %6d  ymax %.2f%s" % (name, info["tris"], lim, info["ymax"], ("  !! " + ", ".join(problems)) if problems else ""))
        ok = ok and not problems
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


def render_checks(cam):
    sides = tanks.side_colours()
    gn = bpy.data.objects.get("ground")
    for s, colours in enumerate(sides):
        obj = tanks.make_object_painted("base", built(False)[0], Vector((0, 0, 0)), colours)
        obj.rotation_euler = (0, 0, math.radians(212))
        bpy.context.view_layer.update()
        kit.frame_camera(cam, [obj], elevation=35, res=(1200, 800), margin=1.1)
        kit.render(os.path.join(SHOT_DIR, "base_hq_side%d.png" % s))
        kit.remove_objects([obj])
    near = tanks.make_object_painted("near", built(False)[0], Vector((0, 0, 0)), sides[0])
    far = tanks.make_object_painted("far", built(True)[0], Vector((0, 0, 0)), sides[0])
    near.location, far.location = (-10, 0, 0), (10, 0, 0)
    for o in (near, far):
        o.rotation_euler = (0, 0, math.radians(212))
    bpy.context.view_layer.update()
    kit.frame_camera(cam, [near, far], elevation=40, res=(1600, 800), margin=1.06)
    kit.render(os.path.join(SHOT_DIR, "base_hq_near_far.png"))
    kit.remove_objects([near, far])
    # the game camera: the base with its start block in front, at the default view and overview
    obj = tanks.make_object_painted("base", built(False)[0], Vector((0, 0, 0)), sides[0])
    objs = [obj]
    for i, (kind, x, y) in enumerate((("tank_light", 13, 0), ("tank_light", 11, 6), ("tank_light", 11, -6), ("tank_heavy", 7, 1),
                                      ("tank_heavy", 5, 7))):
        objs += tanks.place(kind, (x, y, 0), 0.0, prefix="t%d_" % i, colours=sides[0])
    for width in (60, 130, 300):
        kit.game_camera(cam, (4.0, 0.0, 0.0), float(width), res=(1688, 780))
        kit.render(os.path.join(SHOT_DIR, "game_w%d.png" % width))
    tanks.remove_tank(objs[1:])
    kit.remove_objects([obj])
    if gn is not None:
        gn.hide_render = False


_BUILT = {}


def built(far):
    if far not in _BUILT:
        _BUILT[far] = build(far)
    return _BUILT[far]


def run(cam=None, render=None):
    render = kit.RENDER if render is None else render
    os.makedirs(OUT_DIR, exist_ok=True)
    for far in (False, True):
        base, lg = built(far)
        objs = [kit.make_object("base", base), kit.make_object("launcher", lg, Vector(LAUNCHER))]
        kit.export(objs, os.path.join(OUT_DIR, "base_hq%s.glb" % ("_far" if far else "")))
        kit.remove_objects(objs)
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
