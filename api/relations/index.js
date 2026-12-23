/* api/relations/index.js — a person's Employee Relations tab.

   GET  /api/relations?empId=…  → { events, pay? }   newest first; pay only with pay rights
   POST { action: 'log', empId, event }              → log an event → { event, employee? }
   POST { action: 'change', empId, id, event }       → change a transfer that is still scheduled
   POST { action: 'remove', empId, id }              → take a scheduled transfer off

   event: { type, date, title, notes, ack, doc?: { name, contentBase64 } } and, for a transfer,
   moves: { department?, jobTitle?, employmentType?, location?, managerEmail? } (the new values) and
   pay: { from?: { amount, type }, to: { amount, type } }. Its date is the day it takes effect: today
   or earlier happens now, a later day waits (see _shared/transfers.js).

   HR, leadership and administrators read and log for anyone; a manager or supervisor for their own
   team. Transfers are for HR, leadership and administrators, and pay is only for people with pay
   rights: everyone else is told that pay changed, never the amounts. */

const { handler, resolveCaller, HttpError } = require('../_shared/caller');
const { reportingTree } = require('../_shared/access-rules');
const { broadcast } = require('../_shared/push');
const { writeNotice } = require('../_shared/notices');
const { accounting } = require('../_shared/todo');
const blobs = require('../_shared/blobs');
const db = require('../_shared/cosmos');
const T = require('../_shared/transfers');

const TYPES = ['commendation', 'note', 'coaching', 'verbal', 'written', 'suspension', 'transfer', 'termination'];
const EMPLOYMENT = ['', 'Full-time', 'Part-time', 'Per diem'];
const FILES = 'employeefiles', MAX = 10 * 1024 * 1024;
const FILE_TYPES = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', txt: 'text/plain', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const text = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
const dayWords = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

async function fileFor(empId, doc) {
  if (!doc || !doc.contentBase64) return null;
  const name = text(doc.name, 160), type = FILE_TYPES[name.split('.').pop().toLowerCase()];
  if (!type) throw new HttpError(400, 'Attach a PDF, Word, text or image file');
  const buf = Buffer.from(String(doc.contentBase64), 'base64');
  if (!buf.length) throw new HttpError(400, 'That file is empty');
  if (buf.length > MAX) throw new HttpError(413, 'That file is larger than 10 MB');
  const box = blobs.containerClient(FILES);
  await box.createIfNotExists();
  const blobPath = `${empId}/${Date.now()}-${name.replace(/[^a-z0-9._-]+/gi, '_').slice(-120)}`;
  await box.getBlockBlobClient(blobPath).upload(buf, buf.length, { blobHTTPHeaders: { blobContentType: type } });
  return { name, blobPath };
}

module.exports = handler(['GET', 'POST'], async ({ context, req, body }) => {
  const c = await resolveCaller(req), { viewAll, viewTeam, payroll } = c.access.caps;
  const input = body || {}, empId = text(req.method === 'GET' ? (req.query || {}).empId : input.empId, 60);
  const emp = c.employees.find(e => e.id === empId);
  const theirs = emp && (viewAll || (viewTeam && emp.id !== c.me.id && reportingTree(c.me, c.employees).some(e => e.id === emp.id)));
  if (!theirs) throw new HttpError(emp || !viewAll ? 403 : 404, 'You can’t open this person’s employee relations');

  /* an event as a browser may have it */
  const show = async ({ toEmail, kind, byEmail, ...ev }) => ({
    ...ev, ...(ev.pay && !payroll ? { pay: { changed: true } } : {}),
    ...(ev.doc ? { doc: { name: ev.doc.name, url: await blobs.readLink(FILES, empId, ev.doc.blobPath) } } : {}),
  });

  if (req.method === 'GET') {
    const docs = await T.listFor(empId);
    const events = docs.filter(d => d.kind === 'relation').sort((a, b) => b.date.localeCompare(a.date) || String(b.at).localeCompare(String(a.at)));
    return { status: 200, body: { events: await Promise.all(events.map(show)), ...(payroll ? { pay: await T.payOf(emp, docs) } : {}) } };
  }

  const old = ['change', 'remove'].includes(input.action) ? await T.get(empId, text(input.id, 80)) : null;
  if (input.action !== 'log') {
    if (!['change', 'remove'].includes(input.action)) throw new HttpError(400, 'Unknown action');
    if (!viewAll) throw new HttpError(403, 'Only HR, leadership or an administrator can change a transfer');
    if (!old) throw new HttpError(404, 'That event is no longer there');
    if (old.status !== 'scheduled') throw new HttpError(409, 'That transfer has already taken effect');
  }

  /* Accounting enters pay in Paychex, so they are told of a pay change and of anything that alters it */
  const tellAccounting = async (title, ev, line) => {
    const by = { email: c.identity.email, name: T.nameOf(c.me) };
    for (const p of accounting(c)) {
      if (T.lower(p.workEmail) === T.lower(by.email)) continue;
      try { await writeNotice(context, { to: p.workEmail, from: by, recipient: p, category: 'action', title: `${title} · ${T.nameOf(emp)}`, body: line || `${[T.payWords(ev.pay.from), T.payWords(ev.pay.to)].filter(Boolean).join(' → ')}, effective ${dayWords(ev.date)}` }); }
      catch (e) { context.log.warn('pay notice failed', e); }
    }
  };

  if (input.action === 'remove') {
    await T.drop(empId, old.id); await T.unwait(old.id);
    if (old.pay) await tellAccounting('Pay Change Removed', old, `The pay change for ${dayWords(old.date)} is no longer happening`);
    return { status: 200, body: { ok: true } };
  }

  const e = input.event || {}, type = old ? 'transfer' : String(e.type || ''), date = text(e.date, 10);
  if (!TYPES.includes(type)) throw new HttpError(400, 'Choose an event type');
  if (!isDay(date)) throw new HttpError(400, type === 'transfer' ? 'Choose the effective date' : 'Choose the date');
  const title = text(e.title, 200) || (type === 'transfer' ? 'Transfer' : '');
  if (!title) throw new HttpError(400, 'Add a title');
  let ev = {
    id: 'er-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), kind: 'relation', empId, type, at: new Date().toISOString(),
    ...(old || {}), date, title, notes: text(e.notes, 4000), ack: e.ack === 'awaiting' ? 'awaiting' : 'n/a',
    author: `${T.nameOf(c.me)} · ${c.access.label}`, byEmail: c.identity.email,
  };

  if (type === 'transfer') {
    if (!viewAll) throw new HttpError(403, 'Only HR, leadership or an administrator can log a transfer');
    const moves = {}, want = e.moves || {};
    for (const k of T.MOVES) {
      if (want[k] === undefined) continue;
      const to = k === 'managerEmail' ? T.lower(want[k]) : text(want[k], 120), from = k === 'managerEmail' ? T.lower(emp[k]) : String(emp[k] || '');
      if (to === from) continue;
      if (k === 'employmentType' && !EMPLOYMENT.includes(to)) throw new HttpError(400, 'Choose Full-time, Part-time or Per diem');
      if (!to && k !== 'managerEmail') continue;
      moves[k] = { from, to };
      if (k === 'managerEmail') {
        const boss = to && c.employees.find(x => T.lower(x.workEmail) === to);
        if (to && (!boss || boss.status !== 'Active')) throw new HttpError(400, 'The manager must be someone active on the roster');
        if (boss && boss.id === emp.id) throw new HttpError(400, 'Someone can’t be their own manager');
        Object.assign(moves[k], { fromName: emp.manager || T.nameOf(c.employees.find(x => from && T.lower(x.workEmail) === from)), toName: boss ? T.nameOf(boss) : '' });
      }
    }
    let pay = old && old.pay;   // whoever can't see pay leaves the pay part as it is
    if (e.pay !== undefined && !payroll) throw new HttpError(403, 'Only people with pay rights can change pay');
    if (payroll) {
      const one = (p) => { const n = T.amount((p || {}).amount); return n && { amount: n, type: p.type === 'Salary' ? 'Salary' : 'Hourly' }; };
      pay = undefined;
      if (e.pay && text((e.pay.to || {}).amount, 40)) {
        const to = one(e.pay.to), kept = await T.payOf(emp, await T.listFor(empId)), typed = text((e.pay.from || {}).amount, 40);
        if (!to || (!kept && typed && !one(e.pay.from))) throw new HttpError(400, 'Enter pay as an amount, like 24.50 or 65,000');
        const from = kept ? { amount: kept.amount, type: kept.type } : one(e.pay.from) || null;
        if (!from || from.amount !== to.amount || from.type !== to.type) pay = { from, to };
      }
    }
    if (!Object.keys(moves).length && !pay) throw new HttpError(400, 'Choose what is changing');
    ev = { ...ev, moves, status: 'scheduled' };
    if (pay) ev.pay = pay; else delete ev.pay;
  }

  const file = await fileFor(empId, e.doc);
  if (file) ev.doc = file;
  let out = { event: await T.put(ev) };
  if (type === 'transfer') {
    // listed first, so if anything below fails the next request finishes it
    await T.wait(ev);
    if (ev.date <= T.today()) {
      const { employees } = await db.loadRosterAndSupport();   // reading the roster carries out what is due
      out = { event: (await T.get(empId, ev.id)) || ev, employee: employees.find(x => x.id === empId) };
      broadcast(context, 'roster-changed', { id: empId, action: 'update' });
    }
    const same = old && old.pay && ev.pay && old.date === ev.date && JSON.stringify(old.pay.to) === JSON.stringify(ev.pay.to);
    if (ev.pay && !same) await tellAccounting(old && old.pay ? 'Pay Change Updated' : 'Pay Change', ev);
    else if (old && old.pay && !ev.pay) await tellAccounting('Pay Change Removed', old, `The pay change for ${dayWords(old.date)} is no longer happening`);
  }
  return { status: 200, body: { ...out, event: await show(out.event) } };
});
