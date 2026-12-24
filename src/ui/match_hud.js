// The match HUD over the canvas (style.css #match-hud, #match-end), driven by plain data so
// the sandbox and the online game (which reads the server's snapshots) use it alike:
//   - the top dock (issue #106, brand B): one steel plate flush with the top right corner of the screen, HUD_H high. Left to
//     right: your side (`.match-player`: the avatar and name of issue #109 online, from update's `players`; in the sandbox the
//     label "You" in your side's colour; under the name the score), your bar, the clock "m:ss" counting down from RULES.matchTime (10:00),
//     the enemy's bar and the enemy's side ("Enemy"). The bars are the HQ health meters (RULES.structure.hq.hp full; update's `hq` is
//     [hp0, hp1] from hqLeftInto; each fill hugs its side's end and shrinks towards it): the health of the whole base, a hit on a hall of the HQ too
//     (issue #385). Then the plate runs on under the money
//     (ui/buy_panel.js #money), which keeps its own module and is pinned by CSS over the plate's reserved right end (the menu
//     button, #menu-button, is its own dock at the top left), so this element's box (an edge-marker keep-out) never changes width.
//   - the score (issue #356, J08v): under each name the damage that side did (update's `score`, src/sim/result.js scoreOf), the number that decides on the
//     clock; whoever is ahead has it on a plate in his colour (none on a tie). It took the place of the force count's dots.
//   - the final phase (J08w; src/sim/final_phase.js), by the clock alone, so a page that comes back in it shows it too: `data-final` on the bar and on <html>: the
//     scores in the names' place, the clock on a red plate, in its last ten seconds larger and beating; `data-more` while the money is multiplied: room for the mark
//     in the money panel (buy_panel.js). update returns true when the bar's box changed: an edge-marker keep-out, measured again by the page.
//   - the match's moments (ui/moments.js, task 08; #492) in their own layer (#match-moments, so the HUD's box never changes): the opening banner in the upper middle
//     (the names, the goal), the banner of the final phase, and one line at a time centred under the dock. A line is one of the family of messages
//     (ui/messages.js): dark glass with a dot; an attack on your HQ on red, on another building with a red sign, and both are a tap of 44 px (update's `attacks`;
//     onAlert glides there). A change of lead (J08x, #356) has a look of its own, in the same place. A line hides by a timer too, when no frame comes any
//     more. `lineBox` is where it (or the final banner) stands, for the signs over the units (health_bars.js). syncMatchHud (play_overlay.js) hides the layer with the HUD.
//   - the end screen once there is a result (brand B, #108): "Match result · m:ss", "Victory" / "Defeat" /
//     "Stalemate", the reason in plain words, the statistics (a row per figure, you then the enemy: tanks
//     destroyed, tanks bought, hit rate; left out without them), and [Fight again] (calls
//     onRematch); behind it the battlefield, dimmed (#454). The card appears
//     after the HQ has gone up (battle_end.js endTimes, #355; a draw on the clock: END_DELAY_MS) when this page saw the match run, at once on a reconnect into an ended
//     match (a timer, since frames stop once the smoke is gone), so it follows the last blast instead of covering it; [Rematch] is armed REMATCH_ARM_MS after
//     the card appears (it fades in meanwhile), so a thumb still tapping orders when the
//     result comes does not wipe the battlefield before anyone has read it.
// The DOM is written only when a shown value changes, never every frame, and a frame
// allocates nothing (no strings unless the shown second changes). The pure helpers below
// (formatClock, resultTitle, reasonText, rematchArmed) have Node tests; the DOM
// is made only by createMatchHud.

import { RULES } from '../sim/rules.js';
import { SIDE_COLOR } from './sides.js';
import { inFinal, leaderOf, moneyFactor } from '../sim/final_phase.js';
import { createMoments, openingText, lineText, endStats, finalTexts, LINE_S, LEAD_SHOWN_S, TEXTS } from './moments.js';
import { createMessage } from './messages.js';
import { endTimes, fallAfter } from './battle_end.js';
import { cleanProfile, avatarUrl } from '../net/profile.js';
import { tickText } from './tick_text.js';

const TIME_SLACK = 1e-6; // as result.js: the float sum of the steps may fall this short of matchTime
const LAST_MINUTE = 60; // seconds left from which the clock is drawn warm
const LAST_SECONDS = 10; // seconds left from which the clock of the final phase beats
const NO_SCORE = [0, 0];
export const REMATCH_ARM_MS = 700; // [Rematch] ignores taps this long after the end card appears
export const END_DELAY_MS = 1200; // the end card appears this long after the result (a destroyed tank's fireball lasts up to 0.8 s)

export const LIVE_GAP_MS = 1500; // a longer gap since the last live frame is a reconnect or a frozen tab, not a match seen running

/**
 * The two slots' {name, avatar} (avatar a picture's URL or null) for the welcome's `players` ([side 0, side 1] {name, avatar}, issue
 * #109) seen by `side`: "You" and "Enemy" without them (the sandbox, before a welcome) or for a seat without a valid profile.
 */
export function playerLabels(players, side) {
  const mine = side === 1 ? 1 : 0;
  const slot = (p, fallback) => {
    const clean = cleanProfile(p);
    return clean ? { name: clean.name, avatar: avatarUrl(clean.avatar) } : { name: fallback, avatar: null };
  };
  return { you: slot(players?.[mine], TEXTS.stats.you), enemy: slot(players?.[1 - mine], TEXTS.stats.enemy) };
}

/**
 * Ms until the end card for `result` shows: after the HQ that goes up (battle_end.js), or END_DELAY_MS (the last blast) when none does, when this page drew
 * the match running (no result) at most LIVE_GAP_MS before `now`; else 0: a result there on arrival, after a dropped connection or after a tab that was frozen
 * has no blast to wait for. `lastLiveAt` null: never seen live.
 */
export function endCardDelay(lastLiveAt, now, result = null) {
  if (lastLiveAt === null || !Number.isFinite(lastLiveAt) || now - lastLiveAt >= LIVE_GAP_MS) return 0;
  return fallAfter(result) === null ? END_DELAY_MS : endTimes(result).card;
}

/** Whether [Rematch] takes a tap at `now` (ms) for an end card shown at `shownAt` (ms; null: not shown). */
export function rematchArmed(shownAt, now, delay = REMATCH_ARM_MS) {
  return shownAt !== null && Number.isFinite(shownAt) && now - shownAt >= delay;
}

/** Whole percent (0..100) of full hit points for `hp`; 100 without a number. */
const hqPercent = (hp) => (Number.isFinite(hp) ? Math.round(100 * Math.min(1, Math.max(0, hp / RULES.structure.hq.hp))) : 100);

/**
 * Into `out` [side 0, side 1] the hit points of each side's HQ among the known `structures`: the standing one's (rising or finished), 0 when
 * only ruins are known, null when none is known (the meter then stays full). Returns `out`; allocates nothing.
 */
export function hqLeftInto(out, structures) {
  out[0] = out[1] = null;
  for (const s of structures) {
    if (s.kind !== 'hq') continue;
    if (!s.ruin) out[s.side] = s.hp;
    else if (out[s.side] === null) out[s.side] = 0;
  }
  return out;
}

/** The HQ hit point shares {you, enemy} (0..1) from `hq` [hp0, hp1] seen by `side`; full without data. */
export function hqShares(hq, side) {
  const me = side === 1 ? 1 : 0;
  return { you: hqPercent(hq?.[me]) / 100, enemy: hqPercent(hq?.[1 - me]) / 100 };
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

/** The end card's title for match.result {winner, reason} seen by `side`, in brand B's voice: "Victory", "Defeat" or "Stalemate". */
export function resultTitle(result, side) {
  if (!result) return '';
  if (result.winner !== 0 && result.winner !== 1) return 'Stalemate';
  return result.winner === side ? 'Victory' : 'Defeat';
}

/** "Match result · 14:59": the end card's kicker, with the match time played at `time` (s). */
export function resultKicker(time, matchTime = RULES.matchTime) {
  return `Match result · ${formatClock(Math.min(matchTime, Math.max(0, Number.isFinite(time) ? time : 0)))}`;
}

/** The reason of a result in plain words, from `side`'s view (the reason tells the two draws apart: 'draw' the wipe, 'damage' with no winner the clock; `time` is unused since story 11). */
export function reasonText(result, side, time, matchTime = RULES.matchTime, hq = null) { // `hq` is unused since #294, kept for callers
  if (!result) return '';
  const won = result.winner === side;
  switch (result.reason) {
    case 'base': // #294: the HQ is the only building that counts; it stands from the start and is never rebuilt
      return won ? 'The enemy HQ is destroyed.' : 'Your HQ is destroyed.';
    case 'damage': // all damage (sim/result.js scoreOf, #356); no winner: equal
      if (result.winner !== 0 && result.winner !== 1) return 'Time is up. The damage is equal.';
      return won ? 'Time is up. You did more damage.' : 'Time is up. They did more damage.';
    case 'left': // #176: the other player left the running match
      return won ? 'Your opponent left the match.' : 'You left the match.';
    case 'draw':
      return 'Both HQs fell at the same moment. What a finish.';
    default:
      return 'That\'s the show.';
  }
}

/** Two chevrons up: a change of lead (J08x). */
const LEAD_ICON = '<svg class="icon-lead" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true"><path d="M0 7 L7 0 L14 7 M0 14 L7 7 L14 14" fill="none" stroke="currentColor" stroke-width="2.6"/></svg>';

/**
 * @param {{onRematch?: () => void}} [opts]
 * @returns {{element: HTMLElement, endElement: HTMLElement, momentsElement: HTMLElement,
 *   update({time, side, result, units, stats, hq, hqHit}): void}}
 */
export function createMatchHud({ onRematch, onAlert = null } = {}) {
  const root = document.documentElement;
  const element = document.createElement('div');
  element.id = 'match-hud';
  element.setAttribute('aria-live', 'off');
  element.innerHTML = `
    <div class="match-player player-you" data-player="you"><img class="player-face" alt="" hidden><span class="player-words"><span class="side-label side-you">You</span><span class="match-score" aria-label="Your damage">0</span></span></div>
    <div class="hq-meter hq-you" role="meter" aria-label="Your base" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><div class="hq-fill"></div></div>
    <div class="match-clock" role="timer" aria-label="Time left"><span class="match-time">10:00</span></div>
    <div class="hq-meter hq-enemy" role="meter" aria-label="Enemy base" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><div class="hq-fill"></div></div>
    <div class="match-player player-enemy" data-player="enemy"><img class="player-face" alt="" hidden><span class="player-words"><span class="side-label side-enemy">Enemy</span><span class="match-score" aria-label="Their damage">0</span></span></div>`;
  const end = document.createElement('div');
  end.id = 'match-end';
  end.hidden = true;
  end.setAttribute('role', 'dialog');
  end.setAttribute('aria-label', 'Match result');
  end.innerHTML = `
    <div class="match-end-card">
      <p class="match-end-kicker"></p>
      <h2 class="match-end-title"></h2>
      <p class="match-end-reason"></p>
      <table class="match-end-stats" hidden>
        <thead><tr><th></th><th class="stats-you" scope="col"></th><th class="stats-enemy" scope="col"></th></tr></thead>
        <tbody></tbody>
      </table>
      <button type="button" class="match-end-rematch">Fight again</button>
    </div>`;
  const $ = (root, c) => root.querySelector(c);
  const clock = $(element, '.match-clock'), clockText = $(element, '.match-time');
  const meterYou = $(element, '.hq-you'), meterEnemy = $(element, '.hq-enemy');
  const fillYou = $(meterYou, '.hq-fill'), fillEnemy = $(meterEnemy, '.hq-fill');
  const labelYou = $(element, '.side-you'), labelEnemy = $(element, '.side-enemy');
  const faceYou = $(element, '.player-you .player-face'), faceEnemy = $(element, '.player-enemy .player-face');
  const scoreYou = $(element, '.player-you .match-score'), scoreEnemy = $(element, '.player-enemy .match-score');
  const title = $(end, '.match-end-title'), reason = $(end, '.match-end-reason'), kicker = $(end, '.match-end-kicker');
  const table = $(end, '.match-end-stats'), tableBody = $(table, 'tbody');
  $(table, '.stats-you').textContent = TEXTS.stats.you;
  $(table, '.stats-enemy').textContent = TEXTS.stats.enemy;
  const moments = document.createElement('div');
  moments.id = 'match-moments';
  moments.innerHTML = `
    <div class="match-banner" role="status"><div class="match-banner-name"></div><div class="match-banner-goal"></div></div>
    <div class="match-final" role="status"><div class="match-final-title"></div><div class="match-final-sub"></div></div>
    <div class="match-lead" role="status">${LEAD_ICON}<span class="match-lead-text"></span></div>`;
  const banner = $(moments, '.match-banner'), bannerName = $(moments, '.match-banner-name'), bannerGoal = $(moments, '.match-banner-goal');
  const finalBanner = $(moments, '.match-final'), finalTitle = $(moments, '.match-final-title'), finalSub = $(moments, '.match-final-sub');
  const leadLine = $(moments, '.match-lead'), leadText = $(moments, '.match-lead-text');
  const model = createMoments();
  let lastTime = 0, lastSide = 0;
  const line = createMessage('line', { onTap: () => { const at = model.state.target; if (lineOn === line && at && onAlert) onAlert(at.x, at.z); } });
  moments.append(line);
  let lineOn = null, lineTimer = null, lineBox = null, finalBox = null, framed = 0; // lineOn: the element that shows, `line` or `leadLine`; framed: when update last ran
  /** Without frames (a match that stands still, a lost connection) the line goes too. */
  function lineOver() {
    lineTimer = null;
    if (model.state.line && performance.now() - framed < 500) lineTimer = setTimeout(lineOver, 500); else hideLine();
  }
  function hideLine() {
    clearTimeout(lineTimer); lineTimer = null;
    if (!lineOn) return;
    lineOn.classList.remove('on');
    lineOn = lineBox = null;
  }
  function showLine(m, enemy) {
    const lead = m.line === 'leadYou' || m.line === 'leadEnemy', el = lead ? leadLine : line, text = lineText(m, enemy);
    if (lineOn !== el) hideLine();
    clearTimeout(lineTimer);
    lineTimer = setTimeout(lineOver, (lead ? LEAD_SHOWN_S : LINE_S) * 1000);
    if (lead) {
      leadText.textContent = text;
      leadLine.dataset.line = m.line;
      leadLine.dataset.run = leadLine.dataset.run === 'a' ? 'b' : 'a'; // restarts the fade
    } else line.set({ text, tone: !m.target ? 'yellow' : m.line === 'hqHit' ? 'attack' : 'building' }); // the same words: nothing is written
    if (!lineOn) { lineOn = el; el.classList.add('on'); }
    lineBox = null;
  }
  let endTimer = 0; // the pending appearance of the end card
  let shownAt = null; // performance.now() when the end card last appeared
  let lastLiveAt = null; // performance.now() of the last frame drawn with a side and no result (see endCardDelay)
  $(end, '.match-end-rematch').addEventListener('click', () => {
    if (!rematchArmed(shownAt, performance.now())) return;
    if (onRematch) onRematch();
  });
  document.body.appendChild(element);
  document.body.appendChild(moments);
  document.body.appendChild(end);

  /** A side's slot: its name (also the end card's stats column), its avatar when it has one. */
  function showPlayer(label, face, column, p) {
    label.textContent = p.name;
    column.textContent = p.name;
    face.hidden = !p.avatar;
    if (p.avatar) face.src = p.avatar;
    else face.removeAttribute('src');
  }

  const shown = { hasResult: false, winner: null, reason: null, resultSide: -1, stats: null, lineSeq: 0 }; // the values on screen, so only changes touch the DOM
  const set = (key, value, write) => { if (shown[key] !== value) { shown[key] = value; write(value); } };

  return {
    element,
    endElement: end,
    momentsElement: moments,
    /** The moments model's last state (for checks: wolfram.moments). */
    get moments() { return model.state; },
    /** The box of the line that shows, or of the final phase's banner (CSS px), or null; the layout is read once for each. */
    get lineBox() {
      if (shown.finalBanner) return finalBox ??= finalBanner.getBoundingClientRect();
      return lineOn ? lineBox ??= lineOn.getBoundingClientRect() : null;
    },
    /** Whether an attack is being announced: a new hint waits for it (hints.js). */
    get alerting() { return !!lineOn && (model.state.line === 'hqHit' || model.state.line === 'buildingHit'); },
    /** Test hook (?debug, wolfram.moments.alert): an attack alert for a building at world (x, z), as if it was hit out of view now. */
    alert(x, z, { hq = true, name = null } = {}) { this.update({ time: lastTime, side: lastSide, attacks: [{ id: 1e9, hq, name, x, z }] }); },
    update({ time = 0, side = 0, result = null, stats = null, score = NO_SCORE, lead = null, hq = null, hqHit = false, buildingHit = null, news = null, attacks = null, players = null } = {}) {
      const wasFinal = shown.final, wasMore = shown.more;
      const who = playerLabels(players, side); // issue #109: names and avatars online, "You" / "Enemy" in the sandbox
      set('playerYou', `${who.you.name}|${who.you.avatar}`, () => showPlayer(labelYou, faceYou, $(table, '.stats-you'), who.you));
      set('playerEnemy', `${who.enemy.name}|${who.enemy.avatar}`, () => showPlayer(labelEnemy, faceEnemy, $(table, '.stats-enemy'), who.enemy));
      const mine = side === 1 ? 1 : 0; // the meters, in whole percent so nothing is written for a smaller change
      const pYou = hqPercent(hq?.[mine]), pEnemy = hqPercent(hq?.[1 - mine]);
      set('hqYou', pYou, (v) => { fillYou.style.transform = `scaleX(${v / 100})`; meterYou.setAttribute('aria-valuenow', v); meterYou.classList.toggle('hq-low', v <= 25); });
      set('hqEnemy', pEnemy, (v) => { fillEnemy.style.transform = `scaleX(${v / 100})`; meterEnemy.setAttribute('aria-valuenow', v); meterEnemy.classList.toggle('hq-low', v <= 25); });
      const left = timeLeft(time);
      const sYou = score[mine], sEnemy = score[1 - mine], ahead = leaderOf(score); // whole numbers: written only when one changes
      set('scoreYou', sYou, (v) => tickText(scoreYou, v));
      set('scoreEnemy', sEnemy, (v) => tickText(scoreEnemy, v));
      set('ahead', ahead === null ? '' : ahead === mine ? 'you' : 'enemy', (v) => { element.dataset.ahead = v; });
      set('wide', sYou > 9999 || sEnemy > 9999, (v) => element.toggleAttribute('data-wide', v));
      const seated = side === 0 || side === 1, final = seated && inFinal(time);
      set('final', final, (v) => { element.toggleAttribute('data-final', v); moments.toggleAttribute('data-final', v); });
      set('more', final && moneyFactor(time) > 1, (v) => element.toggleAttribute('data-more', v));
      set('beat', final && !result && left <= LAST_SECONDS, (v) => element.toggleAttribute('data-beat', v));
      set('clock', clockSeconds(left), () => tickText(clockText, formatClock(left)));
      set('warm', left <= LAST_MINUTE && !result && !final, (v) => clock.classList.toggle('match-clock-late', v));
      set('side', side, (v) => {
        element.style.setProperty('--you', SIDE_COLOR[v === 1 ? 1 : 0]);
        element.style.setProperty('--enemy', SIDE_COLOR[v === 1 ? 0 : 1]);
        moments.style.setProperty('--you', SIDE_COLOR[v === 1 ? 1 : 0]);
        moments.style.setProperty('--enemy', SIDE_COLOR[v === 1 ? 0 : 1]);
        end.style.setProperty('--you', SIDE_COLOR[v === 1 ? 1 : 0]); // the statistics' column marks
        end.style.setProperty('--enemy', SIDE_COLOR[v === 1 ? 0 : 1]);
      });
      set('opening', who.you.name + '\n' + who.enemy.name + (side === 1 ? 1 : 0) + RULES.matchTime, () => { // a string key, built only here: the names change rarely
        const o = openingText(side === 1 ? 1 : 0, who.you.name, who.enemy.name);
        bannerName.textContent = o.name;
        bannerGoal.textContent = o.goal;
      });
      lastTime = time; lastSide = side;
      framed = performance.now();
      const m = model.update(time, side, result, hqHit, buildingHit, news, attacks, lead, score);
      set('finalBanner', m.final, (v) => {
        if (v) { const t = finalTexts(); finalTitle.textContent = t.title; finalSub.textContent = t.sub; }
        finalBanner.classList.toggle('on', v);
        finalBox = null;
      });
      set('top', final ? (m.final ? 'banner' : 'on') : '', (v) => { if (v) root.dataset.final = v; else delete root.dataset.final; }); // what stands under the clock moves down with its plate (style.css)
      set('banner', m.banner, (v) => banner.classList.toggle('on', v));
      if (m.line === null) hideLine();
      else if (m.seq !== shown.lineSeq) { shown.lineSeq = m.seq; showLine(m, who.enemy.name); }
      // The result by its fields, not its identity (an online client gets a new object with every
      // snapshot); its time stops with it, so winner, reason and side say what is shown.
      const frameAt = framed;
      if (!result && (side === 0 || side === 1)) lastLiveAt = frameAt;
      else if (side !== 0 && side !== 1) lastLiveAt = null; // left the match
      const has = !!result, winner = has ? result.winner : null, why = has ? result.reason : null;
      if (has !== shown.hasResult || winner !== shown.winner || why !== shown.reason || side !== shown.resultSide || stats !== shown.stats) {
        shown.hasResult = has; shown.winner = winner; shown.reason = why; shown.resultSide = side; shown.stats = stats;
        if (!result) {
          clearTimeout(endTimer); endTimer = 0;
          shownAt = null;
          end.hidden = true;
        } else if (end.hidden && !endTimer) {
          // shown a moment after the result; armed REMATCH_ARM_MS after that (a side switch does not re-arm)
          const delay = endCardDelay(lastLiveAt, frameAt, result);
          if (delay === 0) { end.hidden = false; shownAt = performance.now(); } // a reconnect into an ended match: no blast to wait for
          else endTimer = setTimeout(() => { endTimer = 0; end.hidden = false; shownAt = performance.now(); }, delay);
        }
        if (result) {
          kicker.textContent = resultKicker(time);
          title.textContent = resultTitle(result, side);
          reason.textContent = reasonText(result, side, time, undefined, hq);
          end.dataset.outcome = result.winner === side ? 'win' : result.winner === 0 || result.winner === 1 ? 'lose' : 'draw';
          const rows = endStats(stats, side, score);
          table.hidden = !rows;
          tableBody.replaceChildren(...(rows ?? []).map((r) => {
            const tr = document.createElement('tr');
            for (const [cls, text] of [['stats-label', r.label], ['stats-you', r.you], ['stats-enemy', r.enemy]]) {
              const td = document.createElement('td');
              td.className = cls;
              td.textContent = text;
              tr.appendChild(td);
            }
            return tr;
          }));
        }
      }
      return wasFinal !== shown.final || wasMore !== shown.more;
    },
  };
}
