// The zoom slider (issue #141, owner 11 December 2026): two fingers draw a selection box now, so zoom moved to a vertical
// slider on the right edge, between the top dock and the bottom-right dock (brand file, component "Zoom slider": 32 x 192, a
// 180 px track). No panel and no +/-: a dark rail with a light outline, the level (the rail below the thumb, light) and the
// yellow thumb, straight on the map. Up zooms in. Drag the thumb or tap anywhere on the track; the hit area is 44 px wide
// (it reaches left over the map). The mouse wheel still zooms too, and the thumb follows (sync each frame).
//
// The value is 0 (zoomed out: the widest view) to 1 (zoomed in: the narrowest), on a log scale of the view width so each
// part of the track zooms by the same factor. The pure part (sliderValue, sliderWidth, trackValue) has Node tests.

export const TRACK_PX = 180; // the track's length (brand file)
const STEP = 0.05; // an arrow key's step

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
 * @param {HTMLElement} parent the game's buttons layer (ui/hud.js #controls)
 * @param {{limits(): {min: number, max: number}, width(): number, setWidth(w: number): void}} opts the zoom limits now (the
 *   widest changes with the aspect and while a Scorpion aims), the view width now, and what moving the slider asks for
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
  const track = element.querySelector('.zoom-track');
  parent.appendChild(element);

  let shown = -1;
  let grab = 0; // px between the finger and the thumb's centre when the drag started on the thumb (no jump)
  const value = () => { const l = limits(); return sliderValue(width(), l.min, l.max); };
  function show(v) {
    if (Math.abs(v - shown) < 1e-4) return;
    shown = v;
    element.style.setProperty('--zoom', v.toFixed(4));
    element.setAttribute('aria-valuenow', String(Math.round(100 * v)));
  }
  function set(v) {
    const l = limits();
    setWidth(sliderWidth(v, l.min, l.max));
    show(value());
  }
  const at = (e) => trackValue(e.clientY - grab, track.getBoundingClientRect().top);

  element.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    element.setPointerCapture(e.pointerId);
    const r = track.getBoundingClientRect();
    const thumbY = r.top + (1 - shown) * r.height;
    grab = Math.abs(e.clientY - thumbY) <= 14 ? e.clientY - thumbY : 0; // on the thumb: keep its offset; on the track: jump there
    set(at(e));
  });
  element.addEventListener('pointermove', (e) => { if (element.hasPointerCapture(e.pointerId)) set(at(e)); });
  element.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? STEP : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -STEP : 0;
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    set(value() + d);
  });
  element.addEventListener('contextmenu', (e) => e.preventDefault());

  return {
    element,
    /** Moves the thumb to the view width now (call every frame: the wheel, a glide and the aim zoom change it); writes only on a change. */
    sync() { show(value()); },
  };
}
