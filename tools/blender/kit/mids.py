"""Mid models of kinds that exist (issue #217): `<kind>_mid.glb` made from the exported `<kind>.glb`, which stays as it is
(near and far files are only read, so they keep their bytes).

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \\
        --python tools/blender/kit/mids.py -- [--only ruin_tower,hut_fisher]

Phones (geometry:screen) draw a mid model between the screen distance and the far switch, and cast its shadow. What goes:
1. triangles no camera sees and no shadow needs: every triangle is looked at from the directions the game camera can
   have (RAYS: all round, 35 to 78 degrees down); one that faces away from all of them or is covered in all of them
   (back faces of stones, undersides, the inside of walls) is left out, unless the sun's light would leave the model
   through it in the open (the shadow pass draws back faces: such a face is the shadow's outline);
2. loose pieces smaller than SMALL metres (pebbles, nails, rope ends);
3. what is still over the target is collapsed edge by edge (Blender's decimate, per kind in KINDS), and each new corner
   takes normal, colour and _PART from the nearest place of the near model.
Positions that survive 1 and 2 are the near model's own.
"""

import json
import math
import os
import struct
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.interpolate import poly_3d_calc

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as kit  # noqa: E402

OUT_DIR = kit.OUT_DIR
# kind -> target share of the near triangles (step 3 runs only when 1 and 2 leave more)
KINDS = {"bridge_old": 0.55, "ruin_tower": 0.55, "hut_fisher": 0.6, "hut_woodcutter": 0.6, "rock_tor_a": 0.6, "rock_tor_b": 0.6,
         "rock_tor_c": 0.6, "rock_coast_a": 0.6, "rock_coast_b": 0.6}
NAMES = [k + "_mid" for k in KINDS]  # exported files, without .glb
SMALL = 0.22
KEEP = {"foam"}  # meshes copied as they are


def _dirs(elevations, n, phase=0.0):
    return [Vector((math.cos(a) * math.cos(e), math.sin(e), math.sin(a) * math.cos(e)))
            for e in (math.radians(x) for x in elevations) for a in (phase + math.tau * k / n for k in range(n))]


RAYS = _dirs((35, 50, 64, 78), 12)  # towards the camera (glTF axes, y up)
SUNS = _dirs((20, 26, 34), 12, 0.1)  # towards the sun


def read_mesh(js, binc, mesh):
    p = mesh["primitives"][0]
    at = p["attributes"]
    v = {k: kit.accessor_values(js, binc, at[k]) for k in ("POSITION", "NORMAL", "COLOR_0", "_PART")}
    idx = [i for (i,) in kit.accessor_values(js, binc, p["indices"])] if "indices" in p else list(range(len(v["POSITION"])))
    return v, [tuple(idx[k:k + 3]) for k in range(0, len(idx), 3)]


def pieces(pos, tris):
    """Connected pieces (corners at one place count as one): piece number per triangle, box diagonal per piece."""
    key = {}
    ids = [key.setdefault(tuple(round(c, 3) for c in p), len(key)) for p in pos]
    up = list(range(len(key)))

    def root(a):
        while up[a] != a:
            up[a] = up[up[a]]
            a = up[a]
        return a

    for a, b, c in tris:
        up[root(ids[a])] = root(ids[b])
        up[root(ids[b])] = root(ids[c])
    box = {}
    for t in tris:
        lo, hi = box.setdefault(root(ids[t[0]]), ([1e9] * 3, [-1e9] * 3))
        for k in t:
            for i in range(3):
                lo[i], hi[i] = min(lo[i], pos[k][i]), max(hi[i], pos[k][i])
    size = {r: math.dist(lo, hi) for r, (lo, hi) in box.items()}
    return [root(ids[t[0]]) for t in tris], size


def needed(pos, tris):
    """Step 1: which triangles a camera can see or a shadow needs."""
    P = [Vector(p) for p in pos]
    bvh = BVHTree.FromPolygons(P, tris, all_triangles=True)
    out = []
    for a, b, c in tris:
        n = (P[b] - P[a]).cross(P[c] - P[a])
        if n.length < 1e-9:
            out.append(False)
            continue
        n.normalize()
        m = (P[a] + P[b] + P[c]) / 3
        spots = [m] + [m.lerp(q, 0.8) for q in (P[a], P[b], P[c])]
        ok = any(n.dot(d) > 0.02 and any(bvh.ray_cast(s + n * 0.004, d)[0] is None for s in spots) for d in RAYS)
        if not ok:
            for d in SUNS:
                if n.dot(d) < -0.05:  # the light leaves here: free for a while and above the ground
                    hit = bvh.ray_cast(m + n * 0.004, -d)
                    far = hit[3] if hit[0] is not None else 99.0
                    if min(far, max(0.0, m.y) / d.y) > 0.45:
                        ok = True
                        break
        out.append(ok)
    return out


def collapse(v, tris, want):
    """Step 3: Blender's decimate on the welded mesh, the corners filled from the near model `v`, `tris`."""
    P = [Vector(p) for p in v["POSITION"]]
    key, pts = {}, []
    ids = []
    for p in P:
        k = tuple(round(c, 3) for c in p)
        if k not in key:
            key[k] = len(pts)
            pts.append(p)
        ids.append(key[k])
    faces = [f for f in (tuple(ids[k] for k in t) for t in tris) if len(set(f)) == 3]
    me = bpy.data.meshes.new("mid")
    me.from_pydata(pts, [], faces)
    ob = bpy.data.objects.new("mid", me)
    bpy.context.scene.collection.objects.link(ob)
    mod = ob.modifiers.new("d", "DECIMATE")
    mod.ratio = want / len(faces)
    mod.use_collapse_triangulate = True
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    m2 = ev.to_mesh()
    V = [x.co.copy() for x in m2.vertices]
    F = [tuple(p.vertices) for p in m2.polygons]
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob, do_unlink=True)
    bvh = BVHTree.FromPolygons(P, tris, all_triangles=True)
    new = {k: [] for k in v}
    out = []
    for f in F:
        n = (V[f[1]] - V[f[0]]).cross(V[f[2]] - V[f[0]])
        if n.length < 1e-9:
            continue
        n.normalize()
        mid = (V[f[0]] + V[f[1]] + V[f[2]]) / 3
        part = None
        for k in f:
            q = V[k].lerp(mid, 0.12)  # a little inside the triangle: the corner's own side of a crease
            best = None
            for loc, fn, i, dist in bvh.find_nearest_range(q, 0.5):
                s = dist + 0.35 * (1 - fn.dot(n))
                if best is None or s < best[0]:
                    best = (s, i, loc)
            if best is None:
                loc, fn, i, dist = bvh.find_nearest(q)
                best = (0, i, loc)
            t = tris[best[1]]
            w = poly_3d_calc([P[j] for j in t], best[2])
            mix = lambda name: [sum(w[j] * v[name][t[j]][c] for j in range(3)) for c in range(3)]  # noqa: E731
            nn = Vector(mix("NORMAL"))
            nn = (nn.normalized() * 0.6 + n * 0.4).normalized()
            new["POSITION"].append(tuple(V[k]))
            new["NORMAL"].append(tuple(nn))
            new["COLOR_0"].append(tuple(mix("COLOR_0")))
            part = v["_PART"][t[0]] if part is None else part
            new["_PART"].append(part)
        b = len(new["POSITION"])
        out.append((b - 3, b - 2, b - 1))
    return new, out


def write_glb(path, src, meshes):
    """The same document as the near file (names, material, attribute order), other triangles. meshes: [(v, tris)]."""
    js = {k: src[k] for k in ("asset", "scene", "scenes", "nodes", "materials")}
    js.update(meshes=[], accessors=[], bufferViews=[])
    data = bytearray()

    def add(fmt, kind, rows, target, bounds=False):
        while len(data) % 4:
            data.append(0)
        off = len(data)
        for r in rows:
            data.extend(struct.pack("<" + fmt * len(r), *r))
        js["bufferViews"].append({"buffer": 0, "byteOffset": off, "byteLength": len(data) - off, "target": target})
        a = {"bufferView": len(js["bufferViews"]) - 1, "componentType": {"f": 5126, "H": 5123}[fmt], "count": len(rows), "type": kind}
        if bounds:
            f32 = [[struct.unpack("<f", struct.pack("<f", c))[0] for c in r] for r in rows]
            a["min"], a["max"] = [min(r[i] for r in f32) for i in range(3)], [max(r[i] for r in f32) for i in range(3)]
        js["accessors"].append(a)
        return len(js["accessors"]) - 1

    for m, (v, tris) in zip(src["meshes"], meshes):
        seen, rows, idx = {}, [], []
        for t in tris:
            for k in t:
                row = (v["_PART"][k], v["POSITION"][k], v["NORMAL"][k], v["COLOR_0"][k])
                kk = tuple(round(c, 5) for part in row for c in part)
                if kk not in seen:
                    seen[kk] = len(rows)
                    rows.append(row)
                idx.append((seen[kk],))
        assert len(rows) < 65536
        at = {"_PART": add("f", "SCALAR", [r[0] for r in rows], 34962), "POSITION": add("f", "VEC3", [r[1] for r in rows], 34962, True),
              "NORMAL": add("f", "VEC3", [r[2] for r in rows], 34962), "COLOR_0": add("f", "VEC3", [r[3] for r in rows], 34962)}
        js["meshes"].append({"name": m["name"], "primitives": [{"attributes": at, "indices": add("H", "SCALAR", idx, 34963), "material": m["primitives"][0].get("material", 0)}]})
    while len(data) % 4:
        data.append(0)
    js["buffers"] = [{"byteLength": len(data)}]
    head = json.dumps(js, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(head) + 8 + len(data)))
        f.write(struct.pack("<II", len(head), 0x4E4F534A) + head + struct.pack("<II", len(data), 0x004E4942) + bytes(data))


def make(kind, share):
    js, binc = kit.read_glb(os.path.join(OUT_DIR, kind + ".glb"))
    out, log = [], []
    for m in js["meshes"]:
        v, tris = read_mesh(js, binc, m)
        if m["name"] in KEEP:
            out.append((v, tris))
            continue
        n0 = len(tris)
        piece, size = pieces(v["POSITION"], tris)
        use = needed(v["POSITION"], tris)
        t1 = [t for t, ok in zip(tris, use) if ok]
        t2 = [t for t, ok, r in zip(tris, use, piece) if ok and size[r] >= SMALL]
        nv, t3 = v, t2
        if len(t2) > share * n0:
            nv, t3 = collapse(v, t2, share * n0)
        out.append((nv, t3))
        log.append("%s: near %d, seen %d, without small %d, mid %d (%.0f %%)" % (m["name"], n0, len(t1), len(t2), len(t3), 100 * len(t3) / n0))
    write_glb(os.path.join(OUT_DIR, kind + "_mid.glb"), js, out)
    print("\n".join(log))


def main():
    kit.setup_scene()
    for kind, share in KINDS.items():
        if not kit.ONLY or kind in kit.ONLY:
            make(kind, share)


if __name__ == "__main__":
    main()
