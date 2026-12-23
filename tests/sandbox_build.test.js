// The sandbox's buildings (ui/sandbox_build.js): ?sandbox&vsbot plays by the online rules: the HQ menu, a card, a spot, [✓] places a
// building on the page's own match; an HQ extension's card orders it at once at its spot on the HQ (#295), its units unlock once it
// stands; the fog hides an unseen enemy building.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank } from '../src/sim/drive.js';
import { orderBuy, orderMove, stepMatch } from '../src/sim/match.js';
import { aftermathBusy, stepAftermath } from '../src/sim/aftermath.js';
import { canPlace, damageStructure, extensionSpot, structureMaxHp } from '../src/sim/structures.js';
import { RULES } from '../src/sim/rules.js';

const RULES_COST = (kind) => RULES.structure[kind].cost;
import { createSandboxBuild } from '../src/ui/sandbox_build.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { pickSite } from '../src/sim/bot_build.js';
import { giveWorkshop } from './helpers/workshop.js';
import { hqMatch, hqOf, killHq, link, orderPlace } from './helpers/hq.js';

/** A spot by side 0's HQ where `kind` fits (canPlace), facing the HQ's way. */
function nearHq(match, kind) {
  const hq = hqOf(match, 0);
  for (let d = 12; d <= RULES.build.hqRadius; d += 2) for (let a = 0; a < 48; a++) {
    const x = Math.round((hq.x + Math.cos(a / 48 * 2 * Math.PI) * d) / 2) * 2, z = Math.round((hq.z + Math.sin(a / 48 * 2 * Math.PI) * d) / 2) * 2;
    if (canPlace(match, 0, kind, x, z, hq.dir).ok) return { x, z, dir: hq.dir };
  }
  throw new Error(`no room for ${kind}`);
}

function setup(remembered = null) {
  const level = fixtureLevel();
  const match = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  const fired = [], views = [];
  const structView = { update: (list) => views.push(list.map((k) => k.id)), setGhost() {}, setPlacement() {}, reset() {} };
  const selected = new Set(), selection = { count: () => selected.size, has: (id) => selected.has(id), clear() { selected.clear(); } };
  const b = createSandboxBuild({ level, structView, cues: { fire: (c) => fired.push(c) }, match: () => match, side: () => 0, wake() {}, selection, showSelection() {}, remembered });
  return { match, b, fired, views, selected };
}

test('sandbox: the HQ menu and the wheeled extension\'s card order it at once at its spot (#295); the Jackal unlocks when it stands', () => {
  const { match, b, fired } = setup();
  match.money[0] = 1000000;
  assert.equal(b.lockedBuy('light'), true, 'the Jackal is locked');
  assert.deepEqual(fired.slice(-1), ['refused']);
  b.frame(0.1, null);
  assert.ok(b.tapOwn((k) => k.kind === 'hq', false), 'a tap on the own HQ is used');
  assert.equal(b.menu(), 'hq', 'and opens its menu');
  b.pick('extWheeled');
  assert.equal(b.placing, null, 'no placement mode: its place is fixed');
  assert.deepEqual(fired.slice(-1), ['move']);
  const ws = () => match.structures.find((k) => k.kind === 'extWheeled');
  const at = extensionSpot(hqOf(match, 0), 'extWheeled');
  assert.deepEqual([ws().x, ws().z, ws().dir], [at.x, at.z, at.dir], 'at its spot against the HQ, rising');
  assert.equal(match.money[0], 1000000 - RULES_COST('extWheeled'), 'paid');
  assert.equal(b.levels().extWheeled, 0, 'still rising');
  b.pick('extWheeled');
  assert.deepEqual(fired.slice(-1), ['refused'], 'one of each');
  b.frame(0.1, null);
  assert.equal(b.tapOwn((k) => k.id === ws().id, false), false, 'an unfinished building: nothing');
  ws().built = 1;
  link(match, ws()); // its power worked out, as the next step does
  assert.equal(b.levels().extWheeled, 1);
  assert.equal(b.lockedBuy('light'), false, 'the Jackal unlocks');
  b.frame(0.1, null);
  b.openMenu('extWheeled');
  assert.equal(b.menu(), 'extWheeled', 'W opens the wheeled extension\'s menu');
  assert.deepEqual(b.menuInto({}).options, [], 'no [Upgrade] (#295)');
  assert.deepEqual(b.optionsInto([]), '', 'not in the options bar');
  b.openMenu('hq');
  assert.equal(b.menu(), 'hq', 'one menu at a time: the HQ menu replaces it');
  assert.match(b.menuInto({}).status, /^Power: 1 of \d+ used$/, 'the HQ menu shows the power sum');
  assert.ok(b.tapOwn((k) => k.id === ws().id, false));
  assert.equal(b.menu(), 'extWheeled', 'and a tap on the extension replaces it again');
  b.openMenu(null);
  assert.equal(b.menu(), null, '[✕] / Escape closes it');
  b.openMenu('hq');
  killHq(match, 0);
  stepMatch(match);
  b.frame(0.1, null);
  assert.equal(b.selected, null, 'a fallen HQ is no longer selected');
  assert.equal(b.menu(), null, 'and nothing opens: the match is over, the HQ is never rebuilt');
  b.pick('hq');
  assert.equal(b.placing, null, 'no HQ can be placed');
});

test('sandbox: the halls stand until they go up after the HQ, then their ruins are drawn; none is bought again (#385)', () => {
  const { match, b, views } = setup();
  match.money[0] = 1000000;
  const hall = giveWorkshop(match, 0);
  damageStructure(match, hall, 100, null);
  b.frame(0.1, null);
  assert.equal(hall.ruin, false, 'a hit on a hall is the HQ\'s: the hall stands');
  assert.equal(hqOf(match, 0).hp, RULES.structure.hq.hp - 100);
  const hq = hqOf(match, 0);
  killHq(match, 0);
  stepMatch(match);
  b.frame(0.1, null);
  assert.ok(hq.ruin && !hall.ruin && views.at(-1).includes(hall.id), 'the hall still stands beside the ruin of its HQ');
  while (!hall.ruin && aftermathBusy(match)) stepAftermath(match);
  assert.ok(hall.ruin, 'and goes up after it');
  b.frame(0.1, null);
  assert.ok(views.at(-1).includes(hall.id) && views.at(-1).includes(hq.id), 'both ruins are drawn');
  b.pick('extWheeled');
  assert.equal(match.structures.filter((k) => k.kind === 'extWheeled').length, 1, 'and nothing is bought on them');
});

test('sandbox: an extension refused for an enemy unit on its spot says why in the build sheet (#295)', () => {
  const { match, b, fired } = setup();
  match.money[0] = 1000000;
  const at = extensionSpot(hqOf(match, 0), 'extWheeled');
  match.tanks.push(createTank({ id: match.nextId++, side: 1, kind: 'light', x: at.x, z: at.z }));
  stepMatch(match);
  b.frame(0.1, null);
  b.pick('extWheeled');
  assert.deepEqual(fired.slice(-1), ['refused']);
  assert.equal(b.line, 'A unit is in the way');
  assert.ok(!match.structures.some((k) => k.kind === 'extWheeled'));
});

test('sandbox: the build sheet is open while the HQ menu is (#294), and has no HQ, Mule or cable', () => {
  const { b } = setup();
  const seen = [];
  const sheet = { update(o) { seen.push(o); }, setPlacement() {}, setHintSpot() {} };
  b.frame(0.1, sheet);
  assert.equal(seen.at(-1).open, false);
  b.openMenu('hq');
  b.frame(0.1, sheet);
  assert.equal(seen.at(-1).open, true);
  for (const key of ['start', 'cableOn', 'buildings']) assert.ok(!(key in seen.at(-1)), key);
  b.openMenu('extWheeled'); // none stands: closes
  b.frame(0.1, sheet);
  assert.equal(seen.at(-1).open, false);
});

test('sandbox: a tap on the own extension selects it, its menu says what it builds, an unseen enemy building stays hidden', () => {
  const { match, b, views } = setup();
  const ws = giveWorkshop(match, 0);
  const foe = giveWorkshop(match, 1);
  foe.seen = [false, true];
  match.money[0] = 500000;
  b.frame(0.1, null);
  assert.deepEqual(views.at(-1), [hqOf(match, 0).id, ws.id], 'own buildings drawn, the unseen enemy one not');
  assert.ok(b.tapOwn((k) => k.id === ws.id, false));
  assert.equal(b.menu(), 'extWheeled');
  assert.equal(b.upgrade, undefined, 'no upgrade (#295)');
  assert.ok(orderBuy(match, 0, 'light').ok);
  for (let i = 0; i < 30; i++) stepMatch(match);
  b.frame(0.1, null);
  assert.match(b.menuInto({}).status, /^Building: Jackal \d+ %$/);
  assert.deepEqual(b.foes(), [], 'no target in the fog');
  foe.seen[0] = hqOf(match, 1).seen[0] = true; // who finds a hall finds the base (#385)
  b.frame(0.1, null);
  assert.deepEqual(b.foes().map((k) => [k.id, k.parts.map((p) => p.id)]), [[hqOf(match, 1).id, [hqOf(match, 1).id, foe.id]]], 'the base is one target, its hall a part of it');
});

test('sandbox: a damaged known building smokes from its roof, a full or unseen one does not; a base smokes from the HQ (#385)', () => {
  const { match, b } = setup();
  const own = hqOf(match, 0), foe = hqOf(match, 1), hall = giveWorkshop(match, 0);
  foe.seen = [false, true]; foe.hp = 10;
  b.frame(0.1, null);
  assert.deepEqual(b.smokeInto([]), [], 'full own, unseen enemy: no smoke');
  damageStructure(match, hall, own.hp - 100, null);
  assert.equal(own.hp, 100);
  const pts = b.smokeInto([{ id: 1 }]);
  assert.equal(pts.length, 1 + 3, 'the list kept, 3 roof points for the 12 x 16 m HQ, none for its hall');
  assert.equal(pts[1].maxHp, RULES.structure.hq.hp);
});

test('sandbox: a bar only over a damaged known building, never for a full one, selected or not (#173); a hall has none, it shows its HQ\'s (#385)', () => {
  const { match, b } = setup();
  const hq = hqOf(match, 0), hall = giveWorkshop(match, 0);
  b.frame(0.1, null);
  let slots = [];
  const place = (k) => { const it = { id: k.id }; slots.push(it); return it; };
  b.tapOwn((k) => k.id === hall.id, false); // selects the finished extension
  b.barsInto(place);
  assert.equal(slots.length, 0, 'full health, selected: no bar');
  damageStructure(match, hall, RULES.structure.hq.hp / 2, null);
  b.barsInto(place);
  assert.deepEqual(slots.map((it) => [it.id, it.fill, it.wide, it.bar]), [[hq.id, 0.5, true, true]], 'the base\'s one bar, over the HQ');
  hall.powered = false; // without power it stands still: the tag alone, no bar of health
  slots = [];
  b.barsInto(place);
  const it = slots.find((k) => k.id === hall.id);
  assert.deepEqual([it.tag, it.bar, it.progress], ['nopower', false, null]);
});

test('sandbox: a damaged gun and rocket turret each get a bar (#173)', () => {
  const { match, b } = setup();
  match.money[0] = 1e6;
  const turrets = ['gunTurret', 'rocketTurret'].map((kind, i) => {
    const at = nearHq(match, kind); // #295: by the HQ, not ahead of it
    const r = orderPlace(match, 0, kind, at.x, at.z, at.dir);
    assert.ok(r.ok, r.reason);
    const k = match.structures.find((x) => x.id === r.id);
    k.built = 1; k.hp = structureMaxHp(k);
    link(match, k); // power worked out again: a turret without power gets the mark "No power", not a bar of health
    return k;
  });
  b.frame(0.1, null);
  const got = [];
  b.barsInto((k) => { const it = {}; got.push([k.kind, it]); return it; });
  assert.equal(got.length, 0, 'full health: none');
  for (const k of turrets) k.hp = structureMaxHp(k) / 2;
  b.barsInto((k) => { const it = {}; got.push([k.kind, it]); return it; });
  assert.deepEqual(got.map((g) => g[0]), ['gunTurret', 'rocketTurret']);
  assert.ok(got.every((g) => g[1].fill === 0.5));
});

test('sandbox: an enemy building shows its last-seen hp, not the live one (#173, story 14)', () => {
  const live = { id: 950, side: 1, kind: 'plant', x: 60, z: 60, heading: 0, hp: 100, built: 1, length: 10, width: 8, height: 5.6 };
  const seen = { ...live, hp: 0, memory: true };
  const { match, b } = setup(() => [seen]);
  seen.hp = structureMaxHp(live) * 0.8;
  match.structures.push(live);
  b.frame(0.1, null);
  const got = [];
  b.barsInto((k) => { const it = {}; got.push(it); return it; });
  assert.equal(got.length, 1, 'only the remembered copy');
  assert.equal(got[0].fill, 0.8, 'the last-seen hp');
});

test('sandbox: an own building that is rising shows its progress bar (#173; no upgrades since #295), a hall its progress alone (#385)', () => {
  const { match, b } = setup();
  match.money[0] = 1000000;
  const at = nearHq(match, 'plant'), r = orderPlace(match, 0, 'plant', at.x, at.z, at.dir), hall = giveWorkshop(match, 0);
  assert.ok(r.ok, r.reason);
  const plant = match.structures.find((k) => k.id === r.id);
  plant.built = 0.4; plant.hp = structureMaxHp(plant) * 0.4;
  hall.built = 0.4; hall.hp = structureMaxHp(hall) * 0.4;
  b.frame(0.1, null);
  const got = new Map();
  b.barsInto((k) => { const it = {}; got.set(k.kind, it); return it; });
  assert.deepEqual([...got.keys()].sort(), ['extWheeled', 'plant']);
  assert.deepEqual([got.get('plant').progress, got.get('plant').bar], [0.4, true]);
  assert.deepEqual([got.get('extWheeled').progress, got.get('extWheeled').bar], [0.4, false], 'no bar of health: it has none of its own');
});

test('sandbox placing (#235): the outline is there at the pick, a tap on a bad spot moves it, [turn] turns it, [OK] there pays nothing', () => {
  const { match, b, fired } = setup();
  match.money[0] = 1000000;
  b.pick('plant');
  assert.ok(b.ghost, 'an outline from the start, no tap needed');
  assert.ok(b.ghost.dir === 0 || b.ghost.dir === 2 || b.ghost.dir === 1 || b.ghost.dir === 3);
  const dir = b.ghost.dir;
  b.turn();
  assert.equal(b.ghost.dir, (dir + 1) % 4);
  b.tapPlace({ x: -300, z: -300 }); // out in the sea
  assert.equal(b.ghost.x < 0, true, 'the outline went there although it does not fit');
  const r = b.confirm();
  assert.equal(r.ok, false);
  assert.ok(r.reason);
  assert.deepEqual(fired.slice(-1), ['refused']);
  assert.equal(match.money[0], 1000000, 'nothing paid');
  assert.equal(b.placing, 'plant', 'still placing');
  b.cancel();
  assert.equal(b.ghost, null);
});

test('sandbox placing (#235): the second tap of a double tap on [OK] does not reach the map', () => {
  const { match, b } = setup();
  match.money[0] = 1000000;
  const env = { width: 852, height: 393, safe: { x0: 24, y0: 24, x1: 828, y1: 369 }, project(x, y, z, out) { out.x = (x - 100) * 8 + 426; out.y = (z - 150) * 8 + 196; return true; }, ground() { return null; } };
  b.env = env;
  b.pick('plant');
  const h = pickSite(match, 0, 'plant');
  b.placeAt(h.x, h.z, 0);
  const dock = []; // the dock as the page's DOM shows it
  const buildMode = { update() {}, setPlacement(p) { if (p) dock.push(p); }, setHintSpot() {} };
  b.frame(0.1, buildMode);
  assert.ok(dock.length, 'the dock was shown');
  const p = dock.at(-1), t0 = performance.now();
  b.confirm();
  assert.equal(b.placeSwallow(p.x + 30, p.y + 30, t0 + 100), true, 'a tap on the dock\'s place just after [OK]');
  assert.equal(b.placeSwallow(p.x + 30, p.y + 30, t0 + 600), false, 'later it is a tap');
  assert.equal(b.placeSwallow(5, 5, t0 + 100), false, 'elsewhere it is a tap');
});
