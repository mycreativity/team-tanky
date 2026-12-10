"""Checks the shape blocks of tools/blender/kit/shapes.py and the UVs in props.Geo on small
synthetic pieces, and prints one line `SHAPES_SELFTEST <json>` with the measured facts. Run by
tests/shapes_kit.test.js:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python-exit-code 1 --python tools/blender/kit/shapes_selftest.py

A developer tool: the game never needs it. Writes no files.
"""

import json
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from mathutils import Vector  # noqa: E402

import props as kit  # noqa: E402
import shapes  # noqa: E402

out = {}
uv_ok = []


def grey(c):
    return (0.5, 0.5, 0.5)


def check_uv(name, geo):
    uv_ok.append([name, len(geo.uv) == 3 * len(geo.f) and len(geo.uv2) == 3 * len(geo.f)])


def edge_use(geo, faces):
    """{undirected edge: number of the given faces using it}."""
    use = {}
    for i in faces:
        a, b, c = geo.f[i]
        for e in ((a, b), (b, c), (c, a)):
            key = (min(e), max(e))
            use[key] = use.get(key, 0) + 1
    return use


def welded_edge_use(geo, faces):
    """As edge_use, with vertices welded by position (blocks may give faces their own corners)."""
    key = {}
    ids = []
    for p in geo.v:
        k = (round(p.x, 5), round(p.y, 5), round(p.z, 5))
        ids.append(key.setdefault(k, len(key)))
    use = {}
    for i in faces:
        a, b, c = (ids[k] for k in geo.f[i])
        for e in ((a, b), (b, c), (c, a)):
            if e[0] == e[1]:
                continue
            k = (min(e), max(e))
            use[k] = use.get(k, 0) + 1
    return use


def volume(geo):
    """Signed volume: positive when a closed surface's faces all face out."""
    return sum(geo.v[a].dot(geo.v[b].cross(geo.v[c])) for a, b, c in geo.f) / 6.0


def facing_out(geo, centre):
    """Faces of a convex piece whose normal points away from `centre`, over all faces."""
    c = Vector(centre)
    good = 0
    for a, b, d in geo.f:
        n = (geo.v[b] - geo.v[a]).cross(geo.v[d] - geo.v[a])
        good += n.dot((geo.v[a] + geo.v[b] + geo.v[d]) / 3.0 - c) > 0.0
    return good / len(geo.f)


# bevel_box: size (2, 1, 1), bevel 0.06
g = kit.Geo()
n = shapes.bevel_box(g, (0, 0, 0), (2, 1, 1), 0, grey, bevel=0.06)
lo, hi = g.bounds()
out["bevel_box"] = {
    "returned": n,
    "tris": len(g.f),
    "bounds": [list(lo), list(hi)],
    # chamfer faces by geometry: their normal is not along an axis
    "chamfer_soft": all(nm == "soft" for (a, b, c), nm in zip(g.f, g.nmode)
                        if max(abs(x) for x in (g.v[b] - g.v[a]).cross(g.v[c] - g.v[a]).normalized()) < 0.999),
    "chamfer_faces": sum(1 for a, b, c in g.f
                         if max(abs(x) for x in (g.v[b] - g.v[a]).cross(g.v[c] - g.v[a]).normalized()) < 0.999),
    "flat": sum(1 for nm in g.nmode if nm == "flat"),
    "soft": sum(1 for nm in g.nmode if nm == "soft"),
    "closed": all(c == 2 for c in edge_use(g, range(len(g.f))).values()),
    "volume": volume(g),
    "facing_out": facing_out(g, (0, 0, 0)),
}
check_uv("bevel_box", g)

# loft: a square ring swept along +x over three sections; crease None (all sharp) and {} (all round)
rings = [[Vector((x, math.cos(a) * 0.5, math.sin(a) * 0.5)) for a in (0.0, math.pi / 2, math.pi, 1.5 * math.pi)]
         for x in (0.0, 1.0, 2.0)]
modes = {}
for label, crease, secs in (("none", None, rings), ("empty", set(), rings), ("one", {0}, rings),
                            ("clockwise", None, [r[::-1] for r in rings])):
    g = kit.Geo()
    n = shapes.loft(g, secs, 0, grey, crease=crease)
    modes[label] = {"returned": n, "tris": len(g.f), "nmodes": sorted(set(g.nmode)),
                    "round": sum(1 for nm in g.nmode if nm == "round"),
                    "closed": all(c == 2 for c in welded_edge_use(g, range(len(g.f))).values()),
                    "facing_out": facing_out(g, (1, 0, 0))}
    check_uv("loft " + label, g)
out["loft"] = modes

def facing_out_list(geo, faces):
    """Share of the given wheel faces (axle along y through (0, 0, 0.5)) facing away from the axle."""
    good = 0
    for i in faces:
        a, b, d = (geo.v[k] for k in geo.f[i])
        n = (b - a).cross(d - a)
        m = (a + b + d) / 3.0
        good += n.dot(Vector((m.x, 0.0, m.z - 0.5))) > 0.0
    return good / len(faces)


# wheel: 18 sides, no bolts, axle along +y
g = kit.Geo()
n = shapes.wheel(g, (0, 0, 0.5), (0, 1, 0), 0.5, 0.3, 18, 1, grey)
tread = [i for i, nm in enumerate(g.nmode) if nm == "smooth"]
use = edge_use(g, tread)
kit.finalize([g], None)
worst = 0.0
for i in tread:
    for j, k in enumerate(g.f[i]):
        p = g.v[k]
        radial = Vector((p.x, 0.0, p.z - 0.5)).normalized()
        worst = max(worst, math.degrees(radial.angle(g.normals[3 * i + j])))
out["wheel"] = {
    "returned": n,
    "tris": len(g.f),
    "tread": len(tread),
    "tread_once": sum(1 for c in use.values() if c == 1),
    "tread_twice": sum(1 for c in use.values() if c == 2),
    "tread_other": sum(1 for c in use.values() if c not in (1, 2)),
    "tread_worst_deg": worst,
    "tread_facing_out": facing_out_list(g, tread),
    "inner_faces": sum(1 for i in range(len(g.f)) if g.normals[3 * i].y < -0.9),
}
check_uv("wheel", g)
g = kit.Geo()
out["wheel_bolts"] = {"tris_plain": shapes.wheel(g, (0, 0, 0.5), (0, 1, 0), 0.5, 0.3, 18, 1, grey),
                      "tris_bolts": shapes.wheel(g, (0, 0, 0.5), (0, 1, 0), 0.5, 0.3, 18, 1, grey, bolts=5)}
check_uv("wheel bolts", g)
# the far models' wheel: the outer face only, a flat disc
g = kit.Geo()
n = shapes.wheel(g, (0, 0, 0.5), (0, 1, 0), 0.5, 0.3, 8, 1, grey, face_only=True)
fn = [(g.v[b] - g.v[a]).cross(g.v[c] - g.v[a]).normalized() for a, b, c in g.f]
out["wheel_face"] = {"returned": n, "tris": len(g.f), "facing_out": sum(1 for v in fn if v.y > 0.99),
                     "y": [min(p.y for p in g.v), max(p.y for p in g.v)]}

# track_run: a rounded loop in the side plane (x, z), plain and linked
path = []
for cx, cz, a0 in ((2.0, 0.4, -0.5 * math.pi), (-2.0, 0.4, 0.5 * math.pi)):
    for k in range(9):
        a = a0 + math.pi * k / 8
        path.append((cx + math.cos(a) * 0.4, cz + math.sin(a) * 0.4))
runs = {}
for links in (False, True):
    g = kit.Geo()
    n = shapes.track_run(g, path, 0.5, 0.3, 1, grey, links=links, y=1.2)
    use = welded_edge_use(g, range(len(g.f)))
    lo, hi = g.bounds()
    runs["links" if links else "plain"] = {
        "returned": n,
        "tris": len(g.f),
        "closed": all(c == 2 for c in use.values()),
        "volume": volume(g),
        "y": [lo.y, hi.y],
    }
    check_uv("track_run links=%s" % links, g)
# pads only on the lower run: below z = 0.3 of the loop (it spans z -0.06..0.86)
g = kit.Geo()
shapes.track_run(g, path, 0.5, 0.3, 1, grey, links=False, y=1.2)
plain_v = len(g.v)
g = kit.Geo()
n = shapes.track_run(g, path, 0.5, 0.3, 1, grey, links=True, y=1.2, pads_below=0.3)
pad_z = [g.v[k].z for k in range(plain_v, len(g.v))]
runs["lower"] = {"returned": n, "tris": len(g.f), "pads": (len(g.f) - runs["plain"]["tris"]) // 12,
                 "pad_top": max(pad_z) if pad_z else None,
                 "closed": all(c == 2 for c in welded_edge_use(g, range(len(g.f))).values())}
out["track_run"] = runs

# tube: from a to b, smooth sides
g = kit.Geo()
n = shapes.tube(g, (0, 0, 1), (2, 0, 1), 0.1, 12, 3, grey)
sides = [i for i, nm in enumerate(g.nmode) if nm == "smooth"]
kit.finalize([g], None)
worst = 0.0
for i in sides:
    for j, k in enumerate(g.f[i]):
        p = g.v[k]
        radial = Vector((0.0, p.y, p.z - 1.0)).normalized()
        worst = max(worst, math.degrees(radial.angle(g.normals[3 * i + j])))
out["tube"] = {"returned": n, "tris": len(g.f), "sides": len(sides), "worst_deg": worst,
               "closed": all(c == 2 for c in welded_edge_use(g, range(len(g.f))).values()),
               "volume": volume(g), "facing_out": facing_out(g, (1, 0, 1))}
check_uv("tube", g)

# Geo.uv: tri with and without uv, the flip keeps each uv on its own corner, merge copies
g = kit.Geo()
a, b, c = g.vert((0, 0, 0), 0), g.vert((1, 0, 0), 0), g.vert((0, 1, 0), 0)
g.tri(a, b, c, grey)
g.tri(a, b, c, grey, uv=((0.1, 0.2), (0.3, 0.4), (0.5, 0.6)), outward=(0, 0, -1),
      uv2=((1.0, 0.0), (2.0, 0.5), (3.0, 1.0)))  # flipped
flip = {"faces": [list(f) for f in g.f], "uv": [list(t) for t in g.uv], "uv2": [list(t) for t in g.uv2]}
check_uv("tri", g)
dst = kit.Geo()
shapes.bevel_box(dst, (0, 0, 0), (1, 1, 1), 0, grey)
kit.merge(dst, g)
check_uv("merge", dst)
out["uv"] = {"flip": flip, "merged_tail": [list(t) for t in dst.uv[-6:]], "merged_tail2": [list(t) for t in dst.uv2[-6:]],
             "lengths": uv_ok}

# make_object: a UVMap only when some uv is non-zero
plain = kit.Geo()
shapes.bevel_box(plain, (0, 0, 0), (1, 1, 1), 0, grey)
kit.finalize([plain], None)
po = kit.make_object("plain", plain)
withuv = kit.Geo()
shapes.bevel_box(withuv, (0, 0, 0), (1, 1, 1), 0, grey)
withuv.uv = [(0.25 + 0.001 * i, 0.75) for i in range(len(withuv.uv))]
withuv.uv2 = [(0.5 * i, 0.25) if i < 3 else (-1.0, -1.0) for i in range(len(withuv.uv2))]
kit.finalize([withuv], None)
wo = kit.make_object("withuv", withuv)
uvs = [0.0] * (2 * len(wo.data.loops))
if wo.data.uv_layers:
    wo.data.uv_layers[0].data.foreach_get("uv", uvs)
uvs2 = [0.0] * (2 * len(wo.data.loops))
if len(wo.data.uv_layers) > 1:
    wo.data.uv_layers[1].data.foreach_get("uv", uvs2)
out["make_object"] = {
    "plain_layers": [l.name for l in po.data.uv_layers],
    "uv_layers": [l.name for l in wo.data.uv_layers],
    "uv_match": bool(wo.data.uv_layers) and all(
        abs(uvs[2 * i] - withuv.uv[i][0]) < 1e-6 and abs(uvs[2 * i + 1] - withuv.uv[i][1]) < 1e-6
        for i in range(len(withuv.uv))),
    # Blender's layer holds 1 - v, so the glTF file carries uv2 as given
    "uv2_match": len(wo.data.uv_layers) > 1 and all(
        abs(uvs2[2 * i] - withuv.uv2[i][0]) < 1e-6 and abs(uvs2[2 * i + 1] - (1.0 - withuv.uv2[i][1])) < 1e-6
        for i in range(len(withuv.uv2))),
}

print("SHAPES_SELFTEST " + json.dumps(out))
