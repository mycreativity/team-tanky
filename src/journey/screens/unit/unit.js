// The unit page (J04e to J04l, S3; #277, #408, #427): only about its unit. The unit stands alone in the hall of the live hangar (stage/,
// #272, #405), never covered; a finger takes the camera round it, up and down, two fingers closer. Back, always in sight; the panel with
// the name and two tabs, Numbers and In the field; and one plate, only for a unit the player does not have: Buy, or when it opens. The
// panel has a handle: a tap on it or a swipe slides the panel out of the picture, the plate with it (J04o); the unit glides to the middle
// and the camera strolls round it. Into and out of the loadout is the loadout's. model.js says what is drawn and what a tap does.
//
// Buying waits for the server (actions.buy): the store's `busy` makes a second tap send nothing. Bought: a clang, and the plate goes.

import { h, plate, iconButton, panel, tabs as tabBar, levelBars } from '../../ui/index.js';
import { icon } from '../../../ui/icons.js';
import { isKind } from '../../../sim/kinds.js';
import { unitTable } from '../loadout/model.js';
import { stageOf, TURNTABLE_KEY } from '../hangar/model.js';
import { view, tap, afterBuy, SAY, TABS } from './model.js';
import { createUnitSounds } from './sounds.js';

const SWIPE = 32; // px sideways that slide the panel
const picture = (kind) => (isKind(kind) ? `assets/ui/units/${kind}.png` : null);
const small = (name, size) => h('span', { class: 'j-icon', 'aria-hidden': 'true', html: icon(name, size) });
const last = () => { try { return localStorage.getItem(TURNTABLE_KEY); } catch { return null; } };
const chevron = (name, size = 14) => h('span', { class: `un-chevron un-chevron-${name}`, 'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor"><path d="${name === 'prev' ? 'M15.8 3L6 12L15.8 21L18.4 18.3L11.6 12L18.4 5.7Z' : 'M8.2 3L18 12L8.2 21L5.6 18.3L12.4 12L5.6 5.7Z'}"/></svg>` });

/** The main button as a steel plate that is not a button (locked: J04i). */
const notePlate = (label) => h('div', { class: `plate plate-steel plate-l un-plate is-locked${label.length > 18 ? ' is-long' : ''}`, role: 'note' },
  h('span', { class: 'plate-art', 'aria-hidden': 'true' }, h('i')), h('span', { class: 'plate-face' }, small('lock', 17), h('span', { class: 'plate-words' }, h('span', { class: 'plate-label' }, label))));

export default {
  route: 'unit', kind: 'screen', css: new URL('./unit.css', import.meta.url).href, stage: { frame: 'unit', quiet: false },
  create({ router, store, actions, stage, sound = null, toast = () => {}, params = {} }) {
    const table = unitTable(params.units ?? []).map((u) => ({ ...u, src: u.src ?? picture(u.kind) }));
    let local = { kind: params.kind, tab: params.tab === 'field' ? 'field' : 'numbers' };
    const sounds = createUnitSounds(sound);
    const offs = [];
    let key = '', mainKey = '', shownKind = null;
    let gone = false; // unmounted: a purchase still on its way draws and sounds nothing any more
    let out = false; // J04o: the panel is slid out of the picture

    // ---- the elements, made once
    const short = h('p', { class: 'un-short', role: 'status', hidden: true });
    const name = h('h1', { class: 'un-name' });
    const badge = h('span', { class: 'un-badge' }, small('check', 14), 'In loadout');
    const draft = h('span', { class: 'un-draft' }, 'Draft');
    const kindLine = h('p', { class: 'un-kind' });
    const tabEl = tabBar({ items: TABS, selected: local.tab, label: 'About the unit', onChange: (id) => go({ tab: id }) });
    tabEl.classList.add('un-tabs');
    const body = h('div', { class: 'un-body' });
    const box = panel({ tone: 'glass', class: 'j-side un-panel' }, tabEl, h('header', { class: 'un-head' }, name, badge, draft), kindLine, body);
    const main = h('div', { class: 'un-main' });
    const hint = h('p', { class: 'un-hint', 'aria-hidden': 'true' });
    const turn = h('div', { class: 'un-turn', 'aria-label': 'Drag to look round the unit' });
    const handle = h('button', { type: 'button', class: 'un-handle', onclick: () => slide(!out) }, h('span', { class: 'j-panel un-handle-face', 'aria-hidden': 'true' }, chevron('next', 23)));
    const el = h('section', { class: 'unit', 'aria-label': 'Unit' }, turn, hint,
      h('div', { class: 'j-safe' },
        h('div', { class: 'un-back' }, iconButton({ name: 'prev', label: 'Back', onTap: () => router.back() })),
        short, main, handle, box));

    function go(what) {
      const state = store.get();
      const r = tap(state, local, what, table);
      if (!r) return;
      if (r.click === 'dull') sounds.dull();
      if (r.say) toast(SAY[r.say]);
      if (r.local) { local = r.local; draw(store.get()); }
      if (r.ask) ask();
    }

    async function ask() {
      const kind = local.kind;
      const answer = await router.dialog('unit_buy', { kind, ...(params.units && { units: params.units }) });
      if (answer !== 'yes' || gone) return;
      const r = tap(store.get(), { ...local, kind }, { buy: 'yes' }, table);
      if (!r) return;
      if (r.say) { toast(SAY[r.say]); return; }
      if (!r.buy) return;
      const result = await actions.buy(r.buy); // waits for the server; the store's busy holds a second one back
      const after = afterBuy(result);
      if (after?.resync) actions.refreshPlayer?.(); // no answer: the server's parts say whether it went through
      if (gone) return; // the player went back while it was asked: the store has the answer, this page is no more
      if (after) { toast(after.say); sounds.dull(); return; } // refused: the store still has the server's parts, nothing to put back
      if (!result.ok) return;
      sounds.clang(); // draw() took the plate away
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
        h('dl', { class: 'un-rows' }, ...v.numbers.map((r) => h('div', { class: 'un-row' },
          h('dt', {}, r.name), h('dd', { class: 'un-bar', style: `--bar: ${r.bar}`, 'aria-hidden': 'true' }, h('i')), h('dd', { class: 'un-value' }, r.value)))),
        h('ul', { class: 'un-points' }, v.plus && h('li', { class: 'is-plus' }, v.plus), v.minus && h('li', { class: 'is-minus' }, v.minus)),
        h('p', { class: 'un-building' }, v.building),
      ];
    }
    const field = (v) => [...v.field.map((f) => h('section', { class: `un-field un-field-${f.id}` }, h('h2', {}, f.title), h('p', {}, f.text))), v.building && h('p', { class: 'un-building' }, v.building)]; // J04f: the building line is at the foot of this tab too (#347)

    function mainOf(v) {
      const b = v.button;
      if (b.mode === 'locked') return notePlate(b.label);
      const p = plate({ label: b.label, tone: b.tone, size: 'l', note: b.note ?? null, busy: !!b.busy, onTap: () => go({ button: 'main' }) });
      p.classList.add('un-plate', `is-${b.mode}`);
      if (b.off) { p.classList.add('is-off'); p.setAttribute('aria-disabled', 'true'); } // grey, still tappable: the tap clicks or says why
      return p;
    }

    function draw(state) {
      const v = view(state, local, table);
      if (v.empty) return;
      short.hidden = !v.short;
      short.textContent = v.short ?? '';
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
      if (b !== mainKey) { mainKey = b; main.replaceChildren(...(v.button ? [mainOf(v)] : [])); }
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
    /** J04o: the panel and the plate slide out to the right, the handle to the edge of the screen; and back. */
    function slide(on) {
      const was = out;
      out = on;
      el.classList.toggle('is-out', on);
      for (const x of [box, main, short]) x.inert = on;
      handle.setAttribute('aria-expanded', String(!on));
      handle.setAttribute('aria-label', on ? 'Show the numbers' : 'Hide the numbers');
      if (on !== was) stage?.frame?.(on ? 'full' : 'unit');
    }
    /** A swipe that begins on `x` slides the panel its way; the click that ends it does nothing more. */
    function swipes(x) {
      let from = null, swiped = false;
      x.addEventListener('pointerdown', (e) => { from = { id: e.pointerId, x: e.clientX, y: e.clientY }; swiped = false; });
      x.addEventListener('pointermove', (e) => {
        if (from?.id !== e.pointerId) return;
        const dx = e.clientX - from.x, dy = e.clientY - from.y;
        if (Math.abs(dx) < SWIPE || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
        from = null; swiped = true;
        if ((dx > 0) !== out) slide(dx > 0);
      });
      for (const end of ['pointerup', 'pointercancel']) x.addEventListener(end, () => { from = null; });
      x.addEventListener('click', (e) => { if (swiped) { swiped = false; e.preventDefault(); e.stopPropagation(); } }, true);
    }
    swipes(box); swipes(handle);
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
        slide(!!params.out); // J04o
      },
      refresh(state) { draw(state); },
      frame: () => (out ? 'full' : 'unit'),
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
