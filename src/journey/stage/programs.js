// The shader programs of the hangar's first picture (#416). A program that is made when something is first drawn holds that frame up
// until the graphics process has it, and only then the next one begins: 1.5 s in three frames in a WebKit that has not seen them
// before (on a laptop). Asked for together they are made side by side, while the hall's files still load, and no frame waits.
// The graphics card then makes a pipeline of each at its first drawing, 40 ms more, and there the page does wait: so every thing is
// drawn once where nobody sees it, one a turn, whichever has its programs first.
//
//   askPrograms(renderer, [{root, camera, target, lights}])     they are being made; nothing is drawn, what is hidden counts too
//   await rehearse(renderer, [{programs, draw}], going)         `programs`: what askPrograms gave; `draw` draws the thing, alone:
//   const back = only(scene, thing); renderer.render(scene, camera); back()
//
// The battle has its own way (render/prewarm.js): it has a loading screen, so there the page may stand still for a moment.

const TURN = 4; // ms between two looks
const PATIENCE = 8000; // ms, at the most: then whoever draws waits, as without all this
const BEHIND = 3; // steps the graphics card may be behind: its answer comes 4 ms late, and a page that is not held up by it (Chrome) should not give it all of them at once
const turn = () => new Promise((done) => setTimeout(done, TURN));
/** The page's turn, without that wait. */
const blink = () => new Promise((done) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); done(); }; port2.postMessage(0); });

/**
 * Asks for the programs of every object under each `root`, as it is drawn into `target` (null: the canvas) under the lights of `lights`
 * (a scene; its own when there is none). Returns them, also those that were there already.
 */
export function askPrograms(renderer, jobs) {
  const all = new Set(), was = renderer.getRenderTarget();
  try {
    for (const { root, camera, target = null, lights = null } of jobs) {
      renderer.setRenderTarget(target);
      for (const material of renderer.compile(root, camera, lights) ?? []) all.add(renderer.properties.get(material).currentProgram);
    }
  } finally {
    renderer.setRenderTarget(was);
  }
  return [...all].filter(Boolean);
}

/** Every step's `draw` once, each in a turn of its own and as soon as its `programs` are there, until none is left or `going()` says no. */
export async function rehearse(renderer, steps, going = () => true) {
  const gl = renderer.getContext?.(), left = [...steps], until = performance.now() + PATIENCE, behind = []; // a fence after each step
  const on = () => going() && performance.now() < until;
  while (left.length && on()) {
    const next = left.findIndex((s) => s.programs.every((p) => p.isReady()));
    if (next < 0) { await turn(); continue; }
    const was = renderer.getRenderTarget();
    try { left.splice(next, 1)[0].draw(); } finally { renderer.setRenderTarget(was); } // a program is made for what is drawn into: a target that stayed would ask for all of them again
    if (gl?.fenceSync) { behind.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)); gl.flush(); } // WebKit answers when the graphics process has done the step: that is the wait
    await blink();
    while (behind.length > BEHIND && on()) if (gl.isContextLost() || gl.getSyncParameter(behind[0], gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(behind.shift()); else await turn();
  }
  for (const fence of behind) gl.deleteSync(fence);
}

/** Shows `thing` alone: all of it, also what is hidden or out of sight, with what it is part of and the lights of `scene`. Returns what puts everything back. */
export function only(scene, thing) {
  const was = [], set = (o, key, value) => { was.push([o, key, o[key]]); o[key] = value; };
  for (let o = thing; o !== scene; o = o.parent) {
    for (const other of o.parent.children) if (other !== o && !other.isLight) set(other, 'visible', false);
    if (o !== thing) set(o, 'visible', true);
  }
  thing.traverse((o) => { set(o, 'visible', true); set(o, 'frustumCulled', false); });
  return () => { for (const [o, key, value] of was) o[key] = value; };
}
