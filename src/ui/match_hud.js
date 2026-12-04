// The match HUD over the canvas (style.css #match-hud, #match-end), driven by plain data so
// the sandbox and the online game (which reads the server's snapshots) use it alike:
//   - top centre: the clock (a small stopwatch drawn as SVG, never the emoji, then "m:ss")
//     counting down from RULES.matchTime (10:00) and the plateau bar under it: your end on
//     the left in your side's colour, the enemy's on the right, filled from the middle
//     towards the side the bar leans to (match.capture progress). Each label always carries
//     a line in its side's colour, so you can tell which colour is yours before anyone
//     captures; the holder's label turns into a pill in its colour while it holds the
//     plateau (fixed widths: nothing shifts as the bar changes). The top corners stay free
//     (debug gear left, frame-rate line right).
//   - the force count (ui/force_count.js) between each label and its end of the bar: a pip per
//     tank, dimmed when lost; fed by update's `units` (the live tanks), skipped without them.
//   - the end screen once there is a result: "You win" / "You lose" / "Draw", the reason in
//     plain words, and [Rematch] (calls onRematch). The button is armed REMATCH_ARM_MS after
//     the card appears (it fades in meanwhile), so a thumb still tapping orders when the
//     result comes does not wipe the battlefield before anyone has read it.
// The DOM is written only when a shown value changes, never every frame, and a frame
// allocates nothing (no strings unless the shown second changes). The pure helpers below
// (formatClock, plateauBar, resultTitle, reasonText, rematchArmed) have Node tests; the DOM
// is made only by createMatchHud.

import { RULES } from '../sim/rules.js';
import { SIDE_COLOR } from './sides.js';
import { createForceCount } from './force_count.js';

const TIME_SLACK = 1e-6; // as capture.js: the float sum of the steps may fall this short of matchTime
const LAST_MINUTE = 60; // seconds left from which the clock is drawn warm
export const REMATCH_ARM_MS = 700; // [Rematch] ignores taps this long after the end card appears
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
 * The plateau bar from `side`'s view: {yours, theirs} (0 to 1, at most one above 0) and
 * `holder`: 'you', 'enemy' or null.
 */
export function plateauBar(capture, side) {
  return plateauBarInto(capture, side, { yours: 0, theirs: 0, holder: null });
}

/** As plateauBar, written into `out` (nothing allocated each frame). */
export function plateauBarInto(capture, side, out) {
  const p = Number.isFinite(capture?.progress) ? Math.max(-1, Math.min(1, capture.progress)) : 0;
  const mine = side === 1 ? -p : p; // progress +1 is all side 0
  const owner = capture?.owner;
  out.yours = Math.max(0, mine);
  out.theirs = Math.max(0, -mine);
  out.holder = owner === 0 || owner === 1 ? (owner === side ? 'you' : 'enemy') : null;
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
    case 'plateau':
      return won ? 'Time ran out with you holding the plateau.' : 'Time ran out with the enemy holding the plateau.';
    case 'health':
      return won
        ? 'Time ran out with nobody holding the plateau, and your tanks had more health left.'
        : 'Time ran out with nobody holding the plateau, and the enemy’s tanks had more health left.';
    case 'draw':
      return time >= matchTime - TIME_SLACK
        ? 'Time ran out with nobody holding the plateau and equal health on both sides.'
        : 'The last tanks of both sides were destroyed at the same moment.';
    default:
      return 'The match is over.';
  }
}

/**
 * @param {{onRematch?: () => void}} [opts]
 * @returns {{element: HTMLElement, update({time, capture, side, result, units}): void}}
 */
export function createMatchHud({ onRematch } = {}) {
  const element = document.createElement('div');
  element.id = 'match-hud';
  element.setAttribute('aria-live', 'off');
  element.innerHTML = `
    <div class="match-clock" role="timer" aria-label="Time left">${CLOCK_ICON}<span class="match-time">10:00</span></div>
    <div class="match-plateau" aria-label="Plateau">
      <span class="plateau-label plateau-you">You</span>
      <span class="plateau-bar"><span class="plateau-fill plateau-fill-you"></span><span class="plateau-fill plateau-fill-enemy"></span><span class="plateau-mid"></span></span>
      <span class="plateau-label plateau-enemy">Enemy</span>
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
      <button type="button" class="match-end-rematch">Rematch</button>
    </div>`;
  const $ = (root, c) => root.querySelector(c);
  const clock = $(element, '.match-clock'), clockText = $(element, '.match-time');
  const fillYou = $(element, '.plateau-fill-you'), fillEnemy = $(element, '.plateau-fill-enemy');
  const labelYou = $(element, '.plateau-you'), labelEnemy = $(element, '.plateau-enemy');
  const title = $(end, '.match-end-title'), reason = $(end, '.match-end-reason');
  const force = createForceCount();
  labelYou.after(force.you);
  labelEnemy.before(force.enemy);
  let shownAt = null; // performance.now() when the end card last appeared
  $(end, '.match-end-rematch').addEventListener('click', () => {
    if (!rematchArmed(shownAt, performance.now())) return;
    if (onRematch) onRematch();
  });
  document.body.appendChild(element);
  document.body.appendChild(end);

  const shown = { hasResult: false, winner: null, reason: null, resultSide: -1 }; // the values on screen, so only changes touch the DOM
  const _bar = { yours: 0, theirs: 0, holder: null };
  const set = (key, value, write) => { if (shown[key] !== value) { shown[key] = value; write(value); } };

  return {
    element,
    endElement: end,
    update({ time = 0, capture = null, side = 0, result = null, units = null } = {}) {
      if (units) force.update(units, side);
      const left = timeLeft(time);
      set('clock', clockSeconds(left), () => { clockText.textContent = formatClock(left); });
      set('warm', left <= LAST_MINUTE && !result, (v) => clock.classList.toggle('match-clock-late', v));
      set('side', side, (v) => {
        element.style.setProperty('--you', SIDE_COLOR[v === 1 ? 1 : 0]);
        element.style.setProperty('--enemy', SIDE_COLOR[v === 1 ? 0 : 1]);
      });
      const bar = plateauBarInto(capture, side, _bar);
      // Whole per-mille steps: the bar moves smoothly, the DOM changes at most 1000 times a fill.
      set('yours', Math.round(bar.yours * 1000), (v) => { fillYou.style.transform = `scaleX(${v / 1000})`; });
      set('theirs', Math.round(bar.theirs * 1000), (v) => { fillEnemy.style.transform = `scaleX(${v / 1000})`; });
      set('holder', bar.holder, (v) => {
        labelYou.classList.toggle('plateau-held', v === 'you');
        labelEnemy.classList.toggle('plateau-held', v === 'enemy');
      });
      // The result by its fields, not its identity (an online client gets a new object with every
      // snapshot); its time stops with it, so winner, reason and side say what is shown.
      const has = !!result, winner = has ? result.winner : null, why = has ? result.reason : null;
      if (has !== shown.hasResult || winner !== shown.winner || why !== shown.reason || side !== shown.resultSide) {
        shown.hasResult = has; shown.winner = winner; shown.reason = why; shown.resultSide = side;
        if (result && end.hidden) shownAt = performance.now(); // armed later; a side switch does not re-arm
        if (!result) shownAt = null;
        end.hidden = !result;
        if (result) {
          title.textContent = resultTitle(result, side);
          reason.textContent = reasonText(result, side, time);
          end.dataset.outcome = result.winner === side ? 'win' : result.winner === 0 || result.winner === 1 ? 'lose' : 'draw';
        }
      }
    },
  };
}
