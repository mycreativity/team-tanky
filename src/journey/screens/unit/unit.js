// The unit page (J04e to J04l, S3; #277, #408): the unit alone in the hall of the live hangar (stage/, #272, #405), never covered; a finger
// takes the camera round it, up and down, two fingers closer; beside Back the full screen (J04o: every button goes until a tap or Back) and
// the roller door; the panel on the
// right with the name and two tabs, Numbers and In the field; one main button below it; previous and next walk through every unit of
// the overview through the lift (J04h). model.js says what is drawn and what a tap does; this file draws it and calls the actions.
//
// Buying waits for the server (actions.buy): nothing is taken off before the answer, so a refused purchase leaves the parts as they
// were, and the store's `busy` makes a second tap send nothing. Bought: a clang, the price drops out of the parts plate and its number
// counts down to what the server says is left; the button becomes Put in loadout (J04f).

import { h, plate, iconButton, partsPlate, panel, tabs as tabBar, levelBars, grouped } from '../../ui/index.js';
import { icon } from '../../../ui/icons.js';
import { isKind } from '../../../sim/kinds.js';
import { unitTable } from '../loadout/model.js';
import { askPlace } from '../loadout/ask.js';
import { stageOf, isTap, TURNTABLE_KEY } from '../hangar/model.js';
import { view, tap, afterBuy, SAY, TABS } from './model.js';
import { createUnitSounds } from './sounds.js';

const COUNT_MS = 650; // the parts count down this long after a purchase
const picture = (kind) => (isKind(kind) ? `assets/ui/units/${kind}.png` : null);
const small = (name, size) => h('span', { class: 'j-icon', 'aria-hidden': 'true', html: icon(name, size) });
const last = () => { try { return localStorage.getItem(TURNTABLE_KEY); } catch { return null; } };
const remember = (kind) => { try { localStorage.setItem(TURNTABLE_KEY, kind); } catch { /* no storage: the hangar takes its own choice */ } };
const calm = () => document.getElementById('journey')?.classList.contains('is-reduced') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const chevron = (name) => h('span', { class: `un-chevron un-chevron-${name}`, 'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="${name === 'prev' ? 'M15.8 3L6 12L15.8 21L18.4 18.3L11.6 12L18.4 5.7Z' : 'M8.2 3L18 12L8.2 21L5.6 18.3L12.4 12L5.6 5.7Z'}"/></svg>` });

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
    let preloaded = false;
    let gone = false; // unmounted: a purchase still on its way draws, sounds and counts nothing any more
    let counting = null; // {raf} while the parts count down
    let full = false, press = null; // J04o: the full screen, and the press that may be the tap that ends it

    // ---- the elements, made once
    const parts = partsPlate({ parts: 0 });
    const drop = h('span', { class: 'un-drop', 'aria-hidden': 'true' });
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
    const prevName = h('span', { class: 'un-near' }), nextName = h('span', { class: 'un-near' }), counter = h('span', { class: 'un-count' });
    const hint = h('p', { class: 'un-hint', 'aria-hidden': 'true' });
    const turn = h('div', { class: 'un-turn', 'aria-label': 'Drag to look round the unit' });
    const fullButton = iconButton({ name: 'fullscreen', label: 'Full screen', onTap: () => setFull(true) });
    const doorButton = iconButton({ name: 'rollerDoor', label: 'Roller door', onTap: () => stage?.door?.() });
    const leave = h('p', { class: 'un-leave', 'aria-hidden': 'true' }, 'Tap to go back');
    const el = h('section', { class: 'unit', 'aria-label': 'Unit' }, turn, hint, leave,
      h('div', { class: 'j-safe' },
        h('div', { class: 'un-back' }, iconButton({ name: 'prev', label: 'Back', onTap: () => router.back() }), fullButton, doorButton),
        short,
        h('div', { class: 'un-parts' }, parts, drop),
        box, main,
        h('nav', { class: 'un-walk', 'aria-label': 'Other units' },
          h('div', { class: 'un-step un-step-prev' }, iconButton({ name: 'prev', label: 'Previous unit', onTap: () => go({ step: -1 }) }), prevName),
          counter,
          h('div', { class: 'un-step un-step-next' }, nextName, iconButton({ name: 'next', label: 'Next unit', onTap: () => go({ step: 1 }) })))));

    function go(what) {
      const state = store.get();
      const r = tap(state, local, what, table);
      if (!r) return;
      if (r.click === 'dull') sounds.dull();
      if (r.say) toast(SAY[r.say]);
      if (r.local) { const was = local.kind; local = r.local; if (local.kind !== was) showUnit('lift'); draw(store.get()); }
      if (r.loadout) {
        if (r.loadout.includes(local.kind)) remember(local.kind); // put in: the hangar shows it on the turntable
        actions.setLoadout(r.loadout); // at once; an error brings the old row back and toasts (app.js)
      }
      if (r.pending) place(r.pending);
      if (r.ask) ask();
    }

    /** J04m: the rack is full. Back to the loadout, whose places pulse; opened from elsewhere, the loadout comes in its place. */
    function place(kind) {
      const stack = router.stack;
      if (stack[stack.length - 2] === 'loadout') { askPlace(kind); router.back(); }
      else router.replace('loadout', { pending: kind, ...(params.units && { units: params.units }) });
    }

    async function ask() {
      const kind = local.kind;
      const answer = await router.dialog('unit_buy', { kind, ...(params.units && { units: params.units }) });
      if (answer !== 'yes' || gone) return;
      const r = tap(store.get(), { ...local, kind }, { buy: 'yes' }, table);
      if (!r) return;
      if (r.say) { toast(SAY[r.say]); return; }
      if (!r.buy) return;
      const before = store.get().player.parts;
      const result = await actions.buy(r.buy); // waits for the server; the store's busy holds a second one back
      const after = afterBuy(result);
      if (after?.resync) actions.refreshPlayer?.(); // no answer: the server's parts say whether it went through
      if (gone) return; // the player went back while it was asked: the store has the answer, this page is no more
      if (after) { toast(after.say); sounds.dull(); return; } // refused: the store still has the server's parts, nothing to put back
      if (!result.ok) return;
      sounds.clang();
      countDown(before, store.get().player?.parts ?? before);
    }

    /** The price drops out of the plate and the number counts down to what is left. */
    function countDown(from, to) {
      if (gone) return;
      if (counting) cancelAnimationFrame(counting.raf);
      drop.textContent = `\u2212${grouped(from - to)}`;
      drop.classList.remove('is-on'); void drop.offsetWidth; drop.classList.add('is-on');
      if (calm() || from <= to) { counting = null; parts.set(to); return; }
      const t0 = performance.now();
      const step = (now) => {
        const k = Math.min(1, (now - t0) / COUNT_MS);
        parts.set(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 2))));
        if (gone) return;
        if (k < 1) counting.raf = requestAnimationFrame(step); else { counting = null; draw(store.get()); }
      };
      counting = { raf: requestAnimationFrame(step) };
    }

    /** The unit onto the turntable: through the lift (the stage does a cross-fade with reduced motion); the neighbours' models load next. */
    function showUnit(by) {
      if (!stage || shownKind === local.kind) return;
      shownKind = local.kind;
      const v = view(store.get(), local, table);
      if (v.empty) return;
      const kind = local.kind;
      stage.show(kind, { by }).then((how) => { if (how === 'missing' && shownKind === kind) moving(false); }); // not awaited: name and numbers change at once, the model follows
      if (!preloaded) { preloaded = true; stage.preload([local.kind, v.next.kind, v.prev.kind, ...v.walk.filter((k) => ![local.kind, v.next.kind, v.prev.kind].includes(k))]); } // every lod1 first, then the lod0 of this one and its neighbours (J04h)
      else stage.preload([local.kind, v.next.kind, v.prev.kind]);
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
      if (!counting) parts.set(v.parts);
      short.hidden = !v.short;
      short.textContent = v.short ?? '';
      const next = JSON.stringify([v.kind, v.tab, v.numbers, v.plus, v.minus, v.building, v.field, v.placed, v.draft, v.index, v.total, v.prev, v.next]);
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
        prevName.textContent = v.prev.name;
        nextName.textContent = v.next.name;
        counter.textContent = `${v.index} of ${v.total}`;
      }
      const b = JSON.stringify(v.button);
      if (b !== mainKey) { mainKey = b; main.replaceChildren(mainOf(v)); }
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
    /** J04o: every button goes and the camera strolls round the unit; a tap, a key or Back brings them again. */
    function setFull(on) {
      if (full === on) return;
      full = on;
      el.classList.toggle('is-full', on);
      el.querySelector('.j-safe').inert = on;
      stage?.frame?.(on ? 'full' : 'unit');
      if (on) { turn.tabIndex = -1; turn.focus({ preventScroll: true }); } else { turn.removeAttribute('tabindex'); fullButton.focus({ preventScroll: true }); }
    }
    turn.addEventListener('pointerdown', (e) => { press = !press && e.isPrimary !== false ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp } : null; }); // a second finger is a pinch, no tap
    turn.addEventListener('pointerup', (e) => {
      const p = press;
      press = null;
      if (full && p?.id === e.pointerId && isTap(p, { x: e.clientX, y: e.clientY, t: e.timeStamp })) setFull(false);
    });
    turn.addEventListener('pointercancel', () => { press = null; });
    turn.addEventListener('dblclick', () => { if (!full) stage?.home?.(); }); // back to the first view
    turn.addEventListener('keydown', (e) => { if (full && ['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); e.stopPropagation(); setFull(false); } });

    const moving = (on) => hint.classList.toggle('is-moving', on); // no hint while the lift moves (J04h): from the stage's 'loading' to its 'ready'
    hint.append(chevron('prev'), h('span', {}, 'Drag to look round'), chevron('next'));

    return {
      el,
      mount() {
        draw(store.get());
        for (const [name, on] of [['loading', true], ['ready', false]]) { const off = stage?.on?.(name, () => moving(on)); if (typeof off === 'function') offs.push(off); }
        showUnit('lift');
        const door = (open) => doorButton.setAttribute('aria-pressed', String(!!open));
        door(stage?.doorOpen ?? true);
        const offDoor = stage?.on?.('door', door);
        if (typeof offDoor === 'function') offs.push(offDoor);
        const off = stage?.turnable?.(turn, { onAngle: looked });
        if (typeof off === 'function') offs.push(off);
        if (params.looked) looked(); // made-up states (J04g)
        if (params.full) setFull(true); // J04o
      },
      refresh(state) { draw(state); },
      frame: () => (full ? 'full' : 'unit'),
      back() { if (!full) return false; setFull(false); return true; }, // the phone's back button ends the full screen first
      unmount() {
        gone = true;
        sized?.disconnect();
        for (const f of offs.splice(0)) f();
        if (counting) cancelAnimationFrame(counting.raf);
        counting = null;
        const { player } = store.get();
        if (stage && player) { const want = stageOf(player, last()).kind; if (stage.kind !== want || stage.busy) stage.show(want, { by: 'stand' }); } // the hangar's own unit back on the turntable
      },
    };
  },
};
