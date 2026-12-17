// Story 06: gives a side of a test match a finished Workshop (the Bison needs one), placed where the bot would put it.
import { pickSite } from '../../src/sim/bot_build.js';
import { orderPlace, structureMaxHp } from '../../src/sim/structures.js';

/** Places and finishes a Workshop for `side` (level `level`); returns the structure. Money is left as it was. */
export function giveWorkshop(m, side, { level = 1, prefer = 'behind' } = {}) {
  const money = m.money[side];
  m.money[side] = 1e6;
  const o = pickSite(m, side, 'workshop', prefer);
  if (!o) throw new Error('giveWorkshop: no site for a workshop');
  const r = orderPlace(m, side, 'workshop', o.x, o.z, o.dir);
  m.money[side] = money;
  if (!r.ok) throw new Error(`giveWorkshop: refused ${r.reason}`);
  const s = m.structures.find((k) => k.id === r.id);
  s.built = 1; s.level = level; s.hp = structureMaxHp(s);
  return s;
}
