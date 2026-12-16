"""Shared helpers for hand-built island levels (levels/island_02/build.py; island_01 keeps its
own copies, so its rebuilds stay byte-identical). Pure functions of their arguments: outline
splines and masks, coast sections, waterline search, gentle bends in routes, and the tree
clean-up passes that follow the woods.
"""

import math

import numpy as np

from kit import landforms as lf
from level_lib import HEIGHT_CELL, TREES, distance_to


def curvy(points, seed, longest=34.0, amp=0.13, cap=7.0):
    """The points with a bend put into every stretch longer than `longest` metres: a midpoint
    pushed sideways by up to `amp` of the stretch (at most `cap` metres), its side by a fixed
    random draw."""
    r = lf.Rand(seed, "curvy")
    out = [tuple(map(float, points[0]))]
    for (ax, az), (bx, bz) in zip(points[:-1], points[1:]):
        L = math.hypot(bx - ax, bz - az)
        if L > longest:
            o = min(cap, amp * L) * r.uniform(0.55, 1.0) * (1 if r.random() < 0.5 else -1)
            out.append(((ax + bx) / 2.0 - (bz - az) / L * o, (az + bz) / 2.0 + (bx - ax) / L * o))
        out.append((float(bx), float(bz)))
    return out


def closed_spline(points, spacing=1.0):
    """A closed Catmull-Rom spline through the points, resampled every `spacing` metres:
    (N, 2), the first point not repeated at the end."""
    P = np.asarray(points, dtype=np.float64)
    n = len(P)
    t = np.linspace(0.0, 1.0, 48, endpoint=False)[:, None]
    parts = []
    for i in range(n):
        p0, p1, p2, p3 = P[(i - 1) % n], P[i], P[(i + 1) % n], P[(i + 2) % n]
        parts.append(0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                            + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t))
    dense = np.vstack(parts + [P[:1]])
    seg = np.hypot(*np.diff(dense, axis=0).T)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    m = int(math.ceil(cum[-1] / spacing))
    s = np.linspace(0.0, cum[-1], m, endpoint=False)
    return np.stack([np.interp(s, cum, dense[:, 0]), np.interp(s, cum, dense[:, 1])], axis=1)


def wander(loop, seed, slow=10.0, fast=3.5, slow_size=70.0, fast_size=22.0, keep=None):
    """The loop pushed in and out along its normal by a slow wander (`slow` metres at about
    `slow_size`) and a faster one (`fast` metres at about `fast_size`), so the coast never runs
    smooth for long. `keep` (x, z, r0, r1) holds the drawn shape within r0 of a point, fading
    in by r1."""
    seg = np.roll(loop, -1, axis=0) - np.roll(loop, 1, axis=0)
    seg /= np.maximum(np.hypot(seg[:, 0], seg[:, 1]), 1e-9)[:, None]
    normal = np.stack([seg[:, 1], -seg[:, 0]], axis=1)  # to the left of the walk: inland
    t = np.arange(len(loop), dtype=np.float64)
    r = lf.Rand(seed, "wander")
    n = len(loop)
    # Periodic along the loop: the noise is read on a circle, so the start meets the end.
    a = t / n * 2.0 * math.pi
    rad = n / (2.0 * math.pi)
    cx, cz = rad * np.cos(a), rad * np.sin(a)
    w = slow * np.tanh(lf.fbm(cx, cz, r.seed(), slow_size, 2) / 0.4) + fast * lf.fbm(cx, cz, r.seed(), fast_size, 2) / 0.4
    if keep is not None:
        kx, kz, r0, r1 = keep
        d = np.hypot(loop[:, 0] - kx, loop[:, 1] - kz)
        w *= np.clip((d - r0) / (r1 - r0), 0.0, 1.0)
    return loop + normal * w[:, None]


def land_mask(level, loop):
    """Nodes inside the closed loop (even-odd scanlines along x, one per node row)."""
    X, Z = level.grid_xz()
    xs = X[0]
    a = loop
    b = np.roll(loop, -1, axis=0)
    mask = np.zeros(level.height.shape, dtype=bool)
    for j in range(level.nz):
        z = level.min_z + j * HEIGHT_CELL
        cross = (a[:, 1] <= z) != (b[:, 1] <= z)
        if not cross.any():
            continue
        aa, bb = a[cross], b[cross]
        xc = np.sort(aa[:, 0] + (z - aa[:, 1]) * (bb[:, 0] - aa[:, 0]) / (bb[:, 1] - aa[:, 1]))
        for k in range(0, len(xc) - 1, 2):
            mask[j] |= (xs >= xc[k]) & (xs < xc[k + 1])
    return mask


def signed_distance(level, mask, cap=60.0):
    """Metres to the outline, positive on land (capped at `cap`)."""
    return np.where(mask, distance_to(~mask, HEIGHT_CELL, cap), -distance_to(mask, HEIGHT_CELL, cap))


def section(loop, start, end, step=6.0):
    """The outline from the point nearest `start` to the point nearest `end`, in loop order,
    every `step` metres."""
    i0 = int(np.argmin(np.hypot(loop[:, 0] - start[0], loop[:, 1] - start[1])))
    i1 = int(np.argmin(np.hypot(loop[:, 0] - end[0], loop[:, 1] - end[1])))
    idx = np.arange(i0, i1 + 1) if i1 >= i0 else np.concatenate([np.arange(i0, len(loop)), np.arange(0, i1 + 1)])
    k = max(1, int(round(step)))
    pts = loop[idx][::k]
    if (idx[-1] - idx[0]) % k:
        pts = np.vstack([pts, loop[idx[-1]][None]])
    return [tuple(map(float, p)) for p in pts]


def waterline(level, x, z, dx, dz, reach=120.0):
    """The first point from (x, z) along (dx, dz) where the ground drops below the water."""
    l = math.hypot(dx, dz)
    dx, dz = dx / l, dz / l
    for k in range(int(reach / 0.25)):
        px, pz = x + dx * k * 0.25, z + dz * k * 0.25
        if not level.inside(px, pz):
            break
        if level.sample_height(px, pz) <= 0.0:
            return px, pz
    raise ValueError(f"no water within {reach} m of ({x}, {z}) towards ({dx:.2f}, {dz:.2f})")


def drop_misplaced_pines(level):
    """tree_group does not look at the ground: trees (pines and palms) that ended up at the waterline (below
    0.8 m), in mud, on slopes steeper than tangent 0.9 or inside a rock, massif, cliff piece
    or hut are taken out."""
    g = np.clip(level.ground, 0.0, None)
    mud = g[..., 4] / np.maximum(g.sum(axis=2), 1e-12)
    gz, gx = np.gradient(level.height, HEIGHT_CELL)
    slope = np.hypot(gx, gz)
    solid = [c for p in level.props if p["blocks"] and not p["kind"].startswith(TREES) for c in lf._footprint(p)]
    keep = []
    for p in level.props:
        if p["kind"].startswith(TREES):
            j = min(level.nz - 1, max(0, int(round((p["z"] - level.min_z) / HEIGHT_CELL))))
            i = min(level.nx - 1, max(0, int(round((p["x"] - level.min_x) / HEIGHT_CELL))))
            if (level.sample_height(p["x"], p["z"]) < 0.8 or mud[j, i] > 0.3 or slope[j, i] > 0.9
                    or any((p["x"] - cx) ** 2 + (p["z"] - cz) ** 2 < (cr + 0.5) ** 2 for cx, cz, cr in solid)):
                continue
        keep.append(p)
    level.props = keep


def thin_trunks(level, gap):
    """Where two groups of a wood meet, a later tree closer than `gap` to an earlier one is
    taken out (the groups do not see each other's trees)."""
    kept, pines = [], []
    for p in level.props:
        if p["kind"].startswith(TREES):
            if any((p["x"] - q["x"]) ** 2 + (p["z"] - q["z"]) ** 2 < gap * gap for q in pines):
                continue
            pines.append(p)
        kept.append(p)
    level.props = kept


def clear_routes(level, margin):
    """Blocking trees whose trunk stands within `margin` metres of a path's centre line are
    taken out (a tree at the tread's edge would close the path to a 1.9 m tank)."""
    lines = [line for _, line in level.path_checks]
    keep = []
    for p in level.props:
        if p["blocks"] and p["kind"].startswith(TREES):
            if any(np.hypot(line[:, 0] - p["x"], line[:, 1] - p["z"]).min() < margin + p["radius"] for line in lines):
                continue
        keep.append(p)
    level.props = keep


def max_grade(level, line, run=4.0):
    """The steepest climb along a centre line (points about a metre apart) over `run` metres
    of it, on the current height grid."""
    P = np.asarray(line, dtype=np.float64)
    seg = np.hypot(*np.diff(P, axis=0).T)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    s = np.arange(0.0, cum[-1] + 1e-9, 0.5)
    xs, zs = np.interp(s, cum, P[:, 0]), np.interp(s, cum, P[:, 1])
    h = np.array([level.sample_height(float(x), float(z)) for x, z in zip(xs, zs)])
    k = int(round(run / 0.5))
    if len(h) <= k:
        return 0.0
    return float(np.max(np.abs(h[k:] - h[:-k])) / run)
