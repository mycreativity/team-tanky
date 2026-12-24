// The players' looks in a battle (#275): `full.looks` ([{sticker, camo, mark?}, {sticker, camo, mark?}] by side, after the server's clash rule,
// server/journey/manager.js) onto every unit and building of each side (tank_view.js setSideLooks). Loaded only when a battle sends
// looks (src/net/online_game.js, a journey battle), so the page without the switch never asks for it, the look data or the stickers' atlas.
// The atlas is loaded once; until it is there the sides wear their camo and keep their emblem. Applying the same looks again changes nothing.

import * as THREE from 'three';
import { camoOf, camoShape, CAMOS, STICKERS, stickerCells } from '../journey/data/looks.js';
import { DEFAULT_LOGOS, STICKERS_FILE } from '../ui/logos.js';
import { setSideLooks } from './tank_view.js';

let atlas = null; // Promise of the texture (null: failed, the emblems stay)
let shown = '';

/** The stickers' atlas, as the emblems' (tank_view.js loadTankEmblems) but RGBA with straight alpha. `load(url)`: for the tests. */
export function loadStickers(load = (url) => new THREE.TextureLoader().loadAsync(url)) {
  atlas ??= load(`./${STICKERS_FILE}`).then((t) => {
    t.flipY = true;
    t.premultiplyAlpha = false;
    t.colorSpace = THREE.NoColorSpace; // the full-colour cells are sRGB; the shader converts them (the one-colour ones are data)
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }).catch((err) => {
    console.warn(`looks: ${STICKERS_FILE} could not be loaded (${err?.message || err}); the units keep their emblems`);
    return null;
  });
  return atlas;
}

/** The sides' own emblems (logos.js DEFAULT_LOGOS) as stickers: the second cue of a side whose camo the clash rule changed. */
const OWN_MARK = { anchor: 'anchor', peak: 'mountain' };

/** One side's look as tank_view.js wears it, or null. `mark` (the clash rule changed its camo): the side plates show the side's own emblem. */
export function lookFor(look, side = 0) {
  if (!look) return null;
  const cells = stickerCells(look.sticker);
  const mark = look.mark ? stickerCells(OWN_MARK[DEFAULT_LOGOS[side]?.emblem]) : null;
  const camo = camoOf(look.camo) ?? CAMOS[0];
  return { tones: camo.tones, shape: camoShape(camo.id), colour: cells?.colour ?? 0, mono: (mark ?? cells ?? stickerCells(STICKERS[0].id)).mono };
}

/**
 * The battle's looks onto the sides (null or none: as before). `wake()` asks for a frame once something changed. Resolves when the
 * stickers are on too.
 */
export async function applyLooks(looks, wake = () => {}, load) {
  const key = JSON.stringify(looks ?? null);
  if (key === shown) return;
  shown = key;
  if (!Array.isArray(looks)) { setSideLooks(null); wake(); return; }
  const list = [0, 1].map((side) => lookFor(looks[side], side));
  setSideLooks(list, undefined); // the camo at once (the stickers too when the atlas is there from a battle before)
  wake();
  const t = await loadStickers(load);
  if (shown !== key) return; // newer looks came meanwhile
  setSideLooks(list, t);
  wake();
}
