"""The big explosion as a film (issue #355): fire and smoke computed with Blender's fluid simulation and drawn from the game's fixed camera.

    B=/Applications/Blender.app/Contents/MacOS/Blender
    $B -b --factory-startup --python tools/blender/blast_film.py -- <folder>              computes it (about 6 minutes on an M3 Pro, 900 MB) and draws the pictures
    $B -b <folder>/blast.blend --python tools/blender/blast_film.py -- <folder> --draw     draws the pictures of a finished simulation again (about 4 minutes)
    python3 tools/textures/blast_film.py <folder>                                          packs the pictures for the game (assets/effects/)

Developer tool, laptop only. The folder is work, not a source: keep it out of the repository, this script makes it again.
Options: --seed 1 (another seed is another explosion), --res 128 (voxels along the longest side), --frames 90 (30 a second), --only 1,2,3 (which frames to draw),
--px 512, --samples 96, and the look of the smoke and the fire: --thick 9, --clear 0.82, --fire 5, --firepow 2.2.
For a quick look: --res 64 --frames 40 --only 3,10,22 --px 160 --samples 16 (half a minute).

One picture per frame, linear, and its channels are kept apart, so that the game's shader does the colours (src/render/blast_film_view.js):
    R  the sun on the smoke when the sun stands behind it (what the south side of the valley sees)
    B  the same with the sun behind the camera (what the north side sees)
    G  the light of the fire itself
    A  how much it covers
"""
import math, os, random, sys, time
import bpy
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:]
OUT = os.path.abspath(ARGS[0])


def opt(name, default, kind: type = float):
    return kind(ARGS[ARGS.index('--' + name) + 1]) if '--' + name in ARGS else default


# The 32 pictures of the game's sheet: close together while the fire bursts out, further apart while the smoke drifts.
GAME = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 31, 34, 37, 40, 44, 48, 52, 57, 62, 67, 72, 77, 82, 88]
SEED, RES, FRAMES = opt('seed', 1, int), opt('res', 128, int), opt('frames', 90, int)
ONLY = [int(x) for x in opt('only', '', str).split(',') if x] or [f for f in GAME if f <= FRAMES]
PITCH = math.radians(50)      # the game's camera looks 50 degrees down (src/render/camera_rig.js)
SIZE, HIGH = 14.0, 13.0       # metres of the box the smoke lives in; the blast itself is about 5 across at its start
VIEW, AIM = 11.5, 3.8         # metres across a picture, metres above the ground at its middle: tools/textures/blast_film.py has the same two
SUN = (0.622, 0.672, 0.401)   # towards the sun of the valley (level.json) in this scene: x right, y away from the camera, z up


# ---------------------------------------------------------------- the simulation
def fluid(o, kind):
    m = o.modifiers.new('Fluid', 'FLUID')
    m.fluid_type = kind
    return m


def make_domain():
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, HIGH / 2))
    o = bpy.context.object
    o.name, o.scale = 'domain', (SIZE, SIZE, HIGH)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    d = fluid(o, 'DOMAIN').domain_settings
    d.domain_type, d.resolution_max, d.use_adaptive_domain = 'GAS', RES, False
    d.cache_type, d.cache_data_format, d.cache_directory = 'ALL', 'OPENVDB', os.path.join(OUT, 'cache')
    d.cache_frame_start, d.cache_frame_end = 1, FRAMES
    d.time_scale, d.cfl_condition = 1.15, 4
    d.use_adaptive_timesteps, d.timesteps_min, d.timesteps_max = True, 1, 6
    d.alpha, d.beta, d.vorticity = 0.7, 3.6, 0.34  # how smoke rises, how heat rises, how much it curls
    d.burning_rate, d.flame_smoke, d.flame_vorticity, d.flame_ignition, d.flame_max_temp = 0.5, 1.6, 0.9, 1.4, 3.2
    d.use_dissolve_smoke, d.dissolve_speed, d.use_dissolve_smoke_log = True, 90, True
    d.use_collision_border_bottom = True  # the ground; the smoke may leave the box everywhere else
    for side in ('front', 'back', 'left', 'right', 'top'):
        setattr(d, f'use_collision_border_{side}', False)
    d.use_noise, d.noise_scale, d.noise_strength, d.noise_pos_scale = True, 2, 1.7, 1.6
    return o


def ball(r, at, seed, bumps=0.45):
    """An uneven ball: a round one would show as a round fireball."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=r, location=at)
    o, q = bpy.context.object, random.Random(seed)
    waves = [(Vector((q.uniform(-1, 1), q.uniform(-1, 1), q.uniform(-1, 1))).normalized() * q.uniform(1.5, 4.2), q.uniform(0, 6.3)) for _ in range(7)]
    for v in o.data.vertices:
        n = v.co.normalized()
        v.co *= 1 + bumps * sum(math.sin(w.dot(n) * 2.2 + ph) for w, ph in waves) / 7
    o.hide_render = True
    return o


def emitter(o, fuel, heat, out, rand, push, on, reach=0.6):
    """`o` gives off burning fuel and smoke during the frames `on`: `out` along its surface, `push` as a whole."""
    f = fluid(o, 'FLOW').flow_settings
    f.flow_type, f.flow_behavior = 'BOTH', 'INFLOW'
    f.fuel_amount, f.density, f.temperature = fuel, 1.0, heat
    f.surface_distance, f.volume_density = reach, 1.0
    f.use_initial_velocity, f.velocity_factor, f.velocity_normal, f.velocity_random, f.velocity_coord = True, 1.0, out, rand, push
    for value, frame in ((True, on[0]), (True, on[1]), (False, on[1] + 1)):
        f.use_inflow = value
        f.keyframe_insert('use_inflow', frame=frame)


def simulate():
    scene, rnd = bpy.context.scene, random.Random(SEED)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    scene.frame_start, scene.frame_end, scene.render.fps = 1, FRAMES, 30
    domain = make_domain()
    # the heart: a few uneven balls close together, so that the fire has lobes
    emitter(ball(1.05, (0, 0, 0.75), SEED), 3.4, 2.2, 6.0, 3.0, (0, 0, 5.0), (1, 5))
    for k in range(4):
        a, r = k * math.pi / 2 + rnd.uniform(-0.5, 0.5), rnd.uniform(0.9, 1.4)
        o = ball(rnd.uniform(0.5, 0.8), (math.cos(a) * r, math.sin(a) * r, rnd.uniform(0.4, 0.9)), SEED * 10 + k)
        emitter(o, 2.6, 1.8, 3.5, 2.5, (math.cos(a) * 3.2, math.sin(a) * 3.2, 2.4), (1 + k % 3, 5 + k % 3))
    # burning lumps thrown out on arcs: each draws a trail of fire and smoke behind it
    for k in range(11):
        a = k * 2 * math.pi / 11 + rnd.uniform(-0.25, 0.25)
        up, outward, r = rnd.uniform(5.5, 11.5), rnd.uniform(3.4, 6.6), rnd.uniform(0.10, 0.2)
        o, last = ball(r, (0, 0, 0.8), 49 + SEED + k, 0.2), int(rnd.uniform(12, 22))
        p, v = Vector((math.cos(a) * 0.7, math.sin(a) * 0.7, 0.8)), Vector((math.cos(a) * outward, math.sin(a) * outward, up))
        for frame in range(1, last + 3):
            o.location = p
            o.keyframe_insert('location', frame=frame)
            p, v = p + v / 30, v * 0.985 + Vector((0, 0, -9.8 / 30))
            p.z = max(p.z, 0.1)
        emitter(o, 1.9, 1.4, 0.4, 0.8, (0, 0, 0), (1, last), 0.9)
    make_view(domain)
    t = time.time()
    with bpy.context.temp_override(object=domain, active_object=domain):
        bpy.ops.fluid.bake_all()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'blast.blend'))
    print('computed in', round(time.time() - t), 's', flush=True)


# ---------------------------------------------------------------- the pictures
def make_view(domain):
    scene = bpy.context.scene
    cam = bpy.data.cameras.new('cam')
    cam.type, cam.clip_end = 'ORTHO', 200
    co = bpy.data.objects.new('cam', cam)
    scene.collection.objects.link(co)
    co.location = Vector((0, 0, AIM)) + Vector((0, -math.cos(PITCH), math.sin(PITCH))) * 40
    co.rotation_euler = (math.radians(90) - PITCH, 0, 0)
    scene.camera = co
    for name, colour, to in (('behind', (1, 0, 0), SUN), ('front', (0, 0, 1), (-SUN[0], -SUN[1], SUN[2]))):  # red and blue: two suns in one picture
        light = bpy.data.lights.new(name, 'SUN')
        light.energy, light.color, light.angle = 5.5, colour, 0.05
        lo = bpy.data.objects.new(name, light)
        scene.collection.objects.link(lo)
        lo.rotation_euler = Vector(to).to_track_quat('Z', 'Y').to_euler()
    w = bpy.data.worlds.new('sky')
    scene.world, w.use_nodes = w, True
    sky = w.node_tree.nodes['Background'].inputs
    sky[0].default_value, sky[1].default_value = (0.2, 0, 0.2, 1), 1
    m = bpy.data.materials.new('smoke')
    m.use_nodes = True
    domain.data.materials.clear()
    domain.data.materials.append(m)


def make_smoke():
    """Smoke that thins where it burns, and fire in the green channel only."""
    m = bpy.data.materials['smoke']
    m.cycles.volume_interpolation = 'CUBIC'  # linear shows the voxels as small blocks once the game draws it four times as large
    tree = m.node_tree
    tree.nodes.clear()
    new, link = tree.nodes.new, tree.links.new

    def attr(name):
        n = new('ShaderNodeAttribute')
        n.attribute_name = name
        return n.outputs['Fac']

    def calc(op, a, b):
        n = new('ShaderNodeMath')
        n.operation = op
        for k, v in enumerate((a, b)):
            if isinstance(v, (int, float)): n.inputs[k].default_value = v
            else: link(v, n.inputs[k])
        return n.outputs[0]

    flame = attr('flame')
    vol, out = new('ShaderNodeVolumePrincipled'), new('ShaderNodeOutputMaterial')
    for name, value in (('Density Attribute', ''), ('Color', (0.62, 0.62, 0.62, 1)), ('Anisotropy', 0.25), ('Emission Color', (0, 1, 0, 1))):
        vol.inputs[name].default_value = value
    clear = calc('SUBTRACT', 1.0, calc('MULTIPLY', calc('MINIMUM', flame, 1.0), opt('clear', 0.82)))
    link(calc('MULTIPLY', calc('MULTIPLY', attr('density'), opt('thick', 9.0)), clear), vol.inputs['Density'])
    link(calc('MULTIPLY', calc('POWER', flame, opt('firepow', 2.2)), opt('fire', 5.0)), vol.inputs['Emission Strength'])
    link(vol.outputs[0], out.inputs['Volume'])


def draw():
    scene = bpy.context.scene
    r, c = scene.render, scene.cycles
    r.engine, r.film_transparent = 'CYCLES', True
    r.resolution_x = r.resolution_y = opt('px', 512, int)
    scene.camera.data.ortho_scale = VIEW
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'METAL'
    c.device, c.samples, c.volume_bounces, c.max_bounces = 'GPU', opt('samples', 96, int), 3, 4
    c.use_denoising, c.denoiser = True, 'OPENIMAGEDENOISE'
    scene.view_settings.view_transform = 'Raw'
    r.image_settings.file_format, r.image_settings.color_mode, r.image_settings.color_depth = 'OPEN_EXR', 'RGBA', '16'
    make_smoke()
    t = time.time()
    for frame in ONLY:
        scene.frame_set(frame)
        r.filepath = os.path.join(OUT, f'r_{frame:03d}.exr')
        bpy.ops.render.render(write_still=True)
    print('drew', len(ONLY), 'pictures in', round(time.time() - t), 's', flush=True)


os.makedirs(OUT, exist_ok=True)
os.chdir(OUT)  # the simulation leaves a file of noise (24 MB) in the folder it runs in
if '--draw' not in ARGS:
    simulate()
draw()
