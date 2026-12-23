// Explosions played from a film (issues #355, #359): fire and smoke computed once in Blender (tools/blender/blast_film.py), seen from the game's fixed camera, and
// kept as one sheet of pictures (tools/textures/blast_film.py -> assets/effects/). An explosion is then one flat picture turned to the camera instead of a
// hundred soft discs on top of each other: it looks like fire, and a phone fills a fraction of the pixels. No three.js here, so Node tests can check it;
// blast_film_view.js draws it, blast_sizes.js says how big each one is.
//
// The sheet holds several films (FILMS), one picture per cell, the channels kept apart (the shader colours them):
//   R  the sun on the smoke with the sun behind it,  B  the same with the sun behind the camera (the two sides look at the valley from opposite ends),
//   G  the light of the fire itself (its square root, so the dark reds keep their steps),  A  opacity.  R and B are already times the opacity.
// explosion.json: {width, height: texels of the sheet, films: {name: film}}. A film: {x, y: texels of its first cell, cell: texels across a cell, cols: cells in a row,
// view: metres of the simulation across a whole picture, aim: metres above the ground at its middle, fire: how much of a picture its fire is across at its
// largest, earth: how much its smoke is earth (0..1), grain: how strong the fine noise over it is (1), at: [seconds each picture was taken], box: [[left, top, right, bottom] of the picture its cell holds, 0..1]}:
// every picture is cut to what it holds, so only that part is drawn.
//
// A pool holds every picture on screen, in slots (POOL_MAX; when it is full the least of them makes room, `rank`): a film, or a wave (the light an explosion throws
// on the ground and the dust its pressure drives out, one flat picture on the ground). All of them together are one draw call, far ones first.
//
//   const pool = createFilms();
//   playBlast(pool, sheet, BLAST_SIZES.heavy, x, y, z); // an explosion of that size: its film, its ring of dust; y: the ground
//   playFilm(pool, x, y, z, size, {...});   // size: metres across a whole picture (the fire itself is about half of it)
//   playWave(pool, x, y, z, size, life);    // size: how far across the ring of dust runs out
//   stepFilms(pool, dt);                    // every frame
//   filmCell(film, age, out);               // which two pictures to mix at that age, and the part of the picture they cover

export const FILMS = Object.freeze(['hq', 'fuel', 'cook', 'earth']); // the films a sheet can hold; a slot keeps its number here
export const FILM_KIND = Object.freeze({ film: 0, wave: 1, flash: 2 }); // flash: a white glare turned to the camera (playFlash, #375)
export const POOL_MAX = 96;

/** Seconds of the simulation `film` lasts. */
export const filmSeconds = (film) => film.at[film.at.length - 1];

/** The two pictures to mix at `age` seconds of the simulation: {a, b, mix: how much of the second, box: [l, t, r, b] that holds both}. Past the end the last one. */
export function filmCell(film, age, out = {}) {
  const at = film.at, last = at.length - 1;
  let i = 0;
  if (age >= at[last]) i = last;
  else while (at[i + 1] <= age) i++;
  out.a = i; out.b = Math.min(i + 1, last);
  out.mix = out.b === i || !(age > at[i]) ? 0 : (age - at[i]) / (at[out.b] - at[i]);
  const p = film.box[out.a], q = film.box[out.b], box = out.box ??= [0, 0, 1, 1];
  box[0] = Math.min(p[0], q[0]); box[1] = Math.min(p[1], q[1]); box[2] = Math.max(p[2], q[2]); box[3] = Math.max(p[3], q[3]);
  return out;
}

export function createFilms(max = POOL_MAX) {
  const f = () => new Float32Array(max);
  return { max, next: 0, live: new Uint8Array(max), kind: new Uint8Array(max), film: new Uint8Array(max), rank: new Uint8Array(max), over: new Uint8Array(max), x: f(), y: f(), z: f(), size: f(), grow: f(), rise: f(), turn: f(), flip: f(), age: f(), rate: f(), life: f(), fade: f(), enter: f(), skip: f(), light: f(), tall: f(), calm: new Uint8Array(max), clear: f(), alpha: f(), heat: f() };
}

/** A place for something of `rank`: a free one; else the least that plays makes room, of those the one nearest its end. -1: everything there is bigger. */
function slot(pool, rank) {
  for (let k = 0; k < pool.max; k++) { const i = (pool.next + k) % pool.max; if (!pool.live[i]) { pool.next = (i + 1) % pool.max; return i; } }
  let i = -1, left = 0;
  for (let k = 0; k < pool.max; k++) {
    const j = (pool.next + k) % pool.max, l = pool.life[j] - pool.age[j];
    if (pool.rank[j] <= rank && (i < 0 || pool.rank[j] < pool.rank[i] || (pool.rank[j] === pool.rank[i] && l < left))) { i = j; left = l; }
  }
  if (i >= 0) pool.next = (i + 1) % pool.max;
  return i;
}

export const RANK = Object.freeze({ puff: 0, wave: 1, unit: 4, top: 10 }); // of a fire that goes on, of a ring of dust, of the least that is destroyed (below it: shells), of the HQ's; blast_sizes.js has the others

/**
 * An explosion at (x, z) on the ground at height `y`, `size` metres across a whole picture. `rate`: how fast the film runs (a big one slower: that is what makes
 * it big), `life` seconds until it is gone, the last `fade` of them fading; `turn` radians, `flip` mirrored; `grow` metres a second it goes on growing and `rise`
 * metres a second it climbs; `heat` how bright the fire is; `over`: drawn over the others, wherever it stands. `skip`: it starts that many seconds into the film,
 * coming in over `enter` seconds; `light` how much sun its smoke shows (0: black soot); `tall`: that much higher than wide; `calm`: part of a fire that goes on
 * (burnFilm), for which the page need not draw every frame; `clear`: how much of what is behind it shows through, as with a flame, 0..1. `film` one of FILMS; `rank`: what gives way when the pool is full; `late`: seconds until it starts.
 * Returns its slot, or -1 when the pool is full of bigger ones.
 */
export function playFilm(pool, x, y, z, size, { rate = 1, life = 2.4 / rate, fade = life * 0.45, turn = 0, flip = false, grow = 0, rise = 0, alpha = 1, heat = 1, over = false, skip = 0, enter = 0, light = 1, tall = 1, calm = false, clear = 0, film = 'hq', rank = calm ? RANK.puff : RANK.top, late = 0, kind = FILM_KIND.film } = {}) {
  const i = slot(pool, rank);
  if (i < 0) return i;
  pool.live[i] = 1; pool.kind[i] = kind; pool.film[i] = Math.max(0, FILMS.indexOf(film)); pool.rank[i] = rank; pool.over[i] = over ? 1 : 0;
  pool.x[i] = x; pool.y[i] = y; pool.z[i] = z; pool.size[i] = size; pool.grow[i] = grow; pool.rise[i] = rise; pool.turn[i] = turn; pool.flip[i] = flip ? -1 : 1;
  pool.skip[i] = skip; pool.enter[i] = enter; pool.light[i] = light; pool.tall[i] = tall; pool.calm[i] = calm ? 1 : 0; pool.clear[i] = clear;
  pool.age[i] = 0 - late; pool.rate[i] = rate; pool.life[i] = life; pool.fade[i] = fade; pool.alpha[i] = alpha; pool.heat[i] = heat;
  return i;
}

/** The light and the ring of dust an explosion throws over the ground: the ring has run out to `size` metres across after `life` seconds. */
export const playWave = (pool, x, y, z, size, life, { alpha = 1, late = 0 } = {}) => playFilm(pool, x, y, z, size, { life, alpha, late, rank: RANK.wave, kind: FILM_KIND.wave });

const TURN = 0.3, WAVE_LIFE = 0.075; // radians an explosion is turned at most; seconds its ring of dust takes for each metre of fire
/**
 * An explosion of `size` (blast_sizes.js) at (x, z), its foot at height `y`, from the films of `sheet` (explosion.json): each turned, mirrored and run a little differently,
 * and next to another one the film that one does not show, or the same the other way round, a moment later. `scale` times as large. `part`: the slot of another
 * film of the same explosion (the fire of a shell in the earth it throws up): that one is no neighbour, the two start together. Returns its slot, or -1 when the
 * pool is full of bigger ones.
 */
export function playBlast(pool, sheet, size, x, y, z, { scale = 1, part = -1, rand = Math.random } = {}) {
  const fire = size.fire * scale;
  let film = null, flip = false, least = Infinity, late = 0;
  for (const name of [...size.films, ...size.beside]) {
    if (!sheet.films[name]) continue;
    for (const f of rand() < 0.5 ? [1, -1] : [-1, 1]) {
      let same = 0.5 * rand() + (size.films.includes(name) ? 0 : 0.6); // one of `beside`: not before the first film, but before that one mirrored
      for (let i = 0; i < pool.max; i++) {
        if (!pool.live[i] || i === part || pool.calm[i] || pool.kind[i] !== FILM_KIND.film || (pool.rank[i] < RANK.unit && size.rank >= RANK.unit) || Math.hypot(pool.x[i] - x, pool.z[i] - z) > 2.5 * fire + 0.5 * pool.size[i]) continue; // far off, or the shell that destroyed it
        if (FILMS[pool.film[i]] === name) same += pool.flip[i] === f ? 10 : 1;
        if (pool.age[i] < 0.1) late = 0.05 + 0.08 * rand();
      }
      if (same < least) { least = same; film = name; flip = f < 0; }
    }
  }
  film ??= 'hq';
  if (part >= 0) late = 0 - pool.age[part];
  const f = sheet.films[film], across = fire / f.fire, rate = size.rate * (0.92 + 0.16 * rand());
  const i = playFilm(pool, x, y, z, across, { film, flip, rate, life: size.seconds, fade: size.thin, turn: (rand() * 2 - 1) * TURN * (f.earth ? 0.3 : 1), alpha: size.smoke, rise: 0.05 * size.fire, rank: size.rank, late });
  if (i >= 0 && size.wave) playWave(pool, x, y, z, size.wave * scale, WAVE_LIFE * size.fire, { alpha: 0.9, late });
  return i;
}

/** The white glare of a very big explosion (#375), `size` metres across, gone in `life` seconds: one flat picture, so no preset thins it or caps it as it does a soft disc. */
export const playFlash = (pool, x, y, z, size, life, { alpha = 1 } = {}) => playFilm(pool, x, y, z, size, { life, alpha, over: true, kind: FILM_KIND.flash });

/**
 * True when an explosion younger than `seconds` burns within `reach` metres of (x, z) that is as large as one of `fire` metres of fire, or larger: a shell that
 * strikes the same spot again needs no fire of its own. A smaller one never stands in for it, nor does the earth that a plain shell throws up: that is no fire.
 */
export function justBlown(pool, sheet, x, z, reach, seconds, fire) {
  for (let i = 0; i < pool.max; i++) {
    if (!pool.live[i] || pool.calm[i] || pool.kind[i] !== FILM_KIND.film || pool.age[i] >= seconds || Math.hypot(pool.x[i] - x, pool.z[i] - z) > reach) continue;
    const film = sheet.films[FILMS[pool.film[i]]];
    if (!film.earth && pool.size[i] * film.fire >= 0.99 * fire) return true; // 0.99: the pool keeps its sizes in 32 bits
  }
  return false;
}

/**
 * What burns, for a fire of size 1 (a unit's): tongues of flame, an explosion's first moments drawn upright and tall, and over them its last ones as black smoke that
 * climbs away. `every`: seconds from one to the next; `size` metres across; `turn` radians either way; `up` metres above the fire, `foot` metres beside it at most.
 * BURN is for the ruin of an HQ; SPOT for the place where a unit or another building stood: smaller tongues that let the ground through, and softer smoke, both
 * higher up, so that the ground and the pieces that lie there do not cut them.
 */
export const BURN = Object.freeze({
  flame: Object.freeze({ every: 0.26, size: 3.1, turn: 0.3, up: 0, foot: 0.8, film: Object.freeze({ rate: 0.8, life: 1, fade: 0.6, enter: 0.16, skip: 0.12, rise: 4.2, tall: 1.7, light: 0.12, heat: 1.15, calm: true }) }),
  smoke: Object.freeze({ every: 1.24, size: 4.6, turn: 3, up: 3, foot: 0.5, film: Object.freeze({ rate: 0.32, life: 3, fade: 2.3, enter: 0.6, skip: 1.35, rise: 3.8, grow: 1.5, light: 0.3, heat: 0, alpha: 0.8, calm: true }) }),
});
export const SPOT = Object.freeze({
  flame: Object.freeze({ every: 0.15, size: 2.7, turn: 0.35, up: 1.1, foot: 0.7, film: Object.freeze({ film: 'fuel', clear: 0.65, rate: 0.8, life: 0.85, fade: 0.55, enter: 0.2, skip: 0.1, rise: 5, tall: 2, light: 0.12, heat: 1.1, alpha: 0.85, calm: true }) }),
  smoke: Object.freeze({ every: 0.62, size: 3.4, turn: 3, up: 3.9, foot: 0.4, film: Object.freeze({ film: 'fuel', rate: 0.35, life: 2.8, fade: 2.2, enter: 0.5, skip: 1.4, rise: 4.2, grow: 1.7, light: 0.3, heat: 0, alpha: 0.82, calm: true }) }),
});

/** One puff of a fire at (x, y, z): `what` one of BURN or SPOT, for a fire of `size` that burns with `strength` 0..1. */
export function burnFilm(pool, what, x, y, z, size, strength, rand) {
  const across = what.size * size * (0.65 + 0.35 * strength) * (0.75 + 0.5 * rand()), a = rand() * Math.PI * 2, r = what.foot * size * rand(), f = what.film;
  return playFilm(pool, x + Math.cos(a) * r, y + (what.up - 0.6) * size, z + Math.sin(a) * r, across, { ...f, turn: (rand() * 2 - 1) * what.turn, flip: rand() < 0.5, rise: f.rise * Math.sqrt(size), alpha: (f.alpha ?? 1) * (0.5 + 0.5 * strength) });
}

/** Every picture within `reach` metres of (x, z) fades within `seconds`: a bigger explosion takes them in. */
export function hushFilms(pool, seconds, x, z, reach) {
  for (let i = 0; i < pool.max; i++) if (pool.live[i] && pool.life[i] - pool.age[i] > seconds && Math.hypot(pool.x[i] - x, pool.z[i] - z) <= reach) { pool.life[i] = pool.age[i] + seconds; pool.fade[i] = seconds; }
}

/** Moves every picture on by `dt` seconds. */
export function stepFilms(pool, dt) {
  if (!(dt > 0)) return;
  for (let i = 0; i < pool.max; i++) if (pool.live[i] && (pool.age[i] += dt) >= pool.life[i]) pool.live[i] = 0;
}

/** True while a picture is on screen; with `busy` only one of an explosion (the page draws every frame for it, not only ANIM_FPS of them), not of a fire that goes on. */
export function filmsActive(pool, busy = false) {
  for (let i = 0; i < pool.max; i++) if (pool.live[i] && !(busy && pool.calm[i])) return true;
  return false;
}
export function clearFilms(pool) { pool.live.fill(0); pool.next = 0; }

/** How much of picture `i` shows now, 0..1: a film comes in over `enter` seconds and fades over the last `fade` of its life, a wave and a flash thin as they run out. */
export function filmAlpha(pool, i) {
  const left = Math.max(0, pool.life[i] - pool.age[i]);
  if (pool.kind[i] !== FILM_KIND.film) return pool.alpha[i] * (left / pool.life[i]);
  return pool.alpha[i] * (pool.fade[i] > 0 ? Math.min(1, left / pool.fade[i]) : 1) * (pool.enter[i] > 0 ? Math.min(1, pool.age[i] / pool.enter[i]) : 1);
}

/** Metres across picture `i` is now. A wave runs out fast and slows down. */
export function filmSize(pool, i) {
  if (pool.kind[i] !== FILM_KIND.wave) return pool.size[i] + pool.grow[i] * pool.age[i];
  const k = 1 - pool.age[i] / pool.life[i];
  return pool.size[i] * (1 - 0.9 * k * k * k);
}
