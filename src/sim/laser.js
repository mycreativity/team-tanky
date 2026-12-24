// The Gecko's laser (issue #349; wiki Spec-2026-12-22-gecko-design): a beam that grows stronger while it stays on one target, on a vehicle that
// overheats. Pure JavaScript (no DOM, no Three.js), part of the match's step, no randomness at all: a beam never misses.
// The numbers are RULES.laser (rules.js).
//
// combat.js picks the target, turns the turret and chases as for every gun; only the firing is here. Fields on the tank (drive.js createTank):
//   beam  {target, power, owed, tick} while it fires, else null. `power` 0..1: 0 at the first moment on a target, 1 after rampTime s on that same target;
//         the damage a second goes from beamStart to `damage` with it. A new target, lost sight or lost range starts a new beam at 0.
//   heat  0..1: up in heatTime s of fire, down in `reload` s without (slower when damaged, faster with rank, as a gun's reload). It belongs to
//         the vehicle: a new target does not cool it.
//   hot   true from full heat until it is completely cool: it does not fire meanwhile, it can drive.
//
// Drones (owner, 22 December 2026): a Gecko that is not on an ordered target in reach turns by itself on the nearest enemy drone within droneReach metres that its
// side sees (droneInReach), and burns it down after droneTime s of beam. It heats up as on any target. The Mantis and the Hare are the other answers (airdefence.js, uav.js).
// A Condor's drone (#375) takes RULES.bomber.hits of those, and two Geckos may burn the same one.
//
// In the way (owner, 22 December 2026, #373): the beam stops at the first enemy unit on the line to its target, of those the Gecko and its side see and it can hit (inTheWay).
// That unit takes the damage, and the beam starts on it at power 0. A Gecko without an order stays on it, as on any target; one with an order goes back to the
// ordered target as soon as the line is free. Own units do not stop it (Geckos in a group would be in each other's way), and a beam on a drone passes over everything.
//
// The damage lands every `tick` s, after every unit has aimed (landBeams), so two units that kill each other in one step both do so whatever their
// order in the list. Each time is a 'hit' event with `beam: true`, so the page draws no shell's flash for it. The statistics count one shot and one hit
// a beam (not a tick), here, because the page is not told of a beam by an event: the beam is state (protocol.js `beams`), so a player who
// joins in the middle sees it.

import { dugShare } from './dig.js';
import { RULES, damageFactor, damageReloadOf, hurtShare, revealTimeOf } from './rules.js';
import { armourOf, weaponOf } from './kinds.js';
import { SIM_DT } from './drive.js';
import { sampleHeight } from '../world/level.js';
import { baseAimPoint } from './sight.js';
import { damageStructure, isBuildingId } from './structures.js';
import { rankReload } from './rank.js';
import { countDamage } from './stats.js';
import { hqFactor } from './final_phase.js';
import { hitDrone, isTarget, seesDrone } from './uav.js'; // it imports combat.js, which imports here: safe, used inside a function only

const EPS = 1e-6;
const HIT_HEIGHT = 1.3; // metres above the ground where the beam strikes a hull (combat.js HIT_HEIGHT)
const TAKEN = 1e4; // metres a drone another own beam is on counts further away
const LINE = 0.7, LINE_KEPT = 1; // shares of its body radius within which a unit is in the beam's way; the wider one for the unit the beam is on, so that it does not jump to and fro at the edge
export const BEAM_SLACK = 0.35; // rad; a beam that is on stays on while the turret points this close (a fast target up close runs ahead of the turret)

/** Damage a second of a beam at `power` 0..1. */
export const beamDamage = (rule, power) => rule.beamStart + (rule.damage - rule.beamStart) * power;

/** Seconds `t` needs from full heat to cool: damage slows it, rank speeds it (as setReload in combat.js, without the jitter). */
export const coolTime = (t) => RULES[t.kind].reload * (1 + damageReloadOf(t.kind) * hurtShare(t.kind, t.hp)) * rankReload(t);

/** Whether a laser unit still changes by itself (combat.js matchBusy). */
export const beamBusy = (t) => t.beam !== null || t.heat > 0;

/** The enemy drone `t` turns its beam on: the one it is on while that is in reach, else the nearest that no other own beam is on, else the nearest; null: none, or it is too hot. */
export function droneInReach(match, t) {
  if (t.hot || !match.drones?.length) return null;
  let best = null, bestD = Infinity;
  for (const d of match.drones) {
    if (d.side === t.side || !isTarget(d)) continue;
    const dist = Math.hypot(d.x - t.x, d.z - t.z);
    if (dist > RULES[t.kind].droneReach || !seesDrone(match, t.side, d)) continue;
    if (d.id === t.beam?.target) return d;
    const d2 = dist + (d.kind !== 'bomber' && match.tanks.some((o) => o !== t && o.side === t.side && o.beam?.target === d.id) ? TAKEN : 0);
    if (d2 < bestD) { best = d; bestD = d2; }
  }
  return best;
}

/** What the beam of `t` strikes on its way to `target`: the first unit of `near` (enemy units in reach that it and its side see) that stands in the line, else `target` itself. `part`: of a base the part the beam is on (issue #385). */
export function inTheWay(t, target, near, part = target) {
  const end = isBuildingId(target.id) ? baseAimPoint(part, t.x, t.z) : target;
  const dx = end.x - t.x, dz = end.z - t.z, length = Math.hypot(dx, dz);
  let first = target, at = length;
  for (let i = 0; i < near.length; i++) {
    const o = near[i], ox = o.x - t.x, oz = o.z - t.z, along = (ox * dx + oz * dz) / length;
    if (o === target || !(along > 0 && along < at)) continue;
    if (Math.abs(ox * dz - oz * dx) / length < RULES[o.kind].bodyRadius * (t.beam?.target === o.id ? LINE_KEPT : LINE)) { first = o; at = along; }
  }
  return first;
}

/**
 * One step of `t`'s laser on `target` (null: nothing to fire at, or the turret does not point there yet). The damage due now goes on `due`; a `drone` has no health: it falls
 * after droneTime s. `part`: of a base the part the beam is on (issue #385); from one part to another it is the same beam, for the base is its target.
 */
export function stepBeam(match, t, target, due, drone = false, part = null) {
  const rule = RULES[t.kind];
  if (!target || t.hot) {
    t.beam = null;
    t.heat = Math.max(0, t.heat - SIM_DT / coolTime(t));
    if (t.heat <= EPS) { t.heat = 0; t.hot = false; }
    return;
  }
  const stats = drone ? null : match.stats?.[t.side]; // a drone counts in no statistic, as a Hare's burst at one
  if (t.beam?.target !== target.id) {
    t.beam = { target: target.id, power: 0, owed: 0, tick: 0, struck: false };
    if (stats) stats.shots++;
  }
  const b = t.beam, from = b.power;
  b.power = rule.rampTime > 0 ? Math.min(1, from + SIM_DT / rule.rampTime) : 1;
  b.owed += beamDamage(rule, (from + b.power) / 2) * SIM_DT;
  b.tick += SIM_DT;
  t.heat = Math.min(1, t.heat + SIM_DT / rule.heatTime);
  t.revealUntil = match.time + SIM_DT + revealTimeOf(t.kind); // the enemy sees where it comes from (vision.js seesTank)
  const full = t.heat >= 1 - EPS;
  if (drone) {
    b.power = rule.droneTime > 0 ? Math.min(1, b.tick / rule.droneTime) : 1; // it goes from red to white as the drone burns
    if (b.tick >= rule.droneTime - EPS) {
      hitDrone(match, target, t.id);
      match.drones = match.drones.filter((d) => !d.downed);
      if (isTarget(target)) b.tick = 0; else t.beam = null; // a Condor's drone (#375) takes more than one: the beam stays on it
    }
    if (full) { t.heat = 1; t.hot = true; t.beam = null; }
    return;
  }
  if (b.tick >= rule.tick - EPS || full) {
    if (!b.struck && stats) stats.hits++;
    b.struck = true;
    due.push({ shooter: t, target, part: part ?? target, amount: b.owed });
    b.owed = 0; b.tick = 0;
  }
  if (full) { t.heat = 1; t.hot = true; t.beam = null; }
}

/** The beams' damage of this step lands; a unit it destroys goes on `dead` (combat.js stepCombat). */
export function landBeams(match, due, dead) {
  for (const { shooter: t, target: o, part = o, amount } of due) {
    if (o.hp <= 0 || o.ruin) continue; // another beam of this step was first
    const fixed = isBuildingId(o.id), damage = amount * damageFactor(weaponOf(t.kind), fixed ? 'building' : armourOf(o.kind)) * (fixed ? hqFactor(match, o) : dugShare(o, false));
    countDamage(match, t.side, o, damage);
    const at = fixed ? baseAimPoint(part, t.x, t.z) : o, d = Math.hypot(at.x - t.x, at.z - t.z) || 1;
    const where = { x: at.x, y: sampleHeight(match.level, at.x, at.z) + HIT_HEIGHT, z: at.z };
    if (fixed) damageStructure(match, o, damage, t.id); else o.hp -= damage;
    const hit = { type: 'hit', id: o.id, ...(fixed && { side: o.side, kind: o.kind }), beam: true, ...where, dx: (at.x - t.x) / d, dz: (at.z - t.z) / d, damage, hp: Math.max(0, o.hp) };
    Object.defineProperty(hit, 'shooter', { value: t.id }); // as a shell's hit: for vision.js only, never sent
    match.events.push(hit);
    if (!fixed && o.hp <= 0) dead.push({ tank: o, by: t.id });
  }
}
