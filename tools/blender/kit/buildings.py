"""The placed buildings (story 06, 05): the Workshop and the two turrets, the same for both sides, in their side's paint.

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
    turret_gun.glb / turret_rocket.glb  (story 05; the Badger and the Hornet turret) mesh nodes `base` (the octagonal concrete drum, its
                      sandbag ring and, for the rocket turret, the Hornet's pedestal) and `head` (what yaws: the gun turret's armoured head
                      with its barrel, the rocket turret's pod of six tubes on its cradle; the node translation is the yaw pivot: for the
                      rocket turret also the trunnion the view tips it about)
    turret_gun_far.glb / turret_rocket_far.glb  the same two nodes as lumps
    assets/ui/building_gunTurret.png, building_rocketTurret.png: the build cards' pictures (160 x 100).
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
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as kit  # noqa: E402
import tanks  # noqa: E402  (the shaders and the side paint)
import shapes  # noqa: E402  (bevelled boxes, lofts, turned shapes, tubes)

Geo, add_hull, box_at, board = kit.Geo, kit.add_hull, kit.box_at, kit.board
hexc, lerp, mul3 = kit.hexc, kit.lerp, kit.mul3
UP = kit.UP
paint, metal, glow, cyl = tanks.paint, tanks.metal, tanks.glow, tanks.cyl
P_PAINT, P_GROUND, P_FIT, P_METAL = 0, 1, 4, 5

OUT_DIR = kit.OUT_DIR
SHOT_DIR = os.path.join(kit.ROOT, "shots", "buildings")
UI_DIR = os.path.join(kit.ROOT, "assets", "ui")
TURRETS = {"turret_gun": "gunTurret", "turret_rocket": "rocketTurret"}  # model -> structure kind (the card picture is building_<kind>.png)
NAMES = ["workshop", "workshop_far"] + [n + sfx for n in TURRETS for sfx in ("", "_far")]
LIMITS = {"near": 6000, "lvl2": 1800, "far": 1000, "turret": 2700, "turret_far": 400}  # triangles: level 1 near (base, doors, arm), lvl2 near, the whole far
LENGTH, WIDTH, HEIGHT = 14.0, 12.0, 5.0  # structures.js STRUCTURES.workshop
L = LENGTH / 2
FOOT_DROP = 1.2  # as base_hq.py: the plinth reaches this far below the floor (structures.js MAX_TILT 1 m)
FLOOR = 0.12
HY0, HY1 = -2.0, 6.0  # the hangar across (Blender y; v -6..+2)
YY0, YY1 = -6.0, -2.0  # the yard strip / annex (v +2..+6)
WALL, ROOF_TOP = 4.9, 5.4  # eaves clear the tallest unit (the Mule's jib 4.4 m, story 13)  # the hangar's eaves and the sawtooth's ridges
ANNEX_WALL, ANNEX_TOP = 3.0, 4.0
BUILD_DOOR = {"y": 2.0, "w": 5.0, "h": 4.6}  # doors.js: u +7, v -2
REPAIR_DOOR = {"x": -2.0, "w": 5.0, "h": 4.6}  # doors.js: u -2, v -6 (Blender y +6)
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


# ---- the turrets (story 05): structures.js STRUCTURES.gunTurret / rocketTurret, 4 x 4 m, 3 m high ----
T_TOP = 1.0  # the concrete drum's top (the sim's muzzle heights are 2.4 gun, 2.8 rocket above the floor at z 0.12)
T_R = 2.0  # the octagon's flat-to-flat half width: the footprint is 4 x 4
GUN_PIVOT = (0.0, 0.0, 1.1)  # the gun head's yaw pivot (the node's translation)
ROCKET_PIVOT = (0.0, 0.0, 2.25)  # the Hornet's trunnion, on the yaw axis: the view yaws and tips the head about it
SANDBAG = hexc("#b19f78")
STEEL = hexc("#7b7f82")


TURRET_SIDES = 24  # the drum's, the skirt's and the turntable's sides (near; far 12)
DRUM_R = 1.7  # the drum's foot radius: the sandbag ring round it stays inside the 4 x 4 m footprint
BAG_R = 1.86  # the sandbag ring's radius (the bags' centres, lower course)


def superellipse(a, b, n, p=3.0, phase=0.0, cy=0.0, cz=0.0):
    """n points (y, z) counter-clockwise round the rounded rectangle |y/a|^p + |z/b|^p = 1 about (cy, cz)."""
    out = []
    for i in range(n):
        t = phase + math.tau * i / n
        c, s = math.cos(t), math.sin(t)
        out.append((cy + a * math.copysign(abs(c) ** (2.0 / p), c), cz + b * math.copysign(abs(s) ** (2.0 / p), s)))
    return out


def x_rings(rows, n, p, origin=(0.0, 0.0, 0.0)):
    """Loft sections across x: per row (x, half width, half height, centre z) a rounded rectangle of n points."""
    ox, oy, oz = origin
    return [[Vector((ox + x, oy + y, oz + z)) for y, z in superellipse(a, b, n, p, math.pi / n, 0.0, zc)] for x, a, b, zc in rows]


def sandbag(g, c, d, length, width, height, part, shader, ring=6):
    """A filled bag lying along the horizontal unit vector `d`, centred on `c`: a loft of four rounded sections, pinched at the
    ends (48 triangles with the default ring)."""
    d = Vector(d).normalized()
    s = Vector((-d.y, d.x, 0.0))
    up = Vector((0.0, 0.0, 1.0))
    secs = []
    for t, k in ((-0.5, 0.6), (-0.36, 1.0), (0.36, 1.0), (0.5, 0.6)):
        secs.append([c + d * (t * length) + s * (y * k) + up * (z * (0.5 + 0.5 * k)) for y, z in superellipse(width / 2, height / 2, ring, 2.4, math.pi / 2)])
    return shapes.loft(g, secs, part, shader, crease=set())


def turret_base(g, far, rocket):
    """The round concrete drum on its earth skirt, a ring of sandbags round its foot (open at the back, -x, where the crew steps
    in), the turntable, and for the rocket turret the Hornet's pedestal."""
    n = 12 if far else TURRET_SIDES
    o = Vector((0.0, 0.0, 0.0))
    shapes.revolve(g, o, UP, [(T_R + 0.72, -FOOT_DROP - 0.1), (DRUM_R + 0.06, -0.04)], n, P_GROUND, concrete(EARTH, 0.6), cap_top=False)
    if far:
        drum = [(DRUM_R + 0.04, -0.06), (DRUM_R + 0.04, FLOOR + 0.12, True), (DRUM_R - 0.12, T_TOP - 0.06), (DRUM_R - 0.2, T_TOP)]
    else:  # a battered wall (its foot behind the sandbags), a rounded lip
        drum = [(DRUM_R + 0.04, -0.06), (DRUM_R - 0.09, T_TOP - 0.08), (DRUM_R - 0.14, T_TOP - 0.01), (DRUM_R - 0.22, T_TOP)]
    shapes.revolve(g, o, UP, drum, n, P_GROUND, concrete())
    lite = metal(tanks.METAL_LIGHT)
    shapes.revolve(g, (0, 0, T_TOP - 0.02), UP, [(1.15, 0.0), (1.15, 0.1), (1.1, 0.14)], n, P_METAL, lite)
    if rocket:  # the Hornet's pedestal (base_view.js hornetGeometry): a foot, a column, a bearing plate
        if far:
            shapes.revolve(g, (0, 0, T_TOP + 0.1), UP, [(0.95, 0.0), (0.95, 0.25)], 10, P_METAL, lite)
            shapes.revolve(g, (0, 0, T_TOP + 0.35), UP, [(0.5, -0.1), (0.44, 1.6)], 8, P_METAL, metal(DOOR_DARK, 0.9), cap_top=False)
            shapes.revolve(g, (0, 0, 1.9), UP, [(0.85, 0.0), (0.85, 0.15)], 10, P_METAL, lite)
        else:
            shapes.revolve(g, (0, 0, T_TOP + 0.1), UP, [(0.95, 0.0), (0.95, 0.2), (0.88, 0.25, True), (0.52, 0.27)], 16, P_METAL, lite, cap_top=False)
            shapes.revolve(g, (0, 0, T_TOP + 0.35), UP, [(0.5, -0.1), (0.44, 1.6)], 12, P_METAL, metal(DOOR_DARK, 0.9), cap_top=False)
            shapes.revolve(g, (0, 0, 1.9), UP, [(0.78, 0.0), (0.85, 0.05), (0.85, 0.12), (0.8, 0.15)], 16, P_METAL, lite)
    if far:
        return
    sb = concrete(SANDBAG, 0.45)
    for row in range(2):
        k = 14 - row
        r = BAG_R - 0.05 * row
        for i in range(k):
            a = math.radians(-150 + 300 * (i + 0.5 * row + 0.5) / 14)
            c = Vector((math.cos(a) * r, math.sin(a) * r, FLOOR + 0.13 + row * 0.24))
            sandbag(g, c, (-math.sin(a), math.cos(a), 0.0), 0.68, 0.32, 0.27, P_GROUND, sb)


def gun_head(far):
    """The Badger's head (in base coordinates, pivot GUN_PIVOT): a collar on the turntable, a rounded cast turret lofted along x,
    a round mantlet and one barrel with a thickened root and a muzzle brake; a hatch, a sight and a stowage box at the back."""
    g = Geo()
    p = Vector(GUN_PIVOT)
    pt = paint(grime=0.0, ao_lo=0.5)
    steel = metal(STEEL, 0.9)
    shapes.revolve(g, p, UP, [(1.06, 0.0), (1.06, 0.18), (1.0, 0.26)], 12 if far else 24, P_PAINT, pt)
    rows = [(-1.32, 0.5, 0.3, 0.8), (-1.2, 0.86, 0.5, 0.82), (-0.75, 1.0, 0.62, 0.86), (0.15, 1.02, 0.64, 0.86),
            (0.75, 0.88, 0.56, 0.93), (1.0, 0.62, 0.42, 1.0)]
    if far:
        rows = [rows[k] for k in (0, 2, 4, 5)]
    shapes.loft(g, x_rings(rows, 8 if far else 20, 2.6, p), P_PAINT, pt, crease=set())
    gz = p.z + 1.3  # the barrel's axis (sim muzzle height 2.4 above the floor)
    ax = Vector((1.0, 0.0, 0.0))
    if far:
        shapes.revolve(g, (p.x + 0.92, 0, gz), ax, [(0.3, 0.0), (0.3, 0.3)], 8, P_PAINT, pt)
        shapes.tube(g, (p.x + 1.2, 0, gz), (p.x + 3.16, 0, gz), 0.13, 6, P_METAL, steel)
        shapes.tube(g, (p.x + 3.15, 0, gz), (p.x + 3.5, 0, gz), 0.18, 6, P_METAL, metal(DOOR_DARK, 0.9))
        return g
    shapes.revolve(g, (p.x + 0.9, 0, gz), ax, [(0.3, 0.0), (0.34, 0.1), (0.33, 0.26), (0.24, 0.38)], 16, P_PAINT, pt)
    n = 16
    shapes.loft(g, [[Vector((p.x + x, math.cos(math.tau * i / n) * r, gz + math.sin(math.tau * i / n) * r)) for i in range(n)]
                    for x, r in ((1.24, 0.17), (1.62, 0.155), (1.78, 0.12))], P_METAL, steel, crease=set())
    shapes.tube(g, (p.x + 1.76, 0, gz), (p.x + 3.12, 0, gz), 0.115, n, P_METAL, steel)
    shapes.revolve(g, (p.x + 3.1, 0, gz), ax, [(0.13, 0.0), (0.19, 0.05), (0.19, 0.33), (0.15, 0.4, True), (0.085, 0.4)], n, P_METAL,
                   metal(DOOR_DARK, 0.9), cap_top=False)
    shapes.revolve(g, (p.x + 3.1, 0, gz), ax, [(0.085, 0.4)], n, P_METAL, metal(hexc("#0c0c0d"), 1.0))  # the bore
    # the commander's hatch, the gunner's sight, a stowage box across the back
    shapes.revolve(g, (p.x - 0.35, 0.34, p.z + 1.42), UP, [(0.3, 0.0), (0.3, 0.07), (0.26, 0.11)], 16, P_PAINT, pt)
    shapes.bevel_box(g, (p.x + 0.05, -0.42, p.z + 1.55), (0.42, 0.26, 0.24), P_PAINT, pt, bevel=0.05)
    box_at(g, (p.x + 0.265, -0.42, p.z + 1.58), (0.02, 0.2, 0.1), P_METAL, glow(tanks.GLASS))
    shapes.bevel_box(g, (p.x - 1.3, 0.0, p.z + 0.74), (0.34, 1.3, 0.42), P_FIT, paint(grime=0.0, ao_lo=0.5), bevel=0.05)
    return g


def rocket_head(far):
    """The Hornet head (base_view.js hornetGeometry, pivot ROCKET_PIVOT = the trunnion): a cradle with yoke arms and trunnion caps,
    the rounded pod, six tubes standing out of its front with dark mouths, a sight."""
    g = Geo()
    p = Vector(ROCKET_PIVOT)
    pt = paint(grime=0.0, ao_lo=0.5)
    dark = metal(DOOR_DARK, 0.9)
    steel = metal(STEEL, 0.9)
    pod = [(-0.72, 0.86, 0.62, 0.45), (-0.6, 0.98, 0.72, 0.45), (1.56, 0.98, 0.72, 0.45), (1.68, 0.9, 0.66, 0.45)]
    tubes = [(y, z) for z in (0.1, 0.8) for y in (-0.62, 0.0, 0.62)]
    mouth = metal(hexc("#0c0c0d"), 1.0)
    ax = Vector((1.0, 0.0, 0.0))
    if far:  # the pod reaches the tubes' mouths, dark discs on its front
        box_at(g, (p.x - 0.1, p.y, p.z - 0.12), (1.2, 1.6, 0.36), P_METAL, metal(tanks.METAL))
        shapes.loft(g, x_rings([pod[1], (2.26, 0.98, 0.72, 0.45)], 8, 3.0, p), P_PAINT, pt)
        for y, z in tubes:
            shapes.revolve(g, (p.x + 2.27, y, p.z + z), ax, [(0.2, 0.0)], 6, P_METAL, mouth)
        return g
    shapes.bevel_box(g, (p.x - 0.1, p.y, p.z - 0.12), (1.2, 1.6, 0.36), P_METAL, metal(tanks.METAL), bevel=0.06)  # the cradle
    for s in (-1, 1):  # yoke arms up the pod's sides, round trunnion caps
        shapes.bevel_box(g, (p.x - 0.1, s * 1.06, p.z + 0.02), (0.6, 0.14, 0.62), P_METAL, metal(tanks.METAL), bevel=0.04)
        shapes.revolve(g, (p.x - 0.1, s * 1.12, p.z + 0.1), (0, s, 0), [(0.22, 0.0), (0.22, 0.06), (0.17, 0.1)], 12, P_METAL, steel)
    shapes.loft(g, x_rings(pod, 16, 3.0, p), P_PAINT, pt, crease=set())
    for y, z in tubes:
        c = (p.x + 1.5, y, p.z + z)
        shapes.revolve(g, c, ax, [(0.26, 0.0), (0.26, 0.72), (0.19, 0.77, True)], 12, P_METAL, steel, cap_top=False)
        shapes.revolve(g, c, ax, [(0.19, 0.77)], 12, P_METAL, mouth)
    shapes.bevel_box(g, (p.x - 0.3, 0.55, p.z + 1.28), (0.5, 0.44, 0.32), P_PAINT, pt, bevel=0.06)  # the sight
    box_at(g, (p.x - 0.04, 0.55, p.z + 1.3), (0.02, 0.34, 0.14), P_METAL, glow(tanks.GLASS))
    return g


_TBUILT = {}


def turret_built(name):
    """(base, head, pivot) geometries of the model `turret_gun` / `turret_rocket` (with a `_far` suffix for the lump)."""
    if name not in _TBUILT:
        far = name.endswith("_far")
        rocket = name.startswith("turret_rocket")
        base = Geo()
        turret_base(base, far, rocket)
        head = (rocket_head if rocket else gun_head)(far)
        kit.finalize([base, head], FLOOR, 2.0)
        for x in (base, head):
            tanks.unjitter(x, every=True)
        _TBUILT[name] = (base, head, Vector(ROCKET_PIVOT if rocket else GUN_PIVOT))
    return _TBUILT[name]


def turret_objects(name, colours=None):
    base, head, pivot = turret_built(name)
    mk = (lambda n, g, o=Vector((0, 0, 0)): tanks.make_object_painted(n, g, o, colours)) if colours else (lambda n, g, o=Vector((0, 0, 0)): kit.make_object(n, g, o))
    return [mk("base", base), mk("head", head, pivot)]


def verify(names=None):
    ok = True
    print("\n%-16s %6s  %s" % ("file", "tris", "meshes"))
    for name in NAMES if names is None else names:
        info = kit.inspect_glb(os.path.join(OUT_DIR, name + ".glb"))
        far = name.endswith("_far")
        turret = name.startswith("turret_")
        problems = []
        meshes = info["meshes"]
        want = {"base", "head"} if turret else {"base", "lvl2"} if far else {"base", "lvl2", "crane_arm", "door_build", "door_repair"}
        if set(meshes) != want:
            problems.append("meshes %s" % sorted(meshes))
        if turret:
            if info["tris"] > (LIMITS["turret_far"] if far else LIMITS["turret"]):
                problems.append("over the triangle limit")
        elif far and info["tris"] > LIMITS["far"]:
            problems.append("over the far limit")
        if not far and not turret:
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


def render_turret_ui(cam):
    """The build cards' pictures: assets/ui/building_<kind>.png, 160 x 100, transparent, neutral steel paint."""
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    os.makedirs(UI_DIR, exist_ok=True)
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = "RGBA"
    if ground is not None:
        ground.hide_render = True
    try:
        for name, kind in TURRETS.items():
            objs = turret_objects(name, tanks.NEUTRAL_SIDE)
            kit.frame_camera(cam, objs, elevation=28, res=(160, 100), margin=1.06)
            kit.render(os.path.join(UI_DIR, "building_%s.png" % kind))
            kit.remove_objects(objs)
    finally:
        sc.render.film_transparent = False
        sc.render.image_settings.color_mode = "RGB"
        if ground is not None:
            ground.hide_render = False


def render_turret_checks(cam):
    sides = tanks.side_colours()
    for name in TURRETS:
        for s, colours in enumerate(sides):
            objs = turret_objects(name, colours)
            bpy.context.view_layer.update()
            kit.frame_camera(cam, objs, elevation=32, res=(1000, 700), margin=1.15)
            kit.render(os.path.join(SHOT_DIR, "%s_side%d.png" % (name, s)))
            kit.remove_objects(objs)
        near, far = turret_objects(name, sides[0]), turret_objects(name + "_far", sides[0])
        for o in near:
            o.location.x -= 4
        for o in far:
            o.location.x += 4
        bpy.context.view_layer.update()
        kit.frame_camera(cam, near + far, elevation=35, res=(1400, 700), margin=1.1)
        kit.render(os.path.join(SHOT_DIR, "%s_near_far.png" % name))
        kit.remove_objects(near + far)


MODELS = ["workshop"] + list(TURRETS)  # what `--only` picks from (each with its far model)
TURN = math.radians(212)  # the models' turn in the step renders (save_blend)


def model_objects(model, far, colours=None):
    """The objects of `model` (workshop with every node, or a turret), near or far."""
    if model == "workshop":
        return objects(far, colours)
    return turret_objects(model + ("_far" if far else ""), colours)


def save_blend(path, models, cam=None):
    """A .blend of `models` for a look in Blender: per model the near model (left) and the far one (right) in the side 0 paint,
    a row per model, the 3D views in solid shading with the vertex colours shown. With `cam`, a render of the step next to it
    (the same name, .png) from the three-quarter front."""
    sides = tanks.side_colours()

    def place(prefix, turn):
        objs, y = [], 0.0
        for model in models:
            gap = 11.0 if model == "workshop" else 3.5
            for far, dx in ((False, -gap), (True, gap)):
                row = model_objects(model, far, sides[0])
                for o in row:  # turned to show the front three-quarter (as the tanks' renders)
                    o.name = "%s%s_%s_%s" % (prefix, model, "far" if far else "near", o.name)
                    if turn:
                        o.location = Matrix.Rotation(TURN, 3, "Z") @ o.location
                        o.rotation_euler = (0.0, 0.0, TURN)
                    o.location.x += dx
                    o.location.y += y
                objs += row
            y += 20.0 if model == "workshop" else 8.0
        return objs

    if cam is not None:
        objs = place("r_", True)
        bpy.context.view_layer.update()
        kit.frame_camera(cam, objs, elevation=35.0, res=(1800, 900 * max(1, len(models))), margin=1.06)
        kit.render(os.path.splitext(os.path.abspath(path))[0] + ".png")
        kit.remove_objects(objs)
    place("", False)
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                if space.type == "VIEW_3D":
                    space.shading.type = "SOLID"
                    space.shading.color_type = "VERTEX"
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))


def run(cam=None, render=None, models=None):
    render = kit.RENDER if render is None else render
    models = MODELS if models is None else models
    os.makedirs(OUT_DIR, exist_ok=True)
    if "workshop" in models:
        for far in (False, True):
            objs = objects(far)
            kit.export(objs, os.path.join(OUT_DIR, "workshop%s.glb" % ("_far" if far else "")))
            kit.remove_objects(objs)
    for name in NAMES:
        if name.startswith("turret_") and name.replace("_far", "") in models:
            objs = turret_objects(name)
            kit.export(objs, os.path.join(OUT_DIR, name + ".glb"))
            kit.remove_objects(objs)
    ok = verify([n for n in NAMES if n.replace("_far", "") in models])
    if render:
        cam = cam if cam is not None else kit.setup_scene()
        if "workshop" in models:
            render_ui(cam)
            render_checks(cam)
        if any(m in TURRETS for m in models):
            render_turret_ui(cam)
            render_turret_checks(cam)
    return ok


def main():
    models = [m for m in MODELS if not kit.ONLY or m in kit.ONLY]
    if not models:
        raise SystemExit("buildings.py: --only names none of %s" % ", ".join(MODELS))
    cam = kit.setup_scene()
    ok = run(cam, models=models)
    if "--save-blend" in kit.ARGS:  # -- --save-blend <path>: the built models in a .blend, a render next to it
        save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], models, cam)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
