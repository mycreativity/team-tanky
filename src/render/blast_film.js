// Explosions played from a film (issue #355): fire and smoke computed once in Blender (tools/blender/blast_film.py), seen from the game's fixed camera, and
// kept as one sheet of pictures. An explosion is then one flat picture turned to the camera instead of a hundred soft discs on top of each other: it looks
// like fire and costs a phone a fraction of the fill. No three.js here, so Node tests can check it; blast_film_view.js draws it.
//
// The sheet: FILM.cols x FILM.rows cells, one picture each, the channels kept apart (the shader colours them):
//   R  the sun on the smoke with the sun behind it,  B  the same with the sun behind the camera (the two sides look at the valley from opposite ends),
//   G  the light of the fire itself (its square root, so the dark reds keep their steps),  A  opacity.  R and B are already times the opacity.
//
// A pool holds every picture on screen, in slots (POOL_MAX, the oldest is reused): a film, a glow (the light an explosion throws on the ground) or a ring (the
// dust its pressure wave drives out). All of them together are one draw call, far ones first.
//
//   const pool = createFilms();
//   playFilm(pool, x, y, z, size, {...});   // y: the ground; size: metres across the whole picture (the fire itself is about half of it)
//   stepFilms(pool, dt);                    // every frame
//   filmCell(age, out);                     // which two pictures to mix at that age

/** The sheet, and when (seconds of the simulation) each picture was taken: close together while the fire bursts out, further apart once the smoke only rolls. */
export const FILM = Object.freeze({
  cols: 8, rows: 4, cell: 256,
  view: 11, // metres of the simulation across one cell
  aim: 3, // metres above the ground that the cell's middle shows
  at: Object.freeze(Array.from({ length: 28 }, (_, i) => i / 10)), // SPIKE: the second film
});
export const FILM_SECONDS = FILM.at[FILM.at.length - 1];

export const FILM_KIND = Object.freeze({ film: 0, glow: 1, ring: 2 });
export const POOL_MAX = 48;

/** The two cells to mix at `age` seconds of the simulation, and how much of the second: {a, b, mix} (past the end the last one). */
export function filmCell(age, out = {}) {
  const at = FILM.at, n = at.length;
  if (!(age > 0)) { out.a = out.b = 0; out.mix = 0; return out; }
  if (age >= FILM_SECONDS) { out.a = out.b = n - 1; out.mix = 0; return out; }
  let i = 0;
  while (at[i + 1] <= age) i++;
  out.a = i; out.b = i + 1; out.mix = (age - at[i]) / (at[i + 1] - at[i]);
  return out;
}

export function createFilms(max = POOL_MAX) {
  const f = () => new Float32Array(max);
  return { max, next: 0, live: new Uint8Array(max), kind: new Uint8Array(max), x: f(), y: f(), z: f(), size: f(), grow: f(), rise: f(), turn: f(), flip: f(), age: f(), wait: f(), rate: f(), life: f(), fade: f(), alpha: f(), heat: f() };
}

function slot(pool) {
  for (let k = 0; k < pool.max; k++) { const i = (pool.next + k) % pool.max; if (!pool.live[i]) { pool.next = (i + 1) % pool.max; return i; } }
  const i = pool.next; pool.next = (i + 1) % pool.max; // full: the oldest goes
  return i;
}

/**
 * An explosion at (x, z) on the ground at height `y`, `size` metres across the whole picture. `wait` seconds until it starts, `rate` how fast the film runs (a big
 * one slower: that is what makes it big), `life` seconds until it is gone, the last `fade` of them fading; `turn` radians, `flip` mirrored; `grow` metres a second it
 * goes on growing and `rise` metres a second it climbs once the film's own fire is over; `heat` how bright the fire is.
 */
export function playFilm(pool, x, y, z, size, { wait = 0, rate = 1, life = FILM_SECONDS / rate, fade = life * 0.45, turn = 0, flip = false, grow = 0, rise = 0, alpha = 1, heat = 1, kind = FILM_KIND.film } = {}) {
  const i = slot(pool);
  pool.live[i] = 1; pool.kind[i] = kind;
  pool.x[i] = x; pool.y[i] = y; pool.z[i] = z; pool.size[i] = size; pool.grow[i] = grow; pool.rise[i] = rise; pool.turn[i] = turn; pool.flip[i] = flip ? -1 : 1;
  pool.age[i] = 0; pool.wait[i] = wait; pool.rate[i] = rate; pool.life[i] = life; pool.fade[i] = fade; pool.alpha[i] = alpha; pool.heat[i] = heat;
  return i;
}
/** The light an explosion throws on the ground round it: `size` metres across, at its brightest at once, gone after `life` seconds. */
export const playGlow = (pool, x, y, z, size, life, { wait = 0, alpha = 0.6 } = {}) => playFilm(pool, x, y, z, size, { wait, life, fade: life, alpha, kind: FILM_KIND.glow });
/** The dust of a pressure wave, flat over the ground: a ring that has run out to `size` metres across after `life` seconds. */
export const playRing = (pool, x, y, z, size, life, { wait = 0, alpha = 0.5 } = {}) => playFilm(pool, x, y, z, size, { wait, life, fade: life, alpha, kind: FILM_KIND.ring });

/** Moves every picture on by `dt` seconds. */
export function stepFilms(pool, dt) {
  if (!(dt > 0)) return;
  for (let i = 0; i < pool.max; i++) {
    if (!pool.live[i]) continue;
    let d = dt;
    if (pool.wait[i] > 0) { pool.wait[i] -= dt; if (pool.wait[i] > 0) continue; d = -pool.wait[i]; pool.wait[i] = 0; }
    pool.age[i] += d;
    if (pool.age[i] >= pool.life[i]) pool.live[i] = 0;
  }
}

/** True while a picture is on screen or about to come (the page keeps drawing every frame). */
export function filmsActive(pool) {
  for (let i = 0; i < pool.max; i++) if (pool.live[i]) return true;
  return false;
}
export function clearFilms(pool) { pool.live.fill(0); pool.next = 0; }

/** How much of picture `i` shows now, 0..1: it fades over the last `fade` seconds of its life. */
export function filmAlpha(pool, i) {
  const left = pool.life[i] - pool.age[i], f = pool.fade[i];
  if (pool.kind[i] === FILM_KIND.film) return pool.alpha[i] * (f > 0 ? Math.min(1, left / f) : 1);
  const k = Math.max(0, left / pool.life[i]);
  return pool.alpha[i] * (pool.kind[i] === FILM_KIND.glow ? k * k : k); // a glow drops fast, a ring thins as it runs out
}
/** Metres across picture `i` is now. A ring runs out fast and slows down. */
export function filmSize(pool, i) {
  if (pool.kind[i] === FILM_KIND.ring) { const k = 1 - pool.age[i] / pool.life[i]; return pool.size[i] * (1 - k * k * k * 0.92); }
  return pool.size[i] + pool.grow[i] * pool.age[i];
}
