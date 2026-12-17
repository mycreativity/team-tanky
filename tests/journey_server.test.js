// The player journey on the server (#268): names, the asks and what they refuse, the welcome, pushes, limits, secrets; and the real
// server: routing next to today's lobby, a restart, and the old game without a store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { startServer } from '../server/main.js';
import { createJourney, addressOf, person } from '../server/journey/index.js';
import { createLimiter } from '../server/journey/ask.js';
import { openPlayers } from '../server/journey/players.js';
import { refused, judge, suggest, callSign } from '../server/journey/names.js';
import { checkName } from '../src/net/journey_protocol.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = 'secret_token_of_marten', OTHER = 'secret_token_of_raven_';
const row = (...k) => [...k, ...Array(6 - k.length).fill(null)];

async function setup(t, opts = {}) {
  const env = { t: 0, logs: [], sent: new Map(), all: [] };
  env.players = await openPlayers(':memory:');
  t.after(() => env.players.close());
  env.journey = createJourney({ players: env.players, send: (c, m) => { env.sent.get(c).push(m); env.all.push([c, m]); return true; }, log: (l) => env.logs.push(l), now: () => env.t, random: () => 0.5, ...opts });
  env.say = (c, m) => env.journey.take(c, JSON.stringify(m), c.address);
  env.join = (token, address = '1.2.3.4', extra = {}) => {
    const c = { address };
    env.sent.set(c, []);
    assert.equal(env.say(c, { type: 'hello', v: PROTOCOL_VERSION, journey: 1, ...(token && { token }), ...extra }), true);
    c.welcome = env.sent.get(c).at(-1);
    return c;
  };
  let id = 0;
  env.ask = (c, what, args = {}) => {
    env.say(c, { type: 'ask', id: ++id, do: what, ...args });
    const answers = env.sent.get(c).filter((m) => m.type === 'answer' && m.id === id);
    assert.equal(answers.length, 1, 'every ask has one answer');
    return answers[0];
  };
  env.make = (token = TOKEN, name = 'Marten', address) => { const c = env.join(token, address); c.player = env.ask(c, 'player.create', { name }).player; return c; };
  return env;
}

// --- names ---

test('refused words: also with digits, _ or long letters; ordinary names that hold one are fine', () => {
  for (const bad of ['Shit', 'sh1t', 's_h_i_t', 'FuuuckYou', 'xX_fuck_Xx', 'N1GGER', 's1ut', 'ass', 'Big_Ass', 'BigAss', '4ss', 'Admin', 'admin_1', 'Kut_Jan', 'KK_kanker', 'TeamTanky', 'Hitler88']) assert.ok(refused(bad), bad);
  for (const ok of ['Marten', 'Grass', 'Bassist', 'Peacock', 'Shellfish', 'Niger', 'Grape', 'Canal_9', 'Titan', 'Essex', 'Classic', 'Dickens', 'Mastering', 'Kestrel_77', 'Cockpit', 'MartenTanks', 'Modest', 'Hancock']) assert.ok(!refused(ok), ok);
  assert.deepEqual(judge('sh1t'), { error: 'refused' });
  assert.deepEqual(judge(' Al '), { name: 'Al' });
});

test('three free names for a taken one, also for a name of 16 letters and when many are taken', () => {
  assert.deepEqual(suggest('Marten', () => true, () => 0.744), ['Marten_76', 'MartenTanks', 'Iron_Marten']);
  for (const name of ['x'.repeat(16), 'Al', 'a______________b', '________________']) {
    const taken = new Set();
    for (let i = 0; i < 30; i++) {
      const names = suggest(name, (n) => !taken.has(n.toLowerCase()));
      assert.equal(names.length, 3);
      assert.equal(new Set(names.map((n) => n.toLowerCase())).size, 3);
      for (const n of names) { assert.deepEqual(checkName(n), { name: n }); assert.ok(!taken.has(n.toLowerCase()) && !refused(n)); taken.add(n.toLowerCase()); }
    }
  }
  const seen = new Set();
  for (let i = 0; i < 3000; i++) { const n = callSign((x) => !seen.has(x)); assert.ok(checkName(n).name); seen.add(n); } // more than the 24 x 90 of profile.js
});

// --- the welcome and making a player ---

test('a hello makes no player; the first Start does, without or with a name', async (t) => {
  const env = await setup(t);
  const a = env.join(null);
  const w = a.welcome;
  assert.match(w.token, /^[A-Za-z0-9_-]{32}$/);
  assert.deepEqual({ ...w, token: 0, catalog: 0 }, { type: 'welcome', token: 0, protocol: PROTOCOL_VERSION, side: null, state: 'hub', level: null, player: null, catalog: 0, battle: null, results: [] });
  assert.equal(w.catalog.ranks.length, 10);
  assert.equal(env.ask(a, 'player.get').error, 'no-player');
  assert.equal(env.ask(a, 'loadout.set', { loadout: row('light') }).error, 'no-player');
  const made = env.ask(a, 'player.create');
  assert.equal(made.ok, true);
  assert.equal(made.player.setup, 'name');
  assert.ok(checkName(made.player.name).name);
  assert.ok(!('settings' in made.player) && !('changed' in made));
  assert.deepEqual(env.join(w.token).welcome.player, made.player, 'the token is the way back');
  const again = env.ask(a, 'player.create');
  assert.deepEqual([again.ok, again.error, again.player.id], [false, 'exists', made.player.id]);
  assert.equal(env.make(TOKEN, 'Marten').player.setup, 'look');
});

test('a token from today\'s lobby is reused; one that could be guessed is replaced', async (t) => {
  const env = await setup(t);
  assert.equal(env.join('A'.repeat(18)).welcome.token, 'A'.repeat(18));
  assert.notEqual(env.join('abcdefgh').welcome.token, 'abcdefgh');
});

test('the first start: name, look, done; each step may come twice', async (t) => {
  const env = await setup(t);
  const a = env.join(TOKEN);
  env.ask(a, 'player.create');
  assert.equal(env.ask(a, 'name.set', { name: ' Marten ' }).player.name, 'Marten');
  assert.equal(env.ask(a, 'name.set', { name: 'Marten' }).player.setup, 'look');
  assert.equal(env.ask(a, 'setup.done', { what: 'name' }).player.setup, 'look');
  for (let i = 0; i < 2; i++) assert.equal(env.ask(a, 'setup.done', { what: 'look' }).player.setup, 'done');
  assert.equal(env.ask(a, 'name.set', { name: 'Marten2' }).player.setup, 'done', 'a later name change does not start it again');
  assert.equal(env.ask(a, 'setup.done', { what: 'name' }).player.setup, 'done');
});

test('names: taken in other capitals with three free ones, refused, short, long, wrong characters; your own is yours', async (t) => {
  const env = await setup(t);
  const a = env.make(), b = env.make(OTHER, 'Raven');
  for (const what of ['name.check', 'name.set']) {
    const taken = env.ask(b, what, { name: 'mARTEN' });
    assert.equal(taken.error, 'taken');
    assert.equal(taken.names.length, 3);
    for (const n of taken.names) assert.equal(env.ask(b, 'name.check', { name: n }).free, true, n);
    for (const [name, error] of [['sh1t', 'refused'], ['M', 'short'], ['x'.repeat(17), 'long'], ['Mar ten', 'chars']]) assert.equal(env.ask(b, what, { name }).error, error);
  }
  env.t += 60;
  assert.equal(env.ask(b, 'player.get').player.name, 'Raven');
  assert.equal(env.ask(a, 'name.check', { name: 'MARTEN' }).free, true);
  assert.equal(env.ask(a, 'name.set', { name: 'MARTEN' }).player.name, 'MARTEN');
  const c = env.join(null);
  assert.equal(env.ask(c, 'name.check', { name: 'Wren' }).free, true, 'before there is a player too');
  assert.equal(env.ask(c, 'player.create', { name: 'raven' }).error, 'taken');
  assert.equal(env.ask(c, 'player.get').error, 'no-player');
});

// --- what is refused ---

test('hand-made messages are refused and change nothing', async (t) => {
  const env = await setup(t);
  const a = env.make();
  const was = env.players.read(a.player.id);
  for (const [what, args, error] of [
    ['loadout.set', { loadout: row('heavy') }, 'not-owned'],
    ['loadout.set', { loadout: ['buggy', 'mortar', 'lynx', 'light', 'heavy', 'artillery', 'salvage'] }, 'bad'],
    ['loadout.set', { loadout: row() }, 'empty'],
    ['loadout.set', { loadout: [] }, 'bad'],
    ['loadout.set', { loadout: row('light', 'light') }, 'double'],
    ['loadout.set', { loadout: row('light', 'salvage') }, 'unknown'],
    ['loadout.set', { loadout: row('constructor') }, 'unknown'],
    ['loadout.set', { loadout: row('light'), parts: 99999 }, 'bad'],
    ['look.set', { sticker: 'dragon' }, 'locked'],
    ['look.set', { camo: 'desert' }, 'locked'],
    ['look.set', { sticker: 'star', camo: 'desert' }, 'locked'],
    ['look.set', { sticker: 'nope' }, 'unknown'],
    ['look.set', {}, 'bad'],
    ['look.set', { sticker: 'star', stickers: ['dragon'] }, 'bad'],
    ['setup.done', { what: 'done', rp: 17000 }, 'bad'],
    ['player.create', { name: 'Marten', parts: 5 }, 'bad'],
    ['player.get', { player: { rp: 17000, parts: 99999 } }, 'bad'],
    ['player.set', { rp: 17000 }, 'unknown-ask'],
    ['unit.buy', { kind: 'heavy' }, 'unknown-ask'],
  ]) {
    const answer = env.ask(a, what, args);
    assert.deepEqual([answer.ok, answer.error, 'player' in answer], [false, error, false], `${what} ${JSON.stringify(args)}`);
  }
  for (const m of [{ type: 'player', player: { rp: 17000 } }, { type: 'buy', kind: 'heavy' }, { type: 'ask', do: 'player.get' }]) env.say(a, m);
  assert.deepEqual(env.players.read(a.player.id), was, 'also the same rev');
});

test('what is allowed: any mix of owned units, opened looks, and seen news', async (t) => {
  const env = await setup(t);
  const a = env.make();
  const loadout = [null, 'light', null, null, 'buggy', null];
  assert.deepEqual(env.ask(a, 'loadout.set', { loadout }).player.loadout, loadout);
  const { player } = env.ask(a, 'look.set', { sticker: 'star' });
  assert.deepEqual([player.sticker, player.camo, player.loadout], ['star', 'woodland', loadout]);
  assert.equal(env.ask(a, 'look.set', { sticker: 'star' }).player.rev, player.rev, 'twice: no harm');
  env.players.change(player.id, (p) => { p.rp = 2000; });
  env.journey.changed(player.id);
  const push = env.sent.get(a).at(-1);
  assert.deepEqual([push.type, push.player.rank, push.player.news], ['player', 5, { loadout: true, look: true }]);
  assert.deepEqual(env.ask(a, 'news.seen', { what: 'look' }).player.news, { loadout: true, look: false });
  assert.deepEqual(env.ask(a, 'loadout.set', { loadout: row('artillery') }).ok, true);
});

// --- several connections ---

test('two connections of one player: both changes stay, and the other one hears of each', async (t) => {
  const env = await setup(t);
  const a = env.make(), b = env.join(TOKEN), stranger = env.make(OTHER, 'Raven');
  const before = env.sent.get(stranger).length;
  env.ask(a, 'loadout.set', { loadout: row('lynx') });
  assert.deepEqual(env.sent.get(b).at(-1).player.loadout, row('lynx'));
  env.ask(b, 'look.set', { sticker: 'bolt' });
  const last = env.sent.get(a).at(-1);
  assert.deepEqual([last.type, last.player.sticker, last.player.loadout[0]], ['player', 'bolt', 'lynx']);
  const n = env.sent.get(a).length;
  env.ask(b, 'look.set', { sticker: 'bolt' });
  assert.equal(env.sent.get(a).length, n, 'nothing changed: no push');
  assert.equal(env.sent.get(stranger).length, before);
  env.journey.close(a);
  env.ask(b, 'look.set', { sticker: 'star' });
  assert.equal(env.sent.get(a).length, n);
});

test('two pages that start at once with one token get one player', async (t) => {
  const env = await setup(t);
  const a = env.join(TOKEN), b = env.join(TOKEN);
  const { player } = env.ask(a, 'player.create', { name: 'Marten' });
  assert.equal(env.ask(b, 'player.create', { name: 'Raven' }).error, 'exists');
  assert.equal(env.ask(b, 'player.get').player.id, player.id);
});

test('the token goes to nobody else and into no log, also when the store fails', async (t) => {
  const env = await setup(t);
  const a = env.make(), b = env.make(OTHER, 'Raven');
  const real = env.players.db.prepare.bind(env.players.db);
  env.ask(b, 'name.set', { name: 'Marten' });
  real('ALTER TABLE owned RENAME TO away').run(); // the store breaks
  assert.equal(env.ask(a, 'loadout.set', { loadout: row('light') }).error, 'server');
  assert.equal(env.join(TOKEN).welcome.state, 'maintenance', 'not "no player": that would start a new one');
  real('ALTER TABLE away RENAME TO owned').run();
  assert.equal(env.ask(a, 'loadout.set', { loadout: row('light') }).ok, true);
  assert.ok(env.logs.length >= 2);
  assert.ok(!env.logs.join('\n').includes('secret_token'));
  for (const [c, m] of env.all) if (c !== b) assert.ok(!JSON.stringify(m).includes(OTHER));
  for (const [, m] of env.all) if (m.type !== 'welcome') assert.ok(!JSON.stringify(m).includes('secret_token'));
  assert.deepEqual(Object.keys(person(env.players.read(a.player.id))), ['name', 'rank', 'sticker', 'camo']);
});

// --- limits ---

test('limits: names and new players, for one connection and for one address', async (t) => {
  const env = await setup(t);
  const count = (fn) => { let n = 0; while (n < 500 && fn().error !== 'rate') n++; return n; };
  const a = env.join(null);
  assert.equal(count(() => env.ask(a, 'name.check', { name: 'Wren' })), 20);
  env.t += 5;
  assert.equal(count(() => env.ask(a, 'name.check', { name: 'Wren' })), 5, 'it comes back');
  assert.ok(count(() => env.ask(env.join(null), 'name.check', { name: 'Wren' })) <= 80, 'new connections do not help');
  assert.equal(env.ask(env.join(null, '5.6.7.8'), 'name.check', { name: 'Wren' }).free, true, 'another address');
  assert.equal(count(() => env.ask(env.join(null, '9.9.9.9'), 'player.create')), 20);
  const p = env.make(TOKEN, 'Marten');
  assert.ok(count(() => env.ask(p, 'look.set', { sticker: 'star' })) <= 20);
  assert.equal(env.ask(p, 'player.get').ok, true);
});

test('the limiter forgets the oldest; the address behind the proxy', () => {
  const l = createLimiter(() => 0, 10);
  for (let i = 0; i < 50; i++) l.take(`k${i}`, { burst: 1, per: 1 });
  assert.equal(l.size, 10);
  assert.equal(l.take('k49', { burst: 1, per: 1 }), false);
  const req = (remoteAddress, xff) => ({ socket: { remoteAddress }, headers: xff ? { 'x-forwarded-for': xff } : {} });
  assert.equal(addressOf(req('::ffff:10.0.1.5', '6.6.6.6, 81.2.3.4')), '81.2.3.4', 'the hop the proxy wrote, not what a client sent');
  assert.equal(addressOf(req('81.2.3.4', '6.6.6.6')), '81.2.3.4', 'no proxy: the header says nothing');
  assert.equal(addressOf(req('127.0.0.1')), '127.0.0.1');
  assert.equal(addressOf(req('10.0.1.5', '6.6.6.6, 1.2.3.4:5555')), '1.2.3.4', 'without the port');
  assert.equal(addressOf(req('172.18.0.2', '2001:db8:1:2:aaaa::1')), '2001:db8:1:2');
});

test('a page on another protocol is welcomed with ours, so it reloads, and gets nothing else', async (t) => {
  const env = await setup(t);
  env.make();
  const old = env.join(TOKEN, '1.1.1.1', { v: PROTOCOL_VERSION - 1 });
  assert.deepEqual([old.welcome.protocol, old.welcome.state, old.welcome.player], [PROTOCOL_VERSION, 'maintenance', null]);
  assert.equal(env.ask(old, 'player.get').error, 'server');
});

// --- the real server ---

const level = fixtureLevel();
const serve = (opts = {}) => startServer({ port: 0, opening: false, host: '127.0.0.1', root: ROOT, level, levelName: 'valley_01', seed: 1, log: () => {}, botWait: null, random: () => 0, ...opts });

async function client(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const msgs = [], waiting = new Set();
  ws.on('message', (d) => { msgs.push(JSON.parse(d)); for (const w of waiting) w(); });
  ws.on('error', () => {});
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const next = (pred) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out; got ${msgs.map((m) => m.type)}`)), 5000);
    const look = () => { const i = msgs.findIndex(pred); if (i < 0) return; clearTimeout(timer); waiting.delete(look); resolve(msgs.splice(i, 1)[0]); };
    waiting.add(look);
    look();
  });
  let id = 0;
  return {
    ws, msgs, next,
    say: (m) => ws.send(JSON.stringify(m)),
    hello(extra) { this.say({ type: 'hello', v: PROTOCOL_VERSION, ...extra }); return next((m) => m.type === 'welcome'); },
    ask(what, args) { const n = ++id; this.say({ type: 'ask', id: n, do: what, ...args }); return next((m) => m.type === 'answer' && m.id === n); },
  };
}

test('the real server: a restart keeps the player; the lobby runs next to it', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tanky-server-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const playersFile = path.join(dir, 'players.db');
  const logs = [];
  let server = await serve({ playersFile, log: (l) => logs.push(l) });
  t.after(() => server.close().catch(() => {}));
  const a = await client(server.port);
  const { token } = await a.hello({ journey: 1 });
  await a.ask('player.create', { name: 'Marten' });
  await a.ask('look.set', { sticker: 'bolt' });
  const { player } = await a.ask('loadout.set', { loadout: row('lynx', 'light') });

  // Today's page on the same server: its lobby, its match; an ask means nothing there, also with a journey hello after it.
  const old = await client(server.port);
  assert.equal((await old.hello({ token: 'old_page_token_1' })).state, 'idle');
  old.say({ type: 'ask', id: 1, do: 'player.get' });
  old.say({ type: 'playBot' });
  await old.next((m) => m.type === 'full');
  old.msgs.length = 0;
  assert.notEqual((await old.hello({ token, journey: 1 })).state, 'hub', 'a connection of the lobby stays there');
  assert.ok(!old.msgs.some((m) => m.type === 'answer' || 'player' in m));
  assert.ok(!a.msgs.some((m) => m.type === 'welcome' || m.type === 'snap'), 'and the hangar hears nothing of it');
  a.say({ type: 'leave' });
  a.say({ type: 'play' });
  assert.equal((await a.ask('player.get')).ok, true);
  assert.equal(server.lobby.state, 'playing');
  assert.equal(server.lobby.seats.filter((s) => s.token).length, 1);

  await server.close();
  server = await serve({ playersFile, log: (l) => logs.push(l) });
  const b = await client(server.port);
  assert.deepEqual((await b.hello({ token, journey: 1 })).player, player);
  assert.ok(!logs.join('\n').includes(token));
  assert.equal(fs.readdirSync(path.join(dir, 'backups')).length, 1);
});

test('without a store, or with a file that cannot be opened, the old game runs and the journey says maintenance', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tanky-server-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bad = path.join(dir, 'players.db');
  fs.writeFileSync(bad, 'not a database '.repeat(500));
  for (const playersFile of [null, bad, '/dev/null/players.db']) {
    const logs = [];
    const server = await serve({ playersFile, log: (l) => logs.push(l) });
    try {
      const a = await client(server.port);
      const w = await a.hello({ journey: 1, token: TOKEN });
      assert.deepEqual([w.state, w.player, w.token], ['maintenance', null, TOKEN]);
      assert.equal((await a.ask('player.create')).error, 'server');
      const old = await client(server.port);
      await old.hello();
      old.say({ type: 'playBot' });
      await old.next((m) => m.type === 'full');
      if (playersFile) assert.ok(logs.some((l) => l.includes('THE PLAYER JOURNEY IS OFF')));
    } finally { await server.close(); }
  }
});
