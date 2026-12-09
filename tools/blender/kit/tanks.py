"""The three tanks, the same for both sides: a heavy tracked battle tank, a light eight-wheeled
armoured car and a tracked salvage (recovery) tank, in the game's toy-like low-poly style, after the owner's reference sheets
(art/references/tanks/heavy_tracked_sheet.jpg, light_wheeled_sheet.jpg; original models in their
spirit, not replicas of a real vehicle); the salvage tank has no sheet of its own.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/tanks.py

Options after `--` as for props.py: `--no-render` skips the check images, `--only tank_light`
(or a comma list) builds just those kinds. The helpers (geometry, shading, export, the GLB
reader, the check scene) come from props.py, imported as a module. props.py keeps these files
when it cleans assets/models (it does not build them).

Output (assets/models/, only these files are written):
    near + _far: tank_light, tank_heavy, tank_salvage, tank_buggy (the Hare, story 04), tank_artillery (the Scorpion, story 01:
    nodes hull, turret (turntable), gun (the launcher pod, its pitch pivot), muzzle, and leg_fl/fr/rl/rr (children of hull at
    their hinges, folded straight up; deployed each turns LEG_SWING about the length axis, foot out and down onto the ground))
    assets/ui/tank_light.png, tank_heavy.png, tank_salvage.png, tank_buggy.png: 160 px wide pictures for the buy buttons
    (transparent, a three-quarter view, in a neutral steel paint that suits both sides)
Check images go to shots/tanks/: per kind the sheet's six views (`<kind>_view1..6.png`, in the
side 0 paint; `<kind>_view1_side1.png` in the side 1 paint), near and far side by side, and the
game camera on a skirmish of both sides.

Conventions (props.py's): Blender Z-up exported as glTF Y-up, metres, one material, no textures,
attributes POSITION, NORMAL, COLOR_0 and _PART; colours are direction-free (ambient occlusion,
darker undersides and feet), no sun side is baked in. Front is +X (Blender +X is glTF +X), so
heading 0 in the sim is the model as exported; the base is at y = 0 and the hull is centred on
the origin.

Nodes (near and far alike, the same pivots, so the renderer can swap them):
    hull    mesh; hull, tracks or wheels and everything fixed to them; at the origin
    turret  mesh, a child of hull; its origin is on the turret ring (the turret's yaw axis, on
            the deck)
    gun     mesh, a child of turret; its origin is at the mantlet (the elevation axis)
    muzzle  an empty, a child of gun, at the barrel's tip (shells and the flash start there)
Baked occlusion stays on its own side of the turret ring: the hull is shaded alone, turret and
gun together, so nothing the turret casts on the deck stays behind when it turns.

_PART (TANK_PARTS) and the side paint (src/ui/sides.js SIDES, applied by the tank shader in
src/render/tank_view.js, which multiplies the vertex colour by it):
    0 hull, 2 turret, 3 gun   paint: neutral (white times occlusion and grime), times the side's
                              paint colour
    1 tracks and wheels       own colours (rubber, track steel); mud goes there first
    4 fittings                stowage boxes, racks, jerrycans: neutral, times the side's fittings
                              colour (olive for side 0, dark brown for side 1)
    5 metal                   own colours: antennas, the sensor mast, grilles, lamps, hatch rims
    6 flag                    neutral, times the side's accent colour: the base's flag, and on the
                              tanks a band round the turret and a roof plate (readable from the
                              game camera)

Sizes ("length" is the hull with its tracks or wheels; the gun overhangs the nose on top of it):
    light  about 5.6 m long and 3.0 m wide; a short autocannon on a small remote turret
    heavy  about 7.2 m long and 3.7 m wide; the long smooth-bore gun overhangs the nose by about
           1.2 m, so neighbours' guns stay out of each other in 8 m formation slots
The muzzles of light and heavy match src/sim/rules.js muzzleForward and muzzleHeight
(tests/tanks_kit.test.js). The salvage tank has no gun: its `turret` is the crane base, its `gun`
the crane jib and its `muzzle` the hook (above the hull, ahead of the turret ring).

Shape language:
    heavy  low and wide: side skirts in panels over seven road wheels, a sloped glacis, a
           wedge-faced angular turret set mid-hull with a box sight and two hatches, stowage boxes
           round the turret's rear, two whip antennas, a rear engine deck with grilles
    light  tall and boxy on eight big wheels (two pairs, a gap between): a V-shaped lower hull, a
           long sloped nose, a small remote weapon turret with boxes either side and a short
           autocannon, a tall sensor mast, whip antennas, stowage racks along the sides, a rear
           door with jerrycans
    salvage  about 6.2 m long and 3.2 m wide: a tracked recovery chassis, a boxy cab at the front
           with a sloped windscreen, a rear winch drum with a chain coil, a hitch, stowage boxes, and
           a slewing crane (round base with a counterweight) whose lattice jib climbs forward over
           the cab to a sheave, cable and hook; the crane base wears the accent band and roof plate
    artillery  the Scorpion (story 01), about 7.3 m long and 3.2 m wide: a six-wheeled truck, an armoured cab with a
           sloped windscreen, a bed with a turntable carrying the launcher pod (six tube mouths in two rows, a side
           stripe and a top plate in the accent colour), four stabiliser legs folded straight up in housings on the
           bed's sides (leg_* nodes); its `gun` is the pod (pitch pivot at its rear end), its muzzle the tubes' centre

The script is deterministic: fixed seeds, sorted iteration, nothing depends on time; running it
twice gives byte-identical files.
"""

import math
import os
import re
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as kit  # noqa: E402  (helpers; props.py builds only when run as the main script)

Geo, add_hull, add_box, box_at, board = kit.Geo, kit.add_hull, kit.add_box, kit.box_at, kit.board
hexc, lerp, lerp3, mul3, smooth = kit.hexc, kit.lerp, kit.lerp3, kit.mul3, kit.smooth
TAU, UP = kit.TAU, kit.UP

OUT_DIR = kit.OUT_DIR
SHOT_DIR = os.path.join(kit.ROOT, "shots", "tanks")
UI_DIR = os.path.join(kit.ROOT, "assets", "ui")

KINDS = ["tank_light", "tank_heavy", "tank_salvage", "tank_buggy", "tank_artillery"]
NAMES = KINDS + [k + "_far" for k in KINDS]  # exported files, without .glb
LIMITS = (3000, 600)  # triangles, near and far
TANK_PARTS = {"hull": 0, "tracks": 1, "turret": 2, "gun": 3, "fittings": 4, "metal": 5, "flag": 6}
P_HULL, P_TRACK, P_TURRET, P_GUN, P_FIT, P_METAL, P_FLAG = 0, 1, 2, 3, 4, 5, 6
PAINTED = (P_HULL, P_TURRET, P_GUN)

# Palette (sRGB). Paint and fittings are neutral here: the side colour comes at runtime.
NEUTRAL = hexc("#ececec")
GRIME = hexc("#9a958c")  # neutral grime low down (it takes the paint's hue)
TRACK = hexc("#3a3733")
TRACK_MUD = hexc("#5a4a3a")
TYRE = hexc("#2f2d2b")
HUB = hexc("#5a5852")
METAL = hexc("#43474a")
METAL_LIGHT = hexc("#6b6e6c")
GRILLE = hexc("#2c2f31")
LAMP = hexc("#e8e2c8")
REAR_LAMP = hexc("#8a2a22")
GLASS = hexc("#2a3538")


def side_colours():
    """[(paint, fittings, accent)] per side, sRGB, read from src/ui/sides.js (the one source)."""
    text = open(os.path.join(kit.ROOT, "src", "ui", "sides.js"), encoding="utf-8").read()
    rows = re.findall(r"paint: '(#[0-9a-fA-F]{6})', fittings: '(#[0-9a-fA-F]{6})', mark: '#[0-9a-fA-F]{6}', accent: '(#[0-9a-fA-F]{6})'", text)
    if len(rows) != 2:
        raise SystemExit("tanks.py: src/ui/sides.js has no SIDES table of two rows")
    return [tuple(hexc(h) for h in r) for r in rows]


NEUTRAL_SIDE = (hexc("#6f7578"), hexc("#7b7d74"), hexc("#d0d0d0"))  # the buy-button pictures


# ---------------------------------------------------------------------------
# Shaders (direction-free)
# ---------------------------------------------------------------------------


def paint(tone=NEUTRAL, grime=0.25, ao_lo=0.45):
    """Painted plate: the tone, dark in occlusion and on undersides, a little grime low down."""

    def sh(c):
        f = lerp(ao_lo, 1.04, smooth(0.08, 0.6, c.ao))
        if c.fn.z < -0.45:
            f *= 0.72
        col = mul3(tone, f)
        if grime > 0.0:
            col = lerp3(col, mul3(GRIME, f), grime * (1.0 - smooth(0.2, 1.3, c.p.z)))
        return col

    return sh


def metal(tone, ao_lo=0.5):
    def sh(c):
        f = lerp(ao_lo, 1.06, smooth(0.08, 0.6, c.ao))
        if c.fn.z < -0.45:
            f *= 0.8
        return mul3(tone, f)

    return sh


def track_shader(c):
    col = lerp3(TRACK_MUD, TRACK, smooth(0.1, 0.8, c.p.z))
    return mul3(col, lerp(0.55, 1.0, smooth(0.08, 0.6, c.ao)))


def wheel_shader(tone):
    """Wheels and tyres: mud caked on the lower half."""

    def sh(c):
        col = lerp3(TRACK_MUD, tone, smooth(0.15, 0.8, c.p.z))
        return mul3(col, lerp(0.55, 1.04, smooth(0.08, 0.6, c.ao)))

    return sh


def glow(tone):
    def sh(c):
        return mul3(tone, lerp(0.85, 1.0, c.ao))

    return sh


# ---------------------------------------------------------------------------
# Shape helpers
# ---------------------------------------------------------------------------


def basis(t):
    t = Vector(t).normalized()
    ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
    u = t.cross(ref).normalized()
    v = u.cross(t).normalized()
    return t, u, v


def ring(centre, axis, r, n, phase=0.0):
    _, u, v = basis(axis)
    c = Vector(centre)
    return [c + u * (math.cos(phase + TAU * i / n) * r) + v * (math.sin(phase + TAU * i / n) * r) for i in range(n)]


def cyl(geo, a, b, ra, rb, n, part, shader, nmode="flat", phase=0.0):
    """A closed cylinder or cone from a to b (convex)."""
    a, b = Vector(a), Vector(b)
    return add_hull(geo, ring(a, b - a, ra, n, phase) + ring(b, b - a, rb, n, phase), part, shader, nmode)


def strip(geo, rows, part, shader, centre, close=False, nmode="flat"):
    """Quads between consecutive point rows, faced away from `centre` (a point or a function of
    the quad's midpoint)."""
    for r in range(len(rows) - 1):
        a_row, b_row = rows[r], rows[r + 1]
        m = len(a_row) if close else len(a_row) - 1
        for i in range(m):
            j = (i + 1) % len(a_row)
            q = [a_row[i], a_row[j], b_row[j], b_row[i]]
            ids = [geo.vert(p, part) for p in q]
            mid = sum(q, Vector((0, 0, 0))) / 4
            c = centre(mid) if callable(centre) else Vector(centre)
            geo.tri(ids[0], ids[1], ids[2], shader, nmode, outward=mid - c)
            geo.tri(ids[0], ids[2], ids[3], shader, nmode, outward=mid - c)


def tube(g, x_r, y, z, n, part, shader, nmode="round"):
    """A closed tube along +X through (y, z): rings at (x, r) in order, capped at both ends."""
    rings = [[Vector((x, y + math.cos(TAU * i / n) * r, z + math.sin(TAU * i / n) * r)) for i in range(n)] for x, r in x_r]
    strip(g, rings, part, shader, lambda m: Vector((m.x, y, z)), close=True, nmode=nmode)
    for ring_pts, sgn in ((rings[0], -1.0), (rings[-1], 1.0)):
        c = sum(ring_pts, Vector((0, 0, 0))) / n
        ci = g.vert(c, part)
        ids = [g.vert(p, part) for p in ring_pts]
        for i in range(n):
            g.tri(ci, ids[i], ids[(i + 1) % n], shader, "flat", outward=Vector((sgn, 0, 0)))


def prism_xz(geo, profile, y0, y1, part, shader, nmode="flat"):
    """A convex profile in the x-z plane extruded from y0 to y1."""
    return add_hull(geo, [Vector((x, y0, z)) for x, z in profile] + [Vector((x, y1, z)) for x, z in profile], part, shader, nmode)


def mirrored(pts):
    """Points given for +y, with their mirror images at -y."""
    out = []
    for x, y, z in pts:
        out.append(Vector((x, y, z)))
        out.append(Vector((x, -y, z)))
    return out


def wheel(geo, x, y, z, r, w, side, n, tone, hub=True):
    """A wheel on an axle along y at (x, y, z), `w` wide, its outer face at y + side * w / 2."""
    y_in, y_out = y - side * w / 2, y + side * w / 2
    cyl(geo, (x, y_in, z), (x, y_out, z), r, r * 0.93, n, P_TRACK, wheel_shader(tone), "round", phase=TAU / (2 * n))
    if hub:
        cyl(geo, (x, y_out - side * 0.01, z), (x, y_out + side * 0.035, z), r * 0.45, r * 0.4, 6, P_TRACK, wheel_shader(HUB))


def whip(geo, x, y, z0, h):
    """A whip antenna: a base block and a thin mast."""
    box_at(geo, (x, y, z0 + 0.06), (0.12, 0.12, 0.12), P_METAL, metal(METAL))
    box_at(geo, (x, y, z0 + 0.12 + h / 2), (0.035, 0.035, h), P_METAL, metal(METAL))


# ---------------------------------------------------------------------------
# Specs (near and far share them: the same box and pivots)
# ---------------------------------------------------------------------------

SPECS = {
    "tank_heavy": {
        "length": 7.2, "width": 3.7, "deck": 1.42,
        "turret_x": -0.35, "turret_h": 0.8, "gun_x": 1.55, "gun_z": 0.4, "barrel": 3.6,
        "antenna": 1.55,
    },
    "tank_light": {
        "length": 5.6, "width": 3.0, "deck": 1.95,
        "turret_x": 0.25, "turret_h": 0.42, "gun_x": 0.42, "gun_z": 0.3, "barrel": 2.35,
        "antenna": 1.45, "mast": 1.45,
    },
    # the recon buggy "Hare" (story 04): the gun ring stands on the roll cage, the muzzle at (0.4, 2.1) as RULES.buggy says
    "tank_buggy": {
        "length": 3.6, "width": 2.0, "deck": 1.75,
        "turret_x": -0.45, "turret_h": 0.55, "gun_x": 0.2, "gun_z": 0.35, "barrel": 0.65,
        "antenna": 1.2,
    },
    # the rocket launcher "Scorpion" (story 01): `gun` is the launcher pod, pitching about its rear end on the turntable; packed
    # the sim turns the turret to face back (heading + PI) so the pod lies along the bed; the muzzle is the tube mouths' centre
    "tank_artillery": {
        "length": 7.0, "width": 3.0, "deck": 1.35,
        "turret_x": -1.4, "turret_h": 0.22, "gun_x": -1.0, "gun_z": 0.42, "barrel": 2.76, "rise": 0.2,
    },
    # the crane: the jib's hook (the muzzle) hangs `rise` above the mantlet, `barrel` ahead of it
    "tank_salvage": {
        "length": 6.2, "width": 3.2, "deck": 1.3,
        "turret_x": -1.25, "turret_h": 0.9, "gun_x": 0.3, "gun_z": 0.55, "barrel": 2.95, "rise": 1.35, "jib_up": 1.0,
    },
}


def pivots(s):
    """(turret ring, gun mantlet, muzzle) in model space (Blender axes)."""
    ring_p = Vector((s["turret_x"], 0.0, s["deck"]))
    gun_p = ring_p + Vector((s["gun_x"], 0.0, s["gun_z"]))
    tip = gun_p + Vector((s["barrel"], 0.0, s.get("rise", 0.0)))
    return ring_p, gun_p, tip


# ---------------------------------------------------------------------------
# Heavy: a tracked battle tank
# ---------------------------------------------------------------------------


def heavy_hull(s, far):
    g = Geo()
    L, hw, deck = s["length"] / 2, s["width"] / 2, s["deck"]
    pt = paint()
    # tracks: a raised front idler, a sloped rear, the run on the ground
    tw, y_out = 0.62, hw - 0.08
    prof = [(-L + 0.06, 0.6), (-L + 0.32, 0.86), (L - 0.3, 0.86), (L, 0.64), (L - 0.55, 0.0), (-L + 0.5, 0.0)]
    for side in (1, -1):
        prism_xz(g, prof, side * y_out, side * (y_out - tw), P_TRACK, track_shader)
    if not far:
        # seven road wheels showing under the skirts, and the drive sprocket at the back
        for side in (1, -1):
            for i in range(7):
                x = -L + 0.85 + (2 * L - 1.75) * i / 6
                wheel(g, x, side * (y_out - tw / 2 + 0.06), 0.38, 0.36, tw * 0.8, side, 10, HUB, hub=True)
            wheel(g, -L + 0.4, side * (y_out - tw / 2), 0.58, 0.3, tw * 0.9, side, 8, METAL, hub=False)
    # the hull: a low wide body over the tracks; lower nose plate, sloped glacis, flat deck,
    # rear plate leaning in
    body = mirrored([
        (L - 0.5, 1.02, 0.34), (-L + 0.35, 1.02, 0.36),
        (L - 0.02, 1.08, 0.86), (L - 0.12, hw - 0.12, 0.92),
        (L - 1.45, hw - 0.12, deck), (-L + 0.14, hw - 0.12, deck),
        (-L, hw - 0.12, 0.98), (-L + 0.05, 1.02, 0.62),
    ])
    add_hull(g, body, P_HULL, pt)
    # side skirts in panels over the tracks, the front panel cut back at the bottom
    z_lo, z_hi, th = 0.5, 1.14, 0.07
    x0, x1 = -L + 0.08, L - 0.2
    n = 1 if far else 7
    for side in (1, -1):
        for i in range(n):
            xa = lerp(x0, x1, i / n) + (0.0 if i == 0 else 0.025)
            xb = lerp(x0, x1, (i + 1) / n) - (0.0 if i == n - 1 else 0.025)
            cut = 0.32 if i == n - 1 else 0.0
            yo, yi = side * hw, side * (hw - th)
            bot = [Vector((xa, yi, z_lo)), Vector((xb - cut, yi, z_lo)), Vector((xb - cut, yo, z_lo)), Vector((xa, yo, z_lo))]
            top = [Vector((xa, yi, z_hi)), Vector((xb, yi, z_hi)), Vector((xb, yo, z_hi)), Vector((xa, yo, z_hi))]
            if side < 0:
                bot, top = bot[::-1], top[::-1]
            add_box(g, bot + top, P_HULL, pt)
    # the fenders: a plate over each track between skirt and hull
    for side in (1, -1):
        box_at(g, (0.0 - 0.06, side * (hw - 0.1), z_hi + 0.025), (2 * L - 0.32, 0.2, 0.05), P_HULL, pt)
    # the engine deck behind the turret: two grilles
    gx = -L + 0.85
    for side in (1, -1):
        box_at(g, (gx, side * 0.62, deck + 0.02), (1.1, 0.9, 0.05), P_METAL, metal(GRILLE))
    if far:
        return g
    for side in (1, -1):
        for k in range(5):
            board(g, (gx - 0.45 + k * 0.22, side * 0.2, deck + 0.06), (gx - 0.45 + k * 0.22, side * 1.04, deck + 0.06), 0.06, 0.04, UP,
                  P_METAL, metal(METAL))
    # rear: lamps and a towing bar; front: lamp guards and lamps on the glacis corners
    for side in (1, -1):
        box_at(g, (-L - 0.02, side * (hw - 0.4), 0.88), (0.06, 0.2, 0.12), P_METAL, glow(REAR_LAMP))
        box_at(g, (L - 0.3, side * (hw - 0.35), 0.98), (0.18, 0.2, 0.14), P_METAL, glow(LAMP))
        box_at(g, (L - 0.22, side * (hw - 0.35), 1.02), (0.06, 0.28, 0.2), P_METAL, metal(METAL))
    box_at(g, (-L - 0.06, 0.0, 0.62), (0.1, 1.1, 0.12), P_METAL, metal(METAL))
    # a driver's hatch at the glacis top, a little to the right
    cyl(g, (L - 1.62, -0.45, deck - 0.02), (L - 1.62, -0.45, deck + 0.07), 0.3, 0.28, 10, P_HULL, pt)
    # tool boxes on the fenders at the back
    for side in (1, -1):
        box_at(g, (-L + 0.6, side * (hw - 0.3), z_hi + 0.17), (0.9, 0.36, 0.28), P_FIT, paint(grime=0.0))
    return g


def heavy_turret(s, far, ring_p):
    g = Geo()
    tx, deck, h = ring_p.x, s["deck"], s["turret_h"]
    pt = paint(grime=0.0, ao_lo=0.5)
    z0, z1 = deck + 0.02, deck + h
    # a wedge-faced angular turret: arrow-shaped from above, the cheeks raked back, sides leaning
    # in a little, a bustle at the back
    base = [(1.98, 0.4), (1.02, 1.3), (-1.5, 1.32), (-1.92, 1.1)]
    top = [(1.5, 0.36), (0.78, 1.16), (-1.45, 1.2), (-1.82, 1.0)]
    pts = [Vector((tx + x, sy * y, z0)) for x, y in base for sy in (1, -1)]
    pts += [Vector((tx + x, sy * y, z1)) for x, y in top for sy in (1, -1)]
    add_hull(g, pts, P_TURRET, pt)
    _, gun_p, _ = pivots(s)
    # the mantlet: a block between the wedge's faces, round the gun's root
    box_at(g, (gun_p.x + 0.12, 0.0, gun_p.z), (0.5, 0.62, 0.5), P_TURRET, pt)
    # stowage round the back: a row of boxes across the bustle, long boxes on the rear sides
    fit = paint(grime=0.0, ao_lo=0.5)
    bx = tx - 2.02
    box_at(g, (bx, 0.0, z0 + 0.34), (0.3, 1.9, 0.56), P_FIT, fit)
    for side in (1, -1):
        box_at(g, (tx - 1.15, side * 1.38, z0 + 0.4), (1.0, 0.22, 0.42), P_FIT, fit)
    # two whip antennas at the back corners (kept on the far model: they set its height)
    for side in (1, -1):
        whip(g, tx - 1.55, side * 0.95, z1, s["antenna"])
    # the side's accent: a roof plate for the high camera (kept on the far model), and a band
    # round the wedge (a slice of it, grown 3 per cent)
    ac = paint(grime=0.0, ao_lo=0.7)
    box_at(g, (tx + 0.1, 0.0, z1 + 0.025), (1.5, 1.7, 0.05), P_FLAG, ac)
    if far:
        return g
    ring = []
    for f in (0.35, 0.72):
        ring += [Vector((tx + (xb + (xt - xb) * f) * 1.03, sy * (yb + (yt - yb) * f) * 1.03, z0 + (z1 - z0) * f))
                 for (xb, yb), (xt, yt) in zip(base, top) for sy in (1, -1)]
    add_hull(g, ring, P_FLAG, ac)
    # the box sight at the front left, two round hatches, a vent
    box_at(g, (tx + 0.55, 0.7, z1 + 0.2), (0.48, 0.36, 0.4), P_TURRET, pt)
    box_at(g, (tx + 0.8, 0.7, z1 + 0.24), (0.02, 0.28, 0.18), P_METAL, glow(GLASS))
    for y in (0.48, -0.48):
        cyl(g, (tx - 0.3, y, z1 - 0.02), (tx - 0.3, y, z1 + 0.1), 0.33, 0.31, 12, P_TURRET, pt, "round")
        cyl(g, (tx - 0.3, y, z1 + 0.1), (tx - 0.3, y, z1 + 0.14), 0.24, 0.2, 10, P_METAL, metal(METAL_LIGHT), "round")
    box_at(g, (tx - 1.15, 0.0, z1 + 0.05), (0.32, 0.32, 0.1), P_METAL, metal(GRILLE))
    # straps across the bustle boxes and a smoke launcher bank on each cheek
    for y in (-0.55, 0.0, 0.55):
        box_at(g, (bx - 0.155, y, z0 + 0.34), (0.02, 0.07, 0.58), P_METAL, metal(METAL))
    for side in (1, -1):
        for k in range(3):
            cyl(g, (tx + 0.55 - k * 0.16, side * 1.2, z1 - 0.12), (tx + 0.7 - k * 0.16, side * 1.32, z1 + 0.02), 0.06, 0.06, 6, P_METAL,
                metal(METAL))
    return g


def heavy_gun(s, far, gun_p):
    g = Geo()
    n = 6 if far else 12
    pt = paint(grime=0.0, ao_lo=0.55)
    y, z = 0.0, gun_p.z
    x0 = gun_p.x - 0.05
    tip = gun_p.x + s["barrel"]
    if far:
        tube(g, [(x0, 0.2), (x0 + 0.6, 0.17), (x0 + 0.62, 0.12), (tip, 0.11)], y, z, n, P_GUN, pt)
        return g
    fume = x0 + (tip - x0) * 0.52
    tube(g, [(x0, 0.21), (x0 + 0.6, 0.18), (x0 + 0.62, 0.125), (fume - 0.25, 0.12), (fume - 0.18, 0.165), (fume + 0.2, 0.165),
             (fume + 0.26, 0.115), (tip - 0.2, 0.11), (tip - 0.18, 0.13), (tip, 0.13)], y, z, n, P_GUN, pt)
    return g


# ---------------------------------------------------------------------------
# Light: an eight-wheeled armoured car
# ---------------------------------------------------------------------------

LIGHT_WHEELS_X = (-1.82, -0.78, 0.62, 1.66)


def light_hull(s, far):
    g = Geo()
    L, hw, deck = s["length"] / 2, s["width"] / 2, s["deck"]
    pt = paint()
    r, tw = 0.52, 0.36
    yc = hw - tw / 2
    for side in (1, -1):
        for x in LIGHT_WHEELS_X:
            wheel(g, x, side * yc, r, r, tw, side, 6 if far else 12, TYRE, hub=not far)
    # the lower hull: a V between the wheels, a sloped lower nose plate
    add_hull(g, mirrored([
        (L - 0.85, 0.62, 0.46), (-L + 0.3, 0.62, 0.48),
        (L - 0.08, 1.06, 1.12), (-L + 0.02, 1.06, 1.12), (-L + 0.06, 0.9, 0.72),
    ]), P_HULL, pt)
    # the upper hull: overhanging the wheels, vertical sides, a long sloped glacis running down
    # into the nose
    wu = hw - 0.14
    add_hull(g, mirrored([
        (L, wu - 0.12, 1.12), (-L, wu, 1.1),
        (L - 0.02, wu - 0.14, 1.32), (L - 1.3, wu - 0.04, deck), (-L + 0.06, wu - 0.04, deck), (-L, wu, deck - 0.12),
    ]), P_HULL, pt)
    fit = paint(grime=0.0, ao_lo=0.5)
    # stowage racks along both sides behind the turret, and boxes on the rear corners
    for side in (1, -1):
        box_at(g, (-L + 1.25, side * (wu + 0.07), 1.55), (2.1, 0.14, 0.48), P_FIT, fit)
        box_at(g, (-L - 0.09, side * (wu - 0.25), 1.45), (0.18, 0.42, 0.55), P_FIT, fit)
    # the sensor mast on the hull behind the turret, left; whip antennas at the back
    mx, my = s["turret_x"] - 0.95, 0.78
    box_at(g, (mx, my, deck + 0.05), (0.3, 0.3, 0.1), P_METAL, metal(METAL))
    box_at(g, (mx, my, deck + 0.1 + s["mast"] / 2), (0.1, 0.1, s["mast"]), P_METAL, metal(METAL_LIGHT))
    box_at(g, (mx, my, deck + 0.1 + s["mast"] + 0.15), (0.32, 0.32, 0.3), P_METAL, metal(METAL_LIGHT))
    for side in (1, -1):
        whip(g, -L + 0.35, side * (wu - 0.2), deck, s["antenna"])
    if far:
        return g
    # the rear door, hatches on the deck, lamps, a rack rail
    box_at(g, (-L - 0.015, 0.0, 1.5), (0.04, 1.1, 0.72), P_HULL, pt)
    box_at(g, (-L - 0.045, 0.3, 1.48), (0.04, 0.08, 0.06), P_METAL, metal(METAL))
    for x, y in ((-L + 0.9, 0.55), (-L + 0.9, -0.55), (L - 1.6, -0.6)):
        box_at(g, (x, y, deck + 0.03), (0.62, 0.55, 0.07), P_HULL, pt)
    for side in (1, -1):
        box_at(g, (L - 0.12, side * (wu - 0.3), 1.27), (0.1, 0.18, 0.14), P_METAL, glow(LAMP))
        box_at(g, (-L - 0.03, side * (wu - 0.05), 1.75), (0.05, 0.12, 0.12), P_METAL, glow(REAR_LAMP))
        board(g, (-L + 0.25, side * (wu + 0.16), 1.82), (-L + 2.25, side * (wu + 0.16), 1.82), 0.04, 0.04, UP, P_METAL, metal(METAL))
        # straps over the rack boxes
        for k in range(4):
            x = -L + 0.45 + k * 0.55
            box_at(g, (x, side * (wu + 0.145), 1.55), (0.05, 0.02, 0.5), P_METAL, metal(METAL))
        # a jerrycan on each side of the nose
        box_at(g, (L - 1.0, side * (wu + 0.05), 1.42), (0.34, 0.12, 0.42), P_FIT, fit)
    # the driver's vision blocks at the top of the glacis
    for y in (0.35, 0.0, -0.35):
        box_at(g, (L - 1.25, y, deck + 0.04), (0.08, 0.22, 0.1), P_METAL, glow(GLASS))
    return g


def light_turret(s, far, ring_p):
    g = Geo()
    tx, deck, h = ring_p.x, s["deck"], s["turret_h"]
    pt = paint(grime=0.0, ao_lo=0.5)
    fit = paint(grime=0.0, ao_lo=0.5)
    n = 8 if far else 14
    cyl(g, (tx, 0, deck), (tx, 0, deck + 0.12), 0.62, 0.6, n, P_TURRET, pt)
    z0, z1 = deck + 0.12, deck + h
    # the remote weapon station: a small box with a raked front, boxes either side
    add_hull(g, mirrored([(tx + 0.45, 0.22, z0), (tx - 0.5, 0.36, z0), (tx + 0.25, 0.22, z1 + 0.04), (tx - 0.45, 0.32, z1 + 0.04)]),
             P_TURRET, pt)
    for side in (1, -1):
        box_at(g, (tx - 0.05, side * 0.52, (z0 + z1) / 2 + 0.04), (0.78, 0.3, 0.46), P_FIT, fit)
    # the side's accent: a collar round the turret ring and a plate on each box's lid
    ac = paint(grime=0.0, ao_lo=0.7)
    for side in (1, -1):
        box_at(g, (tx - 0.05, side * 0.52, z1 + 0.135), (0.76, 0.28, 0.03), P_FLAG, ac)
    box_at(g, (tx - 0.27, 0.0, z1 + 0.06), (0.42, 0.56, 0.03), P_FLAG, ac)
    if far:
        return g
    cyl(g, (tx, 0, deck + 0.03), (tx, 0, deck + 0.1), 0.65, 0.65, n, P_FLAG, ac)
    # the sight on top, a lid line on each box
    box_at(g, (tx + 0.05, 0.0, z1 + 0.14), (0.3, 0.22, 0.2), P_TURRET, pt)
    box_at(g, (tx + 0.205, 0.0, z1 + 0.15), (0.015, 0.16, 0.12), P_METAL, glow(GLASS))
    for side in (1, -1):
        box_at(g, (tx - 0.05, side * 0.52, z1 + 0.06), (0.8, 0.32, 0.03), P_METAL, metal(METAL))
    return g


def light_gun(s, far, gun_p):
    g = Geo()
    n = 6 if far else 10
    pt = paint(grime=0.0, ao_lo=0.55)
    y, z = 0.0, gun_p.z
    x0 = gun_p.x - 0.1
    tip = gun_p.x + s["barrel"]
    if far:
        tube(g, [(x0, 0.1), (x0 + 0.4, 0.1), (x0 + 0.42, 0.06), (tip, 0.06)], y, z, n, P_GUN, pt)
        return g
    tube(g, [(x0, 0.11), (x0 + 0.42, 0.1), (x0 + 0.44, 0.055), (tip - 0.2, 0.05), (tip - 0.18, 0.075), (tip, 0.075)], y, z, n, P_GUN,
         pt)
    return g


# ---------------------------------------------------------------------------
# Buggy: a small open four-wheeled recon car with a roll cage and a pintle-mounted light machine gun
# ---------------------------------------------------------------------------


def buggy_hull(s, far):
    g = Geo()
    L, hw, deck = s["length"] / 2, s["width"] / 2, s["deck"]
    pt = paint()
    fit = paint(grime=0.0, ao_lo=0.5)
    r, tw = 0.46, 0.4
    yc = hw - tw / 2
    for side in (1, -1):
        for x in (-1.15, 1.15):
            wheel(g, x, side * yc, r, r, tw, side, 5 if far else 12, TYRE, hub=not far)
    # the chassis, a sloped bonnet and a tail
    add_hull(g, mirrored([(L - 0.2, 0.55, 0.4), (-L + 0.1, 0.55, 0.4), (L - 0.2, 0.55, 0.8), (-L + 0.1, 0.55, 0.85)]), P_HULL, pt)
    add_hull(g, mirrored([(L, 0.5, 0.5), (0.5, 0.58, 0.55), (L - 0.12, 0.5, 0.95), (0.5, 0.58, 1.08)]), P_HULL, pt)
    # two seats (not on the far model)
    for side in (1, -1) if not far else ():
        box_at(g, (-0.25, side * 0.33, 0.98), (0.5, 0.42, 0.16), P_HULL, pt)
        box_at(g, (-0.5, side * 0.33, 1.2), (0.12, 0.42, 0.45), P_HULL, pt)
    # the roll cage: four posts, rails along the sides, cross bars (the gun ring stands on the middle one)
    for x in (0.55, -1.0):
        for side in (1, -1):
            box_at(g, (x, side * 0.62, 1.3), (0.07, 0.07, 0.9), P_FIT, fit)
    for side in (1, -1):
        box_at(g, (-0.225, side * 0.62, 1.7), (1.62, 0.07, 0.07), P_FIT, fit)
    for x in (0.55, -0.45, -1.0):
        box_at(g, (x, 0.0, 1.7), (0.07, 1.24, 0.07), P_FIT, fit)
    # a rack at the tail, the whip antenna with its pennant
    box_at(g, (-L + 0.15, 0.0, 1.0), (0.5, 1.0, 0.25), P_FIT, fit)
    whip(g, -L + 0.1, 0.62, 0.95, s["antenna"])
    box_at(g, (-L + 0.1 - 0.17, 0.62, 0.95 + 0.12 + s["antenna"] - 0.1), (0.34, 0.02, 0.2), P_FLAG, paint(grime=0.0, ao_lo=0.7))
    if far:
        return g
    for side in (1, -1):
        box_at(g, (L - 0.04, side * 0.38, 0.82), (0.08, 0.2, 0.16), P_METAL, glow(LAMP))
        box_at(g, (-L - 0.01, side * 0.4, 0.82), (0.04, 0.14, 0.1), P_METAL, glow(REAR_LAMP))
        box_at(g, (-L + 0.5, side * 0.45, 1.19), (0.3, 0.2, 0.3), P_FIT, fit)
    box_at(g, (0.4, 0.0, 1.12), (0.5, 0.06, 0.3), P_METAL, glow(GLASS))  # a windscreen frame
    return g


def buggy_turret(s, far, ring_p):
    """The gun ring: a low drum on the cage, a shield plate in front of the gun, an ammunition box."""
    g = Geo()
    tx, deck = ring_p.x, s["deck"]
    pt = paint(grime=0.0, ao_lo=0.5)
    fit = paint(grime=0.0, ao_lo=0.5)
    ac = paint(grime=0.0, ao_lo=0.7)
    n = 8 if far else 12
    cyl(g, (tx, 0, deck), (tx, 0, deck + 0.14), 0.3, 0.28, n, P_TURRET, pt)
    box_at(g, (tx + 0.34, 0.0, deck + 0.38), (0.05, 0.52, 0.42), P_TURRET, pt)
    box_at(g, (tx - 0.12, 0.28, deck + 0.24), (0.26, 0.16, 0.2), P_FIT, fit)
    box_at(g, (tx - 0.1, 0.0, deck + 0.145), (0.3, 0.3, 0.03), P_FLAG, ac)
    if far:
        return g
    cyl(g, (tx, 0, deck + 0.02), (tx, 0, deck + 0.1), 0.32, 0.32, n, P_FLAG, ac)
    return g


def buggy_gun(s, far, gun_p):
    g = Geo()
    n = 6 if far else 8
    pt = paint(grime=0.0, ao_lo=0.55)
    z = gun_p.z
    x0 = gun_p.x - 0.2
    tip = gun_p.x + s["barrel"]
    tube(g, [(x0, 0.07), (x0 + 0.4, 0.07), (x0 + 0.42, 0.04), (tip, 0.04)], 0.0, z, n, P_GUN, pt)
    if not far:
        box_at(g, (gun_p.x - 0.1, 0.0, z - 0.1), (0.14, 0.06, 0.2), P_METAL, metal(METAL))  # the pintle
    return g


# ---------------------------------------------------------------------------
# Artillery: the "Scorpion" (story 01), a six-wheeled rocket launcher truck: an armoured cab in front, a launcher pod
# with six tube mouths on a turntable on the bed, four stabiliser legs folded up along the sides by the wheels
# ---------------------------------------------------------------------------

# The legs (story 01): each a strut on a hinge at the bed's side (pivot LEG_PIVOT_Z above the ground), folded straight up against
# a housing; deployed it swings out and down about the hull's length axis by LEG_SWING rad so its foot pad rests on the ground.
ARTY_LEGS = {"leg_fl": (0.62, 1), "leg_fr": (0.62, -1), "leg_rl": (-3.12, 1), "leg_rr": (-3.12, -1)}  # name: (x, side)
LEG_PIVOT_Z, LEG_LEN, LEG_Y = 1.0, 1.18, 1.43
LEG_SWING = math.pi - math.acos(LEG_PIVOT_Z / LEG_LEN)  # the foot (LEG_LEN from the pivot) on the ground: printed by verify
ARTY_LAUNCH_PITCH = 0.7  # rad the pod rises to fire (src/render/artillery_pose.js LAUNCH_PITCH): the deployed check view


def deploy_pose(objs, yaw_back=True):
    """Poses a placed Scorpion (make_tank's objects) as deployed: legs out, the pod turned back and raised (check images)."""
    for o in objs:
        if o.name.endswith(("leg_fl", "leg_rl")):
            o.rotation_euler = (-LEG_SWING, 0.0, 0.0)
        elif o.name.endswith(("leg_fr", "leg_rr")):
            o.rotation_euler = (LEG_SWING, 0.0, 0.0)
        elif o.name.endswith("turret") and yaw_back:
            o.rotation_euler = (0.0, 0.0, math.pi * 0.85)
        elif o.name.endswith("gun"):
            o.rotation_euler = (0.0, -ARTY_LAUNCH_PITCH, 0.0)
    bpy.context.view_layer.update()


def arty_hull(s, far):
    g = Geo()
    L, hw, deck = s["length"] / 2, s["width"] / 2, s["deck"]
    pt = paint()
    fit = paint(grime=0.0, ao_lo=0.5)
    r, tw = 0.55, 0.46
    yc = hw - tw / 2
    for side in (1, -1):
        for x in (2.3, -0.95, -2.25):
            wheel(g, x, side * yc, r, r, tw, side, 6 if far else 12, TYRE, hub=not far)
    # the chassis rails and the bed (a flat deck with low side boards; the turntable stands on it)
    box_at(g, (0.0, 0.0, 0.72), (2 * L - 0.3, 1.5, 0.36), P_HULL, pt)
    box_at(g, (-1.05, 0.0, deck - 0.2), (2 * L - 2.25, 2 * hw - 0.2, 0.4), P_HULL, pt)
    # mudguards over the wheels (hidden on the far model: the bed's side reads the same)
    for side in (1, -1):
        for x0, x1 in ((1.75, 2.85), (-2.85, -0.4)):
            add_hull(g, [Vector((x, side * y, z)) for x in (x0, x1) for y in (hw - 0.47, hw) for z in (1.08, 1.16)], P_HULL, pt)
    # the cab: vertical sides, a sloped armoured windscreen, a flat roof, a heavy bumper
    cab = [(1.55, hw - 0.12, 0.9), (L - 0.05, hw - 0.12, 0.9), (1.55, hw - 0.12, 2.55), (L - 0.6, hw - 0.18, 2.55), (L, hw - 0.18, 1.7)]
    add_hull(g, mirrored(cab), P_HULL, pt)
    box_at(g, (L - 0.02, 0.0, 0.78), (0.3, 2 * hw - 0.3, 0.3), P_METAL, metal(METAL))
    # the side's accent: a roof plate on the cab (kept on the far model, read from the game camera)
    ac = paint(grime=0.0, ao_lo=0.7)
    box_at(g, (2.3, 0.0, 2.565), (0.9, 1.6, 0.04), P_FLAG, ac)
    # the leg housings: a box on the bed's side behind each folded leg
    for x, side in ARTY_LEGS.values():
        box_at(g, (x, side * (hw - 0.12), 1.45), (0.46, 0.22, 0.95), P_FIT, fit)
    # a rack of crates behind the cab
    box_at(g, (1.25, 0.0, deck + 0.25), (0.45, 2 * hw - 0.5, 0.5), P_FIT, fit)
    whip(g, 1.7, 0.95, 2.55, 1.3)
    dz = 0.6 / 0.85  # the windscreen (kept on the far model: the cab reads as a cab)
    glass = [(L - dz * (z - 1.7) + o, hw - 0.3, z) for z, o in ((1.82, 0.03), (1.82, -0.03), (2.42, 0.03), (2.42, -0.03))]
    add_hull(g, mirrored(glass), P_METAL, glow(GLASS))
    if far:
        return g
    # windows, lamps, grille, mirrors, steps, an exhaust stack, rear lamps and a tow hitch
    for side in (1, -1):
        box_at(g, (2.55, side * (hw - 0.105), 2.05), (0.7, 0.03, 0.45), P_METAL, glow(GLASS))
        box_at(g, (L + 0.01, side * (hw - 0.4), 1.18), (0.06, 0.32, 0.18), P_METAL, glow(LAMP))
        box_at(g, (L - 0.45, side * (hw + 0.05), 2.1), (0.08, 0.1, 0.3), P_METAL, metal(METAL))
        box_at(g, (1.95, side * (hw - 0.05), 0.75), (0.5, 0.2, 0.08), P_METAL, metal(METAL_LIGHT))
        box_at(g, (-L - 0.02, side * (hw - 0.3), 1.0), (0.05, 0.22, 0.14), P_METAL, glow(REAR_LAMP))
        box_at(g, (0.15, side * (hw - 0.1), 1.25), (0.9, 0.16, 0.35), P_FIT, fit)  # a stowage box between the axles
    for k in range(4):
        box_at(g, (L + 0.02, 0.0, 1.0 + 0.1 * k), (0.04, 1.1, 0.05), P_METAL, metal(GRILLE))
    cyl(g, (1.4, -0.95, 1.2), (1.4, -0.95, 2.75), 0.09, 0.08, 6, P_METAL, metal(METAL))
    box_at(g, (-L - 0.05, 0.0, 0.7), (0.2, 0.6, 0.16), P_METAL, metal(METAL))
    return g


def arty_turntable(s, far, ring_p):
    """The turntable: a low ring on the bed and a cradle with two trunnion cheeks either side of the pod's pivot."""
    g = Geo()
    tx, deck = ring_p.x, s["deck"]
    pt = paint(grime=0.0, ao_lo=0.5)
    _, gun_p, _ = pivots(s)
    n = 8 if far else 14
    cyl(g, (tx, 0, deck), (tx, 0, deck + 0.22), 0.95, 0.92, n, P_TURRET, pt)
    for side in (1, -1):
        box_at(g, (gun_p.x + 0.15, side * 0.86, deck + 0.3), (0.7, 0.14, 0.55), P_TURRET, pt)
    ac = paint(grime=0.0, ao_lo=0.7)
    if far:
        return g
    cyl(g, (tx, 0, deck + 0.05), (tx, 0, deck + 0.14), 0.97, 0.97, n, P_FLAG, ac)
    # the elevation ram: a cylinder from the ring forward to the pod's underside
    cyl(g, (tx + 0.4, 0.0, deck + 0.2), (tx + 0.65, 0.0, deck + 0.38), 0.09, 0.09, 6, P_METAL, metal(METAL_LIGHT))
    return g


def arty_pod(s, far, gun_p):
    """The launcher pod: a box from the pivot along +X (the turret's frame) with six tube mouths in its +X face (two rows of
    three), a side stripe, lifting lugs; the muzzle (the tubes' centre) is in the middle of that face."""
    g = Geo()
    pt = paint(grime=0.1, ao_lo=0.5)
    ln, w, h0, h1 = s["barrel"] - 0.06, 1.5, -0.32, 0.72  # the tube rings stand 0.06 proud of the front face: the muzzle is at their tips
    x0 = gun_p.x - 0.04
    box_at(g, (x0 + ln / 2, 0.0, gun_p.z + (h0 + h1) / 2), (ln, w, h1 - h0), P_GUN, pt)
    ac = paint(grime=0.0, ao_lo=0.7)
    for side in (1, -1):
        box_at(g, (x0 + ln * 0.55, side * (w / 2 + 0.01), gun_p.z + 0.33), (ln * 0.7, 0.03, 0.18), P_FLAG, ac)
    box_at(g, (x0 + ln * 0.5, 0.0, gun_p.z + h1 + 0.015), (ln * 0.5, 0.7, 0.03), P_FLAG, ac)  # a top plate for the camera
    if far:  # the tube face, a dark plate standing as proud as the near model's rings (the muzzle is at it)
        box_at(g, (x0 + ln + 0.05, 0.0, gun_p.z + s["rise"]), (0.1, 1.3, 0.7), P_METAL, glow(GRILLE))
        return g
    # the six tube mouths: dark rings a little proud of the front face, a metal frame round them
    mz = gun_p.z + s["rise"]
    for row in (-1, 1):
        for col in (-1, 0, 1):
            y, z = col * 0.45, mz + row * 0.24
            cyl(g, (x0 + ln - 0.02, y, z), (x0 + ln + 0.09, y, z), 0.17, 0.17, 8, P_METAL, metal(METAL_LIGHT), "round")
            cyl(g, (x0 + ln + 0.09, y, z), (x0 + ln + 0.1, y, z), 0.12, 0.12, 8, P_METAL, glow(GRILLE))
    for side in (1, -1):
        box_at(g, (x0 + 0.35, side * (w / 2 + 0.04), gun_p.z + h1 - 0.08), (0.18, 0.06, 0.12), P_METAL, metal(METAL))
        box_at(g, (x0 + ln - 0.35, side * (w / 2 + 0.04), gun_p.z + h1 - 0.08), (0.18, 0.06, 0.12), P_METAL, metal(METAL))
    box_at(g, (x0 + 0.04, 0.0, gun_p.z + 0.2), (0.08, w - 0.2, 0.7), P_METAL, metal(METAL))  # the rear hatch
    return g


def arty_leg(x, side, far):
    """One stabiliser leg in its folded pose: a strut straight up from the hinge with a foot pad at its top end."""
    g = Geo()
    pt = paint(grime=0.0, ao_lo=0.5)
    y, z = side * LEG_Y, LEG_PIVOT_Z
    n = 4 if far else 6
    cyl(g, (x - 0.13, y, z), (x + 0.13, y, z), 0.11, 0.11, n, P_METAL, metal(METAL))  # the hinge
    box_at(g, (x, y, z + (LEG_LEN - 0.1) / 2), (0.2, 0.16, LEG_LEN - 0.1), P_FIT, pt)  # the strut
    box_at(g, (x, y, z + LEG_LEN - 0.05), (0.42, 0.2, 0.1), P_METAL, metal(METAL_LIGHT))  # the foot pad (on the ground when out)
    if not far:
        box_at(g, (x, y + side * 0.06, z + LEG_LEN * 0.45), (0.1, 0.06, LEG_LEN * 0.6), P_METAL, metal(METAL_LIGHT))  # the inner ram
    return g


# ---------------------------------------------------------------------------
# Salvage: a tracked recovery tank with a crane
# ---------------------------------------------------------------------------


def salvage_hull(s, far):
    g = Geo()
    L, hw, deck = s["length"] / 2, s["width"] / 2, s["deck"]
    pt = paint()
    fit = paint(grime=0.0, ao_lo=0.5)
    tw, y_out = 0.7, hw - 0.05
    prof = [(-L + 0.1, 0.7), (-L + 0.35, 1.0), (L - 0.35, 1.0), (L, 0.7), (L - 0.6, 0.0), (-L + 0.6, 0.0)]
    for side in (1, -1):
        prism_xz(g, prof, side * y_out, side * (y_out - tw), P_TRACK, track_shader)
        if not far:
            for i in range(5):
                wheel(g, -L + 0.8 + (2 * L - 1.6) * i / 4, side * (y_out - tw / 2 + 0.06), 0.42, 0.4, tw * 0.8, side, 10, HUB)
    # the body between the tracks and a flat deck over them
    box_at(g, (0.0, 0.0, 0.6), (2 * L - 0.9, 1.8, 0.8), P_HULL, pt)
    box_at(g, (-0.1, 0.0, 1.15), (2 * L - 0.5, 2 * (hw - 0.1), 0.3), P_HULL, pt)
    # the cab at the front: vertical sides, a sloped windscreen, a flat roof
    cab = [(0.3, 1.1, deck), (2.75, 1.1, deck), (0.3, 1.1, 2.6), (2.15, 1.1, 2.6)]
    add_hull(g, mirrored(cab), P_HULL, pt)
    dz = 0.6 / 1.3
    glass = [(2.75 - dz * (z - deck) + o, 0.9, z) for z, o in ((1.75, 0.03), (1.75, -0.03), (2.4, 0.03), (2.4, -0.03))]
    add_hull(g, mirrored(glass), P_METAL, glow(GLASS))
    # the winch at the back: a drum on a frame, wrapped in chain; the hitch
    dx = -2.45
    cyl(g, (dx, -0.8, 1.62), (dx, 0.8, 1.62), 0.3, 0.3, 6 if far else 10, P_METAL, metal(METAL_LIGHT), "round")
    cyl(g, (dx, -0.6, 1.62), (dx, 0.6, 1.62), 0.38, 0.38, 6 if far else 10, P_FIT, fit, "round")
    box_at(g, (-L, 0.0, 0.8), (0.2, 1.0, 0.14), P_METAL, metal(METAL))
    for side in (1, -1):
        box_at(g, (dx, side * 0.88, 1.5), (0.3, 0.12, 0.4), P_HULL, pt)
        box_at(g, (-1.25, side * 1.4, deck + 0.25), (1.6, 0.28, 0.5), P_FIT, fit)  # stowage beside the crane's sweep
    if far:
        return g
    for side in (1, -1):
        cyl(g, (dx, side * 0.85, 1.62), (dx, side * 0.9, 1.62), 0.43, 0.43, 10, P_METAL, metal(METAL), "round")
        box_at(g, (1.5, side * 1.115, 2.15), (1.0, 0.03, 0.5), P_METAL, glow(GLASS))
        box_at(g, (2.77, side * 0.9, 1.0), (0.08, 0.28, 0.16), P_METAL, glow(LAMP))
        box_at(g, (-L - 0.03, side * 1.2, 1.1), (0.06, 0.2, 0.14), P_METAL, glow(REAR_LAMP))
        # a chain draped over each stowage box
        box_at(g, (-0.4, side * 1.4, deck + 0.52), (0.1, 0.34, 0.04), P_FIT, fit)
    # a roof lamp bar, an exhaust stack behind the cab, a towing eye on the hitch
    box_at(g, (1.9, 0.0, 2.65), (0.2, 0.9, 0.1), P_METAL, glow(LAMP))
    cyl(g, (0.1, 0.85, deck), (0.1, 0.85, 2.3), 0.1, 0.08, 6, P_METAL, metal(METAL))
    cyl(g, (-L, 0.0, 0.8), (-L, 0.0, 0.92), 0.12, 0.12, 8, P_METAL, metal(METAL_LIGHT))
    return g


def salvage_crane(s, far, ring_p):
    g = Geo()
    tx, deck, h = ring_p.x, s["deck"], s["turret_h"]
    pt = paint(grime=0.0, ao_lo=0.5)
    n = 6 if far else 8
    _, gun_p, _ = pivots(s)
    # the slewing ring, the round housing and a counterweight behind it
    cyl(g, (tx, 0, deck), (tx, 0, deck + 0.15), 0.95, 0.95, n, P_TURRET, pt)
    cyl(g, (tx, 0, deck + 0.15), (tx, 0, deck + h), 0.85, 0.75, n, P_TURRET, pt)
    box_at(g, (tx - 0.9, 0.0, deck + 0.55), (0.5, 1.1, 0.8), P_TURRET, pt)
    # the jib's mount: two lugs round the elevation axis
    for side in (1, -1):
        box_at(g, (gun_p.x, side * 0.28, deck + 0.7), (0.5, 0.12, 0.9), P_TURRET, pt)
    # the side's accent: a roof plate for the high camera (kept on the far model) and a band
    ac = paint(grime=0.0, ao_lo=0.7)
    box_at(g, (tx - 0.1, 0.0, deck + h + 0.02), (1.0, 1.0, 0.04), P_FLAG, ac)
    if far:
        return g
    cyl(g, (tx, 0, deck + 0.35), (tx, 0, deck + 0.55), 0.87, 0.85, n, P_FLAG, ac)
    # a hatch on the roof, a lamp
    cyl(g, (tx + 0.3, 0.0, deck + h), (tx + 0.3, 0.0, deck + h + 0.1), 0.22, 0.2, 8, P_TURRET, pt, "round")
    box_at(g, (tx + 0.62, 0.0, deck + h - 0.2), (0.08, 0.22, 0.12), P_METAL, glow(LAMP))
    return g


def salvage_jib(s, far, gun_p):
    """The crane jib: two booms rising forward from the mantlet, cross-braced, a sheave at the end,
    a cable and the hook (the muzzle is at the hook block's centre)."""
    g = Geo()
    pt = paint(grime=0.0, ao_lo=0.55)
    tip = gun_p + Vector((s["barrel"], 0.0, s["rise"]))
    end = tip + Vector((0.0, 0.0, s["jib_up"]))
    n = 4 if far else 6
    for side in (1, -1):
        cyl(g, gun_p + Vector((0.0, side * 0.22, 0.0)), end + Vector((0.0, side * 0.1, 0.0)), 0.1, 0.075, n, P_GUN, pt)
    if not far:
        for k in (0.25, 0.5, 0.75):
            p = gun_p + (end - gun_p) * k
            w = 0.22 + (0.1 - 0.22) * k
            cyl(g, p + Vector((0.0, -w, 0.0)), p + Vector((0.0, w, 0.0)), 0.04, 0.04, 4, P_GUN, pt)
        cyl(g, end + Vector((0.0, -0.16, 0.0)), end + Vector((0.0, 0.16, 0.0)), 0.17, 0.17, 8, P_METAL, metal(METAL_LIGHT), "round")
    # the cable and the hook block, the hook below it
    box_at(g, (end.x, 0.0, (end.z + tip.z) / 2), (0.05, 0.05, s["jib_up"]), P_METAL, metal(METAL))
    box_at(g, (tip.x, 0.0, tip.z), (0.28, 0.3, 0.34), P_METAL, metal(METAL_LIGHT))
    if not far:
        box_at(g, (tip.x, 0.0, tip.z - 0.25), (0.1, 0.1, 0.2), P_METAL, metal(METAL))
        box_at(g, (tip.x + 0.1, 0.0, tip.z - 0.38), (0.22, 0.1, 0.08), P_METAL, metal(METAL))
    return g


# ---------------------------------------------------------------------------
# Build, export, check
# ---------------------------------------------------------------------------

BUILDERS = {
    "tank_heavy": (heavy_hull, heavy_turret, heavy_gun),
    "tank_light": (light_hull, light_turret, light_gun),
    "tank_salvage": (salvage_hull, salvage_crane, salvage_jib),
    "tank_buggy": (buggy_hull, buggy_turret, buggy_gun),
    "tank_artillery": (arty_hull, arty_turntable, arty_pod),
}
EXTRA = {"tank_artillery": ARTY_LEGS}  # kinds with more nodes: name -> (x, side), children of hull (the legs)


def build_kind(kind, far):
    """[(name, geo, origin)] for hull, turret and gun, shading finalized, plus the muzzle point."""
    s = SPECS[kind]
    ring_p, gun_p, tip = pivots(s)
    hb, tb, gb = BUILDERS[kind]
    hull, turret, gun = hb(s, far), tb(s, far, ring_p), gb(s, far, gun_p)
    extra = [(name, arty_leg(x, side, far), Vector((x, side * LEG_Y, LEG_PIVOT_Z))) for name, (x, side) in sorted(EXTRA.get(kind, {}).items())]
    # occlusion stays on its side of the turret ring: the hull alone on the ground, the turret
    # and gun together on a plane at the deck (a leg is shaded alone: it swings away from the hull)
    kit.finalize([hull], 0.0, 1.2)
    kit.finalize([turret, gun], s["deck"] - 0.01, 0.8)
    for _, geo, _ in extra:
        kit.finalize([geo], None, 0.5)
    for geo in [hull, turret, gun] + [e[1] for e in extra]:
        unjitter(geo)
    return [("hull", hull, Vector((0, 0, 0))), ("turret", turret, ring_p), ("gun", gun, gun_p)] + extra, tip


def unjitter(geo):
    """props.finalize varies each face's colour by a few per cent (faceted rock and wood);
    curved steel (smooth, round, soft normals) reads cleaner without it."""
    n = len(geo.f)
    for i, nm in enumerate(geo.nmode):
        if nm in ("smooth", "round", "soft"):
            j = kit.face_jitter(i, 0.035, n)
            for k in range(3):
                geo.colours[3 * i + k] = mul3(geo.colours[3 * i + k], 1.0 / j)


def side_painted(geo, colours):
    """The colours of `geo` as the game draws them for one side: painted parts times the paint,
    fittings times the fittings colour, the flag times the accent (sRGB multiply; check images only)."""
    paint_c, fit_c, accent_c = colours
    out = []
    for i, f in enumerate(geo.f):
        p = int(round(geo.part[f[0]]))
        k = paint_c if p in PAINTED else fit_c if p == P_FIT else accent_c if p == P_FLAG else None
        for j in range(3):
            c = geo.colours[3 * i + j]
            out.append(c if k is None else (c[0] * k[0], c[1] * k[1], c[2] * k[2]))
    return out


def make_object_painted(name, geo, origin, colours=None):
    """kit.make_object, with the side's colours applied when `colours` is given."""
    if colours is None:
        return kit.make_object(name, geo, origin)
    keep = geo.colours
    geo.colours = side_painted(geo, colours)
    try:
        return kit.make_object(name, geo, origin)
    finally:
        geo.colours = keep


_BUILT = {}


def built(kind, far=False):
    if (kind, far) not in _BUILT:
        _BUILT[(kind, far)] = build_kind(kind, far)
    return _BUILT[(kind, far)]


def make_tank(kind, far=False, prefix="", colours=None):
    """Blender objects for one tank: hull, turret (child of hull), gun (child of turret), muzzle
    (an empty, child of gun). `colours` paints it for a side (check images only). Returns (root, objects)."""
    parts, tip = built(kind, far)
    objs = {}
    for name, geo, origin in parts:
        objs[name] = make_object_painted(prefix + name, geo, origin, colours)
    objs["turret"].parent = objs["hull"]
    objs["turret"].location = parts[1][2] - parts[0][2]
    objs["gun"].parent = objs["turret"]
    objs["gun"].location = parts[2][2] - parts[1][2]
    mz = bpy.data.objects.new(prefix + "muzzle", None)
    mz.empty_display_type = "PLAIN_AXES"
    mz.empty_display_size = 0.3
    bpy.context.scene.collection.objects.link(mz)
    mz.parent = objs["gun"]
    mz.location = tip - parts[2][2]
    out = [objs["hull"], objs["turret"], objs["gun"], mz]
    for name, _, origin in parts[3:]:  # the legs: children of hull at their hinges
        objs[name].parent = objs["hull"]
        objs[name].location = origin - parts[0][2]
        out.append(objs[name])
    bpy.context.view_layer.update()
    return objs["hull"], out


def remove_tank(objs):
    meshes = [o for o in objs if o.type == "MESH"]
    for o in objs:
        if o.type == "EMPTY":
            bpy.data.objects.remove(o, do_unlink=True)
    kit.remove_objects(meshes)


def verify(names):
    print("\n%-22s %6s %6s  %s" % ("file", "tris", "limit", "size (glTF x, y, z) / nodes"))
    ok = True
    for name in names:
        far = name.endswith("_far")
        js, _ = kit.read_glb(os.path.join(OUT_DIR, name + ".glb"))
        info = kit.inspect_glb(os.path.join(OUT_DIR, name + ".glb"))
        problems = []
        lim = LIMITS[1 if far else 0]
        if info["tris"] > lim:
            problems.append("over triangle limit")
        if info["materials"] != 1:
            problems.append("materials=%d" % info["materials"])
        if info["textures"]:
            problems.append("has textures")
        names_ = sorted(n.get("name") for n in js["nodes"])
        kind = name[:-4] if far else name
        if names_ != sorted(["gun", "hull", "muzzle", "turret"] + list(EXTRA.get(kind, {}))):
            problems.append("nodes %s" % names_)
        for mname, mi in sorted(info["meshes"].items()):
            if mi["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART"}:
                problems.append("%s attributes %s" % (mname, sorted(mi["attrs"])))
            if mi["bad_normals"]:
                problems.append("%s has %d non-unit normals" % (mname, mi["bad_normals"]))
        print("%-22s %6d %6d  ymax %.2f  %s%s" % (name, info["tris"], lim, info["ymax"],
                                                  ", ".join("%s %d" % (k, m["tris"]) for k, m in sorted(info["meshes"].items())),
                                                  ("  !! " + ", ".join(problems)) if problems else ""))
        ok = ok and not problems
    print("artillery legs: pivot %.2f m up, %.2f m long, LEG_SWING %.4f rad" % (LEG_PIVOT_Z, LEG_LEN, LEG_SWING))
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


# ---------------------------------------------------------------------------
# Check renders
# ---------------------------------------------------------------------------

# The sheets' six views: (yaw of the tank, camera elevation in degrees). The camera looks north
# (+Y) from the south; yaw 0 points the gun east (to the right). The heavy's sheet shows its side
# and top with the gun to the left, the light's side view with the gun to the right.
SHEET_VIEWS = {
    "tank_heavy": [(212, 30), (180, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
    "tank_light": [(212, 30), (0, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
    "tank_salvage": [(212, 30), (0, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
    "tank_buggy": [(212, 30), (0, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
    "tank_artillery": [(212, 30), (0, 4), (90, 12), (-90, 12), (180, 89.9), (150, 30)],
}


def place(kind, loc, yaw=0.0, far=False, prefix="", colours=None):
    root, objs = make_tank(kind, far, prefix, colours)
    root.matrix_world = Matrix.Translation(Vector(loc)) @ Matrix.Rotation(yaw, 4, "Z")
    bpy.context.view_layer.update()
    return objs


def render_checks(cam, kinds):
    os.makedirs(SHOT_DIR, exist_ok=True)
    sides = side_colours()
    for kind in kinds:
        for i, (yaw, el) in enumerate(SHEET_VIEWS[kind]):
            objs = place(kind, (0, 0, 0), math.radians(yaw), prefix="v_", colours=sides[0])
            kit.frame_camera(cam, objs, elevation=el, res=(900, 600), margin=1.12)
            kit.render(os.path.join(SHOT_DIR, "%s_view%d.png" % (kind, i + 1)))
            remove_tank(objs)
        objs = place(kind, (0, 0, 0), math.radians(212), prefix="v_", colours=sides[1])
        kit.frame_camera(cam, objs, elevation=30, res=(900, 600), margin=1.12)
        kit.render(os.path.join(SHOT_DIR, "%s_view1_side1.png" % kind))
        remove_tank(objs)
        if kind == "tank_artillery":  # deployed: legs out, pod turned and raised
            for i, (yaw, el) in enumerate([(212, 30), (0, 4)]):
                objs = place(kind, (0, 0, 0), math.radians(yaw), prefix="d_", colours=sides[0])
                deploy_pose(objs)
                kit.frame_camera(cam, objs, elevation=el, res=(900, 600), margin=1.12)
                kit.render(os.path.join(SHOT_DIR, "%s_deployed%d.png" % (kind, i + 1)))
                remove_tank(objs)
        objs = (place(kind, (-5, 0, 0), math.radians(212), prefix="n_", colours=sides[0])
                + place(kind, (5, 0, 0), math.radians(212), far=True, prefix="f_", colours=sides[0]))
        kit.frame_camera(cam, objs, elevation=40.0, res=(1600, 800), margin=1.08)
        kit.render(os.path.join(SHOT_DIR, kind + "_near_far.png"))
        remove_tank(objs)
    render_ui(cam, kinds)
    if set(kinds) != set(KINDS):
        return
    # the game camera on a phone (844 x 390 at DPR 2): a skirmish of both sides on grass, at the
    # near zoom, the default view, a medium zoom and the overview
    layout = [("tank_light", -16, -6, 0.3), ("tank_light", -19, 3, 0.1), ("tank_heavy", -10, -1, 0.2),
              ("tank_light", -13, 9, -0.2), ("tank_heavy", -22, -11, 0.4),
              ("tank_light", 9, -4, math.pi - 0.25), ("tank_light", 14, 5, math.pi + 0.1),
              ("tank_heavy", 4, 6, math.pi - 0.1), ("tank_light", 17, -9, math.pi + 0.3), ("tank_heavy", 21, 1, math.pi),
              ("tank_salvage", -6, 4, 0.5), ("tank_salvage", 12, -2, math.pi + 0.4)]
    for far in (False, True):
        objs = []
        for i, (kind, x, y, yaw) in enumerate(layout):
            objs += place(kind, (x, y, 0), yaw, far=far, prefix="g%d_" % i, colours=sides[0 if x < 0 else 1])
        for width in (40, 130, 300) if not far else (300, 1100):
            kit.game_camera(cam, (0.0, 0.0, 0.0), float(width), res=(1688, 780))
            kit.render(os.path.join(SHOT_DIR, "game_w%d%s.png" % (width, "_far" if far else "")))
        remove_tank(objs)


def render_ui(cam, kinds=KINDS):
    """The buy buttons' pictures: assets/ui/<kind>.png, 160 x 100, transparent, the three-quarter
    view, in the neutral steel paint."""
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    os.makedirs(UI_DIR, exist_ok=True)
    sc.render.film_transparent = True
    sc.render.image_settings.color_mode = "RGBA"
    if ground is not None:
        ground.hide_render = True
    try:
        for kind in kinds:
            objs = place(kind, (0, 0, 0), math.radians(212), prefix="u_", colours=NEUTRAL_SIDE)
            kit.frame_camera(cam, objs, elevation=30, res=(160, 100), margin=1.04)
            kit.render(os.path.join(UI_DIR, kind + ".png"))
            remove_tank(objs)
    finally:
        sc.render.film_transparent = False
        sc.render.image_settings.color_mode = "RGB"
        if ground is not None:
            ground.hide_render = False


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def run(kinds, cam=None, render=None):
    """Build, export and check `kinds` (near and far); renders the check images unless `render`
    is False (default: props.py's --no-render). True when the checks pass."""
    render = kit.RENDER if render is None else render
    os.makedirs(OUT_DIR, exist_ok=True)
    if "props" in bpy.data.materials:
        kit._MATS.setdefault("props", bpy.data.materials["props"])
    names = []
    for far in (False, True):
        for kind in kinds:
            name = kind + ("_far" if far else "")
            _, objs = make_tank(kind, far)
            kit.export(objs, os.path.join(OUT_DIR, name + ".glb"))
            remove_tank(objs)
            names.append(name)
    ok = verify(names)
    if render:
        render_checks(cam if cam is not None else kit.setup_scene(), kinds)
    return ok


def main():
    kinds = [k for k in KINDS if not kit.ONLY or k in kit.ONLY]
    if not kinds:
        raise SystemExit("tanks.py: --only names none of %s" % ", ".join(KINDS))
    cam = kit.setup_scene()
    if not run(kinds, cam):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
