// The one table of unit kinds (pure data, no DOM). Adding a kind: add a row here, then make tests/kinds.test.js green.
// class: 'vehicle' (crushes infantry, triggers mines) | 'infantry' (story 02)
// gun:   'cannon' | 'mg' | 'rockets' | 'mortar' (the Beetle) | 'howitzer' (the Heron) | 'laser' (the Gecko) | null
// buyAt: the kind of building that queues and builds it (a key of doors.js DOORS_OF): 'extWheeled' wheels, 'extTracked' tracks (the HQ extensions,
//        issue #295; no building levels: every kind is for sale once its extension stands). The Dragonfly's is its 'airbase' (trial).
// code:  track stamp code (1..31, drive.js stampFlags), never reused (3 was the Mule's, removed in #294)
// engine / shot: which engine loop pair / shot sound the kind uses
// manual: true = the Scorpion: no gun in combat.js's sense; deployed it fires by itself (artillery.js, issue #231)
// deploys: true = it stands still and unfolds before it works, and folds before it drives (deploy.js): the Scorpion and the Mantis
// antiAir: true = the Mantis (issue #246, airdefence.js): no gun for the ground; deployed it shoots rockets and shells out of the air
// max: at most this many per side, alive or queued (match.js orderBuy refuses 'max'); none: only RULES.unitCap
// fells: true = it knocks over fellable pines on its route (issue #33, src/sim/trees.js); the Bison and the Rhino. Missed shells: trees.js shellFells (gun 'cannon' or 'mortar', #175)
// indirect: true = it fires in a high arc at a target it sees, not at one nearer than RULES minRange (the Beetle, issue #139; the Heron, #179)
// holds: true = it never drives after an enemy by itself, only on an order; from its place it fires by itself (the Heron, #365; combat.js)
// tubes: true = the Fox (#429): both players see how many rockets are in its launcher (rules.js tubesOf)
// digs: true = the Armadillo (#431): it digs in where it stands and fires only from its hole (dig.js); at most RULES.picket.max a side
// roof: the Bear (#433): a second, small gun on its turret's roof that aims and fires by itself (roof_gun.js), its numbers in RULES[roof]; its weapon is in MOUNT_WEAPON
// heavyFirst: true = without an order its large gun takes the enemy with the thickest armour in reach, not the nearest (the Bear, #433)
// needs: the kind of building its side must have standing, besides the one that builds it (match.js orderBuy refuses 'needs'; the Bear a Plant, #433)
// noAir: true = its gun cannot hit a flying unit (air.js canHitAir; the Rhino, #180)
// model: false = no art yet (tests/kinds.test.js skips the model files)
// armour: 'light' | 'medium' | 'heavy' (buildings count as 'building'); weapon: 'mg' | 'auto' (autocannon) | 'ap' (armour-piercing cannon) |
//        'he' (explosive) | 'demo' (the Rhino's demolition gun, #180) | 'missile' (the Viper, #262) | 'drone' (the Kestrel, #263) |
//        'bomb' (the Condor, #375) | 'howitzer' (the Heron's shell, #345) | 'laser' (the Gecko, #349) | 'rocket' (the Fox, #429) | 'picket' (the Armadillo's short gun, #431) | 'turret' (the Badger's gun, #345, STRUCTURE_WEAPON) | null. A hit or splash takes damage x RULES.damageTable[weapon][armour] (issue #164, part of #159).
export const KINDS = {
  light:   { class: 'vehicle', armour: 'medium', weapon: 'ap', gun: 'cannon', buyAt: 'extWheeled', code: 1, engine: 'light', shot: 'light' },
  heavy:   { class: 'vehicle', armour: 'heavy', weapon: 'ap', gun: 'cannon', buyAt: 'extTracked', code: 2, engine: 'heavy', shot: 'heavy', fells: true },
  buggy:   { class: 'vehicle', armour: 'light', weapon: 'mg', gun: 'mg', buyAt: 'extWheeled', code: 4, engine: 'light', shot: 'mg' },
  // The Scorpion (story 01, src/sim/artillery.js): rocket artillery. `manual`: combat.js's aiming skips it and it takes no attack
  // order (hasGun is false for it); deployed, it fires by itself (autoAim, issue #231).
  // The Beetle (issue #139): a mortar truck. `indirect`: it lobs shells over cover at a target it sees, never inside RULES.mortar.minRange (src/sim/combat.js).
  mortar:  { class: 'vehicle', armour: 'light', weapon: 'he', gun: 'mortar', buyAt: 'extWheeled', code: 6, engine: 'light', shot: 'mortar', indirect: true },
  // The Lynx (issue #150): a cheap tracked light tank, the mini Bison. It does not fell pines.
  lynx:    { class: 'vehicle', armour: 'medium', weapon: 'auto', gun: 'cannon', buyAt: 'extTracked', code: 7, engine: 'heavy', shot: 'light' },
  artillery: { class: 'vehicle', armour: 'light', weapon: 'he', gun: 'rockets', buyAt: 'extWheeled', code: 5, engine: 'heavy', shot: 'rocket', manual: true, deploys: true, max: 1 }, // owner, 9 December 2026: one per side
  // The Heron (issue #179; wiki Spec-2026-12-17-heron-and-rhino-design): a tracked self-propelled howitzer from the tracked extension. `indirect` as the Beetle:
  // one heavy shell on a low arc at what its side sees, 30 to 95 m (RULES.howitzer), also while driving (RULES moveFire: half as often). At most two a side.
  howitzer: { class: 'vehicle', armour: 'medium', weapon: 'howitzer', gun: 'howitzer', buyAt: 'extTracked', code: 11, engine: 'heavy', shot: 'howitzer', indirect: true, holds: true, max: 2 },
  // The Rhino (issue #180): a heavy breaker from the tracked extension, for sale at once (issue #295: no level 2). Its `demo`
  // gun does RULES.damageTable.demo: much to buildings, little to light units; `noAir`: it cannot hit a flying unit (air.js canHitAir). It fells pines
  // as the Bison and pushes every wreck aside (RULES push). At most two a side.
  breaker: { class: 'vehicle', armour: 'heavy', weapon: 'demo', gun: 'cannon', buyAt: 'extTracked', code: 10, engine: 'heavy', shot: 'breaker', fells: true, noAir: true, max: 2 },
  // The Mantis (issue #246; src/sim/airdefence.js): an air defence truck with a trailer. No gun for the ground (gun null, range 0: it takes no attack
  // order and fires at nothing on the ground); deployed (`deploys`, deploy.js) it shoots down the rockets and shells that would land in its circle
  // (`antiAir`). A medium unit (150K since #379), from the wheeled extension; at most two a side.
  airdefence: { class: 'vehicle', armour: 'light', weapon: null, gun: null, buyAt: 'extWheeled', code: 9, engine: 'heavy', shot: 'rocket', deploys: true, antiAir: true, max: 2 },
  // The Viper (issue #262; src/sim/atgm.js): a small tracked carrier (#326) with guided missiles that hunts heavy armour from an ambush. `ambush`: it sets up when it
  // stands still (the launcher rises), fires only set up, is hidden while set up (RULES hiddenStealth) and picks only heavy and medium armour by itself.
  // Not `deploys`: it has no deploy order; atgm.js sets it up and folds it.
  atgm: { class: 'vehicle', armour: 'light', weapon: 'missile', gun: 'missile', buyAt: 'extTracked', code: 12, engine: 'light', shot: 'missile', ambush: true, arcRamp: true },
  // The Kestrel (issue #263; src/sim/uav.js): a drone truck. No gun for the ground (gun null, range 0); `drones`: it opens its rack when it stands
  // and sends small drones that watch a place or dive on a target (weapon 'drone', the damage table's row for the dive). At most two a side.
  uav: { class: 'vehicle', armour: 'light', weapon: 'drone', gun: null, buyAt: 'extWheeled', code: 13, engine: 'light', shot: null, drones: true, max: 2 },
  // The Gecko (issue #349; src/sim/laser.js; wiki Spec-2026-12-22-gecko-design): a small tracked laser vehicle, the cheap unit of the tracked extension.
  // `beam`: no shells; combat.js aims it as any gun, its beam grows stronger while it stays on one target and the vehicle overheats (laser.js).
  // `noAir`: it cannot hit a flying unit (the Kestrel's drones it can: laser.js droneInReach). Code 14 is the Bat's (#264); from 16 on a code uses the stamp's fifth bit (drive.js stampFlags).
  laser: { class: 'vehicle', armour: 'medium', weapon: 'laser', gun: 'laser', buyAt: 'extTracked', code: 15, engine: 'light', shot: null, beam: true, noAir: true },
  // The Condor (issue #375; src/sim/bomber.js; wiki Spec-2026-12-22-condor-design): a truck with one large winged drone on a launch rail. No gun; `bomber`: the
  // rail comes up when it stands, the drone flies once to a place and explodes (weapon 'bomb'), a new one is bought with the strike button and loads wherever the truck is. At most two a side.
  bomber: { class: 'vehicle', armour: 'light', weapon: 'bomb', gun: null, buyAt: 'extWheeled', code: 16, engine: 'heavy', shot: null, bomber: true, max: 2 },
  // The Owl (issue #390; src/sim/radar.js; wiki Spec-2026-12-22-radar-design): a light radar vehicle. No gun; `radar`: its mast comes up when it stands, then its beam
  // turns and gives its side contacts, places without a name, of enemy ground units it does not see. At most one a side.
  radar: { class: 'vehicle', armour: 'light', weapon: null, gun: null, buyAt: 'extWheeled', code: 17, engine: 'light', shot: null, radar: true, max: 1 },
  // The Fox (issue #429; wiki Spec-2026-12-23-fox-design): a low, closed four-wheeled raider. Six straight rockets in one burst (RULES salvo), then a long reload in which
  // it can only drive. The rockets fly no arc, so a Mantis lets them pass. Code 14 is the Bat's (#264), 17 the Owl's (#390).
  raider: { class: 'vehicle', armour: 'light', weapon: 'rocket', gun: 'rockets', buyAt: 'extWheeled', code: 18, engine: 'light', shot: 'rocket', tubes: true },
  // The Armadillo (issue #431; src/sim/dig.js; wiki Spec-2026-12-23-armadillo-design): a low tracked wedge that digs itself in where it stands and holds that place.
  // It fires only from its hole, where what flies straight does half and what falls from above does all of its damage. Slow, and helpless while it drives.
  picket: { class: 'vehicle', armour: 'medium', weapon: 'picket', gun: 'cannon', buyAt: 'extTracked', code: 19, engine: 'light', shot: 'light', digs: true, holds: true },
  // The Bear (issue #433; src/sim/roof_gun.js; wiki Spec-2026-12-23-bear-design): the largest tank. Its large gun takes the thickest armour in reach, a small gun on
  // the turret's roof fires at light units by itself, also while it drives. Slow, dear, one a side (RULES.superheavy.max), and only with a Plant standing (`needs`).
  superheavy: { class: 'vehicle', armour: 'heavy', weapon: 'ap', gun: 'cannon', buyAt: 'extTracked', needs: 'plant', code: 21, engine: 'heavy', shot: 'heavy', fells: true, noAir: true, roof: 'roofGun', heavyFirst: true },
  // The Dragonfly, trial version (issue #265; src/sim/air.js): an attack helicopter, `air` (it flies: air.js steps it, not drive.js), `trial` (only a
  // match made with createMatch {trial: true}, the ?sandbox page, sells it; it is left out of UNIT_KINDS, so the buy tiles, help, admin and the
  // models never list it). Bought at its own Airbase (air.js orderBuyAir, not orderBuy), at most two a side. A stand-in model (render/air_view.js).
  dragonfly: { class: 'vehicle', armour: 'light', weapon: 'he', gun: 'rockets', buyAt: 'airbase', code: 8, engine: 'light', shot: 'rocket', air: true, trial: true, max: 2, model: false },
};
// The shot sound of the structure kinds that fire (story 05): the gun turret the heavy shot a little higher (`rate`), the rocket turret its own `shot_rocket`.
export const STRUCTURE_SHOTS = { gunTurret: { shot: 'heavy', rate: 1.1 }, rocketTurret: { shot: 'rocket', rate: 1 } };
/** The shot sound of a unit or structure kind ('light', 'heavy', 'mg'), undefined when it has none. */
// The weapon type of the structure kinds that fire (issue #164): the gun turret "Badger" AP, the rocket turret "Hornet" and the HQ's launcher HE.
export const STRUCTURE_WEAPON = { gunTurret: 'turret', rocketTurret: 'he', hq: 'he' }; // #345: the Badger its own row ('turret'), AP but for light armour
/** The weapon type of a gun that rides on a unit and is none itself (the Bear's roof gun, #433). */
export const MOUNT_WEAPON = { roofGun: 'auto' };
export const ARMOURS = ['light', 'medium', 'heavy', 'building']; // the columns of RULES.damageTable
export const WEAPONS = ['mg', 'auto', 'ap', 'he', 'demo',
  'missile', // the Viper's guided missile (issue #262)
  'drone', // the Kestrel's diving drone (issue #263)
  'howitzer', // the Heron's shell (issue #345): HE, but weaker against light and heavy armour
  'turret', // the Badger's gun (issue #345): AP, but stronger against light armour
  'laser', // the Gecko's beam (issue #349)
  'bomb', // the Condor's drone (issue #375)
  'rocket', // the Fox's rockets (issue #429)
  'picket', // the Armadillo's short gun (issue #431)
]; // its rows
/** The weapon type of a unit or structure kind (null: none, e.g. an extension). */
export const weaponOf = (kind) => KINDS[kind]?.weapon ?? STRUCTURE_WEAPON[kind] ?? MOUNT_WEAPON[kind] ?? null;
/** The armour class of a unit kind; every other kind (the HQ 'hq', the extensions, the turrets) is a building. */
export const armourOf = (kind) => KINDS[kind]?.armour ?? 'building';
export const shotOf = (kind) => KINDS[kind]?.shot ?? STRUCTURE_SHOTS[kind]?.shot;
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
export const isAmbush = (kind) => KINDS[kind]?.ambush === true;
/** Issue #341: the missile's arc share grows from 0 at minRange to `arc` at range (the Viper), instead of the same share at every distance. */
export const hasArcRamp = (kind) => KINDS[kind]?.arcRamp === true;
/** True for the Gecko (issue #349): a beam in place of shells (laser.js). */
export const isBeam = (kind) => KINDS[kind]?.beam === true;
/** True for a kind that fires in a high arc and has a minimum range (the Beetle, issue #139). */
export const isIndirect = (kind) => KINDS[kind]?.indirect === true;
/** True for the Heron (issue #365): it stays where the player put it, an idle one never drives after an enemy (combat.js). */
export const holdsPlace = (kind) => KINDS[kind]?.holds === true;
/** True for the Condor (issue #375): it carries one large drone (bomber.js). */
export const isBomber = (kind) => KINDS[kind]?.bomber === true;
/** True for the Owl (issue #390): its radar finds what its side does not see (radar.js). */
export const isRadar = (kind) => KINDS[kind]?.radar === true;
/** True for the Fox (issue #429): a launcher whose rockets both players can count (rules.js tubesOf). */
export const hasTubes = (kind) => KINDS[kind]?.tubes === true;
/** True for the Armadillo (issue #431): it digs in where it stands and fires only from its hole (dig.js). */
export const digs = (kind) => KINDS[kind]?.digs === true;
/** The key in RULES of a unit kind's second gun (the Bear's 'roofGun', #433), undefined for one without. */
export const roofOf = (kind) => KINDS[kind]?.roof;
/** The kind of building a side needs besides the one that builds `kind` (the Bear: 'plant', #433), null for none. */
export const needsOf = (kind) => KINDS[kind]?.needs ?? null;
/** True for the Kestrel (issue #263): it carries drones (uav.js). */
export const hasDrones = (kind) => KINDS[kind]?.drones === true;
// level (issue #271): where a unit stands in the player's loadout, 'light' | 'medium' | 'heavy' (LEVELS; wiki Spec-2026-12-17-unit-field-advice).
// It follows the price in the battle (light up to 80K, medium up to 200K, heavy from 220K, the Bison since #170) and is not the armour class: the Scorpion has light
// armour and is heavy here. A new kind gets a row
// in LEVEL_OF (tests/loadout.test.js checks every kind has one). Set on the rows below the table, as KINDS[kind].level.
export const LEVELS = ['light', 'medium', 'heavy'];
const LEVEL_OF = { buggy: 'light', mortar: 'light', lynx: 'medium', light: 'medium', heavy: 'heavy', artillery: 'heavy', howitzer: 'medium', breaker: 'heavy', airdefence: 'medium', // the Mantis (#246): 150K (#379)
  atgm: 'medium', // the Viper (#262): 120K
  uav: 'medium', // the Kestrel (#263): 200K
  laser: 'light', // the Gecko (#349): 60K
  bomber: 'medium', // the Condor (#375): 200K
  radar: 'medium', // the Owl (#390): 180K
  raider: 'light', // the Fox (#429): 70K
  picket: 'light', // the Armadillo (#431): 70K
  superheavy: 'heavy', // the Bear (#433): 400K
};
for (const [kind, level] of Object.entries(LEVEL_OF)) if (KINDS[kind]) KINDS[kind].level = level;
/** What a loadout may hold beside units (issue #437): the Vulture, a bomber on request (airstrike.js). No unit: no building, body or model on the ground, so it has no row in KINDS. */
export const STRIKES = { airstrike: { level: 'heavy', weapon: 'bomb', strike: true } };
/** Everything that may stand in a loadout: the unit kinds and the strikes. */
export const LOADOUT_TABLE = { ...KINDS, ...STRIKES };
export const isStrike = (kind) => typeof kind === 'string' && Object.hasOwn(STRIKES, kind);
/** What the hangar, the loadout and the unit page show: the unit kinds and the strikes. */
export const SHOWN_KINDS = [...UNIT_KINDS, ...Object.keys(STRIKES)];
export const isShown = (kind) => isKind(kind) || isStrike(kind);
/** The loadout level of a unit kind or a strike ('light' | 'medium' | 'heavy'), null for any other kind. */
export const levelOf = (kind) => LOADOUT_TABLE[kind]?.level ?? null;
