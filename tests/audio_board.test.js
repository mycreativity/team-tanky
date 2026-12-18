import { test } from 'node:test';
import assert from 'node:assert/strict';
import { volley, manifestLines, VOLLEY_VIEW } from '../src/audio/board.js';
import { eventSound, place } from '../src/audio/mix.js';

test('volley: ten seconds of a battle, deterministic, in time order, every combat sound in it', () => {
  const a = volley(7), b = volley(7);
  assert.deepEqual(a.steps, b.steps, 'the same seed gives the same volley');
  assert.notDeepEqual(volley(8).steps, a.steps);
  for (let i = 1; i < a.steps.length; i++) assert.ok(a.steps[i].t >= a.steps[i - 1].t, 'in time order');
  assert.ok(a.steps[0].t >= 0 && a.steps.at(-1).t <= 10, 'within ten seconds');
  const names = new Set(), s = { name: '', gain: 0, rate: 0 };
  let shots = 0;
  for (const step of a.steps) {
    step.events.forEach((e, k) => {
      if (!eventSound(step.events, k, a.kindOf, s)) return;
      names.add(s.name);
      if (e.type === 'shot') shots++;
    });
  }
  for (const n of ['shot_light', 'shot_heavy', 'hit_armour', 'hit_wreck', 'miss_land', 'miss_water', 'destroyed']) {
    assert.ok(names.has(n), `the volley has ${n}`);
  }
  assert.ok(shots >= 12 && shots <= 60, `a firefight, not a wall of noise: ${shots} shots`);
});

test('volley: most of it in view, some just off screen and some far off (distance is heard)', () => {
  const { steps } = volley(3);
  const spot = { gain: 0, pan: 0, cutoff: 0, rate: 0 };
  let inView = 0, off = 0, far = 0;
  for (const step of steps) for (const e of step.events) {
    if (e.x === undefined) continue;
    place(e.x, e.z, 0, 0, VOLLEY_VIEW, spot);
    if (spot.gain === 1) inView++;
    else if (spot.gain > 0.3) off++;
    else if (spot.gain > 0) far++;
  }
  assert.ok(inView > off + far, `${inView} in view`);
  assert.ok(off > 0, 'some just off screen');
  assert.ok(far > 0, 'some far off');
});

test('volley: a miss on land carries its crater; hits after the kill do no damage', () => {
  const { steps } = volley(5);
  const all = steps.flatMap((s) => s.events);
  for (const step of steps) {
    step.events.forEach((e, k) => {
      if (e.type === 'miss' && !e.water) {
        const c = step.events[k + 1];
        assert.equal(c?.type, 'crater');
        assert.equal(c.x, e.x);
        assert.equal(c.z, e.z);
      }
    });
  }
  const kill = all.findIndex((e) => e.type === 'destroyed');
  assert.ok(kill > 0);
  const dead = all[kill].id;
  for (const e of all.slice(kill + 1)) {
    if (e.type === 'hit' && e.id === dead) assert.equal(e.damage, 0, 'the dead tank takes no damage');
    if (e.type === 'shot') assert.notEqual(e.id, dead, 'a dead tank does not shoot');
  }
});

test('manifest lines: the picked candidate of every sound, as lines to paste into the manifest', () => {
  const line = (name, key) => ({ name, files: [`${name}_${key}1.m4a`], bus: 'effects', gain: 0.5 });
  const board = [
    { sound: 'shot_light', pick: 'a', candidates: [{ key: 'a', line: line('shot_light', 'a') }, { key: 'b', line: line('shot_light', 'b') }] },
    { sound: 'destroyed', pick: 'a', candidates: [{ key: 'a', line: line('destroyed', 'a') }] },
  ];
  const text = manifestLines(board, { shot_light: 'b' });
  const parsed = JSON.parse(`[${text.replace(/,\s*$/, '')}]`);
  assert.deepEqual(parsed, [line('shot_light', 'b'), line('destroyed', 'a')], 'the pick, else the current default');
  assert.equal(text.split('\n').length, 2, 'one line per sound');
});
