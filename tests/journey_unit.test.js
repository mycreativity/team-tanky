// The unit page (#277, J04e to J04l): its words for every unit, its numbers from RULES, and the one plate: PUT IN LOADOUT, or where it unlocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KINDS } from '../src/sim/kinds.js';
import { RULES } from '../src/sim/rules.js';
import { ADVICE, TYPED, PARTS, adviceOf, pathsOf, valueAt } from '../src/journey/data/advice.js';
import { view, tap, numbersOf, buildingLine } from '../src/journey/screens/unit/model.js';
import { unitTable } from '../src/journey/screens/loadout/model.js';
import { catalogOf } from '../src/journey/data/progress.js';
import { createUnitSounds } from '../src/journey/screens/unit/sounds.js';

const NB = '\u00a0';
const STARTERS = ['buggy', 'mortar', 'lynx', 'light'];
const CATALOG = { rev: 1, ranks: [{ id: 1, units: STARTERS }, { id: 4, units: ['heavy'] }, { id: 7, units: ['artillery'] }], prices: { heavy: 1000 }, opens: {} }; // the prices of a server from before #487: read by nothing
const row = (...k) => [...k, ...Array(6 - k.length).fill(null)];
const player = (over = {}) => ({ rev: 1, id: 'p', name: 'Marten', setup: 'done', rp: 180, rank: 2, parts: 1200, units: STARTERS, loadout: row(...STARTERS), sticker: 'anchor', camo: 'woodland', stickers: [], camos: [], stats: { battles: 10, won: 5, destroyed: 1, parts: 900 }, lastParts: [86, 92, 95, 88, 89], news: { loadout: false, look: false }, account: null, ...over });
const st = (over, extra = {}) => ({ conn: 'online', catalog: CATALOG, player: player(over), busy: null, ...extra });
const V = (state, kind, tab = 'numbers') => view(state, { kind, tab });
const T = (state, kind, what) => tap(state, { kind, tab: 'numbers' }, what);
const levelled = Object.keys(KINDS).filter((k) => KINDS[k].level);

/** Runs `fn` with RULES changed at `path`, and puts the old value back. */
function withRule(path, value, fn) {
  const keys = path.split('.'), last = keys.pop();
  const obj = keys.reduce((o, k) => o[k], RULES), old = obj[last];
  obj[last] = value;
  try { fn(); } finally { obj[last] = old; }
}

test('every unit of kinds.js has its words: strong and weak point and the three field texts (the Mule only comes along)', () => {
  for (const kind of Object.keys(KINDS)) {
    if (kind === 'salvage') continue; // the Mule: always there, never in the overview, no page
    if (KINDS[kind].trial) continue; // a kind on trial in the sandbox only (the Dragonfly, #265): no page until the owner decides
    assert.ok(Object.hasOwn(ADVICE, kind), `${kind}: no words in src/journey/data/advice.js`);
    const a = adviceOf(kind);
    for (const part of ['plus', 'minus', ...PARTS]) assert.ok(typeof a[part] === 'string' && a[part].length > 5, `${kind}: no ${part}, or a number the rules do not have`);
    assert.equal(a.draft, null, `${kind} is a kind of the game, not a draft`);
  }
  assert.deepEqual(levelled.filter((k) => !ADVICE[k]), []);
});

test('the numbers in the texts come from RULES: real kinds never use a draft number, and no figure is typed but the one piece of advice', () => {
  for (const [kind, a] of Object.entries(ADVICE)) {
    for (const part of ['plus', 'minus', ...PARTS]) {
      const text = a[part];
      for (const path of pathsOf(text)) {
        if (a.draft) assert.ok(Number.isFinite(valueAt(path, { numbers: a.numbers })), `${kind} ${part}: ${path} has no draft number`);
        else assert.ok(Number.isFinite(valueAt(path)), `${kind} ${part}: ${path} is not in RULES or KINDS`);
      }
      let bare = text.replace(/\{[^}]+\}/g, '');
      for (const t of TYPED) bare = bare.replace(t, '');
      assert.doesNotMatch(bare, /\d/, `${kind} ${part}: a typed number in "${text}"`);
    }
  }
});

test('what the texts claim about the rules is true (change the text when a rule changes)', () => {
  for (const [kind, a] of Object.entries(ADVICE)) for (const [claim, holds] of a.holds ?? []) assert.ok(holds(RULES, KINDS), `${kind}: "${claim}" is no longer true`);
});

test('the texts stay short: at most 9 lines of about 42 characters in the field, 2 lines per strong or weak point', () => {
  const lines = (text, width) => text.split(' ').reduce((acc, w) => { const l = acc[acc.length - 1]; if (l && (l + ' ' + w).length <= width) acc[acc.length - 1] = `${l} ${w}`; else acc.push(w); return acc; }, ['']).filter(Boolean).length;
  for (const kind of Object.keys(ADVICE)) {
    const a = adviceOf(kind);
    const field = PARTS.reduce((n, p) => n + lines(a[p], 42), 0); // the panel's 264 px hold 42 to 48 characters (measured on the page: the Owl's 3 + 2 + 3 lines, as in J04q)
    assert.ok(field <= 9, `${kind}: ${field} lines in the field`);
    for (const p of ['plus', 'minus']) assert.ok(lines(a[p], 36) <= 2, `${kind}: ${p} is longer than 2 lines`);
  }
});

test('the numbers and bars of the design (J04e, J04h, J04i) come out of RULES', () => {
  const values = (k) => numbersOf(k).map((r) => r.value);
  assert.deepEqual(values('heavy'), ['200', '17.2 /s', '55 m', '20 km/h', '55 m']);
  assert.deepEqual(values('mortar'), ['70', '4 /s', '12\u201360 m', '25 km/h', '40 m']);
  assert.deepEqual(values('artillery'), ['90', '120 / 20 s', '25\u201390 m', '23 km/h', '30 m']);
  const bars = Object.fromEntries(numbersOf('heavy').map((r) => [r.id, r.bar]));
  assert.equal(bars.health, Math.round((200 / RULES.superheavy.hp) * 1000) / 1000, 'against the most health, the Bear\'s (#433)');
  assert.equal(bars.damage, Math.round((RULES.heavy.damage / RULES.heavy.reload) / (RULES.superheavy.damage / RULES.superheavy.reload) * 1000) / 1000, 'against the most damage a second, the Bear\'s large gun (#433)');
  assert.equal(bars.range, Math.round((55 / 95) * 1000) / 1000, 'against the best range but the Scorpion\'s, the Heron 95 m (#179); the Scorpion does not count');
  assert.equal(numbersOf('artillery')[2].bar, Math.round((90 / 95) * 1000) / 1000, 'the Scorpion\'s 90 m against the Heron\'s 95 m (#297)');
  assert.equal(numbersOf('salvage'), null, 'the Mule has no page');
  const mantis = Object.fromEntries(numbersOf('airdefence').map((r) => [r.id, r.value]));
  assert.deepEqual([mantis.damage, mantis.range], ['none on the ground', '60 m, in the air'], 'the Mantis (#246) shows no ground damage and its air circle');
  const num = (k, id) => numbersOf(k).find((r) => r.id === id), part = (v) => Math.round(v * 1000) / 1000;
  assert.deepEqual([num('bomber', 'damage').value, num('bomber', 'range').value], ['250 a drone', '80\u2013150 m'], 'the Condor (#375): one blast a drone, and its reach');
  assert.equal(num('bomber', 'range').bar, 1, 'further than any gun (#446), as the Kestrel');
  const cycle = RULES.bomber.loadTime + RULES.bomber.openTime + RULES.bomber.reachMax / RULES.bomber.flySpeed; // 43 s
  assert.equal(num('bomber', 'damage').bar, part(250 / cycle / (RULES.superheavy.damage / RULES.superheavy.reload)), 'per second as every bar: a drone over the least time between two');
  assert.deepEqual([num('uav', 'damage').value, num('uav', 'range').value], ['40 a drone', '120 m'], 'the Kestrel (#263)');
  assert.deepEqual([num('uav', 'damage').bar, num('uav', 'range').bar], [part(40 / ((RULES.uav.loadTime + RULES.uav.strikeRange / RULES.uav.strikeSpeed) / 4) / (RULES.superheavy.damage / RULES.superheavy.reload)), 1], 'a full rack loaded and flown, over its four drones (#396); further than any gun');
  assert.deepEqual(numbersOf('radar').map((r) => r.value), ['70', 'none', '120 m, by radar', '25 km/h', '40 m'], 'the Owl (#390, J04q)');
  assert.deepEqual([num('radar', 'damage').bar, num('radar', 'range').bar], [0, 1], 'no damage at all; a full bar for its radar');
  assert.equal(buildingLine({ kind: 'radar' }), 'Wheeled extension \u00b7 180K \u00b7 7 s');
  for (const k of levelled) for (const id of ['damage', 'range']) assert.doesNotMatch(num(k, id).value, /^0 /, `${k}: ${id} is not nothing`);
  assert.deepEqual(numbersOf('howitzer').map((r) => r.value)[2], '30\u201395 m', 'the Heron (#179): its range from the rules');
  assert.equal(buildingLine({ kind: 'heavy' }), 'Tracked extension \u00b7 220K \u00b7 9 s');
  assert.equal(buildingLine({ kind: 'artillery' }), 'Wheeled extension \u00b7 450K \u00b7 12 s');
  assert.equal(buildingLine({ kind: 'breaker' }), 'Tracked extension \u00b7 300K \u00b7 13 s', 'the Rhino (#180), buyable at once since #295');
  assert.equal(buildingLine({ kind: 'howitzer' }), 'Tracked extension \u00b7 200K \u00b7 8 s', 'the Heron (#179)');
  assert.equal(buildingLine({ kind: 'mantis', level: 'heavy', buyAt: 'extTracked', cost: 250000 }), 'Tracked extension \u00b7 250K', 'a made-up unit: its building, no level');
});

test('the Vulture (#437, J04t): rows of words without bars, its own building line and no plate for who has it', () => {
  const s = st({ units: [...STARTERS, 'airstrike'], loadout: row('airstrike') }), v = V(s, 'airstrike');
  assert.deepEqual(v.numbers.map((r) => [r.name, r.value, r.bar]), [['Bombs', '8', null], ['Damage', '160 a bomb, 12 m round', null], ['Strip', '80 x 24 m, where you see', null], ['Arrives', 'after 10 s', null], ['Health', '3 hits of a Mantis', null]]);
  assert.deepEqual([v.name, v.level, v.role, v.building, v.button, v.placed], ['Vulture', 'Heavy', 'Bomber', 'No building, no money: fill its meter', null, true]);
  assert.equal(v.plus, 'Eight heavy bombs in a row, on the place and in the direction you draw.');
  assert.deepEqual(V(s, 'airstrike', 'field').field.map((f) => f.id), ['how', 'good', 'watch']);
  withRule('airstrike.bombs', 6, () => assert.equal(V(s, 'airstrike').numbers[2].value, '64 x 24 m, where you see'));
  const locked = { ...st(), catalog: { ...CATALOG, ranks: [...CATALOG.ranks, { id: 12, units: ['airstrike'] }] } };
  assert.deepEqual([V(locked, 'airstrike').button.mode, V(locked, 'airstrike').button.rank], ['locked', 12]);
});

test('a changed number in RULES shows on the page without another change', () => {
  const s = st();
  withRule('heavy.range', 57, () => {
    const v = V(s, 'heavy');
    assert.equal(v.numbers.find((r) => r.id === 'range').value, '57 m');
    assert.match(V(s, 'heavy', 'field').field.find((f) => f.id === 'how').text, /^Put it on the front and let them come\. 57 m and 200 health/);
  });
  withRule('vision.buggy', 90, () => {
    assert.match(V(s, 'buggy', 'field').field[0].text, /It sees 90 m but shoots only 25 m/);
    assert.equal(V(s, 'buggy').numbers.find((r) => r.id === 'sight').value, '90 m');
  });
  withRule('bomber.bombDamage', 200, () => assert.equal(V(s, 'bomber').numbers[1].value, '200 a drone'));
  withRule('bomber.reachMax', 100, () => assert.equal(V(s, 'bomber').numbers[2].value, '80\u2013100 m'));
  withRule('breaker.hp', 800, () => assert.equal(V(s, 'mortar').numbers[0].bar, Math.round((70 / 800) * 1000) / 1000, 'the best unit moved: every bar follows'));
  withRule('cost.heavy', 300000, () => assert.equal(V(s, 'heavy').building, 'Tracked extension \u00b7 300K \u00b7 9 s'));
  withRule('artillery.minRange', 45, () => assert.match(V(s, 'artillery', 'field').field[2].text, /closer than 45 m/));
  assert.equal(V(s, 'heavy').numbers[2].value, '55 m', 'and back');
});

test('the plate in every state: PUT IN LOADOUT, where it unlocks, or none (J04e to J04i)', () => {
  const b = (state, kind) => V(state, kind).button, mine = { units: [...STARTERS, 'heavy'] };
  assert.deepEqual(b(st(mine), 'heavy'), { mode: 'put', label: 'Put in loadout', tone: 'yellow', off: false });
  assert.equal(b(st(mine, { conn: 'offline' }), 'heavy').off, true, 'without a connection the plate is grey');
  assert.equal(b(st(), 'mortar'), null, 'in the loadout: out of it goes there (#427)');
  assert.equal(V(st(), 'mortar').placed, true, 'In loadout beside the name');
  assert.deepEqual(b(st(), 'heavy'), { mode: 'locked', label: 'Unlocks at Sergeant', tone: 'steel', lock: true, rank: 4 }, 'not for sale, however many parts');
  assert.deepEqual(b(st(), 'artillery'), { mode: 'locked', label: 'Unlocks at Commander', tone: 'steel', lock: true, rank: 7 });
  const fox = b({ ...st(), catalog: catalogOf() }, 'raider');
  assert.deepEqual([fox.mode, fox.label], ['locked', `Unlocks at 2${NB}850 RP`], 'the Fox (#429) opens between two ranks: the points, not the next rank');
  for (const kind of levelled) for (const parts of [0, 1200, 1e6]) assert.ok(['put', 'locked', undefined].includes(b(st({ parts }), kind)?.mode), `${kind}: nothing to buy`);
});

test('the page of a unit: its tab, its texts; an unknown unit does not throw', () => {
  const table = unitTable();
  const s = st();
  const heron = view(s, { kind: 'howitzer', tab: 'field' }, table);
  assert.equal(heron.draft, null, 'the Heron is a kind (#179)');
  assert.match(heron.field[0].text, /up to 95 m/);
  assert.deepEqual(T(st(), 'heavy', { tab: 'field' }).local, { kind: 'heavy', tab: 'field' });
  assert.equal(T(st(), 'heavy', { tab: 'numbers' }), null);
  assert.equal(view(st(), { kind: 'nothing' }).empty, true, 'an unknown unit does not throw');
});

test('what the plate does: one tap puts it in; a locked one is a plate, not a button', () => {
  const mine = { units: [...STARTERS, 'heavy'] };
  assert.deepEqual(T(st(mine), 'heavy', { button: 'main' }), { put: 'heavy' });
  assert.deepEqual(T(st(mine, { conn: 'offline' }), 'heavy', { button: 'main' }), { say: 'offline' });
  assert.deepEqual(T(st(mine, { conn: 'maintenance' }), 'heavy', { button: 'main' }), { say: 'maintenance' });
  for (const kind of ['heavy', 'artillery', 'mortar']) assert.equal(T(st(), kind, { button: 'main' }), null, kind);
});

test('the clang and the dull click are made on the interface bus, and nothing plays before the first tap', () => {
  const made = [];
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = (kind) => { const n = { kind, gain: param(), frequency: param(), connect: (to) => to, start() {}, stop() {} }; made.push(n); return n; };
  const bus = node('bus');
  const ctx = { currentTime: 1, sampleRate: 48000, createOscillator: () => node('osc'), createGain: () => node('gain'), createBiquadFilter: () => node('filter'), createBufferSource: () => node('source'), createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }) };
  const sounds = createUnitSounds({ graph: () => ({ ctx, bus: (name) => { assert.equal(name, 'interface'); return bus; } }) });
  sounds.clang();
  assert.equal(made.filter((n) => n.kind === 'osc').length, 4);
  sounds.dull();
  assert.equal(made.filter((n) => n.kind === 'osc').length, 5);
  createUnitSounds({ graph: () => null }).clang(); // before the first tap
  createUnitSounds(null).dull(); // no engine (made-up states)
  createUnitSounds({ graph: () => { throw new Error('gone'); } }).clang(); // never throws
});
