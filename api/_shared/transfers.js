/* api/_shared/transfers.js — what is logged on a person's Employee Relations tab, their pay, and
   transfers that change the person's record on a chosen day.

   Everything about one person is kept together in the notices container under "~relations:<id>":
     kind 'relation'  one logged event. A transfer also has `moves` (what changes, from and to),
                      `pay` when pay changes, and `status` 'scheduled' or 'completed'
     kind 'pay'       what the person is paid. It is never put on the roster record, because the
                      roster goes to browsers; only people with pay rights are sent it
   Transfers waiting for their day are listed in one appState document, which every request already
   reads, so the first request on that day changes the record before anyone's access is worked out. */

const db = require('./cosmos');
const systems = require('./systems');

const NOTICES = db.collPath('notices'), APP = db.collPath('appState'), ROSTER = db.collPath('roster');
const WAITING = 'scheduled-transfers';
const MOVES = ['department', 'jobTitle', 'employmentType', 'location', 'managerEmail'];
const keyOf = (empId) => '~relations:' + empId;
const today = (now = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(now));
const nameOf = (e) => (e ? e.name || `${e.first || ''} ${e.last || ''}`.trim() : '');
const lower = (v) => String(v || '').trim().toLowerCase();
const saved = (r, what) => { if (r.status !== 200 && r.status !== 201) throw new Error(what + ' failed: ' + r.status); return db.strip(r.body); };

/* everything kept about one person */
const listFor = async (empId) => (await db.listAll(NOTICES, { partitionKey: keyOf(empId) })).map(db.strip).filter(d => d.empId === empId);
const put = async (doc) => saved(await db.cosmos({ verb: 'POST', resId: NOTICES, path: `/${NOTICES}/docs`, body: { ...doc, toEmail: keyOf(doc.empId) }, partitionKey: keyOf(doc.empId), upsert: true }), 'relations save');
async function get(empId, id) {
  const path = `${NOTICES}/docs/${encodeURIComponent(id)}`;
  const r = await db.cosmos({ verb: 'GET', resId: `${NOTICES}/docs/${id}`, path: `/${path}`, partitionKey: keyOf(empId) });
  if (r.status === 404) return null;
  if (r.status !== 200) throw new Error('relations read failed: ' + r.status);
  return r.body && r.body.kind === 'relation' && r.body.empId === empId ? db.strip(r.body) : null;
}
async function drop(empId, id) {
  const r = await db.cosmos({ verb: 'DELETE', resId: `${NOTICES}/docs/${id}`, path: `/${NOTICES}/docs/${encodeURIComponent(id)}`, partitionKey: keyOf(empId) });
  if (r.status !== 204 && r.status !== 200 && r.status !== 404) throw new Error('relations delete failed: ' + r.status);
}

/* the list of transfers waiting for their day. change(list) → the new list; tried again when
   someone else saved it in between */
async function waiting(change) {
  for (let i = 0; i < 4; i++) {
    const raw = (await db.listAll(APP, { partitionKey: WAITING })).find(d => d.id === WAITING);
    const doc = { id: WAITING, type: WAITING, list: change((raw && raw.list) || []) };
    const r = await db.cosmos({ verb: 'POST', resId: APP, path: `/${APP}/docs`, body: doc, partitionKey: WAITING, upsert: true, ifMatch: raw ? raw._etag : undefined });
    if (r.status === 412) continue;
    saved(r, 'transfer schedule'); return;
  }
  throw new Error('transfer schedule is busy');
}
const wait = (ev) => waiting(list => [...list.filter(x => x.id !== ev.id), { id: ev.id, empId: ev.empId, on: ev.date }]);
const unwait = (id) => waiting(list => list.filter(x => x.id !== id));

/* a manager is kept as an address and a name, both read from that person */
function patchOf(ev, employees) {
  const patch = {};
  MOVES.forEach(k => {
    const m = (ev.moves || {})[k]; if (!m) return;
    if (k !== 'managerEmail') { patch[k] = m.to; return; }
    const boss = m.to && employees.find(e => lower(e.workEmail) === m.to);
    if (m.to && !boss) return;
    patch.managerEmail = m.to; patch.manager = m.to ? `${boss.first || ''} ${boss.last || ''}`.trim() : '';
  });
  return patch;
}

/* Makes a transfer happen: the person's record, then their pay, then the event is marked
   completed. `raw` is the roster record as stored. Doing it twice changes nothing more.
   → { employee, event }. Throws when a save fails; the transfer is then still waiting. */
async function complete(ev, raw, employees, now = Date.now()) {
  const patch = patchOf(ev, employees), at = new Date(now).toISOString();
  let employee = raw;
  if (Object.keys(patch).length) {
    const r = await db.cosmos({ verb: 'POST', resId: ROSTER, path: `/${ROSTER}/docs`, body: { ...db.strip(raw), ...patch, updatedBy: ev.byEmail, updatedAt: at }, partitionKey: {}, upsert: true, ifMatch: raw._etag });
    saved(r, 'transfer'); employee = r.body;
  }
  if (ev.pay) await put({ id: 'pay-' + ev.empId, kind: 'pay', empId: ev.empId, ...ev.pay.to, since: ev.date, byEmail: ev.byEmail, at });
  // what each part was on the day, in case the record was edited while this waited
  const moves = {};
  Object.keys(ev.moves || {}).forEach(k => { const m = ev.moves[k], was = k === 'managerEmail' ? lower(raw[k]) : String(raw[k] || ''); moves[k] = was === m.from || was === m.to ? m : { ...m, from: was, ...(k === 'managerEmail' ? { fromName: raw.manager || '' } : {}) }; });
  const event = await put({ ...ev, moves, status: 'completed', completedAt: at });
  return { employee, event };
}

/* Called with every read of the roster: carries out each transfer whose day has come. A failure
   is tried again by the next request and never stops this one. → the roster as it now stands */
async function applyDue(employees, appDocs, now = Date.now()) {
  const list = ((appDocs.find(d => d.id === WAITING) || {}).list || []).filter(x => x.on <= today(now)).sort((a, b) => a.on.localeCompare(b.on));
  if (!list.length) return employees;
  let out = employees;
  for (const x of list) {
    try {
      const ev = await get(x.empId, x.id), raw = out.find(e => e.id === x.empId);
      if (ev && raw && ev.status === 'scheduled' && ev.date > today(now)) continue;   // moved to a later day; the list is about to say so
      if (ev && raw && ev.status === 'scheduled') {
        const { employee } = await complete(ev, raw, out, now);
        out = out.map(e => (e.id === x.empId ? employee : e));
      }
      await unwait(x.id);
    } catch (e) { console.warn('transfer not applied yet', x.id, e.message); }
  }
  return out;
}

/* ---- pay ---- */
/* '$24', '24.50', '65,000' → '24.5' or null */
function amount(v) {
  const m = /^\$?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:(?:\/|per|an|a)?\s*(?:hour|hr|year|yr)\.?)?$/i.exec(String(v || '').trim());
  const n = m ? Number(m[1].replace(/,/g, '')) : 0;
  return n > 0 && n < 1e7 ? String(n) : null;
}
const payWords = (p) => (p && p.amount ? '$' + Number(p.amount).toLocaleString('en-US', { minimumFractionDigits: p.type === 'Salary' && Number.isInteger(Number(p.amount)) ? 0 : 2, maximumFractionDigits: 2 }) + (p.type === 'Salary' ? ' per year' : ' per hour') : '');
/* what a person is paid: the newer of Paychex and the last pay change made here, or the pay in
   the offer they signed */
async function payOf(emp, docs) {
  const kept = docs.find(d => d.kind === 'pay');
  const paychex = await systems.payOf(emp.id).catch(e => { console.warn('paychex pay', e.message); return null; });
  if (paychex && !(kept && kept.since >= paychex.since)) return paychex;
  if (kept) return { amount: kept.amount, type: kept.type, since: kept.since };
  if (!emp.hiredFromApplicantId) return null;
  const rec = (await db.queryAll(db.collPath('applicants'), [['id', '=', emp.hiredFromApplicantId]]))[0], o = (rec && rec.offer) || {};
  const n = o.status === 'signed' ? amount(o.pay) : null;
  return n ? { amount: n, type: o.payType === 'Salary' ? 'Salary' : 'Hourly', since: o.startDate || '' } : null;
}

module.exports = { MOVES, WAITING, listFor, put, get, drop, wait, unwait, applyDue, payOf, payWords, amount, today, nameOf, lower };
