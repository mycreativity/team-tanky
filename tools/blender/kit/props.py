"""Kit props in the board's style: trees, bushes, rock piles, coast rocks, boulders, stones and ground detail.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/props.py

Pass `-- --no-render` after the script path to skip the check images.

Output (assets/models/, every other .glb there is removed):
    near + _far: pine_tall_a..c, pine_dense_a..c, bush_a..c, rock_tor_a..c, rock_coast_a/b,
                 boulder_a/b, stone_a..c
    near only:   tuft_a..c, pebbles_a/b, rubble_a/b
Check images go to shots/props/ (one per kind plus group renders per family).

Every model: Blender Z-up exported as glTF Y-up, base at the origin, metres, one material, no
textures, attributes POSITION, NORMAL, COLOR_0 and the float attribute _PART (GLTFLoader reads it
as `_part`).
    trees:      meshes `stump` and `upper`; the origin of `upper` is the break point; _PART 0 trunk
                and branches, 1..14 foliage clumps (far: at most 4 numbers), 15 splintered break
                surface (hidden inside the intact trunk)
    rock piles: _PART per boulder (1..n); foot stones and grass tufts carry the part of the
                boulder they belong to
    coast rocks: mesh `<kind>` (rock, bottom 2 m below local 0) plus mesh `foam`, a flat ring at
                local height 0 in its own node; the renderer (Task 8) lifts the `foam` node to
                world y = 0 (controller ruling), whatever the rock's own height
    bushes:     _PART per lump; everything else: _PART 1 (rubble 1..9)

Shading rules: opaque geometry only; vertex colours carry only direction-free shading (ambient
occlusion from ray casts against the model and the ground, darker undersides, feet and cracks,
grass caps); no sun side is baked in. Foliage normals are blended from an ellipsoid around the
whole crown (and a little from the clump), so the live sun reads soft volumes.

The script is deterministic: fixed seeds, sorted iteration, nothing depends on time; running it
twice gives byte-identical files.
"""

import json
import math
import os
import random
import struct
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
OUT_DIR = os.path.join(ROOT, "assets", "models")
SHOT_DIR = os.path.join(ROOT, "shots", "props")
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
RENDER = "--no-render" not in ARGS

TAU = math.tau
UP = Vector((0.0, 0.0, 1.0))

# Triangle limits (near, far); keyed by the kind prefix.
LIMITS = {
    "pine_tall": (2500, 300),
    "pine_dense": (2500, 300),
    "bush": (400, 60),
    "rock_tor": (2000, 250),
    "rock_coast": (1200, 150),
    "boulder": (300, 40),
    "stone": (80, 16),
    "tuft": (40, None),
    "pebbles": (120, None),
    "rubble": (400, None),
}

# ---------------------------------------------------------------------------
# Small helpers (colours are authored in sRGB and written to Blender as linear)
# ---------------------------------------------------------------------------


def hexc(h):
    return (int(h[1:3], 16) / 255.0, int(h[3:5], 16) / 255.0, int(h[5:7], 16) / 255.0)


def lerp(a, b, t):
    return a + (b - a) * t


def lerp3(a, b, t):
    return (lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t))


def mul3(a, k):
    if isinstance(k, tuple):
        return (a[0] * k[0], a[1] * k[1], a[2] * k[2])
    return (a[0] * k, a[1] * k, a[2] * k)


def clamp01(x):
    return 0.0 if x < 0.0 else 1.0 if x > 1.0 else x


def smooth(e0, e1, x):
    t = clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hash01(*ints):
    h = 2166136261
    for i in ints:
        h = ((h ^ (i & 0xFFFFFFFF)) * 16777619) & 0xFFFFFFFF
    h ^= h >> 13
    h = (h * 1274126177) & 0xFFFFFFFF
    h ^= h >> 16
    return h / 4294967296.0


def vnoise(p, scale, seed):
    """Smooth 3D value noise in [0, 1)."""
    x, y, z = p.x * scale, p.y * scale, p.z * scale
    ix, iy, iz = math.floor(x), math.floor(y), math.floor(z)
    fx, fy, fz = x - ix, y - iy, z - iz
    fx, fy, fz = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy), fz * fz * (3 - 2 * fz)
    out = 0.0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (fx if dx else 1 - fx) * (fy if dy else 1 - fy) * (fz if dz else 1 - fz)
                out += w * hash01(ix + dx, iy + dy, iz + dz, seed)
    return out


def face_jitter(i, amount, seed=0):
    return 1.0 + amount * (hash01(i, seed, 77) * 2.0 - 1.0)


# Palette (sRGB), read from the board and the reference sheets
TRUNK_TALL = hexc("#3a2c22")
TRUNK_DENSE = hexc("#4a3226")
WOOD = hexc("#d8c08a")
NEEDLE_LIT = hexc("#56723a")
NEEDLE_MID = hexc("#2c4024")
NEEDLE_DEEP = hexc("#111a0f")
BUSH_LIT = hexc("#5f7438")
ROCK_LIGHT = hexc("#b3ada3")
ROCK_WARM = hexc("#c6bba3")
ROCK_SHADE = hexc("#4c4f5a")
ROCK_CRACK = hexc("#2c2e35")
COAST_ROCK = hexc("#8e8577")
COAST_WET = hexc("#4d4a44")
GRASS_SKIN = hexc("#75823c")
GRASS_SKIN_DARK = hexc("#5a6831")
# tufts: albedo a little above the painted ground grass's and a little yellower (lit in the game
# within about +10 % of the grass beside them, measured); the game lights them exactly like the ground beneath them (detail_view.js)
TUFT_DRY = hexc("#a89e4e")
TUFT_GREEN = hexc("#9a9a4c")
PEBBLE = hexc("#5e5650")
FOAM = hexc("#f2f1ea")

# ---------------------------------------------------------------------------
# Geometry container
# ---------------------------------------------------------------------------


class Geo:
    """Triangles with per-vertex _PART; per face a colour shader, a normal mode and a clump id."""

    def __init__(self):
        self.v = []
        self.part = []
        self.f = []
        self.shader = []
        self.nmode = []
        self.cid = []

    def vert(self, co, part):
        self.v.append(Vector(co))
        self.part.append(float(part))
        return len(self.v) - 1

    def tri(self, a, b, c, shader, nmode="flat", cid=-1, outward=None, centre=None):
        """Add a triangle; with `centre` or `outward` it is flipped to face away from it."""
        if centre is not None or outward is not None:
            n = (self.v[b] - self.v[a]).cross(self.v[c] - self.v[a])
            if centre is not None:
                mid = (self.v[a] + self.v[b] + self.v[c]) / 3.0
                if n.dot(mid - Vector(centre)) < 0.0:
                    b, c = c, b
            elif n.dot(Vector(outward)) < 0.0:
                b, c = c, b
        self.f.append((a, b, c))
        self.shader.append(shader)
        self.nmode.append(nmode)
        self.cid.append(cid)

    def tris(self):
        return len(self.f)

    def bounds(self):
        xs = [p.x for p in self.v]
        ys = [p.y for p in self.v]
        zs = [p.z for p in self.v]
        return Vector((min(xs), min(ys), min(zs))), Vector((max(xs), max(ys), max(zs)))

    def transform(self, fn):
        for i, p in enumerate(self.v):
            self.v[i] = fn(p)


def merge(dst, src, cid_offset=0):
    base = len(dst.v)
    dst.v.extend(p.copy() for p in src.v)
    dst.part.extend(src.part)
    for f, sh, nm, c in zip(src.f, src.shader, src.nmode, src.cid):
        dst.f.append((f[0] + base, f[1] + base, f[2] + base))
        dst.shader.append(sh)
        dst.nmode.append(nm)
        dst.cid.append(c + cid_offset if c >= 0 else -1)


def hull(points):
    """Convex hull of points as (verts, triangles)."""
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in points]
    bm.verts.index_update()
    res = bmesh.ops.convex_hull(bm, input=vs, use_existing_faces=False)
    kill, seen = [], set()
    for g in res["geom_interior"] + res["geom_unused"]:
        if isinstance(g, bmesh.types.BMVert) and g.index not in seen:
            seen.add(g.index)
            kill.append(g)
    if kill:
        bmesh.ops.delete(bm, geom=kill, context="VERTS")
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.verts.index_update()
    pts = [v.co.copy() for v in bm.verts]
    tris = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return pts, tris


def add_hull(geo, points, part, shader, nmode="flat", cid=-1):
    hv, ht = hull(points)
    ids = [geo.vert(p, part) for p in hv]
    ctr = sum(hv, Vector((0, 0, 0))) / len(hv)
    for t in ht:
        geo.tri(ids[t[0]], ids[t[1]], ids[t[2]], shader, nmode, cid, centre=ctr)
    return len(ht)


def fib_sphere(n, rng, jitter):
    pts = []
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(n):
        z = 1.0 - 2.0 * (i + 0.5) / n
        r = math.sqrt(max(0.0, 1.0 - z * z))
        a = i * golden + rng.uniform(-jitter, jitter)
        z = max(-1.0, min(1.0, z + rng.uniform(-jitter, jitter) * 0.5 / max(1.0, n / 12.0)))
        r = math.sqrt(max(0.0, 1.0 - z * z))
        pts.append(Vector((math.cos(a) * r, math.sin(a) * r, z)))
    return pts


# ---------------------------------------------------------------------------
# Shading: normals, ambient occlusion and corner colours (all direction-free)
# ---------------------------------------------------------------------------


class Ctx:
    """What a face shader sees for one corner."""

    __slots__ = ("p", "fn", "vn", "ao", "part", "cl", "crown", "face")


def _ellipsoid_normal(p, lo, hi):
    c = (lo + hi) * 0.5
    a = Vector((max(0.3, (hi.x - lo.x) * 0.5), max(0.3, (hi.y - lo.y) * 0.5), max(0.3, (hi.z - lo.z) * 0.5)))
    d = p - c
    n = Vector((d.x / (a.x * a.x), d.y / (a.y * a.y), d.z / (a.z * a.z)))
    return n.normalized() if n.length > 1e-9 else UP.copy()


AO_DIRS = []


def _ao_dirs(n=32):
    if AO_DIRS:
        return AO_DIRS
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(n):
        # cosine-weighted hemisphere (z up)
        u = (i + 0.5) / n
        r = math.sqrt(u)
        a = i * golden
        AO_DIRS.append(Vector((math.cos(a) * r, math.sin(a) * r, math.sqrt(max(0.0, 1.0 - u)))))
    return AO_DIRS


def finalize(geos, ground_z=0.0, ao_dist=3.0, crown_geos=None, crown_w=(0.45, 0.35, 0.2)):
    """Compute per-vertex AO, per-corner normals and colours for geometries that form one model.

    `ground_z` adds a ground plane to the occluders (None for none). Crown faces (nmode "crown")
    get normals blended from the ellipsoid around all crown faces, their clump's ellipsoid and
    the face normal.
    """
    dirs = _ao_dirs()
    # occluders: every geometry plus the ground
    occ_v, occ_f = [], []
    for g in geos:
        base = len(occ_v)
        occ_v.extend(g.v)
        occ_f.extend((a + base, b + base, c + base) for a, b, c in g.f)
    if ground_z is not None:
        base = len(occ_v)
        s = 400.0
        occ_v.extend([Vector((-s, -s, ground_z)), Vector((s, -s, ground_z)), Vector((s, s, ground_z)),
                      Vector((-s, s, ground_z))])
        occ_f.extend([(base, base + 1, base + 2), (base, base + 2, base + 3)])
    bvh = BVHTree.FromPolygons(occ_v, occ_f, all_triangles=True)

    # crown bounds
    crown = None
    pts = [g.v[k] for g in (crown_geos or geos) for f, nm in zip(g.f, g.nmode) if nm == "crown" for k in f]
    if pts:
        crown = (Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
                 Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))))

    for g in geos:
        nv = len(g.v)
        fns = []
        vn = [Vector((0, 0, 0)) for _ in range(nv)]
        for (a, b, c) in g.f:
            n = (g.v[b] - g.v[a]).cross(g.v[c] - g.v[a])
            area2 = n.length
            fn = n / area2 if area2 > 1e-12 else UP.copy()
            fns.append(fn)
            for k in (a, b, c):
                vn[k] += n
        vn = [n.normalized() if n.length > 1e-12 else UP.copy() for n in vn]
        # clump bounds
        cls = {}
        for f, c in zip(g.f, g.cid):
            if c < 0:
                continue
            lo, hi = cls.get(c, (Vector((1e9, 1e9, 1e9)), Vector((-1e9, -1e9, -1e9))))
            for k in f:
                p = g.v[k]
                lo = Vector((min(lo.x, p.x), min(lo.y, p.y), min(lo.z, p.z)))
                hi = Vector((max(hi.x, p.x), max(hi.y, p.y), max(hi.z, p.z)))
            cls[c] = (lo, hi)
        # ambient occlusion per vertex
        ao = []
        for k in range(nv):
            n = vn[k]
            rot = n.to_track_quat("Z", "Y").to_matrix()
            o = g.v[k] + n * 0.02
            occl = 0.0
            for d in dirs:
                w = rot @ d
                hit = bvh.ray_cast(o, w, ao_dist)
                if hit[0] is not None:
                    occl += 1.0 - 0.6 * (hit[3] / ao_dist)
            ao.append(1.0 - occl / len(dirs))
        g.ao = ao
        # corner normals and colours
        normals, colours = [], []
        ctx = Ctx()
        ctx.crown = crown
        for i, ((a, b, c), sh, nm, cid) in enumerate(zip(g.f, g.shader, g.nmode, g.cid)):
            fn = fns[i]
            jit = face_jitter(i, 0.035, len(g.f))
            for k in (a, b, c):
                p = g.v[k]
                if nm == "flat":
                    n = fn
                elif nm == "smooth":
                    n = vn[k]
                elif nm == "round":
                    n = (fn * 0.42 + vn[k] * 0.58).normalized()
                elif nm == "soft":
                    n = (fn * 0.68 + vn[k] * 0.32).normalized()
                elif nm == "up":
                    n = (fn * 0.25 + UP).normalized()
                    if n.z < 0.3:
                        n = UP.copy()
                elif nm == "crown":
                    ec = _ellipsoid_normal(p, *crown) if crown else vn[k]
                    el = _ellipsoid_normal(p, *cls[cid]) if cid in cls else vn[k]
                    n = (ec * crown_w[0] + el * crown_w[1] + fn * crown_w[2]).normalized()
                else:
                    raise ValueError(nm)
                normals.append(n)
                ctx.p, ctx.fn, ctx.vn, ctx.ao, ctx.part = p, fn, vn[k], ao[k], g.part[k]
                ctx.cl = cls.get(cid)
                ctx.face = i
                col = sh(ctx)
                colours.append(mul3(col, jit))
        g.normals = normals
        g.colours = colours


# ---------------------------------------------------------------------------
# Trees
# ---------------------------------------------------------------------------

TREES = {
    # tall coastal pines: long bare curved trunk; a branch skeleton in the upper half carries
    # clusters of flat-topped clumps at the branch ends, so the crown reads as one dark canopy
    # with sky gaps (not pads on a stick)
    "pine_tall_a": dict(family="tall", seed=1101, height=17.0, lean=3.0, curve=0.35, crown_from=0.5,
                        branches=7, reach=2.5, clump_r=1.3, tint=(1.0, 1.0, 1.0)),
    "pine_tall_b": dict(family="tall", seed=2207, height=18.0, lean=5.0, curve=0.5, crown_from=0.56,
                        branches=6, reach=2.3, clump_r=1.25, tint=(0.95, 0.99, 1.03)),
    "pine_tall_c": dict(family="tall", seed=3313, height=15.5, lean=1.5, curve=0.3, crown_from=0.46,
                        branches=8, reach=2.7, clump_r=1.35, tint=(1.05, 1.03, 0.94)),
    # dense conifers: chunky clumps of different sizes scattered (Poisson disk) over an irregular,
    # noise-deformed, off-axis crown envelope that is broad at the bottom; no rings per height
    "pine_dense_a": dict(family="dense", seed=4421, height=15.0, lean=0.0, curve=0.1, crown_from=0.2,
                         radius=4.3, clumps=30, apex=0.8, tint=(1.0, 1.0, 1.0)),
    "pine_dense_b": dict(family="dense", seed=5527, height=13.0, lean=2.5, curve=0.15, crown_from=0.24,
                         radius=3.8, clumps=27, apex=0.7, tint=(0.93, 0.97, 1.0)),
    "pine_dense_c": dict(family="dense", seed=6637, height=16.5, lean=1.0, curve=0.1, crown_from=0.18,
                         radius=4.7, clumps=32, apex=0.9, tint=(1.04, 1.02, 0.95)),
}

_TREE_SCALE = {}
_TREE_CROWN = {}
# tree foliage (sRGB): the palette the game's foliage light was calibrated with (Task 8)
CLUMP_LIT = NEEDLE_LIT
CLUMP_MID = NEEDLE_MID
CLUMP_DEEP = NEEDLE_DEEP


def clump_shader(tint, expo, ao_w, gain=1.0, dark=False):
    """Foliage colour of one clump, direction-free. `expo` (0..1) is the clump's exposure from the
    layout (how far out and how high it sits in the crown envelope), shared by the near and the
    far model, so both carry the same value; ray-cast AO only modulates it (weight `ao_w`).
    Up-facing faces (the flat tops) are olive, the sides darker, undersides almost black. `dark`
    (dense pines): sides, undersides and the inside of the crown go much darker, towards the
    board's near-black greens; only the top faces stay olive."""
    lit = mul3(CLUMP_LIT, mul3(tint, gain))
    mid = mul3(CLUMP_MID, mul3(tint, gain))
    deep = mul3(CLUMP_DEEP, tint)

    def sh(c):
        lo, hi = c.cl if c.cl else (c.p, c.p)
        t = clamp01((c.p.z - lo.z) / max(0.05, hi.z - lo.z))  # height within the clump
        ao = lerp(1.0, c.ao, ao_w)
        up = c.fn.z
        if up > 0.45:  # top facets
            f = 0.3 + 0.6 * expo * lerp(0.8, 1.0, t)
        elif up > -0.15:  # sides
            f = (0.05 + 0.2 * expo * t) if dark else (0.16 + 0.32 * expo * t)
        else:  # undersides
            f = 0.0 if dark else 0.03 + 0.04 * expo
        f *= lerp(0.15, 1.0, ao ** 2.0) if dark else lerp(0.3, 1.0, ao ** 1.5)
        f = clamp01(f)
        if f < 0.45:
            return lerp3(deep, mid, f / 0.45)
        return lerp3(mid, lit, (f - 0.45) / 0.55)

    return sh


def core_shader(tint):
    deep = mul3(CLUMP_DEEP, tint)
    mid = mul3(CLUMP_MID, tint)

    def sh(c):
        return lerp3(mul3(deep, 0.7), mid, 0.1 * c.ao)

    return sh


def tree_parts(kind, far):
    """Return (stump_geo, upper_geo, break_point, axis)."""
    spec = TREES[kind]
    H = spec["height"]
    trng = random.Random(spec["seed"] * 10 + 7)  # shared by near and far: trunk, lean, break
    lean = math.radians(spec["lean"])
    lean_dir = trng.uniform(0, TAU)
    lx, ly = math.cos(lean_dir) * math.tan(lean), math.sin(lean_dir) * math.tan(lean)
    curve_dir = lean_dir + trng.uniform(1.2, 2.0)
    cx, cy = math.cos(curve_dir) * spec["curve"], math.sin(curve_dir) * spec["curve"]
    tall = spec["family"] == "tall"

    def axis(z):
        u = z / H
        bend = 1.0 - 0.25 * u
        s = math.sin(math.pi * u * (1.6 if tall else 1.0))
        return Vector((lx * z * bend + cx * s, ly * z * bend + cy * s, z))

    r0 = 0.26 if tall else 0.36
    r_top = 0.08 if tall else 0.1

    def radius(z):
        flare = (0.08 if tall else 0.12) * max(0.0, 1.0 - z / 0.9)
        return lerp(r0, r_top, z / H) + flare

    h_break = trng.uniform(1.35, 1.65)
    sides = 4 if far else 7
    rot = trng.uniform(0, TAU)
    trunk_col = TRUNK_TALL if tall else TRUNK_DENSE

    def trunk_shader(c):
        k = lerp(0.62, 1.0, c.ao) * lerp(0.75, 1.0, smooth(0.0, 1.0, c.p.z))  # darker foot (L5)
        return mul3(trunk_col, k * lerp(1.0, 1.15, smooth(2.0, 9.0, c.p.z)))

    def wood_shader(c):
        rr = math.hypot(c.p.x - axis(c.p.z).x, c.p.y - axis(c.p.z).y)
        return mul3(WOOD, lerp(1.04, 0.86, clamp01(rr / radius(h_break))))

    def ring(geo, z, part, rfac=1.0, n=sides):
        cc = axis(z)
        r = radius(z) * rfac
        return [geo.vert((cc.x + r * math.cos(rot + TAU * k / n), cc.y + r * math.sin(rot + TAU * k / n), z), part)
                for k in range(n)]

    def walls(geo, zs):
        rings = [ring(geo, z, 0) for z in zs]
        for z_lo, z_hi, lo, hi in zip(zs, zs[1:], rings, rings[1:]):
            ctr = (axis(z_lo) + axis(z_hi)) / 2  # the straight segment's middle (the axis curves)
            for k in range(sides):
                k2 = (k + 1) % sides
                geo.tri(lo[k], lo[k2], hi[k2], trunk_shader, "smooth", centre=ctr)
                geo.tri(lo[k], hi[k2], hi[k], trunk_shader, "smooth", centre=ctr)
        return rings

    def break_cap(geo, direction):
        """Jagged splintered surface at the break, reaching into the other part (hidden)."""
        brng = random.Random(spec["seed"] * 10 + 8 + (1 if direction < 0 else 0))
        cc = axis(h_break)
        outer = ring(geo, h_break, 15, rfac=0.97)
        up = Vector((0, 0, direction))
        if far:
            tip = geo.vert(cc + up * 0.25, 15)
            for k in range(sides):
                geo.tri(outer[k], outer[(k + 1) % sides], tip, wood_shader, "flat", outward=up)
            return
        n_in = 2 * sides
        tear = brng.uniform(0, TAU)
        inner = []
        for k in range(n_in):
            a = rot + TAU * (k + 0.5) / n_in + brng.uniform(-0.15, 0.15)
            rr = radius(h_break) * brng.uniform(0.38, 0.86)
            lift = 0.5 + 0.5 * math.cos(a - tear)
            spike = brng.uniform(0.25, 0.55) * lift if k % 2 == 0 else brng.uniform(0.03, 0.16)
            hz = h_break + direction * (0.04 + spike)
            ci = axis(hz)
            inner.append(geo.vert((ci.x + rr * math.cos(a), ci.y + rr * math.sin(a), hz), 15))
        mid = geo.vert(cc + up * brng.uniform(0.08, 0.2), 15)
        for k in range(sides):
            k2 = (k + 1) % sides
            i0, i1, i2 = inner[2 * k], inner[2 * k + 1], inner[(2 * k + 2) % n_in]
            geo.tri(outer[k], outer[k2], i1, wood_shader, "flat", outward=up)
            geo.tri(outer[k], i1, i0, wood_shader, "flat", outward=up)
            geo.tri(outer[k2], i2, i1, wood_shader, "flat", outward=up)
        for k in range(n_in):
            geo.tri(inner[k], inner[(k + 1) % n_in], mid, wood_shader, "flat", outward=up)

    stump = Geo()
    walls(stump, [0.0, h_break])
    break_cap(stump, +1.0)

    upper = Geo()
    if tall:
        trunk_top = H * 0.9
        zs = [h_break] + ([H * 0.5, trunk_top] if far else [3.5, 6.0, 8.5, H * 0.62, H * 0.76, trunk_top])
    else:
        trunk_top = H * (0.6 if far else 0.72)  # the far crown is sparser: keep its trunk tip inside
        zs = [h_break] + ([trunk_top] if far else [H * 0.35, H * 0.6, trunk_top])
    rings = walls(upper, zs)
    top = upper.vert(axis(trunk_top + (0.2 if tall else 0.5)), 0)
    for k in range(sides):
        upper.tri(rings[-1][k], rings[-1][(k + 1) % sides], top, trunk_shader, "smooth",
                  centre=axis(trunk_top - 0.2))
    break_cap(upper, -1.0)

    # crown: one clump layout per tree from its seed alone; near and far mesh the same list
    if tall:
        clumps, limbs = tall_layout(spec, axis)
        if not far:
            for (a, b, r, lift) in limbs:
                branch(upper, a, b, r, trunk_shader, mid_lift=lift, sides=3)
            srng = random.Random(spec["seed"] * 10 + 5)  # dead branch stubs on the bare trunk
            for s_ in range(3):
                z = lerp(3.0, spec["crown_from"] * H - 1.0, (s_ + 0.5) / 3) + srng.uniform(-0.4, 0.4)
                a = srng.uniform(0, TAU)
                p0 = axis(z)
                branch(upper, p0, p0 + Vector((math.cos(a), math.sin(a), 0.25)) * srng.uniform(0.35, 0.6), 0.06,
                       trunk_shader)
    else:
        clumps, core = dense_layout(spec, axis)
    nparts = 4 if far else 14
    n = len(clumps)
    for i, cl in enumerate(clumps):
        cl["part"] = 1 + i * nparts // n  # clumps are ordered (by height), so parts are coherent
    if far:
        used = sum(len(g.f) for g in (stump, upper)) + (0 if tall else 2 * 15 - 4)
        far_detail(clumps, LIMITS[family(kind)][1] - used - 6)
    for i, cl in enumerate(clumps):
        if cl.get("far_n", 1) == 0:
            continue
        # the far mesh is sparser, so its ray-cast AO comes out lighter: full AO weight and a
        # slightly lower gain keep its value on the near model's (checked by render)
        sh = clump_shader(spec["tint"], cl["expo"], 1.0, 0.97 if far else 1.0, dark=not tall)
        clump_mesh(upper, cl, cl["part"], i, sh, far)
    if not tall:
        # a cheap dark core inside the clumps, so the crown never shows sky through its middle
        csh = core_shader(spec["tint"])
        if far:
            pts = [p for ring in core for p in ring[::2]]
            add_hull(upper, pts, clumps[n // 2]["part"], csh, "crown", n)
        else:
            for b in range(3):
                pts = core[b + 1] + core[b + 2] + (core[0] if b == 0 else [])
                zm = sum(p.z for p in pts) / len(pts)
                part = min(clumps, key=lambda cl: (abs(cl["c"].z - zm), cl["seed"]))["part"]
                add_hull(upper, pts, part, csh, "crown", n + b)

    # exact height: the near tree is scaled about its foot so its top is at `height`; the far
    # tree reuses that scale (shared trunk) and only its crown is stretched to the height
    if far:
        if kind not in _TREE_SCALE:
            tree_parts(kind, far=False)
        k = _TREE_SCALE[kind]
    else:
        k = H / max(p.z for p in upper.v)
        _TREE_SCALE[kind] = k
    for g in (stump, upper):
        g.transform(lambda p: p * k)
    crown = [i for i, part in enumerate(upper.part) if 1 <= part <= 14]
    lo = Vector((min(upper.v[i].x for i in crown), min(upper.v[i].y for i in crown), min(upper.v[i].z for i in crown)))
    hi = Vector((max(upper.v[i].x for i in crown), max(upper.v[i].y for i in crown), max(upper.v[i].z for i in crown)))
    if not far:
        _TREE_CROWN[kind] = (lo, hi)
    else:
        # the far crown takes the near crown's box (x, y) and reaches the full height (z)
        lo_n, hi_n = _TREE_CROWN[kind]
        kx = (hi_n.x - lo_n.x) / (hi.x - lo.x)
        ky = (hi_n.y - lo_n.y) / (hi.y - lo.y)
        kz = (H - lo.z) / (hi.z - lo.z)
        for i in crown:
            p = upper.v[i]
            upper.v[i] = Vector((lo_n.x + (p.x - lo.x) * kx, lo_n.y + (p.y - lo.y) * ky, lo.z + (p.z - lo.z) * kz))
    return stump, upper, axis(h_break) * k, (lambda z: axis(z / k) * k)


def branch(geo, a, b, r, shader, mid_lift=0.0, sides=3):
    """Thin prism from a to b (optionally bending up in the middle), open ends (hidden)."""
    pts = [a, (a + b) * 0.5 + Vector((0, 0, mid_lift)), b] if mid_lift else [a, b]
    rings = []
    for j, p in enumerate(pts):
        nxt = pts[min(j + 1, len(pts) - 1)]
        prv = pts[max(j - 1, 0)]
        d = (nxt - prv).normalized()
        side = d.cross(UP)
        if side.length < 1e-6:
            side = Vector((1, 0, 0))
        side.normalize()
        up = side.cross(d)
        rr = r * lerp(1.0, 0.55, j / (len(pts) - 1))
        rings.append([geo.vert(p + (side * math.cos(TAU * k / sides) + up * math.sin(TAU * k / sides)) * rr, 0)
                      for k in range(sides)])
    for j in range(len(pts) - 1):
        mid = (pts[j] + pts[j + 1]) / 2
        for k in range(sides):
            k2 = (k + 1) % sides
            geo.tri(rings[j][k], rings[j][k2], rings[j + 1][k2], shader, "smooth", centre=mid)
            geo.tri(rings[j][k], rings[j + 1][k2], rings[j + 1][k], shader, "smooth", centre=mid)


# A clump record (from a layout): c centre, R radius, T thickness, out (azimuth the clump faces),
# tilt (radians its outer side hangs down), n rim points (near), seed, expo (0..1 exposure).


def clump_mesh(geo, cl, part, cid, shader, far):
    """One chunky faceted clump with a flattened top: a ragged rim of teeth and notches, a raised
    inner ring and a low apex (so the top reads as a flat, faceted plate), and a shallow underside.
    Near: 6n triangles. Far: a rim of `far_n` points with a top and a bottom fan, 2 far_n triangles,
    from the same centre, size and tilt."""
    rng = random.Random(cl["seed"])
    R, T = cl["R"], cl["T"]
    out = Vector((math.cos(cl["out"]), math.sin(cl["out"]), 0.0))
    tang = UP.cross(out)
    # positive tilt: the outer side hangs down; a random roll about the outward axis keeps the flat
    # tops from lining up into horizontal bands
    M = Matrix.Rotation(cl["tilt"], 3, tang) @ Matrix.Rotation(cl.get("roll", 0.0), 3, out)
    c = cl["c"]
    rot = rng.uniform(0, TAU)

    def P(x, y, z):
        return c + M @ Vector((x, y, z))

    if far:
        n = cl["far_n"]
        top = geo.vert(P(0, 0, T * 0.55 * cl.get("peak", 1.0)), part)
        bot = geo.vert(P(0, 0, -T * 0.5), part)
        rim = []
        for k in range(n):
            a = rot + TAU * k / n
            r = R * 1.06 * (1.0 if k % 2 == 0 else 0.9)
            rim.append(geo.vert(P(math.cos(a) * r, math.sin(a) * r, -T * 0.05), part))
        for k in range(n):
            k2 = (k + 1) % n
            geo.tri(top, rim[k], rim[k2], shader, "crown", cid, centre=c)
            geo.tri(bot, rim[k2], rim[k], shader, "crown", cid, centre=c)
        return 2 * n
    n = cl["n"]
    ang = [rot + TAU * (k + rng.uniform(-0.28, 0.28)) / n for k in range(n)]
    rr = []
    for k in range(n):
        if k % 2 == 0:
            rr.append(R * rng.uniform(0.94, 1.08))  # a tooth
        else:
            rr.append(R * rng.uniform(0.74, 0.88))  # a notch
    stretch = rng.uniform(1.0, 1.15)  # a little wider along the tangent than outwards

    def ring(f, zlo, zhi, jit=0.0):
        pts = []
        for k in range(n):
            a = ang[k] + jit * rng.uniform(-1, 1)
            r = rr[k] * f * rng.uniform(0.9, 1.1)
            pts.append(geo.vert(P(math.cos(a) * r, math.sin(a) * r * stretch, T * rng.uniform(zlo, zhi)), part))
        return pts

    apex = geo.vert(P(R * rng.uniform(-0.12, 0.12), R * rng.uniform(-0.12, 0.12),
                      T * rng.uniform(0.5, 0.58) * cl.get("peak", 1.0)), part)
    top = ring(0.6, 0.32, 0.5, 0.3)
    rim = ring(1.0, -0.14, 0.06)
    und = ring(0.62, -0.5, -0.38, 0.1)
    bot = geo.vert(P(0, 0, -T * 0.55), part)
    for k in range(n):
        k2 = (k + 1) % n
        geo.tri(apex, top[k], top[k2], shader, "crown", cid, centre=c)
        geo.tri(top[k], rim[k], rim[k2], shader, "crown", cid, centre=c)
        geo.tri(top[k], rim[k2], top[k2], shader, "crown", cid, centre=c)
        geo.tri(rim[k], und[k], und[k2], shader, "crown", cid, centre=c)
        geo.tri(rim[k], und[k2], rim[k2], shader, "crown", cid, centre=c)
        geo.tri(und[k], bot, und[k2], shader, "crown", cid, centre=c)
    return 6 * n


def far_detail(clumps, budget):
    """Choose a rim size per clump for the far model inside the triangle budget: every clump gets
    a 4-point rim (8 triangles) in order of priority (big, exposed clumps first; the hidden inner
    ones are dropped when the budget runs out), then the most visible ones are upgraded to 5 and 6."""
    order = sorted(range(len(clumps)), key=lambda i: (-clumps[i]["R"] * (0.4 + clumps[i]["expo"]), i))
    for cl in clumps:
        cl["far_n"] = 0
    left = budget
    for i in order:
        if left >= 8:
            clumps[i]["far_n"] = 4
            left -= 8
    for target in (5, 6):
        for i in order:
            if clumps[i]["far_n"] == target - 1 and left >= 2:
                clumps[i]["far_n"] = target
                left -= 2


def dense_layout(spec, axis):
    """Clumps of a dense conifer: Poisson-disk darts inside a noise-deformed, off-axis envelope.

    The envelope is broad at the bottom and narrows to an off-centre top; low-frequency noise per
    azimuth and height pushes lobes in and out, so the silhouette is asymmetric. Clump centres are
    drawn at random heights (more near the wide bottom), biased to the outer shell, with a minimum
    spacing that still lets neighbours overlap. Size falls with height and varies randomly, so
    the outline is chunky and ragged and nothing lines up into a ring. Returns (clumps ordered by
    height, core hull points)."""
    H = spec["height"]
    rng = random.Random(spec["seed"] * 10 + 3)
    z0 = spec["crown_from"] * H
    z1 = H * 0.95
    Rmax = spec["radius"]
    seed = spec["seed"]
    aa = rng.uniform(0, TAU)
    apex = Vector((math.cos(aa), math.sin(aa), 0.0)) * spec["apex"]
    csize = Rmax * 0.46  # the biggest clumps' radius

    def zat(u):
        return lerp(z0 + 0.5, z1, u)

    def centre(u):
        return axis(zat(u)) + apex * u ** 1.4

    def env_r(u, a):
        base = Rmax * (1.0 - u) ** 0.7 * (0.84 + 0.16 * math.sin(math.pi * min(1.0, u * 2.4)))
        d = Vector((math.cos(a) * 1.6, math.sin(a) * 1.6, u * 2.2))
        lobe = 1.0 + 0.55 * (vnoise(d, 1.0, seed) - 0.5) + 0.3 * (vnoise(d, 2.3, seed + 1) - 0.5)
        return max(0.35, base * lobe)

    clumps = []

    def place(u, a, s, R, T, tilt, expo, n):
        er = env_r(u, a)
        rad = max(0.0, er * s - 0.5 * R)
        c = centre(u) + Vector((math.cos(a), math.sin(a), 0.0)) * rad
        clumps.append(dict(c=c, R=R, T=T, out=a, tilt=tilt, n=n, seed=seed * 1000 + len(clumps), expo=expo, u=u))

    # the top: a cap of two overlapping clumps leaning towards the off-centre apex, the upper one
    # peaked, so the crown ends in one ragged point (no stack of small discs or knobs)
    place(0.82, aa, 0.4, csize * 0.5, csize * 0.5 * 0.8, 0.4, 1.0, 10)
    place(0.88, aa + 2.4, 0.1, csize * 0.36, csize * 0.36 * 0.95, 0.3, 0.95, 8)
    clumps[-1]["peak"] = 1.12  # a soft, rounded top, not a pointed cap
    target = spec["clumps"]
    for attempt in range(6000):
        if len(clumps) >= target:
            break
        u = 0.8 * rng.random() ** 1.15  # more where the envelope is wide, but the top is covered too
        a = rng.uniform(0, TAU)
        s = math.sqrt(rng.uniform(0.35, 1.0))  # biased to the outer shell
        R = csize * lerp(1.0, 0.55, u) * rng.uniform(0.72, 1.2)
        T = R * rng.uniform(0.48, 0.6)
        er = env_r(u, a)
        rad = max(0.0, er * s - 0.8 * R)
        c = centre(u) + Vector((math.cos(a), math.sin(a), 0.0)) * rad
        ok = True
        for o in clumps:
            d = c - o["c"]
            # vertical distance counts more: flat tops must not stack into tiers at one height
            if math.sqrt(d.x * d.x + d.y * d.y + 2.0 * d.z * d.z) < 0.66 * (R + o["R"]):
                ok = False
                break
        if not ok:
            continue
        expo = clamp01((0.25 + 0.6 * smooth(0.45, 1.0, s) + 0.25 * u) * rng.uniform(0.72, 1.15))
        tilt = lerp(0.5, 0.25, u) * rng.uniform(0.7, 1.3)
        clumps.append(dict(c=c, R=R, T=T, out=a + rng.uniform(-0.3, 0.3), tilt=tilt, roll=rng.uniform(-0.3, 0.3),
                           n=12 if R > csize * 0.6 else 10, seed=seed * 1000 + len(clumps), expo=expo, u=u))
    clumps.sort(key=lambda cl: (cl["c"].z, cl["seed"]))
    # core: coarse rings at under half the envelope radius; the near model hulls them in three
    # overlapping bands (so a damaged tree loses its core band by band with the clumps around it),
    # the far model in one
    core = []
    for j, u in enumerate((0.04, 0.28, 0.5, 0.7, 0.82)):
        ring = []
        for q in range(6):
            a = TAU * (q + 0.5 * j) / 6
            f = 0.42 if u < 0.8 else 0.15
            ring.append(centre(u) + Vector((math.cos(a), math.sin(a), 0.0)) * env_r(u, a) * f)
        core.append(ring)
    return clumps, core


def tall_layout(spec, axis):
    """Clumps of a tall coastal pine on a branch skeleton.

    A few main branches leave the upper trunk at irregular heights and azimuths (golden angle with
    jitter), rise outward and end in a cluster: one big flat-topped clump and one to three smaller
    ones beside it at slightly different heights (layered). Long branches carry a clump part-way
    along. A small cluster crowns the leader. Returns (clumps ordered by height, limbs as
    (start, end, radius, mid lift))."""
    H = spec["height"]
    rng = random.Random(spec["seed"] * 10 + 3)
    seed = spec["seed"]
    z_lo = spec["crown_from"] * H
    z_hi = H * 0.84
    nb = spec["branches"]
    a0 = rng.uniform(0, TAU)
    Rc = spec["clump_r"]
    clumps, limbs = [], []

    def add(c, R, out, tilt, expo, n=10):
        clumps.append(dict(c=c, R=R, T=R * rng.uniform(0.62, 0.8), out=out, tilt=tilt, roll=rng.uniform(-0.25, 0.25), n=n,
                           seed=seed * 1000 + len(clumps), expo=expo))

    for b in range(nb):
        u = b / (nb - 1)
        z = lerp(z_lo, z_hi, u) + rng.uniform(-0.35, 0.35)
        a = a0 + b * 2.4 + rng.uniform(-0.5, 0.5)
        out = Vector((math.cos(a), math.sin(a), 0.0))
        L = spec["reach"] * lerp(1.0, 0.55, u) * rng.uniform(0.8, 1.15)
        rise = L * rng.uniform(0.3, 0.55)
        start = axis(z)
        end = start + out * L + Vector((0, 0, rise))
        limbs.append((start, end - Vector((0, 0, 0.25)), 0.11 * lerp(1.0, 0.7, u), 0.12 * L))
        R = Rc * lerp(1.0, 0.78, u) * rng.uniform(0.88, 1.12)
        expo = lerp(0.72, 1.0, u)
        add(end + Vector((0, 0, 0.1)), R, a, rng.uniform(0.02, 0.18), expo)
        for j in range(3 if L > 2.2 else 2 if L > 1.4 else 1):
            side = 1 if (j + b) % 2 == 0 else -1
            a2 = a + side * rng.uniform(0.7, 1.3)
            off = Vector((math.cos(a2), math.sin(a2), 0.0)) * R * rng.uniform(0.6, 0.95)
            R2 = R * rng.uniform(0.6, 0.85)
            add(end + off + Vector((0, 0, rng.uniform(-0.45, 0.5))), R2, a2, rng.uniform(0.05, 0.25),
                expo * rng.uniform(0.85, 1.0), 8)
        if L > 1.9:
            mid = start + out * (L * 0.45) + Vector((0, 0, rise * 0.45 + 0.35))
            add(mid, R * 0.72, a, 0.1, expo * 0.8, 8)
    # the leader's top cluster
    for j in range(3):
        a = a0 + 2.1 * j + rng.uniform(-0.3, 0.3)
        out = Vector((math.cos(a), math.sin(a), 0.0))
        zc = H * (0.9 + 0.035 * j)
        add(axis(zc) + out * Rc * (0.45 - 0.12 * j), Rc * (0.82 - 0.14 * j), a, 0.1, 1.0, 10 if j == 0 else 8)
    clumps.sort(key=lambda cl: (cl["c"].z, cl["seed"]))
    return clumps, limbs


# ---------------------------------------------------------------------------
# Bushes
# ---------------------------------------------------------------------------

BUSHES = {
    "bush_a": dict(seed=6131, height=1.7, radius=1.25, lobes=16, tint=(1.0, 1.0, 1.0)),
    "bush_b": dict(seed=7247, height=1.2, radius=1.1, lobes=14, tint=(0.95, 1.0, 0.97)),
    "bush_c": dict(seed=8363, height=2.1, radius=1.5, lobes=17, tint=(1.04, 1.02, 0.94)),
}


def bush_shader(tint, bright):
    lit = mul3(BUSH_LIT, mul3(tint, bright))
    mid = mul3(NEEDLE_MID, mul3(tint, bright))
    deep = mul3(NEEDLE_DEEP, tint)

    def sh(c):
        f = c.ao ** 1.3
        if c.crown:
            clo, chi = c.crown
            f *= lerp(0.55, 1.05, smooth(clo.z, chi.z, c.p.z))  # dark lower half, as on the sheet
        if c.fn.z < -0.25:
            f *= 0.6
        f = clamp01(f)
        if f < 0.5:
            return lerp3(deep, mid, f / 0.5)
        return lerp3(mid, lit, (f - 0.5) / 0.5)

    return sh


def build_bush(kind, far):
    spec = BUSHES[kind]
    rng = random.Random(spec["seed"])
    geo = Geo()
    H, R = spec["height"], spec["radius"]
    # core: a squashed dome, sunk a little into the ground
    core = []
    crng = random.Random(spec["seed"] + 1)
    for p in fib_sphere(14 if far else 16, crng, 0.2):
        z = p.z * 0.5 + 0.5
        core.append(Vector((p.x * R * 0.85, p.y * R * 0.8, -0.1 + z * H * (0.92 if far else 0.8))))
    add_hull(geo, core, 1, bush_shader(spec["tint"], 0.95), "crown", 0)
    if far:
        lr = random.Random(spec["seed"] + 2)
        pts = [Vector((R * 0.45, 0.1, H * 0.45)) + Vector(p) * 0.55 * R for p in fib_sphere(12, lr, 0.3)]
        add_hull(geo, pts, 2, bush_shader(spec["tint"], 1.02), "crown", 1)
        return [(kind, geo)]
    # lobes over the dome: chunky leaf clumps with gaps
    golden = math.pi * (3.0 - math.sqrt(5.0))
    n = spec["lobes"]
    for i in range(n):
        u = (i + 0.5) / n
        z01 = 1.0 - u * 0.85  # from the top down to near the ground
        rr = math.sqrt(max(0.0, 1.0 - z01 * z01))
        a = i * golden + rng.uniform(-0.3, 0.3)
        c = Vector((math.cos(a) * rr * R * 0.82, math.sin(a) * rr * R * 0.78, 0.05 + z01 * H * 0.78))
        lr = rng.uniform(0.36, 0.52) * R
        # a flattish leaf clump lying on the dome: thin along the dome normal
        nrm = Vector((c.x / (R * 0.82), c.y / (R * 0.78), (c.z - 0.05) / (H * 0.78) + 0.25)).normalized()
        t1 = nrm.cross(UP)
        t1 = t1.normalized() if t1.length > 1e-6 else Vector((1, 0, 0))
        t2 = nrm.cross(t1)
        pts = []
        for p in fib_sphere(12, rng, 0.35):
            pts.append(c + t1 * (p.x * lr * rng.uniform(0.85, 1.1)) + t2 * (p.y * lr * rng.uniform(0.85, 1.1))
                       + nrm * (p.z * lr * 0.5))
        add_hull(geo, pts, 2 + i % 13, bush_shader(spec["tint"], rng.uniform(0.92, 1.08)), "crown", i + 1)
    # never above the stated height
    lo, hi = geo.bounds()
    k = H / hi.z
    geo.transform(lambda p: Vector((p.x, p.y, p.z * k)))
    return [(kind, geo)]


# ---------------------------------------------------------------------------
# Rocks
# ---------------------------------------------------------------------------


def _spow(x, e):
    return math.copysign(abs(x) ** e, x)


def boulder_points(rng, centre, axes, n, yaw, tilt_deg, tilt_dir, egg=0.12, flats=2, box=1.0, top_cut=None,
                   jitter=0.18, flat_off=(0.82, 0.92)):
    """Points of one rounded, soft-faceted granite boulder: a jittered egg (box < 1 makes it a
    rounded block with broad faces) with a few flat faces cut into it, tilted and turned."""
    pts = fib_sphere(n, rng, jitter)
    tilt = Matrix.Rotation(math.radians(tilt_deg), 3, Vector((-math.sin(tilt_dir), math.cos(tilt_dir), 0)))
    m = tilt @ Matrix.Rotation(yaw, 3, "Z")
    planes = []
    a0 = rng.uniform(0, TAU)
    for j in range(flats):
        a = a0 + TAU * j / max(1, flats) + rng.uniform(-0.45, 0.45)
        nrm = Vector((math.cos(a), math.sin(a), rng.uniform(-0.15, 0.45))).normalized()
        reach = math.sqrt((nrm.x * axes[0]) ** 2 + (nrm.y * axes[1]) ** 2 + (nrm.z * axes[2]) ** 2)
        planes.append((nrm, rng.uniform(*flat_off) * reach))
    planes.append((Vector((0, 0, -1)), rng.uniform(0.7, 0.8) * axes[2]))
    if top_cut is not None:
        planes.append((Vector((rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), 1.0)).normalized(), top_cut * axes[2]))
    out = []
    for p in pts:
        if box != 1.0:
            p = Vector((_spow(p.x, box), _spow(p.y, box), _spow(p.z, box)))
        k = rng.uniform(1.0 - jitter * 0.25, 1.0 + jitter * 0.2)
        w = 1.0 - egg * p.z  # egg: narrower at the top
        q = Vector((p.x * axes[0] * k * w, p.y * axes[1] * k * w, p.z * axes[2] * k))
        for nrm, off in planes:
            d = q.dot(nrm)
            if d > off:
                q -= nrm * (d - off)
        out.append(Vector(centre) + m @ q)
    return out, m


def rock_shader(base, warm, others, foot_z, grass, seed, wet=None):
    """Granite: light grey, warmer on up-facing faces, blue-grey under overhangs and in occlusion,
    near-black in the cracks against neighbouring boulders (`others`: BVH trees of the other
    boulders), darker at the foot; grass on the top faces (K2, K3, L5). All direction-free."""

    def sh(c):
        n = c.fn
        col = lerp3(base, warm, 0.75 * smooth(0.35, 0.85, n.z))
        if n.z < -0.15:
            col = lerp3(col, ROCK_SHADE, 0.3 * smooth(-0.15, -0.7, n.z) + 0.15)
        crev = 0.0
        for bvh in others:
            hit = bvh.find_nearest(c.p, 0.9)
            if hit[0] is not None:
                crev = max(crev, 1.0 - smooth(0.03, 0.9, hit[3]))
        occl = 1.0 - c.ao
        dark = clamp01(occl * 1.3 + crev * 0.85)
        col = lerp3(col, ROCK_SHADE, smooth(0.12, 0.55, dark) * 0.7)
        col = lerp3(col, ROCK_CRACK, smooth(0.5, 0.95, dark) * 0.9)
        col = mul3(col, lerp(0.7, 1.0, smooth(foot_z, foot_z + 0.8, c.p.z)))
        if wet is not None:
            # wet and darker near and below the water line
            w = 1.0 - smooth(wet - 0.1, wet + 0.7, c.p.z)
            col = lerp3(col, COAST_WET, 0.75 * w)
        if grass is not None:
            g = grass(c)
            if g > 0.0:
                # dark olive, never brighter than the ground grass; darker where occluded
                gc = lerp3(GRASS_SKIN_DARK, GRASS_SKIN, vnoise(c.p, 0.9, seed + 5))
                gc = mul3(gc, lerp(0.55, 1.0, c.ao))
                col = lerp3(col, gc, g)
        return col

    return sh


def grass_rule(top_z, lo_z, seed, amount=1.0):
    """Grass skin weight per corner (0..1): on the upper, up-facing surface of the pile, fading out
    into the grey over the softened normal, the height and a noise, so the grass reads as a thin
    skin that follows the rock and thins out down its shoulders (K3)."""

    def g(c):
        n = (c.fn * 0.4 + c.vn * 0.6).normalized()
        h = smooth(lo_z, top_z, c.p.z)
        noise = vnoise(c.p, 0.5, seed)
        up = smooth(0.4, 0.85, n.z)
        v = up * smooth(0.25, 0.75, h * amount + (noise - 0.5) * 0.8)
        return smooth(0.2, 0.75, v)

    return g


TORS = {
    # boulders: (x, y, z_bottom, width, depth, height, tilt_deg, points); a z_bottom <= 0 sits on
    # the ground (and reaches into it), > 0 rests on the others. Low, wide, rounded granite masses
    # with soft facets and flattish tops, overlapping and leaning in, highest in the middle and
    # stepping down to the sides; the pile is about 2.5 times as wide as high (K1, board crops).
    "rock_tor_a": dict(seed=8111, grass=0.8, pack=0.8, top_cut=0.55, box=0.8, facets=0.55, boulders=[
        (0.0, 1.0, -0.3, 7.2, 5.8, 5.4, 6, 64),
        (0.4, 0.5, 3.8, 5.4, 4.4, 4.9, 8, 56),
        (-4.7, 0.4, -0.3, 6.0, 5.0, 4.4, 10, 60),
        (4.9, 0.2, -0.3, 6.4, 5.2, 4.8, 10, 60),
        (-2.8, 1.8, 2.6, 4.4, 3.8, 3.2, 10, 48),
        (-8.4, -0.4, -0.3, 4.4, 3.8, 2.6, 12, 48),
        (8.6, 0.6, -0.3, 4.2, 3.6, 2.5, 12, 48),
        (-1.8, -2.5, -0.3, 4.8, 3.8, 2.7, 12, 50),
        (2.6, -2.7, -0.3, 4.2, 3.4, 2.3, 12, 48),
        (2.2, 3.7, -0.3, 4.8, 4.0, 3.6, 8, 50),
    ], stones=11),
    "rock_tor_b": dict(seed=8222, grass=0.75, pack=0.8, top_cut=0.55, box=0.8, facets=0.55, boulders=[
        (0.0, 0.6, -0.3, 6.4, 5.2, 4.8, 6, 62),
        (3.7, 0.0, -0.3, 5.2, 4.4, 4.0, 10, 56),
        (-3.9, 0.2, -0.3, 5.4, 4.6, 4.2, 10, 56),
        (1.0, 1.2, 3.0, 4.6, 3.8, 3.6, 8, 50),
        (-6.8, -0.4, -0.3, 3.6, 3.2, 2.3, 12, 44),
        (6.6, -0.6, -0.3, 3.4, 3.0, 2.1, 12, 44),
        (-0.8, -2.4, -0.3, 4.0, 3.2, 2.1, 12, 46),
        (-1.8, 2.9, -0.3, 4.2, 3.6, 3.1, 8, 46),
    ], stones=9),
    "rock_tor_c": dict(seed=8333, grass=1.4, pack=0.82, top_cut=0.58, box=0.82, facets=0.6, boulders=[
        (0.0, 0.3, -0.3, 7.4, 6.4, 5.4, 6, 66),
        (3.9, -0.6, -0.3, 5.0, 4.4, 3.8, 10, 54),
        (-3.8, -0.4, -0.3, 4.8, 4.4, 3.6, 10, 54),
        (0.8, 3.1, -0.3, 4.8, 4.2, 4.0, 8, 50),
        (-0.4, 0.8, 3.6, 4.4, 3.8, 3.1, 8, 48),
        (1.5, -2.9, -0.3, 3.2, 2.8, 1.9, 12, 40),
    ], stones=7),
}


def build_pile(spec, far, sink, palette, wet=None, grass_amount=None, foot_stones=0):
    """A pile of boulders. Returns (geo, centres, top_z)."""
    prng = random.Random(spec["seed"] * 10 + 5)
    items = spec["boulders"]
    cen = Vector((sum(b[0] for b in items) / len(items), sum(b[1] for b in items) / len(items), 0)) * spec.get("pack", 1.0)
    box = spec.get("box", 0.88)
    pack = spec.get("pack", 1.0)
    hulls, centres = [], []
    for i, b in enumerate(items):
        x, y, zb, w, d, h, tilt, n = b
        x, y = x * pack, y * pack  # pack the masses into each other (overlap, deep crevices)
        brng = random.Random(spec["seed"] * 100 + i)  # same draw order near and far
        towards = cen - Vector((x, y, 0))
        tdir = math.atan2(towards.y, towards.x) if towards.length > 0.3 else brng.uniform(0, TAU)
        yaw = brng.uniform(0, TAU)
        nn = max(10, n // 5) if far else max(10, int(round(n * spec.get("facets", 1.0))))
        c0 = Vector((x, y, zb + h / 2))
        pts, m = boulder_points(brng, c0, (w / 2, d / 2, h / 2), nn, yaw, tilt, tdir, egg=0.04, flats=3, box=box,
                                top_cut=brng.uniform(spec.get("top_cut", 0.72), spec.get("top_cut", 0.72) + 0.1), jitter=0.09,
                                flat_off=(0.86, 0.94))
        if far:
            pts = [c0 + (p - c0) * 1.05 for p in pts]  # the coarse hull lies inside; keep the outline
        low = min(p.z for p in pts)
        if zb <= 0.0:
            pts = [p + Vector((0, 0, zb - low)) for p in pts]  # stands on (and in) the ground
            c0 = c0 + Vector((0, 0, zb - low))
        pts = [Vector((p.x, p.y, max(-sink, p.z))) for p in pts]
        hv, ht = hull(pts)
        hulls.append((hv, ht))
        centres.append(c0)
    trees = [BVHTree.FromPolygons(hv, ht, all_triangles=True) for hv, ht in hulls]
    top_z = max(p.z for hv, _ in hulls for p in hv)
    geo = Geo()
    gr = grass_rule(top_z, top_z * 0.12, spec["seed"], grass_amount) if grass_amount else None
    for i, (hv, ht) in enumerate(hulls):
        tone = prng.uniform(0.94, 1.05)
        others = [t for j, t in enumerate(trees) if j != i]
        sh = rock_shader(mul3(palette[0], tone), mul3(palette[1], tone), others, 0.0, gr, spec["seed"], wet)
        ids = [geo.vert(p, i + 1) for p in hv]
        ctr = sum(hv, Vector((0, 0, 0))) / len(hv)
        for t in ht:
            geo.tri(ids[t[0]], ids[t[1]], ids[t[2]], sh, "round", centre=ctr)
    geo.core = len(geo.f)  # the boulders; foot stones and grass follow
    # small stones around the foot (K4)
    if foot_stones and not far:
        srng = random.Random(spec["seed"] * 10 + 9)
        lo, hi = geo.bounds()
        bvh = BVHTree.FromPolygons(geo.v, geo.f, all_triangles=True)
        mid = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, 0.25))
        placed, tries = 0, 0
        a0 = srng.uniform(0, TAU)
        while placed < foot_stones and tries < 400:
            tries += 1
            # spread round the pile, more of them at the front and the sides
            a = a0 + TAU * (placed + srng.uniform(-0.3, 0.3)) / foot_stones
            d = Vector((math.cos(a), math.sin(a), 0.0))
            hit = bvh.ray_cast(mid + d * 30.0, -d, 60.0)
            if hit[0] is None:
                continue
            r = srng.uniform(0.2, 0.45) if placed % 3 else srng.uniform(0.5, 0.8)
            c = hit[0] + d * (r * 0.5 + srng.uniform(0.0, 1.8))
            sp, _ = boulder_points(srng, Vector((c.x, c.y, r * 0.3)), (r, r * 0.85, r * 0.65), 10, srng.uniform(0, TAU),
                                   10, srng.uniform(0, TAU), egg=0.05, flats=2, box=0.85)
            sp = [Vector((p.x, p.y, max(-0.1, p.z))) for p in sp]
            best = min(range(len(centres)), key=lambda j: (centres[j] - c).length)
            sh = rock_shader(mul3(palette[0], 0.96), mul3(palette[1], 0.96), [], 0.0, None, spec["seed"], wet)
            add_hull(geo, sp, best + 1, sh, "soft")
            placed += 1
    return geo, centres, top_z


def build_tor(kind, far):
    spec = TORS[kind]
    geo, centres, top_z = build_pile(spec, far, 0.6, (ROCK_LIGHT, ROCK_WARM), grass_amount=spec["grass"],
                                     foot_stones=spec["stones"])
    return [(kind, geo)]


COAST_SINK = 2.0
COASTS = {
    # same boulder format; bottoms reach COAST_SINK below the water line (local 0)
    "rock_coast_a": dict(seed=8444, box=0.8, groups=[[0, 1, 2, 3], [4]], boulders=[
        (0.0, 0.0, -2.0, 4.6, 3.9, 6.6, 8, 46),
        (2.8, 0.9, -2.0, 3.3, 2.9, 5.2, 14, 38),
        (-2.4, 1.1, -2.0, 3.1, 2.8, 4.8, 14, 36),
        (1.1, -2.0, -2.0, 2.3, 2.1, 3.5, 10, 30),
        (-5.0, -3.2, -2.0, 2.3, 2.0, 3.6, 10, 30),
    ]),
    "rock_coast_b": dict(seed=8555, box=0.82, groups=[[0, 1], [2]], boulders=[
        (0.0, 0.0, -2.0, 3.9, 3.5, 5.8, 10, 44),
        (2.3, -1.0, -2.0, 2.6, 2.4, 4.2, 14, 34),
        (-3.2, 2.0, -2.0, 2.0, 1.8, 3.3, 8, 28),
    ]),
}


def foam_ring(geo, bvh, centre, rng, part, n=24, far=False):
    """A flat foam ring at local height 0 hugging the rock outline there, with broken arcs
    further out (K5, S2)."""
    o0 = Vector((centre.x, centre.y, 0.0))
    rad = []
    for k in range(n):
        a = TAU * k / n
        d = Vector((math.cos(a), math.sin(a), 0.0))
        hit = bvh.ray_cast(o0 + d * 25.0, -d, 50.0)
        rad.append((hit[0] - o0).length if hit[0] is not None else 1.0)

    def fsh(c):
        return FOAM

    inner, outer = [], []
    for k in range(n):
        a = TAU * k / n
        d = Vector((math.cos(a), math.sin(a), 0.0))
        w = rng.uniform(0.25, 0.7) if not far else 0.55
        inner.append(geo.vert(o0 + d * max(0.1, rad[k] - 0.15), part))
        outer.append(geo.vert(o0 + d * (rad[k] + w), part))
    for k in range(n):
        k2 = (k + 1) % n
        geo.tri(inner[k], outer[k], outer[k2], fsh, "up", outward=UP)
        geo.tri(inner[k], outer[k2], inner[k2], fsh, "up", outward=UP)
    if far:
        return
    k = rng.randrange(n)
    for _ in range(3):
        span = rng.randint(3, 5)
        gap = rng.uniform(0.35, 0.6)
        wid = rng.uniform(0.2, 0.35)
        prev = None
        for j in range(span + 1):
            kk = (k + j) % n
            a = TAU * kk / n
            d = Vector((math.cos(a), math.sin(a), 0.0))
            r0 = (geo.v[outer[kk]] - o0).length + gap
            t = 1.0 - abs(2.0 * j / span - 1.0)
            ww = wid * (0.3 + 0.7 * t)
            pi = geo.vert(o0 + d * r0, part)
            po = geo.vert(o0 + d * (r0 + ww), part)
            if prev:
                geo.tri(prev[0], prev[1], po, fsh, "up", outward=UP)
                geo.tri(prev[0], po, pi, fsh, "up", outward=UP)
            prev = (pi, po)
        k = (k + span + rng.randint(3, 6)) % n


def build_coast(kind, far):
    spec = COASTS[kind]
    geo, centres, top_z = build_pile(spec, far, COAST_SINK, (COAST_ROCK, hexc("#a69b88")), wet=0.15)
    foam = Geo()
    frng = random.Random(spec["seed"] * 10 + 13)
    for gi, group in enumerate(spec["groups"]):
        faces = [f for f in geo.f if int(geo.part[f[0]]) - 1 in group]
        bvh = BVHTree.FromPolygons(geo.v, faces, all_triangles=True)
        cs = [centres[i] for i in group]
        centre = sum(cs, Vector((0, 0, 0))) / len(cs)
        foam_ring(foam, bvh, centre, frng, 1 + gi, n=10 if far else 28, far=far)
    return [(kind, geo), ("foam", foam)]


BOULDERS = {
    "boulder_a": dict(seed=9001, grass=1.1, box=0.85, boulders=[(0.0, 0.0, -0.3, 3.3, 2.8, 2.5, 6, 110),
                                                                (1.7, -0.9, -0.15, 0.9, 0.8, 0.7, 10, 24)]),
    "boulder_b": dict(seed=9002, grass=None, box=0.88, boulders=[(0.0, 0.0, -0.3, 3.1, 2.2, 2.0, 6, 112),
                                                                (-1.7, 0.8, -0.1, 0.8, 0.7, 0.6, 10, 22)]),
}


def build_boulder(kind, far):
    spec = BOULDERS[kind]
    if far:
        spec = dict(spec, boulders=[b[:7] + ((14 if i == 0 else 8),) for i, b in enumerate(spec["boulders"])])
    geo, _, _ = build_pile(spec, False, 0.3, (ROCK_LIGHT, ROCK_WARM), grass_amount=None if far else spec["grass"])
    return [(kind, geo)]


STONES = {
    "stone_a": dict(seed=9101, axes=(0.5, 0.42, 0.42), sink=0.12, n=40),
    "stone_b": dict(seed=9202, axes=(0.62, 0.38, 0.3), sink=0.08, n=40),
    "stone_c": dict(seed=9303, axes=(0.32, 0.28, 0.26), sink=0.06, n=36),
}


def build_stone(kind, far):
    spec = STONES[kind]
    rng = random.Random(spec["seed"])
    a = spec["axes"]
    pts, m = boulder_points(rng, (0.0, 0.0, a[2] * 0.75 - spec["sink"]), a, 10 if far else spec["n"],
                            rng.uniform(0, TAU), 8, rng.uniform(0, TAU), egg=0.05, flats=3, box=0.85)
    pts = [Vector((p.x, p.y, max(-spec["sink"], p.z))) for p in pts]
    geo = Geo()
    sh = rock_shader(mul3(ROCK_LIGHT, 0.95), mul3(ROCK_WARM, 0.95), [], 0.0, None, spec["seed"])
    add_hull(geo, pts, 1, sh, "soft")
    return [(kind, geo)]


RUBBLE = {
    "rubble_a": dict(seed=9505, count=24, big=4),
    "rubble_b": dict(seed=9606, count=28, big=6),
}


def build_rubble(kind):
    spec = RUBBLE[kind]
    rng = random.Random(spec["seed"])
    geo = Geo()
    placed = []
    for i in range(spec["count"]):
        big = i < spec["big"]
        for _ in range(40):
            rr = 3.0 * math.sqrt(rng.random()) * (0.7 if big else 1.0)
            a = rng.uniform(0, TAU)
            x, y = math.cos(a) * rr, math.sin(a) * rr
            size = rng.uniform(0.45, 0.7) if big else rng.uniform(0.14, 0.4)
            if all(math.hypot(x - px, y - py) > (size + ps) * 0.8 for px, py, ps in placed):
                break
        placed.append((x, y, size))
        axes = (size * rng.uniform(0.85, 1.1), size * rng.uniform(0.6, 0.9), size * rng.uniform(0.35, 0.6))
        n = 9 if big else 7
        pts, m = boulder_points(rng, (x, y, axes[2] * 0.45), axes, n, rng.uniform(0, TAU), rng.uniform(5, 25),
                                rng.uniform(0, TAU), egg=0.0, flats=1)
        pts = [Vector((p.x, p.y, max(-0.05, p.z))) for p in pts]
        earthy = rng.random() < 0.3
        base = mul3(ROCK_LIGHT, (1.0, 0.96, 0.86) if earthy else (0.95, 0.95, 0.96))
        sh = rock_shader(base, mul3(ROCK_WARM, 0.95), [], 0.0, None, spec["seed"])
        add_hull(geo, pts, 1 + i % 9, sh, "soft")
    return [(kind, geo)]


PEBBLES = {
    "pebbles_a": dict(seed=9707, count=11, spread=1.3),
    "pebbles_b": dict(seed=9808, count=14, spread=1.8),
}


def build_pebbles(kind):
    spec = PEBBLES[kind]
    rng = random.Random(spec["seed"])
    geo = Geo()
    for i in range(spec["count"]):
        rr = spec["spread"] * math.sqrt(rng.random())
        a = rng.uniform(0, TAU)
        s = rng.uniform(0.06, 0.17)
        c = Vector((math.cos(a) * rr, math.sin(a) * rr, s * 0.25))
        pts = [c + Vector((p.x * s * rng.uniform(0.9, 1.3), p.y * s, p.z * s * 0.6)) for p in fib_sphere(6, rng, 0.5)]
        pts = [Vector((p.x, p.y, max(-0.02, p.z))) for p in pts]
        tone = rng.uniform(0.8, 1.15)
        base = mul3(PEBBLE, tone)

        def sh(c, base=base):
            return mul3(lerp3(base, mul3(base, 1.25), smooth(0.2, 0.9, c.fn.z)), lerp(0.7, 1.0, c.ao))
        add_hull(geo, pts, 1, sh, "soft")
    return [(kind, geo)]


TUFTS = {
    # blades, segments per blade, height, colour
    "tuft_a": dict(seed=9909, blades=6, segs=1, height=0.42, col=TUFT_DRY),
    "tuft_b": dict(seed=9919, blades=4, segs=2, height=0.34, col=TUFT_GREEN),
    "tuft_c": dict(seed=9929, blades=6, segs=1, height=0.48, col=lerp3(TUFT_DRY, hexc("#a4924e"), 0.5)),
}


def build_tuft(kind):
    spec = TUFTS[kind]
    rng = random.Random(spec["seed"])
    geo = Geo()
    nb, segs = spec["blades"], spec["segs"]
    col = spec["col"]

    def sh(c):
        # dark base, tips only a little above the grass (never a bright spike)
        return mul3(col, lerp(0.84, 1.04, clamp01(c.p.z / spec["height"]) ** 0.8))

    a0 = rng.uniform(0, TAU)
    for b in range(nb):
        a = a0 + TAU * b / nb + rng.uniform(-0.4, 0.4)
        d = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-d.y, d.x, 0))
        base = d * rng.uniform(0.02, 0.1)
        length = spec["height"] * rng.uniform(0.75, 1.0)
        bend = rng.uniform(0.45, 0.7) * length  # splayed outwards: a soft, low mound, not spikes
        w = rng.uniform(0.08, 0.12)

        def along(t):
            return base + d * (bend * t * t) + Vector((0, 0, length * (t - 0.3 * t * t)))

        # both faces of the blade are real triangles with up-leaning normals, so the tuft lights
        # like the grass around it from either side (no double-sided material needed)
        for sgn in (-1.0, 1.0):
            facing = -d * sgn + Vector((0, 0, 0.3))
            prev = None
            for s_ in range(segs + 1):
                t = s_ / (segs + 1)
                ww = w * (1 - 0.45 * t)
                pos = along(t)
                l = geo.vert(pos - side * ww, 1)
                r = geo.vert(pos + side * ww, 1)
                if prev:
                    geo.tri(prev[0], prev[1], r, sh, "up", outward=facing)
                    geo.tri(prev[0], r, l, sh, "up", outward=facing)
                prev = (l, r)
            t_id = geo.vert(along(1.0), 1)
            geo.tri(prev[0], prev[1], t_id, sh, "up", outward=facing)
    return [(kind, geo)]


# ---------------------------------------------------------------------------
# Kinds
# ---------------------------------------------------------------------------

KINDS = ["pine_tall_a", "pine_tall_b", "pine_tall_c", "pine_dense_a", "pine_dense_b", "pine_dense_c",
         "bush_a", "bush_b", "bush_c", "rock_tor_a", "rock_tor_b", "rock_tor_c", "rock_coast_a", "rock_coast_b",
         "boulder_a", "boulder_b", "stone_a", "stone_b", "stone_c"]
SINGLE = ["tuft_a", "tuft_b", "tuft_c", "pebbles_a", "pebbles_b", "rubble_a", "rubble_b"]


def family(kind):
    for prefix in sorted(LIMITS, key=len, reverse=True):
        if kind.startswith(prefix + "_"):
            return prefix
    raise ValueError(kind)


def core_bounds(geo):
    """Bounds of the geometry's core faces (a pile's boulders, without foot stones and grass)."""
    faces = geo.f[:geo.core] if getattr(geo, "core", None) else geo.f
    pts = [geo.v[k] for f in faces for k in f]
    return (Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
            Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))))


def fit_far(far_geo, near_geo, extras=()):
    """Map the far model's core box onto the near model's per axis, so the swap does not pop.
    `extras` (the foam ring) follow in x and y only (it stays flat at its height)."""
    lo_f, hi_f = core_bounds(far_geo)
    lo_n, hi_n = core_bounds(near_geo)
    k = [(hi_n[i] - lo_n[i]) / max(1e-6, hi_f[i] - lo_f[i]) for i in range(3)]

    def m(p, z=True):
        return Vector((lo_n.x + (p.x - lo_f.x) * k[0], lo_n.y + (p.y - lo_f.y) * k[1],
                       (lo_n.z + (p.z - lo_f.z) * k[2]) if z else p.z))

    far_geo.transform(m)
    for g in extras:
        g.transform(lambda p: m(p, z=False))


def build_kind(kind, far):
    """Return a list of (mesh name, geo, origin, double_sided), shading finalized."""
    fam = family(kind)
    if fam.startswith("pine"):
        # near and far share trunk, break point and scale; the far crown is stretched to the height
        stump, upper, bp, _ = tree_parts(kind, far)
        # dense crowns keep more of the face normal: faceted lumps rather than puffy rings
        finalize([stump, upper], 0.0, 3.0, crown_w=(0.25, 0.3, 0.45) if fam == "pine_dense" else (0.3, 0.3, 0.4))
        return [("stump", stump, Vector((0, 0, 0)), False), ("upper", upper, bp, False)]
    if fam == "bush":
        out = build_bush(kind, far)
    elif fam == "rock_tor":
        out = build_tor(kind, far)
    elif fam == "rock_coast":
        out = build_coast(kind, far)
    elif fam == "boulder":
        out = build_boulder(kind, far)
    elif fam == "stone":
        out = build_stone(kind, far)
    elif fam == "rubble":
        out = build_rubble(kind)
    elif fam == "pebbles":
        out = build_pebbles(kind)
    elif fam == "tuft":
        out = build_tuft(kind)
    else:
        raise ValueError(kind)
    if far:
        near = built(kind, False)
        fit_far(out[0][1], near[0][1], [g for _, g in out[1:]])
    if fam == "bush":
        finalize([out[0][1]], 0.0, 1.2, crown_w=(0.65, 0.25, 0.1))
    elif fam == "rock_tor":
        finalize([out[0][1]], 0.0, 2.5)
    elif fam == "rock_coast":
        finalize([out[0][1]], None, 2.0)
        finalize([out[1][1]], None, 0.01)
    elif fam == "tuft":
        finalize([out[0][1]], 0.0, 0.3)
        out[0][1].normals = [UP.copy() for _ in out[0][1].normals]  # lit exactly like flat ground
    else:
        finalize([out[0][1]], 0.0, 1.5)
    return [(n, g, Vector((0, 0, 0)), False) for n, g in out]


# ---------------------------------------------------------------------------
# Blender objects and export
# ---------------------------------------------------------------------------

_MATS = {}


def material(double_sided=False):
    key = "props_ds" if double_sided else "props"
    if key in _MATS:
        return _MATS[key]
    mat = bpy.data.materials.new("props")
    if getattr(mat, "node_tree", None) is None:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Color"
    nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 1.0
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.0
    mat.use_backface_culling = not double_sided
    _MATS[key] = mat
    return mat


def make_object(name, geo, origin=Vector((0, 0, 0)), double_sided=False, tint=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p - origin) for p in geo.v], [], geo.f)
    me.update()
    for poly in me.polygons:
        poly.use_smooth = True
    # loops follow the face order and the corner order given to from_pydata
    me.normals_split_custom_set([tuple(n) for n in geo.normals])
    cols = geo.colours
    if tint is not None:
        cols = [mul3(c, tint) for c in cols]
    attr = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    flat = []
    for c in cols:
        flat.extend((to_linear(clamp01(c[0])), to_linear(clamp01(c[1])), to_linear(clamp01(c[2])), 1.0))
    attr.data.foreach_set("color", flat)
    me.color_attributes.active_color = attr
    me.color_attributes.render_color_index = 0
    part = me.attributes.new("_PART", "FLOAT", "POINT")
    part.data.foreach_set("value", geo.part)
    me.materials.append(material(double_sided))
    obj = bpy.data.objects.new(name, me)
    obj.location = origin
    bpy.context.scene.collection.objects.link(obj)
    return obj


def remove_objects(objs):
    for o in objs:
        me = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        if me is not None and me.users == 0:
            bpy.data.meshes.remove(me)


def export(objs, path):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_attributes=True,
        export_vertex_color="MATERIAL",
        export_all_vertex_colors=False,
        export_normals=True,
        export_texcoords=False,
        export_tangents=False,
        export_materials="EXPORT",
        export_yup=True,
        export_apply=False,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_morph=False,
        export_skins=False,
    )


# ---------------------------------------------------------------------------
# GLB self-check (reads the exported file, not Blender data)
# ---------------------------------------------------------------------------

COMP = {5126: ("f", 4), 5125: ("I", 4), 5123: ("H", 2), 5121: ("B", 1)}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read_glb(path):
    data = open(path, "rb").read()
    magic, _, length = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67, "not a GLB"
    off, js, binc = 12, None, None
    while off < length:
        clen, ctype = struct.unpack_from("<II", data, off)
        off += 8
        chunk = data[off:off + clen]
        off += clen
        if ctype == 0x4E4F534A:
            js = json.loads(chunk.decode("utf-8"))
        elif ctype == 0x004E4942:
            binc = chunk
    return js, binc


def accessor_values(js, binc, idx):
    acc = js["accessors"][idx]
    bv = js["bufferViews"][acc["bufferView"]]
    fmt, size = COMP[acc["componentType"]]
    n = NCOMP[acc["type"]]
    stride = bv.get("byteStride", size * n)
    base = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    return [struct.unpack_from("<" + fmt * n, binc, base + i * stride) for i in range(acc["count"])]


def inspect_glb(path):
    js, binc = read_glb(path)
    info = {"meshes": {}, "tris": 0, "ymin": 1e9, "ymax": -1e9, "materials": len(js.get("materials", [])),
            "textures": len(js.get("textures", [])) + len(js.get("images", []))}
    for node in js["nodes"]:
        if "mesh" not in node:
            continue
        mesh = js["meshes"][node["mesh"]]
        t = node.get("translation", [0, 0, 0])
        mi = {"tris": 0, "attrs": set(), "parts": set(), "translation": t, "bad_normals": 0}
        for prim in mesh["primitives"]:
            mi["attrs"].update(prim["attributes"].keys())
            if "indices" in prim:
                mi["tris"] += js["accessors"][prim["indices"]]["count"] // 3
            else:
                mi["tris"] += js["accessors"][prim["attributes"]["POSITION"]]["count"] // 3
            pa = js["accessors"][prim["attributes"]["POSITION"]]
            info["ymin"] = min(info["ymin"], pa["min"][1] + t[1])
            info["ymax"] = max(info["ymax"], pa["max"][1] + t[1])
            mi["lo"] = [pa["min"][i] + t[i] for i in range(3)]
            mi["hi"] = [pa["max"][i] + t[i] for i in range(3)]
            if "_PART" in prim["attributes"]:
                for (v,) in accessor_values(js, binc, prim["attributes"]["_PART"]):
                    mi["parts"].add(round(v, 4))
            if "NORMAL" in prim["attributes"]:
                for n in accessor_values(js, binc, prim["attributes"]["NORMAL"]):
                    if abs(math.sqrt(n[0] ** 2 + n[1] ** 2 + n[2] ** 2) - 1.0) > 0.01:
                        mi["bad_normals"] += 1
        info["meshes"][node.get("name")] = mi
        info["tris"] += mi["tris"]
    return info


def expected_meshes(name):
    kind = name[:-4] if name.endswith("_far") else name
    fam = family(kind)
    if fam.startswith("pine"):
        return ["stump", "upper"]
    if fam == "rock_coast":
        return sorted(["foam", kind])
    return [kind]


def _extent(info, skip=("foam",)):
    los = [m["lo"] for n, m in info["meshes"].items() if n not in skip]
    his = [m["hi"] for n, m in info["meshes"].items() if n not in skip]
    return ([min(l[i] for l in los) for i in range(3)], [max(h[i] for h in his) for i in range(3)])


def near_far_problems(name, far_info):
    """The far model must not pop: same box as the near model (within 6 %, glTF axes), and for
    trees the same break point. Rock piles compare height only (the near pile adds foot stones
    and grass tufts around and on top of the same boulders) and allow 8 %."""
    kind = name[:-4]
    near_info = inspect_glb(os.path.join(OUT_DIR, kind + ".glb"))
    out = []
    lo_n, hi_n = _extent(near_info)
    lo_f, hi_f = _extent(far_info)
    fam = family(kind)
    axes = (1,) if fam == "rock_tor" else (0, 1, 2)
    tol = 0.08 if fam == "rock_tor" else 0.06
    for i in axes:
        sn, sf = hi_n[i] - lo_n[i], hi_f[i] - lo_f[i]
        if abs(sf - sn) > tol * sn:
            out.append("far %s extent %.2f vs near %.2f" % ("xyz"[i], sf, sn))
    if fam.startswith("pine"):
        if near_info["meshes"]["upper"]["translation"] != far_info["meshes"]["upper"]["translation"]:
            out.append("far break point differs from near")
    return out


def verify_all(names):
    print("\n%-16s %6s %6s %8s %8s  %s" % ("file", "tris", "limit", "ymin", "ymax", "meshes / _PART values"))
    ok = True
    expected_files = sorted(n + ".glb" for n in names)
    present = sorted(f for f in os.listdir(OUT_DIR) if f.endswith(".glb"))
    if present != expected_files:
        print("!! assets/models holds %s, expected %s" % (sorted(set(present) ^ set(expected_files)), "the kit set"))
        ok = False
    for name in names:
        info = inspect_glb(os.path.join(OUT_DIR, name + ".glb"))
        far = name.endswith("_far")
        kind = name[:-4] if far else name
        fam = family(kind)
        lim = LIMITS[fam][1 if far else 0]
        problems = []
        if info["tris"] > lim:
            problems.append("over triangle limit")
        if info["materials"] != 1:
            problems.append("materials=%d" % info["materials"])
        if info["textures"]:
            problems.append("has textures")
        if sorted(info["meshes"].keys()) != expected_meshes(name):
            problems.append("meshes %s" % sorted(info["meshes"].keys()))
        for mname, mi in sorted(info["meshes"].items()):
            if mi["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART"}:
                problems.append("%s attributes %s" % (mname, sorted(mi["attrs"])))
            if mi["bad_normals"]:
                problems.append("%s has %d non-unit normals" % (mname, mi["bad_normals"]))
        if fam.startswith("pine"):
            st = info["meshes"].get("stump", {"parts": set()})
            up = info["meshes"].get("upper", {"parts": set(), "translation": [0, 0, 0]})
            if st["parts"] != {0.0, 15.0}:
                problems.append("stump _PART %s" % sorted(st["parts"]))
            clumps = sorted(p for p in up["parts"] if 1 <= p <= 14)
            if 0.0 not in up["parts"] or 15.0 not in up["parts"] or not clumps:
                problems.append("upper _PART %s" % sorted(up["parts"]))
            if any(p != int(p) or p < 0 or p > 15 for p in up["parts"]):
                problems.append("upper _PART not integral 0..15")
            if far and len(clumps) > 4:
                problems.append("far tree uses %d clump numbers" % len(clumps))
            if not (1.0 < up["translation"][1] < 2.2):
                problems.append("upper origin not at the break point")
            if not (11.5 <= info["ymax"] <= 18.5):
                problems.append("height %.2f outside 12..18 m" % info["ymax"])
        elif fam in ("rock_tor", "bush", "rock_coast"):
            parts = sorted(set().union(*[m["parts"] for m in info["meshes"].values()]))
            if any(p < 1 or p > 14 or p != int(p) for p in parts):
                problems.append("_PART values %s" % parts)
            if fam == "rock_tor" and not far and len(parts) < 4:
                problems.append("rock pile needs one part per boulder")
            if fam == "rock_coast":
                if info["ymin"] > -1.0:
                    problems.append("coast rock bottom not below water")
                fm = info["meshes"].get("foam")
                if fm is None or fm["tris"] == 0:
                    problems.append("no foam")
        if far:
            problems += near_far_problems(name, info)
        desc = "; ".join("%s(%d tris, _PART %s)" % (k, m["tris"], [int(p) if p == int(p) else p for p in sorted(m["parts"])])
                         for k, m in sorted(info["meshes"].items()))
        print("%-16s %6d %6d %8.2f %8.2f  %s%s" % (name, info["tris"], lim, info["ymin"], info["ymax"], desc,
                                                    ("  !! " + ", ".join(problems)) if problems else ""))
        ok = ok and not problems
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


# ---------------------------------------------------------------------------
# Check renders (game camera angle, game sun direction, neutral light: sun about 2 x sky)
# ---------------------------------------------------------------------------

SUN_DIR = Vector((0.62, 0.67, 0.40)).normalized()  # towards the sun (three.js (0.62, 0.40, -0.67))
# Calibrated in Blender 5.2 EEVEE: sun strength S lights a face that looks at the sun with S/pi,
# a uniform sky of strength K lights an up-facing face with K. Sun 2.3 (0.73) and sky 0.37: a face
# looking at the sun gets about 2 x what the sky gives it.
SUN_STRENGTH = 2.3
SKY_STRENGTH = 0.37
GROUND = hexc("#a8ae58")  # under the check light an up-facing plane shows about #8a8f45 (L2)
WATER = hexc("#4c86a8")


def setup_scene():
    sc = bpy.context.scene
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    sc.render.engine = "BLENDER_EEVEE"
    try:
        sc.eevee.taa_render_samples = 32
    except Exception:
        pass
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.render.image_settings.file_format = "PNG"
    sc.render.film_transparent = False
    world = bpy.data.worlds.new("sky")
    sc.world = world
    if getattr(world, "node_tree", None) is None:
        world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.86, 0.92, 1.0, 1.0)
    bg.inputs[1].default_value = SKY_STRENGTH
    light = bpy.data.lights.new("sun", "SUN")
    light.energy = SUN_STRENGTH
    light.color = tuple(to_linear(c) for c in hexc("#ffe0b0"))
    light.angle = math.radians(3.0)
    sun = bpy.data.objects.new("sun", light)
    sun.rotation_euler = SUN_DIR.to_track_quat("Z", "Y").to_euler()
    sc.collection.objects.link(sun)
    cam_data = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    plane("ground", 0.0, GROUND)
    return cam


def plane(name, z, colour, s=300.0):
    gme = bpy.data.meshes.new(name)
    gme.from_pydata([(-s, -s, z), (s, -s, z), (s, s, z), (-s, s, z)], [], [(0, 1, 2, 3)])
    gmat = bpy.data.materials.new(name)
    if getattr(gmat, "node_tree", None) is None:
        gmat.use_nodes = True
    gb = next(n for n in gmat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    gb.inputs["Base Color"].default_value = tuple(to_linear(c) for c in colour) + (1.0,)
    gb.inputs["Roughness"].default_value = 1.0
    if "Specular IOR Level" in gb.inputs:
        gb.inputs["Specular IOR Level"].default_value = 0.0
    gme.materials.append(gmat)
    obj = bpy.data.objects.new(name, gme)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def frame_camera(cam, objs, elevation=50.0, margin=1.2, width=None, target=None, res=(900, 900)):
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    pts = []
    for o in objs:
        for c in o.bound_box:
            pts.append(o.matrix_world @ Vector(c))
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), max(-0.5, min(p.z for p in pts))))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    tgt = target if target is not None else (lo + hi) / 2
    el = math.radians(elevation)
    d = 200.0
    cam.location = tgt + Vector((0, -math.cos(el) * d, math.sin(el) * d))
    cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.view_layer.update()
    inv = cam.matrix_world.inverted()
    cps = [inv @ p for p in pts]
    w = max(abs(p.x) for p in cps) * 2
    h = max(abs(p.y) for p in cps) * 2
    aspect = res[0] / res[1]
    cam.data.type = "ORTHO"
    cam.data.clip_end = 1000.0
    cam.data.ortho_scale = width if width else max(w, h * aspect) * margin


def game_camera(cam, target, width=130.0, res=(1600, 900)):
    """The game's camera: perspective, 30 degree vertical field of view, 50 degrees down, looking
    north (+Y in Blender), far enough that the view is `width` metres wide at the target."""
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = res
    cam.data.type = "PERSP"
    cam.data.sensor_fit = "VERTICAL"
    cam.data.angle_y = math.radians(30.0)
    aspect = res[0] / res[1]
    half_w = math.tan(math.radians(15.0)) * aspect
    dist = width / 2 / half_w
    el = math.radians(50.0)
    cam.location = Vector(target) + Vector((0, -math.cos(el) * dist, math.sin(el) * dist))
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.clip_end = 2000.0


def render(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


_BUILT = {}


def built(kind, far=False):
    key = (kind, far)
    if key not in _BUILT:
        _BUILT[key] = build_kind(kind, far)
    return _BUILT[key]


def place_kind(kind, loc, yaw=0.0, scale=1.0, far=False, tint=None, prefix=""):
    m = Matrix.Translation(Vector(loc)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Scale(scale, 4)
    objs = []
    for (nm, geo, origin, ds) in built(kind, far):
        o = make_object(prefix + kind + "_" + nm, geo, origin, ds, tint)
        o.matrix_world = m @ Matrix.Translation(origin)
        objs.append(o)
    return objs


def lineup(cam, kinds, path, far=False, spacing=10.0, res=(1600, 800), margin=1.08):
    objs = []
    for i, kind in enumerate(kinds):
        objs += place_kind(kind, ((i - (len(kinds) - 1) / 2) * spacing, 0, 0), 0.0, 1.0, far=far, prefix="l%d_" % i)
    frame_camera(cam, objs, res=res, margin=margin)
    render(path)
    remove_objects(objs)


def render_groups(cam):
    # trees: near and far side by side, both families
    trees = ["pine_tall_a", "pine_tall_b", "pine_tall_c", "pine_dense_a", "pine_dense_b", "pine_dense_c"]
    lineup(cam, trees, os.path.join(SHOT_DIR, "trees.png"), spacing=9.0)
    lineup(cam, trees, os.path.join(SHOT_DIR, "trees_far.png"), far=True, spacing=9.0)
    lineup(cam, ["bush_a", "bush_b", "bush_c", "bush_a", "bush_b", "bush_c"], os.path.join(SHOT_DIR, "bushes.png"),
           spacing=3.6, res=(1600, 600))
    lineup(cam, ["rock_tor_a", "rock_tor_b", "rock_tor_c"], os.path.join(SHOT_DIR, "rocks.png"), spacing=15.0,
           res=(1600, 800))
    lineup(cam, ["rock_tor_a", "rock_tor_b", "rock_tor_c"], os.path.join(SHOT_DIR, "rocks_far.png"), far=True,
           spacing=15.0, res=(1600, 800))
    lineup(cam, ["boulder_a", "boulder_b", "stone_a", "stone_b", "stone_c"], os.path.join(SHOT_DIR, "boulders.png"),
           spacing=3.5, res=(1600, 600))
    lineup(cam, ["tuft_a", "tuft_b", "tuft_c", "pebbles_a", "pebbles_b", "rubble_a", "rubble_b"],
           os.path.join(SHOT_DIR, "ground_details.png"), spacing=4.5, res=(1600, 500))
    # coast rocks in water
    water = plane("water", -0.03, WATER)
    ground = bpy.data.objects["ground"]
    ground.location.z = -1.2
    objs = place_kind("rock_coast_a", (-6.0, 0, 0), 0.3, prefix="c1_") + place_kind("rock_coast_b", (7.0, 1.0, 0), 1.9,
                                                                                    prefix="c2_")
    frame_camera(cam, objs, res=(1600, 900), margin=1.15)
    render(os.path.join(SHOT_DIR, "coast.png"))
    remove_objects(objs)
    objs = place_kind("rock_coast_a", (-6.0, 0, 0), 0.3, far=True, prefix="c1f_") + \
        place_kind("rock_coast_b", (7.0, 1.0, 0), 1.9, far=True, prefix="c2f_")
    frame_camera(cam, objs, res=(1600, 900), margin=1.15)
    render(os.path.join(SHOT_DIR, "coast_far.png"))
    remove_objects(objs + [water])
    ground.location.z = 0.0
    # direction-free check: the same tree and pile at yaw 0 and 180 degrees
    objs = place_kind("pine_dense_a", (-14, 0, 0), 0.0, prefix="d0_") + place_kind("pine_dense_a", (-5, 0, 0), math.pi,
                                                                                    prefix="d1_")
    objs += place_kind("rock_tor_a", (6, 0, 0), 0.0, prefix="d2_") + place_kind("rock_tor_a", (20, 0, 0), math.pi,
                                                                                prefix="d3_")
    frame_camera(cam, objs, res=(1600, 700), margin=1.08)
    render(os.path.join(SHOT_DIR, "direction_free.png"))
    remove_objects(objs)


def scene_group(cam):
    """A board-like patch: a dense pine group with a tall pine, bushes at the edge, a tor with
    stones and tufts, rendered close and at the game's default view width (130 m)."""
    rng = random.Random(4242)
    objs = []
    trees = [("pine_dense_a", 0, 2, 1.1), ("pine_dense_c", -5, 6, 1.05), ("pine_dense_b", 4.5, 7, 1.0),
             ("pine_dense_a", -8, -1, 0.95), ("pine_dense_c", 6, -2, 0.9), ("pine_dense_b", -2, -5, 0.85),
             ("pine_dense_a", 9, 4, 0.95), ("pine_dense_b", -10, 7, 0.9), ("pine_dense_c", 1, 11, 1.0),
             ("pine_tall_a", 14, 9, 1.0), ("pine_tall_b", 18, 2, 0.95), ("pine_tall_c", 22, 8, 1.0)]
    for i, (k, x, y, s) in enumerate(trees):
        tint = (rng.uniform(0.94, 1.06), rng.uniform(0.95, 1.05), rng.uniform(0.94, 1.04))
        objs += place_kind(k, (x, y, 0), rng.uniform(0, TAU), s, tint=tint, prefix="g%d_" % i)
    for i, (k, x, y) in enumerate([("bush_a", -12, -6), ("bush_b", 3, -9), ("bush_c", 10, -6), ("bush_b", -6, -9),
                                   ("bush_a", 15, -3)]):
        objs += place_kind(k, (x, y, 0), rng.uniform(0, TAU), rng.uniform(0.85, 1.15), prefix="b%d_" % i)
    objs += place_kind("rock_tor_a", (-24, 10, 0), 0.4, prefix="r1_")
    objs += place_kind("rock_tor_c", (-30, -6, 0), 2.0, prefix="r2_")
    for i, (k, x, y) in enumerate([("stone_a", -16, 2), ("stone_b", -19, -2), ("stone_c", -15, 5), ("boulder_b", -20, 4),
                                   ("stone_a", -27, 2), ("boulder_a", -34, 5), ("pebbles_a", -14, -2),
                                   ("pebbles_b", -4, -13), ("rubble_a", 22, -10)]):
        objs += place_kind(k, (x, y, 0), rng.uniform(0, TAU), 1.0, prefix="s%d_" % i)
    for i in range(14):
        k = ("tuft_a", "tuft_b", "tuft_c")[i % 3]
        objs += place_kind(k, (rng.uniform(-30, 25), rng.uniform(-14, -6), 0), rng.uniform(0, TAU), 1.0,
                           prefix="t%d_" % i)
    frame_camera(cam, objs, res=(1600, 1000), margin=1.05)
    render(os.path.join(SHOT_DIR, "group.png"))
    game_camera(cam, (-4.0, 2.0, 0.0), 130.0)
    render(os.path.join(SHOT_DIR, "group_wide.png"))
    remove_objects(objs)


def render_damaged(cam):
    stump, upper, bp, _ = tree_parts("pine_dense_a", False)
    hidden = {float(p) for p in range(1, 15, 2)}
    keep = [i for i, f in enumerate(upper.f) if upper.part[f[0]] not in hidden]
    finalize([stump, upper], 0.0, 3.0)
    upper.f = [upper.f[i] for i in keep]
    upper.normals = [n for i in keep for n in upper.normals[3 * i:3 * i + 3]]
    upper.colours = [c for i in keep for c in upper.colours[3 * i:3 * i + 3]]
    so = make_object("dmg_stump", stump)
    uo = make_object("dmg_upper", upper, bp)
    fall_dir = Vector((math.cos(math.radians(-20.0)), math.sin(math.radians(-20.0)), 0.0))
    rot_axis = UP.cross(fall_dir)
    uo.matrix_world = Matrix.Translation(bp) @ Matrix.Rotation(math.radians(80.0), 4, rot_axis)
    ref = place_kind("pine_dense_a", (-8.0, 4.0, 0), 0.0, 1.0, prefix="dmg_ref_")
    objs = [so, uo] + ref
    frame_camera(cam, objs, res=(1400, 1000), margin=1.1)
    render(os.path.join(SHOT_DIR, "damaged.png"))
    frame_camera(cam, [so], res=(900, 900), width=3.2, target=bp + Vector((0.2, 0.0, -0.2)))
    render(os.path.join(SHOT_DIR, "damaged_closeup.png"))
    remove_objects(objs)


TREE_KINDS = ["pine_tall_a", "pine_tall_b", "pine_tall_c", "pine_dense_a", "pine_dense_b", "pine_dense_c"]
# a board-like stand: dense pines merging into one mass, taller in the middle, tall coastal pines
# beside it, bushes at the edge (kind, x, y, scale)
TREE_STAND = [("pine_dense_a", 0, 2, 1.1), ("pine_dense_c", -5, 7, 1.05), ("pine_dense_b", 5, 8, 1.0),
              ("pine_dense_a", -8, -1, 0.95), ("pine_dense_c", 6, -2, 0.92), ("pine_dense_b", -2, -6, 0.85),
              ("pine_dense_a", 10, 4, 0.95), ("pine_dense_b", -11, 6, 0.9), ("pine_dense_c", 1, 12, 1.0),
              ("pine_dense_b", -14, 1, 0.8), ("pine_tall_a", 18, 9, 1.0), ("pine_tall_b", 23, 3, 0.95),
              ("pine_tall_c", 27, 10, 1.0), ("pine_tall_a", 31, 4, 0.9), ("pine_tall_c", 21, 15, 0.92),
              ("bush_a", -12, -7, 1.0), ("bush_b", 3, -10, 1.1), ("bush_c", 11, -6, 1.0), ("bush_b", -6, -10, 0.9),
              ("bush_a", 16, -2, 1.0)]


def render_trees(cam):
    """Tree check images: every tree's near and far model side by side at the same scale
    (`trees_near_far.png`), and the board-like stand at the game's camera and default view width,
    130 m (`trees_wide.png` near models, `trees_wide_far.png` far models), plus a close view."""
    objs = []
    for i, kind in enumerate(TREE_KINDS):
        for j, far in enumerate((False, True)):
            objs += place_kind(kind, ((2 * i + j - 5.5) * 11.0, 0, 0), 0.0, far=far, prefix="nf%d%d_" % (i, j))
    frame_camera(cam, objs, res=(2200, 700), margin=1.04)
    render(os.path.join(SHOT_DIR, "trees_near_far.png"))
    remove_objects(objs)
    # per tree: near and far side by side in one frame, then each alone with the very same camera
    # (`lod/<kind>_near.png`, `lod/<kind>_far.png`) for comparing silhouette and value
    for kind in TREE_KINDS:
        objs = place_kind(kind, (-5.5, 0, 0), prefix="p0_") + place_kind(kind, (5.5, 0, 0), far=True, prefix="p1_")
        frame_camera(cam, objs, res=(1400, 900), margin=1.08)
        render(os.path.join(SHOT_DIR, "lod", kind + "_pair.png"))
        remove_objects(objs)
        objs = place_kind(kind, (0, 0, 0), prefix="n_")
        frame_camera(cam, objs, res=(800, 900), margin=1.15)
        render(os.path.join(SHOT_DIR, "lod", kind + "_near.png"))
        remove_objects(objs)
        objs = place_kind(kind, (0, 0, 0), far=True, prefix="f_")
        render(os.path.join(SHOT_DIR, "lod", kind + "_far.png"))
        remove_objects(objs)
    for far in (False, True):
        rng = random.Random(4243)
        objs = []
        for i, (k, x, y, s) in enumerate(TREE_STAND):
            tint = (rng.uniform(0.94, 1.06), rng.uniform(0.95, 1.05), rng.uniform(0.94, 1.04))
            objs += place_kind(k, (x, y, 0), rng.uniform(0, TAU), s, far=far, tint=tint, prefix="ts%d_" % i)
        if not far:
            frame_camera(cam, objs, res=(1600, 1000), margin=1.05)
            render(os.path.join(SHOT_DIR, "trees_stand.png"))
        game_camera(cam, (8.0, 4.0, 0.0), 130.0)
        render(os.path.join(SHOT_DIR, "trees_wide_far.png" if far else "trees_wide.png"))
        remove_objects(objs)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    cam = setup_scene()
    names = []
    jobs = [(k, False) for k in KINDS] + [(k, True) for k in KINDS] + [(k, False) for k in SINGLE]
    keep = sorted(k + ("_far" if far else "") + ".glb" for k, far in jobs)
    for f in sorted(os.listdir(OUT_DIR)):
        if f.endswith(".glb") and f not in keep:
            os.remove(os.path.join(OUT_DIR, f))
    for kind, far in jobs:
        name = kind + ("_far" if far else "")
        parts = built(kind, far)
        objs = [make_object(nm, geo, origin, ds) for (nm, geo, origin, ds) in parts]
        export(objs, os.path.join(OUT_DIR, name + ".glb"))
        names.append(name)
        if RENDER and not far:
            frame_camera(cam, objs)
            render(os.path.join(SHOT_DIR, kind + ".png"))
        remove_objects(objs)
    ok = verify_all(names)
    if RENDER:
        render_groups(cam)
        scene_group(cam)
        render_damaged(cam)
        render_trees(cam)
    if not ok:
        raise SystemExit(1)


main()
