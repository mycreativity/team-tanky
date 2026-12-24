// Tour of Duty's page (#453, #487), without DOM: where everything stands, the player's own place and distance, the bar, the dialog's pages, the
// piece of the road in the rewards, the parts that came back. The rules of the road itself: rank_road.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { plan, distanceOf, goalsOf, pagesOf, pageView, pageAt, near, followerOf, leftFor, awayFrom, piece, underOf, aheadAndYours, giftWords, roadOf, homeAt, newsView, refundView, FIGURE } from '../src/journey/screens/road/model.js';
import { catalogOf } from '../src/journey/data/progress.js';
import { tileOf, catalogOf as unlocksOf, unitTable, rowOf } from '../src/journey/screens/loadout/model.js';
import { CAMOS } from '../src/journey/data/looks.js';
import { SHOWN_KINDS } from '../src/sim/kinds.js';

const C = catalogOf();
const at = (rp, over = {}) => plan(C, { rp, rank: 1, units: [], ...over });
const item = (p, key) => p.items.find((i) => i.key === key);
const plain = (s) => s.replace(/\u00a0/g, ' ');

test('the places are the design\'s: J05h at 2 215 points', () => {
  const p = at(2215), commander = item(p, 'commander'), next = item(p, 'parts-2250');
  assert.deepEqual([p.items[0].x, p.items[0].w, commander.w, next.w, next.h], [24, 512, 292, 80, 76]);
  assert.equal(p.me.x, commander.x + commander.w + 22 + 80, 'the middle of his own place');
  assert.equal(next.x, commander.x + commander.w + 22 + 160, 'room for the figure before the next stop');
  assert.equal(leftFor(p, 844), p.me.x - homeAt(844));
  assert.deepEqual([commander.state, next.state, item(p, 'tank').state], ['done', 'next', 'far']);
  assert.equal(p.items.filter((i) => i.state === 'next').length, 1);
});

test('nothing lies on anything else, and all of the catalog is on it, for every kind of player', () => {
  for (const rp of [0, 1, 19, 20, 39, 40, 2215, 4499, 16999, 17000, 17299, 17300, 17420, 50000, 50001]) {
    const loopAt = rp > 17300 ? 17000 + 300 * Math.floor((rp - 17000) / 300) : 0, p = at(rp, { loopAt });
    for (let i = 1; i < p.items.length; i++) assert.ok(p.items[i].x >= p.items[i - 1].x + p.items[i - 1].w + 22, `${rp}: ${p.items[i].key}`);
    for (const s of C.stops) assert.ok(item(p, s.id), s.id);
    for (const i of p.items) assert.ok(p.me.x < i.x - 40 || p.me.x > i.x + i.w + 40, `${rp}: the player stands free of ${i.key}`);
    for (const i of p.items) assert.equal(i.points <= rp, i.x < p.me.x, `${rp}: ${i.key} on its side of the player`);
    assert.ok(p.me.x < p.end);
  }
});

test('a new player with 0, exactly on a stop, one short of a rank', () => {
  assert.deepEqual([at(0).next.key, item(at(0), 'rookie').state], ['parts-20', 'done']);
  assert.deepEqual([homeAt(844), homeAt(667)].map(Math.round), [253, 170]);
  for (const w of [667, 844, 932]) assert.equal(leftFor(at(0), w), Math.max(0, at(0).me.x - homeAt(w, true)), 'a new player sees the start behind him (J05i)');
  assert.deepEqual([item(at(2000), 'commander').state, at(2000).next.key], ['done', 'parts-2250'], 'on the stop: it is his');
  const [stop, unit] = goalsOf(at(1999), C, { units: [] });
  assert.deepEqual([stop.name, stop.toGo, stop.head, unit.head, unit.name], ['Mantis', 1, 'Next stop', 'The unit after it', 'Fox']);
  assert.ok(stop.share < 1 && stop.share > 0.98);
});

test('opening the page puts every player in sight, with the distance beside him, on every phone', () => {
  for (const w of [667, 844, 932]) for (const rp of [0, 39, 40, 2215, 8000, 16999, 17000, 17420, 50000]) {
    const p = at(rp, { loopAt: rp > 17300 ? 17000 + 300 * Math.floor((rp - 17000) / 300) : 0 }), x = p.me.x - leftFor(p, w);
    assert.ok(x - FIGURE >= 0 && x + 200 <= w, `${rp} at ${w}: he stands at ${x}`);
    assert.equal(awayFrom(p, leftFor(p, w), w), null, 'no BACK TO YOU while he is in sight');
  }
});

test('BACK TO YOU: only once the whole figure is out of sight, and it says to which side he is (J05z, J05ae)', () => {
  const p = at(2215), { x } = p.me;
  assert.deepEqual([x + FIGURE - 1, x + FIGURE, x - 844 - FIGURE + 1, x - 844 - FIGURE].map((left) => awayFrom(p, left, 844)), [null, 'left', null, 'right']);
});

test('the large distance: to the next rank; past the highest one to the next stop without end; nothing to go for: none', () => {
  assert.deepEqual(distanceOf(at(2215)), { toGo: 1285, to: 'to Lieutenant' });
  assert.deepEqual(distanceOf(at(0)), { toGo: 40, to: 'to Gunner' });
  assert.deepEqual(distanceOf(at(16999)), { toGo: 1, to: 'to General' });
  assert.deepEqual(distanceOf(at(17420, { loopAt: 17300 })), { toGo: 180, to: 'to +100 parts' });
  assert.equal(distanceOf(plan({ ...C, loop: { ...C.loop, parts: 0 } }, { rp: 17420 })), null);
  for (const rp of [0, 39, 40, 899, 2215, 3400, 9999, 16999]) { // the card of the next rank never lies under the words
    const p = at(rp), rank = p.items.find((i) => i.big && i.points > rp);
    assert.ok(rank.x - p.me.x >= 80 + 172, `${rp}`);
  }
});

test('General: the road goes on without end, and only the last stop passed stays (J05k)', () => {
  const p = at(17420, { loopAt: 17300 }), loops = p.items.filter((i) => i.loop);
  assert.deepEqual(loops.map((i) => [i.points, i.state]), [[17300, 'done'], [17600, 'next'], [17900, 'far'], [18200, 'far'], [18500, 'far']]);
  const far = at(50000, { loopAt: 50000 });
  assert.equal(far.items.length, p.items.length, 'as long at 50 000');
  assert.deepEqual([far.next.points, goalsOf(far, C, {})[0].toGo], [50300, 300]);
  assert.match(plain(goalsOf(far, C, {})[1].name), /^\+100 parts every 300 RP$/);
  assert.equal(at(17000).items.filter((i) => i.loop && i.state === 'done').length, 0);
  // another step in /admin counts on from the last one that was paid, as the server does
  assert.equal(plan({ ...C, loop: { ...C.loop, step: 500 } }, { rp: 17420, loopAt: 17300 }).next.points, 17800);
  assert.equal(plan({ ...C, loop: { ...C.loop, parts: 0 } }, { rp: 17420, loopAt: 0 }).next, null, 'no stops without end: nothing to go for, and no crash');
});

test('what /admin moves: a unit on a small stop, two stops at the same points, a stop that gives nothing, one that was paid and moved up', () => {
  const stops = C.stops.map((s) => (s.id === 'tank' ? { ...s, points: 2250 } : s.id === 'commander' ? { ...s, units: undefined } : s.id === 'fist' ? { ...s, stickers: undefined } : s.id === 'dune' ? { ...s, camos: undefined, units: ['airdefence'] } : s.id === 'wolf' ? { ...s, points: 3000 } : s));
  const p = plan({ ...C, stops }, { rp: 2215, units: [], paidAhead: ['wolf'] });
  assert.equal(item(p, 'fist'), undefined);
  assert.deepEqual([item(p, 'dune').w, underOf(item(p, 'dune')), item(p, 'dune').gives[0].kind], [116, 'Mantis \u00b7 unit', 'airdefence']);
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
  assert.deepEqual([underOf(item(p, 'commander')), underOf(item(p, 'wolf')), underOf(item(p, 'parts-20'))], ['Rank 7', 'Wolf', 'Parts']);
  assert.equal(underOf(item(p, 'raider') ?? p.items.find((i) => !i.big && i.gives[0].kind === 'raider')), 'Fox \u00b7 unit');
  assert.equal(giftWords(item(p, 'wolf').gives[0]), 'Wolf insignia');
});

test('a tap on a stop: locked or yours, never for sale; every unit has a page, Rookie\'s three each (J05l, J05p, J05q)', () => {
  const units = [...C.ranks.filter((r) => r.id <= 7).flatMap((r) => r.units)], player = { rp: 2215, rank: 7, units, loadout: ['light', null, null, null, null, null], stickers: [], camos: [], stats: { won: 34 } }, p = at(2215, player), pages = pagesOf(p);
  assert.deepEqual(pages.filter((q) => q.gift.what === 'unit').map((q) => q.gift.kind).sort(), [...SHOWN_KINDS].sort());
  assert.deepEqual(pages.slice(0, 3).map((q) => q.gift.kind), ['buggy', 'light', 'mortar']);
  const see = (key, kind) => pageView(pages[pageAt(pages, key, kind)], p, player);
  const heron = see('lieutenant');
  assert.deepEqual([heron.kicker, heron.name, plain(heron.at), heron.toGo, heron.yours, heron.button, heron.camo.name], ['Lieutenant \u00b7 rank 8', 'Heron', 'Heron unlocks at 3 500 RP', 1285, null, null, 'Arctic']);
  assert.ok(heron.text.length > 40);
  const viper = see('marine');
  assert.deepEqual([viper.toGo, viper.yours, viper.button], [undefined, 'Yours', { label: 'Put in loadout', put: 'atgm' }]);
  assert.deepEqual([see('rookie', 'light').name, see('rookie', 'light').yours, see('rookie', 'light').button], ['Jackal', 'In your loadout', { label: 'To the loadout', route: 'loadout' }]);
  assert.deepEqual([see('shadow').button.params.what, see('shadow').yours, see('wolf').button.params.what], ['camo', 'Yours', 'sticker']);
  assert.deepEqual([see('parts-1650').button, see('parts-1650').yours], [null, 'Yours']);
  const major = see('major');
  assert.deepEqual([major.name, major.yours, major.camo.name], ['Vulture', null, 'Tiger'], 'the Vulture is given like a unit (#437)');
  const shadow = see('shadow');
  assert.deepEqual([shadow.type, shadow.art.src], ['Camo', `assets/ui/journey/${CAMOS.find((c) => c.id === 'shadow').file}`], 'a camo is its own pattern');
  for (const q of pages) {
    const v = pageView(q, p, player);
    assert.ok(!('price' in v), q.item.key);
    for (const x of Object.values(v)) assert.ok(!/undefined|NaN|[Bb]uy the/.test(String(x)), q.item.key);
  }
});

test('camos are their own pattern everywhere on the road, never a painted unit, and the file is there', () => {
  for (const g of at(0).items.flatMap((i) => i.gives).filter((x) => x.what === 'camo')) {
    assert.equal(g.src, `assets/ui/journey/${CAMOS.find((c) => c.id === g.id).file}`);
    assert.ok(fs.existsSync(new URL(`../${g.src}`, import.meta.url)), g.src);
  }
});

test('a look with two ways: the stop says the deed too; won by the deed it is ticked ahead of the player, and nothing to go for (J05ab, J05ac)', () => {
  const player = (over = {}) => ({ rp: 2215, rank: 7, units: [], loadout: [], camos: [], stickers: [], stats: { won: 34 }, ...over });
  const locked = player(), p = plan(C, locked), pages = pagesOf(p), toxic = p.items.find((i) => i.gives.some((g) => g.id === 'toxic'));
  assert.deepEqual([toxic.state, aheadAndYours(toxic)], ['far', false]);
  const v = pageView(pages[pageAt(pages, toxic.key)], p, locked);
  assert.deepEqual([plain(v.at), v.or, v.yours, v.button], ['Toxic unlocks at 9 550 RP', 'or win 125 battles \u00b7 34 of 125', null, null]);
  const won = player({ camos: ['toxic'], stats: { won: 130 } }), q = plan(C, won), had = q.items.find((i) => i.key === toxic.key), after = pagesOf(q);
  assert.deepEqual([had.state, aheadAndYours(had), underOf(had)], ['done', true, 'Toxic \u00b7 yours']);
  const w = pageView(after[pageAt(after, toxic.key)], q, won);
  assert.deepEqual([w.yours, w.or, w.toGo, w.button.label], ['Yours, for winning 125 battles', null, undefined, 'Show my look']);
  const close = plan(C, player({ rp: toxic.points - 1, camos: ['toxic'] }));
  assert.notEqual(close.next.key, toxic.key, 'what he has is not the next stop');
  const past = plan(C, player({ rp: toxic.points, camos: ['toxic'] })), there = pagesOf(past);
  assert.deepEqual([aheadAndYours(past.items.find((i) => i.key === toxic.key)), pageView(there[pageAt(there, toxic.key)], past, player()).yours], [false, 'Yours'], 'passed: a stop like any other');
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

test('locked or yours: the road and the loadout say the same of every unit, for every player, also one with units above his rank', () => {
  const cat = unlocksOf(C);
  for (const [rp, rank] of [[0, 1], [162, 3], [900, 6], [2215, 7], [2849, 7], [2850, 7], [12000, 13], [17420, 15]]) for (const early of [[], ['howitzer', 'artillery']]) {
    const units = [...new Set([...C.stops.filter((s) => s.points <= rp).flatMap((s) => s.units ?? []), ...early])]; // what the stops gave, and what was bought in the days that units were for sale
    const player = { rp, rank, parts: 900, units, loadout: ['light', null, null, null, null, null] }, p = plan(C, player), pages = pagesOf(p);
    for (const q of pages.filter((x) => x.gift.what === 'unit')) {
      const { kind } = q.gift, tile = tileOf(unitTable().find((u) => u.kind === kind), player, cat, rowOf(player)), v = pageView(q, p, player);
      assert.equal(q.gift.have, tile.status !== 'locked', `${rp} ${kind}`);
      if (tile.status === 'locked') assert.deepEqual([v.toGo, v.button, v.yours], [(tile.points ?? C.ranks.find((r) => r.id === tile.rank).points) - rp, null, null], `${rp} ${kind}`);
      else assert.deepEqual([v.toGo, v.yours, v.button.label], tile.status === 'placed' ? [undefined, 'In your loadout', 'To the loadout'] : [undefined, 'Yours', 'Put in loadout'], `${rp} ${kind}`);
      assert.equal(v.camoAt, v.camo && q.gift.have && q.item.points > rp ? q.item.points : 0, `${rp} ${kind}: its camo still comes at the stop`);
    }
    for (const g of goalsOf(p, C)) if (g.art?.what === 'unit') assert.ok(!g.art.have && g.toGo > 0, `${rp}: ${g.name} is still locked`);
  }
  const had = { rp: 3400, rank: 7, units: ['howitzer'] }, p = plan(C, had);
  assert.equal(goalsOf(p, C)[0].name, 'Arctic camo', 'he has the Heron already: the stop is about its camo');
  assert.equal(item(p, 'lieutenant').state, 'next', 'a rank ahead is never ticked');
  assert.equal(goalsOf(plan(C, { rp: 3400, rank: 7, units: [] }), C)[0].name, 'Heron');
});

test('the parts that came back: J10i says all of it once, and J10f never', () => {
  const refund = { parts: 1700, units: ['heavy', 'atgm', 'airdefence'] }, base = { stops: [], loops: 0, parts: 0, units: [], stickers: [], camos: [] };
  const only = { ...base, back: 1700, refund };
  assert.deepEqual([refundView(only).parts, refundView(only).units.map((u) => u.name), refundView(only).more, newsView(only)], [1700, ['Bison', 'Viper', 'Mantis'], 0, null]);
  const more = { ...base, parts: 250, back: 1950, refund }; // 250 of `back` is something else that came back
  assert.deepEqual([refundView(more).parts, newsView(more).parts], [1950, 250], 'the amount is in `back` already: never added');
  const many = refundView({ ...base, back: 3700, refund: { parts: 3700, units: ['heavy', 'breaker', 'atgm', 'airdefence', 'howitzer'] } });
  assert.deepEqual([many.units.length, many.more], [2, 3]);
  for (const none of [null, undefined, base, { ...base, parts: 100 }]) assert.equal(refundView(none), null, 'only for a player with a refund');
  const older = { ...base, parts: 100, back: 500 }; // #452 gave parts back for a unit that cost less; the player was not here since
  assert.deepEqual([refundView(older), newsView(older).parts, newsView({ ...base, back: 500 }).parts], [null, 600, 500], 'no refund: J10f says it, J10i stays away');
  assert.equal(newsView(null), null);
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
