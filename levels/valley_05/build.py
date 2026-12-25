#!/usr/bin/env python3
"""valley_05: the middle of valley_01 as a small valley (issue #500).

    python3 levels/valley_05/build.py

Not a Blender script: it reads the exported files of levels/valley_01 (and never writes there) and cuts 252 x 210 m out of them, round the
shot-up village and its three crossings, in valley_01's own coordinates. Then:
  rim       valley_01's own rock wall, moved in to the new edge (its river ends too), over a strip of RIM metres
  bases     150 m apart, as on valley_04, on levelled pads
  roads     fade out before the wall they no longer pass
  props     the houses, rocks and trees that stood there, in the kinds valley_04 has already (no new model, no tuft, no puddle), and PLACED
  light     the sun's shadow of the ground (bake.png R and B) worked out again; the sky's share (G) is valley_01's
The same input gives the same bytes. After a change: the far bakes of both sides again (tools/textures/bake_ground_far.mjs), then
write_sizes.mjs. Needs numpy and Pillow, as the far bake does.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image

HERE, OLD = Path(__file__).resolve().parent, Path(__file__).resolve().parents[1] / "valley_01"
CELL = 0.5
X0, Z0, W, D = 114, 35, 252, 210                 # the cut, metres of valley_01
BASES = [("bay", 165, 145), ("massif", 315, 149)]  # west, east
PAD_Y = [3.3, 3.6]
MIDDLE_Z = (85, 110), (175, 200)                 # the land between the HQs, from full height to levelled
PAD, PAD_FADE = (27, 25), 16                      # half the level ground round an HQ, and the metres it runs out over
RIM, RIM_FADE = 8.0, 9.0                          # metres of old wall moved in, and the metres they blend over
NORTH_X, SOUTH_X = -15, -5                        # where valley_01's edge meets the riverbed, against where the cut does
ROAD_OUT = (14.0, 30.0)                           # metres from the edge where a road is gone, and where it is whole
GRASS, DRY, EARTH, PATH, MUD, SAND, WET, ROCK = range(8)

# What stands where valley_01 had nothing, or something else: (kind, x, z, turn, scale). Rocks and trees give the flanks shelter.
PLACED = [
    # west: a row of rocks before the south road, a tor and the northernmost house over the north road
    ("rock_tor_c", 224, 186, 1.4, 0.85), ("rock_tor_c", 222, 199, 2.6, 0.9), ("rock_tor_c", 233, 92, 2.0, 0.8),
    # east: rocks on the bank by the north ford, a ruined farm by the south one
    ("rock_tor_c", 266, 92, 0.9, 0.85), ("rock_tor_c", 264, 105, 2.2, 0.85), ("rock_tor_c", 269, 118, 0.3, 0.8),
    ("house_adobe_ruin", 267, 178, 1.5, 1), ("house_adobe_ruin", 268, 192, 0.2, 1),
    # what is left of the oasis, and green round the houses
    ("palm_a", 338, 53, 0.6, 1), ("palm_a", 346, 60, 2.2, 0.9), ("palm_a", 331, 47, 4.0, 0.95),
    ("bush_b", 208, 121, 0.4, 1.1), ("bush_b", 241, 177, 2.0, 1), ("bush_b", 275, 172, 1.0, 0.9), ("bush_b", 245, 101, 3.0, 1),
]
MOVED = {(244, 129): (238, 126), (242, 163): (234, 170), (236, 111): (238, 106)}  # the three houses on the bank stood in the west's favour (#500: 55.8 % to 52.2 %)
GONE = [(300, 80)]                                         # props of the cut that go, by (x, z) to the metre


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def read():
    meta = json.loads((OLD / "level.json").read_text())
    nx, nz = meta["height"]["nx"], meta["height"]["nz"]
    h = np.fromfile(OLD / "height.u16", "<u2").reshape(nz, nx) * meta["height"]["step"] + meta["height"]["min"]
    png = lambda f: np.asarray(Image.open(OLD / f).convert("RGBA")).astype(np.float64)
    return meta, h, np.concatenate([png("ground_a.png"), png("ground_b.png")], 2), png("bake.png")[..., 1], png("path_dir.png")


def main():
    meta, h0, g0, sky0, dir0 = read()
    ox, oz = meta["origin"]
    nx, nz = int(W / CELL) + 1, int(D / CELL) + 1
    x, z = np.meshgrid(X0 + np.arange(nx) * CELL, Z0 + np.arange(nz) * CELL)

    def at(a, px, pz):
        return a[np.clip(np.rint((pz - oz) / CELL).astype(int), 0, a.shape[0] - 1), np.clip(np.rint((px - ox) / CELL).astype(int), 0, a.shape[1] - 1)]

    h, g, sky = at(h0, x, z), at(g0, x, z).copy(), at(sky0, x, z)
    west, east, north, south = x - X0, X0 + W - x, z - Z0, Z0 + D - z
    edge = np.minimum(np.minimum(west, east), np.minimum(north, south))

    # The pads of the HQs.
    for (_, bx, bz), y in zip(BASES, PAD_Y):
        out = np.hypot(np.maximum(np.abs(x - bx) - PAD[0], 0), np.maximum(np.abs(z - bz) - PAD[1], 0))
        k = 1 - smooth(0, PAD_FADE, out)
        h = h * (1 - k) + (y + 0.12 * (h - y).clip(-1, 1)) * k

    # Fewer heights between the HQs: the hill the west one stood on, the bank before the east one, and a bed half as deep.
    mid = smooth(*MIDDLE_Z[0], z) * (1 - smooth(*MIDDLE_Z[1], z))
    h = np.where(h > 3.1, 3.1 + (h - 3.1) * (1 - 0.75 * mid), 3.1 - (3.1 - h) * (1 - 0.35 * mid))

    # Roads out of the valley fade; no pool is left (mud is slow, and water costs a phone).
    k = smooth(*ROAD_OUT, edge)
    gone = g[..., PATH] * (1 - k)
    g[..., PATH] -= gone
    g[..., EARTH] += gone
    g[..., EARTH] += g[..., MUD]
    g[..., MUD] = 0
    h = np.maximum(h, 0.75)  # above the water's level (0.3 m) everywhere

    # valley_01's wall, moved in: each edge takes the strip at the same distance from the old edge. Where two meet the higher one stands, and their paint mixes.
    ex, ez = ox + meta["size"][0], oz + meta["size"][1]
    strips = [(west, ox + west, z), (east, ex - east, z), (north, x + NORTH_X, oz + north), (south, x + SOUTH_X, ez - south)]
    land, total, wall_g, wall_s, near = h, np.zeros_like(h), np.zeros_like(g), np.zeros_like(sky), np.zeros_like(h)
    for d, px, pz in strips:
        k = 1 - smooth(RIM - RIM_FADE / 2, RIM + RIM_FADE, d)
        h = np.maximum(h, land * (1 - k) + np.maximum(at(h0, px, pz), land) * k)
        wall_g += at(g0, px, pz) * (k * k)[..., None]
        wall_s += at(sky0, px, pz) * k * k
        total += k * k
        near = np.maximum(near, k)
    some = np.maximum(total, 1e-9)
    g = g * (1 - near[..., None]) + wall_g / some[..., None] * near[..., None]
    sky = sky * (1 - near) + wall_s / some * near
    g[..., EARTH] += g[..., MUD]
    g[..., MUD] = 0

    # On the wall's top and in its corners nobody drives, whatever the old paint says.
    top = (edge < 4) | (np.minimum(west, east) + np.minimum(north, south) < 17)
    g[top] = 0
    g[top, ROCK] = 1

    # Whole weights that add up to 255.
    g = np.maximum(g, 0) / g.sum(2, keepdims=True) * 255
    whole = np.floor(g).astype(int)
    rest = 255 - whole.sum(2)
    order = np.argsort(-(g - whole), axis=2, kind="stable")
    rank = np.argsort(order, axis=2, kind="stable")
    whole += rank < rest[..., None]
    # Traces of a layer (under 5 %) go to the strongest one, and the rest in steps of 5: nobody sees it, and the masks are a third smaller to load.
    keep = np.where(whole < 13, 0, (whole + 2) // 5 * 5)
    first = keep.argmax(2)[..., None]
    np.put_along_axis(keep, first, np.take_along_axis(keep, first, 2) + 255 - keep.sum(2, keepdims=True), 2)
    whole = keep
    assert (whole.sum(2) == 255).all()

    lo = float(np.floor(h.min() * 100) / 100)
    u = np.rint((h - lo) / 0.01).astype("<u2")
    h = u * 0.01 + lo
    u.tofile(HERE / "height.u16")
    save = lambda a, name: Image.fromarray(a.astype(np.uint8), "RGBA").save(HERE / name, optimize=True)
    save(whole[..., :4], "ground_a.png")
    save(whole[..., 4:], "ground_b.png")
    sun, clear = light(h, meta["sun"])
    save(np.stack([sun, sky.round(), clear, np.full_like(sun, 255)], 2), "bake.png")
    Image.fromarray(np.full((D + 1, W + 1, 4), 255, np.uint8), "RGBA").save(HERE / "shore.png", optimize=True)  # no water
    dz, dx = Z0 - oz, X0 - ox
    save(dir0[dz:dz + D + 1, dx:dx + W + 1], "path_dir.png")

    def ground(px, pz):
        i, j = (px - X0) / CELL, (pz - Z0) / CELL
        a, b = int(i), int(j)
        s, t = i - a, j - b
        return float((h[b, a] * (1 - s) + h[b, a + 1] * s) * (1 - t) + (h[b + 1, a] * (1 - s) + h[b + 1, a + 1] * s) * t)

    props = things(meta, ground)
    (HERE / "props.json").write_text(json.dumps({"props": props}, separators=(",", ":")) + "\n")
    (HERE / "decals.json").write_text('{"decals":[]}\n')
    level = {
        **meta, "name": "valley_05", "origin": [X0, Z0], "size": [W, D],
        "height": {**meta["height"], "nx": nx, "nz": nz, "min": lo}, "ground": {**meta["ground"], "nx": nx, "nz": nz}, "bake": {**meta["bake"], "nx": nx, "nz": nz},
        "shore": {**meta["shore"], "nx": W + 1, "nz": D + 1}, "pathDir": {**meta["pathDir"], "nx": W + 1, "nz": D + 1},
        "bases": [{"kind": k, "x": bx, "z": bz, "startRadius": 12} for k, bx, bz in BASES], "view": [240, 140, 200],
        "field": {"minX": X0, "maxX": X0 + W, "minZ": Z0, "maxZ": Z0 + D}, "zoom": {"min": 50, "max": 270},
    }
    (HERE / "level.json").write_text(json.dumps(level, indent=2) + "\n")
    (_, ax, az), (_, bx, bz) = BASES
    sites = [{"side": s, "x": p[1], "z": p[2], "heading": round(float(np.arctan2((q := BASES[1 - s])[2] - p[2], q[1] - p[1])), 4)} for s, p in enumerate(BASES)]
    (HERE / "base_sites.json").write_text(json.dumps({"bases": sites}, indent=2) + "\n")
    print(f"{nx} x {nz}, {h.min():.2f} to {h.max():.2f} m, {len(props)} props, {sum(p['blocks'] for p in props)} block, {len({p['kind'] for p in props})} kinds")


def light(h, sun):
    """R: how much of the sun reaches the ground, B: metres above it at which the sun ray clears the land (0.1 m steps)."""
    flat = float(np.hypot(sun[0], sun[2]))
    sx, sz, rise = sun[0] / flat, sun[2] / flat, sun[1] / flat
    nz, nx = h.shape
    j, i = np.mgrid[0:nz, 0:nx].astype(float)
    over = np.full(h.shape, -9.0)
    for step in np.arange(1.0, 34.0 / CELL, 1.0):
        a, b = np.clip(i + sx * step, 0, nx - 1.001), np.clip(j + sz * step, 0, nz - 1.001)
        ia, jb = a.astype(int), b.astype(int)
        s, t = a - ia, b - jb
        there = (h[jb, ia] * (1 - s) + h[jb, ia + 1] * s) * (1 - t) + (h[jb + 1, ia] * (1 - s) + h[jb + 1, ia + 1] * s) * t
        over = np.maximum(over, there - h - rise * step * CELL)
    return (255 * (1 - smooth(-0.12, 0.25, over))).round(), np.clip(np.ceil(over.clip(0) * 10), 0, 255)


def things(meta, ground):
    like = {}
    for p in json.loads((HERE.parent / "valley_04" / "props.json").read_text())["props"]:
        like.setdefault(p["kind"], p)  # what a kind is (its footprint, does it block): as valley_04 ships it
    old = [p for p in json.loads((OLD / "props.json").read_text())["props"] if not p.get("detail")]
    as_kind = lambda k: "pine_tall_b" if k.startswith("pine") else "palm_a" if k.startswith("palm") else "rock_tor_c" if k.startswith("rock") else k
    wall = 12
    to = lambda p: MOVED.get((round(p["x"]), round(p["z"])), (p["x"], p["z"]))
    want = [(as_kind(p["kind"]), *to(p), p["rot"], p["scale"], p["tint"]) for p in old
            if X0 + wall < p["x"] < X0 + W - wall and Z0 + wall < p["z"] < Z0 + D - wall and (p.get("blocks") or p["kind"] == "rubble_a")
            and (round(p["x"]), round(p["z"])) not in GONE]
    want += [(*p, like[p[0]]["tint"]) for p in PLACED]
    out = []
    for kind, px, pz, turn, scale, tint in want:
        base = like[kind]
        p = {"id": len(out) + 1, "kind": kind, "x": round(px, 4), "y": round(ground(px, pz) - (0.4 if kind.startswith("rock") else 0.05), 4), "z": round(pz, 4), "rot": round(turn, 5),
             "scale": round(scale, 4), "tint": tint, "radius": round(base["radius"] / base["scale"] * scale, 4), "blocks": base["blocks"]}
        if "colliders" in base:
            p["colliders"] = [[round(v / base["scale"] * scale, 2) for v in c] for c in base["colliders"]]
        out.append(p)
    return out


if __name__ == "__main__":
    main()
