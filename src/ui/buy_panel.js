// Money and the building menu (polish task 17, story 15, issue #106; style.css #money, #build-menu, #buy), driven by plain data so the
// sandbox and the online game use it alike:
//   - story 15: the buy tiles live in a context dock (#build-menu, flush with the bottom right corner, issue #106) that is open only
//     while an own building that makes units ('hq', 'workshop', 'tankWorks'; isProducer) is selected: the units row (#buy: only the kinds bought at that
//     building, cheap to expensive), for the HQ the buildings row (ui/build_mode.js #build-sheet), and the building's options as
//     action tiles (options_bar.js optionTile: [Upgrade], [Rocket rack] with its price). The building's line (the queue or the
//     upgrade) and the dock's note sit left of the dock with no panel (.context-status). A tap on the map or Escape closes it
//     (onClose stays for the caller). Focus moves to the first tile when it opens.
//   - in the top dock (match_hud.js), pinned over its reserved end: the coin, your money and what it earns, "340K +2.5K/s" (whole
//     units, src/sim/money.js). Issue #90: the rate rises with the clock (the sent match.rate), so the text grows from +2.5K/s
//     to +4K/s over the match; its tooltip says where it is going (rateTitle). Then the one tank counter "5/20" (alert at the cap).
//   - a buy tile, 52 px: the unit's picture on light steel, its price on a dark foot, and a bar along the foot that fills as the
//     money comes in. While you cannot pay for it the tile looks dimmed and its price turns alert (data-state 'short'); at the
//     cap (RULES.unitCap live tanks) all look greyed (data-state 'full'; the tank counter says why). A tap buys one (onBuy):
//     the tile stays tappable when dimmed (aria-disabled, not disabled), so a tap that cannot buy
//     still gets the refused cue from the caller. The unit's name is in its aria-label and long-press tooltip.
//   - the build queue (t33; src/sim/build.js): a small count on a tile says how many units of its kind
//     wait in the queue, and the tile of the kind being built is ringed in yellow with a thin bar along its top that shows how
//     far it is. With RULES.buildQueueMax units queued all tiles look greyed (data-state 'queue') and the note beside the dock
//     says "Build queue full" (a full unit limit says "Unit limit"). `build` is the own side's queues by building, {hq, workshop, tankWorks} of {queue, left, ready} or null: a kind waits
//     in the queue of the building that makes it (kinds.js buyAt), and its 'queue' state counts that queue only.
//   - `levels` (levelsInto): the level of each of those buildings, 0 without a finished one (an upgrade under way does not count). A kind
//     whose building is missing, or of too low a level (kinds.js needLevel), is 'locked': greyed, a lock and "Needs Workshop" (or "Needs
//     Workshop upgrade") on its foot in place of the price; still tappable (the caller gives the refused cue).
//   - `loadout` (#271, journey battles: the full state's): a building's menu shows only the kinds of the loadout it makes (tileShown); the Mule
//     always. null (the old game, the sandbox, training): every kind, as before.
//   - story 01 (owner, 9 December 2026): a kind with a per-side maximum (kinds.js `max`: the Scorpion, 1) is 'locked' too while the side
//     has that many alive or in a build queue (ownedOf: the page's own units and queues; the server counts those waiting to drive out
//     as well and refuses 'max'), its line "Max 1".
// The DOM is written only when a shown value changes (whole money, the rate, a tile's state or
// its bar in steps of FILL_STEPS); a frame allocates nothing unless one of them changed. The pure
// helpers (moneyText, buyStateInto, liveOf) have Node tests; the DOM is made only by
// createBuyPanel.

import { RULES } from '../sim/rules.js';
import { canAfford } from '../sim/money.js';
import { formatMoney, formatPrice, formatRate } from './money_format.js';
import { UNITS, buyPicture } from '../render/model_files.js';
import { UNIT_NAMES, structureName } from './names.js';
import { DOORS_OF } from '../sim/doors.js';
import { KINDS, UNIT_KINDS, comingSoon } from '../sim/kinds.js';
import { allows } from '../sim/loadout.js';
import { describe, hideHelp } from './help.js';
import { icon } from './icons.js';
import { fillOptionTile } from './options_bar.js';

export const BUY_KINDS = UNIT_KINDS.filter((k) => !comingSoon(k)).sort((a, b) => RULES.cost[a] - RULES.cost[b]); // story 15: cheap to expensive; not a kind whose building cannot reach its level yet (the Rhino until #249)
const FILL_STEPS = 50; // the bar moves in 2 % steps
/** The menus that are no building's (issue #236): a selected Mule's, and the one tile of a side that has no HQ yet. */
const MENU_TITLE = { mule: 'Mule', start: 'HQ' };
const LABEL = UNIT_NAMES;
export const BUY_IMAGE = Object.fromEntries(UNIT_KINDS.map((k) => [k, buyPicture(UNITS, k)])); // rendered by tools/blender/kit/tanks.py

/** Money as a whole number, at least 0 (the sim's money is an integer; issue #32). */
export function wholeMoney(money) {
  return Number.isFinite(money) ? Math.max(0, Math.floor(money)) : 0;
}

/** "120K · +2.5K/s" for `money` and `rate` a second (money_format.js). */
export function moneyText(money, rate) {
  return `${formatMoney(wholeMoney(money))} · ${formatRate(rate)}`;
}

/** The rate's tooltip (issue #90: the income rises with the clock): "Income +2.6K/s now, rising to +4K/s at 15:00". */
export function rateTitle(shownRate) {
  const end = formatRate(RULES.incomeEnd ?? RULES.income), at = `${Math.floor(RULES.matchTime / 60)}:${String(Math.floor(RULES.matchTime % 60)).padStart(2, '0')}`;
  return shownRate === end ? `Income ${end}` : `Income ${shownRate} now, rising to ${end} at ${at}`;
}

/** The one tank counter: live tanks of any kind over the cap, "5/20". */
export function tankCountText(live) {
  return `${live}/${RULES.unitCap}`;
}

/** Live tanks of `side` among `units`. */
export function liveOf(units, side) {
  let n = 0;
  for (let i = 0; i < (units?.length ?? 0); i++) if (units[i].side === side && units[i].hp > 0) n++;
  return n;
}

/** Whether the side is at `kind`'s per-side maximum (kinds.js `max`) with `owned` of them alive or queued. */
export const atMax = (kind, owned = 0) => !!KINDS[kind]?.max && owned >= KINDS[kind].max;

/** The kinds of building that make units, each with a menu of its own. */
export const PRODUCERS = Object.keys(DOORS_OF);
export const isProducer = (kind) => Object.hasOwn(DOORS_OF, kind);

/** Whether the tile of `kind` is in the open menu `open` with `loadout` (#271; null: every kind): made there, and in the loadout (the Mule always). */
export const tileShown = (kind, open, loadout = null) => KINDS[kind].buyAt === open && allows(loadout, kind);

/** The level of each own building that makes units into `out` (0 without a finished one); `own(kind)` gives the finished building or null. */
export function levelsInto(out, own) {
  for (const k of PRODUCERS) out[k] = own(k)?.level ?? 0;
  return out;
}

/** Whether the building that makes `kind` is missing in `levels` (null: never), or of too low a level. */
const lacks = (kind, levels) => !!levels && !((levels[KINDS[kind].buyAt] ?? 0) >= KINDS[kind].needLevel);

/** Whether `kind` is locked with the side's buildings `levels` (levelsInto; null: never for that) and `owned` of the kind (its max). */
export const isLocked = (kind, levels = null, owned = 0) => lacks(kind, levels) || atMax(kind, owned);

/** The locked button's line: "Needs Workshop" without the building that makes it, "Needs Workshop upgrade" with one of too low a level, "Max 1" at its maximum; '' when not locked. */
export function lockNote(kind, levels = null, owned = 0) {
  const at = KINDS[kind].buyAt;
  if (comingSoon(kind)) return 'Coming soon'; // never "Needs Tank Works upgrade" for a level no upgrade reaches yet (#249)
  if (lacks(kind, levels)) return `Needs ${structureName(at)}${levels[at] >= 1 ? ' upgrade' : ''}`;
  return atMax(kind, owned) ? `Max ${KINDS[kind].max}` : '';
}

/** Units of `kind` of `side` the page knows of: alive among `units`, and in its queues `build` (the server's ownedCount also counts those waiting to drive out). */
export function ownedOf(kind, units, side, build = null) {
  let n = 0;
  for (let i = 0; i < (units?.length ?? 0); i++) if (units[i].side === side && units[i].hp > 0 && units[i].kind === kind) n++;
  for (const q of build?.[KINDS[kind].buyAt]?.queue ?? []) if (q === kind) n++;
  return n;
}

/**
 * A buy button's look into `out`: `state` 'locked' | 'full' | 'queue' | 'ready' | 'short' and `fill` (0 to 1, how
 * much of the price `money` covers; 1 when ready or full). `queued`: the queue of the kind's own building; `levels` see the header.
 */
export function buyStateInto(money, live, kind, out, queued = 0, levels = null, owned = 0) {
  const cost = RULES.cost[kind];
  out.state = isLocked(kind, levels, owned) ? 'locked' : live >= RULES.unitCap ? 'full' : queued >= RULES.buildQueueMax ? 'queue' : canAfford(money, kind) ? 'ready' : 'short';
  out.fill = out.state === 'short' ? Math.max(0, Math.min(1, (Number.isFinite(money) ? money : 0) / cost)) : 1;
  return out;
}

/** Units waiting to drive out plus those in the queue: what counts with the live tanks against RULES.unitCap, over all the side's queues. */
export function pendingOf(build) {
  let n = 0;
  if (build) for (const k of PRODUCERS) { const b = build[k]; if (b) n += b.queue.length + (Array.isArray(b.ready) ? b.ready.length : b.ready); } // the match's `ready` is a list, the protocol's a count
  return n;
}

/**
 * The queue `b` ({queue, left} or null) of one building into `out`: every kind's key the units of it queued there, `head` the kind being
 * built (or null) and `progress` how much of it is done (0 to 1).
 */
export function queueInfoInto(b, out) {
  for (const k of UNIT_KINDS) out[k] = 0;
  out.head = null; out.progress = 0;
  if (!b?.queue.length) return out;
  for (const k of b.queue) out[k]++;
  out.head = b.queue[0];
  out.progress = Math.max(0, Math.min(1, 1 - b.left / RULES.buildTime[out.head]));
  return out;
}

const LOCK = icon('lock', 16);

/**
 * @param {HTMLElement} parent the game's buttons layer (ui/hud.js #controls)
 * @param {{onBuy(kind: string): void, onClose?(): void, onOption?(id: string): void}} opts
 * @returns {{money: HTMLElement, menu: HTMLElement, buttons: HTMLElement, update(args): void}}
 */
export function createBuyPanel(parent, { onBuy, onClose = () => {}, onOption = () => {} }) {
  const money = document.createElement('div');
  money.id = 'money';
  money.setAttribute('role', 'status');
  money.setAttribute('aria-label', 'Your money');
  money.innerHTML = `<span class="money-cash">${icon('money', 18)}<span class="money-amount">0</span><span class="money-rate">+0/s</span></span><span class="money-count" aria-label="Tanks">${icon('unit', 16)}<span class="money-count-n">0/8</span></span>`;
  const amount = money.querySelector('.money-amount'), rateEl = money.querySelector('.money-rate'), countEl = money.querySelector('.money-count-n'), countBox = money.querySelector('.money-count');
  const row = parent.querySelector('.context-row') ?? parent; // ui/hud.js: the bottom right row of a line and a dock

  const menu = document.createElement('div');
  menu.id = 'build-menu';
  menu.setAttribute('role', 'group');
  menu.hidden = true;
  menu.innerHTML = '<span class="menu-title"></span><span class="menu-options"></span>';
  const titleEl = menu.querySelector('.menu-title'), optionsEl = menu.querySelector('.menu-options');
  // The building's line and the dock's note, left of the dock with no panel (issue #106).
  const statusBox = document.createElement('div');
  statusBox.className = 'context-status menu-line';
  statusBox.hidden = true;
  statusBox.innerHTML = '<span class="menu-status" role="status"></span>';
  const statusEl = statusBox.querySelector('.menu-status');
  const group = document.createElement('div');
  group.id = 'buy';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Buy a unit');
  const buttons = BUY_KINDS.map((kind) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'buy-button';
    b.dataset.kind = kind;
    b.dataset.ownCue = ''; // the caller gives the buy or refused cue, not the plain button click
    const at = KINDS[kind].buyAt;
    b.dataset.at = at;
    b.hidden = true;
    b.innerHTML = `<span class="tile-picture" aria-hidden="true"><img class="buy-picture" src="${BUY_IMAGE[kind]}" alt="" draggable="false"></span><span class="buy-name" aria-hidden="true">${LABEL[kind]}</span><span class="buy-queued" aria-hidden="true"></span><span class="tile-foot"><span class="buy-price"></span><span class="buy-lock" aria-hidden="true">${LOCK}<span class="buy-lock-note"></span></span></span><span class="buy-build" aria-hidden="true"><span class="buy-build-fill"></span></span><span class="buy-bar" aria-hidden="true"><span class="buy-fill"></span></span>`;
    b.addEventListener('click', () => onBuy(kind));
    describe(b, `unit:${kind}`); // the long-press tooltip (help.js)
    group.appendChild(b);
    return { kind, at, b, price: b.querySelector('.buy-price'), fill: b.querySelector('.buy-fill'), queued: b.querySelector('.buy-queued'), build: b.querySelector('.buy-build'), buildFill: b.querySelector('.buy-build-fill'), lockNote: b.querySelector('.buy-lock-note'), note: '', state: null, fillStep: -1, count: -1, buildStep: -1 };
  });
  const note = document.createElement('div');
  note.id = 'buy-note';
  note.setAttribute('role', 'status');
  menu.insertBefore(group, optionsEl);
  statusBox.append(note);
  parent.appendChild(money);
  row.append(statusBox, menu);

  const shown = { money: -1, rate: -1, live: -1, menu: null, loadout: null, status: '', options: '' };
  const _s = { state: 'short', fill: 0 };
  const _q = { head: null, progress: 0 };
  let noteText = '';
  return {
    money,
    menu,
    buttons: group,
    /** The button of `kind` (for tests and the caller's flashes). */
    button: (kind) => buttons.find((k) => k.kind === kind)?.b ?? null,
    /**
     * `menu` a building that makes units (isProducer) or null: the open menu; `status` its line; `options` the building's option buttons
     * (options_bar.js optionButtons: [Upgrade]). The rest: the money and the buttons' states (see the header).
     */
    update({ money: cash = 0, rate = 0, side = 0, units = null, build = null, levels = null, menu: open = null, status = '', options = [], loadout = null } = {}) {
      const whole = formatMoney(wholeMoney(cash)), r = formatRate(rate);
      if (whole !== shown.money) { shown.money = whole; amount.textContent = whole; }
      if (r !== shown.rate) { shown.rate = r; rateEl.textContent = r; money.title = rateTitle(r); }
      const live = liveOf(units, side) + pendingOf(build);
      if (live !== shown.live) { shown.live = live; countEl.textContent = tankCountText(live); countBox.classList.toggle('at-cap', live >= RULES.unitCap); }
      if (open !== shown.menu || loadout !== shown.loadout) { // #271: the loadout is one list for a match (a new full state may bring another)
        const moved = open !== shown.menu;
        shown.menu = open; shown.loadout = loadout;
        menu.hidden = !open;
        hideHelp(); // no tooltip left over a closed or changed menu
        menu.dataset.menu = open ?? '';
        titleEl.textContent = open ? MENU_TITLE[open] ?? structureName(open) : '';
        menu.setAttribute('aria-label', open ? `${MENU_TITLE[open] ?? structureName(open)} menu` : 'Menu');
        for (const k of buttons) k.b.hidden = !tileShown(k.kind, open, loadout);
        if (open && moved) queueMicrotask(() => menu.querySelector('.buy-button:not([hidden]), .build-card')?.focus({ preventScroll: true })); // after the build sheet's own update this frame
      }
      if (!open) { if (!statusBox.hidden) statusBox.hidden = true; return; }
      if (status !== shown.status) { shown.status = status; statusEl.textContent = status; }
      let key = '';
      for (const o of options) key += `${o.id}|${o.label}|${o.on}|${o.busy || (o.short && cash < o.price)};`;
      if (key !== shown.options) {
        shown.options = key;
        const focused = optionsEl.contains(document.activeElement) ? document.activeElement.dataset.option : null; // keyboard focus survives the rebuild
        hideHelp();
        optionsEl.replaceChildren(...options.map((o) => {
          const el = document.createElement('button');
          el.type = 'button';
          el.className = 'option-button';
          el.dataset.option = o.id;
          fillOptionTile(el, o); // an action tile: an icon and a short word or the price (the whole label is its name)
          if (o.busy || (o.short && cash < o.price)) { el.dataset.state = 'short'; el.setAttribute('aria-disabled', 'true'); } // greyed: the reason is the line or the money
          if (o.toggle) el.setAttribute('aria-pressed', String(!!o.on));
          el.addEventListener('click', () => onOption(o.id, o)); // o.ids, o.on: the Mule menu's Automatic and Repair act on the selected Mules
          describe(el, `option:${o.id}`);
          return el;
        }));
        if (focused) optionsEl.querySelector(`[data-option="${focused}"]`)?.focus({ preventScroll: true });
      }
      const at = build?.[open] ?? null, queued = at ? at.queue.length : 0; // the open building's own queue
      queueInfoInto(at, _q);
      for (const k of buttons) {
        if (k.b.hidden) continue; // another building's, or outside the loadout
        const owned = KINDS[k.kind].max ? ownedOf(k.kind, units, side, build) : 0; // story 01: one Scorpion a side
        const s = buyStateInto(cash, live, k.kind, _s, queued, levels, owned);
        const note = lockNote(k.kind, levels, owned);
        if (s.state !== k.state || note !== k.note) {
          k.state = s.state; k.note = note;
          k.b.dataset.state = s.state;
          k.lockNote.textContent = note;
          describe(k.b, `unit:${k.kind}`, note);
          k.b.setAttribute('aria-disabled', String(s.state !== 'ready'));
          if (k.price.textContent === '') k.price.textContent = formatPrice(RULES.cost[k.kind]);
          k.b.setAttribute('aria-label', s.state === 'locked' ? `${LABEL[k.kind]}: ${note.startsWith('Max') ? `at most ${KINDS[k.kind].max} at a time` : note.toLowerCase()}` : s.state === 'full' ? `${LABEL[k.kind]}: you have the most tanks` : s.state === 'queue' ? `${LABEL[k.kind]}: the build queue is full` : `Buy a ${LABEL[k.kind]} for ${formatPrice(RULES.cost[k.kind])}`);
        }
        if (_q[k.kind] !== k.count) { k.count = _q[k.kind]; k.queued.textContent = k.count ? `×${k.count}` : ''; }
        const p = _q.head === k.kind ? _q.progress : -1;
        const bstep = p >= 0 ? Math.round(p * FILL_STEPS) + 1 : 0; // 0: not a head; 1..: progress
        if (bstep !== k.buildStep) {
          if ((bstep > 0) !== (k.buildStep > 0)) k.b.classList.toggle('is-building', !!bstep); // the kind being built: ringed in yellow
          k.buildStep = bstep; k.build.style.visibility = bstep ? 'visible' : 'hidden'; if (bstep) k.buildFill.style.transform = `scaleX(${(bstep - 1) / FILL_STEPS})`;
        }
        const step = Math.round(s.fill * FILL_STEPS);
        if (step !== k.fillStep) { k.fillStep = step; k.fill.style.transform = `scaleX(${step / FILL_STEPS})`; }
      }
      const text = !isProducer(open) ? '' : live >= RULES.unitCap ? 'Unit limit' : queued >= RULES.buildQueueMax ? 'Build queue full' : '';
      if (text !== noteText) { noteText = text; note.textContent = text; }
      const quiet = !status && !text; // no line and no note: nothing left of the dock
      if (statusBox.hidden !== quiet) statusBox.hidden = quiet;
    },
  };
}
