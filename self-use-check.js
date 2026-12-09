// Decides whether an order is an affiliate buying with their own promo code.
//
// SOURCE OF TRUTH for the "Self-Use Check" Code node in n8n
// `GMG - Create Order`. The node runs a COPY of findSelfUse() inline, because
// an n8n Code node cannot require() a module. If you change the rules here,
// change them in the node too - and vice versa. The tests in
// tests/self-use-check.test.js pin the intended behaviour either way.
//
// Why this exists: an affiliate code gives the buyer 10% off AND pays the
// affiliate their commission. Used on their own order that is ~18% off every
// purchase, forever, and it turns a promoter into a permanently discounted
// reseller. Self-use was already caught AFTER payment by GMG - Affiliate
// Notify, which stamps the order SELF-USE and pays nothing; this refuses it at
// checkout so the order is never placed at all.
//
// EXACT MATCHES ONLY. A different email address walks straight through. This
// stops the careless, not the determined - the post-payment flag remains the
// real control. Deliberate: a fuzzy rule would refuse genuine customers, and a
// refused customer may simply not buy.

function norm(s) {
  return String(s === undefined || s === null ? '' : s).trim().toLowerCase();
}

function digits(s) {
  return String(s === undefined || s === null ? '' : s).replace(/\D/g, '');
}

function key(s) {
  return norm(s).replace(/[^a-z0-9]/g, '');
}

// Finds the active affiliate owning this promo code, or null.
//
// Two guards matter here:
//   - AN AFFILIATE HAS AN EMAIL WITH AN @ IN IT. The tier settings block
//     shares the Affiliates tab, so rows like "tier1" and "windowDays" come
//     back from the sheet as items too. Without this, "tier1" is treated as a
//     person whose email is "$0".
//   - A PAUSED CODE IS NOT POLICED. active=FALSE means the code is not live,
//     so there is nothing to protect and no reason to refuse anyone.
function findAffiliate(rows, code) {
  const wanted = norm(code);
  if (!wanted) return null;
  for (let i = 0; i < (rows || []).length; i++) {
    const a = rows[i] || {};
    if (String(a.email || '').indexOf('@') < 0) continue;
    if (norm(a.code) !== wanted) continue;
    if (norm(a.active) !== 'true') continue;
    return a;
  }
  return null;
}

// True when two phone numbers are the same number written differently.
//
// Compared BOTH ways round, with the shorter number as the needle. The same
// number reaches us as +1 555..., 1555... or 555... depending on whether the
// person typed a country code, and the affiliate's stored copy is just as
// likely to be the long form as the short one. A one-directional endsWith
// caught only the case where the BUYER typed the longer form, so an affiliate
// stored with a country code slipped through by omitting it.
//
// The 7-digit floor applies to the shorter number: below that a coincidental
// tail is likely, and refusing a sale on a 4-digit overlap would be wrong.
function phoneMatch(a, b) {
  const x = digits(a);
  const y = digits(b);
  if (!x || !y) return false;
  const short = x.length <= y.length ? x : y;
  const long = x.length <= y.length ? y : x;
  if (short.length < 7) return false;
  return long.endsWith(short);
}

// Returns { selfUse, matchedOn, affiliateName }.
//
// ANY ONE identifier matching is enough - the checks are OR, not AND. An
// affiliate who has only an email on file can therefore still be caught, and
// one who changes only their email cannot.
//
// The length floors exist so a blank or near-blank field on the affiliate's
// row cannot match everyone: an empty address would otherwise key() to "" and
// equal every other empty address.
function findSelfUse(body, rows) {
  const b = body || {};
  const aff = findAffiliate(rows, b.promoCode);
  if (!aff) return { selfUse: false, matchedOn: '', affiliateName: '' };

  const hits = [];
  const aEmail = norm(aff.email);
  const aPhone = digits(aff.phone);
  const aAddr = key(aff.address);

  if (aEmail && norm(b.email) === aEmail) hits.push('email');
  if (phoneMatch(aff.phone, b.phone) || phoneMatch(aff.phone, b.whatsapp)) hits.push('phone');
  if (aAddr && aAddr.length >= 12 && key(b.fullAddress) === aAddr) hits.push('address');

  return {
    selfUse: hits.length > 0,
    matchedOn: hits.join(' + '),
    affiliateName: String(aff.name || '').trim()
  };
}

module.exports = { norm, digits, key, phoneMatch, findAffiliate, findSelfUse };
