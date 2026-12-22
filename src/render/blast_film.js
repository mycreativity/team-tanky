// Explosions played from a film (issue #355): fire and smoke computed once in Blender (tools/blender/blast_film.py), seen from the game's fixed camera, and
// kept as one sheet of pictures (tools/textures/blast_film.py -> assets/effects/). An explosion is then one flat picture turned to the camera instead of a
// hundred soft discs on top of each other: it looks like fire, and a phone fills a fraction of the pixels. No three.js here, so Node tests can check it;
// blast_film_view.js draws it.
//
// The sheet: cols x rows cells, one picture each, the channels kept apart (the shader colours them):
//   R  the sun on the smoke with the sun behind it,  B  the same with the sun behind the camera (the two sides look at the valley from opposite ends),
//   G  the light of the fire itself (its square root, so the dark reds keep their steps),  A  opacity.  R and B are already times the opacity.
// explosion.json: {cols, rows, view: metres of the simulation across a whole picture, aim: metres above the ground at its middle, at: [seconds each picture was
// taken], box: [[left, top, right, bottom] of the picture its cell holds, 0..1]}: every picture is cut to what it holds, so only that part is drawn.
//
// A pool holds every picture on screen, in slots (POOL_MAX, the oldest is reused): a film, or a wave (the light an explosion throws on the ground and the dust
// its pressure drives out, one flat picture on the ground). All of them together are one draw call, far ones first.
//
//   const pool = createFilms();
//   playFilm(pool, x, y, z, size, {...});   // y: the ground; size: metres across a whole picture (the fire itself is about half of it)
//   playWave(pool, x, y, z, size, life);    // size: how far across the ring of dust runs out
//   stepFilms(pool, dt);                    // every frame
//   filmCell(sheet, age, out);              // which two pictures to mix at that age, and the part of the picture they cover

export const FILM_KIND = Object.freeze({ film: 0, wave: 1 });
export const POOL_MAX = 48;

/** Seconds of the simulation the film of `sheet` lasts. */
export const filmSeconds = (sheet) => sheet.at[sheet.at.length - 1];

/** The two pictures to mix at `age` seconds of the simulation: {a, b, mix: how much of the second, box: [l, t, r, b] that holds both}. Past the end the last one. */
export function filmCell(sheet, age, out = {}) {
  const at = sheet.at, last = at.length - 1;
  let i = 0;
  if (age >= at[last]) i = last;
  else while (at[i + 1] <= age) i++;
  out.a = i; out.b = Math.min(i + 1, last);
  out.mix = out.b === i || !(age > at[i]) ? 0 : (age - at[i]) / (at[out.b] - at[i]);
  const p = sheet.box[out.a], q = sheet.box[out.b], box = out.box ??= [0, 0, 1, 1];
  box[0] = Math.min(p[0], q[0]); box[1] = Math.min(p[1], q[1]); box[2] = Math.max(p[2], q[2]); box[3] = Math.max(p[3], q[3]);
  return out;
}

export function createFilms(max = POOL_MAX) {
  const f = () => new Float32Array(max);
  return { max, next: 0, live: new Uint8Array(max), kind: new Uint8Array(max), over: new Uint8Array(max), x: f(), y: f(), z: f(), size: f(), grow: f(), rise: f(), turn: f(), flip: f(), age: f(), rate: f(), life: f(), fade: f(), alpha: f(), heat: f() };
}

function slot(pool) {
  for (let k = 0; k < pool.max; k++) { const i = (pool.next + k) % pool.max; if (!pool.live[i]) { pool.next = (i + 1) % pool.max; return i; } }
  const i = pool.next; // full: the oldest goes
  pool.next = (i + 1) % pool.max;
  return i;
}

/**
 * An explosion at (x, z) on the ground at height `y`, `size` metres across a whole picture. `rate`: how fast the film runs (a big one slower: that is what makes
 * it big), `life` seconds until it is gone, the last `fade` of them fading; `turn` radians, `flip` mirrored; `grow` metres a second it goes on growing and `rise`
 * metres a second it climbs; `heat` how bright the fire is; `over`: drawn over the others, wherever it stands. Returns its slot.
 */
export function playFilm(pool, x, y, z, size, { rate = 1, life = 2.4 / rate, fade = life * 0.45, turn = 0, flip = false, grow = 0, rise = 0, alpha = 1, heat = 1, over = false, kind = FILM_KIND.film } = {}) {
  const i = slot(pool);
  pool.live[i] = 1; pool.kind[i] = kind; pool.over[i] = over ? 1 : 0;
  pool.x[i] = x; pool.y[i] = y; pool.z[i] = z; pool.size[i] = size; pool.grow[i] = grow; pool.rise[i] = rise; pool.turn[i] = turn; pool.flip[i] = flip ? -1 : 1;
  pool.age[i] = 0; pool.rate[i] = rate; pool.life[i] = life; pool.fade[i] = fade; pool.alpha[i] = alpha; pool.heat[i] = heat;
  return i;
}

/** The light and the ring of dust an explosion throws over the ground: the ring has run out to `size` metres across after `life` seconds. */
export const playWave = (pool, x, y, z, size, life, { alpha = 1 } = {}) => playFilm(pool, x, y, z, size, { life, alpha, kind: FILM_KIND.wave });

/** Every film on screen fades within `seconds`: a bigger one takes them in. */
export function hushFilms(pool, seconds) {
  for (let i = 0; i < pool.max; i++) if (pool.live[i] && pool.life[i] - pool.age[i] > seconds) { pool.life[i] = pool.age[i] + seconds; pool.fade[i] = seconds; }
}

/** Moves every picture on by `dt` seconds. */
export function stepFilms(pool, dt) {
  if (!(dt > 0)) return;
  for (let i = 0; i < pool.max; i++) if (pool.live[i] && (pool.age[i] += dt) >= pool.life[i]) pool.live[i] = 0;
}

/** True while a picture is on screen (the page keeps drawing every frame, not only ANIM_FPS of them). */
export function filmsActive(pool) {
  for (let i = 0; i < pool.max; i++) if (pool.live[i]) return true;
  return false;
}
export function clearFilms(pool) { pool.live.fill(0); pool.next = 0; }

/** How much of picture `i` shows now, 0..1: a film fades over the last `fade` seconds of its life, a wave thins as it runs out. */
export function filmAlpha(pool, i) {
  const left = Math.max(0, pool.life[i] - pool.age[i]);
  if (pool.kind[i] === FILM_KIND.wave) return pool.alpha[i] * (left / pool.life[i]);
  return pool.alpha[i] * (pool.fade[i] > 0 ? Math.min(1, left / pool.fade[i]) : 1);
}

/** Metres across picture `i` is now. A wave runs out fast and slows down. */
export function filmSize(pool, i) {
  if (pool.kind[i] !== FILM_KIND.wave) return pool.size[i] + pool.grow[i] * pool.age[i];
  const k = 1 - pool.age[i] / pool.life[i];
  return pool.size[i] * (1 - 0.9 * k * k * k);
}
