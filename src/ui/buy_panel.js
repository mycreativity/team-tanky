// Money and the buy buttons (polish task 17; style.css #money, #buy), driven by plain data so the
// sandbox and the online game use it alike:
//   - top left, beside the menu button: your money and what it earns, "340 · +14/s" (whole units,
//     src/sim/money.js).
//   - bottom right, within thumb reach: one button per tank kind with a small picture of the tank
//     (assets/ui/tank_<kind>.png), its price, and a bar along its foot that fills as the money
//     comes in. While you cannot pay for it the button looks dimmed (data-state 'short'); at the
//     cap (RULES.unitCap live tanks) both look greyed (data-state 'full'; the one tank counter
//     "5/8" beside the money says why, whatever the kind). A tap buys one (onBuy):
//     the button stays tappable when dimmed (aria-disabled, not disabled), so a tap that cannot buy
//     still gets the refused cue from the caller.
//   - the build queue (t33; src/sim/build.js): a small count on a button says how many units of its kind
//     wait in the queue, and a thin bar along its top shows how far the unit being built is (on that
//     kind's button). With RULES.buildQueueMax units queued all buttons look greyed (data-state
//     'queue') and the note above the buttons says "Build queue full" (a full unit limit says
//     "Unit limit"). `build` is the own side's {queue, left, ready} (the match's, or the snapshot's).
//   - the Workshop (story 06): a kind bought there (kinds.js buyAt 'workshop': the Bison, later the Scorpion) is queued in the
//     Workshop's own queue (`buildWs`, same shape; its count and build bar show on the kind's button as the HQ's do, its 'queue'
//     state counts that queue only). Without a finished Workshop of the kind's needLevel (`wsLevel`: 0 none, 1, 2; an upgrade
//     under way counts as 1) the button is 'locked': greyed, a small lock and "Needs Workshop" (or "Needs Workshop upgrade" with a
//     level-1 Workshop) in place of the picture; still tappable (the caller flashes [Build] or selects the Workshop). A small badge
//     at the bottom left says where a kind comes from (the HQ's flag or the Workshop's hangar).
//   - story 11: with the own HQ destroyed (`hqUp` false) a kind bought at the HQ is 'locked' too, its line "Needs HQ" (the match goes
//     on while a Workshop stands; the sim refuses those buys 'locked').
// The DOM is written only when a shown value changes (whole money, the rate, a button's state or
// its bar in steps of FILL_STEPS); a frame allocates nothing unless one of them changed. The pure
// helpers (moneyText, buyStateInto, liveOf) have Node tests; the DOM is made only by
// createBuyPanel.

import { RULES } from '../sim/rules.js';
import { SLACK, canAfford } from '../sim/money.js';
import { UNIT_NAMES } from './names.js';
import { KINDS, UNIT_KINDS } from '../sim/kinds.js';

export const BUY_KINDS = UNIT_KINDS;
const FILL_STEPS = 50; // the bar moves in 2 % steps
const LABEL = UNIT_NAMES;
export const BUY_IMAGE = Object.fromEntries(UNIT_KINDS.map((k) => [k, `assets/ui/tank_${k}.png`])); // rendered by tools/blender/kit/tanks.py

/** Money as shown: whole units (the float sum of the steps may fall a hair short). */
export function wholeMoney(money) {
  return Number.isFinite(money) ? Math.max(0, Math.floor(money + SLACK)) : 0;
}

/** "120 · +11/s" for `money` and `rate` a second. */
export function moneyText(money, rate) {
  return `${wholeMoney(money)} · +${Number.isFinite(rate) ? Math.round(rate) : 0}/s`;
}

/** The one tank counter: live tanks of any kind over the cap, "5/8". */
export function tankCountText(live) {
  return `${live}/${RULES.unitCap}`;
}

/** Live tanks of `side` among `units`. */
export function liveOf(units, side) {
  let n = 0;
  for (let i = 0; i < (units?.length ?? 0); i++) if (units[i].side === side && units[i].hp > 0) n++;
  return n;
}

/** Whether `kind` is locked with a Workshop of level `wsLevel` (0: none; Infinity: never locked) and the own HQ up or not (`hqUp`). */
export const isLocked = (kind, wsLevel = Infinity, hqUp = true) => (KINDS[kind]?.buyAt === 'workshop' ? wsLevel < KINDS[kind].needLevel : !hqUp);

/** The locked button's line: "Needs Workshop" without one, "Needs Workshop upgrade" with one of too low a level, "Needs HQ" for an HQ kind with the HQ down; '' when not locked. */
export function lockNote(kind, wsLevel = Infinity, hqUp = true) {
  if (!isLocked(kind, wsLevel, hqUp)) return '';
  if (KINDS[kind]?.buyAt !== 'workshop') return 'Needs HQ';
  return wsLevel >= 1 ? 'Needs Workshop upgrade' : 'Needs Workshop';
}

/**
 * A buy button's look into `out`: `state` 'locked' | 'full' | 'queue' | 'ready' | 'short' and `fill` (0 to 1, how
 * much of the price `money` covers; 1 when ready or full). `queued`: the queue of the kind's own building; `wsLevel` see the header.
 */
export function buyStateInto(money, live, kind, out, queued = 0, wsLevel = Infinity, hqUp = true) {
  const cost = RULES.cost[kind];
  out.state = isLocked(kind, wsLevel, hqUp) ? 'locked' : live >= RULES.unitCap ? 'full' : queued >= RULES.buildQueueMax ? 'queue' : canAfford(money, kind) ? 'ready' : 'short';
  out.fill = out.state === 'short' ? Math.max(0, Math.min(1, (Number.isFinite(money) ? money : 0) / cost)) : 1;
  return out;
}

/** Units waiting to drive out plus those in the queue: what counts with the live tanks against RULES.unitCap. `buildWs`: the Workshop's, added. */
export function pendingOf(build, buildWs = null) {
  const one = (b) => (b ? b.queue.length + (Array.isArray(b.ready) ? b.ready.length : b.ready) : 0); // the match's `ready` is a list, the protocol's a count
  return one(build) + one(buildWs);
}

/**
 * The queue's look into `out`: every kind's key the queued units of each kind (both buildings), `head` the kind
 * being built at the HQ (or null) and `progress` how much of it is done (0 to 1); `wsHead`, `wsProgress` the same at the Workshop.
 */
export function queueInfoInto(build, out, buildWs = null) {
  for (const k of UNIT_KINDS) out[k] = 0;
  out.head = null; out.progress = 0; out.wsHead = null; out.wsProgress = 0;
  for (const [b, head, prog] of [[build, 'head', 'progress'], [buildWs, 'wsHead', 'wsProgress']]) {
    if (!b) continue;
    for (const k of b.queue) out[k] = (out[k] ?? 0) + 1;
    if (b.queue.length) {
      out[head] = b.queue[0];
      out[prog] = Math.max(0, Math.min(1, 1 - b.left / RULES.buildTime[out[head]]));
    }
  }
  return out;
}

const LOCK = '<svg class="buy-lock-icon" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="currentColor"><path d="M4 7V5a4 4 0 0 1 8 0v2h1v8H3V7zm2 0h4V5a2 2 0 0 0-4 0z"/></svg>';
/** The badge of the building a kind comes from: the HQ's flag, or the Workshop's hangar. */
const BADGE = {
  hq: '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 15V2M4 3h8l-2 3 2 3H4"/></svg>',
  workshop: '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M1.5 14.5V7l6.5-4 6.5 4v7.5zM5 14.5v-4h6v4"/></svg>',
};

/**
 * @param {HTMLElement} parent the game's buttons layer (ui/hud.js #controls)
 * @param {{onBuy(kind: string): void}} opts
 * @returns {{money: HTMLElement, buttons: HTMLElement, update({money, rate, side, units}): void}}
 */
export function createBuyPanel(parent, { onBuy }) {
  const money = document.createElement('div');
  money.id = 'money';
  money.setAttribute('role', 'status');
  money.setAttribute('aria-label', 'Your money');
  money.innerHTML = '<span class="money-amount">0</span><span class="money-sep" aria-hidden="true">·</span><span class="money-rate">+0/s</span><span class="money-count" aria-label="Tanks">0/8</span>';
  const amount = money.querySelector('.money-amount'), rateEl = money.querySelector('.money-rate'), countEl = money.querySelector('.money-count');

  const group = document.createElement('div');
  group.id = 'buy';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Buy a tank');
  const buttons = BUY_KINDS.map((kind) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'buy-button';
    b.dataset.kind = kind;
    b.dataset.ownCue = ''; // the caller gives the buy or refused cue, not the plain button click
    const at = KINDS[kind].buyAt === 'workshop' ? 'workshop' : 'hq';
    b.dataset.at = at;
    b.innerHTML = `<img class="buy-picture" src="${BUY_IMAGE[kind]}" alt="" draggable="false"><span class="buy-lock" aria-hidden="true">${LOCK}<span class="buy-lock-note"></span></span><span class="buy-name" aria-hidden="true">${LABEL[kind]}</span><span class="buy-queued" aria-hidden="true"></span><span class="buy-price"></span><span class="buy-badge" aria-hidden="true">${BADGE[at]}</span><span class="buy-build" aria-hidden="true"><span class="buy-build-fill"></span></span><span class="buy-bar" aria-hidden="true"><span class="buy-fill"></span></span>`;
    b.addEventListener('click', () => onBuy(kind));
    group.appendChild(b);
    return { kind, at, b, price: b.querySelector('.buy-price'), fill: b.querySelector('.buy-fill'), queued: b.querySelector('.buy-queued'), build: b.querySelector('.buy-build'), buildFill: b.querySelector('.buy-build-fill'), lockNote: b.querySelector('.buy-lock-note'), note: '', state: null, fillStep: -1, count: -1, buildStep: -1 };
  });
  const note = document.createElement('div');
  note.id = 'buy-note';
  note.setAttribute('role', 'status');
  group.appendChild(note);
  parent.appendChild(money);
  parent.appendChild(group);

  const shown = { money: -1, rate: -1, live: -1 };
  const _s = { state: 'short', fill: 0 };
  const _q = { head: null, progress: 0, wsHead: null, wsProgress: 0 };
  let noteText = '';
  return {
    money,
    buttons: group,
    /** The button of `kind` (for tests and the caller's flashes). */
    button: (kind) => buttons.find((k) => k.kind === kind)?.b ?? null,
    update({ money: cash = 0, rate = 0, side = 0, units = null, build = null, buildWs = null, wsLevel = Infinity, hqUp = true } = {}) {
      const whole = wholeMoney(cash), r = Number.isFinite(rate) ? Math.round(rate) : 0;
      if (whole !== shown.money) { shown.money = whole; amount.textContent = String(whole); }
      if (r !== shown.rate) { shown.rate = r; rateEl.textContent = `+${r}/s`; }
      const live = liveOf(units, side) + pendingOf(build, buildWs);
      const queued = build ? build.queue.length : 0, queuedWs = buildWs ? buildWs.queue.length : 0;
      queueInfoInto(build, _q, buildWs);
      if (live !== shown.live) { shown.live = live; countEl.textContent = tankCountText(live); }
      for (const k of buttons) {
        const s = buyStateInto(cash, live, k.kind, _s, k.at === 'workshop' ? queuedWs : queued, wsLevel, hqUp);
        const note = lockNote(k.kind, wsLevel, hqUp);
        if (s.state !== k.state || note !== k.note) {
          k.state = s.state; k.note = note;
          k.b.dataset.state = s.state;
          k.lockNote.textContent = note;
          k.b.setAttribute('aria-disabled', String(s.state !== 'ready'));
          if (k.price.textContent === '') k.price.textContent = String(RULES.cost[k.kind]);
          k.b.setAttribute('aria-label', s.state === 'locked' ? `${LABEL[k.kind]}: ${note.toLowerCase()}` : s.state === 'full' ? `${LABEL[k.kind]}: you have the most tanks` : s.state === 'queue' ? `${LABEL[k.kind]}: the build queue is full` : `Buy a ${LABEL[k.kind]} for ${RULES.cost[k.kind]}`);
        }
        if (_q[k.kind] !== k.count) { k.count = _q[k.kind]; k.queued.textContent = k.count ? `\u00d7${k.count}` : ''; }
        const p = _q.head === k.kind ? _q.progress : _q.wsHead === k.kind ? _q.wsProgress : -1;
        const bstep = p >= 0 ? Math.round(p * FILL_STEPS) + 1 : 0; // 0: not a head; 1..: progress
        if (bstep !== k.buildStep) { k.buildStep = bstep; k.build.style.visibility = bstep ? 'visible' : 'hidden'; if (bstep) k.buildFill.style.transform = `scaleX(${(bstep - 1) / FILL_STEPS})`; }
        const step = Math.round(s.fill * FILL_STEPS);
        if (step !== k.fillStep) { k.fillStep = step; k.fill.style.transform = `scaleX(${step / FILL_STEPS})`; }
      }
      const text = live >= RULES.unitCap ? 'Unit limit' : queued >= RULES.buildQueueMax ? 'Build queue full' : queuedWs >= RULES.buildQueueMax ? 'Workshop queue full' : '';
      if (text !== noteText) { noteText = text; note.textContent = text; }
    },
  };
}
