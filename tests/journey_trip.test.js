import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrip, WAIT_MS } from '../src/journey/trip.js';

/** A trip on a clock of its own. `state` is the lobby's; asking and leaving make the lobby speak at once, as online_game.js does. */
function setup({ leaves = 'sent' } = {}) {
  const log = [], timers = new Map();
  let t = 0, id = 0;
  const w = { log, state: null, leaves };
  w.trip = createTrip({
    ask: () => { log.push('ask'); w.trip.lobby(w.state); },
    leave: () => { log.push('leave'); if (w.leaves === 'sent') w.trip.lobby(w.state); return w.leaves; },
    back: (why) => log.push(`back ${why}`),
    setTimeout: (fn, ms) => { timers.set(++id, { fn, at: t + ms }); return id; }, clearTimeout: (n) => timers.delete(n),
  });
  w.say = (state) => { w.state = state; w.trip.lobby(state); };
  w.pass = (ms) => { t += ms; for (const [n, x] of [...timers]) if (x.at <= t && timers.delete(n)) x.fn(); };
  return w;
}

test('a battle: asked once, and back when the lobby is empty again', () => {
  const w = setup();
  w.say(null); w.say('idle'); w.say('idle'); w.say('playing');
  w.pass(WAIT_MS * 10);
  w.say('ended'); w.say('idle');
  assert.deepEqual(w.log, ['ask', 'back null']);
});

test('another battle is on: back at once, without a seat to give up twice', () => {
  const w = setup({ leaves: 'not-seated' });
  w.say('full');
  assert.deepEqual(w.log, ['back full', 'leave']);
  w.say('full'); w.say('idle');
  assert.equal(w.log.length, 2);
});

test('nothing happens: back after the wait, from every state before the battle', () => {
  for (const states of [[], ['idle'], ['ended'], ['idle', 'waiting']]) {
    const w = setup();
    states.forEach(w.say);
    w.pass(WAIT_MS - 1);
    assert.ok(!w.log.some((l) => l.startsWith('back')), states.join());
    w.pass(1);
    assert.equal(w.log.filter((l) => l === 'back silent').length, 1, states.join());
  }
});

test('the seat comes after the player went back: given up', () => {
  const w = setup({ leaves: 'not-seated' });
  w.say('idle'); w.pass(WAIT_MS);
  w.leaves = 'sent';
  w.say('playing'); w.say('playing');
  assert.deepEqual(w.log, ['ask', 'back silent', 'leave', 'leave']);
});

test('a lost connection in the battle: a short one is nothing, a long one leads back', () => {
  const w = setup({ leaves: 'offline' });
  w.say('idle'); w.say('playing');
  w.trip.connection(false); w.pass(WAIT_MS - 1); w.trip.connection(true); w.pass(WAIT_MS);
  assert.deepEqual(w.log, ['ask']);
  w.trip.connection(false); w.trip.connection(false); w.pass(WAIT_MS);
  assert.deepEqual(w.log, ['ask', 'back lost', 'leave']);
  w.leaves = 'sent';
  w.say('playing'); // connected again, the match still runs
  assert.deepEqual(w.log.slice(3), ['leave']);
});
