// The names players read for the units and the base defence: the one place they live. The code keeps
// the kinds ('light', 'heavy', RULES.hq.defence); only what is shown on screen (buttons,
// hints, How to play, the end card, the ?admin page) comes from here.
export const UNIT_NAMES = { light: 'Jackal', heavy: 'Bison', buggy: 'Hare', mortar: 'Beetle', lynx: 'Lynx', artillery: 'Scorpion', howitzer: 'Heron', breaker: 'Rhino', airdefence: 'Mantis', dragonfly: 'Dragonfly', atgm: 'Viper',
  uav: 'Kestrel', // issue #263
  laser: 'Gecko', // issue #349
  bomber: 'Condor', // issue #375
  superheavy: 'Bear', // issue #433
  airstrike: 'Vulture', // issue #437: no unit, a bomber on request (sim/kinds.js STRIKES)
  radar: 'Owl', // issue #390
  raider: 'Fox', // issue #429
  picket: 'Armadillo', // issue #431
}; // the Scorpion: "HIMARS" is never shown on screen (owner)
export const DEFENCE_NAME = 'Hornet';
export const STRUCTURE_NAMES = { hq: 'HQ', extWheeled: 'Wheeled extension', extTracked: 'Tracked extension', plant: 'Plant', gunTurret: 'Badger', rocketTurret: 'Hornet', airbase: 'Airbase' }; // placed buildings (story 09; the turrets of story 05, the Badger and the Hornet in the README)

/** The names that are too long for a tile in the battle's dock (#360); the tooltip and the screen reader keep the full ones. */
export const TILE_NAMES = { extWheeled: 'Wheeled', extTracked: 'Tracked' };

/** The name on the tile of a unit or structure kind; an unknown kind comes back as it is. */
export const tileName = (kind) => TILE_NAMES[kind] ?? UNIT_NAMES[kind] ?? STRUCTURE_NAMES[kind] ?? kind;

/** The on-screen name of a structure kind; an unknown kind comes back as it is. */
export const structureName = (kind) => STRUCTURE_NAMES[kind] ?? kind;

/** The on-screen name of a unit kind; an unknown kind comes back as it is. */
export const unitName = (kind) => UNIT_NAMES[kind] ?? kind;

/** 'a' or 'an' for a name, as it is said: an Owl, an HQ. */
export const article = (name) => (/^(HQ|[AEIOU])/i.test(name) ? 'an' : 'a');
