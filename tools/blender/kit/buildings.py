"""The two turrets (story 05), the same for both sides, in their side's paint, and the helpers every building shares. The Workshop and the
other big buildings are made of Sculta parts: power_buildings.py (#240, #241), which imports this module.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/buildings.py

Options after `--` as for props.py: `--no-render` skips the check images and the build-card pictures, `--only turret_gun`
(or turret_rocket) builds just that model (every level); `--save-blend <path>` also saves them (near left, far right, side 0
paint) in a .blend with a render next to it (<path>.png, turned `--turn <degrees>`, default 212; the turret heads tipped up
`--pitch <degrees>`, default 0). The helpers come from props.py and tanks.py (the shaders, the side paint), imported as modules;
the shapes from shapes.py.

The shape (the house style of tanks.py's PLAIN_KINDS): bevelled plates, turned drums, lofted heads and pods, smooth barrels
and tubes, sandbags as rounded bags; no per-face colour jitter. Small surface detail is painted in the paint mask (G), not
modelled. They live in folders (model_files.py), which props.py's clean of assets/models does not touch.

Output (assets/models/buildings/<id>/, only these files are written), in the kit conventions (Blender Z-up exported as glTF Y-up,
metres, one material, no textures, POSITION, NORMAL, COLOR_0, _PART, and TEXCOORD_0 into the paint mask and TEXCOORD_1 ((-1, -1):
no number plates) on every mesh):
    turret_gun_lod1.glb / turret_rocket_lod1.glb  (the Badger and the Hornet turret) mesh nodes `base` (the round concrete drum, its
                      sandbag ring and, for the rocket turret, the Hornet's pedestal) and `head` (what yaws: the gun turret's armoured head
                      with its barrel, the rocket turret's pod of six tubes on its cradle; the node translation is the yaw pivot: for the
                      rocket turret also the trunnion the view tips it about)
    turret_gun_lod2.glb / turret_rocket_lod2.glb  the same two nodes as lumps
    turret_gun_lod1_mask.png / turret_rocket_lod1_mask.png  their paint masks (512 x 512, as the tanks')
    assets/ui/buildings/turret_gun.png, turret_rocket.png: the build cards' pictures (160 x 100), in the neutral steel
    paint with the mask's markings and wear (no camo; as the tanks' buy pictures).
Check images go to shots/buildings/.

Frame: the floor at y = 0, the front at +x; the sim's v axis is Blender -y (doors.js: v = -y).

_PART as tanks.py: 0 paint (the side's; markings and wear from the mask, no camo), 1 concrete and earth, 4 crates (the side's
fittings colour), 5 metal, glass and markings (own colours), 7 metal in its own colour with the mask's markings and wear
(paint_mask.MARKED_PART).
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
LOD3_MODELS = [m for m in TURRETS if mf.has_lod3(mf.BUILDINGS, m)]  # #238: models with a third match level (`<model>_far3`; limit: model_files.py LOD3)
NAMES = [n + sfx for n in TURRETS for sfx in ("", "_far")] + [m + "_far3" for m in LOD3_MODELS]
LIMITS = {"turret": 2700, "turret_mid": 1100}  # triangles of a turret: near, medium (lod2, #252; its lod3 has its limit in model_files.py LOD3)
FOOT_DROP = 1.2  # the plinth reaches this far below the floor (structures.js MAX_TILT 1 m)
FLOOR = 0.12
BUILD_DOOR = {"y": 2.0, "w": 5.0, "h": 4.6}  # doors.js: u +7, v -2
REPAIR_DOOR = {"x": -2.0, "w": 5.0, "h": 4.6}  # doors.js: u -2, v -6 (Blender y +6)

CONCRETE = hexc("#a9a59b")
EARTH = hexc("#7d6a4f")
DOOR_DARK = hexc("#1d1f21")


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


def door_geo(axis, w, h):
    """A roller door hanging down from its top edge at the origin: `axis` 'x' (in a wall facing +x) or 'y'. Its slats are for
    the mask; a bottom bar."""
    g = Geo()
    pt = paint(grime=0.1, ao_lo=0.6)
    size = (0.18, w, h) if axis == "x" else (w, 0.18, h)
    shapes.bevel_box(g, (0, 0, -h / 2), size, P_PAINT, pt, bevel=0.04)
    bar = (0.24, w + 0.04, 0.12) if axis == "x" else (w + 0.04, 0.24, 0.12)
    shapes.bevel_box(g, (0, 0, -h + 0.06), bar, P_METAL, metal(tanks.METAL), bevel=0.03)
    return g






MODELS = ["turret_gun", "turret_rocket"]  # what `--only` picks from (each with its far model)
MASK_SIZE = {"turret_gun": 512, "turret_rocket": 512}  # pixels, the tanks' size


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


SLAT_DOOR = 60  # a roller door's ribs


def _line(d, texel, half=0.015):
    """True within a line's half width of `d` = 0 (at least half a texel and a bit, so a line never falls between texel centres)."""
    return abs(d) < max(half, 0.55 * texel)


# no camo on the buildings (owner, 10 December 2026: camo only on the Bison, the Scorpion and the Jackal): R 0, the plain
# side paint; the markings and the wear stay
paint_mask.NO_CAMO.update(MODELS)
paint_mask.MARKS.update({"turret_gun": _gun_marks, "turret_rocket": _rocket_marks})
paint_mask.WEAR.update({"turret_gun": (0.06, 0.75), "turret_rocket": (0.06, 0.75)})  # chips up to 6 cm, B at 3/4: subtler than a tank's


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
        far3, far = name.endswith("_far3"), name.endswith("_far")
        problems, meshes = [], info["meshes"]
        if set(meshes) != {"base", "head"}:
            problems.append("meshes %s" % sorted(meshes))
        if info["tris"] > (mf.lod3_limit(mf.BUILDINGS, mf.building_base(name)) if far3 else LIMITS["turret_mid"] if far else LIMITS["turret"]):
            problems.append("over the triangle limit")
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
    """The objects of `model` near or far."""
    return turret_objects(model + ("_far" if far else ""), colours)


def save_blend(path, models, cam=None):
    """A .blend of `models` for a look in Blender: per model the near model (left) and the far one (right) in the side 0 paint,
    a row per model, the 3D views in solid shading with the vertex colours shown. With `cam`, a render of the step next to it
    (the same name, .png) from the three-quarter front, with the mask (the west check tint)."""
    sides = tanks.side_colours()

    def place(prefix, turn):
        objs, y = [], 0.0
        for model in models:
            gap = 3.5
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
            y += 8.0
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
    """The unwrapped geometries of `model` near or far."""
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
    for name in NAMES:
        if mf.building_base(name) in models:
            objs = turret_objects(name)
            kit.export(objs, mf.building_glb(name), texcoords=True)
            kit.remove_objects(objs)
    ok = verify([n for n in NAMES if mf.building_base(n) in models])
    if render:
        cam = cam if cam is not None else kit.setup_scene()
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
