// What a phone waits for besides the page's own script (#421): the browser's graphics process, or the graphics chip. One look, at one frame:
//   card    the ms the graphics process went on with it when the page was done: getError() is answered only when that process has done all it was asked
//   behind  how many frames later the chip had finished it: a fence after the frame, asked for as each next frame starts (1: before the next one)
// In a slow battle: `work` (battle_speed.js) near the frame time, the script is the brake. In WebKit: `card` high and `behind` about 1, the graphics
// process (draw calls, uploads, waits); `behind` 2 or more, the chip (pixels, triangles, shaders). In Chrome, which hears of a fence later: `behind` is
// 1 to 2 when all is well; above 2 the graphics are the brake.
//
// `card` is for WebKit only. There a look costs nothing: the page waits for the graphics process at the end of every frame anyway (prepareForDisplay is a
// synchronous message). Chrome lets the page run ahead, so there it would wait for all frames under way: 0.18 s with a chip that cannot keep up.

export const GIVE_UP = 20; // frames; WebKit lets the chip be three behind, in Chrome it was eight at most

export function createCardProbe(gl, { timed = false, now = () => globalThis.performance.now() } = {}) {
  let fence = null, frames = 0;
  return {
    /** The ms of the last look, `card`; -1: not timed. */
    wait: -1,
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
    /** Nobody waits for the look that is open any more. */
    drop() { if (fence && !gl.isContextLost()) gl.deleteSync(fence); fence = null; },
    /** Looks at the frame just drawn. False while the look before it is open, or without a context. */
    look() {
      if (fence || gl.isContextLost()) return false;
      if (timed) {
        const t0 = now();
        gl.getError();
        this.wait = now() - t0;
      }
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush(); // or the fence could wait for the next frame's work
      frames = 0;
      return true;
    },
  };
}
