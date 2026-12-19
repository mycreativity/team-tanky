// J05a to c: your look (#275), from the hangar's Change look and the profile. The unit on the turntable (the stage) wears the look; a tap on a
// sticker or a camo puts it on the tank, the parked units and the flag at once, and saves it (look.set shows before its answer: store.js; an
// error puts the old one back with a toast and asks the server again). A locked one says how to get it (J05c) and the tank keeps its own.
// No Save button: back returns to the hangar. The tank turns by dragging. The layout is the first look's (J02b, first_look.css).

import { h, iconButton, panel, plate, tabs, lookTile } from '../../ui/index.js';
import { icon } from '../../../ui/icons.js';
import { view, tap, TABS, SAVED, stickersToPreload } from './model.js';
import { turntableUnit } from '../hangar/model.js';

const small = (name, size) => h('span', { class: 'j-icon', 'aria-hidden': 'true', html: icon(name, size) });

export default {
  route: 'look', kind: 'screen', css: new URL('./look.css', import.meta.url).href, stage: { frame: 'look', quiet: false },
  create({ router, store, actions, stage }) {
    const local = { what: 'sticker', inspect: null };
    const grid = h('div', { class: 'look-grid', role: 'group' });
    const name = h('h2', { class: 'look-name' }), count = h('span', { class: 'look-count' }), line = h('p', { class: 'look-line' });
    const tab = tabs({ items: TABS, selected: 'sticker', label: 'What to change', onChange(id) { local.what = id; local.inspect = null; grid.scrollTop = 0; draw(store.get()); } });
    const saved = h('p', { class: 'look-saved' }, SAVED);
    const opens = plate({ label: '', tone: 'steel', size: 'l', icon: small('lock', 22), disabled: true, state: 'look-opens' }); // says how; nothing to tap
    const foot = h('div', { class: 'look-foot' }, saved, opens);
    const bar = h('div', { class: 'look-bar', 'aria-hidden': 'true', hidden: true }, h('i')); // the scroll indicator
    const turn = h('div', { class: 'look-turn', 'aria-hidden': 'true' });
    const el = h('section', { class: 'first-look look-screen', 'aria-label': 'Your look' },
      turn,
      h('div', { class: 'j-safe' },
        h('div', { class: 'look-back' }, iconButton({ name: 'prev', label: 'Back', onTap: () => router.back() })),
        h('h1', { class: 'look-title' }, 'Your look'),
        panel({ tone: 'glass', class: 'look-panel' }, tab, h('div', { class: 'look-head' }, name, count), line, grid, bar),
        foot));
    let key = '';
    const off = [];

    function draw(state) {
      const v = view(state, local);
      name.textContent = v.head.name;
      count.textContent = `${v.count.have} of ${v.count.total}`;
      line.textContent = v.head.line;
      line.classList.toggle('is-locked', v.head.locked);
      saved.hidden = !!v.plate;
      opens.hidden = !v.plate;
      opens.querySelector('.plate-label').textContent = v.plate ?? '';
      opens.classList.toggle('is-long', (v.plate ?? '').length > 16); // 'Destroy 17,000 enemy units' fits the plate in smaller letters
      const next = JSON.stringify([v.what, v.tiles.map((t) => [t.id, t.locked, t.selected, t.chosen, t.inspected])]);
      if (next !== key) { // only when something changed: a rebuilt grid would jump back to the top
        key = next;
        const top = grid.scrollTop;
        grid.replaceChildren(...v.tiles.map((t) => {
          const tile = lookTile({ what: v.what, name: t.name, src: t.src, selected: t.selected, locked: t.locked, state: t.inspected ? 'is-inspected' : '', onTap: () => choose(t.id) });
          if (t.chosen) tile.append(h('span', { class: 'look-check' }, small('check', 12))); // the one you wear, while a locked one is looked at
          return tile;
        }));
        grid.scrollTop = top;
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

    /** A look opened to be inspected (from a link) may sit below the fold: scroll the grid, only the grid, until it shows. */
    function reveal() {
      const tile = grid.querySelector('.is-inspected');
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

    /** The look onto the stage: the tank, the parked units and the flag change together. */
    function onStage() {
      const { player } = store.get();
      if (player) stage?.setLook({ sticker: player.sticker, camo: player.camo });
    }

    return {
      el,
      mount(params = {}) {
        if (params.what === 'camo' || params.what === 'sticker') { local.what = params.what; tab.select?.(params.what); }
        if (params.inspect) local.inspect = params.inspect;
        requestAnimationFrame(() => { reveal(); bearing(); }); // the size is known once it is on screen
        const { player } = store.get();
        stage?.preloadStickers?.(stickersToPreload(player));
        stage?.setFlag(true);
        onStage();
        if (!stage?.kind) stage?.show(turntableUnit(player), { by: 'stand' });
        off.push(stage?.turnable?.(turn, {}) ?? (() => {}));
        off.push(store.on((s) => `${s.player?.sticker}|${s.player?.camo}`, onStage));
        off.push(store.on((s) => (s.player?.stickers ?? []).join(), () => stage?.preloadStickers?.(stickersToPreload(store.get().player))));
        actions.seen?.('look'); // the NEW badge of Change look
        draw(store.get());
      },
      refresh: draw,
      unmount() { for (const f of off.splice(0)) f(); },
    };
  },
};
