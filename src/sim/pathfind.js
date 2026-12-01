// A* over hexes with travel time as cost. Used by the generator and rule checks,
// not to steer the tank (the tank has its own navigation grid).

import { HEX_SPACING, hexDistance, neighbors } from './hex.js';
import { SPEED } from './terrain.js';
import { canCross, inBounds, indexOf, terrainAt } from './hexmap.js';

const MAX_SPEED = Math.max(...SPEED); // fastest terrain, for the A* estimate

/** Drive time in seconds from the middle of a to the middle of b (neighbours). */
export function stepCost(map, a, b) {
  return (HEX_SPACING / 2) / SPEED[terrainAt(map, a.col, a.row)] +
    (HEX_SPACING / 2) / SPEED[terrainAt(map, b.col, b.row)];
}

// Binary min-heap of [priority, order, index]; `order` makes ties deterministic.
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  less(i, j) {
    const x = this.a[i], y = this.a[j];
    return x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]);
  }
  push(item) {
    const a = this.a;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && this.less(l, m)) m = l;
        if (r < a.length && this.less(r, m)) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Fastest route from `from` to `to`.
 * opts.blocked: Set of hex indices (see indexOf) that may not be entered.
 * Returns { hexes, cost } with hexes from `from` to `to` inclusive, or null when the
 * destination or start is out of bounds or impassable, or the destination is unreachable.
 */
export function findPath(map, from, to, opts = {}) {
  const blocked = opts.blocked;
  const passable = (h) => inBounds(map, h.col, h.row) && SPEED[terrainAt(map, h.col, h.row)] > 0;
  if (!passable(from) || !passable(to)) return null;
  const start = indexOf(map, from.col, from.row);
  const goal = indexOf(map, to.col, to.row);
  if (start === goal) return { hexes: [{ col: from.col, row: from.row }], cost: 0 };
  if (blocked && blocked.has(goal)) return null;

  const g = new Float64Array(map.cols * map.rows).fill(Infinity);
  const prev = new Int32Array(map.cols * map.rows).fill(-1);
  const closed = new Uint8Array(map.cols * map.rows);
  const heap = new Heap();
  let order = 0;
  g[start] = 0;
  heap.push([(hexDistance(from, to) * HEX_SPACING) / MAX_SPEED, order++, start]);

  while (heap.size) {
    const idx = heap.pop()[2];
    if (closed[idx]) continue;
    closed[idx] = 1;
    if (idx === goal) break;
    const cur = { col: idx % map.cols, row: Math.floor(idx / map.cols) };
    for (const n of neighbors(cur.col, cur.row)) {
      if (!canCross(map, cur, n)) continue;
      const ni = indexOf(map, n.col, n.row);
      if (closed[ni] || (blocked && blocked.has(ni))) continue;
      const cost = g[idx] + stepCost(map, cur, n);
      if (cost < g[ni]) {
        g[ni] = cost;
        prev[ni] = idx;
        heap.push([cost + (hexDistance(n, to) * HEX_SPACING) / MAX_SPEED, order++, ni]);
      }
    }
  }
  if (!closed[goal]) return null;

  const hexes = [];
  for (let i = goal; i !== -1; i = prev[i]) hexes.push({ col: i % map.cols, row: Math.floor(i / map.cols) });
  hexes.reverse();
  return { hexes, cost: g[goal] };
}
