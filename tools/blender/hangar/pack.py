"""Makes the game's files of a bake of hangar.py (#406): assets/models/hangar/hall.glb and assets/models/hangar/*.webp.

    Blender -b --factory-startup -P tools/blender/hangar/pack.py -- <bake folder>

hall.glb: one node a part (floor, shell, steel, gear, curtain, platform, rim, shaft, glow), positions in the game's axes (y up, -z into the
hall), 16-bit positions and UVs (KHR_mesh_quantization), no normals (the light is baked), no materials: src/journey/stage/hall.js draws it.
The light maps hold sqrt(light / top); `top` per map is in the GLB's extras. floor_gear: the gear's shade on the floor, 1 is none.
"""
import json, os, struct, sys
import bpy
import numpy as np

SRC = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
OUT = os.path.join(ROOT, "assets", "models", "hangar")
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
GROUPS = ["floor", "shell", "steel", "gear", "moving"]
GLOW = {"glow_sky": (0.86, 0.94, 1.0), "glow_window": (0.74, 0.85, 0.95), "glow_office": (0.95, 0.62, 0.3), "glow_lamp": (1.0, 0.86, 0.62), "glow_strip": (0.93, 0.98, 1.0),
        "glow_flood": (1.0, 0.95, 0.84), "glow_beacon": (1.0, 0.45, 0.05), "glow_exit": (0.16, 0.85, 0.36)}


def pixels(path):
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    a = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)


def save(a, name, quality):
    h, w = a.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.concatenate([a[..., :3], np.ones((h, w, 1), np.float32)], 2).astype(np.float32).ravel())
    img.file_format = "WEBP"
    path = os.path.join(OUT, name + ".webp")
    img.save(filepath=path, quality=quality)
    print("%s %dx%d %d KB" % (name, w, h, os.path.getsize(path) // 1024))


def half(a):
    h, w = a.shape[:2]
    return a.reshape(h // 2, 2, w // 2, 2, -1).mean((1, 3))


def smooth(a, levels=4):
    """Takes the sampling noise out and keeps the edges (an a-trous filter that leaves out neighbours that differ much; empty atlas is 0)."""
    for level in range(levels):
        step = 2 ** level
        total, weight = a * 0.0, np.zeros(a.shape[:2] + (1,), np.float32)
        lum = a[..., :3].mean(2, keepdims=True)
        near = (lum + sum(np.roll(lum, s, (0, 1)) for s in ((1, 0), (-1, 0), (0, 1), (0, -1)))) / 5
        for dy in (-2, -1, 0, 1, 2):
            for dx in (-2, -1, 0, 1, 2):
                b = np.roll(a, (dy * step, dx * step), (0, 1)); d = np.abs(np.roll(near, (dy * step, dx * step), (0, 1)) - near)
                k = np.exp(-(d / ((0.5 if level < 2 else 0.22) * near + 1e-3)) ** 2) * (np.roll(lum, (dy * step, dx * step), (0, 1)) > 1e-6)
                k = k * (1.0, 0.7, 0.25)[abs(dy)] * (1.0, 0.7, 0.25)[abs(dx)]
                total += b * k; weight += k
        a = np.where(weight > 1e-6, total / np.maximum(weight, 1e-6), 0.0) * (lum > 1e-6)
    return a


def fill(a, times=24):
    """The empty parts of an atlas get their neighbours' colour, so that smaller mip levels do not go black at the edges."""
    a = a[..., :3].copy(); full = a.max(2, keepdims=True) > 1e-6
    mean = a[full[..., 0]].mean(0)
    for _ in range(times):
        total, n = np.zeros_like(a), np.zeros(full.shape, np.float32)
        for s in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            f = np.roll(full, s, (0, 1)); total += np.roll(a, s, (0, 1)) * f; n += f
        new = ~full & (n > 0)
        a = np.where(new, total / np.maximum(n, 1), a); full = full | new
    return np.where(full, a, mean)


tops = {}
for g in GROUPS:
    save(fill(pixels(os.path.join(SRC, g + "_albedo.png"))), g + "_albedo", 82)
    for k in ("base", "door"):
        a = smooth(pixels(os.path.join(SRC, "%s_%s.exr" % (g, k)))[..., :3])
        top = float(np.percentile(a[a.max(2) > 1e-6], 99.6)); tops[g + "_" + k] = round(top, 4)
        save(np.sqrt(np.clip(fill(a) / top, 0, 1)), "%s_%s" % (g, k), 88)
a, b = (smooth(pixels(os.path.join(SRC, n))[..., :3], 2).mean(2, keepdims=True) for n in ("floor_gear.exr", "floor_base.exr"))
save(np.repeat(half(np.clip(a / np.maximum(b, 1e-4), 0, 1)), 3, 2), "floor_gear", 80)

# ---- the meshes
found = []
for g in GROUPS:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, g + ".glb"))
    found += [(o.name.split(".")[0], o, None) for o in bpy.data.objects if o not in before and o.type == "MESH" and len(o.data.polygons)]
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "tools", "sculta", "hangar", "hall_light.glb"))
found += [("glow", o, GLOW[o.data.materials[0].name.split(".")[0]]) for o in bpy.data.objects if o not in before and o.type == "MESH"]

parts = {}
for name, o, colour in found:
    me = o.data; me.calc_loop_triangles()
    n = len(me.loop_triangles) * 3
    loops = np.empty(n, np.int32); me.loop_triangles.foreach_get("loops", loops)
    vi = np.empty(len(me.loops), np.int32); me.loops.foreach_get("vertex_index", vi)
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", co)
    m = np.array(o.matrix_world)
    p = (co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])[vi[loops]]
    p = np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)
    if colour is None:
        uv = np.empty(len(me.loops) * 2, np.float32); me.uv_layers[0].data.foreach_get("uv", uv)
        uv = uv.reshape(-1, 2)[loops]; extra = np.stack([uv[:, 0], 1 - uv[:, 1]], 1)
    else:
        extra = np.tile(np.array(colour, np.float32), (n, 1))
    parts.setdefault(name, []).append((p, extra))

gltf = {"asset": {"version": "2.0", "generator": "tools/blender/hangar/pack.py"}, "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
        "scene": 0, "scenes": [{"nodes": [], "extras": {"tops": tops}}], "nodes": [], "meshes": [], "accessors": [], "bufferViews": [], "buffers": []}
blob = bytearray()


def view(data, target, stride=None):
    while len(blob) % 4: blob.append(0)
    v = {"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), "target": target}
    if stride: v["byteStride"] = stride
    blob.extend(data); gltf["bufferViews"].append(v)
    return len(gltf["bufferViews"]) - 1


def accessor(**k):
    gltf["accessors"].append(k); return len(gltf["accessors"]) - 1


total = 0
for name, chunks in parts.items():
    p = np.concatenate([c[0] for c in chunks]); e = np.concatenate([c[1] for c in chunks])
    lo, hi = p.min(0), p.max(0); size = max(float((hi - lo).max()), 1e-3)
    q = np.round((p - lo) / size * 65535).astype(np.uint16); x = np.round(np.clip(e, 0, 1) * 65535).astype(np.uint16)
    row, idx = np.unique(np.concatenate([q, x], 1), axis=0, return_inverse=True); idx = idx.ravel()
    q, x = row[:, :3], row[:, 3:]
    assert len(q) < 65536, name
    pad = lambda a: np.concatenate([a, np.zeros((len(a), 1), np.uint16)], 1) if a.shape[1] == 3 else a
    attr = {"POSITION": accessor(bufferView=view(pad(q).tobytes(), 34962, 8), componentType=5123, count=len(q), type="VEC3", min=q.min(0).tolist(), max=q.max(0).tolist())}
    if x.shape[1] == 2: attr["TEXCOORD_0"] = accessor(bufferView=view(x.tobytes(), 34962, 4), componentType=5123, normalized=True, count=len(x), type="VEC2")
    else: attr["COLOR_0"] = accessor(bufferView=view(pad(x).tobytes(), 34962, 8), componentType=5123, normalized=True, count=len(x), type="VEC3")
    i = accessor(bufferView=view(idx.astype(np.uint16).tobytes(), 34963), componentType=5123, count=len(idx), type="SCALAR")
    gltf["meshes"].append({"name": name, "primitives": [{"attributes": attr, "indices": i}]})
    s = size / 65535
    gltf["nodes"].append({"name": name, "mesh": len(gltf["meshes"]) - 1, "translation": [float(v) for v in lo], "scale": [s, s, s]})
    gltf["scenes"][0]["nodes"].append(len(gltf["nodes"]) - 1)
    total += len(idx) // 3
    print("%-9s %6d triangles" % (name, len(idx) // 3))
while len(blob) % 4: blob.append(0)
gltf["buffers"] = [{"byteLength": len(blob)}]
js = json.dumps(gltf, separators=(",", ":")).encode(); js += b" " * (-len(js) % 4)
with open(os.path.join(OUT, "hall.glb"), "wb") as f:
    f.write(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
print("hall.glb %d triangles, %d KB" % (total, os.path.getsize(os.path.join(OUT, "hall.glb")) // 1024), tops)
