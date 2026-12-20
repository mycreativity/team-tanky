// The picture of each unit, wherever one is shown (#322): the loadout, the rewards, the buy tiles, How to play. The hangar draws them in the
// look the player wears (journey/stage/cards.js) and hands them in here; until then, and on a page without the hangar (the sandbox, the kit),
// it is the file in assets/ui/units. An <img data-unit="heavy"> changes by itself when a new picture comes in.

import { UNITS, buyPicture } from '../render/model_files.js';

const drawn = new Map(); // kind -> data URL

/** The picture of `kind` now. */
export const unitPicture = (kind) => drawn.get(kind) ?? buyPicture(UNITS, kind);

/** A new picture of `kind`: every <img data-unit> of it on the page shows it at once. */
export function setUnitPicture(kind, src, doc = document) {
  if (drawn.get(kind) === src) return;
  drawn.set(kind, src);
  for (const img of doc.querySelectorAll(`img[data-unit="${kind}"]`)) img.src = src;
}
