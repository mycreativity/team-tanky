// The Dragonfly trial scene (issue #265): `?sandbox&dragonfly` starts here instead of from one Mule, so the owner can fly at once on a phone.
// Pure JavaScript, no randomness: buildings are placed with structures.js canPlace (the first spot that fits on rings round a wished point)
// and stand finished, joined by straight cables (power.js), as the tests' giveBuilding does. Nothing is paid.
//   West (side 0): HQ, a Plant, two Airbases, a Dragonfly landed and full on the first one, a Mule beside it (the rescue).
//   East (side 1): HQ, a Plant with its cable, a Hornet, a Mule, a Scorpion and two Jackals with a Lynx at the front: targets and the danger.
// Both sides keep their money; the match is a normal sandbox duel from there.

import { addStructure, canPlace, footprint, frontDir, structureMaxHp } from './structures.js';
import { createTank } from './drive.js';
import { nextSerial } from './unit_numbers.js';
import { joinCable, startCable, updatePower } from './power.js';
import { baseOf, islandCentre } from './match.js';
import { padOf } from './air.js';

const RING = 4; // metres between the rings searched for a spot
const RINGS = 12;

/** A finished building of `kind` for `side` at the first spot that fits near (x, z), or null. */
export function placeNear(match, side, kind, x, z, dir = frontDir(match.level, side)) {
  for (let r = 0; r <= RINGS; r++) {
    const n = r ? 8 * r : 1;
    for (let k = 0; k < n; k++) {
      const a = (k * 2 * Math.PI) / n, px = x + Math.cos(a) * r * RING, pz = z + Math.sin(a) * r * RING;
      if (!canPlace(match, side, kind, px, pz, dir, { connect: false }).ok) continue;
      const s = addStructure(match, side, kind, footprint(match.level, kind, px, pz, dir), { cost: 0, buildTime: 1 });
      s.built = 1; s.hp = structureMaxHp(s);
      return s;
    }
  }
  return null;
}

/** A straight finished cable from building `a` to `b` (no event kept). */
export function wire(match, a, b) {
  const from = match.events.length;
  joinCable(match, startCable(match, a.side, a.id, [{ x: a.x, z: a.z }, { x: b.x, z: b.z }]), b.id);
  match.events.length = from;
  updatePower(match);
}

/** A unit of `kind` for `side` at (x, z) facing `heading`; returns it. */
export function unitAt(match, side, kind, x, z, heading = 0) {
  const t = createTank({ id: match.nextId++, side, kind, x, z, heading, serial: nextSerial(match, side) });
  match.tanks.push(t);
  return t;
}

/** The point `ahead` metres from `side`'s start towards the centre of the field and `across` to its right. */
function towards(match, side, ahead, across = 0) {
  const b = baseOf(match.level, side), c = islandCentre(match.level), h = Math.atan2(c.z - b.z, c.x - b.x);
  return { x: b.x + Math.cos(h) * ahead - Math.sin(h) * across, z: b.z + Math.sin(h) * ahead + Math.cos(h) * across, h };
}

/** Sets up the trial scene on a fresh match made with {trial: true} (see the header); returns {heli, mule, airbases}. */
export function setupTrial(match) {
  const from = match.events.length;
  match.tanks = []; // the start Mules go: each side gets its own below
  const put = (side, kind, ahead, across) => { const p = towards(match, side, ahead, across); return placeNear(match, side, kind, p.x, p.z); };
  const hq0 = put(0, 'hq', -16, 0), plant0 = put(0, 'plant', -18, 26), air0 = put(0, 'airbase', 6, -24), air1 = put(0, 'airbase', 6, 24);
  for (const s of [plant0, air0, air1]) if (s && hq0) wire(match, hq0, s);
  const hq1 = put(1, 'hq', -16, 0), plant1 = put(1, 'plant', 0, 30), hornet = put(1, 'rocketTurret', 30, -12);
  for (const s of [plant1, hornet]) if (s && hq1) wire(match, hq1, s);
  const p0 = towards(match, 0, 20, 0), p1 = towards(match, 1, 20, 0), f1 = towards(match, 1, 60, 0);
  const mule = unitAt(match, 0, 'salvage', p0.x, p0.z, p0.h);
  unitAt(match, 1, 'salvage', p1.x, p1.z, p1.h);
  unitAt(match, 1, 'artillery', p1.x - 6 * Math.cos(p1.h), p1.z - 6 * Math.sin(p1.h) + 10, p1.h);
  for (const [dx, kind] of [[-8, 'light'], [0, 'lynx'], [8, 'light']]) unitAt(match, 1, kind, f1.x - Math.sin(f1.h) * dx, f1.z + Math.cos(f1.h) * dx, f1.h);
  let heli = null;
  if (air0) {
    const p = padOf(match, air0);
    heli = unitAt(match, 0, 'dragonfly', p.x, p.z, air0.heading);
    heli.base = air0.id; heli.y = heli.prevY = p.y;
  }
  updatePower(match);
  match.events.length = from;
  return { heli, mule, airbases: [air0, air1].filter(Boolean), hq: [hq0, hq1] };
}
