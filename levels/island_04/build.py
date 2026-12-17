"""island_04: an open island for building, half green, half desert (issue #219; the design and the
map are in wiki Spec-2026-12-16-island-04-design, whose coast and roads are the point lists here).

About 445 m of land from west to east and 265 m from north to south in a 540 x 330 m level. A
dry riverbed runs from the north coast to the south coast and is the border: grassland with mud
pools in the west, desert with an oasis and a salt flat in the east. Everything on land can be
driven over, except props, buildings and the parapet of the Old Bridge. Nothing is symmetric; the
two sides are kept equal by measuring (issue #220), not by copying.

Build: Blender --background --factory-startup --python tools/blender/build_level.py -- island_04
(plain Python with numpy writes the same files).

Where things are (x, z; the camera looks north, along -z):

    HQ west, HQ east    (112, 152) and (430, 172): calm ground round both
    The village         round the crossroads VILLAGE, at equal driving time from both HQs
    The riverbed        RIVER, from the north coast past the east side of the village to the south
                        coast; dry, its floor 0.7 to 1.4 m above the sea, its banks drivable
                        everywhere; the middle and the south road cross it on worn ramps
    Old Bridge          (276, 74): the north road over the riverbed
    Mud pools           (168, 92), (206, 226), (140, 224): shallow standing water in mud
    Oasis               (392, 92): a pond in a hollow with a green rim
    Salt flat           (384, 236): a pale level pan
    Lighthouse, pier    (70, 150), (62, 206)
    Watchtower, wreck   (412, 59), (441, 276)

Ground paint is also speed (navgrid.js: path 9, earth 8, grass 7, sand 5 m/s), so the desert is
a mix of earth and sand whose mean is close to the grassland's (DESERT_SAND): sand on the dunes'
windward sides and crests, earth in the hollows.

Order: the outline and the sea, the plain with swells in the west and low dunes in the east, the
paint of both halves, the coast, the bridge's knolls, the riverbed, the pools, the oasis, the salt
flat, the village square, the bridge, the roads, the wash that turns what the coast kit painted
green in the desert to sand, then the props. level.erode() and level.fill_detail() follow
(build_level.py).

Review views:

    opening view            ?level=island_04            (level.json "view")
    overview                ?level=island_04&view=270,165,540
    HQ west, HQ east        &view=112,152,130 and &view=430,172,130
    village, riverbed       &view=271,160,130 and &view=285,215,130
    Old Bridge              &view=276,78,130
    oasis, salt flat        &view=392,92,130 and &view=384,236,130
    wreck, lighthouse       &view=445,268,130 and &view=74,152,130
"""

import json
import math
import os

import numpy as np

from kit import landforms as lf
from level_lib import HEIGHT_CELL, smoothstep
from island_lib import closed_spline, land_mask, section, signed_distance, wander, waterline

SIZE = (540, 330)
ORIGIN = (0, 0)
NAME = "island_04"

PLAIN = 3.1  # metres above the sea, under the swells and the dunes
SEA = -6.0
HQ_WEST, HQ_EAST = (112.0, 152.0), (430.0, 172.0)
VILLAGE = (271.0, 160.0)

# The coast of the approved map, walked with the land on the left (south coast eastwards).
OUTLINE = [
    (66, 178), (52, 232), (88, 276), (150, 290), (196, 272), (236, 300), (296, 296), (344, 276), (398, 292),
    (462, 276), (502, 222), (488, 172), (500, 118), (468, 66), (410, 40), (352, 52), (300, 30), (238, 36),
    (190, 52), (128, 42), (70, 66), (48, 120),
]
# Coast sections by the nearest outline points; neighbours overlap so their faded ends meet.
COAST = [
    ("slope", (56, 152), (60, 200)),  # grass to the water under the lighthouse
    ("beach", (60, 186), (132, 286)),  # the pier's beach
    ("slope", (116, 284), (186, 278)),
    ("beach", (168, 284), (322, 288)),  # the riverbed's south mouth
    ("slope", (306, 294), (368, 282)),
    ("beach", (352, 278), (500, 232)),  # the wreck's beach
    ("slope", (498, 244), (494, 150)),
    ("beach", (490, 166), (470, 74)),
    ("slope", (482, 88), (394, 42)),  # under the watchtower
    ("beach", (410, 44), (216, 42)),  # the riverbed's north mouth
    ("slope", (232, 38), (100, 52)),
    ("beach", (116, 48), (56, 98)),
    ("slope", (64, 84), (54, 162)),
]

# -- the riverbed, north to south ------------------------------------------------------------
BRIDGE = (276.0, 74.0)  # the deck's middle; the deck runs along x (rot 0), 22 m long
RIVER = [(254, 4), (261, 36), (273, 62), (276, 74), (278, 88), (287, 112), (298, 138), (300, 164), (293, 196),
         (284, 224), (284, 250), (277, 290), (273, 326)]
RIVER_FLOOR = [(0.0, 0.75), (0.2, 0.95), (0.5, 1.35), (0.8, 1.0), (1.0, 0.75)]  # share of its length, metres
RIVER_HALF = 7.6  # metres: half the bed's mean width
RIVER_BANK = 6.0  # metres over which a bank rises
RIVER_RAMP = 17.0  # the same where a road crosses
RIVER_DRY = 0.62  # metres: nowhere lower inland (water shows below 0.3)
BRIDGE_HALF, BRIDGE_STRIP, BRIDGE_APPROACH, BRIDGE_LIFT = 11.0, 2.5, 4.0, 0.05
BRIDGE_DECK = 5.3  # metres: the knolls at both ends rise to it; the bed lies about 4.4 m below
KNOLLS = [(258.0, 75.0), (294.0, 73.0)]

# -- roads (the map's, moved off the pond, the small pool and the riverbed) -----------------------
ROAD_WIDTH = 3.8
VX, VZ = VILLAGE
CROSS_MID = (300.0, 157.0)  # where the middle and the south road cross the riverbed
CROSS_SOUTH = (284.0, 247.0)
ROADS = {
    "middle west": [HQ_WEST, (130, 148), (152, 145), (176, 150), (202, 160), (230, 162), (252, 159), VILLAGE],
    "middle east": [VILLAGE, (284, 159), CROSS_MID, (318, 155), (342, 161), (370, 174), (402, 176), HQ_EAST],
    "north west": [HQ_WEST, (114, 130), (124, 106), (142, 82), (168, 65), (200, 61), (230, 66), (250, 73), (260, 74)],
    "north east": [(292, 74), (304, 76), (332, 77), (364, 72), (393, 65), (417, 78), (431, 106), (432, 140), HQ_EAST],
    "village north": [VILLAGE, (266, 138), (259, 114), (253, 92), (248, 73)],
    "south west": [HQ_WEST, (118, 176), (132, 198), (153, 217), (172, 246), (202, 259), (234, 260), (262, 249),
                   CROSS_SOUTH],
    "south east": [CROSS_SOUTH, (308, 249), (334, 256), (362, 265), (392, 266), (418, 252), (431, 228), (432, 200),
                   HQ_EAST],
}
TRACK_WIDTH = 2.2  # footpaths to the places beside the roads
TRACKS = {
    "lighthouse": [(112, 152), (98, 157), (84, 155), (76, 153)],
    "pier": [(123, 186), (106, 192), (88, 200), (74, 206)],
    "wreck": [(427, 238), (438, 246), (446, 252)],
    "oasis": [(428, 98), (418, 100), (408, 99)],
}

# -- water and the flats -------------------------------------------------------------------------
POOLS = [((168.0, 92.0), 0.1, 0.56, 4522), ((206.0, 226.0), -0.15, 0.62, 4523), ((140.0, 224.0), 0.5, 0.36, 4524)]
POOL_GROUND, POOL_REACH = 0.75, (12.0, 42.0)  # as on island_03: the low is sunk from here
POOL_LOW, POOL_FLOOR = 0.2, 0.02
OASIS = (392.0, 92.0)
OASIS_POND = (12.0, 8.5)  # half axes
OASIS_BED = -1.2
SALT = (384.0, 236.0)
SALT_AXES = (37.0, 17.0)
SALT_HEIGHT = 1.7

WEST_CALM = (26.0, 140.0)  # metres from the west HQ over which the rises come in

# -- the desert -----------------------------------------------------------------------------------
WIND = (-0.62, 0.78)  # the way the wind blows: the dunes' steep side faces away from the sun
DUNE_LENGTH, DUNE_HEIGHT = 50.0, 2.7
DUNE_CALM = (45.0, 115.0, 0.54)  # metres from the east HQ, and the share of their height nearer by
RIPPLE_LENGTH, RIPPLE_HEIGHT = 2.5, 0.02
DESERT_SAND = (0.3, 0.78)  # the share of sand in the hollows and on the crests; the rest is earth
DESERT_FIRM = 0.18  # and a share of path, hard-blown sand: too little to see, enough to drive like grass

# -- props (by hand; every kind and tint of the level stands here) ---------------------------------
# Rocks in the sea off the headlands: (x, z on land, way to the sea, tinted ochre).
SEA_ROCKS = [((84, 268), (-0.5, 0.85), False), ((62, 122), (-1.0, -0.3), False), ((206, 274), (0.2, 1.0), False), ((70, 92), (-0.9, -0.5), False),
             ((178, 62), (-0.2, -1.0), False), ((64, 168), (-1.0, 0.1), False), ((160, 280), (0.0, 1.0), False), ((246, 44), (-0.3, -1.0), False),
             ((344, 272), (0.0, 1.0), True), ((494, 204), (1.0, 0.2), True), ((398, 284), (0.1, 1.0), True), ((490, 140), (1.0, 0.0), True),
             ((452, 74), (0.6, -0.8), True), ((312, 44), (0.2, -1.0), True), ((368, 56), (0.0, -1.0), True)]
# The village's old fields, furrows still showing: (x, z, half length, half width, rot).
FIELDS = [(226.0, 130.0, 17.0, 10.5, 0.28), (238.0, 184.0, 13.0, 8.5, -0.22), (219.0, 178.0, 8.0, 9.0, -0.3)]
# Old wheel tracks nobody uses much: earth ruts in the grass.
WORN = [[(152, 147), (164, 128), (180, 112), (204, 92), (232, 68)], [(134, 200), (160, 190), (186, 206), (196, 240), (204, 258)],
        [(120, 118), (106, 108), (98, 94)], [(258, 162), (256, 184), (250, 212), (244, 258)], [(76, 206), (84, 226), (96, 250)]]
# Pines in small groups: (x, z, spread, count, family).
PINES = [(80, 93, 6.5, 5, "tall"), (206, 104, 7.0, 4, "dense"), (86, 246, 7.0, 5, "tall"), (184, 188, 4.5, 3, "dense"),
         (224, 276, 5.0, 3, "dense"), (150, 55, 5.0, 3, "tall"), (236, 203, 4.5, 3, "dense")]
# The village: (kind, metres east and south of the crossroads, the way its door looks: degrees, 0 = south).
HOUSES = [("house_adobe_a", -15.5, -14.5, 16.0), ("house_adobe_b", 4.5, -24.0, -14.0), ("house_adobe_a", 12.5, -11.5, -32.0),
          ("house_adobe_ruin", 11.5, 14.0, -20.0), ("house_adobe_b", -14.5, 14.0, 158.0), ("house_adobe_ruin", -32.0, -9.5, 24.0)]
# Desert rocks: existing rocks tinted ochre (kind, scale, tint), and where they stand.
ROCK_SMALL = ("rock_coast_b", 0.75, (2.2, 1.35, 0.65))
ROCK_LARGE = ("rock_tor_b", 0.7, (2.0, 1.25, 0.6))
ROCK_TALL = ("rock_tor_c", 0.75, (2.05, 1.28, 0.62))
ROCK_FLAT = ("rock_coast_a", 0.85, (2.1, 1.3, 0.63))
DESERT_ROCKS = [(330, 112, 0.5, ROCK_LARGE), (340, 119, 1.9, ROCK_SMALL), (466, 230, 2.6, ROCK_LARGE), (455, 237, 0.3, ROCK_SMALL),
                (346, 219, 0.9, ROCK_FLAT), (310, 270, 2.8, ROCK_TALL), (459, 97, 0.2, ROCK_LARGE), (471, 109, 1.2, ROCK_FLAT)]
DESERT_TINT = (2.05, 1.3, 0.64)  # loose stones and boulders in the desert
BED_TINT = (2.2, 1.45, 0.74)  # the riverbed's stones: the same, paler
SCRUB_TINT = (1.75, 1.02, 0.62)  # dry bushes and tufts there
GREY_ROCKS = [(207, 121, 0.6, ("rock_tor_c", 0.8, None))]
PALMS = [("palm_a", -17, -5), ("palm_b", -20, 1), ("palm_c", -15, 7), ("palm_b", -6, 13), ("palm_a", 2, 14), ("palm_a", 14, 9),
         ("palm_b", 19, 5), ("palm_c", 18, -6), ("palm_b", 8, -13), ("palm_a", 1, -15), ("palm_b", -10, -13), ("palm_c", -25, -8),
         ("palm_a", 24, 12)]  # metres from the oasis' middle
WATCHTOWER = ("watchtower_ruin", 412.0, 59.0, 0.25, 1.0, None)
LIGHTHOUSE = ("lighthouse", 71.0, 150.0, math.pi / 2, 1.0, None)
WOODCUTTER = ("hut_woodcutter", 90.0, 81.0, -0.5, 1.0, None)
FISHER = ("hut_fisher", 81.0, 215.0, -0.9, 1.15, None)
PIER_Z, PIER_HALF, PIER_LAND = 207.0, 9.0, 1.1  # its line, half its length, the beach's height at its land end
WRECK, WRECK_ROT, WRECK_WET = (450.0, 262.0), 1.0, 5.0  # slid down the beach until the water reaches this far behind its middle
# Bushes in loose thickets in the west: (x, z, spread, bushes).
THICKETS = [(134, 108, 6, 6), (150, 118, 4, 3), (178, 180, 6, 6), (200, 176, 4, 4), (104, 214, 6, 5), (118, 234, 5, 4), (216, 88, 7, 6),
            (238, 100, 4, 3), (214, 196, 6, 5), (84, 122, 5, 4), (166, 232, 5, 4), (184, 70, 5, 4), (186, 264, 6, 5), (248, 226, 5, 4),
            (92, 172, 4, 3), (240, 52, 5, 4), (134, 264, 5, 4)]

# This level's own colours (level.json groundColors; the textures stay the shared ones): the sand
# ochre, rock (the stony bed) warm; sand_wet, the damp line of other coasts, is the salt here (damp sand is painted earth).
GROUND_COLORS = {"sand": "#cfa566", "sand_wet": "#ecdcb8", "rock": "#ab9676"}
GROUND_CONTRAST = {"sand_wet": 0.06, "rock": 0.6}  # its texture is long straight strokes: on the salt and the silt only a hint of them

# Wind ripples beside the ones in the dunes' direction: (x, z, half length, half width, the way their lines run, metres a ripple).
RIPPLES = [(404.0, 139.0, 15.0, 9.0, 0.5, 1.9), (474.0, 138.0, 10.0, 17.0, -0.5, 3.1), (366.0, 206.0, 17.0, 8.0, 0.15, 2.2), (332.0, 92.0, 13.0, 8.0, -0.3, 2.0),
           (398.0, 211.0, 9.0, 6.0, 1.1, 1.7)]
YARD = 15.0  # metres of packed earth round an HQ, where no ripples lie

OPENING_VIEW = (280.0, 116.0, 150.0)


def build(level):
    w = World(level)
    w.ground()
    w.paint()
    w.coast()
    w.damp()
    w.river()
    w.pools()
    w.damp()
    w.oasis()
    w.salt()
    w.village_ground()
    w.bridge()
    w.roads()
    w.wash()
    w.props()
    level.view = OPENING_VIEW
    level.ground_colors = GROUND_COLORS
    level.ground_contrast = GROUND_CONTRAST
    level.ground_rule = w.repaint
    w.check()


class World:
    def __init__(self, level):
        self.level = level
        self.X, self.Z = level.grid_xz()
        loop = wander(closed_spline(chaikin(OUTLINE), 1.0), seed=4400, slow=5.5, fast=2.2, slow_size=40.0, fast_size=13.0)
        self.loop = loop
        self.s = signed_distance(level, land_mask(level, loop))
        line = lf.smooth_line(RIVER, 1.0)
        patch = lf._Patch(level, 0, 0, SIZE[0], SIZE[1])
        self.river_line = line
        self.R = lf._LineField(patch, line, 700.0)  # s > 0 is the east side
        self.des = self.desert_share()

    def near(self, p):
        return np.hypot(self.X - p[0], self.Z - p[1])

    def noise(self, name, size, octaves=3):
        return lf.fbm(self.X, self.Z, lf.Rand(4401, name).seed(), size, octaves)

    def desert_share(self):
        """0 in the west, 1 in the desert: tongues and patches some 50 m wide along the riverbed."""
        e = (self.R.s + 105.0 * self.noise("border", 50.0, 2) + 42.0 * self.noise("border tongues", 17.0, 2)
             + 18.0 * self.noise("border fine", 6.0, 2))
        return smoothstep(-24.0, 26.0, e)

    # -- height ----------------------------------------------------------------------------------

    def ground(self):
        level, X, Z, s = self.level, self.X, self.Z, self.s
        inland = smoothstep(12.0, 58.0, s)
        green = 2.4 * np.tanh(self.noise("rises", 78.0, 3) / 0.42) + 0.7
        dunes, self.crest = self.dunes()
        calm = np.minimum(smoothstep(*WEST_CALM, self.near(HQ_WEST)),
                          smoothstep(16.0, 75.0, np.minimum(self.near(HQ_EAST), self.near(VILLAGE) + 5.0)))
        east = smoothstep(-25.0, 35.0, self.R.s)
        relief = green * (1.0 - east) + dunes * east
        low = np.ones(X.shape)  # the rises keep away from the pools, the oasis and the salt flat
        for p, r0, r1 in [((x, z), 18.0, 60.0) for (x, z), *_ in POOLS] + [(OASIS, 20.0, 60.0), (SALT, 24.0, 64.0)]:
            low = np.minimum(low, smoothstep(r0, r1, self.near(p)))
        level.raise_grid(PLAIN + np.clip(relief, -1.0, None) * inland * (0.22 + 0.78 * calm) * (0.15 + 0.85 * low))
        lf.swells(level, seed=4402, amplitude=0.32)
        for x, z in KNOLLS:  # the bridge's ends
            k = 1.0 - smoothstep(7.0, 40.0, np.hypot(X - x, (Z - z) * 1.15))
            level.raise_grid(level.height + (BRIDGE_DECK - level.height) * k, "set")
        k = 1.0 - smoothstep(5.0, 42.0, self.near((412, 58)))  # the watchtower's rise
        level.raise_grid(2.2 * k * smoothstep(4.0, 26.0, s))
        k = 1.0 - smoothstep(6.0, 22.0, self.near((71, 150)))  # the lighthouse's headland
        level.raise_grid(1.2 * k)
        level.raise_grid(SEA - SEA * smoothstep(-20, -1, s) + 2.6 * smoothstep(-2, 10, s) + 60.0 * smoothstep(10, 28, s),
                         "min")

    def dunes(self):
        """(metres, crest 0..1): low transverse dunes, long on the windward side and short on the
        lee side, their crests wandering and breaking off, lower round the east HQ."""
        ux, uz = WIND
        u = self.X * ux + self.Z * uz + 17.0 * self.noise("dune bend", 70.0, 2) + 5.0 * self.noise("dune bend 2", 24.0, 2)
        p = np.mod(u / DUNE_LENGTH, 1.0)
        top = 0.7
        up, down = smoothstep(0.0, top, p), 1.0 - smoothstep(top, 1.0, p)
        crest = np.where(p < top, up, down)
        size = np.clip(0.55 + 1.1 * self.noise("dune size", 85.0, 2), 0.12, 1.0)
        r0, r1, low = DUNE_CALM
        size = size * (low + (1.0 - low) * smoothstep(r0, r1, self.near(HQ_EAST)))
        return DUNE_HEIGHT * crest * size * smoothstep(20.0, 62.0, self.s) - 0.35, crest * smoothstep(0.1, 0.5, size)

    # -- the paint of both halves --------------------------------------------------------------------

    def paint(self):
        level, des, X, Z = self.level, self.des, self.X, self.Z
        lf.earth_patches(level, seed=4403, cover=0.1, dry=0.16)
        # The grass dries out towards the riverbed.
        n = self.noise("drying", 20.0, 3)
        dry = smoothstep(-85.0, -10.0, self.R.s + 110.0 * n)
        level.paint_grid("grass_dry", 0.8 * dry)
        level.paint_grid("earth", 0.5 * smoothstep(-34.0, 8.0, self.R.s + 80.0 * self.noise("drying 2", 9.0, 3)))
        # Tones in the open grass: broad drier meadows, fresher hollows, the village's old fields, worn tracks.
        level.paint_grid("grass_dry", 0.6 * smoothstep(0.1, 0.2, self.noise("meadows", 52.0, 3)) * smoothstep(-0.25, 0.1, self.noise("meadow strokes", 5.0, 2)))
        level.paint_grid("grass", 0.8 * smoothstep(0.12, 0.3, self.noise("fresh", 40.0, 2)) * (1.0 - dry))
        for x, z, a, b, rot in FIELDS:
            c, q = math.cos(rot), math.sin(rot)
            u, v = (X - x) * c - (Z - z) * q, (X - x) * q + (Z - z) * c
            edge = np.maximum(np.abs(u) / a, np.abs(v) / b) + 0.22 * self.noise("field edge", 6.0, 2)
            k = 1.0 - smoothstep(0.86, 1.0, edge)
            furrow = np.sin(v * 2.0 * math.pi / 2.6 + 1.2 * self.noise("furrows", 14.0, 2))
            level.paint_grid("grass_dry", 0.7 * k)
            level.paint_grid("earth", 0.6 * k * smoothstep(-0.1, 0.7, furrow) * smoothstep(-0.35, 0.05, self.noise("overgrown", 5.0, 2)))
            level.raise_grid(0.05 * k * furrow)
        for pts in WORN:
            d = np.abs(np.abs(lf.polyline_distance(level, pts)) - 0.95)
            level.paint_grid("earth", 0.75 * (1.0 - smoothstep(0.35, 0.8, d)) * smoothstep(-0.22, 0.02, self.noise("worn", 9.0, 2)))
        # The desert: sand on the crests, earth in the hollows, broad patches of both.
        lo, hi = DESERT_SAND
        m = np.clip(0.5 + 0.9 * self.noise("desert", 46.0, 3) + 0.35 * self.noise("desert fine", 9.0, 2), 0.0, 1.0)
        sand = lo + (hi - lo) * np.clip(0.95 * m + 0.6 * self.crest - 0.3, 0.0, 1.0)
        self.desert_paint(des, sand)
        # Wind ripples: low ridges across the wind in patches, the sand thinner in their troughs.
        ux, uz = WIND
        v = self.X * ux + self.Z * uz + 11.0 * self.noise("ripple bend", 44.0, 2) + 1.5 * self.noise("ripple bend 2", 11.0, 2)
        wave = np.sin(v * 2.0 * math.pi / RIPPLE_LENGTH)
        self.ripples = smoothstep(0.75, 1.0, des) * smoothstep(8.0, 24.0, self.R.s) * smoothstep(0.06, 0.3, self.noise("ripple patches", 30.0, 2) + 0.1 * self.crest) * smoothstep(8.0, 22.0, self.s)
        self.wave = wave
        level.raise_grid(RIPPLE_HEIGHT * wave * self.ripples)
        level.paint_grid("sand", 0.22 * self.ripples * smoothstep(0.0, 0.9, wave))
        level.paint_grid("earth", 0.2 * self.ripples * smoothstep(0.1, 0.9, -wave))

    def desert_paint(self, a, sand):
        g = np.zeros_like(self.level.ground)
        g[..., 5] = sand
        g[..., 2] = np.maximum(1.0 - sand - DESERT_FIRM, 0.0)
        g[..., 3] = DESERT_FIRM
        have = np.clip(self.level.ground, 0.0, None)
        have = have / np.maximum(have.sum(axis=2, keepdims=True), 1e-12)
        self.level.ground[...] = have + (g - have) * np.clip(a, 0.0, 1.0)[..., None]

    def wash(self):
        """What the kit painted green or grassy in the desert becomes sand and earth, except round
        the oasis."""
        keep = 1.0 - smoothstep(0.9, 1.25, self.oasis_rho)
        g = self.level.ground
        green = g[..., 0] + 0.75 * g[..., 1]
        take = np.clip(self.des * (1.0 - keep), 0.0, 1.0)
        moved = green * take
        g[..., 0] *= 1.0 - take
        g[..., 1] *= 1.0 - 0.75 * take
        g[..., 5] += 0.6 * moved
        g[..., 2] += 0.4 * moved

    # -- coast ---------------------------------------------------------------------------------------

    def coast(self):
        for i, (kind, a, b) in enumerate(COAST):
            pts = section(self.loop, a, b)
            (lf.beach if kind == "beach" else lf.coast_slope)(self.level, pts, seed=4410 + i)

    def damp(self):
        """The kit paints sand_wet, this level's salt, along the water and in the pools' rims: earth."""
        g = self.level.ground
        g[..., 2] += 0.7 * g[..., 6]
        g[..., 5] += 0.3 * g[..., 6]
        g[..., 6] = 0.0

    # -- the riverbed ------------------------------------------------------------------------------------

    def river(self):
        """A dry bed: h = floor + (ground - floor) * bank, so it fits whatever ground it crosses;
        its width wanders, its outer banks are steeper, a low-water channel winds in it between
        gravel bars; where a road crosses, the banks are worn down to long ramps."""
        level, F = self.level, self.R
        t, d, s = F.t / F.length, F.d, F.s
        floor = np.interp(t, *zip(*RIVER_FLOOR))
        half = RIVER_HALF * (1.0 + 0.3 * np.tanh(lf.fbm1(F.t, 4431, 34.0) / 0.4))
        at_bridge = 1.0 - smoothstep(10.0, 34.0, np.abs(self.Z - BRIDGE[1]))
        at_village = 1.0 - smoothstep(30.0, 60.0, self.near((CROSS_MID[0], VZ)))
        half = half + (6.2 - half) * np.maximum(at_bridge, 0.8 * at_village)
        ramp = np.maximum(1.0 - smoothstep(5.0, 20.0, self.near(CROSS_MID) * 0 + np.abs(self.Z - CROSS_MID[1])),
                          1.0 - smoothstep(5.0, 20.0, np.abs(self.Z - CROSS_SOUTH[1])))
        bank = RIVER_BANK * (1.0 + 0.35 * np.tanh(lf.fbm1(F.t + 500.0 * (s > 0), 4432, 26.0) / 0.4))
        bank = bank + (7.5 - bank) * at_bridge
        bank = bank + (RIVER_RAMP - bank) * ramp
        # The sun stands low in the north-east: the east bank is worn back as far as it is high, or its shadow fills the bed.
        drop = np.clip(level.height - floor, 0.0, None)
        bank = np.where(s > 0, np.maximum(bank, 3.8 * drop * (1.0 + 0.2 * self.noise("east bank", 12.0, 2))), bank)
        edge = d + (2.3 * self.noise("bank edge", 11.0, 2) + 0.9 * self.noise("bank edge 2", 4.0, 2)) * (1.0 - at_bridge)
        rise = smoothstep(0.0, 1.0, (edge - half) / bank)
        self.bed_edge, self.bed_bank, self.bed_side = edge - half, bank, s - thread_line(F.t)
        h = level.height
        bars = 0.2 * self.noise("bars", 9.0, 3)
        thread = thread_line(F.t)
        channel = 1.0 - smoothstep(1.2, 3.8, np.abs(s - thread) + 0.8 * self.noise("thread", 5.0, 2))
        bed = floor + bars - 0.3 * channel
        bed = np.maximum(bed, RIVER_DRY)
        inland = np.where(h > bed, bed + (h - bed) * rise, h)
        level.raise_grid(np.where(d < half + bank + 6.0, inland, np.nan), "set")
        in_bed = 1.0 - smoothstep(half - 1.5, half + 1.5, edge)
        on_bank = (1.0 - smoothstep(half + 0.6 * bank, half + bank + 2.5, edge)) * (1.0 - in_bed)
        land = smoothstep(0.3, 0.7, h)
        self.in_bed = in_bed * land
        # Streaks along the flow: the noise is read in the river's own frame, stretched along it.
        def streaks(name, along, across):
            return lf.fbm(F.t / along, s / across, lf.Rand(4401, name).seed(), 1.0, 3)
        silt, gravel = streaks("silt", 26.0, 3.4), streaks("gravel", 13.0, 2.6)
        level.paint_grid("earth", 0.8 * on_bank * land * smoothstep(-0.3, 0.1, self.noise("bank earth", 8.0, 3)))
        level.paint_grid("grass_dry", 0.5 * on_bank * land * smoothstep(0.0, 0.3, self.noise("bank grass", 5.0, 2)))
        level.paint_grid("sand", 0.92 * self.in_bed)
        level.paint_grid("earth", 0.85 * self.in_bed * smoothstep(0.0, 0.24, gravel))
        level.paint_grid("rock", 0.4 * self.in_bed * smoothstep(0.12, 0.3, gravel))
        level.paint_grid("sand_wet", 0.85 * self.in_bed * smoothstep(-0.14, 0.12, silt))  # pale dried silt
        level.paint_grid("earth", 0.7 * self.in_bed * channel * smoothstep(-0.3, 0.1, self.noise("thread earth", 12.0, 2)))
        # Dried mud in the low-water channel and the stillest silt, cracked into plates.
        cracks = self.in_bed * np.maximum(channel, smoothstep(0.12, 0.26, silt)) * self.polygons(2.6)
        level.paint_grid("earth", 0.5 * cracks)

    # -- pools, oasis, salt ---------------------------------------------------------------------------------

    def pools(self):
        """As island_03's: the ground sunk gently, a muddy low in it, its floor just under the
        water level of 0.3 m and never below POOL_FLOOR."""
        level = self.level
        for (x, z), rot, sc, seed in POOLS:
            d = self.near((x, z))
            r0, r1 = POOL_REACH[0] * sc / 0.55, POOL_REACH[1] * (0.4 + 0.6 * sc / 0.55)
            k = smoothstep(r0, r1, d)
            level.raise_grid(np.where(d < r1, POOL_GROUND + (level.height - POOL_GROUND) * k, np.nan), "min")
            lf.mud_low(level, x, z, rot=rot, scale=sc, seed=seed)
            mud = self.share(4)
            near = d < r1
            core = near & (mud > 0.9)
            lift = float(level.height[core].mean()) - POOL_LOW
            level.raise_grid(np.where(near, level.height - lift * mud ** 1.5, np.nan), "set")
            level.raise_grid(np.where(near, POOL_FLOOR, np.nan), "max")

    def share(self, k):
        g = np.clip(self.level.ground, 0.0, None)
        return g[..., k] / np.maximum(g.sum(axis=2), 1e-12)

    def oasis(self):
        """A hollow in the dunes with a pond of clear water, a wet rim, lush grass round it that
        frays out through dry grass into the sand."""
        level = self.level
        x, z = OASIS
        a, b = OASIS_POND
        n = self.noise("oasis", 13.0, 3)
        q = np.hypot((self.X - x) / a, (self.Z - z) / b) * (1.0 + 0.6 * n)
        h = level.height
        far = smoothstep(1.5, 4.0, q / (1.0 + 0.6 * n) * (1.0 + 0.4 * n))  # calmer: the north road passes here
        rim = 1.0 + 0.25 * self.noise("oasis rim", 8.0, 2)
        ground = rim + (h - rim) * far
        pond = OASIS_BED + (ground - OASIS_BED) * smoothstep(0.55, 1.22, q)
        level.raise_grid(np.where(q < 4.0, pond, np.nan), "set")
        self.oasis_rho = q / 2.6
        edge = q + 0.9 * self.noise("oasis edge", 7.0, 3)
        level.paint_grid("grass_dry", 0.85 * (1.0 - smoothstep(2.2, 3.3, edge)))
        level.paint_grid("grass", 0.95 * (1.0 - smoothstep(1.75, 2.5, edge)))
        level.paint_grid("earth", 0.5 * (1.0 - smoothstep(1.05, 1.35, edge)))
        level.paint_grid("mud", 0.3 * (1.0 - smoothstep(0.95, 1.12, q)))
        self.ripples = self.ripples * smoothstep(2.4, 3.4, q)

    def salt(self):
        """A level pan of pale salt, its edge fraying into the sand."""
        level = self.level
        a, b = SALT_AXES
        q = np.hypot((self.X - SALT[0]) / a, (self.Z - SALT[1]) / b) * (1.0 + 0.4 * self.noise("salt", 24.0, 3))
        self.salt_q = q
        k = 1.0 - smoothstep(0.85, 1.7, q)
        level.raise_grid(np.where(k > 0, level.height + (SALT_HEIGHT - level.height) * k, np.nan), "set")
        edge = q + 0.35 * self.noise("salt edge", 8.0, 3)
        level.paint_grid("sand", 1.0 - smoothstep(0.95, 1.25, edge))
        crust = 1.0 - smoothstep(0.72, 1.02, edge + 0.22 * self.noise("salt crust", 3.2, 3))
        level.paint_grid("sand_wet", 0.95 * crust)
        # Salt polygons: plates some 4 m across between low ridges, veiled here and there with blown sand.
        ridge = self.polygons(4.2) * smoothstep(-0.7, -0.1, self.noise("plates", 15.0, 2))
        level.paint_grid("sand", 0.5 * crust * ridge)
        level.paint_grid("sand", 0.5 * crust * smoothstep(-0.02, 0.3, self.noise("salt veil", 12.0, 3)))
        level.raise_grid(0.04 * crust * ridge)

    def polygons(self, size):
        """1 on the borders of a warped Voronoi pattern of cells about `size` metres, 0 inside them."""
        x = (self.X + 1.6 * self.noise("plates x", 6.0, 2)) / size
        z = (self.Z + 1.6 * self.noise("plates z", 6.0, 2)) / size
        i, j = np.floor(x), np.floor(z)
        a = np.full(x.shape, 9.0)
        b = a.copy()
        for dj in (-1, 0, 1):
            for di in (-1, 0, 1):
                ci, cj = (i + di).astype(np.int64), (j + dj).astype(np.int64)
                px = ci + 0.5 + 0.42 * lf._lattice(ci, cj, 4471)
                pz = cj + 0.5 + 0.42 * lf._lattice(ci, cj, 4472)
                d = np.hypot(x - px, z - pz)
                b = np.where(d < a, a, np.minimum(b, d))
                a = np.minimum(a, d)
        return 1.0 - smoothstep(0.06, 0.2, b - a)

    # -- village, bridge, roads --------------------------------------------------------------------------------

    def village_ground(self):
        level = self.level
        d = np.hypot(self.X - (VX - 3.0), self.Z - VZ)
        k = 1.0 - smoothstep(17.0, 34.0, d)
        mean = float(level.height[(d < 17.0)].mean())
        lift = np.where(self.R.s > -17.0, 0.0, 1.0)  # not the riverbed's bank
        level.raise_grid(np.where((k > 0) & (lift > 0), level.height + (mean - level.height) * k * smoothstep(-17.0, -21.0, self.R.s), np.nan), "set")
        n = self.noise("village", 8.0, 3)
        level.paint_grid("earth", 0.8 * (1.0 - smoothstep(15.0, 27.0, d + 14.0 * n)) * (1.0 - self.in_bed))
        level.paint_grid("path", 0.75 * (1.0 - smoothstep(6.0, 11.0, d + 7.0 * n)))

    def bridge(self):
        """The Old Bridge (bridge_old), its deck on a strip of ground level from bank to bank, as
        on island_03. The strip's sides are too steep to climb in the middle of the bed, where the
        parapet stands; a tank in the bed goes round by the bank."""
        level = self.level
        x, z = BRIDGE
        assert z % 2 == 0, "the deck's centre line must lie on a row of navigation nodes (even z)"
        reach = BRIDGE_HALF + BRIDGE_APPROACH
        deck = max(level.sample_height(x + sg * reach, z) for sg in (-1, 1))
        along, across = np.abs(self.X - x), np.abs(self.Z - z)
        strip = (along <= reach) & (across <= BRIDGE_STRIP + 1e-6)
        level.raise_grid(np.where(strip, deck, np.nan), "set")
        level.keep_props_off((along <= reach + 3.0) & (across <= 7.0))
        level.paint_grid("path", np.where(strip, 0.9, np.nan))
        level.paint_grid("earth", np.where(strip & (along > BRIDGE_HALF), 0.3, np.nan))
        level.add_path_direction(np.ones(self.X.shape), np.zeros(self.X.shape), np.where(strip, 1.0, 0.0))
        assert level.place("bridge_old", x, z, 0.0, 1.0, None, lift=BRIDGE_LIFT) is not None
        self.deck = deck

    def roads(self):
        for i, (name, pts) in enumerate(ROADS.items()):
            lf.path(self.level, pts, ROAD_WIDTH, seed=4440 + i)
        for i, (name, pts) in enumerate(TRACKS.items()):
            lf.path(self.level, pts, TRACK_WIDTH, seed=4460 + i)
        # The kit's path edges have a green lip: not in the desert.
        def dry(d):
            return self.des[int(round(d["z"] / HEIGHT_CELL)), int(round(d["x"] / HEIGHT_CELL))] > 0.35
        self.level.decals = [d for d in self.level.decals if not (d["kind"].startswith(("path_edge", "pebbles")) and dry(d))]

    # -- props ---------------------------------------------------------------------------------------------------

    def props(self):
        level = self.level
        for k, b in (("bay", HQ_WEST), ("massif", HQ_EAST)):
            level.base(k, *b, 12)
        self.landmarks()
        self.sea_rocks()
        self.village()
        for x, z, rot, what in DESERT_ROCKS:
            self.rock(x, z, rot, what, desert=True)
        for x, z, rot, what in GREY_ROCKS:
            self.rock(x, z, rot, what, desert=False)
        for i, group in enumerate(PINES):
            self.pines(i, *group)
        self.palms()
        self.thickets()
        self.riverbed_stones()
        self.scrub()
        self.stony_ground()
        self.bed_dressing()
        self.warm_stones()
        self.yard_stones()
        self.field_rows()
        level.props = [p for p in level.props if not (p["kind"].startswith(("bush_", "tuft_")) and level.sample_height(p["x"], p["z"]) < 0.25)]
        self.thin_pebbles()
        level.detail_rule = self.detail_rule

    def put(self, kind, x, z, rot=0.0, scale=1.0, tint=None, lift=0.0):
        p = self.level.place(kind, x, z, rot % (2.0 * math.pi), scale, tint, lift=lift)
        assert p is not None, f"{kind} at ({x:.1f}, {z:.1f}) stands on a road"
        return p

    def landmarks(self):
        level = self.level
        for (kind, x, z, rot, scale, tint), a, b in ((WATCHTOWER, 6.0, 6.0), (LIGHTHOUSE, 5.0, 5.0), (WOODCUTTER, 5.0, 3.5),
                                                     (FISHER, 5.0, 4.0)):
            lf._seat(level, x, z, rot, a, b)
            self.put(kind, x, z, rot, scale, tint)
        # The pier: its model's y = 0 is the sea, its land end (local -x) on the beach at PIER_LAND.
        x = 100.0
        while level.sample_height(x, PIER_Z) > PIER_LAND:
            x -= 0.25
        x -= PIER_HALF
        self.put("pier_old", x, PIER_Z, math.pi, 1.0, None, lift=-level.sample_height(x, PIER_Z))
        self.pier = (x, PIER_Z)
        # The wreck lies along a gentle slope up the beach, its stern (local -x) at the water.
        c, s = math.cos(WRECK_ROT), math.sin(WRECK_ROT)
        wx, wz = waterline(level, *WRECK, -c, s)
        x, z = wx + WRECK_WET * c, wz - WRECK_WET * s
        self.wreck = (x, z)
        u, v = (self.X - x) * c - (self.Z - z) * s, (self.X - x) * s + (self.Z - z) * c
        k = 1.0 - smoothstep(0.8, 1.9, np.hypot(u / 17.0, v / 7.0))
        bed = 0.036 * (u + WRECK_WET)
        level.raise_grid(np.where(k > 0, level.height + (bed - level.height) * k, np.nan), "set")
        self.put("shipwreck", x, z, WRECK_ROT)
        r = lf.Rand(4480, "wreck")
        for _ in range(9):
            a, d = r.uniform(-16.0, 16.0), r.uniform(5.5, 9.0) * r.choice((-1, 1))
            lf._place(level, r.choice(lf.STONES), x + a * c + d * s, z - a * s + d * c, r.angle(), r.uniform(0.8, 1.5), DESERT_TINT, 0.6)

    def sea_rocks(self):
        """Two to four big rocks in the shallows off a headland, with boulders round them."""
        level = self.level
        for i, ((x, z), (dx, dz), ochre) in enumerate(SEA_ROCKS):
            r = lf.Rand(4470 + i, "sea rocks")
            wx, wz = waterline(level, x, z, dx, dz)
            l = math.hypot(dx, dz)
            ux, uz = dx / l, dz / l
            for k in range(r.int(5, 8)):
                big = k < 3
                out, along = r.uniform(3.0, 9.0), (k - 1) * r.uniform(7.0, 10.0) if big else r.uniform(-15.0, 15.0)
                px, pz = wx + ux * out - uz * along, wz + uz * out + ux * along
                if not level.inside(px, pz) or not -2.6 < level.sample_height(px, pz) < -0.35:
                    continue
                tint = self.vary(r, ROCK_SMALL[2]) if ochre else None
                lf._place(level, r.choice(lf.COAST_ROCKS if big else lf.BOULDERS), px, pz, r.angle(),
                          r.uniform(1.0, 1.6) if big else r.uniform(0.8, 1.4), tint, 0.8)

    def village(self):
        level = self.level
        r = lf.Rand(4481, "village")
        for kind, dx, dz, deg in HOUSES:
            x, z, rot = VX + dx, VZ + dz, math.radians(deg)
            lf._seat(level, x, z, rot, 6.2, 5.2)
            self.put(kind, x, z, rot)
            for _ in range(7 if kind.endswith("ruin") else 4):
                a, d = r.angle(), r.uniform(5.4, 8.0)
                lf._place(level, r.choice(lf.RUBBLE + lf.STONES), x + d * math.cos(a), z + d * math.sin(a), r.angle(),
                          r.uniform(0.7, 1.2), (1.5, 1.22, 0.85), 0.7)
            for _ in range(2):
                a, d = r.angle(), r.uniform(6.0, 8.5)
                lf._place(level, r.choice(lf.BUSHES), x + d * math.cos(a), z + d * math.sin(a), r.angle(),
                          r.uniform(0.5, 0.9), self.vary(r, (1.2, 1.05, 0.8)), 1.0)

    @staticmethod
    def vary(r, tint, amount=0.05):
        b = r.uniform(1.0 - amount, 1.0 + amount)
        return tuple(round(c * b * r.uniform(1.0 - 0.4 * amount, 1.0 + 0.4 * amount), 3) for c in tint)

    def rock(self, x, z, rot, what, desert):
        """One rock group: the rock on a levelled seat, boulders and stones at its foot, the ground
        under it painted rock (it blocks there anyway)."""
        level = self.level
        kind, scale, tint = what
        r = lf.Rand(4482, "rock", float(x), float(z))
        hl, hw = {"rock_tor_a": (9.4, 5.5), "rock_tor_b": (7.8, 4.6), "rock_tor_c": (5.9, 4.3)}.get(kind, (4.6, 3.4))
        hl, hw = hl * scale, hw * scale
        lf._seat(level, x, z, rot, hl, hw)
        self.put(kind, x, z, rot, scale, tint and self.vary(r, tint))
        d = self.near((x, z))
        level.paint_grid("earth", 0.6 * (1.0 - smoothstep(hl * 0.8, hl * 1.7, d + 2.0 * self.noise("rock foot", 4.0, 2))))
        for kinds, n, lo, hi, s0, s1 in ((lf.BOULDERS, 2, 1.0, 1.3, 0.7, 1.1), (lf.STONES, 7, 1.0, 2.0, 0.8, 1.7)):
            for _ in range(n):
                a, q = r.angle(), r.uniform(lo, hi)
                lf._place(level, r.choice(kinds), x + hl * q * math.cos(a), z + hl * q * math.sin(a), r.angle(),
                          r.uniform(s0, s1), self.vary(r, DESERT_TINT) if desert else None, 0.8)

    def pines(self, i, x, z, spread, count, family):
        """A few pines round a point, 4 m or more apart, taller in the middle, with bushes, one
        young tree's worth of litter under them."""
        level = self.level
        r = lf.Rand(4500 + i, "pines")
        spots = []
        for _ in range(4000):
            if len(spots) == count:
                break
            a, d = r.angle(), spread * math.sqrt(r.random())
            px, pz = x + d * math.cos(a), z + d * math.sin(a)
            if level.sample_height(px, pz) < 1.0 or any(math.hypot(px - q[0], pz - q[1]) < 5.3 for q in spots):
                continue
            kind, mh = r.choice(lf.PINES[family])
            if lf._place(level, kind, px, pz, r.angle(), min(1.12, (16.6 - 3.0 * d / spread + r.uniform(-0.8, 0.8)) / mh),
                         lf._tint(r, 0.07), 1.0):
                spots.append((px, pz))
        assert len(spots) == count, f"pine group {i} has {len(spots)} of {count} trees"
        for _ in range(4):
            a, d = r.angle(), spread * r.uniform(0.9, 1.6)
            lf._place(level, r.choice(lf.BUSHES), x + d * math.cos(a), z + d * math.sin(a), r.angle(), r.uniform(0.7, 1.2),
                      lf._tint(r, 0.06), 1.0)
        d = self.near((x, z)) + 4.0 * self.noise("litter", 5.0, 2)
        level.paint_grid("grass", 0.4 * (1.0 - smoothstep(spread * 1.2, spread * 2.0, d)))
        level.paint_grid("earth", 0.4 * (1.0 - smoothstep(spread * 0.6, spread * 1.1, d)) * smoothstep(-0.05, 0.2, self.noise("litter 2", 3.5, 2)))

    def palms(self):
        level, r = self.level, lf.Rand(4490, "palms")
        for kind, dx, dz in PALMS:
            self.put(kind, OASIS[0] + dx, OASIS[1] + dz, r.angle(), r.uniform(0.88, 1.12), lf._tint(r, 0.06))
        for _ in range(26):  # low green at the water's edge and under the palms
            a, q = r.angle(), r.uniform(1.25, 2.2)
            x, z = OASIS[0] + OASIS_POND[0] * q * math.cos(a), OASIS[1] + OASIS_POND[1] * q * math.sin(a)
            lf._place(level, r.choice(lf.BUSHES), x, z, r.angle(), r.uniform(0.4, 0.9), lf._tint(r, 0.08), 1.2)
        for _ in range(60):
            a, q = r.angle(), r.uniform(1.0, 2.4)
            x, z = OASIS[0] + OASIS_POND[0] * q * math.cos(a), OASIS[1] + OASIS_POND[1] * q * math.sin(a)
            lf._place(level, r.choice(lf.TUFTS), x, z, r.angle(), r.uniform(1.0, 1.9), lf._tint(r, 0.08), 0.3)

    def thickets(self):
        level, r = self.level, lf.Rand(4491, "thickets")
        for x, z, spread, n in THICKETS:
            for _ in range(n):
                a, d = r.angle(), spread * r.random() ** 0.8
                lf._place(level, r.choice(lf.BUSHES), x + d * math.cos(a), z + d * math.sin(a), r.angle(), r.uniform(0.55, 1.35),
                          lf._tint(r, 0.1), 0.6)
            if r.random() < 0.5:
                lf._place(level, r.choice(lf.BOULDERS), x + r.uniform(-spread, spread), z + r.uniform(-spread, spread), r.angle(),
                          r.uniform(0.6, 1.1), None, 0.7)

    def riverbed_stones(self):
        """Boulders and stones the floods left in the bed, gathered on its bars and outer bends."""
        level, r = self.level, lf.Rand(4492, "bed")
        line = self.river_line
        t = 30.0
        while t < len(line) - 34.0:
            x, z = line[int(t)]
            for _ in range(r.int(2, 6)):
                off = r.uniform(3.0, 8.0) * r.choice((-1, 1))
                kind = r.choice(lf.STONES + lf.STONES + lf.BOULDERS)
                lf._place(level, kind, x + off, z + r.uniform(-4.0, 4.0), r.angle(), r.uniform(0.6, 1.3),
                          self.vary(r, BED_TINT), 0.7)
            for _ in range(5):
                lf._place(level, r.choice(lf.PEBBLE_PROPS), x + r.uniform(-6, 6), z + r.uniform(-5, 5), r.angle(), r.uniform(0.9, 1.6),
                          self.vary(r, BED_TINT), 0.4)
            t += r.uniform(9.0, 22.0)

    def scrub(self):
        """Dry bushes in loose clusters in the desert's hollows."""
        level, r = self.level, lf.Rand(4493, "scrub")
        n = self.noise("scrub", 30.0, 2)
        for _ in range(520):
            x, z = r.uniform(290.0, 505.0), r.uniform(35.0, 295.0)
            j, i = int(round(z / HEIGHT_CELL)), int(round(x / HEIGHT_CELL))
            if self.des[j, i] < 0.6 or self.s[j, i] < 18.0 or n[j, i] < 0.12 or self.crest[j, i] > 0.6 or self.salt_q[j, i] < 1.15:
                continue
            for _ in range(r.int(1, 3)):
                lf._place(level, r.choice(lf.BUSHES), x + r.uniform(-3, 3), z + r.uniform(-3, 3), r.angle(), r.uniform(0.25, 0.6),
                          self.vary(r, SCRUB_TINT, 0.08), 1.2)

    def stony_ground(self):
        """Fields of small stones on the desert's hard ground, and dry bushes along the river's banks."""
        level, r = self.level, lf.Rand(4494, "stony")
        n = self.noise("stony", 26.0, 2)
        for _ in range(2600):
            x, z = r.uniform(285.0, 505.0), r.uniform(35.0, 295.0)
            j, i = int(round(z / HEIGHT_CELL)), int(round(x / HEIGHT_CELL))
            if self.des[j, i] < 0.7 or self.s[j, i] < 20.0 or n[j, i] < 0.14 or self.crest[j, i] > 0.75 or self.salt_q[j, i] < 1.2 or self.oasis_rho[j, i] < 1.1:
                continue
            stone = r.random() < 0.3
            level.place(r.choice(lf.STONES if stone else lf.PEBBLE_PROPS), x, z, r.angle(), r.uniform(0.35, 0.9) if stone else r.uniform(0.9, 1.7),
                        self.vary(r, DESERT_TINT, 0.08), detail=True)
        line = self.river_line
        t = 26.0
        while t < len(line) - 26.0:
            x, z = line[int(t)]
            off = r.uniform(10.5, 15.0) * r.choice((-1, 1))
            for _ in range(r.int(1, 4)):
                lf._place(level, r.choice(lf.BUSHES), x + off + r.uniform(-2, 2), z + r.uniform(-3, 3), r.angle(), r.uniform(0.35, 0.95),
                          self.vary(r, (1.4, 1.05, 0.7), 0.1), 0.8)
            t += r.uniform(5.0, 13.0)

    def bed_dressing(self):
        """What makes the dry bed read as a river, nothing that blocks: long bars of gravel on the inner
        side of the low-water channel, boulders and stones along its outer bank, bushes and dry tufts on
        the banks."""
        level, r = self.level, lf.Rand(4495, "bed dressing")
        line = np.asarray(self.river_line)
        along = np.gradient(line, axis=0)
        along /= np.hypot(along[:, 0], along[:, 1])[:, None]

        def put(kinds, t, off, scale, tint, clear=0.3):
            k = min(max(int(round(t)), 0), len(line) - 1)
            x, z = line[k, 0] + along[k, 1] * off, line[k, 1] - along[k, 0] * off
            if level.inside(x, z) and level.sample_height(x, z) > 0.5 and abs(z - BRIDGE[1]) > 5.0:
                lf._place(level, r.choice(kinds), x, z, r.angle(), scale, tint, clear)

        t = 34.0
        while t < len(line) - 40.0:
            thread = float(thread_line(np.array([t]))[0])
            inner = -1.0 if thread > 0 else 1.0
            bar = thread + inner * r.uniform(4.2, 5.4)
            length = r.uniform(5.0, 9.0)
            for n, kinds, s0, s1 in ((r.int(16, 24), lf.PEBBLE_PROPS, 1.1, 2.1), (r.int(10, 16), lf.STONES, 0.45, 1.15)):
                for _ in range(n):
                    u = r.uniform(-1.0, 1.0)
                    put(kinds, t + u * length, bar + r.uniform(-1.7, 1.7) * (1.0 - 0.7 * u * u), r.uniform(s0, s1), self.vary(r, BED_TINT, 0.1), 0.15)
            outer = thread - inner * r.uniform(3.0, 4.2)
            for _ in range(r.int(5, 9)):
                put(lf.STONES + lf.STONES + lf.BOULDERS, t + r.uniform(-9.0, 9.0), outer + r.uniform(-0.8, 0.8), r.uniform(0.5, 1.15), self.vary(r, BED_TINT, 0.1), 0.5)
            t += r.uniform(15.0, 24.0)
        t = 30.0
        while t < len(line) - 34.0:
            side = r.choice((-1.0, 1.0))
            off = side * r.uniform(9.5, 13.0)
            for _ in range(r.int(1, 3)):
                put(lf.BUSHES, t + r.uniform(-2.5, 2.5), off + r.uniform(-1.5, 1.5), r.uniform(0.4, 1.0), self.vary(r, (1.4, 1.05, 0.7), 0.1), 0.8)
            for _ in range(r.int(3, 7)):
                put(lf.TUFTS, t + r.uniform(-4.0, 4.0), side * r.uniform(8.0, 13.0), r.uniform(0.9, 1.6), self.vary(r, (1.15, 0.95, 0.65), 0.1), 0.2)
            t += r.uniform(6.0, 11.0)

    def yards(self):
        """The HQs of base_sites.json (tools/base_sites.mjs writes it after a build; a moved site moves its yard
        at the next one): (x, z, cos, sin of the heading, its doors looking along local +x)."""
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "base_sites.json")
        if not os.path.exists(path):
            print(f"{NAME}: no base_sites.json yet, so no yards round the HQs: build again after tools/base_sites.mjs")
            return []
        with open(path, encoding="utf-8") as f:
            return [(b["x"], b["z"], math.cos(b["heading"]), math.sin(b["heading"])) for b in json.load(f)["bases"]]

    def yard_frame(self, yard):
        x, z, c, q = yard
        return (self.X - x) * c + (self.Z - z) * q, -(self.X - x) * q + (self.Z - z) * c

    def yard_stones(self):
        """A few stones round each HQ's yard."""
        level, r = self.level, lf.Rand(4497, "yards")
        for yard in self.yards():
            x, z = yard[:2]
            for _ in range(26):
                a, d = r.angle(), r.uniform(10.5, 16.0)
                px, pz = x + d * math.cos(a), z + d * math.sin(a)
                lf._place(level, r.choice(lf.PEBBLE_PROPS + lf.STONES), px, pz, r.angle(), r.uniform(0.4, 1.1),
                          self.vary(r, DESERT_TINT if self.warm(px, pz) > 0.4 else (1.25, 1.1, 0.9)), 0.4)

    def field_rows(self):
        """The third old field grew over in rows of dry tufts, not furrows."""
        level, r = self.level, lf.Rand(4498, "rows")
        x, z, a, b, rot = FIELDS[2]
        c, q = math.cos(rot), math.sin(rot)
        v = -b + 1.0
        while v < b - 0.5:
            u = -a + r.uniform(0.0, 1.5)
            while u < a:
                if r.random() < 0.72:
                    lf._place(level, r.choice(lf.TUFTS), x + u * c + v * q, z - u * q + v * c, r.angle(), r.uniform(1.0, 1.8), self.vary(r, (1.1, 1.0, 0.75), 0.08), 0.2)
                u += r.uniform(0.9, 1.7)
            v += 2.3

    def warm(self, x, z):
        """0..1: how far the ground at (x, z) belongs to the desert, the riverbed and its banks."""
        j, i = int(round(z / HEIGHT_CELL)), int(round(x / HEIGHT_CELL))
        return max(float(self.des[j, i]), float(smoothstep(-34.0, -18.0, self.R.s[j, i])))

    def warm_stones(self):
        """The loose stones the coast kit leaves grey take the desert's colour there."""
        r = lf.Rand(4496, "warm stones")
        for p in self.level.props:
            if p["kind"].startswith(("stone_", "boulder_", "pebbles_", "rock_coast_")) and p["tint"][0] < 1.4 * p["tint"][2] and self.warm(p["x"], p["z"]) > 0.4:
                p["tint"] = self.vary(r, DESERT_TINT)

    def thin_pebbles(self):
        """Pebbles have no far model (about 100 triangles at any zoom): one in five stays, half become small
        stones (14 triangles from afar)."""
        kept = []
        for p in self.level.props:
            if p["kind"].startswith("pebbles_"):
                u = dice(p["x"], p["z"])
                if u > 0.7:
                    continue
                if u > 0.2:
                    p["kind"], p["scale"] = lf.STONES[int(u * 1000) % len(lf.STONES)], round(0.45 * p["scale"], 4)
            kept.append(p)
        self.level.props = kept

    def detail_rule(self, kind, x, z, scale, tint):
        """What fill_detail puts in the desert takes the desert's colours; the salt stays bare but
        for a few pebbles."""
        if kind.startswith(("bush_", "tuft_")) and self.level.sample_height(x, z) < 0.25:
            return None  # in the surf
        if kind.startswith("stone_") and dice(x, z) > 0.5:
            return None  # enough stones lie here already (props_view.js draws detail in full at every zoom)
        if kind.startswith("pebbles_") and self.salt_q[int(round(z / HEIGHT_CELL)), int(round(x / HEIGHT_CELL))] > 1.0:
            u = dice(x, z)  # as thin_pebbles: few pebbles, some dry tufts instead
            if u > 0.45:
                return None
            if u > 0.12:
                kind, scale, tint = lf.TUFTS[int(u * 1000) % len(lf.TUFTS)], 1.1 * scale, (1.0, 1.0, 1.0)
        j, i = int(round(z / HEIGHT_CELL)), int(round(x / HEIGHT_CELL))
        d = float(self.des[j, i]) * float(smoothstep(0.85, 1.2, self.oasis_rho[j, i]))
        if kind.startswith(("stone_", "pebbles_", "boulder_")):
            if self.warm(x, z) > 0.4:
                tint = tuple(round(a * b, 3) for a, b in zip(tint, BED_TINT if self.in_bed[j, i] > 0.3 else DESERT_TINT))
            return kind, scale, tint
        if d < 0.5:
            return kind, scale, tint
        if self.salt_q[j, i] < 1.0 and kind.startswith("tuft_"):
            kind, scale = "pebbles_a", 0.8
            tint = DESERT_TINT
        else:
            tint = tuple(round(a * b, 3) for a, b in zip(tint, SCRUB_TINT))
        return kind, scale, tint

    # -- the last repaint ------------------------------------------------------------------------------

    def repaint(self, gb):
        """The looks of the riverbed, the salt and the wind ripples, painted on the exported bytes
        without changing how fast a tank drives on any texel (navgrid.js: the mean of the channels'
        speeds), so that the look and the fairness (#220) can be worked on apart. See same_speed."""
        speed = np.array([7, 7, 8, 9, 2.5, 5, 5, 0])
        old, height = gb, self.level.height
        gb = self.meadows(gb)
        in_bed = smoothstep(0.6, -0.6, self.bed_edge) * smoothstep(0.35, 0.6, height)
        slow, fast = gb[..., 5:7].sum(axis=2) / 255.0, gb[..., 2:4].sum(axis=2) / 255.0
        grassy = gb[..., 0:2].sum(axis=2) / 255.0
        ground = lf._box_blur(slow - fast, 5)
        firm = lf._box_blur((gb * speed).sum(axis=2) / np.maximum(255.0 - gb[..., 7], 1.0), 2)  # m/s: what the paint can be
        desert = smoothstep(0.55, 0.9, self.des) * (1.0 - smoothstep(0.25, 0.5, grassy)) * smoothstep(0.35, 0.8, height) * smoothstep(1.2, 1.5, self.salt_q)
        # Broad bands along the dunes: dark ochre where earth shows, pale sand on the crests, light gravel flats.
        ux, uz = WIND
        u, v = self.X * ux + self.Z * uz, -self.X * uz + self.Z * ux
        band = lf.fbm(u / 38.0, v / 95.0, lf.Rand(4401, "bands").seed(), 1.0, 3) + 0.14 * self.noise("band edge", 8.0, 3)
        flats = lf.fbm(u / 30.0, v / 60.0, lf.Rand(4401, "flats").seed(), 1.0, 3) + 0.12 * self.noise("flat edge", 6.0, 3)
        tone = 1.0 * ground + 2.4 * band
        pale = np.clip(0.4 * smoothstep(-0.02, 0.34, band + 0.3 * (self.crest - 0.5)) + 0.1 * self.noise("pale", 9.0, 3), 0.0, 0.46)
        # A slope that turns from the low sun in the north-east gets no light of its own and looks burnt: pale sand
        # on it, darker ground above and below, so that it reads as a bank in the shade.
        gz, gx = np.gradient(height, HEIGHT_CELL)
        sx, sy, sz = self.level.sun
        lit = np.clip((sy - gx * sx - gz * sz) / np.sqrt(1.0 + gx * gx + gz * gz) / sy, 0.0, 1.5)
        shade = smoothstep(0.85, 0.15, lf._box_blur(lit, 5))
        around = smoothstep(0.02, 0.35, lf._box_blur(shade, 14)) * (1.0 - smoothstep(0.1, 0.5, shade))
        tone = tone + 1.3 * shade * smoothstep(7.1, 6.3, lf._box_blur(firm, 4)) - 0.75 * around
        pale = pale * (1.0 - around) * (1.0 - shade)
        # The ripples: lines of sand that get thinner and break off where the ground is earth, lines of earth that
        # do so where it is sand. Only some of the dunes' ripples show, and small patches lie across them.
        breaks = self.noise("ripple breaks", 7.0, 3)
        keep = smoothstep(0.0, 0.22, self.noise("ripple keep", 36.0, 2))
        reach, wave = lf._box_blur(self.ripples, 14) * keep, self.wave
        for x, z, a, b, rot, length in RIPPLES:
            c, q = math.cos(rot), math.sin(rot)
            pu, pv = (self.X - x) * c - (self.Z - z) * q, (self.X - x) * q + (self.Z - z) * c
            k = smoothstep(1.25, 0.45, np.hypot(pu / a, pv / b) + 0.5 * self.noise("ripple patch", 9.0, 2))
            other = np.sin((pv + 1.1 * self.noise("ripple bend 3", 12.0, 2) + 0.012 * pu * pu) * 2.0 * math.pi / length)
            wave = np.where(k > reach, other, wave)
            reach = np.maximum(reach, k)
        yards = [np.hypot(np.maximum(np.abs(a) - 6.0, 0.0), np.maximum(np.abs(b) - 8.0, 0.0)) for a, b in map(self.yard_frame, self.yards())]
        for away in yards:
            reach = reach * smoothstep(YARD, YARD + 14.0, away)
        reach = reach * (1.0 - shade)
        ripple = tone + reach * (0.62 * wave + 1.1 * breaks - 0.1)
        on = desert * (1.0 - smoothstep(0.0, 1.0, in_bed))
        delta = np.where(on > 0.02, np.clip(slow - fast + (ripple - slow + fast) * on, -1.0, 1.0), np.nan)
        gravel = on * smoothstep(0.1, 0.24, flats) * (1.0 - shade) * smoothstep(0.4, 0.1, reach)
        pale = pale * on * smoothstep(7.2, 6.5, firm)
        # The yards: packed earth round the HQ with light, driven ground in the middle, fraying out; it meets the road.
        for yard, away in zip(self.yards(), yards):
            pu, pv = self.yard_frame(yard)
            edge = away - 3.5 * smoothstep(-2.0, 6.0, pu) + 5.5 * self.noise("yard", 7.0, 3) + 1.2 * self.noise("yard fine", 2.6, 2)
            # Driven light: the ground between the apron and the road, and a pair of wheel tracks round the buildings.
            # Dark ruts run through the first.
            bend = 2.2 * self.noise("yard ruts", 11.0, 2)
            front = smoothstep(3.0, -0.5, np.maximum(np.abs(pv + bend) - 7.0, np.abs(pu - 11.0) - 8.0) + 4.0 * self.noise("yard front", 4.0, 3))
            ruts = smoothstep(0.8, 0.3, np.abs(np.abs(np.abs(pv + 0.6 * bend) - 3.6) - 1.0)) * (0.6 + 1.2 * self.noise("yard rut wear", 5.0, 2))
            ring = smoothstep(0.95, 0.35, np.abs(np.abs(away + bend - 4.6) - 1.1)) * np.clip(0.85 + 1.4 * self.noise("yard ring wear", 6.0, 2), 0.0, 1.0)
            k = smoothstep(11.0, 5.0, edge)
            natural = np.where(np.isfinite(delta), delta, slow - fast)
            delta = np.where(k > 0.0, natural + (-1.0 - natural) * k, delta)
            light = np.maximum(front * (1.0 - 0.75 * np.clip(ruts, 0.0, 1.0)), 0.85 * ring * k)
            gravel = np.maximum(gravel * (1.0 - k), 2.0 * light * smoothstep(6.7, 7.0, firm))
            pale = np.maximum(pale * (1.0 - k), 0.5 * smoothstep(0.0, 0.3, light))
            delta = np.where((light > 0.0) & ~np.isfinite(delta), slow - fast, delta)
        # The bed: pale silt from bank to bank in streaks along the flow, dried mud cracked into plates in the
        # low-water channel, a dark line of earth where the banks begin. The pale share stays near a half, where
        # the shader blends sand and silt softly.
        t, side = self.R.t, self.bed_side
        wobble = self.noise("bed wobble", 5.0, 3)
        streak = lf.fbm(t / 15.0, self.R.s / 2.6, lf.Rand(4401, "bed streaks").seed(), 1.0, 3)
        bed_delta = 0.7 + 0.9 * streak
        bed_pale = np.clip(0.47 + 0.3 * streak + 0.2 * self.noise("bed tone", 3.0, 2), 0.0, 1.0) * smoothstep(7.35, 6.5, firm)
        bed_gravel = smoothstep(6.6, 7.3, firm) * np.clip(0.8 + 0.8 * self.noise("bed gravel", 4.0, 3), 0.0, 1.0)  # too firm for silt
        crack = np.maximum(self.polygons(2.0), self.polygons(3.6))
        channel = smoothstep(3.2, 2.0, np.abs(side) + 2.2 * wobble)
        bed_delta = bed_delta + (np.where(firm > 6.4, -1.0, 1.0 - 2.0 * crack) - bed_delta) * channel
        bed_gravel = bed_gravel + (0.9 - 0.9 * crack - bed_gravel) * channel
        toe = smoothstep(-2.4, -0.9, self.bed_edge + 1.6 * wobble) * smoothstep(1.8, 0.4, self.bed_edge + 1.6 * wobble)
        bed_delta, bed_gravel = bed_delta - 1.9 * toe, bed_gravel * (1.0 - toe)
        wide = smoothstep(2.2, -0.6, self.bed_edge + 2.6 * wobble + 1.2 * self.noise("bed fray", 2.6, 2)) * smoothstep(0.35, 0.6, height)
        natural = np.where(np.isfinite(delta), delta, slow - fast)
        delta = np.where(wide > 0.0, natural + (np.clip(bed_delta, -1.0, 1.0) - natural) * wide, delta)
        pale = pale + (bed_pale - pale) * wide
        gravel = gravel + (bed_gravel - gravel) * wide
        # The salt: a pale crust, finely cracked, that frays into the sand in flakes and dust.
        q = self.salt_q + 0.26 * self.noise("salt edge", 8.0, 3) + 0.2 * self.noise("salt flakes", 2.4, 3)
        crust = 1.0 - smoothstep(0.75, 1.2, q)
        tone = 0.22 * self.noise("salt veil", 12.0, 3) + 0.14 * self.noise("salt dust", 3.0, 3)
        fine = np.maximum(0.75 * self.polygons(2.2), self.polygons(4.2)) * smoothstep(-0.6, 0.0, self.noise("plates", 15.0, 2))
        salt = crust * np.clip(0.76 - tone, 0.0, 1.0) - 0.32 * fine * crust
        on_salt = self.salt_q < 1.6
        delta = np.where(on_salt & (crust > 0.0), 1.0, delta)
        pale = np.where(on_salt & (crust > 0.0), salt, np.where(on_salt, 0.0, pale))
        gravel = np.where(on_salt & (crust > 0.0), 0.0, gravel)
        gb = same_speed(gb, delta, pale, gravel)
        assert np.array_equal((gb * speed).sum(axis=2), (old * speed).sum(axis=2)), "the repaint changed a speed"
        assert np.array_equal(gb[..., [4, 7]], old[..., [4, 7]]), "the repaint changed mud or rock"
        return gb

    def meadows(self, gb):
        """The west's grass: the same patches with softer edges and less contrast, small bare spots grown over, and
        the second old field half overgrown, the third without its furrows. Grass and dry grass are equally fast;
        2 earth go for 1 path and 1 grass."""
        out = gb.astype(np.int64)
        g, e, p = out[..., 0] + out[..., 1], out[..., 2], out[..., 3]
        share = out[..., 1] / np.maximum(g, 1)
        weight = np.maximum(g, 1e-3)
        soft = lf._box_blur(share * weight, 6) / lf._box_blur(weight, 6)
        soft = 0.46 + 0.5 * (soft - 0.46) + 0.2 * self.noise("meadow tone", 34.0, 3) + 0.14 * self.noise("meadow stroke", 3.5, 3)
        green = smoothstep(0.45, 0.7, lf._box_blur(g / 255.0, 3))
        near = np.maximum(green, smoothstep(0.35, 0.6, lf._box_blur(g / 255.0, 10)) * 0.8)
        dry = np.where(near > 0.0, share + (soft - share) * near, share)
        # bare spots: hidden behind path where the ground round them is grass
        bare = lf._box_blur(e / 255.0, 4)
        cover = near * smoothstep(0.5, 0.25, bare)
        for k, (x, z, a, b, rot) in enumerate(FIELDS[1:]):
            c, q = math.cos(rot), math.sin(rot)
            u, v = (self.X - x) * c - (self.Z - z) * q, (self.X - x) * q + (self.Z - z) * c
            inside = smoothstep(1.35, 1.05, np.maximum(np.abs(u) / a, np.abs(v) / b))
            cover = np.maximum(cover, inside * (1.0 if k else smoothstep(-0.05, 0.12, self.noise("field left", 9.0, 2) + 0.012 * u)))
        k = np.where((p < 60) & (g > 40), np.floor(np.clip(cover, 0.0, 1.0) * np.maximum(e - p, 0) / 3.0).astype(np.int64), 0)
        e, p, g = e - 2 * k, p + k, g + k
        d = np.floor(np.clip(dry, 0.0, 1.0) * g + 0.5).astype(np.int64)
        out[..., 0], out[..., 1], out[..., 2], out[..., 3] = g - d, d, e, p
        return out.astype(np.uint8)

    def check(self):
        print(f"{NAME}: the bridge's deck at {self.deck:.2f} m; the desert's mean sand share "
              f"{float(self.share(5)[(self.des > 0.95) & (self.s > 30)].mean()):.2f}")


def same_speed(gb, delta, pale, gravel):
    """The ground bytes `gb` repainted where `delta` is a number, every texel's speed sum unchanged.

    delta  -1 only earth shows ... 1 only sand shows
    pale   0 the sand is ochre (sand) ... 1 pale (sand_wet)
    gravel 0 ... 1 some of the light brown of path instead, as far as the ground is fast enough for it ... 2 only path
           (with pale at 0.5, so that the sand it brings along stays hidden)

    The ground shader draws the two strongest channels less the third (terrain_view.js), so a channel
    disappears when its weight is shared with another: earth (8 m/s) with path (9), 4 earth for 3 path and
    1 sand; sand (5) with sand_wet (5), one for one. Grass in the way: 3 grass (7) for 2 earth and 1 sand."""
    out = gb.astype(np.int64)
    m = np.isfinite(delta) & (out[..., 3] < 95)  # not on a road
    g, e, p, total = out[..., 0] + out[..., 1], out[..., 2].copy(), out[..., 3].copy(), np.maximum(255 - out[..., 4] - out[..., 7], 1)
    slow = out[..., 5] + out[..., 6]
    k = g // 3
    e, slow, g = e + 2 * k, slow + k, g - 3 * k
    k = np.minimum(p // 3, slow)
    e, slow, p = e + 4 * k, slow - k, p - 3 * k
    d0 = (slow - e - p) / total
    some = np.maximum(e - slow, 0) / 5.0
    k = np.minimum(gravel, 1.0) * some + np.clip(gravel - 1.0, 0.0, 1.0) * (e / 4.0 - some)
    k = np.where(m, np.floor(k).astype(np.int64), 0)  # path in front, earth and sand hidden behind each other
    e, p, slow = e - 4 * k, p + 3 * k, slow + k
    d0 = (slow - e - p) / total
    want = np.where(m, d0 + (np.where(m, delta, 0.0) - d0) * np.maximum(1.0 - gravel, 0.0), d0)
    x = (want - d0) / np.maximum(5.0 / 3.0 + 3.0 * want, 0.5)  # the share of path that leaves this much more sand than earth
    k = np.clip(np.floor((x * total - p) / 3.0 + 0.5).astype(np.int64), 0, e // 7)
    k = np.where(want > d0, k, 0)
    e, p, slow = e - 4 * k, p + 3 * k, slow + k
    x = np.maximum(d0 - want, 0.0) / np.maximum(1.0 - 3.0 * want, 0.35) * smoothstep(0.15, 0.3, e / total)  # no earth to show: no change
    share = np.clip(np.floor(x * total + 0.5).astype(np.int64), 0, slow // 2)  # sand hidden behind as much sand_wet
    wet = np.floor(np.clip(pale, 0.0, 1.0) * slow + 0.5).astype(np.int64)
    wet = np.where(pale > 0.5, np.minimum(wet, slow - share), np.maximum(wet, share))
    new = np.stack([np.zeros_like(g), g, e, p, out[..., 4], slow - wet, wet, out[..., 7]], axis=2)
    return np.where(m[..., None], new, out).astype(np.uint8)


def dice(x, z):
    """0..1, the same for the same spot."""
    return ((int(round(x * 100)) * 73856093) ^ (int(round(z * 100)) * 19349663)) % 1009 / 1009.0


def thread_line(t):
    """Metres the low-water channel lies east of the bed's middle, t metres along it."""
    return 6.5 * lf.fbm1(t, 4433, 26.0) / 0.4


def chaikin(points, rounds=4):
    """The map script's corner cutting on a closed line, so the coast is the approved one."""
    p = np.asarray(points, dtype=np.float64)
    for _ in range(rounds):
        q = np.roll(p, -1, axis=0)
        p = np.stack([0.75 * p + 0.25 * q, 0.25 * p + 0.75 * q], axis=1).reshape(-1, 2)
    return p[::4]
