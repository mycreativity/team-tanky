// Helpers for tests of the build queue (src/sim/build.js). Not a test file itself.
import { SIM_DT } from '../../src/sim/drive.js';
import { stepMatch, orderBuy } from '../../src/sim/match.js';

/** Steps the match until `done()` is true (at most `seconds`); returns the seconds stepped. */
export function stepUntil(m, done, seconds = 60) {
  let n = 0;
  while (!done() && n < seconds / SIM_DT) { stepMatch(m); n++; }
  return n * SIM_DT;
}

/** Buys `kind` for `side` and steps until its tank stands free of the bay; returns the tank. */
export function buyOut(m, side, kind) {
  const r = orderBuy(m, side, kind);
  if (!r.ok) throw new Error(`buy refused: ${r.reason}`);
  const have = new Set(m.tanks.map((t) => t.id));
  let tank = null;
  stepUntil(m, () => (tank ??= m.tanks.find((t) => !have.has(t.id) && t.side === side)) && !tank.exit, 120);
  return tank;
}
