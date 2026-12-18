import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMoments, openingText, endStats, TEXTS, OPENING_S, HQ_ALERT_GAP, ownHqHit, workshopNews } from '../src/ui/moments.js';
import { RULES } from '../src/sim/rules.js';

const END = { winner: 0, reason: 'base' };

test('the opening names the two players and the goal, never a colour or a place (#186)', () => {
  assert.deepEqual(openingText(0, 'Marten', 'Kestrel_77'), { name: 'Marten vs Kestrel_77', goal: TEXTS.goal });
  assert.deepEqual(openingText(1), { name: 'You vs Enemy', goal: TEXTS.goal }, 'the sandbox: the names the dock shows');
  assert.equal(TEXTS.goal, 'Destroy the enemy HQ, Workshop and Tank Works.');
  assert.equal(openingText(null), null);
  assert.doesNotMatch(JSON.stringify(TEXTS), /Blue|White|west|east/i);
  const all = JSON.stringify(TEXTS).toLowerCase();
  for (const word of ['computer', 'bot', 'ai ']) assert.ok(!all.includes(word), `no "${word}" anywhere`);
});

test('the opening banner shows for the first seconds of a match, for each side, not after the result', () => {
  for (const side of [0, 1]) {
    const m = createMoments();
    assert.equal(m.update(0, side, null).banner, true, `side ${side} at the start`);
    assert.equal(m.update(OPENING_S - 0.05, side, null).banner, true);
    assert.equal(m.update(OPENING_S, side, null).banner, false, 'gone after about three seconds');
    assert.equal(m.update(1, side, END).banner, false, 'never with a result');
  }
  assert.equal(createMoments().update(0, null, null).banner, false, 'no side, no banner');
});

test('a reconnect in the middle of a match shows no banner and no line for what already happened', () => {
  const m = createMoments();
  const s = m.update(RULES.matchTime - 30, 0, null); // inside the last minute
  assert.equal(s.banner, false);
  assert.equal(s.line, null);
  assert.equal(m.update(RULES.matchTime - 29.9, 0, null).line, null);
});

test('turns of the match: the last minute, once; the result clears the line', () => {
  const m = createMoments();
  m.update(10, 0, null);
  const seq0 = m.update(10.1, 0, null).seq;
  assert.equal(m.update(RULES.matchTime - 60.1, 0, null).line, null);
  const s = m.update(RULES.matchTime - 60, 0, null);
  assert.equal(s.line, 'lastMinute');
  assert.equal(TEXTS.lines.lastMinute, 'One minute left');
  assert.equal(s.seq, seq0 + 1);
  assert.equal(m.update(RULES.matchTime - 50, 0, null).seq, seq0 + 1, 'the last minute once');
  assert.equal(m.update(RULES.matchTime, 0, { winner: 1, reason: 'damage' }).line, null, 'the result clears the line');
});

test('a new match (time back to the start) or a side switch starts over silently', () => {
  const m = createMoments();
  m.update(RULES.matchTime - 61, 0, null);
  m.update(RULES.matchTime - 59, 0, null);
  let s = m.update(0, 0, null); // a rematch: the clock went back
  assert.equal(s.line, null, 'the old line goes');
  assert.equal(s.banner, true, 'the new match opens');
  s = m.update(0.5, 1, null); // the sandbox's side switch
  assert.equal(s.line, null);
  assert.equal(s.banner, true);
});

test('the update allocates nothing: it returns the same object every frame', () => {
  const m = createMoments();
  assert.equal(m.update(0, 0, null), m.update(1, 0, null));
});

test('the end statistics from your side: tanks destroyed, hit rate', () => {
  const stats = [
    { destroyed: 3, lost: 1, shots: 12, hits: 7 },
    { destroyed: 1, lost: 3, shots: 0, hits: 0 },
  ];
  const rows = endStats(stats, 0);
  assert.deepEqual(rows, [
    { label: 'Tanks destroyed', you: '3', enemy: '1' },
    { label: 'Hit rate', you: '58%', enemy: '–' },
    { label: 'Salvage earned', you: '0', enemy: '0' },
  ]);
  assert.deepEqual(endStats(stats, 1).map((r) => [r.you, r.enemy]), [['1', '3'], ['–', '58%'], ['0', '0']]);
  assert.equal(endStats(null, 0), null, 'no statistics (an older server): no table');
  // Task 17: tanks bought, after tanks destroyed.
  const bought = endStats([{ ...stats[0], bought: 4 }, { ...stats[1], bought: 2 }], 1);
  assert.deepEqual(bought.map((r) => r.label), ['Tanks destroyed', 'Tanks bought', 'Hit rate', 'Salvage earned']);
  assert.deepEqual(bought[1], { label: 'Tanks bought', you: '2', enemy: '4' });
});

test('hqHit raises the line, and not again within 10 s', () => {
  assert.equal(HQ_ALERT_GAP, 10);
  assert.equal(TEXTS.lines.hqHit, 'Your HQ is under attack');
  const m = createMoments();
  m.update(20, 0, null, false);
  assert.equal(m.update(21, 0, null, true).line, 'hqHit');
  const seq = m.state.seq;
  m.update(25, 0, null, true);
  assert.equal(m.state.seq, seq, 'within 10 s: no new line');
  m.update(31, 0, null, true);
  assert.equal(m.state.seq, seq + 1, '10 s later: again');
  assert.equal(m.update(40, 0, END, true).line, null, 'the result clears it');
  assert.equal(m.update(10, 0, null, false).line, null);
  m.update(11, 0, null, true);
  assert.equal(m.state.line, 'hqHit', 'a new match starts the gap afresh');
});

test('ownHqHit: only a damaging hit on your own HQ counts', () => {
  const hit = (side, damage, kind = 'hq') => ({ type: 'hit', id: 200000 + side, side, kind, damage });
  assert.equal(ownHqHit([hit(0, 10)], 0), true);
  assert.equal(ownHqHit([hit(1, 10)], 0), false, 'the enemy HQ');
  assert.equal(ownHqHit([hit(1, 10)], 1), true);
  assert.equal(ownHqHit([hit(0, 0)], 0), false, 'a shell on the ruin');
  assert.equal(ownHqHit([hit(0, 10, 'workshop')], 0), false, 'another building');
  assert.equal(ownHqHit([{ type: 'hit', id: 5, damage: 10 }], 0), false, 'a tank');
  assert.equal(ownHqHit([], 0), false);
});

test('endStats rows are destroyed, bought, hit rate, salvage earned (no score, no points)', () => {
  const s = (x) => ({ destroyed: 2, lost: 1, shots: 4, hits: 2, bought: 3, ...x });
  const rows = endStats([s({ salvaged: 120700 }), s({ salvaged: 40000 })], 0);
  assert.deepEqual(rows.map((r) => r.label), ['Tanks destroyed', 'Tanks bought', 'Hit rate', 'Salvage earned']);
  assert.deepEqual(rows[3], { label: 'Salvage earned', you: '120K', enemy: '40K' });
  assert.ok(!JSON.stringify(rows).match(/score|point/i));
});

test('endStats: a margin under one whole unit shows as one decimal, not as equal numbers (#46)', () => {
  const s = (x) => ({ destroyed: 2, lost: 1, shots: 4, hits: 2, bought: 3, ...x });
  const salvage = (a, b, side = 0) => endStats([s({ salvaged: a }), s({ salvaged: b })], side).at(-1);
  assert.deepEqual(salvage(120700, 120300), { label: 'Salvage earned', you: '120.7K', enemy: '120.3K' }, 'a win by 0.4: distinct');
  assert.deepEqual(salvage(120300, 120700, 1), { label: 'Salvage earned', you: '120.7K', enemy: '120.3K' }, 'seen from side 1');
  assert.deepEqual(salvage(120700, 40000), { label: 'Salvage earned', you: '120K', enemy: '40K' }, 'a clear gap stays whole');
  assert.deepEqual(salvage(50000, 50000), { label: 'Salvage earned', you: '50K', enemy: '50K' }, 'equal stays equal');
  const rate = (a, b) => endStats([s({ shots: 1000, hits: a }), s({ shots: 1000, hits: b })], 0)[2];
  assert.deepEqual(rate(501, 504), { label: 'Hit rate', you: '50.1%', enemy: '50.4%' });
  assert.deepEqual(rate(500, 600), { label: 'Hit rate', you: '50%', enemy: '60%' });
  // under a tenth apart: both would show 120.3, so they stay whole (equal) rather than pretend
  assert.deepEqual(salvage(120310, 120390), { label: 'Salvage earned', you: '120K', enemy: '120K' }, 'no tenth tells them apart: whole, not a fake margin');
  assert.deepEqual(salvage(120390, 120410), { label: 'Salvage earned', you: '120.3K', enemy: '120.4K' });
  assert.deepEqual(rate(504, 496), { label: 'Hit rate', you: '50.4%', enemy: '49.6%' }, 'rounds to 50 and 50 whole; the decimals use the same rounding');
  assert.deepEqual(rate(505, 505), { label: 'Hit rate', you: '51%', enemy: '51%' }, 'equal stays equal');
});

test('issue #169: an own unit ranking up raises the rank-up line with its name; the enemy\'s does not; attack lines win', () => {
  const rank = { type: 'rank', id: 7, side: 0, kind: 'light', serial: 14, rank: 2 };
  assert.deepEqual(workshopNews([rank], 0), { line: 'rankUp', name: 'Jackal #14 reached rank 2' });
  assert.equal(workshopNews([rank], 1), null);
  assert.equal(workshopNews([rank, { type: 'finished', side: 0, kind: 'workshop' }], 0), 'workshopReady', 'Workshop news first');
  const m = createMoments();
  m.update(10, 0, null);
  let s = m.update(11, 0, null, false, null, workshopNews([rank], 0));
  assert.equal(s.line, 'rankUp');
  assert.equal(TEXTS.lines[s.line].replace('{name}', s.name), 'Jackal #14 reached rank 2');
  const seq = s.seq;
  s = m.update(12, 0, null, true, null, workshopNews([rank], 0));
  assert.equal(s.line, 'hqHit', 'an attack on the base wins');
  assert.equal(s.seq, seq + 1);
});

test('issue #233: a Mule\'s job that found no place, or waits for money, is told to its own side only; the Tank Works says when it stands', () => {
  const ended = (reason, side = 0) => ({ type: 'jobEnded', side, kind: 'workshop', reason });
  assert.deepEqual(workshopNews([ended('blocked')], 0), { line: 'jobBlocked', name: 'Workshop' });
  assert.deepEqual(workshopNews([ended('unreachable')], 0), { line: 'jobBlocked', name: 'Workshop' });
  assert.equal(workshopNews([ended('order'), ended('blocked', 1)], 0), null, 'your own order says nothing, nor do the enemy\'s jobs');
  assert.deepEqual(workshopNews([{ type: 'jobWaits', side: 0, kind: 'gunTurret', reason: 'money' }], 0), { line: 'jobMoney', name: 'Badger' });
  assert.equal(workshopNews([{ type: 'jobWaits', side: 0, kind: 'gunTurret', reason: 'needs' }], 0), null);
  assert.equal(workshopNews([{ type: 'finished', side: 0, kind: 'tankWorks' }], 0), 'tankWorksReady');
});

test('issue #236: an own cut cable is news; the enemy\'s is not; a cable job that waits is named', () => {
  const cut = { type: 'cableCut', id: 1, cable: 1, side: 0 };
  assert.equal(workshopNews([cut], 0), 'cableCut');
  assert.equal(workshopNews([cut], 1), null);
  assert.equal(TEXTS.lines.cableCut, 'Your cable was cut: tap it to mend');
  const w = workshopNews([{ type: 'jobWaits', id: 4, side: 0, kind: 'cable', reason: 'money' }], 0);
  assert.equal(TEXTS.lines[w.line].replace('{name}', w.name), 'Mule waits for money: cable');
});

// ---- #280, J08f: an attack outside the view
import { ownAttacks, ALERT_GAP } from '../src/ui/moments.js';
import { STRUCTURE_ID } from '../src/sim/structures.js';

const hit = (id, kind, extra = {}) => ({ type: 'hit', id: STRUCTURE_ID + id, side: 0, kind, x: 10 + id, z: 20, damage: 5, ...extra });

test('a building hit for a minute gives at most six alerts (#280)', () => {
  const m = createMoments();
  m.update(0, 0, null);
  let alerts = 0;
  for (let t = 0.1; t <= 60.0001; t += 0.1) {
    const s = m.update(t, 0, null, false, null, null, ownAttacks([hit(1, 'plant')], 0, []));
    if (s.fired) alerts++;
  }
  assert.ok(alerts <= 6 && alerts >= 5, `${alerts} alerts`);
  assert.equal(ALERT_GAP, 10);
});

test('the gap is per building: two buildings give an alert each, the same one again waits', () => {
  const m = createMoments();
  m.update(0, 0, null);
  let s = m.update(1, 0, null, false, null, null, ownAttacks([hit(1, 'plant')], 0, []));
  assert.equal(s.fired, true);
  assert.equal(s.line, 'buildingHit');
  assert.equal(s.name, 'Plant');
  assert.deepEqual(s.target, { x: 11, z: 20 });
  s = m.update(2, 0, null, false, null, null, ownAttacks([hit(1, 'plant'), hit(2, 'hq')], 0, []));
  assert.equal(s.fired, true, 'the HQ is another building');
  assert.equal(s.line, 'hqHit');
  s = m.update(3, 0, null, false, null, null, ownAttacks([hit(1, 'plant'), hit(2, 'hq')], 0, []));
  assert.equal(s.fired, false);
});

test('ownAttacks: only damaging hits on own buildings, none in view, one per building', () => {
  const ev = [hit(1, 'plant'), hit(1, 'plant'), hit(2, 'hq', { side: 1 }), hit(3, 'workshop', { damage: 0 }), hit(4, 'cable'), { type: 'hit', id: 5, side: 0, damage: 9 }, hit(6, 'workshop')];
  assert.deepEqual(ownAttacks(ev, 0, []).map((a) => a.id - STRUCTURE_ID), [1, 6]);
  assert.deepEqual(ownAttacks(ev, 0, [], (x) => x === 11).map((a) => a.id - STRUCTURE_ID), [6], 'the one in view is dropped');
  assert.equal(ownAttacks([hit(7, 'hq')], 0, [])[0].hq, true);
});

test('a new match forgets the alerts', () => {
  const m = createMoments();
  m.update(0, 0, null);
  m.update(5, 0, null, false, null, null, ownAttacks([hit(1, 'plant')], 0, []));
  m.update(0, 0, null);
  assert.equal(m.update(1, 0, null, false, null, null, ownAttacks([hit(1, 'plant')], 0, [])).fired, true);
});

test('issue #242: a repair bay finished and a Mule upgraded are news for their side', () => {
  assert.equal(workshopNews([{ type: 'finished', side: 0, kind: 'repairBay' }], 0), 'repairBayReady');
  assert.equal(workshopNews([{ type: 'muleUpgraded', side: 0, id: 4 }], 0), 'muleUpgraded');
  assert.equal(workshopNews([{ type: 'muleUpgraded', side: 1, id: 4 }], 0), null);
  assert.match(TEXTS.lines.workshopUpgraded, /Mantis/);
});
