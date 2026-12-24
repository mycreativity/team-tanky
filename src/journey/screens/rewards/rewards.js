// The rewards (J10a after a victory, J10b after a defeat or a draw, J10c a new rank and what it brings, J10d a deed's looks; #281, #305, #453): a dialog over the hangar, which
// stays in sight (its turntable and its buttons too) behind a dimmed backdrop. Closing it is the result seen (flow.finish).
// J10a/b: the lines come in one by one (200 ms each), the parts count up in the plate top right, then the bar fills; a tap skips to the end.
// They have no button of their own (the owner, #382): the X and Back close them at once, a tap on the backdrop once the count is over, and
// then the hangar's Into battle is there. The bar is the piece of the Tour of Duty of this battle, with the stops it passed (J10e) and the next one; a tap
// on it opens the road. What is new comes first, by itself or when they are closed: the new rank with its units and looks (J10c; PUT IN LOADOUT is done here, with a full loadout in J04s over it, #487), then the looks of a
// deed (J10d); after the last of those comes the hangar. With reduced motion everything is there at once.
// A new look of the rank figure (#484) comes between the count and J10c: he changes in the hangar beside the panel; a tap skips it and closing never waits for it.
// On a narrow screen (NARROW) the panel would lie over his face: there he changes first, alone in the dimmed hangar, and the panel comes in after it, filled in (J10aa to J10ac).
// Every number is the server's (result/model.js); the flow (result/flow.js) keeps the step, so a dialog that is put back starts there.

import { h, plate, panel, partsPlate, iconButton, grouped, rankFigure } from '../../ui/index.js';
import { rewardsView, rankView, looksView, stepsOf, lookOfBattle, newLooks } from '../result/model.js';
import { img, giftPicture, typeLine, mark } from '../road/parts.js';
import { figureView } from '../hangar/model.js';
import { inWords, isSaved, putInLoadout } from '../loadout/put.js';
import { createRewardSounds } from './sounds.js';

export const LINE_MS = 200, PARTS_MS = 900, BAR_MS = 700, NEXT_MS = 1200; // the count, and the pause before J10c or J10d
export const LIT_MS = 600, LOOK_MS = 1200, STAND_MS = 800; // a new look (#484): sparks, then the blast, then he stands; before J10c or J10d comes he stands a moment longer
export const NARROW = '(max-width: 739.98px) and (orientation: landscape)', PANEL_MS = 400; // ... and there the panel comes this long after the last look
export const PICTURES_MS = 400; // the most a new look waits for its pictures (result/pictures.js); they are there since the result card, as a rule

const calm = () => document.getElementById('journey')?.classList.contains('is-reduced') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => 1 - (1 - t) ** 3;

export default {
  route: 'rewards', kind: 'dialog', css: new URL('./rewards.css', import.meta.url).href,
  create({ store, router, stage, actions, toast = () => {}, close = () => {}, sound = null, params = {} }) {
    const state0 = store.get();
    const r = (state0.results ?? []).find((x) => x.id === params.id) ?? null;
    const flow = params.flow ?? null;
    const memo = flow?.memo(params.id) ?? { step: null, counted: false };
    const steps = stepsOf(r);
    let at = typeof memo.step === 'number' ? memo.step : Math.max(0, steps.indexOf(params.step ?? 'count'));
    let counted = memo.counted || at > 0;
    let frame = 0, timer = 0, gone = false, away = false, placing = null, saving = null; // placing: the unit that a full loadout is open for (J04s); saving: the unit whose save is not answered yet
    const sounds = createRewardSounds(sound);

    const el = h('section', { class: 'rewards', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Rewards' });
    if (!r || !steps.length) return { el, mount() { queueMicrotask(() => finish()); } };

    const final = rewardsView(r, state0.catalog, { player: state0.player }), during = rewardsView(r, state0.catalog, { counting: true, player: state0.player }); // a new rank shows from J10c on
    let v = during;
    // ---- J10a/b
    const parts = partsPlate({ parts: counted ? v.parts.to : v.parts.from });
    const lines = v.lines.map((l) => h('div', { class: `rw-line rw-${l.id}${l.tone ? ` is-${l.tone}` : ''}` }, h('span', { class: 'rw-label' }, l.label), h('span', { class: 'rw-note' }, l.note), h('span', { class: 'rw-value' }, l.value)));
    const old = h('i', { class: 'rw-old' }), fresh = h('i', { class: 'rw-new' });
    const rankName = h('span', { class: 'rw-rank-name' }), nextLine = h('span', { class: 'rw-next' });
    const bar = h('div', { class: 'rw-bar', role: 'progressbar', 'aria-label': 'Your way on your Tour of Duty', 'aria-valuemin': 0, 'aria-valuemax': 100 }, old, fresh);
    const tiles = v.road.tiles.map((t) => {
      const g = t.gift, el = h('span', { class: `rw-stop is-${t.state}`, style: `left:${t.x}px` }, h('i', { class: 'rw-post' }),
        h('span', { class: 'j-cut rw-tile' }, g && giftPicture(g, `is-${g.what}`), g?.what === 'parts' && h('b', {}, `+${grouped(g.parts)}`), mark('far')),
        h('span', { class: 'rw-stop-words' }, h('b', {}, t.head), h('span', {}, t.line)));
      return el;
    });
    const road = h('button', { type: 'button', class: `rw-road${v.road.tiles.length > 2 ? ' is-many' : ''}`, 'aria-label': `On your Tour of Duty: ${v.road.tiles.map((t) => `${t.head}, ${t.line}`).join('. ')}`, onclick: (e) => { e.stopPropagation(); toRoad(); } },
      h('span', { class: 'rw-road-head' }, 'On your Tour of Duty'), v.road.more ? h('span', { class: 'rw-road-more' }, `+${v.road.more} more`) : null, ...tiles, bar);
    const x = iconButton({ name: 'close', label: 'Close', onTap: next });
    x.classList.add('rw-close');
    const earned = h('div', { class: 'rw-earned' },
      panel({ tone: 'steel', class: `rw-panel${v.lines.some((l) => l.id === 'look') ? ' has-look' : ''}` },
        x,
        h('h1', { class: 'rw-title' }, v.title),
        h('div', { class: 'rw-lines' }, ...lines, v.nothing ? h('p', { class: 'rw-nothing' }, v.nothing) : null),
        h('div', { class: 'rw-rank' }, rankName, nextLine),
        road));
    // ---- J10c and J10d: made when their step comes
    const pane = h('div', { class: 'rw-pane' });
    const counter = h('div', { class: 'rw-count' }, parts);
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
    // a tap beside the panel: skips the count, then goes on or closes (on J10a/b only; J10c and J10d have their buttons)
    const backdrop = h('div', { class: 'rw-backdrop', onclick: () => { if (playing) skip(); else if (counted) next(); else done(); } }, h('i'), h('i'));
    el.append(backdrop, h('div', { class: 'j-safe' }, counter, earned, pane));

    // ---- the figure in the hangar behind the panel (#484). It wears what it wore before the battle, then every new look in turn, by itself; the hangar draws it (hangar/model.js figureView).
    const looked = lookOfBattle(r), looks = newLooks(r);
    const first = looks.length > 0 && !!globalThis.matchMedia?.(NARROW).matches; // he first, then the panel; this dialog draws him then, over its dark, and the hangar does not
    const he = first ? rankFigure('hangar-rf rw-he') : null;
    if (he) { el.classList.add('is-first'); backdrop.after?.(he); }
    const alone = (on) => { if (first) { earned.hidden = on; counter.hidden = on; el.classList.toggle('is-alone', on); } };
    let playing = false;
    const wear = (look, moment = null, held = false) => { if (looked) { store.set({ figure: { rank: looked.rank, look, moment, held, ...(first && { over: true }) } }); he?.show(figureView(store.get())?.is ?? null); } };
    /** The end of it: the highest look stands there. */
    function stand(moment = null) {
      playing = false;
      memo.looked = true;
      el.classList.toggle('is-lifted', looks.length > 0);
      el.classList.add('is-told');
      if (looked) wear(looked.to, moment);
    }
    /** Every new look in turn; what comes after it comes when he stands. */
    function change() {
      if (!looks.length || memo.looked || calm()) { stand(); after(NEXT_MS); return; }
      playing = true;
      el.classList.add('is-lifted', 'is-told');
      const play = (k) => {
        wear(looks[k] - 1, 'lit');
        timer = setTimeout(() => {
          wear(looks[k], 'blast');
          timer = setTimeout(() => { if (k + 1 < looks.length) play(k + 1); else { stand('stand'); told(); } }, LOOK_MS - LIT_MS);
        }, LIT_MS);
      };
      const ready = flow?.pictures?.(r);
      if (!ready) { play(0); return; }
      let begun = false;
      const begin = () => { if (begun || gone || !playing) return; begun = true; clearTimeout(timer); play(0); };
      timer = setTimeout(begin, PICTURES_MS);
      ready.then(begin);
    }
    /** He stands: what is next. Alone, the panel, or J10c for who has a new rank; a tap until then skips to it. */
    function told() {
      if (!first) { after(STAND_MS); return; }
      playing = true;
      timer = setTimeout(goOn, promoted() ? STAND_MS : PANEL_MS);
    }
    const promoted = () => !!steps[at + 1]?.startsWith('rank:');
    function goOn() { timer = 0; playing = false; if (promoted()) next(); else { alone(false); after(NEXT_MS); } }
    /** J10c or J10d comes by itself. */
    function after(ms) { timer = more() ? setTimeout(() => { timer = 0; next(); }, ms) : 0; }

    /** The rail up to `to`; a stop the white part comes past gets its tick, with one click of steel (`quiet`: without). */
    const setBar = (to, quiet = false) => {
      const { from, passedAt } = v.road;
      old.style.transform = `scaleX(${from})`; fresh.style.left = `${from * 100}%`; fresh.style.transform = `scaleX(${Math.max(0, to - from) / Math.max(1e-6, 1 - from)})`;
      passedAt.forEach((at, k) => {
        if (to < at || tiles[k].classList.contains('is-in')) return;
        tiles[k].classList.add('is-in');
        tiles[k].querySelector?.('.road-mark')?.replaceWith(mark('done'));
        if (!quiet) sounds.click();
      });
    };
    const step = () => steps[at];

    function draw() {
      const s = step();
      el.dataset.step = s.split(':')[0];
      const onEarned = s === 'count' || s === 'done';
      earned.hidden = !onEarned;
      backdrop.hidden = !onEarned;
      if (he) he.hidden = !onEarned;
      pane.hidden = onEarned;
      el.dataset.code = onEarned ? v.code : s === 'looks' ? 'J10d' : 'J10c';
      if (onEarned) drawEarned(); else if (s === 'looks') drawLooks(); else drawRank(Number(s.slice(5)));
    }

    function drawEarned() {
      v = step() === 'done' ? final : during;
      rankName.textContent = v.rankLine;
      nextLine.textContent = v.toNext;
      bar.setAttribute('aria-valuenow', String(Math.round(v.road.to * 100)));
      const plays = first && !counted && !memo.looked && !calm();
      if (counted || plays) {
        for (const l of lines) l.classList.add('is-in');
        parts.set(v.parts.to); setBar(v.road.to, true);
        if (plays) { counted = memo.counted = true; alone(true); change(); } else if (params.held) hold(params.held); else stand();
        return;
      }
      count();
    }

    /** One moment of a change, standing still: for a picture of it. */
    function hold({ look, moment }) { alone(true); el.classList.add('is-lifted', 'is-told'); wear(look, moment, true); }
    /** A tap while a new look comes: he stands there at once. */
    function skip() { clearTimeout(timer); timer = 0; stand(); if (first) goOn(); else after(STAND_MS); }

    /** The count: lines, then parts, then the bar; requestAnimationFrame only while something moves. */
    function count() {
      if (calm()) { done(); return; }
      setBar(v.road.from, true);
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
        setBar(v.road.from + (v.road.to - v.road.from) * ease(b));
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
      setBar(v.road.to);
      change();
    }

    /** Something new is still to come after this step: a rank (J10c), or a deed's looks (J10d). */
    function more() { return at < steps.length - 2; }

    /** On to what is new; after the last of it, or when there is nothing new, the hangar: J10a does not come back (#382). */
    function next() {
      clearTimeout(timer); timer = 0;
      if (!more()) { finish(); return; }
      cancelAnimationFrame(frame); frame = 0;
      counted = memo.counted = true; // the X while it counts
      stand();
      at++;
      memo.step = at;
      draw();
    }

    /** One new thing as a card: a unit with its type, a camo as its pattern, an insignia, the parts. */
    const card = (g, small) => h('div', { class: `rw-card is-${g.what}` },
      h('span', { class: 'rw-card-picture' }, giftPicture(g)),
      h('span', { class: 'rw-card-words' }, h('b', {}, g.what === 'parts' ? `+${grouped(g.parts)}` : g.name),
        g.what === 'unit' ? typeLine(small ? { ...g, level: '' } : g) : h('small', {}, { camo: 'Camo', sticker: 'Insignia', parts: 'Parts' }[g.what])));
    const go = (b) => {
      if (!b.put) { next(); openOver(b.route, b.news, b.params); return; }
      if (!saving) wait(b.put, putInLoadout({ store, actions, router, toast }, b.put));
    };
    /**
     * J10c waits for `answer` (put.js) with its button grey: in, then on to what is next with a line that says so; else it stays (the reason was toasted) and the button works again.
     * Who tapped Later meanwhile is not taken further.
     */
    async function wait(kind, answer) {
      const from = at;
      saving = kind;
      busy();
      const how = await answer;
      saving = null;
      if (gone) return;
      busy();
      if (how === 'full') { placing = kind; away = true; }
      if (how !== 'in') return;
      if (store.get().player?.news?.loadout) actions?.seen?.('loadout');
      if (at === from) next();
      toast(inWords(store.get(), kind), { good: true });
    }
    const busy = () => { const b = pane.querySelector?.('.rw-put'); if (b) { b.disabled = !!saving; b.classList.toggle('is-busy', !!saving); } };

    const action = (b) => { const el = plate({ label: b.label, tone: 'yellow', size: 'l', onTap: () => go(b) }); if (b.put) el.classList.add('rw-put'); return el; };
    function drawRank(id) {
      const k = rankView(r, id, store.get().catalog), grown = k.old.look > 1 && figureView(store.get());
      const was = grown ? rankFigure('rw-was').show({ ...grown.is, ...k.old, fire: 0, moment: null, held: false }) : h('img', { class: 'rw-was', alt: '', src: k.before }); // stepping back in the last look he reached
      const small = k.gifts.length + (k.more ? 1 : 0) > 2;
      pane.replaceChildren(
        was, h('img', { class: 'rw-now', alt: '', src: k.figure }),
        h('div', { class: 'rw-text rw-rank-text' },
          h('p', { class: 'rw-kicker' }, k.rank), h('h1', { class: 'rw-big' }, k.name), h('p', { class: 'rw-say' }, k.line),
          k.gifts.length ? h('p', { class: 'rw-also-head' }, 'New with this rank') : null,
          h('div', { class: `rw-cards${small ? ' is-tight' : ''}` }, ...k.gifts.map((g) => card(g, small)), k.more ? h('div', { class: 'rw-card is-more' }, `+${k.more} more`) : null)),
        h('div', { class: 'rw-buttons rw-buttons-wide' }, ...(k.button
          ? [plate({ label: 'Later', size: 'l', onTap: next }), action(k.button)]
          : [plate({ label: more() ? 'Next' : 'Continue', tone: 'yellow', size: 'l', onTap: next })])));
      busy();
      pane.classList.toggle('is-calm', calm());
      sounds.drum(); // the new figure steps into the light
    }

    /** J10d for the looks of a deed: what the player did, the looks side by side, Later or Show my look. */
    function drawLooks() {
      const k = looksView(r), many = k.looks.length > 3;
      pane.replaceChildren(
        h('div', { class: 'rw-text rw-deed-text' },
          h('p', { class: 'rw-kicker' }, k.kicker), h('h1', { class: 'rw-big rw-big-deed' }, k.title), h('p', { class: 'rw-say' }, k.text[0], h('br'), k.text[1]),
          h('div', { class: `rw-deeds${many ? ' is-many' : ''}` }, ...k.looks.map((g) => h('span', { class: `rw-deed is-${g.what}` }, img(g.src, 'rw-deed-picture'), h('span', { class: 'rw-deed-words' }, h('b', {}, g.name), !many && h('small', {}, g.what === 'camo' ? 'Camo' : 'Insignia')))))),
        h('div', { class: 'rw-buttons rw-buttons-wide' },
          plate({ label: 'Later', size: 'l', onTap: next }),
          plate({ label: 'Show my look', tone: 'yellow', size: 'l', onTap: () => go({ route: 'look', news: 'look' }) })));
      pane.classList.toggle('is-calm', calm());
    }

    /** The road, over the hangar: a tap on the piece of it. What is new comes first. */
    function toRoad() {
      if (more()) { next(); return; }
      finish();
      router.open('road');
    }

    /** The unit, the look or the loadout, over the hangar, or over this screen when more is new: back comes to that. NEW goes when it is open, as from the hangar. */
    function openOver(route, news, over = {}) {
      away = true;
      router.open(route, over).then((ok) => { if (ok && news && store.get().player?.news?.[news]) actions?.seen?.(news); });
    }

    /** The result is seen (here and on the server) and the dialog goes; the router puts the hangar back on its own. */
    function finish() {
      gone = true; // an answer that comes later (wait) moves nothing any more
      flow?.finish(params.id, null);
      close(null);
    }

    // a tap anywhere during the count skips to its end (the X and the backdrop handle their own tap)
    el.addEventListener('pointerdown', (e) => { if (step() !== 'count' || e.target.closest?.('.rw-close, .rw-backdrop, .rw-road')) return; if (!counted) done(); else if (playing) skip(); });

    return {
      el,
      keepsBack: true, // Back shows what is new first (the router closes the dialog itself when back() answers false)
      mount() {
        if (looked && !counted) wear(looked.from);
        draw();
        if (globalThis.ResizeObserver) {
          watch = new ResizeObserver(onHangar); // also once, right after the first layout
          watch.observe(el);
          const block = globalThis.document?.querySelector('.hangar .player-block');
          if (block) watch.observe(block);
        }
      },
      refresh() { // back from the look or the loadout: the hangar's frame again
        if (!away || el.hidden) return;
        away = false;
        stage?.frame('hub');
        stage?.quiet(false);
        const kind = placing;
        placing = null; // back without a choice: the rank stays, and nothing changed
        if (kind && store.get().player?.loadout?.includes(kind)) wait(kind, isSaved(store, kind).then((ok) => (ok ? 'in' : 'failed')));
      },
      back() {
        if (more()) { next(); return true; }
        flow?.finish(params.id, null); // seen; the router takes this dialog away itself (false), so no second step in the history
        return false;
      },
      unmount() { gone = true; if (looked) store.set({ figure: null }); watch?.disconnect(); cancelAnimationFrame(frame); frame = 0; clearTimeout(timer); timer = 0; },
      get step() { return step(); },
      get plate() { return parts; },
    };
  },
};
