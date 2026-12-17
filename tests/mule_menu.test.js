// Issue #236, the sandbox's side of the Mule menu: the start tile, the Mule's menu, the Cable tile, a tap on a cut cable, the marks on buildings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createSandboxBuild } from '../src/ui/sandbox_build.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { baseOf } from '../src/sim/match.js';
import { orderBuild, plannedOf } from '../src/sim/jobs.js';
import { damagePiece, startCable, joinCable, updatePower } from '../src/sim/power.js';
import { giveBuilding, giveMule, hqMatch, hqOf, killHq } from './helpers/hq.js';

function setup({ hq = true } = {}) {
  const level = fixtureLevel();
  const match = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, hqs: hq });
  const fired = [], selected = new Set();
  const selection = { count: () => selected.size, has: (id) => selected.has(id), clear() { selected.clear(); } };
  const mule = giveMule(match, 0);
  const structView = { update() {}, setGhost() {}, setPlacement() {}, setPlanned() {}, reset() {} };
  const b = createSandboxBuild({ level, structView, cues: { fire: (c) => fired.push(c) }, match: () => match, side: () => 0, wake() {}, selection, showSelection() {} });
  match.money[0] = 1e6;
  return { level, match, b, fired, selected, mule };
}
const at = (level, d) => { const p = baseOf(level, 0); return [p.x + d, p.z]; };

test('no HQ yet: the one large HQ tile and why nothing else can be bought, with nothing selected or with the Mule', () => {
  const { match, b, selected, mule } = setup({ hq: false });
  b.frame(0.1, null);
  assert.equal(b.menu(), 'start');
  assert.match(b.startNote(), /HQ first.*free/);
  selected.add(mule.id);
  assert.equal(b.menu(), 'start', 'the Mule selected: the same');
  // ordering the HQ ends it: the Mule's menu, no start tile
  const [x, z] = at(match.level, 20);
  assert.equal(orderBuild(match, 0, null, 'hq', x, z, 0).ok, true);
  b.frame(0.1, null);
  assert.equal(b.menu(), 'mule');
  assert.equal(b.startNote(), '');
  selected.clear();
  assert.equal(b.menu(), null, 'nothing selected: no menu');
});

test('a selected Mule opens its menu, the HQ opens only its own; a Workshop can be picked while the HQ is only ordered', () => {
  const { match, b, selected, mule } = setup({ hq: false });
  const [x, z] = at(match.level, 20);
  orderBuild(match, 0, null, 'hq', x, z, 0);
  selected.add(mule.id);
  b.frame(0.1, null);
  assert.equal(b.menu(), 'mule');
  const head = b.menuInto({});
  assert.match(head.status, /Mule/);
  assert.ok(head.options.some((o) => o.id === 'auto'), 'Automatic is a tile of the Mule menu');
  b.pick('workshop');
  assert.equal(b.placing, 'workshop', 'the rules take an HQ that is ordered as enough');
});

test('the Cable tile: two own buildings give a join order; with fewer than two it says so', () => {
  const { level, match, b, selected, mule, fired } = setup();
  selected.add(mule.id);
  b.frame(0.1, null);
  assert.equal(b.cable(), false);
  assert.match(b.line, /two buildings/);
  const p = baseOf(level, 0);
  const w = giveBuilding(match, 0, 'workshop', p.x + 40, p.z + 30);
  const hq = hqOf(match, 0);
  b.frame(4, null); // the notice is gone
  assert.equal(b.cable(), true);
  assert.match(b.line, /Tap two/);
  b.frame(0.1, null);
  const hit = (id) => (k) => k.id === id;
  assert.equal(b.tapOwn(hit(hq.id), false), true);
  assert.match(b.line, /Now tap/);
  const before = mule.jobs.length;
  assert.equal(b.tapOwn(hit(w.id), false), true);
  // the two are joined by giveBuilding's cable already: a refusal in words, no new job
  assert.equal(mule.jobs.length, before);
  assert.match(b.line, /joined already/);
  assert.equal(fired.at(-1), 'refused');
});

test('a tap on a cut cable of the own side orders a Mule to mend it; a whole one does nothing', () => {
  const { level, match, b, mule } = setup();
  const p = baseOf(level, 0);
  giveBuilding(match, 0, 'workshop', p.x + 40, p.z + 30);
  const cable = match.cables.find((c) => c.side === 0);
  const piece = cable.pieces[0];
  b.frame(0.1, null);
  const runs = [{ id: cable.id, side: 0, pieces: [piece] }];
  const project = (q) => ({ x: q.x * 10, y: q.z * 10, r: 0, onScreen: true });
  const tapAt = (px, py) => b.tapCable(px, py, project, false, runs);
  const mid = project({ x: piece.x, z: piece.z });
  assert.equal(tapAt(mid.x, mid.y), false, 'whole: nothing');
  damagePiece(match, piece, 9999);
  assert.equal(tapAt(mid.x, mid.y), true);
  assert.deepEqual(mule.jobs.map((j) => j.type), ['mend']);
  assert.equal(tapAt(mid.x, mid.y + 400), false, 'far from the line');
});

test('a rising building no Mule works on is Paused, a finished one without power says so', () => {
  const { level, match, b, mule } = setup();
  const p = baseOf(level, 0);
  const w = giveBuilding(match, 0, 'workshop', p.x + 40, p.z + 30);
  w.built = 0.4;
  b.frame(0.1, null);
  const tags = [];
  b.barsInto((k) => { const it = {}; tags.push([k.kind, it]); return it; });
  assert.deepEqual(tags.map(([k, it]) => [k, it.tag]), [['workshop', 'paused']]);
  mule.jobs = [{ type: 'build', state: 'work', wait: null, structure: w.id, kind: 'workshop' }];
  tags.length = 0;
  b.barsInto((k) => { const it = {}; tags.push([k.kind, it]); return it; });
  assert.ok(tags.every(([, it]) => !it.tag), 'a Mule at work: not paused');
  w.built = 1; w.powered = false;
  tags.length = 0;
  b.barsInto((k) => { const it = {}; tags.push([k.kind, it]); return it; });
  assert.equal(tags[0][1].tag, 'nopower');
});
