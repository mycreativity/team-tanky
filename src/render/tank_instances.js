// Pure bookkeeping for the instanced tanks (issue #131, tank_view.js): no three.js here, so the tests run it as it is.
//
// Slots (createSlots): stable small integers handed out and taken back, the lowest free one first. tank_view.js gives
// every live tank a row of the soot texture this way (the soot marks of shell hits, t36), so a tank keeps its row for
// as long as it lives while the instance buffers are packed again every frame.
//
// Packing (createPack): one pool per kind, side, look (live or wreck), LOD level and part. Each frame every drawn tank
// puts each of its parts into the pool of that part, the movers (the tanks in view, which cast into the movers' shadow
// map) before the others, so the shadow pass draws the first `movers` instances of a pool and the main pass all `n`.
// The pools are dense: an instance's index means nothing from one frame to the next.
//
// LOD (lodLevel): THREE.LOD's choice for a near and a far level (LOD.update, three r160), with its hysteresis: the far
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
 * The frame's packing of the pools (header): begin(), then put(pool) for every part of every mover, endMovers(), the
 * same for the others, end(). put returns the instance index to write, or -1 when the pool is full (grow it and
 * pack again; `overflow` says which pools ran out). A pool is any object; its counts are kept on it as `n` and `movers`.
 */
export function createPack() {
  const pools = new Set(), overflow = new Set();
  return {
    begin() {
      for (const p of pools) { p.n = 0; p.movers = 0; }
      overflow.clear();
    },
    put(pool, capacity) {
      if (!pools.has(pool)) { pools.add(pool); pool.n = 0; pool.movers = 0; }
      if (pool.n >= capacity) { overflow.add(pool); return -1; }
      return pool.n++;
    },
    endMovers() {
      for (const p of pools) p.movers = p.n;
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
