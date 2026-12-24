import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMoments, openingText, endStats, lineText, TEXTS, LINE_S, OPENING_S, HQ_ALERT_GAP, ownHqHit, workshopNews, finalTexts, leadIn, LEAD_SHOWN_S } from '../src/ui/moments.js';
import { RULES } from '../src/sim/rules.js';
import { BANNER_S, finalStart } from '../src/sim/final_phase.js';

const END = { winner: 0, reason: 'base' };

test('the opening names the two players and the goal, never a colour or a place (#186)', () => {
  assert.deepEqual(openingText(0, 'Marten', 'Kestrel_77'), { name: 'Marten vs Kestrel_77', goal: TEXTS.goal });
  assert.deepEqual(openingText(1), { name: 'You vs Enemy', goal: TEXTS.goal }, 'the sandbox: the names the dock shows');
  assert.equal(TEXTS.goal, 'Destroy their HQ. After 10 minutes, most damage wins.');
  assert.equal(openingText(null), null);
  assert.doesNotMatch(JSON.stringify(TEXTS), /Blue|White|west|east/i);
  const all = JSON.stringify(TEXTS).toLowerCase();
  for (const word of ['computer', 'bot', 'ai ']) assert.ok(!all.includes(word), `no "${word}" anywhere`);
});

test('the opening shows for the first seconds of a match, for each side, not after the result', () => {
  for (const side of [0, 1]) {
    const m = createMoments();
    assert.equal(m.update(0, side, null).banner, true, `side ${side} at the start`);
    assert.equal(m.update(OPENING_S - 0.05, side, null).banner, true);
    assert.equal(m.update(OPENING_S, side, null).banner, false, 'gone after three seconds');
    assert.equal(m.update(1, side, END).banner, false, 'never with a result');
  }
  assert.equal(createMoments().update(0, null, null).banner, false, 'no side, no banner');
});

test('a reconnect in the middle of a match shows no line for what already happened', () => {
  const m = createMoments();
  assert.deepEqual([m.update(RULES.matchTime - 30, 0, null).line, m.state.banner], [null, false]); // inside the last minute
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
  assert.deepEqual([s.line, s.banner], [null, true], 'the old line goes, the new match opens');
  s = m.update(0.5, 1, null); // the sandbox's side switch
  assert.deepEqual([s.line, s.banner], [null, true]);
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
  ]);
  assert.deepEqual(endStats(stats, 1).map((r) => [r.you, r.enemy]), [['1', '3'], ['–', '58%']]);
  assert.equal(endStats(null, 0), null, 'no statistics (an older server): no table');
  // Task 17: tanks bought, after tanks destroyed.
  const bought = endStats([{ ...stats[0], bought: 4 }, { ...stats[1], bought: 2 }], 1);
  assert.deepEqual(bought.map((r) => r.label), ['Tanks destroyed', 'Tanks bought', 'Hit rate']);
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

test('endStats rows are destroyed, bought, hit rate (no score, no points, no salvage: #294)', () => {
  const s = (x) => ({ destroyed: 2, lost: 1, shots: 4, hits: 2, bought: 3, ...x });
  const rows = endStats([s({ salvaged: 120700 }), s({ salvaged: 40000 })], 0);
  assert.deepEqual(rows.map((r) => r.label), ['Tanks destroyed', 'Tanks bought', 'Hit rate']);
  assert.ok(!JSON.stringify(rows).match(/score|point|salvage/i));
});

test('endStats: a margin under one whole unit shows as one decimal, not as equal numbers (#46)', () => {
  const s = (x) => ({ destroyed: 2, lost: 1, shots: 4, hits: 2, bought: 3, ...x });
  const rate = (a, b) => endStats([s({ shots: 1000, hits: a }), s({ shots: 1000, hits: b })], 0)[2];
  assert.deepEqual(rate(501, 504), { label: 'Hit rate', you: '50.1%', enemy: '50.4%' });
  assert.deepEqual(rate(500, 600), { label: 'Hit rate', you: '50%', enemy: '60%' });
  assert.deepEqual(rate(504, 496), { label: 'Hit rate', you: '50.4%', enemy: '49.6%' }, 'rounds to 50 and 50 whole; the decimals use the same rounding');
  assert.deepEqual(rate(505, 505), { label: 'Hit rate', you: '51%', enemy: '51%' }, 'equal stays equal');
});

test('issue #169: an own unit ranking up raises the rank-up line with its name; the enemy\'s does not; attack lines win', () => {
  const rank = { type: 'rank', id: 7, side: 0, kind: 'light', serial: 14, rank: 2 };
  assert.deepEqual(workshopNews([rank], 0), { ready: null, name: 'Jackal #14 reached rank 2', ids: [7] });
  assert.equal(workshopNews([rank], 1), null);
  assert.equal(workshopNews([rank, { type: 'finished', side: 0, kind: 'extWheeled' }], 0).ready, 'extWheeledReady', 'both are told');
  const m = createMoments();
  m.update(10, 0, null);
  let s = m.update(11, 0, null, false, null, workshopNews([rank], 0));
  assert.equal(s.line, 'rankUp');
  assert.equal(lineText(s), 'Jackal #14 reached rank 2');
  const seq = s.seq;
  s = m.update(12, 0, null, true, null, workshopNews([rank], 0));
  assert.equal(s.line, 'hqHit', 'an attack on the base wins');
  assert.ok(s.seq > seq);
});

test('each HQ extension says when it stands (#295)', () => {
  assert.equal(workshopNews([{ type: 'finished', side: 0, kind: 'extTracked' }], 0).ready, 'extTrackedReady');
  assert.equal(workshopNews([{ type: 'finished', side: 0, kind: 'extWheeled' }], 0).ready, 'extWheeledReady');
  assert.equal(workshopNews([{ type: 'finished', side: 1, kind: 'extTracked' }], 0), null);
  assert.equal(TEXTS.lines.extWheeledReady, 'Wheeled extension ready');
  assert.equal(TEXTS.lines.extTrackedReady, 'Tracked extension ready');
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
  const ev = [hit(1, 'plant'), hit(1, 'plant'), hit(2, 'hq', { side: 1 }), hit(3, 'extWheeled', { damage: 0 }), { type: 'hit', id: 5, side: 0, damage: 9 }, hit(6, 'extTracked')];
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

test('no upgrade news (#295) and no news of the removed Mule economy', () => {
  assert.equal(TEXTS.lines.workshopUpgraded, undefined);
  assert.ok(!/Mule|cable|repair|job/i.test(JSON.stringify(TEXTS)), 'no news of the removed Mule economy (#294)');
});

// --- issue #356: the last three minutes and a change of lead

/** A model at match time `t`, primed; `at(t, {lead, attacks, news})` one frame for side 0. */
function late(t) {
  const m = createMoments(), at = (time, { lead = null, attacks = [], news = null, side = 0, result = null } = {}) => ({ ...m.update(time, side, result, false, null, news, attacks, lead) });
  at(t);
  return at;
}
const READY = { ready: 'extWheeledReady', name: null, ids: [] };
const HIT = [{ id: 200001, hq: true, name: null, x: 1, z: 2 }];

test('#356: the banner stands 4 s from 3:00 left; nothing comes over it; a page that comes back later does not see it', () => {
  const T = finalStart(), at = late(T - 1);
  assert.equal(at(T - 0.1).final, false);
  assert.equal(at(T).final, true);
  let s = at(T + 1, { attacks: HIT, news: READY });
  assert.deepEqual([s.final, s.line, s.fired], [true, null, false]);
  s = at(T + BANNER_S, { attacks: HIT });
  assert.deepEqual([s.final, s.line, s.fired], [false, 'hqHit', true], 'the first hit after it');
  assert.equal(late(T + 1)(T + 1.1).final, false);
});

test('#356: news waits for the banner', () => {
  const T = finalStart(), at = late(T - 1);
  at(T); at(T + 1, { news: READY });
  assert.equal(at(T + BANNER_S).line, 'extWheeledReady');
});

test('#356: a change of lead is one line, for each side in its own words, with a sound once', () => {
  assert.equal(leadIn([{ type: 'shot' }, { type: 'lead', side: 1 }]), 1);
  assert.equal(leadIn([]), null);
  for (const [side, line] of [[0, 'leadYou'], [1, 'leadEnemy']]) {
    const m = createMoments();
    m.update(500, side, null);
    let s = m.update(501, side, null, false, null, null, [], 0);
    assert.deepEqual([s.line, s.led], [line, true]);
    s = m.update(501.1, side, null, false, null, null, []);
    assert.equal(s.led, false);
  }
  assert.equal(TEXTS.lines.leadYou, 'You take the lead');
  assert.equal(TEXTS.lines.leadEnemy.replace('{name}', 'Kestrel_77'), 'Kestrel_77 takes the lead');
});

test('#356: one slot: a lead waits for an alert, the newest counts, an old one is dropped; an alert replaces a lead; news waits for a lead', () => {
  let at = late(500);
  assert.equal(at(501, { attacks: HIT }).line, 'hqHit');
  assert.deepEqual([at(502, { lead: 0 }).line, at(504, { lead: 1 }).line], ['hqHit', 'hqHit']);
  assert.equal(at(501 + LINE_S).line, 'leadEnemy', 'the newest');
  at = late(500);
  at(501, { attacks: HIT }); at(501.5, { lead: 0 }); at(504.9, { attacks: [{ ...HIT[0], id: 200002 }] });
  assert.equal(at(508.9).line, null, 'told too late it says nothing');
  at = late(500);
  assert.equal(at(501, { lead: 0 }).line, 'leadYou');
  const s = at(502, { attacks: HIT });
  assert.deepEqual([s.line, s.fired], ['hqHit', true]);
  at = late(500);
  at(501, { lead: 0 });
  assert.equal(at(502, { news: READY }).line, 'leadYou');
  assert.equal(at(501 + LEAD_SHOWN_S).line, 'extWheeledReady');
  assert.equal(at(505, { result: END, lead: 1 }).line, null);
});

test('#356: the words follow the values of /admin', () => {
  const was = { matchTime: RULES.matchTime, f: { ...RULES.finalPhase } };
  try {
    assert.deepEqual(finalTexts(), { title: 'Last 3 minutes', sub: 'Double money, and the HQs take double damage.' });
    Object.assign(RULES.finalPhase, { seconds: 60, hq: 1, money: 3 });
    assert.deepEqual(finalTexts(), { title: 'Last minute', sub: 'Triple money.' });
    for (const [seconds, title] of [[1, 'Last second'], [0.4, 'Last second'], [2, 'Last 2 seconds'], [120, 'Last 2 minutes']]) { RULES.finalPhase.seconds = seconds; assert.equal(finalTexts().title, title); }
    Object.assign(RULES.finalPhase, { seconds: 90, hq: 1.5, money: 1 });
    assert.deepEqual(finalTexts(), { title: 'Last 1:30', sub: 'The HQs take 1.5 times the damage.' });
    RULES.matchTime = 450;
    assert.match(TEXTS.goal, /After 7:30, most damage wins/);
    RULES.matchTime = 120; RULES.finalPhase.seconds = 180;
    const at = late(0);
    assert.equal(at(1).banner, true);
    assert.equal(at(OPENING_S).final, true, 'a phase as long as the match: after the opening');
    assert.equal(finalTexts().title, 'Last 2 minutes');
  } finally { RULES.matchTime = was.matchTime; Object.assign(RULES.finalPhase, was.f); }
});

test('#356: a lead that waited is told only while that side is still ahead', () => {
  const run = (side, scoreAt, until) => { // the lead of side 0 at 500.0, behind an alert since 499.9
    const m = createMoments(), lines = [];
    m.update(499.8, side, null, false, null, null, [], null, scoreAt(499.8));
    for (let k = 1; k <= until; k++) {
      const t = 499.8 + k / 10, s = m.update(t, side, null, false, null, null, k === 1 ? HIT : [], k === 2 ? 0 : null, scoreAt(t));
      if (s.line && s.line !== lines.at(-1)) lines.push(s.line);
    }
    return lines;
  };
  const lost = (t) => (t < 500 ? [10, 20] : t < 502 ? [30, 20] : [30, 40]);
  assert.deepEqual(run(0, lost, 80), ['hqHit'], 'lost again at 502: nothing');
  assert.deepEqual(run(1, lost, 80), ['hqHit'], 'nor for the other');
  assert.deepEqual(run(0, (t) => (t < 502 ? [30, 20] : [30, 30]), 80), ['hqHit'], 'a tie is nobody\'s lead');
  assert.deepEqual(run(0, () => [30, 20], 80), ['hqHit', 'leadYou']);
});

test('"One minute left" is said at one minute, not by a page that comes back later in the last minute', () => {
  const at = late(RULES.matchTime - 200);
  assert.equal(at(RULES.matchTime - 20).line, null, 'a reconnect past it');
  assert.equal(at(RULES.matchTime - 19.9).line, null);
  assert.equal(late(RULES.matchTime - 61)(RULES.matchTime - 59.5).line, 'lastMinute', 'a slow frame');
});

test('#356: the end card starts with the two numbers of the bar', () => {
  const s = { destroyed: 2, lost: 1, shots: 4, hits: 2, bought: 3 };
  assert.deepEqual(endStats([s, s], 1, [2303, 1160])[0], { label: 'Damage done', you: '1160', enemy: '2303' });
});

test('#356: a new lead just as "One minute left" is said: one line, then the other', () => {
  const t = RULES.matchTime - 60, seen = (steps) => { const at = late(t - 1), out = []; for (let k = 0; k < 80; k++) { const now = t - 0.5 + k * 0.1, l = at(now, { lead: steps(now) }).line; if (l !== out.at(-1)) out.push(l); } return out.filter(Boolean); };
  const once = (from) => { let told = false; return (now) => (!told && now >= from ? ((told = true), 0) : null); };
  for (const from of [t - 0.3, t, t + 1]) assert.deepEqual(seen(once(from)).sort(), ['lastMinute', 'leadYou'], `a lead ${(from - t).toFixed(1)} s from it`);
});

test('#356 and #492 at the same moment: the line that shows goes for the banner, news and a lead wait for it, an attack is told with the next hit', () => {
  const T = finalStart(), ranks = (id) => ({ ready: null, name: 'Jackal #14 reached rank 2', ids: [id] });
  const at = late(T - 1);
  assert.equal(at(T - 0.5, { news: ranks(1) }).line, 'rankUp');
  let s = at(T, { attacks: HIT, news: READY, lead: 0 });
  assert.deepEqual([s.final, s.line, s.fired, s.led], [true, null, false, false], 'the banner alone');
  at(T + 3, { news: ranks(2) });
  s = at(T + BANNER_S + 0.02, { attacks: HIT });
  assert.deepEqual([s.final, s.line, s.fired], [false, 'hqHit', true]);
  assert.equal(at(T + BANNER_S + LINE_S + 0.03).line, null, 'the lead is older than 5 s, the news has waited 4 s after the banner');
  const calm = late(T - 1);
  calm(T, { news: READY }); calm(T + 1, { lead: 0 });
  assert.deepEqual([calm(T + BANNER_S + 0.02).line, calm(T + BANNER_S + LEAD_SHOWN_S + 0.05).line], ['leadYou', 'extWheeledReady'], 'the lead first, then the news');
});

test('a lead waits for every line that shows; "One minute left" takes its place at once', () => {
  let at = late(500);
  at(501, { news: READY });
  assert.deepEqual([at(502, { lead: 0 }).line, at(505.01).line], ['extWheeledReady', 'leadYou']);
  const t = RULES.matchTime - 60;
  at = late(t - 2);
  assert.deepEqual([at(t - 1, { lead: 1 }).line, at(t).line, at(t + LINE_S).line], ['leadEnemy', 'lastMinute', null]);
});

test('the next line comes at 60 frames a second too: a frame just after the four seconds is not too late', () => {
  const m = createMoments(), attacks = [{ id: 1, hq: true, name: null, x: 1, z: 2 }, { id: 2, hq: false, name: 'Plant', x: 3, z: 4 }], seen = [];
  m.update(20, 0, null);
  for (let k = 0; k < 600; k++) { const l = m.update(20.007 + k / 60, 0, null, false, null, null, k ? [] : attacks).line; if (l !== seen.at(-1)) seen.push(l); }
  assert.deepEqual(seen, ['hqHit', 'buildingHit', null]);
});
