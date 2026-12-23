// #448: "What stands out": every rule, on both sides of its limit and under its least number.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/admin/stand_out.js';
import { insights } from '../src/admin/insights.js';
import { byPhone, byVersion, firstSeen, summary, waitedFor, waits } from '../src/admin/speed_numbers.js';

const NOW = Date.parse('2026-12-07T12:00:00Z');
const PHONE = { system: 'Android', version: '12', model: 'Testphone', browser: 'app' };
const rec = (o = {}, speed = {}) => ({ time: '2026-12-01T10:00:00Z', v: 'a', level: 'l', device: PHONE, speed: { fps: 55, secs: 100, lowFps: 40, under30: 0, ...speed }, ...o });
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const says = (x) => x.findings.length;

test('speed under 30: more than 1% of the drawn seconds, from 3 records and 60 s', () => {
  const at = (n, under30, secs = 100) => R.floorRule(many(n, () => rec({}, { under30, secs })), 'battles');
  assert.equal(says(at(3, 1)), 0, 'exactly 1% is not over it');
  assert.equal(says(at(3, 2)), 1);
  assert.match(at(3, 2).findings[0].text, /Testphone.*: under 30 fps in 2% of the seconds of battles, 6 of 300 s, 3 records/);
  assert.deepEqual([says(at(2, 50)), at(2, 50).judged], [0, false]);
  assert.equal(at(3, 10, 19).judged, false, '57 s drawn');
  assert.equal(at(3, 10, 20).judged, true);
  assert.equal(R.floorRule(many(5, () => rec({ speed: { fps: 20 } })), 'battles').judged, false, 'records without the seconds are not counted as none under 30');
});

test('the HQ explosion under 30: from 3 explosions', () => {
  const at = (n, fps) => R.floorRule(many(n, () => rec({ boom: { fps } })), 'battles');
  assert.equal(says(at(3, 30)), 0);
  assert.equal(says(at(3, 29.4)), 1);
  assert.equal(says(at(2, 10)), 0);
});

test('slower after a new version: 5 fps, 3 records on each side, the same phone and level, versions by first seen', () => {
  const run = (before, after, nBefore = 3, nAfter = 3, extra = {}) => R.slowerRule([
    ...many(nAfter, () => rec({ v: '0aaa', time: '2026-12-05T10:00:00Z', ...extra }, { fps: after })),
    ...many(nBefore, () => rec({ v: 'zzz', time: '2026-12-01T10:00:00Z' }, { fps: before })),
  ], 'battles');
  assert.equal(says(run(55, 50.1)), 0);
  assert.equal(says(run(55, 50)), 1);
  assert.match(run(55, 50).findings[0].text, /since version 0aaa, a mean of 50 fps in battles on l against 55 before \(3 records against 3\)/);
  assert.equal(says(run(50, 55)), 0, 'faster says nothing');
  assert.equal(run(55, 20, 2, 3).judged, false);
  assert.equal(run(55, 20, 3, 2).judged, false, 'two new records and one from before are no three on each side');
  assert.equal(run(55, 20, 3, 3, { device: { ...PHONE, model: 'Other' } }).judged, false);
  assert.equal(run(55, 20, 3, 3, { level: 'm' }).judged, false);
  const spread = [1, 2, 3, 4, 5, 6].map((i) => rec({ v: `v${i}`, time: `2026-12-0${i}T10:00:00Z` }, { fps: i > 3 ? 40 : 55 }));
  assert.match(R.slowerRule(spread, 'battles').findings[0].text, /since version v4/, 'versions with one record each are taken together');
});

test('the order of the versions is that of all records, not of the filtered ones', () => {
  const all = [rec({ v: 'old', time: '2026-11-01T00:00:00Z' }), rec({ v: 'new', time: '2026-12-02T00:00:00Z' }), rec({ v: 'old', time: '2026-12-03T00:00:00Z' })];
  assert.deepEqual(byVersion(all.slice(1), firstSeen(all)).map((x) => x.v), ['old', 'new']);
});

const side = (player, bought, lost = {}) => ({ player, bought, lost });
const game = (o = {}) => ({ ended: '2026-12-07T10:00:00Z', level: 'l', mode: 'online', duration: 300, winner: 0, reason: 'base', sides: [side('human', {}), side('human', {})], ...o });
const of = (games) => insights(games, { now: NOW });

test('matches left early: 30%, from 10 matches', () => {
  const at = (left, n) => R.quitRule(of(many(n, (i) => game({ reason: i < left ? (i % 2 ? 'left' : 'abandoned') : 'base' }))));
  assert.equal(says(at(2, 10)), 0);
  assert.equal(says(at(3, 10)), 1);
  assert.equal(at(9, 9).judged, false);
});

test('ended on time: 60% of those fought to the end, from 10 of them', () => {
  const at = (time, n, left = 0) => R.timeRule(of([...many(n, (i) => game({ reason: i < time ? 'damage' : 'base' })), ...many(left, () => game({ reason: 'left' }))]));
  assert.equal(says(at(5, 10)), 0);
  assert.equal(says(at(6, 10)), 1);
  assert.equal(says(at(6, 10, 30)), 1, 'matches that were left are not in the share');
  assert.equal(at(9, 9, 30).judged, false);
});

test('one side of a level: 70% of 20 matches with a winner, each level on its own', () => {
  const at = (one, n, level = () => 'l') => R.sideRule(of(many(n, (i) => game({ winner: i < one ? 1 : 0, level: level(i) }))));
  assert.equal(says(at(13, 20)), 0);
  assert.equal(says(at(14, 20)), 1);
  assert.match(at(14, 20).findings[0].text, /On l side 2 wins 70% .*\(14 of 20\)/);
  assert.equal(at(19, 19).judged, false);
  assert.equal(at(20, 20, (i) => `l${i % 2}`).judged, false, 'two levels of 10 are not 20');
});

test('a unit hardly bought: under 10% of 20 sides of people that could; retired kinds and the computer do not count', () => {
  const at = (buyers, sides, extra = {}) => R.rareRule(of(many(sides / 2, (i) => game({ sides: [0, 1].map((s) => side('human', { heavy: i * 2 + s < buyers ? 1 : 0, salvage: 0 }, {})), ...extra }))));
  assert.equal(says(at(2, 20)), 0, 'exactly 10%');
  assert.equal(says(at(1, 20)), 1);
  assert.match(at(1, 20).findings[0].text, /The Bison is hardly bought: by 1 of 20 sides \(5%, 10 matches\)/);
  assert.equal(at(0, 18).judged, false);
  assert.equal(R.rareRule(of(many(30, () => game({ sides: [side('bot', { heavy: 0 }), side('bot', { heavy: 0 })] })))).judged, false);
  assert.equal(R.rareRule(of(many(30, () => game()))).judged, false, 'records that do not list the kind are not sides that did not buy it');
});

test('a unit lost far more often: 20 points over the rest, from 20 bought by 10 sides', () => {
  // whole units: each of `n` matches has one side with `bought` Bisons of which `lost` are lost, and 5 Jackals of which 1 is lost
  const at = (lost, bought = 5, n = 10) => R.lossRule(of(many(n, () => game({ sides: [side('human', { heavy: bought, light: 5 }, { heavy: lost, light: 1 }), side('human', {})] }))));
  const bison = (x) => x.findings.filter((f) => /Bison/.test(f.text)).length;
  assert.equal(bison(at(2)), 1, '40% against 20%: at the limit');
  assert.equal(bison(at(3, 8)), 0, '37.5% against 20%');
  assert.match(at(0).findings[0].text, /The Jackal is lost .* 20% of those bought \(10 of 50, 10 matches\) against 0%/);
  assert.equal(bison(at(5, 5, 9)), 0, '9 sides');
  assert.equal(bison(at(1, 1)), 0, '10 bought');
});

test('at most six, the worst first; a phone under 30 before a unit', () => {
  const games = many(20, () => game({ winner: 1, reason: 'damage', sides: [side('human', { heavy: 2, light: 5, buggy: 0, mortar: 0, lynx: 0, howitzer: 0 }, { heavy: 2, light: 0 }), side('human', { heavy: 2, light: 5, buggy: 0, mortar: 0, lynx: 0, howitzer: 0 }, { heavy: 2, light: 0 })] }));
  const r = R.standOut({ matches: of(games), battles: many(3, () => rec({}, { under30: 30 })), hangar: [] });
  assert.equal(r.lines.length, R.SHOWN);
  assert.match(r.lines[0], /under 30 fps/);
  assert.match(r.lines[1], /side 2 wins/);
  assert.ok(r.judged);
});

test('nothing at all, and nothing that stands out, are not the same', () => {
  const none = R.standOut({ matches: of([]), battles: [], hangar: [] });
  assert.deepEqual([none.lines, none.judged, none.unjudged.length], [[], false, 8]);
  const calm = R.standOut({ matches: of(many(12, () => game())), battles: [], hangar: null });
  assert.deepEqual([calm.lines, calm.judged], [[], true]);
  assert.ok(calm.unjudged.includes('hangar speed (could not be read)'));
  assert.equal(R.standOut({ matches: null, battles: many(3, () => rec()), hangar: [] }).judged, true);
});

test('per phone and per version: seconds weigh the mean; a missing field is never zero', () => {
  const records = [rec({}, { fps: 60, secs: 300, lowFps: 50 }), rec({ v: 'b', time: '2026-12-02T00:00:00Z', boom: { fps: 20 } }, { fps: 30, secs: 100, lowFps: 12, under30: 10 }),
    { time: '2026-12-03T00:00:00Z', device: PHONE, speed: { fps: 40 } }, { device: { system: 'iOS' } }];
  const [p, other] = byPhone(records);
  assert.equal(p.phone, 'Testphone, Android 12, app');
  assert.deepEqual([p.n, p.fps, p.lowFps, p.boom, p.booms], [3, 52.5, 12, 20, 1]);
  assert.deepEqual(p.under30, { n: 10, of: 400, records: 2 });
  assert.deepEqual(p.versions.map((v) => [v.v, v.n, v.fps]), [['a', 1, 60], ['b', 1, 30]]);
  assert.deepEqual([other.fps, other.lowFps, other.under30, other.boom], [null, null, null, null]);
  assert.deepEqual(summary([]), { n: 0, fps: null, fpsN: 0, lowFps: null, under30: null, boom: null, booms: 0 });
  assert.deepEqual(byPhone([]), []);
  const ios = (version) => ({ device: { system: 'iOS', version, browser: 'app' }, speed: { fps: 40 } });
  assert.deepEqual(byPhone([ios('18.7'), ios('18.7+')]).map((x) => [x.phone, x.n]), [['iOS 18.7, app', 2]]);
});

test('what a slow second waited for, by the reading rules of the README; Chrome from 3 frames behind', () => {
  const ios = { system: 'iOS' }, android = { system: 'Android', browser: 'app' };
  assert.equal(waitedFor({ fps: 25, work: 28, behind: 5 }, ios), 'script');
  assert.equal(waitedFor({ fps: 25, work: 27, behind: 2 }, ios), 'chip');
  assert.equal(waitedFor({ fps: 25, work: 5, behind: 2 }, android), 'unclear');
  assert.equal(waitedFor({ fps: 25, work: 5, behind: 3 }, android), 'chip');
  assert.equal(waitedFor({ fps: 25, work: 5, card: 10, behind: 1 }, ios), 'process');
  assert.equal(waitedFor({ fps: 25, work: 5, card: 9, behind: 1 }, ios), 'unclear');
  assert.equal(waitedFor({ fps: 25 }, ios), 'unmeasured');
  assert.deepEqual(waits([{ device: ios, slow: [{ fps: 44, behind: 2 }, { fps: 45, behind: 2 }] }, {}]), { total: 1, script: 0, chip: 1, process: 0, unclear: 0, unmeasured: 0 });
});
