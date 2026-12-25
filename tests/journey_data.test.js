// The shared data of the player journey (#268): stickers, camos, ranks, prices; and the parser of its messages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STICKERS, CAMOS, stickerOf, lookProgress, lookMet, deedOf } from '../src/journey/data/looks.js';
import { catalogOf, lookAt, rankOf, earned } from '../src/journey/data/progress.js';
import { stopOfLook } from '../src/journey/data/road.js';
import { parseJourneyMessage, checkName, nameFromProfile, loadoutError } from '../src/net/journey_protocol.js';
import { cleanName, randomProfile } from '../src/net/profile.js';
import { UNIT_KINDS, isKind, isShown } from '../src/sim/kinds.js';

const start = (list) => list.filter((l) => l.get.start).map((l) => l.id);

test('119 insignia (#330, #472, #486, #431, #433) and 70 camos (#331, #472), each with its own id, name and picture and one rule, or the road and a deed', () => {
  const whole = (n) => Number.isInteger(n) && n > 0;
  const rules = { start: (g) => g.start === true, road: (g) => g.road === true, price: (g) => whole(g.price) && whole(g.from) && g.from <= 15, wonWith: (g) => whole(g.wonWith) && isKind(g.kind) };
  for (const [list, n, kind] of [[STICKERS, 119, 'sticker'], [CAMOS, 70, 'camo']]) {
    assert.equal(list.length, n);
    for (const key of ['id', 'name']) assert.equal(new Set(list.map((l) => l[key])).size, n, key);
    assert.deepEqual(list.map((l) => l.file).sort(), Array.from({ length: n }, (_, i) => `${kind}-${i + 1}.webp`).sort());
    for (const l of list) {
      const [what, ...more] = Object.keys(l.get), deed = deedOf(l);
      if (deed) { const [[k, n], ...no] = Object.entries(deed); assert.ok(what === 'road' && ['battles', 'won', 'destroyed'].includes(k) && whole(n) && !no.length, l.id); continue; }
      assert.deepEqual(more, { price: ['from'], wonWith: ['kind'] }[what] ?? [], l.id);
      assert.ok(rules[what] ? rules[what](l.get) : ['battles', 'won', 'destroyed', 'hqs'].includes(what) && whole(l.get[what]), l.id);
    }
  }
});

test('what the design fixes: six stickers and one camo at the start; Desert at Gunner, Swamp, Wolf and Eagle on stops of their own (#452)', () => {
  assert.deepEqual(start(STICKERS), ['anchor', 'mountain', 'bolt', 'star', 'crosshair', 'shield']);
  assert.deepEqual(start(CAMOS), [CAMOS[0].id]);
  for (const [list, all] of [['stickers', STICKERS], ['camos', CAMOS]]) for (const l of all) assert.equal(!!l.get.road, !l.get.start && !!stopOfLook(list, l.id), `${l.id}: of the road, and on it`);
  assert.deepEqual([['camos', 'desert'], ['camos', 'swamp'], ['stickers', 'wolf'], ['stickers', 'eagle']].map(([list, id]) => stopOfLook(list, id).points), [40, 260, 820, 7600]);
});

test('the deeds are in the order of earning (the road has its own), and something opens regularly', () => {
  // A player who wins half and destroys 17 units a battle; the points of the road at the pace of #453.
  const at = (l) => lookAt(l, catalogOf());
  for (const list of [STICKERS, CAMOS]) { const of = list.filter((l) => l.id !== 'dryriver' && !l.get.road && (l.get.start || l.get.battles || l.get.won || l.get.destroyed)); for (let i = 1; i < of.length; i++) assert.ok(at(of[i]) >= at(of[i - 1]), of[i].id); }
  const all = [...STICKERS, ...CAMOS].map(at).sort((a, b) => a - b);
  for (let i = 1; i < all.length; i++) if (all[i] < 100) assert.ok(all[i] - all[i - 1] <= 25, `nothing opens between battle ${all[i - 1]} and ${all[i]}`);
  const deeds = [...STICKERS, ...CAMOS].filter((l) => !l.get.road && (l.get.battles || l.get.won || l.get.destroyed)).map(at);
  assert.equal(Math.round(Math.max(...deeds)), 1000, 'the last deed at about 1000 battles (#472)');
});

test('the looks of #472: ten camos on the road and fifteen for sale from Corporal on; an insignia for winning with each unit, HQ down and Dry River', () => {
  const sale = CAMOS.filter((c) => c.get.price), counted = STICKERS.filter((s) => s.get.wonWith);
  assert.deepEqual(['drizzle', 'arrowhead', 'chart', 'fjord', 'reptile', 'frostbite', 'thunder', 'magma', 'ghostfire', 'onyx'].map((id) => stopOfLook('camos', id).points), [1250, 3070, 3950, 4960, 6350, 8750, 10800, 13200, 15300, 16100]);
  assert.deepEqual([sale.length, sale.reduce((n, c) => n + c.get.price, 0), Math.min(...sale.map((c) => c.get.from))], [15, 28750, 3]);
  assert.ok(STICKERS.every((s) => !s.get.price), 'only camos are for sale');
  assert.deepEqual(counted.map((s) => s.get.kind).sort(), [...UNIT_KINDS].sort(), 'every unit once: a new unit is finished with its insignia (skill build-units)');
  const most = { rp: 1e6, stats: { battles: 1e6, won: 1e6, destroyed: 1e6 }, counts: { hqs: 1e6, wonWith: Object.fromEntries(UNIT_KINDS.map((k) => [k, 1e6])) } };
  const all = earned(most, catalogOf());
  assert.deepEqual([all.stickers.length, all.camos.length], [119, 55], 'what is for sale is never given');
  const one = earned({ rp: 0, stats: {}, counts: { hqs: 9, wonWith: { buggy: 5, light: 4 } } }, catalogOf()).stickers;
  assert.ok(one.includes('roadhare') && !one.includes('flanker') && !one.includes('hqdown'));
  assert.deepEqual(lookProgress(stickerOf('roadhare'), { counts: { hqs: 0, wonWith: { buggy: 2 } } }), { what: 'wonWith', have: 2, need: 5 });
  assert.deepEqual(lookProgress(stickerOf('hqdown'), {}), { what: 'hqs', have: 0, need: 10 }, 'a player kept by an older app has no counts');
});

test('the progress of a look: "6 of 10"', () => {
  assert.deepEqual(lookProgress(stickerOf('paw'), { rank: 1, stats: { won: 6 } }), { what: 'won', have: 6, need: 10 });
  assert.equal(lookMet(stickerOf('paw'), { rank: 1, stats: { won: 10 } }), true);
  assert.equal(lookMet(stickerOf('wolf'), { rp: 819, stats: {} }), false);
  assert.equal(stickerOf('nope'), null);
});

test('the catalog names only kinds the game has, never the Mule; the start units exist', () => {
  const c = catalogOf();
  const kinds = [...c.ranks.flatMap((r) => r.units)];
  for (const k of kinds) assert.ok(isShown(k) && k !== 'salvage', k);
  assert.equal(new Set(kinds).size, kinds.length, 'once');
  assert.deepEqual(c.ranks[0].units, ['buggy', 'light', 'mortar']);
  assert.ok(c.ranks[12].units.includes('artillery'), 'the Scorpion at Colonel');
  assert.deepEqual([c.prices, c.opens], [{}, {}], 'no unit is for sale (#487)');
  assert.deepEqual([c.ranks[0].stickers.length, c.ranks[0].camos.length], [6, 1]);
  assert.deepEqual([c.ranks[3].stickers, c.ranks[3].camos], [[], ['city']]);
});

test('ranks: the points of the ladder, fifteen at most', () => {
  const catalog = catalogOf(), { ranks } = catalog;
  assert.deepEqual([0, 39, 40, 99, 100, 349, 350, 599, 600, 900, 1999, 2000, 16999, 17000, 1e9].map((rp) => rankOf(rp, ranks)), [1, 1, 2, 2, 3, 3, 4, 4, 5, 6, 6, 7, 14, 15, 15]);
  const e = earned({ rp: 900, stats: { battles: 5, won: 0, destroyed: 0 } }, catalog);
  assert.equal(e.rank, 6);
  assert.ok(e.stickers.includes('wolf') && e.stickers.includes('flame') && !e.stickers.includes('paw'));
  assert.deepEqual(e.camos, ['woodland', 'desert', 'snow', 'swamp', 'city', 'rust', 'shadow', 'fleck']);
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
  assert.equal(p({ type: 'hello', token: 'tok_abcdefgh12', v: 15, journey: 1, ranks: 15 }).ranks, 15, 'how many ranks the page knows (#452)');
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

test('the 20 camos of #331: each has a shape of its own and is no near twin of another camo', async () => {
  const { camoDistance, fileNumber } = await import('../src/journey/data/looks.js');
  const added = CAMOS.filter((c) => fileNumber(c) > 25 && fileNumber(c) <= 45); // those of #472: journey_looks.test.js
  assert.equal(added.length, 20);
  for (const a of added) {
    assert.ok(a.shape, a.id);
    for (const b of CAMOS) if (b !== a) assert.ok(camoDistance(a.id, b.id) >= 0.09, `${a.id} and ${b.id} too alike`);
  }
});
