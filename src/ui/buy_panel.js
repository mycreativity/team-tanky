// Money and the buy buttons (polish task 17; style.css #money, #buy), driven by plain data so the
// sandbox and the online game use it alike:
//   - top left, beside the menu button: your money and what it earns, "340 · +14/s" (whole units,
//     src/sim/money.js). When the two-point bonus starts (you own 2 of the 3 points) the rate
//     pulses once (CSS opacity; a restart swaps two identical keyframes, data-pulse a/b).
//   - bottom right, within thumb reach: one button per tank kind with a small picture of the tank
//     (assets/ui/tank_<kind>.png), its price, and a bar along its foot that fills as the money
//     comes in. While you cannot pay for it the button looks dimmed (data-state 'short'); at the
//     cap (RULES.unitCap live tanks) both look greyed (data-state 'full'; the one tank counter
//     "5/8" beside the money says why, whatever the kind). A tap buys one (onBuy):
//     the button stays tappable when dimmed (aria-disabled, not disabled), so a tap that cannot buy
//     still gets the refused cue from the caller.
// The DOM is written only when a shown value changes (whole money, the rate, a button's state or
// its bar in steps of FILL_STEPS); a frame allocates nothing unless one of them changed. The pure
// helpers (moneyText, buyStateInto, bonusOn, liveOf) have Node tests; the DOM is made only by
// createBuyPanel.

import { RULES } from '../sim/rules.js';
import { SLACK, canAfford, pointsOwned } from '../sim/money.js';
import { HOLD_TO_SCORE } from '../sim/score.js';

export const BUY_KINDS = ['light', 'heavy'];
const FILL_STEPS = 50; // the bar moves in 2 % steps
const LABEL = { light: 'Light', heavy: 'Heavy' };
export const BUY_IMAGE = { light: 'assets/ui/tank_light.png', heavy: 'assets/ui/tank_heavy.png' }; // rendered by tools/blender/kit/tanks.py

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

/** Whether `side` gets the two-point bonus with the bars `capture`. */
export function bonusOn(capture, side) {
  return pointsOwned(capture, side) >= HOLD_TO_SCORE;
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
export function buyStateInto(money, live, kind, out) {
  const cost = RULES.cost[kind];
  out.state = live >= RULES.unitCap ? 'full' : canAfford(money, kind) ? 'ready' : 'short';
  out.fill = out.state === 'short' ? Math.max(0, Math.min(1, (Number.isFinite(money) ? money : 0) / cost)) : 1;
  return out;
}

/**
 * @param {HTMLElement} parent the game's buttons layer (ui/hud.js #controls)
 * @param {{onBuy(kind: string): void}} opts
 * @returns {{money: HTMLElement, buttons: HTMLElement, update({money, rate, side, capture, units}): void}}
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
    b.innerHTML = `<img class="buy-picture" src="${BUY_IMAGE[kind]}" alt="" draggable="false"><span class="buy-price"></span><span class="buy-bar" aria-hidden="true"><span class="buy-fill"></span></span>`;
    b.addEventListener('click', () => onBuy(kind));
    group.appendChild(b);
    return { kind, b, price: b.querySelector('.buy-price'), fill: b.querySelector('.buy-fill'), state: null, fillStep: -1 };
  });
  parent.appendChild(money);
  parent.appendChild(group);

  const shown = { money: -1, rate: -1, bonus: false, live: -1 };
  const _s = { state: 'short', fill: 0 };
  return {
    money,
    buttons: group,
    update({ money: cash = 0, rate = 0, side = 0, capture = null, units = null } = {}) {
      const whole = wholeMoney(cash), r = Number.isFinite(rate) ? Math.round(rate) : 0;
      if (whole !== shown.money) { shown.money = whole; amount.textContent = String(whole); }
      if (r !== shown.rate) { shown.rate = r; rateEl.textContent = `+${r}/s`; }
      const bonus = bonusOn(capture, side);
      if (bonus !== shown.bonus) {
        shown.bonus = bonus;
        if (bonus) rateEl.dataset.pulse = rateEl.dataset.pulse === 'a' ? 'b' : 'a'; // pulses once
      }
      const live = liveOf(units, side);
      if (live !== shown.live) { shown.live = live; countEl.textContent = tankCountText(live); }
      for (const k of buttons) {
        const s = buyStateInto(cash, live, k.kind, _s);
        if (s.state !== k.state) {
          k.state = s.state;
          k.b.dataset.state = s.state;
          k.b.setAttribute('aria-disabled', String(s.state !== 'ready'));
          if (k.price.textContent === '') k.price.textContent = String(RULES.cost[k.kind]);
          k.b.setAttribute('aria-label', s.state === 'full' ? `${LABEL[k.kind]} tank: you have the most tanks` : `Buy a ${k.kind} tank for ${RULES.cost[k.kind]}`);
        }
        const step = Math.round(s.fill * FILL_STEPS);
        if (step !== k.fillStep) { k.fillStep = step; k.fill.style.transform = `scaleX(${step / FILL_STEPS})`; }
      }
    },
  };
}
