"""valley_02: a small, clear valley for a fast match (issue #293; the design is in wiki
Spec-2026-12-18-small-valley-fast-match-design, "The level"). Started from valley_01's script: the same rock rim (one steep
face up to a flat top of bare rock at the level's edge), the same grass, earth and prop kits, nothing of its riverbed,
village, oasis or desert.

A field of about 200 x 242 m inside the rim's foot, in a level of 210 x 252 m that begins at (0, 0). The HQs stand 150 m
apart on the middle line x = 105: side 0 (the bay base) in the south at (105, 201), side 1 (the massif base) in the north
at (105, 51). Each stands on a flat pad of 60 x 44 m (PAD) that leaves room for the extensions on both its flanks and a
Plant or a turret behind it. In the middle one granite massif on a low rise, its long side along the valley, with a road
round it on either side; two rock groups and four small pine groups as cover, nothing else that blocks.

Half-turn symmetry about the centre (105, 126): heights and paint are averaged with their half-turned copy at the end of
build(), the rim's outline is a half-turned twin of itself, and every blocking prop stands with its twin. erode() and
fill_detail() run after build() (build_level.py), so the final ground is symmetric to a few centimetres, not exactly;
tests/valley_02.test.js measures what matters (route times from both HQs, within 5 %).

The players look along the long axis (level.json "camera": "behind"): side 0 from the south towards -z, side 1 from the
north towards +z (src/render/view_yaw.js). level.json "zoom" is this level's widest view: 270 m, so a phone in landscape
shows both HQs whole from either side, and the field's full width on the screen's bottom row (#293).

Build: python3 tools/blender/build_level.py -- valley_02 (or through Blender, see build_level.py).
base_sites.json is set by hand (the HQ spots, the same as level.json's bases); there is no scrap.json.

Where things are (x, z; north is -z):

    HQ south, north     (105, 201) and (105, 51)
    The massif          (105, 126), on a rise about 33 m across
    Roads               from each HQ to the fork in front of it, then round the massif on either side (x about 61 and 149)
    Rock groups         (44, 108) and (166, 144)
    Pines               (30, 70), (180, 182); (176, 96), (34, 156)
"""

import math

import numpy as np

from kit import landforms as lf
from level_lib import HEIGHT_CELL, smoothstep
from island_lib import land_mask, signed_distance, wander

SIZE = (210, 252)  # even: the half turn about the centre (105, 126) maps the 2 m navigation nodes and the 0.5 m height nodes onto nodes;
#                   x 105 is odd, so a building an even number of 2 m squares wide (the HQ: 8) snaps to twin places (structures.js footprint)
ORIGIN = (0, 0)
NAME = "valley_02"
FIELD = (ORIGIN[0], ORIGIN[0] + SIZE[0], ORIGIN[1], ORIGIN[1] + SIZE[1])  # level.json "field": the rim's outer line; the camera's pan limit hangs on it
CENTRE = (ORIGIN[0] + SIZE[0] / 2.0, ORIGIN[1] + SIZE[1] / 2.0)
ZOOM = (50, 270)  # level.json "zoom": metres of view width, closest and widest (the widest: both HQs whole on a landscape phone, 264 m, rounded up)

PLAIN = 3.1  # metres above the water level
HQ_SOUTH, HQ_NORTH = (105.0, 201.0), (105.0, 51.0)  # side 0 (bay), side 1 (massif)
PAD = (30.0, 22.0, 12.0)  # half width (x), half depth (z) of the flat pad round each HQ, metres over which it blends out
YARD = (22.0, 15.0)  # half axes of the packed earth round an HQ

# -- the rim (valley_01's) ------------------------------------------------------------------------------
RIM_WIDTH = (4.2, 5.4)  # metres from the foot to the level's edge, wandering
RIM_CORNER = 15.0  # metres: the field's corners are round
RIM_RUN = (1.5, 1.9)  # metres from foot to crest
RIM_LEAST = 5.8  # metres of rise, nowhere less
RIM_FLAT = (12, 10)  # metres along the edge over which the top takes the highest foot, and over which that is smoothed
RIM_APRON = 1.2  # metres the field rises to the foot, over its last 13 m

# -- the middle --------------------------------------------------------------------------------------------
MASSIF = ("massif_b", CENTRE[0], CENTRE[1], math.pi / 2.0, 1.0)  # kind, x, z, rot (its long side along z), scale

# -- roads: the south half; the north half is its half-turned twin ------------------------------------------
ROAD_WIDTH = 3.6
ROADS_SOUTH = {
    "south trunk": [(105, 214), (105, 196), (105, 178)],
    "west round": [(105, 178), (87, 166), (65, 146), (61, 126), (65, 106), (87, 86), (105, 74)],
}

# -- props by hand: the south-west half's; each has its half-turned twin --------------------------------------
ROCKS = [(44.0, 108.0, 0.4, ("rock_tor_c", 0.85))]  # x, z, rot, (kind, scale)
PINES = [(30.0, 70.0, 6.5, 4, "tall"), (176.0, 96.0, 5.0, 3, "dense")]  # x, z, spread, count, family
THICKETS = [(22.0, 214.0, 6.0, 5), (150.0, 228.0, 5.0, 4), (70.0, 186.0, 4.0, 3), (190.0, 128.0, 5.0, 4)]  # x, z, spread, bushes
KEEP = {"stone": (1.1, 0.35), "boulder": (0.9, 0.4), "pebbles": (9.0, 0.25), "tuft": (9.0, 0.35), "bush": (0.6, 0.8)}

OPENING_VIEW = (105.0, 126.0, 200.0)


def build(level):
    w = World(level)
    w.ground()
    w.paint()
    w.middle()
    w.roads()
    w.symmetric()
    w.rim()
    w.symmetric()
    w.props()
    level.view = OPENING_VIEW
    level.camera = "behind"
    level.field = FIELD
    level.zoom = ZOOM
    level.ground_rule = w.bare_top
    w.check()


def twin(x, z):
    """The half-turned spot of (x, z) about the centre."""
    return 2.0 * CENTRE[0] - x, 2.0 * CENTRE[1] - z


def node(x, z):
    """(row, column) of the height grid's node nearest to (x, z)."""
    return int(round((z - ORIGIN[1]) / HEIGHT_CELL)), int(round((x - ORIGIN[0]) / HEIGHT_CELL))


def dice(x, z):
    """A fixed draw in [0, 1) for a spot."""
    v = math.sin(x * 12.9898 + z * 78.233) * 43758.5453
    return v - math.floor(v)


class World:
    def __init__(self, level):
        self.level = level
        self.X, self.Z = level.grid_xz()
        self.loop = self.outline()
        self.s = signed_distance(level, land_mask(level, self.loop))  # metres inside the field's edge, negative on the slopes

    @staticmethod
    def outline():
        """The foot of the rim, a point a metre, the field on the left: valley_01's round-cornered rectangle RIM_WIDTH inside
        the level's edge, wandering, and then averaged with its own half-turned twin (the point half a loop on)."""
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
        loop = wander(loop, seed=2930, slow=1.1 * half, fast=1.1 * half, slow_size=30.0, fast_size=7.0)
        turned = 2.0 * np.array(CENTRE) - np.roll(loop, -n // 2, axis=0)
        loop = (loop + turned) / 2.0
        lo, hi = np.array(ORIGIN) + RIM_WIDTH[0], np.array(ORIGIN) + np.array(SIZE) - RIM_WIDTH[0]
        return np.clip(loop, lo, hi)

    def near(self, p):
        return np.hypot(self.X - p[0], self.Z - p[1])

    def noise(self, name, size, octaves=3):
        return lf.fbm(self.X, self.Z, lf.Rand(2931, name).seed(), size, octaves)

    def pad(self, hq):
        """1 on the flat pad round `hq`, 0 from PAD[2] metres beyond it."""
        a, b, blend = PAD
        out = np.hypot(np.maximum(np.abs(self.X - hq[0]) - a, 0.0), np.maximum(np.abs(self.Z - hq[1]) - b, 0.0))
        return 1.0 - smoothstep(0.0, blend, out)

    def symmetric(self):
        """Heights and paint averaged with their half-turned copy: the grid's node (j, i) and (nz-1-j, nx-1-i) are twins."""
        level = self.level
        level.height[...] = (level.height + level.height[::-1, ::-1]) / 2.0
        level.ground[...] = (level.ground + level.ground[::-1, ::-1]) / 2.0

    # -- height -----------------------------------------------------------------------------------------------

    def ground(self):
        level, s = self.level, self.s
        inland = smoothstep(-2.0, 14.0, s)
        rises = 1.4 * np.tanh(self.noise("rises", 60.0, 3) / 0.42) + 0.3
        flat = np.maximum(self.pad(HQ_SOUTH), self.pad(HQ_NORTH))
        calm = 1.0 - flat
        level.raise_grid(PLAIN + np.clip(rises, -0.8, None) * inland * calm)
        lf.swells(level, seed=2932, amplitude=0.22)
        # The pads: level at PLAIN, blending out into the swells.
        level.raise_grid(level.height + (PLAIN - level.height) * flat, "set")

    def middle(self):
        kind, x, z, rot, scale = MASSIF
        lf.massif_outcrop(self.level, x, z, kind=kind, rot=rot, scale=scale, seed=2933)

    # -- paint ----------------------------------------------------------------------------------------------------

    def paint(self):
        level = self.level
        lf.earth_patches(level, seed=2934, cover=0.08, dry=0.22)
        level.paint_grid("grass_dry", 0.55 * smoothstep(0.08, 0.22, self.noise("meadows", 48.0, 3)) * smoothstep(-0.25, 0.1, self.noise("meadow strokes", 5.0, 2)))
        level.paint_grid("grass", 0.7 * smoothstep(0.12, 0.3, self.noise("fresh", 36.0, 2)))
        # The yards: packed earth round each HQ, fraying out, driven light in front of it.
        for hq, ahead in ((HQ_SOUTH, -1.0), (HQ_NORTH, 1.0)):
            a, b = YARD
            d = np.hypot((self.X - hq[0]) / a, (self.Z - hq[1]) / b) + 0.35 * self.noise("yard", 7.0, 3) + 0.12 * self.noise("yard fine", 2.6, 2)
            level.paint_grid("earth", 0.85 * (1.0 - smoothstep(0.75, 1.15, d)))
            front = np.hypot((self.X - hq[0]) / 9.0, (self.Z - hq[1] - ahead * 14.0) / 6.0) + 0.3 * self.noise("yard front", 4.0, 3)
            level.paint_grid("path", 0.6 * (1.0 - smoothstep(0.6, 1.1, front)))

    def roads(self):
        for i, (name, pts) in enumerate(ROADS_SOUTH.items()):
            lf.path(self.level, pts, ROAD_WIDTH, seed=2940 + i)
            lf.path(self.level, [twin(x, z) for x, z in pts], ROAD_WIDTH, seed=2950 + i)

    # -- the rim ------------------------------------------------------------------------------------------------

    def rim(self):
        """valley_01's border: one steep face from the outline up to a flat top at the level's edge, a few metres further.
        The top is level over long stretches: the highest foot near by plus RIM_LEAST."""
        level = self.level
        line = np.vstack([self.loop, self.loop[:1]])
        F = lf._LineField(lf._Patch(level, *ORIGIN, ORIGIN[0] + SIZE[0], ORIGIN[1] + SIZE[1]), line, 60.0, blur=False)
        e = self.rim_e = -self.s
        ground = level.height + RIM_APRON * smoothstep(13.0, 0.0, self.s)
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

    def bare_top(self, gb):
        """The rim's top stays rock where a stone stands in its own earth: over half rock stops every unit (navgrid.js)."""
        weak = (self.rim_e > 0.4) & (gb[..., 7] < 160)
        out = gb.astype(np.int64)
        rest = np.maximum(255 - out[..., 7], 1)
        small = out * (255 - 160) // rest[..., None]
        small[..., 7] = 0
        small[..., 7] = 255 - small.sum(axis=2)
        return np.where(weak[..., None], small, out).astype(gb.dtype)

    # -- props -----------------------------------------------------------------------------------------------------

    def props(self):
        level = self.level
        level.base("bay", *HQ_SOUTH, 12)
        level.base("massif", *HQ_NORTH, 12)
        for x, z, rot, what in ROCKS:
            self.rock(x, z, rot, what)
            self.rock(*twin(x, z), rot + math.pi, what)
        for i, (x, z, spread, count, family) in enumerate(PINES):
            spots = self.pines(2 * i, x, z, spread, count, family)
            self.pines(2 * i + 1, *twin(x, z), spread, count, family, spots=[twin(px, pz) for px, pz, *_ in spots])
        self.thickets()
        self.rim_stones()
        level.props = [p for p in level.props if p["blocks"] or self.worth(p["kind"], p["x"], p["z"], p["scale"])]
        level.detail_rule = self.detail_rule

    def put(self, kind, x, z, rot=0.0, scale=1.0, tint=None, lift=0.0):
        p = self.level.place(kind, x, z, rot % (2.0 * math.pi), scale, tint, lift=lift)
        assert p is not None, f"{kind} at ({x:.1f}, {z:.1f}) stands on a road"
        return p

    def rock(self, x, z, rot, what):
        """One rock group: the rock on a levelled seat, boulders and stones at its foot."""
        level = self.level
        kind, scale = what
        r = lf.Rand(2960, "rock", float(x), float(z))
        hl, hw = lf.TORS[kind][:2]
        hl, hw = hl * scale, hw * scale
        lf._seat(level, x, z, rot, hl, hw)
        self.put(kind, x, z, rot, scale)
        d = self.near((x, z))
        level.paint_grid("earth", 0.6 * (1.0 - smoothstep(hl * 0.8, hl * 1.7, d + 2.0 * self.noise("rock foot", 4.0, 2))))
        for kinds, n, lo, hi, s0, s1 in ((lf.BOULDERS, 2, 1.0, 1.3, 0.7, 1.1), (lf.STONES, 7, 1.0, 2.0, 0.8, 1.7)):
            for _ in range(n):
                a, q = r.angle(), r.uniform(lo, hi)
                lf._place(level, r.choice(kinds), x + hl * q * math.cos(a), z + hl * q * math.sin(a), r.angle(), r.uniform(s0, s1), None, 0.8)

    def pines(self, i, x, z, spread, count, family, spots=None):
        """A few pines round a point, 4 m or more apart, taller in the middle, with bushes. With `spots` (the twin group's
        trunks, half-turned) the trees stand exactly there, so both groups block alike. Returns [(x, z, kind, rot, scale)]."""
        level = self.level
        r = lf.Rand(2970 + i, "pines")
        placed = []
        if spots is None:
            for _ in range(4000):
                if len(placed) == count:
                    break
                a, d = r.angle(), spread * math.sqrt(r.random())
                px, pz = x + d * math.cos(a), z + d * math.sin(a)
                if any(math.hypot(px - q[0], pz - q[1]) < 5.3 for q in placed):
                    continue
                kind, mh = r.choice(lf.PINES[family])
                scale = min(1.12, (16.6 - 3.0 * d / spread + r.uniform(-0.8, 0.8)) / mh)
                rot = r.angle()
                if lf._place(level, kind, px, pz, rot, scale, lf._tint(r, 0.07), 1.0):
                    placed.append((px, pz, kind, rot, scale))
        else:
            for px, pz in spots:
                kind, mh = r.choice(lf.PINES[family])
                d = math.hypot(px - x, pz - z)
                scale = min(1.12, (16.6 - 3.0 * d / spread + r.uniform(-0.8, 0.8)) / mh)
                rot = r.angle()
                assert lf._place(level, kind, px, pz, rot, scale, lf._tint(r, 0.07), 0.0), f"pine twin at ({px:.1f}, {pz:.1f})"
                placed.append((px, pz, kind, rot, scale))
        assert len(placed) == count, f"pine group {i} has {len(placed)} of {count} trees"
        for _ in range(4):
            a, d = r.angle(), spread * r.uniform(0.9, 1.6)
            lf._place(level, r.choice(lf.BUSHES), x + d * math.cos(a), z + d * math.sin(a), r.angle(), r.uniform(0.7, 1.2), lf._tint(r, 0.06), 1.0)
        d = self.near((x, z)) + 4.0 * self.noise("litter", 5.0, 2)
        level.paint_grid("grass", 0.4 * (1.0 - smoothstep(spread * 1.2, spread * 2.0, d)))
        level.paint_grid("earth", 0.4 * (1.0 - smoothstep(spread * 0.6, spread * 1.1, d)) * smoothstep(-0.05, 0.2, self.noise("litter 2", 3.5, 2)))
        return placed

    def thickets(self):
        level, r = self.level, lf.Rand(2980, "thickets")
        for x0, z0, spread, n in THICKETS:
            for x, z in ((x0, z0), twin(x0, z0)):
                for _ in range(n):
                    a, d = r.angle(), spread * r.random() ** 0.8
                    lf._place(level, r.choice(lf.BUSHES), x + d * math.cos(a), z + d * math.sin(a), r.angle(), r.uniform(0.55, 1.35), lf._tint(r, 0.1), 0.6)

    def rim_stones(self):
        """Some large boulders on the crest, more behind the HQs."""
        level, r, loop = self.level, lf.Rand(2981, "rim stones"), self.loop
        out = np.roll(loop, -3, axis=0) - np.roll(loop, 3, axis=0)
        out = np.stack([-out[:, 1], out[:, 0]], axis=1) / np.hypot(out[:, 0], out[:, 1])[:, None]
        behind = 1.0 - np.minimum(smoothstep(40.0, 80.0, np.hypot(loop[:, 0] - HQ_SOUTH[0], loop[:, 1] - HQ_SOUTH[1])),
                                  smoothstep(40.0, 80.0, np.hypot(loop[:, 0] - HQ_NORTH[0], loop[:, 1] - HQ_NORTH[1])))
        t = 6.0
        while t < len(loop) - 8.0:
            k = int(t)
            x, z = loop[k] + out[k] * r.uniform(2.7, 3.7)
            if level.inside(x, z):
                level.place(r.choice(lf.BOULDERS), x, z, r.angle(), 1.1 + 1.2 * r.random() ** 1.5, None, lift=-0.3)
            t += (r.uniform(5.0, 9.0) if r.random() < 0.35 else r.uniform(16.0, 34.0)) if behind[k] > 0.4 else r.uniform(40.0, 70.0)

    def worth(self, kind, x, z, scale):
        """False for the small props on the rim and for some of the rest (the ground paint tells them well enough)."""
        family = kind.split("_")[0]
        if family not in KEEP:
            return True
        if self.rim_e[node(x, z)] > -2.5 and (family != "boulder" or scale < 1.1):
            return False
        big, share = KEEP[family]
        return scale >= big or dice(z, x) < share

    def detail_rule(self, kind, x, z, scale, tint):
        return (kind, scale, tint) if self.worth(kind, x, z, scale) else None

    def check(self):
        blocking = [p for p in self.level.props if p["blocks"]]
        print(f"{NAME}: {len(self.level.props)} props by hand, {len(blocking)} of them block")
