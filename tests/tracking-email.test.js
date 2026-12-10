const { test } = require('node:test');
const assert = require('node:assert');
const { parseNumbers, decideSend, SHIPPABLE } = require('../tracking-email.js');

const row = (over) => Object.assign({
  orderId: 'ORDER-1', status: 'PAID', trackingEmailed: '', packageCount: 1
}, over);

test('parseNumbers splits on newline, comma, semicolon and slash', () => {
  assert.deepStrictEqual(parseNumbers('A1\nB2, C3;D4/E5'), ['A1', 'B2', 'C3', 'D4', 'E5']);
});

test('parseNumbers trims and drops blanks', () => {
  assert.deepStrictEqual(parseNumbers('  A1 ,, \n B2 '), ['A1', 'B2']);
});

test('parseNumbers on empty input is an empty list', () => {
  assert.deepStrictEqual(parseNumbers(''), []);
  assert.deepStrictEqual(parseNumbers(undefined), []);
});

test('BANK_TRANSFER is shippable - those orders never reach PAID', () => {
  assert.ok(SHIPPABLE.includes('BANK_TRANSFER'));
  assert.ok(SHIPPABLE.includes('PAID'));
});

test('a missing row alerts, it does not send', () => {
  const d = decideSend({ row: null, trackingNumbers: ['A1'], orderId: 'ORDER-X' });
  assert.strictEqual(d.action, 'alert');
  assert.strictEqual(d.reason, 'order-not-found');
  assert.strictEqual(d.orderId, 'ORDER-X');
});

test('an EXPIRED order alerts - a number against it means the wrong tag', () => {
  const d = decideSend({ row: row({ status: 'EXPIRED' }), trackingNumbers: ['A1'] });
  assert.strictEqual(d.action, 'alert');
  assert.strictEqual(d.reason, 'not-shippable');
  assert.strictEqual(d.status, 'EXPIRED');
});

test('first number on a clean order sends, flagged as first', () => {
  const d = decideSend({ row: row(), trackingNumbers: ['A1'] });
  assert.strictEqual(d.action, 'send');
  assert.deepStrictEqual(d.newNumbers, ['A1']);
  assert.strictEqual(d.isFirst, true);
  assert.strictEqual(d.emailedAfter, 'A1');
});

test('nothing new means nothing happens', () => {
  const d = decideSend({ row: row({ trackingEmailed: 'A1' }), trackingNumbers: ['A1'] });
  assert.strictEqual(d.action, 'skip');
  assert.strictEqual(d.reason, 'no-new-numbers');
});

test('a second parcel sends only the new number and is not first', () => {
  const d = decideSend({ row: row({ trackingEmailed: 'A1', packageCount: 2 }), trackingNumbers: ['A1', 'B2'] });
  assert.strictEqual(d.action, 'send');
  assert.deepStrictEqual(d.newNumbers, ['B2']);
  assert.strictEqual(d.isFirst, false);
  assert.strictEqual(d.emailedAfter, 'A1\nB2');
});

test('a corrected number resends with no special case', () => {
  const d = decideSend({ row: row({ trackingEmailed: 'A1' }), trackingNumbers: ['A2'] });
  assert.strictEqual(d.action, 'send');
  assert.deepStrictEqual(d.newNumbers, ['A2']);
  assert.strictEqual(d.emailedAfter, 'A1\nA2');
});

test('two numbers at once go in one email', () => {
  const d = decideSend({ row: row({ packageCount: 2 }), trackingNumbers: ['A1', 'B2'] });
  assert.deepStrictEqual(d.newNumbers, ['A1', 'B2']);
  assert.strictEqual(d.isFirst, true);
});

test('packageCount defaults to 1 when the cell is blank or junk', () => {
  assert.strictEqual(decideSend({ row: row({ packageCount: '' }), trackingNumbers: ['A1'] }).packageCount, 1);
  assert.strictEqual(decideSend({ row: row({ packageCount: 'x' }), trackingNumbers: ['A1'] }).packageCount, 1);
  assert.strictEqual(decideSend({ row: row({ packageCount: '2' }), trackingNumbers: ['A1'] }).packageCount, 2);
});

test('no tracking numbers at all is a skip, never an alert', () => {
  assert.strictEqual(decideSend({ row: row(), trackingNumbers: [] }).action, 'skip');
});

test('duplicates within one input collapse', () => {
  const d = decideSend({ row: row(), trackingNumbers: ['A1', 'A1'] });
  assert.deepStrictEqual(d.newNumbers, ['A1']);
  assert.strictEqual(d.emailedAfter, 'A1');
});

// --------------------------------------------- whitespace inside a number
// REAL INCIDENT, 2026-12-10. ORDER-1796657543980's second number was typed
// into Sales Ops as `9400 1401 0962 8141 8391 61`. The customer email went
// out fine (it only displays the string) but Shippo answered
// `400 Invalid tracking number`, so the parcel was never subscribed to
// status updates and no in-transit or delivered email could ever fire.
// A carrier number never legitimately contains a space, so strip them.

test('parseNumbers strips spaces inside a number', () => {
  assert.deepStrictEqual(
    parseNumbers('9400 1401 0962 8141 8391 61'),
    ['9400140109628141839161']
  );
});

test('parseNumbers strips tabs and non-breaking spaces too', () => {
  assert.deepStrictEqual(parseNumbers('94 00\t1401 0962'), ['940014010962']);
});

test('parseNumbers still splits on the real separators after stripping', () => {
  assert.deepStrictEqual(
    parseNumbers('9400 1401, 9205 5904\n9400 7777'),
    ['94001401', '92055904', '94007777']
  );
});

test('a spaced number already emailed unspaced is NOT emailed again', () => {
  const out = decideSend({
    row: row({ trackingEmailed: '9400140109628141839161' }),
    trackingNumbers: ['9400 1401 0962 8141 8391 61'],
  });
  assert.strictEqual(out.action, 'skip');
  assert.strictEqual(out.reason, 'no-new-numbers');
});

test('a number emailed WITH spaces is not re-emailed once typed clean', () => {
  // The reverse of the case above, and the one that matters for the live
  // sheet: Orders.trackingEmailed already holds the spaced string.
  const out = decideSend({
    row: row({ trackingEmailed: '9205590407363601118620\n9400 1401 0962 8141 8391 61' }),
    trackingNumbers: ['9205590407363601118620', '9400140109628141839161'],
  });
  assert.strictEqual(out.action, 'skip');
});

test('the number the customer is emailed carries no spaces', () => {
  const out = decideSend({
    row: row({ trackingEmailed: '' }),
    trackingNumbers: ['9400 1401 0962 8141 8391 61'],
  });
  assert.deepStrictEqual(out.newNumbers, ['9400140109628141839161']);
  assert.strictEqual(out.emailedAfter, '9400140109628141839161');
});
