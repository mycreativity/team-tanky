"""Kit landforms: the shapes a level script stamps into the ground, written through the
level_lib API (tools/blender/level_lib.py). Pure Python with numpy, no bpy, like level_lib.

Every landform shapes the height, paints the ground, and lays the decals and props that
belong to it. All outlines carry organic noise (angular harmonics with random phases plus a
fine wobble), every line is a smoothed spline: no straight edge or regular corner anywhere.

    hill(level, x, z, rot, scale, seed)          rounded hill with soft shoulders and swells
    hill_bank(level, x, z, rot, scale, seed)     a hill whose flank (local +z) breaks open
                                                 into an eroded earth bank
    mud_low(level, x, z, rot, scale, seed)       lobed muddy low, puddles, moss, wet rim
    path(level, points, width, seed)             worn, winding path through the points
    beach(level, shoreline_points, seed)         sand slope to wet sand at the waterline
    coast_slope(level, shoreline_points, seed)   grass running down to the water
    cliff(level, points, height, seed)           a steep rock face, high on the land side
    massif(level, x, z, seed, kind, scale)       the mountain faction's massif: one authored
                                                 massif model on a grassy mound
    massif_outcrop(level, x, z, kind, rot, scale, seed)  a lone massif model (massif_b,
                                                 massif_small) on a low grassy rise
    bay(level, x, z, radius, seed)               deep water pocket with a gentle shore
    tree_group(level, x, z, radius, family, seed, count)  5 to 20 pines by radius (or count,
                                                 5 to 30), bushes and a young tree
    rock_outcrop(level, x, z, seed)              rock pile with stones around; at the
                                                 waterline it becomes coast rocks and boulders
    swells(level, seed, amplitude)               the gentle rolling ground (R1) over a level
    earth_patches(level, seed, cover, dry)       bare earth and dry grass patches (G1, G2)
    cliff_wall(level, mask, seed, min_slope)     cliff kit pieces along steep faces (cliff() calls
                                                 it; coast and genuine cliffs only)
    plateau(level, outline, height, ramps, edge, seed, cliff_share)  raised flattish ground
                                                 behind a cliff, a steep earth bank or both in
                                                 stretches, climbed only by its ramps
    gorge(level, points, depth, width, seed)     a steep-sided ravine with a stream at the bottom
    stream(level, points, width, seed, fords)    a shallow channel below the water, no-go but
                                                 at its fords (stony crossings at mud speed)

Conventions
- rot: radians about Y, as level.place (local +x points to world (cos rot, -sin rot)).
- scale: multiplies every size of a landform, horizontal and vertical alike.
- seed: any int; the same seed gives the same landform. Seeds are hashed with the stamp
  position, so two landforms with the same seed at different places still differ.
- Lines (path, shore, cliff points) are smoothed with a Catmull-Rom spline through the
  points. For shorelines and cliffs the land (the high side) lies on the LEFT when walking
  along the points: a coast running west to east (x growing) has the sea to the south (+z).
  Their effect fades out over the last 15 m at both ends, so a coast that runs off the map
  should have points beyond the level edge, and two sections of one coast should overlap by
  about 15 m.
- Water: the sea plane and the shore map's waterline are at y = 0 (level_lib.SEA_LEVEL);
  navigation treats ground below 0.3 m as water. Plains sit at about 1.5 m.
- Ground paint uses 'add' (lay a channel over the ground with opacity w). Rock above 127 of
  255 blocks the tank; landforms only paint rock that strong where the ground is too steep
  to drive anyway, or hidden under a rock formation.
- Decal kinds are the atlas names (Task 10): puddle_1..6, bare_1..6, bank_1..4, moss_1..4,
  pebbles_1..6, path_edge_1..2, earth_edge_1..2. Orientation: the image's top edge lies on
  the decal's local -z side; landforms turn path_edge and earth_edge decals so the top edge
  (the grass lip in those sheets) points uphill or away from the bare ground. The bank_*
  sheets are painted side-on and are not used (hill_bank paints its face instead).
- Each landform returns a dict with at least "props" and "decals": the ids it added.

Determinism: all randomness comes from Rand (splitmix64 on Python ints) and from the hashed
value noise below (fixed 64-bit integer hashing in numpy); nothing reads the clock, Python's
hash() or numpy's random generators.
"""

import math
import os

import numpy as np

from level_lib import COLLIDERS, HEIGHT_CELL, NAV_MAX_SLOPE, PATH_GRADE_RUN, SEA_LEVEL, prop_family, rotate, smoothstep

TWO_PI = 2.0 * math.pi
_M64 = (1 << 64) - 1

PUDDLES = [f"puddle_{i}" for i in range(1, 7)]
BARE = [f"bare_{i}" for i in range(1, 7)]
MOSS = [f"moss_{i}" for i in range(1, 5)]
PEBBLES = [f"pebbles_{i}" for i in range(1, 7)]
PATH_EDGES = ["path_edge_1", "path_edge_2"]
EARTH_EDGES = ["earth_edge_1", "earth_edge_2"]

# Kit models at scale 1 (measured from assets/models, Task 6).
PINES = {  # kind -> height in metres
    "tall": [("pine_tall_a", 15.5), ("pine_tall_b", 16.4), ("pine_tall_c", 13.9)],
    "dense": [("pine_dense_a", 13.6), ("pine_dense_b", 11.3), ("pine_dense_c", 15.1)],
}
TORS = {  # kind -> (half length along local x, half width along local z, height), metres
    "rock_tor_a": (9.4, 5.5, 8.2),
    "rock_tor_b": (7.8, 4.6, 6.1),
    "rock_tor_c": (5.9, 4.3, 6.3),
}
BUSHES = ["bush_a", "bush_b", "bush_c"]
STONES = ["stone_a", "stone_b", "stone_c"]
BOULDERS = ["boulder_a", "boulder_b"]
TUFTS = ["tuft_a", "tuft_b", "tuft_c"]
RUBBLE = ["rubble_a", "rubble_b"]
PEBBLE_PROPS = ["pebbles_a", "pebbles_b"]
COAST_ROCKS = ["rock_coast_a", "rock_coast_b"]

# Cliff kit pieces (tools/blender/kit/rocks.py, from CC0 scans; cliff_wall below places them
# along steep faces). Their frame: the face looks along local +z, the hill lies behind (-z),
# the base reaches 1 m below local y = 0 (the sink is in the model, so props.json keeps
# y = ground). Sizes at scale 1 in metres (width along local x, height), from rocks.py's
# header, each for faces of a range of heights.
CLIFF_PIECES = {"cliff_b": (10.0, 6.0), "cliff_a": (12.0, 9.0), "cliff_c": (14.0, 11.0)}
CLIFF_BIG = {"cliff_big_b": (20.0, 9.0), "cliff_big_a": (24.0, 13.0)}  # one fused mass each, sunk 1.5 m
CLIFF_TOP = "cliff_top_a"
CLIFF_MODELS = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "assets", "models"))


# -- randomness -----------------------------------------------------------------

def _mix64(z):
    z &= _M64
    z = ((z ^ (z >> 30)) * 0xBF58476D1CE4E5B9) & _M64
    z = ((z ^ (z >> 27)) * 0x94D049BB133111EB) & _M64
    return z ^ (z >> 31)


def _salt(text):
    """A fixed integer for a short ASCII name (no hash(): it changes per process)."""
    v = 0
    for ch in text:
        v = (v * 131 + ord(ch)) & _M64
    return v


class Rand:
    """splitmix64: a small, fixed random stream for placements."""

    def __init__(self, seed, *salts):
        s = _mix64(int(seed) * 0x9E3779B97F4A7C15 + 0x632BE59BD9B4E019)
        for v in salts:
            v = _salt(v) if isinstance(v, str) else int(round(v * 1000)) if isinstance(v, float) else int(v)
            s = _mix64(s ^ (v & _M64))
        self.state = s

    def next64(self):
        self.state = (self.state + 0x9E3779B97F4A7C15) & _M64
        return _mix64(self.state)

    def random(self):
        return (self.next64() >> 11) * (1.0 / 9007199254740992.0)

    def uniform(self, a, b):
        return a + (b - a) * self.random()

    def int(self, a, b):
        """Whole number from a to b inclusive."""
        return min(b, a + int(self.random() * (b - a + 1)))

    def choice(self, seq):
        return seq[min(len(seq) - 1, int(self.random() * len(seq)))]

    def angle(self):
        return self.uniform(0.0, TWO_PI)

    def seed(self):
        """A fresh 63-bit seed for a noise field."""
        return self.next64() >> 1


# -- noise ------------------------------------------------------------------------

_ROT = [(math.cos(a), math.sin(a)) for a in (0.37, 1.51, 2.63, 0.98, 2.07, 2.94)]


def _lattice(ix, iz, seed):
    """Hashed value in [-1, 1) per integer lattice point (int64 arrays)."""
    with np.errstate(over="ignore"):
        x = ix.view(np.uint64) * np.uint64(0x9E3779B97F4A7C15)
        x ^= iz.view(np.uint64) * np.uint64(0xC2B2AE3D27D4EB4F)
        x ^= np.uint64(seed & _M64)
        x ^= x >> np.uint64(31)
        x *= np.uint64(0xBF58476D1CE4E5B9)
        x ^= x >> np.uint64(29)
        x *= np.uint64(0x94D049BB133111EB)
        x ^= x >> np.uint64(32)
    return (x >> np.uint64(11)).astype(np.float64) * (2.0 / 9007199254740992.0) - 1.0


def noise(x, z, seed):
    """Smooth value noise, feature size 1, values in about [-1, 1]."""
    x = np.asarray(x, dtype=np.float64)
    z = np.asarray(z, dtype=np.float64)
    fx, fz = np.floor(x), np.floor(z)
    ix, iz = fx.astype(np.int64), fz.astype(np.int64)
    tx, tz = x - fx, z - fz
    ux = tx * tx * tx * (tx * (tx * 6.0 - 15.0) + 10.0)
    uz = tz * tz * tz * (tz * (tz * 6.0 - 15.0) + 10.0)
    a = _lattice(ix, iz, seed)
    b = _lattice(ix + 1, iz, seed)
    c = _lattice(ix, iz + 1, seed)
    d = _lattice(ix + 1, iz + 1, seed)
    return a + (b - a) * ux + (c - a + (a - b - c + d) * ux) * uz


def fbm(x, z, seed, size, octaves=4, gain=0.5):
    """Fractal value noise with features of about `size` metres; every octave is turned by
    a different angle so no lattice direction shows. Values mostly within -0.6..0.6."""
    x = np.asarray(x, dtype=np.float64)
    z = np.asarray(z, dtype=np.float64)
    total = np.zeros(np.broadcast(x, z).shape)
    amp, norm, f = 1.0, 0.0, 1.0 / size
    for o in range(octaves):
        c, s = _ROT[o % len(_ROT)]
        xr = (x * c - z * s) * f + 17.31 * (o + 1)
        zr = (x * s + z * c) * f - 9.17 * (o + 1)
        total += amp * noise(xr, zr, _mix64(int(seed) + 0x51ED27 * (o + 1)))
        norm += amp
        amp *= gain
        f *= 2.03
    return total / norm


def fbm1(t, seed, size, octaves=1):
    """One-dimensional noise along a line (t in metres); one octave by default, so a
    width or height that follows it changes smoothly over `size` metres."""
    t = np.asarray(t, dtype=np.float64)
    return fbm(t, np.full(t.shape, 0.5), seed, size, octaves)


# -- shapes -------------------------------------------------------------------------

class Blob:
    """An organic outline around a centre: rho(X, Z) is 0 at the centre and 1 on the
    outline. The outline radius varies with the angle by harmonics 2..6 with random phases,
    the shape can be stretched (aspect, long axis along local x of `rot`) and offset, and
    a fine noise wobbles the edge."""

    def __init__(self, rand, cx, cz, radius, aspect=1.0, rot=0.0, amp=0.15, wobble=0.05,
                 wobble_size=None):
        self.cx, self.cz, self.radius = float(cx), float(cz), float(radius)
        self.sa = math.sqrt(aspect)
        self.rot = rot
        self.terms = [(k, amp * rand.uniform(0.45, 1.0) / k ** 1.1, rand.angle()) for k in range(2, 7)]
        self.wobble = wobble
        self.wobble_size = wobble_size or max(2.0, radius * 0.3)
        self.wseed = rand.seed()

    def local(self, X, Z):
        """(ex, ez): offsets in the blob's frame, aspect taken out (a circle of `radius`)."""
        lx, lz = rotate(np.asarray(X) - self.cx, np.asarray(Z) - self.cz, self.rot)
        return lx / self.sa, lz * self.sa

    def world(self, ex, ez):
        """The inverse of local(): world (x, z) of a point in the blob's frame."""
        lx, lz = ex * self.sa, ez / self.sa
        c, s = math.cos(self.rot), math.sin(self.rot)
        return self.cx + c * lx + s * lz, self.cz - s * lx + c * lz

    def outline(self, th):
        r = np.ones_like(np.asarray(th, dtype=np.float64))
        for k, a, ph in self.terms:
            r = r + a * np.cos(k * th + ph)
        return self.radius * np.maximum(r, 0.4)

    def rho(self, X, Z):
        ex, ez = self.local(X, Z)
        th = np.arctan2(ez, ex)
        rho = np.hypot(ex, ez) / self.outline(th)
        if self.wobble:
            rho = rho * (1.0 + self.wobble * fbm(X, Z, self.wseed, self.wobble_size, 3))
        return rho


def softmin(values, k=0.08):
    """Smooth minimum of a list of arrays (no crease where two lobes meet)."""
    m = values[0]
    for v in values[1:]:
        m = np.minimum(m, v)
    acc = np.zeros_like(m)
    for v in values:
        acc += np.exp(-(v - m) / k)
    return m - k * np.log(acc)


def edge_along(field, x, z, angle, target=1.0, reach=200.0, step=0.25):
    """Distance from (x, z) along `angle` to where field(X, Z) first reaches `target`."""
    r = np.arange(0.0, reach, step)
    v = field(x + r * math.cos(angle), z + r * math.sin(angle))
    hit = np.nonzero(v >= target)[0]
    return float(r[hit[0]]) if len(hit) else reach


def smooth_line(points, spacing=1.0):
    """A Catmull-Rom spline through the points, resampled every `spacing` metres: (N, 2)."""
    P = np.asarray(points, dtype=np.float64)
    if P.ndim != 2 or P.shape[1] != 2 or len(P) < 2:
        raise ValueError("a line needs at least two (x, z) points")
    ext = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    t = np.linspace(0.0, 1.0, 32, endpoint=False)[:, None]
    parts = []
    for i in range(len(P) - 1):
        p0, p1, p2, p3 = ext[i], ext[i + 1], ext[i + 2], ext[i + 3]
        parts.append(0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                            + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t))
    parts.append(P[-1][None, :])
    dense = np.vstack(parts)
    seg = np.hypot(*np.diff(dense, axis=0).T)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    n = max(2, int(math.ceil(cum[-1] / spacing)) + 1)
    s = np.linspace(0.0, cum[-1], n)
    return np.stack([np.interp(s, cum, dense[:, 0]), np.interp(s, cum, dense[:, 1])], axis=1)


class _Patch:
    """A rectangular window of the level's grid: node coordinates X, Z and the slices; it
    writes through level.raise_grid / level.paint_grid (NaN outside the window)."""

    def __init__(self, level, x0, z0, x1, z1):
        c = HEIGHT_CELL
        i0 = max(0, math.ceil((x0 - level.min_x) / c - 1e-9))
        i1 = min(level.nx - 1, math.floor((x1 - level.min_x) / c + 1e-9))
        j0 = max(0, math.ceil((z0 - level.min_z) / c - 1e-9))
        j1 = min(level.nz - 1, math.floor((z1 - level.min_z) / c + 1e-9))
        if i0 > i1 or j0 > j1:
            raise ValueError(f"landform window ({x0:.1f}, {z0:.1f})..({x1:.1f}, {z1:.1f}) lies outside the level")
        self.level = level
        self.sl = (slice(j0, j1 + 1), slice(i0, i1 + 1))
        xs = level.min_x + np.arange(i0, i1 + 1) * c
        zs = level.min_z + np.arange(j0, j1 + 1) * c
        self.X, self.Z = np.meshgrid(xs, zs)

    @classmethod
    def around(cls, level, x, z, reach):
        return cls(level, x - reach, z - reach, x + reach, z + reach)

    @classmethod
    def around_line(cls, level, line, reach):
        return cls(level, line[:, 0].min() - reach, line[:, 1].min() - reach,
                   line[:, 0].max() + reach, line[:, 1].max() + reach)

    @property
    def h(self):
        return self.level.height[self.sl]

    def height(self, values, mode="add"):
        full = np.full(self.level.height.shape, np.nan)
        full[self.sl] = values
        self.level.raise_grid(full, mode)

    def paint(self, channel, w):
        w = np.where(np.asarray(w) > 1e-4, w, np.nan)
        full = np.full(self.level.height.shape, np.nan)
        full[self.sl] = w
        self.level.paint_grid(channel, full)

    def direction(self, tx, tz, w):
        """Which way a path runs here (level.add_path_direction), from window arrays."""
        shape = self.level.height.shape
        full = []
        for a in (tx, tz, w):
            f = np.zeros(shape)
            f[self.sl] = a
            full.append(f)
        self.level.add_path_direction(*full)

    def slope(self):
        h = self.h
        if min(h.shape) < 3:
            return np.zeros(h.shape)
        gz, gx = np.gradient(h, HEIGHT_CELL)
        return np.hypot(gx, gz)


class _LineField:
    """Distances from the nodes of a patch to a dense polyline (nodes beyond `reach` of it
    keep d = inf): d, signed s (positive on the left of the walking direction), t (arc
    length of the nearest point), the nearest point (qx, qz) and the tangent there."""

    def __init__(self, patch, line, reach, blur=True):
        X, Z = patch.X, patch.Z
        shape = X.shape
        self.line = line
        seg = np.diff(line, axis=0)
        seglen = np.hypot(seg[:, 0], seg[:, 1])
        cum = np.concatenate([[0.0], np.cumsum(seglen)])
        self.length = float(cum[-1])
        self.cum = cum
        best = np.full(shape, np.inf)
        side = np.zeros(shape)
        t = np.zeros(shape)
        qx, qz = np.zeros(shape), np.zeros(shape)
        tx, tz = np.zeros(shape), np.zeros(shape)
        x00, z00, c = X[0, 0], Z[0, 0], HEIGHT_CELL
        nz, nx = shape
        for k in range(len(seg)):
            L = seglen[k]
            if L <= 0:
                continue
            ax, az = line[k]
            bx, bz = line[k + 1]
            ux, uz = (bx - ax) / L, (bz - az) / L
            i0 = max(0, int(math.floor((min(ax, bx) - reach - x00) / c)))
            i1 = min(nx, int(math.ceil((max(ax, bx) + reach - x00) / c)) + 1)
            j0 = max(0, int(math.floor((min(az, bz) - reach - z00) / c)))
            j1 = min(nz, int(math.ceil((max(az, bz) + reach - z00) / c)) + 1)
            if i0 >= i1 or j0 >= j1:
                continue
            sub = (slice(j0, j1), slice(i0, i1))
            px, pz = X[sub] - ax, Z[sub] - az
            tt = np.clip(px * ux + pz * uz, 0.0, L)
            ex, ez = px - tt * ux, pz - tt * uz
            d2 = ex * ex + ez * ez
            m = d2 < best[sub]
            if not m.any():
                continue
            best[sub][m] = d2[m]
            side[sub][m] = (px * uz - pz * ux)[m]
            t[sub][m] = (cum[k] + tt)[m]
            qx[sub][m] = (ax + tt * ux)[m]
            qz[sub][m] = (az + tt * uz)[m]
            tx[sub][m] = ux
            tz[sub][m] = uz
        d = np.sqrt(best)
        d[d > reach] = np.inf
        self.d = d
        self.valid = np.isfinite(d)
        self.s = np.where(side >= 0, 1.0, -1.0) * np.where(self.valid, d, 0.0)
        # Far from a curved line the nearest point jumps (inside a bend); t is only used for
        # smooth changes along the line, so it is blurred over 6 m to remove those jumps
        # (blur=False keeps the exact arc length, for a ramp whose legs run side by side).
        self.t = _blur_valid(t, self.valid, int(round(6.0 / HEIGHT_CELL))) if blur else t
        self.qx, self.qz, self.tx, self.tz = qx, qz, tx, tz

    def end_weight(self, fade=15.0, jitter=0.0):
        """1 along the line, fading to 0 over `fade` metres at both ends (a number or one per
        node); `jitter` (metres, per node) shifts the fade so the ends do not stop along a
        straight line."""
        t = self.t + jitter
        return smoothstep(0.0, fade, t) * smoothstep(0.0, fade, self.length - t)

    def at(self, t):
        """(x, z, tangent x, tangent z) of the line at arc length t."""
        t = min(max(t, 0.0), self.length)
        k = int(np.searchsorted(self.cum, t, side="right")) - 1
        k = min(max(k, 0), len(self.line) - 2)
        a, b = self.line[k], self.line[k + 1]
        L = self.cum[k + 1] - self.cum[k]
        f = (t - self.cum[k]) / L if L > 0 else 0.0
        ux, uz = (b - a) / L if L > 0 else (1.0, 0.0)
        return a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, ux, uz


def _box_blur(a, r):
    """Separable box filter, half-width r cells, shrinking at the edges."""
    for axis in (0, 1):
        n = a.shape[axis]
        c = np.concatenate([np.zeros_like(np.take(a, [0], axis=axis)), np.cumsum(a, axis=axis)], axis=axis)
        idx = np.arange(n)
        lo, hi = np.clip(idx - r, 0, n), np.clip(idx + r + 1, 0, n)
        shape = [1, 1]
        shape[axis] = n
        a = (np.take(c, hi, axis=axis) - np.take(c, lo, axis=axis)) / (hi - lo).reshape(shape)
    return a


def _blur_valid(a, valid, r):
    """Two box passes over the valid nodes only (normalised); invalid nodes keep a."""
    w = valid.astype(np.float64)
    num = _box_blur(_box_blur(np.where(valid, a, 0.0), r), r)
    den = _box_blur(_box_blur(w, r), r)
    return np.where(valid & (den > 1e-9), num / np.maximum(den, 1e-9), a)


def sample_heights(level, X, Z):
    """Bilinear height at many points (as level.sample_height, clamped to the grid)."""
    X = np.asarray(X, dtype=np.float64)
    Z = np.asarray(Z, dtype=np.float64)
    d = level.height
    nz, nx = d.shape
    u = np.clip((X - level.min_x) / HEIGHT_CELL, 0, nx - 1)
    v = np.clip((Z - level.min_z) / HEIGHT_CELL, 0, nz - 1)
    i = np.minimum(np.floor(u).astype(np.int64), nx - 2)
    j = np.minimum(np.floor(v).astype(np.int64), nz - 2)
    fu, fv = u - i, v - j
    top = d[j, i] + (d[j, i + 1] - d[j, i]) * fu
    bottom = d[j + 1, i] + (d[j + 1, i + 1] - d[j + 1, i]) * fu
    return top + (bottom - top) * fv


def polyline_distance(level, points):
    """Signed distance (metres, positive on the left of the walking direction) from every
    node of the level to the smoothed line through the points: an (nz, nx) array."""
    line = smooth_line(points, 1.0)
    patch = _Patch(level, level.min_x, level.min_z, level.min_x + level.width, level.min_z + level.depth)
    reach = math.hypot(level.width, level.depth)
    return _LineField(patch, line, reach).s


# -- placing ----------------------------------------------------------------------

class _Log:
    """Remembers which props and decals a landform added."""

    def __init__(self, level):
        self.level = level
        self.p0, self.d0 = len(level.props), len(level.decals)

    def result(self, **extra):
        out = {"props": [p["id"] for p in self.level.props[self.p0:]],
               "decals": [d["id"] for d in self.level.decals[self.d0:]]}
        out.update(extra)
        return out


def _footprint(p):
    """A placed prop's ground circles [(x, z, r)]: its colliders in the world (turned and
    scaled as level.js does), or one circle of its radius."""
    if "colliders" not in p:
        return [(p["x"], p["z"], p["radius"])]
    c, s, k = math.cos(p["rot"]), math.sin(p["rot"]), p["scale"]
    return [(p["x"] + k * (c * dx + s * dz), p["z"] + k * (-s * dx + c * dz), k * r) for dx, dz, r in p["colliders"]]


def _free(level, x, z, r):
    """True when no prop's footprint lies within r of (x, z)."""
    for p in level.props:
        if math.hypot(p["x"] - x, p["z"] - z) >= r + p["radius"]:
            continue
        if any(math.hypot(cx - x, cz - z) < r + cr for cx, cz, cr in _footprint(p)):
            return False
    return True


def _tint(rand, amount=0.06):
    b = rand.uniform(1.0 - amount * 1.4, 1.0 + amount * 0.6)
    w = rand.uniform(-amount, amount) * 0.6
    return (round(b * (1 + w), 3), round(b, 3), round(b * (1 - w), 3))


def _place(level, kind, x, z, rot, scale, tint=None, clear=0.0):
    if not level.inside(x, z):
        return None
    if clear > 0 and not _free(level, x, z, clear):
        return None
    return level.place(kind, x, z, rot % TWO_PI, scale, tint)


def _decal(level, kind, x, z, rot, w, d):
    if not level.inside(x, z):
        return None
    return level.decal(kind, x, z, rot % TWO_PI, w, d)


def rot_up(ux, uz):
    """Decal rotation that turns the image's top edge towards the world direction (ux, uz)."""
    return math.atan2(-ux, -uz)


def rot_along(tx, tz):
    """Rotation that turns local +x along the world direction (tx, tz)."""
    return math.atan2(-tz, tx)


def _seat(level, x, z, rot, a, b):
    """Levels the ground under a rock formation's footprint (an ellipse with half axes a
    along local x and b along local z) to the height at its centre, blending back out to
    1.6 times the footprint, so the model neither floats nor sinks at its ends."""
    h0 = level.sample_height(x, z)
    reach = max(a, b) * 1.7 + 1.0

    def fn(dx, dz):
        lx, lz = rotate(dx, dz, rot)
        q = np.hypot(lx / a, lz / b)
        w = 1.0 - smoothstep(0.9, 1.6, q)
        return np.where(w > 0, w, np.nan)

    patch = _Patch.around(level, x, z, reach)
    w = fn(patch.X - x, patch.Z - z)
    w = np.where(np.isfinite(w), w, 0.0)
    patch.height((h0 - patch.h) * w)


# -- R1: rolling ground --------------------------------------------------------------

def swells(level, seed, amplitude=0.5):
    """Gentle swells 20 to 40 m across, about +-amplitude metres, over the whole level."""
    X, Z = level.grid_xz()
    n = fbm(X, Z, Rand(seed, "swells").seed(), 30.0, 3)
    level.raise_grid(amplitude * 1.6 * np.tanh(n / 0.48))


# -- G1, G2: patchwork in the grass -------------------------------------------------------

def earth_patches(level, seed, cover=0.3, dry=0.2):
    """Bare earth showing through the grass (G1, G2) over the whole level: irregular patches
    of about 3 to 20 m, gathered in places and sparse in others, on `cover` of the level's
    nodes (earth weight 0.5 or more), and dry-grass patches on about `dry` of it. Several
    noise scales under a domain warp (no blob of one size), and an edge softness that itself
    varies: here a crisp edge, there earth thinning out into the grass over a few metres
    (partial weights, which the renderer's height blend turns into earth between the grass
    strokes). Call it before the landforms, which paint over it."""
    X, Z = level.grid_xz()
    rand = Rand(seed, "earth_patches")
    s = [rand.seed() for _ in range(9)]
    wx = 8.0 * fbm(X, Z, s[0], 26.0, 2) / 0.4
    wz = 8.0 * fbm(X, Z, s[1], 26.0, 2) / 0.4
    Xw, Zw = X + wx, Z + wz
    field = (0.5 * fbm(Xw, Zw, s[2], 17.0, 3) + 0.3 * fbm(Xw, Zw, s[3], 6.5, 3)
             + 0.12 * fbm(X, Z, s[4], 2.4, 2) + 0.35 * fbm(X, Z, s[5], 55.0, 2))
    thr = float(np.quantile(field, 1.0 - cover))
    soft = 0.015 + 0.11 * smoothstep(-0.25, 0.3, fbm(X, Z, s[6], 38.0, 2))
    core = smoothstep(thr - soft * 0.5, thr + soft * 0.5, field)
    thin = 0.4 * smoothstep(thr - soft - 0.09, thr - soft * 0.5, field)
    level.paint_grid("earth", 0.95 * np.maximum(core, thin))
    nd = 0.6 * fbm(Xw, Zw, s[7], 24.0, 3) + 0.4 * fbm(X, Z, s[8], 9.0, 2)
    t_dry = float(np.quantile(nd, 1.0 - dry))
    level.paint_grid("grass_dry", 0.5 * smoothstep(t_dry - 0.1, t_dry + 0.06, nd) * (1.0 - core))


# -- hills ---------------------------------------------------------------------------

def _hill_core(level, x, z, rot, scale, rand, height, radius):
    """Raises a rounded hill; returns (patch, blob, rho) for the paint and the bank."""
    R, H = radius * scale, height * scale
    blob = Blob(rand, x, z, R, aspect=rand.uniform(1.12, 1.38), rot=rot, amp=0.09, wobble=0.04)
    lobes = [(rand.angle(), rand.uniform(0.42, 0.66), rand.uniform(0.32, 0.46), rand.uniform(0.14, 0.26))
             for _ in range(rand.int(2, 3))]
    reach = R * blob.sa * 1.3 + 2.0
    patch = _Patch.around(level, x, z, reach)
    rho = blob.rho(patch.X, patch.Z)
    ex, ez = blob.local(patch.X, patch.Z)
    dome = H * np.clip(1.0 - rho * rho, 0.0, None) ** 2
    for a, dist, rad, hh in lobes:  # shoulders: low domes on the flanks
        q = np.hypot(ex - math.cos(a) * dist * R, ez - math.sin(a) * dist * R) / (rad * R)
        dome += hh * H * np.clip(1.0 - q * q, 0.0, None) ** 2
    swell = 0.35 * scale * fbm(patch.X, patch.Z, rand.seed(), 13.0, 3) * np.clip(1.0 - rho * rho, 0.0, None)
    patch.height(dome + swell)
    return patch, blob, rho


def _hill_paint(level, patch, rho, rand):
    slope = patch.slope()
    n1 = fbm(patch.X, patch.Z, rand.seed(), 10.0)
    n2 = fbm(patch.X, patch.Z, rand.seed(), 6.0)
    inside = 1.0 - smoothstep(0.85, 1.1, rho)
    patch.paint("grass_dry", 0.6 * (1.0 - smoothstep(0.15, 0.8, rho)) * smoothstep(-0.2, 0.2, n1))
    patch.paint("earth", 0.55 * smoothstep(0.2, 0.36, slope) * smoothstep(0.08, 0.28, n2) * inside)


def _scatter_on(level, rand, blob, kinds, n, rho_lo, rho_hi, scale_lo, scale_hi, clear, tint=None):
    for _ in range(n * 4):
        if n <= 0:
            break
        a = rand.angle()
        rr = rand.uniform(rho_lo, rho_hi)
        r = blob.outline(np.array(a)) * rr
        px, pz = blob.world(float(r) * math.cos(a), float(r) * math.sin(a))
        if _place(level, rand.choice(kinds), px, pz, rand.angle(), rand.uniform(scale_lo, scale_hi),
                  tint, clear):
            n -= 1


def hill(level, x, z, rot=0.0, scale=1.0, seed=0):
    """A rounded hill, 10 m high and about 36 x 28 m in radius at scale 1 (long axis along
    local x), with two or three low shoulders on its flanks and a gentle swell over it.
    Dry grass on the top, bare earth patches on the moderate slopes (G5)."""
    log = _Log(level)
    rand = Rand(seed, "hill", x, z)
    patch, blob, rho = _hill_core(level, x, z, rot, scale, rand, 10.0, 32.0)
    _hill_paint(level, patch, rho, rand)
    _scatter_on(level, rand, blob, STONES, 4, 0.35, 0.9, 0.8, 1.6, 0.8)
    _scatter_on(level, rand, blob, TUFTS, 5, 0.3, 1.0, 0.8, 1.3, 0.5)
    return log.result(top=(x, z, level.sample_height(x, z)))


FAN_ITERATIONS = 60  # passes of the fill that turns an eroded bank's foot into a debris fan


def _bank_fan_fill(patch, cut, zone, iters=FAN_ITERATIONS):
    """How much to raise each node of a hill_bank patch so the ground below the face has
    no hollow (a ditch along the foot): within `zone`, the ground is raised repeatedly to the
    mean of its 3 x 3 neighbourhood wherever it lies below it, never above the ground before
    the cut. What is left is a debris fan, convex or flat, falling away from the face."""
    h = patch.h.copy()
    top = h + cut
    for _ in range(iters):
        h = np.where(zone, np.minimum(np.maximum(h, _box_blur(h, 1)), top), h)
    return h - patch.h


def hill_bank(level, x, z, rot=0.0, scale=1.0, seed=0):
    """A hill (as hill()) whose flank on its local +z side breaks open into an eroded earth
    bank (R3): below a ragged grass lip, a sloped scar of damp dark soil and grey rock over
    bare earth (about 3.8 m of extra drop over 7 m, so 45 to 60 degrees with the hill's own
    flank, clearly steeper than the hill but never a wall), curving down the flank and
    tapering at its ends, with a flatter fan of loose earth and stones (16) spreading below
    it; the fan is filled so no ditch runs along the foot. Turned away from the sun it reads
    as the board's dark hollow. Top and foot are rounded (the cut follows a smoothstep), so the face reads as a scar
    lying on the slope from the 50 degree camera, not as a box."""
    log = _Log(level)
    rand = Rand(seed, "hill_bank", x, z)
    patch, blob, _ = _hill_core(level, x, z, rot, scale, rand, 10.0, 32.0)
    R = blob.radius
    ex, ez = blob.local(patch.X, patch.Z)
    th = np.arctan2(ez, ex)
    r = np.hypot(ex, ez) / (blob.outline(th) / R)  # radial metres, outline taken out
    th_b = math.pi / 2 + rand.uniform(-0.2, 0.2)
    alpha = rand.uniform(0.85, 1.0)
    lip_seed, depth_seed = rand.seed(), rand.seed()
    # Horizontal run of the face. The cut's smoothstep peaks at 1.5 * depth / face (about
    # 0.8), on top of the hill flank's own 0.35 to 0.6 there: 45 to 60 degrees, with a
    # rounded top and foot.
    face = 7.0 * scale
    apron = 13.0 * scale

    def bank_terms(th_):
        dth = np.angle(np.exp(1j * (th_ - th_b)))
        aw = 1.0 - smoothstep(0.55 * alpha, alpha, np.abs(dth))
        lip = R * (0.38 + 0.14 * (dth / alpha) ** 2) + 0.5 * scale * fbm1(th_ * R / 4.0, lip_seed, 1.0) / 0.4
        depth = 3.8 * scale * (0.9 + 0.25 * np.tanh(fbm1(th_ * R / 8.0, depth_seed, 1.0) / 0.4)) * aw ** 0.5
        return dth, aw, lip, depth

    dth, aw, lip, depth = bank_terms(th)
    cut = depth * smoothstep(lip, lip + face, r) * (1.0 - smoothstep(lip + face + 0.5, lip + face + 0.5 + apron, r))
    patch.height(-cut)
    # The apron falls away from the face. Towards the bank's ends the cut runs across the
    # hill's slope, where the flank does not fall outwards; there the cut's rise back to the
    # flank left a ditch along the foot whose outer wall faced away from the sun (a long dark
    # streak in the bake and the light, review (a)). Fill the hollows below the face into a
    # fan of debris, filling no more than was cut.
    foot_zone = (r > lip + 0.75 * face) & (cut > 1e-3)
    patch.height(_bank_fan_fill(patch, cut, foot_zone))
    slope = patch.slope()

    _hill_paint(level, patch, blob.rho(patch.X, patch.Z), rand)
    nr = fbm(patch.X, patch.Z, rand.seed(), 2.5)
    na = fbm(patch.X, patch.Z, rand.seed(), 4.0)
    on = smoothstep(0.15, 0.5, aw)
    lip_band = smoothstep(lip - 3.0, lip - 1.6, r) * (1.0 - smoothstep(lip - 0.2, lip + 0.3, r)) * aw
    face_band = smoothstep(lip - 0.1, lip + 0.3, r) * (1.0 - smoothstep(lip + face + 0.3, lip + face + 1.3, r)) * on
    # Everything steep in the bank's reach is bare face too (the face shows in N.L and the bake).
    near_face = smoothstep(lip - 1.5, lip - 0.5, r) * (1.0 - smoothstep(lip + face + 1.0, lip + face + 3.0, r))
    face_band = np.maximum(face_band, smoothstep(0.7, 1.1, slope) * near_face * smoothstep(0.0, 0.12, aw))
    apron_end = lip + face + (4.0 + 5.0 * aw) * scale + 2.0 * na  # a fan of loose earth
    apron_band = (smoothstep(lip + face, lip + face + 0.8, r) * (1.0 - smoothstep(apron_end, apron_end + 3.5, r))
                  * smoothstep(0.1, 0.6, aw))
    fringe = (smoothstep(apron_end, apron_end + 2.0, r) * (1.0 - smoothstep(apron_end + 3.0, apron_end + 7.0, r))
              * smoothstep(0.05, 0.5, aw))
    patch.paint("grass", 0.85 * lip_band)  # the grass lip stays green
    patch.paint("earth", np.maximum(face_band, 0.85 * apron_band))
    # The cut's side walls at its tapering ends are bare too.
    walls = smoothstep(0.45, 0.8, slope) * smoothstep(lip - 1.5, lip - 0.5, r) * (1.0 - smoothstep(lip + face + 4.0, lip + face + 8.0, r)) \
        * (np.abs(dth) < alpha * 1.15)
    patch.paint("earth", 0.75 * walls)
    # Grey rock breaks out under the lip, damp darker soil lower down the face (as on the
    # board); rock stays below 128 of 255, so only the slope decides whether a tank passes.
    upper = 1.0 - smoothstep(lip + 0.3 * face, lip + 0.55 * face, r)
    patch.paint("mud", 0.35 * face_band * (0.6 + 0.4 * (1.0 - upper)))  # damp soil, below the water field's 0.45
    patch.paint("rock", 0.48 * face_band * smoothstep(-0.25, 0.1, nr) * (0.75 + 0.25 * upper))
    patch.paint("mud", 0.22 * apron_band * (1.0 - smoothstep(lip + face + 1.0, lip + face + 3.0, r)))
    patch.paint("grass_dry", 0.45 * fringe * smoothstep(-0.1, 0.15, na))

    def at(th_, rr):
        """World point at angle th_ (blob frame) and radial metres rr."""
        o = float(blob.outline(np.array(th_)) / R)
        return blob.world(rr * o * math.cos(th_), rr * o * math.sin(th_))

    def outward(th_):
        x0, z0 = at(th_, R * 0.4)
        x1, z1 = at(th_, R * 0.6)
        l = math.hypot(x1 - x0, z1 - z0)
        return (x1 - x0) / l, (z1 - z0) / l

    # No bank face decals: the bank sheets are painted side-on (a vertical wall of soil),
    # which reads as a box once laid on a 50 degree scar. The face is ground paint (earth,
    # damp soil, grey rock under the lip) lit by the live sun and the bake.
    for _ in range(2):  # pebbles on the apron
        th_i = th_b + rand.uniform(-0.5, 0.5) * alpha
        _, _, lip_i, _ = bank_terms(np.array(th_i))
        px, pz = at(th_i, float(lip_i) + face + rand.uniform(1.5, 3.5) * scale)
        _decal(level, rand.choice(PEBBLES), px, pz, rand.angle(), rand.uniform(2.0, 3.2), rand.uniform(1.8, 2.6))
    for sgn in (-1, 1):  # the apron's outer edge: grass (image top) outwards
        th_i = th_b + sgn * alpha * rand.uniform(0.15, 0.4)
        _, _, lip_i, _ = bank_terms(np.array(th_i))
        px, pz = at(th_i, float(lip_i) + face + 5.0 * scale)
        ux, uz = outward(th_i)
        _decal(level, rand.choice(EARTH_EDGES), px, pz, rot_up(ux, uz), rand.uniform(6.0, 8.0), 1.5)

    # Loose stones on the apron, densest at the foot of the face; a boulder and rubble
    # fallen from it; tufts along the lip.
    def scatter(kinds, n, d_lo, d_hi, s_lo, s_hi, clear, power=1.0, spread=0.8):
        for _ in range(n * 5):
            if n <= 0:
                break
            th_i = th_b + rand.uniform(-spread, spread) * alpha
            _, _, lip_i, _ = bank_terms(np.array(th_i))
            dd = d_lo + (d_hi - d_lo) * rand.random() ** power
            px, pz = at(th_i, float(lip_i) + dd)
            if _place(level, rand.choice(kinds), px, pz, rand.angle(), rand.uniform(s_lo, s_hi), None, clear):
                n -= 1

    # Small and near the middle of the foot: on the slope falling away from the sun a big
    # boulder's live shadow stretches into a long streak.
    scatter(["boulder_b", "boulder_a"], 2, face + 0.8, face + 2.0, 0.4, 0.6, 1.0, spread=0.3)
    scatter(RUBBLE, 1, face + 0.6, face + 1.6, 0.8, 1.0, 1.0, spread=0.4)
    scatter(STONES, 16, face + 0.4, face + 8.0 * scale, 0.8, 2.0, 0.5, power=1.8)
    scatter(TUFTS, 6, -1.2, -0.5, 0.9, 1.4, 0.4, spread=0.85)
    return log.result(top=(x, z, level.sample_height(x, z)), bank=at(th_b, R * 0.42 + face))


# -- muddy low -------------------------------------------------------------------------

def mud_low(level, x, z, rot=0.0, scale=1.0, seed=0):
    """A muddy low (R4, G4) 40 to 70 m across at scale 1 (base radius 24 m, stretched 1.3 to
    1.7 times along local x): its outline is a domain-warped ellipse (a large warp gives long
    tongues and bays, a finer one and an edge noise make it ragged), never a union of
    circles. The floor lies 0.9 m below the mean ground around it (levelled over any swells)
    and is nearly flat; the edge is a wide, gentle bank (from 0.55 to 1.1 of the radius,
    smoothed, under about 12 degrees), so neither the light nor the bake draws a line along
    the rim. Mud with slightly raised moss islands and five to eight puddles of different
    sizes (decals in slight flat dips); the mud's edge wanders up the bank, then a rim of
    earth with patches of wet sand, then dry grass and earth patches around it; stones in the
    mud and around it, tufts on the rim."""
    log = _Log(level)
    rand = Rand(seed, "mud_low", x, z)
    R, D = 24.0 * scale, 0.9 * scale
    sa = math.sqrt(rand.uniform(1.3, 1.7))
    s1, s2, s3, s4, s5 = (rand.seed() for _ in range(5))

    def field(X, Z):
        X = np.asarray(X, dtype=np.float64)
        Z = np.asarray(Z, dtype=np.float64)
        wx = 0.5 * R * np.tanh(fbm(X, Z, s1, 0.9 * R, 2) / 0.35) + 0.08 * R * fbm(X, Z, s3, 0.3 * R, 2) / 0.35
        wz = 0.5 * R * np.tanh(fbm(X, Z, s2, 0.9 * R, 2) / 0.35) + 0.08 * R * fbm(X, Z, s4, 0.3 * R, 2) / 0.35
        lx, lz = rotate(X + wx - x, Z + wz - z, rot)
        return np.hypot(lx / sa, lz * sa) / R * (1.0 + 0.05 * fbm(X, Z, s5, 0.2 * R, 3) / 0.35)

    reach = R * 2.6 + 4.0
    patch = _Patch.around(level, x, z, reach)
    rho = field(patch.X, patch.Z)

    # Puddles: 3 to 5 in the inner part of the low, apart from each other.
    puddles = []
    want = rand.int(5, 8)
    for _ in range(600):
        if len(puddles) >= want:
            break
        px, pz = x + rand.uniform(-1.8, 1.8) * R, z + rand.uniform(-1.8, 1.8) * R
        big = rand.uniform(2.5, 10.0) * scale
        w, d = big, big * rand.uniform(0.55, 0.85)
        if float(field(np.array(px), np.array(pz))) > 0.68 - 0.02 * big / scale:
            continue
        if any(math.hypot(px - q[0], pz - q[1]) < (max(w, d) + max(q[3], q[4])) * 0.6 for q in puddles):
            continue
        puddles.append((px, pz, rand.angle(), w, d))

    # The bank: a smootherstep (zero slope and curvature at both ends) over rho 0.55..1.1.
    # The floor is levelled to D below the mean ground of the ring just outside the low, so
    # the swells under it do not lift parts of it back to the grass. Where the domain warp
    # crowds the outline's contours the bank would steepen, so the change is smoothed over
    # about 3 m (two box passes) before the floor's own relief goes on.
    t = np.clip((rho - 0.55) / 0.55, 0.0, 1.0)
    sink = 1.0 - t * t * t * (t * (6.0 * t - 15.0) + 10.0)
    ring_h = float(patch.h[(rho > 1.1) & (rho < 1.4)].mean())
    dh = sink * (ring_h - D - patch.h)
    k = max(1, int(round(3.0 * scale / HEIGHT_CELL)))
    dh = _box_blur(_box_blur(dh, k), k)
    # A slight relief on the floor, so the standing water forms sheets with mud between them.
    dh += 0.2 * scale * fbm(patch.X, patch.Z, rand.seed(), 5.0) * (1.0 - smoothstep(0.5, 0.8, rho))
    for px, pz, prot, w, d in puddles:  # each puddle sits in a slight, flat dip
        lx, lz = rotate(patch.X - px, patch.Z - pz, prot)
        q = np.hypot(lx / (w * 0.5), lz / (d * 0.5))
        dh -= 0.06 * scale * (1.0 - smoothstep(0.6, 1.1, q))
    nE = fbm(patch.X, patch.Z, rand.seed(), 3.0)
    nM = fbm(patch.X, patch.Z, rand.seed(), 7.0)
    nR = fbm(patch.X, patch.Z, rand.seed(), 2.5)
    nA = fbm(patch.X, patch.Z, rand.seed(), 6.0)
    nB = fbm(patch.X, patch.Z, rand.seed(), 4.0)
    moss = smoothstep(0.08, 0.2, nM) * (1.0 - smoothstep(0.6, 0.8, rho))
    # The moss islands stand a little proud of the floor, so the water keeps off them with a
    # smooth outline (the renderer's water field leaves non-muddy ground dry node by node).
    dh += 0.07 * moss
    patch.height(dh)

    # The mud's edge wanders across the bank (a noise of about 6 m moves it by up to a few
    # metres) and fades over 2 to 4 m, so it never follows one height contour; the wet rim
    # beyond it is earth with only patches of darker wet soil.
    edge = rho + 0.04 * nE + 0.1 * nA
    patch.paint("mud", 1.0 - smoothstep(0.8, 0.98, edge))
    patch.paint("grass", 0.8 * moss)
    rim = smoothstep(0.84, 0.95, edge) * (1.0 - smoothstep(1.0, 1.18, rho + 0.06 * nR / 0.4))
    patch.paint("earth", 0.5 * rim)
    patch.paint("sand_wet", 0.3 * rim * smoothstep(-0.05, 0.2, nB))
    ring = smoothstep(0.98, 1.06, rho) * (1.0 - smoothstep(1.25, 1.55, rho + 0.12 * nA))
    patch.paint("grass_dry", 0.55 * ring * smoothstep(-0.05, 0.2, nA))
    patch.paint("earth", 0.45 * ring * smoothstep(0.12, 0.32, nB))

    for px, pz, prot, w, d in puddles:
        _decal(level, rand.choice(PUDDLES), px, pz, prot, w, d)
    # Moss decals on the moss islands, away from the puddles.
    mx = patch.X[(moss > 0.6) & (rho < 0.75)]
    mz = patch.Z[(moss > 0.6) & (rho < 0.75)]
    placed = 0
    for _ in range(100):
        if placed >= 5 or len(mx) == 0:
            break
        k = rand.int(0, len(mx) - 1)
        px, pz = float(mx[k]), float(mz[k])
        if any(math.hypot(px - q[0], pz - q[1]) < max(q[3], q[4]) * 0.6 + 1.5 for q in puddles):
            continue
        _decal(level, rand.choice(MOSS), px, pz, rand.angle(), rand.uniform(2.5, 4.0), rand.uniform(2.0, 3.5))
        placed += 1

    # Around the rim: earth edges (grass side out), tufts, pebbles, stones.
    angles = sorted(rand.angle() for _ in range(8))
    for a in angles:
        r_edge = edge_along(field, x, z, a, 0.93, reach)
        px, pz = x + r_edge * math.cos(a), z + r_edge * math.sin(a)
        _decal(level, rand.choice(EARTH_EDGES), px, pz, rot_up(math.cos(a), math.sin(a)),
               rand.uniform(4.5, 6.5) * scale, 1.4)
    for kinds, n, lo, hi, s_lo, s_hi, clear in ((TUFTS, 12, 0.95, 1.15, 0.9, 1.4, 0.5),
                                                (STONES, 7, 0.25, 0.9, 0.7, 1.6, 0.8),
                                                (STONES, 6, 1.02, 1.4, 0.8, 1.5, 0.8)):
        for _ in range(n * 4):
            if n <= 0:
                break
            a = rand.angle()
            r_edge = edge_along(field, x, z, a, 1.0, reach)
            rr = r_edge * rand.uniform(lo, hi)
            if _place(level, rand.choice(kinds), x + rr * math.cos(a), z + rr * math.sin(a), rand.angle(),
                      rand.uniform(s_lo, s_hi), None, clear):
                n -= 1
    for _ in range(2):
        a = rand.angle()
        rr = edge_along(field, x, z, a, 0.85, reach)
        _decal(level, rand.choice(PEBBLES), x + rr * math.cos(a), z + rr * math.sin(a), rand.angle(),
               rand.uniform(1.8, 2.8), rand.uniform(1.6, 2.4))
    return log.result(lowest=(x, z), puddles=[(p[0], p[1]) for p in puddles])


# -- path ------------------------------------------------------------------------------

PATH_GRADE = 0.16  # the steepest a path's graded tread may climb, over level_lib.PATH_GRADE_RUN metres
PATH_SMOOTH = 12.0  # metres: the running mean (three passes) that grades the tread's profile
PATH_MAX_CUT = 2.2  # metres the tread may be cut into or filled above the ground
PATH_MAX_SIDE = 0.45  # side slope (tangent) of the ground across the tread it may cut into


def _running_mean(a, n):
    """Mean over n samples centred on each one, the ends held (edge padding)."""
    if n <= 1:
        return a.copy()
    k = n // 2
    p = np.concatenate([np.full(k, a[0]), a, np.full(k, a[-1])])
    c = np.concatenate([[0.0], np.cumsum(p)])
    return (c[2 * k + 1:] - c[:-2 * k - 1]) / (2 * k + 1)


def _grade_stretch(cum, h, run):
    """(worst grade over `run` metres, arc length where that stretch starts)."""
    t = np.arange(0.0, max(cum[-1] - run, 0.0) + 1e-9, 0.5)
    g = np.abs(np.interp(t + run, cum, h) - np.interp(t, cum, h)) / run
    k = int(np.argmax(g))
    return float(g[k]), float(t[k])


def _path_profile(level, line, name, half):
    """The graded height along a path's centre line (1 m spacing): the ground smoothed by
    a running mean, so the tread cuts through bumps and fills dips like a real track.
    ValueError, naming the stretch, when the route cannot be graded: the profile would
    climb more than PATH_GRADE, the tread would cut or fill more than PATH_MAX_CUT (on its
    centre line or at its edges, `half` metres out, where a side slope makes the cut
    deepest), or the ground across it is steeper than PATH_MAX_SIDE (a face). Returns
    (profile, arc length)."""
    seg = np.hypot(*np.diff(line, axis=0).T)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    h = sample_heights(level, line[:, 0], line[:, 1])
    n = max(1, int(round(PATH_SMOOTH / max(float(np.mean(seg)), 1e-6))))
    prof = h
    for _ in range(3):
        prof = _running_mean(prof, n)

    def at(t):
        return f"({np.interp(t, cum, line[:, 0]):.1f}, {np.interp(t, cum, line[:, 1]):.1f})"

    g, t0 = _grade_stretch(cum, prof, PATH_GRADE_RUN)
    if g > PATH_GRADE:
        raise ValueError(f"{name}: the route climbs {g:.0%} between {at(t0)} and {at(t0 + PATH_GRADE_RUN)}, more "
                         f"than {PATH_GRADE:.0%}; reroute it (around the slope, switchbacks or a ramp)")
    cut = np.abs(prof - h)
    k = int(np.argmax(cut))
    if cut[k] > PATH_MAX_CUT:
        raise ValueError(f"{name}: the tread would be cut or filled {cut[k]:.1f} m at {at(cum[k])}, more than "
                         f"{PATH_MAX_CUT} m (a ridge, a face or a hollow on the route); reroute it")
    tang = np.gradient(line, axis=0)
    tang /= np.maximum(np.hypot(tang[:, 0], tang[:, 1]), 1e-9)[:, None]
    nx_, nz_ = tang[:, 1], -tang[:, 0]
    for sgn in (1.0, -1.0):
        edge = np.abs(prof - sample_heights(level, line[:, 0] + sgn * half * nx_, line[:, 1] + sgn * half * nz_))
        k = int(np.argmax(edge))
        if edge[k] > PATH_MAX_CUT:
            raise ValueError(f"{name}: the tread's edge would be cut or filled {edge[k]:.1f} m at {at(cum[k])}, "
                             f"more than {PATH_MAX_CUT} m (a steep side slope); reroute it")
    side = np.abs(sample_heights(level, line[:, 0] + nx_, line[:, 1] + nz_)
                  - sample_heights(level, line[:, 0] - nx_, line[:, 1] - nz_)) / 2.0
    side = _running_mean(side, 3)
    k = int(np.argmax(side))
    if side[k] > PATH_MAX_SIDE:
        raise ValueError(f"{name}: the ground across the route at {at(cum[k])} slopes {side[k]:.2f} (tangent), "
                         f"steeper than {PATH_MAX_SIDE}: it crosses a face; reroute it")
    return prof, cum


def path(level, points, width=4.0, seed=0):
    """A worn path along a spline through the points (G3), following the terrain like a
    track: its tread is graded along its length (a running mean of the ground, cut into
    bumps and filled over dips, with soft shoulders back to the ground), so it climbs at
    most PATH_GRADE; a route that would climb more, cut deeper than PATH_MAX_CUT or cross a
    face fails the build with the stretch named (reroute it: around, switchbacks, a ramp).
    Its width wanders between about 0.7 and 1.3 times `width`, its edges are ragged with
    grass creeping in, a fringe of earth runs along it, and its bed is worn about 0.12 m into
    the ground; its direction goes to the path-direction map. Path-edge decals follow both
    edges here and there. No props on its tread (level.keep_props_off): props already there
    are removed, later ones (fill_detail included) keep off; the export checks its grade
    again on the final ground."""
    log = _Log(level)
    pts = np.asarray(points, dtype=np.float64)
    rand = Rand(seed, "path", float(pts[0][0]), float(pts[0][1]))
    line = smooth_line(pts, 1.0)
    # A small meander on top of the spline, so no stretch is a perfect arc.
    seg = np.diff(line, axis=0)
    tang = np.vstack([seg, seg[-1:]])
    tang /= np.maximum(np.hypot(tang[:, 0], tang[:, 1]), 1e-9)[:, None]
    tt = np.arange(len(line)) * 1.0
    wiggle = 0.12 * width * fbm1(tt, rand.seed(), 14.0) * smoothstep(0, 8, tt) * smoothstep(0, 8, tt[-1] - tt)
    line = line + np.stack([tang[:, 1], -tang[:, 0]], axis=1) * wiggle[:, None]

    half = 0.5 * width
    reach = half * 1.4 + 9.0  # the shoulders of a deep cut reach several metres out
    patch = _Patch.around_line(level, line, reach)
    F = _LineField(patch, line, reach)
    ok = F.valid
    w_seed = rand.seed()

    def half_width(t):
        return half * (1.0 + 0.3 * np.tanh(fbm1(t, w_seed, 18.0) / 0.4))

    hw = half_width(F.t)
    nE = fbm(patch.X, patch.Z, rand.seed(), 2.2) + 0.5 * fbm(patch.X, patch.Z, rand.seed(), 0.8)
    d = np.where(ok, F.d, 1e9)
    de = d + nE * half * 0.55  # ragged edges

    # Height: the tread graded to the profile along the line, level across, with shoulders
    # that widen with the cut or fill (about 1:1.6), then worn in.
    name = f"path (seed {seed}) from ({pts[0][0]:.0f}, {pts[0][1]:.0f})"
    prof, cum = _path_profile(level, line, name, 1.3 * half)
    target = np.interp(F.t, cum, prof)
    cut = target - patch.h
    shoulder = np.clip(1.5 + 1.6 * np.abs(cut), 1.5, 7.0)
    core = (1.0 - smoothstep(hw * 0.9, hw + shoulder, d)) * ok
    dh = cut * core - 0.12 * (1.0 - smoothstep(hw * 0.5, hw + 0.8, d)) * ok
    patch.height(np.where(ok, dh, 0.0))
    g, t0 = _grade_stretch(cum, sample_heights(level, line[:, 0], line[:, 1]), PATH_GRADE_RUN)
    if g > PATH_GRADE + 0.03:
        raise ValueError(f"{name}: after grading the tread still climbs {g:.0%} near "
                         f"({np.interp(t0, cum, line[:, 0]):.1f}, {np.interp(t0, cum, line[:, 1]):.1f}); reroute it")
    level.add_path_check(line, name)

    fringe_out = hw + 1.4 + 0.9 * fbm(patch.X, patch.Z, rand.seed(), 3.0)
    patch.paint("earth", 0.55 * smoothstep(hw - 0.3, hw + 0.3, de) * (1.0 - smoothstep(hw + 0.4, fringe_out, de)) * ok)
    creep = smoothstep(0.22, 0.45, fbm(patch.X, patch.Z, rand.seed(), 1.6)) * smoothstep(0.45, 0.95, d / hw)
    patch.paint("path", (1.0 - smoothstep(hw - 0.4, hw + 0.6, de)) * (1.0 - 0.7 * creep) * ok)
    # Which way it runs (path_dir.png), out to a few metres beyond the paint, so the path
    # texture's streaks (ruts) follow the path.
    patch.direction(F.tx, F.tz, (1.0 - smoothstep(hw + 2.0, hw + 4.0, d)) * ok)
    # No props on the tread as painted (its ragged edges included; the grass beyond keeps
    # its tufts).
    tread = np.zeros(level.height.shape, dtype=bool)
    tread[patch.sl] = ok & (de < hw)
    level.keep_props_off(tread)

    # Edge decals, grass (image top) away from the path.
    t = rand.uniform(3.0, 9.0)
    while t < F.length - 3.0:
        px, pz, ux, uz = F.at(t)
        sgn = 1 if rand.random() < 0.5 else -1
        nxl, nzl = uz * sgn, -ux * sgn  # left (sgn 1) or right normal
        off = float(half_width(np.array([t]))[0]) + 0.2
        _decal(level, rand.choice(PATH_EDGES), px + nxl * off, pz + nzl * off, rot_up(nxl, nzl),
               rand.uniform(7.0, 11.0), rand.uniform(1.3, 1.7))
        t += rand.uniform(9.0, 16.0)
    return log.result(length=F.length)


# -- coast -----------------------------------------------------------------------------

class _Shore:
    """The shared part of beach, coast_slope and cliff: a line field over a patch, the
    end fade, a wobbled signed distance and points at (t, s)."""

    def __init__(self, level, points, reach, rand, wobble):
        self.level = level
        self.line = smooth_line(points, 1.0)
        self.patch = _Patch.around_line(level, self.line, reach)
        self.F = _LineField(self.patch, self.line, reach)
        self.jitter = 6.0 * 1.5 * np.tanh(fbm(self.patch.X, self.patch.Z, rand.seed(), 30.0, 2) / 0.6)
        # Out at sea the ends fade over a longer stretch, so a shelf does not end in a wall.
        fade = 15.0 + 1.2 * np.clip(-self.F.s, 0.0, None)
        self.ew = self.F.end_weight(fade, self.jitter) * self.F.valid
        self.s = self.F.s + wobble * fbm(self.patch.X, self.patch.Z, rand.seed(), 28.0, 3)

    def point(self, t, s):
        x, z, ux, uz = self.F.at(t)
        return x + uz * s, z - ux * s

    def height_at(self, t, s):
        x, z = self.point(t, s)
        return self.level.sample_height(x, z) if self.level.inside(x, z) else None


def _shore_profile(shore, land_w, sea_w, depth, land_shape, sea_shape):
    """Blends the height across the shore towards a profile: on land from 0 at the waterline
    up to the ground behind (at least 1 m) over land_w metres, at sea down to -depth over
    sea_w metres."""
    patch, s, F = shore.patch, shore.s, shore.F
    h = patch.h.copy()
    # The ground the slope climbs to: sampled on the land side, past the end of the blend,
    # along the normal through each node (so the slope meets that ground without a step).
    reach = np.clip(land_w + 12.0 - F.s, 0.0, None)
    behind = sample_heights(shore.level, patch.X + F.tz * reach, patch.Z - F.tx * reach)
    H = np.maximum(np.where(F.s < land_w + 12.0, behind, h), 1.0)
    u = np.clip(s / land_w, 0.0, 1.0)
    v = np.clip(-s / sea_w, 0.0, 1.0)
    T = np.where(s >= 0, H * land_shape(u), -depth * sea_shape(v))
    w = smoothstep(-sea_w * 1.35, -sea_w, s) * (1.0 - smoothstep(land_w, land_w + 10.0, s)) * shore.ew
    patch.height((T - h) * w)
    return w


def beach(level, shoreline_points, seed=0):
    """A sand beach (S1) along the shoreline: a gentle sand slope 11 to 21 m wide rising
    from the waterline to a low grass bank behind it, a narrow sand_wet band at the waterline
    (from about 0.1 m deep to 0.15 m up, a metre or two: the board's wet strip) and sand on the shallow seabed
    (seen through the clear shallows; a dark seabed showed as streaks), a shelf down to -3.5 m
    about 30 m out. Dry grass patches where sand
    meets grass; a few stones and pebbles on the sand, tufts at its inland edge."""
    log = _Log(level)
    pts = np.asarray(shoreline_points, dtype=np.float64)
    rand = Rand(seed, "beach", float(pts[0][0]), float(pts[0][1]))
    sea_w = 30.0
    shore = _Shore(level, pts, 46.0, rand, 2.0)
    patch, s, F = shore.patch, shore.s, shore.F
    lw_seed = rand.seed()

    def land_width(t):
        return 16.0 * (1.0 + 0.32 * np.tanh(fbm1(t, lw_seed, 40.0) / 0.4))

    land_w = land_width(F.t)
    _shore_profile(shore, land_w, sea_w, 3.5,
                   lambda u: 0.55 * u + 0.45 * smoothstep(0.55, 1.0, u),
                   lambda v: v ** 1.15)
    band = smoothstep(0.15 * land_w, 0.3 * land_w, s) * (1.0 - smoothstep(0.7 * land_w, 0.9 * land_w, s))
    patch.height(0.14 * fbm(patch.X, patch.Z, rand.seed(), 6.0) * band * shore.ew)

    h = patch.h
    nS = fbm(patch.X, patch.Z, rand.seed(), 5.0)
    nW = fbm(patch.X, patch.Z, rand.seed(), 3.0)
    nG = fbm(patch.X, patch.Z, rand.seed(), 4.0)
    seaward = smoothstep(-sea_w * 1.3, -sea_w, s)
    patch.paint("sand", (1.0 - smoothstep(land_w * 0.8, land_w * 1.06, s + 2.5 * nS / 0.4)) * seaward * shore.ew)
    patch.paint("sand_wet", 0.75 * (0.35 + 0.65 * smoothstep(-0.2, 0.15, nW)) * (1.0 - smoothstep(0.04, 0.14 + 0.04 * nW, h))
                * smoothstep(-0.16, -0.03, h) * shore.ew)  # broken up along the shore
    edge = smoothstep(land_w * 0.8, land_w * 0.95, s) * (1.0 - smoothstep(land_w * 1.15, land_w * 1.45, s))
    patch.paint("grass_dry", 0.5 * edge * smoothstep(-0.1, 0.15, nG) * shore.ew)

    L = F.length
    for kinds, per100, s_lo, s_hi, sc_lo, sc_hi, clear in ((STONES, 5, 0.25, 0.85, 0.8, 1.6, 0.8),
                                                         (TUFTS, 9, 0.85, 1.2, 0.9, 1.4, 0.5)):
        for _ in range(int(per100 * L / 100.0)):
            t = rand.uniform(15.0, L - 15.0)
            px, pz = shore.point(t, rand.uniform(s_lo, s_hi) * float(land_width(np.array([t]))[0]))
            _place(level, rand.choice(kinds), px, pz, rand.angle(), rand.uniform(sc_lo, sc_hi), None, clear)
    for _ in range(max(1, int(1.5 * L / 100.0))):
        px, pz = shore.point(rand.uniform(15.0, L - 15.0), rand.uniform(4.0, 10.0))
        _decal(level, rand.choice(PEBBLES), px, pz, rand.angle(), rand.uniform(1.8, 2.8), rand.uniform(1.6, 2.4))
    return log.result(length=L)


def coast_slope(level, shoreline_points, seed=0):
    """Grass running down to the water without a beach (S1, 'in places the grass reaches
    the water'): a convex slope 6 to 11 m wide from the waterline up to the ground behind,
    patches of earth and grey rock at the waterline, only here and there a thin wet rim, a
    steeper fall to -4 m about 14 m out over an earth and rock seabed. Single boulders lie
    in the shallow water."""
    log = _Log(level)
    pts = np.asarray(shoreline_points, dtype=np.float64)
    rand = Rand(seed, "coast_slope", float(pts[0][0]), float(pts[0][1]))
    sea_w = 14.0
    shore = _Shore(level, pts, 26.0, rand, 1.5)
    patch, s, F = shore.patch, shore.s, shore.F
    land_w = 8.0 * (1.0 + 0.35 * np.tanh(fbm1(F.t, rand.seed(), 35.0) / 0.4))
    _shore_profile(shore, land_w, sea_w, 4.0, lambda u: 1.0 - (1.0 - u) ** 2, lambda v: 1.0 - (1.0 - v) ** 2)

    h = patch.h
    ew = shore.ew
    nE = fbm(patch.X, patch.Z, rand.seed(), 4.0)
    nR = fbm(patch.X, patch.Z, rand.seed(), 3.0)
    nW = fbm(patch.X, patch.Z, rand.seed(), 6.0)
    patch.paint("grass", 0.6 * smoothstep(0.0, 1.0, s) * (1.0 - smoothstep(land_w, land_w + 4.0, s)) * ew)
    patch.paint("earth", 0.3 * smoothstep(0.05, 0.25, nE) * (1.0 - smoothstep(1.5, 3.5, s)) * ew)  # mostly grass to the water
    patch.paint("earth", 0.6 * (1.0 - smoothstep(-2.0, -0.5, s)) * ew)  # seabed
    patch.paint("rock", 0.45 * smoothstep(0.15, 0.3, nR) * smoothstep(-4.0, -2.0, s) * (1.0 - smoothstep(0.8, 2.0, s)) * ew)
    patch.paint("rock", 0.35 * (1.0 - smoothstep(-4.0, -2.5, s)) * smoothstep(-0.1, 0.2, nR) * ew)
    # Only here and there, and only right at the waterline (no dark outline round the coast).
    patch.paint("sand_wet", 0.45 * (1.0 - smoothstep(0.06, 0.14, h)) * smoothstep(-0.14, -0.03, h)
                * (1.0 - smoothstep(-0.25, -0.05, nW)) * ew)

    L = F.length
    t = rand.uniform(10.0, 30.0)
    while t < L - 15.0:
        if t > 15.0:
            px, pz = shore.point(t, rand.uniform(-4.0, -0.8))
            _place(level, rand.choice(BOULDERS), px, pz, rand.angle(), rand.uniform(0.9, 1.5), None, 1.5)
        t += rand.uniform(22.0, 40.0)
    for _ in range(int(4 * L / 100.0)):
        px, pz = shore.point(rand.uniform(15.0, L - 15.0), rand.uniform(1.0, 7.0))
        _place(level, rand.choice(STONES), px, pz, rand.angle(), rand.uniform(0.8, 1.6), None, 0.8)
    return log.result(length=L)


def cliff(level, points, height=8.0, seed=0):
    """A cliff along the line, the land on its left raised by `height` metres behind a steep
    face of grey rock with buttresses, falling back to the ground 25 to 60 m behind its edge
    and tapering out at both ends. An earth lip and green grass at the top edge, rubble,
    boulders and stones at its foot (in the water when the foot is at sea)."""
    log = _Log(level)
    pts = np.asarray(points, dtype=np.float64)
    rand = Rand(seed, "cliff", float(pts[0][0]), float(pts[0][1]))
    face = 0.3 * height + 1.0
    back = 24.0
    reach = back * 1.3 + 30.0 + 22.0
    shore = _Shore(level, pts, reach, rand, 0.0)
    patch, F = shore.patch, shore.F
    s = shore.s + 3.5 * fbm(patch.X, patch.Z, rand.seed(), 12.0) + 1.2 * fbm(patch.X, patch.Z, rand.seed(), 4.0)
    L = F.length
    # The plateau behind the edge is deepest in the middle and shallow towards the ends, its
    # back wanders, and the ends taper along a ragged line: an organic headland.
    env = 0.5 + 0.5 * smoothstep(0.0, 0.4 * L, F.t) * smoothstep(0.0, 0.4 * L, L - F.t)
    plateau = back * env * (1.0 + 0.3 * np.tanh(fbm1(F.t, rand.seed(), 45.0) / 0.4))
    s_back = s + 3.0 * 1.5 * np.tanh(fbm(patch.X, patch.Z, rand.seed(), 22.0, 3) / 0.6)
    # Two steps: the main face, and in places a ledge partway up.
    ledge = 0.3 * smoothstep(0.0, 0.25, fbm(patch.X, patch.Z, rand.seed(), 20.0))
    step = (1.0 - ledge) * smoothstep(-face / 2, face / 2, s) + ledge * smoothstep(face / 2 + 1.5, face * 1.5 + 2.5, s)
    ew = F.end_weight(30.0, shore.jitter) * F.valid
    hgt = height * (1.0 + 0.22 * np.tanh(fbm1(F.t, rand.seed(), 60.0) / 0.4))
    raised = step * (1.0 - smoothstep(plateau, plateau + 36.0, s_back))
    top = 0.6 * fbm(patch.X, patch.Z, rand.seed(), 12.0) * raised
    # The top is level with the ground further inland (a shore slope under it is filled).
    h = patch.h
    inland = sample_heights(level, patch.X + F.tz * 14.0, patch.Z - F.tx * 14.0)
    fill = np.clip(inland - h, 0.0, None) * smoothstep(-face / 2, face / 2, shore.s) * (1.0 - smoothstep(18.0, 30.0, shore.s))
    patch.height((hgt * raised + top + fill * raised) * ew)

    slope = patch.slope()
    nR = fbm(patch.X, patch.Z, rand.seed(), 3.0)
    nE = fbm(patch.X, patch.Z, rand.seed(), 4.0)
    on = smoothstep(0.1, 0.4, ew)
    lip = smoothstep(face / 2 - 0.3, face / 2 + 0.3, s) * (1.0 - smoothstep(face / 2 + 1.5, face / 2 + 3.5 + 2 * nE, s))
    foot = smoothstep(-face / 2 - 8.0, -face / 2 - 5.0, s) * (1.0 - smoothstep(-face / 2 - 0.5, -face / 2 + 0.5, s))
    patch.paint("earth", 0.6 * smoothstep(0.45, 0.8, slope) * on)
    patch.paint("rock", smoothstep(0.85, 1.4, slope) * (0.75 + 0.25 * smoothstep(-0.1, 0.2, nR)) * on)
    patch.paint("earth", 0.5 * lip * smoothstep(-0.15, 0.1, nE) * on)
    patch.paint("grass", 0.6 * smoothstep(face / 2 + 2.0, face / 2 + 4.0, s) * (1.0 - smoothstep(face / 2 + 5, face / 2 + 9, s)) * on)
    patch.paint("earth", 0.5 * foot * on)
    patch.paint("rock", 0.4 * foot * smoothstep(0.0, 0.2, nR) * on)

    for kinds, per100, s_lo, s_hi, sc_lo, sc_hi, clear in ((BOULDERS, 9, -face / 2 - 6.0, -face / 2 - 1.0, 0.9, 1.6, 1.4),
                                                         (RUBBLE, 4, -face / 2 - 3.0, -face / 2 - 0.5, 0.8, 1.2, 1.0),
                                                         (STONES, 16, -face / 2 - 8.0, -face / 2 - 0.8, 0.8, 1.8, 0.6),
                                                         (TUFTS, 12, face / 2 + 0.4, face / 2 + 1.5, 0.9, 1.4, 0.4)):
        for _ in range(int(per100 * L / 100.0)):
            t = rand.uniform(20.0, L - 20.0)
            px, pz = shore.point(t, rand.uniform(s_lo, s_hi))
            _place(level, rand.choice(kinds), px, pz, rand.angle(), rand.uniform(sc_lo, sc_hi), None, clear)
    t = rand.uniform(20.0, 30.0)
    while t < L - 20.0:
        px, pz, ux, uz = F.at(t)
        o = face / 2 + 1.5
        _decal(level, rand.choice(EARTH_EDGES), px + uz * o, pz - ux * o, rot_up(uz, -ux), rand.uniform(7.0, 10.0), 1.5)
        t += rand.uniform(12.0, 18.0)
    # Real rock masses on the face, once the cliff kit exists (its own random stream).
    face_mask = np.zeros(level.height.shape, dtype=bool)
    face_mask[patch.sl] = (ew > 0.3) & (np.abs(s) < face + 4.0)
    cliff_wall(level, face_mask, seed=seed)
    return log.result(length=L)


def bay(level, x, z, radius=38.0, seed=0):
    """A deep water pocket for the fleet's harbour: -6 m in its middle, -3 m at about 0.55
    of the radius, a gentle sandy shore rising from the waterline (about 0.77 of the radius)
    to the ground (about 0.93), with an organic outline. Placed at a coast it becomes a broad
    cove: stretched along the coast (1.4 to 1.7 times), widening into the sea, its carve
    softened over a few metres so it meets the coast in rounded headlands. Carves only."""
    log = _Log(level)
    rand = Rand(seed, "bay", x, z)
    # Towards the open sea (the mean direction of the water 1.6 radii out) it opens up.
    sx = sz = 0.0
    for a in np.linspace(0, TWO_PI, 32, endpoint=False):
        px, pz = x + 1.6 * radius * math.cos(a), z + 1.6 * radius * math.sin(a)
        if level.inside(px, pz) and level.sample_height(px, pz) < 0:
            sx, sz = sx + math.cos(a), sz + math.sin(a)
    sea_a = math.atan2(sz, sx) if math.hypot(sx, sz) > 1e-6 else None  # the mean direction of the water
    # A broad cove: wider along the coast than it reaches inland.
    brot = rand.angle() if sea_a is None else rot_along(-math.sin(sea_a), math.cos(sea_a)) + rand.uniform(-0.3, 0.3)
    blob = Blob(rand, x, z, radius, aspect=rand.uniform(1.4, 1.7), rot=brot, amp=0.28, wobble=0.09)
    reach = radius * 2.2
    patch = _Patch.around(level, x, z, reach)

    def field(X, Z):
        rho = blob.rho(X, Z)
        if sea_a is None:
            return rho
        # The outline widens towards the sea: a funnel that opens into the coast.
        a = (np.asarray(X) - x) * math.cos(sea_a) + (np.asarray(Z) - z) * math.sin(sea_a)
        return rho / (1.0 + 1.5 * smoothstep(-0.1 * radius, 1.2 * radius, a))

    rho = field(patch.X, patch.Z)
    prof = -6.0 + 6.0 * smoothstep(0.25, 0.82, rho) + 2.8 * smoothstep(0.7, 1.08, rho)
    # Carve, then soften the carve over about 4 m, so where the pocket meets the coast the
    # shore turns in a rounded headland instead of a corner.
    dh = np.minimum(patch.h, prof) - patch.h
    patch.height(np.minimum(_box_blur(_box_blur(dh, 8), 8), 0.0))
    h = patch.h
    near = 1.0 - smoothstep(1.0, 1.2, rho)
    n = fbm(patch.X, patch.Z, rand.seed(), 5.0)
    patch.paint("sand", (1.0 - smoothstep(0.8, 1.3, h + 0.4 * n)) * near)
    patch.paint("sand_wet", (1.0 - smoothstep(0.04, 0.16, h)) * smoothstep(-0.16, -0.03, h) * near)  # narrow, as beach()
    for _ in range(12):
        a = rand.angle()
        rr = edge_along(field, x, z, a, 0.9, reach)
        px, pz = x + rr * math.cos(a), z + rr * math.sin(a)
        if level.inside(px, pz) and level.sample_height(px, pz) > 0.4:
            _place(level, rand.choice(STONES), px, pz, rand.angle(), rand.uniform(0.8, 1.5), None, 0.8)
    return log.result(deep=(x, z))


# -- the massif ------------------------------------------------------------------------

MASSIF_MODEL = "massif_a"  # the base massif: one authored kit model (rocks.py, the owner's rock_massif_2 sheet)


def massif(level, x, z, seed=0, kind=MASSIF_MODEL, scale=1.2):
    """The mountain faction's massif (the owner's rock_massif_2 sheet): ONE authored granite
    massif model (`kind`, rocks.py: rounded granite masses, clefts, a boulder pile at the
    foot) on a
    gentle grassy mound about 9 m high and 36 m in radius, with a lower grassy spur (about
    9 m) on its south side, the side a base would face (the level check's `massif` rule,
    ground 8 m above the base within 40 m, is met by the terrain alone). The model stands on
    the mound's top, sunk as its notes say (the sink is in the model), its front (the long
    face with the shoulders and the boulder pile, local +z) turned away from the sun, to the
    camera's side, the lit tops behind it. No steep textured faces:
    the mound stays below tangent 0.6 everywhere. A few scan boulders, rubble and stones
    around its foot, a group of tall pines on the far side. Returns the landform result dict
    (props, decals, top, spur_dir, trees, model)."""
    log = _Log(level)
    rand = Rand(seed, "massif", x, z)
    R, H = 36.0, 9.0
    blob = Blob(rand, x, z, R, aspect=rand.uniform(1.15, 1.35), rot=rand.angle(), amp=0.12, wobble=0.0)
    reach = R * 1.9 + 30.0
    patch = _Patch.around(level, x, z, reach)
    rho = blob.rho(patch.X, patch.Z)
    mound = H * np.clip(1.0 - rho * rho, 0.0, None) ** 1.5 + 0.8 * fbm(patch.X, patch.Z, rand.seed(), 14.0, 2) \
        * np.clip(1.0 - rho, 0.0, None)
    a_r = math.pi / 2 + rand.uniform(-0.5, 0.5)  # the spur's side (south-ish)
    spur_blob = Blob(rand, x + 0.8 * R * math.cos(a_r), z + 0.8 * R * math.sin(a_r), 0.62 * R,
                     aspect=rand.uniform(1.2, 1.5), rot=-a_r + rand.uniform(-0.3, 0.3), amp=0.15, wobble=0.05)
    sq = spur_blob.rho(patch.X, patch.Z)
    spur = 9.0 * np.clip(1.0 - sq * sq, 0.0, None) ** 1.6
    base = patch.h.copy()
    patch.height(np.maximum(mound, spur))

    slope = patch.slope()
    nT = fbm(patch.X, patch.Z, rand.seed(), 8.0)
    nE = fbm(patch.X, patch.Z, rand.seed(), 5.0)
    up = patch.h - base
    patch.paint("grass", 0.5 * smoothstep(1.0, 3.0, up) * (1.0 - smoothstep(0.9, 1.1, rho)))
    patch.paint("grass_dry", 0.45 * smoothstep(3.0, 7.0, up) * smoothstep(-0.1, 0.2, nT))
    patch.paint("earth", 0.4 * smoothstep(0.35, 0.6, slope) * smoothstep(0.1, 0.3, nE))

    # The massif model on the top, its front (the long face, shoulders and the boulder pile,
    # local +z) turned away from the sun, so it faces the camera's side (massif v3 is built
    # for that turn). With the sun in the north-east that lays the massif's length from
    # north-west to south-east: the camera (looking north) sees it wide, at an angle, its
    # front and boulder skirt towards it and the lit tops behind.
    sx, sz = level.sun[0], level.sun[2]
    rot = (math.atan2(sx, sz) + math.pi + rand.uniform(-0.15, 0.15)) % TWO_PI
    model = None
    if _kit_kinds([kind]):
        # Level its footprint (the model's 1.5 m sink covers about that much fall, no more).
        _seat(level, x, z, rot, 13.0 * scale, 6.0 * scale)
        model = level.place(kind, x, z, rot, scale)
        if model is not None:
            # Earth and dark ground under its foot, grass close around it.
            foot = np.zeros(patch.X.shape)
            for cx, cz, cr in [(c[0], c[1], c[2]) for c in _footprint_world(model)]:
                d = np.hypot(patch.X - cx, patch.Z - cz)
                foot = np.maximum(foot, 1.0 - smoothstep(cr * 0.9, cr + 3.0, d))
            patch.paint("earth", 0.6 * foot * smoothstep(-0.2, 0.15, nE))
    else:
        print(f"massif: no {kind}.glb in assets/models yet; the mound stands without its rock")

    # Scan boulders fallen at the foot, rubble and stones further out (outside the model).
    span = 0.5 * 26.0 * scale
    for kinds, n, lo, hi, s_lo, s_hi, clear in ((BOULDERS, 5, 1.0, 1.35, 1.2, 1.9, 2.0),
                                                (RUBBLE, 3, 1.05, 1.5, 0.9, 1.3, 1.2),
                                                (STONES, 14, 1.1, 2.0, 0.8, 1.8, 0.7)):
        for _ in range(n * 6):
            if n <= 0:
                break
            a = rand.angle()
            rr = span * rand.uniform(lo, hi)
            if _place(level, rand.choice(kinds), x + rr * math.cos(a), z + rr * math.sin(a), rand.angle(),
                      rand.uniform(s_lo, s_hi), None, clear):
                n -= 1
    a_t = a_r + 3.0 + rand.uniform(-0.3, 0.3)
    rr = edge_along(blob.rho, x, z, a_t, 0.8, reach) + 6.0
    trees = tree_group(level, x + rr * math.cos(a_t), z + rr * math.sin(a_t), 10.0, "tall", rand.int(0, 1 << 30))
    return log.result(top=(x, z, level.sample_height(x, z)), spur_dir=a_r, trees=trees["props"],
                      model=model["id"] if model else None)


def massif_outcrop(level, x, z, kind="massif_b", rot=None, scale=1.0, seed=0):
    """A lone granite massif away from the base (massif_b, or massif_small as a satellite):
    the kit model on a low grassy rise (about 2.5 m, 26 m across at scale 1, lobed), its
    front turned away from the sun, to the camera's side (`rot` None), or by hand, the
    footprint levelled, earth at its
    foot, scan boulders fallen at the front and stones around (K1, K3, K4). Smaller than
    massif() (no spur, no pine group): an outcrop in the middle of the island, the board's
    large overgrown rocks."""
    log = _Log(level)
    rand = Rand(seed, "massif_outcrop", x, z)
    R = 13.0 * scale * (1.25 if kind != "massif_small" else 1.0)
    blob = Blob(rand, x, z, R, aspect=rand.uniform(1.15, 1.4), rot=rand.angle(), amp=0.14, wobble=0.04)
    patch = _Patch.around(level, x, z, R * 1.6 + 6.0)
    rho = blob.rho(patch.X, patch.Z)
    patch.height(2.5 * scale * np.clip(1.0 - rho * rho, 0.0, None) ** 1.5)
    if rot is None:
        rot = (math.atan2(level.sun[0], level.sun[2]) + math.pi + rand.uniform(-0.35, 0.35)) % TWO_PI
    model = None
    if _kit_kinds([kind]):
        half = {"massif_a": (13.0, 6.0), "massif_b": (10.0, 5.0), "massif_small": (6.5, 5.0)}[kind]
        _seat(level, x, z, rot, half[0] * scale, half[1] * scale)
        model = level.place(kind, x, z, rot, scale, _tint(rand, 0.04))
    nE = fbm(patch.X, patch.Z, rand.seed(), 3.0)
    patch.paint("grass", 0.45 * (1.0 - smoothstep(0.7, 1.1, rho)))
    if model is not None:
        foot = np.zeros(patch.X.shape)
        for cx, cz, cr in _footprint_world(model):
            d = np.hypot(patch.X - cx, patch.Z - cz)
            foot = np.maximum(foot, 1.0 - smoothstep(cr * 0.9, cr + 2.5, d))
        patch.paint("earth", 0.55 * foot * smoothstep(-0.2, 0.15, nE))
    span = R * 0.75
    c, s_ = math.cos(rot), math.sin(rot)
    for kinds, n, lo, hi, s_lo, s_hi, clear in ((BOULDERS, 3, 0.95, 1.3, 1.0, 1.7, 1.8),
                                                (RUBBLE, 1, 1.0, 1.3, 0.8, 1.1, 1.2),
                                                (STONES, 10, 1.05, 1.9, 0.8, 1.7, 0.7)):
        for _ in range(n * 6):
            if n <= 0:
                break
            a = rand.angle()
            rr = span * rand.uniform(lo, hi)
            if kinds is BOULDERS:  # fallen at the front (local +z)
                a = math.atan2(c, s_) + rand.uniform(-1.0, 1.0)
            if _place(level, rand.choice(kinds), x + rr * math.cos(a), z + rr * math.sin(a), rand.angle(),
                      rand.uniform(s_lo, s_hi), None, clear):
                n -= 1
    return log.result(model=model["id"] if model else None)


def _footprint_world(p):
    """A placed prop's ground circles in world metres [(x, z, r)] (level_lib's rule)."""
    if "colliders" not in p:
        return [(p["x"], p["z"], p["radius"])]
    c, s_, k = math.cos(p["rot"]), math.sin(p["rot"]), p["scale"]
    return [(p["x"] + k * (c * dx + s_ * dz), p["z"] + k * (-s_ * dx + c * dz), k * r) for dx, dz, r in p["colliders"]]


# -- cliff pieces ---------------------------------------------------------------------------

def _clear_of_bases(level, kind, x, z, scale):
    """True when a blocking piece here leaves every base's start area free (level_check's
    rule: distance at least startRadius + the prop's radius), with 1 m to spare."""
    cs = COLLIDERS.get(kind)
    r = (max(math.hypot(dx, dz) + cr for dx, dz, cr in cs) if cs else prop_family(kind)[0]) * scale
    return all(math.hypot(x - b["x"], z - b["z"]) >= b["startRadius"] + r + 1.0 for b in level.bases)


def _kit_kinds(kinds):
    """The kinds whose model is in assets/models and whose family level_lib knows."""
    out = []
    for k in kinds:
        if not os.path.exists(os.path.join(CLIFF_MODELS, k + ".glb")):
            continue
        try:
            prop_family(k)
        except ValueError:
            print(f"cliff_wall: {k}.glb exists but level_lib.PROP_FAMILIES has no family for it; skipped")
            continue
        out.append(k)
    return out


CLIFF_MIN_SLOPE = 1.1  # tangent: only real faces get pieces; gentler flanks stay terrain
CLIFF_MIN_BIG = 6.0  # metres of face for a big piece
CLIFF_MIN_SMALL = 4.5  # metres of face for a small piece (gaps and ends only)
CLIFF_FOOT_SLOPE = 0.45  # tangent below which a walk down (or up) a face has reached its foot (or crest)


def _walk(metres, slope, gx, gz, level, x, z, sign, limit=30.0):
    """From (x, z) along the slope's fall (sign 1) or rise (sign -1), in 0.5 m steps, until
    the ground is gentler than CLIFF_FOOT_SLOPE: (x, z, height) there, or None."""
    for _ in range(int(limit / HEIGHT_CELL)):
        i = int(round((x - level.min_x) / HEIGHT_CELL))
        j = int(round((z - level.min_z) / HEIGHT_CELL))
        if not (0 <= i < level.nx and 0 <= j < level.nz):
            return None
        if slope[j, i] < CLIFF_FOOT_SLOPE:
            return x, z, float(metres[j, i])
        g = slope[j, i]
        x -= sign * gx[j, i] / g * HEIGHT_CELL
        z -= sign * gz[j, i] / g * HEIGHT_CELL
    return None


def _fit(sizes, want, last):
    """The kind of `sizes` whose height fits `want` best at a scale of 0.8 to 1.3 (never
    `last` when another fits), and that scale."""
    order = sorted(sizes, key=lambda k: sizes[k][1])
    fits = [k for k in order if 0.8 <= want / sizes[k][1] <= 1.3]
    pool = [k for k in fits if k != last] or [k for k in order if k != last] or order
    kind = min(pool, key=lambda k: abs(want / sizes[k][1] - 1.0))
    return kind, min(1.3, max(0.8, want / sizes[kind][1]))


def cliff_wall(level, mask, seed=0, min_slope=CLIFF_MIN_SLOPE, top=True):
    """Lines the real faces of a landform with fused cliff masses (rocks.py's kit), so a
    massif reads as one grey rock mass with clefts rather than rock texture draped over the
    slope or a ring of boulders. `mask` ((nz, nx) bool) limits it to one landform; faces are
    the nodes steeper than `min_slope`. From each face node (a fixed, hashed order) it walks
    down to the face's foot and up to its crest. As rocks.py recommends:
      1. big pieces first (CLIFF_BIG, faces of CLIFF_MIN_BIG metres or more), kinds
         alternating, centres 0.6 to 0.75 of the width apart (overlapping 25 to 40 %);
      2. small pieces (CLIFF_PIECES) only where a face of CLIFF_MIN_SMALL metres or more is
         still uncovered (gaps, ends, low stretches);
    each on the foot line pulled 1 m out, turned to the face's outward normal (+-15 degrees),
    scaled 0.8 to 1.3 to the face height plus 0 to 2 m, every second piece stepped 0.5 to
    1.5 m in or out (alternately); a cliff_top_a behind the crest for every third big piece.
    Pieces keep clear of the start areas of bases already set (call level.base first). Its
    own random stream (Rand(seed, "cliff_wall")), so the landform that calls it places
    everything else the same whether the pieces exist or not; without the models it places
    nothing and says so. Returns the landform result dict (props, decals, skipped, pieces)."""
    log = _Log(level)
    big = {k: v for k, v in CLIFF_BIG.items() if k in _kit_kinds(list(CLIFF_BIG))}
    small = {k: v for k, v in CLIFF_PIECES.items() if k in _kit_kinds(list(CLIFF_PIECES))}
    if not big and not small:
        print("cliff_wall: no cliff kit pieces in assets/models yet; skipped")
        return log.result(skipped=True)
    tops = _kit_kinds([CLIFF_TOP]) if top else []
    rand = Rand(seed, "cliff_wall")
    _, _, metres = level.quantized_height()
    gz, gx = np.gradient(metres, HEIGHT_CELL)
    slope = np.hypot(gx, gz)
    js, is_ = np.nonzero(np.asarray(mask, dtype=bool) & (slope > min_slope))
    order = np.argsort(np.array([_hash_node(int(i), int(j), seed) for j, i in zip(js, is_)], dtype=np.uint64),
                       kind="stable")
    faces = []  # (foot, crest, (nx, nz), face height), in the hashed order
    for k in order:
        x, z = level.min_x + int(is_[k]) * HEIGHT_CELL, level.min_z + int(js[k]) * HEIGHT_CELL
        foot = _walk(metres, slope, gx, gz, level, x, z, 1)
        crest = _walk(metres, slope, gx, gz, level, x, z, -1)
        if foot is None or crest is None:
            continue
        nx_, nz_ = foot[0] - crest[0], foot[1] - crest[1]
        nl = math.hypot(nx_, nz_)
        if nl < 1e-6:
            continue
        faces.append((foot, crest, (nx_ / nl, nz_ / nl), crest[2] - foot[2]))

    placed = []  # (x, z, width) of every piece, for the spacing
    state = {"last": None, "n": 0, "big": 0}

    def put(kind, sc, foot, crest, n, w, gap):
        if any((foot[0] - px) ** 2 + (foot[1] - pz) ** 2 < (gap * 0.5 * (w + pw)) ** 2 for px, pz, pw in placed):
            return False
        i = state["n"]
        step = 0.0 if i % 2 == 0 else (1.0 if (i // 2) % 2 == 0 else -1.0) * rand.uniform(0.5, 1.5)
        px, pz = foot[0] + n[0] * (1.0 + step), foot[1] + n[1] * (1.0 + step)
        rot = (math.atan2(n[0], n[1]) + math.radians(rand.uniform(-15.0, 15.0))) % TWO_PI
        if not level.inside(px, pz) or not _clear_of_bases(level, kind, px, pz, sc):
            return False
        if level.place(kind, px, pz, rot, sc) is None:
            return False
        placed.append((foot[0], foot[1], w))
        state["last"], state["n"] = kind, i + 1
        return rot

    for foot, crest, n, face_h in faces:  # 1. big pieces
        if not big or face_h < CLIFF_MIN_BIG:
            continue
        kind, sc = _fit(big, face_h + rand.uniform(0.0, 2.0), state["last"])
        rot = put(kind, sc, foot, crest, n, big[kind][0] * sc, rand.uniform(0.6, 0.75))
        if rot is False:
            continue
        state["big"] += 1
        if tops and state["big"] % 3 == 0:
            back, tsc = rand.uniform(2.0, 4.0), rand.uniform(0.8, 1.2)
            tx, tz = crest[0] - n[0] * back, crest[1] - n[1] * back
            if level.inside(tx, tz) and _clear_of_bases(level, tops[0], tx, tz, tsc):
                if level.place(tops[0], tx, tz, rot, tsc) is not None:
                    placed.append((tx, tz, 12.0 * tsc))
    for foot, crest, n, face_h in faces:  # 2. small pieces for what is left
        if not small or face_h < CLIFF_MIN_SMALL:
            continue
        kind, sc = _fit(small, face_h + rand.uniform(0.0, 2.0), state["last"])
        put(kind, sc, foot, crest, n, small[kind][0] * sc, rand.uniform(0.75, 0.85))
    return log.result(skipped=False, pieces=len(placed))


def _hash_node(i, j, seed):
    """A fixed number per grid node and seed (splitmix64 on Python ints)."""
    return _mix64((i * 0x9E3779B97F4A7C15 + j * 0xC2B2AE3D27D4EB4F + int(seed) * 0x165667B19E3779F9) & _M64)


# -- props in groups -----------------------------------------------------------------------

def tree_group(level, x, z, radius=13.0, family="dense", seed=0, count=None):
    """A group of pines (T5): 5 to 20 trees by the radius rule (more for a larger radius), or
    `count` (5 to 30), inside an irregular
    outline, gathered around two or three sub-centres, at least 3 to 4 m apart, taller in the middle (17 m) than at the edge
    (13 m); bushes in one or two clusters at the edge and a single young tree (5.5 to 7.5 m)
    just outside it. family: 'tall', 'dense' or 'mixed'. Each tree has its own tint.
    `count` (5 to 30) sets the number of trees instead of the radius rule (a wood's core
    group); the trees then stand closer where the outline is crowded.
    The ground under the group gets earth patches (needle litter), dry grass around it."""
    log = _Log(level)
    fam = str(family).replace("pine_", "")
    if fam not in ("tall", "dense", "mixed"):
        raise ValueError(f"tree family must be 'tall', 'dense' or 'mixed', not {family!r}")
    kinds = PINES["tall"] + PINES["dense"] if fam == "mixed" else PINES[fam]
    rand = Rand(seed, "tree_group", x, z)
    blob = Blob(rand, x, z, radius, aspect=rand.uniform(1.1, 1.5), rot=rand.angle(), amp=0.22, wobble=0.05)
    n_target = int(min(20, max(5, round(radius * radius / 14.0)))) if count is None else int(min(30, max(5, count)))
    spacing = {"tall": 3.0, "dense": 4.0, "mixed": 3.5}[fam]

    # Trees gather around two or three sub-centres inside the outline, so the group is
    # denser in places and opens up in others (not an even plantation).
    centres = []
    for _ in range(200):
        if len(centres) >= rand.int(2, 3):
            break
        cx, cz = x + rand.uniform(-1, 1) * radius, z + rand.uniform(-1, 1) * radius
        if float(blob.rho(np.array(cx), np.array(cz))) < 0.6:
            centres.append((cx, cz))
    centres = centres or [(x, z)]
    pts = []
    for attempt in range(4000):
        if len(pts) >= n_target:
            break
        if attempt and attempt % 1000 == 0:
            spacing *= 0.88  # crowded outline: allow a little closer
        cx, cz = rand.choice(centres)
        # A Gaussian offset (Box-Muller) around the sub-centre.
        g = math.sqrt(-2.0 * math.log(max(rand.random(), 1e-12)))
        ga = rand.angle()
        px, pz = cx + 0.5 * radius * g * math.cos(ga), cz + 0.5 * radius * g * math.sin(ga)
        rr = float(blob.rho(np.array(px), np.array(pz)))
        if rr > 0.92 or not level.inside(px, pz):
            continue
        if any(math.hypot(px - q[0], pz - q[1]) < spacing * rand.uniform(0.9, 1.15) for q in pts):
            continue
        pts.append((px, pz, rr))

    tall_mid, tall_edge = (17.0, 13.0) if fam != "dense" else (16.0, 12.5)
    for px, pz, rr in pts:
        target = tall_mid - (tall_mid - tall_edge) * rr * rr + rand.uniform(-0.8, 0.8)
        kind, mh = rand.choice(kinds)
        sc = min(1.12, max(0.72, min(target, 18.0) / mh))
        _place(level, kind, px, pz, rand.angle(), sc, _tint(rand, 0.07))

    a1 = rand.angle()
    clusters = [a1] if rand.random() < 0.4 else [a1, a1 + rand.uniform(1.4, 2.6)]
    nb = rand.int(3, 6)
    placed = 0
    for attempt in range(nb * 8):
        if placed >= nb:
            break
        a = rand.choice(clusters) + rand.uniform(-0.4, 0.4)
        r_edge = edge_along(blob.rho, x, z, a, 1.0, radius * 3)
        rr = r_edge * rand.uniform(0.95, 1.25)
        if _place(level, rand.choice(BUSHES), x + rr * math.cos(a), z + rr * math.sin(a), rand.angle(),
                  rand.uniform(0.8, 1.3), _tint(rand, 0.06), 1.0):
            placed += 1
    young = None
    for attempt in range(12):
        a = a1 + math.pi + rand.uniform(-0.7, 0.7)
        rr = edge_along(blob.rho, x, z, a, 1.0, radius * 3) * rand.uniform(1.25, 1.5) + 1.5
        kind, mh = rand.choice(kinds)
        young = _place(level, kind, x + rr * math.cos(a), z + rr * math.sin(a), rand.angle(),
                       rand.uniform(5.5, 7.5) / mh, _tint(rand, 0.07), 2.0)
        if young:
            break

    patch = _Patch.around(level, x, z, radius * 2.2 + 4.0)
    rho = blob.rho(patch.X, patch.Z)
    n1 = fbm(patch.X, patch.Z, rand.seed(), 3.5)
    n2 = fbm(patch.X, patch.Z, rand.seed(), 6.0)
    patch.paint("grass", 0.35 * (1.0 - smoothstep(0.8, 1.2, rho)))
    patch.paint("earth", 0.45 * smoothstep(0.02, 0.22, n1) * (1.0 - smoothstep(0.6, 1.0, rho)))
    patch.paint("grass_dry", 0.35 * smoothstep(0.95, 1.1, rho) * (1.0 - smoothstep(1.3, 1.7, rho))
                * smoothstep(-0.05, 0.2, n2))
    return log.result(trees=len(pts), young=young["id"] if young else None)


def rock_outcrop(level, x, z, seed=0):
    """A rock formation with stones around it (K1, K3, K4). Inland: a granite tor 8.4 to
    9.7 m high (rock_tor_a) on a low grassy rise that runs up to its foot, often a smaller
    tor beside it, boulders and rubble at its foot, 12 to 18 stones around it (densest near
    the foot, a few further out), tufts and pebbles; earth shows in a ragged ring at the
    foot. At the waterline (ground below 0.9 m, or water within 12 m) it becomes a coast
    formation (K5): a smaller tor on the land at the water's edge, two or three large coast
    rocks standing in the water at the waterline, single boulders in the shallows and stones
    on the land behind."""
    log = _Log(level)
    rand = Rand(seed, "rock_outcrop", x, z)
    h0 = level.sample_height(x, z)
    ring = [(a, level.sample_height(x + 12 * math.cos(a), z + 12 * math.sin(a))) for a in np.linspace(0, TWO_PI, 24, endpoint=False)
            if level.inside(x + 12 * math.cos(a), z + 12 * math.sin(a))]
    if h0 < 0.9 or any(hh < 0.0 for _, hh in ring):
        return _coast_outcrop(level, x, z, rand, log)

    theta = rand.angle()
    s_main = rand.uniform(1.02, 1.18)
    tors = [("rock_tor_a", x, z, theta, s_main)]
    if rand.random() < 0.8:
        hl = TORS["rock_tor_a"][0] * s_main
        s2 = rand.uniform(0.55, 0.72)
        side = 1 if rand.random() < 0.5 else -1
        off = side * (hl + TORS["rock_tor_c"][0] * s2 * 0.5)
        lat = rand.uniform(-2.5, 2.5)
        c, s = math.cos(theta), math.sin(theta)
        tors.append(("rock_tor_c", x + c * off + s * lat, z - s * off + c * lat, theta + rand.uniform(-0.6, 0.6), s2))

    def q_of(X, Z):
        q = None
        for kind, tx, tz, trot, sc in tors:
            hl, hw_, _ = TORS[kind]
            lx, lz = rotate(np.asarray(X) - tx, np.asarray(Z) - tz, trot)
            qi = np.hypot(lx / (hl * sc), lz / (hw_ * sc))
            q = qi if q is None else np.minimum(q, qi)
        return q

    reach = TORS["rock_tor_a"][0] * s_main * 3.2 + 8.0
    patch = _Patch.around(level, x, z, reach)
    wob = rand.seed()
    q = q_of(patch.X, patch.Z) * (1.0 + 0.08 * fbm(patch.X, patch.Z, wob, 4.0))
    patch.height(1.4 * (1.0 - smoothstep(0.9, 2.3, q)))  # flat under the rock, grass runs up to it
    for kind, tx, tz, trot, sc in tors:
        hl, hw_, _ = TORS[kind]
        _seat(level, tx, tz, trot, hl * sc, hw_ * sc)
        _place(level, kind, tx, tz, trot, sc)

    nE = fbm(patch.X, patch.Z, rand.seed(), 2.5)
    patch.paint("grass", 0.6 * (1.0 - smoothstep(1.6, 2.4, q)))
    patch.paint("earth", 0.6 * smoothstep(0.75, 0.9, q) * (1.0 - smoothstep(1.15, 1.45, q + 0.25 * nE / 0.4))
                * smoothstep(-0.2, 0.1, nE))
    patch.paint("rock", 0.62 * (1.0 - smoothstep(0.55, 0.72, q)))  # under the rock: blocks the tank there

    main = tors[0]
    hl, hw_, _ = TORS[main[0]]
    a_ax, b_ax = hl * main[4], hw_ * main[4]
    c, s = math.cos(theta), math.sin(theta)

    def around(qq, phi):
        lx, lz = a_ax * qq * math.cos(phi), b_ax * qq * math.sin(phi)
        return x + c * lx + s * lz, z - s * lx + c * lz

    def scatter(kinds, n, q_lo, q_hi, s_lo, s_hi, clear, power=1.0):
        for _ in range(n * 6):
            if n <= 0:
                break
            qq = q_lo + (q_hi - q_lo) * rand.random() ** power
            px, pz = around(qq, rand.angle())
            if float(q_of(np.array(px), np.array(pz))) < 0.95:
                continue
            if _place(level, rand.choice(kinds), px, pz, rand.angle(), rand.uniform(s_lo, s_hi), None, clear):
                n -= 1

    scatter(BOULDERS, rand.int(3, 5), 0.98, 1.25, 0.8, 1.3, 1.4)
    scatter(RUBBLE, 2, 0.98, 1.15, 0.8, 1.1, 1.0)
    scatter(STONES, rand.int(12, 18), 1.02, 1.8, 0.7, 1.8, 0.7, power=1.8)
    scatter(STONES, 3, 1.9, 2.8, 0.8, 1.5, 1.0)
    scatter(TUFTS, 6, 1.0, 1.7, 0.9, 1.4, 0.5)
    for _ in range(2):
        px, pz = around(rand.uniform(1.05, 1.35), rand.angle())
        _decal(level, rand.choice(PEBBLES), px, pz, rand.angle(), rand.uniform(2.0, 3.0), rand.uniform(1.8, 2.6))
    return log.result(coast=False, tors=len(tors))


def _coast_outcrop(level, x, z, rand, log):
    # Which way the sea lies: the direction of the lowest ground 10 to 18 m out.
    best, sea_a = None, 0.0
    for a in np.linspace(0, TWO_PI, 32, endpoint=False):
        hh = []
        for r in (10.0, 14.0, 18.0):
            px, pz = x + r * math.cos(a), z + r * math.sin(a)
            hh.append(level.sample_height(px, pz) if level.inside(px, pz) else 10.0)
        m = sum(hh) / len(hh)
        if best is None or m < best:
            best, sea_a = m, float(a)
    sx, sz = math.cos(sea_a), math.sin(sea_a)
    tx, tz = -sz, sx

    def find(ox, oz, lo, hi, d0=-14.0, d1=24.0):
        """First point from (ox, oz) along the sea direction whose height lies in lo..hi."""
        for d in np.arange(d0, d1, 0.5):
            px, pz = ox + sx * d, oz + sz * d
            if level.inside(px, pz) and lo <= level.sample_height(px, pz) <= hi:
                return px, pz
        return None

    # A tor on the land right behind the waterline, so the group reads as one formation.
    at = find(x, z, 0.5, 1.2, -24.0, 6.0)
    if at is not None:
        kind = rand.choice(["rock_tor_b", "rock_tor_c"])
        hl, hw_, _ = TORS[kind]
        sc = rand.uniform(0.85, 1.05)
        trot = rot_along(tx, tz) + rand.uniform(-0.4, 0.4)
        bx, bz = at[0] - sx * hw_ * sc * 0.5, at[1] - sz * hw_ * sc * 0.5
        _seat(level, bx, bz, trot, hl * sc, hw_ * sc)
        _place(level, kind, bx, bz, trot, sc)
    rocks = []
    n = rand.int(2, 3)
    for i in range(n):
        o = (i - (n - 1) / 2) * rand.uniform(9.0, 12.0) + rand.uniform(-1.5, 1.5)
        at = find(x + tx * o, z + tz * o, -1.3, -0.5)
        if at is None:
            continue
        sc = rand.uniform(1.2, 1.7)
        p = _place(level, rand.choice(COAST_ROCKS), at[0], at[1], rand.angle(), sc, None, 1.0)
        if p:
            rocks.append(p)
    want = rand.int(3, 5)
    for i in range(want * 6):
        if want <= 0:
            break
        o = rand.uniform(-18.0, 18.0)
        at = find(x + tx * o, z + tz * o, -2.4, -0.6, rand.uniform(1.0, 4.0), 30.0)
        if at and _place(level, rand.choice(BOULDERS), at[0], at[1], rand.angle(), rand.uniform(0.8, 1.4), None, 1.2):
            want -= 1
    for i in range(rand.int(7, 10)):
        o = rand.uniform(-15.0, 15.0)
        at = find(x + tx * o, z + tz * o, 0.45, 1.6, -18.0, 4.0)
        if at:
            j = rand.uniform(-3.0, 0.0)
            _place(level, rand.choice(STONES), at[0] + sx * j, at[1] + sz * j, rand.angle(), rand.uniform(0.8, 1.8), None, 0.7)

    patch = _Patch.around(level, x, z, 26.0)
    w = np.zeros(patch.X.shape)
    for p in rocks:
        w = np.maximum(w, 1.0 - smoothstep(3.0 * p["scale"], 7.0 * p["scale"], np.hypot(patch.X - p["x"], patch.Z - p["z"])))
    n1 = fbm(patch.X, patch.Z, rand.seed(), 2.5)
    patch.paint("rock", 0.5 * w * smoothstep(-0.2, 0.1, n1))
    patch.paint("earth", 0.4 * w * (1.0 - smoothstep(-0.2, 0.1, n1)))
    return log.result(coast=True, rocks=len(rocks))


# -- plateaus, gorges and streams --------------------------------------------------------------
#
# A plateau is raised ground with a flattish top behind a face nobody can drive (a rock cliff
# lined with cliff pieces, or a steep earth bank), climbed only by its ramps. A gorge is a
# steep-sided ravine cut down to a stream. A stream is a shallow channel below the water,
# crossed by tanks only at its fords. All three keep navigation's rule (level_lib.nav_rule):
# faces are steeper than NAV_MAX_SLOPE once smoothed and their steep core is painted rock
# above the blocking share, a stream's bed lies below NAV_DEEP_WATER (deep water, blocked
# whole; a shallow body away from the sea, such as a mire's pools, is drivable), and every
# ramp is checked again on the finished ground at export.

PLATEAU_CLIFF_TAN = 2.6  # the steepest part of a plateau's cliff face (cliff_wall lines faces above CLIFF_MIN_SLOPE)
PLATEAU_BANK_TAN = 1.6  # the steepest part of a plateau's earth bank
PLATEAU_EASE = 0.3  # share of a face's run over which its slope eases in at the foot and out at the crest
PLATEAU_TIER = 13.0  # metres: cliff faces taller than this get ledges (cliff pieces reach about 13 m x 1.3)
PLATEAU_LEDGE = 3.5  # metres: the mean width of a ledge between two tiers (it wanders 2.5 to 4.5 m)
PLATEAU_TOP_RELIEF = 1.0  # metres: the top's gentle noise spans at most this
PLATEAU_BANK_EASE = 0.35  # a bank eases in and out over more of its run: a rounded shoulder on top, a soft foot
PLATEAU_CLIFF_SHARE = 0.35  # edge="mixed": the share of the outline that is cliff, in stretches
PLATEAU_MEET_ROCK = 2.5  # metres either side of the outline: the rock that seals where cliff meets bank
# The navigation smooths the height over a 4 m box, so a low face does not read as a wall:
# measured, the slope alone let a tank up a 6 m bank and a 5 m cliff. Below these heights the
# face's middle also gets a band of rock above the blocking share, at least 2.7 m wide (wider
# than a navigation cell). erode() paints over it in patches, so below PLATEAU_MIN_HEIGHT not
# even the rock seals the face (a 4 to 5 m face was climbed): plateau() refuses such a height.
PLATEAU_SEAL_BANK = 9.0
PLATEAU_SEAL_CLIFF = 7.0
PLATEAU_MIN_HEIGHT = 6.0
RAMP_MIN_WIDTH = 6.0  # metres: the narrowest ramp tread (the smoothed slope must read the tread, not its walls)
RAMP_EASE = 0.15  # share of a ramp's length over which its grade eases in at the foot and out at the top
RAMP_CUT_TAN = 1.3  # side walls where a ramp cuts into the plateau: a steep bank of earth and damp soil
RAMP_FILL_TAN = 1.0  # side slopes where a ramp is built up above the ground
RAMP_SPUR_TAN = 0.6  # a spur ramp's sides: a grassy shoulder (steepest about 1.1 with its rounding)
RAMP_PROPS_MARGIN = 2.4  # metres beside the tread kept free of props (the tank's radius, 1.9 m, and some)
GORGE_FLOOR = 0.6  # metres: the lowest a gorge floor goes, just above navigation's water level
GORGE_WALL_TAN = 3.0  # the steepest part of a gorge wall
GORGE_TIER = 13.0  # metres: walls taller than this get ledges, as plateau faces
GORGE_LEDGE = 3.0  # metres: the mean width of those ledges
GORGE_MIN_WIDTH = 8.0  # metres of floor: the stream and its banks fit with dry strips beside them
STREAM_BED = -0.5  # metres: a stream's bed, below the water surface (y = 0) and navigation's deep water (-0.25 m)
STREAM_BANK_TAN = 0.8  # the banks rise from the bed at this slope (drivable down to the water)
STREAM_VALLEY_FLOOR = 0.6  # metres: the top of the banks; the ground falls gently to it beside the stream
STREAM_VALLEY_TAN = 0.1  # the gentle fall of the ground towards the banks
STREAM_MIN_WIDTH = 3.0  # metres at the water surface: with the banks below 0.3 m the no-go band is over 3.7 m
FORD_TOP = 0.42  # metres: a ford's crest, just above navigation's water level
FORD_EDGE = 1.0  # metres over which a ford falls back to the bed, upstream and downstream
FORD_MIN_WIDTH = 4.0  # metres along the stream: two navigation cells


def _soft_ramp(u, e):
    """0 for u <= 0, 1 for u >= 1: a straight ramp whose slope eases in and out over a share e
    (at most 0.5) at each end, so it has no crease at its foot or crest. Its steepest slope
    is 1 / (1 - e) times the mean."""
    u = np.clip(np.asarray(u, dtype=np.float64), 0.0, 1.0)
    lo = u * u / (2.0 * e)
    hi = 1.0 - e - (1.0 - u) ** 2 / (2.0 * e)
    return np.where(u < e, lo, np.where(u > 1.0 - e, hi, u - 0.5 * e)) / (1.0 - e)


def _face_run(height, tan, tier, ledge, ease=None):
    """(tiers, tier height, run of one tier, whole horizontal width) of a steep face."""
    ease = PLATEAU_EASE if ease is None else ease
    n = max(1, int(math.ceil(height / tier - 1e-9)))
    ht = height / n
    run = ht / (tan * (1.0 - ease))
    return n, ht, run, n * run + (n - 1) * ledge


def _face_rise(dist, height, tan, tier, ledge, mean_ledge, ease=None):
    """Height (0 to `height`) of a steep face at horizontal distance `dist` from its foot:
    tiers of at most `tier` metres, each a straight face of steepest slope `tan` eased in at
    its foot and out at its crest (PLATEAU_EASE), split by ledges `ledge` metres wide (a
    number or one per node; `mean_ledge` sizes the tiers)."""
    ease = PLATEAU_EASE if ease is None else ease
    n, ht, run, _ = _face_run(height, tan, tier, mean_ledge, ease)
    out = np.zeros(np.shape(dist))
    for k in range(n):
        out = out + ht * _soft_ramp((dist - k * (run + ledge)) / run, ease)
    return out


def _smooth_loop(points, spacing=1.0):
    """A closed Catmull-Rom spline through the points, resampled every `spacing` metres:
    (N, 2), the last point equal to the first."""
    P = np.asarray(points, dtype=np.float64)
    if P.ndim == 2 and len(P) > 3 and np.allclose(P[0], P[-1]):
        P = P[:-1]
    if P.ndim != 2 or P.shape[1] != 2 or len(P) < 3:
        raise ValueError("an outline needs at least three (x, z) points")
    n = len(P)
    t = np.linspace(0.0, 1.0, 32, endpoint=False)[:, None]
    parts = []
    for i in range(n):
        p0, p1, p2, p3 = P[(i - 1) % n], P[i], P[(i + 1) % n], P[(i + 2) % n]
        parts.append(0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                            + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t))
    parts.append(P[0][None, :])
    dense = np.vstack(parts)
    seg = np.hypot(*np.diff(dense, axis=0).T)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    m = max(4, int(math.ceil(cum[-1] / spacing)) + 1)
    s = np.linspace(0.0, cum[-1], m)
    out = np.stack([np.interp(s, cum, dense[:, 0]), np.interp(s, cum, dense[:, 1])], axis=1)
    out[-1] = out[0]
    return out


def _inside(patch, loop):
    """(nz, nx) bool over a patch: the nodes inside a closed polyline (even-odd rule)."""
    X, Z = patch.X, patch.Z
    zs = Z[:, 0]
    inside = np.zeros(X.shape, dtype=bool)
    for k in range(len(loop) - 1):
        x0, z0 = loop[k]
        x1, z1 = loop[k + 1]
        if z0 == z1:
            continue
        j0 = int(np.searchsorted(zs, min(z0, z1), side="left"))
        j1 = int(np.searchsorted(zs, max(z0, z1), side="right"))
        if j0 >= j1:
            continue
        Zs, Xs = Z[j0:j1], X[j0:j1]
        cross = (z0 > Zs) != (z1 > Zs)
        xc = x0 + (Zs - z0) * (x1 - x0) / (z1 - z0)
        inside[j0:j1] ^= cross & (Xs < xc)
    return inside


def _clear_props(level, mask):
    """Removes the props already placed whose footprint touches the (nz, nx) mask (ground a
    landform has just reshaped under them), without keeping later props off it."""
    before = None if level.no_props is None else level.no_props.copy()
    level.keep_props_off(mask)
    level.no_props = before


def _full(level, patch, values, fill=False):
    """A patch array laid into a whole-level array (outside the patch: `fill`)."""
    out = np.full(level.height.shape, fill, dtype=np.asarray(values).dtype)
    out[patch.sl] = values
    return out


def _pick(rand, mask):
    """A random node (x, z) of a patch-sized index set (tuple of arrays from np.nonzero), or None."""
    js, is_ = mask
    if len(js) == 0:
        return None
    k = rand.int(0, len(js) - 1)
    return int(js[k]), int(is_[k])


def _scatter_nodes(level, patch, rand, where, kinds, n, s_lo, s_hi, clear, jitter=0.25):
    """Places up to n props of `kinds` on random nodes of a patch where `where` holds."""
    idx = np.nonzero(where)
    placed = 0
    for _ in range(n * 6):
        if placed >= n:
            break
        at = _pick(rand, idx)
        if at is None:
            break
        j, i = at
        px = float(patch.X[j, i]) + rand.uniform(-jitter, jitter)
        pz = float(patch.Z[j, i]) + rand.uniform(-jitter, jitter)
        if _place(level, rand.choice(kinds), px, pz, rand.angle(), rand.uniform(s_lo, s_hi), None, clear):
            placed += 1
    return placed


def plateau(level, outline, height, ramps, edge="cliff", seed=0, cliff_share=PLATEAU_CLIFF_SHARE,
            bank_tan_south=None):
    """Raised ground with a flattish top, `height` metres above the mean ground around its
    foot, inside `outline` (a closed list of (x, z) points, smoothed into a spline and
    wobbled a metre or two, so no edge runs straight). The top carries a gentle relief of at
    most PLATEAU_TOP_RELIEF. The outline marks the middle of the face; the face is
      edge="cliff"  grey rock, steepest slope PLATEAU_CLIFF_TAN, split by ledges of about
                    PLATEAU_LEDGE metres into tiers of at most PLATEAU_TIER metres (so the
                    cliff pieces fit), lined with cliff pieces (cliff_wall); rubble,
                    boulders and stones at its foot;
      edge="bank"   a steep earth bank (steepest slope PLATEAU_BANK_TAN) with a rounded
                    shoulder at the top and a soft foot (PLATEAU_BANK_EASE), bare earth with
                    damp soil and grey rock breaking out of its steep core; stones at its foot;
      edge="mixed"  the two in stretches along the outline: cliff over about `cliff_share`
                    of it, in runs of tens of metres, bank elsewhere, blending where they meet
                    (a hill with a flat top whose flanks break into rock here and there).
    `bank_tan_south` (a tangent below PLATEAU_BANK_TAN, at least NAV_MAX_SLOPE + 0.25) makes the
    banks that face the camera (outward towards +z) gentler, so they catch the sky instead of
    reading as a dark band in the low sun's shade; their steep middle still seals them.
    No tank climbs the face: `height` must be at least PLATEAU_MIN_HEIGHT, and faces lower
    than PLATEAU_SEAL_BANK or PLATEAU_SEAL_CLIFF also get a band of rock above the blocking
    share along their middle.
    `ramps` is a list of ((x0, z0), (x1, z1), width): a ramp from the foot (x0, z0) to the
    top (x1, z1), about `width` metres of tread (at least RAMP_MIN_WIDTH; it wanders +-10 %
    and the ramp meanders slightly between its ends). More points before the width,
    ((x0, z0), (xa, za), ..., (x1, z1), width), make a ramp along a spline through them, for
    hairpins. In place of the width a dict {"width": w, "style": "spur"} makes the
    ramp a spur: a shoulder of ground built out from the face along the flank, its sides
    grassy (style "cut", the default, paints them as a bare earth bank). The tread rises from
    the ground at the foot to the top along its
    length (eased over RAMP_EASE of it at both ends), level across, cut into the plateau
    between steep side walls and built up above lower ground on side slopes; it is painted
    earth and kept free of props (RAMP_PROPS_MARGIN beside it too). A ramp whose graded
    slope would exceed NAV_MAX_SLOPE raises ValueError("plateau ramp <i> at (<x>, <z>) is too
    steep: <tan> > 0.95"); the export checks every ramp again on the finished ground.
    Props already standing where the plateau rises are removed.
    Returns the landform dict with "top" (an (nz, nx) bool mask of the top, past the crest),
    "ramps" (each ramp's centre line from foot to top, [(x, z), ...] every metre, for a path
    to follow) and "height" (the top's mean height in metres)."""
    if edge not in ("cliff", "bank", "mixed"):
        raise ValueError(f"plateau edge must be 'cliff', 'bank' or 'mixed', not {edge!r}")
    log = _Log(level)
    loop = _smooth_loop(outline, 1.0)
    cx, cz = (float(v) for v in loop[:-1].mean(axis=0))
    if not height >= PLATEAU_MIN_HEIGHT:
        raise ValueError(f"plateau at ({cx:.0f}, {cz:.0f}): a height of {height} m is less than {PLATEAU_MIN_HEIGHT} m; "
                         f"navigation would not read so low a face as a wall (use a hill instead)")
    rand = Rand(seed, "plateau", cx, cz)
    n_tiers, _, _, Wc = _face_run(height, PLATEAU_CLIFF_TAN, PLATEAU_TIER, PLATEAU_LEDGE)
    if bank_tan_south is not None and not (NAV_MAX_SLOPE + 0.25 <= bank_tan_south <= PLATEAU_BANK_TAN):
        raise ValueError(f"plateau at ({cx:.0f}, {cz:.0f}): bank_tan_south {bank_tan_south} must lie between "
                         f"{NAV_MAX_SLOPE + 0.25:.2f} and {PLATEAU_BANK_TAN} (the bank must stay sealed)")
    gentlest = PLATEAU_BANK_TAN if bank_tan_south is None else bank_tan_south
    _, _, _, Wb_max = _face_run(height, gentlest, height + 1.0, PLATEAU_LEDGE, PLATEAU_BANK_EASE)
    W = {"cliff": Wc, "bank": Wb_max, "mixed": max(Wc, Wb_max)}[edge]

    parsed = []
    for i, rp in enumerate(ramps):
        if len(rp) < 3:
            raise ValueError(f"plateau ramp {i}: give ((x0, z0), (x1, z1), width)")
        spec = rp[-1] if isinstance(rp[-1], dict) else {"width": rp[-1]}
        pts, width, style = np.asarray(rp[:-1], dtype=np.float64), float(spec["width"]), spec.get("style", "cut")
        if pts.ndim != 2 or pts.shape[1] != 2:
            raise ValueError(f"plateau ramp {i}: its points must be (x, z) pairs")
        if style not in ("cut", "spur"):
            raise ValueError(f"plateau ramp {i}: style must be 'cut' or 'spur', not {style!r}")
        if width < RAMP_MIN_WIDTH:
            raise ValueError(f"plateau ramp {i} at ({pts[0][0]:.1f}, {pts[0][1]:.1f}): its width {width} m is "
                             f"less than {RAMP_MIN_WIDTH} m")
        parsed.append((pts, width, style))

    margin = W / 2.0 + 30.0
    xs = [loop[:, 0]] + [p[:, 0] for p, _, _ in parsed]
    zs = [loop[:, 1]] + [p[:, 1] for p, _, _ in parsed]
    patch = _Patch(level, min(float(a.min()) for a in xs) - margin, min(float(a.min()) for a in zs) - margin,
                   max(float(a.max()) for a in xs) + margin, max(float(a.max()) for a in zs) + margin)
    X, Z = patch.X, patch.Z
    inside = _inside(patch, loop)
    F = _LineField(patch, loop, W + 30.0)
    r = np.where(inside, F.d, -F.d)  # signed: + inside; +-inf beyond the field's reach
    s_wob, s_fine, s_rel, s_ledge = rand.seed(), rand.seed(), rand.seed(), rand.seed()
    wob = 1.4 * np.tanh(fbm(X, Z, s_wob, 16.0, 3) / 0.4) + 0.45 * fbm(X, Z, s_fine, 4.5, 2) / 0.4
    rw = r + wob

    # Which stretches of the outline are cliff (wc 1) and which bank (0): noise read round the
    # loop on a circle, so it meets itself at the seam, cut at the quantile that gives
    # cliff_share.
    if edge == "mixed":
        s_edge = rand.seed()
        L_loop = F.length
        rad = L_loop / TWO_PI

        def along(t):
            a = np.asarray(t) / L_loop * TWO_PI
            return fbm(rad * np.cos(a), rad * np.sin(a), s_edge, 55.0, 2) / 0.4

        th = float(np.quantile(along(np.arange(0.0, L_loop, 1.0)), 1.0 - cliff_share))
        wc = smoothstep(th - 0.12, th + 0.12, along(F.t))
    else:
        wc = np.full(X.shape, 1.0 if edge == "cliff" else 0.0)
    wb = 1.0 - wc

    def dist_from_foot(width):
        return np.where(np.isfinite(rw), rw + width / 2.0, np.where(rw > 0, 1e6, -1e6))

    # The bank's steepest slope: gentler where it faces the camera (outward towards +z).
    if bank_tan_south is None:
        tan_b = PLATEAU_BANK_TAN
    else:
        ox, oz = X - cx, Z - cz
        facing = oz / np.maximum(np.hypot(ox, oz), 1e-9)
        tan_b = PLATEAU_BANK_TAN + (bank_tan_south - PLATEAU_BANK_TAN) * smoothstep(0.15, 0.75, facing)
    _, _, _, Wb = _face_run(height, tan_b, height + 1.0, PLATEAU_LEDGE, PLATEAU_BANK_EASE)
    dist_c, dist_b = dist_from_foot(Wc), dist_from_foot(Wb)
    dist = dist_c * wc + dist_b * wb  # metres from the foot
    Wn = Wc * wc + Wb * wb  # the face's width here
    ring = (dist < -3.0) & (dist > -15.0)
    if not ring.any():
        raise ValueError(f"plateau at ({cx:.0f}, {cz:.0f}): no ground around its foot lies on the level")
    base = float(patch.h[ring].mean())
    top = base + height

    def relief(XX, ZZ):
        return 0.5 * PLATEAU_TOP_RELIEF * np.tanh(fbm(XX, ZZ, s_rel, 30.0, 3) / 0.35)

    ledge = PLATEAU_LEDGE + 1.0 * np.tanh(fbm(X, Z, s_ledge, 10.0, 2) / 0.35)
    p_c = _face_rise(dist_c, height, PLATEAU_CLIFF_TAN, PLATEAU_TIER, ledge, PLATEAU_LEDGE) / height
    p_b = _face_rise(dist_b, height, tan_b, height + 1.0, ledge, PLATEAU_LEDGE, PLATEAU_BANK_EASE) / height
    if edge == "mixed":
        # Never a blend of the two profiles alone: where cliff and bank meet, their average
        # would soften the face into a climbable terrace. The cliff stretches keep the bank's
        # skirt below them, so the face is at least as steep as the bank everywhere.
        p = p_b * wb + np.maximum(p_c, p_b) * wc
    else:
        p = p_c * wc + p_b * wb
    foot_h = [level.sample_height(float(pts[0][0]), float(pts[0][1])) for pts, _, _ in parsed]
    _clear_props(level, _full(level, patch, dist > -2.0))
    patch.height((top + relief(X, Z) - patch.h) * p)

    # Ramps, through the same patch (one stamp for the whole landform, so erode() does not
    # soften the plateau's own faces as where two landforms overlap).
    lines = []
    band = np.zeros(X.shape, dtype=bool)  # tread and side walls: no cliff pieces
    tread = np.zeros(X.shape, dtype=bool)
    tread_paint = np.zeros(X.shape)
    spur_side = np.zeros(X.shape)  # the grassy sides of spur ramps
    cut_deep = np.zeros(X.shape, dtype=bool)
    for i, (pts, width, style) in enumerate(parsed):
        line = smooth_line(pts, 1.0)
        # A slight meander, held still at the foot and the top, so no ramp runs ruler-straight.
        sd = np.diff(line, axis=0)
        tang = np.vstack([sd, sd[-1:]])
        tang /= np.maximum(np.hypot(tang[:, 0], tang[:, 1]), 1e-9)[:, None]
        tt = np.arange(len(line)) * 1.0
        wig = (0.1 * width * np.tanh(fbm1(tt, rand.seed(), 24.0) / 0.4)
               * smoothstep(0.0, 12.0, tt) * smoothstep(0.0, 12.0, tt[-1] - tt))
        line = line + np.stack([tang[:, 1], -tang[:, 0]], axis=1) * wig[:, None]
        w_seed = rand.seed()
        seg = np.hypot(*np.diff(line, axis=0).T)
        cum = np.concatenate([[0.0], np.cumsum(seg)])
        L = float(cum[-1])
        h0 = foot_h[i]
        h1 = top + float(relief(np.array(pts[-1][0]), np.array(pts[-1][1])))
        prof = h0 + (h1 - h0) * _soft_ramp(cum / L, RAMP_EASE)
        g = float(np.max(np.abs(np.diff(prof)) / np.maximum(seg, 1e-9)))
        if g > NAV_MAX_SLOPE:
            raise ValueError(f"plateau ramp {i} at ({pts[0][0]:.1f}, {pts[0][1]:.1f}) is too steep: "
                             f"{g:.2f} > {NAV_MAX_SLOPE}")
        fill_tan = RAMP_SPUR_TAN if style == "spur" else RAMP_FILL_TAN
        reach = width / 2.0 + max(height, 4.0) / fill_tan + 4.0
        RF = _LineField(patch, line, reach, blur=False)
        ok = RF.valid
        hw = width / 2.0 * (1.0 + 0.1 * np.tanh(fbm1(RF.t, w_seed, 20.0) / 0.4))  # the tread's width wanders
        T = np.interp(RF.t, cum, prof)
        cut = T - patch.h
        side = np.where(cut < 0, 0.8 + np.abs(cut) / RAMP_CUT_TAN, 1.0 + np.abs(cut) / fill_tan)
        d = np.where(ok, RF.d, 1e9)
        # A spur's sides round off at the top and spread at the foot (a shoulder, not a wall).
        w = 1.0 - _soft_ramp((d - hw) / side, 0.45 if style == "spur" else 0.3)
        if style == "spur":
            # On the plateau's side a spur is built against the face: the ground between the
            # tread and the face is filled up to the tread (no trench behind the spur); cuts
            # into the face keep their ordinary walls.
            mid = len(line) // 2
            tx_, tz_ = line[min(mid + 1, len(line) - 1)] - line[max(mid - 1, 0)]
            towards = np.sign((cx - line[mid][0]) * tz_ - (cz - line[mid][1]) * tx_ + 1e-12)
            inner = (RF.s * towards) > 0
            w_in = 1.0 - _soft_ramp((d - hw) / (side + 12.0), 0.45)
            dh = np.where(cut > 0, cut * np.where(inner, np.maximum(w, w_in), w), cut * w)
        else:
            dh = cut * w
        patch.height(np.where(ok, dh, 0.0))
        tread |= ok & (d <= hw + RAMP_PROPS_MARGIN)
        band |= ok & (d <= hw + side + 3.0)
        tread_paint = np.maximum(tread_paint, (1.0 - smoothstep(hw - 0.5, hw + 1.0, d)) * ok)
        if style == "spur":
            spur_side = np.maximum(spur_side, ok * (cut > 0.3) * (d > hw) * (1.0 - smoothstep(hw + side, hw + side + 3.0, d)))
        cut_deep |= ok & (d <= hw + side) & (cut < -0.5)
        name = f"plateau ramp {i} at ({pts[0][0]:.1f}, {pts[0][1]:.1f})"
        level.add_ramp_check(line, name)
        lines.append([(float(a), float(b)) for a, b in line])
    level.keep_props_off(_full(level, patch, tread))

    # Paint: the face, its lip and foot, the top, the ramps.
    slope = patch.slope()
    nR = fbm(X, Z, rand.seed(), 3.0)
    nE = fbm(X, Z, rand.seed(), 4.0)
    nD = fbm(X, Z, rand.seed(), 9.0)
    face = (dist > -1.0) & (dist < Wn + 1.0) & ~band
    steep = smoothstep(0.75, 1.2, slope)
    near_face = (dist > -4.0) & (dist < Wn + 3.0)
    # Cliff stretches: grey rock; bank stretches: earth, damp soil, rock breaking out.
    # A bank is a grassy flank whose steep core breaks open into earth in patches (the board's
    # hill banks), not a bare wall.
    patch.paint("earth", 0.55 * wc * smoothstep(0.45, 0.9, slope) * near_face)
    patch.paint("earth", 0.75 * wb * smoothstep(0.8, 1.35, slope) * near_face * smoothstep(-0.25, 0.15, nE))
    patch.paint("mud", 0.3 * wb * steep * face * smoothstep(-0.1, 0.2, nE))  # damp soil, below the water field's 0.45
    patch.paint("rock", wb * 0.4 * smoothstep(1.1, 1.5, slope) * face * smoothstep(0.0, 0.25, nR))
    patch.paint("rock", wc * (0.72 + 0.2 * smoothstep(-0.1, 0.2, nR)) * steep * face)
    # A bank's rounded shoulder keeps its grass where it is gentle.
    patch.paint("grass", 0.55 * wb * (1.0 - smoothstep(0.5, 1.0, slope)) * near_face)
    lip = smoothstep(Wn - 0.5, Wn + 0.5, dist) * (1.0 - smoothstep(Wn + 1.5, Wn + 3.5 + 2.0 * nE, dist))
    patch.paint("earth", 0.45 * lip * wc * smoothstep(-0.15, 0.1, nE) * ~band)
    foot = smoothstep(-7.0 - 2.0 * nE, -5.0, dist) * (1.0 - smoothstep(-0.5, 0.5, dist))
    patch.paint("earth", 0.5 * foot * ~band)
    patch.paint("rock", (0.35 * wc + 0.2 * wb) * foot * smoothstep(0.0, 0.2, nR) * ~band)
    on_top = smoothstep(Wn + 3.0, Wn + 6.0, dist)
    patch.paint("grass_dry", 0.2 * on_top * smoothstep(0.05, 0.3, nD))
    # The ramp: an earth tread; a cut ramp's walls are a bare bank of earth and damp soil (no
    # cliff pieces there: they would stand on the tread); a spur's sides are grass with dry
    # grass and earth showing through.
    beside = band & (slope > 0.6) & (tread_paint < 0.5) & (spur_side < 0.5)
    patch.paint("earth", 0.8 * smoothstep(0.6, 1.0, slope) * beside)
    patch.paint("mud", 0.3 * smoothstep(0.9, 1.4, slope) * beside * smoothstep(-0.1, 0.2, nE))
    patch.paint("rock", 0.3 * smoothstep(1.2, 1.8, slope) * beside * smoothstep(0.0, 0.25, nR))
    patch.paint("grass", 0.75 * spur_side * (1.0 - tread_paint))
    patch.paint("grass_dry", 0.35 * spur_side * (1.0 - tread_paint) * smoothstep(-0.05, 0.25, nD))
    patch.paint("earth", 0.35 * spur_side * (1.0 - tread_paint) * smoothstep(0.65, 1.0, slope) * smoothstep(0.0, 0.3, nE))
    patch.paint("earth", 0.85 * tread_paint)
    if edge == "mixed":
        # Where cliff and bank meet, the face's middle is rock above the blocking share (the
        # blend of two profiles can leave a climbable line; this closes it), last but one.
        meet = (wc > 0.03) & (wc < 0.97) & (np.abs(rw) < PLATEAU_MEET_ROCK) & ~band
        patch.paint("rock", 0.9 * meet)
    seal = height < PLATEAU_SEAL_BANK if edge != "cliff" else height < PLATEAU_SEAL_CLIFF
    if seal:  # last: nothing paints over it
        core = (np.abs(dist - Wn / 2.0) < np.maximum(0.35 * Wn, 1.6) + 0.25 * np.clip(nE / 0.4, -1.0, 1.0)) & ~band
        patch.paint("rock", 0.85 * core)

    # Props: cliff pieces on the cliff stretches (not on the ramps), debris at the foot, tufts
    # on the lip.
    if edge != "bank":
        cliff_wall(level, _full(level, patch, (dist > -2.0) & (dist < Wn + 2.0) & ~band & (wc > 0.5)), seed=seed)
    L_loop = float(np.hypot(*np.diff(loop, axis=0).T).sum())
    foot_zone = (dist > -6.0) & (dist < -0.5) & ~band
    lip_zone = (dist > Wn + 0.4) & (dist < Wn + 1.8) & ~band
    share_c = float(np.mean(wc[(dist > 0) & (dist < Wn)])) if edge == "mixed" else (1.0 if edge == "cliff" else 0.0)
    if share_c > 0:
        _scatter_nodes(level, patch, rand, foot_zone & (dist > -4.0) & (wc > 0.5), BOULDERS,
                       int(5 * share_c * L_loop / 100), 0.9, 1.5, 1.4)
        _scatter_nodes(level, patch, rand, foot_zone & (dist > -3.0) & (wc > 0.5), RUBBLE,
                       int(3 * share_c * L_loop / 100), 0.8, 1.2, 1.0)
    _scatter_nodes(level, patch, rand, foot_zone, STONES, int(12 * L_loop / 100), 0.8, 1.8, 0.6)
    _scatter_nodes(level, patch, rand, lip_zone, TUFTS, int(10 * L_loop / 100), 0.9, 1.4, 0.4)

    top_mask = (dist > Wn + 1.5) & ~cut_deep
    return log.result(top=_full(level, patch, top_mask), ramps=lines, height=top, tiers=n_tiers)


def _stream_cut(level, line, width, rand, fords, name, valley=True):
    """The channel of a stream along a dense line (1 m spacing): its bed at STREAM_BED, banks
    at STREAM_BANK_TAN up to STREAM_VALLEY_FLOOR, from where low ground rises gently
    (STREAM_VALLEY_TAN) back to its own height, so the banks stay low (valley=False, or
    ground more than about 2 m above the banks, as a gorge's walls: the banks run straight up
    to the ground, and in a gorge (valley=False) they stop at its floor, never cutting back
    its walls); the width at the water
    surface wanders +-20 % about `width` and the edges are ragged. Each ford (x, z, width)
    raises the bed to FORD_TOP over about `width` metres along the stream, its crest crossing
    a little askew with ragged edges. Paints the bed, the banks and the fords and places
    stones and tufts. Returns the fords' points on the line [(x, z), ...]."""
    if width < STREAM_MIN_WIDTH:
        raise ValueError(f"{name}: width {width} m is less than {STREAM_MIN_WIDTH} m (the water must close "
                         f"two navigation cells)")
    seg = np.hypot(*np.diff(line, axis=0).T)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    hw0 = width / 2.0
    reach = hw0 * 1.2 + 24.0
    patch = _Patch.around_line(level, line, reach + 1.0)
    F = _LineField(patch, line, reach)
    ok = F.valid
    X, Z = patch.X, patch.Z
    hw = hw0 * (1.0 + 0.2 * np.tanh(fbm1(F.t, rand.seed(), 14.0) / 0.4))
    d = np.where(ok, F.d, 1e9)
    de = d + 0.3 * fbm(X, Z, rand.seed(), 2.5, 2) / 0.4  # ragged edges

    ford_w = np.zeros(X.shape)
    ford_pts = []
    for fx, fz, fwidth in fords:
        fx, fz, fwidth = float(fx), float(fz), float(fwidth)
        if fwidth < FORD_MIN_WIDTH:
            raise ValueError(f"{name}: the ford at ({fx:.1f}, {fz:.1f}) is {fwidth} m wide, less than {FORD_MIN_WIDTH} m")
        dd = np.hypot(line[:, 0] - fx, line[:, 1] - fz)
        k = int(np.argmin(dd))
        if dd[k] > max(fwidth, 2.0 * width):
            raise ValueError(f"{name}: the ford at ({fx:.1f}, {fz:.1f}) lies {dd[k]:.1f} m from the stream")
        tf = float(cum[k])
        ford_pts.append((float(line[k, 0]), float(line[k, 1])))
        along = np.abs(F.t - tf + rand.uniform(-0.3, 0.3) * F.s + 0.5 * fbm(X, Z, rand.seed(), 3.0) / 0.4)
        ford_w = np.maximum(ford_w, 1.0 - _soft_ramp((along - fwidth / 2.0) / FORD_EDGE, 0.3))
    ford_w = ford_w * ok
    stones = fbm(X, Z, rand.seed(), 1.3)
    bed = STREAM_BED + (FORD_TOP + 0.06 * np.clip(stones / 0.4, 0.0, 1.0) - STREAM_BED) * ford_w
    d0 = np.maximum(0.5, hw - (SEA_LEVEL - STREAM_BED) / STREAM_BANK_TAN)  # where the flat bed ends
    channel = bed + np.clip(de - d0, 0.0, None) * STREAM_BANK_TAN
    h = patch.h
    if not valley:
        # In a gorge the banks stop at its floor: the channel never cuts the walls back to
        # STREAM_BANK_TAN (they keep their steep face and their cliff pieces).
        channel = np.where(channel <= GORGE_FLOOR + 0.35, channel, 1e3)
    if valley:
        vt = STREAM_VALLEY_FLOOR + np.clip(de - hw - 0.5, 0.0, None) * STREAM_VALLEY_TAN
        # Only low ground leans down to the banks; hills and walls beside the stream are left.
        fade = (1.0 - smoothstep(reach - 8.0, reach, d)) * (1.0 - smoothstep(1.8, 3.0, h - STREAM_VALLEY_FLOOR))
        hv = h + (softmin([h, vt], 0.3) - h) * fade
    else:
        hv = h
    new = np.minimum(softmin([hv, channel], 0.2), h)
    new += (np.minimum(np.minimum(hv, channel), h) - new) * ford_w  # no soft lowering of a ford's crest
    _clear_props(level, _full(level, patch, ok & (new < h - 0.1) & (de < hw + 2.0)))
    patch.height(np.where(ok, new - h, 0.0))

    h = patch.h
    nB = fbm(X, Z, rand.seed(), 3.0)
    nW = fbm(X, Z, rand.seed(), 5.0)
    near = ok * (1.0 - smoothstep(hw + 3.0, hw + 6.0, de))
    under = (1.0 - smoothstep(-0.05, 0.05, h)) * near * (1.0 - ford_w)
    patch.paint("sand_wet", 0.6 * under)
    patch.paint("earth", 0.35 * under * smoothstep(-0.1, 0.2, nB))
    patch.paint("rock", 0.3 * under * smoothstep(0.1, 0.3, nB))
    bank = smoothstep(-0.05, 0.1, h) * (1.0 - smoothstep(0.9, 1.5 + 0.4 * nW, h)) * near * (1.0 - ford_w)
    patch.paint("earth", 0.55 * bank * smoothstep(-0.2, 0.15, nW))
    patch.paint("mud", 0.35 * bank * (1.0 - smoothstep(0.3, 0.7, h)))  # damp, below the water field's 0.45
    on_ford = ford_w * (1.0 - smoothstep(hw + 0.5 + 1.2 * nW / 0.4, hw + 3.0 + 1.5 * nW / 0.4, de))
    patch.paint("sand_wet", 0.5 * on_ford * (1.0 - ford_w) * smoothstep(-0.1, 0.2, nW))  # wet sand where it falls to the bed
    patch.paint("mud", 0.85 * on_ford)

    # Stones on each ford, mostly along its upstream and downstream edges; tufts and stones on
    # the banks.
    for fx, fz, fwidth in fords:
        k = int(np.argmin(np.hypot(line[:, 0] - float(fx), line[:, 1] - float(fz))))
        tf = float(cum[k])
        px, pz, ux, uz = F.at(tf)
        for o in (-0.45, 0.45):  # gravel on the crest
            _decal(level, rand.choice(PEBBLES), px + uz * o * hw0, pz - ux * o * hw0, rand.angle(),
                   rand.uniform(2.2, 3.2), rand.uniform(1.8, 2.6))
        placed = 0
        for _ in range(80):
            if placed >= 12:
                break
            edge_t = tf + (1 if rand.random() < 0.5 else -1) * float(fwidth) / 2.0 * rand.uniform(0.6, 1.05)
            if rand.random() < 0.25:
                edge_t = tf + rand.uniform(-0.4, 0.4) * float(fwidth)
            px, pz, ux, uz = F.at(edge_t)
            o = rand.uniform(-1.1, 1.1) * hw0
            if _place(level, rand.choice(STONES), px + uz * o, pz - ux * o, rand.angle(), rand.uniform(0.8, 1.6), None, 0.5):
                placed += 1
    L = float(cum[-1])
    _scatter_nodes(level, patch, rand, ok & (h > 0.5) & (h < 1.3) & (d < hw + 4.0) & (ford_w < 0.05), TUFTS,
                   int(8 * L / 100), 0.9, 1.4, 0.4)
    _scatter_nodes(level, patch, rand, ok & (h > 0.45) & (h < 1.0) & (d < hw + 3.0) & (ford_w < 0.05), STONES,
                   int(5 * L / 100), 0.8, 1.5, 0.6)
    return ford_pts


def stream(level, points, width=4.0, seed=0, fords=()):
    """A shallow stream along a spline through the points (they run downstream; let the last
    reach the sea or a low): a channel `width` metres wide at the water surface (wandering
    +-15 %, at least STREAM_MIN_WIDTH), its bed at STREAM_BED (below the water surface y = 0,
    so the water shows, and below navigation's water level, so it is no-go), its banks rising
    at STREAM_BANK_TAN to the ground, a rounded pool where it starts. A slight meander rides
    on the spline. The bed is wet sand, earth and stones seen through the water; the banks
    earth and damp soil; tufts and stones along them.
    Each ford (x, z, width) is a stony crossing where the stream passes nearest (x, z):
    `width` metres along the stream (at least FORD_MIN_WIDTH) its bed rises to FORD_TOP, just
    above navigation's water level, falling back over FORD_EDGE metres either side; painted
    mud and wet sand (drivable at mud speed), with a few stones along its edges. Props already
    standing in the channel are removed. Returns the landform dict with "fords" (each ford's
    point on the stream) and "line" (the stream's centre line)."""
    log = _Log(level)
    pts = np.asarray(points, dtype=np.float64)
    rand = Rand(seed, "stream", float(pts[0][0]), float(pts[0][1]))
    line = smooth_line(pts, 1.0)
    seg = np.diff(line, axis=0)
    tang = np.vstack([seg, seg[-1:]])
    tang /= np.maximum(np.hypot(tang[:, 0], tang[:, 1]), 1e-9)[:, None]
    tt = np.arange(len(line)) * 1.0
    wiggle = 0.35 * width * fbm1(tt, rand.seed(), 18.0) / 0.4 * smoothstep(0, 10, tt) * smoothstep(0, 10, tt[-1] - tt)
    line = line + np.stack([tang[:, 1], -tang[:, 0]], axis=1) * np.clip(wiggle, -0.5 * width, 0.5 * width)[:, None]
    name = f"stream (seed {seed}) from ({pts[0][0]:.0f}, {pts[0][1]:.0f})"
    ford_pts = _stream_cut(level, line, float(width), rand, fords, name)
    return log.result(fords=ford_pts, line=[(float(a), float(b)) for a, b in line])


def gorge(level, points, depth, width, seed=0):
    """A steep-sided ravine along a spline through the points (they run downstream), with a
    stream at the bottom. Its floor lies `depth` metres below the ground along the line
    (smoothed over about 12 m), never lower than GORGE_FLOOR (just above navigation's water)
    and never rising downstream; it is `width` metres wide (at least GORGE_MIN_WIDTH,
    wandering +-15 %). The walls rise from the floor at up to GORGE_WALL_TAN until they meet
    the ground, split by ledges into tiers of at most GORGE_TIER metres, grey rock lined with
    cliff pieces (cliff_wall); the ends are rounded, steep heads. Where the floor has reached
    GORGE_FLOOR a stream runs along the bottom (the same channel as stream(), up to 4 m wide):
    give a depth that reaches the water for a wet gorge; above it the bottom is a dry bed of
    earth and stones. The stream is what stops a tank crossing; a dry stretch is only sealed
    by its walls, and walls lower than about PLATEAU_MIN_HEIGHT can be climbed (as a low
    plateau face). Props already standing in the cut are removed. Returns the landform
    dict with "line" (the centre line), "floor" (its lowest and highest height) and
    "stream" (True when a stream runs in it)."""
    if not depth > 0:
        raise ValueError("gorge depth must be above 0")
    if width < GORGE_MIN_WIDTH:
        raise ValueError(f"gorge width {width} m is less than {GORGE_MIN_WIDTH} m (the stream and its banks)")
    log = _Log(level)
    pts = np.asarray(points, dtype=np.float64)
    rand = Rand(seed, "gorge", float(pts[0][0]), float(pts[0][1]))
    line = smooth_line(pts, 1.0)
    seg = np.diff(line, axis=0)
    tang = np.vstack([seg, seg[-1:]])
    tang /= np.maximum(np.hypot(tang[:, 0], tang[:, 1]), 1e-9)[:, None]
    tt = np.arange(len(line)) * 1.0
    wiggle = 0.1 * width * fbm1(tt, rand.seed(), 20.0) / 0.4 * smoothstep(0, 8, tt) * smoothstep(0, 8, tt[-1] - tt)
    line = line + np.stack([tang[:, 1], -tang[:, 0]], axis=1) * wiggle[:, None]
    seg = np.hypot(*np.diff(line, axis=0).T)
    cum = np.concatenate([[0.0], np.cumsum(seg)])

    G = sample_heights(level, line[:, 0], line[:, 1])
    for _ in range(3):
        G = _running_mean(G, 13)
    floor = np.minimum.accumulate(np.maximum(G - depth, GORGE_FLOOR))
    # The walls' height: the ground beside the line, a little beyond where the walls rise.
    tg = np.gradient(line, axis=0)
    tg /= np.maximum(np.hypot(tg[:, 0], tg[:, 1]), 1e-9)[:, None]
    off = 0.5 * width + 8.0
    beside = [sample_heights(level, line[:, 0] + sg * off * tg[:, 1], line[:, 1] - sg * off * tg[:, 0]) for sg in (1, -1)]
    wall_h = max(float(np.max(b)) for b in beside + [G]) - float(floor.min()) + 0.5
    _, _, _, run = _face_run(wall_h, GORGE_WALL_TAN, GORGE_TIER, GORGE_LEDGE)
    reach = width * 0.6 + run + 6.0
    patch = _Patch.around_line(level, line, reach + 1.0)
    F = _LineField(patch, line, reach)
    ok = F.valid
    X, Z = patch.X, patch.Z
    d = np.where(ok, F.d, 1e9)
    hw = 0.5 * width * (1.0 + 0.15 * np.tanh(fbm1(F.t, rand.seed(), 30.0) / 0.4))
    dist = d - hw + 0.5 * fbm(X, Z, rand.seed(), 6.0, 2) / 0.4  # from the wall's foot, wobbled
    ledge = GORGE_LEDGE + 0.8 * np.tanh(fbm(X, Z, rand.seed(), 9.0, 2) / 0.35)
    fl = np.interp(F.t, cum, floor)
    bumps = 0.12 * fbm(X, Z, rand.seed(), 4.0) * (1.0 - smoothstep(-2.0, 0.0, dist))
    target = fl + np.maximum(bumps, 0.0) + _face_rise(dist, wall_h, GORGE_WALL_TAN, GORGE_TIER, ledge, GORGE_LEDGE)
    h = patch.h
    new = np.minimum(softmin([h, target], 0.5), h)
    new = h + (new - h) * (1.0 - smoothstep(reach - 3.0, reach, d))  # ground rising further out: no step at the reach
    _clear_props(level, _full(level, patch, ok & (new < h - 0.3)))
    patch.height(np.where(ok, new - h, 0.0))

    slope = patch.slope()
    h = patch.h
    cut = ok & (dist < run + 1.0)
    nR = fbm(X, Z, rand.seed(), 3.0)
    nE = fbm(X, Z, rand.seed(), 4.0)
    patch.paint("earth", 0.6 * smoothstep(0.4, 0.8, slope) * cut)
    patch.paint("rock", (0.75 + 0.2 * smoothstep(-0.1, 0.2, nR)) * smoothstep(0.8, 1.2, slope) * cut)
    bottom = ok & (dist < 0.5)
    patch.paint("earth", 0.5 * bottom * smoothstep(-0.2, 0.15, nE))
    patch.paint("rock", 0.3 * bottom * smoothstep(0.1, 0.3, nR))
    lip = ok & (dist > run - 1.0) & (dist < run + 4.0) & (slope < 0.6)
    patch.paint("earth", 0.35 * lip * smoothstep(-0.1, 0.15, nE))

    wet = np.nonzero(floor <= GORGE_FLOOR + 1e-9)[0]
    has_stream = len(wet) > 0 and cum[-1] - cum[wet[0]] >= 6.0
    if has_stream:
        sub = line[int(wet[0]):]
        sw = min(4.0, width - 4.0)
        _stream_cut(level, sub, sw, rand, (), f"gorge (seed {seed}) from ({pts[0][0]:.0f}, {pts[0][1]:.0f})",
                    valley=False)
    else:
        print(f"gorge (seed {seed}) from ({pts[0][0]:.0f}, {pts[0][1]:.0f}): the floor never reaches "
              f"{GORGE_FLOOR} m, so no stream runs in it (give a larger depth for a wet gorge)")
    cliff_wall(level, _full(level, patch, ok & (dist > -1.0) & (dist < run + 2.0)), seed=seed)
    floor_zone = ok & (dist < -0.3) & (patch.h > 0.45)
    _scatter_nodes(level, patch, rand, floor_zone, BOULDERS, int(6 * cum[-1] / 100) + 1, 0.8, 1.4, 1.2)
    _scatter_nodes(level, patch, rand, floor_zone, STONES, int(20 * cum[-1] / 100) + 2, 0.8, 1.7, 0.6)
    return log.result(line=[(float(a), float(b)) for a, b in line], floor=(float(floor.min()), float(floor.max())),
                      stream=bool(has_stream))
