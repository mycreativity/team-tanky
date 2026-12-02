"""island_01: the first real island, built by hand from the kit.

About 1,000 m of land from west to east and 330 to 380 m from north to south. The fleet's
bay base lies at the west end beside a deep bay; the mountain faction's massif base lies at
the east end, south of the rock massif on its grassy mound. Two main routes run between them,
one through the north half and one through the south half, with a cross path in the middle
and spurs to the coast. Everything recognisable as a shape is placed here by hand; the small
detail (tufts, pebbles, stones, small bushes) comes from level.fill_detail().

Build: Blender --background --factory-startup --python tools/blender/build_level.py -- island_01

Where things are (x, z; the camera looks north, along -z):

    bay base        (142, 298), the bay (88, 296) west of it, the fisherman's hut on the
                    bay's north-east shore
    massif base     (975, 300), the massif (975, 236) north of it
    routes          ROUTE_N (north), ROUTE_S (south), CROSS at x ~ 550 and the spurs
    coast           beaches, grass running to the water, rock at the water (cliffs on the
                    north-east and north coast) and coast rocks; see COAST
    shapes          HILLS, BANKS, MUDS, WOODS, TALL_LINES, TORS, MASSIF_ROCKS, COAST_ROCKS

Review views (default width 130 m; Task 14 shots):

    bay base and the hut   ?level=island_01&view=140,280,130
    coast with rocks       ?level=island_01&view=300,436,130
    a tree group           ?level=island_01&view=470,330,130
    a hill with a bank     ?level=island_01&view=636,296,130
    the big muddy low      ?level=island_01&view=724,296,130
    massif base            ?level=island_01&view=975,270,130
    overview               ?level=island_01&view=550,290,1100

Order: the outline and the sea, the plain with broad rises and swells, earth patches, the
bases, the coast sections and the bay, the massif, hills, banks and muddy lows, the paths,
the hut, the rocks, the woods; then the trees too close to a path's centre line or to
another trunk are taken out. level.erode() and level.fill_detail() follow (build_level.py).
"""

import math

import numpy as np

from kit import landforms as lf
from level_lib import HEIGHT_CELL, distance_to, smoothstep

SIZE = (1100, 580)
ORIGIN = (0, 0)

PLAIN = 2.2  # the plain under the swells and the broad rises; the water is at 0
SEA = -6.0
BAY_BASE = (142.0, 298.0)
BAY = (88.0, 296.0)
BAY_RADIUS = 55.0
MASSIF_BASE = (975.0, 300.0)
MASSIF = (975.0, 236.0)
HEADLAND = (478.0, 100.0)  # the opening view's headland between two coves
OPENING_VIEW = (468.0, 176.0, 130.0)  # level.json "view": the board's framing, sea in the top corners

# The island's outline, walking with the land on the left: the south coast eastwards, the
# east coast northwards, the north coast westwards, the west coast southwards (a closed
# loop; smoothed by a closed spline). Never straight, never a regular corner.
OUTLINE = [
    (62, 404), (108, 442), (176, 463), (255, 471), (330, 456), (402, 474), (470, 492), (542, 480), (612, 461),
    (684, 470), (752, 484), (822, 471), (888, 452), (948, 428), (1006, 398),
    (1046, 352), (1064, 292), (1058, 228), (1036, 172),
    (992, 130), (930, 112), (862, 121), (792, 104), (722, 97), (652, 112), (590, 128), (560, 142), (532, 146),
    (506, 116), (478, 88), (452, 100), (428, 134), (400, 140), (372, 112), (300, 124), (232, 118), (162, 138), (106, 172),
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
    ("slope", (590, 128), (476, 88)),  # the opening view's right: grass to the water, coast rocks
    ("beach", (492, 92), (392, 138)),  # the opening view's left: a beach in the cove
    ("slope", (410, 138), (150, 145)),
    ("beach", (175, 135), (40, 300)),
]

# Routes (paths, graded by lf.path; every point by hand). They weave round the ridges, the
# muddy lows and the woods (30 to 50 m to either side), so the middle never splits into
# straight bands; the cross path doglegs over the middle ridge's saddle.
ROUTE_N = [BAY_BASE, (172, 262), (208, 222), (262, 196), (326, 214), (378, 246), (436, 234), (500, 238),
           (560, 214), (618, 246), (680, 232), (740, 204), (806, 214), (856, 244), (904, 268), (942, 292), MASSIF_BASE]
ROUTE_S = [BAY_BASE, (176, 334), (222, 376), (284, 396), (346, 372), (404, 352), (466, 376), (528, 404),
           (590, 384), (652, 358), (712, 376), (774, 398), (836, 378), (888, 348), (938, 322), MASSIF_BASE]
CROSS = [(560, 214), (580, 258), (552, 302), (572, 346), (590, 384)]
# Spurs from the routes to the coast (a beach, a viewpoint by the north beach).
SPURS = [
    [(284, 396), (318, 420), (352, 436)],
    [(560, 214), (600, 186), (628, 158), (636, 132)],
]

# Shapes, every one by hand (centre, rot, scale, seed). Banks face the camera's side and
# the south-east (local +z), so the low sun grazes them: a shaded hollow, not a black disc
# (a bank turned fully away from the sun lost both the sun and most of the sky). Each at its
# own size and turn, so no two hills read as the same stamp; two or three overlapping hills make a ridge.
HILLS = [
    ((222.0, 266.0), 1.0, 0.5, 1506),  # west ridge, with the bank hill
    ((424.0, 290.0), 0.4, 0.75, 1501),  # middle ridge, tall pines on its crest
    ((462.0, 316.0), 2.1, 0.55, 1507),
    ((668.0, 276.0), 0.6, 0.5, 1508),  # east ridge, with the second bank
    ((300.0, 166.0), 2.8, 0.5, 1502),  # by the north coast
    ((812.0, 300.0), 1.9, 0.75, 1503),  # east hills
    ((786.0, 328.0), 2.6, 0.45, 1509),
    ((382.0, 430.0), 1.0, 0.45, 1504),  # by the south coast
    ((214.0, 430.0), 2.3, 0.4, 1505),
    ((176.0, 420.0), 0.5, 0.35, 1530),  # low hills in the open, each its own shape and turn
    ((1004.0, 340.0), 1.2, 0.35, 1531),
    ((352.0, 148.0), 2.0, 0.32, 1532),
    ((760.0, 170.0), 0.4, 0.45, 1533),
]
BANKS = [
    ((252.0, 298.0), 0.75, 0.72, 1511),  # bank to the south-east, in the hill's shade
    ((636.0, 300.0), 0.6, 0.72, 1512),  # bank to the south-east, the sun grazing it
    ((686.0, 162.0), 0.5, 0.48, 1513),
    ((784.0, 428.0), 0.8, 0.45, 1514),
    ((900.0, 400.0), 0.5, 0.42, 1515),
]
MUDS = [
    ((334.0, 318.0), 1.25, 0.72, 1521),
    ((724.0, 292.0), 0.3, 0.85, 1522),  # the big muddy low east of the middle
    ((548.0, 432.0), 2.2, 0.46, 1523),
]
# Pine woods (name, [(x, z, radius, family[, count])]): large masses of three to five groups
# side by side, each group by hand; clearings with the muddy lows, the banks and the tors lie
# between them, and the east stretch between the massif base and the east hills is open with
# tors. Dense pines in the open, tall pines at the coast and on crests, mixed where they meet.
WOODS = [
    ("north-west wood, along the coast", [(195.0, 185.0, 13.0, "tall", 16), (216.0, 169.0, 12.0, "tall", 16),
        (238.0, 164.0, 17.0, "dense", 29), (260.0, 178.0, 14.5, "dense", 23), (281.0, 168.0, 9.0, "tall", 9),
        (228.0, 190.0, 13.0, "dense", 19)]),
    ("wood west of the opening view", [(352.0, 182.0, 16.5, "dense", 29), (374.0, 170.0, 17.0, "dense", 29),
        (366.0, 200.0, 12.0, "dense", 19)]),
    ("north beach wood", [(593.0, 161.0, 17.0, "dense", 29), (614.0, 174.0, 13.5, "dense", 19),
        (632.0, 155.0, 10.0, "tall", 11)]),
    ("north-east wood", [(763.0, 161.0, 15.5, "dense", 23), (784.0, 169.0, 17.0, "dense", 29),
        (807.0, 179.0, 14.5, "dense", 23), (832.0, 168.0, 13.0, "tall", 16), (856.0, 183.0, 14.5, "dense", 23),
        (796.0, 192.0, 12.0, "dense", 19), (744.0, 176.0, 11.0, "dense", 13)]),
    ("south-west wood, under the west ridge", [(218.0, 340.0, 14.5, "dense", 23), (239.0, 346.0, 16.5, "dense", 29),
        (261.0, 350.0, 15.5, "dense", 23), (282.0, 346.0, 11.0, "mixed", 13), (250.0, 364.0, 11.0, "dense", 13)]),
    ("central wood, north of the middle ridge", [(457.0, 265.0, 17.0, "dense", 29),
        (481.0, 265.0, 15.5, "dense", 23), (504.0, 270.0, 13.5, "dense", 19), (424.0, 290.0, 10.0, "tall", 11),
        (470.0, 248.0, 12.0, "dense", 19)]),
    ("wood north of the big muddy low", [(761.0, 247.0, 16.5, "dense", 29), (784.0, 254.0, 14.5, "dense", 23),
        (812.0, 300.0, 10.0, "tall", 11)]),
    ("south-west coast wood", [(200.0, 416.0, 15.5, "dense", 23), (222.0, 429.0, 9.0, "tall", 9),
        (243.0, 423.0, 16.5, "dense", 29), (264.0, 434.0, 13.5, "dense", 19), (232.0, 446.0, 10.0, "dense", 11)]),
    ("south coast wood, middle", [(397.0, 430.0, 8.0, "tall", 8), (422.0, 426.0, 15.5, "dense", 23),
        (445.0, 437.0, 13.0, "tall", 16), (466.0, 430.0, 13.5, "dense", 19), (434.0, 450.0, 10.0, "dense", 11)]),
    ("south-east coast wood", [(622.0, 429.0, 16.5, "dense", 29), (645.0, 433.0, 12.0, "mixed", 16),
        (671.0, 426.0, 16.5, "dense", 29), (694.0, 433.0, 13.5, "dense", 19), (658.0, 446.0, 11.0, "dense", 13),
        (604.0, 444.0, 10.0, "dense", 11)]),
    ("between the south banks", [(836.0, 416.0, 10.0, "tall", 11)]),
    ("wood north of the first muddy low", [(350.0, 270.0, 14.5, "dense", 23), (380.0, 262.0, 12.5, "dense", 19)]),
    ("wood by the cross path's dogleg", [(522.0, 336.0, 14.5, "dense", 23), (596.0, 326.0, 10.0, "mixed", 11)]),
    ("bay headland, north side", [(140.0, 160.0, 11.0, "tall", 17), (166.0, 140.0, 10.0, "dense", 19),
        (182.0, 200.0, 9.0, "dense", 17)]),
    ("on and round the west ridge", [(222.0, 262.0, 8.0, "tall", 14), (196.0, 302.0, 10.0, "dense", 19),
        (268.0, 232.0, 10.0, "dense", 20)]),
    ("round the first muddy low", [(370.0, 342.0, 9.0, "dense", 17), (356.0, 404.0, 10.0, "dense", 19)]),
    ("the middle ridge's south flank", [(440.0, 338.0, 9.0, "dense", 17), (520.0, 376.0, 8.0, "dense", 15)]),
    ("north of the east ridge", [(640.0, 206.0, 10.0, "dense", 19), (660.0, 128.0, 8.0, "tall", 15)]),
    ("round the big muddy low", [(690.0, 346.0, 9.0, "dense", 17), (752.0, 332.0, 8.0, "mixed", 15)]),
    ("east hills' south", [(820.0, 346.0, 9.0, "dense", 17)]),
    ("east cliff top and coast", [(1010.0, 252.0, 9.0, "tall", 15), (1040.0, 334.0, 8.0, "dense", 15),
        (880.0, 150.0, 8.0, "tall", 14)]),
    ("south coast, east and middle", [(750.0, 440.0, 10.0, "dense", 19), (810.0, 450.0, 8.0, "tall", 14),
        (505.0, 440.0, 9.0, "dense", 17)]),
    ("bay headland, south side", [(152.0, 426.0, 10.0, "dense", 19)]),
    ("groups filling the north west", [(200.0, 130.0, 15.9, "tall", 12), (362.0, 130.0, 16.4, "tall", 8),
        (317.0, 148.0, 15.0, "tall", 12), (146.0, 202.0, 14.9, "dense", 18), (299.0, 220.0, 14.2, "dense", 20),
        (164.0, 229.0, 15.7, "dense", 14)]),
    ("groups filling the north centre", [(695.0, 130.0, 16.0, "tall", 12), (479.0, 157.0, 15.6, "dense", 12),
        (551.0, 166.0, 16.6, "tall", 8), (668.0, 166.0, 16.7, "dense", 13),
        (695.0, 184.0, 16.4, "mixed", 19), (677.0, 211.0, 14.9, "mixed", 22)]),
    ("groups filling the north east", [(731.0, 130.0, 15.3, "tall", 10), (830.0, 130.0, 14.3, "tall", 10),
        (974.0, 139.0, 15.5, "tall", 8), (713.0, 157.0, 16.9, "mixed", 22), (902.0, 175.0, 16.2, "dense", 17),
        (938.0, 175.0, 16.2, "dense", 16), (830.0, 211.0, 14.2, "dense", 21), (884.0, 211.0, 14.5, "dense", 13)]),
    ("groups filling the middle west", [(191.0, 265.0, 16.6, "dense", 23), (263.0, 274.0, 16.9, "dense", 21),
        (299.0, 274.0, 15.3, "dense", 23), (281.0, 301.0, 15.4, "dense", 22), (173.0, 355.0, 16.5, "dense", 15)]),
    ("groups filling the middle centre", [(560.0, 247.0, 14.8, "dense", 17), (596.0, 256.0, 14.1, "dense", 19),
        (650.0, 256.0, 14.8, "dense", 15), (542.0, 274.0, 14.4, "mixed", 23), (668.0, 283.0, 14.7, "dense", 22),
        (641.0, 301.0, 15.4, "tall", 8), (479.0, 310.0, 15.1, "dense", 22), (407.0, 319.0, 15.8, "dense", 18),
        (479.0, 346.0, 14.1, "dense", 17), (560.0, 355.0, 15.0, "mixed", 20)]),
    ("groups filling the middle east", [(704.0, 238.0, 15.6, "dense", 13), (893.0, 247.0, 17.0, "dense", 21),
        (830.0, 256.0, 15.4, "dense", 15), (866.0, 265.0, 16.0, "dense", 22), (1046.0, 274.0, 16.8, "tall", 11),
        (920.0, 310.0, 14.4, "dense", 21), (857.0, 346.0, 14.9, "dense", 20), (929.0, 346.0, 14.4, "dense", 20),
        (722.0, 355.0, 14.2, "dense", 23), (992.0, 355.0, 17.0, "dense", 15)]),
    ("groups filling the south west", [(326.0, 364.0, 15.8, "dense", 22), (110.0, 418.0, 16.5, "tall", 9),
        (308.0, 436.0, 15.8, "tall", 10), (362.0, 445.0, 16.2, "tall", 9)]),
    ("groups filling the south centre", [(389.0, 373.0, 15.8, "dense", 20), (425.0, 373.0, 15.7, "dense", 20),
        (650.0, 373.0, 15.5, "dense", 22), (686.0, 382.0, 16.2, "mixed", 22), (452.0, 391.0, 14.3, "dense", 23),
        (587.0, 400.0, 15.3, "dense", 12), (479.0, 463.0, 16.7, "tall", 9), (533.0, 463.0, 14.9, "tall", 9)]),
    ("groups filling the south east", [(767.0, 364.0, 14.2, "mixed", 19), (893.0, 364.0, 14.1, "dense", 18),
        (1028.0, 364.0, 14.9, "tall", 11), (857.0, 382.0, 15.6, "mixed", 22), (911.0, 391.0, 14.5, "dense", 13),
        (722.0, 400.0, 15.3, "dense", 23), (794.0, 409.0, 16.8, "mixed", 14), (875.0, 409.0, 14.7, "dense", 16),
        (929.0, 418.0, 16.0, "tall", 11), (893.0, 436.0, 16.1, "tall", 12), (848.0, 454.0, 16.3, "tall", 12)]),
    ("round the massif base", [(930.0, 234.0, 12.5, "dense", 19), (1022.0, 300.0, 12.5, "dense", 19),
        (952.0, 382.0, 15.5, "dense", 23), (982.0, 406.0, 12.5, "dense", 19)]),
    ("the bay's headlands", [(112.0, 214.0, 12.0, "tall", 16), (100.0, 368.0, 12.0, "tall", 16),
        (132.0, 354.0, 11.5, "dense", 15)]),
]
# Tall pines one by one along crests and at the coast (kind, x, z, scale).
TALL_LINES = [
    ("pine_tall_a", 432.0, 136.0, 1.0), ("pine_tall_b", 446.0, 132.0, 1.05), ("pine_tall_c", 458.0, 138.0, 0.95),
    ("pine_tall_b", 506.0, 140.0, 0.9), ("pine_tall_a", 518.0, 136.0, 1.0), ("pine_tall_c", 920.0, 150.0, 1.0),
    ("pine_tall_a", 948.0, 146.0, 0.95), ("pine_tall_b", 1000.0, 174.0, 1.05), ("pine_tall_c", 1022.0, 214.0, 0.9),
    ("pine_tall_a", 214.0, 452.0, 0.9), ("pine_tall_b", 560.0, 466.0, 1.0), ("pine_tall_c", 742.0, 470.0, 0.95),
]
# Granite tors inland (rock_outcrop), the lone massifs (massif_outcrop) and coast rocks:
# outcrops at the waterline, found from an inland point towards the sea.
TORS = [((380.0, 300.0), 1709), ((770.0, 342.0), 1703), ((150.0, 388.0), 1704),
        ((236.0, 282.0), 1705), ((850.0, 302.0), 1706), ((608.0, 292.0), 1707), ((892.0, 300.0), 1708),
        ((604.0, 206.0), 1710), ((420.0, 396.0), 1716), ((872.0, 206.0), 1717)]
MASSIF_ROCKS = [("massif_b", (500.0, 300.0), 0.95, 1711), ("massif_small", (1010.0, 380.0), 0.9, 1713),
                ("massif_small", (858.0, 318.0), 0.8, 1715), ("massif_small", (724.0, 418.0), 0.8, 1718),
                ("massif_b", (300.0, 250.0), 0.85, 1714)]
COAST_ROCKS = [((300.0, 440.0), (0.0, 1.0), 1721), ((650.0, 450.0), (0.0, 1.0), 1722),
               ((790.0, 150.0), (0.0, -1.0), 1723), ((330.0, 150.0), (0.0, -1.0), 1724),
               ((990.0, 375.0), (0.6, 0.8), 1725), ((90.0, 400.0), (-0.6, 0.8), 1726),
               ((430.0, 450.0), (0.0, 1.0), 1727), ((880.0, 430.0), (0.2, 1.0), 1728),
               ((250.0, 140.0), (0.0, -1.0), 1729), ((560.0, 128.0), (0.0, -1.0), 1730),
               ((700.0, 440.0), (0.0, 1.0), 1731), ((1030.0, 300.0), (1.0, 0.0), 1732),
               ((132.0, 334.0), (-1.0, 0.1), 1733)]  # the last breaks up the bay's east shore
TRUNK_GAP = 2.8  # metres between pine trunks where two groups of a wood meet
ROUTE_CLEAR = 3.6  # metres from a path's centre line that blocking trees keep clear, so a tank passes
# The opening view (OPENING_VIEW), laid out after the board's framing; see opening_view_shapes.
OPENING = {
    "ridge": ((474.0, 120.0), 0.2, 0.38, 1801),
    "ridge_pines": [("pine_tall_a", -7.0, -2.0, 1.0), ("pine_tall_b", -1.0, -5.0, 1.05), ("pine_tall_c", 5.0, -1.0, 0.95),
                    ("pine_tall_b", -2.5, 3.5, 0.9), ("pine_tall_a", 9.5, 3.5, 0.85)],
    "bank": ((510.0, 152.0), 0.75, 0.58, 1802),  # the bank faces south-east, towards the camera
    "mud": ((464.0, 188.0), 1.45, 0.6, 1803),
    "tors": [((532.0, 184.0), 1804), ((404.0, 214.0), 1805)],
    "coast_rocks": ((538.0, 160.0), (0.15, -1.0), 1806),
    "groups": [(412.0, 172.0, 11.0, "dense", 18), (438.0, 140.0, 8.5, "dense", 14), (530.0, 226.0, 9.0, "dense", 14),
               (440.0, 222.0, 7.0, "dense", 8), (546.0, 208.0, 10.0, "dense", 18), (508.0, 228.0, 8.0, "dense", 12),
               (452.0, 154.0, 7.0, "dense", 8), (498.0, 210.0, 9.0, "dense", 14), (526.0, 212.0, 8.0, "dense", 12)],
    "path": [(436, 232), (430, 206), (424, 180), (414, 160), (404, 146)],
}
HUT_DIR = (-0.55, -0.83)  # from the bay base towards the hut's stretch of shore
# Two woodcutter's huts in clearings of two woods, door towards the open side (local +z);
# pines within WOODCUTTER_CLEARING metres are taken out.
WOODCUTTER_HUTS = [((796.0, 172.0), 0.0), ((648.0, 408.0), math.pi)]
WOODCUTTER_SCALE = 1.4
WOODCUTTER_CLEARING = 11.0
HUT_SCALE = 1.5  # the model is 6 x 4.4 m; on the owner's sheet the hut is about twice a tank long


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
    # it is never flat for long; then the sea beyond the outline. The coast landforms shape
    # the shore itself.
    # The bay and the bay base sit on low ground (lf.bay carves down to about 2.8 m only).
    rise = 3.2 * np.tanh(lf.fbm(X, Z, lf.Rand(1401, "rises").seed(), 130.0, 3) / 0.45) + 1.4
    bay_d = np.hypot(X - BAY[0], Z - BAY[1])
    low = smoothstep(180.0, 240.0, bay_d)
    level.raise_grid(np.full(level.height.shape, PLAIN) + np.clip(rise, -0.6, None) * smoothstep(25.0, 90.0, s) * low)
    lf.swells(level, seed=1402, amplitude=0.7)
    level.raise_grid(2.7 + 60.0 * smoothstep(175.0, 215.0, bay_d), "min")  # no swell above the bay's carve
    level.raise_grid(SEA - SEA * smoothstep(-28, -1, s) + 2.6 * smoothstep(-2, 14, s) + 60.0 * smoothstep(14, 40, s), "min")

    # Bare earth and dry grass patches (G1, G2) first; the landforms paint over them.
    lf.earth_patches(level, seed=1403, cover=0.17, dry=0.14)  # olive grass first, ochre patches in it (the board)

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

    # The massif with its grassy spur towards the massif base.
    m = lf.massif(level, *MASSIF, seed=1431)
    to_base = math.atan2(MASSIF_BASE[1] - MASSIF[1], MASSIF_BASE[0] - MASSIF[0])
    off = abs(math.atan2(math.sin(to_base - m["spur_dir"]), math.cos(to_base - m["spur_dir"])))
    assert off < 0.6, f"the massif's spur points {off:.2f} rad away from the massif base"

    # Hills, banks and muddy lows.
    for (x, z), rot, sc, seed in HILLS:
        lf.hill(level, x, z, rot=rot, scale=sc, seed=seed)
    for (x, z), rot, sc, seed in BANKS:
        lf.hill_bank(level, x, z, rot=rot, scale=sc, seed=seed)
    for (x, z), rot, sc, seed in MUDS:
        lf.mud_low(level, x, z, rot=rot, scale=sc, seed=seed)
    opening_view_shapes(level, after_paths=False)

    # Routes before the groups: the groups placed after them keep off the treads.
    lf.path(level, ROUTE_N, 3.6, seed=1440)
    lf.path(level, ROUTE_S, 3.6, seed=1441)
    lf.path(level, CROSS, 3.0, seed=1442)
    lf.path(level, OPENING["path"], 2.8, seed=1449)
    for i, spur in enumerate(SPURS):
        lf.path(level, spur, 2.6, seed=1443 + i)

    # The fisherman's hut on the bay's shore, the woodcutters' huts in the woods.
    place_hut(level)
    for (x, z), rot in WOODCUTTER_HUTS:
        lf._seat(level, x, z, rot, 4.0 * WOODCUTTER_SCALE, 3.0 * WOODCUTTER_SCALE)
        assert level.place("hut_woodcutter", x, z, rot, WOODCUTTER_SCALE) is not None, f"woodcutter's hut at ({x}, {z}) on a path"

    # Rocks: tors, the lone massifs, coast rocks at the waterline.
    for (x, z), seed in TORS:
        tor = lf.rock_outcrop(level, x, z, seed=seed)
        assert not tor["coast"], f"the tor at ({x}, {z}) must stand inland"
    for kind, (x, z), sc, seed in MASSIF_ROCKS:
        lf.massif_outcrop(level, x, z, kind, scale=sc, seed=seed)
    for (x, z), (dx, dz), seed in COAST_ROCKS:
        wx, wz = waterline(level, x, z, dx, dz)
        rocks = lf.rock_outcrop(level, wx, wz, seed=seed)
        assert rocks["coast"], f"the coast rocks from ({x}, {z}) must stand at the waterline"

    # Pines last: groups, then single tall pines on crests and at the coast.
    for w, (_, groups) in enumerate(WOODS):
        for g, grp in enumerate(groups):
            x, z, radius, family = grp[:4]
            lf.tree_group(level, x, z, radius, family, seed=1600 + 10 * w + g, count=grp[4] if len(grp) > 4 else None)
    opening_view_shapes(level, after_paths=True)
    for i, (kind, x, z, sc) in enumerate(TALL_LINES):
        lf._place(level, kind, x, z, 0.7 + 2.3 * i, sc, lf._tint(lf.Rand(1650, i), 0.07), 2.5)
    clear_routes(level, ROUTE_CLEAR)
    thin_trunks(level, TRUNK_GAP)
    # The clearing reaches further to the south, so the camera (looking north) sees the hut.
    level.props = [p for p in level.props if not (p["kind"].startswith(("pine_", "bush_")) and any(
        math.hypot(p["x"] - x, p["z"] - z) < (WOODCUTTER_CLEARING * 1.8 if p["z"] > z else WOODCUTTER_CLEARING)
        for (x, z), _ in WOODCUTTER_HUTS))]
    drop_misplaced_pines(level)


def opening_view_shapes(level, after_paths):
    """The opening view, composed after the board (and the vignette level): sea in the two
    top corners with a headland between them, a beach in the left cove and grass with coast
    rocks running to the water on the right, a low ridge on the headland with tall pines on
    its crest, the muddy low in the middle, a hill whose bank faces the low, granite tors to
    either side, dense pine groups round it, and a path winding past the low to the beach.
    Landforms first (after_paths False), rocks and pines after the paths."""
    o = OPENING
    if not after_paths:
        (x, z), rot, sc, seed = o["ridge"]
        lf.hill(level, x, z, rot=rot, scale=sc, seed=seed)
        (x, z), rot, sc, seed = o["bank"]
        lf.hill_bank(level, x, z, rot=rot, scale=sc, seed=seed)
        (x, z), rot, sc, seed = o["mud"]
        lf.mud_low(level, x, z, rot=rot, scale=sc, seed=seed)
        level.view = OPENING_VIEW
        return
    for (x, z), seed in o["tors"]:
        tor = lf.rock_outcrop(level, x, z, seed=seed)
        assert not tor["coast"], f"the opening view's tor at ({x}, {z}) must stand inland"
    (x, z), (dx, dz), seed = o["coast_rocks"]
    wx, wz = waterline(level, x, z, dx, dz)
    assert lf.rock_outcrop(level, wx, wz, seed=seed)["coast"], "the opening view's coast rocks must stand at the waterline"
    for g, (x, z, radius, family, count) in enumerate(o["groups"]):
        lf.tree_group(level, x, z, radius, family, seed=1800 + g, count=count)
    (rx, rz) = o["ridge"][0]
    for i, (kind, dx, dz, sc) in enumerate(o["ridge_pines"]):
        lf._place(level, kind, rx + dx, rz + dz, 0.9 + 1.7 * i, sc, lf._tint(lf.Rand(1810, i), 0.07), 0.6)


def drop_misplaced_pines(level):
    """tree_group does not look at the ground: pines that ended up at the waterline (below
    0.6 m), in mud, on slopes steeper than tangent 0.9 or inside a rock, massif, cliff piece or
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
            if (level.sample_height(p["x"], p["z"]) < 0.6 or mud[j, i] > 0.3 or slope[j, i] > 0.9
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
        lf._place(level, r.choice(lf.STONES), x + rr * math.cos(a), z + rr * math.sin(a), r.angle(), r.uniform(0.8, 1.5),
                  None, 0.8)
    lf._place(level, "boulder_b", x + 5.5 * HUT_SCALE * uz, z - 5.5 * HUT_SCALE * ux, r.angle(), 0.8, None, 1.5)
    return hut
