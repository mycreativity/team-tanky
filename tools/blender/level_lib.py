"""The level pipeline's library: a hand-built level as numpy grids, the stamp API the kit
landforms write through, and the exporter that writes a level folder in the format of
src/world/level.js (read that file's header for the format; this file follows it exactly).

Pure Python with numpy and zlib, no bpy: it runs inside Blender (the canonical build,
tools/blender/build_level.py) and in any Python with numpy.

Coordinates: metres, Y up, x east, z south (the camera looks along -z). A grid node (ix, iz)
sits at (min_x + ix * cell, min_z + iz * cell); a grid over a level of width W has
W / cell + 1 nodes along x (the same along z). Grids are numpy arrays indexed [iz, ix].

    level = Level(name, origin=(min_x, min_z), size=(width, depth), sun=(x, y, z))
    level.height         float64 (nz, nx), metres, 0.5 m cell, starts at 0
    level.ground         float64 (nz, nx, 8), 0.5 m cell, weights in GROUND order, starts as
                         grass 1; any non-negative weights, normalised to 255 at export
    level.props, level.decals, level.bases   lists of dicts, in the order they were added

Stamps (each touches the nodes within `radius` of (x, z) only):
    level.raise_(fn, x, z, radius, mode)      fn(dx, dz) -> metres; modes 'add' (height += v),
                                              'max', 'min' (keep the higher or lower of the
                                              height and v) and 'set' (height = v)
    level.paint(channel, fn, x, z, radius, mode)
                                              fn(dx, dz) -> weight w, clipped to 0..1; 'add'
                                              (the default) lays the channel over the ground
                                              with opacity w: ground = ground * (1 - w) +
                                              channel * w, so w = 1 replaces the texel; 'set'
                                              makes the channel's share exactly w, the other
                                              channels sharing 1 - w in their proportions
                                              (grass takes it when they are all 0)
    `fn` is called once per stamp with numpy arrays dx, dz (offsets of the nodes from (x, z),
    in metres) and must be vectorised (numpy functions, not math.*); a scalar result is
    broadcast. Where it returns NaN the node is left alone, so a stamp can have any shape
    inside its radius.
    level.raise_grid(values, mode), level.paint_grid(channel, w, mode)
                                              the same over the whole grid, from (nz, nx) arrays
                                              (NaN = leave alone); level.grid_xz() gives the
                                              node coordinates for building them
    distance_to(mask, cell, cap)              metres from every node to the nearest True node
                                              of a mask (e.g. level.height < 0 for the sea)
    level.add_path_direction(tx, tz, w)       which way a worn path runs, for the path texture's
                                              streaks: (nz, nx) arrays of the direction (tx, tz)
                                              and a weight 0..1 (NaN or 0 = no path here); paths
                                              add up. Exported as path_dir.png (see below)
    level.keep_props_off(mask)                no props on these nodes ((nz, nx) bool): the tread of a
                                              path. Props already there whose footprint touches the
                                              mask are removed; place() refuses new ones (returns
                                              None), fill_detail included
    level.add_path_check(line, name)          a path's centre line ((N, 2), 1 m spacing), checked
                                              again on the final height at export (PATH_MAX_GRADE)
    level.place(kind, x, z, rot, scale, tint=None)   a prop; rot in radians about Y. Its y is
                                              the ground under it, sampled again at export from
                                              the exported height grid (bilinear, as
                                              sampleHeight in level.js does), so stamps after
                                              place() never leave a prop floating or sunk
    level.decal(kind, x, z, rot, w, d)        a decal w x d metres, rot in radians about Y
    level.base(kind, x, z, start_radius)      'bay' or 'massif', exactly one of each
    level.view = (x, z, width)                the opening view (optional; level.json "view")
    level.site(kind, x, z, r)                 a place kept for gameplay still being designed
                                              (SITE_KINDS: build_pad, capture, resource): the
                                              ground within r levelled (slope 0 inside, blending
                                              back out beyond r), props kept off it but for
                                              fill_detail's small detail (keep_props_off with
                                              small=False), recorded for level.json "sites";
                                              the export checks the slope within r again on the
                                              final height (at most SITE_MAX_SLOPE)
    level.add_ramp_check(line, name)          a ramp's centre line ((N, 2)), checked again on the
                                              final height and paint at export: drivable by the
                                              navigation's rule (nav_rule) all the way up

Steps after build (tools/blender/build_level.py runs them in this order):
    level.erode()          the global wear pass after the stamps (see _Erosion)
    level.fill_detail()    the small detail by rule (see "Detail" below)
    level.bake()           bake.png from the terrain alone: sun visibility, sky visibility,
                           sun-clear height (bake_visibility)
    level.export(folder)   writes level.json, height.u16, ground_a.png, ground_b.png,
                           bake.png, shore.png, props.json, decals.json, and path_dir.png
                           when add_path_direction was called

The sun-clear height (bake.png B) is stored in steps of BAKE_CLEAR_STEP, so it holds 0 to
255 * BAKE_CLEAR_STEP metres. bake() raises ValueError, naming the place, when the
terrain casts a deeper sun shadow than that (it would be clipped, and props there lit inside
the shadow); bake_clear_max records the largest value and where it is.

Navigation's rule in numpy (nav_rule): the tests of src/world/navgrid.js, except at the coast.
Sea: the node lies in a navigation cell (NAV_CELL, nearest node) of a body of water that reaches
the open sea (blocked whole here; since issue #34 navgrid.js blocks only the part deeper than
MAX_SHORE_DEPTH and drives its shore, so this rule is the stricter one there), found on navigation's own grid exactly as navgrid.js does (cells below
NAV_WATER_LEVEL joined side to side; a body reaches the sea when one of its nodes is open
sea, as the shore map counts it; every inland body, a mire's pools and a stream alike, is
drivable, slowly). Slope and rock on the node itself: the height box-smoothed over +-NAV_SMOOTH_HALF
metres (by central differences NAV_SLOPE_HALF metres either side) steeper than
NAV_MAX_SLOPE, or rock weight above NAV_ROCK_LIMIT of 255. The export uses it on the ramp
checks, so a plateau ramp is never silently undrivable.

Path direction (path_dir.png, optional; src/world/path_dir.js reads it): the directions given
to add_path_direction are summed as doubled-angle vectors w * (cos 2a, sin 2a) (a and a + pi
are the same: a rut has no front and back, and two paths meeting do not cancel), blurred over
PATH_DIR_BLUR metres, divided by the blurred weight, and written on a 1 m grid: R, G =
128 + 127 * vector, B = 255 * weight (the blurred weight, at most 1), A = 255.

Prop footprints (PROP_FAMILIES): the radius written to props.json is the family's radius at
scale 1 times the prop's scale; trees and rock formations block the tank (radius +
TANK_RADIUS), the rest does not (the same rule as propBlocks in level.js).

Multi-boulder kinds (COLLIDERS): a rock pile is far from round (rock_tor_a is about 21 x 12 m),
so props of these kinds also get "colliders" in props.json: [[dx, dz, r], ...] at scale 1 in
the prop's own frame (level.js turns them by rot and scales them; navgrid blocks each circle +
TANK_RADIUS). Their "radius" is then the bounding radius of those circles times scale, not the
family's. The table is printed by `tools/blender/kit/rocks.py -- --colliders` (the rocks rebuilt
from CC0 scans, December 2026), from the same geometry it exports: every boulder of a pile
carries its own _PART number, so per part the x/z bounding circle of its vertices is taken
(the foot stones, which do not block, and boulders resting on others, lowest vertex above 0,
are left out), the closest pairs merged into enclosing circles until at most 6 remain (cliff
pieces: their long wall masses are first cut into slabs along the long axis, one circle per
slab, so no circle reaches far out in front of the face; at most 8 remain), and the radii inset
to 0.85 so the tank may brush the rounded flanks. Re-measure when the models
change; levels built before the change keep the old circles in props.json until rebuilt.

    family        radius at scale 1   blocks   footprint it stands for
    pine_         0.5 m               yes      the trunk (crowns overhang, the tank passes under)
    rock_tor_     4.0 m               yes      granite pile (but see COLLIDERS)
    rock_coast_   3.0 m               yes      coastal rock (but see COLLIDERS)
    cliff_        5.0 m               yes      cliff piece of a steep face (but see COLLIDERS)
    massif_       8.0 m               yes      one authored rock massif (but see COLLIDERS)
    bush_         0.9 m               no       bush, about 1.8 m across
    boulder_      0.8 m               no       loose boulder, 1 to 2 m
    stone_        0.3 m               no
    tuft_         0.3 m               no
    pebbles_      0.2 m               no
    rubble_       0.5 m               no
    scrap_        2.2 m               no       a wreck (scrap_car, scrap_heap): a loose prop, tanks drive over it
    hut_          3.5 m               yes      the fisherman's hut (but see COLLIDERS)
    ruin_         3.2 m               yes      the signal tower ruin (COLLIDERS)
    bridge_       11 m (half length)  no       the old bridge: its deck is a raised strip of ground;
                                               placed with lift so its deck draws above that strip

Detail (fill_detail, Task 8): everything recognisable as a shape is placed by the level
script; inside those shapes this pass adds the small things by fixed rules, in this order:
    K4  loose stones around every rock pile and boulder on land, densest at the foot;
    C1  small bushes (scale 0.45 to 0.8) near grown trees and rock piles;
    C2  grass tufts in small clusters at grass/earth edges and along paths (where grass and
        bare ground meet), and sparse ones in open grass;
    C3  pebbles and small dark stones on earth and paths;
    C4  wherever a 17.5 x 17.5 m window of open land (above 0.45 m, not rock, slope below 0.9),
        scanned every 2.5 m, is still empty, a cluster of tufts (or pebbles on bare ground)
        in it: every 20 x 20 m square at any offset then holds a prop.
Tufts, pebbles and stones carry "detail": true in props.json (the game draws them near the
camera only and they cast no shadow); the bushes are ordinary props. Nothing lands on water,
on steep rock or inside another prop's footprint. Randomness comes from hashes of the grid
cell and a salt per rule, so the result is the same on every run.

Determinism: nothing here reads the clock or an unseeded random source; files are written
with fixed key order, fixed rounding and PNGs without metadata chunks, compressed with zlib
level 9 and the Up filter on every row, so building twice gives byte-identical files (with
the same zlib; Blender's is canonical).
"""

import json
import math
import os
import struct
import zlib

import numpy as np

LEVEL_FORMAT = "wolfram-valley-level"
LEVEL_VERSION = 1
GROUND = ["grass", "grass_dry", "earth", "path", "mud", "sand", "sand_wet", "rock"]

HEIGHT_CELL = 0.5
HEIGHT_STEP = 0.01
GROUND_CELL = 0.5
BAKE_CELL = 0.5
BAKE_CLEAR_STEP = 0.1
SHORE_CELL = 1.0
SHORE_UNIT = 0.5  # metres per unit of shore.png
PATH_MAX_GRADE = 0.2  # along a path's centre line over PATH_GRADE_RUN metres, on the exported height
PATH_GRADE_RUN = 4.0
PATH_DIR_CELL = 1.0  # path_dir.png
PATH_DIR_BLUR = 1.5  # metres, half-width of each of the two box passes over the direction vectors
SEA_LEVEL = 0.0  # the water surface; the shore map's waterline is where the ground crosses it
OPEN_SEA_CORE = 6.0  # metres from land: water this far out, joined to the level's edge, is the open sea

# Navigation's rule (src/world/navgrid.js), for the build-time checks (nav_rule).
NAV_CELL = 2.0  # metres, navigation's grid (NAV_CELL)
NAV_WATER_LEVEL = 0.3  # ground lower than this is water
NAV_MAX_SLOPE = 0.95  # MAX_SLOPE_TAN: the steepest drivable smoothed slope
NAV_SMOOTH_HALF = 2.0  # metres, half the width of the smoothing box
NAV_SLOPE_HALF = 1.0  # metres either side of the node for the central differences
NAV_ROCK_LIMIT = 127  # rock weight (of 255) above which the ground blocks

SITE_KINDS = ("build_pad", "capture", "resource")
SITE_MAX_SLOPE = 0.1  # tangent: the steepest a site may be within its radius, on the final height
SITE_BLEND = 1.0  # metres beyond r that stay level before the blend back to the ground

DEFAULT_SUN = (0.62, 0.40, -0.67)  # towards the sun; normalised on export

# The bake (bake_visibility). The sun disk's angular width: the penumbra spans this angle,
# centred on the sun's elevation (about 3 degrees: a soft, painted shadow edge).
SUN_SOFT_ANGLE = math.radians(3.0)
SKY_DIRECTIONS = 16
SKY_RADIUS = 40.0  # metres; terrain further away does not darken the sky term
SKY_FADE = 0.5  # occluders fade out between SKY_FADE * SKY_RADIUS and SKY_RADIUS
# Distances (metres) sampled along each sky direction: every half metre near, sparser far.
SKY_DISTANCES = (0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 7.5, 9.0, 11.0, 13.0, 15.5, 18.0,
                 21.0, 24.5, 28.0, 32.0, 36.0, 40.0)
# Occlusion gain, tuned on test_patch (G of 255): open plain 251 to 255, the 0.8 m mud low
# about 213, the lower flank of the 12 m hill about 194, the foot of the 14 m massif about 156.
SKY_GAIN = 3.5
# Every sky sample is lowered by this many metres, so the height file's 0.01 m steps do not
# draw faint contour lines into the sky term of a plain (they reached 10 of 255 without it).
SKY_TOLERANCE = 0.02

TREES = ("pine_", "palm_")  # the tree kinds, as src/world/level.js isTreeKind
# family prefix -> (radius in metres at scale 1, blocks); see the table in the header.
PROP_FAMILIES = {
    "pine_": (0.5, True),
    "rock_tor_": (4.0, True),
    "rock_coast_": (3.0, True),
    "cliff_": (5.0, True),
    "massif_": (8.0, True),
    "bush_": (0.9, False),
    "boulder_": (0.8, False),
    "stone_": (0.3, False),
    "tuft_": (0.3, False),
    "pebbles_": (0.2, False),
    "rubble_": (0.5, False),
    "scrap_": (2.2, False),
    "hut_": (3.5, True),
    "ruin_": (3.2, True),
    "bridge_": (11.0, False),  # half its length: only the footprint keep_props_off and erode see
    # island_04's props (kit/desert.py, #217)
    "palm_": (0.5, True),
    "house_": (5.4, True),
    "lighthouse": (3.5, True),
    "watchtower_": (4.3, True),
    "shipwreck": (15.2, True),
    "pier_": (9.1, True),
}

# kind -> [(dx, dz, r), ...] at scale 1; see "Multi-boulder kinds" in the header.
COLLIDERS = {
    "rock_tor_a": [(-7.3, -0.4, 3.3), (-2.9, 1.5, 3.7), (0.3, -3.3, 3.3), (0.7, 1.2, 4.1), (3.5, -0.2, 2.9),
                   (6.9, 0.8, 3.2)],
    "rock_tor_b": [(-4.4, -0.2, 3.4), (-0.7, -1.6, 3.2), (-0.6, 2.5, 1.9), (2.4, -2.8, 2.0), (3.3, 0.8, 3.0),
                   (6.1, 0.3, 1.6)],
    "rock_tor_c": [(-6.4, -0.6, 1.4), (-3.7, 0.3, 3.1), (0.2, 2.8, 3.1), (0.4, -0.7, 3.6), (0.9, -3.4, 2.2),
                   (3.5, -0.2, 3.1)],
    "rock_coast_a": [(-5.0, 3.2, 1.2), (-2.5, -1.2, 1.7), (-0.0, -0.1, 2.3), (1.2, 2.1, 1.3), (3.5, -0.9, 1.8)],
    "rock_coast_b": [(-3.1, -2.1, 1.1), (-0.0, 0.5, 1.9), (2.6, 1.1, 1.5)],
    "cliff_a": [(-5.6, 1.1, 1.4), (-3.3, 1.9, 1.0), (-2.7, -0.1, 3.5), (-1.2, 2.5, 1.0), (2.6, -0.6, 3.3)],
    "cliff_b": [(-4.9, 2.0, 1.1), (-3.4, 1.8, 1.2), (-2.3, -0.1, 2.9), (2.4, -0.2, 3.1), (3.6, 0.2, 2.2)],
    "cliff_c": [(-4.8, 1.2, 2.7), (-3.3, 1.1, 3.5), (-2.8, 0.1, 2.7), (3.5, -0.9, 3.8), (5.7, 2.4, 1.6)],
    "cliff_corner_a": [(-7.8, -0.8, 2.4), (-4.6, -0.9, 2.5), (-3.4, -0.8, 3.9), (0.0, -5.3, 2.3), (1.8, -0.0, 3.7),
                       (3.1, -6.1, 2.4), (3.6, 3.5, 1.4)],
    "cliff_top_a": [(-6.6, -0.9, 1.2), (-5.8, 0.2, 1.0), (-3.6, 0.1, 2.3), (-1.1, -0.0, 2.3), (1.7, -0.8, 1.9),
                    (3.3, 0.1, 1.8), (5.9, 0.2, 1.9)],
    "cliff_big_a": [(-10.8, -1.9, 2.9), (-9.8, 1.0, 3.7), (-3.4, 1.3, 2.9), (-2.7, -0.5, 4.3), (2.7, -0.8, 4.4),
                    (5.5, -0.5, 3.4), (8.5, -0.5, 3.5), (11.0, 1.0, 3.1)],
    "cliff_big_b": [(-8.5, 0.6, 3.8), (-4.9, -0.2, 3.8), (-2.2, 2.4, 2.0), (-1.4, -0.6, 3.7), (2.3, 1.8, 2.4),
                    (3.8, -1.4, 3.4), (4.6, 0.9, 3.7), (9.1, 1.0, 3.5)],
    "massif_a": [(-9.2, 0.0, 3.3), (-6.4, 5.7, 3.9), (-5.5, -2.2, 3.3), (-2.5, -0.5, 5.1), (-0.6, -1.9, 3.9),
                 (4.5, -1.5, 3.9), (6.4, 3.9, 4.9), (9.8, -0.2, 5.1)],
    "massif_b": [(-7.8, 0.5, 4.4), (-5.1, -2.6, 3.0), (-4.1, 5.6, 3.6), (-0.8, -3.5, 2.3), (0.8, -0.1, 5.1),
                 (1.3, -2.0, 4.8), (7.3, 1.0, 4.3), (11.7, 1.1, 2.2)],
    "massif_small": [(-5.2, -0.1, 2.2), (-4.4, 4.1, 2.3), (-3.4, 1.2, 3.0), (-2.8, -3.2, 2.5), (-1.0, 5.5, 2.4),
                     (1.7, 0.1, 3.2), (3.4, -2.4, 3.5), (4.2, 2.3, 2.5)],
    # The fisherman's hut (props.py): two circles over its 6 x 4.4 m walls, by hand (the loose
    # planks, the crate and the rope do not block).
    "hut_fisher": [(-1.5, 0.0, 2.0), (1.5, 0.0, 2.0)],
    # The woodcutter's hut (props.py): the log cabin (4.6 x 3.8 m, logs past the corners) and
    # the lean-to with the woodpile on its east end; the yard clutter does not block.
    "hut_woodcutter": [(-1.3, 0.0, 2.0), (1.0, 0.0, 2.0), (3.3, 0.0, 1.6)],
    # The signal tower ruin (structures.py, ruin_tower.json): one circle over its 5 x 5 m walls.
    "ruin_tower": [(0.0, 0.0, 3.2)],
    # island_04's props: the colliders of assets/models/<kind>.json (kit/desert.py SPEC; tests/desert_kit.test.js compares them).
    "house_adobe_a": [(-1.2, 0.0, 3.3), (1.2, 0.0, 3.3), (-3.4, -2.4, 1.2), (3.4, -2.4, 1.2), (-3.4, 2.4, 1.2), (3.4, 2.4, 1.2)],
    "house_adobe_b": [(0.0, 0.0, 3.4), (-2.4, -2.4, 1.2), (2.4, -2.4, 1.2), (-2.4, 2.4, 1.2), (2.4, 2.4, 1.2)],
    "house_adobe_ruin": [(-1.2, 0.0, 3.3), (1.2, 0.0, 3.3), (-3.4, -2.4, 1.2), (3.4, -2.4, 1.2), (-3.4, 2.4, 1.2), (3.4, 2.4, 1.2)],
    "lighthouse": [(0.0, 0.0, 3.5)],
    "watchtower_ruin": [(0.0, 0.0, 4.3)],
    "shipwreck": [(-12.5, 0.0, 2.7), (-9.0, 0.0, 3.6), (-5.0, 0.0, 3.7), (-1.0, 0.0, 3.3), (3.0, 0.0, 3.6), (7.0, 0.0, 3.5),
                  (10.5, 0.0, 2.8), (13.3, 0.0, 1.6)],
    "pier_old": [(-7.5, 0.0, 1.6), (-5.0, 0.0, 1.6), (-2.5, 0.0, 1.6), (0.0, 0.0, 1.6), (2.5, 0.0, 1.6), (5.0, 0.0, 1.6), (7.5, 0.0, 1.6)],
}

# fill_detail (see "Detail" in the header).
DETAIL_SEED = 0x5EED8
DETAIL_MIN_HEIGHT = 0.45  # metres; below this the ground is water or wet shore
DETAIL_MAX_SLOPE = 0.9  # tangent; steeper ground gets no tufts or pebbles
DETAIL_TUFTS = ("tuft_a", "tuft_b", "tuft_c")
DETAIL_STONES = ("stone_a", "stone_b", "stone_c")
DETAIL_PEBBLES = ("pebbles_a", "pebbles_b")
DETAIL_BUSHES = ("bush_a", "bush_b", "bush_c")
DETAIL_TUFT_SPACING = 2.5  # metres between tuft cluster candidates
DETAIL_BARE_SPACING = 3.5  # metres between pebble candidates
DETAIL_EMPTY = 20.0  # C4: no empty square of this size on open land
DETAIL_EMPTY_CELL = 2.5  # metres; the C4 occupancy grid and the step of its window scan
DETAIL_EMPTY_OPEN = 0.6  # a window counts as open land when this share of its nodes is
DETAIL_EMPTY_PASSES = 3  # scans of the windows; a window refused in one is tried again

# erode (see _Erosion).
ERODE_SEED = 0xE20DE
ERODE_SOFTEN = 0.7  # share of the way to the 1.5 m mean where stamps overlap
ERODE_FACE = 0.95  # tangent; steeper faces are not softened
ERODE_FLOW_PASSES = 48  # metres of flow path the catchment follows
ERODE_RILL_CELLS = 8.0  # catchment (1 m cells) where a rill starts
ERODE_RILL_CUT = 0.06  # metres a rill cuts into a slope (twice on a face)
ERODE_ROCK_MAX = 0.45  # the largest rock share erode's paint leads to (rock blocks above 0.5)

BASE_KINDS = ("bay", "massif")
FILES = ("level.json", "height.u16", "ground_a.png", "ground_b.png", "bake.png", "shore.png",
         "props.json", "decals.json")


def prop_family(kind):
    """(radius at scale 1, blocks) for a prop kind, by its prefix; ValueError if unknown."""
    for prefix, spec in PROP_FAMILIES.items():
        if kind.startswith(prefix):
            return spec
    raise ValueError(f"unknown prop kind {kind!r} (known families: {', '.join(PROP_FAMILIES)})")


def smoothstep(a, b, x):
    """0 below a, 1 above b, smooth between; works on numpy arrays and numbers."""
    t = np.clip((np.asarray(x, dtype=np.float64) - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def rotate(dx, dz, rot):
    """Offsets (dx, dz) turned by -rot about Y, into the frame of a stamp turned by rot."""
    c, s = math.cos(rot), math.sin(rot)
    return c * dx - s * dz, s * dx + c * dz


def _cells(size, cell, what):
    n = size / cell
    if abs(n - round(n)) > 1e-9:
        raise ValueError(f"size {size} m is not a whole number of {what} cells ({cell} m)")
    return int(round(n)) + 1


def _num(v, digits=4):
    """A JSON number with fixed rounding; whole numbers are written without a fraction."""
    r = round(float(v), digits)
    if r == 0:
        return 0
    return int(r) if r == int(r) and abs(r) < 1e15 else r


class Level:
    def __init__(self, name, origin, size, sun=DEFAULT_SUN):
        self.name = str(name)
        self.min_x, self.min_z = float(origin[0]), float(origin[1])
        self.width, self.depth = float(size[0]), float(size[1])
        if not (self.width > 0 and self.depth > 0):
            raise ValueError("size must be above 0")
        l = math.sqrt(sum(c * c for c in sun))
        if l == 0:
            raise ValueError("sun must not be zero")
        self.sun = tuple(c / l for c in sun)
        self.nx = _cells(self.width, HEIGHT_CELL, "height")
        self.nz = _cells(self.depth, HEIGHT_CELL, "height")
        _cells(self.width, SHORE_CELL, "shore")
        _cells(self.depth, SHORE_CELL, "shore")
        self.height = np.zeros((self.nz, self.nx), dtype=np.float64)
        self.ground = np.zeros((self.nz, self.nx, len(GROUND)), dtype=np.float64)
        self.ground[:, :, 0] = 1.0
        self.bake_rgba = None
        self.path_dir = None  # (nz, nx, 3): summed w * cos 2a, w * sin 2a, w (add_path_direction)
        self.no_props = None  # (nz, nx) bool: nodes props keep off (keep_props_off)
        self.no_big_props = None  # (nz, nx) bool: nodes ordinary props keep off, small detail allowed (sites)
        self.path_checks = []  # (name, centre line) re-checked at export (add_path_check)
        # Which local height stamps changed each node (erode() softens where two overlap):
        # the window of the last stamp that changed it, and how often that window changed.
        self.stamp_hits = np.zeros((self.nz, self.nx), dtype=np.int16)
        self._stamp_last = np.full((self.nz, self.nx), -1, dtype=np.int32)
        self._stamp_ids = {}
        self._next_id = 1  # prop ids: ascending, never reused (props can be removed)
        self.props = []
        self.decals = []
        self.bases = []
        # fn(kind, x, z, scale, tint) -> (kind, scale, tint), or None to refuse the spot: lets a level
        # dress fill_detail's props to the ground they land on (island_04's desert); None = as the rules say.
        self.detail_rule = None
        self.camera = None  # "behind": each side looks from behind its own start, level.json "camera" (optional)
        self.field = None  # (min_x, max_x, min_z, max_z): the drivable rectangle, level.json "field" (optional)
        self.ground_contrast = None  # {channel: 0..2}: the texture's contrast on this level, level.json "groundContrast" (optional)
        self.ground_rule = None  # fn(ground bytes (nz, nx, 8)) -> the bytes to export: a last repaint (optional)
        self.ground_colors = None  # {channel: "#rrggbb"}: this level's own flat colours, level.json "groundColors" (optional)
        self.view = None  # the opening view (x, z, width), exported as level.json "view"
        self.zoom = None  # (closest, widest) metres of view width on this level, level.json "zoom" (optional)
        self.sites = []  # {kind, x, z, r}, exported sorted as level.json "sites" (site())
        self.ramp_checks = []  # (name, centre line) re-checked at export (add_ramp_check)
        self.bake_clear_max = None  # (metres, x, z): the largest sun-clear height, set by bake()

    # -- grids -------------------------------------------------------------

    def grid_xz(self):
        """(X, Z): (nz, nx) arrays with the coordinates of the height and ground nodes."""
        xs = self.min_x + np.arange(self.nx) * HEIGHT_CELL
        zs = self.min_z + np.arange(self.nz) * HEIGHT_CELL
        return np.meshgrid(xs, zs)

    def inside(self, x, z):
        return self.min_x <= x <= self.min_x + self.width and self.min_z <= z <= self.min_z + self.depth

    def _window(self, x, z, radius):
        """Slices of the nodes within the square around (x, z), the offsets dx, dz of those
        nodes and the mask of the ones within the radius; None if none lie in the level."""
        if not radius > 0:
            raise ValueError("radius must be above 0")
        c = HEIGHT_CELL
        i0 = max(0, math.ceil((x - radius - self.min_x) / c - 1e-9))
        i1 = min(self.nx - 1, math.floor((x + radius - self.min_x) / c + 1e-9))
        j0 = max(0, math.ceil((z - radius - self.min_z) / c - 1e-9))
        j1 = min(self.nz - 1, math.floor((z + radius - self.min_z) / c + 1e-9))
        if i0 > i1 or j0 > j1:
            return None
        dx = self.min_x + np.arange(i0, i1 + 1) * c - x
        dz = self.min_z + np.arange(j0, j1 + 1) * c - z
        DX, DZ = np.meshgrid(dx, dz)
        within = DX * DX + DZ * DZ <= radius * radius
        return (slice(j0, j1 + 1), slice(i0, i1 + 1)), DX, DZ, within

    @staticmethod
    def _eval(fn, DX, DZ):
        v = np.asarray(fn(DX, DZ), dtype=np.float64)
        return np.broadcast_to(v, DX.shape)

    @staticmethod
    def _apply_height(target, v, mask, mode):
        if mode == "add":
            target[mask] += v[mask]
        elif mode == "max":
            target[mask] = np.maximum(target[mask], v[mask])
        elif mode == "min":
            target[mask] = np.minimum(target[mask], v[mask])
        elif mode == "set":
            target[mask] = v[mask]
        else:
            raise ValueError(f"unknown height mode {mode!r} (add, max, min, set)")

    @staticmethod
    def _apply_paint(target, k, w, mask, mode):
        a = np.clip(w[mask], 0.0, 1.0)[:, None]
        g = np.clip(target[mask], 0.0, None)
        if mode == "add":
            g = g * (1.0 - a)
            g[:, k] += a[:, 0]
        elif mode == "set":
            g[:, k] = 0.0
            rest = g.sum(axis=1, keepdims=True)
            g[rest[:, 0] <= 0, 0] = 1.0  # nothing else there: the rest is grass
            g = g / np.maximum(g.sum(axis=1, keepdims=True), 1e-300) * (1.0 - a)
            g[:, k] += a[:, 0]
        else:
            raise ValueError(f"unknown paint mode {mode!r} (add, set)")
        target[mask] = g

    @staticmethod
    def _channel(channel):
        if isinstance(channel, str):
            if channel not in GROUND:
                raise ValueError(f"unknown ground {channel!r} (known: {', '.join(GROUND)})")
            return GROUND.index(channel)
        if not 0 <= int(channel) < len(GROUND):
            raise ValueError(f"ground channel {channel} out of range")
        return int(channel)

    def raise_(self, fn, x, z, radius, mode="add"):
        """Height stamp: fn(dx, dz) -> metres on every node within radius of (x, z)."""
        win = self._window(x, z, radius)
        if win is None:
            return
        sl, DX, DZ, within = win
        v = self._eval(fn, DX, DZ)
        mask = within & np.isfinite(v)
        target = self.height[sl]
        before = target.copy()
        self._apply_height(target, v, mask, mode)
        self._count_stamp(sl, before, target)

    def _count_stamp(self, sl, before, after):
        """Remembers which nodes a local height stamp changed (more than 2 cm). Calls with
        the same window count as one stamp (a landform raises, cuts and fills its own patch
        in several calls); a node changed by two different windows lies where stamps overlap.
        Limit of this heuristic: a landform that uses several windows of its own (rock_outcrop's
        rise and its _seat, hill_bank's patch and a later _seat) counts as overlapping itself
        where those windows meet, and two landforms that happen to use exactly the same window
        count as one. Both only change how much erode() softens there (ERODE_SOFTEN, faces and
        protected ground excluded), never the shapes a placement relies on."""
        key = (sl[0].start, sl[0].stop, sl[1].start, sl[1].stop)
        sid = self._stamp_ids.setdefault(key, len(self._stamp_ids))
        changed = np.abs(after - before) > 0.02
        last = self._stamp_last[sl]
        new = changed & (last != sid)
        self.stamp_hits[sl][new] += 1
        last[changed] = sid

    def paint(self, channel, fn, x, z, radius, mode="add"):
        """Ground stamp: fn(dx, dz) -> weight of `channel` on every node within radius."""
        k = self._channel(channel)
        win = self._window(x, z, radius)
        if win is None:
            return
        sl, DX, DZ, within = win
        w = self._eval(fn, DX, DZ)
        mask = within & np.isfinite(w)
        target = self.ground[sl]
        self._apply_paint(target, k, w, mask, mode)

    def raise_grid(self, values, mode="add"):
        """Height over the whole grid from an (nz, nx) array; NaN leaves a node alone."""
        v = np.broadcast_to(np.asarray(values, dtype=np.float64), self.height.shape)
        mask = np.isfinite(v)
        if mask.all():  # a whole-grid pass (a plain, swells, the sea), not a stamp
            self._apply_height(self.height, v, mask, mode)
            return
        js, is_ = np.nonzero(mask.any(axis=1))[0], np.nonzero(mask.any(axis=0))[0]
        if not len(js):
            return
        sl = (slice(int(js[0]), int(js[-1]) + 1), slice(int(is_[0]), int(is_[-1]) + 1))
        before = self.height[sl].copy()
        self._apply_height(self.height, v, mask, mode)
        self._count_stamp(sl, before, self.height[sl])

    def paint_grid(self, channel, w, mode="add"):
        """Paint over the whole grid from an (nz, nx) array of weights; NaN leaves a node alone."""
        k = self._channel(channel)
        w = np.broadcast_to(np.asarray(w, dtype=np.float64), self.height.shape)
        self._apply_paint(self.ground, k, w, np.isfinite(w), mode)

    def add_path_direction(self, tx, tz, w):
        """Adds which way a path runs (see "Path direction" in the module header): (nz, nx)
        arrays of the direction (tx, tz), any length, and a weight 0..1; NaN or 0 = none."""
        shape = self.height.shape
        tx = np.broadcast_to(np.asarray(tx, dtype=np.float64), shape)
        tz = np.broadcast_to(np.asarray(tz, dtype=np.float64), shape)
        w = np.broadcast_to(np.asarray(w, dtype=np.float64), shape)
        l2 = tx * tx + tz * tz
        ok = np.isfinite(w) & np.isfinite(l2) & (l2 > 1e-18) & (w > 0)
        w = np.where(ok, np.clip(w, 0.0, 1.0), 0.0)
        l2 = np.where(ok, l2, 1.0)
        if self.path_dir is None:
            self.path_dir = np.zeros(shape + (3,), dtype=np.float64)
        self.path_dir[..., 0] += np.where(ok, w * (tx * tx - tz * tz) / l2, 0.0)
        self.path_dir[..., 1] += np.where(ok, w * 2.0 * tx * tz / l2, 0.0)
        self.path_dir[..., 2] += w

    def path_dir_bytes(self):
        """path_dir.png's RGBA on the 1 m grid (see "Path direction"), or None without paths."""
        if self.path_dir is None:
            return None
        r = int(round(PATH_DIR_BLUR / HEIGHT_CELL))
        acc = [_box_blur(_box_blur(self.path_dir[..., k], r), r) for k in range(3)]
        wsum = acc[2]
        has = wsum > 1e-6
        vx = np.where(has, acc[0] / np.maximum(wsum, 1e-6), 0.0)
        vz = np.where(has, acc[1] / np.maximum(wsum, 1e-6), 0.0)
        rgba = np.empty(self.height.shape + (4,), dtype=np.uint8)
        rgba[..., 0] = np.clip(np.floor(128.0 + 127.0 * vx + 0.5), 1, 255)
        rgba[..., 1] = np.clip(np.floor(128.0 + 127.0 * vz + 0.5), 1, 255)
        rgba[..., 2] = np.floor(np.clip(wsum, 0.0, 1.0) * 255.0 + 0.5)
        rgba[..., 3] = 255
        step = int(round(PATH_DIR_CELL / HEIGHT_CELL))
        return np.ascontiguousarray(rgba[::step, ::step])

    def keep_props_off(self, mask, small=True):
        """No props on these nodes (an (nz, nx) bool array, e.g. a path's tread): props
        already placed whose footprint touches them are removed, place() refuses new ones.
        small=False keeps ordinary props off but lets fill_detail's small detail (tufts,
        pebbles, stones marked detail) dress the ground there (a site)."""
        mask = np.broadcast_to(np.asarray(mask, dtype=bool), self.height.shape)
        if small:
            self.no_props = mask.copy() if self.no_props is None else (self.no_props | mask)
        else:
            self.no_big_props = mask.copy() if self.no_big_props is None else (self.no_big_props | mask)
        self.props = [p for p in self.props if not self.on_no_props(p)]

    def on_no_props(self, p):
        """True when a prop's footprint (its ground circles) touches a keep_props_off node
        (for an ordinary prop also a node kept off with small=False). A bridge never does:
        it carries the road, its deck is kept free of other props by the level script."""
        if p["kind"].startswith("bridge_"):
            return False
        if self.no_props is not None and self._touches(p, self.no_props):
            return True
        return not p.get("detail") and self.no_big_props is not None and self._touches(p, self.no_big_props)

    def _touches(self, p, no_props):
        c = HEIGHT_CELL
        for x, z, r in _footprint(p):
            # The node nearest the centre (a small circle may hold none), then all within r.
            ic = min(self.nx - 1, max(0, int(round((x - self.min_x) / c))))
            jc = min(self.nz - 1, max(0, int(round((z - self.min_z) / c))))
            if no_props[jc, ic]:
                return True
            i0 = max(0, math.ceil((x - r - self.min_x) / c))
            i1 = min(self.nx - 1, math.floor((x + r - self.min_x) / c))
            j0 = max(0, math.ceil((z - r - self.min_z) / c))
            j1 = min(self.nz - 1, math.floor((z + r - self.min_z) / c))
            if i0 > i1 or j0 > j1:
                continue
            sub = no_props[j0:j1 + 1, i0:i1 + 1]
            if not sub.any():
                continue
            xs = self.min_x + np.arange(i0, i1 + 1) * c - x
            zs = self.min_z + np.arange(j0, j1 + 1) * c - z
            if np.any(sub & (xs[None, :] ** 2 + zs[:, None] ** 2 <= r * r)):
                return True
        return False

    def add_path_check(self, line, name):
        """Remembers a path's centre line ((N, 2), about 1 m apart) for check_paths."""
        self.path_checks.append((str(name), np.asarray(line, dtype=np.float64).copy()))

    def check_paths(self, metres):
        """Every remembered path's grade along its centre line on the final height (landforms
        after the path, e.g. a rock formation levelling its seat, may change it): ValueError
        naming the stretch where it exceeds PATH_MAX_GRADE over PATH_GRADE_RUN metres."""
        for name, line in self.path_checks:
            h = np.array([self.sample_height(x, z, metres) for x, z in line])
            seg = np.hypot(*np.diff(line, axis=0).T)
            cum = np.concatenate([[0.0], np.cumsum(seg)])
            if cum[-1] < PATH_GRADE_RUN:
                continue
            t = np.arange(0.0, cum[-1] - PATH_GRADE_RUN + 1e-9, 0.5)
            g = np.abs(np.interp(t + PATH_GRADE_RUN, cum, h) - np.interp(t, cum, h)) / PATH_GRADE_RUN
            k = int(np.argmax(g))
            if g[k] > PATH_MAX_GRADE:
                x0, z0 = np.interp(t[k], cum, line[:, 0]), np.interp(t[k], cum, line[:, 1])
                x1, z1 = (np.interp(t[k] + PATH_GRADE_RUN, cum, line[:, 0]),
                          np.interp(t[k] + PATH_GRADE_RUN, cum, line[:, 1]))
                raise ValueError(f"{name}: the finished ground climbs {g[k]:.0%} between ({x0:.1f}, {z0:.1f}) and "
                                 f"({x1:.1f}, {z1:.1f}), more than {PATH_MAX_GRADE:.0%}; a landform after the "
                                 f"path changed the ground there, or the route needs rerouting")

    def add_ramp_check(self, line, name):
        """Remembers a ramp's centre line ((N, 2), about 1 m apart) for check_ramps."""
        self.ramp_checks.append((str(name), np.asarray(line, dtype=np.float64).copy()))

    def check_ramps(self, metres, ground):
        """Every remembered ramp, on the final height and paint (landforms and erode() after
        the ramp may change it): ValueError naming the ramp and the place where its centre
        line is not drivable by navigation's rule (nav_rule)."""
        if not self.ramp_checks:
            return
        water, slope, rock = nav_rule(metres, ground)
        for name, line in self.ramp_checks:
            for x, z in line:
                i = min(self.nx - 1, max(0, int(round((x - self.min_x) / HEIGHT_CELL))))
                j = min(self.nz - 1, max(0, int(round((z - self.min_z) / HEIGHT_CELL))))
                reason = ("water" if water[j, i] else f"slope {slope[j, i]:.2f} > {NAV_MAX_SLOPE}"
                          if slope[j, i] > NAV_MAX_SLOPE else "rock" if rock[j, i] else "")
                if reason:
                    raise ValueError(f"{name}: the finished ground at ({x:.1f}, {z:.1f}) is not drivable "
                                     f"({reason}); a landform after the ramp changed it, or the ramp needs "
                                     f"a longer run")

    def sample_height(self, x, z, grid=None):
        """Ground height at (x, z) exactly as sampleHeight in level.js and as the game draws it:
        each cell split into two triangles along its (i + 1, j)-(i, j + 1) diagonal, linear
        inside each (outside the grid: the lowest node)."""
        d = self.height if grid is None else grid
        nz, nx = d.shape
        u = (x - self.min_x) / HEIGHT_CELL
        v = (z - self.min_z) / HEIGHT_CELL
        if not (0 <= u <= nx - 1 and 0 <= v <= nz - 1):
            return float(d.min())
        i = min(nx - 2, math.floor(u))
        j = min(nz - 2, math.floor(v))
        fu, fv = u - i, v - j
        b, c = float(d[j, i + 1]), float(d[j + 1, i])
        if fu + fv <= 1.0:
            a = float(d[j, i])
            return a + (b - a) * fu + (c - a) * fv
        e = float(d[j + 1, i + 1])
        return e + (c - e) * (1.0 - fu) + (b - e) * (1.0 - fv)

    # -- things on the ground ---------------------------------------------

    def place(self, kind, x, z, rot=0.0, scale=1.0, tint=None, detail=False, lift=0.0):
        """Places a prop; returns its dict (y is the ground now; export samples it again), or
        None when its footprint touches a keep_props_off node (a path's tread).
        detail=True marks a small rule-filled prop (fill_detail) that the game draws near the
        camera only. lift raises the prop that many metres above the ground (export keeps it):
        a bridge whose deck lies on a raised strip of ground draws its deck a little above
        that ground, so the two do not z-fight."""
        radius, blocks = prop_family(kind)
        if not self.inside(x, z):
            raise ValueError(f"prop {kind} at ({x}, {z}) lies outside the level")
        if not scale > 0:
            raise ValueError("scale must be above 0")
        tint = (1.0, 1.0, 1.0) if tint is None else tuple(float(c) for c in tint)
        if len(tint) != 3:
            raise ValueError("tint must be three numbers")
        colliders = COLLIDERS.get(kind)
        if colliders:
            radius = max(math.hypot(dx, dz) + r for dx, dz, r in colliders)
        p = {
            "id": self._next_id, "kind": kind, "x": float(x), "y": self.sample_height(x, z),
            "z": float(z), "rot": float(rot), "scale": float(scale), "tint": tint,
            "radius": radius * scale, "blocks": blocks,
        }
        if colliders:
            p["colliders"] = [list(c) for c in colliders]
        if detail:
            p["detail"] = True
        if lift:
            p["lift"] = float(lift)
            p["y"] += p["lift"]
        if self.on_no_props(p):
            return None  # on a path's tread (keep_props_off)
        self._next_id += 1
        self.props.append(p)
        return p

    def decal(self, kind, x, z, rot, w, d):
        if not self.inside(x, z):
            raise ValueError(f"decal {kind} at ({x}, {z}) lies outside the level")
        if not (w > 0 and d > 0):
            raise ValueError("decal w and d must be above 0")
        dec = {"id": len(self.decals) + 1, "kind": str(kind), "x": float(x), "z": float(z),
               "rot": float(rot), "w": float(w), "d": float(d)}
        self.decals.append(dec)
        return dec

    def base(self, kind, x, z, start_radius):
        if kind not in BASE_KINDS:
            raise ValueError(f"base kind must be 'bay' or 'massif', not {kind!r}")
        if any(b["kind"] == kind for b in self.bases):
            raise ValueError(f"there is already a {kind} base")
        if not self.inside(x, z):
            raise ValueError(f"base {kind} at ({x}, {z}) lies outside the level")
        if not start_radius > 0:
            raise ValueError("start_radius must be above 0")
        b = {"kind": kind, "x": float(x), "z": float(z), "startRadius": float(start_radius)}
        self.bases.append(b)
        return b

    def site(self, kind, x, z, r):
        """A place kept for gameplay still being designed (SITE_KINDS): levels the ground
        within r to the mean height there (flat out to r + SITE_BLEND, then a smoothstep back
        to the ground over max(4 m, 0.6 r)), keeps props off the disc of radius r (props already
        there are removed, later ones refused, fill_detail's bushes included), and records it
        for level.json "sites". Only fill_detail's small detail (tufts, pebbles, stones, marked
        detail: never blocking, drawn near the camera only) may dress it, so a site is not a
        bare hole in the board's density (C4: no empty 20 m square of open land). The export
        checks the slope within r again (SITE_MAX_SLOPE)."""
        if kind not in SITE_KINDS:
            raise ValueError(f"site kind must be one of {', '.join(SITE_KINDS)}, not {kind!r}")
        if not self.inside(x, z):
            raise ValueError(f"site {kind} at ({x}, {z}) lies outside the level")
        if not r > 0:
            raise ValueError(f"site {kind} at ({x}, {z}): r must be above 0")
        flat = r + SITE_BLEND
        blend = max(4.0, 0.6 * r)
        win = self._window(x, z, flat + blend)
        if win is None:
            raise ValueError(f"site {kind} at ({x}, {z}) lies outside the level")
        sl, DX, DZ, within = win
        d = np.hypot(DX, DZ)
        target = self.height[sl]
        level_h = float(target[d <= r].mean()) if np.any(d <= r) else self.sample_height(x, z)
        w = 1.0 - smoothstep(flat, flat + blend, d)
        before = target.copy()
        target[within] += ((level_h - target) * w)[within]
        self._count_stamp(sl, before, target)
        disc = np.zeros(self.height.shape, dtype=bool)
        disc[sl] = d <= r
        self.keep_props_off(disc, small=False)
        s = {"kind": kind, "x": float(x), "z": float(z), "r": float(r)}
        self.sites.append(s)
        return s

    def check_sites(self, metres):
        """Every site's slope within its radius on the final height: ValueError naming the
        site when it is steeper than SITE_MAX_SLOPE (a landform after site() changed it)."""
        if not self.sites:
            return
        gz, gx = np.gradient(metres, HEIGHT_CELL)
        slope = np.hypot(gx, gz)
        X, Z = self.grid_xz()
        for s in self.sites:
            within = np.hypot(X - s["x"], Z - s["z"]) <= s["r"]
            worst = float(slope[within].max(initial=0.0))
            if worst > SITE_MAX_SLOPE:
                k = int(np.argmax(np.where(within, slope, -1.0)))
                raise ValueError(f"site {s['kind']} at ({s['x']:.1f}, {s['z']:.1f}): the finished ground slopes "
                                 f"{worst:.2f} at ({X.flat[k]:.1f}, {Z.flat[k]:.1f}), more than "
                                 f"{SITE_MAX_SLOPE}; a landform after the site changed it")

    # -- steps after build ---------------------------------------------------

    def erode(self):
        """The global pass after the stamps, before fill_detail and the bake (research
        section 8, as Anno 117 runs one over its placed island parts): softens the ground where
        stamps overlap, cuts run-off rills down slopes and banks, and paints wear: earth on
        moderate slopes and along the rills, grey rock on faces too steep to drive, worn earth
        and dry grass beside paths, dry grass on convex sunny tops, loose earth where run-off
        collects. See _Erosion for the rules. Deterministic (fixed passes, hashed noise)."""
        _Erosion(self).run()

    def fill_detail(self, seed=DETAIL_SEED):
        """The small detail by rule (see "Detail" in the module header); returns the number of
        props it added. Runs after the landforms and before the bake."""
        fill = _DetailFill(self, seed)
        fill.run()
        self.detail_counts = fill.counts
        return fill.added

    def bake(self):
        """The ground visibility bake: bake.png's RGBA from the terrain alone (props are never
        baked), on the exported height (the metres level.js reads back). See bake_visibility."""
        _, _, metres = self.quantized_height()
        sun, sky, clear = bake_visibility(metres, HEIGHT_CELL, self.sun)
        k = int(np.argmax(clear))
        j, i = divmod(k, self.nx)
        cmax = float(clear.flat[k])
        self.bake_clear_max = (cmax, self.min_x + i * HEIGHT_CELL, self.min_z + j * HEIGHT_CELL)
        limit = 255 * BAKE_CLEAR_STEP
        if cmax / BAKE_CLEAR_STEP + 0.5 >= 256:
            raise ValueError(f"the sun-clear height reaches {cmax:.1f} m at ({self.bake_clear_max[1]:.1f}, "
                             f"{self.bake_clear_max[2]:.1f}), more than bake.png B holds ({limit:.1f} m in steps "
                             f"of {BAKE_CLEAR_STEP} m): props there would be lit inside the terrain's shadow. "
                             f"Lower the face, or raise BAKE_CLEAR_STEP here and in src/world/level.js")
        rgba = np.zeros((self.nz, self.nx, 4), dtype=np.uint8)
        rgba[..., 0] = np.floor(sun * 255.0 + 0.5)
        rgba[..., 1] = np.floor(sky * 255.0 + 0.5)
        rgba[..., 2] = np.minimum(np.floor(clear / BAKE_CLEAR_STEP + 0.5), 255)
        rgba[..., 3] = 255
        self.bake_rgba = rgba

    # -- export ----------------------------------------------------------------

    def quantized_height(self):
        """(min, values uint16, metres float64 exactly as level.js reads them back)."""
        h = self.height
        if not np.all(np.isfinite(h)):
            raise ValueError("the height grid has NaN or infinite values")
        lo = round(math.floor(float(h.min()) / HEIGHT_STEP + 1e-9) * HEIGHT_STEP, 2)
        q = np.floor((h - lo) / HEIGHT_STEP + 0.5)
        if q.max() > 65535:
            raise ValueError(f"height range {float(h.max()) - lo:.2f} m is more than 655.35 m")
        q = q.astype(np.uint16)
        # level.js: Float32Array(min + value * step), computed in doubles and stored as float32.
        metres = (lo + q.astype(np.float64) * HEIGHT_STEP).astype(np.float32).astype(np.float64)
        return lo, q, metres

    def ground_bytes(self):
        """(nz, nx, 8) uint8 weights summing to exactly 255 per texel (largest remainder;
        ties go to the lower channel). Negative weights count as 0; an empty texel is grass."""
        g = np.clip(self.ground, 0.0, None)
        s = g.sum(axis=2, keepdims=True)
        empty = s[..., 0] <= 0
        g = np.where(empty[..., None], np.eye(len(GROUND))[0], g)
        s = np.where(empty[..., None], 1.0, s)
        w = g / s * 255.0
        fl = np.floor(w)
        short = (255 - fl.sum(axis=2)).astype(np.int64)  # 0..7
        order = np.argsort(-(w - fl), axis=2, kind="stable")
        rank = np.argsort(order, axis=2, kind="stable")  # each channel's place in that order
        out = fl + (rank < short[..., None])
        out = out.astype(np.uint8)
        assert np.all(out.sum(axis=2, dtype=np.int64) == 255)
        return out

    def shore_bytes(self, metres):
        """shore.png's R: signed distance to the waterline of the open sea (where the ground
        crosses SEA_LEVEL; water not joined to the open sea, see open_sea, counts as land, so
        the sea's surf is never drawn on a stream) on the 1 m grid, 128 + distance / 0.5 m, positive on land, clamped to 0..255.
        Distances come from an exact Euclidean distance on the 0.5 m height grid between land
        and sea nodes, less half a cell (the waterline lies between the two)."""
        land = ~open_sea(metres < SEA_LEVEL)  # inland water (streams, a gorge's stream) reads as land
        if self.field:
            land[...] = True  # a level closed in by slopes has no sea: open_sea would take its widest pond for one
        cap = 130 * SHORE_UNIT  # beyond the 0..255 range
        to_sea = distance_to(~land, HEIGHT_CELL, cap)
        to_land = distance_to(land, HEIGHT_CELL, cap)
        half = HEIGHT_CELL / 2
        signed = np.where(land, to_sea - half, -(to_land - half))
        units = np.floor(signed / SHORE_UNIT + 0.5)
        units = np.where(land, np.maximum(units, 1), np.minimum(units, -1))
        r = np.clip(128 + units, 0, 255).astype(np.uint8)
        step = int(round(SHORE_CELL / HEIGHT_CELL))
        return r[::step, ::step]

    def export(self, folder):
        """Writes the level folder (see FILES); returns the list of paths written."""
        if len(self.bases) != 2:
            raise ValueError(f"a level needs exactly two bases (one bay, one massif), not {len(self.bases)}")
        if self.bake_rgba is None:
            raise ValueError("bake() has not run")
        lo, q, metres = self.quantized_height()
        self.check_paths(metres)
        self.check_sites(metres)
        gb = self.ground_bytes()
        if self.ground_rule is not None:
            gb = self.ground_rule(gb)
            assert gb.dtype == np.uint8 and np.all(gb.sum(axis=2, dtype=np.int64) == 255)
        self.check_ramps(metres, gb)
        os.makedirs(folder, exist_ok=True)
        shore = self.shore_bytes(metres)
        snz, snx = shore.shape
        if (snx, snz) != (_cells(self.width, SHORE_CELL, "shore"), _cells(self.depth, SHORE_CELL, "shore")):
            raise AssertionError("shore grid size")
        shore_rgba = np.empty((snz, snx, 4), dtype=np.uint8)
        shore_rgba[..., 0] = shore
        shore_rgba[..., 1] = shore
        shore_rgba[..., 2] = shore
        shore_rgba[..., 3] = 255

        meta = {
            "format": LEVEL_FORMAT,
            "version": LEVEL_VERSION,
            "name": self.name,
            "origin": [_num(self.min_x), _num(self.min_z)],
            "size": [_num(self.width), _num(self.depth)],
            "sun": [_num(c, 6) for c in self.sun],
            "height": {"file": "height.u16", "cell": HEIGHT_CELL, "nx": self.nx, "nz": self.nz,
                       "min": lo, "step": HEIGHT_STEP},
            "ground": {"files": ["ground_a.png", "ground_b.png"], "cell": GROUND_CELL,
                       "nx": self.nx, "nz": self.nz, "channels": list(GROUND)},
            "bake": {"file": "bake.png", "cell": BAKE_CELL, "nx": self.nx, "nz": self.nz,
                     "clearStep": BAKE_CLEAR_STEP},
            "shore": {"file": "shore.png", "cell": _num(SHORE_CELL), "nx": snx, "nz": snz,
                      "unit": SHORE_UNIT},
        }
        path_dir = self.path_dir_bytes()
        if path_dir is not None:
            pnz, pnx = path_dir.shape[:2]
            if (pnx, pnz) != (_cells(self.width, PATH_DIR_CELL, "path_dir"), _cells(self.depth, PATH_DIR_CELL, "path_dir")):
                raise AssertionError("path_dir grid size")
            meta["pathDir"] = {"file": "path_dir.png", "cell": _num(PATH_DIR_CELL), "nx": pnx, "nz": pnz}
        meta.update({
            "props": "props.json",
            "decals": "decals.json",
            "bases": [{"kind": b["kind"], "x": _num(b["x"]), "z": _num(b["z"]),
                       "startRadius": _num(b["startRadius"])} for b in self.bases],
        })
        if self.view is not None:
            vx, vz, vw = (float(c) for c in self.view)
            if not (self.inside(vx, vz) and vw > 0):
                raise ValueError(f"view {self.view} must lie on the level with a width above 0")
            meta["view"] = [_num(vx), _num(vz), _num(vw)]
        if self.ground_colors:
            assert all(k in GROUND for k in self.ground_colors), self.ground_colors
            meta["groundColors"] = {k: self.ground_colors[k] for k in GROUND if k in self.ground_colors}
        if self.camera:
            meta["camera"] = self.camera
        if self.field:
            meta["field"] = dict(zip(("minX", "maxX", "minZ", "maxZ"), self.field))
        if self.zoom:
            lo, hi = (float(c) for c in self.zoom)
            if not 0 < lo < hi:
                raise ValueError(f"zoom {self.zoom} must be (closest, widest) with 0 < closest < widest")
            meta["zoom"] = {"min": _num(lo), "max": _num(hi)}
        if self.ground_contrast:
            assert all(k in GROUND for k in self.ground_contrast), self.ground_contrast
            meta["groundContrast"] = {k: self.ground_contrast[k] for k in GROUND if k in self.ground_contrast}
        if self.sites:
            meta["sites"] = [{"kind": s["kind"], "x": _num(s["x"]), "z": _num(s["z"]), "r": _num(s["r"])}
                             for s in sorted(self.sites, key=lambda s: (s["kind"], s["x"], s["z"]))]

        props = []
        for p in self.props:
            x, z = _num(p["x"]), _num(p["z"])
            props.append({
                "id": p["id"], "kind": p["kind"], "x": x,
                "y": _num(self.sample_height(x, z, metres) + p.get("lift", 0.0)), "z": z,
                "rot": _num(p["rot"], 5), "scale": _num(p["scale"]),
                "tint": [_num(c) for c in p["tint"]], "radius": _num(p["radius"]),
                "blocks": p["blocks"],
            })
            if "colliders" in p:
                props[-1]["colliders"] = [[_num(v) for v in c] for c in p["colliders"]]
            if p.get("detail"):
                props[-1]["detail"] = True
        decals = [{"id": d["id"], "kind": d["kind"], "x": _num(d["x"]), "z": _num(d["z"]),
                   "rot": _num(d["rot"], 5), "w": _num(d["w"]), "d": _num(d["d"])} for d in self.decals]

        out = {
            "level.json": (json.dumps(meta, indent=2) + "\n").encode("utf-8"),
            "height.u16": q.astype("<u2").tobytes(),
            "ground_a.png": png_rgba(gb[..., 0:4]),
            "ground_b.png": png_rgba(gb[..., 4:8]),
            "bake.png": png_rgba(self.bake_rgba),
            "shore.png": png_rgba(shore_rgba),
            "props.json": _json_list("props", props),
            "decals.json": _json_list("decals", decals),
        }
        names = list(FILES)
        stale = os.path.join(folder, "path_dir.png")
        if path_dir is not None:
            out["path_dir.png"] = png_rgba(path_dir)
            names.append("path_dir.png")
        elif os.path.exists(stale):
            os.remove(stale)  # a level that no longer has paths leaves no old map behind
        written = []
        for name in names:
            path = os.path.join(folder, name)
            with open(path, "wb") as f:
                f.write(out[name])
            written.append(path)
        return written


def _hash01(a, b, salt):
    """A fixed number in [0, 1) per pair of integer arrays (or ints) and an integer salt:
    splitmix64-style mixing on uint64, the same on every run and machine."""
    m = np.uint64(0xFFFFFFFFFFFFFFFF)
    with np.errstate(over="ignore"):
        x = np.asarray(a, dtype=np.int64).view(np.uint64) * np.uint64(0x9E3779B97F4A7C15)
        x = x ^ (np.asarray(b, dtype=np.int64).view(np.uint64) * np.uint64(0xC2B2AE3D27D4EB4F))
        x = x ^ (np.uint64(int(salt) & 0xFFFFFFFFFFFFFFFF) & m)
        x ^= x >> np.uint64(31)
        x *= np.uint64(0xBF58476D1CE4E5B9)
        x ^= x >> np.uint64(29)
        x *= np.uint64(0x94D049BB133111EB)
        x ^= x >> np.uint64(32)
    return (x >> np.uint64(11)).astype(np.float64) * (1.0 / 9007199254740992.0)


def _value_noise(x, z, size, salt):
    """Smooth value noise in [0, 1) with features of about `size` metres (hashed lattice,
    smoothstep between the corners), on numpy arrays of coordinates."""
    u, v = np.asarray(x, dtype=np.float64) / size, np.asarray(z, dtype=np.float64) / size
    i0, j0 = np.floor(u), np.floor(v)
    fu, fv = u - i0, v - j0
    fu, fv = fu * fu * (3 - 2 * fu), fv * fv * (3 - 2 * fv)
    i0, j0 = i0.astype(np.int64), j0.astype(np.int64)
    a, b = _hash01(i0, j0, salt), _hash01(i0 + 1, j0, salt)
    c, d = _hash01(i0, j0 + 1, salt), _hash01(i0 + 1, j0 + 1, salt)
    return a + (b - a) * fu + (c - a + (a - b - c + d) * fu) * fv


def _box_blur(a, r):
    """Mean over a (2r + 1)-node square (edges repeat); r in nodes."""
    if r <= 0:
        return a.copy()
    p = np.pad(a, r, mode="edge")
    c = np.cumsum(np.cumsum(p, axis=0), axis=1)
    c = np.pad(c, ((1, 0), (1, 0)))
    n = 2 * r + 1
    return (c[n:, n:] - c[:-n, n:] - c[n:, :-n] + c[:-n, :-n]) / (n * n)


class _Erosion:
    """One erode() pass over a level (see Level.erode).

    Height (small, never on what a placement or a rule relies on: path treads, start areas,
    under blocking props, water and the wet shore below 0.6 m, mud floors):
      soften   where two height stamps overlap (Level.stamp_hits >= 2), the ground is blended
               towards its 1.5 m mean (two box passes), so seams and creases between stamps
               melt; faces steeper than ERODE_FACE keep their shape;
      rills    flow is routed downhill (D8, steepest descent) on a 1 m grid over the height
               plus a fine fixed noise, so it gathers into rills; where the catchment passes
               ERODE_RILL_CELLS on a slope the ground is cut by up to ERODE_RILL_CUT (twice on
               faces: the run-off lines of an eroded bank).
    Paint:
      earth on slopes between tangent 0.2 and 0.6 in noisy patches, more on convex flanks
      (G5); grey rock on faces steeper than tangent 1.15 (never past ERODE_ROCK_MAX of the
      ground, below the blocking share); earth
      along the rills on slopes, damp dark soil (mud) along them on faces too steep to drive;
      worn earth and dry grass along paths, beside the tread; dry grass on convex tops facing
      the sun; loose earth where run-off collects on flat ground.
    """

    def __init__(self, level):
        self.level = level
        self.h = level.height
        g = np.clip(level.ground, 0.0, None)
        self.g = g / np.maximum(g.sum(axis=2, keepdims=True), 1e-12)
        # The slope before softening: soften() keeps faces steeper than ERODE_FACE as they are;
        # run() measures the slope again afterwards for the rills and the paint.
        gz, gx = np.gradient(self.h, HEIGHT_CELL)
        self.slope_before = np.hypot(gx, gz)
        X, Z = level.grid_xz()
        self.X, self.Z = X, Z

    def keep(self):
        """1 where the height must stay as it is, blended out over about 2 m."""
        lv = self.level
        hard = (self.h < 0.6) | (self.g[..., 4] > 0.4)
        if lv.no_props is not None:
            hard |= lv.no_props
        if lv.no_big_props is not None:
            hard |= lv.no_big_props  # the sites stay level
        for b in lv.bases:
            hard |= np.hypot(self.X - b["x"], self.Z - b["z"]) <= b["startRadius"] + 3.0
        for p in lv.props:
            if not p["blocks"]:
                continue
            for cx, cz, cr in _footprint(p):
                r = cr + 1.5
                i0, i1 = max(0, int((cx - r - lv.min_x) / HEIGHT_CELL)), min(lv.nx, int((cx + r - lv.min_x) / HEIGHT_CELL) + 2)
                j0, j1 = max(0, int((cz - r - lv.min_z) / HEIGHT_CELL)), min(lv.nz, int((cz + r - lv.min_z) / HEIGHT_CELL) + 2)
                if i0 >= i1 or j0 >= j1:
                    continue
                sub = (self.X[j0:j1, i0:i1] - cx) ** 2 + (self.Z[j0:j1, i0:i1] - cz) ** 2 <= r * r
                hard[j0:j1, i0:i1] |= sub
        soft = _box_blur(_box_blur(hard.astype(np.float64), 2), 2)
        return np.maximum(hard, np.clip(soft * 2.0, 0.0, 1.0))

    def soften(self, keep):
        lv = self.level
        mean = _box_blur(_box_blur(self.h, 2), 1)
        overlap = _box_blur((lv.stamp_hits >= 2).astype(np.float64), 4)
        face = smoothstep(ERODE_FACE - 0.2, ERODE_FACE + 0.1, self.slope_before)
        w = ERODE_SOFTEN * np.clip(overlap * 1.5, 0.0, 1.0) * (1.0 - keep) * (1.0 - face)
        self.h += (mean - self.h) * w
        return float(w.max(initial=0.0))

    def flow(self):
        """Catchment in cells of 1 m (D8 on a 1 m grid), upsampled to the 0.5 m grid."""
        lv = self.level
        hs = _box_blur(self.h, 1)[::2, ::2]
        Xs, Zs = self.X[::2, ::2], self.Z[::2, ::2]
        hs = hs + 0.12 * (_value_noise(Xs, Zs, 3.0, ERODE_SEED) - 0.5) + 0.06 * (_value_noise(Xs, Zs, 1.3, ERODE_SEED + 1) - 0.5)
        nz, nx = hs.shape
        dirs = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
        pad = np.pad(hs, 1, mode="edge")
        best = np.zeros((nz, nx))
        rec = np.full((nz, nx), -1, dtype=np.int8)
        for k, (dj, di) in enumerate(dirs):
            drop = (hs - pad[1 + dj:1 + dj + nz, 1 + di:1 + di + nx]) / math.hypot(dj, di)
            better = drop > best
            best = np.where(better, drop, best)
            rec[better] = k
        acc = np.ones((nz, nx))
        for _ in range(ERODE_FLOW_PASSES):
            nxt = np.ones((nz, nx))
            for k, (dj, di) in enumerate(dirs):
                give = np.where(rec == k, acc, 0.0)
                # every node hands its catchment to the neighbour it drains to
                src = give[max(0, -dj):nz - max(0, dj), max(0, -di):nx - max(0, di)]
                nxt[max(0, dj):nz - max(0, -dj), max(0, di):nx - max(0, -di)] += src
            acc = nxt
        up = np.repeat(np.repeat(acc, 2, axis=0), 2, axis=1)[:lv.nz, :lv.nx]
        return _box_blur(up, 1)

    def run(self):
        lv = self.level
        keep = self.keep()
        self.soften(keep)
        gz, gx = np.gradient(self.h, HEIGHT_CELL)
        slope = np.hypot(gx, gz)
        acc = self.flow()
        rill = smoothstep(ERODE_RILL_CELLS, 3.0 * ERODE_RILL_CELLS, acc) * smoothstep(0.12, 0.25, slope)
        face = smoothstep(0.85, 1.0, slope)
        cut = ERODE_RILL_CUT * rill * (1.0 + face) * (1.0 - np.maximum(keep, (self.h < 0.6).astype(np.float64)))
        self.h -= cut
        self.rills = float((rill > 0.5).mean())

        n1 = _value_noise(self.X, self.Z, 7.0, ERODE_SEED + 2)
        n2 = _value_noise(self.X, self.Z, 2.6, ERODE_SEED + 3)
        n3 = _value_noise(self.X, self.Z, 11.0, ERODE_SEED + 4)
        dry_land = (self.h > 0.6).astype(np.float64)
        lap = _box_blur(self.h, 6) - self.h  # > 0 in hollows, < 0 on convex ground
        convex = smoothstep(0.0, 0.25, -lap)
        # G5: earth on moderate slopes, more on convex flanks; rock on faces nobody drives.
        patchy = smoothstep(0.4, 0.62, 0.7 * n1 + 0.3 * n2)
        lv.paint_grid("earth", 0.3 * smoothstep(0.2, 0.6, slope) * patchy * (0.6 + 0.4 * convex) * dry_land)
        # Rock never pushed past ERODE_ROCK_MAX of the ground (the blocking share is 0.5); rock
        # already there from a landform is left as it is.
        r0 = np.clip(lv.ground[..., 7], 0.0, None) / np.maximum(np.clip(lv.ground, 0.0, None).sum(axis=2), 1e-12)
        room = np.clip((ERODE_ROCK_MAX - r0) / np.maximum(1.0 - r0, 1e-6), 0.0, 1.0)
        lv.paint_grid("rock", np.minimum(0.42 * smoothstep(1.15, 1.6, slope) * smoothstep(0.3, 0.5, n2) * dry_land, room))
        # Run-off: earth along the rills, damp soil on faces, loose earth where it collects.
        lv.paint_grid("earth", 0.4 * rill * (1.0 - face) * dry_land)
        lv.paint_grid("mud", 0.25 * rill * face * dry_land)  # below the water field's 0.45: damp, never standing water
        collect = smoothstep(4.0 * ERODE_RILL_CELLS, 12.0 * ERODE_RILL_CELLS, acc) * (1.0 - smoothstep(0.05, 0.12, slope))
        lv.paint_grid("earth", 0.3 * collect * smoothstep(0.02, 0.1, lap) * smoothstep(0.35, 0.6, n3) * dry_land)
        # Wear beside paths: worn earth and dry grass in patches along the verges.
        if lv.path_dir is not None and lv.no_props is not None:
            near = np.clip(_box_blur(_box_blur(lv.path_dir[..., 2], 4), 4) * 1.6, 0.0, 1.0)
            verge = near * (1.0 - lv.no_props)
            lv.paint_grid("grass_dry", 0.3 * verge * smoothstep(0.35, 0.65, n3) * dry_land)
            lv.paint_grid("earth", 0.15 * verge * smoothstep(0.55, 0.8, n2) * dry_land)
        # Dry grass on convex tops that face the sun.
        sun = lv.sun
        facing = smoothstep(0.02, 0.15, -(gx * sun[0] + gz * sun[2]) / math.hypot(sun[0], sun[2]))
        lv.paint_grid("grass_dry", 0.3 * convex * facing * smoothstep(0.05, 0.25, slope) * smoothstep(0.4, 0.7, n1) * dry_land)


class _Spots:
    """Circles on the ground (x, z, r) in a 4 m bucket grid, for "is this spot free?"."""

    CELL = 4.0

    def __init__(self):
        self.cells = {}

    def add(self, x, z, r):
        c = self.CELL
        for j in range(math.floor((z - r) / c), math.floor((z + r) / c) + 1):
            for i in range(math.floor((x - r) / c), math.floor((x + r) / c) + 1):
                self.cells.setdefault((i, j), []).append((x, z, r))

    def free(self, x, z, r):
        c = self.CELL
        for j in range(math.floor((z - r) / c), math.floor((z + r) / c) + 1):
            for i in range(math.floor((x - r) / c), math.floor((x + r) / c) + 1):
                for cx, cz, cr in self.cells.get((i, j), ()):
                    if (cx - x) ** 2 + (cz - z) ** 2 < (cr + r) ** 2:
                        return False
        return True


def _footprint(p):
    """A prop's ground circles [(x, z, r)]: its colliders turned and scaled as level.js does,
    or one circle of its radius."""
    if "colliders" not in p:
        return [(p["x"], p["z"], p["radius"])]
    c, s, k = math.cos(p["rot"]), math.sin(p["rot"]), p["scale"]
    return [(p["x"] + k * (c * dx + s * dz), p["z"] + k * (-s * dx + c * dz), k * r) for dx, dz, r in p["colliders"]]


class _DetailFill:
    """One fill_detail pass over a level (see "Detail" in the module header)."""

    def __init__(self, level, seed):
        self.level = level
        self.seed = int(seed)
        _, _, h = level.quantized_height()
        self.h = h
        g = np.clip(level.ground, 0.0, None)
        g = g / np.maximum(g.sum(axis=2, keepdims=True), 1e-12)
        self.grass = g[..., 0] + g[..., 1]
        self.bare = g[..., 2] + g[..., 3]
        self.path = g[..., 3]
        self.mud = g[..., 4]
        self.sand = g[..., 5] + g[..., 6]
        self.rock = g[..., 7]
        gz, gx = np.gradient(h, HEIGHT_CELL)
        self.slope = np.hypot(gx, gz)
        self.open = (h > DETAIL_MIN_HEIGHT) & (self.slope < DETAIL_MAX_SLOPE) & (self.rock < 0.5)
        # Where grass meets bare ground (earth, path, a little sand), over about 1.5 m.
        # Where grass meets bare ground (earth, path, a little sand): a steep change of the
        # bare share over about 2 m, with real grass and real bare ground on either side
        # (not the gentle patchwork of earth showing through grass).
        bb = _box_blur(self.bare + 0.5 * self.sand, 4)
        bz, bx = np.gradient(bb, HEIGHT_CELL)
        near_bare = _box_blur((self.bare + 0.5 * self.sand > 0.5).astype(np.float64), 6) > 0.02
        self.edge = smoothstep(0.05, 0.16, np.hypot(bx, bz)) * near_bare
        self.spots = _Spots()  # footprints that tufts, pebbles and stones keep out of
        for p in level.props:
            if p["kind"].startswith(("tuft_", "pebbles_")):
                continue
            for cx, cz, cr in _footprint(p):
                self.spots.add(cx, cz, cr)
        self.added = 0

    # -- helpers ---------------------------------------------------------------

    def node(self, x, z):
        lv = self.level
        i = int(round((x - lv.min_x) / HEIGHT_CELL))
        j = int(round((z - lv.min_z) / HEIGHT_CELL))
        return min(max(j, 0), lv.nz - 1), min(max(i, 0), lv.nx - 1)

    def rand(self, salt, *keys):
        """A fixed stream of numbers in [0, 1) for one placement decision."""
        k = 0
        for v in keys:
            k = (k * 1000003 + int(v)) & 0x7FFFFFFFFFFFFFFF
        n = [0]

        def nxt():
            n[0] += 1
            return float(_hash01(k, n[0], self.seed * 131 + salt))
        return nxt

    def put(self, kind, x, z, rot, scale, tint, detail, keep_out):
        lv = self.level
        if not lv.inside(x, z):
            return None
        if lv.detail_rule is not None:
            dressed = lv.detail_rule(kind, x, z, scale, tint)
            if dressed is None:
                return None
            kind, scale, tint = dressed
        p = lv.place(kind, x, z, rot % (2.0 * math.pi), scale, tint, detail=detail)
        if p is None:
            return None  # on a path's tread
        if keep_out > 0:
            self.spots.add(x, z, keep_out)
        self.added += 1
        return p

    @staticmethod
    def tint(r, amount, warm=0.0):
        b = 1.0 + (r() - 0.5) * 2.0 * amount
        w = (r() - 0.5) * amount + warm
        return (round(b * (1 + w), 3), round(b, 3), round(b * (1 - w), 3))

    def candidates(self, spacing, salt):
        """A jittered grid over the level: arrays x, z and their nearest node (j, i), plus
        three fixed random arrays per candidate."""
        lv = self.level
        nx = int(lv.width // spacing)
        nz = int(lv.depth // spacing)
        ci, cj = np.meshgrid(np.arange(nx), np.arange(nz))
        ux = _hash01(ci, cj, salt * 7 + 1)
        uz = _hash01(ci, cj, salt * 7 + 2)
        x = lv.min_x + (ci + 0.15 + 0.7 * ux) * spacing
        z = lv.min_z + (cj + 0.15 + 0.7 * uz) * spacing
        i = np.clip(np.round((x - lv.min_x) / HEIGHT_CELL).astype(np.int64), 0, lv.nx - 1)
        j = np.clip(np.round((z - lv.min_z) / HEIGHT_CELL).astype(np.int64), 0, lv.nz - 1)
        return x, z, j, i, ci, cj

    # -- rules -----------------------------------------------------------------

    def stones_around_rocks(self):
        """K4: loose stones around every rock pile and boulder on land, densest at the foot."""
        piles = [p for p in self.level.props if p["kind"].startswith(("rock_tor_", "rock_coast_", "boulder_"))]
        for p in piles:
            circles = _footprint(p)
            size = sum(r for _, _, r in circles)
            # fewer than before (review: the board shows a few stones set into the ground at a pile's foot)
            n = 1 + int(round(0.6 * size)) if not p["kind"].startswith("boulder_") else 1
            r = self.rand(11, p["id"])
            placed = 0
            for _ in range(n * 6):
                if placed >= n:
                    break
                cx, cz, cr = circles[min(len(circles) - 1, int(r() * len(circles)))]
                a = r() * 2.0 * math.pi
                d = cr + 0.3 + min(7.0, -2.2 * math.log(max(r(), 1e-9)))  # densest at the foot
                x, z = cx + d * math.cos(a), cz + d * math.sin(a)
                j, i = self.node(x, z)
                sc = (0.55 + 0.75 * r()) * (1.0 - 0.06 * min(d - cr, 6.0))
                rot, kind, tint = r() * 6.3, DETAIL_STONES[int(r() * 3) % 3], self.tint(r, 0.06, 0.03)
                if self.h[j, i] <= DETAIL_MIN_HEIGHT or self.slope[j, i] > 1.3 or self.rock[j, i] > 0.6:
                    continue
                if not self.spots.free(x, z, 0.35 * sc):
                    continue
                self.put(kind, x, z, rot, sc, tint, True, 0.3 * sc)
                placed += 1

    def bushes_near_trees_and_rocks(self):
        """C1: small bushes near grown trees (about one tree in three) and rock piles."""
        hosts = [p for p in self.level.props
                 if (p["kind"].startswith(TREES) and p["scale"] >= 0.7) or p["kind"].startswith("rock_tor_")]
        for p in hosts:
            r = self.rand(21, p["id"])
            tor = p["kind"].startswith("rock_tor_")
            want = (1 + int(r() * 3)) if tor else (1 if r() < 0.4 else 0)
            circles = _footprint(p) if tor else [(p["x"], p["z"], 0.0)]
            placed = 0
            for _ in range(want * 8):
                if placed >= want:
                    break
                cx, cz, cr = circles[min(len(circles) - 1, int(r() * len(circles)))]
                a = r() * 2.0 * math.pi
                d = cr + (1.2 + 3.0 * r() if tor else 2.5 + 3.5 * r())
                x, z = cx + d * math.cos(a), cz + d * math.sin(a)
                j, i = self.node(x, z)
                sc = 0.45 + 0.35 * r()
                rot, kind, tint = r() * 6.3, DETAIL_BUSHES[int(r() * 3) % 3], self.tint(r, 0.06)
                if not self.open[j, i] or self.path[j, i] > 0.35 or self.mud[j, i] > 0.3:
                    continue
                if not self.spots.free(x, z, 0.9 * sc + 0.4):
                    continue
                self.put(kind, x, z, rot, sc, tint, False, 0.9 * sc)
                placed += 1

    def tuft_cluster(self, r, x0, z0, n):
        """n tufts within about 0.9 m of (x0, z0); returns how many stood."""
        placed = 0
        for k in range(n):
            a = r() * 2.0 * math.pi
            d = 0.0 if k == 0 else 0.35 + 0.6 * r()
            x, z = x0 + d * math.cos(a), z0 + d * math.sin(a)
            j, i = self.node(x, z)
            sc = 1.0 + 0.6 * r()  # low, soft tufts (C2 review: tall spikes stood out)
            rot, kind, tint = r() * 6.3, DETAIL_TUFTS[int(r() * 3) % 3], self.tint(r, 0.05, 0.02)
            if not self.open[j, i] or self.mud[j, i] > 0.35 or self.path[j, i] > 0.5:
                continue
            if not self.spots.free(x, z, 0.12):
                continue
            self.put(kind, x, z, rot, sc, tint, True, 0.0)
            placed += 1
        return placed

    def tufts(self):
        """C2: tuft clusters at grass/earth edges and along paths, sparse ones in open grass."""
        x, z, j, i, ci, cj = self.candidates(DETAIL_TUFT_SPACING, 31)
        # Tufts come and go in patches of about 10 to 25 m, never evenly.
        patchy = 0.3 + 1.7 * smoothstep(0.25, 0.8, 0.6 * _value_noise(x, z, 23.0, 32) + 0.4 * _value_noise(x, z, 9.0, 35))
        grass = self.grass[j, i]
        # Mostly on the sharp grass/earth and path edges (edge squared keeps only the steep part
        # of the change); open grass gets only a rare cluster, so they never read as an even sprinkle.
        e = self.edge[j, i]
        p = (0.45 * e * e * (grass > 0.3) + 0.003 * (grass > 0.6)) * patchy
        p = p * self.open[j, i] * (self.mud[j, i] < 0.35) * (self.path[j, i] < 0.5)
        pick = _hash01(ci, cj, 33) < p
        for jj, ii in zip(*np.nonzero(pick)):
            r = self.rand(34, int(ii), int(jj))
            n = 1 + int(r() * 3.2)
            self.tuft_cluster(r, float(x[jj, ii]), float(z[jj, ii]), n)

    def pebbles(self):
        """C3: pebbles and small dark stones on earth and paths."""
        x, z, j, i, ci, cj = self.candidates(DETAIL_BARE_SPACING, 41)
        bare = self.bare[j, i]
        ok = self.open[j, i] & (self.mud[j, i] < 0.3) & (bare > 0.45)
        u = _hash01(ci, cj, 42)
        # Fewer than before (review: dark dots everywhere when zoomed out), mostly pebbles,
        # small stones warmed towards the earth they lie on.
        for jj, ii in zip(*np.nonzero(ok & (u < 0.45 * bare))):
            r = self.rand(43, int(ii), int(jj))
            px, pz = float(x[jj, ii]), float(z[jj, ii])
            stone = r() < 0.18
            sc = (0.3 + 0.2 * r()) if stone else (0.75 + 0.4 * r())
            kind = DETAIL_STONES[2] if stone else DETAIL_PEBBLES[int(r() * 2) % 2]
            rot, tint = r() * 6.3, self.tint(r, 0.06, 0.05 if stone else 0.0)
            if not self.spots.free(px, pz, 0.25):
                continue
            self.put(kind, px, pz, rot, sc, tint, True, 0.2 if stone else 0.0)

    def fill_empty(self):
        """C4: a cluster of tufts (pebbles on bare ground) in every empty window of open land.
        Windows of DETAIL_EMPTY - DETAIL_EMPTY_CELL metres (17.5 m) are scanned every
        DETAIL_EMPTY_CELL (2.5 m): any 20 x 20 m square, wherever it lies, holds one of them
        whole, so once every such window holds a prop no 20 m square of open land is empty,
        whatever its offset (tests scan at a 1 m step). Occupancy counts prop centres and
        collider circles in 2.5 m cells; a window is open land when DETAIL_EMPTY_OPEN of its
        nodes are. A window whose cluster is refused everywhere (a path's tread, a steep
        spot) is tried again with fresh candidates, up to DETAIL_EMPTY_PASSES times."""
        lv = self.level
        C = DETAIL_EMPTY_CELL
        k = int(round((DETAIL_EMPTY - C) / C))
        cols, rows = int(math.ceil(lv.width / C)), int(math.ceil(lv.depth / C))
        occ = np.zeros((rows, cols), dtype=bool)

        def mark(x0, z0, x1, z1):
            c0, c1 = max(0, math.floor((x0 - lv.min_x) / C)), min(cols - 1, math.floor((x1 - lv.min_x) / C))
            r0, r1 = max(0, math.floor((z0 - lv.min_z) / C)), min(rows - 1, math.floor((z1 - lv.min_z) / C))
            if c0 <= c1 and r0 <= r1:
                occ[r0:r1 + 1, c0:c1 + 1] = True

        for p in lv.props:
            mark(p["x"], p["z"], p["x"], p["z"])
            if "colliders" in p:
                for cx, cz, cr in _footprint(p):
                    mark(cx - 0.7 * cr, cz - 0.7 * cr, cx + 0.7 * cr, cz + 0.7 * cr)
        # Share of open nodes per cell, then per window (summed-area table).
        per = int(round(C / HEIGHT_CELL))
        o = self.open.astype(np.float64)
        pad = np.zeros((rows * per, cols * per))
        hh, ww = min(o.shape[0], rows * per), min(o.shape[1], cols * per)
        pad[:hh, :ww] = o[:hh, :ww]
        op = pad.reshape(rows, per, cols, per).mean(axis=(1, 3))
        sat = np.pad(np.cumsum(np.cumsum(op, axis=0), axis=1), ((1, 0), (1, 0)))
        win_open = (sat[k:, k:] - sat[:-k, k:] - sat[k:, :-k] + sat[:-k, :-k]) / (k * k)
        half = k * C / 2.0
        for attempt in range(DETAIL_EMPTY_PASSES):
            left = 0
            for r_ in range(rows - k + 1):
                for c_ in range(cols - k + 1):
                    if win_open[r_, c_] < DETAIL_EMPTY_OPEN or occ[r_:r_ + k, c_:c_ + k].any():
                        continue
                    r = self.rand(51 + 7 * attempt, c_, r_)
                    x0, z0 = lv.min_x + c_ * C + half, lv.min_z + r_ * C + half
                    got = False
                    for n in range(40):
                        reach = (0.45 if n < 16 else 0.95) * (half - 0.6)  # near the middle first
                        x, z = x0 + (r() - 0.5) * 2 * reach, z0 + (r() - 0.5) * 2 * reach
                        j, i = self.node(x, z)
                        if not self.open[j, i] or not self.spots.free(x, z, 0.3):
                            continue
                        if self.bare[j, i] > 0.5 or self.path[j, i] > 0.5 or self.mud[j, i] > 0.35:
                            got = self.put(DETAIL_PEBBLES[int(r() * 2) % 2], x, z, r() * 6.3, 0.8 + 0.5 * r(),
                                           self.tint(r, 0.06), True, 0.0) is not None  # None on a path's tread
                        else:
                            got = self.tuft_cluster(r, x, z, 2 + int(r() * 2)) > 0
                        if got:
                            mark(x, z, x, z)
                            break
                    if not got:
                        left += 1
            if not left:
                break
        if left:
            print(f"fill_detail: warning: {left} open {k * C:.1f} m windows of {lv.name} are still empty after "
                  f"{DETAIL_EMPTY_PASSES} passes (C4); every candidate spot was refused there")
        self.empty_windows = left

    def run(self):
        self.counts = {}
        for rule in (self.stones_around_rocks, self.bushes_near_trees_and_rocks, self.tufts, self.pebbles,
                     self.fill_empty):
            before = self.added
            rule()
            self.counts[rule.__name__] = self.added - before
        return self.added


def _json_list(key, items):
    """{"key": [...]} with one item per line, so diffs show which item changed."""
    if not items:
        return ('{"%s": []}\n' % key).encode("utf-8")
    body = ",\n".join("  " + json.dumps(it) for it in items)
    return ('{"%s": [\n%s\n]}\n' % (key, body)).encode("utf-8")


def distance_to(target, cell, cap):
    """Euclidean distance in metres from every node to the nearest True node of `target`,
    exact up to `cap` metres and `cap` beyond it (or when there is no target)."""
    nz, nx = target.shape
    big = 1e9
    # Along x: distance in cells to the nearest target in the same row (two sweeps).
    gx = np.where(target, 0.0, big)
    for i in range(1, nx):
        gx[:, i] = np.minimum(gx[:, i], gx[:, i - 1] + 1)
    for i in range(nx - 2, -1, -1):
        gx[:, i] = np.minimum(gx[:, i], gx[:, i + 1] + 1)
    k = int(math.ceil(cap / cell))
    g2 = np.minimum(gx, k + 1) ** 2
    # Along z: the best row within k cells (exact Euclidean distance up to k cells).
    d2 = g2.copy()
    for dz in range(1, min(k, nz - 1) + 1):
        add = dz * dz
        np.minimum(d2[dz:], g2[:-dz] + add, out=d2[dz:])
        np.minimum(d2[:-dz], g2[dz:] + add, out=d2[:-dz])
    return np.minimum(np.sqrt(d2) * cell, cap)


def _fill_runs(mask, filled):
    """Spreads `filled` along each row over the runs of `mask` it touches."""
    nz, nx = mask.shape
    m = np.zeros((nz, nx + 1), dtype=bool)
    m[:, :nx] = mask
    f = np.zeros((nz, nx + 1), dtype=bool)
    f[:, :nx] = filled & mask
    flat_m, flat_f = m.ravel(), f.ravel()
    start = flat_m & ~np.concatenate([[False], flat_m[:-1]])
    ids = np.cumsum(start)
    hit = np.bincount(ids[flat_m], weights=flat_f[flat_m].astype(np.float64), minlength=int(ids[-1]) + 1) > 0
    out = flat_m & hit[ids]
    return out.reshape(nz, nx + 1)[:, :nx]


def flood_fill(mask, seed):
    """The nodes of `mask` joined (4-connected) to a node of `seed` through `mask`."""
    filled = seed & mask
    count = -1
    while int(filled.sum()) != count:
        count = int(filled.sum())
        filled = _fill_runs(mask, filled)
        filled = _fill_runs(mask.T, filled.T).T
    return filled


def open_sea(water):
    """The water nodes that belong to the open sea: water more than OPEN_SEA_CORE metres from
    land and joined to the level's edge through such water (a stream or a gorge's stream,
    narrower than twice that, never is), grown back to the waterline within the water. A level
    whose wide water never reaches its edge takes all its wide water as sea."""
    core = water & (distance_to(~water, HEIGHT_CELL, OPEN_SEA_CORE + 2.0) > OPEN_SEA_CORE)
    edge = np.zeros(water.shape, dtype=bool)
    edge[0, :] = edge[-1, :] = True
    edge[:, 0] = edge[:, -1] = True
    sea_core = flood_fill(core, core & edge)
    if not sea_core.any():
        sea_core = core
    near = water & (distance_to(sea_core, HEIGHT_CELL, OPEN_SEA_CORE + 2.0) <= OPEN_SEA_CORE + 0.5)
    return flood_fill(near, sea_core)


class _Shifter:
    """Bilinear samples of a grid shifted by a constant offset: at(ox, oz)[j, i] is the grid
    at node (i + ox, j + oz), in cells. Beyond the grid the ground is OFF_GRID metres deep, so
    it never occludes anything (a sample that mixes in an off-grid node is that deep too)."""

    OFF_GRID = -1e6

    def __init__(self, h, margin):
        self.nz, self.nx = h.shape
        self.m = int(margin) + 2
        self.p = np.full((self.nz + 2 * self.m, self.nx + 2 * self.m), self.OFF_GRID)
        self.p[self.m:self.m + self.nz, self.m:self.m + self.nx] = h

    def at(self, ox, oz):
        i0, j0 = math.floor(ox), math.floor(oz)
        fx, fz = ox - i0, oz - j0
        if max(abs(i0), abs(j0)) + 1 >= self.m:
            raise ValueError("offset beyond the shifter's margin")
        p, m, nz, nx = self.p, self.m, self.nz, self.nx
        a = p[m + j0:m + j0 + nz, m + i0:m + i0 + nx]
        b = p[m + j0:m + j0 + nz, m + i0 + 1:m + i0 + 1 + nx]
        c = p[m + j0 + 1:m + j0 + 1 + nz, m + i0:m + i0 + nx]
        d = p[m + j0 + 1:m + j0 + 1 + nz, m + i0 + 1:m + i0 + 1 + nx]
        top = a + (b - a) * fx
        return top + (c + (d - c) * fx - top) * fz


def nav_deep_water(metres):
    """navgrid.js's water rule on navigation's grid, spread to every node of the 0.5 m grid:
    (nz, nx) bool, True where the node lies in a navigation cell (the nearest NAV_CELL node,
    as cellIndex picks it) of a body of water that reaches the sea (blocked). The cells are the
    0.5 m nodes every NAV_CELL metres from the origin; a cell is water when its node is below
    NAV_WATER_LEVEL; water cells joined side to side form a body, which is the sea's when one
    of its nodes is open sea (open_sea, exactly the nodes shore.png puts below 128); inland
    bodies are drivable (polish task 18)."""
    h = np.asarray(metres, dtype=np.float64)
    nz, nx = h.shape
    step = int(round(NAV_CELL / HEIGHT_CELL))
    cells = h[::step, ::step]
    sea = open_sea(h < SEA_LEVEL)[::step, ::step]
    water = cells < NAV_WATER_LEVEL
    deep = flood_fill(water, water & sea)
    ci = np.minimum(deep.shape[1] - 1, (np.arange(nx) + step // 2) // step)
    cj = np.minimum(deep.shape[0] - 1, (np.arange(nz) + step // 2) // step)
    return deep[cj][:, ci]


def nav_rule(metres, ground):
    """Navigation's rule (src/world/navgrid.js) on every node of the 0.5 m grid: (water,
    slope, rock), (nz, nx) arrays. water: the node's navigation cell is deep water
    (nav_deep_water: the sea's; inland water is not); slope: the tangent of the height
    box-smoothed over +-NAV_SMOOTH_HALF metres, by central differences NAV_SLOPE_HALF metres
    either side, edges clipped (blocked above NAV_MAX_SLOPE); rock: rock weight above
    NAV_ROCK_LIMIT. `ground` is the (nz, nx, 8) uint8 export (ground_bytes). A node is
    drivable when none of the three holds; props are not looked at. Slope and rock are
    tested on every node, navgrid.js on each cell's node only, so this is the stricter."""
    h = np.asarray(metres, dtype=np.float64)
    nz, nx = h.shape
    r = int(round(NAV_SMOOTH_HALF / HEIGHT_CELL))
    sat = np.zeros((nz + 1, nx + 1))
    sat[1:, 1:] = np.cumsum(np.cumsum(h, axis=0), axis=1)
    ii, jj = np.arange(nx), np.arange(nz)
    a, b = np.maximum(0, ii - r), np.minimum(nx - 1, ii + r) + 1
    c, e = np.maximum(0, jj - r), np.minimum(nz - 1, jj + r) + 1
    box = ((sat[e][:, b] - sat[c][:, b] - sat[e][:, a] + sat[c][:, a])
           / ((b - a)[None, :] * (e - c)[:, None]))
    d = int(round(NAV_SLOPE_HALF / HEIGHT_CELL))
    i0, i1 = np.maximum(0, ii - d), np.minimum(nx - 1, ii + d)
    j0, j1 = np.maximum(0, jj - d), np.minimum(nz - 1, jj + d)
    gx = (box[:, i1] - box[:, i0]) / ((i1 - i0) * HEIGHT_CELL)[None, :]
    gz = (box[j1, :] - box[j0, :]) / ((j1 - j0) * HEIGHT_CELL)[:, None]
    rock = np.asarray(ground)[..., GROUND.index("rock")] > NAV_ROCK_LIMIT
    return nav_deep_water(h), np.hypot(gx, gz), rock


def bake_visibility(h, cell, sun):
    """The ground visibility of a height grid h (nz, nx; metres, node spacing `cell`) from the
    terrain alone, for the direction towards the sun `sun` (unit, y > 0). Returns float64
    (nz, nx) grids (sun, sky, clear):

    sun    0..1, the terrain's cast shadow towards the sun. One march per node towards the sun
           (steps of `cell` metres, bilinear samples) finds the horizon: the steepest
           elevation angle of the terrain seen in that direction. The sun is a disk of
           SUN_SOFT_ANGLE across: visibility is smoothstep over that angle around the sun's
           elevation, so a fixed angle gives a penumbra that widens with the distance to the
           occluder. No N.L term: the renderer multiplies N.L live, from the live height.
    clear  metres above the ground at which the hard sun ray (through the disk's centre)
           clears the terrain: max over the march of (terrain - (ground + rise * distance)),
           0 where the ground is lit. Visibility only grows with height, so one number per
           column is exact; props take lit = smoothstep(clear - s, clear + s, y - ground).
    sky    0..1, how much of the sky the terrain hides from the point: in SKY_DIRECTIONS
           directions out to SKY_RADIUS metres (far samples fade out, so a hill does not pop
           in at the radius) the horizon's elevation above the ground's own tangent plane;
           occlusion = mean over directions of sin(that elevation), sky = 1 / (1 + SKY_GAIN *
           occlusion). Measured from the tangent plane, a plain or an even slope of any tilt
           stays at 1 (the renderer shades the tilt live, from N.y); hollows, creases, the
           lower flanks of hills and the feet of cliffs and banks darken. The gain is tuned,
           not physical: an honest cosine-weighted term barely sees a 0.8 m mud low, and the
           board wants it visibly darker (see SKY_GAIN).
    Deterministic: fixed directions and distances, plain numpy, no random sampling.
    """
    h = np.asarray(h, dtype=np.float64)
    sx, sy, sz = (float(c) for c in sun)
    horiz = math.hypot(sx, sz)
    if not (sy > 0 and horiz > 0):
        raise ValueError("the sun must stand above the horizon and not straight overhead")
    ux, uz = sx / horiz, sz / horiz  # unit step towards the sun, horizontal
    rise = sy / horiz  # tangent of the sun's elevation
    elev = math.atan(rise)
    half = SUN_SOFT_ANGLE / 2
    if not elev - half > 0:
        raise ValueError("the sun stands too low for the bake")

    top, bottom = float(h.max()), float(h.min())
    sun_reach = (top - bottom) / math.tan(elev - half)  # beyond it no terrain reaches the soft ray
    steps = int(math.ceil(sun_reach / cell))
    shifter = _Shifter(h, max(steps, SKY_RADIUS / cell) + 1)

    # Sun: steepest tangent towards the sun, and the hard ray's clearance.
    steepest = np.full(h.shape, -np.inf)
    clear = np.zeros(h.shape)
    for k in range(1, steps + 1):
        d = k * cell
        rel = shifter.at(ux * k, uz * k) - h
        np.maximum(steepest, rel / d, out=steepest)
        np.maximum(clear, rel - rise * d, out=clear)
    horizon = np.arctan(steepest)  # -pi/2 where nothing was found
    sun_vis = smoothstep(-half, half, elev - horizon)

    # Sky: in each of SKY_DIRECTIONS directions the horizon's elevation above the ground's
    # own tangent plane (the slope along that direction, from central differences over
    # +-1 m), faded towards SKY_RADIUS; a plane of any tilt occludes nothing.
    pad = np.pad(h, 2, mode="edge")
    gx = (pad[2:-2, 4:] - pad[2:-2, :-4]) / (4.0 * cell)
    gz = (pad[4:, 2:-2] - pad[:-4, 2:-2]) / (4.0 * cell)
    occlusion = np.zeros(h.shape)
    for a in range(SKY_DIRECTIONS):
        ang = 2.0 * math.pi * (a + 0.5) / SKY_DIRECTIONS
        dx, dz = math.cos(ang), math.sin(ang)
        plane = np.arctan(gx * dx + gz * dz)  # the tangent plane's elevation that way
        best = np.zeros(h.shape)
        for d in SKY_DISTANCES:
            rise_d = shifter.at(dx * d / cell, dz * d / cell) - h - SKY_TOLERANCE
            above = np.arctan(rise_d / d) - plane
            fade = 1.0 - float(smoothstep(SKY_FADE * SKY_RADIUS, SKY_RADIUS, d))
            np.maximum(best, fade * np.sin(np.clip(above, 0.0, None)), out=best)
        occlusion += best
    occlusion /= SKY_DIRECTIONS
    sky_vis = 1.0 / (1.0 + SKY_GAIN * occlusion)
    return sun_vis, sky_vis, clear


def _png_chunk(kind, data):
    head = kind.encode("ascii")
    return struct.pack(">I", len(data)) + head + data + struct.pack(">I", zlib.crc32(head + data) & 0xFFFFFFFF)


def png_rgba(rgba):
    """An 8-bit RGBA PNG (colour type 6) of an (h, w, 4) uint8 array, rows from the top:
    IHDR, one IDAT (Up filter on every row, zlib level 9), IEND; no other chunks."""
    a = np.ascontiguousarray(rgba, dtype=np.uint8)
    h, w, c = a.shape
    if c != 4:
        raise ValueError("png_rgba needs 4 channels")
    rows = a.reshape(h, w * 4)
    up = rows.copy()
    up[1:] = rows[1:] - rows[:-1]  # uint8 arithmetic wraps, as the filter wants
    raw = np.empty((h, w * 4 + 1), dtype=np.uint8)
    raw[:, 0] = 2
    raw[:, 1:] = up
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + _png_chunk("IHDR", ihdr)
            + _png_chunk("IDAT", zlib.compress(raw.tobytes(), 9)) + _png_chunk("IEND", b""))
