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
//   bodyRadius  metres, the tank as a circle for other tanks: half the hull length,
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
//   accel       m/s^2, how fast it speeds up and brakes (drive.js stepDrive; the braking distance is speed^2 / (2 accel)). 4 by default;
//               #170: the Hare 8, the Bison and the Scorpion 2.5, the Beetle 3.
//   turnRate    rad/s the hull turns towards its next point (drive.js stepDrive; the turret turns with it). 1.6 by default;
//               #170: the Hare 3, the Bison and the Scorpion 1.0, the Beetle 1.4.
//   turnRadius  (#350) metres, the turning circle of a wheeled kind (drive.js): it turns only while it rolls, at most metres driven / turnRadius.
//               This is the tightest bend, at low speed; at full speed turnRate makes it wider (the Jackal: 9 m/s / 1.6 rad/s = 5.7 m).
//               A tracked kind has none and turns on the spot.
//   damageSlow, damageReload  this kind's own values of the global RULES.damageSlow and RULES.damageReload
//               (below); a kind without the field uses the global value (damageSlowOf, damageReloadOf).
//               Every kind carries its own (#170: the Bison 0.1 / 0.2, the Hare 0.4 / 0.1, the Beetle 0.3 / 0.3, the Lynx 0.2 / 0.3, others
//               0.2 / 0.25), so editing the global number changes nothing: change the kind's field (issue #163, part of #159).
//   splash, splashShare  metres round where a shell lands, hit or miss, and the share of its damage at the centre (falling to 0 at the
//               edge; combat.js blast). Every gun kind has them (issue #164); 0 turns splash off: the Hare's MG.
//               #170: the Jackal and the Lynx 0.5 m (0.2 at the centre), the Bison 1.5 m (0.4).
//   splashFriendly  share of that splash own units take: this kind's own value of the global RULES.splashFriendly (splashFriendlyOf).
//               0 except the Scorpion's 0.5 (#170). With it above 0 the Scorpion's auto-fire weighs its own units near a point (artillery.js).
//   accuracy, accuracyFalloff, moveFire, size  (issue #165, part of #159; combat.js hitChance, header) the hit chance of this kind's gun at the muzzle (0.95)
//               and how much of it is lost at the end of its range (0.5): clamp(accuracy - accuracyFalloff x d / range, 0.1, accuracy); moveFire the
//               share of that chance kept at the shooter's top speed (1: driving costs nothing; accuracy x (1 - (1 - moveFire) x min(1, speed / topSpeed)),
//               speed the shooter's own current speed, topSpeed its open-ground speed, topSpeedOf); size a factor on the hit chance against this kind (1: as today;
//               below 1 a harder target, above 1 an easier one). 0.95, 0.5, 1, 1 by default; #170 sets the Jackal, Bison, Hare, Beetle,
//               Lynx and Scorpion apart (wiki Research-2026-12-12-unit-balance, Results (#170)).
//   salvo, salvoGap  (issue #166, part of #159; combat.js fireShell) shots per burst (1: one shot per reload, as today) and the seconds between the shots of
//               a burst (0.25; rounded up to whole sim steps, one shot per step at most). After the last shot of the burst the full `reload` runs (with the damage
//               effect and the jitter). Each shot rolls its own hit and fires its own 'shot' event; a burst ends early when its target dies, leaves range or sight
//               (not when a nearer enemy appears), and then the full reload starts at once. The Scorpion's volley is its salvo (2, 0.4 s apart; artillery.js).
//   Every hit and every splash takes damage x damageTable[weapon][armour] (below; kinds.js armour and weapon, issue #164).
//   stealth     (issue #167, part of #159; vision.js seesTank) a factor on the vision radius at which an enemy sees this kind: an enemy viewer sees it
//               within its own vision radius x this (1: as today; 0.8: only within 80 %, a scout can come closer than it is seen; above 1: seen from further).
//               Buildings and the HQ have none. 1 by default; #170: the Hare 0.8, the Lynx 0.9, the Bison 1.2. The same rule holds for the server's snapshots, events, the fog memory and the bot.
//   revealTime  (issue #167) seconds the enemy sees this kind wherever it stands after it fires (`revealUntil`, vision.js seesTank): each shot for a gun
//               (combat.js fireShell), each volley for the Scorpion (artillery.js). 0: firing shows nothing. The Beetle, the Heron and the Scorpion 6. Since #501 a gun fires
//               only at what its side sees, so a direct gun gives itself away too: 2 s, or a little longer than its reload, so it does not flicker while it goes on
//               firing. Then who is shot at can answer. The Viper's first missile still comes from hiding.

import { GROUND_SPEED } from '../world/level.js';
import { KINDS } from './kinds.js'; // it imports nothing itself

// The light tank, "Jackal", named here so RULES.dodgeSpeed can be derived from its speed below.
const light = { hp: 130, speedFactor: 1.3, range: 35, damage: 10, reload: 1.0, shellSpeed: 100, bodyRadius: 2.9, turretRate: 1.8, muzzleForward: 3.0, muzzleHeight: 2.25, crater: 0.8, uphillK: 1.6, waterFactor: 1, splash: 0.5, splashShare: 0.2, splashFriendly: 0, accel: 4, turnRate: 1.6, turnRadius: 3.5, damageSlow: 0.2, damageReload: 0.25, accuracy: 0.95, accuracyFalloff: 0.5, moveFire: 0.8, size: 1, salvo: 1, salvoGap: 0.25, revealTime: 2, stealth: 1 };

export const RULES = {
  light,
  heavy: { hp: 200, speedFactor: 0.8, range: 55, damage: 50, reload: 2.9, shellSpeed: 100, bodyRadius: 3.6, turretRate: 1, muzzleForward: 4.8, muzzleHeight: 1.8, crater: 1.9, uphillK: 2, waterFactor: 1, splash: 1.5, splashShare: 0.4, splashFriendly: 0, accel: 2.5, turnRate: 1.0, damageSlow: 0.1, damageReload: 0.2, accuracy: 0.9, accuracyFalloff: 0.4, moveFire: 0.6, size: 1.2, salvo: 1, salvoGap: 0.25, revealTime: 3.5, stealth: 1.2},
  // The recon buggy, "Hare" (story 04): cheap, very fast, fragile. waterFactor: times the water speed cap (1 = as the ground allows; the buggy's min(dry ground, cap x factor) in navgrid.js cellSpeed).
  // droneReach, droneChance (issue #263): its machine gun shoots by itself at an enemy drone within droneReach metres (over the ground) when it is
  // ready to fire; each burst downs the drone with droneChance (one match.rng draw) and costs it droneReload seconds (#170: its ground burst of
  // `salvo` shots reloads `reload` 2.5 s; a burst at a drone has its own droneReload timer (uav.js t.droneAt), also during the ground reload,
  // so two Hares still answer four drones in a fight, #338).
  buggy: { droneReach: 25, droneChance: 0.4, droneReload: 0.6, hp: 50, speedFactor: 1.7, range: 25, damage: 6, reload: 2.5, shellSpeed: 140, bodyRadius: 1.9, turretRate: 3.0, muzzleForward: 0.4, muzzleHeight: 2.1, crater: 0.25, uphillK: 0.9, waterFactor: 2.2, splash: 0, splashShare: 0, splashFriendly: 0, accel: 8, turnRate: 3, turnRadius: 2.5, damageSlow: 0.4, damageReload: 0.1, accuracy: 0.8, accuracyFalloff: 0.6, moveFire: 0.9, size: 0.75, salvo: 5, salvoGap: 0.1, revealTime: 3, stealth: 0.8},
  // The mortar truck, "Beetle" (issue #139): indirect fire (arc, minRange), splash. Measured on tank_mortar (tools/blender/kit/tanks.py): the
  // turntable stands on the unit's centre, so muzzleForward and muzzleHeight are the tube's mouth at any turret heading; bodyRadius covers the bumper.
  mortar: { hp: 70, speedFactor: 1.0, range: 60, minRange: 12, damage: 12, reload: 3.0, splash: 3, splashShare: 0.5, shellSpeed: 35, arc: 0.6, buildingShare: 1.0, revealTime: 6, bodyRadius: 2.9, turretRate: 1.5, muzzleForward: 0.73, muzzleHeight: 3.33, crater: 0.9, uphillK: 1.8, waterFactor: 1, splashFriendly: 0, accel: 3, turnRate: 1.4, turnRadius: 3, damageSlow: 0.3, damageReload: 0.3, accuracy: 0.7, accuracyFalloff: 0.3, moveFire: 0, size: 1, salvo: 1, salvoGap: 0.25, stealth: 1 },
  // The Lynx (issue #150): a cheap tracked light tank, the mini Bison. Measured on tank_lynx (tools/blender/kit/tanks.py): the turret ring
  // stands on the unit's centre, so muzzleForward and muzzleHeight are the barrel's tip at any turret heading; bodyRadius reaches the nose plate.
  // #170: range 48 (it still outranges a Badger, 45) with 10 damage and 90 health, so the Jackal and the Bison beat it at equal money.
  lynx: { hp: 90, speedFactor: 1.15, range: 48, damage: 10, reload: 1.8, shellSpeed: 100, bodyRadius: 2.8, turretRate: 1.5, muzzleForward: 3.68, muzzleHeight: 1.64, crater: 1.0, uphillK: 1.4, waterFactor: 1, splash: 0.5, splashShare: 0.2, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.3, accuracy: 0.95, accuracyFalloff: 0.3, moveFire: 0.7, size: 0.9, salvo: 1, salvoGap: 0.25, revealTime: 2.5, stealth: 0.9},
  // The Scorpion (story 01; src/sim/artillery.js; issue #231): rocket artillery that supports the front from behind it. Deployed, it fires by itself
  // at the seen enemy units and buildings from `minRange` out to `range` 90 m (issue #297; the HQs on the valley stand 150 m apart), only where its side sees
  // right now (no fog memory). Its rockets are slow (`shellSpeed` 55 on a 0.35 arc: about 3.5 s in the air at 150 m) and land where the target was at launch, so it
  // values a target by where it can be when they land: a fast driver is worth nothing, a standing group is worth all of it (units at their price,
  // buildings at their cost times `buildingShare`, the HQ at `hqValue` times that). At most KINDS.artillery.max (1) per side, alive or in a build queue.
  // Before it can fire it stands still and unfolds: legs out, then the pod up, `deployTime` s; a move folds it back first (`foldTime` s).
  // A volley is `salvo` rockets (no Rocket rack since #295),
  // `salvoGap` s apart, then `reload` s. Each rocket lands within spreadBase + spreadPerM x distance metres of the aim point (seeded) and
  // blasts `splash` m round it (combat.js blast: `damage` x splashShare at the centre, falling to 0 at the edge; buildings take
  // buildingShare of it). The enemy sees it for `revealTime` s after each volley starts (vision.js seesTank).
  artillery: { hp: 90, speedFactor: 0.9, range: 90, minRange: 25, damage: 60, reload: 20, shellSpeed: 55, arc: 0.35, spreadBase: 2, spreadPerM: 0.02, splash: 5, splashShare: 1, buildingShare: 0.5, deployTime: 4, foldTime: 3, revealTime: 6, hqValue: 270000, bodyRadius: 3.6, turretRate: 1.2, muzzleForward: 0.98, muzzleHeight: 3.7, crater: 1.2, uphillK: 2.2, waterFactor: 1, splashFriendly: 0.5, accel: 2.5, turnRate: 1.0, turnRadius: 4.5, damageSlow: 0.2, damageReload: 0.25, accuracy: 0.95, accuracyFalloff: 0.5, moveFire: 1, size: 1.2, salvo: 2, salvoGap: 0.4, stealth: 1 },
  // The Heron (issue #179; wiki Spec-2026-12-17-heron-and-rhino-design): a tracked howitzer, the Beetle's big brother (kinds.js `indirect`). One heavy
  // shell every `reload` s on a low arc (`arc` 0.25: about 24 m high at 95 m, `shellSpeed` 60 along it) at what its side sees from `minRange` to `range`,
  // `splash` m round where it lands (`splashShare` of the damage at the centre). It fires while driving at `moveFire` of its hit chance (at top speed);
  // a shell at a building never misses. Each shot shows it to the enemy for `revealTime` s. Measured on tools/blender/kit/tracked_units.py UNITS.howitzer:
  // the muzzle with the turret ahead and the gun level, the body radius half the hull's length (the barrel reaches 6.8 m ahead when locked).
  // #170: damage 45 (was 60), so with HE's x 1.5 on heavy armour (its row then) a Bison was not gone in two shells. #345: hp 160 (was 200, the
  // spec's 160) and its own row damageTable.howitzer (light x 0.5, heavy x 1.0: it must hurt a holding Bison line; it still loses the open duels to everything but the Rhino, a siege unit), so it loses in the open as its spec says; on buildings as before.
  howitzer: { hp: 160, speedFactor: 0.75, range: 95, minRange: 30, damage: 45, reload: 5, splash: 4, splashShare: 0.5, shellSpeed: 60, arc: 0.25, buildingShare: 1.0, revealTime: 6, bodyRadius: 4.0, turretRate: 0.6, muzzleForward: 6.8, muzzleHeight: 2.42, crater: 1.8, uphillK: 2, waterFactor: 1, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, accuracy: 0.95, accuracyFalloff: 0.5, moveFire: 0.5, size: 1, salvo: 1, salvoGap: 0.25, stealth: 1 },
  // The Rhino (issue #180): a heavy breaker. A short, fat demolition gun (kinds.js weapon 'demo': damageTable.demo, x 2.5 on buildings), `splash` 2 m at
  // 0.3 of the damage; slow (0.75: 5.3 m/s on grass), 450 health (#345; 600 before). Measured on tracked_units.py UNITS.breaker: the muzzle with
  // the turret ahead; the body radius reaches the ram's edge (4.6 m ahead) and the rear (4.64 m), a little less so it still fits the Tank Works' lane.
  // #345 (its spec: it loses to Hares, Jackals, Lynxes and Bisons without escort): hp 450 (was 600), size 1.3 (a big hull is easy to hit), its
  // hit chance falls to 0.95 - 0.8 = 0.15 at the end of its range (accuracyFalloff 0.8, was 0.5; a shot at a building never misses), and
  // damageTable.demo.light 0.25 (was 0.5). It still breaks four Badgers with two Rhinos (tools/duel_matrix.mjs --badger).
  breaker: { hp: 450, speedFactor: 0.75, range: 28, damage: 60, reload: 3.5, shellSpeed: 60, bodyRadius: 4.4, turretRate: 0.8, muzzleForward: 3.0, muzzleHeight: 2.68, crater: 1.6, uphillK: 2.2, waterFactor: 1, splash: 2, splashShare: 0.3, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, accuracy: 0.95, accuracyFalloff: 0.8, moveFire: 1, size: 1.3, salvo: 1, salvoGap: 0.25, revealTime: 4.5, stealth: 1 },
  // The Mantis (issue #246; src/sim/airdefence.js): air defence, a truck with a trailer. No gun for the ground (range, damage, reload 0).
  // Deployed (deployTime s, folding foldTime s, deploy.js) it guards the ground within `radius` metres: a rocket of the Scorpion, a Hornet turret
  // or the HQ's launcher, or a Beetle's shell, that would land inside that circle is shot at while it is still in the air over the circle. It
  // holds `rockets`, one comes back every `rearm` s while deployed; one rocket a target, `hitChance` to destroy it (one match.rng draw a launch),
  // a second only when the first missed and the shell still has `retryTime` s to fly; at most one launch every `launchGap` s. Its rockets fly at `shellSpeed` m/s from
  // `muzzleHeight` metres up. The enemy sees it for `revealTime` s after each launch (vision.js seesTank).
  airdefence: { hp: 100, speedFactor: 1.1, range: 0, damage: 0, reload: 0, shellSpeed: 0, bodyRadius: 3.6, turretRate: 2.0, muzzleForward: -3.4, muzzleHeight: 3.6, crater: 0, uphillK: 2, waterFactor: 1, accel: 4, turnRate: 1.6, turnRadius: 5, damageSlow: 0.2, damageReload: 0.25, size: 1, stealth: 1, revealTime: 6,
    deployTime: 5, foldTime: 4, radius: 60, rockets: 4, rearm: 6, hitChance: 0.75, aaSpeed: 150, launchGap: 0.5, retryTime: 2 },
  // The Kestrel (issue #263; src/sim/uav.js; wiki Spec-2026-12-17-viper-and-kestrel-design): a drone truck, unarmed (range, damage, reload 0).
  // Standing, its rack opens by itself in `openTime` s; a route folds it first in `foldTime` s. It holds at most `drones` (it comes with `startDrones`)
  // and makes none itself: with none aboard its side buys one for every empty place (a drone in the air keeps its place), `droneCost` each, all of them aboard
  // `loadTime` s later, wherever the truck is and also while it drives (#396, loading.js). At most `inAir` of its drones fly at once. A drone leaves the
  // rack `launchHeight` m up and flies `flyHeight` m over the ground; while it flies it sees `droneSight` m round it for its side.
  // Watch: to a point at most `watchRange` m away at `watchSpeed` m/s, hovers there `hoverTime` s, flies back and lands in the rack again.
  // On its way out it first climbs almost straight up, in `climbTime` s (#338).
  // Strike: towards a seen target at most `strikeRange` m away at `strikeSpeed` m/s; `diveLead` m short of where it stood the drone dives in an arc, in
  // `diveTime` s, on the target if it stands within `diveReach` m of that place, else it circles up to `loiterTime` s and flies back. The dive hits when the target is still within its body radius
  // plus `hitSlack` m of the point it dived at: `strikeDamage` x the damage table's `drone` row. A drone that dives is spent.
  // A drone leaves only on an order (#396: no guard any more). One sent to a place attacks the first enemy unit it meets within `droneSight`; one sent at a
  // target attacks nothing else (#397).
  uav: { hp: 90, speedFactor: 0.95, range: 0, damage: 0, reload: 0, shellSpeed: 0, bodyRadius: 3.7, turretRate: 1.2, muzzleForward: 0, muzzleHeight: 0, crater: 0, uphillK: 1.8, waterFactor: 1, accel: 4, turnRate: 1.6, turnRadius: 4.5, damageSlow: 0.2, damageReload: 0.25, splash: 0, splashShare: 0, splashFriendly: 0, size: 1, stealth: 1, revealTime: 0,
    openTime: 2, foldTime: 1.5, drones: 4, startDrones: 4, droneCost: 25000, loadTime: 25, inAir: 4, launchHeight: 3.2, flyHeight: 16, droneSight: 35,
    watchRange: 150, watchSpeed: 20, hoverTime: 60, strikeRange: 120, strikeSpeed: 18, diveTime: 1, diveReach: 20, loiterTime: 6, hitSlack: 1, strikeDamage: 40, droneCrater: 0.6,
    climbTime: 1.2, diveLead: 14 },
  // The Dragonfly, trial version (issue #265; src/sim/air.js): an attack helicopter. Its gun numbers as a tank's (rockets from its belly: muzzleHeight 0,
  // the shell leaves at its flying height), plus: flySpeed m/s straight over everything, flyHeight metres over the ground, climbRate m/s up and down,
  // fuel seconds of flight in a full tank (hovering burns too), shotFuel seconds a rocket costs, refuelTime seconds to fill it from empty on its
  // powered pad (after an emergency landing it stays down: no Mule fills it since #294), reserve seconds of
  // fuel it keeps when it turns home by itself, hoverShare of its range it stands off a target, separation metres two flying ones keep.
  // Full is about 60 s; the valley's two bases stand 277 m apart, so there and back from pad to pad (about 300 m each way, with the climb and the landing) takes about 40 s (tests/air.test.js).
  dragonfly: { hp: 140, speedFactor: 2, range: 40, damage: 20, reload: 2.5, shellSpeed: 70, bodyRadius: 3.5, turretRate: 3, muzzleForward: 1.5, muzzleHeight: 0, crater: 0.8, uphillK: 0, waterFactor: 1, splash: 2, splashShare: 0.5, splashFriendly: 0, accel: 6, turnRate: 1.8, damageSlow: 0, damageReload: 0, accuracy: 0.85, accuracyFalloff: 0.4, moveFire: 0.7, size: 1, salvo: 2, salvoGap: 0.3, revealTime: 0, stealth: 1,
    flySpeed: 18, flyHeight: 14, climbRate: 7, fuel: 60, shotFuel: 0.25, refuelTime: 15, reserve: 3, hoverShare: 0.85, separation: 12 },
  // The Viper (issue #262; src/sim/atgm.js; wiki Spec-2026-12-17-viper-and-kestrel-design): a cheap car that kills heavy armour from an ambush with a
  // guided missile (`missile` row of the damage table). It fires only set up: it stands still and its launcher rises over `setupTime` s; a move
  // folds it first over `foldTime` s, and waits while its own missile is still in the air (the missile is wire-guided: if the Viper dies first, the
  // missile misses). Set up, an enemy sees it only within `hiddenStealth` of its vision (its kind's `stealth` while it drives), and for `revealTime` s
  // after each shot. By itself it fires only at heavy, then medium armour; light units and buildings only on an order. Its missile flies a low
  // `arc` (a Mantis can stop it). It follows its target: `dodge` 0.2, under movingDodge (#387; 0.7 in #341). muzzleForward 2.2 and muzzleHeight 3.5: the missile end of the raised box (atgm_pose.js, #326).
  // With an Owl (issue #390, radar.js): set up, it fires `radarRange` m far at what its side sees inside the Owl's own circle; ordered on a contact its missile flies `contactArc` x the
  // distance high, and it waits at most `contactWait` s until its launcher points there.
  atgm: { radarRange: 100, contactArc: 0.25, contactWait: 3, hp: 60, speedFactor: 1.1, range: 70, minRange: 15, damage: 100, reload: 10, shellSpeed: 45, arc: 0.08, dodge: 0.2, setupTime: 5, foldTime: 1.5, hiddenStealth: 0.35, revealTime: 4, bodyRadius: 2.7, turretRate: 1.2, muzzleForward: 2.2, muzzlePivot: -1.6, muzzleHeight: 3.5, crater: 1.0, uphillK: 1.4, waterFactor: 1, splash: 0, splashShare: 0, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, accuracy: 0.95, accuracyFalloff: 0.15, moveFire: 1, size: 1, salvo: 1, salvoGap: 0.25, stealth: 1 },
  // The Gecko (issue #349; src/sim/laser.js; wiki Spec-2026-12-22-gecko-design): a small tracked laser vehicle. No shells: its beam does `beamStart` damage a second
  // at first and `damage` a second after `rampTime` s on the same target, landing every `tick` s (`laser` row of the damage table); it never misses, trees and speed
  // do not count, and it fires while it drives. After `heatTime` s of fire it is overheated and cools for `reload` s before it fires again.
  // Medium armour: against AP's 0.4 on light armour it would beat Jackals at equal money. Not used by a beam: shellSpeed, crater, the splash, accuracy, moveFire and salvo numbers.
  // It burns down an enemy drone within `droneReach` m by itself, after `droneTime` s of beam (laser.js droneInReach): 1.1 s, so one Gecko stops single drones and a volley of four gets through, and two stop the volley (tools/balance.mjs DRONE_CASES).
  laser: { hp: 60, speedFactor: 1.1, range: 30, droneReach: 30, droneTime: 1.1, damage: 16, beamStart: 4, rampTime: 4, tick: 0.25, heatTime: 8, reload: 4, shellSpeed: 100, bodyRadius: 2.1, turretRate: 3, muzzleForward: 0.93, muzzleHeight: 1.36, crater: 0, uphillK: 1.4, waterFactor: 1, splash: 0, splashShare: 0, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, accuracy: 1, accuracyFalloff: 0, moveFire: 1, size: 1, salvo: 1, salvoGap: 0.25, revealTime: 1, stealth: 1 },
  // The Condor (issue #375; src/sim/bomber.js; wiki Spec-2026-12-22-condor-design): a truck with one large winged drone, unarmed itself (range, damage, reload 0).
  // Standing, its rail comes up by itself in `openTime` s; an order to drive lowers it first in `foldTime` s. The drone flies once, to a place `reachMin` to
  // `reachMax` m away, over a route of at most `routeMax` m (straight, or with one bend), at `flySpeed` m/s over the ground and `flyHeight` m up; it dives over the last
  // `diveRun` m. It explodes with `bombDamage` at the centre (x the damage table's `bomb` row), falling in a straight line to nothing `blastRadius` m from a unit's edge,
  // on friend (`splashFriendly`) and foe; the HQ takes `hqDamage` however near. Single pines within `treeRadius` m fall. It takes `hits` hits to bring it down (a Hare's burst and `laser.droneTime` s of
  // beam count 1, a Mantis rocket `mantisHits`); then it falls on for `fallTime` s and explodes there. The enemy is shown it where it sees the ground under it and in its last `warnTime` s, but
  // never by that warning in its first `hideRun` m. A new drone costs `droneCost`, aboard `loadTime` s later, wherever the truck is and also while it drives.
  bomber: { hp: 100, speedFactor: 0.8, range: 0, damage: 0, reload: 0, shellSpeed: 0, bodyRadius: 2.95, turretRate: 1.2, muzzleForward: 0, muzzleHeight: 0, crater: 0, uphillK: 2, waterFactor: 1, accel: 4, turnRate: 1.6, turnRadius: 4, damageSlow: 0.2, damageReload: 0.25, splash: 0, splashShare: 0, splashFriendly: 1, size: 1, stealth: 1, revealTime: 0,
    openTime: 3, foldTime: 2, droneCost: 100000, loadTime: 25, reachMin: 80, reachMax: 150, routeMax: 200, flySpeed: 10, flyHeight: 20, launchHeight: 2.89, diveRun: 24,
    hits: 3, mantisHits: 2, fallTime: 1, bombDamage: 250, blastRadius: 14, hqDamage: 30, bombCrater: 5, treeRadius: 8, hideRun: 20, warnTime: 6 },
  // The Vulture (issue #437; src/sim/airstrike.js; wiki Spec-2026-12-23-vulture-design): a bomber on request, no unit. A side sends one a match, for no money, once its
  // meter holds `fill`: health it takes off the enemy counts once, health it loses `takenShare` times. `leadTime` s after the order its first bomb lands, the last `straightTime` of them on a straight course, at `speed` m/s and
  // `height` m up. `bombs` bombs, `gap` m apart, each let go `bombFall` s before it lands: `damage` at its centre (x the damage table's `bomb` row), falling in a straight line to nothing
  // `blastRadius` m from a unit's edge, on friend (`splashFriendly`) and foe; the HQ takes `hqDamage` a bomb. Only a Mantis can shoot it down, with `hits` rockets; it falls for `fallTime` s.
  airstrike: { fill: 2000, takenShare: 1.5, leadTime: 10, straightTime: 6, speed: 25, height: 35, bombs: 8, gap: 8, bombFall: 0.8, damage: 160, blastRadius: 12, splashFriendly: 1, hqDamage: 8, crater: 2.5, treeRadius: 5, hits: 3, fallTime: 2 },
  // The Owl (issue #390; src/sim/radar.js; wiki Spec-2026-12-22-radar-design): a light radar vehicle, unarmed (range, damage, reload 0). Standing, its mast comes up by
  // itself in `openTime` s; an order to drive lowers it first in `foldTime` s. With the mast up its beam goes round once every `turn` s and finds every enemy ground
  // unit within `radius` m that its side does not see. Within its own circle deployed Mantises and the `helpers` nearest set-up Vipers add theirs.
  // An order on a contact counts within `contactReach` m of it. bodyRadius and turnRadius are the builder's (a hull of 4.78 x 2.37 m), not the spec's.
  radar: { hp: 70, speedFactor: 1.0, range: 0, damage: 0, reload: 0, shellSpeed: 0, bodyRadius: 2.4, turretRate: 1.2, muzzleForward: 0, muzzleHeight: 0, crater: 0, uphillK: 1.4, waterFactor: 1, accel: 4, turnRate: 1.6, turnRadius: 3, damageSlow: 0.2, damageReload: 0.25, splash: 0, splashShare: 0, splashFriendly: 0, size: 1, stealth: 1, revealTime: 0,
    radius: 120, turn: 3, openTime: 4, foldTime: 2, contactReach: 2, helpers: 2 },
  // The Fox (issue #429; wiki Spec-2026-12-23-fox-design): `salvo` straight rockets in one burst, then `reload` s in which it can only drive away. A burst that is cut
  // off costs the full reload too (as every burst). Its launcher turns about a point `muzzlePivot` m behind the middle and comes up in `liftTime` s before a burst (combat.js
  // stepLift); the muzzle numbers are the model's, launcher up (render/raider_pose.js).
  raider: { hp: 60, speedFactor: 1.45, range: 40, minRange: 12, damage: 8, reload: 10, liftTime: 0.25, shellSpeed: 60, bodyRadius: 2, turretRate: 2, muzzleForward: 0.88, muzzlePivot: -1.01, muzzleHeight: 2.08, crater: 0.4, uphillK: 1.4, waterFactor: 1, splash: 2, splashShare: 0.3, splashFriendly: 0, accel: 4, turnRate: 1.6, turnRadius: 3, damageSlow: 0.2, damageReload: 0.25, accuracy: 0.8, accuracyFalloff: 0.4, moveFire: 0.6, size: 0.9, salvo: 6, salvoGap: 0.12, revealTime: 2, stealth: 1 },
  // The Armadillo (issue #431; dig.js; wiki Spec-2026-12-23-armadillo-design): standing it digs itself in over `digTime` s, on a route it comes out first in
  // `outTime` s. It fires only dug in; then what flies straight does `dugShare` of its damage, what comes from above all of it. At most `max` a side. Its
  // turret turns `muzzlePivot` m ahead of the middle; the muzzle's height is that of the hull in its hole (render/picket_pose.js).
  picket: { hp: 70, speedFactor: 0.7, range: 45, damage: 7, reload: 1.4, digTime: 4, outTime: 1.5, dugShare: 0.5, max: 4, shellSpeed: 100, bodyRadius: 2.4, turretRate: 1.5, muzzleForward: 1.5, muzzlePivot: 0.55, muzzleHeight: 1.03, crater: 0.6, uphillK: 1.4, waterFactor: 1, splash: 0, splashShare: 0, splashFriendly: 0, accel: 4, turnRate: 1.6, damageSlow: 0.2, damageReload: 0.25, accuracy: 0.95, accuracyFalloff: 0.4, moveFire: 0.5, size: 1, salvo: 1, salvoGap: 0.25, revealTime: 2, stealth: 1 },
  // The Bear (issue #433; roof_gun.js; wiki Spec-2026-12-23-bear-design): the largest tank, at most `max` a side. The numbers here are the hull's and the large gun's; its
  // turret turns `muzzlePivot` m ahead of the middle. `roofGun` is the small gun on its turret's roof: bursts of `salvo`, its own aim (`turretRate`) and its own range, at
  // units only; it stands `mountForward` m ahead of the turret's pivot and `mountSide` m to its right. `moveFire` there is against the Bear's own top speed.
  superheavy: { hp: 560, speedFactor: 0.6, range: 50, damage: 80, reload: 3.6, max: 1, shellSpeed: 100, bodyRadius: 4.6, turretRate: 0.7, muzzleForward: 6.9, muzzlePivot: -0.6, muzzleHeight: 2.48, crater: 2.2, uphillK: 2.2, waterFactor: 1, splash: 1.5, splashShare: 0.4, splashFriendly: 0, accel: 2, turnRate: 0.7, damageSlow: 0.1, damageReload: 0.2, accuracy: 0.9, accuracyFalloff: 0.4, moveFire: 0.4, size: 1.35, salvo: 1, salvoGap: 0.25, revealTime: 4.5, stealth: 1.3 },
  roofGun: { range: 35, damage: 5, reload: 1.6, salvo: 4, salvoGap: 0.12, turretRate: 2.5, accuracy: 0.85, accuracyFalloff: 0.35, moveFire: 0.9, shellSpeed: 140, crater: 0.25, muzzleForward: 1.9, muzzleHeight: 3.52, mountForward: -0.9, mountSide: 0.72, revealTime: 2 },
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
  chaseLeash: 30, // metres an idle gun unit drives from its stand spot after a target it sees outside its range (then back); not the Viper and the Heron (#365)
  heightBonusMax: 0.3, // the range bonus at most
  splashFriendly: 0, // share of splash damage own units take (0: no friendly fire). The default: each kind's own splashFriendly wins (#164)
  // The damage table (issue #164, part of #159): a hit or a splash of weapon type w (kinds.js weapon, STRUCTURE_WEAPON) on armour class a
  // (kinds.js armour; every building 'building') does damage x damageTable[w][a]. The values are #170's and #345's (wiki Research-2026-12-12-unit-balance):
  // the MG and the autocannon shred light armour and barely hurt heavy, AP is weak on light and strong on heavy, HE is strong on heavy and buildings.
  damageTable: {
    mg: { light: 1.5, medium: 1, heavy: 0.25, building: 0.25 },
    auto: { light: 1.5, medium: 1, heavy: 0.5, building: 1.5 },
    ap: { light: 0.4, medium: 1.1, heavy: 1.5, building: 1 }, // medium 1.1 (#501; 1.25 before): with 1.25 the Jackal and the Bison won 7 in 10 battles for whoever brought them
    he: { light: 1, medium: 1, heavy: 1.5, building: 1.5 },
    missile: { light: 0.4, medium: 0.5, heavy: 1, building: 0.3 }, // the Viper (issue #262): strong against heavy armour only; no other kind fires it
    demo: { light: 0.25, medium: 0.8, heavy: 1, building: 2.5 }, // the Rhino's gun (#180): a breaker of buildings, weak against light units (#345: light 0.25, was 0.5)
    drone: { light: 1, medium: 1, heavy: 0.4, building: 2 }, // the Kestrel's dive (issue #263): no other kind fires it
    // #345 (wiki Research-2026-12-12-unit-balance, "Round 2 (#345)"): the Heron's shell (was `he`): HE on buildings, but a light unit and heavy
    // armour take less, so at equal money it wins at most half of its fights against any kind (its spec) and no longer beats Beetles 93-100 %.
    howitzer: { light: 0.5, medium: 1, heavy: 1.0, building: 1.5 },
    laser: { light: 1, medium: 0.52, heavy: 0.25, building: 0.25 }, // the Gecko's beam (#349): burns light units, barely warms a tank
    bomb: { light: 1, medium: 1, heavy: 1, building: 1.5 }, // the Condor's drone (#375); the HQ takes RULES.bomber.hqDamage instead
    rocket: { light: 1, medium: 0.75, heavy: 1.5, building: 0.75 }, // the Fox (#429): a hunter of Bisons. medium 0.75: at 0.8 three that stood still beat two Jackals too often
    picket: { light: 1, medium: 1, heavy: 0.5, building: 0.2 }, // the Armadillo (#431): a small gun that holds ground and takes none: next to nothing against buildings, no answer to a Bison
    // #345: the Badger's gun (was `ap`): AP, but x 0.55 on light armour (AP's 0.4 let a Hare swarm of the same money break four Badgers).
    turret: { light: 0.55, medium: 1.25, heavy: 1.5, building: 1 },
  },
  treeCover: 0.4, // hit chance is this much lower when the target stands among trees
  // A moving target is harder to hit (polish task 19): the hit chance is multiplied by
  // 1 - movingDodge * min(1, |speed| / dodgeSpeed), the target's own speed; the shooter's does not count.
  movingDodge: 0.35,
  // m/s, the light tank's top speed on open ground: grass (GROUND_SPEED.grass, 7 m/s) x its speedFactor (1.3) = 9.1 (issue #57: derived, was typed in).
  // Taken once at load: a later change to light.speedFactor (an admin or published diff) leaves it alone; it is a knob of its own there.
  dodgeSpeed: GROUND_SPEED.grass * light.speedFactor,
  matchTime: 600, // seconds in a duel (issue #297: 10 minutes on the small valley)
  // The final phase (issue #356; src/sim/final_phase.js): the last `seconds` of the clock. Both sides earn `money` times as much and both HQs take `hq` times
  // the damage. 3 minutes and not 2: in 3200 battles of the computer 10 in 100 more ended with an HQ that fell; from 2:00 on none did.
  finalPhase: { seconds: 180, money: 2, hq: 2 },
  duelStart: { light: 0, heavy: 0 }, // units per side at the start of a match, round its start point (issue #294: none; the HQ stands from the start, createMatch placeStartHq)
  soot: { factor: 1.3, hq: 14, structure: 8 }, // soot mark of an explosion: factor x bodyRadius metres; the destroyed HQ's and a destroyed building's scorch radius in metres (permanent, picture only)
  wreckage: { sinkTime: 30, pieces: 4 }, // #296: the pieces a destroyed unit leaves (client only, they block nothing): seconds they take to sink into the ground, and how many (3 to 5)
  // Placed buildings (story 09; src/sim/structures.js): the HQ and a Plant at least `enemyStart` metres from the enemy's start point, every building `minGap` metres
  // clear of other buildings and blocked ground, on ground at most `maxTilt` metres out of level (the view levels a pad), felling the at most `fellMax` pines within `fellMargin` metres of the footprint (a wood refuses), starting at `startShare` of their health and growing to full while they are built.
  // A Plant and a turret stand with their centre within `hqRadius` metres of the own HQ's centre (issue #295), an HQ extension within `hallRadius` (issue #400: its place
  // against the HQ's wall lies 12 m from it, so there are at most about 12 m between the two).
  // Per kind (stories 06, 05): structure.<kind>.{hp, cost, buildTime} and vision.<kind>; the HQ extensions have no `hp` (issue #385, `structure` below).
  build: { enemyStart: 100, minGap: 2, startShare: 0.1, maxTilt: 3, fellMax: 4, fellMargin: 4, hqRadius: 40, hallRadius: 24 },
  // Destructible trees (issue #33; src/sim/trees.js): a pine is fellable when fewer than `denseCount` other pines of the level stand within
  // `denseRadius` metres of it (a wood stays blocked for everyone). The Bison (kinds.js `fells`) routes through fellable pines at `fellCost`
  // extra seconds a tree (plus `fallTime`), so it only fells for a real shortcut; it pushes the tree over along its heading and waits
  // `fallTime` seconds until it is down. A falling pine knocks over at most `chainMax` more fellable pines in its fall line within
  // `chainLength` metres. A missed shell landing within `shellFell` metres of a fellable pine fells it when a unit's own gun fired
  // it: a cannon (Jackal, Bison, Lynx) while `cannonShells` is 1, the Beetle's mortar while `mortarShells` is 1 (owner, #175); never the
  // Buggy's machine gun, the Scorpion's rockets, the turrets or the HQ's launcher. A fallen pine gives no cover and blocks nothing: its cells reopen once it is down.
  trees: { denseCount: 4, denseRadius: 6, fellCost: 6, fallTime: 1.5, chainLength: 6, chainMax: 2, shellFell: 1.5, cannonShells: 1, mortarShells: 1 },
  // The HQ (issue #294): placed by the game at the side's base site when the match starts (match.js placeStartHq), never bought or rebuilt.
  // Destroying it wins the duel (result.js). Its launcher: hq.defence below. `hp` is the health of the whole base: the HQ and its extensions are one target (issue #385).
  // The HQ extensions (issue #295; structures.js extensionSpot): `extWheeled` builds the wheeled units, `extTracked` the tracked ones (kinds.js buyAt).
  // One of each a side, bought from the HQ menu; the player places it against the HQ's flank or free, within `build.hallRadius` of it (issue #400), and it rises by itself
  // over buildTime. No `hp`: a hit on one is a hit on the HQ, wherever it stands, and they go up with it (structures.js HALLS_FALL).
  // The turrets (story 05; src/sim/hq_defence.js stepDefences): gunTurret "Badger" (straight shots) and rocketTurret "Hornet" (rockets on an arc,
  // a minimum range, splash). They fire by themselves at the nearest enemy unit they see within `range` metres of the footprint (height bonus as for tanks), turn the head at
  // `turretRate` rad/s, `muzzleHeight` metres above the floor. `turretCap` of them per side in all (both kinds).
  // `ruinHeight` (issue #255): metres a kind's ruin stands high, for the line of sight; a kind without one keeps its full height (sightBoxes).
  // The Plant (issue #234) makes power; see `power` below. Issue #298 (owner's tempo): the Plant, Airbase and Badger build in 9 s (were 15), the Hornet in 11 s (was 18).
  structure: {
    hq: { hp: 2000, ruinHeight: 3.6 }, // was 1500 with halls of 800 and 900 beside it; now every hit on the base counts, and 500 duels of the computer last as long as before (#385)
    extWheeled: { cost: 80000, buildTime: 6, ruinHeight: 3.1 }, // issue #295; the spec's 80K and 6 s
    extTracked: { cost: 120000, buildTime: 8, ruinHeight: 3.3 }, // issue #295; the spec's 120K and 8 s
    plant: { hp: 500, cost: 60000, buildTime: 9, ruinHeight: 5.3 }, // #501: 60K for 2 power, was 100K for 4: one Plant fed all four turrets, so a second was never worth it
    airbase: { hp: 600, cost: 150000, buildTime: 9 }, // issue #265, trial: the Dragonfly's pad, fuel tank and tower (src/sim/air.js)
    // #170: the Badger's damage 10 (was 14): its AP does x 1.1 on medium armour, so a Lynx that starts inside its reach can still get out.
  // #345: it fires its own row, damageTable.turret (AP, but x 0.55 on light armour: four Badgers beat the same money of Hares).
    gunTurret: { hp: 350, cost: 120000, buildTime: 9, range: 45, damage: 10, reload: 1.4, shellSpeed: 100, splash: 0, splashShare: 0, turretRate: 1.5, muzzleHeight: 2.4, crater: 0.8, ruinHeight: 2.1 },
    rocketTurret: { hp: 300, cost: 160000, buildTime: 11, range: 60, minRange: 20, damage: 30, reload: 3.0, shellSpeed: 60, arc: 0.3, splash: 2, splashShare: 0.5, turretRate: 1.2, muzzleHeight: 2.8, crater: 0.8, ruinHeight: 2.5 },
  },
  // Power (issue #234, #294, #295; src/sim/power.js): a sum per side, no cables. The HQ makes `hq`, a Plant `plant`; each extension and turret uses `use`
  // (the HQ's own launcher none). Short of power the building finished most recently stops first.
  power: { hq: 2, plant: 2, use: 1 }, // #501: a Plant makes 2 (was 4), so every pair of turrets asks for one
  turretCap: 4, // turrets per side in all (issue #295: 4 on the small valley; 10 before)
  hq: {
    // The HQ's rocket turret, "Hornet" (owner, 6 December 2026; src/sim/hq_defence.js): fires at the nearest
    // enemy tank within `range` and beyond `minRange` metres of the footprint (issue #171) and in sight from the launcher, `muzzleHeight` metres
    // above the floor; `damage` per hit (splash 0: none yet; issue #164), `reload` seconds, rockets fly an arc `arc` * the distance high at its apex, at `shellSpeed` m/s along it, and leave `crater` m craters.
    // #501: damage 14 (was 20): with 20 it broke a first attack by itself
    defence: { range: 35, minRange: 12, damage: 14, reload: 2.5, muzzleHeight: 6, shellSpeed: 60, crater: 0.8, arc: 0.3, splash: 0, splashShare: 0 },
  },
  // Money and buying (polish task 17; src/sim/money.js, orderBuy in src/sim/match.js). Every money amount is a whole number (issue #32:
  // all amounts x1000 of the old scale, shown with K: src/ui/money_format.js; MONEY_SCALE below marks the scale for stored diffs and the game log):
  income: 5000, // money a second every side earns at 0:00 (2500 on 8 December 2026 for a match of 15 minutes, 4000 for the 10 of today)
  incomeEnd: 7000, // (#501: 5000 and 7000, were 4000 and 6000: a side that lost its first fight has an army again before the next one)
  // money a second at RULES.matchTime (10:00) and after; the rate grows in a straight line from `income` (issue #90, owner 10 December 2026: "slowly rising to the end of the game"; src/sim/money.js incomeAt).
  startMoney: 300000, // money per side at the start (issue #297: 300K)
  // #170: the Bison 220K (was 250K), a little over two Jackals.
  cost: { light: 100000, heavy: 220000, buggy: 60000, mortar: 80000, lynx: 90000, artillery: 450000, howitzer: 200000, breaker: 300000, airdefence: 150000, dragonfly: 300000, // the Mantis: 150K since #379 (was 250K): less than the drone or the rocket truck it stops
    atgm: 120000, // the Viper (#262)
    uav: 200000, // the Kestrel (#263)
    laser: 60000, // the Gecko (#349)
    bomber: 200000, // the Condor (#375), one drone aboard; a new drone: bomber.droneCost
    radar: 180000, // the Owl (#390)
    raider: 70000, // the Fox (#429)
    picket: 70000, // the Armadillo (#431)
    superheavy: 400000, // the Bear (#433)
  }, // the price of a tank (the Scorpion: owner, 9 December 2026, dearer: 450K from 300K, see tools/ai/teacher.mjs)
  unitCap: 15, // live tanks plus queued units a side may have at most
  // The build queue (t33; src/sim/build.js): a bought unit is queued, built one at a time, then drives out of the base.
  buildTime: { light: 5, heavy: 9, buggy: 3, mortar: 4, lynx: 5, artillery: 12, howitzer: 8, breaker: 13, airdefence: 9, dragonfly: 9, atgm: 5, // issue #297: 0.6 times the old times, whole seconds
    uav: 8, // the Kestrel (#263)
    laser: 3, // the Gecko (#349)
    bomber: 8, // the Condor (#375)
    radar: 7, // the Owl (#390)
    raider: 4, // the Fox (#429)
    picket: 4, // the Armadillo (#431)
    superheavy: 30, // the Bear (#433): the largest tank takes the longest; with a Plant to build first it is on the field at 1:48 at the earliest (tools/bear_trials.mjs opening)
  }, // seconds to build one unit of a kind
  buildQueueMax: 5, // units a building may have in its queue (being built or waiting to be built) at most: each building its own
  doorTime: 1, // seconds the garage door takes to open, and to close
  exitSpeed: 6, // m/s a finished unit rolls out of the bay and across the apron
  // Fog of war (t37; src/sim/vision.js): a side sees metres round its own live tanks and finished buildings; enemy tanks outside that are not shown (the server does not send them).
  vision: { light: 70, heavy: 55, buggy: 85, mortar: 40, lynx: 60, artillery: 30, howitzer: 45, breaker: 45, airdefence: 40, hq: 80, extWheeled: 40, extTracked: 40, plant: 30, gunTurret: 50, rocketTurret: 60, dragonfly: 70, airbase: 40,
    atgm: 50, // the Viper (#262)
    uav: 40, // the Kestrel (#263)
    laser: 50, // the Gecko (#349)
    bomber: 40, // the Condor (#375); its drone sees nothing
    radar: 40, // the Owl (#390): what it sees itself; its beam: radar.radius
    raider: 60, // the Fox (#429)
    picket: 55, // the Armadillo (#431): past its range, so it finds its own targets
    superheavy: 50, // the Bear (#433): as far as its gun, so on open ground it does not shoot a unit of ordinary stealth that its side cannot see
  },
  // Experience ranks (issue #169, part of #159; src/sim/rank.js): a unit that destroyed at.1 x its own price (RULES.cost) in value
  // (units at their price, buildings at their cost, the HQ at rank.hqValue; the last hit counts) reaches rank 1, at.2 x rank 2,
  // at.3 x rank 3. Per rank its hit chance is times `hit` and its reload times `reload`. #170 set 1.1 and 0.92 (wiki
  // Research-2026-12-12-unit-balance); the HQ counts 300K (was 1M), so an HQ kill gives a Bison rank 1 and
  // a Jackal rank 2, not rank 3 at once.
  rank: { at: { 1: 1, 2: 2, 3: 4 }, hqValue: 300000, hit: 1.1, reload: 0.92 },
  abandonTime: 120, // seconds with both players gone before a match ends
  // The computer player's difficulty (issue #298, src/sim/bot_macro.js): `think` and `macro` seconds between two thinks and two macro decisions
  // (its reaction), `firstStrike` the match second of its first attack at the earliest, `groupFirst` and `groupLast` the fighting units of its first and its later attacks (growing over bot_macro.js GROUP_AT), `sloppy` the share of focus
  // fire on another enemy in range than the weakest, `notice` the chance per think of pulling a badly hurt unit back, `skip` the chance per think
  // of a moment of inattention, `guard` 1: it defends against an enemy seen near its HQ before the first hit.
  bot: {
    easy: { firstStrike: 100, think: 2.2, macro: 4, groupFirst: 2, groupLast: 3, sloppy: 0.6, notice: 0.25, skip: 0.25, guard: 0 },
    normal: { firstStrike: 80, think: 1, macro: 1.5, groupFirst: 3, groupLast: 6, sloppy: 0.2, notice: 0.65, skip: 0.08, guard: 0 },
    hard: { firstStrike: 75, think: 0.6, macro: 1, groupFirst: 4, groupLast: 7, sloppy: 0.05, notice: 0.9, skip: 0.02, guard: 1 },
  },
  // The computer that stands in for a person nobody found (issue #501): easy up to the player's rank `easyTo`, normal up to `normalTo`, hard above it.
  standIn: { easyTo: 3, normalTo: 9 },
  // What the computer buys (issue #501; bot_macro.js buyChoice): the share of its army each unit of its loadout should be (0: only a rule of its own buys it).
  // Before each battle it draws its own taste, between 1 / botTaste and botTaste times these, so two battles are not alike.
  botMix: { light: 3, heavy: 1.5, buggy: 1, mortar: 1, lynx: 3, artillery: 0, howitzer: 0.5, breaker: 0.5, airdefence: 0, atgm: 0.5, uav: 0.5, laser: 0.75, bomber: 0, radar: 0, raider: 0, picket: 0.25, superheavy: 0 },
  botTaste: 2,
};

/**
 * The scale of every money amount in RULES (issue #32): 1000 since the money went x1000 (100K for a Jackal). A published diff and a
 * game-log record carry it, so a diff stored on the old scale (no marker: 1) is migrated (rules_diff.js migrateDiff) and charts never mix scales.
 */
export const MONEY_SCALE = 1000;

/** The body radius of a tank kind, metres. */
export const bodyRadiusOf = (kind) => RULES[kind].bodyRadius;

/** The damage slow-down and reload penalty of a tank kind: its own field, else the global rule (issue #163). */
export const damageSlowOf = (kind) => RULES[kind].damageSlow ?? RULES.damageSlow;
export const damageReloadOf = (kind) => RULES[kind].damageReload ?? RULES.damageReload;
/** The share of its splash own units take, for a shell of unit `kind`: its own field, else the global rule (issue #164). Turrets and the HQ: the global. */
export const splashFriendlyOf = (kind) => RULES[kind]?.splashFriendly ?? RULES.splashFriendly;
/** The damage factor of weapon type `weapon` on armour class `armour` (RULES.damageTable; 1 for none, e.g. a shell made without a weapon). */
export const damageFactor = (weapon, armour) => RULES.damageTable[weapon]?.[armour] ?? 1;

/** The hit chance numbers of a kind (issue #165): the gun's accuracy at the muzzle, its falloff over the range, the share kept at top speed, the size as a target. A turret or the HQ launcher has none: today's formula. */
export const accuracyOf = (kind) => RULES[kind]?.accuracy ?? 0.95;
export const accuracyFalloffOf = (kind) => RULES[kind]?.accuracyFalloff ?? 0.5;
export const moveFireOf = (kind) => RULES[kind]?.moveFire ?? 1;
export const sizeOf = (kind) => RULES[kind]?.size ?? 1;
/** How much a fast target spoils this kind's shots (issue #341): its own `dodge`, else the global RULES.movingDodge (only the Viper's missile has one). */
export const dodgeOf = (kind) => RULES[kind]?.dodge ?? RULES.movingDodge;
/** Shots per burst and the gap between them (issue #166); a turret or the HQ launcher has no kind rule and fires single shots. */
export const salvoOf = (kind) => RULES[kind]?.salvo ?? 1;
export const salvoGapOf = (kind) => RULES[kind]?.salvoGap ?? 0.25;
/** At most this many units of `kind` a side may have, alive, queued or driving out: its RULES `max` (the Armadillo, #431: in /admin), else its KINDS max, else no limit but unitCap. */
export const maxOf = (kind) => RULES[kind]?.max ?? KINDS[kind]?.max ?? Infinity;
/** The rockets in a Fox's launcher (issue #429): what a running burst still has to fire, none while it reloads, else all. */
export const tubesOf = (t) => t.aboard ?? (t.burst ? t.burst.left : t.reload > 0 ? 0 : salvoOf(t.kind)); // `aboard`: as sent to a page or remembered; nothing known: loaded
// Issue #167: the factor on an enemy's vision radius at which this kind is seen (1 = as today), and the seconds a shot reveals it (0 = none).
export const stealthOf = (kind) => RULES[kind]?.stealth ?? 1;
/** The same for one unit (or a fog-memory ghost) as it stands now: a set-up Viper (issue #262, deploy 2) its kind's hiddenStealth, else stealthOf. */
export const stealthOfUnit = (t) => (t?.deploy === 2 && RULES[t.kind]?.hiddenStealth !== undefined ? RULES[t.kind].hiddenStealth : stealthOf(t?.kind));
export const revealTimeOf = (kind) => RULES[kind]?.revealTime ?? 0;
/** The open-ground top speed of a tank kind, m/s: the ground speed of grass times its speedFactor (what dodgeSpeed is for the Jackal). A rough top speed, as dodgeSpeed is for a target: on mud, damaged or uphill the moveFire penalty is smaller, on a road (9 m/s) the share clamps at 1. */
export const topSpeedOf = (kind) => GROUND_SPEED.grass * RULES[kind].speedFactor;

/** How hurt a tank of `kind` with `hp` is: 0 unhurt, 1 on its last hit point (clamped). */
export function hurtShare(kind, hp) {
  const max = RULES[kind]?.hp;
  return max > 0 ? Math.min(1, Math.max(0, 1 - hp / max)) : 0;
}
/** Metres from the first edge of a Vulture's strip (issue #437) to its last. Here, so the hangar can say it without the battle's code. */
export const stripLength = (rule = RULES.airstrike) => (rule.bombs - 1) * rule.gap + 2 * rule.blastRadius;
