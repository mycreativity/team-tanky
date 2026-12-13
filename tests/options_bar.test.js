import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPTION_DEFS, optionButtons, toggleTarget, artilleryStatus, optionTile } from '../src/ui/options_bar.js';
import { RULES } from '../src/sim/rules.js';
import { formatPrice } from '../src/ui/money_format.js';

const salvage = (id, auto = false) => ({ id, kind: 'salvage', auto });
const light = (id) => ({ id, kind: 'light' });

test('no Automatic for a selection without a salvage tank; Repair (with its price) only for a damaged one; no second toggle', () => {
  assert.deepEqual(optionButtons([light(1), light(2)]), []);
  assert.deepEqual(optionButtons([]), []);
  const hurt = { id: 3, kind: 'light', hp: 55 };
  const b = optionButtons([light(1), hurt]);
  assert.deepEqual(b.map((x) => [x.id, x.ids]), [['repair', [3]]]);
  assert.equal(b[0].label, 'Repair · 32.5K'); // 55 hp x 590 per hp = 32450: a price, shown rounded up (issue #32 R7)
  assert.equal(b[0].toggle, false);
  for (const busy of [{ repair: { phase: 'go' } }, { tow: {} }, { exit: { arrived: false } }]) assert.deepEqual(optionButtons([{ ...hurt, ...busy }]), []);
});

test('Automatic is listed for a selection with a salvage tank and applies to the salvage tanks only (ids)', () => {
  const b = optionButtons([light(1), salvage(2), salvage(3)]).filter((x) => x.id === 'auto');
  assert.equal(b.length, 1);
  assert.equal(b[0].id, 'auto');
  assert.equal(b[0].label, 'Automatic');
  assert.equal(b[0].toggle, true);
  assert.deepEqual(b[0].ids, [2, 3]);
  assert.equal(OPTION_DEFS[0].id, 'auto');
});

test('on only when every selected salvage tank is auto (two tanks, one on: off)', () => {
  assert.equal(optionButtons([salvage(1, true), salvage(2, true)])[0].on, true);
  assert.equal(optionButtons([salvage(1, true), salvage(2, false)])[0].on, false);
  assert.equal(optionButtons([salvage(1, true), light(2)])[0].on, true, 'a combat tank does not count');
});

test('a def added to defs adds a button and the descriptor code is unchanged', () => {
  const defs = [...OPTION_DEFS, { id: 'hold', label: 'Hold', toggle: true, appliesTo: (u) => u.kind === 'light' }];
  const b = optionButtons([light(1), salvage(2)], defs);
  assert.deepEqual(b.map((x) => x.id), ['auto', 'hold']);
  assert.deepEqual(b[1].ids, [1]);
  assert.equal(b[1].on, false);
});

test('a tap toggles to the opposite of the current state for all applicable ids', () => {
  const [off] = optionButtons([salvage(1, true), salvage(2, false)]);
  assert.equal(toggleTarget(off), true);
  const [on] = optionButtons([salvage(1, true), salvage(2, true)]);
  assert.equal(toggleTarget(on), false);
});

test('the Scorpion (story 01, issue #160): [Deploy] on while deploying or deployed and then labelled [Fold]; [Fire] is gone, [Auto] shows deploying or deployed and is lit on auto-fire; its line; the Rocket rack on a level-2 Workshop', () => {
  const arty = (id, deploy, extra = {}) => ({ id, kind: 'artillery', hp: RULES.artillery.hp, deploy, unfold: 0, reload: 0, fire: null, ...extra });
  const ids = (b) => b.map((x) => x.id);
  assert.deepEqual(ids(optionButtons([arty(1, 0), light(2)])), ['deploy'], 'packed: no [Fire], no [Auto]');
  assert.ok(!OPTION_DEFS.some((d) => d.id === 'fire'), '[Fire] is gone');
  assert.deepEqual(ids(optionButtons([arty(1, 1)])), ['deploy', 'autoFire']);
  assert.deepEqual(ids(optionButtons([arty(1, 3)])), ['deploy'], 'folding: no [Auto]');
  assert.equal(optionButtons([arty(1, 0)])[0].on, false);
  assert.equal(optionButtons([arty(1, 2)])[0].on, true);
  assert.equal(optionButtons([arty(1, 1), arty(2, 0)])[0].on, false, 'one packed: off');
  assert.deepEqual([0, 1, 2, 3].map((d) => optionButtons([arty(1, d)])[0].label), ['Deploy', 'Fold', 'Fold', 'Deploy'], 'the issue\'s [Deploy/Fold]: Fold while deploying or deployed, Deploy while packed or folding');
  assert.equal(optionButtons([arty(1, 2), arty(2, 0)])[0].label, 'Deploy', 'one packed: Deploy');
  const auto = (u) => optionButtons([u])[1];
  assert.deepEqual([auto(arty(1, 2)).label, auto(arty(1, 2)).on, auto(arty(1, 2)).ids], ['Auto', true, [1]], 'lit on auto-fire');
  assert.equal(auto(arty(1, 2, { fire: { x: 300, z: 140 } })).on, false, 'a manual target: not lit; a tap clears it');
  assert.equal(auto(arty(1, 2, { fire: { id: 5, kind: 'heavy' } })).on, false);
  assert.equal(artilleryStatus(arty(1, 1, { unfold: 0.4 })), 'Deploying 40 %');
  assert.equal(artilleryStatus(arty(1, 2)), 'Auto');
  assert.equal(artilleryStatus(arty(1, 2, { fire: { id: 5, kind: 'heavy' } })), 'Target: Bison');
  assert.equal(artilleryStatus(arty(1, 2, { fire: { id: 1000005, kind: 'workshop' } })), 'Target: Workshop');
  assert.equal(artilleryStatus(arty(1, 2, { fire: { id: -2, kind: 'hq' } })), 'Target: HQ');
  assert.equal(artilleryStatus(arty(1, 2, { fire: { x: 300, z: 140 } })), 'Target: ground');
  assert.equal(artilleryStatus(arty(1, 2, { reload: 11.2 })), 'Auto · Reloading 12 s');
  assert.equal(artilleryStatus(arty(1, 3)), 'Folding');
  assert.equal(artilleryStatus(arty(1, 2, { volley: { left: 1 } })), 'Auto · Firing');
  assert.equal(artilleryStatus(arty(1, 2), 'Scout it first: fire only at ground you see'), 'Scout it first: fire only at ground you see', 'a refused tap\'s reason');
  assert.equal(artilleryStatus(light(1)), '');
  const ws = (level, upgrade = 0) => ({ id: 9, kind: 'workshop', building: true, level, built: 1, upgrade });
  assert.deepEqual(optionButtons([ws(1)]).map((b) => [b.id, b.label]), [['upgrade', `Upgrade · ${formatPrice(RULES.structure.workshop.upgradeCost)}`]]);
  assert.deepEqual(optionButtons([ws(2)]).map((b) => [b.id, b.label]), [['rack', `Rocket rack · ${formatPrice(RULES.structure.workshop.rackCost)}`]]);
  assert.equal(optionButtons([ws(2, 0.5)])[0].busy, true);
  assert.deepEqual(optionButtons([ws(3)]), []);
});

// Issue #111: the selection line shows the selected units' tactical numbers, as on their plates.
test('selectionLabel: one unit by name and number, several by numbers (at most five, then +n), none without a number or for a building', async () => {
  const { selectionLabel } = await import('../src/ui/options_bar.js');
  assert.equal(selectionLabel([{ kind: 'heavy', serial: 14 }]), 'Bison #14');
  assert.equal(selectionLabel([{ kind: 'buggy', serial: 99 }]), 'Hare #99');
  assert.equal(selectionLabel([{ kind: 'heavy', serial: 14 }, { kind: 'light', serial: 25 }, { kind: 'salvage', serial: 36 }]), '#14 #25 #36');
  const seven = [11, 12, 13, 14, 15, 16, 17].map((serial) => ({ kind: 'light', serial }));
  assert.equal(selectionLabel(seven), '#11 #12 #13 #14 #15 +2');
  assert.equal(selectionLabel([]), '');
  assert.equal(selectionLabel([{ kind: 'heavy', serial: 0 }]), '', 'an older tuple without a number');
  assert.equal(selectionLabel([{ kind: 'workshop', building: true, serial: 12 }]), '');
});

test('issue #106: an action tile shows an icon and a short word, or the price of an option that costs money; [Deploy] reads [Fold] when on', () => {
  const hurt = { id: 1, kind: 'heavy', hp: RULES.heavy.hp - 55 };
  const [repair] = optionButtons([hurt]);
  assert.deepEqual(optionTile(repair), { icon: 'repair', text: formatPrice(repair.price) });
  assert.deepEqual(optionTile(optionButtons([{ id: 2, kind: 'salvage', hp: RULES.salvage.hp, auto: true }])[0]), { icon: 'auto', text: 'Auto' });
  const arty = (deploy) => ({ id: 3, kind: 'artillery', hp: RULES.artillery.hp, deploy });
  const tiles = (u, ctx) => optionButtons([u], OPTION_DEFS, ctx).map(optionTile);
  assert.deepEqual(tiles(arty(0)), [{ icon: 'deploy', text: 'Deploy' }]);
  assert.deepEqual(tiles(arty(2)), [{ icon: 'fold', text: 'Fold' }, { icon: 'auto', text: 'Auto' }], 'issue #160: [Auto] in place of [Fire]');
  const ws = { id: 9, building: true, kind: 'workshop', level: 1, built: 1, upgrade: 0, hp: 100 };
  assert.deepEqual(optionTile(optionButtons([ws])[0]), { icon: 'upgrade', text: formatPrice(RULES.structure.workshop.upgradeCost) });
  assert.deepEqual(optionTile({ id: 'hold', label: 'Hold', on: false }), { icon: null, text: 'Hold' }, 'an option without a look: its label');
});

test('issue #169: one selected unit with a rank shows it on the selection line, with its chevrons; several show none', async () => {
  const { selectionLabel, selectionRank } = await import('../src/ui/options_bar.js');
  assert.equal(selectionLabel([{ kind: 'heavy', serial: 14, rank: 2 }]), 'Bison #14 · Rank 2');
  assert.equal(selectionRank([{ kind: 'heavy', serial: 14, rank: 2 }]), 2);
  assert.equal(selectionRank([{ kind: 'heavy', serial: 14, rank: 0 }]), 0);
  assert.equal(selectionLabel([{ kind: 'heavy', serial: 14, rank: 2 }, { kind: 'light', serial: 25, rank: 1 }]), '#14 #25');
  assert.equal(selectionRank([{ kind: 'heavy', serial: 14, rank: 2 }, { kind: 'light', serial: 25, rank: 1 }]), 0);
});

test('issue #169: the chevrons show over whichever line the one selected unit has (a Scorpion\'s, a repair trip\'s)', async () => {
  const { createOptionsBar } = await import('../src/ui/options_bar.js');
  const el = () => ({ hidden: false, style: {}, dataset: {}, children: [], className: '', classList: { toggle() {} }, setAttribute() {}, append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); }, replaceChildren() { this.children = []; }, contains() { return false; }, addEventListener() {}, querySelector() { return null; } });
  const saved = globalThis.document;
  globalThis.document = { createElement: el, activeElement: null, body: el(), getElementById: () => null };
  try {
    const parent = el();
    const bar = createOptionsBar(parent, { onToggle() {} });
    const status = parent.children[0];
    bar.update([{ id: 1, side: 0, kind: 'artillery', hp: 90, serial: 14, rank: 2, deploy: 2, reload: 0, fire: null }], 1e6);
    assert.equal(status.dataset.rank, '2');
    assert.doesNotMatch(status.textContent, /Rank/, 'the Scorpion\'s own line, with the chevrons over it');
    bar.update([{ id: 1, side: 0, kind: 'artillery', hp: 90, serial: 14, rank: 0, deploy: 2, reload: 0, fire: null }], 1e6);
    assert.equal(status.dataset.rank, undefined);
  } finally {
    globalThis.document = saved;
  }
});

test('issue #169: the rank text and the chevrons agree, also for a ranked unit without a plate number', async () => {
  const { selectionLabel, selectionRank } = await import('../src/ui/options_bar.js');
  assert.equal(selectionLabel([{ kind: 'light', serial: 0, rank: 1 }]), 'Jackal · Rank 1');
  assert.equal(selectionRank([{ kind: 'light', serial: 0, rank: 1 }]), 1);
  assert.equal(selectionLabel([{ kind: 'light', serial: 0, rank: 0 }]), '', 'no number, no rank: no line, as before');
  const two = [{ kind: 'heavy', serial: 14, rank: 2 }, { kind: 'light', serial: 0, rank: 1 }];
  assert.equal(selectionLabel(two), 'Bison #14', 'two units: no rank text ...');
  assert.equal(selectionRank(two), 0, '... and no chevrons');
});
