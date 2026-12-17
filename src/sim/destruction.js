// Destruction rules (issue #77; design: wiki "Spec-Destruction"): what a blast or a collision breaks, and what it leaves
// behind. Pure JavaScript (no DOM, no Three.js), part of the match: `match.destruction`, made by trees.js initTrees.
//
// One model of the trees. Issue #33's felling (trees.js: a Bison pushing a pine over, a chain, a missed shell) writes
// its falls here too (trees.js startFall -> recordFall), so a tree has exactly one state, in `match.destruction.things`;
// match.felled / match.fallen / match.falls stay what they were: the event record, the "no cover" set and the timer that
// reopens a down tree's navigation cells (stepTrees). A blast that fells or shatters a tree goes through the same timer.
//
// State ladders (a state only ever moves down its list; `advance` refuses any other move):
//   tree  TREE_STATES   standing, stripped, bare, fallen, crushed, shattered
//   bush  BUSH_STATES   standing, burnt, gone                 (stored here; the blast rules for them come with issue #82)
//   rock  ROCK_STATES   intact, cracked, rubble               (a formation; the hit counting comes with issue #82)
// A thing with no entry is in the first state of its ladder, so an untouched island holds nothing.
//
// A tree's record: {kind: 'tree', i (index in level.props), state, off (bitmask of the CLUMPS crown clumps that are
// gone), scorch (bearing of the last blast it stood facing, or null), fall (null, or the plan of its fall, see below)}.
// Clump k of tree i sits at the bearing clumpBearing(game, i, k) round the crown, so "the side facing the blast" is
// the clumps within a quarter turn of the bearing to it.
//
// Decide at once, show over time. detonate(game, x, z, size) settles everything in the call: the crater, every tree's
// new state, the clumps that come off, the fall plan {t, delay, dx, dz, yaw, lieX, lieZ, dur} (it starts `delay` seconds
// after the blast, nearest tree first, over about a second; the trunk will lie centred on (lieX, lieZ) along `yaw`) and
// where each piece of debris lands (`debris`: {tree, clump (-1 for a splinter), kind, x, z, y, yaw, t, delay}, which
// stays for the whole game; a DebrisList, kept in typed arrays because a blast in a wood throws about 2,000 pieces,
// read as those objects one at a time). The view only plays it out. All of it can be rebuilt from the state alone.
//
// Blast zones, in crater radii R from the centre of the blast to the tree's centre (R = DESTRUCTION[size].r):
//   up to 1.2   shattered: a splintered stump and splinters;
//   up to 2.5   snapped: falls away from the blast (within 25 degrees, DESTRUCTION.snapSpread is the draw's half range),
//               the crown loses nearly all its clumps; a fallen or shattered tree is not touched again, a stripped or
//               bare one falls the same way;
//   up to 4     stripped: clumps on the side facing the blast come off, the more of them the closer the tree stands, and
//               that side is scorched. Stripped again it loses more, and becomes bare when only BARE_AT clumps are left.
// A tree that is already further down the ladder than its zone prescribes stays where it is: nothing is ever restored.
//
// Seeded: every random choice is drawn from a stream of (match.seed, the number of this blast, the tree's index), so
// the same events on the same seed give the same state, whatever else happened. match.rng is never touched. A blast
// costs time in proportion to the trees near it only; there is no cap.
//
// The event log (match.destruction.log, in the order they happened; issue #80 builds on it): every event that moves a
// tree down its ladder, with the match time it happened at:
//   {type: 'blast', t, x, z, size}   detonate
//   {type: 'fall', t, id, dx, dz}    a fall of issue #33 (trees.js startFall -> recordFall; t is when it starts)
//   {type: 'crush', t, id}           crushTree
//   {type: 'clear', t, id}           a building cleared the tree (structures.js fellTrees -> clearTree)
// replay(game, log) on a fresh match of the same seed sets game.time to each event's t and applies it, which rebuilds
// exactly the same destruction state (fall and debris times included) and the same log, plus trees.js's record of
// #33 falls (match.felled, match.fallen, match.falls). Nothing else: a 'clear' does not clear the navigation (that is
// the building's, structures.js), and the craters go into match.craters but the ground is not dug. It leaves
// game.time at the last event's t (a chain fall's t may lie ahead of the events after it). A blast's own falls are not logged: the
// blast decides them again. match.craters is not the log: it is the list of marks on the ground (combat.js's misses
// add theirs to it too), and the blast's crater there carries its radius and depth.
//
// The blast also adds a crater {x, z, r, depth, size} to match.craters and a 'crater' event. Digging the ground, the
// 3 m limit and the navigation are issue #78's; fall events are trees.js's 'felled' events.
//
// The ground under a blast's broken trees reopens once, for all of them together: every tree the blast fells or
// shatters goes into match.falls (trees.js) with the same `down` time (the last of them to be down), so stepTrees
// relabels the navigation (structures.js fellTrees) once per blast, not once per tree. Their fall plans keep their own
// times; only the navigation waits for the last. A Bison's felling (trees.js) keeps its own times.
//
// Imports: destruction.js and trees.js import each other (trees.js writes its falls here, a blast starts trees.js
// falls). That is safe because neither module uses the other's exports at load time, only inside functions.

import { someCircleNear } from './structures.js';
import { hash2, DEFAULT_SEED } from './rng.js';
import { isTreeKind, sampleHeight } from '../world/level.js';
import { shatterDown, startFall } from './trees.js';
import { RULES } from './rules.js';

export const TREE_STATES = ['standing', 'stripped', 'bare', 'fallen', 'crushed', 'shattered'];
export const BUSH_STATES = ['standing', 'burnt', 'gone'];
export const ROCK_STATES = ['intact', 'cracked', 'rubble'];
const LADDERS = { tree: TREE_STATES, bush: BUSH_STATES, rock: ROCK_STATES };

export const CLUMPS = 12; // numbered foliage clumps of every tree model
export const BARE_AT = 3; // a stripped tree with this many clumps or fewer left becomes bare
export const TREE_HEIGHT = 8; // metres at scale 1: how far a fallen tree reaches (half of it to the centre of the trunk)
export const DESTRUCTION = {
  small: { r: 2.5, depth: 0.8 }, // crater about 5 m across, 0.8 m deep
  large: { r: 5, depth: 1.8 }, // about 10 m across, 1.8 m deep
  zones: { shatter: 1.2, snap: 2.5, strip: 4 }, // multiples of the crater radius
  snapSpread: 20 * Math.PI / 180, // a snapped tree falls within this of straight away (the limit is 25 degrees)
  fallSpan: 1, // seconds over which the trees of one blast start to fall, nearest first
};

const ALL = (1 << CLUMPS) - 1;
const isTree = (p) => p.blocks && isTreeKind(p.kind); // as trees.js isPine
const popcount = (m) => { let n = 0; for (; m; m &= m - 1) n++; return n; };
const TAU = Math.PI * 2;

/**
 * The pieces of debris of a match (see the header), in the order they were thrown. Stored flat (x, z, y, yaw, t, delay in
 * one Float64Array, the clump in an Int8Array, the tree id in an array) so a blast that throws 2,000 pieces makes no
 * object per piece for the collector to copy (#92). Read as plain objects: at(k), for..of, some(fn), JSON (toJSON).
 */
export class DebrisList {
  constructor() { this.length = 0; this.num = new Float64Array(6 * 256); this.clumps = new Int8Array(256); this.trees = []; }
  add(tree, clump, x, z, y, yaw, t, delay) {
    const k = this.length;
    if (k === this.clumps.length) {
      const num = new Float64Array(this.num.length * 2); num.set(this.num); this.num = num;
      const cl = new Int8Array(this.clumps.length * 2); cl.set(this.clumps); this.clumps = cl;
    }
    const b = k * 6, num = this.num;
    num[b] = x; num[b + 1] = z; num[b + 2] = y; num[b + 3] = yaw; num[b + 4] = t; num[b + 5] = delay;
    this.clumps[k] = clump;
    this.trees.push(tree);
    this.length = k + 1;
  }
  /** Piece k as {tree, clump, kind, x, z, y, yaw, t, delay} (a new object). */
  at(k) {
    const b = k * 6, num = this.num, clump = this.clumps[k];
    return { tree: this.trees[k], clump, kind: clump < 0 ? 'splinter' : 'clump', x: num[b], z: num[b + 1], y: num[b + 2], yaw: num[b + 3], t: num[b + 4], delay: num[b + 5] };
  }
  *[Symbol.iterator]() { for (let k = 0; k < this.length; k++) yield this.at(k); }
  some(fn) { for (let k = 0; k < this.length; k++) if (fn(this.at(k), k)) return true; return false; }
  toJSON() { return Array.from(this); }
}

/** The destruction state of a new match (called by trees.js initTrees). */
export function initDestruction(match) {
  match.destruction = { n: 0, log: [], things: new Map(), debris: new DebrisList() }; // n blasts so far; log: the events (see the header)
  match.craters ??= [];
}

const dOf = (game) => game.destruction ?? (initDestruction(game), game.destruction);
const seedOf = (game) => game.seed ?? DEFAULT_SEED;
const now = (game) => game.time ?? 0;
// detonate's per-tree random stream, the tree's own for the blast: reseed(seed, n, i) then rng() gives mulberry32 seeded
// with hash2(seed, n, i), without a closure per tree (#92), one tree at a time.
let rngState = 0;
const reseed = (seed, a, b) => { rngState = (hash2(seed, a, b) * 4294967296) >>> 0; };
function rng() {
  rngState = (rngState + 0x6d2b79f5) >>> 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// detonate's scratch, kept between blasts: a stamp per level prop (a circle in two bins counted once) and the trees in reach.
let seenAt = new Int32Array(0), seenRound = 0, nearI = new Int32Array(64), nearD = new Float64Array(64), order = new Int32Array(64);
const grownI = (a) => { const g = new Int32Array(a.length * 2); g.set(a); return g; };
const grownD = (a) => { const g = new Float64Array(a.length * 2); g.set(a); return g; };

const indexCache = new WeakMap(); // level.props -> Map id -> index
const indexOf = (game, id) => {
  let m = indexCache.get(game.level.props);
  if (!m) { m = new Map(); game.level.props.forEach((p, i) => m.set(p.id, i)); indexCache.set(game.level.props, m); }
  return m.get(id);
};

/** The record of tree/bush/rock `id`, or null while it is untouched. */
export const thingOf = (game, id) => game.destruction?.things.get(id) ?? null;

/** The state name of thing `id` of `kind` ('tree', 'bush' or 'rock'). */
export const stateOf = (game, kind, id) => thingOf(game, id)?.state ?? LADDERS[kind][0];

/** The state name of tree `id`. */
export const treeState = (game, id) => stateOf(game, 'tree', id);

/** True while tree `id` stands (standing, stripped or bare): it can still be felled, and gives cover. */
export const treeStanding = (game, id) => LADDERS.tree.indexOf(treeState(game, id)) <= 2;

/**
 * Moves thing `id` down its ladder to `state`. Returns true when it moved; a move to the same or an earlier state does
 * nothing (false): the one place that guarantees nothing is ever restored. `kind` is 'tree', 'bush' or 'rock'.
 */
export function advance(game, kind, id, state) {
  const ladder = LADDERS[kind], to = ladder.indexOf(state);
  if (to < 0) throw new Error(`destruction: ${state} is not a ${kind} state`);
  const d = dOf(game);
  let rec = d.things.get(id);
  if (!rec) {
    if (to === 0) return false;
    rec = kind === 'tree' ? { kind, i: indexOf(game, id), state: ladder[0], off: 0, scorch: null, fall: null } : { kind, state: ladder[0] };
    d.things.set(id, rec);
  }
  if (to <= ladder.indexOf(rec.state)) return false;
  rec.state = state;
  return true;
}

/** The record of tree `p` (index `i`), made now (standing, nothing off) when it has none; the caller then advances it. */
function treeRec(game, p, i) {
  const d = dOf(game);
  let rec = d.things.get(p.id);
  if (!rec) { rec = { kind: 'tree', i, state: 'standing', off: 0, scorch: null, fall: null }; d.things.set(p.id, rec); }
  return rec;
}

/** The bearing (radians) of foliage clump `k` of the tree with level index `i`, round its crown (fixed for the seed). */
export const clumpBearing = (game, i, k) =>
  hash2(seedOf(game), i, -1) * TAU / CLUMPS + k * TAU / CLUMPS + (hash2(seedOf(game) ^ 0x51ed, i, k) - 0.5) * 0.4;

const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/**
 * angDiff(a, b) <= PI / 2, for the cost of one cosine: atan2(s, c) lies within a quarter turn exactly when c >= 0. Only
 * where c is all but 0 (atan2 may round onto PI / 2 there) is angDiff itself asked, so the answer is always the same.
 */
const withinQuarter = (a, b) => { const c = Math.cos(a - b); return c > 1e-9 ? true : c < -1e-9 ? false : angDiff(a, b) <= Math.PI / 2; };

/** A fall plan: tree at (px, pz) falls along unit (dx, dz) from time t; `delay` seconds after the blast. */
function planFall(game, p, t, delay, dx, dz) {
  const reach = TREE_HEIGHT * (p.scale ?? 1) / 2;
  return { t, delay, dx, dz, yaw: Math.atan2(dz, dx), lieX: p.x + dx * reach, lieZ: p.z + dz * reach, dur: RULES.trees.fallTime };
}

/**
 * Records that pine `p` of the match falls from `t` along (dx, dz): trees.js startFall calls it for every fall of issue
 * #33 (a tank, a chain, a missed shell). The tree moves to 'fallen' unless it already is (or lower); its crown stays.
 */
export function recordFall(game, p, t, dx, dz) {
  if (!advance(game, 'tree', p.id, 'fallen')) return false;
  thingOf(game, p.id).fall = planFall(game, p, t, 0, dx, dz);
  dOf(game).log.push({ type: 'fall', t, id: p.id, dx, dz });
  return true;
}

/** Tree `id` was driven over while it lay: fallen -> crushed (issue #80). Returns true when it moved. */
export function crushTree(game, id) {
  if (thingOf(game, id)?.state !== 'fallen' || !advance(game, 'tree', id, 'crushed')) return false;
  dOf(game).log.push({ type: 'crush', t: now(game), id });
  return true;
}

/**
 * A building cleared pine `p` (structures.js fellTrees): it is gone, as a shattered tree with nothing to show (no
 * crown, no fall, no debris), so no blast breaks it again. Only a tree still standing here; returns true when it moved.
 */
export function clearTree(game, p) {
  if (!isTree(p) || !treeStanding(game, p.id)) return false;
  const i = indexOf(game, p.id);
  if (i === undefined) return false;
  const rec = treeRec(game, p, i);
  advance(game, 'tree', p.id, 'shattered');
  rec.off = ALL;
  rec.fall = null;
  dOf(game).log.push({ type: 'clear', t: now(game), id: p.id });
  return true;
}

/** Throws piece `kind` of tree `p` (clump `k`, -1 for a splinter) away from the blast, `scale` times as far: it lands, and stays. */
function throwPiece(game, p, k, kind, bearing, rng, spread, delay, scale) {
  const a = bearing + (rng() - 0.5) * spread, dist = (1.5 + rng() * 3.5) * scale;
  const x = p.x + Math.cos(a) * dist, z = p.z + Math.sin(a) * dist;
  dOf(game).debris.add(p.id, k, x, z, sampleHeight(game.level, x, z), rng() * TAU, now(game), delay); // kind: k < 0 is a splinter
}

/** Drops every clump of `mask` that is still on tree `p` as debris and marks it gone. */
function tearOff(game, p, rec, mask, away, rng, delay, scale) {
  mask &= ~rec.off;
  for (let k = 0; k < CLUMPS; k++) if (mask & (1 << k)) throwPiece(game, p, k, 'clump', away, rng, 1.2, delay, scale);
  rec.off |= mask;
}

function shatter(game, p, rec, away, rng, delay, scale) {
  const lieing = rec.state === 'fallen' || rec.state === 'crushed';
  tearOff(game, p, rec, ALL, away, rng, delay, scale);
  const n = 5 + Math.floor(rng() * 4);
  for (let s = 0; s < n; s++) throwPiece(game, p, -1, 'splinter', away, rng, lieing ? TAU : 1.6, delay, scale);
  advance(game, 'tree', p.id, 'shattered');
  rec.fall = null;
  shatterDown(game, p, now(game) + delay);
}

function snap(game, p, rec, away, rng, delay, scale) {
  const a = away + (rng() * 2 - 1) * DESTRUCTION.snapSpread, dx = Math.cos(a), dz = Math.sin(a);
  let left = ALL & ~rec.off, kept = 0;
  for (let k = 0; k < CLUMPS; k++) if ((left & (1 << k)) && kept < 2 && rng() < 0.1) { left &= ~(1 << k); kept++; } // it may keep a clump or two
  tearOff(game, p, rec, left, away, rng, delay, scale);
  advance(game, 'tree', p.id, 'fallen');
  rec.fall = planFall(game, p, now(game) + delay, delay, dx, dz);
  startFall(game, p, rec.fall.t, dx, dz);
}

function strip(game, p, rec, bearing, f, rng, delay, scale) {
  let facing = 0; // a bit per clump on the side facing the blast (no array per tree, #92)
  for (let k = 0; k < CLUMPS; k++) if (!(rec.off & (1 << k)) && withinQuarter(clumpBearing(game, rec.i, k), bearing)) facing |= 1 << k;
  let mask = 0;
  for (let k = 0; k < CLUMPS; k++) if ((facing & (1 << k)) && rng() < 0.15 + 0.7 * f) mask |= 1 << k;
  if (!mask) { // something always comes off: the facing clump nearest the blast, else the nearest left at all
    let best = -1, bd = Infinity;
    for (let k = 0; k < CLUMPS; k++) {
      if (rec.off & (1 << k)) continue;
      const dd = angDiff(clumpBearing(game, rec.i, k), bearing);
      if (dd < bd) { bd = dd; best = k; }
    }
    mask = 1 << best;
  }
  tearOff(game, p, rec, mask, bearing + Math.PI, rng, delay, scale);
  rec.scorch = bearing;
  const left = CLUMPS - popcount(rec.off);
  if (left <= BARE_AT) { tearOff(game, p, rec, ALL, bearing + Math.PI, rng, delay, scale); advance(game, 'tree', p.id, 'bare'); }
  else advance(game, 'tree', p.id, 'stripped');
}

/**
 * A shell of `size` ('small' or 'large') lands at (x, z): the crater, and what the blast does to every tree within
 * 4 crater radii, all decided now (see the header). `game` is a match. Returns {n, crater, trees: [{id, from, to}]}
 * (the trees whose state changed, nearest first), so a caller can announce them.
 */
export function detonate(game, x, z, size) {
  const spec = DESTRUCTION[size];
  if (!spec || !spec.r) throw new Error(`detonate: size must be 'small' or 'large', got ${size}`);
  const d = dOf(game), n = d.n++, R = spec.r, scale = size === 'large' ? 1.25 : 0.85;
  d.log.push({ type: 'blast', t: now(game), x, z, size });
  const falls0 = game.falls?.length ?? 0; // the trees this blast brings down go into match.falls from here
  const crater = { x, z, r: R, depth: spec.depth, size };
  game.craters.push(crater);
  game.events?.push({ type: 'crater', x, z, r: R });
  // The trees within reach, nearest first (ties by level index), gathered into reused scratch (no set, map or object
  // per tree: #92, a blast in a wood must leave little garbage behind).
  const props = game.level.props, reach = R * DESTRUCTION.zones.strip;
  if (seenAt.length < props.length) seenAt = new Int32Array(props.length);
  if (++seenRound === 0x7fffffff) { seenAt.fill(0); seenRound = 1; }
  const round = seenRound;
  let k = 0;
  someCircleNear(game.level, x, z, reach + 3, (c) => {
    if (seenAt[c.i] === round || !isTree(c.p)) return false;
    seenAt[c.i] = round;
    const dist = Math.hypot(c.p.x - x, c.p.z - z);
    if (dist > reach) return false;
    if (k === nearI.length) { nearI = grownI(nearI); nearD = grownD(nearD); }
    nearI[k] = c.i; nearD[k] = dist; k++;
    return false;
  });
  if (order.length < k) order = new Int32Array(nearI.length);
  for (let j = 0; j < k; j++) order[j] = j;
  const ord = order.subarray(0, k).sort((a, b) => nearD[a] - nearD[b] || nearI[a] - nearI[b]);
  const changed = [], seed = seedOf(game);
  for (let j = 0; j < k; j++) {
    const i = nearI[ord[j]], dist = nearD[ord[j]], p = props[i];
    const before = treeState(game, p.id);
    reseed(seed, n, i);
    const z0 = dist / R, away = dist > 1e-6 ? Math.atan2(p.z - z, p.x - x) : rng() * TAU;
    const zones = DESTRUCTION.zones;
    const delay = (z0 <= zones.shatter ? z0 / zones.shatter * 0.3 : 0.15 + Math.min(1, (z0 - zones.shatter) / (zones.snap - zones.shatter)) * (DESTRUCTION.fallSpan - 0.15));
    const cur = LADDERS.tree.indexOf(before);
    if (z0 <= zones.shatter) {
      if (cur < 5) shatter(game, p, treeRec(game, p, i), away, rng, delay, scale);
    } else if (z0 <= zones.snap) {
      if (cur < 3) snap(game, p, treeRec(game, p, i), away, rng, delay, scale);
    } else if (cur < 2) {
      strip(game, p, treeRec(game, p, i), away + Math.PI, 1 - (z0 - zones.snap) / (zones.strip - zones.snap), rng, delay, scale);
    }
    const after = treeState(game, p.id);
    if (after !== before) changed.push({ id: p.id, from: before, to: after });
  }
  if (game.falls && game.falls.length > falls0 + 1) { // one shared down time: one relabel of the navigation (see the header)
    let down = -Infinity;
    for (let k = falls0; k < game.falls.length; k++) down = Math.max(down, game.falls[k].down);
    for (let k = falls0; k < game.falls.length; k++) game.falls[k].down = down;
  }
  return { n, crater, trees: changed };
}

/**
 * Replays the event log `events` (see the header) on `game`, a fresh match of the same seed: game.time is set to each
 * event's t before it is applied, and stays at the last one's. Rebuilds the destruction state, the same log and
 * trees.js's felled/fallen record, not the navigation of a clear (see the header). Throws on an unknown event type or
 * prop id.
 */
export function replay(game, events) {
  const prop = (e) => {
    const i = indexOf(game, e.id);
    if (i === undefined) throw new Error(`replay: ${e.type} event of unknown prop id ${e.id}`);
    return game.level.props[i];
  };
  for (const e of events) {
    game.time = e.t;
    if (e.type === 'blast') detonate(game, e.x, e.z, e.size);
    else if (e.type === 'fall') startFall(game, prop(e), e.t, e.dx, e.dz);
    else if (e.type === 'crush') { prop(e); crushTree(game, e.id); }
    else if (e.type === 'clear') clearTree(game, prop(e));
    else throw new Error(`replay: unknown event ${e.type}`);
  }
  return game;
}

/** The whole destruction state as plain data (sorted by id), for saving or comparing. */
export function snapshot(game) {
  const d = dOf(game);
  const things = [...d.things.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([id, r]) => ({ id, ...r }));
  return JSON.parse(JSON.stringify({ n: d.n, things, craters: game.craters, debris: d.debris }));
}
