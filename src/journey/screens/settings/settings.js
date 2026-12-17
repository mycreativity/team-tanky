// The settings sheet of the hangar (J03e, #274): the battle's sheet (src/ui/settings_sheet.js) in the new look, without Leave the battle,
// with the hangar's rows under Game. The settings are the battle's own (src/ui/settings.js), so a value set here is the one in the battle.

import { h, sheet, tabs, iconButton } from '../../ui/index.js';
import { getSetting, setSetting } from '../../../ui/settings.js';
import { fullscreenActive, fullscreenSupported, toggleFullscreen } from '../../../ui/fullscreen.js';
import { createHowToPlay } from '../../../ui/how_to_play.js';
import { SEEN_KEY, HINTS_RESET_EVENT } from '../../../ui/hints_view.js';
import { pageQuality, storePreset, storeAutoTextures } from '../../../render/preset_choice.js';
import { isApp } from '../../../platform/app.js';
import { TABS, rowsOf, versionLine, oldGameUrl, presetUrl } from './model.js';

let card = null; // How to play: one card for the page, in the journey's top layer
const howToPlay = () => {
  if (!card) { card = createHowToPlay(); document.querySelector('#journey .j-over')?.append(card.element); }
  return card;
};
let version = null;
const versionText = () => (version ??= fetch('version.txt', { cache: 'no-store', signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.text() : 'dev')).catch(() => 'dev'));
const TAB_KEY = 'tanky.tab.settings';

export default {
  route: 'settings', kind: 'sheet', css: new URL('./settings.css', import.meta.url).href,
  create({ store, battle, close, params: given = {} }) {
    const params = new URLSearchParams(location.search);
    const preset = pageQuality(params).preset;
    const env = () => ({
      isApp: isApp(), fullscreen: fullscreenSupported(document), vibrate: typeof navigator !== 'undefined' && !!navigator.vibrate, preset,
      offline: store.get().conn !== 'online', accountRow: false, // the Account row comes with #282
    });
    let selected = null;
    try { selected = sessionStorage.getItem(TAB_KEY); } catch { /* private mode */ }
    if (TABS.includes(given.tab)) selected = given.tab; // a made-up state names its tab
    if (!TABS.includes(selected)) selected = TABS[0];

    const list = h('div', { class: 'settings-rows' });
    const foot = h('p', { class: 'settings-version' });
    const bar = tabs({ items: TABS.map((t) => ({ id: t, label: t })), selected, label: 'Settings', onChange(id) { selected = id; try { sessionStorage.setItem(TAB_KEY, id); } catch { /* kept for this tab only */ } draw(); } });
    const el = sheet({ title: 'Settings', body: [bar, list, foot], onClose: () => close() });
    el.classList.add('settings');
    versionText().then((t) => { foot.textContent = versionLine(t); });

    const label = (row) => h('span', { class: 'row-label' }, row.label, row.note && h('small', {}, row.note));
    const action = (row, onTap) => h('button', { type: 'button', class: 'row row-action', disabled: row.disabled, onclick: onTap }, label(row), h('span', { class: 'row-value' }, row.value));
    function make(row) {
      if (row.type === 'slider') {
        const input = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(getSetting(row.key)), 'aria-label': row.label });
        const fill = () => input.style.setProperty('--value', input.value);
        input.addEventListener('input', () => { setSetting(row.key, Number(input.value)); fill(); });
        fill();
        return h('label', { class: 'row row-slider' }, label(row), input);
      }
      if (row.type === 'switch') {
        const on = () => (row.id === 'fullscreen' ? fullscreenActive(document) : getSetting(row.key));
        const b = h('button', { type: 'button', class: 'row row-switch', role: 'switch', 'aria-checked': String(on()) }, label(row), h('span', { class: 'row-track', 'aria-hidden': 'true' }, h('i')));
        b.addEventListener('click', () => {
          if (row.id === 'fullscreen') { toggleFullscreen(document, screen).finally(() => b.setAttribute('aria-checked', String(on()))); return; }
          setSetting(row.key, !getSetting(row.key));
          b.setAttribute('aria-checked', String(on()));
        });
        return b;
      }
      if (row.type === 'choice') {
        return h('div', { class: 'row row-choice' }, label(row), h('div', { class: 'row-choices', role: 'group', 'aria-label': row.label },
          ...row.choices.map((c) => h('button', { type: 'button', 'aria-pressed': String(c.pressed), onclick: c.pressed ? null : () => choose(c.id) }, c.label))));
      }
      const tap = {
        howto: () => { close(); howToPlay().open(); },
        ai: () => { close(); battle?.({ vs: 'computer' }); }, // gives parts, no rank points; today's lobby path until #279 makes the search
        hintsAgain: () => { try { localStorage.setItem(SEEN_KEY, '[]'); } catch { /* private mode */ } dispatchEvent(new Event(HINTS_RESET_EVENT)); b2.querySelector('.row-value').textContent = 'Done'; },
        oldGame: () => location.replace(oldGameUrl(location.href)),
      }[row.id];
      const b2 = action(row, tap);
      return b2;
    }
    function choose(name) {
      if (name === 'auto') { storePreset(null); storeAutoTextures(null); } 
      const remembered = name === 'auto' ? true : storePreset(name);
      location.replace(presetUrl(location.href, name, remembered)); // the layers are read once, when the scene is built
    }
    function draw() {
      list.replaceChildren(...rowsOf(selected, env()).map(make));
    }
    draw();
    return {
      el,
      refresh() { if (!el.hidden) draw(); },
    };
  },
};
