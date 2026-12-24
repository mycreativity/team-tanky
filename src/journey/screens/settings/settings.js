// The settings sheet of the hangar (J03e, #274): the battle's sheet (src/ui/settings_sheet.js) in the new look, without Leave the battle,
// with the hangar's rows under Game. The settings are the battle's own (src/ui/settings.js), so a value set here is the one in the battle.

import { h, sheet, tabs, iconButton } from '../../ui/index.js';
import { getSetting, setSetting } from '../../../ui/settings.js';
import { fullscreenActive, fullscreenSupported, toggleFullscreen } from '../../../ui/fullscreen.js';
import { SEEN_KEY, HINTS_RESET_EVENT } from '../../../ui/hints_view.js';
import { pageQuality, storePreset, storeAutoTextures } from '../../../render/preset_choice.js';
import { developerVisible } from '../../../ui/settings_sheet.js';
import { isApp } from '../../../platform/app.js';
import { SAY } from '../hangar/model.js';
import { switchesOf } from '../../switches.js';
import { TABS, rowsOf, versionLine, oldGameUrl, presetUrl } from './model.js';

let version = null;
const versionText = () => (version ??= fetch('version.txt', { cache: 'no-store', signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.text() : 'dev')).catch(() => 'dev'));
const TAB_KEY = 'wolfram.tab.settings';

export default {
  route: 'settings', kind: 'sheet', css: new URL('./settings.css', import.meta.url).href,
  create({ store, battle, close, router, toast = () => {}, params: given = {} }) {
    const params = new URLSearchParams(location.search);
    const preset = pageQuality(params).preset;
    const env = () => ({
      isApp: isApp(), fullscreen: fullscreenSupported(document), vibrate: typeof navigator !== 'undefined' && !!navigator.vibrate, preset,
      offline: store.get().conn !== 'online', ai: switchesOf(store.get()).ai, aiDifficulty: getSetting('aiDifficulty'), accountRow: false, developer: developerVisible(params), // the Account row comes with #282
    });
    let selected = null;
    try { selected = sessionStorage.getItem(TAB_KEY); } catch { /* private mode */ }
    if (TABS.includes(given.tab)) selected = given.tab; // a made-up state names its tab
    if (!TABS.includes(selected)) selected = TABS[0];

    const list = h('div', { class: 'settings-rows' });
    const foot = h('p', { class: 'settings-version' });
    const bar = tabs({ items: TABS.map((t) => ({ id: t, label: t })), selected, label: 'Settings', onChange(id) { selected = id; try { sessionStorage.setItem(TAB_KEY, id); } catch { /* kept for this tab only */ } draw(); } });
    const el = sheet({ title: 'Settings', body: [list, foot], onClose: () => close() });
    el.querySelector('.sheet-body').before(bar); // the tabs stay in sight; the rows and the version line scroll under them
    el.classList.add('settings');
    versionText().then((t) => { foot.textContent = versionLine(t); });

    const label = (row) => h('span', { class: 'row-label' }, row.label, row.note && h('small', {}, row.note));
    const action = (row, onTap) => h('button', { type: 'button', class: `row row-action${row.disabled ? ' is-off' : ''}`, 'aria-disabled': row.disabled ? 'true' : null, 'data-row': row.id, onclick: onTap }, label(row), h('span', { class: 'row-value' }, row.value));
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
          ...row.choices.map((c) => h('button', { type: 'button', 'aria-pressed': String(c.pressed), onclick: c.pressed ? null : () => (row.id === 'aiDifficulty' ? chooseAi(c.id) : choose(c.id)) }, c.label))));
      }
      const tap = {
        howto: () => { close(); router.open('howto'); }, // the card is a router entry: back closes it
        ai: () => { if (store.get().conn !== 'online') { toast(SAY[store.get().conn === 'maintenance' ? 'maintenance' : 'offline']); return; } close(); battle?.({ vs: 'computer', difficulty: getSetting('aiDifficulty') }); }, // gives parts, no rank points; no search: J07 says it is the computer (trip.js, #283)
        hintsAgain: () => { try { localStorage.setItem(SEEN_KEY, '[]'); } catch { /* private mode */ } dispatchEvent(new Event(HINTS_RESET_EVENT)); b2.querySelector('.row-value').textContent = 'Done'; },
        oldGame: () => location.replace(oldGameUrl(location.href)),
      }[row.id];
      const b2 = action(row, tap);
      return b2;
    }
    function chooseAi(name) { setSetting('aiDifficulty', name); draw(); } // #302: kept on the device, sent with Fight the AI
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
      // Not drawn again: a slider that is being dragged and the key that has the focus stay. Only what depends on the connection changes.
      refresh() {
        const ai = list.querySelector('[data-row="ai"]');
        if (selected === 'Game' && !!ai !== switchesOf(store.get()).ai) { draw(); return; }
        if (!ai) return;
        const off = store.get().conn !== 'online';
        ai.classList.toggle('is-off', off);
        if (off) ai.setAttribute('aria-disabled', 'true'); else ai.removeAttribute('aria-disabled');
      },
    };
  },
};
