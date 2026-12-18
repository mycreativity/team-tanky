// The Bat (issue #264; wiki Spec-2026-12-17-viper-and-kestrel-design, "The Bat"): an unarmed truck that sets off a blackout. Pure JavaScript (no DOM,
// no Three.js), part of the match's step, no randomness. The numbers are RULES.jammer (rules.js).
//
// The order (orderBlackout, the 'blackout' message): the player points at a place within `reach` m of its Bat. The Bat stops and charges for
// `chargeTime` s: its masts rise over `raiseTime` s (fields `deploy` 0 folded, 1 rising, 2 up, 3 folding and `unfold` 0..1 on the tank, as the
// Scorpion's and the Viper's, so they ride on the tank tuple as they are). Both sides see the ring of the circle from the first step (match.blackouts,
// protocol.js `blackouts`). Then the pulse: for `blackoutTime` s every building whose middle lies within `radius` m of the place counts as unpowered
// (power.js updatePower: `powered` false and `dark` true; its network, what a Plant feeds elsewhere, is left alone: orchestrator, 18 December 2026),
// so turrets and the HQ's launcher hold their fire (hq_defence.js), Workshops and the Tank Works pause (build.js, structures.js), a repair bay stops,
// an Airbase stops; a Mantis in the circle stops (airdefence.js, blackoutAt). Missiles in the air in the circle at the pulse fall (dropShell: a shell
// marked `missile`, the Viper's, #262). Drones in the air in the circle fall (downDrones: the Kestrel's, #263). Units fight on; nothing
// takes damage; everything comes back by itself. After the pulse the Bat recharges for `recharge` s (`t.recharge` counts down).
//
// Broken (orchestrator, 18 December 2026: a hit breaks it): a Bat that loses health while it charges stops; no pulse, and it recharges for
// `brokenRecharge` s. A move order (any route) cancels the charge with no recharge; a Bat destroyed while charging takes its ring with it.
//
// match.blackouts [{id, side, bat, x, z, r, start, pulse, end, hx, hz, state: 'charge' | 'dark'}] in the order they were ordered: times in match
// seconds (start the order, pulse = start + chargeTime, end = pulse + blackoutTime), (hx, hz) the shimmer the enemy gets in place of an unseen Bat's
// own place: within `hintRadius` m of it, fixed for the whole charge by a hash of the blackout's id (never from match.rng, never redrawn: a new
// offset per snap could be averaged to the true spot). A record leaves the list when it ends or breaks. match.blackoutRev counts every change of
// what is dark (power.js updatePower's cache).
//
// Steps are counted, not seconds (`left`), so the page and the server agree to the step on every machine.
// Events: 'blackoutCharge' {id, side, bat, x, z, r, hx, hz, pulse, end} (vision.js: the Bat's id only to its side and a side that sees it),
// 'blackoutPulse' {id, side, x, z, r}, 'blackoutEnd' {id, side, x, z, r}, 'blackoutBroken' {id, side, x, z, r, hit} (hit: a hit broke it, else a
// move order or its loss): every one public, the ring is seen by both sides.

import { RULES } from './rules.js';
import { isJammer } from './kinds.js';
import { SIM_DT, stopSoon } from './drive.js';
import { endRepair } from './repair.js';
import { sampleHeight } from '../world/level.js';
import { shellAt } from './combat.js'; // combat.js imports blackoutBusy from here: safe, both are only used inside functions
import { downDrone } from './uav.js';

const EPS = 1e-9;
const DROP = { ahead: 4, time: 0.4 }; // a missile that falls: metres ahead it hits the ground, seconds it takes (as the Viper's cut wire, atgm.js)
const _p = {};
const steps = (s) => Math.max(1, Math.round(s / SIM_DT));

/** The Bat's own live tank `id` of `side`, or null. */
function ownBat(match, side, id) {
  const t = match.tanks.find((k) => k.id === id);
  return t && t.side === side && t.hp > 0 && isJammer(t.kind) ? t : null;
}

/** The blackout record of Bat `t` (charging or dark), or null. */
const recordOf = (match, t) => (match.blackouts ?? []).find((b) => b.bat === t.id && b.state === 'charge') ?? null;

/** A fixed shimmer point within `hintRadius` m of (x, z) for blackout `id` (integer hash, no trig: the same on every machine). */
export function hintPoint(id, x, z, r = RULES.jammer.hintRadius) {
  let h = Math.imul(id ^ 0x5bd1e995, 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x297a2d39) >>> 0;
  const u = (h & 0xffff) / 0xffff * 2 - 1, v = (h >>> 16) / 0xffff * 2 - 1;
  const d = Math.hypot(u, v), k = d > 1 ? 1 / d : 1; // inside the circle
  return { x: x + u * k * r, z: z + v * k * r };
}

/**
 * [Blackout] at (x, z) for the side's Bat `id`: {ok: true, id} or {ok: false, reason: 'ended' | 'invalid' | 'reach' | 'recharge' | 'busy'}.
 * The Bat stops and charges (see the header).
 */
export function orderBlackout(match, side, id, x, z) {
  if (match.result) return { ok: false, reason: 'ended' };
  const t = ownBat(match, side, id);
  if (!t || (t.exit && !t.exit.arrived) || !Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, reason: 'invalid' };
  const R = RULES.jammer;
  if (recordOf(match, t)) return { ok: false, reason: 'busy' };
  if (t.recharge > EPS) return { ok: false, reason: 'recharge' };
  const dx = x - t.x, dz = z - t.z;
  if (dx * dx + dz * dz > R.reach * R.reach) return { ok: false, reason: 'reach' };
  endRepair(match, t);
  t.target = null; t.chase = null; t.pick = null;
  stopSoon(match.nav, t);
  match.blackouts ??= [];
  match.nextBlackout = (match.nextBlackout ?? 0) + 1;
  const bid = match.nextBlackout, hint = hintPoint(bid * 2 + side, t.x, t.z), start = match.time;
  const b = { id: bid, side, bat: t.id, x, z, r: R.radius, start, pulse: start + steps(R.chargeTime) * SIM_DT, end: start + (steps(R.chargeTime) + steps(R.blackoutTime)) * SIM_DT,
    hx: hint.x, hz: hint.z, state: 'charge', left: steps(R.chargeTime), hp: t.hp };
  match.blackouts.push(b);
  t.charging = bid;
  match.events.push({ type: 'blackoutCharge', id: bid, side, bat: t.id, x, z, r: b.r, hx: b.hx, hz: b.hz, pulse: b.pulse, end: b.end });
  return { ok: true, id: bid };
}

/** Whether (x, z) lies in a dark circle now (a pulse went out, its time is not over). Cheap when there is none. */
export function blackoutAt(match, x, z) {
  const list = match.blackouts;
  if (!list || list.length === 0) return false;
  for (const b of list) {
    if (b.state !== 'dark') continue;
    const dx = x - b.x, dz = z - b.z;
    if (dx * dx + dz * dz <= b.r * b.r) return true;
  }
  return false;
}

/** A shell in the air drops to the ground a little ahead of where it is now, and misses (the Viper's missile at a pulse; as atgm.js cutWire). */
export function dropShell(match, s) {
  const now = match.time + SIM_DT, k = Math.min(1, Math.max(0, (now - s.t0) / s.flight));
  shellAt(s.from, s.to, s.arc ?? 0, k, _p);
  const dx = s.to.x - s.from.x, dz = s.to.z - s.from.z, d = Math.hypot(dx, dz) || 1;
  const x = _p.x + (dx / d) * DROP.ahead, z = _p.z + (dz / d) * DROP.ahead;
  s.from = { x: _p.x, y: _p.y, z: _p.z };
  s.to = { x, y: Math.max(0, sampleHeight(match.level, x, z)), z };
  s.t0 = now; s.flight = DROP.time; s.arc = 0; s.hit = false; s.cut = true; s.splash = 0;
}

/** The missiles in the air over circle `b` at its pulse fall (a shell marked `missile`: the Viper's, #262; none on main before it). */
function dropMissiles(match, b) {
  const now = match.time;
  for (const s of match.shells) {
    if (!s.missile || s.downed || s.cut) continue;
    const k = Math.min(1, Math.max(0, (now - s.t0) / s.flight));
    shellAt(s.from, s.to, s.arc ?? 0, k, _p);
    const dx = _p.x - b.x, dz = _p.z - b.z;
    if (dx * dx + dz * dz <= b.r * b.r) { dropShell(match, s); match.events.push({ type: 'blackoutDrop', shell: s.id, x: _p.x, y: _p.y, z: _p.z }); }
  }
}

/**
 * The drones in the air over circle `b` at its pulse fall, either side's (orchestrator, 18 December 2026; the Kestrel's, #263): every drone whose
 * position now lies within b.r of (b.x, b.z) is downed by the Bat (uav.js downDrone: 'droneDown', lost). Only at the pulse: during the dark the air
 * over the circle is open (the spec: a dark Mantis lets drones through).
 */
function downDrones(match, b) {
  if (!match.drones?.length) return;
  for (const d of match.drones) {
    if (d.downed) continue;
    const dx = d.x - b.x, dz = d.z - b.z;
    if (dx * dx + dz * dz <= b.r * b.r) downDrone(match, d, b.bat);
  }
}

function pulse(match, b) {
  b.state = 'dark';
  match.blackoutRev = (match.blackoutRev ?? 0) + 1;
  dropMissiles(match, b);
  downDrones(match, b);
  const t = match.tanks.find((k) => k.id === b.bat);
  if (t) { t.charging = null; t.recharge = RULES.jammer.recharge; }
  match.events.push({ type: 'blackoutPulse', id: b.id, side: b.side, x: b.x, z: b.z, r: b.r });
}

function breakCharge(match, b, t, hit) {
  match.blackouts.splice(match.blackouts.indexOf(b), 1);
  if (t) { t.charging = null; if (hit) t.recharge = RULES.jammer.brokenRecharge; }
  match.events.push({ type: 'blackoutBroken', id: b.id, side: b.side, x: b.x, z: b.z, r: b.r, hit });
}

/**
 * The blackouts' step, before power is worked out (match.js stepMatch): a charge counts down, breaks on a hit, a route or the Bat's loss, or goes
 * out as a pulse; a dark circle ends. The Bats' recharge counts down. Nothing when no Bat and no circle exist.
 */
export function stepBlackouts(match) {
  const list = match.blackouts;
  if (list && list.length) {
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.state === 'charge') {
        const t = match.tanks.find((k) => k.id === b.bat);
        if (!t || t.hp <= 0) { breakCharge(match, b, null, false); i--; continue; }
        if (t.hp < b.hp - EPS) { breakCharge(match, b, t, true); i--; continue; }
        if (t.path) { breakCharge(match, b, t, false); i--; continue; } // a move order: cancelled, no recharge
        if (--b.left <= 0) { pulse(match, b); b.left = steps(RULES.jammer.blackoutTime); }
      } else if (--b.left <= 0) {
        list.splice(i, 1); i--;
        match.blackoutRev = (match.blackoutRev ?? 0) + 1;
        match.events.push({ type: 'blackoutEnd', id: b.id, side: b.side, x: b.x, z: b.z, r: b.r });
      }
    }
  }
  for (const t of match.tanks) if (t.recharge > 0 && t.hp > 0) t.recharge = Math.max(0, t.recharge - SIM_DT);
}

function keepStill(t) {
  t.prevX = t.x; t.prevZ = t.z; t.prevHeading = t.heading; t.prevTurret = t.turret; t.speed = 0;
  return true;
}

/**
 * One step of a Bat's masts, before the tanks drive (match.js stepMatch): charging, they rise over raiseTime s and stay up; a route folds them over
 * foldTime s first (a half-raised pair folds back from where it got to). Returns true when it must not drive this step (not folded).
 */
export function stepMasts(match, t) {
  const R = RULES.jammer;
  if (t.charging) { if (t.deploy === 0 || t.deploy === 3) t.deploy = 1; }
  else if (t.path && (t.deploy === 1 || t.deploy === 2)) t.deploy = 3;
  if (t.deploy === 1) {
    t.unfold = R.raiseTime > 0 ? Math.min(1, t.unfold + SIM_DT / R.raiseTime) : 1;
    if (t.unfold >= 1 - EPS) { t.unfold = 1; t.deploy = 2; }
  } else if (t.deploy === 3) {
    t.unfold = R.foldTime > 0 ? Math.max(0, t.unfold - SIM_DT / R.foldTime) : 0;
    if (t.unfold <= EPS) { t.unfold = 0; t.deploy = 0; return keepStill(t); }
  }
  if (t.charging) return keepStill(t); // it stands while it charges
  return t.deploy === 0 || !t.path ? false : keepStill(t); // masts up: it drives once they are folded
}

/** Whether the blackouts still change the match by themselves (combat.js matchBusy, stepping.js): a ring, a recharge, masts on the move. */
export function blackoutBusy(match) {
  if (match.blackouts?.length) return true;
  for (const t of match.tanks) if (t.hp > 0 && isJammer(t.kind) && (t.recharge > 0 || t.deploy === 1 || t.deploy === 3)) return true;
  return false;
}
