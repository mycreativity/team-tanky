"""Render any unit or building of the game at any detail level, with the game's own paint (issue #205).

The material follows src/render/tank_view.js's fragment shader (#111, #174), rebuilt as Cycles nodes:
  paint = camo base -> tone 1 by smoothstep(0.15, 0.35, mask.R) -> tone 2 by smoothstep(0.65, 0.85, mask.R)
  paint *= mix(0.8, 1.15, mask.G)                                 (markings)
  paint  = mix(paint, BARE_STEEL, mask.B * 0.5)                   (wear)
  number plates (TEXCOORD_1 u 0..2): stencil off-white over the paint, 0.92 * digit ink (digits atlas)
  logo plates (TEXCOORD_1 u >= 4): the emblem cell (emblems.png), keyline by G, logo colour by R; transparent off the emblem
  colour = COLOR_0 * (paint on _PART 0/2/3, FITTINGS on 4, logo colour on 6, own colour elsewhere)
Added for the render only (not in the game): PBR roughness/metal per part, the worn chips as bare metal, a fine paint bump,
the sky, the sun, the ground, the cameras and depth of field.

Files follow the #197 convention (tools/blender/kit/model_files.py, wiki Art-Model-Files):
  assets/models/<group>/<id>/<id>_lod<N>.glb   and   <id>_lod<N>_mask.png (lod2 and lod3 use lod1's mask)
  assets/models/units/_shared/digits_lod0.png (lod0) / digits_lod1.png (lod1, lod2), emblems.png
Nothing is ever written into assets/; the default output folder is <tmp>/wolfram-valley-render/<id>_lod<N>.

Modes
  sky      outdoor Cycles render: Nishita sky, sun, procedural ground. Shots: hero, side, low, rear, top, game and the
           close-ups wheels, deck, glacis. Every framing is fitted to the model's bounding box, so it works for any unit.
  hangar   the unit composited into the hub hangar photo (matched camera, shadow-catcher floor, lamps, haze). One image.
           The plate is not on main (it belongs to #182): pass --plate, or put it at art/hub/img/hangar.jpg:
             git show "origin/feat/t182-hub-mockups:art/hub/img/hangar.jpg" > /some/path/hangar.jpg

Usage (Blender 5.x; everything after the `--` is ours)
  Blender --background --factory-startup --python tools/blender/render/render_unit.py -- \
      --unit heavy --lod 0 --mode sky --side 0 --shots hero,side --samples 64 --res 50 --out /tmp/x
  Blender -b --factory-startup -P tools/blender/render/render_unit.py -- --unit heavy --lod 0 --mode hangar --plate hangar.jpg
  Blender -b --factory-startup -P tools/blender/render/render_unit.py -- --unit workshop --group buildings --lod 1 --shots hero,top

Options: --unit ID (light heavy salvage buggy mortar lynx artillery; buildings with --group buildings), --lod 0|1|2|3 (lod3 only for a model that declares one in model_files.py LOD3), --upgraded (the Mule's up_* nodes),
  --mode sky|hangar, --side 0|1 (west/east paint and logo), --shots a,b,... (sky), --samples N, --res WxH or a percent of the
  default (1920x1080 sky, 2532x1074 hangar), --number NN (the tactical number), --out DIR, --look NAME, --exposure EV,
  --plate PATH, and for hangar --at X,Y --tyaw DEG --turret DEG --haze K.
Camo tones: island_03's, computed with node from the game's own code (src/render/camo_tones.js), else the fixed values.
Hangar needs numpy, which Blender ships.
"""
import argparse, importlib.util, json, math, os, shutil, subprocess, sys, tempfile
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
_spec = importlib.util.spec_from_file_location("model_files", os.path.join(ROOT, "tools", "blender", "kit", "model_files.py"))
MF = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(MF)

SHOT_NAMES = ["hero", "side", "low", "rear", "top", "wheels", "deck", "glacis", "game", "below"]
DEFAULT_SHOTS = "hero,side,low,rear"


def parse():
    ap = argparse.ArgumentParser(prog="render_unit.py", description="Render a unit or building with the game's paint (see the docstring).")
    ap.add_argument("--unit", required=True, help="light, heavy, salvage, buggy, mortar, lynx, artillery (buildings: workshop ... with --group buildings)")
    ap.add_argument("--group", choices=[MF.UNITS, MF.BUILDINGS], default=MF.UNITS)
    ap.add_argument("--lod", type=int, choices=[0, 1, 2, 3], default=1)
    ap.add_argument("--upgraded", action="store_true", help="with the upgrade's nodes (up_*, the Mule #242)")
    ap.add_argument("--mode", choices=["sky", "hangar"], default="sky")
    ap.add_argument("--side", type=int, choices=[0, 1], default=0)
    ap.add_argument("--shots", default=DEFAULT_SHOTS, help="comma list of: " + ", ".join(SHOT_NAMES))
    ap.add_argument("--samples", type=int, default=256)
    ap.add_argument("--res", default=None, help="WxH, or a percent of the default size")
    ap.add_argument("--number", type=int, default=23)
    ap.add_argument("--out", default=None)
    ap.add_argument("--look", default="AgX - Punchy")
    ap.add_argument("--exposure", type=float, default=None, help="default -0.3 (sky), 0 (hangar)")
    ap.add_argument("--plate", default=None, help="the hangar photo (hangar mode)")
    ap.add_argument("--at", default="4.6,7.4", help="hangar: x,y on the floor (m)")
    ap.add_argument("--tyaw", type=float, default=-72.0, help="hangar: heading of the nose in degrees (0 = +X)")
    ap.add_argument("--turret", type=float, default=16.0, help="hangar: turret yaw in degrees")
    ap.add_argument("--unfold", type=float, default=0.0, help="the Viper (atgm, #262): its arm up 0..1 (atgm_pose.js), the launcher riding on it; "
                    "the Kestrel (uav, #263): its launch banks out 0..1 (uav_pose.js); the Condor (bomber, #375): its rail up 0..1 (bomber_pose.js); "
                    "the Owl (radar, #404): its mast up 0..1 (radar_pose.js)")
    ap.add_argument("--haze", type=float, default=0.10, help="hangar: share of the plate's cool haze over the unit")
    ap.add_argument("--aboard", type=int, default=4, help="the Kestrel (uav, #263): drones in the rack 0..4 (drone_N shows while N <= this); the Condor (bomber, #375): 0 for the empty truck")
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    a = ap.parse_args(argv)
    a.shots = [s for s in a.shots.split(",") if s]
    bad = [s for s in a.shots if s not in SHOT_NAMES]
    if bad:
        ap.error("unknown shot %s (one of %s)" % (",".join(bad), ", ".join(SHOT_NAMES)))
    default_res = (2532, 1074) if a.mode == "hangar" else (1920, 1080)
    try:
        if a.res is None:
            a.res = default_res
        elif "x" in a.res:
            a.res = tuple(int(v) for v in a.res.split("x"))
        else:
            k = float(a.res) / 100.0
            a.res = tuple(max(16, int(v * k)) for v in default_res)
        if a.mode == "hangar" and abs(a.res[0] / a.res[1] - 2532 / 1074) > 0.01:
            ap.error("--res in hangar mode must keep the plate's 2532x1074 shape (or use a percent)")
        a.at = [float(v) for v in a.at.split(",")]
        assert len(a.at) == 2
    except (ValueError, AssertionError):
        ap.error("--res wants WxH or a percent, --at wants X,Y")
    if a.exposure is None:
        a.exposure = 0.0 if a.mode == "hangar" else -0.3
    return a


def die(msg):
    print("ERROR:", msg, file=sys.stderr)
    sys.exit(1)


ARGS = parse()
SIDE, NUMBER, LOD = ARGS.side, ARGS.number, ARGS.lod
# `tank_heavy` is the kit's name for the unit `heavy`; a building keeps its id (`tank_works` is a folder, not a unit kind)
IDENT = MF.unit_id(ARGS.unit) if ARGS.group == MF.UNITS else ARGS.unit
SAMPLES, RES = ARGS.samples, list(ARGS.res)
OUT = ARGS.out or os.path.join(tempfile.gettempdir(), "wolfram-valley-render", "%s_lod%d" % (IDENT, LOD))
if os.path.abspath(OUT).startswith(os.path.join(ROOT, "assets") + os.sep):
    die("--out must not be inside assets/")

# ---- the files (convention of model_files.py; its out()-helpers make folders, so only the pure name helpers are used here)
GLB = os.path.join(MF.MODELS, MF.model_name(ARGS.group, IDENT, LOD) + ".glb")
if not os.path.isdir(os.path.dirname(GLB)):
    die("no %s/%s: unknown --unit, or a building without --group buildings" % (ARGS.group, IDENT))
if not os.path.exists(GLB):
    have = sorted(int(f.split("_lod")[1][0]) for f in os.listdir(os.path.dirname(GLB)) if f.endswith(".glb"))
    die("%s does not exist; %s has lod %s so far" % (os.path.relpath(GLB, ROOT), IDENT, ", ".join(map(str, have))))
MASK = os.path.join(MF.MODELS, MF.mask_name(ARGS.group, IDENT, 1 if LOD in (2, 3) else LOD) + ".png")  # lod2 and lod3 use lod1's mask
DIGITS = os.path.join(MF.MODELS, MF.SHARED, "digits_lod0.png" if LOD == 0 else "digits_lod1.png")
EMBLEMS = os.path.join(MF.MODELS, MF.SHARED, "emblems.png")
for f in (MASK, DIGITS, EMBLEMS):
    if not os.path.exists(f):
        die("missing " + os.path.relpath(f, ROOT))

# ---- the game's colours (sides.js CAMO, FITTINGS, STENCIL; logos.js DEFAULT_LOGOS, KEYLINE_DARK)
FALLBACK_TONES = [["#495539", "#3d4647", "#242926", "#64715f"], ["#674c2c", "#998055", "#492814", "#a28767"]]  # the fourth: the Viper's launcher box
TONES_JS = """
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
const root = process.argv[1], url = (p) => pathToFileURL(root + '/' + p).href;
register(url('tests/helpers/three_loader.mjs'), url('tests/'));
const { loadLevelFromDisk } = await import(url('server/level_fs.js'));
const { levelCamoTones, lidTone } = await import(url('src/render/camo_tones.js'));
const { GROUND_COLORS } = await import(url('src/render/terrain_view.js'));
const { paintOf } = await import(url('src/ui/sides.js'));
const kind = process.argv[2], own = [0, 1].map((s) => paintOf(kind, s)); // a kind without camo (the Mule, the Hare) and the buildings: their own paint
console.log('TONES' + JSON.stringify((!own[0].camo ? own.map((p) => [p.paint, ...p.tones]) : levelCamoTones(await loadLevelFromDisk(root, 'island_03'), GROUND_COLORS)).map((t) => [...t, lidTone(t)])));
"""


def level_tones():
    """The three paint tones of this unit (mask R 0, 128, 255) and the Viper's launcher box' (camo_tones.js lidTone) as tank_view.js sets them in a match, from the game's code: island_03's camo tones, or the
    kind's own paint (sides.js paintOf: the Mule's olive, steel grey and crane yellow). The fixed camo values only if node fails, with a warning."""
    node = shutil.which("node")
    try:
        r = subprocess.run([node, "--no-warnings", "--input-type=module", "-e", TONES_JS, ROOT, IDENT if ARGS.group == "units" else "-"], capture_output=True, text=True, timeout=60, cwd=ROOT)
        line = [l for l in r.stdout.splitlines() if l.startswith("TONES")][0]
        t = json.loads(line[5:])
        assert len(t) == 2 and all(len(s) == 4 for s in t)
        return t
    except Exception as err:
        print("camo tones: node call failed (%s), using the fixed island_03 values" % err)
        return FALLBACK_TONES


CAMO = level_tones()[SIDE]
FITTINGS, STENCIL, KEYLINE = "#857a55", "#ebe7da", "#1c2117"
LOGO = [("#4fb8f5", 0), ("#ece6d6", 1)][SIDE]  # (colour, emblem cell): side 0 sky anchor, side 1 white peak
HAZARD = (0.08, 0.17, 0.08)  # tank_view.js HAZARD_G: below this G the paint is nearly black
BARE_STEEL = (0.456, 0.445, 0.402)  # linear, as in the shader
EMBLEM_GRID, EMBLEM_INSET = (6, 4), 3 / 64


def lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c) + (1.0,)


# ---------------------------------------------------------------------------
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)
if not ARGS.upgraded:  # the upgrade's nodes (#242, named up_*) are hidden in the game until then
    for o in [o for o in bpy.data.objects if o.name.startswith("up_")]:
        bpy.data.objects.remove(o, do_unlink=True)
objs = {o.name: o for o in bpy.data.objects}
if "arm" in objs:  # the Viper: its pose before the box is measured, so the frames fit the raised launcher
    objs["arm"].rotation_mode = "XYZ"


def image(name, colour=False):
    img = bpy.data.images.load(name, check_existing=True)
    img.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    img.alpha_mode = "NONE"
    return img


def tank_material():
    mat = bpy.data.materials.new("game_paint")
    mat.use_nodes = True
    nt = mat.node_tree
    N, L = nt.nodes, nt.links.new
    for n in list(N):
        N.remove(n)
    out = N.new("ShaderNodeOutputMaterial")
    bsdf = N.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Specular IOR Level"].default_value = 0.35

    def sock(v, s):
        if isinstance(v, (int, float)):
            s.default_value = v
        elif isinstance(v, tuple):
            s.default_value = v if len(s.default_value) == len(v) else v[:len(s.default_value)]
        else:
            L(v, s)

    def math_(op, a, b=0.0, clamp=False):
        m = N.new("ShaderNodeMath"); m.operation = op; m.use_clamp = clamp
        sock(a, m.inputs[0]); sock(b, m.inputs[1])
        return m.outputs[0]

    def smooth(x, a, b):
        m = N.new("ShaderNodeMapRange"); m.interpolation_type = "SMOOTHSTEP"
        sock(x, m.inputs["Value"]); m.inputs["From Min"].default_value = a; m.inputs["From Max"].default_value = b
        return m.outputs["Result"]

    def mix(fac, a, b):
        m = N.new("ShaderNodeMix"); m.data_type = "RGBA"
        sock(fac, m.inputs[0]); sock(a, m.inputs[6]); sock(b, m.inputs[7])
        return m.outputs[2]

    def mul(a, b):
        m = N.new("ShaderNodeMix"); m.data_type = "RGBA"; m.blend_type = "MULTIPLY"
        m.inputs[0].default_value = 1.0; sock(a, m.inputs[6]); sock(b, m.inputs[7])
        return m.outputs[2]

    def scale(c, s):
        m = N.new("ShaderNodeVectorMath"); m.operation = "SCALE"
        sock(c, m.inputs[0]); sock(s, m.inputs["Scale"])
        return m.outputs[0]

    def xy(u, v):
        m = N.new("ShaderNodeCombineXYZ"); sock(u, m.inputs[0]); sock(v, m.inputs[1])
        return m.outputs[0]

    def tex(img, vec, interp="Linear"):
        t = N.new("ShaderNodeTexImage"); t.image = img; t.interpolation = interp; t.extension = "EXTEND"
        L(vec, t.inputs["Vector"])
        return t

    def is_part(k):
        return math_("MULTIPLY", math_("GREATER_THAN", part, k - 0.5), math_("LESS_THAN", part, k + 0.5))

    # inputs
    uv0 = N.new("ShaderNodeUVMap"); uv0.uv_map = "UVMap"
    uv1 = N.new("ShaderNodeUVMap"); uv1.uv_map = "UVMap.001"
    vc = N.new("ShaderNodeVertexColor"); vc.layer_name = "Color"
    pa = N.new("ShaderNodeAttribute"); pa.attribute_name = "_PART"
    part = pa.outputs["Fac"]
    mask = N.new("ShaderNodeSeparateColor")
    L(tex(image(MASK), uv0.outputs["UV"]).outputs["Color"], mask.inputs[0])
    R, G, B = mask.outputs[0], mask.outputs[1], mask.outputs[2]
    p1 = N.new("ShaderNodeSeparateXYZ"); L(uv1.outputs["UV"], p1.inputs[0])
    pu = p1.outputs[0]
    pv = math_("SUBTRACT", 1.0, p1.outputs[1])  # Blender's v is glTF's 1 - v

    # camo, markings, wear (the shader's order)
    paint = mix(smooth(R, 0.15, 0.35), lin(CAMO[0]), lin(CAMO[1]))
    paint = mix(smooth(R, 0.65, 0.85), paint, lin(CAMO[2]))
    gk = math_("ADD", 0.8, math_("MULTIPLY", G, 0.35))  # mix(0.8, 1.15, G)
    gk = math_("MULTIPLY", gk, math_("ADD", HAZARD[2], math_("MULTIPLY", 1.0 - HAZARD[2], smooth(G, HAZARD[0], HAZARD[1]))))  # the hazard stripes' black
    paint = scale(paint, gk)
    wear = math_("MULTIPLY", B, 0.5)
    paint = mix(wear, paint, BARE_STEEL + (1.0,))

    # the tactical number on u 0..2: slot 0 the tens, 1 the ones
    slot = math_("MINIMUM", math_("FLOOR", math_("MAXIMUM", pu, 0.0)), 1.0)
    tens, ones = (NUMBER // 10) % 10, NUMBER % 10
    digit = math_("ADD", tens, math_("MULTIPLY", slot, ones - tens))
    du = math_("DIVIDE", math_("ADD", digit, math_("MINIMUM", math_("MAXIMUM", math_("SUBTRACT", pu, slot), 0.0), 1.0)), 10.0)
    ink = N.new("ShaderNodeSeparateColor")
    L(tex(image(DIGITS), xy(du, pv)).outputs["Color"], ink.inputs[0])
    on_num = math_("MULTIPLY", math_("GREATER_THAN", pu, -0.001), math_("LESS_THAN", pu, 3.0))
    paint = mix(math_("MULTIPLY", math_("MULTIPLY", ink.outputs[0], 0.92), on_num), paint, lin(STENCIL))

    # the side's logo on u >= 4: its emblem cell inside the margin, keyline under the logo colour
    e = LOGO[1]
    cx, cy = e % EMBLEM_GRID[0], EMBLEM_GRID[1] - 1 - e // EMBLEM_GRID[0]
    lu = math_("DIVIDE", math_("ADD", cx + EMBLEM_INSET, math_("MULTIPLY", math_("SUBTRACT", pu, 4.0, clamp=True), 1 - 2 * EMBLEM_INSET)), EMBLEM_GRID[0])
    lv = math_("DIVIDE", math_("ADD", cy + EMBLEM_INSET, math_("MULTIPLY", math_("MINIMUM", math_("MAXIMUM", pv, 0.0), 1.0), 1 - 2 * EMBLEM_INSET)), EMBLEM_GRID[1])
    emb = N.new("ShaderNodeSeparateColor")
    L(tex(image(EMBLEMS), xy(lu, lv)).outputs["Color"], emb.inputs[0])
    on_logo = math_("GREATER_THAN", pu, 3.999)
    logo_col = mix(smooth(emb.outputs[0], 0.35, 0.65), lin(KEYLINE), lin(LOGO[0]))
    paint = mix(on_logo, paint, logo_col)
    logo_alpha = math_("SUBTRACT", 1.0, math_("MULTIPLY", on_logo, math_("LESS_THAN", emb.outputs[1], 0.5)))

    # the parts: painted (0, 2, 3), fittings (4), flag (6), own colour (1, 5)
    painted = math_("ADD", is_part(0), math_("ADD", is_part(2), is_part(3)))
    occl = N.new("ShaderNodeGamma"); L(vc.outputs["Color"], occl.inputs[0]); occl.inputs[1].default_value = 0.75  # the baked AO softened a little (Cycles adds its own)
    col = mix(painted, vc.outputs["Color"], mul(occl.outputs[0], paint))
    col = mix(is_part(4), col, mul(vc.outputs["Color"], lin(FITTINGS)))
    col = mix(is_part(6), col, mul(vc.outputs["Color"], lin(LOGO[0])))
    own = vc.outputs["Color"]
    if IDENT == "atgm":  # the launcher box in the side's camo as one plain colour, its own shading kept (tank_view.js LID_GREY, LID_BRIGHTEST)
        grey = N.new("ShaderNodeRGBToBW"); L(own, grey.inputs[0])
        own = mix(math_("LESS_THAN", grey.outputs[0], 0.19), own, scale(lin(CAMO[3]), math_("DIVIDE", grey.outputs[0], 0.158)))
    marked = mix(wear, scale(own, math_("DIVIDE", gk, 0.8 + 0.35 * 128 / 255)), BARE_STEEL + (1.0,))  # marked metal (7): its own colour with G and B
    col = mix(is_part(7), col, marked)
    L(col, bsdf.inputs["Base Color"])

    # render-only PBR: matte paint, bare chips where B wears it, rubber/steel tracks, metal fittings
    chip = smooth(B, 0.55, 0.8)
    plate = math_("MAXIMUM", on_num, on_logo)
    rough = math_("ADD", 0.86, math_("MULTIPLY", G, -0.12))
    rough = math_("ADD", math_("MULTIPLY", rough, math_("SUBTRACT", 1.0, chip)), math_("MULTIPLY", chip, 0.38))
    rough = math_("ADD", math_("MULTIPLY", rough, math_("SUBTRACT", 1.0, is_part(1))), math_("MULTIPLY", is_part(1), 0.78))
    rough = math_("ADD", math_("MULTIPLY", rough, math_("SUBTRACT", 1.0, is_part(5))), math_("MULTIPLY", is_part(5), 0.42))
    rough = math_("ADD", math_("MULTIPLY", rough, math_("SUBTRACT", 1.0, is_part(4))), math_("MULTIPLY", is_part(4), 0.9))
    rough = math_("ADD", math_("MULTIPLY", rough, math_("SUBTRACT", 1.0, plate)), math_("MULTIPLY", plate, 0.5))
    L(rough, bsdf.inputs["Roughness"])
    metal = math_("ADD", math_("MULTIPLY", chip, math_("MULTIPLY", painted, 0.8)), math_("ADD", math_("MULTIPLY", is_part(5), 0.75), math_("MULTIPLY", is_part(1), 0.35)))
    L(metal, bsdf.inputs["Metallic"])
    # a fine orange-peel / cast texture in the paint
    noise = N.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 180.0; noise.inputs["Detail"].default_value = 4.0
    bump = N.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.06; bump.inputs["Distance"].default_value = 0.002
    L(noise.outputs["Fac"], bump.inputs["Height"]); L(bump.outputs["Normal"], bsdf.inputs["Normal"])

    transp = N.new("ShaderNodeBsdfTransparent")
    mixs = N.new("ShaderNodeMixShader")
    L(logo_alpha, mixs.inputs[0]); L(transp.outputs[0], mixs.inputs[1]); L(bsdf.outputs[0], mixs.inputs[2])
    L(mixs.outputs[0], out.inputs["Surface"])
    return mat


MAT = tank_material()
for o in bpy.data.objects:
    if o.type == "MESH":
        o.data.materials.clear(); o.data.materials.append(MAT)
        for p in o.data.polygons:
            p.use_smooth = True  # the custom normals carry the crisp edges

sc = bpy.context.scene


def sky_world():
    """The physical sky, a sun and a ground of packed dirt and short dry grass (sky mode)."""
    world = bpy.data.worlds.new("sky"); sc.world = world; world.use_nodes = True
    wn = world.node_tree.nodes
    sky = wn.new("ShaderNodeTexSky")
    for t in ("MULTIPLE_SCATTERING", "NISHITA", "SINGLE_SCATTERING"):
        try:
            sky.sky_type = t; break
        except TypeError:
            pass
    SUN_ELEV, SUN_ROT = math.radians(28), math.radians(-35)
    try:
        sky.sun_elevation, sky.sun_rotation = SUN_ELEV, SUN_ROT
        sky.altitude, sky.air_density, sky.dust_density = 200, 1.0, 2.5
    except AttributeError:
        pass
    bg = wn["Background"]; bg.inputs["Strength"].default_value = 0.22
    world.node_tree.links.new(sky.outputs[0], bg.inputs[0])

    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle = 3.2, math.radians(1.2)
    sun.data.color = (1.0, 0.93, 0.84)
    sun.rotation_euler = (math.pi / 2 - SUN_ELEV, 0, SUN_ROT + math.pi / 2)
    sc.collection.objects.link(sun)

    bpy.ops.mesh.primitive_plane_add(size=3000 if IDENT in FLIES else 200, location=(0, 0, -FLIES.get(IDENT, 0.0)))
    ground = bpy.context.active_object
    gm = bpy.data.materials.new("ground"); gm.use_nodes = True
    gn, gl = gm.node_tree.nodes, gm.node_tree.links.new
    gb = gn["Principled BSDF"]
    tc = gn.new("ShaderNodeTexCoord")
    n1 = gn.new("ShaderNodeTexNoise"); n1.inputs["Scale"].default_value = 0.35; n1.inputs["Detail"].default_value = 8; n1.inputs["Roughness"].default_value = 0.65
    n2 = gn.new("ShaderNodeTexNoise"); n2.inputs["Scale"].default_value = 9.0; n2.inputs["Detail"].default_value = 12
    vor = gn.new("ShaderNodeTexVoronoi"); vor.inputs["Scale"].default_value = 26.0
    for n in (n1, n2, vor):
        gl(tc.outputs["Object"], n.inputs["Vector"])
    ramp = gn.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.36, lin("#5e5e2c")
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.64, lin("#8a7550")
    e = ramp.color_ramp.elements.new(0.5); e.color = lin("#857a45")
    mixf = gn.new("ShaderNodeMath"); mixf.operation = "MULTIPLY_ADD"
    gl(n1.outputs["Fac"], mixf.inputs[0]); mixf.inputs[1].default_value = 0.7; gl(n2.outputs["Fac"], mixf.inputs[2])
    sub = gn.new("ShaderNodeMath"); sub.operation = "SUBTRACT"; gl(mixf.outputs[0], sub.inputs[0]); sub.inputs[1].default_value = 0.42
    gl(sub.outputs[0], ramp.inputs[0]); gl(ramp.outputs[0], gb.inputs["Base Color"])
    gb.inputs["Roughness"].default_value = 0.95
    gbump = gn.new("ShaderNodeBump"); gbump.inputs["Strength"].default_value = 0.35
    gadd = gn.new("ShaderNodeMath"); gadd.operation = "ADD"; gl(n2.outputs["Fac"], gadd.inputs[0]); gl(vor.outputs["Distance"], gadd.inputs[1])
    gl(gadd.outputs[0], gbump.inputs["Height"]); gl(gbump.outputs["Normal"], gb.inputs["Normal"])
    ground.data.materials.append(gm)


def render_settings(film_transparent):
    sc.render.engine = "CYCLES"
    cy = sc.cycles
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"; prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        cy.device = "GPU"
    except Exception as err:
        print("GPU not available, CPU:", err)
    cy.samples, cy.use_denoising = SAMPLES, True
    cy.max_bounces = 8
    cy.use_adaptive_sampling, cy.adaptive_threshold = True, 0.02
    sc.render.resolution_x, sc.render.resolution_y = RES
    sc.render.film_transparent = film_transparent
    sc.view_settings.exposure = ARGS.exposure


# ---- the model's size, from its meshes at the neutral pose (turret forward, gun level)
def body_box():
    bpy.context.view_layer.update()
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = Vector([min(p[i] for p in pts) for i in range(3)])
    hi = Vector([max(p[i] for p in pts) for i in range(3)])
    return lo, hi


ARM_UP, TILT, HINGE, KNUCKLE = math.radians(65), math.radians(35), (-1.2, 0.8), (-2.1, 0.8)  # the Viper's (#262): twins of tools/blender/kit/atgm.py and src/render/atgm_pose.js


def _ease(k, a, b):
    t = min(1.0, max(0.0, (k - a) / (b - a)))
    return t * t * (3 - 2 * t)


RAIL_OPEN, RAIL_HINGE, RAM_FOOT, RAM_REACH = math.radians(30), (-2.55, 1.35), (-1.0, 1.35), 2.5  # the Condor's (#375, #469): twins of tools/blender/kit/bomber.py and src/render/bomber_pose.js
BAY_OPEN, FLIES = math.radians(95), {"airstrike": 35.0} if LOD else {}  # the Vulture's (#437): twin of tools/blender/kit/airstrike.py OPEN; the height a unit flies at, so the ground lies that far below it
UAV_OPEN = math.radians(76)  # the Kestrel's (#263): twin of tools/blender/kit/uav.py OPEN and src/render/uav_pose.js


MAST_STEP, MAST_AT = 0.5415, {}  # the Owl's (#404): twins of tools/blender/kit/radar.py STEP and src/render/radar_pose.js; MAST_AT its tubes' heights, up


def set_pose(turret_deg, gun_deg):
    if "mast_1" in objs:  # the Owl: below 0.625 of --unfold the panel lies lengthwise and the mast is on its way; above it the panel turns with the shot's turret yaw and the wings open
        f = 1 - min(1.0, max(0.0, ARGS.unfold / 0.625))
        f = f * f * (3 - 2 * f)
        for k in range(1, 5):
            o = objs["mast_%d" % k]
            o.location.z = MAST_AT.setdefault(k, o.location.z) - MAST_STEP * f
        for name, euler in (("turn", (0, 0, math.radians(turret_deg if ARGS.unfold >= 0.625 else 90))), ("panel", (0, -math.radians(15 + 75 * min(1.0, f / 0.6)), 0))):
            objs[name].rotation_mode = "XYZ"; objs[name].rotation_euler = euler
        fold = math.radians(202) * (1 - _ease(ARGS.unfold, 0.625, 1.0))  # radar.py FOLD, wing_of
        for name, euler in (("wing_l", (0, 0, -fold)), ("wing_r", (math.pi, 0, fold))):  # the right wing is the left one's mesh, turned half round
            objs[name].rotation_mode = "XYZ"; objs[name].rotation_euler = euler
        return
    if "arm" in objs:  # the Viper: the arm up by --unfold, the launcher box tilting on its tip, turning only once the arm is up
        a = ARM_UP * _ease(ARGS.unfold, 0.0, 0.85)
        rx, rz = KNUCKLE[0] - HINGE[0], KNUCKLE[1] - HINGE[1]
        objs["arm"].rotation_mode = "XYZ"; objs["arm"].rotation_euler = (0, a, 0)
        objs["turret"].location = (HINGE[0] + rx * math.cos(a) + rz * math.sin(a), 0, HINGE[1] - rx * math.sin(a) + rz * math.cos(a))
        objs["turret"].rotation_mode = "XYZ"; objs["turret"].rotation_euler = (0, -TILT * _ease(ARGS.unfold, 0.0, 0.85), math.radians(turret_deg) * _ease(ARGS.unfold, 0.85, 1.0))
        if "radar" in objs:
            objs["radar"].rotation_mode = "XYZ"; objs["radar"].rotation_euler = (0, math.radians(72) * _ease(ARGS.unfold, 0.1, 0.7), 0.6 * _ease(ARGS.unfold, 0.85, 1.0))
        return
    if "ram_rod" in objs:  # the Condor: the rail up by --unfold, the rams with it; --aboard 0 leaves the drone out
        a = RAIL_OPEN * min(1.0, max(0.0, ARGS.unfold))
        x, z = RAIL_HINGE[0] + RAM_REACH * math.cos(a), RAIL_HINGE[1] + RAM_REACH * math.sin(a)
        for name, turn in (("rail", a), ("ram_cylinder", math.atan2(z - RAM_FOOT[1], x - RAM_FOOT[0])), ("ram_rod", math.atan2(z - RAM_FOOT[1], x - RAM_FOOT[0]))):
            objs[name].rotation_mode = "XYZ"; objs[name].rotation_euler = (0, -turn, 0)
        objs["ram_rod"].location = (x, 0, z)
        objs["drone"].hide_render = ARGS.aboard < 1
        return
    if "door_left" in objs:  # the Vulture (#437): the bomb doors down by --unfold, each fan at another angle
        for name in ("door_left", "door_right"):
            objs[name].rotation_mode = "XYZ"; objs[name].rotation_euler = (BAY_OPEN * min(1.0, max(0.0, ARGS.unfold)), 0, math.pi * (name == "door_right"))
        for k in range(1, 5):
            objs["fan_%d" % k].rotation_mode = "XYZ"; objs["fan_%d" % k].rotation_euler = (0.2 * k, 0, 0)
        return
    if "bank_l" in objs:  # the Kestrel: both banks out by --unfold (glTF import keeps the node axes: + about X lifts the left bank's top outward only negated)
        a = UAV_OPEN * min(1.0, max(0.0, ARGS.unfold))
        objs["bank_l"].rotation_mode = "XYZ"; objs["bank_l"].rotation_euler = (-a, 0, 0)
        objs["bank_r"].rotation_mode = "XYZ"; objs["bank_r"].rotation_euler = (a, 0, 0)
        for k in range(1, 5):
            d = objs.get("drone_%d" % k)
            if d is not None:
                d.hide_render = k > ARGS.aboard
        return
    for name, euler in (("turret", (0, 0, math.radians(turret_deg))), ("gun", (0, -math.radians(gun_deg), 0))):
        if name in objs:
            objs[name].rotation_mode = "XYZ"; objs[name].rotation_euler = euler


# ---- sky mode shots, all fitted to the model's box. Blender axes after the import: front +X, left +Y, up +Z.
# name: (azimuth deg from +X towards +Y, elevation deg, lens mm, f-stop, turret yaw deg, gun pitch deg, fill of the frame,
#        region centre as fractions of the box, region size as fractions of the box (None: the whole box))
SHOT = {
    "hero":   (44, 10, 50, 5.6, 18, 2, 0.80, (0.5, 0.5, 0.35), None),
    "side":   (90, 4, 85, 8.0, 0, 0, 0.85, (0.5, 0.5, 0.4), None),
    "low":    (-30, 1, 24, 4.0, -10, 5, 0.70, (0.55, 0.5, 0.45), None),
    "rear":   (-145, 14, 50, 5.6, 25, 0, 0.80, (0.45, 0.5, 0.35), None),
    "top":    (49, 57, 50, 8.0, 18, 0, 0.80, (0.5, 0.5, 0.3), None),
    "wheels": (66, 3, 50, 4.0, 18, 0, 0.90, (0.45, 0.9, 0.15), (0.5, 0.2, 0.3)),
    "deck":   (93, 31, 45, 5.6, 25, 0, 0.90, (0.25, 0.5, 0.65), (0.4, 0.8, 0.25)),
    "glacis": (40, 25, 50, 5.6, 25, 0, 0.90, (0.85, 0.5, 0.4), (0.3, 1.0, 0.4)),
    "below":  (35, -24, 50, 11.0, 0, 0, 0.85, (0.5, 0.5, 0.5), None),  # only for what flies: the belly and its doors
    "game":   (180, 59, 45, 11.0, 0, 0, 0.75, (0.5, 0.5, 0.3), None),  # the RTS view: from behind and above, nose up the frame
}


def fit_camera(box, az, el, lens, fill, centre, size, aspect):
    """(camera position, look-at point): looks along the direction az/el at the region's centre from just far enough
    that the region's 8 corners fill `fill` of the frame (sensor 36 mm on the long side)."""
    lo, hi = box
    dims = hi - lo
    c = Vector([lo[i] + centre[i] * dims[i] for i in range(3)])
    half = [(size[i] if size else 1.0) * dims[i] / 2 for i in range(3)]
    d_dir = Vector((math.cos(math.radians(el)) * math.cos(math.radians(az)), math.cos(math.radians(el)) * math.sin(math.radians(az)), math.sin(math.radians(el))))
    fwd = -d_dir
    right = fwd.cross(Vector((0, 0, 1))).normalized()
    up = right.cross(fwd)
    tx = (18.0 / lens) * fill  # sensor 36 mm wide; half-width over the focal length
    ty = tx * aspect[1] / aspect[0]
    need = 1.0
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                v = Vector((sx * half[0], sy * half[1], sz * half[2]))
                need = max(need, abs(v.dot(right)) / tx - v.dot(fwd), abs(v.dot(up)) / ty - v.dot(fwd))
    return c + d_dir * need, c


def render_sky():
    set_pose(0, 0)
    set_pose(0, 0)  # a pose that changes the outline (the Kestrel's open banks) before the box is measured
    box = body_box()  # before the ground is added
    sky_world()
    render_settings(False)
    sc.render.image_settings.file_format = "PNG"
    sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = ARGS.look
    except TypeError:
        looks = [i.identifier for i in sc.view_settings.bl_rna.properties["look"].enum_items]
        print("WARNING: --look %r is not a look of this Blender; kept the default. Looks: %s" % (ARGS.look, ", ".join(looks)), file=sys.stderr)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.dof.use_dof = True
    target = bpy.data.objects.new("target", None); sc.collection.objects.link(target)
    track = cam.constraints.new("TRACK_TO"); track.target = target; track.track_axis = "TRACK_NEGATIVE_Z"; track.up_axis = "UP_Y"
    cam.data.dof.focus_object = target
    print("BODY BOX", tuple(round(v, 2) for v in box[0]), tuple(round(v, 2) for v in box[1]))
    for name in ARGS.shots:
        az, el, lens, fstop, turret, gun, fill, centre, size = SHOT[name]
        set_pose(turret, gun)
        pos, look = fit_camera(box, az, el, lens, fill * (1.35 if IDENT in FLIES else 1), centre, size, RES)  # wings leave the corners of their box empty
        cam.location, target.location = pos, look
        cam.data.lens, cam.data.dof.aperture_fstop = lens, fstop
        sc.render.filepath = os.path.join(OUT, "%s_lod%d_%s_side%d.png" % (IDENT, LOD, name, SIDE))
        bpy.ops.render.render(write_still=True)
        print("WROTE", sc.render.filepath)


# ===========================================================================
# The unit in the HQ hangar (art/hub/img/hangar.jpg, #182): a camera matched to the painting's perspective, a
# shadow-catching floor, lights after the painting, then the render laid over the plate.
# Plate 1584 x 672 (21:9). Measured: horizon y 345, the hall's long axis vanishes at x 322, the back wall's at
# x 2222 -> f 820 px (18.6 mm on 36 mm), camera yaw 29.8 deg off the hall axis, pitched up 0.63 deg; the
# workbench (about 0.9 m) puts the eye at about 1.75 m.
# World: floor z 0, the hall's long axis +Y (towards the big door), the back wall along +X.
# ===========================================================================
def find_plate():
    if ARGS.plate:
        if not os.path.exists(ARGS.plate):
            die("--plate %s does not exist" % ARGS.plate)
        return ARGS.plate
    p = os.path.join(ROOT, "art", "hub", "img", "hangar.jpg")
    if os.path.exists(p):
        return p
    die("no hangar plate. It lives on the branch of #182, not on main. Fetch it with\n"
        '  git show "origin/feat/t182-hub-mockups:art/hub/img/hangar.jpg" > /some/path/hangar.jpg\n'
        "and pass --plate /some/path/hangar.jpg (do not commit it here)")


def render_hangar():
    import numpy as np
    plate_path = find_plate()
    PX = 1584
    F_PX, EYE, YAW, PITCH = 820.0, 1.75, math.radians(29.8), math.radians(0.63)
    TANK_AT = ARGS.at
    # one empty carries every root object, so any unit (hull-rooted or a building) can be placed
    rig = bpy.data.objects.new("rig", None); sc.collection.objects.link(rig)
    for o in [o for o in bpy.data.objects if o.parent is None and o is not rig]:
        o.parent = rig
    rig.location = (TANK_AT[0], TANK_AT[1], 0.0)
    rig.rotation_euler = (0, 0, math.radians(ARGS.tyaw))
    set_pose(ARGS.turret, 0)

    # ---- camera: the painting's
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.sensor_fit = "HORIZONTAL"; cam.data.sensor_width = 36.0
    cam.data.lens = 36.0 * F_PX / PX
    cam.location = (0, 0, EYE)
    # Blender camera looks down -Z; rotate it to look horizontally along d = (sin YAW, cos YAW, 0), then pitch up
    cam.rotation_mode = "XYZ"
    cam.rotation_euler = (math.pi / 2 + PITCH, 0, -YAW)
    cam.data.dof.use_dof = False

    # ---- floor: a shadow catcher (shadows and the unit's light on the painted concrete)
    bpy.ops.mesh.primitive_plane_add(size=22, location=(TANK_AT[0], TANK_AT[1], 0))
    floor = bpy.context.active_object
    floor.is_shadow_catcher = True
    fm = bpy.data.materials.new("floor"); fm.use_nodes = True
    fb = fm.node_tree.nodes["Principled BSDF"]
    fb.inputs["Base Color"].default_value = (0.16, 0.15, 0.14, 1)  # the plate's lit concrete, linear
    fb.inputs["Roughness"].default_value = 0.55
    floor.data.materials.append(fm)

    # walls and roof that the painting has, invisible to the camera, so the unit gets their bounce and occlusion
    def hidden_box(name, loc, size, colour):
        bpy.ops.mesh.primitive_cube_add(location=loc)
        o = bpy.context.active_object; o.name = name; o.scale = (size[0] / 2, size[1] / 2, size[2] / 2)
        m = bpy.data.materials.new(name); m.use_nodes = True
        m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = colour
        m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
        o.data.materials.append(m)
        o.visible_camera = False
        o.visible_shadow = False  # bounce only: the catcher must only darken where the unit shades the floor
        return o
    hidden_box("back_wall", (0, 34, 6), (80, 0.5, 12), (0.05, 0.06, 0.07, 1))
    hidden_box("right_wall", (17, 15, 6), (0.5, 60, 12), (0.05, 0.06, 0.07, 1))
    hidden_box("left_wall", (-14, 15, 6), (0.5, 60, 12), (0.04, 0.045, 0.05, 1))
    hidden_box("roof", (0, 15, 12.5), (80, 60, 0.5), (0.03, 0.035, 0.04, 1))

    # ---- light, after the painting: a dim cool night ambient, hanging lamps as cool pools from above, the long cool-white
    # light strips along the walls, warm sodium light bounced off the floor, the night through the big door behind
    world = bpy.data.worlds.new("night"); sc.world = world; world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.020, 0.028, 0.040, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0

    def light(kind, name, loc, energy, colour, size=None, rot=None, spot=None):
        ld = bpy.data.lights.new(name, kind); ld.energy = energy; ld.color = colour
        if kind == "AREA" and size:
            ld.shape = "RECTANGLE"; ld.size, ld.size_y = size
        if kind == "SPOT" and spot:
            ld.spot_size, ld.spot_blend = math.radians(spot[0]), spot[1]
        if kind in ("POINT", "SPOT"):
            ld.shadow_soft_size = 0.25
        o = bpy.data.objects.new(name, ld); sc.collection.objects.link(o); o.location = loc
        if rot:
            o.rotation_euler = rot
        return o

    COOL, SODIUM = (0.78, 0.86, 1.0), (1.0, 0.72, 0.42)
    # the hanging lamps over the floor (the painting's, at about 9 m): the main pool is over the unit's bay
    light("SPOT", "lamp_key", (TANK_AT[0] - 0.5, TANK_AT[1] + 1.0, 9.0), 3600, COOL, spot=(70, 0.6))
    light("SPOT", "lamp_2", (TANK_AT[0] - 5.5, TANK_AT[1] + 6.0, 9.0), 1200, COOL, spot=(70, 0.6))
    light("SPOT", "lamp_3", (TANK_AT[0] + 4.5, TANK_AT[1] + 9.0, 9.0), 1200, COOL, spot=(70, 0.6))
    # the light strips (long thin emitters), the brightest lines in the painting
    light("AREA", "strip_back", (0, 33.5, 7.2), 1800, COOL, size=(30, 0.15), rot=(math.radians(90), 0, 0))
    light("AREA", "strip_right", (16.5, 15, 7.2), 1800, COOL, size=(0.15, 40), rot=(0, math.radians(-90), 0))
    # warm sodium bounce from the stained floor in the pool of light
    light("AREA", "floor_bounce", (TANK_AT[0] - 1.0, TANK_AT[1] - 3.5, 0.05), 30, SODIUM, size=(8, 6), rot=(math.radians(180), 0, 0))
    # the night sky through the door behind: a cool rim from the far end of the hall
    light("AREA", "door", (-4.5, 32.0, 3.5), 700, (0.45, 0.58, 0.9), size=(8, 7), rot=(math.radians(90), 0, 0))
    # a soft fill from the camera side so the near flank is not black (the open hall behind the camera)
    light("AREA", "fill", (0.0, -4.0, 3.0), 75, (0.7, 0.8, 1.0), size=(6, 4), rot=(math.radians(-75), 0, 0))

    # ---- render: the unit and its shadow over a transparent film, then over the plate
    render_settings(True)
    sc.view_settings.view_transform = "Standard"  # the plate is a finished image: match it, no filmic curve on top
    sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGBA"
    layer = os.path.join(OUT, "%s_lod%d_hangar_layer.png" % (IDENT, LOD))
    sc.render.filepath = layer
    bpy.ops.render.render(write_still=True)

    # ---- composite: the plate scaled to the render (Lanczos via Blender's scale), then alpha over
    plate = bpy.data.images.load(plate_path); plate.scale(*RES)
    fg = bpy.data.images.load(layer)
    P = np.array(plate.pixels[:], dtype=np.float32).reshape(RES[1], RES[0], 4)
    Fg = np.array(fg.pixels[:], dtype=np.float32).reshape(RES[1], RES[0], 4)
    a = Fg[..., 3:4]
    # the hall's air: a little of the plate's cool haze over the unit, so it sits in the same light as the painting
    HAZE, HAZE_K = np.array([0.20, 0.25, 0.31], dtype=np.float32), ARGS.haze
    fg_rgb = Fg[..., :3] * (1.0 - HAZE_K) + HAZE * HAZE_K * (Fg[..., 3:4] > 0.99)
    out = fg_rgb * a + P[..., :3] * (1.0 - a)  # straight alpha over (the catcher's pixels: black at its shadow density)
    res = bpy.data.images.new("comp", RES[0], RES[1], alpha=False)
    res.pixels = np.concatenate([out, np.ones_like(a)], axis=2).ravel().tolist()
    res.filepath_raw = os.path.join(OUT, "%s_lod%d_hangar_side%d.png" % (IDENT, LOD, SIDE)); res.file_format = "PNG"; res.save()
    print("WROTE", res.filepath_raw)


if ARGS.mode == "hangar":
    render_hangar()
else:
    render_sky()
