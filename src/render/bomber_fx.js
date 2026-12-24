// The effects of the Condor (issue #375; wiki Spec-2026-12-22-condor-design): its explosion, the launch, and the smoke and fire of its drone in the air.
// No three.js here, so Node tests can check it; combat_view.js calls it and draws what it puts in its pools.
//
// Everything comes from what the page is shown, never from the match: the `bombBlast`, `droneHit` and `droneDown` events (the server sends them only to a side that
// may know), the drones and the units the side sees. A launch has no event for the enemy, so it is read off the truck itself (createTruckWatch): only
// a truck that was in sight just before and still is tells of one. The sounds go the same way (audio/bomber_sound.js).
//
// The explosion (BOMB) is the film of blast_film.js, the biggest but for an HQ's: a white flash (never thinned: with the drone's shadow it is the warning), the
// fire, black smoke of the same film that climbs out of it as a column, the ring of dust to the edge of the blast, and what it throws. Until the film
// has loaded it is particles.

import { RULES } from '../sim/rules.js';
import { isBomber } from '../sim/kinds.js';
import { RAIL_AT } from '../sim/bomber.js';
import { WATER_LEVEL } from '../world/navgrid.js';
import { hushFilms, playFilm, playFlash, playWave } from './blast_film.js';
import { BLAST_SIZES } from './blast_sizes.js';
import { emitBlast, spawn } from './combat_fx.js';

// Metres and seconds. How large, long and slow its fire is stands with all the others in blast_sizes.js (`bomb`). `ring`: puffs of dust that run out with the wave.
export const BOMB = Object.freeze({
  hush: 0.15,
  flash: Object.freeze({ size: 40, life: 0.24, up: 5 }),
  fire: Object.freeze({ rate: BLAST_SIZES.bomb.rate, life: BLAST_SIZES.bomb.seconds, fade: BLAST_SIZES.bomb.thin, rank: BLAST_SIZES.bomb.rank, grow: 1, rise: 1.6, over: true }),
  // The smoke that climbs out of the fire: it starts `at` seconds after it (before that the fire hides it, and a phone would paint it for nothing).
  column: Object.freeze({ at: 0.9, up: 7.2, size: 22.5, film: Object.freeze({ rate: 0.24, life: 7, fade: 3.4, enter: 0.5, skip: 1.45, rise: 2.5, grow: 1.6, tall: 1.5, light: 0.3, heat: 0, alpha: 0.95 }) }),
  waves: Object.freeze([{ life: 0.8, alpha: 1.35 }, { life: 1.6, alpha: 1.35 }].map(Object.freeze)), // the first is out from under the fire at once, the second hangs on
  ring: Object.freeze({ count: 30, size: 1.7, from: 0.45, reach: [0.88, 1], drag: 2.4, alpha: 1.4 }), // drag: combat_fx.js SPEC.dust's, so that a puff comes to rest at the edge
  throws: 1.15,
  pieces: Object.freeze({ count: 8, size: [0.8, 1.9], out: [9, 19], up: [9, 16], from: 2, high: [0, 1.5] }),
  // A unit that goes with it, this share of the radius near (on the phone presets: `takesInPhone`) and this many seconds after it, has no fireball of its own but
  // only bits: it stands in this one, and soft smoke over soft smoke is what a phone pays for.
  takesIn: 0.75, takesInPhone: 0.95, within: 0.3,
  // On the phone presets a blast near one of moments ago (metres, seconds) has a smaller, shorter fire, one wave and no column: the first one's stands for them all.
  // The flash stays. Four at once would otherwise paint more than a falling HQ.
  crowd: Object.freeze({ near: 60, within: 3, life: 1.9, fade: 1.1, size: 0.75 }),
  old: 3, // without the film: a tank's blast this many times as large
});

// The drone in the air: puffs a second at a preset's full scale, by the hits it can still take.
export const FLIGHT = Object.freeze({
  tail: -1.6, // metres from its middle to the engine
  haze: Object.freeze({ kind: 'wisp', rate: 5, size: 0.5, alpha: 0.4 }), // whole: hardly there
  light: Object.freeze({ kind: 'wisp', rate: 14, size: 1.1, alpha: 1.6 }), // hit once
  thick: Object.freeze({ kind: 'dsmoke', rate: 20, size: 1.15, alpha: 1 }), // one more brings it down
  fall: Object.freeze({ kind: 'dsmoke', rate: 34, size: 1.5, alpha: 1.1 }),
  flame: Object.freeze({ kind: 'flame', rate: 75, size: 1.15, alpha: 1 }), // and it burns: until the film has loaded; after that
  fire: Object.freeze({ every: 0.045, size: 4.5, film: Object.freeze({ rate: 1.1, life: 0.42, fade: 0.3, skip: 0.1, light: 0, heat: 1.1, calm: true }) }), // a small film of fire this often, seconds
});
// What each flyer sheds, against the drone's: `size` times as large and as wide apart, from `at` metres along and beside its middle (the Vulture's (#437): its left inner engine), `lift` over it; its hits come from its rule. A jet leaves no haze.
const FLYERS = Object.freeze({
  bomber: Object.freeze({ rule: 'bomber', size: 1, at: [FLIGHT.tail, 0], fire: [0, 0], haze: true, down: 1.3 }),
  airstrike: Object.freeze({ rule: 'airstrike', size: 2.4, at: [0.6, -5], fire: [1.5, -5], haze: false, down: 2.6 }),
});
const LAUNCH = { puffs: 7, dust: 10, behind: 3.4 };

/**
 * Tells of what the Condors in sight do, from one frame to the next: `update(units, on)` calls on.launch(unit) when a drone leaves the rail and on.loaded(unit) when a
 * new one is aboard. A truck that was not in the list of the frame before says nothing.
 */
export function createTruckWatch() {
  const was = new Map(), now = new Set(); // id -> its drone aboard (1 | 0)
  return {
    update(units, on) {
      now.clear();
      for (const u of units) {
        if (!isBomber(u.kind) || !(u.hp > 0) || u.ghost) continue;
        const aboard = u.aboard > 0 ? 1 : 0, before = was.get(u.id);
        now.add(u.id); was.set(u.id, aboard);
        if (before === 1 && !aboard) on.launch?.(u); else if (before === 0 && aboard) on.loaded?.(u);
      }
      for (const id of was.keys()) if (!now.has(id)) was.delete(id);
    },
    reset() { was.clear(); },
  };
}

/**
 * @param {{fx: object, films: {ready: boolean, pool: object}, debris: {burst: Function}, groundAt: (x: number, z: number) => number, rand?: () => number, crash?: (x: number, z: number) => void}} opts
 *   fx: combat_fx.js createFx; films: blast_film_view.js; debris: blast_debris.js; crash: a Vulture shot down reached the ground there
 */
export function createBomberFx({ fx, films, debris, groundAt, rand = Math.random, crash = null }) {
  const watch = createTruckWatch();
  const drones = new Map(); // id -> {left: hits it can still take, falls, x, y, z: where it was, owed, burning, seen}
  const blasts = []; // the last explosions: {x, y, z, r, age, turn, column: its smoke still has to start}
  const stateOf = (id, kind = 'bomber') => { let s = drones.get(id); if (!s) drones.set(id, s = { kind, lastX: NaN, lastZ: NaN, left: RULES[FLYERS[kind].rule].hits, falls: false, x: NaN, y: 0, z: 0, owed: 0, burning: 0, gone: 0, seen: true }); return s; };

  function launch(u) {
    const c = Math.cos(u.heading), n = Math.sin(u.heading), y = groundAt(u.x, u.z), top = y + RULES.bomber.launchHeight, k = fx.scale * fx.thin;
    for (let i = Math.max(3, Math.round(LAUNCH.puffs * k)); i > 0; i--) { // off the rail's foot, thrown back
      const v = 2 + 3 * rand(), d = RAIL_AT - 1.5 - rand();
      spawn(fx, 'puff', u.x + c * d, top - 1.1 + rand() * 0.6, u.z + n * d, -c * v + (rand() - 0.5) * 1.5, 0.3 + rand() * 0.6, -n * v + (rand() - 0.5) * 1.5, y, rand, 2.3 * (0.8 + 0.4 * rand()) * fx.thinSize);
    }
    for (let i = Math.max(4, Math.round(LAUNCH.dust * k)); i > 0; i--) { // the ground behind the truck
      const side = (rand() * 2 - 1) * 0.8, v = 3 + 5 * rand(), x = u.x - c * LAUNCH.behind, z = u.z - n * LAUNCH.behind;
      spawn(fx, 'dust', x + (rand() - 0.5) * 2, groundAt(x, z) + 0.4, z + (rand() - 0.5) * 2, (-c - n * side) * v, 0.3 + 0.8 * rand(), (-n + c * side) * v, groundAt(x, z), rand, 1.2 * fx.thinSize);
    }
  }
  const on = { launch };

  /** `what` (FLIGHT) shed along the way from where the drone was to where it is. */
  function shed(what, owed, s, x, y, z, floor, big = 1) {
    for (; owed >= 1; owed--) {
      const k = rand(), wide = 0.5 * big;
      spawn(fx, what.kind, s.x + (x - s.x) * k + (rand() - 0.5) * wide, s.y + (y - s.y) * k, s.z + (z - s.z) * k + (rand() - 0.5) * wide, (rand() - 0.5) * 0.6, 0.2 + 0.4 * rand(), (rand() - 0.5) * 0.6,
        floor, rand, what.size * big * (0.8 + 0.4 * rand()) * fx.thinSize, what.alpha);
    }
    return owed;
  }

  /** One frame of flyer `d`: what it sheds from where it was to where it is. */
  function flies(d, kind, dt, inView) {
    const f = FLYERS[kind], c = Math.cos(d.heading), n = Math.sin(d.heading), s = stateOf(d.id, kind), full = RULES[f.rule].hits;
    const x = d.x + c * f.at[0] - n * f.at[1], z = d.z + n * f.at[0] + c * f.at[1], y = d.y;
    s.seen = true; s.gone = 0; s.lastX = d.x; s.lastZ = d.z;
    if (d.hits < s.left) s.left = d.hits; // a page that did not hear the hit (a reconnect, or the drone was out of sight)
    if (d.hits === 0) s.falls = true;
    if (s.x === s.x && inView(d.x, d.y, d.z)) {
      const what = s.falls ? FLIGHT.fall : s.left <= 1 ? FLIGHT.thick : s.left < full ? FLIGHT.light : f.haze ? FLIGHT.haze : null, k = dt * fx.scale * fx.thin, floor = groundAt(d.x, d.z);
      if (what) s.owed = shed(what, s.owed + what.rate * k, s, x, y, z, floor, f.size);
      const fireX = d.x + c * f.fire[0] - n * f.fire[1], fireZ = d.z + n * f.fire[0] + c * f.fire[1];
      if (s.falls && films.ready) {
        for (s.burning += dt; s.burning >= FLIGHT.fire.every; s.burning -= FLIGHT.fire.every) playFilm(films.pool, fireX, y - 1.1 * f.size, fireZ, FLIGHT.fire.size * f.size * (0.8 + 0.4 * rand()), { ...FLIGHT.fire.film, turn: (rand() * 2 - 1) * 3, flip: rand() < 0.5 });
      } else if (s.falls) s.burning = shed(FLIGHT.flame, s.burning + FLIGHT.flame.rate * k, s, fireX, y + 0.3, fireZ, floor, f.size);
    }
    s.x = x; s.y = y; s.z = z;
  }

  return {
    /** A `bombBlast` event: {x, y, z, r}, or a Vulture's `strikeBomb` (#437): its eight run into each other, so after the first they are the small ones of a crowd on every preset. */
    blast(e) {
      const { x, z } = e, r = e.r ?? RULES.bomber.blastRadius, ground = groundAt(x, z), wet = ground < WATER_LEVEL, y = Math.max(ground, WATER_LEVEL), k = r / 14;
      const turn = (rand() * 2 - 1) * 0.25;
      const strip = e.type === 'strikeBomb', crowd = (strip || fx.scale < 1) && blasts.some((b) => b.age < BOMB.crowd.within && Math.hypot(b.x - x, b.z - z) < BOMB.crowd.near);
      blasts.push({ x, y, z, r, age: 0, turn, column: films.ready && !crowd });
      if (blasts.length > 16) blasts.shift();
      if (wet) emitBlast(fx, 'water', x, y, z, y, rand, 2.6);
      if (!films.ready) { emitBlast(fx, 'destroyed', x, y + 1.6, z, y, rand, BOMB.old * k); return; }
      const { pool } = films, { flash, fire } = BOMB;
      hushFilms(pool, BOMB.hush, x, z, r * 0.6);
      for (const w of crowd ? BOMB.waves.slice(0, 1) : BOMB.waves) playWave(pool, x, y, z, 2 * r, w.life, w); // its edge is the edge of the blast
      playFilm(pool, x, y, z, (BLAST_SIZES.bomb.fire / films.sheet.films.hq.fire) * k * (crowd ? BOMB.crowd.size : 1), { ...fire, ...(crowd ? { life: BOMB.crowd.life, fade: BOMB.crowd.fade } : null), turn });
      playFlash(pool, x, y + flash.up * k, z, flash.size * k, flash.life);
      if (!wet) {
        emitBlast(fx, 'bomb', x, y + 1, z, y, rand, BOMB.throws * k);
        debris.burst(x, y, z, { ...BOMB.pieces, count: Math.round(BOMB.pieces.count * fx.scale) }, k);
        const { from, reach, drag } = BOMB.ring, n = Math.round(BOMB.ring.count * fx.scale * fx.thin), at = rand() * 6.3;
        for (let i = 0; i < n; i++) {
          const a = at + ((i + 0.6 * rand()) / n) * 2 * Math.PI, at0 = r * from, v = (r * (reach[0] + (reach[1] - reach[0]) * rand()) - at0) * drag, px = x + Math.cos(a) * at0, pz = z + Math.sin(a) * at0, floor = Math.max(groundAt(px, pz), WATER_LEVEL);
          spawn(fx, 'dust', px, floor + 0.5, pz, Math.cos(a) * v, 0.3 + 0.5 * rand(), Math.sin(a) * v, floor, rand, BOMB.ring.size * k * fx.thinSize, BOMB.ring.alpha);
        }
      }
    },
    /** True when the unit of `destroyed` event `e` went in the middle of a blast just now: its own fireball would stand in this one. */
    takesIn: (e) => films.ready && blasts.some((b) => b.age <= BOMB.within && Math.hypot(b.x - e.x, b.z - e.z) <= b.r * (fx.scale < 1 ? BOMB.takesInPhone : BOMB.takesIn)),
    /** A `droneHit` event, or a Vulture's `strikeHit`: sparks and a bit of black smoke at the drone, more at the second. */
    hit(e) {
      const kind = e.type === 'strikeHit' ? 'airstrike' : 'bomber', s = stateOf(e.id, kind), y = groundAt(e.x, e.z);
      s.left = Math.min(s.left, e.left ?? s.left); s.seen = true;
      emitBlast(fx, 'sparks', e.x, e.y, e.z, y, rand, s.left > 1 ? 1.5 : 2);
      for (let i = s.left > 1 ? 2 : 4; i > 0; i--) spawn(fx, 'dsmoke', e.x + (rand() - 0.5) * 2, e.y, e.z + (rand() - 0.5) * 2, (rand() - 0.5) * 2, rand(), (rand() - 0.5) * 2, y, rand, 0.9 * fx.thinSize);
    },
    /** Its `droneDown` or `strikeDown`: it bursts into flames and burns while it falls (update). */
    down(e) {
      const kind = e.type === 'strikeDown' ? 'airstrike' : 'bomber', s = stateOf(e.id, kind);
      s.left = 0; s.falls = true; s.seen = true;
      emitBlast(fx, 'air', e.x, e.y, e.z, groundAt(e.x, e.z), rand, FLYERS[kind].down);
    },
    /** One frame: `units` and `list` (drones) and `aircraft` (the Vultures) as the side sees them, `inView(x, y, z)` whether a place is on the screen (off it nothing is made). */
    update(units, list, dt, inView = () => true, aircraft = null) {
      if (!(dt > 0)) return;
      for (let i = blasts.length - 1; i >= 0; i--) {
        const b = blasts[i], c = BOMB.column, k = b.r / 14;
        b.age += dt;
        if (b.column && b.age >= c.at) { b.column = false; playFilm(films.pool, b.x, b.y + c.up * k, b.z, c.size * k, { ...c.film, turn: -b.turn }); }
        if (b.age > BOMB.crowd.within) blasts.splice(i, 1);
      }
      if (units) watch.update(units, on); else watch.reset();
      if (list) for (const d of list) if (d.kind === 'bomber') flies(d, 'bomber', dt, inView);
      if (aircraft) for (const d of aircraft) flies(d, 'airstrike', dt, inView);
      for (const [id, s] of drones) {
        if (s.seen) { s.seen = false; continue; }
        if (s.falls && s.kind === 'airstrike') { drones.delete(id); if (s.lastX === s.lastX) crash?.(s.lastX, s.lastZ); continue; } // never hidden: gone is down
        if (!s.falls && s.left === RULES[FLYERS[s.kind].rule].hits) drones.delete(id); else if ((s.gone += dt) > 20) drones.delete(id); else s.x = NaN; // out of sight: it still smokes when it is seen again
      }
    },
    reset() { watch.reset(); drones.clear(); blasts.length = 0; },
  };
}
