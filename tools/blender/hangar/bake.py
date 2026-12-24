"""The bake of hangar.py (#406): one atlas a group. Called with hangar.py's own globals."""
import math, os
import bpy, bmesh


def new_image(name, size, light):
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=light)
    img.colorspace_settings.name = "Non-Color" if light else "sRGB"
    return img


def aim(o, img):
    """Every material of `o` bakes into `img`."""
    for m in o.data.materials:
        N = m.node_tree.nodes
        n = N.get("BAKE") or N.new("ShaderNodeTexImage")
        n.name = "BAKE"; n.image = img
        for x in N: x.select = False
        n.select = True; N.active = n


def unwrap(o, size, planar=None):
    me = o.data
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    uv = me.uv_layers.new(name="UVMap")
    if planar:
        x0, x1, y0, y1 = planar
        for l in me.loops:
            v = me.vertices[l.vertex_index].co
            uv.data[l.index].uv = ((v.x - x0) / (x1 - x0), (v.y - y0) / (y1 - y0))
        return
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(50), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin_method="FRACTION", margin=2.2 / size, rotate=True, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")


def cut_long(o, step):
    """Long faces get vertices on the way, so the smart unwrap can lay them in rows that fill the atlas."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    for ax in range(3):
        lo = min(v.co[ax] for v in bm.verts); hi = max(v.co[ax] for v in bm.verts)
        k = math.floor(lo / step) + 1
        while k * step < hi:
            no = [0, 0, 0]; no[ax] = 1; at = [0, 0, 0]; at[ax] = k * step + 0.013
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=at, plane_no=no)
            k += 1
    bm.to_mesh(o.data); bm.free()


def curtain(moving, up):
    for v in moving.data.vertices:
        if v.co.y > 32: v.co.z += up
    moving.data.update(); moving.update_tag(); bpy.context.view_layer.update()


def run(G):
    scene, A = bpy.context.scene, G["A"]
    objs = {k: G[k] for k in ("floor", "shell", "steel", "gear")}
    moving = G["join"](list(G["lift"].values()) + [G["door"]], "moving")
    objs["moving"] = moving
    G["apron"].hide_render = False
    G["SIZES"]["moving"] = (1024, 512)
    want = list(objs) if A.bake == "all" else A.bake.split(",")
    scene.render.bake.margin = 6
    scene.render.bake.use_clear = True
    gear = objs["gear"]

    def bake(o, name, size, light, samples):
        img = new_image(name, size, light)
        aim(o, img)
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
        scene.cycles.samples = samples
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"} if light else {"COLOR"})
        img.filepath_raw = os.path.join(A.out, name + (".exr" if light else ".png"))
        img.file_format = "OPEN_EXR" if light else "PNG"
        img.save()
        print("baked", name, flush=True)

    for name in want:
        o = objs[name]
        big, small = G["SIZES"][name]
        for n in ("steel", "gear"):  # smooth where round
            if name == n:
                bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
                bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
        if name in ("steel", "shell"): cut_long(o, 8.0 if name == "steel" else 14.0)
        unwrap(o, small, G["FLOOR"] if name == "floor" else None)
        gear.hide_render = name != "gear"
        moving.hide_render = False
        G["light"](True, True)
        bake(o, name + "_albedo", big, False, 8)
        G["light"](True, False); bake(o, name + "_base", small, True, A.samples)
        curtain(moving, 7.0)  # the day comes in: the curtain is up
        G["light"](False, True)
        bake(o, name + "_door", small, True, A.samples)
        curtain(moving, -7.0)
        if name == "floor":  # the gear's shade on the floor, as a share of the light without it
            G["light"](True, False); gear.hide_render = False
            bake(o, "floor_gear", small, True, A.samples)
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True)
        out = os.path.join(A.out, name + ".glb")
        if name == "moving":
            split(o)
        bpy.ops.export_scene.gltf(filepath=out, use_selection=True, export_materials="NONE", export_normals=True, export_apply=True, export_yup=True)
        tris = sum(len(p.vertices) - 2 for x in bpy.context.selected_objects for p in x.data.polygons)
        print("wrote", name, tris, "triangles", flush=True)


def split(o):
    """platform (moves down), shaft and rim (stand), curtain (moves up)."""
    def part(name, test):
        me = o.data.copy(); c = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(c)
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if not test(f)], context="FACES")
        bm.to_mesh(me); bm.free(); c.select_set(True)
    mats = [m.name for m in o.data.materials]
    at = lambda f: f.calc_center_median()
    part("curtain", lambda f: at(f).y > 32)
    part("platform", lambda f: mats[f.material_index] == "tread")
    part("shaft", lambda f: mats[f.material_index] == "bay")
    part("rim", lambda f: mats[f.material_index] == "hazard" and at(f).y < 30)
    o.select_set(False)
