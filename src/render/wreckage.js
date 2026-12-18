// Wreckage timing (issue #296), pure JavaScript (no Three.js): the pieces a destroyed unit leaves are client-only, block nothing and sink
// into the ground over RULES.wreckage.sinkTime seconds, then go. wreckage_view.js draws them.

/** How far a piece has sunk after `age` seconds, 0 (lying on the ground) to 1 (wholly under it), eased in and out; 1 from `sinkTime` on. */
export function wreckageSink(age, sinkTime) {
  if (!(sinkTime > 0)) return 1; // an admin value of 0: gone at once
  const t = Math.min(Math.max(age / sinkTime, 0), 1);
  return t * t * (3 - 2 * t);
}

/** Whether the pieces are gone: from `sinkTime` seconds on. */
export const wreckageGone = (age, sinkTime) => !(age < sinkTime);

/** The piece count to use: RULES.wreckage.pieces kept to 3..5, a whole number. */
export const pieceCount = (n) => Math.min(5, Math.max(3, Math.round(Number.isFinite(n) ? n : 4)));
