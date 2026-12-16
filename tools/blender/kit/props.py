"""Kit props in the board's style: trees, bushes, rock piles, coast rocks, boulders, stones and ground detail.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/props.py

Pass `-- --no-render` after the script path to skip the check images.

Pass `-- --only <kind>[,<kind>...]` to build just those kinds (near and far), e.g.
`--only hut_fisher`: nothing else is written or removed, and only the hut's check images render.
The structures `ruin_tower` and `bridge_old` are built by tools/blender/kit/structures.py (with
their metadata, see there); this script runs it for them, in a full run or with `--only`.

Output (assets/models/, every other .glb there is removed except the rock kinds of rocks.py, the
tanks of tanks.py, the base building of base_hq.py, the placed buildings of buildings.py and the neutral scrap of scrap.py):
    near + _far: pine_tall_a..c, pine_dense_a..c, bush_a..c, hut_fisher, hut_woodcutter,
                 ruin_tower and bridge_old (from structures.py, with ruin_tower.json, bridge_old.json)
    _mid:        pine_tall_a..c, pine_dense_a..c (the phone presets draw them between the screen
                 distance and the far switch; see MID below)
    near only:   tuft_a..c, pebbles_a/b, rubble_a/b
Rock piles, coast rocks, boulders and stones come from tools/blender/kit/rocks.py (run it too);
the group renders here place them through rocks.build_kind.
Check images go to shots/props/ (one per kind plus group renders per family).

Every model: Blender Z-up exported as glTF Y-up, base at the origin, metres, one material, no
textures, attributes POSITION, NORMAL, COLOR_0 and the float attribute _PART (GLTFLoader reads it
as `_part`).
    trees:      meshes `stump` and `upper`; the origin of `upper` is the break point; _PART 0 trunk
                and branches, 1..14 foliage clumps (far: at most 4 numbers), 15 splintered break
                surface (hidden inside the intact trunk); the mid model has the near model's parts
    rock piles: _PART per boulder (1..n); foot stones and grass tufts carry the part of the
                boulder they belong to
    coast rocks: mesh `<kind>` (rock, bottom 2 m below local 0) plus mesh `foam`, a flat ring at
                local height 0 in its own node; the renderer (Task 8) lifts the `foam` node to
                world y = 0 (controller ruling), whatever the rock's own height
    bushes:     _PART per lump; everything else: _PART 1 (rubble 1..9)
    hut_fisher: _PART per piece that breaks on its own (HUT_PARTS): 0 footing and floor, 1/2 the
                front wall left and right of the door, 3/4 the back wall halves, 5/6 the gable
                ends, 7 the door, 8 the window and its shutter, 9..12 the roof quarters, 13 the
                ridge beam and purlins, 14 the loose planks, 15 the crate and the rope coil
    hut_woodcutter: _PART per piece (WOODCUTTER_PARTS): 0 footing and floor, 1..4 the log walls,
                5 the door, 6 the window, 7/8 the roof sides, 9 the ridge, 10 the lean-to, 11 the
                woodpile, 12 the chopping block and axe, 13 cut logs, 14 stumps, 15 the gables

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

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rocks  # noqa: E402  (rock kinds: built and exported by rocks.py)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
OUT_DIR = os.path.join(ROOT, "assets", "models")
SHOT_DIR = os.path.join(ROOT, "shots", "props")
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
RENDER = "--no-render" not in ARGS
if "--only" in ARGS and (ARGS.index("--only") + 1 >= len(ARGS) or ARGS[ARGS.index("--only") + 1].startswith("--")):
    raise SystemExit("props.py: --only needs a kind list, e.g. --only hut_fisher or --only hut_fisher,hut_woodcutter")
ONLY = ARGS[ARGS.index("--only") + 1].split(",") if "--only" in ARGS else None  # e.g. --only hut_fisher

TAU = math.tau
UP = Vector((0.0, 0.0, 1.0))

# Mid models (trees only, mobile-geometry task): the near tree with every clump's underside ring
# left out (the rim closes straight to the clump's bottom point), about 70 % of the near
# triangles. Apex, top plate and rim come from the clump's random numbers before the underside
# does, so they are the near model's own vertices; trunk, branches, core, parts, scale and break
# point are the near model's. From the game camera (50 degrees down) the underside is mostly
# hidden by the rim: on a phone at 130-300 m the mid wood measured the near wood's mean
# lightness within 0.5 % and read the same in 2x crops (report). Triangle limit: MID_LIMIT.
MID_KINDS = ["pine_tall_a", "pine_tall_b", "pine_tall_c", "pine_dense_a", "pine_dense_b", "pine_dense_c"]  # = props_layout.js PINE_KINDS; other kinds' mid models: desert.py, mids.py
MID_LIMIT = 1800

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
    "hut": (3000, 350),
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
PEBBLE = hexc("#7a6b5a")  # grey-brown, a shade darker than the earth (#a2845a) they lie on
FOAM = hexc("#f2f1ea")

# ---------------------------------------------------------------------------
# Geometry container
# ---------------------------------------------------------------------------


class Geo:
    """Triangles with per-vertex _PART; per face a colour shader, a normal mode and a clump id;
    per corner a uv (three per face, parallel to `f`; (0, 0) unless given) and a uv2 (likewise,
    (-1, -1) unless given). `uv` is in Blender's convention (v up from the image's bottom; the
    glTF exporter writes 1 - v); `uv2` is TEXCOORD_1 as exported (glTF's convention: make_object
    writes 1 - v into Blender's layer, so the file carries the values given here)."""

    def __init__(self):
        self.v = []
        self.part = []
        self.f = []
        self.shader = []
        self.nmode = []
        self.cid = []
        self.uv = []
        self.uv2 = []

    def vert(self, co, part):
        self.v.append(Vector(co))
        self.part.append(float(part))
        return len(self.v) - 1

    def tri(self, a, b, c, shader, nmode="flat", cid=-1, outward=None, centre=None, uv=None, uv2=None):
        """Add a triangle; with `centre` or `outward` it is flipped to face away from it. `uv`,
        `uv2`: the (u, v) of corners a, b, c (they stay with their corners when it is flipped)."""
        ua, ub, uc = uv if uv is not None else ((0.0, 0.0),) * 3
        wa, wb, wc = uv2 if uv2 is not None else ((-1.0, -1.0),) * 3
        if centre is not None or outward is not None:
            n = (self.v[b] - self.v[a]).cross(self.v[c] - self.v[a])
            if centre is not None:
                mid = (self.v[a] + self.v[b] + self.v[c]) / 3.0
                if n.dot(mid - Vector(centre)) < 0.0:
                    b, c, ub, uc, wb, wc = c, b, uc, ub, wc, wb
            elif n.dot(Vector(outward)) < 0.0:
                b, c, ub, uc, wb, wc = c, b, uc, ub, wc, wb
        self.f.append((a, b, c))
        self.uv.extend((tuple(ua), tuple(ub), tuple(uc)))
        self.uv2.extend((tuple(wa), tuple(wb), tuple(wc)))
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
    dst.uv.extend(src.uv)
    dst.uv2.extend(src.uv2)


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
                if nm in ("flat", "plate"):  # "plate": a flat number plate (tanks.py, paint_mask.py)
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
    # tall coastal pines (art/reference-sheets/pine_tall*.jpeg): a long bare dark trunk; crooked
    # branches in the upper part each carry one big, wide, flat pad (a lit faceted top over a
    # ragged, near-black skirt), sometimes with a smaller twin beside it, with sky between the
    # pads. a: full crown, b: sparse and high, c: young and thin.
    "pine_tall_a": dict(family="tall", seed=1101, height=17.0, lean=3.0, curve=0.35, crown_from=0.5,
                        branches=7, reach=2.4, pad_r=1.85, twins=0.55, tint=(1.0, 1.0, 1.0)),
    "pine_tall_b": dict(family="tall", seed=2207, height=18.0, lean=3.5, curve=0.5, crown_from=0.6,
                        branches=5, reach=2.3, pad_r=1.8, twins=0.4, tint=(0.95, 0.99, 1.03)),
    "pine_tall_c": dict(family="tall", seed=3313, height=15.5, lean=1.5, curve=0.3, crown_from=0.5,
                        branches=7, reach=2.1, pad_r=1.5, twins=0.3, tint=(1.05, 1.03, 0.94)),
    # dense conifers (art/reference-sheets/pine_dense.jpeg): a narrow cone with a pointed top,
    # whorls of drooping flat boughs with jagged, pointed edges that overlap like shingles, a dark
    # inside and a short thick trunk showing below the lowest whorl
    "pine_dense_a": dict(family="dense", seed=4421, height=15.0, lean=0.0, curve=0.1, crown_from=0.13,
                         radius=3.9, tiers=11, apex=0.25, tint=(1.0, 1.0, 1.0)),
    "pine_dense_b": dict(family="dense", seed=5527, height=13.0, lean=2.5, curve=0.15, crown_from=0.15,
                         radius=3.5, tiers=10, apex=0.2, tint=(0.93, 0.97, 1.0)),
    "pine_dense_c": dict(family="dense", seed=6637, height=16.5, lean=1.0, curve=0.1, crown_from=0.12,
                         radius=4.2, tiers=11, apex=0.3, tint=(1.04, 1.02, 0.95)),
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
        if up > 0.45:  # top facets: patches of light and shade, as the painted pads and boughs
            f = (0.3 + 0.6 * expo * lerp(0.8, 1.0, t)) * lerp(0.74, 1.06, hash01(c.face, 977))
        elif up > -0.15:  # sides
            f = (0.05 + 0.2 * expo * t) if dark else (0.16 + 0.32 * expo * t)
        else:  # undersides
            f = 0.0 if dark else 0.03 + 0.04 * expo
        f *= lerp(0.3, 1.0, ao ** 1.5) if dark else lerp(0.3, 1.0, ao ** 1.5)
        f = clamp01(f)
        if f < 0.45:
            return lerp3(deep, mid, f / 0.45)
        return lerp3(mid, lit, (f - 0.45) / 0.55)

    return sh


def leader_shader(tint):
    """The dense pine's top spike: steep faces that would fall in the clump shader's dark side
    band; on the sheet the tip is a lit green point, so it takes the mid-to-lit range."""
    lit = mul3(CLUMP_LIT, tint)
    mid = mul3(CLUMP_MID, tint)

    def sh(c):
        return lerp3(mid, lit, clamp01(0.25 + 0.45 * c.ao + 0.2 * max(0.0, c.fn.z)))

    return sh


def core_shader(tint):
    deep = mul3(CLUMP_DEEP, tint)
    mid = mul3(CLUMP_MID, tint)

    def sh(c):
        return lerp3(mul3(deep, 0.7), mid, 0.1 * c.ao)

    return sh


def tree_parts(kind, far, mid=False):
    """Return (stump_geo, upper_geo, break_point, axis). `mid`: the near tree without the clumps'
    underside rings (MID_KINDS)."""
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

    r0 = 0.34 if tall else 0.38  # the sheets' tall trunk is about H/23 across at the foot
    r_top = 0.1 if tall else 0.1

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

    # crown: one layout per tree from its seed alone; near and far mesh the same list
    if tall:
        clumps, limbs = tall_layout(spec, axis)
        for (a, b, r, lift) in limbs:  # the far tree keeps its main limbs (cheap, and they show)
            branch(upper, a, b, r, trunk_shader, mid_lift=lift, sides=3)
        if not far:
            srng = random.Random(spec["seed"] * 10 + 5)  # dead branch stubs on the bare trunk
            for s_ in range(3):
                z = lerp(3.0, spec["crown_from"] * H - 1.0, (s_ + 0.5) / 3) + srng.uniform(-0.4, 0.4)
                a = srng.uniform(0, TAU)
                p0 = axis(z)
                branch(upper, p0, p0 + Vector((math.cos(a), math.sin(a), 0.25)) * srng.uniform(0.35, 0.6), 0.06,
                       trunk_shader)
        nparts = 4 if far else 14
        n = len(clumps)
        for i, cl in enumerate(clumps):
            # ordered by height, so parts are coherent; with fewer pads than numbers, one each
            cl["part"] = 1 + i * min(nparts, n) // n
        if far:
            used = sum(len(g.f) for g in (stump, upper))
            far_detail(clumps, LIMITS[family(kind)][1] - used - 6)
        for i, cl in enumerate(clumps):
            if cl.get("far_n", 1) == 0:
                continue
            # the far mesh is sparser, so its ray-cast AO comes out lighter: full AO weight and a
            # slightly lower gain keep its value on the near model's (checked by render)
            sh = clump_shader(spec["tint"], cl["expo"], 1.0, 0.97 if far else 1.0)
            clump_mesh(upper, cl, cl["part"], i, sh, far, mid)
    else:
        boughs, tiers, core = dense_layout(spec, axis)
        nparts = 4 if far else 14
        if far:
            for i, t in enumerate(tiers):
                t["part"] = 1 + i * nparts // len(tiers)
                # solid skirts catch more light than the near model's overlapping boughs: a lower
                # gain keeps the far value on the near one (checked by render)
                sh = clump_shader(spec["tint"], t["expo"], 1.0, 0.86, dark=True)
                tier_skirt(upper, t, t["part"], i, sh)
        else:
            n = len(boughs)
            for i, bo in enumerate(boughs):
                bo["part"] = 1 + i * nparts // n  # ordered by height
                sh = clump_shader(spec["tint"], bo["expo"], 1.0, 1.0, dark=True)
                if bo.get("leader"):
                    leader_mesh(upper, bo, bo["part"], i, leader_shader(spec["tint"]))
                else:
                    bough_mesh(upper, bo, bo["part"], i, sh, mid)
            # a cheap dark core inside the boughs, so the crown never shows sky through its middle;
            # hulled in three overlapping bands (a damaged tree loses its core band by band)
            csh = core_shader(spec["tint"])
            for b in range(3):
                pts = core[b] + core[b + 1]
                zm = sum(p.z for p in pts) / len(pts)
                part = min(boughs, key=lambda bo: (abs(bo["c"].z - zm), bo["seed"]))["part"]
                add_hull(upper, pts, part, csh, "crown", n + b)

    # exact height: the near tree is scaled about its foot so its top is at `height`; the far
    # tree reuses that scale (shared trunk) and only its crown is stretched to the height
    if far or mid:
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
    if mid:
        pass  # the near tree's own scale and crown: its shared vertices stay where they are
    elif not far:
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


def clump_mesh(geo, cl, part, cid, shader, far, mid=False):
    """One chunky faceted clump with a flattened top: a ragged rim of teeth and notches, a raised
    inner ring and a low apex (so the top reads as a flat, faceted plate), and a shallow underside.
    Near: 6n triangles. Mid: the near clump without the underside ring, the rim closed straight to
    the bottom point, 4n triangles (the same apex, top and rim vertices: the underside's random
    numbers come last). Far: a rim of `far_n` points with a top and a bottom fan, 2 far_n
    triangles, from the same centre, size and tilt."""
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
    # an irregular cushion outline: two or three broad lobes (low-frequency waves round the rim)
    # with small teeth on them, so a pad seen from above reads as a ragged lump, not a star
    ph1, ph2 = rng.uniform(0, TAU), rng.uniform(0, TAU)
    # teeth at irregular places (never two side by side), so the rim is ragged without a regular
    # star of creases when seen from above
    rr, teeth = [], []
    for k in range(n):
        th = TAU * k / n
        lobe = 1.0 + 0.16 * math.sin(2 * th + ph1) + 0.1 * math.sin(3 * th + ph2)
        tooth = (not teeth or not teeth[-1]) and rng.random() < 0.55
        teeth.append(tooth)
        rr.append(R * lobe * (rng.uniform(1.04, 1.18) if tooth else rng.uniform(0.84, 0.96)))
    if teeth[0] and teeth[-1]:
        teeth[-1] = False
    hang = [rng.uniform(0.15, 0.4) for _ in range(n)]
    stretch = rng.uniform(1.0, 1.15)  # a little wider along the tangent than outwards

    def ring(f, zlo, zhi, jit=0.0):
        pts = []
        for k in range(n):
            a = ang[k] + jit * rng.uniform(-1, 1)
            r = rr[k] * f * rng.uniform(0.9, 1.1)
            pts.append(geo.vert(P(math.cos(a) * r, math.sin(a) * r * stretch, T * rng.uniform(zlo, zhi)), part))
        return pts

    # a near-flat, faceted top: the inner ring almost at the apex height and the apex off centre,
    # so the top reads as a plate of uneven facets, not a parasol of creases
    apex = geo.vert(P(R * rng.uniform(-0.25, 0.25), R * rng.uniform(-0.25, 0.25),
                      T * rng.uniform(0.5, 0.56) * cl.get("peak", 1.0)), part)
    top = ring(0.62, 0.38, 0.54, 0.3)
    rim = ring(1.0, -0.14, 0.06)
    for k in range(n):  # the teeth hang: a ragged skirt of points round the pad
        if teeth[k]:
            geo.v[rim[k]] = geo.v[rim[k]] - M @ Vector((0.0, 0.0, T * hang[k]))
    if mid:
        bot = geo.vert(P(0, 0, -T * 0.55), part)
        for k in range(n):
            k2 = (k + 1) % n
            geo.tri(apex, top[k], top[k2], shader, "crown", cid, centre=c)
            geo.tri(top[k], rim[k], rim[k2], shader, "crown", cid, centre=c)
            geo.tri(top[k], rim[k2], top[k2], shader, "crown", cid, centre=c)
            geo.tri(rim[k], bot, rim[k2], shader, "crown", cid, centre=c)
        return 4 * n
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
    """Boughs of a dense conifer (art/reference-sheets/pine_dense.jpeg): a narrow cone, widest a
    little above the lowest whorl, ending in a pointed top. `tiers` whorls up the crown; each whorl
    has drooping flat boughs (fewer and shorter going up), turned against the whorl below and
    jittered in angle, length, height and droop, so the boughs overlap like shingles and nothing
    reads as a stack of cones. The top is a leader spike. Returns (boughs ordered by height, the
    far model's whorls, core rings)."""
    H = spec["height"]
    rng = random.Random(spec["seed"] * 10 + 3)
    seed = spec["seed"]
    z0 = spec["crown_from"] * H
    z1 = H * 0.91  # the top whorl; a short leader reaches the height
    Rmax = spec["radius"]
    nt = spec["tiers"]
    aa = rng.uniform(0, TAU)
    lean = Vector((math.cos(aa), math.sin(aa), 0.0)) * spec["apex"]

    def zat(u):
        return lerp(z0, z1, u)

    def centre(u):
        return axis(zat(u)) + lean * u ** 1.5

    def cone_r(u):
        return Rmax * (1.0 - 0.7 * u ** 1.8) * min(1.0, 0.86 + u * 1.2)  # full almost to the top

    boughs, tiers = [], []
    rot = rng.uniform(0, TAU)
    for i in range(nt):
        u = (i + rng.uniform(-0.1, 0.1)) / (nt - 1) if 0 < i < nt - 1 else i / (nt - 1)
        u = clamp01(u) ** 0.8  # whorls closer together towards the top, as on the sheet
        r = cone_r(u) * rng.uniform(0.9, 1.08)
        nb = max(4, int(round(lerp(6.6, 4.0, u))))
        rot += math.pi / nb + rng.uniform(-0.4, 0.4)
        droop = lerp(0.42, 0.5, u) * rng.uniform(0.85, 1.15)
        expo = lerp(0.6, 1.0, u)
        c = centre(u)
        tiers.append(dict(c=c, r=r, n=min(nb, 7 if u < 0.5 else 5), rot=rot, droop=droop, expo=expo, u=u,
                          top=(axis(H) + lean * 1.1) if i == nt - 1 else centre(min(1.0, u + 1.25 / (nt - 1)))))
        for k in range(nb):
            a = rot + TAU * (k + rng.uniform(-0.22, 0.22)) / nb
            L = max(0.85, r * rng.uniform(0.85, 1.05))
            W = min(L * rng.uniform(1.05, 1.25), max(1.2, TAU * r / nb * 2.3))
            dz = rng.uniform(-0.18, 0.18) * (z1 - z0) / nt
            base = c + Vector((math.cos(a), math.sin(a), 0.0)) * min(0.25, 0.1 * L) + Vector((0, 0, dz + 0.1 * L))
            boughs.append(dict(c=base, out=a, L=L, W=W, T=0.15 * L, droop=droop * rng.uniform(0.85, 1.15),
                               rise=lerp(0.08, 0.2, u) * rng.uniform(0.7, 1.2),
                               expo=clamp01(expo * rng.uniform(0.85, 1.1)), u=u, seed=seed * 1000 + len(boughs)))
    # the leader: a narrow faceted spike from inside the top whorl to the full height
    top = centre(1.0)
    boughs.append(dict(c=top - Vector((0, 0, 0.2)), tip=axis(H) + lean * 1.1, r=0.6, leader=True, out=aa, L=0.0,
                       expo=1.0, u=1.0, seed=seed * 1000 + len(boughs)))
    boughs.sort(key=lambda bo: (bo["c"].z, bo["seed"]))
    # core: coarse rings well inside the cone (four heights: three overlapping bands)
    core = []
    for j, u in enumerate((0.0, 0.3, 0.6, 0.85)):
        ring = []
        for q in range(6):
            a = TAU * (q + 0.5 * j) / 6
            ring.append(centre(u) + Vector((math.cos(a), math.sin(a), 0.0)) * cone_r(u) * (0.5 if u < 0.8 else 0.4)
                        - Vector((0, 0, 0.35 * cone_r(u) * 0.5)))
        core.append(ring)
    return boughs, tiers, core


def bough_mesh(geo, bo, part, cid, shader, mid=False):
    """One drooping flat bough with a jagged outline: along each side three sharp teeth (pushed
    outwards and hanging a little) between notches, ending in a pointed tip. The top is a fan from
    a raised spine of three points (lit facets), the underside a fan to a lowered spine (dark).
    Near: 36 triangles. Mid: the same outline as a flat plate (a strip on top, one below), 26 (the
    outline is the near model's: the spines are drawn after it and take no random numbers)."""
    rng = random.Random(bo["seed"])
    a = bo["out"]
    out = Vector((math.cos(a), math.sin(a), 0.0))
    side = UP.cross(out)
    base, L, W, T = bo["c"], bo["L"], bo["W"], bo["T"]
    droop, rise = bo["droop"], bo["rise"]
    curl = rng.uniform(-0.12, 0.12)  # a little sideways sweep

    def P(x, y, dz=0.0):
        u = x / L
        z = rise * x - droop * L * u ** 1.7
        return base + out * x + side * (y + curl * L * u * u) + Vector((0.0, 0.0, z + dz))

    # (x along the bough, half width) as fractions of L and W/2, and whether it is a tooth
    prof = [(0.0, 0.3, False), (0.2, 0.62, False), (0.36, 0.95, True), (0.48, 0.62, False), (0.64, 1.0, True),
            (0.76, 0.56, False), (0.9, 0.78, True)]
    sides = []
    for sgn in (-1.0, 1.0):
        pts, xs = [], []
        for s, (xf, wf, tooth) in enumerate(prof):
            xj = xf + (rng.uniform(-0.03, 0.03) if s else 0.0) + (rng.uniform(0.05, 0.11) if tooth else 0.0)
            w = wf * rng.uniform(0.85, 1.18) * W * 0.5
            pts.append(geo.vert(P(xj * L, sgn * w, -0.35 * T if tooth else 0.0), part))
            xs.append(xj)
        sides.append((pts, xs))
    tip = geo.vert(P(L * rng.uniform(1.0, 1.08), W * rng.uniform(-0.08, 0.08), -0.2 * T), part)
    (lp, lx), (rp, rx) = sides
    upv = Vector((0.0, 0.0, 1.0))
    dnv = Vector((0.0, 0.0, -1.0))
    if mid:
        for s in range(len(prof) - 1):
            geo.tri(lp[s], lp[s + 1], rp[s + 1], shader, "crown", cid, outward=upv)
            geo.tri(lp[s], rp[s + 1], rp[s], shader, "crown", cid, outward=upv)
        geo.tri(lp[-1], tip, rp[-1], shader, "crown", cid, outward=upv)
        # below: a fan from the outline to one lowered point (a plate with both sides on the same
        # corners would be merged into one side on export)
        low = geo.vert(P(0.45 * L, 0.0, -0.8 * T * 0.64), part)
        for pts in (lp, rp):
            for s in range(len(pts) - 1):
                geo.tri(pts[s], pts[s + 1], low, shader, "crown", cid, outward=dnv)
            geo.tri(pts[-1], tip, low, shader, "crown", cid, outward=dnv)
        return 27
    sx = (0.1, 0.45, 0.78)

    def which(x):
        return 0 if x < 0.3 else 1 if x < 0.62 else 2

    for dz, nrm in ((T, upv), (-0.8 * T, dnv)):
        sp = [geo.vert(P(f * L, 0.0, dz * (1.0 - 0.8 * f)), part) for f in sx]
        for pts, xs in ((lp, lx), (rp, rx)):
            for s in range(len(pts) - 1):
                j0, j1 = which(xs[s]), which(xs[s + 1])
                geo.tri(pts[s], pts[s + 1], sp[j1], shader, "crown", cid, outward=nrm)
                if j0 != j1:
                    geo.tri(pts[s], sp[j1], sp[j0], shader, "crown", cid, outward=nrm)
        geo.tri(lp[-1], tip, sp[2], shader, "crown", cid, outward=nrm)
        geo.tri(sp[2], tip, rp[-1], shader, "crown", cid, outward=nrm)
    return 36


def leader_mesh(geo, bo, part, cid, shader):
    """The dense pine's pointed top: a five-sided faceted spike with a small skirt of teeth."""
    rng = random.Random(bo["seed"])
    c, tip, r = bo["c"], bo["tip"], bo["r"]
    n = 5
    rot = rng.uniform(0, TAU)
    ring = []
    for k in range(n):
        a = rot + TAU * k / n
        rr = r * rng.uniform(0.85, 1.15)
        ring.append(geo.vert(c + Vector((math.cos(a) * rr, math.sin(a) * rr, rng.uniform(-0.1, 0.1))), part))
    t = geo.vert(tip, part)
    b = geo.vert(c - Vector((0, 0, 0.4)), part)
    mid = (c + tip) / 2
    for k in range(n):
        geo.tri(ring[k], ring[(k + 1) % n], t, shader, "crown", cid, centre=mid)
        geo.tri(ring[k], b, ring[(k + 1) % n], shader, "crown", cid, centre=mid)
    return 2 * n


def tier_skirt(geo, t, part, cid, shader):
    """The far model of one whorl: a star-shaped skirt from a point on the axis above down to a
    rim of alternating bough tips and notches, closed below by a shallow fan (4 n triangles)."""
    n, r, c = t["n"], t["r"], t["c"]
    rim = []
    for k in range(2 * n):
        a = t["rot"] + math.pi * k / n
        tipk = k % 2 == 0
        rr = r * (1.0 if tipk else 0.62)
        dz = -t["droop"] * rr * (1.0 if tipk else 0.8)
        rim.append(geo.vert(c + Vector((math.cos(a) * rr, math.sin(a) * rr, dz)), part))
    top = geo.vert(t["top"], part)
    bot = geo.vert(c - Vector((0, 0, 0.15 * r)), part)
    for k in range(2 * n):
        k2 = (k + 1) % (2 * n)
        geo.tri(top, rim[k], rim[k2], shader, "crown", cid, outward=UP)
        geo.tri(bot, rim[k2], rim[k], shader, "crown", cid, outward=-UP)
    return 4 * n


def tall_layout(spec, axis):
    """Pads of a tall coastal pine (art/reference-sheets/pine_tall*.jpeg).

    `branches` crooked limbs leave the upper trunk at irregular heights, alternating round the
    trunk (golden angle with jitter), and rise outwards; each ends under one big wide flat pad,
    with now and then (`twins`) a smaller pad beside it that makes the lobe compound. A pad crowns
    the leader. Pads get smaller and limbs shorter going up. Returns (pads ordered by height,
    limbs as (start, end, radius, mid lift))."""
    H = spec["height"]
    rng = random.Random(spec["seed"] * 10 + 3)
    seed = spec["seed"]
    z_lo = spec["crown_from"] * H
    z_hi = H * 0.77  # the leader's pad crowns the tree; the limb pads stay below it
    nb = spec["branches"]
    a0 = rng.uniform(0, TAU)
    Rp = spec["pad_r"]
    clumps, limbs = [], []

    def add(c, R, out, tilt, expo, n):
        clumps.append(dict(c=c, R=R, T=R * rng.uniform(0.78, 0.9), out=out, tilt=tilt, roll=rng.uniform(-0.12, 0.12),
                           n=n, seed=seed * 1000 + len(clumps), expo=expo))

    for b in range(nb):
        u = b / (nb - 1)
        z = lerp(z_lo, z_hi, u) + rng.uniform(-0.45, 0.45)
        a = a0 + b * 2.4 + rng.uniform(-0.45, 0.45)
        out = Vector((math.cos(a), math.sin(a), 0.0))
        L = spec["reach"] * lerp(1.0, 0.4, u) * rng.uniform(0.85, 1.15)  # the top stays near the trunk
        rise = L * rng.uniform(0.55, 0.95)
        start = axis(z)
        end = start + out * L + Vector((0, 0, rise))
        R = Rp * lerp(1.0, 0.72, u) * rng.uniform(0.88, 1.12)
        limbs.append((start, end - Vector((0, 0, 0.15 * R)), 0.14 * lerp(1.0, 0.7, u), rng.uniform(-0.1, 0.25) * L))
        expo = lerp(0.8, 1.0, u)
        # the pad sits on the limb's end, shifted a little further out (its inner edge near the trunk)
        add(end + out * R * 0.25 + Vector((0, 0, 0.1 * R)), R, a, rng.uniform(0.0, 0.1), expo, 24 if R > 1.4 else 20)
        if rng.random() < spec["twins"]:
            sd = 1 if rng.random() < 0.5 else -1
            a2 = a + sd * rng.uniform(0.6, 1.1)
            R2 = R * rng.uniform(0.55, 0.72)
            off = Vector((math.cos(a2), math.sin(a2), 0.0)) * R * rng.uniform(0.75, 0.95)
            add(end + off + Vector((0, 0, rng.uniform(-0.5, 0.35) * R)), R2, a2, rng.uniform(0.0, 0.12),
                expo * rng.uniform(0.9, 1.0), 16)
    # the leader's pad, a little off the axis
    a = a0 + rng.uniform(0, TAU)
    out = Vector((math.cos(a), math.sin(a), 0.0))
    add(axis(H * 0.93) + out * Rp * 0.2, Rp * 0.72, a, 0.05, 1.0, 20)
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
            f *= lerp(0.3, 1.05, smooth(clo.z, chi.z, c.p.z))  # dark lower half, as on the sheet
        if c.fn.z < -0.25:
            f *= 0.35  # undersides near black: the bush sits on its own shade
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
    # core: a dome with a flat, slightly flared foot below ground level (no rounded bottom that
    # would read as hovering); the game sinks the bush 15-25 % of its height (grounding.js)
    core = []
    crng = random.Random(spec["seed"] + 1)
    for p in fib_sphere(14 if far else 16, crng, 0.2):
        z = p.z * 0.5 + 0.5
        if p.z < -0.1:
            core.append(Vector((p.x * R * 0.95, p.y * R * 0.9, -0.15)))
        else:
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
            q = (c + t1 * (p.x * lr * rng.uniform(0.85, 1.1)) + t2 * (p.y * lr * rng.uniform(0.85, 1.1))
                 + nrm * (p.z * lr * 0.5))
            pts.append(Vector((q.x, q.y, max(-0.15, q.z))))  # the lowest clumps rest flat on the ground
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


# Rock piles, coast rocks, boulders and stones are built by rocks.py (CC0 scans, stylised);
# boulder_points and rock_shader above stay for the rubble.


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
        s = rng.uniform(0.045, 0.12)
        c = Vector((math.cos(a) * rr, math.sin(a) * rr, s * 0.25))
        pts = [c + Vector((p.x * s * rng.uniform(0.9, 1.3), p.y * s, p.z * s * 0.6)) for p in fib_sphere(6, rng, 0.5)]
        pts = [Vector((p.x, p.y, max(-0.02, p.z))) for p in pts]
        tone = rng.uniform(0.8, 1.15)
        base = mul3(PEBBLE, tone)

        def sh(c, base=base):
            return mul3(lerp3(mul3(base, 0.85), mul3(base, 1.3), smooth(0.1, 0.9, c.fn.z)), lerp(0.8, 1.0, c.ao))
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
# The fisherman's hut (the owner's sheet art/reference-sheets/hut_fisher.jpeg)
# ---------------------------------------------------------------------------
#
# An old, weathered, half-broken plank hut for the bay's shore: 6 x 4.4 m on a low footing
# of rough stones, vertical planks on the long walls, horizontal planks on the gable ends, a
# sagging roof of dark boards with holes, a crooked door hanging open, a window with one
# broken shutter, loose planks leaning on the wall and lying in a heap, a rope coil and a
# crate. Front (door) along Blender -Y, glTF +Z (local +z, as the cliff and massif kinds);
# base at the origin, the footing reaches 0.3 m below it (sunk into uneven ground).
# Built for breaking: every wall half, roof quarter, the door, the window, the frame, the
# loose planks and the clutter carry their own _PART (see HUT_PARTS).

HUT_W, HUT_D = 6.0, 4.4  # outer wall size along x and y
HUT_FLOOR = 0.3  # top of the footing, where the planks start
HUT_EAVE = 2.75  # wall top
HUT_RIDGE = 4.3  # ridge at the gables; it sags HUT_SAG in the middle
HUT_SAG = 0.28
HUT_OVER = 0.35  # roof overhang at the eaves and gables
WOOD_LIGHT = hexc("#8a7d68")
WOOD_DARK = hexc("#6e6252")
WOOD_GREY = hexc("#878278")
ROOF_DARK = hexc("#4a4239")
ROOF_MID = hexc("#5e5447")
HUT_STONE = hexc("#8e8a80")
ROPE = hexc("#9c8862")
HUT_PARTS = {"footing": 0, "front_l": 1, "front_r": 2, "back_l": 3, "back_r": 4, "gable_w": 5, "gable_e": 6,
             "door": 7, "window": 8, "roof_fl": 9, "roof_fr": 10, "roof_bl": 11, "roof_br": 12, "frame": 13,
             "planks": 14, "clutter": 15}


def hut_ridge_z(x):
    """Ridge height at x: it sags towards the middle (rotten purlins)."""
    u = clamp01(abs(x) / (HUT_W / 2 + HUT_OVER))
    return HUT_RIDGE - HUT_SAG * (1.0 - u * u)


def hut_eave_z(x):
    u = clamp01(abs(x) / (HUT_W / 2 + HUT_OVER))
    return HUT_EAVE - 0.1 * (1.0 - u * u)


def wood_shader(tone, roof=False):
    """Weathered wood, direction-free: darker low down (damp), in occlusion and inside."""

    def sh(c):
        # Open faces (a wall sees about half the sky, the ground takes the rest) stay near
        # their tone; inside the hut, under the eaves and between planks it goes dark.
        f = lerp(0.3, 1.05, smooth(0.06, 0.5, c.ao))
        if not roof:
            f *= lerp(0.78, 1.0, smooth(HUT_FLOOR, HUT_FLOOR + 0.9, c.p.z))
        if c.fn.z < -0.5:
            f *= 0.75  # undersides
        return mul3(tone, f)

    return sh


def stone_shader(tone):
    def sh(c):
        return mul3(tone, lerp(0.45, 1.0, c.ao) * lerp(0.85, 1.05, smooth(-0.6, 0.6, c.fn.z)))

    return sh


def plank_tone(rng, roof=False):
    if roof:
        t = lerp3(ROOF_DARK, ROOF_MID, rng.random())
        return mul3(t, rng.uniform(0.92, 1.12) if rng.random() < 0.85 else rng.uniform(1.15, 1.3))
    t = lerp3(WOOD_DARK, WOOD_LIGHT, rng.random())
    if rng.random() < 0.3:
        t = lerp3(t, WOOD_GREY, rng.uniform(0.3, 0.7))  # silvered by the weather
    return mul3(t, rng.uniform(0.94, 1.06))


def add_box(geo, corners, part, shader, nmode="flat"):
    """A hexahedron from 8 corners (bottom 4 then top 4, each counter-clockwise): 12 tris."""
    ctr = sum(corners, Vector((0, 0, 0))) / 8.0
    for quad in ((0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        # Own corners per face: the ambient occlusion is then cast along the face's normal,
        # not along a corner normal that leans into the neighbouring plank. Each triangle
        # faces away from the box along the line from its centre to the quad's centre (a
        # twisted quad's triangle centroids can lie on the wrong side of a thin box's centre).
        out = sum((corners[k] for k in quad), Vector((0, 0, 0))) / 4.0 - ctr
        a, b, c, d = (geo.vert(corners[k], part) for k in quad)
        geo.tri(a, b, c, shader, nmode, outward=out)
        geo.tri(a, c, d, shader, nmode, outward=out)
    return 12


def box_at(geo, centre, size, part, shader, rot=None):
    """An axis box of `size` around `centre`, turned by the Matrix `rot` about its centre."""
    hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
    pts = [Vector((sx * hx, sy * hy, sz * hz)) for sz in (-1, 1) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    m = rot if rot is not None else Matrix.Identity(3)
    return add_box(geo, [Vector(centre) + m @ p for p in pts], part, shader)


def board(geo, a, b, width, thick, up, part, shader):
    """A plank from point a to point b (centre line), `width` across, `thick` along `up`."""
    a, b = Vector(a), Vector(b)
    t = (b - a).normalized()
    n = Vector(up).normalized()
    s = t.cross(n).normalized() * (width / 2)
    n = s.cross(t).normalized() * (thick / 2)
    pts = [a - s - n, b - s - n, b + s - n, a + s - n, a - s + n, b - s + n, b + s + n, a + s + n]
    return add_box(geo, pts, part, shader)


def hut_planks_long(geo, rng, y, side, door, window):
    """A long wall of vertical planks at y (front -Y or back +Y), with a door gap and a
    window opening (x ranges, or None), a few planks missing or broken short."""
    x = -HUT_W / 2 + 0.08
    out = -1.0 if y < 0 else 1.0
    while x < HUT_W / 2 - 0.08:
        w = rng.uniform(0.24, 0.32)
        cx = x + w / 2
        x += w + rng.uniform(0.0, 0.03)
        if door and door[0] - 0.02 < cx < door[1] + 0.02:
            continue
        part = HUT_PARTS[side + ("_l" if cx < 0 else "_r")]
        if not door and rng.random() < 0.06:
            continue  # a missing plank
        top = hut_eave_z(cx) + rng.uniform(-0.05, 0.04)
        if rng.random() < 0.07:
            top -= rng.uniform(0.4, 1.0)  # broken off
        lean = rng.uniform(-0.02, 0.02)
        yy = y + out * rng.uniform(0.0, 0.025)
        sh = wood_shader(plank_tone(rng))
        spans = [(HUT_FLOOR - 0.02, top)]
        if window and window[0] - 0.1 < cx < window[1] + 0.1:
            spans = [(HUT_FLOOR - 0.02, window[2]), (window[3], top)]
        for z0, z1 in spans:
            board(geo, (cx, yy, z0), (cx + lean * (z1 - z0), yy, z1), w - 0.02, 0.06, (0, out, 0), part, sh)


def hut_planks_gable(geo, rng, x, side):
    """A gable end of horizontal planks at x, up into the roof's triangle; one missing."""
    out = -1.0 if x < 0 else 1.0
    z = HUT_FLOOR
    skip = rng.randint(4, 8)
    k = 0
    while True:
        hgt = rng.uniform(0.24, 0.3)
        zc = z + hgt / 2
        z += hgt + rng.uniform(0.0, 0.02)
        ridge = hut_ridge_z(x)
        if zc > ridge - 0.25:
            break
        half = HUT_D / 2 - 0.05
        if zc > HUT_EAVE:  # inside the roof triangle
            half = (HUT_D / 2 + HUT_OVER) * (ridge - zc) / (ridge - HUT_EAVE) - HUT_OVER - 0.1
            if half < 0.2:
                break
        k += 1
        if k == skip:
            continue  # a missing plank: a dark slit into the hut
        y0, y1 = -half + rng.uniform(0.0, 0.06), half - rng.uniform(0.0, 0.06)
        if rng.random() < 0.1:
            y1 -= rng.uniform(0.6, 1.4)  # broken short
        xx = x + out * rng.uniform(0.0, 0.025)
        board(geo, (xx, y0, zc), (xx, y1, zc + rng.uniform(-0.03, 0.03)), hgt - 0.02, 0.06, (out, 0, 0),
              HUT_PARTS[side], wood_shader(plank_tone(rng)))


def hut_roof(geo, rng, front):
    """One roof side of boards running down from the ridge to the eave. Two holes where
    the boards have rotted through: there a board stops above the hole and starts again
    below it, or is gone; here and there a board is shorter or shifted."""
    sy = -1.0 if front else 1.0
    x = -HUT_W / 2 - HUT_OVER
    holes = [(rng.uniform(-2.3, -0.9), rng.uniform(0.35, 0.6), rng.uniform(0.25, 0.4), rng.uniform(0.55, 0.75)),
             (rng.uniform(0.7, 2.3), rng.uniform(0.25, 0.45), rng.uniform(0.45, 0.6), rng.uniform(0.7, 0.9))]
    while x < HUT_W / 2 + HUT_OVER - 0.1:
        w = rng.uniform(0.27, 0.34)
        cx = x + w / 2
        x += w + rng.uniform(0.0, 0.02)
        part = HUT_PARTS["roof_" + ("f" if front else "b") + ("l" if cx < 0 else "r")]
        top = Vector((cx, sy * 0.05, hut_ridge_z(cx) + 0.06))
        bot = Vector((cx, sy * (HUT_D / 2 + HUT_OVER), hut_eave_z(cx) - 0.18))
        spans = [(0.0, 1.0)]
        for hx, hw, t0, t1 in holes:
            if abs(cx - hx) < hw:
                edge = 1.0 - abs(cx - hx) / hw  # the hole is longest in its middle
                a, b = t0 + (1 - edge) * 0.12 + rng.uniform(-0.04, 0.04), t1 - (1 - edge) * 0.12 + rng.uniform(-0.04, 0.04)
                spans = [(0.0, a), (b, 1.0)] if rng.random() < 0.85 else [(0.0, a * rng.uniform(0.3, 0.8))]
        if spans == [(0.0, 1.0)] and rng.random() < 0.07:
            spans = [(0.0, rng.uniform(0.6, 0.9))]
        sh = wood_shader(plank_tone(rng, True), True)
        for t0, t1 in spans:
            if t1 - t0 < 0.08:
                continue
            a, b = top + (bot - top) * t0, top + (bot - top) * t1
            dz = rng.uniform(-0.03, 0.04)
            board(geo, a, b + Vector((rng.uniform(-0.04, 0.04), 0, dz)), w - 0.015, 0.05,
                  (0, sy * (HUT_EAVE - HUT_RIDGE), HUT_D / 2), part, sh)


def hut_stones(geo, rng, n_side):
    """The footing: rough stones along the walls, sunk below the origin."""
    for wall in range(4):
        horiz = wall < 2
        length = HUT_W if horiz else HUT_D
        n = n_side if horiz else max(3, int(n_side * HUT_D / HUT_W))
        for i in range(n):
            t = -length / 2 + (i + rng.uniform(0.3, 0.7)) * length / n
            r = rng.uniform(0.2, 0.3)
            if horiz:
                c = Vector((t, (-1 if wall == 0 else 1) * (HUT_D / 2 - 0.05), 0.0))
            else:
                c = Vector(((-1 if wall == 2 else 1) * (HUT_W / 2 - 0.05), t, 0.0))
            ax = (length / n * 0.62, r * 1.1, rng.uniform(0.3, 0.42)) if horiz else (r * 1.1, length / n * 0.62, rng.uniform(0.3, 0.42))
            pts = [Vector((c.x + p.x * ax[0], c.y + p.y * ax[1], -0.3 + (p.z * 0.5 + 0.5) * (ax[2] + 0.3)))
                   for p in fib_sphere(8, rng, 0.35)]
            add_hull(geo, pts, HUT_PARTS["footing"], stone_shader(mul3(HUT_STONE, rng.uniform(0.85, 1.1))), "soft")


def hut_rope(geo, centre, rings, part):
    """A rope coil: flat stacked rings."""
    sh = wood_shader(ROPE, True)
    for k, (r, z) in enumerate(rings):
        seg, tube, side = 10, 0.055, 4
        ids = []
        for i in range(seg):
            a = TAU * i / seg + k * 0.3
            ring = []
            for j in range(side):
                b = TAU * j / side
                rr = r + tube * math.cos(b)
                ring.append(geo.vert(Vector((centre[0] + rr * math.cos(a), centre[1] + rr * math.sin(a),
                                             centre[2] + z + tube * math.sin(b))), part))
            ids.append(ring)
        ctr_ring = Vector((centre[0], centre[1], centre[2] + z))
        for i in range(seg):
            for j in range(side):
                a0, a1 = ids[i][j], ids[(i + 1) % seg][j]
                b0, b1 = ids[i][(j + 1) % side], ids[(i + 1) % seg][(j + 1) % side]
                # outward from the tube's own centre line
                a_ = TAU * (i + 0.5) / seg + k * 0.3
                tc = ctr_ring + Vector((r * math.cos(a_), r * math.sin(a_), 0))
                geo.tri(a0, a1, b1, sh, "soft", centre=tc)
                geo.tri(a0, b1, b0, sh, "soft", centre=tc)


def build_hut(kind, far):
    rng = random.Random(4711)
    geo = Geo()
    P = HUT_PARTS
    door = (-1.75, -0.75)  # x range of the door opening
    window = (0.75, 1.55, 1.35, 2.1)  # x0, x1, z0, z1
    crate_at = Vector((HUT_W / 2 + 0.75, -HUT_D / 2 + 0.6, 0.0))
    if far:
        frng = random.Random(4712)
        wood = wood_shader(lerp3(WOOD_DARK, WOOD_LIGHT, 0.5))
        dark = wood_shader(mul3(WOOD_DARK, 0.45))
        roof = wood_shader(lerp3(ROOF_DARK, ROOF_MID, 0.5), True)
        t = 0.08
        zc, zh = (HUT_FLOOR + HUT_EAVE) / 2, HUT_EAVE - HUT_FLOOR
        box_at(geo, (0, HUT_D / 2 - t / 2, zc), (HUT_W, t, zh), P["back_l"], wood)
        for xs in (-1, 1):
            box_at(geo, (xs * (HUT_W / 2 - t / 2), 0, zc), (t, HUT_D, zh), P["gable_w" if xs < 0 else "gable_e"], wood)
            # the gable triangle
            x0 = xs * (HUT_W / 2 - t / 2)
            tri = [Vector((x0, -HUT_D / 2, HUT_EAVE)), Vector((x0, HUT_D / 2, HUT_EAVE)), Vector((x0, 0, HUT_RIDGE - 0.2))]
            ids = [geo.vert(p, P["gable_w" if xs < 0 else "gable_e"]) for p in tri]
            geo.tri(ids[0], ids[1], ids[2], wood, "flat", outward=(xs, 0, 0))
            ids2 = [geo.vert(p - Vector((xs * t, 0, 0)), P["gable_w" if xs < 0 else "gable_e"]) for p in tri]
            geo.tri(ids2[0], ids2[1], ids2[2], dark, "flat", outward=(-xs, 0, 0))
        fy = -HUT_D / 2 + t / 2
        box_at(geo, ((-HUT_W / 2 + door[0]) / 2, fy, zc), (door[0] + HUT_W / 2, t, zh), P["front_l"], wood)
        box_at(geo, ((door[1] + HUT_W / 2) / 2, fy, zc), (HUT_W / 2 - door[1], t, zh), P["front_r"], wood)
        box_at(geo, ((door[0] + door[1]) / 2, fy + 0.1, HUT_FLOOR + 1.0), (door[1] - door[0], 0.04, 2.0), P["frame"], dark)
        box_at(geo, ((window[0] + window[1]) / 2, fy - 0.03, (window[2] + window[3]) / 2),
               (window[1] - window[0], 0.02, window[3] - window[2]), P["window"], dark)
        box_at(geo, (door[0] - 0.05, fy - 0.55, HUT_FLOOR + 0.95), (0.06, 0.95, 1.9), P["door"], wood)
        for sy in (-1, 1):
            a = Vector((0, sy * 0.05, hut_ridge_z(0) + 0.06))
            for xs in (-1, 1):
                x0, x1 = xs * 0.02, xs * (HUT_W / 2 + HUT_OVER)
                pts = [Vector((x0, sy * 0.05, hut_ridge_z(0))), Vector((x1, sy * 0.05, hut_ridge_z(x1))),
                       Vector((x1, sy * (HUT_D / 2 + HUT_OVER), hut_eave_z(x1) - 0.22)),
                       Vector((x0, sy * (HUT_D / 2 + HUT_OVER), hut_eave_z(0) - 0.22))]
                pts = pts + [p + Vector((0, 0, 0.07)) for p in pts]
                add_box(geo, pts, P["roof_" + ("f" if sy < 0 else "b") + ("l" if xs < 0 else "r")], roof)
        box_at(geo, (0, 0, -0.05), (HUT_W + 0.1, HUT_D + 0.1, 0.7), P["footing"], stone_shader(HUT_STONE))
        box_at(geo, crate_at + Vector((0, 0, 0.28)), (0.75, 0.6, 0.56), P["clutter"], wood)
        box_at(geo, (-HUT_W / 2 - 0.9, 0.6, 0.1), (0.9, 2.6, 0.2), P["planks"], wood)
        box_at(geo, (HUT_W / 2 + 0.25, 0.9, 1.1), (0.25, 1.4, 2.2), P["planks"], wood)
        return [(kind, geo)]

    # Footing and a plank floor (seen through the door and the roof's holes).
    hut_stones(geo, rng, 9)
    box_at(geo, (0, 0, HUT_FLOOR - 0.04), (HUT_W - 0.2, HUT_D - 0.2, 0.08), P["footing"], wood_shader(mul3(WOOD_DARK, 0.8)))
    # Corner and door posts.
    for xs in (-1, 1):
        for ys in (-1, 1):
            box_at(geo, (xs * (HUT_W / 2 - 0.02), ys * (HUT_D / 2 - 0.02), (HUT_FLOOR + HUT_EAVE) / 2 + 0.05),
                   (0.16, 0.16, HUT_EAVE - HUT_FLOOR + 0.12), P["front_l" if ys < 0 and xs < 0 else "front_r" if ys < 0 else
                                                              "back_l" if xs < 0 else "back_r"],
                   wood_shader(mul3(WOOD_DARK, 0.9)))
    for dx in door:
        box_at(geo, (dx + (0.05 if dx > door[0] else -0.05), -HUT_D / 2 - 0.04, HUT_FLOOR + 1.06), (0.12, 0.12, 2.12),
               P["front_l"], wood_shader(mul3(WOOD_DARK, 0.85)))
    box_at(geo, ((door[0] + door[1]) / 2, -HUT_D / 2 - 0.05, HUT_FLOOR + 2.16), (door[1] - door[0] + 0.3, 0.1, 0.12),
           P["front_l"], wood_shader(mul3(WOOD_DARK, 0.85)))
    # Walls.
    hut_planks_long(geo, rng, -HUT_D / 2, "front", door, window)
    hut_planks_long(geo, rng, HUT_D / 2, "back", None, None)
    hut_planks_gable(geo, rng, -HUT_W / 2, "gable_w")
    hut_planks_gable(geo, rng, HUT_W / 2, "gable_e")
    # Roof frame: a ridge beam and a purlin each side, sagging with the ridge; then the boards.
    fr = wood_shader(mul3(WOOD_DARK, 0.75))
    xs_ = [-HUT_W / 2 - HUT_OVER + 0.1, -1.2, 1.2, HUT_W / 2 + HUT_OVER - 0.1]
    for k in range(3):
        a, b = xs_[k], xs_[k + 1]
        board(geo, (a, 0, hut_ridge_z(a) - 0.06), (b, 0, hut_ridge_z(b) - 0.06), 0.14, 0.14, (0, 0, 1), P["frame"], fr)
        for sy in (-1, 1):
            f = 0.5
            za, zb = lerp(hut_ridge_z(a), hut_eave_z(a), f) - 0.12, lerp(hut_ridge_z(b), hut_eave_z(b), f) - 0.12
            board(geo, (a, sy * HUT_D / 4, za), (b, sy * HUT_D / 4, zb), 0.12, 0.12, (0, 0, 1), P["frame"], fr)
    hut_roof(geo, rng, True)
    hut_roof(geo, rng, False)
    # The door: four planks on two battens and a brace, hanging open and crooked from its
    # upper hinge (the lower one broken).
    door_geo = Geo()
    dw, dh = door[1] - door[0] - 0.06, 1.98
    for i in range(4):
        x0 = i * dw / 4
        sh = wood_shader(plank_tone(rng))
        board(door_geo, (x0 + dw / 8, 0, 0.02), (x0 + dw / 8, 0, dh - rng.uniform(0.0, 0.12)), dw / 4 - 0.015, 0.05,
              (0, -1, 0), P["door"], sh)
    for zb in (0.3, dh - 0.35):
        board(door_geo, (0.05, 0.045, zb), (dw - 0.05, 0.045, zb), 0.14, 0.04, (0, 1, 0), P["door"], fr)
    board(door_geo, (0.1, 0.045, 0.35), (dw - 0.1, 0.045, dh - 0.4), 0.12, 0.04, (0, 1, 0), P["door"], fr)
    swing = Matrix.Rotation(math.radians(-68.0), 3, "Z") @ Matrix.Rotation(math.radians(7.0), 3, "Y")
    hinge = Vector((door[0], -HUT_D / 2 - 0.05, HUT_FLOOR + 0.04))
    door_geo.transform(lambda p: hinge + swing @ p)
    merge(geo, door_geo)
    # The window: a frame, and one shutter hanging from a single hinge, one board broken.
    wsh = wood_shader(mul3(WOOD_DARK, 0.85))
    wx0, wx1, wz0, wz1 = window
    wy = -HUT_D / 2 - 0.06
    for a, b in (((wx0 - 0.06, wy, wz0), (wx1 + 0.06, wy, wz0)), ((wx0 - 0.06, wy, wz1), (wx1 + 0.06, wy, wz1)),
                 ((wx0, wy, wz0), (wx0, wy, wz1)), ((wx1, wy, wz0), (wx1, wy, wz1))):
        board(geo, a, b, 0.1, 0.06, (0, -1, 0), P["window"], wsh)
    sh_geo = Geo()
    sw = (wx1 - wx0) / 2 + 0.04
    for i in range(3):
        top = (wz1 - wz0) - (rng.uniform(0.25, 0.4) if i == 2 else 0.0)
        board(sh_geo, (i * sw / 3 + sw / 6, 0, 0), (i * sw / 3 + sw / 6, 0, top), sw / 3 - 0.01, 0.04, (0, -1, 0),
              P["window"], wood_shader(plank_tone(rng)))
    board(sh_geo, (0.03, 0.03, 0.15), (sw - 0.03, 0.03, 0.2), 0.1, 0.035, (0, 1, 0), P["window"], wsh)
    hang = Matrix.Rotation(math.radians(-115.0), 3, "Z") @ Matrix.Rotation(math.radians(-24.0), 3, "Y")
    pivot = Vector((wx1 + 0.06, wy - 0.04, wz0 + 0.1))
    sh_geo.transform(lambda p: pivot + hang @ (p - Vector((0, 0, 0.0))))
    merge(geo, sh_geo)
    # Loose planks: three leaning on the east gable, three in a heap by the west gable.
    for i in range(3):
        y0 = 0.3 + i * 0.42 + rng.uniform(-0.08, 0.08)
        foot = Vector((HUT_W / 2 + 0.55 + rng.uniform(0.0, 0.25), y0, 0.0))
        top = Vector((HUT_W / 2 + 0.06, y0 + rng.uniform(-0.25, 0.25), rng.uniform(1.8, 2.4)))
        board(geo, foot, top, rng.uniform(0.24, 0.3), 0.05, (1, 0, 0.3), P["planks"], wood_shader(plank_tone(rng)))
    for i in range(3):
        a = rng.uniform(-0.35, 0.35) + math.pi / 2
        c = Vector((-HUT_W / 2 - 0.9 + rng.uniform(-0.2, 0.2), 0.6 + rng.uniform(-0.3, 0.3), 0.04 + i * 0.055))
        d = Vector((math.cos(a), math.sin(a), 0.0)) * rng.uniform(1.1, 1.4)
        board(geo, c - d, c + d, rng.uniform(0.24, 0.3), 0.05, (0, 0, 1), P["planks"], wood_shader(plank_tone(rng)))
    # Clutter by the front: a crate and a rope coil.
    crate = wood_shader(lerp3(WOOD_DARK, hexc("#7d6a50"), 0.6))
    rot = Matrix.Rotation(0.35, 3, "Z")
    box_at(geo, crate_at + Vector((0, 0, 0.28)), (0.7, 0.55, 0.52), P["clutter"], crate, rot)
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        box_at(geo, crate_at + rot @ Vector((sx * 0.33, sy * 0.26, 0.28)), (0.08, 0.08, 0.56), P["clutter"], fr, rot)
    for z in (0.04, 0.52):
        box_at(geo, crate_at + Vector((0, 0, z)), (0.74, 0.59, 0.07), P["clutter"], fr, rot)
    hut_rope(geo, (door[1] + 0.9, -HUT_D / 2 - 0.75, 0.04), [(0.34, 0.0), (0.27, 0.07), (0.2, 0.1)], P["clutter"])
    return [(kind, geo)]


# ---------------------------------------------------------------------------
# The woodcutter's hut (owner's request, 2 December 2026; no reference sheet yet)
# ---------------------------------------------------------------------------
#
# A small, plain log cabin of the early to mid 20th century for a clearing in the woods,
# in the same weathered wood as the fisherman's hut but unmistakably different: walls of
# round logs laid horizontally, crossing and sticking out at the corners; a low plank roof;
# a plank door and one small window; a lean-to on the east end over a stacked woodpile with
# the cut ends facing out; a chopping block with an axe in it, a few cut logs and two stumps
# in front. Front (door) along Blender -Y, glTF +Z, like hut_fisher; base at the origin.
# Built for breaking: every wall, the door, the window, each roof side, the gables, the
# lean-to, the woodpile and the yard clutter have their own _PART (WOODCUTTER_PARTS).

WC_W, WC_D = 4.6, 3.8  # wall length along x and y, at the log centre lines
WC_LOG = 0.26  # log diameter
WC_FLOOR = 0.22  # top of the footing
WC_EAVE = 2.3
WC_RIDGE = 3.55
WC_OVER = 0.4
CUT_END = hexc("#a68f6c")  # aged cut ends of the wall logs
FRESH_END = hexc("#b9a079")  # the woodpile's newer cut ends
BARK = hexc("#5c4d3d")
AXE_HEAD = hexc("#4a4946")
AXE_HAFT = hexc("#8a7458")
WOODCUTTER_PARTS = {"footing": 0, "front": 1, "back": 2, "west": 3, "east": 4, "door": 5, "window": 6,
                    "roof_f": 7, "roof_b": 8, "frame": 9, "lean_to": 10, "woodpile": 11, "block": 12, "logs": 13,
                    "stumps": 14, "gables": 15}


def log_prism(geo, a, b, r, part, side, cap, sides=6, phase=0.0):
    """A round log from a to b as a prism of `sides` faces, both ends capped."""
    a, b = Vector(a), Vector(b)
    t = (b - a).normalized()
    u = t.cross(UP) if abs(t.z) < 0.9 else t.cross(Vector((1, 0, 0)))
    u.normalize()
    v = t.cross(u)
    ring_a, ring_b = [], []
    for k in range(sides):
        ang = phase + TAU * k / sides
        off = (u * math.cos(ang) + v * math.sin(ang)) * r
        ring_a.append(a + off)
        ring_b.append(b + off)
    ctr = (a + b) / 2
    for k in range(sides):
        k2 = (k + 1) % sides
        q = [ring_a[k], ring_a[k2], ring_b[k2], ring_b[k]]
        ids = [geo.vert(p, part) for p in q]
        out = sum(q, Vector((0, 0, 0))) / 4 - ctr
        geo.tri(ids[0], ids[1], ids[2], side, "soft", outward=out)
        geo.tri(ids[0], ids[2], ids[3], side, "soft", outward=out)
    for ring, end, sgn in ((ring_a, a, -1.0), (ring_b, b, 1.0)):
        ids = [geo.vert(p, part) for p in ring]
        for k in range(1, sides - 1):
            geo.tri(ids[0], ids[k], ids[k + 1], cap, "flat", outward=t * sgn)


def build_woodcutter(kind, far):
    rng = random.Random(5813)
    geo = Geo()
    P = WOODCUTTER_PARTS
    door = (-0.55, 0.35)
    win = (-0.45, 0.45, 1.05, 1.6)  # on the west end wall: y range, z range
    lean_x = WC_W / 2 + 1.7
    wood = lambda t=None: wood_shader(t if t is not None else plank_tone(rng))  # noqa: E731
    if far:
        dark = wood_shader(mul3(WOOD_DARK, 0.45))
        roof = wood_shader(lerp3(ROOF_DARK, ROOF_MID, 0.5), True)
        mid = lerp3(WOOD_DARK, WOOD_LIGHT, 0.45)
        zc, zh = (WC_FLOOR + WC_EAVE) / 2, WC_EAVE - WC_FLOOR
        for name, c, s in (("front", (0, -WC_D / 2, zc), (WC_W + 0.5, WC_LOG, zh)),
                           ("back", (0, WC_D / 2, zc), (WC_W + 0.5, WC_LOG, zh)),
                           ("west", (-WC_W / 2, 0, zc), (WC_LOG, WC_D + 0.5, zh)),
                           ("east", (WC_W / 2, 0, zc), (WC_LOG, WC_D + 0.5, zh))):
            box_at(geo, c, s, P[name], wood_shader(mid))
        box_at(geo, ((door[0] + door[1]) / 2, -WC_D / 2 - 0.14, WC_FLOOR + 0.92), (door[1] - door[0], 0.04, 1.84), P["door"], dark)
        for sy in (-1, 1):
            pts = [Vector((-WC_W / 2 - WC_OVER, sy * 0.04, WC_RIDGE)), Vector((WC_W / 2 + WC_OVER, sy * 0.04, WC_RIDGE)),
                   Vector((WC_W / 2 + WC_OVER, sy * (WC_D / 2 + WC_OVER), WC_EAVE - 0.15)),
                   Vector((-WC_W / 2 - WC_OVER, sy * (WC_D / 2 + WC_OVER), WC_EAVE - 0.15))]
            add_box(geo, pts + [p + Vector((0, 0, 0.08)) for p in pts], P["roof_f" if sy < 0 else "roof_b"], roof)
        for xs in (-1, 1):
            tri = [Vector((xs * WC_W / 2, -WC_D / 2, WC_EAVE)), Vector((xs * WC_W / 2, WC_D / 2, WC_EAVE)),
                   Vector((xs * WC_W / 2, 0, WC_RIDGE))]
            ids = [geo.vert(p, P["gables"]) for p in tri]
            geo.tri(ids[0], ids[1], ids[2], wood_shader(mid), "flat", outward=(xs, 0, 0))
        pts = [Vector((WC_W / 2 + 0.1, -1.7, 2.2)), Vector((lean_x + 0.2, -1.7, 1.75)), Vector((lean_x + 0.2, 1.7, 1.75)),
               Vector((WC_W / 2 + 0.1, 1.7, 2.2))]
        add_box(geo, pts + [p + Vector((0, 0, 0.07)) for p in pts], P["lean_to"], roof)
        box_at(geo, (WC_W / 2 + 0.85, 0, 0.7), (1.3, 2.6, 1.4), P["woodpile"], wood_shader(lerp3(BARK, FRESH_END, 0.5)))
        box_at(geo, (-1.6, -WC_D / 2 - 1.7, 0.25), (0.6, 0.6, 0.5), P["block"], wood_shader(mid))
        box_at(geo, (-0.9, -WC_D / 2 - 2.6, 0.12), (2.0, 0.6, 0.25), P["logs"], wood_shader(BARK))
        box_at(geo, (0, 0, 0.0), (WC_W + 0.3, WC_D + 0.3, 0.44), P["footing"], stone_shader(HUT_STONE))
        return [(kind, geo)]

    # Footing: a low course of stones under the bottom logs.
    for wall in range(4):
        horiz = wall < 2
        length = WC_W if horiz else WC_D
        n = 6 if horiz else 5
        for i in range(n):
            t = -length / 2 + (i + rng.uniform(0.3, 0.7)) * length / n
            c = Vector((t, (-1 if wall == 0 else 1) * WC_D / 2, 0.0)) if horiz else Vector(((-1 if wall == 2 else 1) * WC_W / 2, t, 0.0))
            ax = (length / n * 0.6, 0.24, 0.3) if horiz else (0.24, length / n * 0.6, 0.3)
            pts = [Vector((c.x + p.x * ax[0], c.y + p.y * ax[1], -0.25 + (p.z * 0.5 + 0.5) * (ax[2] + 0.2)))
                   for p in fib_sphere(8, rng, 0.35)]
            add_hull(geo, pts, P["footing"], stone_shader(mul3(HUT_STONE, rng.uniform(0.85, 1.1))), "soft")
    box_at(geo, (0, 0, WC_FLOOR - 0.04), (WC_W - 0.2, WC_D - 0.2, 0.08), P["footing"], wood_shader(mul3(WOOD_DARK, 0.8)))
    # Log walls: front and back logs on the even courses, end walls on the odd ones, so they
    # cross at the corners and stick out past them.
    cut = wood_shader(CUT_END, True)
    z = WC_FLOOR + WC_LOG / 2
    course = 0
    while z < WC_EAVE:
        for name, y in (("front", -WC_D / 2), ("back", WC_D / 2)) if course % 2 == 0 else ():
            zz = z + rng.uniform(-0.015, 0.015)
            x0, x1 = -WC_W / 2 - 0.28 - rng.uniform(0, 0.1), WC_W / 2 + 0.28 + rng.uniform(0, 0.1)
            spans = [(x0, x1)]
            if name == "front" and zz < WC_FLOOR + 1.9:
                spans = [(x0, door[0] - 0.06), (door[1] + 0.06, x1)]
            for a, b in spans:
                log_prism(geo, (a, y, zz), (b, y, zz), WC_LOG / 2, P[name], wood(), cut, phase=rng.uniform(0, 1))
        if course % 2 == 1:
            for name, x in (("west", -WC_W / 2), ("east", WC_W / 2)):
                zz = z + rng.uniform(-0.015, 0.015)
                y0, y1 = -WC_D / 2 - 0.28 - rng.uniform(0, 0.1), WC_D / 2 + 0.28 + rng.uniform(0, 0.1)
                spans = [(y0, y1)]
                if name == "west" and win[2] - 0.1 < zz < win[3] + 0.1:
                    spans = [(y0, win[0] - 0.04), (win[1] + 0.04, y1)]
                for a, b in spans:
                    log_prism(geo, (x, a, zz), (x, b, zz), WC_LOG / 2, P[name], wood(), cut, phase=rng.uniform(0, 1))
        z += WC_LOG * 0.5  # courses alternate, each wall a log every other course
        course += 1
    # Gables: vertical boards above the end walls, up to the roof.
    for xs in (-1, 1):
        y = -WC_D / 2 + 0.05
        while y < WC_D / 2 - 0.1:
            w = rng.uniform(0.22, 0.3)
            yc = y + w / 2
            y += w + 0.01
            top = WC_EAVE + (WC_RIDGE - WC_EAVE - 0.08) * (1.0 - abs(yc) / (WC_D / 2 + WC_OVER)) - 0.05
            if top <= WC_EAVE + 0.05:
                continue
            board(geo, (xs * (WC_W / 2 + 0.02), yc, WC_EAVE - 0.05), (xs * (WC_W / 2 + 0.02), yc, top), w - 0.02, 0.05,
                  (xs, 0, 0), P["gables"], wood())
    # Roof frame and boards (tidy: an old roof, still whole; one patched board).
    fr = wood_shader(mul3(WOOD_DARK, 0.75))
    board(geo, (-WC_W / 2 - WC_OVER, 0, WC_RIDGE - 0.05), (WC_W / 2 + WC_OVER, 0, WC_RIDGE - 0.05), 0.14, 0.14,
          (0, 0, 1), P["frame"], fr)
    for sy in (-1, 1):
        x = -WC_W / 2 - WC_OVER
        while x < WC_W / 2 + WC_OVER - 0.1:
            w = rng.uniform(0.26, 0.32)
            cx = x + w / 2
            x += w + 0.01
            top = Vector((cx, sy * 0.04, WC_RIDGE + 0.04))
            bot = Vector((cx, sy * (WC_D / 2 + WC_OVER), WC_EAVE - 0.16))
            tone = plank_tone(rng, True)
            if rng.random() < 0.06:
                tone = mul3(lerp3(WOOD_DARK, WOOD_LIGHT, 0.7), 1.05)  # a newer board in the old roof
            board(geo, top, bot + Vector((0, 0, rng.uniform(-0.02, 0.02))), w - 0.012, 0.05,
                  (0, sy * (WC_EAVE - WC_RIDGE), WC_D / 2), P["roof_f" if sy < 0 else "roof_b"], wood_shader(tone, True))
    # Door (closed, slightly ajar) and window with a frame and two small panes (dark).
    dsh = wood_shader(mul3(WOOD_DARK, 0.85))
    dw = door[1] - door[0]
    hinge = Vector((door[0], -WC_D / 2 - 0.12, WC_FLOOR + 0.02))
    swing = Matrix.Rotation(math.radians(-18.0), 3, "Z")
    door_geo = Geo()
    for i in range(3):
        board(door_geo, (i * dw / 3 + dw / 6, 0, 0), (i * dw / 3 + dw / 6, 0, 1.86), dw / 3 - 0.012, 0.05, (0, -1, 0), P["door"],
              wood())
    for zb in (0.3, 1.5):
        board(door_geo, (0.05, -0.045, zb), (dw - 0.05, -0.045, zb), 0.12, 0.04, (0, -1, 0), P["door"], dsh)
    door_geo.transform(lambda p: hinge + swing @ p)
    merge(geo, door_geo)
    box_at(geo, ((door[0] + door[1]) / 2, -WC_D / 2 + 0.02, WC_FLOOR + 0.93), (dw, 0.05, 1.86), P["door"],
           wood_shader(mul3(WOOD_DARK, 0.25)))  # the dark gap behind the ajar door
    wx = -WC_W / 2 - 0.16
    for a, b in (((wx, win[0] - 0.06, win[2]), (wx, win[1] + 0.06, win[2])), ((wx, win[0] - 0.06, win[3]), (wx, win[1] + 0.06, win[3])),
                 ((wx, win[0], win[2]), (wx, win[0], win[3])), ((wx, win[1], win[2]), (wx, win[1], win[3])),
                 ((wx, 0.0, win[2]), (wx, 0.0, win[3]))):
        board(geo, a, b, 0.08, 0.06, (-1, 0, 0), P["window"], dsh)
    box_at(geo, (wx + 0.08, 0, (win[2] + win[3]) / 2), (0.03, win[1] - win[0], win[3] - win[2]), P["window"],
           wood_shader(hexc("#2a2d30"), True))
    # Lean-to on the east end: two posts, two rafters and a sloping plank roof over the woodpile.
    for y in (-1.6, 1.6):
        box_at(geo, (lean_x, y, 0.9), (0.14, 0.14, 1.8), P["lean_to"], fr)
        board(geo, (WC_W / 2 + 0.15, y, 2.2), (lean_x + 0.25, y, 1.76), 0.12, 0.12, (0, 0, 1), P["lean_to"], fr)
    y = -1.75
    while y < 1.75:
        w = rng.uniform(0.26, 0.32)
        board(geo, (WC_W / 2 + 0.1, y + w / 2, 2.3), (lean_x + 0.3, y + w / 2, 1.84 + rng.uniform(-0.02, 0.02)), w - 0.012, 0.05,
              (0.44, 0, 1.6), P["lean_to"], wood_shader(plank_tone(rng, True), True))
        y += w + 0.01
    # The woodpile: split logs stacked with their cut ends facing the front, a dark mass behind.
    bark = wood_shader(BARK)
    box_at(geo, (WC_W / 2 + 0.9, 0.2, 0.68), (1.3, 2.6, 1.36), P["woodpile"], wood_shader(mul3(BARK, 0.7)))
    for row in range(5):
        for col in range(5):
            if row == 4 and col in (0, 4):
                continue
            cx = WC_W / 2 + 0.35 + col * 0.27 + (0.13 if row % 2 else 0.0) + rng.uniform(-0.02, 0.02)
            if cx > lean_x - 0.1:
                continue
            cz = 0.13 + row * 0.25
            end = wood_shader(mul3(FRESH_END, rng.uniform(0.88, 1.06)), True)
            log_prism(geo, (cx, -1.12, cz), (cx, -0.75, cz), 0.125, P["woodpile"], bark, end, sides=5, phase=rng.uniform(0, 1))
    # The yard: a chopping block with an axe in it, cut logs, two stumps, a few split pieces.
    bx, by = -1.7, -WC_D / 2 - 1.7
    blk_end = wood_shader(mul3(CUT_END, 0.95), True)
    log_prism(geo, (bx, by, 0.0), (bx, by, 0.5), 0.3, P["block"], bark, blk_end, sides=8)
    haft = wood_shader(AXE_HAFT)
    tilt = Matrix.Rotation(math.radians(35.0), 3, "Y") @ Matrix.Rotation(0.6, 3, "Z")
    box_at(geo, Vector((bx, by, 0.5)) + tilt @ Vector((0, 0, 0.36)), (0.05, 0.035, 0.75), P["block"], haft, tilt)
    box_at(geo, Vector((bx, by, 0.52)) + tilt @ Vector((0.06, 0, 0.02)), (0.2, 0.025, 0.14), P["block"], wood_shader(AXE_HEAD), tilt)
    for i, (x0, y0, length, ang) in enumerate(((-0.6, -WC_D / 2 - 2.5, 1.9, 0.15), (-0.4, -WC_D / 2 - 2.2, 1.5, -0.1),
                                               (-0.55, -WC_D / 2 - 2.35, 1.6, 0.05))):
        d = Vector((math.cos(ang), math.sin(ang), 0)) * (length / 2)
        zc = 0.15 if i < 2 else 0.42
        c = Vector((x0 + (0.3 if i == 2 else 0.0), y0, zc))
        log_prism(geo, c - d, c + d, 0.15, P["logs"], bark, wood_shader(CUT_END, True), sides=6, phase=rng.uniform(0, 1))
    for sx, sy, r, h in ((1.4, -WC_D / 2 - 2.6, 0.32, 0.38), (-2.9, -WC_D / 2 - 0.9, 0.26, 0.3)):
        log_prism(geo, (sx, sy, -0.1), (sx, sy, h), r, P["stumps"], bark, wood_shader(mul3(CUT_END, 0.85), True), sides=7)
    for i in range(4):
        a = rng.uniform(0, TAU)
        c = Vector((bx + math.cos(a) * rng.uniform(0.6, 1.1), by + math.sin(a) * rng.uniform(0.6, 1.1), 0.06))
        box_at(geo, c, (0.35, 0.12, 0.1), P["logs"], wood_shader(mul3(FRESH_END, 0.9)), Matrix.Rotation(rng.uniform(0, TAU), 3, "Z"))
    return [(kind, geo)]


# ---------------------------------------------------------------------------
# Kinds
# ---------------------------------------------------------------------------

KINDS = ["pine_tall_a", "pine_tall_b", "pine_tall_c", "pine_dense_a", "pine_dense_b", "pine_dense_c",
         "bush_a", "bush_b", "bush_c", "hut_fisher", "hut_woodcutter"]  # rock kinds: rocks.KINDS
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


def build_kind(kind, far, mid=False):
    """Return a list of (mesh name, geo, origin, double_sided), shading finalized. `mid`: the
    tree's mid model (MID_KINDS)."""
    fam = family(kind)
    if fam in rocks.FAMILIES:  # built (and exported) by rocks.py; used here for the group renders
        return rocks.build_kind(kind, far)
    if fam.startswith("pine"):
        # near and far share trunk, break point and scale; the far crown is stretched to the height
        stump, upper, bp, _ = tree_parts(kind, far, mid)
        # dense crowns keep more of the face normal: faceted lumps rather than puffy rings
        finalize([stump, upper], 0.0, 3.0, crown_w=(0.25, 0.3, 0.45) if fam == "pine_dense" else (0.3, 0.3, 0.4))
        return [("stump", stump, Vector((0, 0, 0)), False), ("upper", upper, bp, False)]
    if fam == "bush":
        out = build_bush(kind, far)
    elif fam == "rubble":
        out = build_rubble(kind)
    elif fam == "pebbles":
        out = build_pebbles(kind)
    elif fam == "tuft":
        out = build_tuft(kind)
    elif fam == "hut":
        out = build_woodcutter(kind, far) if kind == "hut_woodcutter" else build_hut(kind, far)
    else:
        raise ValueError(kind)
    if far:
        near = built(kind, False)
        fit_far(out[0][1], near[0][1], [g for _, g in out[1:]])
    if fam == "bush":
        finalize([out[0][1]], 0.0, 1.2, crown_w=(0.65, 0.25, 0.1))
    elif fam == "hut":
        finalize([out[0][1]], 0.0, 2.5)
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
    uv = getattr(geo, "uv", None)  # rocks.py's geometries have none
    if uv and any(t[0] or t[1] for t in uv):
        layer = me.uv_layers.new(name="UVMap")
        layer.data.foreach_set("uv", [x for t in uv for x in t])
        uv2 = getattr(geo, "uv2", None)
        if uv2:  # with a UVMap always a UVMap2 (TEXCOORD_1), given in glTF's v, written in Blender's
            layer = me.uv_layers.new(name="UVMap2")
            layer.data.foreach_set("uv", [x for t in uv2 for x in (t[0], 1.0 - t[1])])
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


def export(objs, path, texcoords=False):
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
        export_texcoords=texcoords,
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
    kind = name[:-4] if name.endswith(("_far", "_mid")) else name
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


def near_mid_problems(name, mid_info):
    """The mid tree: fewer triangles than the near one, the same parts, break point and height,
    and its box within 2 % of the near box (only the clumps' undersides differ)."""
    kind = name[:-4]
    near_info = inspect_glb(os.path.join(OUT_DIR, kind + ".glb"))
    out = []
    if mid_info["tris"] >= 0.8 * near_info["tris"]:
        out.append("mid %d tris vs near %d (want under 80 %%)" % (mid_info["tris"], near_info["tris"]))
    for m in ("stump", "upper"):
        if mid_info["meshes"][m]["parts"] != near_info["meshes"][m]["parts"]:
            out.append("mid %s _PART differs from near" % m)
    if near_info["meshes"]["upper"]["translation"] != mid_info["meshes"]["upper"]["translation"]:
        out.append("mid break point differs from near")
    lo_n, hi_n = _extent(near_info)
    lo_m, hi_m = _extent(mid_info)
    for i in range(3):
        sn = hi_n[i] - lo_n[i]
        if abs(hi_m[i] - hi_n[i]) > 0.02 * sn or abs(lo_m[i] - lo_n[i]) > 0.02 * sn:
            out.append("mid %s extent [%.2f, %.2f] vs near [%.2f, %.2f]" % ("xyz"[i], lo_m[i], hi_m[i], lo_n[i], hi_n[i]))
    return out


def verify_all(names, full=True):
    print("\n%-16s %6s %6s %8s %8s  %s" % ("file", "tris", "limit", "ymin", "ymax", "meshes / _PART values"))
    ok = True
    import structures  # noqa: E402  (the ruin and the bridge: structures.py builds, checks and exports them)
    import desert  # noqa: E402  (island_04's props: desert.py builds them; kept here)
    import mids  # noqa: E402  (mid models made from exported near models: mids.py; kept here)
    import tanks  # noqa: E402  (the tanks: tanks.py builds, checks and exports them; kept here)
    import base_hq  # noqa: E402  (the base building: base_hq.py builds it; kept here)
    import scrap  # noqa: E402  (the neutral scrap: scrap.py builds it; kept here)
    import buildings  # noqa: E402  (the placed buildings, the Workshop: buildings.py builds them; kept here)
    expected_files = sorted(n + ".glb" for n in names + rocks.NAMES + structures.NAMES + scrap.NAMES + desert.NAMES + mids.NAMES)  # the units' and buildings' files are in folders (model_files.py): not flat, not listed
    present = sorted(f for f in os.listdir(OUT_DIR) if f.endswith(".glb"))
    if full and present != expected_files:
        print("!! assets/models holds %s, expected %s" % (sorted(set(present) ^ set(expected_files)), "the kit set"))
        ok = False
    for name in names:
        info = inspect_glb(os.path.join(OUT_DIR, name + ".glb"))
        far = name.endswith("_far")
        mid = name.endswith("_mid")
        kind = name[:-4] if far or mid else name
        fam = family(kind)
        lim = MID_LIMIT if mid else LIMITS[fam][1 if far else 0]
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
        elif fam == "hut":
            parts = sorted(set().union(*[m["parts"] for m in info["meshes"].values()]))
            if any(p < 0 or p > 15 or p != int(p) for p in parts):
                problems.append("_PART values %s (the part mask holds 0..15)" % parts)
            if not far and len(parts) < 14:
                problems.append("the hut needs a part per wall half, roof quarter, door, window and heap")
            lo, hi = (3.2, 4.2) if kind == "hut_woodcutter" else (4.2, 5.0)
            if not (lo <= info["ymax"] <= hi):
                problems.append("height %.2f outside %.1f..%.1f m" % (info["ymax"], lo, hi))
        if far:
            problems += near_far_problems(name, info)
        if mid:
            problems += near_mid_problems(name, info)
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
    try:
        sc.render.engine = "BLENDER_EEVEE"
    except TypeError:  # Blender 4.2 to 4.5 call it EEVEE Next
        sc.render.engine = "BLENDER_EEVEE_NEXT"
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


def built(kind, far=False, mid=False):
    key = (kind, far, mid)
    if key not in _BUILT:
        _BUILT[key] = build_kind(kind, far, mid) if mid else build_kind(kind, far)
    return _BUILT[key]


def place_kind(kind, loc, yaw=0.0, scale=1.0, far=False, tint=None, prefix="", mid=False):
    m = Matrix.Translation(Vector(loc)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Scale(scale, 4)
    objs = []
    for (nm, geo, origin, ds) in built(kind, far, mid):
        o = make_object(prefix + kind + "_" + nm, geo, origin, ds, tint)
        o.matrix_world = m @ Matrix.Translation(origin)
        objs.append(o)
    return objs


def lineup(cam, kinds, path, far=False, spacing=10.0, res=(1600, 800), margin=1.08, mid=False):
    objs = []
    for i, kind in enumerate(kinds):
        objs += place_kind(kind, ((i - (len(kinds) - 1) / 2) * spacing, 0, 0), 0.0, 1.0, far=far, prefix="l%d_" % i,
                           mid=mid)
    frame_camera(cam, objs, res=res, margin=margin)
    render(path)
    remove_objects(objs)


def render_groups(cam):
    # trees: near and far side by side, both families
    trees = ["pine_tall_a", "pine_tall_b", "pine_tall_c", "pine_dense_a", "pine_dense_b", "pine_dense_c"]
    lineup(cam, trees, os.path.join(SHOT_DIR, "trees.png"), spacing=9.0)
    lineup(cam, trees, os.path.join(SHOT_DIR, "trees_far.png"), far=True, spacing=9.0)
    # the mid models (MID_KINDS), framed as trees.png, to compare with the near lineup
    lineup(cam, MID_KINDS, os.path.join(SHOT_DIR, "trees_mid.png"), spacing=9.0, mid=True)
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
    upper.uv = [t for i in keep for t in upper.uv[3 * i:3 * i + 3]]
    upper.uv2 = [t for i in keep for t in upper.uv2[3 * i:3 * i + 3]]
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


def render_hut(cam):
    """The hut beside a 7 x 3.3 m tank-sized block for scale: close at the game's 50 degree
    angle (`hut_fisher_close.png`), near and far models side by side (`hut_fisher_near_far.png`),
    turned 180 degrees (`hut_fisher_back.png`), and at the game camera 40 m wide."""
    tank = plane("tank", 0.0, hexc("#4f5a32"), 1.0)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bm.to_mesh(tank.data)
    bm.free()
    tank.scale = (7.0, 3.3, 2.4)
    tank.location = (7.5, -6.0, 1.2)
    objs = place_kind("hut_fisher", (0, 0, 0), 0.0, prefix="h0_")
    frame_camera(cam, objs + [tank], res=(1400, 1000), margin=1.15)
    render(os.path.join(SHOT_DIR, "hut_fisher_close.png"))
    game_camera(cam, (2.0, 0.0, 1.5), 40.0)
    render(os.path.join(SHOT_DIR, "hut_fisher_game.png"))
    remove_objects(objs)
    objs = place_kind("hut_fisher", (0, 0, 0), math.pi, prefix="h1_")
    frame_camera(cam, objs, res=(1400, 1000), margin=1.15)
    render(os.path.join(SHOT_DIR, "hut_fisher_back.png"))
    remove_objects(objs)
    objs = place_kind("hut_fisher", (-6, 0, 0), 0.0, prefix="h2_") + place_kind("hut_fisher", (6, 0, 0), 0.0, far=True,
                                                                               prefix="h3_")
    frame_camera(cam, objs, res=(1600, 800), margin=1.08)
    render(os.path.join(SHOT_DIR, "hut_fisher_near_far.png"))
    remove_objects(objs)
    # The woodcutter's hut: close, near and far, and beside the fisherman's hut.
    objs = place_kind("hut_woodcutter", (0, 0, 0), 0.0, prefix="w0_")
    frame_camera(cam, objs + [tank], res=(1400, 1000), margin=1.15)
    render(os.path.join(SHOT_DIR, "hut_woodcutter_close.png"))
    remove_objects(objs)
    objs = place_kind("hut_woodcutter", (-5, 0, 0), 0.0, prefix="w1_") + place_kind("hut_woodcutter", (6, 0, 0), 0.0, far=True,
                                                                                   prefix="w2_")
    frame_camera(cam, objs, res=(1600, 800), margin=1.08)
    render(os.path.join(SHOT_DIR, "hut_woodcutter_near_far.png"))
    remove_objects(objs)
    objs = place_kind("hut_fisher", (-7, 0, 0), 0.0, prefix="w3_") + place_kind("hut_woodcutter", (6, 0, 0), 0.0, prefix="w4_")
    frame_camera(cam, objs, res=(1600, 800), margin=1.08)
    render(os.path.join(SHOT_DIR, "huts_side_by_side.png"))
    remove_objects(objs + [tank])


def job_name(kind, far, mid=False):
    return kind + ("_far" if far else "_mid" if mid else "")


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    cam = setup_scene()
    names = []
    jobs = ([(k, False, False) for k in KINDS] + [(k, True, False) for k in KINDS] + [(k, False, False) for k in SINGLE]
            + [(k, False, True) for k in MID_KINDS])
    import structures  # noqa: E402  (imports this file as the module `props` for its helpers)
    import desert  # noqa: E402  (island_04's props, built by desert.py: kept, not built here)
    import mids  # noqa: E402  (mid models of existing kinds, made by mids.py: kept, not built here)
    import tanks  # noqa: E402  (the tanks, built by tanks.py: kept, not built here)
    import base_hq  # noqa: E402  (the base building, built by base_hq.py: kept, not built here)
    import scrap  # noqa: E402  (the neutral scrap, built by scrap.py: kept, not built here)
    import buildings  # noqa: E402  (the placed buildings, built by buildings.py: kept, not built here)
    keep = sorted([job_name(*job) + ".glb" for job in jobs]
                  + [n + ".glb" for n in rocks.NAMES + structures.NAMES + scrap.NAMES + desert.NAMES + mids.NAMES])  # the units' and buildings' files are in folders: the clean below lists only flat files
    built_here = [k for k in structures.KINDS if not ONLY or k in ONLY]
    if ONLY:  # just these kinds (near and far); nothing else is written or removed
        jobs = [job for job in jobs if job[0] in ONLY]
        keep = None
    for f in sorted(os.listdir(OUT_DIR)) if keep else []:
        if f.endswith(".glb") and f not in keep:
            os.remove(os.path.join(OUT_DIR, f))
    for kind, far, mid in jobs:
        name = job_name(kind, far, mid)
        parts = built(kind, far, mid)
        objs = [make_object(nm, geo, origin, ds) for (nm, geo, origin, ds) in parts]
        export(objs, os.path.join(OUT_DIR, name + ".glb"))
        names.append(name)
        if RENDER and not far and not mid:
            frame_camera(cam, objs)
            render(os.path.join(SHOT_DIR, kind + ".png"))
        remove_objects(objs)
    # the structures first, so the full check below sees every file of the kit
    ok = structures.run(built_here, cam) if built_here else True
    ok = verify_all(names, full=not ONLY) and ok
    if RENDER and (not ONLY or "hut_fisher" in ONLY or "hut_woodcutter" in ONLY):
        render_hut(cam)
    if RENDER and not ONLY:
        render_groups(cam)
        scene_group(cam)
        render_damaged(cam)
        render_trees(cam)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":  # structures.py imports this file for its helpers
    main()
