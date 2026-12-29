import { parseDecimal, money, plain, computeShares, balances, settle } from './money.js';

const LOCAL = location.hostname === '127.0.0.1';
const API = LOCAL ? 'http://127.0.0.1:8787' : 'https://split-api.rishabhmagic.workers.dev';
const $ = s => document.querySelector(s), app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ICON = {
  x: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m3 3 10 10M13 3 3 13"/></svg>',
  go: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg>',
  ok: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 10.5 4 4 8-9"/></svg>'
};

/* What this device remembers: groups by invite token {name, me, doc}, and the owner's session. */
const KEY = 'split.v1';
let store = { groups: {} };
try { store = { groups: {}, ...JSON.parse(localStorage.getItem(KEY)) }; } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch {} };

async function api(method, path, auth, body) {
  let r;
  try {
    r = await fetch(API + path, { method, headers: { ...(auth && { Authorization: `Bearer ${auth}` }), ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  } catch { throw Object.assign(new Error('You seem to be offline. Nothing was saved; try again.'), { offline: true }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something failed. Try again.'), { status: r.status });
  return j;
}

let token = null, view = '', form = null, busy = false;
const doc = () => store.groups[token]?.doc;
const me = () => { const g = store.groups[token]; return g?.doc?.members.some(m => m.id === g.me) ? g.me : null; };
const ids = () => doc().members.map(m => m.id);
const name = (id, start = false) => id === me() ? (start ? 'You' : 'you') : doc().members.find(m => m.id === id)?.name ?? 'Someone';
const N = id => esc(name(id, true)), nm = id => esc(name(id));
const go = p => { location.hash = p; };
const home = () => `/g/${token}`;
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const day = (s, o) => new Date(`${s}T12:00:00`).toLocaleDateString('en-US', o);
const inviteLink = t => `${location.origin}/#/g/${t}`;

let toastTimer;
function toast(msg, label, act) {
  clearTimeout(toastTimer);
  $('#toast').innerHTML = `<div><span>${esc(msg)}</span>${label ? `<button class="link" type="button">${label}</button>` : ''}</div>`;
  if (label) $('#toast button').onclick = () => { $('#toast').innerHTML = ''; act(); };
  toastTimer = setTimeout(() => { $('#toast').innerHTML = ''; }, label ? 8000 : 4000);
}

async function pull(t = token) {
  const g = store.groups[t], had = g?.doc;
  try {
    const d = await api('GET', `/g${had ? `?rev=${had.rev}` : ''}`, t);
    $('#sync').textContent = '';
    if (d.same) return false;
    store.groups[t] = { ...g, name: d.name, doc: d }; save(); return true;
  } catch (e) {
    if (e.status === 404) { delete store.groups[t]; save(); }
    else if (had) { $('#sync').textContent = e.offline ? 'Offline' : 'Not updated'; return false; }
    throw e;
  }
}

/* ---------- views ---------- */
const V = {};

V.home = () => {
  const gs = Object.entries(store.groups);
  return `<div class="stack">${gs.length ? `<h1>Your groups</h1><div class="tiles">${gs.map(([t, g]) => {
    const d = g.doc, b = d && g.me in Object.fromEntries(d.members.map(m => [m.id, 1])) ? balances(d.entries, d.members.map(m => m.id))[g.me] : null;
    return `<a class="tile" href="#/g/${esc(t)}"><span>${esc(g.name)}${b === null ? '' : `<br><span class="muted num">${b > 0 ? `You are owed ${money(b)}` : b < 0 ? `You owe ${money(-b)}` : 'Settled up'}</span>`}</span>${ICON.go}</a>`;
  }).join('')}</div>` : `<h1>Share expenses with friends</h1><p>${store.session ? 'Create your first group, then send its link to your friends.' : 'Open the invite link a friend sent you to see your group.'}</p>`}
  <div class="actions">${store.session ? '<a class="btn" href="#/new">New group</a><button class="link" data-act="signout">Sign out</button>' : '<a class="link" href="#/signin">Sign in to create groups</a>'}</div></div>`;
};

V.signin = () => `<form data-do="signin"><h1>Sign in</h1><p>Only the owner of this site needs a PIN. Friends use an invite link.</p>
  <label class="field">PIN<input class="input" name="pin" type="password" inputmode="numeric" autocomplete="current-password" required></label>
  <p class="err" role="alert"></p><button class="btn">Sign in</button></form>`;

V.new = () => `<form data-do="create"><h1>New group</h1>
  <label class="field">Group name<input class="input" name="name" maxlength="60" placeholder="Lake Tahoe" required></label>
  <label class="field">Your name<input class="input" name="me" maxlength="40" autocomplete="given-name" required></label>
  <label class="field">Friends, separated by commas<input class="input" name="friends" placeholder="Sam, Priya, Alex"></label>
  <p class="muted">Friends can also add themselves when they open the link.</p>
  <p class="err" role="alert"></p><button class="btn">Create group</button></form>`;

V.who = () => `<div class="stack"><h1>${esc(doc().name)}</h1><h2>Which one are you?</h2>
  <div class="tiles">${doc().members.map(m => `<button class="tile" data-act="iam" data-id="${m.id}">${esc(m.name)}${ICON.go}</button>`).join('')}</div>
  <form data-do="join"><div class="inline"><label class="field">Not listed? Add your name<input class="input" name="name" maxlength="40" autocomplete="given-name" required></label><button class="btn ghost">Join</button></div><p class="err" role="alert"></p></form></div>`;

V.group = () => {
  const d = doc(), bal = balances(d.entries, ids()), mine = bal[me()], pays = settle(bal);
  pays.sort((a, b) => [b.from, b.to].includes(me()) - [a.from, a.to].includes(me()));
  let month = '';
  const rows = d.entries.map(e => {
    const m = day(e.date, { month: 'long', year: 'numeric' }), head = m !== month ? `${month ? '</ul></section>' : ''}<section><h2>${m}</h2><ul class="list">` : ''; month = m;
    const net = (e.payer === me() ? e.amount : 0) - (e.shares?.[me()] || 0);
    const side = e.kind === 'payment' ? `<b class="num">${money(e.amount)}</b>` : net > 0 ? `<small>you lent</small><b class="num">${money(net)}</b>` : net < 0 ? `<small>you owe</small><b class="num">${money(-net)}</b>` : `<small>${e.shares[me()] ? 'just you' : 'not you'}</small>`;
    return `${head}<li><a class="entry" href="#${home()}/${e.kind === 'payment' ? 'pay' : 'edit'}/${e.id}"><span class="day" aria-label="${day(e.date, { month: 'long', day: 'numeric' })}">${+e.date.slice(8)}</span><span>${e.kind === 'payment' ? `<b>${N(e.payer)} paid ${nm(e.to)}</b><small>Payment</small>` : `<b>${esc(e.title)}</b><small class="num">${N(e.payer)} paid ${money(e.amount)}</small>`}</span><span class="side">${side}</span></a></li>`;
  }).join('') + (month ? '</ul></section>' : '');
  return `<div class="stack"><div class="top"><h1>${esc(d.name)}</h1><a class="link" href="#${home()}/people">People</a></div>
  <section class="hero" aria-label="Balance">
    ${!d.entries.length ? '<div><span class="sum">No expenses yet</span><span class="soft">Add the first one and Split works out who owes what.</span></div>' : `<div><span class="soft">${mine > 0 ? 'You are owed' : mine < 0 ? 'You owe' : 'Your balance'}</span><span class="sum num">${money(Math.abs(mine))}</span></div>
    ${pays.length ? `<ul class="debts">${pays.map(p => `<li><span>${N(p.from)} ${p.from === me() ? 'pay' : 'pays'} ${nm(p.to)} <b class="num">${money(p.amount)}</b></span><button class="link" data-act="settle" data-from="${p.from}" data-to="${p.to}" data-amount="${p.amount}" aria-label="Record payment from ${N(p.from)} to ${nm(p.to)}">Record</button></li>`).join('')}</ul>` : `<span class="done">${ICON.ok}Everyone is settled up</span>`}`}
    <a class="btn wide" href="#${home()}/add">Add expense</a>
  </section>
  ${d.members.length === 1 ? '<div class="actions"><span>It’s only you here so far.</span><button class="btn ghost sm" data-act="invite">Invite friends</button></div>' : ''}${rows}</div>`;
};

V.people = () => {
  const d = doc(), bal = balances(d.entries, ids());
  return `<div class="stack"><a class="link" href="#${home()}">Back to ${esc(d.name)}</a><h1>People</h1>
  <ul class="list">${d.members.map(m => `<li><form data-do="rename" data-id="${m.id}"><div class="inline"><label class="field"><span>${m.id === me() ? 'You' : 'Name'} <span class="muted num">${bal[m.id] > 0 ? `is owed ${money(bal[m.id])}`.replace('is', m.id === me() ? 'are' : 'is') : bal[m.id] < 0 ? `${m.id === me() ? 'owe' : 'owes'} ${money(-bal[m.id])}` : 'settled up'}</span></span><input class="input" name="name" maxlength="40" value="${esc(m.name)}" required></label><span class="actions"><button class="btn ghost sm" aria-label="Rename ${esc(m.name)}">Rename</button><button class="x" type="button" data-act="remove" data-id="${m.id}" aria-label="Remove ${esc(m.name)}">${ICON.x}</button></span></div><p class="err" role="alert"></p></form></li>`).join('')}</ul>
  <form data-do="addperson"><div class="inline"><label class="field">Add someone<input class="input" name="name" maxlength="40" required></label><button class="btn">Add</button></div><p class="err" role="alert"></p></form>
  <section class="stack"><h2>Invite link</h2><p>Anyone with this link can see and change this group, so send it only to people in it.</p><div class="actions"><button class="btn" data-act="invite">Share link</button><button class="link" data-act="switch">I’m someone else</button></div></section>
  <form data-do="renamegroup"><div class="inline"><label class="field">Group name<input class="input" name="name" maxlength="60" value="${esc(d.name)}" required></label><button class="btn ghost">Save</button></div><p class="err" role="alert"></p></form>
  ${store.session ? '<div class="actions"><button class="link" data-act="newlink">Replace the invite link</button><button class="link danger" data-act="delgroup">Delete group</button></div>' : ''}</div>`;
};

/* ---------- expense form ---------- */
const MODES = { equal: 'Equally', exact: 'Exact', percent: 'Percent', shares: 'Shares', items: 'Items' };
const blankItem = () => ({ name: '', amount: '', who: [] });
function startExpense(e) {
  const s = e?.split, of = (mode, f) => Object.fromEntries(ids().map(id => [id, s?.mode === mode ? (s.parts[id] ? f(s.parts[id]) : '') : mode === 'shares' ? '1' : '']));
  const trim = n => plain(n).replace(/\.?0+$/, '');
  form = {
    id: e?.id || crypto.randomUUID(), rev: e?.rev, title: e?.title || '', amount: e ? plain(e.amount) : '', payer: e?.payer || me(), date: e?.date || today(), mode: s?.mode || 'equal',
    who: s?.mode === 'equal' ? [...s.who] : ids(), exact: of('exact', plain), percent: of('percent', trim), shares: of('shares', trim),
    items: s?.mode === 'items' ? s.items.map(i => ({ ...i, amount: plain(i.amount), who: [...i.who] })) : [blankItem()], tax: s?.tax ? plain(s.tax) : '', tip: s?.tip ? plain(s.tip) : ''
  };
}
const filled = i => i.name.trim() || i.amount.trim() || i.who.length;
function readSplit() {
  const f = form, m = f.mode, opt = (v, label) => { if (!v.trim()) return 0; const n = parseDecimal(v); if (n === null) throw new Error(`Check ${label}.`); return n; };
  if (m === 'equal') return { mode: m, who: f.who };
  if (m === 'items') return { mode: m, tax: opt(f.tax, 'the tax'), tip: opt(f.tip, 'the tip'), items: f.items.filter(filled).map(i => ({ name: i.name.trim(), amount: opt(i.amount, `the price of ${i.name.trim() || 'each item'}`), who: i.who })) };
  return { mode: m, parts: Object.fromEntries(ids().map(id => [id, opt(f[m][id], `the number for ${name(id)}`)])) };
}
const result = () => computeShares(readSplit(), parseDecimal(form.amount), ids());

function splitFields() {
  const f = form, m = f.mode, mem = doc().members;
  if (m === 'equal') return mem.map(p => `<label class="person eq"><span><input type="checkbox" data-who="${p.id}" ${f.who.includes(p.id) ? 'checked' : ''}>${N(p.id)}</span><output data-out="${p.id}"></output></label>`).join('');
  if (m !== 'items') return mem.map(p => `<label class="person"><span>${N(p.id)}</span><input class="input amt" inputmode="decimal" autocomplete="off" data-part="${p.id}" value="${esc(f[m][p.id])}" placeholder="0" aria-label="${{ exact: 'Dollars', percent: 'Percent', shares: 'Shares' }[m]} for ${nm(p.id)}"><output data-out="${p.id}"></output></label>`).join('');
  return f.items.map((it, i) => `<div class="item" role="group" aria-label="Item ${i + 1}"><input class="input" data-item="${i}" data-k="name" maxlength="60" value="${esc(it.name)}" placeholder="Item" aria-label="Item name"><input class="input amt" inputmode="decimal" autocomplete="off" data-item="${i}" data-k="amount" value="${esc(it.amount)}" placeholder="0.00" aria-label="Price"><button class="x" type="button" data-act="dropitem" data-i="${i}" aria-label="Remove item ${i + 1}">${ICON.x}</button>
    <div class="chips">${mem.map(p => `<button class="chip" type="button" data-act="had" data-i="${i}" data-id="${p.id}" aria-pressed="${it.who.includes(p.id)}">${N(p.id)}</button>`).join('')}<button class="chip" type="button" data-act="hadall" data-i="${i}">Everyone</button></div></div>`).join('')
    + `<button class="btn ghost wide" type="button" data-act="additem">Add item</button><div class="two" style="margin-top:var(--space-md)"><label class="field">Tax<input class="input amt" inputmode="decimal" autocomplete="off" data-f="tax" value="${esc(f.tax)}" placeholder="0.00"></label><label class="field">Tip<input class="input amt" inputmode="decimal" autocomplete="off" data-f="tip" value="${esc(f.tip)}" placeholder="0.00"></label></div><p class="muted">Tax and tip are shared in proportion to what each person had.</p>`;
}
V.expense = () => {
  const f = form, items = f.mode === 'items';
  return `<form data-do="expense"><h1>${f.rev ? 'Edit expense' : 'Add expense'}</h1>
  <label class="field">What was it for?<input class="input" data-f="title" maxlength="80" value="${esc(f.title)}" placeholder="Dinner" autocomplete="off"></label>
  ${items ? '' : `<label class="field">Amount in dollars<input class="input amt big" data-f="amount" inputmode="decimal" autocomplete="off" value="${esc(f.amount)}" placeholder="0.00"></label>`}
  <div class="two"><label class="field">Paid by<select class="input" data-f="payer">${doc().members.map(m => `<option value="${m.id}" ${m.id === f.payer ? 'selected' : ''}>${N(m.id)}</option>`).join('')}</select></label><label class="field">Date<input class="input" type="date" data-f="date" value="${f.date}"></label></div>
  <fieldset><legend>How to split it</legend><div class="modes">${Object.entries(MODES).map(([k, l]) => `<label><input type="radio" name="mode" value="${k}" ${k === f.mode ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
  <div id="fields">${splitFields()}</div><div class="totals num" id="totals"></div>
  <p class="err" role="alert"></p><div class="actions"><button class="btn">${f.rev ? 'Save changes' : 'Add expense'}</button><a class="link" href="#${home()}">Cancel</a>${f.rev ? '<button class="link danger" type="button" data-act="delentry">Delete</button>' : ''}</div></form>`;
};
function live() {
  if (view !== 'expense') return;
  const f = form, total = parseDecimal(f.amount), box = $('#totals');
  let r = null, msg = ''; try { r = result(); } catch (e) { msg = e.message; }
  app.querySelectorAll('[data-out]').forEach(o => { o.textContent = r?.shares[o.dataset.out] ? money(r.shares[o.dataset.out]) : ''; });
  if (f.mode === 'items') box.innerHTML = r ? Object.entries(r.shares).map(([id, c]) => `<div><span>${N(id)}</span><span>${money(c)}</span></div>`).join('') + `<div><b>Total</b><b>${money(r.amount)}</b></div>` : `<div><span>${esc(msg)}</span></div>`;
  else if (f.mode === 'exact' || f.mode === 'percent') {
    const sum = ids().reduce((a, id) => a + (parseDecimal(f[f.mode][id]) || 0), 0), pct = f.mode === 'percent', left = (pct ? 10000 : total || 0) - sum, show = n => pct ? `${n / 100}%` : money(n);
    box.innerHTML = `<div><b>${left < 0 ? 'Over by' : 'Left to assign'}</b><b>${show(Math.abs(left))}</b></div>`;
  }
  box.hidden = f.mode === 'equal' || f.mode === 'shares';
}

function startPayment(p) { form = { id: p.id || crypto.randomUUID(), rev: p.rev, payer: p.payer, to: p.to, amount: plain(p.amount), date: p.date || today() }; }
V.payment = () => {
  const f = form, sel = (k, l) => `<label class="field">${l}<select class="input" data-f="${k}">${doc().members.map(m => `<option value="${m.id}" ${m.id === f[k] ? 'selected' : ''}>${N(m.id)}</option>`).join('')}</select></label>`;
  return `<form data-do="payment"><h1>${f.rev ? 'Edit payment' : 'Record a payment'}</h1><p>This only records money already sent another way, such as cash or Venmo.</p>
  <div class="two">${sel('payer', 'Who paid')}${sel('to', 'Who received it')}</div>
  <label class="field">Amount in dollars<input class="input amt big" data-f="amount" inputmode="decimal" autocomplete="off" value="${esc(f.amount)}"></label>
  <label class="field">Date<input class="input" type="date" data-f="date" value="${f.date}"></label>
  <p class="err" role="alert"></p><div class="actions"><button class="btn">${f.rev ? 'Save changes' : 'Record payment'}</button><a class="link" href="#${home()}">Cancel</a>${f.rev ? '<button class="link danger" type="button" data-act="delentry">Delete</button>' : ''}</div></form>`;
};

/* ---------- actions ---------- */
const put = (id, body) => api('PUT', `/g/entries/${id}`, token, { ...body, by: me() });
async function invite() {
  const url = inviteLink(token);
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: doc().name, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast('Invite link copied'); } catch { prompt('Copy this invite link', url); }
}
const DO = {
  async signin(v) { store.session = (await api('POST', '/login', null, { pin: v.pin.trim() })).session; save(); await ownerGroups(); go('/'); },
  async create(v) {
    const r = await api('POST', '/groups', store.session, { name: v.name, members: [v.me, ...v.friends.split(',').map(s => s.trim()).filter(Boolean)] });
    store.groups[r.token] = { name: v.name, me: r.me }; save(); go(`/g/${r.token}/people`);
  },
  async join(v) { const r = await api('POST', '/g/members', token, { name: v.name }); await pull(); store.groups[token].me = r.id; save(); render(); },
  async addperson(v) { await api('POST', '/g/members', token, { name: v.name }); await pull(); render(); toast(`${v.name.trim()} added`); },
  async rename(v, el) { await api('PUT', `/g/members/${el.dataset.id}`, token, { name: v.name }); await pull(); render(); toast('Name saved'); },
  async renamegroup(v) { await api('PUT', '/g', token, { name: v.name }); await pull(); render(); toast('Name saved'); },
  async expense() {
    if (!form.title.trim()) throw new Error('Say what it was for.');
    const split = readSplit(), { amount } = result();
    await put(form.id, { kind: 'expense', rev: form.rev, title: form.title, amount, payer: form.payer, date: form.date, split }); await saved('Expense saved');
  },
  async payment() {
    const amount = parseDecimal(form.amount); if (!amount) throw new Error('Enter an amount.');
    await put(form.id, { kind: 'payment', rev: form.rev, payer: form.payer, to: form.to, amount, date: form.date }); await saved('Payment saved');
  }
};
async function saved(msg) { form = null; await pull().catch(() => {}); go(home()); toast(msg); }

const ACT = {
  signout() { delete store.session; save(); render(); },
  iam(el) { store.groups[token].me = el.dataset.id; save(); render(); },
  switch() { delete store.groups[token].me; save(); go(home()); },
  invite,
  settle(el) { startPayment({ payer: el.dataset.from, to: el.dataset.to, amount: +el.dataset.amount }); go(`${home()}/pay/new`); },
  async remove(el) { const n = name(el.dataset.id, true); await api('DELETE', `/g/members/${el.dataset.id}`, token); await pull(); render(); toast(`${n} removed`); },
  additem() { form.items.push(blankItem()); redraw(`[data-item="${form.items.length - 1}"]`); },
  dropitem(el) { form.items.splice(+el.dataset.i, 1); if (!form.items.length) form.items.push(blankItem()); redraw('[data-act=additem]'); },
  had(el) { const w = form.items[el.dataset.i].who, i = w.indexOf(el.dataset.id); i < 0 ? w.push(el.dataset.id) : w.splice(i, 1); el.setAttribute('aria-pressed', i < 0); live(); },
  hadall(el) { form.items[el.dataset.i].who = ids(); redraw(`[data-act=hadall][data-i="${el.dataset.i}"]`); },
  async delentry() {
    const old = doc().entries.find(e => e.id === form.id), t = token;
    if (!old) throw new Error('This was already deleted.');
    const { rev } = await api('DELETE', `/g/entries/${old.id}?rev=${form.rev}`, token); await saved('');
    toast('Deleted', 'Undo', async () => { try { await api('PUT', `/g/entries/${old.id}`, t, { ...old, rev }); await pull(t); if (token === t && !form) render(); toast('Restored'); } catch (e) { toast(e.message); } });
  },
  async newlink() {
    if (!confirm('Replace the invite link? The current link stops working for everyone, and you will need to send the new one.')) return;
    const r = await api('POST', `/groups/${doc().id}/link`, store.session), old = token;
    store.groups[r.token] = store.groups[old]; delete store.groups[old]; save(); go(`/g/${r.token}/people`); toast('New link ready. Share it with your friends.');
  },
  async delgroup() {
    if (!confirm(`Delete ${doc().name} and all its expenses for everyone? This can’t be undone.`)) return;
    await api('DELETE', `/groups/${doc().id}`, store.session); delete store.groups[token]; save(); go('/'); toast('Group deleted');
  }
};
function redraw(focus) { $('#fields').innerHTML = splitFields(); live(); if (focus) $(`#fields ${focus}`)?.focus(); }
const signedOut = e => { if (e.status === 401 && view !== 'signin') { delete store.session; save(); go('/signin'); } };

app.addEventListener('submit', async ev => {
  ev.preventDefault(); if (busy) return;
  const el = ev.target, err = el.querySelector('.err'), btn = el.querySelector('button:not([type=button])');
  err.textContent = ''; busy = true; btn.disabled = true;
  try { await DO[el.dataset.do](Object.fromEntries(new FormData(el)), el); } catch (e) { err.textContent = e.message; signedOut(e); } finally { busy = false; btn.disabled = false; }
});
app.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-act]'); if (!el || busy) return;
  const slow = ACT[el.dataset.act](el); if (!(slow instanceof Promise)) return;
  busy = true; try { await slow; } catch (e) { toast(e.message); signedOut(e); } finally { busy = false; }
});
app.addEventListener('input', ev => {
  const el = ev.target, d = el.dataset; if (!form) return;
  if (d.f) form[d.f] = el.value;
  else if (d.part) form[form.mode][d.part] = el.value;
  else if (d.item) form.items[d.item][d.k] = el.value;
  else if (d.who) form.who = ids().filter(id => id === d.who ? el.checked : form.who.includes(id));
  else if (el.name === 'mode') {
    const had = form.mode; if (had === 'items') { try { form.amount = plain(result().amount); } catch {} }
    form.mode = el.value; paint(); $('[name=mode]:checked').focus(); return;
  } else return;
  live();
});

/* ---------- routing ---------- */
function paint() { app.innerHTML = V[view](); live(); }
function show(v) { view = v; paint(); }
async function ownerGroups() {
  const { groups } = await api('GET', '/groups', store.session), next = {};
  const byId = Object.fromEntries(Object.values(store.groups).filter(g => g.doc).map(g => [g.doc.id, g]));
  for (const g of groups) next[g.token] = { ...(store.groups[g.token] || byId[g.id]), name: g.name };
  const mine = new Set(groups.map(g => g.id));
  for (const [t, g] of Object.entries(store.groups)) if (!next[t] && !mine.has(g.doc?.id)) next[t] = g;
  store.groups = next; save();
}
const failed = e => { view = 'failed'; app.innerHTML = `<div class="stack"><h1>${e.status === 404 ? 'This group isn’t available' : 'Couldn’t load this group'}</h1><p>${esc(e.message)}</p><div class="actions">${e.status === 404 ? '' : '<button class="btn" onclick="void 0" id="again">Try again</button>'}<a class="link" href="#/">Your groups</a></div></div>`; const b = $('#again'); if (b) b.onclick = render; };

let run = 0;
async function render() {
  const my = ++run, [root, t, page, id] = location.hash.slice(2).split('/');
  if (root !== 'g' || !t) {
    token = null; form = null; document.title = 'Split';
    if (root === 'signin') return show('signin');
    if (root === 'new') return store.session ? show('new') : go('/signin');
    show('home');
    if (store.session) { try { await ownerGroups(); } catch (e) { if (e.status === 401) signedOut(e); } }
    await Promise.allSettled(Object.keys(store.groups).map(k => pull(k)));
    if (my === run) show('home');
    return;
  }
  token = t;
  if (!doc()) {
    view = 'loading'; app.innerHTML = '<p class="muted">Loading…</p>';
    try { await pull(t); } catch (e) { if (my === run) failed(e); return; }
    if (my !== run) return;
  }
  document.title = `${doc().name} · Split`;
  if (!me()) { form = null; return show('who'); }
  if (page === 'add') { startExpense(); return show('expense'); }
  if (page === 'pay' && id === 'new') return form?.to ? show('payment') : go(home());
  if (page === 'edit' || page === 'pay') {
    await pull().catch(() => {}); if (my !== run) return;
    const e = doc()?.entries.find(x => x.id === id);
    if (!e) { toast('That entry was deleted.'); return go(home()); }
    if (e.kind === 'payment') { startPayment(e); return show('payment'); }
    startExpense(e); return show('expense');
  }
  form = null; show(page === 'people' ? 'people' : 'group'); refresh();
}
async function refresh() {
  if (view !== 'group' || document.hidden || busy) return;
  const t = token;
  try { if (await pull(t) && token === t && view === 'group') me() ? paint() : render(); } catch (e) { if (token === t) failed(e); }
}
addEventListener('hashchange', () => { scrollTo(0, 0); render(); });
addEventListener('online', refresh); document.addEventListener('visibilitychange', refresh); setInterval(refresh, 20000);
render();
if ('serviceWorker' in navigator && !LOCAL) navigator.serviceWorker.register('sw.js');
