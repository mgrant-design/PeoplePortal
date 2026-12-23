/* api/_shared/testperson.js — a person marked Test (administrators only). The mark is kept on
   the applicant, their staff record and their onboarding run alike. A test person can be moved
   back after signing, and reset to the start. No Google account is made while they are marked.
   Where their messages go is decided by the same switches as anyone's. */
const db = require('./cosmos');
const onboarding = require('./onboarding');
const interviews = require('./interviews');
const { atsReached } = require('./hiring-rules');
const { logAudit } = require('./audit');
const { broadcast } = require('./push');

const APPLICANTS = db.collPath('applicants');
const ROSTER = db.collPath('roster');
const APP = db.collPath('appState');
const ok = (r, what) => { if (![200, 201, 204, 404].includes(r.status)) throw new Error(what + ' failed: ' + r.status); };

const saveApplicant = async (rec) => ok(await db.cosmos({ verb: 'POST', resId: APPLICANTS, path: `/${APPLICANTS}/docs`, body: rec, partitionKey: rec.office, upsert: true }), 'applicant save');

/* the applicant and the staff record their signature made (never one that was only linked to) */
async function find({ id, employeeId }) {
  const staff = (await db.listAll(ROSTER)).map(db.strip);
  const emp = employeeId ? staff.find(e => e.id === employeeId) : null;
  const applicantId = id || (emp && emp.hiredFromApplicantId);
  const rec = applicantId ? (await db.listAll(APPLICANTS)).map(db.strip).find(a => a.id === applicantId) || null : null;
  return { rec, emp: emp || (rec && staff.find(e => e.hiredFromApplicantId === rec.id)) || null };
}

async function setTest(context, who, on, by) {
  const { rec, emp } = await find(who);
  if (!rec && !emp) return null;
  const marked = rec ? { ...rec, test: !!on } : null;
  if (marked) await saveApplicant(marked);
  let employee = null;
  if (emp && emp.hiredFromApplicantId) {
    employee = { ...emp, test: !!on, updatedBy: by };
    ok(await db.cosmos({ verb: 'POST', resId: ROSTER, path: `/${ROSTER}/docs`, body: employee, partitionKey: {}, upsert: true }), 'roster save');
    if (await onboarding.getRun(onboarding.runId(emp.id))) await onboarding.update(onboarding.runId(emp.id), (r) => ({ ...r, test: !!on }));
    broadcast(context, 'roster-changed', { id: emp.id, action: 'update' });
  }
  return { applicant: marked, employee };
}

/* one step back from Hired: the offer waits for approval again, ready to be sent and signed */
async function testBack(rec) {
  const offer = { ...rec.offer, status: 'pending_approval' };
  for (const k of ['approvedAt', 'approvedBy', 'sentAt', 'sentBy', 'sentByEmail', 'signedAt', 'signedVia', 'signature', 'signatureImage', 'signToken', 'signTokenExpires', 'testOnly', 'sentPrint']) delete offer[k];
  const next = { ...rec, offer, at: 'approve', stage: 'offer', atSince: Date.now() };
  delete next.hiredAt; delete next.hirePending;
  next.reached = atsReached(rec, next, Date.now());
  await saveApplicant(next);
  return next;
}

/* back to the start: their onboarding run and staff record are removed, and the applicant is
   new again. A staff record that is not marked Test, or that was someone's before they were
   rehired, is left alone. */
async function reset(context, rec, emp, by) {
  if (emp && emp.test && emp.hiredFromApplicantId === rec.id && !emp.rehiredAt) {
    const run = onboarding.runId(emp.id);
    ok(await db.cosmos({ verb: 'DELETE', resId: `${APP}/docs/${run}`, path: `/${APP}/docs/${run}`, partitionKey: onboarding.TYPE }), 'onboarding delete');
    ok(await db.cosmos({ verb: 'DELETE', resId: `${ROSTER}/docs/${emp.id}`, path: `/${ROSTER}/docs/${emp.id}`, partitionKey: {} }), 'roster delete');
    broadcast(context, 'roster-changed', { id: emp.id, action: 'delete' });
    broadcast(context, 'onboarding-changed', { empId: emp.id });
  }
  const next = { ...rec, at: 'review', stage: 'applied', atSince: Date.now(), feedback: [] };
  for (const k of ['screening', 'interviews', 'workingInterview', 'before', 'reached', 'told', 'employeeId', 'hirePending', 'hiredAt', 'rejected', 'rejectedAt', 'rejectedFrom']) delete next[k];
  if (rec.offer) {
    const o = rec.offer;
    next.offer = { status: 'draft', createdAt: Date.now() };
    for (const k of ['role', 'employmentType', 'startDate', 'arrival', 'payType', 'pay', 'jobDescription', 'extra', 'managerEmail', 'attachments']) if (o[k] !== undefined) next.offer[k] = o[k];
  }
  await saveApplicant(next);
  await interviews.dropCall(rec);
  await interviews.arrange({ rec: next, stored: rec, staff: [], offices: [] });   // its interviews come off the calendar
  await logAudit({ subjectType: 'applicant', subjectId: rec.id, action: 'testReset', actorEmail: by, detail: 'Test person reset to the start' });
  return next;
}

module.exports = { find, setTest, testBack, reset };
