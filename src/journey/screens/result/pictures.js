// The pictures a result changes (#484: the new looks, the blast, a new rank), fetched and decoded when there is time for it: while the end of the battle
// still plays nothing is asked for; the flow (flow.js) calls ready() when the result card stands or the rewards open without one. Pure, but for `load`.

import { picturesAfter } from './model.js';

export const IDLE_MS = 1500; // the longest they wait for a quiet moment
const quiet = (fn) => (globalThis.requestIdleCallback ? globalThis.requestIdleCallback(fn, { timeout: IDLE_MS }) : setTimeout(fn, 300)); // iOS has none

/** ready(result) resolves when its pictures are here (or cannot be had); the same promise each time. `load(file)` a Promise; one at a time, so no two are decoded in one frame. */
export function createPictures({ load, idle = quiet }) {
  const asked = new Map();
  return function ready(r) {
    if (!asked.has(r.id)) {
      const { figures, burst } = picturesAfter(r), files = [...figures, ...burst];
      asked.set(r.id, files.length ? new Promise((done) => { idle(async () => { for (const f of files) await Promise.resolve(load(f)).catch(() => {}); done(); }); }) : Promise.resolve());
    }
    return asked.get(r.id);
  };
}
