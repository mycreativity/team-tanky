import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPTION_DEFS, optionButtons, toggleTarget, artilleryStatus, radarStatus, optionTile, hqStatus } from '../src/ui/options_bar.js';
import { RULES } from '../src/sim/rules.js';
import { formatPrice } from '../src/ui/money_format.js';

const light = (id) => ({ id, kind: 'light' });

test('#294: no repair, no Automatic, no Mule upgrade; a damaged unit gets no button', () => {
  assert.deepEqual(optionButtons([light(1), light(2)]), []);
  assert.deepEqual(optionButtons([]), []);
  assert.deepEqual(optionButtons([light(1), { id: 3, kind: 'light', hp: 55 }]), []);
  for (const id of ['auto', 'repair', 'upgradeMule']) assert.ok(!OPTION_DEFS.some((d) => d.id === id), id);
});

test('a def added to defs adds a button and the descriptor code is unchanged', () => {
  const defs = [...OPTION_DEFS, { id: 'hold', label: 'Hold', toggle: true, appliesTo: (u) => u.kind === 'light' }];
  const b = optionButtons([light(1), { id: 2, kind: 'heavy' }], defs);
  assert.deepEqual(b.map((x) => x.id), ['hold']);
  assert.deepEqual(b[0].ids, [1]);
  assert.equal(b[0].on, false);
});

test('a tap toggles to the opposite of the current state for all applicable ids', () => {
  const arty = (id, deploy) => ({ id, kind: 'artillery', deploy });
  const [off] = optionButtons([arty(1, 2), arty(2, 0)]);
  assert.equal(toggleTarget(off), true);
  const [on] = optionButtons([arty(1, 2), arty(2, 2)]);
  assert.equal(toggleTarget(on), false);
});

test('the Scorpion (story 01, issue #231): [Deploy] on while deploying or deployed and then labelled [Fold]; no [Fire], no [Auto]; its line; no building options (#295)', () => {
  const arty = (id, deploy, extra = {}) => ({ id, kind: 'artillery', hp: RULES.artillery.hp, deploy, unfold: 0, reload: 0, ...extra });
  const ids = (b) => b.map((x) => x.id);
  assert.deepEqual(ids(optionButtons([arty(1, 0), light(2)])), ['deploy'], 'packed: only [Deploy]');
  assert.ok(!OPTION_DEFS.some((d) => d.id === 'fire'), '[Fire] is gone');
  assert.ok(!OPTION_DEFS.some((d) => d.id === 'autoFire'), '[Auto] is gone: it fires by itself');
  assert.deepEqual(ids(optionButtons([arty(1, 1)])), ['deploy']);
  assert.deepEqual(ids(optionButtons([arty(1, 3)])), ['deploy']);
  assert.equal(optionButtons([arty(1, 0)])[0].on, false);
  assert.equal(optionButtons([arty(1, 2)])[0].on, true);
  assert.equal(optionButtons([arty(1, 1), arty(2, 0)])[0].on, false, 'one packed: off');
  assert.deepEqual([0, 1, 2, 3].map((d) => optionButtons([arty(1, d)])[0].label), ['Deploy', 'Fold', 'Fold', 'Deploy'], 'the issue\'s [Deploy/Fold]: Fold while deploying or deployed, Deploy while packed or folding');
  assert.equal(optionButtons([arty(1, 2), arty(2, 0)])[0].label, 'Deploy', 'one packed: Deploy');
  assert.equal(artilleryStatus(arty(1, 1, { unfold: 0.4 })), 'Deploying 40 %');
  assert.equal(artilleryStatus(arty(1, 2)), 'Auto');
  assert.equal(artilleryStatus(arty(1, 2, { reload: 11.2 })), 'Auto · Reloading 12 s');
  assert.equal(artilleryStatus(arty(1, 3)), 'Folding');
  assert.equal(artilleryStatus(arty(1, 2, { volley: { left: 1 } })), 'Auto · Firing');
  assert.equal(artilleryStatus(arty(1, 2, { wait: 'fast', reload: 5 })), 'Waiting: targets too fast', 'only fast drivers in range: it says why it is quiet');
  assert.equal(artilleryStatus(arty(1, 2, { wait: 'none' })), 'Auto', 'nothing in range');
  assert.equal(artilleryStatus(arty(1, 2, { wait: null, reload: 3.2 })), 'Auto · Reloading 4 s');
  assert.equal(artilleryStatus(light(1)), '');
  for (const kind of ['extWheeled', 'extTracked', 'hq']) assert.deepEqual(optionButtons([{ id: 9, kind, building: true, built: 1 }]), [], `${kind}: no [Upgrade] or [Rocket rack] (#295)`);
  assert.ok(!OPTION_DEFS.some((d) => d.id === 'upgrade' || d.id === 'rack'));
});

// Issue #111: the selection line shows the selected units' tactical numbers, as on their plates.
test('selectionLabel: one unit by name and number, several by numbers (at most five, then +n), none without a number or for a building', async () => {
  const { selectionLabel } = await import('../src/ui/options_bar.js');
  assert.equal(selectionLabel([{ kind: 'heavy', serial: 14 }]), 'Bison #14');
  assert.equal(selectionLabel([{ kind: 'buggy', serial: 99 }]), 'Hare #99');
  assert.equal(selectionLabel([{ kind: 'heavy', serial: 14 }, { kind: 'light', serial: 25 }, { kind: 'buggy', serial: 36 }]), '#14 #25 #36');
  const seven = [11, 12, 13, 14, 15, 16, 17].map((serial) => ({ kind: 'light', serial }));
  assert.equal(selectionLabel(seven), '#11 #12 #13 #14 #15 +2');
  assert.equal(selectionLabel([]), '');
  assert.equal(selectionLabel([{ kind: 'heavy', serial: 0 }]), '', 'an older tuple without a number');
  assert.equal(selectionLabel([{ kind: 'extWheeled', building: true, serial: 12 }]), '');
});

test('issue #106: an action tile shows an icon and a short word, or the price of an option that costs money; [Deploy] reads [Fold] when on', () => {
  const arty = (deploy) => ({ id: 3, kind: 'artillery', hp: RULES.artillery.hp, deploy });
  const tiles = (u) => optionButtons([u], OPTION_DEFS).map(optionTile);
  assert.deepEqual(tiles(arty(0)), [{ icon: 'deploy', text: 'Deploy' }]);
  assert.deepEqual(tiles(arty(2)), [{ icon: 'fold', text: 'Fold' }]);
  assert.deepEqual(optionTile({ id: 'buyAir', label: 'Dragonfly', price: RULES.cost.dragonfly }), { icon: 'unit', text: formatPrice(RULES.cost.dragonfly) }, 'an option that costs money: its price');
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

test('issue #169: the chevrons show over whichever line the one selected unit has (a Scorpion\'s)', async () => {
  const { createOptionsBar } = await import('../src/ui/options_bar.js');
  const el = () => ({ hidden: false, style: {}, dataset: {}, children: [], className: '', classList: { toggle() {} }, setAttribute() {}, append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); }, replaceChildren() { this.children = []; }, contains() { return false; }, addEventListener() {}, querySelector() { return null; } });
  const saved = globalThis.document;
  globalThis.document = { createElement: el, activeElement: null, body: el(), getElementById: () => null };
  try {
    const parent = el();
    const bar = createOptionsBar(parent, { onToggle() {} });
    const status = parent.children[0];
    bar.update([{ id: 1, side: 0, kind: 'artillery', hp: 90, serial: 14, rank: 2, deploy: 2, reload: 0 }], 1e6);
    assert.equal(status.dataset.rank, '2');
    assert.doesNotMatch(status.textContent, /Rank/, 'the Scorpion\'s own line, with the chevrons over it');
    bar.update([{ id: 1, side: 0, kind: 'artillery', hp: 90, serial: 14, rank: 0, deploy: 2, reload: 0 }], 1e6);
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

test('#295: the HQ menu line: the power sum and what stopped, the one finished last first; nothing without an HQ', () => {
  const b = (id, kind, extra = {}) => ({ id, side: 0, kind, built: 1, ruin: false, powered: true, done: id, ...extra });
  const hq = b(1, 'hq');
  assert.equal(hqStatus([b(2, 'extWheeled')], 0), '', 'no HQ');
  assert.equal(hqStatus([hq], 0), `Power: 0 of ${RULES.power.hq} used`);
  const list = [hq, b(2, 'extWheeled'), b(3, 'extTracked'), b(4, 'gunTurret', { powered: false }), b(5, 'rocketTurret', { powered: false }), b(6, 'gunTurret', { side: 1, powered: false })];
  assert.equal(hqStatus(list, 0), `Power: 4 of ${RULES.power.hq} used · Stopped: Hornet, Badger`);
  assert.equal(hqStatus([...list, b(7, 'plant')], 0).startsWith(`Power: 4 of ${RULES.power.hq + RULES.power.plant} used`), true);
  assert.equal(hqStatus([hq, b(2, 'extWheeled', { built: 0.5, powered: false })], 0), `Power: 1 of ${RULES.power.hq} used`, 'a rising one counts but has not stopped');
});

test('a selected Owl (#390, J08ac): what its mast does; its name and number while it drives; no option', () => {
  const owl = (deploy, o = {}) => ({ id: 1, kind: 'radar', deploy, ...o });
  assert.deepEqual([owl(1, { unfold: 0.4 }), owl(1, { unfold: 1 }), owl(2), owl(3), owl(0), owl(undefined), { id: 2, kind: 'light', deploy: 2 }, null].map(radarStatus), ['Setting up 40 %', 'Setting up 99 %', 'Radar working', 'Folding', '', '', '', '']);
  assert.deepEqual(optionButtons([owl(2), owl(0)]), []);
});
