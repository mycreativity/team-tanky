"""vignette: a small, densely composed piece of land for reviewing the look against the board.

About 150 x 100 m of composed land filling the default review view, packed at the density of
the board's middle (its layout was read off the board and moved where the kit needs room):
the sea in the top corners and a headland between them; a beach on the left, grass running
down to the water with coast rocks at the waterline on the right; a ridge on the headland
with a few tall pines; five dense pine groups with bushes at their edges; two granite tors
with stones around them; a muddy low with standing water in the middle; a hill whose flank
breaks open into an eroded bank facing the low; a winding path; bare earth patches; and
gentle swells (R1) under all of it. The two bases (and the bay and the massif they need) lie
south of the review frame; the level exists for review shots and keeps the level check
passing.

Review view (the board's framing: sea in the top corners, the muddy low in the middle, trees
and rocks around it):

    tools/screenshot.sh "level=vignette&view=170,124,130" vignette.png
    (in a browser, on the owner's server: http://localhost:8000/?level=vignette&view=170,124,130)

At that view the frame shows x ~ 105..235 at the bottom (84..256 at the top), z ~ 62..163.
Where things are (x, z; the camera looks north, along -z):

    coast       sea north and west of the coastline points COAST; beach on the left,
                grass coast with coast rocks at x = 231 on the right
    ridge       (178, 84) on the headland, tall pines on its crest
    pines       dense groups (124, 116), (150, 160), (222, 156), (148, 84) and (199, 169)
    tors        (222, 122) and (110, 150)
    mud low     (170, 124)
    path        from the bay base past the low's east side and the bank hill's foot to the
                coast at the top left; a branch east of the low, round the massif's west foot to
                the massif base
    bank hill   (204, 101), the bank on its south-east flank, facing the camera and mostly
                in shade (a dark hollow with grey rock, as on the board)
    bases       bay (98, 214) by the bay (62, 182); massif (262, 292) south of the massif
                (262, 232); both outside the frame

Build: Blender --background --factory-startup --python tools/blender/build_level.py -- vignette
"""

import numpy as np

from kit import landforms as lf
from level_lib import smoothstep

SIZE = (340, 320)
ORIGIN = (0, 0)

PLAIN = 2.4  # high enough that swells plus the mud floor stay well above the water (0.3 m)
SEA = -6.0
BAY_BASE = (98.0, 214.0)
BAY = (62.0, 182.0)
MASSIF_BASE = (262.0, 292.0)
MASSIF = (262.0, 232.0)

# The coastline from the east, along the top and down the west (the land on the left).
COAST = [(380, 102), (330, 98), (290, 90), (255, 82), (232, 86), (212, 74), (186, 62), (160, 64),
         (138, 74), (118, 88), (100, 106), (86, 130), (74, 160), (66, 200), (60, 250), (56, 340)]
COAST_ROCK_X = 231.0

RIDGE = (178.0, 84.0)
# Tall pines on the ridge's crest (kind, dx, dz, scale), by hand.
RIDGE_PINES = [("pine_tall_a", -7.0, -2.0, 1.0), ("pine_tall_b", -1.0, -5.0, 1.05), ("pine_tall_c", 5.0, -1.0, 0.95),
               ("pine_tall_b", -2.5, 3.5, 0.9), ("pine_tall_a", 9.5, 3.5, 0.85)]
PINES = [((124.0, 116.0), 11.5, 82), ((150.0, 160.0), 9.0, 83), ((222.0, 156.0), 8.5, 84), ((148.0, 84.0), 7.5, 89),
         ((199.0, 169.0), 7.0, 90)]
TORS = [((222.0, 122.0), 85), ((110.0, 150.0), 86)]
MUD = (170.0, 124.0)
BANK_HILL = (204.0, 101.0)

# The path winds from the bay base past the low and over the bank hill's foot to the coast;
# a branch leaves it east of the low for the massif base.
PATH = [BAY_BASE, (125, 195), (168, 174), (186, 152), (190, 132), (184, 113), (168, 100), (148, 96),
        (128, 92), (110, 100)]
# The branch goes round the massif's west foot (over it, it ran down the rock face).
BRANCH = [(190, 134), (208, 139), (228, 148), (236, 166), (224, 190), (212, 218), (213, 252), (226, 280), (246, 291),
          MASSIF_BASE]


def waterline_z(level, x, z0=140.0):
    """Where the ground first drops below the water going north from (x, z0)."""
    z = z0
    while z > level.min_z and level.sample_height(x, z) > 0.0:
        z -= 0.25
    return z


def build(level):
    # Plain with rolling swells (R1) everywhere, then the sea beyond the coastline.
    level.raise_grid(np.full(level.height.shape, PLAIN), "set")
    lf.swells(level, seed=7, amplitude=0.55)
    s = lf.polyline_distance(level, COAST)
    level.raise_grid(SEA - SEA * smoothstep(-28, -1, s) + 2.6 * smoothstep(-2, 14, s), "min")

    # Bare earth and dry grass patches (G1, G2) first; the landforms paint over them.
    lf.earth_patches(level, seed=71, cover=0.3, dry=0.18)

    # Bases first: cliff_wall keeps their start areas clear.
    level.base("bay", *BAY_BASE, 12)
    level.base("massif", *MASSIF_BASE, 12)

    # Coast: grass to the water on the right, a beach from the headland down the west.
    lf.coast_slope(level, COAST[:8], seed=72)
    lf.beach(level, COAST[6:], seed=73)
    lf.bay(level, *BAY, 30.0, seed=74)

    # Shapes.
    lf.hill(level, *RIDGE, rot=0.2, scale=0.42, seed=75)
    lf.hill_bank(level, *BANK_HILL, rot=0.75, scale=0.68, seed=76)  # bank faces south-east, towards the camera, the sun grazing it: a shaded hollow (R3)
    lf.mud_low(level, *MUD, rot=1.45, scale=0.62, seed=77)
    lf.massif(level, *MASSIF, seed=78)

    # Paths before the groups: the groups placed after them keep off the treads.
    lf.path(level, PATH, 3.4, seed=79)
    lf.path(level, BRANCH, 3.0, seed=88)

    for (x, z), seed in TORS:
        tor = lf.rock_outcrop(level, x, z, seed=seed)
        assert not tor["coast"], f"the tor at ({x}, {z}) must stand inland"
    rocks = lf.rock_outcrop(level, COAST_ROCK_X, waterline_z(level, COAST_ROCK_X), seed=81)
    assert rocks["coast"], "the coast rocks must stand at the waterline"
    for (x, z), radius, seed in PINES:
        lf.tree_group(level, x, z, radius, "dense", seed=seed)
    for i, (kind, dx, dz, sc) in enumerate(RIDGE_PINES):
        level.place(kind, RIDGE[0] + dx, RIDGE[1] + dz, 0.9 + 1.7 * i, sc, lf._tint(lf.Rand(87, i), 0.07))

