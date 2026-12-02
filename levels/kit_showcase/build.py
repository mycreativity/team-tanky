"""kit_showcase: every kit landform and prop group once, with space between, for review.

A 1080 x 280 m strip of rolling grass (plain at 1.6 m with R1 swells), the sea along the
south edge. Each landform fills about one default view (130 m wide). Centres, for
screenshots (x, z):

    north row   hill (70, 75)        hill_bank (190, 80)      mud_low (310, 80)
                tree_group tall (430, 75)   tree_group dense (540, 80)   massif (680, 75)
    lee grove   four pines at the massif's west foot (650, 101), in its hill shadow: the sun
                clears the terrain 4 to 9 m up there, so trunks stand in shade, crowns in sun
    middle      path from the bay base to the massif base along z ~ 150, a spur round
                the south and west of hill_bank (240, 158) -> (130, 68); rock_outcrop inland (455, 192)
    coast       bay (70, 218) by the bay base; coast_slope x -40..165; beach x 140..315;
                coast_slope x 290..575 with a rock_outcrop at the waterline (360, ~236);
                cliff x 550..705 (9 m); coast_slope x 680..820
    bases       bay (70, 168), massif (680, 135)
    east        plateau (900, 80), 10 m, cliff edge, its ramp along the south face from the
                foot (850, 136) to the top (930, 108), a path from beside the massif base up it;
                gorge from the plateau top (922, 70) out through its east face (961, 88);
                stream from the gorge mouth to the sea (1000, 245), ford at (985, 160);
                beach x 820..1140
    sites       capture on the plateau top (888, 78) r 12.5, build_pad (748, 108) r 8,
                resource (955, 185) r 6

Build: Blender --background --factory-startup --python tools/blender/build_level.py -- kit_showcase
"""

import math

import numpy as np

from kit import landforms as lf
from level_lib import smoothstep

SIZE = (1080, 280)
ORIGIN = (0, 0)

PLAIN = 1.6
SEA = -6.0
BAY_BASE = (70.0, 168.0)
MASSIF_BASE = (680.0, 135.0)

HILL = (70.0, 75.0)
HILL_BANK = (190.0, 80.0)
MUD = (310.0, 80.0)
TREES_TALL = (430.0, 75.0)
TREES_DENSE = (540.0, 80.0)
MASSIF = (680.0, 75.0)
OUTCROP = (455.0, 192.0)
COAST_OUTCROP_X = 360.0
# Pines in the massif's lee (kind, x, z, scale), placed by hand where the bake's sun-clear
# height is 4 to 9 m (the Task 8 check: trunk in the hill shadow, crown in the sun).
LEE_GROVE = [("pine_tall_b", 648.5, 101.0, 0.95), ("pine_dense_a", 652.0, 96.0, 1.0),
             ("pine_tall_a", 646.5, 107.5, 0.9), ("pine_dense_c", 652.5, 107.0, 0.85)]
BAY = (70.0, 218.0)

# The east end (Task 1 of the island 01 level plan): a plateau with one ramp, a gorge out of
# it, a stream with a ford, and one site of each kind.
PLATEAU_OUTLINE = [(848, 62), (870, 44), (905, 40), (938, 50), (955, 75), (950, 105), (925, 118), (885, 120),
                   (855, 108), (843, 85)]
PLATEAU_HEIGHT = 10.0
PLATEAU_RAMP = ((850.0, 136.0), (930.0, 108.0), 10.0)
PLATEAU_PATH = [(700, 145), (760, 151), (812, 146)]  # then up the ramp's centre line
GORGE = [(922, 70), (942, 78), (961, 88)]
STREAM = [(956, 86), (975, 110), (985, 150), (990, 190), (1000, 245)]
FORD = (985.0, 160.0, 8.0)
SITES = [("capture", 888.0, 78.0, 12.5), ("build_pad", 748.0, 108.0, 8.0), ("resource", 955.0, 185.0, 6.0)]

PATH = [BAY_BASE, (120, 158), (175, 150), (235, 160), (300, 148), (375, 156), (450, 146), (520, 156),
        (585, 146), (640, 140), MASSIF_BASE]
# The spur keeps off hill_bank: round its south and west side (a path never climbs more than
# landforms.PATH_GRADE; over the hill it failed the build at the bank's scar).
SPUR = [(240, 158), (222, 140), (198, 128), (172, 124), (150, 112), (138, 92), (130, 68)]


def coast_z(x):
    """The coastline's z at x: a wandering curve, never straight."""
    return 226.0 + 10.0 * math.sin(x / 83.0 + 0.6) + 5.0 * math.sin(x / 37.0 + 1.3) + 2.0 * math.sin(x / 13.0 + 0.4)


def coast(x0, x1, step=30.0):
    n = max(2, int(math.ceil((x1 - x0) / step)) + 1)
    return [(x0 + (x1 - x0) * i / (n - 1), coast_z(x0 + (x1 - x0) * i / (n - 1))) for i in range(n)]


def build(level):
    # Plain with rolling swells (R1), then a rough sea behind the coastline; the coast
    # landforms below shape the shore itself.
    level.raise_grid(np.full(level.height.shape, PLAIN), "set")
    lf.swells(level, seed=11, amplitude=0.5)
    s = lf.polyline_distance(level, coast(-60, 820) + coast(850, 1140))
    level.raise_grid(SEA - SEA * smoothstep(-28, -1, s) + 2.6 * smoothstep(-2, 14, s), "min")

    # Patchwork in the grass (G1, G2): earth and dry grass patches of several sizes.
    lf.earth_patches(level, seed=101)

    # Bases first: cliff_wall keeps their start areas clear.
    level.base("bay", *BAY_BASE, 12)
    level.base("massif", *MASSIF_BASE, 12)

    # Coast, west to east.
    lf.coast_slope(level, coast(-40, 165), seed=21)
    lf.beach(level, coast(140, 315), seed=22)
    lf.coast_slope(level, coast(290, 575), seed=23)
    lf.cliff(level, coast(550, 705), 9.0, seed=24)
    lf.coast_slope(level, coast(680, 820), seed=25)
    lf.bay(level, *BAY, 38.0, seed=26)

    # North row.
    lf.hill(level, *HILL, rot=0.3, scale=1.0, seed=31)
    lf.hill_bank(level, *HILL_BANK, rot=0.75, scale=1.0, seed=32)  # bank faces south-east, towards the camera, the sun grazing it: a shaded hollow (R3)
    lf.mud_low(level, *MUD, rot=0.4, scale=1.0, seed=33)
    lf.massif(level, *MASSIF, seed=36)
    for i, (kind, x, z, sc) in enumerate(LEE_GROVE):
        if lf._free(level, x, z, 1.5):
            level.place(kind, x, z, 0.7 + 1.9 * i, sc, (0.97, 1.0, 0.96))

    # Paths before the prop groups: the groups placed after them keep off the treads.
    lf.path(level, PATH, 4.2, seed=41)
    lf.path(level, SPUR, 3.2, seed=42)

    lf.tree_group(level, *TREES_TALL, 14.0, "tall", seed=34)
    lf.tree_group(level, *TREES_DENSE, 13.0, "dense", seed=35)
    lf.rock_outcrop(level, *OUTCROP, seed=37)
    level_z = _waterline_z(level, COAST_OUTCROP_X)
    lf.rock_outcrop(level, COAST_OUTCROP_X, level_z, seed=38)

    # The east end: plateau, gorge, stream and ford, sites.
    lf.beach(level, coast(820, 1140), seed=27)
    plat = lf.plateau(level, PLATEAU_OUTLINE, PLATEAU_HEIGHT, [PLATEAU_RAMP], edge="cliff", seed=51)
    ramp = plat["ramps"][0]
    lf.path(level, PLATEAU_PATH + ramp[::8] + [ramp[-1]], 4.0, seed=52)
    lf.gorge(level, GORGE, depth=12.0, width=10.0, seed=53)
    lf.stream(level, STREAM, width=4.0, seed=54, fords=[FORD])
    for kind, x, z, r in SITES:
        level.site(kind, x, z, r)


def _waterline_z(level, x):
    """Where the ground first drops below the water going south at x."""
    z = 180.0
    while z < level.min_z + level.depth and level.sample_height(x, z) > 0.0:
        z += 0.25
    return z
