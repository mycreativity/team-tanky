// What a player sees of a fight that comes over the network (#359): a real match, what the server sends one seat of it (protocol.js, as JSON), and the page's own way
// from there to the explosions (online_view.js, combat_view.js), one after the other as net/online_game.js frame() does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { fixtureLevel } from '../tools/level_fixture.js';
import { decodeSnap, encodeFull, encodeSnap } from '../src/net/protocol.js';
import { createOnlineView, createSceneSync } from '../src/net/online_view.js';
import { BLAST_SIZES, burstScale } from '../src/render/blast_sizes.js';
import { RULES } from '../src/sim/rules.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { fireShell } from '../src/sim/combat.js';
import { drainEvents, stepMatch } from '../src/sim/match.js';
import { orderDrone } from '../src/sim/uav.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { giveBuilding, hqMatch, hqOf } from './helpers/hq.js';
import { SHEET, explosionsIn } from './helpers/explosions.js';

register('./helpers/three_loader.mjs', import.meta.url);
const { createCombatView } = await import('../src/render/combat_view.js');
const THREE = await import('three');

const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) }), nav = buildNavGrid(level); // flat: only distance hides
const wire = (msg) => JSON.parse(JSON.stringify(msg));
const near = (a, b, by) => Math.abs(a - b) <= by * b;

/** A battle and the page of the player of side `seat`. `units`: [side, kind, x, z]; nobody fires by itself, so a test says who does. */
function battle(seat, units) {
  const camera = new THREE.PerspectiveCamera(30, 844 / 390, 1, 1000);
  camera.position.set(100, 80, 160); camera.lookAt(100, 5, 100); camera.updateMatrixWorld(true);
  const kinds = new Map(), page = createOnlineView(), got = [];
  const combat = createCombatView({ renderer: { getDrawingBufferSize: (v) => v.set(844, 390), getPixelRatio: () => 1 } }, level, { preset: 'medium', kindOf: (id) => kinds.get(id) });
  combat.setFilm({ texture: new THREE.Texture(), meta: SHEET });
  const sync = createSceneSync({ wear: { clear() {}, stampNew() {}, restampAll() {} }, combat, tanks: {}, kinds });
  let now = 100;
  const b = {
    kinds, got, m: null, tanks: null,
    /** A match begins, on the same page: a rematch when it is not the first. */
    start(list) {
      b.m = hqMatch(level, nav, { mode: 'sandbox', seed: 5 });
      for (const side of [0, 1]) Object.assign(hqOf(b.m, side), { x: -1000 * (side + 1), z: -1000 });
      b.tanks = b.m.tanks = list.map(([side, kind, x, z], k) => Object.assign(createTank({ id: 500 + k, side, kind, x, z, heading: side ? Math.PI : 0 }), { reload: 1e9 }));
      b.m.nextId = 600;
      page.applyFull(wire(encodeFull(b.m, seat)), now);
      b.frame();
    },
    /** The page draws a frame; what explodes in it, fires that go on burning left out. */
    frame() {
      const f = page.frame(now);
      sync.apply(f);
      combat.update(f.shells, f.t, SIM_DT, camera, null, null, f.drones);
      return explosionsIn(combat, camera).filter((p) => p.film && !p.burns);
    },
    /** `seconds` of the match, a message and a frame every step; `each` runs before one. Returns what exploded: [{film, fire}], each film once. */
    run(seconds, each = () => {}) {
      const seen = [];
      for (let k = 0; k < Math.round(seconds / SIM_DT); k++) {
        each();
        stepMatch(b.m); now += SIM_DT;
        const msg = wire(encodeSnap(b.m, drainEvents(b.m), 0, seat));
        got.push(...decodeSnap(msg).events);
        page.applySnap(msg, now);
        for (const p of b.frame()) if (!seen.some((q) => q.film === p.film && near(q.fire, p.fire, 0.02))) seen.push({ film: p.film, fire: p.fire });
      }
      return seen;
    },
    /** The rear end of every shell's line in the last frame drawn (combat_view.js drawShells: the second of a shell's two quads, its third corner). */
    shells() {
      const mesh = combat.group.getObjectByName('shells'), p = mesh.geometry.attributes.position.array, out = [];
      if (mesh.visible) for (let v = 6; v < mesh.geometry.drawRange.count / 6 * 4; v += 8) out.push([p[v * 3], p[v * 3 + 1], p[v * 3 + 2]]);
      return out;
    },
    /** `by` fires at `at` now, and it will hit. */
    fire(by, at) { const dice = b.m.rng; b.m.rng = () => 0; fireShell(b.m, by, at); b.m.rng = dice; by.reload = 1e9; },
  };
  b.start(units);
  return b;
}
const HIT = BLAST_SIZES.hit.fire, DRONE = BLAST_SIZES.burst.fire * burstScale(0);

test('the first shot of an enemy nobody had seen: the message that shows it tells the page who fires, before it draws the shot', () => {
  const b = battle(0, [[0, 'buggy', 100, 100], [1, 'light', 330, 100]]), [hare, jackal] = b.tanks;
  b.run(0.5);
  assert.equal(b.kinds.has(jackal.id), false, 'out of sight until now');
  Object.assign(jackal, { x: 125, prevX: 125 }); // it comes round a corner and shoots at once
  b.fire(jackal, hare);
  const seen = b.run(1), hit = b.got.find((e) => e.type === 'hit');
  assert.deepEqual([b.got.filter((e) => e.type === 'shot').map((e) => e.id), hit.id, hit.damage], [[jackal.id], hare.id, 4], 'no more than a scratch: by what it did it would be a bullet');
  assert.ok(seen.length === 1 && near(seen[0].fire, HIT, 0.02), JSON.stringify(seen));
});

test('a turret in sight: the page knows it among the buildings, so its shell burns on light armour too, where it does less than a bullet', () => {
  const b = battle(0, [[0, 'buggy', 100, 100]]), turret = giveBuilding(b.m, 1, 'gunTurret', 135, 100);
  const seen = b.run(7), hits = b.got.filter((e) => e.type === 'hit');
  assert.ok(hits.length > 0 && hits.every((e) => e.id === b.tanks[0].id && near(e.damage, 5.5, 1e-6)) && b.got.filter((e) => e.type === 'shot').every((e) => e.id === turret.id), 'it shot by itself');
  assert.ok(seen.some((p) => p.film !== 'earth' && near(p.fire, HIT, 0.02)), JSON.stringify(seen));
});

test('hit by a unit in the fog: its shot shows it, by whom and where (#501)', () => {
  for (const kind of ['heavy', 'lynx']) {
    const b = battle(0, [[0, 'mortar', 100, 100], [1, kind, 160, 100]]), [beetle, enemy] = b.tanks;
    b.fire(enemy, beetle); b.run(1.5);
    const shot = b.got.find((e) => e.type === 'shot');
    assert.deepEqual([shot.id, 'x' in shot, b.kinds.has(enemy.id)], [enemy.id, true, true], kind);
  }
});

test('hit out of the dark, by a unit whose shots show nothing (revealTime 0): the page is not told by whom, and draws the shell by what it did', (t) => {
  for (const k of ['heavy', 'lynx']) { const old = RULES[k].revealTime; RULES[k].revealTime = 0; t.after(() => { RULES[k].revealTime = old; }); }
  for (const [kind, away, muzzle] of [['heavy', 60, false], ['lynx', 60, false], ['heavy', 50, true]]) { // a Beetle sees 40 m, a Bison at 48: at 50 m its muzzle, and not the unit itself
    const b = battle(0, [[0, 'mortar', 100, 100], [1, kind, 100 + away, 100]]), [beetle, enemy] = b.tanks;
    b.fire(enemy, beetle);
    const seen = b.run(1.5), shot = b.got.find((e) => e.type === 'shot'), hit = b.got.find((e) => e.type === 'hit');
    assert.deepEqual([shot.id, 'x' in shot, b.kinds.has(enemy.id)], [muzzle ? enemy.id : undefined, muzzle, false], `${kind} at ${away} m`);
    assert.deepEqual(Object.keys(hit).sort(), ['blast', 'damage', 'hp', 'id', 'shell', 'type', 'x', 'y', 'z'], `${kind}: no more than it always told`);
    assert.ok(seen.length === 1 && near(seen[0].fire, HIT, 0.02), `${kind}: ${JSON.stringify(seen)}`);
  }
});

test('a drone that strikes bursts, one\'s own and the enemy\'s, on a unit and in the ground beside it', () => {
  for (const seat of [0, 1]) for (const flees of [false, true]) {
    const b = battle(seat, [[0, 'uav', 60, 100], [1, 'heavy', 125, 100], [0, 'airdefence', 108, 112]]), [truck, target] = b.tanks, what = `seat ${seat}, ${flees ? 'in the ground' : 'on the unit'}`;
    Object.assign(truck, { deploy: 2, unfold: 1, aboard: 1, make: 1e9 });
    assert.equal(orderDrone(b.m, 0, { target: target.id }).ok, true);
    let dives = false;
    const seen = b.run(9, () => { if (!dives && b.m.drones[0]?.phase === 'dive') { dives = true; if (flees) target.z += 12; } });
    const landed = b.got.filter((e) => e.type === 'hit' || e.type === 'miss');
    assert.deepEqual([landed.map((e) => e.type), landed[0].blast, b.got.some((e) => e.type === 'shot')], [[flees ? 'miss' : 'hit'], undefined, false], `${what}: nothing in the events says that it was a drone`);
    assert.deepEqual(seen.map((p) => p.film === 'earth'), flees ? [true, false] : [false], what);
    assert.ok(near(seen.at(-1).fire, DRONE, 0.02), `${what}: ${seen.at(-1).fire.toFixed(1)} m of fire`);
  }
});

test('a rematch on the same page: the ids start again, and the page knows them only by the new match', () => {
  const b = battle(0, [[0, 'heavy', 100, 100], [1, 'light', 125, 100], [1, 'lynx', 125, 110]]);
  b.run(0.5);
  assert.deepEqual([500, 501, 502].map((id) => b.kinds.get(id)), ['heavy', 'light', 'lynx']);
  b.start([[0, 'buggy', 100, 100], [1, 'heavy', 330, 100]]);
  assert.deepEqual([500, 501, 502].map((id) => b.kinds.get(id)), ['buggy', undefined, undefined]);
});

test('both pages hand the combat view what this rests on: the kinds before the events, and the drones in the air', () => {
  const page = (name) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8'), online = page('net/online_game.js'), sandbox = page('main.js');
  assert.ok(/createSceneSync\(\{[^}]*\bkinds\b/.test(online), 'online: the kinds are the scene sync\'s to fill');
  assert.ok(!/kinds\.(set|clear)\(/.test(online), 'and nobody else does');
  assert.ok(/combat\.update\(.*, f\.drones, f\.aircraft\);/.test(online), 'online: the drones of the frame');
  assert.ok(/combat\.update\(.*, rest \? null : droneList, rest \? null : flightList\);/.test(sandbox) && /\n +dronesShown\(match, .*, droneList, dronePool, visibleTo\);/.test(sandbox), 'the sandbox: only those that fly now');
});

test('a Fox\'s rockets fly from their own tubes on both players\' pages, though a shell on the wire names no shooter (#429)', () => {
  for (const seat of [0, 1]) {
    const b = battle(seat, [[0, 'raider', 100, 100], [1, 'heavy', 125, 100]]);
    b.tanks[0].reload = 0;
    const from = new Set(), look = () => { // the rear end of every rocket's line that is still at the launcher: three columns, two rows
      const y0 = b.got.find((e) => e.type === 'shot')?.y;
      for (const [x, y, z] of b.shells()) if (x < 100.2) from.add(`${Math.round((z - 100) / 0.31)} ${y > y0 ? 'high' : 'low'}`);
    };
    b.run(2, look);
    assert.deepEqual([...from].sort(), ['-1 high', '-1 low', '0 high', '0 low', '1 high', '1 low'], `seat ${seat}`);
  }
});
