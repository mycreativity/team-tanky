"""Kit structures in the board's style: the signal tower ruin and the old bridge.

Run headless from the repository root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/kit/structures.py

or through props.py (`--python tools/blender/kit/props.py -- --only ruin_tower`), which runs this
file's `run()` for these kinds. Options after `--` as for props.py: `--no-render` skips the
check images, `--only ruin_tower` (or `bridge_old`) builds just that kind. The helpers (geometry,
shading, export, the GLB reader, the check scene) come from props.py, imported as a module.

Output (assets/models/, only these files are written):
    near + _far: ruin_tower, bridge_old (same conventions as props.py: Blender Z-up exported as
                 glTF Y-up, metres, one material, no textures, POSITION, NORMAL, COLOR_0, _PART)
    metadata:    ruin_tower.json, bridge_old.json (the kit metadata, written from the constants
                 that build the geometry; sorted keys, fixed rounding)
Check images go to shots/structures/.

ruin_tower (palette: the board's granite and the huts' planks)
    A broken square stone signal tower of the early 20th century: 5 x 5 m, walls 0.62 m thick of
    rubble-stone masonry (stones of irregular size in wandering courses, their faces drawn in at
    the edges so the joints open into deep V-grooves, a dark recessed core behind them), stacks
    of big quoin stones at the corners, on a plinth of rough stones. Shaded like the rock kit
    (rocks.py grade: warm tops, cool grey sides leaning blue-grey, #4c4f5a in the joints). The
    top is broken off along a slanting line: about 10.5 m at the back-west corner down to about
    5 m at the front-east, stepped along the stones, loose stones on the broken edge. A
    doorway with a timber lintel in the front wall (local +Z in glTF, Blender -Y, so it faces the
    game camera at rot 0), window slits, the timber joists of two floors (those of the upper
    floor sag onto the broken east wall and stick out past it, one hangs broken from its
    socket), a timber stair along the inner back wall, fallen stones and beams at the foot (most on the front-east side,
    where the top came down) and a heap of rubble inside.
    Built for breaking: _PART per piece (RUIN_PARTS): 0 plinth and ground, 1/2 the front wall
    west and east of the door, 3/4 the back wall low and high, 5/6 the west wall low and high,
    7/8 the east wall low and high (the split at 4.5 m), 9 the door frame and lintel, 10 the
    floor joists, 11 the floorboards, 12 the stair, 13 the fallen stones and the rubble, 14 the
    fallen beams, 15 the loose stones on the broken edge.
    Collider (ruin_tower.json, for level_lib COLLIDERS): one circle of 3.2 m at the origin; it
    blocks.

bridge_old
    A single-span stone arch bridge, 22 m long and 6 m wide: a segmental arch of 12 m span with a
    ring of voussoirs, spandrel walls of rough granite courses, a projecting string course under
    low parapets with coping stones, end piers, a flat deck of worn setts and earth with wheel
    ruts and grass at the edges. Weathered: damp, mossy lower courses, a gap in one parapet,
    displaced coping stones. The arch opening is a deep recess (1.2 m) closed by a dark back wall,
    so whatever the level puts under the deck (the height map raised to the deck) never shows
    through it.
    Local frame (glTF): the origin is the top of the deck, which is flat (y = 0), because
    level_lib's place() puts a prop's y on the ground at its origin and the level raises the
    ground there to the deck. The deck runs along local x from x = -11 to x = +11, centred on
    z = 0; the faces (arch, parapets) look along +z and -z; the springing of the arch is at
    y = -5.6 (the gorge floor under the arch should lie between y = -9 and y = -5.6, i.e. the
    gorge 5.6 to 9 m deep under the deck at scale 1); the model reaches down to y = -9 (bottom).
    (It is built 6 m higher, the gorge floor at z = 0, and lowered on export: EXPORT_DROP.)
    Metadata (bridge_old.json):
        {"kind": "bridge_old", "blocks": false,
         "deck": {"axis": "x", "length": 22, "width": 6, "clear_width": 5, "height": 0, "flat": true},
         "arch": {"span": 12, "springing": -5.6, "crown": -1.4, "recess": 1.2},
         "parapet": 0.8, "bottom": -9, "frame": "..."}
    The level raises the ground along the deck strip (inside the clear width) to the deck,
    grades the road to the same height at x = +-length/2 (turned by the prop's rot), and places
    the bridge at the strip's middle: its y is then the deck height (y + scale * deck.height). The
    strip should sit a little (about 0.05 m) under the deck top so the deck's own surface draws
    over it, or the bridge be placed that much higher. It does not block; the parapets are visual
    only.
    _PART: 0 the core and abutments, 1 the arch ring, 2/3 the south and north spandrel faces, 4/5
    the south and north parapets, 6 the deck, 7 the string courses and end piers.

The script is deterministic: fixed seeds, sorted iteration, nothing depends on time; running it
twice gives byte-identical files.
"""

import json
import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as kit  # noqa: E402  (helpers; props.py builds only when run as the main script)

Geo, merge, add_hull, fib_sphere = kit.Geo, kit.merge, kit.add_hull, kit.fib_sphere
hexc, lerp, lerp3, mul3, smooth, hash01 = kit.hexc, kit.lerp, kit.lerp3, kit.mul3, kit.smooth, kit.hash01
box_at, add_box, board, wood_shader, plank_tone = kit.box_at, kit.add_box, kit.board, kit.wood_shader, kit.plank_tone
TAU, UP = kit.TAU, kit.UP

OUT_DIR = kit.OUT_DIR
SHOT_DIR = os.path.join(kit.ROOT, "shots", "structures")

KINDS = ["ruin_tower", "bridge_old"]
NAMES = KINDS + [k + "_far" for k in KINDS]  # exported files, without .glb
# Triangle limits (near, far). Both are one-off landmarks (one or two in a level), so they get
# more than a hut: every stone of their walls is its own block.
LIMITS = {"ruin_tower": (6000, 500), "bridge_old": (6000, 500)}

# Palette (sRGB): the board's granite as the rock kit grades it (rocks.py TOP_WARM ... CRACK: the
# same `rock` family in the game, calibrated there against the board crops: lit tops read about
# #a89c86, lit sides about #9a9690, shadow sides, joints and undersides deep blue-grey #4c4f5a),
# and the huts' planks
TOP_WARM = hexc("#bfb6a6")  # lit tops
SIDE_COOL = hexc("#a4a19c")  # sides
SIDE_BLUE = hexc("#6e727e")  # steep faces lean blue-grey
STONE_SHADE = hexc("#4c4f5a")  # joints, undersides, occlusion
STONE_CRACK = hexc("#2e3038")  # the deepest joints
STONE_DARK = hexc("#34363c")  # the arch's back wall: a deep recess in shade
MOSS = hexc("#4f5a2c")  # rocks.py GRASS_DARK: moss on stone, a dark olive skin
GRASS = hexc("#75823c")
EARTH = hexc("#a2845a")  # the ground's earth, on the bridge deck
SETT = hexc("#9a8e78")
WOOD_DARK, WOOD_LIGHT = kit.WOOD_DARK, kit.WOOD_LIGHT


def stone_shader(tone, damp=1.2, moss=0.0, ao_lo=0.32):
    """Granite graded as rocks.py grades its boulders, direction-free: warm on up-facing faces,
    cool grey on the sides leaning blue-grey on steep ones, deep blue-grey in occlusion (joints,
    inside, undersides), darker feet (damp). `tone` multiplies the palette per stone; `moss`
    greens the up-facing faces; `ao_lo` above 0.32 weakens the occlusion term (far models, whose
    big faces have too few corners for it)."""
    occl = max(0.0, min(1.0, (1.0 - ao_lo) / 0.68))

    def sh(c):
        up = c.fn.z
        col = lerp3(SIDE_COOL, TOP_WARM, smooth(0.25, 0.85, up))
        col = lerp3(col, SIDE_BLUE, 0.3 * (1.0 - smooth(-0.3, 0.45, up)))
        if up < -0.1:
            col = lerp3(col, STONE_SHADE, 0.25 + 0.35 * smooth(-0.1, -0.7, up))
        col = (col[0] * tone[0], col[1] * tone[1], col[2] * tone[2])
        if moss > 0.0:
            col = lerp3(col, MOSS, moss * (0.35 + 0.65 * smooth(0.0, 0.8, up)))
        dark = min(1.0, (1.0 - c.ao) * 1.35) * occl
        col = lerp3(col, STONE_SHADE, smooth(0.08, 0.55, dark) * 0.85)
        col = lerp3(col, STONE_CRACK, smooth(0.55, 0.95, dark) * 0.85)
        if damp > 0.0:
            col = mul3(col, lerp(0.74, 1.0, smooth(0.0, damp, c.p.z)))
        return col

    return sh


def flat_shader(col, ao_lo=0.35):
    def sh(c):
        return mul3(col, lerp(ao_lo, 1.0, smooth(0.05, 0.55, c.ao)))

    return sh


def stone_tone(rng):
    """Per-block variation: lighter or darker, now and then warmer or cooler, a few dark stones."""
    k = rng.uniform(0.86, 1.08)
    r = rng.random()
    if r < 0.1:
        k *= 0.8  # a dark, weathered stone
    if r < 0.26:
        return (k * 1.05, k * 1.0, k * 0.93)  # warm, iron-stained
    if r < 0.42:
        return (k * 0.95, k * 0.98, k * 1.03)  # cool grey
    return (k, k, k)


def block(geo, corners, part, shader, bottom=False):
    """A hexahedron from 8 corners (bottom 4 then top 4, counter-clockwise) like props.add_box;
    without its bottom face (it rests on the course below) unless `bottom`."""
    ctr = sum(corners, Vector((0, 0, 0))) / 8.0
    quads = ((4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7))
    if bottom:
        quads = ((0, 1, 2, 3),) + quads
    for quad in quads:
        out = sum((corners[k] for k in quad), Vector((0, 0, 0))) / 4.0 - ctr
        a, b, c, d = (geo.vert(corners[k], part) for k in quad)
        geo.tri(a, b, c, shader, "flat", outward=out)
        geo.tri(a, c, d, shader, "flat", outward=out)


def rough_block(geo, rng, lo, hi, part, shader, jit=0.025, bottom=False, rot=None, pivot=None):
    """An axis block from lo to hi with its corners jittered a little (hand-cut stone)."""
    pts = []
    for z in (lo.z, hi.z):
        for x, y in ((lo.x, lo.y), (hi.x, lo.y), (hi.x, hi.y), (lo.x, hi.y)):
            pts.append(Vector((x + rng.uniform(-jit, jit), y + rng.uniform(-jit, jit), z + rng.uniform(-jit, jit) * 0.6)))
    if rot is not None:
        pv = pivot if pivot is not None else (lo + hi) / 2
        pts = [pv + rot @ (p - pv) for p in pts]
    block(geo, pts, part, shader, bottom)


def lay_course(rng, a, b, lmin, lmax, quoin=None):
    """Split [a, b] into block lengths between lmin and lmax (the last one fits); `quoin`
    (length range) for the first and last block. Returns [(x0, x1, is_end)]."""
    out = []
    x = a
    first = True
    while x < b - 1e-6:
        lo, hi = (quoin if quoin and first else (lmin, lmax))
        w = rng.uniform(lo, hi)
        if b - (x + w) < lmin * 0.6:
            w = b - x
        out.append((x, min(b, x + w), first or x + w >= b - 1e-6))
        x += w
        first = False
    return out


# ---------------------------------------------------------------------------
# The signal tower ruin
# ---------------------------------------------------------------------------

RT_W = 5.0  # outer wall size, square
RT_T = 0.62  # wall thickness
RT_PLINTH = 0.32  # top of the plinth course
RT_FLOOR1 = 3.5  # first floor (joists)
RT_FLOOR2 = 6.7  # second floor (joists)
RT_SPLIT = 4.5  # wall parts split into low and high here
RT_DOOR = (-0.55, 0.55, 2.2)  # x0, x1 and top of the doorway in the front wall
RT_COLLIDER = 3.2
RT_TOP = 10.9  # no block above this
RUIN_PARTS = {"plinth": 0, "wall_front_w": 1, "wall_front_e": 2, "wall_back_low": 3, "wall_back_high": 4,
              "wall_west_low": 5, "wall_west_high": 6, "wall_east_low": 7, "wall_east_high": 8, "door": 9,
              "beams": 10, "floorboards": 11, "stair": 12, "fallen_stones": 13, "fallen_beams": 14,
              "loose_top": 15}
# openings: wall -> [(t0, t1, z0, z1)] along the wall (x for front/back, y for west/east)
RT_OPENINGS = {
    "front": [(RT_DOOR[0], RT_DOOR[1], -1.0, RT_DOOR[2])],
    "back": [(-0.25, 0.25, 5.4, 6.4)],
    "west": [(-0.2, 0.2, 3.9, 5.0), (0.6, 0.95, 7.4, 8.4)],
    "east": [(0.35, 0.7, 4.1, 5.0)],
}


def rt_break(x, y):
    """Height of the break plane: 11.75 m at the back-west corner, 5.25 m at the front-east (the
    blocks stay up to about 1 m under it and never above RT_TOP, see ruin_layout)."""
    return 8.5 + 0.7 * y - 0.6 * x


def rt_wall_part(wall, t, z):
    if wall == "front":
        return RUIN_PARTS["wall_front_w" if t < 0 else "wall_front_e"]
    return RUIN_PARTS["wall_%s_%s" % (wall, "low" if z < RT_SPLIT else "high")]


RT_QUOIN = 1.05  # the corner stones reach this far along each wall from the corner
RT_RES = 0.05  # metres: the step of a wall's skyline (ruin_layout)


def rt_jag(xc, yc, z):
    """How far under the break plane a stone at (xc, yc), resting at z, still stays (-0.95..0.15)."""
    return -1.1 * hash01(int(xc * 10 + 500), int(yc * 10 + 500), int(z * 10), 31) ** 1.6 + 0.15


def rt_centre(wall, t):
    h = RT_W / 2
    return {"front": (t, -h + RT_T / 2), "back": (t, h - RT_T / 2), "west": (-h + RT_T / 2, t), "east": (h - RT_T / 2, t)}[wall]


def rt_keep(wall, t, z0, z1):
    """(kept, loose) for a stone of `wall` centred at t from z0 to z1: it stays when its top is
    under the break plane less its own jag (and RT_TOP); those near the edge are loose."""
    xc, yc = rt_centre(wall, t)
    limit = min(RT_TOP, rt_break(xc, yc) + rt_jag(xc, yc, z0))
    loose = z1 > limit - 0.55 and hash01(int(xc * 10 + 500), int(yc * 10 + 500), int(z0 * 10), 47) < 0.45
    return z1 <= limit, loose


def ruin_quoins(rng, out):
    """Stacks of big corner stones, each reaching RT_QUOIN along both walls: one stone over the
    corner along one wall and its partner along the other, the long side alternating per stone."""
    h = RT_W / 2
    for ci, (sx, sy) in enumerate(((-1, -1), (1, -1), (1, 1), (-1, 1))):
        xw = "front" if sy < 0 else "back"
        yw = "west" if sx < 0 else "east"
        z = RT_PLINTH
        k = 0
        alive = {xw: True, yw: True}
        while z < RT_TOP:
            hgt = rng.uniform(0.5, 0.74)
            over_x = (k + ci) % 2 == 0  # the stone along the x wall covers the corner
            spans = []
            for wall, covers in ((xw, over_x), (yw, not over_x)):
                s_ = 1 if (sx if wall == xw else sy) > 0 else -1
                inner = h - (0.0 if covers else RT_T)
                t0, t1 = sorted((s_ * inner, s_ * (h - RT_QUOIN)))
                spans.append((wall, t0, t1))
            for wall, t0, t1 in spans:
                if not alive[wall]:
                    continue
                keep, loose = rt_keep(wall, (t0 + t1) / 2, z, z + hgt)
                if not keep:
                    alive[wall] = False
                    continue
                out.append(dict(wall=wall, t0=t0, t1=t1, z0=z, z1=z + hgt, quoin=True, loose=loose,
                                part=RUIN_PARTS["loose_top"] if loose else rt_wall_part(wall, (t0 + t1) / 2, z)))
            z += hgt
            k += 1


def ruin_fill(rng, wall, out):
    """One wall between its quoins, filled like rubble masonry: a skyline of the stones laid so
    far; the next stone goes on its lowest point, as long as the skyline there stays level
    within 0.12 m and up to a random length, with a random height, so the courses wander and
    the stones differ in size. Openings are skipped (stones stop under them and carry on over
    them); a stone over the break plane ends its stretch of the skyline for good."""
    h = RT_W / 2
    a = -h + RT_QUOIN
    n = int(round((2 * h - 2 * RT_QUOIN) / RT_RES))
    sky = [RT_PLINTH] * n
    dead = [False] * n
    opens = []
    for o0, o1, oz0, oz1 in RT_OPENINGS[wall]:
        oz1 = max(oz1, RT_DOOR[2] + 0.26) if wall == "front" and o0 == RT_DOOR[0] else oz1  # over the timber lintel
        i0, i1 = int(round((o0 - a) / RT_RES)), int(round((o1 - a) / RT_RES)) - 1
        opens.append([max(0, i0), min(n - 1, i1), oz0, oz1, False])
    t_at = lambda i: a + i * RT_RES  # noqa: E731
    for _ in range(4000):
        alive = [i for i in range(n) if not dead[i]]
        if not alive:
            break
        i0 = min(alive, key=lambda i: (sky[i], i))
        base0 = sky[i0]
        # an opening under this point: carry the skyline over it once the stones reach it
        jumped = False
        for o in opens:
            if not o[4] and o[0] <= i0 <= o[1] and base0 >= o[2] - 0.12:
                for i in range(o[0], o[1] + 1):
                    sky[i] = max(sky[i], o[3])
                o[4] = True
                jumped = True
        if jumped:
            continue
        cap = None
        for o in opens:
            if not o[4] and o[0] <= i0 <= o[1]:
                cap = o[2]
        want = int(round(rng.uniform(0.45, 1.35) / RT_RES))
        j = i0
        while j + 1 < n and j + 1 - i0 + 1 <= want and not dead[j + 1] and sky[j + 1] <= base0 + 0.12:
            if any(not o[4] and (o[0] <= j + 1 <= o[1]) != (o[0] <= i0 <= o[1]) for o in opens):
                break  # stones do not reach into or out of an opening's stretch
            j += 1
        base = max(sky[i0:j + 1])
        if (j - i0 + 1) * RT_RES < 0.3:
            # a narrow pocket between higher stones: a small stone up to its lower neighbour
            nb = [sky[i] for i in (i0 - 1, j + 1) if 0 <= i < n and not dead[i]]
            top = min(nb) if nb else base + 0.3
            top = max(top, base + 0.12)
        else:
            top = base + rng.uniform(0.3, 0.7)
        if cap is not None and top > cap:
            top = max(cap, base + 0.12) if base < cap - 0.12 else top
        t0, t1 = t_at(i0), t_at(j + 1)
        keep, loose = rt_keep(wall, (t0 + t1) / 2, base, top)
        if not keep:
            for i in range(i0, j + 1):
                dead[i] = True
            continue
        out.append(dict(wall=wall, t0=t0, t1=t1, z0=base, z1=top, quoin=False, loose=loose,
                        part=RUIN_PARTS["loose_top"] if loose else rt_wall_part(wall, (t0 + t1) / 2, base)))
        for i in range(i0, j + 1):
            sky[i] = top


def ruin_layout():
    """The stones of the four walls as [dict(wall, t0, t1, z0, z1, quoin, loose, part)] (t along
    the wall: x for front and back, y for west and east): the corner quoins, then the rubble
    fill of each wall. Shared by the near and the far model."""
    rng = random.Random(7350)
    out = []
    ruin_quoins(rng, out)
    for wall in ("front", "back", "west", "east"):
        ruin_fill(rng, wall, out)
    return out


def rt_box(wall, t0, t1):
    """(x0, x1, y0, y1) of a stretch t0..t1 of a wall."""
    h = RT_W / 2
    if wall in ("front", "back"):
        yo = -h if wall == "front" else h - RT_T
        return t0, t1, yo, yo + RT_T
    xo = -h if wall == "west" else h - RT_T
    return xo, xo + RT_T, t0, t1


def rt_faces(lo, hi, ch):
    """The faces of a wall stone on the tower's outside (inset ch) and inside (ch / 2)."""
    h = RT_W / 2
    faces = []
    for ax in (0, 1):
        for v in (lo[ax], hi[ax]):
            if abs(abs(v) - h) < 0.06:
                faces.append((ax, v, ch))
            elif abs(abs(v) - (h - RT_T)) < 0.06:
                faces.append((ax, v, ch * 0.5))
    return faces


def stone(geo, rng, lo, hi, part, shader, faces, jit=0.03, rot=None, pivot=None, bottom=False):
    """A dressed rubble stone: a block from lo to hi whose seen faces, `faces` [(axis, coordinate,
    inset)], are drawn in by their inset at the edges, so the joints between neighbours open into
    deep V-grooves and the stone reads rounded; corners jittered."""
    pts = [Vector((x, y, z)) for z in (lo.z, hi.z) for x, y in ((lo.x, lo.y), (hi.x, lo.y), (hi.x, hi.y), (lo.x, hi.y))]
    ctr = (lo + hi) / 2
    out = []
    for p in pts:
        q = p.copy()
        for ax, v, inset in faces:
            if abs(p[ax] - v) < 1e-6:
                for o in (0, 1, 2):
                    if o == ax:
                        continue
                    d = ctr[o] - p[o]
                    q[o] = q[o] + math.copysign(min(inset, abs(d) * 0.45), d) if abs(q[o] - p[o]) < 1e-9 else q[o]
        q += Vector((rng.uniform(-jit, jit), rng.uniform(-jit, jit), rng.uniform(-jit, jit) * 0.6))
        out.append(q)
    if rot is not None:
        pv = pivot if pivot is not None else ctr
        out = [pv + rot @ (p - pv) for p in out]
    block(geo, out, part, shader, bottom)


def ruin_walls(geo, rng, layout):
    """The wall stones, joints open, each face a little in or out, loose ones on the broken edge
    turned a little; behind them a recessed dark core, so the joints read deep."""
    for b in layout:
        x0, x1, y0, y1 = rt_box(b["wall"], b["t0"], b["t1"])
        g = 0.02
        push = rng.uniform(-0.04, 0.04)
        if b["wall"] in ("front", "back"):
            lo, hi = Vector((x0 + g, y0 + push, b["z0"])), Vector((x1 - g, y1 + push, b["z1"] - 0.03))
        else:
            lo, hi = Vector((x0 + push, y0 + g, b["z0"])), Vector((x1 + push, y1 - g, b["z1"] - 0.03))
        tone = stone_tone(rng)
        if b["quoin"]:
            tone = mul3(tone, 1.05)  # dressed quoins, a shade lighter
        damp = b["z0"] < 1.2
        moss = (0.3 if damp else 0.14) if rng.random() < (0.55 if damp else 0.14) else 0.0
        rot = None
        if b["loose"]:
            rot = Matrix.Rotation(rng.uniform(-0.14, 0.14), 3, "Z") @ Matrix.Rotation(rng.uniform(-0.09, 0.09), 3, "X")
        ch = rng.uniform(0.05, 0.1) if not b["quoin"] else rng.uniform(0.03, 0.06)
        stone(geo, rng, lo, hi, b["part"], stone_shader(tone, damp=1.6, moss=moss), rt_faces(lo, hi, ch), rot=rot)
    # the core: 0.5 m columns, 0.1 m behind both faces, up to just under the stones over them
    core = stone_shader((0.62, 0.63, 0.68), damp=1.6)
    h = RT_W / 2
    for wall in ("front", "back", "west", "east"):
        a, b_ = (-h, h) if wall in ("front", "back") else (-h + RT_T, h - RT_T)
        n = int(round((b_ - a) / 0.5))
        for i in range(n):
            t0, t1 = a + (b_ - a) * i / n, a + (b_ - a) * (i + 1) / n
            top = min(rt_wall_top(layout, wall, t0 + (t1 - t0) * (k + 0.5) / 4) for k in range(4)) - 0.12
            spans = [(RT_PLINTH - 0.05, top)]
            for o0, o1, oz0, oz1 in RT_OPENINGS[wall]:
                if t0 < o1 and t1 > o0:
                    lo_z = oz0 if oz0 > RT_PLINTH else RT_PLINTH - 0.05
                    spans = [(z0, min(z1, lo_z)) for z0, z1 in spans] + [(max(z0, oz1 + 0.05), z1) for z0, z1 in spans]
            x0, x1, y0, y1 = rt_box(wall, t0, t1)
            for z0, z1 in spans:
                if z1 - z0 < 0.2:
                    continue
                if wall in ("front", "back"):
                    lo, hi = Vector((x0, y0 + 0.1, z0)), Vector((x1, y1 - 0.1, z1))
                else:
                    lo, hi = Vector((x0 + 0.1, y0, z0)), Vector((x1 - 0.1, y1, z1))
                pts = [Vector((x, y, z)) for z in (lo.z, hi.z) for x, y in ((lo.x, lo.y), (hi.x, lo.y), (hi.x, hi.y), (lo.x, hi.y))]
                block(geo, pts, rt_wall_part(wall, (t0 + t1) / 2, z0), core)


def ruin_plinth(geo, rng):
    """The plinth: a course of rough stones round the foot, standing out from the wall."""
    h = RT_W / 2
    for side in range(4):
        n = 6
        for i in range(n):
            t = -h + (i + 0.5) * RT_W / n + rng.uniform(-0.1, 0.1)
            if side == 0 and RT_DOOR[0] - 0.2 < t < RT_DOOR[1] + 0.2:
                continue  # the threshold goes here
            c = [Vector((t, -h, 0)), Vector((t, h, 0)), Vector((-h, t, 0)), Vector((h, t, 0))][side]
            along = Vector((1, 0, 0)) if side < 2 else Vector((0, 1, 0))
            across = Vector((0, 1, 0)) if side < 2 else Vector((1, 0, 0))
            pts = []
            for p in fib_sphere(9, rng, 0.35):
                q = c + along * (p.x * RT_W / n * 0.6) + across * (p.y * 0.4) + Vector((0, 0, -0.3 + (p.z * 0.5 + 0.5) * (RT_PLINTH + 0.32)))
                pts.append(q)
            add_hull(geo, pts, RUIN_PARTS["plinth"], stone_shader(mul3(stone_tone(rng), 0.92), moss=0.25), "soft")
    # threshold stone and the ground inside (earth and grit, seen through the door and the top)
    box_at(geo, ((RT_DOOR[0] + RT_DOOR[1]) / 2, -h + RT_T / 2, RT_PLINTH - 0.1), (RT_DOOR[1] - RT_DOOR[0] + 0.3, RT_T + 0.2, 0.2),
           RUIN_PARTS["plinth"], stone_shader((1.02, 1.0, 0.97)))
    box_at(geo, (0, 0, 0.1), (RT_W - 2 * RT_T + 0.1, RT_W - 2 * RT_T + 0.1, 0.2), RUIN_PARTS["plinth"],
           flat_shader(mul3(EARTH, 0.7)))


def rt_wall_top(layout, wall, t):
    """The height of the highest block of `wall` over the point t along it (0 if none)."""
    return max([b["z1"] for b in layout if b["wall"] == wall and b["t0"] <= t <= b["t1"]] or [0.0])


def ruin_timber(geo, rng, layout):
    """Door frame and lintel, the joists of both floors, a few floorboards, the stair."""
    h = RT_W / 2
    inner = h - RT_T
    P = RUIN_PARTS
    dark = wood_shader(mul3(WOOD_DARK, 0.8))
    beam = lambda: wood_shader(mul3(lerp3(WOOD_DARK, WOOD_LIGHT, rng.uniform(0.0, 0.6)), rng.uniform(0.85, 1.0)))  # noqa: E731
    # Doorway: a heavy lintel through the wall, two posts, half a door hanging inside.
    d0, d1, dt = RT_DOOR
    box_at(geo, ((d0 + d1) / 2, -h + RT_T / 2, dt + 0.13), (d1 - d0 + 0.6, RT_T + 0.04, 0.26), P["door"], dark)
    for x in (d0 + 0.06, d1 - 0.06):
        box_at(geo, (x, -h + 0.1, (RT_PLINTH + dt) / 2), (0.12, 0.14, dt - RT_PLINTH), P["door"], dark)
    door = Geo()
    for i in range(2):
        board(door, (i * 0.27 + 0.135, 0, 0.05), (i * 0.27 + 0.135, 0, 1.75 - i * 0.35), 0.25, 0.05, (0, -1, 0), P["door"],
              wood_shader(plank_tone(rng)))
    board(door, (0.03, 0.04, 0.4), (0.5, 0.04, 0.42), 0.1, 0.04, (0, 1, 0), P["door"], dark)
    swing = Matrix.Rotation(math.radians(-112.0), 3, "Z") @ Matrix.Rotation(math.radians(9.0), 3, "Y")
    hinge = Vector((d0 + 0.1, -h + RT_T + 0.02, RT_PLINTH + 0.02))
    door.transform(lambda p: hinge + swing @ p)
    merge(geo, door)
    # First floor: joists along x, their ends in the side walls; one broken, hanging.
    for i, y in enumerate((-1.35, -0.45, 0.45, 1.35)):
        if i == 1:
            a = Vector((-h + 0.2, y, RT_FLOOR1))
            b = Vector((0.2, y, RT_FLOOR1 - 0.08))
            board(geo, a, b, 0.22, 0.24, (0, 0, 1), P["beams"], beam())
            # the other half came down: from its socket in the east wall to the rubble below
            board(geo, Vector((h - 0.2, y + 0.05, RT_FLOOR1)), Vector((0.7, y + 0.3, 0.6)), 0.22, 0.24, (0, 0.2, 1), P["beams"], beam())
            continue
        board(geo, (-h + 0.2, y, RT_FLOOR1 + rng.uniform(-0.03, 0.03)), (h - 0.2, y, RT_FLOOR1 + rng.uniform(-0.05, 0.02)),
              0.22, 0.24, (0, 0, 1), P["beams"], beam())
    # A few floorboards left on the first floor in the back-west corner (along y, on the joists).
    x = -inner + 0.05
    for i in range(5):
        w = rng.uniform(0.24, 0.3)
        y0, y1 = 0.2 + rng.uniform(-0.2, 0.1), inner - 0.03
        if i == 3:
            y0 += 0.6
        board(geo, (x + w / 2, y0, RT_FLOOR1 + 0.145), (x + w / 2, y1, RT_FLOOR1 + 0.145), w - 0.02, 0.05, (0, 0, 1),
              P["floorboards"], wood_shader(plank_tone(rng)))
        x += w + rng.uniform(0.0, 0.03)
    # Second floor: joists along x from their sockets in the west wall. Where the east wall
    # broke away under them they sag onto its broken top and run on past it, broken off: the
    # beams that stick out of the ruin on its east side.
    for i, yj in enumerate((-1.35, -0.45, 0.45, 1.35)):
        west = Vector((-h + 0.2, yj, RT_FLOOR2 + rng.uniform(-0.03, 0.03)))
        if i == 2:  # broken off short, still level in its socket
            board(geo, west, Vector((rng.uniform(-0.1, 0.4), yj + 0.05, west.z - 0.08)), 0.22, 0.24, (0, 0, 1), P["beams"], beam())
            continue
        top = rt_wall_top(layout, "east", yj)
        if top > RT_FLOOR2 - 0.1:  # the wall still holds it
            board(geo, west, Vector((h - 0.2, yj, west.z)), 0.22, 0.24, (0, 0, 1), P["beams"], beam())
            continue
        rest = Vector((h - RT_T / 2, yj, top + 0.12))
        d = (rest - west).normalized()
        end = west + d * ((h + rng.uniform(0.9, 1.4) - west.x) / d.x)
        end.y += rng.uniform(-0.12, 0.12)
        board(geo, west, end, 0.22, 0.24, (0, 0, 1), P["beams"], beam())
    # A broken joist hanging from its socket in the west wall at the second floor.
    board(geo, Vector((-h + 0.25, -0.8, RT_FLOOR2 - 0.05)), Vector((-0.6, -1.1, RT_FLOOR2 - 1.9)), 0.2, 0.22, (0, 1, 0.3),
          P["beams"], beam())
    # Floorboards on the second floor at the back-west corner (along y, across the joists).
    x = -inner + 0.03
    for i in range(4):
        w = rng.uniform(0.24, 0.3)
        y0 = rng.uniform(-0.1, 0.5) if i < 3 else 1.0
        board(geo, (x + w / 2, y0, RT_FLOOR2 + 0.145), (x + w / 2, inner - 0.03, RT_FLOOR2 + 0.145 + rng.uniform(-0.02, 0.02)),
              w - 0.02, 0.05, (0, 0, 1), P["floorboards"], wood_shader(plank_tone(rng)))
        x += w + rng.uniform(0.0, 0.03)
    # The stair along the inner back wall: from the ground at the west up to the first floor at
    # the east; two stringers, treads (a few gone), and the stub of the next flight.
    sy0, sy1 = inner - 0.85, inner - 0.05
    xa, xb = -inner + 0.35, inner - 0.3
    za, zb = RT_PLINTH - 0.05, RT_FLOOR1 + 0.1
    for yy in (sy0 + 0.04, sy1 - 0.04):
        board(geo, (xa - 0.2, yy, za), (xb, yy, zb), 0.26, 0.06, (0, 1, 0), P["stair"], dark)
    n = 13
    for i in range(n):
        if i in (5, 9):
            continue  # treads gone
        t = (i + 0.5) / n
        xc, zc = lerp(xa, xb, t), lerp(za, zb, t) + 0.12
        sh = wood_shader(plank_tone(rng))
        board(geo, (xc, sy0 + 0.02, zc), (xc + rng.uniform(-0.03, 0.03), sy1 - 0.02 - (0.25 if i == 11 else 0.0), zc),
              0.24, 0.05, (0, 0, 1), P["stair"], sh)
    # the second flight up the east wall: a stringer and two treads left, broken off
    board(geo, (inner - 0.45, inner - 0.9, RT_FLOOR1 + 0.15), (inner - 0.45, 0.2, RT_FLOOR1 + 1.6), 0.26, 0.06, (1, 0, 0),
          P["stair"], dark)
    for i in range(2):
        yc = inner - 1.1 - i * 0.32
        zc = RT_FLOOR1 + 0.35 + i * 0.32
        board(geo, (inner - 0.05, yc, zc), (inner - 0.8, yc, zc), 0.24, 0.05, (0, 0, 1), P["stair"], wood_shader(plank_tone(rng)))


def ruin_fallen_layout():
    """The big fallen stones at the foot, most on the front-east side where the top came down:
    [(corners, centre)] with the corners of each turned block (8, as for `block`). Shared by
    the near model (one block each) and the far one (a few low heaps over them)."""
    rng = random.Random(7354)
    h = RT_W / 2
    out = []
    for i in range(22):
        if i < 14:  # front-east
            a = rng.uniform(-1.25, 0.15)  # angle from +x, clockwise to -y
            r = rng.uniform(h + 0.4, h + 1.7)
        else:
            a = rng.uniform(-math.pi, math.pi)
            r = rng.uniform(h + 0.3, h + 1.1)
        c = Vector((math.cos(a) * r, math.sin(a) * r, 0))
        c.x = max(-h - 1.5, min(h + 1.6, c.x))
        c.y = max(-h - 1.7, min(h + 1.2, c.y))
        L, W, H = rng.uniform(0.6, 1.1), RT_T * rng.uniform(0.8, 1.0), rng.uniform(0.38, 0.5)
        sink = rng.uniform(0.08, 0.18)
        rot = Matrix.Rotation(rng.uniform(0, TAU), 3, "Z") @ Matrix.Rotation(rng.uniform(-0.35, 0.35), 3, "X") @ \
            Matrix.Rotation(rng.uniform(-0.25, 0.25), 3, "Y")
        if abs(c.x) < h + 0.15 and abs(c.y) < h + 0.15:
            continue
        if c.y < -h and RT_DOOR[0] - 0.4 < c.x < RT_DOOR[1] + 0.4:
            continue  # keep the doorway clear
        pv = Vector((c.x, c.y, H / 2 - sink))
        pts = [pv + rot @ Vector((sx * L / 2, sy * W / 2, sz * H / 2)) for sz in (-1, 1)
               for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        out.append((pts, c))
    return out


def ruin_fallen(geo, rng):
    """Fallen stones at the foot, small rubble between them, a heap of rubble inside, two fallen
    beams."""
    h = RT_W / 2
    P = RUIN_PARTS
    for pts, c in ruin_fallen_layout():
        pts = [p + Vector((rng.uniform(-0.04, 0.04), rng.uniform(-0.04, 0.04), rng.uniform(-0.02, 0.02))) for p in pts]
        block(geo, pts, P["fallen_stones"], stone_shader(stone_tone(rng), moss=0.15), bottom=True)
    # small rubble between the big stones, and the heap inside
    for i in range(10):
        a = rng.uniform(-1.4, 0.4)
        r = rng.uniform(h + 0.2, h + 1.4)
        c = Vector((math.cos(a) * r, math.sin(a) * r, 0))
        pts = [c + Vector((p.x * 0.35, p.y * 0.3, max(-0.1, p.z * 0.22))) for p in fib_sphere(7, rng, 0.4)]
        add_hull(geo, pts, P["fallen_stones"], stone_shader(stone_tone(rng)), "soft")
    inner = h - RT_T
    pts = []
    for p in fib_sphere(14, rng, 0.3):
        pts.append(Vector((0.55 + p.x * 1.2, -0.3 + p.y * 1.1, 0.15 + max(0.0, p.z) * 1.0)))
    add_hull(geo, pts, P["fallen_stones"], stone_shader((0.92, 0.9, 0.86)), "soft")
    for i in range(7):
        c = Vector((rng.uniform(-inner + 0.4, inner - 0.4), rng.uniform(-inner + 0.4, 0.6), 0.2))
        rough_block(geo, rng, c - Vector((0.35, 0.28, 0.0)), c + Vector((0.35, 0.28, 0.4)), P["fallen_stones"],
                    stone_shader(stone_tone(rng)), rot=Matrix.Rotation(rng.uniform(0, TAU), 3, "Z") @
                    Matrix.Rotation(rng.uniform(-0.4, 0.4), 3, "X"))
    # two beams that came down with the top: on the ground on the east side, one on the stones
    board(geo, (h + 0.5, -2.9, 0.12), (h + 1.3, 0.4, 0.14), 0.22, 0.24, (0, 0, 1), P["fallen_beams"],
          wood_shader(mul3(WOOD_DARK, 0.9)))
    board(geo, (1.1, -h - 1.6, 0.12), (h + 1.2, -h - 0.4, 0.55), 0.2, 0.22, (0, 0, 1), P["fallen_beams"],
          wood_shader(mul3(lerp3(WOOD_DARK, WOOD_LIGHT, 0.4), 0.95)))


def build_ruin(kind, far):
    geo = Geo()
    if far:
        return [(kind, ruin_far(geo))]
    rng = random.Random(7351)
    layout = ruin_layout()
    ruin_plinth(geo, rng)
    ruin_walls(geo, rng, layout)
    ruin_timber(geo, random.Random(7352), layout)
    ruin_fallen(geo, random.Random(7353))
    return [(kind, geo)]


def ruin_far(geo):
    """The far model, from the near model's own layout: each wall as a few slabs as high as the
    mean of the near wall's top over them (so the broken edge keeps its steps), the stretch over
    the door, the lintel and a dark doorway, the joists that stick out, the stair as one board,
    the plinth, and the fallen stones as low heaps over pairs. Fitted to the near
    model's box by props.fit_far."""
    P = RUIN_PARTS
    h = RT_W / 2
    layout = ruin_layout()
    # big faces have their corners only: less occlusion than the blocks, which their own joints
    # darken (matched to the near model's mean colour in the LOD renders)
    stone = stone_shader((0.85, 0.85, 0.85), damp=1.6, ao_lo=0.6)

    def slab(wall, t0, t1, z0, z1, part):
        x0, x1, y0, y1 = rt_box(wall, t0, t1)
        pts = [Vector((x, y, z)) for z in (z0, z1) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
        block(geo, pts, part, stone)

    def mean_top(wall, t0, t1):
        ts = [t0 + (t1 - t0) * (i + 0.5) / 8 for i in range(8)]
        return sum(rt_wall_top(layout, wall, t) for t in ts) / len(ts)

    for wall in ("back", "west", "east"):
        a, b = (-h, h) if wall == "back" else (-h + RT_T, h - RT_T)
        n = 5
        for i in range(n):
            t0, t1 = a + (b - a) * i / n, a + (b - a) * (i + 1) / n
            z1 = mean_top(wall, t0, t1)
            if z1 > RT_PLINTH + 0.2:
                # one slab from the ground up carries its wall's low part: the far model is drawn
                # beyond 300 m, where a broken upper wall alone does not need to show
                slab(wall, t0, t1, -0.2, z1, rt_wall_part(wall, (t0 + t1) / 2, 0.0))
    d0, d1, dt = RT_DOOR
    for a, b, part in ((-h, d0, P["wall_front_w"]), (d1, h, P["wall_front_e"])):
        n = 3
        for i in range(n):
            t0, t1 = a + (b - a) * i / n, a + (b - a) * (i + 1) / n
            slab("front", t0, t1, -0.2, mean_top("front", t0, t1), part)
    slab("front", d0, d1, dt + 0.26, mean_top("front", d0, d1), P["wall_front_w"])
    wood = wood_shader(mul3(WOOD_DARK, 0.85))
    box_at(geo, ((d0 + d1) / 2, -h + RT_T / 2, dt + 0.13), (d1 - d0 + 0.6, RT_T + 0.06, 0.26), P["door"], wood)
    box_at(geo, ((d0 + d1) / 2, -h + RT_T - 0.05, (RT_PLINTH + dt) / 2), (d1 - d0, 0.05, dt - RT_PLINTH), P["door"],
           flat_shader(STONE_DARK))
    # the joists over the broken east wall, as in ruin_timber, and the one hanging in the west
    for yj in (-1.35, -0.45):
        west = Vector((-h + 0.2, yj, RT_FLOOR2))
        top = rt_wall_top(layout, "east", yj)
        if top > RT_FLOOR2 - 0.1:
            continue
        d = (Vector((h - RT_T / 2, yj, top + 0.12)) - west).normalized()
        board(geo, west, west + d * ((h + 1.15 - west.x) / d.x), 0.24, 0.26, (0, 0, 1), P["beams"], wood)
    board(geo, Vector((-h + 0.25, -0.8, RT_FLOOR2 - 0.05)), Vector((-0.6, -1.1, RT_FLOOR2 - 1.9)), 0.22, 0.24, (0, 1, 0.3),
          P["beams"], wood)
    board(geo, (-h + RT_T + 0.2, h - RT_T - 0.45, RT_PLINTH), (h - RT_T - 0.3, h - RT_T - 0.45, RT_FLOOR1), 0.8, 0.3, (0, 0, 1),
          P["stair"], wood)
    box_at(geo, (0, 0, 0.0), (RT_W + 0.24, RT_W + 0.24, 0.64), P["plinth"], stone_shader((0.92, 0.92, 0.92)))
    # fallen stones: heaps over pairs of neighbours (sorted round the tower)
    stones = sorted(ruin_fallen_layout(), key=lambda s: math.atan2(s[1].y, s[1].x))
    for i in range(0, len(stones), 2):
        pts = [Vector((p.x, p.y, max(-0.1, p.z))) for corners, _ in stones[i:i + 2] for p in corners]
        add_hull(geo, pts, P["fallen_stones"], stone)
    return geo


# ---------------------------------------------------------------------------
# The old bridge
# ---------------------------------------------------------------------------

BR_L = 22.0  # length along x, end to end
BR_W = 6.0  # width across, face to face
BR_DECK = 6.0  # top of the deck (flat)
BR_PARAPET = 0.8  # top of the coping above the deck
BR_PT = 0.5  # parapet thickness: the clear width is BR_W - 2 * BR_PT
BR_BOTTOM = -3.0
ARCH_SPAN = 12.0
ARCH_SPRING = 0.4
ARCH_RISE = 4.2
ARCH_RING = 0.7  # depth of the voussoir ring
ARCH_RECESS = 1.2  # depth of the arch opening to its dark back wall
BR_FACE = 0.4  # depth of the face blocks in front of the core
ARCH_R = (ARCH_SPAN * ARCH_SPAN / 4 + ARCH_RISE * ARCH_RISE) / (2 * ARCH_RISE)
ARCH_CZ = ARCH_SPRING + ARCH_RISE - ARCH_R  # centre of the arch circle (below the springing)
# The bridge's exported origin is the top of its deck: level_lib's place() puts a prop's y on the
# ground at its origin, and the level raises the ground there to the deck (drivable through the
# height map). Built 6 m up (gorge floor at z = 0), it is lowered by this when finished.
EXPORT_DROP = {"bridge_old": BR_DECK}
FAR_TONE = (0.855, 0.855, 0.836)  # far bridge faces: the blocks' mean with their joints
FAR_AO = 0.85  # far bridge: occlusion mostly left out (see bridge_core)
BRIDGE_PARTS = {"core": 0, "arch": 1, "face_s": 2, "face_n": 3, "parapet_s": 4, "parapet_n": 5, "deck": 6, "trim": 7}


def intrados(x):
    return ARCH_CZ + math.sqrt(max(0.0, ARCH_R * ARCH_R - x * x))


def extrados_half(z, pad=0.05):
    """Half-width of the voussoir ring's outer edge at height z (0 above it)."""
    r = ARCH_R + ARCH_RING + pad
    if z <= ARCH_SPRING:
        return ARCH_SPAN / 2 + 0.0
    dz = z - ARCH_CZ
    return math.sqrt(r * r - dz * dz) if dz < r else 0.0


def bridge_faces(geo, rng, side):
    """One face (side -1 south, +1 north): courses of rough blocks in front of the core, kept
    clear of the arch ring; the ring of voussoirs; the string course."""
    P = BRIDGE_PARTS
    part = P["face_s" if side < 0 else "face_n"]
    y_in, y_out = side * (BR_W / 2 - BR_FACE), side * BR_W / 2
    ylo, yhi = min(y_in, y_out), max(y_in, y_out)
    z = -0.6
    k = 0
    top = BR_DECK - 0.27  # the string course sits on the last course
    while z < top - 1e-6:
        hgt = rng.uniform(0.52, 0.68)
        if top - (z + hgt) < 0.3:
            hgt = top - z
        z0, z1 = z, z + hgt
        e = max(extrados_half(z0), extrados_half(z1))
        spans = [(-BR_L / 2, -e), (e, BR_L / 2)] if e > 0 else [(-BR_L / 2, BR_L / 2)]
        for a, b in spans:
            if b - a < 0.15:
                continue
            for x0, x1, end in lay_course(rng, a, b, 0.9, 1.7, quoin=(1.0, 1.4) if k % 2 else (0.6, 0.9)):
                push = rng.uniform(-0.03, 0.035) * side
                damp = smooth(2.2, 0.0, z0)  # damp and mossy low down
                moss = 0.12 + 0.3 * damp if rng.random() < 0.3 + 0.5 * damp else 0.06 * damp
                tone = stone_tone(rng)
                if abs(x0) > BR_L / 2 - 0.1 or abs(x1) > BR_L / 2 - 0.1:
                    tone = mul3(tone, 1.06)  # dressed quoins at the ends
                lo, hi = Vector((x0 + 0.025, ylo + push, z0)), Vector((x1 - 0.025, yhi + push, z1 - 0.035))
                stone(geo, rng, lo, hi, part, stone_shader(tone, damp=2.0, moss=moss),
                      [(1, hi.y if side > 0 else lo.y, rng.uniform(0.05, 0.1))], jit=0.025)
        z = z1
        k += 1
    # voussoirs: wedge stones round the arch, standing 0.05 m proud of the face
    n = 23
    th0 = math.acos((ARCH_SPAN / 2) / ARCH_R)
    yv0, yv1 = side * (BR_W / 2 - BR_FACE - 0.05), side * (BR_W / 2 + 0.05)
    for i in range(n):
        a0 = th0 + (math.pi - 2 * th0) * i / n + 0.006
        a1 = th0 + (math.pi - 2 * th0) * (i + 1) / n - 0.006
        key = i == n // 2
        r0 = ARCH_R
        r1 = ARCH_R + ARCH_RING + (0.18 if key else rng.uniform(-0.06, 0.06))
        ya, yb = (yv0, yv1 + (0.04 * side if key else 0.0))
        pts = []
        for y in (ya, yb):
            ring = [Vector((math.cos(a) * r, y, ARCH_CZ + math.sin(a) * r)) for a, r in ((a0, r0), (a1, r0), (a1, r1), (a0, r1))]
            pts.append(ring)
        corners = [pts[0][0], pts[0][1], pts[1][1], pts[1][0], pts[0][3], pts[0][2], pts[1][2], pts[1][3]]
        tone = mul3(stone_tone(rng), 1.08 if key else 1.03)
        add_box(geo, corners, P["arch"], stone_shader(tone, damp=0.0, moss=0.1 if rng.random() < 0.3 else 0.0))
    # string course: long stones under the parapet, standing out 0.1 m
    ys0, ys1 = side * (BR_W / 2 - BR_FACE), side * (BR_W / 2 + 0.1)
    for x0, x1, _ in lay_course(rng, -BR_L / 2, BR_L / 2, 1.2, 2.0):
        rough_block(geo, rng, Vector((x0 + 0.015, min(ys0, ys1), BR_DECK - 0.27)), Vector((x1 - 0.015, max(ys0, ys1), BR_DECK + 0.02)),
                    P["trim"], stone_shader(mul3(stone_tone(rng), 1.04), damp=0.0), jit=0.015)


def bridge_parapet(geo, rng, side):
    """A low parapet on the deck edge: one course of blocks under coping stones; the south one
    has a gap where a stretch fell, its coping stones displaced at the gap's ends."""
    P = BRIDGE_PARTS
    part = P["parapet_s" if side < 0 else "parapet_n"]
    y0, y1 = sorted((side * (BR_W / 2 - BR_PT), side * BR_W / 2))
    gap = (-3.4, -1.7) if side < 0 else None
    cap = BR_DECK + BR_PARAPET
    x_end = BR_L / 2 - 0.74  # the end piers stand beyond
    for x0, x1, _ in lay_course(rng, -x_end, x_end, 0.8, 1.3):
        if gap and x1 > gap[0] and x0 < gap[1]:
            continue
        rough_block(geo, rng, Vector((x0 + 0.02, y0 + 0.02, BR_DECK)), Vector((x1 - 0.02, y1 - 0.02, cap - 0.17)), part,
                    stone_shader(stone_tone(rng), damp=0.0, moss=0.15 if rng.random() < 0.35 else 0.0))
    for x0, x1, _ in lay_course(rng, -x_end, x_end, 0.9, 1.4):
        if gap and x1 > gap[0] - 0.2 and x0 < gap[1] + 0.2:
            continue
        rot = None
        if rng.random() < 0.12:
            rot = Matrix.Rotation(rng.uniform(-0.1, 0.1), 3, "Z")
        rough_block(geo, rng, Vector((x0 + 0.015, y0 - 0.05, cap - 0.17)), Vector((x1 - 0.015, y1 + 0.05, cap + rng.uniform(-0.03, 0.02))),
                    part, stone_shader(mul3(stone_tone(rng), 1.05), damp=0.0, moss=0.3 if rng.random() < 0.25 else 0.0), rot=rot)
    if gap:
        # the stub of the fallen stretch and two coping stones knocked askew at its ends
        rough_block(geo, rng, Vector((gap[0] + 0.1, y0 + 0.05, BR_DECK)), Vector((gap[1] - 0.2, y1 - 0.05, BR_DECK + 0.2)), part,
                    stone_shader((0.95, 0.94, 0.9), damp=0.0, moss=0.3))
        for gx, a in ((gap[0] - 0.05, 0.35), (gap[1] + 0.1, -0.5)):
            c = Vector((gx, (y0 + y1) / 2, cap - 0.12))
            rough_block(geo, rng, c - Vector((0.5, 0.3, 0.08)), c + Vector((0.5, 0.3, 0.12)), part,
                        stone_shader(mul3(stone_tone(rng), 1.03), damp=0.0, moss=0.2),
                        rot=Matrix.Rotation(a, 3, "Z") @ Matrix.Rotation(0.25 * (1 if a > 0 else -1), 3, "Y"))


def deck_shader(y_half, ao_lo=0.55):
    """The deck's colour from the position (smooth across the grid): worn setts and earth in
    patches, darker wheel ruts, grass along the parapets' feet, earth towards the ends where the
    road comes on."""

    def sh(c):
        p = c.p
        earth = smooth(0.35, 0.72, kit.vnoise(p, 0.45, 5)) * 0.8 + 0.2 * smooth(7.5, 11.0, abs(p.x))
        col = lerp3(mul3(SETT, lerp(0.88, 1.06, kit.vnoise(p, 1.4, 6))), mul3(EARTH, lerp(0.86, 1.0, kit.vnoise(p, 1.1, 7))),
                    min(1.0, earth))
        rut = 1.0 - smooth(0.12, 0.45, abs(abs(p.y) - 1.25))
        col = mul3(col, 1.0 - 0.16 * rut)
        grass = smooth(y_half - 1.0, y_half - 0.25, abs(p.y)) * lerp(0.45, 0.9, kit.vnoise(p, 0.8, 8))
        col = lerp3(col, mul3(GRASS, 0.92), grass)
        return mul3(col, lerp(ao_lo, 1.0, smooth(0.05, 0.55, c.ao)))

    return sh


def bridge_deck(geo, rng):
    """The deck: a flat grid between the parapets (1 m along, 0.5 m across), coloured per
    corner by deck_shader, normals straight up."""
    P = BRIDGE_PARTS
    nx, ny = 22, 10
    y_half = BR_W / 2 - BR_PT + 0.02
    sh = deck_shader(y_half)
    pt = lambda i, j: Vector((-BR_L / 2 + BR_L * i / nx, -y_half + 2 * y_half * j / ny, BR_DECK))  # noqa: E731
    for i in range(nx):
        for j in range(ny):
            v = [geo.vert(pt(a, b), P["deck"]) for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
            geo.tri(v[0], v[1], v[2], sh, "up", outward=(0, 0, 1))
            geo.tri(v[0], v[2], v[3], sh, "up", outward=(0, 0, 1))


def bridge_core(geo, rng, far=False):
    """The solid core: the middle box (its faces are the arch's back walls), the abutments (their
    inner ends are the piers' faces under the arch), the spandrel core faces (seen in the joints)
    and the soffit."""
    P = BRIDGE_PARTS
    joint = stone_shader((0.62, 0.63, 0.68), damp=2.0)
    if far:
        # the far model's faces are the visible stone, and too few corners for occlusion: a
        # little darker than the blocks' tone (their joints), occlusion mostly left out
        joint = stone_shader(FAR_TONE, damp=2.0, ao_lo=FAR_AO)
    back = flat_shader(STONE_DARK, 0.6)
    yb = BR_W / 2 - ARCH_RECESS
    top = BR_DECK - 0.06
    # middle core: y within the recess's back walls, end to end
    c = [Vector((sx, sy, z)) for z in (BR_BOTTOM, top) for sx, sy in ((-BR_L / 2, -yb), (BR_L / 2, -yb), (BR_L / 2, yb), (-BR_L / 2, yb))]
    ctr = Vector((0, 0, (BR_BOTTOM + top) / 2))
    for quad, sh in (((4, 5, 6, 7), joint), ((0, 1, 5, 4), back), ((2, 3, 7, 6), back), ((1, 2, 6, 5), joint), ((3, 0, 4, 7), joint)):
        out = sum((c[k] for k in quad), Vector((0, 0, 0))) / 4.0 - ctr
        a, b, cc, d = (geo.vert(c[k], P["core"]) for k in quad)
        geo.tri(a, b, cc, sh, "flat", outward=out)
        geo.tri(a, cc, d, sh, "flat", outward=out)
    # abutments: the full width beyond the arch
    yf = BR_W / 2 - (0.0 if far else BR_FACE)
    for sx in (-1, 1):
        x0, x1 = sorted((sx * ARCH_SPAN / 2, sx * BR_L / 2))
        box_at(geo, ((x0 + x1) / 2, 0, (BR_BOTTOM + top) / 2), (x1 - x0, 2 * yf, top - BR_BOTTOM), P["core"], joint)
    # spandrel core faces over the arch (both sides) and the soffit from the back wall out
    n = 10 if far else 18
    xs = [-ARCH_SPAN / 2 + ARCH_SPAN * i / n for i in range(n + 1)]
    for side in (-1, 1):
        for i in range(n):
            xa, xb = xs[i], xs[i + 1]
            q = [Vector((xa, side * yf, intrados(xa))), Vector((xb, side * yf, intrados(xb))), Vector((xb, side * yf, top)),
                 Vector((xa, side * yf, top))]
            v = [geo.vert(p, P["core"]) for p in q]
            geo.tri(v[0], v[1], v[2], joint, "flat", outward=(0, side, 0))
            geo.tri(v[0], v[2], v[3], joint, "flat", outward=(0, side, 0))
            ys = BR_W / 2 - (0.05 if far else BR_FACE + 0.05)  # the voussoirs' undersides carry on from here
            s = [Vector((xa, side * yb, intrados(xa))), Vector((xb, side * yb, intrados(xb))),
                 Vector((xb, side * ys, intrados(xb))), Vector((xa, side * ys, intrados(xa)))]
            v = [geo.vert(p, P["core"]) for p in s]
            soffit = stone_shader((0.86, 0.85, 0.83), damp=0.0)
            geo.tri(v[0], v[1], v[2], soffit, "flat", outward=(0, 0, -1))
            geo.tri(v[0], v[2], v[3], soffit, "flat", outward=(0, 0, -1))


def bridge_piers(geo, rng):
    """End piers: a squat block at each end of each parapet, a capstone on top."""
    P = BRIDGE_PARTS
    for sx in (-1, 1):
        for side in (-1, 1):
            x0, x1 = sorted((sx * (BR_L / 2 - 0.7), sx * BR_L / 2))
            y0, y1 = sorted((side * (BR_W / 2 - 0.62), side * (BR_W / 2 + 0.06)))
            rough_block(geo, rng, Vector((x0, y0, BR_DECK - 0.05)), Vector((x1, y1, BR_DECK + 0.82)), P["trim"],
                        stone_shader(mul3(stone_tone(rng), 1.02), damp=0.0, moss=0.15))
            rough_block(geo, rng, Vector((x0 - 0.05, y0 - 0.05, BR_DECK + 0.82)), Vector((x1 + 0.05, y1 + 0.05, BR_DECK + 1.0)),
                        P["trim"], stone_shader(mul3(stone_tone(rng), 1.08), damp=0.0), jit=0.015)


def build_bridge(kind, far):
    geo = Geo()
    if far:
        return [(kind, bridge_far(geo))]
    rng = random.Random(8461)
    bridge_core(geo, rng)
    for side in (-1, 1):
        bridge_faces(geo, random.Random(8462 + side), side)
        bridge_parapet(geo, random.Random(8470 + side), side)
    bridge_piers(geo, random.Random(8480))
    bridge_deck(geo, random.Random(8490))
    return [(kind, geo)]


def bridge_far(geo):
    """The far model: the core with its faces flush, the arch ring as one band, string courses,
    parapets as long blocks (with the gap), the end piers and the deck as one quad."""
    P = BRIDGE_PARTS
    rng = random.Random(8499)
    bridge_core(geo, rng, far=True)
    stone = stone_shader(mul3(FAR_TONE, 1.06), damp=0.0, ao_lo=FAR_AO)
    n = 8
    th0 = math.acos((ARCH_SPAN / 2) / ARCH_R)
    for side in (-1, 1):
        yv0, yv1 = side * (BR_W / 2 - 0.05), side * (BR_W / 2 + 0.05)
        for i in range(n):
            a0 = th0 + (math.pi - 2 * th0) * i / n
            a1 = th0 + (math.pi - 2 * th0) * (i + 1) / n
            r0, r1 = ARCH_R, ARCH_R + ARCH_RING
            pts = [[Vector((math.cos(a) * r, y, ARCH_CZ + math.sin(a) * r)) for a, r in ((a0, r0), (a1, r0), (a1, r1), (a0, r1))]
                   for y in (yv0, yv1)]
            add_box(geo, [pts[0][0], pts[0][1], pts[1][1], pts[1][0], pts[0][3], pts[0][2], pts[1][2], pts[1][3]], P["arch"],
                    stone_shader(mul3(FAR_TONE, 1.1), damp=0.0, ao_lo=FAR_AO))
        ys0, ys1 = sorted((side * (BR_W / 2 - 0.4), side * (BR_W / 2 + 0.1)))
        box_at(geo, (0, (ys0 + ys1) / 2, BR_DECK - 0.125), (BR_L, ys1 - ys0, 0.29), P["trim"], stone)
        y0, y1 = sorted((side * (BR_W / 2 - BR_PT), side * BR_W / 2))
        part = P["parapet_s" if side < 0 else "parapet_n"]
        x_end = BR_L / 2 - 0.74
        runs = [(-x_end, -3.4), (-1.7, x_end)] if side < 0 else [(-x_end, x_end)]
        for a, b in runs:
            box_at(geo, ((a + b) / 2, (y0 + y1) / 2, BR_DECK + BR_PARAPET / 2), (b - a, y1 - y0 + 0.1, BR_PARAPET), part, stone)
        for sx in (-1, 1):
            x0, x1 = sorted((sx * (BR_L / 2 - 0.7), sx * BR_L / 2))
            yy0, yy1 = sorted((side * (BR_W / 2 - 0.62), side * (BR_W / 2 + 0.06)))
            box_at(geo, ((x0 + x1) / 2, (yy0 + yy1) / 2, BR_DECK + 0.47), (x1 - x0 + 0.1, yy1 - yy0 + 0.1, 1.06), P["trim"], stone)
    y_half = BR_W / 2 - BR_PT
    deck = deck_shader(y_half, ao_lo=FAR_AO)
    nx, ny = 11, 2
    pt = lambda i, j: Vector((-BR_L / 2 + BR_L * i / nx, -y_half + 2 * y_half * j / ny, BR_DECK))  # noqa: E731
    for i in range(nx):
        for j in range(ny):
            v = [geo.vert(pt(a, b), P["deck"]) for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
            geo.tri(v[0], v[1], v[2], deck, "up", outward=(0, 0, 1))
            geo.tri(v[0], v[2], v[3], deck, "up", outward=(0, 0, 1))
    return geo


# ---------------------------------------------------------------------------
# Kinds, metadata, checks
# ---------------------------------------------------------------------------

_BUILT = {}


def build_kind(kind, far):
    """[(mesh name, geo, origin, double_sided)], shading finalized; the far model fitted to the
    near model's box (props.fit_far)."""
    key = (kind, far)
    if key in _BUILT:
        return _BUILT[key]
    out = build_ruin(kind, far) if kind == "ruin_tower" else build_bridge(kind, far)
    geo = out[0][1]
    # The bridge is built with the gorge floor at z = 0 (shading and occlusion read it there) and
    # exported with the top of its deck at the origin (EXPORT_DROP)
    drop = Vector((0, 0, EXPORT_DROP.get(kind, 0.0)))
    if far:
        near = build_kind(kind, False)[0][1]  # in the exported frame
        kit.fit_far(geo, near)
        geo.transform(lambda p: p + drop)
    kit.finalize([geo], 0.0, 2.5)
    geo.transform(lambda p: p - drop)
    _BUILT[key] = [(n, g, Vector((0, 0, 0)), False) for n, g in out]
    return _BUILT[key]


def _num(v):
    r = round(float(v), 3)
    return int(r) if r == int(r) else r


def metadata(kind):
    """The kit metadata of a structure (glTF/three.js local frame, metres, Y up)."""
    if kind == "ruin_tower":
        return {
            "kind": kind,
            "blocks": True,
            "colliders": [[0, 0, _num(RT_COLLIDER)]],
            "footprint": [_num(RT_W), _num(RT_W)],
            "height": _num(max(b["z1"] for b in ruin_layout())),  # the highest wall block
            "parts": dict(RUIN_PARTS),
            "frame": "glTF local frame, metres, Y up: base at y = 0, the plinth 0.3 m below; the doorway "
                     "faces local +z; collider circles [dx, dz, r] at scale 1.",
        }
    return {
        "kind": kind,
        "blocks": False,
        "deck": {"axis": "x", "length": _num(BR_L), "width": _num(BR_W), "clear_width": _num(BR_W - 2 * BR_PT),
                 "height": _num(BR_DECK - BR_DECK), "flat": True},
        "arch": {"span": _num(ARCH_SPAN), "springing": _num(ARCH_SPRING - BR_DECK),
                 "crown": _num(ARCH_SPRING + ARCH_RISE - BR_DECK), "recess": _num(ARCH_RECESS)},
        "parapet": _num(BR_PARAPET),
        "bottom": _num(BR_BOTTOM - BR_DECK),
        "parts": dict(BRIDGE_PARTS),
        "frame": "glTF local frame, metres, Y up, origin at the top of the deck (deck.height = 0), so a prop "
                 "placed on ground raised to the deck stands right: the deck runs along local x from -length/2 "
                 "to +length/2, centred on z = 0, flat at y = deck.height; the arch faces look along +z and -z; "
                 "the gorge floor under the arch belongs between y = bottom and y = arch.springing.",
    }


def write_metadata(kind):
    path = os.path.join(OUT_DIR, kind + ".json")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(metadata(kind), indent=2, sort_keys=True) + "\n")
    return path


def verify(names):
    """Triangle limits, one material, no textures, the attributes, integral _PART 0..15, the far
    model's box within 6 % of the near one, and the kind's own sizes."""
    print("\n%-16s %6s %6s %8s %8s  %s" % ("file", "tris", "limit", "ymin", "ymax", "_PART values"))
    ok = True
    for name in names:
        far = name.endswith("_far")
        kind = name[:-4] if far else name
        info = kit.inspect_glb(os.path.join(OUT_DIR, name + ".glb"))
        lim = LIMITS[kind][1 if far else 0]
        problems = []
        if info["tris"] > lim:
            problems.append("over triangle limit")
        if info["materials"] != 1:
            problems.append("materials=%d" % info["materials"])
        if info["textures"]:
            problems.append("has textures")
        if sorted(info["meshes"]) != [kind]:
            problems.append("meshes %s" % sorted(info["meshes"]))
        parts = sorted(set().union(*[m["parts"] for m in info["meshes"].values()]))
        for mname, mi in sorted(info["meshes"].items()):
            if mi["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART"}:
                problems.append("%s attributes %s" % (mname, sorted(mi["attrs"])))
            if mi["bad_normals"]:
                problems.append("%s has %d non-unit normals" % (mname, mi["bad_normals"]))
        if any(p < 0 or p > 15 or p != int(p) for p in parts):
            problems.append("_PART values %s" % parts)
        lo, hi = kit._extent(info)
        if kind == "ruin_tower":
            if not far and sorted(parts) != sorted(float(v) for v in RUIN_PARTS.values()):
                problems.append("ruin parts %s, legend %s" % (parts, sorted(RUIN_PARTS.values())))
            if not (9.0 <= info["ymax"] <= 11.0):
                problems.append("height %.2f outside 9..11 m" % info["ymax"])
        else:
            if abs((hi[0] - lo[0]) - BR_L) > 0.5:
                problems.append("length %.2f, not %.1f" % (hi[0] - lo[0], BR_L))
            if not (BR_W - 0.1 <= hi[2] - lo[2] <= BR_W + 0.8):
                problems.append("width %.2f" % (hi[2] - lo[2]))
        if far:
            near = kit.inspect_glb(os.path.join(OUT_DIR, kind + ".glb"))
            lo_n, hi_n = kit._extent(near)
            for i in range(3):
                sn, sf = hi_n[i] - lo_n[i], hi[i] - lo[i]
                if abs(sf - sn) > 0.06 * sn:
                    problems.append("far %s extent %.2f vs near %.2f" % ("xyz"[i], sf, sn))
        print("%-16s %6d %6d %8.2f %8.2f  %s%s" % (name, info["tris"], lim, info["ymin"], info["ymax"],
                                                [int(p) for p in parts], ("  !! " + ", ".join(problems)) if problems else ""))
        ok = ok and not problems
    print("STRUCTURES OK" if ok else "STRUCTURES: PROBLEMS FOUND")
    return ok


# ---------------------------------------------------------------------------
# Check renders
# ---------------------------------------------------------------------------


def place(kind, loc, yaw=0.0, scale=1.0, far=False, prefix=""):
    """A structure or any props.py kind (the huts) into the check scene."""
    if kind not in KINDS:
        return kit.place_kind(kind, loc, yaw, scale, far=far, prefix=prefix)
    # the check scenes stand the bridge on its gorge floor (loc z), not on its deck
    loc = Vector(loc) + Vector((0, 0, EXPORT_DROP.get(kind, 0.0) * scale))
    m = Matrix.Translation(Vector(loc)) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Scale(scale, 4)
    objs = []
    for (nm, geo, origin, ds) in build_kind(kind, far):
        o = kit.make_object(prefix + kind + "_" + nm, geo, origin, ds)
        o.matrix_world = m @ Matrix.Translation(origin)
        objs.append(o)
    return objs


def tank_block(loc, yaw=0.0):
    """A 7 x 3.3 x 2.4 m tank-sized block for scale."""
    import bmesh
    t = kit.plane("tank", 0.0, hexc("#4f5a32"), 1.0)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bm.to_mesh(t.data)
    bm.free()
    t.scale = (7.0, 3.3, 2.4)
    t.rotation_euler = (0, 0, yaw)
    t.location = (loc[0], loc[1], loc[2] + 1.2)
    return t


def gorge_ground(name, x_half=7.5, rim=12.0, depth=BR_DECK, y_half=60.0):
    """Check-scene ground with a straight gorge along y: the rims at the deck height beyond
    |x| = rim, steep walls down to the floor (z = 0) inside |x| = x_half."""
    n = 64
    verts, faces = [], []
    xs = [-150.0, -80.0, -40.0, -20.0] + [-rim + (rim - x_half) * i / 6 for i in range(7)] + [x_half * (2 * i / 10 - 1) for i in range(1, 10)] + \
        [x_half + (rim - x_half) * i / 6 for i in range(7)] + [20.0, 40.0, 80.0, 150.0]
    ys = [-y_half + 2 * y_half * j / n for j in range(n + 1)]

    def hgt(x, y):
        w = x_half + 0.8 * math.sin(y * 0.21) + 0.5 * math.sin(y * 0.53)
        t = smooth(w, rim + 0.5 * math.sin(y * 0.37), abs(x))
        return depth * t

    for y in ys:
        for x in xs:
            verts.append((x, y, hgt(x, y)))
    nx = len(xs)
    for j in range(n):
        for i in range(nx - 1):
            a = j * nx + i
            faces.append((a, a + 1, a + nx + 1, a + nx))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    mat = bpy.data.materials.new(name)
    if getattr(mat, "node_tree", None) is None:
        mat.use_nodes = True
    gb = next(nd for nd in mat.node_tree.nodes if nd.type == "BSDF_PRINCIPLED")
    gb.inputs["Base Color"].default_value = tuple(kit.to_linear(c) for c in kit.GROUND) + (1.0,)
    gb.inputs["Roughness"].default_value = 1.0
    if "Specular IOR Level" in gb.inputs:
        gb.inputs["Specular IOR Level"].default_value = 0.0
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def silhouette_diff(cam, kind, path_base, yaw=0.0):
    """Render the near and the far model alone with one camera (game angle) on a transparent
    film and compare the masks: the share of the near silhouette's pixels that differ."""
    import numpy as np
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    if ground:
        ground.hide_render = True
    sc.render.film_transparent = True
    masks, cols = [], []
    objs = place(kind, (0, 0, 0), yaw, prefix="sil_n_")
    kit.frame_camera(cam, objs, res=(900, 900), margin=1.15)
    for far in (False, True):
        if far:
            kit.remove_objects(objs)
            objs = place(kind, (0, 0, 0), yaw, far=True, prefix="sil_f_")
        p = path_base + ("_far.png" if far else "_near.png")
        kit.render(p)
        img = bpy.data.images.load(p)
        px = np.array(img.pixels[:], dtype=np.float32).reshape(img.size[1], img.size[0], 4)
        m = px[:, :, 3] > 0.5
        masks.append(m)
        cols.append(px[:, :, :3][m].mean(axis=0))
        bpy.data.images.remove(img)
    kit.remove_objects(objs)
    sc.render.film_transparent = False
    if ground:
        ground.hide_render = False
    n, f = masks
    diff = float(np.logical_xor(n, f).sum()) / max(1.0, float(n.sum()))
    area = float(f.sum()) / max(1.0, float(n.sum())) - 1.0
    lum = [0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] for c in cols]  # linear light
    return diff, area, lum[1] / max(1e-6, lum[0]) - 1.0


def render_checks(cam, kinds):
    os.makedirs(SHOT_DIR, exist_ok=True)
    sil = {}
    for kind in kinds:
        # alone, near and far side by side, turned 180 degrees (direction-free shading)
        objs = place(kind, (0, 0, 0), prefix="a_")
        kit.frame_camera(cam, objs, res=(1400, 1000), margin=1.15)
        kit.render(os.path.join(SHOT_DIR, kind + "_close.png"))
        kit.remove_objects(objs)
        objs = place(kind, (0, 0, 0), math.pi, prefix="b_")
        kit.frame_camera(cam, objs, res=(1400, 1000), margin=1.15)
        kit.render(os.path.join(SHOT_DIR, kind + "_back.png"))
        kit.remove_objects(objs)
        off = 7.0 if kind == "ruin_tower" else 13.0
        objs = place(kind, (-off, 0, 0), prefix="n_") + place(kind, (off, 0, 0), far=True, prefix="f_")
        kit.frame_camera(cam, objs, res=(1600, 800), margin=1.08)
        kit.render(os.path.join(SHOT_DIR, kind + "_near_far.png"))
        kit.remove_objects(objs)
        for yaw in (0.0, math.pi / 2):
            d = silhouette_diff(cam, kind, os.path.join(SHOT_DIR, "lod", "%s_yaw%d" % (kind, round(math.degrees(yaw)))), yaw)
            sil[(kind, round(math.degrees(yaw)))] = d
    ground = bpy.data.objects["ground"]
    if "ruin_tower" in kinds:
        # the tower with a tank and the huts, close at the game's angle and at the game camera
        objs = place("ruin_tower", (0, 0, 0), prefix="r_") + place("hut_fisher", (-11, 1, 0), prefix="h1_") + \
            place("hut_woodcutter", (10, 1.5, 0), prefix="h2_")
        tank = tank_block((4.0, -8.0, 0.0), 0.25)
        kit.frame_camera(cam, objs + [tank], res=(1600, 1000), margin=1.1)
        kit.render(os.path.join(SHOT_DIR, "ruin_tower_huts.png"))
        kit.game_camera(cam, (0.0, 0.0, 2.0), 40.0)
        kit.render(os.path.join(SHOT_DIR, "ruin_tower_game40.png"))
        kit.remove_objects(objs + [tank])
    if "bridge_old" in kinds:
        # the bridge over a gorge, spanning east-west (the arch seen) and north-south
        ground.hide_render = True
        g = gorge_ground("gorge")
        objs = place("bridge_old", (0, 0, 0), prefix="br_")
        tank = tank_block((-17.0, 0.0, BR_DECK), 0.0)
        kit.frame_camera(cam, objs + [tank], res=(1600, 1000), margin=1.1)
        kit.render(os.path.join(SHOT_DIR, "bridge_old_gorge.png"))
        kit.game_camera(cam, (0.0, 0.0, 3.0), 40.0)
        kit.render(os.path.join(SHOT_DIR, "bridge_old_game40.png"))
        kit.remove_objects(objs + [tank])
        g.rotation_euler = (0, 0, math.pi / 2)
        objs = place("bridge_old", (0, 0, 0), math.pi / 2, prefix="br90_")
        kit.game_camera(cam, (0.0, 0.0, 3.0), 40.0)
        kit.render(os.path.join(SHOT_DIR, "bridge_old_game40_yaw90.png"))
        kit.remove_objects(objs)
        bpy.data.objects.remove(g, do_unlink=True)
        ground.hide_render = False
    if set(kinds) == set(KINDS):
        # both at the game camera, 130 m wide: the tower, the huts and a tank on flat ground left,
        # the bridge over its gorge right
        ground.hide_render = True
        g = gorge_ground("gorge_wide")
        g.location = (24.0, 0.0, 0.0)
        others = place("hut_fisher", (-44, -6, BR_DECK), prefix="w_h1_") + place("hut_woodcutter", (-16, -8, BR_DECK), prefix="w_h2_")
        others.append(tank_block((-30.0, -14.0, BR_DECK), 0.3))
        kit.game_camera(cam, (-4.0, 0.0, BR_DECK), 130.0)
        for far in (False, True):
            objs = place("ruin_tower", (-30, 6, BR_DECK), far=far, prefix="w%d_r_" % far) + \
                place("bridge_old", (24, 0, 0), far=far, prefix="w%d_b_" % far)
            kit.render(os.path.join(SHOT_DIR, "structures_wide_far.png" if far else "structures_wide.png"))
            kit.remove_objects(objs)
        kit.remove_objects(others)
        bpy.data.objects.remove(g, do_unlink=True)
        ground.hide_render = False
    for (kind, yaw), (d, a, lum) in sorted(sil.items()):
        print("silhouette %-12s yaw %3d: %.1f %% of the near pixels differ, far area %+.1f %%, far mean light %+.1f %%"
              % (kind, yaw, 100 * d, 100 * a, 100 * lum))
    return sil


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def run(kinds, cam=None, render=None):
    """Build, export and check `kinds` (near and far) and write their metadata; renders the
    check images unless `render` is False (default: props.py's --no-render). True when the
    checks pass."""
    render = kit.RENDER if render is None else render
    os.makedirs(OUT_DIR, exist_ok=True)
    # Run from props.py, this module's `kit` is a second copy of props.py with its own material
    # cache: share the material props.py made already, or Blender names ours "props.001" and the
    # files differ from a run of this script alone
    if "props" in bpy.data.materials:
        kit._MATS.setdefault("props", bpy.data.materials["props"])
    names = []
    for far in (False, True):
        for kind in kinds:
            name = kind + ("_far" if far else "")
            objs = [kit.make_object(nm, geo, origin, ds) for (nm, geo, origin, ds) in build_kind(kind, far)]
            kit.export(objs, os.path.join(OUT_DIR, name + ".glb"))
            kit.remove_objects(objs)
            names.append(name)
    for kind in kinds:
        write_metadata(kind)
    ok = verify(names)
    if render:
        render_checks(cam if cam is not None else kit.setup_scene(), kinds)
    return ok


def main():
    kinds = [k for k in KINDS if not kit.ONLY or k in kit.ONLY]
    if not kinds:
        raise SystemExit("structures.py: --only names none of %s" % ", ".join(KINDS))
    cam = kit.setup_scene()
    if not run(kinds, cam):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
