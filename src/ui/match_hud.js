// The match HUD over the canvas (style.css #match-hud, #match-end), driven by plain data so
// the sandbox and the online game (which reads the server's snapshots) use it alike:
//   - top centre: the clock (a small stopwatch drawn as SVG, never the emoji, then "m:ss")
//     counting down from RULES.matchTime (10:00) and the points row under it: your end on the
//     left in your side's colour, the enemy's on the right. In the middle one mark per capture
//     point (match.points / match.capture): the big point (the Podium) larger in the centre,
//     the small ones either side, the one on your side of the island (west for side 0) on your
//     end (markOrder). A mark is filled with its holder's colour, and a ring around it runs
//     clockwise as far as its bar's progress in the colour of the side it leans to. Either
//     side of the marks a score meter (src/sim/score.js): yours left, the enemy's right, each
//     filling towards the marks as its score climbs to RULES.scoreTarget; the one that runs
//     (its side holds 2 of the 3 points) breathes (CSS only), and that side's label turns into
//     a pill in its colour. On a level with one point there is one mark and no meters, and the
//     label pill marks the point's holder. Each label always carries a line in its side's
//     colour, so you can tell which colour is yours before anyone captures (fixed widths:
//     nothing shifts as the marks change). The top corners stay free (debug gear left,
//     frame-rate line right).
//   - the force count (ui/force_count.js) between each label and its meter: a pip per tank,
//     dimmed when lost; fed by update's `units` (the live tanks), skipped without them.
//   - the match's moments (ui/moments.js, task 08) in their own layer (#match-moments, so the
//     HUD's box, an edge-marker keep-out, never changes): the opening banner in the upper
//     middle (your team and side in your colour, the goal under it) and the turn line under
//     the HUD, which fades by CSS alone (a restart swaps two identical keyframes, data-run a/b).
//     Neither catches a tap. syncMatchHud (play_overlay.js) hides the layer with the HUD.
//   - the end screen once there is a result: "You win" / "You lose" / "Draw", the reason in
//     plain words, the statistics (you against the enemy: the score meters with three points,
//     tanks destroyed, hit rate, time on points; left out without them), and [Rematch] (calls onRematch). The card appears
//     END_DELAY_MS after the result (a timer, since frames stop once the smoke is gone), so it
//     follows the last blast instead of covering it; [Rematch] is armed REMATCH_ARM_MS after
//     the card appears (it fades in meanwhile), so a thumb still tapping orders when the
//     result comes does not wipe the battlefield before anyone has read it.
// The DOM is written only when a shown value changes, never every frame, and a frame
// allocates nothing (no strings unless the shown second changes). The pure helpers below
// (formatClock, pointMarkInto, markOrder, meterInto, resultTitle, reasonText, rematchArmed) have Node tests; the DOM
// is made only by createMatchHud.

import { RULES } from '../sim/rules.js';
import { SIDE_COLOR } from './sides.js';
import { createForceCount } from './force_count.js';
import { createMoments, openingText, endStats, TEXTS } from './moments.js';
import { scoringSide } from '../sim/score.js';

const TIME_SLACK = 1e-6; // as capture.js: the float sum of the steps may fall this short of matchTime
const LAST_MINUTE = 60; // seconds left from which the clock is drawn warm
export const REMATCH_ARM_MS = 700; // [Rematch] ignores taps this long after the end card appears
export const END_DELAY_MS = 1200; // the end card appears this long after the result (a destroyed tank's fireball lasts up to 0.8 s)
const CLOCK_ICON = '<svg class="match-clock-icon" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="7" cy="8" r="5"/><path d="M7 8V5.4M5.4 1.4h3.2M7 1.4V3M11.1 3.5l.9-.9"/></svg>';

/** Whether [Rematch] takes a tap at `now` (ms) for an end card shown at `shownAt` (ms; null: not shown). */
export function rematchArmed(shownAt, now, delay = REMATCH_ARM_MS) {
  return shownAt !== null && Number.isFinite(shownAt) && now - shownAt >= delay;
}

/** Whole seconds shown on the clock for `seconds` left (as formatClock rounds). */
function clockSeconds(seconds) {
  return Math.max(0, Math.ceil((Number.isFinite(seconds) ? seconds : 0) - TIME_SLACK));
}

/** Seconds left of a match at match time `time` (never below 0). */
export function timeLeft(time, matchTime = RULES.matchTime) {
  return Math.max(0, matchTime - (Number.isFinite(time) ? time : 0));
}

/** "m:ss" of `seconds` left, rounded up (10:00 at the start, 0:00 only at the end). */
export function formatClock(seconds) {
  const s = clockSeconds(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * One point's mark from `side`'s view, into `out` (nothing allocated each frame): `holder`
 * 'you' | 'enemy' | null (its owner), `lean` the side its bar leans to (null at 0) and `fill`
 * how far (0 to 1).
 */
export function pointMarkInto(bar, side, out) {
  const p = Number.isFinite(bar?.progress) ? Math.max(-1, Math.min(1, bar.progress)) : 0;
  const mine = side === 1 ? -p : p; // progress +1 is all side 0
  const owner = bar?.owner;
  out.holder = owner === 0 || owner === 1 ? (owner === side ? 'you' : 'enemy') : null;
  out.lean = mine > 0 ? 'you' : mine < 0 ? 'enemy' : null;
  out.fill = Math.abs(mine);
  return out;
}

/**
 * The order of the marks left to right for `side`: indices into `points` (big, north, south),
 * the big point in the middle and the small point on your side of the island on your end:
 * side 0 plays from the west bay, so its west (lower x) small point goes left; side 1 the
 * other way round. One point: [0].
 */
export function markOrder(points, side) {
  if (!points || points.length < 3) return points && points.length ? [0] : [];
  const west = points[1].x <= points[2].x ? 1 : 2, east = 3 - west;
  return side === 1 ? [east, 0, west] : [west, 0, east];
}

/**
 * The score meters from `side`'s view, into `out`: `yours` and `theirs` (shares of
 * RULES.scoreTarget, 0 to 1) and `running` 'you' | 'enemy' | null (the side holding 2 points).
 */
export function meterInto(score, capture, side, out) {
  const s0 = Number.isFinite(score?.[0]) ? score[0] : 0, s1 = Number.isFinite(score?.[1]) ? score[1] : 0;
  const share = (v) => Math.max(0, Math.min(1, v / RULES.scoreTarget));
  out.yours = share(side === 1 ? s1 : s0);
  out.theirs = share(side === 1 ? s0 : s1);
  const runs = Array.isArray(capture) ? scoringSide(capture) : null;
  out.running = runs === null ? null : runs === side ? 'you' : 'enemy';
  return out;
}

/** "You win", "You lose" or "Draw" for match.result {winner, reason} seen by `side`. */
export function resultTitle(result, side) {
  if (!result) return '';
  if (result.winner !== 0 && result.winner !== 1) return 'Draw';
  return result.winner === side ? 'You win' : 'You lose';
}

/** The reason of a result in plain words, from `side`'s view; `time` tells the two draws apart. */
export function reasonText(result, side, time, matchTime = RULES.matchTime) {
  if (!result) return '';
  const won = result.winner === side;
  switch (result.reason) {
    case 'eliminated':
      return won ? 'Every enemy tank is destroyed.' : 'All your tanks are destroyed.';
    case 'points':
      if (time >= matchTime - TIME_SLACK) return won ? 'Time ran out with your score ahead.' : 'Time ran out with the enemy’s score ahead.';
      return won ? 'Your score filled: you held 2 of the 3 points long enough.' : 'The enemy’s score filled: they held 2 of the 3 points long enough.';
    case 'plateau': // a level with a single point
      return won ? 'Time ran out with you holding the point.' : 'Time ran out with the enemy holding the point.';
    case 'health':
      return won
        ? 'Time ran out with level scores, and your tanks had more health left.'
        : 'Time ran out with level scores, and the enemy’s tanks had more health left.';
    case 'draw':
      return time >= matchTime - TIME_SLACK
        ? 'Time ran out with level scores and equal health on both sides.'
        : 'The last tanks of both sides were destroyed at the same moment.';
    default:
      return 'The match is over.';
  }
}

/**
 * @param {{onRematch?: () => void}} [opts]
 * @returns {{element: HTMLElement, endElement: HTMLElement, momentsElement: HTMLElement,
 *   update({time, points, capture, score, side, result, units, stats}): void}}
 */
export function createMatchHud({ onRematch } = {}) {
  const element = document.createElement('div');
  element.id = 'match-hud';
  element.setAttribute('aria-live', 'off');
  element.innerHTML = `
    <div class="match-clock" role="timer" aria-label="Time left">${CLOCK_ICON}<span class="match-time">10:00</span></div>
    <div class="match-points" aria-label="Points">
      <span class="points-label points-you">You</span>
      <span class="score-meter score-you" aria-label="Your score"><span class="score-fill"></span></span>
      <span class="point-marks"><span class="point-mark point-small"></span><span class="point-mark point-big"></span><span class="point-mark point-small"></span></span>
      <span class="score-meter score-enemy" aria-label="Enemy score"><span class="score-fill"></span></span>
      <span class="points-label points-enemy">Enemy</span>
    </div>`;
  const end = document.createElement('div');
  end.id = 'match-end';
  end.hidden = true;
  end.setAttribute('role', 'dialog');
  end.setAttribute('aria-label', 'Match result');
  end.innerHTML = `
    <div class="match-end-card">
      <h2 class="match-end-title"></h2>
      <p class="match-end-reason"></p>
      <table class="match-end-stats" hidden>
        <thead><tr><th class="stats-you" scope="col"></th><th></th><th class="stats-enemy" scope="col"></th></tr></thead>
        <tbody></tbody>
      </table>
      <button type="button" class="match-end-rematch">Rematch</button>
    </div>`;
  const $ = (root, c) => root.querySelector(c);
  const clock = $(element, '.match-clock'), clockText = $(element, '.match-time');
  const row = $(element, '.match-points');
  const meterYou = $(element, '.score-you'), meterEnemy = $(element, '.score-enemy');
  const fillYou = $(meterYou, '.score-fill'), fillEnemy = $(meterEnemy, '.score-fill');
  const marks = [...element.querySelectorAll('.point-mark')]; // left, centre, right
  const labelYou = $(element, '.points-you'), labelEnemy = $(element, '.points-enemy');
  const title = $(end, '.match-end-title'), reason = $(end, '.match-end-reason');
  const table = $(end, '.match-end-stats'), tableBody = $(table, 'tbody');
  $(table, '.stats-you').textContent = TEXTS.stats.you;
  $(table, '.stats-enemy').textContent = TEXTS.stats.enemy;
  const moments = document.createElement('div');
  moments.id = 'match-moments';
  moments.innerHTML = `
    <div class="match-banner" role="status"><div class="match-banner-name"></div><div class="match-banner-goal"></div></div>
    <div class="match-line" role="status"></div>`;
  const banner = $(moments, '.match-banner'), bannerName = $(moments, '.match-banner-name'), bannerGoal = $(moments, '.match-banner-goal');
  const line = $(moments, '.match-line');
  const model = createMoments();
  let endTimer = 0; // the pending appearance of the end card
  const force = createForceCount();
  labelYou.after(force.you);
  labelEnemy.before(force.enemy);
  let shownAt = null; // performance.now() when the end card last appeared
  $(end, '.match-end-rematch').addEventListener('click', () => {
    if (!rematchArmed(shownAt, performance.now())) return;
    if (onRematch) onRematch();
  });
  document.body.appendChild(element);
  document.body.appendChild(moments);
  document.body.appendChild(end);

  const shown = { hasResult: false, winner: null, reason: null, resultSide: -1, stats: null, lineSeq: 0 }; // the values on screen, so only changes touch the DOM
  const _mark = { holder: null, lean: null, fill: 0 };
  const _meter = { yours: 0, theirs: 0, running: null };
  const markShown = marks.map(() => ({ point: -2, holder: undefined, lean: undefined, fill: -1 })); // per mark, what it shows
  let order = [], orderPoints = null, orderSide = -1;
  const set = (key, value, write) => { if (shown[key] !== value) { shown[key] = value; write(value); } };

  return {
    element,
    endElement: end,
    momentsElement: moments,
    /** The moments model's last state (for checks: tanky.moments). */
    get moments() { return model.state; },
    update({ time = 0, points = null, capture = null, score = null, side = 0, result = null, units = null, stats = null } = {}) {
      if (units) force.update(units, side);
      const left = timeLeft(time);
      set('clock', clockSeconds(left), () => { clockText.textContent = formatClock(left); });
      set('warm', left <= LAST_MINUTE && !result, (v) => clock.classList.toggle('match-clock-late', v));
      set('side', side, (v) => {
        element.style.setProperty('--you', SIDE_COLOR[v === 1 ? 1 : 0]);
        element.style.setProperty('--enemy', SIDE_COLOR[v === 1 ? 0 : 1]);
        moments.style.setProperty('--you', SIDE_COLOR[v === 1 ? 1 : 0]);
        end.style.setProperty('--you', SIDE_COLOR[v === 1 ? 1 : 0]); // the statistics' column marks
        end.style.setProperty('--enemy', SIDE_COLOR[v === 1 ? 0 : 1]);
      });
      const nPoints = Array.isArray(points) ? points.length : Array.isArray(capture) ? capture.length : 0;
      set('goalSide', (side === 1 ? 10 : 0) + nPoints, () => { // a number key: nothing allocated per frame
        const o = openingText(side === 1 ? 1 : 0, nPoints);
        bannerName.textContent = o.name;
        bannerGoal.textContent = o.goal;
      });
      const m = model.update(time, capture, side, result);
      set('banner', m.banner, (v) => banner.classList.toggle('on', v));
      if (m.seq !== shown.lineSeq) {
        shown.lineSeq = m.seq;
        line.textContent = TEXTS.lines[m.line];
        line.dataset.run = line.dataset.run === 'a' ? 'b' : 'a'; // restarts the fade
      }
      set('lineOn', m.line !== null, (v) => line.classList.toggle('on', v));
      // The marks: which point each shows (only when the points or the side change), then each
      // mark's holder, lean and fill in whole per-mille steps (the DOM changes only on a change).
      if (points !== orderPoints || side !== orderSide) {
        orderPoints = points; orderSide = side;
        order = markOrder(points ?? (Array.isArray(capture) ? capture.map(() => null) : []), side);
        if (order.length === 1) order = [-1, 0, -1];
      }
      for (let k = 0; k < marks.length; k++) {
        const i = k < order.length ? order[k] : -1;
        const ms = markShown[k], el = marks[k];
        if (ms.point !== i) { ms.point = i; el.hidden = i < 0; ms.holder = undefined; ms.lean = undefined; ms.fill = -1; }
        if (i < 0) continue;
        const m = pointMarkInto(Array.isArray(capture) ? capture[i] : null, side, _mark);
        if (m.holder !== ms.holder) { ms.holder = m.holder; el.dataset.holder = m.holder ?? ''; }
        if (m.lean !== ms.lean) { ms.lean = m.lean; el.dataset.lean = m.lean ?? ''; }
        const fill = Math.round(m.fill * 1000);
        if (fill !== ms.fill) { ms.fill = fill; el.style.setProperty('--fill', fill / 1000); }
      }
      const three = nPoints >= 3;
      set('three', three, (v) => { row.classList.toggle('points-one', !v); meterYou.hidden = !v; meterEnemy.hidden = !v; });
      const meter = meterInto(score, capture, side, _meter);
      set('yours', Math.round(meter.yours * 1000), (v) => { fillYou.style.transform = `scaleX(${v / 1000})`; });
      set('theirs', Math.round(meter.theirs * 1000), (v) => { fillEnemy.style.transform = `scaleX(${v / 1000})`; });
      // The label pill: the side whose meter runs; with one point, the point's holder.
      const pill = three ? meter.running : (Array.isArray(capture) && capture[0] ? pointMarkInto(capture[0], side, _mark).holder : null);
      set('pill', pill, (v) => {
        labelYou.classList.toggle('points-held', v === 'you');
        labelEnemy.classList.toggle('points-held', v === 'enemy');
        meterYou.classList.toggle('score-running', v === 'you' && three);
        meterEnemy.classList.toggle('score-running', v === 'enemy' && three);
      });
      // The result by its fields, not its identity (an online client gets a new object with every
      // snapshot); its time stops with it, so winner, reason and side say what is shown.
      const has = !!result, winner = has ? result.winner : null, why = has ? result.reason : null;
      if (has !== shown.hasResult || winner !== shown.winner || why !== shown.reason || side !== shown.resultSide || stats !== shown.stats) {
        shown.hasResult = has; shown.winner = winner; shown.reason = why; shown.resultSide = side; shown.stats = stats;
        if (!result) {
          clearTimeout(endTimer); endTimer = 0;
          shownAt = null;
          end.hidden = true;
        } else if (end.hidden && !endTimer) {
          // shown a moment after the result; armed REMATCH_ARM_MS after that (a side switch does not re-arm)
          endTimer = setTimeout(() => { endTimer = 0; end.hidden = false; shownAt = performance.now(); }, END_DELAY_MS);
        }
        if (result) {
          title.textContent = resultTitle(result, side);
          reason.textContent = reasonText(result, side, time);
          end.dataset.outcome = result.winner === side ? 'win' : result.winner === 0 || result.winner === 1 ? 'lose' : 'draw';
          const rows = endStats(stats, side, three ? score : null);
          table.hidden = !rows;
          tableBody.replaceChildren(...(rows ?? []).map((r) => {
            const tr = document.createElement('tr');
            for (const [cls, text] of [['stats-you', r.you], ['stats-label', r.label], ['stats-enemy', r.enemy]]) {
              const td = document.createElement('td');
              td.className = cls;
              td.textContent = text;
              tr.appendChild(td);
            }
            return tr;
          }));
        }
      }
    },
  };
}
