// The battle log's model (src/ui/battle_log.js): the event-to-line text, the fog (only what the events tell: no
// killer once the event lost its `by`, nothing without a side), the "under attack" throttle, expiry and the cap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineOf, createLogModel, createLogController, clockText, maxLines, lineOpacity, LINE_TTL, ATTACK_GAP, MAX_LINES } from '../src/ui/battle_log.js';
import { STRUCTURE_ID } from '../src/sim/structures.js';
import { maskEvent } from '../src/sim/vision.js';
import { RULES } from '../src/sim/rules.js';

const W = STRUCTURE_ID + 1;
const HQ = [STRUCTURE_ID + 8, STRUCTURE_ID + 9];
const structures = [{ id: HQ[0], side: 0, kind: 'hq' }, { id: HQ[1], side: 1, kind: 'hq' }, { id: W, side: 0, kind: 'workshop' }, { id: W + 1, side: 1, kind: 'gunTurret' }];
const kinds = { 7: 'heavy', 8: 'buggy' };
const kindOf = (id) => kinds[id];
const text = (e, side = 0, s = structures) => { const l = lineOf(e, side, s, kindOf); return l && `${l.actor} ${l.text}`; };

test('a unit destroyed: by whom, for either side', () => {
  assert.equal(text({ type: 'destroyed', id: 8, side: 1, kind: 'buggy', by: 7 }), 'Your Bison destroyed a Hare');
  assert.equal(text({ type: 'destroyed', id: 8, side: 0, kind: 'buggy', by: 7 }, 1), 'Your Bison destroyed a Hare', 'the other side reads it the same way round');
  assert.equal(text({ type: 'destroyed', id: 7, side: 0, kind: 'buggy', by: 9 }), 'Your Hare was destroyed', 'killer unknown to this page');
  assert.equal(text({ type: 'destroyed', id: 7, side: 0, kind: 'buggy', by: 7 }), 'Enemy Bison destroyed your Hare');
  assert.equal(text({ type: 'destroyed', id: 5, side: 0, kind: 'artillery', by: HQ[1] }), 'Enemy Hornet destroyed your Scorpion');
  assert.equal(text({ type: 'destroyed', id: 5, side: 1, kind: 'artillery', by: HQ[0] }), 'Your Hornet destroyed a Scorpion');
});

test('a building destroyed, finished, upgraded; a unit built', () => {
  assert.equal(text({ type: 'destroyed', id: W + 1, side: 1, kind: 'gunTurret', by: 7 }), 'Your Bison destroyed a Badger');
  assert.equal(text({ type: 'destroyed', id: W, side: 0, kind: 'workshop' }), 'Your Workshop was destroyed');
  assert.equal(text({ type: 'destroyed', id: HQ[1], side: 1, kind: 'hq' }), 'Enemy HQ was destroyed');
  assert.equal(text({ type: 'destroyed', id: W + 1, side: 1, kind: 'gunTurret', by: W }), 'Your Workshop destroyed a Badger');
  assert.equal(text({ type: 'destroyed', id: HQ[1], side: 1, kind: 'hq', by: HQ[0] }), 'Your Hornet destroyed an HQ');
  assert.equal(text({ type: 'finished', id: W, side: 0, kind: 'workshop' }), 'Your Workshop is built');
  assert.equal(text({ type: 'finished', id: W + 1, side: 1, kind: 'gunTurret' }), 'Enemy Badger is built');
  assert.equal(text({ type: 'upgraded', id: W, side: 0, level: 2 }), 'Your Workshop is upgraded to level 2');
  assert.equal(text({ type: 'upgraded', id: W + 2, side: 1, kind: 'tankWorks', level: 2 }), 'Enemy Tank Works is upgraded to level 2', 'issue #249');
  assert.equal(text({ type: 'built', side: 0, kind: 'artillery', id: 3 }), 'You built a Scorpion');
  assert.equal(text({ type: 'built', side: 1, kind: 'light', id: 3 }), 'Enemy built a Jackal');
});

test('fog and noise: no side, no line; events with no line say nothing', () => {
  assert.equal(lineOf({ type: 'built', side: 0, kind: 'light' }, null, structures, kindOf), null);
  for (const type of ['shot', 'hit', 'miss', 'queued', 'upgrading', 'crater', 'felled', 'ended']) assert.equal(lineOf({ type, side: 0 }, 0, structures, kindOf), null, type);
  const m = createLogModel();
  assert.equal(m.feed([{ type: 'built', side: 0, kind: 'light' }], { side: null, now: 0, time: 0 }), false);
  assert.equal(m.lines.length, 0);
});

test('under attack: your HQ and Workshop only, one line per building per ATTACK_GAP', () => {
  const m = createLogModel();
  const ctx = (now) => ({ side: 0, now, time: 60, structures });
  const hit = (id, damage = 5) => { const s = structures.find((k) => k.id === id); return { type: 'hit', id, side: s.side, kind: s.kind, damage }; };
  m.feed([hit(HQ[0]), hit(HQ[0]), hit(W), hit(W + 1), hit(HQ[1]), hit(W, 0)], ctx(0));
  assert.deepEqual(m.lines.map((l) => `${l.actor} ${l.text}`), ['Your HQ is under attack', 'Your Workshop is under attack']);
  m.feed([hit(HQ[0])], ctx(ATTACK_GAP - 1));
  assert.equal(m.lines.length, 2, 'inside the gap');
  m.feed([hit(HQ[0])], ctx(ATTACK_GAP + 0.5));
  assert.equal(m.lines.length, 3);
  assert.equal(m.lines[0].time, clockText(RULES.matchTime - 60));
});

test('expiry and the cap', () => {
  const m = createLogModel();
  const fin = { type: 'finished', id: W, side: 0, kind: 'workshop' };
  m.feed([fin], { side: 0, now: 100, time: 0, structures });
  assert.equal(m.expire(100 + LINE_TTL - 0.1), false);
  assert.equal(m.expire(100 + LINE_TTL), true);
  assert.equal(m.lines.length, 0);
  m.feed(Array(MAX_LINES + 3).fill(fin), { side: 0, now: 0, time: 0, structures });
  assert.equal(m.lines.length, MAX_LINES);
  m.reset();
  assert.equal(m.lines.length, 0);
});

test('clock, line count by screen, opacity', () => {
  assert.equal(clockText(900), '15:00');
  assert.equal(clockText(59.2), '1:00');
  assert.equal(maxLines(844, 390), 8);
  assert.equal(maxLines(667, 375), 8);
  assert.equal(maxLines(390, 844), 5, 'narrow');
  assert.equal(maxLines(740, 340), 5, 'short');
  assert.equal(maxLines(500, 280), 3);
  assert.equal(lineOpacity(7, 8), 1);
  assert.ok(Math.abs(lineOpacity(0, 8) - 0.3) < 1e-9);
  assert.equal(lineOpacity(0, 1), 1);
});

test('fog: a killer the side cannot see is not named (vision.js maskEvent drops its id before the log)', () => {
  const match = { tanks: [], structures: [] }; // tank 7 is nowhere in view
  const e = maskEvent(match, 0, { type: 'destroyed', id: 8, side: 0, kind: 'buggy', by: 7 });
  assert.equal(e.by, undefined);
  assert.equal(text(e), 'Your Hare was destroyed');
});

// ---- the controller (what the view draws) ----
const built = (side = 0) => ({ type: 'built', side, kind: 'light', id: 1 });
const big = { width: 844, height: 390 };
const mk = (on = true) => { const sw = { on }; const c = createLogController({ isOn: () => sw.on }); return { c, sw }; };
const cx = (o = {}) => ({ side: 0, ended: false, now: 0, time: 0, structures: [], ...o });

test('the lines show only in a match: idle outside one, open or off inside', () => {
  const { c, sw } = mk(false);
  c.update([], cx({ side: null }), big);
  assert.equal(c.state, 'idle');
  c.update([], cx(), big);
  assert.equal(c.state, 'closed');
  sw.on = true;
  assert.equal(c.state, 'open');
  c.update([], cx({ side: null }), big);
  assert.equal(c.state, 'idle');
});


test('the lines reset on a side change, a new match, and when the match is left', () => {
  const { c } = mk();
  c.update([built(0)], cx({ side: 0 }), big);
  assert.equal(c.shown.length, 1);
  c.update([], cx({ side: 1, now: 1 }), big);
  assert.equal(c.shown.length, 0, 'the sandbox side switch');
  c.update([built(1)], cx({ side: 1, now: 2 }), big);
  c.reset();
  c.update([], cx({ side: 1, now: 3 }), big);
  assert.equal(c.shown.length, 0, 'a new match');
  c.update([built(1)], cx({ side: 1, now: 4 }), big);
  c.update([], cx({ side: null, now: 5 }), big);
  assert.equal(c.shown.length, 0, 'left the match');
});

test('after the result the lines stay, with no expiry, and the HQ line lands; a rematch clears them', () => {
  const { c } = mk();
  c.update([built(0)], cx({ now: 0 }), big);
  c.update([{ type: 'destroyed', id: HQ[1], side: 1, kind: 'hq' }], cx({ now: 1, ended: true }), big);
  c.update([], cx({ now: 1000, ended: true }), big);
  assert.deepEqual(c.shown.map((l) => `${l.actor} ${l.text}`), ['You built a Jackal', 'Enemy HQ was destroyed']);
  c.reset();
  c.update([], cx({ now: 1001 }), big);
  assert.equal(c.shown.length, 0);
});

test('a quiet frame changes nothing: same lines array, same version; expiry and screen size move it', () => {
  const { c } = mk();
  c.update([built(0)], cx({ now: 0 }), big);
  const arr = c.shown, v = c.version;
  c.update([], cx({ now: 1 }), big);
  assert.equal(c.shown, arr);
  assert.equal(c.version, v);
  c.update([], cx({ now: LINE_TTL + 1 }), big);
  assert.notEqual(c.version, v);
  assert.equal(c.shown.length, 0);
  for (let i = 0; i < 8; i++) c.update([built(0)], cx({ now: 100 + i }), big);
  assert.equal(c.shown.length, 8);
  c.update([], cx({ now: 108 }), { width: 844, height: 340 });
  assert.equal(c.shown.length, 5, 'a short screen shows the newest 5');
});

test('the log has no swipe and no tab: the Settings switch alone decides, read at once', () => {
  const { c, sw } = mk(true);
  c.update([], cx(), big);
  assert.equal(c.state, 'open');
  sw.on = false;
  assert.equal(c.state, 'closed', 'off: nothing is drawn');
  sw.on = true;
  assert.equal(c.state, 'open');
});

// Issue #236: the new events of the Mule rules.
test('placed, job and cable events have lines', () => {
  assert.equal(text({ type: 'placed', id: W, side: 0, kind: 'hq' }), 'Your HQ is placed');
  assert.equal(text({ type: 'placed', id: W, side: 0, kind: 'workshop' }), 'Your Workshop is started');
  assert.equal(text({ type: 'placed', id: W + 1, side: 1, kind: 'gunTurret' }), 'Enemy Badger is started');
  assert.equal(text({ type: 'jobWaits', id: 4, side: 0, kind: 'workshop', reason: 'money' }), 'Your Mule waits for money');
  assert.equal(text({ type: 'jobWaits', id: 4, side: 0, kind: 'workshop', reason: 'needs' }), 'Your Mule waits for the HQ');
  assert.equal(text({ type: 'jobWaits', id: 4, side: 0, kind: 'cable', reason: 'power' }), 'Your Mule waits for power');
  assert.equal(text({ type: 'jobEnded', id: 4, side: 0, job: 'build', kind: 'workshop', reason: 'order', refund: 5 }), 'Your Mule stopped the Workshop, money back');
  assert.equal(text({ type: 'jobEnded', id: 4, side: 0, job: 'build', kind: 'workshop', reason: 'order', refund: 0 }), 'Your Mule stopped the Workshop');
  assert.equal(text({ type: 'jobEnded', id: 4, side: 0, job: 'build', kind: 'plant', reason: 'blocked', refund: 0 }), 'Your Mule cannot build the Plant there');
  assert.equal(text({ type: 'jobEnded', id: 4, side: 0, job: 'cable', kind: 'cable', reason: 'power', refund: 0 }), 'Your Mule stopped the cable: no power');
  assert.equal(text({ type: 'jobEnded', id: 4, side: 0, job: 'build', kind: 'plant', reason: 'dead', refund: 0 }), null, 'its loss has its own line');
  assert.equal(text({ type: 'cableCut', id: 1, cable: 1, side: 0 }), 'Your cable was cut');
  assert.equal(text({ type: 'cableCut', id: 1, cable: 1, side: 1 }), 'Enemy cable was cut');
  assert.equal(text({ type: 'cableMended', id: 1, cable: 1, side: 0 }), 'Your cable is mended');
  assert.equal(text({ type: 'cableLaid', id: 1, side: 0 }), 'Your cable is laid');
});

test('a building that loses its power says so once', () => {
  const m = createLogModel();
  const ctx = (powered, built = 1) => ({ side: 0, now: 1, time: 5, kindOf, structures: [{ id: W, side: 0, kind: 'workshop', built, powered }, { id: HQ[0], side: 0, kind: 'hq', built: 1, powered: true }, { id: W + 1, side: 1, kind: 'gunTurret', built: 1, powered: false }] });
  assert.equal(m.power(ctx(true)), false);
  assert.equal(m.power(ctx(false)), true);
  assert.equal(`${m.lines.at(-1).actor} ${m.lines.at(-1).text}`, 'Your Workshop has no power');
  assert.equal(m.power(ctx(false)), false, 'not again while it stays off');
  assert.equal(m.power(ctx(true)), false);
  assert.equal(m.power(ctx(false)), true, 'again after it came back');
  const n = createLogModel();
  n.power(ctx(true, 0.5)); assert.equal(n.power(ctx(false, 0.5)), false, 'a building that is not finished has no power to lose');
});

test('issue #242 / #246: an upgraded Mule (own side only) and a shell the Mantis shot down', () => {
  assert.deepEqual(lineOf({ type: 'muleUpgraded', side: 0, id: 5 }, 0, [], () => 'salvage'), { actor: 'Your Mule', text: 'is upgraded: it builds turrets' });
  assert.equal(lineOf({ type: 'muleUpgraded', side: 1, id: 5 }, 0, [], () => 'salvage'), null);
  assert.deepEqual(lineOf({ type: 'intercept', side: 0, id: 3, hit: true }, 0, [], () => 'airdefence'), { actor: 'Your Mantis', text: 'shot a shell down' });
  assert.deepEqual(lineOf({ type: 'intercept', side: 1, id: 3, hit: true }, 0, [], () => 'airdefence'), { actor: 'Enemy Mantis', text: 'shot your shell down' });
  assert.equal(lineOf({ type: 'intercept', side: 0, id: 3, hit: false }, 0, [], () => 'airdefence'), null, 'a miss says nothing');
});
