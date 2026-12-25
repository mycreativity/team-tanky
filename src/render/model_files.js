// Where the unit and building model files are (issue #197; the convention is the wiki page Art-Model-Files).
// One folder per unit and per building under assets/models/, every file named after its detail level:
//   assets/models/units/<id>/<id>_lod<N>.glb         units/_shared/ holds the digit and emblem atlases
//   assets/models/units/<id>/<id>_lod<N>_mask.png    a mask is named after the level it was baked for (lod2 uses lod1's)
//   assets/models/buildings/<id>/...                 the same for buildings
//   assets/ui/units/<id>.png, assets/ui/buildings/<id>.png   the buy pictures
// lod0 is the most detailed (hub), lod1 the match model, lod2 the far one; a model in LOD3 (below) has a third match level
// (#238): lod1 near, lod2 medium, lod3 far. The tools/blender/kit scripts write the same
// paths (kit/model_files.py). A "name" below is the path under assets/models/ without its extension: the key of the
// loaded models and masks, and `assets/models/${name}.glb` / `.png` the file.

/** Group folders. */
export const UNITS = 'units';
export const BUILDINGS = 'buildings';

/**
 * The models with a third match level (#238): lod1 near, lod2 medium, lod3 far. The one place that says so, so the game never
 * asks for a file that is not there. Ids per group (the folder name: `heavy`, `base_hq`, `ext_wheeled`, `turret_gun`); the kit's
 * twin is tools/blender/kit/model_files.py LOD3 (tests/model_files.test.js keeps the two equal).
 */
export const LOD3 = Object.freeze({ [UNITS]: Object.freeze(['heavy', 'light', 'buggy', 'mortar', 'lynx', 'artillery', 'airdefence', 'breaker', 'howitzer', 'superheavy', 'atgm', 'uav', 'laser', 'bomber', 'radar', 'raider', 'picket', 'airstrike']), [BUILDINGS]: Object.freeze(['plant', 'turret_gun', 'turret_rocket', 'base_hq', 'ext_wheeled', 'ext_tracked']) });
/**
 * Models that stay on disk and in the kit (its LOD3 and RUINS still list them) but that the game no longer loads: the Mule (`salvage`, #294), the
 * repair bay (#294), the Workshop and the Tank Works (#295, replaced by the HQ extensions). tests/model_files.test.js counts them with LOD3.
 */
export const RETIRED = Object.freeze({ [UNITS]: Object.freeze(['salvage']), [BUILDINGS]: Object.freeze(['workshop', 'tank_works', 'repair_bay']) });
/** True when the model `id` of `group` has an lod3. `declared` is LOD3's shape; only the tests give another. */
export const hasLod3 = (group, id, declared = LOD3) => (declared[group] ?? []).includes(id);
/** The match levels of a model, near first: [1, 2], or [1, 2, 3] with an lod3. */
export const matchLevels = (group, id, declared = LOD3) => (hasLod3(group, id, declared) ? [1, 2, 3] : [1, 2]);
/** The names of the match models (near, medium or far, ...) of a model: what the loader fetches. */
export const matchModelNames = (group, id, declared = LOD3) => matchLevels(group, id, declared).map((lod) => modelName(group, id, lod));

/** The name of a model: `units/heavy/heavy_lod1`. `group` is UNITS or BUILDINGS, `lod` 0, 1, 2 or 3. */
export const modelName = (group, id, lod) => `${group}/${id}/${id}_lod${lod}`;
/** The buildings with a ruin model of their own (#255); any other's ruin is its standing model, burnt. The kit's twin: model_files.py RUINS (with RETIRED's buildings). */
export const RUINS = Object.freeze(['plant', 'turret_gun', 'turret_rocket', 'base_hq', 'ext_wheeled', 'ext_tracked']);
export const hasRuin = (id) => RUINS.includes(id);
/** The name of a building's ruin model: `buildings/plant/plant_ruin_lod1` (near, also in the medium band) or `_lod3` (far). */
export const ruinName = (id, lod) => `${BUILDINGS}/${id}/${id}_ruin_lod${lod}`;
/** The ruin's one small mask, for both levels: `buildings/plant/plant_ruin_lod1_mask`. */
export const ruinMaskName = (id) => `${ruinName(id, 1)}_mask`;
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
  hq: 'base_hq', extWheeled: 'ext_wheeled', // the HQ extensions (issue #295)
  extTracked: 'ext_tracked', plant: 'plant',
  gunTurret: 'turret_gun', rocketTurret: 'turret_rocket',
};
