// The Dragonfly trial scene (issue #265): `?sandbox&dragonfly` starts here, so the owner can fly at once on a phone.
// Pure JavaScript, no randomness: buildings are placed with structures.js canPlace (the first spot that fits on rings round a wished point)
// and stand finished, as the tests' giveBuilding does (power is a sum per side since #294: no cables). Nothing is paid.
//   West (side 0): HQ, a Plant, two Airbases, a Dragonfly landed and full on the first one.
//   East (side 1): HQ, a Plant, a Hornet, a Scorpion and two Jackals with a Lynx at the front: targets and the danger.
// A side that already has its HQ (createMatch startHq) keeps it.
// Both sides keep their money; the match is a normal sandbox duel from there.

import { addStructure, canPlace, footprint, frontDir, hqOf, structureMaxHp } from './structures.js';
import { createTank } from './drive.js';
import { nextSerial } from './unit_numbers.js';
import { updatePower } from './power.js';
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

/** Sets up the trial scene on a fresh match made with {trial: true} (see the header); returns {heli, airbases, hq}. */
export function setupTrial(match) {
  const from = match.events.length;
  match.tanks = []; // the start units go
  const put = (side, kind, ahead, across) => { const p = towards(match, side, ahead, across); return placeNear(match, side, kind, p.x, p.z); };
  const hq0 = hqOf(match, 0) ?? put(0, 'hq', -16, 0);
  put(0, 'plant', -18, 26);
  const air0 = put(0, 'airbase', 6, -24), air1 = put(0, 'airbase', 6, 24);
  const hq1 = hqOf(match, 1) ?? put(1, 'hq', -16, 0);
  put(1, 'plant', 0, 30); put(1, 'rocketTurret', 30, -12);
  const p1 = towards(match, 1, 20, 0), f1 = towards(match, 1, 60, 0);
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
  return { heli, airbases: [air0, air1].filter(Boolean), hq: [hq0, hq1] };
}
