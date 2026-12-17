// The sandbox's buildings (ui/sandbox_build.js): ?sandbox&vsbot plays by the online rules: the HQ menu, a card, a spot, [✓] places a
// Workshop on the page's own match, the Bison unlocks once it stands, [Upgrade] runs, the fog hides an unseen enemy building.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { orderMove, stepMatch } from '../src/sim/match.js';
import { RULES } from '../src/sim/rules.js';
import { structureMaxHp } from '../src/sim/structures.js';
import { createSandboxBuild } from '../src/ui/sandbox_build.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { pickSite } from '../src/sim/bot_build.js';
import { giveWorkshop } from './helpers/workshop.js';
import { plannedOf } from '../src/sim/jobs.js';
import { giveMule, hqMatch, hqOf, killHq, link, orderPlace } from './helpers/hq.js';

function setup(remembered = null) {
  const level = fixtureLevel();
  const match = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  const fired = [], views = [], planned = [];
  const structView = { update: (list) => views.push(list.map((k) => k.id)), setGhost() {}, setPlacement() {}, setPlanned(list) { planned.push(list.length); }, reset() {} };
  const selected = new Set(), selection = { count: () => selected.size, has: (id) => selected.has(id), clear() { selected.clear(); } };
  const mule = giveMule(match, 0);
  const b = createSandboxBuild({ level, structView, cues: { fire: (c) => fired.push(c) }, match: () => match, side: () => 0, wake() {}, selection, showSelection() {}, remembered });
  return { match, b, fired, views, selected, mule, planned };
}

test('sandbox: the HQ menu, the Workshop card, a spot and [✓] order a Workshop from a Mule; the Jackal unlocks when it stands', () => {
  const { match, b, fired, selected, mule } = setup();
  match.money[0] = 1000000;
  assert.equal(b.lockedBuy('light'), true, 'the Jackal is locked');
  assert.deepEqual(fired.slice(-1), ['refused']);
  b.frame(0.1, null);
  assert.ok(b.tapOwn((k) => k.kind === 'hq', false), 'a tap on the own HQ is used');
  assert.equal(b.menu(), 'hq', 'and opens its menu');
  const head = b.menuInto({});
  assert.deepEqual(head, { status: '', options: [] });
  b.pick('workshop');
  assert.equal(b.menu(), null, 'placing closes the menu');
  assert.equal(b.placing, 'workshop');
  b.frame(0.1, null);
  const h = pickSite(match, 0, 'workshop');
  assert.ok(b.tapPlace({ x: h.x, z: h.z }), 'the tap is used in placement mode');
  assert.ok(b.ghost);
  const r = b.confirm();
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(b.placing, null);
  const ws = () => match.structures.find((k) => k.kind === 'workshop');
  for (let i = 0; i < 900 && !ws(); i++) stepMatch(match);
  assert.equal(mule.jobs[0].structure, ws().id, 'its Mule drove there and started it');
  assert.equal(b.levels().workshop, 0, 'still rising');
  orderMove(match, 0, [mule.id], mule.x, mule.z + 20);
  b.frame(0.1, null);
  const half = (k) => k.id === ws().id;
  assert.equal(b.tapOwn(half, false), false, 'an unfinished building with no Mule selected: nothing');
  selected.add(mule.id);
  assert.equal(b.tapOwn(half, false), true, 'with one selected: it goes on with it');
  assert.deepEqual(mule.jobs.map((j) => [j.type, j.structure]), [['continue', ws().id]]);
  selected.clear();
  ws().built = 1;
  assert.equal(b.levels().workshop, 1);
  assert.equal(b.lockedBuy('light'), false, 'the Jackal unlocks');
  b.frame(0.1, null);
  b.openMenu('workshop');
  assert.equal(b.menu(), 'workshop', 'W opens the Workshop menu');
  assert.equal(b.menuInto({}).options[0].id, 'upgrade', 'its [Upgrade] is in the menu header');
  assert.deepEqual(b.optionsInto([]), '', 'not in the options bar');
  b.openMenu('hq');
  assert.equal(b.menu(), 'hq', 'one menu at a time: the HQ menu replaces the Workshop menu');
  assert.ok(b.tapOwn((k) => k.id === ws().id, false));
  assert.equal(b.menu(), 'workshop', 'and a tap on the Workshop replaces it again');
  b.openMenu(null);
  assert.equal(b.menu(), null, '[✕] / Escape closes it');
  b.openMenu('hq');
  killHq(match, 0);
  b.frame(0.1, null);
  assert.equal(b.selected, null, 'a fallen HQ is no longer selected');
  assert.equal(b.menu(), 'start', 'and without an HQ the one large HQ tile stands open, to place a new one (#236)');
  b.pick('workshop');
  assert.equal(b.placing, null, 'the Workshop is locked without an HQ');
  b.pick('hq');
  assert.equal(b.placing, 'hq');
});

test('sandbox: a tap on the own Workshop selects it, [Upgrade] runs orderUpgrade, an unseen enemy building stays hidden', () => {
  const { match, b, views } = setup();
  const ws = giveWorkshop(match, 0);
  const foe = giveWorkshop(match, 1);
  foe.seen = [false, true];
  match.money[0] = 500000;
  b.frame(0.1, null);
  assert.deepEqual(views.at(-1), [hqOf(match, 0).id, ws.id], 'own buildings drawn, the unseen enemy one not');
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

test('sandbox: a damaged gun and rocket turret each get a bar (#173)', () => {
  const { match, b } = setup();
  match.money[0] = 1e6;
  const turrets = ['gunTurret', 'rocketTurret'].map((kind, i) => {
    const r = orderPlace(match, 0, kind, 112, 150 + i * 14);
    assert.ok(r.ok, r.reason);
    const k = match.structures.find((x) => x.id === r.id);
    k.built = 1; k.hp = structureMaxHp(k);
    link(match, k); // on a cable: a turret without power gets the mark "No power" (#236), not a bar of health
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
  const live = { id: 950, side: 1, kind: 'workshop', x: 60, z: 60, heading: 0, hp: 100, built: 1, level: 1, length: 14, width: 12, height: 6 };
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

test('sandbox: an own full-health building that is upgrading shows its progress bar, deliberately (#173)', () => {
  const { match, b } = setup();
  const ws = giveWorkshop(match, 0);
  ws.upgrade = 0.4;
  b.frame(0.1, null);
  const got = [];
  b.barsInto((k) => { const it = {}; got.push(it); return it; });
  assert.equal(got.length, 1);
  assert.equal(got[0].progress, 0.4);
  assert.equal(got[0].fill, 1);
});

test('sandbox placing (#235): the outline is there at the pick, a tap on a bad spot moves it, [turn] turns it, [OK] there pays nothing', () => {
  const { match, b, fired } = setup();
  match.money[0] = 1000000;
  b.pick('workshop');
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
  assert.equal(b.placing, 'workshop', 'still placing');
  b.cancel();
  assert.equal(b.ghost, null);
});

test('sandbox placing (#235): the second tap of a double tap on [OK] does not reach the map', () => {
  const { match, b } = setup();
  match.money[0] = 1000000;
  const env = { width: 852, height: 393, safe: { x0: 24, y0: 24, x1: 828, y1: 369 }, project(x, y, z, out) { out.x = (x - 100) * 8 + 426; out.y = (z - 150) * 8 + 196; return true; }, ground() { return null; } };
  b.env = env;
  b.pick('workshop');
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

test('sandbox: an ordered place stays drawn until its Mule begins it (#235); the selected Mule takes the job', () => {
  const { match, b, selected, mule, planned } = setup();
  match.money[0] = 1000000;
  const other = giveMule(match, 0); // a second Mule, not selected... the first is
  selected.add(other.id);
  b.pick('workshop');
  b.frame(0.2, null);
  const h = pickSite(match, 0, 'workshop');
  b.placeAt(h.x, h.z, 0);
  b.frame(0.2, null);
  assert.equal(b.confirm().ok, true);
  assert.equal(plannedOf(match, 0).length, 1);
  assert.equal(other.jobs.length, 1, 'the selected Mule has the job, the other has none');
  assert.equal(mule.jobs.length, 0);
  planned.length = 0;
  b.frame(0.2, null);
  assert.deepEqual(planned, [1], 'one outline is told to the view');
  other.jobs[0].structure = 12345; // the Mule has begun: it is no longer a place
  b.frame(0.2, null);
  assert.equal(planned.at(-1), 0, 'and it goes when the job starts');
});

test('sandbox: the outline has its cable, no power is told on the spot, and a Plant that comes lifts it while the outline rests', () => {
  const { match, b } = setup(), was = RULES.power.hq, shown = [];
  match.money[0] = 1e6;
  const dom = { update() {}, setPlacement: (p, text, ok, kind, tone) => { if (p) shown.push([text, ok, tone]); } };
  b.env = { width: 852, height: 393, safe: { x0: 16, y0: 56, x1: 836, y1: 377 }, project: (x, y, z, o) => { o.x = 426; o.y = 200; return true; }, ground: () => null };
  try {
    RULES.power.hq = 0;
    b.frame(0.1, dom);
    b.pick('workshop');
    const h = pickSite(match, 0, 'workshop');
    b.placeAt(h.x, h.z);
    b.frame(0.1, dom);
    assert.deepEqual(shown.at(-1), ['No power: build a Plant', false, 'calm']);
    assert.equal(b.confirm().reason, 'power');
    RULES.power.hq = 2; match.cableRev++; // as when a source comes
    for (let i = 0; i < 4; i++) b.frame(0.1, dom);
    assert.deepEqual(shown.at(-1).slice(1), [true, 'price']);
    assert.match(shown.at(-1)[0], /^100K( \+ [\d.]+K cable)?$/);
    assert.equal(b.confirm().ok, true);
  } finally { RULES.power.hq = was; }
});
