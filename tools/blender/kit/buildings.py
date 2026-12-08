"""The placed buildings (story 06): the Workshop, the same for both sides, in its side's paint.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/buildings.py

Options after `--` as for props.py: `--no-render` skips the check images and the build-card picture.
The helpers come from props.py and tanks.py (the shaders, the side paint), imported as modules.
props.py keeps these files when it cleans assets/models (it does not build them).

Output (assets/models/, only these files are written):
    workshop.glb      mesh nodes `base` (level 1: the hangar, the yard strip, the plinth), `lvl2` (what the
                      upgrade adds: the annex bay, the rocket rack, the tall crane mast with its red lamp, the
                      pennant), `crane_arm` (the jib; its node translation is its yaw pivot on the mast top),
                      `door_build` and `door_repair` (the roller doors; each node translation is the middle of the
                      door's top edge, so the view rolls a door up by scaling it along y)
    workshop_far.glb  `base` and `lvl2` (a lump), for beyond 300 m
    in the kit conventions (Blender Z-up exported as glTF Y-up, metres, one material, no textures,
    POSITION, NORMAL, COLOR_0, _PART).
    assets/ui/building_workshop.png: the build card's picture, 160 x 100, the level-1 Workshop in the neutral steel paint.
Check images go to shots/buildings/.

Frame: the floor (the plinth's top) at y = 0; the footprint is src/sim/structures.js STRUCTURES.workshop: 14 m along x
(the front, the big door, at +x as a tank's front, so the sim's heading turns it as a tank) and 12 m across, centred on
the origin. The sim's v axis is Blender -y (doors.js: v = -y). The hangar takes v -6..+2 (Blender y -2..+6), 5 m high
at its sawtooth roof; the yard strip v +2..+6 (Blender y -6..-2) is an empty fenced pad at level 1 and the annex at
level 2, so the footprint never changes. Doors (src/sim/doors.js WORKSHOP_DOORS): build in the front wall (u +7, v -2,
5 m wide), repair in the hangar's outer side wall (u -2, v -6, 5 m wide, red-white stripes).

_PART as tanks.py: 0 the walls, roofs, doors and pennant (the side's paint), 1 concrete and earth, 4 crates (the side's
fittings colour), 5 metal, glass and markings (own colours).
"""

import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as kit  # noqa: E402
import tanks  # noqa: E402  (the shaders and the side paint)

Geo, add_hull, box_at, board = kit.Geo, kit.add_hull, kit.box_at, kit.board
hexc, lerp, mul3 = kit.hexc, kit.lerp, kit.mul3
UP = kit.UP
paint, metal, glow, cyl = tanks.paint, tanks.metal, tanks.glow, tanks.cyl
P_PAINT, P_GROUND, P_FIT, P_METAL = 0, 1, 4, 5

OUT_DIR = kit.OUT_DIR
SHOT_DIR = os.path.join(kit.ROOT, "shots", "buildings")
UI_DIR = os.path.join(kit.ROOT, "assets", "ui")
NAMES = ["workshop", "workshop_far"]
LIMITS = {"near": 4000, "lvl2": 1200, "far": 1000}  # triangles: level 1 near (base, doors, arm), lvl2 near, the whole far
LENGTH, WIDTH, HEIGHT = 14.0, 12.0, 5.0  # structures.js STRUCTURES.workshop
L = LENGTH / 2
FOOT_DROP = 1.2  # as base_hq.py: the plinth reaches this far below the floor (structures.js MAX_TILT 1 m)
FLOOR = 0.12
HY0, HY1 = -2.0, 6.0  # the hangar across (Blender y; v -6..+2)
YY0, YY1 = -6.0, -2.0  # the yard strip / annex (v +2..+6)
WALL, ROOF_TOP = 3.8, HEIGHT  # the hangar's eaves and the sawtooth's ridges
ANNEX_WALL, ANNEX_TOP = 3.0, 4.0
BUILD_DOOR = {"y": 2.0, "w": 5.0, "h": 3.6}  # doors.js: u +7, v -2
REPAIR_DOOR = {"x": -2.0, "w": 5.0, "h": 3.2}  # doors.js: u -2, v -6 (Blender y +6)
MAST = (-6.3, -5.5)  # the tall crane mast (lvl2), in the yard's back corner
MAST_TOP = 8.4
ARM_PIVOT = (MAST[0], MAST[1], MAST_TOP)

CONCRETE = hexc("#a9a59b")
CONCRETE_DARK = hexc("#8a877f")
EARTH = hexc("#7d6a4f")
MARKING = hexc("#d8c25a")
DOOR_DARK = hexc("#1d1f21")
RED = hexc("#b8322a")
WHITE = hexc("#e4e0d6")
LAMP_RED = hexc("#ff3a2a")
DRUM = hexc("#4f5a3e")


def concrete(tone=CONCRETE, ao_lo=0.5):
    def sh(c):
        f = lerp(ao_lo, 1.03, kit.smooth(0.08, 0.6, c.ao))
        if c.fn.z < -0.45:
            f *= 0.75
        return mul3(tone, f)

    return sh


def plinth(g, far):
    hw = WIDTH / 2
    add_hull(g, [Vector((sx * L, sy * hw, FLOOR)) for sx in (-1, 1) for sy in (-1, 1)]
             + [Vector((sx * (L + 0.05), sy * (hw + 0.05), -0.1)) for sx in (-1, 1) for sy in (-1, 1)], P_GROUND, concrete())
    add_hull(g, [Vector((sx * (L + 0.05), sy * (hw + 0.05), -0.1)) for sx in (-1, 1) for sy in (-1, 1)]
             + [Vector((sx * (L + 0.9), sy * (hw + 0.9), -FOOT_DROP)) for sx in (-1, 1) for sy in (-1, 1)], P_GROUND, concrete(EARTH, 0.6))


def sawtooth(g, y0, y1, wall, top, teeth, pt, glass, far):
    """Walls from FLOOR to `wall` over x -L..L, y0..y1, and `teeth` sawtooth roof prisms rising to `top` (glazed faces to +x)."""
    add_hull(g, [Vector((x, y, z)) for x in (-L, L) for y in (y0, y1) for z in (FLOOR, wall)], P_PAINT, pt)
    step = LENGTH / teeth
    for i in range(teeth):
        x0, x1 = -L + i * step, -L + (i + 1) * step
        add_hull(g, [Vector((x0, y, wall)) for y in (y0 - 0.15, y1 + 0.15)] + [Vector((x1, y, wall)) for y in (y0 - 0.15, y1 + 0.15)]
                 + [Vector((x1, y, top)) for y in (y0 - 0.15, y1 + 0.15)], P_PAINT, pt)
        if not far:
            box_at(g, (x1 - 0.03, (y0 + y1) / 2, (wall + top) / 2 + 0.05), (0.05, y1 - y0 - 0.6, (top - wall) * 0.7), P_METAL, glass)


def door_opening(g, centre, size):
    box_at(g, centre, size, P_METAL, metal(DOOR_DARK, 0.9))


def hangar(g, far):
    pt = paint(grime=0.22, ao_lo=0.5)
    sawtooth(g, HY0, HY1, WALL, ROOF_TOP, 3, pt, glow(tanks.GLASS), far)
    # the dark openings behind the roller doors (the doors are their own nodes)
    d = BUILD_DOOR
    door_opening(g, (L + 0.02, d["y"], FLOOR + d["h"] / 2), (0.04, d["w"], d["h"]))
    r = REPAIR_DOOR
    door_opening(g, (r["x"], HY1 + 0.02, FLOOR + r["h"] / 2), (r["w"], 0.04, r["h"]))
    if far:
        return
    # door frames: lintels and posts in metal
    mt = metal(tanks.METAL)
    box_at(g, (L + 0.08, d["y"], FLOOR + d["h"] + 0.15), (0.16, d["w"] + 0.5, 0.3), P_METAL, mt)
    for s in (-1, 1):
        box_at(g, (L + 0.08, d["y"] + s * (d["w"] / 2 + 0.15), FLOOR + d["h"] / 2), (0.16, 0.3, d["h"]), P_METAL, mt)
        box_at(g, (r["x"] + s * (r["w"] / 2 + 0.15), HY1 + 0.08, FLOOR + r["h"] / 2), (0.3, 0.16, r["h"]), P_METAL, mt)
    box_at(g, (r["x"], HY1 + 0.08, FLOOR + r["h"] + 0.15), (r["w"] + 0.5, 0.16, 0.3), P_METAL, mt)
    # a lamp over each door, a small man door in the front wall beside the big one
    box_at(g, (L + 0.2, d["y"], WALL - 0.1), (0.2, 0.6, 0.14), P_METAL, glow(tanks.LAMP))
    box_at(g, (r["x"], HY1 + 0.2, r["h"] + 0.5), (0.6, 0.2, 0.14), P_METAL, glow(tanks.LAMP))
    box_at(g, (L + 0.03, 5.2, FLOOR + 1.0), (0.06, 0.9, 2.0), P_METAL, metal(DOOR_DARK))
    # the gantry crane rail over the front apron: two brackets on the roof edge, a beam sticking out
    for y in (0.0, 4.0):
        board(g, (L - 0.6, y, WALL), (L + 1.4, y, WALL + 0.9), 0.18, 0.18, Vector((0, 1, 0)), P_METAL, mt)
    box_at(g, (L + 1.3, 2.0, WALL + 0.95), (0.25, 5.0, 0.25), P_METAL, metal(tanks.METAL_LIGHT))
    box_at(g, (L + 1.3, 2.3, WALL + 0.55), (0.35, 0.5, 0.5), P_METAL, mt)  # the trolley
    # roof vents
    for x in (-4.5, 0.2):
        cyl(g, (x, 4.6, WALL + 0.4), (x, 4.6, WALL + 1.0), 0.32, 0.26, 8, P_METAL, mt)


def yard(g, far):
    """The level-1 yard strip: a painted concrete pad and a low fence; the annex (lvl2) stands on it."""
    box_at(g, (0, (YY0 + YY1) / 2, FLOOR + 0.01), (LENGTH - 0.4, YY1 - YY0 - 0.3, 0.02), P_GROUND, concrete(CONCRETE_DARK))
    if far:
        return
    mk = metal(MARKING, 0.85)
    for x in (-5.0, 0.0, 5.0):  # parking marks
        box_at(g, (x, (YY0 + YY1) / 2, FLOOR + 0.025), (0.12, 3.0, 0.01), P_METAL, mk)
    box_at(g, (0, YY0 + 0.45, FLOOR + 0.025), (LENGTH - 1.0, 0.12, 0.01), P_METAL, mk)
    fence = metal(tanks.METAL_LIGHT)
    xs = [-L + 0.15 + i * (LENGTH - 0.3) / 6 for i in range(7)]
    for x in xs:
        box_at(g, (x, YY0 + 0.15, FLOOR + 0.6), (0.1, 0.1, 1.2), P_METAL, fence)
    for z in (0.55, 1.15):
        box_at(g, (0, YY0 + 0.15, FLOOR + z), (LENGTH - 0.3, 0.05, 0.05), P_METAL, fence)
    for x in (-L + 0.15, L - 0.15):
        box_at(g, (x, (YY0 + YY1) / 2, FLOOR + 0.6), (0.1, 0.1, 1.2), P_METAL, fence)
        box_at(g, (x, (YY0 + YY1) / 2, FLOOR + 1.15), (0.05, YY1 - YY0, 0.05), P_METAL, fence)


def props_near(g):
    """Oil drums by the front corner, a tool rack and crates on the side wall."""
    for k, (x, y) in enumerate(((L + 0.6, 5.0), (L + 0.6, 5.7), (L + 1.25, 5.35))):
        cyl(g, (x, y, FLOOR), (x, y, FLOOR + 0.9), 0.3, 0.3, 8, P_METAL, metal(DRUM if k != 2 else RED))
    mt = metal(tanks.METAL)
    box_at(g, (3.5, HY1 + 0.25, 1.4), (2.2, 0.1, 1.6), P_METAL, metal(tanks.GRILLE))  # the tool board
    for k in range(5):
        box_at(g, (2.6 + 0.45 * k, HY1 + 0.33, 1.3 + 0.2 * (k % 2)), (0.08, 0.06, 0.7), P_METAL, mt)
    fit = paint(grime=0.0, ao_lo=0.5)
    for (x, s, z) in ((5.4, 0.9, 0), (5.4, 0.7, 0.9), (-5.6, 0.8, 0)):
        box_at(g, (x, HY1 + 0.6, FLOOR + z + s / 2), (s, s, s), P_FIT, fit)


def door_geo(axis, w, h, stripes=False):
    """A roller door hanging down from its top edge at the origin: `axis` 'x' (in a wall facing +x) or 'y'."""
    g = Geo()
    pt = paint(grime=0.1, ao_lo=0.6)
    size = (0.18, w, h) if axis == "x" else (w, 0.18, h)
    box_at(g, (0, 0, -h / 2), size, P_PAINT, pt)
    slat = (0.2, w, 0.04) if axis == "x" else (w, 0.2, 0.04)
    for k in range(1, 6):
        box_at(g, (0, 0, -h * k / 6), slat, P_METAL, metal(tanks.METAL))
    if stripes:  # red-white stripes along the foot: the repair door
        n = 6
        for k in range(n):
            x = -w / 2 + (k + 0.5) * w / n
            box_at(g, (x, 0.06, -h + 0.3), (w / n, 0.12, 0.5), P_METAL, metal(RED if k % 2 else WHITE, 0.8))
    return g


def level2(far):
    """What the upgrade adds (node lvl2): the annex bay, the rocket rack, the tall crane mast and lamp, the pennant."""
    g = Geo()
    pt = paint(grime=0.22, ao_lo=0.5)
    if far:
        add_hull(g, [Vector((x, y, z)) for x in (-L, L) for y in (YY0, YY1) for z in (FLOOR, ANNEX_TOP)], P_PAINT, pt)
        return g
    sawtooth(g, YY0, YY1, ANNEX_WALL, ANNEX_TOP, 2, pt, glow(tanks.GLASS), far)
    # its own small roller door, shut, in the front
    box_at(g, (L + 0.05, -4.0, FLOOR + 1.3), (0.12, 2.8, 2.6), P_PAINT, paint(grime=0.1, ao_lo=0.6))
    box_at(g, (L + 0.08, -4.0, FLOOR + 2.75), (0.16, 3.2, 0.25), P_METAL, metal(tanks.METAL))
    # the rocket rack on the hangar roof: a rail and three tubes pointing up (a Scorpion's, for show)
    mt = metal(tanks.METAL)
    box_at(g, (-1.0, 3.0, ROOF_TOP - 0.55), (0.3, 3.4, 0.25), P_METAL, mt)
    for k in range(3):
        y = 1.9 + k * 1.1
        cyl(g, (-1.0, y, ROOF_TOP - 0.45), (-0.6, y, ROOF_TOP + 1.6), 0.28, 0.28, 8, P_METAL, metal(tanks.METAL_LIGHT))
        cyl(g, (-0.6, y, ROOF_TOP + 1.6), (-0.59, y, ROOF_TOP + 1.63), 0.2, 0.2, 8, P_METAL, metal(DOOR_DARK))
    # the tall crane mast in the yard's back corner, a red lamp on top
    mx, my = MAST
    add_hull(g, [Vector((mx + dx, my + dy, FLOOR)) for dx in (-0.3, 0.3) for dy in (-0.3, 0.3)]
             + [Vector((mx + dx, my + dy, MAST_TOP)) for dx in (-0.18, 0.18) for dy in (-0.18, 0.18)], P_METAL, metal(MARKING, 0.7))
    for z in (2.5, 5.0, 7.2):
        box_at(g, (mx, my, z), (0.7, 0.7, 0.08), P_METAL, mt)
    box_at(g, (mx, my, MAST_TOP + 0.85), (0.3, 0.3, 0.3), P_METAL, glow(LAMP_RED))
    # the pennant on the hangar roof, in the side's paint
    px, py = 4.5, 5.2
    box_at(g, (px, py, ROOF_TOP + 1.0), (0.08, 0.08, 2.0), P_METAL, metal(tanks.METAL_LIGHT))
    fl = paint(grime=0.0, ao_lo=0.85)
    add_hull(g, [Vector((px, py - 0.04, ROOF_TOP + 1.9)), Vector((px, py - 0.04, ROOF_TOP + 1.2)), Vector((px + 1.6, py - 0.04, ROOF_TOP + 1.6)),
                 Vector((px, py + 0.04, ROOF_TOP + 1.9)), Vector((px, py + 0.04, ROOF_TOP + 1.2)), Vector((px + 1.6, py + 0.04, ROOF_TOP + 1.6))], P_PAINT, fl)
    return g


def crane_arm(far):
    """The jib in base coordinates (the node origin is ARM_PIVOT): a slewing head, a lattice jib along +x over the annex, a hook."""
    g = Geo()
    px, py, pz = ARM_PIVOT
    yel = metal(MARKING, 0.7)
    box_at(g, (px, py, pz + 0.3), (0.8, 0.8, 0.5), P_METAL, yel)
    box_at(g, (px + 4.5, py, pz + 0.55), (9.0, 0.35, 0.3), P_METAL, yel)
    box_at(g, (px - 1.4, py, pz + 0.5), (1.6, 0.6, 0.6), P_METAL, metal(tanks.METAL))  # counterweight
    if not far:
        box_at(g, (px + 7.5, py, pz - 1.4), (0.04, 0.04, 3.6), P_METAL, metal(DOOR_DARK))  # cable
        box_at(g, (px + 7.5, py, pz - 3.3), (0.3, 0.3, 0.3), P_METAL, metal(RED))  # hook block
    return g


def build(far):
    g = Geo()
    plinth(g, far)
    hangar(g, far)
    yard(g, far)
    if not far:
        props_near(g)
    l2 = level2(far)
    geos = [g, l2]
    arm = None
    doors = []
    if not far:
        arm = crane_arm(far)
        d, r = BUILD_DOOR, REPAIR_DOOR
        doors = [("door_build", door_geo("x", d["w"], d["h"]), Vector((L + 0.1, d["y"], FLOOR + d["h"]))),
                 ("door_repair", door_geo("y", r["w"], r["h"], stripes=True), Vector((r["x"], HY1 + 0.1, FLOOR + r["h"])))]
        for _, dg, pivot in doors:  # into the model's frame: make_object takes the pivot off again
            dg.v = [v + pivot for v in dg.v]
        geos += [arm] + [dg for _, dg, _ in doors]
    kit.finalize(geos, FLOOR, 2.0)
    for x in geos:
        tanks.unjitter(x)
    return {"base": g, "lvl2": l2, "arm": arm, "doors": doors}


_BUILT = {}


def built(far):
    if far not in _BUILT:
        _BUILT[far] = build(far)
    return _BUILT[far]


def objects(far, colours=None, lvl2=True, arm=True):
    b = built(far)
    mk = (lambda n, g, o=Vector((0, 0, 0)): tanks.make_object_painted(n, g, o, colours)) if colours else (lambda n, g, o=Vector((0, 0, 0)): kit.make_object(n, g, o))
    objs = [mk("base", b["base"])]
    if lvl2:
        objs.append(mk("lvl2", b["lvl2"]))
    if b["arm"] is not None and arm:
        objs.append(mk("crane_arm", b["arm"], Vector(ARM_PIVOT)))
    for name, dg, pivot in b["doors"]:
        objs.append(mk(name, dg, pivot))
    return objs


def verify():
    ok = True
    print("\n%-16s %6s  %s" % ("file", "tris", "meshes"))
    for name in NAMES:
        info = kit.inspect_glb(os.path.join(OUT_DIR, name + ".glb"))
        far = name.endswith("_far")
        problems = []
        meshes = info["meshes"]
        want = {"base", "lvl2"} if far else {"base", "lvl2", "crane_arm", "door_build", "door_repair"}
        if set(meshes) != want:
            problems.append("meshes %s" % sorted(meshes))
        if far and info["tris"] > LIMITS["far"]:
            problems.append("over the far limit")
        if not far:
            l2 = meshes.get("lvl2", {}).get("tris", 0)
            if info["tris"] - l2 > LIMITS["near"]:
                problems.append("level 1 over %d" % LIMITS["near"])
            if l2 > LIMITS["lvl2"]:
                problems.append("lvl2 over %d" % LIMITS["lvl2"])
        if info["materials"] != 1 or info["textures"]:
            problems.append("materials %d, textures %d" % (info["materials"], info["textures"]))
        for mname, mi in sorted(meshes.items()):
            if mi["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART"}:
                problems.append("%s attributes %s" % (mname, sorted(mi["attrs"])))
        print("%-16s %6d  %s%s" % (name, info["tris"], ", ".join("%s %d" % (k, v["tris"]) for k, v in sorted(meshes.items())),
                                   ("  !! " + ", ".join(problems)) if problems else ""))
        ok = ok and not problems
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


def render_checks(cam):
    sides = tanks.side_colours()
    gn = bpy.data.objects.get("ground")
    for lvl in (1, 2):
        for s, colours in enumerate(sides):
            objs = objects(False, colours, lvl2=lvl == 2, arm=lvl == 2)
            bpy.context.view_layer.update()
            kit.frame_camera(cam, objs, elevation=35, res=(1200, 800), margin=1.1)
            kit.render(os.path.join(SHOT_DIR, "workshop_l%d_side%d.png" % (lvl, s)))
            kit.remove_objects(objs)
    near = objects(False, sides[0])
    far = objects(True, sides[0])
    for o in near:
        o.location.x -= 12
    for o in far:
        o.location.x += 12
    bpy.context.view_layer.update()
    kit.frame_camera(cam, near + far, elevation=40, res=(1600, 800), margin=1.06)
    kit.render(os.path.join(SHOT_DIR, "workshop_near_far.png"))
    kit.remove_objects(near + far)
    for lvl in (1, 2):  # at the game camera
        objs = objects(False, sides[0], lvl2=lvl == 2, arm=lvl == 2)
        for width in (60, 130):
            kit.game_camera(cam, (0.0, 0.0, 0.0), float(width), res=(1688, 780))
            kit.render(os.path.join(SHOT_DIR, "game_l%d_w%d.png" % (lvl, width)))
        kit.remove_objects(objs)
    if gn is not None:
        gn.hide_render = False


def render_ui(cam):
    """The build card's picture: assets/ui/building_workshop.png, 160 x 100, transparent, level 1, neutral steel paint."""
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    os.makedirs(UI_DIR, exist_ok=True)
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = "RGBA"
    if ground is not None:
        ground.hide_render = True
    try:
        objs = objects(False, tanks.NEUTRAL_SIDE, lvl2=False, arm=False)
        kit.frame_camera(cam, objs, elevation=30, res=(160, 100), margin=1.04)
        kit.render(os.path.join(UI_DIR, "building_workshop.png"))
        kit.remove_objects(objs)
    finally:
        sc.render.film_transparent = False
        sc.render.image_settings.color_mode = "RGB"
        if ground is not None:
            ground.hide_render = False


def run(cam=None, render=None):
    render = kit.RENDER if render is None else render
    os.makedirs(OUT_DIR, exist_ok=True)
    for far in (False, True):
        objs = objects(far)
        kit.export(objs, os.path.join(OUT_DIR, "workshop%s.glb" % ("_far" if far else "")))
        kit.remove_objects(objs)
    ok = verify()
    if render:
        cam = cam if cam is not None else kit.setup_scene()
        render_ui(cam)
        render_checks(cam)
    return ok


def main():
    cam = kit.setup_scene()
    if not run(cam):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
