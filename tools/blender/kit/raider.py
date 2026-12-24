"""The Fox (unit id raider, #429; wiki Spec-2026-12-23-fox-design), from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/raider.py -- \\
        [--no-render] [--hub] [--save-blend shots/blend/raider/NN-<step>.blend] [--check] [--seeds]

Built with the Viper's module (atgm.py), as the Hare's (buggy.py): this one gives it another unit's names, nodes, plates and marks. Parts:
tools/sculta/units/raider/lod<N>/raider_{hull,turret,gun}*.sculta, in the vehicle's frame. Nodes: hull > turret (the launcher's foot, turning about
Z at x -1.01) > gun (the launcher box, tilting about Y at its back, x -1.56) > muzzle.

The six little rockets are part of the gun's mesh, _PART ROCKET + k (11 to 16): the game's shader folds rocket k away when fewer than k are left
(src/render/tank_view.js), so they cost no draw call. Their red is their vertex colour. `--check` writes check pictures to
shots/tanks/raider_check_*.png; `--seeds` prints the camouflage's shares per seed (paint_mask.CAMO) and builds nothing.
"""

import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import atgm as base  # noqa: E402
import model_files as mf  # noqa: E402
import paint_mask  # noqa: E402
import props as kit  # noqa: E402
import tanks  # noqa: E402

ID, KIND = "raider", "tank_raider"
YAW_X, TILT, DECK = -1.01, (-1.56, 1.72), 1.165  # the launcher's yaw axis; its tilt axis (x, z); the deck's height
NODES = {"hull": (None, (0.0, 0.0, 0.0)), "turret": ("hull", (YAW_X, 0.0, DECK)), "gun": ("turret", (TILT[0], 0.0, TILT[1]))}
MUZZLE = (YAW_X + 0.92, 0.0, TILT[1])
LIFT = math.radians(14)  # how far the launcher comes up to fire (its twin: src/render/raider_pose.js)
ROCKET = 10  # _PART of rocket k: ROCKET + k, k 1..6
WHEEL_X, WHEEL_R = (1.27, -1.22), 0.5
HOLES = [(y, TILT[1] + z) for z in (0.155, -0.155) for y in (-0.31, 0.0, 0.31)]
LEAN = math.atan2(0.17, 0.55)  # the flanks under the crease lean out

base.ID, base.KIND = ID, KIND
base.PARTS = os.path.join(kit.ROOT, "tools", "sculta", "units", ID)
HUB_LIMITS = {"raider": 16000}  # triangles (the design page)
LIMITS = {"raider": (3500, 1400)}  # lod1, lod2; lod3: model_files.py LOD3
base.HUB_LIMITS, base.LIMITS = HUB_LIMITS, LIMITS
base.NODES, base.MUZZLE = NODES, MUZZLE
paint_mask.DEAD_PARTS |= {ROCKET + k for k in range(1, 7)}  # their own colour: no texels


def wheel_shader(c):
    """A tyre with dust low down round a dull olive rim, by the distance from the axle; the inner side all rubber (#441)."""
    p = c.p
    x = min(WHEEL_X, key=lambda w: abs(w - p.x))
    d, dust = math.hypot(p.x - x, p.z - WHEEL_R) / WHEEL_R, 0.4 * (1.0 - kit.smooth(0.1, 0.75, p.z))
    back = c.fn.y * p.y < -0.995 * abs(p.y)
    tone = kit.hexc("#6d7159") if d < 0.6 and (abs(c.fn.y) < 0.995 or d < 0.56) and not back else kit.hexc("#34322f")
    return kit.mul3(kit.lerp3(tone, tanks.TRACK_MUD, dust), kit.lerp(0.5, 1.06, kit.smooth(0.08, 0.6, c.ao)))


base.TONES.update({
    "fit": tanks.paint(tone=tanks.NEUTRAL, grime=0.1), "wheel": wheel_shader,
    "army": tanks.paint(grime=0.2, ao_lo=0.74), "army2": tanks.paint(tone=kit.mul3(tanks.NEUTRAL, 0.92), grime=0.12, ao_lo=0.7),
    "box": tanks.paint(tone=kit.mul3(tanks.NEUTRAL, 1.4), grime=0.0, ao_lo=0.8),  # the launcher box: the camo, lighter, so that from far the big shape reads first (told from the Hare)
    "tip": tanks.metal(kit.hexc("#94281c"), 0.75),  # a worn military red (owner, 23 December 2026), the same for both sides
    "tip2": lambda c: kit.mul3(kit.hexc("#94281c"), 1.25), "tip3": lambda c: kit.mul3(kit.hexc("#94281c"), 1.6),  # medium, far: a few triangles without the baked shade, which made the red vanish from 130 m on
})
base.lynx_gear = lambda geo, lod: None  # wheels of its own, in the hull's part


def place(geo, node, lod, rockets):
    """The Sculta part of `node`, only its rockets or all but them. On the hub model the wheels come last; returns their first face there, else None."""
    name = "%s_%s%s" % (ID, node, base.suffix(lod))
    meshes, first = tanks.sculta_part(name, os.path.join(base.PARTS, "lod%d" % lod)), None
    if lod == 0:
        meshes = sorted(meshes, key=lambda m: m[0].startswith("p1_"))
    for mat, pos, tris in meshes:
        part, _, tone = mat.partition("_")
        if lod == 0 and part == "p1" and first is None:
            first = len(geo.f)
        k = int(part[1:])
        if (k > ROCKET) != rockets:
            continue
        ids = [geo.vert(p, k) for p in pos]
        for a, b, c in tris:
            if (geo.v[ids[b]] - geo.v[ids[a]]).cross(geo.v[ids[c]] - geo.v[ids[a]]).length > 1e-7:
                geo.tri(ids[a], ids[b], ids[c], base.TONES["tip%d" % lod if tone == "tip" and lod > 1 else tone], "smooth")
    return first


def join(geo, other):
    """Add the faces of `other` to `geo`."""
    n = len(geo.v)
    for v, p in zip(other.v, other.part):
        geo.vert(v, p)
    geo.f += [tuple(k + n for k in f) for f in other.f]
    for name in ("shader", "nmode", "cid", "uv", "uv2"):
        setattr(geo, name, list(getattr(geo, name)) + list(getattr(other, name)))


def no_backs(geo):
    """Drop the rockets' flat backs: they look into the tube."""
    keep = [i for i in range(len(geo.f)) if paint_mask._face_normal(geo, i).x > -0.9]
    for name, per in (("f", 1), ("shader", 1), ("nmode", 1), ("cid", 1), ("uv", 3), ("uv2", 3)):
        old = getattr(geo, name)
        setattr(geo, name, [old[i * per + k] for i in keep for k in range(per)])


NUMBER = (-0.865, 1.855, 0.27)  # the number plates on the box's sides: x, z, height


def plates(geos, lod):
    """The two-digit number on both sides of the launcher box, the side's logo on its top, between the rib and the band."""
    sh, out = base.TONES["box"], 0.494
    for s in (1, -1):
        tanks.number_plate(geos["gun"], (NUMBER[0], s * out, NUMBER[1]), (0, s, 0), NUMBER[2], 2, sh)
    tanks.logo_plate(geos["gun"], (-0.865, 0.0, TILT[1] + 0.339), (0, 0, 1), 0.58, 2, sh, right=(0, -1, 0))  # read with the front up


base.plates = plates


def build(lod):
    """{node: geo} at level `lod`, in the vehicle's frame, the launcher level and full."""
    out = {}
    for node in NODES:
        g = out[node] = kit.Geo()
        wheels = place(g, node, lod, False)
        # without the rockets: what lies behind them shows once they are gone. The hub's wheels keep all that can be seen, also the tread blocks'
        # inner ends and the top of the rim's dish, which looks down (#479)
        base.cull(g, node, gear=wheels)
        if node == "gun":
            r = kit.Geo()
            place(r, node, lod, True)
            no_backs(r)
            join(g, r)
    plates(out, lod)
    kit.finalize([out["hull"]], 0.0, 1.2)
    kit.finalize([out["turret"], out["gun"]], None, 0.6)
    for g in out.values():
        tanks.unjitter(g, every=True)
    return out


def pose(objs, *_, yaw=0.0, lift=0.0, **__):
    """Turn the launcher `yaw` radians (left +) and tilt it `lift` radians up."""
    objs["turret"].rotation_euler = (0.0, 0.0, yaw)
    objs["gun"].rotation_euler = (0.0, -lift, 0.0)
    bpy.context.view_layer.update()


base.build, base.pose = build, pose
_unseen = base.unseen


def unseen(geo, lod):
    """As the Viper's, but the launcher and the tail with its grille keep their texels: its paint is dark by itself, which there counts as deep in the shade, and the lid,
    the stencil, the bolts and the grille were lost."""
    _unseen(geo, lod)
    for i in list(geo.mask_skip):
        a, b, c = (geo.v[k] for k in geo.f[i])
        n, part = paint_mask._face_normal(geo, i), int(round(geo.part[geo.f[i][0]]))
        if (part == 2 or part == 0 and n.x < -0.9) and (b - a).cross(c - a).length > 0.06 and n.z > -0.45:
            geo.mask_skip.discard(i)


base.unseen = unseen
_bake = base.bake
base.bake = lambda lods, path, size: _bake(lods, path, size, kind=KIND)  # its default is the Viper's


# ---------------------------------------------------------------------------
# The mask's markings (G), functions of the place in the vehicle's frame
# ---------------------------------------------------------------------------

BLACK_G = paint_mask.HAZARD_G  # an opening: nearly black
LINE_G, SLAT_G, BOLT_G, EDGE_G = 34, 27, 31, 190  # as tracked_units.py: the kit's own values hardly show on this small, dark unit


def _tread(x, y, texel):
    """Tread plate, as atgm.py, but strong enough to see on the deck."""
    if texel > 0.034:
        return 150 if (math.floor(x / 0.3) + math.floor(y / 0.3)) % 2 else 100
    a, c = (x + y) / 0.11, (x - y) / 0.11
    return EDGE_G if abs(a - round(a)) < 0.2 and abs(c - math.floor(c) - 0.5) < 0.32 else 88


def _bars(u, first, pitch, n, w):
    """True on one of `n` bars `w` wide, the first at `first`."""
    k = min(n - 1, max(0, round((u - first) / pitch)))
    return abs(u - first - k * pitch) < w / 2


def _hull_marks(x, y, z, n, w, b, texel):
    top, ay = n.z > 0.7, abs(y)
    if abs(n.y) > 0.85 and n.z < 0.1 and -0.6 < x < 0.64 and z < 1.07:  # the flanks between the wheels: a locker and the door, with its handle
        if 0.1 < x < 0.25 and abs(z - 0.86) < 0.022:
            return SLAT_G
        if base._rect(x, z, -0.5, -0.05, 0.57, 1.0, w) or base._rect(x, z, 0.0, 0.54, 0.57, 1.0, w):
            return LINE_G
        if base._row(x, z, -0.44, -0.11, 4, 0.94, b) or base._row(x, z, -0.44, -0.11, 4, 0.63, b) or base._row(z, x, 0.63, 0.94, 3, 0.48, b):
            return BOLT_G
    elif top and 1.06 < x < 1.38 and ay < 0.47 and z > 1.02:  # the bonnet's louvres: black, with painted bars
        if 0.1 < ay < 0.43 - 0.34 * (x - 1.09) and 1.09 < x < 1.36:
            return base.NONE_G if _bars(x, 1.155, 0.07, 3, 0.036) else BLACK_G
    elif top and 1.0 < x < 1.52 and ay < 0.5:
        if abs(x - 1.5) < w / 2:
            return LINE_G
    elif n.x < -0.9 and x < -1.8:  # the tail: the engine's grille
        if ay < 0.5 and 0.775 < z < 0.985:
            return base.NONE_G if _bars(z, 0.82, 0.06, 3, 0.03) else BLACK_G
        if base._row(ay, z, 0.56, 0.72, 2, 0.95, b):
            return BOLT_G
    elif x > 1.8 and 0.625 < z < 0.745 and n.x < 0.95 and n.z < 0.6 and ay > 0.12:  # deep round the lamps
        return BLACK_G
    elif top and x < 0.12 and z > 1.0:  # the deck round the launcher
        if ay > 0.98 and x < -0.5:  # the rear mudguards: tread plate
            return _tread(x, y, texel)
        if -0.4 < x < 0.06 and ay < 0.62:  # the engine's lid, with its louvres
            if 0.12 < ay < 0.5 and -0.3 < x < -0.02:
                return SLAT_G if math.floor((x + 0.3) / 0.045) % 2 == 0 else base.NONE_G
            if base._rect(x, ay, -0.385, 0.045, -1.0, 0.59, w):
                return LINE_G
        elif abs(math.hypot(x - YAW_X, y) - 0.61) < 0.02:
            return LINE_G
        elif base._row(x, ay, -1.7, -0.45, 8, 0.86, b):
            return BOLT_G
        elif 0.68 < ay < 0.82 and x > -0.9 and x < 0.04:
            return _tread(x, y, texel)
        elif abs(x + 1.68) < w / 2:
            return LINE_G
        elif -0.88 < x < 0.04 and (abs(ay - 0.655) < w / 2 or abs(ay - 0.845) < w / 2):  # the walkway's edges, lit on the outer side
            return LINE_G
        elif -0.88 < x < 0.04 and abs(ay - 0.845 - w) < w / 2:
            return EDGE_G
        elif -1.62 < x < -1.05 and ay < 0.98:  # a locker's lid either side of the launcher
            if base._rect(x, ay, -1.6, -1.1, 0.68, 0.94, w):
                return LINE_G
            if abs(ay - 0.81) < 0.05 and abs(x + 1.35) < 0.025:
                return SLAT_G
    elif top and 0.2 <= x < 0.57 and z > 1.5:  # the roof: bolts round the hatch
        if base._row(y, x, -0.7, 0.7, 9, 0.235, b) and ay > 0.32:
            return BOLT_G
    elif top and x > 0.6 and ay > 0.55 and z < 1.2:  # the front mudguards: a seam where they meet the bonnet
        if abs(ay - 0.6) < w / 2 and x < 1.45:
            return LINE_G
    return base.NONE_G


def _box_marks(x, y, z, n, w, b, texel):
    top, side = n.z > 0.7, abs(n.y) > 0.9
    if n.x < -0.9 and x < -1.9:  # the back: six openings with a rim
        d = min(math.hypot(y - hy, z - hz) for hy, hz in HOLES)
        return BLACK_G if d < 0.112 else EDGE_G if d < 0.138 else base.NONE_G
    if n.x > 0.9 and x > -0.1:  # the front plate: bolts at its corners and between the openings
        if base._row(y, abs(z - TILT[1]), -0.5, 0.5, 2, 0.32, b) or math.hypot(abs(y) - 0.155, z - TILT[1]) < b:
            return BOLT_G
        return base.NONE_G
    if -1.79 < x < -1.28 and (top or side):  # the box behind the rib: a lid's seam, bolts, a stencil
        if top:
            if base._row(x, abs(y), -1.74, -1.33, 4, 0.4, b):
                return BOLT_G
            if base._stencil(-y, x, -0.26, -1.6, 0.1, (3, 2)):
                return base.PALE_G
            if base._rect(x, y, -1.72, -1.35, -0.33, 0.33, w):
                return LINE_G
        elif base._row(x, z, -1.74, -1.33, 4, 2.0, b):
            return BOLT_G
    elif -1.18 < x < -0.55 and top and base._row(x, abs(y), -1.13, -0.6, 5, 0.41, b):
        return BOLT_G
    elif -1.18 < x < -0.55 and side and base._row(x, z, -1.13, -0.6, 5, 2.02, b):
        return BOLT_G
    return base.NONE_G


def _hub_marks(p, n, part, texel):
    """The hub's marks (1024 px): grooves with a lit edge, round bolt heads, tread plate, small stencils. What the hub models itself (doors, lids,
    louvres, slats, the openings) is not painted again."""
    x, y, z, ay = p.x, p.y, p.z, abs(p.y)
    seam = lambda d: paint_mask._hub_seam(d, texel)  # noqa: E731
    bolts = lambda u, u0, pitch, v: paint_mask._hub_bolt(paint_mask._along(u, u0, pitch), v, texel)  # noqa: E731
    top, side, g = n.z > 0.7, abs(n.y) > 0.8, None
    if part == 0 and side and n.z < 0.1 and -0.55 < x < 0.6 and z < 1.03:  # the door and the locker between the wheels: bolts along their edges
        if 0.02 < x < 0.54:
            g = paint_mask._first(bolts(x, 0.06, 0.088, z - 0.61), bolts(x, 0.06, 0.088, z - 0.97), bolts(z, 0.7, 0.09, x - 0.05))
        elif -0.51 < x < -0.07:
            g = paint_mask._first(bolts(x, -0.48, 0.095, z - 0.62), bolts(x, -0.48, 0.095, z - 0.965))
            if g is None and base._stencil(x if y < 0 else -x, z, -0.42 if y < 0 else 0.15, 0.72, 0.045, (3, 2)):
                g = base.PALE_G
    elif part == 0 and top and x < 0.12 and z > 1.0:  # the deck
        r, a = math.hypot(x - YAW_X, y), math.atan2(y, x - YAW_X)
        if ay > 0.99 and x < -0.5 or 0.64 < ay < 0.9 and -0.86 < x < 0.02:  # the rear mudguards and the walkways: tread plate
            g = _tread(x, y, texel)
        else:
            g = paint_mask._first(paint_mask._hub_bolt(paint_mask._along(a, 0.1, math.pi / 14) * r, r - 0.64, texel) if r < 0.7 else None,
                                  seam(x + 1.66) if ay < 0.96 else None, seam(ay - 0.96) if x < -0.45 else None, seam(ay - 0.62) if -0.44 < x else None,
                                  bolts(y, -0.88, 0.11, x + 1.73), bolts(ay, 0.05, 0.1, x + 0.35) if ay < 0.56 else None)
    elif part == 0 and top and 0.2 <= x < 0.6 and z > 1.5:  # the roof: bolts round its edge, a seam before the brow
        g = paint_mask._first(bolts(y, -0.72, 0.12, x - 0.225) if ay > 0.33 else None, bolts(x, 0.25, 0.09, ay - 0.76), seam(ay - 0.62))
    elif part == 0 and top and 1.02 < x < 1.75 and z > 0.85 and ay < 0.52:  # the bonnet: the lid's seams, bolts, a warning stencil
        g = paint_mask._first(seam(x - 1.465), seam(ay - 0.045) if x < 1.465 else None, bolts(ay, 0.1, 0.09, x - 1.075) if ay < 0.46 else None)
        if g is None and base._stencil(-y, x, 0.12, 1.37, 0.035, (4, 1)):
            g = base.PALE_G
    elif part == 0 and n.z > 0.4 and x > 0.6 and ay > 0.55:  # the front mudguards: a seam where they meet the bonnet, bolts along the outer edge
        g = paint_mask._first(seam(ay - 0.6) if x < 1.45 else None, bolts(x, 0.95, 0.1, ay - 1.08))
    elif part == 0 and n.x < -0.9 and x < -1.8:  # the tail: bolts round the grille
        g = paint_mask._first(bolts(y, -0.5, 0.1, z - 1.005) if ay < 0.53 else None, bolts(z, 0.8, 0.075, ay - 0.545))
    elif part == 2:
        g = _hub_box(x, y, z, n, texel, seam, bolts)
    elif part == 3 and side and z > 1.3:  # the arms: bolts up the rear edge
        g = bolts(z, 1.36, 0.09, x + 1.68)
    return base.NONE_G if g is None else 33 if g == paint_mask.HUB_SEAM_G else g  # 33: about half of the paint, as the Viper's seams


def _hub_box(x, y, z, n, texel, seam, bolts):
    """The marks of the hub's launcher box."""
    top, side, ay, dz = n.z > 0.7, abs(n.y) > 0.9, abs(y), z - TILT[1]
    if n.x > 0.9 and x > -0.15:  # the front plate: bolts round its edge and between the openings
        return paint_mask._first(bolts(y, -0.5, 0.1, abs(dz) - 0.335), bolts(dz, -0.24, 0.12, ay - 0.505), bolts(dz, -0.155, 0.155, ay - 0.155) if abs(dz) < 0.03 else None)
    if n.x < -0.9 and x < -1.9:  # the back plate
        return paint_mask._first(bolts(y, -0.465, 0.155, dz - 0.32), bolts(y, -0.465, 0.155, dz))
    if top or side:
        if -1.95 < x < -1.8 or -0.25 < x < -0.09:  # the two end frames: bolts along the middle
            return bolts(y, -0.45, 0.1, x + (1.88 if x < -1 else 0.17)) if top else bolts(z, TILT[1] - 0.3, 0.1, x + (1.88 if x < -1 else 0.17))
        if -1.27 < x < -1.19:  # the rib
            return bolts(y, -0.45, 0.1, x + 1.23) if top else bolts(z, TILT[1] - 0.3, 0.1, x + 1.23)
    if top and -1.8 < x < -1.27:  # the lid: a stencil, bolts beside it
        if base._stencil(-y, x, -0.24, -1.63, 0.06, (3, 2, 3)):
            return base.PALE_G
        return bolts(x, -1.72, 0.09, ay - 0.42)
    if side and -1.18 < x < -0.56:
        return paint_mask._first(bolts(x, -1.13, 0.1, dz - 0.27), bolts(x, -1.13, 0.1, dz + 0.27))
    if side and -1.8 < x < -1.27:
        return paint_mask._first(seam(dz - 0.2), bolts(x, -1.75, 0.1, dz - 0.27), bolts(x, -1.75, 0.1, dz + 0.27))
    if side and x > -0.44:
        return seam(x + 0.4)
    return None


def _marks(p, n, part, texel):
    if texel < 0.0125:  # only the hub's mask is that fine
        return _hub_marks(p, n, part, texel)
    w, b = max(0.018, 1.05 * texel), max(0.018, 0.8 * texel)
    if part == 0:
        return _hull_marks(p.x, p.y, p.z, n, w, b, texel)
    if part == 2:
        return _box_marks(p.x, p.y, p.z, n, w, b, texel)
    return base.NONE_G


paint_mask.MARKS[KIND] = _marks
paint_mask.WEAR[KIND] = (0.036, 0.6)


def _paint(objs, tint, **kw):
    for o in objs.values():
        if o.type == "MESH":
            o.data.materials[0] = tanks.mask_material(KIND, tint, **kw)
    bpy.context.view_layer.update()


def buy_picture(cam):
    """assets/ui/units/raider.png, as atgm.buy_picture."""
    sc, ground = bpy.context.scene, bpy.data.objects.get("ground")
    sc.render.film_transparent, sc.render.image_settings.color_mode = True, "RGBA"
    if ground is not None:
        ground.hide_render = True
    objs = base.objects(1, ((1.0, 1.0, 1.0),) + tanks.NEUTRAL_SIDE[1:], "u_")
    pose(objs, lift=LIFT)
    objs["hull"].rotation_euler.z = math.radians(212)
    _paint(objs, "steel", plates=False)
    kit.frame_camera(cam, list(objs.values()), elevation=30, res=(160, 100), margin=1.04)
    kit.render(mf.buy_picture(mf.UNITS, ID))
    base.remove(objs)
    sc.render.film_transparent, sc.render.image_settings.color_mode = False, "RGB"
    if ground is not None:
        ground.hide_render = False


base.buy_picture = buy_picture


def check(cam):
    """Close pictures of every match level in both sides' paint, from the front and the rear."""
    for lod in [0] if "--hub" in kit.ARGS else base.levels():
        for name, tint, yaw, lift in (("front", "west", 218, 0.0), ("rear", "east", 40, 0.0), ("lift", "west", 255, LIFT)):
            objs = base.objects(lod, None, "c_")
            pose(objs, lift=lift)
            objs["hull"].rotation_euler.z = math.radians(yaw)
            _paint(objs, tint, hub=lod == 0)
            kit.frame_camera(cam, list(objs.values()), elevation=28, res=(1000, 700), margin=1.06)
            kit.render(os.path.join(base.SHOT_DIR, "raider_check_lod%d_%s.png" % (lod, name)))
            base.remove(objs)


def save_blend(path, lods):
    for i, n in enumerate(lods):
        base.objects(n, tanks.side_colours()[0], "lod%d_" % n)["hull"].location = (0, i * 5.0, 0)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))


base.save_blend = save_blend


def seeds():
    """Print the camouflage seeds whose shares (area-weighted on the painted faces) come nearest 45 / 33 / 22 % on all match levels, first those with
    the base tone under both number plates (a plate is plain base paint, so it shows as a rectangle on another tone) and little of the third, darkest
    tone on the cab and the snout, which made them one black lump in the shade. `--seeds FIRST LAST` searches that range."""
    half = tanks.DIGIT_ASPECT * NUMBER[2]
    under = [Vector((NUMBER[0] + u * half, s * 0.49, NUMBER[1] + v * NUMBER[2] / 2)) for s in (1, -1) for u in (-1, 0, 1) for v in (-1, 0, 1)]
    spots = []
    for lod in base.levels():
        level = []
        for node in NODES:
            g = kit.Geo()
            place(g, node, lod, False)
            base.cull(g, node)
            for f in g.f:
                a, b, c = (g.v[k] for k in f)
                if int(round(g.part[f[0]])) in (0, 2, 3) and (b - a).cross(c - a).z > -1e-4:
                    area = (b - a).cross(c - a).length / 2
                    pts = [(a + b + c) / 3] if area < 0.02 else [a * u + b * v + c * (1 - u - v) for u, v in ((0.6, 0.2), (0.2, 0.6), (0.2, 0.2), (0.33, 0.33))]
                    level += [(q, area / len(pts)) for q in pts]
        spots.append(level)
    first, last = (int(v) for v in (kit.ARGS[kit.ARGS.index("--seeds") + 1:] + ["1", "641"])[:2])
    near = [Vector(d) * 0.05 for d in ((1, 0, 0), (0, 1, 0), (0, 0, 1))]
    rows = []
    for seed in range(first, last):
        paint_mask.CAMO[KIND]["seed"] = seed
        worst, shares, dark = 0.0, [], 0.0
        for level in spots:
            nose = [(paint_mask.camo_zone(q, KIND) == 2, area) for q, area in level if q.x > 0.1]
            dark = max(dark, sum(area for third, area in nose if third) / sum(area for _, area in nose))
            t = [0.0, 0.0, 0.0]
            for q, area in level:
                t[paint_mask.camo_zone(q, KIND)] += area
            s = [v / sum(t) for v in t]
            shares.append(" / ".join("%2.0f" % (100 * v) for v in s))
            worst = max(worst, *(abs(v - want) for v, want in zip(s, (0.45, 0.33, 0.22))))
        off = sum(paint_mask.camo_zone(q, KIND) != 0 for q in under)
        if off > 1 or worst > 0.16 or dark > 0.25:
            continue
        touch = total = 0.0  # where the base tone meets the third: the blend between them reads as the second, a light jagged line
        for q, area in spots[0]:
            z = paint_mask.camo_zone(q, KIND)
            total += area
            if any({z, paint_mask.camo_zone(q + d, KIND)} == {0, 2} for d in near):
                touch += area
        rows.append((off, worst, dark, touch / total, seed, shares))
    for off, worst, dark, touch, seed, shares in sorted(rows, key=lambda q: 0.05 * q[0] + 0.5 * q[1] + 0.3 * q[2] + 8 * q[3])[:8]:
        print("SEED %3d  plate corners off %2d  worst %.3f  third tone on the nose %.2f  base against third %.4f  %s" % (seed, off, worst, dark, touch, "   ".join(shares)))


if __name__ == "__main__":
    if "--seeds" in kit.ARGS:
        seeds()
    else:
        if "--check" in kit.ARGS:  # before save_blend fills the scene
            keep = base.verify
            base.verify = lambda lods: (check(bpy.context.scene.camera), keep(lods))[1]
        base.main()
