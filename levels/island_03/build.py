"""island_03: the tiny island, island 02's design at about two thirds of its length and width,
for still shorter matches (docs/superpowers/specs/2026-12-04-island-03-tiny-level-design.md).

About 370 m of land from west to east and 195 m from north to south, in a 450 x 280 m level.
The fleet's bay base lies at the west end beside the bay; the mountain faction's massif base
at the east end, under the granite massif. Half-turn symmetry about CENTRE (225, 140): every
feature that matters has a twin (twin(p) = 2 * CENTRE - p), and the east side's ramps, routes,
woods, pools and sites are made from the west side's by that turn, so they cannot drift apart.
The stream is the gorge's twin line. The looks differ on purpose: the bay and tall pines in the
west, granite, the massif and round-crowned trees in the east.

Build: Blender --background --factory-startup --python tools/blender/build_level.py -- island_03

Where things are (x, z; the camera looks north, along -z):

    Fleet Bay       bay base (94, 140), the bay (63, 137) west of it, the fisherman's hut on
                    the bay's north-east shore
    The Massif      massif base (356, 140), the massif (370, 80) north of it, on the island's
                    north-east corner, which bulges out to carry it
    The Tableland   the central plateau, (225, 140), about 70 x 58 m between its face middles,
                    about 10.5 m above its foot; cliff faces all round and a rim of broken rock
                    along the crest of its pale, dry top, so it reads as a table with clear
                    edges; the signal tower ruin (225, 121) by the capture ring (225, 140, the
                    centre itself); two ramps: the west traverse (a spur up the west face from
                    its south-west foot, over the north-west corner) and its twin
    Old Bridge      (260, 76): the gorge runs from the Tableland's north rim to the north
                    coast through a low spur; the north route crosses it only here
    The Ford        (190, 204), the bridge's twin: the stream runs from a spring under the
                    Tableland's south face to the south beach; the south route crosses it
                    only here
    Mud pools       two shallow pools with standing water, (150, 108) and its twin (300, 172),
                    each in a muddy low between the north (south) and the centre route, away
                    from the stream, the gorge and the sea
    Westwood        (124, 199), tall pines, and Eastwood (326, 81), round-crowned trees: each
                    one closed wood with a clearing inside where two or three tanks hide, a
                    lane into it from the south (north) route, which skirts the wood

Routes (paths, graded by lf.path):

    north   bay -> north-east -> along the Tableland's north side -> the Old Bridge -> past
            Eastwood -> massif                                       ROUTE_N_*
    centre  bay -> east -> the west traverse's foot -> over the Tableland past the capture
            ring -> the east traverse -> massif                     ROUTE_C_*
    south   the north route turned about CENTRE: bay -> past Westwood -> the Ford -> along
            the south side -> massif                                ROUTE_S_*

Sites (level.json "sites"): two build pads by each base, the capture ring by the signal tower,
one resource site per side (by each wood). None lies where the plateau hides it from the camera.

Fairness by construction: the grid is symmetric node for node under the half-turn (450 x 280
m at 0.5 m), so the plain and its earth patches are made symmetric outright, the ground round
the two ramps' feet is made the same, and the east pool, the east tor, Eastwood and every fill
group's twin are copies of the west ones turned about CENTRE (twin_copy, twin_trees). What
differs on purpose (the bay, the massif, the bridge's spur, the coasts) lies away from the
routes' decisive stretches. The room behind each base where a Workshop goes is made a twin too
(BAY_ROOM, BAY_TOR; t68): the computer builds its Workshop on the placeable ground furthest from
the enemy, and with the rooms unlike the bay base's Workshop stood hidden and the massif base's on
the enemy's way in.

Order: the outline and the sea, the plain with damped rises (made symmetric) and the bridge's
spur, earth patches (made symmetric), the bases, the coast sections and the bay, the west pool
and its twin, the massif, the ramps' feet made alike, the stream (before the plateau: its
spring lies under the south face), the Tableland with its ramps, its top and rim painted, the
gorge, the bridge, the paths, the hut and the tower, the sites, the rocks (the inland tor and
its twin), the woods (Eastwood the twin of Westwood) and the fill groups with their twins; then
the trees too close to a path's centre line or to another trunk are taken out and the woods'
clearings and lanes cut. level.erode() and level.fill_detail() follow (build_level.py).

Review views:

    opening view (the Old Bridge)   ?level=island_03            (level.json "view")
    overview                        ?level=island_03&view=225,140,450
    the Tableland                   ?level=island_03&view=225,150,130
    bay base                        ?level=island_03&view=104,140,110
    massif base                     ?level=island_03&view=346,140,110
    the twin Workshop rooms         ?level=island_03&view=90,87,70 and ?level=island_03&view=360,193,70
    the tor south-west of the bay   ?level=island_03&view=80,192,70
"""

import math

import numpy as np

from kit import landforms as lf
from level_lib import HEIGHT_CELL, distance_to, smoothstep
from island_lib import (clear_routes, closed_spline, curvy, drop_misplaced_pines, land_mask, max_grade, section,
                        signed_distance, thin_trunks, wander, waterline)

SIZE = (450, 280)
ORIGIN = (0, 0)

CENTRE = (225.0, 140.0)


def twin(p):
    """The point's twin under the level's half-turn about CENTRE."""
    return (2.0 * CENTRE[0] - p[0], 2.0 * CENTRE[1] - p[1])


def twins(points):
    return [twin(p) for p in points]


PLAIN = 2.2  # the plain under the swells and the rises; the water is at 0
SEA = -6.0
BAY_BASE = (94.0, 140.0)
BAY = (63.0, 137.0)
BAY_RADIUS = 21.0
MASSIF_BASE = twin(BAY_BASE)  # (356, 140)
MASSIF = (370.0, 80.0)
MASSIF_SCALE = 0.85

# The island's outline (island 02's at two thirds), walking with the land on the left: the
# south coast eastwards, the east coast northwards, the north coast westwards, the west coast
# southwards (a closed loop; smoothed by a closed spline, then wandered).
OUTLINE = [
    (48, 188), (66, 211), (93, 225), (124, 229), (154, 225), (182, 233), (212, 237), (242, 233), (272, 228),
    (300, 233), (329, 231), (358, 221), (382, 207),
    (400, 181), (408, 151), (407, 120), (402, 90),
    (386, 62), (356, 50), (320, 52), (290, 48), (262, 51), (237, 45), (212, 51), (186, 59), (162, 52), (136, 49),
    (109, 55), (82, 69),
    (61, 91), (49, 113), (44, 140), (44, 165),
]

# Coast sections along the outline: (kind, from, to[, cliff height]) by the nearest outline
# points; consecutive sections overlap so their faded ends meet.
COAST = [
    ("beach", (44, 156), (105, 228)),
    ("slope", (92, 225), (154, 225)),
    ("beach", (142, 227), (212, 237)),  # the south beach at the stream's mouth
    ("slope", (198, 237), (292, 231)),
    ("beach", (278, 231), (350, 224)),
    ("slope", (338, 225), (406, 137)),
    ("cliff", (406, 144), (352, 50), 6.0),  # granite cliffs round the massif's corner
    ("slope", (364, 54), (305, 49)),
    ("beach", (314, 51), (238, 45)),  # the north beach at the gorge's mouth
    ("slope", (250, 48), (142, 51)),
    ("beach", (153, 52), (44, 172)),
]

# -- the Tableland (the outline marks the middle of the face; ramps run from foot to top) --

# Point-symmetric about CENTRE, the west and north faces drawn, the rest turned: island 02's
# outline at two thirds.
_TABLE_HALF = [(190, 159), (195, 150), (191, 141), (197, 132), (194, 123), (201, 116), (209, 110), (218, 115),
               (226, 118), (235, 112), (244, 110), (252, 115)]
TABLELAND = _TABLE_HALF + twins(_TABLE_HALF)
TABLELAND_TOP = 13.8  # metres above the sea: about 10.5 m above its foot
PLAIN_FOOT = 2.5  # metres: about the ground round the plateau's feet, to size its faces (face_width)
TABLE_CALM = (60.0, 100.0)  # metres from CENTRE over which the broad rises come in (an even foot)
TOP_DRY = 0.8  # dry grass on the top, so the top reads apart from the plain round it
RIM_WIDTH, RIM_ROCK = 2.0, 0.7  # metres inside the crest painted with broken rock, and how much
RIM_RAMP_GAP = 7.0  # metres either side of a ramp's centre line where the rim stays open
SHOULDER, SHOULDER_GRASS = 16.0, 0.6  # metres from a ramp's centre line painted green, and how much
# The west traverse: from its foot north of the stream, north along the west face, built out
# from it, over the north-west corner onto the top. About 90 m for 10 m of rise.
RAMP_W = [(178, 182), (183, 164), (187, 148), (189, 134), (192, 122), (197, 113), (205, 110), (212, 117)]
RAMP_E = twins(RAMP_W)
FOOT_EVEN = (12.0, 24.0)  # metres round each ramp's foot where the ground is made the same as its twin's
RAMP_WIDTH = 8.0
RAMP_EDGE = (6.5, 12.0)  # metres from a ramp's centre line: the band of rock along its sides
RAMP_EDGE_RAISED = 1.0  # metres above the ground before the plateau: where the band starts
RAMP_EDGE_ROCK = 0.95  # rock share in the band (navigation blocks above 0.5)
RAMP_MAX_GRADE = 0.16

# The stream from its spring under the Tableland's south face, past the ford, to the south
# beach (downstream order); the gorge is its twin line, from inside the north rim to the north
# coast.
STREAM = [(210, 165), (208, 180), (201, 191), (194, 199), (190, 204), (189, 214), (188, 226), (187, 240),
          (186, 262)]
FORD = (190.0, 204.0, 8.0)
STREAM_WIDTH = 4.5
SPRING_DRY = 8.0  # metres round the spring where a shallow pool left under the face is lifted dry
GORGE = twins(STREAM)
GORGE_DEPTH = 30.0  # deeper than any ground beside it: the floor lies at landforms.GORGE_FLOOR, wet
GORGE_WIDTH = 8.0
# The low spur the gorge cuts through before the coast carries the bridge's ends a few metres up.
SPUR = [(258, 90), (260, 76), (261, 62)]
SPUR_RISE = 4.0
SPUR_FLAT, SPUR_FADE = 10.0, 36.0
INLAND_RISE = (4.0, 20.0)  # metres inland over which the spur's rise comes in
BRIDGE = (260.0, 76.0)  # the deck's middle (twin of the ford); the deck runs along x (rot 0), 22 m long
BRIDGE_HALF = 11.0
BRIDGE_STRIP = 2.5
BRIDGE_APPROACH = 4.0
BRIDGE_LIFT = 0.05

# The mud pools: a muddy low with a shallow basin carved under it first, so its floor dips
# just below navigation's water level (0.3 m) into standing water, never below POOL_FLOOR (the
# spec asks for -0.1 m at the lowest; the level check's water-depth rule for -0.15).
POOLS_WEST = [((150.0, 108.0), 0.4, 0.55, 3522)]  # (x, z), rot, scale, seed
POOLS = POOLS_WEST + [(twin(p), rot + math.pi, sc, seed) for p, rot, sc, seed in POOLS_WEST]  # the east one a copy
POOL_GROUND = 0.75  # metres: the ground the low is sunk from (its floor about 0.5 m lower)
POOL_REACH = (14.0, 30.0)  # metres from the pool's centre over which the ground returns to the plain
POOL_LOW = 0.2  # metres: the mean of the floor's muddiest part after sinking (water below 0.3)
POOL_TWIN, POOL_TWIN_BLEND = 36.0, 8.0  # metres round a pool copied onto its twin, the last of them blended
POOL_FLOOR = 0.02  # the lowest the floor may lie (the level check's water-depth rule: well above -0.15)

# -- routes (every point by hand; the south route and the east halves are turned copies) --
BAY_TRUNK = (106.0, 141.0)
ROUTE_N_WEST = curvy([BAY_BASE, BAY_TRUNK, (106, 128), (111, 114), (120, 101), (134, 91), (150, 85), (168, 83),
                      (186, 84), (204, 82), (220, 80), (234, 77), (245, 76)], 3470)
ROUTE_N_EAST = curvy([(275, 76), (286, 79), (300, 86), (312, 97), (322, 109), (330, 121), (338, 133),
                      twin(BAY_TRUNK), MASSIF_BASE], 3471)
# The south route: the north route turned, in two paths that end on the stream's banks either
# side of the ford (a path over the ford would grade its crest into a road).
_ROUTE_S = twins(list(reversed(ROUTE_N_WEST + ROUTE_N_EAST)))
ROUTE_S_WEST = [p for p in _ROUTE_S if p[0] < FORD[0] - 15] + [(FORD[0] - 9, FORD[1])]
ROUTE_S_EAST = [(FORD[0] + 9, FORD[1])] + [p for p in _ROUTE_S if p[0] > FORD[0] + 15]
# The centre route: east from the base to the west traverse's foot; over the top past the
# capture ring; the east half turned.
ROUTE_C_WEST = curvy([BAY_BASE, BAY_TRUNK, (114, 144), (130, 148), (146, 156), (160, 166), (170, 176), (178, 182)],
                     3472)
_TOP_HALF = [(212, 117), (215, 127), (220, 136)]
ROUTE_C_TOP = curvy(_TOP_HALF + [(225, 140)] + twins(list(reversed(_TOP_HALF))), 3474)
ROUTE_C_EAST = twins(list(reversed(ROUTE_C_WEST)))

# -- sites --
SITES_WEST = [
    ("build_pad", 118.0, 126.0, 8.0), ("build_pad", 100.0, 168.0, 8.0),
    ("resource", 150.0, 210.0, 6.0),  # by Westwood
]
SITES = SITES_WEST + [(k, *twin((x, z)), r) for k, x, z, r in SITES_WEST] + [("capture", 225.0, 140.0, 12.5)]
TOWER = (225.0, 121.0)  # the signal tower ruin, just north of the capture ring

# -- woods: (x, z, radius, count) groups; one family per wood, every group by hand --
# Westwood: tall pines in overlapping groups so the canopy closes; Eastwood is its twin, the
# same trees turned about CENTRE as round-crowned ones (build: twin_trees). A clearing at
# WOOD_CLEARING and a lane into it (WOOD_LANE) are cut out afterwards, both twinned.
WESTWOOD = [(112, 186, 8.0, 18), (126, 182, 8.0, 18), (140, 190, 8.0, 17), (108, 200, 8.0, 17),
            (122, 198, 8.0, 16), (136, 206, 8.0, 17), (118, 212, 7.0, 14), (100, 190, 6.0, 10)]
WOOD_CLEARING = ((124.0, 199.0), 7.0)  # twinned: where two or three tanks hide inside the wood
WOOD_LANE = ((124.0, 199.0), (147.0, 188.0), 3.4)  # the way in from the south route: from, to, half width
WOODS = [
    ("Westwood", [(x, z, r, "tall", n) for x, z, r, n in WESTWOOD]),
    ("tall pines on the north coast", [(112, 70, 7.0, "tall", 8), (170, 64, 7.0, "tall", 8)]),
    ("tall pines on the west coast", [(66, 104, 7.0, "tall", 8)]),
    ("round-crowned groups by the south-east coast", [(330, 214, 7.0, "dense", 9), (384, 178, 7.0, "dense", 8)]),
]
HUT_DIR = (-0.86, -0.5)  # from the bay base towards the fisherman's hut's stretch of shore
HUT_SCALE = 1.4

TORS_WEST = [((164.0, 132.0), 3706)]
TOR_TWIN, TOR_TWIN_BLEND = 18.0, 5.0  # metres round a tor copied onto its twin, the last of them blended
COAST_ROCKS = [((128.0, 222.0), (0.0, 1.0), 3721), ((232.0, 228.0), (0.0, 1.0), 3722),
               ((320.0, 222.0), (0.0, 1.0), 3723), ((392.0, 120.0), (1.0, 0.0), 3724),
               ((222.0, 52.0), (0.0, -1.0), 3726), ((150.0, 56.0), (0.0, -1.0), 3727),
               ((56.0, 184.0), (-1.0, 0.3), 3729)]
MASSIF_ROCKS = [("massif_small", (388.0, 170.0), 0.7, 3713)]
# Room for a Workshop behind each base, twins (t68, story 17: the computer builds its Workshop on the
# placeable ground furthest from the enemy HQ, so that ground must be the same behind both bases).
# Behind the massif base, south of it, lies open ground; the bay base gets its twin north of it (the
# ground and the pines there copied from the massif's side, no coast rock on it). South-west of the bay base lay
# open ground whose twin is the massif itself: a tor stands there now.
BAY_ROOM = twin((362.0, 194.0))  # (88, 86)
BAY_ROOM_REACH, BAY_ROOM_BLEND = 24.0, 6.0
BAY_TOR = ((80.0, 192.0), 3731)

# fill_woods: a few rule-placed groups between the woods, so no open field is bare (west half,
# each with its twin).
FILL_STEP = 26.0  # metres between candidates
FILL_ROAD = 10.0
FILL_COAST = 30.0  # metres from the coast: tall pines on the east side too
FILL_APART = 26.0  # metres from a tree of the other family
FILL_WOODED = 12.0
FILL_MARGIN = 24.0
FILL_JITTER = 0.4
FILL_MIN_HEIGHT = 1.0
FILL_MAX_SLOPE = 0.45
FILL_SHORE_MIN = 7.0
FILL_SITE = 10.0
FILL_BASE = 28.0
FILL_STREAM = 8.0  # metres from the stream's line and the gorge's
FILL_RAMP_FOOT = 18.0  # metres round each ramp's foot: open approaches
FILL_TABLE = 46.0  # metres from CENTRE: nothing on or right under the Tableland
FILL_POOL = 22.0  # metres from a pool's centre: kept open
FILL_SINGLES = 0.1
FILL_SINGLE_HEIGHT = (11.0, 16.0)
FILL_RADIUS = (5.0, 7.0)
FILL_COUNT = (5, 7)
TRUNK_GAP = 2.6
ROUTE_CLEAR = 3.6
OPENING_VIEW = (258.0, 96.0, 130.0)  # level.json "view": the Old Bridge over the gorge, the sea above


# -- the build -----------------------------------------------------------------------

def build(level):
    loop = wander(closed_spline(OUTLINE, 1.0), seed=3400, slow=5.0, fast=2.0, slow_size=36.0, fast_size=12.0)
    land = land_mask(level, loop)
    s = signed_distance(level, land)
    X, Z = level.grid_xz()

    # The plain, gentle swells and broad rises of a few metres, damped round the Tableland so
    # its foot is even; the bridge's spur; then the sea beyond the outline.
    rise = 2.8 * np.tanh(lf.fbm(X, Z, lf.Rand(3401, "rises").seed(), 70.0, 3) / 0.45) + 0.8
    calm = smoothstep(*TABLE_CALM, np.hypot(X - CENTRE[0], (Z - CENTRE[1]) * 1.2))
    bay_d = np.hypot(X - BAY[0], Z - BAY[1])
    low = smoothstep(60.0, 90.0, bay_d)
    level.raise_grid(np.full(level.height.shape, PLAIN)
                     + np.clip(rise, -0.6, None) * smoothstep(14.0, 40.0, s) * low * (0.2 + 0.8 * calm))
    lf.swells(level, seed=3402, amplitude=0.5)
    # The plain made symmetric under the half-turn (the grid is symmetric node for node): the
    # mean of the ground and its twin's, so neither side's open ground is rougher or slower.
    h = level.height
    level.raise_grid(0.5 * (h + h[::-1, ::-1]), "set")
    spur_d = np.full(X.shape, 1e9)
    for (ax, az), (bx, bz) in zip(SPUR[:-1], SPUR[1:]):
        ux, uz = bx - ax, bz - az
        t = np.clip(((X - ax) * ux + (Z - az) * uz) / (ux * ux + uz * uz), 0.0, 1.0)
        spur_d = np.minimum(spur_d, np.hypot(X - ax - t * ux, Z - az - t * uz))
    level.raise_grid(SPUR_RISE * (1.0 - smoothstep(SPUR_FLAT, SPUR_FLAT + SPUR_FADE, spur_d)) * smoothstep(*INLAND_RISE, s))
    level.raise_grid(2.7 + 60.0 * smoothstep(64.0, 84.0, bay_d), "min")  # low ground round the bay
    level.raise_grid(SEA - SEA * smoothstep(-20, -1, s) + 2.6 * smoothstep(-2, 10, s) + 60.0 * smoothstep(10, 28, s),
                     "min")

    lf.earth_patches(level, seed=3403, cover=0.1, dry=0.08)
    # The patches made symmetric too (earth is faster than grass): each weight the larger of
    # its own and its twin's, renormalised.
    g = level.ground
    sym = np.maximum(g, g[::-1, ::-1])
    g[...] = sym / np.maximum(sym.sum(axis=2, keepdims=True), 1e-12)

    level.base("bay", *BAY_BASE, 12)
    level.base("massif", *MASSIF_BASE, 12)

    for i, sec in enumerate(COAST):
        kind, a, b = sec[:3]
        pts = section(loop, a, b)
        if kind == "beach":
            lf.beach(level, pts, seed=3410 + i)
        elif kind == "slope":
            lf.coast_slope(level, pts, seed=3410 + i)
        else:
            lf.cliff(level, pts, sec[3], seed=3410 + i)
    lf.bay(level, *BAY, BAY_RADIUS, seed=3430)
    twin_copy(level, *twin(BAY_ROOM), BAY_ROOM_REACH, BAY_ROOM_BLEND, {"props": [], "decals": []})

    # The west pool: the ground round it sunk to POOL_GROUND, then a muddy low in it, whose
    # floor lies about half a metre lower: standing water in mud, shallow, on its own. The
    # east pool is its exact twin: its ground, paint, props and decals turned about CENTRE
    # (the grid is symmetric node for node), so neither base has the slower pool.
    for (x, z), rot, sc, seed in POOLS_WEST:
        d = np.hypot(X - x, Z - z)
        level.raise_grid(np.where(d < POOL_REACH[1] + 2.0, POOL_GROUND + 3.0 * smoothstep(*POOL_REACH, d), np.nan), "min")
        low = lf.mud_low(level, x, z, rot=rot, scale=sc, seed=seed)
        # The low's mud sinks further where it is thickest, so its floor dips to POOL_LOW:
        # the sheets of standing water follow the mud's own ragged outline.
        g = np.clip(level.ground, 0.0, None)
        mud = g[..., 4] / np.maximum(g.sum(axis=2), 1e-12)
        near = d < POOL_REACH[1]
        core = near & (mud > 0.9)
        lift = float(level.height[core].mean()) - POOL_LOW
        level.raise_grid(np.where(near, level.height - lift * mud ** 1.5, np.nan), "set")
        level.raise_grid(np.where(near, POOL_FLOOR, np.nan), "max")
        twin_copy(level, x, z, POOL_TWIN, POOL_TWIN_BLEND, low)

    m = lf.massif(level, *MASSIF, seed=3431, scale=MASSIF_SCALE)
    to_base = math.atan2(MASSIF_BASE[1] - MASSIF[1], MASSIF_BASE[0] - MASSIF[0])
    off = abs(math.atan2(math.sin(to_base - m["spur_dir"]), math.cos(to_base - m["spur_dir"])))
    assert off < 0.6, f"the massif's spur points {off:.2f} rad away from the massif base"

    # The ground round the two ramps' feet made alike: the bridge's spur lifts the east foot
    # a few metres, so both take the lower of the two (the grid is symmetric node for node
    # under the half-turn), and both ramps climb the same height.
    h = level.height
    window = np.zeros(h.shape)
    for fx, fz in (RAMP_W[0], RAMP_E[0]):
        window = np.maximum(window, 1.0 - smoothstep(*FOOT_EVEN, np.hypot(X - fx, Z - fz)))
    level.raise_grid(np.where(window > 0, h + window * (np.minimum(h, h[::-1, ::-1]) - h), np.nan), "set")

    # The stream before the plateau: its spring lies under the south face.
    st = lf.stream(level, STREAM, width=STREAM_WIDTH, seed=3454, fords=[FORD])

    spur = {"width": RAMP_WIDTH, "style": "spur"}
    before = level.height.copy()
    table = lf.plateau(level, TABLELAND, TABLELAND_TOP - foot_ground(level, TABLELAND, face_width(TABLELAND_TOP)),
                       [RAMP_W + [spur], RAMP_E + [spur]], edge="cliff", seed=3450)
    print(f"island_03: Tableland top {table['height']:.1f} m")
    # The top dry and pale, a rim of broken rock along its crest (not across the ramps'
    # mouths), the ramps' shoulders green: from above the table reads apart from its ramps.
    top = table["top"]
    near_ramp = np.minimum(np.abs(lf.polyline_distance(level, table["ramps"][0])),
                           np.abs(lf.polyline_distance(level, table["ramps"][1])))
    rim = top & (distance_to(~top, HEIGHT_CELL, RIM_WIDTH + 1.0) < RIM_WIDTH) & (near_ramp > RIM_RAMP_GAP)
    level.paint_grid("grass_dry", np.where(top, TOP_DRY, np.nan))
    level.paint_grid("rock", np.where(rim, RIM_ROCK, np.nan))
    level.paint_grid("grass", np.where(~top & (near_ramp < SHOULDER), SHOULDER_GRASS, np.nan))
    raised = level.height - before
    # The face rose over the stream's head; what is left of its spring pool at the foot would
    # be a lone shallow puddle, so that ground is lifted clear of the water and the stream
    # begins where its bed is deep.
    h = level.height
    spring = np.hypot(X - STREAM[0][0], Z - STREAM[0][1]) < SPRING_DRY
    level.raise_grid(np.where(spring & (h > -0.2) & (h < 0.45), 0.45, np.nan), "max")

    g = lf.gorge(level, GORGE, GORGE_DEPTH, GORGE_WIDTH, seed=3453)
    assert g["stream"] and g["floor"][1] <= 0.61, f"the gorge must be wet all along: floor {g['floor']}"
    deck = old_bridge(level)

    ramp_w, ramp_e = table["ramps"][0], table["ramps"][1]
    for i, line in enumerate((ramp_w, ramp_e)):
        gr = max_grade(level, line)
        print(f"island_03: ramp {i} climbs {100 * gr:.1f} % at its steepest")
        assert gr <= RAMP_MAX_GRADE, f"ramp {i} climbs {gr:.3f} at its steepest, more than {RAMP_MAX_GRADE}"
    lf.path(level, ROUTE_N_WEST, 3.6, seed=3440)
    lf.path(level, ROUTE_N_EAST, 3.6, seed=3441)
    lf.path(level, ROUTE_S_WEST, 3.6, seed=3442)
    lf.path(level, ROUTE_S_EAST, 3.6, seed=3448)
    lf.path(level, ROUTE_C_WEST + ramp_w[::2], 3.6, seed=3443)
    lf.path(level, ROUTE_C_TOP, 3.6, seed=3444)
    lf.path(level, ramp_e[::-2] + ROUTE_C_EAST, 3.6, seed=3445)

    place_hut(level)
    place_tower(level)

    for kind, x, z, r in SITES:
        level.site(kind, x, z, r)

    for (x, z), seed in TORS_WEST:  # each with its exact twin in the east
        tor = lf.rock_outcrop(level, x, z, seed=seed)
        assert not tor["coast"], f"the tor at ({x}, {z}) must stand inland"
        twin_copy(level, x, z, TOR_TWIN, TOR_TWIN_BLEND, tor)
    (x, z), seed = BAY_TOR
    assert not lf.rock_outcrop(level, x, z, seed=seed)["coast"], f"the tor at ({x}, {z}) must stand inland"
    for kind, (x, z), sc, seed in MASSIF_ROCKS:
        lf.massif_outcrop(level, x, z, kind, scale=sc, seed=seed)
    for (x, z), (dx, dz), seed in COAST_ROCKS:
        wx, wz = waterline(level, x, z, dx, dz)
        rocks = lf.rock_outcrop(level, wx, wz, seed=seed)
        assert rocks["coast"], f"the coast rocks from ({x}, {z}) must stand at the waterline"

    for w, (name, groups) in enumerate(WOODS):
        for k, (x, z, radius, family, count) in enumerate(groups):
            n0 = len(level.props)
            lf.tree_group(level, x, z, radius, family, seed=3600 + 20 * w + k, count=count)
            if name == "Westwood":  # Eastwood: the same trees turned, round-crowned
                twin_paint(level, x, z, radius * 2.2 + 4.0)
                twin_trees(level, [p["id"] for p in level.props[n0:]], "dense")
    fill_woods(level, s, [st["line"], g["line"]])
    clear_routes(level, ROUTE_CLEAR)
    thin_trunks(level, TRUNK_GAP)
    # The clearings inside the woods (twins), where a few tanks hide.
    (cx, cz), cr = WOOD_CLEARING
    clearings = [(cx, cz), twin((cx, cz))]
    a, b, lw = WOOD_LANE
    lanes = [(a, b), (twin(a), twin(b))]

    def in_lane(x, z):
        for (ax, az), (bx, bz) in lanes:
            ux, uz = bx - ax, bz - az
            t = min(1.0, max(0.0, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz)))
            if math.hypot(x - ax - t * ux, z - az - t * uz) < lw:
                return True
        return False
    level.props = [p for p in level.props if not (p["kind"].startswith(("pine_", "bush_")) and (any(
        math.hypot(p["x"] - x, p["z"] - z) < cr for x, z in clearings) or in_lane(p["x"], p["z"])))]
    drop_misplaced_pines(level)
    # The bay base's Workshop room takes its trees from its twin too (the pines round the massif
    # room turned about CENTRE, tall ones), so the ground left free to build on is the same.
    level.props = [p for p in level.props if not (p["kind"].startswith("pine_") and math.hypot(
        p["x"] - BAY_ROOM[0], p["z"] - BAY_ROOM[1]) < BAY_ROOM_REACH)]
    room = twin(BAY_ROOM)
    twin_trees(level, [p["id"] for p in level.props if p["kind"].startswith("pine_") and math.hypot(
        p["x"] - room[0], p["z"] - room[1]) < BAY_ROOM_REACH], "tall")
    # Each spur ramp edged with a band of broken rock where it stands above the plain (the
    # kit's grassy shoulders are gentle enough to drive up): a ramp is entered at its foot and
    # left at its mouth, never climbed onto from the side. Painted last, so no later paint
    # thins it below navigation's rock limit.
    edge = ~top & (near_ramp > RAMP_EDGE[0]) & (near_ramp < RAMP_EDGE[1]) & (raised > RAMP_EDGE_RAISED)
    level.paint_grid("rock", np.where(edge, RAMP_EDGE_ROCK, np.nan), "set")
    level.view = OPENING_VIEW

    check_water(level, st["line"])
    kinds = [p["kind"] for p in level.props]
    assert kinds.count("bridge_old") == 1 and kinds.count("ruin_tower") == 1, "the bridge and the tower stand"
    assert kinds.count("hut_fisher") == 1, "the hut stands"
    pines = [k for k in kinds if k.startswith("pine_")]
    print(f"island_03: the bridge's deck at {deck:.2f} m, the gorge floor {g['floor'][0]:.2f} m; "
          f"{len(pines)} pines ({sum(k.startswith('pine_tall_') for k in pines)} tall)")


def twin_copy(level, x, z, reach, blend, made):
    """Copies a landform at (x, z) onto its twin place, turned about CENTRE: the ground (height
    and paint) within `reach` metres, blending into the ground already there over the last
    `blend` of them, and the props and decals it made (`made`, a landform result). The grid is
    symmetric node for node under the half-turn, so the copy is exact."""
    X, Z = level.grid_xz()
    w = (1.0 - smoothstep(reach - blend, reach, np.hypot(X - x, Z - z)))[::-1, ::-1]  # the twin place's weight
    h = level.height
    level.raise_grid(np.where(w > 0, h + w * (h[::-1, ::-1] - h), np.nan), "set")
    g = level.ground
    g[...] = np.where((w > 0)[..., None], g + w[..., None] * (g[::-1, ::-1] - g), g)
    props = {p["id"]: p for p in level.props}
    for i in made["props"]:
        p = props.get(i)
        if p is not None:
            tx, tz = twin((p["x"], p["z"]))
            level.place(p["kind"], tx, tz, (p["rot"] + math.pi) % (2.0 * math.pi), p["scale"], p.get("tint"))
    decals = {dc["id"]: dc for dc in level.decals}
    for i in made["decals"]:
        dc = decals[i]
        tx, tz = twin((dc["x"], dc["z"]))
        level.decal(dc["kind"], tx, tz, (dc["rot"] + math.pi) % (2.0 * math.pi), dc["w"], dc["d"])


def check_water(level, line):
    """The stream stays a barrier under navigation's water rule (a body deeper than -0.25 m
    blocks): its bed on its line lies below -0.25 m from the spring to the sea except at the ford (the test asks for -0.45 m within 5 m of the line), and
    carries no mud there. Each pool's floor stays at or above POOL_FLOOR and dips below the
    water level (0.3 m), so it holds standing water."""
    g = np.clip(level.ground, 0.0, None)
    mud = g[..., 4] / np.maximum(g.sum(axis=2), 1e-12)
    fx, fz, fw = FORD
    deep = 0
    for x, z in line:
        if math.hypot(x - fx, z - fz) < fw or not level.inside(x, z):
            continue
        if math.hypot(x - STREAM[0][0], z - STREAM[0][1]) < 16.0:
            continue  # the spring under the face, which the plateau raised
        h = level.sample_height(x, z)
        if h > 0.0:
            continue  # out at sea the line has left the land; inland every point is wet
        i, j = int(round((x - level.min_x) / HEIGHT_CELL)), int(round((z - level.min_z) / HEIGHT_CELL))
        assert h < -0.25, f"the stream's bed at ({x:.1f}, {z:.1f}) lies at {h:.2f} m"
        assert mud[j, i] < 0.2, f"mud {mud[j, i]:.2f} on the stream's bed at ({x:.1f}, {z:.1f})"
        deep += 1
    assert deep > 30, f"only {deep} metres of the stream are deep"
    X, Z = level.grid_xz()
    for (x, z), _, _, _ in POOLS:
        near = np.hypot(X - x, Z - z) < POOL_REACH[0] + 6.0
        lo = level.height[near].min()
        print(f"island_03: the pool at ({x:.0f}, {z:.0f}) dips to {lo:.2f} m")
        assert POOL_FLOOR - 1e-6 <= lo < 0.25, f"the pool at ({x:.0f}, {z:.0f}) dips to {lo:.2f} m"


def fill_woods(level, shore, lines_wet):
    """A few small groups between the woods, by rule (the board's density without its
    scatter), each with its twin: candidates on a jittered FILL_STEP grid over the west half;
    none on or under the Tableland, on steep ground, near a road, the stream or the gorge, a
    ramp's foot, a pool, a site or a base, or where a wood already stands, at the candidate or
    at its twin. The west group is tall pines (the bay's pines); its twin is the same trees
    turned about CENTRE, round-crowned except within FILL_COAST of the coast; never within
    FILL_APART metres of a tree of the other family, so every wood stays one family."""
    r = lf.Rand(3690, "fill")
    lines = [line for _, line in level.path_checks]
    wet = [np.asarray(line) for line in lines_wet]
    feet = [RAMP_W[0], RAMP_E[0]]
    gz, gx = np.gradient(level.height, HEIGHT_CELL)
    slope = np.hypot(gx, gz)

    def pine_table():
        ps = [p for p in level.props if p["kind"].startswith("pine_")]
        return (np.array([(p["x"], p["z"]) for p in ps]).reshape(-1, 2),
                np.array([p["kind"].startswith("pine_tall_") for p in ps], dtype=bool))

    def coast_near(px, pz):
        i, j = int(round((px - level.min_x) / HEIGHT_CELL)), int(round((pz - level.min_z) / HEIGHT_CELL))
        return shore[j, i] < FILL_COAST

    def free(px, pz, tall, P, T):
        if not level.inside(px, pz):
            return False
        i, j = int(round((px - level.min_x) / HEIGHT_CELL)), int(round((pz - level.min_z) / HEIGHT_CELL))
        h, sd = level.sample_height(px, pz), shore[j, i]
        if h < FILL_MIN_HEIGHT or slope[j, i] > FILL_MAX_SLOPE or sd < FILL_SHORE_MIN:
            return False
        if math.hypot(px - CENTRE[0], pz - CENTRE[1]) < FILL_TABLE:
            return False
        if any(np.hypot(line[:, 0] - px, line[:, 1] - pz).min() < FILL_ROAD for line in lines):
            return False
        if any(np.hypot(line[:, 0] - px, line[:, 1] - pz).min() < FILL_STREAM for line in wet):
            return False
        if any(math.hypot(px - fx, pz - fz) < FILL_RAMP_FOOT for fx, fz in feet):
            return False
        if any(math.hypot(px - qx, pz - qz) < FILL_POOL for (qx, qz), _, _, _ in POOLS):
            return False
        if any(math.hypot(px - st[1], pz - st[2]) < st[3] + FILL_SITE for st in SITES):
            return False
        if any(math.hypot(px - b["x"], pz - b["z"]) < FILL_BASE for b in level.bases):
            return False
        if len(P):
            d = np.hypot(P[:, 0] - px, P[:, 1] - pz)
            if (d < FILL_APART)[T != tall].any() or (d < FILL_WOODED).any():
                return False
        return True

    P, T = pine_table()
    placed = 0
    z = FILL_MARGIN
    while z < SIZE[1] - FILL_MARGIN:
        x = FILL_MARGIN
        while x < CENTRE[0]:
            px = x + r.uniform(-FILL_JITTER, FILL_JITTER) * FILL_STEP
            pz = z + r.uniform(-FILL_JITTER, FILL_JITTER) * FILL_STEP
            single, radius, seed = r.random() < FILL_SINGLES, r.uniform(*FILL_RADIUS), r.int(0, 1 << 30)
            count = r.int(*FILL_COUNT)
            x += FILL_STEP
            tx, tz = twin((px, pz))
            east_tall = coast_near(tx, tz)
            if px >= CENTRE[0] or not free(px, pz, True, P, T) or not free(tx, tz, east_tall, P, T):
                continue
            n0 = len(level.props)
            if single:  # a single tree or two
                g = lf.Rand(seed, "fill single")
                for k in range(g.int(1, 2)):
                    kind, mh = g.choice(lf.PINES["tall"])
                    lf._place(level, kind, px + g.uniform(-3, 3), pz + g.uniform(-3, 3), g.angle(),
                              g.uniform(*FILL_SINGLE_HEIGHT) / mh, lf._tint(g, 0.07), 2.0)
            else:
                lf.tree_group(level, px, pz, radius, "tall", seed=seed, count=count)
            made = [p["id"] for p in level.props[n0:]]
            twin_paint(level, px, pz, radius * 2.2 + 4.0)
            twin_trees(level, made, "tall" if east_tall else "dense")
            new = [p for p in level.props[n0:] if p["kind"].startswith("pine_")]
            if new:
                P = np.vstack([P, [(p["x"], p["z"]) for p in new]])
                T = np.concatenate([T, [p["kind"].startswith("pine_tall_") for p in new]])
            placed += 1
        z += FILL_STEP
    print(f"island_03: {placed} filling groups and their twins")


def twin_paint(level, x, z, reach, blend=3.0):
    """Copies the ground's paint within `reach` metres of (x, z) onto its twin place (blended
    in over the last `blend` metres), not its height."""
    X, Z = level.grid_xz()
    w = (1.0 - smoothstep(reach - blend, reach, np.hypot(X - x, Z - z)))[::-1, ::-1]
    g = level.ground
    g[...] = np.where((w > 0)[..., None], g + w[..., None] * (g[::-1, ::-1] - g), g)


def twin_trees(level, ids, family):
    """Places the twin of each prop in `ids` (turned about CENTRE); a pine becomes the same
    letter of `family` at the same height, a bush stays itself. A twin that would stand at the
    waterline, on a steep slope or where props are kept off is left out."""
    heights = {k: mh for fam in lf.PINES.values() for k, mh in fam}
    props = {p["id"]: p for p in level.props}
    gz, gx = np.gradient(level.height, HEIGHT_CELL)
    for i in ids:
        p = props.get(i)
        if p is None:
            continue
        tx, tz = twin((p["x"], p["z"]))
        if not level.inside(tx, tz) or level.sample_height(tx, tz) < 0.8:
            continue
        a, b = int(round((tx - level.min_x) / HEIGHT_CELL)), int(round((tz - level.min_z) / HEIGHT_CELL))
        if math.hypot(gx[b, a], gz[b, a]) > 0.9:
            continue
        kind, scale = p["kind"], p["scale"]
        if kind.startswith("pine_"):
            new = f"pine_{family}_{kind[-1]}"
            scale, kind = scale * heights[kind] / heights[new], new
        level.place(kind, tx, tz, (p["rot"] + math.pi) % (2.0 * math.pi), scale, p.get("tint"))


def face_width(top):
    """The horizontal width of a mixed plateau face rising from the plain to `top`, for
    foot_ground."""
    h = top - PLAIN_FOOT
    bank = lf._face_run(h, lf.PLATEAU_BANK_TAN, h + 1.0, lf.PLATEAU_LEDGE, lf.PLATEAU_BANK_EASE)[3]
    cliff = lf._face_run(h, lf.PLATEAU_CLIFF_TAN, lf.PLATEAU_TIER, lf.PLATEAU_LEDGE)[3]
    return max(bank, cliff)


def foot_ground(level, outline, face):
    """The mean ground round a plateau's foot as plateau() measures it (3 to 15 m beyond the
    foot), from points offset outwards from the outline by half the face and 9 m more."""
    loop = lf._smooth_loop(outline, 2.0)[:-1]
    c = loop.mean(axis=0)
    out = []
    for (x, z) in loop:
        dx, dz = x - c[0], z - c[1]
        l = math.hypot(dx, dz)
        for extra in (3.0, 9.0, 15.0):
            r = face / 2.0 + extra
            out.append(level.sample_height(x + dx / l * r, z + dz / l * r))
    return float(np.mean(out))


def old_bridge(level):
    """The Old Bridge over the gorge (bridge_old, deck along x), as on island 02: the ground
    along the deck and BRIDGE_APPROACH metres beyond each end is set to the deck height (the
    higher of the ground just beyond the two ends) in a strip BRIDGE_STRIP either side of the
    centre line, which lies on an even z (a row of navigation nodes); painted as path, its
    direction along x. The model stands on the strip, lifted BRIDGE_LIFT. Returns the deck
    height."""
    x, z = BRIDGE
    assert z % 2 == 0, "the deck's centre line must lie on a row of navigation nodes (even z)"
    X, Z = level.grid_xz()
    reach = BRIDGE_HALF + BRIDGE_APPROACH
    deck = max(level.sample_height(x + sg * reach, z) for sg in (-1, 1))
    along, across = np.abs(X - x), np.abs(Z - z)
    strip = (along <= reach) & (across <= BRIDGE_STRIP + 1e-6)
    level.raise_grid(np.where(strip, deck, np.nan), "set")
    level.keep_props_off((along <= reach + 3.0) & (across <= 7.0))
    level.paint_grid("path", np.where(strip, 0.9, np.nan))
    level.paint_grid("earth", np.where(strip & (along > BRIDGE_HALF), 0.3, np.nan))
    level.add_path_direction(np.ones(X.shape), np.zeros(X.shape), np.where(strip, 1.0, 0.0))
    p = level.place("bridge_old", x, z, 0.0, 1.0, None, lift=BRIDGE_LIFT)
    assert p is not None
    return deck


def place_tower(level):
    """The signal tower ruin on the Tableland, just north of the capture ring, its doorway
    (local +z) towards the ring; fallen stones on its north side."""
    x, z = TOWER
    lf._seat(level, x, z, 0.0, 3.5, 3.5)
    assert level.place("ruin_tower", x, z, 0.0, 1.0) is not None, "the tower stands on a path or a site"
    r = lf.Rand(3461, "tower")
    for k in range(5):
        a, rr = r.uniform(math.pi, 2.0 * math.pi), r.uniform(5.0, 8.0)
        lf._place(level, r.choice(lf.STONES + lf.RUBBLE), x + rr * math.cos(a), z + rr * math.sin(a), r.angle(),
                  r.uniform(0.8, 1.4), None, 0.8)


def place_hut(level):
    """The fisherman's hut on the shore beside the bay base: the first dry ground (1.2 m up)
    along HUT_DIR from the base's side of the bay, a few metres inland, its footprint
    levelled, its door (local +z) facing the water; loose stones and a boulder by it."""
    bx, bz = BAY_BASE
    l = math.hypot(*HUT_DIR)
    ux, uz = HUT_DIR[0] / l, HUT_DIR[1] / l
    wx, wz = waterline(level, bx, bz, ux, uz)
    sx, sz = BAY[0] - wx, BAY[1] - wz
    sl = math.hypot(sx, sz)
    sx, sz = sx / sl, sz / sl
    x, z = wx, wz
    for _ in range(80):
        if level.sample_height(x, z) >= 1.2:
            break
        x, z = x - sx * 0.5, z - sz * 0.5
    else:
        raise AssertionError(f"no dry ground for the hut inland of ({wx:.1f}, {wz:.1f})")
    x, z = x - sx * 3.0 * HUT_SCALE, z - sz * 3.0 * HUT_SCALE
    d = math.hypot(x - bx, z - bz)
    assert d > 12.0 + 3.5 * HUT_SCALE + 2.0, f"the hut at ({x:.1f}, {z:.1f}) is {d:.1f} m from the bay base"
    rot = math.atan2(sx, sz)
    lf._seat(level, x, z, rot, 4.2 * HUT_SCALE, 3.2 * HUT_SCALE)
    hut = level.place("hut_fisher", x, z, rot, HUT_SCALE)
    assert hut is not None, "the hut stands on a path's tread"
    r = lf.Rand(3460, "hut")
    for k in range(6):
        a, rr = r.angle(), r.uniform(5.0, 8.0) * HUT_SCALE
        lf._place(level, r.choice(lf.STONES), x + rr * math.cos(a), z + rr * math.sin(a), r.angle(),
                  r.uniform(0.8, 1.5), None, 0.8)
    lf._place(level, "boulder_b", x + 5.5 * HUT_SCALE * uz, z - 5.5 * HUT_SCALE * ux, r.angle(), 0.8, None, 1.5)
    return hut
