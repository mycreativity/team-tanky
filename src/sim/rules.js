// The starting values of the match rules, together in one place so a playtest can tune them
// (wiki Spec-2026-12-03-gameplay-demo-design). They are starting points, not
// promises. Pure data: no DOM, no Three.js.
//
// Per tank kind:
//   hp          health at the start
//   speedFactor times the ground speed of the navigation grid
//   range       metres, on level ground (see the height bonus)
//   damage      per hit
//   reload      seconds between shots (times 1 +- RULES.reloadJitter, a seeded draw per shot)
//   shellSpeed  m/s, shells fly visibly
//   bodyRadius  metres, the tank as a circle for other tanks and wrecks: half the hull length,
//               so hulls do not overlap nose to tail (the navigation grid keeps its own
//               TANK_RADIUS for obstacles)
//   turretRate  rad/s the turret turns relative to the ground (builder's value: the light
//               turret is quicker)
//   muzzleForward, muzzleHeight  metres from the hull centre along the turret and above the
//               ground to where a shell leaves: the muzzle of the tank models
//               (tools/blender/kit/tanks.py, task 16) with the turret facing forward, checked by
//               tests/tanks_kit.test.js (the turret pivot offset is left out)
//   crater      metres, the radius of the crater a miss of this gun leaves on land (the bowl's
//               edge; the thrown earth reaches about half as far again): the heavy gun's shell
//               digs a clearly bigger hole than the light one's. Picture only: a crater never
//               changes the navigation grid. The view varies each crater a little around it.
//   waterFactor times the water speed cap (standing water 2 m/s): 1 = as the ground allows, the buggy 2.2
//   uphillK     uphill slows a tank: its speed is multiplied by max(uphillMin, 1 - uphillK * grade),
//               grade the rise per metre along its heading over its hull's length (drive.js);
//               flat ground and downhill: 1. The heavy feels it 1.25 times as much (2 = 1.6 x 1.25).
//   accel       m/s^2, how fast it speeds up and brakes (drive.js stepDrive; the braking distance is speed^2 / (2 accel)). Every kind 4.
//   turnRate    rad/s the hull turns towards its next point (drive.js stepDrive; the turret turns with it). Every kind 1.6.
//   damageSlow, damageReload, repairRate  this kind's own values of the global RULES.damageSlow, RULES.damageReload and
//               RULES.repair.rate (below); a kind without the field uses the global value (damageSlowOf, damageReloadOf, repairRateOf).
//               Every kind starts with the same values (0.2, 0.25, 8: issue #242 raised the repair from 5 to 8, one bay instead of two doors), so editing the global number changes nothing while
//               the kinds carry their own: change the kind's field (issue #163, part of #159).
//   splash, splashShare  metres round where a shell lands, hit or miss, and the share of its damage at the centre (falling to 0 at the
//               edge; combat.js blast). Every gun kind has them (issue #164); 0 turns splash off: the Hare's MG, and today the cannons.
//   splashFriendly  share of that splash own units take: this kind's own value of the global RULES.splashFriendly (splashFriendlyOf).
//               Every kind starts at today's 0. With it above 0 the Scorpion's auto-fire weighs its own units near a point (artillery.js).
//   accuracy, accuracyFalloff, moveFire, size  (issue #165, part of #159; combat.js hitChance, header) the hit chance of this kind's gun at the muzzle (0.95)
//               and how much of it is lost at the end of its range (0.5): clamp(accuracy - accuracyFalloff x d / range, 0.1, accuracy); moveFire the
//               share of that chance kept at the shooter's top speed (1: driving costs nothing; accuracy x (1 - (1 - moveFire) x min(1, speed / topSpeed)),
//               speed the shooter's own current speed, topSpeed its open-ground speed, topSpeedOf); size a factor on the hit chance against this kind (1: as today;
//               below 1 a harder target, above 1 an easier one; the salvage tank has no gun, so only `size`). Every kind starts with today's 0.95, 0.5, 1, 1.
//   salvo, salvoGap  (issue #166, part of #159; combat.js fireShell) shots per burst (1: one shot per reload, as today) and the seconds between the shots of
//               a burst (0.25; rounded up to whole sim steps, one shot per step at most). After the last shot of the burst the full `reload` runs (with the damage
//               effect and the jitter). Each shot rolls its own hit and fires its own 'shot' event; a burst ends early when its target dies, leaves range or sight
//               (not when a nearer enemy appears), and then the full reload starts at once. The Scorpion's volley is its salvo (2, 0.4 s apart; artillery.js), with rackVolley instead once the Workshop has the Rocket rack.
//   Every hit and every splash takes damage x damageTable[weapon][armour] (below; kinds.js armour and weapon, issue #164).
//   stealth     (issue #167, part of #159; vision.js seesTank) a factor on the vision radius at which an enemy sees this kind: an enemy viewer sees it
//               within its own vision radius x this (1: as today; 0.8: only within 80 %, a scout can come closer than it is seen; above 1: seen from further).
//               Buildings and the HQ have none. Every kind starts at 1. The same rule holds for the server's snapshots, events, the fog memory and the bot.
//   wreckOwn, wreckEnemy  (issue #168, part of #159; salvage.js wreckValue) the share of this kind's price (RULES.cost) paid for delivering its wreck:
//               wreckOwn when the wreck is the deliverer's own, wreckEnemy when it is the enemy's. Every kind starts at 0.35 and 0.25, today's
//               RULES.salvage.ownShare and enemyShare (the global values, still the default for a kind without its own). Neutral scrap pays its fixed RULES.scrap value.
//               The salvage auto mode ranks wrecks by this paid value per distance.
//   revealTime  (issue #167) seconds the enemy sees this kind wherever it stands after it fires (`revealUntil`, vision.js seesTank): each shot for a gun
//               (combat.js fireShell), each volley for the Scorpion (artillery.js). 0: firing shows nothing. Every direct-fire kind starts at 0, the Beetle
//               and the Scorpion at 6 (as before); the salvage tank has no gun and so no revealTime.
//   push, weight  (issue #257; src/sim/push.js) the kind's strength for pushing wrecks aside and what its own wreck weighs: the table PUSH_WEIGHT below.
//               Strength under the weight: the wreck stays and blocks. From 1 to 2 times it: pushed aside at about half the unit's speed. From 2 times: with
//               hardly any delay. A kind at 2 times the heaviest wreck there is (pushesAll) and the Mule route straight through wrecks; the others round them.

import { GROUND_SPEED } from '../world/level.js';
import { UNIT_KINDS } from './kinds.js';

// The light tank, "Jackal", named here so RULES.dodgeSpeed can be derived from its speed below.
const light = { hp: 110, speedFactor: 1.3, range: 30, damage: 10, reload: 1.0, shellSpeed: 100, bodyRadius: 2.9, turretRate: 1.8, muzzleForward: 3.0, muzzleHeight: 2.25, crater: 0.8, uphillK: 1.6, waterFactor: 1, splash: 0, splashShare: 0, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, repairRate: 8, accuracy: 0.95, accuracyFalloff: 0.5, moveFire: 1, size: 1, salvo: 1, salvoGap: 0.25, revealTime: 0, stealth: 1, wreckOwn: 0.35, wreckEnemy: 0.25 };

export const RULES = {
  light,
  heavy: { hp: 200, speedFactor: 0.8, range: 55, damage: 50, reload: 2.6, shellSpeed: 100, bodyRadius: 3.6, turretRate: 1, muzzleForward: 4.8, muzzleHeight: 1.8, crater: 1.9, uphillK: 2, waterFactor: 1, splash: 0, splashShare: 0, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, repairRate: 8, accuracy: 0.95, accuracyFalloff: 0.5, moveFire: 1, size: 1, salvo: 1, salvoGap: 0.25, revealTime: 0, stealth: 1, wreckOwn: 0.35, wreckEnemy: 0.25 },
  // The recon buggy, "Hare" (story 04): cheap, very fast, fragile. waterFactor: times the water speed cap (1 = as the ground allows; the buggy's min(dry ground, cap x factor) in navgrid.js cellSpeed).
  // droneReach, droneChance (issue #263): its machine gun shoots by itself at an enemy drone within droneReach metres (over the ground) when it is
  // ready to fire; each burst downs the drone with droneChance (one match.rng draw) and costs it a reload.
  buggy: { droneReach: 25, droneChance: 0.2, hp: 50, speedFactor: 1.7, range: 25, damage: 4, reload: 0.6, shellSpeed: 140, bodyRadius: 1.9, turretRate: 3.0, muzzleForward: 0.4, muzzleHeight: 2.1, crater: 0.25, uphillK: 0.9, waterFactor: 2.2, splash: 0, splashShare: 0, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, repairRate: 8, accuracy: 0.95, accuracyFalloff: 0.5, moveFire: 1, size: 1, salvo: 1, salvoGap: 0.25, revealTime: 0, stealth: 1, wreckOwn: 0.35, wreckEnemy: 0.25 },
  // The mortar truck, "Beetle" (issue #139): indirect fire (arc, minRange), splash. Measured on tank_mortar (tools/blender/kit/tanks.py): the
  // turntable stands on the unit's centre, so muzzleForward and muzzleHeight are the tube's mouth at any turret heading; bodyRadius covers the bumper.
  mortar: { hp: 70, speedFactor: 1.0, range: 60, minRange: 12, damage: 12, reload: 3.0, splash: 3, splashShare: 0.5, shellSpeed: 35, arc: 0.6, buildingShare: 1.0, revealTime: 6, bodyRadius: 2.9, turretRate: 1.5, muzzleForward: 0.73, muzzleHeight: 3.33, crater: 0.9, uphillK: 1.8, waterFactor: 1, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, repairRate: 8, accuracy: 0.95, accuracyFalloff: 0.5, moveFire: 1, size: 1, salvo: 1, salvoGap: 0.25, stealth: 1, wreckOwn: 0.35, wreckEnemy: 0.25 },
  // The Lynx (issue #150): a cheap tracked light tank, the mini Bison. Measured on tank_lynx (tools/blender/kit/tanks.py): the turret ring
  // stands on the unit's centre, so muzzleForward and muzzleHeight are the barrel's tip at any turret heading; bodyRadius reaches the nose plate.
  lynx: { hp: 90, speedFactor: 1.15, range: 48, damage: 20, reload: 1.8, shellSpeed: 100, bodyRadius: 2.8, turretRate: 1.5, muzzleForward: 3.68, muzzleHeight: 1.64, crater: 1.0, uphillK: 1.4, waterFactor: 1, splash: 0, splashShare: 0, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, repairRate: 8, accuracy: 0.95, accuracyFalloff: 0.5, moveFire: 1, size: 1, salvo: 1, salvoGap: 0.25, revealTime: 0, stealth: 1, wreckOwn: 0.35, wreckEnemy: 0.25 },
  // The Scorpion (story 01; src/sim/artillery.js; issue #231): rocket artillery that supports the front from behind it. Deployed, it fires by itself
  // at the seen enemy units and buildings from `minRange` out to `range` 150 m (the HQs on the valley stand 277 m apart), only where its side sees
  // right now (no fog memory). Its rockets are slow (`shellSpeed` 55 on a 0.35 arc: about 3.5 s in the air at 150 m) and land where the target was at launch, so it
  // values a target by where it can be when they land: a fast driver is worth nothing, a standing group is worth all of it (units at their price,
  // buildings at their cost times `buildingShare`, the HQ at `hqValue` times that). At most KINDS.artillery.max (1) per side, alive or in a build queue.
  // Before it can fire it stands still and unfolds: legs out, then the pod up, `deployTime` s; a move folds it back first (`foldTime` s).
  // A volley is `salvo` rockets (`rackVolley` once the side's Workshop has the Rocket rack, level 3),
  // `salvoGap` s apart, then `reload` s. Each rocket lands within spreadBase + spreadPerM x distance metres of the aim point (seeded) and
  // blasts `splash` m round it (combat.js blast: `damage` x splashShare at the centre, falling to 0 at the edge; buildings take
  // buildingShare of it). The enemy sees it for `revealTime` s after each volley starts (vision.js seesTank).
  artillery: { hp: 90, speedFactor: 0.9, range: 150, minRange: 40, damage: 60, rackVolley: 3, reload: 20, shellSpeed: 55, arc: 0.35, spreadBase: 2, spreadPerM: 0.02, splash: 5, splashShare: 1, buildingShare: 0.5, deployTime: 4, foldTime: 3, revealTime: 6, hqValue: 400000, bodyRadius: 3.6, turretRate: 1.2, muzzleForward: 0.98, muzzleHeight: 3.7, crater: 1.2, uphillK: 2.2, waterFactor: 1, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, repairRate: 8, accuracy: 0.95, accuracyFalloff: 0.5, moveFire: 1, size: 1, salvo: 2, salvoGap: 0.4, stealth: 1, wreckOwn: 0.35, wreckEnemy: 0.25 },
  // The Heron (issue #179; wiki Spec-2026-12-17-heron-and-rhino-design): a tracked howitzer, the Beetle's big brother (kinds.js `indirect`). One heavy
  // shell every `reload` s on a low arc (`arc` 0.25: about 24 m high at 95 m, `shellSpeed` 60 along it) at what its side sees from `minRange` to `range`,
  // `splash` m round where it lands (`splashShare` of the damage at the centre). It fires while driving at `moveFire` of its hit chance (at top speed);
  // a shell at a building never misses. Each shot shows it to the enemy for `revealTime` s. Measured on tools/blender/kit/tracked_units.py UNITS.howitzer:
  // the muzzle with the turret ahead and the gun level, the body radius half the hull's length (the barrel reaches 6.8 m ahead when locked).
  howitzer: { hp: 160, speedFactor: 0.7, range: 95, minRange: 30, damage: 60, reload: 7, splash: 4, splashShare: 0.5, shellSpeed: 60, arc: 0.25, buildingShare: 1.0, revealTime: 6, bodyRadius: 4.0, turretRate: 0.6, muzzleForward: 6.8, muzzleHeight: 2.42, crater: 1.8, uphillK: 2, waterFactor: 1, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, repairRate: 8, accuracy: 0.95, accuracyFalloff: 0.5, moveFire: 0.5, size: 1, salvo: 1, salvoGap: 0.25, stealth: 1, wreckOwn: 0.35, wreckEnemy: 0.25 },
  // The Rhino (issue #180): a heavy breaker. A short, fat demolition gun (kinds.js weapon 'demo': damageTable.demo, x 2.5 on buildings), `splash` 2 m at
  // 0.3 of the damage; slow (0.6: 4.2 m/s on grass), 600 health, repaired at 12 hp a second. Measured on tracked_units.py UNITS.breaker: the muzzle with
  // the turret ahead; the body radius reaches the ram's edge (4.6 m ahead) and the rear (4.64 m), a little less so it still fits the Tank Works' lane.
  breaker: { hp: 600, speedFactor: 0.6, range: 20, damage: 60, reload: 3.5, shellSpeed: 60, bodyRadius: 4.4, turretRate: 0.8, muzzleForward: 3.0, muzzleHeight: 2.68, crater: 1.6, uphillK: 2.2, waterFactor: 1, splash: 2, splashShare: 0.3, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, repairRate: 12, accuracy: 0.95, accuracyFalloff: 0.5, moveFire: 1, size: 1, salvo: 1, salvoGap: 0.25, revealTime: 0, stealth: 1, wreckOwn: 0.35, wreckEnemy: 0.25 },
  // The Mantis (issue #246; src/sim/airdefence.js): air defence, a truck with a trailer. No gun for the ground (range, damage, reload 0, as the Mule).
  // Deployed (deployTime s, folding foldTime s, deploy.js) it guards the ground within `radius` metres: a rocket of the Scorpion, a Hornet turret
  // or the HQ's launcher, or a Beetle's shell, that would land inside that circle is shot at while it is still in the air over the circle. It
  // holds `rockets`, one comes back every `rearm` s while deployed; one rocket a target, `hitChance` to destroy it (one match.rng draw a launch),
  // a second only when the first missed and the shell still has `retryTime` s to fly; at most one launch every `launchGap` s. Its rockets fly at `shellSpeed` m/s from
  // `muzzleHeight` metres up. The enemy sees it for `revealTime` s after each launch (vision.js seesTank).
  airdefence: { hp: 100, speedFactor: 1.1, range: 0, damage: 0, reload: 0, shellSpeed: 0, bodyRadius: 3.6, turretRate: 2.0, muzzleForward: -3.4, muzzleHeight: 3.6, crater: 0, uphillK: 2, waterFactor: 1, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, repairRate: 8, size: 1, stealth: 1, wreckOwn: 0.35, wreckEnemy: 0.25, revealTime: 6,
    deployTime: 5, foldTime: 4, radius: 60, rockets: 4, rearm: 6, hitChance: 0.75, aaSpeed: 150, launchGap: 0.5, retryTime: 2 },
  // The Kestrel (issue #263; src/sim/uav.js; wiki Spec-2026-12-17-viper-and-kestrel-design): a drone truck, unarmed (range, damage, reload 0, as the Mule).
  // Standing, its rack opens by itself in `openTime` s; a route folds it first in `foldTime` s. It holds at most `drones` (it comes with `startDrones`)
  // and makes one more every `makeTime` s while it has room (drones in the air count); at most `inAir` of its drones fly at once. A drone leaves the
  // rack `launchHeight` m up and flies `flyHeight` m over the ground; while it flies it sees `droneSight` m round it for its side.
  // Watch: to a point at most `watchRange` m away at `watchSpeed` m/s, hovers there `hoverTime` s, flies back and lands in the rack again.
  // Strike: to the point over a seen target at most `strikeRange` m away at `strikeSpeed` m/s; there it dives in `diveTime` s on the target if it
  // stands within `diveReach` m, else it circles up to `loiterTime` s and flies back. The dive hits when the target is still within its body radius
  // plus `hitSlack` m of the point it dived at: `strikeDamage` x the damage table's `drone` row. A drone that dives is spent.
  uav: { hp: 90, speedFactor: 0.95, range: 0, damage: 0, reload: 0, shellSpeed: 0, bodyRadius: 3.7, turretRate: 1.2, muzzleForward: 0, muzzleHeight: 0, crater: 0, uphillK: 1.8, waterFactor: 1, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, repairRate: 8, splash: 0, splashShare: 0, splashFriendly: 0, size: 1, stealth: 1, wreckOwn: 0.35, wreckEnemy: 0.25, revealTime: 0,
    openTime: 2, foldTime: 1.5, drones: 4, startDrones: 2, makeTime: 25, inAir: 2, launchHeight: 3.2, flyHeight: 16, droneSight: 35,
    watchRange: 150, watchSpeed: 20, hoverTime: 25, strikeRange: 120, strikeSpeed: 18, diveTime: 1, diveReach: 20, loiterTime: 6, hitSlack: 1, strikeDamage: 40, droneCrater: 0.6 },
  // The Bat (issue #264; src/sim/jammer.js): a blackout truck, no gun (range, damage, reload 0, as the Mule). [Blackout] at a place within `reach`
  // m: it stands and charges for `chargeTime` s (its masts rise in the first `raiseTime` s, fold in `foldTime` s before it drives); then every
  // building within `radius` m of the place has no power for `blackoutTime` s, and the Bat recharges for `recharge` s. A hit while it charges
  // breaks the charge: `brokenRecharge` s. An unseen Bat shows the enemy only a shimmer within `hintRadius` m of where it stands.
  jammer: { hp: 100, speedFactor: 1.0, range: 0, damage: 0, reload: 0, shellSpeed: 0, bodyRadius: 3.7, turretRate: 1.0, muzzleForward: 0, muzzleHeight: 3.5, crater: 0, uphillK: 2, waterFactor: 1, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, repairRate: 8, size: 1, stealth: 1, wreckOwn: 0.35, wreckEnemy: 0.25, revealTime: 0,
    reach: 60, radius: 40, chargeTime: 4, raiseTime: 1.5, foldTime: 1.5, blackoutTime: 12, recharge: 60, brokenRecharge: 30, hintRadius: 15 },
  // The Dragonfly, trial version (issue #265; src/sim/air.js): an attack helicopter. Its gun numbers as a tank's (rockets from its belly: muzzleHeight 0,
  // the shell leaves at its flying height), plus: flySpeed m/s straight over everything, flyHeight metres over the ground, climbRate m/s up and down,
  // fuel seconds of flight in a full tank (hovering burns too), shotFuel seconds a rocket costs, refuelTime seconds to fill it from empty on its
  // powered pad, rescueTime seconds a Mule within rescueReach metres of its edge takes to fill it after an emergency landing, reserve seconds of
  // fuel it keeps when it turns home by itself, hoverShare of its range it stands off a target, separation metres two flying ones keep.
  // Full is about 60 s; the valley's two bases stand 277 m apart, so there and back from pad to pad (about 300 m each way, with the climb and the landing) takes about 40 s (tests/air.test.js).
  dragonfly: { hp: 140, speedFactor: 2, range: 40, damage: 20, reload: 2.5, shellSpeed: 70, bodyRadius: 3.5, turretRate: 3, muzzleForward: 1.5, muzzleHeight: 0, crater: 0.8, uphillK: 0, waterFactor: 1, splash: 2, splashShare: 0.5, splashFriendly: 0, accel: 6, turnRate: 1.8, damageSlow: 0, damageReload: 0, repairRate: 8, accuracy: 0.85, accuracyFalloff: 0.4, moveFire: 0.7, size: 1, salvo: 2, salvoGap: 0.3, revealTime: 0, stealth: 1, wreckOwn: 0, wreckEnemy: 0,
    flySpeed: 18, flyHeight: 14, climbRate: 7, fuel: 60, shotFuel: 0.25, refuelTime: 15, rescueTime: 12, rescueReach: 6, reserve: 3, hoverShare: 0.85, separation: 12 },
  // The Viper (issue #262; src/sim/atgm.js; wiki Spec-2026-12-17-viper-and-kestrel-design): a cheap car that kills heavy armour from an ambush with a
  // guided missile (`missile` row of the damage table). It fires only set up: it stands still and its launcher rises over `setupTime` s; a move
  // folds it first over `foldTime` s, and waits while its own missile is still in the air (the missile is wire-guided: if the Viper dies first, the
  // missile misses). Set up, an enemy sees it only within `hiddenStealth` of its vision (its kind's `stealth` while it drives), and for `revealTime` s
  // after each shot. By itself it fires only at heavy, then medium armour; light units and buildings only on an order. Its missile flies a low
  // `arc` (a Mantis can stop it). muzzleForward 0 and muzzleHeight 3.5: the tubes stand level over the car's middle when ready (atgm_pose.js).
  atgm: { hp: 60, speedFactor: 1.1, range: 70, damage: 100, reload: 10, shellSpeed: 45, arc: 0.03, setupTime: 5, foldTime: 1.5, hiddenStealth: 0.4, revealTime: 4, bodyRadius: 2.7, turretRate: 1.2, muzzleForward: 0, muzzleHeight: 3.5, crater: 1.0, uphillK: 1.4, waterFactor: 1, splash: 0, splashShare: 0, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, repairRate: 8, accuracy: 0.95, accuracyFalloff: 0.15, moveFire: 1, size: 1, salvo: 1, salvoGap: 0.25, stealth: 1, wreckOwn: 0.35, wreckEnemy: 0.25 },
  // The salvage tank (salvage step 1; src/sim/salvage.js): a gunless kind (range 0, no muzzle) that tows wrecks home.
  // The economy values live here too: towSpeedFactor times its speed while loaded, ownShare / enemyShare (now only the default for a kind without its own wreckOwn / wreckEnemy) of the wreck kind's
  // price paid for an own / enemy wreck, dangerRange metres from a wreck an enemy tank makes auto
  // mode skip, hookReach metres past the hull's rear edge where the crane's hook hangs over the load's front (the jib's reach in tools/blender/kit/tanks.py, turned backwards: ring 1.25 m behind the hull centre, hook 3.5 m from it), pickupSlack metres beyond touching at which a fetched wreck is picked up, skipTime seconds auto leaves a wreck it found no route to alone, pushSpeed m/s at which it shoves a wreck its body overlaps aside (wrecks never stop it), pushSlow its speed share while pushing, liftTime seconds the crane takes to lift a picked-up wreck and swing it behind the tank (the tank stands still; src/sim/salvage.js). A level with a base building is delivered through the base's salvage door (src/sim/doors.js); deliverRadius then only applies to a level without one.
  salvage: { hp: 110, speedFactor: 1.0, range: 0, damage: 0, reload: 0, shellSpeed: 0, bodyRadius: 3.1, turretRate: 1.2, crater: 0, uphillK: 1.8, waterFactor: 1, towSpeedFactor: 0.6, ownShare: 0.35, enemyShare: 0.25, dangerRange: 60, pickupSlack: 2, skipTime: 10, hookReach: 1.7, pushSpeed: 1.5, pushSlow: 0.5, liftTime: 3, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, repairRate: 8, size: 1, stealth: 1, wreckOwn: 0.35, wreckEnemy: 0.25 },
  // Neutral scrap (t38; levels/<name>/scrap.json, src/sim/match.js createMatch): wrecks with side null that lie on the island from the start.
  // `scrap` is the money a delivery pays whichever side tows it (a fixed value, not a share), `scrapRadius` metres the body radius of the kind (blocks the grid and sets the pick-up distance like a hull's bodyRadius).
  scrap: { heap: 30000, car: 20000, bars: 15000 },
  scrapRadius: { heap: 2.4, car: 2.2, bars: 1.7 },
  scrapWeight: { heap: 6, car: 2, bars: 3 }, // what it weighs to push aside, as a kind's `weight` (issue #257)
  // Damage slows a tank (t36): its speed is times 1 - damageSlow * (1 - hp / maxHp), its reload times
  // 1 + damageReload * (1 - hp / maxHp). The view smokes a tank below damageSmoke.wisp of its hp (light
  // grey wisps) and thickly below damageSmoke.thick (dark smoke); picture only. These two are the default: each kind's own damageSlow and
  // damageReload (see the header) win where the kind has them, and every kind has them (#163).
  damageSlow: 0.2,
  damageReload: 0.25,
  damageSmoke: { wisp: 0.5, thick: 0.25 },
  reloadJitter: 0.08, // each reload is reload x (1 +- up to this share), drawn from match.rng, so guns do not fire in unison
  uphillMin: 0.35, // the slowest an uphill grade makes a tank: 35 % of its speed (near MAX_SLOPE_TAN)
  heightBonusPerMetre: 0.01, // range bonus per metre the shooter stands above its target
  chaseLeash: 30, // metres an idle gun unit drives from its stand spot after a target it sees outside its range (then back)
  heightBonusMax: 0.3, // the range bonus at most
  splashFriendly: 0, // share of splash damage own units take (0: no friendly fire). The default: each kind's own splashFriendly wins (#164)
  // The damage table (issue #164, part of #159): a hit or a splash of weapon type w (kinds.js weapon, STRUCTURE_WEAPON) on armour class a
  // (kinds.js armour; every building 'building') does damage x damageTable[w][a]. 1 everywhere: no balance change yet (the values come in #170).
  damageTable: {
    mg: { light: 1, medium: 1, heavy: 1, building: 1 },
    auto: { light: 1, medium: 1, heavy: 1, building: 1 },
    ap: { light: 1, medium: 1, heavy: 1, building: 1 },
    he: { light: 1, medium: 1, heavy: 1, building: 1 },
    missile: { light: 0.4, medium: 0.5, heavy: 1, building: 0.3 }, // the Viper (issue #262): strong against heavy armour only; no other kind fires it
    demo: { light: 0.25, medium: 0.4, heavy: 1, building: 2.5 }, // the Rhino's gun (#180): a breaker of buildings, weak against light units
    drone: { light: 1, medium: 1, heavy: 0.4, building: 2 }, // the Kestrel's dive (issue #263): no other kind fires it
  },
  treeCover: 0.4, // hit chance is this much lower when the target stands among trees
  // A moving target is harder to hit (polish task 19): the hit chance is multiplied by
  // 1 - movingDodge * min(1, |speed| / dodgeSpeed), the target's own speed; the shooter's does not count.
  movingDodge: 0.35,
  // m/s, the light tank's top speed on open ground: grass (GROUND_SPEED.grass, 7 m/s) x its speedFactor (1.3) = 9.1 (issue #57: derived, was typed in).
  // Taken once at load: a later change to light.speedFactor (an admin or published diff) leaves it alone; it is a knob of its own there.
  dodgeSpeed: GROUND_SPEED.grass * light.speedFactor,
  matchTime: 900, // seconds in a duel (owner, 6 December 2026: 15 minutes)
  duelStart: { salvage: 1, light: 0, heavy: 0 }, // units per side at the start of a match, round its start point (owner, 16 December 2026: one Mule, it places the HQ)
  soot: { factor: 1.3, hq: 14, structure: 8 }, // soot mark of an explosion: factor x bodyRadius metres; the destroyed HQ's and a destroyed building's scorch radius in metres (permanent, picture only)
  // Placed buildings (story 09; src/sim/structures.js): the HQ and a Plant at least `enemyStart` metres from the enemy's start point, every building `minGap` metres
  // clear of other buildings and blocked ground, on ground at most `maxTilt` metres out of level (the view levels a pad), felling the at most `fellMax` pines within `fellMargin` metres of the footprint (a wood refuses), starting at `startShare` of their health and growing to full while they are built.
  // The Mule's jobs (issue #233; src/sim/jobs.js): at most `queueMax` after the one it does; a place still blocked `blockedFor` seconds after it arrived ends the job.
  // Per kind (stories 06, 05): structure.<kind>.{hp, cost, buildTime} and vision.<kind>.
  build: { enemyStart: 100, minGap: 2, startShare: 0.1, maxTilt: 3, fellMax: 4, fellMargin: 4, queueMax: 3, blockedFor: 5 },
  // Destructible trees (issue #33; src/sim/trees.js): a pine is fellable when fewer than `denseCount` other pines of the level stand within
  // `denseRadius` metres of it (a wood stays blocked for everyone). The Bison (kinds.js `fells`) routes through fellable pines at `fellCost`
  // extra seconds a tree (plus `fallTime`), so it only fells for a real shortcut; it pushes the tree over along its heading and waits
  // `fallTime` seconds until it is down. A falling pine knocks over at most `chainMax` more fellable pines in its fall line within
  // `chainLength` metres. A missed shell landing within `shellFell` metres of a fellable pine fells it when a unit's own gun fired
  // it: a cannon (Jackal, Bison, Lynx) while `cannonShells` is 1, the Beetle's mortar while `mortarShells` is 1 (owner, #175); never the
  // Buggy's machine gun, the Scorpion's rockets, the turrets or the HQ's launcher. A fallen pine gives no cover and blocks nothing: its cells reopen once it is down.
  trees: { denseCount: 4, denseRadius: 6, fellCost: 6, fallTime: 1.5, chainLength: 6, chainMax: 2, shellFell: 1.5, cannonShells: 1, mortarShells: 1 },
  // The HQ (issue #232): the first one a side places costs `firstCost` and rises in `firstBuildTime` seconds; a new one after a fall `cost` and
  // `buildTime`. Destroying it, the Workshop and the Tank Works of a side wins the duel (result.js). Its launcher: hq.defence below.
  // The Workshop (story 06; issue #233) builds and repairs the wheeled units, the Tank Works the tracked ones; neither needs the other. A paid Workshop upgrade (upgradeCost,
  // upgradeTime seconds, the Workshop keeps working) makes it level 2 (unlocks the Scorpion, story 01) and adds upgradeHp to its health.
  // A second upgrade at level 2, the Rocket rack (rackCost, rackTime seconds; story 01), makes it level 3: Scorpion volleys of artillery.rackVolley.
  // The turrets (story 05; src/sim/hq_defence.js stepDefences): gunTurret "Badger" (straight shots) and rocketTurret "Hornet" (rockets on an arc,
  // a minimum range, splash). They fire by themselves at the nearest enemy unit they see within `range` metres of the footprint (height bonus as for tanks), turn the head at
  // `turretRate` rad/s, `muzzleHeight` metres above the floor. `turretCap` of them per side in all (both kinds).
  // `ruinHeight` (issue #255): metres a kind's ruin stands high, for the line of sight; a kind without one keeps its full height (sightBoxes).
  // The Plant (issue #234) makes power; see `power` below.
  structure: {
    hq: { hp: 1500, firstCost: 0, firstBuildTime: 8, cost: 150000, buildTime: 20, ruinHeight: 3.6 },
    workshop: { hp: 900, cost: 100000, buildTime: 12, upgradeCost: 200000, upgradeTime: 20, upgradeHp: 200, rackCost: 200000, rackTime: 20, ruinHeight: 2.4 },
    tankWorks: { hp: 900, cost: 200000, buildTime: 20, ruinHeight: 5.3 },
    plant: { hp: 500, cost: 100000, buildTime: 15, ruinHeight: 5.3 },
    airbase: { hp: 600, cost: 150000, buildTime: 15 }, // issue #265, trial: the Dragonfly's pad, fuel tank and tower (src/sim/air.js)
    // The repair bay (issue #242, src/sim/repair.js): built by a Mule, uses power. The Mule upgrade on it costs `upgradeCost` and takes `upgradeTime`
    // seconds of powered work; a wreck left in its lane is dragged aside after `dragTime` seconds.
    repairBay: { hp: 400, cost: 100000, buildTime: 12, upgradeCost: 100000, upgradeTime: 15, dragTime: 3, ruinHeight: 4.5 },
    gunTurret: { hp: 350, cost: 150000, buildTime: 15, range: 45, damage: 14, reload: 1.4, shellSpeed: 100, splash: 0, splashShare: 0, turretRate: 1.5, muzzleHeight: 2.4, crater: 0.8, ruinHeight: 2.1 },
    rocketTurret: { hp: 300, cost: 200000, buildTime: 18, range: 60, minRange: 20, damage: 30, reload: 3.0, shellSpeed: 60, arc: 0.3, splash: 2, splashShare: 0.5, turretRate: 1.2, muzzleHeight: 2.8, crater: 0.8, ruinHeight: 2.5 },
  },
  // Power (issue #234; src/sim/power.js): the HQ makes `hq`, a Plant `plant`; a Workshop, a Tank Works and a turret use `use` each. A cable costs `cost`
  // a metre, the first `freeCable` metres of each nothing. It lies in pieces of 10 m with `pieceHp` health; a Mule mends a cut one in `mendTime` seconds.
  power: { hq: 2, plant: 6, use: 1, freeCable: 20, cost: 500, pieceHp: 120, mendTime: 2 },
  turretCap: 10, // turrets per side in all (issue #233; 4 before)
  hq: {
    // The HQ's rocket turret, "Hornet" (owner, 6 December 2026; src/sim/hq_defence.js): fires at the nearest
    // enemy tank within `range` and beyond `minRange` metres of the footprint (issue #171) and in sight from the launcher, `muzzleHeight` metres
    // above the floor; `damage` per hit (splash 0: none yet; issue #164), `reload` seconds, rockets fly an arc `arc` * the distance high at its apex, at `shellSpeed` m/s along it, and leave `crater` m craters.
    defence: { range: 35, minRange: 12, damage: 20, reload: 2.5, muzzleHeight: 6, shellSpeed: 60, crater: 0.8, arc: 0.3, splash: 0, splashShare: 0 },
  },
  // Money and buying (polish task 17; src/sim/money.js, orderBuy in src/sim/match.js). Every money amount is a whole number (issue #32:
  // all amounts x1000 of the old scale, shown with K: src/ui/money_format.js; MONEY_SCALE below marks the scale for stored diffs and the game log):
  income: 2500, // money a second every side earns at 0:00 (owner, 8 December 2026: 2500, was 2000 on the new scale; 5000 rose too fast on its own)
  incomeEnd: 4000, // money a second at RULES.matchTime (15:00) and after; the rate grows in a straight line from `income` (issue #90, owner 10 December 2026: "slowly rising to the end of the game"; src/sim/money.js incomeAt).
  // 4000, not the first proposal 5000: bot duels on island_03 with the game's opening (seeds 1-144) went 46 / 97 to side 1 at 5000, 66 / 78 at 4000 (66 / 78 before)
  startMoney: 150000, // money per side at the start (owner, 16 December 2026: 150K and one Mule; 300K made the start too easy)
  cost: { light: 100000, heavy: 250000, salvage: 75000, buggy: 60000, mortar: 80000, lynx: 90000, artillery: 450000, howitzer: 200000, breaker: 400000, airdefence: 250000, dragonfly: 300000,
    atgm: 120000, // the Viper (#262)
    uav: 200000, // the Kestrel (#263)
    jammer: 150000, // the Bat (#264)
  }, // the price of a tank (the Scorpion: owner, 9 December 2026, dearer: 450K from 300K, see tools/ai/teacher.mjs)
  unitCap: 20, // live tanks plus queued units a side may have at most (wrecks do not count)
  // The build queue (t33; src/sim/build.js): a bought unit is queued, built one at a time, then drives out of the base.
  buildTime: { light: 8, salvage: 10, heavy: 15, buggy: 5, mortar: 7, lynx: 8, artillery: 20, howitzer: 14, breaker: 22, airdefence: 15, dragonfly: 15, atgm: 8, jammer: 12,
    uav: 14, // the Kestrel (#263)
  }, // seconds to build one unit of a kind
  buildQueueMax: 5, // units a building may have in its queue (being built or waiting to be built) at most: each building its own
  // Repair (t40; issue #242, src/sim/repair.js): only on the player's order (the Repair button): a damaged unit drives to a repair bay, one at a
  // time under the frame, and gets `rate` hp a second until it is full. Every hp costs money: `costShare` of the unit's price spread
  // over its hp (0.65: a full repair is 65 % of a new unit). Out of money the repair pauses. `rate` is the default: a kind's own repairRate wins (#163).
  repair: { rate: 8, costShare: 0.65 },
  doorTime: 1, // seconds the garage door takes to open, and to close
  exitSpeed: 6, // m/s a finished unit rolls out of the bay and across the apron
  // Fog of war (t37; src/sim/vision.js): a side sees metres round its own live tanks and finished buildings; enemy tanks outside that are not shown (the server does not send them).
  vision: { light: 70, heavy: 55, salvage: 45, buggy: 85, mortar: 40, lynx: 60, artillery: 30, howitzer: 35, breaker: 45, airdefence: 40, hq: 80, workshop: 40, tankWorks: 40, plant: 30, gunTurret: 50, rocketTurret: 60, dragonfly: 70, airbase: 40, repairBay: 30,
    atgm: 50, // the Viper (#262)
    uav: 40, // the Kestrel (#263)
    jammer: 40, // the Bat (#264)
  },
  // Experience ranks (issue #169, part of #159; src/sim/rank.js): a unit that destroyed at.1 x its own price (RULES.cost) in value
  // (units at their price, buildings at their cost, the HQ at rank.hqValue; the last hit counts) reaches rank 1, at.2 x rank 2,
  // at.3 x rank 3. Per rank its hit chance is times `hit` and its reload times `reload`. Today both are 1, so a rank changes no
  // fight yet (the ranks are counted and shown); #170 sets the proposed 1.1 and 0.92 (wiki Research-2026-12-12-unit-balance).
  rank: { at: { 1: 1, 2: 2, 3: 4 }, hqValue: 1000000, hit: 1, reload: 1 },
  abandonTime: 120, // seconds with both players gone before a match ends
  // The computer player's macro policy (story 12, src/sim/bot_brain.js): the sampling temperature per difficulty (low: it nearly always takes the model's top choice).
  bot: { easy: 1.2, normal: 0.5, hard: 0.2 },
};

// Pushing wrecks aside (issue #257): kind -> [push, weight] (see the header), one line a kind. The Mule pushes every wreck whatever its number (pushesAll).
const PUSH_WEIGHT = {
  light: [3, 3],
  heavy: [8, 8],
  buggy: [0, 1],
  mortar: [3, 3],
  lynx: [4, 4],
  artillery: [2, 6],
  howitzer: [6, 7], // the Heron (#179)
  breaker: [24, 12], // the Rhino (#180): the strongest, it pushes every wreck aside with ease (pushesAll)
  airdefence: [2, 6], // issue #246: the Mantis, as the Scorpion
  uav: [2, 6], // issue #263: the Kestrel, a truck as the Mantis
  jammer: [2, 6], // issue #264: the Bat, a truck as the Mantis
  salvage: [24, 4],
  dragonfly: [0, 1], // issue #265: it flies over wrecks, pushes none and leaves none
  atgm: [1, 2], // the Viper (#262): a light car, as the Hare a little heavier
};
for (const [kind, [push, weight]] of Object.entries(PUSH_WEIGHT)) Object.assign(RULES[kind], { push, weight });

/** The strength of a unit kind for pushing wrecks (0: none), and the weight of a kind's wreck or of scrap (Infinity for anything else: nothing pushes it). */
export const pushOf = (kind) => RULES[kind]?.push ?? 0;
export const weightOf = (kind) => RULES.scrapWeight[kind] ?? RULES[kind]?.weight ?? Infinity;
export const EASY_PUSH = 2; // times the weight: from this strength on a wreck hardly delays a unit
/** Whether a kind routes straight through wrecks (issue #257): the Mule, and one strong enough to push the heaviest wreck there is with ease (the Rhino). */
export function pushesAll(kind) {
  if (kind === 'salvage') return true;
  const s = pushOf(kind);
  if (!(s > 0)) return false;
  for (const k of UNIT_KINDS) if (s < EASY_PUSH * (RULES[k].weight ?? 0)) return false;
  for (const k in RULES.scrapWeight) if (s < EASY_PUSH * RULES.scrapWeight[k]) return false;
  return true;
}

/**
 * The scale of every money amount in RULES (issue #32): 1000 since the money went x1000 (100K for a Jackal). A published diff and a
 * game-log record carry it, so a diff stored on the old scale (no marker: 1) is migrated (rules_diff.js migrateDiff) and charts never mix scales.
 */
export const MONEY_SCALE = 1000;

/** The body radius of a tank kind or a scrap kind (heap, car, bars), metres: what a wreck of that kind blocks and is picked up by. */
export const bodyRadiusOf = (kind) => RULES.scrapRadius[kind] ?? RULES[kind].bodyRadius;

/** The damage slow-down, reload penalty and repair rate of a tank kind: its own field, else the global rule (issue #163). */
export const damageSlowOf = (kind) => RULES[kind].damageSlow ?? RULES.damageSlow;
export const damageReloadOf = (kind) => RULES[kind].damageReload ?? RULES.damageReload;
export const repairRateOf = (kind) => RULES[kind].repairRate ?? RULES.repair.rate;
/** The share of its splash own units take, for a shell of unit `kind`: its own field, else the global rule (issue #164). Turrets and the HQ: the global. */
export const splashFriendlyOf = (kind) => RULES[kind]?.splashFriendly ?? RULES.splashFriendly;
/** The damage factor of weapon type `weapon` on armour class `armour` (RULES.damageTable; 1 for none, e.g. a shell made without a weapon). */
export const damageFactor = (weapon, armour) => RULES.damageTable[weapon]?.[armour] ?? 1;

/** The hit chance numbers of a kind (issue #165): the gun's accuracy at the muzzle, its falloff over the range, the share kept at top speed, the size as a target. A turret or the HQ launcher has none: today's formula. */
export const accuracyOf = (kind) => RULES[kind]?.accuracy ?? 0.95;
export const accuracyFalloffOf = (kind) => RULES[kind]?.accuracyFalloff ?? 0.5;
export const moveFireOf = (kind) => RULES[kind]?.moveFire ?? 1;
export const sizeOf = (kind) => RULES[kind]?.size ?? 1;
/** Shots per burst and the gap between them (issue #166); a turret or the HQ launcher has no kind rule and fires single shots. */
export const salvoOf = (kind) => RULES[kind]?.salvo ?? 1;
export const salvoGapOf = (kind) => RULES[kind]?.salvoGap ?? 0.25;
// Issue #167: the factor on an enemy's vision radius at which this kind is seen (1 = as today), and the seconds a shot reveals it (0 = none).
export const stealthOf = (kind) => RULES[kind]?.stealth ?? 1;
/** The same for one unit (or a fog-memory ghost) as it stands now: a set-up Viper (issue #262, deploy 2) its kind's hiddenStealth, else stealthOf. */
export const stealthOfUnit = (t) => (t?.deploy === 2 && RULES[t.kind]?.hiddenStealth !== undefined ? RULES[t.kind].hiddenStealth : stealthOf(t?.kind));
/** The share of its price a delivered wreck of `kind` pays (issue #168): the kind's own value, else the global RULES.salvage share. */
export const wreckShareOf = (kind, own) => RULES[kind]?.[own ? 'wreckOwn' : 'wreckEnemy'] ?? (own ? RULES.salvage.ownShare : RULES.salvage.enemyShare);
export const revealTimeOf = (kind) => RULES[kind]?.revealTime ?? 0;
/** The open-ground top speed of a tank kind, m/s: the ground speed of grass times its speedFactor (what dodgeSpeed is for the Jackal). A rough top speed, as dodgeSpeed is for a target: on mud, damaged or uphill the moveFire penalty is smaller, on a road (9 m/s) the share clamps at 1. */
export const topSpeedOf = (kind) => GROUND_SPEED.grass * RULES[kind].speedFactor;

/** How hurt a tank of `kind` with `hp` is: 0 unhurt, 1 on its last hit point (clamped). */
export function hurtShare(kind, hp) {
  const max = RULES[kind]?.hp;
  return max > 0 ? Math.min(1, Math.max(0, 1 - hp / max)) : 0;
}
