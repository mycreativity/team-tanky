"""test_patch: a 300 x 200 m patch for the level pipeline and the renderer.

Grass at 1.5 m with a gentle swell; the sea along the south edge behind a narrow beach; a bay
pocket (deep water, -6 m) opening to the sea next to the bay base in the west; a rock
massif rising 14 m next to the massif base in the east; one round hill in the north middle
with a group of pines on its western flank; a mud low in the south middle; a winding path
from base to base, mirror-symmetric about x = 150 so both bases reach the middle equally fast.

Build: Blender --background --factory-startup --python tools/blender/build_level.py -- test_patch
"""

import math

import numpy as np

from level_lib import SEA_LEVEL, distance_to, smoothstep

SIZE = (300, 200)
ORIGIN = (0, 0)

PLATEAU = 1.5
SEA = -6.0
COAST_Z = 162.0  # where the land starts to fall towards the sea
COAST_FALL = 16.0  # metres over which it falls to SEA

BAY_BASE = (55.0, 95.0)
MASSIF_BASE = (245.0, 95.0)
POCKET = (55.0, 140.0)  # 45 m south of the bay base
MASSIF = (245.0, 45.0)  # 50 m north of the massif base
HILL = (150.0, 50.0)
MUD = (150.0, 134.0)
PATH = [(55, 95), (86, 104), (118, 89), (150, 97), (182, 89), (214, 104), (245, 95)]


def build(level):
    X, Z = level.grid_xz()

    # Plain: grass at 1.5 m with a low swell (0.3 m), the same on both halves.
    swell = 0.18 * np.cos((X - 150) * 0.045) * np.cos(Z * 0.06) + 0.12 * np.cos((X - 150) * 0.021) * np.cos(Z * 0.033 + 1)
    level.raise_grid(PLATEAU + swell, "set")

    # Sea along the south edge.
    level.raise_grid(PLATEAU + (SEA - PLATEAU) * smoothstep(COAST_Z, COAST_Z + COAST_FALL, Z), "min")

    # Bay pocket: deep core of 12 m, a gentle shore out to 26 m, its mouth stretched south
    # into the sea.
    px, pz = POCKET
    level.raise_(lambda dx, dz: SEA + (PLATEAU - SEA) * smoothstep(12, 26, np.hypot(dx, np.where(dz > 0, dz * 0.45, dz))),
                 px, pz, 60, "min")

    # Massif: a 14 m rise, flat-topped, steep flanks between 14 and 30 m out, a shoulder north.
    mx, mz = MASSIF
    level.raise_(lambda dx, dz: 14.0 * (1 - smoothstep(14, 30, np.hypot(dx, dz * 1.15))), mx, mz, 36, "add")
    level.raise_(lambda dx, dz: 4.0 * (1 - smoothstep(6, 18, np.hypot(dx + 22, dz + 18))), mx, mz, 50, "add")

    # Hill: round, 12 m high, flanks up to a slope of 0.64 (steeper than the sun's 0.44, so
    # the hill shades its own lee flank and the ground at its foot; still drivable).
    hx, hz = HILL
    level.raise_(lambda dx, dz: 12.0 * np.exp(-(dx * dx + dz * dz) / (16.0 * 16.0)), hx, hz, 60, "add")

    # Mud low: 0.8 m down, wet and soft.
    ux, uz = MUD
    level.raise_(lambda dx, dz: -0.8 * (1 - smoothstep(6, 16, np.hypot(dx, dz * 1.3))), ux, uz, 18, "add")

    # Ground: dry grass on the hill top, earth and rock on the massif, beach at the sea.
    level.paint("grass_dry", lambda dx, dz: 0.7 * (1 - smoothstep(6, 20, np.hypot(dx, dz))), hx, hz, 22)
    level.paint("earth", lambda dx, dz: 0.8 * (1 - smoothstep(18, 32, np.hypot(dx, dz * 1.15))), mx, mz, 34)
    rock = 1 - smoothstep(10, 16, np.hypot(X - mx, (Z - mz) * 1.15))
    level.paint_grid("rock", np.where(rock > 0, rock, np.nan))
    level.paint("mud", lambda dx, dz: 1 - smoothstep(4, 13, np.hypot(dx, dz * 1.3)), ux, uz, 16)
    h = level.height
    to_sea = distance_to(h < SEA_LEVEL, 0.5, 20)
    level.paint_grid("sand", 1 - smoothstep(3, 6, to_sea))
    level.paint_grid("sand_wet", (1 - smoothstep(0.1, 0.45, h)) * (1 - smoothstep(8, 14, to_sea)))

    # The path, 4 m wide with soft edges.
    for (ax, az), (bx, bz) in zip(PATH, PATH[1:]):
        _path_segment(level, ax, az, bx, bz, 2.0, 1.2)

    # Props: pines on the hill's western flank, a few on the eastern side, bushes at their
    # edge, a rock tor on the massif with boulders and stones around it.
    pines = [(118, 40, "pine_dense_a"), (124, 47, "pine_tall_a"), (112, 50, "pine_dense_a"),
             (121, 56, "pine_dense_a"), (108, 42, "pine_tall_a"), (115, 34, "pine_dense_a"),
             (182, 44, "pine_dense_a"), (188, 52, "pine_tall_a")]
    for i, (x, z, kind) in enumerate(pines):
        level.place(kind, x, z, rot=i * 1.3, scale=0.9 + 0.05 * (i % 4))
    for i, (x, z) in enumerate([(104, 49), (127, 39), (113, 59), (191, 46)]):
        level.place("bush_a", x, z, rot=i * 2.1, scale=1.0, tint=(0.95, 1.0, 0.92))
    level.place("rock_tor_a", mx + 2, mz - 3, rot=0.6, scale=1.0)
    for i, (dx, dz) in enumerate([(-6, 3), (7, 2), (3, 7)]):
        level.place("boulder_a", mx + dx, mz + dz, rot=i * 1.7, scale=1.0)
    for i, (dx, dz) in enumerate([(-8, -2), (9, -4), (-3, 9), (6, 9)]):
        level.place("stone_a", mx + dx, mz + dz, rot=i * 0.9, scale=1.0)

    # Puddles in the mud low.
    level.decal("puddle_a", ux - 3, uz + 1, 0.4, 3.0, 2.0)
    level.decal("puddle_a", ux + 4, uz - 2, 2.1, 2.2, 1.6)

    level.base("bay", *BAY_BASE, 12)
    level.base("massif", *MASSIF_BASE, 12)


def _path_segment(level, ax, az, bx, bz, half, soft):
    """Paints path over a segment: full within `half` metres of it, fading over `soft`."""
    cx, cz = (ax + bx) / 2, (az + bz) / 2
    length = math.hypot(bx - ax, bz - az)
    ux, uz = (bx - ax) / length, (bz - az) / length

    def w(dx, dz):
        # Offsets from the segment's middle; distance to the segment.
        t = np.clip((dx + cx - ax) * ux + (dz + cz - az) * uz, 0, length)
        d = np.hypot(dx + cx - ax - t * ux, dz + cz - az - t * uz)
        return 1 - smoothstep(half, half + soft, d)

    level.paint("path", w, cx, cz, length / 2 + half + soft)
    # Which way it runs, out to a few metres beyond the paint (path_dir.png).
    X, Z = level.grid_xz()
    t = np.clip((X - ax) * ux + (Z - az) * uz, 0, length)
    d = np.hypot(X - ax - t * ux, Z - az - t * uz)
    level.add_path_direction(ux, uz, 1 - smoothstep(half + soft + 2, half + soft + 4, d))
    level.keep_props_off(d < half + 0.3 * soft)  # no props on the tread
