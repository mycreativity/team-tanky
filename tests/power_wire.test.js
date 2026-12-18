// Issue #234: what a page is told of power and cables: the fog, the messages, a reconnect, and that the page's own sums agree with the server's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { createFogMemory } from '../src/sim/fog_memory.js';
import { addStructure, damageStructure, footprint, hqOf, structureMaxHp } from '../src/sim/structures.js';
import { PIECE, damagePiece, joinCable, layTo, mendPiece, networkOf, sidePower, startCable, turnCable, updatePower, wayLength } from '../src/sim/power.js';
import { decodeFull, decodeSnap, createKnown, encodeFull, encodeSnap, parseClientMessage, PROTOCOL_VERSION } from '../src/net/protocol.js';
import { createOnlineView } from '../src/net/online_view.js';
import { createLobby } from '../server/lobby.js';
import { structureStatus } from '../src/ui/options_bar.js';
import { workshopNews } from '../src/ui/moments.js';
import { smokePoints } from '../src/ui/health_bars.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { REAL_HQ_POWER } from './helpers/hq.js';

RULES.power.hq = REAL_HQ_POWER;
const level = fixtureLevel({ pocket: false });
const wire = (o) => JSON.parse(JSON.stringify(o));
const b0 = baseOf(level, 0);

function put(m, kind, x, z, side = 0) {
  const s = addStructure(m, side, kind, footprint(level, kind, x, z, 0), { cost: 0, buildTime: 1 });
  s.built = 1; s.hp = structureMaxHp(s);
  return s;
}
function cable(m, a, b, points = [{ x: a.x, z: a.z }, { x: b.x, z: b.z }]) { const c = startCable(m, a.side, a.id, points); joinCable(m, c, b.id); return c; }
/** A match with an HQ and a Workshop 60 m apart for side 0, joined; side 1 has no unit near. No start units. */
function based() {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3, scrap: false });
  m.tanks = [];
  const hq = put(m, 'hq', b0.x - 16, b0.z), ws = put(m, 'workshop', b0.x + 44, b0.z), c = cable(m, hq, ws);
  put(m, 'hq', baseOf(level, 1).x, baseOf(level, 1).z, 1);
  updatePower(m); drainEvents(m);
  return { m, hq, ws, c };
}
const unit = (m, side, x, z) => { const t = createTank({ id: m.nextId++, side, kind: 'light', x, z }); m.tanks.push(t); return t; };
const states = (c) => c.pieces.map((p) => (p.hp > 0 ? p.live ? 2 : 1 : 0)).join('');

test('the owner gets the whole cable: the buildings it joins, the way and each piece as it is', () => {
  const { m, hq, ws, c } = based();
  let [got] = decodeFull(wire(encodeFull(m, 0))).cables;
  assert.deepEqual([got.id, got.side, got.a, got.b], [c.id, 0, hq.id, ws.id]);
  assert.deepEqual(got.points, c.points.map((p) => ({ ...p })));
  assert.deepEqual(got.pieces.map((p) => [p.id, p.hp, p.live]), c.pieces.map((p) => [p.id, p.hp, p.live]));
  damagePiece(m, c.pieces[2], 1e3); updatePower(m);
  [got] = decodeFull(wire(encodeFull(m, 0))).cables;
  assert.equal(states(got), '220111'.slice(0, c.count), 'live up to the gap, then no current');
  const half = startCable(m, 0, hq.id, [{ x: 10, z: 10 }, { x: 45, z: 10 }]);
  assert.equal(decodeFull(wire(encodeFull(m, 0))).cables.length, 1, 'nothing lies yet');
  layTo(m, half, 20);
  got = decodeFull(wire(encodeFull(m, 0))).cables[1];
  assert.deepEqual([got.b, got.pieces.length, wayLength(got.points)], [null, 2, 20], 'being laid: what lies');
});

test('a piece never seen is not sent to the enemy, a seen one stays as it was last seen', () => {
  const { m, ws, c } = based(), mem = createFogMemory(1);
  mem.update(m);
  assert.deepEqual(wire(encodeFull(m, 1, null, null, mem)).cables, []);
  assert.deepEqual(wire(encodeFull(m, 1)).cables, [], 'nor without a memory');
  const at = c.pieces[3], scout = unit(m, 1, at.x, at.z + 20), was = RULES.vision.light;
  RULES.vision.light = 21;
  try {
    mem.update(m); m.time += 1; mem.update(m);
    const seen = decodeFull(wire(encodeFull(m, 1, null, null, mem))).cables;
    assert.equal(seen.length, 1);
    assert.deepEqual([seen[0].a, seen[0].b], [null, null], 'what it joins is not told');
    assert.ok(seen[0].pieces.length < c.pieces.length && seen[0].pieces.some((p) => p.id === at.id));
    for (const p of seen[0].pieces) {
      const real = c.pieces.find((k) => k.id === p.id);
      assert.ok(Math.hypot(p.x - real.x, p.z - real.z) < 0.15, 'at its place');
      assert.equal(p.live, true);
    }
    scout.x += 300; scout.z += 100; // away
    m.time += 1; mem.update(m);
    damagePiece(m, at, 1e3); updatePower(m); damageStructure(m, ws, 1e6); updatePower(m);
    m.time += 1; mem.update(m);
    assert.deepEqual(decodeFull(wire(encodeFull(m, 1, null, null, mem))).cables, seen, 'frozen under the fog');
    scout.x = at.x; scout.z = at.z + 20;
    m.time += 1; mem.update(m);
    assert.equal(decodeFull(wire(encodeFull(m, 1, null, null, mem))).cables[0].pieces.find((p) => p.id === at.id).hp, 0, 'seen again: cut');
  } finally { RULES.vision.light = was; }
});

test('power on a building: the owner reads what a Plant feeds, the enemy only whether it works', () => {
  const { m, hq, ws } = based(), plant = put(m, 'plant', b0.x + 44, b0.z + 30), gun = put(m, 'gunTurret', b0.x + 20, b0.z + 30);
  cable(m, ws, plant); updatePower(m);
  gun.turret = 1.25;
  const own = decodeFull(wire(encodeFull(m, 0))).structures, by = (list, s) => list.find((k) => k.id === s.id);
  assert.deepEqual([by(own, hq).powered, by(own, ws).powered, by(own, plant).feeds, by(own, gun).powered, by(own, gun).turret], [true, true, 1, false, 1.25]);
  cable(m, plant, gun); updatePower(m);
  assert.equal(by(decodeFull(wire(encodeFull(m, 0))).structures, plant).feeds, 2);
  unit(m, 1, plant.x, plant.z + 15);
  const mem = createFogMemory(1); mem.update(m);
  const foe = decodeFull(wire(encodeFull(m, 1, null, null, mem))).structures;
  assert.deepEqual([by(foe, plant).feeds, by(foe, gun).powered, by(foe, gun).turret], [1, true, 1.25]);
});

test('a snap carries the cables only when something in them changed', () => {
  const { m, c } = based(), known = createKnown();
  encodeFull(m, 0, null, null, null, { known });
  assert.equal(encodeSnap(m, [], 0, 0, null, known).cables, undefined);
  damagePiece(m, c.pieces[0], 1); updatePower(m);
  assert.equal(encodeSnap(m, [], 0, 0, null, known).cables, undefined, 'hurt, not cut: the same');
  damagePiece(m, c.pieces[0], 1e3); updatePower(m);
  const s = decodeSnap(wire(encodeSnap(m, [], 0, 0, null, known)));
  assert.equal(states(s.cables[0])[0], '0');
  assert.equal(encodeSnap(m, [], 0, 0, null, known).cables, undefined);
  assert.equal(encodeSnap(m, [], 0, 0).cables.length, 1, 'without a connection: all');
});

test('a long way with corners: the pieces of every run lie where the match has them', () => {
  const { m, hq, ws } = based();
  const points = [[0, 0], [33.3, 7.1], [41.9, 40.4], [12.7, 63.3], [70.2, 80.8]].map(([x, z]) => ({ x: b0.x + x, z: Math.round((b0.z - 20 + z) * 10) / 10 }));
  points.forEach((p) => { p.x = Math.round(p.x * 10) / 10; });
  const c = cable(m, hq, ws, points);
  for (const p of c.pieces) p.seen[1] = p.k % 4 !== 1; // three runs and more
  const got = decodeFull(wire(encodeFull(m, 1))).cables.flatMap((r) => r.pieces), want = c.pieces.filter((p) => p.seen[1]);
  assert.deepEqual(got.map((p) => p.id), want.map((p) => p.id));
  got.forEach((p, i) => { for (const k of ['x0', 'z0', 'x1', 'z1', 'x', 'z']) assert.ok(Math.abs(p[k] - want[i][k]) < 0.3, `${p.id} ${k}: ${p[k]} for ${want[i][k]}`); });
  assert.ok(decodeFull(wire(encodeFull(m, 1))).cables.every((r) => r.pieces.length === Math.ceil(wayLength(r.points) / PIECE - 1e-6)), 'as many pieces as the view cuts');
});

test('the orders join and mend parse; anything malformed is dropped', () => {
  const p = (m) => parseClientMessage(JSON.stringify(m));
  assert.deepEqual(p({ type: 'join', a: 200001, b: 200002, x: 1 }), { type: 'join', a: 200001, b: 200002 });
  assert.deepEqual(p({ type: 'join', a: 1, b: 2, ids: [4] }), { type: 'join', a: 1, b: 2, ids: [4] });
  assert.deepEqual(p({ type: 'mend', piece: 400000, ids: [4, 5] }), { type: 'mend', piece: 400000, ids: [4, 5] });
  for (const bad of [{ type: 'join', a: 1 }, { type: 'join', a: 1, b: 'x' }, { type: 'join', a: 1, b: 2, ids: [] }, { type: 'mend' }, { type: 'mend', piece: 12 }, { type: 'mend', piece: 400000.5 }, { type: 'mend', piece: 400000, ids: ['a'] }]) assert.equal(p(bad), null, JSON.stringify(bad));
});

// ---------- A match on the server

function online() {
  const env = { t: 1000, wall: 0, sent: new Map(), views: new Map() };
  env.lobby = createLobby({
    createMatch: () => { const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, scrap: false }); m.money = [5e6, 5e6]; return m; },
    now: () => env.t, random: () => 0, newMatchId: () => 'match_id_1',
    send: (conn, msg) => { const t = wire(msg); env.sent.get(conn).push(t); const v = env.views.get(conn); if (t.type === 'full') v.applyFull(t, env.wall); else if (t.type === 'snap') v.applySnap(t, env.wall); return true; },
  });
  env.join = (token = null) => {
    const c = {};
    env.sent.set(c, []); env.views.set(c, createOnlineView());
    env.lobby.open(c);
    env.lobby.message(c, parseClientMessage(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, ...(token && { token }) })));
    return c;
  };
  env.say = (c, msg) => env.lobby.message(c, parseClientMessage(JSON.stringify(msg)));
  env.last = (c, type) => env.sent.get(c).filter((m) => m.type === type).at(-1);
  env.run = (seconds) => { for (let i = 0; i < seconds / SIM_DT; i++) { env.lobby.step(); env.wall += SIM_DT; } };
  env.until = (done, limit = 90) => { for (let t = 0; t < limit; t += 0.1) { if (done()) return; env.run(0.1); } assert.fail(`not within ${limit} s`); };
  env.page = (c) => { const f = env.views.get(c).frame(env.wall + 5); return { structures: f.structures, cables: f.cables }; };
  env.a = env.join(); env.b = env.join();
  env.say(env.a, { type: 'play' }); env.say(env.b, { type: 'play' });
  env.m = env.lobby.match;
  return env;
}
/** The buildings of side 0 with power, as the match and as the page of `c` have them, and the sums of every network worked out on the page. */
function agree(env, c) {
  const page = env.page(c), own = (list) => list.filter((s) => s.side === 0);
  assert.deepEqual(own(page.structures).map((s) => [s.id, s.powered, s.feeds]), own(env.m.structures).map((s) => [s.id, s.powered, s.feeds]));
  for (const s of own(env.m.structures)) assert.deepEqual(networkOf(page, page.structures.find((k) => k.id === s.id)), networkOf(env.m, s), `${s.kind} ${s.id}`);
  assert.deepEqual(sidePower(page, 0), sidePower(env.m, 0));
  return page;
}

test('a Plant dies while its network is short: the same buildings stop on the server and the page, and come back in the same order (review focus 3)', () => {
  const env = online(), { m } = env;
  const hq = put(m, 'hq', b0.x - 16, b0.z), p1 = put(m, 'plant', b0.x - 16, b0.z + 24), p2 = put(m, 'plant', b0.x - 16, b0.z - 24);
  cable(m, hq, p1); cable(m, hq, p2);
  const guns = [];
  for (let i = 0; i < 12; i++) { guns.push(put(m, 'gunTurret', b0.x + 14 + (i % 4) * 8, b0.z - 20 + Math.floor(i / 4) * 12)); cable(m, i ? guns[i - 1] : hq, guns[i]); }
  env.run(0.5); agree(env, env.a);
  assert.equal(guns.filter((g) => g.powered).length, 12);
  damageStructure(m, p1, 1e6);
  env.run(0.5); agree(env, env.a);
  assert.deepEqual(guns.map((g) => g.powered), guns.map((g, i) => i < 8), 'the ones built last stop');
  damageStructure(m, p2, 1e6);
  env.run(0.5); agree(env, env.a);
  assert.deepEqual(guns.map((g) => g.powered), guns.map((g, i) => i < 2));
  const p3 = put(m, 'plant', b0.x - 34, b0.z); cable(m, hq, p3);
  env.run(0.5); agree(env, env.a);
  assert.deepEqual(guns.map((g) => g.powered), guns.map((g, i) => i < 8), 'back in the order they were built');
});

test('a Mule builds behind a cut cable, the player reconnects: power, cables and progress read the same, and it can mend (review focus 4)', () => {
  const env = online(), { m } = env, token = env.last(env.a, 'welcome').token;
  const hq = put(m, 'hq', b0.x - 16, b0.z), mule = m.tanks.find((t) => t.side === 0);
  mule.auto = false;
  mule.upgraded = true; // only an upgraded Mule builds a turret (#242)
  env.say(env.a, { type: 'place', kind: 'workshop', x: b0.x + 50, z: b0.z, dir: 0 });
  env.until(() => m.structures.some((s) => s.kind === 'workshop' && s.built > 0.2 && s.built < 0.6));
  const ws = m.structures.find((s) => s.kind === 'workshop'), c = m.cables[0];
  assert.equal(c.b, ws.id);
  assert.equal(ws.powered, true);
  damagePiece(m, c.pieces[1], 1e3);
  env.run(0.5);
  const before = agree(env, env.a);
  env.lobby.close(env.a);
  env.run(1);
  const back = env.join(token);
  env.run(0.2);
  const after = agree(env, back);
  assert.deepEqual(after.cables, before.cables, 'the same cables, the same piece cut');
  assert.equal(after.structures.find((s) => s.id === ws.id).powered, false);
  const built = after.structures.find((s) => s.id === ws.id).built;
  assert.ok(Math.abs(built - ws.built) < 0.02 && built < 1, 'it rises on');
  env.until(() => ws.built >= 1);
  env.say(back, { type: 'mend', piece: c.pieces[1].id });
  env.until(() => ws.powered);
  env.run(0.5);
  assert.equal(agree(env, back).structures.find((s) => s.id === ws.id).powered, true);
  env.say(back, { type: 'mend', piece: c.pieces[1].id });
  env.run(0.5);
  assert.deepEqual(env.last(back, 'refused'), { type: 'refused', reason: 'invalid', mend: c.pieces[1].id });
  env.say(back, { type: 'join', a: hq.id, b: ws.id });
  env.run(0.5);
  assert.deepEqual(env.last(back, 'refused'), { type: 'refused', reason: 'joined', join: [hq.id, ws.id] });
  env.say(back, { type: 'place', kind: 'gunTurret', x: b0.x + 20, z: b0.z + 14, dir: 0 });
  env.until(() => m.structures.some((s) => s.kind === 'gunTurret'));
  env.say(back, { type: 'place', kind: 'gunTurret', x: b0.x + 20, z: b0.z - 14, dir: 0 });
  env.run(0.5);
  assert.equal(env.last(back, 'refused').reason, 'power', 'the HQ\'s 2 are used');
});

test('an enemy page is told of a cable once its units see it, and can have it shot', () => {
  const env = online(), { m } = env;
  const hq = put(m, 'hq', b0.x - 16, b0.z), ws = put(m, 'workshop', b0.x + 44, b0.z), c = cable(m, hq, ws);
  put(m, 'hq', baseOf(level, 1).x, baseOf(level, 1).z, 1);
  env.run(1);
  assert.deepEqual(env.page(env.b).cables, []);
  const gun = unit(m, 1, b0.x + 14, b0.z + 30);
  env.say(env.b, { type: 'attack', ids: [gun.id], target: c.pieces[5].id });
  env.run(0.2);
  const seen = env.page(env.b).cables.flatMap((r) => r.pieces);
  assert.ok(seen.length > 0);
  env.run(1);
  const target = env.page(env.b).cables.flatMap((r) => r.pieces).find((p) => Math.hypot(p.x - gun.x, p.z - gun.z) < 35);
  env.say(env.b, { type: 'attack', ids: [gun.id], target: target.id });
  env.until(() => env.page(env.b).cables.some((r) => r.pieces.some((p) => p.id === target.id && p.hp === 0)), 40);
  assert.equal(env.page(env.a).cables[0].pieces.find((p) => p.id === target.id).hp, 0, 'the owner sees the cut too');
  assert.equal(ws.powered, false);
});

test('two full bases and 600 m of cable: the size of a full state and of the part a change of the cables sends', (t) => {
  const { m } = based();
  for (const side of [0, 1]) for (let i = 0; i < 24; i++) put(m, i < 2 ? 'plant' : 'gunTurret', b0.x + 20 + (i % 6) * 12 + side * 80, b0.z - 30 + Math.floor(i / 6) * 12, side);
  const bare = JSON.stringify(encodeFull(m, 0)).length, was = JSON.stringify(encodeFull(m, 0).cables).length;
  let laid = m.cables.reduce((n, c) => n + c.length, 0);
  while (laid < 600) { const z = b0.z - 20 + (laid % 60), c = cable(m, hqOf(m, 0), m.structures[1], [{ x: b0.x, z }, { x: b0.x + 14.3, z: z + 3.2 }, { x: b0.x + 22.8, z: z - 2.4 }, { x: b0.x + 36.1, z }]); laid += c.length; }
  updatePower(m);
  const full = encodeFull(m, 0), all = JSON.stringify(full).length, cables = JSON.stringify(full.cables).length;
  t.diagnostic(`${m.structures.length} buildings, ${m.cables.length} cables, ${Math.round(laid)} m: full ${all} characters, its cables ${cables} (${bare} with one cable of ${was})`);
  assert.ok(cables < 2000, `${cables} characters`);
});

test('the panel says what the network uses and makes, or why a building stands still; a Mule without power is told', () => {
  const { m, hq, ws, c } = based(), line = (s) => structureStatus(s, s.build ?? null, networkOf(m, s));
  assert.deepEqual([line(hq), line(ws)], ['Power: 1 of 2 used', 'Power: 1 of 2 used']);
  ws.build.queue.push('light'); ws.build.left = RULES.buildTime.light;
  assert.match(line(ws), /^Building: .* 0 % · Power: 1 of 2 used$/);
  damagePiece(m, c.pieces[0], 1e3); updatePower(m);
  assert.match(line(ws), / · No power: no cable to a source$/);
  mendPiece(m, c.pieces[0]);
  const guns = [0, 1].map((i) => put(m, 'gunTurret', b0.x + 20 + i * 12, b0.z + 30));
  guns.forEach((g) => cable(m, ws, g)); updatePower(m);
  assert.match(line(guns[1]), / · No power: 3 needed, 2 made$/);
  assert.match(line(put(m, 'plant', b0.x + 44, b0.z - 30)), /^Plant · \d+\/\d+ · Power: 0 of 6 used$/);
  assert.equal(structureStatus(ws), structureStatus(ws, null, null), 'without a network: as before');
  assert.deepEqual(workshopNews([{ type: 'jobWaits', side: 0, reason: 'power', kind: 'gunTurret' }], 0), { line: 'jobPower', name: 'Badger' });
  assert.deepEqual(workshopNews([{ type: 'jobEnded', side: 0, reason: 'power', kind: 'gunTurret' }], 0), { line: 'jobNoPower', name: 'Badger' });
});

test('a damaged Tank Works smokes from its roof, not from the top of its stack', () => {
  const s = { kind: 'tankWorks', x: 0, z: 0, heading: 0, length: 14, width: 12, height: 12.8, hp: 10, built: 1 };
  assert.ok(smokePoints([s], () => 900).every((p) => p.lift < 9));
});

test('a cable whose way changed while it was laid: the page has the same pieces, ids and network, also when one is cut', () => {
  const { m, hq } = based(), gun = put(m, 'gunTurret', b0.x, b0.z + 60), c = startCable(m, 0, hq.id, [{ x: 10, z: 10 }, { x: 60, z: 10 }]);
  layTo(m, c, 25);
  startCable(m, 0, hq.id, [{ x: 0, z: 0 }, { x: 25, z: 0 }]); // takes the numbers after it
  turnCable(m, c, [{ x: 10, z: 10 }, { x: 33.7, z: 10 }, { x: 33.7, z: 40 }, { x: 70, z: 40 }]);
  layTo(m, c, 60); updatePower(m);
  const page = () => { const f = decodeFull(wire(encodeFull(m, 0))); return { structures: f.structures, cables: f.cables }; };
  const check = (at) => {
    const p = page(), got = p.cables.filter((r) => r.id === c.id).flatMap((r) => r.pieces);
    assert.deepEqual(got.map((k) => [k.id, k.hp, k.live]), c.pieces.map((k) => [k.id, k.hp, k.live]), at);
    got.forEach((k, i) => assert.ok(Math.hypot(k.x - c.pieces[i].x, k.z - c.pieces[i].z) < 0.2, at));
    for (const s of [hq, gun]) assert.deepEqual(networkOf(p, p.structures.find((k) => k.id === s.id)), networkOf(m, s), at);
  };
  check('being laid');
  joinCable(m, c, gun.id); updatePower(m);
  assert.equal(networkOf(m, gun).made, 2);
  check('joined');
  for (const k of [1, 6]) { damagePiece(m, c.pieces[k], 1e3); updatePower(m); assert.equal(networkOf(m, gun).made, 0); check(`cut at ${k}`); mendPiece(m, c.pieces[k]); updatePower(m); }
});
