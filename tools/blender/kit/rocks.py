"""Rock props from CC0 photo scans, stylised to the board: rock piles, coast rocks, boulders, stones
and cliff pieces.

Run headless from the repository root (after `python3 -I tools/blender/kit/fetch_scans.py`):

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/rocks.py

Options after `--`: `--no-render` skips the check images, `--colliders` prints the COLLIDERS
table for tools/blender/level_lib.py measured from the exported GLBs, `--only=<prefix>` builds,
checks and renders only the kinds whose name starts with it (e.g. `--only=massif`, for iteration;
the other GLBs are left as they are).

Output (assets/models/, only these files are written; props.py leaves them alone):
    near + _far: rock_tor_a..c, rock_coast_a/b, boulder_a/b, stone_a..c,
                 cliff_a, cliff_b, cliff_c, cliff_corner_a, cliff_top_a, cliff_big_a, cliff_big_b,
                 massif_a, massif_b, massif_small
Check images go to shots/rocks/ (the cliff wall to shots/rocks/cliffs/, the massifs with a 7 m
tank for scale to shots/rocks/massifs/: per massif the game camera at the sheet's side and at the
levels' yaw, a low front view, a side view and the sheet's three-quarter view).

Massifs (the owner's sheets art/reference-sheets/rock_massif*.jpeg): one authored kit model per
massif, not assembled in the level. Tall rounded granite masses of very different heights and
widths (procedural, see MASSIFS) pressed together, some leaning, deep dark vertical clefts where
they meet, domed tops with stepped shoulders, thin dark olive moss only on up-facing ledges and
hollows, a skirt of large boulders (scans) piled at the foot.
    massif_a      about 26 x 12 m (width x depth), 11.7 m high   the sheet's middle one
    massif_b      about 22 x 11 m, 10.2 m high, a broad mass between leaning slabs   the left one
    massif_small  about 13 x 10 m, 7.8 m high, one broad rounded mass with shoulders   the right one
  Local frame as for the cliffs: the front (shoulders and fallen boulders) looks along local +Z,
  base 1.5 m below local y = 0. Placement: on a grassy mound or plain ground, front towards the
  open side (rot = atan2(nx, nz) of the outward direction), y = the ground height at the origin
  (the 1.5 m sink covers about 1.5 m of fall across the footprint), scale 0.85 to 1.2, any yaw
  jitter; one model per outcrop (massif_small as a satellite beside a large one). They block
  (level_lib PROP_FAMILIES "massif_", COLLIDERS per kind include the fallen boulders).

Cliff pieces (the 3D rock masses of a steep face; the ground itself stays terrain). Every cliff
piece is one closed mass: its scan masses are melted together by a voxel union, so where they
meet there are clefts, not interpenetrating boulders.
    cliff_big_a  about 24 m wide, 9 m deep, 13 m high   the main piece for faces 9 to 14 m
    cliff_big_b  about 20 m wide, 8 m deep, 9 m high    the main piece for faces 6 to 10 m
    cliff_b  about 10 m wide, 6 m high      for faces 4 to 6.5 m high
    cliff_a  about 12 m wide, 9 m high      for faces 6.5 to 9.5 m high
    cliff_c  about 14 m wide, 11 m high     for faces 9 to 12 m high
    cliff_corner_a  outer corner, about 13 x 13 m, 8.5 m high, faces on local +Z and +X
    cliff_top_a     crown for the top edge, about 12 x 5 m, 2.5 m high
  Local frame (three.js / glTF): the face looks along local +Z, the hill lies behind (-Z), the
  base reaches 1 m (big pieces 1.5 m) below local y = 0, the back is rough and must stay buried in the hill.
  Recommended placement along a steep face (for the level script): fewer, larger pieces. Line
  a face with cliff_big_a/b first (alternating, overlapping 25 to 40 % of their width, i.e.
  centres 0.6 to 0.75 x the width apart, sunk 1 to 2 m: their base already reaches 1.5 m below
  local 0, lower y by 0 to 0.5 m more on uneven foot ground), and use the small pieces only to
  close gaps, at ends and for low stretches; cliff_corner_a at convex turns, cliff_top_a
  sparingly on the crest. For every piece:
    - orientation: local +Z = the outward face normal (nx, nz) in the ground plane, so with
      level.js's convention (local z -> (sin rot, cos rot)) rot = atan2(nx, nz); add a yaw
      jitter of up to +-15 degrees.
    - position: the origin on the foot line of the steep face, pulled 1 m out along the normal;
      y = the ground height there (the 1 m sink covers about 1 m of fall across the piece; on
      steeper foot ground lower y by the extra fall). The hill behind should reach at least
      60-80 % of the piece's height within about 5 m behind the origin.
    - spacing of the small pieces: centres 0.75 to 0.85 x the piece's width (at its scale)
      apart, so neighbours overlap 2 to 3 m (big pieces: see above); alternate the kinds (never the same kind twice in a row),
      step every other piece 0.5 to 1.5 m in or out along the normal.
    - scale 0.8 to 1.3, chosen so the piece's height is the face height plus 0 to 2 m.
    - no mirroring: props.json has one scalar scale, and a negative scale on instanced meshes
      turns the faces inside out (back-face culling).
    - cliff_corner_a at convex turns of more than about 50 degrees: its +Z face continues the
      face on the left, its +X face the face on the right (seen from outside, facing the rock).
    - cliff_top_a on the top edge: the origin 2 to 4 m behind the crest, same orientation as
      the face below, y = the ground height there; one per two or three wall pieces.
    - all cliff kinds block (level_lib PROP_FAMILIES "cliff_", COLLIDERS per kind).

Source: Poly Haven photo scans (all CC0, see art/sources/README.md and fetch_scans.py). Only
vertex positions, triangle indices, texture coordinates and the albedo/AO textures are read;
nothing of the scans (materials, UVs, textures) reaches the exported files.

Method (all deterministic):
  1. Each scan piece is welded, its holes are capped, it is centred on its footprint and
     decimated (edge collapse, then a planar dissolve that merges near-coplanar triangles) into
     a faceted low-poly boulder with large flat facets, like the board's stylised granite.
  2. Per low-poly corner the scan's albedo luminance and AO are sampled (low-passed: a blurred
     texture, several samples around the corner) from the full-resolution scan.
  3. Kinds are composed from these boulders: rock piles lean several boulders of different
     sizes into a low, wide mass (each dropped onto what lies below it), coast rocks stand in
     the water with a foam ring, boulders and stones are single pieces.
  4. Corner colours are graded to the board palette: lit tops warm pale grey (#a89c86), sides
     cool grey (#9a9690), crevices, undersides and feet dark blue-grey (#4c4f5a), from the
     facet's up-facing amount, ambient occlusion ray-cast against the composed model and the
     ground, and the scan's own luminance/AO as a gentle modulation. Rock piles get a thin
     darker-olive grass skin (#4f5a2c to #66733a) in the saddles and over the shoulders of the
     top, partly mixed and with a noisy edge, never a lid. No sun side is baked in.

Every model: Blender Z-up exported as glTF Y-up, base at the origin, metres, one material
(`props`, as in props.py), no textures, attributes POSITION, NORMAL, COLOR_0 and _PART.
    rock piles:  _PART per boulder (1..n, n <= 14); foot stones carry their boulder's part
    coast rocks: mesh `<kind>` (rock, bottom below local 0) plus mesh `foam`, a flat ring at
                 local height 0 in its own node (the renderer lifts it to the water level)
    boulders, stones: _PART 1 (a boulder's companion stone 2)
    cliff pieces: _PART per major mass (1..n, n <= 14), foot stones carry their mass's part
"""

import json
import math
import os
import random
import struct
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
OUT_DIR = os.path.join(ROOT, "assets", "models")
SHOT_DIR = os.path.join(ROOT, "shots", "rocks")
CACHE = os.path.join(ROOT, "art", "sources", "polyhaven")
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
RENDER = "--no-render" not in ARGS
# --only=<prefix>: build, check and render only the kinds starting with it (for iteration)
ONLY = next((a.split("=", 1)[1] for a in ARGS if a.startswith("--only=")), "")

sys.path.insert(0, HERE)
import fetch_scans  # noqa: E402  (manifest only: local file names and hashes)

TAU = math.tau
UP = Vector((0.0, 0.0, 1.0))

# Triangle limits (near, far), as in props.py
LIMITS = {
    "rock_tor": (2000, 250),
    "rock_coast": (1200, 150),
    "boulder": (300, 40),
    "stone": (80, 16),
    "cliff": (2500, 300),
    "cliff_big": (3000, 350),
    "massif": (4000, 450),
}
KINDS = ["rock_tor_a", "rock_tor_b", "rock_tor_c", "rock_coast_a", "rock_coast_b", "boulder_a", "boulder_b",
         "stone_a", "stone_b", "stone_c", "cliff_a", "cliff_b", "cliff_c", "cliff_corner_a", "cliff_top_a",
         "cliff_big_a", "cliff_big_b", "massif_a", "massif_b", "massif_small"]
CLIFF_FAMILIES = ("cliff", "cliff_big")
FAMILIES = tuple(LIMITS)
NAMES = KINDS + [k + "_far" for k in KINDS]  # exported files, without .glb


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


# ---------------------------------------------------------------------------
# Scan pieces: read the glTF as data (positions, indices, UVs) plus two textures
# ---------------------------------------------------------------------------

_COMP = {5126: ("f", 4), 5125: ("I", 4), 5123: ("H", 2), 5121: ("B", 1)}
_NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
_NP = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}


def _accessor(js, binc, idx):
    acc = js["accessors"][idx]
    bv = js["bufferViews"][acc["bufferView"]]
    n = _NCOMP[acc["type"]]
    dt = np.dtype(_NP[acc["componentType"]]).newbyteorder("<")
    size = dt.itemsize
    stride = bv.get("byteStride", size * n)
    base = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    count = acc["count"]
    if stride == size * n:
        arr = np.frombuffer(binc, dtype=dt, count=count * n, offset=base).reshape(count, n)
    else:
        raw = np.frombuffer(binc, dtype=np.uint8, count=stride * count, offset=base).reshape(count, stride)
        arr = raw[:, :size * n].copy().view(dt).reshape(count, n)
    return arr.astype(np.float64 if acc["componentType"] == 5126 else np.int64)


def _node_matrix(node):
    if "matrix" in node:
        m = node["matrix"]
        return Matrix([[m[c * 4 + r] for c in range(4)] for r in range(4)])
    t = node.get("translation", [0, 0, 0])
    r = node.get("rotation", [0, 0, 0, 1])
    s = node.get("scale", [1, 1, 1])
    from mathutils import Quaternion
    return (Matrix.Translation(Vector(t)) @ Quaternion((r[3], r[0], r[1], r[2])).to_matrix().to_4x4()
            @ Matrix.Diagonal(Vector((s[0], s[1], s[2], 1.0))))


_SCAN_FILES = {}


def _scan_file(asset, suffix):
    for name, _, digest in fetch_scans.MANIFEST[asset]:
        if name.endswith(suffix):
            return os.path.join(CACHE, asset, name), digest
    return None, None


class Scan:
    """One mesh node of a scan asset, in Blender axes (Z up), metres, centred on its footprint
    with its lowest point at z = 0."""

    def __init__(self, asset, node_index):
        self.key = "%s:%d" % (asset, node_index)
        gltf_path, _ = _scan_file(asset, ".gltf")
        bin_path, _ = _scan_file(asset, ".bin")
        js = json.loads(open(gltf_path, "rb").read().decode("utf-8"))
        binc = open(bin_path, "rb").read()  # the local file of the manifest, never the .gltf's uri
        # world matrix of the node (walk up the parents)
        parents = {}
        for i, n in enumerate(js["nodes"]):
            for c in n.get("children", []):
                parents[c] = i
        node = js["nodes"][node_index]
        m = _node_matrix(node)
        k = node_index
        while k in parents:
            k = parents[k]
            m = _node_matrix(js["nodes"][k]) @ m
        pos, uv, tris = [], [], []
        base = 0
        for prim in js["meshes"][node["mesh"]]["primitives"]:
            if prim.get("mode", 4) != 4:
                continue
            p = _accessor(js, binc, prim["attributes"]["POSITION"])
            t = _accessor(js, binc, prim["attributes"]["TEXCOORD_0"])
            ind = _accessor(js, binc, prim["indices"]).reshape(-1, 3) if "indices" in prim else \
                np.arange(len(p)).reshape(-1, 3)
            pos.append(p)
            uv.append(t)
            tris.append(ind + base)
            base += len(p)
        pos = np.concatenate(pos)
        uv = np.concatenate(uv)
        tris = np.concatenate(tris)
        mm = np.array(m)
        pos = pos @ mm[:3, :3].T + mm[:3, 3]
        # glTF Y-up -> Blender Z-up: (x, y, z) -> (x, -z, y)
        pos = np.stack([pos[:, 0], -pos[:, 2], pos[:, 1]], axis=1)
        lo, hi = pos.min(axis=0), pos.max(axis=0)
        pos = pos - np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
        self.pos, self.uv, self.tris = pos, uv, tris
        self.dims = hi - lo
        self.asset = asset
        self._bvh = None
        self._tex = None

    def bvh(self):
        if self._bvh is None:
            self._bvh = BVHTree.FromPolygons([tuple(p) for p in self.pos], [tuple(t) for t in self.tris],
                                             all_triangles=True)
        return self._bvh

    def textures(self):
        """(albedo luminance, AO) as small blurred arrays (low-passed: brushwork, not photo)."""
        if self._tex is None:
            out = []
            for suffix in ("diff.jpg", "arm.jpg"):
                path, _ = _scan_file(self.asset, suffix)
                if path is None:
                    out.append(None)
                    continue
                img = bpy.data.images.load(path, check_existing=False)
                w, h = img.size
                px = np.empty(w * h * 4, dtype=np.float32)
                img.pixels.foreach_get(px)
                bpy.data.images.remove(img)
                px = px.reshape(h, w, 4)
                ch = (0.2126 * px[:, :, 0] + 0.7152 * px[:, :, 1] + 0.0722 * px[:, :, 2]) if suffix == "diff.jpg" \
                    else px[:, :, 0]
                out.append(_downsample(ch, 64))
            self._tex = out
        return self._tex

    def sample(self, p, normal):
        """Low-passed (luminance, AO) of the scan's surface nearest to p."""
        lum_t, ao_t = self.textures()
        hit = self.bvh().find_nearest(p)
        if hit[0] is None:
            return 1.0, 1.0
        fi = hit[2]
        a, b, c = self.tris[fi]
        pa, pb, pc = (Vector(self.pos[a]), Vector(self.pos[b]), Vector(self.pos[c]))
        w = _barycentric(hit[0], pa, pb, pc)
        u = self.uv[a] * w[0] + self.uv[b] * w[1] + self.uv[c] * w[2]
        lum = _bilinear(lum_t, u)
        ao = _bilinear(ao_t, u) if ao_t is not None else 1.0
        return lum, ao


def _downsample(ch, n):
    h, w = ch.shape
    fy, fx = h // n, w // n
    small = ch[:fy * n, :fx * n].reshape(n, fy, n, fx).mean(axis=(1, 3))
    # a light blur on top of the box filter, wrapping (UV islands are small anyway)
    k = np.array([0.25, 0.5, 0.25])
    small = sum(np.roll(small, s, axis=0) * k[s + 1] for s in (-1, 0, 1))
    small = sum(np.roll(small, s, axis=1) * k[s + 1] for s in (-1, 0, 1))
    return small


def _bilinear(img, uv):
    n = img.shape[0]
    x = (uv[0] % 1.0) * n - 0.5
    y = (1.0 - (uv[1] % 1.0)) * n - 0.5  # glTF v runs down from the top; Blender rows run up
    x0, y0 = math.floor(x), math.floor(y)
    fx, fy = x - x0, y - y0
    x0, x1, y0, y1 = x0 % n, (x0 + 1) % n, y0 % n, (y0 + 1) % n
    return float(img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x1] * fx * (1 - fy) +
                 img[y1, x0] * (1 - fx) * fy + img[y1, x1] * fx * fy)


def _barycentric(p, a, b, c):
    v0, v1, v2 = b - a, c - a, p - a
    d00, d01, d11 = v0.dot(v0), v0.dot(v1), v1.dot(v1)
    d20, d21 = v2.dot(v0), v2.dot(v1)
    den = d00 * d11 - d01 * d01
    if abs(den) < 1e-18:
        return (1.0, 0.0, 0.0)
    v = (d11 * d20 - d01 * d21) / den
    w = (d00 * d21 - d01 * d20) / den
    return (1.0 - v - w, v, w)


_SCANS = {}


def scan(key):
    if key not in _SCANS:
        asset, idx = key.rsplit(":", 1)
        _SCANS[key] = Scan(asset, int(idx))
    return _SCANS[key]


# ---------------------------------------------------------------------------
# Stylise: faceted low-poly boulder from a scan piece
# ---------------------------------------------------------------------------


class Low:
    """A stylised boulder: vertices (Vector), triangles, and per vertex the scan's (lum, ao),
    in the scan piece's own frame."""

    def __init__(self, v, f, lum, ao):
        self.v, self.f, self.lum, self.ao = v, f, lum, ao


def _mesh_object(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def _apply_decimate(obj, **kw):
    mod = obj.modifiers.new("dec", "DECIMATE")
    for k, v in kw.items():
        setattr(mod, k, v)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev)
    old = obj.data
    obj.modifiers.clear()
    obj.data = me
    bpy.data.meshes.remove(old)


_LOWS = {}


MID_TRIS = 2400  # after the first collapse


def _keep_largest_island(bm):
    """Delete every connected piece but the largest (scans carry small floating fragments)."""
    bm.faces.index_update()
    seen = set()
    islands = []
    for f0 in bm.faces:
        if f0.index in seen:
            continue
        stack, isl = [f0], []
        seen.add(f0.index)
        while stack:
            f = stack.pop()
            isl.append(f)
            for e in f.edges:
                for g in e.link_faces:
                    if g.index not in seen:
                        seen.add(g.index)
                        stack.append(g)
        islands.append(isl)
    if len(islands) > 1:
        islands.sort(key=lambda isl: (-len(isl), isl[0].index))
        kill = [f for isl in islands[1:] for f in isl]
        bmesh.ops.delete(bm, geom=kill, context="FACES")


def _bm_bounds(bm):
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    zs = [v.co.z for v in bm.verts]
    return (min(xs), min(ys), min(zs)), (max(xs), max(ys), max(zs))


def _hull(points):
    """Convex hull of points as (verts, triangles)."""
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in points]
    res = bmesh.ops.convex_hull(bm, input=vs, use_existing_faces=False)
    kill = [g for g in res["geom_interior"] + res["geom_unused"] if isinstance(g, bmesh.types.BMVert)]
    if kill:
        bmesh.ops.delete(bm, geom=list(dict.fromkeys(kill)), context="VERTS")
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.verts.index_update()
    pts = [v.co.copy() for v in bm.verts]
    tris = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return pts, tris


def stylise(key, tris, planar_deg=12.0, smooth_iters=2, hull_mix=0.12):
    """Faceted low-poly version of a scan piece with about `tris` triangles."""
    ck = (key, tris, planar_deg, smooth_iters, hull_mix)
    if ck in _LOWS:
        return _LOWS[ck]
    sc = scan(key)
    bm = bmesh.new()
    vs = [bm.verts.new(tuple(p)) for p in sc.pos]
    bm.verts.ensure_lookup_table()
    for t in sc.tris:
        try:
            bm.faces.new((vs[t[0]], vs[t[1]], vs[t[2]]))
        except ValueError:
            pass  # duplicate face
    size = float(max(sc.dims))
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=size * 1e-4)
    # cut out non-manifold spots (edges with more than two faces, bow-tie vertices): the collapse
    # stalls on them; the holes they leave are capped below
    for _ in range(3):
        bad = set()
        for e in bm.edges:
            if not e.is_manifold and not e.is_boundary:
                bad.update(e.link_faces)
        for v in bm.verts:
            if not v.is_manifold and not v.is_boundary:
                bad.update(v.link_faces)
        if not bad:
            break
        bmesh.ops.delete(bm, geom=sorted(bad, key=lambda f: f.index), context="FACES")
        bm.faces.index_update()
    _keep_largest_island(bm)
    # cap the holes (scans are open underneath) so tilted boulders show no holes
    bnd = [e for e in bm.edges if e.is_boundary]
    if bnd:
        bmesh.ops.holes_fill(bm, edges=bnd, sides=0)
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])  # the caps and the scan wound outwards
    me = bpy.data.meshes.new("scan_tmp")
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new("scan_tmp", me)
    bpy.context.scene.collection.objects.link(obj)
    # 1. a first collapse evens out the scan's dense noise
    n0 = len(me.polygons)
    if n0 > MID_TRIS:
        _apply_decimate(obj, decimate_type="COLLAPSE", ratio=MID_TRIS / n0, use_collapse_triangulate=True)
    # 2. round it: smooth away cracks and small hollows, push part way towards the convex hull
    #    (the board's boulders are bulging, soft masses), then restore the scan's proportions
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    lo0, hi0 = _bm_bounds(bm)
    for _ in range(smooth_iters):
        bmesh.ops.smooth_vert(bm, verts=bm.verts[:], factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    if hull_mix > 0.0:
        hv, ht = _hull([v.co.copy() for v in bm.verts])
        hb = BVHTree.FromPolygons(hv, ht, all_triangles=True)
        for v in bm.verts:
            hit = hb.find_nearest(v.co)
            if hit[0] is not None:
                v.co = v.co.lerp(hit[0], hull_mix)
    lo1, hi1 = _bm_bounds(bm)
    for v in bm.verts:
        v.co = Vector(tuple(lo0[i] + (v.co[i] - lo1[i]) * (hi0[i] - lo0[i]) / max(1e-9, hi1[i] - lo1[i])
                            for i in range(3)))
    bm.to_mesh(obj.data)
    bm.free()
    # 3. collapse to the budget, then merge near-coplanar triangles into larger facets; repeat
    #    with a smaller goal until the result fits (collapse ratios are not exact)
    mid_mesh = obj.data.copy()
    goal = tris * 1.15 if planar_deg else tris
    for attempt in range(12):
        old = obj.data
        obj.data = mid_mesh.copy()
        bpy.data.meshes.remove(old)
        n1 = len(obj.data.polygons)
        _apply_decimate(obj, decimate_type="COLLAPSE", ratio=min(1.0, goal / n1), use_collapse_triangulate=True)
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.dissolve_degenerate(bm, dist=size * 1e-3, edges=bm.edges[:])
        if planar_deg:
            bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(planar_deg), verts=bm.verts[:], edges=bm.edges[:])
        bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
        loose = [v for v in bm.verts if not v.link_faces]
        if loose:
            bmesh.ops.delete(bm, geom=loose, context="VERTS")
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        if len(bm.faces) <= tris or attempt == 11:
            break
        goal *= 0.85 * tris / len(bm.faces) + 0.15
        bm.free()
    bpy.data.meshes.remove(mid_mesh)
    if len(bm.faces) > tris:
        # the collapse stalls on a few scans: decimate their convex hull instead
        print("note: %s at %d triangles uses its decimated convex hull" % (key, tris))
        hv, ht = _hull([x.co.copy() for x in bm.verts])
        bm.free()
        old = obj.data
        obj.data = bpy.data.meshes.new("hull_tmp")
        obj.data.from_pydata(hv, [], ht)
        bpy.data.meshes.remove(old)
        goal = tris
        for attempt in range(12):
            _apply_decimate(obj, decimate_type="COLLAPSE", ratio=min(1.0, goal / len(obj.data.polygons)),
                            use_collapse_triangulate=True)
            if len(obj.data.polygons) <= tris:
                break
            goal *= 0.9
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.verts.index_update()
    v = [x.co.copy() for x in bm.verts]
    f = [tuple(x.index for x in face.verts) for face in bm.faces]
    bm.free()
    # thin parts of the open wall scans collapse into double-sided sheets: drop both copies of a
    # triangle that appears twice, and the vertices nothing uses any more
    count = {}
    for t in f:
        k = tuple(sorted(t))
        count[k] = count.get(k, 0) + 1
    f = [t for t in f if count[tuple(sorted(t))] == 1]
    used = sorted({k for t in f for k in t})
    remap = {o: n for n, o in enumerate(used)}
    v = [v[o] for o in used]
    f = [(remap[a], remap[b], remap[c]) for a, b, c in f]
    data = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(data)
    # scan luminance and AO per low vertex (averaged over a small neighbourhood on the scan)
    lum, ao = [], []
    vn = _vertex_normals(v, f)
    r = size * 0.04
    offs = [Vector((0, 0, 0)), Vector((r, 0, 0)), Vector((-r, 0, 0)), Vector((0, r, 0)), Vector((0, -r, 0)),
            Vector((0, 0, r)), Vector((0, 0, -r))]
    for p, n in zip(v, vn):
        ls, as_ = 0.0, 0.0
        for o in offs:
            l1, a1 = sc.sample(p + o, n)
            ls += l1
            as_ += a1
        lum.append(ls / len(offs))
        ao.append(as_ / len(offs))
    med = sorted(lum)[len(lum) // 2] or 1.0
    lum = [x / med for x in lum]  # relative to the piece's own median: a modulation, not a hue
    low = Low(v, f, lum, ao)
    _LOWS[ck] = low
    return low


def _vertex_normals(v, f):
    vn = [Vector((0, 0, 0)) for _ in v]
    for a, b, c in f:
        n = (v[b] - v[a]).cross(v[c] - v[a])
        for k in (a, b, c):
            vn[k] += n
    return [n.normalized() if n.length > 1e-12 else UP.copy() for n in vn]


# ---------------------------------------------------------------------------
# Composition: boulders placed into a model
# ---------------------------------------------------------------------------


class Geo:
    """A model's triangles: per vertex position, _PART, boulder index, scan luminance and AO."""

    def __init__(self):
        self.v, self.part, self.bi, self.lum, self.sao = [], [], [], [], []
        self.f = []
        self.core = 0  # faces of the main boulders (the rest: foot stones), for the far fit

    def add(self, pts, faces, part, bi, lum, sao):
        base = len(self.v)
        self.v.extend(pts)
        self.part.extend([float(part)] * len(pts))
        self.bi.extend([bi] * len(pts))
        self.lum.extend(lum)
        self.sao.extend(sao)
        self.f.extend((a + base, b + base, c + base) for a, b, c in faces)

    def bounds(self, faces=None):
        fs = self.f if faces is None else faces
        pts = [self.v[k] for f in fs for k in f]
        return (Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
                Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))))

    def transform(self, fn):
        self.v = [fn(p) for p in self.v]


def orient_points(pts, up):
    """Turn a scan piece so that its axis `up` ('x', 'y' or 'z') points up."""
    if up == "y":
        return [Vector((p.x, -p.z, p.y)) for p in pts]
    if up == "x":
        return [Vector((-p.z, p.y, p.x)) for p in pts]
    return [p.copy() for p in pts]


def boulder_points(low, dims, up, yaw_deg, tilt_deg, tilt_dir):
    """The low-poly boulder turned up, scaled to the box `dims` (w, d, h), turned by yaw and
    tilted by `tilt_deg` towards the direction `tilt_dir` (radians); centred at the origin."""
    pts = orient_points(low.v, up)
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    c = (lo + hi) * 0.5
    s = Vector(tuple(dims[i] / max(1e-9, hi[i] - lo[i]) for i in range(3)))
    axis = Vector((-math.sin(tilt_dir), math.cos(tilt_dir), 0.0))
    m = Matrix.Rotation(math.radians(tilt_deg), 3, axis) @ Matrix.Rotation(math.radians(yaw_deg), 3, "Z")
    return [m @ Vector(((p.x - c.x) * s.x, (p.y - c.y) * s.y, (p.z - c.z) * s.z)) for p in pts]


def _ground_quad(z, s=400.0):
    return ([Vector((-s, -s, z)), Vector((s, -s, z)), Vector((s, s, z)), Vector((-s, s, z))], [(0, 1, 2), (0, 2, 3)])


def compose(spec, far, ground_z, sink):
    """Place the boulders of a spec. Each boulder: (piece, (w, d, h), (x, y), yaw, tilt, rest, up)
    with rest 'g' (stands on the ground, `sink` metres into it) or 'd' (dropped onto what lies
    below it, wedged in a little). Tilt leans the top towards the middle of the model."""
    pack = spec.get("pack", 1.0)
    items = [(b[0], b[1], (b[2][0] * pack, b[2][1] * pack)) + tuple(b[3:]) for b in spec["boulders"]]
    cx = sum(b[2][0] for b in items) / len(items)
    cy = sum(b[2][1] for b in items) / len(items)
    big = max(max(b[1]) for b in items)
    geo = Geo()
    placed_v, placed_f = _ground_quad(ground_z)
    for i, b in enumerate(items):
        piece, dims, (x, y), yaw, tilt, rest, up = b
        # smaller boulders get fewer triangles (the budget goes where the eye is)
        rel = max(dims) / big
        sm, hm = PIECE_STYLE.get(piece, spec.get("style", (2, 0.12)))
        if far:
            low = stylise(piece, max(8, int(round(spec["far_tris"] * rel ** 1.5))), 0.0, sm, hm)
        else:
            low = stylise(piece, max(30, int(round(spec["tris"] * rel * PIECE_TRIS.get(piece, 1.0)))), 12.0, sm, hm)
        d = Vector((cx - x, cy - y))
        if "lean_dir" in spec:  # cliffs lean back into the hill
            tdir = math.radians(spec["lean_dir"])
        else:
            tdir = math.atan2(d.y, d.x) if d.length > 0.3 else math.radians(yaw)
        pts = boulder_points(low, dims, up, yaw, tilt, tdir)
        if far:
            # the coarse hull lies inside the near one: grow it a little to keep the outline
            pts = [p * 1.04 for p in pts]
        zmin = min(p.z for p in pts)
        if rest == "g":
            off = Vector((x, y, ground_z - sink - zmin))
        else:
            top = max(p.z for p in placed_v) + 1.0
            start = Vector((x, y, top - zmin))
            bvh = BVHTree.FromPolygons(placed_v, placed_f, all_triangles=True)
            drop = 1e9
            for p in pts:
                q = p + start
                hit = bvh.ray_cast(q, Vector((0, 0, -1)), 200.0)
                if hit[0] is not None:
                    drop = min(drop, hit[3])
            drop = 0.0 if drop == 1e9 else drop
            off = start - Vector((0, 0, drop + dims[2] * spec.get("wedge", 0.18)))
        pts = [p + off for p in pts]
        geo.add(pts, low.f, i + 1, i, low.lum, low.ao)
        base = len(placed_v)
        placed_v = placed_v + pts
        placed_f = placed_f + [(a + base, b_ + base, c + base) for a, b_, c in low.f]
    geo.core = len(geo.f)
    return geo


SMALL_PIECES = ["namaqualand_boulders_01:0", "namaqualand_boulders_01:1", "rock_07:0", "rock_moss_set_02:0",
                "rock_moss_set_02:1", "rock_moss_set_02:6"]


def foot_stones(geo, count, seed, ground_z, arc=(0.0, TAU)):
    """Small stones round the foot of a pile (K4), over the directions `arc` (radians; cliffs:
    the front only); each carries the part of its nearest boulder."""
    if not count:
        return
    rng = random.Random(seed)
    lo, hi = geo.bounds()
    bvh = BVHTree.FromPolygons(geo.v, geo.f, all_triangles=True)
    mid = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, ground_z + 0.3))
    a0 = rng.uniform(0, TAU) if arc == (0.0, TAU) else arc[0]
    span = arc[1] - arc[0]
    nb = int(max(geo.part))
    centres = []
    for j in range(nb):
        ps = [p for p, pt in zip(geo.v, geo.part) if int(pt) == j + 1]
        centres.append(sum(ps, Vector((0, 0, 0))) / len(ps))
    for k in range(count):
        a = a0 + span * (k + (0.0 if span == TAU else 0.5) + rng.uniform(-0.3, 0.3)) / count
        d = Vector((math.cos(a), math.sin(a), 0.0))
        hit = bvh.ray_cast(mid + d * 40.0, -d, 80.0)
        if hit[0] is None:
            continue
        size = rng.uniform(0.45, 0.8) if k % 3 else rng.uniform(0.9, 1.4)
        piece = SMALL_PIECES[rng.randrange(len(SMALL_PIECES))]
        low = stylise(piece, 30, 0.0, 4, 0.3)
        dims = (size, size * rng.uniform(0.7, 0.9), size * rng.uniform(0.5, 0.7))
        pts = boulder_points(low, dims, "z", rng.uniform(0, 360), rng.uniform(0, 15), rng.uniform(0, TAU))
        c = hit[0] + d * (size * 0.4 + rng.uniform(0.0, 1.8))
        zmin = min(p.z for p in pts)
        pts = [p + Vector((c.x, c.y, ground_z - zmin - dims[2] * 0.25)) for p in pts]
        best = min(range(nb), key=lambda j: (centres[j].xy - c.xy).length)
        geo.add(pts, low.f, best + 1, 100 + k, low.lum, low.ao)


def fuse(geo, voxel, tris, seed, smooth_passes=3, planar=10.0):
    """Melt the main masses of a composed model into one closed mass (voxel remesh: no
    interpenetrating shells, the meeting lines become clefts), smooth it a little (weathered,
    rounded), decimate it to `tris` with large facets, and give every triangle the _PART of the
    mass it came from (vertices split along part borders, so a hidden part leaves clean edges).
    The scan luminance/AO of each new vertex is taken from the nearest original surface."""
    core = geo.f[:geo.core]
    used = sorted({k for f in core for k in f})
    remap = {o: i for i, o in enumerate(used)}
    src_v = [geo.v[o] for o in used]
    src_f = [(remap[a], remap[b], remap[c]) for a, b, c in core]
    src_bvh = BVHTree.FromPolygons(src_v, src_f, all_triangles=True)
    src_part = [geo.part[f[0]] for f in core]
    src_lum = [geo.lum[o] for o in used]
    src_sao = [geo.sao[o] for o in used]
    me = bpy.data.meshes.new("fuse_tmp")
    me.from_pydata([tuple(p) for p in src_v], [], src_f)
    obj = bpy.data.objects.new("fuse_tmp", me)
    bpy.context.scene.collection.objects.link(obj)
    mod = obj.modifiers.new("remesh", "REMESH")
    mod.mode = "VOXEL"
    mod.voxel_size = voxel
    mod.adaptivity = 0.0
    dg = bpy.context.evaluated_depsgraph_get()
    rem = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
    obj.modifiers.clear()
    obj.data = rem
    bpy.data.meshes.remove(me)
    bm = bmesh.new()
    bm.from_mesh(rem)
    _keep_largest_island(bm)
    for _ in range(smooth_passes):
        bmesh.ops.smooth_vert(bm, verts=bm.verts[:], factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(rem)
    bm.free()
    mid = rem.copy()
    goal = tris * 1.1
    for attempt in range(12):
        old = obj.data
        obj.data = mid.copy()
        bpy.data.meshes.remove(old)
        _apply_decimate(obj, decimate_type="COLLAPSE", ratio=min(1.0, goal / len(obj.data.polygons)),
                        use_collapse_triangulate=True)
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(planar), verts=bm.verts[:], edges=bm.edges[:])
        bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        if len(bm.faces) <= tris or attempt == 11:
            break
        goal *= 0.85 * tris / len(bm.faces) + 0.15
        bm.free()
    bpy.data.meshes.remove(mid)
    bm.verts.index_update()
    nv = [x.co.copy() for x in bm.verts]
    nf = [tuple(x.index for x in face.verts) for face in bm.faces]
    bm.free()
    data = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.meshes.remove(data)
    # part per triangle from the nearest original mass; luminance/AO per vertex likewise
    out = Geo()
    by_part = {}
    for f in nf:
        c = (nv[f[0]] + nv[f[1]] + nv[f[2]]) / 3.0
        hit = src_bvh.find_nearest(c)
        by_part.setdefault(int(src_part[hit[2]]) if hit[0] is not None else 1, []).append(f)
    for part in sorted(by_part):
        fs = by_part[part]
        ks = sorted({k for f in fs for k in f})
        loc = {k: i for i, k in enumerate(ks)}
        lum, sao = [], []
        for k in ks:
            hit = src_bvh.find_nearest(nv[k])
            a, b, c = src_f[hit[2]]
            lum.append((src_lum[a] + src_lum[b] + src_lum[c]) / 3.0)
            sao.append((src_sao[a] + src_sao[b] + src_sao[c]) / 3.0)
        out.add([nv[k].copy() for k in ks], [(loc[a], loc[b], loc[c]) for a, b, c in fs], part, part - 1, lum, sao)
    out.core = len(out.f)
    return out


# ---------------------------------------------------------------------------
# Colour grading (direction-free) and normals
# ---------------------------------------------------------------------------

TOP_WARM = hexc("#bfb6a6")  # lit tops: under the check light they read about #a89c86
SIDE_COOL = hexc("#a4a19c")  # sides: about #9a9690 where lit
SIDE_BLUE = hexc("#6e727e")  # steep faces lean blue-grey
SHADE = hexc("#4c4f5a")  # crevices, undersides, feet
CRACK = hexc("#2e3038")  # the deepest cracks between boulders
WET = hexc("#4d4a44")  # coast rocks at the water line
GRASS_DARK = hexc("#4f5a2c")  # moss and grass on rock: a dark olive skin, never lime
GRASS_LIGHT = hexc("#66733a")
FOAM = hexc("#f2f1ea")
WARM_LIT = hexc("#d8bc90")  # massif faces turned to the light (the sheet's lit beige)

AO_DIRS = []


def _ao_dirs(n=32):
    if not AO_DIRS:
        golden = math.pi * (3.0 - math.sqrt(5.0))
        for i in range(n):
            u = (i + 0.5) / n
            r = math.sqrt(u)
            a = i * golden
            AO_DIRS.append(Vector((math.cos(a) * r, math.sin(a) * r, math.sqrt(max(0.0, 1.0 - u)))))
    return AO_DIRS


def grade(geo, ground_z, ao_dist, grass=0.0, wet=None, seed=0, normal_face=1.0, tone=0.06, ledge=False, crev_w=0.9,
          pal=None, moss=False, crev_reach=1.0, streaks=0.0, light=None):
    """Per-corner normals and colours. `grass` 0..1.5 sets how much of the top carries the thin
    olive skin; `wet` is the water line height (coast rocks); `moss` uses moss_weight (up-facing
    AND concave or tucked under a neighbour) instead of grass_weight."""
    occ_v, occ_f = list(geo.v), list(geo.f)
    if ground_z is not None:
        gv, gf = _ground_quad(ground_z)
        base = len(occ_v)
        occ_v += gv
        occ_f += [(a + base, b + base, c + base) for a, b, c in gf]
    bvh = BVHTree.FromPolygons(occ_v, occ_f, all_triangles=True)
    # one BVH per boulder for the crevice term (distance to the other boulders)
    groups = {}
    for fi, f in enumerate(geo.f):
        groups.setdefault(geo.bi[f[0]], []).append(f)
    others = {}
    for b in groups:
        fs = [f for bb, ff in groups.items() if bb != b for f in ff]
        others[b] = BVHTree.FromPolygons(geo.v, fs, all_triangles=True) if fs else None
    nv = len(geo.v)
    vn = [Vector((0, 0, 0)) for _ in range(nv)]
    fns = []
    for a, b, c in geo.f:
        n = (geo.v[b] - geo.v[a]).cross(geo.v[c] - geo.v[a])
        fns.append(n.normalized() if n.length > 1e-12 else UP.copy())
        for k in (a, b, c):
            vn[k] += n
    vn = [n.normalized() if n.length > 1e-12 else UP.copy() for n in vn]
    dirs = _ao_dirs()
    ao = []
    for k in range(nv):
        rot = vn[k].to_track_quat("Z", "Y").to_matrix()
        o = geo.v[k] + vn[k] * 0.03
        occl = 0.0
        for d in dirs:
            hit = bvh.ray_cast(o, rot @ d, ao_dist)
            if hit[0] is not None:
                occl += 1.0 - 0.6 * (hit[3] / ao_dist)
        ao.append(1.0 - occl / len(dirs))
    crev = []
    for k in range(nv):
        t = others.get(geo.bi[k])
        c = 0.0
        if t is not None:
            hit = t.find_nearest(geo.v[k], crev_reach)
            if hit[0] is not None:
                c = 1.0 - smooth(0.05, crev_reach, hit[3])
        crev.append(c)
    curv = _concavity(geo, vn) if moss else None
    lo, hi = geo.bounds(geo.f[:geo.core] if geo.core else None)
    top_z = hi.z
    mw = [moss_weight(geo.v[k], vn[k], ao[k], curv[k], top_z, ground_z or 0.0, grass, seed)
          for k in range(nv)] if moss else None
    if moss:
        # moss per facet (crisp patches instead of smears across facets), then grown twice over
        # the neighbouring up-facing facets that lean towards moss too, so the patches read as
        # mats on the ledges and in the hollows, not specks
        mavg = [sum(mw[k] for k in f) / 3.0 for f in geo.f]
        gfs = [0.85 * smooth(0.15, 0.3, m) * smooth(0.55, 0.8, fn.z) for m, fn in zip(mavg, fns)]
        vfaces = [[] for _ in range(nv)]
        for fi, f in enumerate(geo.f):
            for k in f:
                vfaces[k].append(fi)
        for _ in range(2):
            grown = list(gfs)
            for fi, f in enumerate(geo.f):
                if mavg[fi] > 0.05 and fns[fi].z > 0.7:
                    m = max(gfs[fj] for k in f for fj in vfaces[k])
                    grown[fi] = max(gfs[fi], min(0.85, m) * smooth(0.7, 0.85, fns[fi].z))
            gfs = grown
    bz = {}
    for p, b in zip(geo.v, geo.bi):
        z0, z1 = bz.get(b, (1e9, -1e9))
        bz[b] = (min(z0, p.z), max(z1, p.z))
    bh = {b: max(0.0, z1 - max(z0, ground_z if ground_z is not None else z0)) for b, (z0, z1) in bz.items()}
    normals, colours = [], []
    for fi, (f, fn) in enumerate(zip(geo.f, fns)):
        bt = 1.0 + tone * (hash01(geo.bi[f[0]], seed, 5) * 2.0 - 1.0)  # each boulder a little different
        if streaks:  # painted granite: each facet a little lighter or darker
            bt *= 1.0 + streaks * (hash01(fi, seed, 7) * 2.0 - 1.0)
        if moss:
            gface = gfs[fi]
        for k in f:
            p = geo.v[k]
            n = (fn * normal_face + vn[k] * (1.0 - normal_face)).normalized()
            normals.append(n)
            up = fn.z * 0.7 + vn[k].z * 0.3
            top_c, side_c, blue_c = pal or (TOP_WARM, SIDE_COOL, SIDE_BLUE)
            col = lerp3(side_c, top_c, smooth(0.25, 0.85, up))
            col = lerp3(col, blue_c, 0.3 * (1.0 - smooth(-0.3, 0.45, up)))
            if light is not None:  # faces turned up, most of all towards the light: broad warm beige
                w = smooth(0.0, 0.55, fn.z) * (0.55 + 0.45 * smooth(-0.2, 0.5, fn.dot(light)))
                w = max(w, 0.8 * smooth(0.1, 0.6, fn.dot(light)))
                col = lerp3(col, WARM_LIT, 0.85 * w)
            if up < -0.1:
                col = lerp3(col, SHADE, 0.25 + 0.35 * smooth(-0.1, -0.7, up))
            # the scan's own light and dark, low-passed, as a gentle modulation
            m = geo.lum[k] * (0.55 + 0.45 * geo.sao[k])
            col = mul3(col, bt * max(0.82, min(1.12, 0.62 + 0.4 * m)))
            if streaks and geo.bi[k] < 100:  # and vertical streaks down the faces
                col = mul3(col, 1.0 + 1.5 * streaks * (vnoise(Vector((p.x, p.y, p.z * 0.15)), 0.9, seed + 9) * 2.0 - 1.0))
            dark = clamp01((1.0 - ao[k]) * 1.35 + crev[k] * (crev_w if geo.bi[k] < 100 else 0.3))
            col = lerp3(col, SHADE, smooth(0.08, 0.55, dark) * 0.85)
            col = lerp3(col, CRACK, smooth(0.55, 0.95, dark) * 0.85)
            if ground_z is not None:
                foot = min(0.9, 0.45 * bh[geo.bi[k]])
                col = mul3(col, lerp(0.7, 1.0, smooth(ground_z, ground_z + foot, p.z)))  # darker feet (L5)
            if wet is not None:
                w = 1.0 - smooth(wet - 0.1, wet + 0.8, p.z)
                col = lerp3(col, WET, 0.7 * w)
            if grass > 0.0 and geo.bi[k] < 100:
                if moss:  # the facet's moss, feathered a little into its neighbours at the corners
                    g = max(gface, 0.5 * smooth(0.25, 0.5, mw[k]) * smooth(0.55, 0.8, fn.z))
                else:
                    g = grass_weight(p, n, vn[k], ao[k], top_z, ground_z or 0.0, grass, seed, ledge)
                if g > 0.0:
                    gc = lerp3(GRASS_DARK, GRASS_LIGHT, vnoise(p, 0.8, seed + 5))
                    gc = mul3(gc, lerp(0.6, 1.0, ao[k]))
                    col = lerp3(col, gc, g)
            colours.append(col)
    geo.normals, geo.colours = normals, colours


def grass_weight(p, n, vn, ao, top_z, ground_z, amount, seed, ledge=False):
    """A thin dark-olive skin (K3), only on near-horizontal surface (vertex normal, so the edge
    does not follow the facets), mostly where it is cupped (clefts, saddles, ledges: moderate AO),
    a little on the open tops, broken into patches by two noises and at most 60 % mixed in, so a
    top shows rock with grass in its hollows and never a cap."""
    flat = smooth(0.8, 0.95, vn.z)
    h = clamp01((p.z - ground_z) / max(0.1, top_z - ground_z))
    high = smooth(0.12, 0.5, h) if ledge else smooth(0.4, 0.85, h)
    cupped = smooth(0.93, 0.68, ao) * smooth(0.15, 0.45, h)
    noise = vnoise(p, 0.7, seed) * 0.6 + vnoise(p, 2.3, seed + 1) * 0.4
    v = flat * (high * 0.35 + cupped * 1.0) * amount + (noise - 0.52) * 1.2
    return 0.6 * smooth(0.3, 0.75, v)


def _concavity(geo, vn, passes=2):
    """Per vertex how cupped the surface is around it: the offset of the neighbours' mean along
    the normal, over the mean edge length (> 0 concave, < 0 convex), averaged over the
    neighbours `passes` times so it describes hollows, not single facets."""
    nb = [set() for _ in geo.v]
    for a, b, c in geo.f:
        nb[a].update((b, c))
        nb[b].update((a, c))
        nb[c].update((a, b))
    cv = []
    for k, ns in enumerate(nb):
        if not ns:
            cv.append(0.0)
            continue
        p = geo.v[k]
        m = sum((geo.v[j] for j in ns), Vector((0, 0, 0))) / len(ns)
        el = sum((geo.v[j] - p).length for j in ns) / len(ns)
        cv.append((m - p).dot(vn[k]) / max(1e-6, el))
    for _ in range(passes):
        cv = [(cv[k] + sum(cv[j] for j in ns)) / (1 + len(ns)) for k, ns in enumerate(nb)]
    return cv


def moss_weight(p, vn, ao, cv, top_z, ground_z, amount, seed):
    """The massifs' moss (the owner's sheet): thin dark olive only where the surface faces up AND
    is cupped (a hollow in a top or a ledge, flatter than the convex shell round it, or a shoulder
    tucked under a taller neighbour: moderate AO), broken into patches by two noises; grade()
    applies it per facet (at most 85 %), so most of each top stays rock."""
    flat = smooth(0.7, 0.92, vn.z)
    h = clamp01((p.z - ground_z) / max(0.1, top_z - ground_z))
    cupped = max(smooth(-0.12, -0.02, cv), smooth(0.95, 0.8, ao))
    noise = vnoise(p, 0.6, seed) * 0.6 + vnoise(p, 2.1, seed + 1) * 0.4
    v = flat * cupped * smooth(0.25, 0.45, h) * amount + (noise - 0.5) * 1.6
    return 0.75 * smooth(0.35, 0.75, v)


# ---------------------------------------------------------------------------
# Foam ring (coast rocks)
# ---------------------------------------------------------------------------


class Flat:
    """A flat mesh with fixed normals and colour (the foam)."""

    def __init__(self):
        self.v, self.f, self.part = [], [], []
        self.normals, self.colours = [], []

    def vert(self, p, part):
        self.v.append(Vector(p))
        self.part.append(float(part))
        return len(self.v) - 1

    def tri(self, a, b, c):
        n = (self.v[b] - self.v[a]).cross(self.v[c] - self.v[a])
        if n.z < 0.0:
            b, c = c, b
        self.f.append((a, b, c))
        self.normals.extend([UP.copy()] * 3)
        self.colours.extend([FOAM] * 3)

    def transform(self, fn):
        self.v = [fn(p) for p in self.v]


def foam_ring(foam, bvh, centre, rng, part, n=28, far=False):
    """A flat foam ring at local height 0 hugging the rock outline there, with broken arcs
    further out (K5, S2)."""
    o0 = Vector((centre.x, centre.y, 0.0))
    rad = []
    for k in range(n):
        a = TAU * k / n
        d = Vector((math.cos(a), math.sin(a), 0.0))
        hit = bvh.ray_cast(o0 + d * 30.0, -d, 60.0)
        rad.append((hit[0] - o0).length if hit[0] is not None else 1.0)
    inner, outer = [], []
    for k in range(n):
        a = TAU * k / n
        d = Vector((math.cos(a), math.sin(a), 0.0))
        w = rng.uniform(0.3, 0.75) if not far else 0.55
        inner.append(foam.vert(o0 + d * max(0.1, rad[k] - 0.2), part))
        outer.append(foam.vert(o0 + d * (rad[k] + w), part))
    for k in range(n):
        k2 = (k + 1) % n
        foam.tri(inner[k], outer[k], outer[k2])
        foam.tri(inner[k], outer[k2], inner[k2])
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
            r0 = (foam.v[outer[kk]] - o0).length + gap
            t = 1.0 - abs(2.0 * j / span - 1.0)
            ww = wid * (0.3 + 0.7 * t)
            pi = foam.vert(o0 + d * r0, part)
            po = foam.vert(o0 + d * (r0 + ww), part)
            if prev:
                foam.tri(prev[0], prev[1], po)
                foam.tri(prev[0], po, pi)
            prev = (pi, po)
        k = (k + span + rng.randint(3, 6)) % n


# ---------------------------------------------------------------------------
# Kinds
# ---------------------------------------------------------------------------

N3, N4, N6 = "namaqualand_boulder_03:0", "namaqualand_boulder_04:0", "namaqualand_boulder_06:0"
M1 = ["rock_moss_set_01:%d" % i for i in range(6)]
M2 = ["rock_moss_set_02:%d" % i for i in range(7)]
S1, S2, S7 = "namaqualand_boulders_01:0", "namaqualand_boulders_01:1", "rock_07:0"

# boulders: (piece, (w, d, h) box, (x, y), yaw deg, tilt deg, rest 'g'/'d', scan axis that points up)
# Rock piles: low and wide (about 2.5 : 1), highest in the middle and stepping down to the sides,
# rounded boulders of different sizes leaning in (K1, board crops rock_formation_*).
TORS = {
    "rock_tor_a": dict(seed=8111, grass=0.8, stones=12, tris=130, far_tris=44, pack=0.86, boulders=[
        (N6, (5.4, 5.0, 9.4), (0.0, 0.5), 20, 6, "g", "y"),
        (M1[4], (4.6, 4.0, 6.6), (-3.6, 0.3), 70, 10, "g", "y"),
        (N4, (6.0, 5.2, 5.6), (4.0, 0.2), 30, 8, "g", "z"),
        (M1[3], (4.6, 4.0, 4.0), (-7.4, -0.2), 110, 12, "g", "z"),
        (M1[5], (4.4, 3.6, 3.4), (8.2, 0.3), 200, 12, "g", "z"),
        (N3, (5.0, 3.8, 2.8), (-2.2, -2.9), 10, 10, "g", "z"),
        (M2[5], (4.0, 3.2, 2.8), (2.6, -3.0), 140, 10, "g", "z"),
        (M1[0], (5.2, 4.2, 4.8), (1.2, 3.4), 250, 8, "g", "z"),
        (M2[3], (3.0, 2.6, 2.2), (-5.6, -2.6), 30, 12, "g", "z"),
        (M2[1], (2.8, 2.4, 1.8), (6.2, -2.6), 80, 12, "g", "z"),
        (M2[2], (3.8, 3.2, 3.6), (-1.6, 3.6), 60, 8, "g", "z"),
        (M2[4], (3.0, 2.6, 2.0), (0.2, -3.6), 170, 10, "g", "z"),
        (M1[2], (3.6, 3.2, 3.0), (-9.6, 1.6), 220, 12, "g", "z"),
        (M2[0], (3.0, 2.6, 2.4), (9.8, -1.4), 300, 12, "g", "z"),
    ]),
    "rock_tor_b": dict(seed=8222, grass=0.55, stones=11, tris=150, far_tris=48, pack=0.88, boulders=[
        (M1[5], (4.8, 4.0, 7.0), (0.0, 0.4), 15, 5, "g", "y"),
        (N4, (5.2, 4.6, 5.0), (3.9, -0.2), 160, 9, "g", "z"),
        (M1[3], (4.8, 4.2, 4.6), (-3.9, 0.3), 300, 9, "g", "z"),
        (M2[3], (3.6, 3.2, 2.8), (-7.0, -0.4), 80, 12, "g", "z"),
        (M2[5], (3.4, 3.0, 2.6), (7.0, -0.5), 20, 12, "g", "z"),
        (N3, (4.2, 3.6, 2.4), (-0.6, -2.8), 200, 10, "g", "z"),
        (M1[2], (4.2, 3.8, 3.6), (-1.6, 2.9), 130, 8, "g", "z"),
        (M2[1], (2.6, 2.2, 1.7), (3.6, -3.0), 300, 10, "g", "z"),
        (M2[4], (3.8, 3.2, 3.2), (2.4, 3.0), 240, 8, "g", "z"),
    ]),
    # the overgrown outcrop (rock_formation_overgrown): three large rounded masses leaning
    # together into one wide hump, grass in the saddles between them and over their shoulders
    "rock_tor_c": dict(seed=8333, grass=1.4, stones=9, tris=260, far_tris=60, pack=0.92, boulders=[
        (N4, (7.6, 6.4, 6.4), (0.4, 0.6), 80, 5, "g", "z"),
        (N3, (7.0, 5.6, 5.4), (-3.9, -0.2), 290, 9, "g", "z"),
        (M1[0], (6.4, 5.2, 5.2), (4.0, 0.4), 200, 9, "g", "z"),
        (M1[3], (4.4, 3.8, 3.6), (1.2, 3.6), 20, 8, "g", "z"),
        (M2[2], (3.3, 2.8, 2.3), (2.0, -3.1), 100, 10, "g", "z"),
        (M2[5], (3.0, 2.5, 2.3), (-2.0, -3.1), 330, 10, "g", "z"),
        (M2[3], (2.7, 2.3, 2.3), (-7.2, 1.0), 40, 12, "g", "z"),
    ]),
}

COAST_SINK = 2.0  # bottoms reach this far below the water line (local 0)
COASTS = {
    "rock_coast_a": dict(seed=8444, tris=250, far_tris=36, groups=[[0, 1, 2, 3], [4]], boulders=[
        (N4, (4.8, 4.2, 6.4), (0.0, 0.0), 40, 6, "g", "z"),
        (M1[3], (3.4, 3.0, 5.0), (2.9, 0.9), 210, 12, "g", "z"),
        (N3, (3.4, 2.9, 4.4), (-2.5, 1.1), 120, 12, "g", "z"),
        (M2[5], (2.6, 2.3, 3.6), (1.1, -2.1), 300, 10, "g", "z"),
        (N6, (2.6, 2.4, 3.4), (-5.0, -3.2), 70, 8, "g", "z"),
    ]),
    "rock_coast_b": dict(seed=8555, tris=300, far_tris=52, groups=[[0, 1], [2]], boulders=[
        (M1[3], (4.0, 3.6, 5.8), (0.0, 0.0), 150, 8, "g", "z"),
        (M2[3], (2.7, 2.4, 4.2), (2.4, -1.0), 30, 12, "g", "z"),
        (M2[0], (2.1, 1.9, 3.3), (-3.2, 2.0), 260, 8, "g", "z"),
    ]),
}

# boulders and stones: a single scan (a boulder with one small companion stone)
BOULDERS = {
    "boulder_a": dict(seed=9001, grass=0.35, tris=225, far_tris=28, boulders=[
        (M1[3], (3.3, 2.8, 2.4), (0.0, 0.0), 35, 4, "g", "z"),
        (S1, (0.9, 0.8, 0.6), (1.8, -1.0), 0, 6, "g", "z")]),
    "boulder_b": dict(seed=9002, grass=0.0, tris=225, far_tris=28, boulders=[
        (N6, (3.1, 2.2, 2.0), (0.0, 0.0), 75, 4, "g", "z"),
        (S7, (0.8, 0.7, 0.6), (-1.8, 0.9), 40, 6, "g", "z")]),
}
STONES = {
    "stone_a": dict(seed=9101, tris=70, far_tris=14, sink=0.12, boulders=[(S1, (1.0, 0.85, 0.72), (0.0, 0.0), 20, 0, "g", "z")]),
    "stone_b": dict(seed=9202, tris=70, far_tris=14, sink=0.08, boulders=[(S2, (1.24, 0.76, 0.56), (0.0, 0.0), 60, 0, "g", "z")]),
    "stone_c": dict(seed=9303, tris=70, far_tris=14, sink=0.06, boulders=[(S7, (0.64, 0.56, 0.5), (0.0, 0.0), 10, 0, "g", "z")]),
}

# Cliff kit pieces: the 3D rock masses of a steep face (the board's massif outcrops). Local
# frame: the face looks along -Y (Blender; glTF/three.js +Z), the hill lies behind (+Y), the
# base reaches CLIFF_SINK below local 0. Lower masses stand on the ground, the next tiers are
# dropped onto them a little further back, so the face steps back like a weathered granite
# wall; the tops and ledges carry the thin grass skin. Wall scans (namaqualand_cliff_01, its
# open back capped and hidden in the hill) and the large boulder scans make up the masses.
CL1 = "namaqualand_cliff_01:0"
# The wall scan is a facade of many small rounded blocks: smoothed harder and given fewer
# triangles, they fuse into one stepped mass with ledges (as the board's massif reads).
PIECE_STYLE = {CL1: (10, 0.3)}  # piece -> (smoothing passes, push towards the hull)
PIECE_TRIS = {CL1: 0.7}
CLIFF_SINK = 1.0
CLIFFS = {
    # about 12 m wide, 9 m high, 5 m deep: one big dome with a lower shoulder in front
    "cliff_a": dict(fuse=1100, far_fuse=280, seed=7101, grass=1.1, stones=6, tris=440, far_tris=150, lean_dir=90, crev=0.4, style=(8, 0.3),
                    boulders=[
        (N4, (12.0, 5.6, 9.6), (0.0, 0.4), 20, 2, "g", "z"),
        (CL1, (7.0, 4.0, 5.4), (-3.4, -0.9), -6, 2, "g", "z"),
        (M2[3], (3.2, 2.8, 2.4), (4.6, -2.2), 75, 8, "g", "z"),
    ]),
    # about 10 m wide, 6 m high, 5 m deep: the low wall, a long mass and a shoulder
    "cliff_b": dict(fuse=1000, far_fuse=280, seed=7202, grass=1.2, stones=5, tris=440, far_tris=150, lean_dir=90, crev=0.4, style=(8, 0.3),
                    boulders=[
        (N3, (10.4, 5.0, 7.0), (0.0, 0.2), 10, 2, "g", "z"),
        (M1[5], (5.0, 3.8, 4.4), (3.6, -0.7), 150, 3, "g", "z"),
        (M2[0], (2.8, 2.4, 1.9), (-4.4, -2.0), 200, 8, "g", "z"),
    ]),
    # about 14 m wide, 11 to 12 m high, 6 m deep: the tall wall, a dome in front, a step back
    "cliff_c": dict(fuse=1400, far_fuse=280, seed=7303, grass=1.0, stones=7, tris=480, far_tris=130, lean_dir=90, crev=0.4, style=(8, 0.3),
                    boulders=[
        (CL1, (14.0, 6.4, 10.6), (0.0, 0.4), 8, 2, "g", "z"),
        (N4, (8.0, 6.0, 7.0), (-3.6, -0.7), 60, 2, "g", "z"),
        (N3, (8.0, 5.0, 3.6), (2.6, 2.6), 110, 2, "d", "z"),
        (M2[3], (3.4, 3.0, 2.6), (5.8, -2.4), 90, 8, "g", "z"),
    ]),
    # outer corner: faces towards -Y and +X, the hill in the -X/+Y quadrant; about 13 x 13 m
    "cliff_corner_a": dict(fuse=1400, far_fuse=280, seed=7404, grass=1.1, stones=6, tris=440, far_tris=120, crev=0.4, style=(8, 0.3),
                           boulders=[
        (N4, (10.0, 9.6, 9.4), (0.0, 0.0), 45, 2, "g", "z"),
        (N3, (7.6, 4.8, 6.6), (-5.8, 1.0), -5, 2, "g", "z"),
        (M1[0], (5.0, 7.6, 6.6), (1.4, 6.0), 90, 2, "g", "z"),
        (M2[3], (3.0, 2.6, 2.2), (3.6, -3.4), 60, 8, "g", "z"),
    ]),
    # big fused masses (the board's massif outcrops): 16 to 24 m wide, one mass after the voxel
    # union, deep vertical clefts where the masses meet, stepped shoulders, a rounded top
    "cliff_big_a": dict(fuse=2500, far_fuse=330, voxel=0.35, seed=7606, grass=1.3, stones=8, tris=520, far_tris=150,
                        lean_dir=90, crev=0.9, style=(10, 0.35), sink=1.5, boulders=[
        (N4, (12.0, 8.0, 13.0), (0.0, 0.8), 20, 2, "g", "z"),
        (CL1, (13.0, 6.0, 9.6), (-6.4, 0.0), -6, 2, "g", "z"),
        (N3, (10.0, 7.0, 10.6), (6.8, 0.6), 200, 3, "g", "z"),
        (M1[0], (8.4, 6.0, 6.4), (-10.4, -0.4), 120, 3, "g", "z"),
        (M1[5], (7.0, 5.0, 5.6), (10.6, -1.0), 60, 3, "g", "z"),
        (M1[0], (11.0, 6.4, 3.4), (-1.0, 4.4), 15, 0, "d", "z"),
    ]),
    "cliff_big_b": dict(fuse=2400, far_fuse=330, voxel=0.35, seed=7707, grass=1.3, stones=7, tris=520, far_tris=150,
                        lean_dir=90, crev=0.9, style=(10, 0.35), sink=1.5, boulders=[
        (N3, (11.0, 7.6, 10.4), (-3.2, 0.6), 30, 2, "g", "z"),
        (N4, (9.4, 7.2, 9.0), (4.4, 0.6), 140, 2, "g", "z"),
        (CL1, (10.0, 5.0, 6.4), (0.4, -1.2), 5, 2, "g", "z"),
        (M2[5], (6.4, 5.0, 4.6), (8.8, -0.8), 250, 3, "g", "z"),
        (M1[0], (7.4, 5.4, 4.6), (-8.6, -0.6), 80, 3, "g", "z"),
    ]),
    # crown for the top edge of a face: a low row of rounded masses with grass, about 12 x 5 x 2.5 m
    "cliff_top_a": dict(fuse=1000, far_fuse=280, seed=7505, grass=1.4, stones=0, tris=520, far_tris=96, lean_dir=90, crev=0.4, style=(6, 0.25),
                        boulders=[
        (N3, (6.4, 4.6, 3.4), (-2.4, 0.0), 20, 3, "g", "z"),
        (M2[5], (4.8, 4.0, 3.2), (2.4, 0.3), 120, 4, "g", "z"),
        (M1[3], (4.0, 3.6, 3.4), (5.6, -0.2), 220, 4, "g", "z"),
        (M2[4], (3.4, 2.8, 2.2), (-6.2, 0.5), 300, 5, "g", "z"),
    ]),
}


# Massifs (the owner's sheet art/reference-sheets/rock_massif_2.jpeg, rock_massif.jpeg as a
# second opinion): tall granite masses of very different heights and widths pressed together,
# some leaning, deep dark vertical clefts where they meet, every edge strongly rounded, domed
# tops with stepped shoulders, a skirt of big rounded scan boulders piled at the foot. One kit
# model per massif. Each mass starts as a dense closed shell: a superellipsoid (a squarish
# rounded footprint, near-vertical sides, a domed top) with a stepped shoulder, displaced by
# low-frequency noise stretched vertically, pressed flat against random planes (large
# chiselled facets) and cut by vertical grooves, then tapered and leaned. The masses overlap at
# the back and inside, and stand 0.5 to 0.7 m apart along the front: a voxel union melts them
# into one shell (the meeting lines stay as creases, darkened by the crevice term of grade())
# while the front gaps stay open as deep clefts; the union is collapsed and planar-dissolved
# into large facets like the board's stylised rocks.
# masses: (w, d, h, (x, y), yaw deg, lean x deg, lean y deg, taper, side exponent, top exponent)
#   side exponent: the footprint's squareness (0.5 squarish .. 1.0 elliptic)
#   top exponent: the dome (0.3 a broad shoulder with a rounded rim .. 0.8 a high round dome)
#   the union of all masses (voxel size `voxel`) is decimated to mass_tris / far_mass_tris
# loose (foot boulders, scans of the rock piles and coast rocks): (piece, (w, d, h), (x, y),
#   yaw deg, tilt deg, sink as a fraction of h, target): each slides from (x, y) towards its
#   target (-1 the massif, else the index of an earlier boulder) until it presses into the
#   massif or a boulder, so they pile against the foot
MASSIF_SINK = 1.5
# The light in the massif's own frame once a level has turned its front away from the sun
# (LEVEL_YAW): from behind (+Y) and 24 degrees up. Faces turned to it get a warm albedo.
MASSIF_LIGHT = Vector((0.0, 0.916, 0.401))
MASSIF_PALETTE = (hexc("#c4b59c"), hexc("#a5a29c"), hexc("#73767f"))  # lit tops, sides, steep shade
MASSIFS = {
    # the sheet's middle massif: about 26 x 13 m, 11.6 m high: the tallest broad mass and two
    # lower ones at the back, melted together; in front of them four slabs side by side with
    # deep clefts between them (a slab leaning out on the left, a broad lower one, two stepping
    # down to the right), a low shoulder at the right end; a boulder pile at the left foot
    "massif_a": dict(seed=6101, grass=1.8, voxel=0.15, mass_tris=950, far_mass_tris=330, boulder_tris=85, masses=[
        (11.0, 7.4, 11.4, (2.0, 1.6), 2, 0.0, 1.5, 0.84, 0.32, 0.25),
        (6.0, 6.0, 9.0, (-5.0, 2.6), 0, -2.0, 1.5, 0.86, 0.32, 0.27),
        (5.6, 5.4, 8.6, (8.0, 1.6), 0, 2.0, 1.0, 0.86, 0.32, 0.27),
        (5.2, 6.0, 9.2, (-9.2, 0.0), 0, -5.0, 0.0, 0.82, 0.3, 0.33),
        (7.2, 5.6, 8.2, (-2.65, -1.4), 0, 0.0, -0.5, 0.88, 0.28, 0.20),
        (5.0, 5.4, 7.2, (3.8, -1.6), 0, 0.0, -1.0, 0.88, 0.28, 0.21),
        (4.6, 5.4, 8.0, (8.95, -0.8), 0, 3.0, 0.0, 0.86, 0.3, 0.27),
        (4.0, 5.0, 5.4, (12.4, 0.4), 16, 6.0, 0.0, 0.84, 0.4, 0.31),
    ], loose=[
        (N4, (4.6, 4.0, 3.4), (-7.8, -5.8), 30, 8, 0.25, -1),
        (M1[3], (3.0, 2.6, 2.4), (-4.8, -6.6), 120, 12, 0.3, 0),
        (M2[5], (2.2, 1.9, 1.7), (-10.8, -4.8), 250, 12, 0.3, 0),
        (M2[3], (1.6, 1.4, 1.2), (-7.0, -8.8), 40, 10, 0.3, 0),
        (N3, (3.4, 3.0, 2.6), (11.0, -5.0), 80, 8, 0.3, -1),
        (M2[2], (2.2, 1.9, 1.6), (8.4, -6.0), 200, 12, 0.3, 4),
    ]),
    # the sheet's left massif: about 22 x 11 m, 10 m high: two masses at the back melted
    # together; in front a slab leaning out on the left, a broad mass in the middle and a tall
    # slab on the right, deep clefts between them, low shoulders at both ends; one big boulder
    # with a small pile at the front, two more at the right foot
    "massif_b": dict(seed=6202, grass=1.8, voxel=0.15, mass_tris=600, far_mass_tris=290, boulder_tris=85, masses=[
        (7.0, 6.0, 9.6, (2.4, 2.4), 0, 1.0, 1.5, 0.86, 0.32, 0.27),
        (7.0, 5.0, 8.2, (-3.4, 3.0), 0, 0.0, 1.5, 0.86, 0.32, 0.25),
        (5.4, 6.0, 9.2, (-6.6, 0.0), 0, -5.0, 0.0, 0.82, 0.3, 0.33),
        (8.4, 6.4, 8.4, (0.65, -1.0), 0, 0.0, -0.5, 0.88, 0.28, 0.20),
        (4.8, 5.6, 9.8, (7.6, 0.4), 0, 2.0, 0.5, 0.84, 0.3, 0.27),
        (3.6, 4.2, 5.0, (-9.0, -1.2), -20, -4.0, 0.0, 0.82, 0.5, 0.31),
        (4.0, 4.4, 4.6, (11.6, -1.2), -24, 4.0, 0.0, 0.82, 0.5, 0.29),
    ], loose=[
        (N4, (5.0, 4.2, 3.4), (-4.6, -7.0), 40, 6, 0.25, -1),
        (M2[3], (1.8, 1.6, 1.4), (-6.0, -8.6), 0, 10, 0.3, 0),
        (M2[5], (2.6, 2.2, 2.0), (-7.6, -6.6), 300, 10, 0.3, 0),
        (N6, (3.0, 2.6, 2.4), (8.0, -5.6), 100, 8, 0.3, -1),
        (M1[3], (2.2, 1.9, 1.6), (10.8, -4.6), 250, 10, 0.3, 3),
    ]),
    # the sheet's right massif: about 13 x 11 m, 8 m high: one broad rounded mass with a lower
    # one melted on behind it, a shoulder on the right and a low mass at the left front; a big
    # boulder with a pile at the front, one at the right foot, one at the back
    "massif_small": dict(seed=6303, grass=1.8, voxel=0.15, mass_tris=340, far_mass_tris=190, boulder_tris=80, masses=[
        (9.6, 7.2, 7.9, (-0.6, -0.6), 14, 0.0, 0.0, 0.8, 0.5, 0.33),
        (7.0, 4.4, 6.2, (-0.2, 2.6), -10, 0.0, 2.0, 0.84, 0.5, 0.27),
        (4.4, 5.0, 6.2, (4.6, 0.6), -16, 3.0, 0.0, 0.8, 0.45, 0.29),
        (4.4, 4.0, 3.6, (-4.2, -3.2), 30, -2.0, -2.0, 0.8, 0.5, 0.29),
    ], loose=[
        (N3, (3.6, 3.2, 2.8), (-1.0, -6.5), 60, 8, 0.25, -1),
        (M2[5], (2.2, 2.0, 1.6), (-3.8, -6.2), 200, 10, 0.3, 0),
        (M2[2], (1.6, 1.4, 1.2), (1.2, -7.0), 20, 10, 0.3, 0),
        (M1[3], (2.6, 2.2, 2.0), (4.8, -5.0), 250, 8, 0.3, -1),
        (N6, (2.4, 2.0, 1.8), (-5.0, 3.6), 120, 8, 0.35, -1),
    ]),
}


def _spow(x, e):
    return math.copysign(abs(x) ** e, x)


def mass_shell(m, seed):
    """One granite mass as a dense closed shell: (verts, triangles), z from -MASSIF_SINK to its
    domed top. build_massif melts the shells together and decimates the union."""
    w, d, h, (x0, y0), yaw, lean_x, lean_y, taper, e_side, e_top = m
    rng = random.Random(seed)
    sn = rng.randrange(1 << 20)
    a, b, c = w / 2.0, d / 2.0, h + MASSIF_SINK
    size = min(w, d)
    J, K = 56, 26
    bm = bmesh.new()
    rings = []
    for k in range(K):
        phi = 0.5 * math.pi * k / K
        rh, z = _spow(math.cos(phi), e_top), c * _spow(math.sin(phi), e_top)
        rings.append([bm.verts.new((a * rh * _spow(math.cos(TAU * j / J), e_side),
                                    b * rh * _spow(math.sin(TAU * j / J), e_side), z)) for j in range(J)])
    pole = bm.verts.new((0.0, 0.0, c))
    bottom = bm.verts.new((0.0, 0.0, 0.0))
    for r0, r1 in zip(rings, rings[1:]):
        for j in range(J):
            bm.faces.new((r0[j], r0[(j + 1) % J], r1[(j + 1) % J], r1[j]))
    for j in range(J):
        bm.faces.new((rings[-1][j], rings[-1][(j + 1) % J], pole))
        bm.faces.new((rings[0][(j + 1) % J], rings[0][j], bottom))
    # a stepped shoulder: one side of the top lowered into a ledge below the crown
    if h > 5.0 and rng.random() < 0.75:
        sa = rng.uniform(0.0, TAU)
        sd = Vector((math.cos(sa) * a, math.sin(sa) * b, 0.0))
        reach = sd.length
        sd.normalize()
        t0 = rng.uniform(0.05, 0.35) * reach
        drop = rng.uniform(0.08, 0.14) * c
        for v in bm.verts:
            k = smooth(t0 - 0.2 * size, t0 + 0.2 * size, v.co.dot(sd)) * smooth(0.5, 0.75, v.co.z / c)
            v.co.z -= drop * k
    bm.normal_update()
    # 1. low-frequency noise along the normal, stretched vertically (tall bulges and hollows)
    disp = []
    for v in bm.verts:
        p = v.co
        if v is bottom:
            disp.append(Vector((0, 0, 0)))
            continue
        n = v.normal.copy()
        if p.z < 1e-6:
            n.z = 0.0
        n = n.normalized() if n.length > 1e-9 else Vector((p.x, p.y, 0.0)).normalized()
        q = Vector((p.x, p.y, p.z * 0.4))
        dd = 0.09 * size * (vnoise(q, 1.0 / (0.6 * size), sn) * 2.0 - 1.0)
        dd += 0.012 * size * (vnoise(q, 1.0 / (0.25 * size), sn + 1) * 2.0 - 1.0)
        disp.append(n * dd)
    for v, dv in zip(bm.verts, disp):
        v.co += dv
    # 2. planar cuts (the board's chiselled granite): the shell is pressed flat against a set
    #    of random planes, steep ones round the sides, tilted ones over the shoulders, a few
    #    near-level ones on the top; each shaves a few per cent off, so large planar facets meet
    #    in soft edges where the round shell shows between them
    planes = []
    ns = 8 + rng.randrange(3)
    a0 = rng.uniform(0.0, TAU)
    for i in range(ns):
        planes.append((a0 + TAU * (i + rng.uniform(-0.3, 0.3)) / ns, rng.uniform(-6.0, 12.0), rng.uniform(0.04, 0.12)))
    nsh = 4 + rng.randrange(3)
    for i in range(nsh):
        planes.append((a0 + TAU * (i + 0.5 + rng.uniform(-0.3, 0.3)) / nsh, rng.uniform(32.0, 58.0), rng.uniform(0.05, 0.12)))
    for i in range(2):
        planes.append((rng.uniform(0.0, TAU), rng.uniform(68.0, 84.0), rng.uniform(0.02, 0.05)))
    pts = [v.co for v in bm.verts if v is not bottom]
    for az, el, shave in planes:
        ce, se = math.cos(math.radians(el)), math.sin(math.radians(el))
        n = Vector((math.cos(az) * ce, math.sin(az) * ce, se))
        hmax = max(q.dot(n) for q in pts)
        dpl = hmax - shave * size
        for v in bm.verts:
            e = v.co.dot(n) - dpl
            if e > 0.0 and v is not bottom and v.co.z > 1e-6:
                v.co -= n * e
    bm.normal_update()
    # 3. vertical grooves cut into the sides below the dome
    disp = []
    for v in bm.verts:
        p = v.co
        n = v.normal
        side = (1.0 - abs(n.z)) * (1.0 - smooth(0.7, 0.92, p.z / c)) if v is not bottom and p.z > 1e-6 else 0.0
        if side > 0.0:
            arc = math.atan2(p.y / b, p.x / a) * 0.5 * (a + b)
            g = vnoise(Vector((arc, 0.0, p.z * 0.04)), 1.0 / 3.2, sn + 2)
            hn = Vector((n.x, n.y, 0.0)).normalized()
            disp.append(-hn * 0.1 * size * smooth(0.6, 0.78, g) * side)
        else:
            disp.append(Vector((0, 0, 0)))
    for v, dv in zip(bm.verts, disp):
        v.co += dv
    # taper and lean (world directions), turn and place; z = 0 is the ground
    rot = Matrix.Rotation(math.radians(yaw), 3, "Z")
    tl = Vector((math.tan(math.radians(lean_x)), math.tan(math.radians(lean_y)), 0.0))
    for v in bm.verts:
        z = v.co.z - MASSIF_SINK
        t = lerp(1.0, taper, clamp01(z / h))
        p = rot @ Vector((v.co.x * t, v.co.y * t, 0.0)) + tl * max(0.0, z)
        v.co = Vector((p.x + x0, p.y + y0, z))
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.verts.index_update()
    v = [x.co.copy() for x in bm.verts]
    f = [tuple(x.index for x in face.verts) for face in bm.faces]
    bm.free()
    return v, f


def _inside_depth(bvh, pts):
    """The deepest any of `pts` lies inside the closed surface in `bvh` (0 if all are outside)."""
    depth = 0.0
    for q in pts:
        hit = bvh.ray_cast(q, UP, 100.0)  # inside a closed surface the first face above faces up
        if hit[0] is not None and hit[1].dot(UP) > 0.0:
            depth = max(depth, bvh.find_nearest(q)[3])
    return depth


def build_massif(spec, far):
    """The masses melted into one shell (one _PART per mass), then the foot boulders (scans,
    their own parts) piled against it."""
    src = Geo()
    for i, m in enumerate(spec["masses"]):
        v, f = mass_shell(m, spec["seed"] * 31 + i)
        src.add(v, f, i + 1, i, [1.0] * len(v), [1.0] * len(v))
    src.core = len(src.f)
    # the union keeps the open front clefts (wider than two voxels) and melts the overlapping
    # back and inner halves into one mass; the meeting lines stay as creases
    tris = spec["far_mass_tris"] if far else spec["mass_tris"]
    geo = fuse(src, spec["voxel"], tris, spec["seed"], smooth_passes=1, planar=0.0 if far else 12.0)
    if len(geo.f) > tris:
        raise RuntimeError("%s: the fused masses have %d triangles, over the budget of %d"
                           % (spec["name"], len(geo.f), tris))
    parts = {int(p) for p in geo.part}
    if parts != set(range(1, len(spec["masses"]) + 1)):
        raise RuntimeError("%s: masses %s are not joined to the rest" % (
            spec["name"], sorted(set(range(1, len(spec["masses"]) + 1)) - parts)))
    nb = len(spec["masses"])
    # foot boulders: each slides along the line from its start (x, y) towards its target (the
    # massif's middle, or an earlier boulder) until it presses `bite` metres into what is
    # already there, so they pile against the foot and against each other, partly sunk
    lo, hi = geo.bounds()
    mid = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, 0.0))
    placed_v, placed_f = list(geo.v), list(geo.f)
    centres = []
    big = max(max(lo_[1]) for lo_ in spec["loose"])
    for j, (piece, dims, (x, y), yaw, tilt, sink, target) in enumerate(spec["loose"]):
        rel = max(dims) / big
        btris = 12 if far else max(40, int(round(spec["boulder_tris"] * rel)))
        low = stylise(piece, btris, 0.0 if far else 12.0, 4, 0.25)
        aim = mid if target < 0 else centres[target]
        d = Vector((aim.x - x, aim.y - y, 0.0))
        d = d.normalized() if d.length > 1e-6 else Vector((0.0, 1.0, 0.0))
        pts = boulder_points(low, dims, "z", yaw, tilt, math.atan2(d.y, d.x))
        zmin = min(q.z for q in pts)
        pts = [q + Vector((0.0, 0.0, -sink * dims[2] - zmin)) for q in pts]
        bvh = BVHTree.FromPolygons(placed_v, placed_f, all_triangles=True)
        start = Vector((x, y, 0.0)) - d * 6.0
        off = start
        for step in range(160):
            off = start + d * (0.1 * step)
            if _inside_depth(bvh, [q + off for q in pts]) >= spec.get("bite", 0.3):
                break
        pts = [q + off for q in pts]
        centres.append(Vector((off.x, off.y, 0.0)))
        geo.add(pts, low.f, nb + j + 1, 200 + j, low.lum, low.ao)
        base = len(placed_v)
        placed_v += pts
        placed_f += [(a + base, b + base, c + base) for a, b, c in low.f]
    return geo


def family(kind):
    for prefix in sorted(LIMITS, key=len, reverse=True):
        if kind.startswith(prefix + "_"):
            return prefix
    raise ValueError(kind)


def fit_far(far_geo, near_geo, extras=()):
    """Map the far model's core box onto the near model's per axis, so the swap does not pop.
    `extras` (the foam ring) follow in x and y only (it stays flat at its height)."""
    lo_f, hi_f = far_geo.bounds(far_geo.f[:far_geo.core])
    lo_n, hi_n = near_geo.bounds(near_geo.f[:near_geo.core])
    k = [(hi_n[i] - lo_n[i]) / max(1e-6, hi_f[i] - lo_f[i]) for i in range(3)]

    def m(p, z=True):
        return Vector((lo_n.x + (p.x - lo_f.x) * k[0], lo_n.y + (p.y - lo_f.y) * k[1],
                       (lo_n.z + (p.z - lo_f.z) * k[2]) if z else p.z))

    far_geo.transform(m)
    for g in extras:
        g.transform(lambda p: m(p, z=False))


_BUILT = {}


def build_kind(kind, far=False):
    """[(mesh name, geo, origin, double_sided)] with normals and colours, as props.py expects."""
    key = (kind, far)
    if key in _BUILT:
        return _BUILT[key]
    fam = family(kind)
    out = []
    if fam == "rock_tor":
        spec = TORS[kind]
        geo = compose(spec, far, 0.0, 0.45)
        if not far:
            foot_stones(geo, spec["stones"], spec["seed"] * 10 + 9, 0.0)
        out = [(kind, geo)]
    elif fam == "rock_coast":
        spec = COASTS[kind]
        geo = compose(spec, far, -COAST_SINK, 0.0)
        foam = Flat()
        frng = random.Random(spec["seed"] * 10 + 13)
        for gi, group in enumerate(spec["groups"]):
            faces = [f for f in geo.f if geo.bi[f[0]] in group]
            bvh = BVHTree.FromPolygons(geo.v, faces, all_triangles=True)
            ps = [geo.v[k] for f in faces for k in f]
            centre = sum(ps, Vector((0, 0, 0))) / len(ps)
            foam_ring(foam, bvh, centre, frng, 1 + group[0], n=8 if far else 28, far=far)
        out = [(kind, geo), ("foam", foam)]
    elif fam == "boulder":
        spec = BOULDERS[kind]
        geo = compose(spec, far, 0.0, 0.3)
        out = [(kind, geo)]
    elif fam == "stone":
        spec = STONES[kind]
        geo = compose(dict(spec, boulders=spec["boulders"]), far, 0.0, spec["sink"])
        out = [(kind, geo)]
    elif fam == "massif":
        spec = MASSIFS[kind]
        geo = build_massif(dict(spec, name=kind), far)
        out = [(kind, geo)]
    elif fam in CLIFF_FAMILIES:
        spec = CLIFFS[kind]
        geo = compose(spec, far, 0.0, spec.get("sink", CLIFF_SINK))
        geo = fuse(geo, spec.get("voxel", 0.3), spec["far_fuse"] if far else spec["fuse"], spec["seed"])
        if not far:
            arc = (-0.6 * math.pi, 0.25 * math.pi) if "corner" in kind else (-0.92 * math.pi, -0.08 * math.pi)
            foot_stones(geo, spec["stones"], spec["seed"] * 10 + 9, 0.0, arc)
        out = [(kind, geo)]
    else:
        raise ValueError(kind)
    if far:
        near = build_kind(kind, False)
        fit_far(out[0][1], near[0][1], [g for _, g in out[1:]])
    geo = out[0][1]
    seed = spec["seed"]
    nf = 0.55 if far else 1.0  # far boulders are coarse: softer normals keep them from reading as crystals
    if fam == "rock_tor":
        grade(geo, 0.0, 2.8, grass=spec["grass"], seed=seed, normal_face=nf)
    elif fam == "rock_coast":
        grade(geo, None, 2.2, wet=0.15, seed=seed, normal_face=nf)
    elif fam == "boulder":
        grade(geo, 0.0, 1.6, grass=spec["grass"], seed=seed, normal_face=nf)
    elif fam in CLIFF_FAMILIES:
        grade(geo, 0.0, 3.0, grass=spec["grass"], seed=seed, normal_face=nf, ledge=True, crev_w=spec["crev"])
    elif fam == "massif":
        grade(geo, 0.0, 3.5, grass=spec["grass"], seed=seed, normal_face=0.75 * nf, crev_w=1.0, pal=MASSIF_PALETTE,
              moss=True, crev_reach=1.2, streaks=0.05, light=MASSIF_LIGHT)
    else:
        grade(geo, 0.0, 0.6, seed=seed, normal_face=nf)
    if fam in ("boulder", "stone"):
        geo.part = [min(p, 2.0) for p in geo.part]
    res = [(n, g, Vector((0, 0, 0)), False) for n, g in out]
    _BUILT[key] = res
    return res


# ---------------------------------------------------------------------------
# Blender objects and export (the same material and settings as props.py)
# ---------------------------------------------------------------------------

_MATS = {}


def material():
    if "props" in _MATS:
        return _MATS["props"]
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
    mat.use_backface_culling = True
    _MATS["props"] = mat
    return mat


def make_object(name, geo, origin=Vector((0, 0, 0)), double_sided=False, tint=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p - origin) for p in geo.v], [], geo.f)
    me.update()
    for poly in me.polygons:
        poly.use_smooth = True
    me.normals_split_custom_set([tuple(n) for n in geo.normals])
    cols = geo.colours if tint is None else [mul3(c, tint) for c in geo.colours]
    attr = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    flat = []
    for c in cols:
        flat.extend((to_linear(clamp01(c[0])), to_linear(clamp01(c[1])), to_linear(clamp01(c[2])), 1.0))
    attr.data.foreach_set("color", flat)
    me.color_attributes.active_color = attr
    me.color_attributes.render_color_index = 0
    part = me.attributes.new("_PART", "FLOAT", "POINT")
    part.data.foreach_set("value", geo.part)
    me.materials.append(material())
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
        filepath=path, export_format="GLB", use_selection=True, export_attributes=True,
        export_vertex_color="MATERIAL", export_all_vertex_colors=False, export_normals=True,
        export_texcoords=False, export_tangents=False, export_materials="EXPORT", export_yup=True,
        export_apply=False, export_animations=False, export_cameras=False, export_lights=False,
        export_extras=False, export_morph=False, export_skins=False,
    )


# ---------------------------------------------------------------------------
# GLB self-check (reads the exported files)
# ---------------------------------------------------------------------------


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


def inspect_glb(path):
    js, binc = read_glb(path)
    info = {"meshes": {}, "tris": 0, "ymin": 1e9, "ymax": -1e9, "materials": len(js.get("materials", [])),
            "textures": len(js.get("textures", [])) + len(js.get("images", []))}
    for node in js["nodes"]:
        if "mesh" not in node:
            continue
        mesh = js["meshes"][node["mesh"]]
        t = node.get("translation", [0, 0, 0])
        mi = {"tris": 0, "attrs": set(), "parts": set(), "translation": t, "bad_normals": 0, "pos": [], "part": []}
        for prim in mesh["primitives"]:
            mi["attrs"].update(prim["attributes"].keys())
            mi["tris"] += js["accessors"][prim["indices"]]["count"] // 3
            pa = js["accessors"][prim["attributes"]["POSITION"]]
            info["ymin"] = min(info["ymin"], pa["min"][1] + t[1])
            info["ymax"] = max(info["ymax"], pa["max"][1] + t[1])
            mi["lo"] = [pa["min"][i] + t[i] for i in range(3)]
            mi["hi"] = [pa["max"][i] + t[i] for i in range(3)]
            pos = _accessor(js, binc, prim["attributes"]["POSITION"]) + np.array(t)
            mi["pos"].append(pos)
            if "_PART" in prim["attributes"]:
                pv = _accessor(js, binc, prim["attributes"]["_PART"])[:, 0]
                mi["part"].append(pv)
                mi["parts"].update(round(float(v), 4) for v in pv)
            if "NORMAL" in prim["attributes"]:
                nrm = _accessor(js, binc, prim["attributes"]["NORMAL"])
                mi["bad_normals"] += int(np.sum(np.abs(np.linalg.norm(nrm, axis=1) - 1.0) > 0.01))
        mi["pos"] = np.concatenate(mi["pos"])
        mi["part"] = np.concatenate(mi["part"]) if mi["part"] else np.zeros(len(mi["pos"]))
        info["meshes"][node.get("name")] = mi
        info["tris"] += mi["tris"]
    return info


def expected_meshes(name):
    kind = name[:-4] if name.endswith("_far") else name
    return sorted(["foam", kind]) if family(kind) == "rock_coast" else [kind]


def _extent(info, skip=("foam",)):
    los = [m["lo"] for n, m in info["meshes"].items() if n not in skip]
    his = [m["hi"] for n, m in info["meshes"].items() if n not in skip]
    return ([min(lo[i] for lo in los) for i in range(3)], [max(h[i] for h in his) for i in range(3)])


def near_far_problems(name, far_info):
    """The far model must not pop: same box as the near model (within 6 %, glTF axes); rock piles
    compare the height only (the near pile adds foot stones around the same boulders), 8 %."""
    kind = name[:-4]
    near_info = inspect_glb(os.path.join(OUT_DIR, kind + ".glb"))
    out = []
    lo_n, hi_n = _extent(near_info)
    lo_f, hi_f = _extent(far_info)
    fam = family(kind)
    axes = (1,) if fam in ("rock_tor", "massif") + CLIFF_FAMILIES else (0, 1, 2)
    tol = 0.08 if fam in ("rock_tor", "massif") + CLIFF_FAMILIES else 0.06
    for i in axes:
        sn, sf = hi_n[i] - lo_n[i], hi_f[i] - lo_f[i]
        if abs(sf - sn) > tol * sn:
            out.append("far %s extent %.2f vs near %.2f" % ("xyz"[i], sf, sn))
    return out


def verify_all(names):
    print("\n%-16s %6s %6s %8s %8s  %s" % ("file", "tris", "limit", "ymin", "ymax", "meshes / _PART values"))
    ok = True
    for name in names:
        path = os.path.join(OUT_DIR, name + ".glb")
        if not os.path.isfile(path):
            print("%-16s missing" % name)
            ok = False
            continue
        info = inspect_glb(path)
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
        parts = sorted(set().union(*[m["parts"] for m in info["meshes"].values()]))
        if any(p < 1 or p > 14 or p != int(p) for p in parts):
            problems.append("_PART values %s" % parts)
        if fam == "rock_tor":
            if not far and len(parts) < 4:
                problems.append("rock pile needs one part per boulder")
            if not (6.0 <= info["ymax"] <= 10.5):
                problems.append("pile height %.2f outside 6..10 m" % info["ymax"])
        if fam == "massif":
            if not (6.0 <= info["ymax"] <= 13.5):
                problems.append("massif height %.2f outside 6..13.5 m" % info["ymax"])
            if info["ymin"] > -1.4:
                problems.append("massif base %.2f not 1.5 m below ground" % info["ymin"])
            if not far and len(parts) < 3:
                problems.append("massif needs one part per block")
        if fam in CLIFF_FAMILIES:
            lo_h, hi_h = (2.0, 5.0) if "top" in kind else (5.0, 14.5)
            if not (lo_h <= info["ymax"] <= hi_h):
                problems.append("cliff height %.2f outside %g..%g m" % (info["ymax"], lo_h, hi_h))
            if info["ymin"] > -0.9:
                problems.append("cliff base %.2f not 1 m below ground" % info["ymin"])
            if not far and len(parts) < 2:
                problems.append("cliff needs one part per major chunk")
        if fam == "rock_coast":
            if info["ymin"] > -1.0:
                problems.append("coast rock bottom not below water")
            fm = info["meshes"].get("foam")
            if fm is None or fm["tris"] == 0:
                problems.append("no foam")
            elif float(np.max(np.abs(fm["pos"][:, 1]))) > 1e-4:
                problems.append("foam not at local y = 0")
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
# Colliders for tools/blender/level_lib.py (measured from the exported GLBs)
# ---------------------------------------------------------------------------


def _enclose(c1, c2):
    """Smallest circle (x, z, r) enclosing two circles."""
    (x1, z1, r1), (x2, z2, r2) = c1, c2
    d = math.hypot(x2 - x1, z2 - z1)
    if d + r2 <= r1:
        return c1
    if d + r1 <= r2:
        return c2
    r = (d + r1 + r2) / 2
    t = (r - r1) / d
    return (x1 + (x2 - x1) * t, z1 + (z2 - z1) * t, r)


def colliders(kind, max_circles=6, inset=0.85):
    """Per boulder (_PART) the x/z bounding circle of its vertices, in the glTF frame (x, z =
    Blender x, -y), from the same geometry that is exported, without the foot stones (stones
    do not block) and without boulders resting on others (lowest vertex above 0); the closest
    pairs merged into enclosing circles until at most `max_circles` remain, the radii inset to
    `inset` so the tank may brush the rounded flanks."""
    geo = build_kind(kind, False)[0][1]
    faces = geo.f if family(kind) == "massif" else geo.f[:geo.core]  # massif: the fallen boulders block
    core = sorted({k for f in faces for k in f})
    by_part = {}
    for k in core:
        by_part.setdefault(int(geo.part[k]), []).append((geo.v[k].x, -geo.v[k].y, geo.v[k].z))
    split = family(kind) in CLIFF_FAMILIES + ("massif",)
    if split:
        max_circles = 8
    circles = []
    for part in sorted(by_part):
        pts = np.array(by_part[part])
        if pts[:, 2].min() > 0.0:
            continue
        xy = pts[:, :2]
        groups = [xy]
        if split:
            # long wall masses: one circle per slab along their long axis, not one huge circle
            # that would reach far out in front of the face
            c0 = xy.mean(axis=0)
            w, vec = np.linalg.eigh(np.cov((xy - c0).T))
            axis = vec[:, int(np.argmax(w))]
            t = (xy - c0) @ axis
            u = (xy - c0) @ np.array([-axis[1], axis[0]])
            k = int(min(4, max(1, math.ceil((t.max() - t.min()) / max(0.5, 1.2 * (u.max() - u.min()))))))
            edges = np.linspace(t.min(), t.max(), k + 1)
            groups = [xy[(t >= edges[j]) & (t <= edges[j + 1])] for j in range(k)]
        for g in groups:
            if len(g) == 0:
                continue
            lo, hi = g.min(axis=0), g.max(axis=0)
            c = (lo + hi) / 2
            r = float(np.max(np.linalg.norm(g - c, axis=1)))
            circles.append((float(c[0]), float(c[1]), r))
    while len(circles) > max_circles:
        best = None
        for i in range(len(circles)):
            for j in range(i + 1, len(circles)):
                m = _enclose(circles[i], circles[j])
                if best is None or m[2] < best[0]:
                    best = (m[2], i, j, m)
        _, i, j, m = best
        circles = [c for k, c in enumerate(circles) if k not in (i, j)] + [m]
    circles.sort()
    return [(round(x, 1), round(z, 1), round(r * inset, 1)) for x, z, r in circles]


# ---------------------------------------------------------------------------
# Check renders (game camera angle, game sun direction, neutral light: sun about 2 x sky; the
# same calibration as props.py)
# ---------------------------------------------------------------------------

SUN_DIR = Vector((0.62, 0.67, 0.40)).normalized()  # towards the sun (three.js (0.62, 0.40, -0.67))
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


def orbit_camera(cam, target, width, elevation, azimuth, res=(1600, 1000)):
    """Perspective camera with the game's 30 degree vertical field of view, `elevation` degrees
    down, turned `azimuth` degrees from the front (0: looking north, +Y, at the model's front),
    far enough that the view is `width` metres wide at the target."""
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = res
    cam.data.type = "PERSP"
    cam.data.sensor_fit = "VERTICAL"
    cam.data.angle_y = math.radians(30.0)
    dist = width / 2 / (math.tan(math.radians(15.0)) * res[0] / res[1])
    el, az = math.radians(elevation), math.radians(azimuth)
    cam.location = Vector(target) + Vector((math.sin(az) * math.cos(el) * dist, -math.cos(az) * math.cos(el) * dist,
                                            math.sin(el) * dist))
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.clip_end = 2000.0


def render(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def place_kind(kind, loc, yaw=0.0, scale=1.0, far=False, prefix=""):
    m = Matrix.Translation(Vector(loc)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Scale(scale, 4)
    objs = []
    for (nm, geo, origin, ds) in build_kind(kind, far):
        o = make_object(prefix + kind + "_" + nm, geo, origin, ds)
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


def _hill(name, heights, front=1.0, rise=7.0, x0=-45.0, x1=45.0, y1=50.0):
    """A ground heightfield behind a cliff line: 0 in front (y < front), rising to H(x) over
    `rise` metres, H piecewise linear through `heights` [(x, h)]; the land the wall holds up."""
    def H(x):
        if x <= heights[0][0]:
            return heights[0][1]
        for (xa, ha), (xb, hb) in zip(heights, heights[1:]):
            if x <= xb:
                return ha + (hb - ha) * (x - xa) / (xb - xa)
        return heights[-1][1]
    nx, ny = int(x1 - x0), int(y1 - front + 6)
    verts, faces = [], []
    for j in range(ny + 1):
        y = front - 6 + j
        for i in range(nx + 1):
            x = x0 + i
            verts.append((x, y, H(x) * smooth(front, front + rise, y)))
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    mat = bpy.data.materials.new(name)
    if getattr(mat, "node_tree", None) is None:
        mat.use_nodes = True
    gb = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    gb.inputs["Base Color"].default_value = tuple(to_linear(c) for c in GROUND) + (1.0,)
    gb.inputs["Roughness"].default_value = 1.0
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj


# A short face for the check renders: (kind, x, y, yaw degrees, scale) along a face looking at -Y,
# overlapping, then crown pieces on the top edge (z from the hill height there, sunk 1 m).
CLIFF_WALL = [("cliff_b", -22.5, 0.4, 8.0, 0.95), ("cliff_a", -13.0, 0.0, -6.0, 1.0), ("cliff_c", -1.5, 0.6, 4.0, 1.0),
              ("cliff_a", 9.5, 0.2, 14.0, 1.15), ("cliff_corner_a", 18.5, 0.8, 0.0, 1.0)]
CLIFF_HILL = [(-30.0, 5.6), (-23.0, 6.0), (-13.0, 7.6), (-2.0, 9.6), (10.0, 8.6), (18.0, 7.6), (30.0, 7.0)]
BIG_WALL = [("cliff_big_b", -20.0, 0.6, 6.0, 1.0), ("cliff_big_a", -4.0, 0.0, -5.0, 1.0),
            ("cliff_big_b", 12.0, 0.8, 192.0 - 180.0, 1.15), ("cliff_c", 24.0, 0.4, 4.0, 1.0)]
BIG_HILL = [(-32.0, 7.0), (-20.0, 7.6), (-4.0, 11.0), (12.0, 9.0), (24.0, 9.0), (34.0, 8.0)]
CLIFF_TOPS = [("cliff_top_a", -20.0, 4.6, 170.0, 0.9), ("cliff_top_a", 4.0, 5.0, 10.0, 1.1)]


def render_cliffs(cam, out_dir):
    hill = _hill("cliff_hill", CLIFF_HILL, front=2.5, rise=3.5)
    objs = [hill]
    for i, (k, x, y, yaw, sc) in enumerate(CLIFF_WALL):
        objs += place_kind(k, (x, y, 0), math.radians(yaw), sc, prefix="w%d_" % i)
    for i, (k, x, y, yaw, sc) in enumerate(CLIFF_TOPS):
        h = min(hh for xx, hh in CLIFF_HILL if abs(xx - x) < 12) * smooth(2.5, 6.0, y) - 0.3
        objs += place_kind(k, (x, y, h), math.radians(yaw), sc, prefix="t%d_" % i)
    game_camera(cam, (0.0, 2.0, 3.0), 70.0, res=(1600, 900))
    render(os.path.join(out_dir, "cliff_wall_game.png"))
    game_camera(cam, (0.0, 4.0, 0.0), 130.0, res=(1600, 900))
    render(os.path.join(out_dir, "cliff_wall_130m.png"))
    remove_objects(objs)
    # the big fused masses: fewer, larger pieces overlapping about a third, a small piece at the end
    hill = _hill("cliff_hill_big", BIG_HILL, front=3.0, rise=4.0)
    objs = [hill]
    for i, (k, x, y, yaw, sc) in enumerate(BIG_WALL):
        objs += place_kind(k, (x, y, 0), math.radians(yaw), sc, prefix="b%d_" % i)
    game_camera(cam, (0.0, 3.0, 4.0), 70.0, res=(1600, 900))
    render(os.path.join(out_dir, "cliff_bigwall_game.png"))
    game_camera(cam, (0.0, 5.0, 0.0), 130.0, res=(1600, 900))
    render(os.path.join(out_dir, "cliff_bigwall_130m.png"))
    remove_objects(objs)
    for i, (far, name) in enumerate(((False, "cliffs.png"), (True, "cliffs_far.png"))):
        objs = []
        xs = [-48.0, -33.0, -18.0, -3.0, 11.0, 32.0, 56.0]
        for j, k in enumerate(["cliff_a", "cliff_b", "cliff_c", "cliff_corner_a", "cliff_top_a", "cliff_big_a",
                               "cliff_big_b"]):
            objs += place_kind(k, (xs[j], 0, 0), 0.0, far=far, prefix="c%d%d_" % (i, j))
        frame_camera(cam, objs, res=(1800, 700), margin=1.05)
        render(os.path.join(out_dir, name))
        remove_objects(objs)


def _tank(loc, yaw=0.3):
    """A 7 m tank silhouette for scale (hull and turret boxes, dark olive)."""
    objs = []
    for nm, size, off in (("hull", (7.0, 3.4, 1.7), (0, 0, 0.85)), ("turret", (3.2, 2.6, 1.1), (-0.4, 0, 2.25)),
                          ("gun", (3.6, 0.35, 0.35), (2.9, 0, 2.3))):
        me = bpy.data.meshes.new("tank_" + nm)
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bm.to_mesh(me)
        bm.free()
        mat = bpy.data.materials.new("tank")
        if getattr(mat, "node_tree", None) is None:
            mat.use_nodes = True
        gb = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        gb.inputs["Base Color"].default_value = tuple(to_linear(c) for c in hexc("#4a5a32")) + (1.0,)
        gb.inputs["Roughness"].default_value = 1.0
        me.materials.append(mat)
        o = bpy.data.objects.new("tank_" + nm, me)
        bpy.context.scene.collection.objects.link(o)
        o.scale = size
        o.matrix_world = (Matrix.Translation(Vector(loc)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Translation(Vector(off))
                          @ Matrix.Diagonal(Vector(size + (1.0,))))
        objs.append(o)
    return objs


MASSIF_SHOTS = [("massif_a", 36.0, (-9.0, -10.5)), ("massif_b", 32.0, (9.0, -9.5)), ("massif_small", 26.0, (7.0, -8.0))]
# The levels will turn a massif's front (local +Z, Blender -Y) away from the sun, towards the
# camera (landforms.massif: rot = atan2(sun.x, sun.z) + pi, level plan Task 3); in Blender that
# is this yaw: the game camera (looking north, into the sun) sees the front three-quarter in
# the shade and the tops and back slopes lit, as on the owner's sheet.
LEVEL_YAW = math.atan2(SUN_DIR.x, -SUN_DIR.y) + math.pi


def render_massifs(cam, out_dir):
    """Per massif: the game camera at the sheet's side (front to the camera) with a 7 m tank,
    a low front view and a side view of the silhouette, the sheet's three-quarter view and the
    game camera at the levels' yaw; then near/far and four yaws."""
    for kind, width, tank_at in MASSIF_SHOTS:
        objs = place_kind(kind, (0, 0, 0), 0.0, prefix="m_") + _tank((tank_at[0], tank_at[1], 0.0))
        game_camera(cam, (0.0, -1.0, 4.0), width, res=(1600, 1000))
        render(os.path.join(out_dir, kind + "_game.png"))
        orbit_camera(cam, (0.0, 0.0, 4.5), width * 0.95, 8.0, 0.0, res=(1600, 800))
        render(os.path.join(out_dir, kind + "_front_low.png"))
        orbit_camera(cam, (0.0, 0.0, 4.5), width * 0.95, 8.0, 90.0, res=(1600, 800))
        render(os.path.join(out_dir, kind + "_side.png"))
        orbit_camera(cam, (0.0, -1.0, 3.5), width * 1.1, 38.0, -32.0, res=(1600, 1000))
        render(os.path.join(out_dir, kind + "_34.png"))
        remove_objects(objs)
        objs = place_kind(kind, (0, 0, 0), LEVEL_YAW, prefix="m_") + _tank((tank_at[0], tank_at[1] - 3.0, 0.0))
        game_camera(cam, (0.0, -1.0, 4.0), width, res=(1600, 1000))
        render(os.path.join(out_dir, kind + "_game_level.png"))
        remove_objects(objs)
    objs = []
    for j, (kind, _, _) in enumerate(MASSIF_SHOTS):
        objs += place_kind(kind, ((-30.0, 0.0, 28.0)[j], 0, 0), 0.0, prefix="r%d_" % j)
        objs += place_kind(kind, ((-30.0, 0.0, 28.0)[j], 34, 0), 0.0, far=True, prefix="f%d_" % j)
    objs += _tank((-17.0, -11.0, 0.0))
    game_camera(cam, (0.0, 10.0, 0.0), 110.0, res=(1800, 1100))
    render(os.path.join(out_dir, "massifs_near_far.png"))
    remove_objects(objs)
    objs = []
    for j, yaw in enumerate((0.0, 90.0, 180.0, 270.0)):
        objs += place_kind("massif_a", ((j - 1.5) * 34.0, 0, 0), math.radians(yaw), prefix="y%d_" % j)
    game_camera(cam, (0.0, 0.0, 0.0), 150.0, res=(1800, 800))
    render(os.path.join(out_dir, "massif_a_yaws.png"))
    remove_objects(objs)


def render_checks(cam):
    render_massifs(cam, os.path.join(SHOT_DIR, "massifs"))
    render_cliffs(cam, os.path.join(SHOT_DIR, "cliffs"))
    tors = ["rock_tor_a", "rock_tor_b", "rock_tor_c"]
    lineup(cam, tors, os.path.join(SHOT_DIR, "rocks.png"), spacing=22.0)
    lineup(cam, tors, os.path.join(SHOT_DIR, "rocks_far.png"), far=True, spacing=22.0)
    small = ["boulder_a", "boulder_b", "stone_a", "stone_b", "stone_c"]
    lineup(cam, small, os.path.join(SHOT_DIR, "boulders.png"), spacing=3.8, res=(1600, 600))
    lineup(cam, small, os.path.join(SHOT_DIR, "boulders_far.png"), far=True, spacing=3.8, res=(1600, 600))
    # the board's crops at the game camera: a formation with stones and boulders round it
    objs = place_kind("rock_tor_a", (0, 0, 0), 0.0, prefix="f1_")
    for i, (k, x, y, a) in enumerate([("boulder_b", -13.0, -1.5, 0.5), ("stone_a", -11.0, -4.0, 1.0),
                                      ("stone_c", -9.5, -5.2, 2.0), ("stone_b", 11.5, -3.5, 0.3),
                                      ("boulder_a", 13.5, 1.0, 2.2), ("stone_c", 7.0, -6.0, 4.0)]):
        objs += place_kind(k, (x, y, 0), a, prefix="f%d_" % (i + 2))
    game_camera(cam, (0.0, 0.0, 2.5), 40.0, res=(1600, 900))
    render(os.path.join(SHOT_DIR, "formation_game.png"))
    remove_objects(objs)
    objs = place_kind("rock_tor_c", (0, 0, 0), 0.0, prefix="o1_")
    game_camera(cam, (0.0, 0.0, 2.5), 30.0, res=(1600, 900))
    render(os.path.join(SHOT_DIR, "overgrown_game.png"))
    remove_objects(objs)
    # coast rocks in water
    water = plane("water", -0.03, WATER)
    ground = bpy.data.objects["ground"]
    ground.location.z = -1.2
    objs = place_kind("rock_coast_a", (-6.0, 0, 0), 0.3, prefix="c1_") + \
        place_kind("rock_coast_b", (7.0, 1.0, 0), 1.9, prefix="c2_")
    frame_camera(cam, objs, res=(1600, 900), margin=1.15)
    render(os.path.join(SHOT_DIR, "coast.png"))
    game_camera(cam, (0.0, 0.0, 1.0), 34.0, res=(1600, 900))
    render(os.path.join(SHOT_DIR, "coast_game.png"))
    remove_objects(objs)
    objs = place_kind("rock_coast_a", (-6.0, 0, 0), 0.3, far=True, prefix="c1f_") + \
        place_kind("rock_coast_b", (7.0, 1.0, 0), 1.9, far=True, prefix="c2f_")
    frame_camera(cam, objs, res=(1600, 900), margin=1.15)
    render(os.path.join(SHOT_DIR, "coast_far.png"))
    remove_objects(objs + [water])
    ground.location.z = 0.0
    # direction-free check: the same pile at yaw 0 and 180 degrees
    objs = place_kind("rock_tor_a", (-12, 0, 0), 0.0, prefix="d0_") + \
        place_kind("rock_tor_a", (12, 0, 0), math.pi, prefix="d1_")
    frame_camera(cam, objs, res=(1600, 700), margin=1.08)
    render(os.path.join(SHOT_DIR, "direction_free.png"))
    remove_objects(objs)
    # the game's default view, 130 m wide: piles, boulders and stones on open ground
    rng = random.Random(4242)
    objs = []
    for i, (k, x, y, s) in enumerate([("rock_tor_a", -30, 12, 1.0), ("rock_tor_b", 22, 20, 1.05),
                                      ("rock_tor_c", 8, -8, 1.0), ("rock_tor_a", -18, -22, 0.8),
                                      ("boulder_a", -6, 10, 1.0), ("boulder_b", 36, -6, 1.0),
                                      ("boulder_a", -42, -6, 0.9)]):
        objs += place_kind(k, (x, y, 0), rng.uniform(0, TAU), s, prefix="g%d_" % i)
    for i in range(26):
        k = ("stone_a", "stone_b", "stone_c")[i % 3]
        objs += place_kind(k, (rng.uniform(-55, 55), rng.uniform(-30, 30), 0), rng.uniform(0, TAU), 1.0,
                           prefix="s%d_" % i)
    game_camera(cam, (0.0, 0.0, 0.0), 130.0)
    render(os.path.join(SHOT_DIR, "group_wide.png"))
    remove_objects(objs)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main():
    bad = fetch_scans.missing()
    if bad:
        print("scan files missing or with a wrong sha256 (run python3 -I tools/blender/kit/fetch_scans.py):")
        for asset, name in bad:
            print("  %s/%s" % (asset, name))
        raise SystemExit(1)
    os.makedirs(OUT_DIR, exist_ok=True)
    cam = setup_scene()
    kinds = [k for k in KINDS if k.startswith(ONLY)]
    if not kinds:
        print("--only=%s matches no kind (kinds: %s)" % (ONLY, ", ".join(KINDS)))
        raise SystemExit(2)
    jobs = [(k, False) for k in kinds] + [(k, True) for k in kinds]
    for kind, far in jobs:
        name = kind + ("_far" if far else "")
        objs = [make_object(nm, geo, origin, ds) for (nm, geo, origin, ds) in build_kind(kind, far)]
        export(objs, os.path.join(OUT_DIR, name + ".glb"))
        if RENDER and not far:
            frame_camera(cam, objs)
            render(os.path.join(SHOT_DIR, kind + ".png"))
        remove_objects(objs)
    ok = verify_all([n for n in NAMES if n.startswith(ONLY)])
    if "--colliders" in ARGS:
        print("\nCOLLIDERS = {")
        for kind in kinds:
            if family(kind) in ("rock_tor", "rock_coast", "massif") + CLIFF_FAMILIES:
                print('    "%s": %s,' % (kind, colliders(kind)))
        print("}")
    if RENDER and ONLY.startswith("massif"):
        render_massifs(cam, os.path.join(SHOT_DIR, "massifs"))
    elif RENDER and not ONLY:
        render_checks(cam)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception:
        import traceback
        traceback.print_exc()
        raise SystemExit(1)
