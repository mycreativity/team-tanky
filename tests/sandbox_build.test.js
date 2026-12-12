// The sandbox's buildings (ui/sandbox_build.js): ?sandbox&vsbot plays by the online rules: the HQ menu, a card, a hex, [✓] places a
// Workshop on the page's own match, the Bison unlocks once it stands, [Upgrade] runs, the fog hides an unseen enemy building.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch, stepMatch } from '../src/sim/match.js';
import { candidateHexes, canPlace } from '../src/sim/structures.js';
import { createSandboxBuild } from '../src/ui/sandbox_build.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { giveWorkshop } from './helpers/workshop.js';

function setup() {
  const level = fixtureLevel();
  const match = createMatch(level, buildNavGrid(level), { mode: 'duel', opening: false, seed: 1 });
  const fired = [], views = [];
  const structView = { update: (list) => views.push(list.map((k) => k.id)), setGhost() {}, reset() {} };
  const selection = { count: () => 0, clear() {} };
  const b = createSandboxBuild({ level, terrain: null, structView, cues: { fire: (c) => fired.push(c) }, match: () => match, side: () => 0, wake() {}, selection, showSelection() {} });
  return { match, b, fired, views };
}

test('sandbox: the HQ menu, the Workshop card, a hex and [✓] place a Workshop on the match; the Bison unlocks when it stands', () => {
  const { match, b, fired } = setup();
  match.money[0] = 1000000;
  assert.equal(b.lockedBuy('heavy'), true, 'the Bison is locked');
  assert.deepEqual(fired.slice(-1), ['refused']);
  assert.ok(b.tapOwn(() => false, false, true), 'a tap on the own HQ is used');
  assert.equal(b.menu(), 'hq', 'and opens its menu');
  const head = b.menuInto({});
  assert.deepEqual(head, { status: '', options: [] });
  b.pick('workshop');
  assert.equal(b.menu(), null, 'placing closes the menu');
  assert.equal(b.placing, 'workshop');
  b.frame(0.1, null);
  const h = candidateHexes(match, 0, 'workshop').find((c) => canPlace(match, 0, 'workshop', c.x, c.z));
  assert.ok(b.tapPlace({ x: h.x, z: h.z }), 'the tap is used in placement mode');
  assert.ok(b.ghost);
  const r = b.confirm();
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(b.placing, null);
  assert.equal(match.money[0], 700000);
  const ws = match.structures.find((k) => k.kind === 'workshop');
  assert.equal(b.wsLevel(), 0, 'still rising');
  ws.built = 1;
  assert.equal(b.wsLevel(), 1);
  assert.equal(b.lockedBuy('heavy'), false, 'the Bison unlocks');
  b.frame(0.1, null);
  b.openMenu('workshop');
  assert.equal(b.menu(), 'workshop', 'W opens the Workshop menu');
  assert.equal(b.menuInto({}).options[0].id, 'upgrade', 'its [Upgrade] is in the menu header');
  assert.deepEqual(b.optionsInto([]), '', 'not in the options bar');
  b.openMenu('hq');
  assert.equal(b.menu(), 'hq', 'one menu at a time: the HQ menu replaces the Workshop menu');
  assert.ok(b.tapOwn((k) => k.id === ws.id, false));
  assert.equal(b.menu(), 'workshop', 'and a tap on the Workshop replaces it again');
  b.openMenu(null);
  assert.equal(b.menu(), null, '[✕] / Escape closes it');
  b.openMenu('hq');
  match.hqs[0].hp = 0;
  b.frame(0.1, null);
  assert.equal(b.menu(), null, 'a fallen HQ closes its menu');
});

test('sandbox: a tap on the own Workshop selects it, [Upgrade] runs orderUpgrade, an unseen enemy building stays hidden', () => {
  const { match, b, views } = setup();
  const ws = giveWorkshop(match, 0);
  const foe = giveWorkshop(match, 1);
  foe.seen = [false, true];
  match.money[0] = 500000;
  b.frame(0.1, null);
  assert.deepEqual(views.at(-1), [ws.id], 'own building drawn, the unseen enemy one not');
  assert.ok(b.tapOwn((k) => k.id === ws.id, false));
  assert.equal(b.menu(), 'workshop');
  assert.ok(b.upgrade().ok);
  for (let i = 0; i < 30; i++) stepMatch(match);
  b.frame(0.1, null);
  assert.match(b.menuInto({}).status, /^Upgrading \d+ %$/);
  assert.deepEqual(b.foes(), [], 'no target in the fog');
  foe.seen[0] = true;
  b.frame(0.1, null);
  assert.equal(b.foes()[0].id, foe.id);
});

test('sandbox: a damaged known building smokes from its roof, a full or unseen one does not', () => {
  const { match, b } = setup();
  const ws = giveWorkshop(match, 0), foe = giveWorkshop(match, 1);
  foe.seen = [false, true]; foe.hp = 10;
  b.frame(0.1, null);
  assert.deepEqual(b.smokeInto([]), [], 'full own, unseen enemy: no smoke');
  ws.hp = 100;
  const pts = b.smokeInto([{ id: 1 }]);
  assert.equal(pts.length, 1 + 3, 'the list kept, 3 roof points for the 14 x 12 m Workshop');
  assert.equal(pts[1].maxHp, 900);
});

test('sandbox: a bar only over a damaged known building, never for a full one, selected or not (#173)', () => {
  const { match, b } = setup();
  const ws = giveWorkshop(match, 0);
  b.frame(0.1, null);
  const slots = [];
  const place = (k) => { const it = { id: k.id }; slots.push(it); return it; };
  b.tapOwn((k) => k.id === ws.id, false); // selects the full-health Workshop
  b.barsInto(place);
  assert.equal(slots.length, 0, 'full health, selected: no bar');
  ws.hp = 450;
  b.barsInto(place);
  assert.equal(slots.length, 1);
  assert.equal(slots[0].fill, 0.5);
});
