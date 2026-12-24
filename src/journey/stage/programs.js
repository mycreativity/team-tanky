// The shader programs of the hangar's first picture (#416). A program that is made when something is first drawn holds that frame up
// until the graphics process has it, and only then the next one begins: 1.5 s in three frames in a WebKit that has not seen them
// before (on a laptop). Asked for together they are made side by side, while the hall's files still load, and no frame waits.
// The graphics card then makes a pipeline of each at its first drawing, 40 ms more, and there the page does wait: so every thing is
// drawn once where nobody sees it, one a turn, whichever has its programs first. With shaders that were kept from an earlier visit
// that is a matter of a few ms, and more and more of them go together.
//
//   askPrograms(renderer, [{root, camera, target, lights}])     they are being made; nothing is drawn, what is hidden counts too
//   await rehearse(renderer, [{programs, draw}], going)         `programs`: what askPrograms gave; `draw` draws the thing, alone:
//   const back = only(scene, thing); renderer.render(scene, camera); back()
//
// The battle has its own way (render/prewarm.js): it has a loading screen, so there the page may stand still for a moment.

const TURN = 4; // ms between two looks
const PATIENCE = 8000; // ms, at the most: then whoever draws waits, as without all this
const QUICK = 10; // ms: a turn that took no longer had nothing to make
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

/**
 * Every step's `draw` once, as soon as its `programs` are there, until none is left, `going()` says no or PATIENCE is over. One a turn, and
 * the next when the graphics card has done it; after a quick turn twice as many.
 */
export async function rehearse(renderer, steps, going = () => true) {
  const left = [...steps], until = performance.now() + PATIENCE;
  for (let most = 1; left.length && going() && performance.now() < until;) {
    const t0 = performance.now(), was = renderer.getRenderTarget();
    let n = 0;
    for (let next; n < most && (next = left.findIndex((s) => s.programs.every((p) => p.isReady()))) >= 0; n++) {
      try { left.splice(next, 1)[0].draw(); } finally { renderer.setRenderTarget(was); } // a program is made for what is drawn into: a target that stayed would ask for all of them again
    }
    if (n) await finished(renderer.getContext?.(), until); else await turn();
    if (n) most = performance.now() - t0 < QUICK ? most * 2 : 1;
  }
}

/** Resolves when the graphics card has done all it was asked, or at `until`. WebKit answers fenceSync() only when it is through: that is the wait there. */
async function finished(gl, until) {
  if (!gl?.fenceSync || gl.isContextLost()) return;
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  for (let looks = 0; looks === 0 || (!gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() < until); looks++) await (looks < 4 ? blink() : turn());
  gl.deleteSync(fence);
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
