// The one table of unit kinds (pure data, no DOM). Adding a kind: add a row here, then make tests/kinds.test.js green.
// class: 'vehicle' (crushes infantry, triggers mines, uses repair doors) | 'infantry' (story 02)
// gun:   'cannon' | 'mg' | 'rockets' | 'mortar' (the Beetle) | 'howitzer' (the Heron) | null (salvage)
// buyAt: the kind of building that queues, builds and repairs it (a key of doors.js DOORS_OF): 'hq' Mules, 'workshop' wheels, 'tankWorks' tracks (issue #233)
// needLevel: the level of that building that unlocks the kind (the Workshop's 1 or 2, story 06; the others have only level 1)
// code:  track stamp code (1..15), never reused
// engine / shot: which engine loop pair / shot sound the kind uses (salvage has no loop: see soundscape.js)
// manual: true = the Scorpion: no gun in combat.js's sense; deployed it fires by itself (artillery.js, issue #231)
// deploys: true = it stands still and unfolds before it works, and folds before it drives (deploy.js): the Scorpion and the Mantis
// antiAir: true = the Mantis (issue #246, airdefence.js): no gun for the ground; deployed it shoots rockets and shells out of the air
// max: at most this many per side, alive or queued (match.js orderBuy refuses 'max'); none: only RULES.unitCap
// fells: true = it knocks over fellable pines on its route (issue #33, src/sim/trees.js); the Bison and the Rhino. Missed shells: trees.js shellFells (gun 'cannon' or 'mortar', #175)
// indirect: true = it fires in a high arc at a target it sees, not at one nearer than RULES minRange (the Beetle, issue #139; the Heron, #179)
// noAir: true = its gun cannot hit a flying unit (air.js canHitAir; the Rhino, #180)
// model: false = no art yet (tests/kinds.test.js skips the model files)
// armour: 'light' | 'medium' | 'heavy' (buildings count as 'building'); weapon: 'mg' | 'auto' (autocannon) | 'ap' (armour-piercing cannon) |
//        'he' (explosive) | 'demo' (the Rhino's demolition gun, #180) | null (salvage). A hit or splash takes damage x RULES.damageTable[weapon][armour] (issue #164, part of #159).
export const KINDS = {
  light:   { class: 'vehicle', armour: 'medium', weapon: 'ap', gun: 'cannon', buyAt: 'workshop', needLevel: 1, code: 1, engine: 'light', shot: 'light' },
  heavy:   { class: 'vehicle', armour: 'heavy', weapon: 'ap', gun: 'cannon', buyAt: 'tankWorks', needLevel: 1, code: 2, engine: 'heavy', shot: 'heavy', fells: true },
  salvage: { class: 'vehicle', armour: 'medium', weapon: null, gun: null,     buyAt: 'hq', needLevel: 1, code: 3, engine: 'salvage', shot: null },
  buggy:   { class: 'vehicle', armour: 'light', weapon: 'mg', gun: 'mg', buyAt: 'workshop', needLevel: 1, code: 4, engine: 'light', shot: 'mg' },
  // The Scorpion (story 01, src/sim/artillery.js): rocket artillery. `manual`: combat.js's aiming skips it and it takes no attack
  // order (hasGun is false for it); deployed, it fires by itself (autoAim, issue #231).
  // The Beetle (issue #139): a mortar truck. `indirect`: it lobs shells over cover at a target it sees, never inside RULES.mortar.minRange (src/sim/combat.js).
  mortar:  { class: 'vehicle', armour: 'light', weapon: 'he', gun: 'mortar', buyAt: 'workshop', needLevel: 1, code: 6, engine: 'light', shot: 'mortar', indirect: true },
  // The Lynx (issue #150): a cheap tracked light tank, the mini Bison. It does not fell pines.
  lynx:    { class: 'vehicle', armour: 'medium', weapon: 'auto', gun: 'cannon', buyAt: 'tankWorks', needLevel: 1, code: 7, engine: 'heavy', shot: 'light' },
  artillery: { class: 'vehicle', armour: 'light', weapon: 'he', gun: 'rockets', buyAt: 'workshop', needLevel: 2, code: 5, engine: 'heavy', shot: 'rocket', manual: true, deploys: true, max: 1 }, // owner, 9 December 2026: one per side
  // The Heron (issue #179; wiki Spec-2026-12-17-heron-and-rhino-design): a tracked self-propelled howitzer from the Tank Works. `indirect` as the Beetle:
  // one heavy shell on a low arc at what its side sees, 30 to 95 m (RULES.howitzer), also while driving (RULES moveFire: half as often). At most two a side.
  howitzer: { class: 'vehicle', armour: 'medium', weapon: 'he', gun: 'howitzer', buyAt: 'tankWorks', needLevel: 1, code: 11, engine: 'heavy', shot: 'howitzer', indirect: true, max: 2 },
  // The Rhino (issue #180): a heavy breaker from the Tank Works at level 2 (#258: every heavy unit; the Tank Works' level 2 comes with #249). Its `demo`
  // gun does RULES.damageTable.demo: much to buildings, little to light units; `noAir`: it cannot hit a flying unit (air.js canHitAir). It fells pines
  // as the Bison and pushes every wreck aside (RULES push). At most two a side.
  breaker: { class: 'vehicle', armour: 'heavy', weapon: 'demo', gun: 'cannon', buyAt: 'tankWorks', needLevel: 2, code: 10, engine: 'heavy', shot: 'breaker', fells: true, noAir: true, max: 2 },
  // The Mantis (issue #246; src/sim/airdefence.js): an air defence truck with a trailer. No gun for the ground (gun null, range 0: it takes no attack
  // order and fires at nothing on the ground); deployed (`deploys`, deploy.js) it shoots down the rockets and shells that would land in its circle
  // (`antiAir`). A heavy unit (250K), so the Workshop at level 2; at most two a side.
  airdefence: { class: 'vehicle', armour: 'light', weapon: null, gun: null, buyAt: 'workshop', needLevel: 2, code: 9, engine: 'heavy', shot: 'rocket', deploys: true, antiAir: true, max: 2 },
  // The Viper (issue #262; src/sim/atgm.js): a small car with guided missiles that hunts heavy armour from an ambush. `ambush`: it sets up when it
  // stands still (the launcher rises), fires only set up, is hidden while set up (RULES hiddenStealth) and picks only heavy and medium armour by itself.
  // Not `deploys`: it has no deploy order; atgm.js sets it up and folds it.
  atgm: { class: 'vehicle', armour: 'light', weapon: 'missile', gun: 'missile', buyAt: 'workshop', needLevel: 1, code: 12, engine: 'light', shot: 'missile', ambush: true },
  // The Kestrel (issue #263; src/sim/uav.js): a drone truck. No gun for the ground (gun null, range 0); `drones`: it opens its rack when it stands
  // and sends small drones that watch a place or dive on a target (weapon 'drone', the damage table's row for the dive). At most two a side.
  uav: { class: 'vehicle', armour: 'light', weapon: 'drone', gun: null, buyAt: 'workshop', needLevel: 2, code: 13, engine: 'light', shot: null, drones: true, max: 2 },
  // The Bat (issue #264; src/sim/jammer.js): an unarmed truck that sets off a blackout. No gun (range 0: no attack order); [Blackout] at a place within
  // RULES.jammer.reach: it charges, then every building in the circle has no power for a while, a Mantis there stops, missiles and drones there fall.
  // Workshop level 2, at most two a side. Track code 14 (12 is the Viper's, 13 kept for the Kestrel #263).
  jammer: { class: 'vehicle', armour: 'light', weapon: null, gun: null, buyAt: 'workshop', needLevel: 2, code: 14, engine: 'heavy', shot: null, jammer: true, max: 2 },
  // The Dragonfly, trial version (issue #265; src/sim/air.js): an attack helicopter, `air` (it flies: air.js steps it, not drive.js), `trial` (only a
  // match made with createMatch {trial: true}, the ?sandbox page, sells it; it is left out of UNIT_KINDS, so the buy tiles, help, admin and the
  // models never list it). Bought at its own Airbase (air.js orderBuyAir, not orderBuy), at most two a side. A stand-in model (render/air_view.js).
  dragonfly: { class: 'vehicle', armour: 'light', weapon: 'he', gun: 'rockets', buyAt: 'airbase', needLevel: 1, code: 8, engine: 'light', shot: 'rocket', air: true, trial: true, max: 2, model: false },
};
// The shot sound of the structure kinds that fire (story 05): the gun turret the heavy shot a little higher (`rate`), the rocket turret its own `shot_rocket`.
export const STRUCTURE_SHOTS = { gunTurret: { shot: 'heavy', rate: 1.1 }, rocketTurret: { shot: 'rocket', rate: 1 } };
/** The shot sound of a unit or structure kind ('light', 'heavy', 'mg'), undefined when it has none. */
// The weapon type of the structure kinds that fire (issue #164): the gun turret "Badger" AP, the rocket turret "Hornet" and the HQ's launcher HE.
export const STRUCTURE_WEAPON = { gunTurret: 'ap', rocketTurret: 'he', hq: 'he' };
export const ARMOURS = ['light', 'medium', 'heavy', 'building']; // the columns of RULES.damageTable
export const WEAPONS = ['mg', 'auto', 'ap', 'he', 'demo',
  'missile', // the Viper's guided missile (issue #262)
  'drone', // the Kestrel's diving drone (issue #263)
]; // its rows
/** The weapon type of a unit or structure kind (null: none, the salvage tank and the Workshop). */
export const weaponOf = (kind) => KINDS[kind]?.weapon ?? STRUCTURE_WEAPON[kind] ?? null;
/** The armour class of a unit kind; every other kind (the HQ 'hq', the Workshop, the turrets) is a building. */
export const armourOf = (kind) => KINDS[kind]?.armour ?? 'building';
export const shotOf = (kind) => KINDS[kind]?.shot ?? STRUCTURE_SHOTS[kind]?.shot;
/**
 * The highest level each building can reach in a match today (structures.js orderUpgrade upgrades only the Workshop, to 3). The Tank Works'
 * upgrade is #249: it raises tankWorks to 2, and with that the Rhino comes back in the buy panel and the loadout (comingSoon).
 */
export const LEVEL_REACHABLE = Object.freeze({ hq: 1, workshop: 3, tankWorks: 1, airbase: 1 });
/** True for a kind whose building cannot reach its needLevel yet (the Rhino until #249): not offered, shown as coming soon. */
export const comingSoon = (kind, kinds = KINDS) => !!kinds[kind] && (kinds[kind].needLevel ?? 1) > (LEVEL_REACHABLE[kinds[kind].buyAt] ?? 1);
/** "Coming soon: needs Tank Works level 2" (`nameOf` the buildings' names, ui/names.js structureName). */
export const comingSoonLine = (kind, nameOf, kinds = KINDS) => `Coming soon: needs ${nameOf(kinds[kind].buyAt)} level ${kinds[kind].needLevel}`;
export const UNIT_KINDS = Object.keys(KINDS).filter((k) => !KINDS[k].trial); // the buy-button order and the admin group order; a trial kind (the Dragonfly, #265) is left out
/** The kinds on trial in the sandbox only (issue #265): not in UNIT_KINDS. */
export const TRIAL_KINDS = Object.keys(KINDS).filter((k) => KINDS[k].trial);
export const isKind = (kind) => typeof kind === 'string' && Object.hasOwn(KINDS, kind);
export const isVehicle = (kind) => KINDS[kind]?.class === 'vehicle';
export const isInfantry = (kind) => KINDS[kind]?.class === 'infantry';
/** True for the Scorpion (story 01): it fires by its own rules (artillery.js: auto-fire, issue #231), not combat.js's. */
export const isManual = (kind) => KINDS[kind]?.manual === true;
/** True for a kind that unfolds before it works and folds before it drives (deploy.js): the Scorpion, the Mantis. */
export const deploys = (kind) => KINDS[kind]?.deploys === true;
/** True for the Mantis (issue #246): it shoots rockets and shells out of the air (airdefence.js), nothing on the ground. */
export const isAntiAir = (kind) => KINDS[kind]?.antiAir === true;
/** True for the Viper (issue #262): it sets up before it fires and hides while set up (atgm.js). */
/** True for the Bat (issue #264): it sets off blackouts (jammer.js). */
export const isJammer = (kind) => KINDS[kind]?.jammer === true;
export const isAmbush = (kind) => KINDS[kind]?.ambush === true;
/** True for a kind that fires in a high arc and has a minimum range (the Beetle, issue #139). */
export const isIndirect = (kind) => KINDS[kind]?.indirect === true;
/** True for the Kestrel (issue #263): it carries drones (uav.js). */
export const hasDrones = (kind) => KINDS[kind]?.drones === true;
// level (issue #271): where a unit stands in the player's loadout, 'light' | 'medium' | 'heavy' (LEVELS; wiki Spec-2026-12-17-unit-field-advice).
// It follows the price in the battle (light up to 80K, medium up to 200K, heavy from 250K) and is not the armour class: the Scorpion has light
// armour and is heavy here. The Mule has none: it always comes along and is never in a loadout (src/sim/loadout.js). A new kind gets a row
// in LEVEL_OF (tests/loadout.test.js checks every kind but the Mule has one). Set on the rows below the table, as KINDS[kind].level.
export const LEVELS = ['light', 'medium', 'heavy'];
const LEVEL_OF = { buggy: 'light', mortar: 'light', lynx: 'medium', light: 'medium', heavy: 'heavy', artillery: 'heavy', howitzer: 'medium', breaker: 'heavy', airdefence: 'heavy', // the Mantis (#246): 250K
  atgm: 'medium', // the Viper (#262): 120K
  uav: 'medium', // the Kestrel (#263): 200K
  jammer: 'medium', // the Bat (#264): 150K
};
for (const [kind, level] of Object.entries(LEVEL_OF)) if (KINDS[kind]) KINDS[kind].level = level;
/** The loadout level of a unit kind ('light' | 'medium' | 'heavy'), null for the Mule and every other kind. */
export const levelOf = (kind) => KINDS[kind]?.level ?? null;
