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
// The DOM is written only when a shown value changes (whole money, the rate, a button's state or
// its bar in steps of FILL_STEPS); a frame allocates nothing unless one of them changed. The pure
// helpers (moneyText, buyStateInto, liveOf) have Node tests; the DOM is made only by
// createBuyPanel.

import { RULES } from '../sim/rules.js';
import { SLACK, canAfford } from '../sim/money.js';
import { UNIT_NAMES } from './names.js';

export const BUY_KINDS = ['light', 'heavy', 'salvage'];
const FILL_STEPS = 50; // the bar moves in 2 % steps
const LABEL = UNIT_NAMES;
export const BUY_IMAGE = { light: 'assets/ui/tank_light.png', heavy: 'assets/ui/tank_heavy.png', salvage: 'assets/ui/tank_salvage.png' }; // rendered by tools/blender/kit/tanks.py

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

/**
 * A buy button's look into `out`: `state` 'ready' | 'short' | 'full' and `fill` (0 to 1, how
 * much of the price `money` covers; 1 when ready or full).
 */
export function buyStateInto(money, live, kind, out, queued = 0) {
  const cost = RULES.cost[kind];
  out.state = live >= RULES.unitCap ? 'full' : queued >= RULES.buildQueueMax ? 'queue' : canAfford(money, kind) ? 'ready' : 'short';
  out.fill = out.state === 'short' ? Math.max(0, Math.min(1, (Number.isFinite(money) ? money : 0) / cost)) : 1;
  return out;
}

/** Units waiting to drive out plus those in the queue: what counts with the live tanks against RULES.unitCap. */
export function pendingOf(build) {
  return build ? build.queue.length + (Array.isArray(build.ready) ? build.ready.length : build.ready) : 0; // the match's `ready` is a list, the protocol's a count
}

/**
 * The queue's look into `out`: `light`, `heavy`, `salvage` the queued units of each kind, `head` the kind
 * being built (or null) and `progress` how much of it is done (0 to 1).
 */
export function queueInfoInto(build, out) {
  out.light = out.heavy = out.salvage = 0;
  out.head = null; out.progress = 0;
  if (!build) return out;
  for (const k of build.queue) out[k]++;
  if (build.queue.length) {
    out.head = build.queue[0];
    out.progress = Math.max(0, Math.min(1, 1 - build.left / RULES.buildTime[out.head]));
  }
  return out;
}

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
    b.innerHTML = `<img class="buy-picture" src="${BUY_IMAGE[kind]}" alt="" draggable="false"><span class="buy-name" aria-hidden="true">${LABEL[kind]}</span><span class="buy-queued" aria-hidden="true"></span><span class="buy-price"></span><span class="buy-build" aria-hidden="true"><span class="buy-build-fill"></span></span><span class="buy-bar" aria-hidden="true"><span class="buy-fill"></span></span>`;
    b.addEventListener('click', () => onBuy(kind));
    group.appendChild(b);
    return { kind, b, price: b.querySelector('.buy-price'), fill: b.querySelector('.buy-fill'), queued: b.querySelector('.buy-queued'), build: b.querySelector('.buy-build'), buildFill: b.querySelector('.buy-build-fill'), state: null, fillStep: -1, count: -1, buildStep: -1 };
  });
  const note = document.createElement('div');
  note.id = 'buy-note';
  note.setAttribute('role', 'status');
  group.appendChild(note);
  parent.appendChild(money);
  parent.appendChild(group);

  const shown = { money: -1, rate: -1, live: -1 };
  const _s = { state: 'short', fill: 0 };
  const _q = { light: 0, heavy: 0, salvage: 0, head: null, progress: 0 };
  let noteText = '';
  return {
    money,
    buttons: group,
    update({ money: cash = 0, rate = 0, side = 0, units = null, build = null } = {}) {
      const whole = wholeMoney(cash), r = Number.isFinite(rate) ? Math.round(rate) : 0;
      if (whole !== shown.money) { shown.money = whole; amount.textContent = String(whole); }
      if (r !== shown.rate) { shown.rate = r; rateEl.textContent = `+${r}/s`; }
      const live = liveOf(units, side) + pendingOf(build);
      const queued = build ? build.queue.length : 0;
      queueInfoInto(build, _q);
      if (live !== shown.live) { shown.live = live; countEl.textContent = tankCountText(live); }
      for (const k of buttons) {
        const s = buyStateInto(cash, live, k.kind, _s, queued);
        if (s.state !== k.state) {
          k.state = s.state;
          k.b.dataset.state = s.state;
          k.b.setAttribute('aria-disabled', String(s.state !== 'ready'));
          if (k.price.textContent === '') k.price.textContent = String(RULES.cost[k.kind]);
          k.b.setAttribute('aria-label', s.state === 'full' ? `${LABEL[k.kind]}: you have the most tanks` : s.state === 'queue' ? `${LABEL[k.kind]}: the build queue is full` : `Buy a ${LABEL[k.kind]} for ${RULES.cost[k.kind]}`);
        }
        if (_q[k.kind] !== k.count) { k.count = _q[k.kind]; k.queued.textContent = k.count ? `\u00d7${k.count}` : ''; }
        const bstep = _q.head === k.kind ? Math.round(_q.progress * FILL_STEPS) + 1 : 0; // 0: not the head; 1..: progress
        if (bstep !== k.buildStep) { k.buildStep = bstep; k.build.style.visibility = bstep ? 'visible' : 'hidden'; if (bstep) k.buildFill.style.transform = `scaleX(${(bstep - 1) / FILL_STEPS})`; }
        const step = Math.round(s.fill * FILL_STEPS);
        if (step !== k.fillStep) { k.fillStep = step; k.fill.style.transform = `scaleX(${step / FILL_STEPS})`; }
      }
      const text = live >= RULES.unitCap ? 'Unit limit' : queued >= RULES.buildQueueMax ? 'Build queue full' : '';
      if (text !== noteText) { noteText = text; note.textContent = text; }
    },
  };
}
