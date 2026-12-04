"""island_02: the small island, island 01's design at about a quarter of the area, for faster
matches and older phones (docs/superpowers/specs/2026-12-03-island-02-small-level-design.md).

About 550 m of land from west to east and 290 m from north to south, in a 640 x 380 m level.
The fleet's bay base lies at the west end beside the bay; the mountain faction's massif base
at the east end, under a smaller granite massif. Half-turn symmetry about CENTRE (320, 190):
every feature that matters has a twin (twin(p) = 2 * CENTRE - p), and the east side's ramps,
routes, woods and sites are made from the west side's by that turn, so they cannot drift
apart. The stream is the gorge's twin line. The looks differ on purpose: the bay and tall
pines in the west, granite, the massif and round-crowned trees in the east.

Build: Blender --background --factory-startup --python tools/blender/build_level.py -- island_02

Where things are (x, z; the camera looks north, along -z):

    Fleet Bay       bay base (104, 190), the bay (60, 188) west of it, the fisherman's hut on
                    the bay's north-east shore, a gentle rise north of the base
    The Massif      massif base (536, 190), the massif (544, 134) north of it
    The Tableland   the central plateau, (320, 190), about 106 x 90 m between its face middles,
                    14 m; banks breaking into cliff in stretches; an open top with the signal
                    tower ruin (320, 174) by the capture ring (320, 192); two ramps: the west
                    traverse (a spur up the west face from its south-west foot) and its twin,
                    each edged with broken rock where it stands above the plain
    Old Bridge      (400, 106): the gorge runs from the Tableland's north rim to the north
                    coast through a low spur; the north route crosses it only here
    The Ford        (240, 274), the bridge's twin: the stream runs from a spring under the
                    Tableland's south face through the mire to the south beach; the south route
                    crosses it only here
    The Mire        (292, 256): a small mud basin with standing water east of the stream, between
                    the Tableland's south foot and the south road (the road keeps to dry ground)
    Westwood        (168, 252), tall pines, and Eastwood (472, 128), round-crowned trees: each
                    with a woodcutter's hut in a clearing; the south route runs through
                    Westwood, the north route through Eastwood

Routes (paths, graded by lf.path):

    north   bay -> north-east past the rise -> under the Tableland's north face -> the Old
            Bridge -> through Eastwood -> massif                     ROUTE_N_*
    centre  bay -> east -> a hook into the west traverse's foot -> over the Tableland past
            the capture ring -> the east traverse -> massif         ROUTE_C_*
    south   the north route turned about CENTRE: bay -> through Westwood -> the Ford ->
            past the mire -> massif                                 ROUTE_S_*

Sites (level.json "sites"): two build pads by each base, the capture ring by the signal tower,
four resource sites in twin pairs (one by each wood, one at each of the Tableland's north-west
and south-east feet). None lies where the plateau hides it from the camera.

Order: the outline and the sea, the plain with damped rises and the bridge's spur, earth
patches, the bases, the coast sections and the bay, the mire's basin and its muddy low, the
massif, the stream (before the plateau: its spring lies under the south face, which the
plateau raises over it, so no bank of the stream cuts a notch up the face), the Tableland with
its ramps, the gorge, the bridge, the hill, the paths, the huts and the tower, the sites, the
rocks, the woods; then the trees too close to a path's centre line or to another trunk are
taken out. level.erode() and level.fill_detail() follow (build_level.py).

Review views:

    opening view (the Old Bridge)   ?level=island_02            (level.json "view")
    overview                        ?level=island_02&view=320,190,640
    the Tableland                   ?level=island_02&view=320,200,160
    the Ford and the mire           ?level=island_02&view=262,262,130
    bay base                        ?level=island_02&view=116,186,130
    massif base                     ?level=island_02&view=524,186,130
"""

import math

import numpy as np

from kit import landforms as lf
from level_lib import HEIGHT_CELL, smoothstep
from island_lib import (clear_routes, closed_spline, curvy, drop_misplaced_pines, land_mask, max_grade, section,
                        signed_distance, thin_trunks, wander, waterline)

SIZE = (640, 380)
ORIGIN = (0, 0)

CENTRE = (320.0, 190.0)


def twin(p):
    """The point's twin under the level's half-turn about CENTRE."""
    return (2.0 * CENTRE[0] - p[0], 2.0 * CENTRE[1] - p[1])


def twins(points):
    return [twin(p) for p in points]


PLAIN = 2.2  # the plain under the swells and the rises; the water is at 0
SEA = -6.0
BAY_BASE = (104.0, 190.0)
BAY = (64.0, 188.0)
BAY_RADIUS = 31.0
MASSIF_BASE = twin(BAY_BASE)  # (536, 190)
MASSIF = (544.0, 134.0)
MASSIF_SCALE = 1.0  # the massif model a little smaller than island 01's (1.2)

# The island's outline, walking with the land on the left: the south coast eastwards, the
# east coast northwards, the north coast westwards, the west coast southwards (a closed
# loop; smoothed by a closed spline, then wandered).
OUTLINE = [
    (54, 262), (82, 296), (122, 318), (168, 324), (214, 318), (256, 330), (300, 336), (346, 330), (390, 322),
    (432, 330), (476, 326), (520, 312), (556, 290),
    (582, 252), (594, 206), (590, 160), (574, 120),
    (546, 88), (506, 66), (462, 58), (418, 52), (376, 56), (338, 48), (300, 56), (262, 68), (226, 58), (186, 54),
    (146, 62), (106, 84),
    (74, 116), (56, 150), (48, 190), (48, 228),
]

# Coast sections along the outline: (kind, from, to[, cliff height]) by the nearest outline
# points; consecutive sections overlap so their faded ends meet.
COAST = [
    ("beach", (48, 214), (140, 322)),
    ("slope", (120, 318), (214, 318)),
    ("beach", (196, 320), (300, 336)),  # the south beach at the stream's mouth
    ("slope", (280, 336), (420, 326)),
    ("beach", (400, 326), (508, 316)),
    ("slope", (490, 318), (592, 186)),
    ("cliff", (592, 196), (500, 64), 7.0),  # granite cliffs round the massif's corner
    ("slope", (516, 70), (440, 54)),
    ("beach", (452, 56), (360, 52)),  # the north beach at the gorge's mouth
    ("slope", (378, 54), (196, 56)),
    ("beach", (212, 58), (48, 238)),
]

# -- the Tableland (the outline marks the middle of the face; ramps run from foot to top) --

# Point-symmetric about CENTRE, the west and north faces drawn, the rest turned: island 01's
# outline at 0.55 of its size, its bays and shoulders kept.
_TABLE_HALF = [(267, 219), (275, 205), (269, 191), (278, 178), (273, 165), (284, 154), (296, 145), (310, 152),
               (322, 157), (335, 148), (349, 145), (361, 153)]
TABLELAND = _TABLE_HALF + twins(_TABLE_HALF)
TABLELAND_TOP = 14.0  # metres above the sea
TABLELAND_CLIFF = 0.4  # share of the outline that is cliff
BANK_TAN_SOUTH = 1.25  # the banks facing the camera: gentler, still sealed
PLAIN_FOOT = 2.6  # metres: about the ground round the plateau's feet, to size its faces (face_width)
TABLE_CALM = (95.0, 150.0)  # metres from CENTRE over which the broad rises come in (an even foot)
# The west traverse: from its foot by the stream's west bank north along the west face, built
# out from it, turning onto the top inside the north-west corner. About 106 m for 11 m of rise
# (12 % at its steepest with the ease), within the 16 % a road may climb.
RAMP_W = [(255, 236), (262, 209), (266, 185), (270, 167), (277, 158), (288, 162), (298, 170)]
RAMP_E = twins(RAMP_W)
RAMP_WIDTH = 8.0
RAMP_MAX_GRADE = 0.16
RAMP_EDGE = (6.5, 12.0)  # metres from a ramp's centre line: the band of rock along its sides
RAMP_EDGE_RAISED = 1.0  # metres above the ground before the plateau: where the band starts
RAMP_EDGE_ROCK = 0.95  # rock share in the band (navigation blocks above 0.5)

# The stream from its spring under the Tableland's south face, through the mire and the ford,
# to the south beach (downstream order); the gorge is its twin line, from inside the north rim
# to the north coast.
STREAM = [(300, 236), (287, 244), (272, 250), (258, 254), (247, 260), (242, 267), (240, 274), (239, 284), (238, 298),
          (237, 312), (236, 328), (234, 352)]
FORD = (240.0, 274.0, 8.0)
STREAM_WIDTH = 4.5
SPRING_DRY = 8.0  # metres round the spring where a shallow pool left under the face is lifted dry
GORGE = [(338, 156)] + twins(STREAM[1:])
GORGE_DEPTH = 30.0  # deeper than any ground beside it: the floor lies at landforms.GORGE_FLOOR, wet
GORGE_WIDTH = 10.0
# The low spur the gorge cuts through before the coast carries the bridge's ends a few metres up.
SPUR = [(398, 118), (402, 96), (404, 76)]
SPUR_RISE = 3.5
SPUR_FLAT, SPUR_FADE = 12.0, 50.0
INLAND_RISE = (6.0, 30.0)  # metres inland over which the spur's rise comes in
BRIDGE = (400.0, 106.0)  # the deck's middle (twin of the ford); the deck runs along x (rot 0), 22 m long
BRIDGE_HALF = 11.0
BRIDGE_STRIP = 2.5
BRIDGE_APPROACH = 4.0
BRIDGE_LIFT = 0.05

# The mire: a shallow basin east of the stream under the Tableland's south foot, with one muddy
# low of standing water; the stream crosses its west end.
MIRE = (292.0, 253.0)
MIRE_RADII = (34.0, 13.0)
MIRE_FLOOR = 0.9  # well above navigation's water (0.3); only the low's floor dips to it
MUDS = [((316.0, 253.0), 0.15, 0.65, 2522)]  # its floor dips just below the water: shallow standing water
MIRE_MUD = 0.7  # the mire's mud share in its middle, above the 0.45 where the water field shows standing water

# -- routes (every point by hand; the south route and the east halves are turned copies) --
BAY_TRUNK = (122.0, 191.0)
ROUTE_N_WEST = curvy([BAY_BASE, BAY_TRUNK, (136, 174), (144, 154), (156, 136), (174, 122), (196, 114), (220, 110),
                      (246, 110), (272, 112), (298, 110), (322, 110), (340, 108), (356, 104), (372, 105),
                      (385, 106)], 2470)
ROUTE_N_EAST = curvy([(415, 106), (430, 110), (450, 118), (472, 128), (490, 150), (496, 166), (504, 180),
                      twin(BAY_TRUNK), MASSIF_BASE], 2471)
# The south route: the north route turned, in two paths that end on the stream's banks either
# side of the ford (a path over the ford would grade its crest into a road).
_ROUTE_S = twins(list(reversed(ROUTE_N_WEST + ROUTE_N_EAST)))
ROUTE_S_WEST = [p for p in _ROUTE_S if p[0] < FORD[0] - 15] + [(FORD[0] - 9, FORD[1])]
ROUTE_S_EAST = [(FORD[0] + 9, FORD[1])] + [p for p in _ROUTE_S if p[0] > FORD[0] + 15]
# The centre route: east from the base, a hook into the west traverse's foot from the south
# west; over the top past the capture ring; the east half turned.
ROUTE_C_WEST = curvy([BAY_BASE, BAY_TRUNK, (140, 193), (162, 196), (184, 198), (202, 203)], 2472) + \
    [(213, 215), (223, 229), (235, 239), (246, 241)]
_TOP_HALF = [(298, 170), (306, 178), (313, 186)]
ROUTE_C_TOP = curvy(_TOP_HALF + [(320, 192)] + twins(list(reversed(_TOP_HALF))), 2474)
ROUTE_C_EAST = twins(list(reversed(ROUTE_C_WEST)))

# -- sites --
SITES_WEST = [
    ("build_pad", 160.0, 170.0, 8.0), ("build_pad", 162.0, 214.0, 8.0),
    ("resource", 206.0, 236.0, 6.0),  # by Westwood
    ("resource", 240.0, 140.0, 6.0),  # at the Tableland's north-west foot
]
SITES = SITES_WEST + [(k, *twin((x, z)), r) for k, x, z, r in SITES_WEST] + [("capture", 320.0, 192.0, 12.5)]
TOWER = (320.0, 174.0)  # the signal tower ruin, just north of the capture ring

# -- woods: (x, z, radius, family, count); one family per wood, every group by hand --
# Westwood: tall pines the south route runs through (the hut's clearing is cut out later);
# Eastwood is its twin in round-crowned trees.
WESTWOOD = [(148, 232, 10.0, 13), (170, 228, 9.0, 11), (190, 240, 10.0, 12), (140, 254, 10.0, 13),
            (162, 256, 11.0, 15), (186, 262, 9.0, 11), (152, 280, 10.0, 13), (176, 286, 10.0, 12),
            (200, 282, 9.0, 10)]
WOODS = [
    ("Westwood", [(x, z, r, "tall", n) for x, z, r, n in WESTWOOD]),
    ("Eastwood", [(*twin((x, z)), r, "dense", n) for x, z, r, n in WESTWOOD]),
    ("tall pines on the north coast", [(150, 82, 9.0, "tall", 10), (204, 76, 9.0, "tall", 10),
                                       (256, 84, 8.0, "tall", 8), (302, 76, 8.0, "tall", 8)]),
    ("tall pines on the west coast", [(86, 122, 9.0, "tall", 10), (82, 262, 9.0, "tall", 10),
                                      (112, 298, 8.0, "tall", 8)]),
    ("tall pines on the Tableland's rim", [(286, 212, 6.0, "tall", 6), (290, 160, 6.0, "tall", 5)]),
    ("round-crowned groups by the massif base", [(572, 222, 8.0, "dense", 10), (500, 292, 9.0, "dense", 12)]),
    ("round-crowned groups by the south-east coast", [(440, 302, 9.0, "dense", 12), (548, 268, 8.0, "dense", 9)]),
]
WOODCUTTER_HUTS = [((172.0, 274.0), math.pi), (twin((172.0, 274.0)), 0.0)]  # door (local +z) to the road
WOODCUTTER_SCALE = 1.4
WOODCUTTER_CLEARING = 10.0
HUT_DIR = (-0.86, -0.5)  # from the bay base towards the fisherman's hut's stretch of shore
HUT_SCALE = 1.5

HILLS = [((96.0, 146.0), 2.3, 0.35, 2505)]  # the gentle rise behind (north of) the bay base
TORS = [((296.0, 213.0), 2709),  # on the Tableland's top, south-west of the ring
        ((200.0, 152.0), 2706), ((446.0, 232.0), 2704), ((520.0, 262.0), 2705)]
COAST_ROCKS = [((180.0, 312.0), (0.0, 1.0), 2721), ((330.0, 322.0), (0.0, 1.0), 2722),
               ((470.0, 316.0), (0.0, 1.0), 2723), ((566.0, 180.0), (1.0, 0.0), 2724),
               ((520.0, 82.0), (0.4, -1.0), 2725), ((330.0, 62.0), (0.0, -1.0), 2726),
               ((232.0, 66.0), (0.0, -1.0), 2727), ((118.0, 86.0), (-0.6, -0.8), 2728),
               ((72.0, 250.0), (-1.0, 0.3), 2729)]
MASSIF_ROCKS = [("massif_small", (566.0, 238.0), 0.8, 2713)]

# fill_woods: the rule-placed groups between the hand-placed woods.
FILL_STEP = 26.0  # metres between candidates (island 01: 22; fewer groups between the woods)
FILL_TOP_MAX = 11.0  # metres: nothing on the Tableland
FILL_ROAD = 11.0
FILL_COAST = 40.0  # metres from the coast: tall pines on the east side too
FILL_APART = 28.0  # metres from a tree of the other family
FILL_WOODED = 9.0
FILL_MARGIN = 30.0
FILL_JITTER = 0.4
FILL_MIN_HEIGHT = 1.0
FILL_MAX_SLOPE = 0.45
FILL_SHORE_MIN = 8.0
FILL_SITE = 12.0
FILL_BASE = 34.0
FILL_STREAM = 9.0  # metres from the stream's line
FILL_RAMP_FOOT = 22.0  # metres round each ramp's foot: open approaches
FILL_SINGLES = 0.12
FILL_MIRE = 1.6  # the mire's radii times this: kept open
FILL_SINGLE_HEIGHT = (11.0, 16.0)
FILL_RADIUS = (6.0, 9.0)
FILL_COUNT_TALL, FILL_COUNT_DENSE = (6, 10), (8, 13)
TRUNK_GAP = 2.8
ROUTE_CLEAR = 3.6
OPENING_VIEW = (398.0, 128.0, 130.0)  # level.json "view": the Old Bridge over the gorge, the sea above


# -- the build -----------------------------------------------------------------------

def build(level):
    loop = wander(closed_spline(OUTLINE, 1.0), seed=2400, slow=7.0, fast=2.5, slow_size=50.0, fast_size=16.0)
    land = land_mask(level, loop)
    s = signed_distance(level, land)
    X, Z = level.grid_xz()

    # The plain, gentle swells and broad rises of a few metres, damped round the Tableland so
    # its foot is even (a foot higher than the mean would soften its banks); the bridge's spur;
    # then the sea beyond the outline.
    rise = 2.6 * np.tanh(lf.fbm(X, Z, lf.Rand(2401, "rises").seed(), 90.0, 3) / 0.45) + 1.0
    calm = smoothstep(*TABLE_CALM, np.hypot(X - CENTRE[0], (Z - CENTRE[1]) * 1.2))
    bay_d = np.hypot(X - BAY[0], Z - BAY[1])
    low = smoothstep(90.0, 130.0, bay_d)
    level.raise_grid(np.full(level.height.shape, PLAIN)
                     + np.clip(rise, -0.6, None) * smoothstep(20.0, 60.0, s) * low * (0.25 + 0.75 * calm))
    lf.swells(level, seed=2402, amplitude=0.6)
    spur_d = np.full(X.shape, 1e9)
    for (ax, az), (bx, bz) in zip(SPUR[:-1], SPUR[1:]):
        ux, uz = bx - ax, bz - az
        t = np.clip(((X - ax) * ux + (Z - az) * uz) / (ux * ux + uz * uz), 0.0, 1.0)
        spur_d = np.minimum(spur_d, np.hypot(X - ax - t * ux, Z - az - t * uz))
    level.raise_grid(SPUR_RISE * (1.0 - smoothstep(SPUR_FLAT, SPUR_FLAT + SPUR_FADE, spur_d)) * smoothstep(*INLAND_RISE, s))
    level.raise_grid(2.7 + 60.0 * smoothstep(95.0, 125.0, bay_d), "min")  # low ground round the bay
    level.raise_grid(SEA - SEA * smoothstep(-24, -1, s) + 2.6 * smoothstep(-2, 12, s) + 60.0 * smoothstep(12, 34, s),
                     "min")

    lf.earth_patches(level, seed=2403, cover=0.17, dry=0.14)

    level.base("bay", *BAY_BASE, 12)
    level.base("massif", *MASSIF_BASE, 12)

    for i, sec in enumerate(COAST):
        kind, a, b = sec[:3]
        pts = section(loop, a, b)
        if kind == "beach":
            lf.beach(level, pts, seed=2410 + i)
        elif kind == "slope":
            lf.coast_slope(level, pts, seed=2410 + i)
        else:
            lf.cliff(level, pts, sec[3], seed=2410 + i)
    lf.bay(level, *BAY, BAY_RADIUS, seed=2430)

    # The mire's basin (never below MIRE_FLOOR), damp ground on its floor, its muddy low.
    rho = np.hypot((X - MIRE[0]) / MIRE_RADII[0], (Z - MIRE[1]) / MIRE_RADII[1])
    rho = rho + 0.12 * lf.fbm(X, Z, lf.Rand(2404, "mire").seed(), 20.0, 2) / 0.4
    floor = MIRE_FLOOR + 0.25 * lf.fbm(X, Z, lf.Rand(2405, "mire").seed(), 12.0, 2) / 0.4
    level.raise_grid(np.maximum(floor, 0.7) + 4.0 * smoothstep(0.7, 2.4, rho), "min")
    for (x, z), rot, sc, seed in MUDS:
        lf.mud_low(level, x, z, rot=rot, scale=sc, seed=seed)

    m = lf.massif(level, *MASSIF, seed=2431, scale=MASSIF_SCALE)
    to_base = math.atan2(MASSIF_BASE[1] - MASSIF[1], MASSIF_BASE[0] - MASSIF[0])
    off = abs(math.atan2(math.sin(to_base - m["spur_dir"]), math.cos(to_base - m["spur_dir"])))
    assert off < 0.6, f"the massif's spur points {off:.2f} rad away from the massif base"

    # The stream before the plateau: its spring lies under the south face.
    st = lf.stream(level, STREAM, width=STREAM_WIDTH, seed=2454, fords=[FORD])
    # The mire's mud, after the stream so none of it lies on the stream's bed: wet in the
    # middle (standing water shows), damp towards the rim, with grassy islands.
    line = np.asarray(st["line"])
    off_stream = np.full(X.shape, True)
    for x, z in line[::2]:
        off_stream &= np.hypot(X - x, Z - z) > STREAM_WIDTH / 2.0 + 3.5
    isles = lf.fbm(X, Z, lf.Rand(2406, "mire").seed(), 7.0, 2) / 0.4
    wet = MIRE_MUD * (1.0 - smoothstep(0.5, 1.05, rho + 0.18 * isles)) * smoothstep(-0.6, -0.1, -isles)
    level.paint_grid("mud", np.where((rho < 1.2) & off_stream, np.maximum(wet, 0.3 * (1.0 - smoothstep(0.8, 1.2, rho))),
                                     np.nan))

    spur = {"width": RAMP_WIDTH, "style": "spur"}
    before = level.height.copy()
    table = lf.plateau(level, TABLELAND, TABLELAND_TOP - foot_ground(level, TABLELAND, face_width(TABLELAND_TOP)),
                       [RAMP_W + [spur], RAMP_E + [spur]], edge="mixed", seed=2450,
                       cliff_share=TABLELAND_CLIFF, bank_tan_south=BANK_TAN_SOUTH)
    print(f"island_02: Tableland top {table['height']:.1f} m")
    top = table["top"]
    near_ramp = np.minimum(np.abs(lf.polyline_distance(level, table["ramps"][0])),
                           np.abs(lf.polyline_distance(level, table["ramps"][1])))
    # How far the plateau raised each node, the larger of a node and its twin: the ground by
    # the east ramp's lower half stands higher than by the west one's, so the east ramp rises
    # less above it, yet its sides must close where the west ramp's do.
    raised = level.height - before
    raised = np.maximum(raised, raised[::-1, ::-1])
    # The face rose over the stream's head; what is left of its spring pool at the foot would
    # be a lone shallow puddle (drivable: navigation's shallow-water rule), so that ground
    # is lifted clear of the water and the stream begins where its bed is deep.
    h = level.height
    spring = np.hypot(X - STREAM[0][0], Z - STREAM[0][1]) < SPRING_DRY
    level.raise_grid(np.where(spring & (h > -0.2) & (h < 0.45), 0.45, np.nan), "max")

    g = lf.gorge(level, GORGE, GORGE_DEPTH, GORGE_WIDTH, seed=2453)
    assert g["stream"] and g["floor"][1] <= 0.61, f"the gorge must be wet all along: floor {g['floor']}"
    deck = old_bridge(level)

    for (x, z), rot, sc, seed in HILLS:
        lf.hill(level, x, z, rot=rot, scale=sc, seed=seed)

    ramp_w, ramp_e = table["ramps"][0], table["ramps"][1]
    for i, line in enumerate((ramp_w, ramp_e)):
        gr = max_grade(level, line)
        assert gr <= RAMP_MAX_GRADE, f"ramp {i} climbs {gr:.3f} at its steepest, more than {RAMP_MAX_GRADE}"
    lf.path(level, ROUTE_N_WEST, 3.6, seed=2440)
    lf.path(level, ROUTE_N_EAST, 3.6, seed=2441)
    lf.path(level, ROUTE_S_WEST, 3.6, seed=2442)
    lf.path(level, ROUTE_S_EAST, 3.6, seed=2448)
    lf.path(level, ROUTE_C_WEST + ramp_w[::2], 3.6, seed=2443)
    lf.path(level, ROUTE_C_TOP, 3.6, seed=2444)
    lf.path(level, ramp_e[::-2] + ROUTE_C_EAST, 3.6, seed=2445)

    place_hut(level)
    for (x, z), rot in WOODCUTTER_HUTS:
        lf._seat(level, x, z, rot, 4.0 * WOODCUTTER_SCALE, 3.0 * WOODCUTTER_SCALE)
        hut = level.place("hut_woodcutter", x, z, rot, WOODCUTTER_SCALE)
        assert hut is not None, f"woodcutter's hut at ({x}, {z}) on a path"
    place_tower(level)

    for kind, x, z, r in SITES:
        level.site(kind, x, z, r)

    for (x, z), seed in TORS:
        tor = lf.rock_outcrop(level, x, z, seed=seed)
        assert not tor["coast"], f"the tor at ({x}, {z}) must stand inland"
    for kind, (x, z), sc, seed in MASSIF_ROCKS:
        lf.massif_outcrop(level, x, z, kind, scale=sc, seed=seed)
    for (x, z), (dx, dz), seed in COAST_ROCKS:
        wx, wz = waterline(level, x, z, dx, dz)
        rocks = lf.rock_outcrop(level, wx, wz, seed=seed)
        assert rocks["coast"], f"the coast rocks from ({x}, {z}) must stand at the waterline"

    for w, (_, groups) in enumerate(WOODS):
        for k, (x, z, radius, family, count) in enumerate(groups):
            lf.tree_group(level, x, z, radius, family, seed=2600 + 20 * w + k, count=count)
    fill_woods(level, s, st["line"])
    clear_routes(level, ROUTE_CLEAR)
    thin_trunks(level, TRUNK_GAP)
    # The clearing reaches further to the camera's side, so the camera (looking north) sees the hut.
    level.props = [p for p in level.props if not (p["kind"].startswith(("pine_", "bush_")) and any(
        math.hypot(p["x"] - x, p["z"] - z) < (WOODCUTTER_CLEARING * 1.6 if p["z"] > z else WOODCUTTER_CLEARING)
        for (x, z), _ in WOODCUTTER_HUTS))]
    drop_misplaced_pines(level)
    # Each spur ramp edged with a band of broken rock where it stands above the plain (the
    # kit's grassy shoulders are gentle enough to drive up), as on island 03: a ramp is entered
    # at its foot and left at its mouth, never climbed onto from the side. Painted last, so no
    # later paint thins it below navigation's rock limit.
    edge = ~top & (near_ramp > RAMP_EDGE[0]) & (near_ramp < RAMP_EDGE[1]) & (raised > RAMP_EDGE_RAISED)
    level.paint_grid("rock", np.where(edge, RAMP_EDGE_ROCK, np.nan), "set")
    level.view = OPENING_VIEW

    check_stream(level, st["line"])
    kinds = [p["kind"] for p in level.props]
    assert kinds.count("bridge_old") == 1 and kinds.count("ruin_tower") == 1, "the bridge and the tower stand"
    assert kinds.count("hut_woodcutter") == 2 and kinds.count("hut_fisher") == 1, "the huts stand"
    pines = [k for k in kinds if k.startswith("pine_")]
    print(f"island_02: the bridge's deck at {deck:.2f} m, the gorge floor {g['floor'][0]:.2f} m; "
          f"{len(pines)} pines ({sum(k.startswith('pine_tall_') for k in pines)} tall)")


def check_stream(level, line):
    """The stream stays a barrier under navigation's water rule (deep below -0.25 m): its
    bed lies at or below -0.3 m from the spring to the sea except at the ford, and carries no
    mud there; the mire's floor stays at or above 0 (shallow standing water at most)."""
    g = np.clip(level.ground, 0.0, None)
    mud = g[..., 4] / np.maximum(g.sum(axis=2), 1e-12)
    fx, fz, fw = FORD
    deep = 0
    for x, z in line:
        if math.hypot(x - fx, z - fz) < fw or not level.inside(x, z):
            continue
        if math.hypot(x - STREAM[0][0], z - STREAM[0][1]) < 14.0:
            continue  # the spring under the face, which the plateau raised
        h = level.sample_height(x, z)
        if h > 0.0:
            continue  # out at sea the line has left the land; inland every point is wet
        i, j = int(round((x - level.min_x) / HEIGHT_CELL)), int(round((z - level.min_z) / HEIGHT_CELL))
        assert h <= -0.3, f"the stream's bed at ({x:.1f}, {z:.1f}) lies at {h:.2f} m"
        assert mud[j, i] < 0.2, f"mud {mud[j, i]:.2f} on the stream's bed at ({x:.1f}, {z:.1f})"
        deep += 1
    assert deep > 60, f"only {deep} metres of the stream are deep"
    X, Z = level.grid_xz()
    rho = np.hypot((X - MIRE[0]) / MIRE_RADII[0], (Z - MIRE[1]) / MIRE_RADII[1])
    near_stream = np.full(X.shape, False)
    L = np.asarray(line)
    for x, z in L[::2]:
        near_stream |= np.hypot(X - x, Z - z) < 6.0
    floor = level.height[(rho < 1.0) & ~near_stream]
    assert floor.min() >= 0.0, f"the mire's floor dips to {floor.min():.2f} m"


def fill_woods(level, shore, stream_line):
    """Small groups between the hand-placed woods, by rule (the board's density without its
    scatter): candidates on a jittered FILL_STEP grid; none on the Tableland, on steep ground,
    near a road, the stream, a ramp's foot, a site or a base, or where a wood already stands.
    The family follows the side: tall pines in the west (the bay's pines), round-crowned trees
    in the east except within FILL_COAST of the coast; never within FILL_APART metres of a
    tree of the other family, so every wood stays one family."""
    r = lf.Rand(2690, "fill")
    lines = [line for _, line in level.path_checks]
    stream = np.asarray(stream_line)
    feet = [RAMP_W[0], RAMP_E[0]]
    gz, gx = np.gradient(level.height, HEIGHT_CELL)
    slope = np.hypot(gx, gz)

    def pine_table():
        ps = [p for p in level.props if p["kind"].startswith("pine_")]
        return (np.array([(p["x"], p["z"]) for p in ps]).reshape(-1, 2),
                np.array([p["kind"].startswith("pine_tall_") for p in ps], dtype=bool))

    P, T = pine_table()
    placed = 0
    z = FILL_MARGIN
    while z < SIZE[1] - FILL_MARGIN:
        x = FILL_MARGIN
        while x < SIZE[0] - FILL_MARGIN:
            px = x + r.uniform(-FILL_JITTER, FILL_JITTER) * FILL_STEP
            pz = z + r.uniform(-FILL_JITTER, FILL_JITTER) * FILL_STEP
            x += FILL_STEP
            if not level.inside(px, pz):
                continue
            i, j = int(round((px - level.min_x) / HEIGHT_CELL)), int(round((pz - level.min_z) / HEIGHT_CELL))
            h, sd = level.sample_height(px, pz), shore[j, i]
            if h < FILL_MIN_HEIGHT or h > FILL_TOP_MAX or slope[j, i] > FILL_MAX_SLOPE or sd < FILL_SHORE_MIN:
                continue
            if any(np.hypot(line[:, 0] - px, line[:, 1] - pz).min() < FILL_ROAD for line in lines):
                continue
            if np.hypot(stream[:, 0] - px, stream[:, 1] - pz).min() < FILL_STREAM:
                continue
            if any(math.hypot(px - fx, pz - fz) < FILL_RAMP_FOOT for fx, fz in feet):
                continue
            if math.hypot((px - MIRE[0]) / MIRE_RADII[0], (pz - MIRE[1]) / MIRE_RADII[1]) < FILL_MIRE:
                continue
            if any(math.hypot(px - st[1], pz - st[2]) < st[3] + FILL_SITE for st in SITES):
                continue
            if any(math.hypot(px - b["x"], pz - b["z"]) < FILL_BASE for b in level.bases):
                continue
            tall = px < CENTRE[0] or sd < FILL_COAST
            if len(P):
                d = np.hypot(P[:, 0] - px, P[:, 1] - pz)
                if (d < FILL_APART)[T != tall].any() or (d < FILL_WOODED).any():
                    continue
            n0 = len(level.props)
            if r.random() < FILL_SINGLES:  # a single tree or two
                kinds = lf.PINES["tall" if tall else "dense"]
                for k in range(r.int(1, 2)):
                    kind, mh = r.choice(kinds)
                    lf._place(level, kind, px + r.uniform(-3, 3), pz + r.uniform(-3, 3), r.angle(),
                              r.uniform(*FILL_SINGLE_HEIGHT) / mh, lf._tint(r, 0.07), 2.0)
            else:
                lf.tree_group(level, px, pz, r.uniform(*FILL_RADIUS), "tall" if tall else "dense",
                              seed=r.int(0, 1 << 30), count=r.int(*(FILL_COUNT_TALL if tall else FILL_COUNT_DENSE)))
            new = [p for p in level.props[n0:] if p["kind"].startswith("pine_")]
            if new:
                P = np.vstack([P, [(p["x"], p["z"]) for p in new]])
                T = np.concatenate([T, [p["kind"].startswith("pine_tall_") for p in new]])
            placed += 1
        z += FILL_STEP
    print(f"island_02: {placed} filling groups")


def face_width(top):
    """The horizontal width of a mixed plateau face rising from the plain to `top`, for
    foot_ground."""
    h = top - PLAIN_FOOT
    bank = lf._face_run(h, BANK_TAN_SOUTH, h + 1.0, lf.PLATEAU_LEDGE, lf.PLATEAU_BANK_EASE)[3]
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
    """The Old Bridge over the gorge (bridge_old, deck along x), as on island 01: the ground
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
    r = lf.Rand(2461, "tower")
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
    r = lf.Rand(2460, "hut")
    for k in range(6):
        a, rr = r.angle(), r.uniform(5.0, 8.0) * HUT_SCALE
        lf._place(level, r.choice(lf.STONES), x + rr * math.cos(a), z + rr * math.sin(a), r.angle(),
                  r.uniform(0.8, 1.5), None, 0.8)
    lf._place(level, "boulder_b", x + 5.5 * HUT_SCALE * uz, z - 5.5 * HUT_SCALE * ux, r.angle(), 0.8, None, 1.5)
    return hut
