// The How to play card (style.css #how-to-play): the controls on one screen with small line
// drawings (inline SVG, drawn in the interface's tokens by the .htp-* rules), no scrolling at
// 844 x 390, and the tanks' roles in one line under them. Opened from the settings sheet's "How to play" row and from the Play card; closes with
// [x], a tap outside the card and Escape. The backdrop is a sibling of the canvas, so no tap
// reaches the map. DOM only; no canvas frames are asked for.
// Also makeHintsSwitch: the settings row "Show hints again" (see there).

const TANK = (cls, x, y, flip = 1) =>
  `<g class="htp-tank ${cls}" transform="translate(${x} ${y}) scale(${flip * 1.15} 1.15)"><rect x="-10" y="-6" width="20" height="12" rx="2"/><circle r="4.2"/><path d="M4 0H15"/></g>`;
const TAP = (x, y) => `<g class="htp-tap"><circle cx="${x}" cy="${y}" r="7"/><circle cx="${x}" cy="${y}" r="2.2" class="htp-dot"/></g>`;
const RING = (cls, x, y, r) => `<ellipse class="htp-ring ${cls}" cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.62}"/>`;
const svg = (body) => `<svg viewBox="0 0 120 68" width="120" height="68" aria-hidden="true">${body}</svg>`;

/** The two tanks' roles (polish task 19), one line under the cards. */
export const ROLES = 'Heavy: long range, holds ground. Light: fast, strikes up close and from the side.';

export const HOW_TO_PLAY = [
  {
    title: 'Select',
    text: 'Tap a tank of yours to select it. Tap it again to let go.',
    art: svg(`${RING('htp-pale', 56, 38, 22)}${TANK('htp-you', 56, 36)}${TAP(70, 40)}`),
  },
  {
    title: 'Move',
    text: 'Tap the ground to send the selected tanks there. Hills slow you down.',
    art: svg(`${RING('htp-pale', 24, 40, 20)}${TANK('htp-you', 24, 40)}<path class="htp-route" d="M50 40H94"/>${RING('htp-pale', 104, 40, 9)}${TAP(104, 40)}`),
  },
  {
    title: 'Attack',
    text: 'Tap an enemy to attack it. You can only hit what you can see.',
    art: svg(`${TANK('htp-you', 20, 40)}${RING('htp-amber', 92, 40, 22)}${TANK('htp-enemy', 92, 38, -1)}${TAP(104, 42)}`),
  },
  {
    title: 'Rings',
    text: 'Pale: on its way. Amber: attacking; dashed: no sight. Red: no route there.',
    art: svg(`${RING('htp-pale', 20, 30, 15)}${RING('htp-amber', 60, 30, 15)}${RING('htp-red', 100, 30, 15)}`
      + '<g class="htp-note"><text x="20" y="56">go</text><text x="60" y="56">attack</text><text x="100" y="56">refused</text></g>'),
  },
  {
    title: 'The points',
    text: 'Hold 2 of the 3 points: your score runs, and a full score wins. Points earn money for new tanks (bottom right).',
    art: svg('<circle class="htp-fill-you" cx="24" cy="28" r="8"/><circle class="htp-fill-you" cx="60" cy="28" r="12"/><circle class="htp-bar" cx="96" cy="28" r="8"/>'
      + '<g class="htp-note"><text x="24" y="56">point</text><text x="60" y="56">Podium</text><text x="96" y="56">point</text></g>'),
  },
  {
    title: 'Many tanks',
    text: '[All] selects every tank. A double tap selects one kind in view. Hold [Box] and drag to select a few.',
    art: svg(`${RING('htp-pale', 22, 28, 19)}${TANK('htp-you', 22, 26)}${RING('htp-pale', 60, 46, 19)}${TANK('htp-you', 60, 44)}${RING('htp-pale', 98, 28, 19)}${TANK('htp-you', 98, 26)}`
      + `<g class="htp-tap"><circle cx="76" cy="44" r="6"/><circle cx="76" cy="44" r="10"/></g>`),
  },
];

/**
 * @param {{onOpen?: () => void}} [opts]
 * @returns {{element: HTMLElement, open(): void, close(): void, isOpen(): boolean}}
 */
export function createHowToPlay({ onOpen = () => {} } = {}) {
  const root = document.createElement('div');
  root.id = 'how-to-play';
  root.hidden = true;
  const panel = document.createElement('div');
  panel.className = 'htp-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', 'How to play');
  const head = document.createElement('div');
  head.className = 'htp-head';
  const title = document.createElement('h2');
  title.textContent = 'How to play';
  const goal = document.createElement('p');
  goal.textContent = 'Destroy every enemy tank, or hold 2 of the 3 points until your score is full.';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'htp-close';
  close.textContent = '×';
  close.setAttribute('aria-label', 'Close how to play');
  head.append(title, goal, close);
  const grid = document.createElement('div');
  grid.className = 'htp-grid';
  for (const item of HOW_TO_PLAY) {
    const cell = document.createElement('section');
    cell.className = 'htp-cell';
    const art = document.createElement('div');
    art.className = 'htp-art';
    art.innerHTML = item.art; // static markup from this file
    const h = document.createElement('h3');
    h.textContent = item.title;
    const p = document.createElement('p');
    p.textContent = item.text;
    cell.append(art, h, p);
    grid.append(cell);
  }
  const roles = document.createElement('p');
  roles.className = 'htp-roles';
  roles.textContent = ROLES;
  panel.append(head, grid, roles);
  root.append(panel);
  document.body.append(root);

  let returnTo = null;
  const api = {
    element: root,
    isOpen: () => !root.hidden,
    open() {
      if (!root.hidden) return;
      onOpen();
      returnTo = document.activeElement;
      root.hidden = false;
      close.focus({ preventScroll: true });
    },
    close() {
      if (root.hidden) return;
      root.hidden = true;
      returnTo?.focus?.({ preventScroll: true });
    },
  };
  close.addEventListener('click', () => api.close());
  root.addEventListener('click', (e) => { if (e.target === root) api.close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && api.isOpen()) api.close(); });
  return api;
}

/**
 * The settings rows of this task, for sheet.addRow: "How to play" (opens the card) and the switch
 * "Show hints again". The switch is on while hints are on and some are still unseen; tapping it
 * when on turns hints off, when off turns them on and brings every hint back.
 * @returns {{rows: HTMLElement[], refresh(): void}} refresh: call when the sheet opens
 */
export function makeHintRows({ settings, hints, howToPlay, closeSheet }) {
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'sheet-action';
  const label = document.createElement('span');
  label.className = 'sheet-label';
  label.textContent = 'How to play';
  const value = document.createElement('span');
  value.className = 'sheet-value';
  value.textContent = 'Open';
  open.append(label, value);
  open.addEventListener('click', () => { closeSheet(); howToPlay.open(); });

  const again = document.createElement('button');
  again.type = 'button';
  again.className = 'sheet-switch';
  again.setAttribute('role', 'switch');
  const track = document.createElement('span');
  track.className = 'sheet-track';
  const againLabel = document.createElement('span');
  againLabel.className = 'sheet-label';
  againLabel.textContent = 'Show hints again';
  again.append(againLabel, track);
  const refresh = () => again.setAttribute('aria-checked', String(!!settings.getSetting('hints') && hints.remaining() > 0));
  again.addEventListener('click', () => {
    if (again.getAttribute('aria-checked') === 'true') settings.setSetting('hints', false);
    else { settings.setSetting('hints', true); hints.reset(); }
    refresh();
  });
  refresh();
  return { rows: [open, again], refresh };
}
