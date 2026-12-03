"""Prints, as one JSON object, level_lib.nav_deep_water on navigation's grid for each level
folder named on the command line: {name: {"nx", "nz", "deep": base64 of numpy.packbits of
the (nz, nx) mask, row by row}}. It reads only level.json and height.u16, and turns the
heights into float32 exactly as src/world/level.js does, so tests/nav_rule_python.test.js can
compare it cell for cell with navgrid.js (waterBodies). Pure numpy, no bpy. A developer
tool: the game never needs it.

    python3 tools/blender/nav_water_selftest.py island_01 kit_showcase
"""

import base64
import json
import os
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402

import level_lib  # noqa: E402


def main(names):
    out = {}
    for name in names:
        folder = os.path.join(ROOT, "levels", name)
        with open(os.path.join(folder, "level.json"), encoding="utf8") as f:
            meta = json.load(f)
        h = meta["height"]
        raw = np.fromfile(os.path.join(folder, h["file"]), dtype="<u2").astype(np.float64)
        metres = (h["min"] + raw * h["step"]).astype(np.float32).astype(np.float64).reshape(h["nz"], h["nx"])
        step = int(round(level_lib.NAV_CELL / level_lib.HEIGHT_CELL))
        deep = level_lib.nav_deep_water(metres)[::step, ::step]
        out[name] = {"nx": int(deep.shape[1]), "nz": int(deep.shape[0]),
                     "deep": base64.b64encode(np.packbits(deep.ravel()).tobytes()).decode("ascii")}
    print(json.dumps(out))


if __name__ == "__main__":
    main(sys.argv[1:])
