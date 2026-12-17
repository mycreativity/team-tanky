// The building spots of a level, for tests that count or visit them.
import { baseOf } from '../../src/sim/match.js';
import { canPlace, frontDir } from '../../src/sim/structures.js';

/** The points of a lattice of `step` metres over the whole level. */
export function lattice(level, step) {
  const out = [];
  for (let z = level.minZ; z <= level.minZ + level.depth; z += step) for (let x = level.minX; x <= level.minX + level.width; x += step) out.push({ x, z });
  return out;
}

/** The lattice points nearer to the start of `side` than to the enemy's where it may place `kind`, front towards the enemy (`connect` as canPlace's). */
export function spotsOf(match, side, kind, { step = 4, connect = false } = {}) {
  const own = baseOf(match.level, side), foe = baseOf(match.level, 1 - side), dir = frontDir(match.level, side);
  return lattice(match.level, step).filter((p) => Math.hypot(p.x - own.x, p.z - own.z) < Math.hypot(p.x - foe.x, p.z - foe.z) && canPlace(match, side, kind, p.x, p.z, dir, { connect }).ok);
}
