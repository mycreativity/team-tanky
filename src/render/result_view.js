// The battlefield behind the result (issue #454, J09a to J09f): what the camera shows beside the card, and how little is drawn for it. Plain numbers, no three.js.
//
// What is seen: the HQ that fell (main.js, with hq_climax.js glidePoint). When none fell, worstPlace(): where the most lies in ruins; on an untouched field
// what the player was looking at. From there the view moves on very slowly and comes to rest (driftAt); not with reduced motion.
//
// What it costs. A result can stay open for minutes, so (seconds from the card on):
//   until BUSY    as in the battle: the last units still drive, the last pieces fall
//   until EMBERS  the ruins burn on, drawn FPS times a second
//   until HOLD    they burn out as any fire does, the view comes to rest, the last smoke goes; sooner when all of that is done
//   from then on  nothing is drawn: the canvas keeps its last picture. One frame when something asks for it (a turned phone, the app back in front, a lost context)

export const BUSY = 9, EMBERS = 45, HOLD = 120;
export const FPS = 30; // the floor on a phone (AGENTS.md rule 12)
export const DRIFT = Object.freeze({ seconds: 60, right: 2.5, ahead: 2, closer: 0.08 }); // metres to the right and ahead, and the share of the width it comes closer

/** Milliseconds until the next frame, `t` seconds after the card came; null: none. `still`: nothing burns, smokes or moves any more, so it need not wait for HOLD. */
export const frameWait = (t, still = false) => (t < HOLD && !(still && t > EMBERS) ? 1000 / FPS : null);

/** How far the slow movement has come after `t` seconds, 0 to 1: it starts and ends without a jolt. */
export function driftAt(t) {
  const k = Math.min(1, Math.max(0, t / DRIFT.seconds));
  return k * k * (3 - 2 * k);
}

const ROOM = 0.46; // the free share of the screen beside the card on a phone of 844 x 390, for which the view's width was chosen
/** How much wider the view stands when less than that is free (`to`: where the card ends, 0 to 1), so that an HQ is seen whole beside it on a small phone too. */
export const widerFor = (to) => Math.min(1.3, Math.max(1, ROOM / Math.max(0.01, 1 - to)));

const WEIGHT = { ruin: 4, scorch: 1, crater: 0.15 }; // a building that is gone, a unit, a shell's hole
const REACH = 26; // metres round a place that count as in the picture beside the card
const MOST = 160; // marks of a kind that are looked at, the newest: enough for any battle, and never more than a blink

/**
 * The place with the most destruction: {x, z}, the weighted middle of what lies within REACH of the best mark; null on an untouched field. The same marks give the
 * same place; of two as bad, the one nearer to `focus`. Each list [{x, z}]. `seen(x, z)`: whether the view can show a place there beside the card; one it cannot show
 * does not count (null when there is no other).
 */
export function worstPlace({ ruins = [], scorch = [], craters = [] }, focus, seen = () => true) {
  const marks = [];
  for (const [list, w] of [[ruins, WEIGHT.ruin], [scorch, WEIGHT.scorch], [craters, WEIGHT.crater]]) for (const m of list.slice(-MOST)) marks.push({ x: m.x, z: m.z, w });
  let best = null, most = 0, near = Infinity;
  for (const a of marks) {
    if (a.w === WEIGHT.crater && best && best.w > a.w) continue; // a hole is a middle only where nothing else was lost
    let sum = 0, x = 0, z = 0;
    for (const b of marks) {
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d >= REACH) continue;
      const w = b.w * (1 - d / REACH);
      sum += w; x += w * b.x; z += w * b.z;
    }
    const far = Math.hypot(a.x - focus.x, a.z - focus.z);
    if ((sum > most + 1e-9 || (sum > most - 1e-9 && far < near)) && seen(x / sum, z / sum)) { most = sum; near = far; best = { x: x / sum, z: z / sum, w: a.w }; }
  }
  return best && { x: best.x, z: best.z };
}

/** What smokes again at `place` when no HQ burns there: the nearest ruins and burnt-out spots, at most `n`, at least 6 metres apart. */
export function emberSpots({ ruins = [], scorch = [] }, place, n = 3) {
  const out = [];
  const all = [...ruins.map((m) => ({ x: m.x, z: m.z, size: 1.3 })), ...scorch.slice(-MOST).map((m) => ({ x: m.x, z: m.z, size: 0.8 }))]
    .map((m) => ({ ...m, d: Math.hypot(m.x - place.x, m.z - place.z) })).filter((m) => m.d < REACH).sort((a, b) => a.d - b.d);
  for (const m of all) {
    if (out.length >= n) break;
    if (out.every((o) => Math.hypot(o.x - m.x, o.z - m.z) >= 6)) out.push({ x: m.x, z: m.z, size: m.size });
  }
  return out;
}
