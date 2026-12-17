"""The base building, the same for both sides: a compact field headquarters (polish task 16).

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/base_hq.py

Options after `--` as for props.py: `--no-render` skips the check images; `--save-blend <path>`
also saves the HQ (near left, far right, side 0 paint) in a .blend with a render next to it
(<path>.png, turned `--turn <degrees>`, default 212). The helpers come from props.py and tanks.py
(the shaders, the side paint), shapes.py and buildings.py (rounded blocks, sandbags, lamps),
imported as modules. They live in folders (model_files.py), which props.py's clean of assets/models does not touch.

Output (assets/models/buildings/base_hq/, only these files are written): base_hq_lod1.glb and base_hq_lod2.glb, three mesh
nodes each, `base`, `launcher` (the HQ's rocket launcher, owner 6 December 2026: the turntable and yoke; its node
translation is the pivot on the command block's roof, LAUNCHER, = src/sim/hq_defence.js MOUNT; the view turns
it about the vertical axis; its front is +x) and its child `launcher_head` (the housing and two tubes, level at rest; its
node translation is the trunnion, TRUNNION above the pivot; the view tips it and kicks it back), in the kit conventions
(Blender Z-up exported as glTF Y-up, metres, one material, no textures, POSITION, NORMAL, COLOR_0, _PART, TEXCOORD_0 into
the paint mask and TEXCOORD_1 ((-1, -1): no number plates)); base_hq_lod1_mask.png, the paint mask (paint_mask.py, 1024 x 1024:
no camo (R 0), markings, wear). Check images go to shots/base/.

The building (an original design, in the smooth shape of buildings.py): a low armoured command
block with a sloped front and a roof with rounded edges, slit windows under visors and a door
under a canopy, a guyed radio mast on its back corner, a round hatch, a vent unit and two
mushroom vents on its roof; beside it a vehicle bay, open to the front, under a sloped roof; in
front of both a concrete apron with markings, where task 17's bought tanks will roll out; jersey
barriers along the apron's sides, sandbag walls at the corners, crates and drums by the bay, a
floodlight post, and a flag in the side colour on a pole at the apron's front corner. It all stands on a concrete plinth with sloped earth sides that reaches FOOT_DROP
below the floor, so on uneven ground (tools/base_sites.mjs allows 1 m under the footprint) the
view can stand it on the highest ground under it and no corner floats.

Frame: the floor (the plinth's top) at y = 0; the footprint is level.js BASE_HQ: 12 m along x
(LENGTH; the front, the apron, at +x, as a tank's front, so the sim's heading turns it as a tank)
and 16 m along z (WIDTH), centred on the origin. The command block's roof is at most BASE_HQ.height
(3.6 m; the collider's height for line of sight); the mast and the flag stand above it.

_PART as tanks.py (the tank shader in src/render/tank_view.js paints it by side): 0 the walls
and roofs (the side's paint), 1 concrete, earth and sandbags (own colours), 4 crates (the side's
fittings colour), 5 metal, glass, doors and markings (own colours), 6 the flag (the side's mark
colour), 7 the roof's vent unit (own colour with the mask's louvres and wear).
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
import buildings as bk  # noqa: E402  (the buildings' shape helpers: rounded blocks, sandbags, lamps; masked renders)
import paint_mask  # noqa: E402  (UVs and the paint mask PNG)
import model_files as mf  # noqa: E402  (where the files go: models/buildings/base_hq/base_hq_lod<N>.glb, issue #197)

Geo, add_hull, add_box, box_at, board = kit.Geo, kit.add_hull, kit.add_box, kit.box_at, kit.board
hexc, lerp, mul3 = kit.hexc, kit.lerp, kit.mul3
UP = kit.UP
paint, metal, glow, cyl = tanks.paint, tanks.metal, tanks.glow, tanks.cyl
P_PAINT, P_GROUND, P_FIT, P_METAL, P_FLAG = 0, 1, 4, 5, 6
P_MARKED = paint_mask.MARKED_PART  # 7: metal in its own colour with the mask's markings and wear (the roof's vent unit)

OUT_DIR = kit.OUT_DIR
SHOT_DIR = os.path.join(kit.ROOT, "shots", "base")
KINDS = ["base_hq"]
LOD3 = mf.has_lod3(mf.BUILDINGS, "base_hq")  # #238: a third match level (`base_hq_far3`, lod3; then `_far` is the medium model), limit model_files.py LOD3
NAMES = KINDS + [k + "_far" for k in KINDS] + ([k + "_far3" for k in KINDS] if LOD3 else [])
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


def rounded(pts, radii, seg):
    """A closed polygon (x, z) with corner i rounded by radii[i] (a quadratic Bezier `seg` steps long between the points
    radii[i] from the corner; 0: sharp); and the crease set for shapes.loft that keeps the straight sides flat and the curves
    round (a point 1 cm out along each straight from a curve's ends, creased; sharp corners creased)."""
    out, crease = [], set()
    n = len(pts)
    for i in range(n):
        a, b, c = Vector(pts[i - 1]), Vector(pts[i]), Vector(pts[(i + 1) % n])
        r = radii[i]
        if r <= 0.0:
            crease.add(len(out))
            out.append(b)
            continue
        d1, d2 = (a - b).normalized(), (c - b).normalized()
        p0, p1 = b + d1 * r, b + d2 * r
        crease.add(len(out))
        out.append(p0 + d1 * 0.01)
        out += [(1 - s) ** 2 * p0 + 2 * (1 - s) * s * b + s * s * p1 for s in (k / seg for k in range(seg + 1))]
        crease.add(len(out))
        out.append(p1 + d2 * 0.01)
    return [(p.x, p.y) for p in out], crease


def slab_y(g, profile, ya, yb, part, shader, bevel=0.0, crease=None):
    """A prism of the convex outline `profile` ((x, z) points) from y = ya to yb; with `bevel` its two end faces' edges
    chamfered (soft bands). `crease`: shapes.loft's, None: every lengthwise edge sharp."""
    def ring(pts, y):
        return [Vector((x, y, z)) for x, z in pts]

    crease = set(range(len(profile))) if crease is None else crease
    if bevel <= 0.0:
        return shapes.loft(g, [ring(profile, ya), ring(profile, yb)], part, shader, crease=crease)
    inner = tanks.offset2d(profile, -bevel)
    sections = [ring(inner, ya), ring(profile, ya + bevel), ring(profile, yb - bevel), ring(inner, yb)]
    return tanks.loft_bands(g, sections, part, shader, soft=(0, 2), crease=crease)


def plinth(g, far):
    # the slab with a chamfered, round-cornered edge, sloped earth sides down to FOOT_DROP below the floor
    r, k = (0.0, 1) if far else (0.3, 2)
    bk.block(g, [(-FOOT_DROP, L + 0.9, W + 0.9, 0, 0), (-0.1, L + 0.05, W + 0.05, 0, 0)], P_GROUND, concrete(EARTH, 0.6), r, k, close_ends=False)
    rings = [(-0.1, L + 0.05, W + 0.05, 0, 0), (0.07, L + 0.05, W + 0.05, 0, 0), (0.12, L, W, 0, 0)]
    bk.block(g, rings[1:] if far else rings, P_GROUND, concrete(), r, k, soft=() if far else (1,))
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


BLOCK_Y = (-W + 0.4, 1.6)  # the command block across (its -y end is the salvage door's wall, doors.js)
BLOCK_X = (-L + 0.4, -0.2)  # its back and its front wall


def command_block(g, far):
    pt = paint(grime=0.2, ao_lo=0.5)
    y0, y1 = BLOCK_Y
    x_back, x_front = BLOCK_X
    # the armoured block: vertical back and sides, a sloped front plate over a short wall, the roof falling from the back to the
    # front; near, its upper edges rounded and its end walls' edges chamfered
    outline = [(x_back, 0.12), (x_front, 0.12), (x_front, 1.25), (x_front - 1.3, ROOF - 0.1), (x_back, ROOF)]
    if far:
        slab_y(g, outline, y0, y1, P_PAINT, pt)
    else:
        prof, crease = rounded(outline, [0.0, 0.0, 0.18, 0.3, 0.22], 3)
        slab_y(g, prof, y0, y1, P_PAINT, pt, bevel=0.07, crease=crease)
    # the radio mast on the back corner (it sets the building's height)
    mx, my = x_back + 0.6, y0 + 0.6
    shapes.revolve(g, (mx, my, ROOF - 0.05), UP, [(0.16, 0.0), (0.05, 11.0 - ROOF + 0.05)], 6 if far else 10, P_METAL, metal(tanks.METAL_LIGHT))
    if far:
        return
    mt = metal(tanks.METAL)
    # the door in the short front wall: its frame, a canopy over it, a step
    box_at(g, (x_front + 0.03, -3.4, 0.68), (0.06, 1.2, 1.1), P_METAL, metal(DOOR))
    for s in (-1, 1):
        shapes.bevel_box(g, (x_front + 0.07, -3.4 + s * 0.7, 0.7), (0.14, 0.2, 1.16), P_METAL, mt, bevel=0.03)
    shapes.bevel_box(g, (x_front + 0.3, -3.4, 1.36), (0.6, 1.7, 0.12), P_PAINT, pt, bevel=0.04)
    shapes.bevel_box(g, (x_front + 0.35, -3.4, 0.17), (0.6, 1.6, 0.1), P_GROUND, concrete(CONCRETE_DARK), bevel=0.03)
    # slit windows along the sloped front, each under a little visor
    rise = ROOF - 0.1 - 1.25
    slope = Vector((-1.3, 0.0, rise)).normalized()
    nrm = Vector((rise, 0.0, 1.3)).normalized()
    rot = Matrix((slope, Vector((0, 1, 0)), nrm)).transposed()
    for y in (-6.0, -1.0, 0.6):
        c = Vector((x_front, y, 1.25)) + slope * 1.35 + nrm * 0.02
        add_hull(g, [c + Vector((0, dy, 0)) + slope * ds for dy in (-0.6, 0.6) for ds in (-0.1, 0.1)]
                 + [c + nrm * 0.03 + Vector((0, dy, 0)) + slope * ds for dy in (-0.6, 0.6) for ds in (-0.1, 0.1)], P_METAL, glow(tanks.GLASS))
        shapes.bevel_box(g, c + slope * 0.16 + nrm * 0.08, (0.08, 1.45, 0.16), P_PAINT, pt, bevel=0.03, rot=rot)
    # the mast's foot, its arms, three guy wires
    shapes.bevel_box(g, (mx, my, ROOF + 0.15), (0.7, 0.7, 0.3), P_METAL, mt, bevel=0.05)
    for z, w in ((7.0, 1.6), (9.2, 1.1)):
        shapes.tube(g, (mx, my - w / 2, z), (mx, my + w / 2, z), 0.04, 6, P_METAL, mt)
    for gx, gy in ((x_back + 2.4, y0 + 0.4), (x_back + 0.4, y0 + 2.6), (x_back + 2.2, y0 + 2.4)):
        shapes.tube(g, (mx, my, 8.4), (gx, gy, ROOF - 0.02 - 0.06 * (gx - x_back)), 0.015, 4, P_METAL, metal(DOOR))
    # roof: a round hatch, a vent unit with its fan cowl (its grille is for the mask), two mushroom vents
    shapes.revolve(g, (x_back + 1.6, -1.8, ROOF - 0.12), UP, [(0.45, 0.0), (0.45, 0.14), (0.4, 0.2)], 16, P_PAINT, pt)
    shapes.bevel_box(g, (x_back + 1.4, -4.2, ROOF + 0.05), (1.0, 1.4, 0.5), P_MARKED, mt, bevel=0.06)  # its louvres: VENT_GRILLES
    shapes.revolve(g, (x_back + 1.4, -4.2, ROOF + 0.28), UP, [(0.42, 0.0), (0.42, 0.12), (0.36, 0.16)], 16, P_METAL, metal(tanks.GRILLE))
    for vy in (-6.6, -2.8):
        shapes.revolve(g, (x_back + 0.7, vy, ROOF - 0.08), UP, [(0.15, 0.0), (0.15, 0.3, True), (0.28, 0.35), (0.28, 0.41), (0.16, 0.48)], 14, P_METAL, mt)


LAUNCHER = (-3.4, 0.0, ROOF - 0.24)  # pivot on the command block's roof (sim MOUNT u, v; roof height there)
TRUNNION = 1.05  # the head's tipping axis above the pivot (the node `launcher_head`): clear of the turntable at the launch pitch
TUBE_Z, TUBE_Y = 0.08, 0.32  # the tubes' axes above the trunnion and either side of it
TUBE_TIP = 1.8  # the tube mouths forward of the yaw axis (src/render/combat_fx.js BARREL.hq)


def launcher(far):
    """The rocket launcher's fixed part (node `launcher`; in base coordinates, the node origin is LAUNCHER; the view turns it
    about the vertical axis): a turntable and a yoke of two cheeks with trunnion caps."""
    g = Geo()
    p = Vector(LAUNCHER)
    pt = paint(grime=0.2, ao_lo=0.5)
    lite = metal(tanks.METAL_LIGHT)
    if far:
        shapes.revolve(g, p - Vector((0, 0, 0.05)), UP, [(0.75, 0.0), (0.7, 0.35)], 8, P_METAL, lite)
        for s in (-1, 1):
            box_at(g, (p.x, s * 0.7, p.z + 0.75), (0.5, 0.12, 0.9), P_PAINT, pt)
        return g
    shapes.revolve(g, p - Vector((0, 0, 0.05)), UP, [(0.75, 0.0), (0.75, 0.24), (0.7, 0.3, True), (0.55, 0.35)], 20, P_METAL, lite)
    for s in (-1, 1):
        shapes.bevel_box(g, (p.x, s * 0.7, p.z + 0.75), (0.5, 0.12, 0.9), P_PAINT, pt, bevel=0.04)
        shapes.revolve(g, (p.x, s * 0.76, p.z + TRUNNION), (0, s, 0), [(0.17, 0.0), (0.17, 0.05), (0.12, 0.09)], 12, P_METAL, lite)
    return g


def launcher_head(far):
    """What tips (node `launcher_head`, a child of `launcher`; its origin the trunnion, TRUNNION above the pivot): a rounded
    housing between the cheeks and two tubes, level at rest (the view tips the head to its pitch), their mouths TUBE_TIP
    forward of the yaw axis."""
    g = Geo()
    t = Vector(LAUNCHER) + Vector((0.0, 0.0, TRUNNION))
    pt = paint(grime=0.2, ao_lo=0.5)
    mt = metal(tanks.METAL)
    ax = Vector((1.0, 0.0, 0.0))
    length = TUBE_TIP + 0.4 - 0.03
    if far:
        box_at(g, (t.x, t.y, t.z), (1.1, 1.2, 0.7), P_PAINT, pt)
        for dy in (-TUBE_Y, TUBE_Y):
            shapes.tube(g, (t.x - 0.4, t.y + dy, t.z + TUBE_Z), (t.x + TUBE_TIP, t.y + dy, t.z + TUBE_Z), 0.2, 5, P_METAL, mt)
        return g
    shapes.loft(g, bk.x_rings([(-0.55, 0.52, 0.3, 0.0), (-0.45, 0.6, 0.36, 0.0), (0.42, 0.6, 0.36, 0.0), (0.55, 0.52, 0.3, 0.0)], 16, 3.0, t),
                P_PAINT, pt, crease=set())
    for dy in (-TUBE_Y, TUBE_Y):
        b = Vector((t.x - 0.4, t.y + dy, t.z + TUBE_Z))
        shapes.revolve(g, b, ax, [(0.2, 0.0), (0.2, length), (0.14, length + 0.03, True)], 14, P_METAL, mt, cap_bottom=True, cap_top=False)
        shapes.revolve(g, b, ax, [(0.14, length + 0.03)], 14, P_METAL, metal(DOOR))
    return g


def vehicle_bay(g, far):
    pt = paint(grime=0.2, ao_lo=0.45)
    y0, y1 = 2.2, W - 0.4
    xb, xf = -L + 0.4, 0.6
    t = 0.35
    bev = 0.0 if far else 0.05
    # the back wall, the side walls (their tops falling to the front), the roof slab overhanging the front
    slab_y(g, [(xb, 0.12), (xb + t, 0.12), (xb + t, BAY_BACK), (xb, BAY_BACK)], y0, y1, P_PAINT, pt, bev)
    side = [(xb, 0.12), (xf, 0.12), (xf, BAY_FRONT_TOP + 0.05), (xb, BAY_BACK + 0.02)]
    for ya in (y0, y1 - t):
        slab_y(g, side, ya, ya + t, P_PAINT, pt, bev)
    slab_y(g, [(xb - 0.1, BAY_BACK), (xf + 0.5, BAY_FRONT_TOP), (xf + 0.5, BAY_FRONT_TOP + 0.2), (xb - 0.1, BAY_BACK + 0.22)],
           y0 - 0.15, y1 + 0.15, P_PAINT, pt, 0.0 if far else 0.06)
    # the dark inside
    box_at(g, (xb + t + 0.02, (y0 + y1) / 2, (BAY_FRONT_TOP + 0.12) / 2), (0.02, y1 - y0 - 2 * t, BAY_FRONT_TOP - 0.12), P_METAL, metal(DOOR))
    if far:
        return
    box_at(g, ((xb + xf) / 2, (y0 + y1) / 2, 0.125), (xf - xb - t, y1 - y0 - 2 * t, 0.01), P_GROUND, concrete(CONCRETE_DARK))
    # crates (the side's fittings colour) and drums along the outer wall, a lamp under the roof's front
    fit = paint(grime=0.0, ao_lo=0.5)
    for i, (x, y, s) in enumerate(((-3.6, y1 - 0.9, 1.0), (-2.5, y1 - 0.85, 0.8), (-3.5, y1 - 0.95, 0.7))):
        z = 0.12 + s / 2 + (1.0 if i == 2 else 0.0)
        shapes.bevel_box(g, (x, y, z), (s, s, s), P_FIT, fit, bevel=0.05)
    for k in range(3):
        shapes.revolve(g, (-1.2 + k * 0.7, y1 - 0.7, 0.12), UP, [(0.29, 0.0), (0.3, 0.04), (0.3, 0.84), (0.28, 0.88)], 16, P_METAL,
                       metal(hexc("#4f5a3e")))
    bk.lamp(g, (xf + 0.73, (y0 + y1) / 2, BAY_FRONT_TOP + 0.2))  # on the roof slab's front, clear of the tallest unit


JERSEY = [(0.32, 0.0), (0.3, 0.08), (0.14, 0.3), (0.12, 0.8), (-0.12, 0.8), (-0.14, 0.3), (-0.3, 0.08), (-0.32, 0.0)]  # (y, z)


def barriers(g, far):
    # concrete jersey barriers along the apron's sides, sandbag walls at the block's door and the bay's corner, a floodlight
    cs = concrete()
    if far:
        for side in (1, -1):
            box_at(g, (3.1, side * (W - 0.35), 0.52), (5.4, 0.5, 0.8), P_GROUND, cs)
        return
    for side in (1, -1):
        y = side * (W - 0.35)
        for k in range(3):
            x = 1.2 + k * 1.85
            secs = []
            for dx, sc in ((-0.8, 0.85), (-0.76, 1.0), (0.76, 1.0), (0.8, 0.85)):
                secs.append([Vector((x + dx, y + py * sc, 0.12 + pz * (0.97 if sc < 1 else 1.0))) for py, pz in JERSEY])
            tanks.loft_bands(g, secs, P_GROUND, cs, soft=(0, 2), crease={0, 7})
    sb = concrete(SANDBAG, 0.45)
    for (x0, y0, x1, y1) in ((0.9, -5.2, 0.9, -1.8), (1.2, 2.0, 2.6, 2.0)):
        n = max(2, int(round(math.hypot(x1 - x0, y1 - y0) / 0.62)))
        d = Vector((x1 - x0, y1 - y0, 0)).normalized()
        for row in range(3):
            for i in range(n - (row % 2)):
                t = (i + 0.5 * (row % 2) + 0.5) / n
                bk.sandbag(g, Vector((lerp(x0, x1, t), lerp(y0, y1, t), 0.23 + row * 0.21)), d, 0.6, 0.4, 0.23, P_GROUND, sb)
    # a floodlight on a post at the apron's other front corner, on the barriers' line (clear of the bay's lane), looking back over it
    fx, fy = L - 0.15, W - 0.35
    shapes.revolve(g, (fx, fy, 0.12), UP, [(0.1, 0.0), (0.07, 5.2)], 8, P_METAL, metal(tanks.METAL_LIGHT))
    lamp_at = Vector((fx - 0.15, fy, 5.3))
    shapes.revolve(g, lamp_at, Vector((-1.0, 0.0, -0.6)), [(0.14, -0.2), (0.26, 0.0), (0.28, 0.06, True), (0.22, 0.06)], 12, P_METAL,
                   metal(tanks.METAL), cap_bottom=True, cap_top=False)
    shapes.revolve(g, lamp_at, Vector((-1.0, 0.0, -0.6)), [(0.22, 0.06)], 12, P_METAL, glow(tanks.LAMP))


def flag(g, far):
    # the pole at the apron's front corner, the flag flying to the side
    px, py = L - 0.5, -W + 1.0
    top = 7.2
    lite = metal(tanks.METAL_LIGHT)
    shapes.revolve(g, (px, py, 0.12), UP, [(0.07, 0.0), (0.05, top - 0.12)], 6 if far else 10, P_METAL, lite)
    if not far:
        shapes.revolve(g, (px, py, 0.12), UP, [(0.22, 0.0), (0.22, 0.12), (0.16, 0.18)], 12, P_METAL, metal(tanks.METAL))
        shapes.revolve(g, (px, py, top), UP, [(0.08, 0.0), (0.1, 0.06), (0.06, 0.15)], 10, P_METAL, lite)
    fl = paint(grime=0.0, ao_lo=0.85)
    zt, zb = top - 0.1, top - 1.3
    m = 4 if far else 9
    secs = []
    for k in range(m):
        t = k / (m - 1)
        y = py + 0.08 + t * 2.0
        x = px + 0.12 * math.sin(t * math.pi * 1.5)
        lo = zb - 0.05 * t
        secs.append([Vector((x - 0.02, y, zt)), Vector((x - 0.02, y, lo)), Vector((x + 0.02, y, lo)), Vector((x + 0.02, y, zt))])
    shapes.loft(g, secs, P_FLAG, fl, crease={0, 1, 2, 3})


def build(far):
    g = Geo()
    plinth(g, far)
    command_block(g, far)
    vehicle_bay(g, far)
    barriers(g, far)
    flag(g, far)
    lg, hg = launcher(far), launcher_head(far)
    kit.finalize([g, lg, hg], 0.12, 2.0)
    for x in (g, lg, hg):
        tanks.unjitter(x, every=True)
    return g, lg, hg


# ---- the paint mask (paint_mask.py): markings (G) and wear (B), no camo (R 0), in the model's frame (Blender axes) ----

MASK_SIZE = 1024  # pixels: the HQ is big, its mask twice the tanks' size (as the Workshop's)
LINE_G, RIM_G, SIGN_G, STENCIL_G, NONE_G = paint_mask.LINE_G, paint_mask.RIM_G, paint_mask.SIGN_G, paint_mask.STENCIL_G, paint_mask.NONE_G
# the vent unit's louvres on its four sides (marked metal), slats level every 10 cm: centre, size, pitch, axis, facing
_VX, _VY, _VZ = BLOCK_X[0] + 1.4, -4.2, ROOF + 0.05
VENT_GRILLES = ([((_VX + s * 0.5, _VY, _VZ), (0.04, 1.3, 0.4), 0.1, 2, (s, 0.0, 0.0)) for s in (1.0, -1.0)]
                + [((_VX, _VY + s * 0.7, _VZ), (0.9, 0.04, 0.4), 0.1, 2, (0.0, s, 0.0)) for s in (1.0, -1.0)])


def _hq_marks(p, n, part, texel):
    """The HQ's G: the vent unit's louvres (marked metal); on the paint, panel seams down the command block's and the bay's
    walls and a seam along them, plate seams across the roof and the front slope, a chevron (the tactical sign) on the
    slope over the door, pointing forward, a stencil on the back wall; the launcher housing's seam and its chevron."""
    x, y, z = p.x, p.y, p.z
    if part == P_MARKED:
        g = paint_mask._grilles(p, n, texel, VENT_GRILLES)
        return NONE_G if g is None else g
    if part != P_PAINT:
        return NONE_G
    line = lambda d: bk._line(d, texel)  # noqa: E731
    lx, lz = LAUNCHER[0], LAUNCHER[2] + TRUNNION
    if abs(x - lx) < 0.8 and abs(y) < 0.9 and z > LAUNCHER[2] + 0.2:  # the launcher: its housing's seam, a chevron each side
        if abs(n.y) > 0.8 and abs(y) < 0.62:
            g = bk._chevron_g(x - lx + 0.05, z - lz, half=0.18, depth=0.12, arm=0.035)
            if g is not None:
                return g
        return LINE_G if line(x - lx + 0.2) and abs(y) < 0.62 else NONE_G
    y0, y1 = BLOCK_Y
    xb, xf = BLOCK_X
    block = y0 - 0.05 < y < y1 + 0.05 and xb - 0.05 < x < xf + 0.05
    if block and n.x > 0.3 and n.z > 0.3:  # the front slope
        g = bk._chevron_g(-(z - 2.75) * 1.2, y + 3.4, half=0.4, depth=0.26, arm=0.06)
        if g is not None:
            return g
        t = (y - y0) / 1.6
        return LINE_G if line((t - round(t)) * 1.6) and z < ROOF - 0.3 else NONE_G
    if abs(n.z) < 0.3:  # walls
        if block and n.x < -0.9 and -2.2 < y < -0.8 and 3.35 < z < 3.6:  # a stencil on the back wall
            k = int((y + 2.2) / 0.12)
            return STENCIL_G if k % 3 != 2 else NONE_G
        along = y if abs(n.x) > abs(n.y) else x
        if line(z - 2.3):
            return LINE_G
        t = (along + 8.0) / 1.6
        return LINE_G if line((t - round(t)) * 1.6) else NONE_G
    if n.z > 0.7 and z > 3.0:  # the roofs: plate seams across every 1.2 m
        t = (y + 8.0) / 1.2
        return LINE_G if line((t - round(t)) * 1.2) else NONE_G
    return NONE_G


# no camo (owner, 10 December 2026: camo only on the Bison, the Scorpion and the Jackal): R 0, the plain side paint
paint_mask.NO_CAMO.add("base_hq")
paint_mask.MARKS["base_hq"] = _hq_marks
paint_mask.WEAR["base_hq"] = (0.08, 0.6)  # chips up to 8 cm, B at 60 %: subtler than a tank's


def verify(names):
    ok = True
    print("\n%-16s %6s %6s  %s" % ("file", "tris", "limit", "extent (glTF x, y, z)"))
    boxes = {}
    for name in names:
        info = kit.inspect_glb(mf.building_glb(name))
        lim = mf.lod3_limit(mf.BUILDINGS, "base_hq") if name.endswith("_far3") else LIMITS[1 if name.endswith("_far") else 0]
        problems = []
        if info["tris"] > lim:
            problems.append("over triangle limit")
        if info["materials"] != 1 or info["textures"]:
            problems.append("materials %d, textures %d" % (info["materials"], info["textures"]))
        if set(info["meshes"]) != {"base", "launcher", "launcher_head"}:
            problems.append("meshes %s" % sorted(info["meshes"]))
        for mname, mi in sorted(info["meshes"].items()):
            if mi["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART", "TEXCOORD_0", "TEXCOORD_1"}:
                problems.append("%s attributes %s" % (mname, sorted(mi["attrs"])))
        boxes[name] = info["ymax"]
        print("%-16s %6d %6d  ymax %.2f%s" % (name, info["tris"], lim, info["ymax"], ("  !! " + ", ".join(problems)) if problems else ""))
        ok = ok and not problems
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


def hq_objects(far, colours=None, prefix=""):
    """The HQ's objects: `base`, `launcher` (at its pivot LAUNCHER) and its child `launcher_head` (at the trunnion), in the
    side's `colours` (check images only) or as exported."""
    base, lg, hg = built(far)
    mk = (lambda n, g, o: tanks.make_object_painted(prefix + n, g, o, colours)) if colours else (lambda n, g, o: kit.make_object(prefix + n, g, o))
    pivot = Vector(LAUNCHER)
    objs = [mk("base", base, Vector((0, 0, 0))), mk("launcher", lg, pivot), mk("launcher_head", hg, pivot + Vector((0, 0, TRUNNION)))]
    objs[2].parent = objs[1]
    objs[2].location = Vector((0, 0, TRUNNION))
    bpy.context.view_layer.update()
    return objs


def turned(objs, turn, dx=0.0):
    """`objs` (hq_objects) turned by `turn` about the vertical axis through the origin and moved `dx` along x (the child
    turns with its parent)."""
    for o in objs:
        if o.parent is None:
            o.location = Matrix.Rotation(turn, 3, "Z") @ o.location
            o.rotation_euler = (0.0, 0.0, turn)
            o.location.x += dx
    bpy.context.view_layer.update()
    return objs


def render_checks(cam):
    sides = tanks.side_colours()
    gn = bpy.data.objects.get("ground")
    for s, colours in enumerate(sides):
        objs = turned(bk.masked(hq_objects(False, bk.unpainted(colours), "c_"), "base_hq", bk.CHECK_TINTS[s]), math.radians(212))
        kit.frame_camera(cam, objs, elevation=35, res=(1200, 800), margin=1.1)
        kit.render(os.path.join(SHOT_DIR, "base_hq_side%d.png" % s))
        kit.remove_objects(objs)
    near = turned(bk.masked(hq_objects(False, bk.unpainted(sides[0]), "n_"), "base_hq", bk.CHECK_TINTS[0]), math.radians(212), -10.0)
    far = turned(bk.masked(hq_objects(True, bk.unpainted(sides[0]), "f_"), "base_hq", bk.CHECK_TINTS[0]), math.radians(212), 10.0)
    kit.frame_camera(cam, near + far, elevation=40, res=(1600, 800), margin=1.06)
    kit.render(os.path.join(SHOT_DIR, "base_hq_near_far.png"))
    kit.remove_objects(near + far)
    # the game camera: the base with its start block in front, at the default view and overview
    hq = bk.masked(hq_objects(False, bk.unpainted(sides[0]), "g_"), "base_hq", bk.CHECK_TINTS[0])
    objs = []
    for i, (kind, x, y) in enumerate((("tank_light", 13, 0), ("tank_light", 11, 6), ("tank_light", 11, -6), ("tank_heavy", 7, 1),
                                      ("tank_heavy", 5, 7))):
        objs += tanks.place(kind, (x, y, 0), 0.0, prefix="t%d_" % i, colours=sides[0])
    for width in (60, 130, 300):
        kit.game_camera(cam, (4.0, 0.0, 0.0), float(width), res=(1688, 780))
        kit.render(os.path.join(SHOT_DIR, "game_w%d.png" % width))
    tanks.remove_tank(objs)
    kit.remove_objects(hq)
    if gn is not None:
        gn.hide_render = False


_BUILT = {}


def built(far):
    """build(far), once; near and far are built together and unwrapped into the mask's two regions (paint_mask.unwrap). `far` 3
    (#238, LOD3): the lod3, built with `far` 3 (any true `far` is far to the builders until one checks `far == 3`) into its own half of the far region (paint_mask.split_far; lod2 gets the other half) and baked into the mask."""
    if far == 3 and not LOD3:
        raise ValueError("base_hq declares no lod3 (model_files.py LOD3)")
    if far not in _BUILT:
        for f, region in zip((False, True) + ((3,) if LOD3 else ()), paint_mask.level_regions(MASK_SIZE, LOD3)):
            geos = _BUILT[f] = build(f)
            bk.skip_unseen(geos[0], bk.underside)
            paint_mask.unwrap(list(geos), region, MASK_SIZE)
    return _BUILT[far]


def mask_path():
    return mf.mask_png(mf.BUILDINGS, "base_hq", 1)  # one mask serves lod1 and lod2


def bake_mask():
    """assets/models/buildings/base_hq/base_hq_lod1_mask.png and its channels side by side for a look (shots/base/base_hq_mask_channels.png)."""
    img = paint_mask.bake_mask(list(built(False)), list(built(True)), "base_hq", mask_path(), MASK_SIZE, far3=list(built(3)) if LOD3 else ())
    os.makedirs(SHOT_DIR, exist_ok=True)
    paint_mask.write_preview(os.path.join(SHOT_DIR, "base_hq_mask_channels.png"), img, MASK_SIZE)


def run(cam=None, render=None):
    render = kit.RENDER if render is None else render
    os.makedirs(OUT_DIR, exist_ok=True)
    bake_mask()
    for far in (False, True) + ((3,) if LOD3 else ()):
        objs = hq_objects(far)
        kit.export(objs, mf.building_glb("base_hq_far3" if far == 3 else "base_hq_far" if far else "base_hq"), texcoords=True)
        kit.remove_objects(objs)
    ok = verify(NAMES)
    if render:
        render_checks(cam if cam is not None else kit.setup_scene())
    return ok


TURN = math.radians(float(kit.ARGS[kit.ARGS.index("--turn") + 1]) if "--turn" in kit.ARGS else 212.0)  # the step renders' turn (-- --turn <degrees>)


def save_blend(path, cam=None):
    """A .blend of the HQ for a look in Blender: the near model (left) and the far one (right) in the side 0 paint, the 3D views
    in solid shading with the vertex colours shown. With `cam`, a render of the step next to it (the same name, .png), turned
    TURN, with the mask (the west check tint)."""
    sides = tanks.side_colours()
    if cam is not None:
        objs = []
        for far, dx in ((False, -10.0), (True, 10.0)):
            row = bk.masked(hq_objects(far, bk.unpainted(sides[0]), "r_%s_" % ("far" if far else "near")), "base_hq", bk.CHECK_TINTS[0])
            objs += turned(row, TURN, dx)
        if LOD3:  # #238: the lod3 beside the far one, with the same mask
            row = bk.masked(hq_objects(3, bk.unpainted(sides[0]), "r_far3_"), "base_hq", bk.CHECK_TINTS[0])
            objs += turned(row, TURN, 30.0)
        kit.frame_camera(cam, objs, elevation=35.0, res=(1800, 900), margin=1.06)
        kit.render(os.path.splitext(os.path.abspath(path))[0] + ".png")
        kit.remove_objects(objs)
    for far, dx in ((False, -10.0), (True, 10.0)):
        turned(hq_objects(far, sides[0], ("far_" if far else "near_")), 0.0, dx)
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                if space.type == "VIEW_3D":
                    space.shading.type = "SOLID"
                    space.shading.color_type = "VERTEX"
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))


def main():
    cam = kit.setup_scene()
    ok = run(cam)
    if "--save-blend" in kit.ARGS:  # -- --save-blend <path>: the built HQ in a .blend, a render next to it
        save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], cam)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
