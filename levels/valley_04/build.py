"""valley_04, Dry River: a small valley with a shot-up village on a dry riverbed, green against desert (issues #357 and #388). The frame is
valley_02's: 210 x 252 m from (0, 0), a rock rim, the HQs and pads, camera and zoom.

North is -z. The south half is grassland, the north half desert; the riverbed between them, about 1.3 m deep, runs from the west rim to the east
rim and can be driven through everywhere. Three ways cross it: the main road through the village and a ford on either side.

Fair without being symmetric: nothing here has a twin. What is equal is what a side can do with its bank, and that is measured (the drive times to
the crossings, the sheltered ground, the places for a Kestrel and a Viper, the lines of fire; tests/valley_04.test.js), not copied:

    South, green     one strong point: in the west a spur of the valley's wall runs out into the field and breaks up into boulders, with a hollow
                     in its lee. The east is open grass with one clump of pines: nothing to hide behind, but a short, straight road to the ford;
                     the river's own bank stands a little higher on either side of that road, and keeps what stands far back from firing into it
    North, desert    spread out, from place to place: a crescent dune in the west that vehicles can drive over, a rock by the river, and in the
                     east a ruined farm behind what is left of its earth wall. The west road runs under the dune's sand and comes out on its
                     other side, the east road goes the long way round the farm
    Speed            goes by the kind of ground, the same on both banks: roads 9 m/s, the bed's loose silt 6, all other ground 7, whatever it looks
                     like (dress(); navgrid.js: path 9, earth 8, grass 7, sand 5 m/s)

What it draws is kept within valley_03's budget (fast on phones first): few kinds of props, the ones that block each with a middle and a far model,
a handful of loose ones in the village, no texture or shader step of its own, and no edge of rock that needs a finer ground mesh on a phone
(src/render/rim_strips.js featurePatches): its sides fall less than a metre for each metre.

Build: python3 tools/blender/build_level.py -- valley_04 (or through Blender, see build_level.py).
base_sites.json is set by hand (the HQ spots, the same as level.json's bases); there is no scrap.json.

Where things are (x, z): the HQs at (105, 201) and (105, 51); the crossings at (66, 118), (119, 129) and (147, 118); everything else in the tables.
"""

import math

import numpy as np

from kit import landforms as lf
from level_lib import HEIGHT_CELL, smoothstep
from island_lib import land_mask, wander

SIZE = (210, 252)  # even, and x 105 odd: see valley_02
ORIGIN = (0, 0)
NAME = "valley_04"
FIELD = (ORIGIN[0], ORIGIN[0] + SIZE[0], ORIGIN[1], ORIGIN[1] + SIZE[1])  # level.json "field": the rim's outer line
ZOOM = (50, 270)  # level.json "zoom": metres of view width, closest and widest
OPENING_VIEW = (105.0, 126.0, 200.0)

PLAIN = 3.1  # metres above the water level
HQ_SOUTH, HQ_NORTH = (105.0, 201.0), (105.0, 51.0)  # side 0 (bay), side 1 (massif)
PAD = (30.0, 22.0, 12.0)  # half width (x), half depth (z) of the flat pad round each HQ, metres over which it blends out
YARDS = {HQ_SOUTH: (-4.0, 2.0, 20.0, 15.0), HQ_NORTH: (6.0, -3.0, 22.0, 13.0)}  # the packed ground round each HQ: its middle beside the HQ's (x, z), its half axes

# -- the rim: the valley's wall ---------------------------------------------------------------------------------
WALL = [  # its foot, the field on the left: down the west side, along the south, up the east side, back along the north
    (5.0, 28.0), (7.5, 48.0), (12.0, 66.0), (10.5, 82.0), (5.5, 96.0), (4.8, 112.0), (8.0, 124.0), (11.0, 138.0), (12.0, 152.0), (8.0, 166.0), (5.0, 184.0), (4.8, 206.0), (7.0, 226.0), (15.0, 240.0),
    (30.0, 246.5), (55.0, 247.3), (85.0, 247.2), (120.0, 247.3), (150.0, 244.0), (172.0, 240.5), (190.0, 236.0), (200.0, 224.0),
    (204.0, 208.0), (200.0, 195.0), (194.0, 183.0), (193.0, 172.0), (198.0, 160.5), (203.5, 148.0), (205.2, 132.0), (205.2, 118.0), (205.2, 104.0), (202.0, 88.0), (198.0, 72.0), (201.0, 54.0), (204.5, 38.0), (200.0, 20.0),
    (186.0, 8.0), (164.0, 5.5), (142.0, 9.5), (120.0, 6.0), (92.0, 4.7), (66.0, 8.0), (44.0, 12.5), (26.0, 10.0), (11.0, 16.0),
]
RIM_WIDTH = 4.2  # metres from the foot to the level's edge, nowhere less
RIM_RUN = (1.4, 0.38)  # metres from foot to crest where the wall is narrow, and the share of what it is deeper than RIM_WIDTH that its face takes
RIM_LEAST, RIM_MORE = 5.0, 3.6  # metres of rise, nowhere less but at the river's ends; and how much more where the wall is deep
RIM_FLAT = (12, 10)  # metres along the edge over which the top takes the highest foot, and over which that is smoothed
RIM_FOOT = 5.5  # metres: the highest foot that counts, so that the spur does not lift the wall it comes out of
RIM_APRON = 1.2  # metres the field rises to the foot, over its last 13 m
GULLIES = [  # where water broke through it, from the field up to a head before the level's edge: a cut to there would throw a shadow over all that lies outside
    [(191.5, 177.5), (197.0, 178.5), (202.5, 183.0)], [(14.5, 67.5), (9.5, 69.0), (5.0, 74.0)],
]
GULLY = (0.7, 0.95)  # half the width of its floor, metres its sides rise per metre
FANS = [(193.5, 177.8, 8.5, 1.4), (12.0, 68.0, 8.0, 1.3), (10.5, 157.5, 6.5, 0.9), (200.0, 74.0, 6.5, 1.0), (202.5, 147.0, 6.0, 0.8), (50.0, 11.5, 7.0, 1.0), (163.0, 243.0, 7.0, 1.0)]  # what fell and washed out of it: x, z of the top, metres it reaches, its height
NOTCH = (1.6, 18.0)  # the wall over the river's two ends: metres it is lower, half the width of that

# -- the riverbed ----------------------------------------------------------------------------------------------
RIVER_FLOOR = 1.75  # metres: the bed's height (water shows below 0.3)
RIVER = [  # west to east: x, z of its middle line; half the bed's width; how many metres long the south and the north bank are for each metre they
    # are high; where the low-water channel runs, metres south of the middle line. The sun stands low in the north-east: a north bank steeper than
    # about 1 in 3 gets no light of its own and looks burnt, so the steep banks are the south's
    (-8.0, 112.6, 5.0, 6.0, 6.0, 0.0), (10.0, 111.4, 7.0, 4.0, 6.0, -1.0), (26.0, 110.4, 10.0, 3.5, 7.0, -3.0), (42.0, 110.0, 11.5, 4.5, 8.4, -4.5), (55.0, 112.2, 12.5, 7.0, 8.4, -2.0), (66.0, 118.6, 12.0, 8.4, 9.0, 1.0),
    (75.0, 129.0, 10.5, 5.0, 10.0, 4.0), (85.0, 136.8, 10.0, 2.4, 11.0, 5.5), (96.0, 136.6, 9.0, 2.4, 10.0, 4.5), (108.0, 133.4, 8.5, 4.0, 7.0, 1.5), (120.0, 129.3, 8.5, 6.0, 6.0, -2.5), (134.0, 122.6, 9.0, 6.0, 5.5, -3.5),
    (146.0, 118.0, 9.5, 7.0, 7.0, 0.0), (158.0, 116.4, 9.0, 6.0, 6.0, 2.5), (170.0, 114.2, 8.2, 5.0, 6.0, 3.0), (184.0, 108.4, 7.6, 4.0, 6.0, 1.0), (200.0, 102.0, 6.0, 5.0, 6.0, 0.0), (218.0, 98.0, 5.0, 6.0, 6.0, 0.0),
]
MESH, MESH_OFF = 4.0, (0.75, 0.95)  # metres: the lattice phones draw the ground on, and how far from it a shape stays as it is and may stand at most: past 1 m
# in three blocks side by side a finer mesh comes in, 7,680 triangles (src/render/rim_strips.js featurePatches)
MOUTH = (15.0, 1.5, 3.4)  # the bed's ends at the rim: metres over which it rises and narrows, metres it rises, half its width
BARS = [  # sandbanks in the bed, a crest along the flow: x, z and the metres it stands above the floor
    [(70.0, 118.5, 0.0), (76.0, 124.5, 0.8), (85.0, 129.6, 1.0), (95.0, 130.0, 0.85), (105.0, 128.2, 0.0)],  # inside the bend
    [(152.0, 113.5, 0.0), (160.0, 112.0, 0.7), (169.0, 110.4, 0.75), (178.0, 107.5, 0.0)],
]
BAR_FACE = 0.14  # metres it falls per metre: what lies steeper to the south-west gets no light here

# -- the south bank's strong point: a spur of the wall, a hollow in its lee, boulders before its tip ---------------
SPUR = [  # beds of rock that broke out of the wall and slid apart, each a tilted block: the corners of its top, its height, metres it falls per metre to the east
    # and to the south. Each has its prow to the river and a tilt of its own: a face to the north-east takes three times the light of one to the north-west
    ([(2.0, 124.0), (7.0, 125.0), (11.5, 129.0), (10.5, 137.0), (2.0, 140.0)], 10.0, 0.18, 0.10),  # the root, in two steps
    ([(10.0, 131.0), (14.0, 128.0), (19.0, 132.0), (18.0, 135.5), (13.5, 138.5), (9.0, 138.5)], 8.0, -0.12, 0.12),
    ([(2.0, 139.0), (13.0, 138.5), (18.0, 140.5), (17.5, 146.0), (13.0, 149.0), (2.0, 150.0)], 5.2, 0.05, 0.12),  # its lower shelf along the wall
    ([(18.0, 134.0), (22.0, 131.5), (27.0, 134.0), (26.5, 138.5), (18.0, 138.5)], 5.6, 0.10, 0.28),  # a saddle: the light falls through it into the first bay
    ([(26.5, 135.0), (30.0, 131.0), (33.5, 134.0), (33.0, 138.5), (27.5, 138.5)], 8.0, -0.14, 0.10),  # the crest, broken in two
    ([(33.0, 134.0), (36.5, 131.0), (40.5, 135.5), (38.5, 138.0), (33.0, 138.5)], 7.6, 0.20, 0.14),
    ([(28.0, 138.0), (35.5, 138.0), (38.6, 140.5), (38.0, 143.0), (34.0, 144.8), (29.5, 143.8)], 5.0, 0.10, 0.12),  # its lower shelf
    ([(39.5, 136.5), (43.0, 134.0), (46.0, 137.5), (43.0, 139.8), (39.0, 139.5)], 5.8, -0.08, 0.08),
    ([(44.5, 137.0), (47.0, 138.5), (46.8, 141.6), (42.5, 143.0), (40.0, 141.0), (40.5, 139.5)], 4.5, 0.14, 0.05),  # the tip
    ([(18.0, 131.0), (21.0, 127.5), (24.5, 130.5), (24.5, 132.5), (18.5, 132.5)], 4.8, 0.14, -0.06),  # shelves on the river's side
    ([(33.5, 132.0), (37.0, 129.0), (40.5, 132.5), (39.0, 134.5), (34.0, 134.0)], 5.0, 0.16, -0.06),
]
SPUR_FACE = (0.92, 0.85)  # metres its sides fall per metre: rock stops every unit anyway, and steeper sides need a finer ground mesh on a phone; the second to the south
SPUR_RAGGED = (1.2, 7.0)  # metres its edges wander, and over how many metres
ROCK_LAYER = (2.2, 0.10, 0.06)  # the rock, the wall's too, lies in layers, each a steep step and a ledge: metres thick, metres they fall per metre to the south and to the east
CLEFTS = [  # the breaks between its beds: they run with the light, from the north-east to the south-west
    [(28.5, 126.5), (27.2, 131.5), (24.5, 136.5), (22.5, 141.5)], [(41.0, 134.5), (39.0, 138.0), (38.6, 140.0)], [(19.5, 125.5), (18.0, 130.5), (15.5, 135.5), (12.5, 140.0)],
]
CLEFT = (0.8, 1.3)  # metres deep, half their width
SCREE_FANS = [(25.0, 139.5, 6.5), (38.5, 143.0, 5.0), (15.5, 146.0, 5.0), (30.5, 125.0, 4.5)]  # stones fallen out of the clefts: x, z of the top, metres they reach
CRAG_ROCK = 134  # of 255: the least rock in the spur, under grass and in the cracks (over 127 stops every unit)
HOLLOW = [(19.0, 150.5, 2.0), (28.0, 151.5, 4.6), (38.0, 151.5, 6.0), (48.0, 152.5, 5.0)]  # its middle line with half its width
HOLLOW_FLOOR, HOLLOW_BANK = 2.1, 0.22  # metres above the water level; metres its sides rise per metre
LEVEE = [(125.5, 140.0, 0.0), (128.5, 138.8, 0.6), (131.5, 137.9, 1.15), (134.5, 137.3, 1.1), (137.0, 137.8, 0.5), (139.0, 138.6, 0.0),  # the river's own bank on either
         (142.5, 140.0, 0.0), (145.0, 138.5, 0.5), (148.0, 137.2, 1.05), (151.0, 136.2, 1.35), (154.0, 135.4, 1.15), (157.0, 134.6, 0.6), (160.0, 133.8, 0.0)]  # side of the east road, as DUNE
LEVEE_FACE, LEVEE_ROUND = (0.2, 0.13), 2.5  # metres it falls per metre, to the river and to the field; how blunt its crest is. It takes the ford out of sight for what stands far back in
# the open grass, and hides nobody. Its ends are long: a short one faces the south-west and gets no light. It stops at x 160: farther on it decided the fights at that ford
SCREE = 2.2  # metres: how wide the strip of fallen stones lies at the spur's foot, on the hollow's side
TRACKS = [  # where vehicles come in: from the cart track, and through the gap between the tip and the boulders
    [(50.0, 154.0), (42.0, 152.0), (32.0, 151.0)], [(58.5, 130.0), (54.5, 137.0), (53.5, 144.0), (49.0, 150.0)],
]

# -- the north bank's places ----------------------------------------------------------------------------------------
DUNE = [(27.0, 57.0, 0.2), (29.0, 67.0, 1.5), (37.0, 77.0, 2.65), (48.0, 82.5, 2.9), (58.0, 82.5, 2.2), (66.0, 78.5, 0.95), (72.0, 71.0, 0.1)]  # a crescent, its crest: x, z, metres above the ground
DUNE_FACE = (0.17, 0.5)  # metres it falls per metre: to the river, long and low; to its lee, which the sun is on
FARM_BANKS = [[(153.4, 100.6, 2.0), (150.3, 97.6, 2.2), (147.7, 93.6, 2.3), (146.9, 89.4, 2.0), (147.6, 85.0, 0.1)], [(161.7, 103.1, 2.0), (166.6, 102.0, 2.2), (170.0, 99.0, 2.0)],
              [(171.0, 89.2, 1.5), (170.0, 85.5, 0.1)],  # what is left of the farm's earth wall, as DUNE
              [(123.4, 103.9, 1.9), (119.4, 102.6, 1.7), (116.0, 101.6, 1.9), (112.8, 100.6, 0.1)]]  # and of a garden's, in the village
FARM_BANK_FACE = 0.48
FARM_WALL = 1.3  # metres: what stands higher of it is still wall, stone that stops every unit; below that sand has blown against it

# -- roads --------------------------------------------------------------------------------------------------------
ROADS = [  # width and points
    (4.2, [(109.0, 217.0), (106.5, 207.0), (105.0, 197.0), (104.6, 186.0), (102.0, 175.0), (97.5, 167.0), (99.5, 159.0), (108.5, 154.5), (118.5, 149.0), (122.5, 139.5), (119.5, 128.0), (115.0, 114.0), (106.0, 101.0), (100.5, 88.0), (100.5, 75.0), (103.5, 62.0), (105.0, 51.0), (102.0, 41.0), (94.5, 34.0)]),  # the main road
    (3.4, [(103.0, 178.0), (94.5, 170.0), (85.0, 164.0), (77.0, 154.5), (72.0, 143.0), (68.5, 130.0), (65.5, 118.0), (62.5, 107.0), (62.0, 100.0), (62.6, 94.0)]),  # from the village to the west ford, and on till the dune
    (2.8, [(84.0, 163.3), (73.0, 160.0), (61.0, 157.5), (50.0, 154.0)]),  # a cart track to the spur, where the village got its stone
    (3.4, [(77.0, 72.5), (81.5, 67.5), (88.0, 62.0), (97.0, 57.5)]),  # what shows of the west road on the dune's other side
    (3.4, [(108.0, 194.0), (120.0, 183.0), (130.0, 167.0), (138.0, 147.0), (143.0, 129.5), (147.5, 117.5), (159.0, 111.5), (175.5, 107.2), (184.5, 97.0), (183.0, 81.0), (166.0, 68.5), (138.0, 62.0), (113.0, 57.0)]),  # the east road
]
BURIED = [(62.6, 94.0), (77.0, 72.5)]  # ends of a road that sand has blown over
FRAY = (2.0, 10.0)  # metres from such an end over which the road comes out of it

# -- the village: five houses on the south bank round a square off the main road, four on the north bank where the river bends -------------
HOUSES = [  # kind, x, z, degrees (0: the door to the south)
    ("house_adobe_b", 88.5, 156.5, 25.0), ("house_adobe_a", 74.0, 171.5, -40.0), ("house_adobe_a", 96.0, 148.5, -20.0),  # the first and the third are one homestead: 1.4 m from
    ("house_adobe_ruin", 127.8, 150.6, -54.0), ("house_adobe_b", 119.0, 169.0, 35.0),  # wall to wall, no lane between them
    ("house_adobe_a", 90.0, 110.0, 172.0), ("house_adobe_ruin", 70.5, 98.0, 225.0), ("house_adobe_b", 112.0, 82.0, 250.0), ("house_adobe_a", 128.5, 103.5, 150.0),
    ("house_adobe_ruin", 158.2, 102.6, 8.0), ("house_adobe_ruin", 170.8, 94.0, -82.0),  # the farm
]
SQUARE = (99.0, 153.5, 6.5, 4.0, 40.0)  # swept ground: x, z, half length, half depth, degrees
YARD_AT, YARD_HALF = (0.8, 6.6), (4.8, 2.4)  # the swept ground before each door, from the house's middle, turned with it
FOOTPATHS = [[(107.5, 152.0), (113.5, 157.0), (118.0, 159.5)], [(89.0, 102.0), (84.0, 98.0), (76.5, 95.0)]]
BORDERS = [[(76.0, 143.5), (78.5, 151.5)], [(103.5, 168.0), (115.5, 172.5)]]  # of the plots: low footings of stone, straight
FIELDS = [(109.0, 174.0, 5.5, 3.6, -20.0), (59.5, 172.0, 4.0, 6.5, 50.0)]  # dry grass with straight sides, as SQUARE

# -- rocks, trees and loose things -------------------------------------------------------------------------------------
ROCKS = [  # kind, x, z, rot (radians), scale, metres it stands in the ground
    ("rock_tor_c", 63.0, 143.5, 2.05, 0.85, 0.2), ("rock_tor_c", 66.2, 151.2, 0.35, 0.55, 0.2),  # the boulders before the spur
    ("rock_tor_c", 43.5, 138.4, -0.75, 0.85, 1.5),  # its bare head
    ("rock_tor_c", 34.0, 95.0, 2.2, 1.0, 0.7),  # by the river
]
TREES = [(177.0, 142.5, 1.0), (181.0, 138.5, 0.9), (186.0, 146.5, 1.05), (191.5, 141.0, 0.86), (193.0, 152.5, 0.95), (31.0, 168.0, 0.95),  # x, z, scale: pines on the south bank,
         (190.0, 88.0, 1.0), (195.5, 93.0, 0.9), (192.5, 83.5, 1.02), (32.0, 46.0, 1.0)]  # palms on the north bank
PINE, PALM = "pine_tall_b", "palm_a"  # one kind of each: every kind more is two or more draw calls
LOOSE = [("rubble_a", 126.4, 144.8, 0.7, 1.0), ("rubble_a", 163.9, 106.2, 2.1, 1.0), ("scrap_car", 112.5, 160.5, 1.75, 1.0),  # they block nothing, give no cover and hide nobody
         ("bush_b", 101.4, 143.8, 0.0, 1.05), ("bush_b", 82.5, 152.0, 2.3, 0.85)]
ADOBE = (1.7, 1.25, 0.8)  # the rubble's stone, tinted to the walls it fell from
STONE, OCHRE = (0.95, 0.85, 0.70), (1.15, 0.78, 0.45)  # the rocks of the south and of the desert

# -- the look -----------------------------------------------------------------------------------------------------
GROUND_COLORS = {"sand": "#dcb06a", "sand_wet": "#e6ca94", "rock": "#b09a7a"}
GROUND_CONTRAST = {"sand_wet": 0.16, "rock": 0.45}  # sand_wet's texture is long straight strokes: only a hint of them on the silt
RIM_ROCK = (155, 130)  # of 255: the rock in the wall on the desert's side, the rest is sand; it wanders between these (over 127 stops every unit)
GREEN = (148.0, 211.0, 15.0, 12.0)  # x, z and half axes: grass here, where earth_patches() laid a bare patch like a worm beside the HQ
SAND = 0.571  # mix(): the light at which ground of 7 m/s looks like pure sand
DUNES = 19.0  # metres from crest to crest of the painted dunes, more or less: dunes()
WIND = (-0.62, 0.78)  # the way the wind blows over the desert: the ripples lie across it
SPEED = np.array([7, 7, 8, 9, 0, 5, 5, 0])  # m/s of the ground's channels (navgrid.js); mud and rock stay as they are


def build(level):
    w = World(level)
    w.ground()
    w.river()
    w.places()
    w.paint()
    w.bed_paint()
    w.village_ground()
    w.roads()
    w.rim()
    w.crags()
    w.props()
    w.wear()
    level.view = OPENING_VIEW
    level.camera = "behind"
    level.field = FIELD
    level.zoom = ZOOM
    level.ground_colors = GROUND_COLORS
    level.ground_contrast = GROUND_CONTRAST
    level.detail_rule = lambda *_: None  # nothing small: every prop stands here by hand
    level.ground_rule = w.dress
    w.check()


def soft(a, reach=2):
    """A grid averaged over the nodes up to `reach` away along x and z."""
    for axis in (0, 1):
        a = np.mean([np.roll(a, k, axis=axis) for k in range(-reach, reach + 1)], axis=0)
    return a


def upper(a, b, k=0.5):
    """The higher of two heights, melted together where they are less than `k` metres apart."""
    return np.maximum(a, b) + np.maximum(k - np.abs(a - b), 0.0) ** 2 / (4.0 * k)


def node(x, z):
    """(row, column) of the height grid's node nearest to (x, z)."""
    return int(round((z - ORIGIN[1]) / HEIGHT_CELL)), int(round((x - ORIGIN[0]) / HEIGHT_CELL))


def turn(x, z, deg):
    """A step (x, z) of a prop's own axes in the level's, for a prop turned by `deg`."""
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return x * c + z * s, z * c - x * s


class World:
    def __init__(self, level):
        self.level = level
        self.X, self.Z = level.grid_xz()
        self.loop = self.outline()
        self.wall = lf._LineField(self.patch(), np.vstack([self.loop, self.loop[:1]]), 60.0, blur=False)
        self.s = np.minimum(self.wall.d, 60.0) * np.where(land_mask(level, self.loop), 1.0, -1.0)  # metres inside the field's edge, negative on the slopes
        self.across = -self.line_field([row[:2] for row in RIVER], 260.0).s  # metres south of the river's middle line, negative north of it
        self.south = self.across > 0.0

    @staticmethod
    def outline():
        """The foot of the rim, a point a metre, the field on the left."""
        loop = wander(lf._smooth_loop(WALL, 1.0)[:-1], seed=3570, slow=0.5, fast=0.5, slow_size=30.0, fast_size=7.0)
        return np.clip(loop, np.array(ORIGIN) + RIM_WIDTH, np.array(ORIGIN) + np.array(SIZE) - RIM_WIDTH)

    def line_field(self, points, reach):
        """Distances to the smooth line through the points: .s metres from it, positive on the left of the walk, .t metres along it."""
        return lf._LineField(self.patch(), lf.smooth_line(points, 1.0), reach, blur=False)

    def patch(self):
        return lf._Patch(self.level, *ORIGIN, ORIGIN[0] + SIZE[0], ORIGIN[1] + SIZE[1])

    def by_river(self, column):
        """A column of RIVER over the whole grid, by x."""
        return np.interp(self.X, [row[0] for row in RIVER], [row[column] for row in RIVER])

    def near(self, p):
        return np.hypot(self.X - p[0], self.Z - p[1])

    def to_line(self, points):
        """Metres to the nearest of the straight stretches from point to point."""
        return self.to_band([(x, z, 0.0) for x, z in points])

    def to_band(self, points):
        """Metres outside a band along the stretches from point to point (x, z, half its width there), negative in it."""
        out = np.full(self.X.shape, np.inf)
        for (x0, z0, a), (x1, z1, b) in zip(points, points[1:]):
            dx, dz = x1 - x0, z1 - z0
            t = np.clip(((self.X - x0) * dx + (self.Z - z0) * dz) / (dx * dx + dz * dz), 0.0, 1.0)
            out = np.minimum(out, np.hypot(self.X - x0 - t * dx, self.Z - z0 - t * dz) - a - (b - a) * t)
        return out

    def to_rect(self, x, z, a, b, deg):
        """Metres outside a rectangle (its middle, half its length and depth, turned like a prop), negative inside."""
        c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
        dx, dz = self.X - x, self.Z - z
        return np.maximum(np.abs(dx * c - dz * s) - a, np.abs(dx * s + dz * c) - b)

    def noise(self, name, size, octaves=3):
        return lf.fbm(self.X, self.Z, lf.Rand(3571, name).seed(), size, octaves)

    def pad(self, hq):
        """1 on the flat pad round `hq`, 0 from PAD[2] metres beyond it."""
        a, b, blend = PAD
        out = np.hypot(np.maximum(np.abs(self.X - hq[0]) - a, 0.0), np.maximum(np.abs(self.Z - hq[1]) - b, 0.0))
        return 1.0 - smoothstep(0.0, blend, out)

    # -- height -----------------------------------------------------------------------------------------------

    def ground(self):
        level = self.level
        inland = smoothstep(-2.0, 14.0, self.s)
        rises = 1.4 * np.tanh(self.noise("rises", 60.0, 3) / 0.42) + 0.3
        flat = np.maximum(self.pad(HQ_SOUTH), self.pad(HQ_NORTH))
        calm = (1.0 - flat) * (0.2 + 0.8 * smoothstep(20.0, 46.0, np.abs(self.across)))  # low banks all along the river
        level.raise_grid(PLAIN + np.clip(rises, -0.8, None) * inland * calm)
        lf.swells(level, seed=3572, amplitude=0.2)
        level.raise_grid(level.height + (PLAIN - level.height) * flat, "set")

    def river(self):
        """The dry bed: h = floor + (ground - floor) * rise, over wandering banks."""
        level = self.level
        frays = 1.1 * self.noise("bank edge", 15.0, 2) + 0.4 * self.noise("bank edge 2", 6.0, 2)
        self.edge = np.abs(self.across) + frays - self.by_river(2)  # metres beyond the bed's edge, negative in the bed
        steep = np.where(self.south, self.by_river(3), self.by_river(4))
        self.bank = np.maximum(steep * (level.height - RIVER_FLOOR) * (1.0 + 0.12 * self.noise("bank run", 24.0, 2)), 3.0)
        rise = 0.35 * smoothstep(0.0, 1.0, self.edge / self.bank) + 0.65 * np.clip(self.edge / self.bank, 0.0, 1.0)  # nearly straight: no steep, dark middle
        self.channel = 1.0 - smoothstep(0.6, 2.0, np.abs(self.across - self.by_river(5)) + 1.0 * self.noise("thread", 6.0, 2))
        bars = np.max([self.crest(bar, BAR_FACE, BAR_FACE, 0.8) for bar in BARS], axis=0)
        self.sandbank = smoothstep(0.1, 0.45, bars)
        floor = RIVER_FLOOR + 0.12 * self.noise("bars", 9.0, 2) - 0.18 * self.channel * (1.0 - self.sandbank)
        level.raise_grid(upper(floor + (level.height - floor) * rise, RIVER_FLOOR + bars, 0.3), "set")

    def crest(self, points, left, right, blunt):
        """Metres above the ground of a long low back of sand or earth along the points (x, z, height): what it falls per metre on the left and on
        the right of the walk, and over how many metres its crest is round."""
        F = self.line_field([p[:2] for p in points], 40.0)
        at = [F.t[node(x, z)] for x, z, _ in points]
        top = np.interp(F.t, at, [p[2] for p in points])
        off = np.where(F.valid, np.abs(F.s), 99.0)
        return top - np.where(F.s > 0.0, left, right) * (np.sqrt(off ** 2 + blunt ** 2) - blunt)

    # -- the places to stand --------------------------------------------------------------------------------------

    def places(self):
        """The south's spur with its hollow, the north's dune and the farm's broken wall."""
        level = self.level
        hollow = self.to_band(HOLLOW) + 0.8 * self.noise("dip edge", 9.0, 2)  # metres beyond its floor
        h = -upper(-level.height, -(HOLLOW_FLOOR + HOLLOW_BANK * (np.sqrt(np.maximum(hollow, 0.0) ** 2 + 1.0) - 1.0)))
        dune = self.crest(DUNE, DUNE_FACE[1], DUNE_FACE[0], 0.4)
        self.dune = smoothstep(0.15, 0.9, dune)
        banks = np.max([self.crest(bank, FARM_BANK_FACE, FARM_BANK_FACE, 0.4) for bank in FARM_BANKS], axis=0)
        levee = self.crest(LEVEE, *LEVEE_FACE, LEVEE_ROUND)
        self.levee = smoothstep(0.25, 0.75, levee + 0.35 * self.noise("levee", 4.0, 3))  # where grass has taken it
        h = upper(h, level.height + np.maximum(np.maximum(dune, banks), levee), 0.5)

        tops, inside = (np.stack(a) for a in zip(*[self.block(*b) for b in SPUR]))
        order = np.sort(tops, axis=0)
        rock = order[-1] + 0.2 * self.noise("ridge", 2.6, 2)
        rock += self.ledges(rock)
        cleft = smoothstep(CLEFT[1], 0.2, np.min([self.to_line(c) for c in CLEFTS], axis=0) + 0.8 * self.noise("cleft", 4.0, 2))
        rock -= CLEFT[0] * cleft
        self.cracks = np.maximum(smoothstep(0.45, 0.1, order[-1] - order[-2]), cleft)  # where one block meets the next
        self.under, stands = h, rock - h  # the ground without the spur; metres the spur stands out of it
        level.raise_grid(upper(h, rock, 0.3), "set")
        ragged = stands + 0.25 * self.noise("crag edge", 2.2, 2)
        self.crag = np.maximum(smoothstep(0.35, 0.7, ragged), smoothstep(-0.12, 0.12, banks - FARM_WALL + 0.2 * self.noise("wall edge", 2.0, 2)))
        n, rag = self.noise("tracks", 6.0, 3), self.noise("tracks edge", 2.2, 2)
        fans = np.max([smoothstep(r, 0.7 * r, self.near((x, z)) + 2.5 * n + 0.6 * rag) for x, z, r in SCREE_FANS], axis=0)
        self.scree = np.maximum(smoothstep(-SCREE - 0.3, 0.2 - SCREE, ragged + 1.6 * n) * smoothstep(3.0, 1.0, hollow), fans) * (1.0 - self.crag)
        self.tracks = np.max([smoothstep(2.7, 1.2, self.to_line(t) + 2.6 * n + 0.8 * rag) for t in TRACKS], axis=0) * (1.0 - self.crag) * (1.0 - self.scree)
        self.edge = self.edge + (np.maximum(self.edge, 0.6 * self.bank) - self.edge) * self.crag

    def block(self, corners, high, east, south):
        """One block of the spur on the whole grid, a tilted top with ragged edges and steep sides: its height, and how
        many metres inside the top's edge."""
        far, size = SPUR_RAGGED
        X, Z = self.X + 2.0 * far * self.noise("ragged x", size, 2), self.Z + 2.0 * far * self.noise("ragged z", size, 2)
        P = np.array(corners)
        mid, inside, off = P.mean(axis=0), np.full(X.shape, -np.inf), np.zeros(X.shape)
        for a, b in zip(P, np.roll(P, -1, axis=0)):
            nx, nz = np.array([b[1] - a[1], a[0] - b[0]]) / math.hypot(*(b - a))
            side = 1.0 if (mid[0] - a[0]) * nx + (mid[1] - a[1]) * nz < 0.0 else -1.0
            fall = SPUR_FACE[0] + (SPUR_FACE[1] - SPUR_FACE[0]) * max(side * nz, 0.0)
            out = fall * side * ((X - a[0]) * nx + (Z - a[1]) * nz)
            inside, off = np.maximum(inside, out), off + np.maximum(out, 0.0) ** 6  # corners a little blunt, no spikes
        return high - east * (X - mid[0]) - south * (Z - mid[1]) - off ** (1.0 / 6.0), -inside / SPUR_FACE[0]

    def crags(self):
        """The spur's rock and the farm's wall, all over: over half rock stops every unit. Grass grows on the spur's flat tops, and earth lies in
        the cracks between its blocks."""
        level = self.level
        g = level.ground = level.ground / np.maximum(level.ground.sum(axis=2, keepdims=True), 1e-9)
        gz, gx = np.gradient(soft(level.height, 1), HEIGHT_CELL)
        grown = smoothstep(0.8, 0.45, np.hypot(gx, gz)) * smoothstep(-0.3, -0.1, self.noise("moss", 4.0, 2))
        cracked = 0.55 * self.cracks * (1.0 - grown)
        stone = np.zeros_like(g)
        bare = np.where(self.south, 0.86, 0.56)  # sand between the stones makes sandstone of it
        stone[..., 7] = bare - (bare - CRAG_ROCK / 255.0) * np.maximum(grown, cracked)
        stone[..., 0], stone[..., 2] = (1.0 - stone[..., 7]) * grown, (1.0 - stone[..., 7]) * (1.0 - grown)
        g[...] = g + (stone - g) * self.crag[..., None]

    # -- paint: the whole field as grassland; dress() makes the north of it ------------------------------------------

    def paint(self):
        level = self.level
        lf.earth_patches(level, seed=3574, cover=0.05, dry=0.14)
        level.paint_grid("grass", smoothstep(1.25, 0.85, np.hypot((self.X - GREEN[0]) / GREEN[2], (self.Z - GREEN[1]) / GREEN[3])))
        level.paint_grid("grass_dry", 0.5 * smoothstep(0.1, 0.26, self.noise("meadows", 44.0, 3)) * smoothstep(-0.25, 0.1, self.noise("meadow strokes", 5.0, 2)))
        level.paint_grid("grass", 0.8 * smoothstep(0.0, 0.24, self.noise("fresh", 34.0, 2)))
        for hq, front in ((HQ_SOUTH, -13.0), (HQ_NORTH, 13.0)):  # the yards: packed earth round the HQ, fraying out, driven light in front of it
            level.paint_grid("earth", 0.85 * (1.0 - smoothstep(0.75, 1.15, self.yard(hq))))
            driven = np.hypot((self.X - hq[0]) / 9.0, (self.Z - hq[1] - front) / 6.0) + 0.3 * self.noise("yard front", 4.0, 3)
            level.paint_grid("path", 0.6 * (1.0 - smoothstep(0.6, 1.1, driven)))

    def yard(self, hq):
        """Below about 1 on the packed ground round `hq`, more beyond it."""
        x, z, a, b = YARDS[hq]
        return np.hypot((self.X - hq[0] - x) / a, (self.Z - hq[1] - z) / b) + 0.35 * self.noise("yard", 7.0, 3) + 0.12 * self.noise("yard fine", 2.6, 2)

    def bed_paint(self):
        """The bed: loose silt at 6 m/s with beds of stones in it. Bare earth on the banks, tongues of grass reaching down between the rills."""
        level, g = self.level, self.level.ground
        self.in_bed = 1.0 - smoothstep(-0.8, 0.8, self.edge)
        self.rills = lf.fbm(self.X / 5.5, self.across / 16.0, lf.Rand(3571, "rills").seed(), 1.0, 3)
        self.steep = smoothstep(9.0, 6.0, np.where(self.south, self.by_river(3), self.by_river(4)))  # 1 on a bank steep enough to be bare
        bank = smoothstep(-1.0, 0.6, self.edge) * (1.0 - smoothstep(0.16, 0.46, self.edge / self.bank + 0.7 * self.rills)) * (0.3 + 0.7 * self.steep)
        level.paint_grid("earth", 2.2 * bank)
        self.silt = np.zeros_like(g)
        self.silt[..., 2], self.silt[..., 5] = 1.0 / 3.0, 2.0 / 3.0
        self.stones = smoothstep(0.24, 0.32, lf.fbm(self.X / 9.0, self.across / 3.0, lf.Rand(3571, "stones").seed(), 1.0, 3)) * (1.0 - self.channel)
        self.stones *= 1.0 - self.sandbank  # sand, which drives: stone on a height is a wall everywhere in this level
        self.silt *= 1.0 - 0.38 * self.stones[..., None]
        self.silt[..., 7] = 0.38 * self.stones  # under half rock: free to drive, and no part of the speed (navgrid.js)
        g[...] = g / np.maximum(g.sum(axis=2, keepdims=True), 1e-9)
        g[...] = g + (self.silt - g) * self.in_bed[..., None]

    def village_ground(self):
        """Where the village walked: `trod` along the street, round the yards and on the foot paths, `swept` the pale part of it. Everywhere else
        the grass, on the north bank the drifted sand, comes up to the walls. dress() paints both; here only what lies in the ground: the fields'
        dry grass, and stone: the borders' footings and the broken walls at the houses' feet. It is under half of the ground, so that it neither
        blocks nor slows."""
        n = 0.9 * self.noise("village", 6.0, 3) + 0.4 * self.noise("village fine", 2.0, 2)
        rag = self.noise("village edge", 2.2, 2) + 0.5 * self.noise("village edge fine", 0.9, 2)  # ragged as the roads' edges
        yards = [SQUARE]
        for _, x, z, deg in HOUSES:
            dx, dz = turn(*YARD_AT, deg)
            yards.append((x + dx, z + dz, *YARD_HALF, deg))
        yards = np.min([self.to_rect(*y) for y in yards], axis=0)
        foot = np.min([self.to_line(p) for p in FOOTPATHS], axis=0)
        homes = np.min([self.near((x, z)) for _, x, z, _ in HOUSES], axis=0)
        self.ways = ways = np.min([self.to_line(points) for _, points in ROADS], axis=0)
        street = smoothstep(5.2, 3.0, ways + 3.0 * n + 0.8 * rag) * smoothstep(20.0, 11.0, homes + 6.0 * n)
        self.swept = np.maximum(smoothstep(0.6, -0.4, yards + 0.6 * n + 1.3 * rag), 0.9 * smoothstep(1.0, 0.35, foot + 0.5 * n + 0.4 * rag))
        self.trod = np.max([street, smoothstep(2.6, 1.0, yards + 2.0 * n + 0.8 * rag), self.swept, 0.8 * self.tracks], axis=0) * smoothstep(0.0, 3.0, self.edge) * (1.0 - self.scree)
        self.trod *= 1.0 - 0.9 * self.levee

        self.level.paint_grid("grass", 0.9 * self.levee)
        self.level.paint_grid("grass_dry", 0.55 * self.levee * smoothstep(-0.1, 0.2, self.noise("levee dry", 3.5, 2)))
        field = np.max([smoothstep(0.4, -0.3, self.to_rect(*f) + 0.4 * n) for f in FIELDS], axis=0)
        self.level.paint_grid("grass_dry", 2.5 * field)
        broken = self.scree * smoothstep(-0.25, 0.0, self.noise("scree", 2.4, 2))
        for kind, x, z, _ in HOUSES:
            d = self.near((x, z)) + 3.0 * self.noise("rubble reach", 6.0, 2)
            broken = np.maximum(broken, smoothstep(9.0 if kind.endswith("ruin") else 7.4, 5.0, d) * smoothstep(0.06, 0.2, self.noise("rubble", 2.8, 2)))
        footing = np.min([self.to_line(b) for b in BORDERS], axis=0) + 0.3 * self.noise("footings", 1.5, 2)
        broken = np.maximum(broken, smoothstep(0.75, 0.35, footing) * smoothstep(-0.25, -0.05, self.noise("footing gaps", 3.5, 2)))
        g = self.level.ground
        g[...] = g / np.maximum(g.sum(axis=2, keepdims=True), 1e-9) * (1.0 - 0.42 * broken[..., None])
        g[..., 7] += 0.42 * broken

    def roads(self):
        level, before = self.level, self.level.height.copy()
        for i, (width, points) in enumerate(ROADS):
            lf.path(level, points, width, seed=3580 + i)
        g = level.ground / np.maximum(level.ground.sum(axis=2, keepdims=True), 1e-9)
        # Sand has blown over the ends of the west track: the road goes over into bare earth.
        blown = smoothstep(FRAY[1], FRAY[0], np.min([self.near(p) for p in BURIED], axis=0) + 3.0 * self.noise("blown", 5.0, 3))
        level.height[...] += (before - level.height) * soft(blown)
        under = g[..., 3] * blown
        g[..., 3] -= under
        g[..., 2] += under
        # In the bed a road runs through silt, without the dark fringe it has elsewhere.
        tread = smoothstep(0.3, 0.7, soft(g[..., 3]))[..., None]
        road = np.zeros_like(g)
        road[..., 3] = 1.0
        level.ground[...] = g + (self.silt * (1.0 - tread) + road * tread - g) * self.in_bed[..., None]
        # The kit's grass lips: along the plots' borders on the south bank. None along the roads: each is some 170 triangles.
        level.decals = []
        for (x0, z0), (x1, z1) in BORDERS:
            long = math.hypot(x1 - x0, z1 - z0)
            lf._decal(level, lf.PATH_EDGES[len(level.decals) % 2], (x0 + x1) / 2.0, (z0 + z1) / 2.0, lf.rot_up((z1 - z0) / long, (x0 - x1) / long), min(long, 10.0), 1.4)

    # -- the rim ------------------------------------------------------------------------------------------------

    def rim(self):
        """The valley's wall: a steep face from the outline up to a flat top at the level's edge. The riverbed rises and narrows between its
        banks over its last metres and ends at the face, which is lower there."""
        level = self.level
        F, e = self.wall, -self.s
        self.rim_e = e
        long, lift, half = MOUTH
        end, across = smoothstep(long, 0.0, self.s), np.abs(self.across)
        wide = half + (self.by_river(2) - half) * (1.0 - end)
        bank = smoothstep(wide, wide + 4.0, across + 1.2 * self.noise("mouth", 5.0, 2)) * smoothstep(24.0, 13.0, across)
        rise = RIM_APRON * smoothstep(13.0, 0.0, self.s) + end * smoothstep(24.0, 15.0, across) * (lift + 0.8 * bank)
        self.fan = np.zeros_like(e)
        for x, z, reach, high in FANS:
            u = np.clip(1.0 - (self.near((x, z)) + 1.8 * self.noise("fan", 7.0, 2)) / reach, 0.0, 1.0)
            self.fan, rise = np.maximum(self.fan, u), rise + high * u * (0.6 + 0.4 * u * (3.0 - 2.0 * u))
        ground = level.height + rise * (1.0 - self.crag) + np.maximum(self.under + rise - level.height, 0.0) * self.crag  # up to the spur's rock, not a trench beside it
        foot = np.array([min(ground[node(x, z)], RIM_FOOT) for x, z in self.loop])
        most = np.max([np.roll(foot, k) for k in range(-RIM_FLAT[0], RIM_FLAT[0] + 1)], axis=0)
        top = np.mean([np.roll(most, k) for k in range(-RIM_FLAT[1], RIM_FLAT[1] + 1)], axis=0) + RIM_LEAST
        top -= NOTCH[0] * np.array([smoothstep(NOTCH[1], 0.4 * NOTCH[1], abs(self.across[node(x, z)])) for x, z in self.loop])
        top = np.interp(F.t, F.cum, np.append(top, top[0]))
        top += 2.6 * self.noise("wall top", 30.0, 2) * smoothstep(20.0, 32.0, np.abs(self.across))
        # Low and steep where there is little room, high and stepped back where there is much; at the level's edge its height is even again.
        edge = np.maximum(self.to_edge(), 0.0)
        deep = np.maximum(e, 0.0) + edge
        room, slow, fast = smoothstep(5.0, 12.0, deep), self.noise("wall", 38.0, 2), self.noise("wall face", 9.0, 2)
        run = RIM_RUN[0] + np.maximum(deep - RIM_WIDTH, 0.0) * np.clip(RIM_RUN[1] + 0.9 * slow, 0.12, 0.62) + 2.2 * room * fast
        run = np.clip(run, RIM_RUN[0], np.maximum(deep - 2.5, 1.5)) + 0.7 * np.clip(0.5 + 3.0 * slow, 0.0, 1.0)
        high = top + RIM_MORE * room * np.clip(0.6 + 1.8 * self.noise("wall top", 30.0, 2), 0.0, 1.0)
        high += (top - high) * smoothstep(0.0, 1.0, (e - run) / np.maximum(deep - run - 1.0, 0.8))
        h = ground + (np.maximum(high, ground) - ground) * np.clip(e / run, 0.0, 1.0)
        h += self.ledges(h) * room * smoothstep(0.3, 1.6, e) * smoothstep(1.0, 3.5, edge) * (1.0 - self.crag)
        for gully in GULLIES:
            G = self.line_field(gully, 24.0)
            rise = np.clip(G.t / G.cum[-1], 0.0, 1.0)
            floor = ground + (np.maximum(high, ground) + 0.5 - ground) * (0.15 * rise + 0.85 * rise ** 1.6)
            h = np.where(G.valid & (e > 0.0), -upper(-h, -(floor + GULLY[1] * np.maximum(np.abs(G.s) + 0.8 * fast - GULLY[0], 0.0)), 1.0), h)
        level.raise_grid(h, "set")
        self.rim_paint(e - run)

    def to_edge(self):
        """Metres to the level's edge."""
        return np.minimum(np.minimum(self.X - FIELD[0], FIELD[1] - self.X), np.minimum(self.Z - FIELD[2], FIELD[3] - self.Z))

    def ledges(self, h):
        """What to add to rock of height `h` so that it lies in layers, each a steep step and a ledge."""
        thick, south, east = ROCK_LAYER
        layer = (h + south * self.Z + east * self.X + 0.9 * self.noise("layers", 11.0, 2)) / thick
        layer -= np.floor(layer)
        return thick * (0.12 * layer + 0.88 * smoothstep(0.0, 0.55, layer) - layer - 0.2)

    def rim_paint(self, up):
        """Bare rock from the foot to the level's edge, dry grass and earth over it; loose earth at the foot."""
        level = self.level
        n, fine = self.noise("rim paint", 13.0, 3), self.noise("rim fine", 3.5, 3)
        loose = smoothstep(-0.2, 0.15, self.noise("rim foot", 20.0, 2))  # in places the grass comes up to the rock, in places the earth lies wide
        level.paint_grid("earth", 0.8 * smoothstep(-1.2 - 3.0 * loose, -0.2, self.rim_e + 2.2 * n + 1.5 * fine) * (0.35 + 0.65 * loose))
        level.paint_grid("earth", 0.7 * smoothstep(0.05, 0.4, self.fan + 0.5 * n + 0.4 * fine) * smoothstep(0.0, 0.2, self.fan))
        stones = smoothstep(0.08, 0.3, self.fan + 0.3 * fine) * smoothstep(0.0, 0.2, self.fan) * smoothstep(-0.12, 0.06, self.noise("scree", 2.4, 2)) * (self.edge > 0.0)
        g = level.ground
        total = g.sum(axis=2)
        g *= 1.0 - 0.42 * stones[..., None]
        g[..., 7] += 0.42 * stones * total
        on = self.rim_e > 0.4
        rock = 0.55 + 0.37 * (1.0 - smoothstep(-0.3, 0.9, up + 2.0 * fine))  # over half of it: a rock floor stops every unit
        dry = (1.0 - rock) * smoothstep(-0.12, 0.12, n)
        paint = np.zeros_like(level.ground)
        paint[..., 7], paint[..., 1], paint[..., 2] = rock, dry, 1.0 - rock - dry
        level.ground[...] = np.where(on[..., None], paint, level.ground)

    # -- props -----------------------------------------------------------------------------------------------------

    def props(self):
        level = self.level
        level.base("bay", *HQ_SOUTH, 12)
        level.base("massif", *HQ_NORTH, 12)
        for kind, x, z, deg in HOUSES:
            self.stand(kind, x, z, math.radians(deg), 1.0, seat=(6.2, 5.2))
        for kind, x, z, rot, scale, sunk in ROCKS:
            self.stand(kind, x, z, rot, scale, tint=STONE if self.south[node(x, z)] else OCHRE, lift=-sunk)
        for i, (x, z, scale) in enumerate(TREES):
            r = lf.Rand(3575 + i, "trees")
            self.stand(PINE if self.south[node(x, z)] else PALM, x, z, r.angle(), scale, tint=lf._tint(r, 0.05))
        for kind, x, z, rot, scale in LOOSE:
            self.stand(kind, x, z, rot, scale, tint=ADOBE if kind.startswith("rubble_") else None)

    def stand(self, kind, x, z, rot, scale, seat=None, tint=None, lift=0.0):
        """A prop on its place; `seat` levels the ground under it (half axes)."""
        if seat:
            lf._seat(self.level, x, z, rot, *seat)
        assert self.level.place(kind, x, z, rot % (2.0 * math.pi), scale, tint, lift=lift) is not None, f"{kind} at ({x:.1f}, {z:.1f}) stands on a road"

    def wear(self):
        """The kit's wear pass (Level.erode), here instead of after build(). The dry grass it leaves on the banks' tops goes back to earth: there it
        would be a scatter of small yellow spots."""
        self.level.erode()
        self.level.erode = lambda: None
        self.to_mesh()
        g = self.level.ground
        spots = 0.9 * g[..., 1] * smoothstep(1.9, 1.3, self.edge / self.bank)
        g[..., 1] -= spots
        g[..., 2] += spots

    def to_mesh(self):
        """Keeps the ground close to the lattice phones draw it on (MESH_OFF), fading out towards the level's edge, where it is drawn as it is."""
        h, n = self.level.height, round(MESH / HEIGHT_CELL)
        j, i = np.indices(h.shape)
        j0, i0 = np.minimum(j // n * n, h.shape[0] - 1 - n), np.minimum(i // n * n, h.shape[1] - 1 - n)
        u, v = (i - i0) / n, (j - j0) / n
        a, b, c, d = h[j0, i0], h[j0, i0 + n], h[j0 + n, i0], h[j0 + n, i0 + n]
        off = h - np.where(u + v <= 1.0, a + (b - a) * u + (c - a) * v, d + (c - d) * (1.0 - u) + (b - d) * (1.0 - v))
        keep, most = MESH_OFF
        less = np.sign(off) * (keep + (most - keep) * np.tanh(np.maximum(np.abs(off) - keep, 0.0) / (most - keep))) - off
        h += np.where(np.abs(off) > keep, less, 0.0) * smoothstep(14.0, 18.0, self.to_edge())

    # -- the final paint ---------------------------------------------------------------------------------------------

    def dress(self, gb):
        """The bytes the level ships (level.ground_rule): one speed for all ground beside the roads and the bed, and then the looks of the desert,
        the riverbed and the village's worn ground, which mix() paints without touching a speed."""
        gb = self.bare_top(gb)
        k = np.where(self.edge > 0.0, gb[..., 2] // 3, 0)  # bare earth drives like grass: 3 earth (24) for 2 earth and 1 sand (21),
        gb[..., 2] -= k
        gb[..., 5] += k - k // 2  # half of it as sand_wet, so that neither shows
        gb[..., 6] += k // 2
        north = ~self.south
        speed, total = (gb * SPEED).sum(axis=2), 255 - gb[..., 4] - gb[..., 7]
        speed = np.where((self.edge < -1.0) & (self.rim_e < 0.4) & (gb[..., 3] < 3), 6 * total, speed)  # the wear pass leaves earth in the silt
        self.one_speed(speed, total, gb[..., 3])

        bed = smoothstep(0.9, -0.3, self.edge + 0.9 * self.noise("bed fray", 3.0, 3))
        light, pale = self.desert_look()
        bed_light, bed_pale = self.bed_look()
        light, pale = light + (bed_light - light) * bed, pale + (bed_pale - pale) * bed
        light = np.where((self.edge < -0.5) & (100 * speed > 612 * total), 1.0, light)  # a road's edge in the bed: road and sand, no dark earth between them
        earth, path, sand, wet = mix(total, speed, light, pale)
        ok = (north | (bed > 0.5)) & (earth >= 0) & (path >= 0) & (gb[..., 3] < 90)
        for channel, weight in ((0, 0), (1, 0), (2, earth), (3, path), (5, sand), (6, wet)):
            gb[..., channel] = np.where(ok, weight, gb[..., channel])
        self.tread(gb, total, speed)
        assert np.array_equal((gb * SPEED).sum(axis=2), speed), "the repaint changed a speed"
        # The desert's wall in sandstone: where nobody drives there is no speed to keep, so what is not rock may be plain sand.
        most, least = RIM_ROCK
        rock = (most - (most - least) * np.clip(0.55 + 1.6 * self.noise("drift", 5.0, 2), 0.0, 1.0)).astype(np.int64)
        for channel, weight in ((0, 0), (1, 0), (2, 0), (3, 0), (4, 0), (5, 255 - rock), (6, 0), (7, rock)):
            gb[..., channel] = np.where(north & (self.rim_e > 0.4), weight, gb[..., channel])
        return gb.astype(np.uint8)

    def one_speed(self, speed, total, path):
        """The same kind of ground drives alike on both banks: 7 m/s in the field, 6 in the bed, but where a road's paint lies."""
        mean = speed / np.maximum(total, 1)
        plain = (path < 3) & (self.rim_e < 0.4) & (self.crag < 0.01)
        for bank in (self.south, ~self.south):
            for name, where, want in (("the field", self.edge > 1.0, 7.0), ("the bed", self.edge < -1.0, 6.0)):
                got = mean[plain & bank & where]
                assert np.all(np.abs(got - want) < 0.03), f"{name} drives at {got.min():.3f} to {got.max():.3f} m/s, not at {want}"

    def tread(self, gb, total, speed):
        """The south bank's trodden ground laid into its grass: `trod` of a texel's weight becomes a mix() of its own, worn earth or, where it is
        swept, pale dust; the rest keeps the grass and earth it had, in shares that drive like grass (2 earth and 1 sand for 3)."""
        part = np.floor(self.trod * total + 0.5).astype(np.int64)
        rest = total - part
        light, pale = self.worn_look(self.swept)
        earth, path, sand, wet = mix(part, speed - 7 * rest, light, pale)
        ok = self.south & (self.edge > 0.0) & (part >= 12) & (earth >= 0) & (path >= 0) & (gb[..., 3] < 90)
        dry = gb[..., 1] * rest // np.maximum(total, 1)
        soil = (total - gb[..., 0] - gb[..., 1]) * rest // np.maximum(3 * total, 1)
        for channel, weight in ((0, rest - dry - 3 * soil), (1, dry), (2, earth + 2 * soil), (3, path), (5, sand + soil - soil // 2), (6, wet + soil // 2)):
            gb[..., channel] = np.where(ok, weight, gb[..., channel])

    def worn_look(self, swept):
        """(light, pale) of mix() for trodden ground: brown earth, dusty in places, and pale dust where it is swept."""
        dusty = 0.24 + 0.5 * self.noise("worn", 5.0, 3)
        blown = np.clip(0.12 + 0.9 * self.noise("dust", 4.0, 2), 0.0, 0.3)  # where silt and sand are equal the path's own pebbly ground shows
        return np.clip(dusty + (0.9 - dusty) * swept, 0.0, 0.92), 0.5 + blown * swept

    def desert_look(self):
        """(light, pale) of mix() for the desert. Bright sand in low painted dunes: past each crest, whose edge is sharp, the ground is dark
        and brightens towards the next. Fine wind ripples here and there, flats swept to a paler ground, trodden earth round the HQ and the
        houses, dark earth on the river's bank."""
        u, f, dark = self.dunes()
        wave = np.sin((u + 1.4 * self.noise("ripple bend", 12.0, 2)) * 2.0 * math.pi / 2.0) + 0.8 * self.noise("ripple breaks", 6.0, 2)
        ripples = smoothstep(0.12, 0.3, self.noise("ripple keep", 24.0, 2)) * smoothstep(0.4, 0.65, f) * smoothstep(0.35, 0.9, wave)
        trodden = np.maximum(self.trod, 1.0 - smoothstep(0.7, 1.15, self.yard(HQ_NORTH)))
        light = SAND - 0.36 * np.maximum(dark, 0.22 * ripples)
        light = light + 0.3 * smoothstep(0.16, 0.34, self.noise("flats", 30.0, 3)) * smoothstep(0.3, 0.6, f)
        light = light + (SAND - light) * self.dune  # clean sand on the dune: its own shape is enough
        worn, dust = self.worn_look(self.swept)
        light, pale = light + (worn - light) * trodden, dust * trodden
        bank = 0.7 * smoothstep(0.8, 0.3, self.edge / self.bank + 0.4 * self.rills) * (1.0 - self.dune) * self.steep
        return np.clip(light * (1.0 - bank), 0.0, 1.0), pale + (0.5 - pale) * bank

    def dunes(self):
        """(metres along the wind, how far from the last crest to the next: 0 to 1, the shade: 0 to 1) of the painted dunes. No two are alike: each
        crest has its own bend and stands nearer to or further from the last, its shade is long or short, and it fades out along its length."""
        ux, uz = WIND
        u, v = self.X * ux + self.Z * uz, self.X * uz - self.Z * ux
        at = (u + 9.0 * self.noise("dune bend", 42.0, 2) + 1.2 * self.noise("dune edge", 6.0, 2)) / DUNES
        past, dark = np.full(u.shape, 9.0), np.zeros(u.shape)
        for k in (-1.0, 0.0, 1.0):
            i = np.floor(at) + k
            place, strong, long = (np.modf(np.abs(np.sin(i * a) * 4375.85))[0] for a in (12.9898, 78.233, 39.425))  # its own three numbers, 0 to 1
            along = lambda name, size: lf.fbm(v, i * 613.0, lf.Rand(3571, name).seed(), size, 2)
            d = at - i - 0.5 * (place - 0.5) - 0.55 * along("dune place", 55.0)
            shade = smoothstep(-0.2, 0.18, along("dune shade", 44.0) + 0.3 * (strong - 0.4)) * smoothstep(5.0 + 7.0 * long, 0.0, d * DUNES)
            last = (d >= 0.0) & (d < past)
            past, dark = np.where(last, d, past), np.where(last, shade, dark)
        return u, np.clip(past, 0.0, 1.0), dark

    def bed_look(self):
        """The same for the riverbed: pale silt with ochre sand in long soft streaks along the flow and in the low-water channel. Where the
        stones lie, silt and sand are equal and hide each other, so that the stones show whole."""
        streak = lf.fbm(self.X / 24.0, self.across / 3.2, lf.Rand(3571, "bed streaks").seed(), 1.0, 3)
        channel = self.channel * (1.0 - self.sandbank)
        pale = np.clip(0.88 + 0.9 * streak, 0.0, 1.0) * (1.0 - channel)
        # Beside a road the silt is driven to brown sand, which runs out into the pale of the bed: the road has no hard edge there.
        n = self.noise("driven", 7.0, 3)
        driven = smoothstep(5.6, 1.6, self.ways + 5.0 * n + 1.2 * self.noise("driven fine", 1.6, 2)) * (1.0 - self.stones)
        light, pale = (0.5 - 0.12 * channel) * (1.0 - driven), pale * (1.0 - driven)
        return light, pale + (0.5 - pale) * self.stones

    def bare_top(self, gb):
        """The rim's top and the spur are rock all over: over half rock stops every unit (navgrid.js), and the export wears earth into a slope."""
        least = np.where((self.rim_e > 0.4) | (self.crag > 0.5), CRAG_ROCK, 0)
        weak = gb[..., 7] < least
        out = gb.astype(np.int64)
        rest = np.maximum(255 - out[..., 7], 1)
        small = out * (255 - least)[..., None] // rest[..., None]
        small[..., 7] = 0
        small[..., 7] = 255 - small.sum(axis=2)
        return np.where(weak[..., None], small, out)

    def check(self):
        blocking = [p for p in self.level.props if p["blocks"]]
        print(f"{NAME}: {len(self.level.props)} props by hand, {len(blocking)} of them block")


def mix(total, speed, light, pale):
    """Whole weights (earth, path, sand, sand_wet) that add up to `total` and whose speeds add up to `speed`. What is left free is the
    look: the ground shader draws the two strongest layers, each less the third (terrain_view.js), so a layer hides behind its equal.

    light  0 as much earth as the speed allows ... 1 as much path; in between, where earth and path are equal, only sand shows
    pale   0 sand ... 1 sand_wet, the pale silt; at 0.5 the two hide each other"""
    lo = np.maximum(-((speed - 8 * total) // 3), 0)  # the least sand: no path
    hi = np.maximum((9 * total - speed) // 4, lo)  # the most: no earth
    slow = lo + np.floor(np.clip(light, 0.0, 1.0) * (hi - lo) + 0.5).astype(np.int64)
    path = speed - 8 * total + 3 * slow
    wet = np.floor(np.clip(pale, 0.0, 1.0) * slow + 0.5).astype(np.int64)
    return total - slow - path, path, slow - wet, wet
