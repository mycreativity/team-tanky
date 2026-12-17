// Pure bookkeeping for the instanced tanks (issue #131, tank_view.js): no three.js here, so the tests run it as it is.
//
// Slots (createSlots): stable small integers handed out and taken back, the lowest free one first. tank_view.js gives
// every live tank a row of the soot texture this way (the soot marks of shell hits, t36), so a tank keeps its row for
// as long as it lives while the instance buffers are packed again every frame.
//
// Packing (createPack): one pool per kind, side, look (live or wreck), LOD level and part, and a caster beside each
// (the movers, for the movers' shadow map). Each render every tank on screen puts each of its parts into the pool of
// that part, every mover into the casters. The pools are dense: an instance's index means nothing from one frame to
// the next.
//
// Caster selection (createCasterSelect, #133): on the phone presets, above a threshold of live tanks casting into view only
// the nearest few to the camera focus stay in the casters; the rest keep their blob. A tank keeps its slot until it is
// clearly farther than the cut-off, and the cap switches on above the threshold and off a little below it.
//
// LOD (lodLevel; lodLevels for a model with a medium level, #238): THREE.LOD's choice for a near and a far level (LOD.update, three r160), with its hysteresis: the far
// model is taken at `distance` from the camera (divided by the camera's zoom) and kept until 5 % nearer than that.

/** Stable slots, lowest free first: alloc() -> index, free(index), `capacity` (the highest index handed out + 1), `used`. */
export function createSlots() {
  const free = []; // freed indices, kept sorted high to low so pop() gives the lowest
  let capacity = 0, used = 0;
  return {
    alloc() {
      used++;
      if (free.length) return free.pop();
      return capacity++;
    },
    free(i) {
      if (!(i >= 0 && i < capacity) || free.includes(i)) return;
      used--;
      let k = free.length;
      free.push(i);
      while (k > 0 && free[k - 1] < i) { free[k] = free[k - 1]; k--; } // insertion into the descending list
      free[k] = i;
    },
    get capacity() { return capacity; },
    get used() { return used; },
  };
}

/**
 * The frame's packing of the pools (header): begin(), put(pool, capacity) for every instance, end(). put returns the
 * instance index to write, or -1 when the pool is full (grow it and pack again; `overflow` says which pools ran out;
 * end() is false then). A pool is any object; its count is kept on it as `n`.
 */
export function createPack() {
  const pools = new Set(), overflow = new Set();
  return {
    begin() {
      for (const p of pools) p.n = 0;
      overflow.clear();
    },
    put(pool, capacity) {
      if (!pools.has(pool)) { pools.add(pool); pool.n = 0; }
      if (pool.n >= capacity) { overflow.add(pool); return -1; }
      return pool.n++;
    },
    end() {
      return overflow.size === 0;
    },
    get overflow() { return overflow; },
    get pools() { return pools; },
  };
}

/**
 * THREE.LOD's level for two levels (near at 0, far at `distance` with `hysteresis`), from the camera's distance to the
 * tank (already divided by the camera's zoom) and the level shown now: 1 far, 0 near. 0 shows only far models,
 * Infinity only near ones.
 */
export function lodLevel(cameraDistance, current, distance, hysteresis = 0.05) {
  let d = distance;
  if (current === 1) d -= d * hysteresis;
  return cameraDistance >= d ? 1 : 0;
}

/**
 * The level of a model with three levels or more (#238): near 0, medium 1, far 2. `edges` are the distances (ascending)
 * where level 1, 2, ... start; each has its own hysteresis band as lodLevel's: a level is kept until `hysteresis` nearer than
 * its edge. One edge is lodLevel. No edges: level 0.
 */
export function lodLevels(cameraDistance, current, edges, hysteresis = 0.05) {
  let level = 0;
  for (let i = 0; i < edges.length; i++) {
    const edge = current > i ? edges[i] - edges[i] * hysteresis : edges[i];
    if (cameraDistance >= edge) level = i + 1; else break;
  }
  return level;
}

/** Live tanks above `threshold` cap the casters; the cap lifts again at `threshold - COUNT_MARGIN`. */
export const COUNT_MARGIN = 2;
/** A casting tank keeps its slot up to this far past the cut-off (a factor and a few metres), so a tank on the edge does not flicker. */
export const HOLD_FACTOR = 1.2;
export const HOLD_METRES = 3;
/** Share of `nearest` that held slots may add on top of the nearest ones (the caster count stays bounded). */
export const HOLD_EXTRA = 0.25;

/**
 * Which live tanks cast a real shadow (header, Caster selection). `cap` {threshold, nearest}, or null for no cap (every
 * tank casts). select(items) takes {id, d, cast} items (d: distance to the camera focus) and sets `cast` on each; it
 * returns the number casting. Not capped (up to `threshold` items, hysteresis COUNT_MARGIN): all cast. Capped: the
 * `nearest` nearest, plus casters from the last call that are still within the cut-off's reach (HOLD_FACTOR,
 * HOLD_METRES) up to `nearest` * HOLD_EXTRA extra, so the total stays below `threshold`.
 */
export function createCasterSelect(cap) {
  let capped = false;
  const held = new Set();
  const order = [];
  const extra = cap ? Math.ceil(cap.nearest * HOLD_EXTRA) : 0;
  return {
    get capped() { return capped; },
    /** The most that can cast while capped. */
    get maxCasting() { return cap ? cap.nearest + extra : Infinity; },
    select(items) {
      const n = items.length;
      if (!cap || n <= (capped ? cap.threshold - COUNT_MARGIN : cap.threshold)) {
        capped = false;
        held.clear();
        for (let i = 0; i < n; i++) items[i].cast = true;
        return n;
      }
      capped = true;
      order.length = 0;
      for (let i = 0; i < n; i++) order.push(items[i]);
      order.sort((a, b) => a.d - b.d || a.id - b.id);
      const reach = order[Math.min(cap.nearest, n) - 1].d * HOLD_FACTOR + HOLD_METRES;
      let casting = 0, kept = 0;
      for (let i = 0; i < n; i++) {
        const it = order[i];
        let on = i < cap.nearest;
        if (!on && kept < extra && it.d <= reach && held.has(it.id)) { on = true; kept++; }
        it.cast = on;
        if (on) casting++;
      }
      held.clear();
      for (let i = 0; i < n; i++) if (order[i].cast) held.add(order[i].id);
      return casting;
    },
  };
}
