// The online page's lobby layer over the island (style.css #play-overlay). Outside a match it is
// the start screen (polish task 13, brand B #108): a key art picture over the whole screen (one of
// KEY_ART, picked at random each time the menu opens; START_BACKDROP switches back to the live
// island drift) with a dark scrim on its left, and on that scrim one column: the mark, the
// wordmark, the tagline, the level line ("Tableland · 1 v 1 · Up to 15 min"), [Into battle],
// [Fight the AI] and two quiet buttons, How to play and Settings. While the art is up
// <html data-start="art"> tells main.js to stop the drift and the sea's frames (nothing of the
// island shows); otherwise data-start="on" and the camera drifts (render/drift.js).
//   connecting           "Tuning in…", the buttons greyed, the cards greyed
//   idle                 [Into battle] (online) and [Fight the AI] (a closed match against the bot,
//                        server/lobby.js), the island cards (src/net/levels.js: one per level; with two
//                        or more they are a choice under the level line, the chosen one marked; with
//                        one, no card: the level line names that island)
//   (Play tapped)        the buttons greyed, "Taking your seat…", until the server answers
//   idle, locked         the island is set already (the other player tapped Play first): no choice,
//                        "This match is on <name>." under the level line; [Into battle] stays
//   loading              "Building the arena…" (the page is moving to another island; the loading
//                        screen of task 09 covers it)
//   waiting              the waiting card in the middle over the drifting island: the island strip
//                        (levelPicture) with the level line, You, "VS", an empty seat with a "?",
//                        a progress mark that slides and never fills (style.css .play-wait), so it
//                        tells nothing about when or whether anyone joins, and "Finding you an
//                        opponent… the crowd is restless."
//   full (lobby state)   a third visitor: the same card at the bottom, without seats: "On air" with
//                        the live dot and "A match is on <name>. Look around."; the island can be
//                        looked around
//   playing              nothing; "Lost the signal. Tuning back in…" as a small banner while the connection is lost
//   reconnecting         on the start screen: the status line says so and the buttons are greyed
//   ended                the end screen. With Task 7's match HUD (src/ui/match_hud.js, its own end
//                        screen and [Fight again]) only a banner "Waiting for the other team…"
//                        once this player asked for the rematch; without it a card of its own:
//                        "Victory" / "Defeat" / "Stalemate", the reason, [Fight again]. Either way the
//                        level choice sits under [Fight again] (endChoices; syncEndChoice puts it on
//                        Task 7's card): the current level pressed at first; the first to tap
//                        it names the next match's level, and once somebody asked the
//                        buttons show that level and are greyed (`endLocked`).
// syncMatchHud keeps Task 7's match HUD in step with the lobby (see there).
// overlayModel is pure (Node tests); createPlayOverlay writes the DOM only when the model changes.
// It also keeps <html data-lobby> at the lobby state ('connecting' before a welcome): style.css
// hides [Box] unless it is 'playing', which only a seated player gets (a third
// visitor's state is 'full'); and <html data-start> ('art' or 'on') while the start screen is up.

import { RULES } from '../sim/rules.js';
import { levelPicture } from '../net/levels.js';
import { cleanProfile, avatarUrl } from '../net/profile.js';

// Brand B's voice (art/brand-v2/directions.mjs 'b') for the buttons and the result; the status lines keep the Host's words.
const PLAY = 'Into battle';
const PLAY_BOT = 'Fight the AI';
export const REMATCH = 'Fight again';
const RECONNECTING = 'Lost the signal. Tuning back in…';
const WAITING_REMATCH = 'Waiting for the other team…';
export const ON_AIR = 'On air';
export const TAGLINE = 'Steel, smoke and one island.';
export const WAITING = 'Finding you an opponent… the crowd is restless.';
/** The player's own seat on the waiting card without a profile (set's `profile`, issue #109: the name and avatar replace it). */
export const YOU = 'You';

/**
 * Behind the start screen's menu: 'art' (a key art picture, the screen's own) or 'island' (today's
 * live drift over the island). The one switch.
 */
export const START_BACKDROP = 'art';
/** The key art pool (assets/ui/keyart, from art/brand-v2/img): every picture keeps its left 40 % calm and dark. */
export const KEY_ART = ['forged', 'command', 'convoy', 'scorpion', 'salvage'].map((n) => `assets/ui/keyart/${n}.jpg`);

/** A key art picture at random (`rand` in [0, 1)), another than `last` when the pool has more than one. */
export function pickKeyArt(rand = Math.random, last = null, pool = KEY_ART) {
  const from = pool.length > 1 ? pool.filter((p) => p !== last) : pool;
  return from[Math.min(from.length - 1, Math.floor(rand() * from.length))] ?? null;
}

/** "Tableland · 1 v 1 · Up to 15 min": the start screen's and the waiting card's level line for an island card. */
export function levelLine(card) {
  return card ? `${card.title} · 1 v 1 · ${card.length}` : '';
}
export const REASONS = {
  base: 'A side lost its HQ and Workshop.',
  damage: 'Time is up: the side whose buildings took less damage wins.',
  draw: 'Nobody came out ahead.',
  left: 'Your opponent left the match.',
  ended: 'The show was stopped.',
};

/** "Victory" / "Defeat" / "Stalemate" for the player of `side` (brand B's voice). */
export function resultTitle(result, side) {
  if (!result || result.winner === null || result.winner === undefined) return 'Stalemate';
  return result.winner === side ? 'Victory' : 'Defeat';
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
 * @returns {{card: null | {title, text, button, choices?}, start: null | {view, status, live, wait,
 *   button, button2, pick, cards: [{name, title, size, blurb, length, picture, selected, disabled}],
 *   note, links}, banner: string|null}}
 *   `card` is the end screen's card in the middle; `start` the start screen, whose `view` is 'menu'
 *   (the column over the key art: connecting, idle, joining, loading), 'waiting' (the waiting card)
 *   or 'watch' (a third visitor's card at the bottom).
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
    start: { view: 'menu', status: '', live: false, wait: false, button: null, button2: null, links: true, ...cards, ...fields },
    banner: null,
  });
  if (loading) return start({ status: 'Building the arena…' }, islandCards({ levels, choice, island: null, off: true }));
  if (state === null) {
    return start({
      status: 'Tuning in…', button: { label: PLAY, action: 'play', disabled: true }, button2: { label: PLAY_BOT, action: 'playBot', disabled: true },
    }, islandCards({ levels, choice, off: true }));
  }
  switch (state) {
    case 'idle': {
      const off = joining || !connected || held;
      return start({
        status: joining ? 'Taking your seat…' : lost ? RECONNECTING : '',
        button: { label: PLAY, action: 'play', disabled: off },
        button2: { label: PLAY_BOT, action: 'playBot', disabled: off },
      }, islandCards({ levels, choice, island: locked ? island : null, off }));
    }
    case 'waiting':
      return start({ view: 'waiting', status: lost ? RECONNECTING : WAITING, wait: !lost },
        islandCards({ levels, choice, island }));
    case 'full':
      return start({ view: 'watch', status: lost ? RECONNECTING : ON_AIR, live: !lost },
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
          button: { label: REMATCH, action: 'rematch', disabled: asked || !connected },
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
 *   onHowToPlay?: () => void, onSettings?: () => void, backdrop?: 'art' | 'island', rand?: () => number}} handlers
 *   onPlayBot: [Fight the AI];
 *   onChoose: an island card (start screen) or a level button (the end card) was tapped;
 *   onHowToPlay, onSettings: the start screen's two quiet buttons (each shown only when given);
 *   backdrop: START_BACKDROP unless given (?kit); rand: the key art draw
 * @returns {{element: HTMLElement, backdrop: HTMLElement, set(s): void, readonly model: object, pictures(): Promise}}
 *   backdrop: the key art layer (#start-art), put in the page just over the island's canvas and its
 *   vignette, under the menu button and the page's messages (?kit places it itself);
 *   pictures(): resolves once the start screen's pictures (the key art, the island) are decoded (or
 *   failed), so the first frame can wait for them (nothing fills in after the loading screen has gone)
 */
export function createPlayOverlay({ onPlay, onPlayBot = () => {}, onRematch, onChoose = () => {}, onHowToPlay = null, onSettings = null,
  backdrop: backdropKind = START_BACKDROP, rand = Math.random }) {
  const make = (tag, className, text) => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  };
  const element = make('div');
  element.id = 'play-overlay';

  // ---- The key art behind the menu (its own layer: see @returns), with the scrim on its left.
  const backdrop = make('div');
  backdrop.id = 'start-art';
  backdrop.hidden = true;
  backdrop.setAttribute('aria-hidden', 'true');
  const art = make('img', 'start-art-picture');
  art.alt = '';
  art.decoding = 'async';
  backdrop.append(art);
  let artSrc = null;

  // ---- The start screen's menu: one column on the scrim.
  const startEl = make('div', 'start-screen');
  startEl.hidden = true;
  const panel = make('div', 'start-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Start');
  const brand = make('div', 'start-brand');
  const mark = make('img', 'start-mark');
  mark.src = 'assets/ui/mark.svg';
  mark.alt = '';
  mark.width = 64;
  mark.height = 64;
  const wordmark = make('h1', 'start-wordmark');
  wordmark.innerHTML = 'Team <span class="wordmark-accent">Tanky</span>';
  const tagline = make('p', 'start-tagline', TAGLINE);
  const level = make('p', 'play-tagline start-level');
  brand.append(mark, wordmark, tagline, level);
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
  islands.append(islandsLabel, cards);
  const actions = make('div', 'start-actions');
  const status = make('p', 'start-status');
  status.setAttribute('role', 'status');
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
  actions.append(status, play, bot, links);
  panel.append(brand, islands, note, actions);

  // ---- The waiting card (and a third visitor's): the island strip, the two seats, the progress mark, the line.
  const waitCard = make('div', 'wait-card');
  waitCard.setAttribute('role', 'dialog');
  const strip = make('div', 'wait-strip');
  const stripPicture = make('img', 'wait-picture');
  stripPicture.alt = '';
  stripPicture.width = 320;
  stripPicture.height = 180;
  stripPicture.decoding = 'async';
  const stripLine = make('p', 'play-tagline wait-level');
  strip.append(stripPicture, stripLine);
  const seats = make('div', 'wait-seats');
  // #109: the player's name and avatar go into .seat-you (its face in .seat-face, the name in .seat-name)
  const seatYou = make('div', 'wait-seat seat-you');
  const seatFace = make('div', 'seat-face');
  const seatPicture = make('img', 'seat-picture');
  seatPicture.alt = '';
  seatPicture.hidden = true;
  seatFace.append(seatPicture);
  const seatName = make('span', 'seat-name', YOU);
  seatYou.append(seatFace, seatName);
  const vs = make('div', 'wait-vs', 'VS');
  vs.setAttribute('aria-hidden', 'true');
  const seatOpen = make('div', 'wait-seat seat-open');
  const empty = make('div', 'seat-face seat-empty', '?');
  empty.setAttribute('aria-hidden', 'true');
  seatOpen.append(empty, make('span', 'seat-name', 'Searching'));
  seats.append(seatYou, vs, seatOpen);
  const wait = make('div', 'play-wait'); // the progress mark (style.css .play-wait, CSS only)
  wait.setAttribute('aria-hidden', 'true');
  const waitStatus = make('p', 'start-status wait-status');
  waitStatus.setAttribute('role', 'status');
  const waitNote = make('p', 'start-note wait-note');
  waitCard.append(strip, seats, wait, waitStatus, waitNote);
  // ---- The profile chip (issue #109): top right, left of the menu button, on the menu: this player's avatar and name.
  const chip = make('div', 'start-profile');
  chip.hidden = true;
  const chipPicture = make('img', 'start-profile-picture');
  chipPicture.alt = '';
  const chipName = make('span', 'start-profile-name');
  chip.append(chipPicture, chipName);
  startEl.append(panel, waitCard, chip);
  let profileKey = '';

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
  const vignette = document.getElementById('vignette');
  if (vignette) vignette.after(backdrop); else document.body.prepend(backdrop);
  document.body.appendChild(element);

  play.addEventListener('click', () => { if (!play.disabled) onPlay(); });
  bot.addEventListener('click', () => { if (!bot.disabled) onPlayBot(); });
  button.addEventListener('click', () => { if (!button.disabled) onRematch(); });

  const decode = (imgs) => Promise.all(imgs.map((img) => img.decode?.().catch(() => {}))).then(() => {});
  let key = '', cardsKey = '';
  let model = null;
  let menuShown = false; // the menu was up at the last change: a new key art only when it opens again
  let decoded = Promise.resolve();
  return {
    element,
    backdrop,
    get model() { return model; },
    pictures() { return decoded; },
    set(s) {
      model = overlayModel(s);
      // for style.css ([Box] and the building menu only while playing), screenshots and checks; before the
      // early return: 'playing' and 'ended' under Task 7's HUD can give the same model
      document.documentElement.dataset.lobby = s.state ?? 'connecting';
      const me = cleanProfile(s.profile);
      const pk = me ? `${me.name}|${me.avatar}` : '';
      if (pk !== profileKey) { // the chip and the own seat: their own key, the model does not carry them
        profileKey = pk;
        chipName.textContent = me?.name ?? '';
        seatName.textContent = me?.name ?? YOU;
        for (const img of [chipPicture, seatPicture]) { if (me) img.src = avatarUrl(me.avatar); else img.removeAttribute('src'); }
        seatPicture.hidden = !me;
        seatFace.classList.toggle('has-picture', !!me);
      }
      chip.hidden = !me || model.start?.view !== 'menu';
      const k = JSON.stringify(model);
      if (k === key) return;
      key = k;
      const st = model.start;
      const menu = !!st && st.view === 'menu';
      const withArt = menu && backdropKind === 'art';
      if (withArt && !menuShown) { // the menu opens: a picture from the pool
        artSrc = pickKeyArt(rand, artSrc);
        art.src = artSrc;
      }
      menuShown = menu;
      backdrop.hidden = !menu; // with the live island behind (START_BACKDROP 'island') it keeps only its scrim, so the menu still reads
      backdrop.dataset.kind = backdropKind;
      art.hidden = !withArt;
      startEl.hidden = !st;
      if (st) document.documentElement.dataset.start = withArt ? 'art' : 'on'; else delete document.documentElement.dataset.start;
      if (st) {
        startEl.dataset.view = st.view;
        const shown = st.cards.find((c) => c.selected) ?? st.cards[0] ?? null; // the island the level line names
        const ck = JSON.stringify([st.pick, st.cards]);
        if (ck !== cardsKey) {
          cardsKey = ck;
          fillCards(cards, islandsLabel, st);
          if (shown && stripPicture.getAttribute('src') !== shown.picture) stripPicture.src = shown.picture;
        }
        decoded = decode([...(withArt ? [art] : []), ...(menu ? cards.querySelectorAll('img') : [stripPicture])]);
        // the menu: a card row only for a choice (one island is named by the level line)
        islands.hidden = !menu || !st.pick;
        level.textContent = levelLine(shown);
        level.hidden = !shown;
        note.textContent = st.note ?? '';
        note.hidden = !menu || !st.note;
        status.textContent = st.status;
        status.hidden = !menu || !st.status;
        play.hidden = !st.button;
        if (st.button) { play.textContent = st.button.label; play.disabled = st.button.disabled; }
        bot.hidden = !st.button2;
        if (st.button2) { bot.textContent = st.button2.label; bot.disabled = st.button2.disabled; }
        links.hidden = !st.links || (!onHowToPlay && !onSettings);
        panel.hidden = !menu;
        panel.dataset.mode = st.button ? 'play' : 'status';
        // the waiting card, and a third visitor's (no seats, no progress mark)
        waitCard.hidden = menu;
        waitCard.dataset.view = st.view;
        stripLine.textContent = levelLine(shown);
        seats.hidden = st.view !== 'waiting';
        wait.hidden = !st.wait;
        waitStatus.textContent = st.status;
        waitStatus.hidden = !st.status;
        waitStatus.toggleAttribute('data-live', st.live); // the live dot
        waitNote.textContent = st.view === 'watch' ? st.note ?? '' : ''; // waiting: the strip names the island already
        waitNote.hidden = !waitNote.textContent;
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
