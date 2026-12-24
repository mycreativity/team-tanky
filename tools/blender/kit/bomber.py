"""The Condor (unit id bomber, #375): the truck with one large winged drone on a launch rail, from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/bomber.py -- \\
        [--no-render] [--hub | --match] [--save-blend shots/blend/bomber/NN-<step>.blend]

A module of its own beside tanks.py, in the way of uav.py (whose helpers it shares). Sculta makes the shapes, per level in
tools/sculta/units/bomber/lod<N>/ (lod2 and lod3: <part>_lod<N>): bomber_hull (the truck), bomber_rail (the launch rail with its saddles and
the cross beam), bomber_ram_cylinder and bomber_ram_rod (both sides' rams in one part each) and bomber_drone (at its own origin). This script
adds _PART (from the material's name, p<_PART>_<tone>), the baked occlusion, the number and logo plates, the camouflage and paint mask with
their UVs, the node tree and the export: assets/models/units/bomber/bomber_lod1.glb (near), _lod2.glb (medium) and _lod3.glb (far) with one
512 px mask, assets/ui/units/bomber.png, and the flying drone bomber_drone.glb: the near drone without its propeller's blades, on the same
place of the same mask, so it keeps its colours when it leaves the rail (src/render/drone_view.js draws it, with a disc for the propeller).
The hub model bomber_lod0.glb (the hangar's, with a 1024 px mask of its own) has the same nodes, pivots and outer box, from the parts in lod0/:
there the six wheels are a part of their own (bomber_wheel) and the lamps and hooks come from units/_shared/lod0. `--hub` builds it alone and
leaves the match files as they are; `--match` the other way round (the two can run at the same time).

Nodes (NODES: name -> parent, pivot). How they move: src/render/bomber_pose.js, whose numbers are the twins of those here.
    hull                the truck; its six wheels stand still in it, as on every other truck in the game
      rail              about y at the hinge at the rear of the deck: 0 flat, OPEN (30 degrees) the front up
        drone           the drone in its saddles; not drawn once it has left
      ram_cylinder      both rams' lower halves, about y at their feet
      ram_rod           both rams' upper halves: the head stays on the rail's cross beam, the same angle as the cylinder
"""

import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import model_files as mf  # noqa: E402
import paint_mask  # noqa: E402
import props as kit  # noqa: E402
import tanks  # noqa: E402
import uav  # noqa: E402  (the shared steps: cull, the marks' helpers)

Geo, hexc, mul3 = kit.Geo, kit.hexc, kit.mul3
paint, metal, glow = tanks.paint, tanks.metal, tanks.glow
ID, KIND = "bomber", "tank_bomber"
PARTS = os.path.join(kit.ROOT, "tools", "sculta", "units", ID)
SHOT_DIR = os.path.join(kit.ROOT, "shots", "tanks")
HUB_LIMITS = {"bomber": 16000}  # the hub model, truck and drone together
LIMITS = {"bomber": (4800, 1950)}  # triangles: lod1, lod2, truck and drone together (#375); lod3: model_files.py LOD3
TRUCK_LIMITS, DRONE_LIMITS = (13000, 4000, 1600, 700), (3000, 800, 350, 150)  # per lod 0 to 3, the design page's: the truck with its rail and rams, and the drone

# ---- the nodes and the pose (twins of src/render/bomber_pose.js; tests/bomber_pose.test.js keeps them equal) ----
OPEN = math.radians(30)
HINGE = (-2.55, 0.0, 1.35)  # the rail's hinge
FOOT = (-1.0, 0.0, 1.35)  # the rams' feet
REACH = 2.5  # from the hinge to the cross beam along the rail
DRONE_AT = (-0.5, 0.0, 1.95)  # the drone's middle, the rail flat
PROP = (-1.752, 0.36)  # the propeller in the drone's frame: x of its disc, its radius
HEAD = (HINGE[0] + REACH, 0.0, HINGE[2])
NODES = {"hull": (None, (0.0, 0.0, 0.0)), "rail": ("hull", HINGE), "drone": ("rail", DRONE_AT), "ram_cylinder": ("hull", FOOT), "ram_rod": ("hull", HEAD)}

WHEELS = [(x, 0.54, 0.54) for x in (0.85, -1.08, -2.2)]  # x, height, radius


def wheel_shader(c):
    """A tyre with dust on its lower half round an olive rim (uav.py's rule, on these wheels)."""
    x, z, r = min(WHEELS, key=lambda w: abs(w[0] - c.p.x))
    d, dust = math.hypot(c.p.x - x, c.p.z - z) / r, 0.45 * (1.0 - kit.smooth(0.1, 0.8, c.p.z))
    flat = abs(c.fn.y)
    tone = hexc("#6d7159") if d < 0.6 and (flat < 0.93 or d < 0.3) else hexc("#34322f")
    return mul3(kit.lerp3(tone, tanks.TRACK_MUD, dust), kit.lerp(0.5, 1.06, kit.smooth(0.08, 0.6, c.ao)))


WHEEL_Y = 1.02
WHEEL_SCALE = 0.9  # the hub model's wheel part has a radius of 0.6 m


def wheel_tone(tone, dust, lo=0.5):
    """A tone of the hub model's wheels: `tone` with `dust` on the lower half, dark where the occlusion is deep."""
    return lambda c: mul3(kit.lerp3(tone, tanks.TRACK_MUD, dust * (1.0 - kit.smooth(0.1, 0.9, c.p.z))), kit.lerp(lo, 1.06, kit.smooth(0.08, 0.6, c.ao)))


TONES = {
    # the truck a shade darker than the drone on it; the deck's floor and the rail in colours of their own (_PART 7: the mask's markings and
    # wear, no camouflage), pale on both sides, so an empty truck shows a light rail on a pale floor between dark sides
    "army": paint(tone=mul3(tanks.NEUTRAL, 0.92), grime=0.22), "army2": paint(tone=mul3(tanks.NEUTRAL, 0.84), grime=0.18), "ram": paint(tone=mul3(tanks.NEUTRAL, 0.95), grime=0.0),
    "floor": lambda c: hexc("#8f8b77") if c.fn.z > 0.5 else hexc("#4a4840"),  # no occlusion: its four corners lie under the walls and would blacken all of it
    "rail": paint(tone=hexc("#bdbbb2"), grime=0.0, ao_lo=0.6),
    "fit": paint(tone=tanks.NEUTRAL, grime=0.15), "wheel": wheel_shader, "steel2": metal(tanks.METAL), "chrome": metal(hexc("#c9cac6"), 0.8),
    "dark": metal(hexc("#232627"), 0.7), "glass": glow(tanks.GLASS), "lamp": glow(tanks.LAMP), "rearlamp": glow(tanks.REAR_LAMP),
    "accent": paint(tone=hexc("#e6e6e6"), grime=0.1, ao_lo=0.6), "drone": paint(grime=0.0, ao_lo=0.6), "drone2": paint(tone=mul3(tanks.NEUTRAL, 0.97), grime=0.0, ao_lo=0.6),
    # the hub model's own: its wheels, rubber pads, bolts, hoses, the rusty exhausts, the beacon
    "tyre": wheel_tone(hexc("#34322f"), 0.45), "tread": wheel_tone(hexc("#3b3935"), 0.55, 0.7), "rim": wheel_tone(hexc("#7b7f66"), 0.3, 0.6), "nut": wheel_tone(hexc("#a3a495"), 0.2, 0.75),
    "hole": wheel_tone(hexc("#1a1a18"), 0.0), "pad": metal(hexc("#2a2927"), 0.8), "galv": metal(hexc("#7f827f"), 0.8), "hose": metal(hexc("#1c1c1b"), 0.8),
    "rust": metal(hexc("#453a32"), 0.75), "side": paint(tone=mul3(tanks.NEUTRAL, 0.82), grime=0.0, ao_lo=1.0),  # "side" is one even tone: a shade per corner runs in stripes over the long sides
    "amber": glow(hexc("#b46a1e")),
    "blade": metal(hexc("#1f2122"), 0.9),
}


# ---------------------------------------------------------------------------
# From Sculta to the kit
# ---------------------------------------------------------------------------


def suffix(lod):
    return "" if lod == 1 else "_lod%d" % lod


def place(geo, part, lod, at=(0.0, 0.0, 0.0)):
    """Add Sculta part `part` at level `lod` to `geo`, moved to `at`. `geo.tone` keeps each face's tone (export_drone drops the blades by it)."""
    geo.tone = getattr(geo, "tone", [])
    for mat, pos, tris in tanks.sculta_part("%s_%s%s" % (ID, part, suffix(lod)), os.path.join(PARTS, "lod%d" % lod)):
        p, _, tone = mat.partition("_")
        ids = [geo.vert(q + Vector(at), int(p[1:])) for q in pos]
        for a, b, c in tris:
            if (geo.v[ids[b]] - geo.v[ids[a]]).cross(geo.v[ids[c]] - geo.v[ids[a]]).length > 1e-7:
                geo.tri(ids[a], ids[b], ids[c], TONES[tone], "smooth")
    return geo


def wheels(geo):
    """The hub model's six wheels, without the faces inside them: the blocks' and nuts' undersides, the blocks' ends at the tyre's middle and on the truck's side, the rim's back in the tyre."""
    for mat, pos, tris in tanks.sculta_part("%s_wheel_lod0" % ID, os.path.join(PARTS, "lod0")):
        tone = mat.partition("_")[2]
        keep = []
        for a, b, c in tris:
            n = (pos[b] - pos[a]).cross(pos[c] - pos[a])
            if n.length < 1e-9:
                continue
            n.normalize()
            m = (pos[a] + pos[b] + pos[c]) / 3.0
            r = math.hypot(m.x, m.z)
            out = (n.x * m.x + n.z * m.z) / max(r, 1e-6)  # 1: away from the axle
            inside = {"tread": out < -0.7 or n.y < -0.7 or n.y > 0.7 and m.y < 0.1, "nut": n.y < -0.7, "hole": n.y < 0.7, "rim": n.y < -0.7 or out > 0.7 and r > 0.36,
                      "tyre": out < -0.7 and r < 0.4 or n.y > 0.7 and r < 0.37}[tone]
            if not inside:
                keep.append((a, b, c))
        for x, z, _r in WHEELS:
            for s in (1, -1):
                ids = [geo.vert(Vector((x + s * WHEEL_SCALE * q.x, s * (WHEEL_Y + WHEEL_SCALE * q.y), z + WHEEL_SCALE * q.z)), 1) for q in pos]
                for a, b, c in keep:
                    geo.tri(ids[a], ids[b], ids[c], TONES[tone], "smooth")


def shared_parts(geo):
    """The hub model's fittings from units/_shared/lod0: tow hooks in front and behind, the rear lamps."""
    for s in (1, -1):
        tanks.hub_part(geo, "tow_hook", (2.935, s * 0.62, 0.61), hide=(-1.0, 0.0, 0.0), unit=tanks.SHARED)
        tanks.hub_part(geo, "tow_hook", (-2.81, s * 0.47, 0.9), tanks._FACE_BACK, hide=(1.0, 0.0, 0.0), unit=tanks.SHARED)
        tanks.hub_part(geo, "rear_lamp", (-2.84, s * 1.03, 1.26), tanks._FACE_BACK, hide=(1.0, 0.0, 0.0), unit=tanks.SHARED)


def plates(geos, lod):
    """The two-digit number on both cab doors, the side's logo on the cab's roof."""
    for s in (1, -1):
        tanks.number_plate(geos["hull"], (1.837, s * 1.224, 0.99), (0, s, 0), 0.32, 0, TONES["army"])
    tanks.logo_plate(geos["hull"], (1.837, 0, 1.869), (0, 0, 1), 0.52, 0, TONES["army"], right=(0, -1, 0))


# ---------------------------------------------------------------------------
# The mask's markings (G), functions of the place in the vehicle's frame, the rail flat
# ---------------------------------------------------------------------------

NONE_G, LINE_G, SLAT_G, BOLT_G, EDGE_G = paint_mask.NONE_G, paint_mask.LINE_G, paint_mask.SLAT_G, paint_mask.BOLT_G, paint_mask.EDGE_G
PALE_G = 205  # worn white stencil marks
_rect, _row, _stencil, _tread = uav._rect, uav._row, uav._stencil, uav._tread


def _drone_marks(x, y, z, top, w, b, hub=False):
    """The drone's skin, on the grid its part is drawn on (_marks brings it there; 5.8 x 6.6 m): seams, the elevons' hinge lines, hatches; no letters, no signs."""
    ay = abs(y)
    if ay < 0.55:  # the body: rings where its sections join, a hatch on the back
        if any(abs(x - s) < w / 2 for s in (1.95, 0.75, -0.9)):
            return LINE_G
        if hub:  # screws beside the joints; the hatch on the back is a part of its own
            if top and any(_row(y, x, -0.42, 0.42, 9, s, b) for s in (1.89, 0.69, -0.96)):
                return BOLT_G
            return NONE_G
        if top and _rect(x, y, 0.95, 1.65, -0.16, 0.16, w):
            return LINE_G
        return NONE_G
    if ay > 3.19:  # a fin: its rudder
        return LINE_G if abs((x + 2.72) - 0.1 * z) < w / 2 and z > 0 else NONE_G
    te = -2.2 - 0.7 * (ay - 0.4) / 2.85  # the trailing edge there
    if hub:  # the elevons are parts of their own: screws along their hinge line, a walkway line, an access plate
        if 0.8 < ay < 3.0 and _row(ay, x - te, 0.9, 2.9, 15, 0.5, b):
            return BOLT_G
        if top and _rect(x, ay, -0.95, -0.55, 0.72, 1.05, w):
            return LINE_G
    elif abs(x - te - 0.42) < w / 2 and 0.8 < ay < 3.0 or 0 < x - te < 0.42 and min(abs(ay - 0.8), abs(ay - 1.95), abs(ay - 3.0)) < w / 2:
        return LINE_G  # the two elevons
    if abs(ay - 1.25) < w / 2 or abs(ay - 2.3) < w / 2 and x - te > 0.42:
        return LINE_G
    le = 1.5 - 3.4 / 3.25 * ay
    if abs(le - 0.3 - x) < w / 2:  # the leading edge's own sheet
        return EDGE_G
    return NONE_G


def _marks(p, n, part, texel):
    x, y, z = p.x, p.y, p.z
    w = max(0.02, 1.05 * texel)
    b = max(0.02, 0.8 * texel)
    hub = texel < 0.022  # the hub model: thinner lines (2 texels), and no paint for what it has as geometry
    if hub:
        w, b = max(0.016, 2.0 * texel), max(0.014, 1.5 * texel)
    side, top, front = abs(n.y) > 0.6, n.z > 0.7, n.x > 0.6
    ay = abs(y)
    if part == 7:
        if z < 1.25:  # the deck's floor: plates with tread, a dark scuffed hatch round the rams' feet
            if any(abs(x - s) < w / 2 for s in (0.95, 0.15, -1.5, -2.2)) or _rect(x, ay, -1.3, 0.05, 0.36, 0.84, w):
                return LINE_G
            return _tread(x, y, texel)
        if side and 1.35 < z < 1.52:  # the rail's web: stiffeners
            if hub:
                return BOLT_G if _row(x, z, -2.35, 1.05, 18, 1.43, b) else NONE_G
            return LINE_G if abs((x + 2.5) / 0.6 - round((x + 2.5) / 0.6)) * 0.6 < 0.03 + w / 2 else NONE_G
        if top and _row(x, ay, -2.4, 1.05, 14, 0.29, b):
            return BOLT_G
        return NONE_G
    if part != 0:
        return NONE_G
    if x < 1.3 and z > 1.6:  # the drone, on its part's own grid: the scales in bomber_drone.sculta (#469)
        across = 0.5 if ay < 0.27 else 0.38
        return _drone_marks((x - DRONE_AT[0]) / 0.6, y / across, (z - DRONE_AT[2]) / 0.5, n.z > 0.2, w / 0.55, b / 0.55, hub)
    if x > 1.395:  # the cab, on its part's own grid: the scales in bomber_hull.sculta (#469)
        x, y, z, w, b = (x - 1.4) / 0.93 + 2.95, y / 0.86, z / 0.9, w / 0.9, b / 0.9
        ay = abs(y)
        if side:
            if _rect(x, z, 3.04, 3.84, 0.84, 1.99, w):  # the door
                return LINE_G
            if hub:
                return BOLT_G if _row(x, z, 3.1, 3.78, 7, 0.88, b) else NONE_G
            if _rect(x, z, 3.07, 3.73, 1.45, 1.95, w):  # the window's frame
                return EDGE_G
            if abs(x - 3.74) < 0.08 and abs(z - 1.38) < 0.025:  # the handle
                return SLAT_G
            if _row(x, z, 3.1, 3.78, 5, 0.88, b):
                return BOLT_G
        elif top:
            if hub:
                return BOLT_G if _row(y, x, -1.2, 1.2, 13, 3.655, b) else NONE_G
            if _rect(x, y, 3.14, 3.68, -1.24, -0.5, w) or _rect(x, y, 3.14, 3.68, 0.5, 1.24, w):  # two roof hatches
                return LINE_G
        elif front and z < 1.3 and not hub:
            if ay < 0.74 and 0.94 < z < 1.25:  # the grille, painted
                if _rect(y, z, -0.74, 0.74, 0.94, 1.25, w):
                    return LINE_G
                return SLAT_G if ((z - 0.94) / 0.075) % 1.0 < 0.5 else NONE_G
        elif n.x > 0.3 and z > 1.36 and not hub:  # round the windscreen
            if _rect(y, z, -1.21, 1.21, 1.42, 1.98, w):
                return EDGE_G
        return NONE_G
    if side and ay > 1.12:  # the deck's outer sides: panels, bolts, a small stencil
        if any(abs(x - s) < w / 2 for s in (1.15, 0.08, -0.5, -1.64, -2.62)):
            return LINE_G
        if _row(x, z, -2.75, 1.25, 16, 1.4, b):
            return BOLT_G
        if _stencil(x if y < 0 else -x, z, -1.55 if y < 0 else 0.6, 1.23, 0.06, (3, 2, 4)):
            return PALE_G
    if n.x < -0.6 and x < -2.75 and _row(y, z, -1.12, 1.12, 9, 1.28, b):
        return BOLT_G
    return NONE_G


HUB_G = {LINE_G: 48, BOLT_G: 56}  # the hub model's thin seams and screws a step deeper: on dark camouflage the match's tones hardly show


def _any_marks(p, n, part, texel):
    g = _marks(p, n, part, texel)
    return HUB_G.get(g, g) if texel < 0.022 else g


paint_mask.MARKS[KIND] = _any_marks
paint_mask.WEAR[KIND] = (0.055, 0.6)


# ---------------------------------------------------------------------------
# Building a level
# ---------------------------------------------------------------------------


def levels():
    """The match levels whose Sculta parts are there (lod1 always)."""
    return [1] + [n for n in (2, 3) if os.path.isdir(os.path.join(PARTS, "lod%d" % n)) and os.listdir(os.path.join(PARTS, "lod%d" % n))]


_BUILT = {}


def has_hub():
    return os.path.isdir(os.path.join(PARTS, "lod0"))


def build(lod):
    """{node: geo} at level `lod`: in the vehicle's frame, the rail flat. The occlusion per mover, each baked alone: the rail lies in the deck
    and the drone on the rail, and both would bake black there and stay black once raised or gone."""
    out = {n: Geo() for n in NODES}
    for node in NODES:
        place(out[node], node, lod, DRONE_AT if node == "drone" else (0.0, 0.0, 0.0))
    for node, g in out.items():
        if node != "drone":  # its underside shows when it is raised, and export_drone needs its faces in the part's own order
            uav.cull(g, node)
    if lod == 0:
        wheels(out["hull"])
        shared_parts(out["hull"])
    plates(out, lod)
    kit.finalize([out["hull"]], 0.0, 1.2)
    for node in ("rail", "drone", "ram_cylinder", "ram_rod"):
        kit.finalize([out[node]], None, 0.5)
    if lod != 1:  # the edges between the body's sides and rings are no real edges, so no chipped paint on them (near has none either)
        g = out["drone"]
        for i, f in enumerate(g.f):
            if g.nmode[i] != "plate" and max(abs(g.v[k].y) for k in f) < 0.3:
                g.nmode[i] = "soft"
    for g in out.values():
        tanks.unjitter(g, every=True)
    return out


def unseen(geo, lod):
    """Give the painted faces that show no markings no texels of their own (atgm.py's rule), so the rest gets more of the mask."""
    skip = set()
    for i, f in enumerate(geo.f):
        part, n = int(round(geo.part[f[0]])), paint_mask._face_normal(geo, i)
        if geo.nmode[i] == "plate" or part not in (0, 2, 3, 7):
            continue
        a, b, c = (geo.v[k] for k in f)
        high = (b - a).cross(c - a).length / max((b - a).length, (c - b).length, (a - c).length)
        if lod > 1 and high < 0.06:  # the wing's trailing edge and the like: less than a texel, and lone specks of camouflage in the mask
            skip.add(i)
            continue
        thin = high < {0: 0.02, 1: 0.045, 2: 0.17, 3: 0.3}[lod]
        dim = sum(sum(geo.colours[3 * i + k]) for k in range(3)) / 9.0 < 0.5
        under = n.z < -0.45
        if (thin or dim or under and (a.z + b.z + c.z) / 3.0 > 0.9) and not _plain(a, b, c):
            continue
        if thin or dim or under:
            skip.add(i)
    geo.mask_skip = skip


def _plain(a, b, c):
    """True when the face lies in the base camo zone throughout (atgm.py's rule): skipped, it looks the same as painted."""
    m = (a + b + c) / 3.0
    return all(paint_mask.camo_zone(p, KIND) == 0 for p in (a, b, c, m, (a + b) / 2, (b + c) / 2, (c + a) / 2))


def built(lod):
    """build(), once; lod1, lod2 and lod3 unwrapped into their regions of one 512 px mask, the hub model (lod0) alone in its own 1024 px one."""
    if lod not in _BUILT:
        if lod == 0:
            jobs = {0: (paint_mask.HUB_REGION, tanks.HUB_MASK_SIZE)}
        else:
            jobs = {n: (r, paint_mask.SIZE) for n, r in enumerate(paint_mask.level_regions(lod3=True), 1) if n in levels()}
        for n, (region, size) in jobs.items():
            b = _BUILT[n] = build(n)
            for g in b.values():
                unseen(g, n)
            paint_mask.unwrap(list(b.values()), region, size, pack=paint_mask.pack_skyline)
    return _BUILT[lod]


def bake(lods, path, size, kind=KIND):
    """One mask PNG of `size` px for the levels `lods`, each already unwrapped into its own region (atgm.py's bake)."""
    img, owner = [paint_mask.EMPTY] * (size * size), [None] * (size * size)
    for n in lods:
        geos = list(built(n).values())
        for geo in geos:
            dead = next((i for i in range(len(geo.f)) if paint_mask._dead(geo, i)), None)
            if dead is not None:
                u, v = geo.uv[3 * dead]
                cx, cy = int(round(u * size)), int(round((1.0 - v) * size))
                for y in range(cy - 2, cy + 2):
                    for x in range(cx - 2, cx + 2):
                        owner[y * size + x] = Vector((1e6, 1e6, 1e6))
        clashes = paint_mask._raster(geos, kind, size, img, owner)
        if clashes:
            raise SystemExit("%s: %d mask texels claimed by two faces (lod%d)" % (kind, clashes, n))
    paint_mask._dilate(img, owner, size, paint_mask.DILATE)
    paint_mask.write_png(path, size, size, img, channels=3)
    os.makedirs(SHOT_DIR, exist_ok=True)
    paint_mask.write_preview(os.path.join(SHOT_DIR, "%s_lod%d_mask_channels.png" % (ID, lods[0])), img, size)


def ram(a):
    """The rams with the rail at angle `a`: (their angle, the head's place)."""
    head = Vector((HINGE[0] + REACH * math.cos(a), 0.0, HINGE[2] + REACH * math.sin(a)))
    return math.atan2(head.z - FOOT[2], head.x - FOOT[0]), head


def pose(objs, unfold=0.0, aboard=1):
    """Pose the objects (check images, renders; in the game bomber_pose.js): the rail up by `unfold` 0..1 of OPEN, the rams with it."""
    a = OPEN * min(1.0, max(0.0, unfold))
    r, head = ram(a)
    objs["rail"].rotation_euler = (0.0, -a, 0.0)  # - about Y: the front goes up
    for n in ("ram_cylinder", "ram_rod"):
        objs[n].rotation_euler = (0.0, -r, 0.0)
    objs["ram_rod"].location = head
    objs["drone"].hide_render = not aboard
    objs["drone"].hide_viewport = not aboard
    bpy.context.view_layer.update()


def objects(lod, colours=None, prefix=""):
    """{node: Blender object} of a level, closed, with the node tree."""
    out = {}
    for node, g in built(lod).items():
        out[node] = tanks.make_object_painted(prefix + node, g, Vector(NODES[node][1]), colours)
    for node, o in out.items():
        parent, at = NODES[node]
        if parent:
            o.parent = out[parent]
            o.location = Vector(at) - Vector(NODES[parent][1])
    pose(out)
    return out


def remove(objs):
    tanks.remove_tank(list(objs.values()))


def glb(lod):
    return mf.glb(mf.model_name(mf.UNITS, ID, lod))


def drone_glb():
    return mf.glb("%s/%s/%s_drone" % (mf.UNITS, ID, ID))


def limit(lod):
    return HUB_LIMITS[ID] if lod == 0 else mf.lod3_limit(mf.UNITS, ID) if lod == 3 else LIMITS[ID][lod - 1]


def export_drone():
    """The flying drone: the near model's drone without its propeller's blades, one mesh `drone` round its own origin, with the near mask's UVs."""
    g = built(1)["drone"]
    keep = [i for i in range(len(g.f)) if g.shader[i] is not TONES["blade"]]
    out = Geo()
    out.v, out.part, out.f = g.v, g.part, [g.f[i] for i in keep]
    for name in ("shader", "nmode", "cid"):
        setattr(out, name, [getattr(g, name)[i] for i in keep])
    for name in ("uv", "uv2", "normals", "colours"):
        setattr(out, name, [getattr(g, name)[3 * i + k] for i in keep for k in range(3)])
    used = sorted({k for f in out.f for k in f})
    new = {k: i for i, k in enumerate(used)}
    out.v, out.part, out.f = [out.v[k] for k in used], [out.part[k] for k in used], [tuple(new[k] for k in f) for f in out.f]
    out.v = [Vector(v) - Vector(DRONE_AT) for v in out.v]  # from its place on the truck to its own origin: no offset left on the node
    o = kit.make_object("drone", out, Vector((0.0, 0.0, 0.0)))
    kit.export([o], drone_glb(), texcoords=True)
    tanks.remove_tank([o])


def clearances(lod, step=2.0):
    """What passes through what while the rail goes up, every `step` degrees: the pairs of nodes that may not touch, as their solids' faces that
    cross. The joints are left out: the rail with the hull at the hinge, the rams at their feet and at the cross beam, the drone in its saddles."""
    from mathutils.bvhtree import BVHTree
    b = built(lod)

    def tree(node, m, keep=lambda c: True):
        g = b[node]
        f = [t for t in g.f if keep((g.v[t[0]] + g.v[t[1]] + g.v[t[2]]) / 3.0)]
        return BVHTree.FromPolygons([m @ v for v in g.v], f, all_triangles=True)

    def about(at, a):
        return Matrix.Translation(Vector(at)) @ Matrix.Rotation(-a, 4, "Y") @ Matrix.Translation(-Vector(at))

    bad, hull = [], {"all": tree("hull", Matrix()), "no_hinge": tree("hull", Matrix(), lambda c: not (c.x < -2.25 and abs(c.y) < 0.6)),
                     "no_feet": tree("hull", Matrix(), lambda c: not (abs(c.x - FOOT[0]) < 0.25 and 0.35 < abs(c.y) < 0.85 and c.z > 1.171))}
    for k in range(int(round(math.degrees(OPEN) / step)) + 1):
        a = math.radians(k * step)
        r, head = ram(a)
        rail, cyl = about(HINGE, a), about(FOOT, r)
        rod = Matrix.Translation(head) @ Matrix.Rotation(-r, 4, "Y") @ Matrix.Translation(-Vector(HEAD))
        off_beam = lambda c: abs(c.x - HEAD[0]) > 0.16 or c.z > 1.53  # noqa: E731
        pairs = {"drone/hull": (tree("drone", rail), hull["all"]), "rail/hull": (tree("rail", rail), hull["no_hinge"]),
                 "cylinder/hull": (tree("ram_cylinder", cyl), hull["no_feet"]), "rod/hull": (tree("ram_rod", rod), hull["no_feet"]),
                 "cylinder/rail": (tree("ram_cylinder", cyl), tree("rail", rail)), "rod/rail": (tree("ram_rod", rod), tree("rail", rail, off_beam)),
                 "cylinder/drone": (tree("ram_cylinder", cyl), tree("drone", rail)), "rod/drone": (tree("ram_rod", rod), tree("drone", rail))}
        for name, (s, t) in pairs.items():
            if s.overlap(t):
                bad.append("%s at %g degrees" % (name, k * step))
    return bad


def verify(lods):
    ok = True
    print("\n%-18s %6s %6s  %s" % ("file", "tris", "limit", "meshes"))
    for n in lods:
        info = kit.inspect_glb(glb(n))
        problems = clearances(n)
        if set(info["meshes"]) != set(NODES):
            problems.append("meshes %s" % sorted(info["meshes"]))
        drone = info["meshes"]["drone"]["tris"]
        if info["tris"] > limit(n) or info["tris"] - drone > TRUCK_LIMITS[n] or drone > DRONE_LIMITS[n]:
            problems.append("over the limit: truck %d of %d, drone %d of %d" % (info["tris"] - drone, TRUCK_LIMITS[n], drone, DRONE_LIMITS[n]))
        if info["materials"] != 1 or info["textures"]:
            problems.append("materials %d, textures %d" % (info["materials"], info["textures"]))
        for name, m in info["meshes"].items():
            if m["attrs"] != {"POSITION", "NORMAL", "COLOR_0", "_PART", "TEXCOORD_0", "TEXCOORD_1"}:
                problems.append("%s attributes %s" % (name, sorted(m["attrs"])))
            if m["bad_normals"]:
                problems.append("%s: %d non-unit normals" % (name, m["bad_normals"]))
        print("%-18s %6d %6d  %s%s" % ("%s_lod%d" % (ID, n), info["tris"], limit(n), ", ".join("%s %d" % (k, v["tris"]) for k, v in sorted(info["meshes"].items())),
                                       ("  !! " + "; ".join(problems)) if problems else ""))
        ok = ok and not problems
    info = kit.inspect_glb(drone_glb())
    problems = [] if info["tris"] <= DRONE_LIMITS[1] and set(info["meshes"]) == {"drone"} else ["tris %d, meshes %s" % (info["tris"], sorted(info["meshes"]))]
    if any(max(abs(c) for c in Vector(m.get("translation", (0.0, 0.0, 0.0)))) > 1e-6 for m in info["meshes"].values()):
        problems.append("not at its own origin")
    print("%-18s %6d %6d  %s" % ("bomber_drone", info["tris"], DRONE_LIMITS[1], ("  !! " + "; ".join(problems)) if problems else ""))
    ok = ok and not problems
    print("ALL OK" if ok else "PROBLEMS FOUND")
    return ok


def painted(objs, tint="steel"):
    for o in objs.values():
        if o.type == "MESH":
            o.data.materials[0] = tanks.mask_material(KIND, tint, plates=False)


def buy_picture(cam):
    """assets/ui/units/bomber.png, as tanks.render_ui: 160 x 100, transparent, the near model, loaded, its rail half up."""
    sc = bpy.context.scene
    ground = bpy.data.objects.get("ground")
    sc.render.film_transparent, sc.render.image_settings.color_mode = True, "RGBA"
    if ground is not None:
        ground.hide_render = True
    objs = objects(1, ((1.0, 1.0, 1.0),) + tanks.NEUTRAL_SIDE[1:], "u_")
    pose(objs, 0.5)
    objs["hull"].rotation_euler.z = math.radians(212)
    painted(objs)
    bpy.context.view_layer.update()
    kit.frame_camera(cam, list(objs.values()), elevation=30, res=(160, 100), margin=1.04)
    kit.render(mf.buy_picture(mf.UNITS, ID))
    remove(objs)
    sc.render.film_transparent, sc.render.image_settings.color_mode = False, "RGB"
    if ground is not None:
        ground.hide_render = False


def save_blend(path, lods):
    for i, n in enumerate(lods):
        for k, (unfold, aboard) in enumerate(((0.0, 1), (0.5, 1), (1.0, 1), (0.0, 0))):
            objs = objects(n, tanks.side_colours()[0], "lod%d_%d_" % (n, k))
            pose(objs, unfold, aboard)
            objs["hull"].location = (k * 11.0, i * 9.0, 0)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))


def main():
    cam = kit.setup_scene()
    lods = levels() + ([0] if has_hub() and "--match" not in kit.ARGS else [])
    if "--hub" in kit.ARGS:  # only the hub model: the match models, the drone's file and the picture stay as they are
        lods = [0]
    else:
        bake(levels(), mf.mask_png(mf.UNITS, ID, 1), paint_mask.SIZE)
    if 0 in lods:
        paint_mask.WEAR[KIND] = (0.032, 0.75)  # seen close by: thin worn edges, not patches
        bake([0], mf.mask_png(mf.UNITS, ID, 0), tanks.HUB_MASK_SIZE)
    for n in lods:
        objs = objects(n)
        kit.export(list(objs.values()), glb(n), texcoords=True)
        remove(objs)
    if 1 in lods:
        export_drone()
    ok = verify(lods)
    if kit.RENDER and 1 in lods:
        buy_picture(cam)
    if "--save-blend" in kit.ARGS:
        save_blend(kit.ARGS[kit.ARGS.index("--save-blend") + 1], lods)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
