// #480: what the owner switches and a player sees: closed, a message, units that are off, Fight the AI, the oldest version. The server's side
// with a clock of its own; the words of the screens; and that a battle that runs notices nothing.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_SWITCH, createControls } from '../server/controls.js';
import { createSwitches } from '../server/switches.js';
import { createJourney } from '../server/journey/index.js';
import { createPlayers } from '../server/journey/players.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { createBot } from '../src/sim/bot.js';
import { mulberry32 } from '../src/sim/rng.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { NONE, dismiss, messageOf, openLine, wallOf } from '../src/journey/switches.js';
import { closedView } from '../src/journey/screens/loading/model.js';
import { view as hangarView, tap as hangarTap } from '../src/journey/screens/hangar/model.js';
import { view as loadoutView, tap as loadoutTap } from '../src/journey/screens/loadout/model.js';
import { inWords } from '../src/journey/screens/loadout/put.js';
import { view as unitView } from '../src/journey/screens/unit/model.js';
import { view as lookView } from '../src/journey/screens/look/model.js';
import { pageAt, pageView, pagesOf, plan } from '../src/journey/screens/road/model.js';
import { rowsOf } from '../src/journey/screens/settings/model.js';
import { STATES } from '../src/journey/debug/states.js';
import { createStore, followLink } from '../src/journey/store.js';
import { controlText } from '../src/admin/audit_page.js';
import { messageLine, olderThan } from '../src/admin/controls_page.js';
import { testDb } from './helpers/db.js';
import { hqMatch } from './helpers/hq.js';

const NOW = Date.UTC(2026, 11, 24, 12), HOUR = 3600000;

// --- the values ---

test('the owner sets it: checked, kept as it is known, and never every unit of a new player off', async (t) => {
  const db = await testDb(t), c = createControls({ db, start: { ...NO_SWITCH }, apply() {}, first: () => ['light', 'buggy'] });
  const set = async (s) => { const out = await db.transaction(() => c.set({ set: s }, { db, now: () => NOW })); out.after?.(); return out.error ?? null; };
  assert.equal(await set({ closed: { at: NOW + HOUR, more: 1 } }), null);
  assert.deepEqual(c.values.closed, { at: NOW + HOUR });
  assert.equal(await set({ closed: { at: NOW + HOUR } }), 'nothing is changed');
  assert.equal(await set({ closed: null }), null);
  assert.equal(await set({ message: { text: ' Hello ', until: NOW + HOUR } }), null);
  assert.deepEqual(c.values.message, { id: NOW, text: 'Hello', from: null, until: NOW + HOUR });
  assert.match(await set({ message: { text: 'Late', until: NOW - 1 } }), /over already/);
  for (const wrong of [{ message: { text: '' } }, { message: { text: 'x'.repeat(121) } }, { message: { text: 'x', from: 5, until: 4 } }, { off: ['tank'] }, { off: ['light', 'light'] }, { ai: 1 }, { oldest: 'x' }, { closed: true }]) assert.ok(await set(wrong), JSON.stringify(wrong));
  assert.match(await set({ off: ['light', 'buggy', 'heavy'] }), /leave one/);
  assert.equal(await set({ off: ['light', 'heavy'] }), null);
  assert.deepEqual(c.values.off, ['heavy', 'light']);
  assert.match(await set({ oldest: 'abcdef0' }), /not known/);
  await db.query("INSERT INTO releases (id, at) VALUES ('abcdef0', $1)", [new Date(NOW)]);
  assert.equal(await set({ oldest: 'abcdef0' }), null);
});

test('a message comes and goes by the clock of the server, and a time that has passed is not said', async () => {
  let at = NOW, heard = 0;
  const s = createSwitches({ now: () => at, changed: () => { heard++; } });
  s.use({ message: { id: 1, text: 'Hi', from: NOW + 40, until: NOW + 80 }, closed: { at: NOW + 80 } });
  assert.deepEqual([heard, s.view().message, s.view().closed, s.closed], [1, null, { at: NOW + 80 }, true]);
  s.use({ message: { id: 1, text: 'Hi', from: NOW + 40, until: NOW + 80 }, closed: { at: NOW + 80 }, cap: 5 });
  assert.equal(heard, 1, 'another switch: no word to the pages');
  at = NOW + 41;
  assert.deepEqual(s.view().message, { id: 1, text: 'Hi' });
  await new Promise((r) => setTimeout(r, 70));
  assert.ok(heard >= 2, 'the timer told the pages');
  at = NOW + 81;
  assert.deepEqual([s.view().message, s.view().closed, s.closed], [null, { at: null }, true], 'it stays closed until the owner opens it');
  s.close();
});

test('too old: by the table, never what the server hands out itself, and nobody when it cannot be told', async (t) => {
  const db = await testDb(t);
  await db.query("INSERT INTO releases (id, at, app) VALUES ('aaaaaaa', $1, 'app 1111111'), ('bbbbbbb', $2, 'app 2222222'), ('ccccccc', $3, 'app 2222222')", [1, 2, 3].map((n) => new Date(NOW + n * HOUR)));
  const s = createSwitches({ db, release: 'ddddddd', app: async () => 'app 9999999' });
  assert.equal(await s.tooOld('aaaaaaa'), false, 'no oldest version');
  s.use({ oldest: 'ccccccc' });
  const old = async (v) => s.tooOld(v);
  for (const v of ['aaaaaaa', 'bbbbbbb', 'app 1111111', '1234567', undefined]) assert.equal(await old(v), true, String(v));
  for (const v of ['ccccccc', 'app 2222222', 'ddddddd', 'app 9999999', 'dev', '']) assert.equal(await old(v), false, String(v));
  s.use({ oldest: 'bbbbbbb' });
  assert.equal(await old('bbbbbbb'), false);
  s.close();
  const down = createSwitches({ db: { query: async () => { throw new Error('gone'); } } });
  down.use({ oldest: 'ccccccc' });
  assert.equal(await down.tooOld('aaaaaaa'), false);
  down.close();
});

// --- the game ---

async function world(t) {
  const db = await testDb(t), level = fixtureLevel(), nav = buildNavGrid(level), env = { t: 0, made: [] };
  await db.query("INSERT INTO releases (id, at) VALUES ('aaaaaaa', $1), ('bbbbbbb', $2)", [new Date(NOW), new Date(NOW + HOUR)]);
  const switches = env.switches = createSwitches({ db, now: () => NOW, changed: () => journey.switched() });
  const journey = env.journey = createJourney({ players: createPlayers(db), switches, log: () => {}, now: () => env.t, random: mulberry32(1), send: (c, m) => { c.got.push(JSON.parse(JSON.stringify(m))); return true; },
    battles: { createMatch: (lvl, o) => { env.made.push(o); return hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1 }); }, createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01' } });
  t.after(() => switches.close());
  let n = 0;
  env.say = async (c, m) => { journey.take(c, JSON.stringify(m), c.address); await journey.settled(); };
  env.ask = async (c, what, args = {}) => { const id = ++n; await env.say(c, { type: 'ask', id, do: what, ...args }); return c.got.find((m) => m.type === 'answer' && m.id === id); };
  env.join = async (name, more = { app: 'bbbbbbb' }) => {
    const c = { got: [], address: `10.0.0.${++n}` };
    await env.say(c, { type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: `secret_token_of_${name}`.padEnd(24, 'x'), ...more });
    c.welcome = c.got.at(-1);
    if (!c.welcome.player) { await env.ask(c, 'player.create', { name }); await env.ask(c, 'setup.done', { what: 'look' }); }
    return c;
  };
  env.use = async (v) => { switches.use(v); await journey.settled(); };
  env.pass = async (s) => { for (const end = env.t + s; env.t < end;) { env.t += 0.25; journey.battles.tick(); await journey.settled(); } };
  env.fight = async (a, b) => { for (const c of [a, b]) await env.ask(c, 'search.start', { vs: 'any' }); const { battle } = last(a, 'found'); for (const c of [a, b]) await env.ask(c, 'battle.ready', { battle }); await env.pass(8); return battle; };
  env.win = async (battle, winner = 0) => { const m = journey.battles; m.battles.find((b) => b.id === battle).lobby.match.result = { winner, reason: 'base' }; m.step(); await journey.settled(); await env.pass(1); };
  return env;
}
const last = (c, type) => c.got.findLast((m) => m.type === type);
const count = (c, type) => c.got.filter((m) => m.type === type).length;

test('closed: who searches stops, who was found goes back, a battle runs on and hears of it afterwards', async (t) => {
  const env = await world(t), [a, b, c, d, e] = [await env.join('Anna'), await env.join('Bobby'), await env.join('Carla'), await env.join('Dirk'), await env.join('Eddy')];
  assert.deepEqual(a.welcome.switches, { closed: null, message: null, off: [], ai: true, old: false });
  const battle = await env.fight(a, b);
  for (const x of [c, d]) await env.ask(x, 'search.start', { vs: 'any' });
  assert.ok(last(c, 'found'));
  await env.ask(e, 'search.start', { vs: 'any' });
  const before = a.got.length;
  await env.use({ closed: { at: NOW + HOUR } });
  for (const x of [c, d, e]) { assert.equal(last(x, 'search').state, 'stopped'); assert.deepEqual(last(x, 'switches').switches.closed, { at: NOW + HOUR }); }
  assert.deepEqual(a.got.slice(before).filter((m) => !['snap', 'full'].includes(m.type)), [], 'no word into a battle');
  assert.equal(env.journey.battles.battles.length, 1);
  assert.equal((await env.ask(e, 'search.start', { vs: 'any' })).error, 'closed');
  assert.equal((await env.ask(e, 'search.start', { vs: 'computer' })).error, 'closed');
  assert.deepEqual((await env.ask(e, 'switches.get')).switches.closed, { at: NOW + HOUR });
  await env.win(battle);
  assert.ok(last(a, 'result') && last(b, 'result'), 'played to its end');
  assert.deepEqual([last(a, 'switches')?.switches.closed, last(b, 'switches')?.switches.closed], [{ at: NOW + HOUR }, { at: NOW + HOUR }]);
  assert.equal((await env.ask(a, 'rematch.want', { battle })).error, 'over', 'no rematch');
  await env.use({});
  assert.equal(last(e, 'switches').switches.closed, null);
  assert.equal((await env.ask(e, 'search.start', { vs: 'any' })).ok, true);
});

test('friends: closed, no challenge and no yes to one', async (t) => {
  const env = await world(t), [a, b] = [await env.join('Anna'), await env.join('Bobby')];
  const { code } = await env.ask(a, 'invite.link');
  await env.use({ closed: { at: null } });
  const opened = await env.ask(b, 'invite.open', { code });
  assert.ok(opened.ok, 'still friends');
  assert.equal(count(a, 'found'), 0);
  const friend = last(b, 'friends')?.friends?.[0] ?? opened.friends?.[0] ?? opened.friend;
  assert.equal((await env.ask(b, 'challenge.send', { friend: friend.id })).error, 'closed');
  assert.equal((await env.ask(b, 'challenge.answer', { friend: friend.id, yes: true })).error, 'closed');
});

test('Fight the AI off: nobody finds the computer by choice; who finds nobody still does', async (t) => {
  const env = await world(t), a = await env.join('Anna');
  await env.use({ ai: false });
  assert.equal((await env.ask(a, 'search.start', { vs: 'computer' })).error, 'ai-off');
  assert.equal((await env.ask(a, 'search.start', { vs: 'any' })).ok, true);
  await env.pass(26);
  assert.ok(last(a, 'found'));
});

test('a unit that is off is in no new battle, of a player or the computer; the player keeps it and its place', async (t) => {
  const env = await world(t), a = await env.join('Anna');
  await env.use({ off: ['light', 'buggy'] });
  await env.ask(a, 'search.start', { vs: 'computer' });
  const { battle } = last(a, 'found');
  await env.ask(a, 'battle.ready', { battle }); await env.pass(8);
  const { loadouts } = env.made.at(-1);
  assert.equal(loadouts.length, 2);
  for (const l of loadouts) { assert.ok(l.length > 0); assert.ok(!l.includes('light') && !l.includes('buggy'), String(l)); }
  const { player } = await env.ask(a, 'player.get');
  assert.ok(player.units.includes('light') && player.loadout.includes('light'));
  const out = await env.ask(await env.join('Bobby'), 'loadout.set', { loadout: ['mortar', 'light', null, null, null, null] });
  assert.deepEqual([out.error, out.player.loadout.slice(0, 2)], [undefined, ['mortar', 'light']], 'PUT IN LOADOUT works for it too (#487)');
});

test('too old: told in the welcome, no battle; a page from before is made to get the new files, but not out of a battle', async (t) => {
  const env = await world(t);
  await env.use({ oldest: 'bbbbbbb' });
  const a = await env.join('Anna', { app: 'aaaaaaa' });
  assert.deepEqual([a.welcome.protocol, a.welcome.switches.old], [PROTOCOL_VERSION, true]);
  assert.equal((await env.ask(a, 'search.start', { vs: 'any' })).error, 'old');
  const b = await env.join('Bobby', {});
  assert.equal(b.welcome.protocol, 0);
  const c = await env.join('Carla', { app: '' });
  assert.equal(c.welcome.switches.old, false);
  assert.equal((await env.ask(c, 'app.version', { v: 'aaaaaaa' })).switches.old, true);
  assert.equal((await env.ask(c, 'app.version', { v: 'bbbbbbb' })).switches.old, false);
  await env.use({});
  const d = await env.join('Dirk', {});
  await env.fight(c, d);
  await env.use({ oldest: 'bbbbbbb' });
  const again = await env.join('Dirk', {});
  assert.ok(again.welcome.battle && again.welcome.protocol === PROTOCOL_VERSION, 'its battle first');
});

test('too old while it searches, is found or said yes to a rematch: no battle, whatever its page does', async (t) => {
  const env = await world(t), [a, b, c] = [await env.join('Anna', { app: 'aaaaaaa' }), await env.join('Bobby', { app: 'bbbbbbb' }), await env.join('Carla', { app: 'aaaaaaa' })];
  await env.ask(c, 'search.start', { vs: 'any' });
  await env.use({ oldest: 'bbbbbbb' });
  assert.equal(last(c, 'search').state, 'stopped');
  await env.pass(30);
  assert.equal(count(c, 'found'), 0);
  await env.use({});
  for (const x of [a, b]) await env.ask(x, 'search.start', { vs: 'any' });
  assert.ok(last(a, 'found') && last(b, 'found'));
  await env.use({ oldest: 'bbbbbbb' });
  assert.equal(last(a, 'search').state, 'stopped');
  assert.notEqual(last(b, 'search').state, 'stopped', 'the other one searches on');
  await env.ask(b, 'search.stop');
  await env.use({});
  for (const x of [a, b]) await env.ask(x, 'app.front', { front: true });
  const battle = await env.fight(a, b);
  await env.win(battle);
  assert.equal((await env.ask(a, 'rematch.want', { battle })).ok, true);
  const found = count(a, 'found');
  await env.use({ oldest: 'bbbbbbb' });
  await env.ask(b, 'rematch.want', { battle });
  await env.pass(3);
  assert.equal(last(b, 'rematch').state, 'off');
  assert.equal(count(a, 'found'), found);
});

test('Fight the AI off: a computer battle that was found but has not begun goes back, and is not looked for again', async (t) => {
  const env = await world(t), a = await env.join('Anna');
  await env.ask(a, 'search.start', { vs: 'computer' });
  assert.ok(last(a, 'found'));
  await env.use({ ai: false });
  assert.equal(last(a, 'search').state, 'stopped');
  await env.pass(30);
  assert.equal(count(a, 'found'), 1);
});

test('every unit of a player off after the first rank changed: it plays with its own', async (t) => {
  const env = await world(t), a = await env.join('Anna'), { units } = (await env.ask(a, 'player.get')).player;
  await env.use({ off: units });
  await env.ask(a, 'search.start', { vs: 'computer' });
  await env.ask(a, 'battle.ready', { battle: last(a, 'found').battle }); await env.pass(8);
  const mine = env.made.at(-1).loadouts[0];
  assert.ok(mine.length > 0 && mine.every((k) => units.includes(k)), String(mine));
});

// --- the page ---

test('the words: the time of the player, the day when it is not today, nothing without a time', () => {
  const at = Date.UTC(2026, 11, 24, 21, 15), o = { now: NOW, timeZone: 'Europe/Amsterdam' };
  assert.equal(openLine({ at }, o), 'Open again at about 22:15.');
  assert.equal(openLine({ at }, { ...o, timeZone: 'Europe/London' }), 'Open again at about 21:15.');
  assert.equal(openLine({ at: at + 24 * HOUR }, o), 'Open again on Friday at about 22:15.');
  assert.equal(openLine({ at: null }, o), '');
  assert.equal(closedView({ at }, o).line, 'We are working on the game. Open again at about 22:15.');
  assert.equal(closedView({ at: null }, o).line, 'We are working on the game.');
});

test('what stands in front of the game: J00d only at the start, J00e in the hangar, nothing round a battle', () => {
  const s = (switches, more) => ({ switches: { ...NONE, ...switches }, battle: null, ...more }), closed = { at: null };
  assert.equal(wallOf(s({ closed }), { start: true, free: true }), 'closed');
  assert.equal(wallOf(s({ closed }), { start: false, free: true }), null, 'J03k says it');
  assert.equal(wallOf(s({ old: true }), { start: false, free: true }), 'old');
  assert.equal(wallOf(s({ old: true }), { start: false, free: false }), null);
  assert.equal(wallOf(s({ old: true, closed }, { battle: { id: 'b' } }), { start: true, free: true }), null, 'a battle that runs comes first');
  assert.equal(wallOf({}, { start: true, free: true }), null, 'an older server');
});

test('the message: taken away it stays away, a new one shows', () => {
  const kept = new Map(), storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }, s = (id) => ({ switches: { ...NONE, message: { id, text: 'Hi' } } });
  assert.equal(messageOf(s(1), storage).text, 'Hi');
  dismiss({ id: 1 }, storage);
  assert.equal(messageOf(s(1), storage), null);
  assert.equal(messageOf(s(2), storage).id, 2);
  assert.equal(messageOf(s(1), null).id, 1);
});

test('the hangar: closed, Into battle does nothing; with only units that are off it asks for another first', () => {
  const { state } = STATES.J03k;
  assert.equal(hangarView(state).closed.head, 'Closed for a moment');
  assert.equal(hangarTap(state, 'battle'), null);
  assert.deepEqual(hangarTap(state, 'look'), { open: 'look' });
  const b = STATES.J03b.state, off = (kinds) => ({ ...b, switches: { ...NONE, off: kinds } });
  assert.deepEqual(hangarTap(off(b.player.loadout.filter(Boolean)), 'battle'), { say: 'off', open: 'loadout' });
  assert.deepEqual(hangarTap(off(b.player.loadout.filter(Boolean).slice(1)), 'battle'), { battle: true });
});

test('the loadout and the settings: OFF, its words, and no row for Fight the AI', () => {
  const { state, params } = STATES.J04r, v = loadoutView(state, { chosen: params.chosen });
  assert.deepEqual([v.side.title, v.side.body], ['2 \u00b7 Jackal, off for now', 'Not in new battles. You keep it, and its place.']);
  assert.deepEqual(v.places.filter((p) => p.off).map((p) => p.kind), ['light']);
  assert.ok(!rowsOf('Game', { ai: false }).some((r) => ['ai', 'aiDifficulty'].includes(r.id)));
  assert.ok(rowsOf('Game', {}).some((r) => r.id === 'ai'));
});

test('a unit that is off keeps its page, its stop on the Tour of Duty and its button; the camos for sale do not change (#487)', () => {
  const with_ = (state, off) => ({ ...state, switches: { ...NONE, off } });
  const { state, params } = STATES.J04e, page = (off) => unitView(with_(state, off), { ...params, kind: 'heavy' });
  assert.equal(page(['heavy']).button.mode, 'put');
  assert.deepEqual(page(['heavy']), page([]));
  const road = STATES.J05p.state, stop = () => { const p = plan(road.catalog, road.player), pages = pagesOf(p); return pageView(pages[pageAt(pages, 'commander')], p, road.player, road.catalog.stops); };
  assert.deepEqual([stop().yours, stop().button.put], ['Yours', 'airdefence'], 'the stop is of the player and the ladder alone');
  const sale = STATES.J05r, local = { what: 'camo', inspect: 'patchwork' }, camos = (off) => { const { units, ...v } = lookView(with_(sale.state, off), local); return v; };
  const own = sale.state.player.loadout.filter(Boolean);
  assert.equal(camos(own).sale.mode, 'buy');
  assert.deepEqual(camos(own), camos([]));
  assert.ok(lookView(with_(sale.state, own), local).units.every((u) => u.off), 'its card says OFF');
  assert.equal(inWords(with_(state, []), 'heavy'), 'The Bison is in your loadout.');
  assert.equal(inWords(with_(state, ['heavy']), 'heavy'), 'The Bison is in your loadout, off for now.');
});

test('a unit that is off, with six in the loadout (J04s): its tile and then its place say OFF, and it is saved (#487)', () => {
  const { state } = STATES['J10c-full'], off = { ...state, switches: { ...NONE, off: ['atgm'] } }, local = { pending: 'atgm', put: true };
  const tile = loadoutView(off, local).columns.flatMap((c) => c.tiles).find((x) => x.kind === 'atgm');
  assert.deepEqual([tile.off, tile.selected], [true, true]);
  const r = loadoutTap(off, local, { place: 6 });
  assert.equal(r.loadout[5], 'atgm');
  const after = loadoutView({ ...off, player: { ...off.player, loadout: r.loadout } }, r.local);
  assert.deepEqual(after.places.filter((p) => p.off).map((p) => p.kind), ['atgm']);
});

test('the store follows the welcome and the pushes', () => {
  const on = new Map(), store = createStore();
  followLink(store, { on: (type, fn) => { on.set(type, fn); return () => {}; } });
  on.get('welcome')({ state: 'hub', player: null, switches: { ...NONE, ai: false } });
  assert.equal(store.get().switches.ai, false);
  on.get('switches')({ switches: { ...NONE, closed: { at: 5 } } });
  assert.deepEqual(store.get().switches.closed, { at: 5 });
  on.get('welcome')({ state: 'hub', player: null });
  assert.equal(store.get().switches, NONE);
});

test('the control room: the words of the change log and who would have to update', () => {
  assert.equal(controlText('closed', null), 'open');
  assert.match(controlText('closed', { at: NOW }), /^closed, open again at about/);
  assert.equal(controlText('off', ['light']), 'Jackal');
  assert.equal(controlText('cap', null), 'no limit');
  assert.equal(messageLine(null), 'Nothing is shown now');
  assert.match(messageLine({ text: 'x', from: NOW + HOUR, until: null }, NOW), /^Comes .*until you take it away$/);
  const d = { releases: [{ id: 'b', at: '2026-12-02' }, { id: 'a', at: '2026-12-01' }], versions: [{ id: 'b', at: '2026-12-02', n: 5 }, { id: 'a', at: '2026-12-01', n: 2 }, { id: null, at: null, n: 1 }] };
  assert.deepEqual([olderThan(d, 'b'), olderThan(d, 'a'), olderThan(d, null)], [3, 1, 0]);
});
