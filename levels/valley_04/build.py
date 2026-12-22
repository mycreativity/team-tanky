"""valley_03: a small valley with a shot-up village on a dry riverbed, green against desert (issue #357). The frame is
valley_02's (its script was the start): 210 x 252 m from (0, 0), the same rock rim, HQs and pads, camera and zoom. The
riverbed, the adobe village and the desert are valley_01's ideas, written anew for this size.

North is -z. The south half is grassland, the north half desert; the riverbed between them runs from the west rim to the
east rim, about 1.3 m deep, and can be driven through everywhere. Three ways cross it: the main road through the village,
which bends round the houses, and a wide worn ford on either side.

How it stays fair (half-turn symmetry about the centre (105, 126)), and still has two different halves:

    Heights     averaged with their half-turned copy, the last time after the kit's wear pass (wear()); the riverbed's own
                formulas are odd about the centre
    Blocking    every house, rock and tree stands with its half-turned twin of the same size: a house or a rock has the same
                kind, a pine has a palm of the same scale (to the sim both are trees by one rule: the radius, cover, felling
                and what is left standing hang on the scale alone; src/world/level.js isTreeKind)
    Speed       roads 9 m/s, the bed's loose silt 6, all other ground 7, whatever it looks like. The whole field is painted as
                grassland; dress(), the last step of the export, gives every texel of the north the bytes of its twin in the
                south and then repaints the desert, the bed and the village's worn ground without changing the sum of the
                speeds (navgrid.js: path 9, earth 8, grass 7, sand 5 m/s). So a route and its twin take as long (within 1 %:
                the path finder counts a point on the border of two cells always to the same one)

What it draws is kept within valley_02's budget (the owner's rule of 22 December 2026: fast on phones first): few kinds of
props, the ones that block each with a middle and a far model, a handful of loose ones in the village, and no texture or
shader step of its own; the halves differ by the ground's own layers and this level's flat colours for them (GROUND_COLORS).

Build: python3 tools/blender/build_level.py -- valley_03 (or through Blender, see build_level.py).
base_sites.json is set by hand (the HQ spots, the same as level.json's bases); there is no scrap.json.

Where things are (x, z); each has its twin at (210 - x, 252 - z):

    HQ south, north     (105, 201) and (105, 51)
    The riverbed        z = 126 + 9 sin(2 pi (x - 105) / 140), its bed about 16 m wide in the village and 22 m at the fords
    Fords               (55, 119) and (155, 133)
    Houses, south bank  adobe_a (79, 138) and (80.5, 159.5), adobe_b (99.5, 148), ruin (120, 154.5): the main road runs between them
    Rocks               (29, 145) and (184, 151), grey; their twins ochre: one behind either bank, out by the rim
    Trees               pines at (46, 176.5), (164.5, 176) and in pairs by the rim, (14, 171) and (195, 171); their twins palms
    Kept open           both fords and the bed beside them out to the rim: room for targets later
"""

import math

import numpy as np

from kit import landforms as lf
from level_lib import HEIGHT_CELL, smoothstep
from island_lib import land_mask, signed_distance, wander

SIZE = (210, 252)  # even, and x 105 odd: see valley_02
ORIGIN = (0, 0)
NAME = "valley_04"
FIELD = (ORIGIN[0], ORIGIN[0] + SIZE[0], ORIGIN[1], ORIGIN[1] + SIZE[1])  # level.json "field": the rim's outer line
CENTRE = (ORIGIN[0] + SIZE[0] / 2.0, ORIGIN[1] + SIZE[1] / 2.0)
ZOOM = (50, 270)  # level.json "zoom": metres of view width, closest and widest

PLAIN = 3.1  # metres above the water level
HQ_SOUTH, HQ_NORTH = (105.0, 201.0), (105.0, 51.0)  # side 0 (bay), side 1 (massif)
PAD = (30.0, 22.0, 12.0)  # half width (x), half depth (z) of the flat pad round each HQ, metres over which it blends out
YARD = (22.0, 15.0)  # half axes of the packed ground round an HQ

# -- the rim (valley_02's) ------------------------------------------------------------------------------------
RIM_WIDTH = (4.2, 5.4)  # metres from the foot to the level's edge, wandering
RIM_CORNER = 15.0  # metres: the field's corners are round
RIM_RUN = (1.5, 1.9)  # metres from foot to crest
RIM_LEAST = 5.8  # metres of rise, nowhere less
RIM_FLAT = (12, 10)  # metres along the edge over which the top takes the highest foot, and over which that is smoothed
RIM_APRON = 1.2  # metres the field rises to the foot, over its last 13 m

# -- the riverbed ----------------------------------------------------------------------------------------------
RIVER_SWING, RIVER_WAVE = 9.0, 140.0  # metres its middle line swings either way, and the length of one swing
RIVER_FLOOR = 1.75  # metres: the bed's height (water shows below 0.3)
RIVER_HALF = 7.6  # metres: half the bed's width in the village
RIVER_BANK = 6.0  # a bank is this many times as long as it is high: the sun stands low in the north-east, and a north bank
#                   steeper than about 1 in 3 gets no light of its own and looks burnt
FORD_AT = 50.0  # metres west and east of the middle line x = 105: just out of reach of a Lynx (48 m) at the village's crossing, and
#                where a bot's flanking strike goes (bot.js FLANK_OFF: 0.33 x 150 m)
FORD_HALF, FORD_BANK = 11.0, 8.4  # half the bed's width and the banks' length over their height at a ford
FORD_REACH = (11.0, 24.0)  # metres along the river: full ford inside the first, none beyond the second
MOUTH = (15.0, 1.5, 3.4)  # the bed's ends at the rim: metres over which it rises and narrows, metres it rises, half its width

# -- shelter on the flanks (#388): the south bank's two places, each with its half-turned twin. A ridge of broken rock between the river and a
# -- dip in the bank, with a landmark at its village end; open towards its own base --
RIDGES = [  # blocks of rock from west to east: the top edge on the river's side, from (x, z) to (x, z), and its height at either end
    [((26.7, 150.8), (33.2, 143.8), 3.1, 6.1), ((32.3, 144.4), (38.9, 139.7), 5.6, 6.4), ((37.6, 140.1), (47.9, 139.1), 5.8, 6.8),
     ((45.1, 138.9), (51.4, 138.7), 6.3, 5.8)],
    [((156.4, 148.2), (161.7, 143.0), 4.9, 6.2), ((161.4, 143.2), (165.6, 139.3), 5.6, 6.3), ((166.2, 139.6), (173.6, 139.3), 6.8, 5.7),
     ((173.1, 139.5), (180.6, 139.5), 6.6, 5.6), ((179.3, 138.4), (187.0, 140.9), 6.1, 2.8)],
]
RIDGE_LEAST = 5.6  # metres: no lower between its ends, so that nobody shoots over it from the dip: 3.65 over the floor, and a Viper's muzzle is at 3.5
RIDGE_BACK = 1.8  # metres: how deep a block's top is, and how much it falls per metre from the river's edge back
RIDGE_DIP = 0.12
RIDGE_FACE = (1.5, 1.0, 1.7)  # metres it falls per metre: towards the river, towards the dip, at its two ends (where the next block starts)
DIPS = [  # the middle line with half its width
    [(29.0, 153.2, 2.4), (34.5, 152.6, 5.0), (41.0, 152.0, 6.4), (48.0, 151.8, 6.0)],
    [(184.0, 149.4, 2.4), (178.5, 149.6, 5.0), (171.0, 150.4, 6.4), (164.0, 151.0, 6.0)],
]
DIP_FLOOR, DIP_BANK = 1.95, 0.24  # metres above the water level; metres its sides rise per metre
TRACKS = [  # where vehicles come in: round the outer end from the river, and past the landmark from the ford road
    [(22.5, 131.0), (20.5, 140.0), (24.0, 149.5), (31.0, 153.5), (38.5, 152.5)], [(66.0, 160.5), (59.0, 161.5), (51.0, 160.0), (44.5, 155.5), (38.5, 152.5)],
    [(189.0, 126.5), (191.5, 136.0), (188.0, 146.0), (181.0, 150.5), (173.0, 151.0)], [(146.0, 160.5), (152.5, 162.5), (161.0, 161.5), (167.5, 157.0), (173.0, 151.0)],
]
SCREE = 1.5  # metres: how wide the strip of pale stones lies at a ridge's foot, on the dip's side
BAR = [(59.0, 117.6), (68.0, 114.8), (76.0, 116.6), (84.0, 121.4), (91.0, 125.8), (98.0, 129.8)]  # the crest of the sandbank in the bed, from the west ford
#                                                                      on along the flow; its twin starts at the east ford
BAR_TOP = [(0.0, 1.8), (0.22, 3.4), (0.36, 3.45), (0.62, 2.9), (1.0, 1.8)]  # its height along its length, as a share of it: a head by the ford, a long tail
BAR_FACE = 0.28  # metres it falls per metre: the sun stands at 0.44, and what comes near that lies in its own shade, a dark stain in the bake

# -- roads: the south half's, each to the river's middle line, where it goes on as the half-turned twin of another ------
ROAD_WIDTH, FORD_ROAD_WIDTH = 4.2, 3.4
MAIN = [(105, 214), (105, 198), (104.5, 184), (99, 171), (91, 159), (90, 147), (96, 135.5), (105, 126)]
WEST = [(105, 189), (92, 180.5), (77, 168.5), (66, 155), (58, 139.5), (55, 119)]
EAST = [(105, 189), (119, 180.5), (135, 171), (147, 158.5), (152.5, 146), (155, 133)]

# -- the village: the south bank's half, its half-turned twin on the north bank. Four houses round an open square that the main
# -- road runs through, 12 to 14 m from wall to wall: room for a fight of three or four tanks between them --
HOUSES = [  # kind, x, z, degrees (0: the door to the south)
    ("house_adobe_a", 79.0, 138.0, 10.0), ("house_adobe_a", 80.5, 159.5, -57.0), ("house_adobe_b", 99.5, 148.0, -20.0), ("house_adobe_ruin", 120.0, 154.5, 24.0),
]
YARDS = [(80.2, 144.4, 5.0, 2.6, 10.0), (76.1, 162.3, 4.2, 1.8, -57.0), (97.2, 154.3, 4.6, 2.6, -20.0), (122.7, 160.6, 5.0, 2.6, 24.0)]  # swept ground at the doors: x, z, half length, half depth, degrees
FOOTPATHS = [[(80.5, 146.5), (78.0, 152.0), (74.7, 159.0)], [(100.5, 156.0), (109.0, 159.2), (118.5, 160.0)]]  # from door to door
BORDERS = [[(70.0, 139.5), (72.2, 152.0)], [(72.2, 152.0), (85.0, 149.7)], [(109.7, 143.2), (113.8, 152.2)], [(114.0, 168.0), (130.0, 160.9)]]  # of the plots: low footings of stone, straight
FIELDS = [(66.5, 146.5, 3.6, 6.5, 10.0), (108.0, 168.0, 6.0, 4.0, 24.0)]  # dry grass with straight sides, as YARDS

# -- loose things, at the foot of walls: they block nothing, give no cover and hide nobody, so the bushes need no twin --
RUBBLE = [("rubble_a", 126.5, 157.1, 40.0, 1.0), ("scrap_car", 113.5, 156.5, 100.0, 1.0)]  # kind, x, z, degrees, scale
BUSHES = [("bush_b", 104.7, 145.0, 0.0, 1.05), ("bush_b", 74.0, 151.0, 130.0, 0.85)]
ADOBE = (1.7, 1.25, 0.8)  # the rubble's stone, tinted to the walls it fell from

# -- rocks and trees: the south half's; each has its half-turned twin. The trees stand where a phone draws them only when it shows them: out
# -- of the lists of a view of the village (90 or 110 m wide), and of each three one whole in the opening view and a pair by the rim, out of it --
# kind, x, z, rot, scale: at the ridges' village end, on the height of the bank
LANDMARKS = [("rock_tor_c", 54.0, 149.7, 2.05, 0.85), ("house_adobe_ruin", 157.6, 152.8, 1.5, 1.0)]
LANDMARK_BASE = (5.0, 0.4)  # metres round it that lie as high as the plain, and metres the ground falls per metre beyond
TREES = [  # pines, their twins palms: x, z, scale of both
    (46.0, 176.5, 0.88), (16.5, 175.0, 1.0), (12.0, 168.0, 0.9), (164.5, 176.0, 0.86), (193.5, 174.0, 1.02), (197.5, 167.5, 0.92),
]
PINE, PALM = "pine_tall_b", "palm_a"  # one kind of each: every kind more is two or more draw calls

OPENING_VIEW = (105.0, 126.0, 200.0)

# -- the look -----------------------------------------------------------------------------------------------------
GROUND_COLORS = {"sand": "#dcb06a", "sand_wet": "#e6ca94", "rock": "#a8997f"}
GROUND_CONTRAST = {"sand_wet": 0.16, "rock": 0.7}  # sand_wet's texture is long straight strokes: only a hint of them on the silt
RIM_SAND = 150  # of 255: the rock left in the rim on the desert's side (over 127 stops every unit)
CRAG_ROCK = 134  # the least of it in the ridges, under grass, sand and in the cracks
SAND = 0.571  # mix(): the light at which ground of 7 m/s looks like pure sand
DUNE = 17.0  # metres from crest to crest of the painted dunes
WIND = (-0.62, 0.78)  # the way the wind blows over the desert: the ripples lie across it
SPEED = np.array([7, 7, 8, 9, 0, 5, 5, 0])  # m/s of the ground's channels (navgrid.js); mud and rock stay as they are
OCHRE = (1.75, 1.2, 0.68)  # the desert's rocks


def build(level):
    w = World(level)
    w.ground()
    w.river()
    w.shelter()
    w.paint()
    w.bed_paint()
    w.village_ground()
    w.roads()
    w.rim()
    w.crags()
    w.symmetric()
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


def twin(x, z):
    """The half-turned spot of (x, z) about the centre."""
    return 2.0 * CENTRE[0] - x, 2.0 * CENTRE[1] - z


def turned(a):
    """A grid seen from its half-turned twin: the node (j, i) and (nz - 1 - j, nx - 1 - i) are twins."""
    return a[::-1, ::-1]


def even(a):
    return (a + turned(a)) / 2.0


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


def river_z(x):
    return CENTRE[1] + RIVER_SWING * np.sin(2.0 * math.pi * (x - CENTRE[0]) / RIVER_WAVE)


class World:
    def __init__(self, level):
        self.level = level
        self.X, self.Z = level.grid_xz()
        self.loop = self.outline()
        self.s = signed_distance(level, land_mask(level, self.loop))  # metres inside the field's edge, negative on the slopes
        lean = RIVER_SWING * 2.0 * math.pi / RIVER_WAVE * np.cos(2.0 * math.pi * (self.X - CENTRE[0]) / RIVER_WAVE)
        self.across = (self.Z - river_z(self.X)) / np.sqrt(1.0 + lean * lean)  # metres south of the river's middle line; its twin's is the negative
        self.south = self.across > 0.0

    @staticmethod
    def outline():
        """The foot of the rim, a point a metre, the field on the left: valley_02's round-cornered rectangle RIM_WIDTH inside
        the level's edge, wandering, averaged with its own half-turned twin (the point half a loop on)."""
        (x0, z0), (w, d), c, m = ORIGIN, SIZE, RIM_CORNER, sum(RIM_WIDTH) / 2.0
        x0, z0, x1, z1 = x0 + m, z0 + m, x0 + w - m, z0 + d - m
        turn = np.linspace(0.0, math.pi / 2.0, 25)
        ring = np.vstack([np.stack([x + c * np.cos(turn * -1.0 + a), z + c * np.sin(turn * -1.0 + a)], axis=1) for x, z, a in
                          ((x0 + c, z1 - c, math.pi), (x1 - c, z1 - c, math.pi / 2.0), (x1 - c, z0 + c, 0.0), (x0 + c, z0 + c, -math.pi / 2.0))])
        ring = np.vstack([ring, ring[:1]])
        t = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(ring, axis=0).T))])
        n = int(t[-1]) // 2 * 2  # even: point i and point i + n / 2 are twins
        at = np.linspace(0.0, t[-1], n, endpoint=False)
        loop = np.stack([np.interp(at, t, ring[:, 0]), np.interp(at, t, ring[:, 1])], axis=1)
        half = (RIM_WIDTH[1] - RIM_WIDTH[0]) / 2.0
        loop = wander(loop, seed=3570, slow=1.1 * half, fast=1.1 * half, slow_size=30.0, fast_size=7.0)
        loop = (loop + 2.0 * np.array(CENTRE) - np.roll(loop, -n // 2, axis=0)) / 2.0
        lo, hi = np.array(ORIGIN) + RIM_WIDTH[0], np.array(ORIGIN) + np.array(SIZE) - RIM_WIDTH[0]
        return np.clip(loop, lo, hi)

    def near(self, p):
        return np.hypot(self.X - p[0], self.Z - p[1])

    def to_line(self, points):
        """Metres to the nearest of the straight stretches from point to point."""
        out = np.full(self.X.shape, np.inf)
        for (x0, z0), (x1, z1) in zip(points, points[1:]):
            dx, dz = x1 - x0, z1 - z0
            t = np.clip(((self.X - x0) * dx + (self.Z - z0) * dz) / (dx * dx + dz * dz), 0.0, 1.0)
            out = np.minimum(out, np.hypot(self.X - x0 - t * dx, self.Z - z0 - t * dz))
        return out

    def noise(self, name, size, octaves=3):
        return lf.fbm(self.X, self.Z, lf.Rand(3571, name).seed(), size, octaves)

    def pad(self, hq):
        """1 on the flat pad round `hq`, 0 from PAD[2] metres beyond it."""
        a, b, blend = PAD
        out = np.hypot(np.maximum(np.abs(self.X - hq[0]) - a, 0.0), np.maximum(np.abs(self.Z - hq[1]) - b, 0.0))
        return 1.0 - smoothstep(0.0, blend, out)

    def symmetric(self):
        """The heights averaged with their half-turned copy. The paint and the paths' direction are the south's and, turned, the
        north's (dress() does the same with the final bytes)."""
        level = self.level
        level.height[...] = even(level.height)
        level.path_dir = np.where(self.south[..., None], level.path_dir, turned(level.path_dir))
        level.no_props = level.no_props | turned(level.no_props)

    def wear(self):
        """The kit's wear pass (Level.erode), here instead of after build(), so that the heights can be averaged once more behind it:
        a route and its twin climb exactly as much. The dry grass it leaves on the banks' tops goes back to earth: there it would be a
        scatter of small yellow spots."""
        self.level.erode()
        self.level.height[...] = even(self.level.height)
        self.level.erode = lambda: None
        g = self.level.ground
        spots = 0.9 * g[..., 1] * smoothstep(1.9, 1.3, self.edge / self.bank)
        g[..., 1] -= spots
        g[..., 2] += spots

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
        level.height[...] = even(level.height)

    def river(self):
        """The dry bed: h = floor + (ground - floor) * rise, over wandering banks. Every term is the same half-turned."""
        level = self.level
        off = np.abs(self.X - CENTRE[0])
        self.ford = 1.0 - smoothstep(*FORD_REACH, np.abs(off - FORD_AT))
        half = RIVER_HALF + (FORD_HALF - RIVER_HALF) * self.ford - 1.0 * smoothstep(78.0, 98.0, off)
        frays = (1.0 - 0.5 * self.ford) * even(1.9 * self.noise("bank edge", 15.0, 2) + 0.6 * self.noise("bank edge 2", 6.0, 2))
        self.edge = np.abs(self.across) + frays - half  # metres beyond the bed's edge, negative in the bed
        steep = RIVER_BANK + (FORD_BANK - RIVER_BANK) * self.ford
        self.bank = np.maximum(steep * (level.height - RIVER_FLOOR) * (1.0 + 0.12 * even(self.noise("bank run", 24.0, 2))), 4.0)
        rise = 0.35 * smoothstep(0.0, 1.0, self.edge / self.bank) + 0.65 * np.clip(self.edge / self.bank, 0.0, 1.0)  # nearly straight: no steep, dark middle
        self.thread = self.across - 3.6 * np.sin(2.0 * math.pi * (self.X - CENTRE[0]) / 58.0)  # metres across from the low-water channel, which winds in the bed
        self.channel = 1.0 - smoothstep(0.6, 2.0, np.abs(self.thread) + 1.0 * even(self.noise("thread", 6.0, 2)))
        floor = RIVER_FLOOR + 0.12 * even(self.noise("bars", 9.0, 2)) - 0.18 * self.channel
        level.raise_grid(floor + (level.height - floor) * rise, "set")

    # -- shelter on the flanks --------------------------------------------------------------------------------------

    def shelter(self):
        """The ridges and the dips behind them on the south bank, the north bank's as their half-turned twins, and the sandbank at either ford.
        A ridge stops a shot and hides a unit from view as well (vision.js looks over the ground only, not past rocks and houses); it costs a
        phone no triangle, as long as its crest keeps to a line of the coarse ground there (z a multiple of 4; rim_strips.js featurePatches)."""
        level = self.level
        dip = np.min([self.to_band(line) for line in DIPS], axis=0) + 0.8 * self.noise("dip edge", 9.0, 2)  # metres beyond the dips' floor
        h = -upper(-level.height, -(DIP_FLOOR + DIP_BANK * (np.sqrt(np.maximum(dip, 0.0) ** 2 + 1.0) - 1.0)))
        for _, x, z, *_ in LANDMARKS:
            h = upper(h, PLAIN - LANDMARK_BASE[1] * np.maximum(self.near((x, z)) - LANDMARK_BASE[0], 0.0))
        blocks = np.stack([self.block(*b) for ridge in RIDGES for b in ridge])
        order = np.sort(blocks, axis=0)
        ridge = order[-1] + 0.35 * self.noise("ridge", 2.6, 2)
        self.cracks = smoothstep(0.45, 0.1, order[-1] - order[-2])  # where one block meets the next
        self.stands = np.where(self.south, ridge - h, -9.0)  # metres the ridges stand out of the bank
        h = upper(h, ridge, 0.3)
        h = np.where(self.south, h, turned(h))
        bar = self.sandbar()
        bar = np.maximum(bar, turned(bar))
        self.sandbank = smoothstep(RIVER_FLOOR + 0.3, RIVER_FLOOR + 0.8, bar)
        level.raise_grid(upper(h, bar, 0.3), "set")
        ragged = self.stands + 0.25 * self.noise("crag edge", 2.2, 2)
        self.crag = smoothstep(0.35, 0.7, ragged)
        self.raised = np.maximum(self.crag, turned(self.crag))
        n, rag = self.noise("tracks", 6.0, 3), self.noise("tracks edge", 2.2, 2)
        self.scree = smoothstep(-SCREE - 0.3, 0.2 - SCREE, ragged + 0.8 * n) * smoothstep(3.0, 1.0, dip) * self.south * (1.0 - self.crag)
        self.tracks = np.max([smoothstep(2.7, 1.2, self.to_line(t) + 2.6 * n + 0.8 * rag) for t in TRACKS], axis=0) * (1.0 - self.crag) * (1.0 - self.scree)
        self.edge = self.edge + (np.maximum(self.edge, 0.6 * self.bank) - self.edge) * self.raised

    def block(self, a, b, low, high):
        """The height of one block of a ridge on the whole grid: flat faces under a flat, tilted top, all of them planes, the lowest one counts."""
        dx, dz = b[0] - a[0], b[1] - a[1]
        long = math.hypot(dx, dz)
        t = ((self.X - a[0]) * dx + (self.Z - a[1]) * dz) / long  # metres along its edge
        s = ((self.Z - a[1]) * dx - (self.X - a[0]) * dz) / long  # and from it, towards the dip
        river, back, ends = RIDGE_FACE
        top = low + (high - low) * np.clip(t / long, 0.0, 1.0)
        sides = np.minimum(top + river * s, np.minimum(top - RIDGE_DIP * s, top - RIDGE_DIP * RIDGE_BACK - back * (s - RIDGE_BACK)))
        return sides - ends * np.maximum(np.maximum(-t, t - long), 0.0)

    def sandbar(self):
        """The west ford's sandbank: a sharp crest that runs with the flow, high by the ford and with a long tail."""
        line = lf.smooth_line(BAR, 1.0)
        F = lf._LineField(lf._Patch(self.level, *ORIGIN, ORIGIN[0] + SIZE[0], ORIGIN[1] + SIZE[1]), line, 24.0, blur=False)
        share, tops = zip(*BAR_TOP)
        top = np.interp(F.t / F.length, share, tops)
        return np.where(F.valid, top - BAR_FACE * (np.sqrt(F.s ** 2 + 0.3 ** 2) - 0.3), -9.0)

    def to_band(self, points):
        """Metres outside a band along the stretches from point to point (x, z, half its width there), negative in it."""
        out = np.full(self.X.shape, np.inf)
        for (x0, z0, a), (x1, z1, b) in zip(points, points[1:]):
            dx, dz = x1 - x0, z1 - z0
            t = np.clip(((self.X - x0) * dx + (self.Z - z0) * dz) / (dx * dx + dz * dz), 0.0, 1.0)
            out = np.minimum(out, np.hypot(self.X - x0 - t * dx, self.Z - z0 - t * dz) - a - (b - a) * t)
        return out

    def crags(self):
        """The ridges' rock, all over: over half rock stops every unit. Grass grows on its flat tops, and earth lies in the cracks between the
        blocks; on the north bank dress() makes both sand."""
        level = self.level
        g = level.ground = level.ground / np.maximum(level.ground.sum(axis=2, keepdims=True), 1e-9)
        gz, gx = np.gradient(soft(level.height, 1), HEIGHT_CELL)
        grown = smoothstep(0.75, 0.35, np.hypot(gx, gz)) * smoothstep(-0.05, 0.15, self.noise("moss", 4.0, 2))
        cracked = self.cracks * (1.0 - grown)
        stone = np.zeros_like(g)
        stone[..., 7] = 0.86 - (0.86 - CRAG_ROCK / 255.0) * np.maximum(grown, cracked)
        stone[..., 0], stone[..., 2] = (1.0 - stone[..., 7]) * grown, (1.0 - stone[..., 7]) * (1.0 - grown)
        g[...] = g + (stone - g) * self.crag[..., None]

    # -- paint: the whole field as grassland; dress() makes the north of it ------------------------------------------

    def paint(self):
        level = self.level
        lf.earth_patches(level, seed=3574, cover=0.05, dry=0.14)
        level.paint_grid("grass_dry", 0.5 * smoothstep(0.1, 0.26, self.noise("meadows", 44.0, 3)) * smoothstep(-0.25, 0.1, self.noise("meadow strokes", 5.0, 2)))
        level.paint_grid("grass", 0.8 * smoothstep(0.0, 0.24, self.noise("fresh", 34.0, 2)))
        # The yard: packed earth round the HQ, fraying out, driven light in front of it.
        a, b = YARD
        d = np.hypot((self.X - HQ_SOUTH[0]) / a, (self.Z - HQ_SOUTH[1]) / b) + 0.35 * self.noise("yard", 7.0, 3) + 0.12 * self.noise("yard fine", 2.6, 2)
        level.paint_grid("earth", 0.85 * (1.0 - smoothstep(0.75, 1.15, d)))
        front = np.hypot((self.X - HQ_SOUTH[0]) / 9.0, (self.Z - HQ_SOUTH[1] + 13.0) / 6.0) + 0.3 * self.noise("yard front", 4.0, 3)
        level.paint_grid("path", 0.6 * (1.0 - smoothstep(0.6, 1.1, front)))

    def bed_paint(self):
        """The bed: loose silt at 6 m/s with beds of stones in it. Bare earth on the banks, tongues of grass reaching down between the rills."""
        level, g = self.level, self.level.ground
        self.in_bed = 1.0 - smoothstep(-0.8, 0.8, self.edge)
        self.rills = lf.fbm(self.X / 5.5, self.across / 16.0, lf.Rand(3571, "rills").seed(), 1.0, 3)
        bank = smoothstep(-1.0, 0.6, self.edge) * (1.0 - smoothstep(0.16, 0.46, self.edge / self.bank + 0.7 * self.rills))
        level.paint_grid("earth", 2.2 * bank)
        self.silt = np.zeros_like(g)
        self.silt[..., 2], self.silt[..., 5] = 1.0 / 3.0, 2.0 / 3.0
        self.stones = smoothstep(0.24, 0.32, lf.fbm(self.X / 9.0, self.across / 3.0, lf.Rand(3571, "stones").seed(), 1.0, 3)) * (1.0 - self.channel)
        self.stones *= 1.0 - self.sandbank  # sand, which drives: stone on a height is a wall everywhere in this level
        self.silt *= 1.0 - 0.38 * self.stones[..., None]
        self.silt[..., 7] = 0.38 * self.stones  # under half rock: free to drive, and no part of the speed (navgrid.js)
        g[...] = g / np.maximum(g.sum(axis=2, keepdims=True), 1e-9)
        g[...] = g + (self.silt - g) * np.maximum(self.in_bed, self.scree)[..., None]

    def village_ground(self):
        """Where the village walked, the south bank's: `trod` along the street, round the yards and on the foot paths, `swept` the pale part of
        it. Everywhere else the grass, on the north bank the drifted sand, comes up to the walls. dress() paints both; here only what lies in
        the ground: the fields' dry grass, and stone: the borders' footings and the broken walls at the houses' feet. It is under half of the
        ground, so that it neither blocks nor slows."""
        n = 0.9 * self.noise("village", 6.0, 3) + 0.4 * self.noise("village fine", 2.0, 2)
        rag = self.noise("village edge", 2.2, 2) + 0.5 * self.noise("village edge fine", 0.9, 2)  # ragged as the roads' edges
        yards = np.min([self.to_rect(*y) for y in YARDS], axis=0)
        foot = np.min([self.to_line(p) for p in FOOTPATHS], axis=0)
        street = smoothstep(5.2, 3.0, self.to_line(MAIN) + 3.0 * n + 0.8 * rag) * smoothstep(33.0, 22.0, self.near((94.0, 150.0)) + 8.0 * n)
        self.swept = np.maximum(smoothstep(0.6, -0.4, yards + 0.6 * n + 1.3 * rag), 0.9 * smoothstep(1.0, 0.35, foot + 0.5 * n + 0.4 * rag))
        self.trod = np.max([street, smoothstep(2.6, 1.0, yards + 2.0 * n + 0.8 * rag), self.swept, 0.8 * self.tracks], axis=0) * smoothstep(0.0, 3.0, self.edge) * (1.0 - self.scree)

        field = np.max([smoothstep(0.4, -0.3, self.to_rect(*f) + 0.4 * n) for f in FIELDS], axis=0)
        self.level.paint_grid("grass_dry", 2.5 * field)
        broken = np.zeros_like(n)
        for kind, x, z, _ in HOUSES:
            d = self.near((x, z)) + 3.0 * self.noise("rubble reach", 6.0, 2)
            broken = np.maximum(broken, smoothstep(9.0 if kind.endswith("ruin") else 7.4, 5.0, d) * smoothstep(0.06, 0.2, self.noise("rubble", 2.8, 2)))
        footing = np.min([self.to_line(b) for b in BORDERS], axis=0) + 0.3 * self.noise("footings", 1.5, 2)
        broken = np.maximum(broken, smoothstep(0.75, 0.35, footing) * smoothstep(-0.25, -0.05, self.noise("footing gaps", 3.5, 2)))
        g = self.level.ground
        g[...] = g / np.maximum(g.sum(axis=2, keepdims=True), 1e-9) * (1.0 - 0.42 * broken[..., None])
        g[..., 7] += 0.42 * broken

    def to_rect(self, x, z, a, b, deg):
        """Metres outside a rectangle (its middle, half its length and depth, turned like a prop), negative inside."""
        c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
        dx, dz = self.X - x, self.Z - z
        return np.maximum(np.abs(dx * c - dz * s) - a, np.abs(dx * s + dz * c) - b)

    def roads(self):
        level = self.level

        def way(there, back):
            return there + [twin(x, z) for x, z in reversed(back[:-1])]

        for i, (points, width) in enumerate(((way(MAIN, MAIN), ROAD_WIDTH), (way(WEST, EAST), FORD_ROAD_WIDTH), (way(EAST, WEST), FORD_ROAD_WIDTH))):
            lf.path(level, points, width, seed=3580 + i)
        # In the bed a road runs through silt, without the dark fringe it has elsewhere.
        g = level.ground / np.maximum(level.ground.sum(axis=2, keepdims=True), 1e-9)
        tread = smoothstep(0.3, 0.7, soft(g[..., 3]))[..., None]
        road = np.zeros_like(g)
        road[..., 3] = 1.0
        level.ground[...] = g + (self.silt * (1.0 - tread) + road * tread - g) * self.in_bed[..., None]
        # The kit's grass lips: along the plots' borders on the south bank, but for the first, which lies in a house's shadow. None along the
        # roads: each is some 170 triangles.
        level.decals = []
        for (x0, z0), (x1, z1) in BORDERS[1:]:
            long = math.hypot(x1 - x0, z1 - z0)
            lf._decal(level, lf.PATH_EDGES[len(level.decals) % 2], (x0 + x1) / 2.0, (z0 + z1) / 2.0, lf.rot_up((z1 - z0) / long, (x0 - x1) / long), min(long, 10.0), 1.4)

    # -- the rim ------------------------------------------------------------------------------------------------

    def rim(self):
        """valley_02's border: one steep face from the outline up to a flat top at the level's edge. The riverbed rises and narrows
        between its banks over its last metres and ends at the face."""
        level = self.level
        line = np.vstack([self.loop, self.loop[:1]])
        F = lf._LineField(lf._Patch(level, *ORIGIN, ORIGIN[0] + SIZE[0], ORIGIN[1] + SIZE[1]), line, 60.0, blur=False)
        e = self.rim_e = -self.s
        long, lift, half = MOUTH
        end, across = smoothstep(long, 0.0, self.s), np.abs(self.across)
        wide = half + (RIVER_HALF - half) * (1.0 - end)
        bank = smoothstep(wide, wide + 4.0, across + even(1.2 * self.noise("mouth", 5.0, 2))) * smoothstep(24.0, 13.0, across)
        ground = level.height + RIM_APRON * smoothstep(13.0, 0.0, self.s) + end * smoothstep(24.0, 15.0, across) * (lift + 0.8 * bank)
        ground = even(ground)
        foot = np.array([ground[node(x, z)] for x, z in self.loop])
        most = np.max([np.roll(foot, k) for k in range(-RIM_FLAT[0], RIM_FLAT[0] + 1)], axis=0)
        top = np.mean([np.roll(most, k) for k in range(-RIM_FLAT[1], RIM_FLAT[1] + 1)], axis=0) + RIM_LEAST
        top = np.interp(F.t, F.cum, np.append(top, top[0]))
        run = RIM_RUN[0] + (RIM_RUN[1] - RIM_RUN[0]) * (0.5 + 0.5 * np.sin(F.t / 5.0 + 2.5 * np.sin(F.t / 13.0)))
        k = np.clip(e / run, 0.0, 1.0)
        level.raise_grid(ground + (top - ground) * k, "set")
        self.rim_paint(e - run)

    def rim_paint(self, up):
        """Bare rock from the foot to the level's edge, dry grass and earth over it; loose earth at the foot."""
        level = self.level
        n, fine = self.noise("rim paint", 13.0, 3), self.noise("rim fine", 3.5, 3)
        level.paint_grid("earth", 0.8 * smoothstep(-2.6, -0.2, self.rim_e + 2.2 * n + 1.5 * fine))
        on = self.rim_e > 0.4
        rock = 0.68 + 0.24 * (1.0 - smoothstep(-0.3, 0.7, up + 2.0 * fine))  # over half of it: a rock floor stops every unit
        dry = (1.0 - rock) * np.clip(0.5 + 1.2 * n, 0.15, 0.85)
        paint = np.zeros_like(level.ground)
        paint[..., 7], paint[..., 1], paint[..., 2] = rock, dry, 1.0 - rock - dry
        level.ground[...] = np.where(on[..., None], paint, level.ground)

    # -- props -----------------------------------------------------------------------------------------------------

    def props(self):
        level = self.level
        level.base("bay", *HQ_SOUTH, 12)
        level.base("massif", *HQ_NORTH, 12)
        for kind, x, z, deg in HOUSES:
            self.pair(kind, x, z, math.radians(deg), 1.0, seat=(6.2, 5.2))
        for kind, x, z, rot, scale in LANDMARKS:
            rock = kind in lf.TORS
            hl, hw = lf.TORS[kind][:2] if rock else (5.2, 4.2)
            self.pair(kind, x, z, rot, scale, seat=(hl * scale, hw * scale), other_tint=OCHRE if rock else None)
        for i, (x, z, scale) in enumerate(TREES):
            r = lf.Rand(3575 + i, "trees")
            self.pair(PINE, x, z, r.angle(), scale, tint=lf._tint(r, 0.05), other=PALM, other_tint=lf._tint(r, 0.05))
        level.height[...] = even(level.height)
        for kind, x, z, deg, scale in RUBBLE:
            tint = ADOBE if kind.startswith("rubble_") else None
            self.pair(kind, x, z, math.radians(deg), scale, tint=tint, other_tint=tint)
        for kind, x, z, deg, scale in BUSHES:
            self.level.place(kind, x, z, math.radians(deg), scale)

    def pair(self, kind, x, z, rot, scale, seat=None, tint=None, other=None, other_tint=None):
        """A prop and its half-turned twin; `other` is the twin's kind where only the look differs."""
        for k, (px, pz), r, t in ((kind, (x, z), rot, tint), (other or kind, twin(x, z), rot + math.pi, other_tint)):
            if seat:
                lf._seat(self.level, px, pz, r, *seat)
            p = self.level.place(k, px, pz, r % (2.0 * math.pi), scale, t)
            assert p is not None, f"{k} at ({px:.1f}, {pz:.1f}) stands on a road"

    # -- the final paint ---------------------------------------------------------------------------------------------

    def dress(self, gb):
        """The bytes the level ships (level.ground_rule): one speed for all ground beside the roads and the bed, the north made the south's
        half-turned twin, exactly, and then the looks of the riverbed and the desert, which mix() paints without touching a speed."""
        gb = self.bare_top(gb)
        k = np.where(self.edge > 0.0, gb[..., 2] // 3, 0)  # bare earth drives like grass: 3 earth (24) for 2 earth and 1 sand (21),
        gb[..., 2] -= k
        gb[..., 5] += k - k // 2  # half of it as sand_wet, so that neither shows
        gb[..., 6] += k // 2
        gb = np.where(self.south[..., None], gb, turned(gb))
        k = np.where(~self.south & (self.rim_e > 1.0), np.maximum(gb[..., 7] - RIM_SAND, 0), 0)  # sandstone: rock, but not over all of it
        gb[..., 7] -= k
        gb[..., 0] += k
        speed, total = (gb * SPEED).sum(axis=2), 255 - gb[..., 4] - gb[..., 7]
        field = self.south & (self.rim_e < 0.4)
        assert np.array_equal(speed[field], turned(speed)[field]), "the halves drive differently"

        north, bed = ~self.south, np.maximum(smoothstep(0.9, -0.3, self.edge + 0.9 * self.noise("bed fray", 3.0, 3)), np.maximum(self.scree, turned(self.scree)))
        light, pale = self.desert_look()
        bed_light, bed_pale = self.bed_look()
        light, pale = light + (bed_light - light) * bed, pale + (bed_pale - pale) * bed
        earth, path, sand, wet = mix(total, speed, light, pale)
        ok = (north | (bed > 0.5)) & (earth >= 0) & (path >= 0) & (gb[..., 3] < 90)
        for channel, weight in ((0, 0), (1, 0), (2, earth), (3, path), (5, sand), (6, wet)):
            gb[..., channel] = np.where(ok, weight, gb[..., channel])
        self.tread(gb, total, speed)
        assert np.array_equal((gb * SPEED).sum(axis=2), speed), "the repaint changed a speed"
        # The north's ridges in sandstone: where nobody drives there is no speed to keep, so half of it may be plain sand.
        wall = north & (turned(self.crag) > 0.5)
        drift = np.clip(0.55 + 1.6 * self.noise("drift", 5.0, 2), 0.0, 1.0)
        rock = (170 - (170 - CRAG_ROCK) * drift).astype(np.int64)
        cracked = turned(self.cracks) > 0.5
        for channel, weight in ((0, 0), (1, 0), (2, (255 - rock) * cracked), (3, 0), (4, 0), (5, (255 - rock) * ~cracked), (6, 0), (7, rock)):
            gb[..., channel] = np.where(wall, weight, gb[..., channel])
        return gb.astype(np.uint8)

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
        ux, uz = WIND
        u = self.X * ux + self.Z * uz  # metres along the wind
        phase = (u + 9.0 * self.noise("dune bend", 42.0, 2) + 1.2 * self.noise("dune edge", 6.0, 2)) / DUNE
        f = phase - np.floor(phase)  # 0 just past a crest ... 1 on the next
        shown = smoothstep(-0.1, 0.2, self.noise("dunes shown", 38.0, 2))
        wave = np.sin((u + 1.4 * self.noise("ripple bend", 12.0, 2)) * 2.0 * math.pi / 2.0) + 0.8 * self.noise("ripple breaks", 6.0, 2)
        ripples = smoothstep(0.12, 0.3, self.noise("ripple keep", 24.0, 2)) * smoothstep(0.4, 0.65, f) * smoothstep(0.35, 0.9, wave)
        trodden = np.maximum(turned(self.trod * (1.0 - 0.45 * self.tracks)), 1.0 - smoothstep(0.7, 1.15, np.hypot((self.X - HQ_NORTH[0]) / YARD[0], (self.Z - HQ_NORTH[1]) / YARD[1])
                                                                 + 0.35 * self.noise("yard north", 7.0, 3) + 0.12 * self.noise("yard north fine", 2.6, 2)))
        light = SAND - 0.36 * np.maximum(shown * smoothstep(0.55, 0.0, f), 0.5 * ripples)
        light = light + 0.3 * smoothstep(0.16, 0.34, self.noise("flats", 30.0, 3)) * smoothstep(0.3, 0.6, f)
        light = light + (SAND - light) * self.raised  # the ridges' river side lies in its own shade: plain sand, or it looks burnt
        worn, dust = self.worn_look(turned(self.swept))
        light, pale = light + (worn - light) * trodden, dust * trodden
        bank = 0.7 * smoothstep(0.8, 0.3, self.edge / self.bank + 0.4 * self.rills) * (1.0 - self.raised)
        return np.clip(light * (1.0 - bank), 0.0, 1.0), pale + (0.5 - pale) * bank

    def bed_look(self):
        """The same for the riverbed: pale silt with ochre sand in long soft streaks along the flow and in the low-water channel. Where the
        stones lie, silt and sand are equal and hide each other, so that the stones show whole."""
        streak = lf.fbm(self.X / 24.0, self.across / 3.2, lf.Rand(3571, "bed streaks").seed(), 1.0, 3)
        pale = np.clip(0.88 + 0.9 * streak, 0.0, 1.0) * (1.0 - self.channel * (1.0 - self.sandbank))
        stones = np.where(self.south, self.stones, turned(self.stones))  # the north's lie where the south's do, turned
        return 0.5 - 0.12 * self.channel * (1.0 - self.sandbank), pale + (0.5 - pale) * stones

    def bare_top(self, gb):
        """The rim's top and the ridges are rock all over: over half rock stops every unit (navgrid.js), and the export wears earth into a slope."""
        least = np.where(self.rim_e > 0.4, 160, np.where(self.crag > 0.5, CRAG_ROCK, 0))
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
