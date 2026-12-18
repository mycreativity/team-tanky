// The names players read for the units and the base defence: the one place they live. The code keeps
// the kinds ('light', 'heavy', 'salvage', RULES.hq.defence); only what is shown on screen (buttons,
// hints, How to play, the end card, the ?admin page) comes from here.
export const UNIT_NAMES = { light: 'Jackal', heavy: 'Bison', salvage: 'Mule', buggy: 'Hare', mortar: 'Beetle', lynx: 'Lynx', artillery: 'Scorpion', howitzer: 'Heron', breaker: 'Rhino', airdefence: 'Mantis', dragonfly: 'Dragonfly', atgm: 'Viper', jammer: 'Bat',
  uav: 'Kestrel', // issue #263
}; // the Scorpion: "HIMARS" is never shown on screen (owner)
export const DEFENCE_NAME = 'Hornet';
export const STRUCTURE_NAMES = { hq: 'HQ', workshop: 'Workshop', tankWorks: 'Tank Works', plant: 'Plant', gunTurret: 'Badger', rocketTurret: 'Hornet', airbase: 'Airbase', repairBay: 'Repair bay' }; // placed buildings (story 09; the turrets of story 05, the Badger and the Hornet in the README)

/** The on-screen name of a structure kind; an unknown kind comes back as it is. */
export const structureName = (kind) => STRUCTURE_NAMES[kind] ?? (kind === 'cable' ? 'cable' : kind); // 'cable': a Mule's job that lays or mends one (jobs.js)

/** The on-screen name of a unit kind; an unknown kind comes back as it is. */
export const unitName = (kind) => UNIT_NAMES[kind] ?? kind;
