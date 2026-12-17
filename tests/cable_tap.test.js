// Issue #236: the Cable tile's two taps, and a tap on a piece of cable (src/ui/cable_tool.js, cable_tap.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCableTool } from '../src/ui/cable_tool.js';
import { CABLE_TAP_PX, cableAction, cableAt } from '../src/ui/cable_tap.js';

test('the Cable tile: two buildings join, the same one twice or a tap elsewhere ends it', () => {
  const t = createCableTool();
  assert.equal(t.tap(5), null, 'off: a tap on a building is a normal tap');
  assert.equal(t.line, '');
  assert.equal(t.toggle(), true);
  assert.match(t.line, /two of your buildings/);
  assert.deepEqual(t.tap(5), { first: 5 });
  assert.equal(t.first, 5);
  assert.match(t.line, /Now tap/);
  assert.deepEqual(t.tap(9), { join: [5, 9] });
  assert.equal(t.on, false);
  t.toggle(); t.tap(5);
  assert.deepEqual(t.tap(5), { cancel: true });
  assert.equal(t.on, false);
  t.toggle(); t.tap(5);
  assert.equal(t.cancel(), true);
  assert.equal(t.first, null);
  assert.equal(t.toggle(), true);
  assert.equal(t.toggle(), false, 'the tile again puts it away');
});

const piece = (id, side, hp, x0, z0, x1, z1) => ({ id, side, hp, x0, z0, x1, z1, via: [] });
const flat = ({ x, z }) => ({ x, y: z }); // the screen is the ground, 1 px a metre
test('a tap within 22 px of a piece finds it, the nearest first; none when a unit or building is under it', () => {
  const runs = [{ id: 1, pieces: [piece(400000, 0, 0, 0, 0, 100, 0), piece(400001, 0, 120, 0, 40, 100, 40)] }];
  assert.equal(cableAt(runs, 50, 10, flat).piece.id, 400000);
  assert.equal(cableAt(runs, 50, 30, flat).piece.id, 400001, 'the nearer of two');
  assert.equal(cableAt(runs, 50, -CABLE_TAP_PX - 1, flat), null, 'too far');
  assert.equal(cableAt(runs, 50, 10, flat, true), null, 'a unit or building is under the tap');
  assert.equal(cableAt(runs, 50, 10, () => null), null, 'off the screen');
});

test('own cut piece: mend; own whole piece: nothing; enemy piece: attack', () => {
  assert.deepEqual(cableAction({ piece: piece(400000, 0, 0, 0, 0, 1, 1) }, 0), { mend: 400000 });
  assert.equal(cableAction({ piece: piece(400000, 0, 120, 0, 0, 1, 1) }, 0), null);
  assert.deepEqual(cableAction({ piece: piece(400010, 1, 120, 0, 0, 1, 1) }, 0), { attack: 400010 });
  assert.equal(cableAction(null, 0), null);
});
