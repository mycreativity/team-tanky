"""Generate the island props (pines, shrubs, rocks, stones, grass tufts, rubble) as GLB.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/make_props.py

Output:
    assets/models/<kind>.glb and <kind>_far.glb for pine_a..e, shrub_a/b, rock_a..c, stone_a/b
    assets/models/tuft_a.glb, tuft_b.glb, rubble_a.glb, rubble_b.glb (no far version)
    shots/props/<kind>.png plus group.png, group_wide.png, damaged.png, rubble.png (check images)

Every model: Blender Z-up is exported as glTF Y-up, base at the origin, metres, one material,
vertex colours in COLOR_0, flat facets, and a float vertex attribute _PART:
    pines:  0 trunk, 1..14 crown clumps (far: 1..4), 15 splintered break surface
    rocks:  1..9 per boulder; shrubs: 1..n per lump; stones and tufts: 1; rubble: 1..9 cycling
Every pine GLB holds two meshes, `stump` and `upper`; the origin of `upper` is the break point.

The script is deterministic: every kind has a fixed seed and nothing depends on time.
Pass `-- --no-render` after the script path to skip the check images.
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

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "assets", "models")
SHOT_DIR = os.path.join(ROOT, "shots", "props")
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
RENDER = "--no-render" not in ARGS

TAU = math.tau
PINE_H = 15.0

# Triangle limits (near, far) per family.
LIMITS = {
    "pine": (520, 60),
    "shrub": (90, 20),
    "rock": (360, 48),
    "stone": (40, 12),
    "tuft": (16, None),
    "rubble": (260, None),
}

# ---------------------------------------------------------------------------
# Colour helpers (colours are authored in sRGB, written to Blender as linear)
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


def face_jitter(i, amount):
    """Deterministic per-face brightness jitter in [1 - amount, 1 + amount]."""
    h = (i * 2654435761 + 97) % 4294967296
    return 1.0 + amount * ((h % 1000) / 500.0 - 1.0)


TRUNK = hexc("#3a2c22")
WOOD = hexc("#d8c08a")
NEEDLE_LIT = hexc("#4f6a34")
NEEDLE_DARK = hexc("#2f4426")
SHRUB = hexc("#51682f")
ROCK_GREY = hexc("#9a9690")
ROCK_WARM = hexc("#a89c86")
ROCK_SHADE = hexc("#4c4f5a")
TUFT = hexc("#b0a85a")

# ---------------------------------------------------------------------------
# Geometry container
# ---------------------------------------------------------------------------


class Geo:
    """Triangles with per-vertex _PART and a shader per face that gives corner colours."""

    def __init__(self):
        self.v = []
        self.part = []
        self.f = []
        self.shader = []

    def vert(self, co, part):
        self.v.append(Vector(co))
        self.part.append(float(part))
        return len(self.v) - 1

    def tri(self, a, b, c, shader, outward=None, centre=None):
        """Add a triangle; flip it so its normal points away from `centre` or along `outward`."""
        n = (self.v[b] - self.v[a]).cross(self.v[c] - self.v[a])
        if centre is not None:
            mid = (self.v[a] + self.v[b] + self.v[c]) / 3.0
            if n.dot(mid - Vector(centre)) < 0.0:
                b, c = c, b
        elif outward is not None:
            if n.dot(Vector(outward)) < 0.0:
                b, c = c, b
        self.f.append((a, b, c))
        self.shader.append(shader)

    def tris(self):
        return len(self.f)

    def colours(self, post=None):
        """Corner colours (sRGB) in face order."""
        out = []
        for i, (face, sh) in enumerate(zip(self.f, self.shader)):
            p0, p1, p2 = (self.v[k] for k in face)
            n = (p1 - p0).cross(p2 - p0)
            n = n.normalized() if n.length > 1e-12 else Vector((0, 0, 1))
            jit = face_jitter(i, 0.04)
            for k in face:
                col = mul3(sh(self.v[k], n), jit)
                if post is not None:
                    col = post(self.v[k], col, self.part[k])
                out.append(col)
        return out

    def bounds(self):
        xs = [p.x for p in self.v]
        ys = [p.y for p in self.v]
        zs = [p.z for p in self.v]
        return (min(xs), min(ys), min(zs)), (max(xs), max(ys), max(zs))


def hull(points):
    """Convex hull of points as (verts, triangles)."""
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in points]
    bm.verts.index_update()
    res =bmesh.ops.convex_hull(bm, input=vs, use_existing_faces=False)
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


def fib_sphere(n, rng, jitter):
    pts = []
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(n):
        z = 1.0 - 2.0 * (i + 0.5) / n
        r = math.sqrt(max(0.0, 1.0 - z * z))
        a = i * golden + rng.uniform(-jitter, jitter)
        z += rng.uniform(-jitter, jitter) * 0.5
        pts.append(Vector((math.cos(a) * r, math.sin(a) * r, z)))
    return pts


# ---------------------------------------------------------------------------
# Foliage clump: an irregular, chunky pad of needles with drooping tufts
# ---------------------------------------------------------------------------


def clump(geo, centre, R, Hc, rng, part, shader_fn, n=16, lobes=2, apex_z=None, tilt=0.0,
          tilt_dir=0.0, flat=False, stretch=1.0, droop=0.0):
    """One irregular clump of needles: a lobed convex hull.

    flat=True gives a needle pad: much wider than thick, a flat top, a flat dark underside and an
    outer edge that droops; `stretch` lengthens it along `tilt_dir` (outward from the trunk) so it
    reads as a branch of needles. flat=False gives a rounder tuft (shrubs, the top of a pine).
    `shader_fn(z0, z1)` returns the face shader for the clump's actual height range.
    Returns the number of triangles added.
    """
    c = Vector(centre)
    rot = rng.uniform(0.0, TAU)
    rotm = Matrix.Rotation(tilt, 3, Vector((-math.sin(tilt_dir), math.cos(tilt_dir), 0.0)))
    # stretch along the outward direction, squeeze across it
    ca, sa = math.cos(tilt_dir), math.sin(tilt_dir)
    ex, ey = stretch, 1.0 / math.sqrt(stretch)

    def shape(p):
        u = p.x * ca + p.y * sa
        v = -p.x * sa + p.y * ca
        u *= ex
        v *= ey
        return Vector((u * ca - v * sa, u * sa + v * ca, p.z))

    pts = []
    n_top = 3 if n >= 12 else 0
    n_bot = 2 if n >= 12 else 1
    n_ring = n - n_top - n_bot - 1
    lobe_idx = rng.sample(range(n_ring), min(lobes, n_ring))
    for i in range(n_ring):
        a = rot + TAU * i / n_ring + rng.uniform(-0.28, 0.28) * TAU / n_ring
        r = R * rng.uniform(0.8, 0.98)
        if i in lobe_idx:
            r *= rng.uniform(1.12, 1.26)
        if flat:
            z = Hc * rng.uniform(-0.12, 0.06) - droop * Hc * (r / R) ** 2
        else:
            z = Hc * rng.uniform(-0.2, 0.12)
        pts.append(Vector((math.cos(a) * r, math.sin(a) * r, z)))
    for k in range(n_top):
        a = rot + TAU * (k + 0.5) / n_top + rng.uniform(-0.4, 0.4)
        if flat:
            r, z = R * rng.uniform(0.4, 0.62), Hc * rng.uniform(0.34, 0.42)
        else:
            r, z = R * rng.uniform(0.32, 0.58), Hc * rng.uniform(0.3, 0.46)
        pts.append(Vector((math.cos(a) * r, math.sin(a) * r, z)))
    pts.append(Vector((rng.uniform(-0.15, 0.15) * R, rng.uniform(-0.15, 0.15) * R,
                       Hc * (rng.uniform(0.42, 0.48) if flat else rng.uniform(0.5, 0.62)))))
    for k in range(n_bot):
        a = rot + TAU * k / n_bot + rng.uniform(-0.5, 0.5)
        r = R * rng.uniform(0.25, 0.5)
        pts.append(Vector((math.cos(a) * r, math.sin(a) * r,
                           -Hc * (rng.uniform(0.3, 0.36) if flat else rng.uniform(0.34, 0.42)))))
    world = [c + rotm @ shape(p) for p in pts]
    if apex_z is not None:
        top = max(range(len(world)), key=lambda i: world[i].z)
        world[top].z = apex_z
    hv, ht = hull(world)
    z0 = min(p.z for p in hv)
    z1 = max(p.z for p in hv)
    sh = shader_fn(z0, z1)
    ids = [geo.vert(p, part) for p in hv]
    ctr = sum(hv, Vector((0, 0, 0))) / len(hv)
    for t in ht:
        geo.tri(ids[t[0]], ids[t[1]], ids[t[2]], sh, centre=ctr)
    return len(ht)


def gradient_shader(dark, lit, z0, z1, gamma=1.3):
    """Lit on top, dark underneath; faces that look down are darker still."""

    def sh(p, n):
        t = clamp01((p.z - z0) / max(1e-6, z1 - z0)) ** gamma
        col = lerp3(dark, lit, t)
        if n.z < -0.2:
            col = mul3(col, 0.85)
        return col

    return sh


# ---------------------------------------------------------------------------
# Pines
# ---------------------------------------------------------------------------

PINES = {
    # family, seed, clump count, lean in degrees, trunk visible fraction, crown reach (m), tint
    "pine_a": dict(family="pointed", seed=1101, clumps=12, lean=0.0, trunk_vis=0.30,
                   crown_r=2.9, tint=(1.0, 1.0, 1.0)),
    "pine_b": dict(family="pointed", seed=2207, clumps=11, lean=5.0, trunk_vis=0.27,
                   crown_r=2.4, tint=(0.94, 0.98, 1.02)),
    "pine_c": dict(family="pointed", seed=3313, clumps=14, lean=0.0, trunk_vis=0.32,
                   crown_r=3.1, tint=(1.04, 1.02, 0.95)),
    "pine_d": dict(family="round", seed=4421, clumps=11, lean=6.0, trunk_vis=0.52,
                   crown_r=4.3, tint=(0.9, 0.93, 0.9)),
    "pine_e": dict(family="round", seed=5527, clumps=10, lean=0.0, trunk_vis=0.48,
                   crown_r=3.8, tint=(0.86, 0.9, 0.92)),
}

NEAR_CLUMP_POINTS = 14  # shrub lumps: convex hull of 14 points, at most 24 triangles
BLOB_POINTS = 7         # one tuft of a needle pad: at most 10 triangles


def blob(geo, centre, r, thick, a, rng, part, shader_fn, stretch=1.3):
    """One flat tuft of needles: a convex hull of 7 points, longer along direction `a`."""
    ca, sa = math.cos(a), math.sin(a)
    pts = []
    rot = rng.uniform(0, TAU)
    for i in range(BLOB_POINTS - 2):
        t = rot + TAU * i / (BLOB_POINTS - 2) + rng.uniform(-0.35, 0.35)
        rr = r * rng.uniform(0.72, 1.0)
        u, v = math.cos(t) * rr * stretch, math.sin(t) * rr / math.sqrt(stretch)
        pts.append(Vector((centre.x + u * ca - v * sa, centre.y + u * sa + v * ca,
                           centre.z + thick * rng.uniform(-0.18, 0.08))))
    pts.append(centre + Vector((rng.uniform(-0.2, 0.2) * r, rng.uniform(-0.2, 0.2) * r, thick * 0.5)))
    pts.append(centre + Vector((rng.uniform(-0.15, 0.15) * r, rng.uniform(-0.15, 0.15) * r, -thick * 0.45)))
    hv, ht = hull(pts)
    sh = shader_fn(min(p.z for p in hv), max(p.z for p in hv))
    ids = [geo.vert(p, part) for p in hv]
    ctr = sum(hv, Vector((0, 0, 0))) / len(hv)
    for tri_ in ht:
        geo.tri(ids[tri_[0]], ids[tri_[1]], ids[tri_[2]], sh, centre=ctr)
    return len(ht)


def needle_pad(geo, base, d, rng, part, shader_fn):
    """A branch of needles: three overlapping flat tufts from the trunk outwards.

    Together they make a ragged, non-convex pad, much wider than thick, drooping at the tip.
    """
    a = d["a"]
    out = Vector((math.cos(a), math.sin(a), 0.0))
    side = Vector((-out.y, out.x, 0.0))
    n = 0
    for j in range(3):
        t = (j + 0.55) / 3.0
        c = (base + out * (d["reach"] * t) + side * (rng.uniform(-1.0, 1.0) * d["fan"] * d["width"])
             + Vector((0, 0, -d["droop"] * d["reach"] * t * t + rng.uniform(-0.12, 0.12))))
        r = d["width"] * lerp(0.74, 0.5, t) * rng.uniform(0.9, 1.1)
        n += blob(geo, c, r, d["thick"] * lerp(1.0, 0.75, t), a + rng.uniform(-0.3, 0.3), rng, part,
                  shader_fn, stretch=d["stretch"])
    return n


def pad(rng, z, reach, a, width=0.68, thick=(0.65, 1.0), droop=0.12, fan=0.25, stretch=1.25):
    """Descriptor of a needle pad whose tip reaches `reach` metres from the trunk."""
    return dict(kind="pad", z=z, a=a, reach=reach, width=max(1.0, reach * width),
                thick=min(thick[1], max(thick[0], reach * 0.3)), droop=droop, fan=fan,
                stretch=stretch)


def crown_layout(spec, rng, far):
    """Return crown descriptors in tree space (no lean applied)."""
    H = PINE_H
    z_base = spec["trunk_vis"] * H
    cr = spec["crown_r"]
    golden = math.pi * (3.0 - math.sqrt(5.0))
    a0 = rng.uniform(0, TAU)
    out = []
    if spec["family"] == "pointed":
        # flat, drooping needle pads in irregular tiers with gaps; pads shrink towards the top,
        # which ends in a small ragged tuft. Far: one wide pad per tier and the tuft.
        tiers = {11: [2, 2, 2, 2, 2], 12: [3, 2, 2, 2, 2], 14: [3, 3, 2, 2, 2, 1]}[spec["clumps"]]
        if far:
            tiers = [1, 1, 1]
        nt = len(tiers)
        for t, count in enumerate(tiers):
            u = t / (nt - 1)
            z = lerp(z_base + 0.6, H - 2.9, u) + rng.uniform(-0.25, 0.25)
            reach = cr * lerp(1.0, 0.42, u)
            for k in range(count):
                a = a0 + t * golden * 1.6 + TAU * k / count + rng.uniform(-0.5, 0.5)
                rk = reach * rng.uniform(0.82, 1.1)
                if far:
                    # one wide tuft per tier, a little off the trunk on alternating sides
                    out.append(dict(kind="farpad", z=z, a=a, reach=rk * 1.1, thick=1.4, off=0.18,
                                    size=0.85, stretch=1.2))
                else:
                    out.append(pad(rng, z + rng.uniform(-0.2, 0.2), rk, a))
        out.append(dict(kind="tuft", z=H - 1.5, far=far))
        return out
    # broad pine: a long bare trunk and, high up, a few layers of long horizontal needle branches,
    # widest in the middle so the crown is rounded and open, with a flat top (no spire)
    layers = {11: [3, 3, 3, 2], 10: [3, 3, 2, 2]}[spec["clumps"]]
    zs = [z_base + 0.6, z_base + 2.5, z_base + 4.4, H - 1.1]
    reaches = [0.85, 1.0, 0.8, 0.45]
    if far:
        layers, zs, reaches = [3, 1], [z_base + 2.6, H - 1.4], [0.95, 0.4]
    for li, count in enumerate(layers):
        for k in range(count):
            a = a0 + li * 1.3 + TAU * k / count + rng.uniform(-0.35, 0.35)
            rk = cr * reaches[li] * rng.uniform(0.85, 1.1)
            z = zs[li] + rng.uniform(-0.35, 0.35)
            if far:
                out.append(dict(kind="farpad", z=z, a=a, reach=rk, thick=0.9, off=0.45, size=0.55,
                                stretch=1.35))
            else:
                out.append(pad(rng, z, rk, a, width=0.6, thick=(0.6, 0.85), droop=0.08, fan=0.3))
    return out


_PINE_SCALE = {}


def build_pine(kind, far=False, tint_override=None):
    """Return (stump_geo, upper_geo, break_point) for one pine kind.

    The near and far versions share the trunk: same lean, same break point, same scale, so a
    tree (whole or broken) does not jump when the game swaps between them.
    """
    spec = PINES[kind]
    rng = random.Random(spec["seed"] * 10 + (1 if far else 0))
    trng = random.Random(spec["seed"] * 10 + 7)
    H = PINE_H
    tint = tint_override or spec["tint"]
    lean = math.radians(spec["lean"])
    lean_dir = trng.uniform(0, TAU)
    lx, ly = math.cos(lean_dir) * math.tan(lean), math.sin(lean_dir) * math.tan(lean)

    def axis(z):
        bend = 1.0 - 0.25 * z / H
        return Vector((lx * z * bend, ly * z * bend, z))

    r0, r_top = 0.30, 0.07

    def radius(z):
        flare = 0.06 * max(0.0, 1.0 - z / 0.8)
        return lerp(r0, r_top, z / H) + flare

    h_break = trng.uniform(1.35, 1.65)
    sides = 3 if far else 6
    rot = trng.uniform(0, TAU)

    def trunk_shader(p, n):
        k = lerp(0.7, 1.0, smooth(0.0, 1.2, p.z))  # foot 30% darker (L5)
        return mul3(TRUNK, k * lerp(1.0, 1.12, smooth(2.0, 10.0, p.z)))

    def wood_shader(p, n):
        # pale fresh wood, a touch darker towards the bark rim
        rr = math.hypot(p.x - axis(p.z).x, p.y - axis(p.z).y)
        return mul3(WOOD, lerp(1.04, 0.86, clamp01(rr / radius(h_break))))

    def ring(geo, z, part, rfac=1.0, n=sides, phase=0.0):
        c = axis(z)
        r = radius(z) * rfac
        return [geo.vert((c.x + r * math.cos(rot + phase + TAU * k / n),
                          c.y + r * math.sin(rot + phase + TAU * k / n), z), part) for k in range(n)]

    def walls(geo, zs):
        rings = [ring(geo, z, 0) for z in zs]
        for z_lo, z_hi, lo, hi in zip(zs, zs[1:], rings, rings[1:]):
            ctr = axis((z_lo + z_hi) / 2)
            for k in range(sides):
                k2 = (k + 1) % sides
                geo.tri(lo[k], lo[k2], hi[k2], trunk_shader, centre=ctr)
                geo.tri(lo[k], hi[k2], hi[k], trunk_shader, centre=ctr)
        return rings

    def break_cap(geo, direction):
        """Jagged splintered surface at the break, reaching into the other part (hidden)."""
        c = axis(h_break)
        outer = ring(geo, h_break, 15, rfac=0.97)
        up = Vector((0, 0, direction))
        if far:
            tip = geo.vert(c + up * 0.25, 15)
            for k in range(sides):
                geo.tri(outer[k], outer[(k + 1) % sides], tip, wood_shader, outward=up)
            return
        # two splinters per side; one side of the break tears much higher than the other
        n_in = 2 * sides
        tear = trng.uniform(0, TAU)
        inner = []
        for k in range(n_in):
            a = rot + TAU * (k + 0.5) / n_in + trng.uniform(-0.15, 0.15)
            rr = radius(h_break) * trng.uniform(0.38, 0.86)
            lift = 0.5 + 0.5 * math.cos(a - tear)
            spike = trng.uniform(0.25, 0.55) * lift if k % 2 == 0 else trng.uniform(0.03, 0.16)
            hz = h_break + direction * (0.04 + spike)
            ci = axis(hz)
            inner.append(geo.vert((ci.x + rr * math.cos(a), ci.y + rr * math.sin(a), hz), 15))
        mid = geo.vert(c + up * trng.uniform(0.08, 0.2), 15)
        for k in range(sides):
            k2 = (k + 1) % sides
            i0, i1, i2 = inner[2 * k], inner[2 * k + 1], inner[(2 * k + 2) % n_in]
            geo.tri(outer[k], outer[k2], i1, wood_shader, outward=up)
            geo.tri(outer[k], i1, i0, wood_shader, outward=up)
            geo.tri(outer[k2], i2, i1, wood_shader, outward=up)
        for k in range(n_in):
            geo.tri(inner[k], inner[(k + 1) % n_in], mid, wood_shader, outward=up)

    stump = Geo()
    walls(stump, [0.0, h_break])
    break_cap(stump, +1.0)

    upper = Geo()
    trunk_top = H * (0.80 if spec["family"] == "round" else 0.9)
    if far:
        walls(upper, [h_break, trunk_top])
    else:
        rings = walls(upper, [h_break, 0.5 * H, trunk_top])
        top = upper.vert(axis(trunk_top + 0.6), 0)
        last = rings[-1]
        for k in range(sides):
            upper.tri(last[k], last[(k + 1) % sides], top, trunk_shader, centre=axis(trunk_top - 0.2))
    break_cap(upper, -1.0)

    # crown
    layout = crown_layout(spec, rng, far)
    lit = mul3(NEEDLE_LIT, tint)
    dark = mul3(NEEDLE_DARK, tint)
    crown_min = [1e9]
    for i, d in enumerate(layout):
        part = i + 1
        prng = random.Random(spec["seed"] * 100 + i * 7 + (3 if far else 0))
        bright = prng.uniform(0.93, 1.07)

        def shader_fn(z0, z1, bright=bright):
            crown_min[0] = min(crown_min[0], z0)
            return gradient_shader(mul3(dark, bright), mul3(lit, bright), z0, z1)

        if d["kind"] == "pad":
            base = axis(d["z"])
            needle_pad(upper, base, d, prng, part, shader_fn)
            if spec["family"] == "round" and d["reach"] > 0.45 * spec["crown_r"]:
                # a thin branch from the trunk up and out under the pad, visible in the gaps
                out_dir = Vector((math.cos(d["a"]), math.sin(d["a"]), 0.0))
                branch(upper, axis(d["z"] - 1.5), base + out_dir * d["reach"] * 0.55
                       - Vector((0, 0, d["thick"] * 0.3)), 0.1, trunk_shader)
        elif d["kind"] == "tuft":
            # the top of a pointed pine: two small upright tufts, ragged, ending at the top
            top = axis(d["z"])
            blob(upper, top, 0.62, 1.1, prng.uniform(0, TAU), prng, part, shader_fn, stretch=1.1)
            if not d["far"]:
                blob(upper, axis(d["z"] + 0.8) + Vector((prng.uniform(-0.1, 0.1), 0.0, 0.0)),
                     0.4, 1.4, prng.uniform(0, TAU), prng, part, shader_fn, stretch=1.0)
        else:  # far pad: a single flat tuft along the branch
            out_dir = Vector((math.cos(d["a"]), math.sin(d["a"]), 0.0))
            blob(upper, axis(d["z"]) + out_dir * d["reach"] * d["off"], d["reach"] * d["size"],
                 d["thick"], d["a"], prng, part, shader_fn, stretch=d["stretch"])

    def crown_post(p, col, part):
        if 1 <= part <= 14:
            col = mul3(col, lerp(0.7, 1.0, smooth(crown_min[0], crown_min[0] + 2.4, p.z)))  # L5
            # lower tiers sit in the shade of the upper ones
            return mul3(col, lerp(0.85, 1.0, clamp01((p.z - crown_min[0]) / (H - crown_min[0]))))
        return col

    stump.post = crown_post
    upper.post = crown_post
    # exact height: the near tree is scaled about its foot so the crown tops out at PINE_H; the
    # far tree reuses that scale (shared trunk) and only its crown is stretched to PINE_H
    if far:
        if kind not in _PINE_SCALE:
            build_pine(kind, far=False)
        k = _PINE_SCALE[kind]
    else:
        k = H / max(p.z for p in upper.v)
        _PINE_SCALE[kind] = k
    for g in (stump, upper):
        for p in g.v:
            p *= k
    crown = [p for p, part in zip(upper.v, upper.part) if 1 <= part <= 14]
    if far:
        zb = min(p.z for p in crown)
        f = (H - zb) / (max(p.z for p in crown) - zb)
        for p in crown:
            p.z = zb + (p.z - zb) * f
    crown_min[0] = min(p.z for p in crown)
    return stump, upper, axis(h_break) * k


def branch(geo, a, b, r, shader):
    """Three-sided prism from a to b, no caps (both ends are hidden)."""
    d = (b - a).normalized()
    side = d.cross(Vector((0, 0, 1)))
    if side.length < 1e-6:
        side = Vector((1, 0, 0))
    side.normalize()
    up = side.cross(d)
    ra, rb = [], []
    for k in range(3):
        ang = TAU * k / 3
        o = side * math.cos(ang) + up * math.sin(ang)
        ra.append(geo.vert(a + o * r, 0))
        rb.append(geo.vert(b + o * r * 0.6, 0))
    for k in range(3):
        k2 = (k + 1) % 3
        mid = (a + b) / 2
        geo.tri(ra[k], ra[k2], rb[k2], shader, centre=mid)
        geo.tri(ra[k], rb[k2], rb[k], shader, centre=mid)


# ---------------------------------------------------------------------------
# Shrubs
# ---------------------------------------------------------------------------

SHRUBS = {
    # lumps: (x, y, R, Hc); the first lump sets the height
    "shrub_a": dict(seed=6131, height=1.6, lumps=[(0.0, 0.0, 0.9, 1.65), (0.8, 0.3, 0.65, 1.1),
                                                  (-0.62, 0.48, 0.6, 1.0)]),
    "shrub_b": dict(seed=7247, height=1.1, lumps=[(0.0, 0.0, 0.95, 1.15), (0.9, -0.3, 0.68, 0.85),
                                                  (-0.8, -0.22, 0.62, 0.8)]),
}


def build_shrub(kind, far=False):
    spec = SHRUBS[kind]
    rng = random.Random(spec["seed"] * 10 + (1 if far else 0))
    geo = Geo()
    lumps = spec["lumps"][:1] if far else spec["lumps"]
    H = spec["height"]
    for i, (x, y, R, Hc) in enumerate(lumps):
        if far:
            R *= 1.3
        zc = 0.4 * Hc - 0.06  # the flat underside sits just below the ground

        def shader_fn(z0, z1):
            return gradient_shader(mul3(SHRUB, 0.62), mul3(SHRUB, 1.12), max(0.0, z0), z1)

        clump(geo, (x, y, zc), R, Hc, rng, i + 1, shader_fn, n=12 if far else 14, lobes=2,
              apex_z=H if i == 0 else None)
    geo.post = lambda p, col, part: mul3(col, lerp(0.7, 1.0, smooth(0.0, 0.5, p.z)))
    return geo


# ---------------------------------------------------------------------------
# Rocks, stones, rubble
# ---------------------------------------------------------------------------

# Boulder: (x, y, z, ax, ay, az, tilt_deg, points, on_ground), in metres before the final fit.
# Like weathered granite tors: big, soft, rounded masses with flat tops; the tallest part is a
# boulder resting on another one, never a single tall pointed block.
ROCKS = {
    "rock_a": dict(seed=8111, width=12.5, spread=1.15, boulders=[
        (0.0, 0.0, 1.0, 3.4, 2.9, 3.0, 3, 40, True),
        (0.6, 0.3, 3.9, 2.5, 2.1, 2.6, 8, 30, False),
        (3.7, -0.5, 0.8, 2.0, 1.8, 1.7, 14, 26, True),
        (-3.5, 0.4, 0.7, 1.9, 1.7, 1.6, 12, 22, True),
        (1.3, -2.7, 0.3, 1.2, 1.0, 0.9, 8, 18, True),
    ]),
    "rock_b": dict(seed=8222, width=14.0, spread=1.0, boulders=[
        (-1.0, 0.0, 1.2, 2.9, 2.4, 3.0, 3, 36, True),
        (2.7, 0.4, 1.0, 2.5, 2.2, 2.6, 6, 30, True),
        (0.7, 0.1, 3.9, 2.0, 1.7, 1.8, 10, 24, False),
        (-4.5, 0.3, 0.6, 1.9, 1.6, 1.6, 12, 24, True),
        (5.3, -0.3, 0.5, 1.6, 1.4, 1.4, 12, 20, True),
        (-1.6, -2.4, 0.3, 1.1, 1.0, 0.9, 8, 16, True),
        (2.4, 2.6, 0.3, 1.2, 1.0, 1.0, 8, 18, True),
    ]),
    "rock_c": dict(seed=8333, width=13.0, spread=1.05, boulders=[
        (0.0, 0.0, 1.1, 3.0, 2.7, 2.8, 3, 32, True),
        (-0.4, 0.5, 3.8, 1.9, 1.7, 1.7, 8, 26, False),
        (3.4, 0.8, 0.8, 2.0, 1.8, 1.8, 10, 24, True),
        (-3.3, 1.0, 0.8, 1.9, 1.7, 1.7, 10, 20, True),
        (1.0, 3.2, 0.6, 1.6, 1.4, 1.4, 8, 20, True),
        (-0.8, -3.1, 0.5, 1.6, 1.3, 1.3, 8, 16, True),
        (4.4, -1.8, 0.3, 1.1, 1.0, 0.9, 8, 16, True),
        (-4.5, -1.6, 0.3, 1.2, 1.0, 0.9, 8, 14, True),
        (-1.8, 3.7, 0.2, 0.9, 0.8, 0.7, 6, 14, True),
    ]),
}
ROCK_TOP = 6.0
ROCK_SINK = 0.8


def boulder_points(rng, centre, axes, tilt_deg, n, tilt_towards=None):
    """Points for one rounded, faceted boulder: a gently jittered ellipsoid with a broad flat top,
    a flat underside and two soft flat sides, tilted so it leans on its neighbours."""
    pts = fib_sphere(n, rng, 0.15)
    yaw = rng.uniform(0, TAU)
    if tilt_towards is not None and tilt_towards.length > 1e-6:
        tdir = math.atan2(tilt_towards.y, tilt_towards.x)
    else:
        tdir = rng.uniform(0, TAU)
    tilt = Matrix.Rotation(math.radians(tilt_deg), 3, Vector((-math.sin(tdir), math.cos(tdir), 0)))
    m = tilt @ Matrix.Rotation(yaw, 3, "Z")
    planes = [(Vector((0, 0, 1)), rng.uniform(0.5, 0.6) * axes[2]),
              (Vector((0, 0, -1)), rng.uniform(0.6, 0.7) * axes[2])]
    a0 = rng.uniform(0, TAU)
    for j in range(2 if n >= 12 else 1):
        a = a0 + math.pi * j + rng.uniform(-0.6, 0.6)
        nrm = Vector((math.cos(a), math.sin(a), rng.uniform(-0.1, 0.25))).normalized()
        reach = math.sqrt((nrm.x * axes[0]) ** 2 + (nrm.y * axes[1]) ** 2 + (nrm.z * axes[2]) ** 2)
        planes.append((nrm, rng.uniform(0.86, 0.93) * reach))
    out = []
    for p in pts:
        k = rng.uniform(0.93, 1.03)
        q = Vector((p.x * axes[0] * k, p.y * axes[1] * k, p.z * axes[2] * k))
        for nrm, off in planes:
            d = q.dot(nrm)
            if d > off:
                q -= nrm * (d - off)
        out.append(Vector(centre) + m @ q)
    return out, m


def ellipsoid_dist(p, centre, axes, m):
    q = m.transposed() @ (p - centre)
    return math.sqrt((q.x / axes[0]) ** 2 + (q.y / axes[1]) ** 2 + (q.z / axes[2]) ** 2)


def rock_shader_factory(base, foot_z, others, warm=ROCK_WARM):
    """Cool grey, warm on top faces, crevices and the foot 35% darker (K2, L5)."""

    def sh(p, n):
        col = lerp3(base, mul3(warm, base[0] / ROCK_GREY[0]), 0.6 * smooth(0.45, 0.9, n.z))
        if n.z < -0.25:
            col = lerp3(col, ROCK_SHADE, 0.25)
        crev = 0.0
        for (c, axes, m) in others:
            d = ellipsoid_dist(p, c, axes, m)
            crev = max(crev, 1.0 - smooth(1.0, 1.3, d))
        foot = 1.0 - smooth(foot_z, foot_z + 0.9, p.z)
        return mul3(col, 1.0 - 0.35 * max(crev, foot))

    return sh


def build_boulders(geo, rng, items, foot_z, palette_rng, adjust=None):
    """items: list of (centre, axes, tilt_deg, n, part). Adds hulls with crevice-aware shading.

    `adjust(list_of_point_lists)` may move the boulders before the hulls are taken; it returns
    (new_point_lists, [(scale, offset)]) so the crevice test can follow every boulder.
    """
    shapes = []
    centroid = Vector((0, 0, 0))
    for it in items:
        centroid += Vector(it[0])
    centroid /= max(1, len(items))
    for (c, axes, tilt, n, part) in items:
        towards = centroid - Vector(c)
        towards.z = 0
        pts, m = boulder_points(rng, c, axes, tilt, n, towards)
        shapes.append((pts, Vector(c), axes, m, part))
    if adjust is not None:
        new_pts, xforms = adjust([sh[0] for sh in shapes])
        shapes = [(q, Vector((c.x * k.x, c.y * k.y, c.z * k.z)) + off,
                   (axes[0] * k.x, axes[1] * k.y, axes[2] * k.z), m, part)
                  for q, (k, off), (_, c, axes, m, part) in zip(new_pts, xforms, shapes)]
    for idx, (pts, c, axes, m, part) in enumerate(shapes):
        hv, ht = hull(pts)
        others = [(s[1], s[2], s[3]) for j, s in enumerate(shapes) if j != idx]
        tone = palette_rng.uniform(0.93, 1.06)
        cool = palette_rng.uniform(-0.02, 0.02)
        base = (ROCK_GREY[0] * tone * (1 - cool), ROCK_GREY[1] * tone, ROCK_GREY[2] * tone * (1 + cool))
        sh = rock_shader_factory(base, foot_z, others)
        ids = [geo.vert(p, part) for p in hv]
        ctr = sum(hv, Vector((0, 0, 0))) / len(hv)
        for t in ht:
            geo.tri(ids[t[0]], ids[t[1]], ids[t[2]], sh, centre=ctr)


def build_rock(kind, far=False):
    spec = ROCKS[kind]
    rng = random.Random(spec["seed"] * 10 + (1 if far else 0))
    prng = random.Random(spec["seed"] * 10 + 5)
    chosen = spec["boulders"][:3] if far else spec["boulders"]
    items, grounded = [], []
    for i, b in enumerate(chosen):
        # pull boulders 20% towards the middle so they fuse into one mass with crevices between
        sp = spec["spread"]  # horizontal size of the whole formation
        c = (b[0] * 0.8 * sp, b[1] * 0.8 * sp, b[2])
        axes = (b[3] * sp, b[4] * sp, b[5] * 0.78)
        if far and i > 0:
            # the far version has only three boulders: make the side one cover the others
            axes = (axes[0] * 1.35, axes[1] * 1.25, axes[2] * 1.05)
        tilt = b[6] if i == 0 else b[6] + 8.0
        items.append((c, axes, tilt, 10 if far else b[7], i + 1))
        grounded.append(b[8])

    def adjust(all_pts):
        # one uniform scale so the formation spans -ROCK_SINK..ROCK_TOP, then (a little) narrower
        # if needed so it is about twice as wide as high
        zmin = min(p.z for pts in all_pts for p in pts)
        zmax = max(p.z for pts in all_pts for p in pts)
        k = (ROCK_TOP + ROCK_SINK) / (zmax - zmin)
        shift = -ROCK_SINK - zmin * k
        xs = [p.x for pts in all_pts for p in pts]
        f = max(0.85, min(1.0, spec["width"] / ((max(xs) - min(xs)) * k)))
        kv = Vector((k * f, k * f, k))
        out, xforms = [], []
        for i, pts in enumerate(all_pts):
            q = [Vector((p.x * kv.x, p.y * kv.y, p.z * k + shift)) for p in pts]
            extra = 0.0
            if grounded[i]:
                # boulders on the ground reach at least 0.3 m into it, never below -ROCK_SINK
                extra = min(0.0, -0.3 - min(p.z for p in q))
                q = [Vector((p.x, p.y, max(-ROCK_SINK, p.z + extra))) for p in q]
            out.append(q)
            xforms.append((kv, Vector((0.0, 0.0, shift + extra))))
        return out, xforms

    geo = Geo()
    build_boulders(geo, rng, items, 0.0, prng, adjust)
    return geo


def fit_height(geo, zmin, zmax):
    """Scale and shift z so the geometry spans exactly [zmin, zmax]."""
    lo, hi = geo.bounds()
    k = (zmax - zmin) / (hi[2] - lo[2])
    for p in geo.v:
        p.z = zmin + (p.z - lo[2]) * k


STONES = {
    "stone_a": dict(seed=9101, axes=(0.5, 0.41, 0.4), sink=0.12),
    "stone_b": dict(seed=9202, axes=(0.5, 0.36, 0.3), sink=0.08),
}


def build_stone(kind, far=False):
    spec = STONES[kind]
    rng = random.Random(spec["seed"] * 10 + (1 if far else 0))
    prng = random.Random(spec["seed"] * 10 + 5)
    a = spec["axes"]
    geo = Geo()
    n = 8 if far else 22
    build_boulders(geo, rng, [((0.0, 0.0, a[2] * 0.75 - spec["sink"]), a, 8, n, 1)], -spec["sink"], prng)
    top = 2 * a[2] * 0.85 - spec["sink"]
    fit_height(geo, -spec["sink"], top)
    return geo


RUBBLE = {
    "rubble_a": dict(seed=9505, count=24, big=4),
    "rubble_b": dict(seed=9606, count=28, big=6),
}


def build_rubble(kind):
    spec = RUBBLE[kind]
    rng = random.Random(spec["seed"])
    prng = random.Random(spec["seed"] + 5)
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
        n = 8 if big else (7 if spec["count"] <= 24 else 6)
        z = axes[2] * 0.45
        items = [((x, y, z), axes, rng.uniform(5, 25), n, 1 + i % 9)]
        sub = Geo()
        build_boulders(sub, rng, items, 0.0, prng)
        earthy = prng.random() < 0.3
        merge(geo, sub, tint=(1.04, 1.0, 0.9) if earthy else None)
    geo.post = lambda p, col, part: mul3(col, lerp(0.7, 1.0, smooth(-0.05, 0.25, p.z)))
    return geo


def merge(dst, src, tint=None):
    base = len(dst.v)
    for p, part in zip(src.v, src.part):
        dst.v.append(p.copy())
        dst.part.append(part)
    for f, sh in zip(src.f, src.shader):
        dst.f.append((f[0] + base, f[1] + base, f[2] + base))
        if tint is not None:
            sh = (lambda s: (lambda p, n: mul3(s(p, n), tint)))(sh)
        dst.shader.append(sh)


# ---------------------------------------------------------------------------
# Grass tufts
# ---------------------------------------------------------------------------

TUFTS = {
    "tuft_a": dict(seed=9707, blades=5, segs=1),
    "tuft_b": dict(seed=9808, blades=3, segs=2),
}


def build_tuft(kind):
    spec = TUFTS[kind]
    rng = random.Random(spec["seed"])
    geo = Geo()
    nb, segs = spec["blades"], spec["segs"]

    def sh(p, n):
        t = clamp01(p.z / 0.5)
        return mul3(TUFT, lerp(0.7, 1.12, t))

    a0 = rng.uniform(0, TAU)
    for b in range(nb):
        a = a0 + TAU * b / nb + rng.uniform(-0.4, 0.4)
        d = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-d.y, d.x, 0))
        base = d * rng.uniform(0.0, 0.07)
        length = rng.uniform(0.46, 0.5)
        bend = rng.uniform(0.12, 0.2)
        w = rng.uniform(0.03, 0.045)

        def along(t):
            # a blade that rises and bends outward along a smooth curve
            return base + d * (bend * t * t) + Vector((0, 0, length * t))

        pts = [(along(s_ / (segs + 1)), w * (1 - 0.4 * s_ / (segs + 1))) for s_ in range(segs + 1)]
        tip = along(1.0)
        prev = None
        for pos, ww in pts:
            l = geo.vert(pos - side * ww, 1)
            r = geo.vert(pos + side * ww, 1)
            if prev:
                geo.tri(prev[0], prev[1], r, sh, outward=-d + Vector((0, 0, 0.3)))
                geo.tri(prev[0], r, l, sh, outward=-d + Vector((0, 0, 0.3)))
            prev = (l, r)
        t_id = geo.vert(tip, 1)
        geo.tri(prev[0], prev[1], t_id, sh, outward=-d + Vector((0, 0, 0.3)))
    return geo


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
        poly.use_smooth = False
    cols = geo.colours(getattr(geo, "post", None))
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


def build_kind(kind, far):
    """Return list of (name, geo, origin, double_sided)."""
    fam = kind.split("_")[0]
    if fam == "pine":
        stump, upper, bp = build_pine(kind, far)
        return [("stump", stump, Vector((0, 0, 0)), False), ("upper", upper, bp, False)]
    if fam == "shrub":
        return [(kind, build_shrub(kind, far), Vector((0, 0, 0)), False)]
    if fam == "rock":
        return [(kind, build_rock(kind, far), Vector((0, 0, 0)), False)]
    if fam == "stone":
        return [(kind, build_stone(kind, far), Vector((0, 0, 0)), False)]
    if fam == "tuft":
        return [(kind, build_tuft(kind), Vector((0, 0, 0)), True)]
    if fam == "rubble":
        return [(kind, build_rubble(kind), Vector((0, 0, 0)), False)]
    raise ValueError(kind)


# ---------------------------------------------------------------------------
# GLB verification (reads the exported file, not Blender data)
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
    out = []
    for i in range(acc["count"]):
        out.append(struct.unpack_from("<" + fmt * n, binc, base + i * stride))
    return out


def inspect_glb(path):
    js, binc = read_glb(path)
    info = {"meshes": {}, "tris": 0, "ymin": 1e9, "ymax": -1e9, "materials": len(js.get("materials", [])),
            "textures": len(js.get("textures", [])) + len(js.get("images", []))}
    for node in js["nodes"]:
        if "mesh" not in node:
            continue
        mesh = js["meshes"][node["mesh"]]
        t = node.get("translation", [0, 0, 0])
        mi = {"tris": 0, "attrs": set(), "parts": set(), "translation": t, "mesh_name": mesh.get("name")}
        for prim in mesh["primitives"]:
            mi["attrs"].update(prim["attributes"].keys())
            if "indices" in prim:
                mi["tris"] += js["accessors"][prim["indices"]]["count"] // 3
            else:
                mi["tris"] += js["accessors"][prim["attributes"]["POSITION"]]["count"] // 3
            pa = js["accessors"][prim["attributes"]["POSITION"]]
            info["ymin"] = min(info["ymin"], pa["min"][1] + t[1])
            info["ymax"] = max(info["ymax"], pa["max"][1] + t[1])
            if "_PART" in prim["attributes"]:
                for (v,) in accessor_values(js, binc, prim["attributes"]["_PART"]):
                    mi["parts"].add(round(v, 4))
        info["meshes"][node.get("name")] = mi
        info["tris"] += mi["tris"]
    return info


def limit_for(name):
    far = name.endswith("_far")
    fam = name.split("_")[0]
    return LIMITS[fam][1 if far else 0]


def verify_all(names):
    print("\n%-14s %6s %6s %8s %8s  %s" % ("file", "tris", "limit", "ymin", "ymax", "meshes / _PART values"))
    ok = True
    for name in names:
        info = inspect_glb(os.path.join(OUT_DIR, name + ".glb"))
        lim = limit_for(name)
        problems = []
        if info["tris"] > lim:
            problems.append("over triangle limit")
        if info["materials"] != 1:
            problems.append("materials=%d" % info["materials"])
        if info["textures"]:
            problems.append("has textures")
        for mname, mi in info["meshes"].items():
            if "COLOR_0" not in mi["attrs"]:
                problems.append(mname + " lacks COLOR_0")
            if "_PART" not in mi["attrs"]:
                problems.append(mname + " lacks _PART")
        if name.startswith("pine"):
            if sorted(info["meshes"].keys()) != ["stump", "upper"]:
                problems.append("pine meshes: %s" % sorted(info["meshes"].keys()))
        elif len(info["meshes"]) != 1:
            problems.append("expected one mesh")
        desc = "; ".join("%s(%d tris, _PART %s)" % (k, m["tris"], sorted(m["parts"]))
                         for k, m in sorted(info["meshes"].items()))
        print("%-14s %6d %6d %8.2f %8.2f  %s%s" % (name, info["tris"], lim, info["ymin"], info["ymax"], desc,
                                                    ("  !! " + ", ".join(problems)) if problems else ""))
        ok = ok and not problems
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


# ---------------------------------------------------------------------------
# Check renders
# ---------------------------------------------------------------------------

SUN_DIR = Vector((0.62, 0.67, 0.40)).normalized()  # towards the sun (three.js (0.62,0.40,-0.67))
GROUND = hexc("#bbc866")  # lit by the check light it shows about #8a8f45 (L2 sunlit grass)


def setup_scene():
    sc = bpy.context.scene
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    sc.render.engine = "BLENDER_EEVEE"
    try:
        sc.eevee.taa_render_samples = 48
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
    bg.inputs[0].default_value = (0.55, 0.62, 0.75, 1.0)
    bg.inputs[1].default_value = 0.6
    light = bpy.data.lights.new("sun", "SUN")
    light.energy = 1.3  # with the sky: a lit face shows about its baked colour
    light.color = tuple(to_linear(c) for c in hexc("#ffe0b0"))
    light.angle = math.radians(3.0)
    sun = bpy.data.objects.new("sun", light)
    sun.rotation_euler = SUN_DIR.to_track_quat("Z", "Y").to_euler()
    sc.collection.objects.link(sun)
    cam_data = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    # ground plane
    gme = bpy.data.meshes.new("ground")
    s = 200.0
    gme.from_pydata([(-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0)], [], [(0, 1, 2, 3)])
    gmat = bpy.data.materials.new("ground")
    if getattr(gmat, "node_tree", None) is None:
        gmat.use_nodes = True
    gb = next(n for n in gmat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    gb.inputs["Base Color"].default_value = tuple(to_linear(c) for c in GROUND) + (1.0,)
    gb.inputs["Roughness"].default_value = 1.0
    if "Specular IOR Level" in gb.inputs:
        gb.inputs["Specular IOR Level"].default_value = 0.0
    gme.materials.append(gmat)
    ground = bpy.data.objects.new("ground", gme)
    sc.collection.objects.link(ground)
    return cam


def frame_camera(cam, objs, elevation=50.0, margin=1.25, width=None, target=None,
                 res=(900, 900)):
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    pts = []
    for o in objs:
        for c in o.bound_box:
            pts.append(o.matrix_world @ Vector(c))
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), max(0.0, min(p.z for p in pts))))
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


def render(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def spawn(name, geo, origin, double_sided, mat_world, tint=None):
    o = make_object(name, geo, origin, double_sided, tint)
    o.matrix_world = mat_world @ Matrix.Translation(origin)
    return o


def place_kind(kind, loc, yaw=0.0, scale=1.0, far=False, tint=None, prefix=""):
    m = Matrix.Translation(Vector(loc)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Scale(scale, 4)
    objs = []
    for (nm, geo, origin, ds) in build_kind(kind, far):
        objs.append(spawn(prefix + kind + "_" + nm, geo, origin, ds, m, tint))
    return objs


def render_group(cam):
    objs = []
    # seven pines, mixed families, scales 0.8-1.2, own tints; taller in the middle (T5)
    pines = [
        ("pine_c", (-2.0, 3.0), 1.2, (1.0, 1.02, 0.96), 0.3),
        ("pine_a", (5.0, 6.5), 1.1, (0.96, 1.0, 1.0), 1.4),
        ("pine_d", (-9.5, -1.5), 1.0, (1.04, 1.03, 0.98), 2.2),
        ("pine_b", (7.5, -1.0), 0.95, (0.92, 0.96, 1.0), 4.0),
        ("pine_e", (-4.0, 11.0), 1.05, (1.0, 0.98, 0.96), 5.1),
        ("pine_a", (1.5, -5.0), 0.85, (1.06, 1.04, 0.95), 2.9),
        ("pine_c", (12.5, 7.5), 0.8, (0.97, 1.01, 1.03), 0.9),
    ]
    for i, (kind, (x, y), s, tint, yaw) in enumerate(pines):
        objs += place_kind(kind, (x, y, 0), yaw, s, tint=tint, prefix="g%d_" % i)
    objs += place_kind("rock_b", (-17.0, 12.0, 0), 0.4, 1.0, prefix="r_")
    for i, (kind, x, y, s, yaw) in enumerate([("stone_a", -9.0, 7.0, 1.2, 0.3), ("stone_b", -11.5, 5.5, 1.0, 1.2),
                                              ("stone_a", -22.0, 6.0, 0.9, 2.1), ("stone_b", -7.0, 15.0, 1.4, 0.7)]):
        objs += place_kind(kind, (x, y, 0), yaw, s, prefix="s%d_" % i)
    objs += place_kind("shrub_a", (11.0, -5.0, 0), 0.5, 1.0, prefix="b1_")
    objs += place_kind("shrub_b", (-13.5, -6.0, 0), 1.3, 1.0, prefix="b2_")
    for i, (x, y) in enumerate([(3.0, -10.0), (-6.0, -8.5), (9.0, -9.0), (-15.0, 2.0), (16.0, 0.5)]):
        objs += place_kind("tuft_a" if i % 2 else "tuft_b", (x, y, 0), i * 1.1, 1.0, prefix="t%d_" % i)
    frame_camera(cam, objs, res=(1600, 1000), margin=1.1)
    render(os.path.join(SHOT_DIR, "group.png"))
    # the same group at the game's default view width (~130 m)
    frame_camera(cam, objs, res=(1600, 900), width=130.0)
    render(os.path.join(SHOT_DIR, "group_wide.png"))
    remove_objects(objs)


def render_damaged(cam):
    stump, upper, bp = build_pine("pine_a")
    # hide half of the clumps (odd _PART numbers) by dropping their faces
    hidden = {float(p) for p in range(1, 15, 2)}
    kept_f, kept_s = [], []
    for f, sh in zip(upper.f, upper.shader):
        if upper.part[f[0]] in hidden:
            continue
        kept_f.append(f)
        kept_s.append(sh)
    upper.f, upper.shader = kept_f, kept_s
    so = make_object("dmg_stump", stump)
    uo = make_object("dmg_upper", upper, bp)
    # tip the upper part 80 degrees about the break point (its origin), falling to the right
    fall_dir = Vector((math.cos(math.radians(-20.0)), math.sin(math.radians(-20.0)), 0.0))
    rot_axis = Vector((0, 0, 1)).cross(fall_dir)
    # tip it 80 degrees about the break point (the origin of `upper`); the crown rests on the ground
    angle = 80.0
    local = [p - bp for p in upper.v]
    low = min((Matrix.Rotation(math.radians(angle), 3, rot_axis) @ p).z for p in local) + bp.z
    print("damaged.png: upper part tipped %.0f degrees about the break point, lowest point %.2f m"
          % (angle, low))
    uo.matrix_world = Matrix.Translation(bp) @ Matrix.Rotation(math.radians(angle), 4, rot_axis)
    # an intact pine of the same kind next to it for comparison
    ref = place_kind("pine_a", (-7.0, 4.0, 0), 1.0, 1.0, prefix="dmg_ref_")
    objs = [so, uo] + ref
    frame_camera(cam, objs, res=(1400, 1000), margin=1.1)
    render(os.path.join(SHOT_DIR, "damaged.png"))
    # close-up of the hinge: both splintered break surfaces
    frame_camera(cam, [so], res=(900, 900), width=3.2, target=bp + Vector((0.2, 0.0, -0.2)))
    render(os.path.join(SHOT_DIR, "damaged_closeup.png"))
    # the stump on its own (upper part gone, as after a shattering hit)
    uo.hide_render = True
    frame_camera(cam, [so], res=(900, 900), width=2.6, target=bp + Vector((0.0, 0.0, -0.3)))
    render(os.path.join(SHOT_DIR, "damaged_stump.png"))
    # the intact tree at break height: no pale wood may show through the bark
    trunk = ref[0]
    frame_camera(cam, [trunk], res=(900, 900), width=3.2,
                 target=trunk.matrix_world.translation + Vector((0.0, 0.0, bp.z)))
    render(os.path.join(SHOT_DIR, "intact_closeup.png"))
    remove_objects(objs)


def render_lineup(cam, far):
    """All five pines side by side at the same scale: the two families must read apart."""
    objs = []
    for i, kind in enumerate(["pine_a", "pine_b", "pine_c", "pine_d", "pine_e"]):
        objs += place_kind(kind, ((i - 2) * 10.0, 0, 0), 0.0, 1.0, far=far, prefix="l%d_" % i)
    frame_camera(cam, objs, res=(1600, 800), margin=1.08)
    render(os.path.join(SHOT_DIR, "pines_far.png" if far else "pines.png"))
    remove_objects(objs)


def render_rubble(cam):
    objs = place_kind("rubble_a", (-4.0, 0, 0), 0.0, 1.0, prefix="ra_")
    objs += place_kind("rubble_b", (4.0, 0, 0), 0.0, 1.0, prefix="rb_")
    frame_camera(cam, objs, res=(1400, 800), margin=1.15)
    render(os.path.join(SHOT_DIR, "rubble.png"))
    remove_objects(objs)


REFERENCE = os.path.join(ROOT, "art", "boards", "r2-B-gestileerd-warm_REFERENTIE.jpeg")
# crop of the reference with pine groups and rock piles (pixels, top-left origin, 2752 x 1536)
REFERENCE_CROP = (1070, 160, 2460, 940)


def compose_with_reference():
    """group_vs_reference.png: a crop of the art board on the left, group.png on the right."""
    import numpy as np

    ref_path = os.environ.get("PROPS_REFERENCE", REFERENCE)
    if not os.path.exists(ref_path):
        print("reference image not found, skipping group_vs_reference.png")
        return

    def load(path):
        img = bpy.data.images.load(path)
        w, h = img.size
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        bpy.data.images.remove(img)
        return px.reshape(h, w, 4)[::-1]  # rows top to bottom

    ref = load(ref_path)
    grp = load(os.path.join(SHOT_DIR, "group.png"))
    x0, y0, x1, y1 = REFERENCE_CROP
    crop = ref[y0:y1, x0:x1]
    th = grp.shape[0]
    tw = int(round(crop.shape[1] * th / crop.shape[0]))
    ys = (np.arange(th) * crop.shape[0] / th).astype(int)
    xs = (np.arange(tw) * crop.shape[1] / tw).astype(int)
    crop = crop[ys][:, xs]
    gap = 12
    out = np.ones((th, tw + gap + grp.shape[1], 4), dtype=np.float32)
    out[:, :tw] = crop
    out[:, tw + gap:] = grp
    img = bpy.data.images.new("group_vs_reference", out.shape[1], out.shape[0], alpha=False)
    img.pixels.foreach_set(out[::-1].ravel())
    img.filepath_raw = os.path.join(SHOT_DIR, "group_vs_reference.png")
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

KINDS = ["pine_a", "pine_b", "pine_c", "pine_d", "pine_e", "shrub_a", "shrub_b",
         "rock_a", "rock_b", "rock_c", "stone_a", "stone_b"]
SINGLE = ["tuft_a", "tuft_b", "rubble_a", "rubble_b"]


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    cam = setup_scene()
    names = []
    jobs = [(k, False) for k in KINDS] + [(k, True) for k in KINDS] + [(k, False) for k in SINGLE]
    for kind, far in jobs:
        name = kind + ("_far" if far else "")
        objs = [make_object(nm, geo, origin, ds) for (nm, geo, origin, ds) in build_kind(kind, far)]
        export(objs, os.path.join(OUT_DIR, name + ".glb"))
        names.append(name)
        if RENDER and not far:
            frame_camera(cam, objs)
            render(os.path.join(SHOT_DIR, kind + ".png"))
        remove_objects(objs)
    ok = verify_all(names)
    if RENDER:
        render_group(cam)
        render_lineup(cam, False)
        render_lineup(cam, True)
        render_damaged(cam)
        render_rubble(cam)
        compose_with_reference()
    if not ok:
        raise SystemExit(1)


main()
