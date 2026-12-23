// #465: what is outside its normal range, what a release did, and the change log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createActs, mark } from '../server/admin_act.js';
import { moved, valuesChanged, verdict } from '../server/admin_changes.js';
import { createNumbers, askOf } from '../server/admin_numbers.js';
import { QUIET_DAYS, RULES, check, createAlerts, judge, normal, openAlerts, rulesOf, setRules } from '../server/alerts.js';
import { linesOf, notesOf } from '../server/release_notes.js';
import { createRulesStore } from '../server/rules_store.js';
import { catalogOf } from '../src/journey/data/progress.js';
import { testDb, testSchema } from './helpers/db.js';

const NOW = Date.UTC(2026, 11, 23, 17), DAY = 86400000, before = (days, hour = 0) => new Date(NOW - days * DAY - hour * 3600000).toISOString();
const NONE = { now: NOW, games: [], battles: [], hangar: [], changes: [], active: [], errors: [], worst: [], wins: [] }, ALL = rulesOf(Object.fromEntries(Object.entries(RULES).map(([id, r]) => [id, { on: true, limit: r.limit }])));
const only = (found, rule) => found.filter((f) => f.rule === rule);
const day = (n) => before(n).slice(0, 10);

test('nothing to judge: no alert; the normal range needs 7 days', () => {
  assert.deepEqual(judge(NONE, ALL), []);
  assert.equal(normal([1, 2, null, 3, 4, 5, 6]), null);
  const n = normal([10, 10, 10, 10, 10, 10, 10]);
  assert.deepEqual([n.low, n.high], [10, 10]);
});

test('players leave early: against the range of the days before, with the day it started and what came before it', () => {
  const games = [];
  for (let d = 20; d >= 0; d--) for (let i = 0; i < 20; i++) games.push({ ended: before(d), mode: 'online', level: 'valley_04', duration: 60, winner: 0, sides: [], battle: `b${d}_${i}`, reason: i < (d < 3 ? 8 : 1 + d % 2) ? 'left' : 'base' });
  const d = { ...NONE, games, changes: [{ day: day(3), name: 'release abc1234' }], battles: games.filter((g) => g.reason === 'left').map((g) => ({ battle: g.battle, time: g.ended, device: { model: 'Galaxy A54' }, speed: { fps: 60, secs: 60, under30: 0 } })) };
  const [a, more] = only(judge(d, ALL), 'quit');
  assert.equal(more, undefined);
  assert.equal(a.text, '8% to 40% in the last 3 days');
  assert.equal(a.facts[0], 'It started on 21 December, 1 day after release abc1234.');
  assert.equal(a.facts[1], '24 of the 24 left in the first 2 minutes, 24 on the Galaxy A54.');
  assert.equal(a.line.values.length, a.line.days.length);
  assert.equal(only(judge(d, { ...ALL, quit: { on: false, limit: 5 } }), 'quit').length, 0, 'off is off');
  assert.equal(only(judge(d, { ...ALL, quit: { on: true, limit: 50 } }), 'quit').length, 0, 'the limit counts');
});

test('a unit outside the fair band: only when it is no chance', () => {
  const games = (n, won) => Array.from({ length: n }, (_, i) => ({ ended: before(1), mode: 'online', level: 'valley_04', duration: 400, reason: 'base', winner: i < won ? 0 : 1, sides: [{ player: 'human', bought: { heavy: 2, light: 0 }, lost: { heavy: 1 } }, { player: 'human', bought: { heavy: 0, light: 0 }, lost: {} }] }));
  assert.equal(only(judge({ ...NONE, games: games(100, 66) }, ALL), 'unit').length, 1);
  assert.equal(only(judge({ ...NONE, games: games(20, 14) }, ALL), 'unit').length, 0, '14 of 20 says nothing');
  assert.equal(only(judge({ ...NONE, games: games(100, 55) }, ALL), 'unit').length, 0, 'inside the band');
});

test('errors in an hour, fewer players, a player who wins unusually fast', () => {
  const at = (rows) => judge({ ...NONE, ...rows }, ALL);
  assert.equal(only(at({ errors: [{ day: day(0), n: 12, hour: 10 }], worst: [{ what: 'match.failed', n: 9 }] }), 'errors').length, 1);
  assert.equal(only(at({ errors: [{ day: day(0), n: 12, hour: 9 }] }), 'errors').length, 0);
  const active = Array.from({ length: 21 }, (_, d) => ({ day: day(d), n: d > 0 && d < 4 ? 20 : 50 + d % 3 }));
  assert.equal(only(at({ active }), 'fewer').length, 1);
  assert.equal(only(at({ active: active.map((x) => ({ ...x, n: 50 })) }), 'fewer').length, 0);
  const [f] = only(at({ wins: [{ player: 'p1', n: 6, s: 100, usual: 480 }, { player: 'p2', n: 6, s: 300, usual: 480 }] }), 'fast');
  assert.equal(f.to, '#players/one?player=p1');
  assert.equal(f.text, 'Usually in 1:40, others in 8:00');
});

/** A database with 15 errors in the last hour. */
async function noisy(t) {
  const place = await testSchema(t), db = place.open();
  const errors = (at) => db.query("INSERT INTO logs (at, level, part, what, data) SELECT $1, 'error', 'server', 'admin.failed', '{}' FROM generate_series(1, 15)", [new Date(at)]);
  await errors(NOW - 60000);
  return { db, errors, url: place.url };
}

test('an alert is open once, muted it is not counted, solved it stays away for a week, and over by itself it closes', async (t) => {
  const { db, errors } = await noisy(t), doers = { db, now: () => NOW }, rows = () => db.query('SELECT subject, how, closed IS NULL AS open FROM alerts ORDER BY id');
  assert.equal(await check(db, { now: NOW }), 1);
  assert.equal(await check(db, { now: NOW + 1000 }), 1);
  assert.deepEqual(await rows(), [{ subject: 'alert:errors:all', how: null, open: true }]);
  await db.transaction(() => mark({ subject: 'alert:errors:all', state: 'muted', days: 7 }, doers));
  assert.equal(await openAlerts(db, NOW), 0);
  assert.equal(await openAlerts(db, NOW + 8 * DAY), 1, 'the week is over');
  await db.transaction(() => mark({ subject: 'alert:errors:all', state: 'solved' }, doers));
  assert.equal(await check(db, { now: NOW + 2000 }), 0, 'solved: not at once back');
  await db.transaction(() => mark({ subject: 'alert:errors:all' }, doers));
  assert.equal(await openAlerts(db, NOW), 1, 'opened again');
  await db.transaction(() => mark({ subject: 'alert:errors:all', state: 'solved' }, doers));
  const later = NOW + (QUIET_DAYS + 1) * DAY;
  await errors(later - 60000);
  assert.equal(await check(db, { now: later }), 1, 'still so after a week');
  assert.equal(await check(db, { now: later + 2 * 3600000 }), 0);
  assert.deepEqual((await rows()).map((r) => r.how), ['solved', 'gone']);
});

test('the check runs in a thread of its own; one that fails is a line in the log and no more', async (t) => {
  const { db, url } = await noisy(t), said = [];
  await db.query('UPDATE logs SET at = now()');
  const a = createAlerts({ db, url, log: (text, what) => said.push(what) });
  t.after(() => a.close());
  assert.equal(await a.run(), true);
  assert.equal(a.count(), 1);
  const b = createAlerts({ db, url: 'postgres://nobody@127.0.0.1:1/none', log: (text, what) => said.push(what) });
  t.after(() => b.close());
  assert.equal(await b.run(), false);
  assert.deepEqual(said, ['alerts.failed']);
});

test('the limits: only what exists and within its bounds, and only what is different is told', async (t) => {
  const db = await testDb(t), tools = { db, now: () => NOW };
  for (const rules of [null, { nothing: { on: true, limit: 1 } }, { slower: { on: true, limit: 999 } }, { slower: { on: 1, limit: 5 } }, { constructor: { on: true, limit: 1 } }]) assert.ok((await setRules({ rules }, tools)).error);
  assert.equal((await setRules({ rules: { slower: { on: true, limit: 5 } } }, tools)).error, 'nothing is changed');
  assert.deepEqual((await setRules({ rules: { slower: { on: false, limit: 5 }, floor: { on: true, limit: 1 } } }, tools)).data, { rules: { slower: { from: { on: true, limit: 5 }, to: { on: false, limit: 5 } } } });
});

test('the word on a release', () => {
  const s = (o = {}) => ({ n: 100, hq: 60, left: 10, fps: 55, fpsN: 50, ...o }), word = (before, after, more = {}) => verdict({ before, after, alerts: 0, days: 5, ...more })[0];
  assert.equal(word(s(), s()), 'No change');
  assert.equal(word(s(), s({ fps: 48 })), 'Worse');
  assert.equal(word(s(), s({ left: 40 })), 'Worse');
  assert.equal(word(s(), s({ hq: 90 })), 'Better');
  assert.equal(word(s(), s({ hq: 90, fps: 40 })), 'Mixed');
  assert.equal(word(s(), s(), { alerts: 2 }), '2 alerts');
  assert.equal(word(s(), { n: 3, hq: 1, left: 0, fps: null, fpsN: 0 }, { days: 1 }), 'Too early to say');
  assert.equal(word(s(), { n: 3, hq: 1, left: 0, fps: null, fpsN: 0 }), 'Too few battles to say');
  assert.equal(moved({ n: 5, of: 10 }, { n: 10, of: 10 }), 0, 'too few');
});

const asking = (numbers, part, text = '') => { const search = new URLSearchParams(text); return numbers[part]({ ...askOf(search), search }); };

test('a release is compared with the days before it, and with the days after another one', async (t) => {
  const db = await testDb(t), numbers = createNumbers(db, { catalog: () => catalogOf(), now: () => NOW, release: 'bbbbbbb' });
  await db.query("INSERT INTO releases (id, at, app) VALUES ('aaaaaaa', $1, NULL), ('bbbbbbb', $2, 'app 1234567')", [before(10), before(3)]);
  const fight = async (d, n, reason, fps, v) => { for (let i = 0; i < n; i++) { const id = `b${d}_${reason}_${i}`; await db.query('INSERT INTO games (ended, record, battle) VALUES ($1, $2, $3)', [before(d, 1), JSON.stringify({ duration: 400, reason }), id]); await db.query("INSERT INTO speeds (battle, side, at, level, fps, record) VALUES ($1, 0, $2, 'x', $3, $4)", [id, before(d, 1), fps, JSON.stringify({ v, device: { system: 'Android', model: 'GM1913' } })]); } };
  await fight(9, 30, 'base', 40, 'aaaaaaa'); await fight(4, 25, 'base', 57, 'aaaaaaa'); await fight(4, 5, 'left', 57, 'aaaaaaa'); await fight(0, 10, 'base', 49, 'app 1234567'); await fight(0, 20, 'left', 49, 'bbbbbbb');
  const d = await asking(numbers, 'releases/one', 'id=release:bbbbbbb');
  assert.deepEqual([d.before.n, d.before.left, d.after.n, d.after.left], [30, 5, 30, 20]);
  assert.deepEqual([d.before.phones[0].fps, d.after.phones[0].fps], [57, 49]);
  assert.deepEqual([d.out, d.was, d.next, d.live, d.notes], [{ of: 30, n: 30 }, 'aaaaaaa', null, true, null], 'the app counts as this release');
  assert.equal((await asking(numbers, 'releases/one', 'id=release:bbbbbbb&with=release:aaaaaaa')).before.phones[0].fps, 40);
  assert.equal(await asking(numbers, 'releases/one', 'id=release:ccccccc'), null);
  const all = await asking(numbers, 'releases/all');
  assert.deepEqual(all.list.map((x) => [x.id, x.word[0]]), [['bbbbbbb', 'Worse'], ['aaaaaaa', 'Too few battles to say']]);
});

test('the change log holds everything that was done, with why and when; a version is never dropped from it', async (t) => {
  const db = await testDb(t), numbers = createNumbers(db, { catalog: () => catalogOf(), now: Date.now, release: null }), store = createRulesStore({ db });
  await store.load();
  await store.publish({ light: { hp: 150 } }, 'first'); await store.publish({ light: { hp: 150, reload: 1.1 }, heavy: { hp: 700 } }, 'second');
  await db.query("INSERT INTO releases (id, at) VALUES ('aaaaaaa', now() - interval '1 hour')");
  await db.query("INSERT INTO actions (at, what, subject, reason, data) VALUES (now(), 'mark', 'alert:rare:x', 'not now', '{\"state\":\"muted\"}')");
  const all = await asking(numbers, 'changes/all');
  assert.deepEqual(all.lines.map((l) => [l.kind, l.id, l.note, l.parts]), [['mark', '1', 'not now', null], ['rules', '2', 'second', 2], ['rules', '1', 'first', 1], ['release', 'aaaaaaa', null, null]]);
  assert.deepEqual((await asking(numbers, 'changes/all', 'tab=releases')).lines.map((l) => l.kind), ['release']);
  const one = await asking(numbers, 'changes/one', 'id=rules:2');
  assert.deepEqual([one.was.id, one.was.diff, one.live], [1, { light: { hp: 150 } }, true]);
  assert.equal((await asking(numbers, 'changes/one', 'id=action:1')).note, 'not now');
  for (const id of ['rules:9', 'x', '', "rules:1' OR 1=1"]) assert.equal(await asking(numbers, 'changes/one', `id=${encodeURIComponent(id)}`), null);
  assert.equal(valuesChanged({ a: { b: 1, c: 2 } }, { a: { b: 1, c: 3 }, d: 4 }), 2);
});

test('what was in a release: one line an issue; without a token or an answer there is none', async () => {
  const say = (message) => ({ commit: { message } });
  assert.deepEqual(linesOf([say('feat(#453): the rank road\n\nmore'), say('fix(#453): x'), say('fix(#461, #462): both'), say('Merge y')]), { commits: 4, lines: [{ issue: 453, title: 'The rank road' }, { issue: 461, title: 'Both' }, { issue: 462, title: 'Both' }] });
  const fetchFn = async () => { throw new Error('away'); };
  assert.equal(await notesOf('aaaaaaa', 'bbbbbbb', { token: null }), null);
  assert.equal(await notesOf('aaaaaaa', 'bbbbbbb', { token: 'x', fetchFn }), null);
  assert.equal(await notesOf('../x', 'bbbbbbb', { token: 'x', fetchFn: async () => assert.fail('asked') }), null);
});

test('"Check now" needs no reason and leaves no line; the rest does', async (t) => {
  const db = await testDb(t); let ran = 0;
  const act = createActs({ db, token: 'x'.repeat(40), doers: { mark }, asks: { check: async () => { ran++; return { ok: true }; } } });
  const post = (body) => new Promise((resolve) => {
    const on = {}, req = { method: 'POST', url: '/admin/api/act', headers: { authorization: `Bearer ${'x'.repeat(40)}` }, on: (k, f) => { on[k] = f; } };
    act(req, { headersSent: false, writeHead(status) { this.status = status; }, end() { resolve(this.status); }, setHeader() {} });
    on.data(Buffer.from(JSON.stringify(body))); on.end();
  });
  assert.deepEqual([await post({ do: 'check' }), await post({ do: 'mark', subject: 'alert:x:y' }), ran], [200, 400, 1]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM actions'))[0].n, 0);
});

test('review of #465: a phone that is slower on two levels gives two alerts, not the milder one alone', () => {
  const device = { system: 'Android', model: 'OnePlus 7', screenW: 412, screenH: 892, dpr: 2.6 }, records = [];
  for (const [level, was, is] of [['valley_04', 58, 40], ['valley_03', 50, 44]]) for (let i = 0; i < 6; i++) records.push({ time: before(i < 3 ? 6 - i * 0.1 : 1 - (i - 3) * 0.1), v: i < 3 ? 'aaaaaaa' : 'bbbbbbb', level, device, speed: { fps: i < 3 ? was : is, secs: 100 }, battle: `${level}${i}` });
  const found = only(judge({ ...NONE, battles: records }, { ...ALL, slower: { on: true, limit: 5 } }), 'slower');
  assert.equal(found.length, 2);
  assert.equal(new Set(found.map((f) => f.subject)).size, 2);
  for (const f of found) assert.match(f.subject, /^(crash|alert):[\w|/. :-]{1,200}$/, 'it can be marked');
});

test('review of #465: what is removed after 30 days is not known, and not zero', async (t) => {
  const db = await testDb(t), numbers = createNumbers(db, { catalog: () => catalogOf(), now: () => NOW });
  await db.query("INSERT INTO releases (id, at) VALUES ('aaaaaaa', $1), ('bbbbbbb', $2)", [new Date(NOW - 29 * DAY), new Date(NOW - 5 * DAY)]);
  const old = await asking(numbers, 'releases/one', 'id=release:aaaaaaa'), young = await asking(numbers, 'releases/one', 'id=release:bbbbbbb');
  assert.deepEqual([old.before.errors, old.after.errors, young.before.errors, young.after.errors], [null, 0, 0, 0]);
  await db.query("INSERT INTO day_counts (day, what, n) VALUES ($1::date, 'app.open', 100)", [new Date(NOW - 45 * DAY)]);
  const month = await asking(numbers, 'crashes/all', 'days=30'), week = await asking(numbers, 'crashes/all', 'days=7');
  assert.deepEqual([month.before, month.badBefore, month.opens.before, week.before], [null, null, 0, 0]);
  assert.deepEqual(week.marks.map((m) => m.id), ['bbbbbbb']);
});

test('the alerts of the very first check are not put down to the release of that day', async (t) => {
  const db = await testDb(t), numbers = createNumbers(db, { catalog: () => catalogOf(), now: () => NOW });
  await db.query("INSERT INTO releases (id, at) VALUES ('aaaaaaa', $1)", [new Date(NOW - 2 * DAY)]);
  const open = (subject, at) => db.query("INSERT INTO alerts (subject, rule, opened, seen, data) VALUES ($1, 'unit', $2, $2, '{}')", [subject, new Date(at)]), word = async () => (await asking(numbers, 'releases/all', '')).list[0].word[0];
  await open('alert:unit:a', NOW - DAY); await open('alert:unit:b', NOW - DAY);
  assert.doesNotMatch(await word(), /alert/);
  await open('alert:unit:c', NOW - DAY / 2);
  assert.equal(await word(), '1 alert');
});
