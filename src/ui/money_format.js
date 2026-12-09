// Money as the player reads it (issue #32): every amount is a whole number in thousands of the old units, shown with K.
// Pure: no DOM, so the page, the admin page, the dashboard, the server and the tests share it.
//
//   below 1000          plain: 0, 850
//   1000 to 99 999      thousands with one decimal where it is not 0: 1K, 2.5K, 12.5K, 99.9K
//   from 100 000        whole thousands: 100K, 123K, 1250K
//
// Always rounded down (towards 0), never up: 99 950 shows 99.9K, not 100K, so the money never reads as
// enough for a 100K price the sim refuses. Not a number: '0'. A negative amount (a refund shown as a loss) keeps its sign.

/** `n` money as text (see the header). */
export function formatMoney(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '0';
  if (n < 0) { const s = formatMoney(-n); return s === '0' ? '0' : `-${s}`; }
  const whole = Math.floor(n);
  if (whole < 1000) return String(whole);
  if (whole < 100000) {
    const tenths = Math.floor(whole / 100); // in tenths of a K
    return tenths % 10 ? `${Math.floor(tenths / 10)}.${tenths % 10}K` : `${tenths / 10}K`;
  }
  return `${Math.floor(whole / 1000)}K`;
}

/** A rate a second as text: '+2.5K/s'. */
export const formatRate = (n) => `+${formatMoney(Math.max(0, Number.isFinite(n) ? n : 0))}/s`;
