import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createVoice, MOMENTS } from '../src/audio/voice.js';
import { RULES } from '../src/sim/rules.js';
import { createCues, HQ_ALERT_GAP_MS } from '../src/audio/cues.js';

function rig({ on = true, len = 1 } = {}) {
  let t = 10000;
  const played = [], timers = [];
  const state = { on };
  const voice = createVoice({
    play: (n) => { played.push(n); return true; },
    length: () => len,
    enabled: () => state.on,
    now: () => t,
    rand: () => 0.99 * Math.random(),
    later: (fn, ms) => timers.push([t + ms, fn]),
  });
  const advance = (ms) => { t += ms; for (const [at, fn] of timers.splice(0).filter(Boolean)) { if (at <= t) fn(); else timers.push([at, fn]); } };
  return { voice, played, state, advance, at: () => t };
}
const ME = 0, THEM = 1;

test('the line sets match tools/audio/voice.json and the shipped manifest', () => {
  const ids = JSON.parse(fs.readFileSync(new URL('../tools/audio/voice.json', import.meta.url), 'utf8')).lines.map((l) => l.id);
  const mapped = Object.values(MOMENTS).flatMap((m) => m.lines);
  assert.deepEqual([...mapped].sort(), [...ids].sort());
  const manifest = JSON.parse(fs.readFileSync(new URL('../assets/audio/manifest.json', import.meta.url), 'utf8')).sounds;
  for (const id of mapped) {
    const s = manifest.find((x) => x.name === id);
    assert.ok(s, `${id} in the manifest`);
    assert.equal(s.bus, 'interface');
    assert.equal(s.late, true, `${id} loads late`);
    assert.ok(s.files.length >= 1 && s.files.length <= 3, `${id} has 1 to 3 takes`);
  }
});

const EVENTS = {
  build_started: { type: 'queued', side: ME, kind: 'light' },
  unit_ready: { type: 'built', side: ME, kind: 'light', id: 5 },
  building_placed: { type: 'placed', side: ME, kind: 'turret', id: 9 },
  structure_done: { type: 'finished', side: ME, kind: 'turret', id: 9 },
  base_attack: { type: 'hit', id: 200000, side: ME, kind: 'hq', damage: 5 },
  unit_lost: { type: 'destroyed', side: ME, kind: 'light', id: 5 },
};

test('every moment plays a line of its own set', () => {
  for (const [moment, e] of Object.entries(EVENTS)) {
    const r = rig();
    r.voice.onEvents([e], ME);
    assert.equal(r.played.length, 1, moment);
    assert.ok(MOMENTS[moment].lines.includes(r.played[0]), moment);
  }
  for (const moment of ['funds_low', 'last_minute', 'win', 'lose']) {
    const r = rig();
    assert.equal(r.voice.say(moment), true);
    assert.ok(MOMENTS[moment].lines.includes(r.played[0]), moment);
  }
  const upgraded = rig();
  upgraded.voice.onEvents([{ type: 'upgraded', side: ME, id: 9, level: 2 }], ME);
  assert.ok(MOMENTS.structure_done.lines.includes(upgraded.played[0]));
});

test('never the same line twice in a row for a moment', () => {
  const r = rig();
  for (let i = 0; i < 200; i++) { r.voice.say('build_started'); r.advance(10000); }
  assert.equal(r.played.length, 200);
  for (let i = 1; i < r.played.length; i++) assert.notEqual(r.played[i], r.played[i - 1]);
  assert.ok(new Set(r.played).size > 1);
});

test('5 buys in 1 s give 1 line; the cooldown ends after 4 s', () => {
  const r = rig();
  for (let i = 0; i < 5; i++) { r.voice.onEvents([EVENTS.build_started], ME); r.advance(200); }
  assert.equal(r.played.length, 1);
  r.advance(4000);
  r.voice.onEvents([EVENTS.build_started], ME);
  assert.equal(r.played.length, 2);
});

test('one line at a time: a line while one plays is dropped, a warning waits for it', () => {
  const r = rig({ len: 2 });
  r.voice.onEvents([EVENTS.unit_ready], ME);
  r.advance(500);
  r.voice.onEvents([EVENTS.building_placed], ME); // dropped
  r.voice.onEvents([EVENTS.base_attack], ME); // waits
  r.voice.onEvents([{ ...EVENTS.base_attack, damage: 1 }], ME); // the one waiting place is taken
  assert.equal(r.played.length, 1);
  r.advance(2000);
  assert.equal(r.played.length, 2);
  assert.ok(MOMENTS.base_attack.lines.includes(r.played[1]));
  r.advance(5000);
  assert.equal(r.played.length, 2, 'the dropped line does not come back');
});

test('cooldowns: unit lost 8 s, base hit as HQ_ALERT_GAP_MS', () => {
  const r = rig();
  r.voice.onEvents([EVENTS.unit_lost], ME);
  r.advance(7000);
  r.voice.onEvents([EVENTS.unit_lost], ME);
  assert.equal(r.played.length, 1);
  r.advance(1000);
  r.voice.onEvents([EVENTS.unit_lost], ME);
  assert.equal(r.played.length, 2);
  const h = rig();
  h.voice.onEvents([EVENTS.base_attack], ME);
  h.advance(HQ_ALERT_GAP_MS - 1);
  h.voice.onEvents([EVENTS.base_attack], ME);
  assert.equal(h.played.length, 1);
  h.advance(2);
  h.voice.onEvents([EVENTS.base_attack], ME);
  assert.equal(h.played.length, 2);
});

test('the other side, hits that do no damage, hits on other things and a batch that ends give no voice', () => {
  const r = rig();
  r.voice.onEvents([
    { type: 'queued', side: THEM, kind: 'light' }, { type: 'built', side: THEM, kind: 'light', id: 1 },
    { type: 'placed', side: THEM, kind: 'turret', id: 2 }, { type: 'finished', side: THEM, kind: 'turret', id: 2 },
    { type: 'upgraded', side: THEM, id: 2, level: 2 }, { type: 'destroyed', side: THEM, kind: 'light', id: 3 },
    { ...EVENTS.base_attack, side: THEM }, { ...EVENTS.base_attack, damage: 0 }, { type: 'hit', id: 4, damage: 9 },
    { type: 'destroyed', side: ME, kind: 'hq', id: 200000 },
    { type: 'shot', id: 4 }, { type: 'move' },
  ], ME);
  r.voice.onEvents([EVENTS.unit_lost, { type: 'ended' }], ME);
  assert.deepEqual(r.played, []);
  const bot = rig(); // the bot is side 1 when I am side 0, and the other way round
  bot.voice.onEvents([EVENTS.build_started, EVENTS.unit_ready], THEM);
  assert.deepEqual(bot.played, []);
});

test('Voice off silences the voice only, and the cues keep their beeps', () => {
  const beeps = [];
  const r = rig({ on: false });
  const cues = createCues({ play: (n) => { beeps.push(n); return true; }, voice: r.voice, now: () => r.at() });
  cues.onEvents([{ type: 'finished', side: ME, kind: 'turret', id: 1 }, EVENTS.base_attack], ME);
  cues.clock(0, null, ME);
  cues.clock(RULES.matchTime - 30, null, ME);
  cues.clock(RULES.matchTime, { winner: ME }, ME);
  assert.deepEqual(r.played, []);
  assert.ok(beeps.includes('cue_button') && beeps.includes('cue_plateau_lost') && beeps.includes('cue_last_minute') && beeps.includes('cue_win'));
  r.state.on = true;
  assert.equal(r.voice.say('funds_low'), true);
});

test('cues feed the voice: last minute, win and lose (no line for a draw)', () => {
  const r = rig();
  const cues = createCues({ play: () => true, voice: r.voice, now: () => r.at() });
  cues.clock(0, null, ME);
  cues.clock(RULES.matchTime - 30, null, ME);
  assert.equal(r.played.length, 1);
  assert.ok(MOMENTS.last_minute.lines.includes(r.played[0]));
  r.advance(5000);
  cues.clock(RULES.matchTime, { winner: THEM }, ME);
  assert.ok(MOMENTS.lose.lines.includes(r.played[1]));
  const d = rig();
  createCues({ play: () => true, voice: d.voice, now: () => d.at() }).clock(1, { winner: null }, ME);
  assert.deepEqual(d.played, []);
});

test('a sound that is not decoded yet (play says no) speaks nothing and costs no cooldown', () => {
  let ok = false;
  const played = [];
  const voice = createVoice({ play: (n) => { played.push(n); return ok; }, now: () => 5000 });
  assert.equal(voice.say('funds_low'), false);
  ok = true;
  assert.equal(voice.say('funds_low'), true);
});

test('review: a lost building is not "unit down"; a lost vehicle is', () => {
  const { voice, played } = rig();
  voice.onEvents([{ type: 'destroyed', side: ME, kind: 'gunTurret', id: 9001 }], ME);
  assert.equal(played.length, 0);
  voice.onEvents([{ type: 'destroyed', side: ME, kind: 'light', id: 3 }], ME);
  assert.match(played[0], /^vo_unit_lost_/);
});

test('review: a waiting warning gives way to the end of the match, which is never lost', () => {
  const { voice, played, advance } = rig({ len: 2 });
  voice.say('build_started');
  voice.say('base_attack'); // waits
  voice.say('win'); // weightier: takes the place
  advance(3000);
  assert.equal(played.length, 2);
  assert.match(played[1], /^vo_win_/);
});

test('review: reset drops the old match\'s waiting warning, cooldowns and busy line', () => {
  const { voice, played, advance } = rig({ len: 2 });
  voice.say('build_started');
  voice.say('lose'); // waits
  voice.reset();
  assert.equal(voice.say('build_started'), true, 'no cooldown or busy line from the old match');
  advance(10000);
  assert.ok(!played.some((n) => n.startsWith('vo_lose_')), 'the old warning never speaks');
});

test('issue #236: a Mule that waits for money says "funds low"; waiting for power says nothing new', () => {
  const r = rig();
  r.voice.onEvents([{ type: 'jobWaits', side: ME, id: 4, kind: 'workshop', reason: 'money' }], ME);
  assert.equal(r.played.length, 1);
  assert.ok(MOMENTS.funds_low.lines.includes(r.played[0]));
  const q = rig();
  q.voice.onEvents([{ type: 'jobWaits', side: ME, id: 4, kind: 'workshop', reason: 'power' }, { type: 'cableCut', side: ME, id: 1 }], ME);
  assert.equal(q.played.length, 0);
});
