// #462, #463, #471: the pages of the control room, drawn from the real answers of the server without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNumbers, askOf } from '../server/admin_numbers.js';
import { catalogOf } from '../src/journey/data/progress.js';
import { RULES } from '../src/sim/rules.js';
import { numberPaths } from '../src/sim/rules_diff.js';
import { alertsPage } from '../src/admin/alerts_page.js';
import { auditPage } from '../src/admin/audit_page.js';
import { releasesPage } from '../src/admin/releases_page.js';
import { balancePage } from '../src/admin/balance_page.js';
import { battlesPage } from '../src/admin/battles_page.js';
import { change, clock, drawBars, drawLines, esc, hrefOf, share, ticks, when } from '../src/admin/kit.js';
import { marksOf, overviewPage } from '../src/admin/overview_page.js';
import { saveDiff } from '../src/admin/overrides.js';
import { playersPage } from '../src/admin/players_page.js';
import { forgetRecords } from '../src/admin/records.js';
import { routeOf } from '../src/admin/admin_page.js';
import { SECTIONS, BATTLE, kindsOf, valuesOf } from '../src/admin/rule_values.js';
import { crashTitle, logsPage } from '../src/admin/logs_page.js';
import { changedRules, moved, perSecond, place } from '../src/admin/rules_page.js';
import { NO_SWITCH } from '../server/controls.js';
import { controlsPage } from '../src/admin/controls_page.js';
import { speedPage } from '../src/admin/speed_page.js';
import { TODAY, world } from './helpers/admin_world.js';
import { testDb } from './helpers/db.js';

globalThis.document ??= { activeElement: null }; // the search field of All players asks whether someone is typing in it
const EVIL = '"><img src=x onerror=1>';
const PAGES = { overview: overviewPage, players: playersPage, battles: battlesPage, balance: balancePage, speed: speedPage, logs: logsPage, alerts: alertsPage, audit: auditPage, releases: releasesPage, controls: controlsPage };
/** What the page at `hash` draws first, as HTML; `call(path)` answers for the server. */
async function html(hash, call) {
  forgetRecords();
  const route = routeOf(hash);
  let out = null;
  const draw = (head, body) => { out ??= `${esc(head.title)} ${esc(head.sub)} ${head.right ?? ''} ${head.back ?? ''} ${body}`; return false; }; // false: the page stops there, as when another one was opened
  const ctx = { route, draw, call, alive: () => true, live() {}, count() {}, wrap: { querySelector: () => null, querySelectorAll: () => [] }, set: (more) => hrefOf(route.id, { ...Object.fromEntries(route.query), ...more }),
    read: async (path) => { const r = await call(path); return r.ok ? r.data : null; } };
  await PAGES[route.id](ctx);
  return out;
}
/** The server's answers from `numbers`, with the logs read from `db`. */
const server = (numbers, db) => async (path) => {
  const url = new URL(path, 'http://x'), part = url.pathname.replace('/admin/api/', '');
  if (part === 'games') return { ok: true, status: 200, data: { games: (await db.query('SELECT record, ended FROM games ORDER BY id')).map((g) => ({ ...g.record, ended: new Date().toISOString() })) } };
  if (part === 'speeds') { const all = (await db.query('SELECT at, level, record FROM speeds')).map((s) => ({ ...s.record, level: s.level, v: EVIL, time: new Date().toISOString() })); return { ok: true, status: 200, data: { speeds: all, hangar: all, all, allHangar: all } }; }
  if (part === 'now') return { ok: true, status: 200, data: { online: 2, searching: 1, battles: 1, longest: 61, release: 'bbbbbbb', controls: { wait: 15, cap: null, logs: true, ...NO_SWITCH } } };
  if (part === 'rules') return { ok: true, status: 200, data: { enabled: true, current: null, history: [] } };
  const data = await numbers[part]({ ...askOf(url.searchParams), game: Number(url.searchParams.get('game')) || 0, battle: url.searchParams.get('battle'), search: url.searchParams });
  return data ? { ok: true, status: 200, data } : { ok: false, status: 404, data: null };
};
const HASHES = ['controls', 'alerts', 'releases', 'releases?show=code&id=release:bbbbbbb', 'audit', 'audit?tab=rules&days=365', 'overview', 'players', 'players/new', 'players/leaving', 'players/friends', 'players/looks?show=all', 'players/all', 'battles?vs=all', 'battles/all?vs=all', 'balance?vs=all&level=all', 'speed', 'logs', 'logs?days=30&grade=warning&live=1', 'logs/crashes'];

test('every page draws from the real answers, without a NaN; a name of a player or a level is never HTML', async (t) => {
  const { numbers, db, id } = await world(t, { evil: EVIL }), call = server(numbers, db);
  for (const hash of [...HASHES, `players/one?player=${id.Ann}`]) {
    const out = await html(hash, call);
    assert.ok(out.length > 400, `${hash}: ${out}`);
    assert.ok(!/NaN|undefined|Infinity|\[object|>null</.test(out), `${hash}: ${out.match(/.{60}(NaN|undefined|Infinity|\[object|>null<).{60}/)?.[0]}`);
    assert.ok(!out.includes('<img src=x'), `${hash} escapes`);
  }
  assert.match(await html('players/all', call), /&#60;img/);
});

test('every page draws with an empty database', async (t) => {
  const db = await testDb(t), numbers = createNumbers(db, { catalog: () => catalogOf(), now: () => TODAY, release: null }), call = server(numbers, db);
  for (const hash of [...HASHES, 'players/one?player=nobody']) {
    const out = await html(hash, call);
    assert.ok(out && !/NaN|undefined|Infinity|\[object|>null</.test(out), `${hash}: ${out?.match(/.{60}(NaN|undefined|Infinity|\[object|>null<).{60}/)?.[0]}`);
  }
  assert.match(await html('players/one?player=nobody', call), /This player is not there/);
});

test('the numbers in the pages are those of the players: Ann, the ones who are quiet, the battle that was left', async (t) => {
  const { numbers, db, id } = await world(t), call = server(numbers, db);
  const ann = await html(`players/one?player=${id.Ann}`, call);
  assert.match(ann, /Ann Sergeant, 350 points/);
  assert.match(await html('players/leaving', call), /Eve[\s\S]*9 days/);
  const left = await html('battles/all?vs=all&how=left', call);
  assert.match(left, /1 battle, the newest first/);
  assert.match(left, /Player left/);
  assert.match(left, /Ann against Bob/);
});

test('one source that fails: the page says so', async () => {
  const down = async () => ({ ok: false, status: 500, data: null });
  for (const hash of ['balance', 'speed']) assert.match(await html(hash, down), /could not be read[\s\S]*answered 500/);
});

test('addresses: the page, its part and its choices; an old link and nonsense', () => {
  const r = routeOf('#players/new?days=7&phone=iPhone');
  assert.deepEqual([r.id, r.part, r.query.get('days')], ['players', 'new', '7']);
  assert.deepEqual([routeOf('#dash').id, routeOf('').id, routeOf('#x/y').id, routeOf('#constructor').id], ['balance', 'overview', 'overview', 'overview']);
  assert.equal(hrefOf('players/all', { find: 'a&b', page: '', rank: null }), '#players/all?find=a%26b');
});

test('numbers in words: a share of too few is the numbers themselves', () => {
  assert.deepEqual([share({ n: 7, of: 12 }), share({ n: 7, of: 20 }), share({ n: 0, of: 0 }), share({ n: 1, of: 300 })], ['7 of 12', '35%', '-', '0.3%']);
  assert.deepEqual([clock(521.6), clock(null), clock(59.7)], ['8:42', '-', '1:00']);
  assert.deepEqual([change(138, 100), change(3, 2), change({ n: 41, of: 100 }, { n: 35, of: 100 }, { points: true }), change({ n: 13, of: 1000 }, { n: 8, of: 1000 }, { points: true, better: -1 })], [['+38%', 'good'], null, ['+6 pt', 'good'], ['+0.5 pt', 'bad']]);
  const now = Date.parse('2026-12-23T23:30:00Z'); // past midnight in Amsterdam
  assert.deepEqual([when('2026-12-23T23:10:00Z', { now }), when('2026-12-23T12:00:00Z', { now }), when(null)], ['today 00:10', 'yesterday', '-']);
});

test('charts: at any width inside it, the names that fit, a text escaped', () => {
  assert.deepEqual([ticks(57), ticks(0), ticks(3)], [[0, 20, 40, 60], [0, 1], [0, 1, 2, 3]]);
  const names = Array.from({ length: 30 }, (_, i) => `${i + 1} Dec`), values = names.map((_, i) => i);
  const count = (w) => (drawBars(names, [{ tone: 'blue', name: 'A', values }], { w }).match(/class="ax mid"/g) ?? []).length;
  assert.ok(count(300) >= 2 && count(300) < count(720), `${count(300)} ${count(720)}`);
  for (const w of [280, 720]) for (const [, x] of drawLines(names, [{ tone: 'blue', name: 'A', values }], { w, marks: [{ at: 29, text: EVIL }] }).matchAll(/x="([\d.-]+)"/g)) assert.ok(x >= -1 && x <= w, `${x} in ${w}`);
  assert.ok(!drawLines(names, [{ tone: 'blue', name: EVIL, values }], { marks: [{ at: 2, text: EVIL }] }).includes('<img'));
  assert.ok(!/NaN/.test(drawBars(['a'], [{ tone: 'blue', name: 'A', values: [0] }]) + drawLines(['a'], [{ tone: 'blue', name: 'A', values: [null] }])));
});

test('what was published is a mark on its day, one a day; a release is none', () => {
  const days = ['2026-12-21', '2026-12-22'];
  assert.deepEqual(marksOf([{ kind: 'rules', at: '2026-12-22T10:00:00Z', note: 'B' }, { kind: 'rules', at: '2026-12-22T09:00:00Z', note: 'A' }, { kind: 'release', at: '2026-12-21T09:00:00Z' }, { kind: 'progress', at: '2026-12-01T09:00:00Z', note: 'old' }], days), [{ at: 1, text: 'B' }]);
});

test('Rules: every number of RULES is on a page and in a section, with a name and what it does', () => {
  const values = valuesOf(RULES), pages = new Set([...kindsOf(values), ...BATTLE.map(([id]) => id)]);
  assert.equal(values.length, numberPaths(RULES).length);
  for (const v of values) {
    assert.ok(v.name && v.title && v.why, v.key);
    assert.ok(pages.has(v.page), `${v.key} on ${v.page}`);
    assert.ok(v.unit ? SECTIONS.some((s) => s.id === v.section) : BATTLE.find(([id]) => id === v.page)[2].includes(v.section), `${v.key} in ${v.section}`);
  }
  assert.equal(values.find((v) => v.key === 'cost.heavy').page, 'heavy', 'the price is with the unit');
});

test('Rules: damage a second, the place among the units, and how many values are changed against what is live', () => {
  assert.equal(perSecond({ damage: 10, reload: 2, range: 5 }), 5);
  assert.equal(perSecond({ damage: 10, reload: 2, salvo: 3, salvoGap: 0.5, range: 5 }), 10);
  assert.equal(perSecond({ hp: 5 }), null);
  assert.deepEqual([place(9, [9, 5, 1]), place(5, [9, 5, 1]), place(1, [9, 5, 1]), place(0, Array(11).fill(1))], ['1st of 3', '2nd of 3', '3rd of 3', '12th of 11']);
  const m = new Map(), storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  assert.equal(changedRules(storage, { diff: { light: { hp: 150 } } }), 0, 'nothing typed here: nothing changed');
  saveDiff(storage, { light: { hp: RULES.light.hp + 1 }, cost: { heavy: RULES.cost.heavy + 1000 } });
  assert.equal(changedRules(storage, null), 2);
  assert.equal(changedRules(storage, { diff: { light: { hp: RULES.light.hp + 1 } } }), 1, 'what is live already is no change of yours');
});

test('Rules: a version published elsewhere is no change of yours, and yours stay on top of it', () => {
  const m = new Map(), storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  const lynx = RULES.light.hp + 5, live = { light: { hp: lynx } };
  saveDiff(storage, { heavy: { hp: RULES.heavy.hp + 1 } }, {});
  assert.equal(changedRules(storage, { diff: live }), 1, 'only the heavy one');
  const at = (diff) => { const r = structuredClone(RULES); for (const [k, v] of Object.entries(diff)) Object.assign(r[k], v); return r; };
  const out = moved(at({ heavy: { hp: 7 } }), at({}), at(live));
  assert.deepEqual([out.heavy.hp, out.light.hp], [7, lynx]);
});

test('Logs: the line that is chosen with what is around it, the crash with its last steps; what a phone sent is never HTML', async (t) => {
  const { numbers, db } = await world(t), call = server(numbers, db), at = new Date(TODAY - 3600000);
  await db.query("INSERT INTO logs (at, level, part, what, battle, release, data) VALUES ($1, 'info', 'battle', 'battle.start', 'b1', 'r1', '{\"vs\": \"person\"}'), ($1, 'error', 'database', 'database.lost', NULL, $2, '{\"code\": \"ETIMEDOUT\"}')", [at, EVIL]);
  const [{ id }] = await db.query("SELECT max(id) AS id FROM logs");
  const one = await html(`logs?days=7&id=${id}`, call);
  assert.match(one, /A connection was lost: ETIMEDOUT[\s\S]*Around it[\s\S]*Battle started, two people/);
  await db.query("INSERT INTO crashes (at, cause, battle, release, record) VALUES ($1, 'script|x', 'b1', 'r1', $2)", [at, JSON.stringify({ kind: 'script', where: 'battle', error: EVIL, file: EVIL, places: [EVIL], preset: EVIL, device: { system: 'Android', model: EVIL }, steps: [{ s: 5, what: EVIL }] })]);
  const crashes = await html('logs/crashes?days=30', call);
  assert.match(crashes, /Script error in a battle/);
  for (const out of [one, crashes]) assert.ok(!out.includes('<img src=x') && !/NaN|undefined/.test(out), out.match(/.{60}(NaN|undefined|<img src=x).{60}/)?.[0]);
  assert.equal(typeof crashTitle({ kind: 'closed', where: 'battle' }), 'string');
});
