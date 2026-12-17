"""The placed buildings (story 06, 05): the Workshop and the two turrets, the same for both sides, in their side's paint.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/buildings.py

Options after `--` as for props.py: `--no-render` skips the check images and the build-card picture, `--only turret_gun`
(or a comma list of workshop, turret_gun, turret_rocket) builds just those models (near and far); `--save-blend <path>` also
saves them (near left, far right, side 0 paint) in a .blend with a render next to it (<path>.png, turned `--turn <degrees>`,
default 212; the turret heads tipped up `--pitch <degrees>`, default 0). The helpers come from props.py and tanks.py (the shaders, the side paint), imported as modules; the shapes
from shapes.py.

The shape (the house style of tanks.py's PLAIN_KINDS): round-cornered walls with chamfered eaves, curved northlight roofs,
bevelled frames, plates and boxes, turned drums, vents, drums and lamps, lofted turret heads and pods, smooth barrels and
tubes, sandbags as rounded bags; no per-face colour jitter. Small surface detail (door ribs, panel seams, the tool board,
the mast's and jib's lattice, hatch outlines) is painted in the paint mask (G), not modelled.
They live in folders (model_files.py), which props.py's clean of assets/models does not touch.

Output (assets/models/buildings/<id>/, only these files are written):
    workshop_lod1.glb mesh nodes `base` (level 1: the hangar, the yard strip, the plinth), `lvl2` (what the
                      upgrade adds: the annex bay, the rocket rack, the tall crane mast with its red lamp, the
                      pennant), `crane_arm` (the jib; its node translation is its yaw pivot on the mast top),
                      `door_build` and `door_repair` (the roller doors; each node translation is the middle of the
                      door's top edge, so the view rolls a door up by scaling it along y)
    workshop_lod2.glb `base` and `lvl2` (a lump), for beyond 300 m
    in the kit conventions (Blender Z-up exported as glTF Y-up, metres, one material, no textures,
    POSITION, NORMAL, COLOR_0, _PART, and TEXCOORD_0 into the paint mask and TEXCOORD_1 ((-1, -1): no number plates) on
    every mesh).
    workshop_lod1_mask.png  the paint mask (paint_mask.py; 1024 x 1024 opaque RGB: R 0 (no camo on the buildings), G markings, B wear), the near
                      model's islands in the top three quarters, the far one's in the bottom quarter; the faces no one sees
                      (undersides overhead, the doors' and the annex wall's backs inside) and the pennant point at its
                      neutral block (plain paint).
    assets/ui/buildings/workshop.png: the build card's picture, 160 x 100, the level-1 Workshop in the neutral steel paint
    with the mask's markings and wear.
    turret_gun_lod1.glb / turret_rocket_lod1.glb  (story 05; the Badger and the Hornet turret) mesh nodes `base` (the round concrete drum, its
                      sandbag ring and, for the rocket turret, the Hornet's pedestal) and `head` (what yaws: the gun turret's armoured head
                      with its barrel, the rocket turret's pod of six tubes on its cradle; the node translation is the yaw pivot: for the
                      rocket turret also the trunnion the view tips it about)
    turret_gun_lod2.glb / turret_rocket_lod2.glb  the same two nodes as lumps
    turret_gun_lod1_mask.png / turret_rocket_lod1_mask.png  their paint masks (512 x 512, as the tanks')
    assets/ui/buildings/turret_gun.png, turret_rocket.png: the build cards' pictures (160 x 100), in the neutral steel
    paint with the mask's markings and wear (no camo; as the tanks' buy pictures).
Check images go to shots/buildings/.

Frame: the floor (the plinth's top) at y = 0; the footprint is src/sim/structures.js STRUCTURES.workshop: 14 m along x
(the front, the big door, at +x as a tank's front, so the sim's heading turns it as a tank) and 12 m across, centred on
the origin. The sim's v axis is Blender -y (doors.js: v = -y). The hangar takes v -6..+2 (Blender y -2..+6), 5 m high
at its sawtooth roof; the yard strip v +2..+6 (Blender y -6..-2) is an empty fenced pad at level 1 and the annex at
level 2, so the footprint never changes. Doors (src/sim/doors.js WORKSHOP_DOORS): build in the front wall (u +7, v -2,
5 m wide), repair in the hangar's outer side wall (u -2, v -6, 5 m wide, red-white stripes).

_PART as tanks.py: 0 the walls, roofs, doors and pennant (the side's paint; markings and wear from the mask, no camo), 1 concrete
and earth, 4 crates (the side's fittings colour), 5 metal, glass and markings (own colours), 7 the yellow crane (own colour,
with the mask's markings and wear: its lattice, chips; paint_mask.MARKED_PART).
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
import paint_mask  # noqa: E402  (UVs and the paint mask PNG of every model)
import model_files as mf  # noqa: E402  (where the files go: models/buildings/<id>/<id>_lod<N>.glb, issue #197)

Geo, add_hull, box_at, board = kit.Geo, kit.add_hull, kit.box_at, kit.board
hexc, lerp, mul3 = kit.hexc, kit.lerp, kit.mul3
UP = kit.UP
paint, metal, glow, cyl = tanks.paint, tanks.metal, tanks.glow, tanks.cyl
P_PAINT, P_GROUND, P_FIT, P_METAL = 0, 1, 4, 5
P_MARKED = paint_mask.MARKED_PART  # 7: metal in its own colour that takes the mask's markings and wear (the yellow crane)

OUT_DIR = kit.OUT_DIR
SHOT_DIR = os.path.join(kit.ROOT, "shots", "buildings")
TURRETS = {"turret_gun": "gunTurret", "turret_rocket": "rocketTurret"}  # model -> structure kind (the card picture is assets/ui/buildings/<model>.png)
LOD3_MODELS = [m for m in ["workshop"] + list(TURRETS) if mf.has_lod3(mf.BUILDINGS, m)]  # #238: models with a third match level (`<model>_far3`; limit: model_files.py LOD3)
NAMES = ["workshop", "workshop_far"] + [n + sfx for n in TURRETS for sfx in ("", "_far")] + [m + "_far3" for m in LOD3_MODELS]
LIMITS = {"near": 6000, "lvl2": 1800, "far": 1000, "turret": 2700, "turret_mid": 1100}  # triangles: level 1 near (base, doors, arm), lvl2 near, the whole far; a turret: near, medium (lod2, #252; its lod3 has its limit in model_files.py LOD3)
LENGTH, WIDTH, HEIGHT = 14.0, 12.0, 5.0  # structures.js STRUCTURES.workshop
L = LENGTH / 2
FOOT_DROP = 1.2  # as base_hq.py: the plinth reaches this far below the floor (structures.js MAX_TILT 1 m)
FLOOR = 0.12
HY0, HY1 = -2.0, 6.0  # the hangar across (Blender y; v -6..+2)
YY0, YY1 = -6.0, -2.0  # the yard strip / annex (v +2..+6)
WALL, ROOF_TOP = 4.9, 5.6  # eaves clear the tallest unit (the Mule's jib 4.4 m, story 13)  # the hangar's eaves and the sawtooth's ridges
ANNEX_TOP = 4.0  # the annex's flat roof (structure_view.js RACK stands on it at level 3)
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


def rrect(hx, hy, r, k, cx=0.0, cy=0.0):
    """A rounded rectangle in the plane, counter-clockwise: half sizes hx, hy round (cx, cy), the corners rounded with radius `r`
    in `k` segments; and the crease set for shapes.loft that keeps the straight sides flat and the corners round (a point 1 cm
    in from each end of every side, creased). r = 0: a plain rectangle, every edge sharp."""
    if r <= 0.0:
        return [(cx + hx, cy + hy), (cx - hx, cy + hy), (cx - hx, cy - hy), (cx + hx, cy - hy)], {0, 1, 2, 3}
    pts, crease = [], set()
    quads = ((1, 1, 0.0), (-1, 1, 90.0), (-1, -1, 180.0), (1, -1, 270.0))
    for q, (qx, qy, a0) in enumerate(quads):
        ox, oy = cx + qx * (hx - r), cy + qy * (hy - r)
        arc = [(ox + r * math.cos(math.radians(a0 + 90.0 * j / k)), oy + r * math.sin(math.radians(a0 + 90.0 * j / k))) for j in range(k + 1)]
        nx, ny, _ = quads[(q + 1) % 4]
        nxt = (cx + nx * (hx - r) + r * math.cos(math.radians(a0 + 90.0)), cy + ny * (hy - r) + r * math.sin(math.radians(a0 + 90.0)))
        e = arc[-1]
        d = math.hypot(nxt[0] - e[0], nxt[1] - e[1])
        ux, uy = (nxt[0] - e[0]) / d, (nxt[1] - e[1]) / d
        pts += arc
        crease |= {len(pts), len(pts) + 1}
        pts += [(e[0] + ux * 0.01, e[1] + uy * 0.01), (nxt[0] - ux * 0.01, nxt[1] - uy * 0.01)]
    return pts, crease


def block(g, rings, part, shader, r, k, soft=(), close_ends=True):
    """A loft of rounded-rectangle rings stacked up z: `rings` [(z, hx, hy, cx, cy)], the corners radius `r` in `k` segments
    (r = 0: sharp); the bands after ring k in `soft` are bevel bands (soft normals)."""
    sections, crease = [], set()
    for z, hx, hy, cx, cy in rings:
        pts, crease = rrect(hx, hy, r, k, cx, cy)
        sections.append([Vector((x, y, z)) for x, y in pts])
    return tanks.loft_bands(g, sections, part, shader, soft=soft, close_ends=close_ends, crease=crease)


def plinth(g, far):
    """The concrete slab with a chamfered edge on sloped earth sides reaching FOOT_DROP below the floor."""
    hw = WIDTH / 2
    r, k = (0.0, 1) if far else (0.3, 2)
    block(g, [(-FOOT_DROP, L + 0.9, hw + 0.9, 0, 0), (-0.1, L + 0.06, hw + 0.06, 0, 0)], P_GROUND, concrete(EARTH, 0.6), r, k, close_ends=False)
    rings = [(-0.1, L + 0.06, hw + 0.06, 0, 0), (FLOOR - 0.05, L + 0.06, hw + 0.06, 0, 0), (FLOOR, L, hw, 0, 0)]
    block(g, rings[1:] if far else rings, P_GROUND, concrete(), r, k, soft=() if far else (1,))


def tooth_ring(x0, x1, base, top, y, n):
    """A sawtooth roof's section at `y`: from the low eave at x0 a curved slope (n points) up to the crest at x1, the glazed face
    down to `base`. Ring points and the crease set (the eave, the crest, the face's foot)."""
    pts = [Vector((x0 + (x1 - x0) * t, y, base + (top - base) * math.sin(t * math.pi / 2))) for t in (j / (n - 1) for j in range(n))]
    return pts + [Vector((x1, y, base))], {0, n - 1, n}


def sawtooth(g, y0, y1, base, top, teeth, pt, far):
    """`teeth` northlight roofs over x -L..L between y0 and y1, overhanging 0.15 at the gables: curved slopes up to crests
    at their front (+x), the glazed faces under the crests."""
    step = LENGTH / teeth
    glass = glow(tanks.GLASS)
    for i in range(teeth):
        x0, x1 = -L + i * step, -L + (i + 1) * step
        secs, crease = [], set()
        for y in (y0 - 0.15, y1 + 0.15):
            ring, crease = tooth_ring(x0, x1, base, top, y, 3 if far else 7)
            secs.append(ring)
        shapes.loft(g, secs, P_PAINT, pt, crease=crease)
        box_at(g, (x1 + 0.02, (y0 + y1) / 2, (base + top) / 2 + 0.02), (0.04, y1 - y0 - 0.5, (top - base) * 0.66), P_METAL, glass)


def roof_z(x, teeth=3, base=None, top=None):
    """The height of the hangar's roof at x (its curved slopes)."""
    base, top = WALL if base is None else base, ROOF_TOP if top is None else top
    step = LENGTH / teeth
    t = ((x + L) % step) / step
    return base + (top - base) * math.sin(t * math.pi / 2)


def door_frame(g, axis, centre_y, w, h, x_face, mt, housing):
    """Posts either side of a door opening and the round housing the roller door rolls into over it; `axis` 'x': a door in
    the wall facing +x at x = x_face, its middle at y = centre_y; 'y': in the wall facing +y at y = x_face, its middle at x = centre_y."""
    def at(u, out, z):  # along the wall, out of it, up
        return (x_face + out, u, z) if axis == "x" else (u, x_face + out, z)

    def size(su, so, sz):
        return (so, su, sz) if axis == "x" else (su, so, sz)

    for s in (-1, 1):
        shapes.bevel_box(g, at(centre_y + s * (w / 2 + 0.16), 0.1, FLOOR + h / 2), size(0.32, 0.2, h), P_METAL, mt, bevel=0.04)
    if housing:
        a, b = at(centre_y - w / 2 - 0.3, 0.24, FLOOR + h + 0.12), at(centre_y + w / 2 + 0.3, 0.24, FLOOR + h + 0.12)
        shapes.tube(g, a, b, 0.2, 16, P_PAINT, paint(grime=0.1, ao_lo=0.6))


def lamp(g, at, n=12):
    """A lamp: a round shade looking down, its glass glowing; `at` the shade's top."""
    x, y, z = at
    shapes.revolve(g, (x, y, z), (0, 0, -1), [(0.07, 0.0), (0.2, 0.13), (0.22, 0.17, True), (0.15, 0.17)], n, P_METAL, metal(tanks.METAL), cap_top=False)
    shapes.revolve(g, (x, y, z), (0, 0, -1), [(0.15, 0.17)], n, P_METAL, glow(tanks.LAMP))


def hangar(g, far):
    pt = paint(grime=0.22, ao_lo=0.5)
    hy, cy = (HY1 - HY0) / 2, (HY0 + HY1) / 2
    if far:
        block(g, [(FLOOR, L, hy, 0, cy), (WALL, L, hy, 0, cy)], P_PAINT, pt, 0.0, 1, close_ends=False)
    else:  # walls with round vertical corners, a chamfer under the eaves
        block(g, [(FLOOR, L, hy, 0, cy), (WALL - 0.1, L, hy, 0, cy), (WALL, L - 0.06, hy - 0.06, 0, cy)], P_PAINT, pt, 0.3, 3, soft=(1,),
              close_ends=False)
    sawtooth(g, HY0, HY1, WALL, ROOF_TOP, 3, pt, far)
    # the dark openings behind the roller doors (the doors are their own nodes)
    d, r = BUILD_DOOR, REPAIR_DOOR
    dark = metal(DOOR_DARK, 0.9)
    box_at(g, (L + 0.02, d["y"], FLOOR + d["h"] / 2), (0.04, d["w"], d["h"]), P_METAL, dark)
    box_at(g, (r["x"], HY1 + 0.02, FLOOR + r["h"] / 2), (r["w"], 0.04, r["h"]), P_METAL, dark)
    if far:
        return
    mt = metal(tanks.METAL)
    door_frame(g, "x", d["y"], d["w"], d["h"], L, mt, True)
    door_frame(g, "y", r["x"], r["w"], r["h"], HY1, mt, True)
    # steel columns on the back and side walls (their shadows give the long walls depth; panel seams are for the mask)
    for y in (0.0, 2.0, 4.0):
        shapes.bevel_box(g, (-L - 0.1, y, (FLOOR + WALL) / 2), (0.2, 0.3, WALL - FLOOR - 0.12), P_METAL, mt, bevel=0.04)
    for x in (-6.0, 2.2, 4.6):
        shapes.bevel_box(g, (x, HY1 + 0.1, (FLOOR + WALL) / 2), (0.3, 0.2, WALL - FLOOR - 0.12), P_METAL, mt, bevel=0.04)
    for x in (-4.6, 0.0, 4.6):
        shapes.bevel_box(g, (x, HY0 - 0.1, (FLOOR + WALL) / 2), (0.3, 0.2, WALL - FLOOR - 0.12), P_METAL, mt, bevel=0.04)
    # the gutter along the back eave, downpipes at its ends
    lite = metal(tanks.METAL_LIGHT)
    shapes.tube(g, (-L - 0.14, HY0 - 0.15, WALL - 0.02), (-L - 0.14, HY1 + 0.15, WALL - 0.02), 0.1, 10, P_METAL, lite)
    for y in (HY0 + 0.35, HY1 - 0.35):
        shapes.tube(g, (-L - 0.14, y, FLOOR + 0.05), (-L - 0.14, y, WALL - 0.05), 0.07, 10, P_METAL, lite)
    # lamps beside the doors, a man door in the front wall beside the big one
    lamp(g, (L + 0.32, d["y"] - d["w"] / 2 - 0.75, 3.9))
    lamp(g, (r["x"] + r["w"] / 2 + 0.75, HY1 + 0.32, 3.9))
    shapes.bevel_box(g, (L + 0.04, 5.2, FLOOR + 1.05), (0.08, 0.95, 2.1), P_METAL, metal(DOOR_DARK), bevel=0.03)
    # the gantry crane over the front apron: two struts from the eaves, a beam across, its trolley
    for y in (0.2, 3.8):  # from the glazed face above the door's housing
        a, b = Vector((L - 0.1, y, WALL + 0.06)), Vector((L + 1.3, y, WALL + 0.62))
        mid, dv = (a + b) / 2, b - a
        rot = Matrix.Rotation(-math.atan2(dv.z, dv.x), 3, "Y")
        shapes.bevel_box(g, mid, (dv.length, 0.2, 0.2), P_METAL, mt, bevel=0.04, rot=rot)
    shapes.bevel_box(g, (L + 1.3, 2.0, WALL + 0.75), (0.26, 5.2, 0.26), P_METAL, metal(tanks.METAL_LIGHT), bevel=0.05)
    shapes.bevel_box(g, (L + 1.3, 2.6, WALL + 0.42), (0.42, 0.55, 0.4), P_METAL, mt, bevel=0.06)
    # mushroom vents on the first two slopes
    for x, y in ((-4.2, 4.4), (0.5, 4.4)):
        z = roof_z(x) - 0.08
        shapes.revolve(g, (x, y, z), UP, [(0.17, 0.0), (0.17, 0.3, True), (0.32, 0.36), (0.32, 0.42), (0.18, 0.5)], 16, P_METAL, mt)


def yard(g, far):
    """The level-1 yard strip: a dark concrete pad with its markings and a low pipe fence; the annex (lvl2) stands on it."""
    box_at(g, (0, (YY0 + YY1) / 2, FLOOR + 0.01), (LENGTH - 0.4, YY1 - YY0 - 0.3, 0.02), P_GROUND, concrete(CONCRETE_DARK))
    if far:
        return
    mk = metal(MARKING, 0.85)
    for x in (-5.0, 0.0, 5.0):  # parking marks
        box_at(g, (x, (YY0 + YY1) / 2, FLOOR + 0.025), (0.12, 3.0, 0.01), P_METAL, mk)
    box_at(g, (0, YY0 + 0.45, FLOOR + 0.025), (LENGTH - 1.0, 0.12, 0.01), P_METAL, mk)
    fence = metal(tanks.METAL_LIGHT)
    y0 = YY0 + 0.15
    posts = [(-L + 0.15 + i * (LENGTH - 0.3) / 6, y0) for i in range(7)] + [(x, (YY0 + YY1) / 2) for x in (-L + 0.15, L - 0.15)]
    for x, y in posts:
        shapes.revolve(g, (x, y, FLOOR), UP, [(0.06, 0.0), (0.06, 1.2), (0.03, 1.24)], 8, P_METAL, fence)
    for z in (0.55, 1.12):
        shapes.tube(g, (-L + 0.15, y0, FLOOR + z), (L - 0.15, y0, FLOOR + z), 0.035, 8, P_METAL, fence)
    for x in (-L + 0.15, L - 0.15):
        shapes.tube(g, (x, y0, FLOOR + 1.12), (x, YY1, FLOOR + 1.12), 0.035, 8, P_METAL, fence)


def props_near(g):
    """Oil drums by the front corner, gas bottles by the back wall, crates along the side wall."""
    for k, (x, y) in enumerate(((L + 0.6, 5.0), (L + 0.6, 5.7), (L + 1.25, 5.35))):
        shapes.revolve(g, (x, y, FLOOR), UP, [(0.29, 0.0), (0.3, 0.04), (0.3, 0.86), (0.28, 0.9)], 16, P_METAL, metal(DRUM if k != 2 else RED))
    for k in range(3):
        x, y = -L - 0.34, 0.9 + 0.4 * k
        shapes.revolve(g, (x, y, FLOOR), UP, [(0.15, 0.0), (0.15, 1.1), (0.1, 1.24), (0.04, 1.3)], 14, P_METAL, metal((RED, DRUM, tanks.METAL_LIGHT)[k]))
    # a fuel tank on two saddles along the back wall
    mt = metal(tanks.METAL)
    for y in (3.0, 4.8):
        shapes.bevel_box(g, (-L - 0.62, y, FLOOR + 0.22), (0.7, 0.24, 0.44), P_METAL, mt, bevel=0.04)
    shapes.revolve(g, (-L - 0.62, 2.45, FLOOR + 0.78), (0, 1, 0), [(0.3, 0.0), (0.43, 0.14), (0.45, 0.3), (0.45, 2.6), (0.43, 2.76), (0.3, 2.9)],
                   16, P_METAL, metal(hexc("#c9c2ad")), cap_bottom=True)
    fit = paint(grime=0.0, ao_lo=0.5)
    for (x, s, z) in ((5.4, 0.9, 0), (5.4, 0.7, 0.9), (-5.2, 0.8, 0)):
        shapes.bevel_box(g, (x, HY1 + 0.6, FLOOR + z + s / 2), (s, s, s), P_FIT, fit, bevel=0.05)


def door_geo(axis, w, h, stripes=False):
    """A roller door hanging down from its top edge at the origin: `axis` 'x' (in a wall facing +x) or 'y'. Its slats are for
    the mask; a bottom bar; the repair door's red-white stripes along its foot."""
    g = Geo()
    pt = paint(grime=0.1, ao_lo=0.6)
    size = (0.18, w, h) if axis == "x" else (w, 0.18, h)
    shapes.bevel_box(g, (0, 0, -h / 2), size, P_PAINT, pt, bevel=0.04)
    bar = (0.24, w + 0.04, 0.12) if axis == "x" else (w + 0.04, 0.24, 0.12)
    shapes.bevel_box(g, (0, 0, -h + 0.06), bar, P_METAL, metal(tanks.METAL), bevel=0.03)
    if stripes:  # red-white stripes along the foot: the repair door
        n = 6
        for k in range(n):
            x = -w / 2 + (k + 0.5) * w / n
            box_at(g, (x, 0.1, -h + 0.42), (w / n, 0.02, 0.4), P_METAL, metal(RED if k % 2 else WHITE, 0.8))
    return g


def pennant(g, px, py, z0, far):
    """A pole on the hangar roof and the pennant flying from it in the side's paint."""
    lite = metal(tanks.METAL_LIGHT)
    top = ROOF_TOP + 2.0
    shapes.revolve(g, (px, py, z0), UP, [(0.05, 0.0), (0.04, top - z0)], 6 if far else 8, P_METAL, lite)
    if not far:
        shapes.revolve(g, (px, py, top), UP, [(0.07, 0.0), (0.08, 0.05), (0.05, 0.12)], 8, P_METAL, lite)
    fl = paint(grime=0.0, ao_lo=0.85)
    m = 3 if far else 7
    secs = []
    for j in range(m):
        t = j / (m - 1)
        x, w = px + 0.05 + 1.6 * t, 0.35 * (1.0 - 0.8 * t)
        y = py + 0.1 * math.sin(t * math.pi * 1.5)
        zc = top - 0.4 - 0.1 * t
        secs.append([Vector((x, y - 0.02, zc + w)), Vector((x, y - 0.02, zc - w)), Vector((x, y + 0.02, zc - w)), Vector((x, y + 0.02, zc + w))])
    shapes.loft(g, secs, P_PAINT, fl, crease={0, 1, 2, 3})


def level2(far):
    """What the upgrade adds (node lvl2): the annex bay with its flat roof (where the Rocket rack lands at level 3), its small
    roller door, a rack of three rockets on the hangar roof, the tall crane mast with its red lamp, the pennant."""
    g = Geo()
    pt = paint(grime=0.22, ao_lo=0.5)
    ay, acy = (YY1 - YY0) / 2, (YY0 + YY1) / 2
    r, k = (0.0, 1) if far else (0.3, 3)
    block(g, [(FLOOR, L, ay, 0, acy), (ANNEX_TOP - 0.24, L, ay, 0, acy)], P_PAINT, pt, r, k, close_ends=False)
    rings = [(ANNEX_TOP - 0.26, L + 0.1, ay + 0.1, 0, acy), (ANNEX_TOP - 0.08, L + 0.1, ay + 0.1, 0, acy), (ANNEX_TOP, L + 0.02, ay + 0.02, 0, acy)]
    block(g, rings, P_PAINT, pt, r, k, soft=() if far else (1,))
    mx, my = MAST
    lite, mt = metal(tanks.METAL_LIGHT), metal(tanks.METAL)
    yel = metal(MARKING, 0.7)
    # the crane mast (its lattice is for the mask) out of the annex roof's back corner
    block(g, [(ANNEX_TOP - 0.1, 0.32, 0.32, mx, my), (MAST_TOP, 0.2, 0.2, mx, my)], P_MARKED, yel, 0.0 if far else 0.08, 1)
    # the rocket rack on the hangar roof: a rail, two cradles, three tubes leaning forward (a Scorpion's, for show)
    rx = -1.0
    base = roof_z(rx)
    tip = Vector((0.4, 0.0, 2.05))
    if far:
        for y in (1.9, 3.0, 4.1):
            shapes.tube(g, (rx, y, base), Vector((rx, y, base)) + tip, 0.28, 6, P_METAL, lite)
        box_at(g, (mx, my, MAST_TOP + 0.15), (0.3, 0.3, 0.3), P_METAL, glow(LAMP_RED))
        pennant(g, 4.5, 5.2, roof_z(4.5) - 0.1, far)
        return g
    shapes.bevel_box(g, (rx, 3.0, base + 0.1), (0.5, 3.6, 0.24), P_METAL, mt, bevel=0.05)
    for y in (2.45, 3.55):
        shapes.bevel_box(g, (rx + 0.1, y, base + 0.5), (0.2, 0.2, 0.8), P_METAL, mt, bevel=0.04)
    mouth = metal(hexc("#0c0c0d"), 1.0)
    for y in (1.9, 3.0, 4.1):
        b = Vector((rx, y, base + 0.1))
        shapes.revolve(g, b, tip, [(0.26, 0.0), (0.26, 2.0), (0.19, 2.06, True)], 14, P_METAL, lite, cap_bottom=True, cap_top=False)
        shapes.revolve(g, b, tip, [(0.19, 2.06)], 14, P_METAL, mouth)
        shapes.revolve(g, b + tip.normalized() * 2.06, tip, [(0.12, 0.0), (0.0, 0.25)], 10, P_METAL, metal(RED), cap_top=False)  # the warhead
    # the annex's small roller door, shut, in the front: posts, its housing
    d = paint(grime=0.1, ao_lo=0.6)
    shapes.bevel_box(g, (L + 0.06, -4.0, FLOOR + 1.3), (0.12, 2.8, 2.6), P_PAINT, d, bevel=0.03)
    for s in (-1, 1):
        shapes.bevel_box(g, (L + 0.1, -4.0 + s * 1.56, FLOOR + 1.35), (0.2, 0.3, 2.7), P_METAL, mt, bevel=0.04)
    shapes.tube(g, (L + 0.2, -5.75, FLOOR + 2.82), (L + 0.2, -2.25, FLOOR + 2.82), 0.17, 12, P_PAINT, d)
    # the mast's platforms, the red lamp on the crane's peak (on the slewing axis: the arm turns under it)
    for z in (ANNEX_TOP + 1.2, ANNEX_TOP + 2.8):
        shapes.bevel_box(g, (mx, my, z), (0.8, 0.8, 0.08), P_METAL, mt, bevel=0.03)
    shapes.revolve(g, (mx, my, MAST_TOP + ARM_PEAK), UP, [(0.13, 0.0), (0.13, 0.12), (0.08, 0.22)], 12, P_METAL, glow(LAMP_RED))
    pennant(g, 4.5, 5.2, roof_z(4.5) - 0.1, far)
    return g


ARM_PEAK = 1.85  # the crane's peak over its slewing ring (the red lamp sits on it)


def crane_arm(far):
    """The jib in base coordinates (the node origin is ARM_PIVOT): a slewing ring and machinery house, the peak with its ties,
    the jib along +x over the annex (its lattice for the mask) with a sheave, trolley, cable and hook block, the counter-jib
    with its counterweight."""
    g = Geo()
    px, py, pz = ARM_PIVOT
    yel = metal(MARKING, 0.7)
    mt = metal(tanks.METAL)
    shapes.revolve(g, (px, py, pz), UP, [(0.4, 0.0), (0.4, 0.14), (0.34, 0.2)], 10 if far else 16, P_METAL, mt)
    jib = [(0.2, 0.2, 0.24, 0.52), (9.0, 0.12, 0.14, 0.58)]
    shapes.loft(g, x_rings(jib, 8, 4.0, (px, py, pz)), P_MARKED, yel)
    (box_at if far else shapes.bevel_box)(g, (px - 1.1, py, pz + 0.55), (1.8, 0.34, 0.26), P_MARKED, yel)
    (box_at if far else shapes.bevel_box)(g, (px - 1.75, py, pz + 0.3), (0.7, 0.7, 0.8), P_METAL, metal(CONCRETE_DARK))  # counterweight
    if far:
        return g
    shapes.bevel_box(g, (px - 0.1, py, pz + 0.55), (0.9, 0.8, 0.7), P_MARKED, yel, bevel=0.07)  # the machinery house
    shapes.bevel_box(g, (px, py, pz + 1.3), (0.24, 0.24, ARM_PEAK - 0.75), P_MARKED, yel, bevel=0.04)  # the peak
    for end in ((px + 6.0, py, pz + 0.72), (px - 1.95, py, pz + 0.72)):
        shapes.tube(g, (px, py, pz + ARM_PEAK - 0.08), end, 0.03, 6, P_METAL, mt)
    shapes.revolve(g, (px + 9.0, py - 0.16, pz + 0.55), (0, 1, 0), [(0.18, 0.0), (0.18, 0.32)], 12, P_METAL, mt, cap_bottom=True)
    shapes.bevel_box(g, (px + 7.5, py, pz + 0.3), (0.5, 0.4, 0.2), P_METAL, mt, bevel=0.04)  # trolley
    shapes.tube(g, (px + 7.5, py, pz + 0.22), (px + 7.5, py, pz - 3.1), 0.025, 6, P_METAL, metal(DOOR_DARK))  # cable
    shapes.bevel_box(g, (px + 7.5, py, pz - 3.3), (0.3, 0.26, 0.38), P_METAL, metal(RED), bevel=0.05)  # hook block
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
        tanks.unjitter(x, every=True)
    return {"base": g, "lvl2": l2, "arm": arm, "doors": doors}


_BUILT = {}


MODELS = ["workshop", "turret_gun", "turret_rocket"]  # what `--only` picks from (each with its far model)
MASK_SIZE = {"workshop": 1024, "turret_gun": 512, "turret_rocket": 512}  # pixels: the Workshop is big, its mask twice the tanks' size


def skip_unseen(geo, unseen):
    """Mark the painted faces `unseen(centre, normal)` picks (no one sees them: undersides above the floor, backs inside
    the building) as getting no texels of their own (paint_mask `mask_skip`), so the visible paint gets them."""
    skip = set(getattr(geo, "mask_skip", ()))
    for i, f in enumerate(geo.f):
        if int(round(geo.part[f[0]])) in (P_PAINT, 2, 3):
            c = sum((geo.v[k] for k in f), Vector((0.0, 0.0, 0.0))) / 3.0
            if unseen(c, paint_mask._face_normal(geo, i)):
                skip.add(i)
    geo.mask_skip = skip


def underside(c, n):
    """A face turned down above 1 m (a roof's or a slab's underside, inside or overhead): no one sees it."""
    return n.z < -0.9 and c.z > 1.0


def workshop_geos(b):
    """The Workshop's geometries (one model's near or far), in a fixed order: base, lvl2, the arm, the doors."""
    return [b["base"], b["lvl2"]] + ([b["arm"]] if b["arm"] is not None else []) + [dg for _, dg, _ in b["doors"]]


def built(far):
    """build(far), once; near and far are built together and unwrapped into the mask's two regions (paint_mask.unwrap)."""
    if far not in _BUILT:
        size = MASK_SIZE["workshop"]
        if far == 3 and "workshop" not in LOD3_MODELS:
            raise ValueError("workshop declares no lod3 (model_files.py LOD3)")
        for f, region in zip((False, True) + ((3,) if "workshop" in LOD3_MODELS else ()), paint_mask.level_regions(size, "workshop" in LOD3_MODELS)):
            b = _BUILT[f] = build(f)
            skip_unseen(b["base"], underside)
            # the annex roof's underside, its wall against the hangar's (inside both); the pennant in plain paint (no camo on a flag)
            skip_unseen(b["lvl2"], lambda c, n: underside(c, n) or (n.y > 0.9 and c.y > YY1 - 0.1 and c.z < ANNEX_TOP - 0.3)
                        or (c.z > ROOF_TOP + 1.0 and c.x > 4.5))
            for name, dg, _ in b["doors"]:  # a roller door's back, inside the hangar
                skip_unseen(dg, (lambda c, n: n.x < -0.9) if name == "door_build" else (lambda c, n: n.y < -0.9))
            paint_mask.unwrap(workshop_geos(b), region, size)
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
T_R = 2.0  # the footprint's half width (4 x 4 m); the earth skirt reaches T_R + 0.72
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


def turret_base(g, far, rocket, mid=False):
    """The round concrete drum on its earth skirt, a ring of sandbags round its foot (open at the back, -x, where the crew steps
    in), the turntable, and for the rocket turret the Hornet's pedestal. `mid` (#252, medium): 16 sides, a box for each sandbag."""
    n = 12 if far else 14 if mid else TURRET_SIDES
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
            shapes.revolve(g, (0, 0, T_TOP + 0.35), UP, [(0.5, -0.1), (0.46, 1.9 - T_TOP - 0.35)], 8, P_METAL, metal(DOOR_DARK, 0.9), cap_top=False)
            shapes.revolve(g, (0, 0, 1.9), UP, [(0.85, 0.0), (0.85, 0.15)], 10, P_METAL, lite)
        else:
            m = 12 if mid else 16
            shapes.revolve(g, (0, 0, T_TOP + 0.1), UP, [(0.95, 0.0), (0.95, 0.2), (0.88, 0.25, True), (0.52, 0.27)], m, P_METAL, lite, cap_top=False)
            shapes.revolve(g, (0, 0, T_TOP + 0.35), UP, [(0.5, -0.1), (0.46, 1.9 - T_TOP - 0.35)], 12 if not mid else 10, P_METAL, metal(DOOR_DARK, 0.9), cap_top=False)
            shapes.revolve(g, (0, 0, 1.9), UP, [(0.78, 0.0), (0.85, 0.05), (0.85, 0.12), (0.8, 0.15)], m, P_METAL, lite)
    if far:
        return
    sb = concrete(SANDBAG, 0.45)
    for row in range(2):
        k = 14 - row
        r = BAG_R - 0.05 * row
        for i in range(k):
            a = math.radians(-150 + 300 * (i + 0.5 * row + 0.5) / 14)
            c = Vector((math.cos(a) * r, math.sin(a) * r, FLOOR + 0.13 + row * 0.24))
            if mid:  # a box lying along the ring
                box_at(g, c, (0.68, 0.32, 0.27), P_GROUND, sb, rot=Matrix.Rotation(a + math.pi / 2, 3, "Z"))
            else:
                sandbag(g, c, (-math.sin(a), math.cos(a), 0.0), 0.68, 0.32, 0.27, P_GROUND, sb)


def gun_head(far, mid=False):
    """The Badger's head (in base coordinates, pivot GUN_PIVOT): a collar on the turntable, a rounded cast turret lofted along x,
    a round mantlet and one barrel with a thickened root and a muzzle brake; a hatch, a sight and a stowage box at the back."""
    g = Geo()
    p = Vector(GUN_PIVOT)
    pt = paint(grime=0.0, ao_lo=0.5)
    steel = metal(STEEL, 0.9)
    shapes.revolve(g, p, UP, [(1.06, 0.0), (1.06, 0.18), (1.0, 0.26)], 12 if far else 12 if mid else 24, P_PAINT, pt)
    rows = [(-1.32, 0.5, 0.3, 0.8), (-1.2, 0.86, 0.5, 0.82), (-0.75, 1.0, 0.62, 0.86), (0.15, 1.02, 0.64, 0.86),
            (0.75, 0.88, 0.56, 0.93), (1.0, 0.62, 0.42, 1.0)]
    if far:
        rows = [rows[k] for k in (0, 2, 4, 5)]
    shapes.loft(g, x_rings(rows, 8 if far else 10 if mid else 20, 2.6, p), P_PAINT, pt, crease=set())
    gz = p.z + 1.3  # the barrel's axis (sim muzzle height 2.4 above the floor)
    ax = Vector((1.0, 0.0, 0.0))
    if far:
        shapes.revolve(g, (p.x + 0.92, 0, gz), ax, [(0.3, 0.0), (0.3, 0.3)], 8, P_PAINT, pt)
        shapes.tube(g, (p.x + 1.2, 0, gz), (p.x + 3.16, 0, gz), 0.13, 6, P_METAL, steel)
        shapes.tube(g, (p.x + 3.15, 0, gz), (p.x + 3.5, 0, gz), 0.18, 6, P_METAL, metal(DOOR_DARK, 0.9))
        return g
    n = 8 if mid else 16
    shapes.revolve(g, (p.x + 0.9, 0, gz), ax, [(0.3, 0.0), (0.34, 0.1), (0.33, 0.26), (0.24, 0.38)], 10 if mid else 16, P_PAINT, pt)
    shapes.loft(g, [[Vector((p.x + x, math.cos(math.tau * i / n) * r, gz + math.sin(math.tau * i / n) * r)) for i in range(n)]
                    for x, r in ((1.24, 0.17), (1.62, 0.155), (1.78, 0.12))], P_METAL, steel, crease=set())
    shapes.tube(g, (p.x + 1.76, 0, gz), (p.x + 3.12, 0, gz), 0.115, n, P_METAL, steel)
    shapes.revolve(g, (p.x + 3.1, 0, gz), ax, [(0.13, 0.0), (0.19, 0.05), (0.19, 0.33), (0.15, 0.4, True), (0.085, 0.4)], n, P_METAL,
                   metal(DOOR_DARK, 0.9), cap_top=False)
    shapes.revolve(g, (p.x + 3.1, 0, gz), ax, [(0.085, 0.4)], n, P_METAL, metal(hexc("#0c0c0d"), 1.0))  # the bore
    # the commander's hatch, the gunner's sight, a stowage box across the back
    shapes.revolve(g, (p.x - 0.35, 0.34, p.z + 1.42), UP, [(0.3, 0.0), (0.3, 0.07), (0.26, 0.11)], 8 if mid else 16, P_PAINT, pt)
    (box_at if mid else shapes.bevel_box)(g, (p.x + 0.05, -0.42, p.z + 1.55), (0.42, 0.26, 0.24), P_PAINT, pt, **({} if mid else {"bevel": 0.05}))
    box_at(g, (p.x + 0.265, -0.42, p.z + 1.58), (0.02, 0.2, 0.1), P_METAL, glow(tanks.GLASS))
    (box_at if mid else shapes.bevel_box)(g, (p.x - 1.3, 0.0, p.z + 0.74), (0.34, 1.3, 0.42), P_FIT, paint(grime=0.0, ao_lo=0.5), **({} if mid else {"bevel": 0.05}))
    return g


def rocket_head(far, mid=False):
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
        if far == 3:  # #252: the lod3 reaches the near model's box: the sight (its top is the head's highest point, 3.69 m) and the yoke arms (1.22 m out)
            box_at(g, (p.x - 0.3, 0.55, p.z + 1.28), (0.5, 0.44, 0.32), P_PAINT, pt)
            for s in (-1, 1):
                box_at(g, (p.x - 0.1, s * 1.1, p.z + 0.04), (0.44, 0.24, 0.6), P_METAL, metal(tanks.METAL))
        return g
    bev = box_at if mid else shapes.bevel_box  # medium (#252): plain boxes, 8 to 12 sides
    kw = (lambda b: {}) if mid else (lambda b: {"bevel": b})
    bev(g, (p.x - 0.1, p.y, p.z - 0.12), (1.2, 1.6, 0.36), P_METAL, metal(tanks.METAL), **kw(0.06))  # the cradle
    for s in (-1, 1):  # yoke arms up the pod's sides, round trunnion caps
        bev(g, (p.x - 0.1, s * 1.06, p.z + 0.02), (0.6, 0.14, 0.62), P_METAL, metal(tanks.METAL), **kw(0.04))
        shapes.revolve(g, (p.x - 0.1, s * 1.12, p.z + 0.1), (0, s, 0), [(0.22, 0.0), (0.22, 0.06), (0.17, 0.1)], 8 if mid else 12, P_METAL, steel)
    shapes.loft(g, x_rings(pod, 10 if mid else 16, 3.0, p), P_PAINT, pt, crease=set())
    for y, z in tubes:
        c = (p.x + 1.5, y, p.z + z)
        shapes.revolve(g, c, ax, [(0.26, 0.0), (0.26, 0.72), (0.19, 0.77, True)], 6 if mid else 12, P_METAL, steel, cap_top=False)
        shapes.revolve(g, c, ax, [(0.19, 0.77)], 6 if mid else 12, P_METAL, mouth)
    bev(g, (p.x - 0.3, 0.55, p.z + 1.28), (0.5, 0.44, 0.32), P_PAINT, pt, **kw(0.06))  # the sight
    box_at(g, (p.x - 0.04, 0.55, p.z + 1.3), (0.02, 0.34, 0.14), P_METAL, glow(tanks.GLASS))
    return g


# ---- the paint masks (paint_mask.py): markings (G) and wear (B) per model, no camo (R 0), in the model's frame (Blender axes) ----

LINE_G, RIM_G, SIGN_G, BOLT_G, STENCIL_G = paint_mask.LINE_G, paint_mask.RIM_G, paint_mask.SIGN_G, paint_mask.BOLT_G, paint_mask.STENCIL_G
NONE_G, SLAT_G = paint_mask.NONE_G, paint_mask.SLAT_G


def _chevron_g(u, v, half=0.22, depth=0.13, arm=0.04):
    """SIGN_G on a chevron pointing along +u (the tactical sign, as on the tanks), centred at (0, 0); None off it."""
    if abs(v) < half and -depth < u < depth and abs(u + abs(v) * 0.75 - depth * 0.35) < arm:
        return SIGN_G
    return None


def _gun_marks(p, n, part, texel):
    """The Badger's head: the cast turret's parting line round its widest point, a bolt ring on the collar, the
    chevron on each side, pointing forward."""
    if part != P_PAINT:
        return NONE_G
    x, y, z = p.x - GUN_PIVOT[0], p.y, p.z - GUN_PIVOT[2]
    if abs(n.z) < 0.6 and -1.25 < x < 0.95 and abs(z - 0.86) < 0.012 + 0.5 * texel:
        return LINE_G
    r = math.hypot(x, y)
    if z < 0.2 and abs(r - 1.06) < 0.02 and abs(n.z) < 0.5 and texel < 0.02:  # near only: bolts every 15 cm round the collar
        if abs(z - 0.1) < 0.025 and (math.atan2(y, x) * 1.06 / 0.15) % 1.0 < 0.25:
            return BOLT_G
    if abs(n.y) > 0.8:
        g = _chevron_g(x + 0.25, z - 0.82)
        if g is not None:
            return g
    return NONE_G


def _rocket_marks(p, n, part, texel):
    """The Hornet pod: two seams across it, a square hatch on its top at the back, the chevron on each side, pointing
    forward; the sight's lid outlined."""
    if part != P_PAINT:
        return NONE_G
    x, y, z = p.x - ROCKET_PIVOT[0], p.y, p.z - ROCKET_PIVOT[2]
    if z > 1.4:  # the sight box's lid: its outline
        d = max(abs(x + 0.3) - 0.19, abs(y - 0.55) - 0.16)
        return RIM_G if n.z > 0.7 and -0.025 < d <= 0.0 else NONE_G
    w = 0.012 + 0.5 * texel
    if any(abs(x - sx) < w for sx in (0.1, 0.95)) and -0.75 < z < 1.2:
        return LINE_G
    if n.z > 0.7:
        g = paint_mask._hatch(x + 0.25, y + 0.42, 0.24, 0.22)
        if g is not None:
            return g
    if abs(n.y) > 0.8:
        g = _chevron_g(x - 0.5, z - 0.45)
        if g is not None:
            return g
    return NONE_G


EDGE_G = paint_mask.EDGE_G
GAP_G = 40  # the dark gaps of a painted lattice (you see through it): the members stay plain
SLAT_DOOR = 60  # a roller door's ribs


def _line(d, texel, half=0.015):
    """True within a line's half width of `d` = 0 (at least half a texel and a bit, so a line never falls between texel centres)."""
    return abs(d) < max(half, 0.55 * texel)


def lattice_g(u, z, hw, z0, z1, pitch, texel, member=0.05, cross=True):
    """G of a lattice face painted in place of modelled members: `u` across the face (its edges at +-hw), `z` along it
    (from z0 to z1): edge legs, struts every `pitch`, diagonal braces (an X in each panel with `cross`, a zigzag without), all
    plain, the gaps between them dark (GAP_G). Too coarse a texel (under four a panel: the far model): their mean tone."""
    if pitch < 4.0 * texel:
        return int(round(NONE_G + (GAP_G - NONE_G) * 0.45))
    m = max(member, 0.55 * texel)
    if abs(u) > hw - m or z < z0 + m or z > z1 - m:
        return NONE_G
    t = (z - z0) / pitch
    k, f = math.floor(t), t - math.floor(t)
    if min(f, 1.0 - f) * pitch < m * 0.5:
        return NONE_G
    a = (u + hw) / (2.0 * hw)  # 0..1 across
    rise = f if (k % 2 == 0 or cross) else 1.0 - f
    slope = math.hypot(2.0 * hw, pitch)
    if abs(a - rise) * 2.0 * hw * pitch / slope < m * 0.5 or (cross and abs(a - (1.0 - f)) * 2.0 * hw * pitch / slope < m * 0.5):
        return NONE_G
    return GAP_G


def _workshop_marks(p, n, part, texel):
    """The Workshop's G: the crane mast's and jib's lattices (marked metal); the roller doors' ribs (the build and repair doors,
    the annex's small door); panel seams down the hangar's and the annex's walls and a seam along them; standing seams up
    the roof slopes; a tool board on the outer side wall by the repair door (its outline, the board lighter, the tools
    dark); a chevron pointing up on the front wall beside the big door."""
    x, y, z = p.x, p.y, p.z
    mx, my = MAST
    if part == P_MARKED:
        if abs(n.z) > 0.5:
            return NONE_G
        if abs(x - mx) < 0.45 and abs(y - my) < 0.45 and ANNEX_TOP < z < MAST_TOP:  # the mast: a tapered square column
            hw = 0.32 + (0.2 - 0.32) * (z - (ANNEX_TOP - 0.1)) / (MAST_TOP - ANNEX_TOP + 0.1)
            u = (y - my) if abs(n.x) > abs(n.y) else (x - mx)
            return lattice_g(u, z, hw, ANNEX_TOP + 0.05, MAST_TOP - 0.05, 0.6, texel)
        px, py, pz = ARM_PIVOT
        if x > px + 0.6 and abs(y - py) < 0.3 and abs(n.y) > 0.7:  # the jib's sides: a Warren truss along x
            t = (x - px - 0.2) / 8.8
            zc, hh = pz + 0.52 + 0.06 * t, 0.24 + (0.14 - 0.24) * t
            return lattice_g(z - zc, x, hh, px + 0.62, px + 8.95, 0.55, texel, cross=False)
        return NONE_G
    if part != P_PAINT:
        return NONE_G
    d, r = BUILD_DOOR, REPAIR_DOOR
    # the roller doors' ribs: dark lines across every 20 cm
    door = ((n.x > 0.9 and x > L + 0.12 and abs(y - d["y"]) < d["w"] / 2 and z < FLOOR + d["h"] - 0.02)
            or (n.y > 0.9 and y > HY1 + 0.12 and abs(x - r["x"]) < r["w"] / 2 and z < FLOOR + r["h"] - 0.02)
            or (n.x > 0.9 and x > L + 0.08 and -5.4 < y < -2.6 and z < FLOOR + 2.58))
    if door:
        if 0.2 < 2.5 * texel:
            return int(round(NONE_G + (SLAT_DOOR - NONE_G) * 0.3))
        t = (z - FLOOR) / 0.2
        return SLAT_DOOR if t - math.floor(t) < 0.3 else NONE_G
    if abs(n.z) < 0.3 and z < WALL - 0.12:  # the walls
        along = x if abs(n.y) > abs(n.x) else y
        if abs(n.y) > 0.9 and y > HY1 - 0.01 and 2.45 < x < 4.35 and FLOOR + 0.9 < z < FLOOR + 2.2:  # the tool board
            lx, lz = x - 3.4, z - FLOOR - 1.55
            dd = max(abs(lx) - 0.9, abs(lz) - 0.6)
            if dd > -0.035:
                return RIM_G
            tools = [(-0.6, 0.05, 0.45), (-0.35, 0.05, 0.35), (-0.1, 0.06, 0.5), (0.5, 0.05, 0.4)]  # spanners, a file: (u, half width, half length)
            for tu, tw, tl in tools:
                if abs(lx - tu) < max(tw, 0.55 * texel) and abs(lz) < tl:
                    return SLAT_G
            if abs(lx - 0.2) < max(0.05, 0.55 * texel) and -0.35 < lz < 0.35 or (abs(lz - 0.3) < max(0.05, 0.55 * texel) and abs(lx - 0.2) < 0.17):
                return SLAT_G  # a hammer: handle and head
            return EDGE_G
        if n.x > 0.9 and x > L - 0.01 and -1.95 < y < -0.85:  # the chevron (pointing up) beside the big door
            g = _chevron_g(z - FLOOR - 3.3, y + 1.4, half=0.42, depth=0.26, arm=0.07)
            if g is not None:
                return g
        if _line(z - FLOOR - 2.45, texel):
            return LINE_G
        t = (along + 7.0) / 1.5
        if _line((t - round(t)) * 1.5, texel) and abs(along) < 6.85:
            return LINE_G
        return NONE_G
    if n.z > 0.3 and z > WALL - 0.05:  # the roof slopes: standing seams up them every metre
        t = y - HY0
        if _line(t - round(t), texel):
            return LINE_G
    return NONE_G


# no camo on the buildings (owner, 10 December 2026: camo only on the Bison, the Scorpion and the Jackal): R 0, the plain
# side paint; the markings and the wear stay
paint_mask.NO_CAMO.update(MODELS)
paint_mask.MARKS.update({"workshop": _workshop_marks, "turret_gun": _gun_marks, "turret_rocket": _rocket_marks})
paint_mask.WEAR.update({"workshop": (0.09, 0.6), "turret_gun": (0.06, 0.75), "turret_rocket": (0.06, 0.75)})  # chips up to 6 cm, B at 3/4: subtler than a tank's


_TBUILT = {}


def turret_built(name):
    """(base, head, pivot) geometries of the model `turret_gun` / `turret_rocket` (with a `_far` suffix for the lump, `_far3` for the lod3 of a model in LOD3_MODELS)."""
    if name not in _TBUILT:  # near and far together, unwrapped into the mask's two regions
        model = mf.building_base(name)
        rocket = model == "turret_rocket"
        size = MASK_SIZE[model]
        has3 = model in LOD3_MODELS
        if name.endswith("_far3") and not has3:
            raise ValueError("%s declares no lod3 (model_files.py LOD3)" % model)
        for far, region in zip((False, True) + ((3,) if has3 else ()), paint_mask.level_regions(size, has3)):
            # #252: with an lod3 the second level (`far` True) is the medium model, built from the near shapes with `mid`; `far` 3 is the far one
            mid = bool(far is True and has3)
            lvl = False if mid else far  # 3: the lod3 (the Hornet's head reads it)
            base = Geo()
            turret_base(base, lvl, rocket, mid=mid)
            head = (rocket_head if rocket else gun_head)(lvl, mid=mid)
            kit.finalize([base, head], FLOOR, 2.0)
            for x in (base, head):
                tanks.unjitter(x, every=True)
            paint_mask.unwrap([base, head], region, size)
            _TBUILT[model + ("_far3" if far == 3 else "_far" if far else "")] = (base, head, Vector(ROCKET_PIVOT if rocket else GUN_PIVOT))
    return _TBUILT[name]


def turret_objects(name, colours=None):
    base, head, pivot = turret_built(name)
    mk = (lambda n, g, o=Vector((0, 0, 0)): tanks.make_object_painted(n, g, o, colours)) if colours else (lambda n, g, o=Vector((0, 0, 0)): kit.make_object(n, g, o))
    return [mk("base", base), mk("head", head, pivot)]


WHITE_PAINT = (1.0, 1.0, 1.0)  # the painted parts' colour under a mask material (it paints them)
CHECK_TINTS = ("west", "east")  # tanks.MASK_TINTS for the check images of side 0 and side 1


def unpainted(colours):
    """A side's colours with the paint white: the mask material (tanks.mask_material) paints the painted parts."""
    return (WHITE_PAINT,) + tuple(colours[1:])


def masked(objs, model, tint, plates=False):
    """`objs` (of `model`) drawn with its mask in `tint` (tanks.MASK_TINTS; check images only, never exported)."""
    mat = tanks.mask_material(model, tint, plates=plates)
    for o in objs:
        if o.type == "MESH":
            o.data.materials[0] = mat
    return objs


def verify(names=None):
    ok = True
    print("\n%-16s %6s  %s" % ("file", "tris", "meshes"))
    for name in NAMES if names is None else names:
        info = kit.inspect_glb(mf.building_glb(name))
        far3 = name.endswith("_far3")
        far = name.endswith("_far") or far3
        turret = name.startswith("turret_")
        problems = []
        meshes = info["meshes"]
        l3 = mf.lod3_limit(mf.BUILDINGS, mf.building_base(name)) if far3 else None
        want = {"base", "head"} if turret else {"base", "lvl2"} if far else {"base", "lvl2", "crane_arm", "door_build", "door_repair"}
        if set(meshes) != want:
            problems.append("meshes %s" % sorted(meshes))
        if turret:
            if info["tris"] > (l3 if far3 else LIMITS["turret_mid"] if far else LIMITS["turret"]):
                problems.append("over the triangle limit")
        elif far and info["tris"] > (l3 if far3 else LIMITS["far"]):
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
            if mi["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART", "TEXCOORD_0", "TEXCOORD_1"}:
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
            objs = masked(objects(False, unpainted(colours), lvl2=lvl == 2, arm=lvl == 2), "workshop", CHECK_TINTS[s])
            bpy.context.view_layer.update()
            kit.frame_camera(cam, objs, elevation=35, res=(1200, 800), margin=1.1)
            kit.render(os.path.join(SHOT_DIR, "workshop_l%d_side%d.png" % (lvl, s)))
            kit.remove_objects(objs)
    near = masked(objects(False, unpainted(sides[0])), "workshop", CHECK_TINTS[0])
    far = masked(objects(True, unpainted(sides[0])), "workshop", CHECK_TINTS[0])
    for o in near:
        o.location.x -= 12
    for o in far:
        o.location.x += 12
    bpy.context.view_layer.update()
    kit.frame_camera(cam, near + far, elevation=40, res=(1600, 800), margin=1.06)
    kit.render(os.path.join(SHOT_DIR, "workshop_near_far.png"))
    kit.remove_objects(near + far)
    for lvl in (1, 2):  # at the game camera
        objs = masked(objects(False, unpainted(sides[0]), lvl2=lvl == 2, arm=lvl == 2), "workshop", CHECK_TINTS[0])
        for width in (60, 130):
            kit.game_camera(cam, (0.0, 0.0, 0.0), float(width), res=(1688, 780))
            kit.render(os.path.join(SHOT_DIR, "game_l%d_w%d.png" % (lvl, width)))
        kit.remove_objects(objs)
    if gn is not None:
        gn.hide_render = False


def render_ui(cam):
    """The build card's picture: assets/ui/buildings/workshop.png, 160 x 100, transparent, level 1, the neutral steel paint with
    the mask's markings and wear in steel tones (tanks.MASK_TINTS "steel", as the tanks' buy pictures)."""
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = "RGBA"
    if ground is not None:
        ground.hide_render = True
    try:
        objs = masked(objects(False, unpainted(tanks.NEUTRAL_SIDE), lvl2=False, arm=False), "workshop", "steel")
        kit.frame_camera(cam, objs, elevation=30, res=(160, 100), margin=1.04)
        kit.render(mf.buy_picture(mf.BUILDINGS, "workshop"))
        kit.remove_objects(objs)
    finally:
        sc.render.film_transparent = False
        sc.render.image_settings.color_mode = "RGB"
        if ground is not None:
            ground.hide_render = False


def render_turret_ui(cam):
    """The build cards' pictures: assets/ui/buildings/<model>.png, 160 x 100, transparent, the neutral steel paint with the
    mask in steel tones."""
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = "RGBA"
    if ground is not None:
        ground.hide_render = True
    try:
        for name in TURRETS:
            objs = masked(turret_objects(name, unpainted(tanks.NEUTRAL_SIDE)), name, "steel")
            kit.frame_camera(cam, objs, elevation=28, res=(160, 100), margin=1.06)
            kit.render(mf.buy_picture(mf.BUILDINGS, name))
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
            objs = masked(turret_objects(name, unpainted(colours)), name, CHECK_TINTS[s])
            bpy.context.view_layer.update()
            kit.frame_camera(cam, objs, elevation=32, res=(1000, 700), margin=1.15)
            kit.render(os.path.join(SHOT_DIR, "%s_side%d.png" % (name, s)))
            kit.remove_objects(objs)
        near = masked(turret_objects(name, unpainted(sides[0])), name, CHECK_TINTS[0])
        far = masked(turret_objects(name + "_far", unpainted(sides[0])), name, CHECK_TINTS[0])
        for o in near:
            o.location.x -= 4
        for o in far:
            o.location.x += 4
        bpy.context.view_layer.update()
        kit.frame_camera(cam, near + far, elevation=35, res=(1400, 700), margin=1.1)
        kit.render(os.path.join(SHOT_DIR, "%s_near_far.png" % name))
        kit.remove_objects(near + far)


TURN = math.radians(float(kit.ARGS[kit.ARGS.index("--turn") + 1]) if "--turn" in kit.ARGS else 212.0)  # the models' turn in the step renders (save_blend; -- --turn <degrees>)
PITCH = math.radians(float(kit.ARGS[kit.ARGS.index("--pitch") + 1]) if "--pitch" in kit.ARGS else 0.0)  # the turret heads' tip up in save_blend (-- --pitch <degrees>)


def model_objects(model, far, colours=None):
    """The objects of `model` (workshop with every node, or a turret), near or far."""
    if model == "workshop":
        return objects(far, colours)
    return turret_objects(model + ("_far" if far else ""), colours)


def save_blend(path, models, cam=None):
    """A .blend of `models` for a look in Blender: per model the near model (left) and the far one (right) in the side 0 paint,
    a row per model, the 3D views in solid shading with the vertex colours shown. With `cam`, a render of the step next to it
    (the same name, .png) from the three-quarter front, with the mask (the west check tint)."""
    sides = tanks.side_colours()

    def place(prefix, turn):
        objs, y = [], 0.0
        for model in models:
            gap = 11.0 if model == "workshop" else 3.5
            for far, dx in ((False, -gap), (True, gap)):
                row = masked(model_objects(model, far, unpainted(sides[0])), model, CHECK_TINTS[0]) if turn else model_objects(model, far, sides[0])
                for o in row:  # turned to show the front three-quarter (as the tanks' renders)
                    o.name = "%s%s_%s_%s" % (prefix, model, "far" if far else "near", o.name)
                    tip = -PITCH if o.name.endswith("_head") else 0.0  # nose up about the head's pivot (the trunnion)
                    if turn:
                        o.location = Matrix.Rotation(TURN, 3, "Z") @ o.location
                    o.rotation_euler = (0.0, tip, TURN if turn else 0.0)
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


def mask_path(model):
    """assets/models/buildings/<model>/<model>_lod1_mask.png: one paint mask covers a model's near and far (paint_mask.py)."""
    return mf.mask_png(mf.BUILDINGS, model, 1)


def model_geos(model, far):
    """The unwrapped geometries of `model` (workshop, turret_gun, turret_rocket), near or far."""
    if model == "workshop":
        return workshop_geos(built(far))
    base, head, _ = turret_built(model + ("_far3" if far == 3 else "_far" if far else ""))
    return [base, head]


def bake_masks(models):
    """The paint mask of every model in `models` (mask_path) and its channels side by side for a look
    (shots/buildings/<model>_mask_channels.png)."""
    os.makedirs(SHOT_DIR, exist_ok=True)
    for model in models:
        size = MASK_SIZE[model]
        img = paint_mask.bake_mask(model_geos(model, False), model_geos(model, True), model, mask_path(model), size,
                                   far3=model_geos(model, 3) if model in LOD3_MODELS else ())
        paint_mask.write_preview(os.path.join(SHOT_DIR, model + "_mask_channels.png"), img, size)


def run(cam=None, render=None, models=None):
    render = kit.RENDER if render is None else render
    models = MODELS if models is None else models
    os.makedirs(OUT_DIR, exist_ok=True)
    bake_masks(models)
    if "workshop" in models:
        for far in (False, True) + ((3,) if "workshop" in LOD3_MODELS else ()):
            objs = objects(far)
            kit.export(objs, mf.building_glb("workshop_far3" if far == 3 else "workshop_far" if far else "workshop"), texcoords=True)
            kit.remove_objects(objs)
    for name in NAMES:
        if name.startswith("turret_") and mf.building_base(name) in models:
            objs = turret_objects(name)
            kit.export(objs, mf.building_glb(name), texcoords=True)
            kit.remove_objects(objs)
    ok = verify([n for n in NAMES if mf.building_base(n) in models])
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
