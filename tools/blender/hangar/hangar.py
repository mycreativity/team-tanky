"""The modelled hangar behind the screens (#406): the Sculta parts (tools/sculta/hangar/*.glb) with their paint, the light, and the bake.

    Blender -b --factory-startup -P tools/blender/hangar/hangar.py -- --preview hub,unit [--samples 48] [--door 1] [--no-gear] [--out DIR]
    Blender -b --factory-startup -P tools/blender/hangar/hangar.py -- --bake all|floor|shell|steel|gear [--samples 256] --out DIR

Axes: x right, y into the hall (the game's -z), z up; metres; the painted hall's measures (src/journey/stage/frames.js).
The light is linear, so it is baked in two maps: `base` (skylights, windows, lamps, floods) and `door` (the day through the open roller
door); the game adds door * how far it is open. Groups, each with one atlas: floor, shell, steel, gear.
A bake writes <group>_albedo.png (sRGB), <group>_base.exr, <group>_door.exr and <group>.glb; pack.py makes the game's files of them.
"""
import argparse, math, os, sys
import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
PARTS = os.path.join(ROOT, "tools", "sculta", "hangar")
ap = argparse.ArgumentParser(prog="hangar.py")
ap.add_argument("--preview", default="")
ap.add_argument("--bake", default="")
ap.add_argument("--samples", type=int, default=48)
ap.add_argument("--door", type=float, default=1.0)
ap.add_argument("--no-gear", action="store_true")
ap.add_argument("--size", default="1266x585")
ap.add_argument("--out", default=os.path.join(ROOT, "shots", "hangar"))
A = ap.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
os.makedirs(A.out, exist_ok=True)
A.out = os.path.abspath(A.out)

HATCH = (2.54, 8.06, 4.14, 15.06)          # x0, x1, y0, y1 of the lift's rim
FLOOR = (-7.0, 28.0, -8.0, 33.0)           # what the floor's atlas covers
SIZES = {"floor": (2048, 1024), "shell": (2048, 1024), "steel": (1024, 512), "gear": (1024, 512)}  # albedo, light

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "METAL"
    scene.cycles.device = "GPU"
except Exception as err:
    print("no GPU:", err)
scene.cycles.samples = A.samples
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 8
scene.cycles.diffuse_bounces = 6


# ---------------------------------------------------------------- paint
class Paint:
    """A small node kit: every surface is its colour with stains in the hall's own metres."""

    def __init__(self, name, rough=0.8):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.N, self.L = self.m.node_tree.nodes, self.m.node_tree.links.new
        self.b = self.N["Principled BSDF"]
        self.b.inputs["Roughness"].default_value = rough
        self.b.inputs["Specular IOR Level"].default_value = 0.25
        g = self.N.new("ShaderNodeNewGeometry")
        self.p = g.outputs["Position"]
        s = self.N.new("ShaderNodeSeparateXYZ"); self.L(self.p, s.inputs[0])
        self.x, self.y, self.z = s.outputs
        n = self.N.new("ShaderNodeSeparateXYZ"); self.L(g.outputs["Normal"], n.inputs[0])
        self.nz = n.outputs[2]

    def put(self, v, s):
        if hasattr(v, "links"): self.L(v, s)
        elif isinstance(v, tuple) and len(s.default_value) == 4 and len(v) == 3: s.default_value = v + (1.0,)
        else: s.default_value = v

    def f(self, op, a, b=0.0, c=0.0):
        n = self.N.new("ShaderNodeMath"); n.operation = op
        for v, s in zip((a, b, c), n.inputs): self.put(v, s)
        return n.outputs[0]

    def ramp(self, v, a, b, lo=0.0, hi=1.0):
        n = self.N.new("ShaderNodeMapRange"); n.interpolation_type = "SMOOTHSTEP"
        for x, s in zip((v, a, b, lo, hi), n.inputs): self.put(x, s)
        return n.outputs[0]

    def mix(self, k, a, b):
        n = self.N.new("ShaderNodeMix"); n.data_type = "RGBA"
        self.put(k, n.inputs[0]); self.put(a, n.inputs[6]); self.put(b, n.inputs[7])
        return n.outputs[2]

    def noise(self, scale, stretch=(1, 1, 1), detail=5.0, rough=0.6, shift=0.0):
        m = self.N.new("ShaderNodeMapping"); m.inputs["Scale"].default_value = stretch; m.inputs["Location"].default_value = (shift, shift * 0.7, shift * 1.3)
        self.L(self.p, m.inputs[0])
        n = self.N.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = detail; n.inputs["Roughness"].default_value = rough
        self.L(m.outputs[0], n.inputs["Vector"])
        return n.outputs["Fac"]

    def band(self, v, at, half, soft=0.012):
        """1 within `half` of `at`."""
        return self.ramp(self.f("ABSOLUTE", self.f("SUBTRACT", v, at)), half + soft, half)

    def between(self, v, a, b, soft=0.01):
        return self.f("MULTIPLY", self.ramp(v, a - soft, a), self.ramp(v, b + soft, b))

    def every(self, v, step, half, soft=0.01, shift=0.0):
        m = self.f("PINGPONG", self.f("ADD", v, shift), step / 2)
        return self.ramp(m, half + soft, half)

    def mul(self, *v):
        r = v[0]
        for x in v[1:]: r = self.f("MULTIPLY", r, x)
        return r

    def most(self, *v):
        r = v[0]
        for x in v[1:]: r = self.f("MAXIMUM", r, x)
        return r

    def done(self, colour):
        self.put(colour, self.b.inputs["Base Color"])
        return self.m


def worn(name, colour, dark=0.6, rough=0.6, edge=None, k=0.55, scale=1.4):
    """Painted metal or wood: patches, fine speckle, dust on what looks up."""
    p = Paint(name, rough)
    c = p.mix(p.ramp(p.noise(scale), 0.35, 0.7, 0.0, k), colour, tuple(v * dark for v in colour))
    c = p.mix(p.ramp(p.noise(9.0, detail=8), 0.6, 0.72, 0.0, 0.5), c, edge or tuple(min(1.0, v * 1.7 + 0.03) for v in colour))
    c = p.mix(p.ramp(p.nz, 0.6, 1.0, 0.0, 0.3), c, (0.3, 0.3, 0.29))
    return p.done(c)


def wall_paint(name, upper, lower, line, dado=1.5):
    """Plastered concrete with a painted lower part, rain streaks from the eaves and dirt at the foot."""
    p = Paint(name, 0.9)
    c = p.mix(p.ramp(p.noise(0.45, detail=8), 0.35, 0.68, 0.0, 0.7), upper, tuple(v * 0.72 for v in upper))
    c = p.mix(p.ramp(p.noise(2.2, detail=8, shift=9), 0.52, 0.66, 0.0, 0.35), c, tuple(min(1, v * 1.35) for v in upper))
    streak = p.mul(p.ramp(p.noise(1.0, (2.6, 2.6, 0.09), detail=6), 0.52, 0.7), p.ramp(p.z, 2.0, 8.5, 0.15, 0.8))
    c = p.mix(streak, c, (0.085, 0.085, 0.08))
    panel = p.most(p.every(p.z, 2.75, 0.012, 0.02, 0.0), p.mul(p.every(p.f("ADD", p.x, p.y), 4.0, 0.01, 0.02, 0.2), 0.8))
    c = p.mix(p.f("MULTIPLY", panel, 0.55), c, (0.07, 0.075, 0.08))
    chips = p.ramp(p.noise(3.2, detail=9, rough=0.7, shift=4), 0.58, 0.63)
    low = p.mix(p.ramp(p.noise(1.1, shift=3), 0.35, 0.7, 0, 0.6), lower, tuple(v * 0.6 for v in lower))
    c = p.mix(p.mul(p.ramp(p.z, dado + 0.01, dado), p.f("SUBTRACT", 1.0, p.mul(chips, 0.8))), c, low)
    c = p.mix(p.mul(p.band(p.z, dado + 0.06, 0.05), p.f("SUBTRACT", 1.0, chips)), c, line)
    c = p.mix(p.mul(p.ramp(p.z, 0.9, 0.0), p.ramp(p.noise(1.6, shift=7), 0.3, 0.7, 0.35, 1.0), 0.8), c, (0.06, 0.055, 0.05))
    return p.done(c)


def roof_paint():
    p = Paint("roof", 0.7)
    base = (0.13, 0.155, 0.18)
    rib = p.ramp(p.f("SINE", p.f("MULTIPLY", p.y, 2 * math.pi / 0.42)), -0.6, 0.9)
    c = p.mix(rib, tuple(v * 0.55 for v in base), tuple(v * 1.25 for v in base))
    c = p.mix(p.mul(p.ramp(p.noise(0.7, (1, 0.35, 1), detail=7), 0.52, 0.7), 0.7), c, (0.13, 0.085, 0.055))
    return p.done(c)


def floor_paint():
    p = Paint("floor", 0.45)
    base = (0.185, 0.188, 0.188)
    c = p.mix(p.ramp(p.noise(0.28, detail=9, rough=0.65), 0.35, 0.66), base, (0.085, 0.088, 0.09))
    c = p.mix(p.ramp(p.noise(1.3, detail=10, rough=0.72, shift=5), 0.45, 0.68, 0, 0.6), c, (0.27, 0.255, 0.23))
    c = p.mix(p.ramp(p.noise(14, detail=6, shift=2), 0.55, 0.7, 0, 0.35), c, (0.06, 0.06, 0.06))
    wear = p.ramp(p.noise(2.4, detail=10, rough=0.75, shift=11), 0.60, 0.50)  # 1: the paint is still there
    wear = p.f("ADD", p.f("MULTIPLY", wear, 0.75), 0.12)
    hall = p.ramp(p.x, 21.9, 21.85)
    white = p.most(
        p.mul(p.most(p.band(p.x, 1.45, 0.075), p.band(p.x, 9.15, 0.075)), p.between(p.y, -7.4, 31.2)),
        p.mul(p.most(*[p.band(p.y, v, 0.06) for v in (0.9, 6.9, 13.35, 20.35, 27.2)]), p.between(p.x, 11.6, 21.4)),
        p.mul(p.band(p.x, 11.6, 0.06), p.between(p.y, 0.9, 27.2)))
    c = p.mix(p.mul(white, wear, hall), c, (0.72, 0.71, 0.67))
    stripes = p.ramp(p.f("SINE", p.f("MULTIPLY", p.f("ADD", p.x, p.y), 2 * math.pi / 1.1)), -0.06, 0.06)
    strip = p.most(p.mul(p.between(p.y, 31.3, 32.0), p.between(p.x, 1.6, 12.4)),
                   p.mul(p.between(p.x, HATCH[0] - 0.42, HATCH[1] + 0.42), p.between(p.y, HATCH[2] - 0.42, HATCH[3] + 0.42)))
    c = p.mix(p.mul(strip, wear), c, p.mix(stripes, (0.035, 0.035, 0.035), (0.68, 0.42, 0.03)))
    joint = p.most(p.every(p.x, 5.8, 0.012, 0.014, 0.35), p.every(p.y, 5.8, 0.012, 0.014, 1.9))
    c = p.mix(p.f("MULTIPLY", joint, 0.85), c, (0.04, 0.04, 0.04))
    for i, (cx, half) in enumerate(((3.75, 0.34), (6.85, 0.34), (4.2, 0.24), (6.5, 0.2))):  # tracks and tyres down the lane
        t = p.mul(p.ramp(p.f("ABSOLUTE", p.f("SUBTRACT", p.f("ADD", p.x, p.f("MULTIPLY", p.noise(0.12, shift=i * 3.0), 0.8)), cx + 0.4)), half + 0.1, half - 0.1),
                  p.ramp(p.noise(1.0, (3, 0.25, 1), detail=7, shift=i), 0.42, 0.66), p.ramp(p.y, 2.0, 16.0, 0.25, 0.75))
        c = p.mix(t, c, (0.05, 0.048, 0.046))
    oil = p.mul(p.ramp(p.noise(0.55, detail=4, shift=21), 0.62, 0.72), 0.75)
    c = p.mix(oil, c, (0.045, 0.042, 0.038))
    return p.done(c)


def shutter_paint():
    p = Paint("shutter", 0.5)
    t = p.f("FRACT", p.f("DIVIDE", p.z, 0.2))
    c = p.mix(p.ramp(t, 0.0, 0.85), (0.16, 0.19, 0.215), (0.33, 0.37, 0.4))
    c = p.mix(p.ramp(t, 0.9, 0.96), c, (0.045, 0.05, 0.055))
    c = p.mix(p.mul(p.ramp(p.noise(1.0, (2.2, 1, 0.16), detail=7), 0.54, 0.7), 0.75), c, (0.19, 0.105, 0.06))
    c = p.mix(p.mul(p.ramp(p.z, 1.5, 0.0), p.ramp(p.noise(2.0, shift=5), 0.35, 0.65), 0.7), c, (0.07, 0.065, 0.06))
    return p.done(c)


def hazard_paint():
    p = Paint("hazard", 0.55)
    s = p.ramp(p.f("SINE", p.f("MULTIPLY", p.f("ADD", p.f("ADD", p.x, p.y), p.z), 2 * math.pi / 0.62)), -0.08, 0.08)
    c = p.mix(s, (0.03, 0.03, 0.03), (0.72, 0.43, 0.03))
    return p.done(p.mix(p.ramp(p.noise(6, detail=8), 0.57, 0.64, 0, 0.85), c, (0.16, 0.15, 0.14)))


def tread_paint():
    p = Paint("tread", 0.4)
    u, v = p.f("ADD", p.x, p.y), p.f("SUBTRACT", p.x, p.y)
    k = p.most(p.mul(p.every(u, 0.17, 0.016, 0.012), p.every(v, 0.34, 0.075, 0.012)), p.mul(p.every(v, 0.17, 0.016, 0.012, 0.085), p.every(u, 0.34, 0.075, 0.012, 0.17)))
    c = p.mix(p.ramp(p.noise(0.9, detail=9), 0.35, 0.66), (0.105, 0.116, 0.126), (0.05, 0.056, 0.062))
    c = p.mix(p.f("MULTIPLY", k, 0.7), c, (0.24, 0.255, 0.265))
    c = p.mix(p.mul(p.most(p.every(p.y, 2.6, 0.012, 0.012, 0.0), p.band(p.x, 5.3, 0.012)), 0.9), c, (0.02, 0.02, 0.02))
    return p.done(p.mix(p.ramp(p.noise(2.3, detail=8, shift=8), 0.6, 0.72, 0, 0.6), c, (0.17, 0.11, 0.07)))


def glow(name, colour, strength):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    e = m.node_tree.nodes.new("ShaderNodeEmission")
    e.inputs[0].default_value = colour + (1.0,); e.inputs[1].default_value = strength
    m.node_tree.links.new(e.outputs[0], m.node_tree.nodes["Material Output"].inputs[0])
    return m


PAINT = {
    "wall": wall_paint("wall", (0.215, 0.245, 0.272), (0.05, 0.085, 0.115), (0.5, 0.31, 0.04)),
    "bay": wall_paint("bay", (0.15, 0.172, 0.192), (0.045, 0.075, 0.1), (0.4, 0.4, 0.38), 1.2),
    "roof": roof_paint(), "floor": floor_paint(), "shutter": shutter_paint(), "hazard": hazard_paint(), "tread": tread_paint(),
    "steel_blue": worn("steel_blue", (0.10, 0.145, 0.185)), "steel_dark": worn("steel_dark", (0.055, 0.06, 0.066)),
    "crane": worn("crane", (0.42, 0.2, 0.025), 0.45, edge=(0.12, 0.1, 0.085), k=0.8), "rail": worn("rail", (0.66, 0.4, 0.04), 0.7),
    "paint_yellow": worn("paint_yellow", (0.66, 0.4, 0.04), 0.65), "paint_red": worn("paint_red", (0.36, 0.055, 0.035), 0.6),
    "duct": worn("duct", (0.33, 0.36, 0.38), 0.7), "wood": worn("wood", (0.36, 0.235, 0.12), 0.62, 0.85, scale=2.5),
    "wood_dark": worn("wood_dark", (0.21, 0.135, 0.07), 0.6, 0.85, scale=2.5), "ammo_green": worn("ammo_green", (0.115, 0.15, 0.075), 0.65),
    "drum": worn("drum", (0.075, 0.18, 0.26), 0.6), "rubber": worn("rubber", (0.028, 0.028, 0.03), 0.6, 0.9), "brass": worn("brass", (0.55, 0.36, 0.09), 0.7, 0.35),
    # what shines. The numbers are the hall's light: see LIGHTS below for what the lamps throw
    "glow_sky": glow("glow_sky", (0.80, 0.90, 1.0), 4.0), "glow_window": glow("glow_window", (0.78, 0.89, 1.0), 5.0),
    "glow_office": glow("glow_office", (1.0, 0.72, 0.4), 3.0), "glow_lamp": glow("glow_lamp", (1.0, 0.74, 0.42), 14.0),
    "glow_strip": glow("glow_strip", (0.86, 0.95, 1.0), 14.0), "glow_flood": glow("glow_flood", (1.0, 0.9, 0.74), 20.0),
    "glow_beacon": glow("glow_beacon", (1.0, 0.42, 0.04), 6.0), "glow_exit": glow("glow_exit", (0.1, 1.0, 0.35), 3.0),
}


# ---------------------------------------------------------------- the parts
def load(name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(PARTS, name + ".glb"))
    got = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    for o in got:
        o.matrix_world = o.matrix_world.copy()
        o.data.transform(o.matrix_world); o.parent = None; o.matrix_world.identity()
        base = o.data.materials[0].name.split(".")[0]
        o.data.materials[0] = PAINT[base]
    for o in [o for o in bpy.data.objects if o not in before and o.type != "MESH"]:
        bpy.data.objects.remove(o, do_unlink=True)
    return got


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    return o


def drop_faces(o, test):
    import bmesh
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if test(f.calc_center_median(), f.normal)], context="FACES")
    bm.to_mesh(o.data); bm.free()


def quads(name, rects, z, paint):
    v, f = [], []
    for x0, x1, y0, y1 in rects:
        i = len(v); v += [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]; f.append((i, i + 1, i + 2, i + 3))
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f); me.materials.append(PAINT[paint])
    o = bpy.data.objects.new(name, me); scene.collection.objects.link(o)
    return o


def out_of_sight(c, n):  # the outside of the hall, the underside of the floor's things
    if c.x < -7.02 and n.x < -0.5 or c.x > 28.05 and n.x > 0.5: return True
    if c.y > 33.05 and n.y > 0.5 or c.y < -8.05 and n.y < -0.5: return True
    if 22.05 < c.x < 28 and (n.z > 0.5 and c.z > 3 or abs(n.y) > 0.5 and (c.y < 7.45 or c.y > 26.55)): return True
    return n.z > 0.2 and c.z > 8.4 and (c.x < -7 or c.x > 22 or c.z > 12.65 - abs(c.x - 7.5) * 0.2965 + 0.05)


shell = load("hall_shell")
for o in shell: drop_faces(o, out_of_sight)
shell = join(shell, "shell")
steel = load("hall_steel")
for o in steel: drop_faces(o, lambda c, n: n.z < -0.7 and c.z < 0.02)
steel = join(steel, "steel")
gear = load("hall_gear")
for o in gear: drop_faces(o, lambda c, n: n.z < -0.7 and c.z < 0.03)
gear = join(gear, "gear")
lights = join(load("hall_light"), "glow")
door = join(load("hall_door"), "door")
lift = {o.name.split(".")[0]: o for o in load("hall_lift")}
x0, x1, y0, y1 = HATCH
fx0, fx1, fy0, fy1 = FLOOR
floor = quads("floor", [(fx0, x0, fy0, fy1), (x1, 22.3, fy0, fy1), (x0, x1, fy0, y0), (x0, x1, y1, fy1), (22.3, fx1, 7.4, 26.6)], 0.0, "floor")
apron = quads("apron", [(-20, 40, 33.0, 62.0)], -0.02, "floor")
if A.no_gear: gear.hide_render = True


# ---------------------------------------------------------------- the light
def area(name, at, to, w, h, watts, colour, spread=180):
    l = bpy.data.lights.new(name, "AREA"); l.shape = "RECTANGLE"; l.size, l.size_y = w, h; l.energy = watts; l.color = colour; l.spread = math.radians(spread)
    o = bpy.data.objects.new(name, l); scene.collection.objects.link(o)
    o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    o.visible_camera = False
    return o


BASE, DOOR = [], []
for sx in (0.6, 14.4):
    for y in (0, 8, 16, 24, 30):
        BASE.append(area("lamp", (sx, y, 7.3), (sx, y, 0), 0.7, 0.7, 230, (1.0, 0.7, 0.4)))
for x, tx in ((-6.0, 5.3), (20.9, 5.3)):
    for y in (3.6, 12.4):
        BASE.append(area("flood", (x, y, 5.2), (tx, 9.6 + (y - 8) * 0.25, 0.6), 0.8, 0.6, 520, (1.0, 0.86, 0.68), 48))
for y in (6.8, 12.4):  # over the lift: the unit stands in the light
    BASE.append(area("key", (5.3, y, 8.1), (5.3, y, 0), 2.4, 2.4, 210, (0.95, 0.97, 1.0), 70))
for y in (10.2, 17, 23.65):
    BASE.append(area("strip", (24.6, y, 3.8), (24.6, y, 0), 2.6, 0.3, 70, (0.88, 0.95, 1.0)))
DOOR.append(area("day", (7, 33.6, 3.6), (7, 20, 1.2), 10, 7, 2600, (0.86, 0.94, 1.0)))
DOOR.append(area("day_sky", (7, 36.5, 9.5), (7, 27, 0), 10, 5, 3000, (0.8, 0.91, 1.0)))
world = bpy.data.worlds.new("w"); scene.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.86, 1.0, 1); world.node_tree.nodes["Background"].inputs[1].default_value = 0.0


def light(base=True, day=True):
    for o in BASE: o.hide_render = not base
    for o in DOOR: o.hide_render = not day
    for m in ("glow_sky", "glow_window", "glow_office", "glow_lamp", "glow_strip", "glow_flood", "glow_beacon", "glow_exit"):
        e = [n for n in PAINT[m].node_tree.nodes if n.type == "EMISSION"][0]
        e["full"] = e.get("full", e.inputs[1].default_value)
        e.inputs[1].default_value = e["full"] if base else 0.0


VIEWS = {  # eye, target, vertical field of view
    "hub": ((0, 0, 1.75), (0 + math.sin(0.4896) * 10, math.cos(0.4896) * 10, 1.75), 44.6),
    "unit": ((-1.2, 2.2, 1.9), (5.3, 9.6, 1.4), 40), "low": ((9.5, 2.0, 0.6), (5.3, 9.6, 1.6), 44), "high": ((-1.5, 4.0, 5.6), (5.3, 9.6, 0.8), 44),
    "rear": ((6.5, 18.6, 2.2), (5.3, 9.6, 1.4), 46), "right": ((14, 11, 2.0), (5.3, 9.6, 1.6), 46),
}


def preview():
    w, h = map(int, A.size.split("x"))
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    door.location.z = 6.75 * A.door
    if A.door > 0:  # above its lintel it is in its housing
        door.hide_render = A.door > 0.9
    world.node_tree.nodes["Background"].inputs[1].default_value = 1.0 if A.door > 0.5 else 0.0
    light(True, A.door > 0.5)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); scene.collection.objects.link(cam); scene.camera = cam
    cam.data.sensor_fit = "VERTICAL"
    for v in A.preview.split(","):
        eye, to, fov = VIEWS[v]
        cam.location = eye; cam.rotation_euler = (Vector(to) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        cam.data.angle_y = math.radians(fov)
        scene.render.filepath = os.path.join(A.out, "hall_%s_%s%s.png" % (v, "open" if A.door > 0.5 else "shut", "_empty" if A.no_gear else ""))
        bpy.ops.render.render(write_still=True)
        print("wrote", scene.render.filepath)


if A.preview: preview()
if A.bake:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import bake
    bake.run(globals())
