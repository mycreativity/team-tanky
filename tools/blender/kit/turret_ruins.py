"""The turrets' ruins (#255): the Badger (turret_gun) and the Hornet (turret_rocket), near and far.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python tools/blender/kit/turret_ruins.py -- \\
        [--only turret_gun|turret_rocket] [--save-blend shots/blend/turret_ruins/NN-<step>.blend]

Sculta makes the shapes (tools/sculta/buildings/<id>/ruin/<id>_ruin.sculta near, _ruin_lod3 far); power_buildings.py's ruin steps add _PART, the burnt
tones, the occlusion, the mask and the export: <id>_ruin_lod1.glb, <id>_ruin_lod3.glb, <id>_ruin_lod1_mask.png. One node `base`, no player's colour.
The standing turrets are buildings.py's; only its earth skirt is used here, so that the ground round the turret stays the same when it falls.
"""

import os
import sys

from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import buildings as bk  # noqa: E402
import power_buildings as pb  # noqa: E402
import props as kit  # noqa: E402
import shapes  # noqa: E402

MODELS = ("turret_gun", "turret_rocket")
pb.RUIN_LIMITS.update({m: {1: 1000, 3: 280} for m in MODELS})  # near under 40 % of lod1
pb.TONES.update({
    "burntpaint": pb.burnt(kit.hexc("#73766f"), dust=0.3, soot=0.6, seed=7),
    "burntbag": pb.burnt(kit.mul3(bk.SANDBAG, 0.85), dust=0.1, soot=0.5),
})


def skirt(g, model, lod):
    """The earth round the drum's foot, as buildings.py turret_base has it."""
    shapes.revolve(g, Vector((0, 0, 0)), kit.UP, [(bk.T_R + 0.72, -bk.FOOT_DROP - 0.1), (bk.DRUM_R + 0.06, -0.04)], 12 if lod == 1 else 8, pb.P_GROUND,
                   bk.concrete(bk.EARTH, 0.6), cap_top=False)


pb.RUIN_GROUND.update({m: skirt for m in MODELS})


def main():
    models = [m for m in MODELS if not kit.ONLY or m in kit.ONLY]
    kit.setup_scene()
    fine = [pb.ruin_files(m) for m in models]
    if "--save-blend" in kit.ARGS:
        pb.save_ruins(kit.ARGS[kit.ARGS.index("--save-blend") + 1], models)
    if not all(fine):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
