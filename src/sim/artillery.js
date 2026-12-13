// The Scorpion (story 01; owner, 8 December 2026; auto-fire, issue #160: owner, 12 December 2026): rocket artillery. Pure JavaScript
// (no DOM, no Three.js), part of the match's step (match.js, combat.js), so the server and the page run the same rules. The numbers
// are RULES.artillery (rules.js).
//
// It takes no attack order (combat.js hasGun is false for a kinds.js `manual` kind, so every gun's auto-aim, soft pick, attack and the
// bot's combat lists skip it). It fires only deployed, by itself or at its manual target:
// - Auto-fire (t.fire null): deployed, it picks the aim point (autoAim, at most every AUTO_EVERY s: autoPoint) among the positions of the enemy
//   units and buildings (HQ, Workshop, turrets) its side sees now (vision.js seesTank / visibleTo: no fog memory), on the island and
//   between minRange and range from it. A point's score is the sum, over the seen enemies within `splash` m of it, of their price
//   (RULES.cost[kind], a building's RULES.structure[kind].cost, the HQ RULES.artillery.hqValue) times the blast falloff (1 - d /
//   splash, centre to centre) times the damage table's factor of its weapon on their armour (issue #164). With the kind's friendly
//   splash share above 0 (splashFriendlyOf) the own units near the point count against it the same way, times that share, and a point
//   that scores 0 or less is never picked (nor one a damage factor of 0 makes worthless): it does not shell its own line for less than
//   it hurts the enemy. A kept pick is scored again every step while that share is above 0, and dropped (picked again) at 0 or less.
//   The highest score wins; on a tie the nearest, then the lowest id. No match.rng draw: pure. While it
//   reloads the pod pre-aims at the current best; once loaded the pick made then is kept until the volley starts unless it dies,
//   leaves the band or sight (picked again before every volley, without swinging between near-tied targets).
// - A manual target (orderFire): `t.fire` {x, z} a ground point, or {id, kind} an enemy unit or building (each volley aims at its
//   position at launch, no lead). It holds across volleys until the target is destroyed, is no longer seen (a ground point: fogged),
//   leaves minRange..range, the player taps [Auto] (orderAutoFire), it folds or gets a move order. Then it goes back to auto-fire.
//   The order is checked as before: the point (or the target's position) on the island (inside the level's rectangle), at least
//   minRange and at most range metres away, and only where its side sees right now (owner, 9 December 2026: scout it first, with a
//   Hare for instance). Refused 'fog' otherwise, also for a target id that is unknown, dead, own or unseen: a refusal tells nothing
//   the player does not already know (the level's bounds, its own vision, its unit's place).
//   A manual target lost to the fog (its ground point or its unit no longer seen) is dropped with the event {type: 'fireLost', id,
//   side, x, z} (a unit's: where its side last saw it) and one destroyed or out of range with {type: 'fireEnded', id, side, reason}
//   (no position), both to its side only (vision.js). A volley already started fires all its rockets at its point.
//
// Deploy (fields on the tank, createTank in drive.js for a manual kind): `deploy` 0 packed, 1 deploying, 2 deployed, 3 folding, and
// `unfold` 0..1 (0 packed, 1 deployed; the view swings the legs out over the first part, then raises the pod). It fires only when
// deployed. A fire order (or [Deploy], orderDeploy) on a packed unit stops it (stopSoon) and, once it stands (no route, speed 0), it
// unfolds over deployTime s. A route while deploying or deployed (a move order, a repair trip, a yield, leaving blocked ground)
// folds it first over foldTime s (a half-done unfold folds back from where it got to) and drops the manual target and the rest
// of a volley; it drives once packed. [Fold] (orderDeploy off) folds it where it stands. While not packed it does not drive
// (stepDeploy: the step skips stepDrive and keeps its prev pose current). A move order (match.js endOrders) also drops the target.
// Events: {type: 'deploy', id, side, x, z, on} when it starts to unfold (on true) or to fold (false) (vision.js: own side, or where
// the enemy sees it).
//
// Firing (stepArtillery, from combat.js stepCombat in match.tanks order): the reload counts down; the pod (the turret) turns at
// turretRate to its aim point (the manual target while deploying or deployed; the auto pick once deployed and loaded; a volley's
// point while it runs), else holds, and back to rest (heading + PI: the pod lies facing back over the bed) while packed or folding.
// Deployed, loaded, with an aim point and the pod aimed within AIM_TOLERANCE: a volley starts at that point, volleySize rockets
// (RULES.artillery.salvo; rackVolley with the side's Workshop at level 3, the Rocket rack), salvoGap s apart, the first at once.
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

import { RULES, damageFactor, damageReloadOf, hurtShare, revealTimeOf, salvoGapOf, salvoOf, splashFriendlyOf, stealthOf } from './rules.js';
import { armourOf, isManual, weaponOf } from './kinds.js';
import { SIM_DT, stopSoon, turnTurret } from './drive.js';
import { sampleHeight } from '../world/level.js';
import { WATER_LEVEL } from '../world/navgrid.js';
import { workshopLevel } from './structures.js';
import { arcLength } from './combat.js';
import { nearSight, seesTank, visibleTo } from './vision.js';
import { targetOf } from './hq.js';
import { isBuildingId } from './structures.js';

export const AIM_TOLERANCE = 0.05; // rad; the pod points this close to the fire point to launch (as combat.js)
export const AUTO_EVERY = 0.25; // s between two auto-fire picks (as combat.js SIGHT_EVERY): the line-of-sight tests are dear
const EPS = 1e-6;

/** The rockets in a volley of `side`'s Scorpions now: RULES.artillery.salvo, rackVolley once its Workshop has the Rocket rack (level 3). */
export function volleySize(match, side) {
  const rule = RULES.artillery;
  return workshopLevel(match, side) >= 3 ? rule.rackVolley : salvoOf('artillery');
}

/** The fire order's spread in metres at distance `d` from the launcher. */
export const spreadAt = (d, rule = RULES.artillery) => rule.spreadBase + rule.spreadPerM * d;

/** The side's live manual units among `ids` that take an order (not driving out of a door), without repeats. */
function ownManual(match, side, ids) {
  const out = [];
  if (!Array.isArray(ids)) return out;
  for (const id of ids) {
    const t = match.tanks.find((k) => k.id === id);
    if (t && t.side === side && t.hp > 0 && isManual(t.kind) && !(t.exit && !t.exit.arrived) && !out.includes(t)) out.push(t);
  }
  return out;
}

/** True when (x, z) is a finite point inside the level's rectangle (the island; static data only). */
export function onIsland(level, x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (!Number.isFinite(level?.minX)) return true; // a test level without bounds
  return x >= level.minX && x <= level.minX + level.width && z >= level.minZ && z <= level.minZ + level.depth;
}

/**
 * The side's Scorpions `ids` take a manual target (see the header): the ground point (x, z), or with `target` (an id) that enemy unit or
 * building (x and z are then ignored). {ok: true, ids} for those that took it, or {ok: false, reason}: 'ended' once there is a result,
 * 'invalid' with no live own Scorpion among the ids, 'island' for a point off the island, 'fog' for a point its side does not see right
 * now (and for a target id that is not a live, seen enemy), 'range' when the point is inside minRange (or beyond range) of every one of
 * them. A packed one stops and unfolds first; a new target replaces the old one (not a volley already flying). Nothing changes on a
 * refusal.
 */
export function orderFire(match, side, ids, x, z, target = null) {
  if (match.result) return { ok: false, reason: 'ended' };
  const units = ownManual(match, side, ids);
  if (!units.length) return { ok: false, reason: 'invalid' };
  let fire;
  if (target !== null && target !== undefined) {
    const o = targetOf(match, target);
    if (!o || o.side !== 1 - side || !seen(match, side, o)) return { ok: false, reason: 'fog' };
    x = o.x; z = o.z; fire = { id: o.id, kind: o.kind, seen: { x, z } }; // seen: where its side last saw it (the 'fireLost' point)
  } else {
    if (!onIsland(match.level, x, z)) return { ok: false, reason: 'island' };
    if (!visibleTo(match, side, x, z)) return { ok: false, reason: 'fog' }; // owner, 9 December 2026: only where there is no fog of war
    fire = { x, z };
  }
  const took = [];
  for (const t of units) {
    if (!inBand(t, x, z)) continue;
    t.fire = { ...fire };
    if (t.repair) t.repair = null; // a fire order ends a trip to the repair door, as an attack order does
    if (t.deploy === 0 || t.deploy === 3) { t.wantDeploy = true; stopSoon(match.nav, t); }
    took.push(t.id);
  }
  return took.length ? { ok: true, ids: took } : { ok: false, reason: 'range' };
}

/** [Auto] (issue #160): the side's Scorpions `ids` drop their manual target and pick by themselves again. {ok} as orderDeploy. */
export function orderAutoFire(match, side, ids) {
  if (match.result) return { ok: false, reason: 'ended' };
  const units = ownManual(match, side, ids);
  if (!units.length) return { ok: false, reason: 'invalid' };
  for (const t of units) { t.fire = null; t.autoPick = undefined; } // the auto pick starts afresh
  return { ok: true };
}

/** Whether `side` sees the unit or building `o` now (no fog memory). */
const seen = (match, side, o) => (isBuildingId(o.id) ? visibleTo(match, side, o.x, o.z) : seesTank(match, side, o));

/** Whether (x, z) lies between minRange and range from Scorpion `t`. */
function inBand(t, x, z) {
  const rule = RULES[t.kind], d = Math.hypot(x - t.x, z - t.z);
  return d >= rule.minRange && d <= rule.range;
}

/** What a hit on `o` is worth to autoAim: a unit's price, a building's, the HQ's RULES.artillery.hqValue. */
function valueOf(o) {
  if (o.id < 0) return RULES.artillery.hqValue;
  return (isBuildingId(o.id) ? RULES.structure[o.kind]?.cost : RULES.cost[o.kind]) ?? 0;
}

/**
 * What auto-fire weighs for Scorpion `t` now: `seenNow` the seen enemy units and buildings that can be an aim point or lie in a blast
 * round one, and `score(p)` of a point: their value x falloff x damage factor within `splash`, minus `friendly` x the same for its own
 * units there (only with its friendly share above 0, see the header). No rng.
 */
function aimScene(match, t) {
  const rule = RULES[t.kind], side = t.side, foe = 1 - side, splash = rule.splash;
  const lo = Math.max(0, rule.minRange - splash), hi = rule.range + splash; // only these can be an aim point or lie in a blast round one
  // Cheap tests before the line-of-sight raycasts (this runs every step while it is deployed and loaded): the distance band, then
  // whether any own viewer has it within its radius (vision.js nearSight; a Scorpion revealed by its volley is seen without one).
  const near = (o, scale = 1) => { const d = Math.hypot(o.x - t.x, o.z - t.z); return d >= lo && d <= hi && (o.revealUntil > match.time || nearSight(match, side, o.x, o.z, 0, scale)); };
  const seenNow = [];
  for (const o of match.tanks) if (o.side === foe && o.hp > 0 && !(o.exit && !o.exit.arrived) && near(o, stealthOf(o.kind)) && seesTank(match, side, o)) seenNow.push(o); // a unit at its stealth (#167)
  for (const b of match.hqs ?? []) if (b.side === foe && b.hp > 0 && near(b) && visibleTo(match, side, b.x, b.z)) seenNow.push(b);
  for (const b of match.structures ?? []) if (b.side === foe && b.hp > 0 && !b.ruin && near(b) && visibleTo(match, side, b.x, b.z)) seenNow.push(b);
  const weapon = weaponOf(t.kind), friendly = splashFriendlyOf(t.kind);
  const hurt = (o, d) => valueOf(o) * (1 - d / splash) * damageFactor(weapon, isBuildingId(o.id) ? 'building' : armourOf(o.kind));
  const own = []; // own units a blast may reach (own buildings take no splash: combat.js blast)
  if (friendly > 0) for (const o of match.tanks) if (o.side === side && o.hp > 0 && !(o.exit && !o.exit.arrived)) { const d = Math.hypot(o.x - t.x, o.z - t.z); if (d >= lo && d <= hi) own.push(o); }
  const score = (p) => {
    let sum = 0;
    for (const o of seenNow) {
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (d < splash) sum += hurt(o, d);
    }
    for (const o of own) {
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (d < splash) sum -= friendly * hurt(o, d);
    }
    return sum;
  };
  return { seenNow, friendly, score };
}

/**
 * Auto-fire's aim point for Scorpion `t` now (see the header): {x, z, id} of the seen enemy unit or building whose position scores
 * highest (above 0), or null with none in its range. Pure and deterministic (no rng): the server and the sandbox pick the same.
 */
export function autoAim(match, t) {
  const { seenNow, score: scoreAt } = aimScene(match, t);
  let best = null, bestScore = 0, bestD = 0;
  for (const p of seenNow) {
    if (!inBand(t, p.x, p.z) || !onIsland(match.level, p.x, p.z)) continue;
    const score = scoreAt(p);
    if (score <= 0) continue; // nothing to gain there (a table factor of 0, or more own value than enemy value in the blast)
    const d = Math.hypot(p.x - t.x, p.z - t.z);
    if (!best || score > bestScore || (score === bestScore && (d < bestD || (d === bestD && p.id < best.id)))) { best = p; bestScore = score; bestD = d; }
  }
  return best ? { x: best.x, z: best.z, id: best.id } : null;
}

/** False when a kept auto pick `o` would now hurt more own value than enemy value (own units walked into its blast); true with friendly share 0. */
function stillWorth(match, t, o) {
  if (!(splashFriendlyOf(t.kind) > 0)) return true; // nothing changes without friendly splash (and no extra sight tests)
  return aimScene(match, t).score(o) > 0;
}

/**
 * The position of `t`'s manual target now, or null: a target out of sight is dropped with the event 'fireLost' at the point (a unit:
 * where its side last saw it, never where it is now in the fog); one destroyed or out of range with 'fireEnded' (no position). Both
 * go to its side only (vision.js).
 */
function manualPoint(match, t) {
  const f = t.fire;
  const o = f.id === undefined ? f : targetOf(match, f.id);
  if (!o) return dropFire(match, t, { type: 'fireEnded', id: t.id, side: t.side, reason: 'destroyed' }); // (or driving into a door)
  if (f.id === undefined ? !visibleTo(match, t.side, o.x, o.z) : !seen(match, t.side, o)) { // no firing blind
    const at = f.seen ?? f;
    return dropFire(match, t, { type: 'fireLost', id: t.id, side: t.side, x: at.x, z: at.z });
  }
  if (f.seen) { f.seen.x = o.x; f.seen.z = o.z; }
  if (!inBand(t, o.x, o.z)) return dropFire(match, t, { type: 'fireEnded', id: t.id, side: t.side, reason: 'range' });
  return o;
}

function dropFire(match, t, event) {
  match.events.push(event);
  t.fire = null;
  return null;
}

/**
 * Auto-fire's point for `t` now (see the header), or null. The pick (autoAim, line-of-sight tests) runs at most every AUTO_EVERY s;
 * between picks the chosen target's live position is used while it stands in the band. While it reloads the pod pre-aims at the
 * current best; once loaded the pick is kept until the volley starts unless it is no longer valid (dead, out of the band, unseen), so
 * the pod does not swing between near-tied targets. `t.autoPick` {id (null: nothing in range), next (match time of the next pick),
 * loaded}: undefined when none was made yet (combat.js manualBusy reads it). No rng: pure and deterministic.
 */
function autoPoint(match, t) {
  const c = t.autoPick, loaded = t.reload <= EPS;
  let o = c && c.id !== null ? targetOf(match, c.id) : null;
  if (o && !inBand(t, o.x, o.z)) o = null;
  if (o && !stillWorth(match, t, o)) o = null; // friendly splash: own units came into the blast since the pick, so pick again (issue #164)
  if (c && match.time < c.next && (o || c.id === null)) return o; // between picks
  if (o && c.loaded && seen(match, t.side, o)) { c.next = match.time + AUTO_EVERY; return o; } // loaded: keep a valid pick
  const p = autoAim(match, t);
  t.autoPick = { id: p?.id ?? null, next: match.time + AUTO_EVERY, loaded };
  return p ? targetOf(match, p.id) : null;
}

/**
 * [Deploy] (`on` true) or [Fold] (false) for the side's Scorpions `ids`: {ok: true} or {ok: false, reason: 'ended' | 'invalid'}.
 * Deploy stops a moving one and unfolds it once it stands; Fold folds it where it stands and drops its manual target.
 */
export function orderDeploy(match, side, ids, on) {
  if (match.result) return { ok: false, reason: 'ended' };
  const units = ownManual(match, side, ids);
  if (!units.length) return { ok: false, reason: 'invalid' };
  for (const t of units) {
    if (on) { t.wantDeploy = true; if (t.repair) t.repair = null; stopSoon(match.nav, t); continue; }
    t.wantDeploy = false; t.fire = null;
    if (t.deploy === 1 || t.deploy === 2) startFold(match, t);
  }
  return { ok: true };
}

/** A move order (match.js endOrders): the manual target and the wish to deploy are dropped (the route folds it in the step). */
export function dropFireOrder(t) {
  if (t.fire !== undefined) { t.fire = null; t.wantDeploy = false; }
}

function deployEvent(match, t, on) {
  match.events.push({ type: 'deploy', id: t.id, side: t.side, x: t.x, z: t.z, on });
}

function startFold(match, t) {
  t.deploy = 3;
  t.autoPick = undefined;
  deployEvent(match, t, false);
}

/** The reload after a volley (one rng draw), as a gun's (combat.js fireShell). */
function endVolley(match, t) {
  const rule = RULES[t.kind];
  t.volley = null;
  t.reload = rule.reload * (1 + damageReloadOf(t.kind) * hurtShare(t.kind, t.hp)) * (1 + (match.rng() * 2 - 1) * RULES.reloadJitter);
}

/**
 * One step of a manual unit's legs and pod, before the tanks drive (match.js stepMatch). Returns true when it must not drive this
 * step (it is not packed); its prev pose is then kept current, as stepDrive would.
 */
export function stepDeploy(match, t) {
  const rule = RULES[t.kind];
  if (t.path && t.deploy !== 0) { // a route while unfolding or unfolded: fold first; the manual target and the rest of a volley are dropped
    t.fire = null; t.wantDeploy = false;
    if (t.volley) endVolley(match, t);
    if (t.deploy !== 3) startFold(match, t);
  }
  if ((t.deploy === 0 || t.deploy === 3) && t.wantDeploy && !t.path && t.speed === 0) { t.deploy = 1; t.wantDeploy = false; deployEvent(match, t, true); } // a fold not yet done unfolds again from where it got to
  if (t.deploy === 1) {
    t.unfold = rule.deployTime > 0 ? Math.min(1, t.unfold + SIM_DT / rule.deployTime) : 1;
    if (t.unfold >= 1 - 1e-9) { t.unfold = 1; t.deploy = 2; }
  } else if (t.deploy === 3) {
    t.unfold = rule.foldTime > 0 ? Math.max(0, t.unfold - SIM_DT / rule.foldTime) : 0;
    if (t.unfold <= 1e-9) { t.unfold = 0; t.deploy = 0; return keepStill(t); } // packed: it drives from the next step
  }
  return t.deploy === 0 ? false : keepStill(t);
}

function keepStill(t) {
  t.prevX = t.x; t.prevZ = t.z; t.prevHeading = t.heading; t.prevTurret = t.turret; t.speed = 0;
  return true;
}

/** One step of a manual unit's pod and volley (combat.js stepCombat, in match.tanks order; see the header). */
export function stepArtillery(match, t) {
  const rule = RULES[t.kind];
  t.reload = Math.max(0, t.reload - SIM_DT);
  if (t.volley) stepVolley(match, t, rule);
  let at = t.volley;
  if (!at && (t.deploy === 1 || t.deploy === 2)) {
    if (t.fire) at = manualPoint(match, t);
    if (!at && !t.fire && t.deploy === 2) at = autoPoint(match, t); // also while it reloads: the pod pre-aims
  }
  const want = at ? Math.atan2(at.z - t.z, at.x - t.x) : t.deploy === 0 || t.deploy === 3 ? t.heading + Math.PI : t.turret;
  const left = turnTurret(t, Math.atan2(Math.sin(want), Math.cos(want)), rule.turretRate);
  if (!t.volley && at && t.deploy === 2 && t.reload <= EPS && left <= AIM_TOLERANCE) {
    if (!t.fire && !seen(match, t.side, at)) { t.autoPick.next = 0; return; } // the kept auto pick went into the fog since the last pick: pick again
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
