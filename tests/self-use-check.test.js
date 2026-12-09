const assert = require('assert');
const { findAffiliate, findSelfUse } = require('../self-use-check.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; }
  catch (e) { console.error('FAIL: ' + name + '\n  ' + e.message); process.exitCode = 1; }
}

// The Affiliates tab as the Sheets node actually returns it: real affiliates
// AND the tier settings block that shares the same tab.
const ROWS = [
  { code: 'EXAMPLE10', name: 'Example Person', email: 'them@example.com',
    phone: '15551234567', address: '12 Example St, Springfield, IL 62704, US',
    ratePct: 5, active: 'FALSE' },
  { code: '10OFFSA', name: 'Sue Anima', email: 'xuj64273@gmail.com',
    phone: '', address: '', ratePct: 8, active: 'FALSE' },
  { code: 'LIVECODE', name: 'Live Affiliate', email: 'live@gmail.com',
    phone: '15559998888', address: '99 Test Rd, Testville, TX 75001, US',
    ratePct: 5, active: 'TRUE' },
  { code: 'EMAILONLY', name: 'Email Only', email: 'solo@gmail.com',
    phone: '', address: '', ratePct: 5, active: 'TRUE' },
  // settings rows - these are NOT people
  { code: 'TIER SETTINGS  -  EDIT THESE VALUES', name: '', email: '', phone: '', address: '' },
  { code: 'tier1', name: 'Starter', email: '$0', phone: '5', address: '' },
  { code: 'windowDays', name: '180', email: '', phone: '', address: '' }
];

const clean = {
  email: 'buyer@gmail.com', phone: '14155550123', whatsapp: '',
  fullAddress: '500 Main Street, Austin, TX 73301, US'
};
const order = extra => Object.assign({}, clean, extra);

// ── the settings block must never look like an affiliate ─────────────

test('a settings row is not an affiliate', () => {
  assert.strictEqual(findAffiliate(ROWS, 'tier1'), null);
  assert.strictEqual(findAffiliate(ROWS, 'windowDays'), null);
});

test('an order quoting a settings key as a promo code is allowed', () => {
  const r = findSelfUse(order({ promoCode: 'tier1' }), ROWS);
  assert.strictEqual(r.selfUse, false);
});

// ── a code that is not live is not policed ──────────────────────────

test('a paused code used by its own owner is allowed', () => {
  const r = findSelfUse(order({ promoCode: '10OFFSA', email: 'xuj64273@gmail.com' }), ROWS);
  assert.strictEqual(r.selfUse, false, 'active=FALSE means the code is not live');
});

test('an unknown code is allowed', () => {
  assert.strictEqual(findSelfUse(order({ promoCode: 'NOSUCHCODE' }), ROWS).selfUse, false);
});

test('no promo code at all is allowed', () => {
  assert.strictEqual(findSelfUse(order({ promoCode: '' }), ROWS).selfUse, false);
  assert.strictEqual(findSelfUse(order({}), ROWS).selfUse, false);
});

// ── a genuine customer using a live code must still check out ───────

test('a genuine customer using a live code is allowed', () => {
  const r = findSelfUse(order({ promoCode: 'LIVECODE' }), ROWS);
  assert.strictEqual(r.selfUse, false);
  assert.strictEqual(r.affiliateName, 'Live Affiliate', 'the affiliate is still identified');
});

// ── ANY ONE identifier is enough: the checks are OR, not AND ─────────

test('email alone blocks', () => {
  const r = findSelfUse(order({ promoCode: 'LIVECODE', email: 'live@gmail.com' }), ROWS);
  assert.strictEqual(r.selfUse, true);
  assert.strictEqual(r.matchedOn, 'email');
});

test('phone alone blocks', () => {
  const r = findSelfUse(order({ promoCode: 'LIVECODE', phone: '+1 (555) 999-8888' }), ROWS);
  assert.strictEqual(r.selfUse, true);
  assert.strictEqual(r.matchedOn, 'phone');
});

test('whatsapp alone blocks', () => {
  const r = findSelfUse(order({ promoCode: 'LIVECODE', whatsapp: '555 999 8888' }), ROWS);
  assert.strictEqual(r.selfUse, true);
  assert.strictEqual(r.matchedOn, 'phone');
});

test('the phone match works whichever side carries the country code', () => {
  // affiliate stored WITHOUT a country code, buyer types one
  const shortSide = [{ code: 'C', name: 'C', email: 'c@gmail.com', phone: '5559998888',
    address: '', ratePct: 5, active: 'TRUE' }];
  assert.strictEqual(findSelfUse(order({ promoCode: 'C', phone: '+1 555 999 8888' }),
    shortSide).matchedOn, 'phone', 'buyer long, affiliate short');
  // affiliate stored WITH a country code, buyer omits it
  const longSide = [{ code: 'C', name: 'C', email: 'c@gmail.com', phone: '15559998888',
    address: '', ratePct: 5, active: 'TRUE' }];
  assert.strictEqual(findSelfUse(order({ promoCode: 'C', phone: '555-999-8888' }),
    longSide).matchedOn, 'phone', 'buyer short, affiliate long');
});

test('address alone blocks, ignoring punctuation and case', () => {
  const r = findSelfUse(order({ promoCode: 'LIVECODE',
    fullAddress: '99 test rd. testville tx 75001 us' }), ROWS);
  assert.strictEqual(r.selfUse, true);
  assert.strictEqual(r.matchedOn, 'address');
});

test('all three match at once and all three are reported', () => {
  const r = findSelfUse(order({ promoCode: 'livecode', email: 'LIVE@Gmail.com',
    phone: '15559998888', fullAddress: '99 Test Rd, Testville, TX 75001, US' }), ROWS);
  assert.strictEqual(r.matchedOn, 'email + phone + address');
});

test('an affiliate with only an email on file is still caught', () => {
  const r = findSelfUse(order({ promoCode: 'EMAILONLY', email: 'solo@gmail.com' }), ROWS);
  assert.strictEqual(r.selfUse, true);
  assert.strictEqual(r.matchedOn, 'email');
});

// ── blank fields must not match everyone ────────────────────────────

test('a blank affiliate phone matches no one', () => {
  const r = findSelfUse(order({ promoCode: 'EMAILONLY', phone: '', whatsapp: '' }), ROWS);
  assert.strictEqual(r.selfUse, false, 'empty phone must not equal empty phone');
});

test('a blank affiliate address matches no one', () => {
  const r = findSelfUse(order({ promoCode: 'EMAILONLY', fullAddress: '' }), ROWS);
  assert.strictEqual(r.selfUse, false);
});

test('a short shared phone fragment does not match', () => {
  const rows = [{ code: 'SHORT', name: 'S', email: 's@gmail.com', phone: '8888',
    address: '', ratePct: 5, active: 'TRUE' }];
  const r = findSelfUse(order({ promoCode: 'SHORT', phone: '14155558888' }), rows);
  assert.strictEqual(r.selfUse, false, 'fewer than 7 digits is too weak to refuse a sale on');
});

// ── the code is matched case- and space-insensitively ───────────────

test('the promo code matches regardless of case or padding', () => {
  assert.strictEqual(findSelfUse(order({ promoCode: '  LiveCode  ',
    email: 'live@gmail.com' }), ROWS).selfUse, true);
});

// ── it must never throw on junk, or the webhook dies ────────────────

test('missing or junk input does not throw', () => {
  assert.strictEqual(findSelfUse(undefined, ROWS).selfUse, false);
  assert.strictEqual(findSelfUse(order({ promoCode: 'LIVECODE' }), undefined).selfUse, false);
  assert.strictEqual(findSelfUse(order({ promoCode: 'LIVECODE' }), []).selfUse, false);
  assert.strictEqual(findSelfUse(order({ promoCode: 'LIVECODE' }), [null, {}]).selfUse, false);
  assert.strictEqual(findSelfUse({ promoCode: 'LIVECODE', email: null, phone: null,
    fullAddress: null }, ROWS).selfUse, false);
});

console.log('self-use-check: ' + passed + ' passed');
