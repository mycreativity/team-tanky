// Power (issue #234; cables removed in #294). Pure JavaScript, part of the match (src/sim/match.js), no randomness: the page and the server agree
// step for step.
//
// Power is a sum per side: no cables. A side has what its sources make (RULES.power: a finished HQ `hq`, a finished Plant `plant`), and each HQ
// extension, Airbase and turret of it uses RULES.power.use, a rising one too (the HQ's own launcher none: the HQ is a source). Short of power
// (issue #295) the buildings get it in the order they were finished, so the one finished most recently stops first; rising ones come last.
// A building bought again (an extension on its ruin, a new Plant) is a new building: it counts as finished last.
//
// Worked out again (updatePower) only when a building is placed, finished or lost. It stamps every finished building that has none with `done`,
// the next number of match.doneCount (in id order within a step), and sets on every building `powered` (a source: finished; a ruin: false) and
// on a Plant `feeds`, how many buildings of its side get power.
// What power does: build.js (no production), hq_defence.js (no turret fires), air.js (no refuelling).
// powerOf is the pure part; it also works on the page's own list of buildings.

import { RULES } from './rules.js';

/** What a finished building of `kind` makes: 0 for one that makes none. */
export const makes = (kind) => (kind === 'hq' ? RULES.power.hq : kind === 'plant' ? RULES.power.plant : 0);
export const isSource = (kind) => kind === 'hq' || kind === 'plant';
/** What a building of `kind` uses. */
export const uses = (kind) => (isSource(kind) ? 0 : RULES.power.use);

/**
 * The power of `structures` ([{id, side, kind, built, ruin}], ruins left out) per side: {nets, of}: `nets` [{side, members, made, used}] (members
 * in the order of `structures`, one net a side that has a building), `of` a Map from a building's id to its side's net. `promised`: a source
 * counts as soon as it rises.
 */
export function powerOf(structures, { promised = false } = {}) {
  const nets = [], of = new Map(), bySide = new Map();
  for (const s of structures) {
    if (s.ruin) continue;
    let net = bySide.get(s.side);
    if (!net) { net = { side: s.side, members: [], made: 0, used: 0 }; bySide.set(s.side, net); nets.push(net); }
    net.members.push(s);
    of.set(s.id, net);
    if (promised || s.built >= 1) net.made += makes(s.kind);
    net.used += uses(s.kind);
  }
  return { nets, of };
}

/** The order in which buildings get power: finished first (`done`), then the rising ones, each by id. */
const byFinish = (a, b) => (a.done ?? Infinity) - (b.done ?? Infinity) || a.id - b.id;

/** Works the power of the match out again when something changed (see the header); cheap otherwise. */
export function updatePower(match) {
  const list = match.structures;
  let finished = 0, ruins = 0;
  for (const s of list) { if (s.built >= 1) finished++; if (s.ruin) ruins++; }
  const was = match.power;
  if (was && was.count === list.length && was.finished === finished && was.ruins === ruins) return was;
  const { nets, of } = powerOf(list);
  for (const s of list) {
    if (s.ruin) { s.powered = false; if (s.kind === 'plant') s.feeds = 0; }
    if (s.built >= 1 && s.done === undefined) s.done = match.doneCount = (match.doneCount ?? 0) + 1; // the list is in id order
  }
  for (const net of nets) {
    let left = net.made, feeds = 0;
    for (const s of [...net.members].sort(byFinish)) {
      if (isSource(s.kind)) { s.powered = s.built >= 1; continue; }
      s.powered = left >= uses(s.kind);
      if (s.powered) { left -= uses(s.kind); feeds++; }
    }
    for (const s of net.members) if (s.kind === 'plant') s.feeds = s.built >= 1 ? feeds : 0;
  }
  return match.power = { count: list.length, finished, ruins, nets, of };
}

/** The power of the side of `structure`: {made, used}, or null for a ruin. `match` may be the page's own {structures}. */
export function networkOf(match, structure) {
  const net = (match.power === undefined ? powerOf(match.structures) : updatePower(match)).of.get(structure.id);
  return net ? { made: net.made, used: net.used } : null;
}

/** Whether `structure` has power now: a source once it is finished. */
export function powered(match, structure) {
  updatePower(match);
  return structure.powered === true;
}

/** The power of `side`, {made, used}: the sum over its buildings that are no ruin. `match` may be the page's own {structures}. */
export function sidePower(match, side) {
  const net = powerOf(match.structures.filter((s) => s.side === side)).nets[0];
  return { made: net?.made ?? 0, used: net?.used ?? 0 };
}
