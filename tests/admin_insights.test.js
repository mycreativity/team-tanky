import { test } from 'node:test';
import assert from 'node:assert/strict';
import { insights } from '../src/admin/insights.js';

const NOW = Date.parse('2026-12-07T12:00:00Z');
const side = (player, extra = {}) => ({ player, hq: 10, bought: { light: 2 }, lost: { light: 1 }, salvaged: 10, spent: 100, ...extra });
const game = (o = {}) => ({ ended: '2026-12-07T10:00:00Z', level: 'a', mode: 'computer', duration: 60, winner: 0, reason: 'base', sides: [side('human'), side('bot')], ...o });

test('empty input gives zeros and 14 empty days', () => {
  for (const x of [[], null, undefined]) {
    const r = insights(x, { now: NOW });
    assert.equal(r.total, 0); assert.equal(r.duration.avg, 0); assert.equal(r.duration.median, 0);
    assert.equal(r.perDay.length, 14); assert.equal(r.perDay.at(-1).day, '2026-12-07');
  }
});

test('wins, draws, durations, reasons, units, economy', () => {
  const r = insights([
    game(), game({ winner: 1, duration: 120, level: 'b' }),
    game({ winner: null, reason: 'abandoned', mode: 'online', duration: 30, sides: [side('human', { bought: { light: 1, tank9: 3 } }), side('human')] }),
  ], { now: NOW });
  assert.equal(r.total, 3);
  assert.deepEqual({ ...r.byMode }, { computer: 2, online: 1 });
  assert.deepEqual(r.wins, { sides: [1, 1], decided: 2 });
  assert.deepEqual({ ...r.winsByLevel }, { a: { sides: [1, 0], decided: 1 }, b: { sides: [0, 1], decided: 1 } });
  assert.equal(r.draws, 1);
  assert.deepEqual([r.duration.avg, r.duration.median], [70, 60]);
  assert.deepEqual({ ...r.reasons }, { base: 2, abandoned: 1 });
  assert.deepEqual({ ...r.bought }, { Jackal: 11, tank9: 3 }); // unknown kinds keep their key
  assert.equal(r.lost.Jackal, 6);
  assert.deepEqual(r.perSide[0], { spent: 100000, buildSpent: 0 }, 'issue #32: a record without moneyScale is on the old scale: x1000 (#295: no salvage or repair bars)');
  const scaled = insights([game({ moneyScale: 1000, sides: [side('bot', { salvaged: 10000, spent: 100000 }), side('human')] })], { now: NOW });
  assert.deepEqual(scaled.perSide[0], { spent: 100000, buildSpent: 0 }, 'a record on the new scale is not scaled again');
  assert.deepEqual(r.humanVsBot, { matches: 2, humanWins: 1, botWins: 1, draws: 0 });
  assert.equal(r.perDay.at(-1).count, 3);
});

test('filters, bad records, day window', () => {
  const gs = [game(), game({ level: 'b', mode: 'online' }), null, 5, { winner: 7 }, game({ ended: '2026-11-01T00:00:00Z' })];
  assert.equal(insights(gs, { mode: 'online', now: NOW }).total, 1);
  assert.equal(insights(gs, { level: 'a', now: NOW }).total, 2);
  const r = insights(gs, { now: NOW });
  assert.equal(r.perDay.reduce((n, d) => n + d.count, 0), 2); // old and undated games are outside the window
  assert.equal(r.wins.decided, 3);
});

test('log strings that are Object.prototype names count as plain keys', () => {
  const r = insights([{ mode: 'computer', level: 'constructor', reason: 'toString', winner: 0, sides: [{ bought: 'abc' }, { bought: { __proto__x: 1 } }] }]);
  assert.equal(r.winsByLevel.constructor.decided, 1);
  assert.equal(r.reasons.toString, 1);
});

test('buildings: built per kind and lost, tolerant of records without them', () => {
  const r = insights([game(), game({ sides: [side('human', { built: { extWheeled: 1, turret: 2 }, structuresLost: 1 }), side('bot', { built: { turret: 1 } })] })], { now: NOW });
  assert.deepEqual({ ...r.built }, { extWheeled: 1, turret: 3 });
  assert.equal(r.buildingsLost, 1);
  assert.deepEqual({ ...insights([game()], { now: NOW }).built }, {});
});

test('#295: the first HQ extension, median match seconds per player kind', () => {
  const r = insights([
    game({ sides: [side('human', { extensionAt: 40 }), side('bot', { extensionAt: 30 })] }),
    game({ sides: [side('human', { extensionAt: 60 }), side('bot')] }),
  ], { now: NOW });
  assert.deepEqual(r.extension, { human: { at: 50, n: 2 }, bot: { at: 30, n: 1 } });
  assert.equal('salvaged' in r.perSide[0], false);
});
