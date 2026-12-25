// Plays the emotes (#503): four short animations of painted layers, in the battle, on the end screen and on the Tour of Duty. How they move is emote_clips.js.
//
//   const emotes = createEmotes({ sound })     one for the page; `sound(id)` plays an emote's sound
//   await emotes.load()                        reads and decodes the one picture with all parts, before the battle. After it nothing is read or decoded
//   emotes.play(box, id, { still, mute })      fills `box` (any size: a square of 100 units) and empties it again when it is over; what played there stops.
//                                              `still`: the one picture that tells it, for as long (reduced motion). Returns {stop(), done: Promise}, or null when it cannot
// The parts are drawn into canvases when an emote starts (the picture is decoded already) and only move by transform and opacity, on the compositor.

import { PARTS, SCALE } from './emote_parts.js';
import { CLIPS, CLIP_MS } from './emote_clips.js';

export const PICTURE = 'assets/ui/emotes/parts.webp';
const EASES = { in: 'cubic-bezier(.55,0,1,.6)', out: 'cubic-bezier(.1,.7,.3,1)' };
const REST = { x: 0, y: 0, s: 1, sx: 1, sy: 1, r: 0, o: 1 };

/** The keyframes of `keys` for a box where one unit is `unit` px: only transform and opacity. Before its first key a layer looks as in that key, after its last as in that one. */
export function framesOf(keys, unit, flip = false) {
  let now = REST;
  const out = keys.map(([ms, to, ease]) => {
    now = { ...now, ...to };
    const { x, y, s, sx, sy, r, o } = now;
    return { offset: ms / CLIP_MS, opacity: o, easing: EASES[ease] ?? 'linear', transform: `translate(${+(x * unit).toFixed(2)}px, ${+(y * unit).toFixed(2)}px) rotate(${r}deg) scale(${+(s * sx * (flip ? -1 : 1)).toFixed(4)}, ${+(s * sy).toFixed(4)})` };
  });
  if (out[0].offset > 0) out.unshift({ ...out[0], offset: 0, easing: 'linear' });
  if (out.at(-1).offset < 1) out.push({ ...out.at(-1), offset: 1 });
  return out;
}

export function createEmotes({ doc = globalThis.document, url = PICTURE, sound = () => {}, fetch: get = globalThis.fetch?.bind(globalThis), decode = globalThis.createImageBitmap?.bind(globalThis) } = {}) {
  let sheet = null, loading = null;
  const playing = new Map(); // box -> stop

  /** The picture, decoded: true, or false when it did not come (then nothing plays, and the next call tries again). */
  function load() {
    return loading ??= get(url).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.blob(); }).then((b) => decode(b)).then((bitmap) => { sheet = bitmap; return true; })
      .catch((err) => { loading = null; console.warn('the emotes did not load:', err); return false; });
  }

  function layer({ part, keys, flip, from: [fx, fy] = [0.5, 0.5] }, unit) {
    const [x, y, w, h] = PARTS[part], c = doc.createElement('canvas'), k = unit / SCALE;
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(sheet, x, y, w, h, 0, 0, w, h);
    Object.assign(c.style, { position: 'absolute', left: `calc(50% - ${w * k * fx}px)`, top: `calc(50% - ${h * k * fy}px)`, width: `${w * k}px`, height: `${h * k}px`, transformOrigin: `${fx * 100}% ${fy * 100}%` });
    return { el: c, frames: framesOf(keys, unit, flip) };
  }

  function play(box, id, { still = false, mute = false, at = null } = {}) {
    const clip = CLIPS[id];
    if (!clip || !sheet || !box) return null;
    playing.get(box)?.();
    const unit = (box.clientWidth || 84) / 100, stage = doc.createElement('div'), groups = {}, all = [];
    stage.className = 'emote-stage'; stage.setAttribute('aria-hidden', 'true');
    stage.style.cssText = 'position:absolute;inset:0;pointer-events:none';
    for (const [name, keys] of Object.entries(clip.groups ?? {})) all.push({ el: groups[name] = Object.assign(doc.createElement('div'), { style: 'position:absolute;inset:0' }), frames: framesOf(keys, unit) });
    for (const l of clip.layers) {
      const made = layer(l, unit), into = l.in ? groups[l.in] : stage;
      if (l.in && !into.parentNode) stage.append(into);
      into.append(made.el);
      all.push(made);
    }
    box.append(stage);
    const moves = all.map(({ el, frames }) => el.animate(frames, { duration: CLIP_MS, fill: 'both' }));
    let over, timer = null;
    const done = new Promise((ok) => { over = ok; });
    const stop = () => {
      if (playing.get(box) !== stop) return;
      playing.delete(box);
      clearTimeout(timer);
      for (const m of moves) m.cancel();
      stage.remove();
      over();
    };
    playing.set(box, stop);
    if (still || at !== null) for (const m of moves) { m.pause(); m.currentTime = at ?? clip.still; }
    if (at === null) timer = setTimeout(stop, CLIP_MS); // a timer and not the animation's end: a hidden page may not run that
    if (!mute) sound(id);
    return { stop, done };
  }

  return { load, play, get ready() { return !!sheet; }, stop: () => { for (const s of [...playing.values()]) s(); } };
}
