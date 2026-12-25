// The allowed range of every number of RULES, keyed by dotted path ('light.hp'): one source for the server's
// validateDiff, the client's applyDiff and the ?admin page (which shows the range under each field).
// {min, max, integer, exclusiveMin}: exclusiveMin makes min itself invalid (a divisor must stay > 0).
// tests/rules_publish.test.js checks that every RULES number has an entry. Pure data: no DOM.

import { ARMOURS, KINDS, UNIT_KINDS, WEAPONS } from './kinds.js';

export const MAX_VALUE = 1e6; // a published number may not exceed this (a typo, not a rule)
export const MAX_MONEY = 1e9; // the same for a money amount (issue #32: money is x1000, an extension costs 80K)

/**
 * Whether dotted `path` is a money amount (issue #32): income, incomeEnd, startMoney, a price (cost.<kind>), and a building's
 * or another rule's `cost` and `...Cost` (structure.plant.cost or mine.cost). Shares
 * and seconds (trees.fellCost) are not. Money amounts are whole numbers; a diff stored on the old scale is scaled by migrateDiff.
 */
export const isMoneyPath = (path) => path === 'income' || path === 'incomeEnd' || path === 'startMoney' || path === 'artillery.hqValue' || path === 'rank.hqValue' || path === 'bomber.droneCost' || path === 'uav.droneCost' || /^cost\.\w+$/.test(path)
  || /^structure\.\w+\.\w*(cost|Cost)$/.test(path) || /^\w+\.cost$/.test(path);

const POS = { min: 0, exclusiveMin: true }; // > 0: speeds, sizes, times and hit points that something divides by
const NONNEG = { min: 0 };
const SHARE = { min: 0, max: 1 };
const SIZE = { min: 0, max: 10, exclusiveMin: true }; // a factor on the hit chance against a unit: above 0, so a unit can always be hit
const COUNT = { min: 1, integer: true };
const STEALTH = { min: 0, max: 3 }; // a factor on the enemy's vision radius (issue #167): 0 never seen (only when revealed), above 1 seen from further

const GUN_TANK = { hp: POS, speedFactor: POS, range: POS, damage: NONNEG, reload: { min: 0.1 }, shellSpeed: POS, bodyRadius: POS, turretRate: POS, muzzleForward: NONNEG, muzzleHeight: NONNEG, crater: NONNEG, uphillK: NONNEG, waterFactor: POS, accel: POS, turnRate: POS, damageSlow: SHARE, damageReload: { min: 0, max: 5 }, splash: NONNEG, splashShare: SHARE, splashFriendly: SHARE, accuracy: SHARE, accuracyFalloff: SHARE, moveFire: SHARE, size: SIZE, salvo: COUNT, salvoGap: NONNEG, revealTime: NONNEG, stealth: STEALTH };
const MORTAR_FIELDS = new Set(['minRange', 'arc', 'splash', 'splashShare', 'buildingShare']);
const NO_GUN = { min: 0, max: 0 }; // a unit without a gun (the Mantis, the Kestrel): its gun numbers stay exactly 0

export const LIMITS = {
  ...Object.fromEntries(['light', 'buggy', 'mortar', 'artillery', 'airdefence', 'uav', 'bomber', 'radar', 'raider'].map((k) => [`${k}.turnRadius`, { min: 1, max: 20 }])), // the wheeled kinds (#350)
  ...Object.fromEntries(UNIT_KINDS.filter((k) => KINDS[k].gun).flatMap((k) => Object.entries(GUN_TANK).map(([f, l]) => [`${k}.${f}`, l]))),
  ...Object.fromEntries(Object.entries({ minRange: NONNEG, arc: { min: 0, max: 1 }, spreadBase: NONNEG, spreadPerM: NONNEG, splash: NONNEG, splashShare: SHARE, buildingShare: SHARE, deployTime: NONNEG, foldTime: NONNEG, hqValue: NONNEG }).flatMap(([f, l]) => [`artillery.${f}`, ...(MORTAR_FIELDS.has(f) ? [`mortar.${f}`, `howitzer.${f}`] : [])].map((key) => [key, l]))), // the Beetle shares the indirect-fire limits of the fields it has
  damageSlow: SHARE, damageReload: { min: 0, max: 5 }, 'damageSmoke.wisp': SHARE, 'damageSmoke.thick': SHARE,
  reloadJitter: SHARE, uphillMin: SHARE, heightBonusPerMetre: NONNEG, heightBonusMax: NONNEG, chaseLeash: NONNEG, treeCover: SHARE, splashFriendly: SHARE, movingDodge: SHARE, dodgeSpeed: POS,
  matchTime: POS, 'finalPhase.seconds': NONNEG, 'finalPhase.money': { min: 1, max: 10 }, 'finalPhase.hq': { min: 1, max: 10 }, // issue #356: 0 seconds, no final phase
  'duelStart.light': { min: 0, integer: true }, 'duelStart.heavy': { min: 0, integer: true },
  'soot.factor': NONNEG, 'soot.hq': NONNEG, 'soot.structure': NONNEG,
  'wreckage.sinkTime': NONNEG, 'wreckage.pieces': { min: 3, max: 5, integer: true },
  'build.enemyStart': NONNEG, 'build.minGap': NONNEG, 'build.startShare': SHARE, 'build.maxTilt': NONNEG, 'build.fellMax': { min: 0, integer: true }, 'build.fellMargin': NONNEG,
  'trees.denseCount': { min: 0, integer: true }, 'trees.denseRadius': NONNEG, 'trees.fellCost': NONNEG, 'trees.fallTime': { min: 0.1, max: 10 }, 'trees.chainLength': NONNEG,
  'trees.chainMax': { min: 0, max: 10, integer: true }, 'trees.shellFell': NONNEG, 'trees.cannonShells': { min: 0, max: 1, integer: true }, 'trees.mortarShells': { min: 0, max: 1, integer: true },
  'structure.hq.hp': POS, 'structure.hq.ruinHeight': NONNEG,
  'structure.extWheeled.cost': POS, 'structure.extWheeled.buildTime': { min: 0.5 }, 'structure.extWheeled.ruinHeight': NONNEG, 'vision.extWheeled': NONNEG,
  'structure.extTracked.cost': POS, 'structure.extTracked.buildTime': { min: 0.5 }, 'structure.extTracked.ruinHeight': NONNEG, 'vision.extTracked': NONNEG,
  'build.hqRadius': { min: 10 }, 'build.hallRadius': { min: 13, max: 60 }, // issue #295, #400: the place of an extension against the HQ's wall (12.04 m) always fits, and looking for a free one stays quick
  'structure.plant.hp': POS, 'structure.plant.cost': POS, 'structure.plant.buildTime': { min: 0.5 }, 'structure.plant.ruinHeight': NONNEG, 'vision.plant': NONNEG,
  'power.hq': { min: 0, integer: true }, 'power.plant': { min: 0, integer: true }, 'power.use': { min: 0, integer: true }, // issue #234 (a sum per side since #294)
  ...Object.fromEntries(['gunTurret', 'rocketTurret'].flatMap((k) => Object.entries({ hp: POS, cost: POS, buildTime: { min: 0.5 }, range: POS, damage: NONNEG, reload: { min: 0.1 }, shellSpeed: POS, turretRate: POS, muzzleHeight: NONNEG, crater: NONNEG, ruinHeight: NONNEG }).map(([f, l]) => [`structure.${k}.${f}`, l]))),
  'structure.gunTurret.splash': NONNEG, 'structure.gunTurret.splashShare': SHARE, 'hq.defence.splash': NONNEG, 'hq.defence.splashShare': SHARE,
  ...Object.fromEntries(WEAPONS.flatMap((w) => ARMOURS.map((a) => [`damageTable.${w}.${a}`, { min: 0, max: 10 }]))), // issue #164
  'structure.rocketTurret.minRange': NONNEG, 'structure.rocketTurret.arc': { min: 0, max: 1 }, 'structure.rocketTurret.splash': NONNEG, 'structure.rocketTurret.splashShare': SHARE,
  turretCap: { min: 0, integer: true }, 'vision.gunTurret': NONNEG, 'vision.rocketTurret': NONNEG,
  'vision.light': NONNEG, 'vision.heavy': NONNEG, 'vision.buggy': NONNEG, 'vision.mortar': NONNEG, 'vision.lynx': NONNEG, 'vision.artillery': NONNEG, 'vision.howitzer': NONNEG, 'vision.breaker': NONNEG, 'vision.hq': NONNEG,
  'hq.defence.range': POS, 'hq.defence.minRange': NONNEG, 'hq.defence.damage': NONNEG, 'hq.defence.reload': { min: 0.1 }, 'hq.defence.muzzleHeight': NONNEG, 'hq.defence.shellSpeed': POS, 'hq.defence.crater': NONNEG, 'hq.defence.arc': { min: 0, max: 1 },
  income: NONNEG, incomeEnd: NONNEG, startMoney: NONNEG, 'cost.light': POS, 'cost.heavy': POS, 'cost.buggy': POS, 'cost.mortar': POS, 'cost.lynx': POS, 'cost.artillery': POS, 'cost.howitzer': POS, 'cost.breaker': POS, // money: whole numbers (below)
  unitCap: COUNT, 'buildTime.light': { min: 0.5 }, 'buildTime.heavy': { min: 0.5 }, 'buildTime.buggy': { min: 0.5 }, 'buildTime.mortar': { min: 0.5 }, 'buildTime.lynx': { min: 0.5 }, 'buildTime.artillery': { min: 0.5 }, 'buildTime.howitzer': { min: 0.5 }, 'buildTime.breaker': { min: 0.5 }, buildQueueMax: COUNT,
  doorTime: POS, exitSpeed: POS, abandonTime: POS,
  'rank.at.1': POS, 'rank.at.2': POS, 'rank.at.3': POS, 'rank.hqValue': NONNEG, 'rank.hit': { min: 0.5, max: 2 }, 'rank.reload': { min: 0.25, max: 2 }, // issue #169
  // The Dragonfly trial (issue #265, air.js): its gun numbers as a tank's, plus the flying ones.
  ...Object.fromEntries(Object.entries(GUN_TANK).map(([f, l]) => [`dragonfly.${f}`, l])), 'dragonfly.muzzleHeight': NONNEG,
  'dragonfly.flySpeed': POS, 'dragonfly.flyHeight': POS, 'dragonfly.climbRate': POS, 'dragonfly.fuel': POS, 'dragonfly.shotFuel': NONNEG, 'dragonfly.refuelTime': POS,
  'dragonfly.reserve': NONNEG, 'dragonfly.hoverShare': { min: 0.1, max: 1 }, 'dragonfly.separation': NONNEG,
  'cost.dragonfly': POS, 'buildTime.dragonfly': { min: 0.5 }, 'vision.dragonfly': NONNEG,
  'structure.airbase.hp': POS, 'structure.airbase.cost': POS, 'structure.airbase.buildTime': { min: 0.5 }, 'vision.airbase': NONNEG,
  // The Mantis (issue #246, airdefence.js): no gun; it deploys and shoots shells and rockets out of the air.
  ...Object.fromEntries(Object.entries({ hp: POS, speedFactor: POS, range: NO_GUN, damage: NO_GUN, reload: NO_GUN, shellSpeed: NO_GUN, bodyRadius: POS, turretRate: POS, muzzleForward: { min: -10, max: 10 }, muzzleHeight: NONNEG, crater: NO_GUN,
    uphillK: NONNEG, waterFactor: POS, accel: POS, turnRate: POS, damageSlow: SHARE, damageReload: { min: 0, max: 5 }, size: SIZE, stealth: STEALTH,
    revealTime: NONNEG, deployTime: NONNEG, foldTime: NONNEG, radius: POS, rockets: { min: 0, max: 20, integer: true }, rearm: POS, hitChance: SHARE, aaSpeed: POS, launchGap: NONNEG, retryTime: NONNEG }).map(([f, l]) => [`airdefence.${f}`, l])),
  'cost.airdefence': POS, 'buildTime.airdefence': { min: 0.5 }, 'vision.airdefence': NONNEG,
  // The Kestrel (issue #263, uav.js): no gun; its rack and its drones.
  ...Object.fromEntries(Object.entries({ hp: POS, speedFactor: POS, range: NO_GUN, damage: NO_GUN, reload: NO_GUN, shellSpeed: NO_GUN, bodyRadius: POS, turretRate: POS, muzzleForward: NO_GUN, muzzleHeight: NO_GUN, crater: NO_GUN,
    uphillK: NONNEG, waterFactor: POS, accel: POS, turnRate: POS, damageSlow: SHARE, damageReload: { min: 0, max: 5 }, splash: NO_GUN, splashShare: NO_GUN, splashFriendly: NO_GUN, size: SIZE, stealth: STEALTH,
    revealTime: NONNEG, openTime: NONNEG, foldTime: NONNEG, drones: { min: 1, max: 8, integer: true }, startDrones: { min: 0, max: 8, integer: true }, droneCost: NONNEG, loadTime: NONNEG, inAir: { min: 1, max: 4, integer: true },
    launchHeight: NONNEG, flyHeight: { min: 2, max: 60 }, droneSight: NONNEG, watchRange: POS, watchSpeed: POS, hoverTime: NONNEG, strikeRange: POS, strikeSpeed: POS, diveTime: { min: 0.1, max: 10 },
    diveReach: NONNEG, loiterTime: NONNEG, hitSlack: NONNEG, strikeDamage: NONNEG, droneCrater: NONNEG,
    climbTime: NONNEG, diveLead: NONNEG }).map(([f, l]) => [`uav.${f}`, l])),
  'cost.uav': POS, 'buildTime.uav': { min: 0.5 }, 'vision.uav': NONNEG, 'buggy.droneReach': NONNEG, 'buggy.droneChance': SHARE, 'buggy.droneReload': { min: 0.1 },
  // The Vulture (issue #437, airstrike.js): a flight on request.
  ...Object.fromEntries(Object.entries({ fill: POS, takenShare: NONNEG, leadTime: { min: 1, max: 60 }, straightTime: { min: 0, max: 60 }, speed: { min: 1, max: 30 }, height: POS, bombs: { min: 1, max: 20, integer: true }, gap: POS, bombFall: { min: 0, max: 1 },
    damage: NONNEG, blastRadius: POS, splashFriendly: SHARE, hqDamage: NONNEG, crater: NONNEG, treeRadius: NONNEG, hits: { min: 1, max: 20, integer: true }, fallTime: NONNEG }).map(([f, l]) => [`airstrike.${f}`, l])),
  // The Condor (issue #375, bomber.js): no gun; its rail and its one large drone.
  ...Object.fromEntries(Object.entries({ hp: POS, speedFactor: POS, range: NO_GUN, damage: NO_GUN, reload: NO_GUN, shellSpeed: NO_GUN, bodyRadius: POS, turretRate: POS, muzzleForward: NO_GUN, muzzleHeight: NO_GUN, crater: NO_GUN,
    uphillK: NONNEG, waterFactor: POS, accel: POS, turnRate: POS, damageSlow: SHARE, damageReload: { min: 0, max: 5 }, splash: NO_GUN, splashShare: NO_GUN, splashFriendly: SHARE, size: SIZE, stealth: STEALTH, revealTime: NONNEG,
    openTime: NONNEG, foldTime: NONNEG, droneCost: NONNEG, loadTime: NONNEG, reachMin: NONNEG, reachMax: POS, routeMax: POS, flySpeed: POS, flyHeight: { min: 2, max: 60 }, launchHeight: NONNEG, diveRun: POS,
    hits: { min: 1, max: 20, integer: true }, mantisHits: { min: 1, max: 20, integer: true }, fallTime: NONNEG, bombDamage: NONNEG, blastRadius: POS, hqDamage: NONNEG, bombCrater: NONNEG, treeRadius: NONNEG, hideRun: NONNEG, warnTime: NONNEG }).map(([f, l]) => [`bomber.${f}`, l])),
  'cost.bomber': POS, 'buildTime.bomber': { min: 0.5 }, 'vision.bomber': NONNEG,
  // The Owl (issue #390, radar.js): no gun; its mast and its beam.
  ...Object.fromEntries(Object.entries({ hp: POS, speedFactor: POS, range: NO_GUN, damage: NO_GUN, reload: NO_GUN, shellSpeed: NO_GUN, bodyRadius: POS, turretRate: POS, muzzleForward: NO_GUN, muzzleHeight: NO_GUN, crater: NO_GUN,
    uphillK: NONNEG, waterFactor: POS, accel: POS, turnRate: POS, damageSlow: SHARE, damageReload: { min: 0, max: 5 }, splash: NO_GUN, splashShare: NO_GUN, splashFriendly: NO_GUN, size: SIZE, stealth: STEALTH, revealTime: NONNEG,
    radius: POS, turn: { min: 0.5, max: 30 }, openTime: NONNEG, foldTime: NONNEG, contactReach: POS, helpers: { min: 0, max: 15, integer: true } }).map(([f, l]) => [`radar.${f}`, l])),
  'cost.radar': POS, 'buildTime.radar': { min: 0.5 }, 'vision.radar': NONNEG, 'atgm.radarRange': POS, 'atgm.contactArc': { min: 0, max: 1 }, 'atgm.contactWait': NONNEG,
  // The Viper (issue #262, atgm.js): its gun numbers as a tank's, plus the missile's arc and the set-up.
  'atgm.arc': { min: 0, max: 1 }, 'atgm.minRange': NONNEG, 'atgm.dodge': SHARE, 'atgm.muzzlePivot': { min: -10, max: 10 }, 'atgm.setupTime': NONNEG, 'atgm.foldTime': NONNEG, 'atgm.hiddenStealth': STEALTH, 'cost.atgm': POS, 'buildTime.atgm': { min: 0.5 }, 'vision.atgm': NONNEG,
  // The Fox (issue #429): its gun numbers as a tank's, plus the point its launcher turns about.
  'raider.minRange': NONNEG, 'raider.liftTime': NONNEG, 'raider.muzzlePivot': { min: -10, max: 10 }, 'cost.raider': POS, 'buildTime.raider': { min: 0.5 }, 'vision.raider': NONNEG,
  // The Armadillo (issue #431, dig.js): its gun numbers as a tank's, plus its hole and how many a side may have.
  // The Bear (issue #433, roof_gun.js): how many a side may have, where its turret turns, and its roof gun.
  'superheavy.max': COUNT, 'superheavy.muzzlePivot': { min: -10, max: 10 }, 'cost.superheavy': POS, 'buildTime.superheavy': { min: 0.5 }, 'vision.superheavy': NONNEG,
  ...Object.fromEntries(['range', 'damage', 'reload', 'salvo', 'salvoGap', 'turretRate', 'accuracy', 'accuracyFalloff', 'moveFire', 'shellSpeed', 'crater', 'muzzleForward', 'muzzleHeight', 'revealTime'].map((f) => [`roofGun.${f}`, GUN_TANK[f]])),
  'roofGun.mountForward': { min: -10, max: 10 }, 'roofGun.mountSide': { min: -10, max: 10 },
  'picket.digTime': NONNEG, 'picket.outTime': NONNEG, 'picket.dugShare': SHARE, 'picket.max': COUNT, 'picket.muzzlePivot': { min: -10, max: 10 }, 'cost.picket': POS, 'buildTime.picket': { min: 0.5 }, 'vision.picket': NONNEG,
  // The Gecko (issue #349, laser.js): its beam and its heat.
  'laser.droneReach': NONNEG, 'laser.droneTime': NONNEG, 'laser.beamStart': NONNEG, 'laser.rampTime': NONNEG, 'laser.tick': { min: 0.05, max: 1 }, 'laser.heatTime': { min: 0.5 }, 'cost.laser': POS, 'buildTime.laser': { min: 0.5 }, 'vision.laser': NONNEG,
  'standIn.easyTo': { min: 0, max: 99, integer: true }, 'standIn.normalTo': { min: 0, max: 99, integer: true }, // issue #501
  ...Object.fromEntries(UNIT_KINDS.map((k) => [`botMix.${k}`, { min: 0, max: 20 }])), botTaste: { min: 1, max: 5 }, // issue #501
  ...Object.fromEntries(['easy', 'normal', 'hard'].flatMap((d) => Object.entries({ firstStrike: { min: 0, max: 600 }, think: { min: 0.2, max: 10 }, macro: { min: 0.5, max: 20 }, groupFirst: { min: 2, max: 15, integer: true },
    groupLast: { min: 2, max: 15, integer: true }, sloppy: SHARE, notice: SHARE, skip: { min: 0, max: 0.9 }, guard: { min: 0, max: 1, integer: true } }).map(([f, l]) => [`bot.${d}.${f}`, l]))), // issue #298
};

// Every money amount is a whole number (money stays an integer in the sim, issue #32).
for (const path of Object.keys(LIMITS)) if (isMoneyPath(path)) LIMITS[path] = { ...LIMITS[path], integer: true };

/** Why `v` is not allowed for the number at dotted `path`, or null when it is (a finite number within its limit). */
export function limitError(path, v) {
  const l = LIMITS[path];
  if (typeof v !== 'number' || !Number.isFinite(v)) return 'must be a finite number';
  if (!l) return 'cannot be changed';
  const cap = isMoneyPath(path) ? MAX_MONEY : MAX_VALUE;
  if (Math.abs(v) > cap) return `must be at most ${cap}`;
  if (l.integer && !Number.isInteger(v)) return 'must be a whole number';
  if (v < l.min || (l.exclusiveMin && v === l.min)) return `must be ${l.exclusiveMin ? 'more than' : 'at least'} ${l.min}`;
  if (l.max !== undefined && v > l.max) return `must be at most ${l.max}`;
  return null;
}

/** The allowed range as text for the admin page: 'more than 0', '0 to 1', 'whole number, at least 1', 'exactly 0'. */
export function describeLimit(path) {
  const l = LIMITS[path];
  if (!l) return '';
  const int = l.integer ? 'whole number, ' : '';
  if (l.max === l.min) return `exactly ${l.min}`;
  if (l.max !== undefined) return `${int}${l.exclusiveMin ? `more than ${l.min}, up to` : `${l.min} to`} ${l.max}`;
  return `${int}${l.exclusiveMin ? 'more than' : 'at least'} ${l.min}`;
}
