"""The paint mask of a unit kind: UVs for its near and far model and one greyscale-per-channel
RGB PNG (512 x 512, no alpha channel) that the game's tank shader colours at runtime with the side's
paint. The side colour never goes in here: every channel is a role, not a colour. The mask is opaque
on purpose: a decoder that premultiplies alpha (WebKit, so every iPhone) would wipe the colour of
every texel under alpha 0, and with it the camo, markings and wear.

    R  camo zone: 0 base paint, 128 the second tone, 255 the third (src/ui/sides.js `camo`);
       texels a zone border crosses hold the mean of 4 x 4 samples (anti-aliased), so the shader
       picks the zone by thresholds at 0.25 and 0.75 of a linearly filtered sample and gets a
       clean curve. The camo kinds wear bands (issue #111): all three tones touch each other, so a
       base/third border can hold one texel that reads as the second tone (a hairline, not seen
       at play zoom). Kinds in ZONES (the Mule) use R for paint by part and place instead (cab,
       load bed, crane), and the Hare's number boards are R 255 (PLATE_R)
    G  markings: 128 none; darker panel lines, hatch rims and stencils; lighter painted markings
       (a tactical sign)
    B  wear: 0 none, up to 255 bare metal: chips (up to 7.5 cm from sharp edges, anti-aliased
       rims) and faint streaks down the sides
    The number plates are not in the mask: the shader finds them through TEXCOORD_1 alone (u >= 0
    on a plate, (-1, -1) elsewhere). A plate's texels (faces with nmode "plate") are the plain base
    paint (R 0, or PLATE_R's tone; G 128, B 0), so the digits never sit on a camo patch, a marking
    or a chip. A logo plate (u >= 4) keeps the camo R of its place (G 128, B 0): the logo is a decal,
    the shader discards the plate round the emblem's keyline.

Texture coordinates (glTF's convention: u right, v = 0 at the image's top row; the loader must
not flip Y):
    TEXCOORD_0 (Blender layer "UVMap", Geo.uv)  into the mask. The near model's islands fill the
        top 384 rows (NEAR_REGION), the far model's the bottom 128 (FAR_REGION). Every island is
        a box projection in metres at one scale per model, so texel density is even. Tracks,
        wheels, fittings, bare metal and the accent (_PART 1, 4, 5 and 6: the shader paints only 0,
        2 and 3) all point at one small neutral block (R 0, G 128,
        B 0) of their own in the region.
    TEXCOORD_1 (Blender layer "UVMap2", Geo.uv2)  the plates (issue #111): on a number plate u runs
        0..2 across its two digit slots (tens, ones), left to right as seen from in front of the
        plate (tanks.plate_quad sets it; roof plates read from the rear), on a logo plate (on a painted
        part; the side's logo from the emblem atlas, src/ui/logos.js) u runs 4..5 across the emblem; v 0..1 from the bottom edge up;
        every other corner is (-1, -1).

A hub model (#196, tanks.HUB_KINDS: the Bison's heavy_lod0) has a mask of its own, <id>_lod0_mask.png, 1024 x 1024:
the hub model alone in HUB_REGION (the whole image), the same channels and rules; R is the kind's camo (a function of 3D
position, so it matches the near model's), G its own painter (HUB_MARKS: the near model's markings finer, and bolt rows,
weld beads and access panels the near mask has no room for). The near and far masks do not change.

The buildings (buildings.py, power_buildings.py; Task 12) use the same bake keyed by model name (their NO_CAMO, MARKS and WEAR
entries are registered there): no camo (NO_CAMO: R 0, as tanks.py's kinds outside CAMO_KINDS), no plates (no TEXCOORD_1 >= 0), a mask of 1024 px for the big ones (`regions`), faces in a geo's
`mask_skip` (seen by no one) on the neutral block, and MARKED_PART (7), metal in its own colour that takes G and B but no
camo. No tank has either, so the tanks' masks do not change.

Every value is a function of the texel's 3D position in the model's frame (Blender axes, the
hull's origin; turret and gun at their build positions), so near and far show the same pattern
and seams line up where they show. Deterministic: no randomness but hashes of fixed seeds, and
the PNG is written by hand (zlib, no timestamps or other metadata).
"""

import functools
import math
import struct
import zlib

from mathutils import Matrix, Vector

import props as kit

SIZE = 512
NEAR_REGION = (0, 0, 512, 384)  # x0, y0, x1, y1 in pixels, y down from the image's top
FAR_REGION = (0, 384, 512, 512)
HUB_REGION = (0, 0, 1024, 1024)  # #196: a hub model's own mask (1024 x 1024, tanks.HUB_MASK_SIZE): the hub model alone fills it
DEAD_PARTS = {1, 4, 5, 6}  # tracks and wheels, fittings, bare metal, the accent: the shader reads the mask on the
# painted parts (0, 2, 3) only, so these get no texels of their own
DEAD_BLOCK = 4  # the side of their shared block in pixels
NO_CAMO = set()  # kinds (and building models) whose R is 0 everywhere: the plain side paint, markings and wear only (tanks.CAMO_KINDS)
MARKED_PART = 7  # the buildings' metal in its own colour that takes markings and wear (G, B) but no camo (R 0); no tank has it
PAD = 2  # empty pixels round every island (filled by dilation)
DILATE = 4  # passes of one pixel each

NONE_G = 128
EMPTY = (0, NONE_G, 0)

# ---------------------------------------------------------------------------
# Unwrap: box projections, packed by shelves
# ---------------------------------------------------------------------------


def regions(size=SIZE):
    """NEAR_REGION and FAR_REGION for a mask of `size` x `size` pixels (the top three quarters, the bottom quarter)."""
    return (0, 0, size, size * 3 // 4), (0, size * 3 // 4, size, size)


def split_far(region):
    """A model with an lod3 (#238): its far region cut into a left half for lod2 and a right half for lod3, each unwrapped on its own
    (so each has its own metres a texel, `mask_texel`, and its own marks). The same way power_buildings.py gives its levels an area."""
    x0, y0, x1, y1 = region
    cut = (x0 + x1) // 2
    return (x0, y0, cut, y1), (cut, y0, x1, y1)


def level_regions(size=SIZE, lod3=False):
    """The regions of a mask's levels, near first: NEAR_REGION and FAR_REGION (regions), or with an lod3 (#238) the near region and the
    two halves of the far one (split_far): lod1, lod2, lod3."""
    near, far = regions(size)
    return (near, *split_far(far)) if lod3 else (near, far)


def _dead(geo, i):
    """True for a face that gets no texels of its own (it points at the neutral block): a part in DEAD_PARTS, or a face in
    the geo's `mask_skip` (faces no one sees: the buildings' undersides and backs inside them; the tanks have none)."""
    return int(round(geo.part[geo.f[i][0]])) in DEAD_PARTS or i in getattr(geo, "mask_skip", ())


def _key(p):
    return (round(p.x, 5), round(p.y, 5), round(p.z, 5))


def _face_normal(geo, i):
    a, b, c = (geo.v[k] for k in geo.f[i])
    n = (b - a).cross(c - a)
    return n.normalized() if n.length > 1e-12 else Vector((0.0, 0.0, 1.0))


def _axis(n):
    """The box projection's axis of a face normal: (index of the dominant component, its sign)."""
    k = max(range(3), key=lambda j: (abs(n[j]), -j))
    return k, 1 if n[k] >= 0.0 else -1


_PLANE = {0: (1, 2), 1: (0, 2), 2: (0, 1)}  # the two coordinates a projection along each axis keeps


def _connected(geo, faces):
    """`faces` split into groups that share a corner position, each in face order, the groups in
    the order of their first face."""
    parent = {i: i for i in faces}

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    owner = {}
    for i in faces:
        for k in geo.f[i]:
            key = _key(geo.v[k])
            if key in owner:
                a, b = find(owner[key]), find(i)
                if a != b:
                    parent[max(a, b)] = min(a, b)
            else:
                owner[key] = i
    members = {}
    for i in faces:
        members.setdefault(find(i), []).append(i)
    return [members[r] for r in sorted(members)]


def _islands(geos):
    """[(geo index, axis, [face indices])]: faces of one geo that project along the same axis and
    share a corner position, in a fixed order."""
    out = []
    for gi, geo in enumerate(geos):
        groups = {}
        for i, f in enumerate(geo.f):
            if _dead(geo, i):
                continue
            groups.setdefault(_axis(_face_normal(geo, i)), []).append(i)
        for axis in sorted(groups):
            for faces in _connected(geo, groups[axis]):
                out.append((gi, axis, faces))
    return out


def _texels(q, size):
    """(x, y, (wa, wb, wc)) of every texel whose centre lies in the triangle q (three (x, y) in
    pixels), with its barycentric weights; [] for a degenerate triangle."""
    area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1])
    if abs(area) < 1e-12:
        return []
    xa, xb = int(math.floor(min(t[0] for t in q))), int(math.ceil(max(t[0] for t in q)))
    ya, yb = int(math.floor(min(t[1] for t in q))), int(math.ceil(max(t[1] for t in q)))
    out = []
    for y in range(max(0, ya), min(size, yb)):
        py = y + 0.5
        for x in range(max(0, xa), min(size, xb)):
            px = x + 0.5
            w1 = ((px - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (py - q[0][1])) / area
            w2 = ((q[1][0] - q[0][0]) * (py - q[0][1]) - (px - q[0][0]) * (q[1][1] - q[0][1])) / area
            if w1 >= -1e-9 and w2 >= -1e-9 and w1 + w2 <= 1.0 + 1e-9:
                out.append((x, y, (1.0 - w1 - w2, w1, w2)))
    return out


def _split_folds(geos, islands, size):
    """Islands that fold over themselves as placed (two faces on one texel at points more than
    2 cm apart: an undercut, a recess) split: every face that lands on texels an earlier face of
    its island holds goes to a new island. None when no island folds."""
    out, split = [], False
    for gi, axis, faces in islands:
        geo = geos[gi]
        seen, moved = {}, []
        for i in faces:
            pts = [geo.v[k] for k in geo.f[i]]
            hits = [(x, y, pts[0] * w[0] + pts[1] * w[1] + pts[2] * w[2]) for x, y, w in _texels(_pixels(geo, i, size), size)]
            if any((x, y) in seen and (seen[(x, y)] - p).length > 0.02 for x, y, p in hits):
                moved.append(i)
                continue
            for x, y, p in hits:
                seen.setdefault((x, y), p)
        if not moved:
            out.append((gi, axis, faces))
            continue
        split = True
        gone = set(moved)
        out.extend((gi, axis, g) for g in _connected(geo, [i for i in faces if i not in gone]))
        out.extend((gi, axis, g) for g in _connected(geo, moved))
    return out if split else None


def _extent(geo, axis, faces):
    ia, ib = _PLANE[axis[0]]
    pts = [geo.v[k] for i in faces for k in geo.f[i]]
    return (min(p[ia] for p in pts), max(p[ia] for p in pts), min(p[ib] for p in pts), max(p[ib] for p in pts))


def _pack(sizes, width, height):
    """Shelf packing of (w, h) pixel boxes, tallest first: [(x, y)] per box, or None when they do
    not fit in width x height."""
    order = sorted(range(len(sizes)), key=lambda i: (-sizes[i][1], -sizes[i][0], i))
    pos = [None] * len(sizes)
    x = y = shelf = 0
    for i in order:
        w, h = sizes[i]
        if w > width:
            return None
        if x + w > width:
            x, y, shelf = 0, y + shelf, 0
        if y + h > height:
            return None
        pos[i] = (x, y)
        x += w
        shelf = max(shelf, h)
    return pos


def pack_skyline(sizes, width, height):
    """Skyline packing of (w, h) pixel boxes, tallest first (#196, the hub masks): each box goes where its top edge
    lands highest up the image (y down), leftmost on a tie; [(x, y)] per box, or None when they do not fit. Fills the
    gaps a shelf leaves beside a tall box, so the hub model's many islands get a larger scale than _pack gives them."""
    order = sorted(range(len(sizes)), key=lambda i: (-sizes[i][1], -sizes[i][0], i))
    pos = [None] * len(sizes)
    sky = [[0, width, 0]]  # segments [x, w, y]: the filled depth from the top over x .. x + w
    for i in order:
        w, h = sizes[i]
        if w > width:
            return None
        best = None
        for k in range(len(sky)):
            x = sky[k][0]
            if x + w > width:
                break
            y, j, reach = 0, k, x
            while reach < x + w:
                y = max(y, sky[j][2])
                reach = sky[j][0] + sky[j][1]
                j += 1
            if y + h <= height and (best is None or y < best[1]):
                best = (x, y)
        if best is None:
            return None
        x, y = best
        pos[i] = (x, y)
        out = []
        for sx, sw, sy in sky:  # cut the box's span out of the skyline and put its bottom edge in
            if sx + sw <= x or sx >= x + w:
                out.append([sx, sw, sy])
                continue
            if sx < x:
                out.append([sx, x - sx, sy])
            if sx + sw > x + w:
                out.append([x + w, sx + sw - x - w, sy])
        out.append([x, w, y + h])
        out.sort()
        sky = []
        for seg in out:  # merge level neighbours
            if sky and sky[-1][2] == seg[2] and sky[-1][0] + sky[-1][1] == seg[0]:
                sky[-1][1] += seg[1]
            else:
                sky.append(seg)
    return pos


MIN_SPAN = 6  # pixels: a thinner island (a chamfer band) is stretched across to this many


def _scales(e, s):
    """An island's pixels per metre (along its first, its second coordinate) at scale `s`: `s`,
    but at least MIN_SPAN pixels across each way (the mask is a function of 3D position, so a
    stretched island still shows the right values, only finer)."""
    out = []
    for lo, hi in ((e[0], e[1]), (e[2], e[3])):
        span = hi - lo
        out.append(MIN_SPAN / span if 1e-6 < span and span * s < MIN_SPAN else s)
    return out


def _fit(extents, region, pack=None):
    """The largest scale (pixels per metre) at which islands of these extents and the dead block
    fit `region`, and the packed positions (the dead block's last). `pack` the packer (_pack when None)."""
    pack = pack or _pack
    x0, y0, x1, y1 = region

    def fits(s):
        boxes = []
        for e in extents:
            sa, sb = _scales(e, s)
            boxes.append((int(math.ceil((e[1] - e[0]) * sa)) + 2 * PAD, int(math.ceil((e[3] - e[2]) * sb)) + 2 * PAD))
        return pack(boxes + [(DEAD_BLOCK + 2 * PAD, DEAD_BLOCK + 2 * PAD)], x1 - x0, y1 - y0)

    lo, hi = 1.0, 512.0
    for _ in range(40):
        mid = 0.5 * (lo + hi)
        if fits(mid) is not None:
            lo = mid
        else:
            hi = mid
    return lo, fits(lo)


def _place(geos, islands, extents, pos, s, region, size):
    """Every face's uv: its island's projection at scale `s` (thin islands stretched to
    MIN_SPAN), at its packed position; the dead
    parts' corners on their block (the last packed position)."""
    x0, y0 = region[0], region[1]
    dead = (x0 + pos[-1][0] + PAD, y0 + pos[-1][1] + PAD)
    dead_uv = ((dead[0] + DEAD_BLOCK / 2) / size, 1.0 - (dead[1] + DEAD_BLOCK / 2) / size)
    for geo in geos:
        for i, f in enumerate(geo.f):
            if _dead(geo, i):
                for k in range(3):
                    geo.uv[3 * i + k] = dead_uv
    for (gi, axis, faces), e, (px, py) in zip(islands, extents, pos):
        geo = geos[gi]
        ia, ib = _PLANE[axis[0]]
        ox, oy = x0 + px + PAD, y0 + py + PAD
        sa, sb = _scales(e, s)
        for i in faces:
            for k, vi in enumerate(geo.f[i]):
                p = geo.v[vi]
                x = ox + (p[ia] - e[0]) * sa
                y = oy + (e[3] - p[ib]) * sb  # up in the world is up in the image
                geo.uv[3 * i + k] = (x / size, 1.0 - y / size)


def _pixels(geo, i, size):
    """Face i's corners in pixels (x right, y down from the top row), from its uv."""
    return [(geo.uv[3 * i + k][0] * size, (1.0 - geo.uv[3 * i + k][1]) * size) for k in range(3)]


def unwrap(geos, region, size=SIZE, pack=None):
    """Fill `geo.uv` of every geo with box projections in metres, one scale for every island (as
    large as fits), packed into `region` ((x0, y0, x1, y1) in pixels, y down from the image's top
    row); _PART 1, 4, 5 and 6 (DEAD_PARTS) all on one small block of their own (DEAD_BLOCK pixels). The number
    plates (nmode "plate") also get `geo.uv2`: u 0..3 across, left to right as seen from in front,
    v 0..1 up (glTF's convention, as make_object expects). `pack`: the packer (_pack when None; the hub masks
    pass pack_skyline)."""
    x0, y0, x1, y1 = region
    islands = _islands(geos)
    for _ in range(12):
        extents = [_extent(geos[gi], axis, faces) for gi, axis, faces in islands]
        s, pos = _fit(extents, region, pack)
        _place(geos, islands, extents, pos, s, region, size)
        again = _split_folds(geos, islands, size)
        if again is None:
            break
        islands = again
    else:
        raise SystemExit("paint_mask: islands still fold after 12 splits")
    _plates(geos)
    for geo in geos:
        geo.mask_texel = 1.0 / s  # metres a texel on the islands at the common scale (bake_mask reads it)
    return s


def _plates(geos):
    """TEXCOORD_1 on number plates a builder left without it: per connected group of "plate" faces,
    u 0..2 along the viewer's right, v 0..1 up."""
    up = Vector((0.0, 0.0, 1.0))
    for geo in geos:
        # plates whose builder gave their TEXCOORD_1 (tanks.plate_quad: the number and emblem plates since #111) keep it
        faces = [i for i, nm in enumerate(geo.nmode) if nm == "plate" and geo.uv2[3 * i][0] < 0.0]
        groups = []
        for i in faces:
            keys = {_key(geo.v[k]) for k in geo.f[i]}
            hit = [g for g in groups if g[1] & keys]
            for g in hit[1:]:
                hit[0][0].extend(g[0])
                hit[0][1].update(g[1])
                groups.remove(g)
            if hit:
                hit[0][0].append(i)
                hit[0][1].update(keys)
            else:
                groups.append(([i], keys))
        for members, _ in groups:
            n = sum((_face_normal(geo, i) for i in members), Vector((0.0, 0.0, 0.0))).normalized()
            right = (-n).cross(up).normalized()
            pts = [geo.v[k] for i in members for k in geo.f[i]]
            r0, r1 = min(p.dot(right) for p in pts), max(p.dot(right) for p in pts)
            z0, z1 = min(p.z for p in pts), max(p.z for p in pts)
            for i in members:
                for k, vi in enumerate(geo.f[i]):
                    p = geo.v[vi]
                    geo.uv2[3 * i + k] = (2.0 * (p.dot(right) - r0) / (r1 - r0), (p.z - z0) / (z1 - z0))


# ---------------------------------------------------------------------------
# Camo
# ---------------------------------------------------------------------------

# Per kind: the style and its numbers. "blotch": two warped low-frequency fields, each thresholded
# into hard-edged patches (the second tone over the base, the third only inside the second); "angular": a jittered
# cell pattern in a turned frame, each cell one tone (straight-edged patches). `freq` in cycles
# per metre, `warp` in metres; `t2`, `t3` are the thresholds of the second and third tone,
# calibrated once per kind (on the near model's painted area: about 37 / 37 / 26 % of it), not per
# model, so near and far match.
#
# Issue #111 (the owner: the blotches "look like stains"): the camo kinds wear "bands", real disruptive camouflage:
# large angular bands with hard straight edges that run across hull and turret, the tones touching each other.
# A Voronoi pattern in 3D (Euclidean: every border between two cells is a straight plane) in a turned frame,
# stretched `stretch` times along one axis so the cells are bands about cell x (cell * stretch) metres, its points
# moved by a light warp (`warp` metres) so no edge runs exactly along the hull's axes; each cell's hash picks a tone
# by `share` (base, second, third: about 45 / 35 / 20 %). No islands inside islands: every cell is one tone. A model
# holds only a few dozen cells, so the seed is picked per kind (a search over seeds 1-160, area-weighted on the
# near model's painted faces) to land near those shares: heavy 44 / 35 / 21, light 45 / 35 / 19, artillery 46 / 35 / 19, mortar
# 48 / 31 / 22, lynx 42 / 36 / 22.
CAMO = {
    "tank_heavy": {"style": "bands", "cell": 1.75, "stretch": 1.9, "warp": 0.1, "share": (0.45, 0.35), "seed": 71,
                   "turn": (0.62, 0.18, -0.1)},
    "tank_light": {"style": "bands", "cell": 1.55, "stretch": 1.8, "warp": 0.1, "share": (0.45, 0.35), "seed": 159,
                   "turn": (-0.55, 0.22, 0.12)},
    "tank_artillery": {"style": "bands", "cell": 1.75, "stretch": 1.9, "warp": 0.1, "share": (0.45, 0.35), "seed": 117,
                       "turn": (0.48, -0.2, 0.16)},
    "tank_mortar": {"style": "bands", "cell": 1.45, "stretch": 1.8, "warp": 0.1, "share": (0.45, 0.35), "seed": 93,
                    "turn": (0.5, 0.2, -0.14)},
    "tank_lynx": {"style": "bands", "cell": 1.45, "stretch": 1.8, "warp": 0.1, "share": (0.45, 0.35), "seed": 24,
                  "turn": (-0.5, 0.2, 0.14)},
    "tank_airdefence": {"style": "bands", "cell": 1.9, "stretch": 1.9, "warp": 0.1, "share": (0.45, 0.35), "seed": 71,
                        "turn": (0.55, 0.2, -0.12)},  # the Mantis (airdefence.py)
    "tank_breaker": {"style": "bands", "cell": 2.0, "stretch": 1.9, "warp": 0.1, "share": (0.45, 0.35), "seed": 71, "turn": (0.6, 0.2, -0.1)},
    "tank_superheavy": {"style": "bands", "cell": 2.2, "stretch": 1.9, "warp": 0.1, "share": (0.45, 0.35), "seed": 433, "turn": (0.6, 0.2, 0.12)},  # the Bear
    "tank_howitzer": {"style": "bands", "cell": 1.9, "stretch": 1.9, "warp": 0.1, "share": (0.45, 0.35), "seed": 117, "turn": (0.5, -0.2, 0.14)},
    "tank_atgm": {"style": "bands", "cell": 1.3, "stretch": 1.8, "warp": 0.1, "share": (0.45, 0.35), "seed": 5,
                  "turn": (-0.52, 0.2, 0.12)},  # the Viper (atgm.py)
    "tank_uav": {"style": "bands", "cell": 1.7, "stretch": 1.9, "warp": 0.1, "share": (0.45, 0.35), "seed": 127,
                 "turn": (-0.5, 0.2, 0.12)},  # the Kestrel (uav.py)
    "tank_laser": {"style": "bands", "cell": 1.8, "stretch": 1.8, "warp": 0.1, "share": (0.42, 0.32), "seed": 24,
                   "turn": (0.5, 0.2, -0.12)},  # the Gecko (laser.py)
    "tank_buggy": {"style": "bands", "cell": 1.3, "stretch": 1.8, "warp": 0.1, "share": (0.45, 0.35), "seed": 125,
                   "turn": (0.55, 0.2, -0.12)},  # the Hare (buggy.py)
    "tank_raider": {"style": "bands", "cell": 1.3, "stretch": 1.8, "warp": 0.1, "share": (0.45, 0.35), "seed": 1645,
                    "turn": (-0.55, 0.2, 0.12)},  # the Fox (raider.py)
    "tank_picket": {"style": "bands", "cell": 1.5, "stretch": 1.8, "warp": 0.1, "share": (0.45, 0.35), "seed": 368,
                    "turn": (0.5, 0.2, -0.12)},  # the Armadillo (picket.py)
    "tank_bomber": {"style": "bands", "cell": 1.8, "stretch": 1.9, "warp": 0.1, "share": (0.45, 0.35), "seed": 62,
                    "turn": (0.55, -0.2, 0.12)},  # the Condor (bomber.py)
    "tank_radar": {"style": "bands", "cell": 1.5, "stretch": 1.8, "warp": 0.1, "share": (0.45, 0.35), "seed": 125,
                   "turn": (0.5, -0.2, 0.12)},  # the Owl (radar.py)
    "tank_airstrike": {"style": "bands", "cell": 3.6, "stretch": 1.9, "warp": 0.2, "share": (0.45, 0.35), "seed": 29,
                       "turn": (0.55, -0.1, 0.06)},  # the Vulture (airstrike.py): bands for 30 m of wing
    # outside tanks.CAMO_KINDS (NO_CAMO): kept for the record, unused
    "tank_salvage": {"style": "blotch", "freq": 0.66, "warp": 0.5, "t2": 0.411, "t3": 0.406, "ring": 0.03, "seed": 97},
}
CAMO_DEFAULT = {"style": "angular", "cell": 1.3, "seed": 17, "share": (0.45, 0.3)}  # kinds not tuned yet
_TURN = Matrix.Rotation(0.53, 3, "Z") @ Matrix.Rotation(0.31, 3, "X") @ Matrix.Rotation(-0.22, 3, "Y")  # off the hull's axes


def _warped(q, c):
    s, f, w = c["seed"], c["freq"], c["warp"]
    d = Vector((kit.vnoise(q, f * 0.8, s + 1) - 0.5, kit.vnoise(q, f * 0.8, s + 2) - 0.5, kit.vnoise(q, f * 0.8, s + 3) - 0.5))
    return q + d * (2.0 * w)


def _field(q, c, seed):
    f = c["freq"]
    return 0.72 * kit.vnoise(q, f, seed) + 0.28 * kit.vnoise(q, 2.1 * f, seed + 5)


@functools.lru_cache(maxsize=None)
def _cell(ix, iy, iz, s, cell):
    """A band cell's jittered point and the hash that picks its tone (a model has a few hundred cells, a bake asks for them millions of times)."""
    return (Vector(((ix + 0.15 + 0.7 * kit.hash01(ix, iy, iz, s)) * cell, (iy + 0.15 + 0.7 * kit.hash01(ix, iy, iz, s + 1)) * cell,
                    (iz + 0.15 + 0.7 * kit.hash01(ix, iy, iz, s + 2)) * cell)), kit.hash01(ix, iy, iz, s + 3))


def _bands(p, c):
    """The "bands" zone at `p`: the nearest of jittered points on a grid of `cell` metres in a turned, stretched frame."""
    tz, tx, ty = c["turn"]
    q = (Matrix.Rotation(tz, 3, "Z") @ Matrix.Rotation(tx, 3, "X") @ Matrix.Rotation(ty, 3, "Y")) @ Vector(p)
    s, w = c["seed"], c["warp"]
    q = q + Vector((kit.vnoise(q, 0.45, s + 1) - 0.5, kit.vnoise(q, 0.45, s + 2) - 0.5, kit.vnoise(q, 0.45, s + 3) - 0.5)) * (2.0 * w)
    q = Vector((q.x / c["stretch"], q.y, q.z))
    cell = c["cell"]
    gx, gy, gz = (math.floor(q[k] / cell) for k in range(3))
    best, pick = 1e9, 0.0
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                fp, h = _cell(gx + dx, gy + dy, gz + dz, s, cell)
                d = (q - fp).length_squared
                if d < best:
                    best, pick = d, h
    a, b = c["share"]
    return 0 if pick < a else 1 if pick < a + b else 2


def camo_zone(p, kind):
    """The camo zone (0 base, 1 second tone, 2 third tone) at point `p` (model frame, metres): a
    deterministic 3D pattern (bands about 1.5-4 m for the camo kinds since #111)."""
    c = CAMO.get(kind, CAMO_DEFAULT)
    if c["style"] == "bands":
        return _bands(p, c)
    q = _TURN @ Vector(p)
    if c["style"] == "blotch":
        q = _warped(q, c)
        f2 = _field(q, c, c["seed"] + 40)
        if f2 <= c["t2"]:
            return 0
        # the third tone only well inside the second (f2 past t2 by `ring`), so it never meets
        # the base: an anti-aliased texel between 0 and 255 would read as the second tone
        return 2 if f2 > c["t2"] + c["ring"] and _field(q, c, c["seed"] + 20) > c["t3"] else 1
    # angular: the nearest of jittered points on a grid of `cell` metres; the cell's hash picks the tone
    cell = c["cell"]
    gx, gy, gz = (math.floor(q[k] / cell) for k in range(3))
    best, pick = 1e9, 0.0
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                ix, iy, iz = gx + dx, gy + dy, gz + dz
                fp = Vector(((ix + kit.hash01(ix, iy, iz, c["seed"])) * cell, (iy + kit.hash01(ix, iy, iz, c["seed"] + 1)) * cell,
                             (iz + kit.hash01(ix, iy, iz, c["seed"] + 2)) * cell))
                d = abs(q.x - fp.x) + abs(q.y - fp.y) + abs(q.z - fp.z)  # Manhattan: straight, angled edges
                if d < best:
                    best, pick = d, kit.hash01(ix, iy, iz, c["seed"] + 3)
    a, b = c["share"]
    return 0 if pick < a else 1 if pick < a + b else 2


# ---------------------------------------------------------------------------
# Markings and wear (per kind)
# ---------------------------------------------------------------------------

LINE_G, RIM_G, STENCIL_G, SIGN_G, SLAT_G, BOLT_G, EDGE_G = 92, 80, 100, 178, 52, 96, 150
HAZARD_G = 0  # #111: the hazard stripes' black (the shader's HAZARD_G: below SLAT_G, nearly black)


def grille(p, n, centre, size, pitch, axis, facing, texel=0.0, frame=0.04, slat=0.45, g=SLAT_G):
    """G of a grille painted on a face, in place of modelled slats: inside the box `centre` +-
    `size` / 2 (3D, model frame; the face lies inside it) on faces whose normal points along
    `facing` (a unit vector, within 25 degrees), a dark outline (2.5 cm), a plain `frame`, and dark
    slats `pitch` metres apart across `axis` (0, 1 or 2: each slat a line of constant p[axis]),
    `slat` of the pitch wide. Where a texel (`texel` metres) is too coarse for the pitch (under
    two and a half texels a pitch: the far model) the slats are their mean tone instead. None off the
    grille, so a kind's painter tries its grilles first and falls through to its other markings.
    Reused for the front grilles of other kinds (Task 10)."""
    f = Vector(facing)
    if n.dot(f) < 0.9:
        return None
    across = [k for k in range(3) if abs(f[k]) < 0.5]
    for k in range(3):
        if abs(p[k] - centre[k]) > size[k] / 2:
            return None
    inset = min(size[k] / 2 - abs(p[k] - centre[k]) for k in across)
    if inset < 0.025:
        return RIM_G
    if inset < frame:
        return NONE_G
    if pitch < 2.5 * texel:
        return int(round(NONE_G + (g - NONE_G) * slat))
    t = (p[axis] - (centre[axis] - size[axis] / 2 + frame)) / pitch
    return g if (t - math.floor(t)) < slat else NONE_G


# the heavy's grilles, painted on its plates (tools/blender/kit/tanks.py heavy_hull and heavy_turret
# model none): two on the engine deck, slats across the hull every 10 cm; two on the rear plate
# either side of the number plate, slats level every 8 cm; the vent on the turret's roof, 8 cm
HEAVY_GRILLES = ([((-2.75, s * 0.62, 1.42), (1.1, 0.9, 0.04), 0.1, 0, (0.0, 0.0, 1.0)) for s in (1, -1)]
                 + [((-3.58, s * 0.8, 1.05), (0.04, 0.6, 0.32), 0.08, 2, (-1.0, 0.0, 0.0)) for s in (1, -1)]
                 + [((-1.6, 0.0, 2.22), (0.34, 0.34, 0.04), 0.08, 1, (0.0, 0.0, 1.0))])


def _heavy_marks(p, n, part, texel, fine=False):
    """The heavy's G: the grilles (HEAVY_GRILLES); panel seams on the deck and glacis; the
    driver's hatch (an outline, a lighter raised edge inside it, the hinge); rims round the turret
    hatches; bolt rows along the skirt panels' tops; a stencil on each front skirt; a chevron (the
    tactical sign) on the glacis' left. `fine` (the hub model, #196): the seams, rims and edges in the hub's darker and lighter tones
    (_hub_seam: two texels of groove and a texel of lit edge), the grilles' slats twice as many, and no square bolts
    (the hub draws its own, _heavy_hub_marks)."""
    x, y, z = p.x, p.y, p.z
    for centre, size, pitch, axis, facing in HEAVY_GRILLES:
        g = grille(p, n, centre, size, pitch / 2 if fine else pitch, axis, facing, texel)
        if g is not None:
            return g
    w = 0.018  # a panel seam's half width (near; the hub's are _hub_seam's)

    def seam(d, lit=1):
        if fine:
            return _hub_seam(d, texel, lit)
        return LINE_G if abs(d) < w else None
    rim, edge = (HUB_SEAM_G, HUB_LIT_G) if fine else (RIM_G, EDGE_G)
    if part == 0 and n.z > 0.5 and 1.9 < x < 2.5:  # the driver's hatch on the glacis top
        lx, ly = (x - 2.2) * 0.96, y + 0.48
        d = max(abs(lx) - 0.25, abs(ly) - 0.275)  # outside the hatch > 0
        if 0.0 < d < 0.03:
            return rim
        if -0.045 < d <= -0.015:
            return edge
        if abs(lx + 0.17) < 0.025 and abs(ly) < 0.16:
            return rim
    if part == 0 and n.z > 0.7 and z > 1.35:  # the deck
        for d in (x + 2.08, x - 1.72):
            g = seam(d)
            if g is not None:
                return g
        if x < -2.08:
            g = seam(y)
            if g is not None:
                return g
        if -2.08 < x < 1.72:
            g = seam(abs(y) - 1.55, -1)
            if g is not None:
                return g
    if part == 0 and n.z > 0.5 and n.x > 0.15 and 2.0 < x < 3.45:  # the glacis
        if abs(y) < 1.6:
            g = seam(x - 2.92)
            if g is not None:
                return g
        # the tactical sign: a chevron pointing forward on the left half
        u, v = x - 2.6, y - 0.95
        if abs(v) < 0.3 and -0.17 < u < 0.17:
            arm = abs(u + abs(v) * 0.75 - 0.06)
            if arm < 0.05:
                return SIGN_G
    if part == 2 and n.z > 0.7:  # the turret roof: rims round the two hatches
        for hy in (0.4, -0.38):
            d = math.hypot(x - (-0.45), y - hy)  # tanks.heavy_turret's hatches (#174: moved 25 cm forward)
            if 0.305 < d < (0.33 if fine else 0.34):  # the hub's narrower, clear of its bolt ring
                return rim
    if part == 0 and abs(n.y) > 0.9 and abs(y) > 1.8:  # the skirts' outer faces
        if 1.24 < z < 1.3 and texel < 0.045 and not fine:  # near only  # a bolt row along each panel's top, 15 cm apart
            t = (x + 3.52) / 0.15
            if abs(t - round(t)) * 0.15 < 0.022:
                return BOLT_G
        if 2.05 < x < 2.65 and 0.86 < z < 1.0:  # a stencil on the front panel
            k = int((x - 2.05) / 0.075)
            if k % 2 == 0 or k == 5:
                return STENCIL_G
    return NONE_G


def _hatch(lx, ly, hx, hy):
    """G of a square hatch `hx` x `hy` (half sizes) at local (lx, ly): a dark outline just outside,
    a lighter raised edge just inside; None off it."""
    d = max(abs(lx) - hx, abs(ly) - hy)  # outside > 0
    if 0.0 < d < 0.03:
        return RIM_G
    if -0.045 < d <= -0.015:
        return EDGE_G
    return None


def _round_hatch(lx, ly, r):
    d = math.hypot(lx, ly) - r
    if 0.0 < d < 0.03:
        return RIM_G
    if -0.045 < d <= -0.015:
        return EDGE_G
    return None


def _chevron(u, v, half=0.3, depth=0.17):
    """True on a chevron pointing along +u, centred at (0, 0), arms `half` across."""
    if abs(v) < half and -depth < u < depth:
        return abs(u + abs(v) * 0.75 - 0.06) < 0.05
    return False


def _grilles(p, n, texel, grilles):
    for centre, size, pitch, axis, facing in grilles:
        g = grille(p, n, centre, size, pitch, axis, facing, texel)
        if g is not None:
            return g
    return None


# the light's grilles: the front grille on the nose plate (tanks.LIGHT_GRILLE, upright slats every 6
# cm, a frame round it in the mesh); the engine grille on the deck's front right, slats across every 8 cm
LIGHT_GRILLES = [((2.78, 0.0, 1.26), (0.04, 1.2, 0.18), 0.06, 1, (1.0, 0.0, 0.0)),
                 ((0.84, -0.62, 1.95), (0.7, 0.55, 0.04), 0.08, 0, (0.0, 0.0, 1.0))]  # behind the deck's front edge (x 1.25)


def _light_marks(p, n, part, texel, fine=False):
    """The light's G: the grilles (LIGHT_GRILLES); the driver's hatch (front left of the deck), the two
    square and the round hatch on the rear deck; the rear door (two leaves, the handles); panel seams
    across the deck and down the sides; a stencil on each side's front; a chevron on the glacis'
    right. `fine` (the hub model, #198): the hatch outlines, seams and handles in the hub's tones (_hub_seam: two texels
    of groove and a texel of lit edge)."""
    x, y, z = p.x, p.y, p.z
    g = _grilles(p, n, texel, LIGHT_GRILLES)
    if g is not None:
        return g
    w = 0.018

    def line(d, lit=1):  # a seam `d` off its line
        if fine:
            return _hub_seam(d, texel, lit)
        return LINE_G if abs(d) < w else None

    def tone(g):  # a hatch's outline and raised edge in the hub's tones
        return {RIM_G: HUB_SEAM_G, EDGE_G: HUB_LIT_G}.get(g, g) if fine else g
    if part == 0 and n.z > 0.9 and z > 1.9:  # the deck
        for cx, cy, hx, hy in ((0.95, 0.6, 0.3, 0.275), (-1.95, 0.52, 0.35, 0.31), (-1.95, -0.52, 0.35, 0.31)):
            g = _hatch(x - cx, y - cy, hx, hy)
            if g is not None:
                return tone(g)
        g = _round_hatch(x + 0.75, y + 0.62, 0.27)
        if g is not None:
            return tone(g)
        if abs(y) < 1.2:
            g = line(x + 1.35)
            if g is not None:
                return g
    if part == 0 and n.x < -0.9 and x < -2.7:  # the rear door on the rear plate
        g = _hatch(y, z - 1.4, 0.65, 0.36)
        if g is not None:
            return tone(g)
        if abs(z - 1.4) < 0.36 and not 1.15 < z < 1.45:
            g = line(y)
            if g is not None:
                return g
        if abs(abs(y) - 0.3) < 0.03 and abs(z - 1.62) < 0.05:
            return tone(RIM_G)
    if part == 0 and abs(n.y) > 0.9 and abs(y) > 1.3:  # the sides
        if 1.0 < z < 1.74:
            g = line(x + 0.2)
            if g is not None:
                return g
        if 1.3 < x < 1.9 and 1.05 < z < 1.17:  # a stencil low on the front
            k = int((x - 1.3) / 0.075)
            if k % 2 == 0 or k == 7:
                return STENCIL_G
    if part == 0 and 0.2 < n.x < 0.6 and n.z > 0.7 and 1.4 < x < 2.7:  # the glacis
        if _chevron(x - 2.05, y + 0.5):
            return SIGN_G
    return NONE_G


MULE_AXLES = (2.1, -0.95, -2.25)  # x; the wheels' centres stand 0.56 high


def _edge(u, v, u0, u1, v0, v1, w):
    """True on the outline, `w` wide, of a rectangle."""
    return abs(max(u0 - u, u - u1, v0 - v, v - v1)) < w / 2


def _bolts(u, v, u0, u1, n, v0, r):
    """True on one of `n` bolt heads of radius `r` in a row along u at v0."""
    if abs(v - v0) > r or not u0 - r <= u <= u1 + r:
        return False
    step = (u1 - u0) / max(1, n - 1)
    k = min(n - 1, max(0, round((u - u0) / step)))
    return math.hypot(u - u0 - k * step, v - v0) < r


def _tread_plate(x, y, texel):
    """Tread plate: raised bars, every other one turned; with a coarse texel faint squares."""
    if texel > 0.05:
        return 136 if (math.floor(x / 0.3) + math.floor(y / 0.3)) % 2 else 122
    a, c = (x + y) / 0.15, (x - y) / 0.15
    return EDGE_G + 30 if abs(a - round(a)) < 0.2 and abs(c - math.floor(c) - 0.5) < 0.34 else 112


SALV_RING = (-1.25, 1.3)  # the crane's slewing ring: x, z (tanks.SPECS)


def _salvage_marks(p, n, part, texel):
    """The Mule's G (#241): the grille between the headlights; the rims' bolts and holes; hazard stripes on the jib's head, round the counterweight's
    back, on the tail's edge; the door seams with their handles and a chevron; the roof's hatch; the lockers' doors with a rim and handles; tread
    plate, plate seams, bolts, lashing points and a hazard edge on the load bed; the crane housing's access panel."""
    x, y, z = p.x, p.y, p.z
    wide = max(0.026, 1.05 * texel)  # a seam: at least a texel, or it breaks up
    w = wide / 2
    b = max(0.024, 0.75 * texel)
    if part == MARKED_PART:  # a rim: eight bolts round the hub, five holes in the dish
        ax = min(MULE_AXLES, key=lambda q: abs(q - x))
        dx, dz = x - ax, z - 0.56
        d, a = math.hypot(dx, dz), math.atan2(dz, dx) / math.tau
        if texel > 0.06 or abs(y) < 1.3:
            return NONE_G
        if abs(d - 0.235) < 0.05 and abs((a * 5) % 1.0 - 0.5) * 2 * math.pi * 0.235 / 5 < 0.05:
            return HAZARD_G
        if abs(d - 0.155) < 0.022 and abs((a * 8) % 1.0 - 0.5) * 2 * math.pi * 0.155 / 8 < 0.024:
            return EDGE_G + 60
        return SLAT_G if abs(d - 0.12) < 0.012 else NONE_G
    if part == 3:
        return HAZARD_G if abs(y) < 0.7 and x > 1.2 and ((x + z) / 0.24) % 2.0 < 1.0 else NONE_G
    if part == 2:
        if x < SALV_RING[0] - 0.74 and 1.9 < z < 2.5:
            return HAZARD_G if ((y + z) / 0.24) % 2.0 < 1.0 else NONE_G
        if abs(n.y) > 0.9 and z < 2.1 and abs(x - SALV_RING[0] + 0.1) < 0.3:  # the housing's side: an access panel
            g = _hatch(x - (SALV_RING[0] - 0.14), z - 1.72, 0.2, 0.17)
            if g is not None:
                return g
        return NONE_G
    if part != 0:
        return NONE_G
    if n.x > 0.6 and x > 2.9 and abs(y) < 0.84 and 0.86 < z < 1.3:  # the grille between the headlights: level slats in a frame
        if abs(y) > 0.78 or z > 1.27:
            return EDGE_G
        if abs(abs(y) - 0.26) < 0.028:
            return NONE_G
        pitch = max(0.14, 3.2 * texel)
        return HAZARD_G if ((z - 0.86) / pitch) % 1.0 < 0.62 else EDGE_G
    if n.x > 0.3 and x > 2.2 and z > 1.3:  # the front plates: the seam under the windscreen, the bolts along the waist
        if abs(z - 1.72) < w * 0.8 and abs(y) < 1.3:
            return LINE_G
        return BOLT_G if _bolts(y, z, -1.2, 1.2, 9, 1.5, b) else NONE_G
    if abs(n.y) > 0.6 and 0.9 < x < 2.95 and z > 1.17 and abs(y) > 1.1:  # the cab's side: the door round the window, its handle, hinges, a chevron
        if _edge(x, z, 1.55, 2.43, 1.34, 2.42, wide * 1.5):
            return SLAT_G
        if abs(x - 1.68) < 0.085 and abs(z - 1.66) < max(0.024, 0.6 * texel):  # the handle
            return HAZARD_G
        if abs(x - 2.38) < 0.03 and min(abs(z - 1.5), abs(z - 1.74)) < 0.05:
            return RIM_G
        if abs(x - 1.26) < w and z < 2.45:
            return LINE_G
        if _bolts(z, x, 1.3, 2.3, 7, 1.1, b):
            return BOLT_G
        if _chevron(x - 2.66, z - 1.46, half=0.16, depth=0.12):
            return SIGN_G
    if n.z > 0.7 and z > 2.5 and x > 1.0:  # the cab's roof: the round hatch's lid, the plate seam, bolts along the sides
        d = math.hypot(x - 1.66, y - 0.72)
        if d < 0.3:
            return RIM_G if d > 0.25 or abs(d - 0.17) < w else NONE_G
        if abs(x - 1.42) < w and abs(y) < 1.1:
            return LINE_G
        return BOLT_G if _bolts(x, abs(y), 1.12, 2.0, 6, 1.1, b) else NONE_G
    if abs(n.y) > 0.9 and -0.2 < x < 1.4 and z < 1.15:  # a locker: the tool door behind the logo's door
        for cx, hx in ((0.24, 0.33), (0.98, 0.35)):
            g = _hatch(x - cx, z - 0.78, hx, 0.3)
            if g is not None:
                return g
        if abs(abs(x - 0.24) - 0.1) < 0.045 and abs(z - 0.98) < 0.022:  # the handles
            return RIM_G
        if 0.02 < x < 0.46 and 0.56 < z < 0.64 and int((x - 0.02) / 0.06) in (0, 2, 3, 5, 7):  # a stencil
            return STENCIL_G
    if abs(n.y) > 0.9 and abs(y) > 1.55 and 1.2 < z < 1.42 and x < 0.93:  # the bed's side rail: lashing points, a dark slot with a lit bar in it
        t = (x + 2.85) / 0.62
        u = (t - round(t)) * 0.62
        if abs(u) < 0.1 and abs(z - 1.31) < 0.05:
            return 190 if abs(z - 1.31) < max(0.012, 0.3 * texel) else HAZARD_G
    if n.z > 0.9 and 1.25 < z < 1.45 and x < 0.96:  # the load bed
        if abs(y) > 1.5:
            return HAZARD_G if x < -2.2 and ((x + y) / 0.2) % 2.0 < 1.0 else NONE_G
        if min(abs(x - sx) for sx in (-1.9, -0.75, 0.3)) < wide * 0.7 or (abs(abs(y) - 0.76) < wide * 0.7):  # the plates' seams
            return SLAT_G
        for sx in (-2.45, -1.82, -0.83, -0.67, 0.22):  # lashing eyes sunk in the floor, by the edge
            if abs(x - sx) < 0.07 and abs(abs(y) - 1.42) < 0.045:
                return 190 if abs(abs(y) - 1.42) < 0.012 else HAZARD_G
        if _bolts(x, abs(y), -2.95, 0.85, 20, 0.84, b):
            return BOLT_G
        return _tread_plate(x, y, texel)
    return NONE_G


# the Scorpion's front grille on the cab's nose (tanks.ARTY_GRILLE, a frame round it in the mesh): level
# slats every 9 cm (33 mm a texel near)
ARTY_GRILLES = [((3.57, 0.0, 1.25), (0.04, 1.1, 0.36), 0.09, 2, (1.0, 0.0, 0.0))]
ARTY_POD_X0, ARTY_POD_TOP = -2.44, 2.49  # the pod's back and its top (tanks.arty_pod, at its build position)


def _arty_marks(p, n, part, texel):
    """The Scorpion's G: the front grille (ARTY_GRILLES); the roof hatch; the cab's doors (an outline
    over the lower and the upper side, a handle); tread plates on the deck ahead of the turntable and at
    the rear (a raised pattern); seams on the pod's sides; a chevron on the pod's top, pointing out of
    the tubes."""
    x, y, z = p.x, p.y, p.z
    g = _grilles(p, n, texel, ARTY_GRILLES)
    if g is not None:
        return g
    w = 0.018
    if part == 0 and n.z > 0.9 and z > 2.5:  # the cab's roof
        g = _hatch(x - 1.9, y + 0.62, 0.25, 0.25)
        if g is not None:
            return g
    if part == 0 and abs(n.y) > 0.6 and 1.6 < x < 2.8 and z > 1.16:  # the cab's sides: the doors
        g = _hatch(x - 2.2, z - 1.76, 0.5, 0.56)
        if g is not None and not (1.9 < x < 2.6 and 1.86 < z < 2.27):  # not under the window
            return g
        if abs(x - 1.83) < 0.05 and abs(z - 1.68) < 0.025:  # the handle
            return RIM_G
    if part == 0 and n.z > 0.9 and abs(z - 1.35) < 0.02:  # the deck: two tread plates
        for cx in (0.45, -2.98):
            lx, ly = x - cx, y
            d = max(abs(lx) - 0.4, abs(ly) - 0.9)
            if 0.0 < d < 0.025:
                return RIM_G
            if d <= 0.0:
                if texel > 0.045:
                    return 136
                a, b = (lx + ly) / 0.09, (lx - ly) / 0.09  # a diamond pattern of raised bars
                return EDGE_G if abs(a - round(a)) < 0.18 and abs(b - math.floor(b) - 0.5) < 0.3 else NONE_G
    if part == 3:  # the pod
        if n.z > 0.9 and z > ARTY_POD_TOP - 0.02 and _chevron(x - (ARTY_POD_X0 + 2.35), y, half=0.32, depth=0.18):
            return SIGN_G
        if abs(n.y) > 0.9 and abs(x - (ARTY_POD_X0 + 1.35)) < 0.8 and abs(abs(x - (ARTY_POD_X0 + 1.35)) - 0.78) < w:
            return LINE_G
    return NONE_G


# the Beetle's front grille on the nose plate (tanks.MORT_GRILLE, a frame round it in the mesh): level slats every 7 cm
MORT_GRILLES = [((2.885, 0.0, 1.32), (0.04, 0.9, 0.26), 0.07, 2, (1.0, 0.0, 0.0))]
MORT_DECK = 1.36  # tanks.SPECS tank_mortar deck
MORT_WALL = (-2.36, 0.95, 0.42, 1.2)  # the bed's side walls (tanks.MORT_WALL): x from, x to, height, outer face |y|


def _mortar_marks(p, n, part, texel):
    """The Beetle's G: the front grille (MORT_GRILLES); the doors (an outline over the lower and the upper cab side round the
    slit, a handle); the hood's panel (an outline, a seam) and a chevron on its right half, pointing forward; the bed walls'
    stakes and top rail; the tailgate's hinge and latches; seams on the deck; a bolt ring round the turntable's band (the
    tube is fittings: no mask)."""
    x, y, z = p.x, p.y, p.z
    g = _grilles(p, n, texel, MORT_GRILLES)
    if g is not None:
        return g
    w = 0.018
    deck = MORT_DECK
    if part == 0 and abs(n.y) > 0.6 and 1.0 < x < 1.95 and z > 1.27:  # the cab's sides: the doors
        g = _hatch(x - 1.47, z - 1.8, 0.4, 0.5)
        if g is not None:
            return g
        if abs(x - 1.8) < 0.05 and abs(z - 1.72) < 0.025:  # the handle
            return RIM_G
    if part == 0 and n.z > 0.85 and n.x > 0.05 and 2.42 < x < 2.82:  # the hood
        g = _hatch(x - 2.61, y, 0.15, 0.85)
        if g is not None:
            return g
        if _chevron(x - 2.61, y + 0.5, half=0.24, depth=0.12):
            return SIGN_G
    if part == 0 and n.z > 0.9 and abs(z - deck) < 0.01 and MORT_WALL[0] < x < MORT_WALL[1]:  # the deck: seams across it
        for sx in (-1.62, -0.84, 0.72):
            if abs(x - sx) < w:
                return LINE_G
    x0, x1, wh, wy = MORT_WALL
    if part == 0 and abs(n.y) > 0.9 and abs(abs(y) - wy) < 0.01 and x0 < x < x1 and deck < z < deck + wh:  # the walls' sides
        if abs(z - (deck + wh - 0.06)) < w:  # the top rail
            return LINE_G
        t = (x - x0) / ((x1 - x0) / 6)
        if abs(t - round(t)) * (x1 - x0) / 6 < w and 0.2 < round(t) < 5.8:  # five stakes
            return LINE_G
    if part == 0 and n.x < -0.9 and x < x0 - 0.06 and z > deck - 0.03:  # the tailgate
        if abs(z - (deck + 0.04)) < w:
            return LINE_G
        if abs(abs(y) - 0.95) < 0.05 and abs(z - (deck + 0.3)) < 0.04:  # the latches
            return RIM_G
    if part == 2 and abs(n.z) < 0.5 and texel < 0.045:  # the turntable's band: bolts every 15 degrees (near only)
        a = math.atan2(y, x) / (math.pi / 12)
        if abs(a - round(a)) < 0.12 and abs(z - (deck + 0.04)) < 0.015:
            return BOLT_G
    return NONE_G


# the Lynx (tanks.lynx_hull, hull-relative x plus LYNX_DX): two grilles on the engine deck behind the turret, slats across the
# hull every 8 cm; two on the rear plate either side of the number plate, slats level every 7 cm
LYNX_DX = 0.25  # tanks.LYNX_DX
LYNX_DECK = 1.32  # tanks.SPECS tank_lynx deck
LYNX_GRILLES = ([((LYNX_DX - 1.95, s * 0.5, LYNX_DECK), (0.75, 0.55, 0.04), 0.08, 0, (0.0, 0.0, 1.0)) for s in (1, -1)]
                + [((LYNX_DX - 2.46, s * 0.5, 0.86), (0.04, 0.4, 0.2), 0.07, 2, (-1.0, 0.0, 0.0)) for s in (1, -1)])


def _lynx_marks(p, n, part, texel):
    """The Lynx's G: the grilles (LYNX_GRILLES); seams across the deck and the glacis and along the deck's middle behind the
    turret; the driver's hatch on the glacis' right; a chevron on its left; rims round the turret's two hatches; seams down
    the upper hull's sloped sides; a bolt row along the fenders' edges; a stencil on each sloped side's front."""
    x, y, z = p.x - LYNX_DX, p.y, p.z  # hull-relative x
    g = _grilles(p, n, texel, LYNX_GRILLES)
    if g is not None:
        return g
    w = 0.018
    if part == 0 and n.z > 0.9 and abs(z - LYNX_DECK) < 0.01:  # the deck
        if abs(x + 2.3) < w or abs(x - 1.2) < w:
            return LINE_G
        if -2.3 < x < -1.5 and abs(y) < w:
            return LINE_G
    if part == 0 and n.z > 0.9 and n.x > 0.1 and 1.45 < x < 2.3:  # the glacis
        if abs(x - 2.18) < w and abs(y) < 1.02:
            return LINE_G
        g = _hatch((x - 1.68) * 0.94, y + 0.64, 0.17, 0.2)  # the driver's hatch (right)
        if g is not None:
            return g
        if abs(x - 1.53) < 0.02 and abs(y + 0.64) < 0.12:  # its hinge
            return RIM_G
        if _chevron(x - 1.9, y - 0.68, half=0.22, depth=0.13):
            return SIGN_G
    if part == 2 and n.z > 0.7:  # the turret roof: rims round the cupola and the hatch
        for hy, r in ((0.32, 0.22), (-0.32, 0.18)):
            g = _round_hatch(x + LYNX_DX + 0.22, y - hy, r)
            if g is not None:
                return g
    if part == 0 and abs(n.y) > 0.6 and n.z > 0.3:  # the upper hull's sloped sides
        for sx in (-1.3, 0.1):
            if abs(x - sx) < w:
                return LINE_G
        if 1.2 < x < 1.7 and 1.1 < z < 1.2:  # a stencil
            k = int((x - 1.2) / 0.06)
            if k % 2 == 0 or k == 5:
                return STENCIL_G
    if part == 0 and abs(n.y) > 0.9 and abs(abs(y) - 1.32) < 0.01 and 0.99 < z < 1.03 and texel < 0.045:  # the fenders' edges (near)
        t = (x + 2.4) / 0.2
        if abs(t - round(t)) * 0.2 < 0.02:
            return BOLT_G
    return NONE_G


# #196: the hub mask's tones. Its marks must read on a tank about 800 px wide, so they are two texels and more across
# and further from NONE_G than the near mask's: grooves at SLAT_G's depth (the darkest a marking may be: below it the
# shader's HAZARD_G turns black) with a lit edge on one side, bolts as round heads lit on top and shaded below.
HUB_SEAM_G, HUB_LIT_G = SLAT_G, 228  # a groove's floor (the darkest allowed), a lit edge or bead
HUB_BOLT_DARK_G, HUB_BOLT_LIT_G = SLAT_G, 248  # a bolt head's shaded and lit halves
HUB_SKIRT_PANELS = [(-3.52, -2.17), (-2.13, -0.8), (-0.76, 0.57), (0.61, 1.94)]  # tanks.heavy_hull's skirt panels (x from, to)
HUB_TX, HUB_DECK, HUB_Z1 = -0.35, 1.42, 2.22  # tanks.SPECS tank_heavy: the turret ring's x, the deck, the turret roof


def _hub_seam(d, texel, lit=1):
    """G of a seam `d` metres off its line (signed): a dark groove two texels wide (at least 2.2 cm), and a lit edge a
    texel wide on the side `lit` points to (1 or -1; 0 none); None off it."""
    hw = max(0.011, texel)
    if abs(d) < hw:
        return HUB_SEAM_G
    if lit and 0.0 <= d * lit - hw < texel:
        return HUB_LIT_G
    return None


def _hub_bolt(da, du, texel):
    """G of a round bolt head at (da, du) metres from its centre (du up the face, da across): three texels across
    (at least 3.8 cm), the upper half lit, the lower shaded; None off it."""
    r = max(0.019, 1.5 * texel)
    if math.hypot(da, du) >= r:
        return None
    return HUB_BOLT_LIT_G if du - 0.4 * da > 0.0 else HUB_BOLT_DARK_G


def _along(u, u0, pitch):
    """The offset of u from the nearest of the points u0 + k * pitch."""
    t = (u - u0) / pitch
    return (t - round(t)) * pitch


def _hub_weld(d, texel):
    """G of a weld bead `d` metres off its line: a lit bead with dark toes, three texels wide (at least 2.4 cm); None
    off it."""
    half = max(0.012, 1.5 * texel)
    d = abs(d)
    if d < half * 0.55:
        return HUB_LIT_G
    if d < half:
        return HUB_SEAM_G
    return None


def _first(*gs):
    for g in gs:
        if g is not None:
            return g
    return None


def _heavy_hub_marks(p, n, part, texel):
    """The Bison's hub model's G (#196), at 1024 px and about a centimetre a texel: the near model's markings on the same
    places in the hub's tones (_heavy_marks, fine), and what the near mask has no room for: round bolt heads along the
    skirt panels' tops and down their ends, a weld bead where the glacis meets the nose plate, the engine deck's access
    panel and the rear plate's access door (seams), bolts down the rear plate's edges, a bolt ring round each roof hatch,
    weld beads down the turret sides' plate joins and two bolt rows on the mantlet's face. Every line two texels wide or
    more (_hub_seam, _hub_bolt, _hub_weld), so it reads on a tank about 800 px wide."""
    x, y, z = p.x, p.y, p.z
    if part == 0 and abs(n.y) > 0.9 and abs(y) > 1.8:  # the skirts' outer faces: bolts along each panel's top, down its ends
        for xa, xb in HUB_SKIRT_PANELS:
            if xa + 0.03 < x < xb - 0.03:
                g = _hub_bolt(_along(x, xa + 0.07, 0.12), z - 1.26, texel)
                if g is None and 0.8 < z < 1.22:
                    for xe in (xa + 0.07, xb - 0.07):
                        g = g or _hub_bolt(x - xe, _along(z, 1.14, 0.12), texel)
                if g is not None:
                    return g
    if part == 0 and n.z > 0.5 and n.x > 0.15 and 3.3 < x < 3.45 and abs(y) < 1.65:  # the glacis' front: a weld to the nose
        g = _hub_weld(x - 3.385, texel)
        if g is not None:
            return g
    if part == 0 and n.z > 0.7 and z > 1.38 and -2.0 < x < -0.9 and abs(y) < 1.2:  # the engine deck's access panel
        d = max(abs(x + 1.45) - 0.45, abs(y) - 1.05)
        g = _hub_seam(d, texel, -1)
        if g is not None:
            return g
        if -0.07 < d < -0.02:
            g = _first(_hub_bolt(_along(x, -1.85, 0.15), abs(y) - 1.0, texel),
                       _hub_bolt(_along(abs(y), 0.0, 0.15), x + 1.85, texel),
                       _hub_bolt(_along(abs(y), 0.0, 0.15), x + 1.05, texel))
            if g is not None:
                return g
    if part == 0 and n.x < -0.9 and x < -3.45:  # the rear plate: an access door under the number plate, bolts on the edges
        d = max(abs(y) - 0.38, abs(z - 0.76) - 0.07)
        g = _hub_seam(d, texel, -1)
        if g is not None:
            return g
        if abs(abs(y) - 1.64) < 0.04:
            g = _hub_bolt(abs(y) - 1.64, _along(z, 1.12, 0.1), texel)
            if g is not None:
                return g
    if part == 2:
        lx = x - HUB_TX
        if n.z > 0.7 and z > HUB_Z1 - 0.01:  # the roof: a bolt ring round each hatch (tanks.heavy_turret: x -0.1)
            for hy, a0 in ((0.4, 0.0), (-0.38, math.tau / 32)):  # the second ring turned half a pitch: no two bolts meet between them
                dx, dy = lx + 0.1, y - hy
                r = math.hypot(dx, dy)
                if abs(r - 0.38) < 0.03:
                    a = math.atan2(dy, dx)
                    g = _hub_bolt(_along(a, a0, math.tau / 16) * 0.38, r - 0.38, texel)  # lit on the outside
                    if g is not None:
                        return g
        if abs(n.z) < 0.5 and abs(y) > 1.2 and HUB_DECK + 0.12 < z < HUB_Z1 - 0.1:  # the long sides: weld beads at the joins
            for xj in (-1.25, 0.6):
                g = _hub_weld(lx - xj, texel)
                if g is not None:
                    return g
        if n.x > 0.9 and lx > 1.9:  # the mantlet's face (x 1.95 from the ring): bolts in a row down each side
            if abs(abs(y) - 0.22) < 0.04:
                g = _hub_bolt(abs(y) - 0.22, _along(z, 1.82, 0.09), texel)
                if g is not None:
                    return g
    return _heavy_marks(p, n, part, texel, fine=True)


LIGHT_HUB_TX, LIGHT_HUB_DECK = 0.25, 1.95  # tanks.SPECS tank_light: the weapon station's ring x, the deck
LIGHT_HUB_SKIRT_TOP = 1.21  # tanks.LIGHT_HUB_SKIRT: the hub's side skirt stands up to z 1.2


def _light_hub_marks(p, n, part, texel):
    """The Jackal's hub model's G (#198), at 1024 px and about a centimetre a texel: the near model's markings on the same
    places in the hub's tones (_light_marks, fine), and what the near mask has no room for: a weld bead where the deck meets
    the glacis, bolts round the driver's hatch, hinge bolts down both sides of the rear door, a bolt row along each side's
    bottom edge over the side skirt (left plain, as its wheel wells' lips) and a weld down the side's plate join, and a bolt ring round the weapon station's drum."""
    x, y, z = p.x, p.y, p.z
    if part == 0 and n.z > 0.5 and 0.15 < n.x < 0.6 and 1.2 < x < 1.32 and abs(y) < 1.3:  # the deck's front edge: a weld to the glacis
        g = _hub_weld(x - 1.26, texel)
        if g is not None:
            return g
    if part == 0 and n.z > 0.9 and z > 1.9:  # the driver's hatch: bolts round it, just outside its rim
        lx, ly = x - 0.95, y - 0.6
        if max(abs(lx) - 0.36, abs(ly) - 0.335) < 0.0 < max(abs(lx) - 0.32, abs(ly) - 0.295):
            g = _first(_hub_bolt(_along(lx, 0.0, 0.12), abs(ly) - 0.315, texel),
                       _hub_bolt(abs(lx) - 0.34, _along(ly, 0.0, 0.12), texel))
            if g is not None:
                return g
    if part == 0 and n.x < -0.9 and x < -2.7:  # the rear door: hinge bolts down both outer edges
        if abs(abs(y) - 0.58) < 0.04 and 1.08 < z < 1.72:
            g = _hub_bolt(abs(y) - 0.58, _along(z, 1.1, 0.1), texel)
            if g is not None:
                return g
    if part == 0 and abs(n.y) > 0.9 and abs(y) > 1.3:  # the sides
        if z < LIGHT_HUB_SKIRT_TOP:  # the side skirt with its wheel wells (tanks.LIGHT_HUB_SKIRT) and their lips: plain paint
            return NONE_G
        if -2.7 < x < 2.0 and abs(z - 1.27) < 0.03:  # a bolt row along the side's bottom edge, over the skirt
            g = _hub_bolt(_along(x, -2.6, 0.15), z - 1.27, texel)
            if g is not None:
                return g
        if 1.0 < z < 1.74:  # the plate join (the near seam at x -0.2) welded
            g = _hub_weld(x + 0.2, texel)
            if g is not None:
                return g
    if part == 2 and abs(n.z) < 0.5 and z < LIGHT_HUB_DECK + 0.1:  # the drum's side: a ring of bolts
        dx, dy = x - LIGHT_HUB_TX, y
        a = math.atan2(dy, dx)
        g = _hub_bolt(_along(a, 0.0, math.tau / 24) * 0.62, z - (LIGHT_HUB_DECK + 0.05), texel)
        if g is not None:
            return g
    return _light_marks(p, n, part, texel, fine=True)


def _lynx_hub_marks(p, n, part, texel):
    """The Lynx's hub model's G (#449), at 1024 px: the near model's markings (_lynx_marks) on the same places in the hub's tones, the
    grilles' slats twice as many; the driver's hatch and the turret's are modelled, so no outlines there. And what the near mask has
    no room for: a bolted panel round each engine grille, welds where the deck meets the glacis and down the turret's sides, bolts
    along the glacis' front seam, the rear plate's edges, a bolt ring round both roof hatches."""
    x, y, z = p.x - LYNX_DX, p.y, p.z  # hull-relative x
    for centre, size, pitch, axis, facing in LYNX_GRILLES:
        g = grille(p, n, centre, size, pitch / 2, axis, facing, texel)
        if g is not None:
            return g
    g = None
    if part == 0 and n.z > 0.9 and abs(z - LYNX_DECK) < 0.01:  # the deck
        g = _first(_hub_seam(x + 2.36, texel) if x < -2.3 else None, _hub_seam(x - 1.2, texel), _hub_seam(y, texel) if -2.33 < x < -1.45 else None)
        if g is None and x < -1.4:  # the panel round each engine grille (y 0.5, 0.75 x 0.55), its bolts between seam and grille
            lx, ly = x + 1.95, abs(y) - 0.5
            g = _first(_hub_seam(max(abs(lx) - 0.47, abs(ly) - 0.36), texel, -1),
                       _hub_bolt(_along(lx, 0.0, 0.14), abs(ly) - 0.318, texel) if abs(lx) < 0.45 else None)
    elif part == 0 and n.z > 0.9 and n.x > 0.1 and 1.45 < x < 2.3:  # the glacis
        g = _hub_seam(x - 2.18, texel) if abs(y) < 1.02 else None
        if g is None and abs(y) < 0.98:
            g = _hub_bolt(_along(y, 0.0, 0.14), x - 2.235, texel)
        if g is None and _chevron(x - 1.9, y - 0.68, half=0.22, depth=0.13):
            g = SIGN_G
    elif part == 0 and n.z > 0.7 and n.x > 0.05 and 1.33 < x < 1.45:  # the chamfer to the glacis
        g = _hub_weld(x - 1.39, texel)
    elif part == 0 and n.x < -0.9 and x < -2.45:  # the rear plate: bolts down its edges, an access door under the number plate
        g = _first(_hub_bolt(abs(y) - 0.72, _along(z, 0.7, 0.1), texel) if z < 1.0 else None,
                   _hub_seam(max(abs(y) - 0.26, abs(z - 0.93) - 0.17), texel, -1))
    elif part == 0 and abs(n.y) > 0.6 and n.z > 0.3:  # the upper hull's sloped sides
        g = _first(_hub_seam(x + 0.85, texel), _hub_seam(x - 1.02, texel))
        if g is None and 1.2 < x < 1.7 and 1.1 < z < 1.2:  # a stencil
            k = int((x - 1.2) / 0.06)
            if k % 2 == 0 or k == 5:
                g = STENCIL_G
    elif part == 0 and abs(n.y) > 0.9 and abs(abs(y) - 1.32) < 0.01:  # the fenders' edges
        g = _hub_bolt(_along(x, -2.3, 0.18), z - 1.01, texel)
    elif part == 2:
        if n.z > 0.9 and abs(z - 1.94) < 0.01:  # the roof (tanks.SPECS tank_lynx: deck + turret_h): a bolt ring round each hatch
            for hy, r, m in ((0.32, 0.268, 14), (-0.32, 0.228, 12)):
                dx, dy = p.x + 0.22, y - hy
                a = math.atan2(dy, dx)
                g = g or _hub_bolt(_along(a, math.pi / m, math.tau / m) * r, math.hypot(dx, dy) - r, texel)
        elif abs(n.z) < 0.5 and abs(y) > 0.7 and 1.42 < z < 1.86:  # the long sides: a weld at the plate join
            g = _hub_weld(p.x + 0.38, texel)
    return NONE_G if g is None else g


def _mortar_hub_marks(p, n, part, texel):
    """The Beetle's hub model's G (#201): the near model's markings (_mortar_marks) on the same places in the hub's tones, without what is modelled now
    (the walls' stakes, the tailgate's latches, the hood's lid); and what the near mask has no room for: the roof hatch round the number and
    the insignia with its bolts, bolts down the doors and along the bed's edge, planks and scuffs on the bed's floor, a weld at the roof's front."""
    x, y, z, ay = p.x, p.y, p.z, abs(p.y)
    deck, (x0, x1, wh, wy) = MORT_DECK, MORT_WALL
    if part == 0 and n.z > 0.95 and z > 2.49 and 1.0 < x < 1.92:  # the roof: the hatch
        d = max(abs(x - 1.44) - 0.32, ay - 0.86)
        return _first(_hub_seam(d, texel), _hub_bolt(_along(y, 0.0, 0.16), x - 1.86, texel) if ay < 0.95 else None, NONE_G)
    if part == 0 and abs(n.y) > 0.6 and 1.0 < x < 1.95 and z > 1.27:  # the doors
        d = max(abs(x - 1.47) - 0.4, abs(z - 1.8) - 0.5)
        return _first(_hub_seam(d, texel), _hub_bolt(_along(z, 1.33, 0.12), x - 1.91, texel), NONE_G)
    if part == 0 and n.z > 0.85 and n.x > 0.05 and 2.42 < x < 2.86 and z < 2.0:  # the hood round its lid
        if _chevron(x - 2.61, y + 0.5, half=0.24, depth=0.12) and ay < 0.36:
            return SIGN_G
        return _first(_hub_bolt(_along(x, 2.5, 0.11), ay - 0.92, texel), _hub_seam(ay - 0.8, texel), NONE_G)
    if part == 0 and n.z > 0.9 and abs(z - deck) < 0.02 and x0 < x < x1:  # the bed's floor: planks along it, two seams across
        return _first(*(_hub_seam(x - sx, texel, 0) for sx in (-1.62, -0.84, 0.72)), _hub_seam(_along(y, 0.0, 0.2), texel * 0.6, 0),
                      _hub_bolt(_along(y, 0.1, 0.2), abs(abs(x + 0.45) - 1.24), texel), NONE_G)
    if part == 0 and abs(n.y) > 0.9 and abs(ay - wy) < 0.01 and x0 < x < x1 and z > 1.27:  # the walls' outer sides
        if z > deck:
            return _first(_hub_seam(z - (deck + 0.035), texel), _hub_bolt(_along(x, -2.25, 0.276), z - 1.72, texel), NONE_G)
        return _first(_hub_bolt(_along(x, -2.25, 0.184), z - 1.315, texel), NONE_G)
    if part == 0 and n.x < -0.9 and x < x0 - 0.06 and z > deck - 0.03:  # the tailgate
        return _first(_hub_seam(max(ay - 1.05, abs(z - 1.57) - 0.16), texel), _hub_bolt(_along(y, 0.0, 0.21), z - 1.755, texel), NONE_G)
    if part == 2 and abs(n.z) < 0.5 and z < deck + 0.08:  # the turntable's band: bolts every 15 degrees
        a = math.atan2(y, x)
        return _first(_hub_bolt(_along(a, 0.0, math.pi / 12) * 0.67, z - (deck + 0.04), texel * 0.8), NONE_G)
    if part == 2 and n.z > 0.9 and z < deck + 0.11:  # its top: a seam, bolts round it
        r, a = math.hypot(x, y), math.atan2(y, x)
        return _first(_hub_seam(r - 0.5, texel), _hub_bolt(_along(a, 0.0, math.pi / 10) * 0.56, r - 0.56, texel), NONE_G)
    g = _mortar_marks(p, n, part, texel)
    return {RIM_G: HUB_SEAM_G, LINE_G: HUB_SEAM_G, EDGE_G: HUB_LIT_G}.get(g, g)


HUB_MARKS = {"tank_heavy": _heavy_hub_marks, "tank_light": _light_hub_marks, "tank_lynx": _lynx_hub_marks, "tank_mortar": _mortar_hub_marks}  # the hub models' G painters (tanks.HUB_KINDS)
MARKS = {"tank_heavy": _heavy_marks, "tank_light": _light_marks, "tank_salvage": _salvage_marks, 
         "tank_mortar": _mortar_marks, "tank_lynx": _lynx_marks, "tank_artillery": _arty_marks}


def _sharp_edges(geo):
    """Per face, the segments (a, b) of its edges that are sharp convex edges (the neighbour turns
    away by more than 35 degrees) or open."""
    fn = [_face_normal(geo, i) for i in range(len(geo.f))]
    cen = [sum((geo.v[k] for k in f), Vector((0.0, 0.0, 0.0))) / 3.0 for f in geo.f]
    edges = {}
    for i, f in enumerate(geo.f):
        for j in range(3):
            a, b = _key(geo.v[f[j]]), _key(geo.v[f[(j + 1) % 3]])
            edges.setdefault((min(a, b), max(a, b)), []).append(i)
    out = []
    cos_lim = math.cos(math.radians(35.0))
    for i, f in enumerate(geo.f):
        segs = []
        for j in range(3):
            pa, pb = geo.v[f[j]], geo.v[f[(j + 1) % 3]]
            a, b = _key(pa), _key(pb)
            others = [o for o in edges[(min(a, b), max(a, b))] if o != i]
            sharp = not others or any(fn[o].dot(fn[i]) < cos_lim and (cen[o] - cen[i]).dot(fn[i]) < 1e-6 for o in others)
            if sharp:
                segs.append((pa, pb))
        out.append(segs)
    return out


def _seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(1e-12, ab.dot(ab))))
    return (p - (a + ab * t)).length


CHIP_R = 0.075  # metres: the largest chip's reach from an edge (two texels near)
CHIP_B, STREAK_B = 210, 70


# Per kind (the buildings): (the chips' largest reach from an edge in metres, B's scale); a kind not listed: (CHIP_R, 1)
WEAR = {}


def _chip(p, segs, reach=CHIP_R):
    """1 where paint is chipped off at `p`: within a hash-noise radius (0 to `reach`, CHIP_R) of a sharp edge."""
    d = min((_seg_dist(p, a, b) for a, b in segs), default=1e9)
    if d >= reach:
        return 0.0
    return 1.0 if d < reach * kit.smooth(0.45, 0.85, kit.vnoise(p, 6.0, 301)) else 0.0


def _wear(p, n, segs, part, nmode, step, reach=CHIP_R):
    """B: chipped paint along sharp edges and faint streaks down the vertical faces. The chips'
    coverage is supersampled 4 x 4 where a chip's edge crosses the texel (`step`: the 3D steps of
    one pixel), so they come out as soft round flakes, not texel squares. Bevel bands (nmode
    "soft": 4-9 cm, a few texels) take no chips of their own; the faces beside them do."""
    if part in DEAD_PARTS:
        return 0
    chip = 0.0
    if segs and nmode != "soft":
        chip = _chip(p, segs, reach)
        if step is not None:
            dx, dy = step
            corners = [_chip(p + dx * sx + dy * sy, segs, reach) for sx, sy in ((-0.5, -0.5), (0.5, -0.5), (-0.5, 0.5), (0.5, 0.5))]
            if any(c != chip for c in corners):
                offs = [(k + 0.5) / 4.0 - 0.5 for k in range(4)]
                chip = sum(_chip(p + dx * sx + dy * sy, segs, reach) for sx in offs for sy in offs) / 16.0
    streak = 0.0
    if abs(n.z) < 0.35:
        q = Vector((p.x * 5.0, p.y * 5.0, p.z * 0.7))
        streak = kit.smooth(0.66, 0.82, kit.vnoise(q, 1.0, 307)) * kit.smooth(0.5, 1.5, p.z)
    return int(round(max(CHIP_B * chip, STREAK_B * streak)))


def keep_faces(geo, keep):
    """Leave only the faces `keep` (indices) of `geo` and the vertices they use. Returns how many faces went."""
    gone = len(geo.f) - len(keep)
    for name, per in (("f", 1), ("shader", 1), ("nmode", 1), ("cid", 1), ("uv", 3), ("uv2", 3)):
        old = getattr(geo, name)
        setattr(geo, name, [old[i * per + k] for i in keep for k in range(per)])
    used = sorted({k for f in geo.f for k in f})
    new = {k: i for i, k in enumerate(used)}
    geo.v, geo.part = [geo.v[k] for k in used], [geo.part[k] for k in used]
    geo.f = [tuple(new[k] for k in f) for f in geo.f]
    return gone


def cull_buried(geo, reach=0.35, below=-2.0):
    """Drop the faces no one can ever see: every ray from several points of the face hits the same node within `reach` (a box's foot in
    the slab it stands on, a pipe's end in a wall). Sculta's parts are closed, so there are many. Faces whose normal points down past
    `below` go too (a far model: the camera always looks down). Returns how many went."""
    from mathutils.bvhtree import BVHTree
    bvh = BVHTree.FromPolygons(geo.v, geo.f, all_triangles=True)
    keep = []
    dirs = kit._ao_dirs()
    for i, f in enumerate(geo.f):
        n = _face_normal(geo, i)
        if n.z < below:
            continue
        rot = n.to_track_quat("Z", "Y").to_matrix()
        p = [geo.v[k] for k in f]
        c = (p[0] + p[1] + p[2]) / 3.0
        spots = [c] + [c.lerp(q, t) for q in p for t in (0.5, 0.96)] + [p[a].lerp(p[(a + 1) % 3], 0.5).lerp(c, 0.04) for a in range(3)]
        seen = any(bvh.ray_cast(s + n * 0.004, rot @ d, reach)[0] is None for s in spots for d in dirs[::2])
        if seen:
            keep.append(i)
    return keep_faces(geo, keep)


# ---------------------------------------------------------------------------
# Bake
# ---------------------------------------------------------------------------


def _texel_size(geos):
    """Metres per texel of unwrapped `geos`: 1 / the common scale unwrap chose."""
    return geos[0].mask_texel


LEVELS = (0, 128, 255)  # R of the three camo zones


def _camo_r(p, kind, step):
    """R at a texel centred on `p`: its zone's level, or where a zone border crosses the texel
    (`step`: the 3D steps of one pixel right and down) the mean level of 4 x 4 samples over it, so
    the shader's thresholds at 0.25 and 0.75 draw the border as a clean curve between texels."""
    z = camo_zone(p, kind)
    if step is None:
        return LEVELS[z]
    dx, dy = step
    if all(camo_zone(p + dx * sx + dy * sy, kind) == z for sx, sy in ((-0.5, -0.5), (0.5, -0.5), (-0.5, 0.5), (0.5, 0.5))):
        return LEVELS[z]
    offs = [(k + 0.5) / 4.0 - 0.5 for k in range(4)]
    zones = [camo_zone(p + dx * sx + dy * sy, kind) for sx in offs for sy in offs]
    if 0 in zones and 2 in zones:
        # base and third tone meet here (the bands touch every way since #111): a mean would read as the second
        # tone's hairline, so the texel takes the zone most of its samples are in (a one-texel step, no line)
        return LEVELS[max((0, 1, 2), key=lambda k: (zones.count(k), -k))]
    return int(round(sum(LEVELS[zz] for zz in zones) / 16.0))


def _steps(geo, i, q):
    """The 3D steps of one pixel right and one down on face i (its corners at pixels q)."""
    a, b, c = (geo.v[k] for k in geo.f[i])
    m00, m01 = q[1][0] - q[0][0], q[2][0] - q[0][0]
    m10, m11 = q[1][1] - q[0][1], q[2][1] - q[0][1]
    det = m00 * m11 - m01 * m10
    if abs(det) < 1e-12:
        return None
    e1, e2 = b - a, c - a
    return (e1 * (m11 / det) + e2 * (-m10 / det), e1 * (-m01 / det) + e2 * (m00 / det))


def _salvage_zone(p, part):
    """The Mule's tone zones (#111, #241): the crane and the arms (parts 2 and 3) muted yellow (2), the load bed steel grey (1), the rest olive (0)."""
    if part in (2, 3):
        return 2
    return 1 if p.x < 0.955 and 1.14 < p.z < 1.45 and p.x > -3.085 else 0


ZONES = {"tank_salvage": _salvage_zone}
PLATE_R = {}  # #111: kinds whose number plates lie on a board of another tone


def _texel(geo, i, w, sharp, kind, marks, texel, step=None):
    a, b, c = (geo.v[k] for k in geo.f[i])
    p = a * w[0] + b * w[1] + c * w[2]
    n = _face_normal(geo, i)
    part = int(round(geo.part[geo.f[i][0]]))
    logo = geo.nmode[i] == "plate" and geo.uv2[3 * i][0] >= 4.0
    if geo.nmode[i] == "plate" and not logo:  # the number plate: plain paint (PLATE_R's tone), no markings or wear under the digits
        return (PLATE_R.get(kind, 0), NONE_G, 0), p
    if kind in ZONES:
        r = LEVELS[ZONES[kind](p, part)]
    else:
        r = 0 if part == MARKED_PART or kind in NO_CAMO else _camo_r(p, kind, step)
    if logo:  # #111: a logo plate is a decal: the face's own camo under it (the shader discards round the emblem)
        return (r, NONE_G, 0), p
    g = marks(p, n, part, texel) if marks else NONE_G
    if kind in WEAR:  # the buildings: their own chip reach, B scaled
        reach, scale = WEAR[kind]
        bl = int(round(scale * _wear(p, n, sharp[i], part, geo.nmode[i], step, reach)))
    else:
        bl = _wear(p, n, sharp[i], part, geo.nmode[i], step)
    return (r, g, bl), p


def _raster(geos, kind, size, img, owner, marks=None):
    """Write every texel whose centre lies in a UV triangle of `geos`; then each triangle too
    small to cover a texel centre writes the texel under its centroid if no face holds it yet.
    Returns the number of texels two faces claim at points more than 2 cm apart (an overlap:
    unwrap splits folds, so 0)."""
    if not geos:  # a hub mask has no far model
        return 0
    marks = MARKS.get(kind) if marks is None else marks
    texel = _texel_size(geos)
    print("paint_mask: %s, %.1f mm a texel" % (kind, 1000.0 * texel))
    clashes = 0
    small = []
    for gi, geo in enumerate(geos):
        sharp = _sharp_edges(geo)
        for i, f in enumerate(geo.f):
            if _dead(geo, i):
                continue
            q = _pixels(geo, i, size)
            hits = _texels(q, size)
            step = _steps(geo, i, q)
            if not hits:
                cx, cy = sum(t[0] for t in q) / 3.0, sum(t[1] for t in q) / 3.0
                small.append((geo, i, sharp, min(size - 1, int(cx)), min(size - 1, int(cy))))
            for x, y, w in hits:
                val, p = _texel(geo, i, w, sharp, kind, marks, texel, step)
                o = y * size + x
                if owner[o] is None:
                    owner[o] = p
                    img[o] = val
                elif (owner[o] - p).length > 0.02:
                    clashes += 1
    for geo, i, sharp, x, y in small:
        o = y * size + x
        if owner[o] is None:
            img[o], owner[o] = _texel(geo, i, (1 / 3, 1 / 3, 1 / 3), sharp, kind, marks, texel)
    return clashes


def _dilate(img, owner, size, passes):
    filled = [o is not None for o in owner]
    for _ in range(passes):
        grow = []
        for o in range(size * size):
            if filled[o]:
                continue
            x, y = o % size, o // size
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < size and 0 <= ny < size and filled[ny * size + nx]:
                    grow.append((o, img[ny * size + nx]))
                    break
        for o, val in grow:
            img[o] = val
            filled[o] = True


def bake_mask(near, far, kind, path, size=SIZE, marks=None, far3=()):
    """Rasterise every UV triangle of `near` and `far` (lists of Geo, already unwrapped into
    NEAR_REGION and FAR_REGION) and write the mask PNG (RGB, opaque) to `path`. Returns the image
    as a list of (r, g, b) per texel, rows from the top. A hub mask (#196): `near` the hub model unwrapped into
    HUB_REGION, `far` empty, `size` 1024 and `marks` its own G painter (HUB_MARKS); the camo is `kind`'s, so it matches
    the near model's. `far3` (#238, a model with an lod3): its geos, unwrapped into their own half of the far region (split_far)."""
    img = [EMPTY] * (size * size)
    owner = [None] * (size * size)
    nowhere = Vector((1e6, 1e6, 1e6))
    for geos in (near, far, far3):  # the tracks' and metal's block: neutral, kept out of the dilation
        for geo in geos:
            for i, f in enumerate(geo.f):
                if _dead(geo, i):
                    u, v = geo.uv[3 * i]
                    cx, cy = int(round(u * size)), int(round((1.0 - v) * size))
                    for y in range(cy - DEAD_BLOCK // 2, cy + DEAD_BLOCK // 2):
                        for x in range(cx - DEAD_BLOCK // 2, cx + DEAD_BLOCK // 2):
                            owner[y * size + x] = nowhere
                    break
    clashes = _raster(near, kind, size, img, owner, marks) + _raster(far, kind, size, img, owner, marks) + (_raster(far3, kind, size, img, owner, marks) if far3 else 0)
    if clashes:
        raise SystemExit("paint_mask: %d texels claimed by two faces (%s): islands overlap" % (clashes, kind))
    _dilate(img, owner, size, DILATE)
    write_png(path, size, size, img, channels=3)
    return img


# ---------------------------------------------------------------------------
# PNG
# ---------------------------------------------------------------------------


def _chunk(kind, data):
    body = kind + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)


def write_png(path, width, height, pixels, channels=4):
    """An 8-bit PNG (RGBA, RGB with channels=3, greyscale with channels=1) of `pixels` (a tuple per
    texel, rows from the top), each row filtered with Sub, deflated at level 9; no other chunks."""
    raw = bytearray()
    for y in range(height):
        raw.append(1)
        prev = (0,) * channels
        for x in range(width):
            px = pixels[y * width + x]
            for c in range(channels):
                raw.append((px[c] - prev[c]) & 0xFF)
            prev = px
    ihdr = struct.pack(">IIBBBBB", width, height, 8, {4: 6, 3: 2, 1: 0}[channels], 0, 0, 0)
    data = b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + _chunk(b"IEND", b"")
    with open(path, "wb") as fh:
        fh.write(data)


def write_preview(path, img, size=SIZE):
    """The mask's three channels side by side for a look (RGB, 2 x 2: R camo, G markings, B wear,
    the fourth quarter black), each as grey."""
    out = [(0, 0, 0)] * (4 * size * size)
    for y in range(size):
        for x in range(size):
            r, g, b = img[y * size + x][:3]
            for k, v in enumerate((r, g, b)):
                ox, oy = (k % 2) * size, (k // 2) * size
                out[(oy + y) * 2 * size + ox + x] = (v, v, v)
    write_png(path, 2 * size, 2 * size, out, channels=3)


# ---------------------------------------------------------------------------
# The unit numbers' digit atlas (Task 9)
# ---------------------------------------------------------------------------

# assets/models/units/_shared/digits_lod1.png: 256 x 32, one channel (greyscale), the stencil digits 0-9 left to
# right in cells DIGIT_CELL px wide (not whole pixels: the shader samples (digit + fract(u)) / 10);
# 255 ink, 0 none. Drawn upright as an image: the game uploads it flipped (flipY), so the plate's
# v = 0 (its bottom edge, TEXCOORD_1) reads the bottom row. Each glyph is strokes of STROKE px
# (segments and elliptic arcs, round ends) in the cell's pixel frame (x right, y down), minus the
# stencil's bridges (on the 0 and the 8: gaps top and bottom of the counters; on the other digits
# they read as smudges at this size), anti-aliased by 4 x 4 samples a texel.
# Margins of at least 3 px on every side keep linear filtering and the mips from mixing cells.
DIGITS_SIZE = (256, 32)
DIGIT_CELL = DIGITS_SIZE[0] / 10.0
STROKE = 5.0  # #111: bolder and larger than the three-digit plates' 4 px, so a big tactical number reads at play zoom
_DL, _DR, _DT, _DB = 6.4, 19.2, 4.6, 27.4  # the glyph box: stroke centres, in a cell's pixels
_DM = (_DT + _DB) / 2.0
_DCX = (_DL + _DR) / 2.0


def _arc(cx, cy, rx, ry, a0, a1, n=14):
    """Points on an ellipse from angle a0 to a1 (degrees, 0 right, 90 up: y down in the image)."""
    return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy - ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def _glyphs():
    """Per digit: (polylines, bridges); a bridge is a box (x0, y0, x1, y1) cut out of the ink."""
    L, R, T, B, M, C = _DL, _DR, _DT, _DB, _DM, _DCX
    rx = (R - L) / 2.0
    g = {}
    # 0: a stadium, bridged top and bottom
    g[0] = ([_arc(C, T + rx, rx, rx, 0, 180) + _arc(C, B - rx, rx, rx, 180, 360) + [(R, T + rx)]],
            [(C - 1.1, 0, C + 1.1, T + 3.5), (C - 1.1, B - 3.5, C + 1.1, 32)])
    # 1: a stem, a flag and a foot
    g[1] = ([[(C - 4.2, T + 4.6), (C + 0.8, T), (C + 0.8, B)], [(C - 4.4, B), (C + 5.6, B)]], [])
    # 2: a hook, a diagonal and a base
    g[2] = ([_arc(C, T + 5.8, rx, 5.8, 165, -25) + [(L, B), (R + 0.3, B)]], [])
    # 3: two bowls meeting at the middle, the top one a little narrower
    g[3] = ([_arc(C - 0.3, T + (M - T) / 2.0, rx - 0.4, (M - T) / 2.0, 155, -90),
             _arc(C - 0.3, M + (B - M) / 2.0, rx + 0.2, (B - M) / 2.0, 90, -155), [(C - 3.6, M), (C - 0.3, M)]], [])
    # 4: a stem, a diagonal and the cross bar
    sx = R - 3.4
    g[4] = ([[(sx, B), (sx, T), (L, B - 7.0), (R + 0.6, B - 7.0)]], [])
    # 5: the top bar, the neck and a bowl
    by = M + (B - M) / 2.0 - 0.6
    g[5] = ([[(R, T), (L + 0.4, T), (L + 0.4, M - 1.4)] + _arc(C - 0.4, by, rx + 0.4, (B - by), 140, -150)], [])
    # 6: a bowl and the stroke falling into it from the top right
    bc = B - 6.6
    g[6] = ([_arc(C, bc, rx, 6.6, 0, 360, 24), [(R - 1.0, T)] + _arc(R - 1.0, bc, R - 1.0 - L, bc - T, 90, 180, 10)], [])
    # 7: the top bar and a diagonal
    g[7] = ([[(L, T), (R, T), (C - 1.6, B)]], [])
    # 8: two loops, the top one smaller, bridged top and bottom
    tr = (M - T) / 2.0 + 0.3
    g[8] = ([_arc(C, T + tr, rx - 0.8, tr, 0, 360, 24), _arc(C, B - (B - T - 2 * tr) / 2.0, rx, (B - T - 2 * tr) / 2.0, 0, 360, 24)],
            [(C - 1.1, 0, C + 1.1, T + 3.5), (C - 1.1, B - 3.5, C + 1.1, 32)])
    # 9: the 6 turned half round about the cell's centre
    w, h = DIGIT_CELL, float(DIGITS_SIZE[1])
    lines6, bridges6 = g[6]
    g[9] = ([[(w - x, h - y) for x, y in ln] for ln in lines6], [(w - x1, h - y1, w - x0, h - y0) for x0, y0, x1, y1 in bridges6])
    return g


def _seg_d2(px, py, a, b):
    ax, ay = a
    dx, dy = b[0] - ax, b[1] - ay
    ll = dx * dx + dy * dy
    t = 0.0 if ll == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / ll))
    ex, ey = px - ax - t * dx, py - ay - t * dy
    return ex * ex + ey * ey


def _inked(px, py, glyph):
    lines, bridges = glyph
    for x0, y0, x1, y1 in bridges:
        if x0 <= px <= x1 and y0 <= py <= y1:
            return False
    r2 = (STROKE / 2.0) ** 2
    for ln in lines:
        for a, b in zip(ln, ln[1:]):
            if _seg_d2(px, py, a, b) <= r2:
                return True
    return False


def bake_digits(path, scale=1):
    """Writes the digit atlas (DIGITS_SIZE, greyscale) to `path`; deterministic (no randomness, a
    hand-written PNG). Returns the texels (rows from the top). `scale` (#196): the atlas `scale` times larger each way
    (the hub screens' digits_lod0.png, 4: 1024 x 128), the same layout, glyphs and margins, every length times
    `scale`; 1 writes the match's atlas exactly as before."""
    width, height = DIGITS_SIZE[0] * scale, DIGITS_SIZE[1] * scale
    cell_w = DIGIT_CELL * scale
    glyphs = _glyphs()
    out = []
    for y in range(height):
        for x in range(width):
            cell = int((x + 0.5) // cell_w)
            left = cell * cell_w
            # the whole texels at least 3 px (times scale) inside the cell: a stroke's overshoot is cut flat there
            if x < math.ceil(left + 3.0 * scale) or x + 1 > math.floor(left + cell_w - 3.0 * scale):
                out.append((0,))
                continue
            n = 0
            for sy in range(4):
                for sx in range(4):
                    px, py = x + (sx + 0.5) / 4.0, y + (sy + 0.5) / 4.0
                    c = int(px // cell_w)
                    if c == cell and _inked((px - left) / scale, py / scale, glyphs[c]):
                        n += 1
            out.append((round(255 * n / 16.0),))
    write_png(path, width, height, out, channels=1)
    return out
