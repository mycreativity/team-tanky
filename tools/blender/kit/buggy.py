"""The Hare (unit id buggy) as a small MRAP (#376; wiki Spec-2026-12-22-hare-mrap-design), from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/buggy.py -- \\
        [--no-render] [--hub] [--save-blend shots/blend/buggy/NN-<step>.blend] [--check] [--seeds]

Built with the Viper's module (atgm.py), as the Gecko's (laser.py): this one gives it another unit's names, nodes, plates and marks. Parts:
tools/sculta/units/buggy/lod<N>/buggy_{hull,turret,gun}*.sculta, in the vehicle's frame. Nodes: hull > turret (the open gun ring with its shields)
> gun > muzzle, at (0.4, 0, 2.1) as RULES.buggy says. `--check` writes check pictures to shots/tanks/buggy_check_*.png; `--seeds` prints the
camouflage's shares per seed (paint_mask.CAMO) and builds nothing.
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

ID, KIND = "buggy", "tank_buggy"
NODES = {"hull": (None, (0.0, 0.0, 0.0)), "turret": ("hull", (0.0, 0.0, 1.85)), "gun": ("turret", (-0.1, 0.0, 2.1))}
MUZZLE = (0.4, 0.0, 2.1)
WHEEL_X, WHEEL_R = (1.22, -1.18), 0.48
SPARE = (0.3, 1.42, 0.43)  # the spare wheel's y, z and radius: its axle lies along x
LEAN = math.radians(9.9)  # the cell's walls lean in
WALL = lambda z: 1.0 - (z - 1.08) * math.tan(LEAN)  # noqa: E731  |y| of the wall at height z

base.ID, base.KIND = ID, KIND
base.PARTS = os.path.join(kit.ROOT, "tools", "sculta", "units", ID)
HUB_LIMITS = {"buggy": 10000}  # triangles (the owner, 20 December 2026)
LIMITS = {"buggy": (2500, 1200)}  # lod1, lod2; lod3: model_files.py LOD3
base.HUB_LIMITS, base.LIMITS = HUB_LIMITS, LIMITS
base.NODES, base.MUZZLE = NODES, MUZZLE


def wheel_shader(c):
    """A tyre with dust low down round a dull olive rim, by the distance from the axle; the spare wheel is clean."""
    p = c.p
    if p.x < -1.72:
        d, dust = math.hypot(p.y - SPARE[0], p.z - SPARE[1]) / SPARE[2], 0.12
        flat = abs(c.fn.x)
    else:
        x = min(WHEEL_X, key=lambda w: abs(w - p.x))
        d, dust = math.hypot(p.x - x, p.z - WHEEL_R) / WHEEL_R, 0.45 * (1.0 - kit.smooth(0.1, 0.75, p.z))
        flat = abs(c.fn.y)
    back = p.x >= -1.72 and c.fn.y * p.y < -0.995 * abs(p.y)  # the inner side: all rubber (#441)
    tone = kit.hexc("#6d7159") if d < 0.61 and (flat < 0.995 or d < 0.56) and not back else kit.hexc("#34322f")
    return kit.mul3(kit.lerp3(tone, tanks.TRACK_MUD, dust), kit.lerp(0.5, 1.06, kit.smooth(0.08, 0.6, c.ao)))


base.TONES.update({"fit": tanks.paint(tone=tanks.NEUTRAL, grime=0.1), "wheel": wheel_shader})
base.lynx_gear = lambda geo, lod: None  # wheels of its own, in the hull's part


def plates(geos, lod):
    """The two-digit number on both doors under the front window, the side's logo on the roof behind the gun ring."""
    sh = base.TONES["army"]
    for s in (1, -1):
        z = 1.27
        tanks.number_plate(geos["hull"], (0.42, s * (WALL(z) + (0.019 if lod == 0 else 0.004)), z), (0, s * math.cos(LEAN), math.sin(LEAN)), 0.24, 0, sh)
    tanks.logo_plate(geos["hull"], (-0.98, 0.0, 1.864), (0, 0, 1), 0.62, 0, sh, right=(0, -1, 0))  # read with the front up


base.plates = plates


def build(lod):
    """{node: geo} at level `lod`, in the vehicle's frame."""
    out = {}
    for node in NODES:
        g = out[node] = kit.Geo()
        base.place(g, node, lod)
        base.cull(g, node, backs=lod == 0)
    plates(out, lod)
    kit.finalize([out["hull"]], 0.0, 1.2)
    kit.finalize([out["turret"], out["gun"]], None, 0.6)
    for g in out.values():
        tanks.unjitter(g, every=True)
    return out


def pose(objs, *_, yaw=0.0, **__):
    """Turn the turret `yaw` radians (left +)."""
    objs["turret"].rotation_euler = (0.0, 0.0, yaw)
    bpy.context.view_layer.update()


base.build, base.pose = build, pose
_bake = base.bake
base.bake = lambda lods, path, size: _bake(lods, path, size, kind=KIND)  # its default is the Viper's


# ---------------------------------------------------------------------------
# The mask's markings (G), functions of the place in the vehicle's frame
# ---------------------------------------------------------------------------


def _hub_marks(p, n, part, texel):
    """The hub's marks (1024 px): grooves with a lit edge, round bolt heads, small stencils. What the hub models itself (doors, hinges, the bonnet's lid)
    is not painted again."""
    x, y, z = p.x, p.y, p.z
    seam = lambda d: paint_mask._hub_seam(d, texel)  # noqa: E731
    bolts = lambda u, u0, pitch, v: paint_mask._hub_bolt(paint_mask._along(u, u0, pitch), v, texel)  # noqa: E731
    side, top = abs(n.y) > 0.9, n.z > 0.7
    g = None
    if part == 0 and side and z > 1.1 and abs(y) > 0.8:
        if 0.09 < x < 0.79:  # the door: bolts round its edge
            g = paint_mask._first(bolts(z, 1.18, 0.112, x - 0.75), bolts(x, 0.17, 0.116, z - 1.15))
        elif x < 0.06:  # the wall behind it: two seams, bolts along the knee and under the roof
            g = paint_mask._first(seam(x + 0.2), seam(x + 0.86), bolts(x, -1.7, 0.1, z - 1.13), bolts(x, -1.7, 0.1, z - 1.83))
            if g is None and base._stencil(x if y < 0 else -x, z, -0.78 if y < 0 else 0.3, 1.36, 0.05, (3, 2)):
                g = base.PALE_G
    elif part == 0 and top and z > 1.84:  # the roof: plate seams, bolts round the ring and along the edges
        r, a = math.hypot(x, y), math.atan2(y, x)
        g = paint_mask._first(seam(x + 1.36), paint_mask._hub_bolt(paint_mask._along(a, 0.0, math.pi / 16) * r, r - 0.58, texel) if r < 0.65 else None,
                              bolts(x, -1.3, 0.12, abs(y) - 0.75) if x < 0.6 else None, bolts(y, -0.6, 0.12, x + 1.42))
    elif part == 0 and top and 1.05 < x < 1.75 and abs(y) < 0.54:  # the bonnet's lid: bolts along its sides, a warning stencil
        g = bolts(x, 1.16, 0.1, abs(y) - 0.48)
        if g is None and base._stencil(-y, x, -0.4, 1.6, 0.045, (4, 2)):
            g = base.PALE_G
    elif part == 0 and top and abs(y) > 0.68 and 0.8 < x < 1.6 and z < 1.3:  # the mudguards: tread plate where a man steps
        g = base._tread(x, y, texel)
    elif part == 0 and n.x < -0.9 and x < -1.7 and z > 1.1:  # the rear door: bolts round its edge, a seam down the middle
        g = paint_mask._first(bolts(y, -0.63, 0.105, z - 1.17), bolts(y, -0.63, 0.105, z - 1.73), seam(y + 0.18))
    elif part == 2 and top and z < 1.95:  # the hatch's leaves: bolts along the rim
        r, a = math.hypot(x, y), math.atan2(y, x)
        g = paint_mask._hub_bolt(paint_mask._along(a, 0.1, math.pi / 14) * r, r - 0.36, texel)
    return base.NONE_G if g is None else 33 if g == paint_mask.HUB_SEAM_G else g  # 33: about half of the paint, as the Viper's seams


def _marks(p, n, part, texel):
    if texel < 0.0095:  # only the hub's mask is that fine
        return _hub_marks(p, n, part, texel)
    x, y, z = p.x, p.y, p.z
    w, b = max(0.018, 1.05 * texel), max(0.018, 0.8 * texel)
    side, top = abs(n.y) > 0.9, n.z > 0.7
    if part == 0 and side and z > 1.06 and x < 1.06:  # the cell's walls: a door each side, its hinges, a seam, bolts along the knee
        if base._rect(x, z, 0.1, 0.8, 1.12, 1.81, w):
            return base.LINE_G
        if 0.8 < x < 0.88 and min(abs(z - 1.22), abs(z - 1.7)) < 0.03 or 0.14 < x < 0.24 and abs(z - 1.42) < 0.018:
            return base.SLAT_G
        if abs(x + 0.2) < w / 2:
            return base.LINE_G
        if base._row(x, z, -1.7, -0.28, 10, 1.12, b) or base._row(x, z, -1.7, -0.28, 10, 1.83, b):
            return base.BOLT_G
    elif part == 0 and top and z > 1.84:  # the roof: a plate seam before and behind the logo, bolts round the ring and along the edges
        if abs(x + 1.36) < w / 2 or abs(math.hypot(x, y) - 0.57) < w / 2:
            return base.LINE_G
        if base._row(x, abs(y), -1.28, 0.5, 11, 0.74, b):
            return base.BOLT_G
    elif part == 0 and top and x > 1.0 and abs(y) < 0.62:  # the bonnet: the engine's lid, louvres at its rear end
        if base._rect(x, y, 1.1, 1.72, -0.52, 0.52, w):
            return base.LINE_G
        if 1.13 < x < 1.25 and 0.12 < abs(y) < 0.46 and math.floor((x - 1.13) / 0.04) % 2 == 0:
            return base.SLAT_G
    elif part == 0 and top and abs(y) > 0.68:  # the mudguards: tread plate where a man steps
        if 0.8 < x < 1.6:
            return base._tread(x, y, texel)
    elif part == 0 and n.x < -0.9 and x < -1.7 and z > 1.06:  # the rear: the crew's door
        if base._rect(y, z, -0.7, 0.7, 1.12, 1.78, w):
            return base.LINE_G
        if base._row(z, abs(y), 1.18, 1.72, 5, 0.77, b):
            return base.BOLT_G
    elif part == 2 and (side or n.x > 0.7):  # the shields' plates: bolts low down
        if base._row(x if side else abs(y), z, -0.3 if side else 0.14, 0.14 if side else 0.4, 4, 2.0, b):
            return base.BOLT_G
    return base.NONE_G


paint_mask.MARKS[KIND] = _marks
paint_mask.WEAR[KIND] = (0.05, 0.6)


def _paint(objs, tint, **kw):
    for o in objs.values():
        if o.type == "MESH":
            o.data.materials[0] = tanks.mask_material(KIND, tint, **kw)
    bpy.context.view_layer.update()


def buy_picture(cam):
    """assets/ui/units/buggy.png, as atgm.buy_picture."""
    sc, ground = bpy.context.scene, bpy.data.objects.get("ground")
    sc.render.film_transparent, sc.render.image_settings.color_mode = True, "RGBA"
    if ground is not None:
        ground.hide_render = True
    objs = base.objects(1, ((1.0, 1.0, 1.0),) + tanks.NEUTRAL_SIDE[1:], "u_")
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
        for name, tint, yaw in (("front", "west", 218), ("rear", "east", 40)):
            objs = base.objects(lod, None, "c_")
            objs["hull"].rotation_euler.z = math.radians(yaw)
            _paint(objs, tint, hub=lod == 0)
            kit.frame_camera(cam, list(objs.values()), elevation=28, res=(1000, 700), margin=1.06)
            kit.render(os.path.join(base.SHOT_DIR, "buggy_check_lod%d_%s.png" % (lod, name)))
            base.remove(objs)


def save_blend(path, lods):
    for i, n in enumerate(lods):
        base.objects(n, tanks.side_colours()[0], "lod%d_" % n)["hull"].location = (0, i * 5.0, 0)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))


base.save_blend = save_blend


def seeds():
    """Print the camouflage seeds whose shares (area-weighted on the painted faces) come nearest 45 / 33 / 22 % on all match levels."""
    spots = []
    for lod in base.levels():
        level = []
        for node in ("hull", "turret"):
            g = kit.Geo()
            base.place(g, node, lod)
            base.cull(g, node)
            for f in g.f:
                a, b, c = (g.v[k] for k in f)
                if int(round(g.part[f[0]])) in (0, 2) and (b - a).cross(c - a).z > -1e-4:
                    area = (b - a).cross(c - a).length / 2
                    k = 4 if area > 0.02 else 1  # sample a large face in several places
                    pts = [(a + b + c) / 3] if k == 1 else [a * u + b * v + c * (1 - u - v) for u, v in ((0.6, 0.2), (0.2, 0.6), (0.2, 0.2), (0.33, 0.33))]
                    level += [(q, area / len(pts)) for q in pts]
        spots.append(level)
    rows = []
    for seed in range(1, 161):
        paint_mask.CAMO[KIND]["seed"] = seed
        worst, shares = 0.0, []
        for level in spots:
            t = [0.0, 0.0, 0.0]
            for q, area in level:
                t[paint_mask.camo_zone(q, KIND)] += area
            s = [v / sum(t) for v in t]
            shares.append(" / ".join("%2.0f" % (100 * v) for v in s))
            worst = max(worst, *(abs(v - want) for v, want in zip(s, (0.45, 0.33, 0.22))))
        rows.append((worst, seed, shares))
    for worst, seed, shares in sorted(rows)[:8]:
        print("SEED %3d  worst %.3f  %s" % (seed, worst, "   ".join(shares)))


if __name__ == "__main__":
    if "--seeds" in kit.ARGS:
        seeds()
    else:
        if "--check" in kit.ARGS:  # before save_blend fills the scene
            keep = base.verify
            base.verify = lambda lods: (check(bpy.context.scene.camera), keep(lods))[1]
        base.main()
