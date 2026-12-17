"""valley_01: a closed valley for building, half green, half desert (issue #227; the design is in wiki
Spec-2026-12-16-mule-builder-design, "The field"). Made from island_04's script (issue #219): the same land, every
coordinate moved by SHIFT, its coast and sea replaced by slopes.

A field of about 410 x 245 m in a level of 436 x 272 m that begins at (14, 12). All round it stands a narrow rim, a slope too
steep to drive (RIM_TAN, at least 2.1; navigation's limit is 0.95): that is the border, nothing else closes the valley. It
rises 7.8 to about 12 m, lowest behind each start, and drops again on its far side, so that it is a ridge of bare rock from
both sides; 10 to 12 m beyond its foot the level ends (more where the field bends inwards).
A dry riverbed runs from a gully in the
north slope to one in the south slope and divides grassland with mud pools in the west from desert with an oasis and
a salt flat in the east. Everything in the field can be driven over, except props, buildings and the parapet of the
Old Bridge. Nothing is symmetric; the two sides are kept equal by measuring (tests/valley_01.test.js).

The players look along the long axis (level.json "camera": "behind"): side 0 from the west towards +x, side 1 from
the east towards -x.

Build: Blender --background --factory-startup --python tools/blender/build_level.py -- valley_01
(plain Python with numpy writes the same files: python3 tools/blender/build_level.py -- valley_01).
base_sites.json and scrap.json are set by hand; the yards are painted round base_sites.json's HQs.

Where things are (x, z; north is -z):

    Start west, east    (72, 136) and (390, 156); the HQs of base_sites.json stand beside them
    The village         round the crossroads VILLAGE, at equal driving time from both starts
    The riverbed        RIVER, dry, its floor 0.7 to 1.4 m, its banks drivable everywhere; the middle and the
                        south road cross it on worn ramps
    Old Bridge          (236, 58): the north road over the riverbed
    Mud pools           (128, 76), (166, 210), (100, 208): shallow standing water in mud
    Oasis               (352, 76): a pond in a hollow with a green rim
    Salt flat           (344, 220): a pale level pan
    Watchtower          (372, 43)

Ground paint is also speed (navgrid.js: path 9, earth 8, grass 7, sand 5 m/s), so the desert is
a mix of earth and sand whose mean is close to the grassland's (DESERT_SAND): sand on the dunes'
windward sides and crests, earth in the hollows.

Order: the outline, the plain with swells in the west and low dunes in the east, the paint of both halves, the
bridge's knolls, the riverbed, the pools, the oasis, the salt flat, the village square, the slopes, the bridge, the
roads, the wash that turns what the kit painted green in the desert to sand, then the props. level.erode() and
level.fill_detail() follow (build_level.py).

Patterns (noise, dunes, ripples) are read in island_04's own coordinates (World.PX, PZ), so the relief and the
colours lie under the places as they do there.
"""

import json
import math
import os

import numpy as np

from kit import landforms as lf
from level_lib import HEIGHT_CELL, smoothstep
from island_lib import closed_spline, land_mask, signed_distance, wander

SIZE = (436, 272)
ORIGIN = (14, 12)  # even: the navigation nodes stay on even metres
NAME = "valley_01"
SHIFT = (40.0, 16.0)  # metres: a place here + SHIFT is the same place on island_04
FIELD = (25, 435, 25, 270)  # level.json "field": the drivable rectangle, min x, max x, min z, max z

PLAIN = 3.1  # metres above the water level, under the swells and the dunes
HQ_WEST, HQ_EAST = (72.0, 136.0), (390.0, 156.0)  # the start points
VILLAGE = (231.0, 144.0)

# The foot of the slopes, walked with the field on the left (west side southwards). Bays and spurs, no straight side;
# the two tongues at the riverbed's ends are its gullies.
OUTLINE = [
    (33, 116), (28, 150), (34, 184), (27, 216), (38, 246), (66, 262), (104, 258), (142, 270), (182, 263), (212, 266),
    (226, 274), (232, 280), (242, 280), (250, 271), (288, 261), (326, 271), (366, 263), (402, 267), (427, 247),
    (438, 214), (431, 182), (438, 152), (433, 122), (438, 90), (427, 57), (400, 36), (366, 24), (328, 32), (292, 23),
    (254, 29), (234, 23), (227, 14), (215, 14), (207, 25), (176, 29), (140, 22), (102, 31), (64, 27), (39, 47), (27, 80),
]

# -- the slopes -------------------------------------------------------------------------------
RIM_WIDTH = (10.5, 12.5)  # metres from the foot to the level's edge where the field comes nearest to it
RIM_TAN = (2.1, 2.8)  # metres up per metre from foot to crest. Navigation stops at 0.95, on ground smoothed over 6 m; the ground
# shader draws rock from about 1.5 upwards whatever the paint (terrain_view.js)
RIM_FOOT, RIM_CREST = 0.8, 0.8  # metres over which the face begins, metres of height over which it rounds off
RIM_LEAST = 7.8  # metres of rise, nowhere less: a lower face is too thin for navigation's smoothing to see
RIM_VARY = 2.6  # metres it rises more, at most: none behind the starts, half in the north and the east (the low sun throws their shadow on the field)
RIM_CLEFT = 1.8  # metres the face steps back in its clefts
RIM_APRON = 1.2  # metres the field rises to the foot, over its last 13 m
FAN = (2.8, 9.0)  # metres the scree fans rise, and over how many
RIDGE, RIDGE_DROP = 3.2, 4.5  # metres from the crest to the rim's far side, metres it drops there

# -- the riverbed, north to south ------------------------------------------------------------
BRIDGE = (236.0, 58.0)  # the deck's middle; the deck runs along x (rot 0), 22 m long
RIVER = [(214, -12), (221, 20), (233, 46), (236, 58), (238, 72), (247, 96), (258, 122), (260, 148), (253, 180),
         (244, 208), (244, 234), (237, 274), (233, 310)]
RIVER_FLOOR = [(0.0, 0.75), (0.2, 0.95), (0.5, 1.35), (0.8, 1.0), (1.0, 0.75)]  # share of its length, metres
RIVER_HALF = 7.6  # metres: half the bed's mean width
RIVER_BANK = 6.0  # metres over which a bank rises
RIVER_RAMP = 17.0  # the same where a road crosses
RIVER_DRY = 0.62  # metres: nowhere lower inland (water shows below 0.3)
BRIDGE_HALF, BRIDGE_STRIP, BRIDGE_APPROACH, BRIDGE_LIFT = 11.0, 2.5, 4.0, 0.05
BRIDGE_DECK = 5.3  # metres: the knolls at both ends rise to it; the bed lies about 4.4 m below
KNOLLS = [(218.0, 59.0), (254.0, 57.0)]

# -- roads ---------------------------------------------------------------------------------------
ROAD_WIDTH = 3.8
VX, VZ = VILLAGE
CROSS_MID = (260.0, 141.0)  # where the middle and the south road cross the riverbed
CROSS_SOUTH = (244.0, 231.0)
ROADS = {
    "middle west": [HQ_WEST, (90, 132), (112, 129), (136, 134), (162, 144), (190, 146), (212, 143), VILLAGE],
    "middle east": [VILLAGE, (244, 143), CROSS_MID, (278, 139), (302, 145), (330, 158), (362, 160), HQ_EAST],
    "north west": [HQ_WEST, (74, 114), (84, 90), (102, 66), (128, 49), (160, 45), (190, 50), (210, 57), (220, 58)],
    "north east": [(252, 58), (264, 60), (292, 61), (324, 56), (353, 49), (377, 62), (391, 90), (392, 124), HQ_EAST],
    "village north": [VILLAGE, (226, 122), (219, 98), (213, 76), (208, 57)],
    "south west": [HQ_WEST, (78, 160), (92, 182), (113, 201), (132, 230), (162, 243), (194, 244), (222, 233),
                   CROSS_SOUTH],
    "south east": [CROSS_SOUTH, (268, 233), (294, 240), (322, 249), (352, 250), (378, 236), (391, 212), (392, 184),
                   HQ_EAST],
}
TRACK_WIDTH = 2.2  # footpaths to the places beside the roads
TRACKS = {
    "hut": [(88, 177), (80, 186), (74, 196)],
    "woodcutter": [(79, 100), (70, 88), (59, 73)],
    "oasis": [(388, 82), (378, 84), (368, 83)],
}

# -- water and the flats -------------------------------------------------------------------------
POOLS = [((128.0, 76.0), 0.1, 0.56, 4522), ((166.0, 210.0), -0.15, 0.62, 4523), ((100.0, 208.0), 0.5, 0.36, 4524)]
POOL_GROUND, POOL_REACH = 0.75, (12.0, 42.0)  # as on island_03: the low is sunk from here
POOL_LOW, POOL_FLOOR = 0.2, 0.02
OASIS = (352.0, 76.0)
OASIS_POND = (12.0, 8.5)  # half axes
OASIS_BED = -1.2
SALT = (344.0, 220.0)
SALT_AXES = (37.0, 17.0)
SALT_HEIGHT = 1.7

WEST_CALM = (26.0, 140.0)  # metres from the west HQ over which the rises come in

# -- the desert -----------------------------------------------------------------------------------
WIND = (-0.62, 0.78)  # the way the wind blows: the dunes' steep side faces away from the sun
DUNE_LENGTH, DUNE_HEIGHT = 50.0, 2.7
DUNE_CALM = (45.0, 115.0, 0.46)  # metres from the east HQ, and the share of their height nearer by
RIPPLE_LENGTH, RIPPLE_HEIGHT = 2.5, 0.02
DESERT_SAND = (0.3, 0.78)  # the share of sand in the hollows and on the crests; the rest is earth
HOME_SAND = (0.42, 0.6)  # the same within HOME_REACH of the east start: as fast on the whole, but no broad slow crests
HOME_REACH = (70.0, 120.0)  # metres
SALT_FIRM = 0.32  # the salt's share of path: a hard crust, or the whole pan beside the east start drives like loose sand
DESERT_FIRM = 0.18  # and a share of path, hard-blown sand: too little to see, enough to drive like grass

# -- props (by hand; every kind and tint of the level stands here) ---------------------------------
# The village's old fields, furrows still showing: (x, z, half length, half width, rot).
FIELDS = [(186.0, 114.0, 17.0, 10.5, 0.28), (198.0, 168.0, 13.0, 8.5, -0.22), (179.0, 162.0, 8.0, 9.0, -0.3)]
# Old wheel tracks nobody uses much: earth ruts in the grass.
WORN = [[(112, 131), (124, 112), (140, 96), (164, 76), (192, 52)], [(94, 184), (120, 174), (146, 190), (156, 224), (164, 242)],
        [(80, 102), (66, 92), (58, 78)], [(218, 146), (216, 168), (210, 196), (204, 242)], [(36, 190), (44, 210), (56, 234)],
        [(98, 60), (84, 46), (60, 40)]]
# Pines in small groups: (x, z, spread, count, family).
PINES = [(40, 88, 6.5, 5, "tall"), (166, 88, 7.0, 4, "dense"), (48, 234, 7.0, 5, "tall"), (144, 172, 4.5, 3, "dense"),
         (184, 254, 5.0, 3, "dense"), (110, 39, 5.0, 3, "tall"), (196, 187, 4.5, 3, "dense"), (66, 42, 5.5, 4, "dense")]
# The village: (kind, metres east and south of the crossroads, the way its door looks: degrees, 0 = south).
HOUSES = [("house_adobe_a", -15.5, -14.5, 16.0), ("house_adobe_b", 4.5, -24.0, -14.0), ("house_adobe_a", 12.5, -11.5, -32.0),
          ("house_adobe_ruin", 11.5, 14.0, -20.0), ("house_adobe_b", -14.5, 14.0, 158.0), ("house_adobe_ruin", -32.0, -9.5, 24.0)]
# Desert rocks: existing rocks tinted ochre (kind, scale, tint), and where they stand.
ROCK_SMALL = ("rock_coast_b", 0.75, (2.2, 1.35, 0.65))
ROCK_LARGE = ("rock_tor_b", 0.7, (2.0, 1.25, 0.6))
ROCK_TALL = ("rock_tor_c", 0.75, (2.05, 1.28, 0.62))
ROCK_FLAT = ("rock_coast_a", 0.85, (2.1, 1.3, 0.63))
DESERT_ROCKS = [(290, 96, 0.5, ROCK_LARGE), (300, 103, 1.9, ROCK_SMALL), (422, 211, 2.6, ROCK_LARGE), (419, 222, 0.3, ROCK_SMALL),
                (306, 203, 0.9, ROCK_FLAT), (270, 254, 2.8, ROCK_TALL), (417, 76, 0.2, ROCK_LARGE), (425, 88, 1.2, ROCK_FLAT),
                (409, 254, 1.0, ROCK_TALL), (399, 50, 2.2, ROCK_SMALL)]
DESERT_TINT = (2.05, 1.3, 0.64)  # loose stones and boulders in the desert
BED_TINT = (2.2, 1.45, 0.74)  # the riverbed's stones: the same, paler
SCRUB_TINT = (1.75, 1.02, 0.62)  # dry bushes and tufts there
GREY_ROCKS = [(167, 105, 0.6, ("rock_tor_c", 0.8, None)), (54, 180, 2.1, ("rock_tor_b", 0.65, None))]
PALMS = [("palm_a", -17, -5), ("palm_b", -20, 1), ("palm_c", -15, 7), ("palm_b", -6, 13), ("palm_a", 2, 14), ("palm_a", 14, 9),
         ("palm_b", 19, 5), ("palm_c", 18, -6), ("palm_b", 8, -13), ("palm_a", 1, -15), ("palm_b", -10, -13), ("palm_c", -25, -8),
         ("palm_a", 24, 12)]  # metres from the oasis' middle
WATCHTOWER = ("watchtower_ruin", 372.0, 43.0, 0.25, 1.0, None)
WOODCUTTER = ("hut_woodcutter", 51.0, 66.0, -0.5, 1.0, None)
FISHER = ("hut_fisher", 70.0, 204.0, -0.3, 1.15, None)
# Bushes in loose thickets in the west: (x, z, spread, bushes).
THICKETS = [(94, 92, 6, 6), (110, 102, 4, 3), (138, 164, 6, 6), (160, 160, 4, 4), (52, 204, 6, 5), (80, 222, 5, 4), (176, 72, 7, 6),
            (198, 84, 4, 3), (174, 180, 6, 5), (44, 110, 5, 4), (126, 216, 5, 4), (144, 54, 5, 4), (146, 248, 6, 5), (208, 210, 5, 4),
            (52, 156, 4, 3), (200, 36, 5, 4), (94, 248, 5, 4), (42, 54, 5, 5), (70, 248, 5, 5), (160, 33, 4, 4), (36, 176, 4, 4)]

# This level's own colours (level.json groundColors; the textures stay the shared ones): the sand
# ochre, rock (the stony bed) warm; sand_wet, the damp line of other coasts, is the salt here (damp sand is painted earth).
GROUND_COLORS = {"sand": "#cfa566", "sand_wet": "#ecdcb8", "rock": "#ab9676"}
GROUND_CONTRAST = {"sand_wet": 0.06, "rock": 0.6}  # its texture is long straight strokes: on the salt and the silt only a hint of them

# Wind ripples beside the ones in the dunes' direction: (x, z, half length, half width, the way their lines run, metres a ripple).
RIPPLES = [(364.0, 123.0, 15.0, 9.0, 0.5, 1.9), (424.0, 122.0, 10.0, 17.0, -0.5, 3.1), (326.0, 190.0, 17.0, 8.0, 0.15, 2.2),
           (292.0, 76.0, 13.0, 8.0, -0.3, 2.0), (358.0, 195.0, 9.0, 6.0, 1.1, 1.7), (412.0, 238.0, 13.0, 9.0, 0.7, 2.3),
           (394.0, 48.0, 12.0, 8.0, -0.4, 2.1)]
# The small props that stay: every one at least so large, and this share of the rest (World.worth).
KEEP = {"stone": (1.1, 0.34), "boulder": (0.9, 0.35), "pebbles": (9.0, 0.35), "tuft": (9.0, 0.5), "bush": (0.6, 0.85)}
# One bush or stone in each stretch that this leaves bare (no 20 x 20 m of open land is empty).
LONE = [(386, 45, "bush_b"), (128, 115, "bush_a"), (167, 124, "bush_c"), (355, 136, "stone_b"), (153, 123, "bush_b"), (159, 180, "bush_b"), (315, 224, "stone_a"), (342, 232, "stone_c"), (283, 160, "bush_a"), (360, 219, "stone_b"), (390, 244, "bush_c")]
YARD = 15.0  # metres of packed earth round an HQ, where no ripples lie

OPENING_VIEW = (236.0, 136.0, 150.0)


def build(level):
    w = World(level)
    w.ground()
    w.paint()
    w.river()
    w.pools()
    w.damp()
    w.oasis()
    w.salt()
    w.village_ground()
    w.rim()
    w.bridge()
    w.roads()
    w.wash()
    w.props()
    level.view = OPENING_VIEW
    level.camera = "behind"
    level.field = FIELD
    level.ground_colors = GROUND_COLORS
    level.ground_contrast = GROUND_CONTRAST
    level.ground_rule = w.repaint
    w.check()


class World:
    def __init__(self, level):
        self.level = level
        self.X, self.Z = level.grid_xz()
        self.PX, self.PZ = self.X + SHIFT[0], self.Z + SHIFT[1]  # where the patterns are read (see the header)
        loop = wander(closed_spline(OUTLINE, 1.0), seed=2270, slow=4.4, fast=2.0, slow_size=34.0, fast_size=12.0)
        self.loop = loop = self.inset(loop)
        self.s = signed_distance(level, land_mask(level, loop))  # metres inside the field's edge, negative on the slopes
        line = lf.smooth_line(RIVER, 1.0)
        patch = lf._Patch(level, *ORIGIN, ORIGIN[0] + SIZE[0], ORIGIN[1] + SIZE[1])
        self.river_line = line
        self.R = lf._LineField(patch, line, 700.0)  # s > 0 is the east side
        self.des = self.desert_share()

    @staticmethod
    def inset(loop):
        """The outline, nowhere nearer to the level's edge than the rim is wide (RIM_WIDTH, wandering a little), a point a metre."""
        wide = RIM_WIDTH[0] + (RIM_WIDTH[1] - RIM_WIDTH[0]) * (0.5 + 0.5 * np.sin(0.11 * np.arange(len(loop)) + 2.0 * np.sin(0.037 * np.arange(len(loop)))))
        lo, hi = np.array(ORIGIN), np.array(ORIGIN) + np.array(SIZE)
        loop = np.clip(loop, lo + wide[:, None], hi - wide[:, None])
        loop = loop[np.hypot(*(loop - np.roll(loop, 1, axis=0)).T) > 1e-6]
        ring = np.vstack([loop, loop[:1]])
        t = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(ring, axis=0).T))])
        at = np.linspace(0.0, t[-1], int(t[-1]), endpoint=False)
        return np.stack([np.interp(at, t, ring[:, 0]), np.interp(at, t, ring[:, 1])], axis=1)

    def near(self, p):
        return np.hypot(self.X - p[0], self.Z - p[1])

    def noise(self, name, size, octaves=3):
        return lf.fbm(self.PX, self.PZ, lf.Rand(4401, name).seed(), size, octaves)

    def desert_share(self):
        """0 in the west, 1 in the desert: tongues and patches some 50 m wide along the riverbed."""
        e = (self.R.s + 105.0 * self.noise("border", 50.0, 2) + 42.0 * self.noise("border tongues", 17.0, 2)
             + 18.0 * self.noise("border fine", 6.0, 2))
        return smoothstep(-24.0, 26.0, e)

    # -- height ----------------------------------------------------------------------------------

    def ground(self):
        level, X, Z, s = self.level, self.X, self.Z, self.s
        inland = smoothstep(-2.0, 14.0, s)
        green = 2.4 * np.tanh(self.noise("rises", 78.0, 3) / 0.42) + 0.7
        dunes, self.crest = self.dunes()
        calm = np.minimum(smoothstep(*WEST_CALM, self.near(HQ_WEST)),
                          smoothstep(16.0, 75.0, np.minimum(self.near(HQ_EAST), self.near(VILLAGE) + 5.0)))
        east = smoothstep(-25.0, 35.0, self.R.s)
        relief = green * (1.0 - east) + dunes * east
        low = np.ones(X.shape)  # the rises keep away from the pools, the oasis, the salt flat and the watchtower
        for p, r0, r1 in [((x, z), 18.0, 60.0) for (x, z), *_ in POOLS] + [(OASIS, 20.0, 60.0), (SALT, 24.0, 64.0), (WATCHTOWER[1:3], 12.0, 45.0)]:
            low = np.minimum(low, smoothstep(r0, r1, self.near(p)))
        level.raise_grid(PLAIN + np.clip(relief, -1.0, None) * inland * (0.22 + 0.78 * calm) * (0.15 + 0.85 * low))
        lf.swells(level, seed=4402, amplitude=0.32)
        for x, z in KNOLLS:  # the bridge's ends
            k = 1.0 - smoothstep(7.0, 40.0, np.hypot(X - x, (Z - z) * 1.15))
            level.raise_grid(level.height + (BRIDGE_DECK - level.height) * k, "set")
        k = 1.0 - smoothstep(5.0, 27.0, self.near((374, 41)))  # the watchtower's rise
        level.raise_grid(1.9 * k * smoothstep(0.0, 10.0, s))

    def dunes(self):
        """(metres, crest 0..1): low transverse dunes, long on the windward side and short on the
        lee side, their crests wandering and breaking off, lower round the east HQ."""
        ux, uz = WIND
        u = self.PX * ux + self.PZ * uz + 17.0 * self.noise("dune bend", 70.0, 2) + 5.0 * self.noise("dune bend 2", 24.0, 2)
        p = np.mod(u / DUNE_LENGTH, 1.0)
        top = 0.7
        up, down = smoothstep(0.0, top, p), 1.0 - smoothstep(top, 1.0, p)
        crest = np.where(p < top, up, down)
        size = np.clip(0.55 + 1.1 * self.noise("dune size", 85.0, 2), 0.12, 1.0)
        r0, r1, low = DUNE_CALM
        size = size * (low + (1.0 - low) * smoothstep(r0, r1, self.near(HQ_EAST)))
        return DUNE_HEIGHT * crest * size * smoothstep(0.0, 24.0, self.s) - 0.35, crest * smoothstep(0.1, 0.5, size)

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
        far = smoothstep(*HOME_REACH, self.near(HQ_EAST))
        lo, hi = (a + (b - a) * far for a, b in zip(HOME_SAND, DESERT_SAND))
        m = np.clip(0.5 + 0.9 * self.noise("desert", 46.0, 3) + 0.35 * self.noise("desert fine", 9.0, 2), 0.0, 1.0)
        sand = lo + (hi - lo) * np.clip(0.95 * m + 0.6 * self.crest - 0.3, 0.0, 1.0)
        self.desert_paint(des, sand)
        # Wind ripples: low ridges across the wind in patches, the sand thinner in their troughs.
        ux, uz = WIND
        v = self.PX * ux + self.PZ * uz + 11.0 * self.noise("ripple bend", 44.0, 2) + 1.5 * self.noise("ripple bend 2", 11.0, 2)
        wave = np.sin(v * 2.0 * math.pi / RIPPLE_LENGTH)
        self.ripples = smoothstep(0.75, 1.0, des) * smoothstep(8.0, 24.0, self.R.s) * smoothstep(0.06, 0.3, self.noise("ripple patches", 30.0, 2) + 0.1 * self.crest) * smoothstep(2.0, 9.0, self.s)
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

    def damp(self):
        """The kit paints sand_wet, this level's salt, in the pools' rims: earth."""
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
        ramp = np.maximum(1.0 - smoothstep(5.0, 20.0, np.abs(self.Z - CROSS_MID[1])),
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
        level.paint_grid("path", SALT_FIRM * crust)

    def polygons(self, size):
        """1 on the borders of a warped Voronoi pattern of cells about `size` metres, 0 inside them."""
        x = (self.PX + 1.6 * self.noise("plates x", 6.0, 2)) / size
        z = (self.PZ + 1.6 * self.noise("plates z", 6.0, 2)) / size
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

    # -- the slopes ------------------------------------------------------------------------------------

    def rim(self):
        """The border: from the outline outwards the ground rises at RIM_TAN to a crest, with broken ground beyond it to
        the level's edge. The outline wanders, the face does not: its height is a function of the true distance to the
        outline, so it is nowhere flatter than RIM_TAN's lower end. Ribs and clefts only shift it along its own normal, and
        the first step alone is RIM_LEAST high. tests/valley_01.test.js holds it shut for slopes up to 1.4."""
        level = self.level
        e = -self.s
        # The noise along the face is read on a smoothed outline: on the wandering one the nearest point jumps close behind
        # every small bay, and the jump shows as a straight crack.
        even = sum(np.roll(self.loop, k, axis=0) for k in range(-13, 14)) / 27.0
        closed = np.vstack([even, even[:1]])
        F = lf._LineField(lf._Patch(level, *ORIGIN, ORIGIN[0] + SIZE[0], ORIGIN[1] + SIZE[1]), closed, 70.0, blur=False)

        def along(name, size, octaves=2):  # noise that is constant from foot to crest
            return lf.fbm(F.qx + SHIFT[0], F.qz + SHIFT[1], lf.Rand(2271, name).seed(), size, octaves)

        ribs = np.clip(0.5 + 1.4 * along("ribs", 7.0) + 0.7 * along("ribs fine", 3.0), 0.0, 1.6)
        gully = np.exp(-(self.R.s / 9.0) ** 2)
        start = 1.0 - np.minimum(smoothstep(45.0, 105.0, np.hypot(self.X - 25.0, self.Z - HQ_WEST[1])),
                                 smoothstep(45.0, 105.0, np.hypot(self.X - 435.0, self.Z - HQ_EAST[1])))
        shade = smoothstep(0.5, 0.85, np.maximum((147.0 - self.Z) / 122.0, (self.X - 230.0) / 205.0))
        # Clefts: the whole profile steps back there, which only makes it steeper.
        cleft = RIM_CLEFT * smoothstep(0.04, 0.4, along("clefts", 14.0)) * (1.0 - gully)
        e = e - cleft
        bare = smoothstep(-0.12, 0.16, along("bare", 34.0))  # 0 soft, 1 bare rock
        tan = RIM_TAN[0] + (RIM_TAN[1] - RIM_TAN[0]) * bare
        more = RIM_VARY * (0.5 + 0.5 * np.tanh((along("rim", 46.0) + 0.5 * along("rim 2", 17.0)) / 0.22))
        more = more * (1.0 - 0.5 * shade) * (1.0 - start) * (1.0 - gully)
        block, seam = self.blocks(3.2)
        top = RIM_LEAST + more + 1.3 * block * smoothstep(-0.25, 0.05, along("broken", 21.0))
        run = np.clip(e, 0.0, None)
        run = np.where(run < RIM_FOOT, run * run / (2.0 * RIM_FOOT), run - RIM_FOOT / 2.0)
        face = tan * (run + ribs * smoothstep(0.0, 3.0, e))
        width = (RIM_LEAST + more) / tan
        # A ridge, not a plateau: it drops again on its far side, which is what the players behind it look at.
        back = np.clip(e - width, 0.0, None)
        edge = RIDGE + 3.0 * self.noise("ridge", 9.0, 2)
        low = RIM_LEAST - RIDGE_DROP + 0.8 * self.noise("rim far", 30.0, 2)
        # Low along the whole of the level's edge: the page draws the edge's height on beyond it.
        brink = np.minimum(np.minimum(self.X - ORIGIN[0], ORIGIN[0] + SIZE[0] - self.X), np.minimum(self.Z - ORIGIN[1], ORIGIN[1] + SIZE[1] - self.Z))
        crest = top + (low - top) * np.maximum(smoothstep(edge, edge + 3.0, back), smoothstep(3.6, 0.6, brink))
        h = np.clip(0.5 + 0.5 * (crest - face) / RIM_CREST, 0.0, 1.0)  # the lower of the two, rounded off
        rise = crest * (1.0 - h) + face * h - RIM_CREST * h * (1.0 - h)
        dry = 1.0 - smoothstep(0.1, 0.6, self.in_bed)
        # Scree fans lie on the field in front of the face and lift it, so they make no way up.
        self.fan = smoothstep(0.08, 0.4, along("fans", 24.0)) * dry * (1.0 - gully)
        fan = FAN[0] * self.fan * smoothstep(FAN[1], 0.0, self.s + cleft)
        apron = RIM_APRON * smoothstep(13.0, 0.0, self.s) * dry
        level.raise_grid(apron + fan + np.where(e > 0.0, rise, 0.0))
        self.rim_e, self.rim_width, self.rim_start, self.rim_cleft = e, width, start, cleft
        self.rim_paint(e, width, bare, gully, shade, ribs, seam)

    def blocks(self, size):
        """Broken slabs about `size` metres across: (0..1 for every slab, 1 in the seams between them)."""
        x = (self.PX + 1.2 * self.noise("slabs x", 5.0, 2)) / size
        z = (self.PZ + 1.2 * self.noise("slabs z", 5.0, 2)) / size
        i, j = np.floor(x), np.floor(z)
        a, b, v = np.full(x.shape, 9.0), np.full(x.shape, 9.0), np.zeros(x.shape)
        for dj in (-1, 0, 1):
            for di in (-1, 0, 1):
                ci, cj = (i + di).astype(np.int64), (j + dj).astype(np.int64)
                d = np.hypot(x - ci - 0.5 - 0.42 * lf._lattice(ci, cj, 4473), z - cj - 0.5 - 0.42 * lf._lattice(ci, cj, 4474))
                v = np.where(d < a, 0.5 + 0.5 * lf._lattice(ci, cj, 4475), v)
                b = np.where(d < a, a, np.minimum(b, d))
                a = np.minimum(a, d)
        return np.clip(v, 0.0, 1.0), 1.0 - smoothstep(0.04, 0.16, b - a)

    def rim_paint(self, e, width, bare, gully, shade, ribs, seam):
        """Rock where the face is bare, earth in its runnels, scree at its foot; from the crest to the
        level's edge rock in slabs with bare earth in the seams, not the field's own grass or sand."""
        level = self.level
        n, fine = self.noise("rim paint", 13.0, 3), self.noise("rim fine", 3.5, 3)
        broad = self.noise("rim broad", 30.0, 2)
        up = e - width
        # Bare earth on the face and in patches round it, not as a seam along its edges.
        face = smoothstep(-1.0, 1.2, e + 2.0 * n + 1.2 * fine) * (1.0 - smoothstep(-1.5, 1.5, up + 4.0 * n + 1.6 * fine))
        loose = smoothstep(-7.0, 0.0, e) * (1.0 - smoothstep(0.0, 8.0, up)) * smoothstep(0.02, 0.24, broad + 0.6 * n)
        level.paint_grid("earth", np.maximum(0.8 * face, 0.75 * loose))
        # Rock on the ribs and in broad bare stretches; between them dry grass in the west, slid sand in the east.
        rock = smoothstep(0.35, 0.65, bare + 0.8 * n + 0.5 * fine + 0.2 * (ribs - 0.75)) * (1.0 - 0.6 * gully)
        soft = face * (1.0 - rock)
        level.paint_grid("grass_dry", 0.8 * soft * (1.0 - self.des) * smoothstep(-0.2, 0.15, fine - 0.5 * n))
        level.paint_grid("sand", 0.7 * soft * self.des * smoothstep(-0.2, 0.15, fine - 0.5 * n))
        level.paint_grid("rock", face * (0.08 + 0.84 * rock))
        # The faces in shade: bands of pale sand and dust, or they come out nearly black.
        self.light_face = face * shade * smoothstep(-0.3, 0.05, fine + 0.4 * n)
        self.soft_face = np.maximum(soft, self.light_face)
        # Scree.
        scree = self.fan * smoothstep(FAN[1], 3.0, -e + 2.5 * n) * (1.0 - smoothstep(0.0, 3.0, e))
        level.paint_grid("earth", 0.75 * scree)
        level.paint_grid("rock", 0.36 * scree * smoothstep(-0.1, 0.15, fine))
        over = smoothstep(-1.2, 0.3, up + 1.5 * fine)
        level.paint_grid("earth", 0.95 * over)
        level.paint_grid("rock", 0.92 * over * (1.0 - 0.85 * seam) * np.maximum(self.rim_start, smoothstep(-0.35, -0.05, broad + 0.5 * n)))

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
            return self.des[node(d["x"], d["z"])] > 0.35
        self.level.decals = [d for d in self.level.decals if not (d["kind"].startswith(("path_edge", "pebbles")) and dry(d))]

    # -- props ---------------------------------------------------------------------------------------------------

    def props(self):
        level = self.level
        for k, b in (("bay", HQ_WEST), ("massif", HQ_EAST)):
            level.base(k, *b, 12)
        self.landmarks()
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
        self.rim_stones()
        self.warm_stones()
        self.yard_stones()
        self.field_rows()
        level.props = [p for p in level.props if not (p["kind"].startswith(("bush_", "tuft_")) and level.sample_height(p["x"], p["z"]) < 0.25)]
        self.thin_pebbles()
        level.props = [p for p in level.props if p["blocks"] or self.worth(p["kind"], p["x"], p["z"], p["scale"])]
        for x, z, kind in LONE:
            tint = None if self.warm(x, z) < 0.4 else SCRUB_TINT if kind.startswith("bush") else DESERT_TINT
            self.put(kind, x, z, x + z, 0.7 if kind.startswith("bush") else 1.3, tint)
        level.detail_rule = self.detail_rule

    def put(self, kind, x, z, rot=0.0, scale=1.0, tint=None, lift=0.0):
        p = self.level.place(kind, x, z, rot % (2.0 * math.pi), scale, tint, lift=lift)
        assert p is not None, f"{kind} at ({x:.1f}, {z:.1f}) stands on a road"
        return p

    def landmarks(self):
        level = self.level
        for (kind, x, z, rot, scale, tint), a, b in ((WATCHTOWER, 6.0, 6.0), (WOODCUTTER, 5.0, 3.5), (FISHER, 5.0, 4.0)):
            lf._seat(level, x, z, rot, a, b)
            self.put(kind, x, z, rot, scale, tint)

    def rim_stones(self):
        """Large rocks on the crest and some at the foot, few and far between: the ground draws the rest of the rim."""
        level, r, loop = self.level, lf.Rand(2272, "rim stones"), self.loop
        out = np.roll(loop, -3, axis=0) - np.roll(loop, 3, axis=0)
        out = np.stack([-out[:, 1], out[:, 0]], axis=1) / np.maximum(np.hypot(out[:, 0], out[:, 1]), 1e-6)[:, None]

        def put(kinds, t, off, scale, clear, lift):
            k = int(round(t)) % len(loop)
            x, z = loop[k] + out[k] * off
            if level.inside(x, z) and lf._free(level, x, z, clear):
                level.place(r.choice(kinds), x, z, r.angle(), scale, DESERT_TINT if self.warm(x, z) > 0.4 else None, lift=lift)

        t = 6.0
        while t < len(loop) - 8.0:
            at = node(*loop[int(t)])
            first = self.rim_cleft[at] + self.rim_width[at]
            put(lf.COAST_ROCKS + ["rock_tor_c"], t, first + r.uniform(1.8, 3.2), r.uniform(0.45, 0.7), 1.0, -0.4)
            if r.random() < 0.4:
                put(lf.BOULDERS, t + r.uniform(3.0, 6.0), first + r.uniform(0.8, 2.5), r.uniform(1.2, 1.8), 0.5, -0.3)
            if r.random() < 0.4:
                put(lf.BOULDERS, t + r.uniform(-6.0, 6.0), r.uniform(-3.5, -0.5), r.uniform(1.1, 1.7), 0.8, 0.0)
            t += r.choice((r.uniform(14.0, 22.0), r.uniform(30.0, 55.0)))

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
        for _ in range(480):
            x, z = r.uniform(250.0, 440.0), r.uniform(20.0, 275.0)
            j, i = node(x, z)
            if self.des[j, i] < 0.6 or self.s[j, i] < 2.0 or n[j, i] < 0.12 or self.crest[j, i] > 0.6 or self.salt_q[j, i] < 1.15:
                continue
            for _ in range(r.int(1, 3)):
                lf._place(level, r.choice(lf.BUSHES), x + r.uniform(-3, 3), z + r.uniform(-3, 3), r.angle(), r.uniform(0.25, 0.6),
                          self.vary(r, SCRUB_TINT, 0.08), 1.2)

    def stony_ground(self):
        """Fields of small stones on the desert's hard ground, and dry bushes along the river's banks."""
        level, r = self.level, lf.Rand(4494, "stony")
        n = self.noise("stony", 26.0, 2)
        for _ in range(2300):
            x, z = r.uniform(245.0, 440.0), r.uniform(20.0, 275.0)
            j, i = node(x, z)
            if self.des[j, i] < 0.7 or self.s[j, i] < 2.0 or n[j, i] < 0.14 or self.crest[j, i] > 0.75 or self.salt_q[j, i] < 1.2 or self.oasis_rho[j, i] < 1.1:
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
        j, i = node(x, z)
        return max(float(self.des[j, i]), float(smoothstep(-34.0, -18.0, self.R.s[j, i])))

    def warm_stones(self):
        """The loose stones the kit leaves grey take the desert's colour there."""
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

    def worth(self, kind, x, z, scale):
        """False for the small props the ground paint tells well enough without (it shows gravel, silt and dry grass by
        itself), and for all of them on the rim. What blocks a unit or its sight is never asked."""
        family = kind.split("_")[0]
        if family not in KEEP:
            return True
        at = node(x, z)
        if self.rim_e[at] > -2.5 and (family != "boulder" or scale < 1.1):
            return False
        big, share = KEEP[family]
        return scale >= big or dice(z, x) < share

    def detail_rule(self, kind, x, z, scale, tint):
        """The small detail by rule, in this level's colours (dress), as far as it is worth its triangles."""
        dressed = self.dress(kind, x, z, scale, tint)
        return dressed if dressed and self.worth(dressed[0], x, z, dressed[1]) else None

    def dress(self, kind, x, z, scale, tint):
        """What fill_detail puts in the desert takes the desert's colours; the salt stays bare but
        for a few pebbles."""
        if kind.startswith(("bush_", "tuft_")) and self.level.sample_height(x, z) < 0.25:
            return None  # in the surf
        if kind.startswith("stone_") and dice(x, z) > 0.5:
            return None  # enough stones lie here already (props_view.js draws detail in full at every zoom)
        if kind.startswith("pebbles_") and self.salt_q[node(x, z)] > 1.0:
            u = dice(x, z)  # as thin_pebbles: few pebbles, some dry tufts instead
            if u > 0.45:
                return None
            if u > 0.12:
                kind, scale, tint = lf.TUFTS[int(u * 1000) % len(lf.TUFTS)], 1.1 * scale, (1.0, 1.0, 1.0)
        j, i = node(x, z)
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
        height = self.level.height
        gb = old = self.soft_faces(self.meadows(gb))
        flat = smoothstep(-2.5, 0.5, self.s)  # 0 on the slopes: the bed and the bands stay in the field
        in_bed = smoothstep(0.6, -0.6, self.bed_edge) * smoothstep(0.35, 0.6, height)
        slow, fast = gb[..., 5:7].sum(axis=2) / 255.0, gb[..., 2:4].sum(axis=2) / 255.0
        grassy = gb[..., 0:2].sum(axis=2) / 255.0
        ground = lf._box_blur(slow - fast, 5)
        firm = lf._box_blur((gb * speed).sum(axis=2) / np.maximum(255.0 - gb[..., 7], 1.0), 2)  # m/s: what the paint can be
        desert = smoothstep(0.55, 0.9, self.des) * (1.0 - smoothstep(0.25, 0.5, grassy)) * smoothstep(0.35, 0.8, height) * smoothstep(1.2, 1.5, self.salt_q)
        # Broad bands along the dunes: dark ochre where earth shows, pale sand on the crests, light gravel flats.
        ux, uz = WIND
        u, v = self.PX * ux + self.PZ * uz, -self.PX * uz + self.PZ * ux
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
        # The foot of the north and the east slopes lies in their shadow: sand there, not dark earth.
        foot = smoothstep(30.0, 8.0, self.s) * lf._box_blur(self.cast_shadow(), 6) * (1.0 - smoothstep(0.1, 0.5, shade))
        around = smoothstep(0.02, 0.35, lf._box_blur(shade, 14)) * (1.0 - smoothstep(0.1, 0.5, shade))
        tone = tone + 1.3 * shade * smoothstep(7.1, 6.3, lf._box_blur(firm, 4)) - 0.75 * around * (1.0 - foot) + 1.1 * foot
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
        bed_pale = bed_pale * smoothstep(44.0, 62.0, self.Z + 8.0 * self.noise("gully pale", 9.0, 2))  # in the north slope's shadow pale silt looks like water
        bed_gravel = smoothstep(6.6, 7.3, firm) * np.clip(0.8 + 0.8 * self.noise("bed gravel", 4.0, 3), 0.0, 1.0)  # too firm for silt
        crack = np.maximum(self.polygons(2.0), self.polygons(3.6))
        channel = smoothstep(3.2, 2.0, np.abs(side) + 2.2 * wobble)
        bed_delta = bed_delta + (np.where(firm > 6.4, -1.0, 1.0 - 2.0 * crack) - bed_delta) * channel
        bed_gravel = bed_gravel + (0.9 - 0.9 * crack - bed_gravel) * channel
        toe = smoothstep(-2.4, -0.9, self.bed_edge + 1.6 * wobble) * smoothstep(1.8, 0.4, self.bed_edge + 1.6 * wobble)
        bed_delta, bed_gravel = bed_delta - 1.9 * toe, bed_gravel * (1.0 - toe)
        wide = smoothstep(2.2, -0.6, self.bed_edge + 2.6 * wobble + 1.2 * self.noise("bed fray", 2.6, 2)) * smoothstep(0.35, 0.6, height) * flat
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

    def cast_shadow(self):
        """1 where the ground itself stands between a spot and the sun, up to 40 m away."""
        h, (sx, sy, sz) = self.level.height, self.level.sun
        flat, out = math.hypot(sx, sz), np.zeros(self.X.shape)
        jj, ii = np.indices(h.shape)
        for k in range(1, 41):
            j = np.clip(np.rint(jj + k * sz / flat / HEIGHT_CELL).astype(int), 0, h.shape[0] - 1)
            i = np.clip(np.rint(ii + k * sx / flat / HEIGHT_CELL).astype(int), 0, h.shape[1] - 1)
            out = np.maximum(out, h[j, i] > h + k * sy / flat + 0.1)
        return out

    def soft_faces(self, gb):
        """erode() lays rock on every steep face: in the soft stretches of the slopes (rim_paint) dry grass and earth
        take its place in the west, sand and earth in the east. Nobody drives there, so the speed does not matter."""
        out = gb.astype(np.int64)
        k = np.floor(out[..., 7] * smoothstep(0.2, 0.55, self.soft_face)).astype(np.int64)
        light = np.clip(self.light_face * 1.4, 0.0, 1.0)
        warm = (k * np.maximum(self.des, light)).astype(np.int64)
        half = (k - warm) // 2
        out[..., 7] -= k
        out[..., 5] += warm
        out[..., 1] += half
        out[..., 2] += k - warm - half
        return out.astype(np.uint8)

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
              f"{float(self.share(5)[(self.des > 0.95) & (self.s > 10)].mean()):.2f}")


ROAD_PATH = 100  # more path than this is a road to tools/scrap_layout.mjs, which lays no scrap there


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
    room = np.where(gravel > 1.0, 255, np.maximum(ROAD_PATH - p, 0) // 3)  # only the yards may look like a road
    k = np.where(m, np.minimum(np.floor(k).astype(np.int64), room), 0)  # path in front, earth and sand hidden behind each other
    k0 = k
    e, p, slow = e - 4 * k, p + 3 * k, slow + k
    d0 = (slow - e - p) / total
    want = np.where(m, d0 + (np.where(m, delta, 0.0) - d0) * np.maximum(1.0 - gravel, 0.0), d0)
    x = (want - d0) / np.maximum(5.0 / 3.0 + 3.0 * want, 0.5)  # the share of path that leaves this much more sand than earth
    k = np.clip(np.floor((x * total - p) / 3.0 + 0.5).astype(np.int64), 0, e // 7)
    k = np.where(want > d0, np.minimum(k, np.maximum(room - k0, 0)), 0)
    e, p, slow = e - 4 * k, p + 3 * k, slow + k
    x = np.maximum(d0 - want, 0.0) / np.maximum(1.0 - 3.0 * want, 0.35) * smoothstep(0.15, 0.3, e / total)  # no earth to show: no change
    share = np.clip(np.floor(x * total + 0.5).astype(np.int64), 0, slow // 2)  # sand hidden behind as much sand_wet
    wet = np.floor(np.clip(pale, 0.0, 1.0) * slow + 0.5).astype(np.int64)
    wet = np.where(pale > 0.5, np.minimum(wet, slow - share), np.maximum(wet, share))
    new = np.stack([np.zeros_like(g), g, e, p, out[..., 4], slow - wet, wet, out[..., 7]], axis=2)
    return np.where(m[..., None], new, out).astype(np.uint8)


def node(x, z):
    """(row, column) of the height node nearest to (x, z)."""
    return (min(max(int(round((z - ORIGIN[1]) / HEIGHT_CELL)), 0), int(SIZE[1] / HEIGHT_CELL)),
            min(max(int(round((x - ORIGIN[0]) / HEIGHT_CELL)), 0), int(SIZE[0] / HEIGHT_CELL)))


def dice(x, z):
    """0..1, the same for the same spot."""
    return ((int(round(x * 100)) * 73856093) ^ (int(round(z * 100)) * 19349663)) % 1009 / 1009.0


def thread_line(t):
    """Metres the low-water channel lies east of the bed's middle, t metres along it."""
    return 6.5 * lf.fbm1(t, 4433, 26.0) / 0.4
