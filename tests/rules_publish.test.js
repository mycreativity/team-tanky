// Publishing balance rules (t39): validation at the trust boundary, the version history in the database,
// the /admin/api/rules endpoint, new matches only, and the client's sync of the published diff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { RULES, MONEY_SCALE } from '../src/sim/rules.js';
import { validateDiff, numberPaths, migrateDiff } from '../src/sim/rules_diff.js';
import { LIMITS, limitError, describeLimit, isMoneyPath } from '../src/sim/rules_limits.js';
import { createRulesStore, DEFAULTS, MAX_NOTE, MAX_VERSIONS, NEWER, STALE_ADMIN } from '../server/rules_store.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { createGameLog } from '../server/game_log.js';
import { createRulesSync } from '../src/net/rules_sync.js';
import { startServer } from '../server/main.js';
import { testDb, testSchema } from './helpers/db.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = 'secret-token-of-at-least-32-characters-long';

test('validateDiff keeps known finite numbers and rejects the rest', () => {
  assert.deepEqual(validateDiff({ light: { hp: 150 }, treeCover: 0.5 }, DEFAULTS).diff, { light: { hp: 150 }, treeCover: 0.5 });
  assert.deepEqual(validateDiff({ light: { hp: DEFAULTS.light.hp }, heavy: {} }, DEFAULTS).diff, {}); // no change
  for (const bad of [null, [], 'x', 5,
    { nope: 1 }, { light: { nope: 1 } }, { light: 5 }, { treeCover: { a: 1 } }, { light: { hp: '5' } }, { light: { hp: null } },
    { light: { hp: -1 } }, { treeCover: -0.1 }, { light: { hp: Infinity } }, { light: { hp: NaN } }, { light: { hp: 1e9 } },
    JSON.parse('{"__proto__": {"hp": 1}}'), JSON.parse('{"light": {"__proto__": 1}}'), { constructor: 1 },
  ]) assert.ok(validateDiff(bad, DEFAULTS).error, JSON.stringify(bad));
  assert.equal(validateDiff({ startMoney: 0 }, DEFAULTS).error, undefined);
  assert.ok(validateDiff({ startMoney: -5 }, DEFAULTS).error); // a default of 0 may not go negative
  assert.equal(({}).hp, undefined); // nothing leaked into Object.prototype
});

/** A store with `rows` [{id, note, moneyScale, diff}] in its table before it loads: {place, s, logs}. */
async function stored(t, rows = []) {
  const place = await testSchema(t), db = place.open(), logs = [];
  for (const v of rows) await db.query("INSERT INTO published (kind, id, at, note, money_scale, diff) VALUES ('rules', $1, now(), $2, $3, $4)", [v.id, v.note ?? '', v.moneyScale ?? 1, JSON.stringify(v.diff)]);
  const s = createRulesStore({ db, log: (m) => logs.push(m) });
  assert.equal(await s.load(), true);
  return { db, s, logs };
}

test('the store keeps an append-only history in the database, also from two servers at once; progress is apart', async (t) => {
  const { db, s } = await stored(t);
  assert.equal(s.current(), null);
  const a = (await s.publish({ light: { hp: 150 } }, '  first  ')).version;
  const b = (await s.publish({}, 'back to defaults')).version;
  assert.deepEqual([a.id, b.id, a.note], [1, 2, 'first']);
  assert.deepEqual(s.current().diff, {});
  assert.ok((await s.publish({ nope: 1 })).error);
  assert.equal(s.versions().length, 2);
  const again = createRulesStore({ db }), other = createRulesStore({ db, kind: 'progress' }); // a restart loads it
  await again.load(); await other.load();
  assert.deepEqual(again.versions(), s.versions());
  assert.deepEqual(other.versions(), []);
  const ids = (await Promise.all([again.publish({ treeCover: 0.5 }), s.publish({}, 'x'.repeat(MAX_NOTE * 3))])).map((o) => o.version);
  assert.deepEqual(ids.map((v) => v.id).sort(), [3, 4]);
  assert.equal(ids[1].note.length, MAX_NOTE);
});

test('without the database: no publish and no crash; past the cap the oldest versions are only in the database', async (t) => {
  const place = await testSchema(t), db = place.open(), logs = [];
  await db.close();
  const s = createRulesStore({ db, log: (m) => logs.push(m) });
  assert.equal(await s.load(), false);
  s.close();
  assert.equal(s.current(), null);
  assert.match((await s.publish({})).error, /could not save/);
  const mem = createRulesStore();
  for (let i = 0; i < MAX_VERSIONS + 3; i++) await mem.publish({}, '');
  assert.equal(mem.versions().length, MAX_VERSIONS);
  assert.equal(mem.current().id, MAX_VERSIONS + 3);
  const kept = await stored(t, [{ id: 1, diff: {}, moneyScale: MONEY_SCALE }, { id: MAX_VERSIONS, diff: {}, moneyScale: MONEY_SCALE }]);
  await kept.s.publish({});
  assert.deepEqual((await kept.db.query('SELECT id FROM published ORDER BY id')).map((r) => r.id), [1, MAX_VERSIONS, MAX_VERSIONS + 1]);
});

test('the client sync applies a published diff and takes it off again', () => {
  const rules = structuredClone(DEFAULTS);
  const apply = createRulesSync(rules, DEFAULTS);
  assert.equal(apply({ type: 'welcome' }), false); // no rules: nothing changes
  assert.equal(apply({ rules: { version: 1, diff: { light: { hp: 150 } } } }), true);
  assert.equal(rules.light.hp, 150);
  assert.equal(apply({ rules: { version: 1, diff: { light: { hp: 150 } } } }), false); // same version and diff
  assert.equal(apply({ rules: { version: 1, diff: { light: { hp: 160 } } } }), true); // same version, other diff (a restarted server)
  assert.equal(rules.light.hp, 160);
  assert.equal(apply({ rules: { version: 2, diff: {} } }), true); // reverted
  assert.equal(rules.light.hp, DEFAULTS.light.hp);
});

// ---- HTTP and the lobby ----

function request(port, method, body, token) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/admin/api/rules', method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const t = Buffer.concat(chunks).toString(); resolve({ status: res.statusCode, json: t ? JSON.parse(t) : null }); });
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  });
}

const levels = new Map([['valley_01', fixtureLevel({ sites: [{ kind: 'capture', x: 240, z: 141, r: 12.5 }] })]]);
async function withServer(opts, fn) {
  const server = await startServer({ port: 0, host: '127.0.0.1', root: ROOT, levels, levelName: 'valley_01', seed: 1, log: () => {}, botWait: null, random: () => 0, ...opts });
  try { await fn(server); } finally { await server.close(); RULES.light.hp = DEFAULTS.light.hp; }
}

test('publishing is disabled without ADMIN_TOKEN, and needs the token with it', async (t) => {
  await withServer({ db: await testDb(t), adminToken: null }, async (s) => {
    assert.equal((await request(s.port, 'GET')).json.enabled, false);
    assert.equal((await request(s.port, 'POST', { diff: {} }, 'x')).status, 503);
  });
  await withServer({ db: await testDb(t), adminToken: TOKEN }, async (s) => {
    assert.equal((await request(s.port, 'GET')).json.enabled, true);
    assert.equal((await request(s.port, 'POST', { diff: {} })).status, 401);
    assert.equal((await request(s.port, 'POST', { diff: {} }, 'wrong')).status, 401);
    assert.equal((await request(s.port, 'PUT', {}, TOKEN)).status, 405);
    assert.equal((await request(s.port, 'POST', 'not json', TOKEN)).status, 400);
    assert.equal((await request(s.port, 'POST', { diff: { nope: 1 } , moneyScale: MONEY_SCALE }, TOKEN)).status, 400);
    assert.equal((await request(s.port, 'POST', { diff: { x: 'y'.repeat(20000) } }, TOKEN)).status, 413);
    const ok = await request(s.port, 'POST', { diff: { light: { hp: 150 } }, note: 'more hp' , moneyScale: MONEY_SCALE }, TOKEN);
    assert.equal(ok.status, 200);
    const got = (await request(s.port, 'GET')).json;
    assert.deepEqual([got.current.id, got.current.note, got.history.length], [1, 'more hp', 1]);
    assert.equal((await request(s.port, 'GET')).status, 200); // still alive
  });
});

function open(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const msgs = [];
  ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
  ws.on('error', () => {});
  const wait = async (pred) => { for (let i = 0; i < 500; i++) { const m = msgs.find(pred); if (m) return m; await new Promise((r) => setTimeout(r, 10)); } throw new Error('timeout'); };
  return new Promise((resolve) => ws.on('open', () => resolve({ ws, msgs, wait })));
}

test('a publish reaches new matches only; welcome and full carry the match\'s rules', async (t) => {
  await withServer({ db: await testDb(t), adminToken: TOKEN }, async (s) => {
    await request(s.port, 'POST', { diff: { light: { hp: 150 } } , moneyScale: MONEY_SCALE }, TOKEN);
    const c = await open(s.port);
    c.ws.send(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION }));
    const welcome = (await c.wait((m) => m.type === 'welcome')).rules;
    const boot = welcome.version.split('.')[0];
    assert.match(welcome.version, /^[0-9a-f]{8}\.1$/); // boot id . history id
    assert.deepEqual(welcome, { version: `${boot}.1`, diff: { light: { hp: 150 } } }); // idle: the published one
    c.ws.send(JSON.stringify({ type: 'playBot' }));
    const full = await c.wait((m) => m.type === 'full');
    assert.deepEqual(full.rules, { version: `${boot}.1`, diff: { light: { hp: 150 } } });
    assert.equal(RULES.light.hp, 150);
    await request(s.port, 'POST', { diff: { light: { hp: 90 } } , moneyScale: MONEY_SCALE }, TOKEN); // while the match runs
    assert.equal(RULES.light.hp, 150);
    c.msgs.length = 0;
    c.ws.send(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION }));
    assert.equal((await c.wait((m) => m.type === 'welcome')).rules.version, `${boot}.1`); // still the match's own
    c.ws.close();
  });
});

test('a server without a rules directory leaves RULES alone and sends no rules', async (t) => {
  await withServer({}, async (s) => {
    const c = await open(s.port);
    c.ws.send(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION }));
    assert.equal((await c.wait((m) => m.type === 'welcome')).rules, undefined);
    c.ws.close();
  });
});

// ---- review fixes ----

test('every RULES number has a limit, and every limit is for a RULES number', () => {
  const paths = numberPaths(DEFAULTS).map(([p]) => p.join('.'));
  assert.deepEqual(paths.filter((p) => !LIMITS[p]), []);
  assert.deepEqual(Object.keys(LIMITS).filter((p) => !paths.includes(p)), []);
  for (const [p, d] of numberPaths(DEFAULTS)) assert.equal(limitError(p.join('.'), d), null, `default of ${p.join('.')} is allowed`);
});

test('divisors stay above 0, counts whole, shares within 0 and 1, reload and build time above their floor', () => {
  const bad = [
    { dodgeSpeed: 0 }, { exitSpeed: 0 }, { doorTime: 0 }, { hq: { hp: 0 } }, { light: { hp: 0 } }, { heavy: { hp: 0 } },
    { light: { speedFactor: 0 } }, { light: { turretRate: 0 } }, { light: { shellSpeed: 0 } }, { light: { bodyRadius: 0 } }, { light: { range: 0 } },
    { hq: { defence: { shellSpeed: 0 } } }, { matchTime: 0 }, { cost: { light: 0 } },
    { light: { reload: 0.05 } }, { heavy: { reload: 0 } }, { hq: { defence: { reload: 0 } } }, { airdefence: { reload: 0.5 } }, { airdefence: { range: 1 } },
    { buildTime: { light: 0.4 } }, { buildTime: { heavy: 0 } }, { unitCap: 0 }, { unitCap: 2.5 }, { buildQueueMax: 0 }, { duelStart: { light: 1.5 } },
    { treeCover: 1.1 }, { movingDodge: -0.1 }, { reloadJitter: 2 }, { uphillMin: 3 },
    { startMoney: -1 }, { income: -1 }, { incomeEnd: -1 }, { incomeEnd: 4000.5 }, { incomeEnd: 2e9 }, { light: { damage: -1 } },
  ];
  for (const b of bad) assert.ok(validateDiff(b, DEFAULTS).error, JSON.stringify(b));
  for (const good of [{ airdefence: { reload: 0 } }, { light: { reload: 0.1 } }, { buildTime: { light: 0.5 } }, { unitCap: 1 }, { treeCover: 1 }, { startMoney: 0 }, { duelStart: { light: 0 } }, { incomeEnd: 0 }, { incomeEnd: 6000 }])
    assert.equal(validateDiff(good, DEFAULTS).error, undefined, JSON.stringify(good));
  assert.match(describeLimit('light.hp'), /more than 0/);
  assert.match(describeLimit('treeCover'), /0 to 1/);
  assert.match(describeLimit('unitCap'), /whole number/);
});

test('the client applies only what the limits allow', () => {
  const rules = structuredClone(DEFAULTS);
  const apply = createRulesSync(rules, DEFAULTS);
  apply({ rules: { version: 1, diff: { dodgeSpeed: 0, light: { hp: 150 } } } });
  assert.deepEqual([rules.dodgeSpeed, rules.light.hp], [DEFAULTS.dodgeSpeed, 150]);
});

test('stored versions lose only their bad paths, and an id is never used again', async (t) => {
  const { s, logs } = await stored(t, [{ id: 3, diff: { light: { hp: 150, nope: 1 }, gone: 2, dodgeSpeed: 0, treeCover: 0.5 } }, { id: 4, diff: 'junk' }]);
  assert.deepEqual(s.versions().map((v) => [v.id, v.diff]), [[3, { light: { hp: 150 }, treeCover: 0.5 }]]);
  assert.ok(logs.length >= 2);
  assert.equal((await s.publish({})).version.id, 5); // 4 was dropped but not reused
});

test('an over-long request is refused up front, a wrong token without reading the body', async (t) => {
  await withServer({ db: await testDb(t), adminToken: TOKEN }, async (s) => {
    assert.equal((await request(s.port, 'POST', { diff: { light: { hp: 0 } } , moneyScale: MONEY_SCALE }, TOKEN)).status, 400); // a divisor of 0
    assert.equal((await request(s.port, 'POST', { diff: { note: 'y'.repeat(20000) } }, TOKEN)).status, 413);
    assert.equal((await request(s.port, 'POST', { diff: {}, pad: 'y'.repeat(20000) }, 'wrong')).status, 401);
    assert.equal((await request(s.port, 'GET')).status, 200);
  });
});

test('a token under 32 characters disables publishing and says so', async (t) => {
  const logs = [];
  await withServer({ db: await testDb(t), adminToken: 'short', log: (m) => logs.push(m) }, async (s) => {
    assert.equal((await request(s.port, 'GET')).json.enabled, false);
    assert.equal((await request(s.port, 'POST', { diff: {} }, 'short')).status, 503);
  });
  assert.ok(logs.some((m) => /ADMIN_TOKEN is shorter than 32/.test(m)));
});

test('GET /admin/api/games needs the token, and gives the records oldest first', async (t) => {
  const db = await testDb(t);
  const get = (port, token) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/admin/api/games', headers: token ? { Authorization: `Bearer ${token}` } : {} }, (res) => {
      let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(t) }));
    }).on('error', reject);
  });
  await withServer({ db: await testDb(t), adminToken: null }, async (s) => assert.equal((await get(s.port, 'x')).status, 503));
  await withServer({ db, adminToken: TOKEN }, async (s) => {
    assert.equal((await get(s.port)).status, 401);
    assert.equal((await get(s.port, 'wrong')).status, 401);
    assert.deepEqual((await get(s.port, TOKEN)).json, { games: [] });
    const add = createGameLog(db);
    add({ level: 'a', winner: 0, ended: new Date().toISOString() });
    await db.settled();
    add({ level: 'b', winner: null });
    await db.settled();
    assert.deepEqual((await get(s.port, TOKEN)).json.games.map((g) => [g.level, g.winner]), [['a', 0], ['b', null]]);
  });
});

test('an old version holding removed rules is cleaned for revert/load: valid paths kept, dropped paths named', async (t) => {
  const { cleanOldDiff } = await import('../src/sim/rules_diff.js');
  const old = { repair: { rate: 7, ['auto' + 'Below']: 0.4 }, salvage: { hp: 400 }, light: { hp: 150 } }; // #294: repair and the Mule are gone
  assert.ok(validateDiff(old, DEFAULTS).error, 'published as it is, it is refused');
  const { diff, left } = cleanOldDiff(old, DEFAULTS);
  assert.deepEqual(diff, { light: { hp: 150 } });
  assert.deepEqual(left, ['repair', 'salvage']);
  assert.deepEqual(validateDiff(diff, DEFAULTS).diff, diff);
});

test('issue #32: a version published on the old money scale is scaled x1000 on load, never played 1000 times cheaper; its income override is dropped', async (t) => {
  // As before the money went x1000: no moneyScale marker, old units.
  const old = [{ id: 3, time: 't', note: 'old', diff: { cost: { light: 120 }, income: 3, startMoney: 250, structure: { extWheeled: { cost: 280, buildTime: 9 } }, trees: { fellCost: 7 }, light: { hp: 150 } } }];
  const { db, s, logs } = await stored(t, old);
  const v = s.current();
  assert.equal(v.moneyScale, MONEY_SCALE);
  assert.deepEqual(v.diff, { cost: { light: 120000 }, startMoney: 250000, structure: { extWheeled: { cost: 280000, buildTime: 9 } }, trees: { fellCost: 7 }, light: { hp: 150 } });
  assert.ok(logs.some((m) => /version 3: money amounts scaled from 1 to 1000 \(its income override dropped/.test(m)), logs.join('\n'));
  assert.ok((await s.publish({ light: { hp: 160 } }, 'new')).version);
  const again = createRulesStore({ db }); // the old row is scaled again at every load, the new one never
  await again.load();
  assert.equal(again.versions()[1].diff.light.hp, 160);
  assert.equal(again.versions()[0].diff.cost.light, 120000);
  assert.equal(again.versions()[0].diff.income, undefined, 'D2: the default income applies');
});

test('issue #32: money amounts are whole numbers with a higher cap; shares and seconds are not money', () => {
  for (const p of ['income', 'incomeEnd', 'startMoney', 'cost.light', 'cost.buggy', 'structure.extWheeled.cost', 'structure.extTracked.cost', 'structure.gunTurret.cost']) {
    assert.ok(isMoneyPath(p), p);
    assert.equal(LIMITS[p].integer, true, p);
  }
  for (const p of ['rank.hit', 'trees.fellCost', 'light.accuracy', 'light.hp']) assert.equal(isMoneyPath(p), false, p);
  assert.equal(limitError('cost.light', 100000.5), 'must be a whole number');
  assert.equal(limitError('structure.extWheeled.cost', 5e6), null); // above MAX_VALUE, below MAX_MONEY
  assert.equal(limitError('light.hp', 5e6), 'must be at most 1000000');
  assert.equal(limitError('startMoney', 2e9), 'must be at most 1000000000');
});

test('issue #32 D2: migrateDiff scales every old money leaf x1000 but drops income; a diff on the current scale is unchanged', () => {
  const old = { income: 2, startMoney: 250, cost: { light: 120 }, structure: { workshop: { upgradeCost: 150 } }, light: { hp: 150 } };
  assert.deepEqual(migrateDiff(old, 1), { startMoney: 250000, cost: { light: 120000 }, structure: { workshop: { upgradeCost: 150000 } }, light: { hp: 150 } });
  assert.deepEqual(old.income, 2, 'the input is not changed');
  const now = { income: 3000, cost: { light: 120000 } };
  assert.equal(migrateDiff(now, MONEY_SCALE), now);
});

test('issue #32 R1: a publish without the current money scale is refused with 409 (an admin tab from before the deploy)', async (t) => {
  await withServer({ db: await testDb(t), adminToken: TOKEN }, async (s) => {
    for (const body of [{ diff: { cost: { light: 120 } }, note: 'old tab' }, { diff: {}, note: 'Revert to defaults' }, { diff: { light: { hp: 150 } }, moneyScale: 1 }, { diff: {}, moneyScale: '1000' }]) {
      const r = await request(s.port, 'POST', body, TOKEN);
      assert.equal(r.status, 409, JSON.stringify(body));
      assert.equal(r.json.error, STALE_ADMIN);
      assert.match(r.json.error, /reload the admin page/);
    }
    assert.equal((await request(s.port, 'GET')).json.history.length, 0, 'nothing was published');
    const ok = await request(s.port, 'POST', { diff: { cost: { light: 120000 } }, note: 'new tab', moneyScale: MONEY_SCALE }, TOKEN);
    assert.equal(ok.status, 200);
    assert.equal(ok.json.version.moneyScale, MONEY_SCALE);
  });
});

test('issue #294: a stored version holding the removed Mule, scrap, repair, cable and repair-bay rules loads with them stripped (logged), the rest kept', async (t) => {
  const old = [{ id: 7, time: 't', note: 'before #294', moneyScale: MONEY_SCALE, diff: {
    salvage: { hp: 400, towSpeedFactor: 0.6 }, scrap: { heap: 40000 }, repair: { rate: 8, costShare: 0.5 }, power: { freeCable: 20, plant: 7 },
    structure: { repairBay: { cost: 90000 }, hq: { firstCost: 0, hp: 1600 } }, cost: { salvage: 80000, light: 120000 }, duelStart: { salvage: 2 },
    light: { repairRate: 9, wreckOwn: 0.4, push: 2, hp: 150 }, dragonfly: { rescueTime: 9 }, build: { queueMax: 3 },
  } }];
  const { db, s, logs } = await stored(t, old);
  assert.deepEqual(s.current().diff, { power: { plant: 7 }, structure: { hq: { hp: 1600 } }, cost: { light: 120000 }, light: { hp: 150 } });
  assert.ok(logs.some((m) => /version 7: stripped .*unknown rule salvage/.test(m)), logs.join('\n'));
  assert.ok((await s.publish({ light: { hp: 160 } }, 'after')).version, 'and the store publishes on');
});

test('issue #385: a stored version that still names the halls\' own health loads without it (logged), the page ignores it and the admin page names what it left out', async (t) => {
  const { cleanOldDiff } = await import('../src/sim/rules_diff.js');
  const diff = { structure: { hq: { hp: 1600 }, extWheeled: { hp: 700, cost: 90000 }, extTracked: { hp: 1000 } }, light: { hp: 150 } };
  const kept = { structure: { hq: { hp: 1600 }, extWheeled: { cost: 90000 } }, light: { hp: 150 } };
  assert.equal(DEFAULTS.structure.extWheeled.hp, undefined);
  assert.equal(DEFAULTS.structure.extTracked.hp, undefined);
  const { s, logs } = await stored(t, [{ id: 9, time: 't', note: 'before #385', moneyScale: MONEY_SCALE, diff }]);
  assert.deepEqual(s.current().diff, kept, 'the health of the base and the price of a hall stay');
  assert.ok(logs.some((m) => /version 9: stripped .*unknown rule structure\.extWheeled\.hp/.test(m)), logs.join('\n'));
  // A page that gets it as it was (a server from before the change) plays on with what it knows.
  const rules = structuredClone(DEFAULTS), apply = createRulesSync(rules, DEFAULTS);
  assert.equal(apply({ rules: { version: 9, diff } }), true);
  assert.deepEqual([rules.structure.hq.hp, rules.structure.extWheeled.cost, rules.light.hp], [1600, 90000, 150]);
  assert.equal(rules.structure.extWheeled.hp, undefined);
  assert.equal(rules.structure.extTracked.hp, undefined);
  // The admin's revert and load of it.
  const cleaned = cleanOldDiff(diff, DEFAULTS);
  assert.deepEqual(cleaned.diff, kept);
  assert.deepEqual(cleaned.left.sort(), ['structure.extTracked.hp', 'structure.extWheeled.hp']);
});

test('a publish made on another version than the live one is refused: it would undo what came in between (#462)', async (t) => {
  const { s } = await stored(t);
  const [one, two] = await Promise.all([s.publish({ light: { hp: 150 } }, 'a', 0), s.publish({ light: { hp: 160 } }, 'b', 0)]); // two tabs at once
  assert.equal(one.version.id, 1);
  assert.equal(two.error, NEWER);
  assert.equal((await s.publish({ light: { hp: 160 } }, 'b', 1)).version.id, 2);
  assert.equal((await s.publish({}, 'no base')).version.id, 3, 'not asked: as before');
});
