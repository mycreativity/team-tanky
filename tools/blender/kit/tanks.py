"""Faction tanks in the boards' style: a light and a heavy tank for the fleet and the mountain faction.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/tanks.py

Options after `--` as for props.py: `--no-render` skips the check images, `--only
tank_fleet_light` (or a comma list) builds just those kinds. The helpers (geometry, shading,
export, the GLB reader, the check scene) come from props.py, imported as a module. props.py
keeps these files when it cleans assets/models (it does not build them).

Output (assets/models/, only these files are written):
    near + _far: tank_fleet_light, tank_fleet_heavy, tank_mountain_light, tank_mountain_heavy
Check images go to shots/tanks/.

Conventions (props.py's): Blender Z-up exported as glTF Y-up, metres, one material, no textures,
attributes POSITION, NORMAL, COLOR_0 and _PART; colours are direction-free (ambient occlusion,
darker undersides and feet), no sun side is baked in. Front is +X (Blender +X is glTF +X), so
heading 0 in the sim is the model as exported; the base is at y = 0 and the hull is centred on
the origin.

Nodes (near and far alike, the same pivots, so the renderer can swap them):
    hull    mesh; hull, tracks, wheels and everything fixed to them; at the origin
    turret  mesh, a child of hull; its origin is on the turret ring (the turret's yaw axis, on
            the deck); the fleet's mast and pennant ride on it
    gun     mesh, a child of turret; its origin is at the mantlet (the elevation axis)
    muzzle  an empty, a child of gun, at the barrel's tip (shells and the flash start there)
Baked occlusion stays on its own side of the turret ring: the hull is shaded alone, turret and
gun together, so nothing the turret casts on the deck stays behind when it turns.

_PART (TANK_PARTS): 0 hull body, 1 tracks and wheels (mud goes there first), 2 turret, 3 gun,
4 fittings (mast, pennant, rails, lanterns, canvas, rope, wood, crates).

Sizes ("length" is the hull with its tracks; the gun overhangs the nose on top of it):
    light  about 5.6 m long and 3.0 m wide; a short gun
    heavy  about 7.2 m long and 3.7-3.8 m wide, a bigger turret set further back; the long gun
           overhangs the nose by about 1.2 m (it runs over the front deck), so neighbours' guns
           stay out of each other in 8 m formation slots

Shape language (art/LOOK_AND_FEEL.md, boards r4-B and r6-A):
    fleet     low and round: a rounded superstructure between rounded track guards over
              exposed road wheels, a domed round turret with a cupola, blue-grey riveted ship steel, brass trim (turret ring band,
              portholes, cupola rim, the heavy's muzzle brake and turret rail), a tall mast with
              a pennant on the turret's back (oversized: LOOK_AND_FEEL notes the board's masts
              vanish at overview)
    mountain  tall and angular: a high wedge hull with a pointed glacis, big sloped skirt
              plates over the tracks, a tall faceted turret like hewn stone, ochre and rust,
              an olive gun (eight-sided), canvas draped over the turret's back, rope hung in
              loops along the skirts, stacked planks, hanging lanterns with lit glass (one on
              the turret, one off the back deck; the heavy has two on the turret); no rivets;
              the heavy has the angular periscope mast of the board's long-range tank

The script is deterministic: fixed seeds, sorted iteration, nothing depends on time; running it
twice gives byte-identical files.
"""

import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as kit  # noqa: E402  (helpers; props.py builds only when run as the main script)

Geo, add_hull, add_box, box_at, board = kit.Geo, kit.add_hull, kit.add_box, kit.box_at, kit.board
hexc, lerp, lerp3, mul3, smooth, vnoise = kit.hexc, kit.lerp, kit.lerp3, kit.mul3, kit.smooth, kit.vnoise
TAU, UP = kit.TAU, kit.UP

OUT_DIR = kit.OUT_DIR
SHOT_DIR = os.path.join(kit.ROOT, "shots", "tanks")

KINDS = ["tank_fleet_light", "tank_fleet_heavy", "tank_mountain_light", "tank_mountain_heavy"]
NAMES = KINDS + [k + "_far" for k in KINDS]  # exported files, without .glb
LIMITS = (3000, 600)  # triangles, near and far
TANK_PARTS = {"hull": 0, "tracks": 1, "turret": 2, "gun": 3, "fittings": 4}
P_HULL, P_TRACK, P_TURRET, P_GUN, P_FIT = 0, 1, 2, 3, 4

# Palette (sRGB). Fleet: the board's blue-grey ship steel, a shade bluer and lighter than the
# board so it holds against the green at overview; brass; dark tracks. Mountain: ochre and rust
# plates, an olive gun, dark olive-brown canvas, warm lantern glass.
STEEL = hexc("#6f8094")
STEEL_DARK = hexc("#526070")
BRASS = hexc("#c29a52")
PENNANT = hexc("#3f6c9e")
TRACK = hexc("#3d3833")
TRACK_MUD = hexc("#5a4a3a")
WHEEL_HUB = hexc("#4a4640")
GRILLE = hexc("#3b3f45")
CRATE = hexc("#6a6c66")
ROPE = hexc("#a08a60")

OCHRE = hexc("#c48a42")
OCHRE_PALE = hexc("#cf9c55")
RUST = hexc("#93522c")
RUST_DARK = hexc("#5e3522")
OLIVE = hexc("#73703f")
OLIVE_DARK = hexc("#56532f")
CANVAS = hexc("#746b4f")
CANVAS_DARK = hexc("#4a4434")
WOOD = hexc("#8d6a45")
LANTERN_GLASS = hexc("#ffd27a")
LANTERN_METAL = hexc("#3a3632")
PERISCOPE = hexc("#5d5a3a")


# ---------------------------------------------------------------------------
# Shaders (direction-free)
# ---------------------------------------------------------------------------


def paint(tone, grime=0.22, ao_lo=0.42, noise=0.0, noise_to=None, seed=0):
    """Painted plate: the tone, dark in occlusion and on undersides, a little grime low down.
    `noise` mixes towards `noise_to` in soft patches (the mountain's weathering)."""

    def sh(c):
        col = tone
        if noise > 0.0 and noise_to is not None:
            n = vnoise(Vector((c.p.x * 1.8, c.p.y * 1.8, c.p.z * 0.55)), 1.0, seed)
            col = lerp3(col, noise_to, noise * smooth(0.45, 0.85, n))
        f = lerp(ao_lo, 1.04, smooth(0.08, 0.6, c.ao))
        if c.fn.z < -0.45:
            f *= 0.72
        col = mul3(col, f)
        if grime > 0.0:
            col = lerp3(col, TRACK_MUD, grime * (1.0 - smooth(0.2, 1.25, c.p.z)))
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
    """Road wheels: mud caked on the lower half."""

    def sh(c):
        col = lerp3(TRACK_MUD, tone, smooth(0.15, 0.75, c.p.z))
        return mul3(col, lerp(0.55, 1.04, smooth(0.08, 0.6, c.ao)))

    return sh


def glow(tone):
    """Lantern glass: lit from inside, so occlusion barely touches it."""

    def sh(c):
        return mul3(tone, lerp(0.9, 1.0, c.ao))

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


def ring(centre, axis, r, n, phase=0.0, ry=None):
    """n points on a circle (or ellipse: r along u, ry along v) around `axis` through `centre`."""
    _, u, v = basis(axis)
    ry = r if ry is None else ry
    c = Vector(centre)
    return [c + u * (math.cos(phase + TAU * i / n) * r) + v * (math.sin(phase + TAU * i / n) * ry) for i in range(n)]


def cyl(geo, a, b, ra, rb, n, part, shader, nmode="flat", phase=0.0):
    """A closed cylinder or cone from a to b (convex)."""
    a, b = Vector(a), Vector(b)
    return add_hull(geo, ring(a, b - a, ra, n, phase) + ring(b, b - a, rb, n, phase), part, shader, nmode)


def rounded_plan(front, rear, half_w, r, n, z):
    """A rounded rectangle in plan at height z: x from -rear to +front, y within +-half_w,
    corner radius r, n points per corner."""
    pts = []
    corners = ((front - r, half_w - r, 0.0), (-rear + r, half_w - r, 0.25), (-rear + r, -half_w + r, 0.5),
               (front - r, -half_w + r, 0.75))
    for cx, cy, a0 in corners:
        for i in range(n):
            a = TAU * (a0 + 0.25 * i / max(1, n - 1))
            pts.append(Vector((cx + math.cos(a) * r, cy + math.sin(a) * r, z)))
    return pts


def rivet(geo, p, n, size, part, shader):
    """A small four-sided rivet head on a surface at p with outward normal n (4 triangles)."""
    t, u, v = basis(n)
    p = Vector(p)
    tip = geo.vert(p + t * size * 0.55, part)
    base = [geo.vert(p + (u * math.cos(a) + v * math.sin(a)) * size, part) for a in (0.0, TAU / 4, TAU / 2, 3 * TAU / 4)]
    for i in range(4):
        geo.tri(base[i], base[(i + 1) % 4], tip, shader, "flat", outward=t + (geo.v[base[i]] + geo.v[base[(i + 1) % 4]]) * 0.5 - p)
    return 4


def subdivided(src, levels):
    """`src` with every triangle split in four, `levels` times (same winding, shaders, modes)."""
    for _ in range(levels):
        out = Geo()
        out.v = [p.copy() for p in src.v]
        out.part = list(src.part)
        mids = {}

        def mid(a, b):
            key = (min(a, b), max(a, b))
            if key not in mids:
                mids[key] = out.vert((src.v[a] + src.v[b]) * 0.5, src.part[a])
            return mids[key]

        for (a, b, c), sh, nm, cid in zip(src.f, src.shader, src.nmode, src.cid):
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            for f in ((a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)):
                out.f.append(f)
                out.shader.append(sh)
                out.nmode.append(nm)
                out.cid.append(cid)
        src = out
    return src


def prism_xz(geo, profile, y0, y1, part, shader, nmode="flat"):
    """A convex profile in the x-z plane extruded from y0 to y1."""
    pts = [Vector((x, y0, z)) for x, z in profile] + [Vector((x, y1, z)) for x, z in profile]
    return add_hull(geo, pts, part, shader, nmode)


def strip(geo, rows, part, shader, centre, close=False, nmode="flat"):
    """Quads between consecutive point rows (lists of equal length), faced away from `centre`
    (a point or a function of the quad's midpoint giving the point to face away from)."""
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


# ---------------------------------------------------------------------------
# Tank specs (near and far share them: the same box and pivots)
# ---------------------------------------------------------------------------

SPECS = {
    "tank_fleet_light": {
        "heavy": False, "faction": "fleet", "length": 5.55, "width": 3.0, "deck": 1.46,
        "track_w": 0.58, "track_h": 1.0, "wheels": 5, "wheel_r": 0.34,
        "turret_x": 0.0, "turret_r": 0.98, "turret_h": 0.88, "dome": 0.5,
        "gun_x": 0.9, "gun_z": 0.44, "barrel": 2.4, "barrel_r": 0.085, "sleeve": 0.55, "brake": False,
        "mast_h": 2.1, "pennant": (0.9, 0.4), "seed": 11,
    },
    "tank_fleet_heavy": {
        "heavy": True, "faction": "fleet", "length": 7.12, "width": 3.7, "deck": 1.66,
        "track_w": 0.72, "track_h": 1.12, "wheels": 6, "wheel_r": 0.42, "wheel_n": 8,
        "turret_x": -0.4, "turret_r": 1.32, "turret_h": 1.02, "dome": 0.45,
        "gun_x": 1.2, "gun_z": 0.5, "barrel": 4.04, "barrel_r": 0.125, "sleeve": 1.1, "brake": True,
        "mast_h": 2.5, "pennant": (1.1, 0.48), "seed": 12,
    },
    "tank_mountain_light": {
        "heavy": False, "faction": "mountain", "length": 5.45, "width": 3.04, "deck": 1.58,
        "track_w": 0.56, "track_h": 0.96, "wheels": 5, "wheel_r": 0.35,
        "turret_x": 0.0, "turret_len": 2.25, "turret_w": 2.0, "turret_h": 1.05,
        "gun_x": 1.12, "gun_z": 0.52, "barrel": 2.25, "barrel_r": 0.115, "sleeve": 0.6,
        "periscope": 0.0, "seed": 21,
    },
    "tank_mountain_heavy": {
        "heavy": True, "faction": "mountain", "length": 6.95, "width": 3.76, "deck": 1.8,
        "track_w": 0.7, "track_h": 1.1, "wheels": 6, "wheel_r": 0.42,
        "turret_x": -0.55, "turret_len": 3.1, "turret_w": 2.6, "turret_h": 1.28,
        "gun_x": 1.48, "gun_z": 0.6, "barrel": 3.75, "barrel_r": 0.135, "sleeve": 1.2,
        "periscope": 1.15, "seed": 22,
    },
}


def pivots(s):
    """(turret ring, gun mantlet, muzzle) in model space (Blender axes)."""
    ring_p = Vector((s["turret_x"], 0.0, s["deck"]))
    gun_p = ring_p + Vector((s["gun_x"], 0.0, s["gun_z"]))
    tip = gun_p + Vector((s["barrel"], 0.0, 0.0))
    return ring_p, gun_p, tip


# ---------------------------------------------------------------------------
# Running gear (both factions)
# ---------------------------------------------------------------------------


def track_profile(s, angular):
    L, h = s["length"] / 2, s["track_h"]
    if angular:
        # the mountain's: a raised, pointed front idler, a sloped rear
        return [(-L + 0.05, h * 0.5), (-L + 0.45, h * 0.94), (L - 0.65, h * 0.94), (L, h * 0.62),
                (L - 0.75, 0.0), (-L + 0.75, 0.0)]
    # the fleet's: round ends (idler and sprocket), a flat run on the ground
    out = []
    r = h * 0.5
    for cx in (L - r, -L + r):
        for i in range(7):
            a = (-0.5 + i / 6) * math.pi if cx > 0 else (0.5 + i / 6) * math.pi
            out.append((cx + math.cos(a) * r, h * 0.5 + math.sin(a) * r))
    return out


def running_gear(geo, s, far, angular):
    hw = s["width"] / 2
    tw = s["track_w"]
    if angular:
        y_out = hw - 0.12  # the skirt plates flare past the tracks
    else:
        y_out = hw - 0.11  # the wheels and hubs stand out past the tracks
    prof = track_profile(s, angular)
    if far:
        prof = prof[::2] if not angular else prof
    for side in (1, -1):
        y0, y1 = sorted((side * y_out, side * (y_out - tw)))
        prism_xz(geo, prof, y0, y1, P_TRACK, track_shader, "flat" if angular else "soft")
    if far:
        return
    # road wheels on the outer face, and the idler and sprocket hubs
    n = s["wheels"]
    L = s["length"] / 2
    r = s["wheel_r"]
    span = (L - r - 0.55) * 2 if not angular else (L - r - 0.75) * 2
    for side in (1, -1):
        y = side * (y_out + 0.035)
        for i in range(n):
            x = -span / 2 + span * i / (n - 1)
            if angular:
                cyl(geo, (x, y - side * 0.07, r + 0.02), (x, y, r + 0.02), r, r * 0.92, 8, P_TRACK, wheel_shader(lerp3(RUST, OCHRE, 0.35)), "flat",
                    phase=TAU / 16)
            else:
                cyl(geo, (x, y - side * 0.07, r + 0.02), (x, y, r + 0.02), r, r * 0.9, s.get("wheel_n", 10), P_TRACK, wheel_shader(STEEL_DARK), "round")
                cyl(geo, (x, y, r + 0.02), (x, y + side * 0.05, r + 0.02), r * 0.35, r * 0.3, 5 if s.get("wheel_n", 10) > 8 else 4,
                    P_TRACK, metal(BRASS))


# ---------------------------------------------------------------------------
# Fleet: low and round
# ---------------------------------------------------------------------------


def fleet_hull(s, far):
    g = Geo()
    L, hw, deck = s["length"] / 2, s["width"] / 2, s["deck"]
    th, tw = s["track_h"], s["track_w"]
    running_gear(g, s, far, angular=False)
    steel = paint(STEEL, grime=0.4)
    nc = 3 if far else 6
    big = s["heavy"]
    y_out = hw - 0.11
    # the track guards: rounded plates over the tracks, their front ends curving down
    gz = th + 0.04
    for side in (1, -1):
        yi, yo = y_out - tw - 0.04, hw
        cy = side * (yi + yo) / 2
        half = (yo - yi) / 2
        top = [p + Vector((0, cy, 0)) for p in rounded_plan(L + 0.02, L - 0.05, half, 0.22, max(2, nc - 2), gz + 0.06)]
        bot = [p + Vector((0, cy, 0)) for p in rounded_plan(L - 0.05, L - 0.1, half, 0.22, max(2, nc - 2), gz)]
        lip = [Vector((L + 0.08, cy + side * k * half * 0.8, th * 0.62)) for k in (-1, 1)]
        add_hull(g, top + bot + lip, P_HULL, steel, "soft")
    # the hull: a rounded superstructure between the guards with vertical sides, a sloped
    # glacis running into a round nose, a rounded deck edge; a narrower lower hull (the bow)
    ws = hw - tw * 0.62
    wl = y_out - tw - 0.02
    levels = [
        (0.42, L - 0.55, L - 0.45, wl, 0.4),
        (gz, L - 0.05, L - 0.12, ws, 0.62),
        (deck - 0.14, L - 0.95, L - 0.2, ws, 0.55),
        (deck, L - 1.15, L - 0.32, ws - 0.12, 0.45),
    ]
    if far:
        levels = [levels[0], levels[1], levels[3]]
    pts = []
    for z, front, rear, w, rr in levels:
        pts += rounded_plan(front, rear, w, rr, nc, z)
    add_hull(g, pts, P_HULL, steel, "soft")
    if far:
        return g
    brass = metal(BRASS)
    # engine grille slats on the back deck, behind the turret's bustle
    t_back = s["turret_x"] - s["turret_r"] * 1.12
    for i in range(5):
        x = t_back - 0.25 - i * 0.2
        board(g, (x, -ws * 0.42, deck + 0.01), (x, ws * 0.42, deck + 0.01), 0.1, 0.06, UP, P_HULL, metal(GRILLE))
    # a brass-rimmed driver's hatch on the glacis
    hx, hy = L - 1.3, ws * 0.45
    cyl(g, (hx, hy, deck - 0.06), (hx, hy, deck + 0.07), 0.3, 0.29, 12, P_HULL, brass, "round")
    cyl(g, (hx, hy, deck + 0.07), (hx, hy, deck + 0.12), 0.25, 0.21, 12, P_HULL, steel, "round")
    # headlamps on the guards' noses
    for side in (1, -1):
        y = side * (hw - tw * 0.45)
        cyl(g, (L - 0.4, y, gz + 0.08), (L - 0.15, y, gz + 0.12), 0.11, 0.1, 6, P_FIT, brass, "round")
    # brass hand rails along the back deck's edges, clear of the turret (the board's tanks are
    # railed like ships)
    rail_z = deck + 0.22
    x_rear = s["turret_x"] - s["turret_r"] * 1.12 - 0.15
    for side in (1, -1):
        y = side * (ws - 0.12)
        xs = [-L + 0.45, (-L + 0.45 + x_rear) / 2, x_rear]
        for x in xs:
            board(g, (x, y, deck - 0.02), (x, y, rail_z), 0.045, 0.045, Vector((1, 0, 0)), P_FIT, brass)
        board(g, (xs[0] - 0.02, y, rail_z), (xs[-1] + 0.02, y, rail_z), 0.05, 0.05, UP, P_FIT, brass)
    # a porthole on each side of the superstructure
    for side in (1, -1):
        c = Vector((-L * 0.25, side * (ws + 0.005), (gz + deck) / 2))
        n = Vector((0, side, 0))
        cyl(g, c - n * 0.03, c + n * 0.05, 0.14, 0.13, 10, P_HULL, brass, "round")
        cyl(g, c + n * 0.04, c + n * 0.06, 0.09, 0.08, 8, P_HULL, metal(GRILLE))
    if big:
        # mesh crates on the back deck (the board's long-range tank carries them)
        for side in (1, -1):
            box_at(g, (-L + 0.5, side * (ws - 0.5), deck + 0.2), (0.6, 0.5, 0.4), P_FIT, paint(CRATE, grime=0.0))
    # rivets: along the superstructure's sides and guards, across the nose
    rv = paint(STEEL, grime=0.1)
    n_side = 13 if not big else 16
    for side in (1, -1):
        for i in range(n_side):
            x = -L + 0.45 + (2 * L - 1.3) * i / (n_side - 1)
            rivet(g, (x, side * (ws + 0.004), deck - 0.26), (0, side, 0), 0.06, P_HULL, rv)
    gl = Vector((-0.9, 0.0, deck - 0.14 - gz))  # up the glacis
    gn = Vector((gl.z, 0.0, -gl.x)).normalized()
    for i in range(7):
        y = -ws * 0.45 + ws * 0.9 * i / 6
        rivet(g, Vector((L - 0.05, y, gz)) + gl * 0.12 + gn * 0.004, gn, 0.06, P_HULL, rv)
    return g


def dome_points(cx, r, h, dome, n, rings, bustle=0.12):
    """A round turret: a short wall then a dome; slightly longer to the back (the bustle)."""
    pts = []
    for k in range(rings + 1):
        t = k / rings
        if t < 0.35:
            z = h * (1 - dome) * (t / 0.35)
            rr = r * (1.0 - 0.04 * t / 0.35)
        else:
            a = (t - 0.35) / 0.65 * (math.pi / 2) * 0.86
            z = h * (1 - dome) + h * dome * math.sin(a) / math.sin(math.pi / 2 * 0.86)
            rr = r * 0.96 * math.cos(a)
        for i in range(n):
            ang = TAU * i / n
            x = math.cos(ang) * rr
            if x < 0:
                x *= 1.0 + bustle
            pts.append(Vector((cx + x, math.sin(ang) * rr, z)))
    return pts


def fleet_turret(s, far, ring_p):
    """Turret geometry in model space (Blender axes); the turret node's origin is ring_p."""
    g = Geo()
    r, h, deck = s["turret_r"], s["turret_h"], s["deck"]
    tx = ring_p.x
    steel = paint(STEEL, grime=0.0, ao_lo=0.5)
    n = 10 if far else 24
    pts = [p + Vector((0, 0, deck)) for p in dome_points(tx, r, h, s["dome"], n, 3 if far else 7)]
    add_hull(g, pts, P_TURRET, steel, "round")
    _, gun_p, _ = pivots(s)
    # the mantlet: a rounded collar across the turret's face, the gun's root
    mr = 0.24 if not s["heavy"] else 0.3
    cyl(g, (gun_p.x - 0.32, 0, gun_p.z), (gun_p.x + 0.02, 0, gun_p.z), mr * 1.15, mr, 6 if far else 12, P_TURRET, steel, "round",
        phase=TAU / 24)
    # the mast with its pennant on the turret's back, oversized so it reads from overview
    mx = tx - r * 0.95
    top = deck + s["mast_h"] + h * 0.4
    mast_w = 0.11
    box_at(g, (mx, 0.0, (deck + h * 0.4 + top) / 2), (mast_w, mast_w, top - deck - h * 0.4), P_FIT, metal(STEEL_DARK))
    if not far:
        box_at(g, (mx, 0.0, top - 0.55), (0.07, 0.9 if not s["heavy"] else 1.05, 0.07), P_FIT, metal(STEEL_DARK))
    pl, ph = s["pennant"]
    # a swallow-tailed pennant flying backwards, thick enough to stay closed
    pen = paint(PENNANT, grime=0.0, ao_lo=0.8)
    zt, zb = top - 0.06, top - 0.06 - ph
    p = [Vector((mx, 0.03, zt)), Vector((mx, 0.03, zb)), Vector((mx - pl, 0.03, (zt + zb) / 2 + ph * 0.12)),
         Vector((mx, -0.03, zt)), Vector((mx, -0.03, zb)), Vector((mx - pl, -0.03, (zt + zb) / 2 + ph * 0.12))]
    add_hull(g, p, P_FIT, pen)
    # a brass knob on top
    add_hull(g, ring(Vector((mx, 0, top)), UP, 0.09, 6) + [Vector((mx, 0, top + 0.12))], P_FIT, metal(BRASS))
    if far:
        return g
    brass = metal(BRASS)
    # a brass band round the turret's foot
    rb = r * 1.03
    band_lo = [Vector((tx + math.cos(TAU * i / 24) * rb * (1.12 if math.cos(TAU * i / 24) < 0 else 1.0),
                       math.sin(TAU * i / 24) * rb, deck)) for i in range(24)]
    band_hi = [p + Vector((0, 0, 0.12)) for p in band_lo]
    add_hull(g, band_lo + band_hi, P_TURRET, brass, "round")
    # the cupola: a small dome with a brass rim, back and to the left
    cr = 0.3 if not s["heavy"] else 0.36
    cx, cy = tx - r * 0.3, r * 0.32
    cz = deck + h * 0.88
    cyl(g, (cx, cy, cz - 0.1), (cx, cy, cz + 0.06), cr * 1.08, cr * 1.05, 12, P_TURRET, brass, "round")
    add_hull(g, [p + Vector((cx, cy, cz + 0.06)) for p in dome_points(0, cr, 0.24, 0.8, 10, 3, 0.0)], P_TURRET, steel, "round")
    # portholes, brass-rimmed, on both cheeks
    for side in (1, -1):
        a = side * 1.25
        px, py = tx + math.cos(a) * r * 0.99, math.sin(a) * r * 0.99
        nrm = Vector((math.cos(a), math.sin(a), 0.0))
        c = Vector((px, py, deck + h * 0.38))
        cyl(g, c - nrm * 0.03, c + nrm * 0.05, 0.13, 0.12, 10, P_TURRET, brass, "round")
        cyl(g, c + nrm * 0.04, c + nrm * 0.06, 0.08, 0.07, 8, P_TURRET, metal(GRILLE))
    # rivets round the turret's wall
    rv = paint(STEEL, grime=0.0, ao_lo=0.5)
    for i in range(12):
        a = TAU * (i + 0.5) / 12
        if abs(math.cos(a) - 1.0) < 0.12:
            continue  # behind the mantlet
        x = math.cos(a) * r * 0.985
        if x < 0:
            x *= 1.12
        rivet(g, (tx + x, math.sin(a) * r * 0.985, deck + h * 0.2), (math.cos(a), math.sin(a), 0), 0.04, P_TURRET, rv)
    # stays from the mast to the turret's back corners
    for side in (1, -1):
        board(g, (mx, 0, top - 0.25), (tx - r * 0.6, side * r * 0.75, deck + h * 0.55), 0.035, 0.035, UP, P_FIT, metal(GRILLE))
    if s["heavy"]:
        # a brass rail round the turret's back (the board's turrets carry rails)
        rr = r * 1.22
        prev = None
        for i in range(9):
            a = math.pi * (0.55 + 0.9 * i / 8)
            p = Vector((tx + math.cos(a) * rr * 1.08, math.sin(a) * rr, deck + h * 0.55))
            if i % 2 == 0:
                board(g, (p.x, p.y, deck + h * 0.25), p, 0.045, 0.045, Vector((1, 0, 0)), P_FIT, brass)
            if prev is not None:
                board(g, prev, p, 0.05, 0.05, UP, P_FIT, brass)
            prev = p
    return g


def fleet_gun(s, far, gun_p):
    g = Geo()
    n = 6 if far else 12
    gun = paint(STEEL, grime=0.0, ao_lo=0.55)
    brass = metal(BRASS)
    br = s["barrel_r"]
    sl = s["sleeve"]
    y, z = 0.0, gun_p.z
    x0 = gun_p.x - 0.05
    tip = gun_p.x + s["barrel"]
    steps = 2 if far else max(2, int(s["barrel"] / 1.0))
    tube(g, barrel_rings(x0, x0 + sl, br * 1.75, br * 1.55, 1 if far else 2), y, z, n, P_GUN, gun, "round")
    if s["brake"]:
        tube(g, barrel_rings(x0 + sl - 0.02, tip - 0.4, br * 1.15, br, steps), y, z, n, P_GUN, gun, "round")
        # the brass muzzle brake: two collars with a waist
        tube(g, [(tip - 0.45, br * 1.85), (tip - 0.27, br * 1.95), (tip - 0.2, br * 1.6), (tip - 0.13, br * 1.95), (tip, br * 1.85)]
             if not far else [(tip - 0.45, br * 1.9), (tip, br * 1.9)], y, z, n, P_GUN, brass, "round")
    else:
        tube(g, barrel_rings(x0 + sl - 0.02, tip, br * 1.15, br, steps), y, z, n, P_GUN, gun, "round")
        if not far:
            tube(g, [(tip - 0.17, br * 1.45), (tip + 0.0, br * 1.45)], y, z, n, P_GUN, brass, "round")
    if not far:
        # a brass band at the sleeve's end
        tube(g, [(x0 + sl - 0.07, br * 1.72), (x0 + sl + 0.05, br * 1.72)], y, z, n, P_GUN, brass, "round")
    return g


# ---------------------------------------------------------------------------
# Mountain: tall and angular
# ---------------------------------------------------------------------------


def plate(seed, i, pale=0.0):
    """The ochre of one plate: some lean to rust, weathering in soft patches."""
    rng = random.Random(seed * 1000 + i)
    tone = lerp3(OCHRE, OCHRE_PALE, pale + rng.uniform(0.0, 0.35))
    tone = lerp3(tone, RUST, rng.uniform(0.0, 0.3))
    return paint(tone, grime=0.5, ao_lo=0.38, noise=0.55, noise_to=RUST, seed=seed + i)


def mountain_hull(s, far):
    g = Geo()
    L, hw, deck = s["length"] / 2, s["width"] / 2, s["deck"]
    sd = s["seed"]
    running_gear(g, s, far, angular=True)
    tw = s["track_w"]
    inner = hw - 0.12 - tw
    # the hull: a high wedge between and over the tracks; a pointed glacis of two big plates
    # meeting in a ridge at the nose, a sloped back plate, the sides leaning in
    body_w = hw - 0.2
    pts = [
        Vector((L - 0.55, 0.0, 0.42)), Vector((L - 0.9, inner, 0.38)), Vector((L - 0.9, -inner, 0.38)),
        Vector((L + 0.0, 0.0, 0.85)), Vector((L - 0.35, body_w, 0.95)), Vector((L - 0.35, -body_w, 0.95)),
        Vector((L - 1.55, 0.0, deck)), Vector((L - 1.75, body_w - 0.36, deck)), Vector((L - 1.75, -body_w + 0.36, deck)),
        Vector((-L + 0.35, body_w - 0.36, deck)), Vector((-L + 0.35, -body_w + 0.36, deck)),
        Vector((-L + 0.05, body_w, deck - 0.45)), Vector((-L + 0.05, -body_w, deck - 0.45)),
        Vector((-L + 0.3, inner, 0.42)), Vector((-L + 0.3, -inner, 0.42)),
        Vector((L - 0.35, body_w, deck - 0.6)), Vector((L - 0.35, -body_w, deck - 0.6)),
    ]
    body = Geo()
    add_hull(body, pts, P_HULL, plate(sd, 0, 0.2), "flat")
    kit.merge(g, body if far else subdivided(body, 2))
    # the skirts: big sloped plates hanging over the tracks, in three sections with gaps, the
    # front one cut back at an angle
    secs = [(-L + 0.15, -L * 0.33), (-L * 0.33 + 0.08, L * 0.35), (L * 0.35 + 0.08, L - 0.35)]
    if far:
        secs = [(-L + 0.15, L - 0.35)]
    z_hi, z_lo = deck - 0.32, s["track_h"] * 0.7
    for k, (xa, xb) in enumerate(secs):
        for side in (1, -1):
            yi, yo = side * (body_w - 0.04), side * hw
            front_cut = 0.45 if k == len(secs) - 1 else 0.0
            back_cut = 0.3 if k == 0 else 0.0
            c = [Vector((xa + back_cut, yo, z_lo)), Vector((xb - front_cut, yo, z_lo)), Vector((xb, yi, z_hi)), Vector((xa, yi, z_hi))]
            t = Vector((0, side * 0.09, 0.02))
            corners = [c[0], c[1], c[2], c[3]]
            if side < 0:
                corners = [corners[1], corners[0], corners[3], corners[2]]
            # bottom face (the plate's inner side) then top face, each counter-clockwise
            sk = Geo()
            add_box(sk, [p - t for p in corners] + [p for p in corners], P_HULL, plate(sd, 10 + k * 2 + (side > 0), 0.1))
            kit.merge(g, sk if far else subdivided(sk, 1))
    hook = Vector((-L + 0.32, -(body_w - 0.45), deck + 0.02))
    lantern(g, hook, Vector((-0.42, 0.0, 0.0)), 0.9, far)
    if far:
        return g
    # stacked planks and rope swags
    for i in range(3):
        z = deck + 0.06 + i * 0.11
        board(g, (-L + 0.55, -hw * 0.62 + i * 0.03, z), (-L + 0.55, hw * 0.62 - i * 0.03, z), 0.32, 0.1, UP, P_FIT,
              paint(lerp3(WOOD, RUST_DARK, 0.15 * i), grime=0.0, ao_lo=0.5))
        board(g, (-L + 0.92, -hw * 0.6, z), (-L + 0.92, hw * 0.6, z), 0.3, 0.1, UP, P_FIT,
              paint(lerp3(WOOD, OCHRE, 0.1 * i), grime=0.0, ao_lo=0.5))
    swags(g, L, body_w, hw, z_hi, z_lo)
    # tool box on the right side of the deck
    box_at(g, (L - 2.0, body_w - 0.5, deck + 0.14), (0.9, 0.38, 0.28), P_FIT, paint(RUST, grime=0.0, ao_lo=0.45))
    return g


def swags(g, L, body_w, hw, z_hi, z_lo):
    """Rope hung in loops along the skirt plates (the board's bombard), lying on the plate."""
    rp = paint(ROPE, grime=0.0, ao_lo=0.5)
    anchors = [lerp(-L + 0.45, L - 0.9, k / 3) for k in range(4)]
    for side in (1, -1):
        yi = body_w - 0.04
        across = Vector((0.0, side * (hw - yi), z_lo - z_hi))
        nrm = Vector((0.0, side * (z_hi - z_lo), hw - yi)).normalized()
        for xa, xb in zip(anchors[:-1], anchors[1:]):
            pts = []
            for k in range(6):
                t = k / 5
                u = 0.06 + 0.42 * math.sin(math.pi * t)
                pts.append(Vector((lerp(xa, xb, t), side * yi, z_hi)) + across * u + nrm * 0.035)
            for a, b in zip(pts[:-1], pts[1:]):
                board(g, a, b, 0.07, 0.06, nrm, P_FIT, rp)


def lantern(g, hook, arm, scale=1.0, far=False):
    """A hanging lantern: a bracket arm from `hook` along `arm`, a short chain, a body with lit
    glass and a pointed roof."""
    met = metal(LANTERN_METAL)
    end = hook + arm
    w = 0.26 * scale
    hgt = 0.36 * scale
    if not far:
        board(g, hook, end, 0.05, 0.05, UP, P_FIT, met)
        board(g, end, end - Vector((0, 0, 0.12 * scale)), 0.03, 0.03, Vector((1, 0, 0)), P_FIT, met)
    top = end - Vector((0, 0, 0.12 * scale))
    body_c = top - Vector((0, 0, 0.06 * scale + hgt / 2))
    box_at(g, body_c, (w, w, hgt), P_FIT, glow(lerp3(LANTERN_GLASS, LANTERN_METAL, 0.3) if far else LANTERN_GLASS))
    if far:
        return
    # frame posts and the roof
    for sx, sy in ((1, 1), (1, -1), (-1, -1), (-1, 1)):
        box_at(g, body_c + Vector((sx * w / 2, sy * w / 2, 0)), (0.04, 0.04, hgt + 0.02), P_FIT, met)
    box_at(g, body_c - Vector((0, 0, hgt / 2 + 0.02)), (w + 0.06, w + 0.06, 0.05), P_FIT, met)
    roof_base = body_c + Vector((0, 0, hgt / 2))
    add_hull(g, [roof_base + Vector((sx * (w / 2 + 0.04), sy * (w / 2 + 0.04), 0)) for sx, sy in ((1, 1), (1, -1), (-1, -1), (-1, 1))]
             + [roof_base + Vector((0, 0, 0.13 * scale))], P_FIT, met)


def mountain_turret_shape(s, ring_p):
    """(base polygon, top polygon) of the faceted turret in model space: a wedge narrow at the
    front, wide and square at the back, the sides leaning in hard."""
    tx, deck = ring_p.x, s["deck"]
    l, w, h = s["turret_len"], s["turret_w"] / 2, s["turret_h"]
    f, b = l * 0.52, l * 0.48
    base = [(tx + f, 0.42 * w), (tx + f * 0.45, w), (tx - b, w * 0.94), (tx - b, -w * 0.94), (tx + f * 0.45, -w), (tx + f, -0.42 * w)]
    top = [(tx + f * 0.62, 0.34 * w), (tx + f * 0.3, w * 0.8), (tx - b + 0.08, w * 0.8), (tx - b + 0.08, -w * 0.8),
           (tx + f * 0.3, -w * 0.8), (tx + f * 0.62, -0.34 * w)]
    return [Vector((x, y, deck)) for x, y in base], [Vector((x, y, deck + h)) for x, y in top]


def mountain_turret(s, far, ring_p):
    g = Geo()
    sd = s["seed"]
    base, top = mountain_turret_shape(s, ring_p)
    tx, deck, h = ring_p.x, s["deck"], s["turret_h"]
    # a short vertical collar, then the leaning faces
    collar = [p + Vector((0, 0, 0.3)) for p in base]
    body = Geo()
    add_hull(body, base + collar + top, P_TURRET, plate(sd, 30, 0.35), "flat")
    kit.merge(g, body if far else subdivided(body, 1))
    _, gun_p, _ = pivots(s)
    # an angular mantlet block on the face
    mw, mh = (0.62, 0.5) if not s["heavy"] else (0.78, 0.6)
    mx0 = gun_p.x - 0.45
    pts = [Vector((mx0, sy * mw / 2, gun_p.z + sz * mh / 2)) for sy in (1, -1) for sz in (1, -1)]
    pts += [Vector((gun_p.x + 0.05, sy * mw * 0.36, gun_p.z + sz * mh * 0.36)) for sy in (1, -1) for sz in (1, -1)]
    add_hull(g, pts, P_TURRET, plate(sd, 31, 0.0), "flat")
    # canvas thrown over the turret's back half, hanging down both sides with a sagging hem
    canvas(g, s, ring_p, far)
    if s.get("periscope"):
        # the board's long-range tank: a tall angular periscope mast on the turret's back
        px = tx - s["turret_len"] * 0.25
        ph = s["periscope"]
        z0 = deck + h - 0.05
        add_hull(g, [Vector((px + dx, dy, z0)) for dx in (-0.2, 0.2) for dy in (-0.17, 0.17)]
                 + [Vector((px + dx, dy, z0 + ph)) for dx in (-0.13, 0.13) for dy in (-0.12, 0.12)], P_FIT, metal(PERISCOPE, 0.45))
        add_hull(g, [Vector((px + dx, dy, z0 + ph)) for dx in (-0.17, 0.3) for dy in (-0.16, 0.16)]
                 + [Vector((px + dx, dy, z0 + ph + 0.32)) for dx in (-0.17, 0.24) for dy in (-0.14, 0.14)], P_FIT, metal(PERISCOPE, 0.45))
        if not far:
            box_at(g, (px + 0.3, 0, z0 + ph + 0.17), (0.04, 0.22, 0.14), P_FIT, metal(GRILLE))
    # lanterns hang from the turret's back corners (the heavy carries two)
    sides = (1, -1) if s["heavy"] else (1,)
    for side in sides:
        hook = Vector((tx - s["turret_len"] * 0.48 + 0.1, side * s["turret_w"] * 0.42, deck + h * 0.75))
        lantern(g, hook, Vector((-0.25, side * 0.05, 0.0)), 1.0, far)
    if not far:
        # a hatch on top, front-right
        hx = tx + s["turret_len"] * 0.05
        add_hull(g, [Vector((hx + dx, -0.35 + dy, deck + h)) for dx in (-0.28, 0.28) for dy in (-0.25, 0.25)]
                 + [Vector((hx + dx, -0.35 + dy, deck + h + 0.08)) for dx in (-0.22, 0.22) for dy in (-0.19, 0.19)], P_TURRET,
                 plate(sd, 33, 0.3))
    return g


def canvas(g, s, ring_p, far):
    """Canvas thrown over the turret's back half: rows of points cast onto the turret's faces
    from around its long axis, lifted off them, the hem sagging between the ends, uneven
    folds across it; a hem and end strips give the cloth a thickness."""
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromPolygons([p.copy() for p in g.v], list(g.f), all_triangles=True)
    deck, h = s["deck"], s["turret_h"]
    tx, tl = ring_p.x, s["turret_len"]
    zc = deck + h * 0.42
    x_back = tx - tl * 0.48 + 0.12  # inside the top's back edge (the back face leans in)
    x_front = x_back + tl * 0.46
    cols = 2 if far else 7
    n_rows = 7 if far else 9
    rows = []
    for i in range(cols + 1):
        t = i / cols
        x = lerp(x_back, x_front, t)
        sag = math.sin(math.pi * t)
        # from straight up to past the horizontal, so it hangs down the sides; the hem uneven
        phi_max = 1.95 - 0.28 * sag + (0.0 if far else 0.1 * (kit.hash01(s["seed"], i, 5) - 0.5))
        fold = 0.0 if far else 0.07 * kit.hash01(s["seed"], i, 9) ** 1.5
        row = []
        for k in range(n_rows):
            phi = phi_max * (2.0 * k / (n_rows - 1) - 1.0)
            d = Vector((0.0, math.sin(phi), math.cos(phi)))
            o = Vector((x, 0.0, zc)) + d * 4.0
            hit, nrm, _, _ = bvh.ray_cast(o, -d, 6.0)
            if hit is None:
                hit, nrm = Vector((x, 0.0, zc)) + d * 0.5, d
            lift = (0.08 if far else 0.06) + (fold if 0 < k < n_rows - 1 else fold * 0.5)
            row.append(hit + nrm * lift)
        rows.append(row)
    axis_c = lambda m: Vector((m.x, 0.0, zc))
    cv = paint(CANVAS, grime=0.0, ao_lo=0.45, noise=0.5, noise_to=CANVAS_DARK, seed=s["seed"] + 50)
    strip(g, rows, P_FIT, cv, axis_c)
    inner = lambda p: p - (p - Vector((p.x, 0.0, zc))).normalized() * 0.045
    for idx in (0, -1):
        hem = [r[idx] for r in rows]
        strip(g, [hem, [inner(p) for p in hem]], P_FIT, cv, lambda m: Vector((m.x, 0.0, m.z + 1.0)))
    for r, d in ((rows[0], -1.0), (rows[-1], 1.0)):
        strip(g, [r, [inner(p) for p in r]], P_FIT, cv, lambda m, d=d: m - Vector((d, 0, 0)))
    if not far:
        # a rope tie over the middle
        rp = paint(lerp3(ROPE, CANVAS_DARK, 0.3), grime=0.0, ao_lo=0.45)
        for k in (cols // 2,):
            r = rows[k]
            for a, b in zip(r[:-1], r[1:]):
                mid = (a + b) / 2
                n = (mid - Vector((mid.x, 0.0, zc))).normalized()
                board(g, a + n * 0.025, b + n * 0.025, 0.07, 0.04, n, P_FIT, rp)


def tube(g, x_r, y, z, n, part, shader, nmode="flat", phase=0.0):
    """A closed tube along +X through (y, z): rings at (x, r) in order, capped at both ends.
    Intermediate rings keep vertices along the length, so occlusion at the ends (the mantlet,
    the muzzle brake) does not darken a whole barrel."""
    rings = []
    for x, r in x_r:
        rings.append([Vector((x, y + math.cos(phase + TAU * i / n) * r, z + math.sin(phase + TAU * i / n) * r)) for i in range(n)])
    axis = lambda m: Vector((m.x, y, z))
    strip(g, rings, part, shader, axis, close=True, nmode=nmode)
    for ring_pts, sgn in ((rings[0], -1.0), (rings[-1], 1.0)):
        c = sum(ring_pts, Vector((0, 0, 0))) / n
        ci = g.vert(c, part)
        ids = [g.vert(p, part) for p in ring_pts]
        for i in range(n):
            g.tri(ci, ids[i], ids[(i + 1) % n], shader, "flat", outward=Vector((sgn, 0, 0)))


def barrel_rings(x0, x1, r0, r1, steps):
    return [(lerp(x0, x1, k / steps), lerp(r0, r1, k / steps)) for k in range(steps + 1)]


def mountain_gun(s, far, gun_p):
    g = Geo()
    n = 8  # faceted, never round
    ph = TAU / 16
    gun = paint(OLIVE, grime=0.0, ao_lo=0.5)
    dark = paint(OLIVE_DARK, grime=0.0, ao_lo=0.5)
    br = s["barrel_r"]
    y, z = 0.0, gun_p.z
    x0 = gun_p.x - 0.1
    tip = gun_p.x + s["barrel"]
    sl = s["sleeve"]
    steps = 1 if far else max(2, int(s["barrel"] / 0.7))
    tube(g, barrel_rings(x0, x0 + sl, br * 1.8, br * 1.6, 1 if far else 2), y, z, n, P_GUN, dark, "flat", ph)
    if far:
        tube(g, barrel_rings(x0 + sl - 0.02, tip, br * 1.12, br, 2), y, z, n, P_GUN, gun, "flat", ph)
    else:
        tube(g, barrel_rings(x0 + sl - 0.02, tip - 0.2, br * 1.12, br, steps), y, z, n, P_GUN, gun, "flat", ph)
        # a squared muzzle collar
        tube(g, [(tip - 0.24, br * 1.5), (tip, br * 1.5)], y, z, 4, P_GUN, dark, "flat", TAU / 8)
    return g


# ---------------------------------------------------------------------------
# Build, export, check
# ---------------------------------------------------------------------------


def build_kind(kind, far):
    """[(name, geo, origin)] for hull, turret and gun, shading finalized, plus the muzzle point."""
    s = SPECS[kind]
    ring_p, gun_p, tip = pivots(s)
    if s["faction"] == "fleet":
        hull = fleet_hull(s, far)
        turret = fleet_turret(s, far, ring_p)
        gun = fleet_gun(s, far, gun_p)
    else:
        hull = mountain_hull(s, far)
        turret = mountain_turret(s, far, ring_p)
        gun = mountain_gun(s, far, gun_p)
    # occlusion stays on its side of the turret ring: the hull alone on the ground, the turret
    # and gun together on a plane at the deck
    kit.finalize([hull], 0.0, 1.2)
    kit.finalize([turret, gun], s["deck"] - 0.01, 0.8)
    for geo in (hull, turret, gun):
        unjitter(geo)
    return [("hull", hull, Vector((0, 0, 0))), ("turret", turret, ring_p), ("gun", gun, gun_p)], tip


def unjitter(geo):
    """props.finalize varies each face's colour by a few per cent (faceted rock and wood);
    curved steel (smooth, round, soft normals) reads cleaner without it."""
    n = len(geo.f)
    for i, nm in enumerate(geo.nmode):
        if nm in ("smooth", "round", "soft"):
            j = kit.face_jitter(i, 0.035, n)
            for k in range(3):
                geo.colours[3 * i + k] = mul3(geo.colours[3 * i + k], 1.0 / j)


_BUILT = {}


def built(kind, far=False):
    if (kind, far) not in _BUILT:
        _BUILT[(kind, far)] = build_kind(kind, far)
    return _BUILT[(kind, far)]


def make_tank(kind, far=False, prefix=""):
    """Blender objects for one tank: hull, turret (child of hull), gun (child of turret), muzzle
    (an empty, child of gun). Returns (root, objects)."""
    parts, tip = built(kind, far)
    objs = {}
    for name, geo, origin in parts:
        objs[name] = kit.make_object(prefix + name, geo, origin)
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
        if names_ != ["gun", "hull", "muzzle", "turret"]:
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
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


# ---------------------------------------------------------------------------
# Check renders
# ---------------------------------------------------------------------------

BOARD_YAW = math.radians(212.0)  # the boards' three-quarter view: the gun towards the viewer's left


def place(kind, loc, yaw=0.0, far=False, prefix=""):
    root, objs = make_tank(kind, far, prefix)
    root.matrix_world = Matrix.Translation(Vector(loc)) @ Matrix.Rotation(yaw, 4, "Z")
    bpy.context.view_layer.update()
    return objs


def _patch(name, loc, size):
    obj = kit.plane(name, 0.03, hexc("#a2845a"), size / 2)
    obj.location = (loc[0], loc[1], 0.0)
    return obj


def render_checks(cam, kinds):
    os.makedirs(SHOT_DIR, exist_ok=True)
    for kind in kinds:
        objs = place(kind, (0, 0, 0), BOARD_YAW, prefix="a_")
        kit.frame_camera(cam, objs, elevation=38.0, res=(1400, 1000), margin=1.15)
        kit.render(os.path.join(SHOT_DIR, kind + "_close.png"))
        remove_tank(objs)
        objs = place(kind, (0, 0, 0), BOARD_YAW + math.pi, prefix="b_")
        kit.frame_camera(cam, objs, elevation=38.0, res=(1400, 1000), margin=1.15)
        kit.render(os.path.join(SHOT_DIR, kind + "_back.png"))
        remove_tank(objs)
        objs = place(kind, (-6, 0, 0), BOARD_YAW, prefix="n_") + place(kind, (6, 0, 0), BOARD_YAW, far=True, prefix="f_")
        kit.frame_camera(cam, objs, elevation=50.0, res=(1600, 800), margin=1.08)
        kit.render(os.path.join(SHOT_DIR, kind + "_near_far.png"))
        remove_tank(objs)
    if set(kinds) != set(KINDS):
        return
    # the four in a row at the boards' angle, fleet left, mountain right
    objs = []
    for i, kind in enumerate(KINDS):
        objs += place(kind, ((i - 1.5) * 9.5, (i % 2) * 2.0, 0), BOARD_YAW, prefix="l%d_" % i)
    kit.frame_camera(cam, objs, elevation=38.0, res=(2000, 900), margin=1.06)
    kit.render(os.path.join(SHOT_DIR, "tanks_lineup.png"))
    # top-down at the game's angle, heading 0 (the gun along +X, to the right)
    for o in objs:
        if o.parent is None:
            o.rotation_euler = (0, 0, 0)
    bpy.context.view_layer.update()
    kit.frame_camera(cam, objs, elevation=50.0, res=(2000, 900), margin=1.06)
    kit.render(os.path.join(SHOT_DIR, "tanks_lineup_game.png"))
    remove_tank(objs)
    # the game camera on a phone (844 x 390 at DPR 2): a skirmish of both factions on grass and
    # earth, at the near zoom, the default view, a medium zoom and the overview
    patch = _patch("earth", (6.0, 4.0), 26.0)
    layout = [("tank_fleet_light", -16, -6, 0.3), ("tank_fleet_light", -19, 3, 0.1), ("tank_fleet_heavy", -10, -1, 0.2),
              ("tank_fleet_light", -13, 9, -0.2), ("tank_fleet_heavy", -22, -11, 0.4),
              ("tank_mountain_light", 9, -4, math.pi - 0.25), ("tank_mountain_light", 14, 5, math.pi + 0.1),
              ("tank_mountain_heavy", 4, 6, math.pi - 0.1), ("tank_mountain_light", 17, -9, math.pi + 0.3),
              ("tank_mountain_heavy", 21, 1, math.pi)]
    objs = []
    for i, (kind, x, y, yaw) in enumerate(layout):
        objs += place(kind, (x, y, 0), yaw, prefix="g%d_" % i)
    for width in (40, 130, 300, 1100):
        kit.game_camera(cam, (0.0, 0.0, 0.0), float(width), res=(1688, 780))
        kit.render(os.path.join(SHOT_DIR, "game_w%d.png" % width))
    remove_tank(objs)
    objs = []
    for i, (kind, x, y, yaw) in enumerate(layout):
        objs += place(kind, (x, y, 0), yaw, far=True, prefix="gf%d_" % i)
    for width in (130, 300, 1100):
        kit.game_camera(cam, (0.0, 0.0, 0.0), float(width), res=(1688, 780))
        kit.render(os.path.join(SHOT_DIR, "game_w%d_far.png" % width))
    remove_tank(objs)
    bpy.data.objects.remove(patch, do_unlink=True)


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
