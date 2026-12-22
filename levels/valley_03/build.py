"""valley_03: a small valley with a shot-up village on a dry riverbed, green against desert (issue #357). The frame is
valley_02's (its script was the start): 210 x 252 m from (0, 0), the same rock rim, HQs and pads, camera and zoom. The
riverbed, the adobe village and the desert are valley_01's ideas, written anew for this size.

North is -z. The south half is grassland, the north half desert; the riverbed between them runs from the west rim to the
east rim, about 1.6 m deep, and can be driven through everywhere. Three ways cross it: the main road through the village,
which bends round the houses, and a wide worn ford on either side.

How it stays fair (half-turn symmetry about the centre (105, 126)), and still has two different halves:

    Heights     averaged with their half-turned copy (symmetric()); the riverbed's own formulas are odd about the centre
    Blocking    every house, rock and tree stands with its half-turned twin of the same size: a house or a rock has the same
                kind, a pine has a palm of the same scale (to the sim both are trees by one rule: the radius, cover, felling
                and what is left standing hang on the scale alone; src/world/level.js isTreeKind)
    Speed       the whole field is painted as grassland. dress(), the last step of the export, then gives every texel of the
                north the bytes of its twin in the south and repaints them without changing the sum of the speeds
                (navgrid.js: path 9, earth 8, grass 7, sand 5 m/s). So a route and its twin take exactly as long

What it draws is kept within valley_02's budget (the owner's rule of 22 December 2026: fast on phones first): few kinds of
props, each with a middle and a far model, and no texture or shader step of its own; the halves differ by the ground's
own layers and this level's flat colours for them (GROUND_COLORS).

Build: python3 tools/blender/build_level.py -- valley_03 (or through Blender, see build_level.py).
base_sites.json is set by hand (the HQ spots, the same as level.json's bases); there is no scrap.json.

Where things are (x, z); each has its twin at (210 - x, 252 - z):

    HQ south, north     (105, 201) and (105, 51)
    The riverbed        z = 126 + 9 sin(2 pi (x - 105) / 140), its bed about 16 m wide in the village and 22 m at the fords
    Fords               (50, 120) and (160, 132)
    Houses, south bank  adobe_a (71, 146), adobe_b (107, 150), ruin (131, 158)
    Rocks               (33, 151) and (176, 160), grey; their twins ochre
    Trees               pines round (45, 176) and (166, 181); palms round (165, 76) and (44, 71)
"""

import math

import numpy as np

from kit import landforms as lf
from level_lib import HEIGHT_CELL, smoothstep
from island_lib import land_mask, signed_distance, wander

SIZE = (210, 252)  # even, and x 105 odd: see valley_02
ORIGIN = (0, 0)
NAME = "valley_03"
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
RIVER_FLOOR = 1.5  # metres: the bed's height (water shows below 0.3)
RIVER_HALF = 8.0  # metres: half the bed's width in the village
RIVER_BANK = 6.4  # metres over which a bank rises: at least 3.8 x its height, or the north bank's shadow fills the bed
FORD_AT = 55.0  # metres west and east of the middle line x = 105
FORD_HALF, FORD_BANK = 11.0, 12.0  # half the bed's width and the banks' run at a ford
FORD_REACH = (11.0, 24.0)  # metres along the river: full ford inside the first, none beyond the second
MOUTH = (15.0, 1.5, 3.4)  # the bed's ends at the rim: metres over which it rises and narrows, metres it rises, half its width

# -- roads: the south half's; the north half's are their half-turned twins, which meet them on the river's middle line --
ROAD_WIDTH, FORD_ROAD_WIDTH = 4.2, 3.4
ROADS_SOUTH = {
    "main": ([(105, 214), (105, 198), (104, 184), (94, 168), (89, 152), (94, 137), (105, 126)], ROAD_WIDTH),
    "west": ([(105, 187), (88, 174), (69, 157), (56, 140), (50, 120.4)], FORD_ROAD_WIDTH),
    "east": ([(105, 187), (121, 176), (141, 163), (154, 149), (160, 131.6)], FORD_ROAD_WIDTH),
}

# -- props by hand: the south half's; each has its half-turned twin -----------------------------------------------
HOUSES = [("house_adobe_a", 71.0, 146.0, 14.0), ("house_adobe_b", 107.0, 150.0, -12.0), ("house_adobe_ruin", 131.0, 158.0, 24.0)]  # kind, x, z, degrees
ROCKS = [(33.0, 151.0, 0.5, 0.85), (176.0, 160.0, 2.4, 0.8)]  # rock_tor_c: x, z, rot, scale
PINES = [  # x, z, kind here, kind of its twin, scale of both
    (43.0, 171.0, "pine_tall_b", "palm_a", 1.02), (50.0, 175.5, "pine_tall_c", "palm_b", 0.94), (43.5, 181.0, "pine_tall_b", "palm_a", 0.92),
    (36.5, 175.5, "pine_tall_c", "palm_a", 0.98),
    (163.5, 178.0, "pine_tall_c", "palm_b", 1.0), (170.5, 180.5, "pine_tall_b", "palm_a", 0.95), (165.0, 186.0, "pine_tall_b", "palm_a", 1.04),
]

OPENING_VIEW = (105.0, 126.0, 200.0)

# -- the look -----------------------------------------------------------------------------------------------------
GROUND_COLORS = {"sand": "#d6ab68", "sand_wet": "#e9d9b6", "rock": "#a39382"}
GROUND_CONTRAST = {"sand_wet": 0.08, "rock": 0.7}  # sand_wet's texture is long straight strokes: only a hint of them on the silt
SPEED = np.array([7, 7, 8, 9, 0, 5, 5, 0])  # m/s of the ground's channels (navgrid.js); mud and rock stay as they are
OCHRE = (1.75, 1.2, 0.68)  # the desert's rocks


def build(level):
    w = World(level)
    w.ground()
    w.river()
    w.paint()
    w.village_ground()
    w.roads()
    w.rim()
    w.symmetric()
    w.props()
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
        half = RIVER_HALF + (FORD_HALF - RIVER_HALF) * self.ford - 1.2 * smoothstep(78.0, 98.0, off)
        bank = RIVER_BANK + (FORD_BANK - RIVER_BANK) * self.ford + 1.4 * even(self.noise("bank run", 24.0, 2))
        frays = (1.0 - 0.6 * self.ford) * even(2.4 * self.noise("bank edge", 12.0, 2) + 1.0 * self.noise("bank edge 2", 4.5, 2))
        self.edge = np.abs(self.across) + frays - half  # metres beyond the bed's edge, negative in the bed
        self.bank = bank
        rise = smoothstep(0.0, 1.0, self.edge / bank)
        self.thread = self.across - 3.6 * np.sin(2.0 * math.pi * (self.X - CENTRE[0]) / 58.0)  # metres across from the low-water channel, which winds in the bed
        channel = 1.0 - smoothstep(0.8, 3.0, np.abs(self.thread))
        floor = RIVER_FLOOR + 0.14 * even(self.noise("bars", 9.0, 2)) - 0.22 * channel
        level.raise_grid(floor + (level.height - floor) * rise, "set")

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

    def village_ground(self):
        """Packed earth round the houses and along the street, tongues of grass between."""
        n = self.noise("village", 8.0, 3) + 0.4 * self.noise("village fine", 3.0, 2)
        d = np.min([self.near((x, z)) for _, x, z, _ in HOUSES], axis=0)
        self.level.paint_grid("earth", 0.9 * (1.0 - smoothstep(7.5, 12.0, d + 5.0 * n)))

    def roads(self):
        level = self.level
        for i, (pts, width) in enumerate(ROADS_SOUTH.values()):
            lf.path(level, pts, width, seed=3580 + i)
            lf.path(level, [twin(x, z) for x, z in pts], width, seed=3590 + i)
        # The kit's path edges have a green lip: only on the grass.
        level.decals = [d for d in level.decals if self.across[node(d["x"], d["z"])] > 0.0 and self.edge[node(d["x"], d["z"])] > self.bank[node(d["x"], d["z"])]]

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
        for x, z, rot, scale in ROCKS:
            hl, hw = lf.TORS["rock_tor_c"][:2]
            self.pair("rock_tor_c", x, z, rot, scale, seat=(hl * scale, hw * scale), other_tint=OCHRE)
        for i, (x, z, kind, other, scale) in enumerate(PINES):
            r = lf.Rand(3575 + i, "trees")
            self.pair(kind, x, z, r.angle(), scale, tint=lf._tint(r, 0.05), other=other, other_tint=lf._tint(r, 0.05))
        level.height[...] = even(level.height)

    def pair(self, kind, x, z, rot, scale, seat=None, tint=None, other=None, other_tint=None):
        """A prop and its half-turned twin; `other` is the twin's kind where only the look differs."""
        for k, (px, pz), r, t in ((kind, (x, z), rot, tint), (other or kind, twin(x, z), rot + math.pi, other_tint)):
            if seat:
                lf._seat(self.level, px, pz, r, *seat)
            p = self.level.place(k, px, pz, r % (2.0 * math.pi), scale, t)
            assert p is not None, f"{k} at ({px:.1f}, {pz:.1f}) stands on a road"

    # -- the final paint ---------------------------------------------------------------------------------------------

    def dress(self, gb):
        """The bytes the level ships (level.ground_rule). First the north becomes the south's half-turned twin, exactly; then both the
        riverbed and the desert get their look from mix(), which leaves every texel's speed as it is."""
        gb = np.where(self.south[..., None], self.bare_top(gb), turned(self.bare_top(gb))).astype(np.int64)
        speed, blocked = (gb * SPEED).sum(axis=2), gb[..., 7].copy()
        total = 255 - gb[..., 4] - gb[..., 7]

        light, pale = self.desert_look()
        north = ~self.south
        e, p, s, w = mix(total, speed, light, pale)
        ok = north & (e >= 0) & (p >= 0) & (gb[..., 3] < 90)
        for k, v in ((0, 0), (1, 0), (2, e), (3, p), (5, s), (6, w)):
            gb[..., k] = np.where(ok, v, gb[..., k])

        assert np.array_equal((gb * SPEED).sum(axis=2), speed) and np.array_equal(gb[..., 7], blocked), "the repaint changed a speed"
        assert np.array_equal(speed[self.south], turned(speed)[self.south]), "the halves drive differently"
        return gb.astype(np.uint8)

    def desert_look(self):
        band = self.noise("bands", 30.0, 3)
        light = np.clip(0.57 + 0.0 * band, 0.0, 1.0)
        return light, np.zeros_like(light)

    def bare_top(self, gb):
        """The rim's top is rock all over: over half rock stops every unit (navgrid.js)."""
        weak = (self.rim_e > 0.4) & (gb[..., 7] < 160)
        out = gb.astype(np.int64)
        rest = np.maximum(255 - out[..., 7], 1)
        small = out * (255 - 160) // rest[..., None]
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
