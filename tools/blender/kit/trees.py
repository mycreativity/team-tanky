"""The trees that look like trees (issue #526): broadleaf tree and dense pine, three of each (the palms are in desert.py).

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/trees.py -- [--only pine_tall_b] [--out <dir>]

Conventions of props.py (its helpers are used): meshes `stump` and `upper`, `upper`'s origin is the break point, _PART 0
wood, 1..14 foliage from low to high (far: 1..4), 15 the break surface; opaque, vertex colours, no texture.

Foliage is made of single blades: a triangle, dark at its root and light at its tip, so needles and leaves read without a texture.
A blade is one-sided here; the game draws foliage from both sides (props_view.js createPropMaterial) and lights it by the
normal in the file, so the back of a blade is never paid for twice.
"""

import math
import os
import random
import sys

from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as kit  # noqa: E402

Geo, lerp, lerp3, mul3, smooth, clamp01, hash01 = kit.Geo, kit.lerp, kit.lerp3, kit.mul3, kit.smooth, kit.clamp01, kit.hash01
hexc, TAU, UP = kit.hexc, kit.TAU, kit.UP
GOLDEN = 2.39996
LODS = ("near", "mid", "far")

SPRUCE_BARK = hexc("#4a3226")
LEAF_BARK = hexc("#54463a")
LEAF_LIT, LEAF_MID, LEAF_DEEP = hexc("#6b8340"), hexc("#3a5429"), hexc("#16210f")
LIT, MID, DEEP = hexc("#64803f"), hexc("#304826"), hexc("#121c10")

SPEC = {
    # broadleaf trees (owner, 25 December 2026: this is no pine but a leafy tree; the files keep the name pine_tall, the levels
    # place them by it): a wide and full, b tall with a high crown, c young and narrow
    "pine_tall_a": dict(seed=1101, height=17.0, lean=2.0, curve=0.35, crown_from=0.36, radius=5.0, ring=6, tone=(1.0, 1.0, 0.95)),
    "pine_tall_b": dict(seed=2207, height=18.0, lean=3.0, curve=0.5, crown_from=0.46, radius=4.6, ring=5, tone=(1.02, 1.01, 0.92)),
    "pine_tall_c": dict(seed=3313, height=15.5, lean=1.5, curve=0.3, crown_from=0.38, radius=3.6, ring=4, tone=(0.95, 1.0, 1.0)),
    # dense pines: a the standard, b smaller and leaning, c tall and wide
    "pine_dense_a": dict(seed=4421, height=15.0, lean=0.6, curve=0.08, tiers=11, crown_from=0.13, radius=3.7),
    "pine_dense_b": dict(seed=5527, height=13.0, lean=2.5, curve=0.15, tiers=10, crown_from=0.16, radius=3.2),
    "pine_dense_c": dict(seed=6637, height=16.5, lean=1.0, curve=0.1, tiers=12, crown_from=0.11, radius=4.0),
}
KINDS = list(SPEC)
NAMES = [k + s for k in KINDS for s in ("", "_mid", "_far")]  # exported files, without .glb
LIMITS = {"near": 1000, "mid": 700, "far": 260}  # triangles


def pick(lod, near, mid, far):
    return {"near": near, "mid": mid, "far": far}[lod]


def ramp(f):
    f = clamp01(f)
    return lerp3(DEEP, MID, f / 0.45) if f < 0.45 else lerp3(MID, LIT, (f - 0.45) / 0.55)


def blade_shader(root, length, expo, tone):
    """Dark at the root, light at the tip; `expo` 0..1: how high and how far out it sits."""
    def sh(c):
        t = clamp01((c.p - root).length / length)
        f = (0.12 + 0.88 * t) * lerp(0.42, 1.0, expo) * lerp(0.55, 1.0, c.ao)
        return mul3(ramp(f), tone)
    return sh


def core_shader(expo, tone):
    return lambda c: mul3(ramp((0.16 + 0.3 * expo * clamp01(c.fn.z)) * lerp(0.5, 1.0, c.ao)), tone)


class Trunk:
    """A bent trunk in two meshes with the break surface between them."""

    def __init__(self, spec, r0, r1, flare, h_break, sides, colour, top):
        rng = random.Random(spec["seed"] * 10 + 7)
        self.H, self.sides, self.colour, self.h_break, self.top = spec["height"], sides, colour, h_break, top
        a = rng.uniform(0, TAU)
        k = math.tan(math.radians(spec["lean"]))
        self.lean = Vector((math.cos(a) * k, math.sin(a) * k, 0))
        b = a + rng.uniform(1.2, 2.0)
        self.bow = Vector((math.cos(b), math.sin(b), 0)) * spec["curve"]
        self.r = lambda z: lerp(r0, r1, z / self.H) + flare * max(0.0, 1.0 - z / 0.9) ** 1.5
        self.rot = rng.uniform(0, TAU)

    def at(self, z):
        u = z / self.H
        return self.lean * (z * (1 - 0.25 * u)) + self.bow * math.sin(math.pi * u * 1.6) + UP * z

    def ring(self, geo, z, part=0, k=1.0):
        c, r, n = self.at(z), self.r(z) * k, self.sides
        return [geo.vert(c + Vector((math.cos(self.rot + TAU * i / n), math.sin(self.rot + TAU * i / n), 0)) * r, part) for i in range(n)]

    def skin(self, geo, zs):
        rings = [self.ring(geo, z) for z in zs]
        for lo, hi, a, b in zip(rings, rings[1:], zs, zs[1:]):
            c = (self.at(a) + self.at(b)) / 2
            for i in range(self.sides):
                j = (i + 1) % self.sides
                geo.tri(lo[i], lo[j], hi[j], self.colour, "smooth", centre=c)
                geo.tri(lo[i], hi[j], hi[i], self.colour, "smooth", centre=c)
        return rings[-1]

    def cap(self, geo, up):
        rim = self.ring(geo, self.h_break, 15, 0.97)
        tip = geo.vert(self.at(self.h_break) + UP * up * 0.3, 15)
        for i in range(self.sides):
            geo.tri(rim[i], rim[(i + 1) % self.sides], tip, lambda c: mul3(kit.WOOD, lerp(0.7, 1.0, c.ao)), "flat", outward=UP * up)

    def build(self, zs):
        stump, upper = Geo(), Geo()
        self.skin(stump, [-0.3, self.h_break] if self.sides == 4 else [-0.3, 0.35, self.h_break])
        self.cap(stump, 1)
        last = self.skin(upper, [self.h_break] + zs)
        tip = upper.vert(self.at(self.top), 0)
        for i in range(self.sides):
            upper.tri(last[i], last[(i + 1) % self.sides], tip, self.colour, "smooth", centre=self.at(self.top - 0.4))
        self.cap(upper, -1)
        return stump, upper


def leaf_ramp(f):
    f = clamp01(f)
    return lerp3(LEAF_DEEP, LEAF_MID, f / 0.45) if f < 0.45 else lerp3(LEAF_MID, LEAF_LIT, (f - 0.45) / 0.55)


def cloud(geo, c, r, rz, leaves, rng, part, cid, expo, tone, core_n):
    """A cloud of leaves: a round dark core under a coat of small leaf sprays (a triangle each) that lie over each other like
    shingles and stand off a little, so the outline is uneven but round."""
    def core(cx):
        up = clamp01((cx.p.z - c.z) / rz * 0.5 + 0.5)
        return mul3(leaf_ramp(lerp(0.05, 0.62, up) * lerp(0.6, 1.0, expo) * lerp(0.5, 1.0, cx.ao)), tone)

    pts = [c + Vector((p.x * r * 0.86, p.y * r * 0.86, p.z * rz * 0.86)) for p in kit.fib_sphere(core_n, rng, 0.2)]
    kit.add_hull(geo, pts, part, core, "crown", cid)
    for i in range(leaves):
        z = lerp(0.96, -0.5, (i + 0.5) / leaves) + rng.uniform(-0.06, 0.06)  # none on the underside, which the camera never sees
        q = math.sqrt(max(0.0, 1.0 - min(1.0, z * z)))
        a = i * GOLDEN + rng.uniform(-0.3, 0.3)
        n = Vector((math.cos(a) * q, math.sin(a) * q, z)).normalized()
        down = -UP - n * (-UP).dot(n)
        down = down.normalized() if down.length > 0.2 else Vector((math.cos(a), math.sin(a), 0))
        turn = rng.uniform(-1.3, 1.3)
        d = (down * math.cos(turn) + n.cross(down) * math.sin(turn) + n * rng.uniform(0.02, 0.3)).normalized()
        s = n.cross(d).normalized()
        size = r * (46 / leaves) ** 0.42 * rng.uniform(0.75, 1.25)
        foot = c + Vector((n.x * r, n.y * r, n.z * rz)) * 0.88 - d * size * 0.22
        length, half = size * 0.54, size * 0.2
        light = clamp01((0.3 + 0.34 * z + 0.24 * expo) * rng.uniform(0.92, 1.08))

        def sh(cx, foot=foot, length=length, light=light):
            t = clamp01((cx.p - foot).length / length)
            return mul3(leaf_ramp(light * lerp(0.72, 1.08, t) * lerp(0.5, 1.0, cx.ao)), tone)

        ids = [geo.vert(v, part) for v in (foot - s * half * rng.uniform(0.7, 1.2), foot + d * length * rng.uniform(0.0, 0.3) + s * half, foot + d * length)]
        geo.tri(*ids, sh, "crown", cid, outward=n)


def limb(geo, pts, r, colour, sides=3):
    for i, (a, b) in enumerate(zip(pts, pts[1:])):
        kit.branch(geo, a, b, r * (1 - 0.35 * i), colour, sides=sides)


def build_broad(spec, lod):
    """A broadleaf tree: a trunk that forks into rising limbs, each under a cloud of leaves; the clouds run into one round crown."""
    H, R = spec["height"], spec["radius"]

    def bark(c):
        return mul3(LEAF_BARK, lerp(0.5, 1.0, c.ao) * lerp(0.72, 1.0, smooth(0, 1.2, c.p.z)) * lerp(1.0, 1.16, smooth(2.0, 8.0, c.p.z)))

    z0 = H * spec["crown_from"]
    tr = Trunk(spec, 0.42, 0.12, 0.2, 1.5, pick(lod, 7, 6, 4), bark, H * 0.8)
    stump, up = tr.build(pick(lod, [3.5, z0, H * 0.62], [3.5, z0, H * 0.62], [H * 0.6]))
    rng = random.Random(spec["seed"] * 10 + 1)
    depth = H - z0
    clouds = []  # (centre, radius, half height): the same in every level
    n = spec["ring"]
    for i in range(n):  # the wide lower ring
        a = tr.rot + TAU * (i + rng.uniform(-0.2, 0.2)) / n
        z = z0 + depth * ((0.2 if i % 2 else 0.42) + rng.uniform(-0.05, 0.07))  # by turns low and high: no storeys
        r = R * rng.uniform(0.42, 0.54)
        clouds.append((tr.at(z) + Vector((math.cos(a), math.sin(a), 0)) * (R * rng.uniform(0.92, 1.06) - r), r, r * 0.88))
    for i in range(3):  # the shoulders
        a = tr.rot + 0.6 + TAU * (i + rng.uniform(-0.18, 0.18)) / 3
        z = z0 + depth * (0.5 + 0.12 * i + rng.uniform(-0.03, 0.03))
        r = R * rng.uniform(0.46, 0.54)
        clouds.append((tr.at(z) + Vector((math.cos(a), math.sin(a), 0)) * R * 0.36, r, r * 0.95))
    r = R * 0.5
    clouds.append((tr.at(H - r * 0.86), r, r * 0.84))  # the top
    nparts = pick(lod, 14, 14, 4)
    for i, (c, r, rz) in enumerate(clouds):
        crng = random.Random(spec["seed"] * 100 + i)
        u = clamp01((c.z - z0) / depth)
        if i < len(clouds) - 1:
            a0 = tr.at(lerp(z0 - 0.6, H * 0.6, u * 0.8))
            end = c - UP * rz * 0.35
            limb(up, [a0, end] if lod != "near" else [a0, a0.lerp(end, 0.5) - UP * 0.25, end], 0.17, bark)
        cloud(up, c, r, rz, pick(lod, 52, 32, 9), crng, 1 + i * min(nparts, len(clouds)) // len(clouds), i, lerp(0.35, 1.0, u),
              mul3(spec["tone"], crng.uniform(0.93, 1.07)), pick(lod, 12, 10, 6))
    return stump, up, tr


def bough(geo, root, az, length, width, droop, teeth, part, cid, shader, rng):
    """A spruce bough: a spine that dips and lifts again at its end, with pointed sprays on both sides."""
    out = Vector((math.cos(az), math.sin(az), 0))
    side = Vector((-out.y, out.x, 0))

    def spine(t):
        return root + out * length * t + UP * length * (-droop * t + 0.34 * droop * t * t * t)

    for i in range(teeth):
        t0, t1 = i / (teeth + 0.6), (i + 1.25) / (teeth + 0.6)
        w = width * (0.55 + 0.75 * math.sin(math.pi * min(1.0, 0.25 + 0.72 * t0))) * (1.0 - 0.45 * t0)
        for sg in (-1, 1):
            tip = spine(min(1.0, t1 + 0.16)) + side * sg * w * rng.uniform(0.85, 1.15) - UP * w * rng.uniform(0.28, 0.5)
            ids = [geo.vert(p, part) for p in (spine(t0), spine(min(1.0, t1)), tip)]
            geo.tri(*ids, shader, "crown", cid, outward=UP + out * 0.3)
    ids = [geo.vert(p, part) for p in (spine(0.72) - side * width * 0.24, spine(0.72) + side * width * 0.24, spine(1.12))]
    geo.tri(*ids, shader, "crown", cid, outward=UP + out * 0.3)


def build_dense(spec, lod):
    H = spec["height"]
    bark = lambda c: mul3(SPRUCE_BARK, lerp(0.5, 1.0, c.ao) * lerp(0.75, 1.0, smooth(0, 1, c.p.z)))  # noqa: E731
    tr = Trunk(spec, 0.38, 0.06, 0.16, 1.5, pick(lod, 7, 6, 4), bark, H * 0.97)
    stump, up = tr.build(pick(lod, [H * 0.4, H * 0.75], [H * 0.4, H * 0.75], [H * 0.75]))
    tiers, nparts = pick(lod, spec["tiers"], spec["tiers"] - 1, 6), pick(lod, 14, 14, 4)
    z0, cid = H * spec["crown_from"], 0
    # the dark inside: a narrow cone, so no sky shows through the middle
    nc = pick(lod, 7, 6, 5)
    foot = [up.vert(tr.at(z0 + 0.5) + Vector((math.cos(TAU * k / nc), math.sin(TAU * k / nc), 0)) * spec["radius"] * 0.42, 1) for k in range(nc)]
    top = up.vert(tr.at(H * pick(lod, 0.8, 0.84, 0.93)), 1)
    for k in range(nc):
        up.tri(foot[k], foot[(k + 1) % nc], top, core_shader(0.1, (1, 1, 1)), "crown", 900, centre=tr.at(H * 0.4))
    for j in range(tiers):
        u = j / (tiers - 1)
        rng = random.Random(spec["seed"] * 100 + j)
        z = lerp(z0 + 0.9, H * 0.9, u ** 0.93)
        R = spec["radius"] * lerp(1.0, 0.15, u ** 0.92)
        nb = max(4, round(pick(lod, 9, 8, 7) * lerp(1.0, 0.5, u)))
        for i in range(nb):
            az = j * 1.1 + TAU * (i + rng.uniform(-0.22, 0.22)) / nb
            length = R * rng.uniform(0.84, 1.14)
            expo = clamp01(lerp(0.34, 1.0, u) + rng.uniform(-0.1, 0.12))
            root = tr.at(z + rng.uniform(-0.2, 0.2)) + Vector((math.cos(az), math.sin(az), 0)) * 0.05
            tone = lerp3((0.9, 0.98, 1.04), (1.1, 1.05, 0.88), rng.random())
            part = 1 + min(nparts - 1, int((j + i / nb) / tiers * nparts))  # low to high, every number in use
            bough(up, root, az, length, min(1.25, TAU * R / nb * 0.5 + 0.12), lerp(0.62, 0.3, u), pick(lod, 5, 4, 2) if u < 0.7 else pick(lod, 3, 3, 1),
                  part, cid, blade_shader(root, length, expo, tone), rng)
            cid += 1
    # the leader
    tip = tr.at(H * 0.9)
    for i in range(pick(lod, 5, 4, 3)):
        a = TAU * i / pick(lod, 5, 4, 3)
        o = Vector((math.cos(a), math.sin(a), 0))
        ids = [up.vert(p, nparts) for p in (tip + o * 0.3 - UP * 0.3, tip + Vector((-o.y, o.x, 0)) * 0.16, tr.at(H) + UP * 0.1)]
        up.tri(*ids, blade_shader(tip, 1.6, 1.0, (1.05, 1.02, 0.92)), "crown", cid, outward=o)
    return stump, up, tr


# ---------------------------------------------------------------------------


_K = {}


def build(kind, lod):
    spec = SPEC[kind]
    stump, up, tr = (build_broad if kind.startswith("pine_tall") else build_dense)(spec, lod)
    if kind not in _K:
        s, u, _ = (stump, up, tr) if lod == "near" else (build_broad if kind.startswith("pine_tall") else build_dense)(spec, "near")
        _K[kind] = spec["height"] / max(p.z for p in u.v)
    k = _K[kind]
    for g in (stump, up):
        g.transform(lambda p: p * k)
    if lod != "near":  # the same height: a sparser crown ends lower or higher
        z0 = spec["height"] * 0.8
        f = (spec["height"] - z0) / (max(p.z for p in up.v) - z0)
        up.transform(lambda p: Vector((p.x, p.y, z0 + (p.z - z0) * f)) if p.z > z0 else p)
    kit.finalize([stump, up], 0.0, 2.2, crown_w=(0.25, 0.55, 0.2) if kind.startswith("pine_tall") else (0.4, 0.1, 0.5))
    return [("stump", stump, Vector((0, 0, 0))), ("upper", up, tr.at(tr.h_break) * k)]


def problems(kind, lod, near):
    """What is wrong with an exported model (`near`: the inspected near model): size, parts, height, break point, box."""
    info = kit.inspect_glb(os.path.join(OUT, file_name(kind, lod)))
    out = []
    if info["tris"] > LIMITS[lod]:
        out.append("over %d triangles" % LIMITS[lod])
    if sorted(info["meshes"]) != ["stump", "upper"] or info["materials"] != 1 or info["textures"]:
        return info, out + ["meshes, materials or textures"]
    st, up = info["meshes"]["stump"], info["meshes"]["upper"]
    for m in (st, up):
        if m["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART"} or m["bad_normals"]:
            out.append("attributes or normals")
    leaves = up["parts"] - {0.0, 15.0}
    if st["parts"] != {0.0, 15.0} or not leaves or not {0.0, 15.0} <= up["parts"] or not leaves <= set(range(1, 5 if lod == "far" else 15)):
        out.append("_PART %s %s" % (sorted(st["parts"]), sorted(up["parts"])))
    if abs(info["ymax"] - near["ymax"]) > 0.02 * near["ymax"]:
        out.append("height %.2f, near %.2f" % (info["ymax"], near["ymax"]))
    if up["translation"] != near["meshes"]["upper"]["translation"]:
        out.append("break point differs from near")
    return info, out


def file_name(kind, lod):
    return kind + {"near": "", "mid": "_mid", "far": "_far"}[lod] + ".glb"


OUT = kit.ARGS[kit.ARGS.index("--out") + 1] if "--out" in kit.ARGS else kit.OUT_DIR


def main():
    os.makedirs(OUT, exist_ok=True)
    kit.setup_scene()
    ok = True
    for kind in [k for k in KINDS if not kit.ONLY or k in kit.ONLY]:
        near = None
        for lod in LODS:
            objs = [kit.make_object(n, g, o) for n, g, o in build(kind, lod)]
            kit.export(objs, os.path.join(OUT, file_name(kind, lod)))
            kit.remove_objects(objs)
            near = near or kit.inspect_glb(os.path.join(OUT, file_name(kind, lod)))
            info, bad = problems(kind, lod, near)
            print("TREE %-14s %-4s %5d tris  height %.2f  %s" % (kind, lod, info["tris"], info["ymax"], "!! " + ", ".join(bad) if bad else "ok"))
            ok = ok and not bad
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
