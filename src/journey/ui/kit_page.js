// The journey's part of ?kit (#267): every component in rest, pressed, focus, disabled and selected, and the hangar's buttons together on
// a stage of 844 x 390, without and with the unsafe edges of a phone (852 x 393, 59 px left and right, 21 px below; ?insets=T,R,B,L sets others).
// Loaded only by src/ui/kit.js.

import * as ui from './index.js';
import { unitName } from '../../ui/names.js';
import { UNIT_KINDS } from '../../sim/kinds.js';
import { createMessage, LOST_TEXT } from '../../ui/messages.js';
import { createStage } from '../stage/placeholder.js';
import hangar from '../screens/hangar/hangar.js';
import { STATES } from '../debug/states.js';
import { STICKERS, CAMOS } from '../data/looks.js';

const { h } = ui;
const HERE = import.meta.url;
const sheets = ['../journey.css', './ui.css', '../stage/stage.css'].map((p) => new URL(p, HERE).href);
const loadCss = (href) => new Promise((done) => { const l = h('link', { rel: 'stylesheet', href }); l.onload = l.onerror = done; document.head.append(l); });
const picture = (kind) => `assets/ui/units/${kind}.png`;
const asset = (name) => `assets/ui/journey/${name}.webp`;

/** One row: the name, then the component in each state that it has. make({state, disabled, selected}) */
function row(name, make, states = ['rest', 'pressed', 'focus', 'disabled', 'selected']) {
  return h('div', { class: 'jk-row', 'data-part': name }, h('h3', {}, name), ...states.map((s) => h('figure', {},
    make({ state: s === 'pressed' || s === 'focus' ? `is-${s}` : s === 'selected' ? 'is-selected' : '', disabled: s === 'disabled', selected: s === 'selected' }), h('figcaption', {}, s))));
}
const box = (name, ...children) => h('div', { class: 'jk-row', 'data-part': name }, h('h3', {}, name), ...children);

function stageBox(name, { width = 844, height = 390, insets = [0, 0, 0, 0] }, ...children) {
  const el = h('div', { class: 'jk-stage', 'data-part': name, style: `width:${width}px;height:${height}px;${['t', 'r', 'b', 'l'].map((s, i) => `--safe-${s}:${insets[i]}px`).join(';')}` });
  const back = h('div', { class: 'j-stage' });
  createStage({ root: back, pictureOf: picture }).show('lynx');
  el.append(back, ...children, insets.some(Boolean) ? h('div', { class: 'jk-unsafe' }) : '');
  const wide = h('div', { class: 'jk-row jk-wide' }, h('h3', {}, name), el);
  new ResizeObserver(() => { el.style.zoom = Math.min(1, wide.clientWidth / width); }).observe(wide);
  return wide;
}

function hangarStage(name, state, size) {
  const screen = hangar.create({ router: { open() {} } });
  screen.refresh(state);
  screen.el.classList.add('j-screen');
  return stageBox(name, size, screen.el);
}

export async function addJourneyKit(root) {
  await Promise.all([...sheets, new URL('./kit_page.css', HERE).href, hangar.css].map(loadCss));
  const given = new URLSearchParams(location.search).get('insets')?.split(',').map(Number);
  const edges = { width: 852, height: 393, insets: given?.length === 4 && given.every(Number.isFinite) ? given : [0, 59, 21, 59] };
  const { ROOKIE, COMMANDER } = { ROOKIE: STATES.J03a.state, COMMANDER: STATES.J03g.state };
  const units = UNIT_KINDS;
  const tile = (kind, over) => (s) => ui.unitTile({ name: unitName(kind), src: picture(kind), onInfo() {}, ...over, ...s });
  const el = h('section', { id: 'journey-kit', 'data-journey-ui': '' },
    h('h2', { class: 'kit-title' }, 'Player journey'),
    h('p', { class: 'kit-text' }, 'The screens outside the battle (?journey=1). Pictures: art/brand-v2/screens.'),
    hangarStage('hangar, new player', ROOKIE, {}),
    hangarStage('hangar, unsafe edges', COMMANDER, edges),
    row('plate yellow', (s) => ui.plate({ label: 'Back to battle', tone: 'yellow', ...s })),
    row('plate steel', (s) => ui.plate({ label: 'Change look', icon: ui.glyph('brush', 20), ...s })),
    row('plate small', (s) => ui.plate({ label: 'Remove', size: 's', ...s })),
    row('plate with a note', (s) => ui.plate({ label: 'Buy \u00b7 300', note: 'You have 1 240', ...s })),
    row('loadout plate', (s) => ui.loadoutPlate(s)),
    box('plate, any width', ...['yellow', 'steel'].flatMap((tone) => [92, 120, 150, 210, 300, 420].map((w) => { const p = ui.plate({ label: String(w), tone }); p.style.width = `${w}px`; return p; }))),
    row('menu', (s) => ui.iconButton({ name: 'menu', label: 'Settings', ...s })),
    row('back', (s) => ui.iconButton({ name: 'prev', label: 'Back', ...s })),
    box('close, next', ui.iconButton({ name: 'close', label: 'Close' }), ui.iconButton({ name: 'next', label: 'Next' })),
    box('parts plate', ui.partsPlate({ parts: 0 }), ui.partsPlate({ parts: 1240 }), ui.partsPlate({ parts: 1234567 })),
    row('profile plate', (s) => ui.profilePlate({ ...COMMANDER.player, ...s }), ['rest', 'pressed', 'focus', 'disabled']),
    box('player block', ui.playerBlock(COMMANDER.player), ui.playerBlock({ ...ROOKIE.player, name: 'Wwwwwwwwwwwwwwww' })),
    row('into battle', (s) => ui.battleBay(s)),
    row('unit tile, own', tile('lynx', { line: 'Escort' })),
    row('unit tile, in the loadout', tile('light', { status: 'placed', line: 'Place 2' })),
    row('unit tile, locked', tile('artillery', { status: 'locked', line: 'Rank 5' })),
    row('unit tile, off for now', tile('viper', { line: 'Escort', off: true })),
    row('unit tile, new', tile('mortar', { line: 'Mortar', isNew: true })),
    row('unit tile, no picture yet', (s) => ui.unitTile({ name: 'Heron', line: 'Howitzer', onInfo() {}, ...s })),
    row('place', (s) => ui.place({ n: 2, name: unitName('light'), src: picture('light'), level: 2, ...s })),
    row('place, free', (s) => ui.place({ n: 6, ...s })),
    box('the rack', ui.panel({ tone: 'steel', class: 'jk-rack' }, ...units.slice(0, 5).map((k, i) => ui.place({ n: i + 1, name: unitName(k), src: picture(k), level: 1 + (i % 3), selected: i === 1 })), ui.place({ n: 6 }))),
    row('sticker tile', (s) => ui.lookTile({ name: 'Wolf', src: asset('small/sticker-7'), ...s })),
    row('sticker tile, locked', (s) => ui.lookTile({ name: 'Flame', src: asset('small/sticker-9'), locked: true, ...s })),
    row('camo tile', (s) => ui.lookTile({ what: 'camo', name: 'Desert', src: asset('camo-2'), ...s })),
    row('camo tile, new and locked', (s) => ui.lookTile({ what: 'camo', name: 'Swamp', src: asset('camo-4'), ...(s.selected || s.disabled ? { locked: true } : { isNew: true }), ...s })),
    box('all insignia and camos', h('div', { class: 'jk-looks' }, ...Array.from({ length: STICKERS.length }, (_, i) => ui.lookTile({ name: `Insignia ${i + 1}`, src: asset(`small/sticker-${i + 1}`) })), ...Array.from({ length: CAMOS.length }, (_, i) => ui.lookTile({ what: 'camo', name: `Camo ${i + 1}`, src: asset(`camo-${i + 1}`) })))),
    box('tabs', h('div', { class: 'jk-tabs' }, ui.tabs({ label: 'Look', items: [{ id: 'sticker', label: 'Insignia' }, { id: 'camo', label: 'Camo' }] })),
      h('div', { class: 'jk-tabs' }, ui.tabs({ label: 'States', items: [{ id: 'a', label: 'Selected' }, { id: 'b', label: 'Pressed' }, { id: 'c', label: 'Focus' }, { id: 'd', label: 'Disabled', disabled: true }], states: { b: 'is-pressed', c: 'is-focus' } }))),
    box('panel', ui.panel({ class: 'jk-panel' }, 'Glass: a list over the hangar.'), ui.panel({ tone: 'steel', class: 'jk-panel' }, 'Steel: the rack, a dialog.')),
    box('progress', h('div', { class: 'jk-bar' }, ...[0, 0.14, 0.6, 1].map((value) => ui.progressBar({ value, label: 'Rank points' })))),
    box('badge', h('span', { class: 'jk-badge' }, ui.badge())),
    stageBox('dialog', {}, ui.dialog({ title: 'Your battle is still running', text: 'You against Kestrel_77, 6:12 to go. Your units keep fighting.', actions: [ui.plate({ label: 'Back to battle', tone: 'yellow' }), ui.plate({ label: 'Give up' })] })),
    stageBox('sheet, tabs', edges, ui.sheet({ title: 'Settings', body: ui.tabs({ label: 'Settings', selected: 'game', items: [{ id: 'sound', label: 'Sound' }, { id: 'display', label: 'Display' }, { id: 'game', label: 'Game' }] }) })),
    (() => { const r = hangarStage('connection lost', { ...COMMANDER, conn: 'offline' }, {}); const s = r.querySelector('.jk-stage'); s.dataset.place = 'hangar'; const n = createMessage('notice'), layer = h('div', { class: 'j-notices' }, n); n.set({ text: LOST_TEXT.offline, tone: 'red' }); s.append(layer); return r; })(),
  );
  root.append(el);
  await Promise.all([...el.querySelectorAll('img')].map((i) => { i.loading = 'eager'; return i.decode().catch(() => {}); }));
}
