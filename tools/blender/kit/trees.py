"""The trees that look like trees (issue #526): tall pine, dense pine and palm, three of each.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/trees.py -- [--only pine_tall_b] [--out <dir>]

Conventions of props.py (its helpers are used): meshes `stump` and `upper`, `upper`'s origin is the break point, _PART 0
wood, 1..14 foliage from low to high (far: 1..4), 15 the break surface; opaque, vertex colours, no texture.

Foliage is made of single blades: a triangle, dark at its root and light at its tip, so needles read without a texture.
A blade is one-sided here; the game draws foliage from both sides (props_view.js createPropMaterial) and lights it by the
normal in the file, so the back of a blade is never paid for twice.
"""

import math
import os
import random
import sys

from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import desert  # noqa: E402
import props as kit  # noqa: E402

Geo, lerp, lerp3, mul3, smooth, clamp01, hash01 = kit.Geo, kit.lerp, kit.lerp3, kit.mul3, kit.smooth, kit.clamp01, kit.hash01
hexc, TAU, UP = kit.hexc, kit.TAU, kit.UP
GOLDEN = 2.39996
LODS = ("near", "mid", "far")

BARK_LOW, BARK_HIGH = hexc("#3f3026"), hexc("#7a4a2c")  # a Scots pine: grey-brown foot, orange-brown top
SPRUCE_BARK = hexc("#4a3226")
LIT, MID, DEEP = hexc("#64803f"), hexc("#304826"), hexc("#121c10")

SPEC = {
    # tall pines: a full crown, b sparse and high, c young and thin
    "pine_tall_a": dict(seed=1101, height=17.0, lean=2.5, curve=0.4, pads=9, crown_from=0.48, reach=2.8, pad_r=2.0),
    "pine_tall_b": dict(seed=2207, height=18.0, lean=3.5, curve=0.55, pads=7, crown_from=0.58, reach=2.8, pad_r=2.05),
    "pine_tall_c": dict(seed=3313, height=15.5, lean=1.5, curve=0.3, pads=8, crown_from=0.46, reach=2.2, pad_r=1.65),
    # dense pines: a the standard, b smaller and leaning, c tall and wide
    "pine_dense_a": dict(seed=4421, height=15.0, lean=0.6, curve=0.08, tiers=11, crown_from=0.13, radius=3.7),
    "pine_dense_b": dict(seed=5527, height=13.0, lean=2.5, curve=0.15, tiers=10, crown_from=0.16, radius=3.2),
    "pine_dense_c": dict(seed=6637, height=16.5, lean=1.0, curve=0.1, tiers=12, crown_from=0.11, radius=4.0),
    **desert.PALM_SPEC,
}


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


def blade(geo, root, d, length, width, side, part, cid, shader, face):
    """One needle spray: a narrow triangle from a wide foot to a point; `face`: the side its normal looks to."""
    ids = [geo.vert(p, part) for p in (root - side * width / 2, root + side * width / 2, root + d * length)]
    geo.tri(*ids, shader, "crown", cid, outward=face)


def pad_shader(c0, r, expo, tone):
    """The cushion under the needles: lit on top, near-black below, patchy so no facet reads as a plate."""
    def sh(c):
        up = clamp01((c.p.z - c0.z) / (0.3 * r) * 0.5 + 0.5)
        rim = clamp01(Vector((c.p.x - c0.x, c.p.y - c0.y)).length / r)
        f = lerp(0.06, 0.62, up) * lerp(0.62, 1.0, expo) * lerp(1.0, 0.8, rim) * lerp(0.85, 1.12, hash01(c.face, 31))
        return mul3(ramp(f * lerp(0.55, 1.0, c.ao)), tone)
    return sh


def tuft(geo, c, r, blades, rng, part, cid, expo, tone, core_n):
    """A pine's cloud of needles: a wide, flat, uneven cushion with short needle sprays standing out of it, most at the rim."""
    a0, squash = rng.uniform(0, TAU), rng.uniform(0.62, 0.88)  # an oval, never a disc
    ex, ey = Vector((math.cos(a0), math.sin(a0), 0)), Vector((-math.sin(a0), math.cos(a0), 0)) * squash
    th = 0.3 * r

    def on(a, k, z):
        return c + (ex * math.cos(a) + ey * math.sin(a)) * r * k + UP * z

    bumps = [rng.uniform(0.62, 1.0) for _ in range(core_n)]
    pts = [on(TAU * i / core_n, bumps[i], th * rng.uniform(-0.35, 0.1)) for i in range(core_n)]
    nt = 4 if core_n > 5 else 2
    pts += [on(TAU * (i + 0.5) / nt, 0.42, th * rng.uniform(0.75, 1.1)) for i in range(nt)] + [c - UP * th * 0.8]
    kit.add_hull(geo, pts, part, pad_shader(c, r, expo, tone), "crown", cid)
    rim = round(blades * 0.62)
    for i in range(blades):
        if i < rim:
            a = TAU * (i + rng.uniform(-0.8, 0.8)) / rim
            k, el, z = rng.uniform(0.55, 0.8), rng.uniform(-0.5, 0.25), th * rng.uniform(-0.25, 0.45)
            reach = r * rng.uniform(0.2, 0.3) * (2.0 if rng.random() < 0.3 else 1.25)
        else:
            a = (i - rim) * GOLDEN + rng.uniform(-0.6, 0.6)
            k = 0.52 * math.sqrt((i - rim + 0.5) / (blades - rim))
            el, z, reach = rng.uniform(0.25, 0.85), th * 0.72, r * rng.uniform(0.26, 0.42)
        out = (ex * math.cos(a) + ey * math.sin(a)).normalized()
        a2 = a0 + a + rng.uniform(-0.5, 0.5)
        flat = (out + Vector((math.cos(a2), math.sin(a2), 0)) * 0.6).normalized()
        d = flat * math.cos(el) + UP * math.sin(el)
        side = (Vector((-flat.y, flat.x, 0)) + UP * rng.uniform(-0.3, 0.3)).normalized()
        root = on(a, k, z)
        blade(geo, root, d, reach, r * 0.3 * (34 / blades) ** 0.4, side, part, cid,
              blade_shader(root - d * reach * 0.75, reach * 2.05, clamp01(expo + (0.0 if i < rim else 0.1)), tone), UP + out * 0.45)


def limb(geo, pts, r, colour, sides=3):
    for i, (a, b) in enumerate(zip(pts, pts[1:])):
        kit.branch(geo, a, b, r * (1 - 0.35 * i), colour, sides=sides)


def build_tall(spec, lod):
    H = spec["height"]

    def bark(c):
        t = smooth(3.0, H * 0.62, c.p.z)
        return mul3(lerp3(BARK_LOW, BARK_HIGH, t), lerp(0.55, 1.0, c.ao) * lerp(0.75, 1.0, smooth(0, 1, c.p.z)))

    tr = Trunk(spec, 0.36, 0.09, 0.12, 1.5, pick(lod, 7, 6, 4), bark, H * 0.93)
    stump, up = tr.build(pick(lod, [4.0, 7.0, 10.0, 13.0, H * 0.84], [5.0, 9.0, 13.0, H * 0.84], [H * 0.5, H * 0.84]))
    rng = random.Random(spec["seed"] * 10 + 1)
    n, nparts = spec["pads"], pick(lod, 14, 14, 4)
    for i in range(n):
        u = i / (n - 1)
        prng = random.Random(spec["seed"] * 100 + i)  # its own numbers, so every level has the same crown
        a = tr.rot + i * GOLDEN + prng.uniform(-0.35, 0.35)
        out = Vector((math.cos(a), math.sin(a), 0))
        z = lerp(H * spec["crown_from"], H * 0.86, u ** 0.9)
        reach = spec["reach"] * lerp(1.0, 0.42, u ** 1.4) * prng.uniform(0.85, 1.12)
        r = spec["pad_r"] * lerp(1.05, 0.86, u) * prng.uniform(0.88, 1.12)
        a0 = tr.at(z)
        if i == n - 1:
            c = tr.at(H * 0.93) + UP * 0.1
        else:
            c = a0 + out * reach + UP * (0.55 + 0.35 * reach)
            knee = a0 + out * reach * 0.5 + UP * 0.12
            limb(up, [a0, c - UP * 0.15] if lod == "far" else [a0, knee, c - UP * 0.15], 0.11, bark)
        part = 1 + i * min(nparts, n) // n
        tone = lerp3((0.94, 0.98, 1.0), (1.1, 1.05, 0.9), prng.random())
        expo = lerp(0.72, 1.0, u)
        tuft(up, c, r, pick(lod, 46, 28, 5), prng, part, i, expo, tone, pick(lod, 8, 7, 5))
        if i < n - 1 and lod != "far" and i % 3 != 2:  # a smaller twin beside it, on a fork of the same limb
            s = Vector((-out.y, out.x, 0)) * (1 if prng.random() < 0.5 else -1)
            c2 = a0 + out * reach * 0.62 + s * r * 1.15 + UP * (0.25 + 0.2 * reach)
            limb(up, [a0 + out * reach * 0.42 + UP * 0.1, c2], 0.07, bark)
            tuft(up, c2, r * 0.7, pick(lod, 26, 16, 0), prng, part, i + 50, expo * 0.95, tone, 6)
    if lod == "near":  # dead stubs on the bare trunk
        for i in range(4):
            z = lerp(4.0, H * 0.46, i / 3)
            a = rng.uniform(0, TAU)
            kit.branch(up, tr.at(z), tr.at(z) + Vector((math.cos(a), math.sin(a), 0.2)) * rng.uniform(0.5, 1.0), 0.05, bark)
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
            part = 1 + int(u * 0.999 * nparts)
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
    stump, up, tr = (build_tall if kind.startswith("pine_tall") else build_dense)(spec, lod)
    if kind not in _K:
        s, u, _ = (stump, up, tr) if lod == "near" else (build_tall if kind.startswith("pine_tall") else build_dense)(spec, "near")
        _K[kind] = spec["height"] / max(p.z for p in u.v)
    k = _K[kind]
    for g in (stump, up):
        g.transform(lambda p: p * k)
    if lod != "near":  # the same height: a sparser crown ends lower or higher
        z0 = spec["height"] * 0.8
        f = (spec["height"] - z0) / (max(p.z for p in up.v) - z0)
        up.transform(lambda p: Vector((p.x, p.y, z0 + (p.z - z0) * f)) if p.z > z0 else p)
    kit.finalize([stump, up], 0.0, 2.2, crown_w=(0.42, 0.28, 0.3) if kind.startswith("pine_tall") else (0.4, 0.1, 0.5))
    return [("stump", stump, Vector((0, 0, 0))), ("upper", up, tr.at(tr.h_break) * k)]


def build_palm(kind, lod):
    """The palm as it was (it reads well), its leaves one-sided and its trunk with fewer rings."""
    parts = desert.build_palm(kind, lod)
    kit.finalize([g for _, g, _ in parts], 0.0, 1.5)
    return parts


def main():
    out = kit.ARGS[kit.ARGS.index("--out") + 1] if "--out" in kit.ARGS else kit.OUT_DIR
    os.makedirs(out, exist_ok=True)
    kit.setup_scene()
    for kind in [k for k in SPEC if not kit.ONLY or k in kit.ONLY]:
        for lod in LODS:
            parts = build_palm(kind, lod) if kind.startswith("palm") else build(kind, lod)
            objs = [kit.make_object(n, g, o) for n, g, o in parts]
            kit.export(objs, os.path.join(out, kind + {"near": "", "mid": "_mid", "far": "_far"}[lod] + ".glb"))
            kit.remove_objects(objs)
            print("TREE", kind, lod, sum(g.tris() for _, g, _ in parts))


if __name__ == "__main__":
    main()
