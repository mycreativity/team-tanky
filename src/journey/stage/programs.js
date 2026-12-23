// The shader programs of the hangar's first picture (#416). A program that is made when something is first drawn holds that frame up
// until the graphics process has it, and only then the next one begins: 1.5 s in three frames in a WebKit that has not seen them
// before (on a laptop). Asked for together they are made side by side, while the hall's files still load, and no frame waits.
//
//   const asked = askPrograms(renderer, [{root, camera, target, lights}])     nothing is drawn; what is hidden counts too
//   await linked(asked)                                                      they are there
//   await finished(renderer)                                                 the graphics card has done all that was asked of it
//
// The battle has its own way (render/prewarm.js): it has a loading screen, so there the page may stand still for a moment.

const TURN = 4; // ms between two looks
const PATIENCE = 8000; // ms, at the most: then whoever draws waits, as without all this
const turn = () => new Promise((done) => setTimeout(done, TURN));

/**
 * Asks for the programs of every object under each `root`, as it is drawn into `target` (null: the canvas) under the lights of `lights`
 * (a scene; its own when there is none). Returns the programs that were not there yet.
 */
export function askPrograms(renderer, jobs) {
  const had = new Set(renderer.info?.programs ?? []), was = renderer.getRenderTarget();
  try {
    for (const { root, camera, target = null, lights = null } of jobs) { renderer.setRenderTarget(target); renderer.compile(root, camera, lights); }
  } finally {
    renderer.setRenderTarget(was);
  }
  return [...(renderer.info?.programs ?? [])].filter((p) => !had.has(p));
}

/** Resolves when `programs` are made. three.js looks each one over at its first use, a few ms for every one: here, each in a turn of its own. */
export async function linked(programs) {
  const until = performance.now() + PATIENCE;
  for (const p of programs) {
    while (!p.isReady() && performance.now() < until) await turn();
    p.getUniforms();
    await turn();
  }
}

/** Resolves when the graphics card has done everything it was asked so far. A lost context has nothing to do. */
export async function finished(renderer) {
  const gl = renderer.getContext?.();
  if (!gl?.fenceSync || gl.isContextLost()) return;
  const until = performance.now() + PATIENCE, fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  gl.flush();
  do await turn(); while (!gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() < until);
  gl.deleteSync(fence);
}
