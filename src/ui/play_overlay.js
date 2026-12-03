// The online page's lobby layer over the island (style.css #play-overlay): a card in the middle
// that never blocks the rest of the screen, so the island can be panned and zoomed behind it.
//   connecting           "Connecting…", [Play] greyed
//   idle                 [Play]
//   (Play tapped)        [Play] greyed, "Joining…", until the server answers
//   waiting              "Waiting for the other player…"
//   full (lobby state)   "Match in progress" as a small banner: a third visitor watches the island
//   playing              nothing; "Reconnecting…" as a small banner while the connection is lost
//   ended                the end screen. With Task 7's match HUD (src/ui/match_hud.js, its own end
//                        screen and [Rematch]) only a banner "Waiting for the other player…"
//                        once this player asked for the rematch; without it a card of its own:
//                        "You win" / "You lose" / "Draw", the reason, [Rematch].
// overlayModel is pure (Node tests); createPlayOverlay writes the DOM only when the model changes.
// It also keeps <html data-lobby> at the lobby state ('connecting' before a welcome): style.css
// hides the [All] button unless it is 'playing', which only a seated player gets (a third
// visitor's state is 'full').

const TITLE = 'Team Tanky';
const REASONS = {
  eliminated: 'Every tank of one side was destroyed.',
  plateau: 'The plateau was held when the time ran out.',
  health: 'Time is up: the side with more armour left wins.',
  draw: 'Nobody came out ahead.',
  ended: 'The match was ended.',
};

/** "You win" / "You lose" / "Draw" for the player of `side`. */
export function resultTitle(result, side) {
  if (!result || result.winner === null || result.winner === undefined) return 'Draw';
  return result.winner === side ? 'You win' : 'You lose';
}

/**
 * What the overlay shows. `s`: {connected, state (the lobby state of the last welcome, or null
 * before one), joining (Play tapped, no answer yet), side, rematch ([side 0 asked, side 1
 * asked]), result, endHud (Task 7's match HUD draws the end screen)}.
 * @returns {{card: null | {title, text, button: null | {label, action, disabled}}, banner: string|null}}
 */
export function overlayModel(s) {
  const { connected = false, state = null, joining = false, side = null, rematch = null, result = null, endHud = false } = s;
  const lost = state !== null && !connected;
  const banner = (text) => ({ card: null, banner: lost ? 'Reconnecting…' : text });
  if (state === null) {
    return { card: { title: TITLE, text: 'Connecting…', button: { label: 'Play', action: 'play', disabled: true } }, banner: null };
  }
  switch (state) {
    case 'idle':
      return {
        card: { title: TITLE, text: joining ? 'Joining…' : lost ? 'Reconnecting…' : '', button: { label: 'Play', action: 'play', disabled: joining || !connected } },
        banner: null,
      };
    case 'waiting':
      return { card: { title: TITLE, text: lost ? 'Reconnecting…' : 'Waiting for the other player…', button: null }, banner: null };
    case 'full':
      return banner('Match in progress');
    case 'playing':
      return banner(null);
    case 'ended': {
      const asked = side === 0 || side === 1 ? !!rematch?.[side] : false;
      if (endHud) return banner(asked ? 'Waiting for the other player…' : null);
      const reason = REASONS[result?.reason] ?? '';
      return {
        card: {
          title: result ? resultTitle(result, side) : '', // no title until the result is drawn
          text: asked ? 'Waiting for the other player…' : reason,
          button: { label: 'Rematch', action: 'rematch', disabled: asked || !connected },
        },
        banner: lost ? 'Reconnecting…' : null,
      };
    }
    default:
      return banner(null);
  }
}

/**
 * @param {{onPlay: () => void, onRematch: () => void}} handlers
 * @returns {{element: HTMLElement, set(s): void, readonly model: object}}
 */
export function createPlayOverlay({ onPlay, onRematch }) {
  const element = document.createElement('div');
  element.id = 'play-overlay';
  const card = document.createElement('div');
  card.className = 'play-card';
  card.setAttribute('role', 'dialog');
  const title = document.createElement('h1');
  const text = document.createElement('p');
  const button = document.createElement('button');
  button.type = 'button';
  card.append(title, text, button);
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

  let key = '';
  let model = null;
  return {
    element,
    get model() { return model; },
    set(s) {
      model = overlayModel(s);
      // for style.css (the [All] button only while playing), screenshots and checks; before the
      // early return: 'playing' and 'ended' under Task 7's HUD can give the same model
      document.documentElement.dataset.lobby = s.state ?? 'connecting';
      const k = JSON.stringify(model);
      if (k === key) return;
      key = k;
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
          action = c.button.action;
          button.id = `${c.button.action}-button`;
        }
      }
      banner.hidden = !model.banner;
      banner.textContent = model.banner ?? '';
    },
  };
}
