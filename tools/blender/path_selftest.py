"""Exercises the build's failure paths on small synthetic levels and prints one JSON object:
{case: "ok" or the error message}. landforms.path() (a route that cannot be graded), the
export's path check on the finished ground, plateau ramps (too steep, or made undrivable by a
later stamp), a site made steep by a later stamp, and the bake's sun-clear range. Pure numpy,
no bpy; run by tests/path_failures.test.js (python3 tools/blender/path_selftest.py), and in
Blender (blender -b -P tools/blender/path_selftest.py) it prints the same. A developer tool:
the game never needs it."""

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


def outcome(fn):
    try:
        fn()
    except ValueError as e:
        return str(e)
    return "ok"


def final(lv):
    """The export's checks on the finished ground, without writing files."""
    _, _, metres = lv.quantized_height()
    lv.check_paths(metres)
    lv.check_sites(metres)
    lv.check_ramps(metres, lv.ground_bytes())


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

# Plateaus: a square plateau x 80..180 on a 1.5 m plain; its ramps come in from the west.
SQUARE = [(80, 20), (180, 20), (180, 100), (80, 100)]


def plain():
    return level(lambda X, Z: 0 * X + 1.5)


out["plateau ramp 30 m over 20 m"] = outcome(lambda: landforms.plateau(
    plain(), SQUARE, 30.0, [((70, 60), (90, 60), 8.0)], "cliff", 3))


def good_ramp(edge, bump=False):
    lv = plain()
    res = landforms.plateau(lv, SQUARE, 8.0, [((20, 60), (100, 60), 8.0)], edge, 3)
    if bump:  # something stamped across the ramp afterwards
        X, Z = lv.grid_xz()
        lv.raise_grid(np.where((np.abs(X - 60) < 3) & (np.abs(Z - 60) < 10), 4.0, np.nan), "add")
    final(lv)
    return res


out["plateau ramp 8 m over 80 m, cliff"] = outcome(lambda: good_ramp("cliff"))
out["plateau ramp 8 m over 80 m, bank"] = outcome(lambda: good_ramp("bank"))
out["plateau ramp stamped over afterwards"] = outcome(lambda: good_ramp("cliff", bump=True))


def hairpin():
    """A 12 m plateau climbed by a ramp with two hairpins on its west side (legs 14 m apart):
    the tread must climb evenly along its centre line on the finished ground."""
    lv = plain()
    ramp = ((20, 30), (60, 30), (66, 37), (60, 44), (20, 44), (14, 51), (20, 58), (100, 58), 8.0)
    res = landforms.plateau(lv, SQUARE, 12.0, [ramp], "cliff", 5)
    lv.erode()
    final(lv)
    line = np.asarray(res["ramps"][0])
    _, _, metres = lv.quantized_height()
    h = np.array([lv.sample_height(x, z, metres) for x, z in line])
    worst = float(np.max(np.abs(h[4:] - h[:-4]) / 4.0))
    if worst > 0.15:
        raise ValueError(f"the hairpin ramp's tread climbs {worst:.2f} over 4 m")


out["plateau hairpin ramp 12 m"] = outcome(hairpin)
out["plateau 4 m"] = outcome(lambda: landforms.plateau(plain(), SQUARE, 4.0, [], "bank", 3))


def sealed(edge):
    """A 6 m plateau (the lowest allowed) after erode(): its top must not join the plain on
    navigation's 2 m grid (slope, water and rock; props are not counted)."""
    lv = plain()
    landforms.swells(lv, 5, 0.5)
    landforms.plateau(lv, SQUARE, 6.0, [], edge, 4)
    lv.erode()
    _, _, metres = lv.quantized_height()
    water, slope, rock = level_lib.nav_rule(metres, lv.ground_bytes())
    ok = ~(water | (slope > level_lib.NAV_MAX_SLOPE) | rock)[::4, ::4]
    seen = np.zeros(ok.shape, dtype=bool)
    seen[60 // 2, 130 // 2] = True  # the plateau's middle (130, 60)
    while True:
        grown = seen.copy()
        grown[1:] |= seen[:-1]
        grown[:-1] |= seen[1:]
        grown[:, 1:] |= seen[:, :-1]
        grown[:, :-1] |= seen[:, 1:]
        grown &= ok
        if (grown == seen).all():
            break
        seen = grown
    if seen[0, 0] or seen[-1, 0]:
        raise ValueError(f"the {edge} face can be climbed")


out["plateau 6 m bank sealed"] = outcome(lambda: sealed("bank"))
out["plateau 6 m cliff sealed"] = outcome(lambda: sealed("cliff"))


def steep_site():
    lv = plain()
    lv.site("capture", 100, 60, 12.0)
    X, Z = lv.grid_xz()
    lv.raise_grid(np.where(np.hypot(X - 108, Z - 60) < 5, 2.0, np.nan), "add")
    final(lv)


out["site made steep afterwards"] = outcome(steep_site)


def tall_wall():  # a 70 m wall along the north edge: the ground south of it lies in its shadow
    lv = level(lambda X, Z: 1.5 + 70.0 * (1.0 - landforms.smoothstep(8, 12, Z)))
    lv.bake()


out["sun-clear above the bake's range"] = outcome(tall_wall)
print(json.dumps(out))
