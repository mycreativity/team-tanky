// The shared data of the player journey (#268): stickers, camos, ranks, prices; and the parser of its messages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STICKERS, CAMOS, stickerOf, lookProgress, lookMet } from '../src/journey/data/looks.js';
import { PROGRESS, catalogOf, rankOf, earned } from '../src/journey/data/progress.js';
import { parseJourneyMessage, checkName, nameFromProfile, loadoutError } from '../src/net/journey_protocol.js';
import { cleanName, randomProfile } from '../src/net/profile.js';
import { isKind } from '../src/sim/kinds.js';

const start = (list) => list.filter((l) => l.get.start).map((l) => l.id);

test('116 insignia (#330, #472) and 70 camos (#331, #472), each with its own id, name and picture and exactly one rule', () => {
  const whole = (n) => Number.isInteger(n) && n > 0;
  const rules = { start: (g) => g.start === true, road: (g) => g.road === true, price: (g) => whole(g.price) && whole(g.from) && g.from <= 15, wonWith: (g) => whole(g.wonWith) && isKind(g.kind) };
  for (const [list, n, kind] of [[STICKERS, 116, 'sticker'], [CAMOS, 70, 'camo']]) {
    assert.equal(list.length, n);
    for (const key of ['id', 'name']) assert.equal(new Set(list.map((l) => l[key])).size, n, key);
    assert.deepEqual(list.map((l) => l.file).sort(), Array.from({ length: n }, (_, i) => `${kind}-${i + 1}.webp`).sort());
    for (const l of list) {
      const [what, ...more] = Object.keys(l.get);
      assert.deepEqual(more, { price: ['from'], wonWith: ['kind'] }[what] ?? [], l.id);
      assert.ok(rules[what] ? rules[what](l.get) : ['rank', 'battles', 'won', 'destroyed', 'hqs'].includes(what) && whole(l.get[what]), l.id);
    }
  }
});

test('the looks of #472: ten camos for the road and fifteen for sale, one insignia for every unit; none opens by the rules of before', () => {
  const added = [...CAMOS.filter((c) => c.get.road || c.get.price), ...STICKERS.filter((s) => s.get.wonWith || s.get.hqs)];
  assert.deepEqual([CAMOS.filter((c) => c.get.road).length, CAMOS.filter((c) => c.get.price).length], [10, 15]);
  assert.equal(CAMOS.reduce((n, c) => n + (c.get.price ?? 0), 0), 21100);
  const kinds = STICKERS.filter((s) => s.get.wonWith).map((s) => s.get.kind);
  assert.equal(new Set(kinds).size, 14, 'every unit once');
  for (const l of added) assert.equal(lookMet(l, { rank: 15, stats: { battles: 1e6, won: 1e6, destroyed: 1e6 } }), false, l.id);
});

test('what the design fixes: six stickers and one camo at the start, Desert 2, Wolf and Swamp 4, Eagle 8', () => {
  assert.deepEqual(start(STICKERS), ['anchor', 'mountain', 'bolt', 'star', 'crosshair', 'shield']);
  assert.deepEqual(start(CAMOS), [CAMOS[0].id]);
  const at = (list, id) => list.find((l) => l.id === id).get;
  assert.deepEqual([at(CAMOS, 'desert'), at(CAMOS, 'swamp'), at(STICKERS, 'wolf'), at(STICKERS, 'eagle')], [{ rank: 2 }, { rank: 4 }, { rank: 4 }, { rank: 8 }]);
});

test('the lists are in the order of earning, and something opens regularly', () => {
  // A player who wins half, earns 15 points and destroys 17 units a battle (#270 measured).
  const at = ({ get }) => (get.start ? 0 : get.rank ? PROGRESS.ranks[get.rank - 1].points / 15 : get.won ? get.won * 2 : get.battles ?? get.destroyed / 17);
  const lists = [STICKERS, CAMOS].map((list) => list.filter((l) => !l.get.road && !l.get.price && !l.get.wonWith && !l.get.hqs)); // the other rules of #472 stand after them
  for (const list of lists) for (let i = 1; i < list.length; i++) assert.ok(at(list[i]) >= at(list[i - 1]), list[i].id);
  const all = lists.flat().map(at).sort((a, b) => a - b);
  for (let i = 1; i < all.length; i++) if (all[i] < 100) assert.ok(all[i] - all[i - 1] <= 25, `nothing opens between battle ${all[i - 1]} and ${all[i]}`);
  assert.ok(all.at(-1) > 1000);
});

test('the progress of a look: "6 of 10"', () => {
  assert.deepEqual(lookProgress(stickerOf('paw'), { rank: 1, stats: { won: 6 } }), { what: 'won', have: 6, need: 10 });
  assert.equal(lookMet(stickerOf('paw'), { rank: 1, stats: { won: 10 } }), true);
  assert.equal(lookMet(stickerOf('wolf'), { rank: 3, stats: {} }), false);
  assert.equal(stickerOf('nope'), null);
});

test('the catalog names only kinds the game has, never the Mule; the start units exist', () => {
  const c = catalogOf();
  const kinds = [...c.ranks.flatMap((r) => r.units), ...Object.keys(c.prices)];
  for (const k of kinds) assert.ok(isKind(k) && k !== 'salvage', k);
  assert.equal(new Set(kinds).size, kinds.length, 'given or sold, not both');
  assert.deepEqual(c.ranks[0].units, ['buggy', 'mortar', 'lynx', 'light', 'laser']);
  assert.ok(c.ranks[4].units.includes('artillery'));
  assert.equal(c.prices.heavy, 1000);
  assert.deepEqual([c.ranks[0].stickers.length, c.ranks[0].camos.length], [6, 1]);
  assert.deepEqual([c.ranks[3].stickers, c.ranks[3].camos], [['wolf'], ['swamp']]);
});

test('ranks: the points of the ladder, ten at most', () => {
  const { ranks } = catalogOf();
  assert.deepEqual([0, 99, 100, 349, 350, 899, 900, 1999, 2000, 16999, 17000, 1e9].map((rp) => rankOf(rp, ranks)), [1, 1, 2, 2, 3, 3, 4, 4, 5, 9, 10, 10]);
  const e = earned({ rp: 900, stats: { battles: 5, won: 0, destroyed: 0 } }, ranks);
  assert.equal(e.rank, 4);
  assert.ok(e.stickers.includes('wolf') && e.stickers.includes('flame') && !e.stickers.includes('paw'));
  assert.deepEqual(e.camos, ['woodland', 'desert', 'snow', 'swamp']);
});

test('names: 2 to 16 letters, digits or _; every one of them is valid in the old game, and old names can come along', () => {
  for (const ok of ['Al', 'Marten', 'Kestrel_77', 'x'.repeat(16)]) { assert.deepEqual(checkName(ok), { name: ok }); assert.equal(cleanName(ok), ok); }
  assert.deepEqual(checkName('  Marten '), { name: 'Marten' });
  for (const [bad, error] of [['', 'short'], ['M', 'short'], ['x'.repeat(17), 'long'], ['Wren 9', 'chars'], ['a-b', 'chars'], ['\u00e9mile', 'chars'], ['M\u0430rten', 'chars'], [null, 'short'], [42, 'short']]) assert.deepEqual(checkName(bad), { error }, String(bad));
  for (const old of ['Wren 9', 'a-b', 'a - b', '- -x', randomProfile().name]) assert.ok(checkName(nameFromProfile(old)).name, old);
});

test('the parser: a journey hello, asks, and nothing else', () => {
  const p = (m) => parseJourneyMessage(JSON.stringify(m));
  assert.deepEqual(p({ type: 'hello', token: 'tok_abcdefgh12', v: 15, journey: 1 }), { type: 'hello', token: 'tok_abcdefgh12', v: 15, journey: 1 });
  assert.equal(p({ type: 'hello', token: 'tok_abcdefgh12', v: 15 }), null, 'the old hello is not ours');
  assert.equal(p({ type: 'hello', token: '<bad>', v: 15, journey: 1 }), null);
  assert.equal(p({ type: 'buy', kind: 'light' }), null);
  for (const text of ['', '[', 'null', '3', '[]', undefined]) assert.equal(parseJourneyMessage(text), null);
  assert.deepEqual(p({ type: 'ask', id: 7, do: 'name.check', name: 'Marten' }), { type: 'ask', id: 7, do: 'name.check', args: { name: 'Marten' } });
  assert.deepEqual(p({ type: 'ask', id: 1, do: 'player.get' }).args, {});
  for (const id of [0, -1, 1.5, '1', undefined]) assert.equal(p({ type: 'ask', id, do: 'player.get' }), null, 'no id: nothing to answer');
  for (const what of ['nope', '__proto__', 'constructor', 4, undefined]) assert.equal(p({ type: 'ask', id: 1, do: what }).error, 'unknown-ask');
});

test('the parser refuses what an ask does not have: 7 places, points or parts sent along, wrong types', () => {
  const bad = (m) => assert.equal(parseJourneyMessage(JSON.stringify({ type: 'ask', id: 1, ...m })).error, 'bad', JSON.stringify(m));
  bad({ do: 'loadout.set' });
  bad({ do: 'loadout.set', loadout: ['light', null, null, null, null, null, 'lynx'] });
  bad({ do: 'loadout.set', loadout: ['light'] });
  bad({ do: 'loadout.set', loadout: ['light', null, null, null, null, 3] });
  bad({ do: 'loadout.set', loadout: ['light', null, null, null, null, null], parts: 5000 });
  bad({ do: 'player.create', name: 'Marten', rp: 17000 });
  bad({ do: 'player.get', units: ['heavy'] });
  bad({ do: 'look.set', sticker: ['dragon'] });
  bad({ do: 'setup.done', what: 'all' });
  bad({ do: 'news.seen' });
});

test('a loadout: 1 to 6 owned kinds, no doubles, no Mule', () => {
  const owned = ['light', 'lynx'];
  const row = (...k) => [...k, ...Array(6 - k.length).fill(null)];
  assert.equal(loadoutError(row('light'), owned), null);
  assert.equal(loadoutError([null, 'lynx', null, null, null, 'light'], owned), null);
  assert.equal(loadoutError(row(), owned), 'empty');
  assert.equal(loadoutError(row('light', 'light'), owned), 'double');
  assert.equal(loadoutError(row('heavy'), owned), 'not-owned');
  assert.equal(loadoutError(row('light', 'salvage'), [...owned, 'salvage']), 'unknown');
  assert.equal(loadoutError(row('toString'), owned), 'unknown');
});

test('search.start (#302): an optional difficulty; an unknown one is not an error (the manager drops it)', () => {
  const p = (m) => parseJourneyMessage(JSON.stringify({ type: 'ask', id: 1, do: 'search.start', ...m }));
  assert.deepEqual(p({ vs: 'computer', difficulty: 'hard' }).args, { vs: 'computer', difficulty: 'hard' });
  assert.deepEqual(p({ vs: 'computer' }).args, { vs: 'computer' });
  assert.equal(p({ vs: 'computer', difficulty: 'brutal' }).error, undefined);
  assert.equal(p({ difficulty: 'hard' }).error, 'bad', 'vs is still needed');
});

test('camo shapes (#313): each named shape is one the shader draws; none, or an unknown id, is the mask', async () => {
  const { CAMO_SHAPES, camoShape } = await import('../src/journey/data/looks.js');
  for (const c of CAMOS) if (c.shape) assert.ok(CAMO_SHAPES.indexOf(c.shape) > 0, c.id);
  assert.deepEqual(CAMO_SHAPES.slice(1).map((s) => CAMOS.some((c) => c.shape === s)), CAMO_SHAPES.slice(1).map(() => true), 'every shape is used');
  assert.equal(camoShape('woodland'), 0);
  assert.equal(camoShape('tiger'), CAMO_SHAPES.indexOf('tiger'));
  assert.equal(camoShape('no such camo'), 0);
});

test('the 20 camos of #331: each has a shape of its own and is at least CLASH from every other camo', async () => {
  const { CLASH, camoDistance, fileNumber } = await import('../src/journey/data/looks.js');
  const added = CAMOS.filter((c) => fileNumber(c) > 25 && fileNumber(c) <= 45); // those of #472: journey_looks.test.js
  assert.equal(added.length, 20);
  for (const a of added) {
    assert.ok(a.shape, a.id);
    for (const b of CAMOS) if (b !== a) assert.ok(camoDistance(a.id, b.id) >= CLASH, `${a.id} and ${b.id} too alike`);
  }
});
