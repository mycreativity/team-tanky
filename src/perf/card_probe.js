// What a phone waits for besides the page's own script (#421): the browser's graphics process, or the graphics chip. For one frame in EVERY_MS:
//   card    the ms the graphics process went on with it when the page was done: getError() is answered only when that process has done all it was asked
//   behind  how many frames later the chip had finished it: a fence after the frame, looked at as each next frame starts (1: before the next one)
// In a slow battle: `work` (battle_speed.js) high, the script is the brake; `card` high and `behind` 1, the graphics process (draw calls, uploads,
// waits); `behind` 2 or more, the chip (pixels, triangles, shaders).
// The page stands still for those `card` ms once in two seconds, after its frame is done, when it would have waited for the screen.

export const EVERY_MS = 2000;
export const GIVE_UP = 9; // frames; a browser lets the chip be three behind

export function createCardProbe(gl, { now = () => globalThis.performance.now() } = {}) {
  let fence = null, frames = 0, next = 0;
  return {
    /** As a drawn frame starts, before it asks anything of the graphics card: how many frames ago the chip got the frame it has now finished, or 0. */
    before() {
      if (!fence) return 0;
      if (gl.isContextLost()) { fence = null; return 0; }
      frames++;
      const done = gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED;
      if (!done && frames < GIVE_UP) return 0;
      gl.deleteSync(fence);
      fence = null;
      return done ? frames : 0;
    },
    /** After a drawn frame, at `time` ms: the ms the graphics process still needed for it, or -1 when this frame is not looked at. */
    after(time) {
      if (fence || time < next || gl.isContextLost()) return -1;
      next = time + EVERY_MS;
      const t0 = now();
      gl.getError();
      const ms = now() - t0;
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush(); // or the fence could wait for the next frame's work
      frames = 0;
      return ms;
    },
  };
}
