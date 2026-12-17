"""The HQ's rocket launcher (owner, 6 December 2026), the one part of the HQ that is made here: the turntable with its yoke, and the
head that tips. The rest of the HQ is made of Sculta parts and everything is put together, masked and exported by power_buildings.py
(#241; `--only base_hq`), which imports this file.

The launcher's place is fixed by the rules: LAUNCHER is src/sim/hq_defence.js MOUNT, and the tube mouths are src/render/combat_fx.js
BARREL.hq. The view turns `launcher` about the vertical axis, tips its child `launcher_head` about the trunnion and kicks it back; its
front is +x. Blender axes, metres, the origin at the building's centre on its floor.
"""

import os
import sys

from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as kit  # noqa: E402
import tanks  # noqa: E402  (the shaders and the side paint)
import shapes  # noqa: E402  (bevelled boxes, lofts, turned shapes, tubes)
import buildings as bk  # noqa: E402  (the rounded sections)

Geo, box_at, hexc, UP = kit.Geo, kit.box_at, kit.hexc, kit.UP
paint, metal = tanks.paint, tanks.metal
P_PAINT, P_METAL = 0, 5
DOOR = hexc("#33363a")  # the dark inside the tubes

LAUNCHER = (-3.4, 0.0, 4.36)  # pivot on the command block's roof (sim MOUNT u, v; roof height there)
TRUNNION = 1.05  # the head's tipping axis above the pivot (the node `launcher_head`): clear of the turntable at the launch pitch
TUBE_Z, TUBE_Y = 0.08, 0.32  # the tubes' axes above the trunnion and either side of it
TUBE_TIP = 1.8  # the tube mouths forward of the yaw axis (src/render/combat_fx.js BARREL.hq)


def launcher(far):
    """The rocket launcher's fixed part (node `launcher`; in base coordinates, the node origin is LAUNCHER; the view turns it
    about the vertical axis): a turntable and a yoke of two cheeks with trunnion caps."""
    g = Geo()
    p = Vector(LAUNCHER)
    pt = paint(grime=0.2, ao_lo=0.5)
    lite = metal(tanks.METAL_LIGHT)
    if far:
        shapes.revolve(g, p - Vector((0, 0, 0.05)), UP, [(0.75, 0.0), (0.7, 0.35)], 8, P_METAL, lite)
        for s in (-1, 1):
            box_at(g, (p.x, s * 0.7, p.z + 0.75), (0.5, 0.12, 0.9), P_PAINT, pt)
        return g
    shapes.revolve(g, p - Vector((0, 0, 0.05)), UP, [(0.75, 0.0), (0.75, 0.24), (0.7, 0.3, True), (0.55, 0.35)], 20, P_METAL, lite)
    for s in (-1, 1):
        shapes.bevel_box(g, (p.x, s * 0.7, p.z + 0.75), (0.5, 0.12, 0.9), P_PAINT, pt, bevel=0.04)
        shapes.revolve(g, (p.x, s * 0.76, p.z + TRUNNION), (0, s, 0), [(0.17, 0.0), (0.17, 0.05), (0.12, 0.09)], 12, P_METAL, lite)
    return g


def launcher_head(far):
    """What tips (node `launcher_head`, a child of `launcher`; its origin the trunnion, TRUNNION above the pivot): a rounded
    housing between the cheeks and two tubes, level at rest (the view tips the head to its pitch), their mouths TUBE_TIP
    forward of the yaw axis."""
    g = Geo()
    t = Vector(LAUNCHER) + Vector((0.0, 0.0, TRUNNION))
    pt = paint(grime=0.2, ao_lo=0.5)
    mt = metal(tanks.METAL)
    ax = Vector((1.0, 0.0, 0.0))
    length = TUBE_TIP + 0.4 - 0.03
    if far:
        box_at(g, (t.x, t.y, t.z), (1.1, 1.2, 0.7), P_PAINT, pt)
        for dy in (-TUBE_Y, TUBE_Y):
            shapes.tube(g, (t.x - 0.4, t.y + dy, t.z + TUBE_Z), (t.x + TUBE_TIP, t.y + dy, t.z + TUBE_Z), 0.2, 5, P_METAL, mt)
        return g
    shapes.loft(g, bk.x_rings([(-0.55, 0.52, 0.3, 0.0), (-0.45, 0.6, 0.36, 0.0), (0.42, 0.6, 0.36, 0.0), (0.55, 0.52, 0.3, 0.0)], 16, 3.0, t),
                P_PAINT, pt, crease=set())
    for dy in (-TUBE_Y, TUBE_Y):
        b = Vector((t.x - 0.4, t.y + dy, t.z + TUBE_Z))
        shapes.revolve(g, b, ax, [(0.2, 0.0), (0.2, length), (0.14, length + 0.03, True)], 14, P_METAL, mt, cap_bottom=True, cap_top=False)
        shapes.revolve(g, b, ax, [(0.14, length + 0.03)], 14, P_METAL, metal(DOOR))
    return g
