// The result and the rewards (#281): every ending's card and line, the numbers as the server sent them, the steps after J09 (two ranks
// give two J10c in order), the count (reduced motion: everything at once; the plate ends on the server's total), and the flow that shows
// each result once, also after the app was closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resultView, lineOf, scoreView, rematchView, rewardsView, stepsOf, passedStops, roadPiece, rankView, looksView, short, clock } from '../src/journey/screens/result/model.js';
import { createResultFlow, ROAD_KEY, REFUND_KEY, SEEN_KEY } from '../src/journey/screens/result/flow.js';
import { createStore, followLink } from '../src/journey/store.js';
import { createActions } from '../src/journey/actions.js';
import { createFakeLink } from '../src/journey/debug/fake_link.js';
import { STICKERS, CAMOS, deedOf } from '../src/journey/data/looks.js';
import { catalogOf, earned } from '../src/journey/data/progress.js';
import { PLAIN, endTimes } from '../src/ui/battle_end.js';
import { STATES } from '../src/journey/debug/states.js';
import { createRouter } from '../src/journey/router.js';
import { createPageHistory } from '../src/platform/page_history.js';
import { browserHistory } from './helpers/browser_history.js';

const POINTS = [0, 40, 100, 350, 600, 900, 2000, 3500, 4500, 5500, 8000, 10000, 12000, 14500, 17000];
const CATALOG = { rev: 1, ranks: POINTS.map((points, i) => ({ id: i + 1, points, units: [], stickers: [], camos: [] })) };
const N = (damage, destroyed, lost, buildingsLost = []) => ({ damage, destroyed, lost, shots: 0, hits: 0, buildingsLost });
const R = (outcome, reason, over = {}) => ({ id: `b-${outcome}-${reason}`, outcome, reason, seconds: 702, me: N(12400, 12, 7), foe: { name: 'Kestrel_77', rank: 4, sticker: 'skull', camo: 'desert', ...N(7900, 7, 12, ['hq', 'extWheeled', 'extTracked']) }, ...over });
const REWARDS = (over = {}) => ({ rp: { result: 20, score: 5 }, parts: 124, damage: 12400, before: { rp: 2215, rank: 7, parts: 1240 }, after: { rp: 2240, rank: 7, parts: 1364 }, ranks: [], units: [], stickers: [], camos: [], ...over });

test('every ending shows the right card and the right line', () => {
  const cases = [
    ['win', 'buildings', 'J09a', 'Victory', 'Their HQ, Wheeled extension and Tracked extension are gone.'],
    ['win', 'time', 'J09a', 'Victory', 'Time is up. You did more damage.'],
    ['win', 'left', 'J09a', 'Victory', 'They left the battle.'],
    ['loss', 'buildings', 'J09b', 'Defeat', 'Your HQ is gone.'],
    ['loss', 'time', 'J09b', 'Defeat', 'Time is up. They did more damage.'], // #356
    ['loss', 'left', 'J09b', 'Defeat', 'You left the battle.'],
    ['draw', 'buildings', 'J09c', 'Draw', 'Both HQs fell in the same moment.'],
    ['draw', 'time', 'J09c', 'Draw', 'Time is up. The damage is equal.'],
    ['draw', 'server', 'J09c', 'Draw', 'The server had to stop the battle. You keep what you earned.'],
  ];
  for (const [outcome, reason, code, title, line] of cases) {
    const v = resultView(R(outcome, reason));
    assert.equal(v.code, code, `${outcome}/${reason}`);
    assert.equal(v.title, title);
    assert.equal(v.line, line, `${outcome}/${reason}`);
  }
  assert.equal(lineOf(R('loss', 'buildings', { foe: { name: 'K', ...N(20000, 1, 1) } })), 'Your HQ is gone. They did more damage, too.');
  assert.equal(lineOf(R('win', 'buildings', { foe: { name: 'K', ...N(1, 1, 1, ['hq']) } })), 'Their HQ is gone.');
  assert.equal(lineOf(R('win', 'buildings', { foe: { name: 'K', ...N(1, 1, 1, []) } })), 'Their HQ is gone.');
});

test('J09 has both sides\' numbers, as sent', () => {
  const v = resultView(R('win', 'buildings'));
  assert.equal(v.after, 'Battle result \u00b7 after 11:42');
  assert.deepEqual(v.rows.map((r) => [r.label, r.me, r.foe]), [['Damage done', '12400', '7900'], ['Units destroyed', '12', '7'], ['Units lost', '7', '12']]);
  assert.equal(v.foe.name, 'Kestrel_77');
  assert.deepEqual([short(640), short(6149), short(12400), short(124900), short(1234567)], ['640', '6.1K', '12.4K', '124K', '1.2M']);
  assert.equal(clock(548), '9:08');
});

test('on time, a result from before #356: the base damage that decided is the first row, agreeing with the line (#294: every side has an HQ from the start)', () => {
  // more damage done in all, but its own HQ lost more: a defeat, and the row shows why
  const lost = R('loss', 'time', { why: 'damage', me: { ...N(12400, 12, 7), baseDamage: 3100, hq: true }, foe: { name: 'K', ...N(7900, 7, 12), baseDamage: 1200, hq: true } });
  const v = resultView(lost);
  assert.equal(v.line, 'Time is up. Your HQ took more damage.');
  assert.deepEqual([v.rows[0].label, v.rows[0].me, v.rows[0].foe, v.rows[0].deciding], ['Base damage done', '1.2K', '3.1K', true]);
  assert.ok(Number(v.rows[0].me.replace('K', '')) < Number(v.rows[0].foe.replace('K', '')), 'the loser did less damage to the base');
  assert.equal(resultView(R('loss', 'time')).rows[0].label, 'Damage done', 'a result from before (no baseDamage): the usual rows');
});

test('on time: the damage is the first row, in full, the same two numbers as in the bar, and it decides (#356)', () => {
  const v = resultView(R('win', 'time', { why: 'damage', me: N(12431, 12, 7), foe: { name: 'K', ...N(12404, 7, 12) } }));
  assert.equal(v.line, 'Time is up. You did more damage.');
  assert.deepEqual([v.rows[0].label, v.rows[0].me, v.rows[0].foe, v.rows[0].deciding], ['Damage done', '12431', '12404', true]);
});

test('#294: no Mule line; a side whose HQ is gone reads so, whatever `hq` an older result carries', () => {
  assert.match(lineOf(R('loss', 'buildings', { me: { ...N(0, 0, 1), hq: false } })), /^Your HQ is gone\./);
  assert.match(lineOf(R('win', 'buildings', { foe: { name: 'K', ...N(0, 0, 1), hq: false } })), /gone\.$/);
  assert.equal(lineOf(R('loss', 'time', { why: 'hq' })), 'Time is up. They did more damage.');
});

test('nothing earned: one plain line, no rows of zeros', () => {
  const zero = REWARDS({ rp: { result: 0, score: 0 }, parts: 0, damage: 0, after: { rp: 2215, rank: 7, parts: 1240 } });
  const v = rewardsView(R('loss', 'left', { rewards: zero }), CATALOG);
  assert.deepEqual(v.lines, []);
  assert.equal(v.nothing, 'Nothing earned this time.');
  assert.notEqual(v.title, 'You still earned');
  const some = rewardsView(R('loss', 'time', { rewards: REWARDS({ rp: { result: 0, score: 0 }, parts: 3 }) }), CATALOG);
  assert.deepEqual(some.lines.map((l) => l.id), ['parts']);
  assert.equal(some.nothing, '');
  assert.equal(rewardsView(R('loss', 'left', { rewards: { ...zero, stickers: ['flame'] } }), CATALOG).nothing, '', 'a look came: not "nothing"');
});

test('a deed\'s look (the Flame after five battles, no new rank) gets its own J10d with Show my look; a rank\'s looks stay on J10c', () => {
  const deed = R('win', 'left', { rewards: REWARDS({ stickers: ['flame'] }) });
  assert.deepEqual(stepsOf(deed), ['count', 'looks', 'done']);
  const k = looksView(deed);
  assert.deepEqual([k.code, k.kicker, k.title, k.looks.map((x) => x.id)], ['J10d', 'Deed done', 'New insignia', ['flame']]);
  const both = R('win', 'buildings', { rewards: REWARDS({ ranks: [6], units: ['atgm'], stickers: ['wolf', 'flame'], camos: ['fleck', 'ice'] }) });
  assert.deepEqual(stepsOf(both), ['count', 'rank:6', 'looks', 'done']);
  assert.deepEqual(rankView(both, 6, CATALOG).gifts.map((g) => g.name), ['Viper', 'Fleck'], 'the Wolf is a small stop\'s: it stands on the count');
  assert.deepEqual(looksView(both).looks.map((x) => x.id), ['flame', 'ice']);
  assert.equal(looksView(both).title, 'New looks');
  assert.deepEqual(looksView(both).text, ['You played 5 battles and won 45 battles.', 'They are yours.']);
  assert.deepEqual([k.kicker, k.title, ...k.text], ['Deed done', 'New insignia', 'You played 5 battles.', 'The Flame insignia is yours.']);
  const veteran = R('win', 'left', { rewards: REWARDS({ stickers: STICKERS.filter((s) => !s.get.start && !s.get.road).slice(0, 40).map((s) => s.id) }) });
  const v = looksView(veteran); // a veteran's first battle after the 100 insignia (#330): dozens at once
  assert.deepEqual([v.looks.length, v.more], [8, 32]);
  assert.equal(v.text[0].match(/played|won|destroyed/g).length, 3, 'of each kind of deed the furthest one');
  assert.equal(v.text[1], 'These and 32 more are yours.');
  const both40 = looksView(R('win', 'left', { rewards: REWARDS({ stickers: STICKERS.filter((s) => s.id !== 'dryriver' && (s.get.battles || s.get.won || s.get.destroyed)).map((s) => s.id), camos: ['ocean', 'jungle', 'ice'] }) }));
  assert.deepEqual([both40.looks.length, both40.looks.slice(-3).map((x) => x.id), both40.looks[4].id], [8, ['ocean', 'jungle', 'ice'], 'goldtank'], 'the last earned of both kinds');
  const units = looksView(R('win', 'buildings', { rewards: REWARDS({ stickers: ['roadhare', 'flanker', 'hqdown'] }) })); // #472: several at once stay one screen
  assert.deepEqual([units.text[0], units.title, units.looks.length], ['You won 5 battles with the Hare and Jackal and destroyed 10 enemy HQs.', 'New looks', 3]);
});

test('J10a/b: the lines, the bar and the plate are the server\'s numbers', () => {
  const win = rewardsView({ ...R('win', 'buildings'), rewards: REWARDS() }, CATALOG);
  assert.equal(win.code, 'J10a');
  assert.equal(win.title, 'You earned');
  assert.deepEqual(win.lines.map((l) => [l.label, l.note, l.value]), [['Victory', '', '+20 RP'], ['Score', '12\u00a0400 damage', '+5 RP'], ['Parts', '12\u00a0400 damage', '+124']]);
  assert.deepEqual(win.parts, { from: 1240, to: 1364 }, 'the plate ends on the total on the server');
  assert.equal(win.rankLine, 'Commander \u00b7 2\u00a0240 RP');
  assert.equal(win.toNext, '1\u00a0260 RP to Lieutenant');
  assert.ok(win.road.to > win.road.from);
  const loss = rewardsView({ ...R('loss', 'buildings'), rewards: REWARDS({ rp: { result: 0, score: 2 }, parts: 61 }) }, CATALOG);
  assert.equal(loss.code, 'J10b');
  assert.equal(loss.title, 'You still earned');
  assert.deepEqual(loss.lines.map((l) => l.label), ['Score', 'Parts']);
  const left = rewardsView({ ...R('loss', 'left'), rewards: REWARDS({ rp: { result: 0, score: 0 }, parts: 61 }) }, CATALOG);
  assert.deepEqual(left.lines.map((l) => l.label), ['Parts'], 'given up or against the computer: the parts alone');
  const draw = rewardsView({ ...R('draw', 'time'), rewards: REWARDS({ rp: { result: 10, score: 3 } }) }, CATALOG);
  assert.equal(draw.code, 'J10b');
  assert.equal(draw.lines[0].label, 'Draw');
  const up = rewardsView({ ...R('win', 'time'), rewards: REWARDS({ before: { rp: 1990, rank: 6, parts: 0 }, after: { rp: 2020, rank: 7, parts: 9 } }) }, CATALOG);
  assert.equal(up.rankLine, 'Commander \u00b7 2\u00a0020 RP');
  const counting = rewardsView({ ...R('win', 'time'), rewards: REWARDS({ before: { rp: 1990, rank: 6, parts: 0 }, after: { rp: 2020, rank: 7, parts: 9 }, ranks: [7] }) }, CATALOG, { counting: true });
  assert.equal(counting.rankLine, 'Marine \u00b7 2\u00a0020 RP', 'the count still shows the rank of before: the new one comes with J10c');
  assert.equal(counting.toNext, 'Commander reached');
  assert.deepEqual(stepsOf({ ...R('win', 'time'), rewards: REWARDS({ ranks: [7], units: ['dragonfly'] }) }), ['count', 'rank:7', 'done'], 'the units come with the rank');
});

test('J10g and J10h: why a battle gave less, in one word; against the computer no line of zeros', () => {
  const soon = rewardsView(R('win', 'left', { rewards: REWARDS({ rp: { result: 10, score: 4 }, damage: 420, parts: 14, less: 'left' }) }), CATALOG);
  assert.deepEqual(soon.lines.map((l) => [l.label, l.note, l.value]), [['Victory', 'they left too soon', '+10 RP'], ['Score', '420 damage', '+4 RP'], ['Parts', '420 damage', '+14']]);
  const same = { rp: 2215, rank: 7, parts: 1240 };
  const ai = rewardsView(R('win', 'buildings', { rewards: REWARDS({ rp: { result: 0, score: 0 }, damage: 3240, parts: 108, less: 'computer', before: same, after: { ...same, parts: 1348 } }) }), CATALOG);
  assert.deepEqual(ai.lines.map((l) => [l.label, l.note, l.value]), [['Victory', 'against the computer', 'No RP'], ['Parts', '3\u00a0240 damage', '+108']]);
  assert.equal(ai.road.from, ai.road.to, 'no white part');
  const still = rewardsView(R('draw', 'time', { rewards: REWARDS({ rp: { result: 0, score: 0 }, damage: 60, parts: 2 }) }), CATALOG);
  assert.deepEqual(still.lines.map((l) => l.label), ['Parts'], 'a draw with less than 100 damage: no line "Draw", as with a defeat');
  assert.equal(rewardsView(R('loss', 'buildings', { rewards: REWARDS({ rp: { result: 0, score: 0 }, parts: 0, less: 'computer', after: same }) }), CATALOG).nothing, '', 'it says why instead');
});

test('the piece of the road on the count: the design\'s places, up to three stops passed, the next one, General\'s without end (J10a, J10e)', () => {
  const of = (before, after, over = {}) => roadPiece(R('win', 'time', { rewards: REWARDS({ before: { rp: before, rank: 7, parts: 0 }, after: { rp: after, rank: 7, parts: 0 }, ...over }) }));
  const at = (p) => p.tiles.map((t) => [t.x, t.key, t.state, t.head, t.line]);
  assert.deepEqual(at(of(2297, 2379)), [[243, 'tank', 'far', 'Tank', '171 RP to go']]);
  const one = of(2215, 2297, { stops: ['parts-2250'] });
  assert.deepEqual(at(one), [[152, 'parts-2250', 'done', 'New', '250 parts'], [330, 'tank', 'far', 'Tank', '253 RP to go']]);
  assert.ok(one.from < one.passedAt[0] && one.passedAt[0] < one.to);
  const many = of(0, 1000, { stops: ['parts-20', 'gunner', 'chevrons', 'corporal', 'parts-150', 'shell', 'swamp', 'binoculars'], stickers: ['chevrons', 'shell', 'binoculars'], camos: ['swamp'] });
  assert.deepEqual([many.tiles.length, many.more], [4, 3]);
  for (let i = 1; i < many.tiles.length; i++) assert.ok(many.tiles[i].x - many.tiles[i - 1].x >= 88, 'none over another');
  assert.deepEqual(at(of(17250, 17332, { loops: 1 })).map((t) => t[1]), ['loop-17300', 'loop-17600']);
  for (const p of [one, many, of(0, 0), of(49990, 50000)]) for (const v of [p.from, p.to, ...p.passedAt]) assert.ok(v >= 0 && v <= 1);
});

test('the steps: one J10c for the highest new rank, with the units and looks of all; a small stop alone is new too', () => {
  const two = R('win', 'time', { rewards: REWARDS({ before: { rp: 0, rank: 1, parts: 0 }, after: { rp: 110, rank: 3, parts: 300 }, ranks: [2, 3], units: ['lynx', 'laser'], camos: ['desert', 'snow'], stops: ['parts-20', 'gunner', 'chevrons', 'corporal'] }) });
  assert.deepEqual(stepsOf(two), ['count', 'rank:3', 'done']);
  assert.deepEqual(stepsOf({ ...R('win', 'time'), rewards: REWARDS() }), ['count', 'done']);
  assert.deepEqual(stepsOf(R('win', 'time')), [], 'no rewards (a server before #270): the result alone');
  const k = rankView(two, 3);
  assert.deepEqual([k.name, k.line, k.gifts.map((g) => g.name)], ['Corporal', 'You have left the rookies behind.', ['Lynx', 'Gecko', 'Desert', 'Snow']]);
  assert.deepEqual(k.button, { label: 'To the loadout', route: 'loadout', news: 'loadout' }, 'more units at once: the loadout');
  const marine = R('win', 'time', { rewards: REWARDS({ ranks: [6], units: ['atgm'], stickers: ['wolf', 'paw'], camos: ['fleck'] }) });
  assert.deepEqual(rankView(marine, 6).gifts.map((g) => g.name), ['Viper', 'Fleck']);
  assert.deepEqual(rankView(marine, 6).button, { label: 'Put in loadout', put: 'atgm' }, 'one new unit: into the loadout in one tap (#487)');
  const had = rankView(R('win', 'time', { rewards: { ...marine.rewards, units: [] } }), 6);
  assert.deepEqual([had.gifts.map((g) => g.name), had.button], [['Fleck'], { label: 'Show my look', route: 'look', news: 'look' }], 'who had the Viper above his rank: it is not new');
  const general = R('win', 'time', { rewards: REWARDS({ before: { rp: 16940, rank: 14, parts: 0 }, ranks: [15], stickers: ['goldeagle'], camos: ['gold'], roadParts: 1000 }) });
  assert.deepEqual(rankView(general, 15).gifts.map((g) => g.name ?? g.parts), ['Gold', 'Golden eagle', 1000]);
  const all = R('win', 'time', { rewards: REWARDS({ before: { rp: 0, rank: 1, parts: 0 }, ranks: [2, 3, 4, 5], units: ['lynx', 'laser', 'heavy', 'breaker'], camos: ['desert', 'snow', 'city', 'rust'] }) });
  assert.deepEqual([rankView(all, 5).gifts.length, rankView(all, 5).more], [3, 5]);
  assert.equal(rankView(R('win', 'time', { rewards: REWARDS({ before: { rp: 9990, rank: 11, parts: 0 }, ranks: [12] }) }), 12).line, 'You have left the spies behind.');
  assert.equal(passedStops(two), true);
  assert.equal(passedStops(marine), false);
  assert.equal(passedStops(R('win', 'time', { rewards: REWARDS({ ranks: [6], stops: ['marine'] }) })), false, 'the rank\'s own stop has its J10c');
  assert.equal(passedStops(R('win', 'time', { rewards: REWARDS({ loops: 1 }) })), true);
});

// ---- the flow, with a stand-in router
function rig({ results = [], storage = null, scene = 'hangar', conn = 'online', current = null } = {}) {
  const store = createStore({ initial: { conn, catalog: CATALOG, player: null, results } });
  const seen = [], opened = [];
  let stack = ['hangar'];
  const listeners = new Set();
  const changed = () => { for (const fn of [...listeners]) fn(); };
  let answer = null; // the open dialog's answer
  const router = {
    get stack() { return stack; },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    dialog(route, params) { opened.push([route, params]); stack = [...stack, route]; changed(); return new Promise((r) => { answer = (a, byPlayer = true) => { if (byPlayer && params?.by) params.by.player = true; stack = stack.filter((x) => x !== route); r(a); changed(); }; }); },
    async open(route, params) { opened.push([route, params]); stack = [...stack, route]; changed(); return true; },
    async home() { stack = ['hangar']; changed(); },
  };
  const left = [], told = [];
  const actions = { resultSeen: (id) => { seen.push(id); return Promise.resolve({ ok: true }); }, leaveRematch: (id) => { left.push(id); }, roadSeen: () => { told.push('road'); return Promise.resolve({ ok: false }); } };
  let clock = 1000;
  const timers = [], cards = [];
  const flow = createResultFlow({ store, router, actions, storage, beside: (...at) => cards.push(at), inBattle: () => scene === 'battle', current: () => current, now: () => clock, setTimeout: (fn, ms) => { timers.push({ fn, at: clock + ms }); } });
  return { store, router, flow, seen, left, told, opened, cards, answer: (a, byPlayer) => answer(a, byPlayer), wipe() { stack = ['hangar']; answer?.(null, false); }, setScene(s) { scene = s; }, later(ms) { clock += ms; for (let i = 0; i < timers.length;) if (timers[i].at <= clock) timers.splice(i, 1)[0].fn(); else i++; } };
}
const tick = async () => { for (let i = 0; i < 10; i++) await null; };
const memoryStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

test('the flow: a result from the welcome shows at the next start, J09 then J10, and is seen once', async () => {
  const storage = memoryStorage();
  const r = { ...R('win', 'buildings'), rewards: REWARDS() };
  const a = rig({ results: [r], storage }); // no check() here: it looks by itself when it is made
  await tick();
  assert.deepEqual(a.opened.map(([route]) => route), ['result']);
  a.answer('continue');
  await tick();
  assert.deepEqual(a.opened.map(([route]) => route), ['result', 'rewards']);
  assert.deepEqual(a.seen, [], 'not seen before the player is through');
  a.flow.finish(r.id);
  await tick();
  assert.deepEqual(a.seen, [r.id]);
  assert.deepEqual(a.store.get().results, []);
  assert.deepEqual(JSON.parse(storage.getItem(SEEN_KEY)), [r.id]);
  // the seen never reached the server: the next start brings it again; it is not shown, only seen again
  const b = rig({ results: [r], storage });
  await tick();
  assert.deepEqual(b.opened, []);
  assert.deepEqual(b.seen, [r.id]);
});

test('the flow: after the battle J09 opens over it once the HQ has gone up; taken away, it comes back where it was', async () => {
  const r = { ...R('loss', 'time'), rewards: REWARDS() }, times = endTimes(r);
  const a = rig({ scene: 'battle', current: r.id });
  a.store.set({ results: [r] }); // the server's push, a moment before the page draws the end
  await tick();
  a.later(100);
  a.flow.ended({ winner: 1, reason: 'damage' }); // the page draws it
  a.later(times.card - 1);
  await tick();
  assert.deepEqual(a.opened, [], 'not while the HQ goes up');
  a.later(1);
  await tick();
  assert.equal(a.opened[0][0], 'result');
  assert.equal(a.opened[0][1].field, true, 'the battlefield is behind the card');
  a.opened[0][1].flow.beside(0.03, 0.53); // result.js says where its card lies
  assert.deepEqual(a.cards, [[0.03, 0.53]], 'the battle hears it, and moves its ruin out from behind it');
  a.setScene('hangar');
  a.flow.beside(0.03, 0.53);
  assert.equal(a.cards.length, 1, 'not once the battle is off the screen');
  a.later(1000);
  a.wipe(); // the trip goes home (#279: router.home())
  await tick();
  assert.equal(a.opened.length, 2);
  assert.equal(a.opened[1][0], 'result');
  assert.equal(a.opened[1][1].field, false, 'over the hangar now');
});

test('the flow: J09 that is taken away over the battlefield is put back there, however long it was open; one that cannot open is not tried in a loop (#454)', async () => {
  const r = { ...R('win', 'buildings'), rewards: REWARDS() };
  const a = rig({ scene: 'battle', current: r.id });
  a.store.set({ results: [r] });
  a.flow.ended({ winner: 0, reason: 'base' });
  a.later(endTimes(r).card);
  await tick();
  for (let i = 0; i < 3; i++) {
    a.later(120000); // two minutes on the card, then the phone's own back
    a.answer(null);
    await tick();
    assert.deepEqual([a.opened.length, a.opened.at(-1)[0], a.opened.at(-1)[1].field], [i + 2, 'result', true]);
  }
  const b = rig({ scene: 'battle', current: r.id });
  let n = 0;
  b.router.dialog = () => { n++; return Promise.resolve(null); };
  b.store.set({ results: [r] });
  b.flow.ended({ winner: 0, reason: 'base' });
  b.later(endTimes(r).card);
  for (let i = 0; i < 50; i++) await tick();
  assert.equal(n, 1, 'one try; the trip takes the player to the hangar');
  assert.deepEqual(b.seen, []);
});

test('the flow: a push that comes late does not hold J09 back again; the hangar in sight meanwhile shows it there', async () => {
  const r = { ...R('win', 'buildings'), rewards: REWARDS() }, times = endTimes(r);
  const a = rig({ scene: 'battle', current: r.id });
  a.flow.ended({ winner: 0, reason: 'base' });
  a.later(times.card - 500);
  a.store.set({ results: [r] });
  await tick();
  assert.deepEqual(a.opened, []);
  a.later(500);
  await tick();
  assert.deepEqual(a.opened.map(([route]) => route), ['result'], 'counted from the end of the battle, not from the push');
  const b = rig({ scene: 'battle', current: r.id });
  b.flow.ended({ winner: 0, reason: 'base' });
  b.store.set({ results: [r] });
  b.setScene('hangar'); // the player left the battle while the HQ went up
  b.flow.check();
  await tick();
  assert.deepEqual(b.opened.map(([route, p]) => [route, p.field]), [['result', false]]);
});

test('the flow: the server going down ends the battle with a push and no last state: J09 (a draw, reason server) over the battle all the same (#283)', async () => {
  const r = { ...R('draw', 'server'), rewards: REWARDS() };
  const a = rig({ scene: 'battle', current: r.id, conn: 'maintenance' });
  a.store.set({ results: [{ ...R('win', 'time'), id: 'older' }] }); // an older one from a welcome: not this battle's end, not over the battle
  await tick();
  a.later(PLAIN.card);
  await tick();
  assert.deepEqual(a.opened, []);
  a.store.set({ results: [...a.store.get().results, r] });
  await tick();
  a.later(PLAIN.card - 1);
  await tick();
  assert.deepEqual(a.opened, [], 'not before the battle has taken its guard out of the history');
  a.later(1);
  await tick();
  assert.equal(a.opened.length, 1);
  assert.deepEqual([a.opened[0][0], a.opened[0][1].id, a.opened[0][1].field], ['result', r.id, true], 'this battle\'s result first, with the battle in sight');
});

test('the flow: a result without rewards shows J09 alone', async () => {
  const r = R('draw', 'server');
  const a = rig({ results: [r] });
  a.flow.check();
  await tick();
  a.answer('continue');
  await tick();
  assert.deepEqual(a.opened.map(([route]) => route), ['result']);
  assert.deepEqual(a.seen, [r.id]);
});

test('the flow: not while another screen is up, not over the battle without its end', async () => {
  const r = { ...R('win', 'time'), rewards: REWARDS() };
  const a = rig({ results: [r], scene: 'battle' });
  a.flow.check();
  await tick();
  assert.deepEqual(a.opened, []);
  a.setScene('hangar');
  a.router.open('loadout');
  await tick();
  assert.deepEqual(a.opened.map(([route]) => route), ['loadout']);
  await a.router.home();
  await tick();
  assert.deepEqual(a.opened.map(([route]) => route), ['loadout', 'result']);
});

test('the flow: a rewards dialog that answers null at once (it could not be built) is not opened again in a loop', async () => {
  const r = { ...R('win', 'time'), rewards: REWARDS() };
  const a = rig();
  let n = 0;
  a.router.dialog = (route) => { if (route === 'result') return Promise.resolve('continue'); n++; return Promise.resolve(null); };
  a.store.set({ results: [r] });
  for (let i = 0; i < 50; i++) await tick();
  assert.equal(n, 1, 'one try');
  assert.deepEqual(a.seen, [], 'not seen: it was never shown');
});

// ---- the rewards screen, on a small stand-in DOM
class El {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.listeners = {}; this.style = {}; this.dataset = {}; this.hidden = false; this.cls = new Set(); this.text = ''; }
  get classList() { const s = this.cls; return { add: (...c) => c.forEach((x) => s.add(x)), remove: (...c) => c.forEach((x) => s.delete(x)), contains: (c) => s.has(c), toggle: (c, on) => { if (on ?? !s.has(c)) s.add(c); else s.delete(c); } }; }
  set textContent(v) { this.text = String(v); this.children = []; }
  replaceWith() {}
  querySelector() { return null; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { this.text = ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') String(v).split(/\s+/).filter(Boolean).forEach((c) => this.cls.add(c)); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(t, fn) { (this.listeners[t] ??= []).push(fn); }
  append(...c) { for (const x of c) this.children.push(typeof x === 'string' ? Object.assign(new El('#text'), { text: x }) : x); }
  replaceChildren(...c) { this.children = []; this.append(...c); }
  all(cls, out = []) { for (const c of this.children) { if (c.cls?.has(cls)) out.push(c); c.all?.(cls, out); } return out; }
  querySelectorAll() { return []; }
  contains(o) { return o === this || this.children.some((c) => c.contains?.(o)); }
  focus() {}
  getBoundingClientRect() { return { left: 0, right: 0 }; }
}
const timers = new Set();
Object.assign(globalThis, {
  document: { createElement: (t) => new El(t), getElementById: () => null },
  localStorage: { getItem: () => null }, matchMedia: () => ({ matches: false }),
  requestAnimationFrame: () => 1, cancelAnimationFrame: () => {}, performance: globalThis.performance,
});
const realSet = setTimeout, realClear = clearTimeout;
const { default: rewards } = await import('../src/journey/screens/rewards/rewards.js');

function screen(code, { reduced = false, params = {} } = {}) {
  globalThis.matchMedia = () => ({ matches: reduced });
  globalThis.setTimeout = (fn, ms) => { const t = realSet(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
  globalThis.clearTimeout = (t) => { timers.delete(t); realClear(t); };
  const s = STATES[code];
  const store = createStore({ initial: s.state });
  const calls = [];
  const stage = { frame: (f) => calls.push(['frame', f]), show: (k) => calls.push(['show', k]) };
  const sc = rewards.create({ store, router: { open: async () => true }, stage, actions: {}, battle: () => calls.push(['battle']), close: () => calls.push(['close']), params: { ...s.over.params, ...params } });
  sc.mount();
  return { sc, store, calls, plate: () => sc.el.all('parts-number')[0].textContent, done: () => { sc.unmount(); globalThis.setTimeout = realSet; globalThis.clearTimeout = realClear; } };
}

test('the rewards: with reduced motion everything is there at once, and the plate shows the server\'s total', () => {
  const t = screen('J10a', { reduced: true, params: { step: 'count' } });
  assert.equal(t.sc.el.all('rw-line').every((l) => l.cls.has('is-in')), true);
  assert.equal(t.plate(), '1\u00a0706');
  assert.equal(t.plate(), String(STATES.J10a.state.results[0].rewards.after.parts).replace(/\B(?=(\d{3})+$)/g, '\u00a0'));
  t.done();
  assert.equal(timers.size, 0, 'unmount leaves no timer');
});

test('the rewards: a tap skips the count to the end; two ranks are one J10c, then the hangar', () => {
  const t = screen('J10c-two', { params: { step: 'count' } });
  assert.equal(t.sc.step, 'count');
  assert.equal(t.plate(), '0', 'the count starts from the plate before the battle');
  const passed = () => t.sc.el.all('rw-stop').filter((x) => x.cls.has('is-in')).length;
  assert.equal(passed(), 0);
  t.sc.el.listeners.pointerdown[0]({ target: { closest: () => null } });
  assert.equal(t.plate(), '300');
  assert.equal(passed(), 2, 'the stops passed have their tick');
  assert.equal(t.sc.back(), true);
  assert.equal(t.sc.step, 'rank:3');
  assert.equal(t.sc.el.all('rw-big')[0].textContent, 'Corporal');
  assert.equal(t.sc.el.all('rw-card').length, 4);
  assert.equal(t.sc.back(), false, 'after the last new thing the router closes the dialog: J10a does not come back (#382)');
  t.done();
});

test('the rewards: the X during the count with a rank-up queued shows J10c at once; its last button closes the dialog', () => {
  const t = screen('J10c', { params: { step: 'count' } });
  t.sc.el.all('rw-close')[0].listeners.click[0]();
  assert.equal(t.sc.step, 'rank:6');
  assert.equal(t.calls.some(([k]) => k === 'close'), false);
  t.sc.el.all('plate').filter((p) => p.tag === 'button')[0].listeners.click[0](); // Later
  assert.deepEqual(t.calls.filter(([k]) => k === 'close'), [['close']]);
  t.done();
});

test('the rewards: a deed\'s J10d shows the look, Later goes on, Show my look opens the look; nothing earned shows its line', () => {
  const t = screen('J10d-sticker', { params: { step: 'count' } });
  t.sc.el.listeners.pointerdown[0]({ target: { closest: () => null } });
  t.sc.back();
  assert.equal(t.sc.step, 'looks');
  assert.equal(t.sc.el.dataset.code, 'J10d');
  assert.equal(t.sc.el.all('rw-big')[0].textContent, 'New insignia');
  assert.equal(t.sc.back(), false, 'the last new thing: the hangar');
  t.done();
  const n = screen('J10b-nothing');
  assert.equal(n.sc.el.all('rw-line').length, 0, 'no rows of zeros');
  assert.equal(n.sc.el.all('rw-nothing')[0].textContent, 'Nothing earned this time.');
  n.done();
});

test('the rewards: no button on J10a, the hangar\'s are behind it (#382); the X, the backdrop and Back close it; the result is seen each time', () => {
  const seenBy = [];
  const make = (code) => { const t = screen(code, { params: { flow: { memo: () => null, finish: (id, then) => seenBy.push([id, then]) } } }); return t; };
  const t = make('J10a');
  assert.equal(t.sc.step, 'done');
  assert.equal(t.sc.el.all('plate').filter((p) => p.tag === 'button').length, 0, 'neither To the hangar nor Into battle');
  t.sc.el.all('rw-close')[0].listeners.click[0]();
  assert.deepEqual(t.calls.map(([k]) => k), ['close']);
  assert.deepEqual(seenBy, [['b-win', null]]);
  t.done();
  const x = make('J10b');
  x.sc.el.all('rw-close')[0].listeners.click[0]();
  assert.deepEqual(x.calls.map(([k]) => k), ['close']);
  x.done();
  const b = make('J10b');
  b.sc.el.all('rw-backdrop')[0].listeners.click[0]();
  assert.deepEqual(b.calls.map(([k]) => k), ['close']);
  b.done();
  const k = make('J10b');
  assert.equal(k.sc.keepsBack, true);
  assert.equal(k.sc.back(), false, 'the router closes the dialog');
  assert.equal(seenBy.length, 4);
  k.done();
});

test('opened and closed 20 times, the count running and J09 over the battlefield: no timer, frame or subscription is left', async () => {
  const { default: result } = await import('../src/journey/screens/result/result.js');
  let frames = 0;
  const pending = new Set();
  globalThis.requestAnimationFrame = () => { const id = ++frames; pending.add(id); return id; };
  globalThis.cancelAnimationFrame = (id) => pending.delete(id);
  for (let i = 0; i < 20; i++) {
    const t = screen('J10a-count');
    assert.equal(t.sc.step, 'count');
    t.done();
    const s = STATES.J09a, store = createStore({ initial: s.state });
    let subs = 0; const on = store.on.bind(store); store.on = (p, f) => { subs++; const off = on(p, f); return () => { subs--; off(); }; };
    globalThis.setTimeout = (fn, ms) => { const id = realSet(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; };
    globalThis.clearTimeout = (id) => { timers.delete(id); realClear(id); };
    const j = result.create({ store, params: { id: s.over.params.id, field: true }, close() {} });
    j.mount();
    j.unmount();
    globalThis.setTimeout = realSet; globalThis.clearTimeout = realClear;
    assert.equal(subs, 0);
  }
  assert.ok(frames >= 20, 'the count asked for frames');
  assert.equal(pending.size, 0, 'every frame cancelled');
  assert.equal(timers.size, 0, 'every timer cleared');
  globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
});

test('the card tells the battle where it lies when it comes in sight, once: the router puts it in the page hidden, without a size (#425)', async (t) => {
  const { default: result } = await import('../src/journey/screens/result/result.js');
  const { createView } = await import('../src/journey/view.js');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.innerWidth = 844;
  const s = STATES.J09a, store = createStore({ initial: s.state }), layer = new El('div'), told = [];
  const view = createView({ root: Object.assign(new El('div'), { querySelector: () => layer, contains: () => true, ownerDocument: document, parentElement: null }), store });
  const open = (field) => {
    const screen = result.create({ store, params: { id: s.over.params.id, field, flow: { beside: (...at) => told.push(at) } }, close() {} });
    screen.el.all('rs-card')[0].getBoundingClientRect = () => (screen.el.hidden ? { left: 0, right: 0 } : { left: 29, right: 447 });
    const entry = { kind: 'dialog', module: result, screen };
    view.add(entry); screen.mount(); // as router.js build()
    assert.equal(told.length, 0, 'hidden: nothing to tell yet');
    view.show(entry, true); // ... and arrange()
    screen.refresh(store.get());
    screen.unmount();
    return told.splice(0);
  };
  assert.deepEqual(open(true), [[29 / 844, 447 / 844]], 'the ruin burns beside the card');
  assert.deepEqual(open(false), [], 'over the hangar: no battle in sight');
  delete globalThis.innerWidth;
});

test('a look with two ways (#487): by its deed it has its J10d, at its stop it is on the count, and never on both', () => {
  const C = catalogOf(), two = [...CAMOS, ...STICKERS].filter((l) => l.get.road && deedOf(l));
  assert.deepEqual(two.map((c) => c.id).sort(), ['dazzle', 'leopard', 'owl', 'toxic']);
  const battle = (was, now) => { // what the server's rules say a battle brings, from before and after it
    const a = earned(was, C), b = earned(now, C), had = [...a.camos, ...(was.camos ?? [])], fresh = (list, old) => list.filter((x) => !old.includes(x));
    return R('win', 'time', { rewards: REWARDS({ before: { rp: was.rp, rank: a.rank, parts: 0 }, after: { rp: now.rp, rank: b.rank, parts: 0 }, camos: fresh(b.camos, had), stickers: fresh(b.stickers, a.stickers), units: fresh(b.units, a.units), stops: fresh(b.stops.map((s) => s.id), a.stops.map((s) => s.id)) }) });
  };
  for (const look of two) {
    const [k, need] = Object.entries(deedOf(look)).find(([x]) => x !== 'road'), stop = C.stops.find((s) => [...(s.camos ?? []), ...(s.stickers ?? [])].includes(look.id)), n = (v) => ({ stats: { battles: 0, won: 0, destroyed: 0, [k]: v } });
    const onCount = (r) => roadPiece(r, C).tiles.filter((t) => t.state === 'done' && t.gift.id === look.id).length, onDeeds = (r) => (stepsOf(r).includes('looks') ? looksView(r).looks.filter((l) => l.id === look.id).length : 0);
    const seen = (r) => [onDeeds(r), onCount(r)];
    assert.deepEqual(seen(battle({ rp: 2215, ...n(need - 1) }, { rp: 2240, ...n(need) })), [1, 0], `${look.id}: the deed, far before its stop`);
    assert.deepEqual(seen(battle({ rp: stop.points - 5, ...n(1) }, { rp: stop.points + 5, ...n(2) })), [0, 1], `${look.id}: its stop`);
    assert.deepEqual(seen(battle({ rp: stop.points - 5, ...n(need - 1) }, { rp: stop.points + 5, ...n(need) })), [0, 1], `${look.id}: both in one battle`);
    assert.deepEqual(seen(battle({ rp: stop.points - 5, ...n(need) }, { rp: stop.points + 5, ...n(need + 1) })), [0, 0], `${look.id}: its stop, long after the deed: nothing new`);
    assert.deepEqual(seen(battle({ rp: stop.points + 5, ...n(need - 1) }, { rp: stop.points + 30, ...n(need) })), [0, 0], `${look.id}: the deed after the stop`);
  }
  const k = looksView(battle({ rp: 2215, stats: { won: 124 } }, { rp: 2240, stats: { won: 125 } }));
  assert.ok(k.looks.some((l) => l.id === 'toxic') && /won 125 battles/.test(k.text[0]));
});

// --- the rematch and the score (#354) ---

test('the score is shown from the first finished battle, mine first; draws apart and only when there are any', () => {
  assert.equal(scoreView(undefined), null);
  assert.equal(scoreView({ me: 0, foe: 0, draws: 0 }), null);
  assert.deepEqual(scoreView({ me: 12, foe: 11, draws: 0 }, 'Kestrel_77'), { me: '12', foe: '11', draws: '', caption: 'Battles between you two', spoken: 'Battles between you two: you 12, Kestrel_77 11' });
  assert.equal(scoreView({ me: 2, foe: 2, draws: 1 }).draws, '1 draw');
  assert.equal(scoreView({ me: 0, foe: 0, draws: 2 }).draws, '2 draws');
});

test('J09\'s buttons and line in every state; nobody to play again when one left or the server ended it', () => {
  const r = R('win', 'buildings');
  const at = (state) => rematchView(r, state && { battle: r.id, state });
  assert.deepEqual(at(null), { state: null, label: 'Rematch', disabled: false, yellow: false, line: '' });
  assert.deepEqual(at('wants'), { state: 'wants', label: 'Rematch', disabled: false, yellow: true, line: 'Kestrel_77 wants a rematch' });
  assert.deepEqual(at('asked'), { state: 'asked', label: 'Asked', disabled: true, yellow: false, line: 'Waiting for Kestrel_77' });
  assert.equal(at('silent').line, 'No answer from Kestrel_77');
  assert.equal(at('gone').line, 'Kestrel_77 is back in the hangar');
  for (const s of ['silent', 'gone', 'lapsed', 'off']) assert.equal(at(s).disabled, true, s);
  assert.equal(rematchView(r, { battle: 'another', state: 'wants' }).state, null);
  for (const reason of ['left', 'server']) assert.equal(rematchView(R('draw', reason)).disabled, true, reason);
});

test('the rematch in the store: the yes shows at once and counts once; a push that is late, lost or from a server without it', async () => {
  let t = 0;
  const timers_ = [];
  const link = createFakeLink();
  const store = createStore({ initial: { conn: 'online' } });
  followLink(store, link, { now: () => t });
  const errors = [];
  const actions = createActions({ store, link, onError: (e) => errors.push(e), now: () => t, setTimeout: (fn, ms) => timers_.push({ fn, at: t + ms }) });
  const go = (to) => { t = to; for (const x of timers_.filter((y) => y.at <= t)) { timers_.splice(timers_.indexOf(x), 1); x.fn(); } };
  link.answers['rematch.want'] = () => ({ ok: true, ms: 12000 });
  const first = actions.rematch('b1');
  assert.equal(store.get().rematch.state, 'asked');
  assert.equal((await actions.rematch('b1')).error, 'busy', 'a double tap');
  await first;
  assert.equal(link.asked.filter((a) => a.do === 'rematch.want').length, 1);
  assert.equal(store.get().rematch.until, 12000, 'the server\'s time');
  link.say('rematch', { battle: 'b1', state: 'wants' });
  assert.equal(store.get().rematch.state, 'asked', 'both said yes');
  go(14000);
  assert.equal(store.get().rematch.state, 'silent', 'no word from the server');
  link.say('rematch', { battle: 'b2', state: 'wants' });
  assert.equal(store.get().rematch.state, 'wants');
  link.say('rematch', { battle: 'b2', state: 'silent' });
  assert.equal(store.get().rematch.state, 'lapsed', 'their question went by');
  link.say('rematch', { battle: 'b3', state: 'wants' });
  link.say('welcome', { state: 'hub', results: [] });
  assert.equal(store.get().rematch, null, 'the server says it again if it holds');
  for (const [answer, state, said] of [['over', 'off'], ['over', 'gone', 'gone'], ['unknown-ask', 'off']]) {
    link.answers['rematch.want'] = () => ({ ok: false, error: answer, ...(said && { state: said }) });
    await actions.rematch(`b-${answer}-${said}`);
    assert.equal(store.get().rematch.state, state);
  }
  link.answers['rematch.want'] = () => ({ ok: false, error: 'timeout' });
  await actions.rematch('b4');
  assert.equal(store.get().rematch, null, 'nothing was said: the button is back');
  assert.deepEqual(errors, ['timeout']);
});

test('the flow: Continue says there is no rematch; a rematch skips J10, and what was new comes in the hangar first, also after a restart', async () => {
  const news = R('win', 'buildings', { id: 'one', rewards: REWARDS({ ranks: [4] }) });
  const storage = memoryStorage();
  const plain = rig({ results: [R('win', 'buildings', { id: 'p', rewards: REWARDS() })], storage: memoryStorage() });
  await tick();
  plain.flow.rematched('p');
  assert.deepEqual([plain.seen, plain.store.get().results.length], [['p'], 0], 'nothing new: seen at once');

  const a = rig({ results: [news], storage });
  await tick();
  a.flow.rematched('one');
  a.answer('rematch');
  await tick();
  assert.deepEqual([a.seen, a.store.get().results.length, a.opened.map(([route]) => route)], [[], 1, ['result']], 'kept, not shown');
  assert.equal(a.left.length, 0);
  // the app is closed in between: the welcome brings it again, and it starts at the rank, without J09
  const two = R('loss', 'buildings', { id: 'two', rewards: REWARDS() });
  const b = rig({ results: [news, two], storage });
  await tick();
  assert.deepEqual(b.opened.map((o) => [o[0], o[1].id]), [['rewards', 'one']]);
  assert.equal(b.flow.memo('one').step, 1);
  b.flow.finish('one', null);
  b.answer(null);
  await tick();
  assert.deepEqual([b.opened.at(-1)[0], b.opened.at(-1)[1].id, b.seen], ['result', 'two', ['one']]);
  b.answer('continue');
  await tick();
  assert.deepEqual(b.left, ['two']);
});

test('the flow: a rematch keeps a small stop of the road for the hangar, where it shows on the count (J10e)', async () => {
  const storage = memoryStorage(), stop = R('win', 'buildings', { id: 'stop', rewards: REWARDS({ stops: ['parts-2250'], roadParts: 250 }) });
  const a = rig({ results: [stop], storage });
  await tick();
  a.flow.rematched('stop');
  a.answer('rematch');
  await tick();
  assert.deepEqual(a.seen, []);
  const b = rig({ results: [stop], storage });
  await tick();
  assert.deepEqual(b.opened.map(([route]) => route), ['rewards'], 'without J09');
  assert.equal(b.flow.memo('stop').step, 0);
});

test('the flow: the news of the road (J10f) comes once, after the results, only in the hangar; offline it is not lost and does not come back', async () => {
  const news = { stops: ['parts-20'], loops: 0, parts: 100, units: [], stickers: [], camos: [] }, player = (over = {}) => ({ rp: 2215, rank: 7, parts: 0, roadNews: news, ...over });
  const roads = (x) => x.opened.map(([route]) => route), storage = memoryStorage();
  const a = rig({ results: [{ ...R('win', 'time'), rewards: REWARDS() }], storage });
  a.store.set({ player: player() });
  await tick();
  assert.deepEqual(roads(a), ['result'], 'the result first');
  a.answer('continue'); await tick();
  const id = a.store.get().results[0].id;
  a.flow.finish(id, null); a.answer(null); await tick();
  assert.deepEqual(roads(a), ['result', 'rewards', 'road_news']);
  assert.deepEqual(a.told, []);
  a.answer('road'); await tick();
  assert.deepEqual(roads(a).at(-1), 'road');
  assert.deepEqual(a.told, ['road'], 'told once, also when the server refuses');
  a.wipe(); await tick();
  assert.equal(roads(a).filter((x) => x === 'road_news').length, 1);
  const b = rig({ storage, conn: 'offline' }); // the app again, the server not told
  b.store.set({ player: player() }); await tick();
  assert.deepEqual([roads(b), b.told], [[], []]);
  b.store.set({ conn: 'online' }); await tick();
  assert.deepEqual([roads(b), b.told], [[], ['road']]);
  b.store.set({ player: player({ roadNews: { ...news, parts: 600, back: 500 } }) }); await tick();
  assert.deepEqual(roads(b), ['road_news'], 'something new: again; parts given back before #487 are no refund');
  const c = rig({ scene: 'battle' });
  c.store.set({ player: player() }); await tick();
  assert.deepEqual(roads(c), [], 'never over a battle');
});

test('the flow: the parts that came back (J10i) once, before the rest (J10f), and the server hears it after both (#487)', async () => {
  const refund = { stops: ['parts-20'], loops: 0, parts: 100, back: 1700, refund: { parts: 1700, units: ['heavy', 'atgm'] }, units: [], stickers: [], camos: [] }, player = (over) => ({ id: 'A', rp: 2215, rank: 7, parts: 0, roadNews: refund, ...over });
  const roads = (x) => x.opened.map(([route]) => route), storage = memoryStorage();
  const a = rig({ storage });
  a.store.set({ player: player() }); await tick();
  assert.deepEqual([roads(a), a.told], [['road_refund'], []]);
  assert.deepEqual(JSON.parse(storage.getItem(REFUND_KEY) ?? 'null'), null, 'not answered: not seen');
  a.answer(null); await tick(); // Later
  assert.deepEqual([roads(a), a.told], [['road_refund', 'road_news'], []], 'the rest of the news still waits: the server keeps it');
  a.answer(null); await tick();
  assert.deepEqual([roads(a), a.told], [['road_refund', 'road_news'], ['road']]);
  const again = rig({ storage }); // the app again before the server let go of it
  again.store.set({ player: player() }); await tick();
  assert.deepEqual([roads(again), again.told], [[], ['road']], 'once');

  const half = memoryStorage(), b = rig({ storage: half }); // closed between the two
  b.store.set({ player: player() }); await tick();
  b.answer(null); await tick();
  const c = rig({ storage: half });
  c.store.set({ player: player() }); await tick();
  assert.deepEqual(roads(c), ['road_news'], 'only what was not seen');

  const alone = rig({ storage: memoryStorage() });
  alone.store.set({ player: player({ roadNews: { ...refund, stops: [], parts: 0 } }) }); await tick();
  alone.answer('camos'); await tick();
  assert.deepEqual([alone.opened.map(([route, params]) => [route, params?.what]).at(-1), alone.told], [['look', 'camo'], ['road']], 'SEE CAMOS opens the camos');
  alone.wipe(); await tick();
  assert.equal(roads(alone).filter((r) => r === 'road_refund').length, 1);

  // a stop is passed elsewhere while J10i is open: the refund is seen, what came in meanwhile is shown and only then told
  for (const parts of [0, 100]) {
    const grows = rig({ storage: memoryStorage() });
    grows.store.set({ player: player({ roadNews: { ...refund, parts } }) }); await tick();
    grows.store.set({ player: player({ roadNews: { ...refund, parts: parts + 150, stops: ['parts-20', 'parts-150'] } }) }); await tick();
    grows.answer(null); await tick();
    assert.deepEqual([roads(grows), grows.told], [['road_refund', 'road_news'], []]);
    assert.equal(grows.opened.at(-1)[1].news.parts, parts + 150);
    grows.answer(null); await tick();
    assert.deepEqual([roads(grows), grows.told], [['road_refund', 'road_news'], ['road']]);
  }

  const none = rig({ storage: memoryStorage() });
  none.store.set({ player: player({ roadNews: { ...refund, back: 0, refund: undefined } }) }); await tick();
  assert.deepEqual(roads(none), ['road_news'], 'nobody without a refund sees J10i');
});

test('the flow: J10f is seen only when the player closed it, and each account on a phone has its own', async () => {
  const roadNews = { stops: ['parts-20'], loops: 0, parts: 250, units: [], stickers: [], camos: ['snow'] }, storage = memoryStorage();
  const a = rig({ storage });
  a.store.set({ player: { id: 'A', rp: 162, rank: 3, roadNews } }); await tick();
  a.later(400);
  a.answer(null, false); await tick(); // its files did not come, long after the 50 ms
  assert.deepEqual([a.told, storage.getItem(ROAD_KEY)], [[], null]);
  assert.equal(a.opened.length, 1, 'and it does not try again at once');
  a.flow.check(); await tick();
  assert.equal(a.opened.length, 2, 'the next time it does');
  a.answer(null); await tick(); // Later
  assert.deepEqual([a.told.length, a.opened.length], [1, 2]);
  const b = rig({ storage });
  b.store.set({ player: { id: 'B', rp: 179, rank: 3, roadNews } }); await tick();
  assert.deepEqual(b.opened.map(([route]) => route), ['road_news'], 'the same news for another player');
});

test('the flow with the real router: what a tap on J10 opens comes first, and J10f once, back in the hangar', async () => {
  for (const [route, ways] of [['road', 1], ['unit', 1], ['look', 1], ['road', 2]]) {
    let pop, states = [{ wolfram: 0 }], i = 0, busy = false;
    const wait = [], close = {}, told = [];
    const history = { get state() { return states[i]; }, get busy() { return busy; }, still: () => (busy ? new Promise((ok) => wait.push(ok)) : Promise.resolve()), pushState(x) { states = states.slice(0, ++i); states.push(x); }, replaceState(x) { states[i] = x; },
      go(n) { busy = true; setTimeout(() => { i += n; busy = false; pop(states[i], { last: true }); for (const w of wait.splice(0)) w(); }, 5); }, back() { this.go(-1); }, onPop(fn) { pop = fn; } };
    const { createRouter } = await import('../src/journey/router.js');
    const router = createRouter({ history, view: { add() {}, show() {}, hide() {}, remove() {} }, load: async (name) => ({ route: name, kind: ['result', 'rewards', 'road_news'].includes(name) ? 'dialog' : 'screen', create: (o) => { close[name] = o; return { el: {} }; } }) });
    await router.start('hangar');
    const store = createStore({ initial: { conn: 'online', results: [] } }), rest = () => new Promise((ok) => setTimeout(ok, 40));
    const flow = createResultFlow({ store, router, storage: memoryStorage(), actions: { roadSeen: () => told.push(1), resultSeen() {}, leaveRematch() {} } });
    store.set({ player: { id: 'A', rp: 162, rank: 3, roadNews: { stops: ['x'], parts: 100 } }, results: [{ ...R('win', 'time', { id: 'b' }), rewards: REWARDS() }] });
    await rest();
    close.result.close('continue'); await rest();
    assert.deepEqual(router.stack, ['hangar', 'rewards']);
    if (ways === 1) { flow.finish('b', null); close.rewards.close(null); router.open(route); } else flow.finish('b', route); // as rewards.js finish(); as finish(id, then)
    await rest();
    if (ways === 2 && router.stack.length > 2) assert.fail(router.stack.join());
    assert.deepEqual([router.stack, close.road_news], [['hangar', route], undefined], `${route}: nothing over it`);
    router.back(); await rest();
    assert.deepEqual(router.stack, ['hangar', 'road_news'], `${route}: then the news, over the hangar`);
    close.road_news.params.by.player = true; close.road_news.close(null); await rest();
    assert.deepEqual([router.stack, told.length], [['hangar'], 1], 'once');
    flow.stop();
  }
});

test('a J09 that is put back (Back took it away) shows where the rematch stands and what is left of its bar', async () => {
  const { default: result } = await import('../src/journey/screens/result/result.js');
  const s = STATES.J09a, store = createStore({ initial: s.state });
  store.set({ rematch: { battle: s.over.params.id, state: 'asked', until: performance.now() + 8000 } });
  const sc = result.create({ store, params: { id: s.over.params.id, wait: 0 }, close() {} });
  assert.match(sc.el.all('rs-ask-line')[0].textContent, /^Waiting for /);
  const bar = sc.el.all('rs-bar')[0];
  assert.equal(bar.hidden, false);
  const delay = Number.parseFloat(bar.children[0].style.animationDelay); // 12 of the 20 s are gone
  assert.ok(delay <= -12000 && delay > -12500, `${delay}`);
  sc.unmount();
});

const real = (ms) => new Promise((r) => realSet(r, ms));
// J09h (#503): Back is Continue. It waits while Continue counts; on the real router, the history stays level with what is shown.
for (const safari of [false, true]) {
  test(`Back on J09: nothing while the buttons count, then Continue; at once when the other one left (${safari ? 'Safari' : 'Chrome'})`, async (t) => {
    const { default: result } = await import('../src/journey/screens/result/result.js');
    let clock = 0;
    t.mock.method(performance, 'now', () => clock);
    const s = STATES.J09a;
    for (const { rematch, waits } of [{ rematch: null, waits: true }, { rematch: { battle: s.over.params.id, state: 'left' }, waits: false }]) {
      const history = browserHistory({ safari }), store = createStore({ initial: s.state }), answers = [];
      store.set({ rematch });
      const load = async (route) => (route === 'result' ? result : { create: () => ({ el: new El('div') }) });
      const view = { add() {}, show() {}, hide() {}, remove() {} };
      const router = createRouter({ history: createPageHistory(history, history.listen), load, view, context: { store } });
      await router.start('hangar');
      const memo = {};
      router.dialog('result', { id: s.over.params.id, field: true, flow: { memo: () => memo, leaveBattle() {} } }).then((a) => answers.push(a));
      await real(20);
      for (const back of [() => history.press(), () => router.back()]) {
        if (!waits) break;
        back(); await real(20);
        assert.deepEqual([router.stack, history.at, answers], [['hangar', 'result'], 1, []], 'the card stays while it counts');
      }
      clock += 3000;
      history.press(); await real(20);
      assert.deepEqual([router.stack, history.at, answers], [['hangar'], 0, ['continue']]);
      assert.equal(history.left, false);
    }
  });
}

test('J07b names only what the battle before gave; nothing at all when it gave nothing', async () => {
  const { view } = await import('../src/journey/screens/versus/model.js');
  const gain = (rematch) => view({ battle: { rematch, me: {}, foe: {}, level: 'valley_01', id: 'x' } }).gain;
  assert.equal(gain({ rp: 25, parts: 124 }), '+25 RP \u00b7 +124 parts');
  assert.equal(gain({ rp: 0, parts: 41 }), '+41 parts');
  assert.equal(gain({ rp: 20, parts: 0 }), '+20 RP');
  assert.equal(gain({ rp: 0, parts: 0 }), '');
  assert.equal(gain({}), '');
  assert.equal(gain(undefined), '');
});

test('Back on J09 after the trip went home under it: the J07 that was kept goes too, and the card is put back', async () => {
  const r = { ...R('win', 'buildings'), rewards: REWARDS() };
  const a = rig();
  await a.router.open('versus'); // the J07 of the battle, still under J09 (the trip leaves it while the card is up)
  a.store.set({ results: [r] });
  a.flow.ended({ winner: 0, reason: 'buildings' });
  a.setScene('battle');
  a.later(endTimes(r).card);
  await tick();
  assert.equal(a.opened.at(-1)[0], 'result');
  a.setScene('hangar'); // trip.home(): the battle is parked, the dialog stays
  a.later(1000);
  a.answer(null); // Back
  await tick();
  assert.deepEqual(a.router.stack, ['hangar', 'result']);
});
