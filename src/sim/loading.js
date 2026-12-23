// Buying drones for a truck that sends them (issues #375, #396): the Condor's one winged drone (bomber.js) and the Kestrel's rack (uav.js). One order for
// both, {type: 'load', id}: the truck has nothing aboard, wherever it is, also while it drives; `droneCost` for each empty place is paid at once and all of
// them are aboard after `loadTime` s, whatever the truck does meanwhile. A Kestrel's drone in the air keeps its place, one that lands while the rest load
// is simply aboard, so there are never more than `drones`. A truck destroyed while it loads: the money is gone.
// Fields: `load` seconds left (0: none), and on a Kestrel `coming`, how many drones that brings. Only the own side is told (protocol.js routes).
// Pure JavaScript, no randomness.

import { RULES } from './rules.js';
import { hasDrones, isBomber } from './kinds.js';
import { SIM_DT } from './drive.js';
import { flyingOf } from './uav.js'; // uav.js imports from here too: safe, both are only used inside functions

const EPS = 1e-6;
const full = (t) => (isBomber(t.kind) ? 1 : RULES[t.kind].drones);

/** The empty places truck `t` can buy drones for now: 0 with a drone aboard, while it loads, or with all of its drones in the air. */
export function emptyOf(match, t) {
  if (!(isBomber(t.kind) || hasDrones(t.kind)) || t.hp <= 0 || t.aboard > 0 || t.load > 0) return 0;
  return Math.max(0, full(t) - (isBomber(t.kind) ? 0 : flyingOf(match, t)));
}

/** Buys drones for every empty place of truck `id`: {ok: true} or {ok: false, reason}: 'ended', 'invalid' (no such truck), 'loaded' (a drone aboard, also one whose launch still waits, or some paid), 'flying' (all in the air), 'money'. */
export function orderLoad(match, side, id) {
  if (match.result) return { ok: false, reason: 'ended' };
  const t = match.tanks.find((k) => k.id === id);
  if (!t || t.side !== side || t.hp <= 0 || !(isBomber(t.kind) || hasDrones(t.kind))) return { ok: false, reason: 'invalid' };
  if (t.aboard > 0 || t.load > 0) return { ok: false, reason: 'loaded' };
  const n = emptyOf(match, t), rule = RULES[t.kind], cost = n * rule.droneCost;
  if (!n) return { ok: false, reason: 'flying' };
  if (match.money[side] < cost) return { ok: false, reason: 'money' };
  match.money[side] -= cost;
  if (match.stats) { const s = match.stats[side]; s.spent += cost; if (isBomber(t.kind)) s.bombs = (s.bombs ?? 0) + 1; }
  t.load = Math.max(SIM_DT, rule.loadTime);
  if (!isBomber(t.kind)) t.coming = n;
  return { ok: true };
}

/** One step of truck `t`'s loading: true in the step its drones come aboard. */
export function stepLoad(t) {
  if (!(t.load > 0)) return false;
  t.load -= SIM_DT;
  if (t.load > EPS) return false;
  t.load = 0;
  t.aboard = Math.min(full(t), t.aboard + (t.coming ?? 1));
  if (t.coming) t.coming = 0;
  return true;
}
