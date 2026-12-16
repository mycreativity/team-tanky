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
    Mud pools           (168, 92), (206, 226), (140, 222): shallow standing water in mud
    Oasis               (392, 92): a pond in a hollow with a green rim
    Salt flat           (384, 236): a pale level pan
    Lighthouse, pier    (70, 150), (62, 206)
    Watchtower, wreck   (412, 60), (450, 262)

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
    wreck, lighthouse       &view=450,258,130 and &view=74,152,130
"""

import math

import numpy as np

from kit import landforms as lf
from level_lib import HEIGHT_CELL, smoothstep
from island_lib import closed_spline, curvy, land_mask, section, signed_distance, wander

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
    ("beach", (60, 186), (84, 268)),  # the pier's beach
    ("slope", (72, 258), (186, 278)),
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
    "north east": [(292, 74), (304, 76), (330, 73), (362, 63), (392, 66), (417, 80), (431, 106), (432, 140), HQ_EAST],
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
    "watchtower": [(403, 65), (408, 66), (412, 67)],
    "wreck": [(427, 238), (438, 246), (446, 252)],
    "oasis": [(428, 98), (418, 100), (408, 99)],
}

# -- water and the flats -------------------------------------------------------------------------
POOLS = [((168.0, 92.0), 0.1, 0.56, 4522), ((206.0, 226.0), -0.15, 0.62, 4523), ((140.0, 224.0), 0.5, 0.4, 4524)]
POOL_GROUND, POOL_REACH = 0.75, (14.0, 34.0)  # as on island_03: the low is sunk from here
POOL_LOW, POOL_FLOOR = 0.2, 0.02
OASIS = (392.0, 92.0)
OASIS_POND = (12.0, 8.5)  # half axes
OASIS_BED = -0.9
SALT = (384.0, 236.0)
SALT_AXES = (37.0, 17.0)
SALT_HEIGHT = 1.7

# -- the desert -----------------------------------------------------------------------------------
WIND = (-0.62, 0.78)  # the way the wind blows: the dunes' steep side faces away from the sun
DUNE_LENGTH, DUNE_HEIGHT = 50.0, 2.7
DUNE_CALM = (45.0, 120.0, 0.45)  # metres from the east HQ, and the share of their height nearer by
RIPPLE_LENGTH, RIPPLE_HEIGHT = 4.6, 0.075
DESERT_SAND = (0.36, 0.8)  # the share of sand in the hollows and on the crests; the rest is earth

OPENING_VIEW = (280.0, 116.0, 150.0)


def build(level):
    w = World(level)
    w.ground()
    w.paint()
    w.coast()
    w.river()
    w.pools()
    w.oasis()
    w.salt()
    w.village_ground()
    w.bridge()
    w.roads()
    w.wash()
    w.props()
    level.view = OPENING_VIEW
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
        e = self.R.s + 46.0 * self.noise("border", 62.0, 3) + 16.0 * self.noise("border fine", 11.0, 2)
        return smoothstep(-14.0, 30.0, e)

    # -- height ----------------------------------------------------------------------------------

    def ground(self):
        level, X, Z, s = self.level, self.X, self.Z, self.s
        inland = smoothstep(10.0, 45.0, s)
        green = 2.5 * np.tanh(self.noise("rises", 78.0, 3) / 0.42) + 0.7
        dunes, self.crest = self.dunes()
        calm = smoothstep(16.0, 75.0, np.minimum(self.near(HQ_WEST), self.near(HQ_EAST)))
        relief = green * (1.0 - self.des) + dunes * self.des
        level.raise_grid(PLAIN + np.clip(relief, -1.0, None) * inland * (0.22 + 0.78 * calm))
        lf.swells(level, seed=4402, amplitude=0.32)
        for x, z in KNOLLS:  # the bridge's ends
            k = 1.0 - smoothstep(7.0, 40.0, np.hypot(X - x, (Z - z) * 1.15))
            level.raise_grid(level.height + (BRIDGE_DECK - level.height) * k, "set")
        k = 1.0 - smoothstep(5.0, 42.0, self.near((412, 58)))  # the watchtower's rise
        level.raise_grid(2.2 * k)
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
        return DUNE_HEIGHT * crest * size - 0.35, crest * smoothstep(0.1, 0.5, size)

    # -- the paint of both halves --------------------------------------------------------------------

    def paint(self):
        level, des = self.level, self.des
        lf.earth_patches(level, seed=4403, cover=0.09, dry=0.2)
        # The grass dries out towards the riverbed.
        n = self.noise("drying", 20.0, 3)
        dry = smoothstep(-80.0, -5.0, self.R.s + 60.0 * n)
        level.paint_grid("grass_dry", 0.75 * dry)
        level.paint_grid("earth", 0.5 * smoothstep(-30.0, 5.0, self.R.s + 45.0 * self.noise("drying 2", 9.0, 3)))
        # The desert: sand on the crests, earth in the hollows, broad patches of both.
        lo, hi = DESERT_SAND
        m = np.clip(0.5 + 0.9 * self.noise("desert", 46.0, 3) + 0.35 * self.noise("desert fine", 9.0, 2), 0.0, 1.0)
        sand = lo + (hi - lo) * np.clip(0.55 * m + 0.6 * self.crest - 0.08, 0.0, 1.0)
        self.desert_paint(des, sand)
        # Wind ripples: low ridges across the wind in patches, the sand thinner in their troughs.
        ux, uz = WIND
        v = self.X * ux + self.Z * uz + 4.5 * self.noise("ripple bend", 26.0, 2) + 1.2 * self.noise("ripple bend 2", 8.0, 2)
        wave = np.sin(v * 2.0 * math.pi / RIPPLE_LENGTH)
        self.ripples = des * smoothstep(-0.1, 0.2, self.noise("ripple patches", 34.0, 2)) * smoothstep(8.0, 22.0, self.s)
        self.wave = wave
        level.raise_grid(RIPPLE_HEIGHT * wave * self.ripples)
        level.paint_grid("sand", 0.3 * self.ripples * smoothstep(0.0, 0.9, wave))
        level.paint_grid("earth", 0.22 * self.ripples * smoothstep(0.1, 0.9, -wave))

    def desert_paint(self, a, sand):
        g = np.zeros_like(self.level.ground)
        g[..., 5] = sand
        g[..., 2] = 1.0 - sand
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
        edge = d + 1.1 * self.noise("bank edge", 7.0, 2) * (1.0 - at_bridge)
        rise = smoothstep(0.0, 1.0, (edge - half) / bank)
        h = level.height
        bars = 0.2 * self.noise("bars", 9.0, 3)
        thread = 4.2 * lf.fbm1(F.t, 4433, 30.0) / 0.4
        channel = 1.0 - smoothstep(1.2, 3.8, np.abs(s - thread) + 0.8 * self.noise("thread", 5.0, 2))
        bed = floor + bars - 0.3 * channel
        bed = np.maximum(bed, RIVER_DRY)
        inland = np.where(h > bed, bed + (h - bed) * rise, h)
        level.raise_grid(np.where(d < half + bank + 6.0, inland, np.nan), "set")
        in_bed = 1.0 - smoothstep(half - 1.5, half + 1.5, edge)
        on_bank = (1.0 - smoothstep(half + 0.6 * bank, half + bank + 2.5, edge)) * (1.0 - in_bed)
        land = smoothstep(0.3, 0.7, h)
        self.in_bed = in_bed * land
        n = self.noise("bed", 6.0, 3)
        level.paint_grid("earth", 0.75 * on_bank * land)
        level.paint_grid("grass_dry", 0.35 * on_bank * land * smoothstep(0.0, 0.3, self.noise("bank grass", 5.0, 2)))
        level.paint_grid("sand", 0.85 * self.in_bed)
        level.paint_grid("earth", 0.6 * self.in_bed * smoothstep(-0.05, 0.3, n))
        level.paint_grid("rock", 0.4 * self.in_bed * smoothstep(0.12, 0.34, self.noise("gravel", 4.0, 3)))
        level.paint_grid("earth", 0.75 * self.in_bed * channel)
        level.paint_grid("mud", 0.2 * self.in_bed * channel * smoothstep(0.0, 0.3, n))

    # -- pools, oasis, salt ---------------------------------------------------------------------------------

    def pools(self):
        """As island_03's: the ground sunk gently, a muddy low in it, its floor just under the
        water level of 0.3 m and never below POOL_FLOOR."""
        level = self.level
        for (x, z), rot, sc, seed in POOLS:
            d = self.near((x, z))
            r0, r1 = POOL_REACH[0] * sc / 0.55, POOL_REACH[1] * sc / 0.55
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
        q = np.hypot((self.X - x) / a, (self.Z - z) / b) * (1.0 + 0.35 * n)
        h = level.height
        far = smoothstep(1.5, 4.0, q)
        rim = 1.0 + 0.25 * self.noise("oasis rim", 8.0, 2)
        ground = rim + (h - rim) * far
        pond = OASIS_BED + (ground - OASIS_BED) * smoothstep(0.35, 1.35, q)
        level.raise_grid(np.where(q < 4.0, pond, np.nan), "set")
        self.oasis_rho = q / 2.6
        edge = q + 0.9 * self.noise("oasis edge", 7.0, 3)
        level.paint_grid("grass_dry", 0.85 * (1.0 - smoothstep(2.2, 3.3, edge)))
        level.paint_grid("grass", 0.95 * (1.0 - smoothstep(1.75, 2.5, edge)))
        level.paint_grid("earth", 0.5 * (1.0 - smoothstep(1.05, 1.35, edge)))
        level.paint_grid("sand_wet", 0.8 * (1.0 - smoothstep(0.95, 1.12, q)))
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
        level.paint_grid("sand", 1.0 - smoothstep(0.85, 1.1, edge))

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

    # -- props ---------------------------------------------------------------------------------------------------

    def props(self):
        level = self.level
        for k, b in (("bay", HQ_WEST), ("massif", HQ_EAST)):
            level.base(k, *b, 12)

    def check(self):
        print(f"{NAME}: the bridge's deck at {self.deck:.2f} m; the desert's mean sand share "
              f"{float(self.share(5)[(self.des > 0.95) & (self.s > 30)].mean()):.2f}")


def chaikin(points, rounds=4):
    """The map script's corner cutting on a closed line, so the coast is the approved one."""
    p = np.asarray(points, dtype=np.float64)
    for _ in range(rounds):
        q = np.roll(p, -1, axis=0)
        p = np.stack([0.75 * p + 0.25 * q, 0.25 * p + 0.75 * q], axis=1).reshape(-1, 2)
    return p[::4]
