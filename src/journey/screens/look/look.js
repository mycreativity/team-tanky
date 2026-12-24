// J05: your look (#275, #322), from the hangar's Change look and the profile. The unit on the turntable (the stage) wears the look; a tap on a
// sticker or a camo puts it on the tank, the parked units and the flag at once, and saves it (look.set shows before its answer: store.js; an
// error puts the old one back with a toast and asks the server again). A locked one is shown in the same way, as a preview that is never
// sent: it ends with a tap on an own one, another tab or leaving. The cards at the bottom are the units of the loadout in the look that is
// shown (stage/cards.js); a tap puts that unit on the turntable. No Save button: back returns to the hangar. The tank turns by dragging.
// The panel slides out on its handle or by a swipe (J05g, #427): the title, the line and the cards go too, a preview stays.
// A camo for sale shows its price on the tile and, while it is looked at, its plate (J05r to J05v, #472): Buy asks first, waits for
// the server, and the army wears it at once; the store's `busy` makes a second tap send nothing.
// The panel's parts are the first look's (J02b, first_look.css).

import { h, iconButton, panel, tabs, lookTile, nearPictures, unitCard, slidePanel } from '../../ui/index.js';
import { icon } from '../../../ui/icons.js';
import { unitPicture } from '../../../ui/unit_pictures.js';
import { view, tap, buyTap, afterBuy, SAY, TABS, stickersToPreload } from './model.js';
import { bigPlate } from '../unit/plate.js';
import { createUnitSounds } from '../unit/sounds.js';
import { turntableUnit, stageOf, TURNTABLE_KEY } from '../hangar/model.js';

const small = (name, size) => h('span', { class: 'j-icon', 'aria-hidden': 'true', html: icon(name, size) });
const remember = (kind) => { try { localStorage.setItem(TURNTABLE_KEY, kind); } catch { /* no storage: the hangar takes its own choice */ } };

export default {
  route: 'look', kind: 'screen', css: new URL('./look.css', import.meta.url).href, stage: { frame: 'look', quiet: false },
  create({ router, store, actions, stage, sound = null, toast = () => {} }) {
    const local = { what: 'sticker', inspect: null, kind: null };
    const grid = h('div', { class: 'look-grid', role: 'group' });
    const name = h('h2', { class: 'look-name' }), count = h('span', { class: 'look-count' }), line = h('p', { class: 'look-line' }), or = h('p', { class: 'look-line look-or is-locked', hidden: true });
    const tab = tabs({ items: TABS, selected: 'sticker', label: 'What to change', onChange(id) { local.what = id; local.inspect = null; grid.scrollTop = 0; draw(store.get()); } });
    const mark = h('span', { class: 'look-preview' }, 'Preview'), words = h('span');
    const status = h('p', { class: 'look-status j-goes', role: 'status' }, mark, words);
    const units = h('div', { class: 'look-units j-goes', role: 'group', 'aria-label': 'The units of your loadout' });
    const bar = h('div', { class: 'look-bar', 'aria-hidden': 'true', hidden: true }, h('i')); // the scroll indicator
    const turn = h('div', { class: 'look-turn', 'aria-hidden': 'true' });
    const title = h('h1', { class: 'look-title j-goes' }, 'Your look');
    const box = panel({ tone: 'glass', class: 'j-side look-panel' }, tab, h('div', { class: 'look-head' }, name, count), line, or, grid, bar);
    const el = h('section', { class: 'first-look look-screen', 'aria-label': 'Your look' });
    const buy = h('div', { class: 'un-main look-buy j-slide' });
    const side = slidePanel({ el, box, also: [title, status, units, buy], words: ['Hide the looks', 'Show the looks'], onSlide: (out) => stage?.frame?.(out ? 'full' : 'look') });
    el.append(turn,
      h('div', { class: 'j-safe' },
        h('div', { class: 'look-back' }, iconButton({ name: 'prev', label: 'Back', onTap: () => router.back() })),
        title, status, units, buy, side.handle, box));
    turn.addEventListener('dblclick', () => stage?.home?.()); // back to the first view, as on the unit page
    let key = '', unitsKey = '', lookKey = '', buyKey = '';
    let stopCards = () => {};
    const off = [];
    let mounted = false;
    const sounds = createUnitSounds(sound);

    const pictures = nearPictures(grid);
    function draw(state) {
      const v = view(state, local);
      name.textContent = v.head.name;
      count.textContent = `${v.count.have} of ${v.count.total}`;
      line.textContent = v.head.line;
      or.textContent = v.head.or ?? '';
      or.hidden = !v.head.or; // J05ad: the other way to it
      line.classList.toggle('is-locked', v.head.locked);
      mark.hidden = !v.preview;
      if (words.textContent !== v.status) words.textContent = v.status;
      const nextBuy = JSON.stringify(v.sale);
      if (nextBuy !== buyKey) { buyKey = nextBuy; buy.replaceChildren(...(v.sale ? [bigPlate(v.sale, () => purchase())] : [])); }
      const nextUnits = JSON.stringify(v.units);
      if (nextUnits !== unitsKey) {
        unitsKey = nextUnits;
        const old = new Map([...units.children].map((el) => [el.dataset.kind, el.querySelector('img').src]));
        units.replaceChildren(...v.units.map((u) => {
          const card = unitCard({ name: u.name, src: old.get(u.kind) ?? unitPicture(u.kind), selected: u.selected, off: u.off, onTap: () => turnTo(u.kind) });
          card.dataset.kind = u.kind;
          return card;
        }));
      }
      const nextLook = JSON.stringify([v.look, v.units.map((u) => u.kind)]);
      if (mounted && nextLook !== lookKey) { // the tank, the flag and the cards change together
        lookKey = nextLook;
        stage?.setLook(v.look);
        stopCards();
        stopCards = stage?.cards?.(v.units.map((u) => u.kind), v.look, (kind, src) => { const img = units.querySelector(`[data-kind="${kind}"] img`); if (img) img.src = src; }) ?? (() => {});
      }
      const next = JSON.stringify([v.what, v.tiles.map((t) => [t.id, t.locked, t.price, t.selected, t.chosen, t.inspected])]);
      if (next !== key) { // only when something changed: a rebuilt grid would jump back to the top
        key = next;
        const top = grid.scrollTop;
        grid.replaceChildren(...v.tiles.map((t) => {
          const tile = lookTile({ what: v.what, later: true, name: t.name, src: t.src, selected: t.selected, locked: t.locked, price: t.price, state: t.inspected ? 'is-inspected' : '', onTap: () => choose(t.id) });
          if (t.chosen) tile.append(h('span', { class: 'look-check' }, small('check', 12))); // the one you wear, while a locked one is looked at
          return tile;
        }));
        grid.scrollTop = top;
        pictures();
      }
      bearing();
    }

    /** The thumb of the indicator follows the grid's scroll; the track stands beside the grid. */
    function bearing() {
      const { scrollHeight, clientHeight, scrollTop, offsetTop } = grid;
      bar.hidden = !clientHeight || scrollHeight <= clientHeight + 1;
      if (bar.hidden) return;
      bar.style.top = `${offsetTop + 4}px`; bar.style.height = `${clientHeight - 4}px`;
      const thumb = bar.firstChild;
      thumb.style.height = `${Math.max(16, (clientHeight / scrollHeight) * (clientHeight - 4))}px`;
      thumb.style.top = `${(scrollTop / (scrollHeight - clientHeight)) * (clientHeight - 4 - thumb.offsetHeight)}px`;
    }
    grid.addEventListener('scroll', bearing, { passive: true });

    /** A look opened to be inspected (from a link), or one just bought, may sit outside the grid's window: scroll the grid, only the grid, until it shows. */
    function reveal(which = '.is-inspected') {
      const tile = grid.querySelector(which);
      if (!tile) return;
      const g = grid.getBoundingClientRect(), t = tile.getBoundingClientRect();
      if (t.top < g.top || t.bottom > g.bottom) grid.scrollTop += t.top - g.top - (g.height - t.height) / 2;
    }

    function choose(id) {
      const what = tap(store.get(), local, id);
      if (!what) return;
      local.inspect = what.inspect ?? null;
      if (what.look) actions.setLook(what.look); // at once: the store shows it before the answer, and the stage follows the store
      draw(store.get());
    }

    /** Buy: the question (J05s), then the server. */
    async function purchase() {
      const camo = local.inspect;
      const did = (what) => { const r = buyTap(store.get(), { ...local, what: 'camo', inspect: camo }, what); if (r?.click) sounds.dull(); if (r?.say) toast(SAY[r.say]); return r; };
      if (!did({ button: 'main' })?.ask) return;
      if (await router.dialog('camo_buy', { look: camo }) !== 'yes' || !mounted) return;
      if (!did({ buy: 'yes' })?.buy) return;
      const result = await actions.buyLook(camo);
      const after = afterBuy(result);
      if (after?.resync) actions.refreshPlayer?.(); // no answer: the server's player says whether it went through
      if (!mounted) return;
      if (after) { toast(after.say); sounds.dull(); return; }
      if (!result.ok) return;
      sounds.clang(); // draw() took the plate away and put the tile with the own ones
      reveal('.is-selected');
    }

    /** Another unit of the loadout on the turntable, through the lift; the hangar keeps it. */
    function turnTo(kind) {
      if (local.kind === kind) return;
      local.kind = kind;
      remember(kind);
      stage?.show(kind, { by: 'lift' });
      draw(store.get());
    }

    return {
      el,
      mount(params = {}) {
        if (params.what === 'camo' || params.what === 'sticker') { local.what = params.what; tab.select?.(params.what); }
        if (params.inspect) local.inspect = params.inspect;
        requestAnimationFrame(() => { reveal(); bearing(); pictures(); }); // the size is known once it is on screen
        const { player } = store.get();
        stage?.preloadStickers?.(stickersToPreload(player));
        stage?.setFlag(true);
        local.kind = turntableUnit(player, stage?.kind);
        if (stage?.kind !== local.kind) stage?.show(local.kind, { by: 'stand' });
        mounted = true;
        off.push(stage?.on?.('ready', (kind) => { if (kind !== local.kind) { local.kind = kind; draw(store.get()); } }) ?? (() => {})); // the card of what stands there
        off.push(stage?.turnable?.(turn, {}) ?? (() => {}));
        off.push(store.on((s) => (s.player?.stickers ?? []).join(), () => stage?.preloadStickers?.(stickersToPreload(store.get().player))));
        side.slide(!!params.out); // J05g
        actions.seen?.('look'); // the NEW badge of Change look
        draw(store.get());
      },
      refresh: draw,
      frame: () => (side.out ? 'full' : 'look'),
      unmount() {
        mounted = false;
        stopCards();
        for (const f of off.splice(0)) f();
        const { player } = store.get();
        if (!player) return;
        const want = stageOf(player, local.kind);
        stage?.setLook(want.look); // a preview ends here
        stage?.setParked(want.parked); // another unit may stand on the turntable now: the hangar hears of no change
      },
    };
  },
};
