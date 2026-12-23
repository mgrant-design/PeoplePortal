/* api/_shared/systems.js — what the other systems know about each person: Google Workspace,
   Denticon and Paychex. Read once a day (api/systems) and shown on the Systems card.

   Saved in one appState document, apart from the roster record:
     people   { <employee id>: { google: { status, last }, denticon: { id, active, last },
                                 provider: { type, npi, dea, license }, paychex: { id, status } } }
     checked  { google, denticon, paychex: when each was last read }
   Pay from Paychex is kept in its own document beside the rest of the pay (_shared/transfers.js),
   never here, because this one goes to browsers.

   A person is matched by email, then by name where the other system has no email. Two possible
   matches are no match: that person is left off, and the Directory's Editor lists them.
   A system with no connection saved is passed over, and one that fails keeps what it had. */

const db = require('./cosmos');
const workspace = require('./workspace');
const { easternDay } = require('./todo');

const APP = db.collPath('appState'), NOTICES = db.collPath('notices');
const DOC = 'systems', PAY = 'paychex-pay', PAY_KEY = '~paychex-pay';
const PAYCHEX = 'https://api.paychex.com';
const BUDGET = 30000;            // a request may run 45 seconds; pay left over is read by the next one
const FRESH = 3 * 3600000;       // a system read this recently is not read again by the same day's run

const lower = (v) => String(v == null ? '' : v).trim().toLowerCase();
const text = (v) => String(v == null ? '' : v).trim();
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const nameKey = (first, last) => (plain(first) && plain(last) ? plain(first) + ' ' + plain(last) : '');
const yes = (v) => v === true || v === 1 || /^(y|1|true)$/i.test(text(v));
const distinct = (list) => [...new Set(list.map(text).filter(Boolean))];

/* ---- matching ---- */
/* the same mailbox on the company's other addresses */
const OURS = ['puredental.com', 'puredentalimplants.com', 'foureversmile.com'];
const sisters = (m) => { const [name, at] = m.split('@'); return name && OURS.includes(at) ? OURS.filter(d => d !== at).map(d => name + '@' + d) : []; };
/* → (row) => the one employee it belongs to, or null. row: { emails, first, last } */
function finder(employees) {
  const byEmail = new Map(), byName = new Map();
  const add = (map, key, e) => { if (!key) return; const l = map.get(key) || []; if (!l.includes(e)) l.push(e); map.set(key, l); };
  employees.forEach(e => {
    [e.workEmail, e.personalEmail].forEach(m => add(byEmail, lower(m), e));
    [e.first, e.nickname].forEach(f => add(byName, nameKey(f, e.last), e));
  });
  const only = (l) => (l && l.length === 1 ? l[0] : null);
  return (row) => {
    const emails = (row.emails || []).map(lower).filter(Boolean);
    if (!emails.length) return only(byName.get(nameKey(row.first, row.last)));
    const hits = (list) => [...new Set(list.flatMap(m => byEmail.get(m) || []))], exact = hits(emails);
    return only(exact.length ? exact : hits(emails.flatMap(sisters)));
  };
}
/* every row with the person it belongs to, grouped: Map(employee id → rows). An email several
   differently named people share belongs only to the row that carries the person's own name. */
function grouped(rows, employees) {
  const find = finder(employees), out = new Map();
  rows.forEach(row => { const e = find(row); if (e) out.set(e.id, [...(out.get(e.id) || []), row]); });
  employees.forEach(e => {
    const mine = out.get(e.id); if (!mine || mine.length < 2) return;
    const names = distinct(mine.map(r => nameKey(r.first, r.last)));
    if (names.length < 2) return;
    const own = mine.filter(r => [e.first, e.nickname].some(f => nameKey(f, e.last) && nameKey(f, e.last) === nameKey(r.first, r.last)));
    if (own.length) out.set(e.id, own); else out.delete(e.id);
  });
  return out;
}

/* ---- Google Workspace ---- */
async function google(employees) {
  const users = await workspace.listAccounts();
  const by = new Map(); users.forEach(u => u.emails.forEach(m => by.set(lower(m), u)));
  const found = {};
  employees.forEach(e => { const u = by.get(lower(e.workEmail)); if (u) found[e.id] = { status: u.status, last: u.last }; });
  return { found: { google: found } };
}

/* ---- Denticon: the reporting service's staff list ---- */
async function denticon(employees, now) {
  const r = await fetch(process.env.DENTICON_STAFF_URL, { signal: AbortSignal.timeout(BUDGET) });
  const body = r.ok ? await r.json().catch(() => null) : null;
  if (!body || !Array.isArray(body.users) || !Array.isArray(body.providers) || !body.users.length) throw new Error('denticon · the staff list was not answered (' + r.status + ')');
  const users = body.users.map(u => ({ ...u, emails: [u.Email], first: u.First, last: u.Last }));
  const providers = body.providers.map(p => ({ ...p, emails: [p.Email], first: p.First, last: p.Last }));
  const logins = {}, creds = {};
  const mine = grouped(users, employees), provs = grouped(providers, employees);
  employees.forEach(e => {
    const u = (mine.get(e.id) || []).sort((a, b) => Number(yes(b.Active)) - Number(yes(a.Active)) || text(b.LastLogin).localeCompare(text(a.LastLogin)))[0];
    if (u) logins[e.id] = { id: text(u.UserId), active: yes(u.Active), last: text(u.LastLogin).slice(0, 10) };
    if (!e.provider) return;
    // a provider's own login names their provider record; without one, the email or name does
    const ids = (mine.get(e.id) || []).map(x => x.ProviderId).filter(Boolean).map(String), names = (mine.get(e.id) || []).map(x => lower(x.UserId));
    const linked = providers.filter(p => ids.includes(String(p.ProviderId)) || (text(p.UserId) && names.includes(lower(p.UserId))));
    let rows = linked.length ? linked : provs.get(e.id) || [];
    if (rows.some(p => yes(p.Active))) rows = rows.filter(p => yes(p.Active));
    const npis = distinct(rows.map(p => p.Npi)).filter(n => /^\d{10}$/.test(n));
    if (!rows.length || npis.length > 1) return;      // two NPIs are two people
    const type = { 1: 'Dentist', 2: 'Hygienist' }[rows[0].Type];
    creds[e.id] = { ...(type ? { type } : {}), npi: npis[0] || '', dea: distinct(rows.map(p => p.Dea)).join(', '), license: distinct(rows.map(p => p.License)).join(', ') };
  });
  // the service answers with yesterday's copy while it reads today's
  const loaded = new Date(now); loaded.setUTCHours(5, 30, 0, 0);
  return { found: { denticon: logins, provider: creds }, again: now >= loaded.getTime() && Date.parse(body.refreshedAt) < loaded.getTime() };
}

/* ---- Paychex Flex ---- */
async function paychexGet(token, path) {
  const r = await fetch(PAYCHEX + path, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (r.status === 404) return [];
  if (!r.ok) throw new Error('paychex · ' + r.status + ' for ' + path.replace(/[0-9A-Za-z]{12,}/g, '…'));
  return ((await r.json()) || {}).content || [];
}
async function paychex(employees, now, { spent }) {
  const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: process.env.PAYCHEX_CLIENT_ID, client_secret: process.env.PAYCHEX_CLIENT_SECRET });
  const t = await fetch(PAYCHEX + '/auth/oauth/v2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString(), signal: AbortSignal.timeout(20000) });
  const token = t.ok ? ((await t.json()) || {}).access_token : '';
  if (!token) throw new Error('paychex · sign-in refused (' + t.status + ')');
  const workers = [];
  for (const co of await paychexGet(token, '/companies')) {
    for (let offset = 0; ; offset += 100) {
      const page = await paychexGet(token, `/companies/${encodeURIComponent(co.companyId)}/workers?limit=100&offset=${offset}`);
      workers.push(...page);
      if (page.length < 100) break;
    }
  }
  const emailsOf = (w) => [w.email, ...(w.communications || []).map(c => /EMAIL/i.test(c.type || '') && c.uri)].filter(Boolean);
  const mine = grouped(workers.map(w => ({ w, emails: emailsOf(w), first: (w.name || {}).givenName, last: (w.name || {}).familyName })), employees);
  const found = {}, worker = {};
  const state = (w) => text((w.currentStatus || {}).statusType).toUpperCase();
  employees.forEach(e => {
    let rows = (mine.get(e.id) || []).map(r => r.w);
    if (rows.some(w => state(w) === 'ACTIVE')) rows = rows.filter(w => state(w) === 'ACTIVE');
    if (rows.length !== 1) return;
    const s = state(rows[0]).replace(/_/g, ' ').toLowerCase();
    found[e.id] = { id: text(rows[0].employeeId), status: s ? s[0].toUpperCase() + s.slice(1) : '' };
    worker[e.id] = rows[0].workerId;
  });

  // pay, a few people at a time, continued by the next request when time runs out
  const doc = await payDoc(), day = easternDay(now), due = Object.keys(worker).filter(id => (doc.read || {})[id] !== day);
  const people = Object.fromEntries(Object.entries(doc.people || {}).filter(([id]) => worker[id])), read = { ...doc.read };
  let left = due;
  while (left.length && spent() < BUDGET) {
    await Promise.all(left.slice(0, 8).map(async (id) => {
      const pay = payFrom(await paychexGet(token, `/workers/${encodeURIComponent(worker[id])}/compensation/payrates`), day);
      if (pay) people[id] = pay; else delete people[id];
      read[id] = day;
    }));
    left = left.slice(8);
  }
  await save(NOTICES, { id: PAY, kind: 'paychex-pay', toEmail: PAY_KEY, people, read }, PAY_KEY);
  return { found: { paychex: found }, again: left.length > 0 };
}
/* the rate in effect on that day, hourly or yearly. Any other kind of rate is left out */
function payFrom(rates, day) {
  const now = (rates || []).map(r => ({ amount: Number(r.amount), type: /^HOURLY/i.test(r.rateType || '') ? 'Hourly' : /^ANNUAL/i.test(r.rateType || '') ? 'Salary' : '', since: text(r.effectiveDate || r.startDate).slice(0, 10), main: r.default === true }))
    .filter(r => r.amount > 0 && r.type && r.since <= day)
    .sort((a, b) => Number(b.main) - Number(a.main) || b.since.localeCompare(a.since))[0];
  return now ? { amount: String(now.amount), type: now.type, since: now.since } : null;
}

/* ---- saved ---- */
async function read(coll, id, key) {
  const r = await db.cosmos({ verb: 'GET', resId: `${coll}/docs/${id}`, path: `/${coll}/docs/${id}`, partitionKey: key });
  if (r && r.status === 200 && r.body && r.body.id === id) return db.strip(r.body);
  if (r && r.status === 404) return {};
  throw new Error(id + ' read failed: ' + (r && r.status));
}
async function save(coll, doc, key) {
  const r = await db.cosmos({ verb: 'POST', resId: coll, path: `/${coll}/docs`, body: doc, partitionKey: key, upsert: true });
  if (r.status !== 200 && r.status !== 201) throw new Error(doc.id + ' not saved: ' + r.status);
}
const load = () => read(APP, DOC, DOC);
const payDoc = () => read(NOTICES, PAY, PAY_KEY);
/* what Paychex pays this person, for people with pay rights: { amount, type, since } or null */
const payOf = async (empId) => ((await payDoc()).people || {})[empId] || null;

const SOURCES = {
  google: { ready: () => workspace.configured(), run: google },
  denticon: { ready: () => !!process.env.DENTICON_STAFF_URL, run: denticon },
  paychex: { ready: () => !!(process.env.PAYCHEX_CLIENT_ID && process.env.PAYCHEX_CLIENT_SECRET), run: paychex },
};

/* Reads every connected system. → { read: ['google'], again, errors } */
async function run(employees, now = Date.now()) {
  const start = Date.now(), spent = () => Date.now() - start, out = { read: [], again: false, errors: [] };
  const doc = await load(), checked = { ...doc.checked }, done = { ...doc.done }, results = {};
  await Promise.all(Object.keys(SOURCES).map(async (k) => {
    if (!SOURCES[k].ready() || (done[k] && now - Date.parse(done[k]) < FRESH)) return;
    try {
      const r = await SOURCES[k].run(employees, now, { spent });
      Object.assign(results, r.found); out.read.push(k);
      checked[k] = new Date(now).toISOString();
      if (r.again) out.again = true; else done[k] = checked[k];
    } catch (e) { out.errors.push(e.message); }
  }));
  if (!out.read.length) return out;
  const people = {};
  employees.forEach(e => {
    const was = (doc.people || {})[e.id] || {}, next = {};
    ['google', 'denticon', 'provider', 'paychex'].forEach(k => { const v = results[k] ? results[k][e.id] : was[k]; if (v) next[k] = v; });
    if (Object.keys(next).length) people[e.id] = next;
  });
  await save(APP, { id: DOC, type: DOC, people, checked, done }, DOC);
  return out;
}

/* One person's record with their systems on it. What is typed on the record stands; Denticon
   fills in what is missing from a provider's credentials. */
function onto(emp, doc) {
  const s = ((doc && doc.people) || {})[emp.id]; if (!s) return emp;
  const { provider: p, ...systems } = s, out = { ...emp, systems };
  if (emp.provider && p) [['npi', p.npi], ['dea', p.dea], ['license', p.license], ['providerType', p.type]].forEach(([k, v]) => { if (!out[k] && v) out[k] = v; });
  return out;
}

module.exports = { run, load, onto, payOf, finder, grouped, payFrom };
