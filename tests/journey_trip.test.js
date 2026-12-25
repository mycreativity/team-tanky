// The way from the hangar into a battle and back (#279, src/journey/trip.js), with a made-up link, battle and screens on a clock of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { endTimes } from '../src/ui/battle_end.js';
import { createTrip, STAY_MS, LOST_MS, HORN_MS, QUEUE_MS, BACK_KEY, BACK_MS } from '../src/journey/trip.js';
import { createStore, followLink } from '../src/journey/store.js';
import { createFakeLink } from '../src/journey/debug/fake_link.js';
import { ROOKIE } from '../src/journey/debug/states.js';
import { view as versusView, COMPUTER } from '../src/journey/screens/versus/model.js';

const WON = { id: 'b1', outcome: 'win', reason: 'buildings' }, AFTER = endTimes(WON).leave; // their HQ went up
const ME = { name: 'Marten', rank: 1, sticker: 'anchor', camo: 'woodland' }, FOE = { name: 'Kestrel_77', rank: 4, sticker: 'skull', camo: 'desert' };
const found = (id = 'b1') => ({ battle: id, level: 'valley_01', side: 0, me: ME, foe: FOE });
const tick = () => new Promise((r) => setImmediate(r));

/** A sessionStorage stand-in. */
const memory = (items = {}) => ({ items, getItem: (k) => items[k] ?? null, setItem: (k, v) => { items[k] = String(v); }, removeItem: (k) => { delete items[k]; } });

function setup({ built = false, answers = {}, battle = null, startFails = false, session = null, wall = () => 1e12, fadeMs = 0, meet = null } = {}) {
  const log = [], timers = new Map();
  let t = 0, id = 0;
  const link = createFakeLink(answers);
  let current = null;
  link.leaveBattle = () => { log.push('leaveBattle'); current = null; };
  Object.defineProperty(link, 'battle', { get: () => current, set: (v) => { current = v; } });
  const store = createStore({ initial: { conn: 'online', player: ROOKIE, battle } });
  followLink(store, link, { now: () => t });
  let resolveStart = null;
  const host = {
    built, preload: () => log.push('preload'), progress: () => 0.4,
    start: () => { log.push('start'); if (startFails) return Promise.reject(new Error('no')); if (host.built) return Promise.resolve(); return new Promise((r) => { resolveStart = () => { host.built = true; r(); }; }); },
    enter: () => log.push('enter'), park: () => log.push('park'),
  };
  const dialogs = { search: null, running: null, giveUp: null };
  let route = 'hangar';
  const ui = {
    search: () => { log.push('J06'); route = 'search'; return new Promise((r) => { dialogs.search = r; }); },
    closeSearch: () => { if (dialogs.search) { log.push('J06 closed'); const r = dialogs.search; dialogs.search = null; route = 'hangar'; r(null); } },
    horn: () => log.push('horn'),
    ...(meet && { meet: (b) => { log.push(`pictures ${b.foe.name}`); meet(b); } }),
    versus: (b) => { log.push(`J07 ${b.foe.name}`); route = 'versus'; if (dialogs.search) { const r = dialogs.search; dialogs.search = null; r(null); } },
    home: () => { log.push('home'); route = 'hangar'; },
    running: (b) => { log.push(`J03f ${b.id}`); route = 'running'; return new Promise((r) => { dialogs.running = r; }); },
    closeRunning: () => { if (dialogs.running) { log.push('J03f closed'); const r = dialogs.running; dialogs.running = null; route = 'hangar'; r(null); } },
    giveUp: () => { log.push('question'); return new Promise((r) => { dialogs.giveUp = r; }); },
    say: (what) => log.push(`say ${what}`),
    inHangar: () => route === 'hangar',
    ...(fadeMs && { fade: () => { log.push('fade'); return new Promise((r) => { timers.set(++id, { fn: r, at: t + fadeMs }); }); } }),
    resultUp: () => w9.card,
    lost: (on) => { if (on !== lostOn) log.push(on ? 'J08j' : 'J08j closed'); lostOn = on; },
  };
  let lostOn = false;
  const w9 = { card: false }; // J09 is on the screen
  const trip = createTrip({
    store, link, host, ui, now: () => t, hornMs: HORN_MS, session, wall,
    setTimeout: (fn, ms) => { timers.set(++id, { fn, at: t + ms }); return id; }, clearTimeout: (n) => timers.delete(n),
  });
  const answer = (name, value) => { const r = dialogs[name]; dialogs[name] = null; route = 'hangar'; r(value); };
  const pass = (ms) => { t += ms; for (const [n, x] of [...timers].sort((a, b) => a[1].at - b[1].at)) if (x.at <= t && timers.delete(n)) x.fn(); };
  return { card: (on) => { w9.card = on; }, log, link, store, host, trip, ui, dialogs, answer, pass, finishLoad: () => resolveStart?.(), asked: () => link.asked.map((a) => a.do) };
}

test('a whole battle: J06, the horn, J07 while the level loads, ready, the countdown, the battle on the room\'s playing, the hangar after the result', async () => {
  const w = setup();
  w.trip.search();
  assert.equal(w.trip.phase, 'searching');
  assert.deepEqual(w.link.asked[0], { do: 'search.start', args: { vs: 'any' } });
  w.link.say('found', found()); // the link's own `current`
  w.link.battle = 'b1';
  assert.equal(w.store.get().battle.phase, 'found', 'store.battle is set for the battle (#277 waits on it)');
  assert.ok(w.log.includes('horn'));
  assert.ok(!w.log.some((l) => l.startsWith('J07')), 'J07 comes after the horn');
  w.pass(HORN_MS);
  assert.ok(w.log.includes('J07 Kestrel_77'));
  assert.ok(!w.log.includes('J06 closed'), 'J07 takes the place of J06: no cancel');
  await tick();
  assert.ok(!w.asked().includes('battle.ready'), 'not ready while the level loads');
  w.finishLoad(); await tick();
  assert.equal(w.asked().filter((d) => d === 'battle.ready').length, 1);
  w.link.say('countdown', { battle: 'b1', ms: 3000 });
  assert.equal(w.store.get().battle.phase, 'countdown');
  assert.ok(!w.log.includes('enter'), 'not on the local clock');
  w.link.say('room', { state: 'playing' });
  assert.ok(w.log.includes('enter'));
  assert.equal(w.trip.phase, 'battle');
  assert.equal(w.store.get().battle.phase, 'running');
  w.link.say('result', WON);
  w.link.battle = null;
  assert.equal(w.store.get().battle, null);
  w.pass(AFTER - 1);
  assert.ok(!w.log.includes('park'));
  w.pass(1);
  assert.deepEqual(w.log.slice(-2), ['park', 'home']);
  assert.equal(w.trip.phase, 'hangar');
  assert.ok(!w.log.some((l) => l.startsWith('J03f')), 'no J03f after a battle that ended');
});

test('Fight the AI (#283): no J06 and no horn, search.start asks for the computer, J07 at once and says it is the computer; the next Into battle searches for anyone again', async () => {
  const w = setup();
  w.trip.search({ vs: 'computer' });
  assert.deepEqual(w.link.asked[0], { do: 'search.start', args: { vs: 'computer' } });
  assert.ok(!w.log.includes('J06'), 'no search to pretend');
  assert.equal(w.store.get().search ?? null, null);
  w.link.say('found', found());
  assert.ok(!w.log.includes('horn'));
  assert.ok(w.log.includes('J07 Kestrel_77'), 'J07 at once');
  assert.equal(w.trip.battle.vs, 'computer');
  assert.equal(versusView({ battle: w.trip.battle, player: ROOKIE }).foe.rank, COMPUTER);
  w.finishLoad(); await tick();
  w.link.say('room', { state: 'playing' });
  assert.equal(w.trip.phase, 'battle');
  w.link.say('result', WON);
  w.pass(AFTER);
  assert.equal(w.trip.phase, 'hangar');
  w.trip.search();
  assert.deepEqual(w.link.asked.at(-1), { do: 'search.start', args: { vs: 'any' } });
  assert.ok(w.log.includes('J06'));
  w.link.say('found', found('b2'));
  assert.equal(w.trip.battle.vs, undefined, 'a battle found by Into battle says nothing of who it is (#269)');
  assert.equal(versusView({ battle: w.trip.battle, player: ROOKIE }).foe.rank, 'Sergeant'); // rank 4
});

test('Fight the AI while every place is taken (BATTLE_CAP): after QUEUE_MS J06 shows, with Cancel; a found then goes to J07 without the horn', async () => {
  const w = setup();
  w.trip.search({ vs: 'computer' });
  w.pass(QUEUE_MS - 1);
  assert.ok(!w.log.includes('J06'), 'not for the moment the server needs');
  w.pass(1);
  assert.ok(w.log.includes('J06'), 'waiting for a place: J06 says so');
  w.link.say('found', found());
  assert.ok(!w.log.includes('horn'));
  assert.ok(w.log.includes('J07 Kestrel_77'));
  assert.equal(w.trip.battle.vs, 'computer');
  // and Cancel while waiting
  const v = setup();
  v.trip.search({ vs: 'computer' });
  v.pass(QUEUE_MS);
  v.answer('search', 'cancel');
  await tick();
  assert.equal(v.trip.phase, 'hangar');
  assert.ok(v.asked().includes('search.stop'));
});

test('a slow page: the room starts before the level is there, the battle comes on screen when it is', async () => {
  const w = setup();
  w.trip.search();
  w.link.say('found', found());
  w.pass(HORN_MS);
  w.link.say('countdown', { battle: 'b1', ms: 3000 });
  w.link.say('room', { state: 'playing' }); // LEVEL_GRACE passed on the server
  assert.ok(!w.log.includes('enter'));
  w.finishLoad(); await tick();
  assert.ok(w.log.includes('enter'));
});

test('the second battle: the level is there, ready at once', async () => {
  const w = setup({ built: true });
  w.trip.search();
  w.link.say('found', found());
  w.pass(HORN_MS);
  await tick(); await tick();
  assert.ok(w.asked().includes('battle.ready'));
  assert.equal(w.trip.progress(), 1);
});

test('Cancel while searching, and back on J06: the hangar at once, search.stop sent, a late found is the server\'s to undo', async () => {
  let stopAnswer;
  const w = setup({ answers: { 'search.stop': () => new Promise((r) => { stopAnswer = r; }) } });
  w.trip.search();
  w.answer('search', 'cancel'); await tick();
  assert.equal(w.trip.phase, 'hangar');
  assert.ok(w.asked().includes('search.stop'));
  assert.equal(w.store.get().search, null);
  w.link.say('found', found()); // came before the server read the stop
  w.pass(HORN_MS * 2);
  assert.ok(!w.log.some((l) => l.startsWith('J07')));
  stopAnswer({ ok: true }); await tick();
  assert.equal(w.store.get().battle, null);
  w.trip.search(); // and the hangar works: a new search
  assert.equal(w.trip.phase, 'searching');
});

test('Cancel in the second of the horn: no J07, the hangar', async () => {
  const w = setup();
  w.trip.search();
  w.link.say('found', found());
  w.answer('search', null); await tick(); // back
  w.pass(HORN_MS);
  assert.ok(!w.log.some((l) => l.startsWith('J07')));
  assert.equal(w.trip.phase, 'hangar');
  assert.equal(w.store.get().battle, null);
  assert.ok(w.asked().includes('search.stop'));
});

test('a stop that comes too late (the countdown runs): into the battle after all', async () => {
  const w = setup({ answers: { 'search.stop': () => ({ ok: false, error: 'started' }) } });
  w.trip.search();
  w.link.say('found', found());
  w.answer('search', 'cancel'); await tick(); await tick();
  assert.equal(w.trip.phase, 'found');
  assert.ok(w.log.includes('J07 Kestrel_77'));
});

test('the other one left before the countdown: J06 again, the search goes on', async () => {
  const w = setup();
  w.trip.search();
  w.link.say('found', found());
  w.pass(HORN_MS);
  w.link.say('search', { state: 'searching', elapsed: 9 });
  assert.equal(w.trip.phase, 'searching');
  assert.equal(w.store.get().battle, null);
  assert.equal(w.log.filter((l) => l === 'J06').length, 2);
  w.finishLoad(); await tick();
  assert.ok(!w.asked().includes('battle.ready'), 'the old battle\'s level finished: nothing');
  assert.ok(!w.log.includes('enter'));
});

test('a search that stops by itself (another device, the server going down): the hangar without a word', () => {
  const w = setup();
  w.trip.search();
  w.link.say('search', { state: 'stopped' });
  assert.equal(w.trip.phase, 'hangar');
  assert.ok(w.log.includes('J06 closed'));
  assert.ok(!w.log.some((l) => l.startsWith('say')));
});

test('Into battle while a battle runs: J03f; Back to battle takes the seat, J07 while the first level loads, the battle on playing', async () => {
  const running = { id: 'b9', level: 'valley_01', side: 1, foe: FOE, elapsed: 120 };
  const w = setup({ answers: { 'search.start': () => ({ ok: false, error: 'in-battle', battle: running }) } });
  w.trip.search(); await tick();
  assert.equal(w.trip.phase, 'hangar');
  assert.ok(w.log.includes('J03f b9'));
  w.answer('running', 'back'); await tick(); await tick();
  assert.deepEqual(w.link.asked.at(-1), { do: 'battle.back', args: { battle: 'b9' } });
  assert.ok(w.log.includes('J07 Kestrel_77'));
  w.link.say('room', { state: 'playing' });
  assert.ok(!w.log.includes('enter'));
  w.finishLoad(); await tick();
  assert.ok(w.log.includes('enter'));
  assert.ok(!w.asked().includes('battle.ready'));
});

test('opening the app while a battle runs: J03f from the welcome; Give up asks first; no keeps J03f', async () => {
  const w = setup({ built: true });
  w.link.say('welcome', { state: 'hub', player: ROOKIE, battle: { id: 'b9', level: 'valley_01', side: 0, foe: FOE, elapsed: 10 }, results: [] });
  assert.ok(w.log.includes('J03f b9'));
  w.answer('running', 'giveup'); await tick();
  assert.ok(w.log.includes('question'));
  w.answer('giveUp', false); await tick(); await tick();
  assert.equal(w.log.filter((l) => l === 'J03f b9').length, 2, 'no: J03f again');
  w.answer('running', 'giveup'); await tick();
  w.answer('giveUp', true); await tick(); await tick();
  assert.deepEqual(w.link.asked.at(-1), { do: 'battle.giveUp', args: { battle: 'b9' } });
  w.link.say('result', { id: 'b9', outcome: 'loss', reason: 'left' });
  assert.equal(w.store.get().battle, null);
  assert.equal(w.log.filter((l) => l === 'J03f b9').length, 2);
});

test('J03f closed with back stays closed until the next welcome; a battle that ended meanwhile closes it', async () => {
  const w = setup({ built: true });
  const welcome = (battle) => w.link.say('welcome', { state: 'hub', player: ROOKIE, battle, results: [] });
  welcome({ id: 'b9', level: 'valley_01', side: 0, foe: FOE, elapsed: 10 });
  w.answer('running', null); await tick();
  w.store.set({ conn: 'offline' }); w.store.set({ conn: 'online' });
  assert.equal(w.log.filter((l) => l === 'J03f b9').length, 1);
  welcome({ id: 'b9', level: 'valley_01', side: 0, foe: FOE, elapsed: 30 });
  assert.equal(w.log.filter((l) => l === 'J03f b9').length, 2);
  w.link.say('result', { id: 'b9', outcome: 'loss' });
  assert.ok(w.log.includes('J03f closed'));
});

test('Back to battle after it ended: the hangar, and it says so', async () => {
  const w = setup({ built: true, answers: { 'battle.back': () => ({ ok: false, error: 'over' }) } });
  w.link.say('welcome', { state: 'hub', player: ROOKIE, battle: { id: 'b9', level: 'valley_01', side: 0, foe: FOE, elapsed: 10 }, results: [] });
  w.answer('running', 'back'); await tick(); await tick();
  assert.equal(w.trip.phase, 'hangar');
  assert.ok(w.log.includes('say over'));
  assert.equal(w.store.get().battle, null);
});

test('a lost connection in a battle: the hangar after LOST_MS, the seat kept; J03f when it is back; a short break changes nothing', async () => {
  const w = setup({ built: true });
  w.trip.search();
  w.link.say('found', found()); w.link.battle = 'b1';
  w.pass(HORN_MS); await tick(); await tick();
  w.link.say('room', { state: 'playing' });
  w.store.set({ conn: 'connecting' });
  w.pass(LOST_MS - 1);
  w.store.set({ conn: 'online' }); // back in time
  w.pass(10);
  assert.equal(w.trip.phase, 'battle');
  w.link.say('welcome', { state: 'hub', player: ROOKIE, battle: { id: 'b1', level: 'valley_01', side: 0, foe: FOE, elapsed: 70 }, results: [] });
  assert.equal(w.trip.phase, 'battle', 'a welcome of a reconnect in the battle opens no J03f');
  assert.ok(!w.log.some((l) => l.startsWith('J03f')));
  w.store.set({ conn: 'offline' });
  w.pass(LOST_MS);
  assert.equal(w.trip.phase, 'hangar');
  assert.ok(w.log.includes('leaveBattle'));
  assert.ok(w.log.includes('park'));
  assert.ok(!w.asked().includes('battle.giveUp'), 'the seat is not given up');
  assert.ok(!w.log.some((l) => l.startsWith('J03f')), 'not while offline');
  w.link.say('welcome', { state: 'hub', player: ROOKIE, battle: { id: 'b1', level: 'valley_01', side: 0, foe: FOE, elapsed: 140 }, results: [] });
  assert.ok(w.log.includes('J03f b1'));
});

test('the button of J08j: the hangar now', async () => {
  const w = setup({ built: true });
  w.trip.search();
  w.link.say('found', found());
  w.pass(HORN_MS); await tick(); await tick();
  w.link.say('room', { state: 'playing' });
  w.trip.away();
  assert.equal(w.trip.phase, 'hangar');
  assert.ok(w.log.includes('leaveBattle'));
});

test('a battle that ended while the page was away: back to the hangar, no resume of a dead battle', async () => {
  const w = setup({ built: true });
  w.trip.search();
  w.link.say('found', found());
  w.pass(HORN_MS); await tick(); await tick();
  w.link.say('room', { state: 'playing' });
  w.link.say('welcome', { state: 'hub', player: ROOKIE, battle: null, results: [{ id: 'b1', outcome: 'loss' }] });
  w.pass(0);
  assert.equal(w.trip.phase, 'hangar');
  assert.ok(w.log.includes('leaveBattle'));
});

test('a page that opens in J07 (a reload during the countdown) goes on with it', async () => {
  const w = setup({ built: true, battle: { id: 'b1', level: 'valley_01', side: 0, me: ME, foe: FOE, phase: 'countdown', endsAt: 2000 } });
  assert.equal(w.trip.phase, 'found');
  assert.ok(w.log.includes('J07 Kestrel_77'));
  assert.ok(!w.log.includes('horn'));
});

test('a level that cannot be loaded: the hangar, a word, the found stopped', async () => {
  const w = setup({ startFails: true });
  w.trip.search();
  w.link.say('found', found());
  w.pass(HORN_MS); await tick(); await tick();
  assert.equal(w.trip.phase, 'hangar');
  assert.ok(w.log.includes('say load'));
  assert.ok(w.asked().includes('search.stop'));
});

test('a page whose welcome came before the trip was made (opening the app in a battle): J03f at once', () => {
  const w = setup({ built: true, battle: { id: 'b9', level: 'valley_01', side: 1, foe: FOE, elapsed: 10, phase: 'running' } });
  assert.ok(w.log.includes('J03f b9'));
});

test('J03f does not come back over its own give-up question, whatever the router says meanwhile', async () => {
  const w = setup({ built: true });
  w.link.say('welcome', { state: 'hub', player: ROOKIE, battle: { id: 'b9', level: 'valley_01', side: 0, foe: FOE, elapsed: 10 }, results: [] });
  w.answer('running', 'giveup'); await tick();
  w.trip.check(); w.store.set({ conn: 'offline' }); w.store.set({ conn: 'online' });
  assert.equal(w.log.filter((l) => l === 'J03f b9').length, 1);
  assert.ok(w.log.includes('question'));
});

test('a battle on another level than the page has built (#500): it reloads once J07 is up, marked to come straight back, and says ready only on the new page', async () => {
  const kept = new Map(), session = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  const w = setup({ built: true, session, wall: () => 5000 }), reloads = [];
  Object.assign(w.host, { elsewhere: (level) => level !== 'valley_04', reload: () => reloads.push(kept.get(BACK_KEY)) });
  w.trip.search();
  w.link.say('found', { ...found(), level: 'valley_05' });
  w.pass(HORN_MS);
  await tick();
  assert.equal(reloads.length, 1);
  assert.equal(JSON.parse(reloads[0]).id, 'b1', 'marked before the reload');
  assert.ok(!w.log.includes('start') && !w.asked().includes('battle.ready'));
  const same = setup({ built: true });
  Object.assign(same.host, { elsewhere: (level) => level !== 'valley_04', reload: () => reloads.push('again') });
  same.trip.search();
  same.link.say('found', { ...found(), level: 'valley_04' });
  same.pass(HORN_MS);
  assert.ok(same.log.includes('start') && reloads.length === 1);
});

test('that reload waits until J07 is up (#500): a step back in the history, as J06 goes, would cancel it', async () => {
  const w = setup({ built: true }), log = [];
  let up;
  Object.assign(w.host, { elsewhere: () => true, reload: () => log.push('reload') });
  w.ui.versus = () => new Promise((done) => { up = done; });
  w.trip.search();
  w.link.say('found', { ...found(), level: 'valley_05' });
  w.pass(HORN_MS);
  await tick();
  assert.deepEqual(log, [], 'J07 is still on its way');
  up();
  await tick();
  assert.deepEqual(log, ['reload']);
});

test('a reload that stays (a new version) in a battle: straight back after it, no J03f; the mark is used up', async () => {
  const session = memory();
  const w = setup({ built: true, session });
  w.trip.search();
  w.link.say('found', found('b5')); w.pass(HORN_MS); await tick(); await tick();
  w.link.say('room', { state: 'playing' });
  assert.equal(w.trip.phase, 'battle');
  w.trip.mark(); // app.js, just before location.reload()
  assert.equal(JSON.parse(session.items[BACK_KEY]).id, 'b5');
  // the new page
  const v = setup({ built: false, session, battle: { id: 'b5', level: 'valley_01', side: 0, foe: FOE, elapsed: 30, phase: 'running' } });
  assert.ok(!v.log.some((l) => l.startsWith('J03f')), 'no question');
  assert.deepEqual(v.link.asked.at(-1), { do: 'battle.back', args: { battle: 'b5' } });
  assert.equal(session.items[BACK_KEY], undefined, 'used up');
  await tick();
  assert.ok(v.log.includes('J07 Kestrel_77'), 'J07 while the level loads, as after J03f');
});

test('the mark counts only for the same battle and for BACK_MS; closing the app (no mark) gives J03f', () => {
  const running = { id: 'b5', level: 'valley_01', side: 0, foe: FOE, elapsed: 30, phase: 'running' };
  const old = setup({ built: true, session: memory({ [BACK_KEY]: JSON.stringify({ id: 'b5', at: 1e12 - BACK_MS }) }), battle: running });
  assert.ok(old.log.includes('J03f b5'), 'too old');
  const other = setup({ built: true, session: memory({ [BACK_KEY]: JSON.stringify({ id: 'b4', at: 1e12 }) }), battle: running });
  assert.ok(other.log.includes('J03f b5'), 'another battle');
  const none = setup({ built: true, session: memory(), battle: running });
  assert.ok(none.log.includes('J03f b5'));
  const kept = memory();
  const hangar = setup({ built: true, session: kept });
  hangar.trip.mark();
  assert.equal(kept.items[BACK_KEY], undefined, 'nothing to mark in the hangar');
});

test('the connection lost while J07 shows: J08j over it; back by itself it goes away and the battle comes', async () => {
  const w = setup();
  w.trip.search();
  w.link.say('found', found()); w.pass(HORN_MS);
  w.store.set({ conn: 'offline' });
  assert.ok(w.log.includes('J08j'));
  w.store.set({ conn: 'online' });
  assert.equal(w.log.at(-1), 'J08j closed');
  w.finishLoad(); await tick();
  w.link.say('room', { state: 'playing' });
  assert.equal(w.trip.phase, 'battle');
  assert.equal(w.log.filter((l) => l === 'J08j').length, 1);
});

test('J08j over J07: its button (or its time limit) leads to the hangar; the seat stays, J03f takes it up once the battle runs', async () => {
  const w = setup();
  w.trip.search();
  w.link.say('found', found()); w.pass(HORN_MS);
  w.store.set({ conn: 'offline' });
  w.trip.away(); // the button, or LIMIT_MS in ui/lost_connection.js
  assert.equal(w.trip.phase, 'hangar');
  assert.ok(w.log.includes('leaveBattle') && w.log.includes('home') && w.log.at(-1) !== 'J08j');
  assert.ok(w.log.includes('J08j closed'));
  w.finishLoad(); await tick();
  assert.ok(!w.asked().includes('battle.ready'), 'a level that finishes later changes nothing');
  w.link.say('welcome', { state: 'hub', player: ROOKIE, battle: { id: 'b1', level: 'valley_01', side: 0, foe: FOE, elapsed: 4 }, results: [] }); // the server started it after LEVEL_GRACE
  assert.ok(w.log.includes('J03f b1'));
});

test('J06 and the hangar know no J08j of their own (the strip says it there)', () => {
  const w = setup();
  w.trip.search();
  w.store.set({ conn: 'offline' });
  assert.ok(!w.log.includes('J08j'));
  w.trip.away();
  assert.equal(w.trip.phase, 'searching', 'away() is only for J07 and the battle');
});

test('#355: the battle stays while the HQ goes up: until the record comes any HQ may be going up; a draw on the clock goes sooner, counted from the end', async () => {
  const start = async () => {
    const w = setup({ built: true });
    w.trip.search();
    w.link.say('found', found());
    w.link.battle = 'b1';
    w.pass(HORN_MS); await tick();
    w.link.say('room', { state: 'playing' });
    assert.equal(w.trip.phase, 'battle');
    w.link.say('room', { state: 'ended' }); // the room says it first
    return w;
  };
  const draw = { id: 'b1', outcome: 'draw', reason: 'time' }, left = { id: 'b1', outcome: 'win', reason: 'left' };
  for (const r of [WON, draw, left]) {
    const w = await start();
    w.pass(400);
    assert.equal(w.trip.phase, 'over');
    w.link.say('result', r);
    w.pass(endTimes(r).leave - 401);
    assert.equal(w.trip.phase, 'over', r.reason);
    w.pass(1);
    assert.equal(w.trip.phase, 'hangar', r.reason);
  }
  const slow = await start(); // the record comes later than a draw would have stayed
  slow.pass(5000);
  assert.equal(slow.trip.phase, 'over');
  slow.link.say('result', draw);
  slow.pass(0);
  assert.equal(slow.trip.phase, 'hangar');
  const none = await start(); // it never comes
  none.pass(AFTER);
  assert.equal(none.trip.phase, 'hangar');
});

test('the result\'s Continue (#281): done() goes to the hangar at once, the end timer is cleared; outside the end it does nothing', async () => {
  const w = setup({ built: true });
  w.trip.done();
  assert.equal(w.trip.phase, 'hangar');
  assert.ok(!w.log.includes('park'), 'in the hangar: nothing');
  w.trip.search();
  w.link.say('found', found());
  w.link.battle = 'b1';
  w.pass(HORN_MS); await tick();
  w.link.say('countdown', { battle: 'b1', ms: 3000 });
  w.link.say('room', { state: 'playing' });
  assert.equal(w.trip.phase, 'battle');
  w.trip.done();
  assert.equal(w.trip.phase, 'battle', 'in the battle: nothing');
  w.link.say('result', WON);
  w.link.battle = null;
  w.pass(1000);
  w.trip.done();
  assert.deepEqual(w.log.slice(-2), ['park', 'home']);
  assert.equal(w.trip.phase, 'hangar');
  const homes = w.log.filter((l) => l === 'home').length;
  w.pass(AFTER);
  assert.equal(w.log.filter((l) => l === 'home').length, homes, 'the end timer does not go home a second time');
});

test('Cancel during the fade after the horn (found + 1100 ms) still counts: the hangar, search.stop, no level loading', async () => {
  const w = setup({ fadeMs: 300 });
  w.trip.search();
  w.link.say('found', found());
  w.pass(HORN_MS);
  assert.ok(w.log.includes('fade') && !w.log.some((l) => l.startsWith('J07')), 'J06 fades, J07 not yet');
  assert.ok(!w.log.includes('start'), 'the level waits for the fade');
  w.pass(1100 - HORN_MS);
  w.answer('search', 'cancel'); await tick();
  assert.equal(w.trip.phase, 'hangar');
  assert.equal(w.asked().at(-1), 'search.stop');
  assert.equal(w.store.get().battle, null, 'no seat');
  w.pass(300); await tick();
  assert.ok(!w.log.some((l) => l.startsWith('J07')) && !w.log.includes('start'), 'the fade ending changes nothing');
});

test('after the fade: J07, then the level loads', async () => {
  const w = setup({ fadeMs: 300 });
  w.trip.search();
  w.link.say('found', found());
  w.pass(HORN_MS); w.pass(300); await tick();
  assert.ok(w.log.includes('J07 Kestrel_77'));
  assert.ok(w.log.indexOf('start') > w.log.indexOf('J07 Kestrel_77'));
});

test('Fight the AI sends the difficulty picked (#302); an unknown one and a search for anyone send none', async () => {
  for (const [args, want] of [[{ vs: 'computer', difficulty: 'hard' }, { vs: 'computer', difficulty: 'hard' }], [{ vs: 'computer', difficulty: 'easy' }, { vs: 'computer', difficulty: 'easy' }],
    [{ vs: 'computer', difficulty: 'brutal' }, { vs: 'computer' }], [{ vs: 'any', difficulty: 'hard' }, { vs: 'any' }]]) {
    const w = setup();
    w.trip.search(args);
    assert.deepEqual(w.link.asked[0], { do: 'search.start', args: want });
  }
});

test('a rematch (#354): from the battle that just ended, or from the hangar, straight into J07b; the computer by choice stays that; one that falls through is the hangar', async () => {
  const again = (id, over = {}) => ({ ...found(id), score: { me: 1, foe: 0, draws: 0 }, rematch: { battle: 'b1', rp: 25, parts: 124, ...over } });
  for (const wait of [0, AFTER + 10]) { // J09 over the battle, or the trip already home with J09 still up
    const w = setup({ built: true });
    w.trip.search();
    w.link.say('found', found());
    w.pass(HORN_MS); await tick();
    w.link.say('room', { state: 'playing' });
    w.link.say('result', WON);
    w.pass(wait);
    w.log.length = 0;
    w.link.say('found', again('b2', { computer: true }));
    await tick();
    assert.deepEqual(w.log.filter((l) => l !== 'preload'), wait ? ['J07 Kestrel_77', 'start'] : ['park', 'J07 Kestrel_77', 'start']);
    assert.equal(w.trip.phase, 'found');
    const v = versusView({ battle: w.trip.battle, player: ROOKIE });
    assert.deepEqual([v.score.me, v.score.foe, v.gain, v.foe.rank], ['1', '0', '+25 RP \u00b7 +124 parts', COMPUTER]);
    w.pass(AFTER + 10);
    assert.equal(w.trip.phase, 'found', 'the old end takes nothing away');
    w.link.say('search', { state: 'stopped', elapsed: 0 });
    assert.equal(w.trip.phase, 'hangar');
    assert.equal(w.store.get().battle, null);
  }
});

/** A battle of `w` that has just ended with `result`. */
async function played(w, result) {
  w.trip.search();
  w.link.say('found', found()); w.link.battle = 'b1';
  w.pass(HORN_MS); await tick();
  w.link.say('room', { state: 'playing' });
  w.link.say('room', { state: 'ended' });
  if (result) w.link.say('result', result);
  w.log.length = 0;
}

test('#454: the battlefield stays behind J09 for as long as it is open, and goes with Continue', async () => {
  for (const result of [WON, { ...WON, outcome: 'loss' }, { ...WON, reason: 'time' }, { id: 'b1', outcome: 'draw', reason: 'time' }, { id: 'b1', outcome: 'draw', reason: 'server' }]) {
    const w = setup({ built: true });
    await played(w, result);
    w.card(true);
    for (let i = 0; i < 300; i++) w.pass(STAY_MS); // five minutes
    assert.deepEqual([w.trip.phase, w.log], ['over', []], JSON.stringify(result));
    w.card(false);
    w.trip.done();
    assert.deepEqual([w.trip.phase, w.log], ['hangar', ['park', 'home']]);
    for (let i = 0; i < 5; i++) w.pass(STAY_MS);
    assert.deepEqual(w.log, ['park', 'home'], 'once');
  }
});

test('#454: a battlefield without J09 is never where it ends (#361): no result, one that cannot open, or one that is gone', async () => {
  const none = setup({ built: true });
  await played(none, null); // the push never comes
  none.pass(AFTER);
  assert.deepEqual([none.trip.phase, none.log], ['hangar', ['park', 'home']]);
  const gone = setup({ built: true });
  await played(gone, WON);
  gone.card(true);
  gone.pass(AFTER); gone.pass(STAY_MS);
  gone.card(false); gone.pass(STAY_MS); // back on J09: it is away for a moment and put back
  gone.card(true); gone.pass(STAY_MS);
  assert.equal(gone.trip.phase, 'over', 'put back: it stays');
  gone.card(false); gone.pass(STAY_MS); gone.pass(STAY_MS);
  assert.deepEqual([gone.trip.phase, gone.log], ['hangar', ['park', 'home']], 'gone for good');
});

test('J07\'s pictures (#456) are asked for at the found, before the horn ends; nothing waits for them, also when that fails', async () => {
  for (const meet of [() => new Promise(() => {}), () => { throw new Error('no'); }]) {
    const w = setup({ meet });
    w.trip.search();
    w.link.say('found', found());
    assert.ok(w.log.includes('pictures Kestrel_77') && w.log.includes('horn') && !w.log.includes('J07 Kestrel_77'), w.log.join());
    w.pass(HORN_MS);
    assert.deepEqual(w.log.filter((l) => l !== 'J06 closed').slice(-2), ['J07 Kestrel_77', 'start']);
  }
});
