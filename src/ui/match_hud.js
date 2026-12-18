// The match HUD over the canvas (style.css #match-hud, #match-end), driven by plain data so
// the sandbox and the online game (which reads the server's snapshots) use it alike:
//   - the top dock (issue #106, brand B): one steel plate flush with the top right corner of the screen, HUD_H high. Left to
//     right: your side (`.match-player`: the avatar and name of issue #109 online, from update's `players`; in the sandbox the
//     label "You" in your side's colour; the force count beside the name), your bar, the clock "m:ss" counting down from RULES.matchTime (15:00),
//     the enemy's bar and the enemy's side ("Enemy"). The bars are the HQ health meters (RULES.structure.hq.hp full; update's `hq` is
//     [hp0, hp1] from hqLeftInto; each fill hugs its side's end and shrinks towards it; story 11: with a side's HQ down and a Workshop still
//     standing the meter shows that Workshop's health instead, outlined (class hq-ws, aria "What is left of your base" / "What
//     is left of the enemy base"): update's `ws` [share | null per side], from workshopLeftInto). Then the plate runs on under the money
//     (ui/buy_panel.js #money), which keeps its own module and is pinned by CSS over the plate's reserved right end (the menu
//     button, #menu-button, is its own dock at the top left), so this element's box (an edge-marker keep-out) never changes width.
//   - the force count (ui/force_count.js) under each side's label: a pip per tank, dimmed when lost; fed by update's `units`
//     (the live tanks), skipped without them.
//   - the match's moments (ui/moments.js, task 08) in their own layer (#match-moments, so the
//     HUD's box never changes): the opening banner in the upper
//     middle (your team and side in your colour, the goal under it) and the alert line centred under the dock, no panel:
//     the display face between two alert marks for a loss or an attack (also "Your base is under attack", update's `hqHit`),
//     which fades by CSS alone (a restart swaps two identical keyframes, data-run a/b).
//     Neither catches a tap. syncMatchHud (play_overlay.js) hides the layer with the HUD.
//   - the end screen once there is a result (brand B, #108): "Match result · m:ss", "Victory" / "Defeat" /
//     "Stalemate", the reason in plain words, the statistics (a row per figure, you then the enemy: tanks
//     destroyed, tanks bought, hit rate, salvage earned; left out without them), and [Fight again] (calls
//     onRematch); behind it the victory or the defeat picture (style.css #match-end[data-outcome]). The card appears
//     END_DELAY_MS after the result when this page saw the match run, at once on a reconnect into an ended match (a timer, since frames stop once the smoke is gone), so it
//     follows the last blast instead of covering it; [Rematch] is armed REMATCH_ARM_MS after
//     the card appears (it fades in meanwhile), so a thumb still tapping orders when the
//     result comes does not wipe the battlefield before anyone has read it.
// The DOM is written only when a shown value changes, never every frame, and a frame
// allocates nothing (no strings unless the shown second changes). The pure helpers below
// (formatClock, resultTitle, reasonText, rematchArmed) have Node tests; the DOM
// is made only by createMatchHud.

import { RULES } from '../sim/rules.js';
import { STRUCTURES, structureMaxHp } from '../sim/structures.js';
import { SIDE_COLOR } from './sides.js';
import { createForceCount } from './force_count.js';
import { createMoments, openingText, endStats, TEXTS } from './moments.js';
import { icon } from './icons.js';
import { cleanProfile, avatarUrl } from '../net/profile.js';

const TIME_SLACK = 1e-6; // as result.js: the float sum of the steps may fall this short of matchTime
const LAST_MINUTE = 60; // seconds left from which the clock is drawn warm
export const REMATCH_ARM_MS = 700; // [Rematch] ignores taps this long after the end card appears
export const END_DELAY_MS = 1200; // the end card appears this long after the result (a destroyed tank's fireball lasts up to 0.8 s)

export const LIVE_GAP_MS = 1500; // a longer gap since the last live frame is a reconnect or a frozen tab, not a match seen running

/**
 * Ms until the end card shows: END_DELAY_MS (the last blast) when this page drew the match running
 * (no result) at most LIVE_GAP_MS before `now`, else 0: a result there on arrival, after a dropped
 * connection or after a tab that was frozen has no blast to wait for. `lastLiveAt` null: never seen live.
 */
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

export function endCardDelay(lastLiveAt, now) {
  return lastLiveAt !== null && Number.isFinite(lastLiveAt) && now - lastLiveAt < LIVE_GAP_MS ? END_DELAY_MS : 0;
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
/** The `out` arrays of hqLeftInto -> [side 0, side 1] whether that side's HQ was ever finished (kept apart so `out` stays a plain pair). */
const STOOD = new WeakMap();
export const hqStood = (out) => STOOD.get(out) ?? null;
export function hqLeftInto(out, structures) {
  out[0] = out[1] = null;
  let stood = STOOD.get(out); if (!stood) STOOD.set(out, stood = [false, false]); // issue #236: whether a side's HQ was ever finished (a ruin keeps `built`): the end card's "lost its last Mule before its HQ stood"
  stood[0] = stood[1] = false;
  for (const s of structures) {
    if (s.kind !== 'hq') continue;
    if (s.built >= 1) stood[s.side] = true;
    if (!s.ruin) out[s.side] = s.hp;
    else if (out[s.side] === null) out[s.side] = 0;
  }
  return out;
}

/**
 * Story 11: into `out` [side 0, side 1] the health share (0..1) of the healthiest standing vital building (the Workshop or the Tank Works) in
 * `structures` for each side whose HQ is down (0 in `hq`, from hqLeftInto), else null (the meter shows the HQ). Returns `out`; allocates nothing.
 */
export function workshopLeftInto(out, hq, structures) {
  for (let side = 0; side < 2; side++) {
    out[side] = null;
    if (hq?.[side] !== 0) continue;
    for (const s of structures ?? []) {
      if (s.side !== side || s.ruin || !STRUCTURES[s.kind]?.vital) continue;
      const share = Math.max(0, Math.min(1, s.hp / (structureMaxHp(s) || 1)));
      if (out[side] === null || share > out[side]) out[side] = share;
    }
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

/** "m:ss" of `seconds` left, rounded up (15:00 at the start, 0:00 only at the end). */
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
export function reasonText(result, side, time, matchTime = RULES.matchTime, hq = null) {
  if (!result) return '';
  const won = result.winner === side;
  // Issue #236: `hq` [hp0, hp1] (hqLeftInto) is null for a side that never had an HQ: it lost its last Mule before the first one stood, or never built one.
  const loser = won ? 1 - side : side, decided = result.winner === 0 || result.winner === 1;
  const never = decided && hq?.[loser] === null; // never had an HQ at all
  const unfinished = decided && (hqStood(hq) ? !hqStood(hq)[loser] : never); // its HQ never stood: still rising, or none (a Mule death before the first HQ was finished ends the match)
  switch (result.reason) {
    case 'base':
      if (unfinished) return won ? 'The enemy lost its last Mule before its HQ stood.' : 'You lost your last Mule before your HQ stood.';
      return won ? 'The enemy base is destroyed.' : 'Your base is destroyed.'; // story 11: the HQ, the Workshop and the Tank Works
    case 'damage': // story 11: the damage to every building that counts (HQ, Workshop, Tank Works); no winner: equal
      if (result.winner !== 0 && result.winner !== 1) return 'Time ran out with equal damage on both sides.';
      if (never) return won ? 'Time ran out; the enemy never built an HQ.' : 'Time ran out; you never built an HQ.';
      return won
        ? 'Time ran out; the enemy HQ, Workshop and Tank Works had taken more damage.'
        : 'Time ran out; your HQ, Workshop and Tank Works had taken more damage.';
    case 'left': // #176: the other player left the running match
      return won ? 'Your opponent left the match.' : 'You left the match.';
    case 'draw':
      return 'Both sides lost their base at the same moment. What a finish.';
    default:
      return 'That\'s the show.';
  }
}

/**
 * @param {{onRematch?: () => void}} [opts]
 * @returns {{element: HTMLElement, endElement: HTMLElement, momentsElement: HTMLElement,
 *   update({time, side, result, units, stats, hq, hqHit}): void}}
 */
export function createMatchHud({ onRematch, onAlert = null } = {}) {
  // the end card's two pictures (style.css --art-victory, --art-defeat), fetched a little after the HUD is made, so a win or a
  // loss never shows its card on bare steel first and the picture after (#108 review)
  setTimeout(() => { for (const f of ['victory', 'defeat']) { const img = new Image(); img.decoding = 'async'; img.src = `./assets/ui/end/${f}.jpg`; } }, 8000);
  const element = document.createElement('div');
  element.id = 'match-hud';
  element.setAttribute('aria-live', 'off');
  element.innerHTML = `
    <div class="match-player player-you" data-player="you"><img class="player-face" alt="" hidden><span class="side-label side-you">You</span></div>
    <div class="hq-meter hq-you" role="meter" aria-label="Your base" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><div class="hq-fill"></div></div>
    <div class="match-clock" role="timer" aria-label="Time left"><span class="match-time">15:00</span></div>
    <div class="hq-meter hq-enemy" role="meter" aria-label="Enemy base" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><div class="hq-fill"></div></div>
    <div class="match-player player-enemy" data-player="enemy"><img class="player-face" alt="" hidden><span class="side-label side-enemy">Enemy</span></div>`;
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
  const title = $(end, '.match-end-title'), reason = $(end, '.match-end-reason'), kicker = $(end, '.match-end-kicker');
  const table = $(end, '.match-end-stats'), tableBody = $(table, 'tbody');
  $(table, '.stats-you').textContent = TEXTS.stats.you;
  $(table, '.stats-enemy').textContent = TEXTS.stats.enemy;
  const moments = document.createElement('div');
  moments.id = 'match-moments';
  moments.innerHTML = `
    <div class="match-banner" role="status"><div class="match-banner-name"></div><div class="match-banner-goal"></div></div>
    <div class="match-line" role="status">${icon('alert', 22)}<span class="match-line-text"></span>${icon('alert', 22)}<span class="match-line-go">${icon('next', 22)}</span></div>`;
  const banner = $(moments, '.match-banner'), bannerName = $(moments, '.match-banner-name'), bannerGoal = $(moments, '.match-banner-goal');
  const line = $(moments, '.match-line'), lineText = $(moments, '.match-line-text');
  const model = createMoments();
  let lastTime = 0, lastSide = 0;
  let alertTarget = null; // #280 (J08f): where a tap on an attack alert glides the camera
  line.addEventListener('click', () => { if (alertTarget && onAlert) onAlert(alertTarget.x, alertTarget.z); });
  let endTimer = 0; // the pending appearance of the end card
  const force = createForceCount();
  labelYou.after(force.you); // beside the name, on its line (style.css .match-player)
  labelEnemy.after(force.enemy);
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
    /** The moments model's last state (for checks: tanky.moments). */
    get moments() { return model.state; },
    /** Test hook (?debug, tanky.moments.alert): an attack alert for a building at world (x, z), as if it was hit out of view now. */
    alert(x, z, { hq = true, name = null } = {}) { this.update({ time: lastTime, side: lastSide, attacks: [{ id: 1e9, hq, name, x, z }] }); },
    update({ time = 0, side = 0, result = null, units = null, stats = null, hq = null, hqHit = false, buildingHit = null, news = null, attacks = null, ws = null, players = null } = {}) {
      if (units) force.update(units, side);
      const who = playerLabels(players, side); // issue #109: names and avatars online, "You" / "Enemy" in the sandbox
      set('playerYou', `${who.you.name}|${who.you.avatar}`, () => showPlayer(labelYou, faceYou, $(table, '.stats-you'), who.you));
      set('playerEnemy', `${who.enemy.name}|${who.enemy.avatar}`, () => showPlayer(labelEnemy, faceEnemy, $(table, '.stats-enemy'), who.enemy));
      const mine = side === 1 ? 1 : 0; // the meters, in whole percent so nothing is written for a smaller change
      const wYou = ws?.[mine] ?? null, wEnemy = ws?.[1 - mine] ?? null; // story 11: the Workshop left once the HQ fell
      const pYou = wYou !== null ? Math.round(100 * wYou) : hqPercent(hq?.[mine]), pEnemy = wEnemy !== null ? Math.round(100 * wEnemy) : hqPercent(hq?.[1 - mine]);
      set('wsYou', wYou !== null, (v) => { meterYou.classList.toggle('hq-ws', v); meterYou.setAttribute('aria-label', v ? 'What is left of your base' : 'Your base'); });
      set('wsEnemy', wEnemy !== null, (v) => { meterEnemy.classList.toggle('hq-ws', v); meterEnemy.setAttribute('aria-label', v ? 'What is left of the enemy base' : 'Enemy base'); });
      set('hqYou', pYou, (v) => { fillYou.style.transform = `scaleX(${v / 100})`; meterYou.setAttribute('aria-valuenow', v); meterYou.classList.toggle('hq-low', v <= 25); });
      set('hqEnemy', pEnemy, (v) => { fillEnemy.style.transform = `scaleX(${v / 100})`; meterEnemy.setAttribute('aria-valuenow', v); meterEnemy.classList.toggle('hq-low', v <= 25); });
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
      set('opening', who.you.name + '\n' + who.enemy.name + (side === 1 ? 1 : 0), () => { // a string key, built only here: the names change rarely
        const o = openingText(side === 1 ? 1 : 0, who.you.name, who.enemy.name);
        bannerName.textContent = o.name;
        bannerGoal.textContent = o.goal;
      });
      lastTime = time; lastSide = side;
      const m = model.update(time, side, result, hqHit, buildingHit, news, attacks);
      set('banner', m.banner, (v) => banner.classList.toggle('on', v));
      if (m.seq !== shown.lineSeq) {
        shown.lineSeq = m.seq;
        lineText.textContent = TEXTS.lines[m.line].replace('{name}', m.name ?? '');
        alertTarget = m.fired && m.target ? { x: m.target.x, z: m.target.z } : null; // a newer line that is not an alert is not a button
        if (alertTarget) line.dataset.tap = ''; else delete line.dataset.tap;
        line.dataset.line = m.line; // style.css: a line about an attack or a loss shows the alert mark
        line.dataset.run = line.dataset.run === 'a' ? 'b' : 'a'; // restarts the fade
      }
      set('lineOn', m.line !== null, (v) => { // a line that is gone is not a button either (#280)
        line.classList.toggle('on', v);
        if (!v) { alertTarget = null; delete line.dataset.tap; }
      });
      // The result by its fields, not its identity (an online client gets a new object with every
      // snapshot); its time stops with it, so winner, reason and side say what is shown.
      const frameAt = performance.now();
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
          const delay = endCardDelay(lastLiveAt, frameAt);
          if (delay === 0) { end.hidden = false; shownAt = performance.now(); } // a reconnect into an ended match: no blast to wait for
          else endTimer = setTimeout(() => { endTimer = 0; end.hidden = false; shownAt = performance.now(); }, delay);
        }
        if (result) {
          kicker.textContent = resultKicker(time);
          title.textContent = resultTitle(result, side);
          reason.textContent = reasonText(result, side, time, undefined, hq);
          end.dataset.outcome = result.winner === side ? 'win' : result.winner === 0 || result.winner === 1 ? 'lose' : 'draw';
          const rows = endStats(stats, side);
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
    },
  };
}
