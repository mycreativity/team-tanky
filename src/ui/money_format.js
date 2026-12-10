// Money as the player reads it (issue #32): every amount is a whole number in thousands of the old units, shown with K, and from
// a million with M (owner, D1 on #32). Pure: no DOM, so the page, the admin page, the dashboard, the server and the tests share it.
//
//   below 1000            plain: 0, 850
//   1000 to 99 999        thousands, one decimal where it is not 0: 1K, 2.5K, 12.5K, 99.9K
//   100 000 to 999 999    whole thousands: 100K, 123K, 999K
//   1 000 000 to 9 999 999  millions, one decimal where it is not 0: 1M, 1.2M, 2.4M, 9.9M
//   from 10 000 000       whole millions: 10M, 125M
//
// Two rounding modes (R7 on #32). 'down' (formatMoney, the default) for money in hand: 99 950 shows 99.9K, never 100K, so the money
// never reads as enough for a 100K price the sim refuses. 'up' (formatPrice) for every price or cost: a repair of 58 350 shows
// 58.4K, never 58.3K, so a price never reads as covered by money that is short of it. Rounding up past a band's top reads in the
// next band (999 500 up is 1M, not 1000K). Not a number: '0'. A negative amount (a refund shown as a loss) keeps its sign.

const BANDS = [ // [below, divisor, decimals, suffix]
  [1e3, 1, 0, ''],
  [1e5, 1e3, 1, 'K'],
  [1e6, 1e3, 0, 'K'],
  [1e7, 1e6, 1, 'M'],
  [Infinity, 1e6, 0, 'M'],
];
const bandOf = (n) => BANDS.findIndex(([below]) => n < below);

/**
 * `n` money as text (see the header). `mode` 'down' (money in hand) or 'up' (a price). `extra` more decimals than the band shows
 * (from 1000 up; for telling two close amounts apart, moments.js).
 */
export function formatMoney(n, mode = 'down', extra = 0) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '0';
  if (n < 0) { const s = formatMoney(-n, mode, extra); return s === '0' ? '0' : `-${s}`; }
  const i = bandOf(n);
  const [, div, dec0, suffix] = BANDS[i];
  const dec = i === 0 ? 0 : dec0 + extra;
  const step = div / 10 ** dec;
  const r = (mode === 'up' ? Math.ceil(n / step - 1e-9) : Math.floor(n / step + 1e-9)) * step;
  if (bandOf(r) !== i) return formatMoney(r, mode, extra); // rounded up into the next band: read it there
  const text = (r / div).toFixed(dec);
  return `${dec ? text.replace(/\.?0+$/, '') : text}${suffix}`;
}

/** A price or a cost as text: rounded up (see the header). */
export const formatPrice = (n) => formatMoney(n, 'up');

/** A rate a second as text: '+2.5K/s'. */
export const formatRate = (n) => `+${formatMoney(Math.max(0, Number.isFinite(n) ? n : 0))}/s`;
