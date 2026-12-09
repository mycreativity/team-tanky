// The loading screen's DOM layer: #loading in index.html (title, bar, line, [Try again]; markup and
// style are in the page itself, so they show before any script runs). It follows the pure model
// (src/level/load_progress.js) and fades out at the first frame.
//
//   createLoadingScreen(progress) -> {step(text): Promise, finish(), fail(message), show(text)}
//   step     a processing step starts: the line says it and the bar moves; resolves after a paint,
//            so the line shows before the heavy work blocks the thread
//   finish   the first frame is drawn: the bar fills and the screen fades out (once)
//   fail     a file failed: the message and [Try again] (a reload) in place of the bar's line
//   show     the screen again (moving to another island): the line says `text`, the bar sweeps

const LINES = {
  level: 'Building the arena…',
  models: 'Loading trees and rocks…',
  ground: 'Loading the ground…',
};
export const STALLED_LINE = 'Still loading: the connection is slow';
const FADE_MS = 450; // the CSS transition of #loading (--dur-banner), plus a little
const TICK_MS = 100;

export function createLoadingScreen(progress, { doc = document, reload = () => location.reload() } = {}) {
  const root = doc.getElementById('loading');
  if (!root) return { step: async () => {}, finish() {}, fail() { return false; }, show() {} };
  const fill = doc.getElementById('loading-fill');
  const line = doc.getElementById('loading-line');
  const retry = doc.getElementById('loading-retry');
  let timer = 0, over = false;
  retry.addEventListener('click', reload);

  function render() {
    const f = progress.fraction();
    fill.style.transform = `scaleX(${f})`;
    root.setAttribute('aria-valuenow', String(Math.round(f * 100)));
    const text = progress.stalled() ? STALLED_LINE : LINES[progress.line()] ?? (progress.stepText() || null);
    if (text && line.textContent !== text) line.textContent = text;
  }
  function tick() { if (!over) render(); }
  timer = setInterval(tick, TICK_MS);
  render();

  const stop = () => { over = true; clearInterval(timer); };
  const nextPaint = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r)); setTimeout(r, 100); });

  return {
    async step(text) {
      progress.step(text);
      render();
      await nextPaint();
    },
    finish() {
      if (over) return;
      progress.finish();
      render();
      stop();
      root.classList.add('is-done');
      setTimeout(() => { root.hidden = true; }, FADE_MS);
    },
    fail(message) {
      if (root.hidden) return false; // after the first frame: the page's own message
      stop();
      root.classList.add('is-error');
      line.textContent = message;
      retry.hidden = false;
      return true;
    },
    show(text) {
      stop();
      root.hidden = false;
      root.classList.remove('is-done');
      root.classList.add('is-moving');
      fill.style.transform = '';
      line.textContent = text;
    },
  };
}
