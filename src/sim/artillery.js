// The Scorpion (story 01; owner, 8 December 2026; support unit, issue #231: owner, 17 December 2026): rocket artillery that supports the
// front from behind it. Pure JavaScript (no DOM, no Three.js), part of the match's step (match.js, combat.js), so the server and the
// page run the same rules. The numbers are RULES.artillery (rules.js).
//
// It takes no attack order and no aim: combat.js hasGun is false for a kinds.js `manual` kind, so every gun's auto-aim, soft pick,
// attack and the bot's combat lists skip it. It fires only deployed, by itself (autoAim, at most every AUTO_EVERY s: autoPoint), at
// the positions of the enemy units and buildings (the base, turrets, Plants) its side sees now (vision.js seesTank / visibleTo: no fog
// memory), on the island and between minRange and range from it. The base is one of them (issue #385): worth one HQ, wherever a blast touches it, and each part of it
// (the HQ, a hall) that its side sees now is a place to aim at (foeBase); the pick is the HQ's id, with the hall it goes for in `part`.
// The rockets are slow (flightTime: about 3.5 s at 150 m) and land where the target was at launch (no lead), so a target counts for
// where it can be when they land. The value of a point is the sum, over the seen enemies, of their value times the blast falloff
// (1 - r / splash) times the damage table's factor of its weapon on their armour (issue #164), where r is the enemy's distance to
// the point plus its current speed times the flight time (0 beyond `splash`: a fast driver counts for nothing, a standing one
// for all its value). The value is a unit's price (RULES.cost[kind]) or a building's cost times buildingShare (what its blast does to
// it), the HQ RULES.artillery.hqValue times buildingShare. With the kind's friendly splash share above 0 (splashFriendlyOf) the own
// units near the point count against it the same way, times that share. A point that scores 0 or less is never picked: with only fast
// drivers in range it holds its fire and its volley ready (autoPick.wait 'fast'; 'none': nothing in range). The highest score
// wins; on a tie the nearest, then the lowest id. No match.rng draw: pure. While it reloads the pod pre-aims at the current best; once
// loaded the pick made then is kept until the volley starts (picked again before every volley, without swinging between near-tied
// targets) unless it dies, leaves the band or sight, or its value falls to 0 at the next look.
//
// Deploy (fields on the tank, createTank in drive.js for a manual kind): `deploy` 0 packed, 1 deploying, 2 deployed, 3 folding, and
// `unfold` 0..1 (0 packed, 1 deployed; the view swings the legs out over the first part, then raises the pod). It fires only when
// deployed. [Deploy] (orderDeploy) on a packed unit stops it (stopSoon) and, once it stands (no route, speed 0), it
// unfolds over deployTime s. A route while deploying or deployed (a move order, a repair trip, a yield, leaving blocked ground)
// folds it first over foldTime s (a half-done unfold folds back from where it got to) and drops the rest
// of a volley; it drives once packed. [Fold] (orderDeploy off) folds it where it stands. While not packed it does not drive
// (stepDeploy: the step skips stepDrive and keeps its prev pose current). A move order (match.js endOrders) also drops the wish to deploy.
// Events: {type: 'deploy', id, side, x, z, on} when it starts to unfold (on true) or to fold (false) (vision.js: own side, or where
// the enemy sees it).
//
// Firing (stepArtillery, from combat.js stepCombat in match.tanks order): the reload counts down; the pod (the turret) turns at
// turretRate to its aim point (the auto pick once deployed; a volley's point while it runs), else holds, and back to rest (heading + PI: the pod lies facing back over the bed) while packed or folding.
// Deployed, loaded, with an aim point and the pod aimed within AIM_TOLERANCE: a volley starts at that point, volleySize rockets
// (RULES.artillery.salvo), salvoGap s apart, the first at once.
// The enemy sees the launcher for revealTime s from the start of each volley (`revealUntil`, vision.js seesTank). After the last
// rocket (or a volley cut short by a fold) the reload starts: reload x (1 + damageReload x hurt) x (1 +- reloadJitter).
// A rocket (fireRocket): a shell from the muzzle (muzzleForward along the pod, muzzleHeight up) to a point drawn within
// spreadBase + spreadPerM x d metres of the aim point (d from the launcher), uniform over that disc; on the water surface where the
// ground there is below WATER_LEVEL. It flies an arc `arc` x its length high at shellSpeed along the curve. It is never aimed at a
// unit (`hit` false, `target` null): land() blasts its splash round the landing point (combat.js blast: damage x splashShare at the
// centre, 0 at the edge, buildings buildingShare of it), so the scatter is its hit draw, also against buildings.
// Rng (match.rng, in match.tanks order inside stepCombat): exactly two draws per rocket (the angle, then the distance), and one at
// the end of every volley (the reload jitter, also for a volley cut short; that one is drawn in stepDeploy, before the combat step).
// The target choice draws nothing.
// Stats: `volleys` per side when one starts; `artyDamage` (combat.js land(): what its rockets' blasts took off units and buildings).

import { RULES, damageFactor, damageReloadOf, hurtShare, revealTimeOf, salvoGapOf, salvoOf, splashFriendlyOf, stealthOfUnit } from './rules.js';
import { armourOf, weaponOf } from './kinds.js';
import { SIM_DT, turnTurret } from './drive.js';
export { orderDeploy, dropDeployWish, stepDeploy } from './deploy.js'; // the legs and the pod: shared with the Mantis (issue #246)
import { sampleHeight } from '../world/level.js';
import { WATER_LEVEL } from '../world/navgrid.js';
import { arcLength } from './combat.js';
import { nearSight, seesTank, visibleTo } from './vision.js';
import { targetOf } from './hq.js';
import { isBuildingId, isExtension, partsOf } from './structures.js';
import { rankReload, valueOf } from './rank.js';

export const AIM_TOLERANCE = 0.05; // rad; the pod points this close to the fire point to launch (as combat.js)
export const AUTO_EVERY = 0.25; // s between two auto-fire picks (as combat.js SIGHT_EVERY): the line-of-sight tests are dear
const EPS = 1e-6;

/** The rockets in a volley of `side`'s Scorpions: RULES.artillery.salvo (the Rocket rack went with the Workshop, issue #295). */
export function volleySize(match, side) {
  return salvoOf('artillery');
}

/** The rocket spread in metres at distance `d` from the launcher. */
export const spreadAt = (d, rule = RULES.artillery) => rule.spreadBase + rule.spreadPerM * d;

/** True when (x, z) is a finite point inside the level's rectangle (the island; static data only). */
export function onIsland(level, x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (!Number.isFinite(level?.minX)) return true; // a test level without bounds
  return x >= level.minX && x <= level.minX + level.width && z >= level.minZ && z <= level.minZ + level.depth;
}

/** Whether `side` sees the unit or building `o` now (no fog memory). */
const seen = (match, side, o) => (isBuildingId(o.id) ? visibleTo(match, side, o.x, o.z) : seesTank(match, side, o));

/** Whether (x, z) lies between minRange and range from `from` (a Scorpion, or a spot of the bot's). */
function inBandFrom(rule, from, x, z) {
  const d = Math.hypot(x - from.x, z - from.z);
  return d >= rule.minRange && d <= rule.range;
}
const inBand = (t, x, z) => inBandFrom(RULES[t.kind], t, x, z);

/** The time in the air of a rocket over `d` metres (flat ground): its arc over shellSpeed. About 3.5 s at 150 m with today's numbers. */
export function flightTime(d, rule = RULES.artillery) {
  return arcLength({ x: 0, y: 0, z: 0 }, { x: d, y: 0, z: 0 }, rule.arc * d) / rule.shellSpeed;
}

/**
 * What `o` is worth in a blast centred `d` m from it, for a rocket that flies `flight` s: its value times the falloff over where it can be
 * when the rocket lands (d + its speed x flight), times the damage table's factor; 0 beyond `splash`. A building is worth its cost times
 * buildingShare (what the blast does to it), the HQ hqValue times that.
 */
function hurtAt(o, d, rule, weapon, flight) {
  const r = d + Math.abs(o.speed ?? 0) * flight;
  if (r >= rule.splash) return 0;
  const building = isBuildingId(o.id);
  return (o.kind === 'hq' ? rule.hqValue : valueOf(o)) * (building ? rule.buildingShare : 1) * (1 - r / rule.splash) * damageFactor(weapon, building ? 'building' : armourOf(o.kind));
}

/**
 * Adds the standing buildings of side `foe` for which `seen(building)` holds to the list `out`: each itself, an HQ with halls (issue #385) as one target {id, kind, side, x, z, parts}
 * with those `parts` of the base for which it holds as its places. A hall is never in it by itself.
 */
export function addBuildings(out, match, foe, seen) {
  for (const b of match.structures ?? []) {
    if (b.side !== foe || b.hp <= 0 || b.ruin || isExtension(b.kind)) continue; // a hall comes with its HQ
    const all = partsOf(match, b), parts = all.filter(seen);
    if (parts.length) out.push(all.length === 1 ? b : { id: b.id, kind: b.kind, side: b.side, x: parts[0].x, z: parts[0].z, parts });
  }
  return out;
}

/** Metres from point `p` to enemy `o` of the lists: to its place, of a base the nearest of its places. */
function distanceTo(o, p) {
  if (!o.parts) return Math.hypot(o.x - p.x, o.z - p.z);
  let d = Infinity;
  for (const k of o.parts) d = Math.min(d, Math.hypot(k.x - p.x, k.z - p.z));
  return d;
}

/**
 * The value of aiming at a point p, for a launcher of `kind` at `from`: the sum over `enemies` (seen units and buildings, addBuildings) of hurtAt,
 * minus `friendly` x the same for the `own` units (only with its friendly share above 0, see the header). No rng.
 */
export function aimScorer(kind, from, enemies, own = []) {
  const rule = RULES[kind], weapon = weaponOf(kind), friendly = splashFriendlyOf(kind), splash = rule.splash;
  return (p) => {
    const flight = flightTime(Math.hypot(p.x - from.x, p.z - from.z), rule);
    let sum = 0;
    for (const o of enemies) {
      const d = distanceTo(o, p);
      if (d < splash) sum += hurtAt(o, d, rule, weapon, flight);
    }
    for (const o of own) {
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (d < splash) sum -= friendly * hurtAt(o, d, rule, weapon, 0);
    }
    return sum;
  };
}

/**
 * The best aim point of a launcher of `kind` (side `side`) at `from` among the seen enemy units and buildings `enemies`: {x, z, id, part,
 * score} of the one whose position scores highest (above 0; `part`: the hall of the base `id` it is on, else null), or null. `band` is {n, scored}: the count of those inside minRange..range,
 * and how many of them scored above 0 (the options line says why it is quiet). Pure and deterministic. The bot reuses it for the spot
 * it drives its Scorpion to.
 */
export function bestAim(match, kind, from, enemies, own = [], band = null) {
  const rule = RULES[kind], scoreAt = aimScorer(kind, from, enemies, own);
  let best = null, place = null, bestScore = 0, bestD = 0;
  for (const o of enemies) for (const p of o.parts ?? [o]) {
    if (!inBandFrom(rule, from, p.x, p.z) || !onIsland(match.level, p.x, p.z)) continue;
    if (band) band.n++;
    const score = scoreAt(p);
    if (score <= 0) continue; // nothing to gain there (a driver too fast, a table factor of 0, or more own value than enemy value in the blast)
    if (band) band.scored++;
    const d = Math.hypot(p.x - from.x, p.z - from.z);
    if (!best || score > bestScore || (score === bestScore && (d < bestD || (d === bestD && o.id < best.id)))) { best = o; place = p; bestScore = score; bestD = d; }
  }
  return best ? { x: place.x, z: place.z, id: best.id, part: isExtension(place.kind) ? place.id : null, score: bestScore } : null;
}

/**
 * What auto-fire weighs for Scorpion `t` now: `enemies` the seen enemy units and buildings that can be an aim point or lie in a blast
 * round one, and `own` the own units a blast may reach (only with a friendly share above 0). Line-of-sight tests: dear.
 */
function aimScene(match, t) {
  const rule = RULES[t.kind], side = t.side, foe = 1 - side, splash = rule.splash;
  const lo = Math.max(0, rule.minRange - splash), hi = rule.range + splash; // only these can be an aim point or lie in a blast round one
  // Cheap tests before the line-of-sight raycasts (this runs every step while it is deployed and loaded): the distance band, then
  // whether any own viewer has it within its radius (vision.js nearSight; a Scorpion revealed by its volley is seen without one).
  const near = (o, scale = 1) => { const d = Math.hypot(o.x - t.x, o.z - t.z); return d >= lo && d <= hi && (o.revealUntil > match.time || nearSight(match, side, o.x, o.z, 0, scale)); };
  const enemies = [];
  for (const o of match.tanks) if (o.side === foe && o.hp > 0 && !(o.exit && !o.exit.arrived) && !(o.mode === 'air') && near(o, stealthOfUnit(o)) && seesTank(match, side, o)) enemies.push(o); // a unit at its stealth (#167); never a flying one (issue #265)
  addBuildings(enemies, match, foe, (b) => near(b) && visibleTo(match, side, b.x, b.z));
  const own = [];
  if (splashFriendlyOf(t.kind) > 0) for (const o of match.tanks) if (o.side === side && o.hp > 0 && !(o.exit && !o.exit.arrived)) { const d = Math.hypot(o.x - t.x, o.z - t.z); if (d >= lo && d <= hi) own.push(o); }
  return { enemies, own, score: aimScorer(t.kind, t, enemies, own) };
}

/**
 * Auto-fire's aim point for Scorpion `t` now (see the header): {x, z, id, part, score} of the seen enemy unit or building whose position
 * scores highest (above 0), or null with none worth a volley. Pure and deterministic (no rng): the server and the sandbox pick the same.
 */
export function autoAim(match, t, scene = aimScene(match, t), band = null) {
  return bestAim(match, t.kind, t, scene.enemies, scene.own, band);
}

/** False when a kept auto pick `o` would now hurt more own value than enemy value (own units walked into its blast); true with friendly share 0. */
function stillWorth(match, t, o) {
  if (!(splashFriendlyOf(t.kind) > 0)) return true; // nothing changes without friendly splash (and no extra sight tests)
  return aimScene(match, t).score(o) > 0;
}

/** Why a deployed Scorpion holds its fire: 'none' (nothing in range), 'fast' (only fast drivers in range), else null (it has a target, reloads or is not deployed). */
export const waitOf = (t) => (t.deploy === 2 && !t.volley && t.autoPick?.id === null ? t.autoPick.wait : null);

/**
 * Auto-fire's point for `t` now (see the header), or null. The pick (autoAim, line-of-sight tests) runs at most every AUTO_EVERY s;
 * between picks the chosen target's live position is used while it stands in the band. While it reloads the pod pre-aims at the
 * current best; once loaded the pick is kept until the volley starts unless it is no longer valid (dead, out of the band, unseen, or
 * worth 0 at a look), so the pod does not swing between near-tied targets. `t.autoPick` {id (null: nothing worth a volley), part (the hall of the base `id` it
 * aims at, else null), next (match time of the next pick), loaded, wait (with id null: 'none' nothing in range, 'fast' only fast drivers in range)}:
 * undefined when none was made yet (combat.js manualBusy reads it). No rng: pure and deterministic.
 */
function autoPoint(match, t) {
  const c = t.autoPick, loaded = t.reload <= EPS;
  const placeOf = ({ id, part }) => { const o = targetOf(match, id); return o && part !== null ? partsOf(match, o).find((p) => p.id === part) ?? null : o; }; // what stands where it aims
  let o = c && c.id !== null ? placeOf(c) : null;
  if (o && !inBand(t, o.x, o.z)) o = null;
  if (o && !stillWorth(match, t, o)) o = null; // friendly splash: own units came into the blast since the pick, so pick again (issue #164)
  if (c && match.time < c.next && (o || c.id === null)) return o; // between picks
  const scene = aimScene(match, t);
  if (o && c.loaded && seen(match, t.side, o) && scene.score(o) > 0) { c.next = match.time + AUTO_EVERY; return o; } // loaded: keep a valid pick
  const band = { n: 0, scored: 0 }, p = autoAim(match, t, scene, band);
  t.autoPick = { id: p?.id ?? null, part: p?.part ?? null, next: match.time + AUTO_EVERY, loaded, wait: p ? null : band.n > 0 ? 'fast' : 'none' };
  return p ? placeOf(p) : null;
}

/** The reload after a volley (one rng draw), as a gun's (combat.js fireShell). */
export function endVolley(match, t) {
  const rule = RULES[t.kind];
  t.volley = null;
  t.reload = rule.reload * (1 + damageReloadOf(t.kind) * hurtShare(t.kind, t.hp)) * rankReload(t) * (1 + (match.rng() * 2 - 1) * RULES.reloadJitter); // rankReload: issue #169
}

/** One step of a manual unit's pod and volley (combat.js stepCombat, in match.tanks order; see the header). */
export function stepArtillery(match, t) {
  const rule = RULES[t.kind];
  t.reload = Math.max(0, t.reload - SIM_DT);
  if (t.volley) stepVolley(match, t, rule);
  let at = t.volley;
  if (!at && (t.deploy === 1 || t.deploy === 2)) {
    if (t.deploy === 2) at = autoPoint(match, t); // also while it reloads: the pod pre-aims
  }
  const want = at ? Math.atan2(at.z - t.z, at.x - t.x) : t.deploy === 0 || t.deploy === 3 ? t.heading + Math.PI : t.turret;
  const left = turnTurret(t, Math.atan2(Math.sin(want), Math.cos(want)), rule.turretRate);
  if (!t.volley && at && t.deploy === 2 && t.reload <= EPS && left <= AIM_TOLERANCE) {
    if (!seen(match, t.side, at)) { t.autoPick.next = 0; return; } // the kept auto pick went into the fog since the last pick: pick again
    t.autoPick = undefined; // the next volley gets a fresh pick
    t.volley = { left: volleySize(match, t.side), next: 0, x: at.x, z: at.z };
    t.revealUntil = match.time + SIM_DT + revealTimeOf(t.kind);
    if (match.stats) match.stats[t.side].volleys = (match.stats[t.side].volleys ?? 0) + 1;
    stepVolley(match, t, rule, false);
  }
}

/** Fires the rockets of `t`'s volley that are due (`tick`: count this step's SIM_DT off first). */
function stepVolley(match, t, rule, tick = true) {
  const v = t.volley;
  if (tick) v.next -= SIM_DT;
  while (v.left > 0 && v.next <= EPS) {
    fireRocket(match, t, v, rule);
    v.left--;
    v.next += salvoGapOf('artillery');
  }
  if (v.left <= 0) endVolley(match, t);
}

/** One rocket from `t` at the aim point `p` (two rng draws: see the header). Returns the shell. */
export function fireRocket(match, t, p, rule = RULES[t.kind]) {
  const { level } = match;
  const d = Math.hypot(p.x - t.x, p.z - t.z);
  const angle = match.rng() * 2 * Math.PI, r = spreadAt(d, rule) * Math.sqrt(match.rng());
  const x = p.x + Math.cos(angle) * r, z = p.z + Math.sin(angle) * r;
  const g = sampleHeight(level, x, z);
  const to = { x, y: g < WATER_LEVEL ? 0 : g, z };
  const from = {
    x: t.x + Math.cos(t.turret) * rule.muzzleForward,
    y: sampleHeight(level, t.x, t.z) + rule.muzzleHeight,
    z: t.z + Math.sin(t.turret) * rule.muzzleForward,
  };
  const arc = rule.arc * Math.hypot(to.x - from.x, to.z - from.z);
  const flight = arcLength(from, to, arc) / rule.shellSpeed;
  const shell = { id: match.nextId++, from, to, t0: match.time + SIM_DT, flight, hit: false, shooter: t.id, target: null, damage: rule.damage, crater: rule.crater, arc, splash: rule.splash, splashShare: rule.splashShare, buildingShare: rule.buildingShare, weapon: weaponOf(t.kind), friendly: splashFriendlyOf(t.kind), side: t.side, arty: true };
  match.shells.push(shell);
  match.events.push({ type: 'shot', id: t.id, shell: shell.id, target: null, x: from.x, y: from.y, z: from.z, to: { ...to }, flight, arc });
  return shell;
}
