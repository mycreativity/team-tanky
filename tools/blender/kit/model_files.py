"""Where the unit and building model files are written (issue #197; the Python twin of src/render/model_files.js; the
convention is the wiki page Art-Model-Files).

One folder per unit and per building under assets/models/, every file named after its detail level:
    assets/models/units/<id>/<id>_lod<N>.glb         units/_shared/ holds digits_lod1.png, digits_lod0.png, emblems.png
    assets/models/units/<id>/<id>_lod<N>_mask.png    a mask is named after the level it was baked for (lod2 uses lod1's)
    assets/models/buildings/<id>/...                 the same for buildings
    assets/ui/units/<id>.png, assets/ui/buildings/<id>.png   the buy pictures
lod0 is the most detailed (hub), lod1 the match model, lod2 the far one; a model in LOD3 (#238) has a third match level: lod1 near,
lod2 medium, lod3 far, the last with its own triangle limit. A "name" is the path under assets/models/ without
its extension (`units/heavy/heavy_lod1`), as in the game. The scripts in this folder keep their own kind names (`tank_heavy`,
`base_hq`, `workshop`); `unit_id` turns `tank_heavy` into the id `heavy`.
"""

import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
MODELS = os.environ.get("WOLFRAM_MODELS_DIR") or os.environ.get("TANKY_MODELS_DIR") or os.path.join(ROOT, "assets", "models")  # WOLFRAM_MODELS_DIR (before #477 TANKY_MODELS_DIR): write somewhere else (a try-out, never the committed files)
UI = os.path.join(ROOT, "assets", "ui")
UNITS, BUILDINGS = "units", "buildings"
SHARED = "units/_shared"

# The models with a third match level (#238), as "<group>/<id>": its triangle limit. The twin of src/render/model_files.js LOD3
# (tests/model_files.test.js keeps the two equal): the game asks for an lod3 file only for these, and the exporters write,
# limit and verify one only for these.
LOD3 = {"units/heavy": 800, "units/superheavy": 900, "units/airstrike": 500, "units/light": 800, "units/buggy": 500, "units/mortar": 700, "units/lynx": 800, "units/artillery": 800, "units/salvage": 700, "units/airdefence": 1000, "units/breaker": 900, "units/howitzer": 900, "units/atgm": 700, "units/uav": 900, "units/laser": 700, "units/bomber": 850, "units/radar": 800, "units/raider": 700, "units/picket": 700,
        "buildings/tank_works": 1000, "buildings/plant": 900, "buildings/turret_gun": 400, "buildings/turret_rocket": 400, "buildings/base_hq": 700, "buildings/workshop": 1000, "buildings/repair_bay": 900,
        "buildings/ext_wheeled": 700, "buildings/ext_tracked": 800}


# The buildings with a ruin model of their own (#255): the twin of src/render/model_files.js RUINS.
RUINS = ("tank_works", "plant", "turret_gun", "turret_rocket", "base_hq", "workshop", "repair_bay", "ext_wheeled", "ext_tracked")


def ruin_name(ident, lod):
    """`buildings/plant/plant_ruin_lod1`: a building's ruin, near (1) or far (3); its one mask is `..._ruin_lod1_mask`."""
    return "%s/%s/%s_ruin_lod%d" % (BUILDINGS, ident, ident, lod)


def has_lod3(group, ident):
    """True when the model `ident` of `group` declares an lod3."""
    return "%s/%s" % (group, ident) in LOD3


def lod3_limit(group, ident):
    """The triangle limit of a model's lod3 (KeyError when it declares none)."""
    return LOD3["%s/%s" % (group, ident)]


# The path helpers below are for the exporters, which write: each makes the file's folder as it returns the path.
def out(path):
    """`path`, its folder made."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    return path


def unit_id(kind):
    """`tank_heavy` -> `heavy` (a unit kind of tanks.py KINDS); anything else is returned as it is."""
    return kind[5:] if kind.startswith("tank_") else kind


def model_name(group, ident, lod):
    """`units/heavy/heavy_lod1`: the path under assets/models/ without its extension."""
    return "%s/%s/%s_lod%d" % (group, ident, ident, lod)


def mask_name(group, ident, lod):
    """`units/heavy/heavy_lod1_mask`: the mask baked for that level."""
    return model_name(group, ident, lod) + "_mask"


def glb(name):
    """The absolute .glb path of a name (the folder is made)."""
    return out(os.path.join(MODELS, name + ".glb"))


def mask_png(group, ident, lod):
    """The absolute .png path of a mask (the folder is made)."""
    return out(os.path.join(MODELS, mask_name(group, ident, lod) + ".png"))


def shared_png(file):
    """units/_shared/<file>: digits_lod1.png, digits_lod0.png, emblems.png."""
    return out(os.path.join(MODELS, SHARED, file))


def buy_picture(group, ident):
    """assets/ui/<group>/<id>.png."""
    return out(os.path.join(UI, group, ident + ".png"))



def building_glb(name):
    """The .glb of a building's exported name as buildings.py writes it: `workshop` is lod1, `workshop_far` lod2,
    `workshop_far3` lod3 (a model that declares one, LOD3)."""
    return glb(model_name(BUILDINGS, building_base(name), building_lod(name)))


def building_lod(name):
    """The level of a building's exported name: `workshop` 1, `workshop_far` 2, `workshop_far3` 3."""
    return 3 if name.endswith("_far3") else 2 if name.endswith("_far") else 1


def building_base(name):
    """`workshop_far3` -> `workshop`."""
    return name[:-5] if name.endswith("_far3") else name[:-4] if name.endswith("_far") else name
