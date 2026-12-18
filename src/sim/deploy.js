// Deploying (story 01, the Scorpion; issue #246, the Mantis): a unit of a kind with kinds.js `deploys` stands still and unfolds before it works,
// and folds before it drives. Taken out of artillery.js so both kinds share it. Pure JavaScript, part of the match's step; no randomness of
// its own (a Scorpion's volley cut short by a fold draws its reload jitter: artillery.js endVolley).
//
// Fields on the tank (drive.js createTank for a `deploys` kind): `deploy` 0 packed, 1 deploying, 2 deployed, 3 folding, and `unfold` 0..1
// (0 packed, 1 deployed), `wantDeploy`. The times are RULES[kind].deployTime and foldTime. [Deploy] (orderDeploy) on a packed unit stops it
// (stopSoon) and, once it stands (no route, speed 0), it unfolds. A route while deploying or deployed (a move order, a repair trip, a yield,
// leaving blocked ground) folds it first (a half-done unfold folds back from where it got to); it drives once packed. [Fold] folds it where
// it stands. While not packed it does not drive (stepDeploy keeps its prev pose current). A move order (match.js endOrders) drops the wish.
// Events: {type: 'deploy', id, side, x, z, on} when it starts to unfold (on true) or to fold (false) (vision.js: own side, or where the enemy sees it).

import { RULES } from './rules.js';
import { deploys } from './kinds.js';
import { SIM_DT, stopSoon } from './drive.js';
import { endVolley } from './artillery.js'; // artillery.js imports from here too: safe, both are only used inside functions
import { endRepair } from './repair.js';

/** The side's live deploying units among `ids` that take an order (not driving out of a door), without repeats. */
function ownDeploying(match, side, ids) {
  const out = [];
  if (!Array.isArray(ids)) return out;
  for (const id of ids) {
    const t = match.tanks.find((k) => k.id === id);
    if (t && t.side === side && t.hp > 0 && deploys(t.kind) && !(t.exit && !t.exit.arrived) && !out.includes(t)) out.push(t);
  }
  return out;
}

/**
 * [Deploy] (`on` true) or [Fold] (false) for the side's Scorpions and Mantises `ids`: {ok: true} or {ok: false, reason: 'ended' | 'invalid'}.
 * Deploy stops a moving one and unfolds it once it stands; Fold folds it where it stands.
 */
export function orderDeploy(match, side, ids, on) {
  if (match.result) return { ok: false, reason: 'ended' };
  const units = ownDeploying(match, side, ids);
  if (!units.length) return { ok: false, reason: 'invalid' };
  for (const t of units) {
    if (on) { t.wantDeploy = true; endRepair(match, t); stopSoon(match.nav, t); continue; }
    t.wantDeploy = false;
    if (t.deploy === 1 || t.deploy === 2) startFold(match, t);
  }
  return { ok: true };
}

/** A move order (match.js endOrders): the wish to deploy is dropped (the route folds it in the step). */
export function dropDeployWish(t) {
  if (t.wantDeploy !== undefined) t.wantDeploy = false;
}

function deployEvent(match, t, on) {
  match.events.push({ type: 'deploy', id: t.id, side: t.side, x: t.x, z: t.z, on });
}

function startFold(match, t) {
  t.deploy = 3;
  t.autoPick = undefined;
  deployEvent(match, t, false);
}

/**
 * One step of a manual unit's legs and pod, before the tanks drive (match.js stepMatch). Returns true when it must not drive this
 * step (it is not packed); its prev pose is then kept current, as stepDrive would.
 */
export function stepDeploy(match, t) {
  const rule = RULES[t.kind];
  if (t.path && t.deploy !== 0) { // a route while unfolding or unfolded: fold first; the rest of a volley is dropped
    t.wantDeploy = false;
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

