"""Kit props of island_04 (issue #217): palms, adobe village houses, lighthouse, watchtower ruin,
shipwreck, old pier and desert rocks.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/desert.py -- [--only palm_a,lighthouse] [--no-render] [--save-blend shots/blend/<name>.blend]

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
hexc, lerp, mul3, box_at = kit.hexc, kit.lerp, kit.mul3, kit.box_at
OUT_DIR = kit.OUT_DIR

PALMS = ["palm_a", "palm_b", "palm_c"]
KINDS = PALMS + ["house_adobe_a", "house_adobe_b", "house_adobe_ruin", "lighthouse", "watchtower_ruin", "shipwreck",
                 "pier_old", "rock_desert_a", "rock_desert_b"]
NAMES = KINDS + [k + "_far" for k in KINDS]  # exported files, without .glb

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
    "rock_desert_a": dict(footprint=[6, 4], height=2.6, colliders=[[-1.3, 0, 1.8], [1.3, 0, 1.8]], front="long side along x"),
    "rock_desert_b": dict(footprint=[11, 7], height=4.6, colliders=[[-3.1, 0, 2.6], [0, 0, 3.4], [3.1, 0, 2.6]], front="long side along x"),
}


def flat(col):
    return lambda c: mul3(col, lerp(0.5, 1.0, c.ao))


def placeholder(kind):
    """Boxes of the kind's size."""
    s = SPEC[kind]
    (w, d), h = s["footprint"], s["height"]
    if kind in PALMS:
        trunk, leaf = flat(hexc("#6b5540")), flat(hexc("#56723a"))
        stump, upper = Geo(), Geo()
        box_at(stump, (0, 0, 0.7), (0.5, 0.5, 1.6), 0, trunk)
        tops = [(-0.9, 0.0), (1.2, -1.2)] if kind == "palm_c" else [(3.0 if kind == "palm_a" else 0.0, 0.0)]
        for x, dz in tops:
            top = Vector((x, 0, h - 0.8 + dz))
            kit.branch(upper, Vector((0, 0, 1.5)), top, 0.22, trunk, sides=5)
            for k in range(7):
                a = kit.TAU * k / 7
                out = Vector((math.cos(a), math.sin(a), 0))
                kit.board(upper, top, top + out * 2.4 + Vector((0, 0, 0.5 - 0.9 * (k % 2))), 0.7, 0.1, (0, 0, 1), 1 + 2 * k, leaf)
        return [("stump", stump, Vector((0, 0, 0))), ("upper", upper, Vector((0, 0, 1.5)))]
    geo = Geo()
    col = flat(hexc({"house": "#b9966a", "light": "#ded8c8", "watch": "#b08a5a", "ship": "#7a4a32", "pier": "#6e6252",
                     "rock": "#b5854f"}[next(p for p in ("house", "light", "watch", "ship", "pier", "rock") if kind.startswith(p))]))
    if kind == "house_adobe_b":
        box_at(geo, (0, 0, 1.75), (w - 0.4, d - 0.4, 4.1), 1, col)
        box_at(geo, (0, 1.3, 4.9), (4.5, 4.0, 2.2), 2, col)
    elif kind == "lighthouse":
        kit.log_prism(geo, (0, 0, -0.3), (0, 0, 2), 3.5, 0, col, col, sides=8)
        kit.log_prism(geo, (0, 0, 2), (0, 0, h), 2.0, 1, col, col, sides=8)
    elif kind == "watchtower_ruin":
        kit.log_prism(geo, (0, 0, -0.3), (0, 0, h), 4.0, 1, col, col, sides=8)
    elif kind == "shipwreck":
        box_at(geo, (-7.5, 0, 1.5), (14, 7, 6), 1, col)
        box_at(geo, (-10, 0, 6), (6, 5, 4), 2, col)
        box_at(geo, (8, 0, 1.5), (14, 6, 6), 3, col, Matrix.Rotation(0.1, 3, "Y"))
    elif kind == "pier_old":
        box_at(geo, (0, 0, 1.1), (w, d, 0.2), 1, col)
        for i in range(7):
            for y in (-1.3, 1.3):
                box_at(geo, (-8.4 + 2.8 * i, y, -1.6), (0.3, 0.3, 7), 2, col)
    else:
        box_at(geo, (0, 0, h / 2 - 0.15), (w - 0.4, d - 0.4, h + 0.3), 1, col)
    return [(kind, geo, Vector((0, 0, 0)))]


_BUILT = {}


def build_kind(kind, lod):
    """[(mesh name, geo, origin)] with the shading done; `lod` near, mid or far."""
    if (kind, lod) not in _BUILT:
        out = placeholder(kind)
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


def main():
    kinds = [k for k in KINDS if not kit.ONLY or k in kit.ONLY]
    kit.setup_scene()
    run(kinds, ("near", "far"))


if __name__ == "__main__":
    main()
