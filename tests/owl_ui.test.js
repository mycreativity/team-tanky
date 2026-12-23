// The Owl on the screen (issue #390, #402; design J08ab, J08s, J08t): which contacts stand in the field and when, what a tap on one does and says, the enemy Owl's mark,
// and what the small map is given. Without a browser: the page's screen is a flat one, 4 px a metre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FRESH, GONE_S, MAST, ORDER, TARGET, createOwl } from '../src/ui/owl.js';
import { createSelection } from '../src/input/selection.js';
import { contactRefusal } from '../src/ui/help.js';
import { RULES } from '../src/sim/rules.js';

const PX = 4, { turn: TURN } = RULES.radar;
const unit = (id, kind, x, z, o = {}) => ({ id, side: 0, kind, x, z, hp: 60, deploy: 0, unfold: 0, path: null, ...o });
const up = { deploy: 2, unfold: 1 };
const project = (p) => ({ x: p.x * PX, y: p.z * PX, onScreen: true });

/** A page: `units`, the ids selected, and what the model sent, said and played. */
function page(units, { side = 0, picked = [], answer = { ok: true } } = {}) {
  const log = { sent: [], said: [], cues: [] }, selection = createSelection();
  const owl = createOwl({ level: null, send: (ids, x, z) => { log.sent.push({ ids, x, z }); return p.answer; }, cue: (n) => log.cues.push(n), say: (t) => log.said.push(t) });
  const p = {
    owl, log, units, side, selection, answer, t: 10,
    frame(dt = 0, events = []) { p.t += dt; owl.frame({ units: p.units, side: p.side, events, t: p.t, selected: selection.has }); return p; },
    pick(...ids) { selection.set(ids); return p.frame(); },
    marks: (kind) => owl.look.marks.slice(0, owl.look.count).filter((m) => m.kind === kind).map((m) => ({ x: m.x, z: m.z, alpha: Math.round(m.alpha * 1000) / 1000 })),
    /** A tap on the ground at (x, z), `by` px beside it, as the pages do it. */
    tap(x, z, by = 0, now = p.t * 1000) {
      const at = { x: x * PX + by, y: z * PX };
      const r = selection.tap({ ...at, units: p.units, side: 0, screenOf: (u) => ({ x: u.x * PX, y: u.z * PX, r: 10 }), visibleIds: [], ground: { x, z }, now, contact: owl.contactAt(at.x, at.y, project) });
      if (r?.contact) owl.fire(r.contact);
      p.frame();
      return r;
    },
  };
  selection.set(picked);
  return p.frame();
}
const contact = (x, z) => ({ type: 'contact', x, z });
const OWL = () => unit(1, 'radar', 100, 100, up), VIPER = (o = {}) => unit(2, 'atgm', 100, 100, { ...up, ...o });
const HOLDS = [contact(110, 100), contact(150, 100), contact(195, 100)]; // 10, 50 and 95 m from the Viper

test('contacts stand in the field only while a set-up Viper is selected, and only those it can reach', () => {
  const p = page([OWL(), VIPER()]).frame(0, HOLDS);
  assert.deepEqual(p.marks(TARGET), [], 'nothing selected');
  p.pick(1);
  assert.deepEqual(p.marks(TARGET), [], 'the Owl alone fires nothing');
  p.pick(2);
  assert.deepEqual(p.marks(TARGET), [{ x: 150, z: 100, alpha: 1 }], '10 m is too near, 95 m too far');
  p.pick();
  assert.deepEqual(p.marks(TARGET), [], 'gone at once');
  p.units = [OWL(), VIPER({ deploy: 1, unfold: 0.6 })]; p.pick(2);
  assert.deepEqual(p.marks(TARGET), [], 'still setting up');
  p.units = [unit(1, 'radar', 100, 100, { deploy: 3, unfold: 0.9 }), VIPER()]; p.frame();
  assert.deepEqual(p.marks(TARGET), [], 'the Owl folds: nothing to order at');
});

test('with more Vipers selected: what at least one can reach', () => {
  const p = page([OWL(), VIPER(), unit(3, 'atgm', 130, 100, up)], { picked: [2, 3] }).frame(0, HOLDS);
  assert.deepEqual(p.marks(TARGET).map((m) => m.x), [110, 150, 195]);
});

test('a contact fades to nothing in one turn of the beam, on the map as in the field', () => {
  const p = page([OWL(), VIPER()], { picked: [2] }).frame(0, [contact(150, 100)]);
  p.frame(TURN / 2);
  assert.deepEqual([p.marks(TARGET)[0].alpha, p.owl.map.contacts[0].alpha], [0.5, 0.5]);
  p.frame(TURN / 2);
  assert.deepEqual([p.marks(TARGET), p.owl.map.contacts], [[], []]);
});

test('the enemy\'s Owl shows in every case, also to a player without one, and does not blink between two turns', () => {
  const seen = { type: 'radarSeen', x: 40, z: 60 };
  for (const [units, picked] of [[[], []], [[OWL(), VIPER()], []], [[OWL(), VIPER()], [2]], [[OWL(), VIPER({ deploy: 1 })], [2]]]) {
    const p = page(units, { picked }).frame(0, [seen]);
    assert.deepEqual(p.marks(MAST), [{ x: 40, z: 60, alpha: 1 }]);
    p.frame(TURN + 0.15);
    assert.deepEqual(p.marks(MAST), [{ x: 40, z: 60, alpha: 1 }], 'it does not fade while it works, and the next message may come a little late');
    p.frame(0, [{ ...seen, x: 44 }]);
    assert.deepEqual(p.marks(MAST), [{ x: 44, z: 60, alpha: 1 }], 'one mark, at its new place');
    p.frame(TURN + 1);
    assert.deepEqual(p.marks(MAST), []);
  }
});

test('a tap within 24 px of a target orders at that contact, once; the ring stays until the missile goes', () => {
  const p = page([OWL(), VIPER()], { picked: [2] }).frame(0, HOLDS);
  assert.ok(p.tap(150, 100, 25).move, '25 px beside it is the ground');
  const r = p.tap(150, 100, 24, 1e6);
  assert.deepEqual(r, { contact: { ids: [2], x: 150, z: 100, state: 'ready' } }, 'no drive with it');
  assert.deepEqual(p.log.sent, [{ ids: [2], x: 150, z: 100 }]);
  assert.deepEqual(p.log.cues, ['contact', 'attack']);
  assert.deepEqual(p.marks(ORDER), [{ x: 150, z: 100, alpha: 1 }]);
  p.frame(1);
  assert.equal(p.marks(ORDER).length, 1);
  p.units = [OWL(), VIPER({ busy: true })]; p.frame();
  assert.deepEqual(p.marks(ORDER), [], 'the missile is on its way');
});

test('the ring of an order goes with its time, with the selection and with a drive', () => {
  const start = () => { const p = page([OWL(), VIPER()], { picked: [2] }).frame(0, HOLDS); p.tap(150, 100); assert.equal(p.marks(ORDER).length, 1); return p; };
  let p = start(); p.frame(RULES.atgm.contactWait + 0.1); assert.equal(p.marks(ORDER).length, 0);
  p = start(); p.pick(); assert.equal(p.marks(ORDER).length, 0);
  p = start(); p.units = [OWL(), VIPER({ path: [{ x: 1, z: 1 }] })]; p.frame(); assert.equal(p.marks(ORDER).length, 0);
});

test('a target can be ordered at in the first nine tenths of its life; then, and a moment after, "Contact lost"', () => {
  for (const [age, state] of [[FRESH * TURN - 0.01, 'ready'], [FRESH * TURN + 0.01, 'lost'], [TURN + GONE_S - 0.01, 'lost'], [TURN + GONE_S + 0.01, undefined]]) {
    const p = page([OWL(), VIPER()], { picked: [2] }).frame(0, HOLDS).frame(age);
    const r = p.tap(150, 100);
    assert.equal(r.contact?.state, state, `${age} s`);
    assert.equal(!!r.move, state === undefined, `${age} s: a tap on a lost contact never sends the Viper out of its ambush`);
    assert.deepEqual(p.log.said, state === 'lost' ? ['Contact lost'] : []);
    assert.equal(p.log.sent.length, state === 'ready' ? 1 : 0);
  }
  const p = page([OWL(), VIPER()], { picked: [2] }).frame(0, HOLDS).frame(FRESH * TURN + 0.1).frame(0, [contact(153, 100)]);
  assert.equal(p.tap(150, 100).contact.x, 153, 'the new contact goes before the old one that is nearer');
});

test('while the Viper reloads its targets are dimmed and a tap says "Reloading"; a loaded one beside it takes them over', () => {
  const p = page([OWL(), VIPER({ busy: true })], { picked: [2] }).frame(0, HOLDS);
  assert.equal(p.marks(TARGET)[0].alpha, 0.4);
  p.tap(150, 100);
  assert.deepEqual([p.log.sent, p.log.said, p.log.cues], [[], ['Reloading'], ['contact', 'refused']]);
  p.units.push(unit(3, 'atgm', 130, 100, up)); p.pick(2, 3);
  assert.deepEqual(p.marks(TARGET).map((m) => [m.x, m.alpha]), [[110, 1], [150, 1], [195, 1]]);
  p.tap(150, 100);
  assert.equal(p.log.sent.length, 1);
  assert.equal(p.marks(ORDER).length, 1, 'the busy one does not end the ring of the other\'s order');
});

test('what the server refuses: only what a tap can bring about has words', () => {
  assert.deepEqual(['reload', 'old', 'setup', 'near', 'far', 'invalid', 'ended', undefined].map(contactRefusal), ['Reloading', 'Contact lost', '', '', '', '', '', '']);
  const p = page([OWL(), VIPER()], { picked: [2] }).frame(0, HOLDS);
  p.tap(150, 100); p.owl.refused('old'); p.frame();
  assert.deepEqual([p.log.said, p.marks(ORDER)], [['Contact lost'], []]);
  p.owl.refused('far');
  assert.deepEqual(p.log.said, ['Contact lost'], 'silent');
});

test('a Viper and a Hare: the Viper gets the contact, the Hare the drive; without a Viper it is a drive; a unit goes before a contact', () => {
  const hare = unit(3, 'buggy', 90, 120);
  const p = page([OWL(), VIPER(), hare], { picked: [2, 3] }).frame(0, HOLDS);
  assert.deepEqual(p.tap(150, 100), { contact: { ids: [2], x: 150, z: 100, state: 'ready' }, move: { ids: [3], x: 150, z: 100 } });
  p.pick(3);
  assert.deepEqual(p.tap(150, 100, 0, 1e6), { move: { ids: [3], x: 150, z: 100 } });
  p.pick(2);
  p.units.push(unit(9, 'heavy', 152, 100, { side: 1 })); p.frame();
  assert.deepEqual(p.tap(150, 100, 0, 2e6), { attack: { ids: [2], target: 9 } });
});

test('two taps on a target do not let go of the Viper', () => {
  const p = page([OWL(), VIPER()], { picked: [2] }).frame(0, HOLDS);
  p.tap(150, 100, 0, 1000); p.tap(150, 100, 0, 1100);
  assert.deepEqual(p.selection.ids(), [2]);
});

test('the range ring of a set-up Viper reaches further while the Owl works', () => {
  const p = page([OWL(), VIPER()], { picked: [2] });
  assert.equal(p.owl.reachOf(2), RULES.atgm.radarRange);
  p.units = [unit(1, 'radar', 100, 100), VIPER()]; p.frame();
  assert.equal(p.owl.reachOf(2), 0);
});

test('the map: there while an own Owl lives; mast down no circles, and the last contacts fade', () => {
  const p = page([VIPER()]), { map } = p.owl;
  assert.equal(map.shown, false);
  p.units = [OWL(), VIPER(), unit(4, 'airdefence', 120, 100, up)]; p.frame(0, HOLDS);
  assert.deepEqual([map.shown, map.working, map.contacts.length], [true, true, 3], 'all of them, whatever is selected');
  assert.deepEqual(map.radars.map((r) => [r.id, r.r, r.own]), [[1, 110, true], [4, 60, false], [2, 70, false]]);
  p.units[0] = unit(1, 'radar', 100, 100, { deploy: 3, unfold: 0.5 }); p.frame(1);
  assert.deepEqual([map.shown, map.working, map.radars.length, map.contacts.length], [true, false, 0, 3]);
  p.frame(TURN);
  assert.equal(map.contacts.length, 0);
  p.units[0].hp = 0; p.frame();
  assert.equal(map.shown, false);
});

test('another side, another match, no seat or the end of the battle: nothing stays', () => {
  const full = () => { const p = page([OWL(), VIPER()], { picked: [2] }).frame(0, [...HOLDS, { type: 'radarSeen', x: 1, z: 1 }]); assert.equal(p.owl.look.count, 2); return p; };
  let p = full(); p.side = null; p.frame(); assert.deepEqual([p.owl.look.count, p.owl.map.shown], [0, false]);
  p = full(); p.side = 1; p.frame(); assert.deepEqual([p.owl.look.count, p.owl.look.foe], [0, 0]);
  p = full(); p.owl.reset(); p.frame(); assert.equal(p.owl.look.count, 0);
  p = full(); p.t = 0; p.frame(); assert.equal(p.owl.look.count, 0, 'the clock of a new match');
});

test('the ping: the first contact after a whole turn without one, not each of them', () => {
  const p = page([OWL()]), pings = () => p.log.cues.filter((c) => c === 'contact').length;
  p.frame(1, [contact(150, 100), contact(160, 100)]);
  assert.equal(pings(), 1);
  for (let i = 0; i < 4; i++) p.frame(TURN + 0.1, [contact(150, 100)]); // the same unit every turn, driving along with the beam
  p.frame(0.4, [contact(120, 100)]);
  assert.equal(pings(), 1, 'the radar goes on finding: silent');
  p.frame(TURN); p.frame(TURN, [contact(150, 100)]);
  assert.equal(pings(), 2, 'a turn without, then something');
  p.side = 1; p.units = [{ ...OWL(), side: 1 }]; p.frame(0.1, [contact(150, 100)]);
  assert.equal(pings(), 3, 'another match');
});
