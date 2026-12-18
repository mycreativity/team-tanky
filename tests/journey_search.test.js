// J06, J07 and J03f without DOM (#279): what each screen says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES } from '../src/sim/rules.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { view as searchView, clock, battleLine } from '../src/journey/screens/search/model.js';
import { view as versusView, tipOf, countOf } from '../src/journey/screens/versus/model.js';
import { runningText, leftOf } from '../src/journey/screens/running/model.js';
import { stickerOf } from '../src/journey/data/looks.js';

test('J06: the clock, the line of the battle, the place in line, found', () => {
  assert.equal(clock(7), '0:07');
  assert.equal(clock(75.9), '1:15');
  assert.equal(battleLine(), `Dry River · 1 against 1 · up to ${RULES.matchTime / 60} min`);
  assert.equal(searchView({ search: { state: 'searching', elapsed: 0, at: 0 } }, 7.4).clock, '0:07');
  assert.equal(searchView({ search: { state: 'searching', elapsed: 30, at: 1000 } }, 2, 3000).clock, '0:32', 'the server\'s count runs on over a break');
  assert.equal(searchView({ search: null }, 12).clock, '0:12', 'the connection is away: the page\'s own count');
  assert.match(searchView({ search: { state: 'busy', place: 2, elapsed: 0, at: 0 } }, 0).busy, /2nd in line/);
  const found = searchView({ search: null, battle: { id: 'b', phase: 'found' } }, 9);
  assert.equal(found.title, 'Opponent found');
  assert.equal(found.busy, null);
});

test('J07: both people the same way, the countdown, a tip from the own loadout', () => {
  const v = versusView({ battle: { id: 'x', me: { name: 'Marten', rank: 5, sticker: 'anchor' }, foe: { name: 'Kestrel_77', rank: 4, sticker: 'skull' } }, player: { loadout: ['buggy', null] } });
  assert.deepEqual([v.me.name, v.me.rank, v.foe.name, v.foe.rank], ['Marten', 'Commander', 'Kestrel_77', 'Marine']);
  assert.equal(v.me.own, true);
  assert.equal(v.foe.own, false);
  assert.match(v.foe.sticker, /^assets\/ui\/journey\/sticker-\d+\.webp$/);
  assert.equal(Object.keys(v.foe).sort().join(), Object.keys(v.me).sort().join(), 'nothing tells a computer from a person');
  assert.equal(v.middle, 'VS');
  assert.equal(versusView({ battle: { id: 'x' }, count: 2 }).middle, '2');
  assert.equal(versusView({ battle: { id: 'x' }, count: 0 }).middle, 'VS');
  assert.equal(countOf(3000, 0), 3);
  assert.equal(countOf(3000, 2100), 1);
  assert.equal(countOf(undefined, 0), null);
  assert.match(v.tip, new RegExp(`^Hare: .*${RULES.vision.buggy} m.*${RULES.buggy.range} m`), 'the field advice, numbers from RULES');
});

test('J07: every unit kind has a tip; the same battle always the same one; never a kind outside UNIT_KINDS', () => {
  for (const k of UNIT_KINDS.filter((x) => x !== 'salvage')) assert.ok(!tipOf([k], 'b').startsWith('Mule'), k);
  const row = ['buggy', 'light', 'heavy', 'artillery'];
  assert.equal(tipOf(row, 'abc'), tipOf(row, 'abc'));
  assert.ok(new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => tipOf(row, id).split(':')[0])).size > 1, 'battles differ');
  assert.match(tipOf(['dragonfly', 'nope', null], 'b'), /^Mule/);
});

test('J03f: the opponent and the time to go', () => {
  const b = { foe: { name: 'Kestrel_77' }, elapsed: RULES.matchTime - 372 };
  assert.equal(runningText(b), 'You against Kestrel_77, 6:12 to go. Your units keep fighting.');
  assert.equal(runningText(b, 12), 'You against Kestrel_77, 6:00 to go. Your units keep fighting.');
  assert.equal(leftOf({ elapsed: RULES.matchTime + 5 }), 0);
});

test('J07: with the battle\'s looks (#275, after the clash rule) the stickers and camos are the battle\'s, by side; without them the people\'s own', () => {
  const me = { name: 'Marten', rank: 1, sticker: 'anchor', camo: 'woodland' }, foe = { name: 'Kestrel_77', rank: 4, sticker: 'anchor', camo: 'woodland' };
  const looks = [{ sticker: 'skull', camo: 'desert' }, { sticker: 'anchor', camo: 'snow', mark: true }];
  const one = versusView({ battle: { id: 'b', me, foe, side: 1, looks } });
  const file = (id) => `assets/ui/journey/${stickerOf(id).file}`;
  assert.notEqual(file('anchor'), file('skull'));
  assert.equal(one.me.sticker, file('anchor'));
  assert.equal(one.me.camo, 'snow', 'side 1: the changed camo, as in the battle');
  assert.equal(one.foe.sticker, file('skull'), 'the battle\'s sticker, not the person\'s own');
  assert.equal(one.foe.camo, 'desert');
  const own = versusView({ battle: { id: 'b', me, foe, side: 0 } });
  assert.equal(own.me.camo, 'woodland');
  assert.equal(own.foe.sticker, file('anchor'));
});
