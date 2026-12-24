// The Vulture's order on the screen (issue #437; design J08ad to J08ag): the button, drawing the strip, the tick, the own strip until its last bomb, and that both
// pages are wired alike. Without a browser: the page's screen is a flat one, 4 px a metre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SENT_S, createVulture } from '../src/ui/vulture.js';
import { createLaunchDock } from '../src/ui/launch_dock.js';
import { createOnlineView } from '../src/net/online_view.js';
import { encodeFull, encodeSnap } from '../src/net/protocol.js';
import { createMatch, placeStartHq, stepMatch } from '../src/sim/match.js';
import { orderAirstrike, stripLength, stripLive, stripOf, targetUntil } from '../src/sim/airstrike.js';
import { RULES } from '../src/sim/rules.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';

register('./helpers/three_loader.mjs', import.meta.url);
const { CAPACITY, createStrikeMarks } = await import('../src/render/strike_marks.js');
const source = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

const PX = 4, RULE = RULES.airstrike, RICH = RULE.cost, FIELD = { minX: 0, minZ: 0, width: 400, depth: 400 };
const flat = { ground: (x, y) => ({ x: x / PX, z: y / PX }) };

/** The model on a column that records what it says. `drag` in metres on the ground. */
function page({ seen = () => true, answer = { ok: true } } = {}) {
  const log = { said: [], sent: [], cues: [] };
  let t = 0, armed = false;
  const p = { log, wait: 0, flights: [], side: 0, money: RICH };
  const v = p.v = createVulture({ level: FIELD, visible: (x, z) => seen(x, z), send: (o) => { log.sent.push(o); return answer; }, cue: (n) => log.cues.push(n), now: () => t });
  const set = (on) => { if (on !== armed) { armed = on; v.strike.onArm(on); } };
  v.strikes = { say: (id, s) => { assert.equal(id, 'vulture'); if (s) log.said.push(s); return true; }, disarm: () => set(false) };
  v.env = flat;
  p.frame = (dt = 0.02) => { t += dt; v.frame(p.side, p.wait, p.flights); p.button = v.button(p.money, p.loadout ?? null, p.online ?? true); };
  p.arm = () => { set(true); p.frame(); };
  p.press = (x, z) => v.down(x * PX, z * PX);
  p.pull = (x, z) => { v.move(x * PX, z * PX); p.frame(); };
  p.drag = (x0, z0, x1, z1) => { p.press(x0, z0); p.pull(x1, z1); v.up(); p.frame(); };
  p.frame();
  return p;
}

test('the button: only with a Vulture in the loadout, in the upper place without a Kestrel and a Condor, with price, want of money, loading and no connection', () => {
  const p = page();
  assert.deepEqual([p.button.fee, p.button.short, p.button.reason, p.button.seconds, p.button.place], [RULE.cost, false, '', undefined, 2]);
  for (const [loadout, place] of [[['airstrike', 'light'], 0], [['airstrike', 'uav'], 2], [['airstrike', 'bomber'], 2]]) { p.loadout = loadout; p.frame(); assert.equal(p.button.place, place, loadout.join()); }
  p.loadout = ['light']; p.frame(); assert.equal(p.button, null);
  p.loadout = null; p.money = RICH - 1; p.frame(); assert.equal(p.button.short, true);
  p.online = false; p.frame(); assert.equal(p.button.reason, 'Not connected');
  p.wait = 24; p.frame(); assert.deepEqual([p.button.seconds, p.button.total], [24, RULE.loadTime]);
  p.side = null; p.frame(); assert.equal(p.button, null, 'the match is over');
});

test('press and drag draws the strip: it begins at the press, turns with the finger, has a fixed length and waits for the tick', () => {
  const p = page();
  assert.equal(p.press(100, 100), false, 'not armed: the finger moves the camera');
  p.arm();
  assert.equal(p.button.hint, 'Drag the way it must fly');
  assert.equal(p.press(100, 100), true);
  p.pull(101, 100); assert.equal(p.v.look.strips.length, 0, 'less than a finger\'s slop');
  p.pull(130, 100); assert.equal(p.v.look.strips[0].strip.heading, 0);
  p.pull(100, 150);
  const { strip } = p.v.look.strips[0];
  assert.deepEqual([strip.x, strip.z, strip.length], [100, 100, stripLength()]);
  assert.ok(Math.abs(strip.heading - Math.PI / 2) < 1e-9);
  assert.equal(p.v.plan, null, 'no tick while the finger is down');
  assert.equal(p.button.hint, 'Drag the way it must fly');
  p.v.up(); p.frame();
  assert.equal(p.v.plan, strip); assert.equal(p.button.hint, '');
  p.drag(200, 200, 150, 200);
  assert.equal(p.v.look.strips.length, 1, 'a new drag replaces it');
  assert.ok(Math.abs(Math.abs(p.v.plan.heading) - Math.PI) < 1e-9);
  assert.deepEqual(p.log.sent, [], 'nothing is sent or paid yet');
});

test('a tap draws nothing; a second finger gives the earlier strip back', () => {
  const p = page();
  p.arm(); p.press(50, 50); p.v.up(); p.frame();
  assert.equal(p.v.plan, null);
  p.drag(100, 100, 150, 100);
  const was = p.v.plan;
  p.press(200, 200); p.pull(200, 260); p.v.up(true); p.frame();
  assert.equal(p.v.plan, was); assert.equal(p.v.holding, false);
});

test('a strip at the edge moves inwards', () => {
  const p = page();
  p.arm(); p.drag(380, 100, 399, 100);
  assert.ok(Math.abs(p.v.plan.x - (400 - stripLength())) < 1e-9);
});

test('the tick sends the strip and disarms; it stays until the match says it, and goes with the last bomb', () => {
  const p = page();
  p.arm(); p.drag(100, 100, 150, 100);
  assert.equal(p.v.confirm(), true); p.frame();
  assert.deepEqual(p.log.sent, [{ x: 100, z: 100, heading: 0 }]);
  assert.equal(p.v.armed, false); assert.equal(p.v.look.strips.length, 1);
  assert.equal(p.button.seconds, RULE.loadTime, 'it loads at once, before the match answered');
  p.wait = 59; p.flights = [{ id: 7, side: 0, strip: { x: 100, z: 100, heading: 0 } }, { id: 8, side: 1, strip: null }]; p.frame();
  assert.equal(p.v.look.strips.length, 1, 'one, not two'); assert.equal(p.button.seconds, 59);
  const rev = p.v.look.rev;
  p.flights = p.flights.map((f) => ({ ...f, strip: f.strip && { ...f.strip } })); p.frame(SENT_S + 1);
  assert.equal(p.v.look.rev, rev, 'the same strip is not drawn again');
  p.flights = [{ id: 7, side: 0, strip: null }]; p.frame();
  assert.equal(p.v.look.strips.length, 0);
});

test('a tick the match never answered is forgotten, and one it refused says why', () => {
  const p = page();
  p.arm(); p.drag(100, 100, 150, 100); p.v.confirm(); p.frame(SENT_S + 0.1); p.frame();
  assert.equal(p.v.look.strips.length, 0); assert.equal(p.button.seconds, undefined);
  p.arm(); p.drag(100, 100, 150, 100); p.v.confirm(); p.v.refused('money'); p.frame();
  assert.equal(p.v.look.strips.length, 0); assert.equal(p.log.said.at(-1), 'Not enough money');
  const q = page({ answer: { ok: false, reason: 'offline' } });
  q.arm(); q.drag(100, 100, 150, 100); assert.equal(q.v.confirm(), false); q.frame();
  assert.equal(q.log.said.at(-1), 'Not connected'); assert.ok(q.v.plan, 'the strip still lies there');
});

test('the middle out of sight: the strip is red and the tick says why', () => {
  let sight = false;
  const p = page({ seen: () => sight });
  p.arm(); p.drag(100, 100, 150, 100);
  assert.equal(p.v.look.strips[0].red, true);
  assert.equal(p.v.confirm(), false);
  assert.deepEqual([p.log.said.at(-1), p.log.sent.length, p.v.armed], ['Your side must see the middle', 0, true]);
  sight = true; p.frame(); assert.equal(p.v.look.strips[0].red, false);
});

test('the cross: nothing is sent; another side starts clean', () => {
  const p = page();
  p.arm(); p.drag(100, 100, 150, 100); p.v.cancel(); p.frame();
  assert.deepEqual([p.v.armed, p.v.look.strips.length, p.log.sent.length], [false, 0, 0]);
  p.arm(); p.drag(100, 100, 150, 100); p.side = 1; p.frame();
  assert.equal(p.v.plan, null);
});

test('online: the own strip and the seconds arrive, the strip goes with the last bomb, the other side never gets either', async () => {
  const level = await loadLevelFromDisk(fileURLToPath(new URL('..', import.meta.url)), 'valley_04'), match = createMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1 });
  match.money[0] = 1e6;
  placeStartHq(match, 0); placeStartHq(match, 1);
  const home = match.structures.find((b) => b.side === 0 && b.kind === 'hq'), s = stripOf(level, home.x - stripLength() / 2, home.z + 25, 0);
  const r = orderAirstrike(match, 0, s);
  assert.equal(r.ok, true, r.reason);
  const views = [0, 1].map((side) => { const v = createOnlineView({ delay: 0 }); v.applyFull(encodeFull(match, side, 0), 0); return v; });
  const [own, other] = views.map((v) => v.frame(0));
  assert.ok(Math.abs(own.flights[0].strip.x - s.x) < 0.01); assert.equal(own.strike, RULE.loadTime);
  assert.equal(other.flights.length, 1); assert.equal(other.flights[0].strip, null); assert.equal(other.strike, 0);
  const f = match.flights[0], last = targetUntil(f) + RULE.bombFall;
  while (match.time < last - 0.1) stepMatch(match);
  assert.equal(stripLive(f), true);
  while (match.time < last + 0.1) stepMatch(match);
  assert.equal(stripLive(f), false); assert.equal(match.flights.length, 1, 'the aircraft still flies out');
  views[0].applySnap(encodeSnap(match, [], 0, 0), 1);
  assert.equal(views[0].frame(1).flights[0].strip, null);
});

test('the ground marks have room for the strip being drawn and three on their way', () => {
  const marks = createStrikeMarks({}), mesh = marks.group.children[0];
  const strips = (n) => ({ rev: n, strips: Array.from({ length: n }, (_, i) => ({ strip: stripOf(null, i * 30, 0, 0.7), red: i === 0 })) });
  marks.update(strips(1));
  const one = mesh.geometry.drawRange.count;
  assert.ok(one > 0 && mesh.visible);
  marks.update(strips(4));
  assert.equal(mesh.geometry.drawRange.count, 4 * one, `capacity ${CAPACITY}`);
  marks.update({ rev: 9, strips: [] });
  assert.equal(mesh.visible, false);
});

test('the dock says what each weapon does', () => {
  const found = new Map(), el = { hidden: false, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, querySelector(s) { if (!found.has(s)) found.set(s, { textContent: '', addEventListener() {} }); return found.get(s); }, append() {} };
  const was = globalThis.document;
  globalThis.document = { createElement: () => el };
  try {
    const dock = createLaunchDock({ querySelector: () => null, append() {} }, { onCancel() {}, onConfirm() {} });
    const says = () => [el.hidden, el.attrs['aria-label'], found.get('.launch-hint')?.textContent, found.get('.launch-ok span')?.textContent];
    assert.equal(dock.set('vulture'), true); assert.deepEqual(says(), [false, 'Send the Vulture', 'Drag again to change it', 'Send · 250K']);
    assert.equal(dock.set('vulture'), false);
    dock.set('condor'); assert.deepEqual(says(), [false, 'Launch the Condor', 'Drag the line to bend it', 'Launch']);
    assert.equal(dock.set(null), true); assert.equal(el.hidden, true);
  } finally { globalThis.document = was; }
});

test('both pages run the model every frame, draw its strips and make them ready before the battle', () => {
  for (const f of ['main.js', 'net/online_game.js']) {
    const s = source(f);
    assert.match(s, /vulture\.frame\((match\.result|canBuild)/, f);
    assert.match(s, /play\.strikes\.update\('vulture', vulture\.button\(/, f);
    assert.match(s, /strikeMarks\.update\(vulture\.look\)/, f);
    assert.match(s, /once: \[.*strikeMarks\.group/, f);
    assert.match(s, /stage\.scene\.add\(strikeMarks\.group\)/, f);
  }
  assert.match(source('net/online_game.js'), /msg\.strike\).*vulture\.refused/);
});
