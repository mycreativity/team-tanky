// The unit page (J04e to J04i, S3; #277, #408, #427, #487): only about its unit. The unit stands alone in the hall of the live hangar (stage/,
// #272, #405), never covered; a finger takes the camera round it, up and down, two fingers closer. Back, always in sight; the panel with
// the name and two tabs, Numbers and In the field; and one plate: PUT IN LOADOUT for a unit that is the player's, or where it unlocks. The
// panel has a handle: a tap on it or a swipe slides the panel out of the picture, the plate with it (J04o); the unit glides to the middle
// and the camera strolls round it. Out of the loadout is the loadout's. model.js says what is drawn and what a tap does.
//
// PUT IN LOADOUT is saved at once: the plate goes and the badge comes (J04g), with a clang when the server has it; with a full loadout it opens there (J04s).

import { h, iconButton, panel, tabs as tabBar, levelBars, slidePanel } from '../../ui/index.js';
import { icon } from '../../../ui/icons.js';
import { isShown } from '../../../sim/kinds.js';
import { unitTable } from '../loadout/model.js';
import { stageOf, TURNTABLE_KEY } from '../hangar/model.js';
import { putHere } from '../loadout/put.js';
import { view, tap, SAY, TABS } from './model.js';
import { bigPlate } from './plate.js';
import { createUnitSounds } from './sounds.js';

const picture = (kind) => (isShown(kind) ? `assets/ui/units/${kind}.png` : null);
const small = (name, size) => h('span', { class: 'j-icon', 'aria-hidden': 'true', html: icon(name, size) });
const last = () => { try { return localStorage.getItem(TURNTABLE_KEY); } catch { return null; } };
const chevron = (name, size = 14) => h('span', { class: `un-chevron un-chevron-${name}`, 'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor"><path d="${name === 'prev' ? 'M15.8 3L6 12L15.8 21L18.4 18.3L11.6 12L18.4 5.7Z' : 'M8.2 3L18 12L8.2 21L5.6 18.3L12.4 12L5.6 5.7Z'}"/></svg>` });

export default {
  route: 'unit', kind: 'screen', css: new URL('./unit.css', import.meta.url).href, stage: { frame: 'unit', quiet: false },
  create({ router, store, actions, stage, sound = null, toast = () => {}, params = {} }) {
    const table = unitTable(params.units ?? []).map((u) => ({ ...u, src: u.src ?? picture(u.kind) }));
    let local = { kind: params.kind, tab: params.tab === 'field' ? 'field' : 'numbers' };
    const sounds = createUnitSounds(sound);
    const offs = [];
    let key = '', mainKey = '', shownKind = null, gone = false;

    // ---- the elements, made once
    const name = h('h1', { class: 'un-name' });
    const badge = h('span', { class: 'un-badge' }, small('check', 14), 'In loadout');
    const draft = h('span', { class: 'un-draft' }, 'Draft');
    const kindLine = h('p', { class: 'un-kind' });
    const tabEl = tabBar({ items: TABS, selected: local.tab, label: 'About the unit', onChange: (id) => go({ tab: id }) });
    tabEl.classList.add('un-tabs');
    const body = h('div', { class: 'un-body' });
    const box = panel({ tone: 'glass', class: 'j-side un-panel' }, tabEl, h('header', { class: 'un-head' }, name, badge, draft), kindLine, body);
    const main = h('div', { class: 'un-main j-slide' });
    const hint = h('p', { class: 'un-hint', 'aria-hidden': 'true' });
    const turn = h('div', { class: 'un-turn', 'aria-label': 'Drag to look round the unit' });
    const el = h('section', { class: 'unit', 'aria-label': 'Unit' });
    // J04o: the panel and the plate slid out of the picture, the unit in the middle
    const side = slidePanel({ el, box, also: [main], words: ['Hide the numbers', 'Show the numbers'], onSlide: (out) => stage?.frame?.(out ? 'full' : 'unit') });
    el.append(turn, hint,
      h('div', { class: 'j-safe' },
        h('div', { class: 'un-back' }, iconButton({ name: 'prev', label: 'Back', onTap: () => router.back() })),
        main, side.handle, box));

    function go(what) {
      const state = store.get();
      const r = tap(state, local, what, table);
      if (!r) return;
      if (r.say) { sounds.dull(); toast(SAY[r.say]); }
      if (r.local) { local = r.local; draw(store.get()); }
      if (r.put) putHere({ store, actions, router, toast }, sounds, r.put, { params: params.units && { units: params.units }, here: () => !gone }); // draw() takes the plate away at once; a save that fails brings it back
    }

    /** The unit comes up through the lift (the stage does a cross-fade with reduced motion). */
    function showUnit(by) {
      if (!stage || shownKind === local.kind) return;
      shownKind = local.kind;
      const kind = local.kind;
      if (view(store.get(), local, table).empty) return;
      stage.show(kind, { by }).then((how) => { if (how === 'missing' && shownKind === kind) moving(false); }); // not awaited: the name and the numbers are there at once
    }

    function numbers(v) {
      if (!v.numbers) return [h('p', { class: 'un-none' }, 'The numbers come when this unit is built.'), h('p', { class: 'un-building' }, v.building)];
      return [
        h('dl', { class: 'un-rows' }, ...v.numbers.map((r) => h('div', { class: r.bar === null ? 'un-row is-words' : 'un-row' },
          h('dt', {}, r.name), r.bar !== null && h('dd', { class: 'un-bar', style: `--bar: ${r.bar}`, 'aria-hidden': 'true' }, h('i')), h('dd', { class: 'un-value' }, r.value)))),
        h('ul', { class: 'un-points' }, v.plus && h('li', { class: 'is-plus' }, v.plus), v.minus && h('li', { class: 'is-minus' }, v.minus)),
        h('p', { class: 'un-building' }, v.building),
      ];
    }
    const field = (v) => [...v.field.map((f) => h('section', { class: `un-field un-field-${f.id}` }, h('h2', {}, f.title), h('p', {}, f.text))), v.building && h('p', { class: 'un-building' }, v.building)]; // J04f: the building line is at the foot of this tab too (#347)

    function draw(state) {
      const v = view(state, local, table);
      if (v.empty) return;
      const next = JSON.stringify([v.kind, v.tab, v.numbers, v.plus, v.minus, v.building, v.field, v.placed, v.draft]);
      if (next !== key) {
        key = next;
        name.textContent = v.name;
        badge.hidden = !v.placed;
        draft.hidden = !v.draft;
        kindLine.replaceChildren(levelBars(v.bars), h('span', {}, `${v.level} \u00b7 ${v.role}`));
        tabEl.select(v.tab);
        body.dataset.tab = v.tab;
        body.replaceChildren(...(v.tab === 'field' ? field(v) : numbers(v)));
        fit();
      }
      const b = JSON.stringify(v.button);
      if (b !== mainKey) { mainKey = b; main.replaceChildren(...(v.button ? [bigPlate(v.button, () => go({ button: 'main' }))] : [])); }
    }

    /** Words that do not fit the panel (a long text of a unit to come, the Mantis's #246) are set tighter, never cut (#283). */
    function fit() {
      body.classList.remove('is-tight');
      if (body.clientHeight > 0 && body.scrollHeight > body.clientHeight + 0.5) body.classList.add('is-tight');
    }
    const sized = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null; // a turned phone, the safe edges, the fonts arriving
    sized?.observe(body);

    /** The hint has done its work once the player looked round (J04g): it stays away for as long as this page is open. */
    const looked = () => hint.classList.add('is-gone');
    turn.addEventListener('dblclick', () => stage?.home?.()); // back to the first view

    const moving = (on) => hint.classList.toggle('is-moving', on); // no hint while the lift moves (J04h): from the stage's 'loading' to its 'ready'
    hint.append(chevron('prev'), h('span', {}, 'Drag to look round'), chevron('next'));

    return {
      el,
      mount() {
        draw(store.get());
        for (const [name, on] of [['loading', true], ['ready', false]]) { const off = stage?.on?.(name, () => moving(on)); if (typeof off === 'function') offs.push(off); }
        showUnit('lift');
        const off = stage?.turnable?.(turn, { onAngle: looked });
        if (typeof off === 'function') offs.push(off);
        if (params.looked) looked(); // made-up states (J04g)
        side.slide(!!params.out); // J04o
      },
      refresh(state) { draw(state); },
      frame: () => (side.out ? 'full' : 'unit'),
      unmount() {
        gone = true;
        sized?.disconnect();
        for (const f of offs.splice(0)) f();
        const { player } = store.get();
        if (stage && player) { const want = stageOf(player, last()).kind; if (stage.kind !== want || stage.busy) stage.show(want, { by: 'stand' }); } // the hangar's own unit back on the turntable
      },
    };
  },
};
