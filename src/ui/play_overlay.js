// The online page's lobby beside the battle. The old start screen with its waiting card (polish task 13, brand B #108) is gone
// (#283): the player journey (src/journey) is the way into a battle now, and lends the battle `host.overlay`. What stays here is what
// the battle itself uses, with or without the journey:
//   syncMatchHud     Task 7's match HUD (src/ui/match_hud.js) in step with the lobby: shown only to a seated player in a match
//   endChoices, syncEndChoice   the level choice under [Fight again] on the end card (only with two levels or more)
//   createLobbyMark  the overlay of the battle page without the journey (?journey=0, a page for tools): it draws nothing and keeps
//                    <html data-lobby> at the lobby state ('connecting' before a welcome), by which style.css hides [Box], the
//                    money and the menus unless a seated player plays. With `autoPlay` (?bot=now) it takes a seat in a match against
//                    the computer as soon as the lobby is idle.

export const REMATCH = 'Fight again';

/**
 * In place of the start screen on the battle page without the journey: `handlers.onPlay` is today's [Into battle] (online_game.js join).
 * @returns {{set(s): void, model: null, pictures(): Promise}}
 */
export function createLobbyMark(handlers = {}, { autoPlay = false, doc = globalThis.document } = {}) {
  let asked = false;
  return {
    model: null,
    pictures: () => Promise.resolve(),
    set(s = {}) {
      if (doc) doc.documentElement.dataset.lobby = s.state ?? 'connecting';
      const idle = s.connected && s.state === 'idle' && !s.joining && !s.held && !s.loading;
      if (autoPlay && idle && !asked) { asked = true; handlers.onPlay?.(); }
      if (s.state && s.state !== 'idle') asked = false; // the next idle (after the match) asks again
    },
  };
}

/**
 * The level choice of the end screen: every level, `endChoice` pressed, greyed once this player
 * asked, once somebody asked (`endLocked`: the level is decided) or while offline; null with no
 * levels.
 */
export function endChoices({ levels = [], endChoice = null, endLocked = false, asked = false, connected = false } = {}) {
  if (levels.length < 2) return null; // one level: nothing to choose
  const disabled = asked || endLocked || !connected;
  return levels.map((l) => ({ name: l.name, label: l.label, selected: l.name === endChoice, disabled }));
}

/** Writes `choices` ([{name, label, selected, disabled}] or null to hide) into the button row `row`. */
function fillChoices(row, choices) {
  row.hidden = !choices;
  if (!choices) return;
  while (row.children.length > choices.length) row.lastChild.remove();
  choices.forEach((ch, i) => {
    let b = row.children[i];
    if (!b) { b = document.createElement('button'); b.type = 'button'; row.appendChild(b); }
    if (b.textContent !== ch.label) b.textContent = ch.label;
    b.dataset.level = ch.name;
    b.setAttribute('aria-pressed', String(ch.selected));
    b.disabled = ch.disabled;
  });
}

/** A level choice row (.level-choice) whose taps call onChoose(name). */
function choiceRowElement(onChoose) {
  const row = document.createElement('div');
  row.className = 'level-choice';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Arena'); // style.css shows it as the row's label
  row.addEventListener('click', (e) => {
    const b = e.target.closest?.('button');
    if (!b || b.disabled || !b.dataset.level) return;
    onChoose(b.dataset.level);
  });
  return row;
}

/**
 * The end screen's level choice on Task 7's end card (hud.endElement's .match-end-card), under
 * its [Rematch]: made once, then kept in step with `choices` (endChoices; null hides it). DOM only.
 */
export function syncEndChoice(hud, choices, onChoose) {
  const card = hud?.endElement?.querySelector?.('.match-end-card');
  if (!card || typeof document === 'undefined') return;
  let row = card.querySelector('.level-choice');
  if (!row) { row = choiceRowElement(onChoose); card.appendChild(row); }
  fillChoices(row, choices);
}

const ASKED = 'Waiting…';

/**
 * Task 7's match HUD (src/ui/match_hud.js: {element, endElement, update}) beside the lobby:
 *   - the clock, point marks and score meters (`element`) only for a seated player while playing or at the end;
 *   - otherwise the end screen (`endElement`) is put away: update() with no result (the HUD
 *     hides its end screen only that way, and remembers what it showed) and endElement hidden,
 *     so an old "Victory" card never covers [Into battle] after the lobby went back to idle;
 *   - its [Rematch] button (.match-end-rematch) reads "Waiting…" and is disabled once this
 *     player asked, and is disabled while the connection is lost.
 * Writes only properties of the objects it is given (Node tests pass fakes). Returns whether
 * the HUD is shown. `s`: {seated, state, side, rematch, connected}.
 */
export function syncMatchHud(hud, { seated = false, state = null, side = null, rematch = null, connected = false } = {}) {
  if (!hud) return false;
  const on = !!seated && (state === 'playing' || state === 'ended');
  if (hud.element) hud.element.hidden = !on;
  if (hud.momentsElement) hud.momentsElement.hidden = !on; // the opening banner and turn line (task 08) with it
  if (!on) {
    // side null: the match moments (ui/moments.js) start over, so a page reloaded mid-match announces nothing old
    try { hud.update?.({ time: 0, side: null, result: null }); } catch (err) { console.warn('match HUD hook failed:', err); }
    if (hud.endElement) hud.endElement.hidden = true;
  }
  const button = hud.endElement?.querySelector?.('.match-end-rematch');
  if (button) {
    const asked = on && state === 'ended' && !!rematch?.[side];
    const label = asked ? ASKED : REMATCH;
    if (button.textContent !== label) button.textContent = label;
    const disabled = asked || !connected;
    if (button.disabled !== disabled) button.disabled = disabled;
  }
  return on;
}
