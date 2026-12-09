// The online page's lobby layer over the island (style.css #play-overlay): a card in the middle
// that never blocks the rest of the screen, so the island can be panned and zoomed behind it.
//   connecting           "Tuning in…", [Enter the arena] greyed
//   idle                 [Enter the arena] (online) and [Play the computer] (a closed match against the bot,
//                        server/lobby.js), and, only when src/net/levels.js lists two or more
//                        levels (today one: Tiny, so none), under it the level choice: one button
//                        per level, the chosen one pressed, while no level is set yet (`locked`:
//                        somebody tapped Play already, so the choice is hidden)
//   loading              "Building the arena…" (the page is moving to the match's level)
//   (Play tapped)        the button greyed, "Taking your seat…", until the server answers
//   waiting              "Finding you an opponent…" over a quiet progress mark (`wait`; style.css
//                        .play-wait, CSS only): it moves without filling, so it tells nothing about
//                        when or whether anyone joins
//   full (lobby state)   "On air" as a small banner with the live dot: a third visitor watches the island
//   playing              nothing; "Lost the signal. Tuning back in…" as a small banner while the connection is lost
//   ended                the end screen. With Task 7's match HUD (src/ui/match_hud.js, its own end
//                        screen and [Rematch]) only a banner "Waiting for the other team…"
//                        once this player asked for the rematch; without it a card of its own:
//                        "A winner!" / "Knocked out" / "Nobody wins tonight", the reason, [Rematch]. Either way the
//                        level choice sits under [Rematch] (endChoices; syncEndChoice puts it on
//                        Task 7's card): the current level pressed at first; the first to tap
//                        Rematch names the next match's level, and once somebody asked the
//                        buttons show that level and are greyed (`endLocked`).
// syncMatchHud keeps Task 7's match HUD in step with the lobby (see there).
// overlayModel is pure (Node tests); createPlayOverlay writes the DOM only when the model changes.
// It also keeps <html data-lobby> at the lobby state ('connecting' before a welcome): style.css
// hides [Box] unless it is 'playing', which only a seated player gets (a third
// visitor's state is 'full').

const TITLE = 'Team Tanky';
// The Host's words (art/BRAND.md "Voice"): cheerful, polite, at most one exclamation mark a screen.
const PLAY = 'Enter the arena';
const RECONNECTING = 'Lost the signal. Tuning back in…';
const WAITING_REMATCH = 'Waiting for the other team…';
export const ON_AIR = 'On air';
export const TAGLINE = 'The island is the arena.';
export const STICKER = 'live from the arena';
export const REASONS = {
  base: 'Knocked out: a side lost every building.',
  damage: 'Time is up: the side whose buildings took less damage wins.',
  draw: 'Nobody came out ahead.',
  ended: 'The show was stopped.',
};

/** "A winner!" / "Knocked out" / "Nobody wins tonight" for the player of `side` (art/BRAND.md's string table). */
export function resultTitle(result, side) {
  if (!result || result.winner === null || result.winner === undefined) return 'Nobody wins tonight';
  return result.winner === side ? 'A winner!' : 'Knocked out';
}

/**
 * What the overlay shows. `s`: {connected, state (the lobby state of the last welcome, or null
 * before one), joining (Play tapped, no answer yet), side, rematch ([side 0 asked, side 1
 * asked]), result, endHud (Task 7's match HUD draws the end screen), levels ([{name, label}]
 * to choose from), choice (the chosen level's name), locked (the match's level is set
 * already), loading (moving to the match's level)}.
 * @returns {{card: null | {title, text, button: null | {label, action, disabled}, choices?: null |
 *   [{name, label, selected, disabled}]}, banner: string|null}}
 */
export function overlayModel(s) {
  const {
    connected = false, state = null, joining = false, side = null, rematch = null, result = null, endHud = false,
    levels = [], choice = null, locked = false, loading = false, endChoice = null, endLocked = false,
  } = s;
  const lost = state !== null && !connected;
  const banner = (text) => ({ card: null, banner: lost ? RECONNECTING : text });
  if (loading) return { card: { title: TITLE, text: 'Building the arena…', button: null }, banner: null };
  if (state === null) {
    return { card: { title: TITLE, text: 'Tuning in…', button: { label: PLAY, action: 'play', disabled: true } }, banner: null };
  }
  switch (state) {
    case 'idle': {
      const off = joining || !connected;
      const choices = locked || levels.length < 2 ? null
        : levels.map((l) => ({ name: l.name, label: l.label, selected: l.name === choice, disabled: off }));
      return {
        card: { title: TITLE, text: joining ? 'Taking your seat…' : lost ? RECONNECTING : '', button: { label: PLAY, action: 'play', disabled: off },
          button2: { label: 'Play the computer', action: 'playBot', disabled: off }, choices },
        banner: null,
      };
    }
    case 'waiting':
      return { card: { title: TITLE, text: lost ? RECONNECTING : 'Finding you an opponent… the crowd is restless.', button: null, wait: !lost }, banner: null };
    case 'full':
      return banner(ON_AIR);
    case 'playing':
      return banner(null);
    case 'ended': {
      const asked = side === 0 || side === 1 ? !!rematch?.[side] : false;
      if (endHud) return banner(asked ? WAITING_REMATCH : null);
      const reason = REASONS[result?.reason] ?? '';
      return {
        card: {
          title: result ? resultTitle(result, side) : '', // no title until the result is drawn
          text: asked ? WAITING_REMATCH : reason,
          button: { label: 'Rematch', action: 'rematch', disabled: asked || !connected },
          choices: endChoices({ levels, endChoice, endLocked, asked, connected }),
        },
        banner: lost ? RECONNECTING : null,
      };
    }
    default:
      return banner(null);
  }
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

const REMATCH = 'Rematch';
const ASKED = 'Waiting…';

/**
 * Task 7's match HUD (src/ui/match_hud.js: {element, endElement, update}) beside the lobby:
 *   - the clock, point marks and score meters (`element`) only for a seated player while playing or at the end;
 *   - otherwise the end screen (`endElement`) is put away: update() with no result (the HUD
 *     hides its end screen only that way, and remembers what it showed) and endElement hidden,
 *     so an old "You win" card never covers [Play] after the lobby went back to idle;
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

/**
 * @param {{onPlay: () => void, onPlayBot?: () => void, onRematch: () => void, onChoose?: (name: string) => void, onHowToPlay?: () => void}} handlers
 *   onPlayBot: [Play the computer];
 *   onChoose: a level button was tapped (on the Play card or the overlay's own end card);
 *   onHowToPlay: the Play card's [How to play] (shown only when given)
 * @returns {{element: HTMLElement, set(s): void, readonly model: object}}
 */
export function createPlayOverlay({ onPlay, onPlayBot = () => {}, onRematch, onChoose = () => {}, onHowToPlay = null }) {
  const element = document.createElement('div');
  element.id = 'play-overlay';
  const card = document.createElement('div');
  card.className = 'play-card';
  card.setAttribute('role', 'dialog');
  const title = document.createElement('h1');
  const text = document.createElement('p');
  const button = document.createElement('button');
  button.type = 'button';
  const button2 = document.createElement('button'); // [Play the computer], beside [Play online] on the idle card
  button2.type = 'button';
  button2.className = 'play-bot';
  const choiceRow = choiceRowElement((name) => onChoose(name));
  // [How to play] under the choice, on the Play card only (while its button is [Play])
  const how = document.createElement('button');
  how.type = 'button';
  how.className = 'play-how';
  how.textContent = 'How to play';
  how.hidden = true;
  how.addEventListener('click', () => onHowToPlay?.());
  const wait = document.createElement('div'); // the waiting card's progress mark (style.css .play-wait)
  wait.className = 'play-wait';
  wait.setAttribute('aria-hidden', 'true');
  wait.hidden = true;
  // The start card's two hand-made touches (art/BRAND.md): the tagline as a note, and a paper sticker on the corner.
  const tagline = document.createElement('div');
  tagline.className = 'play-tagline';
  tagline.textContent = TAGLINE;
  tagline.hidden = true;
  const sticker = document.createElement('span');
  sticker.className = 'sticker';
  sticker.setAttribute('aria-hidden', 'true');
  sticker.textContent = STICKER;
  sticker.hidden = true;
  card.append(sticker, title, tagline, text, wait, button, button2, choiceRow, how);
  const banner = document.createElement('div');
  banner.className = 'play-banner';
  banner.setAttribute('role', 'status');
  element.append(card, banner);
  document.body.appendChild(element);

  let action = null;
  button.addEventListener('click', () => {
    if (button.disabled) return;
    if (action === 'play') onPlay();
    else if (action === 'rematch') onRematch();
  });

  button2.addEventListener('click', () => { if (!button2.disabled) onPlayBot(); });

  let key = '';
  let model = null;
  return {
    element,
    get model() { return model; },
    set(s) {
      model = overlayModel(s);
      // for style.css ([Box] and the building menu only while playing), screenshots and checks; before the
      // early return: 'playing' and 'ended' under Task 7's HUD can give the same model
      document.documentElement.dataset.lobby = s.state ?? 'connecting';
      const k = JSON.stringify(model);
      if (k === key) return;
      key = k;
      const c = model.card;
      card.hidden = !c;
      if (c) {
        const start = c.title === TITLE; // the wordmark, its second word in lime; any other title is a result
        if (start) title.innerHTML = 'Team <span class="wordmark-accent">Tanky</span>';
        else title.textContent = c.title;
        title.classList.toggle('is-result', !start);
        title.hidden = !c.title;
        tagline.hidden = sticker.hidden = !(start && c.button?.action === 'play');
        text.textContent = c.text;
        text.hidden = !c.text;
        button.hidden = !c.button;
        if (c.button) {
          button.textContent = c.button.label;
          button.disabled = c.button.disabled;
          action = c.button.action;
          button.id = `${c.button.action}-button`;
        }
        button2.hidden = !c.button2;
        if (c.button2) { button2.textContent = c.button2.label; button2.disabled = c.button2.disabled; button2.id = 'playbot-button'; }
        fillChoices(choiceRow, c.choices ?? null);
        how.hidden = !onHowToPlay || c.button?.action !== 'play';
        wait.hidden = !c.wait;
      }
      banner.hidden = !model.banner;
      banner.textContent = model.banner ?? '';
      banner.toggleAttribute('data-live', model.banner === ON_AIR); // the live dot
    },
  };
}
