// Power and cables (issue #234). Pure JavaScript, part of the match (src/sim/match.js), no randomness: the page and the server agree step for step.
//
// Everything of a side joined by whole cables is one network. It has what its sources make (RULES.power: a finished HQ `hq`, a finished Plant
// `plant`), and each Workshop, Tank Works and turret in it uses RULES.power.use, a rising one too (it keeps its share). Short of power the buildings
// built last stop first: by id, the first ones get it. A building alone is a network of its own.
//
// match.cables = [{id, side, a, b, points, length, count, pieces}] in the order they were laid; a cable is never taken away.
//   a, b     the ids of the buildings it joins; `b` null while it is being laid (then it joins nothing)
//   points   the whole way [{x, z}], from the edge of `a` to the edge of `b`, on tenths of a metre (so the wire carries it exactly)
//   count    how many pieces the whole way has; `pieces` those that lie: every PIECE metres of the way, the last one shorter
//   piece    {id, cable, side, kind: 'cable', k, x0, z0, x1, z1, via, x, z, length, hp, seen, live}: its ends, the corners between them, the
//            point half way (where shots aim), its health (0: cut), who has ever seen it, and `live`: whether current runs through it. In a cable that
//            is cut or not finished, it runs from each end that has power up to the first gap
// Ids of pieces start at CABLE_ID, one after the other along a cable; from where its way changed (turnCable) they go on from a new number. Cables never block driving: nothing here touches the grids.
// match.cableRev counts every change of a cable.
//
// Worked out again (updatePower) only when a building is placed, finished or lost, or a cable changed. It sets on every building `powered` (a
// source: finished; a ruin: false) and on a Plant `feeds`, how many buildings in its network get power; on every piece `live`.
// What power does: build.js (no production), structures.js (no upgrade), hq_defence.js (no turret fires).
// A blackout (jammer.js, issue #264) turns `powered` off, and `dark` on, for the buildings in its circle; match.blackoutRev is part of the cache key.
// powerOf is the pure part; it also works on the page's own lists of buildings and cables.
//
// The way of a new cable (cablePlan): from the nearest building, measured straight from edge to edge, of a network with power to spare; a source needs
// none and is joined only when a building is so near that the cable is free. At most CLOSE metres apart it goes straight. Else along ground that can
// be driven (no wrecks, every ground alike), the shortest way round what blocks. An enemy building its side has not seen blocks nothing there
// (structures.js knownSalvageNav): way, price and refusal say nothing of it. The Mule finds it when it gets there (jobs.js meets).
//
// Events: {type: 'cableLaid', id (cable), side, a, b, x, z} when a cable joins its two buildings (own side only); {type: 'cableCut' | 'cableMended', id (piece),
// cable, side, x, z} where it is seen, and to its owner.

import { blockBases, nearestDrivable, regionAt, segmentClear } from '../world/navgrid.js';
import { findNavPath } from './navpath.js';
import { RULES } from './rules.js';
import { knownSalvageNav } from './structures.js'; // structures.js imports from here too: safe, both are only used inside functions
import { visibleTo } from './vision.js';
import { blackoutAt } from './jammer.js';

export const PIECE = 10; // metres of cable in one piece (cable_view.js draws the same pieces)
export const CABLE_ID = 400000; // the first piece id: above the buildings (200000) and what is kept for mines (300000)
const CABLE_END = 500000;
const CLOSE = 6; // metres between two buildings up to which the cable between them goes straight
const STAND_OFF = 3; // metres from a building where its cable reaches the ground that can be driven
const FIND = 12; // metres round that point in which drivable ground is looked for
const TRIES = 3; // buildings tried, the nearest first, before a place counts as out of reach
const FLAT = { uphillK: 0, waterFactor: 1 }, FLAT_SPEED = 9; // every ground alike: the shortest way, not the quickest

/** True for the id of a piece of cable. */
export const isPieceId = (id) => id >= CABLE_ID && id < CABLE_END;

/** What a finished building of `kind` makes: 0 for one that makes none. */
export const makes = (kind) => (kind === 'hq' ? RULES.power.hq : kind === 'plant' ? RULES.power.plant : 0);
export const isSource = (kind) => kind === 'hq' || kind === 'plant';
/** What a building of `kind` uses. */
export const uses = (kind) => (isSource(kind) ? 0 : RULES.power.use);

/** The price of `length` metres of one cable: the first RULES.power.freeCable are free. A whole number. */
export const cableCost = (length) => Math.round(Math.max(0, length - RULES.power.freeCable) * RULES.power.cost);
/** The price to mend `piece`: what that much cable costs. */
export const mendCost = (piece) => Math.round(piece.length * RULES.power.cost);

/** The piece with this id, or null; also when it is cut. */
export function pieceOf(match, id) {
  for (const c of match.cables ?? []) {
    const last = c.pieces[c.pieces.length - 1];
    if (!last || id < c.pieces[0].id || id > last.id) continue;
    const p = c.pieces[id - c.pieces[0].id] ?? null;
    if (p?.id === id) return p;
    const turned = c.pieces.find((k) => k.id === id); // its way changed: the numbers jump
    if (turned) return turned;
  }
  return null;
}

/** Whether cable `c` joins its two buildings: finished and not cut. */
const whole = (c) => c.b !== null && c.pieces.length > 0 && c.pieces.every((p) => p.hp > 0);

/**
 * The networks of `structures` ([{id, side, kind, built, ruin}], ruins left out) with `cables`: {nets, of}: `nets` [{members, made, used}] (members in
 * the order of `structures`), `of` a Map from a building's id to its network. `promised`: a source counts as soon as it rises.
 */
export function powerOf(structures, cables, { promised = false } = {}) {
  const live = structures.filter((s) => !s.ruin), root = new Map(live.map((s) => [s.id, s.id]));
  const top = (id) => { while (root.get(id) !== id) id = root.get(id); return id; };
  const broken = new Set((cables ?? []).filter((c) => !whole(c)).map((c) => c.id)); // by id: the page has a cable whose way changed as more than one run
  for (const c of cables ?? []) {
    if (!root.has(c.a) || !root.has(c.b) || broken.has(c.id)) continue;
    const a = top(c.a), b = top(c.b);
    root.set(Math.max(a, b), Math.min(a, b));
  }
  const nets = [], of = new Map(), byRoot = new Map();
  for (const s of live) {
    const r = top(s.id);
    let net = byRoot.get(r);
    if (!net) { net = { members: [], made: 0, used: 0 }; byRoot.set(r, net); nets.push(net); }
    net.members.push(s);
    of.set(s.id, net);
    if (promised || s.built >= 1) net.made += makes(s.kind);
    net.used += uses(s.kind);
  }
  return { nets, of };
}

/** Works the power of the match out again when something changed (see the header); cheap otherwise. */
export function updatePower(match) {
  const list = match.structures;
  let finished = 0, ruins = 0;
  for (const s of list) { if (s.built >= 1) finished++; if (s.ruin) ruins++; }
  const was = match.power, rev = match.cableRev ?? 0, dark = match.blackoutRev ?? 0;
  if (was && was.count === list.length && was.finished === finished && was.ruins === ruins && was.rev === rev && was.dark === dark) return was;
  const { nets, of } = powerOf(list, match.cables);
  for (const s of list) if (s.ruin) { s.powered = false; if (s.kind === 'plant') s.feeds = 0; }
  for (const net of nets) {
    let left = net.made, feeds = 0;
    for (const s of [...net.members].sort((a, b) => a.id - b.id)) {
      if (isSource(s.kind)) { s.powered = s.built >= 1; continue; }
      s.powered = left >= uses(s.kind);
      if (s.powered) { left -= uses(s.kind); feeds++; }
    }
    for (const s of net.members) if (s.kind === 'plant') s.feeds = s.built >= 1 ? feeds : 0;
  }
  const has = (id) => id !== null && (of.get(id)?.made ?? 0) > 0;
  for (const c of match.cables ?? []) {
    for (const p of c.pieces) p.live = false;
    if (has(c.a)) for (let k = 0; k < c.pieces.length && c.pieces[k].hp > 0; k++) c.pieces[k].live = true;
    if (has(c.b)) for (let k = c.pieces.length - 1; k >= 0 && c.pieces[k].hp > 0; k--) c.pieces[k].live = true;
  }
  // A blackout (issue #264, jammer.js): a building in a dark circle has no power while it lasts. Its network is left as it is: a Plant there
  // still feeds the buildings outside the circle (orchestrator, 18 December 2026: only the buildings inside go dark).
  for (const s of list) { s.dark = !s.ruin && blackoutAt(match, s.x, s.z); if (s.dark) s.powered = false; }
  return match.power = { count: list.length, finished, ruins, rev, dark, nets, of };
}

/** The power of the network of `structure`: {made, used}, or null for a ruin. `match` may be the page's own {structures, cables}. */
export function networkOf(match, structure) {
  const net = (match.cableRev === undefined ? powerOf(match.structures, match.cables) : updatePower(match)).of.get(structure.id);
  return net ? { made: net.made, used: net.used } : null;
}

/** Whether `structure` has power now: a source once it is finished. */
export function powered(match, structure) {
  updatePower(match);
  return structure.powered === true;
}

/** The power of `side` over all its networks, {made, used}; with more than one network it is a sum, not what one building can get. */
export function sidePower(match, side) {
  const out = { made: 0, used: 0 };
  for (const net of powerOf(match.structures.filter((s) => s.side === side), (match.cables ?? []).filter((c) => c.side === side)).nets) { out.made += net.made; out.used += net.used; }
  return out;
}

/** Takes `dmg` off piece `p` (nothing once it is cut); at 0 it is cut. Returns the damage done. */
export function damagePiece(match, p, dmg) {
  if (p.hp <= 0) return 0;
  const done = Math.min(dmg, p.hp);
  p.hp -= done;
  if (p.hp > 0) return done;
  p.hp = 0;
  match.cableRev++;
  match.events.push({ type: 'cableCut', id: p.id, cable: p.cable, side: p.side, x: p.x, z: p.z });
  return done;
}

/** The cut piece `p` is whole again. */
export function mendPiece(match, p) {
  p.hp = RULES.power.pieceHp;
  match.cableRev++;
  match.events.push({ type: 'cableMended', id: p.id, cable: p.cable, side: p.side, x: p.x, z: p.z });
}

// ---------- Shapes

const tenth = (v) => Math.round(v * 10) / 10 + 0; // never -0: the wire would make it 0

/** The length of the way `points`, metres. */
export function wayLength(points) {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  return sum;
}

/** How many pieces a cable of `length` metres has. */
export const pieceCount = (length) => Math.max(1, Math.ceil(length / PIECE - 1e-6));

/** The part of the way `points` between `from` and `to` metres along it: its two ends and the corners between. */
export function partOf(points, from, to) {
  const out = [];
  let s = 0;
  const at = (a, b, d, v) => { const t = d > 0 ? (v - s) / d : 0; return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }; };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], d = Math.hypot(b.x - a.x, b.z - a.z);
    if (!out.length && from <= s + d) out.push(at(a, b, d, from));
    if (out.length) {
      if (to <= s + d) { out.push(at(a, b, d, to)); return out; }
      if (s + d > from + 1e-9) out.push({ x: b.x, z: b.z });
    }
    s += d;
  }
  if (!out.length) out.push({ ...points[points.length - 1] });
  if (out.length === 1) out.push({ ...points[points.length - 1] });
  return out;
}

/** The ends, corners, middle and length of piece `k` of the way `points`, `length` metres long. */
export function pieceShape(points, length, k) {
  const from = k * PIECE, to = Math.min(length, from + PIECE), part = partOf(points, from, to), mid = partOf(points, (from + to) / 2, to)[0];
  const a = part[0], b = part[part.length - 1];
  return { x0: a.x, z0: a.z, x1: b.x, z1: b.z, via: part.slice(1, -1), x: mid.x, z: mid.z, length: to - from };
}

/** The line of piece `p`: [{x, z}, ...]. */
export const pieceLine = (p) => [{ x: p.x0, z: p.z0 }, ...p.via, { x: p.x1, z: p.z1 }];

/** The point of the line `points` nearest to (x, z): {x, z, d (metres to it), s (metres along)}. */
export function nearestOnLine(points, x, z, from = 0, to = Infinity) {
  let best = null, s = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], dx = points[i].x - a.x, dz = points[i].z - a.z, len = Math.hypot(dx, dz);
    if (s + len >= from && s <= to && len > 0) {
      const t = Math.max(Math.max(0, (from - s) / len), Math.min(Math.min(1, (to - s) / len), ((x - a.x) * dx + (z - a.z) * dz) / (len * len)));
      const px = a.x + dx * t, pz = a.z + dz * t, d = Math.hypot(px - x, pz - z);
      if (!best || d < best.d) best = { x: px, z: pz, d, s: s + t * len };
    }
    s += len;
  }
  return best ?? { x: points[0].x, z: points[0].z, d: Math.hypot(points[0].x - x, points[0].z - z), s: 0 };
}

/** Metres from (x, z) to piece `p`. */
export const pieceGap = (p, x, z) => nearestOnLine(pieceLine(p), x, z).d;

/**
 * What can be told or drawn of cable `c` from the pieces `known` (some of its own pieces, or copies, in order): one run for each row of pieces that follow
 * one another, in place and in number, {id, side, a, b, points (from the start of its first piece to the end of its last), pieces}. All that lies: one run (more when its way changed), or none.
 */
export function runsOf(c, known = c.pieces) {
  const out = [];
  let run = null;
  for (const p of known) {
    const last = run?.pieces[run.pieces.length - 1];
    if (!last || last.k + 1 !== p.k || last.id + 1 !== p.id) out.push(run = { id: c.id, side: c.side, a: c.a, b: c.b, points: null, pieces: [] });
    run.pieces.push(p);
  }
  for (const r of out) { const end = r.pieces[r.pieces.length - 1]; r.points = partOf(c.points, r.pieces[0].k * PIECE, end.k * PIECE + end.length); }
  return out;
}

// ---------- Laying

/** A cable of `side` from building `a` along `points` begins: nothing lies yet. `b` null: it is being laid. Returns it. */
export function startCable(match, side, a, points, b = null) {
  const length = wayLength(points), c = { id: ++match.nextCable, side, a, b, points, length, count: pieceCount(length), first: CABLE_ID + match.nextPiece, pieces: [] };
  match.nextPiece += c.count;
  match.cables.push(c);
  match.cableRev++;
  return c;
}

/** The way of `c`, still being laid, goes on otherwise: `points` is the whole of it, the same as before as far as it lies. */
export function turnCable(match, c, points) {
  const there = c.pieces.length;
  c.points = points; c.length = wayLength(points); c.count = pieceCount(c.length);
  c.first = CABLE_ID + match.nextPiece - there; // the numbers it had kept may end where the next cable's begin
  match.nextPiece += c.count - there;
  match.cableRev++;
}

/** The pieces of `c` that end within the first `metres` of its way are there. */
export function layTo(match, c, metres) {
  while (c.pieces.length < c.count && Math.min(c.length, (c.pieces.length + 1) * PIECE) <= metres + 1e-6) {
    const k = c.pieces.length;
    c.pieces.push({ id: c.first + k, cable: c.id, side: c.side, kind: 'cable', k, ...pieceShape(c.points, c.length, k), hp: RULES.power.pieceHp, seen: [c.side === 0, c.side === 1], live: false });
    match.cableRev++;
  }
}

/** Metres of `c` that lie. */
export const laidOf = (c) => Math.min(c.length, c.pieces.length * PIECE);

/** The last of `c` is laid and it joins building `b`. */
export function joinCable(match, c, b) {
  layTo(match, c, c.length);
  c.b = b;
  match.cableRev++;
  const end = c.points[c.points.length - 1];
  match.events.push({ type: 'cableLaid', id: c.id, side: c.side, a: c.a, b, x: end.x, z: end.z });
}

/** What each side has ever seen of the other's cables (structures.js stepStructures, every SEEN_EVERY s). */
export function seeCables(match) {
  for (const c of match.cables ?? []) {
    const foe = 1 - c.side;
    for (const p of c.pieces) if (!p.seen[foe] && pieceSeen(match, foe, p)) p.seen[foe] = true;
  }
}

/** Whether `side` sees the middle or an end of piece `p` now. */
export const pieceSeen = (match, side, p) => visibleTo(match, side, p.x, p.z) || visibleTo(match, side, p.x0, p.z0) || visibleTo(match, side, p.x1, p.z1);

// ---------- The way of a new cable

/** The point of footprint `f` nearest to (x, z); (x, z) itself inside it. */
function edgePoint(f, x, z) {
  const c = Math.cos(f.heading), s = Math.sin(f.heading), dx = x - f.x, dz = z - f.z;
  const u = Math.max(-f.length / 2, Math.min(f.length / 2, dx * c + dz * s)), v = Math.max(-f.width / 2, Math.min(f.width / 2, -dx * s + dz * c));
  return { x: f.x + u * c - v * s, z: f.z + u * s + v * c };
}

/** The nearest points of two footprints: {p (on a), q (on b), gap}. */
function between(a, b) {
  const near = edgePoint(a, b.x, b.z), q = edgePoint(b, near.x, near.z), p = edgePoint(a, q.x, q.z);
  return { p, q, gap: Math.hypot(q.x - p.x, q.z - p.z) };
}

/** Metres between two footprints, edge to edge. */
export const gapOf = (a, b) => between(a, b).gap;

const flatGrids = new WeakMap(); // match -> its scratch grid for cableWay: rewritten by every call, kept for its buffers

/** The grid without wrecks, every drivable cell alike, the footprints `blocked` (not built yet) taken. */
function flatGrid(match, nav, blocked) {
  let grid = flatGrids.get(match);
  if (!grid || grid.speed.length !== nav.speed.length) flatGrids.set(match, grid = { ...nav, speed: new Float32Array(nav.speed.length), fellTree: null });
  grid.region = nav.region;
  const { speed } = nav, flat = grid.speed;
  for (let i = 0; i < flat.length; i++) flat[i] = speed[i] > 0 ? FLAT_SPEED : 0;
  if (blocked.length) blockBases(grid, blocked);
  return grid;
}

/**
 * The way of a cable of `side` between the footprints `a` and `b` (`blocked`: those not on the grid yet), [{x, z}] on tenths of a metre, or null: none, as
 * far as that side knows. `a` of no length is a point the cable has reached: it goes on from there.
 */
export function cableWay(match, side, a, b, blocked = []) {
  const { p, q, gap } = between(a, b);
  let way = [p, q];
  if (gap > CLOSE) {
    const nav = knownSalvageNav(match, side), grid = flatGrid(match, nav, blocked), off = a.length ? STAND_OFF : 0, ux = (q.x - p.x) / gap, uz = (q.z - p.z) / gap;
    const from = nearestDrivable(grid, p.x + ux * off, p.z + uz * off, FIND), region = from ? regionAt(grid, from.x, from.z) : 0;
    const to = from && nearestDrivable(grid, q.x - ux * STAND_OFF, q.z - uz * STAND_OFF, FIND, region);
    if (!to) return null;
    const route = segmentClear(grid, from, to) ? [from, to] : findNavPath(grid, from, to, FLAT)?.points;
    if (!route) return null;
    way = [edgePoint(a, route[0].x, route[0].z), ...route, edgePoint(b, route[route.length - 1].x, route[route.length - 1].z)];
  }
  way = way.map((k) => ({ x: tenth(k.x), z: tenth(k.z) }));
  const out = way.filter((k, i) => !i || k.x !== way[i - 1].x || k.z !== way[i - 1].z);
  if (out.length < 2) out.push({ x: tenth(out[0].x + 0.1), z: out[0].z }); // two buildings that touch: a cable all the same
  return out;
}

/** The buildings among `list` nearest to footprint `fp` first (edge to edge, then the lowest id). */
const nearestFirst = (list, fp) => list.map((s) => ({ s, gap: gapOf(s, fp) })).sort((a, b) => a.gap - b.gap || a.s.id - b.s.id);

/**
 * The cable a new building of `kind` of `side` on footprint `fp` gets now: {ok: true, a, points, length, cost}, or with `a` null when it needs none
 * (a source with no building near), or {ok: false, reason: 'power' (no network has power to spare) | 'unreachable'}. Pure; `underway` the
 * cables' start buildings of other jobs on their way, [building id]: they have their power already.
 */
export function cablePlan(match, side, kind, fp, { underway = [] } = {}) {
  const { nets, of } = powerOf(match.structures.filter((s) => s.side === side), match.cables), source = isSource(kind);
  for (const id of underway) { const net = of.get(id); if (net) net.used += RULES.power.use; }
  const open = nets.filter((n) => source || n.made - n.used >= uses(kind));
  const near = nearestFirst(open.flatMap((n) => n.members), fp);
  const alone = { ok: true, a: null, points: null, length: 0, cost: 0 };
  if (!near.length) return source ? alone : { ok: false, reason: 'power' };
  for (const { s, gap } of near.slice(0, source ? 1 : TRIES)) {
    if (source && gap > RULES.power.freeCable) break;
    const points = cableWay(match, side, s, fp, [fp]);
    if (!points) continue;
    const length = wayLength(points);
    if (source && length > RULES.power.freeCable) break;
    return { ok: true, a: s.id, points, length, cost: cableCost(length) };
  }
  return source ? alone : { ok: false, reason: 'unreachable' };
}

/**
 * Whether `side` may order a building of `kind` on footprint `fp`: whether a network has power to spare for it, with everything `planned` ([{kind,
 * ...footprint, from}], jobs.js plannedOf) built, in that order, the sources first; `from` the building a job under way already lays its cable from. A
 * source that rises or is ordered counts as made. {ok, a, spare, near}: `near` the building or the one of `planned` it would be joined to, or without power
 * to spare the nearest of any (null: none, or a source that stands alone); `a` the id of the building it would be joined to (null: one that is only
 * ordered, or none needed), `spare` the most power any network has left before it.
 */
export function spareFor(match, side, kind, fp, planned = []) {
  const p = powerOf(match.structures.filter((s) => s.side === side), match.cables, { promised: true });
  const nets = p.nets.map((n) => ({ made: n.made, used: n.used, members: [...n.members] })), at = new Map(p.nets.map((n, i) => [n, nets[i]]));
  const nearest = (need, f) => {
    let best = null;
    for (const net of nets) if (need === 0 || net.made - net.used >= need) for (const s of net.members) { const gap = gapOf(s, f); if (!best || gap < best.gap) best = { net, s, gap }; }
    return best;
  };
  const take = (job) => {
    if (isSource(job.kind)) {
      const near = nearest(0, job);
      if (near && near.gap <= RULES.power.freeCable) { near.net.made += makes(job.kind); near.net.members.push(job); } else nets.push({ made: makes(job.kind), used: 0, members: [job] });
      return;
    }
    const net = at.get(p.of.get(job.from)) ?? nearest(uses(job.kind), job)?.net;
    if (net) { net.used += uses(job.kind); net.members.push(job); }
  };
  for (const job of planned) if (isSource(job.kind)) take(job);
  for (const job of planned) if (!isSource(job.kind)) take(job);
  const spare = nets.reduce((most, n) => Math.max(most, n.made - n.used), 0);
  if (isSource(kind)) {
    const near = nearest(0, fp);
    return { ok: true, a: null, spare, near: near && near.gap <= RULES.power.freeCable ? near.s : null };
  }
  const near = nearest(uses(kind), fp);
  return { ok: !!near, a: near && p.of.has(near.s.id) ? near.s.id : null, spare, near: (near ?? nearest(0, fp))?.s ?? null };
}

/**
 * The cable a building of `kind` of `side` on footprint `fp` would get, for the placing screen: {ok, reason: null | 'power' | 'unreachable', points, length,
 * cost, whole}. `planned` as for spareFor. `whole` false (while the outline moves): no way is looked for, `points` is the straight line, `cost` 0. Without
 * power it is that line too. `points` null: no cable (a source that stands alone, or no building at all). Pure: the Mule works its own out when it sets off.
 */
export function cablePreview(match, side, kind, fp, planned, whole) {
  const { ok, a, near } = spareFor(match, side, kind, fp, planned), none = { ok, reason: ok ? null : 'power', points: null, length: 0, cost: 0, whole };
  if (!near) return none;
  const { p, q } = between(near, fp), straight = { ...none, points: [p, q] };
  if (!ok || !whole) return straight;
  if (isSource(kind) && near.id !== undefined) return { ...none, ...cablePlan(match, side, kind, fp) };
  const points = cableWay(match, side, near, fp, a === null ? [fp, near] : [fp]);
  if (points) { const length = wayLength(points); return { ...none, points, length, cost: cableCost(length) }; }
  const other = a === null ? null : cablePlan(match, side, kind, fp); // no way from there: from the next
  return other?.ok ? { ...none, ...other } : { ...straight, ok: false, reason: 'unreachable' };
}
