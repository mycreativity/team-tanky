// The hangar behind the screens as still pictures (#267), with the interface of the real one (stage/hangar.js, #272): no 3D, every
// promise resolves at once. It stays for tests (&stage=placeholder) and for a page without WebGL.
//
//   show(kind, {by: 'stand' | 'drive' | 'lift', lod0})   Promise 'done' | 'replaced' | 'missing'. Never throws
//   skip()                          ends a drive-in or a lift now
//   unitAt(x, y)                    null: no 3D units to tap here (#343)
//   turnable(el, {onAngle(deg)})    nothing to look round here; returns off()
//   door(open), doorBack(), look(v), home()     nothing here: the picture's door is open
//   setAngle(deg), setLook({sticker, camo}), setParked([kind]), setFlag(on), preloadStickers([id])
//   cards([kind], look, fn)         none here: the units keep their files' pictures; returns stop()
//   frame('hub' | 'unit' | 'full' | 'look' | 'first' | 'dim')     where the unit stands in the picture, or the hangar dimmed
//   preload([kind]), quiet(on), still(on), suspend(), resume(), on('loading' | 'ready' | 'angle', fn), kind, busy

import { h } from '../ui/dom.js';
import { stickerOf } from '../data/looks.js';

const HANGAR = 'assets/ui/journey/hangar.webp';

export function createStage({ root, pictureOf = () => null }) {
  const unit = h('img', { class: 'stage-unit', alt: '', hidden: true });
  const sticker = h('img', { class: 'stage-sticker', alt: '' }); // the flag from the crane beam, with the sticker: the camo is the live stage's (#275)
  const flag = h('div', { class: 'stage-flag', hidden: true }, sticker);
  const el = h('div', { class: 'stage-still', 'data-frame': 'hub' }, h('img', { class: 'stage-hangar', src: HANGAR, alt: '' }), flag, unit);
  root.append(el);
  let kind = null;
  return {
    async show(next) {
      const src = pictureOf(next);
      kind = src ? next : null;
      unit.hidden = !src;
      if (src) unit.src = src;
      return src ? 'done' : 'missing';
    },
    skip() {}, unitAt: () => null, turnable: () => () => {}, setAngle() {}, setParked() {}, look() {}, home() {}, door() {}, doorBack() {}, doorOpen: true,
    setLook({ sticker: id } = {}) { if (id === undefined) return; const file = stickerOf(id)?.file; sticker.hidden = !file; if (file) sticker.src = `assets/ui/journey/${file}`; }, // a camo alone leaves the flag
    preloadStickers() {}, cards: () => () => {},
    setFlag(on) { flag.hidden = !on; },
    frame(name) { el.dataset.frame = name; },
    preload() {}, quiet() {}, still(on) { el.classList.toggle('is-still', !!on); }, suspend() { el.hidden = true; }, resume() { el.hidden = false; },
    on: () => () => {},
    get kind() { return kind; }, busy: false,
  };
}
