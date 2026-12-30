const test = require('node:test'); const assert = require('node:assert');
const { loadEndpoint } = require('./helpers/endpoint');

const hal = { id: 'h1', first: 'Hal', last: 'HR', workEmail: 'hal@puredental.com', department: 'Human Resources', jobTitle: 'HR Generalist', location: 'Manorville' };
const ada = { id: 'a1', first: 'Ada', last: 'Admin', workEmail: 'ada@puredental.com', department: 'IT', jobTitle: 'Systems', location: 'Manorville' };
const mia = { id: 'm1', first: 'Mia', last: 'Mgr', workEmail: 'mia@puredental.com', department: 'Front Desk', jobTitle: 'Office Manager', location: 'Manorville' };
const ned = { id: 'n1', first: 'Ned', last: 'Mgr', workEmail: 'ned@puredental.com', department: 'Front Desk', jobTitle: 'Office Manager', location: 'Islandia' };
const employees = [hal, ada, mia, ned];
const support = { users: [{ email: 'ada@puredental.com', admin: true }], managers: [], approvers: { timeoffFinal: '', offboarding: [], offer: 'hal@puredental.com' } };
const CHAT = 'https://chat.googleapis.com/v1/spaces/AAAAhiring1/messages?key=k&token=t';
test.beforeEach(() => { process.env.APPLICANTS_GCHAT_WEBHOOK = CHAT; });
const stored = () => [
  { id: 'c1', office: 'Manorville', name: 'Cal Cand', role: 'Hygienist', stage: 'offer', offer: { status: 'draft', role: 'Hygienist', payType: 'Hourly', pay: '$41.50', startDate: '2027-01-04' }, workingInterview: { status: 'scheduled', hours: '4', rate: '$38.00' } },
  { id: 'c2', office: 'Totowa', name: 'Tia Cand', role: 'Assistant', stage: 'applied' },
];
const as = (email, docs = stored()) => loadEndpoint('applicants', { identity: { email }, employees, support, optIns: ['+16315550123'],
  cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/applicants') ? { status: 200, body: { Documents: docs } } : undefined) });
const saved = (ep) => ep.calls.find(c => c.verb === 'POST' && c.resId.endsWith('/applicants'));
/* what someone has to do about these applicants, as the bell shows it */
const todoFor = (person, docs, sup = support) => require('../_shared/todo').forPerson(docs, person, { employees, support: sup });
const c1 = (patch = {}) => ({ ...stored()[0], ...patch });

test('a save made by a test is recorded, not sent to the Chat space', async () => {
  const ep = as(hal.workEmail);
  const r = await ep.call({ method: 'POST', body: c1({ stage: 'hired' }) });
  assert.equal(r.status, 200);
  assert.equal(ep.net.length, 1); assert.equal(ep.net[0].path, '/v1/spaces/AAAAhiring1/messages');
});
test('a manager lists only their office', async () => {
  const r = await as(mia.workEmail).call({ method: 'GET' });
  assert.deepEqual(r.body.applicants.map(a => a.id), ['c1']);
});
test('a manager\'s list carries no pay', async () => {
  const r = await as(mia.workEmail).call({ method: 'GET' });
  const a = r.body.applicants[0];
  assert.equal('pay' in a.offer, false); assert.equal('rate' in a.workingInterview, false);
  assert.equal(JSON.stringify(r.body).includes('41.50'), false); assert.equal(JSON.stringify(r.body).includes('$38.00'), false);
  assert.equal(a.offer.role, 'Hygienist'); assert.equal(a.workingInterview.hours, '4');
});
test('an admin\'s list carries no pay', async () => {
  const r = await as(ada.workEmail).call({ method: 'GET' });
  assert.equal(JSON.stringify(r.body).includes('41.50'), false);
});
test('HR\'s list carries pay', async () => {
  const r = await as(hal.workEmail).call({ method: 'GET' });
  const a = r.body.applicants.find(x => x.id === 'c1');
  assert.equal(a.offer.pay, '$41.50'); assert.equal(a.workingInterview.rate, '$38.00');
});
test('a manager\'s save keeps the stored pay and sends none back', async () => {
  const ep = as(mia.workEmail);
  const r = await ep.call({ method: 'POST', body: c1({ offer: { status: 'draft', role: 'Lead Hygienist', payType: 'Hourly' }, workingInterview: { status: 'scheduled', hours: '6' } }) });
  assert.equal(r.status, 200);
  assert.equal(saved(ep).body.offer.pay, '$41.50'); assert.equal(saved(ep).body.offer.role, 'Lead Hygienist');
  assert.equal(saved(ep).body.workingInterview.rate, '$38.00'); assert.equal(saved(ep).body.workingInterview.hours, '6');
  assert.equal(JSON.stringify(r.body).includes('41.50'), false); assert.equal(JSON.stringify(r.body).includes('$38.00'), false);
});
test('before the Offer step a manager cannot set or change pay, and never the working interview rate', async () => {
  const changed = as(mia.workEmail);
  await changed.call({ method: 'POST', body: c1({ stage: 'interview', offer: { status: 'draft', pay: '$99.00' }, workingInterview: { status: 'scheduled', rate: '$99.00' } }) });
  assert.equal(saved(changed).body.offer.pay, '$41.50'); assert.equal(saved(changed).body.workingInterview.rate, '$38.00');
  const fresh = as(mia.workEmail);
  await fresh.call({ method: 'POST', body: { id: 'c9', office: 'Manorville', name: 'New Cand', offer: { status: 'draft', pay: '$99.00' } } });
  assert.equal('pay' in saved(fresh).body.offer, false);
});
test('HR sets the pay', async () => {
  const ep = as(hal.workEmail);
  const r = await ep.call({ method: 'POST', body: c1({ offer: { status: 'draft', pay: '$44.00' } }) });
  assert.equal(saved(ep).body.offer.pay, '$44.00'); assert.equal(r.body.applicant.offer.pay, '$44.00');
});
test('the Chat notice about an offer carries no pay', async () => {
  const ep = as(hal.workEmail);
  await ep.call({ method: 'POST', body: c1({ _offerAction: 'submit', offer: { status: 'pending_approval', pay: '$41.50', startDate: '2027-01-04' } }) });
  assert.equal(ep.net.length, 1); assert.equal(ep.net[0].body.includes('41.50'), false);
});
test('when the stored record cannot be read, the save is refused, so stored pay and the link are never wiped', async () => {
  for (const who of [mia, hal]) {
    const ep = loadEndpoint('applicants', { identity: { email: who.workEmail }, employees, support,
      cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/applicants') ? { status: 500, body: {} } : undefined) });
    const r = await ep.call({ method: 'POST', body: c1({ stage: 'hired' }) });
    assert.equal(r.status, 500); assert.equal(saved(ep), undefined);
  }
});
const removed = (ep) => ep.calls.filter(c => c.verb === 'DELETE').map(c => [c.resId.split('/').pop(), c.partitionKey]);
test('moving an applicant to another office leaves one record', async () => {
  const ep = as(hal.workEmail);
  const r = await ep.call({ method: 'POST', body: c1({ office: 'Totowa' }) });
  assert.equal(r.status, 200); assert.equal(saved(ep).partitionKey, 'Totowa');
  assert.deepEqual(removed(ep), [['c1', 'Manorville']]);
});
test('a manager cannot save another office\'s applicant under their own office', async () => {
  const ep = as(mia.workEmail);
  const r = await ep.call({ method: 'POST', body: { id: 'c2', office: 'Manorville', name: 'Tia Cand' } });
  assert.equal(r.status, 403); assert.equal(saved(ep), undefined);
});
test('when two copies of an applicant exist, a save keeps the one at its office and removes the other', async () => {
  const docs = [{ ...stored()[0], office: 'Totowa', offer: { status: 'draft', pay: '$10.00' } }, stored()[0]];
  const ep = as(hal.workEmail, docs);
  const mgr = as(ada.workEmail, docs);
  await mgr.call({ method: 'POST', body: c1({ offer: { status: 'draft' } }) });
  assert.equal(saved(mgr).body.offer.pay, '$41.50');
  await ep.call({ method: 'POST', body: c1() });
  assert.deepEqual(removed(ep), [['c1', 'Totowa']]);
});
test('an offer or working interview that is not a record is refused', async () => {
  for (const patch of [{ offer: 'none' }, { offer: [1] }, { workingInterview: 7 }]) {
    const ep = as(mia.workEmail);
    const r = await ep.call({ method: 'POST', body: c1(patch) });
    assert.equal(r.status, 400, JSON.stringify(patch)); assert.equal(saved(ep), undefined);
  }
});
test('each endpoint\'s outside calls are recorded under that endpoint', async () => {
  const a = as(hal.workEmail);
  const b = as(hal.workEmail);
  await a.call({ method: 'POST', body: c1({ stage: 'hired' }) });
  assert.equal(a.net.length, 1); assert.equal(b.net.length, 0);
});
test('a failed Chat post is reported in the answer and the save still succeeds', async () => {
  const ep = loadEndpoint('applicants', { identity: { email: hal.workEmail }, employees, support, netStatus: 500,
    cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/applicants') ? { status: 200, body: { Documents: stored() } } : undefined) });
  const r = await ep.call({ method: 'POST', body: c1({ stage: 'hired' }) });
  assert.equal(r.status, 200); assert.equal(r.body.notify.gchat, false);
});

/* ---- the offer approver and the Chat address come from settings ---- */
const submit = (ep, patch = {}) => ep.call({ method: 'POST', body: c1({ _offerAction: 'submit', offer: { ...stored()[0].offer, status: 'pending_approval' }, ...patch }) });
const approve = (ep, patch = {}) => ep.call({ method: 'POST', headers: { host: 'portal.test' }, body: c1({ _offerAction: 'approve', offer: { ...stored()[0].offer, status: 'sent' }, ...patch }) });
const noticesTo = (r) => (r.context.bindings.signalRMessages || []).filter(m => m.target === 'notify');

test('with no Chat address set, a save posts nothing and says so', async () => {
  delete process.env.APPLICANTS_GCHAT_WEBHOOK;
  const ep = as(hal.workEmail);
  const r = await ep.call({ method: 'POST', body: c1({ stage: 'hired' }) });
  assert.equal(r.status, 200); assert.equal(ep.net.length, 0); assert.equal(r.body.notify.gchat, false);
});
test('a manager submits an offer, and the approver has it in To Do without the pay', async () => {
  const ep = as(mia.workEmail);
  const r = await submit(ep, { offer: { status: 'pending_approval', role: 'Hygienist', startDate: '2027-01-04' } });
  assert.equal(r.status, 200);
  assert.equal(noticesTo(r).length, 0);
  const n = todoFor(hal, [saved(ep).body]);
  assert.equal(n.length, 1); assert.equal(n[0].title, 'Job offer · Cal Cand'); assert.deepEqual(n[0].deepLink, { view: 'applicants', applicantId: 'c1' });
  assert.equal(JSON.stringify(n).includes('41.50'), false); assert.equal(todoFor(mia, [saved(ep).body]).length, 0);
  assert.equal(saved(ep).body.offer.pay, '$41.50');
});
test('with no offer approver set, submitting is refused', async () => {
  const ep = loadEndpoint('applicants', { identity: { email: mia.workEmail }, employees, support: { ...support, approvers: { offer: '' } },
    cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/applicants') ? { status: 200, body: { Documents: stored() } } : undefined) });
  const r = await submit(ep);
  assert.equal(r.status, 409); assert.equal(r.body.error, 'No approver is set for this yet. An admin sets it on the Organization page.');
  assert.equal(saved(ep), undefined);
});
test('only the set approver can approve and send an offer', async () => {
  const admin = as(ada.workEmail);
  assert.equal((await approve(admin)).status, 403); assert.equal(saved(admin), undefined);
  const ep = as(hal.workEmail);
  const r = await approve(ep);
  assert.equal(r.status, 200); assert.equal(saved(ep).body.offer.status, 'sent');
  assert.ok(saved(ep).body.offer.signToken);
  assert.ok(ep.net[0].body.includes('approved by Hal HR'));
});
test('the approver\'s changes are what is stored and sent', async () => {
  const ep = as(hal.workEmail);
  await approve(ep, { offer: { ...stored()[0].offer, status: 'sent', pay: '$45.00', role: 'Lead Hygienist' } });
  assert.equal(saved(ep).body.offer.pay, '$45.00'); assert.equal(saved(ep).body.offer.role, 'Lead Hygienist');
});
test('an offer cannot go out without pay', async () => {
  const ep = as(hal.workEmail);
  const r = await approve(ep, { offer: { status: 'sent', role: 'Hygienist', pay: '' } });
  assert.equal(r.status, 400); assert.equal(saved(ep), undefined);
});

/* ---- a sent offer: the candidate's link, and who may change it ---- */
const sentDocs = () => [{ ...stored()[0], offer: { status: 'sent', role: 'Hygienist', payType: 'Hourly', pay: '$41.50', signToken: 'real-token', signTokenExpires: 99 } }];
const sentRec = (patch = {}, offerPatch = {}) => ({ ...sentDocs()[0], offer: { status: 'sent', role: 'Hygienist', payType: 'Hourly', ...offerPatch }, ...patch });
test('a later save keeps the candidate\'s link working', async () => {
  const ep = as(mia.workEmail, sentDocs());
  const r = await ep.call({ method: 'POST', body: sentRec({ notes: 'Called to confirm' }) });
  assert.equal(r.status, 200);
  assert.equal(saved(ep).body.offer.signToken, 'real-token'); assert.equal(saved(ep).body.offer.signTokenExpires, 99);
  assert.equal(JSON.stringify(r.body).includes('real-token'), false);
});
test('nobody can plant a candidate link', async () => {
  const onSent = as(mia.workEmail, sentDocs());
  await onSent.call({ method: 'POST', body: sentRec({}, { signToken: 'mine', signTokenExpires: 1 }) });
  assert.equal(saved(onSent).body.offer.signToken, 'real-token');
  const onDraft = as(mia.workEmail);
  await onDraft.call({ method: 'POST', body: c1({ offer: { ...stored()[0].offer, signToken: 'mine' } }) });
  assert.equal('signToken' in saved(onDraft).body.offer, false);
});
test('after an offer is sent, a change to it by anyone but the approver is not kept', async () => {
  const kept = sentDocs()[0].offer;
  for (const body of [sentRec({}, { role: 'Lead Hygienist' }), sentRec({}, { status: 'draft' }), { ...sentDocs()[0], offer: null }, sentRec({ notes: 'from an old page' }, { status: 'pending_approval' })]) {
    const ep = as(mia.workEmail, sentDocs());
    const r = await ep.call({ method: 'POST', body });
    assert.equal(r.status, 200); assert.deepEqual(saved(ep).body.offer, kept);
  }
  const ep = as(hal.workEmail, sentDocs());
  const r = await ep.call({ method: 'POST', body: sentRec({}, { status: 'draft', pay: '$41.50' }) });
  assert.equal(r.status, 200); assert.equal(saved(ep).body.offer.status, 'draft');
  assert.equal('signToken' in saved(ep).body.offer, false);   // the old link stops working while it is revised
});
test('after the candidate answers through their link, other saves still go through', async () => {
  const signed = [{ ...stored()[0], stage: 'hired', offer: { status: 'signed', role: 'Hygienist', pay: '$41.50', signature: 'Cal Cand', signToken: null, signTokenExpires: null } }];
  for (const who of [mia, ada]) {
    const ep = as(who.workEmail, signed);
    const r = await ep.call({ method: 'POST', body: { ...signed[0], notes: 'Start paperwork', offer: { status: 'signed', role: 'Hygienist', signature: 'Cal Cand', signToken: null, signTokenExpires: null } } });
    assert.equal(r.status, 200); assert.equal(saved(ep).body.notes, 'Start paperwork');
    assert.deepEqual(saved(ep).body.offer, signed[0].offer);
  }
});
test('a Chat post about an offer needs a real change to the offer', async () => {
  const ep = as(mia.workEmail);
  await ep.call({ method: 'POST', body: c1({ _offerAction: 'declined' }) });
  await ep.call({ method: 'POST', body: c1({ _offerAction: 'submit' }) });
  assert.equal(ep.net.length, 0);
});
test('with no site address, no link is sent and the answer says so', async () => {
  const ep = as(hal.workEmail);
  const r = await ep.call({ method: 'POST', body: c1({ _offerAction: 'approve', phone: '(631) 555-0123', offer: { ...stored()[0].offer, status: 'sent' } }) });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.emailResult, { sent: false, reason: 'no site address' }); assert.deepEqual(r.body.textResult, { sent: false, reason: 'no site address' });
});
test('an offer is marked sent only by approving it', async () => {
  const ep = as(hal.workEmail);
  const r = await ep.call({ method: 'POST', body: c1({ offer: { ...stored()[0].offer, status: 'sent' } }) });
  assert.equal(r.status, 400); assert.equal(saved(ep), undefined);
});
test('submitting is refused when the approver has left', async () => {
  const left = [{ ...hal, status: 'Terminated' }, ada, mia];
  const ep = loadEndpoint('applicants', { identity: { email: mia.workEmail }, employees: left, support,
    cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/applicants') ? { status: 200, body: { Documents: stored() } } : undefined) });
  const r = await submit(ep);
  assert.equal(r.status, 409); assert.equal(saved(ep), undefined);
});

/* ---- the offer goes out by text as well as email ---- */
const withTexts = (fn) => async () => {
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'tok', TWILIO_FROM: '+15550000000' });
  try { await fn(); } finally { for (const k of ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM']) delete process.env[k]; }
};
const texts = (ep) => ep.net.filter(c => c.hostname === 'api.twilio.com').map(c => Object.fromEntries(new URLSearchParams(c.body)));
/* the offer email goes out, so the text that says "we also emailed it to you" may follow */
const emailGoes = () => { require(require('path').join(__dirname, '..', '_shared', 'email.js')).sendEmail = async () => ({ sent: true }); };
test('approving texts the candidate the same signing link, with no pay in the text', withTexts(async () => {
  const ep = as(hal.workEmail); emailGoes();
  const r = await approve(ep, { email: 'cal@example.com', phone: '(631) 555-0123' });
  assert.equal(r.status, 200); assert.deepEqual(r.body.textResult, { sent: true });
  const t = texts(ep);
  assert.equal(t.length, 1); assert.equal(t[0].To, '+16315550123');
  const token = saved(ep).body.offer.signToken;
  assert.ok(t[0].Body.includes('/offersign.html?id=c1&token=' + token));
  assert.equal(t[0].Body.includes('41.50'), false);
}));
test('with no text settings, the offer still goes out and the answer says no text was sent', async () => {
  const ep = as(hal.workEmail); emailGoes();
  const r = await approve(ep, { email: 'cal@example.com', phone: '(631) 555-0123' });
  assert.equal(r.status, 200); assert.deepEqual(r.body.textResult, { sent: false, reason: 'not configured' });
  assert.equal(texts(ep).length, 0);
});
test('a candidate with no mobile number gets no text, and the answer says why', withTexts(async () => {
  const ep = as(hal.workEmail); emailGoes();
  const r = await approve(ep, { email: 'cal@example.com' });
  assert.deepEqual(r.body.textResult, { sent: false, reason: 'no mobile number on file' });
}));

/* ---- working interview hours go to HR and Accounting ---- */
const acc = { id: 'k1', first: 'Kit', last: 'Books', workEmail: 'kit@puredental.com', department: 'Accounting', jobTitle: 'Accountant', location: 'Manorville' };
const wiDocs = (wi = {}) => [{ ...stored()[0], workingInterview: { status: 'completed', date: '2026-12-02', hours: '6', rate: '$38.00', ...wi } }];
const asWith = (email, docs) => loadEndpoint('applicants', { identity: { email }, employees: [...employees, acc], support,
  cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/applicants') ? { status: 200, body: { Documents: docs } } : undefined) });
const sendHours = (ep, docs, wi = {}) => ep.call({ method: 'POST', body: { ...docs[0], workingInterview: { status: 'sent', date: '2026-12-02', hours: '6', ...wi } } });
test('sending working interview hours tells Accounting the candidate, the day and the hours, never the rate', async () => {
  const docs = wiDocs();
  const r = await sendHours(asWith(mia.workEmail, docs), docs);
  assert.equal(r.status, 200);
  const n = noticesTo(r);
  assert.deepEqual(n.map(m => m.userId).sort(), ['kit@puredental.com']);
  const text = n[0].arguments[0].title + ' ' + n[0].arguments[0].body;
  assert.ok(text.includes('Cal Cand') && text.includes('6 hours') && text.includes('Dec 2'));
  assert.equal(JSON.stringify(n).includes('38.00'), false);
  assert.deepEqual(r.body.hoursNotice, { sent: 1 });
});
test('hours are not sent without a day and a number of hours', async () => {
  const docs = wiDocs({ hours: '' });
  const ep = asWith(mia.workEmail, docs);
  const r = await sendHours(ep, docs, { hours: '' });
  assert.equal(r.status, 400); assert.equal(saved(ep), undefined);
});
test('hours already sent are not announced again on a later save', async () => {
  const docs = wiDocs({ status: 'sent' });
  const r = await sendHours(asWith(mia.workEmail, docs), docs);
  assert.equal(r.status, 200); assert.equal(noticesTo(r).length, 0);
});

test('someone who may not see pay is told whether pay is on file, without the amount', async () => {
  const r = await as('mia@puredental.com').call({ method: 'GET' });
  const offer = r.body.applicants.find(a => a.offer).offer;
  assert.equal('pay' in offer, false); assert.equal(typeof offer.payOnFile, 'boolean');
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'applicants.jsx'), 'utf8');
  assert.match(src, /const noPay = !o \|\| !\(o\.pay \|\| o\.payOnFile\);/);
  assert.match(src, /if \(noPay\) return setErr\('Add pay'\)/);
});
test('reopening a rejected applicant starts them over, with their old offer back as an ordinary draft', async () => {
  const declined = { ...stored()[0], rejected: true, rejectedFrom: 'offer', offer: { status: 'declined', role: 'Hygienist', payType: 'Hourly', pay: '$30.00', startDate: '2027-01-04', sentAt: 1, sentBy: 'Hal HR', declinedAt: 2, declineReason: 'Pay' } };
  const ep = as(mia.workEmail, [declined]);
  // a manager's screen carries no pay; the draft keeps the stored pay all the same
  const r = await ep.call({ method: 'POST', body: { ...declined, rejected: false, rejectedAt: null, rejectedFrom: null, stage: 'applied', offer: { status: 'draft', role: 'Hygienist' }, _offerAction: 'reopen' } });
  assert.equal(r.status, 200);
  const o = saved(ep).body.offer;
  assert.equal(o.status, 'draft'); assert.equal(o.role, 'Hygienist'); assert.equal(o.pay, '$30.00'); assert.equal(o.startDate, '2027-01-04');
  for (const k of ['sentAt', 'sentBy', 'declinedAt', 'declineReason']) assert.equal(k in o, false, k);
  assert.equal(saved(ep).body.stage, 'applied'); assert.equal(saved(ep).body.rejected, false);
  assert.equal('_offerAction' in saved(ep).body, false);
});
test('an ordinary save by someone other than the approver still keeps a sent, signed or declined offer', async () => {
  const sent = { ...stored()[0], offer: { status: 'sent', role: 'Hygienist', payType: 'Hourly', pay: '$30.00' } };
  const ep = as(mia.workEmail, [sent]);
  await ep.call({ method: 'POST', body: { ...sent, offer: null } });
  assert.equal(saved(ep).body.offer.status, 'sent');
});
test('someone a signed offer already made an employee keeps that offer when reopened', async () => {
  const hired = { ...stored()[0], stage: 'hired', rejected: true, employeeId: 'e9', offer: { status: 'signed', role: 'Hygienist', payType: 'Hourly', pay: '$30.00' } };
  const ep = as(mia.workEmail, [hired]);
  await ep.call({ method: 'POST', body: { ...hired, rejected: false, offer: { status: 'draft' }, _offerAction: 'reopen' } });
  assert.equal(saved(ep).body.offer.status, 'signed');
});
test('the offer records whether the job is full-time, part-time or per diem', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'applicants.jsx'), 'utf8');
  assert.match(src, /<AtsField label="Employment Type">/);
});

/* the Submit a new hire form on the Onboarding page: a manager adds a person straight to an offer waiting for approval */
const newHire = (patch = {}) => ({ id: 'apnew1', office: 'Manorville', first: 'Jordan', last: 'Avery', name: 'Jordan Avery', role: 'Dental Hygienist', dept: 'Clinical Team',
  email: 'jordan@example.com', phone: '(631) 555-0123', stage: 'offer', applied: '2026-11-18', feedback: [], notes: [],
  offer: { status: 'pending_approval', role: 'Dental Hygienist', employmentType: 'Full-time', startDate: '2026-12-01', payType: 'Hourly', pay: '$38.00 / hr', attachments: [] },
  _offerAction: 'submit', ...patch });
test('a manager who may not see pay can enter it when adding a new person, and it is kept for HR', async () => {
  const ep = as(mia.workEmail);
  const r = await ep.call({ method: 'POST', body: newHire() });
  assert.equal(r.status, 200);
  assert.equal(saved(ep).body.offer.pay, '$38.00 / hr');
  assert.equal(saved(ep).body.offer.status, 'pending_approval');
  assert.equal('pay' in r.body.applicant.offer, false, 'the pay is not shown back to the manager');
  assert.equal(r.body.applicant.offer.payOnFile, true);
  assert.equal(JSON.stringify(r.body).includes('$38.00'), false);
});
test('adding a new person with the offer submitted gives it to the approver and posts to Chat', async () => {
  const ep = as(mia.workEmail);
  const r = await ep.call({ method: 'POST', body: newHire() });
  assert.deepEqual(todoFor(hal, [saved(ep).body]).map(n => n.title), ['Job offer · Jordan Avery']);
  assert.equal(ep.net.length, 1);
  assert.match(JSON.parse(ep.net[0].body).text, /Offer submitted for approval.*Jordan Avery \(Dental Hygienist, Manorville\)/);
});
test('a manager cannot change the pay once the offer is waiting for approval', async () => {
  const docs = [{ ...stored()[0], offer: { ...stored()[0].offer, status: 'pending_approval' } }];
  const ep = as(mia.workEmail, docs);
  await ep.call({ method: 'POST', body: { ...docs[0], offer: { ...docs[0].offer, pay: '$99.00' } } });
  assert.equal(saved(ep).body.offer.pay, '$41.50');
});

/* a manager may submit a new hire for any office, and follows the people they submitted */
const miasTotowaHire = () => ({ ...newHire({ id: 'apt1', office: 'Totowa' }), _offerAction: undefined, requestedByEmail: 'mia@puredental.com', requestedByName: 'Mia M.' });
test('a manager submits a new hire for another office, and the server records the manager as the sender', async () => {
  const ep = as(mia.workEmail);
  const r = await ep.call({ method: 'POST', body: newHire({ office: 'Totowa', requestedByEmail: 'ned@puredental.com' }) });
  assert.equal(r.status, 200);
  assert.equal(saved(ep).partitionKey, 'Totowa');
  assert.equal(saved(ep).body.requestedByEmail, 'mia@puredental.com');
});
test('a manager still cannot add an ordinary applicant at another office', async () => {
  const r = await as(mia.workEmail).call({ method: 'POST', body: { id: 'c9', office: 'Totowa', name: 'New Cand', stage: 'applied' } });
  assert.equal(r.status, 403);
});
test('a manager sees their own office and the people they submitted elsewhere, and nobody else\'s', async () => {
  const docs = [...stored(), miasTotowaHire()];
  assert.deepEqual((await as(mia.workEmail, docs).call({ method: 'GET' })).body.applicants.map(a => a.id), ['c1', 'apt1']);
  assert.deepEqual((await as(ned.workEmail, docs).call({ method: 'GET' })).body.applicants.map(a => a.id), []);
});
test('the manager who submitted a hire at another office can save changes to it; another manager cannot', async () => {
  const docs = [...stored(), miasTotowaHire()];
  const mine = as(mia.workEmail, docs);
  const ok = await mine.call({ method: 'POST', body: { ...miasTotowaHire(), notes: [{ t: 'called' }] } });
  assert.equal(ok.status, 200); assert.equal(saved(mine).partitionKey, 'Totowa');
  const other = await as(ned.workEmail, docs).call({ method: 'POST', body: { ...miasTotowaHire(), notes: [{ t: 'x' }] } });
  assert.equal(other.status, 403);
});
test('a manager cannot take over another office\'s applicant by naming themselves as the sender', async () => {
  const ep = as(mia.workEmail);
  const r = await ep.call({ method: 'POST', body: { ...stored()[1], requestedByEmail: 'mia@puredental.com' } });
  assert.equal(r.status, 403);
});
test('a manager\'s save keeps the sender already on file', async () => {
  const docs = [{ ...stored()[0], requestedByEmail: 'hal@puredental.com', requestedByName: 'Hal H.' }];
  const ep = as(mia.workEmail, docs);
  await ep.call({ method: 'POST', body: { ...docs[0], requestedByEmail: 'mia@puredental.com', requestedByName: 'Mia M.' } });
  assert.equal(saved(ep).body.requestedByEmail, 'hal@puredental.com'); assert.equal(saved(ep).body.requestedByName, 'Hal H.');
});

/* at the Offer step a manager enters the pay on a draft offer */
test('a manager enters the pay on a draft offer at the Offer step; it is kept and not sent back', async () => {
  const docs = [{ ...stored()[0], offer: { status: 'draft', role: 'Hygienist', payType: 'Hourly' } }];
  const ep = as(mia.workEmail, docs);
  const r = await ep.call({ method: 'POST', body: { ...docs[0], offer: { ...docs[0].offer, pay: ' $36.00 / hr ' } } });
  assert.equal(r.status, 200);
  assert.equal(saved(ep).body.offer.pay, '$36.00 / hr');
  assert.equal('pay' in r.body.applicant.offer, false); assert.equal(r.body.applicant.offer.payOnFile, true);
  assert.equal(JSON.stringify(r.body).includes('36.00'), false);
});
test('a manager replaces the pay on a draft offer at the Offer step', async () => {
  const ep = as(mia.workEmail);
  await ep.call({ method: 'POST', body: c1({ offer: { ...stored()[0].offer, pay: '$45.00' } }) });
  assert.equal(saved(ep).body.offer.pay, '$45.00');
});
test('a manager\'s save without a pay keeps the pay on file', async () => {
  const ep = as(mia.workEmail);
  await ep.call({ method: 'POST', body: c1({ offer: { status: 'draft', role: 'Hygienist', payOnFile: true }, notes: [{ t: 'x' }] }) });
  assert.equal(saved(ep).body.offer.pay, '$41.50'); assert.equal('payOnFile' in saved(ep).body.offer, false);
});

/* ---- more than one offer approver: any one of them may approve and send ---- */
const two = { ...support, approvers: { timeoffFinal: '', offboarding: [], offer: ['hal@puredental.com', 'ada@puredental.com'] } };
const asTwo = (email, sup = two) => loadEndpoint('applicants', { identity: { email }, employees, support: sup,
  cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/applicants') ? { status: 200, body: { Documents: stored() } } : undefined) });

test('either of two approvers can approve and send an offer, and the Chat notice names who did', async () => {
  for (const [who, name] of [[hal, 'Hal HR'], [ada, 'Ada Admin']]) {
    const ep = asTwo(who.workEmail);
    const r = await approve(ep);
    assert.equal(r.status, 200, who.first); assert.equal(saved(ep).body.offer.status, 'sent');
    assert.ok(ep.net[0].body.includes('approved by ' + name), who.first);
  }
});
test('someone who is not on the approver list still cannot approve, and the refusal names both', async () => {
  const ep = asTwo(mia.workEmail);
  const r = await approve(ep);
  assert.equal(r.status, 403); assert.equal(saved(ep), undefined);
  assert.ok(r.body.error.includes('Hal HR or Ada Admin'));
});
test('a submitted offer is in every approver\'s To Do, and the Chat notice waits on both', async () => {
  const ep = asTwo(mia.workEmail);
  const r = await submit(ep, { offer: { status: 'pending_approval', role: 'Hygienist', startDate: '2027-01-04' } });
  assert.equal(r.status, 200);
  for (const who of [ada, hal]) assert.equal(todoFor(who, [saved(ep).body], { ...support, approvers: { offer: ['hal@puredental.com', 'ada@puredental.com'] } }).length, 1);
  assert.ok(ep.net[0].body.includes('is awaiting review from Hal HR or Ada Admin'));
});
test('an older setting that holds one address still works as a list of one', async () => {
  const ep = asTwo(hal.workEmail, support);
  assert.equal((await approve(ep)).status, 200);
  assert.equal((await approve(asTwo(ada.workEmail, support))).status, 403);
});

test('a message that has gone once is marked, so moving someone back and forward again tells nobody', async () => {
  const base = { ...stored()[0], stage: 'screening', at: 'call', told: { 'stage:interview': 1 } };
  const ep = as(mia.workEmail, [base]);
  const r = await ep.call({ method: 'POST', body: { ...base, at: 'ip_s', stage: 'interview', told: {} } });
  assert.equal(r.status, 200);
  const doc = saved(ep).body;
  assert.equal(doc.told['stage:interview'], 1, 'the mark is the server\'s: the browser cannot clear it');
  assert.ok(doc.atSince);
  assert.equal(ep.net.length, 0); assert.equal(r.body.notify, undefined);
});
test('a screening call that cannot be placed says why', async () => {
  const ep = as(mia.workEmail);
  const r = await ep.call({ method: 'POST', body: { action: 'screeningCall', id: stored()[0].id, number: '6315550100' } });
  assert.equal(r.status, 409); assert.ok(r.body.error);
});

/* ---- the offer and its link ---- */
const lastDoc = (ep) => saved(ep).body;
test('sending the same letter again keeps the link and reaches the candidate; a changed or resent one has a new link', async () => {
  const first = as(hal.workEmail);
  await approve(first, { email: 'cal@example.com' });
  const sent = lastDoc(first);
  const again = as(hal.workEmail, [sent]);
  const mail = mailSends(); await approve(again, { ...sent, _offerAction: 'approve' });
  assert.equal(mail.length, 1); assert.equal(lastDoc(again).told.offer, sent.told.offer);
  assert.equal(lastDoc(again).offer.signToken, sent.offer.signToken);
  for (const patch of [{ _resend: true }, { offer: { ...sent.offer, role: 'Lead Hygienist' } }]) {
    const ep = as(hal.workEmail, [sent]);
    await approve(ep, { ...sent, _offerAction: 'approve', ...patch });
    assert.notEqual(lastDoc(ep).offer.signToken, sent.offer.signToken);
    assert.equal('_resend' in lastDoc(ep), false);
  }
});
test('an offer cannot go out without a start date', async () => {
  const ep = as(hal.workEmail);
  const r = await approve(ep, { offer: { status: 'sent', role: 'Hygienist', pay: '$41.50' } });
  assert.equal(r.status, 400); assert.equal(saved(ep), undefined);
});
test('the signing link does not work for a rejected applicant or one moved back from Offer Sent', async () => {
  const offer = { status: 'sent', role: 'Hygienist', pay: '$41.50', signToken: 'tok', signTokenExpires: Date.now() + 60000 };
  for (const [patch, status] of [[{}, 200], [{ at: 'sent' }, 200], [{ rejected: true }, 404], [{ at: 'approve' }, 404]]) {
    const ep = loadEndpoint('offersign', { identity: null, employees, support,
      cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/applicants') ? { status: 200, body: { Documents: [{ ...stored()[0], offer, ...patch }] } } : undefined) });
    const r = await ep.call({ method: 'GET', query: { id: 'c1', token: 'tok' } });
    assert.equal(r.status, status, JSON.stringify(patch));
  }
});

test('only an administrator sets the Test mark, and an ordinary save never changes it', async () => {
  const ep = as(mia.workEmail, [{ ...stored()[0], test: true }]);
  const r = await ep.call({ method: 'POST', body: { action: 'setTest', id: stored()[0].id, on: false } });
  assert.equal(r.status, 403);
  await ep.call({ method: 'POST', body: { ...stored()[0], test: false } });
  assert.equal(saved(ep).body.test, true);
  const other = as(mia.workEmail);
  await other.call({ method: 'POST', body: { ...stored()[0], test: true } });
  assert.equal('test' in saved(other).body, false);
});

/* ---- the screening email for a remote applicant ---- */
const fresh = (extra) => [{ id: 's1', first: 'Rae', last: 'Ng', name: 'Rae Ng', role: 'Insurance Coordinator', office: 'Remote', email: 'rae@example.com', stage: 'applied', at: 'review', ...extra }];
const mailSends = () => { const sent = []; require(require('path').join(__dirname, '..', '_shared', 'email.js')).sendEmail = async (m) => { sent.push(m); return { sent: true }; }; return sent; };
const reviewed = (ep, docs) => ep.call({ method: 'POST', body: { ...docs[0], stage: 'screening', at: 'call' } });
const waiting = (extra) => fresh({ stage: 'screening', at: 'call', ...extra });
test('marking an applicant reviewed sends nothing by itself, remote or not', async () => {
  for (const extra of [{}, { office: 'Manorville' }]) {
    const docs = fresh(extra); const ep = asWith(hal.workEmail, docs); const sent = mailSends();
    await reviewed(ep, docs);
    assert.equal(sent.filter(m => /Your application/.test(m.subject)).length, 0);
    assert.equal(saved(ep).body.at, 'call');
  }
});
test('Email Instead sends what was typed, for any office, and keeps it on the applicant', async () => {
  for (const office of ['Remote', 'Manorville']) {
    const ep = asWith(hal.workEmail, waiting({ office })); const sent = mailSends();
    const r = await ep.call({ method: 'POST', body: { action: 'screeningEmail', id: 's1', subject: 'Hello', message: 'Typed <b> text' } });
    assert.equal(r.status, 200); assert.equal(sent.length, 1);
    assert.equal(sent[0].subject, 'Hello'); assert.match(sent[0].html, /Typed &lt;b&gt; text/);
    const rec = saved(ep).body; assert.equal(rec.at, 'call'); assert.equal(rec.screening.message, 'Typed <b> text'); assert.ok(rec.screening.emailedAt);
  }
  const past = asWith(hal.workEmail, waiting({ at: 'ip_s', stage: 'interview', office: 'Manorville' }));
  assert.equal((await past.call({ method: 'POST', body: { action: 'screeningEmail', id: 's1', subject: 'x', message: 'x' } })).status, 409);
});

/* ---- answers to the screening email: they reach the portal's mailbox, the Outbox and the applicant ---- */
const path = require('path');
const boxed = (email, docs, box, { reads = true, mail = [] } = {}) => {
  const ep = loadEndpoint('applicants', { identity: { email }, employees: [...employees, acc], support,
    cosmos: async (c) => {
      if (c.verb === 'GET' && c.resId.endsWith('/applicants')) return { status: 200, body: { Documents: docs } };
      if (c.verb === 'GET' && c.resId.endsWith('/notices')) return { status: 200, body: { Documents: box } };
      if (c.verb === 'POST' && c.resId.endsWith('/notices') && c.body.kind === 'outbox') { box.push(c.body); return { status: 201, body: c.body }; }
      return undefined;
    } });
  Object.assign(require(path.join(__dirname, '..', '_shared', 'email.js')), { canRead: async () => reads,
    sendEmail: async (m) => { ep.mail = m; return { sent: true, threadId: 't1' }; },
    readReplies: async ({ threads, known }) => mail.filter(m => threads.has(m.threadId) && !known.has(m.id)) });
  return ep;
};
const sentBox = () => [{ id: 'ob-1', kind: 'outbox', channel: 'email', at: new Date(Date.now() - 864e5).toISOString(), mode: 'live', why: 'Screening email', applicantId: 's1', threadId: 't1', people: [{ name: 'Rae Ng', email: 'rae@example.com' }], intended: ['rae@example.com'], subject: 'Your application', body: '<p>Hi Rae</p>' }];
const emailed = (extra) => fresh({ at: 'call', stage: 'screening', screening: { emailedAt: Date.now() - 864e5, threadId: 't1' }, ...extra });
const answer = { id: 'm1', threadId: 't1', at: Date.now() - 36e5, from: 'Rae Ng <rae@example.com>', subject: 'Re: Your application', text: 'Tuesday <b>works', files: ['License.pdf'] };

test('the screening email is answered to the portal, and to the sender only while the portal cannot read', async () => {
  for (const reads of [true, false]) {
    const ep = boxed(hal.workEmail, waiting(), [], { reads });
    await ep.call({ method: 'POST', body: { action: 'screeningEmail', id: 's1', subject: 'Hello', message: 'Hi' } });
    assert.equal(ep.mail.replyTo, reads ? undefined : hal.workEmail);
    assert.equal(saved(ep).body.screening.threadId, 't1');
  }
});
test('an answer becomes one Outbox message and marks the applicant, once', async () => {
  const box = sentBox(), docs = emailed(); const ep = boxed(hal.workEmail, docs, box, { mail: [answer, { ...answer, id: 'm9', threadId: 'other' }] });
  const r = await ep.call({ method: 'GET' });
  assert.equal(box.length, 2);
  assert.equal(box[1].id, 'ob-mail-m1'); assert.equal(box[1].direction, 'inbound'); assert.equal(box[1].applicantId, 's1');
  assert.match(box[1].body, /Tuesday &lt;b&gt;works/); assert.match(box[1].body, /Attached: License\.pdf/);
  assert.deepEqual(r.body.applicants[0].screening.reply, { at: Date.parse(box[1].at), id: 'ob-mail-m1' });
  assert.equal(saved(ep).body.screening.reply.id, 'ob-mail-m1');
  await boxed(hal.workEmail, [saved(ep).body], box, { mail: [answer] }).call({ method: 'GET', query: { messages: 's1' } });
  assert.equal(box.length, 2);
});
test('while the portal cannot read its mailbox, nothing is saved and the list still opens', async () => {
  const box = sentBox(); const ep = boxed(hal.workEmail, emailed(), box, { reads: false, mail: [answer] });
  const r = await ep.call({ method: 'GET' });
  assert.equal(r.status, 200); assert.equal(box.length, 1); assert.equal(saved(ep), undefined);
});
test('whoever sees an applicant reads only that application\'s messages, without the private links', async () => {
  const mail = (id, x) => ({ id, kind: 'outbox', channel: 'email', at: '2026-12-01T00:00:00Z', why: '', people: [{ name: '', email: 'rae@example.com' }], intended: ['rae@example.com'], subject: id, body: '', ...x });
  const box = [...sentBox(),
    mail('offer', { why: 'Offer sent to the candidate', body: '<a href="https://x.test/offersign.html?id=s1&token=SECRET" style="a">Review</a> https://x.test/offersign.html?id=s1&token=SECRET' }),
    mail('signin', { why: 'Google sign-in for Rae Ng', body: 'PASSWORD' }), mail('else', { why: 'Screening email', applicantId: 's2' }),
    { ...mail('question'), channel: 'call', why: 'Call', people: [] }];
  const docs = emailed({ office: 'Manorville', screening: { entryId: 'question' } });
  const r = await boxed(mia.workEmail, docs, box).call({ method: 'GET', query: { messages: 's1' } });
  assert.equal(r.status, 200); assert.deepEqual(r.body.entries.map(e => e.id).sort(), ['ob-1', 'offer']);
  assert.equal(/SECRET|PASSWORD/.test(JSON.stringify(r.body)), false); assert.match(r.body.entries.find(e => e.id === 'offer').body, /<a style="a">Review<\/a>/);
  const other = await boxed(ned.workEmail, docs, box).call({ method: 'GET', query: { messages: 's1' } });
  assert.equal(other.status, 404);
});
test('the words of an answer leave out the mail quoted under them', () => {
  const { plainText } = require(path.join(__dirname, '..', '_shared', 'email.js'));
  const part = (mimeType, t) => ({ mimeType, body: { data: Buffer.from(t).toString('base64url') } });
  assert.equal(plainText({ mimeType: 'multipart/alternative', parts: [part('text/plain', 'Yes\r\n\r\nOn Tue, Dec 22, 2026 at 9:00 AM Pure Dental\r\n<p@x.com> wrote:\r\n> Hi'), part('text/html', '<p>x</p>')] }), 'Yes');
  assert.equal(plainText(part('text/html', '<div>Yes &amp; no<br>ok</div><div class="gmail_quote">On x wrote</div>')), 'Yes & no\nok');
  assert.equal(plainText(part('text/plain', 'On Tuesday I can talk')), 'On Tuesday I can talk');
});

/* ---------- people rejected before ---------- */
const AT = Date.parse('2026-12-03T17:00:00Z');
const gone = (patch = {}) => ({ id: 'r1', office: 'Totowa', name: 'Rae Jected', first: 'Rae', last: 'Jected', email: 'Rae@example.com', phone: '(631) 555-0177', role: 'Assistant', stage: 'interview', rejected: true, rejectedAt: AT, notes: ['private'], ...patch });
const add = (patch = {}) => ({ id: 'new1', office: 'Manorville', name: 'Rae Jected', first: 'Rae', last: 'Jected', email: 'rae@example.com', phone: '', role: 'Assistant', stage: 'applied', ...patch });
const tryAdd = async (rec, docs) => { const ep = as(mia.workEmail, docs); const r = await ep.call({ method: 'POST', body: rec }); return { r, wrote: !!saved(ep), net: ep.net.length }; };
test('someone rejected before at any office is not added again, by email or by phone and name', async () => {
  for (const rec of [add(), add({ name: 'R J', first: 'R', last: 'J' }), add({ email: 'other@example.com', phone: '1-631-555-0177' })]) {
    const { r, wrote, net } = await tryAdd(rec, [gone()]);
    assert.equal(r.status, 409); assert.equal(wrote, false); assert.equal(net, 0);
    assert.match(r.body.error, /was rejected on Dec 3, 2026 and can’t be added again/);
    assert.equal(JSON.stringify(r.body).includes('Totowa'), false); assert.equal(JSON.stringify(r.body).includes('private'), false);
  }
  assert.equal((await tryAdd(add(), [gone({ rejected: undefined, rejectedAt: undefined, stage: 'rejected' })])).r.status, 409);
});
test('the New Hire form is refused the same way', async () => {
  assert.equal((await tryAdd(newHire(), [gone({ email: 'jordan@example.com' })])).r.status, 409);
});
test('a name alone, a phone alone, someone who declined our offer, or a test person does not stop them', async () => {
  for (const doc of [gone({ email: 'b@example.com', phone: '' }), gone({ email: 'b@example.com', name: 'Someone Else', first: 'Someone', last: 'Else' }),
    gone({ rejected: false, offer: { status: 'declined' } }), gone({ test: true })]) assert.equal((await tryAdd(add({ phone: '6315550177', ...(doc.phone ? {} : {}) , ...(doc.first === 'Someone' ? { first: 'New', last: 'Name', name: 'New Name' } : {}) }), [doc])).r.status, 200);
});
test('Start Over still brings a rejected applicant back', async () => {
  const doc = gone({ office: 'Manorville' });
  assert.equal((await tryAdd({ ...doc, rejected: false, rejectedAt: null, stage: 'applied', _offerAction: 'reopen' }, [doc])).r.status, 200);
});
test('checking people before adding them says only that they were rejected and when', async () => {
  const ask = (who) => as(who, [gone()]).call({ method: 'POST', body: { action: 'checkRejected', people: [{ email: 'RAE@example.com' }, { first: 'Rae', last: 'Jected', email: 'b@example.com' }, { phone: '631.555.0177' }, { first: 'New', last: 'Person' }, {}] } });
  const r = await ask(mia.workEmail);
  assert.deepEqual(r.body.results, [{ match: 'rejected', by: 'email', at: AT }, { match: 'possible', by: 'name', at: AT }, { match: 'possible', by: 'phone', at: AT }, null, null]);
});

test('the exclusion lists are looked at before an offer goes out; only the approver, HR and admins mark a match reviewed', async () => {
  const ep = as(hal.workEmail), X = require('../_shared/exclusions.js'), real = X.check; let asked = 0;
  X.check = async () => { asked++; return { at: Date.now(), dob: false, fed: { status: 'match', hits: [{ id: 'h1', name: 'Cal Cand' }] }, st: { list: 'NYS', status: 'clear' } }; };
  try {
    const r = await submit(ep, { exclusion: { before: { at: 1 }, reviewed: { fed: { ids: ['h1'] } } } });
    assert.equal(r.status, 200); assert.equal(asked, 1);
    assert.equal(r.body.applicant.exclusion.before.fed.status, 'match'); assert.equal(r.body.applicant.exclusion.reviewed, undefined, 'a browser never sets it');
    const flagged = [{ ...stored()[0], exclusion: r.body.applicant.exclusion }], look = (who, docs) => as(who.workEmail, docs).call({ method: 'POST', body: { action: 'exclReviewed', id: 'c1', list: 'fed', note: 'Someone else' } });
    const looked = await look(hal, flagged);
    assert.equal(looked.status, 200); assert.equal(looked.body.applicant.exclusion.reviewed.fed.note, 'Someone else');
    assert.equal((await look(hal, [looked.body.applicant])).status, 409); assert.equal((await look(mia, flagged)).status, 403);
  } finally { X.check = real; }
});
