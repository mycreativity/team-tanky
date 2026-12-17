"""Kit props of island_04 (issue #217): palms, adobe village houses, lighthouse, watchtower ruin,
shipwreck and old pier.
The desert's rocks are the granite kinds with a sandstone tint (rock_coast_b, rock_tor_b: no models of their own).

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/desert.py -- [--only palm_a,lighthouse] [--save-blend shots/blend/<name>.blend]

Same conventions as props.py (its helpers are used here): Blender Z-up exported as glTF Y-up, metres,
one material, no textures, POSITION, NORMAL, COLOR_0, _PART. Only this file's kinds are written:
near, `_mid`, `_far` and `<kind>.json` (footprint, height, colliders, front; the level's collider
table in level_lib.py copies them).
"""

import json
import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as kit  # noqa: E402

Geo = kit.Geo
hexc, lerp, lerp3, mul3, smooth, hash01, vnoise = kit.hexc, kit.lerp, kit.lerp3, kit.mul3, kit.smooth, kit.hash01, kit.vnoise
box_at, add_box, board, log_prism = kit.box_at, kit.add_box, kit.board, kit.log_prism
TAU, UP = kit.TAU, kit.UP
OUT_DIR = kit.OUT_DIR

PALMS = ["palm_a", "palm_b", "palm_c"]
KINDS = PALMS + ["house_adobe_a", "house_adobe_b", "house_adobe_ruin", "lighthouse", "watchtower_ruin", "shipwreck", "pier_old"]
NAMES = [k + s for k in KINDS for s in ("", "_mid", "_far")]  # exported files, without .glb

_HOUSE_A = [[-1.2, 0, 3.3], [1.2, 0, 3.3], [-3.4, -2.4, 1.2], [3.4, -2.4, 1.2], [-3.4, 2.4, 1.2], [3.4, 2.4, 1.2]]
# kind -> footprint (x, z), height (m, above y = 0), colliders [dx, dz, r] in the glTF frame, None: one circle `radius`
SPEC = {
    "palm_a": dict(footprint=[1, 1], height=9.5, radius=0.5, colliders=None, front="leans towards local +x; turn it freely"),
    "palm_b": dict(footprint=[1, 1], height=11, radius=0.5, colliders=None, front="none (straight)"),
    "palm_c": dict(footprint=[1, 1], height=7, radius=0.5, colliders=None, front="two trunks from one foot, along local x"),
    "house_adobe_a": dict(footprint=[9, 7], height=4, colliders=_HOUSE_A, front="door on local +z, long side along x"),
    "house_adobe_b": dict(footprint=[7, 7], height=6, front="door on local +z; the roof room stands at the back (-z)",
                          colliders=[[0, 0, 3.4], [-2.4, -2.4, 1.2], [2.4, -2.4, 1.2], [-2.4, 2.4, 1.2], [2.4, 2.4, 1.2]]),
    "house_adobe_ruin": dict(footprint=[9, 7], height=3, colliders=_HOUSE_A, front="open, collapsed side on local +z / +x"),
    "lighthouse": dict(footprint=[7, 7], height=18, colliders=[[0, 0, 3.5]], front="door on local +z"),
    "watchtower_ruin": dict(footprint=[9, 9], height=10, colliders=[[0, 0, 4.3]], front="doorway on local +z, the broken side +z / +x"),
    "shipwreck": dict(footprint=[30, 8], height=8, front="bow towards local +x, the stern (-x) is the half in the water; y = 0 is the beach",
                      colliders=[[-12.5, 0, 2.7], [-9, 0, 3.6], [-5, 0, 3.7], [-1, 0, 3.3], [3, 0, 3.6], [7, 0, 3.5],
                                 [10.5, 0, 2.8], [13.3, 0, 1.6]]),
    "pier_old": dict(footprint=[18, 3], height=2.2, front="land end at local x = -9, sea end at +9; y = 0 is the SEA LEVEL "
                     "(world y 0), the deck at 1.2, the posts reach down to -5", colliders=[[-7.5 + 2.5 * i, 0, 1.6] for i in range(7)]),
}


def flat(col, lo=0.45):
    return lambda c: mul3(col, lerp(lo, 1.0, smooth(0.05, 0.75, c.ao)))


# Detail per level: near, mid, far. Every builder takes `lod` and makes the same shapes from the same seeds with
# coarser grids and without the small pieces, so a switch moves no outline.
LODS = ("near", "mid", "far")


def pick(lod, near, mid, far):
    return {"near": near, "mid": mid, "far": far}[lod]


# ---------------------------------------------------------------------------
# Date palms
# ---------------------------------------------------------------------------
#
# A slim trunk ringed with the scars of old leaves, a knob of cut leaf bases under the crown, some thirty arching
# feathered leaves (a rib with separate pointed leaflets: sky shows between them and the shadow on the sand is a
# palm's), a few dry ones hanging against the trunk and bunches of dates. Meshes, break point and _PART as the pines
# (props.py tree_parts): 0 trunk, 1..12 leaves from low to high (one per crown clump of src/sim/destruction.js CLUMPS; far: 1..4), 15 the break surface.

PALM_SPEC = {
    # trunks: [(foot x, y), (top x, y), height of the crown's heart, belly (how far the middle bows sideways), size]
    "palm_a": dict(seed=2171, height=9.5, trunks=[((0.0, 0.0), (2.7, 0.35), 8.0, -0.75, 1.0)], leaves=30, dry=7),
    "palm_b": dict(seed=2172, height=11.0, trunks=[((0.0, 0.0), (0.25, -0.1), 9.4, 0.18, 1.06)], leaves=32, dry=9),
    "palm_c": dict(seed=2174, height=7.0, trunks=[((-0.2, 0.0), (-1.35, 0.3), 5.5, 0.3, 0.9), ((0.22, 0.05), (1.75, -0.5), 3.9, -0.4, 0.78)],
                   leaves=21, dry=3),
}
PALM_BREAK = 1.35
PALM_LIT = hexc("#6f7f48")
PALM_MID = hexc("#41522d")
PALM_DEEP = hexc("#18230f")
PALM_DRY = hexc("#6e5430")
PALM_TRUNK = hexc("#54473a")
PALM_BOOT = hexc("#5c4328")
PALM_DATE = hexc("#7a3d14")


def palm_axis(tr):
    (fx, fy), (tx, ty), h, belly, _ = tr
    dx, dy = tx - fx, ty - fy
    l = math.hypot(dx, dy) or 1.0

    def at(z):
        u = z / h
        # leaves the foot at a slant, then bends up to the light
        k = u * (1.25 - 0.25 * u) if l > 0.6 else u
        s = belly * math.sin(math.pi * min(1.0, u)) * 0.5
        return Vector((fx + dx * k - s * dy / l * 0.6 + s * dx / l, fy + dy * k + s * dx / l * 0.6 + s * dy / l, z))

    return at


def palm_leaf_shader(tone, expo, dry=False):
    lit, mid, deep = (mul3(PALM_DRY, 1.25), mul3(PALM_DRY, 0.8), mul3(PALM_DRY, 0.32)) if dry else (PALM_LIT, PALM_MID, PALM_DEEP)
    lit, mid = mul3(lit, tone), mul3(mid, tone)

    def sh(c):
        f = (0.36 + 0.5 * expo) * lerp(0.35, 1.0, c.ao ** 1.3) * lerp(0.8, 1.12, hash01(c.face // 2, 53))
        if c.fn.z < -0.05:
            f *= 0.42  # the under side of a leaf
        f = min(1.0, max(0.0, f))
        return lerp3(deep, mid, f / 0.5) if f < 0.5 else lerp3(mid, lit, (f - 0.5) / 0.5)

    return sh


def palm_leaf(geo, root, az, el, length, width, droop, twist, teeth, part, cid, shader):
    """One feathered leaf: a rib curving down under its own weight, on both sides `teeth` pointed leaflets that slant
    forward and hang a little from the rib. teeth 0: a plain folded blade (the far model)."""
    out = Vector((math.cos(az), math.sin(az), 0.0))
    side0 = Vector((-out.y, out.x, 0.0))
    n = max(teeth, 2)

    def rib(t):
        # the direction turns from `el` downwards: integrate in a few steps
        p, m = root.copy(), 10
        for i in range(m):
            u = t * (i + 0.5) / m
            e = el - droop * u ** 1.25
            p = p + (out * math.cos(e) + UP * math.sin(e)) * (length * t / m)
        return p

    def frame(t):
        e = el - droop * t ** 1.25
        d = out * math.cos(e) + UP * math.sin(e)
        nrm = (UP * math.cos(e) - out * math.sin(e))
        s = (side0 * math.cos(twist) + nrm * math.sin(twist)).normalized()
        return d, s, nrm

    def two_sided(a, b, c, nrm):
        ids = [geo.vert(p, part) for p in (a, b, c)]
        geo.tri(*ids, shader, "crown", cid, outward=nrm)
        ids = [geo.vert(p, part) for p in (a, b, c)]
        geo.tri(*ids, shader, "crown", cid, outward=-nrm)

    if teeth == 0:
        a, m1, tip = rib(0.04), rib(0.55), rib(1.0)
        d, s, nrm = frame(0.5)
        for sg in (-1.0, 1.0):
            w = m1 - UP * width * 0.3 + s * sg * width * 0.78 - d * length * 0.06
            two_sided(a, w, m1, nrm)
            two_sided(m1, w, tip, nrm)
        return
    ts = [0.1 + 0.9 * (i / n) ** 0.92 for i in range(n + 1)]
    pts = [rib(t) for t in ts]
    for i in range(n):
        t = (ts[i] + ts[i + 1]) / 2
        d, s, nrm = frame(t)
        w = width * (0.42 + 0.58 * math.sin(math.pi * min(1.0, 0.18 + 0.75 * t))) * (1.0 - 0.45 * max(0.0, t - 0.6) / 0.4)
        step = length * (ts[i + 1] - ts[i])
        for sg in (-1.0, 1.0):
            h = hash01(cid, i, int(sg) + 5)
            tip = pts[i + 1] + s * sg * w * lerp(0.88, 1.08, h) + d * (step * 0.35 + w * 0.42) - UP * w * lerp(0.2, 0.42, h)
            two_sided(pts[i], pts[i + 1] + d * step * 0.12, tip, nrm)
    # the rib's end: one last leaflet
    d, s, nrm = frame(1.0)
    two_sided(pts[-1] - s * 0.05, pts[-1] + s * 0.05, pts[-1] + d * length * 0.1 - UP * 0.05, nrm)


def build_palm(kind, lod):
    spec = PALM_SPEC[kind]
    far = lod == "far"
    sides = pick(lod, 7, 6, 4)
    stump, upper = Geo(), Geo()
    cid = 0
    rings_n = pick(lod, 15, 9, 3)

    def trunk_shader(c):
        k = lerp(0.6, 1.0, c.ao) * lerp(0.72, 1.0, smooth(0.0, 0.9, c.p.z)) * lerp(0.86, 1.12, hash01(c.face // 2, 7))
        return mul3(PALM_TRUNK, k * lerp(1.0, 1.18, smooth(1.5, 8.0, c.p.z)))

    boot = lambda c: mul3(PALM_BOOT, lerp(0.35, 1.05, c.ao) * lerp(0.75, 1.15, hash01(c.face // 2, 9)))  # noqa: E731
    wood = lambda c: mul3(kit.WOOD, lerp(0.75, 1.0, c.ao))  # noqa: E731
    for ti, tr in enumerate(spec["trunks"]):
        axis = palm_axis(tr)
        h, size = tr[2], tr[4]
        rng = random.Random(spec["seed"] * 10 + ti)
        rot = rng.uniform(0, TAU)

        def radius(z, h=h, size=size):
            return size * (lerp(0.27, 0.19, min(1.0, z / h)) + 0.14 * max(0.0, 1.0 - z / 0.7) ** 1.5 + 0.06 * smooth(h - 1.1, h - 0.2, z))

        def ring(geo, z, r, part=0, n=sides, axis=axis, rot=rot):
            cc = axis(z)
            return [geo.vert((cc.x + r * math.cos(rot + TAU * k / n), cc.y + r * math.sin(rot + TAU * k / n), cc.z), part) for k in range(n)]

        def skin(geo, rings, zs, axis=axis):
            for lo, hi, za, zb in zip(rings, rings[1:], zs, zs[1:]):
                ctr = axis((za + zb) / 2)
                for k in range(sides):
                    k2 = (k + 1) % sides
                    geo.tri(lo[k], lo[k2], hi[k2], trunk_shader, "round", centre=ctr)
                    geo.tri(lo[k], hi[k2], hi[k], trunk_shader, "round", centre=ctr)

        def cap(geo, up, axis=axis, rot=rot):
            rim = ring(geo, PALM_BREAK, radius(PALM_BREAK) * 0.97, 15)
            mid = geo.vert(axis(PALM_BREAK) + Vector((0, 0, up * 0.22)), 15)
            if far:
                for k in range(sides):
                    geo.tri(rim[k], rim[(k + 1) % sides], mid, wood, "flat", outward=(0, 0, up))
                return
            spikes = [geo.vert(axis(PALM_BREAK) + Vector((math.cos(rot + TAU * (k + 0.5) / sides), math.sin(rot + TAU * (k + 0.5) / sides), 0))
                               * radius(PALM_BREAK) * 0.5 + Vector((0, 0, up * (0.06 + 0.22 * hash01(k, ti, int(up) + 3)))), 15) for k in range(sides)]
            for k in range(sides):
                geo.tri(rim[k], rim[(k + 1) % sides], spikes[k], wood, "flat", outward=(0, 0, up))
                geo.tri(spikes[k], rim[(k + 1) % sides], spikes[(k + 1) % sides], wood, "flat", outward=(0, 0, up))
                geo.tri(spikes[k], spikes[(k + 1) % sides], mid, wood, "flat", outward=(0, 0, up))

        zs = [-0.35, 0.18, 0.7, PALM_BREAK] if not far else [-0.35, PALM_BREAK]
        skin(stump, [ring(stump, z, radius(max(0, z))) for z in zs], zs)
        cap(stump, 1.0)
        # the scars: each ring flares out and steps back in
        zs, rs = [PALM_BREAK], [radius(PALM_BREAK)]
        for i in range(rings_n):
            z0 = lerp(PALM_BREAK, h - 0.15, (i + 0.78) / rings_n)
            z1 = lerp(PALM_BREAK, h - 0.15, (i + 1.0) / rings_n)
            if far:
                zs.append(z1)
                rs.append(radius(z1))
            else:
                zs += [z0, z1]
                rs += [radius(z0) * 1.14, radius(z1) * 0.95]
        skin(upper, [ring(upper, z, r) for z, r in zip(zs, rs)], zs)
        cap(upper, -1.0)
        top = axis(h)
        lean = (axis(h) - axis(h - 0.5)).normalized()
        # the knob of leaf bases
        if not far:
            nb = pick(lod, 14, 8, 0)
            for i in range(nb):
                a = i * 2.39996 + rot
                zz = -0.15 - 0.75 * (i / nb)
                r = radius(h - 0.4) * 1.1
                o = Vector((math.cos(a), math.sin(a), 0))
                base = top + lean * zz + o * r * 0.6
                tip = base + o * 0.2 * size + UP * 0.34 * size
                w = Vector((-o.y, o.x, 0)) * 0.11 * size
                ids = [upper.vert(p, 0) for p in (base - w, base + w, tip + w * 0.5, tip - w * 0.5, base - UP * 0.2)]
                upper.tri(ids[0], ids[1], ids[2], boot, "flat", outward=o)
                upper.tri(ids[0], ids[2], ids[3], boot, "flat", outward=o)
        kit.add_hull(upper, [top + Vector((p.x * 0.3, p.y * 0.3, p.z * 0.45)) * size for p in kit.fib_sphere(pick(lod, 10, 8, 6), rng, 0.2)], 0,
                     flat(mul3(PALM_DEEP, 1.3)), "flat")
        # leaves, in a spiral from the hanging outer ones to the upright young ones
        nl = spec["leaves"] if ti == 0 else spec["leaves"] - 5
        nparts = pick(lod, 12, 12, 4)
        teeth = pick(lod, 9, 6, 3)
        for i in range(nl):
            u = i / (nl - 1)  # 0 low, 1 high
            jit = [rng.uniform(-1, 1) for _ in range(6)]
            az = rot + i * 2.39996 + 0.16 * jit[0]
            el = math.radians(lerp(-18, 82, u ** 0.85) + 7 * jit[1])
            length = size * lerp(3.75, 2.6, u ** 2) * (1 + 0.1 * jit[2]) * pick(lod, 1.0, 0.97, 0.98)  # fewer leaflets end further out or nearer
            droop = math.radians(lerp(52, 78, math.sin(math.pi * u)) + 12 * jit[3])
            tone = (1 + 0.08 * jit[4], 1 + 0.05 * jit[4], 1 - 0.12 * jit[5])
            if u < 0.12:
                tone = mul3(tone, (1.35, 1.02, 0.72))  # the oldest are yellowing
            part = 1 + int(u * 0.999 * nparts)
            palm_leaf(upper, top + lean * 0.1, az, el, length, size * pick(lod, 0.62, 0.68, 0.74), droop, 0.3 * jit[5], teeth, part, cid,
                      palm_leaf_shader(tone, lerp(0.35, 1.0, smooth(0.0, 0.7, u))))
            cid += 1
        nd = 0 if far else spec["dry"] if lod == "near" else spec["dry"] // 2 + 1
        for i in range(nd):
            az = rot + 0.4 + TAU * i / max(1, nd) + rng.uniform(-0.3, 0.3)
            palm_leaf(upper, top - lean * 0.35, az, math.radians(rng.uniform(-62, -38)), size * rng.uniform(1.5, 2.2), size * 0.34, 0.75, 0.2,
                      pick(lod, 5, 3, 0), 1, cid, palm_leaf_shader((1, 1, 1), 0.6, dry=True))
            cid += 1
        if lod == "near":
            for i in range(4):
                az = rot + 1.0 + TAU * i / 4
                c = top + Vector((math.cos(az) * 0.55, math.sin(az) * 0.55, -0.45)) * size
                kit.add_hull(upper, [c + Vector((p.x * 0.17, p.y * 0.17, p.z * 0.32)) * size for p in kit.fib_sphere(7, rng, 0.3)], 2, flat(PALM_DATE), "soft")
    # exact height, as the pines: the foot stays, the near model's factor goes for every level
    key = ("palm", kind)
    if lod == "near":
        _FIT[key] = spec["height"] / max(p.z for p in upper.v)
    elif key not in _FIT:
        build_palm(kind, "near")
    k = _FIT[key]
    for g in (stump, upper):
        g.transform(lambda p: p * k)
    if lod != "near":  # reach the same height: a sparser crown ends elsewhere
        z0 = spec["trunks"][0][2] * k * 0.9
        f = (spec["height"] - z0) / (max(p.z for p in upper.v) - z0)
        upper.transform(lambda p: Vector((p.x, p.y, z0 + (p.z - z0) * f)) if p.z > z0 else p)
    origin = palm_axis(spec["trunks"][0])(PALM_BREAK) * k if len(spec["trunks"]) == 1 else Vector((0, 0, PALM_BREAK * k))
    return [("stump", stump, Vector((0, 0, 0))), ("upper", upper, origin)]


_FIT = {}


# ---------------------------------------------------------------------------
# Adobe: the village houses
# ---------------------------------------------------------------------------
#
# Mud-brick boxes with rounded corners, walls that lean in a little and a worn, wavy top. The plaster is pale where it
# holds and gone in patches, where the courses of bricks stand out. Poplar beams stick out under the roof, the openings
# have timber lintels. One set of pieces (adobe_block, bricks_on, beams_out, opening_frame, pot, rubble_heap) for all
# three houses.

PLASTER = hexc("#b8a07c")
PLASTER_PALE = hexc("#cdb898")
PLASTER_STAIN = hexc("#8f7652")
BRICK = hexc("#94683f")
BRICK_DARK = hexc("#6f4b2d")
ROOF_MUD = hexc("#a88c64")
TIMBER = hexc("#5f4c39")
TIMBER_PALE = hexc("#7d6a52")
DARK = hexc("#1c1612")
POT = hexc("#99552f")
CLOTH = hexc("#8c3f2c")
CLOTH_PALE = hexc("#c2a878")
BLUE_WOOD = hexc("#4d6a70")


def timber(tone=1.0, pale=False):
    base = mul3(TIMBER_PALE if pale else TIMBER, tone)
    return lambda c: mul3(base, lerp(0.35, 1.05, smooth(0.05, 0.8, c.ao)) * lerp(0.9, 1.1, hash01(c.face // 2, 3)))


def bare(p, seed):
    """How far the plaster is gone at p (0 plaster .. 1 bare brick)."""
    n = 0.62 * vnoise(p, 0.55, seed) + 0.38 * vnoise(p, 1.3, seed + 9)
    return n + 0.2 * smooth(0.9, 0.0, p.z) + 0.05


def plaster_shader(centre, seed, patches=True):
    """Per face: plaster or bare brick (a crisp edge between them), then stains and damp per corner. patches False (the
    far model, a wall is one face): plaster with a little of the brick's colour mixed in."""
    gone = bare(centre, seed)
    brick = patches and gone > 0.68

    def sh(c):
        p = c.p
        n = vnoise(p, 0.8, seed + 31)
        streak = vnoise(Vector((p.x * 2.6, p.y * 2.6, p.z * 0.35)), 1.0, seed + 57)
        if brick:
            col = lerp3(BRICK, BRICK_DARK, 0.6 * n)
        else:
            col = lerp3(PLASTER, PLASTER_PALE, smooth(0.35, 0.75, n))
            col = lerp3(col, PLASTER_STAIN, 0.55 * smooth(0.5, 0.85, streak) + 0.3 * smooth(0.5, 0.68, gone))
            if not patches:
                col = lerp3(col, BRICK, 0.14)
        k = lerp(0.42, 1.0, smooth(0.05, 0.75, c.ao)) * lerp(0.72, 1.0, smooth(0.0, 0.8, p.z))
        return mul3(col, k)

    return sh


def roof_shader(seed, lod="near"):
    """The coarse grids of the mid and far models have most corners against the parapet: less occlusion there, so the
    middle of the roof stays as light as the near model's."""
    lo = pick(lod, 0.4, 0.78, 0.85)

    def sh(c):
        n = vnoise(c.p, 0.7, seed)
        col = lerp3(ROOF_MUD, PLASTER_PALE, 0.6 * smooth(0.4, 0.8, n))
        col = lerp3(col, PLASTER_STAIN, 0.6 * smooth(0.55, 0.85, vnoise(c.p, 0.45, seed + 5)))
        return mul3(col, lerp(lo, 1.0, smooth(0.1, 0.8, c.ao)))

    return sh


def cuts(a, b, step, fixed):
    """Grid lines from a to b: every value of `fixed` inside, the gaps filled so none is wider than `step`."""
    xs = [a] + sorted(v for v in fixed if a + 0.05 < v < b - 0.05) + [b]
    out = [a]
    for lo, hi in zip(xs, xs[1:]):
        n = max(1, math.ceil((hi - lo) / step - 0.05))
        out += [lo + (hi - lo) * (i + 1) / n for i in range(n)]
    return out


def adobe_block(geo, box, z0, top, lod, seed, parts, openings=(), roof=None, inner=False, lean=0.045, thick=0.45, step=None):
    """Four adobe walls round box (x0, x1, y0, y1) from z0 up to `top` (a height, or top(x, y)), rounded corners, leaning
    in. openings: [(side, a, b, sill, head)] with a..b along x (front, back) or y (left, right). roof: its height inside
    the parapet. inner: show the inside faces too (a ruin). parts: {side: _PART, "roof": _PART}."""
    x0, x1, y0, y1 = box
    top_fn = top if callable(top) else (lambda x, y: top)
    zmax = max(top_fn(x, y) for x in (x0, 0.5 * (x0 + x1), x1) for y in (y0, 0.5 * (y0 + y1), y1))
    st = step or pick(lod, 0.85, 1.5, 9.0)
    zst = pick(lod, 0.7, 1.4, 9.0)
    ch = pick(lod, 0.28, 0.28, 0.3)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    wob = pick(lod, 1.0, 1.0, 0.0)
    sides = {"front": ((x0, y0), (x1, y0)), "right": ((x1, y0), (x1, y1)), "back": ((x1, y1), (x0, y1)), "left": ((x0, y1), (x0, y0))}
    zs_fix = sorted({v for o in openings for v in (o[3], o[4])})
    zs = cuts(z0, zmax, zst, zs_fix)
    outline = []  # (x, y, side, t) round the block
    for name, (p, q) in sides.items():
        l = math.hypot(q[0] - p[0], q[1] - p[1])
        ux, uy = (q[0] - p[0]) / l, (q[1] - p[1]) / l
        along = lambda v, name=name, p=p, ux=ux, uy=uy: (v - p[0]) * ux if name in ("front", "back") else (v - p[1]) * uy  # noqa: E731
        fixed = [along(v) for o in openings if o[0] == name for v in (o[1], o[2])]
        for t in cuts(ch, l - ch, st, fixed):
            outline.append((p[0] + ux * t, p[1] + uy * t, name, t))
    n = len(outline)

    def place_at(x, y, z, inset=0.0):
        k = 1.0 - lean * (z - z0) / max(0.1, zmax - z0)
        hx, hy = (x1 - x0) / 2, (y1 - y0) / 2
        xx, yy = cx + (x - cx) * k * (hx - inset) / hx, cy + (y - cy) * k * (hy - inset) / hy
        q = Vector((x * 1.0, y * 1.0, z))
        return Vector((xx + wob * 0.1 * (vnoise(q, 0.7, seed + 3) - 0.5), yy + wob * 0.1 * (vnoise(q, 0.7, seed + 4) - 0.5), z))

    tops = [top_fn(x, y) + (wob * 0.22 * (vnoise(Vector((x, y, 0)), 0.8, seed + 2) - 0.5)) for x, y, _, _ in outline]
    grid, back = {}, {}

    def vid(store, i, j, inset):
        i %= n
        x, y, side, _ = outline[i]
        z = min(zs[j], tops[i])
        key = (i, round(z, 4))
        if key not in store:
            store[key] = geo.vert(place_at(x, y, z, inset), parts[side])
        return store[key]

    def opening_at(i, j):
        a, b = outline[i], outline[(i + 1) % n]
        if a[2] != b[2]:
            return None
        zc = (zs[j] + zs[j + 1]) / 2
        v = (a[0] + b[0]) / 2 if a[2] in ("front", "back") else (a[1] + b[1]) / 2
        for o in openings:
            if o[0] == a[2] and o[1] < v < o[2] and o[3] < zc < o[4]:
                return o
        return None

    def quad(ids, out, mk, nm="soft"):
        ids = [k for i, k in enumerate(ids) if k != ids[i - 1]]
        if len(ids) < 3:
            return
        centre = sum((geo.v[k] for k in ids), Vector((0, 0, 0))) / len(ids)
        sh = mk(centre)
        for k in range(1, len(ids) - 1):
            geo.tri(ids[0], ids[k], ids[k + 1], sh, nm, outward=out)

    mk_wall = lambda c: plaster_shader(c, seed, lod != "far")  # noqa: E731
    for i in range(n):
        a, b = outline[i], outline[(i + 1) % n]
        out = Vector((b[1] - a[1], a[0] - b[0], 0)).normalized()
        for j in range(len(zs) - 1):
            if opening_at(i, j):
                continue
            quad([vid(grid, i, j, 0), vid(grid, i + 1, j, 0), vid(grid, i + 1, j + 1, 0), vid(grid, i, j + 1, 0)], out, mk_wall)
            if inner:
                quad([vid(back, i, j, thick), vid(back, i + 1, j, thick), vid(back, i + 1, j + 1, thick), vid(back, i, j + 1, thick)], -out, mk_wall)
    # the top of the wall, and inside the parapet down to the roof
    J = len(zs) - 1
    tone = lambda c: plaster_shader(c, seed + 1, lod != "far")  # noqa: E731
    for i in range(n):
        o0, o1 = vid(grid, i, J, 0), vid(grid, i + 1, J, 0)
        a, b = outline[i], outline[(i + 1) % n]
        out = Vector((b[1] - a[1], a[0] - b[0], 0)).normalized()
        pa, pb = parts[a[2]], parts[b[2]]
        ia = geo.vert(place_at(a[0], a[1], tops[i], thick), pa)
        ib = geo.vert(place_at(b[0], b[1], tops[(i + 1) % n], thick), pb)
        quad([o0, o1, ib, ia], UP, tone, "flat")
        if roof is not None:
            ra, rb = geo.vert(place_at(a[0], a[1], roof, thick), pa), geo.vert(place_at(b[0], b[1], roof, thick), pb)
            quad([ia, ib, rb, ra], -out, tone, "flat")
    if roof is not None:
        hx, hy = (x1 - x0) / 2 - thick * 0.8, (y1 - y0) / 2 - thick * 0.8
        m = max(1, round(2 * hx / (st * 1.2)))
        k2 = max(1, round(2 * hy / (st * 1.2)))
        rsh = roof_shader(seed + 20, lod)
        ids = {}
        for i in range(m + 1):
            for j in range(k2 + 1):
                x, y = cx - hx + 2 * hx * i / m, cy - hy + 2 * hy * j / k2
                edge = min(i, m - i, j, k2 - j) == 0
                ids[i, j] = geo.vert((x, y, roof + (0 if edge else wob * 0.16 * (vnoise(Vector((x, y, 0)), 0.6, seed) - 0.6))), parts["roof"])
        for i in range(m):
            for j in range(k2):
                geo.tri(ids[i, j], ids[i + 1, j], ids[i + 1, j + 1], rsh, "soft", outward=UP)
                geo.tri(ids[i, j], ids[i + 1, j + 1], ids[i, j + 1], rsh, "soft", outward=UP)
        def on_roof(x, y):
            """Height of the roof's surface at (x, y), exactly on its triangles."""
            u, w = min(m - 1e-6, max(0.0, (x - cx + hx) / (2 * hx) * m)), min(k2 - 1e-6, max(0.0, (y - cy + hy) / (2 * hy) * k2))
            i, j = int(u), int(w)
            u, w = u - i, w - j
            z = lambda a, b: geo.v[ids[i + a, j + b]].z  # noqa: E731
            return z(0, 0) + u * (z(1, 0) - z(0, 0)) + w * (z(1, 1) - z(1, 0)) if u >= w else z(0, 0) + w * (z(0, 1) - z(0, 0)) + u * (z(1, 1) - z(0, 1))

        place_at.roof = on_roof
        place_at.inner = (cx - hx + 0.1, cx + hx - 0.1, cy - hy + 0.1, cy + hy - 0.1)
    # openings: the thickness of the wall and, with a roof over it, the dark inside
    for side, a, b, s0, s1 in openings:
        along_x = side in ("front", "back")
        fix = {"front": y0, "back": y1, "left": x0, "right": x1}[side]
        inw = {"front": Vector((0, 1, 0)), "back": Vector((0, -1, 0)), "left": Vector((1, 0, 0)), "right": Vector((-1, 0, 0))}[side]
        pt = (lambda v, z: place_at(v, fix, z)) if along_x else (lambda v, z: place_at(fix, v, z))
        deep = thick if inner else 0.34
        q = [pt(a, s0), pt(b, s0), pt(b, s1), pt(a, s1)]
        r = [p + inw * deep for p in q]
        mid = sum(q + r, Vector((0, 0, 0))) / 8
        for k in range(4):
            k3 = (k + 1) % 4
            idq = [geo.vert(p, parts[side]) for p in (q[k], q[k3], r[k3], r[k])]
            sh = plaster_shader(mid, seed + 2)
            geo.tri(idq[0], idq[1], idq[2], sh, "flat", outward=mid - (q[k] + q[k3]) / 2)
            geo.tri(idq[0], idq[2], idq[3], sh, "flat", outward=mid - (q[k] + q[k3]) / 2)
        if not inner:
            idr = [geo.vert(p, parts[side]) for p in r]
            geo.tri(idr[0], idr[1], idr[2], flat(DARK), "flat", outward=-inw)
            geo.tri(idr[0], idr[2], idr[3], flat(DARK), "flat", outward=-inw)
    return place_at


LIME = hexc("#cdbb9b")
MUD_DARK = hexc("#7a5c3c")
DRIFT = hexc("#c9a875")
REED = hexc("#9c7f4e")


def worn_roof(geo, lod, at, seed, part, patches, cracks, drifts, holes=()):
    """What years without care do to a mud roof, laid on the surface of adobe_block's roof (at.roof):
    patches: [(x, y, rx, ry, kind)], "lime" (a mended place, pale), "mud" (the plaster is washed off) or "reed" (washed off down
    to the mat under the mud: stripes); cracks: [[(x, y), ..]]; drifts: [(x, y, dx, dy, length, width, height)], sand blown
    against the parapet (x, y on the parapet, dx, dy the direction along it); holes: [(x, y, r)], fallen in, beams bare."""
    x0, x1, y0, y1 = at.inner
    lift = pick(lod, 0.03, 0.045, 0.06)
    clampx, clampy = (lambda v: min(x1, max(x0, v))), (lambda v: min(y1, max(y0, v)))

    def pt(x, y, dz):
        x, y = clampx(x), clampy(y)
        return Vector((x, y, at.roof(x, y) + dz))

    def tone(col, lo=0.7):
        return lambda c: mul3(col, lerp(lo, 1.0, smooth(0.1, 0.8, c.ao)) * lerp(0.9, 1.08, vnoise(c.p, 2.1, seed)))

    def blob(x, y, rx, ry, sh, dz, n, grow=1.0, flat_z=None):
        ring = []
        for k in range(n):
            a = TAU * k / n
            j = lerp(0.7, 1.2, hash01(int(x * 10) + 90, int(y * 10) + 90, k * (1 if n > 8 else 2), seed)) * grow
            p = pt(x + math.cos(a) * rx * j, y + math.sin(a) * ry * j, dz)
            ring.append(geo.vert(p, part))
        mid = geo.vert(pt(x, y, dz), part)
        for k in range(n):
            geo.tri(ring[k], ring[(k + 1) % n], mid, sh, "flat", outward=UP)
        return ring

    n = pick(lod, 12, 8, 6)
    for x, y, rx, ry, kind in patches:
        if kind == "lime":
            blob(x, y, rx, ry, tone(LIME), lift, n)
            continue
        if lod == "near":
            blob(x, y, rx, ry, tone(PLASTER_STAIN), lift * 0.7, n, 1.16)  # the broken edge of the plaster round it
        blob(x, y, rx, ry, tone(MUD_DARK), lift, n)
        if kind == "reed" and lod != "far":
            m = pick(lod, 7, 4, 0)
            for i in range(m):
                v = (i + 0.5) / m * 2 - 1
                half = rx * 0.82 * math.sqrt(max(0.05, 1 - v * v)) * lerp(0.8, 1.05, hash01(i, seed))
                a, b = pt(x - half, y + v * ry * 0.82, lift + 0.03), pt(x + half, y + v * ry * 0.82, lift + 0.03)
                board(geo, a, b, ry * 1.1 / m, 0.04, UP, part, tone(mul3(REED, lerp(0.8, 1.2, hash01(i, seed, 2)))))
    for x, y, rad in holes:
        blob(x, y, rad * 1.25, rad * 1.25, tone(MUD_DARK), lift, n)
        blob(x, y, rad, rad, lambda c: DARK, lift + 0.03, n)
        if lod != "far":
            for i, v in enumerate((-0.45, 0.35)):
                log_prism(geo, pt(x - rad * 1.15, y + v * rad, 0.04), pt(x + rad * 1.15, y + v * rad + 0.1, 0.0), 0.075, part, timber(1.2, pale=True), timber(1.3), sides=5)
    if lod != "far":
        w0 = pick(lod, 0.05, 0.075, 0)
        for path in cracks:
            for i, (a, b) in enumerate(zip(path, path[1:])):
                a, b = pt(*a, lift + 0.025), pt(*b, lift + 0.025)
                d = (b - a).normalized()
                s = Vector((-d.y, d.x, 0))
                wa, wb = w0 * (1 - 0.75 * i / (len(path) - 1)), w0 * (1 - 0.75 * (i + 1) / (len(path) - 1))
                q = [geo.vert(p, part) for p in (a - s * wa, a + s * wa, b + s * wb, b - s * wb)]
                sh = lambda c: mul3(MUD_DARK, 0.45)  # noqa: E731
                geo.tri(q[0], q[1], q[2], sh, "flat", outward=UP)
                geo.tri(q[0], q[2], q[3], sh, "flat", outward=UP)
    for x, y, dx, dy, length, width, height in drifts:
        # a wedge against the parapet: crest along it, running out over the roof to a wavy edge
        ix, iy = (0.0, 1.0 if y < (y0 + y1) / 2 else -1.0) if dx else (1.0 if x < (x0 + x1) / 2 else -1.0, 0.0)
        m = pick(lod, 7, 4, 3)
        sand = lambda c: mul3(lerp3(DRIFT, ROOF_MUD, 0.5 * vnoise(c.p, 1.4, seed)), lerp(0.72, 1.06, smooth(0.1, 0.7, c.ao)))  # noqa: E731
        rows = []
        for i in range(m + 1):
            u = i / m
            bump = math.sin(math.pi * u) ** 0.7
            px, py = x + dx * length * (u - 0.5), y + dy * length * (u - 0.5)
            run = width * bump * lerp(0.75, 1.2, hash01(i, seed, 7))
            rows.append([geo.vert(pt(px + ix * run * f, py + iy * run * f, dz), part)
                         for f, dz in ((0.0, height * bump + 0.02), (0.45, height * bump * 0.5 + 0.03), (1.0, 0.02))])
        for a, b in zip(rows, rows[1:]):
            for k in range(2):
                geo.tri(a[k], a[k + 1], b[k + 1], sand, "soft", outward=UP)
                geo.tri(a[k], b[k + 1], b[k], sand, "soft", outward=UP)


def far_bricks(geo, at, box, seed, part, openings, z_lo, z_hi, limit=9):
    """The far model's bare places: brick-coloured quads where the near and mid walls have lost their plaster."""
    x0, x1, y0, y1 = box
    found = []
    for side, fix, a0, a1, out in (("front", y0, x0, x1, (0, -1, 0)), ("back", y1, x0, x1, (0, 1, 0)), ("left", x0, y0, y1, (-1, 0, 0)), ("right", x1, y0, y1, (1, 0, 0))):
        m, k = max(1, round((a1 - a0 - 0.8) / 1.1)), max(1, round((z_hi - z_lo) / 0.75))
        for i in range(m):
            for j in range(k):
                v0, v1 = lerp(a0 + 0.4, a1 - 0.4, i / m), lerp(a0 + 0.4, a1 - 0.4, (i + 1) / m)
                w0, w1 = lerp(z_lo, z_hi, j / k), lerp(z_lo, z_hi, (j + 1) / k)
                if any(o[0] == side and v0 < o[2] and v1 > o[1] and w0 < o[4] and w1 > o[3] for o in openings):
                    continue
                pt = (lambda v, z, fix=fix: at(v, fix, z)) if side in ("front", "back") else (lambda v, z, fix=fix: at(fix, v, z))
                found.append((bare(pt((v0 + v1) / 2, (w0 + w1) / 2), seed), pt, v0, v1, w0, w1, Vector(out)))
    found.sort(key=lambda f: -f[0])
    for gone, pt, v0, v1, w0, w1, out in found[:limit]:
        if gone < 0.6:
            break
        q = [geo.vert(p + out * 0.05, part) for p in (pt(v0, w0), pt(v1, w0 + 0.1), pt(v1 - 0.15, w1), pt(v0 + 0.1, w1 - 0.08))]
        geo.tri(q[0], q[1], q[2], flat(BRICK), "flat", outward=out)
        geo.tri(q[0], q[2], q[3], flat(BRICK), "flat", outward=out)


def bricks_on(geo, rng, place_at, box, side, seed, part, z_hi, openings=(), limit=60, z_lo=0.15):
    """The courses that show where the plaster is gone: single bricks standing a little proud of the wall."""
    x0, x1, y0, y1 = box
    along_x = side in ("front", "back")
    a0, a1 = (x0, x1) if along_x else (y0, y1)
    fix = {"front": y0, "back": y1, "left": x0, "right": x1}[side]
    out = {"front": Vector((0, -1, 0)), "back": Vector((0, 1, 0)), "left": Vector((-1, 0, 0)), "right": Vector((1, 0, 0))}[side]
    t = Vector((1, 0, 0)) if along_x else Vector((0, 1, 0))
    done = 0
    h, w = 0.2, 0.46
    row = 0
    z = z_lo
    while z < z_hi - h and done < limit:
        v = a0 + 0.45 + (0.23 if row % 2 else 0.0)
        while v < a1 - 0.45:
            p = place_at(v, fix, z + h / 2) if along_x else place_at(fix, v, z + h / 2)
            blocked = any(o[0] == side and o[1] - 0.3 < v < o[2] + 0.3 and o[3] - 0.15 < z < o[4] + 0.3 for o in openings)
            if not blocked and bare(p, seed) > 0.66 and rng.random() < 0.8 and done < limit:
                d = rng.uniform(0.03, 0.08)
                c = p + out * (d - 0.06)
                tone = lerp3(BRICK, BRICK_DARK, rng.random() * 0.7)
                sh = flat(mul3(tone, rng.uniform(0.95, 1.2)), 0.4)
                e = [c + t * sx * (w / 2 - 0.02) + UP * sz * (h / 2 - 0.018) for sz in (-1, 1) for sx in (-1, 1)]
                f = [p_ + out * 0.06 for p_ in e]
                ids = [geo.vert(q, part) for q in f]
                geo.tri(ids[0], ids[1], ids[3], sh, "flat", outward=out)
                geo.tri(ids[0], ids[3], ids[2], sh, "flat", outward=out)
                for (i, j, dd) in ((2, 3, UP), (0, 2, -t), (1, 3, t)):
                    ids = [geo.vert(q, part) for q in (f[i], f[j], e[j], e[i])]
                    geo.tri(ids[0], ids[1], ids[2], sh, "flat", outward=dd)
                    geo.tri(ids[0], ids[2], ids[3], sh, "flat", outward=dd)
                done += 1
            v += w
        z += h
        row += 1


def beams_out(geo, rng, lod, xs, y, z, out, part, r=0.11, reach=0.6):
    """Roof beams sticking out of a wall at y (front or back)."""
    for x in xs:
        l = reach * rng.uniform(0.7, 1.15)
        z_ = z + rng.uniform(-0.04, 0.04)
        sh = timber(rng.uniform(0.85, 1.15))
        if lod == "far":
            box_at(geo, (x, y + out * l / 2, z_), (0.22, l + 0.2, 0.2), part, sh)
        else:
            log_prism(geo, (x, y - out * 0.15, z_), (x + rng.uniform(-0.05, 0.05), y + out * l, z_ - 0.02), r * rng.uniform(0.85, 1.15), part, sh,
                      timber(1.25, pale=True), sides=pick(lod, 6, 5, 4))


def lintel(geo, rng, a, b, y, z, part, out=-1.0):
    sh = timber(rng.uniform(0.9, 1.1))
    board(geo, (a - 0.3, y + out * 0.02, z + 0.1), (b + 0.32, y + out * 0.02, z + 0.12 + rng.uniform(-0.03, 0.03)), 0.24, 0.22, (0, out, 0), part, sh)


def plank_door(geo, rng, lod, a, b, y, z0, z1, part, colour, ajar=0.0):
    """A door of upright planks, hinged at a, standing open by `ajar` radians (outwards, -Y)."""
    w = b - a
    m = Matrix.Rotation(-ajar, 3, "Z")
    n = pick(lod, 4, 2, 1)
    for i in range(n):
        c = Vector((w * (i + 0.5) / n, 0, (z1 - z0) / 2 + (rng.uniform(-0.05, 0.02) if n > 1 else 0)))
        tone = mul3(colour, rng.uniform(0.8, 1.15))
        box_at(geo, Vector((a, y, z0)) + m @ c, (w / n - 0.03, 0.07, z1 - z0 - 0.08), part, flat(tone, 0.35), m)
    if lod == "near":
        for z in (0.25, 0.75):
            box_at(geo, Vector((a, y, z0)) + m @ Vector((w / 2, -0.06, (z1 - z0) * z)), (w - 0.1, 0.06, 0.14), part, timber(0.9), m)


def pot(geo, at, size, part, rng, lod):
    """A clay jar: rings of 7."""
    prof = [(0.22, 0.0), (0.42, 0.28), (0.4, 0.55), (0.2, 0.78), (0.26, 0.9)] if lod == "near" else [(0.25, 0.0), (0.42, 0.4), (0.22, 0.85)]
    n = pick(lod, 7, 5, 4)
    sh = flat(mul3(POT, rng.uniform(0.85, 1.15)), 0.35)
    rings = [[geo.vert(Vector(at) + Vector((math.cos(TAU * k / n) * r, math.sin(TAU * k / n) * r, z)) * size, part) for k in range(n)] for r, z in prof]
    for lo, hi, (_, za), (_, zb) in zip(rings, rings[1:], prof, prof[1:]):
        ctr = Vector(at) + Vector((0, 0, (za + zb) / 2)) * size
        for k in range(n):
            k2 = (k + 1) % n
            geo.tri(lo[k], lo[k2], hi[k2], sh, "round", centre=ctr)
            geo.tri(lo[k], hi[k2], hi[k], sh, "round", centre=ctr)
    m = geo.vert(Vector(at) + Vector((0, 0, prof[-1][1] - 0.12)) * size, part)
    for k in range(n):
        geo.tri(rings[-1][k], rings[-1][(k + 1) % n], m, flat(DARK), "flat", outward=UP)


def rubble_heap(geo, rng, lod, at, rx, ry, h, part, count, box=None):
    """A mound of fallen mud with broken bricks and lumps on it."""
    cx, cy = at
    rings = pick(lod, 3, 2, 1)
    n = pick(lod, 11, 8, 6)
    seed = int(cx * 10 + 500) + int(cy * 10 + 500)

    def hz(x, y, f):
        return h * (1 - f) ** 0.9 * lerp(0.65, 1.2, vnoise(Vector((x, y, 0)), 1.1, seed)) - 0.12 * f

    def sh(c):
        col = lerp3(ROOF_MUD, BRICK, 0.6 * vnoise(c.p, 1.2, seed))
        return mul3(col, lerp(0.45, 1.0, smooth(0.05, 0.8, c.ao)) * lerp(0.85, 1.08, hash01(c.face, 5)))

    top = geo.vert((cx, cy, hz(cx, cy, 0)), part)
    prev = None
    for r in range(1, rings + 1):
        f = r / rings
        ring = []
        for k in range(n):
            a = TAU * k / n
            j = lerp(0.82, 1.12, hash01(k, r, seed))
            x, y = cx + math.cos(a) * rx * f * j, cy + math.sin(a) * ry * f * j
            ring.append(geo.vert((x, y, hz(x, y, f)), part))
        for k in range(n):
            k2 = (k + 1) % n
            if prev is None:
                geo.tri(top, ring[k], ring[k2], sh, "flat", outward=UP)
            else:
                geo.tri(prev[k], ring[k], ring[k2], sh, "flat", outward=UP)
                geo.tri(prev[k], ring[k2], prev[k2], sh, "flat", outward=UP)
        prev = ring
    for i in range(pick(lod, count, count // 3, 0)):
        a, f = rng.uniform(0, TAU), rng.random() ** 0.6
        x, y = cx + math.cos(a) * rx * f * 1.1, cy + math.sin(a) * ry * f * 1.1
        s = rng.uniform(0.7, 1.25)
        tone = lerp3(BRICK, PLASTER, rng.random() * 0.8)
        rot = Matrix.Rotation(rng.uniform(0, TAU), 3, "Z") @ Matrix.Rotation(rng.uniform(-0.5, 0.5), 3, "X") @ Matrix.Rotation(rng.uniform(-0.4, 0.4), 3, "Y")
        box_at(geo, (x, y, max(0.04, hz(x, y, min(1, f)) + 0.05)), (0.46 * s, 0.26 * s, 0.2 * s), part, flat(tone, 0.4), rot)


def awning(geo, rng, lod, a, b, y, z, reach, part, foot=0.0):
    """A torn cloth over the door on two crooked poles."""
    nx, ny = pick(lod, 6, 3, 1), pick(lod, 3, 2, 1)
    pts = {}
    for i in range(nx + 1):
        for j in range(ny + 1):
            u, v = i / nx, j / ny
            sag = 0.22 * math.sin(math.pi * u) * v + 0.16 * math.sin(math.pi * v)
            x = lerp(a, b, u)
            hang = 0.16 * hash01(i, 3) if j == ny and lod == "near" else 0.0
            pts[i, j] = Vector((x, y - reach * v, z - 0.55 * v - sag - hang))

    def sh_of(i):
        col = CLOTH if i % 2 == 0 else CLOTH_PALE
        return lambda c: mul3(col, lerp(0.5, 1.0, smooth(0.05, 0.7, c.ao)) * lerp(0.85, 1.05, vnoise(c.p, 1.5, 4)))

    for i in range(nx):
        for j in range(ny):
            if lod == "near" and (i, j) in ((4, 2), (1, 2)):
                continue  # torn away
            for up in (1, -1):
                ids = [geo.vert(pts[k] + UP * 0.012 * up, part) for k in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
                geo.tri(ids[0], ids[1], ids[2], sh_of(i), "flat", outward=UP * up)
                geo.tri(ids[0], ids[2], ids[3], sh_of(i), "flat", outward=UP * up)
    if lod != "far":
        for x in (a + 0.05, b - 0.05):
            log_prism(geo, (x + 0.06, y - reach + 0.04, foot - 0.1), (x, y - reach + 0.02, z - 0.5), 0.06, part, timber(1.0), timber(1.2), sides=5)


HOUSE_PARTS = {"front": 1, "back": 2, "left": 3, "right": 4, "roof": 5, "door": 6, "window": 7, "beams": 8, "bricks": 9, "room_front": 10,
               "room_back": 11, "room_left": 12, "room_right": 13, "clutter": 14, "rubble": 15}
ROOM_PARTS = {"front": 10, "back": 11, "left": 12, "right": 13, "roof": 5}


def house_a(kind, lod):
    P = HOUSE_PARTS
    geo = Geo()
    rng = random.Random(5101)
    box = (-4.15, 4.15, -3.05, 3.05)
    opens = [("front", -0.55, 0.65, 0.0, 2.15), ("front", -3.0, -2.1, 1.05, 2.0), ("front", 2.1, 3.0, 1.05, 2.0),
             ("right", -0.6, 0.3, 1.1, 2.0), ("left", 0.4, 1.3, 1.1, 2.0)]
    if lod == "far":
        opens = opens[:3]
    at = adobe_block(geo, box, -0.3, lambda x, y: 3.82 + 0.12 * math.sin(x * 0.9) - 0.55 * smooth(2.2, 4.4, x) * smooth(0.5, -3.0, y), lod, 611, P, opens, roof=3.2)
    beams_out(geo, rng, lod, [-3.4, -2.3, -1.2, -0.1, 1.0, 2.1] if lod != "far" else [-2.9, -1.0, 1.0], -2.95, 2.95, -1, P["beams"])
    if lod == "near":
        beams_out(geo, rng, lod, [-3.2, -1.6, 0.0, 1.6, 3.2], 2.95, 2.95, 1, P["beams"], reach=0.45)
        for side, hi in (("front", 3.2), ("right", 3.2), ("left", 3.4), ("back", 3.4)):
            bricks_on(geo, rng, at, box, side, 611, P["bricks"], hi, opens, limit=26 if side == "front" else 16)
    if lod != "far":
        for o in opens[:3]:
            lintel(geo, rng, o[1], o[2], -3.0, o[4], P["door"] if o[3] == 0 else P["window"])
        # shutters: one open, one hanging, in an old blue
        for x, tilt in ((-3.2, 0.0), (3.22, 0.18)):
            box_at(geo, (x, -3.1, 1.5), (0.42, 0.06, 0.92), P["window"], flat(mul3(BLUE_WOOD, 1.1), 0.4), Matrix.Rotation(tilt, 3, "Y"))
        pot(geo, (-1.25, -3.45, 0), 0.75, P["clutter"], rng, lod)
        pot(geo, (-1.8, -3.35, 0), 0.5, P["clutter"], rng, lod)
        # on the roof: a hatch with a ladder, a mat and a jar
        box_at(geo, (2.2, 1.2, 3.32), (1.3, 1.1, 0.3), P["roof"], flat(mul3(ROOF_MUD, 0.95)))
        box_at(geo, (2.2, 1.2, 3.5), (0.9, 0.75, 0.06), P["roof"], flat(DARK))
        for dx in (-0.22, 0.22):
            board(geo, (2.2 + dx, 1.1, 3.3), (2.2 + dx, 1.75, 4.04), 0.08, 0.06, (1, 0, 0), P["clutter"], timber(1.2, pale=True))
        for k in range(4):
            board(geo, (1.94, 1.27 + 0.15 * k, 3.46 + 0.16 * k), (2.46, 1.27 + 0.15 * k, 3.46 + 0.16 * k), 0.07, 0.05, (0, 1, 0), P["clutter"], timber(1.1, pale=True))
        pot(geo, (-3.1, 2.0, 3.2), 0.62, P["clutter"], rng, lod)
    if lod == "mid":
        for side in ("front", "right", "back"):
            bricks_on(geo, random.Random(51), at, box, side, 611, P["bricks"], 3.2, opens, limit=5)
    if lod == "far":
        far_bricks(geo, at, box, 611, P["bricks"], opens, 0.1, 3.5)
        box_at(geo, (-3.2, -3.1, 1.5), (0.42, 0.08, 0.92), P["window"], flat(mul3(BLUE_WOOD, 1.1), 0.4))
        box_at(geo, (2.2, 1.2, 3.36), (1.3, 1.1, 0.36), P["clutter"], flat(mul3(ROOF_MUD, 0.8)))
    worn_roof(geo, lod, at, 11, P["roof"],
              [(-2.2, -1.2, 1.15, 0.75, "mud"), (0.6, 1.0, 0.95, 0.6, "lime"), (1.9, -1.35, 0.9, 0.62, "reed"), (-0.75, 0.2, 0.5, 0.42, "lime"), (-2.5, 1.0, 0.6, 0.45, "mud")],
              [[(-3.5, 0.6), (-2.7, 0.15), (-1.9, 0.3), (-1.1, -0.45), (-0.2, -0.35), (0.5, -0.9)], [(-0.2, -0.35), (0.1, 0.35), (-0.1, 1.2), (0.3, 2.3)],
               [(3.3, 0.2), (2.6, -0.15), (1.7, 0.1), (0.9, -0.1)]],
              [(-3.6, -1.0, 0, 1, 3.4, 1.0, 0.36), (1.2, -2.5, 1, 0, 3.6, 0.8, 0.3)])
    plank_door(geo, rng, lod, -0.5, 0.6, -2.95, -0.02, 2.12, P["door"], BLUE_WOOD, 0.6 if lod != "far" else 0.0)
    rubble_heap(geo, rng, lod, (3.6, -3.0), 0.95, 0.6, 0.55, P["rubble"], 12)
    return [(kind, geo, Vector((0, 0, 0)))]


def house_b(kind, lod):
    P = HOUSE_PARTS
    geo = Geo()
    rng = random.Random(5202)
    box = (-3.15, 2.35, -3.0, 3.05)
    opens = [("front", -2.0, -0.85, 0.0, 2.15), ("front", 0.5, 1.4, 1.05, 2.0), ("left", -1.2, -0.3, 1.1, 2.0)]
    room = (-3.0, 1.4, -0.35, 2.95)
    r_opens = [("front", -0.5, 0.5, 3.3, 5.1), ("front", -2.3, -1.6, 4.1, 4.8), ("left", 1.0, 1.7, 4.1, 4.8)]
    if lod == "far":
        opens, r_opens = opens[:2], r_opens[:1]
    at = adobe_block(geo, box, -0.3, lambda x, y: 3.72 + 0.1 * math.sin(x * 1.1 + 1), lod, 747, P, opens, roof=3.15)
    at2 = adobe_block(geo, room, 3.1, lambda x, y: 5.88 + 0.12 * math.sin(x * 1.3) - 0.5 * smooth(0.2, 1.6, x) * smooth(1.0, 3.0, y), lod, 808,
                      ROOM_PARTS, r_opens, roof=5.4, thick=0.38, lean=0.04)
    beams_out(geo, rng, lod, [-2.5, -1.4, -0.3, 0.8, 1.8] if lod != "far" else [-2.2, 0.0, 1.6], -2.9, 2.85, -1, P["beams"])
    beams_out(geo, rng, lod, [-2.6, -1.75, -0.9, -0.05, 0.8] if lod != "far" else [-2.0, 0.4], -0.3, 5.15, -1, P["beams"], r=0.09, reach=0.45)
    if lod == "near":
        for side, hi in (("front", 3.1), ("left", 3.3), ("back", 3.3)):
            bricks_on(geo, rng, at, box, side, 747, P["bricks"], hi, opens, limit=20)
        for side in ("front", "right", "left"):
            bricks_on(geo, rng, at2, room, side, 808, P["bricks"], 5.7, r_opens, limit=14, z_lo=3.5)
    # the outside stair up the right wall to the roof terrace
    steps = pick(lod, 9, 6, 3)
    sh = roof_shader(33)
    for i in range(steps):
        u0, u1 = i / steps, (i + 1) / steps
        y0, y1 = lerp(-2.9, 2.3, u0), lerp(-2.9, 2.3, u1)
        z = lerp(0.0, 3.2, u1)
        add_box(geo, [Vector(p) for p in ((2.2, y0, -0.3), (3.3, y0, -0.3), (3.3, y1, -0.3), (2.2, y1, -0.3), (2.2, y0, z), (3.26, y0, z), (3.26, y1, z), (2.2, y1, z))],
                P["right"], plaster_like(sh, 747))
    box_at(geo, (2.75, 2.62, 1.45), (1.08, 0.7, 3.5), P["right"], plaster_like(sh, 748))
    if lod != "far":
        for o in opens[:2]:
            lintel(geo, rng, o[1], o[2], -2.95, o[4], P["door"] if o[3] == 0 else P["window"])
        for o in r_opens[:2]:
            lintel(geo, rng, o[1], o[2], -0.32, o[4], P["room_front"])
        box_at(geo, (0.28, -3.06, 1.5), (0.42, 0.06, 0.92), P["window"], flat(mul3(BLUE_WOOD, 1.05), 0.4), Matrix.Rotation(-0.1, 3, "Y"))
        pot(geo, (1.75, -2.2, 3.15), 0.66, P["clutter"], rng, lod)
        pot(geo, (1.2, -2.45, 3.15), 0.48, P["clutter"], rng, lod)
        pot(geo, (1.95, -3.2, 0), 0.7, P["clutter"], rng, lod)
    if lod == "mid":
        for side in ("front", "left", "back"):
            bricks_on(geo, random.Random(52), at, box, side, 747, P["bricks"], 3.1, opens, limit=4)
    if lod == "far":
        far_bricks(geo, at, box, 747, P["bricks"], opens, 0.1, 3.3, limit=6)
        far_bricks(geo, at2, room, 808, P["bricks"], r_opens, 3.8, 5.5, limit=4)
        box_at(geo, (0.28, -3.06, 1.5), (0.42, 0.08, 0.92), P["window"], flat(mul3(BLUE_WOOD, 1.05), 0.4))
    worn_roof(geo, lod, at2, 12, P["roof"], [(-1.55, 1.75, 0.75, 0.6, "mud"), (0.15, 0.9, 0.62, 0.5, "lime"), (-1.7, 0.6, 0.45, 0.36, "reed")],
              [[(-2.4, 1.0), (-1.6, 1.15), (-0.9, 0.8), (-0.3, 1.3), (0.5, 1.5), (0.9, 2.1)], [(-0.3, 1.3), (-0.4, 1.9), (0.0, 2.5)]],
              [(0.95, 1.5, 0, 1, 2.0, 0.65, 0.26)])
    worn_roof(geo, lod, at, 13, P["roof"], [(0.75, -1.4, 0.8, 0.5, "mud"), (-0.1, -2.1, 0.5, 0.3, "lime")] + ([(1.75, 0.9, 0.3, 0.8, "mud")] if lod != "far" else []),
              [[(-0.6, -0.9), (0.0, -1.3), (0.3, -1.9), (0.9, -2.4)]], [(-1.6, -2.5, 1, 0, 2.0, 0.6, 0.24)])
    awning(geo, rng, lod, -2.75, -0.75, -0.4, 4.95, 1.75, P["clutter"], foot=3.15)
    plank_door(geo, rng, lod, -1.95, -0.9, -2.88, -0.02, 2.12, P["door"], mul3(TIMBER_PALE, 1.0), 0.25 if lod != "far" else 0.0)
    rubble_heap(geo, rng, lod, (-3.1, 2.2), 0.5, 0.9, 0.5, P["rubble"], 8)
    return [(kind, geo, Vector((0, 0, 0)))]


def plaster_like(_, seed):
    """The plaster of a wall on a loose block (a stair): per corner only."""

    def sh(c):
        n = vnoise(c.p, 0.9, seed)
        col = lerp3(PLASTER, PLASTER_PALE, n) if c.fn.z < 0.5 else lerp3(ROOF_MUD, PLASTER_PALE, n)
        return mul3(col, lerp(0.45, 1.0, smooth(0.05, 0.75, c.ao)) * lerp(0.75, 1.0, smooth(0.0, 0.8, c.p.z)))

    return sh


def house_ruin(kind, lod):
    P = HOUSE_PARTS
    geo = Geo()
    rng = random.Random(5303)
    box = (-4.15, 4.15, -3.05, 3.05)
    opens = [("front", -2.6, -1.45, 0.0, 2.1), ("back", -1.0, -0.1, 1.05, 1.95), ("left", -0.6, 0.3, 1.1, 1.95)]

    def top(x, y):
        d = (x + 4.15) / 8.3 * 0.75 + (3.05 - y) / 6.1 * 0.55  # 0 at the back-left corner, 1.3 at the front-right
        jag = 0.55 * (vnoise(Vector((x, y, 0)), 0.9, 17) - 0.5)
        h = lerp(3.15, 0.35, smooth(0.35, 1.12, d + 0.1 * math.sin(3 * x + y))) + jag * smooth(0.2, 0.6, d)
        if -3.0 < x < -1.0 and y < -2.5:
            h = max(h, 2.5)  # the doorway still stands
        return min(3.0, max(0.25, h))

    at = adobe_block(geo, box, -0.3, top, lod, 913, P, opens if lod != "far" else opens[:1], inner=True, thick=0.5, step=pick(lod, 0.62, 1.1, 2.1))
    floor = roof_shader(71, lod)
    n, m = pick(lod, (7, 5), (4, 3), (2, 2))
    ids = {(i, j): geo.vert((-3.8 + 7.6 * i / n, -2.75 + 5.5 * j / m, 0.05 + (0.16 * vnoise(Vector((i, j, 0)), 0.9, 3) if lod != "far" else 0)), 5) for i in range(n + 1) for j in range(m + 1)}
    for i in range(n):
        for j in range(m):
            geo.tri(ids[i, j], ids[i + 1, j], ids[i + 1, j + 1], floor, "soft", outward=UP)
            geo.tri(ids[i, j], ids[i + 1, j + 1], ids[i, j + 1], floor, "soft", outward=UP)
    # what is left of the roof: beams on the back-left corner, some fallen with one end on the wall
    sh = timber(1.0)
    cap = timber(1.3, pale=True)
    sd = pick(lod, 6, 5, 4)
    for i, x in enumerate((-3.4, -2.6, -1.8)):
        if lod == "far" and i == 1:
            continue
        log_prism(geo, (x, -2.9 if i == 0 else rng.uniform(-0.6, 0.6), 2.5 if i == 0 else 2.42), (x, 3.3, 2.62), 0.12, P["beams"], sh, cap, sides=sd)
    if lod != "far":
        # a scrap of the roof's matting on them
        for (x, y) in ((-3.2, 2.2), (-3.3, 1.3), (-2.4, 2.3)):
            box_at(geo, (x, y, 2.8), (0.95, 0.95, 0.12), P["roof"], flat(mul3(ROOF_MUD, rng.uniform(0.85, 1.05))), Matrix.Rotation(rng.uniform(-0.12, 0.12), 3, "Y"))
    for a, b in (((-0.6, 2.7, 2.2), (0.9, -1.2, 0.35)), ((0.6, 2.7, 1.7), (2.6, 0.1, 0.3)), ((2.0, -2.0, 0.4), (4.6, -3.2, 0.1)))[:pick(lod, 3, 3, 2)]:
        log_prism(geo, a, b, 0.12, P["beams"], sh, cap, sides=sd)
    rubble_heap(geo, rng, lod, (2.6, -2.2), 2.1, 1.35, 0.85, P["rubble"], 30)
    rubble_heap(geo, rng, lod, (0.4, 1.6), 1.5, 1.1, 0.6, P["rubble"], 16)
    if lod != "far":
        lintel(geo, rng, -2.6, -1.45, -3.0, 2.1, P["door"])
        pot(geo, (-3.2, -0.2, 0.1), 0.75, P["clutter"], rng, lod)
    if lod == "near":
        # the fallen door lies in front
        m3 = Matrix.Rotation(0.5, 3, "Z") @ Matrix.Rotation(0.08, 3, "X")
        for i in range(4):
            box_at(geo, Vector((-0.7, -3.35, 0.12)) + m3 @ Vector((-0.4 + 0.27 * i, 0, 0)), (0.25, 1.0, 0.07), P["door"], flat(mul3(BLUE_WOOD, rng.uniform(0.85, 1.15)), 0.4), m3)
        for side in ("front", "back", "left", "right"):
            bricks_on(geo, rng, at, box, side, 913, P["bricks"], 2.3 if side in ("left", "back") else 0.9, opens, limit=18)
    else:
        m3 = Matrix.Rotation(0.5, 3, "Z") @ Matrix.Rotation(0.08, 3, "X")
        box_at(geo, (-0.7, -3.35, 0.12), (1.05, 1.0, 0.08), P["door"], flat(BLUE_WOOD, 0.4), m3)
        if lod == "mid":
            for side, hi in (("left", 2.3), ("back", 2.3), ("front", 0.9)):
                bricks_on(geo, random.Random(53), at, box, side, 913, P["bricks"], hi, opens, limit=5)
        else:
            far_bricks(geo, at, (-4.15, 1.0, -3.05, 3.05), 913, P["bricks"], opens, 0.1, 2.2, limit=6)
            pot(geo, (-3.2, -0.2, 0.1), 0.75, P["clutter"], rng, lod)
    # height 3: the top row is clamped to it
    return [(kind, geo, Vector((0, 0, 0)))]


# ---------------------------------------------------------------------------
# Lighthouse
# ---------------------------------------------------------------------------
#
# A white tower with two weathered red bands on an octagonal foot; plaster gone in patches down to the stone, rust running
# down from the gallery. The head (gallery, rail, lantern, dome) is a Sculta part (tools/sculta/props/lighthouse_head*).

WHITE = hexc("#cfc6b4")
WHITE_PALE = hexc("#ded7c8")
RED = hexc("#8d3323")
RED_PALE = hexc("#a65a41")
STONE = hexc("#8d7f69")
STONE_DARK = hexc("#665a48")
RUST = hexc("#74452a")
RUST_DARK = hexc("#3f281c")
RUST_LIGHT = hexc("#96623a")
GLASS_DARK = hexc("#1b2729")
GLASS_LIT = hexc("#6f8a86")
PROP_SCULTA = os.path.join(kit.ROOT, "tools", "sculta", "props")


def weathered(base, pale, seed, stain=RUST, amount=0.5, lo=0.42):
    """Old paint: paler where the sun bleached it, stains running down."""

    def sh(c):
        p = c.p
        col = lerp3(base, pale, smooth(0.35, 0.75, vnoise(p, 0.7, seed)))
        run = vnoise(Vector((p.x * 2.4, p.y * 2.4, p.z * 0.3)), 1.0, seed + 3)
        col = lerp3(col, stain, amount * smooth(0.52, 0.85, run))
        return mul3(col, lerp(lo, 1.0, smooth(0.05, 0.75, c.ao)))

    return sh


def rusty(seed, tone=1.0):
    def sh(c):
        n = vnoise(c.p, 1.1, seed)
        col = lerp3(RUST_DARK, RUST, smooth(0.2, 0.55, n)) if n < 0.55 else lerp3(RUST, RUST_LIGHT, smooth(0.55, 0.9, n))
        return mul3(col, tone * lerp(0.35, 1.05, smooth(0.05, 0.8, c.ao)))

    return sh


def sculta_into(geo, name, place, tones, nmode="flat"):
    """Add the Sculta part tools/sculta/props/<name>.glb with every point through `place`."""
    import tanks  # its reader; the module is only loaded for the kinds that have such a part

    for mat, pos, tris in tanks.sculta_part(name, PROP_SCULTA):
        part_s, _, tone = mat.partition("_")
        world = [place(Vector(p)) for p in pos]
        round_ = tone in ("dome", "funnel", "stone")
        ids = [geo.vert(p, int(part_s[1:])) for p in world] if round_ else None
        for t in tris:
            if (world[t[1]] - world[t[0]]).cross(world[t[2]] - world[t[0]]).length < 1e-7:
                continue
            q = [ids[k] for k in t] if round_ else [geo.vert(world[k], int(part_s[1:])) for k in t]
            geo.tri(q[0], q[1], q[2], tones[tone], "soft" if round_ else nmode)


def lathe(geo, prof, n, part, shade, phase=0.0, nmode="round", wob=0.0, seed=1):
    """A round wall through prof [(r, z)], outside faces only; shade(centre of the face) gives its shader."""
    rings = []
    for j, (r, z) in enumerate(prof):
        ring = []
        for k in range(n):
            a = phase + TAU * k / n
            q = Vector((math.cos(a) * r, math.sin(a) * r, z))
            ring.append(geo.vert(q * 1.0 + Vector((math.cos(a), math.sin(a), 0)) * wob * (vnoise(q, 0.9, seed) - 0.5), part(a, z) if callable(part) else part))
        rings.append(ring)
    for j, (lo, hi) in enumerate(zip(rings, rings[1:])):
        for k in range(n):
            k2 = (k + 1) % n
            quad = (lo[k], lo[k2], hi[k2], hi[k])
            tri = ((0, 1, 2), (0, 2, 3)) if (j + k) % 2 else ((0, 1, 3), (1, 2, 3))
            for t in tri:
                ids = [quad[i] for i in t]
                ctr = sum((geo.v[i] for i in ids), Vector((0, 0, 0))) / 3
                geo.tri(ids[0], ids[1], ids[2], shade(ctr), nmode)
    return rings


def disc(geo, ring, part, shader, up=UP):
    ctr = sum((geo.v[k] for k in ring), Vector((0, 0, 0))) / len(ring)
    m = geo.vert(ctr, part)
    ids = [geo.vert(geo.v[k], part) for k in ring]
    for k in range(len(ids)):
        geo.tri(ids[k], ids[(k + 1) % len(ids)], m, shader, "flat", outward=up)


LIGHT_Z0, LIGHT_Z1 = 0.95, 13.2


def light_r(z):
    u = (z - LIGHT_Z0) / (LIGHT_Z1 - LIGHT_Z0)
    return 1.62 + 0.98 * (1 - u) ** 1.35


def lighthouse(kind, lod):
    geo = Geo()
    rng = random.Random(1801)
    bands = [(3.3, 5.8), (8.2, 10.7)]
    edges = sorted({LIGHT_Z0, LIGHT_Z1, *[e for b in bands for e in b]})
    zs = cuts(LIGHT_Z0, LIGHT_Z1, pick(lod, 0.62, 1.25, 9.0), edges[1:-1])
    n = pick(lod, 20, 12, 8)

    def shade(ctr):
        red = any(a < ctr.z < b for a, b in bands)
        gone = 0.6 * vnoise(ctr, 0.5, 91) + 0.4 * vnoise(ctr, 1.4, 17) + 0.18 * smooth(3.0, 0.8, ctr.z)
        if gone > 0.655 and lod != "far":
            tone = lerp(0.85, 1.15, hash01(int(ctr.x * 50), int(ctr.y * 50), int(ctr.z * 50)))
            return lambda c: mul3(lerp3(STONE, STONE_DARK, vnoise(c.p, 1.2, 8)), tone * lerp(0.45, 1.0, smooth(0.05, 0.75, c.ao)))
        base = weathered(RED, RED_PALE, 33, RUST_DARK, 0.35) if red else weathered(WHITE, WHITE_PALE, 34, RUST, 0.5)

        def sh(c):
            # rust washed down from the gallery, sand blown up from below
            col = base(c)
            col = lerp3(col, mul3(RUST, lerp(0.5, 1.0, c.ao)), 0.5 * smooth(10.5, 13.2, c.p.z) * smooth(0.4, 0.75, vnoise(Vector((c.p.x * 3, c.p.y * 3, c.p.z * 0.2)), 1.0, 3)))
            return lerp3(col, mul3(PLASTER_STAIN, lerp(0.45, 1.0, c.ao)), 0.45 * smooth(3.0, 0.9, c.p.z))

        return sh

    lathe(geo, [(light_r(z), z) for z in zs], n, lambda a, z: 1 + min(3, int((z - LIGHT_Z0) / 3.2)), shade, wob=pick(lod, 0.07, 0.07, 0))
    # bands of stone at the foot and under the red
    foot = weathered(STONE, WHITE, 71, STONE_DARK, 0.6)
    fn = pick(lod, 8, 8, 8)
    ph = TAU / 16
    prof = [(3.5, -0.4), (3.46, 0.42), (3.3, 0.52), (2.98, 0.52), (2.94, 0.9), (2.8, 0.98), (2.4, 0.98)]
    if lod == "far":
        prof = [(3.5, -0.4), (3.46, 0.5), (2.94, 0.5), (2.9, 0.98), (2.4, 0.98)]
    lathe(geo, prof, fn, 0, lambda ctr: foot, phase=ph, nmode="flat")
    if lod != "far":
        # the stone steps, the door with its frame and hood; windows up the shaft (the stair's turns)
        st = flat(STONE)
        for i in range(3):
            box_at(geo, (0, -3.0 + 0.16 * i, 0.16 + 0.32 * i - 0.1), (1.7 - 0.1 * i, 0.95, 0.34), 10, st)
        y = -light_r(1.5) + 0.02
        for x in (-0.62, 0.62):
            box_at(geo, (x, y - 0.02, 2.0), (0.26, 0.42, 2.1), 10, flat(mul3(STONE, 1.15)))
        box_at(geo, (0, y - 0.0, 3.12), (1.6, 0.6, 0.28), 10, flat(mul3(STONE, 1.2)))
        box_at(geo, (0, y - 0.1, 2.0), (1.0, 0.3, 2.0), 11, flat(DARK))
        plank_door(geo, rng, lod, -0.5, 0.46, y - 0.22, 1.0, 2.95, 11, BLUE_WOOD, 0.55)
        for a, z in ((-95, 6.9), (-20, 5.0), (-60, 9.6), (60, 7.6), (170, 5.4), (200, 10.0), (100, 4.4), (-88, 11.7)):
            an = math.radians(a)
            rot = Matrix.Rotation(an, 3, "Z")
            o = Vector((math.cos(an), math.sin(an), 0))
            r = light_r(z)
            box_at(geo, o * (r - 0.02) + UP * z, (0.12, 0.5, 0.95), 12, flat(GLASS_DARK, 0.7), rot)
            box_at(geo, o * (r + 0.04) + UP * (z - 0.56), (0.26, 0.82, 0.14), 12, flat(mul3(STONE, 1.15)), rot)
            box_at(geo, o * (r + 0.03) + UP * (z + 0.56), (0.24, 0.78, 0.16), 12, flat(mul3(STONE, 1.15)), rot)
            if lod == "near":
                for s in (-1, 1):
                    box_at(geo, o * (r + 0.02) + UP * z + rot @ Vector((0, 0.31 * s, 0)), (0.2, 0.13, 1.0), 12, flat(mul3(STONE, 1.05)), rot)
                box_at(geo, o * (r + 0.05) + UP * z, (0.05, 0.05, 0.95), 12, flat(WHITE), rot)
        rubble_heap(geo, rng, lod, (2.45, -2.1), 0.75, 0.6, 0.7, 13, 9)
        if lod == "near":
            # a drain pipe down the back, broken off half way
            for z0, z1 in ((7.2, 10.0), (10.0, 13.1)):
                a = math.radians(38)
                log_prism(geo, (math.cos(a) * (light_r(z0) + 0.08), math.sin(a) * (light_r(z0) + 0.08), z0),
                          (math.cos(a) * (light_r(z1) + 0.08), math.sin(a) * (light_r(z1) + 0.08), z1), 0.07, 14, rusty(5), rusty(5), sides=5)
    tones = {"stone": weathered(STONE, WHITE, 72, RUST, 0.6), "iron": rusty(12, 0.95), "red": weathered(RED, RED_PALE, 73, RUST_DARK, 0.5),
             "glass": flat(GLASS_DARK, 0.6), "pane": flat(GLASS_LIT, 0.6), "dome": weathered(RED, RED_PALE, 74, RUST_DARK, 0.45)}
    if lod == "far":
        red, iron = tones["red"], tones["iron"]
        lathe(geo, [(1.64, 13.2), (2.42, 13.8), (2.42, 14.05), (1.4, 14.06)], 8, 5, lambda c: tones["stone"], nmode="flat")
        lathe(geo, [(1.4, 14.0), (1.42, 14.75)], 8, 7, lambda c: red, nmode="flat")
        lathe(geo, [(1.42, 14.75), (1.3, 14.8), (1.3, 16.2)], 8, 8, lambda c: tones["glass"], nmode="flat")
        rs = lathe(geo, [(1.2, 16.2), (1.56, 16.25), (1.4, 16.55), (1.02, 16.95), (0.25, 17.3), (0.2, 17.6), (0.03, 18.0)], 8, 9, lambda c: tones["dome"], nmode="soft")
        for k in range(8):  # the rail as a thin band between its posts
            a, b = TAU * k / 8, TAU * (k + 1) / 8
            if k == 7:
                continue
            board(geo, (2.3 * math.cos(a), 2.3 * math.sin(a), 14.97), (2.3 * math.cos(b), 2.3 * math.sin(b), 14.97), 0.07, 0.07, UP, 6, iron)
        box_at(geo, (0, -light_r(1.8) - 0.04, 1.95), (1.0, 0.3, 2.0), 11, flat(DARK))
    else:
        sculta_into(geo, "lighthouse_head" + ("" if lod == "near" else "_mid"), lambda p: p + UP * 13.2, tones)
    return [(kind, geo, Vector((0, 0, 0)))]


# ---------------------------------------------------------------------------
# Watchtower ruin
# ---------------------------------------------------------------------------
#
# A round desert fort tower of coursed sandstone (island_03's ruin_tower is a grey square one): battered walls, a
# projecting band, slits, on the high side what is left of the parapet; towards +x / -y (Blender) it fell out down to a few
# courses and lies in front of it as a heap. Built from cells, course by course, so the break follows the blocks.

SAND_A = hexc("#b58a57")
SAND_B = hexc("#96693e")
SAND_C = hexc("#c9a673")
SAND_DARK = hexc("#5d4029")


def sand_block(tone, seed):
    col = lerp3(lerp3(SAND_B, SAND_A, min(1.0, tone * 2)), SAND_C, max(0.0, tone * 2 - 1))

    def sh(c):
        k = lerp(0.38, 1.0, smooth(0.05, 0.78, c.ao)) * lerp(0.9, 1.06, vnoise(c.p, 1.6, seed))
        return mul3(lerp3(col, SAND_DARK, 0.35 * smooth(0.55, 0.85, vnoise(Vector((c.p.x * 2, c.p.y * 2, c.p.z * 0.4)), 0.9, seed + 1))), k)

    return sh


def tower_top(a):
    """Height of the broken wall by angle: highest at the back left, lowest at the front right (-45 degrees)."""
    d = abs((math.degrees(a) + 48 + 180) % 360 - 180) / 180.0  # 0 on the broken side .. 1 opposite
    return lerp(1.7, 9.2, smooth(0.16, 0.72, d)) + 0.9 * (vnoise(Vector((math.cos(a) * 3, math.sin(a) * 3, 0)), 0.8, 5) - 0.5) * (1 if d < 0.75 else 0.3)


def tower_r(z):
    return lerp(4.25, 3.35, min(1.0, max(0.0, z) / 9.2) ** 0.8)


def rim_stones(geo, rng, lod, a0, a1, z0, z1, ro, ri, part, tone, cap=99.0, whole=False):
    """What is left of the top course: the place of one wall block filled with small broken stones of uneven height, two
    across and two deep (mid: one deep), each a little turned, the corners worn off. `whole`: a block that still carries one
    above it, only split and worn."""
    na, nr = (2, 1) if whole else pick(lod, (2, 2), (2, 1), (1, 1))
    for i in range(na):
        for k in range(nr):
            h = lerp(0.3, 1.0, hash01(int(a0 * 100) + 700, int(z0 * 10), i, k)) if lod != "far" else 0.75
            if h < 0.4 and k == 0:
                h = 0.45
            h = 1.0 if whole or (cap < 99 and i == k == 0) else h  # each tooth keeps one stone at its full height
            top = min(cap, z0 + (z1 - z0) * h)
            b0, b1 = lerp(a0, a1, i / na) + 0.006, lerp(a0, a1, (i + 1) / na) - 0.006
            r1, r0 = lerp(ro, ri, k / nr) - 0.015, lerp(ro, ri, (k + 1) / nr) + 0.015
            t = rng.uniform(-0.016, 0.016)
            low = [(b0, r0), (b0, r1), (b1, r1), (b1, r0)]
            c = ((b0 + b1) / 2, (r0 + r1) / 2)
            pts = [Vector((math.cos(a) * rr, math.sin(a) * rr, z0 - 0.02)) for a, rr in low]
            for m, (a, rr) in enumerate(low):  # the top drawn in, every corner worn to its own height
                f = rng.uniform(0.86, 0.98)
                a, rr = c[0] + (a - c[0]) * f + t, c[1] + (rr - c[1]) * f
                pts.append(Vector((math.cos(a) * rr, math.sin(a) * rr, top - (0.0 if m == 0 else rng.uniform(0.0, 0.1 if whole else 0.2)) * (top - z0))))
            sh = sand_block(min(1.0, max(0.0, 0.7 * tone + rng.uniform(-0.1, 0.25))), 50)
            # no bottom: it lies on the course below
            ctr = sum(pts, Vector((0, 0, 0))) / 8
            for quad in ((4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
                w = [geo.vert(pts[v], part) for v in quad]
                out = sum((pts[v] for v in quad), Vector((0, 0, 0))) / 4 - ctr
                geo.tri(w[0], w[1], w[2], sh, "flat", outward=out)
                geo.tri(w[0], w[2], w[3], sh, "flat", outward=out)


def watchtower(kind, lod):
    geo = Geo()
    rng = random.Random(2301)
    rim = random.Random(2302)  # the rim and the teeth draw from their own, so the wall and the rubble stay where they are
    brick = lod != "far"  # near and mid: every block; mid without the worn edges of the blocks
    H = 0.575
    n = 24
    rows = round(9.2 / H)
    thick = 0.95
    door = (math.radians(-90), 0.62)  # towards -y
    tops = {}

    def cell(i, j):
        """Is the block of course j, place i standing? The doorway and slits are cells left out."""
        i %= n
        if j < 0:
            return True
        if j >= rows:
            return False
        a = TAU * (i + 0.5 + 0.0) / n
        if (j + 0.6) * H > tower_top(a):
            return False
        return True

    def is_door(i, j):
        a = TAU * (i % n + 0.5) / n
        da = abs((a - door[0] + math.pi) % TAU - math.pi)
        return brick and da < 0.2 and (j + 0.5) * H < 2.35

    def corner(a, z, r):
        return Vector((math.cos(a) * r, math.sin(a) * r, z))

    def face(q, out, shader, part):
        ids = [geo.vert(p, part) for p in q]
        geo.tri(ids[0], ids[1], ids[2], shader, "flat", outward=out)
        geo.tri(ids[0], ids[2], ids[3], shader, "flat", outward=out)

    def is_rim(i, j):
        """A place where the broken rim's small stones stand: 1 the top ones, 2 split ones that still carry a block."""
        if not brick or j < 1 or not cell(i, j) or is_door(i, j) or is_door(i, j - 1):
            return 0
        if not cell(i, j + 1):
            return 1
        return 2 if not (cell(i + 1, j + 1) and cell(i - 1, j + 1)) and (i % n, j) not in slits else 0

    mortar = flat(SAND_DARK, 0.4)
    slits = {(round(n * s) % n, round(z / H)) for s, z in ((0.33, 4.6), (0.5, 6.3), (0.62, 3.4), (0.16, 3.4), (0.4, 2.2))} if brick else set()
    if not brick:
        # far: columns of courses, each column broken off at its own height; a course is darker at its foot, so the joints show
        m, course = 15, 1.5

        def top_at(k):
            return min(9.2, max(0.6, tower_top(TAU * (k % m + 0.5) / m)) + lerp(-0.45, 0.3, hash01(k % m, 31)))

        def is_gap(k):
            return abs((TAU * (k % m + 0.5) / m - door[0] + math.pi) % TAU - math.pi) < 0.25

        def stones(tone, seed, z, h, k=1.0):
            base = sand_block(tone, seed)
            return lambda c: mul3(base(c), k * lerp(0.62, 1.04, smooth(0.0, 0.45, (c.p.z - z) / h)))

        for i in range(m):
            a0, a1 = TAU * i / m, TAU * (i + 1) / m
            out = Vector((math.cos((a0 + a1) / 2), math.sin((a0 + a1) / 2), 0))
            h = top_at(i)
            if is_gap(i):
                continue
            cuts = [-0.3] + [course * k for k in range(1, 7) if course * k < h - 0.5] + [h]
            for k, (z, z2) in enumerate(zip(cuts, cuts[1:])):
                tone, part = 0.9 * hash01(i, k, 32), 1 + (i * 4 // m) + 4 * min(2, int(max(0.0, z) // 3.06))
                for inset, o, sh in ((0.0, out, stones(tone, 40, z, z2 - z)), (thick, -out, stones(tone * 0.8, 41, z, z2 - z))):
                    face([corner(a0, z, tower_r(z) - inset), corner(a1, z, tower_r(z) - inset), corner(a1, z2, tower_r(z2) - inset), corner(a0, z2, tower_r(z2) - inset)], o, sh, part)
            face([corner(a0, h, tower_r(h)), corner(a1, h, tower_r(h)), corner(a1, h - 0.12, tower_r(h) - thick), corner(a0, h - 0.12, tower_r(h) - thick)], UP,
                 sand_block(0.2 + 0.6 * hash01(i, 33), 42), part)
            for i2, a, sg in ((i + 1, a1, 1), (i - 1, a0, -1)):  # the broken end that stands above the neighbour
                low = -0.3 if is_gap(i2) else top_at(i2)
                if low < h - 0.05:
                    t = Vector((-math.sin(a), math.cos(a), 0)) * sg
                    face([corner(a, low, tower_r(low)), corner(a, low, tower_r(low) - thick), corner(a, h, tower_r(h) - thick), corner(a, h, tower_r(h))], t, sand_block(0.5 * hash01(i, 34), 43), part)
    for j in range(rows if brick else 0):
        z0, z1 = j * H - (0.3 if j == 0 else 0), (j + 1) * H
        shift = 0.5 * TAU / n if j % 2 else 0.0
        for i in range(n):
            if not cell(i, j) or is_door(i, j):
                continue
            a0, a1 = TAU * i / n + shift, TAU * (i + 1) / n + shift
            am = (a0 + a1) / 2
            part = 1 + (i * 4 // n) + 4 * min(2, j * 3 // rows)
            tone = rng.random()
            sh = sand_block(tone, 40)
            out = Vector((math.cos(am), math.sin(am), 0))
            proud = rng.uniform(0.0, 0.09)
            r0, r1 = tower_r(z0) + proud, tower_r(z1) + proud
            if is_rim(i, j):
                # the broken rim: no whole blocks any more; the course below gets a top to lie on
                rng.random()
                rim_stones(geo, rim, lod, a0, a1, z0, z1, r0, tower_r(z0) - thick, part, tone, whole=is_rim(i, j) == 2)
                continue
            g = pick(lod, 0.022, 0.015, 0)
            ga = g / r0
            q = [corner(a0 + ga, z0 + g, r0), corner(a1 - ga, z0 + g, r0), corner(a1 - ga, z1 - g, r1), corner(a0 + ga, z1 - g, r1)]
            if lod == "near":
                # the block's face with worn edges: a front a little smaller than its root
                f = 0.05
                c = sum(q, Vector((0, 0, 0))) / 4
                fr = [p + (c - p).normalized() * 0.06 for p in q]
                bk = [p - out * f for p in q]
                if (i, j) in slits:
                    face(fr, out, flat(DARK, 0.8), part)
                else:
                    face(fr, out, sh, part)
                for k in range(4):
                    k2 = (k + 1) % 4
                    face([fr[k], fr[k2], bk[k2], bk[k]], (fr[k] + fr[k2]) / 2 - c + out * 0.02, sh, part)
            else:
                face(q, out, flat(DARK, 0.8) if (i, j) in slits else sh, part)
            # inside, the top where nothing lies on it, the broken ends
            ri0, ri1 = tower_r(z0) - thick, tower_r(z1) - thick
            solid = lambda k: cell(k, j) and not is_door(k, j) and not is_rim(k, j)  # noqa: E731
            if i % 2 == 0 or not solid(i - 1):  # two places in one face where both stand
                b1 = a1 + TAU / n if i % 2 == 0 and solid(i + 1) else a1
                face([corner(a0, z0, ri0), corner(b1, z0, ri0), corner(b1, z1, ri1), corner(a0, z1, ri1)], -out, sand_block(tone * 0.6, 41), part)
            step_ = not (cell(i + 1, j + 1) and cell(i - 1, j + 1))
            rim_above = any(is_rim(i + k, j + 1) for k in (-1, 0, 1))
            if not cell(i, j + 1) or step_ or rim_above:
                sag = (rng if not cell(i, j + 1) or step_ else rim).uniform(0, 0.08)
                face([corner(a0, z1 - g, r1), corner(a1, z1 - g, r1), corner(a1, z1 - g - sag, ri1), corner(a0, z1 - g, ri1)], UP, sand_block(min(1, tone + 0.3), 42), part)
            else:
                face([corner(a0, z1 - g, r1 + 0.02), corner(a1, z1 - g, r1 + 0.02), corner(a1, z1 + g, r1 - 0.12), corner(a0, z1 + g, r1 - 0.12)], UP, mortar, part)
            if j and not (cell(i, j - 1) and cell(i + 1, j - 1) and cell(i - 1, j - 1) and not is_door(i, j - 1) and not is_door(i + 1, j - 1) and not is_door(i - 1, j - 1)):
                face([corner(a0, z0 + g, r0), corner(a1, z0 + g, r0), corner(a1, z0 + g, ri0), corner(a0, z0 + g, ri0)], -UP, sand_block(tone * 0.5, 42), part)
            for i2, a, sg in ((i + 1, a1, 1), (i - 1, a0, -1)):
                if not cell(i2, j) or is_door(i2, j) or (j + 1 < rows and not cell(i2, j + 1)):
                    t = Vector((-math.sin(a), math.cos(a), 0)) * sg
                    face([corner(a, z0, r0 - 0.04), corner(a, z0, ri0), corner(a, z1, ri1), corner(a, z1, r1 - 0.04)], t, sand_block(tone * 0.7, 43), part)
    # dark joints behind the blocks
    if brick:
        for j in range(rows):
            for i in range(n):
                if cell(i, j) and not is_rim(i, j) and not is_door(i, j) and not is_door(i + 1, j) and not is_door(i - 1, j) and cell(i + 1, j) and cell(i - 1, j):
                    a0, a1 = TAU * i / n, TAU * (i + 1) / n
                    face([corner(a0, j * H, tower_r(j * H) - 0.03), corner(a1, j * H, tower_r(j * H) - 0.03), corner(a1, (j + 1) * H, tower_r((j + 1) * H) - 0.03),
                          corner(a0, (j + 1) * H, tower_r((j + 1) * H) - 0.03)], Vector((math.cos(a0), math.sin(a0), 0)), mortar, 1)
                    rb = [tower_r(z) - thick + 0.1 for z in (j * H, (j + 1) * H)]
                    face([corner(a0, j * H, rb[0]), corner(a1, j * H, rb[0]), corner(a1, (j + 1) * H, rb[1]), corner(a0, (j + 1) * H, rb[1])],
                         -Vector((math.cos(a0), math.sin(a0), 0)), mortar, 1)
    # the projecting band and the parapet's teeth, where the wall still reaches them
    m = pick(lod, 24, 14, 10)
    for zb, hb, over in ((5.75, 0.3, 0.2), (8.55, 0.34, 0.26)):
        if lod == "far" and zb < 8:
            continue
        for i in range(m):
            a0, a1 = TAU * i / m, TAU * (i + 1) / m
            if min(tower_top(a0), tower_top(a1)) < zb + hb + 0.2:
                continue
            g = 0.012 if lod == "near" else 0
            r = tower_r(zb)
            pts = [corner(a, z, rr) for z in (zb, zb + hb) for a, rr in ((a0 + g, r - 0.1), (a0 + g, r + over), (a1 - g, r + over), (a1 - g, r - 0.1))]
            add_box(geo, pts, 13, sand_block(rng.uniform(0.5, 1.0), 44))
    teeth = pick(lod, 12, 12, 12)
    for i in range(teeth):
        a = TAU * (i + 0.5) / teeth
        if tower_top(a) < 8.9 or i == 4:
            continue
        ww = 0.19 if i != 6 else 0.13
        r = tower_r(9.2)
        if lod == "far":
            add_box(geo, [corner(x, z, rr) for z, f in ((9.1, 1.0), (10.0 if i != 6 else 9.5, 0.8)) for x, rr in ((a - ww * f, r - 0.5), (a - ww * f, r + 0.06), (a + ww * f, r + 0.06), (a + ww * f, r - 0.5))], 13,
                    sand_block(rng.random(), 45))
            continue
        tone = rng.random()
        for k, (x0, x1) in enumerate(((a - ww, a - 0.02), (a - 0.02, a + ww))):  # the lower course whole, set a little uneven
            o = rim.uniform(-0.04, 0.05)
            g = 0.008
            add_box(geo, [corner(x, z, rr) for z in (9.08, 9.5 + o) for x, rr in ((x0 + g, r - 0.5), (x0 + g, r + 0.05 + o), (x1 - g, r + 0.05 + o), (x1 - g, r - 0.5))], 13,
                    sand_block(min(1.0, tone + 0.25 * k), 45))
        if i != 6:
            half = rim.choice(((a - ww, a + ww * 0.45), (a - ww * 0.3, a + ww), (a - ww, a + ww)))
            rim_stones(geo, rim, lod, half[0], half[1], 9.5, 10.02, r + 0.04, r - 0.48, 13, tone, cap=10.0)
    # the doorway: jambs and a heavy lintel, the dark behind it
    ry = -tower_r(1.2)
    for x in (-0.92, 0.92):
        box_at(geo, (x, ry + 0.1, 1.1), (0.4, 0.62, 2.4), 14, sand_block(0.85, 46))
    box_at(geo, (0.06, ry + 0.16, 2.5), (2.5, 0.66, 0.46), 14, sand_block(0.95, 47), Matrix.Rotation(0.03, 3, "Y"))
    # inside: sand blown in, the stumps of the floor's beams, a stair climbing along the wall
    nn = pick(lod, 12, 8, 6)
    fl = [geo.vert(corner(TAU * k / nn, 0.5 + 0.5 * vnoise(Vector((k, 0, 0)), 0.7, 3), 3.4), 15) for k in range(nn)]
    mid = geo.vert((0.4, -0.3, 0.35), 15)
    sand = roof_shader(90)
    for k in range(nn):
        geo.tri(fl[k], fl[(k + 1) % nn], mid, sand, "soft", outward=UP)
    if lod != "far":
        for k in range(pick(lod, 15, 8, 0)):
            u = k / pick(lod, 15, 8, 1)
            a = math.radians(lerp(20, 215, u))
            z = lerp(0.7, 5.4, u)
            r = tower_r(z) - thick
            w = pick(lod, 0.125, 0.23, 0)
            add_box(geo, [corner(x, zz, rr) for zz in (z - 0.34, z) for x, rr in ((a - w, r - 0.95), (a - w, r + 0.1), (a + w, r + 0.1), (a + w, r - 0.95))], 15, sand_block(0.7 + 0.2 * (k % 2), 48))
        for x, l in ((-1.7, 2.6), (-0.8, 1.7), (0.1, 3.4), (1.0, 1.2)):
            y1 = math.sqrt(max(0.1, (tower_r(5.2) - thick) ** 2 - x * x)) + 0.3
            log_prism(geo, (x, y1, 5.35), (x + 0.04, y1 - l, 5.3 - 0.06 * l), 0.14, 12, timber(0.95), timber(1.3, pale=True), sides=pick(lod, 6, 4, 4))
    # the fallen side
    a = math.radians(-45)
    rubble_heap(geo, rng, lod, (math.cos(a) * 2.95, math.sin(a) * 2.95), 1.75, 1.75, 1.75, 15, 0)
    for i in range(pick(lod, 34, 14, 4)):
        an, d = a + rng.gauss(0, 0.5), 1.4 + 2.9 * rng.random() ** 0.8
        s = rng.uniform(0.75, 1.3)
        h = 1.55 * max(0.0, 1 - abs(d - 2.9) / 1.7) * max(0.0, 1 - abs(an - a) / 0.75)
        rot = Matrix.Rotation(rng.uniform(0, TAU), 3, "Z") @ Matrix.Rotation(rng.uniform(-0.5, 0.5), 3, "X") @ Matrix.Rotation(rng.uniform(-0.5, 0.5), 3, "Y")
        box_at(geo, (math.cos(an) * d, math.sin(an) * d, 0.14 + h), (0.85 * s, 0.6 * s, 0.5 * s), 15, sand_block(rng.random(), 49), rot)
    return [(kind, geo, Vector((0, 0, 0)))]


# ---------------------------------------------------------------------------
# Shipwreck
# ---------------------------------------------------------------------------
#
# A small coaster that broke her back on the beach: the stern half (-x) with the deckhouse and the bow half each with their own
# list, between them torn plates and bare frames; holes in the side, an open hold with sand in it. The hull is a pair of
# seeded plate sheets (torn edges per plate and a paint line are not something a part language does); the deckhouse is a
# Sculta part (tools/sculta/props/shipwreck_house*).

HULL_PAINT = hexc("#46524f")
HULL_PAINT_PALE = hexc("#6a716a")
HULL_RED = hexc("#6f3021")
WRECK_WHITE = hexc("#b5ab98")
WRECK_WHITE_PALE = hexc("#cfc7b6")
DECK_RUST = hexc("#6b4a34")


def hull_point(s, v, inset=0.0):
    """A point of the skin (one side, y >= 0): s along the ship (-14.5 stern .. 14.5 bow), v 0 keel .. 1 deck (and above:
    the bulwark)."""
    deck = deck_z(s)
    keel = -2.3 + 1.3 * smooth(-11.0, -14.5, s)
    z = lerp(keel, deck, v)
    aft, fwd = smooth(-9.0, -14.8, s), max(0.0, (s - 4.5) / 10.0)
    b = 3.55 * math.sqrt(max(0.0, 1 - aft ** 2 * 0.72)) * (1 - min(1.0, fwd) ** 1.9)
    e = lerp(0.2, 0.62, max(aft, min(1.0, fwd * 1.1)))
    vv = min(1.0, max(0.0, v))
    w = b * vv ** e * (1 + 0.1 * max(0.0, v - 1) * 3 * (1 if fwd > 0 else 0))
    flare = 0.35 * min(1.0, fwd) * vv ** 2 * (1 - min(1.0, fwd) ** 4)
    x = s + (v - 1) * 1.7 * smooth(9.5, 14.5, s) + (1 - v) * 1.5 * smooth(-10.5, -14.5, s)
    return Vector((x, max(0.0, w + flare - inset), z))


def deck_z(s):
    return 2.45 + 0.75 * smooth(-4.0, -14.5, s) + 1.0 * smooth(2.0, 14.5, s) + (0.95 if s > 9.79 else 0.0)


# holes in the sides: (side: 1 = +y, s, half length, v, half height)
HOLES = [(-1, -7.4, 0.75, 0.72, 0.12), (1, -11.2, 0.6, 0.79, 0.08), (-1, 4.6, 0.8, 0.7, 0.12), (1, 6.2, 0.9, 0.72, 0.12), (1, 11.4, 0.5, 0.8, 0.08)]


def plate_shader(ctr, v, seed, inside=False):
    """One plate: rust with what is left of the paint (dark blue above the waterline, red lead below)."""
    r = hash01(int(ctr.x * 3 + 100), int(v * 40), seed)
    gone = 0.07 * r
    tone = lerp(0.88, 1.12, r)

    def sh(c):
        n = vnoise(Vector((c.p.x * 1.3, c.p.y, c.p.z * 0.5)), 1.1, seed + 2)
        rust = lerp3(RUST_DARK, RUST, smooth(0.2, 0.55, n)) if n < 0.55 else lerp3(RUST, RUST_LIGHT, smooth(0.55, 0.9, n))
        if inside:
            col = mul3(rust, 0.8)
        else:
            run = vnoise(Vector((c.p.x * 2.6, c.p.y, c.p.z * 0.3)), 1.0, seed + 5)
            paint_ = lerp3(HULL_PAINT, HULL_PAINT_PALE, smooth(0.3, 0.8, n)) if v > 0.62 else lerp3(HULL_RED, RUST, 0.4 * n)
            g = gone + 0.6 * vnoise(Vector((c.p.x, c.p.y * 0.6, c.p.z * 1.2)), 0.42, seed + 8) + 0.33 * vnoise(c.p, 1.2, seed + 1)
            left = 0.95 * smooth(0.64, 0.46, g) * (1 - 0.7 * smooth(0.45, 0.72, run))
            col = lerp3(rust, paint_, left)
        return mul3(col, 1.18 * tone * lerp(0.34, 1.02, smooth(0.04, 0.75, c.ao)))

    return sh


def wreck_half(geo, rng, lod, aft, place):
    """One half: skin out- and inside, torn at the break, deck with the hold's hatch, frames, bulwark."""
    seed = 300 if aft else 340
    end, brk = (-14.5, -1.6) if aft else (14.5, 0.9)
    m = pick(lod, 17 if aft else 18, 10, 5)
    vs = pick(lod, [0.0, 0.3, 0.46, 0.6, 0.72, 0.86, 1.0, 1.17], [0.0, 0.45, 0.62, 0.8, 1.0, 1.17], [0.0, 0.5, 1.0, 1.15])
    parts = (1, 2) if aft else (3, 4)
    sgn = 1 if aft else -1

    def torn(v, side):
        """How far the plates are torn back at height v (metres from the break)."""
        k = int(v * 14)
        return 1.5 * hash01(k, side + 3, seed) * (0.45 if lod == "far" else 1.0) + 0.5 * (v if aft else 1 - min(v, 1.0))

    def station(i, v, side):
        u = i / m
        u = u ** (0.85 if aft else 0.9)  # shorter plates at the end of the ship
        stop = brk - sgn * torn(v, side)
        return lerp(end, stop, u)

    for side in (1, -1):
        out_, in_ = {}, {}
        for i in range(m + 1):
            for j, v in enumerate(vs):
                s = station(i, v, side)
                for st, inset in ((out_, 0.0), (in_, 0.09)):
                    p = hull_point(s, v, inset)
                    dent = 0.16 * (vnoise(Vector((s, side * 3.0, v * 4)), 0.5, seed + 9) - 0.5) if lod != "far" and v < 1 else 0.0
                    st[i, j] = place(Vector((p.x, side * max(0.0, p.y + dent), p.z)))
        for i in range(m):
            for j in range(len(vs) - 1):
                v = (vs[j] + vs[j + 1]) / 2
                s = station(i + 0.5, v, side)
                hole = lod != "far" and any(sd_ == side and abs(s - s0) < w0 and abs(v - v0) < h0 for sd_, s0, w0, v0, h0 in HOLES)
                gap = v > 1.0 and hash01(int(s / 1.5 + 50), side + 7, seed) < 0.24
                if hole or gap:
                    continue
                q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                o = place(Vector((0, side, 0))) - place(Vector((0, 0, 0)))
                for st, dr, inside in ((out_, 1, False), (in_, -1, True)):
                    if inside and v < 0.4:
                        continue
                    ids = [geo.vert(st[k], parts[0 if side > 0 else 1]) for k in q]
                    sh = plate_shader(Vector((s, side * 3, v * 4)), v, seed, inside)
                    for t in ((0, 1, 2), (0, 2, 3)):
                        a, b, c = (geo.v[ids[k]] for k in t)
                        if (b - a).cross(c - a).length > 1e-5:
                            geo.tri(ids[t[0]], ids[t[1]], ids[t[2]], sh, "flat", outward=o * dr)
    # the transom: closes the round stern
    if aft:
        for j in range(len(vs) - 2):
            a, b = hull_point(end, vs[j]), hull_point(end, vs[j + 1])
            q = [place(Vector((p.x, y, p.z))) for p, y in ((a, -a.y), (a, a.y), (b, b.y), (b, -b.y))]
            ids = [geo.vert(p, 1) for p in q]
            sh = plate_shader(Vector((end, 0, vs[j] * 4)), vs[j] + 0.08, seed)
            for t in ((0, 1, 2), (0, 2, 3)):
                geo.tri(ids[t[0]], ids[t[1]], ids[t[2]], sh, "flat", outward=place(Vector((-20, 0, 0))) - place(Vector((-14, 0, 0))))
    # the deck: plates with the hatch left out, torn away towards the break
    hatch = (-5.2, -0.5, 2.0) if aft else (2.6, 8.3, 2.0)
    xs = sorted({*[lerp(end + (0.1 if aft else -0.15), brk, k / pick(lod, 14, 8, 4)) for k in range(pick(lod, 14, 8, 4) + 1)], *hatch[:2], *(() if aft else (9.78, 9.8))})
    xs = [x for k, x in enumerate(xs) if k == 0 or x - xs[k - 1] > 0.3 or x in hatch[:2] or x in (9.78, 9.8)]
    ys = [-1.0, -hatch[2] / 3.55, 0.0, hatch[2] / 3.55, 1.0]
    for a, b in zip(xs, xs[1:]):
        for k in range(4):
            xc = (a + b) / 2
            if hatch[0] - 0.01 < xc < hatch[1] + 0.01 and k in (1, 2):
                continue
            near_break = abs(xc - brk) < 1.5
            if near_break and hash01(k, 5, seed) < 0.6:
                continue
            drop = -0.5 if abs(xc - brk) < 3.0 and hash01(k, 11, seed) < 0.5 else 0.0

            def dp(x, f, d=0.0):
                h = hull_point(x, 1.0, 0.04)
                yy = h.y if abs(f) == 1 else min(h.y, hatch[2])
                y = (1 if f > 0 else -1) * yy if f else 0.0
                return place(Vector((x, y, h.z + 0.05 * (1 - abs(f)) + d)))

            far_, near_ = (a, b) if aft else (b, a)
            q = [dp(far_, ys[k]), dp(near_, ys[k], drop), dp(near_, ys[k + 1], drop), dp(far_, ys[k + 1])]
            sh0 = rusty(seed + 7, lerp(0.85, 1.15, hash01(k, int(xc * 7 + 200), 9)))
            sh = lambda c, sh0=sh0: lerp3(sh0(c), mul3(DECK_RUST, lerp(0.4, 1.0, c.ao)), 0.5)  # noqa: E731
            for up in (1, -1) if lod == "near" else (1,):
                ids = [geo.vert(p, 5) for p in q]
                for t in ((0, 1, 2), (0, 2, 3)):
                    p0, p1, p2 = (geo.v[ids[w]] for w in t)
                    if (p1 - p0).cross(p2 - p0).length > 1e-4:
                        geo.tri(ids[t[0]], ids[t[1]], ids[t[2]], sh, "flat", outward=UP * up)
    # sand inside the hold
    sand = roof_shader(seed + 60)
    x0, x1 = (hatch[0] - 1.2, brk - 0.3) if aft else (brk + 0.3, hatch[1] + 1.2)
    k2 = pick(lod, 6, 4, 2)
    grid = {}
    for i in range(k2 + 1):
        for j in range(4):
            x = lerp(x0, x1, i / k2)
            h = hull_point(x, 0.62, 0.12)
            y = lerp(-h.y, h.y, j / 3)
            grid[i, j] = geo.vert(place(Vector((x, y, -0.5 if i == (k2 if aft else 0) else 0.2 + 0.9 * vnoise(Vector((x, y, 0)), 0.5, seed)))), 15)
    for i in range(k2):
        for j in range(3):
            geo.tri(grid[i, j], grid[i + 1, j], grid[i + 1, j + 1], sand, "soft", outward=UP)
            geo.tri(grid[i, j], grid[i + 1, j + 1], grid[i, j + 1], sand, "soft", outward=UP)
    # the dark under the closed decks, so a hole in the side shows no beach
    xa, xb = (end + 0.6, hatch[0] - 1.0) if aft else (hatch[1] + 1.0, end - 1.2)
    k3 = pick(lod, 4, 3, 2)
    for i in range(k3):
        c = [hull_point(x, 0.6, 0.1) for x in (lerp(xa, xb, i / k3), lerp(xa, xb, (i + 1) / k3))]
        ids = [geo.vert(place(Vector((p.x, y, 0.45))), 15) for p, y in ((c[0], -0.72 * c[0].y), (c[1], -0.72 * c[1].y), (c[1], 0.72 * c[1].y), (c[0], 0.72 * c[0].y))]
        geo.tri(ids[0], ids[1], ids[2], flat(DARK), "flat", outward=UP)
        geo.tri(ids[0], ids[2], ids[3], flat(DARK), "flat", outward=UP)
    # frames: along the hold's sides and sticking out past the torn plates
    frames = [brk + sgn * d for d in (1.1, 0.1, -0.9, -1.9, -2.9, -3.9)] if lod == "near" else [brk + sgn * d for d in pick(lod, (), (0.9, -0.6, -2.1), (0.6,))]
    for fi, s in enumerate(frames):
        for side in (1, -1):
            top = 1.0 if fi > 1 else (0.95, 1.0)[fi] * lerp(0.72, 1.0, hash01(fi, side + 2, seed))
            pts = [hull_point(s, v, 0.2) for v in ((0.35, 0.62, top) if lod != "far" else (0.35, top))]
            pts = [place(Vector((p.x + (0.12 * sgn * hash01(fi, k) if fi < 2 else 0), side * p.y, p.z))) for k, p in enumerate(pts)]
            for a, b in zip(pts, pts[1:]):
                board(geo, a, b, 0.14, 0.24, place(Vector((0, side, 0))) - place(Vector((0, 0, 0))), 6 if aft else 7, rusty(seed + 30, 0.9))
        if fi == 0 and lod != "far":  # stringers tie the bare frames together
            for side in (1, -1):
                for v in (0.6, 0.84):
                    a, b = hull_point(s - sgn * 0.1, v, 0.16), hull_point(s - sgn * 3.4, v, 0.16)
                    board(geo, place(Vector((a.x, side * a.y, a.z))), place(Vector((b.x, side * b.y, b.z))), 0.16, 0.12, UP, 6 if aft else 7, rusty(seed + 33, 1.0))
    if lod == "far" and not aft:  # the hatch boards that still lie across, as one
        z = deck_z(7.3) + 0.6
        board(geo, place(Vector((7.35, -2.2, z))), place(Vector((7.35, 2.2, z))), 1.7, 0.09, UP, 9, timber(1.1, pale=True))
    # hatch coaming
    if lod != "far":
        z = deck_z((hatch[0] + hatch[1]) / 2)
        hx0, hx1 = hatch[0], (brk - 1.4 if aft else hatch[1])
        for side in (1, -1):
            board(geo, place(Vector((hx0, side * hatch[2], deck_z(hx0) + 0.25))), place(Vector((hx1, side * hatch[2], deck_z(hx1) + 0.25))), 0.1, 0.6, UP, 8, rusty(seed + 31))
        for x in ((hx0,) if aft else (hx0, hx1)):
            board(geo, place(Vector((x, -hatch[2], deck_z(x) + 0.25))), place(Vector((x, hatch[2], deck_z(x) + 0.25))), 0.1, 0.6, UP, 8, rusty(seed + 32))
        if not aft:
            # a few hatch boards still lie across, one fell in
            for x, t in ((7.9, 0.0), (7.35, 0.03), (6.75, -0.05), (4.4, 0.12)):
                board(geo, place(Vector((x, -2.2, deck_z(x) + 0.6))), place(Vector((x + t * 8, 2.2, deck_z(x) + 0.6 - abs(t) * 9 * 0.4))), 0.5, 0.09, UP, 9, timber(rng.uniform(0.9, 1.3), pale=True))


def rigid(list_deg, pitch_deg, yaw_deg, shift, pivot):
    m = Matrix.Rotation(math.radians(yaw_deg), 3, "Z") @ Matrix.Rotation(math.radians(pitch_deg), 3, "Y") @ Matrix.Rotation(math.radians(list_deg), 3, "X")
    pivot, shift = Vector(pivot), Vector(shift)
    return lambda p: m @ (Vector(p) - pivot) + pivot + shift


ROOF_PAINT = hexc("#8f8878")
ROOF_PAINT_PALE = hexc("#a39c8c")


def plated(geo, lod, place, box, z, nx, ny, part, seed, missing=(), lifted=None, worn=0.5):
    """A roof of riveted steel plates: each its own sheet with a dark seam round it and a step to the next, old paint eaten by
    rust from the seams inwards; `missing` plates [(i, j)] show two bare beams, `lifted` {(i, j): (corner, height)} are torn up."""
    x0, x1, y0, y1 = box
    sub = pick(lod, 4, 2, 1)
    gap = pick(lod, 0.018, 0.02, 0.0)
    lifted = lifted or {}
    under = [geo.vert(place(Vector(p)), part) for p in ((x0, y0, z - 0.05), (x1, y0, z - 0.05), (x1, y1, z - 0.05), (x0, y1, z - 0.05))]
    for t in ((0, 1, 2), (0, 2, 3)):
        geo.tri(*[under[k] for k in t], lambda c: mul3(RUST_DARK, pick(lod, 0.4, 0.4, 0.6)), "flat", outward=UP)

    def local_rust(x, y, edge):
        n = 0.65 * vnoise(Vector((x, y, 0)), 0.6, seed) + 0.35 * vnoise(Vector((x, y, 0)), 1.7, seed + 1)
        return n + 0.07 * edge + (worn - 0.5)

    for i in range(nx):
        for j in range(ny):
            a0, a1 = lerp(x0, x1, i / nx) + gap, lerp(x0, x1, (i + 1) / nx) - gap
            b0, b1 = lerp(y0, y1, j / ny) + gap, lerp(y0, y1, (j + 1) / ny) - gap
            if (i, j) in missing:
                if lod != "far":
                    for k in (0.3, 0.72):
                        x = lerp(a0, a1, k)
                        board(geo, place(Vector((x, b0 - 0.1, z - 0.02))), place(Vector((x + 0.05, b1 + 0.1, z - 0.02))), 0.12, 0.08, UP, part, rusty(seed + 4, 0.9))
                continue
            step = 0.03 * hash01(i, j, seed) if lod != "far" else 0.0
            tone = lerp(0.84, 1.14, hash01(i, j, seed, 5))
            corner, up_ = lifted.get((i, j), (None, 0.0))
            cells, info = {}, {}
            for u in range(sub + 1):
                for v in range(sub + 1):
                    fu, fv = u / sub, v / sub
                    x, y = lerp(a0, a1, fu), lerp(b0, b1, fv)
                    e = 0.0
                    if corner:
                        k = (fu if corner[0] else 1 - fu) + (fv if corner[1] else 1 - fv) - 1.0
                        e = up_ * max(0.0, k) ** 1.6
                        x, y = x - (1 if corner[0] else -1) * e * 0.45, y - (1 if corner[1] else -1) * e * 0.45
                    dent = 0.0 if lod == "far" or u in (0, sub) or v in (0, sub) else 0.07 * (hash01(i * 5 + u, j * 5 + v, seed) - 0.65)
                    edge = 1.0 if u in (0, sub) or v in (0, sub) else 0.0
                    cells[u, v] = geo.vert(place(Vector((x, y, z + step + e + dent))), part)
                    info[cells[u, v]] = local_rust(x, y, edge if lod != "far" else 0.5)
            # a colour per corner: paint, rust, the darkest where it is eaten through
            where = {tuple(round(c, 4) for c in geo.v[k]): f for k, f in info.items()}

            def sh(c, where=where, tone=tone):
                f = where[tuple(round(q, 4) for q in c.p)]
                col = lerp3(ROOF_PAINT_PALE, ROOF_PAINT, smooth(0.2, 0.45, f))
                col = lerp3(col, RUST_LIGHT, smooth(0.45, 0.56, f))
                col = lerp3(col, RUST, smooth(0.58, 0.7, f))
                col = lerp3(col, RUST_DARK, 0.75 * smooth(0.74, 0.92, f))
                return mul3(col, tone * lerp(0.5, 1.02, smooth(0.05, 0.75, c.ao)))

            for u in range(sub):
                for v in range(sub):
                    q = (cells[u, v], cells[u + 1, v], cells[u + 1, v + 1], cells[u, v + 1])
                    tri = ((0, 1, 2), (0, 2, 3)) if (u + v) % 2 else ((0, 1, 3), (1, 2, 3))
                    for t in tri:
                        geo.tri(*[q[k] for k in t], sh, "soft", outward=UP)
                        if corner and lod != "far":
                            w = [geo.vert(geo.v[q[k]] - UP * 0.02, part) for k in t]
                            geo.tri(*w, rusty(seed + 6, 0.6), "flat", outward=-UP)


def rim(geo, lod, place, box, z, h, part, seed, broken=()):
    """The angle iron round a roof, in lengths; `broken`: numbers of lengths that are gone or bent out (1 = bent)."""
    x0, x1, y0, y1 = box
    n = pick(lod, 3, 2, 1)
    k = 0
    for (ax, ay), (bx, by) in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
        for i in range(n):
            a = Vector((lerp(ax, bx, i / n), lerp(ay, by, i / n), z))
            b = Vector((lerp(ax, bx, (i + 1) / n), lerp(ay, by, (i + 1) / n), z))
            what = dict(broken).get(k) if lod == "near" else None
            k += 1
            if what == 0:
                continue
            if what == 1:
                o = (a + b) / 2 - Vector(((x0 + x1) / 2, (y0 + y1) / 2, z))
                b = b + o.normalized() * 0.4 - UP * 0.35
            board(geo, place(a), place(b), 0.09, h, UP, part, rusty(seed + k, lerp(0.85, 1.2, hash01(k, seed))))


def wreck_roofs(geo, lod, house):
    """The deckhouse's two roofs, the first thing seen from above."""
    deck, bridge = (-2.85, 3.05, -2.6, 2.6), (-0.7, 2.7, -2.1, 2.1)
    tilt = lambda p: house(Vector((p.x, p.y, p.z + (p.x - 1.0) * -0.035)))  # noqa: E731
    plated(geo, lod, house, deck, 2.13, pick(lod, 4, 4, 2), pick(lod, 4, 3, 2), 6, 410, worn=0.66,
           missing=() if lod == "far" else ((0, 0),), lifted={} if lod == "far" else {(3, pick(lod, 3, 2, 0)): ((1, 1), 0.45)})
    rim(geo, lod, house, deck, 2.07, 0.2, 6, 420, {1: 0, 5: 1}.items())
    plated(geo, lod, tilt, bridge, 4.12, 3, pick(lod, 4, 3, 4), 7, 431, worn=0.6,
           missing={"near": ((1, 2),), "mid": ((1, 1),), "far": ((1, 2),)}[lod],
           lifted={"near": {(2, 0): ((1, 0), 0.62), (0, 3): ((0, 1), 0.28)}, "mid": {(2, 0): ((1, 0), 0.6)}, "far": {}}[lod])
    rim(geo, lod, tilt, bridge, 4.1, 0.2, 7, 440, {2: 1, 4: 0, 9: 0}.items())
    if lod == "far":
        return
    # a searchlight knocked over, the stump of the signal mast with its stay, a ventilator cap
    iron = rusty(87, 1.0)
    sd = pick(lod, 8, 5, 4)
    log_prism(geo, tilt(Vector((0.05, -1.25, 4.3))), tilt(Vector((0.42, -1.5, 4.36))), 0.2, 8, iron, flat(GLASS_LIT), sides=sd)
    log_prism(geo, tilt(Vector((0.0, 0.35, 4.08))), tilt(Vector((-0.12, 0.42, 4.75))), 0.075, 10, iron, iron, sides=5)
    log_prism(geo, tilt(Vector((1.9, 1.25, 4.1))), tilt(Vector((1.9, 1.25, 4.38))), 0.17, 8, iron, rusty(88, 1.2), sides=sd)
    log_prism(geo, tilt(Vector((1.9, 1.25, 4.38))), tilt(Vector((1.9, 1.25, 4.46))), 0.28, 8, iron, rusty(89, 1.2), sides=sd)


def shipwreck(kind, lod):
    geo = Geo()
    rng = random.Random(3001)
    stern = rigid(7.0, 3.0, 3.0, (-0.2, 0.1, -0.15), (-8, 0, 0))
    bow = rigid(-12.0, -3.5, -5.0, (0.3, -0.05, 0.0), (7, 0, 0))
    wreck_half(geo, rng, lod, True, stern)
    wreck_half(geo, rng, lod, False, bow)
    white = weathered(WRECK_WHITE, WRECK_WHITE_PALE, 81, RUST, 0.85, 0.36)
    tones = {"white": white, "deck": rusty(82, 1.05), "roof": weathered(hexc("#8d7a62"), hexc("#a8977c"), 83, RUST, 0.8), "dark": flat(hexc("#120e0c"), 0.6),
             "funnel": weathered(hexc("#7d2f20"), hexc("#97523a"), 84, RUST_DARK, 0.7), "rust": rusty(85)}
    hz = deck_z(-9.4) - 0.06
    house = lambda p: stern(Vector((p.x - 9.4, p.y, p.z + hz)))  # noqa: E731
    if lod == "far":
        for c, size, part, sh in (((0, 0, 1.0), (5.2, 4.6, 2.0), 6, white), ((0.95, 0, 3.05), (2.9, 3.7, 1.9), 7, white),
                                  ((0.95, 0, 3.3), (2.96, 3.76, 0.6), 7, tones["dark"])):
            pts = [Vector(c) + Vector((sx * size[0] / 2, sy * size[1] / 2, sz * size[2] / 2)) for sz in (-1, 1) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            add_box(geo, [house(p) for p in pts], part, sh)
        log_prism(geo, house(Vector((-1.5, 0, 2.1))), house(Vector((-1.95, 0, 4.6))), 0.85, 8, tones["funnel"], tones["funnel"], sides=6)
        mouth = [geo.vert(house(Vector((-1.957 + 0.6 * math.cos(TAU * k / 6), 0.6 * math.sin(TAU * k / 6), 4.64 + 0.108 * math.cos(TAU * k / 6)))), 8) for k in range(6)]
        for k in range(1, 5):
            geo.tri(mouth[0], mouth[k], mouth[k + 1], flat(hexc("#3a1a13"), 0.6), "flat", outward=UP)
    else:
        sculta_into(geo, "shipwreck_house" + ("" if lod == "near" else "_mid"), house, tones)
    wreck_roofs(geo, lod, house)
    iron = rusty(86)
    sd = pick(lod, 6, 5, 4)
    # the after mast with its cross tree; the foremast broke and lies forward over the hold and the rail
    log_prism(geo, stern((-12.9, 0, deck_z(-12.9) - 0.1)), stern((-13.3, 0, 7.93)), 0.13, 10, iron, iron, sides=sd)
    log_prism(geo, bow((9.2, 0.2, deck_z(9.2) - 0.1)), bow((9.1, 0.3, deck_z(9.2) + 1.2)), 0.2, 10, iron, iron, sides=sd)
    log_prism(geo, bow((9.0, 0.2, deck_z(9.2) + 1.2)), bow((1.6, -3.4, deck_z(2) + 0.95)), 0.17, 10, iron, iron, sides=sd)
    if lod != "far":
        board(geo, stern((-13.15, -1.1, 6.7)), stern((-13.15, 1.1, 6.7)), 0.14, 0.14, UP, 10, iron)
        # forecastle: windlass, bollards, a vent, the rail's stumps; the anchor hangs from the bow
        z = deck_z(11.5) + 0.05
        log_prism(geo, bow((11.2, -0.95, z + 0.45)), bow((11.2, 0.95, z + 0.45)), 0.36, 11, iron, rusty(87, 1.15), sides=pick(lod, 9, 6, 4))
        for y in (-1.05, 1.05):
            box_at(geo, bow((11.2, y, z + 0.35)), (0.7, 0.16, 0.85), 11, rusty(88, 0.9))
        for x, y in ((12.6, -0.6), (12.6, 0.6), (-14.0, -1.0), (-14.0, 1.0)):
            f = bow if x > 0 else stern
            zz = deck_z(x)
            log_prism(geo, f((x, y, zz)), f((x, y, zz + 0.45)), 0.14, 11, iron, iron, sides=sd)
        ax = [bow((12.2, -2.2, 2.6)), bow((12.3, -2.35, 1.0))]
        board(geo, ax[0], ax[1], 0.16, 0.16, (1, 0, 0), 11, iron)
        board(geo, ax[1] + Vector((-0.55, 0, 0.3)), ax[1], 0.22, 0.14, (0, 1, 0), 11, iron)
        board(geo, ax[1], ax[1] + Vector((0.55, 0, 0.3)), 0.22, 0.14, (0, 1, 0), 11, iron)
    # plates on the sand in the gap and along the hull
    for i in range(pick(lod, 13, 6, 2)):
        x, y = ((rng.uniform(-2.2, 1.6), rng.uniform(-2.6, 2.6)) if i % 2 == 0 else (rng.uniform(-6, 9), rng.choice((-1, 1)) * rng.uniform(3.5, 3.9)))
        rot = Matrix.Rotation(rng.uniform(0, TAU), 3, "Z") @ Matrix.Rotation(rng.uniform(-0.45, 0.45), 3, "X") @ Matrix.Rotation(rng.uniform(-0.3, 0.3), 3, "Y")
        box_at(geo, (x, y, rng.uniform(0.05, 0.3)), (rng.uniform(0.8, 1.9), rng.uniform(0.5, 1.1), 0.06), 14, rusty(90 + i, rng.uniform(0.8, 1.2)), rot)
    return [(kind, geo, Vector((0, 0, 0)))]


# ---------------------------------------------------------------------------
# Old pier
# ---------------------------------------------------------------------------


def pier_old(kind, lod):
    """18 x 3 m, the land end at -x; z = 0 is the sea level. Piles in pairs, cross beams, stringers, grey planks of which a
    third is gone, more towards the sea end."""
    geo = Geo()
    rng = random.Random(4001)
    wood, wet = timber(1.25, pale=True), None

    def pile_shader(tone):
        def sh(c):
            col = lerp3(hexc("#2e2f25"), mul3(TIMBER_PALE, tone), smooth(0.05, 0.75, c.p.z))  # weed and wet below
            return mul3(col, lerp(0.4, 1.05, smooth(0.05, 0.8, c.ao)))

        return sh

    sag = lambda x: -0.28 * smooth(2.5, 6.0, x) * smooth(9.5, 6.5, x) - 0.1 * smooth(-5, -2, x) * smooth(1, -2, x)  # noqa: E731
    sd = pick(lod, 7, 5, 4)
    xs = [-8.4, -5.6, -2.8, 0.0, 2.8, 5.6, 8.4]
    for i, x in enumerate(xs):
        for side in (-1, 1):
            up = {(1, 1): 2.15, (3, -1): 2.05, (4, 1): 1.85, (6, -1): 2.2, (6, 1): 1.6, (5, 1): 0.6}.get((i, side), 1.08 + sag(x))
            y = side * (1.28 + 0.05 * rng.random())
            lean = rng.uniform(-0.05, 0.05) + (0.12 if (i, side) == (6, -1) else 0)
            log_prism(geo, (x + lean * 5, y + side * 0.28, -5.0), (x + lean * (-up) * 0.3, y, up), 0.17 * rng.uniform(0.9, 1.15), 1 + i, pile_shader(rng.uniform(0.9, 1.2)), timber(1.45, pale=True), sides=sd)
            if lod == "near" and up > 1.5:  # old rope round the mooring piles
                log_prism(geo, (x, y, 1.45), (x, y, 1.62), 0.235, 1 + i, flat(hexc("#a3895c")), flat(hexc("#a3895c")), sides=7)
        if i != 5:
            board(geo, (x + 0.16, -1.5, 0.78 + sag(x)), (x + 0.16, 1.5, 0.8 + sag(x)), 0.2, 0.26, UP, 1 + i, wood)
        if lod != "far" and i % 2 == 0:
            board(geo, (x - 0.15, -1.35, -0.75), (x - 0.15, 1.3, 0.65), 0.07, 0.2, (0, 0, 1), 1 + i, pile_shader(1.0))
            if lod == "near":
                board(geo, (x - 0.24, 1.35, -0.75), (x - 0.24, -1.3, 0.65), 0.07, 0.2, (0, 0, 1), 1 + i, pile_shader(0.9))
    for y in (-1.05, 0.0, 1.05):
        if lod == "far" and y == 0.0:
            continue
        for a, b in zip(xs, xs[1:]):
            if (a, y) in ((5.6, 0.0), (2.8, 1.05)):
                continue
            board(geo, (a - 0.1, y, 1.0 + sag(a)), (b + 0.1, y, 1.0 + sag(b)), 0.16, 0.2, UP, 8, wood)
    # planks
    step = 0.36
    n = round(18 / step)
    gone = set()
    for i in range(n):
        x = -9 + step * (i + 0.5)
        if hash01(i, 77) < 0.13 + 0.22 * smooth(-3, 7, x) or i in (27, 28, 29, 39, 40, 41):
            gone.add(i)
    if lod == "far":
        runs, i = [], 0  # planks side by side as one board
        while i < n:
            j = i
            while j < n and j not in gone and j - i < 8:
                j += 1
            if j > i:
                runs.append((i, j))
            i = max(j, i + 1) if j == i or j in gone else j
        for a, b in runs:
            xa, xb = -9 + step * a, -9 + step * b
            board(geo, (xa, 0, 1.16 + sag(xa)), (xb, 0, 1.16 + sag(xb)), 2.9, 0.09, UP, 9 + (a % 5), timber(lerp(1.15, 1.5, hash01(a, 4)), pale=True))
    else:
        for i in range(n):
            x = -9 + step * (i + 0.5)
            tone = rng.uniform(0.95, 1.65)
            y0, y1 = -1.5 + rng.uniform(-0.04, 0.12), 1.5 - rng.uniform(-0.04, 0.12)
            skew, lift, kind_ = rng.uniform(-0.03, 0.03), rng.uniform(0, 0.02), rng.random()
            if i in gone:
                continue
            if kind_ < 0.1:
                y0 = rng.uniform(-0.4, 0.2)  # broken off half way
            elif kind_ < 0.17:
                y1 = rng.uniform(-0.2, 0.4)
            elif kind_ < 0.22:
                skew = rng.choice((-0.2, 0.2))
                lift = 0.07
            z = 1.16 + sag(x) + lift
            board(geo, (x - skew, y0, z), (x + skew, y1, z + (0.0 if kind_ > 0.22 else 0.02)), step - 0.05, 0.08, UP, 9 + i % 5, timber(tone, pale=True))
    if lod == "near":
        # one plank hangs into the water through the hole, a coil of rope, a crate left at the land end
        board(geo, (1.0, -0.7, 1.15), (1.5, 0.5, -0.6), 0.3, 0.07, (1, 0, 0), 14, timber(1.2, pale=True))
        for r, z in ((0.34, 1.26), (0.28, 1.36)):
            pts = [Vector((-4.3 + math.cos(TAU * k / 8) * r, 0.75 + math.sin(TAU * k / 8) * r, z)) for k in range(8)]
            for k in range(8):
                board(geo, pts[k], pts[(k + 1) % 8], 0.11, 0.11, UP, 14, flat(hexc("#a3895c")))
    if lod == "far":
        box_at(geo, (-6.9, -0.8, 1.55), (0.9, 0.85, 0.72), 14, timber(1.25, pale=True), Matrix.Rotation(0.3, 3, "Z"))
    else:
        box_at(geo, (-6.9, -0.8, 1.55), (0.85, 0.8, 0.7), 14, timber(1.35, pale=True), Matrix.Rotation(0.3, 3, "Z"))
        for dz in (1.3, 1.8):
            box_at(geo, (-6.9, -0.8, dz), (0.9, 0.85, 0.1), 14, timber(0.9), Matrix.Rotation(0.3, 3, "Z"))
    return [(kind, geo, Vector((0, 0, 0)))]


BUILDERS = {**{k: build_palm for k in PALMS}, "house_adobe_a": house_a, "house_adobe_b": house_b, "house_adobe_ruin": house_ruin,
            "lighthouse": lighthouse, "watchtower_ruin": watchtower, "shipwreck": shipwreck, "pier_old": pier_old}


_BUILT = {}


def build_kind(kind, lod):
    """[(mesh name, geo, origin)] with the shading done; `lod` near, mid or far."""
    if (kind, lod) not in _BUILT:
        out = BUILDERS[kind](kind, lod)
        if kind in PALMS:
            kit.finalize([g for _, g, _ in out], 0.0, 2.2, crown_w=(0.3, 0.15, 0.55))
        else:
            kit.finalize([g for _, g, _ in out], 0.0, 2.5)
        _BUILT[(kind, lod)] = out
    return _BUILT[(kind, lod)]


def metadata(kind):
    s = SPEC[kind]
    return {"kind": kind, "blocks": True, "footprint": s["footprint"], "height": s["height"],
            "colliders": s["colliders"] or [[0, 0, s["radius"]]], "front": s["front"],
            "frame": "glTF local frame, metres, Y up; collider circles [dx, dz, r] at scale 1"}


def file_name(kind, lod):
    return kind + ("" if lod == "near" else "_" + lod)


def run(kinds, lods):
    os.makedirs(OUT_DIR, exist_ok=True)
    for lod in lods:
        for kind in kinds:
            objs = [kit.make_object(nm, g, o) for nm, g, o in build_kind(kind, lod)]
            path = os.path.join(OUT_DIR, file_name(kind, lod) + ".glb")
            kit.export(objs, path)
            kit.remove_objects(objs)
            info = kit.inspect_glb(path)
            print("%-24s %5d tris  y %.2f..%.2f" % (file_name(kind, lod), info["tris"], info["ymin"], info["ymax"]))
    for kind in kinds:
        with open(os.path.join(OUT_DIR, kind + ".json"), "w", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps(metadata(kind), indent=2, sort_keys=True) + "\n")


def save_blend(path, kinds):
    """The built kinds in a .blend: one row per level of detail (near in front), the kinds side by side."""
    path = os.path.abspath(path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    x = 0.0
    for kind in kinds:
        w = max(8.0, SPEC[kind]["footprint"][0] + 4.0)
        for row, lod in enumerate(LODS):
            for nm, g, o in build_kind(kind, lod):
                kit.make_object("%s_%s_%s" % (kind, lod, nm), g, o).location = o + Vector((x + w / 2, 20.0 * row, 0))
        x += w
    bpy.ops.wm.save_as_mainfile(filepath=path)


def main():
    kinds = [k for k in KINDS if not kit.ONLY or k in kit.ONLY]
    kit.setup_scene()
    run(kinds, LODS)
    if "--save-blend" in kit.ARGS:
        save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], kinds)


if __name__ == "__main__":
    main()
