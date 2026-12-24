// The clock of the fire behind a rank figure (#484, src/journey/ui/fire_clock.js): ten steps a second and no more, none when nobody sees it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FRAME_MS, LOOK_AGAIN_MS, createFireClock, poseAt } from '../src/journey/ui/fire_clock.js';
import { fakeTimers } from './helpers/fake_dom.js';

const css = fs.readFileSync(new URL('../src/journey/ui/ui.css', import.meta.url), 'utf8');
function rig() {
  const time = fakeTimers(), s = { seen: true, calm: false, fine: false, steps: 0, changed: null }, page = { hidden: false, addEventListener: (_, fn) => { s.changed = fn; } };
  const clock = createFireClock({ seen: () => s.seen, calm: () => s.calm, fine: () => s.fine, wait: time.setTimer, stop: time.clearTimer, page });
  const part = () => ({ style: { opacity: '', _t: '', get transform() { return this._t; }, set transform(v) { this._t = v; s.steps++; } } });
  const fire = () => [{ flames: part(), one: part(), two: part(), smoke: part() }];
  const run = (ms) => { s.steps = 0; for (let i = 0; i < ms; i += 20) time.pass(20); return s.steps / 4; };
  return { time, s, page, clock, fire, run };
}

test('ten steps a second, all fires in one timer; none for a fire that is gone, and then no timer', () => {
  const r = rig(), a = { isConnected: true }, b = { isConnected: true }, parts = r.fire();
  r.clock.set(a, parts); r.clock.set(b, r.fire());
  assert.equal(r.time.waiting, 1);
  assert.equal(r.run(10000), 2 * (10000 / FRAME_MS));
  r.clock.set(b, null);
  assert.equal(r.run(1000), 10);
  r.s.fine = true; r.run(200);
  assert.ok(r.run(1000) >= 20, 'the high preset glides');
  r.s.fine = false; r.run(200);
  assert.match(parts[0].flames.style.transform, /^translateX\(-?\d+px\)$/);
  a.isConnected = false; // its screen went
  r.run(1000);
  assert.deepEqual([r.clock.size, r.clock.running, r.time.waiting], [0, false, 0]);
});

test('nobody sees it, or it has to be still: nothing is written, and it goes on when it is seen again', () => {
  const r = rig();
  r.clock.set({ isConnected: true }, r.fire());
  for (const [what, value] of [['seen', false], ['calm', true]]) {
    r.s[what] = value;
    r.run(200);
    assert.equal(r.run(2000), 0, what);
    r.s[what] = !value;
    r.run(LOOK_AGAIN_MS + FRAME_MS);
    assert.ok(r.run(1000) >= 9);
  }
  r.page.hidden = true; r.s.changed();
  assert.deepEqual([r.run(2000), r.time.waiting], [0, 0], 'the app in the back: not even a timer');
  r.page.hidden = false; r.s.changed();
  assert.ok(r.run(1000) >= 9);
});

test('put down it stands as the style sheet has it; a fire that is not on the page yet waits for it', () => {
  const r = rig(), el = { isConnected: false }, parts = r.fire();
  r.clock.set(el, parts);
  r.run(1000);
  assert.equal(r.clock.size, 1);
  r.clock.set(el, null);
  assert.deepEqual([parts[0].one.style.transform, parts[0].one.style.opacity, r.clock.size], ['', '', 0]);
});

test('the poses: eight flames in turn, embers that rise and fade, and nothing in the style sheet that runs for ever', () => {
  assert.equal(new Set(Array.from({ length: 8 }, (_, i) => poseAt(i * FRAME_MS).flames[0])).size, 8);
  assert.equal(poseAt(800).flames[0], poseAt(0).flames[0]);
  assert.deepEqual([poseAt(0).one, poseAt(1800).one, poseAt(0).two], [['translateY(46.0px)', '0.00'], ['translateY(0.0px)', '1.00'], ['translateY(0.0px)', '1.00']]);
  for (const line of css.split('\n').filter((l) => /^(\.is-\S+ )?[^{]*\.rf/.test(l))) assert.doesNotMatch(line, /infinite/);
});
