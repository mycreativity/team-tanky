// Where the unit and building model files are (issue #197; the convention is the wiki page Art-Model-Files).
// One folder per unit and per building under assets/models/, every file named after its detail level:
//   assets/models/units/<id>/<id>_lod<N>.glb         units/_shared/ holds the digit and emblem atlases
//   assets/models/units/<id>/<id>_lod<N>_mask.png    a mask is named after the level it was baked for (lod2 uses lod1's)
//   assets/models/buildings/<id>/...                 the same for buildings
//   assets/ui/units/<id>.png, assets/ui/buildings/<id>.png   the buy pictures
// lod0 is the most detailed (hub), lod1 the match model, lod2 the far one. The tools/blender/kit scripts write the same
// paths (kit/model_files.py). A "name" below is the path under assets/models/ without its extension: the key of the
// loaded models and masks, and `assets/models/${name}.glb` / `.png` the file.

/** Group folders. */
export const UNITS = 'units';
export const BUILDINGS = 'buildings';

/** The name of a model: `units/heavy/heavy_lod1`. `group` is UNITS or BUILDINGS, `lod` 0, 1 or 2. */
export const modelName = (group, id, lod) => `${group}/${id}/${id}_lod${lod}`;
/** The name of the mask baked for a level: `units/heavy/heavy_lod1_mask`. */
export const maskName = (group, id, lod) => `${modelName(group, id, lod)}_mask`;
/** The site path of a buy picture: `assets/ui/units/heavy.png`. */
export const buyPicture = (group, id) => `assets/ui/${group}/${id}.png`;

/** The shared atlases (names): the unit numbers' digits for LOD1 and LOD0 (the hub's is finer) and the emblems. */
export const DIGITS_NAME = 'units/_shared/digits_lod1';
export const DIGITS_HUB_NAME = 'units/_shared/digits_lod0';
export const EMBLEMS_NAME = 'units/_shared/emblems';

/** Placed-building kind (src/sim/structures.js) -> building id (its folder, also the buy picture's name). The HQ's is drawn by base_view.js, the others' by structure_view.js. */
export const STRUCTURE_MODEL = {
  hq: 'base_hq', workshop: 'workshop',
  tankWorks: 'workshop', // PLACEHOLDER until #240 is merged: its own model's folder is 'tank_works'
  gunTurret: 'turret_gun', rocketTurret: 'turret_rocket',
};
