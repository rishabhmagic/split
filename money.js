/* All money is whole cents. Used by the page and by the server, so both always agree. */
export const MAX_CENTS = 100_000_000;

export function parseDecimal(text, max = MAX_CENTS) {
  const s = String(text ?? '').replace(/[$%,\s]/g, '');
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(s)) return null;
  const [w, f = ''] = s.split('.');
  const n = Number(w || 0) * 100 + Number(f.padEnd(2, '0'));
  return n <= max ? n : null;
}
export const money = c => (c < 0 ? '-$' : '$') + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const plain = c => (c / 100).toFixed(2);

/* Divide total by weights with no cent lost. Leftover cents go to the largest remainders;
 * ties start at a different person depending on the total, so nobody always pays the extra cent. */
export function allocate(total, weights) {
  const n = weights.length, sum = weights.reduce((a, w) => a + BigInt(w), 0n);
  if (!n || sum <= 0n) throw new Error('Nothing to split between.');
  const T = BigInt(total), out = weights.map(w => Number(T * BigInt(w) / sum));
  const rem = weights.map(w => T * BigInt(w) % sum);
  const turn = i => (i - Math.floor(total / n) % n + n) % n;
  const order = [...weights.keys()].filter(i => weights[i] > 0).sort((a, b) => rem[a] === rem[b] ? turn(a) - turn(b) : rem[a] > rem[b] ? -1 : 1);
  let left = total - out.reduce((a, b) => a + b, 0);
  for (let i = 0; left > 0; i++, left--) out[order[i]]++;
  return out;
}

const whole = (n, max = MAX_CENTS) => Number.isSafeInteger(n) && n >= 0 && n <= max;
const fail = m => { throw new Error(m); };

/* Returns {amount, shares: {memberId: cents}} or throws a message fit to show. */
export function computeShares(split, amount, memberIds) {
  const known = new Set(memberIds), shares = {};
  const people = (who, msg) => {
    if (!Array.isArray(who) || !who.length) fail(msg);
    if (new Set(who).size !== who.length || who.some(id => !known.has(id))) fail('Someone in this split is no longer in the group.');
    return memberIds.filter(id => who.includes(id));
  };
  const give = (ids, cents) => ids.forEach((id, i) => { shares[id] = (shares[id] || 0) + cents[i]; });

  if (split.mode === 'items') {
    const { items, tax = 0, tip = 0 } = split;
    if (!Array.isArray(items) || !items.length) fail('Add at least one item.');
    if (items.length > 100) fail('That is too many items for one expense.');
    if (!whole(tax) || !whole(tip)) fail('Check the tax and tip.');
    let sub = 0;
    items.forEach((it, i) => {
      if (!whole(it.amount) || !it.amount) fail(`Enter a price for ${it.name || `item ${i + 1}`}.`);
      const ids = people(it.who, `Choose who had ${it.name || `item ${i + 1}`}.`);
      give(ids, allocate(it.amount, ids.map(() => 1))); sub += it.amount;
    });
    if (tax + tip) { const ids = Object.keys(shares); give(ids, allocate(tax + tip, ids.map(id => shares[id]))); }
    amount = sub + tax + tip;
    if (!whole(amount)) fail('That total is too large.');
    return { amount, shares };
  }

  if (!whole(amount) || !amount) fail('Enter an amount.');
  if (split.mode === 'equal') {
    const ids = people(split.who, 'Choose at least one person.');
    give(ids, allocate(amount, ids.map(() => 1)));
    return { amount, shares };
  }
  if (!['exact', 'percent', 'shares'].includes(split.mode)) fail('Choose how to split it.');
  const parts = split.parts && typeof split.parts === 'object' ? split.parts : {};
  const ids = people(Object.keys(parts).filter(id => parts[id] !== 0), 'Enter at least one share.');
  if (ids.some(id => !whole(parts[id]))) fail('Check the numbers in this split.');
  const w = ids.map(id => parts[id]), sum = w.reduce((a, b) => a + b, 0);
  if (split.mode === 'exact') { if (sum !== amount) fail(`The shares must add up to ${money(amount)}.`); give(ids, w); }
  else { if (split.mode === 'percent' && sum !== 10000) fail('The percentages must add up to 100.'); give(ids, allocate(amount, w)); }
  return { amount, shares };
}

/* Positive: the group owes them. Negative: they owe. Always sums to zero. */
export function balances(entries, memberIds) {
  const b = Object.fromEntries(memberIds.map(id => [id, 0]));
  for (const e of entries) {
    b[e.payer] += e.amount;
    if (e.kind === 'payment') b[e.to] -= e.amount;
    else for (const id in e.shares) b[id] -= e.shares[id];
  }
  return b;
}

/* A short list of payments that clears every balance: at most one fewer than the number of people. */
export function settle(bal) {
  const owe = [], due = [], out = [];
  for (const id in bal) if (bal[id] < 0) owe.push([id, -bal[id]]); else if (bal[id] > 0) due.push([id, bal[id]]);
  const big = (a, b) => b[1] - a[1];
  while (owe.length && due.length) {
    owe.sort(big); due.sort(big);
    const n = Math.min(owe[0][1], due[0][1]);
    out.push({ from: owe[0][0], to: due[0][0], amount: n });
    if (!(owe[0][1] -= n)) owe.shift();
    if (!(due[0][1] -= n)) due.shift();
  }
  return out;
}
