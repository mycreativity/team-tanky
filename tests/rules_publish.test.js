// Publishing balance rules (t39): validation at the trust boundary, the version history on disk,
// the /admin/api/rules endpoint, new matches only, and the client's sync of the published diff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { RULES } from '../src/sim/rules.js';
import { validateDiff } from '../src/sim/rules_diff.js';
import { createRulesStore, DEFAULTS, MAX_NOTE, MAX_VERSIONS } from '../server/rules_store.js';
import { createRulesSync } from '../src/net/rules_sync.js';
import { startServer } from '../server/main.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rules-'));

test('validateDiff keeps known finite numbers and rejects the rest', () => {
  assert.deepEqual(validateDiff({ light: { hp: 150 }, treeCover: 0.5 }, DEFAULTS).diff, { light: { hp: 150 }, treeCover: 0.5 });
  assert.deepEqual(validateDiff({ light: { hp: DEFAULTS.light.hp }, heavy: {} }, DEFAULTS).diff, {}); // no change
  for (const bad of [null, [], 'x', 5,
    { nope: 1 }, { light: { nope: 1 } }, { light: 5 }, { treeCover: { a: 1 } }, { light: { hp: '5' } }, { light: { hp: null } },
    { light: { hp: -1 } }, { treeCover: -0.1 }, { light: { hp: Infinity } }, { light: { hp: NaN } }, { light: { hp: 1e9 } },
    JSON.parse('{"__proto__": {"hp": 1}}'), JSON.parse('{"light": {"__proto__": 1}}'), { constructor: 1 },
  ]) assert.ok(validateDiff(bad, DEFAULTS).error, JSON.stringify(bad));
  assert.equal(validateDiff({ startMoney: 0 }, DEFAULTS).error, undefined); // zero default: negative sign rule does not apply
  assert.equal(({}).hp, undefined); // nothing leaked into Object.prototype
});

test('the store keeps an append-only history on disk, written atomically', () => {
  const dir = path.join(tmp(), 'nested', 'rules');
  const s = createRulesStore({ dir });
  assert.equal(s.current(), null);
  const a = s.publish({ light: { hp: 150 } }, '  first  ').version;
  const b = s.publish({}, 'back to defaults').version;
  assert.deepEqual([a.id, b.id, a.note], [1, 2, 'first']);
  assert.deepEqual(s.current().diff, {});
  assert.ok(s.publish({ nope: 1 }).error);
  assert.equal(s.versions().length, 2);
  assert.deepEqual(fs.readdirSync(dir), ['history.json']); // no temp file left
  const again = createRulesStore({ dir }); // a restart loads it
  assert.deepEqual(again.versions(), s.versions());
  assert.equal(again.publish({ treeCover: 0.5 }).version.id, 3);
  assert.equal(createRulesStore({ dir }).publish({}, 'x'.repeat(MAX_NOTE * 3)).version.note.length, MAX_NOTE);
});

test('a corrupt history file starts empty without throwing; the oldest versions are dropped past the cap', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'history.json'), '{broken');
  const logs = [];
  const s = createRulesStore({ dir, log: (m) => logs.push(m) });
  assert.equal(s.current(), null);
  assert.equal(logs.length, 1);
  const mem = createRulesStore();
  for (let i = 0; i < MAX_VERSIONS + 3; i++) mem.publish({}, '');
  assert.equal(mem.versions().length, MAX_VERSIONS);
  assert.equal(mem.current().id, MAX_VERSIONS + 3);
});

test('the client sync applies a published diff and takes it off again', () => {
  const rules = structuredClone(DEFAULTS);
  const apply = createRulesSync(rules, DEFAULTS);
  assert.equal(apply({ type: 'welcome' }), false); // no rules: nothing changes
  assert.equal(apply({ rules: { version: 1, diff: { light: { hp: 150 } } } }), true);
  assert.equal(rules.light.hp, 150);
  assert.equal(apply({ rules: { version: 1, diff: { light: { hp: 150 } } } }), false); // same version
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

const levels = new Map([['island_03', fixtureLevel({ sites: [{ kind: 'capture', x: 240, z: 141, r: 12.5 }] })]]);
async function withServer(opts, fn) {
  const server = await startServer({ port: 0, opening: false, host: '127.0.0.1', root: ROOT, levels, levelName: 'island_03', seed: 1, log: () => {}, botWait: null, random: () => 0, ...opts });
  try { await fn(server); } finally { await server.close(); RULES.light.hp = DEFAULTS.light.hp; }
}

test('publishing is disabled without ADMIN_TOKEN, and needs the token with it', async () => {
  await withServer({ rulesDir: tmp(), adminToken: null }, async (s) => {
    assert.equal((await request(s.port, 'GET')).json.enabled, false);
    assert.equal((await request(s.port, 'POST', { diff: {} }, 'x')).status, 503);
  });
  await withServer({ rulesDir: tmp(), adminToken: 'secret' }, async (s) => {
    assert.equal((await request(s.port, 'GET')).json.enabled, true);
    assert.equal((await request(s.port, 'POST', { diff: {} })).status, 401);
    assert.equal((await request(s.port, 'POST', { diff: {} }, 'wrong')).status, 401);
    assert.equal((await request(s.port, 'PUT', {}, 'secret')).status, 405);
    assert.equal((await request(s.port, 'POST', 'not json', 'secret')).status, 400);
    assert.equal((await request(s.port, 'POST', { diff: { nope: 1 } }, 'secret')).status, 400);
    assert.equal((await request(s.port, 'POST', { diff: { x: 'y'.repeat(20000) } }, 'secret')).status, 413);
    const ok = await request(s.port, 'POST', { diff: { light: { hp: 150 } }, note: 'more hp' }, 'secret');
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

test('a publish reaches new matches only; welcome and full carry the match\'s rules', async () => {
  await withServer({ rulesDir: tmp(), adminToken: 't' }, async (s) => {
    await request(s.port, 'POST', { diff: { light: { hp: 150 } } }, 't');
    const c = await open(s.port);
    c.ws.send(JSON.stringify({ type: 'hello' }));
    assert.deepEqual((await c.wait((m) => m.type === 'welcome')).rules, { version: 1, diff: { light: { hp: 150 } } }); // idle: the published one
    c.ws.send(JSON.stringify({ type: 'playBot' }));
    const full = await c.wait((m) => m.type === 'full');
    assert.deepEqual(full.rules, { version: 1, diff: { light: { hp: 150 } } });
    assert.equal(RULES.light.hp, 150);
    await request(s.port, 'POST', { diff: { light: { hp: 90 } } }, 't'); // while the match runs
    assert.equal(RULES.light.hp, 150);
    c.msgs.length = 0;
    c.ws.send(JSON.stringify({ type: 'hello' }));
    assert.equal((await c.wait((m) => m.type === 'welcome')).rules.version, 1); // still the match's own
    c.ws.close();
  });
});

test('a server without a rules directory leaves RULES alone and sends no rules', async () => {
  await withServer({}, async (s) => {
    const c = await open(s.port);
    c.ws.send(JSON.stringify({ type: 'hello' }));
    assert.equal((await c.wait((m) => m.type === 'welcome')).rules, undefined);
    c.ws.close();
  });
});
