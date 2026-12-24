// J02b: your look (#273), the last step of the first start. The Jackal stands in the hangar (the stage, through its interface), and a tap
// on a sticker puts it on the flag and the tank at once (look.set shows before its answer: store.js). Six stickers and one camo are open, the
// rest says how to get it. The tank turns by dragging. [To the hangar] saves (setup.done) and the hangar drives the Jackal in (J03d).
// The live sticker and camo on the 3D tank are the stage's (#272, #275); the stand-in shows the sticker on the flag.

import { h, plate, iconButton, glyph, panel, tabs, lookTile, nearPictures } from '../../ui/index.js';
import { view, tap, TABS } from './model.js';
import { turntableUnit } from '../hangar/model.js';
import { errorWords } from '../start/model.js';

export default {
  route: 'first_look', kind: 'screen', css: new URL('./first_look.css', import.meta.url).href, stage: { frame: 'first', quiet: false },
  create({ router, store, actions, stage, toast }) {
    const local = { what: 'sticker', inspect: null };
    const grid = h('div', { class: 'look-grid', role: 'group' });
    const name = h('h2', { class: 'look-name' }), count = h('span', { class: 'look-count' }), line = h('p', { class: 'look-line' }), or = h('p', { class: 'look-line look-or is-locked', hidden: true });
    const subtitle = h('p', { class: 'look-sub' });
    const tab = tabs({ items: TABS, selected: 'sticker', label: 'What to change', onChange(id) { local.what = id; local.inspect = null; grid.scrollTop = 0; draw(store.get()); } });
    const go = plate({ label: 'To the hangar', tone: 'yellow', size: 'l', icon: glyph('play', 26), onTap: done });
    const bar = h('div', { class: 'look-bar', 'aria-hidden': 'true', hidden: true }, h('i')); // the scroll indicator
    const turn = h('div', { class: 'look-turn', 'aria-hidden': 'true' });
    const el = h('section', { class: 'first-look', 'aria-label': 'Your look' },
      turn,
      h('div', { class: 'j-safe' },
        h('div', { class: 'look-back' }, iconButton({ name: 'prev', label: 'Back', onTap: () => router.back() })),
        h('h1', { class: 'look-title' }, 'Your look'), subtitle,
        panel({ tone: 'glass', class: 'look-panel' }, tab, h('div', { class: 'look-head' }, name, count), line, or, grid, bar),
        h('div', { class: 'look-go' }, go)));
    let key = '';
    const off = [];

    const pictures = nearPictures(grid);
    function draw(state) {
      const v = view(state, local);
      subtitle.textContent = v.subtitle;
      name.textContent = v.head.name;
      count.textContent = `${v.count.have} of ${v.count.total}`;
      line.textContent = v.head.progress ? `${v.head.line} · ${v.head.progress}` : v.head.line;
      or.textContent = v.head.or ?? '';
      or.hidden = !v.head.or;
      line.classList.toggle('is-locked', v.head.locked);
      const next = JSON.stringify([v.what, v.tiles.map((t) => [t.id, t.locked, t.selected])]);
      if (next !== key) { // only when something changed: a rebuilt grid would jump back to the top
        key = next;
        const top = grid.scrollTop;
        grid.replaceChildren(...v.tiles.map((t) => lookTile({ what: v.what, later: true, name: t.name, src: t.src, selected: t.selected, locked: t.locked, onTap: () => choose(t.id) })));
        grid.scrollTop = top;
        pictures();
      }
      bearing();
      go.disabled = state.conn !== 'online' || state.busy === 'setup' || !state.player;
      go.classList.toggle('is-busy', state.busy === 'setup');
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

    function choose(id) {
      const what = tap(store.get(), local, id);
      if (!what) return;
      local.inspect = what.inspect ?? null;
      if (what.look) actions.setLook(what.look); // at once: the store shows it before the answer
      draw(store.get());
    }

    async function done() {
      const answer = await actions.setupDone('look');
      if (answer.error === 'busy') return;
      if (answer.ok) { router.home(); return; }
      toast(errorWords(answer.error));
    }

    /** The look onto the stage: the flag and the tank change together, as the stage does. */
    function onStage() {
      const { player } = store.get();
      if (player) stage?.setLook({ sticker: player.sticker, camo: player.camo });
    }

    return {
      el,
      mount() {
        requestAnimationFrame(() => { bearing(); pictures(); }); // the size is known once it is on screen
        stage?.setParked([]);
        stage?.setFlag(true);
        onStage();
        stage?.show(turntableUnit(store.get().player), { by: 'stand' });
        off.push(stage?.turnable?.(turn, {}) ?? (() => {}));
        off.push(store.on((s) => `${s.player?.sticker}|${s.player?.camo}`, onStage));
      },
      refresh: draw,
      back() { router.replace('name', { from: 'look' }); return true; },
      unmount() { for (const f of off.splice(0)) f(); },
    };
  },
};
