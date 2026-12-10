// The money formatter (issue #32): K, and M from a million (D1); rounded down for money in hand, up for prices (R7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney, formatPrice, formatRate } from '../src/ui/money_format.js';

test('below 1K plain, whole thousands as K, one decimal where needed', () => {
  assert.equal(formatMoney(0), '0');
  assert.equal(formatMoney(850), '850');
  assert.equal(formatMoney(999), '999');
  assert.equal(formatMoney(1000), '1K');
  assert.equal(formatMoney(2500), '2.5K');
  assert.equal(formatMoney(12500), '12.5K');
  assert.equal(formatMoney(60000), '60K');
  assert.equal(formatMoney(100000), '100K');
  assert.equal(formatMoney(123456), '123K');
  assert.equal(formatMoney(300000), '300K');
  assert.equal(formatMoney(999999), '999K');
});

test('D1: from 1M with M: one decimal below 10M, whole millions from 10M', () => {
  assert.equal(formatMoney(1000000), '1M');
  assert.equal(formatMoney(1250000), '1.2M');
  assert.equal(formatMoney(2479000), '2.4M');
  assert.equal(formatMoney(2400000), '2.4M');
  assert.equal(formatMoney(9999999), '9.9M');
  assert.equal(formatMoney(10000000), '10M');
  assert.equal(formatMoney(12500000), '12M');
  assert.equal(formatMoney(1e9), '1000M');
  assert.equal(formatMoney(-1250000), '-1.2M');
});

test('money in hand is rounded down, never up: it never reads as enough for a price it does not pay', () => {
  assert.equal(formatMoney(99950), '99.9K');
  assert.equal(formatMoney(99999), '99.9K');
  assert.equal(formatMoney(999.9), '999');
  assert.equal(formatMoney(1099), '1K');
  assert.equal(formatMoney(199999), '199K');
  assert.equal(formatMoney(1099999), '1M');
});

test('R7: a price is rounded up, never down: it never reads as covered by money short of it', () => {
  assert.equal(formatPrice(58350), '58.4K', 'the greyed repair button');
  assert.equal(formatMoney(58350), '58.3K');
  assert.equal(formatPrice(58300), '58.3K', 'an exact price as it is');
  assert.equal(formatPrice(100000), '100K');
  assert.equal(formatPrice(123456), '124K');
  assert.equal(formatPrice(1001), '1.1K');
  assert.equal(formatPrice(999.2), '1K');
  assert.equal(formatPrice(99950), '100K', 'rounded up into the next band reads there');
  assert.equal(formatPrice(999500), '1M');
  assert.equal(formatPrice(1250000), '1.3M');
  assert.equal(formatPrice(9950001), '10M');
  assert.equal(formatMoney(58350, 'up'), '58.4K');
  // Wherever money and a price meet, a price the money does not cover never reads as no more than the money.
  for (let price = 900; price < 3e6; price = Math.ceil(price * 1.0137)) {
    const money = price - 1;
    const [m, p] = [formatMoney(money), formatPrice(price)];
    const val = (s) => parseFloat(s) * (s.endsWith('M') ? 1e6 : s.endsWith('K') ? 1e3 : 1);
    assert.ok(val(p) > val(m), `${money} as ${m} vs price ${price} as ${p}`);
  }
});

test('guards: not a number is 0, a negative keeps its sign', () => {
  for (const v of [NaN, Infinity, -Infinity, undefined, null, '5']) assert.equal(formatMoney(v), '0');
  assert.equal(formatMoney(-2500), '-2.5K');
  assert.equal(formatMoney(-0.4), '0');
  assert.equal(formatMoney(-850), '-850');
  assert.equal(formatPrice(NaN), '0');
});

test('one more decimal on request (for telling two close amounts apart)', () => {
  assert.equal(formatMoney(120700, 'down', 1), '120.7K');
  assert.equal(formatMoney(1234567, 'down', 1), '1.23M');
  assert.equal(formatMoney(850, 'down', 1), '850');
});

test('the rate a second', () => {
  assert.equal(formatRate(2500), '+2.5K/s');
  assert.equal(formatRate(0), '+0/s');
  assert.equal(formatRate(NaN), '+0/s');
});
