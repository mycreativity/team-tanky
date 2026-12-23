// The sandbox's buildings (ui/sandbox_build.js): ?sandbox&vsbot plays by the online rules: the HQ menu, a tile, a spot, [Build] places a
// building on the page's own match. An HQ extension too (#400): its outline starts against the HQ, so its tile and [Build] put it where it
// always stood; its units unlock once it stands; the fog hides an unseen enemy building.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank } from '../src/sim/drive.js';
import { orderBuy, orderMove, stepMatch } from '../src/sim/match.js';
import { aftermathBusy, stepAftermath } from '../src/sim/aftermath.js';
import { EXTENSIONS, canPlace, damageStructure, extensionSpot, structureMaxHp } from '../src/sim/structures.js';
import { RULES } from '../src/sim/rules.js';

const RULES_COST = (kind) => RULES.structure[kind].cost;
import { createSandboxBuild } from '../src/ui/sandbox_build.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { pickSite } from '../src/sim/bot_build.js';
import { giveWorkshop } from './helpers/workshop.js';
import { beside, giveBuilding, hqMatch, hqOf, killHq, link, orderPlace } from './helpers/hq.js';

/** A spot by side 0's HQ where `kind` fits (canPlace), facing the HQ's way. */
function nearHq(match, kind) {
  const hq = hqOf(match, 0);
  for (let d = 12; d <= RULES.build.hqRadius; d += 2) for (let a = 0; a < 48; a++) {
    const x = Math.round((hq.x + Math.cos(a / 48 * 2 * Math.PI) * d) / 2) * 2, z = Math.round((hq.z + Math.sin(a / 48 * 2 * Math.PI) * d) / 2) * 2;
    if (canPlace(match, 0, kind, x, z, hq.dir).ok) return { x, z, dir: hq.dir };
  }
  throw new Error(`no room for ${kind}`);
}

function setup(remembered = null, side = 0) {
  const level = fixtureLevel();
  const match = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  const fired = [], views = [];
  const structView = { update: (list) => views.push(list.map((k) => k.id)), setGhost() {}, setPlacement() {}, reset() {} };
  const selected = new Set(), selection = { count: () => selected.size, has: (id) => selected.has(id), clear() { selected.clear(); } };
  const b = createSandboxBuild({ level, structView, cues: { fire: (c) => fired.push(c) }, match: () => match, side: () => side, wake() {}, selection, showSelection() {}, remembered });
  return { match, b, fired, views, selected };
}

/** The screen of 852 x 393 seen straight from above, 8 px a metre, with (cx, cz) in the middle; and what the page is told of a placing (ui/build_mode.js). */
const screenOver = (cx, cz) => ({ width: 852, height: 393, safe: { x0: 24, y0: 24, x1: 828, y1: 369 }, project(x, y, z, out) { out.x = (x - cx) * 8 + 426; out.y = (z - cz) * 8 + 196; return true; }, ground: (x, y) => ({ x: (x - 426) / 8 + cx, z: (y - 196) / 8 + cz }) });
function fakeMode() {
  const seen = { kind: null, ok: null, reason: null };
  return { seen, update() {}, barSize: () => ({ w: 240, h: 74 }), setPlacement(kind, ok) { seen.kind = kind; seen.ok = kind ? ok : null; }, reasonSize: () => ({ w: 120, h: 26 }), setReason(p, text) { seen.reason = p ? text : null; } };
}
const hallOf = (match, kind) => match.structures.find((k) => k.kind === kind);

test('sandbox: the tile and then [Build] puts a hall where it always stood, against the HQ: one tap more than it was (#400); either hall, either side', () => {
  for (const side of [0, 1]) for (const kind of EXTENSIONS) {
    const { match, b, fired } = setup(null, side), at = extensionSpot(hqOf(match, side), kind);
    match.money[side] = 1000000;
    b.env = screenOver(at.x, at.z);
    b.frame(0.1, null);
    b.openMenu('hq');
    b.pick(kind);
    assert.deepEqual([b.placing, fired.at(-1), match.money[side], hallOf(match, kind)], [kind, 'button', 1000000, undefined], 'the first tap: the outline, nothing is built or paid');
    const mode = fakeMode();
    b.frame(0.1, mode);
    assert.equal(b.menu(), null, 'the tiles made room for the bar');
    assert.deepEqual([b.ghost.x, b.ghost.z, b.ghost.dir], [at.x, at.z, at.dir], 'the outline stands against the HQ');
    assert.deepEqual([mode.seen.kind, mode.seen.ok, mode.seen.reason], [kind, true, null]);
    assert.ok(b.confirm().ok);
    const s = hallOf(match, kind);
    assert.deepEqual([s.x, s.z, s.dir, fired.at(-1), b.placing], [at.x, at.z, at.dir, 'move', null], 'the second tap: it stands there, rising');
    assert.equal(match.money[side], 1000000 - RULES_COST(kind), 'paid once');
    b.frame(0.1, mode);
    assert.deepEqual([mode.seen.kind, mode.seen.reason], [null, null], 'and the bar is gone');
  }
});

test('sandbox: that also holds with the map moved away while the HQ\'s menu was open: the outline does not come along', () => {
  const { match, b } = setup(), at = extensionSpot(hqOf(match, 0), 'extTracked');
  match.money[0] = 1000000;
  b.env = screenOver(at.x + 120, at.z);
  b.frame(0.1, null);
  b.pick('extTracked');
  for (let i = 0; i < 10; i++) b.frame(0.1, fakeMode());
  assert.ok(b.confirm().ok);
  assert.deepEqual([hallOf(match, 'extTracked').x, hallOf(match, 'extTracked').z], [at.x, at.z]);
});

test('sandbox: a hall is dragged, tapped and turned like a Plant, and stands where its outline was; a turret is dragged and tapped, it does not turn', () => {
  for (const kind of ['extWheeled', 'plant', 'gunTurret']) {
    const { match, b } = setup(), hq = hqOf(match, 0), env = screenOver(hq.x, hq.z), px = (p) => { const o = {}; env.project(p.x, 0, p.z, o); return o; };
    match.money[0] = 1000000;
    b.env = env;
    b.frame(0.1, null);
    b.pick(kind);
    b.frame(0.1, null);
    const from = b.ghost, to = beside(hq, -2, 20), grab = px(from);
    assert.equal(b.placeDown(grab.x + 200, grab.y + 150), false, `${kind}: beside the outline the map moves`);
    assert.equal(b.placeDown(grab.x, grab.y), true, `${kind}: on it the outline is held`);
    b.placeMove(px(to).x, px(to).y);
    b.placeUp();
    assert.ok(Math.hypot(b.ghost.x - to.x, b.ghost.z - to.z) <= 1.5, `${kind}: dragged there`);
    const spot = beside(hq, -20, -2);
    assert.equal(b.tapPlace(spot), true, 'the tap is used');
    assert.ok(Math.hypot(b.ghost.x - spot.x, b.ghost.z - spot.z) <= 1.5, `${kind}: tapped there`);
    b.turn();
    assert.equal(b.ghost.dir, kind === 'gunTurret' ? from.dir : (from.dir + 1) % 4, `${kind}: turned`);
    const at = b.ghost, r = b.confirm();
    assert.ok(r.ok, `${kind}: ${r.reason}`);
    const s = hallOf(match, kind);
    assert.deepEqual([s.x, s.z, s.dir], [at.x, at.z, at.dir], `${kind}: built where its outline was`);
  }
});

test('sandbox: a hall too far from the HQ is refused at once, one an enemy drives under at [Build]: with the reason, still placing, nothing paid', () => {
  const { match, b, fired } = setup(), hq = hqOf(match, 0), mode = fakeMode();
  match.money[0] = 1000000;
  b.env = screenOver(hq.x, hq.z);
  b.frame(0.1, null);
  b.pick('extWheeled');
  b.tapPlace(beside(hq, 30));
  b.frame(0.1, mode);
  assert.deepEqual([mode.seen.ok, mode.seen.reason], [false, 'Too far from your HQ'], '[Build] is grey and the reason stands beside the outline');
  assert.deepEqual([b.confirm().reason, fired.at(-1), b.placing, match.money[0]], ['far', 'refused', 'extWheeled', 1000000]);
  const at = extensionSpot(hq, 'extWheeled');
  b.placeAt(at.x, at.z, at.dir);
  b.frame(0.1, mode);
  assert.deepEqual([mode.seen.ok, mode.seen.reason], [true, null]);
  const foe = createTank({ id: match.nextId++, side: 1, kind: 'light', x: at.x, z: at.z });
  match.tanks.push(foe);
  assert.deepEqual([b.confirm().ok, fired.at(-1), b.placing, match.money[0]], [false, 'refused', 'extWheeled', 1000000]);
  b.frame(0.1, mode);
  assert.deepEqual([mode.seen.ok, mode.seen.reason, b.ghost.x], [false, 'A unit is in the way', at.x], 'the outline stays where it was');
  match.tanks.splice(match.tanks.indexOf(foe), 1);
  assert.ok(b.confirm().ok, 'it drove on: now it is built');
});

test('sandbox: with a Plant in its place, or an enemy on it, the outline of a hall starts on the nearest place where it fits, to the enemy', () => {
  for (const what of ['plant', 'enemy']) {
    const { match, b } = setup(), hq = hqOf(match, 0), at = extensionSpot(hq, 'extWheeled');
    match.money[0] = 1000000;
    if (what === 'plant') giveBuilding(match, 0, 'plant', at.x, at.z);
    else match.tanks.push(createTank({ id: match.nextId++, side: 1, kind: 'light', x: at.x, z: at.z }));
    b.frame(0.1, null);
    b.pick('extWheeled');
    assert.ok(Math.hypot(b.ghost.x - at.x, b.ghost.z - at.z) > 1, what);
    assert.equal(b.ghost.dir, hq.dir);
    assert.ok(b.confirm().ok, `${what}: [Build] at once builds it there`);
  }
});

test('sandbox: the match ends while a hall is being placed: the outline and the bar go, nothing is built or paid', () => {
  const { match, b } = setup(), mode = fakeMode(), hq = hqOf(match, 0);
  match.money[0] = 1000000;
  b.env = screenOver(hq.x, hq.z);
  b.frame(0.1, null);
  b.pick('extTracked');
  b.frame(0.1, mode);
  assert.equal(mode.seen.kind, 'extTracked');
  killHq(match, 1);
  stepMatch(match);
  assert.ok(match.result);
  const paid = match.money[0];
  assert.equal(b.confirm().ok, false, '[Build] in the very frame of the last blow');
  b.frame(0.1, mode);
  assert.deepEqual([b.placing, b.ghost, mode.seen.kind, mode.seen.reason], [null, null, null, null]);
  assert.equal(b.confirm(), null);
  assert.deepEqual([hallOf(match, 'extTracked'), match.money[0]], [undefined, paid]);
});

test('sandbox: a hall is placed once, its units unlock when it stands (#295); the menus follow the building', () => {
  const { match, b, fired } = setup();
  match.money[0] = 1000000;
  assert.equal(b.lockedBuy('light'), true, 'the Jackal is locked');
  assert.deepEqual(fired.slice(-1), ['refused']);
  b.frame(0.1, null);
  assert.ok(b.tapOwn((k) => k.kind === 'hq', false), 'a tap on the own HQ is used');
  assert.equal(b.menu(), 'hq', 'and opens its menu');
  b.pick('extWheeled');
  assert.ok(b.confirm().ok);
  const ws = () => hallOf(match, 'extWheeled');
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

test('sandbox: the build sheet is open while the HQ menu is (#294), and has no HQ, Mule or cable', () => {
  const { b } = setup();
  const seen = [];
  const sheet = { update(o) { seen.push(o); }, setPlacement() {}, setReason() {} };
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
  const hall = giveWorkshop(match, 0), at = nearHq(match, 'plant'), r = orderPlace(match, 0, 'plant', at.x, at.z, at.dir); // the hall first: a Plant may stand in its place since #400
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

test('sandbox placing (#235): the outline is there at the pick, a tap on a bad spot moves it, [Turn] turns it, [Build] there pays nothing', () => {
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

test('sandbox placing (#235): the second tap of a double tap on [Build] or [Cancel] does not reach the map', () => {
  for (const end of ['confirm', 'cancel']) {
    const { match, b } = setup();
    match.money[0] = 1000000;
    b.env = screenOver(100, 150);
    b.pick('plant');
    const h = pickSite(match, 0, 'plant');
    b.placeAt(h.x, h.z, 0);
    b.frame(0.1, fakeMode());
    const t0 = performance.now();
    b[end]();
    assert.equal(b.placing, null);
    assert.equal(b.placeSwallow(790, 356, t0 + 100), true, 'a tap where the bar was, just after');
    assert.equal(b.placeSwallow(790, 356, t0 + 600), false, 'later it is a tap');
    assert.equal(b.placeSwallow(5, 5, t0 + 100), false, 'elsewhere it is a tap');
  }
});
