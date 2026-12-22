// The rewards (J10a after a victory, J10b after a defeat or a draw, J10c a new rank, J10d new units; #281, #305): a dialog over the hangar, which
// stays in sight (its turntable too) behind a dimmed backdrop. Closing it (the X, a tap on the backdrop, Back) is the result seen (flow.finish).
// J10a/b: the lines come in one by one (200 ms each), the parts count up in the plate top right, then the bar fills; a tap skips to the end.
// Then each new rank (J10c, in order) and the new units (J10d) come by themselves, and after them Into battle works (the same search as the
// hangar's). With reduced motion everything is there at once.
// Every number is the server's (result/model.js); the flow (result/flow.js) keeps the step, so a dialog that is put back starts there.

import { h, plate, panel, partsPlate, glyph, lookTile, iconButton } from '../../ui/index.js';
import { rewardsView, rankView, unitsView, looksView, stepsOf } from '../result/model.js';
import { stageOf, TURNTABLE_KEY } from '../hangar/model.js';
import { icon } from '../../../ui/icons.js';
import { unitPicture } from '../../../ui/unit_pictures.js';
import { createRewardSounds } from './sounds.js';
import { shortOffer } from '../unit/model.js';

export const LINE_MS = 200, PARTS_MS = 900, BAR_MS = 700, NEXT_MS = 1200; // the count, and the pause before J10c or J10d

const calm = () => document.getElementById('journey')?.classList.contains('is-reduced') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const last = () => { try { return localStorage.getItem(TURNTABLE_KEY); } catch { return null; } };
const ease = (t) => 1 - (1 - t) ** 3;
/** A grey button that can still be tapped: the tap does what the screen says (skip the count, go on). */
const grey = (el, off) => { el.classList.toggle('is-off', !!off); if (off) el.setAttribute('aria-disabled', 'true'); else el.removeAttribute('aria-disabled'); };

export default {
  route: 'rewards', kind: 'dialog', css: new URL('./rewards.css', import.meta.url).href,
  create({ store, router, stage, actions, battle, close = () => {}, sound = null, params = {} }) {
    const state0 = store.get();
    const r = (state0.results ?? []).find((x) => x.id === params.id) ?? null;
    const flow = params.flow ?? null;
    const memo = flow?.memo(params.id) ?? { step: null, counted: false };
    const steps = stepsOf(r);
    let at = typeof memo.step === 'number' ? memo.step : Math.max(0, steps.indexOf(params.step ?? 'count'));
    let counted = memo.counted || at > 0;
    let frame = 0, timer = 0, gone = false, unitShown = false, away = false;
    const sounds = createRewardSounds(sound);

    const el = h('section', { class: 'rewards', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Rewards' });
    if (!r || !steps.length) return { el, mount() { queueMicrotask(() => finish()); } };

    const final = rewardsView(r, state0.catalog), during = rewardsView(r, state0.catalog, { counting: true }); // a new rank shows from J10c on
    let v = during;
    // ---- J10a/b
    // the store's player already holds the parts after the battle (the server sends it with the result; the hangar behind shows the total), while
    // the plate counts up from v.parts.from: the pill is worked out from v.parts.to and appears when the count is done (#342)
    const shortLine = state0.player ? shortOffer({ ...state0, player: { ...state0.player, parts: final.parts.to } })?.text ?? null : null;
    const pill = shortLine ? h('p', { class: 'j-short', hidden: !counted }, shortLine) : null;
    const parts = partsPlate({ parts: counted ? v.parts.to : v.parts.from });
    const lines = v.lines.map((l) => h('div', { class: `rw-line rw-${l.id}` }, h('span', { class: 'rw-label' }, l.label), h('span', { class: 'rw-note' }, l.note), h('span', { class: 'rw-value' }, l.value)));
    const old = h('i', { class: 'rw-old' }), fresh = h('i', { class: 'rw-new' });
    const rankName = h('span', { class: 'rw-rank-name' }), nextLine = h('span', { class: 'rw-next' });
    const bar = h('div', { class: 'rw-bar', role: 'progressbar', 'aria-label': 'Rank points to the next rank', 'aria-valuemin': 0, 'aria-valuemax': 100 }, old, fresh);
    const intoBattle = plate({ label: 'Into battle', tone: 'yellow', size: 'l', icon: glyph('play', 26), onTap: tapBattle });
    const x = iconButton({ name: 'close', label: 'Close', onTap: () => { if (!advance()) finish(); } });
    x.classList.add('rw-close');
    const earned = h('div', { class: 'rw-earned' },
      panel({ tone: 'steel', class: 'rw-panel' },
        x,
        h('h1', { class: 'rw-title' }, v.title),
        h('div', { class: 'rw-lines' }, ...lines, v.nothing ? h('p', { class: 'rw-nothing' }, v.nothing) : null),
        h('div', { class: 'rw-rank' }, rankName, nextLine),
        bar),
      h('div', { class: 'rw-buttons' }, intoBattle));
    // ---- J10c and J10d: made when their step comes
    const pane = h('div', { class: 'rw-pane' });
    const counter = h('div', { class: 'rw-count' }, parts, pill);
    // J10a/b: the counting plate stands exactly on the hangar's own, which is hidden meanwhile (journey.css), so the parts are on the screen
    // once, with a long name or on any screen size (#382). Measured when a size changes, never per frame; without it rewards.css has the place.
    let watch = null;
    const onHangar = () => {
      const own = globalThis.document?.querySelector('.hangar .player-block .parts-plate');
      const at = own?.getBoundingClientRect(), safe = counter.parentElement?.getBoundingClientRect();
      if (!at?.width || !safe) return;
      counter.style.top = `${at.top - safe.top}px`;
      counter.style.right = `${safe.right - at.right}px`;
      parts.style.width = `${at.width}px`;
      parts.style.height = `${at.height}px`;
    };
    // a tap beside the panel: skips the count, then closes (on J10a/b only; J10c and J10d have their buttons)
    const backdrop = h('div', { class: 'rw-backdrop', onclick: () => { if (step() === 'count' && !counted) done(); else if (step() === 'count') next(); else if (step() === 'done') finish(); } });
    el.append(backdrop, h('div', { class: 'j-safe' }, counter, earned, pane));

    const setBar = (to) => { old.style.transform = `scaleX(${v.bar.from})`; fresh.style.left = `${v.bar.from * 100}%`; fresh.style.transform = `scaleX(${Math.max(0, to - v.bar.from) / Math.max(1e-6, 1 - v.bar.from)})`; };
    const step = () => steps[at];

    function draw() {
      const s = step();
      el.dataset.step = s.split(':')[0];
      const onEarned = s === 'count' || s === 'done';
      earned.hidden = !onEarned;
      backdrop.hidden = !onEarned;
      pane.hidden = onEarned;
      el.dataset.code = onEarned ? v.code : s === 'units' || s === 'looks' ? 'J10d' : 'J10c';
      const ready = s === 'done';
      grey(intoBattle, !ready);
      if (onEarned) drawEarned(); else if (s === 'units') drawUnits(); else if (s === 'looks') drawLooks(); else drawRank(Number(s.slice(5)));
      if (s !== 'units') unitBack();
    }

    function drawEarned() {
      v = step() === 'done' ? final : during;
      rankName.textContent = v.rankLine;
      nextLine.textContent = v.toNext;
      bar.setAttribute('aria-valuenow', String(Math.round(v.bar.to * 100)));
      if (counted) { for (const l of lines) l.classList.add('is-in'); parts.set(v.parts.to); setBar(v.bar.to); if (pill) pill.hidden = false; return; }
      count();
    }

    /** The count: lines, then parts, then the bar; requestAnimationFrame only while something moves. */
    function count() {
      if (calm()) { done(); return; }
      setBar(v.bar.from);
      parts.set(v.parts.from);
      const t0 = performance.now();
      const linesEnd = lines.length * LINE_MS, partsEnd = linesEnd + PARTS_MS, end = partsEnd + BAR_MS;
      const tick = (t) => {
        frame = 0;
        if (gone || counted) return;
        const e = t - t0;
        lines.forEach((l, i) => l.classList.toggle('is-in', e >= i * LINE_MS));
        const p = Math.min(1, Math.max(0, (e - linesEnd) / PARTS_MS));
        parts.set(Math.round(v.parts.from + (v.parts.to - v.parts.from) * ease(p)));
        const b = Math.min(1, Math.max(0, (e - partsEnd) / BAR_MS));
        setBar(v.bar.from + (v.bar.to - v.bar.from) * ease(b));
        if (e >= end) { done(); return; }
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }

    /** The end of the count (also a tap, or reduced motion): every line, the server's total on the plate, the bar full. */
    function done() {
      cancelAnimationFrame(frame); frame = 0;
      counted = true;
      memo.counted = true;
      for (const l of lines) l.classList.add('is-in');
      parts.set(v.parts.to);
      setBar(v.bar.to);
      if (pill) pill.hidden = false;
      if (step() === 'count') timer = setTimeout(() => { timer = 0; next(); }, NEXT_MS); // J10c, J10d or the buttons come by themselves
    }

    function next() {
      clearTimeout(timer); timer = 0;
      if (at >= steps.length - 1) return;
      at++;
      memo.step = at;
      draw();
    }

    function drawRank(id) {
      const k = rankView(r, id, store.get().catalog);
      const more = at < steps.length - 2; // another rank or the units come after this one
      const buttons = more || !k.looks.length
        ? [plate({ label: more ? 'Next' : 'Continue', tone: 'yellow', size: 'l', onTap: next })]
        : [plate({ label: 'Later', size: 'l', onTap: next }), plate({ label: 'Show my look', tone: 'yellow', size: 'l', onTap: () => { next(); openOver('look', 'look'); } })];
      pane.replaceChildren(
        h('img', { class: 'rw-was', alt: '', src: k.before }), h('img', { class: 'rw-now', alt: '', src: k.figure }),
        h('div', { class: 'rw-text rw-rank-text' },
          h('p', { class: 'rw-kicker' }, k.rank), h('h1', { class: 'rw-big' }, k.name), h('p', { class: 'rw-say' }, k.line),
          k.looks.length ? h('div', { class: 'rw-also' }, h('p', { class: 'rw-also-head' }, 'Also new'),
            h('div', { class: 'rw-looks' }, ...k.looks.map((x) => lookTile({ what: x.what, name: x.name, src: x.src, disabled: true })), h('span', { class: 'rw-looks-line' }, k.looksLine))) : null),
        h('div', { class: 'rw-buttons rw-buttons-wide' }, ...buttons));
      pane.classList.toggle('is-calm', calm());
      sounds.drum(); // the new figure steps into the light
    }

    /** J10d for the looks of a deed (no new rank): what earned them, the looks, Later or Show my look. */
    function drawLooks() {
      const k = looksView(r);
      pane.replaceChildren(
        h('div', { class: 'rw-text rw-units-text rw-deed-text' },
          h('p', { class: 'rw-kicker' }, k.kicker), h('h1', { class: 'rw-big rw-big-units' }, k.title), h('p', { class: 'rw-say' }, k.text),
          h('div', { class: 'rw-looks rw-deed-looks' }, ...k.looks.map((x) => h('span', { class: 'rw-deed-look' },
            lookTile({ what: x.what, name: x.name, src: x.src, disabled: true }), h('span', { class: 'rw-looks-line' }, x.name))),
            k.more ? h('span', { class: 'rw-looks-line' }, `and ${k.more} more`) : null)),
        h('div', { class: 'rw-buttons rw-buttons-wide' },
          plate({ label: 'Later', size: 'l', onTap: next }),
          plate({ label: 'Show my look', tone: 'yellow', size: 'l', onTap: () => { next(); openOver('look', 'look'); } })));
      pane.classList.toggle('is-calm', calm());
    }

    function drawUnits() {
      const u = unitsView(r, params.units ?? []);
      pane.replaceChildren(
        h('div', { class: 'rw-text rw-units-text' },
          h('p', { class: 'rw-kicker' }, u.rank), h('h1', { class: 'rw-big rw-big-units' }, u.title), h('p', { class: 'rw-say' }, u.text),
          h('div', { class: 'rw-units' }, ...u.units.map((x) => h('div', { class: 'rw-unit' },
            h('span', { class: 'rw-unit-picture' }, x.src ? h('img', { src: unitPicture(x.kind), 'data-unit': x.kind, alt: '' }) : h('span', { class: 'rw-unit-blank j-icon', 'aria-hidden': 'true', html: icon('unit', 34) })),
            h('span', { class: 'rw-unit-words' }, h('span', { class: 'rw-unit-name' }, x.name), h('span', { class: 'rw-unit-role' }, x.role)))))),
        h('div', { class: 'rw-buttons rw-buttons-wide' },
          plate({ label: 'Later', size: 'l', onTap: next }),
          plate({ label: 'To the loadout', tone: 'yellow', size: 'l', onTap: () => { next(); openOver('loadout', 'loadout'); } })));
      if (u.show && stage && !unitShown) {
        unitShown = true;
        stage.frame('unit');
        stage.show(u.show, { by: calm() ? 'stand' : 'lift' });
      }
    }

    /** The hangar's own unit back on the turntable after J10d. */
    function unitBack() {
      if (!unitShown) return;
      unitShown = false;
      stage?.frame('hub');
      const p = store.get().player;
      if (p) stage?.show(stageOf(p, last()).kind, { by: 'stand' });
    }

    /** The look or the loadout over this screen; back comes here, to the buttons. NEW goes when it is open, as from the hangar. */
    function openOver(route, news) {
      away = true;
      router.open(route).then((ok) => { if (ok && store.get().player?.news?.[news]) actions?.seen?.(news); });
    }

    /** The result is seen (here and on the server) and the dialog goes; the router puts the hangar back on its own. */
    function finish(then) {
      flow?.finish(params.id, null);
      close(null);
      if (then === 'battle') battle?.();
    }

    /** Back and the X: skip the count, then step on through J10c and J10d; false on the last step (the caller closes). */
    function advance() {
      const s = step();
      if (s === 'count') { if (!counted) done(); else next(); return true; }
      if (s !== 'done') { next(); return true; }
      return false;
    }

    function tapBattle() {
      const s = step();
      if (s === 'count') { if (!counted) done(); else next(); return; } // grey: a tap skips the count, or goes on
      if (s === 'done') finish('battle');
    }

    // a tap anywhere during the count skips to its end (the buttons handle their own tap)
    el.addEventListener('pointerdown', (e) => { if (step() === 'count' && !counted && !e.target.closest?.('.rw-buttons, .rw-close, .rw-backdrop')) done(); });

    return {
      el,
      keepsBack: true, // Back goes through the steps first (the router closes the dialog itself when back() answers false)
      mount() {
        draw();
        if (globalThis.ResizeObserver) {
          watch = new ResizeObserver(onHangar); // also once, right after the first layout
          watch.observe(el);
          const block = globalThis.document?.querySelector('.hangar .player-block');
          if (block) watch.observe(block);
        }
      },
      refresh() { // back from the look or the loadout: the hangar's frame again
        if (!away) return;
        away = false;
        stage?.frame(step() === 'units' ? 'unit' : 'hub');
        stage?.quiet(false);
      },
      back() {
        if (advance()) return true;
        flow?.finish(params.id, null); // seen; the router takes this dialog away itself (false), so no second step in the history
        return false;
      },
      unmount() { gone = true; watch?.disconnect(); cancelAnimationFrame(frame); frame = 0; clearTimeout(timer); timer = 0; unitBack(); },
      get step() { return step(); },
      get plate() { return parts; },
    };
  },
};
