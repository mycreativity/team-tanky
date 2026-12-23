// #464: the log of the server, the crash reports of the app, and their pages in the control room.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNumbers, askOf } from '../server/admin_numbers.js';
import { createActs, mark } from '../server/admin_act.js';
import { crashAsks } from '../server/crash_log.js';
import { createLogBook } from '../server/log_book.js';
import { EVENTS, FIELDS, LEVELS, faultOf, lineOf, textOf, errorText } from '../server/log_lines.js';
import { open, seal } from '../server/seal.js';
import { causeOf, cleanCrash, placesOf } from '../src/perf/crash_record.js';
import { createCrashWatch } from '../src/perf/crash_watch.js';
import { catalogOf } from '../src/journey/data/progress.js';
import { testDb } from './helpers/db.js';

const SECRET = 'Duinrat'; // a call sign that must never come through
const asking = (numbers, part, text = '') => { const search = new URLSearchParams(text); return numbers[part]({ ...askOf(search), battle: search.get('battle'), search }); };
const numbersOf = (db, now = Date.now) => createNumbers(db, { catalog: () => catalogOf(), now });

test('a line has only the fields on the list, each of its own form: this list is what the logs may hold', () => {
  assert.deepEqual(Object.keys(FIELDS).sort(), ['ask', 'code', 'error', 'fps', 'from', 'kind', 'n', 'part', 'place', 'port', 'protocol', 'rank', 'reason', 'seconds', 'signal', 'sort', 'times', 'to', 'units', 'version', 'vs', 'winner'],
    'a new field: is it certain that it can never hold a name, an id, an address or a text somebody typed?');
  for (const [name, check] of Object.entries(FIELDS)) for (const bad of [SECRET, `${SECRET}_290`, '192.168.0.11', 'Vx8Qm2_aLongPlayerId-23', { a: 1 }, ['x']]) assert.equal(check(bad), undefined, `${name} takes ${JSON.stringify(bad)}`);
  for (const [what, [level, , fields, text]] of Object.entries(EVENTS)) {
    assert.ok(LEVELS.includes(level) && fields.every((f) => FIELDS[f]), what);
    assert.equal(typeof text({}), 'string', what);
  }
  const line = lineOf('ask.failed', { ask: 'name.set', player: SECRET, name: SECRET, err: Object.assign(new TypeError(`no ${SECRET}`), { code: '22P02' }), battle: 'b1' });
  assert.ok(!JSON.stringify(line).includes(SECRET));
  assert.deepEqual([line.battle, line.data.error, line.data.code, line.data.ask], ['b1', 'TypeError', '22P02', 'name.set']);
  assert.equal(textOf(line), 'name.set failed: TypeError 22P02');
  assert.equal(lineOf('no.such.thing'), null);
  assert.equal(lineOf('constructor'), null);
});

test('of an error: the first place in our own files, never its message', () => {
  const err = new Error('x'); err.stack = `Error: at /server/${SECRET}.js:1\n    at q (/app/node_modules/pg/lib/src/client.js:3:4)\n    at save (file:///app/server/journey/results.js:40:12)`;
  assert.deepEqual(faultOf(err), { error: 'Error', code: undefined, place: 'server/journey/results.js:40' });
  assert.deepEqual(faultOf(SECRET), { error: 'Error', code: undefined, place: undefined });
});

test('the book: in groups, an error that comes back is one line, too much is dropped and counted, off is off', async (t) => {
  const db = await testDb(t), book = createLogBook(db, { release: 'abc1234', every: 1e6, max: 5 });
  book.note('server.start', { port: 80 });
  for (let i = 0; i < 30; i++) book.note('battle.failed', { battle: 'b1', err: { name: 'RangeError', stack: '    at x (/app/server/lobby.js:7:1)' } });
  for (let i = 0; i < 6; i++) book.note('search.start', { vs: 'any' });
  await book.flush();
  const rows = await db.query('SELECT what, battle, release, data FROM logs ORDER BY id');
  assert.equal(rows.length, 6, '5 lines and the one that counts the others');
  assert.deepEqual(rows[1], { what: 'battle.failed', battle: 'b1', release: 'abc1234', data: { error: 'RangeError', place: 'server/lobby.js:7', times: 30 } });
  assert.deepEqual([rows[5].what, rows[5].data], ['logs.dropped', { n: 3 }]);
  book.on = false; book.note('server.start', { port: 1 }); await book.flush();
  assert.equal((await db.query('SELECT 1 FROM logs')).length, 6);
  await book.close();
});

test('the database away: the lines wait, MAX of them, nobody notices; back: they are stored once', async () => {
  let up = false; const got = [], said = [];
  const book = createLogBook({ query: async (sql, p) => { if (!up) throw Object.assign(new Error('x'), { code: 'ECONNREFUSED' }); got.push(...p[3]); } }, { every: 1e6, max: 3, log: (l) => said.push(l) });
  for (let i = 0; i < 4; i++) book.note('battle.away', { battle: `b${i}` });
  await book.flush(); await book.flush();
  assert.equal(said.length, 1);
  up = true; await book.flush(); await book.flush();
  assert.deepEqual(got, ['battle.away', 'battle.away', 'battle.away', 'logs.dropped']);
  await book.close();
});

test('lines and crashes older than 30 days go', async (t) => {
  const db = await testDb(t), book = createLogBook(db, { every: 1e6 });
  for (const days of [29, 31]) {
    await db.query("INSERT INTO logs (at, level, part, what, data) VALUES (now() - make_interval(days => $1), 'info', 'server', 'server.start', '{}')", [days]);
    await db.query("INSERT INTO crashes (at, cause, record) VALUES (now() - make_interval(days => $1), 'x', '{}')", [days]);
  }
  await book.prune();
  assert.deepEqual([(await db.query('SELECT 1 FROM logs')).length, (await db.query('SELECT 1 FROM crashes')).length], [1, 1]);
  await book.close();
});

test('a result that the server could not store stays in its log, but only the owner can read it', () => {
  const token = 'x'.repeat(40), word = seal(JSON.stringify({ player: SECRET }), token);
  assert.match(word, /^[\w-]+$/);
  assert.ok(!word.includes(SECRET) && !Buffer.from(word, 'base64url').toString().includes(SECRET));
  assert.deepEqual(JSON.parse(open(word, token)), { player: SECRET });
  assert.throws(() => open(word, 'y'.repeat(40)));
});

test('the page Logs: filters, a search in the words, the bars, one line with what is around it', async (t) => {
  const db = await testDb(t), book = createLogBook(db, { release: 'abc1234', every: 1e6 }), numbers = numbersOf(db);
  book.note('server.start', { port: 80 }); book.note('search.found', { battle: 'b1', vs: 'person', seconds: 9.4 }); book.note('battle.start', { battle: 'b1', vs: 'person' });
  book.note('battle.failed', { battle: 'b1', err: new TypeError('x') }); book.note('battle.end', { battle: 'b2', reason: 'buildings', seconds: 464, winner: 1 });
  await book.flush();
  const all = await asking(numbers, 'logs/list', 'days=1');
  assert.deepEqual([all.total, all.errors, all.lines.length, all.releases, all.more], [5, 1, 5, ['abc1234'], false]);
  assert.equal(all.lines[0].text, 'Battle ended: HQ destroyed after 7:44, side 2 won');
  assert.equal(all.bars.reduce((n, b) => n + b.info + b.warning + b.error, 0), 5);
  const texts = async (q) => (await asking(numbers, 'logs/list', q)).lines.map((l) => l.text);
  assert.deepEqual(await texts('days=7&grade=error'), ['A battle failed and was ended: TypeError']);
  assert.equal((await texts('days=7&part=battle')).length, 3);
  assert.equal((await texts('battle=b1')).length, 3);
  assert.equal((await texts('find=found+each')).length, 1);
  assert.deepEqual(await texts('find=listening'), ['Listening on port 80']);
  assert.equal((await texts('find=hq+destroyed')).length, 1, 'the words that this line has, not only those every such line has');
  assert.deepEqual([(await texts('find=player+left')).length, (await texts('find=side+1+won')).length, (await texts('find=side+2+won')).length], [0, 0, 1]);
  assert.equal((await texts('find=b2')).length, 1);
  assert.equal((await texts("find=%25'--")).length, 0);
  assert.equal((await texts(`before=${all.lines[2].id}`)).length, 2);
  const one = await asking(numbers, 'logs/one', `id=${all.lines[1].id}`);
  assert.deepEqual([one.around.length, one.often.n, one.data.error, one.battle], [3, 1, 'TypeError', 'b1']);
  assert.equal(await asking(numbers, 'logs/one', 'id=x'), null);
  await book.close();
});

const REPORT = { v: 'abc1234', kind: 'picture', where: 'battle', first: true, t: 192, units: 41, preset: 'medium', steps: [{ s: 192, what: 'battle' }, { s: 0, what: 'picture' }], device: { system: 'Android', version: '16', model: 'SM-A546B' } };

test('a crash report: only what is on the list, the battle only for who was in it', async (t) => {
  assert.deepEqual(cleanCrash({ ...REPORT, name: SECRET, message: SECRET, error: SECRET, places: [SECRET, 'src/main.js:3'], file: `x/${SECRET}` }), { ...REPORT, places: ['src/main.js:3'] });
  assert.equal(cleanCrash({ v: 'x' }), null);
  assert.equal(causeOf({ kind: 'script', where: 'hangar', error: 'TypeError', places: ['src/a.js:1', 'src/b.js:2'] }), 'script|TypeError|src/a.js:1');
  assert.deepEqual(placesOf(`TypeError: ${SECRET}\n at f (https://x.nl/src/a.js?v=1:10:2)\nq@capacitor://localhost/src/journey/app.js:44:9`), ['src/a.js:10', 'src/journey/app.js:44']);
  const db = await testDb(t), counted = [];
  let on = true;
  const asks = crashAsks({ db, played: (p, b) => (p === 'me' && b === 'b1' ? { side: 0, level: 'valley_04' } : null), taken: () => on, count: (w) => counted.push(w) }), ok = { allowed: () => true };
  assert.deepEqual(await asks['app.crash']({ id: 'me' }, { crash: REPORT, battle: 'b1' }, ok), {});
  assert.deepEqual(await asks['app.crash']({ id: 'other' }, { crash: { ...REPORT, back: true }, battle: 'b1' }, ok), {});
  assert.deepEqual(await asks['app.crash']({ id: 'me' }, { crash: { kind: SECRET } }, ok), { error: 'bad' });
  assert.deepEqual(await asks['app.crash']({ id: 'me' }, { crash: REPORT }, { allowed: () => false }), { error: 'rate' });
  on = false; await asks['app.crash']({ id: 'me' }, { crash: REPORT }, ok);
  await asks['app.open']({}, {}, ok);
  assert.deepEqual(counted, ['app.open']);
  assert.deepEqual((await db.query('SELECT battle FROM crashes ORDER BY id')).map((r) => r.battle), ['b1', null]);

  const numbers = numbersOf(db);
  let all = await asking(numbers, 'crashes/all', 'days=30');
  assert.deepEqual([all.crashes, all.broke, all.kinds.length, all.kinds[0].n, all.kinds[0].solved, all.days.length], [2, 1, 1, 2, false, 30]);
  assert.equal((await asking(numbers, 'crashes/all', 'days=30&phone=iPhone')).crashes, 0);

  await assert.rejects(db.transaction(async () => { await mark({ subject: 'crash:picture|battle', state: 'solved' }, { db, now: Date.now }); throw new Error('undo'); }));
  assert.equal((await asking(numbers, 'crashes/all', '')).kinds[0].solved, false);
  await mark({ subject: 'crash:picture|battle', state: 'solved' }, { db, now: Date.now });
  all = await asking(numbers, 'crashes/all', '');
  assert.deepEqual([all.kinds[0].solved, all.solved], [true, 1]);
  await db.query("INSERT INTO crashes (at, cause, record) SELECT now() + interval '1 second', cause, record FROM crashes LIMIT 1");
  assert.equal((await asking(numbers, 'crashes/all', '')).kinds[0].solved, false, 'it came back: open again');
});

/** A page with events, a clock and storage of its own. */
function fakePage({ stored = {}, app = true } = {}) {
  const on = {}, target = (o = {}) => Object.assign(o, { addEventListener: (w, f) => (on[w] ??= []).push(f) }), kept = new Map(Object.entries(stored)), sent = [], timers = [];
  let t = 0, free = false, writes = 0;
  const win = target({ navigator: { onLine: true } }), doc = target({ visibilityState: 'visible' });
  const watch = createCrashWatch({ win, doc, canvas: target(), app, storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { writes++; kept.set(k, v); }, removeItem: (k) => { writes++; kept.delete(k); } },
    send: (r, b) => sent.push([r, b]), free: () => free, look: () => ({ t: 61.4, units: 12 }), about: () => ({ v: 'abc1234', preset: 'low' }), now: () => t, later: (f) => { timers.push(f); return 1; } });
  return { watch, sent, kept, doc, win, fire: (w, e = {}) => on[w].forEach((f) => f(e)), run: () => { for (const f of timers.splice(0)) f(); }, set free(v) { free = v; }, get free() { return free; }, wait: (ms) => { t += ms; }, get writes() { return writes; }, timers };
}

test('HARD RULE: in a battle the phone sends nothing, stores nothing and starts no timer; in the hangar it tells', () => {
  const p = fakePage(); p.free = true;
  p.watch.hangar(); p.watch.battle('b1'); p.free = false;
  const before = p.writes;
  p.wait(60000);
  p.fire('webglcontextlost'); p.fire('error', { error: new TypeError(SECRET) }); p.fire('error', { error: new TypeError(SECRET) }); p.fire('unhandledrejection', { reason: new RangeError('x') }); p.watch.flush();
  assert.deepEqual([p.sent.length, p.writes - before, p.timers.length], [0, 0, 0]);
  p.fire('webglcontextrestored'); p.wait(5000);
  p.free = true; p.watch.hangar(); p.run();
  assert.ok(p.sent.length >= 3);
  const [[picture, battle]] = p.sent;
  assert.deepEqual([picture.kind, picture.where, picture.back, picture.first, picture.t, picture.units, battle], ['picture', 'battle', true, true, 61, 12, 'b1']);
  assert.deepEqual(picture.steps.at(-1), { s: 0, what: 'picture' });
  assert.ok(!JSON.stringify(p.sent).includes(SECRET));
  for (const [r] of p.sent) assert.ok(cleanCrash(r));
});

test('an app that the phone closed is told at the next start; one that the player put away is not', () => {
  const p = fakePage(); p.free = true; p.watch.battle('b1');
  const again = fakePage({ stored: Object.fromEntries(p.kept) }); again.free = true; again.watch.hangar(); again.run();
  assert.deepEqual([again.sent[0][0].kind, again.sent[0][0].where, again.sent[0][0].v, again.sent[0][1]], ['closed', 'battle', 'abc1234', 'b1']);
  assert.ok(cleanCrash(again.sent[0][0]));
  p.doc.visibilityState = 'hidden'; p.fire('visibilitychange');
  assert.equal(p.kept.size, 0);
  const web = fakePage({ app: false }); web.watch.hangar(); assert.equal(web.kept.size, 0, 'in a browser: no note');
});

test('a page that keeps failing tells at most 5 things', () => {
  const p = fakePage(); p.free = true; p.watch.hangar();
  for (let i = 0; i < 20; i++) { const e = new TypeError('x'); e.stack = `at /src/a.js:${i}:1`; p.fire('error', { error: e }); }
  p.run(); assert.equal(p.sent.length, 5);
});

test('an action needs a reason and leaves one line in the change log; one that is refused leaves none', async (t) => {
  const db = await testDb(t), token = 't'.repeat(32);
  const acts = createActs({ db, token, doers: { mark } });
  const http = await import('node:http'), server = http.createServer((q, r) => { if (!acts(q, r)) r.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => server.close());
  const post = async (body, auth = token) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/admin/api/act`, { method: 'POST', headers: { authorization: `Bearer ${auth}` }, body: typeof body === 'string' ? body : JSON.stringify(body) }); return r.status; };
  const good = { do: 'mark', subject: 'crash:picture|battle', state: 'muted', days: 7, reason: 'new phones first' };
  assert.deepEqual([await post(good, 'wrong'), await post({ ...good, reason: ' ' }), await post({ ...good, do: 'toString' }), await post({ ...good, subject: "x'" }), await post('{'), await post(good)], [401, 400, 400, 409, 400, 200]);
  const rows = await db.query('SELECT what, subject, reason, data FROM actions');
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].what, rows[0].reason, rows[0].data.state], ['mark', 'new phones first', 'muted']);
  assert.equal((await db.query('SELECT 1 FROM marks')).length, 1);
});

test('review of #464: a report that cannot go yet waits for the server, and an error on the console has no message', () => {
  const p = fakePage();
  p.watch.hangar(); p.fire('error', { error: new TypeError('x') });
  p.run(); p.run();
  assert.equal(p.sent.length, 0, 'not signed in yet');
  p.free = true; p.run();
  assert.equal(p.sent.length, 1);
  assert.equal(p.timers.length, 0, 'and then no timer is left');
  assert.equal(errorText(Object.assign(new Error(`invalid input "${SECRET}"`), { code: '22P02' })).includes(SECRET), false);
});
