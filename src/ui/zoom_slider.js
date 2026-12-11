// The zoom slider (issue #141, owner 11 December 2026): two fingers draw a selection box now, so zoom moved to a vertical
// slider on the right edge, between the top dock and the bottom-right dock (brand file, component "Zoom slider": 32 x 192, a
// 180 px track). No panel and no +/-: a dark rail with a light outline, the level (the rail below the thumb, light) and the
// yellow thumb, straight on the map. Up zooms in. Drag the thumb or tap anywhere on the track; the hit area is 44 px wide
// (it reaches left over the map). The mouse wheel still zooms too, and the thumb follows (sync each frame).
//
// The value is 0 (zoomed out: the widest view) to 1 (zoomed in: the narrowest), on a log scale of the view width so each
// part of the track zooms by the same factor. The pure part (sliderValue, sliderWidth, trackValue, createSliderControl) has Node
// tests; createZoomSlider is the thin DOM layer.

export const TRACK_PX = 180; // the track's length (brand file)
const STEP = 0.05; // an arrow key's step
const EPSILON = 1e-4; // a value change smaller than this is not painted
const GRAB_PX = 14; // a pointer down this close to the thumb's centre grabs the thumb (keeps its offset)

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** The slider value of view width `w` between `min` (zoomed in: 1) and `max` (zoomed out: 0). */
export function sliderValue(w, min, max) {
  if (!(max > min)) return 1;
  return clamp01(Math.log(max / w) / Math.log(max / min));
}

/** The view width for slider value `v` (the inverse of sliderValue). */
export function sliderWidth(v, min, max) {
  if (!(max > min)) return min;
  return max * (min / max) ** clamp01(v);
}

/** The value at `y` px on a track whose top is at `top` and which is `length` long (up is 1). */
export function trackValue(y, top, length = TRACK_PX) {
  return clamp01(1 - (y - top) / length);
}

/**
 * The slider's behaviour without the DOM (Node tests): `track()` gives the track's measured box {top, height} in px (the
 * height shrinks on a short screen, style.css), `paint(v)` draws value v and is called only when it changed by more than
 * EPSILON. One pointer at a time: the first that goes down owns the drag, others are ignored until it is up.
 * @param {{limits(): {min: number, max: number}, width(): number, setWidth(w: number): void,
 *   track(): {top: number, height: number}, paint(v: number): void}} opts
 */
export function createSliderControl({ limits, width, setWidth, track, paint }) {
  let shown = -1;
  let grab = 0; // px between the pointer and the thumb's centre when the drag started on the thumb (no jump)
  let owner = null; // the pointer id that drags, or null
  const value = () => { const l = limits(); return sliderValue(width(), l.min, l.max); };
  function show(v) {
    if (Math.abs(v - shown) <= EPSILON) return;
    shown = v;
    paint(v);
  }
  function set(v) {
    const l = limits();
    setWidth(sliderWidth(v, l.min, l.max));
    show(value());
  }
  const at = (y) => { const r = track(); return trackValue(y - grab, r.top, r.height); };
  return {
    get value() { return shown; },
    get owner() { return owner; },
    /** A pointer down at `y` px: on the thumb it keeps its offset, on the track the thumb jumps there. False when ignored. */
    down(id, y) {
      if (owner !== null) return false;
      owner = id;
      const r = track();
      const thumbY = r.top + (1 - Math.max(0, shown)) * r.height;
      grab = Math.abs(y - thumbY) <= GRAB_PX ? y - thumbY : 0;
      set(at(y));
      return true;
    },
    move(id, y) { if (id === owner) set(at(y)); },
    /** The pointer is up, cancelled or lost its capture. */
    up(id) { if (id === owner) owner = null; },
    /** One arrow-key step up (+1) or down (-1). */
    step(dir) { set(value() + dir * STEP); },
    /** Moves the thumb to the view width now; paints only on a change. */
    sync() { show(value()); },
  };
}

/**
 * @param {HTMLElement} parent the game's buttons layer (ui/hud.js #controls)
 * @param {{limits(): {min: number, max: number}, width(): number, setWidth(w: number): void}} opts the zoom limits now (the
 *   widest changes with the aspect and while a Scorpion aims; may return the same object each time), the view width now,
 *   and what moving the slider asks for
 * @returns {{element: HTMLElement, sync(): void}}
 */
export function createZoomSlider(parent, { limits, width, setWidth }) {
  const element = document.createElement('div');
  element.id = 'zoom-slider';
  element.setAttribute('role', 'slider');
  element.setAttribute('aria-orientation', 'vertical');
  element.setAttribute('aria-label', 'Zoom');
  element.setAttribute('aria-valuemin', '0');
  element.setAttribute('aria-valuemax', '100');
  element.tabIndex = 0;
  element.innerHTML = '<div class="zoom-track"><div class="zoom-rail"></div><div class="zoom-level"></div><div class="zoom-thumb"></div></div>';
  const trackEl = element.querySelector('.zoom-track');
  parent.appendChild(element);

  const control = createSliderControl({
    limits, width, setWidth,
    track: () => trackEl.getBoundingClientRect(), // only on a pointer event
    paint(v) {
      element.style.setProperty('--zoom', v.toFixed(4));
      element.setAttribute('aria-valuenow', String(Math.round(100 * v)));
    },
  });

  element.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (control.down(e.pointerId, e.clientY)) element.setPointerCapture(e.pointerId);
  });
  element.addEventListener('pointermove', (e) => control.move(e.pointerId, e.clientY));
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) element.addEventListener(t, (e) => control.up(e.pointerId));
  element.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    control.step(d);
  });
  element.addEventListener('contextmenu', (e) => e.preventDefault());

  return { element, sync: control.sync };
}
