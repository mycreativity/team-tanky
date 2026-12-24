"""The Gecko (unit id laser, #349; wiki Spec-2026-12-22-gecko-design): the small laser vehicle, from its Sculta parts to the game's files.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/laser.py -- \\
        [--no-render] [--hub] [--save-blend shots/blend/laser/NN-<step>.blend] [--check]

Built with the Viper's module (atgm.py): this one gives it another unit's names, nodes, plates and marks, so there is one path from Sculta to the
game. Parts: tools/sculta/units/laser/lod<N>/laser_{hull,turret,gun}*.sculta, in the vehicle's frame. The running gear is the Lynx's at GEAR_SCALE.
Nodes: hull > turret (the head and the two cooling wings) > gun (the lens barrel) > muzzle (the lens). The wings' panels are _PART 8: metal that
glows with the beam's heat in the game (src/render/tank_view.js). `--check` writes check pictures to shots/tanks/laser_*.png.
"""

import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import atgm as base  # noqa: E402
import model_files as mf  # noqa: E402
import paint_mask  # noqa: E402
import props as kit  # noqa: E402
import tanks  # noqa: E402

NODES = {"hull": (None, (0.0, 0.0, 0.0)), "turret": ("hull", (0.0, 0.0, 0.94)), "gun": ("turret", (0.3, 0.0, 1.36))}
MUZZLE = (0.93, 0.0, 1.36)
GEAR_SCALE, GEAR_DX = 0.82, -0.2
WING_TILT, WING_ROOT = math.radians(28), (0.27, 1.38)  # the wings of laser_turret.sculta: their tilt, the y and z of their root

base.ID, base.KIND = "laser", "tank_laser"
base.PARTS = os.path.join(kit.ROOT, "tools", "sculta", "units", "laser")
HUB_LIMITS = {"laser": 16000}  # triangles (the design page)
LIMITS = {"laser": (3500, 1400)}  # lod1, lod2; lod3: model_files.py LOD3
base.HUB_LIMITS, base.LIMITS = HUB_LIMITS, LIMITS
base.NODES, base.MUZZLE = NODES, MUZZLE
base.TONES.update({"fit": tanks.paint(tone=tanks.NEUTRAL, grime=0.1), "wing": tanks.metal(tanks.hexc("#34373a"), 0.6), "lens": tanks.glow(tanks.hexc("#2a1012"))})


def gear(geo, lod):
    """The Lynx's running gear (as atgm.lynx_gear), GEAR_SCALE of its size."""
    src = kit.Geo()
    keep, base.GEAR_DX = base.GEAR_DX, 0.0
    _lynx_gear(src, lod, closed=lod == 0)
    base.GEAR_DX = keep
    ids, shaders = [], {}

    def scaled(shader):  # its shaders know the wheels by their place on the Lynx
        def shade(c):
            p = c.p
            c.p = Vector(((p.x - GEAR_DX) / GEAR_SCALE, p.y / GEAR_SCALE, p.z / GEAR_SCALE))
            try:
                return shader(c)
            finally:
                c.p = p
        return shade
    for v, part in zip(src.v, src.part):
        ids.append(geo.vert(Vector((v.x * GEAR_SCALE + GEAR_DX, v.y * GEAR_SCALE, v.z * GEAR_SCALE)), part))
    for i, f in enumerate(src.f):
        sh = src.shader[i]
        geo.f.append(tuple(ids[k] for k in f))
        geo.shader.append(shaders.setdefault(id(sh), scaled(sh)))
        geo.nmode.append(src.nmode[i])
        geo.cid.append(src.cid[i])
    geo.uv += src.uv
    geo.uv2 += src.uv2


_lynx_gear, base.lynx_gear = base.lynx_gear, gear


def plates(geos, lod):
    """The two-digit number on both skirts, the side's logo on the front deck."""
    sh = base.TONES["army"]
    for s in (1, -1):
        tanks.number_plate(geos["hull"], (-0.25, s * 1.108, 0.72), (0, s, 0), 0.2, 0, sh)
    tanks.logo_plate(geos["hull"], (1.36, 0.14, 0.7885) if lod else (1.3642, 0.14, 0.7997),  # the hub's lid lies 1.1 cm proud
                      (0.3535, 0, 0.9354), 0.4, 0, sh)  # reads from the front (owner)


base.plates = plates


def build(lod):
    """{node: geo} at level `lod`, in the vehicle's frame."""
    out = {}
    for node in NODES:
        g = out[node] = kit.Geo()
        base.place(g, node, lod)
        first = None
        if node == "hull":
            if lod == 0:
                first = len(g.f)  # the running gear, seen from inside and from below on the hub (#479)
            gear(g, lod)
        base.cull(g, node, gear=first)
    plates(out, lod)
    kit.finalize([out["hull"]], 0.0, 1.2)
    kit.finalize([out["turret"], out["gun"]], None, 0.6)
    for g in out.values():
        tanks.unjitter(g, every=True)
    return out


def pose(objs, *_, yaw=0.0, **__):
    """Turn the turret `yaw` radians (left +); nothing unfolds."""
    objs["turret"].rotation_euler = (0.0, 0.0, yaw)
    bpy.context.view_layer.update()


base.build, base.pose = build, pose
_bake = base.bake
base.bake = lambda lods, path, size: _bake(lods, path, size, kind="tank_laser")  # its default is the Viper's


# ---------------------------------------------------------------------------
# The mask's markings (G), functions of the place in the vehicle's frame
# ---------------------------------------------------------------------------


def _marks(p, n, part, texel):
    x, y, z = p.x, p.y, p.z
    w, b = max(0.018, 1.05 * texel), max(0.018, 0.8 * texel)
    side, top = abs(n.y) > 0.9, n.z > 0.7
    if part == 0 and side and abs(y) > 1.0:  # the skirts: panel seams, bolts, a stencil
        if any(abs(x - c) < w / 2 for c in (-1.05, 0.35, 0.95)):
            return base.LINE_G
        if base._row(x, z, -1.62, 1.2, 13, 0.84, b):
            return base.BOLT_G
        if base._stencil(x if y < 0 else -x, z, -0.95 if y < 0 else 0.6, 0.62, 0.07, (2, 3)):
            return base.PALE_G
    elif part == 0 and top and x > 0.95 and abs(y) < 0.7:  # the front deck: the engine's lid, bolts
        if base._rect(x, y, 1.06, 1.58, -0.2, 0.6, w):
            return base.LINE_G
        if base._row(y, x, -0.12, 0.52, 5, 1.1, b) or base._row(y, x, -0.12, 0.52, 5, 1.54, b):
            return base.BOLT_G
    elif part == 0 and top and abs(y) > 0.68:  # the shelves: tread plate where a man steps
        if -0.6 < x < 0.6 and abs(y) > 0.75:
            return base._tread(x, y, texel)
        if abs(x + 0.66) < w / 2 or abs(x - 0.64) < w / 2:
            return base.LINE_G
    elif part == 0 and top and z > 0.9:  # the deck round the turret, a panel's seam behind it
        if abs(x + 0.9) < w / 2 or abs(math.hypot(x, y) - 0.6) < w / 2:
            return base.LINE_G
        if base._row(x, abs(y), -0.75, 0.75, 9, 0.64, b):
            return base.BOLT_G
    elif part == 0 and n.x < -0.8:  # the rear: a service door
        if base._rect(y, z, -0.2, 0.2, 0.5, 0.88, w):
            return base.LINE_G
        if abs(y + 0.12) < 0.04 and abs(z - 0.7) < 0.02:
            return base.SLAT_G
    elif part == 2 and side:  # the head's cheeks: a cover with bolts
        if base._rect(x, z, -0.5, 0.3, 1.14, 1.34, w):
            return base.LINE_G
        if base._row(x, z, -0.44, 0.24, 5, 1.18, b):
            return base.BOLT_G
    elif part == 2 and top and abs(y) < 0.34 and z > 1.55:  # the head's roof
        if abs(x + 0.4) < w / 2 or abs(x - 0.06) < w / 2:
            return base.LINE_G
        if base._row(y, x, -0.2, 0.2, 4, -0.5, b):
            return base.BOLT_G
    elif part == 3 and abs(x - 0.72) < w / 2:
        return base.LINE_G
    return base.NONE_G


paint_mask.MARKS["tank_laser"] = _marks
paint_mask.WEAR["tank_laser"] = (0.05, 0.6)


def buy_picture(cam):
    """assets/ui/units/laser.png, as atgm.buy_picture."""
    sc, ground = bpy.context.scene, bpy.data.objects.get("ground")
    sc.render.film_transparent, sc.render.image_settings.color_mode = True, "RGBA"
    if ground is not None:
        ground.hide_render = True
    objs = base.objects(1, ((1.0, 1.0, 1.0),) + tanks.NEUTRAL_SIDE[1:], "u_")
    objs["hull"].rotation_euler.z = math.radians(212)
    _paint(objs, "steel", plates=False)
    kit.frame_camera(cam, list(objs.values()), elevation=30, res=(160, 100), margin=1.04)
    kit.render(mf.buy_picture(mf.UNITS, "laser"))
    base.remove(objs)
    sc.render.film_transparent, sc.render.image_settings.color_mode = False, "RGB"
    if ground is not None:
        ground.hide_render = False


base.buy_picture = buy_picture


def _paint(objs, tint, **kw):
    for o in objs.values():
        if o.type == "MESH":
            o.data.materials[0] = tanks.mask_material("tank_laser", tint, **kw)
    bpy.context.view_layer.update()


def check(cam):
    """Close pictures of the near model in both sides' paint, from the front and the rear."""
    for name, tint, yaw in (("front", "west", 218), ("rear", "east", 40)):
        objs = base.objects(1, None, "c_")
        objs["hull"].rotation_euler.z = math.radians(yaw)
        _paint(objs, tint)
        kit.frame_camera(cam, list(objs.values()), elevation=28, res=(1100, 760), margin=1.06)
        kit.render(os.path.join(base.SHOT_DIR, "laser_check_%s.png" % name))
        base.remove(objs)


def save_blend(path, lods):
    for i, n in enumerate(lods):
        base.objects(n, tanks.side_colours()[0], "lod%d_" % n)["hull"].location = (0, i * 5.0, 0)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))


base.save_blend = save_blend

if __name__ == "__main__":
    base.main()
    if "--check" in kit.ARGS:
        check(bpy.context.scene.camera)
