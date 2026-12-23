import { endTimes } from '../src/ui/battle_end.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatClock, hqLeftInto, hqShares, timeLeft, resultTitle, resultKicker, reasonText, rematchArmed, REMATCH_ARM_MS, endCardDelay, END_DELAY_MS, LIVE_GAP_MS } from '../src/ui/match_hud.js';
import { healthBar, healthBarInto, unitBarInto, barColour, barUnder, createHealthBars, BAR_BOX, AVOID_MARGIN } from '../src/ui/health_bars.js';
import { RULES } from '../src/sim/rules.js';

test('the clock counts down from 10:00 in whole seconds, rounded up', () => {
  assert.equal(formatClock(timeLeft(0)), '10:00');
  assert.equal(formatClock(timeLeft(0.01)), '10:00');
  assert.equal(formatClock(timeLeft(1)), '9:59');
  assert.equal(formatClock(timeLeft(59.5)), '9:01');
  assert.equal(formatClock(timeLeft(540)), '1:00');
  assert.equal(formatClock(timeLeft(599.2)), '0:01');
  assert.equal(formatClock(timeLeft(RULES.matchTime - 1e-9)), '0:00', 'the float sum of the steps');
  assert.equal(formatClock(timeLeft(1000)), '0:00');
  assert.equal(formatClock(NaN), '0:00');
});

test('the end screen\'s title and reason', () => {
  const won = { winner: 0, reason: 'base' };
  assert.equal(resultTitle(won, 0), 'Victory'); // brand B's voice (#108)
  assert.equal(resultTitle(won, 1), 'Defeat');
  assert.equal(resultTitle({ winner: null, reason: 'draw' }, 0), 'Stalemate');
  assert.equal(resultKicker(599.2), 'Match result · 10:00', 'the time played, as the clock rounds');
  assert.equal(resultKicker(120), 'Match result · 2:00');
  assert.equal(resultKicker(2000), 'Match result · 10:00');
  assert.equal(resultTitle(null, 0), '');
  assert.match(reasonText(won, 0, 100), /The enemy HQ is destroyed/);
  assert.match(reasonText(won, 1, 100), /Your HQ is destroyed/);
  assert.match(reasonText({ winner: 0, reason: 'damage' }, 0, 900), /enemy HQ had taken more damage/);
  assert.match(reasonText({ winner: 0, reason: 'damage' }, 1, 900), /your HQ had taken more damage/);
  assert.match(reasonText({ winner: null, reason: 'damage' }, 0, 900), /equal damage/);
  assert.match(reasonText({ winner: null, reason: 'draw' }, 0, 120), /same moment/);
  assert.match(reasonText({ winner: null, reason: 'draw' }, 0, 900), /same moment/, 'a wipe in the clock\'s last step is still a wipe (the reason decides, not the time)');
  assert.equal(reasonText({ winner: 0, reason: 'something new' }, 0, 1), 'That\'s the show.');
});

test('health bars: only damaged tanks (never for selected), tone by what is left', () => {
  const full = { kind: 'light', hp: RULES.light.hp };
  assert.equal(healthBar(full), null, 'full health: no bar, selected or not');
  assert.deepEqual(healthBar({ kind: 'heavy', hp: 0.75 * RULES.heavy.hp }), { fill: 0.75, tone: 'ok' });
  assert.equal(healthBar({ kind: 'heavy', hp: 0.5 * RULES.heavy.hp }).tone, 'low');
  assert.equal(healthBar({ kind: 'light', hp: 25 }).tone, 'critical');
  assert.equal(healthBar({ kind: 'light', hp: 0 }), null, 'a destroyed tank has none');
  assert.equal(healthBar({ kind: 'mystery', hp: 5 }), null);
});

test('healthBarInto writes into the slot it is given and says whether a bar shows', () => {
  const slot = { x: 7, y: 8, fill: 0, tone: '' };
  assert.equal(healthBarInto({ kind: 'heavy', hp: 0.5 * RULES.heavy.hp }, slot), true);
  assert.deepEqual(slot, { x: 7, y: 8, fill: 0.5, tone: 'low' });
  assert.equal(healthBarInto({ kind: 'light', hp: RULES.light.hp }, slot), false, 'full health');
  assert.equal(healthBarInto({ kind: 'light', hp: 0 }, slot), false);
});

test('a health bar under the match HUD is hidden (it would cross the HUD labels)', () => {
  // The HUD at the top centre of an 844 x 390 phone.
  const hud = { left: 340, top: 8, right: 504, bottom: 62 };
  assert.equal(barUnder(422, 40, hud), true, 'in the middle of it');
  assert.equal(barUnder(500, 70, hud), true, 'its box (above the point) touches the HUD');
  assert.equal(barUnder(422, 62 - BAR_BOX.top + AVOID_MARGIN + 1, hud), false, 'just below it, past the margin');
  assert.equal(barUnder(504 - BAR_BOX.left + AVOID_MARGIN + 1, 30, hud), false, 'beside it');
  assert.equal(barUnder(422, 200, hud), false);
  assert.equal(barUnder(422, 40, null), false, 'nothing to avoid');
  assert.equal(barUnder(422, 40, { left: 0, top: 0, right: 0, bottom: 0 }), false, 'a hidden HUD');
});

test('[Rematch] takes a tap only REMATCH_ARM_MS after the end card appeared', () => {
  assert.equal(rematchArmed(null, 1e6), false, 'no card');
  assert.equal(rematchArmed(1000, 1000), false, 'the tap that lands as the result comes');
  assert.equal(rematchArmed(1000, 1000 + REMATCH_ARM_MS - 1), false);
  assert.equal(rematchArmed(1000, 1000 + REMATCH_ARM_MS), true);
  assert.ok(REMATCH_ARM_MS >= 500 && REMATCH_ARM_MS <= 1000);
});

test('health bars avoid a HUD that was hidden when they were first drawn (the online lobby)', () => {
  // A minimal DOM: elements with hidden, style, dataset and children.
  const el = () => ({ hidden: false, style: {}, dataset: {}, children: [], className: '', setAttribute() {}, appendChild(c) { this.children.push(c); } });
  const saved = { document: globalThis.document, addEventListener: globalThis.addEventListener };
  globalThis.document = { createElement: el };
  globalThis.addEventListener = () => {};
  try {
    let rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; // display: none
    let reads = 0;
    const hud = { getBoundingClientRect() { reads++; return rect; } };
    const bars = createHealthBars(el(), { avoid: hud });
    const shown = () => bars.element.children.filter((b) => !b.hidden).length;
    const under = [{ x: 422, y: 40, fill: 0.5, tone: 'low' }];
    bars.update(under, 0); // the lobby: no tanks, the HUD hidden
    bars.update(under, 1);
    assert.equal(shown(), 1, 'nothing to avoid while the HUD is hidden');
    rect = { left: 340, top: 8, right: 504, bottom: 62, width: 164, height: 54 }; // the match is on
    bars.update(under, 1);
    assert.equal(shown(), 0, 'the shown HUD is avoided without a resize');
    const n = reads;
    bars.update(under, 1);
    assert.equal(reads, n, 'a shown HUD is read once, not every frame');
  } finally {
    globalThis.document = saved.document;
    globalThis.addEventListener = saved.addEventListener;
  }
});

test('hqLeftInto: the hit points of each side\'s HQ among the buildings the page knows: null for an unseen one, a side with only a ruin has 0', () => {
  const hp = RULES.structure.hq.hp, out = [0, 0];
  const s = (side, o = {}) => ({ id: 200000 + side, side, kind: 'hq', hp, built: 1, ruin: false, ...o });
  assert.deepEqual(hqLeftInto(out, [s(0, { hp: 900 })]), [900, null], 'the enemy HQ is not seen yet: its meter stays full');
  assert.deepEqual(hqLeftInto(out, [s(0), s(1, { hp: 0, ruin: true })]), [hp, 0]);
  assert.deepEqual(hqLeftInto(out, [s(0), s(1, { hp: 0, ruin: true }), s(1, { id: 200009, hp: 300 })]), [hp, 300], 'rebuilt: the standing one counts');
});

test('barColour: white at 100 %, dark yellow at 50 %, red at 0 %, smooth between (#173)', () => {
  const rgb = (f) => barColour(f).match(/\d+/g).map(Number);
  assert.deepEqual(rgb(1), [255, 255, 255]);
  assert.deepEqual(rgb(0.5), [201, 160, 0]);
  assert.deepEqual(rgb(0), [229, 57, 43]);
  assert.deepEqual(rgb(0.75), [228, 208, 128]); // halfway white - yellow
  assert.deepEqual(rgb(0.25), [215, 109, 22]); // halfway yellow - red
  assert.equal(barColour(2), barColour(1)); assert.equal(barColour(-1), barColour(0));
  for (let i = 0; i < 100; i++) assert.notEqual(barColour(i / 100), barColour((i + 1) / 100), 'every step differs');
});

test('the meters show hp shares per side from the viewer\'s side', () => {
  const hp = [RULES.structure.hq.hp, 0.5 * RULES.structure.hq.hp];
  assert.deepEqual(hqShares(hp, 0), { you: 1, enemy: 0.5 });
  assert.deepEqual(hqShares(hp, 1), { you: 0.5, enemy: 1 });
  assert.deepEqual(hqShares([-5, 9e9], 0), { you: 0, enemy: 1 }, 'clamped');
  assert.deepEqual(hqShares(null, 0), { you: 1, enemy: 1 }, 'no data: full');
});

test('the end card waits for the last blast only right after live frames (#45)', () => {
  assert.equal(endCardDelay(1000, 1016), END_DELAY_MS, 'live frames, then the result: after the blast');
  assert.equal(endCardDelay(1000, 1000 + LIVE_GAP_MS - 1), END_DELAY_MS);
  assert.equal(endCardDelay(1000, 1000 + LIVE_GAP_MS), 0, 'a gap (websocket reconnect, frozen tab): at once');
  assert.equal(endCardDelay(1000, 60000), 0);
  assert.equal(endCardDelay(null, 5), 0, 'fresh load into an ended match, or after leaving: at once');
  // a rematch: the next result comes after new live frames
  let live = 1000;
  assert.equal(endCardDelay(live, 1010), END_DELAY_MS);
  live = 90000; // frames of the new match
  assert.equal(endCardDelay(live, 90016), END_DELAY_MS);
  // #355: an HQ goes up first, also when the clock decided or a side left; a draw on the clock has none
  for (const r of [{ winner: 0, reason: 'base' }, { winner: 1, reason: 'damage' }, { winner: 1, reason: 'left' }, { winner: null, reason: 'draw' }]) {
    assert.equal(endCardDelay(live, 90016, r), endTimes(r).card, r.reason);
    assert.equal(endCardDelay(live, 95000, r), 0, 'a result there on arrival: at once');
  }
  assert.equal(endCardDelay(live, 90016, { winner: null, reason: 'damage' }), END_DELAY_MS);
});

test('playerLabels (issue #109): the welcome\'s names and avatars from this side\'s view; "You" / "Enemy" without them', async () => {
  const { playerLabels } = await import('../src/ui/match_hud.js');
  const players = [{ name: 'Rook_12', avatar: 3 }, { name: 'Iron Gull', avatar: 18 }];
  assert.deepEqual(playerLabels(players, 0), {
    you: { name: 'Rook_12', avatar: './assets/ui/avatars/03.jpg' }, enemy: { name: 'Iron Gull', avatar: './assets/ui/avatars/18.jpg' },
  });
  assert.equal(playerLabels(players, 1).you.name, 'Iron Gull');
  assert.deepEqual(playerLabels(null, 0), { you: { name: 'You', avatar: null }, enemy: { name: 'Enemy', avatar: null } });
  assert.deepEqual(playerLabels([{ name: '<b>', avatar: 99 }, null], 0).you, { name: 'You', avatar: null }, 'an invalid profile is never shown');
});

test('reasonText: a left match reads from both sides (#176)', () => {
  assert.match(reasonText({ winner: 0, reason: 'left' }, 0, 10), /opponent left/);
  assert.match(reasonText({ winner: 0, reason: 'left' }, 1, 10), /You left/);
});

test('issue #169: a ranked unit keeps a slot at full health (chevrons only), a damaged one shows bar and chevrons', () => {
  const out = {};
  assert.equal(unitBarInto({ kind: 'light', hp: RULES.light.hp }, out), false, 'unranked, unhurt: no slot');
  assert.equal(unitBarInto({ kind: 'light', hp: RULES.light.hp, rank: 2 }, out), true);
  assert.deepEqual(out, { fill: 1, tone: 'ok', rank: 2, bar: false });
  assert.equal(unitBarInto({ kind: 'light', hp: RULES.light.hp / 2, rank: 3 }, out), true);
  assert.deepEqual([out.rank, out.bar, out.fill], [3, true, 0.5]);
  assert.equal(unitBarInto({ kind: 'light', hp: 0, rank: 3 }, out), false, 'a dead unit: nothing');
  const el = () => ({ hidden: false, style: {}, dataset: {}, children: [], className: '', setAttribute() {}, appendChild(c) { this.children.push(c); } });
  const saved = { document: globalThis.document, addEventListener: globalThis.addEventListener };
  globalThis.document = { createElement: el };
  globalThis.addEventListener = () => {};
  try {
    const bars = createHealthBars(el());
    bars.update([{ x: 100, y: 100, fill: 1, tone: 'ok', rank: 2, bar: false }, { x: 200, y: 100, fill: 0.5, tone: 'low', rank: 0, bar: true }], 2);
    const [a, b] = bars.element.children;
    assert.deepEqual([a.dataset.rank, a.dataset.bar, b.dataset.rank, b.dataset.bar], ['2', 'off', undefined, undefined]);
    bars.update([{ x: 100, y: 100, fill: 0.4, tone: 'low', rank: 0, bar: true }], 1); // the slot goes to an unranked, damaged unit
    assert.deepEqual([a.dataset.rank, a.dataset.bar], [undefined, undefined]);
    bars.update([{ x: 100, y: 100, fill: 1, tone: 'ok', rank: 0, bar: false, progress: 0.4 }], 1); // a hall of the HQ that rises (#385): its slot holds the progress alone
    assert.equal(a.dataset.bar, 'rise');
    assert.deepEqual([a.children[1].className, a.children[1].hidden, a.children[1].style.transform], ['health-progress', false, 'scaleX(0.4)']);
    bars.update([{ x: 100, y: 100, fill: 1, tone: 'ok', rank: 0, bar: false, progress: null, tag: 'power' }], 1); // finished, without power
    assert.deepEqual([a.dataset.bar, a.children[1].hidden], ['off', true]);
  } finally {
    globalThis.document = saved.document;
    globalThis.addEventListener = saved.addEventListener;
  }
});

test('#294: the end card names the HQ, never a Mule, a Workshop or a Tank Works', () => {
  for (const reason of ['base', 'damage', 'draw']) for (const winner of [0, 1, null]) for (const side of [0, 1]) {
    const text = reasonText({ winner, reason }, side, 100, undefined, [null, 800]);
    assert.ok(text.length > 0 && !/Mule|Workshop|Tank Works|never built/.test(text), text);
  }
  assert.equal(reasonText({ winner: 1, reason: 'base' }, 0, 100), 'Your HQ is destroyed.');
  assert.equal(reasonText({ winner: 1, reason: 'damage' }, 1, 100), 'Time ran out; the enemy HQ had taken more damage.');
});
