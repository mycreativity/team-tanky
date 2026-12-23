// What a phone waits for besides the page's own script (#421): the browser's graphics process, or the graphics chip. One look, at one frame:
//   card    the ms the graphics process went on with it when the page was done: getError() is answered only when that process has done all it was asked
//   behind  how many frames later the chip had finished it: a fence after the frame, asked for as each next frame starts (1: before the next one)
// In a slow battle: `work` (battle_speed.js) near the frame time, the script is the brake; `card` high and `behind` about 1, the graphics process
// (draw calls, uploads, waits); `behind` 2 or more, the chip (pixels, triangles, shaders).
// The page stands still for those `card` ms, so battle_speed.js looks once a second and leaves the frame time with the look in it out.

export const GIVE_UP = 9; // frames; a browser lets the chip be three behind

export function createCardProbe(gl, { now = () => globalThis.performance.now() } = {}) {
  let fence = null, frames = 0;
  return {
    /** As a drawn frame starts, before it asks anything of the graphics card: how many frames ago the frame looked at was drawn, once the chip has finished it; else 0. */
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
    /** Looks at the frame just drawn: the ms the graphics process still needed for it, or -1 while the look before it is open or without a context. */
    look() {
      if (fence || gl.isContextLost()) return -1;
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
