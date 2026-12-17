// The hangar behind the screens as still pictures (#267), with the interface of the real one (stage/hangar.js, #272): no 3D, every
// promise resolves at once. It stays for tests (&stage=placeholder) and for a page without WebGL.
//
//   show(kind, {by: 'stand' | 'drive' | 'lift', lod0})   Promise 'done' | 'replaced' | 'missing'. Never throws
//   skip()                          ends a drive-in or a lift now
//   turnable(el, {onAngle(deg)})    drag on `el` turns the unit; returns off()
//   setAngle(deg), setLook({sticker, camo}), setParked([kind]), setFlag(on)
//   frame('hub' | 'unit' | 'look' | 'first' | 'dim')     where the unit stands in the picture, or the hangar dimmed
//   preload([kind]), quiet(on), suspend(), resume(), on('loading' | 'ready' | 'angle', fn), kind, busy

import { h } from '../ui/dom.js';

const HANGAR = 'assets/ui/journey/hangar.webp';

export function createStage({ root, pictureOf = () => null }) {
  const unit = h('img', { class: 'stage-unit', alt: '', hidden: true });
  const el = h('div', { class: 'stage-still', 'data-frame': 'hub' }, h('img', { class: 'stage-hangar', src: HANGAR, alt: '' }), unit);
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
    skip() {}, turnable: () => () => {}, setAngle() {}, setLook() {}, setParked() {}, setFlag() {},
    frame(name) { el.dataset.frame = name; },
    preload() {}, quiet() {}, suspend() { el.hidden = true; }, resume() { el.hidden = false; },
    on: () => () => {},
    get kind() { return kind; }, busy: false,
  };
}
