// The clock of the fire behind a rank figure (#484). The fire burns as long as the hangar is open, so it may not cost a frame of the screen each time, as a
// CSS animation does: here all fires step together, FRAME_MS apart (flames at 10 pictures a second, as they are drawn), and between two steps the page rests.
// A step writes transform and opacity and nothing else: no layout, no paint. Nobody sees it (a screen or a list over it, a battle, the app in the back): no
// steps. The low preset, reduced motion and a fire under STILL_UNDER stand still (rank_figure.js show, ui.css).

export const FRAME_MS = 100, FINE_MS = 33, LOOK_AGAIN_MS = 500; // a step; the same on the high preset, where embers and smoke glide; how soon a fire nobody saw is looked at again
export const STILL_UNDER = 0.2; // how fierce a fire must be to move
const RISE_MS = 3600, DRIFT_MS = 5000, FLAMES = 8, FLAME_W = 90;

/** Where everything stands `ms` into the fire: [transform, opacity | null] of the flames' strip, the two swarms of embers and the smoke. */
export function poseAt(ms) {
  const embers = (at) => { const p = (at % RISE_MS) / RISE_MS; return [`translateY(${(46 - 92 * p).toFixed(1)}px)`, (p < 0.25 ? p / 0.25 : p <= 0.6 ? 1 : (1 - p) / 0.4).toFixed(2)]; };
  const d = (1 - Math.cos((Math.PI * ms) / DRIFT_MS)) / 2; // up and down again
  return { flames: [`translateX(${-FLAME_W * (Math.floor(ms / FRAME_MS) % FLAMES)}px)`, null], one: embers(ms), two: embers(ms + RISE_MS / 2), smoke: [`translateY(${(10 - 24 * d).toFixed(1)}px)`, null] };
}

const root = () => document.getElementById('journey');
const finePace = () => root()?.dataset.preset === 'high';
const still = () => { const r = root(); return r?.dataset.preset === 'low' || !!r?.classList.contains('is-reduced') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches; };
/** Whether somebody can see `el`; asks no layout. */
const inSight = (el) => el.isConnected && !el.closest('[hidden], .has-sheet') && !(document.documentElement.dataset.scene === 'battle' && el.closest('.j-screens'));

/** {set(el, parts | null)}: from now on the fire of `el` moves; `parts` [{flames, one, two, smoke}], a list of elements each; null: not any more. */
export function createFireClock({ seen = inSight, calm = still, fine = finePace, wait = (fn, ms) => setTimeout(fn, ms), stop = (id) => clearTimeout(id), page = globalThis.document } = {}) {
  const fires = new Map(); // el -> {parts, there: it was on the page}
  let timer = 0, ms = 0;
  const write = (parts, pose) => { for (const p of parts) for (const k in pose) { const [transform, opacity] = pose[k], { style } = p[k]; style.transform = transform; if (opacity !== null) style.opacity = opacity; } };
  const rest = (parts) => { for (const p of parts) for (const k in p) { p[k].style.transform = ''; p[k].style.opacity = ''; } };
  function step() {
    timer = 0;
    for (const [el, f] of fires) { if (el.isConnected) f.there = true; else if (f.there) fires.delete(el); }
    if (!fires.size || page?.hidden) return; // hidden: visibilitychange goes on with it
    const pace = fine() ? FINE_MS : FRAME_MS;
    let moved = false;
    if (!calm()) {
      const pose = poseAt(ms += pace);
      for (const [el, f] of fires) if (seen(el)) { write(f.parts, pose); moved = true; }
    }
    timer = wait(step, moved ? pace : LOOK_AGAIN_MS);
  }
  const go = () => { if (!timer && fires.size && !page?.hidden) timer = wait(step, FRAME_MS); };
  page?.addEventListener?.('visibilitychange', () => { if (page.hidden) { stop(timer); timer = 0; } else go(); });
  return {
    set(el, parts) {
      const had = fires.get(el);
      if (!parts) { if (had) { fires.delete(el); rest(had.parts); } return; }
      if (had?.parts !== parts) fires.set(el, { parts, there: !!el.isConnected });
      go();
    },
    get size() { return fires.size; },
    get running() { return timer !== 0; },
  };
}
