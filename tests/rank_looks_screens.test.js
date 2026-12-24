// The rank figure that grows (#484) on the screens, without a browser: what the hangar, the rewards, J07, the profile and the Tour of Duty show, which pictures
// are asked for, and what an older server leaves out. The data and the server: rank_looks.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STATES } from '../src/journey/debug/states.js';
import { figureView, view as hangarView } from '../src/journey/screens/hangar/model.js';
import { view as profileView, looksOf } from '../src/journey/screens/profile/model.js';
import { view as versusView, picturesOf } from '../src/journey/screens/versus/model.js';
import { lookOfBattle, newLooks, passedStops, picturesAfter, rankView, rewardsView } from '../src/journey/screens/result/model.js';
import { createResultFlow } from '../src/journey/screens/result/flow.js';
import { createStore } from '../src/journey/store.js';
import { createPictures } from '../src/journey/screens/result/pictures.js';

const NOW = Date.now();
const plain = (s) => s.replace(/\u00a0/g, ' ');
const result = (code) => STATES[code].state.results[0];
const lineOf = (code) => { const l = rewardsView(result(code), STATES[code].state.catalog).lines.at(-1); return [l.id, l.label, plain(l.note), l.value, l.tone]; };

test('the hangar: the look of this rank, the insignia of the moment, a fire that dies down; a rank with one look stays as it was', () => {
  const s = STATES.J03z.state, f = figureView(s, NOW);
  assert.deepEqual([f.place, f.is.rank, f.is.look, f.is.sticker, f.is.fire], ['hangar', 3, 2, 'assets/ui/journey/sticker-1.webp', 1]);
  assert.notEqual(figureView({ ...s, player: { ...s.player, sticker: 'wolf' } }, NOW).is.sticker, f.is.sticker, 'it follows at once, also an open change');
  assert.equal(figureView(STATES['J03z-day'].state, NOW).is.fire, 0.3);
  assert.equal(figureView(STATES['J03z-week'].state, NOW).is.fire, 0.15);
  assert.equal(figureView(STATES.J03y.state, NOW).is.fire, 0, 'look 1 has none');
  assert.equal(figureView(STATES.J03b.state, NOW), null);
  assert.match(hangarView(STATES.J03b.state).plain, /figure-commander/);
  assert.equal(figureView({ ...s, player: { ...s.player, counts: undefined } }, NOW).is.look, 1, 'a server from before #484');
});

test('a battle that is not told yet leaves him as he was, and the rewards say what he wears while they are open', () => {
  const s = STATES.J10o.state;
  assert.deepEqual([figureView(s).is.rank, figureView(s).is.look], [3, 2]);
  assert.deepEqual([figureView({ ...s, results: [] }).is.look], [3], 'told: the look of now');
  const up = STATES.J10v.state;
  assert.deepEqual([figureView(up).is.rank, figureView(up).is.look, figureView({ ...up, results: [] }).is.rank, figureView({ ...up, results: [] }).is.look], [3, 3, 4, 1], 'a promotion: the old rank until it is told');
  assert.deepEqual([figureView(up).is.fire, figureView({ ...up, results: [] }).is.fire], [1, 0], 'and with the fire of that battle');
  const during = figureView({ ...s, figure: { rank: 3, look: 3, moment: 'blast' } });
  assert.deepEqual([during.place, during.is.look, during.is.moment, during.is.fire], ['rewards', 3, 'blast', 0]);
  assert.equal(figureView({ ...s, figure: { rank: 3, look: 3, moment: 'stand' } }).is.fire, 1);
});

test('a look in the rewards that is no look says nothing and changes nothing', () => {
  const r = result('J10o'), odd = (over) => ({ ...r, rewards: { ...r.rewards, look: { ...r.rewards.look, ...over } } });
  assert.ok(lookOfBattle(r));
  for (const over of [{ to: 9 }, { to: 1e9 }, { from: 0 }, { from: -3 }, { from: 3, to: 2 }, { to: 2.5 }, { to: '3' }, { next: 0 }, { next: 1.5 }, { next: 'x' }, { next: undefined }, { destroyed: -1 }, { destroyed: NaN }, { rank: 99 }]) {
    const x = odd(over), why = JSON.stringify(over);
    assert.deepEqual([lookOfBattle(x), newLooks(x), picturesAfter(x).figures.length, rewardsView(x).lines.some((l) => l.id === 'look')], [null, [], 0, false], why);
    assert.equal(figureView({ ...STATES.J10o.state, results: [x] }).is.look, 3, `${why}: the hangar shows the look of now`);
  }
});

test('the line under Parts', () => {
  assert.deepEqual(lineOf('J10n'), ['look', 'Destroyed', '1 this battle', '1 to your next look', 'far']);
  assert.deepEqual(lineOf('J10o'), ['look', 'Destroyed', '7 this battle', 'New look!', 'new']);
  assert.deepEqual(lineOf('J10r'), ['look', 'Destroyed', '4 this battle', 'Top look reached', 'far']);
  assert.equal(lineOf('J10a')[0], 'parts', 'a Commander: no line');
  const r = result('J10n'), after = { ...r.rewards.after, rank: 4 };
  assert.equal(rewardsView({ ...r, rewards: { ...r.rewards, after } }).lines.at(-1).value, '', 'a promotion without a new look: the old rank has no next one any more');
  for (const look of [undefined, null, {}, { rank: 3 }, { rank: 7, from: 1, to: 2, destroyed: 1 }]) assert.equal(lookOfBattle({ ...r, rewards: { ...r.rewards, look } }), null);
});

test('several looks come in turn, and only their pictures are asked for', () => {
  assert.deepEqual(newLooks(result('J10s')), [2, 3]);
  assert.deepEqual(newLooks(result('J10n')), []);
  assert.deepEqual(picturesAfter(result('J10n')), { figures: [], burst: [] });
  assert.deepEqual(picturesAfter(result('J10o')).figures.map((f) => f.split('/').pop()), ['figure-corporal-3.webp', 'portrait-corporal-3.webp']);
  assert.ok(picturesAfter(result('J10v')).figures.some((f) => f.endsWith('figure-sergeant.webp')), 'the new rank');
  assert.deepEqual(picturesAfter({ id: 'x' }), { figures: [], burst: [] }, 'a result without rewards');
});

test('J10c: the old figure steps back in the last look he reached', () => {
  assert.deepEqual(rankView(result('J10v'), 4, STATES.J10v.state.catalog).old, { rank: 3, look: 4 });
  assert.deepEqual(rankView(result('J10c'), 6, STATES.J10c.state.catalog).old, { rank: 5, look: 1 }, 'a server from before');
});

test('a rematch keeps a new look for the hangar, also when the battle brought nothing else', () => {
  const r = result('J10o');
  const run = (one) => {
    const state = { conn: 'offline', results: [one], player: null, battle: null, catalog: STATES.J10o.state.catalog }, kept = {}, seen = [];
    const flow = createResultFlow({
      store: { get: () => state, on: () => () => {}, set: (p) => Object.assign(state, p) }, router: { stack: ['versus'], opening: false, onChange: () => () => {} },
      actions: { resultSeen: (id) => seen.push(id) }, storage: { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } }, inBattle: () => true, setTimeout: () => 0,
    });
    flow.rematched(one.id);
    return [state.results.length, seen.length, kept['wolfram.results.later'] ?? null];
  };
  assert.equal(passedStops(r, STATES.J10o.state.catalog), false);
  assert.deepEqual(run(r), [1, 0, JSON.stringify([r.id])]);
  assert.deepEqual(run(result('J10n')), [0, 1, null], 'nothing new: it is seen then');
});

test('J07: both in their own look, insignia and fire, the other one mirrored; an older server gives the figures of before', () => {
  const see = (code) => versusView({ battle: STATES[code].params.battle, player: STATES[code].state.player });
  const v = see('J07g');
  assert.deepEqual([v.me.grown.look, v.me.grown.mirrored, v.foe.grown.look, v.foe.grown.mirrored, v.foe.grown.sides, v.foe.grown.fire], [4, false, 4, true, 'outer', 1]);
  assert.deepEqual(picturesOf(v).filter((f) => f.includes('/figure-')).map((f) => f.split('/').pop()), ['figure-gunner-4.webp', 'figure-demolisher-4.webp']);
  const old = see('J07g-old');
  assert.deepEqual([old.me.grown.look, old.me.grown.fire, old.foe.grown.look], [1, 0, 1]);
  assert.ok(picturesOf(old).some((f) => f.endsWith('figure-gunner.webp')));
  const mixed = see('J07g-mixed');
  assert.equal(mixed.foe.grown, null);
  assert.match(mixed.foe.figure, /figure-commander/);
  assert.deepEqual([see('J07').me.grown, see('J07').foe.grown], [null, null]);
});

test('the profile: this rank\'s count, what is left and the four heads', () => {
  const l = profileView(STATES.J05ao.state).looks;
  assert.deepEqual([l.count, l.who, l.next, l.heads.map((x) => [x.needs, x.state])], [12, 'destroyed as Corporal', '2 to the next', [['start', 'reached'], ['5', 'current'], ['14', 'far'], ['25', 'far']]]);
  assert.equal(looksOf(STATES['J05ao-top'].state.player).next, 'All four reached');
  assert.deepEqual([profileView(STATES.J05d.state).looks, profileView(STATES.J05d.state).grown], [null, null]);
  assert.equal(profileView(STATES.J05ao.state).numbers.find((n) => n.id === 'destroyed').value, 43);
});

test('the pictures of a change are asked for when the result card stands, not while the battle still plays its end, and once', async () => {
  const r = result('J10s'), asked = [], quiet = [], late = [];
  const pictures = createPictures({ load: async (f) => { asked.push(f); }, idle: (fn) => quiet.push(fn) });
  const store = createStore({ initial: { conn: 'online', results: [] } });
  let answer = null;
  const router = { stack: ['hangar'], onChange: () => () => {}, home: async () => {}, dialog: (route) => { router.stack.push(route); return new Promise((done) => { answer = done; }); } };
  const flow = createResultFlow({ store, router, actions: {}, pictures, inBattle: () => true, current: () => r.id, setTimeout: (fn) => late.push(fn) });
  flow.ended(r);
  store.set({ results: [r] });
  await null;
  assert.deepEqual([quiet.length, asked.length], [0, 0], 'the HQ still goes up');
  late.shift()();
  assert.deepEqual([router.stack.at(-1), quiet.length, asked.length], ['result', 1, 0], 'the card stands: at the next quiet moment');
  const ready = pictures(r);
  quiet.shift()();
  await ready;
  const { figures, burst } = picturesAfter(r);
  assert.deepEqual(asked, [...figures, ...burst]);
  assert.equal(pictures(r), ready);
  assert.equal(quiet.length, 0);
  await pictures(result('J10n')); // nothing changed: nothing asked
  assert.equal(quiet.length, 0);
  flow.stop();
});
