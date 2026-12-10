// The online page's lobby layer over the island (style.css #play-overlay). Outside a match it is
// the start screen (polish task 13): the wordmark at the top left, clear of the middle of the
// picture, and one glass panel at the bottom with the island cards, the status line, the big
// [Enter the arena], [Play the computer] under it and two quiet links, How to play and
// Settings. Behind it the camera drifts over the island (render/drift.js; main.js follows
// <html data-start>). The panel catches taps; the rest of the screen pans and zooms the island.
//   connecting           "Tuning in…", the buttons greyed, the cards greyed
//   idle                 [Enter the arena] (online) and [Play the computer] (a closed match against the bot,
//                        server/lobby.js), the island cards (src/net/levels.js: one per level; with two
//                        or more they are a choice, the chosen one circled; with one, that island's
//                        card, presented, not a choice)
//   (Play tapped)        the buttons greyed, "Taking your seat…", until the server answers
//   idle, locked         the island is set already (the other player tapped Play first): only the
//                        match's island card, "This match is on <name>.", no choice; [Play] stays
//   loading              "Building the arena…" (the page is moving to another island; the loading
//                        screen of task 09 covers it)
//   waiting              "Finding you an opponent…" over a quiet progress mark (`wait`; style.css
//                        .play-wait, CSS only): it moves without filling, so it tells nothing about
//                        when or whether anyone joins; the match's island card
//   full (lobby state)   a third visitor: "On air" with the live dot and "A match is on <name>.", no
//                        buttons; the island can be looked around
//   playing              nothing; "Lost the signal. Tuning back in…" as a small banner while the connection is lost
//   reconnecting         on the start screen: the status line says so and the buttons are greyed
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
// visitor's state is 'full'); and <html data-start> while the start screen is up.

import { RULES } from '../sim/rules.js';
import { levelPicture } from '../net/levels.js';

const TITLE = 'Team Tanky';
// The Host's words (wiki Art-Brand "Voice"): cheerful, polite, at most one exclamation mark a screen.
const PLAY = 'Enter the arena';
const RECONNECTING = 'Lost the signal. Tuning back in…';
const WAITING_REMATCH = 'Waiting for the other team…';
export const ON_AIR = 'On air';
export const TAGLINE = 'The island is the arena.';
export const STICKER = 'live from the arena';
export const REASONS = {
  base: 'A side lost its HQ and Workshop.',
  damage: 'Time is up: the side whose buildings took less damage wins.',
  draw: 'Nobody came out ahead.',
  ended: 'The show was stopped.',
};

/** "A winner!" / "Knocked out" / "Nobody wins tonight" for the player of `side` (wiki Art-Brand's string table). */
export function resultTitle(result, side) {
  if (!result || result.winner === null || result.winner === undefined) return 'Nobody wins tonight';
  return result.winner === side ? 'A winner!' : 'Knocked out';
}

/** "Up to 15 min": the match clock's length (RULES.matchTime, which the server's published rules may change). */
export function matchLength(seconds = RULES.matchTime) {
  return `Up to ${Math.round(seconds / 60)} min`;
}

/** One island card from a LEVELS entry: its proper name, the size as a note, what it means, the picture. */
function cardOf(l, selected, disabled) {
  return {
    name: l.name, title: l.title ?? l.label, size: l.title ? l.label : null, blurb: l.blurb ?? '', length: matchLength(),
    picture: l.picture ?? levelPicture(l.name), selected, disabled,
  };
}

/**
 * The start screen's island cards: every level as a choice while the island is open and there
 * are two or more; otherwise one card, the match's island (`island`: its level name), not a
 * choice. {pick, cards, note} with `note` the sentence that says which island the match is on.
 */
export function islandCards({ levels = [], choice = null, island = null, off = false, noteText = null } = {}) {
  if (!levels.length) return { pick: false, cards: [], note: null };
  if (island === null && levels.length >= 2) {
    return { pick: true, cards: levels.map((l) => cardOf(l, l.name === choice, off)), note: null };
  }
  const name = island ?? choice;
  const l = levels.find((k) => k.name === name) ?? levels[0];
  const title = l.title ?? l.label;
  return { pick: false, cards: [cardOf(l, false, false)], note: island === null ? null : (noteText ?? `This match is on ${title}.`).replace('%s', title) };
}

/**
 * What the overlay shows. `s`: {connected, state (the lobby state of the last welcome, or null
 * before one), joining (Play tapped, no answer yet), side, rematch ([side 0 asked, side 1
 * asked]), result, endHud (Task 7's match HUD draws the end screen), levels ([{name, label,
 * title, blurb}] from src/net/levels.js), choice (the chosen level's name), locked (the match's
 * level is set already), matchLevel (that level's name, for the cards; the choice when not
 * given), loading (moving to another island), held (the app's live update holds Play: a broken
 * server bundle, or "Updating…" (platform/live_update.js); the buttons greyed)}.
 * @returns {{card: null | {title, text, button, choices?}, start: null | {status, live, wait,
 *   button, button2, pick, cards: [{name, title, size, blurb, length, picture, selected, disabled}],
 *   note, links}, banner: string|null}}
 *   `card` is the end screen's card in the middle; `start` the start screen.
 */
export function overlayModel(s) {
  const {
    connected = false, state = null, joining = false, side = null, rematch = null, result = null, endHud = false,
    levels = [], choice = null, locked = false, loading = false, endChoice = null, endLocked = false, matchLevel = null, held = false,
  } = s;
  const lost = state !== null && !connected;
  const banner = (text) => ({ card: null, start: null, banner: lost ? RECONNECTING : text });
  const island = matchLevel ?? choice;
  const start = (fields, cards) => ({
    card: null,
    start: { status: '', live: false, wait: false, button: null, button2: null, links: true, ...cards, ...fields },
    banner: null,
  });
  if (loading) return start({ status: 'Building the arena…' }, islandCards({ levels, choice, island: null, off: true }));
  if (state === null) {
    return start({
      status: 'Tuning in…', button: { label: PLAY, action: 'play', disabled: true }, button2: { label: 'Play the computer', action: 'playBot', disabled: true },
    }, islandCards({ levels, choice, off: true }));
  }
  switch (state) {
    case 'idle': {
      const off = joining || !connected || held;
      return start({
        status: joining ? 'Taking your seat…' : lost ? RECONNECTING : '',
        button: { label: PLAY, action: 'play', disabled: off },
        button2: { label: 'Play the computer', action: 'playBot', disabled: off },
      }, islandCards({ levels, choice, island: locked ? island : null, off }));
    }
    case 'waiting':
      return start({ status: lost ? RECONNECTING : 'Finding you an opponent… the crowd is restless.', wait: !lost },
        islandCards({ levels, choice, island }));
    case 'full':
      return start({ status: lost ? RECONNECTING : ON_AIR, live: !lost },
        islandCards({ levels, choice, island, noteText: 'A match is on %s. Look around.' }));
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
        start: null,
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
 *     so an old "A winner!" card never covers [Play] after the lobby went back to idle;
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

/** Writes the island cards of the start model into `box` (rebuilt only when the model changed). */
function fillCards(box, label, start) {
  box.replaceChildren();
  box.dataset.count = String(start.cards.length);
  box.classList.toggle('is-pick', start.pick);
  label.textContent = start.pick ? 'Pick an arena' : 'The arena';
  for (const c of start.cards) {
    const card = document.createElement(start.pick ? 'button' : 'div');
    card.className = 'island-card';
    if (start.pick) {
      card.type = 'button';
      card.dataset.level = c.name;
      card.setAttribute('aria-pressed', String(c.selected));
      card.disabled = c.disabled;
    }
    const img = document.createElement('img');
    img.className = 'island-picture';
    img.src = c.picture;
    img.alt = '';
    img.width = 320; // the picture's own size (tools/level_pictures.mjs): the box never jumps while it loads
    img.height = 180;
    img.decoding = 'async';
    const name = document.createElement('span');
    name.className = 'island-name';
    name.textContent = c.title;
    if (c.size) {
      const size = document.createElement('span');
      size.className = 'island-size';
      size.textContent = c.size;
      name.append(' ', size);
    }
    const blurb = document.createElement('span');
    blurb.className = 'island-blurb';
    blurb.textContent = c.blurb;
    const length = document.createElement('span');
    length.className = 'island-length';
    length.textContent = c.length;
    card.append(img, name, blurb, length);
    box.append(card);
  }
}

/**
 * @param {{onPlay: () => void, onPlayBot?: () => void, onRematch: () => void, onChoose?: (name: string) => void,
 *   onHowToPlay?: () => void, onSettings?: () => void}} handlers
 *   onPlayBot: [Play the computer];
 *   onChoose: an island card (start screen) or a level button (the end card) was tapped;
 *   onHowToPlay, onSettings: the start screen's two quiet links (each shown only when given)
 * @returns {{element: HTMLElement, set(s): void, readonly model: object, pictures(): Promise}}
 *   pictures(): resolves once the start screen's island pictures are decoded (or failed), so the
 *   first frame can wait for them (no card that fills in after the loading screen has gone)
 */
export function createPlayOverlay({ onPlay, onPlayBot = () => {}, onRematch, onChoose = () => {}, onHowToPlay = null, onSettings = null }) {
  const make = (tag, className, text) => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  };
  const element = make('div');
  element.id = 'play-overlay';

  // ---- The start screen: the wordmark at the top left, the panel at the bottom.
  const startEl = make('div', 'start-screen');
  startEl.hidden = true;
  const brand = make('div', 'start-brand');
  const wordmark = make('h1', 'start-wordmark');
  wordmark.innerHTML = 'Team <span class="wordmark-accent">Tanky</span>';
  const tagline = make('div', 'play-tagline', TAGLINE);
  const sticker = make('span', 'sticker', STICKER);
  sticker.setAttribute('aria-hidden', 'true');
  brand.append(wordmark, tagline, sticker);
  const panel = make('div', 'start-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Start');
  const islands = make('div', 'start-islands');
  const islandsLabel = make('div', 'start-label');
  const cards = make('div', 'island-cards');
  cards.setAttribute('role', 'group');
  cards.addEventListener('click', (e) => {
    const b = e.target.closest?.('button.island-card');
    if (!b || b.disabled || !b.dataset.level) return;
    onChoose(b.dataset.level);
  });
  const note = make('p', 'start-note');
  islands.append(islandsLabel, cards, note);
  const actions = make('div', 'start-actions');
  const status = make('p', 'start-status');
  status.setAttribute('role', 'status');
  const wait = make('div', 'play-wait'); // the waiting card's progress mark (style.css .play-wait)
  wait.setAttribute('aria-hidden', 'true');
  const play = make('button');
  play.type = 'button';
  play.id = 'play-button';
  const bot = make('button', 'play-bot');
  bot.type = 'button';
  bot.id = 'playbot-button';
  const links = make('div', 'start-links');
  const how = make('button', 'play-how', 'How to play');
  how.type = 'button';
  how.hidden = !onHowToPlay;
  how.addEventListener('click', () => onHowToPlay?.());
  const settingsLink = make('button', 'play-how start-settings', 'Settings');
  settingsLink.type = 'button';
  settingsLink.hidden = !onSettings;
  settingsLink.addEventListener('click', () => onSettings?.());
  links.append(how, settingsLink);
  actions.append(status, wait, play, bot, links);
  panel.append(islands, actions);
  startEl.append(brand, panel);

  // ---- The end card in the middle (the overlay's own, without Task 7's HUD).
  const card = make('div', 'play-card');
  card.setAttribute('role', 'dialog');
  const title = make('h1', 'is-result');
  const text = make('p');
  const button = make('button');
  button.type = 'button';
  const choiceRow = choiceRowElement((name) => onChoose(name));
  card.append(title, text, button, choiceRow);
  const banner = make('div', 'play-banner');
  banner.setAttribute('role', 'status');
  element.append(startEl, card, banner);
  document.body.appendChild(element);

  play.addEventListener('click', () => { if (!play.disabled) onPlay(); });
  bot.addEventListener('click', () => { if (!bot.disabled) onPlayBot(); });
  button.addEventListener('click', () => { if (!button.disabled) onRematch(); });

  let key = '', cardsKey = '';
  let model = null;
  let decoded = Promise.resolve();
  return {
    element,
    get model() { return model; },
    pictures() { return decoded; },
    set(s) {
      model = overlayModel(s);
      // for style.css ([Box] and the building menu only while playing), screenshots and checks; before the
      // early return: 'playing' and 'ended' under Task 7's HUD can give the same model
      document.documentElement.dataset.lobby = s.state ?? 'connecting';
      const k = JSON.stringify(model);
      if (k === key) return;
      key = k;
      const st = model.start;
      startEl.hidden = !st;
      if (st) document.documentElement.dataset.start = 'on'; else delete document.documentElement.dataset.start;
      if (st) {
        const ck = JSON.stringify([st.pick, st.cards]);
        if (ck !== cardsKey) {
          cardsKey = ck;
          fillCards(cards, islandsLabel, st);
          decoded = Promise.all([...cards.querySelectorAll('img')].map((img) => img.decode?.().catch(() => {}))).then(() => {});
        }
        islands.hidden = !st.cards.length;
        note.textContent = st.note ?? '';
        note.hidden = !st.note;
        status.textContent = st.status;
        status.hidden = !st.status;
        status.toggleAttribute('data-live', st.live); // the live dot
        wait.hidden = !st.wait;
        play.hidden = !st.button;
        if (st.button) { play.textContent = st.button.label; play.disabled = st.button.disabled; }
        bot.hidden = !st.button2;
        if (st.button2) { bot.textContent = st.button2.label; bot.disabled = st.button2.disabled; }
        links.hidden = !st.links || (!onHowToPlay && !onSettings);
        panel.dataset.mode = st.button ? 'play' : 'status'; // style.css: a smaller panel without buttons
      }
      const c = model.card;
      card.hidden = !c;
      if (c) {
        title.textContent = c.title;
        title.hidden = !c.title;
        text.textContent = c.text;
        text.hidden = !c.text;
        button.hidden = !c.button;
        if (c.button) {
          button.textContent = c.button.label;
          button.disabled = c.button.disabled;
          button.id = `${c.button.action}-button`;
        }
        fillChoices(choiceRow, c.choices ?? null);
      }
      banner.hidden = !model.banner;
      banner.textContent = model.banner ?? '';
      banner.toggleAttribute('data-live', model.banner === ON_AIR); // the live dot
    },
  };
}
