"""The level pipeline's library: a hand-built level as numpy grids, the stamp API the kit
landforms write through, and the exporter that writes a level folder in the format of
src/world/level.js (read that file's header for the format; this file follows it exactly).

Pure Python with numpy and zlib, no bpy: it runs inside Blender (the canonical build,
tools/blender/build_level.py) and in any Python with numpy.

Coordinates: metres, Y up, x east, z south (the camera looks along -z). A grid node (ix, iz)
sits at (min_x + ix * cell, min_z + iz * cell); a grid over a level of width W has
W / cell + 1 nodes along x (the same along z). Grids are numpy arrays indexed [iz, ix].

    level = Level(name, origin=(min_x, min_z), size=(width, depth), sun=(x, y, z))
    level.height         float64 (nz, nx), metres, 0.5 m cell, starts at 0
    level.ground         float64 (nz, nx, 8), 0.5 m cell, weights in GROUND order, starts as
                         grass 1; any non-negative weights, normalised to 255 at export
    level.props, level.decals, level.bases   lists of dicts, in the order they were added

Stamps (each touches the nodes within `radius` of (x, z) only):
    level.raise_(fn, x, z, radius, mode)      fn(dx, dz) -> metres; modes 'add' (height += v),
                                              'max', 'min' (keep the higher or lower of the
                                              height and v) and 'set' (height = v)
    level.paint(channel, fn, x, z, radius, mode)
                                              fn(dx, dz) -> weight w, clipped to 0..1; 'add'
                                              (the default) lays the channel over the ground
                                              with opacity w: ground = ground * (1 - w) +
                                              channel * w, so w = 1 replaces the texel; 'set'
                                              makes the channel's share exactly w, the other
                                              channels sharing 1 - w in their proportions
                                              (grass takes it when they are all 0)
    `fn` is called once per stamp with numpy arrays dx, dz (offsets of the nodes from (x, z),
    in metres) and must be vectorised (numpy functions, not math.*); a scalar result is
    broadcast. Where it returns NaN the node is left alone, so a stamp can have any shape
    inside its radius.
    level.raise_grid(values, mode), level.paint_grid(channel, w, mode)
                                              the same over the whole grid, from (nz, nx) arrays
                                              (NaN = leave alone); level.grid_xz() gives the
                                              node coordinates for building them
    distance_to(mask, cell, cap)              metres from every node to the nearest True node
                                              of a mask (e.g. level.height < 0 for the sea)
    level.place(kind, x, z, rot, scale, tint=None)   a prop; rot in radians about Y. Its y is
                                              the ground under it, sampled again at export from
                                              the exported height grid (bilinear, as
                                              sampleHeight in level.js does), so stamps after
                                              place() never leave a prop floating or sunk
    level.decal(kind, x, z, rot, w, d)        a decal w x d metres, rot in radians about Y
    level.base(kind, x, z, start_radius)      'bay' or 'massif', exactly one of each

Steps after build (tools/blender/build_level.py runs them in this order):
    level.erode()          Task 14 fills it in; a no-op here
    level.fill_detail()    Task 8 fills it in; a no-op here
    level.bake()           bake.png from the terrain alone: sun visibility, sky visibility,
                           sun-clear height (bake_visibility)
    level.export(folder)   writes level.json, height.u16, ground_a.png, ground_b.png,
                           bake.png, shore.png, props.json, decals.json

Prop footprints (PROP_FAMILIES): the radius written to props.json is the family's radius at
scale 1 times the prop's scale; trees and rock formations block the tank (radius +
TANK_RADIUS), the rest does not (the same rule as propBlocks in level.js).

Multi-boulder kinds (COLLIDERS): a rock pile is far from round (rock_tor_a is about 19 x 11 m),
so props of these kinds also get "colliders" in props.json: [[dx, dz, r], ...] at scale 1 in
the prop's own frame (level.js turns them by rot and scales them; navgrid blocks each circle +
TANK_RADIUS). Their "radius" is then the bounding radius of those circles times scale, not the
family's. The table was measured from the kit GLBs (assets/models, Task 6): every boulder of a
pile carries its own _PART number, so per part the x/z bounding circle of its vertices was
taken (boulders resting on others, lowest vertex above 0, were left out), the closest pairs
merged into enclosing circles until at most 6 remained, and the radii inset to 0.85 so the
tank may brush the rounded flanks. Re-measure when the models change.

    family        radius at scale 1   blocks   footprint it stands for
    pine_         0.5 m               yes      the trunk (crowns overhang, the tank passes under)
    rock_tor_     4.0 m               yes      granite pile (but see COLLIDERS)
    rock_coast_   3.0 m               yes      coastal rock (but see COLLIDERS)
    bush_         0.9 m               no       bush, about 1.8 m across
    boulder_      0.8 m               no       loose boulder, 1 to 2 m
    stone_        0.3 m               no
    tuft_         0.3 m               no
    pebbles_      0.2 m               no
    rubble_       0.5 m               no

Determinism: nothing here reads the clock or an unseeded random source; files are written
with fixed key order, fixed rounding and PNGs without metadata chunks, compressed with zlib
level 9 and the Up filter on every row, so building twice gives byte-identical files (with
the same zlib; Blender's is canonical).
"""

import json
import math
import os
import struct
import zlib

import numpy as np

LEVEL_FORMAT = "team-tanky-level"
LEVEL_VERSION = 1
GROUND = ["grass", "grass_dry", "earth", "path", "mud", "sand", "sand_wet", "rock"]

HEIGHT_CELL = 0.5
HEIGHT_STEP = 0.01
GROUND_CELL = 0.5
BAKE_CELL = 0.5
BAKE_CLEAR_STEP = 0.1
SHORE_CELL = 1.0
SHORE_UNIT = 0.5  # metres per unit of shore.png
SEA_LEVEL = 0.0  # the water surface; the shore map's waterline is where the ground crosses it

DEFAULT_SUN = (0.62, 0.40, -0.67)  # towards the sun; normalised on export

# The bake (bake_visibility). The sun disk's angular width: the penumbra spans this angle,
# centred on the sun's elevation (about 3 degrees: a soft, painted shadow edge).
SUN_SOFT_ANGLE = math.radians(3.0)
SKY_DIRECTIONS = 16
SKY_RADIUS = 40.0  # metres; terrain further away does not darken the sky term
SKY_FADE = 0.5  # occluders fade out between SKY_FADE * SKY_RADIUS and SKY_RADIUS
# Distances (metres) sampled along each sky direction: every half metre near, sparser far.
SKY_DISTANCES = (0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 7.5, 9.0, 11.0, 13.0, 15.5, 18.0,
                 21.0, 24.5, 28.0, 32.0, 36.0, 40.0)
# Occlusion gain, tuned on test_patch (G of 255): open plain 251 to 255, the 0.8 m mud low
# about 213, the lower flank of the 12 m hill about 194, the foot of the 14 m massif about 156.
SKY_GAIN = 3.5
# Every sky sample is lowered by this many metres, so the height file's 0.01 m steps do not
# draw faint contour lines into the sky term of a plain (they reached 10 of 255 without it).
SKY_TOLERANCE = 0.02

# family prefix -> (radius in metres at scale 1, blocks); see the table in the header.
PROP_FAMILIES = {
    "pine_": (0.5, True),
    "rock_tor_": (4.0, True),
    "rock_coast_": (3.0, True),
    "bush_": (0.9, False),
    "boulder_": (0.8, False),
    "stone_": (0.3, False),
    "tuft_": (0.3, False),
    "pebbles_": (0.2, False),
    "rubble_": (0.5, False),
}

# kind -> [(dx, dz, r), ...] at scale 1; see "Multi-boulder kinds" in the header.
COLLIDERS = {
    "rock_tor_a": [(-7.3, 0.5, 2.3), (-3.8, -0.4, 2.6), (-0.6, 0.5, 4.3), (1.3, -3.4, 3.0), (2.3, 2.6, 2.5),
                   (5.3, -0.4, 3.8)],
    "rock_tor_b": [(-6.2, 0.7, 2.5), (-3.2, -0.1, 2.4), (-0.9, -2.6, 3.0), (-0.2, 2.4, 2.4), (-0.1, -0.6, 2.8),
                   (4.0, 0.2, 3.1)],
    "rock_tor_c": [(-3.4, 0.3, 2.4), (0.0, -0.3, 3.2), (0.7, -2.6, 2.1), (1.2, 2.3, 2.3), (3.4, 0.5, 2.4)],
    "rock_coast_a": [(-5.1, 3.2, 1.0), (-2.5, -1.1, 1.4), (0.1, -0.1, 2.0), (1.1, 2.0, 1.0), (2.8, -0.9, 1.5)],
    "rock_coast_b": [(-3.2, -2.0, 0.9), (0.0, 0.1, 1.8), (2.3, 1.0, 1.2)],
}

BASE_KINDS = ("bay", "massif")
FILES = ("level.json", "height.u16", "ground_a.png", "ground_b.png", "bake.png", "shore.png",
         "props.json", "decals.json")


def prop_family(kind):
    """(radius at scale 1, blocks) for a prop kind, by its prefix; ValueError if unknown."""
    for prefix, spec in PROP_FAMILIES.items():
        if kind.startswith(prefix):
            return spec
    raise ValueError(f"unknown prop kind {kind!r} (known families: {', '.join(PROP_FAMILIES)})")


def smoothstep(a, b, x):
    """0 below a, 1 above b, smooth between; works on numpy arrays and numbers."""
    t = np.clip((np.asarray(x, dtype=np.float64) - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def rotate(dx, dz, rot):
    """Offsets (dx, dz) turned by -rot about Y, into the frame of a stamp turned by rot."""
    c, s = math.cos(rot), math.sin(rot)
    return c * dx - s * dz, s * dx + c * dz


def _cells(size, cell, what):
    n = size / cell
    if abs(n - round(n)) > 1e-9:
        raise ValueError(f"size {size} m is not a whole number of {what} cells ({cell} m)")
    return int(round(n)) + 1


def _num(v, digits=4):
    """A JSON number with fixed rounding; whole numbers are written without a fraction."""
    r = round(float(v), digits)
    if r == 0:
        return 0
    return int(r) if r == int(r) and abs(r) < 1e15 else r


class Level:
    def __init__(self, name, origin, size, sun=DEFAULT_SUN):
        self.name = str(name)
        self.min_x, self.min_z = float(origin[0]), float(origin[1])
        self.width, self.depth = float(size[0]), float(size[1])
        if not (self.width > 0 and self.depth > 0):
            raise ValueError("size must be above 0")
        l = math.sqrt(sum(c * c for c in sun))
        if l == 0:
            raise ValueError("sun must not be zero")
        self.sun = tuple(c / l for c in sun)
        self.nx = _cells(self.width, HEIGHT_CELL, "height")
        self.nz = _cells(self.depth, HEIGHT_CELL, "height")
        _cells(self.width, SHORE_CELL, "shore")
        _cells(self.depth, SHORE_CELL, "shore")
        self.height = np.zeros((self.nz, self.nx), dtype=np.float64)
        self.ground = np.zeros((self.nz, self.nx, len(GROUND)), dtype=np.float64)
        self.ground[:, :, 0] = 1.0
        self.bake_rgba = None
        self.props = []
        self.decals = []
        self.bases = []

    # -- grids -------------------------------------------------------------

    def grid_xz(self):
        """(X, Z): (nz, nx) arrays with the coordinates of the height and ground nodes."""
        xs = self.min_x + np.arange(self.nx) * HEIGHT_CELL
        zs = self.min_z + np.arange(self.nz) * HEIGHT_CELL
        return np.meshgrid(xs, zs)

    def inside(self, x, z):
        return self.min_x <= x <= self.min_x + self.width and self.min_z <= z <= self.min_z + self.depth

    def _window(self, x, z, radius):
        """Slices of the nodes within the square around (x, z), the offsets dx, dz of those
        nodes and the mask of the ones within the radius; None if none lie in the level."""
        if not radius > 0:
            raise ValueError("radius must be above 0")
        c = HEIGHT_CELL
        i0 = max(0, math.ceil((x - radius - self.min_x) / c - 1e-9))
        i1 = min(self.nx - 1, math.floor((x + radius - self.min_x) / c + 1e-9))
        j0 = max(0, math.ceil((z - radius - self.min_z) / c - 1e-9))
        j1 = min(self.nz - 1, math.floor((z + radius - self.min_z) / c + 1e-9))
        if i0 > i1 or j0 > j1:
            return None
        dx = self.min_x + np.arange(i0, i1 + 1) * c - x
        dz = self.min_z + np.arange(j0, j1 + 1) * c - z
        DX, DZ = np.meshgrid(dx, dz)
        within = DX * DX + DZ * DZ <= radius * radius
        return (slice(j0, j1 + 1), slice(i0, i1 + 1)), DX, DZ, within

    @staticmethod
    def _eval(fn, DX, DZ):
        v = np.asarray(fn(DX, DZ), dtype=np.float64)
        return np.broadcast_to(v, DX.shape)

    @staticmethod
    def _apply_height(target, v, mask, mode):
        if mode == "add":
            target[mask] += v[mask]
        elif mode == "max":
            target[mask] = np.maximum(target[mask], v[mask])
        elif mode == "min":
            target[mask] = np.minimum(target[mask], v[mask])
        elif mode == "set":
            target[mask] = v[mask]
        else:
            raise ValueError(f"unknown height mode {mode!r} (add, max, min, set)")

    @staticmethod
    def _apply_paint(target, k, w, mask, mode):
        a = np.clip(w[mask], 0.0, 1.0)[:, None]
        g = np.clip(target[mask], 0.0, None)
        if mode == "add":
            g = g * (1.0 - a)
            g[:, k] += a[:, 0]
        elif mode == "set":
            g[:, k] = 0.0
            rest = g.sum(axis=1, keepdims=True)
            g[rest[:, 0] <= 0, 0] = 1.0  # nothing else there: the rest is grass
            g = g / np.maximum(g.sum(axis=1, keepdims=True), 1e-300) * (1.0 - a)
            g[:, k] += a[:, 0]
        else:
            raise ValueError(f"unknown paint mode {mode!r} (add, set)")
        target[mask] = g

    @staticmethod
    def _channel(channel):
        if isinstance(channel, str):
            if channel not in GROUND:
                raise ValueError(f"unknown ground {channel!r} (known: {', '.join(GROUND)})")
            return GROUND.index(channel)
        if not 0 <= int(channel) < len(GROUND):
            raise ValueError(f"ground channel {channel} out of range")
        return int(channel)

    def raise_(self, fn, x, z, radius, mode="add"):
        """Height stamp: fn(dx, dz) -> metres on every node within radius of (x, z)."""
        win = self._window(x, z, radius)
        if win is None:
            return
        sl, DX, DZ, within = win
        v = self._eval(fn, DX, DZ)
        mask = within & np.isfinite(v)
        target = self.height[sl]
        self._apply_height(target, v, mask, mode)

    def paint(self, channel, fn, x, z, radius, mode="add"):
        """Ground stamp: fn(dx, dz) -> weight of `channel` on every node within radius."""
        k = self._channel(channel)
        win = self._window(x, z, radius)
        if win is None:
            return
        sl, DX, DZ, within = win
        w = self._eval(fn, DX, DZ)
        mask = within & np.isfinite(w)
        target = self.ground[sl]
        self._apply_paint(target, k, w, mask, mode)

    def raise_grid(self, values, mode="add"):
        """Height over the whole grid from an (nz, nx) array; NaN leaves a node alone."""
        v = np.broadcast_to(np.asarray(values, dtype=np.float64), self.height.shape)
        self._apply_height(self.height, v, np.isfinite(v), mode)

    def paint_grid(self, channel, w, mode="add"):
        """Paint over the whole grid from an (nz, nx) array of weights; NaN leaves a node alone."""
        k = self._channel(channel)
        w = np.broadcast_to(np.asarray(w, dtype=np.float64), self.height.shape)
        self._apply_paint(self.ground, k, w, np.isfinite(w), mode)

    def sample_height(self, x, z, grid=None):
        """Ground height at (x, z) exactly as sampleHeight in level.js and as the game draws it:
        each cell split into two triangles along its (i + 1, j)-(i, j + 1) diagonal, linear
        inside each (outside the grid: the lowest node)."""
        d = self.height if grid is None else grid
        nz, nx = d.shape
        u = (x - self.min_x) / HEIGHT_CELL
        v = (z - self.min_z) / HEIGHT_CELL
        if not (0 <= u <= nx - 1 and 0 <= v <= nz - 1):
            return float(d.min())
        i = min(nx - 2, math.floor(u))
        j = min(nz - 2, math.floor(v))
        fu, fv = u - i, v - j
        b, c = float(d[j, i + 1]), float(d[j + 1, i])
        if fu + fv <= 1.0:
            a = float(d[j, i])
            return a + (b - a) * fu + (c - a) * fv
        e = float(d[j + 1, i + 1])
        return e + (c - e) * (1.0 - fu) + (b - e) * (1.0 - fv)

    # -- things on the ground ---------------------------------------------

    def place(self, kind, x, z, rot=0.0, scale=1.0, tint=None):
        """Places a prop; returns its dict (y is the ground now; export samples it again)."""
        radius, blocks = prop_family(kind)
        if not self.inside(x, z):
            raise ValueError(f"prop {kind} at ({x}, {z}) lies outside the level")
        if not scale > 0:
            raise ValueError("scale must be above 0")
        tint = (1.0, 1.0, 1.0) if tint is None else tuple(float(c) for c in tint)
        if len(tint) != 3:
            raise ValueError("tint must be three numbers")
        colliders = COLLIDERS.get(kind)
        if colliders:
            radius = max(math.hypot(dx, dz) + r for dx, dz, r in colliders)
        p = {
            "id": len(self.props) + 1, "kind": kind, "x": float(x), "y": self.sample_height(x, z),
            "z": float(z), "rot": float(rot), "scale": float(scale), "tint": tint,
            "radius": radius * scale, "blocks": blocks,
        }
        if colliders:
            p["colliders"] = [list(c) for c in colliders]
        self.props.append(p)
        return p

    def decal(self, kind, x, z, rot, w, d):
        if not self.inside(x, z):
            raise ValueError(f"decal {kind} at ({x}, {z}) lies outside the level")
        if not (w > 0 and d > 0):
            raise ValueError("decal w and d must be above 0")
        dec = {"id": len(self.decals) + 1, "kind": str(kind), "x": float(x), "z": float(z),
               "rot": float(rot), "w": float(w), "d": float(d)}
        self.decals.append(dec)
        return dec

    def base(self, kind, x, z, start_radius):
        if kind not in BASE_KINDS:
            raise ValueError(f"base kind must be 'bay' or 'massif', not {kind!r}")
        if any(b["kind"] == kind for b in self.bases):
            raise ValueError(f"there is already a {kind} base")
        if not self.inside(x, z):
            raise ValueError(f"base {kind} at ({x}, {z}) lies outside the level")
        if not start_radius > 0:
            raise ValueError("start_radius must be above 0")
        b = {"kind": kind, "x": float(x), "z": float(z), "startRadius": float(start_radius)}
        self.bases.append(b)
        return b

    # -- steps after build ---------------------------------------------------

    def erode(self):
        """Erosion of the height and ground; Task 14 fills it in. A no-op for now."""

    def fill_detail(self):
        """Detail props by deterministic rules; Task 8 fills it in. A no-op for now."""

    def bake(self):
        """The ground visibility bake: bake.png's RGBA from the terrain alone (props are never
        baked), on the exported height (the metres level.js reads back). See bake_visibility."""
        _, _, metres = self.quantized_height()
        sun, sky, clear = bake_visibility(metres, HEIGHT_CELL, self.sun)
        rgba = np.zeros((self.nz, self.nx, 4), dtype=np.uint8)
        rgba[..., 0] = np.floor(sun * 255.0 + 0.5)
        rgba[..., 1] = np.floor(sky * 255.0 + 0.5)
        rgba[..., 2] = np.minimum(np.floor(clear / BAKE_CLEAR_STEP + 0.5), 255)
        rgba[..., 3] = 255
        self.bake_rgba = rgba

    # -- export ----------------------------------------------------------------

    def quantized_height(self):
        """(min, values uint16, metres float64 exactly as level.js reads them back)."""
        h = self.height
        if not np.all(np.isfinite(h)):
            raise ValueError("the height grid has NaN or infinite values")
        lo = round(math.floor(float(h.min()) / HEIGHT_STEP + 1e-9) * HEIGHT_STEP, 2)
        q = np.floor((h - lo) / HEIGHT_STEP + 0.5)
        if q.max() > 65535:
            raise ValueError(f"height range {float(h.max()) - lo:.2f} m is more than 655.35 m")
        q = q.astype(np.uint16)
        # level.js: Float32Array(min + value * step), computed in doubles and stored as float32.
        metres = (lo + q.astype(np.float64) * HEIGHT_STEP).astype(np.float32).astype(np.float64)
        return lo, q, metres

    def ground_bytes(self):
        """(nz, nx, 8) uint8 weights summing to exactly 255 per texel (largest remainder;
        ties go to the lower channel). Negative weights count as 0; an empty texel is grass."""
        g = np.clip(self.ground, 0.0, None)
        s = g.sum(axis=2, keepdims=True)
        empty = s[..., 0] <= 0
        g = np.where(empty[..., None], np.eye(len(GROUND))[0], g)
        s = np.where(empty[..., None], 1.0, s)
        w = g / s * 255.0
        fl = np.floor(w)
        short = (255 - fl.sum(axis=2)).astype(np.int64)  # 0..7
        order = np.argsort(-(w - fl), axis=2, kind="stable")
        rank = np.argsort(order, axis=2, kind="stable")  # each channel's place in that order
        out = fl + (rank < short[..., None])
        out = out.astype(np.uint8)
        assert np.all(out.sum(axis=2, dtype=np.int64) == 255)
        return out

    def shore_bytes(self, metres):
        """shore.png's R: signed distance to the waterline (where the ground crosses SEA_LEVEL)
        on the 1 m grid, 128 + distance / 0.5 m, positive on land, clamped to 0..255.
        Distances come from an exact Euclidean distance on the 0.5 m height grid between land
        and sea nodes, less half a cell (the waterline lies between the two)."""
        land = metres >= SEA_LEVEL
        cap = 130 * SHORE_UNIT  # beyond the 0..255 range
        to_sea = distance_to(~land, HEIGHT_CELL, cap)
        to_land = distance_to(land, HEIGHT_CELL, cap)
        half = HEIGHT_CELL / 2
        signed = np.where(land, to_sea - half, -(to_land - half))
        units = np.floor(signed / SHORE_UNIT + 0.5)
        units = np.where(land, np.maximum(units, 1), np.minimum(units, -1))
        r = np.clip(128 + units, 0, 255).astype(np.uint8)
        step = int(round(SHORE_CELL / HEIGHT_CELL))
        return r[::step, ::step]

    def export(self, folder):
        """Writes the level folder (see FILES); returns the list of paths written."""
        if len(self.bases) != 2:
            raise ValueError(f"a level needs exactly two bases (one bay, one massif), not {len(self.bases)}")
        if self.bake_rgba is None:
            raise ValueError("bake() has not run")
        os.makedirs(folder, exist_ok=True)
        lo, q, metres = self.quantized_height()
        gb = self.ground_bytes()
        shore = self.shore_bytes(metres)
        snz, snx = shore.shape
        if (snx, snz) != (_cells(self.width, SHORE_CELL, "shore"), _cells(self.depth, SHORE_CELL, "shore")):
            raise AssertionError("shore grid size")
        shore_rgba = np.empty((snz, snx, 4), dtype=np.uint8)
        shore_rgba[..., 0] = shore
        shore_rgba[..., 1] = shore
        shore_rgba[..., 2] = shore
        shore_rgba[..., 3] = 255

        meta = {
            "format": LEVEL_FORMAT,
            "version": LEVEL_VERSION,
            "name": self.name,
            "origin": [_num(self.min_x), _num(self.min_z)],
            "size": [_num(self.width), _num(self.depth)],
            "sun": [_num(c, 6) for c in self.sun],
            "height": {"file": "height.u16", "cell": HEIGHT_CELL, "nx": self.nx, "nz": self.nz,
                       "min": lo, "step": HEIGHT_STEP},
            "ground": {"files": ["ground_a.png", "ground_b.png"], "cell": GROUND_CELL,
                       "nx": self.nx, "nz": self.nz, "channels": list(GROUND)},
            "bake": {"file": "bake.png", "cell": BAKE_CELL, "nx": self.nx, "nz": self.nz,
                     "clearStep": BAKE_CLEAR_STEP},
            "shore": {"file": "shore.png", "cell": _num(SHORE_CELL), "nx": snx, "nz": snz,
                      "unit": SHORE_UNIT},
            "props": "props.json",
            "decals": "decals.json",
            "bases": [{"kind": b["kind"], "x": _num(b["x"]), "z": _num(b["z"]),
                       "startRadius": _num(b["startRadius"])} for b in self.bases],
        }

        props = []
        for p in self.props:
            x, z = _num(p["x"]), _num(p["z"])
            props.append({
                "id": p["id"], "kind": p["kind"], "x": x,
                "y": _num(self.sample_height(x, z, metres)), "z": z,
                "rot": _num(p["rot"], 5), "scale": _num(p["scale"]),
                "tint": [_num(c) for c in p["tint"]], "radius": _num(p["radius"]),
                "blocks": p["blocks"],
            })
            if "colliders" in p:
                props[-1]["colliders"] = [[_num(v) for v in c] for c in p["colliders"]]
        decals = [{"id": d["id"], "kind": d["kind"], "x": _num(d["x"]), "z": _num(d["z"]),
                   "rot": _num(d["rot"], 5), "w": _num(d["w"]), "d": _num(d["d"])} for d in self.decals]

        out = {
            "level.json": (json.dumps(meta, indent=2) + "\n").encode("utf-8"),
            "height.u16": q.astype("<u2").tobytes(),
            "ground_a.png": png_rgba(gb[..., 0:4]),
            "ground_b.png": png_rgba(gb[..., 4:8]),
            "bake.png": png_rgba(self.bake_rgba),
            "shore.png": png_rgba(shore_rgba),
            "props.json": _json_list("props", props),
            "decals.json": _json_list("decals", decals),
        }
        written = []
        for name in FILES:
            path = os.path.join(folder, name)
            with open(path, "wb") as f:
                f.write(out[name])
            written.append(path)
        return written


def _json_list(key, items):
    """{"key": [...]} with one item per line, so diffs show which item changed."""
    if not items:
        return ('{"%s": []}\n' % key).encode("utf-8")
    body = ",\n".join("  " + json.dumps(it) for it in items)
    return ('{"%s": [\n%s\n]}\n' % (key, body)).encode("utf-8")


def distance_to(target, cell, cap):
    """Euclidean distance in metres from every node to the nearest True node of `target`,
    exact up to `cap` metres and `cap` beyond it (or when there is no target)."""
    nz, nx = target.shape
    big = 1e9
    # Along x: distance in cells to the nearest target in the same row (two sweeps).
    gx = np.where(target, 0.0, big)
    for i in range(1, nx):
        gx[:, i] = np.minimum(gx[:, i], gx[:, i - 1] + 1)
    for i in range(nx - 2, -1, -1):
        gx[:, i] = np.minimum(gx[:, i], gx[:, i + 1] + 1)
    k = int(math.ceil(cap / cell))
    g2 = np.minimum(gx, k + 1) ** 2
    # Along z: the best row within k cells (exact Euclidean distance up to k cells).
    d2 = g2.copy()
    for dz in range(1, min(k, nz - 1) + 1):
        add = dz * dz
        np.minimum(d2[dz:], g2[:-dz] + add, out=d2[dz:])
        np.minimum(d2[:-dz], g2[dz:] + add, out=d2[:-dz])
    return np.minimum(np.sqrt(d2) * cell, cap)


class _Shifter:
    """Bilinear samples of a grid shifted by a constant offset: at(ox, oz)[j, i] is the grid
    at node (i + ox, j + oz), in cells. Beyond the grid the ground is OFF_GRID metres deep, so
    it never occludes anything (a sample that mixes in an off-grid node is that deep too)."""

    OFF_GRID = -1e6

    def __init__(self, h, margin):
        self.nz, self.nx = h.shape
        self.m = int(margin) + 2
        self.p = np.full((self.nz + 2 * self.m, self.nx + 2 * self.m), self.OFF_GRID)
        self.p[self.m:self.m + self.nz, self.m:self.m + self.nx] = h

    def at(self, ox, oz):
        i0, j0 = math.floor(ox), math.floor(oz)
        fx, fz = ox - i0, oz - j0
        if max(abs(i0), abs(j0)) + 1 >= self.m:
            raise ValueError("offset beyond the shifter's margin")
        p, m, nz, nx = self.p, self.m, self.nz, self.nx
        a = p[m + j0:m + j0 + nz, m + i0:m + i0 + nx]
        b = p[m + j0:m + j0 + nz, m + i0 + 1:m + i0 + 1 + nx]
        c = p[m + j0 + 1:m + j0 + 1 + nz, m + i0:m + i0 + nx]
        d = p[m + j0 + 1:m + j0 + 1 + nz, m + i0 + 1:m + i0 + 1 + nx]
        top = a + (b - a) * fx
        return top + (c + (d - c) * fx - top) * fz


def bake_visibility(h, cell, sun):
    """The ground visibility of a height grid h (nz, nx; metres, node spacing `cell`) from the
    terrain alone, for the direction towards the sun `sun` (unit, y > 0). Returns float64
    (nz, nx) grids (sun, sky, clear):

    sun    0..1, the terrain's cast shadow towards the sun. One march per node towards the sun
           (steps of `cell` metres, bilinear samples) finds the horizon: the steepest
           elevation angle of the terrain seen in that direction. The sun is a disk of
           SUN_SOFT_ANGLE across: visibility is smoothstep over that angle around the sun's
           elevation, so a fixed angle gives a penumbra that widens with the distance to the
           occluder. No N.L term: the renderer multiplies N.L live, from the live height.
    clear  metres above the ground at which the hard sun ray (through the disk's centre)
           clears the terrain: max over the march of (terrain - (ground + rise * distance)),
           0 where the ground is lit. Visibility only grows with height, so one number per
           column is exact; props take lit = smoothstep(clear - s, clear + s, y - ground).
    sky    0..1, how much of the sky the terrain hides from the point: in SKY_DIRECTIONS
           directions out to SKY_RADIUS metres (far samples fade out, so a hill does not pop
           in at the radius) the horizon's elevation above the ground's own tangent plane;
           occlusion = mean over directions of sin(that elevation), sky = 1 / (1 + SKY_GAIN *
           occlusion). Measured from the tangent plane, a plain or an even slope of any tilt
           stays at 1 (the renderer shades the tilt live, from N.y); hollows, creases, the
           lower flanks of hills and the feet of cliffs and banks darken. The gain is tuned,
           not physical: an honest cosine-weighted term barely sees a 0.8 m mud low, and the
           board wants it visibly darker (see SKY_GAIN).
    Deterministic: fixed directions and distances, plain numpy, no random sampling.
    """
    h = np.asarray(h, dtype=np.float64)
    sx, sy, sz = (float(c) for c in sun)
    horiz = math.hypot(sx, sz)
    if not (sy > 0 and horiz > 0):
        raise ValueError("the sun must stand above the horizon and not straight overhead")
    ux, uz = sx / horiz, sz / horiz  # unit step towards the sun, horizontal
    rise = sy / horiz  # tangent of the sun's elevation
    elev = math.atan(rise)
    half = SUN_SOFT_ANGLE / 2
    if not elev - half > 0:
        raise ValueError("the sun stands too low for the bake")

    top, bottom = float(h.max()), float(h.min())
    sun_reach = (top - bottom) / math.tan(elev - half)  # beyond it no terrain reaches the soft ray
    steps = int(math.ceil(sun_reach / cell))
    shifter = _Shifter(h, max(steps, SKY_RADIUS / cell) + 1)

    # Sun: steepest tangent towards the sun, and the hard ray's clearance.
    steepest = np.full(h.shape, -np.inf)
    clear = np.zeros(h.shape)
    for k in range(1, steps + 1):
        d = k * cell
        rel = shifter.at(ux * k, uz * k) - h
        np.maximum(steepest, rel / d, out=steepest)
        np.maximum(clear, rel - rise * d, out=clear)
    horizon = np.arctan(steepest)  # -pi/2 where nothing was found
    sun_vis = smoothstep(-half, half, elev - horizon)

    # Sky: in each of SKY_DIRECTIONS directions the horizon's elevation above the ground's
    # own tangent plane (the slope along that direction, from central differences over
    # +-1 m), faded towards SKY_RADIUS; a plane of any tilt occludes nothing.
    pad = np.pad(h, 2, mode="edge")
    gx = (pad[2:-2, 4:] - pad[2:-2, :-4]) / (4.0 * cell)
    gz = (pad[4:, 2:-2] - pad[:-4, 2:-2]) / (4.0 * cell)
    occlusion = np.zeros(h.shape)
    for a in range(SKY_DIRECTIONS):
        ang = 2.0 * math.pi * (a + 0.5) / SKY_DIRECTIONS
        dx, dz = math.cos(ang), math.sin(ang)
        plane = np.arctan(gx * dx + gz * dz)  # the tangent plane's elevation that way
        best = np.zeros(h.shape)
        for d in SKY_DISTANCES:
            rise_d = shifter.at(dx * d / cell, dz * d / cell) - h - SKY_TOLERANCE
            above = np.arctan(rise_d / d) - plane
            fade = 1.0 - float(smoothstep(SKY_FADE * SKY_RADIUS, SKY_RADIUS, d))
            np.maximum(best, fade * np.sin(np.clip(above, 0.0, None)), out=best)
        occlusion += best
    occlusion /= SKY_DIRECTIONS
    sky_vis = 1.0 / (1.0 + SKY_GAIN * occlusion)
    return sun_vis, sky_vis, clear


def _png_chunk(kind, data):
    head = kind.encode("ascii")
    return struct.pack(">I", len(data)) + head + data + struct.pack(">I", zlib.crc32(head + data) & 0xFFFFFFFF)


def png_rgba(rgba):
    """An 8-bit RGBA PNG (colour type 6) of an (h, w, 4) uint8 array, rows from the top:
    IHDR, one IDAT (Up filter on every row, zlib level 9), IEND; no other chunks."""
    a = np.ascontiguousarray(rgba, dtype=np.uint8)
    h, w, c = a.shape
    if c != 4:
        raise ValueError("png_rgba needs 4 channels")
    rows = a.reshape(h, w * 4)
    up = rows.copy()
    up[1:] = rows[1:] - rows[:-1]  # uint8 arithmetic wraps, as the filter wants
    raw = np.empty((h, w * 4 + 1), dtype=np.uint8)
    raw[:, 0] = 2
    raw[:, 1:] = up
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + _png_chunk("IHDR", ihdr)
            + _png_chunk("IDAT", zlib.compress(raw.tobytes(), 9)) + _png_chunk("IEND", b""))
