// Gives a side of a test match a finished HQ extension (issue #295: they replace the Workshop and the Tank Works) or Plant.
import { pickSite } from '../../src/sim/bot_build.js';
import { extensionSpot, hqOf, isExtension, structureMaxHp } from '../../src/sim/structures.js';
import { link, orderPlace } from './hq.js';

const OLD = { workshop: 'extWheeled', tankWorks: 'extTracked' }; // the older tests' names

/**
 * Orders and finishes a building of `kind` for `side` (default the wheeled extension; an extension at its spot on the HQ, another kind
 * where the bot would put it); returns the structure. Money is left as it was.
 */
export function giveExtension(m, side, { prefer = 'behind', kind = 'extWheeled' } = {}) {
  kind = OLD[kind] ?? kind;
  const money = m.money[side];
  m.money[side] = 1e7;
  const o = isExtension(kind) ? extensionSpot(hqOf(m, side), kind) : pickSite(m, side, kind, prefer);
  if (!o) throw new Error(`giveExtension: no site for ${kind}`);
  const r = orderPlace(m, side, kind, o.x, o.z, o.dir);
  m.money[side] = money;
  if (!r.ok) throw new Error(`giveExtension: ${kind} refused ${r.reason}`);
  const s = m.structures.find((k) => k.id === r.id);
  s.built = 1; s.hp = structureMaxHp(s);
  return link(m, s);
}

/** The older name: the wheeled extension (the Hare, the Jackal, the Scorpion...). */
export const giveWorkshop = giveExtension;

/** The tracked extension (the Lynx and the Bison). */
export const giveTankWorks = (m, side) => giveExtension(m, side, { kind: 'extTracked' });

/** A Plant near the HQ. */
export const givePlant = (m, side) => giveExtension(m, side, { kind: 'plant' });
