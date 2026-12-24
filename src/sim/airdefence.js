// The Mantis (issue #246; wiki Spec-2026-12-17-air-defence-design): air defence that shoots rockets and shells out of the air. Pure JavaScript (no
// DOM, no Three.js), part of the match's step (combat.js stepCombat calls stepAirDefences before any shell lands), so the server and the page run
// the same rules. The numbers are RULES.airdefence (rules.js).
//
// It has no gun for the ground (range 0: no attack order, nothing on the ground is ever its target) and it deploys as the Scorpion does
// (kinds.js `deploys`, deploy.js). Packed it does nothing. Deployed it guards its circle: the ground within RULES.airdefence.radius metres of it.
//
// What it shoots at (interceptable): a shell that flies an arc (`arc` above 0): the Scorpion's rockets (`arty`), the Hornet turret's and the HQ
// launcher's rockets, the Beetle's and the Heron's shells (`lob`). Never the straight shots of guns and machine guns, never an own side's. Only a shell that would
// land inside its circle, and only where it is still in the air over the circle (its rockets reach no further). The first choice is the most
// damaging: a Scorpion rocket, then a Viper's missile, then a Hornet's or the HQ's, then a Beetle's; on a tie the one that lands first, then the lowest id.
// A Viper's missile (`missile`, issue #262; wiki Spec-2026-12-17-viper-and-kestrel-design) only when its whole flight is MISSILE_FLIGHT s or longer
// (fired from beyond about 45 m); a cut one (its Viper died: arc 0) no longer.
//
// The rockets: `t.rockets` ready (RULES rockets at the start), one more every `rearm` s while deployed (`t.rearm` counts down). One launch a step
// at most, then `launchGap` s before the next (`t.aaGap`). A launch picks the earliest point of the shell's path, at least one step before it
// lands, that its rocket reaches in time at `aaSpeed` m/s from the launcher (`muzzleHeight` up, `muzzleForward` along the launcher's facing);
// it flies there in exactly that time. One match.rng draw a launch, nothing else: `hitChance` that it destroys the shell. The shell is marked
// `engaged` with the rocket's id: no second rocket goes after it while the first flies. A miss frees it again (`missed`): a second rocket only
// while the shell still has RULES retryTime s to fly. The enemy sees the Mantis for `revealTime` s after each launch (`revealUntil`, vision.js seesTank).
// The rocket is a shell of its own in match.shells, `aa: true`, `target` the shell it flies at and `kill` its drawn outcome. When it arrives
// (combat.js land: landIntercept) and `kill` is true, the shell it met is destroyed in the air: `downed` true, combat.js drops it before it can
// land, so it does no damage and leaves no crater. Either way an 'intercept' event {type, id (the Mantis), side, shell (the one it flew at),
// rocket, x, y, z, hit} tells both pages (vision.js: the own side, a side that sees the Mantis, its launch revealed it, or the point).
// The launcher (`t.turret`) turns at turretRate to the point it fires at, and holds there.
// Stats: `stopped` per side, the rockets and shells it destroyed.
// Drones (issue #263, uav.js): a Kestrel's drone over its circle is a target too, wherever it flies to (not only where it ends): a strike drone
// (not on its way back) between the Hornet's rockets and the Beetle's shells, any other drone last (dronePriority). It aims where the drone will
// be if it keeps its present phase (uav.js droneAt), at most DRONE_AHEAD s ahead; the same one rng draw a launch and hitChance. A drone it
// hits is shot down (uav.js downDrone); one it missed is not shot at again, by any Mantis (one rocket a drone: the spec's "stops 3 in 4").
// A Condor's drone (issue #375, bomber.js) goes before everything: a hit counts for RULES.bomber.mantisHits of its hits, as many rockets as it still needs fly at it at once, and more after a miss. No draw and no search while no enemy drone flies.
// A Vulture (issue #437, airstrike.js) goes before all of these, by the same rule: as many rockets at once as it still needs hits, more after a miss, until its last bomb is let go. Every side always sees it.

import { RULES, revealTimeOf } from './rules.js';
import { isAntiAir } from './kinds.js';
import { SIM_DT, turnTurret } from './drive.js';
import { sampleHeight } from '../world/level.js';
import { shellAt } from './combat.js';
import { droneAt, hitDrone, isTarget, phaseEnd, seesDrone } from './uav.js'; // uav.js imports combat.js, which imports here: safe, all used inside functions only // combat.js imports from here too: safe, both are only used inside functions
import { flightAt, flightTarget, hitFlight, targetUntil } from './airstrike.js'; // the Vulture (issue #437): the same
import { shownTo } from './bomber.js'; // a Condor's drone: whether a side is shown it (issue #375)

const EPS = 1e-6;
const ROCKET_ARC = 0.04; // the interceptor's small arc: drawn as a rocket with a smoke trail (combat_view.js); never a target itself (`aa`)
const _p = {};

/** True for a shell a Mantis may shoot at (see the header): an arc, not one of its own rockets, not destroyed yet. */
export const interceptable = (s) => s.arc > 0 && !s.aa && !s.downed && (!s.missile || s.flight >= MISSILE_FLIGHT);
export const MISSILE_FLIGHT = 1; // seconds: a Viper's missile in the air this long or longer may be stopped (issue #262)

/** How much a Mantis wants shell `s`: a Scorpion rocket 3, a Viper's missile 2.5 (#262), a Hornet's or the HQ launcher's rocket 2, a Beetle's shell 1. */
export const priorityOf = (s) => (s.arty ? 3 : s.missile ? 2.5 : s.lob ? 1 : 2);

/** How much a Mantis wants drone `d`, on priorityOf's scale: a Condor's drone 3.5 (#375: the most damaging of all), a strike drone on its way in or diving 1.5, any other drone 0.5. */
export const dronePriority = (d) => (d.kind === 'bomber' ? 3.5 : d.mode === 'strike' && d.phase !== 'back' ? 1.5 : 0.5);
const DRONE_AHEAD = 3; // seconds ahead a Mantis looks for where its rocket meets a drone

/** Where and when a rocket of Mantis `t`, launched in this step, meets drone `d` over its circle: {at, x, y, z} or null. Pure. */
export function droneInterceptPoint(match, t, d, rule = RULES[t.kind]) {
  return meetPoint(match, t, d, rule, droneAt, phaseEnd(d));
}

/** The same for flight `f`, a Vulture (issue #437). */
export const flightInterceptPoint = (match, t, f, rule = RULES[t.kind]) => meetPoint(match, t, f, rule, flightAt, targetUntil(f));

/** Where a rocket of `t` meets `d`, which is at placeAt(d, time, out) until `until`. */
function meetPoint(match, t, d, rule, placeAt, until) {
  if (Math.hypot(d.x - t.x, d.z - t.z) > rule.radius + 30 * DRONE_AHEAD) return null; // too far to come over the circle in time
  const from = muzzleOf(match, t, rule), start = match.time + SIM_DT, end = Math.min(start + DRONE_AHEAD, until - SIM_DT);
  for (let at = start + SIM_DT; at <= end + EPS; at += SIM_DT) {
    placeAt(d, at, _p);
    if (Math.hypot(_p.x - t.x, _p.z - t.z) > rule.radius) continue;
    const dist = Math.hypot(_p.x - from.x, _p.y - from.y, _p.z - from.z);
    if (dist / rule.aaSpeed <= at - start + EPS) return { at, x: _p.x, y: _p.y, z: _p.z };
  }
  return null;
}

/** The match time at which shell `s` lands. */
const landsAt = (s) => s.t0 + s.flight;

/** The launcher's mouth of Mantis `t` {x, y, z}. */
export function muzzleOf(match, t, rule = RULES[t.kind]) {
  return { x: t.x + Math.cos(t.turret) * rule.muzzleForward, y: sampleHeight(match.level, t.x, t.z) + rule.muzzleHeight, z: t.z + Math.sin(t.turret) * rule.muzzleForward };
}

/**
 * Where and when a rocket of Mantis `t`, launched in this step, meets shell `s`: {at: match time, x, y, z} or null when it cannot (the shell does
 * not land in the circle, or never flies over it in reach before the step before it lands). Pure.
 */
export function interceptPoint(match, t, s, rule = RULES[t.kind]) {
  if (Math.hypot(s.to.x - t.x, s.to.z - t.z) > rule.radius) return null;
  const from = muzzleOf(match, t, rule), start = match.time + SIM_DT, end = landsAt(s) - SIM_DT;
  for (let at = start + SIM_DT; at <= end + EPS; at += SIM_DT) {
    const k = (at - s.t0) / s.flight;
    if (k <= 0) continue;
    shellAt(s.from, s.to, s.arc, k, _p);
    if (Math.hypot(_p.x - t.x, _p.z - t.z) > rule.radius) continue; // not over the circle yet
    const d = Math.hypot(_p.x - from.x, _p.y - from.y, _p.z - from.z);
    if (d / rule.aaSpeed <= at - start + EPS) return { at, x: _p.x, y: _p.y, z: _p.z };
  }
  return null;
}

/** Every Mantis in match.tanks order: it rearms, turns its launcher and fires at most one rocket (see the header). Before any shell lands. */
export function stepAirDefences(match) {
  for (const t of match.tanks) if (t.hp > 0 && isAntiAir(t.kind)) stepOne(match, t);
}

function stepOne(match, t) {
  const rule = RULES[t.kind];
  t.aaGap = Math.max(0, t.aaGap - SIM_DT);
  if (t.deploy !== 2) { // packed, unfolding or folding: the launcher lies facing back, nothing rearms
    turnTurret(t, t.heading + Math.PI, rule.turretRate);
    return;
  }
  if (t.rockets < rule.rockets) {
    t.rearm -= SIM_DT;
    if (t.rearm <= EPS) { t.rockets++; t.rearm = rule.rearm; }
  } else t.rearm = rule.rearm;
  if (t.rockets <= 0 || t.aaGap > EPS || (!match.shells.length && !match.drones?.length && !match.flights?.length)) return;
  for (const f of match.flights ?? []) { // a Vulture first (issue #437)
    if (f.side === t.side || !flightTarget(f, match.time) || f.inbound >= f.hits) continue;
    const at = flightInterceptPoint(match, t, f, rule);
    if (at) { launch(match, t, f, at, rule); return; }
  }
  let best = null, bestShell = null;
  for (const s of match.shells) {
    if (s.side === t.side || !interceptable(s) || s.engaged != null) continue;
    if (s.missed && landsAt(s) - match.time < rule.retryTime) continue; // a second try only with time to spare
    if (bestShell && !better(s, bestShell)) continue;
    const p = interceptPoint(match, t, s, rule);
    if (p) { best = p; bestShell = s; }
  }
  if (match.drones?.length) { // a drone of a higher priority than the best shell (issue #263)
    const floor = bestShell ? priorityOf(bestShell) : -Infinity;
    let bestDrone = null, bestAt = null;
    for (const d of match.drones) {
      if (d.side === t.side || !isTarget(d)) continue;
      if (d.kind === 'bomber') { if (d.inbound * RULES.bomber.mantisHits >= d.hits || !seesDrone(match, t.side, d)) continue; } // a Condor's (#375): as many rockets as it still needs, and only one its side is shown
      else if (d.engaged != null || d.missed) continue; // one rocket a drone: the spec's "3 in 4" (a missed one flies on)
      const p = dronePriority(d);
      if (p <= floor || (bestDrone && (p < dronePriority(bestDrone) || (p === dronePriority(bestDrone) && d.id > bestDrone.id)))) continue;
      const at = droneInterceptPoint(match, t, d, rule);
      if (at) { bestDrone = d; bestAt = at; }
    }
    if (bestDrone) { best = bestAt; bestShell = bestDrone; }
  }
  if (!best) return;
  launch(match, t, bestShell, best, rule);
}

/** Whether shell `a` goes before shell `b` (see the header). */
function better(a, b) {
  const pa = priorityOf(a), pb = priorityOf(b);
  if (pa !== pb) return pa > pb;
  const la = landsAt(a), lb = landsAt(b);
  if (Math.abs(la - lb) > EPS) return la < lb;
  return a.id < b.id;
}

/** One rocket from Mantis `t` at shell `s`, to meet it at `p` (one rng draw). */
function launch(match, t, s, p, rule) {
  turnTurret(t, Math.atan2(p.z - t.z, p.x - t.x), rule.turretRate * 4); // the launcher swings round at once: it launches upwards, the rocket turns in flight
  const from = muzzleOf(match, t, rule), t0 = match.time + SIM_DT, flight = Math.max(SIM_DT, p.at - t0);
  const kill = match.rng() < rule.hitChance;
  const rocket = { id: match.nextId++, from, to: { x: p.x, y: p.y, z: p.z }, t0, flight, hit: false, aa: true, kill, shooter: t.id, target: s.id, damage: 0, crater: 0, arc: ROCKET_ARC, splash: 0, splashShare: 0, side: t.side };
  match.shells.push(rocket);
  if (s.inbound !== undefined) s.inbound++; /* a Condor's drone, a Vulture */ else s.engaged = rocket.id;
  t.rockets--; t.aaGap = rule.launchGap;
  if (t.rockets < rule.rockets && !(t.rearm > EPS && t.rearm < rule.rearm)) t.rearm = rule.rearm;
  t.revealUntil = match.time + SIM_DT + revealTimeOf(t.kind);
  match.events.push({ type: 'shot', id: t.id, shell: rocket.id, aims: s.id, x: from.x, y: from.y, z: from.z, to: { ...rocket.to }, flight, arc: ROCKET_ARC, aa: true });
}

/** A Mantis rocket arrives (combat.js land): the shell it flew at is destroyed when it drew a hit and still flies; else that shell is free again. */
export function landIntercept(match, r) {
  const f = match.flights?.find((k) => k.id === r.target);
  if (f) { landOnFlight(match, r, f); return; }
  const drone = match.drones?.find((k) => k.id === r.target) ?? null; // a Kestrel's drone (issue #263)
  const s = drone ?? match.shells.find((k) => k.id === r.target);
  if (drone?.kind === 'bomber') { landOnBomber(match, r, drone); return; }
  const hit = !!(r.kill && s && !s.downed);
  if (s && !s.downed) { if (hit) { if (drone) hitDrone(match, drone, r.shooter); else s.downed = true; } else if (s.engaged === r.id) { s.engaged = null; s.missed = true; } }
  if (hit && match.stats && (r.side === 0 || r.side === 1)) match.stats[r.side].stopped = (match.stats[r.side].stopped ?? 0) + 1;
  match.events.push({ type: 'intercept', id: r.shooter, side: r.side, shell: r.target, rocket: r.id, x: r.to.x, y: r.to.y, z: r.to.z, hit });
}

/** The same at a Vulture (issue #437): one of its hits, and `stopped` counts it once it falls. */
function landOnFlight(match, r, f) {
  const hit = r.kill && flightTarget(f, match.time);
  f.inbound--;
  if (hit) hitFlight(match, f, r.shooter);
  if (hit && f.phase === 'fall' && match.stats && (r.side === 0 || r.side === 1)) match.stats[r.side].stopped = (match.stats[r.side].stopped ?? 0) + 1;
  match.events.push({ type: 'intercept', id: r.shooter, side: r.side, shell: r.target, rocket: r.id, x: r.to.x, y: r.to.y, z: r.to.z, hit });
}

/** The same at a Condor's drone (issue #375): it counts for mantisHits, and `stopped` counts the drone once it falls. */
function landOnBomber(match, r, d) {
  const hit = r.kill && isTarget(d), told = shownTo(match, r.side, d); // its side learns of the hit only where it is shown the drone
  d.inbound--;
  if (hit) hitDrone(match, d, r.shooter, RULES.bomber.mantisHits);
  if (hit && !isTarget(d) && match.stats && (r.side === 0 || r.side === 1)) match.stats[r.side].stopped = (match.stats[r.side].stopped ?? 0) + 1;
  match.events.push({ type: 'intercept', id: r.shooter, side: r.side, shell: r.target, rocket: r.id, x: r.to.x, y: r.to.y, z: r.to.z, hit: hit && told });
}

/** Whether Mantis `t` still changes by itself (combat.js matchBusy): unfolding, folding, a wish to, or rearming while deployed. */
export function airDefenceBusy(t) {
  return t.deploy === 1 || t.deploy === 3 || !!t.wantDeploy || (t.deploy === 2 && t.rockets < RULES[t.kind].rockets) || t.aaGap > 0;
}

/** The line a selected own Mantis shows (options bar, issue #246): {ready, max, next (s, null when full)}, or null for another kind. */
export function rocketsOf(t) {
  if (!isAntiAir(t?.kind)) return null;
  const max = RULES[t.kind].rockets, ready = t.rockets ?? max;
  return { ready, max, next: ready < max ? Math.max(0, t.rearm ?? 0) : null };
}
