"""island_01: the first real island, built by hand from the kit to the level design
(docs/superpowers/specs/2026-12-02-island-01-level-design.md).

About 1,000 m of land from west to east and 330 to 380 m from north to south. The fleet's
bay base lies at the west end beside a deep bay; the mountain faction's massif base lies at
the east end, south of the granite massif on its grassy mound. Nine named places, laid out
with half-turn symmetry about CENTRE (558, 298): every feature that matters has a twin
(twin(p) = 2 * CENTRE - p), and the east side's plateau, ramps, routes, woods and sites are
made from the west side's by that turn, so they cannot drift apart. The looks differ on
purpose: pines on an earth-banked ridge by the bay, granite and cliffs by the massif.
Everything recognisable as a shape is placed here by hand; the small detail (tufts,
pebbles, stones, small bushes) comes from level.fill_detail().

Build: Blender --background --factory-startup --python tools/blender/build_level.py -- island_01

Where things are (x, z; the camera looks north, along -z):

    Fleet Bay       bay base (142, 298), the bay (88, 296) west of it, the fisherman's hut
                    on the bay's north-east shore
    Pine Ridge      the fleet's home plateau, about (318, 214), 12 m, banks with rock in places, tall pines
                    on the rim, two ramps (from the bay side and from Bay Fields)
    The Tableland   the central plateau, (558, 298), about 190 x 150 m, 26 m, a flat-topped hill:
                    banks breaking into cliff in stretches, bays and shoulders in its outline; an open
                    top with granite tors and the signal tower ruin (558, 280) by the capture
                    ring; three ramps: the west and east traverses (spurs up the flanks) and the
                    south gully
    Massif Shoulder the mountain faction's home plateau, (798, 382), twin of Pine Ridge, more rock
    The Massif      massif base (975, 300), the massif (975, 236) north of it
    Old Bridge      (704, 146): the gorge runs from the Tableland's north rim to the north coast
                    through a raised spur; the north route crosses it only on the bridge
    The Ford        (412, 450): a stream from the mire to the south beach, a stony crossing
    Mire Valley     (565, 440), mud and standing water, round-crowned woods by the coast; the
                    south road through it is a muddy track (slow)
    Westwood        (290, 412) and Eastwood (826, 184): big round-crowned woods, each with a
                    woodcutter's hut in a clearing

Routes (paths, graded by lf.path):

    north   bay -> Pine Ridge's north foot -> the cliff road under the Tableland's north face
            -> the Old Bridge -> through Eastwood -> massif           ROUTE_N
    centre  bay -> Bay Fields -> west traverse -> over the Tableland -> east traverse ->
            East Fields -> massif                                     ROUTE_C_*
    south   the north route turned about CENTRE: bay -> through Westwood -> the Ford ->
            Mire Valley -> Massif Shoulder's south foot -> massif     ROUTE_S_*
    links   across Bay Fields (x 380 to 430) and East Fields (x 690 to 740): LINK_W, LINK_E;
            the south gully joins Mire Valley to the Tableland (an earth ramp, no path)

Sites (level.json "sites"): three build pads by each base, the capture ring at the signal
tower, six resource sites in twin pairs (by each home plateau, by each wood, at the
Tableland's north-west and south-east feet). None lies where a plateau hides it from the
camera (a 26 m face hides about 22 m of ground behind it).

The Old Bridge: the deck is part of the height map. A 5 m strip across the gorge is raised to
the deck height (a dam under the model's solid core; the gorge's stream ends at both faces),
the bridge_old model stands on it lifted 5 cm (place(lift=)) so its deck draws over the
strip, and the north route's two paths end at the deck's ends (a path over the strip would
fill the gorge beside it with its shoulders). The deck's centre line lies on an even z, a row
of navigation nodes, so the 4 m slope box sees the strip as flat along that row.

Review views (default width 130 m):

    opening view (the Old Bridge)   ?level=island_01            (level.json "view")
    overview                        ?level=island_01&view=558,298,1100
    the Tableland, west ramp        ?level=island_01&view=470,300,130
    the Ford                        ?level=island_01&view=412,446,130
    Mire Valley                     ?level=island_01&view=565,430,200
    bay base                        ?level=island_01&view=160,290,130
    massif base                     ?level=island_01&view=960,290,130
    woodcutter's camp (Westwood)    ?level=island_01&view=300,410,90

Order: the outline and the sea, the plain with broad rises and the bridge's spur, earth
patches, the bases, the coast sections and the bay, the mire's basin, the massif, the
plateaus with their ramps, the gorge and the stream, the bridge, hills and muddy lows, the
paths, the sites, the huts and the tower, the rocks, the woods; then the trees too close to
a path's centre line or to another trunk are taken out. level.erode() and
level.fill_detail() follow (build_level.py).
"""

import math

import numpy as np

from kit import landforms as lf
from level_lib import HEIGHT_CELL, distance_to, smoothstep

SIZE = (1100, 580)
ORIGIN = (0, 0)

CENTRE = (558.0, 298.0)


def twin(p):
    """The point's twin under the level's half-turn about CENTRE."""
    return (2.0 * CENTRE[0] - p[0], 2.0 * CENTRE[1] - p[1])


def twins(points):
    return [twin(p) for p in points]


PLAIN = 2.2  # the plain under the swells and the broad rises; the water is at 0
SEA = -6.0
BAY_BASE = (142.0, 298.0)
BAY = (88.0, 296.0)
BAY_RADIUS = 55.0
MASSIF_BASE = (975.0, 300.0)
MASSIF = (975.0, 236.0)
HEADLAND = (478.0, 100.0)  # the north coast's headland between two coves keeps its drawn shape

# The island's outline, walking with the land on the left: the south coast eastwards, the
# east coast northwards, the north coast westwards, the west coast southwards (a closed
# loop; smoothed by a closed spline). Never straight, never a regular corner.
OUTLINE = [
    (62, 404), (108, 442), (176, 463), (255, 471), (330, 456), (402, 474), (470, 492), (542, 480), (612, 461),
    (684, 470), (752, 484), (822, 471), (888, 452), (948, 428), (1006, 398),
    (1046, 352), (1064, 292), (1058, 228), (1036, 172),
    (992, 130), (930, 112), (862, 121), (792, 104), (722, 97), (652, 112), (590, 128), (560, 142), (532, 146),
    (506, 116), (478, 88), (452, 100), (428, 134), (400, 140), (372, 112), (300, 124), (232, 118), (162, 138),
    (106, 172),
    (68, 216), (48, 270), (44, 334),
]

# Coast sections along the outline: (kind, from, to[, cliff height]) by the nearest outline
# points; consecutive sections overlap so their faded ends meet.
COAST = [
    ("beach", (40, 360), (270, 470)),
    ("slope", (240, 468), (430, 480)),
    ("beach", (400, 476), (575, 474)),
    ("slope", (545, 478), (780, 482)),
    ("beach", (750, 484), (905, 446)),
    ("slope", (880, 455), (1062, 250)),
    ("cliff", (1062, 270), (880, 118), 9.0),
    ("slope", (900, 114), (700, 100)),
    ("beach", (730, 99), (572, 136)),
    ("slope", (590, 128), (476, 88)),
    ("beach", (492, 92), (392, 138)),
    ("slope", (410, 138), (150, 145)),
    ("beach", (175, 135), (40, 300)),
]

# -- the plateaus (outlines mark the middle of the face; ramps run from the foot to the top) --

# The Tableland: point-symmetric about CENTRE, the west and north faces drawn, the rest turned.
# The west face bends in two bays behind the traverse; the north rim pushes out in a shoulder
# at (514, 216) and falls back in a bay at (562, 238), so no stretch of it runs straight.
_TABLE_HALF = [(462, 350), (476, 326), (466, 300), (482, 276), (472, 252), (492, 232), (514, 216), (540, 228),
               (562, 238), (586, 222), (610, 216), (632, 230)]
TABLELAND = _TABLE_HALF + twins(_TABLE_HALF)
TABLELAND_TOP = 26.0  # metres above the sea (the spec's height column is absolute)
# The plateaus are flat-topped hills: banks with rounded shoulders, breaking into cliff in
# stretches (edge "mixed"); their ramps are spurs built out from the face along a flank, one
# sweeping traverse each, no hairpins (roads keep to 16 %).
TABLELAND_CLIFF = 0.4  # share of the Tableland's outline that is cliff
BANK_TAN_SOUTH = 1.25  # the banks facing the camera: gentler, grassier, still sealed (steepest above 0.95)
PLAIN_FOOT = 3.0  # metres: about the ground round the plateaus' feet, to size their faces (face_width)
# The west traverse: from its foot by Bay Fields' south end north along the west face, built
# out from it, turning onto the top inside the north-west corner (its flanks stay off the north face).
RAMP_W = [(440, 382), (452, 332), (460, 288), (468, 256), (480, 240), (500, 248), (518, 262)]
RAMP_E = twins(RAMP_W)
# The south gully: cut into the south face from the mire (its foot near the symmetry axis, as
# far from both bases). Steep (about 30 %) for an earth gully, but within a tank's climb; no road.
RAMP_S = [(546, 404), (554, 380), (564, 354), (570, 336)]
RAMP_WIDTH = 9.0

# Pine Ridge and its twin Massif Shoulder: banks, rock in stretches (more on the Shoulder).
PINE_RIDGE = [(250, 236), (254, 196), (278, 174), (318, 170), (360, 176), (384, 196), (388, 228), (372, 252),
              (330, 258), (286, 256)]
SHOULDER = twins(PINE_RIDGE)
RIDGE_TOP = 12.0  # metres above the sea
RIDGE_CLIFF, SHOULDER_CLIFF = 0.12, 0.22
RIDGE_RAMPS = [  # spurs: from the bay side along the south face, from Bay Fields north along the east face
    [(238, 282), (268, 272), (300, 262), (326, 244)],
    [(394, 266), (402, 240), (404, 216), (392, 210), (372, 216)],  # turning in before the north-east corner
]
SHOULDER_RAMPS = [twins(r) for r in RIDGE_RAMPS]
RIDGE_RAMP_WIDTH = 8.0

# The gorge from inside the Tableland's north rim to the north coast, north to south at the
# bridge; the spur it cuts through (raised before the coast, so the beach still shapes the
# shore) carries the bridge's ends about 7.5 m up, 5.6 to 9 m above the gorge's floor.
GORGE = [(606, 250), (630, 226), (655, 204), (678, 186), (696, 168), (704, 146), (705, 124), (707, 100), (709, 76)]
GORGE_DEPTH = 30.0  # deeper than any ground beside it: the floor lies at landforms.GORGE_FLOOR all along, wet
GORGE_WIDTH = 10.0
SPUR = [(690, 196), (702, 150), (706, 112)]  # the spur's crest line
SPUR_RISE = 4.5  # metres added to the plain within SPUR_FLAT of the crest line
SPUR_FLAT, SPUR_FADE = 25.0, 85.0
INLAND_RISE = (6.0, 30.0)  # metres inland over which the spur's and the massif's rises come in
# The massif base stands at about 6 m (the spec's table): a broad rise under the base and the
# massif, laid before the massif's mound (which adds to the ground it finds).
MASSIF_RISE, MASSIF_RISE_FLAT, MASSIF_RISE_FADE = 3.6, 45.0, 120.0
BRIDGE = (704.0, 146.0)  # the deck's middle; the deck runs along x (rot 0), 22 m long
BRIDGE_HALF = 11.0
BRIDGE_STRIP = 2.5  # half the raised strip's width: inside the model's 5 m clear width
BRIDGE_APPROACH = 4.0  # metres of strip beyond each end of the deck, where the paths begin
BRIDGE_LIFT = 0.05

# The stream from the mire's west end through the ford to the south beach.
# north to south at the ford
STREAM = [(474, 424), (448, 427), (426, 432), (415, 441), (412, 450), (410, 460), (404, 474), (398, 494)]
FORD = (412.0, 450.0, 8.0)
# Mire Valley: a low basin (about 1 m) with muddy lows in it.
MIRE = (565.0, 440.0)
MIRE_RADII = (125.0, 36.0)
MIRE_FLOOR = 1.0
MUDS = [((492.0, 436.0), 0.3, 0.7, 1521), ((560.0, 446.0), 2.0, 0.75, 1522), ((636.0, 440.0), 1.1, 0.65, 1523)]

# -- routes (every point by hand; the south route and the east halves are turned copies) --
# Every route leaves its base along a short shared trunk (BAY_TRUNK) and branches off at a
# soft angle; long stretches get a gentle bend between their points (curvy), so no road runs
# straight.
BAY_TRUNK = (176.0, 300.0)


def curvy(points, seed, longest=34.0, amp=0.13, cap=7.0):
    """The points with a bend put into every stretch longer than `longest` metres: a midpoint
    pushed sideways by up to `amp` of the stretch (at most `cap` metres), its side by a fixed
    random draw."""
    r = lf.Rand(seed, "curvy")
    out = [tuple(map(float, points[0]))]
    for (ax, az), (bx, bz) in zip(points[:-1], points[1:]):
        L = math.hypot(bx - ax, bz - az)
        if L > longest:
            o = min(cap, amp * L) * r.uniform(0.55, 1.0) * (1 if r.random() < 0.5 else -1)
            out.append(((ax + bx) / 2.0 - (bz - az) / L * o, (az + bz) / 2.0 + (bx - ax) / L * o))
        out.append((float(bx), float(bz)))
    return out


ROUTE_N_WEST = curvy([BAY_BASE, BAY_TRUNK, (194, 280), (206, 250), (222, 214), (246, 182), (272, 162), (300, 154),
                      (346, 152),
                      (392, 162), (436, 164), (476, 158), (518, 166), (558, 170), (598, 166), (636, 158), (668, 150),
                      (689, 146)], 1470)
ROUTE_N_EAST = curvy([(719, 146), (746, 150), (780, 160), (816, 168), (866, 190), (894, 214), (910, 246), (922, 276),
                      twin(BAY_TRUNK), MASSIF_BASE], 1471)
# The south route: the north route turned, in two paths that end on the stream's banks either
# side of the ford (a path over the ford would grade its crest into a road and keep its stones off).
_ROUTE_S = twins(list(reversed(ROUTE_N_WEST + ROUTE_N_EAST)))
ROUTE_S_WEST = [p for p in _ROUTE_S if p[0] < 397] + [(403, 450)]
ROUTE_S_EAST = [(421, 450)] + [p for p in _ROUTE_S if p[0] > 427]
# The centre route: along Bay Fields, a hook into the west traverse's foot; over the top past
# the capture ring; the east half turned.
ROUTE_C_WEST = curvy([BAY_BASE, BAY_TRUNK, (210, 302), (244, 306), (278, 310), (310, 312), (342, 320), (370, 336)],
                     1472) + [(392, 358), (406, 380), (422, 390)]  # to RAMP_W's foot
# Across the top from RAMP_W's top to RAMP_E's (its twin), an S through the capture ring,
# leaving each ramp's top in its own direction (no kink).
_TOP_HALF = [(518, 262), (532, 272), (544, 286)]
ROUTE_C_TOP = curvy(_TOP_HALF + [(558, 300)] + twins(list(reversed(_TOP_HALF))), 1474)
ROUTE_C_EAST = twins(list(reversed(ROUTE_C_WEST)))  # from RAMP_E's foot
LINK_W = curvy([(436, 164), (432, 204), (426, 240), (420, 280), (406, 320), (394, 366), (380, 410), (370, 446)], 1473)
LINK_E = twins(LINK_W)

# -- sites --
SITES_WEST = [
    ("build_pad", 160.0, 232.0, 8.0), ("build_pad", 214.0, 270.0, 8.0), ("build_pad", 226.0, 326.0, 8.0),
    ("resource", 232.0, 236.0, 6.0),  # by Pine Ridge
    ("resource", 346.0, 392.0, 6.0),  # by Westwood
    ("resource", 450.0, 214.0, 6.0),  # at the Tableland's north-west foot
]
SITES = SITES_WEST + [(k, *twin((x, z)), r) for k, x, z, r in SITES_WEST] + [("capture", 558.0, 300.0, 12.5)]
TOWER = (558.0, 280.0)  # the signal tower ruin, just north of the capture ring

# -- woods: (x, z, radius, family, count); one family per wood, every group by hand --
# Westwood: a big round-crowned wood the south route runs through (the hut's clearing at
# WOODCUTTER_HUTS[0] is cut out of it later); Eastwood is its twin.
WESTWOOD = [(236, 378, 15.0, "dense", 26), (262, 372, 16.0, "dense", 28), (288, 376, 15.0, "dense", 26),
            (314, 380, 14.0, "dense", 24), (222, 402, 15.0, "dense", 24), (248, 400, 16.0, "dense", 28),
            (274, 404, 14.0, "dense", 24), (328, 408, 14.0, "dense", 24), (236, 426, 15.0, "dense", 26),
            (262, 428, 16.0, "dense", 28), (318, 432, 14.0, "dense", 24), (344, 428, 13.0, "dense", 20),
            (252, 450, 13.0, "dense", 20), (280, 452, 14.0, "dense", 22), (308, 452, 13.0, "dense", 20),
            (336, 452, 12.0, "dense", 18), (192, 398, 13.0, "dense", 20), (200, 424, 12.0, "dense", 18)]
WOODS = [
    ("Westwood", WESTWOOD),
    ("Eastwood", [(*twin((x, z)), r, f, n) for x, z, r, f, n in WESTWOOD]),
    ("the mire's wood, by the coast", [(452, 470, 13.0, "dense", 20), (486, 468, 14.0, "dense", 22),
                                       (520, 470, 14.0, "dense", 22), (556, 466, 13.0, "dense", 20),
                                       (592, 462, 14.0, "dense", 22), (628, 460, 13.0, "dense", 20),
                                       (662, 458, 13.0, "dense", 20), (698, 466, 12.0, "dense", 16)]),
    ("the mire's wood, under the Tableland", [(492, 404, 13.0, "dense", 20), (524, 400, 12.0, "dense", 18),
                                              (662, 410, 12.0, "dense", 16)]),
    ("tall pines on Pine Ridge's rim", [(262, 208, 9.0, "tall", 11), (300, 184, 9.0, "tall", 10),
                                         (372, 210, 8.0, "tall", 9), (346, 246, 8.0, "tall", 8),
                                         (336, 182, 8.0, "tall", 8), (274, 242, 8.0, "tall", 8)]),
    ("tall pines on the Tableland's rim", [(492, 352, 8.0, "tall", 9), (612, 240, 7.0, "tall", 7),
                                           (644, 330, 7.0, "tall", 7), (506, 240, 7.0, "tall", 7),
                                           (616, 358, 7.0, "tall", 7)]),
    ("tall pines on the spur's cliff tops", [(668, 126, 8.0, "tall", 9), (736, 122, 8.0, "tall", 8),
                                             (650, 176, 7.0, "tall", 6)]),
    ("tall pines on the north coast", [(150, 152, 12.0, "tall", 18), (184, 166, 11.0, "tall", 14),
                                       (198, 136, 10.0, "tall", 14), (236, 138, 9.0, "tall", 11),
                                       (282, 138, 9.0, "tall", 10), (340, 132, 9.0, "tall", 11),
                                       (480, 118, 10.0, "tall", 13), (456, 136, 8.0, "tall", 9),
                                       (540, 146, 8.0, "tall", 9), (604, 146, 9.0, "tall", 10)]),
    ("tall pines on the west and south-west coast", [(112, 214, 11.0, "tall", 14), (100, 368, 11.0, "tall", 14),
                                                     (124, 410, 10.0, "tall", 12), (150, 446, 9.0, "tall", 10)]),
    ("tall pines on the south and east coasts", [(744, 474, 10.0, "tall", 13), (786, 476, 10.0, "tall", 13),
                                                 (850, 466, 10.0, "tall", 13), (902, 446, 9.0, "tall", 10),
                                                 (1010, 252, 11.0, "tall", 15), (1040, 334, 9.0, "tall", 12),
                                                 (1032, 206, 9.0, "tall", 11), (930, 140, 10.0, "tall", 13),
                                                 (968, 150, 9.0, "tall", 10), (1000, 404, 9.0, "tall", 11),
                                                 (954, 424, 9.0, "tall", 10)]),
    ("round-crowned groups by the massif base", [(1012, 300, 11.0, "dense", 16), (1004, 368, 11.0, "dense", 14)]),
]
WOODCUTTER_HUTS = [((302.0, 398.0), 0.0), (twin((302.0, 398.0)), math.pi)]  # door (local +z) to the road
WOODCUTTER_SCALE = 1.4
WOODCUTTER_CLEARING = 11.0
HUT_DIR = (-0.55, -0.83)  # from the bay base towards the fisherman's hut's stretch of shore
HUT_SCALE = 1.5

# Rolling hills between the plateaus, granite tors and the coast rocks.
HILLS = [((206.0, 432.0), 2.3, 0.4, 1505), ((910.0, 164.0), 0.9, 0.4, 1506), ((470.0, 128.0), 0.2, 0.36, 1801),
         ((176.0, 420.0), 0.5, 0.33, 1530), ((1004.0, 340.0), 1.2, 0.33, 1531)]
TORS = [((592.0, 256.0), 1709), ((524.0, 340.0), 1703),  # on the Tableland's top
        ((772.0, 372.0), 1704), ((826.0, 400.0), 1705),  # on Massif Shoulder
        ((150.0, 388.0), 1706), ((480.0, 190.0), 1707)]
COAST_ROCKS = [((300.0, 440.0), (0.0, 1.0), 1721), ((650.0, 450.0), (0.0, 1.0), 1722),
               ((790.0, 150.0), (0.0, -1.0), 1723), ((330.0, 150.0), (0.0, -1.0), 1724),
               ((990.0, 375.0), (0.6, 0.8), 1725), ((90.0, 400.0), (-0.6, 0.8), 1726),
               ((880.0, 430.0), (0.2, 1.0), 1728), ((250.0, 140.0), (0.0, -1.0), 1729),
               ((560.0, 150.0), (0.0, -1.0), 1730), ((1030.0, 300.0), (1.0, 0.0), 1732),
               ((132.0, 334.0), (-1.0, 0.1), 1733), ((538.0, 160.0), (0.15, -1.0), 1806)]
MASSIF_ROCKS = [("massif_small", (1010.0, 380.0), 0.9, 1713)]
# fill_woods: the rule-placed groups between the woods.
FILL_STEP = 22.0  # metres between candidates
FILL_BAY_FIELDS = (372.0, 170.0, 434.0, 420.0)  # x0, z0, x1, z1 kept open (East Fields: its twin)
FILL_TOP_MAX = 18.0  # metres: nothing on the Tableland's open top
FILL_ROAD = 11.0  # metres from a road's centre line
FILL_COAST = 45.0  # metres from the coast: tall pines
FILL_HIGH = 8.0  # metres up: tall pines (ridges, rims, the spur)
FILL_APART = 30.0  # metres from a tree of the other family
FILL_WOODED = 9.0  # metres from any tree: already wooded
FILL_MARGIN = 50.0  # metres from the level's edge where the candidate grid starts
FILL_JITTER = 0.4  # share of FILL_STEP a candidate moves off its grid point
FILL_MIN_HEIGHT = 1.0  # metres: no groups on the wet shore or in the mire's pools
FILL_MAX_SLOPE = 0.45  # tangent: no groups on faces and banks
FILL_SHORE_MIN = 8.0  # metres inland at least
FILL_SITE = 12.0  # metres beyond a site's radius
FILL_BASE = 40.0  # metres from a base
FILL_SINGLES = 0.25  # share of candidates that get a single tree or two instead of a group
FILL_SINGLE_HEIGHT = (11.0, 16.0)  # metres
FILL_RADIUS = (7.0, 10.0)  # metres: a group's radius
FILL_COUNT_TALL, FILL_COUNT_DENSE = (7, 11), (10, 16)  # trees in a group
TRUNK_GAP = 2.8  # metres between pine trunks where two groups of a wood meet
ROUTE_CLEAR = 3.6  # metres from a path's centre line that blocking trees keep clear, so a tank passes
OPENING_VIEW = (700.0, 168.0, 130.0)  # level.json "view": the Old Bridge over the gorge, the sea above


# -- outline helpers -------------------------------------------------------------------

def closed_spline(points, spacing=1.0):
    """A closed Catmull-Rom spline through the points, resampled every `spacing` metres:
    (N, 2), the first point not repeated at the end."""
    P = np.asarray(points, dtype=np.float64)
    n = len(P)
    t = np.linspace(0.0, 1.0, 48, endpoint=False)[:, None]
    parts = []
    for i in range(n):
        p0, p1, p2, p3 = P[(i - 1) % n], P[i], P[(i + 1) % n], P[(i + 2) % n]
        parts.append(0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                            + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t))
    dense = np.vstack(parts + [P[:1]])
    seg = np.hypot(*np.diff(dense, axis=0).T)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    m = int(math.ceil(cum[-1] / spacing))
    s = np.linspace(0.0, cum[-1], m, endpoint=False)
    return np.stack([np.interp(s, cum, dense[:, 0]), np.interp(s, cum, dense[:, 1])], axis=1)


def wander(loop, seed):
    """The loop pushed in and out along its normal by a slow wander (headlands and coves of
    30 to 120 m) and a faster one (10 to 30 m), so the coast never runs smooth for long."""
    seg = np.roll(loop, -1, axis=0) - np.roll(loop, 1, axis=0)
    seg /= np.maximum(np.hypot(seg[:, 0], seg[:, 1]), 1e-9)[:, None]
    normal = np.stack([seg[:, 1], -seg[:, 0]], axis=1)  # to the left of the walk: inland
    t = np.arange(len(loop), dtype=np.float64)
    r = lf.Rand(seed, "wander")
    n = len(loop)
    # Periodic along the loop: the noise is read on a circle, so the start meets the end.
    a = t / n * 2.0 * math.pi
    rad = n / (2.0 * math.pi)
    cx, cz = rad * np.cos(a), rad * np.sin(a)
    w = 10.0 * np.tanh(lf.fbm(cx, cz, r.seed(), 70.0, 2) / 0.4) + 3.5 * lf.fbm(cx, cz, r.seed(), 22.0, 2) / 0.4
    # The headland and coves of the opening view keep the shape drawn in OUTLINE.
    w *= smoothstep(70.0, 130.0, np.hypot(loop[:, 0] - HEADLAND[0], loop[:, 1] - HEADLAND[1]))
    return loop + normal * w[:, None]


def land_mask(level, loop):
    """Nodes inside the closed loop (even-odd scanlines along x, one per node row)."""
    X, Z = level.grid_xz()
    xs = X[0]
    a = loop
    b = np.roll(loop, -1, axis=0)
    mask = np.zeros(level.height.shape, dtype=bool)
    for j in range(level.nz):
        z = level.min_z + j * HEIGHT_CELL
        cross = (a[:, 1] <= z) != (b[:, 1] <= z)
        if not cross.any():
            continue
        aa, bb = a[cross], b[cross]
        xc = np.sort(aa[:, 0] + (z - aa[:, 1]) * (bb[:, 0] - aa[:, 0]) / (bb[:, 1] - aa[:, 1]))
        for k in range(0, len(xc) - 1, 2):
            mask[j] |= (xs >= xc[k]) & (xs < xc[k + 1])
    return mask


def signed_distance(level, mask, cap=60.0):
    """Metres to the outline, positive on land (capped at `cap`)."""
    return np.where(mask, distance_to(~mask, HEIGHT_CELL, cap), -distance_to(mask, HEIGHT_CELL, cap))


def section(loop, start, end, step=6.0):
    """The outline from the point nearest `start` to the point nearest `end`, in loop order,
    every `step` metres."""
    i0 = int(np.argmin(np.hypot(loop[:, 0] - start[0], loop[:, 1] - start[1])))
    i1 = int(np.argmin(np.hypot(loop[:, 0] - end[0], loop[:, 1] - end[1])))
    idx = np.arange(i0, i1 + 1) if i1 >= i0 else np.concatenate([np.arange(i0, len(loop)), np.arange(0, i1 + 1)])
    k = max(1, int(round(step)))
    pts = loop[idx][::k]
    if (idx[-1] - idx[0]) % k:
        pts = np.vstack([pts, loop[idx[-1]][None]])
    return [tuple(map(float, p)) for p in pts]


def waterline(level, x, z, dx, dz, reach=120.0):
    """The first point from (x, z) along (dx, dz) where the ground drops below the water."""
    l = math.hypot(dx, dz)
    dx, dz = dx / l, dz / l
    for k in range(int(reach / 0.25)):
        px, pz = x + dx * k * 0.25, z + dz * k * 0.25
        if not level.inside(px, pz):
            break
        if level.sample_height(px, pz) <= 0.0:
            return px, pz
    raise ValueError(f"no water within {reach} m of ({x}, {z}) towards ({dx:.2f}, {dz:.2f})")


# -- the build -----------------------------------------------------------------------

def build(level):
    loop = wander(closed_spline(OUTLINE, 1.0), seed=1400)
    land = land_mask(level, loop)
    s = signed_distance(level, land)
    X, Z = level.grid_xz()

    # The plain, the gentle swells (R1) and broad rises of a few metres over the island, so
    # it is never flat for long; the bridge's spur; then the sea beyond the outline. The coast
    # landforms shape the shore itself. The bay and the bay base sit on low ground (lf.bay
    # carves down to about 2.8 m only).
    rise = 3.2 * np.tanh(lf.fbm(X, Z, lf.Rand(1401, "rises").seed(), 130.0, 3) / 0.45) + 1.4
    bay_d = np.hypot(X - BAY[0], Z - BAY[1])
    low = smoothstep(180.0, 240.0, bay_d)
    level.raise_grid(np.full(level.height.shape, PLAIN) + np.clip(rise, -0.6, None) * smoothstep(25.0, 90.0, s) * low)
    lf.swells(level, seed=1402, amplitude=0.7)
    spur_d = np.full(X.shape, 1e9)
    for (ax, az), (bx, bz) in zip(SPUR[:-1], SPUR[1:]):
        ux, uz = bx - ax, bz - az
        t = np.clip(((X - ax) * ux + (Z - az) * uz) / (ux * ux + uz * uz), 0.0, 1.0)
        spur_d = np.minimum(spur_d, np.hypot(X - ax - t * ux, Z - az - t * uz))
    level.raise_grid(SPUR_RISE * (1.0 - smoothstep(SPUR_FLAT, SPUR_FADE, spur_d)) * smoothstep(*INLAND_RISE, s))
    massif_d = np.hypot(X - MASSIF_BASE[0], (Z - MASSIF_BASE[1]) * 1.3)
    level.raise_grid(MASSIF_RISE * (1.0 - smoothstep(MASSIF_RISE_FLAT, MASSIF_RISE_FADE, massif_d))
                     * smoothstep(*INLAND_RISE, s))
    level.raise_grid(2.7 + 60.0 * smoothstep(175.0, 215.0, bay_d), "min")  # no swell above the bay's carve
    level.raise_grid(SEA - SEA * smoothstep(-28, -1, s) + 2.6 * smoothstep(-2, 14, s) + 60.0 * smoothstep(14, 40, s),
                     "min")

    # Bare earth and dry grass patches (G1, G2) first; the landforms paint over them.
    lf.earth_patches(level, seed=1403, cover=0.17, dry=0.14)

    # Bases first: cliff_wall keeps their start areas clear.
    level.base("bay", *BAY_BASE, 12)
    level.base("massif", *MASSIF_BASE, 12)

    # The coast, section by section, then the bay.
    for i, sec in enumerate(COAST):
        kind, a, b = sec[:3]
        pts = section(loop, a, b)
        if kind == "beach":
            lf.beach(level, pts, seed=1410 + i)
        elif kind == "slope":
            lf.coast_slope(level, pts, seed=1410 + i)
        else:
            lf.cliff(level, pts, sec[3], seed=1410 + i)
    lf.bay(level, *BAY, BAY_RADIUS, seed=1430)

    # Mire Valley's basin: the ground let down to about a metre (never below the water).
    rho = np.hypot((X - MIRE[0]) / MIRE_RADII[0], (Z - MIRE[1]) / MIRE_RADII[1])
    rho = rho + 0.12 * lf.fbm(X, Z, lf.Rand(1404, "mire").seed(), 30.0, 2) / 0.4
    floor = MIRE_FLOOR + 0.35 * lf.fbm(X, Z, lf.Rand(1405, "mire").seed(), 18.0, 2) / 0.4
    level.raise_grid(floor + 30.0 * smoothstep(0.85, 1.6, rho), "min")

    # The massif with its grassy spur towards the massif base.
    m = lf.massif(level, *MASSIF, seed=1431)
    to_base = math.atan2(MASSIF_BASE[1] - MASSIF[1], MASSIF_BASE[0] - MASSIF[0])
    off = abs(math.atan2(math.sin(to_base - m["spur_dir"]), math.cos(to_base - m["spur_dir"])))
    assert off < 0.6, f"the massif's spur points {off:.2f} rad away from the massif base"

    # The plateaus. plateau() raises by `height` above the mean ground round its foot, so the
    # height asked for is the absolute top less that ground (measured the same way here).
    spur = {"width": RAMP_WIDTH, "style": "spur"}
    table = lf.plateau(level, TABLELAND, TABLELAND_TOP - foot_ground(level, TABLELAND, face_width(TABLELAND_TOP)),
                       [RAMP_W + [spur], RAMP_E + [spur], RAMP_S + [RAMP_WIDTH]], edge="mixed", seed=1450,
                       cliff_share=TABLELAND_CLIFF, bank_tan_south=BANK_TAN_SOUTH)
    rspur = {"width": RIDGE_RAMP_WIDTH, "style": "spur"}
    ridge = lf.plateau(level, PINE_RIDGE, RIDGE_TOP - foot_ground(level, PINE_RIDGE, face_width(RIDGE_TOP)),
                       [r + [rspur] for r in RIDGE_RAMPS], edge="mixed", seed=1451, cliff_share=RIDGE_CLIFF,
                       bank_tan_south=BANK_TAN_SOUTH)
    shoulder = lf.plateau(level, SHOULDER, RIDGE_TOP - foot_ground(level, SHOULDER, face_width(RIDGE_TOP)),
                          [r + [rspur] for r in SHOULDER_RAMPS], edge="mixed", seed=1452,
                          cliff_share=SHOULDER_CLIFF, bank_tan_south=BANK_TAN_SOUTH)
    print(f"island_01: Tableland top {table['height']:.1f} m, Pine Ridge {ridge['height']:.1f} m, "
          f"Massif Shoulder {shoulder['height']:.1f} m")

    # The gorge from the Tableland to the north coast, the stream from the mire to the south
    # beach, and the bridge over the gorge.
    g = lf.gorge(level, GORGE, GORGE_DEPTH, GORGE_WIDTH, seed=1453)
    assert g["stream"] and g["floor"][1] <= 0.61, f"the gorge must be wet all along: floor {g['floor']}"
    lf.stream(level, STREAM, width=4.5, seed=1454, fords=[FORD])
    deck = old_bridge(level)

    # Hills and muddy lows.
    for (x, z), rot, sc, seed in HILLS:
        lf.hill(level, x, z, rot=rot, scale=sc, seed=seed)
    for (x, z), rot, sc, seed in MUDS:
        lf.mud_low(level, x, z, rot=rot, scale=sc, seed=seed)

    # Routes before the groups: the groups placed after them keep off the treads. The ramps'
    # paths follow the centre lines plateau() returns.
    ramp_w, ramp_e = table["ramps"][0], table["ramps"][1]
    # The links first, from road to road: the roads laid after them grade the junctions.
    lf.path(level, LINK_W, 3.0, seed=1446)
    lf.path(level, LINK_E, 3.0, seed=1447)
    lf.path(level, ROUTE_N_WEST, 3.6, seed=1440)
    lf.path(level, ROUTE_N_EAST, 3.6, seed=1441)
    lf.path(level, ROUTE_S_WEST, 3.6, seed=1442)
    lf.path(level, ROUTE_S_EAST, 3.6, seed=1448)
    lf.path(level, ROUTE_C_WEST + ramp_w[::2], 3.6, seed=1443)
    lf.path(level, ROUTE_C_TOP, 3.6, seed=1444)
    lf.path(level, ramp_e[::-2] + ROUTE_C_EAST, 3.6, seed=1445)
    for i, line in enumerate(ridge["ramps"] + shoulder["ramps"]):  # tracks up the home plateaus
        lf.path(level, line[::2], 3.0, seed=1460 + i)
    # Through Mire Valley the south road is a muddy track: mud worked into its tread (below
    # the 0.45 share where the water field shows standing water), so the south route is slow.
    paint = np.clip(level.ground, 0.0, None)
    road = paint[..., 3] / np.maximum(paint.sum(axis=2), 1e-12)
    level.paint_grid("mud", np.where((rho < 0.95) & (road > 0.3), 0.42 * smoothstep(0.3, 0.6, road), np.nan))

    # The fisherman's hut on the bay's shore, the woodcutters' huts in the woods, the tower.
    place_hut(level)
    for (x, z), rot in WOODCUTTER_HUTS:
        lf._seat(level, x, z, rot, 4.0 * WOODCUTTER_SCALE, 3.0 * WOODCUTTER_SCALE)
        hut = level.place("hut_woodcutter", x, z, rot, WOODCUTTER_SCALE)
        assert hut is not None, f"woodcutter's hut at ({x}, {z}) on a path"
    place_tower(level)

    # Sites: after every landform that changes the height near them (the export checks it).
    for kind, x, z, r in SITES:
        level.site(kind, x, z, r)

    # Rocks: tors, the lone massif, coast rocks at the waterline.
    for (x, z), seed in TORS:
        tor = lf.rock_outcrop(level, x, z, seed=seed)
        assert not tor["coast"], f"the tor at ({x}, {z}) must stand inland"
    for kind, (x, z), sc, seed in MASSIF_ROCKS:
        lf.massif_outcrop(level, x, z, kind, scale=sc, seed=seed)
    for (x, z), (dx, dz), seed in COAST_ROCKS:
        wx, wz = waterline(level, x, z, dx, dz)
        rocks = lf.rock_outcrop(level, wx, wz, seed=seed)
        assert rocks["coast"], f"the coast rocks from ({x}, {z}) must stand at the waterline"

    # Pines last, one family per wood.
    for w, (_, groups) in enumerate(WOODS):
        for k, (x, z, radius, family, count) in enumerate(groups):
            lf.tree_group(level, x, z, radius, family, seed=1600 + 20 * w + k, count=count)
    fill_woods(level, s)
    clear_routes(level, ROUTE_CLEAR)
    thin_trunks(level, TRUNK_GAP)
    # The clearing reaches further to the camera's side, so the camera (looking north) sees the hut.
    level.props = [p for p in level.props if not (p["kind"].startswith(("pine_", "bush_")) and any(
        math.hypot(p["x"] - x, p["z"] - z) < (WOODCUTTER_CLEARING * 1.8 if p["z"] > z else WOODCUTTER_CLEARING)
        for (x, z), _ in WOODCUTTER_HUTS))]
    drop_misplaced_pines(level)
    level.view = OPENING_VIEW

    kinds = [p["kind"] for p in level.props]
    assert kinds.count("bridge_old") == 1 and kinds.count("ruin_tower") == 1, "the bridge and the tower stand"
    assert kinds.count("hut_woodcutter") == 2 and kinds.count("hut_fisher") == 1, "the huts stand"
    print(f"island_01: the bridge's deck at {deck:.2f} m, the gorge floor {g['floor'][0]:.2f} m")


def fill_woods(level, shore):
    """Small groups between the hand-placed woods, by rule (the board's density without its
    scatter): candidates on a jittered FILL_STEP grid; none in Bay Fields or East Fields, on
    the Tableland's top, on steep ground, near a road, a site or a base, or where a wood
    already stands. The family follows the ground: tall pines within FILL_COAST metres of the
    coast or above FILL_HIGH metres (ridges, rims, the spur), round-crowned trees in the lows;
    never within FILL_APART metres of a tree of the other family, so every wood stays one
    family. `shore` is the signed distance to the outline (metres, positive on land)."""
    r = lf.Rand(1690, "fill")
    lines = [line for _, line in level.path_checks]
    gz, gx = np.gradient(level.height, HEIGHT_CELL)
    slope = np.hypot(gx, gz)
    fields = [FILL_BAY_FIELDS, (*twin(FILL_BAY_FIELDS[2:]), *twin(FILL_BAY_FIELDS[:2]))]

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
            if any(x0 <= px <= x1 and z0 <= pz <= z1 for x0, z0, x1, z1 in fields):
                continue
            if any(np.hypot(line[:, 0] - px, line[:, 1] - pz).min() < FILL_ROAD for line in lines):
                continue
            if any(math.hypot(px - st[1], pz - st[2]) < st[3] + FILL_SITE for st in SITES):
                continue
            if any(math.hypot(px - b["x"], pz - b["z"]) < FILL_BASE for b in level.bases):
                continue
            tall = sd < FILL_COAST or h > FILL_HIGH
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
    print(f"island_01: {placed} filling groups")


def face_width(top):
    """The horizontal width of a mixed plateau face rising from the plain to `top` (the wider
    of its bank and cliff profiles, as plateau() lays them out), for foot_ground."""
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
    """The Old Bridge over the gorge (bridge_old, deck along x): the ground along the deck and
    BRIDGE_APPROACH metres beyond each end is set to the deck height (the higher of the
    ground just beyond the two ends) in a strip BRIDGE_STRIP either side of the centre line,
    which lies on an even z (a row of navigation nodes); painted as path, its direction along
    x. Props are kept off the deck and round it; the model stands on the strip, lifted
    BRIDGE_LIFT so its deck draws over the ground. Returns the deck height."""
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
    (local +z) towards the ring; fallen stones round it."""
    x, z = TOWER
    lf._seat(level, x, z, 0.0, 3.5, 3.5)
    assert level.place("ruin_tower", x, z, 0.0, 1.0) is not None, "the tower stands on a path or a site"
    r = lf.Rand(1461, "tower")
    for k in range(5):
        a, rr = r.uniform(math.pi, 2.0 * math.pi), r.uniform(5.0, 8.0)  # its north side, away from the ring
        lf._place(level, r.choice(lf.STONES + lf.RUBBLE), x + rr * math.cos(a), z + rr * math.sin(a), r.angle(),
                  r.uniform(0.8, 1.4), None, 0.8)


def drop_misplaced_pines(level):
    """tree_group does not look at the ground: pines that ended up at the waterline (below
    0.8 m, so erode's rills never bring one below the 0.6 m the tests ask), in mud, on slopes
    steeper than tangent 0.9 or inside a rock, massif, cliff piece or
    the hut are taken out."""
    g = np.clip(level.ground, 0.0, None)
    mud = g[..., 4] / np.maximum(g.sum(axis=2), 1e-12)
    gz, gx = np.gradient(level.height, HEIGHT_CELL)
    slope = np.hypot(gx, gz)
    solid = [c for p in level.props if p["blocks"] and not p["kind"].startswith("pine_") for c in lf._footprint(p)]
    keep = []
    for p in level.props:
        if p["kind"].startswith("pine_"):
            j = min(level.nz - 1, max(0, int(round((p["z"] - level.min_z) / HEIGHT_CELL))))
            i = min(level.nx - 1, max(0, int(round((p["x"] - level.min_x) / HEIGHT_CELL))))
            if (level.sample_height(p["x"], p["z"]) < 0.8 or mud[j, i] > 0.3 or slope[j, i] > 0.9
                    or any((p["x"] - cx) ** 2 + (p["z"] - cz) ** 2 < (cr + 0.5) ** 2 for cx, cz, cr in solid)):
                continue
        keep.append(p)
    level.props = keep


def thin_trunks(level, gap):
    """Where two groups of a wood meet, a later pine closer than `gap` to an earlier one is
    taken out (the groups do not see each other's trees)."""
    kept, pines = [], []
    for p in level.props:
        if p["kind"].startswith("pine_"):
            if any((p["x"] - q["x"]) ** 2 + (p["z"] - q["z"]) ** 2 < gap * gap for q in pines):
                continue
            pines.append(p)
        kept.append(p)
    level.props = kept


def clear_routes(level, margin):
    """Blocking trees whose trunk stands within `margin` metres of a path's centre line are
    taken out (a tree at the tread's edge would close the path to a 1.9 m tank)."""
    lines = [line for _, line in level.path_checks]
    keep = []
    for p in level.props:
        if p["blocks"] and p["kind"].startswith("pine_"):
            near = False
            for line in lines:
                d = np.hypot(line[:, 0] - p["x"], line[:, 1] - p["z"])
                if d.min() < margin + p["radius"]:
                    near = True
                    break
            if near:
                continue
        keep.append(p)
    level.props = keep


def place_hut(level):
    """The hut on the shore beside the bay base: the first dry ground (1.2 m up) along
    HUT_DIR from the base's side of the bay, a few metres inland, its footprint levelled,
    its door (local +z) facing the water; loose stones and a boulder by it."""
    bx, bz = BAY_BASE
    l = math.hypot(*HUT_DIR)
    ux, uz = HUT_DIR[0] / l, HUT_DIR[1] / l
    # From the base out along HUT_DIR until the water, then back inland to dry, level ground.
    wx, wz = waterline(level, bx, bz, ux, uz)
    sx, sz = BAY[0] - wx, BAY[1] - wz  # towards the bay's middle: the open water
    sl = math.hypot(sx, sz)
    sx, sz = sx / sl, sz / sl
    x, z = wx, wz
    while level.sample_height(x, z) < 1.2:
        x, z = x - sx * 0.5, z - sz * 0.5
    x, z = x - sx * 3.0 * HUT_SCALE, z - sz * 3.0 * HUT_SCALE
    d = math.hypot(x - bx, z - bz)
    assert d > 12.0 + 3.5 * HUT_SCALE + 2.0, f"the hut at ({x:.1f}, {z:.1f}) is {d:.1f} m from the bay base"
    rot = math.atan2(sx, sz)  # local +z (the door) towards the water
    lf._seat(level, x, z, rot, 4.2 * HUT_SCALE, 3.2 * HUT_SCALE)
    hut = level.place("hut_fisher", x, z, rot, HUT_SCALE)
    assert hut is not None, "the hut stands on a path's tread"
    r = lf.Rand(1460, "hut")
    for k in range(6):
        a, rr = r.angle(), r.uniform(5.0, 8.0) * HUT_SCALE
        lf._place(level, r.choice(lf.STONES), x + rr * math.cos(a), z + rr * math.sin(a), r.angle(),
                  r.uniform(0.8, 1.5), None, 0.8)
    lf._place(level, "boulder_b", x + 5.5 * HUT_SCALE * uz, z - 5.5 * HUT_SCALE * ux, r.angle(), 0.8, None, 1.5)
    return hut
