// Gives a side of a test match a finished Workshop or Tank Works, placed where the bot would put it.
import { pickSite } from '../../src/sim/bot_build.js';
import { structureMaxHp } from '../../src/sim/structures.js';
import { link, orderPlace } from './hq.js';

/** Places and finishes a Workshop (or another `kind`), joined by cable, for `side` (level `level`); returns the structure. Money is left as it was. */
export function giveWorkshop(m, side, { level = 1, prefer = 'behind', kind = 'workshop' } = {}) {
  const money = m.money[side];
  m.money[side] = 1e6;
  const o = pickSite(m, side, kind, prefer);
  if (!o) throw new Error('giveWorkshop: no site for a building');
  const r = orderPlace(m, side, kind, o.x, o.z, o.dir);
  m.money[side] = money;
  if (!r.ok) throw new Error(`giveWorkshop: refused ${r.reason}`);
  const s = m.structures.find((k) => k.id === r.id);
  s.built = 1; s.level = level; s.hp = structureMaxHp(s);
  return link(m, s);
}

/** The same for a Tank Works (the Lynx and the Bison). */
export const giveTankWorks = (m, side) => giveWorkshop(m, side, { kind: 'tankWorks' });

/** The same for a Plant. */
export const givePlant = (m, side) => giveWorkshop(m, side, { kind: 'plant' });

/** The same for a repair bay (issue #242): where the bot puts one. */
export const giveRepairBay = (m, side) => giveWorkshop(m, side, { kind: 'repairBay' });
