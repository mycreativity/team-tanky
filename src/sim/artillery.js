// The Scorpion (story 01; owner, 8 December 2026): manual rocket artillery. Pure JavaScript (no DOM, no Three.js), part of the
// match's step (match.js, combat.js), so the server and the page run the same rules. The numbers are RULES.artillery (rules.js).
//
// Manual fire only. It never picks a target, never chases and takes no attack order (combat.js hasGun is false for a kinds.js
// `manual` kind, so every auto-aim, soft pick, attack and the bot's combat lists skip it). The player orders a volley at a ground
// point (orderFire): on the island (inside the level's rectangle), at least minRange and at most range metres away, and only where its
// side sees right now (vision.js visibleTo: its own units' and buildings' vision this step, not the fog memory; owner, 9 December 2026:
// scout it first, with a Hare for instance). Refused 'fog' otherwise. What decides an order is only what the player already knows (the
// level's bounds, its own vision, its unit's place): a refusal tells nothing about what stands there.
// A pending order (not yet a volley) whose point falls back into the fog, while it deploys or turns, is dropped at that step: no
// firing blind. The event {type: 'fireLost', id, side, x, z} tells its side (vision.js: its side only). A volley already started
// fires all its rockets at its point.
//
// Deploy (fields on the tank, createTank in drive.js for a manual kind): `deploy` 0 packed, 1 deploying, 2 deployed, 3 folding, and
// `unfold` 0..1 (0 packed, 1 deployed; the view swings the legs out over the first part, then raises the pod). It fires only when
// deployed. A fire order (or [Deploy], orderDeploy) on a packed unit stops it (stopSoon) and, once it stands (no route, speed 0), it
// unfolds over deployTime s. A route while deploying or deployed (a move order, a repair trip, a yield, leaving blocked ground)
// folds it first over foldTime s (a half-done unfold folds back from where it got to) and cancels a pending fire order and the rest
// of a volley; it drives once packed. [Fold] (orderDeploy off) folds it where it stands. While not packed it does not drive
// (stepDeploy: the step skips stepDrive and keeps its prev pose current). A move order (match.js endOrders) also drops the fire order.
// Events: {type: 'deploy', id, side, x, z, on} when it starts to unfold (on true) or to fold (false) (vision.js: own side, or where
// the enemy sees it).
//
// Firing (stepArtillery, from combat.js stepCombat in match.tanks order): the reload counts down; the pod (the turret) turns at
// turretRate to the fire point while an order is pending or a volley runs, back to rest (heading + PI: the pod lies facing back over
// the bed) while packed or folding. Deployed, loaded, with a fire order and the pod aimed within AIM_TOLERANCE: a volley starts,
// volleySize rockets (RULES.artillery.volley; rackVolley with the side's Workshop at level 3, the Rocket rack), volleyGap s apart,
// the first at once. The order is used up by the volley (one order, one volley). The enemy sees the launcher for revealTime s from
// the start of each volley (`revealUntil`, vision.js seesTank). After the last rocket (or a volley cut short by a fold) the reload
// starts: reload x (1 + damageReload x hurt) x (1 +- reloadJitter).
// A rocket (fireRocket): a shell from the muzzle (muzzleForward along the pod, muzzleHeight up) to a point drawn within
// spreadBase + spreadPerM x d metres of the aim point (d from the launcher), uniform over that disc; on the water surface where the
// ground there is below WATER_LEVEL. It flies an arc `arc` x its length high at shellSpeed along the curve. It is never aimed at a
// unit (`hit` false, `target` null): land() blasts its splash round the landing point (combat.js blast: damage x splashShare at the
// centre, 0 at the edge, buildings buildingShare of it), so the scatter is its hit draw, also against buildings.
// Rng (match.rng, in match.tanks order inside stepCombat): exactly two draws per rocket (the angle, then the distance), and one at
// the end of every volley (the reload jitter, also for a volley cut short; that one is drawn in stepDeploy, before the combat step).
// Stats: `volleys` per side when one starts; `artyDamage` (combat.js land(): what its rockets' blasts took off units and buildings).

import { RULES, hurtShare } from './rules.js';
import { isManual } from './kinds.js';
import { SIM_DT, stopSoon, turnTurret } from './drive.js';
import { sampleHeight } from '../world/level.js';
import { WATER_LEVEL } from '../world/navgrid.js';
import { workshopLevel } from './structures.js';
import { arcLength } from './combat.js';
import { visibleTo } from './vision.js';

export const AIM_TOLERANCE = 0.05; // rad; the pod points this close to the fire point to launch (as combat.js)
const EPS = 1e-6;

/** The rockets in a volley of `side`'s Scorpions now: RULES.artillery.volley, rackVolley once its Workshop has the Rocket rack (level 3). */
export function volleySize(match, side) {
  const rule = RULES.artillery;
  return workshopLevel(match, side) >= 3 ? rule.rackVolley : rule.volley;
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
 * The side's Scorpions `ids` fire one volley at (x, z) (see the header). {ok: true, ids} for those that took it, or {ok: false, reason}:
 * 'ended' once there is a result, 'invalid' with no live own Scorpion among the ids, 'island' for a point off the island, 'fog' for a
 * point its side does not see right now, 'range'
 * when the point is inside minRange (or beyond range) of every one of them. A packed one stops and unfolds first; a new order replaces
 * a pending one (not a volley already flying). Nothing changes on a refusal.
 */
export function orderFire(match, side, ids, x, z) {
  if (match.result) return { ok: false, reason: 'ended' };
  const units = ownManual(match, side, ids);
  if (!units.length) return { ok: false, reason: 'invalid' };
  if (!onIsland(match.level, x, z)) return { ok: false, reason: 'island' };
  if (!visibleTo(match, side, x, z)) return { ok: false, reason: 'fog' }; // owner, 9 December 2026: only where there is no fog of war
  const took = [];
  for (const t of units) {
    const rule = RULES[t.kind], d = Math.hypot(x - t.x, z - t.z);
    if (d < rule.minRange || d > rule.range) continue;
    t.fire = { x, z };
    if (t.repair) t.repair = null; // a fire order ends a trip to the repair door, as an attack order does
    if (t.deploy === 0 || t.deploy === 3) { t.wantDeploy = true; stopSoon(match.nav, t); }
    took.push(t.id);
  }
  return took.length ? { ok: true, ids: took } : { ok: false, reason: 'range' };
}

/**
 * [Deploy] (`on` true) or [Fold] (false) for the side's Scorpions `ids`: {ok: true} or {ok: false, reason: 'ended' | 'invalid'}.
 * Deploy stops a moving one and unfolds it once it stands; Fold folds it where it stands and drops a pending fire order.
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

/** A move order (match.js endOrders): the pending fire order and the wish to deploy are dropped (the route folds it in the step). */
export function dropFireOrder(t) {
  if (t.fire !== undefined) { t.fire = null; t.wantDeploy = false; }
}

function deployEvent(match, t, on) {
  match.events.push({ type: 'deploy', id: t.id, side: t.side, x: t.x, z: t.z, on });
}

function startFold(match, t) {
  t.deploy = 3;
  deployEvent(match, t, false);
}

/** The reload after a volley (one rng draw), as a gun's (combat.js fireShell). */
function endVolley(match, t) {
  const rule = RULES[t.kind];
  t.volley = null;
  t.reload = rule.reload * (1 + RULES.damageReload * hurtShare(t.kind, t.hp)) * (1 + (match.rng() * 2 - 1) * RULES.reloadJitter);
}

/**
 * One step of a manual unit's legs and pod, before the tanks drive (match.js stepMatch). Returns true when it must not drive this
 * step (it is not packed); its prev pose is then kept current, as stepDrive would.
 */
export function stepDeploy(match, t) {
  const rule = RULES[t.kind];
  if (t.path && t.deploy !== 0) { // a route while unfolding or unfolded: fold first; the order and the rest of a volley are dropped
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
  if (t.fire && !visibleTo(match, t.side, t.fire.x, t.fire.z)) { // the point fell back into the fog before the volley: no firing blind
    match.events.push({ type: 'fireLost', id: t.id, side: t.side, x: t.fire.x, z: t.fire.z });
    t.fire = null;
  }
  const at = t.volley ?? ((t.deploy === 1 || t.deploy === 2) && t.fire ? t.fire : null);
  const want = at ? Math.atan2(at.z - t.z, at.x - t.x) : t.deploy === 0 || t.deploy === 3 ? t.heading + Math.PI : t.turret;
  const left = turnTurret(t, Math.atan2(Math.sin(want), Math.cos(want)), rule.turretRate);
  if (!t.volley && t.fire && t.deploy === 2 && t.reload <= EPS && left <= AIM_TOLERANCE) {
    t.volley = { left: volleySize(match, t.side), next: 0, x: t.fire.x, z: t.fire.z };
    t.fire = null;
    t.revealUntil = match.time + SIM_DT + rule.revealTime;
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
    v.next += rule.volleyGap;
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
  const shell = { id: match.nextId++, from, to, t0: match.time + SIM_DT, flight, hit: false, shooter: t.id, target: null, damage: rule.damage, crater: rule.crater, arc, splash: rule.splash, splashShare: rule.splashShare, buildingShare: rule.buildingShare, side: t.side, arty: true };
  match.shells.push(shell);
  match.events.push({ type: 'shot', id: t.id, shell: shell.id, target: null, x: from.x, y: from.y, z: from.z, to: { ...to }, flight, arc });
  return shell;
}
