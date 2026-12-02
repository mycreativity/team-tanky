"""Exercises landforms.path()'s failure paths on small synthetic levels and prints one JSON
object: {case: "ok" or the error message}. Pure numpy, no bpy; run by tests/path_failures.test.js
(python3 tools/blender/path_selftest.py). A developer tool: the game never needs it."""

import json
import os
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import numpy as np  # noqa: E402

import level_lib  # noqa: E402
from kit import landforms  # noqa: E402

ROUTE = [(30, 60), (100, 60), (170, 60)]


def level(fn):
    lv = level_lib.Level("selftest", (0, 0), (200, 120))
    X, Z = lv.grid_xz()
    lv.raise_grid(fn(X, Z), "set")
    return lv


def attempt(fn):
    lv = level(fn)
    try:
        landforms.path(lv, ROUTE, 4.0, 1)
    except ValueError as e:
        return str(e), lv
    return "ok", lv


out = {}
out["ramp 10 %"] = attempt(lambda X, Z: 0.10 * X)[0]
out["ramp 25 %"] = attempt(lambda X, Z: 0.25 * X)[0]
out["side slope 0.3"] = attempt(lambda X, Z: 0.3 * (Z - 60))[0]
out["side slope 0.6"] = attempt(lambda X, Z: 0.6 * (Z - 60))[0]
out["side slope 0.9"] = attempt(lambda X, Z: 0.9 * (Z - 60))[0]
out["ridge 6 m"] = attempt(lambda X, Z: 6.0 * np.exp(-((X - 100) ** 2) / 200.0))[0]
# A ramp raised across the finished path afterwards: the export's check on the final ground.
msg, lv = attempt(lambda X, Z: 0 * X + 1.0)
X, Z = lv.grid_xz()
lv.raise_grid(0.3 * (X > 90) * (X - 90) * (np.abs(Z - 60) < 20), "add")
_, _, metres = lv.quantized_height()
try:
    lv.check_paths(metres)
    out["raised ramp after the path"] = "ok"
except ValueError as e:
    out["raised ramp after the path"] = str(e)
print(json.dumps(out))
