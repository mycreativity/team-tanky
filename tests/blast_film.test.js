// Explosions from a film (#355): the sheet that ships, which pictures are mixed when, and the pool that plays them (src/render/blast_film.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BURN, FILM_KIND, POOL_MAX, burnFilm, clearFilms, createFilms, filmAlpha, filmCell, filmSeconds, filmSize, filmsActive, hushFilms, playFilm, playWave, stepFilms } from '../src/render/blast_film.js';
import { parseTktx } from '../src/render/astc_container.js';

const DIR = new URL('../assets/effects/', import.meta.url);
const SHEET = JSON.parse(readFileSync(new URL('explosion.json', DIR)));

test('the sheet: a picture per cell, in order of time, each cut to what it holds; the two files show the same sheet and stay small', () => {
  const n = SHEET.cols * SHEET.rows;
  assert.equal(SHEET.at.length, n);
  assert.equal(SHEET.box.length, n);
  assert.ok(SHEET.at.every((t, i) => t >= 0 && (i === 0 || t > SHEET.at[i - 1])));
  assert.ok(filmSeconds(SHEET) > 2);
  for (const [l, t, r, b] of SHEET.box) assert.ok(l > -0.02 && t > -0.02 && r < 1.02 && b < 1.02 && r - l > 0.05 && b - t > 0.05); // a hair of margin round what it holds
  const share = SHEET.box.reduce((a, [l, t, r, b]) => a + (r - l) * (b - t), 0) / n;
  assert.ok(share < 0.6, `a phone fills ${share.toFixed(2)} of the pictures: nothing empty`);
  const astc = readFileSync(new URL('explosion.tktx', DIR)), png = readFileSync(new URL('explosion.png', DIR)), k = parseTktx(new Uint8Array(astc));
  assert.deepEqual([k.width / k.height, png.readUInt32BE(16) / png.readUInt32BE(20)], [SHEET.cols / SHEET.rows, SHEET.cols / SHEET.rows], 'square cells');
  assert.equal(k.srgb, false, 'the channels are numbers, not colours');
  assert.ok(k.mipmaps.length > 4, 'mips: a small explosion far away does not shimmer');
  assert.ok(astc.length < 2e6 && png.length < 3e6, 'rule 12: the download, and on a phone also the memory');
});

test('filmCell: the two pictures round an age, how much of the second, and the part that holds both; past the end the last picture stays', () => {
  const sheet = { at: [0, 0.1, 0.3], box: [[0.4, 0.4, 0.6, 0.6], [0.3, 0.2, 0.6, 0.7], [0.1, 0.3, 0.9, 0.6]] }, out = {};
  assert.deepEqual(filmCell(sheet, 0, out), { a: 0, b: 1, mix: 0, box: [0.3, 0.2, 0.6, 0.7] });
  const mid = filmCell(sheet, 0.2, out);
  assert.equal(mid, out, 'nothing allocated');
  assert.deepEqual([mid.a, mid.b, Math.round(mid.mix * 100) / 100, mid.box], [1, 2, 0.5, [0.1, 0.2, 0.9, 0.7]]);
  assert.deepEqual(filmCell(sheet, 9, {}), { a: 2, b: 2, mix: 0, box: [0.1, 0.3, 0.9, 0.6] });
  for (let t = 0; t < filmSeconds(SHEET) + 1; t += 1 / 60) { const c = filmCell(SHEET, t, out); assert.ok(c.mix >= 0 && c.mix <= 1 && c.b - c.a <= 1 && SHEET.at[c.a] <= t); }
});

test('the pool: films and waves play and end by themselves; a bigger one takes the others in; full, the oldest goes', () => {
  const pool = createFilms();
  assert.equal(filmsActive(pool), false);
  const i = playFilm(pool, 1, 2, 3, 12, { rate: 1, life: 2, fade: 1, grow: 0.5, flip: true });
  assert.deepEqual([pool.x[i], pool.y[i], pool.z[i], pool.kind[i], pool.flip[i]], [1, 2, 3, FILM_KIND.film, -1]);
  assert.equal(filmsActive(pool), true);
  stepFilms(pool, 1);
  assert.deepEqual([filmAlpha(pool, i), filmSize(pool, i)], [1, 12.5]);
  stepFilms(pool, 0.5);
  assert.equal(filmAlpha(pool, i), 0.5, 'half way through its fade');
  const wave = playWave(pool, 0, 0, 0, 60, 1.5);
  assert.equal(pool.kind[wave], FILM_KIND.wave);
  assert.ok(filmSize(pool, wave) < 10);
  stepFilms(pool, 0.75);
  assert.equal(pool.live[i], 0, 'gone by itself');
  assert.ok(filmSize(pool, wave) > 50 && filmAlpha(pool, wave) === 0.5, 'a wave runs out fast and thins');
  const old = playFilm(pool, 0, 0, 0, 10, { life: 4, fade: 1 }), short = playFilm(pool, 0, 0, 0, 10, { life: 0.1, fade: 0.1 });
  const there = playFilm(pool, 0, 0, 130, 50, { life: 4, fade: 1 }); // the other HQ's, when both fall in the same moment
  hushFilms(pool, 0.25, 3, 0, 40);
  assert.equal(pool.life[there], 4, 'a fire elsewhere burns on');
  pool.live[there] = 0;
  assert.ok(Math.abs(pool.life[old] - 0.25) < 1e-6 && Math.abs(pool.life[short] - 0.1) < 1e-6);
  playFilm(pool, 0, 0, 0, 50, { life: 5 }); // the big one, after the hush
  stepFilms(pool, 0.3);
  assert.equal(pool.live.reduce((a, b) => a + b, 0), 1, 'only the big one is left');
  clearFilms(pool);
  assert.equal(filmsActive(pool), false);
  for (let k = 0; k < POOL_MAX + 3; k++) playFilm(pool, k, 0, 0, 10);
  assert.equal(pool.live.reduce((a, b) => a + b, 0), POOL_MAX);
  assert.deepEqual([...pool.x].sort((a, b) => a - b).slice(0, 2), [3, 4], 'the three oldest made room');
});

test('a film can start part way and come in softly', () => {
  const pool = createFilms(), i = playFilm(pool, 0, 0, 0, 8, { life: 2, fade: 1, enter: 0.5, skip: 0.4 });
  assert.equal(filmAlpha(pool, i), 0);
  stepFilms(pool, 0.25);
  assert.equal(filmAlpha(pool, i), 0.5);
  stepFilms(pool, 0.5);
  assert.equal(filmAlpha(pool, i), 1);
  assert.ok(Math.abs(pool.skip[i] - 0.4) < 1e-6);
});

test('a ruin that burns: tongues of flame and black smoke that go on, in few pictures, and the page need not draw every frame for them', () => {
  const pool = createFilms(), rand = (() => { let s = 5; return () => (s = (s * 16807) % 2147483647) / 2147483647; })(), owed = [0, 0];
  let most = 0, area = 0, frames = 0;
  for (let t = 0; t < 12; t += 1 / 30) {
    [BURN.flame, BURN.smoke].forEach((what, j) => { for (owed[j] += 1 / 30 / what.every; owed[j] >= 1; owed[j]--) burnFilm(pool, what, 50, 4, 60, 1.9, 1, rand); });
    stepFilms(pool, 1 / 30);
    let n = 0;
    for (let i = 0; i < pool.max; i++) if (pool.live[i]) {
      n++; const cell = filmCell(SHEET, pool.skip[i] + pool.age[i] * pool.rate[i], {}), [l, u, r, b] = cell.box;
      if (t > 4) area += filmSize(pool, i) ** 2 * pool.tall[i] * (r - l) * (b - u);
    }
    most = Math.max(most, n); if (t > 4) frames++;
  }
  assert.ok(most <= 16, `${most} pictures at once`);
  assert.ok(area / frames < 1300, `${Math.round(area / frames)} m2 painted: under half a phone screen of 84 x 39 m`);
  assert.equal(filmsActive(pool), true);
  assert.equal(filmsActive(pool, true), false, 'nothing to draw every frame for');
  for (let i = 0; i < pool.max; i++) if (pool.live[i]) assert.ok(Math.hypot(pool.x[i] - 50, pool.z[i] - 60) < 3 && pool.y[i] > 2, 'on the ruin');
  playFilm(pool, 0, 0, 0, 50, { life: 5 });
  assert.equal(filmsActive(pool, true), true);
});

test('a full pool: a puff of a fire makes room before an explosion does', () => {
  const pool = createFilms(4), big = playFilm(pool, 1, 0, 0, 50, { life: 9 });
  for (let k = 0; k < 3; k++) playFilm(pool, 10 + k, 0, 0, 5, { life: 9, calm: true });
  for (let k = 0; k < 3; k++) playFilm(pool, 20 + k, 0, 0, 5, { life: 9, calm: true });
  assert.ok(pool.live[big] && pool.x[big] === 1);
});
