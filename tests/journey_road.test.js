// The rank road's page (#453), without DOM: where everything stands, the player's own place, the bar, the dialog's pages, the piece of the
// road in the rewards. The rules of the road itself: rank_road.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, goalsOf, pagesOf, pageView, pageAt, near, followerOf, forSale, leftFor, piece, alsoOf, underOf, giftWords, roadOf, homeAt } from '../src/journey/screens/road/model.js';
import { catalogOf } from '../src/journey/data/progress.js';
import { catalogFor } from '../server/journey/views.js';
import { tileOf, catalogOf as shopOf, unitTable, rowOf } from '../src/journey/screens/loadout/model.js';
import { roadPiece, rankView } from '../src/journey/screens/result/model.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';

const C = catalogOf();
const at = (rp, over = {}) => plan(C, { rp, rank: 1, units: [], ...over });
const item = (p, key) => p.items.find((i) => i.key === key);
const plain = (s) => s.replace(/\u00a0/g, ' ');

test('the places are the design\'s: J05h at 2 215 points', () => {
  const p = at(2215);
  const mantis = item(p, 'commander'), next = item(p, 'parts-2250');
  assert.deepEqual([p.items[0].x, p.items[0].w, mantis.w, next.w, next.h], [24, 512, 292, 80, 76]);
  assert.equal(p.me.x, mantis.x + mantis.w + 22 + 42);
  assert.equal(next.x, mantis.x + mantis.w + 22 + 100, 'room for the marker before the next stop');
  assert.equal(leftFor(p, 844), p.me.x - homeAt(844));
  assert.deepEqual([mantis.state, next.state, item(p, 'tank').state], ['done', 'next', 'far']);
  assert.equal(p.items.filter((i) => i.state === 'next').length, 1);
});

test('nothing lies on anything else, and all of the catalog is on it, for every kind of player', () => {
  for (const rp of [0, 1, 19, 20, 39, 40, 2215, 4499, 16999, 17000, 17299, 17300, 17420, 50000, 50001]) {
    const loopAt = rp > 17300 ? 17000 + 300 * Math.floor((rp - 17000) / 300) : 0, p = at(rp, { loopAt });
    for (let i = 1; i < p.items.length; i++) assert.ok(p.items[i].x >= p.items[i - 1].x + p.items[i - 1].w + 22, `${rp}: ${p.items[i].key}`);
    for (const s of C.stops) assert.ok(item(p, s.id), s.id);
    for (const i of p.items) assert.ok(p.me.x < i.x - 40 || p.me.x > i.x + i.w + 40, `${rp}: the marker stands free of ${i.key}`);
    for (const i of p.items) assert.equal(i.points <= rp, i.x < p.me.x, `${rp}: ${i.key} on its side of the player`);
    assert.ok(p.me.x < p.end);
  }
});

test('a new player with 0, exactly on a stop, one short of a rank', () => {
  assert.deepEqual([at(0).next.key, item(at(0), 'rookie').state], ['parts-20', 'done']);
  assert.equal(leftFor(at(0), 844), 0, 'a new player sees the start whole');
  assert.equal(leftFor(at(0), 667), at(0).me.x - homeAt(667));
  assert.equal(Math.round(homeAt(844)), 304);
  assert.equal(Math.round(homeAt(667)), 285);
  assert.deepEqual([item(at(2000), 'commander').state, at(2000).next.key], ['done', 'parts-2250'], 'on the stop: it is his');
  const [stop, unit] = goalsOf(at(1999), C, { units: [] });
  assert.deepEqual([stop.name, stop.toGo, stop.head, unit.head, unit.name], ['Mantis', 1, 'Next stop', 'The unit after it', 'Fox']);
  assert.ok(stop.share < 1 && stop.share > 0.98);
});

test('General: the road goes on without end, and only the last stop passed stays (J05k)', () => {
  const p = at(17420, { loopAt: 17300 }), loops = p.items.filter((i) => i.loop);
  assert.deepEqual(loops.map((i) => [i.points, i.state]), [[17300, 'done'], [17600, 'next'], [17900, 'far'], [18200, 'far'], [18500, 'far']]);
  const far = at(50000, { loopAt: 50000 });
  assert.equal(far.items.length, p.items.length, 'as long at 50 000');
  assert.deepEqual([far.next.points, goalsOf(far, C, {})[0].toGo], [50300, 300]);
  assert.match(plain(goalsOf(far, C, {})[1].name), /^\+200 parts every 300 RP$/);
  assert.equal(at(17000).items.filter((i) => i.loop && i.state === 'done').length, 0);
  // another step in /admin counts on from the last one that was paid, as the server does
  assert.equal(plan({ ...C, loop: { ...C.loop, step: 500 } }, { rp: 17420, loopAt: 17300 }).next.points, 17800);
  assert.equal(plan({ ...C, loop: { ...C.loop, parts: 0 } }, { rp: 17420, loopAt: 0 }).next, null, 'no stops without end: nothing to go for, and no crash');
});

test('what /admin moves: a unit on a small stop, two stops at the same points, a stop that gives nothing, one that was paid and moved up', () => {
  const stops = C.stops.map((s) => (s.id === 'tank' ? { ...s, points: 2250 } : s.id === 'commander' ? { ...s, units: undefined } : s.id === 'fist' ? { ...s, stickers: undefined } : s.id === 'dune' ? { ...s, camos: undefined, units: ['airdefence'] } : s.id === 'wolf' ? { ...s, points: 3000 } : s));
  const p = plan({ ...C, stops }, { rp: 2215, units: [], paidAhead: ['wolf'] });
  assert.equal(item(p, 'fist'), undefined);
  assert.deepEqual([item(p, 'dune').w, underOf(item(p, 'dune')), item(p, 'dune').gives[0].price], [112, 'Mantis', 600]);
  assert.equal(p.items.filter((i) => i.points === 2250).length, 2);
  assert.equal(item(p, 'wolf').state, 'done', 'he was paid it: his');
  assert.equal(p.next.points, 2250);
});

test('without a catalog (a cold start offline) the game\'s own road shows', () => {
  assert.equal(plan(null, { rp: 100 }).items.length, at(100).items.length);
  assert.equal(roadOf({ stops: [] }).stops.length, C.stops.length);
});

test('the words of a stop', () => {
  const p = at(0);
  assert.equal(alsoOf(item(p, 'rookie')), 'Woodland camo and 6 insignia');
  assert.equal(alsoOf(item(p, 'commander')), 'Splinter camo');
  assert.deepEqual([underOf(item(p, 'commander')), underOf(item(p, 'wolf')), underOf(item(p, 'parts-20'))], ['Rank 7', 'Wolf', 'Parts']);
  assert.equal(giftWords(item(p, 'wolf').gives[0]), 'Wolf insignia');
});

test('a tap on a stop: locked, open, yours; every unit has a page, Rookie\'s three each (J05l, J05p, J05q)', () => {
  const player = { rp: 2215, units: ['buggy', 'light', 'mortar'] }, p = at(2215, player), pages = pagesOf(p);
  assert.deepEqual(pages.filter((q) => q.gift.what === 'unit').map((q) => q.gift.kind).sort(), [...UNIT_KINDS].sort());
  assert.deepEqual(pages.slice(0, 3).map((q) => q.gift.kind), ['buggy', 'light', 'mortar']);
  const see = (key, kind) => pageView(pages[pageAt(pages, key, kind)], p, player);
  const heron = see('lieutenant');
  assert.deepEqual([heron.kicker, heron.name, heron.toGo, heron.opensAt, heron.price, heron.button, heron.camo.name], ['Lieutenant \u00b7 rank 8', 'Heron', 1285, 3500, 600, null, 'Arctic']);
  assert.ok(heron.text.length > 40);
  const viper = see('marine');
  assert.deepEqual([viper.toGo, viper.price, viper.button.label, viper.button.params.kind], [undefined, 600, 'See the Viper', 'atgm']);
  assert.deepEqual([see('rookie', 'light').name, see('rookie', 'light').yours, see('rookie', 'light').button.route], ['Jackal', true, 'loadout']);
  assert.deepEqual([see('shadow').button.params.what, see('shadow').yours, see('wolf').button.params.what], ['camo', true, 'sticker']);
  assert.deepEqual([see('parts-1650').button, see('parts-1650').yours], [null, true]);
  const major = see('major');
  assert.deepEqual([major.name, major.type, major.parts], ['Tiger', 'Camo', 1000]);
  for (const q of pages) for (const v of Object.values(pageView(q, p, player))) assert.ok(!/undefined|NaN/.test(String(v)), q.item.key);
});

test('only what is near the screen is in the document', () => {
  for (const [rp, w] of [[0, 844], [2215, 667], [17420, 932]]) {
    const p = at(rp);
    for (let left = 0; left < p.end - w; left += 97) {
      const n = near(p.items, left, w);
      assert.ok(n.length <= 30, `${n.length} at ${left}`);
      for (const i of p.items) if (i.x < left + w && i.x + i.w > left) assert.ok(n.includes(i), 'what is in sight is there');
    }
  }
});

test('the piece of the road of a battle: what was passed, three at most, and the next one (J10a, J10e)', () => {
  const one = piece(C, 2215, 2297, {});
  assert.deepEqual([one.passed.map((i) => i.key), one.next.key, one.start, one.more], [['parts-2250'], 'tank', 2000, 0]);
  const many = piece(C, 0, 1000, {});
  assert.equal(many.passed.length, 3);
  assert.ok(many.more > 3 && many.passed.every((i) => !i.big), 'a rank has its own screen (J10c)');
  assert.deepEqual(piece(C, 2215, 2215, {}).passed, []);
  assert.deepEqual(piece(C, 17290, 17420, { loopAt: 17300 }).passed.map((i) => i.points), [17300]);
});

test('units the player may buy before their stop (who was here before the road): the road agrees with the loadout for every unit', () => {
  const early = { heavy: 0, howitzer: 0, airdefence: 0, atgm: 0, uav: 0, bomber: 0, radar: 0, artillery: 2000, breaker: 2000 }, mine = catalogFor(C, { early }), shop = shopOf(mine), at0 = (tile) => tile.points ?? C.ranks.find((r) => r.id === tile.rank).points;
  for (const [rp, rank] of [[0, 1], [162, 3], [900, 6], [2215, 7], [2849, 7], [2850, 7], [12000, 13]]) for (const bought of [[], ['howitzer', 'heavy']]) {
    const units = [...bought, ...mine.ranks.filter((r) => r.id <= rank).flatMap((r) => r.units)]; // the server gives what a rank gives
    const player = { rp, rank, parts: 900, units, loadout: [] }, p = plan(mine, player), pages = pagesOf(p);
    for (const { item: i, gift } of pages.filter((q) => q.gift.what === 'unit')) {
      const tile = tileOf(unitTable().find((u) => u.kind === gift.kind), player, shop, rowOf(player)), v = pageView({ item: i, gift }, p);
      assert.equal(forSale(gift), tile.status === 'buy', `${rp} ${gift.kind}: BUY on the road is buy in the loadout`);
      assert.equal(v.camoAt, v.camo && gift.open && i.points > rp ? i.points : 0, `${rp} ${gift.kind}: when its camo comes`);
      if (tile.status === 'buy') assert.deepEqual([v.toGo, v.price, v.button.route, v.yours], [undefined, tile.price, 'unit', false], `${rp} ${gift.kind}`);
      else if (tile.status === 'locked') assert.deepEqual([v.toGo, v.opensAt, v.button], [at0(tile) - rp, at0(tile), null], `${rp} ${gift.kind}`);
      else if (units.includes(gift.kind)) assert.deepEqual([v.yours, v.button.route], [true, 'loadout'], `${rp} ${gift.kind}`);
    }
    for (const g of goalsOf(p, mine)) if (g.art?.what === 'unit') assert.ok(!g.art.open && !g.art.have && g.toGo > 0, `${rp}: ${g.name} is still locked`);
  }
  const p = plan(mine, { rp: 162, rank: 3, units: ['buggy', 'light', 'mortar', 'lynx', 'laser'] });
  assert.deepEqual(goalsOf(p, mine).map((g) => [g.head, g.name, g.toGo]), [['Next stop', 'Shell insignia', 38], ['Next unit', 'Rhino', 438]]);
  const near8 = plan(mine, { rp: 3400, rank: 7, units: [] });
  assert.equal(goalsOf(near8, mine)[0].name, 'Arctic camo', 'the Heron is for sale already: the stop is about its camo');
});

test('the rewards of who may buy a unit already: it is not new with its rank, and not what the road still brings', () => {
  const mine = catalogFor(C, { early: { howitzer: 0, atgm: 0 } });
  const r = (before, after, ranks) => ({ outcome: 'win', rewards: { before, after, ranks, units: [], camos: ['fleck', 'arctic'], stickers: [], stops: [], parts: 1 } });
  assert.deepEqual(rankView(r({ rp: 860, rank: 5 }, { rp: 910, rank: 6 }, [6]), 6, mine).gifts.map((g) => g.name), ['Fleck']);
  assert.deepEqual(rankView(r({ rp: 860, rank: 5 }, { rp: 910, rank: 6 }, [6]), 6, C).gifts.map((g) => g.name), ['Viper', 'Fleck']);
  assert.equal(roadPiece(r({ rp: 3340, rank: 7 }, { rp: 3400, rank: 7 }, []), mine, { units: [] }).tiles.at(-1).head, 'Arctic');
  assert.equal(roadPiece(r({ rp: 3340, rank: 7 }, { rp: 3400, rank: 7 }, []), C, { units: [] }).tiles.at(-1).head, 'Heron');
});

test('the stops stand in the document in the order of the road, whatever order they come in, with the player\'s own mark between them', () => {
  for (const rp of [0, 2215, 17420]) {
    const p = at(rp), shown = new Set(), line = ['you'];
    const order = p.items.map((i, n) => [i, (n * 37) % 101]).sort((a, b) => a[1] - b[1]).map(([i]) => i); // here and there
    for (const i of order) { const to = followerOf(p, i, shown); line.splice(to === null ? line.length : line.indexOf(to), 0, i.key); shown.add(i.key); }
    const want = p.items.map((i) => i.key);
    want.splice(p.items.filter((i) => i.x < p.me.x).length, 0, 'you');
    assert.deepEqual(line, want, `${rp}`);
  }
});
