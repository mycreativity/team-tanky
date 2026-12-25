// J06, J07 and J03f without DOM (#279): what each screen says.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RULES } from '../src/sim/rules.js';
import { SHOWN_KINDS, UNIT_KINDS } from '../src/sim/kinds.js';
import { view as searchView, clock, battleLine } from '../src/journey/screens/search/model.js';
import { view as versusView, picturesOf, tipOf, countOf, TIPS } from '../src/journey/screens/versus/model.js';
import { runningText, leftOf } from '../src/journey/screens/running/model.js';
import { CAMOS, LENT, battleLooks, camoOf, stickerOf } from '../src/journey/data/looks.js';
import { pathsOf, valueAt } from '../src/journey/data/advice.js';
import { article, unitName } from '../src/ui/names.js';

test('J06: the clock, the line of the battle, the place in line, found', () => {
  assert.equal(clock(7), '0:07');
  assert.equal(clock(75.9), '1:15');
  assert.equal(searchView({ search: null }, 0).line, `1 against 1 · up to ${RULES.matchTime / 60} min`, 'the valley comes with the opponent (#500)');
  assert.equal(battleLine('valley_04'), `Dry River · 1 against 1 · up to ${RULES.matchTime / 60} min`);
  assert.equal(battleLine('valley_05'), `Three Roads · 1 against 1 · up to ${RULES.matchTime / 60} min`);
  assert.equal(searchView({ search: { state: 'searching', elapsed: 0, at: 0 } }, 7.4).clock, '0:07');
  assert.equal(searchView({ search: { state: 'searching', elapsed: 30, at: 1000 } }, 2, 3000).clock, '0:32', 'the server\'s count runs on over a break');
  assert.equal(searchView({ search: null }, 12).clock, '0:12', 'the connection is away: the page\'s own count');
  assert.match(searchView({ search: { state: 'busy', place: 2, elapsed: 0, at: 0 } }, 0).busy, /2nd in line/);
  const found = searchView({ search: null, battle: { id: 'b', phase: 'found' } }, 9);
  assert.equal(found.title, 'Opponent found');
  assert.equal(found.busy, null);
});

test('J07: both people the same way, the countdown, a tip from the own loadout', () => {
  const v = versusView({ battle: { id: 'x', me: { name: 'Marten', rank: 7, sticker: 'anchor' }, foe: { name: 'Kestrel_77', rank: 6, sticker: 'skull' } }, player: { loadout: ['buggy', null] } });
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
  assert.equal(v.tip, `A Hare sees ${RULES.vision.buggy} m but shoots only ${RULES.buggy.range} m. Send it ahead and let your tanks fire.`, 'the picture\'s words, numbers from RULES');
});

test('J07: every unit kind has a tip of two plain sentences; the same battle always the same one; never a kind outside UNIT_KINDS', () => {
  for (const k of UNIT_KINDS) {
    const tip = tipOf([k], 'b');
    assert.ok(tip.startsWith(`${article(unitName(k)) === 'an' ? 'An' : 'A'} ${unitName(k)} `), `${k}: ${tip}`);
    assert.equal(tip.match(/\. /g)?.length, 1, `${k}: one sentence pair`);
    assert.ok(tip.endsWith('.') && !/[{}]|undefined|NaN/.test(tip), k);
    for (const path of pathsOf(TIPS[k]).filter((x) => x !== 'name')) assert.ok(Number.isFinite(valueAt(path)), `${k}: ${path} is a rule`);
  }
  assert.equal(Object.keys(TIPS).sort().join(), [...SHOWN_KINDS].sort().join(), 'one per unit, and the Vulture');
  assert.equal(tipOf(['airstrike'], 'b'), 'Damage you do and damage you take fill the Vulture. You have one a battle: keep it for the moment that counts.', '#437');
  const row = ['buggy', 'light', 'heavy', 'artillery'];
  assert.equal(tipOf(row, 'abc'), tipOf(row, 'abc'));
  assert.ok(new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => tipOf(row, id))).size > 1, 'battles differ');
  assert.match(tipOf(['dragonfly', 'nope', null], 'b'), /^Your HQ /, 'no unit with words: the HQ tip (#294: no Mule)');
  const rules = { ...RULES, buggy: { ...RULES.buggy, range: 31 } };
  assert.match(tipOf(['buggy'], 'b', { rules }), /shoots only 31 m/, 'a changed rule shows by itself');
});

test('J03f: the opponent and the time to go', () => {
  const b = { foe: { name: 'Kestrel_77' }, elapsed: RULES.matchTime - 372 };
  assert.equal(runningText(b), 'You against Kestrel_77, 6:12 to go. Your units keep fighting.');
  assert.equal(runningText(b, 12), 'You against Kestrel_77, 6:00 to go. Your units keep fighting.');
  assert.equal(leftOf({ elapsed: RULES.matchTime + 5 }), 0);
});

test('J07: with the battle\'s looks (#275, after the clash rule) the stickers and camos are the battle\'s, by side; without them the people\'s own', () => {
  const me = { name: 'Marten', rank: 1, sticker: 'anchor', camo: 'woodland' }, foe = { name: 'Kestrel_77', rank: 6, sticker: 'anchor', camo: 'woodland' };
  const looks = [{ sticker: 'skull', camo: 'desert' }, { sticker: 'anchor', camo: 'snow', mark: true }];
  const one = versusView({ battle: { id: 'b', me, foe, side: 1, looks } });
  const file = (id) => `assets/ui/journey/${stickerOf(id).file}`, wide = (id) => ({ src: `assets/ui/journey/wide-${/\d+/.exec(camoOf(id).file)[0]}.webp`, tone: camoOf(id).tones[0] });
  assert.notEqual(file('anchor'), file('skull'));
  assert.equal(one.me.sticker, file('anchor'));
  assert.deepEqual(one.me.camo, wide('snow'), 'side 1: the changed camo, as in the battle');
  assert.equal(one.foe.sticker, file('skull'), 'the battle\'s sticker, not the person\'s own');
  assert.deepEqual(one.foe.camo, wide('desert'));
  const own = versusView({ battle: { id: 'b', me, foe, side: 0 } });
  assert.deepEqual(own.me.camo, wide('woodland'));
  assert.equal(own.foe.sticker, file('anchor'));
});

test('J07 (#456): every camo has its large picture, and the base tone for as long as that is not there; a look that nobody knows is a plain half', () => {
  for (const c of CAMOS) {
    const { camo } = versusView({ battle: { id: 'b', me: { name: 'Marten', camo: c.id }, foe: {} } }).me;
    assert.ok(fs.existsSync(new URL(`../${camo.src}`, import.meta.url)), `${c.id}: ${camo.src}`);
    assert.equal(camo.tone, c.tones[0]);
  }
  const v = versusView({ battle: { id: 'b', me: { name: 'Marten' }, foe: { name: 'Kestrel_77', camo: 'nope' } } });
  assert.deepEqual([v.me.camo, v.foe.camo, v.me.sticker, v.note], [null, null, null, '']);
  assert.deepEqual(picturesOf(v), [v.me.figure], 'then only the figure is asked for, once when the ranks are the same');
});

test('J07c (#456): only the player whose camo changed reads it, with the camo of the battle, and whether it is lent', () => {
  const me = { name: 'Marten', rank: 2, sticker: 'anchor', camo: 'woodland', camos: ['woodland', 'desert'] }, foe = { name: 'Kestrel_77', rank: 2, sticker: 'skull', camo: 'woodland', camos: ['woodland'] };
  /** What both players read, `a` on side 0. */
  const both = (a, b) => { const looks = battleLooks([a, b]); return [versusView({ battle: { id: 'b', me: a, foe: b, side: 0, looks }, player: a }).note, versusView({ battle: { id: 'b', me: b, foe: a, side: 1, looks }, player: b }).note]; };
  assert.deepEqual(both(foe, me), ['', 'Same camo: you wear Desert this battle'], 'side 1 has another one');
  assert.deepEqual(both(me, foe), ['Same camo: you wear Desert this battle', ''], 'only side 0 has another one');
  assert.deepEqual(both(foe, { ...me, camos: ['woodland'] }), ['', 'Same camo: Desert, lent for this battle'], 'two new players');
  assert.deepEqual(both({ ...foe, camo: 'shadow', camos: ['shadow'] }, me), ['', 'Camos alike: you wear Desert this battle'], 'near twins');
  assert.deepEqual(both({ ...foe, camo: 'snow' }, me), ['', ''], 'nothing changed');
  for (const c of CAMOS) for (const d of CAMOS) for (const camos of [[d.id], [d.id, ...LENT]]) {
    const [a, b] = [{ ...foe, camo: c.id, camos: [c.id] }, { ...me, camo: d.id, camos }], looks = battleLooks([a, b]), notes = both(a, b);
    assert.deepEqual(notes.map(Boolean), looks.map((l) => l.mark === true), `${c.id} and ${d.id}`);
    looks.forEach((l, k) => { if (l.mark) assert.ok(notes[k].includes(camoOf(l.camo).name) && notes[k].includes('lent') === ![a, b][k].camos.includes(l.camo), notes[k]); });
  }
});

test('J07 (#456): the pictures the screen shows, to ask for them while the horn sounds', () => {
  const v = versusView({ battle: { id: 'b', side: 0, me: { rank: 1 }, foe: { rank: 4 }, looks: [{ sticker: 'wolf', camo: 'desert' }, { sticker: 'skull', camo: 'snow' }] } });
  assert.deepEqual(picturesOf(v).sort(), [v.me.figure, v.foe.figure, v.me.sticker, v.foe.sticker, v.me.camo.src, v.foe.camo.src].sort());
});

test('tipAt (#342): a new tip every 6 s, the first one when still', async () => {
  const { tipAt, TIP_S } = await import('../src/journey/screens/search/model.js');
  const tips = ['a', 'b', 'c'];
  assert.equal(tipAt(tips, 0), 'a');
  assert.equal(tipAt(tips, TIP_S - 0.1), 'a');
  assert.equal(tipAt(tips, TIP_S), 'b');
  assert.equal(tipAt(tips, TIP_S * 3), 'a', 'wraps round');
  assert.equal(tipAt(tips, 99, true), 'a', 'still: the first');
  assert.equal(tipAt([], 5), null);
});
