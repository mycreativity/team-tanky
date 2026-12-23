// "What stands out" of the Dashboard (#448): fixed rules over the numbers of insights.js and speed_numbers.js, no DOM.
// Every rule has its limit and its least number as constants here; under the least number it says nothing.
import { UNDER_FPS } from '../perf/battle_speed.js';
import { byPhone, firstSeen, summary } from './speed_numbers.js';

export const SHOWN = 6;
export const MIN_PHONE_RECORDS = 3; // battles or hangar visits of one phone
export const MIN_PHONE_SECS = 60; // and the seconds drawn in them
export const UNDER_SHARE = 0.01; // more than this share of the drawn seconds under 30 fps
export const MIN_EXPLOSIONS = 3; // battles with an HQ explosion; its mean under UNDER_FPS
export const MIN_SIDE_RECORDS = 3; // of each side of a version step
export const DROP_FPS = 5; // fps lost against the versions before
export const MIN_QUIT_MATCHES = 10;
export const QUIT_SHARE = 0.3; // matches a player left or both left
export const MIN_TIMED_MATCHES = 10; // matches fought to the end
export const TIME_SHARE = 0.6; // of those, ended by the clock
export const MIN_DECIDED = 20; // matches with a winner on one level
export const SIDE_SHARE = 0.7; // one side wins at least this share
export const MIN_UNIT_SIDES = 20; // sides (of people) that could list the unit
export const RARE_SHARE = 0.1; // bought by less than this share of them
export const MIN_LOSS_BOUGHT = 20; // units of the kind bought
export const MIN_LOSS_SIDES = 10; // by this many sides
export const LOSS_MARGIN = 0.2; // its share lost this much above that of the other units

export const FLOOR_FPS = 30; // the floor in words; a second counts under it from UNDER_FPS
const pct = (x) => `${Math.round(100 * x)}%`;
const one = (x) => (Math.round(x * 10) / 10).toString();
/** `title`: in a few words, `to`: the page of the control room that shows it. */
const finding = (rank, size, text, title, to, more = {}) => ({ weight: rank + Math.min(0.99, Math.max(0, size)), text, title, to, ...more });
const model = (phone) => phone.replace(/^likely /, '').split(/, (?:iOS|iPadOS|Android|macOS|Windows|Linux)/)[0];
/** A rule's answer: whether it had enough to judge anything, and what it found. */
const answer = () => ({ judged: false, findings: [] });

/** A phone with seconds under 30 fps, or whose HQ explosion runs under it. `where`: 'battles' | 'the hangar'. */
export function floorRule(records, where, limit = UNDER_SHARE) {
  const out = answer();
  for (const p of byPhone(records)) {
    const u = p.under30;
    if (u && u.records >= MIN_PHONE_RECORDS && u.of >= MIN_PHONE_SECS) {
      out.judged = true;
      const share = u.n / u.of;
      if (share > limit) out.findings.push(finding(7, share, `${p.phone}: under ${FLOOR_FPS} fps in ${pct(share)} of the seconds of ${where}, ${Math.round(u.n)} of ${Math.round(u.of)} s, ${u.records} records.`, `Slow on the ${model(p.phone)}`, '#speed', { phone: p.phone }));
    }
    if (p.booms >= MIN_EXPLOSIONS) {
      out.judged = true;
      if (p.boom < UNDER_FPS) out.findings.push(finding(6, 1 - p.boom / UNDER_FPS, `${p.phone}: a mean of ${one(p.boom)} fps while an HQ blows up (${p.booms} explosions).`, `Slow explosions on the ${model(p.phone)}`, '#speed', { phone: p.phone }));
    }
  }
  return out;
}

/**
 * A phone that got slower after a new version. The newest versions that together hold MIN_SIDE_RECORDS records against the ones before
 * them that do; the same phone, and in battles the same level.
 */
export function slowerRule(records, where, seen = firstSeen(records), limit = DROP_FPS) {
  const out = answer();
  const groups = new Map();
  for (const r of records) { const k = r.level ?? ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  for (const [level, list] of groups) {
    for (const p of byPhone(list, seen)) {
      const versions = p.versions.filter((v) => v.fps !== null);
      const take = (from) => {
        const got = [], names = [];
        let i = from;
        for (; i >= 0 && got.length < MIN_SIDE_RECORDS; i--) { got.push(...versions[i].records.filter((r) => Number.isFinite(r.speed?.fps))); names.unshift(versions[i].v); }
        return { got, names, rest: i };
      };
      const after = take(versions.length - 1), before = take(after.rest);
      if (after.got.length < MIN_SIDE_RECORDS || before.got.length < MIN_SIDE_RECORDS) continue;
      out.judged = true;
      const a = summary(after.got).fps, b = summary(before.got).fps;
      if (b - a >= limit) {
        out.findings.push(finding(5, (b - a) / b, `${p.phone}: slower since version ${after.names[0]}, a mean of ${one(a)} fps in ${where}${level ? ` on ${level}` : ''} against ${one(b)} before (${after.got.length} records against ${before.got.length}).`, `Slower on the ${model(p.phone)}`, '#speed', { phone: p.phone, level }));
      }
    }
  }
  return out;
}

export function quitRule(r) {
  const out = answer();
  if (r.total < MIN_QUIT_MATCHES) return out;
  out.judged = true;
  const n = (r.reasons.left ?? 0) + (r.reasons.abandoned ?? 0), share = n / r.total;
  if (share >= QUIT_SHARE) out.findings.push(finding(4, share, `${pct(share)} of the matches were not played to the end: ${n} of ${r.total} were left.`, 'Many battles are left early', '#battles/all?how=left'));
  return out;
}

export function sideRule(r, limit = SIDE_SHARE) {
  const out = answer();
  for (const [level, l] of Object.entries(r.winsByLevel)) {
    if (l.decided < MIN_DECIDED) continue;
    out.judged = true;
    const side = l.sides[0] >= l.sides[1] ? 0 : 1, share = l.sides[side] / l.decided;
    if (share >= limit) out.findings.push(finding(3, share, `On ${level} side ${side + 1} wins ${pct(share)} of the matches with a winner (${l.sides[side]} of ${l.decided}).`, `${level} is not fair`, `#battles?level=${level}`));
  }
  return out;
}

export function timeRule(r, limit = TIME_SHARE) {
  const out = answer();
  const time = r.reasons.damage ?? 0, done = time + (r.reasons.base ?? 0) + (r.reasons.draw ?? 0);
  if (done < MIN_TIMED_MATCHES) return out;
  out.judged = true;
  if (time / done >= limit) out.findings.push(finding(2.5, time / done, `Most matches end on time, not with an HQ: ${time} of ${done} fought to the end (${pct(time / done)}).`, 'Most battles run out of time', '#battles/all?how=time'));
  return out;
}

export function rareRule(r, limit = RARE_SHARE) {
  const out = answer();
  for (const u of r.units) {
    if (u.sides < MIN_UNIT_SIDES) continue;
    out.judged = true;
    const share = u.sidesBought / u.sides;
    if (share < limit) out.findings.push(finding(1, 1 - share, `The ${u.name} is hardly bought: by ${u.sidesBought} of ${u.sides} sides (${pct(share)}, ${u.matches} matches). A side takes only 6 kinds into a battle.`, `The ${u.name} is hardly bought`, `#balance?unit=${u.kind}`));
  }
  return out;
}

export function lossRule(r, limit = LOSS_MARGIN) {
  const out = answer();
  const all = r.units.reduce((a, u) => ({ lost: a.lost + u.lost, of: a.of + u.boughtKnownLost }), { lost: 0, of: 0 });
  for (const u of r.units) {
    const rest = all.of - u.boughtKnownLost;
    if (u.boughtKnownLost < MIN_LOSS_BOUGHT || u.sidesBought < MIN_LOSS_SIDES || rest < MIN_LOSS_BOUGHT) continue;
    out.judged = true;
    const share = u.lost / u.boughtKnownLost, others = (all.lost - u.lost) / rest;
    if (share - others >= limit) out.findings.push(finding(2, share - others, `The ${u.name} is lost far more often than the rest: ${pct(share)} of those bought (${u.lost} of ${u.boughtKnownLost}, ${u.lostMatches} matches) against ${pct(others)}.`, `The ${u.name} is often lost`, `#balance?unit=${u.kind}`));
  }
  return out;
}

/**
 * {found: [{title, text, to, weight}], lines: their sentences, at most SHOWN, the worst first; unjudged: what there was too little of; judged: whether any rule could say anything}.
 * `matches`: insights() of the filtered games, or null when they could not be read; `battles` and `hangar`: the filtered speed records, or
 * null; `seen`: firstSeen of all records, not only the filtered ones.
 */
export function standOut({ matches = null, battles = null, hangar = null, seen }) {
  const findings = [], unjudged = [];
  let judged = false;
  const say = (what, rules) => {
    for (const x of rules) { judged ||= x.judged; findings.push(...x.findings); }
    if (rules.every((x) => !x.judged)) unjudged.push(what);
  };
  for (const [records, where, name] of [[battles, 'battles', 'battle speed'], [hangar, 'the hangar', 'hangar speed']]) {
    if (!records) { unjudged.push(`${name} (could not be read)`); continue; }
    say(`speed under ${FLOOR_FPS} fps in ${where} (${records.length} records; a phone needs ${MIN_PHONE_RECORDS})`, [floorRule(records, where)]);
    say(`slower after a new version in ${where} (a phone needs ${MIN_SIDE_RECORDS} records on each side)`, [slowerRule(records, where, seen)]);
  }
  if (!matches) unjudged.push('matches (could not be read)');
  else {
    say(`matches left early (${matches.total} matches; needs ${MIN_QUIT_MATCHES})`, [quitRule(matches)]);
    say(`how matches end (needs ${MIN_TIMED_MATCHES} fought to the end)`, [timeRule(matches)]);
    say(`one side winning more (needs ${MIN_DECIDED} matches with a winner on a level)`, [sideRule(matches)]);
    say(`units (need ${MIN_UNIT_SIDES} sides or ${MIN_LOSS_BOUGHT} bought)`, [rareRule(matches), lossRule(matches)]);
  }
  const found = findings.sort((a, b) => b.weight - a.weight).slice(0, SHOWN);
  return { found, lines: found.map((f) => f.text), unjudged, judged };
}
