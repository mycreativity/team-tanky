// The K money formatter (issue #32).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney, formatRate } from '../src/ui/money_format.js';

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
  assert.equal(formatMoney(1250000), '1250K');
});

test('rounded down, never up: the money never reads as enough for a price it does not pay', () => {
  assert.equal(formatMoney(99950), '99.9K');
  assert.equal(formatMoney(99999), '99.9K');
  assert.equal(formatMoney(999.9), '999');
  assert.equal(formatMoney(1099), '1K');
  assert.equal(formatMoney(199999), '199K');
});

test('guards: not a number is 0, a negative keeps its sign', () => {
  for (const v of [NaN, Infinity, -Infinity, undefined, null, '5']) assert.equal(formatMoney(v), '0');
  assert.equal(formatMoney(-2500), '-2.5K');
  assert.equal(formatMoney(-0.4), '0');
  assert.equal(formatMoney(-850), '-850');
});

test('the rate a second', () => {
  assert.equal(formatRate(2500), '+2.5K/s');
  assert.equal(formatRate(0), '+0/s');
  assert.equal(formatRate(NaN), '+0/s');
});
