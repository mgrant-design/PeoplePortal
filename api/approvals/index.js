/* api/approvals/index.js — one approval process for every kind of request ("approvals"
   container, partition key /id).
   GET  → { toApprove: records waiting on the caller, mine: records the caller submitted }.
   GET ?kind=timeoff&status=approved&from=&to= → { timeOff: [{ email, start, end }] } for the
        people whose schedule the caller sees: everyone with company-wide view; the offices
        they edit for schedulers; otherwise only themselves.
   POST { action: 'submit', kind, payload } → creates a record (rules in _shared/approval-flow).
   POST { action: 'decide', id, decision, note, option } → decides the current step.
   GET ?kind=offboardingFile&id=&n= → { url }: an offboarding notice's attachment, for whoever sees the notice.
   POST { action: 'offboardItem', id, item, values, done } → one item of an approved notice's checklist
        (_shared/offboarding.js), for HR, administrators and, for theirs, the office manager.
   Every change notifies the next approvers, or the submitter when the flow ends, and
   broadcasts approvals-changed. A finished flow runs EFFECTS[kind] once. */

const { handler, resolveCaller, HttpError } = require('../_shared/caller');
const { cosmos, listAll, queryAll, strip, collPath } = require('../_shared/cosmos');
const { createRecord, decide, currentStep } = require('../_shared/approval-flow');
const { writeNotice } = require('../_shared/notices');
const { broadcast } = require('../_shared/push');
const weeks = require('../_shared/weeks');
const { cleanShift } = weeks;
const { reportingTree, offboardingInTree, seesAllOn, scheduleLevel, canScheduleTeam, skillCatalog, skillsLacking } = require('../_shared/access-rules');
const { describeApproval, KIND_LABEL, dayLabel, time12 } = require('../_shared/approvals-text');
const uniforms = require('../_shared/uniform-rules');
const outbound = require('../_shared/outbound');
const offboarding = require('../_shared/offboarding');
const files = require('../_shared/announcement-files');
const blobs = require('../_shared/blobs');
const OFF_FILES = 'offboardingfiles';
const texts = require('../_shared/texts');
/* "Nov 17 8a–4p" */
const shiftWhen = (s) => `${dayLabel(s.date)} ${time12(s.start)}–${time12(s.end)}`;

const COLL = collPath('approvals');

const nameOfPerson = (e) => e.name || `${e.first || ''} ${e.last || ''}`.trim();
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

/* the published week and the shift a swap or change is about */
async function shiftOf(p) {
  const office = String(p.office || '').slice(0, 60), weekKey = String(p.weekKey || '');
  if (!office || !isDay(weekKey) || !p.shiftId) throw new HttpError(400, 'office, weekKey and shiftId are required');
  const raw = await weeks.getWeekRaw(office, weekKey);
  if (!raw || !raw.published) throw new HttpError(404, 'no published week found');
  const shift = (raw.shifts || []).find(s => s.id === String(p.shiftId));
  if (!shift) throw new HttpError(404, 'shift not found');
  return { office, weekKey, shift };
}
/* the parts of a shift a change can be about; the publish stamp is not one of them */
const SHIFT_KEYS = ['id', 'empId', 'date', 'start', 'end', 'breakMins', 'note', 'open', 'offered', 'offeredBy'];
const sameShift = (a, b) => !!a && !!b && SHIFT_KEYS.every(k => (a[k] || '') === (b[k] || ''));
/* the week was changed by someone else since the request was made; the approval cannot be applied */
class StaleWeek extends Error {}
const snapshot = (office, s) => ({ date: s.date, start: s.start, end: s.end, office });
const waiting = (all, kind, shiftId) => all.some(r => r.kind === kind && r.status === 'pending' && r.payload && r.payload.shiftId === shiftId);

/* kind → async (c, payload, all approvals) checked before a request is saved; returns the
   payload to store. Kinds with no entry take the payload as the rules in approval-flow shape it. */
const SUBMIT_CHECKS = {
  async swapOffer(c, p, all) {
    const { office, weekKey, shift } = await shiftOf(p);
    if (shift.empId !== c.me.id) throw new HttpError(403, 'You can only offer your own shifts');
    if (shift.offered) throw new HttpError(409, 'That shift is already offered');
    if (waiting(all, 'swapOffer', shift.id)) throw new HttpError(409, 'Your offer is already waiting for approval');
    return { office, weekKey, shiftId: shift.id, shift: snapshot(office, shift), fromName: nameOfPerson(c.me) };
  },
  async swapAccept(c, p, all) {
    const { office, weekKey, shift } = await shiftOf(p);
    if (!shift.offered && !shift.open) throw new HttpError(409, 'That shift is not offered or open yet');
    if (shift.empId === c.me.id) throw new HttpError(400, 'That is already your shift');
    if (waiting(all, 'swapAccept', shift.id)) throw new HttpError(409, 'Someone already claimed this shift — awaiting manager approval');
    const from = c.employees.find(e => e.id === shift.empId);
    // a shift a person offered goes only to people who hold every skill that person holds
    if (shift.offered && from) {
      const lacking = skillsLacking(c.me, from, skillCatalog(c.support));
      if (lacking.length) throw new HttpError(403, 'That shift needs a skill you do not have on file yet: ' + lacking.map(s => s.name).join(', ') + '. Ask your manager.');
    }
    return { office, weekKey, shiftId: shift.id, shift: snapshot(office, shift), fromEmpId: shift.empId || '', fromName: from ? nameOfPerson(from) : '', offered: !!shift.offered };
  },
  /* time off can carry the sender's own shifts in it, to offer to coworkers once it is approved */
  async timeoff(c, p) {
    /* one request per day: a day already asked off, waiting or approved, cannot be asked again */
    const email = (c.me.workEmail || '').toLowerCase();
    if (isDay(p.start) && isDay(p.end)) {
      const mine = (await queryAll(COLL, [['kind', '=', 'timeoff'], ['submittedBy', '=', email]])).map(strip);
      const taken = mine.filter(r => (r.status === 'pending' || r.status === 'approved') && r.payload && r.payload.start <= p.end && r.payload.end >= p.start)
        .map(r => (r.payload.start > p.start ? r.payload.start : p.start)).sort()[0];
      if (taken) throw new HttpError(409, `You already asked for time off on ${dayLabel(taken)}. Cancel that request in Sent to change it.`);
    }
    const list = Array.isArray(p.coverShifts) ? p.coverShifts.slice(0, 60) : [];
    const coverShifts = [];
    for (const x of list) {
      const { office, weekKey, shift } = await shiftOf(x || {});
      if (shift.empId !== c.me.id) throw new HttpError(403, 'You can only offer your own shifts');
      if (shift.offered) throw new HttpError(409, 'That shift is already offered');
      if (p.start && p.end && (shift.date < p.start || shift.date > p.end)) throw new HttpError(400, 'That shift is not in the days you asked off');
      if (!coverShifts.some(y => y.shiftId === shift.id)) coverShifts.push({ office, weekKey, shiftId: shift.id });
    }
    const { coverShifts: _drop, ...rest } = p;
    return coverShifts.length ? { ...rest, coverShifts } : rest;
  },
  /* the server works out the order from the catalog and this year's earlier orders */
  async uniform(c, p) {
    const email = (c.me.workEmail || '').toLowerCase();
    const prior = (await queryAll(COLL, [['kind', '=', 'uniform'], ['submittedBy', '=', email]])).map(r => ({ status: r.status, createdAt: r.createdAt, items: (r.payload || {}).items || [] }));
    try { return uniforms.buildOrder(c.me, p, prior, Date.now(), (c.support || {}).uniforms, c.access.caps.uniforms); }
    catch (e) { if (e.status) throw new HttpError(e.status, e.message); throw e; }
  },
  async schedEdit(c, p) {
    const office = String(p.office || '').slice(0, 60), weekKey = String(p.weekKey || '');
    if (!office || !isDay(weekKey)) throw new HttpError(400, 'office and weekKey are required');
    if (scheduleLevel({ me: c.me, perms: c.access.perms, flags: c.access.flags, caps: c.access.caps, office }) !== 'edit') throw new HttpError(403, 'No edit access to ' + office);
    if (c.access.flags.isAdmin || c.access.flags.isManager) throw new HttpError(400, 'You can change this week directly');
    const raw = await weeks.getWeekRaw(office, weekKey);
    if (!raw || !raw.published) throw new HttpError(400, 'This week is not published. Save it in the Builder.');
    const ch = p.change || {};
    const op = ['add', 'update', 'remove'].includes(ch.op) ? ch.op : null;
    const incoming = op === 'remove' ? null : cleanShift(ch.shift);
    const id = op === 'remove' ? String(ch.shiftId || '') : (incoming && incoming.id);
    const stored = (raw.shifts || []).find(s => s.id === id) || null;
    if (!op || !id || (op !== 'remove' && !incoming)) throw new HttpError(400, 'change {op, shift} is required');
    // the people on both sides of the change — the shift as it is now and as it would become — must be on the supervisor's teams
    const refuse = (empId) => {
      const emp = c.employees.find(e => e.id === empId);
      if (emp && !canScheduleTeam({ perms: c.access.perms, flags: c.access.flags }, emp.department)) throw new HttpError(403, `You can’t schedule ${nameOfPerson(emp)}: ${emp.department || 'their team'} is not one of your teams`);
    };
    if (stored) refuse(stored.empId);
    if (incoming) refuse(incoming.empId);
    if (op === 'add' && stored) throw new HttpError(409, 'A shift with that id already exists');
    if (op !== 'add' && !stored) throw new HttpError(404, 'shift not found');
    // the change was made against the shift as the sender's screen had it; if it has changed since, it is not theirs to overwrite
    if (stored && ch.was && !sameShift(stored, cleanShift(ch.was))) throw new HttpError(409, 'That shift changed since you opened the week. Reload and make the change again.');
    const shown = incoming || stored;
    const weekEnd = new Date(Date.parse(weekKey + 'T00:00:00Z') + 6 * 864e5).toISOString().slice(0, 10);
    if (shown.date < weekKey || shown.date > weekEnd) throw new HttpError(400, 'That shift’s date is not in this week');
    return { office, weekKey, shiftId: id, change: op === 'remove' ? { op, shiftId: id } : { op, shift: incoming }, before: stored ? { ...stored } : null, shift: snapshot(office, shown) };
  },
};

/* a swap or change needs the week as it is now; with a newer version in the way it fails and is flagged */
async function editWeek(record, by, context, edit, at) {
  const p = at || record.payload;
  const raw = await weeks.getWeekRaw(p.office, p.weekKey);
  if (!raw) throw new StaleWeek('the week is gone');
  const doc = { ...raw }; delete doc._etag;
  doc.shifts = (doc.shifts || []).map(s => ({ ...s }));
  edit(doc);
  const saved = await weeks.putWeek(doc, raw._etag, by);
  if (!saved) throw new StaleWeek('the week changed during the approval');
  broadcast(context, 'schedule-changed', { office: p.office, weekKey: p.weekKey });
}

/* One shift has a new day or time for the person already on it: they get a portal notice and
   the shift-changed text. Never throws — telling them must not undo the change. */
async function tellShiftMoved({ context, caller: c, req }, emp, office, before, shift) {
  const to = (emp.workEmail || '').toLowerCase();
  if (to === c.identity.email) return;   // they made the decision themselves
  try {
    if (to) await writeNotice(context, { to, from: { email: c.identity.email, name: nameOfPerson(c.me) }, recipient: emp, category: 'message',
      title: 'Your shift changed', body: `Your ${shiftWhen(before)} shift at ${office} is now ${shiftWhen(shift)}.`, deepLink: { view: 'myschedule' }, why: 'Shift changed' });
  } catch (e) { context.log.warn('shift change notice failed', e); }
  try {
    const link = texts.pageLink(req, 'schedule');
    if (link) await outbound.sendText({ to: texts.mobileOf(emp), name: nameOfPerson(emp), email: to, body: texts.shiftChanged({ ...shift, office, link }), why: 'Shift changed' });
  } catch (e) { context.log.warn('shift change text failed', e); }
}

/* Time off that asked for coverage: once it is approved, each of those shifts is offered to
   coworkers, as if its offer had been sent and approved on its own, so the shift shows in Sent
   and can be taken back like any other offer. A shift that changed since is skipped; the time
   off itself still stands. Returns how many shifts were offered. */
async function offerHeldShifts(record, c, context) {
  const owner = c.employees.find(e => (e.workEmail || '').toLowerCase() === record.submittedBy);
  const held = (record.payload || {}).coverShifts || [];
  if (!owner || !held.length) return 0;
  const now = new Date().toISOString();
  let n = 0;
  for (const at of held) {
    let shift = null;
    try {
      await editWeek(record, c.identity.email, context, (doc) => {
        const s = doc.shifts.find(x => x.id === at.shiftId);
        if (!s || s.empId !== owner.id || s.offered) throw new StaleWeek('the shift changed before the approval');
        s.offered = true; s.offeredBy = owner.id; shift = { ...s };
      }, at);
    } catch (e) { context.log.warn('held coverage not offered', at, e.message); continue; }
    const offer = createRecord({ kind: 'swapOffer', payload: { office: at.office, weekKey: at.weekKey, shiftId: shift.id, shift: snapshot(at.office, shift), fromName: nameOfPerson(owner), forTimeOff: record.id },
      submitter: owner, employees: c.employees, approvers: (c.support || {}).approvers, now: Date.now() });
    const steps = offer.steps.map(st => ({ ...st, status: 'approved', decidedBy: c.identity.email, decidedAt: now, note: 'Approved with the time off' }));
    try { await save({ ...offer, steps, status: 'approved', effect: 'done', waitingOn: [] }); n++; }
    catch (e) { context.log.warn('held coverage record not saved', e); n++; }
  }
  return n;
}

/* kind → async (record, ctx) run once when a flow is approved; may return
   { patch: fields to store on the record, body: the submitter's notice text } */
const EFFECTS = {
  async swapOffer(record, { context, caller: c }) {
    const p = record.payload;
    const owner = c.employees.find(e => (e.workEmail || '').toLowerCase() === record.submittedBy);
    await editWeek(record, c.identity.email, context, (doc) => {
      const s = doc.shifts.find(x => x.id === p.shiftId);
      if (!s || !owner || s.empId !== owner.id) throw new StaleWeek('the shift changed before the approval');
      s.offered = true; s.offeredBy = owner.id;
    });
    return { body: `Your offer of the ${shiftWhen(p.shift)} shift at ${p.office} is approved. Teammates can now claim it.` };
  },
  async swapAccept(record, { context, caller: c }) {
    const p = record.payload;
    const claimer = c.employees.find(e => (e.workEmail || '').toLowerCase() === record.submittedBy);
    await editWeek(record, c.identity.email, context, (doc) => {
      const s = doc.shifts.find(x => x.id === p.shiftId);
      if (!s || !claimer || (!s.offered && !s.open) || (s.empId || '') !== p.fromEmpId) throw new StaleWeek('the shift changed before the approval');
      s.empId = claimer.id; delete s.offered; delete s.offeredBy; delete s.open;
      // both people are told here, so the next publish does not tell them again
      if (doc.pubShifts && doc.pubShifts[s.id]) doc.pubShifts[s.id] = weeks.toldShifts([s])[s.id];
    });
    const from = c.employees.find(e => e.id === p.fromEmpId);
    if (from && from.workEmail) {
      try {
        await writeNotice(context, { to: from.workEmail, from: { email: c.identity.email, name: nameOfPerson(c.me) }, recipient: from, category: 'message',
          ...(p.offered
            ? { title: 'Your offered shift was taken', body: `${record.submittedName} now covers your ${shiftWhen(p.shift)} shift at ${p.office}.` }
            : { title: 'Your shift was reassigned', body: `Your ${shiftWhen(p.shift)} shift at ${p.office} was up for grabs, and ${record.submittedName} now covers it.` }),
          deepLink: { view: 'myschedule' }, why: 'Shift swap approved' });
      } catch (e) { context.log.warn('swap notice failed', e); }
    }
    return { body: `The ${shiftWhen(p.shift)} shift at ${p.office} is now yours.` };
  },
  async schedEdit(record, ctx) {
    const { context, caller: c } = ctx;
    const p = record.payload;
    /* a new day or time for the person already on the shift is told to them now */
    const to = p.change.op === 'update' ? p.change.shift : null, was = p.before;
    const mover = to && was && to.empId && to.empId === was.empId && (to.date !== was.date || to.start !== was.start || to.end !== was.end)
      ? c.employees.find(e => e.id === to.empId) : null;
    await editWeek(record, c.identity.email, context, (doc) => {
      const at = doc.shifts.findIndex(s => s.id === p.shiftId);
      const op = p.change.op;
      if (op === 'add') {
        if (at >= 0) throw new StaleWeek('the shift changed before the approval');
        doc.shifts.push(p.change.shift);
        return;
      }
      // a change to a shift applies only to the shift as it was when the change was sent
      if (at < 0 || !sameShift(doc.shifts[at], p.before)) throw new StaleWeek('the shift changed before the approval');
      if (op === 'remove') { doc.shifts.splice(at, 1); return; }
      const next = { ...p.change.shift };
      // a new time or note does not take back an offer, unless the shift is handed to someone else
      if (doc.shifts[at].offered && next.empId === doc.shifts[at].empId) { next.offered = true; next.offeredBy = doc.shifts[at].offeredBy; }
      doc.shifts[at] = next;
      // they are told below, so the next publish does not tell them again
      if (mover && doc.pubShifts) doc.pubShifts[p.shiftId] = weeks.toldShifts([next])[p.shiftId];
    });
    if (mover) await tellShiftMoved(ctx, mover, p.office, was, to);
    return { body: `Your change to the ${p.office} week of ${dayLabel(p.weekKey)} was approved and applied.` };
  },
  async offboarding(record, { context }) {
    const p = record.payload;
    /* it counts from when they are marked as having left */
    if (p.doNotHire) {
      const coll = collPath('roster'), docs = await listAll(coll), now = docs.find(e => e.id === p.empId);
      if (now) {
        const r = await cosmos({ verb: 'POST', resId: coll, path: `/${coll}/docs`, body: { ...strip(now), doNotHire: 'Yes' }, partitionKey: {}, upsert: true, ifMatch: now._etag });
        if (r.status !== 200 && r.status !== 201) throw new Error('Do Not Hire not saved: ' + r.status);
        broadcast(context, 'roster-changed', { id: p.empId, action: 'update' });
      }
    }
    return { body: `The offboarding notice for ${p.first} ${p.last} (last day ${dayLabel(p.effective)}) is approved.` };
  },
  async timeoff(record, { context, caller: c }) {
    const paid = (record.steps.find(s => s.options) || {}).option === 'paid';
    const p = record.payload;
    const span = p.start === p.end ? `on ${dayLabel(p.start)}` : `from ${dayLabel(p.start)} to ${dayLabel(p.end)}`;
    const reason = p.type === 'Unpaid' ? '' : ", because there isn't enough paid time off";   // no reason when they asked for unpaid
    const offered = await offerHeldShifts(record, c, context);
    const more = offered ? ` Your ${offered === 1 ? 'shift is' : offered + ' shifts are'} now open for coworkers to claim.` : '';
    return { patch: { paid }, body: (paid ? `Your time off ${span} is approved.` : `Your time off ${span} is approved as unpaid${reason}.`) + more };
  },
};

/* one request at a time per shift: an offer or a claim gets an id made from its shift and how
   many came before it, written create-only, so two sent in the same moment cannot both be saved */
const ONE_PER_SHIFT = { swapOffer: 'Your offer is already waiting for approval', swapAccept: 'Someone already claimed this shift — awaiting manager approval' };
const perShiftId = (kind, p, all) => {
  const n = all.filter(r => r.kind === kind && r.payload && r.payload.office === p.office && r.payload.weekKey === p.weekKey && r.payload.shiftId === p.shiftId).length;
  return `${kind}-${p.office}-${p.weekKey}-${p.shiftId}-${n}`.replace(/[\/\\?#]/g, '_');
};

/* Where an approved coverage request stands now, read from the week and the claims on it:
   'open' (coworkers can claim it), 'claimed' (a claim waits for approval), 'covered' (someone
   else has the shift) or none (taken back, or the shift is gone). Only shifts not yet past. */
async function withStage(records, c) {
  const today = new Date().toISOString().slice(0, 10);
  const offers = records.filter(r => r.kind === 'swapOffer' && r.status === 'approved' && r.effect !== 'failed' && r.payload && (r.payload.shift || {}).date >= today);
  if (!offers.length) return records;
  const owner = c.me.id;
  const weeksRead = new Map();
  const week = (office, weekKey) => {
    const k = office + '|' + weekKey;
    if (!weeksRead.has(k)) weeksRead.set(k, weeks.getWeekRaw(office, weekKey).catch(() => null));
    return weeksRead.get(k);
  };
  const ids = [...new Set(offers.map(r => r.payload.shiftId))];
  const claims = (await queryAll(COLL, [['kind', '=', 'swapAccept'], ['status', '=', 'pending'], ['payload.shiftId', 'in', ids]])).map(strip);
  const staged = new Map();
  for (const r of offers) {
    const p = r.payload;
    const raw = await week(p.office, p.weekKey);
    const s = raw && (raw.shifts || []).find(x => x.id === p.shiftId);
    let stage = null, claimedName;
    if (s && s.empId === owner && s.offered) {
      const claim = claims.find(x => x.kind === 'swapAccept' && x.status === 'pending' && x.payload && x.payload.shiftId === p.shiftId && x.payload.office === p.office && x.payload.weekKey === p.weekKey);
      if (claim) { stage = 'claimed'; claimedName = claim.submittedName; } else stage = 'open';
    } else if (s && s.empId && s.empId !== owner) {
      const now = c.employees.find(e => e.id === s.empId);
      stage = 'covered'; claimedName = now ? nameOfPerson(now) : '';
    }
    staged.set(r.id, { ...r, stage, ...(claimedName ? { claimedName } : {}) });
  }
  // only the newest record for a shift carries its stage; an earlier, taken-back offer has none
  const seen = new Set();
  for (const r of [...offers].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))) {
    const k = r.payload.office + '|' + r.payload.weekKey + '|' + r.payload.shiftId;
    if (seen.has(k)) staged.set(r.id, { ...staged.get(r.id), stage: null }); else seen.add(k);
  }
  return records.map(r => staged.get(r.id) || r);
}

async function save(doc, etag) {
  const r = await cosmos({ verb: 'POST', resId: COLL, path: `/${COLL}/docs`, body: doc, partitionKey: doc.id, upsert: true, ifMatch: etag });
  if (r.status === 412) throw new HttpError(409, 'This was already decided.');
  if (r.status !== 200 && r.status !== 201) throw new Error('approval write failed: ' + r.status);
  return strip(r.body);
}

const fn = handler(['GET', 'POST'], async ({ context, req, body }) => {
  const c = await resolveCaller(req);
  const email = c.identity.email;
  const nameOf = (e) => e.name || `${e.first || ''} ${e.last || ''}`.trim();
  const from = { email, name: nameOf(c.me) };
  const person = (addr) => c.employees.find(e => (e.workEmail || '').toLowerCase() === addr);
  /* 'action' asks someone to decide; 'message' reports a result */
  const tell = async (to, title, text, record, category = 'action') => {
    if (to === email) return;
    try { await writeNotice(context, { to, from, recipient: person(to), title, body: text, category, deepLink: { view: 'approvals', approvalId: record.id }, why: 'Approval request' }); }
    catch (e) { context.log.warn('approval notice failed', e); }
  };
  const label = (r) => KIND_LABEL[r.kind] || 'Request';
  /* who may open an offboarding notice, and what they are when it comes to its checklist */
  const doer = { email, name: nameOf(c.me), hr: !!(c.access.flags.isAdmin || c.access.flags.isHR), pay: !!c.access.caps.payroll };
  const seesNotice = (r) => seesAllOn(c.access, 'offboarding') || offboardingInTree([r.payload], c.me, c.employees).length > 0 || r.submittedBy === email || (offboarding.listed(r) && offboarding.officeManagers(r.payload, c.employees).includes(email));
  const summary = (r) => { const d = describeApproval(r); return [d.who, d.what, d.when].filter(Boolean).join(' · '); };

  if (req.method === 'GET') {
    const q = req.query || {};
    if (q.kind === 'offboardingFile') {
      const id = String(q.id || ''), got = await cosmos({ verb: 'GET', resId: `${COLL}/docs/${id}`, path: `/${COLL}/docs/${id}`, partitionKey: id }), r = got.status === 200 && got.body.kind === 'offboarding' ? got.body : null;
      if (!r || !c.access.caps.offboardView || !seesNotice(r)) throw new HttpError(404, 'That attachment is no longer there');
      const f = (r.payload.attachments || [])[Number(q.n) || 0], url = f && await blobs.readLink(OFF_FILES, id, f.path);
      if (!url) throw new HttpError(404, 'That attachment is no longer there');
      return { status: 200, body: { url } };
    }
    if (q.kind === 'offboarding') {
      const all = (await queryAll(COLL, [['kind', '=', 'offboarding']])).map(strip);
      // offboarding notices for the Offboarding page, scoped like its imported records
      if (!c.access.caps.offboardView) throw new HttpError(403, 'Not allowed to view offboarding');
      const notices = all.filter(r => r.kind === 'offboarding' && r.payload);
      const shown = notices.filter(seesNotice);
      return { status: 200, body: { offboarding: shown.map(r => ({ ...r.payload, attachments: (r.payload.attachments || []).map(f => ({ name: f.name })), checklist: offboarding.shown(r, doer, c.employees), id: r.id, approval: r.status, createdAt: r.createdAt, submittedName: r.submittedName })) } };
    }
    if (q.kind === 'uniform') {
      // every uniform order, for the uniform approvers and admins
      if (!uniforms.approversOf((c.support || {}).approvers).includes(email) && !c.access.flags.isAdmin) throw new HttpError(403, 'Only a uniform approver sees every order');
      const rows = (await queryAll(COLL, [['kind', '=', 'uniform']])).map(strip);
      return { status: 200, body: { orders: rows.map(r => ({ id: r.id, status: r.status, sent: !!r.sent, sentAt: r.sentAt || null, createdAt: r.createdAt, submittedBy: r.submittedBy, submittedName: r.submittedName, payload: r.payload })) } };
    }
    if (q.kind === 'timeoff' && q.status === 'approved') {
      const from = String(q.from || ''), to = String(q.to || '9999-12-31');
      const all = (await queryAll(COLL, [['kind', '=', 'timeoff'], ['status', '=', 'approved'], ['payload.start', '<=', to], ['payload.end', '>=', from]])).map(strip);
      let sees = () => true;
      if (!c.access.caps.viewAll) {
        const editsOffice = (office) => scheduleLevel({ me: c.me, perms: c.access.perms, flags: c.access.flags, caps: c.access.caps, office }) === 'edit';
        const visible = new Set(c.employees.filter(e => editsOffice(e.location)).map(e => (e.workEmail || '').toLowerCase()));
        visible.add(email);
        sees = (who) => visible.has(who);
      }
      const timeOff = all.filter(r => r.kind === 'timeoff' && r.status === 'approved' && sees(r.submittedBy)
        && r.payload && r.payload.start <= to && r.payload.end >= from)
        .map(r => ({ email: r.submittedBy, start: r.payload.start, end: r.payload.end }));
      return { status: 200, body: { timeOff } };
    }
    const all = (await queryAll(COLL, [{ or: [['waitingOn', 'contains', email], ['submittedBy', '=', email]] }])).map(strip);
    const toApprove = all.filter(r => r.status === 'pending' && (r.steps[currentStep(r)] || { who: [] }).who.includes(email));
    const mine = await withStage(all.filter(r => r.submittedBy === email), c);
    const newest = (a, b) => (b.createdAt || '').localeCompare(a.createdAt || '');
    return { status: 200, body: { toApprove: toApprove.sort(newest), mine: mine.sort(newest) } };
  }

  const input = body || {};
  if (input.action === 'submit') {
    if (input.kind === 'offboarding') {
      // admins and HR for anyone; managers for their own team, never themselves
      if (!c.access.caps.offboard) throw new HttpError(403, 'Only managers, HR and admins can start an offboarding notice');
      const p = input.payload || {};
      if (p.empId === c.me.id) throw new HttpError(403, 'You can’t start an offboarding notice for yourself');
      if (!c.access.caps.viewAll && !reportingTree(c.me, c.employees).some(e => e.id === p.empId)) {
        throw new HttpError(403, 'You can start a notice only for someone on your team');
      }
      const open = (await queryAll(COLL, [['kind', '=', 'offboarding'], ['payload.empId', '=', String(p.empId || '')]])).map(strip).find(r => r.status !== 'denied' && r.status !== 'cancelled');
      if (open) throw new HttpError(409, 'A notice for this person is already open');
    }
    const check = Object.prototype.hasOwnProperty.call(SUBMIT_CHECKS, input.kind) ? SUBMIT_CHECKS[input.kind] : null;
    // the offers and claims already made on this shift (the only requests the checks look at)
    const all = check ? (await queryAll(COLL, [['kind', 'in', ['swapOffer', 'swapAccept']], ['payload.shiftId', '=', String((input.payload || {}).shiftId || '')]])).map(strip) : [];
    const payload = check ? await check(c, input.payload || {}, all) : input.payload;
    let fresh = createRecord({ kind: input.kind, payload, submitter: c.me, employees: c.employees, approvers: (c.support || {}).approvers, now: Date.now() });
    if (input.kind === 'offboarding' && Array.isArray((input.payload || {}).files) && input.payload.files.length) {
      const sent = input.payload.files.slice(0, 2), attachments = [];
      for (const f of sent) { const { name, path } = await files.store(fresh.id, (f || {}).name, (f || {}).contentBase64, OFF_FILES); attachments.push({ name, path }); }
      fresh = { ...fresh, payload: { ...fresh.payload, attachments } };
    }
    let record;
    if (input.kind === 'timeoff') {
      // the same days asked twice in the same moment get the same id; the second is refused
      const n = (await queryAll(COLL, [['kind', '=', 'timeoff'], ['submittedBy', '=', fresh.submittedBy], ['payload.start', '=', payload.start], ['payload.end', '=', payload.end]])).length;
      fresh = { ...fresh, id: `timeoff-${fresh.submittedBy}-${payload.start}-${payload.end}-${n}`.replace(/[\/\\?#]/g, '_') };
      const r = await cosmos({ verb: 'POST', resId: COLL, path: `/${COLL}/docs`, body: fresh, partitionKey: fresh.id, upsert: false });
      if (r.status === 409) throw new HttpError(409, `You already asked for time off on ${dayLabel(payload.start)}.`);
      if (r.status !== 200 && r.status !== 201) throw new Error('approval write failed: ' + r.status);
      record = strip(r.body);
    } else if (ONE_PER_SHIFT[input.kind]) {
      fresh = { ...fresh, id: perShiftId(input.kind, payload, all) };
      const r = await cosmos({ verb: 'POST', resId: COLL, path: `/${COLL}/docs`, body: fresh, partitionKey: fresh.id, upsert: false });
      if (r.status === 409) throw new HttpError(409, ONE_PER_SHIFT[input.kind]);
      if (r.status !== 200 && r.status !== 201) throw new Error('approval write failed: ' + r.status);
      record = strip(r.body);
    } else record = await save(fresh);
    for (const to of record.steps[0].who) await tell(to, `${label(record)} needs your approval`, summary(record), record);
    broadcast(context, 'approvals-changed', { id: record.id });
    return { status: 200, body: { record } };
  }

  if (input.action === 'decide') {
    if (!input.id) throw new HttpError(400, 'id is required');
    const got = await cosmos({ verb: 'GET', resId: `${COLL}/docs/${input.id}`, path: `/${COLL}/docs/${input.id}`, partitionKey: input.id });
    if (got.status !== 200) throw new HttpError(404, 'Request not found');
    const out = decide(strip(got.body), { by: email, decision: input.decision, note: input.note, option: input.option }, Date.now());
    const hasEffect = out.outcome === 'approved' && Object.prototype.hasOwnProperty.call(EFFECTS, out.record.kind);
    // 'pending' is saved with the decision, so a crash before the effect finishes is findable
    let record = await save(hasEffect ? { ...out.record, effect: 'pending' } : out.record, got.body._etag);
    if (out.finished) {
      let finalText = `${summary(record)} — ${out.outcome}.`;
      if (hasEffect) {
        let effect = 'done', patch = {};
        try { const res = (await EFFECTS[record.kind](record, { context, caller: c, req })) || {}; patch = res.patch || {}; if (res.body) finalText = res.body; }
        catch (e) {
          effect = 'failed'; context.log.error('approval effect failed', e);
          finalText = e instanceof StaleWeek
            ? `${summary(record)} — approved, but nothing was changed because the schedule changed after it was sent. It needs to be sent again.`
            : `${summary(record)} — approved, but it could not be applied because of a system error. It needs to be sent again.`;
        }
        try { record = await save({ ...record, ...patch, effect }); }
        catch (e) { record = { ...record, ...patch, effect }; context.log.error('approval effect status not saved', e); }
      }
      await tell(record.submittedBy, `${label(record)} ${record.effect === 'failed' ? 'approved, not applied' : out.outcome}`, finalText + (input.note ? ' Note: ' + String(input.note).slice(0, 300) : ''), record, 'message');
      /* the text for a decided request: time off, a shift offer or a shift swap. Not sent
         when the approval could not be applied, because "approved" would not be true. */
      const type = texts.REQUEST_TYPE[record.kind], who = person(record.submittedBy), link = texts.pageLink(req, 'requests');
      if (type && who && link && record.effect !== 'failed' && record.submittedBy !== email) {
        try { await outbound.sendText({ to: texts.mobileOf(who), name: nameOf(who), email: record.submittedBy, body: texts.requestDecided({ type, when: texts.requestWhen(record), outcome: out.outcome, link }), why: `${label(record)} ${out.outcome}` }); }
        catch (e) { context.log.warn('decision text failed', e); }
      }
    } else {
      for (const to of record.steps[currentStep(record)].who) await tell(to, `${label(record)} needs your approval`, summary(record), record);
    }
    broadcast(context, 'approvals-changed', { id: record.id });
    return { status: 200, body: { record } };
  }

  if (input.action === 'offboardItem') {
    const id = String(input.id || ''), item = offboarding.ITEMS.find(i => i.key === input.item);
    for (let i = 0; ; i++) {
      const got = await cosmos({ verb: 'GET', resId: `${COLL}/docs/${id}`, path: `/${COLL}/docs/${id}`, partitionKey: id });
      const r = got.status === 200 ? strip(got.body) : null;
      if (!r || !item || !offboarding.listed(r) || !offboarding.itemsFor(r.payload).includes(item)) throw new HttpError(404, 'That isn’t on the list');
      if (!offboarding.mayDo(item, r, doer, c.employees)) throw new HttpError(403, item.team === 'hr' ? 'This one is for HR' : 'This one is for the office manager');
      const out = offboarding.answer(item, (r.checklist || {})[item.key], input.values, { done: input.done === true, who: doer, now: Date.now() });
      if (out.missing) throw new HttpError(400, 'Still needed: ' + out.missing);
      const up = await cosmos({ verb: 'POST', resId: COLL, path: `/${COLL}/docs`, body: { ...r, checklist: { ...(r.checklist || {}), [item.key]: out.item } }, partitionKey: id, upsert: true, ifMatch: got.body._etag });
      if (up.status === 412 && i < 3) continue;   // two people at once: read again, so both are kept
      if (up.status !== 200 && up.status !== 201) throw new Error('checklist not saved: ' + up.status);
      broadcast(context, 'approvals-changed', { id });
      return { status: 200, body: { checklist: offboarding.shown(strip(up.body), doer, c.employees) } };
    }
  }

  if (input.action === 'cancel') {
    // the person who sent a request can take it back while nobody has decided it
    const id = String(input.id || '');
    const got = await cosmos({ verb: 'GET', resId: `${COLL}/docs/${id}`, path: `/${COLL}/docs/${id}`, partitionKey: id });
    if (!id || got.status !== 200) throw new HttpError(404, 'Request not found');
    const record = strip(got.body);
    if (String(record.submittedBy || '').toLowerCase() !== email) throw new HttpError(403, 'Only the person who sent a request can cancel it');
    if (record.status !== 'pending') throw new HttpError(409, 'This was already decided.');
    const saved = await save({ ...record, status: 'cancelled', cancelledAt: new Date().toISOString(), waitingOn: [] }, got.body._etag);
    broadcast(context, 'approvals-changed', { id: saved.id });
    return { status: 200, body: { record: saved } };
  }

  if (input.action === 'clear') {
    // the person who sent a finished request takes it off their History; the request itself stays saved
    const id = String(input.id || '');
    const got = await cosmos({ verb: 'GET', resId: `${COLL}/docs/${id}`, path: `/${COLL}/docs/${id}`, partitionKey: id });
    if (!id || got.status !== 200) throw new HttpError(404, 'Request not found');
    const record = strip(got.body);
    if (String(record.submittedBy || '').toLowerCase() !== email) throw new HttpError(403, 'Only the person who sent a request can delete it from their History');
    if (record.status === 'pending') throw new HttpError(409, 'This is still waiting for an answer.');
    await save({ ...record, clearedAt: new Date().toISOString() }, got.body._etag);
    return { status: 200, body: { ok: true } };
  }

  if (input.action === 'markSent') {
    // a uniform approver marks approved orders as sent to the vendor, or back
    if (!uniforms.approversOf((c.support || {}).approvers).includes(email) && !c.access.flags.isAdmin) throw new HttpError(403, 'Only a uniform approver marks orders sent');
    const ids = Array.isArray(input.ids) ? input.ids.map(String).slice(0, 200) : [];
    const sent = input.sent !== false;
    const changed = [];
    for (const id of ids) {
      const got = await cosmos({ verb: 'GET', resId: `${COLL}/docs/${id}`, path: `/${COLL}/docs/${id}`, partitionKey: id });
      if (got.status !== 200 || got.body.kind !== 'uniform' || got.body.status !== 'approved') continue;
      const next = { ...strip(got.body), sent, sentAt: sent ? new Date().toISOString() : null, sentBy: sent ? email : null };
      const r = await cosmos({ verb: 'POST', resId: COLL, path: `/${COLL}/docs`, body: next, partitionKey: id, upsert: true, ifMatch: got.body._etag });
      if (r.status === 200 || r.status === 201) changed.push(id);
    }
    broadcast(context, 'approvals-changed', {});
    return { status: 200, body: { changed } };
  }

  throw new HttpError(400, "action must be 'submit', 'decide', 'cancel', 'clear' or 'markSent'");
});

fn.EFFECTS = EFFECTS;
module.exports = fn;
