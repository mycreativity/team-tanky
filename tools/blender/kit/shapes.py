"""Shape blocks for the unit models (tanks.py): bevelled boxes, lofted shells, wheels, track runs
and tubes. Each adds triangles to a props.Geo and returns how many it added; the normal mode per
face does the smoothing (props.finalize). Use as a module (`import shapes`, then `shapes.tube`):
tanks.py has a `tube` of its own.

Conventions (props.py's): Blender Z-up, metres, every vertex gets the given `_PART`, faces the
given colour shader. The blocks leave the uvs at (0, 0); the paint step unwraps them.
"""

import math
import os
import sys

from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as kit  # noqa: E402

TRACK_THICK = 0.06  # belt thickness, outward from the path (m)
TRACK_PAD = 0.035  # how far a link's pad stands proud of the belt (m)
TRACK_PAD_SINK = 0.02  # how deep a pad reaches into the belt, so curves leave no gap (m)
TRACK_PAD_LEN = 0.55  # a pad's length as a share of the pitch
TRACK_PAD_WIDTH = 0.96  # a pad's width as a share of the belt's (its sides clear the belt's)


def _strip(geo, ra, rb, shader, nmodes, outward=None, closed=True):
    """Quads between two rows of vertex ids (ra[i], ra[i + 1], rb[i + 1], rb[i]), wound as given
    unless `outward[i]` (a vector per quad) says which way quad i faces. `nmodes[i]` per quad.
    The diagonal alternates, so a vertex gets the same weight from the quads either side of it
    (a smooth normal lies on the bisector)."""
    n = len(ra)
    count = 0
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        a, b, c, d = ra[i], ra[j], rb[j], rb[i]
        out = outward[i] if outward is not None else None
        nm = nmodes[i]
        if i % 2:
            geo.tri(a, b, d, shader, nm, outward=out)
            geo.tri(b, c, d, shader, nm, outward=out)
        else:
            geo.tri(a, b, c, shader, nm, outward=out)
            geo.tri(a, c, d, shader, nm, outward=out)
        count += 2
    return count


def _fan(geo, ring, centre, part, shader, outward):
    """A flat cap: triangles from the ring's vertex ids to a new vertex at `centre`."""
    ci = geo.vert(centre, part)
    n = len(ring)
    for i in range(n):
        geo.tri(ci, ring[i], ring[(i + 1) % n], shader, "flat", outward=outward)
    return n


def _basis(axis):
    """Two unit vectors at right angles to `axis` and to each other."""
    ax = Vector(axis).normalized()
    u = ax.orthogonal().normalized()
    return ax, u, ax.cross(u)


def _circle(centre, u, w, r, n):
    return [centre + (u * math.cos(math.tau * i / n) + w * math.sin(math.tau * i / n)) * r for i in range(n)]


def bevel_box(geo, centre, size, part, shader, bevel=0.06, rot=None):
    """A box of `size` around `centre` (turned by the Matrix `rot` about it) whose twelve edges
    are cut by one chamfer `bevel` wide: six flat faces at the full size, twelve edge bands and
    eight corner triangles with "soft" normals. 44 triangles."""
    h = [size[0] / 2, size[1] / 2, size[2] / 2]
    b = min(bevel, 0.45 * min(size))
    m = rot if rot is not None else Matrix.Identity(3)
    c = Vector(centre)
    ids = {}
    for s in ((sx, sy, sz) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)):
        for k in range(3):  # the corner's vertex on the face across axis k
            p = Vector([s[j] * (h[j] if j == k else h[j] - b) for j in range(3)])
            ids[s + (k,)] = geo.vert(c + m @ p, part)

    def corner(k, sk, j, sj, l, sl):
        s = [0, 0, 0]
        s[k], s[j], s[l] = sk, sj, sl
        return tuple(s)

    count = 0
    for k in range(3):
        j, l = (k + 1) % 3, (k + 2) % 3
        for sk in (-1, 1):  # face
            q = [ids[corner(k, sk, j, sj, l, sl) + (k,)] for sj, sl in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            geo.tri(q[0], q[1], q[2], shader, "flat", centre=c)
            geo.tri(q[0], q[2], q[3], shader, "flat", centre=c)
            count += 2
        for sj in (-1, 1):  # edge along axis k, between the faces across j and l
            for sl in (-1, 1):
                lo, hi = corner(k, -1, j, sj, l, sl), corner(k, 1, j, sj, l, sl)
                q = [ids[lo + (j,)], ids[lo + (l,)], ids[hi + (l,)], ids[hi + (j,)]]
                geo.tri(q[0], q[1], q[2], shader, "soft", centre=c)
                geo.tri(q[0], q[2], q[3], shader, "soft", centre=c)
                count += 2
    for s in sorted({key[:3] for key in ids}):  # corners
        geo.tri(ids[s + (0,)], ids[s + (1,)], ids[s + (2,)], shader, "soft", centre=c)
        count += 1
    return count


def loft(geo, sections, part, shader, close_ends=True, crease=None):
    """One shell through closed rings (`sections`, lists of Vector, the same count each, vertex i
    of one ring joined to vertex i of the next). `crease`: the ring-vertex indices whose
    lengthwise edges stay sharp; the faces either side of one are "flat", faces between two
    non-creased edges "round". None: every edge sharp. `close_ends` caps the first and last ring
    with flat fans (from their centroids, so a ring must be star-shaped around it)."""
    n = len(sections[0])
    if any(len(r) != n for r in sections):
        raise ValueError("loft: every section needs %d vertices" % n)
    rings = [[geo.vert(p, part) for p in r] for r in sections]
    if crease is None:
        nmodes = ["flat"] * n
    else:
        nmodes = ["flat" if i in crease or (i + 1) % n in crease else "round" for i in range(n)]
    # winding: (ra[i], ra[i + 1], rb[i + 1]) faces out when the rings turn counter-clockwise
    # about the loft's direction (summed over every ring, so a ring collapsed to a point or an
    # edge does not decide it)
    ring_n = Vector((0, 0, 0))
    for r in sections:
        for i in range(n):
            ring_n += Vector(r[i]).cross(Vector(r[(i + 1) % n]))
    ctr = [sum((Vector(p) for p in r), Vector((0, 0, 0))) / n for r in sections]
    along = ctr[-1] - ctr[0]
    flip = ring_n.dot(along) < 0.0
    count = 0
    for ra, rb in zip(rings, rings[1:]):
        count += _strip(geo, rb if flip else ra, ra if flip else rb, shader, nmodes)
    if close_ends:
        for r, c, sgn in ((sections[0], ctr[0], -1.0), (sections[-1], ctr[-1], 1.0)):
            count += _fan(geo, [geo.vert(p, part) for p in r], c, part, shader, along * sgn)
    return count


def wheel(geo, centre, axis, r, width, sides, part, shader, rim=0.7, hub=0.3, bolts=0, face_only=False):
    """A tyre or road wheel of radius `r` on an axle along `axis` through `centre`, `width` wide;
    `axis` points at the outer face. The tread is a band of "smooth" quads; the outer face is
    flat: the tyre's sidewall down to `rim` * r, a step in to the recessed wheel disc, and a hub
    (`hub` * r) standing halfway back out, with `bolts` studs round it. No inner face.
    `face_only` (far models): just the outer face, one flat disc of `sides` triangles."""
    ax, u, w = _basis(axis)
    c = Vector(centre)
    out_c = c + ax * (width / 2)
    depth = 0.25 * min(width, r)  # the disc's recess behind the outer face
    count = 0

    def ring(at, rho):
        return [geo.vert(p, part) for p in _circle(at, u, w, rho, sides)]

    def radial(i, inward=False):
        a = math.tau * (i + 0.5) / sides
        d = u * math.cos(a) + w * math.sin(a)
        return -d if inward else d

    if face_only:
        return _fan(geo, ring(out_c, r), out_c, part, shader, ax)
    tread_in, tread_out = ring(c - ax * (width / 2), r), ring(out_c, r)
    count += _strip(geo, tread_in, tread_out, shader, ["smooth"] * sides, [radial(i) for i in range(sides)])

    disc = out_c - ax * depth
    hub_face = out_c - ax * (depth * 0.5)
    tyre, rim_out = ring(out_c, r), ring(out_c, r * rim)
    rim_in, hub_lo = ring(disc, r * rim), ring(disc, r * hub)
    hub_hi = ring(hub_face, r * hub)
    flat = ["flat"] * sides
    count += _strip(geo, tyre, rim_out, shader, flat, [ax] * sides)  # sidewall
    count += _strip(geo, rim_out, rim_in, shader, flat, [radial(i, True) for i in range(sides)])  # step in
    count += _strip(geo, rim_in, hub_lo, shader, flat, [ax] * sides)  # wheel disc
    count += _strip(geo, hub_lo, hub_hi, shader, flat, [radial(i) for i in range(sides)])  # hub side
    count += _fan(geo, hub_hi, hub_face, part, shader, ax)  # hub face
    s = 0.05 * r  # bolt size
    for k in range(bolts):
        a = math.tau * k / bolts
        d = u * math.cos(a) + w * math.sin(a)
        t = d.cross(ax)
        at = hub_face + d * (r * hub * 0.62)
        sq = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        corners = [at + (d * x + t * y) * (s / 2) - ax * (s * 0.3) for x, y in sq]
        corners += [at + (d * x + t * y) * (s / 2) + ax * (s * 0.6) for x, y in sq]
        count += kit.add_box(geo, corners, part, shader)
    return count


def track_run(geo, path, width, pitch, part, shader, links=True, y=0.0, pads_below=None):
    """A track belt round the closed `path` ((x, z) points in the side plane, the belt's inner
    face), `width` wide and centred on `y`, TRACK_THICK thick outwards. With `links` the outer
    face carries a raised pad (a closed box, TRACK_PAD high) every `pitch` metres; without, it
    is a plain belt. `pads_below`: only the pads whose centre is below this z (the run that
    shows under the skirts); None: all round. Inner and outer faces "smooth" along the run, the
    side faces flat."""
    pts = [Vector((x, z)) for x, z in path]
    n = len(pts)
    area = sum(pts[i].x * pts[(i + 1) % n].y - pts[(i + 1) % n].x * pts[i].y for i in range(n))
    turn = 1.0 if area > 0.0 else -1.0
    edge_n = []
    for i in range(n):
        d = (pts[(i + 1) % n] - pts[i]).normalized()
        edge_n.append(Vector((d.y, -d.x)) * turn)  # outward
    outer = []
    for i in range(n):
        m = (edge_n[i - 1] + edge_n[i]).normalized()
        outer.append(pts[i] + m * (TRACK_THICK / max(0.3, m.dot(edge_n[i]))))
    y_l, y_r = y - width / 2, y + width / 2

    def row(ps, yy):
        return [geo.vert((p.x, yy, p.y), part) for p in ps]

    out3 = [Vector((e.x, 0.0, e.y)) for e in edge_n]
    smooth, flat = ["smooth"] * n, ["flat"] * n
    count = _strip(geo, row(outer, y_l), row(outer, y_r), shader, smooth, out3)
    count += _strip(geo, row(pts, y_l), row(pts, y_r), shader, smooth, [-e for e in out3])
    count += _strip(geo, row(pts, y_r), row(outer, y_r), shader, flat, [Vector((0, 1, 0))] * n)
    count += _strip(geo, row(pts, y_l), row(outer, y_l), shader, flat, [Vector((0, -1, 0))] * n)
    if not links:
        return count
    seg = [(outer[(i + 1) % n] - outer[i]).length for i in range(n)]
    total = sum(seg)
    pads = max(1, round(total / pitch))
    step = total / pads
    half = step * TRACK_PAD_LEN / 2
    i, start = 0, 0.0
    for k in range(pads):
        s = (k + 0.5) * step
        while start + seg[i] < s:
            start += seg[i]
            i += 1
        t2 = (outer[(i + 1) % n] - outer[i]).normalized()
        at = outer[i] + t2 * (s - start)
        if pads_below is not None and at.y >= pads_below:
            continue
        t = Vector((t2.x, 0.0, t2.y))
        nrm = out3[i]
        mid = Vector((at.x, y, at.y))
        sq = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        across = Vector((0.0, width / 2 * TRACK_PAD_WIDTH, 0.0))
        corners = [mid + t * (a * half) + across * b - nrm * TRACK_PAD_SINK for a, b in sq]
        corners += [mid + t * (a * half) + across * b + nrm * TRACK_PAD for a, b in sq]
        count += kit.add_box(geo, corners, part, shader)
    return count


def tube(geo, a, b, r, sides, part, shader):
    """A cylinder of radius `r` from `a` to `b` with "smooth" sides and flat caps (barrels, a mast)."""
    a, b = Vector(a), Vector(b)
    ax, u, w = _basis(b - a)
    lo = [geo.vert(p, part) for p in _circle(a, u, w, r, sides)]
    hi = [geo.vert(p, part) for p in _circle(b, u, w, r, sides)]
    radial = [u * math.cos(math.tau * (i + 0.5) / sides) + w * math.sin(math.tau * (i + 0.5) / sides) for i in range(sides)]
    count = _strip(geo, lo, hi, shader, ["smooth"] * sides, radial)
    count += _fan(geo, [geo.vert(p, part) for p in _circle(a, u, w, r, sides)], a, part, shader, -ax)
    count += _fan(geo, [geo.vert(p, part) for p in _circle(b, u, w, r, sides)], b, part, shader, ax)
    return count


def revolve(geo, base, axis, profile, sides, part, shader, cap_bottom=False, cap_top=True, phase=0.0):
    """A turned shape (a drum, a dome, a lamp, a hatch) about the line through `base` along `axis`:
    `profile` is the outline as (r, h) points, h along the axis from `base`, from the bottom up
    (and from the outside in across a top); a third element True makes the outline sharp there
    (a ring of its own each side, so a wall meets a roof at an edge). The bands are "smooth" round
    the axis and between points that are not sharp. `cap_bottom` / `cap_top` close the first / last
    ring with a flat fan (skip a cap that sits on something or on the axis, r = 0)."""
    ax, u, w = _basis(axis)
    b = Vector(base)
    if phase:
        u, w = u * math.cos(phase) + w * math.sin(phase), w * math.cos(phase) - u * math.sin(phase)
    pts = [(p[0], p[1], len(p) > 2 and p[2]) for p in profile]
    count = 0
    prev = None
    for k in range(len(pts) - 1):
        (r0, h0, sharp0), (r1, h1, _) = pts[k], pts[k + 1]
        if prev is None or sharp0:
            prev = [geo.vert(p, part) for p in _circle(b + ax * h0, u, w, r0, sides)]
        nxt = [geo.vert(p, part) for p in _circle(b + ax * h1, u, w, r1, sides)]
        dr, dh = r1 - r0, h1 - h0
        ln = math.hypot(dr, dh) or 1.0
        nr, nh = dh / ln, -dr / ln  # the outline's outward normal (r, h)
        out = []
        for i in range(sides):
            a = math.tau * (i + 0.5) / sides
            out.append((u * math.cos(a) + w * math.sin(a)) * nr + ax * nh)
        count += _strip(geo, prev, nxt, shader, ["smooth"] * sides, out)
        prev = nxt
    if cap_bottom and pts[0][0] > 0.0:
        c = b + ax * pts[0][1]
        count += _fan(geo, [geo.vert(p, part) for p in _circle(c, u, w, pts[0][0], sides)], c, part, shader, -ax)
    if cap_top and pts[-1][0] > 0.0:
        c = b + ax * pts[-1][1]
        count += _fan(geo, [geo.vert(p, part) for p in _circle(c, u, w, pts[-1][0], sides)], c, part, shader, ax)
    return count
