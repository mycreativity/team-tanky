import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCues, CUES, MIN_GAP_MS, END_PHRASE_MS } from '../src/audio/cues.js';
import { LATE_FALL } from '../src/ui/battle_end.js';

const ON_CLOCK_MS = END_PHRASE_MS + LATE_FALL * 1000; // a win on the clock: the loser's HQ goes up a moment later

function rig({ sound = true } = {}) {
  let t = 1000;
  const played = [], buzzed = [];
  const cues = createCues({
    play: (name) => { played.push(name); return true; },
    buzz: (name) => { buzzed.push(name); return true; },
    soundOn: () => sound,
    now: () => t,
  });
  return { cues, played, buzzed, at(ms) { t = ms; }, advance(ms) { t += ms; } };
}

test('the table: every row of the spec, sound and haptic', () => {
  const want = {
    select: ['cue_select', 'tick'], move: ['cue_move', 'tick'], attack: ['cue_attack', 'tick'],
    refused: ['cue_refused', 'double'], buy: ['cue_move', 'tick'], button: ['cue_button', null],
    tank_lost: ['cue_tank_lost', 'long'], hq_hit: ['cue_plateau_lost', 'long'], last_minute: ['cue_last_minute', null], contact: ['cue_contact', null], lead: ['cue_contact', 'double'],
    win: ['cue_win', 'long'], lose: ['cue_lose', 'long'], draw: ['cue_draw', 'long'],
  };
  assert.deepEqual(Object.keys(CUES).sort(), Object.keys(want).sort());
  for (const [k, [sound, haptic]] of Object.entries(want)) assert.deepEqual([CUES[k].sound, CUES[k].haptic], [sound, haptic], k);
});

test('fire plays the sound and the haptic; a button has no haptic; unknown names do nothing', () => {
  const r = rig();
  assert.equal(r.cues.fire('select'), true);
  r.cues.fire('button');
  assert.deepEqual(r.played, ['cue_select', 'cue_button']);
  assert.deepEqual(r.buzzed, ['tick']);
  assert.equal(r.cues.fire('nope'), false);
});

test('repeat guard: one cue at most about ten times a second; other cues are not held back', () => {
  const r = rig();
  assert.equal(MIN_GAP_MS, 100);
  assert.equal(r.cues.fire('move'), true);
  r.advance(60);
  assert.equal(r.cues.fire('move'), false, 'too soon');
  assert.equal(r.cues.fire('refused'), true, 'another cue');
  r.advance(40);
  assert.equal(r.cues.fire('move'), true, '100 ms on');
  assert.equal(r.played.filter((n) => n === 'cue_move').length, 2);
  assert.equal(r.buzzed.filter((n) => n === 'tick').length, 2, 'a refused cue does not buzz either');
});

test('sound at zero: no sound, but the haptic (its own setting) still answers', () => {
  const r = rig({ sound: false });
  assert.equal(r.cues.fire('refused'), true);
  assert.deepEqual(r.played, []);
  assert.deepEqual(r.buzzed, ['double']);
});

test('select: one cue per tap, none for an emptied selection, one for a double-tap that selects a kind', () => {
  const r = rig();
  r.cues.select([4]);
  assert.deepEqual(r.played, ['cue_select']);
  r.advance(200); // the second tap of the double-tap: the kind
  r.cues.select([4, 5, 6]);
  assert.deepEqual(r.played, ['cue_select'], 'the double-tap gave one cue in all');
  r.advance(500);
  r.cues.select([]);
  assert.deepEqual(r.played, ['cue_select'], 'nothing selected: no cue');
  r.advance(500);
  r.cues.select([4, 5, 6]); // a box
  r.advance(150);
  r.cues.select([9]); // another tank soon after: a real new selection
  assert.equal(r.played.length, 3);
});

test('select: a group after a slow first tap, or without the first tank in it, is a new cue', () => {
  const r = rig();
  r.cues.select([4]);
  r.advance(800);
  r.cues.select([4, 5]);
  assert.equal(r.played.length, 2, 'too late for a double-tap');
  r.advance(200);
  r.cues.select([7]);
  r.advance(200);
  r.cues.select([8, 9]);
  assert.equal(r.played.length, 4, 'tank 7 is not in the group');
});

test('events: one of your tanks destroyed gives a cue, an enemy one does not', () => {
  const r = rig();
  r.cues.onEvents([{ type: 'destroyed', id: 3, side: 0 }], 0);
  r.advance(200);
  r.cues.onEvents([{ type: 'destroyed', id: 9, side: 1 }, { type: 'shot', id: 1 }, { type: 'lost', side: 0 }], 0);
  assert.deepEqual(r.played, ['cue_tank_lost'], 'an enemy tank lost, and a shot, are not interface cues');
});

test('events: several of your tanks in one batch give one cue; the batch that ends the match is the phrase\'s', () => {
  const r = rig();
  r.cues.onEvents([{ type: 'destroyed', id: 1, side: 0 }, { type: 'destroyed', id: 2, side: 0 }], 0);
  assert.equal(r.played.length, 1);
  r.advance(500);
  r.cues.onEvents([{ type: 'destroyed', id: 3, side: 0 }, { type: 'ended', winner: 1 }], 0);
  assert.equal(r.played.length, 1, 'the last tank and the end: only the end phrase');
});

test('clock: one warning when the clock passes 1:00, not at a load inside the last minute, again in a new match', () => {
  const r = rig();
  r.cues.clock(0, null, 0);
  r.cues.clock(538, null, 0);
  assert.deepEqual(r.played, []);
  r.cues.clock(540, null, 0);
  assert.deepEqual(r.played, ['cue_last_minute'], 'passes 1:00 left');
  r.advance(500);
  r.cues.clock(541, null, 0);
  r.cues.clock(599, null, 0);
  assert.equal(r.played.length, 1, 'once');
  const late = rig();
  late.cues.clock(570, null, 0); // a page that loaded into the last minute
  late.cues.clock(571, null, 0);
  assert.deepEqual(late.played, []);
  const back = rig();
  back.cues.clock(400, null, 0);
  back.cues.clock(580, null, 0); // a connection that comes back in the last minute (#356)
  assert.deepEqual(back.played, []);
  r.cues.clock(600, { winner: 0, reason: 'damage' }, 0);
  r.cues.clock(0, null, 0); // rematch
  r.advance(500);
  r.cues.clock(541, null, 0);
  assert.equal(r.played.filter((n) => n === 'cue_last_minute').length, 2);
});

test('clock: the result gives win, lose or draw once, with the end card', () => {
  for (const [result, side, name] of [
    [{ winner: 0, reason: 'base' }, 0, 'cue_win'],
    [{ winner: 1, reason: 'base' }, 0, 'cue_lose'],
    [{ winner: 0, reason: 'damage' }, 1, 'cue_lose'],
    [{ winner: null, reason: 'draw' }, 0, 'cue_draw'],
  ]) {
    const r = rig();
    r.cues.clock(300, null, side);
    r.cues.clock(301, result, side);
    r.cues.clock(301, { ...result }, side); // every frame hands in a new object online
    r.advance(result.reason === 'damage' ? ON_CLOCK_MS : END_PHRASE_MS);
    r.cues.clock(301, { ...result }, side);
    r.cues.clock(301, { ...result }, side);
    assert.deepEqual(r.played, [name]);
    assert.deepEqual(r.buzzed, ['long']);
  }
  const r = rig();
  r.cues.clock(600, { winner: 0, reason: 'damage' }, 0);
  r.advance(ON_CLOCK_MS);
  r.cues.clock(600, { winner: 0, reason: 'damage' }, 0);
  r.cues.clock(0, null, 0);
  r.cues.clock(400, { winner: 1, reason: 'base' }, 0);
  r.advance(END_PHRASE_MS);
  r.cues.clock(400, { winner: 1, reason: 'base' }, 0);
  assert.deepEqual(r.played, ['cue_win', 'cue_lose'], 'a new match ends with its own phrase');
});

test('clock (#355): the end phrase waits for the HQ to go up; a draw on the clock plays at once', () => {
  assert.equal(END_PHRASE_MS, 3200);
  const said = [];
  const make = () => {
    let t = 1000;
    const played = [];
    const cues = createCues({ play: (n) => { played.push(n); return true; }, buzz: () => true, now: () => t, voice: { say: (l) => said.push(l), onEvents() {} } });
    return { cues, played, advance(ms) { t += ms; } };
  };
  const win = { winner: 0, reason: 'base' };
  const r = make();
  r.cues.clock(300, win, 0);
  r.advance(3100);
  r.cues.clock(308, win, 0); // the match clock is no measure
  assert.deepEqual(r.played, []);
  assert.deepEqual(said, []);
  r.advance(100);
  r.cues.clock(308, win, 0);
  assert.deepEqual(r.played, ['cue_win']);
  assert.deepEqual(said, ['win'], 'the commander speaks with the phrase');

  const onClock = make(); // a win on the clock: the loser's HQ goes up all the same
  onClock.cues.clock(600, { winner: 1, reason: 'damage' }, 0);
  onClock.advance(END_PHRASE_MS);
  onClock.cues.clock(600, { winner: 1, reason: 'damage' }, 0);
  assert.deepEqual(onClock.played, [], 'that HQ starts half a second later, and so does the phrase');
  onClock.advance(LATE_FALL * 1000);
  onClock.cues.clock(600, { winner: 1, reason: 'damage' }, 0);
  assert.deepEqual(onClock.played, ['cue_lose']);

  const draw = make();
  draw.cues.clock(600, { winner: null, reason: 'damage' }, 0);
  assert.deepEqual(draw.played, ['cue_draw']);

  const again = make(); // a new match meanwhile: the phrase of the old one is dropped
  again.cues.clock(300, win, 0);
  again.advance(1000);
  again.cues.clock(0, null, 0);
  again.advance(5000);
  again.cues.clock(5, null, 0);
  assert.deepEqual(again.played, []);

  const rematch = make(); // [Rematch] before it sounded, the old result still handed in
  rematch.cues.clock(300, win, 0);
  assert.equal(rematch.cues.fadePhrases(), false, 'nothing is playing yet');
  rematch.advance(5000);
  rematch.cues.clock(300, win, 0);
  assert.deepEqual(rematch.played, []);
});

test('the end phrase is not held back by the repeat guard of an earlier cue, and fadePhrases is passed on', () => {
  let faded = null;
  const cues = createCues({ play: () => true, buzz: () => true, now: () => 5, fadePhrases: (s) => { faded = s; } });
  cues.fire('button');
  cues.fire('win');
  cues.fadePhrases();
  assert.ok(faded > 0 && faded <= 1);
});

test('own HQ hit fires hq_hit once per 10 s; an enemy HQ hit and a destroyed hq do not fire tank_lost', () => {
  assert.deepEqual([CUES.hq_hit.sound, CUES.hq_hit.haptic], ['cue_plateau_lost', 'long']);
  const r = rig();
  const own = [{ type: 'hit', id: 100001, side: 0, kind: 'hq', damage: 5 }];
  r.cues.onEvents(own, 0);
  assert.deepEqual(r.played, ['cue_plateau_lost']);
  r.advance(9000);
  r.cues.onEvents(own, 0);
  assert.equal(r.played.length, 1, 'within 10 s');
  r.advance(1500);
  r.cues.onEvents(own, 0);
  assert.equal(r.played.length, 2, 'after 10 s');
  r.advance(20000);
  r.cues.onEvents([{ type: 'hit', id: 100002, side: 1, kind: 'hq', damage: 5 }], 0);
  r.cues.onEvents([{ type: 'hit', id: 100001, side: 0, kind: 'hq', damage: 0 }], 0);
  r.cues.onEvents([{ type: 'destroyed', id: 100001, side: 0, kind: 'hq' }], 0);
  assert.equal(r.played.length, 2, 'enemy HQ, ruin hit and destroyed hq: silent');
  assert.ok(!r.played.includes('cue_tank_lost'));
});

test('select: a double tap on the only tank of its kind (the kind is the same one tank) gives one cue', () => {
  const r = rig();
  r.cues.select([4]);
  r.advance(200);
  r.cues.select([4]); // the second tap selects "every tank of the kind on screen": the same one
  assert.deepEqual(r.played, ['cue_select']);
  r.advance(600);
  r.cues.select([4]); // a slow tap on it again is a new tap
  assert.equal(r.played.length, 2);
});

test('fadePhrases twice in one go (the HUD and the online page both ask) fades once', () => {
  const fades = [];
  let t = 1000;
  const cues = createCues({ play: () => true, now: () => t, fadePhrases: (s) => fades.push(s) });
  cues.fadePhrases();
  t += 50;
  cues.fadePhrases();
  assert.equal(fades.length, 1);
  t += 2000;
  cues.fadePhrases();
  assert.equal(fades.length, 2, 'a later fade (another end) goes through');
});

test('fadePhrases says whether an end phrase may still be playing, so a page move can wait for the fade', () => {
  let t = 1000;
  const cues = createCues({ play: () => true, now: () => t, fadePhrases: () => {} });
  const end = (time, result) => { cues.clock(time, result, 0); t += result.reason === 'damage' ? ON_CLOCK_MS : END_PHRASE_MS; cues.clock(time, result, 0); };
  assert.equal(cues.fadePhrases(), false, 'no phrase was started');
  t += 5000;
  end(600, { winner: 0, reason: 'damage' }); // the end phrase starts
  t += 1000;
  assert.equal(cues.fadePhrases(), true, 'an end phrase 1 s old may still sound');
  t += 1000;
  assert.equal(cues.fadePhrases(), false, 'and once faded there is nothing to wait for');
  t += 5000;
  cues.clock(0, null, 0);
  end(400, { winner: 1, reason: 'base' });
  t += 6000;
  assert.equal(cues.fadePhrases(), false, 'a phrase long over');
});

test('a cue asked before its sound is decoded plays when it is, within a moment; later it is dropped', () => {
  let t = 1000, loaded = false;
  const played = [], timers = [];
  const cues = createCues({
    play: (name) => { if (!loaded) return false; played.push(name); return true; },
    has: () => loaded,
    later: (fn) => timers.push(fn),
    now: () => t,
  });
  cues.fire('button'); // the first click: the audio is still loading
  assert.deepEqual(played, []);
  t += 300; loaded = true;
  timers.shift()();
  assert.deepEqual(played, ['cue_button'], 'played as soon as it was there');
  // too late: dropped, not played out of turn
  loaded = false; t += 1000;
  cues.fire('button');
  t += 5000; loaded = true;
  while (timers.length) timers.shift()();
  assert.deepEqual(played, ['cue_button'], 'a click 5 s ago stays silent');
  // a page that is hidden (decoded, not running) does not queue
  const q = [];
  const hidden = createCues({ play: () => false, has: () => true, later: (fn) => q.push(fn), now: () => t });
  hidden.fire('button');
  assert.equal(q.length, 0);
});

test('late cues: taps before the decode leave one retry per sound, played once, and keep the gap', () => {
  let t = 1000, loaded = false;
  const played = [], timers = [];
  const cues = createCues({
    play: (n) => { if (!loaded) return false; played.push(n); return true; },
    has: () => loaded, later: (fn) => timers.push(fn), now: () => t,
  });
  for (let i = 0; i < 4; i++) { cues.fire('button'); t += 120; }
  loaded = true;
  while (timers.length) timers.shift()();
  assert.deepEqual(played, ['cue_button'], 'one sound for four taps');
});

test('late cues: decoded but refused (hidden page) gives up; a late end phrase counts for fadePhrases', () => {
  let t = 1000, loaded = false, running = false;
  const played = [], timers = [];
  const cues = createCues({
    play: (n) => { if (!loaded || !running) return false; played.push(n); return true; },
    has: () => loaded, later: (fn) => timers.push(fn), now: () => t, fadePhrases: () => {},
  });
  cues.fire('button');
  t += 100; loaded = true; // decoded, page still hidden
  timers.shift()();
  assert.equal(timers.length, 0, 'no further retry');
  running = true; t += 100;
  assert.deepEqual(played, [], 'nothing plays on return');
  loaded = false;
  cues.clock(600, { winner: 0, reason: 'damage' }, 0);
  t += ON_CLOCK_MS;
  cues.clock(600, { winner: 0, reason: 'damage' }, 0); // end phrase, not decoded yet
  t += 200; loaded = true;
  timers.shift()();
  assert.deepEqual(played, ['cue_win']);
  assert.equal(cues.fadePhrases(), true, 'the late phrase is seen');
});

test('fadePhrases: a duplicate call inside the fade still reports the phrase that is fading', () => {
  let t = 1000;
  const cues = createCues({ play: () => true, now: () => t, fadePhrases: () => {} });
  cues.clock(600, { winner: 0, reason: 'damage' }, 0);
  t += ON_CLOCK_MS;
  cues.clock(600, { winner: 0, reason: 'damage' }, 0);
  t += 500;
  assert.equal(cues.fadePhrases(), true); // [Rematch]
  t += 100;
  assert.equal(cues.fadePhrases(), true, 'the server move 0.1 s later still waits');
  t += 1000;
  assert.equal(cues.fadePhrases(), false);
});

test('clock (#355): a phrase that is long overdue (the page was hidden) does not come', () => {
  let t = 1000;
  const played = [];
  const cues = createCues({ play: (n) => { played.push(n); return true; }, now: () => t });
  cues.clock(300, { winner: 0, reason: 'base' }, 0);
  t += 10000;
  cues.clock(300, { winner: 0, reason: 'base' }, 0);
  cues.clock(300, { winner: 0, reason: 'base' }, 0);
  assert.deepEqual(played, []);
});
