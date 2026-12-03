// The match HUD over the canvas (style.css #match-hud, #match-end), driven by plain data so
// the sandbox and the online game (which reads the server's snapshots) use it alike:
//   - top centre: the clock "⏱ m:ss" counting down from RULES.matchTime (10:00) and the
//     plateau bar under it: your end on the left in your side's colour, the enemy's on the
//     right, filled from the middle towards the side the bar leans to (match.capture
//     progress); the holder's label turns into a pill in its colour while it holds the
//     plateau (fixed widths: nothing shifts as the bar changes). The top
//     corners stay free (debug gear left, frame-rate line right).
//   - the end screen once there is a result: "You win" / "You lose" / "Draw", the reason in
//     plain words, and [Rematch] (calls onRematch).
// The DOM is written only when a shown value changes, never every frame. The pure helpers
// below (formatClock, plateauBar, resultTitle, reasonText) have Node tests; the DOM is made
// only by createMatchHud.

import { RULES } from '../sim/rules.js';
import { SIDE_COLOR } from './sides.js';

const TIME_SLACK = 1e-6; // as capture.js: the float sum of the steps may fall this short of matchTime
const LAST_MINUTE = 60; // seconds left from which the clock is drawn warm

/** Seconds left of a match at match time `time` (never below 0). */
export function timeLeft(time, matchTime = RULES.matchTime) {
  return Math.max(0, matchTime - (Number.isFinite(time) ? time : 0));
}

/** "m:ss" of `seconds` left, rounded up (10:00 at the start, 0:00 only at the end). */
export function formatClock(seconds) {
  const s = Math.max(0, Math.ceil((Number.isFinite(seconds) ? seconds : 0) - TIME_SLACK));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The plateau bar from `side`'s view: {yours, theirs} (0 to 1, at most one above 0) and
 * `holder`: 'you', 'enemy' or null.
 */
export function plateauBar(capture, side) {
  const p = Number.isFinite(capture?.progress) ? Math.max(-1, Math.min(1, capture.progress)) : 0;
  const mine = side === 1 ? -p : p; // progress +1 is all side 0
  const owner = capture?.owner;
  const holder = owner === 0 || owner === 1 ? (owner === side ? 'you' : 'enemy') : null;
  return { yours: Math.max(0, mine), theirs: Math.max(0, -mine), holder };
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
 * @returns {{element: HTMLElement, update({time, capture, side, result}): void}}
 */
export function createMatchHud({ onRematch } = {}) {
  const element = document.createElement('div');
  element.id = 'match-hud';
  element.setAttribute('aria-live', 'off');
  element.innerHTML = `
    <div class="match-clock" role="timer" aria-label="Time left"><span aria-hidden="true">⏱</span> <span class="match-time">10:00</span></div>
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
  $(end, '.match-end-rematch').addEventListener('click', () => { if (onRematch) onRematch(); });
  document.body.appendChild(element);
  document.body.appendChild(end);

  const shown = {}; // the values on screen, so only changes touch the DOM
  const set = (key, value, write) => { if (shown[key] !== value) { shown[key] = value; write(value); } };

  return {
    element,
    endElement: end,
    update({ time = 0, capture = null, side = 0, result = null } = {}) {
      const left = timeLeft(time);
      set('clock', formatClock(left), (v) => { clockText.textContent = v; });
      set('warm', left <= LAST_MINUTE && !result, (v) => clock.classList.toggle('match-clock-late', v));
      set('side', side, (v) => {
        element.style.setProperty('--you', SIDE_COLOR[v === 1 ? 1 : 0]);
        element.style.setProperty('--enemy', SIDE_COLOR[v === 1 ? 0 : 1]);
      });
      const bar = plateauBar(capture, side);
      // Whole per-mille steps: the bar moves smoothly, the DOM changes at most 1000 times a fill.
      set('yours', Math.round(bar.yours * 1000), (v) => { fillYou.style.transform = `scaleX(${v / 1000})`; });
      set('theirs', Math.round(bar.theirs * 1000), (v) => { fillEnemy.style.transform = `scaleX(${v / 1000})`; });
      set('holder', bar.holder, (v) => {
        labelYou.classList.toggle('plateau-held', v === 'you');
        labelEnemy.classList.toggle('plateau-held', v === 'enemy');
      });
      const key = result ? `${result.winner}|${result.reason}|${side}|${time >= RULES.matchTime - TIME_SLACK}` : '';
      set('result', key, () => {
        end.hidden = !result;
        if (!result) return;
        title.textContent = resultTitle(result, side);
        reason.textContent = reasonText(result, side, time);
        end.dataset.outcome = result.winner === side ? 'win' : result.winner === 0 || result.winner === 1 ? 'lose' : 'draw';
      });
    },
  };
}
