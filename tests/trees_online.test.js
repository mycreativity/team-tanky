// Felled pines online, end to end (issue #175): the transport of a fall. A missed shell flagged `fells` (as a cannon's, trees.js
// shellFells; who may fell is tests/trees_fell.test.js's) fells a pine in the sim, the server's loop (server/lobby.js
// snaps: fog memory update, encodeSnap, the wire) carries the 'felled' event, and the page's online view (online_view.js)
// lists it in frame().felled, the list online_game.js hands to the props view (setTreeFalls). A pine felled in the fog
// arrives once its spot is seen, with its real start time.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { stepMatch, drainEvents } from '../src/sim/match.js';
import { SIM_DT } from '../src/sim/drive.js';
import { createFogMemory } from '../src/sim/fog_memory.js';
import { encodeFull, encodeSnap, createKnown } from '../src/net/protocol.js';
import { createOnlineView } from '../src/net/online_view.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf } from './helpers/hq.js';

const wire = (m) => JSON.parse(JSON.stringify(m));
const PINE = 'pine_dense_a';

test('transport: a pine a missed shell fells reaches the page: seen at once, one in the fog once its spot is seen', () => {
  const lv = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5), props: [{ kind: PINE, x: 112, z: 100 }, { kind: PINE, x: 400, z: 100 }] });
  const m = hqMatch(lv, buildNavGrid(lv), { mode: 'duel', seed: 3, scrap: false });
  m.tanks = [m.tanks.find((t) => t.side === 0), m.tanks.find((t) => t.side === 1)];
  Object.assign(m.tanks[0], { kind: 'light', x: 100, z: 100 });
  Object.assign(m.tanks[1], { kind: 'light', x: 900, z: 900 });
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  const [near, far] = lv.props;

  // The lobby's loop for side 0: a full state, then a snap every 0.25 s with the events since the last one.
  const mem = createFogMemory(0), known = createKnown(), view = createOnlineView();
  mem.update(m);
  view.applyFull(wire(encodeFull(m, 0, 'playing', null, mem, { known })), 100);
  let stamps = mem.tracks.count, events = [];
  const play = (seconds) => {
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
      stepMatch(m);
      events.push(...drainEvents(m));
      if (i % 5 !== 4) continue;
      mem.update(m);
      view.applySnap(wire(encodeSnap(m, events, stamps, 0, mem, known)), 100 + m.time);
      stamps = mem.tracks.count;
      mem.settle();
      events = [];
    }
    return view.frame(100 + m.time + 1).felled; // the view's time past every snap: all are due
  };

  // A shell that may fell (`fells` set by hand: this checks the transport, not who fells) lands 1 m short of each pine; side 0 sees only the near one.
  const shell = (x, z) => m.shells.push({ id: m.nextId++, from: { x: x - 30, y: 3, z }, to: { x, y: 1.5, z }, t0: m.time, flight: 0.1, hit: false, shooter: 999, target: 998, damage: 50, crater: 1, arc: 0, splash: 0, splashShare: 0.5, side: 1, fells: true });
  shell(near.x - 1, near.z);
  shell(far.x - 1, far.z);
  let felled = play(1);
  assert.deepEqual(m.felled.map((f) => f.id).sort(), [near.id, far.id].sort(), 'the sim felled both');
  assert.deepEqual(felled.map((f) => f.id), [near.id], 'the seen one reaches the page; the one in the fog does not');
  const t0 = m.felled.find((f) => f.id === far.id).t;
  assert.deepEqual([felled[0].dx, felled[0].dz], [1, 0], 'away from the impact');

  m.tanks[0].x = 390; // side 0 now sees the far pine's spot
  felled = play(1);
  assert.deepEqual(felled.map((f) => f.id), [near.id, far.id], 'the fog one arrives once seen');
  assert.equal(felled[1].t, Math.round(t0 * 1000) / 1000, 'with its real start time: drawn down, not falling again');
  assert.equal(play(1).length, 2, 'told once');
});
