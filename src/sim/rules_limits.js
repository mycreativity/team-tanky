// The allowed range of every number of RULES, keyed by dotted path ('light.hp'): one source for the server's
// validateDiff, the client's applyDiff and the ?admin page (which shows the range under each field).
// {min, max, integer, exclusiveMin}: exclusiveMin makes min itself invalid (a divisor must stay > 0).
// tests/rules_publish.test.js checks that every RULES number has an entry. Pure data: no DOM.

import { ARMOURS, KINDS, UNIT_KINDS, WEAPONS } from './kinds.js';

export const MAX_VALUE = 1e6; // a published number may not exceed this (a typo, not a rule)
export const MAX_MONEY = 1e9; // the same for a money amount (issue #32: money is x1000, a Workshop costs 300K)

/**
 * Whether dotted `path` is a money amount (issue #32): income, incomeEnd, startMoney, a price (cost.<kind>), a scrap value, and a building's
 * or another rule's `cost` and `...Cost` (structure.workshop.upgradeCost, a later rackCost or mine.cost). Shares (repair.costShare)
 * and seconds (trees.fellCost) are not. Money amounts are whole numbers; a diff stored on the old scale is scaled by migrateDiff.
 */
export const isMoneyPath = (path) => path === 'income' || path === 'incomeEnd' || path === 'startMoney' || path === 'artillery.hqValue' || path === 'rank.hqValue' || /^(cost|scrap)\.\w+$/.test(path)
  || /^structure\.\w+\.\w*(cost|Cost)$/.test(path) || /^\w+\.cost$/.test(path);

const POS = { min: 0, exclusiveMin: true }; // > 0: speeds, sizes, times and hit points that something divides by
const NONNEG = { min: 0 };
const SHARE = { min: 0, max: 1 };
const SIZE = { min: 0, max: 10, exclusiveMin: true }; // a factor on the hit chance against a unit: above 0, so a unit can always be hit
const COUNT = { min: 1, integer: true };
const STEALTH = { min: 0, max: 3 }; // a factor on the enemy's vision radius (issue #167): 0 never seen (only when revealed), above 1 seen from further

const GUN_TANK = { hp: POS, speedFactor: POS, range: POS, damage: NONNEG, reload: { min: 0.1 }, shellSpeed: POS, bodyRadius: POS, turretRate: POS, muzzleForward: NONNEG, muzzleHeight: NONNEG, crater: NONNEG, uphillK: NONNEG, waterFactor: POS, accel: POS, turnRate: POS, damageSlow: SHARE, damageReload: { min: 0, max: 5 }, repairRate: POS, splash: NONNEG, splashShare: SHARE, splashFriendly: SHARE, accuracy: SHARE, accuracyFalloff: SHARE, moveFire: SHARE, size: SIZE, salvo: COUNT, salvoGap: NONNEG, revealTime: NONNEG, stealth: STEALTH, wreckOwn: SHARE, wreckEnemy: SHARE, push: NONNEG, weight: POS };
const MORTAR_FIELDS = new Set(['minRange', 'arc', 'splash', 'splashShare', 'buildingShare']);
const NO_GUN = { min: 0, max: 0 }; // the salvage tank has no gun: its gun numbers stay exactly 0

export const LIMITS = {
  ...Object.fromEntries(UNIT_KINDS.filter((k) => KINDS[k].gun).flatMap((k) => Object.entries(GUN_TANK).map(([f, l]) => [`${k}.${f}`, l]))),
  ...Object.fromEntries(Object.entries({ hp: POS, speedFactor: POS, range: NO_GUN, damage: NO_GUN, reload: NO_GUN, shellSpeed: NO_GUN, bodyRadius: POS, turretRate: POS, crater: NO_GUN, uphillK: NONNEG, waterFactor: POS, accel: POS, turnRate: POS, damageSlow: SHARE, damageReload: { min: 0, max: 5 }, repairRate: POS, size: SIZE, stealth: STEALTH, wreckOwn: SHARE, wreckEnemy: SHARE,
    towSpeedFactor: POS, ownShare: SHARE, enemyShare: SHARE, dangerRange: NONNEG, pickupSlack: NONNEG, skipTime: NONNEG, hookReach: NONNEG, pushSpeed: POS, pushSlow: { min: 0, max: 1, exclusiveMin: true }, liftTime: { min: 0.5 }, push: { min: 24, max: 24 }, weight: POS }).map(([f, l]) => [`salvage.${f}`, l])),
  ...Object.fromEntries(Object.entries({ minRange: NONNEG, rackVolley: COUNT, arc: { min: 0, max: 1 }, spreadBase: NONNEG, spreadPerM: NONNEG, splash: NONNEG, splashShare: SHARE, buildingShare: SHARE, deployTime: NONNEG, foldTime: NONNEG, hqValue: NONNEG }).flatMap(([f, l]) => [`artillery.${f}`, ...(MORTAR_FIELDS.has(f) ? [`mortar.${f}`, `howitzer.${f}`] : [])].map((key) => [key, l]))), // the Beetle shares the indirect-fire limits of the fields it has
  damageSlow: SHARE, damageReload: { min: 0, max: 5 }, 'damageSmoke.wisp': SHARE, 'damageSmoke.thick': SHARE,
  reloadJitter: SHARE, uphillMin: SHARE, heightBonusPerMetre: NONNEG, heightBonusMax: NONNEG, chaseLeash: NONNEG, treeCover: SHARE, splashFriendly: SHARE, movingDodge: SHARE, dodgeSpeed: POS,
  matchTime: POS, 'duelStart.salvage': { min: 0, integer: true }, 'duelStart.light': { min: 0, integer: true }, 'duelStart.heavy': { min: 0, integer: true },
  'soot.factor': NONNEG, 'soot.hq': NONNEG, 'soot.structure': NONNEG,
  'build.enemyStart': NONNEG, 'build.minGap': NONNEG, 'build.startShare': SHARE, 'build.maxTilt': NONNEG, 'build.fellMax': { min: 0, integer: true }, 'build.fellMargin': NONNEG,
  'build.queueMax': { min: 0, integer: true }, 'build.blockedFor': NONNEG,
  'trees.denseCount': { min: 0, integer: true }, 'trees.denseRadius': NONNEG, 'trees.fellCost': NONNEG, 'trees.fallTime': { min: 0.1, max: 10 }, 'trees.chainLength': NONNEG,
  'trees.chainMax': { min: 0, max: 10, integer: true }, 'trees.shellFell': NONNEG, 'trees.cannonShells': { min: 0, max: 1, integer: true }, 'trees.mortarShells': { min: 0, max: 1, integer: true },
  'structure.hq.hp': POS, 'structure.hq.firstCost': NONNEG, 'structure.hq.firstBuildTime': { min: 0.5 }, 'structure.hq.cost': NONNEG, 'structure.hq.buildTime': { min: 0.5 }, 'structure.hq.ruinHeight': NONNEG,
  'structure.workshop.hp': POS, 'structure.workshop.cost': POS, 'structure.workshop.buildTime': { min: 0.5 }, 'structure.workshop.ruinHeight': NONNEG,
  'structure.tankWorks.hp': POS, 'structure.tankWorks.cost': POS, 'structure.tankWorks.buildTime': { min: 0.5 }, 'structure.tankWorks.ruinHeight': NONNEG, 'vision.tankWorks': NONNEG,
  'structure.plant.hp': POS, 'structure.plant.cost': POS, 'structure.plant.buildTime': { min: 0.5 }, 'structure.plant.ruinHeight': NONNEG, 'vision.plant': NONNEG,
  'power.hq': { min: 0, integer: true }, 'power.plant': { min: 0, integer: true }, 'power.use': { min: 0, integer: true }, 'power.freeCable': NONNEG, 'power.cost': NONNEG, 'power.pieceHp': POS, 'power.mendTime': NONNEG, // issue #234
  'structure.workshop.upgradeCost': POS, 'structure.workshop.upgradeTime': { min: 0.5 }, 'structure.workshop.upgradeHp': NONNEG, 'structure.workshop.rackCost': POS, 'structure.workshop.rackTime': { min: 0.5 },
  ...Object.fromEntries(['gunTurret', 'rocketTurret'].flatMap((k) => Object.entries({ hp: POS, cost: POS, buildTime: { min: 0.5 }, range: POS, damage: NONNEG, reload: { min: 0.1 }, shellSpeed: POS, turretRate: POS, muzzleHeight: NONNEG, crater: NONNEG, ruinHeight: NONNEG }).map(([f, l]) => [`structure.${k}.${f}`, l]))),
  'structure.gunTurret.splash': NONNEG, 'structure.gunTurret.splashShare': SHARE, 'hq.defence.splash': NONNEG, 'hq.defence.splashShare': SHARE,
  ...Object.fromEntries(WEAPONS.flatMap((w) => ARMOURS.map((a) => [`damageTable.${w}.${a}`, { min: 0, max: 10 }]))), // issue #164
  'structure.rocketTurret.minRange': NONNEG, 'structure.rocketTurret.arc': { min: 0, max: 1 }, 'structure.rocketTurret.splash': NONNEG, 'structure.rocketTurret.splashShare': SHARE,
  turretCap: { min: 0, integer: true }, 'vision.gunTurret': NONNEG, 'vision.rocketTurret': NONNEG,
  'vision.light': NONNEG, 'vision.heavy': NONNEG, 'vision.salvage': NONNEG, 'vision.buggy': NONNEG, 'vision.mortar': NONNEG, 'vision.lynx': NONNEG, 'vision.artillery': NONNEG, 'vision.howitzer': NONNEG, 'vision.breaker': NONNEG, 'vision.hq': NONNEG, 'vision.workshop': NONNEG,
  'hq.defence.range': POS, 'hq.defence.minRange': NONNEG, 'hq.defence.damage': NONNEG, 'hq.defence.reload': { min: 0.1 }, 'hq.defence.muzzleHeight': NONNEG, 'hq.defence.shellSpeed': POS, 'hq.defence.crater': NONNEG, 'hq.defence.arc': { min: 0, max: 1 },
  'scrap.heap': NONNEG, 'scrap.car': NONNEG, 'scrap.bars': NONNEG, 'scrapRadius.heap': POS, 'scrapRadius.car': POS, 'scrapRadius.bars': POS, 'scrapWeight.heap': POS, 'scrapWeight.car': POS, 'scrapWeight.bars': POS,
  income: NONNEG, incomeEnd: NONNEG, startMoney: NONNEG, 'cost.light': POS, 'cost.heavy': POS, 'cost.salvage': POS, 'cost.buggy': POS, 'cost.mortar': POS, 'cost.lynx': POS, 'cost.artillery': POS, 'cost.howitzer': POS, 'cost.breaker': POS, // money: whole numbers (below)
  unitCap: COUNT, 'buildTime.light': { min: 0.5 }, 'buildTime.salvage': { min: 0.5 }, 'buildTime.heavy': { min: 0.5 }, 'buildTime.buggy': { min: 0.5 }, 'buildTime.mortar': { min: 0.5 }, 'buildTime.lynx': { min: 0.5 }, 'buildTime.artillery': { min: 0.5 }, 'buildTime.howitzer': { min: 0.5 }, 'buildTime.breaker': { min: 0.5 }, buildQueueMax: COUNT,
  'repair.rate': POS, 'repair.costShare': { min: 0, max: 0.95 },
  doorTime: POS, exitSpeed: POS, abandonTime: POS,
  'rank.at.1': POS, 'rank.at.2': POS, 'rank.at.3': POS, 'rank.hqValue': NONNEG, 'rank.hit': { min: 0.5, max: 2 }, 'rank.reload': { min: 0.25, max: 2 }, // issue #169
  // The Dragonfly trial (issue #265, air.js): its gun numbers as a tank's, plus the flying ones.
  ...Object.fromEntries(Object.entries(GUN_TANK).map(([f, l]) => [`dragonfly.${f}`, l])), 'dragonfly.muzzleHeight': NONNEG,
  'dragonfly.flySpeed': POS, 'dragonfly.flyHeight': POS, 'dragonfly.climbRate': POS, 'dragonfly.fuel': POS, 'dragonfly.shotFuel': NONNEG, 'dragonfly.refuelTime': POS,
  'dragonfly.rescueTime': POS, 'dragonfly.rescueReach': NONNEG, 'dragonfly.reserve': NONNEG, 'dragonfly.hoverShare': { min: 0.1, max: 1 }, 'dragonfly.separation': NONNEG,
  'cost.dragonfly': POS, 'buildTime.dragonfly': { min: 0.5 }, 'vision.dragonfly': NONNEG,
  'structure.airbase.hp': POS, 'structure.airbase.cost': POS, 'structure.airbase.buildTime': { min: 0.5 }, 'vision.airbase': NONNEG,
  // The Mantis (issue #246, airdefence.js): no gun; it deploys and shoots shells and rockets out of the air.
  ...Object.fromEntries(Object.entries({ hp: POS, speedFactor: POS, range: NO_GUN, damage: NO_GUN, reload: NO_GUN, shellSpeed: NO_GUN, bodyRadius: POS, turretRate: POS, muzzleForward: { min: -10, max: 10 }, muzzleHeight: NONNEG, crater: NO_GUN,
    uphillK: NONNEG, waterFactor: POS, accel: POS, turnRate: POS, damageSlow: SHARE, damageReload: { min: 0, max: 5 }, repairRate: POS, size: SIZE, stealth: STEALTH, wreckOwn: SHARE, wreckEnemy: SHARE,
    revealTime: NONNEG, deployTime: NONNEG, foldTime: NONNEG, radius: POS, rockets: { min: 0, max: 20, integer: true }, rearm: POS, hitChance: SHARE, aaSpeed: POS, launchGap: NONNEG, retryTime: NONNEG,
    push: NONNEG, weight: POS }).map(([f, l]) => [`airdefence.${f}`, l])),
  'cost.airdefence': POS, 'buildTime.airdefence': { min: 0.5 }, 'vision.airdefence': NONNEG,
  // The Kestrel (issue #263, uav.js): no gun; its rack and its drones.
  ...Object.fromEntries(Object.entries({ hp: POS, speedFactor: POS, range: NO_GUN, damage: NO_GUN, reload: NO_GUN, shellSpeed: NO_GUN, bodyRadius: POS, turretRate: POS, muzzleForward: NO_GUN, muzzleHeight: NO_GUN, crater: NO_GUN,
    uphillK: NONNEG, waterFactor: POS, accel: POS, turnRate: POS, damageSlow: SHARE, damageReload: { min: 0, max: 5 }, repairRate: POS, splash: NO_GUN, splashShare: NO_GUN, splashFriendly: NO_GUN, size: SIZE, stealth: STEALTH, wreckOwn: SHARE, wreckEnemy: SHARE,
    revealTime: NONNEG, openTime: NONNEG, foldTime: NONNEG, drones: { min: 1, max: 8, integer: true }, startDrones: { min: 0, max: 8, integer: true }, makeTime: POS, inAir: { min: 1, max: 4, integer: true },
    launchHeight: NONNEG, flyHeight: { min: 2, max: 60 }, droneSight: NONNEG, watchRange: POS, watchSpeed: POS, hoverTime: NONNEG, strikeRange: POS, strikeSpeed: POS, diveTime: { min: 0.1, max: 10 },
    diveReach: NONNEG, loiterTime: NONNEG, hitSlack: NONNEG, strikeDamage: NONNEG, droneCrater: NONNEG, push: NONNEG, weight: POS }).map(([f, l]) => [`uav.${f}`, l])),
  'cost.uav': POS, 'buildTime.uav': { min: 0.5 }, 'vision.uav': NONNEG, 'buggy.droneReach': NONNEG, 'buggy.droneChance': SHARE,
  // The Bat (issue #264, jammer.js): no gun; it charges and sets off a blackout.
  ...Object.fromEntries(Object.entries({ hp: POS, speedFactor: POS, range: NO_GUN, damage: NO_GUN, reload: NO_GUN, shellSpeed: NO_GUN, bodyRadius: POS, turretRate: POS, muzzleForward: { min: -10, max: 10 }, muzzleHeight: NONNEG, crater: NO_GUN,
    uphillK: NONNEG, waterFactor: POS, accel: POS, turnRate: POS, damageSlow: SHARE, damageReload: { min: 0, max: 5 }, repairRate: POS, size: SIZE, stealth: STEALTH, wreckOwn: SHARE, wreckEnemy: SHARE,
    revealTime: NONNEG, reach: POS, radius: POS, chargeTime: { min: 0.5, max: 30 }, raiseTime: NONNEG, foldTime: NONNEG, blackoutTime: { min: 0.5, max: 120 }, recharge: { min: 1, max: 600 }, brokenRecharge: { min: 0, max: 600 }, hintRadius: NONNEG,
    push: NONNEG, weight: POS }).map(([f, l]) => [`jammer.${f}`, l])),
  'cost.jammer': POS, 'buildTime.jammer': { min: 0.5 }, 'vision.jammer': NONNEG,
  // The repair bay (issue #242, repair.js).
  'structure.repairBay.hp': POS, 'structure.repairBay.cost': POS, 'structure.repairBay.buildTime': { min: 0.5 }, 'structure.repairBay.upgradeCost': NONNEG, 'structure.repairBay.upgradeTime': { min: 0.5 },
  'structure.repairBay.dragTime': NONNEG, 'structure.repairBay.ruinHeight': NONNEG, 'vision.repairBay': NONNEG,
  // The Viper (issue #262, atgm.js): its gun numbers as a tank's, plus the missile's arc and the set-up.
  'atgm.arc': { min: 0, max: 1 }, 'atgm.setupTime': NONNEG, 'atgm.foldTime': NONNEG, 'atgm.hiddenStealth': STEALTH, 'cost.atgm': POS, 'buildTime.atgm': { min: 0.5 }, 'vision.atgm': NONNEG,
  'bot.easy': { min: 0.05, max: 10 }, 'bot.normal': { min: 0.05, max: 10 }, 'bot.hard': { min: 0.05, max: 10 },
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
