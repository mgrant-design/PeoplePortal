/* The four notification texts: each goes out word for word as registered with the text
   service, at the moment it describes, and only to a number that has said yes. */
const test = require('node:test'); const assert = require('node:assert');
const path = require('path');
const { loadEndpoint, installStubs } = require('./helpers/endpoint');
const { dayLabel } = require('../_shared/approvals-text');
const SHARED = path.join(__dirname, '..', '_shared');

const P = (id, first, extra = {}) => ({ id, first, last: first + 'son', workEmail: first.toLowerCase() + '@puredental.com', department: 'Clinical Team', jobTitle: 'Dental Assistant', location: 'Manorville', status: 'Active', ...extra });
const mia = P('m1', 'Mia', { department: 'Front Desk', jobTitle: 'Office Manager' });
const eli = P('e1', 'Eli', { managerEmail: 'mia@puredental.com', mobile: '631-555-0101' });
const pat = P('p1', 'Pat', { managerEmail: 'mia@puredental.com', mobile: '631-555-0102' });
const kim = P('k1', 'Kim', { managerEmail: 'mia@puredental.com', mobile: '631-555-0103' });
const sue = P('s1', 'Sue', { jobTitle: 'Team Lead', managerEmail: 'mia@puredental.com' });   // a supervisor
const employees = [mia, eli, pat, kim, sue];
const support = { users: [], managers: [], offices: [{ name: 'Manorville' }], approvers: { timeoffFinal: 'mia@puredental.com' } };
const ELI = '+16315550101', PAT = '+16315550102', KIM = '+16315550103';
const WEEK = '2026-11-16', SITE = 'https://portal.test';
const shift = (id, empId, extra = {}) => ({ id, empId, date: '2026-11-17', start: '08:00', end: '16:00', pub: true, ...extra });
const told = (list) => Object.fromEntries(list.map(s => [s.id, { empId: s.empId, date: s.date, start: s.start, end: s.end }]));

const TWILIO = { TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'tok', TWILIO_FROM: '+16319644528' };
const live = (fn) => async () => {
  Object.assign(process.env, TWILIO);
  try { await fn(); } finally { for (const k of Object.keys(TWILIO)) delete process.env[k]; }
};
const texts = (ep) => ep.net.filter(c => c.hostname === 'api.twilio.com').map(c => Object.fromEntries(new URLSearchParams(c.body)));
const sentTo = (ep) => Object.fromEntries(texts(ep).map(t => [t.To, t.Body]));

/* approvals and one schedule week kept in memory, like the portal's database */
function world({ shifts = [shift('s1', 'e1')], pubShifts, optIns = [ELI, PAT, KIM] } = {}) {
  const id = `${WEEK}__Manorville`;
  const store = { approvals: {}, schedules: { [id]: { id, office: 'Manorville', weekKey: WEEK, published: true, shifts, ...(pubShifts ? { pubShifts, pubEmpIds: [...new Set(Object.values(pubShifts).map(s => s.empId))] } : {}), _etag: '"w1"' } } };
  let v = 1;
  const cosmos = async (c) => {
    const m = /\/colls\/(approvals|schedules)(\/docs\/([^/]+))?$/.exec(c.resId);
    if (!m) return undefined;
    const coll = store[m[1]];
    if (c.verb === 'GET' && m[3]) return coll[m[3]] ? { status: 200, body: coll[m[3]] } : { status: 404, body: {} };
    if (c.verb === 'GET') return { status: 200, body: { Documents: Object.values(coll) } };
    if (c.verb === 'POST') {
      const cur = coll[c.body.id];
      if (c.ifMatch && cur && cur._etag !== c.ifMatch) return { status: 412, body: {} };
      coll[c.body.id] = { ...c.body, _etag: '"v' + (++v) + '"' }; return { status: 200, body: coll[c.body.id] };
    }
    return undefined;
  };
  const ep = (name, who) => loadEndpoint(name, { identity: { email: who.workEmail }, employees, support, cosmos, optIns });
  const post = (name, who, body) => { const e = ep(name, who); return e.call({ method: 'POST', headers: { host: 'portal.test' }, body }).then(r => ({ ep: e, r })); };
  return {
    week: () => store.schedules[id],
    publish: (notify) => post('schedule', mia, { action: 'publish', office: 'Manorville', weekKey: WEEK, notify }),
    submit: (who, kind, payload) => post('approvals', who, { action: 'submit', kind, payload }),
    decide: (who, rid, decision) => post('approvals', who, { action: 'decide', id: rid, decision }),
  };
}
const PUBLISHED = `Your Pure Dental schedule for the week of ${dayLabel(WEEK)} is published. View your shifts: ${SITE}/schedule`;

/* ---- the wording ---- */
test('the four texts read word for word as registered', () => {
  installStubs();
  const t = require(path.join(SHARED, 'texts.js'));
  assert.equal(t.schedulePublished({ weekKey: '[date]', link: '[link]' }), 'Your Pure Dental schedule for the week of [date] is published. View your shifts: [link]');
  assert.equal(t.shiftChanged({ date: '[date]', start: '[start time]', end: '[end time]', office: '[location]', link: '[link]' }), 'Your Pure Dental shift on [date] has changed. It is now [start time] to [end time] at [location]. Details: [link]');
  assert.equal(t.requestDecided({ type: '[request type]', when: '[date]', outcome: '[approved or denied]', link: '[link]' }), 'Your Pure Dental [request type] request for [date] was [approved or denied]. Details: [link]');
  assert.equal(t.offerReady({ position: '[position]', link: '[link]' }), 'Your offer from Pure Dental for the [position] position is ready, and we also emailed it to you. Review it here: [link] Reply STOP to opt out.');
});
test('times read as a clock time with AM or PM', () => {
  installStubs();
  const { clock } = require(path.join(SHARED, 'texts.js'));
  assert.deepEqual(['00:15', '08:00', '9:30', '12:00', '17:05'].map(clock), ['12:15 AM', '8:00 AM', '9:30 AM', '12:00 PM', '5:05 PM']);
});
test('links use the PORTAL_URL setting when it is set, else the address the request came in on', () => {
  installStubs();
  const t = require(path.join(SHARED, 'texts.js'));
  const req = { headers: { host: 'portal.test' } };
  assert.equal(t.pageLink(req, 'schedule'), 'https://portal.test/schedule');
  process.env.PORTAL_URL = 'https://peopleportal.puredental.com/';
  try { assert.equal(t.pageLink(req, 'requests'), 'https://peopleportal.puredental.com/requests'); } finally { delete process.env.PORTAL_URL; }
  assert.equal(t.pageLink({ headers: {} }, 'schedule'), '');
});

/* ---- only people who said yes ---- */
test('a text goes only to a number that has said yes, on the live site too', live(async () => {
  const w = world({ shifts: [shift('s1', 'e1'), shift('s2', 'p1')], optIns: [PAT] });
  const { ep, r } = await w.publish();
  assert.equal(r.status, 200);
  assert.deepEqual(texts(ep).map(t => t.To), [PAT]);
  // the portal notice still goes to both
  assert.deepEqual((r.context.bindings.signalRMessages || []).filter(m => m.target === 'notify').map(m => m.userId).sort(), ['eli@puredental.com', 'pat@puredental.com']);
}));
test('with nobody signed up, nothing is sent, and off the live site the Outbox says why', async () => {
  Object.assign(process.env, TWILIO, { NOTIFY_MODE: 'redirect', REDIRECT_PHONES: '631-555-0001' });
  try {
    const w = world({ optIns: [] });
    const { ep } = await w.publish();
    assert.equal(texts(ep).length, 0);
    const box = ep.calls.filter(c => c.verb === 'POST' && c.body && c.body.kind === 'outbox' && c.body.channel === 'text').map(c => c.body);
    assert.equal(box.length, 1); assert.equal(box[0].outcome, 'recorded'); assert.equal(box[0].reason, 'not signed up for texts');
  } finally { for (const k of [...Object.keys(TWILIO), 'REDIRECT_PHONES']) delete process.env[k]; process.env.NOTIFY_MODE = 'live'; }
});
test('a failed read of who signed up sends to nobody', live(async () => {
  installStubs({ cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/notices') ? { status: 500, body: {} } : undefined) });
  const outbound = require(path.join(SHARED, 'outbound.js'));
  const r = await outbound.sendTexts({ recipients: [{ to: ELI, name: 'Eli' }], body: 'x', why: 'test' });
  assert.equal(r.sent, 0); assert.equal(r.noYes, 1);
}));

/* ---- schedule published, shift changed ---- */
test('publishing a week sends the schedule published text to everyone with a shift', live(async () => {
  const w = world({ shifts: [shift('s1', 'e1'), shift('s2', 'p1')] });
  const { ep } = await w.publish();
  assert.deepEqual(sentTo(ep), { [ELI]: PUBLISHED, [PAT]: PUBLISHED });
  assert.deepEqual(w.week().pubShifts, told([shift('s1', 'e1'), shift('s2', 'p1')]));
}));
test('"Publish updates" sends one text per person: shift changed for one new time, schedule published for anything more, nothing for no change', live(async () => {
  const before = [shift('s1', 'e1'), shift('s2', 'p1'), shift('s3', 'p1', { date: '2026-11-18' }), shift('s4', 'k1')];
  const now = [shift('s1', 'e1', { start: '09:00', end: '17:00', pub: undefined }), shift('s2', 'p1'), shift('s4', 'k1')];   // Eli's time moved; Pat lost one of two shifts; Kim is unchanged
  const w = world({ shifts: now, pubShifts: told(before) });
  const { ep, r } = await w.publish('updates');
  assert.deepEqual(sentTo(ep), {
    [ELI]: `Your Pure Dental shift on ${dayLabel('2026-11-17')} has changed. It is now 9:00 AM to 5:00 PM at Manorville. Details: ${SITE}/schedule`,
    [PAT]: PUBLISHED,
  });
  assert.equal(r.body.notified, 2);
}));
test('"Publish all" after a change still sends everyone the schedule published text', live(async () => {
  const w = world({ shifts: [shift('s1', 'e1', { start: '09:00' }), shift('s2', 'p1')], pubShifts: told([shift('s1', 'e1'), shift('s2', 'p1')]) });
  const { ep } = await w.publish('all');
  assert.deepEqual(sentTo(ep), { [ELI]: PUBLISHED, [PAT]: PUBLISHED });
}));
test('a week published before shifts were remembered still tells the people whose shifts are not stamped', live(async () => {
  const w = world({ shifts: [shift('s1', 'e1', { pub: undefined }), shift('s2', 'p1')] });
  const { ep } = await w.publish('updates');
  assert.deepEqual(sentTo(ep), { [ELI]: PUBLISHED });
}));
test('a supervisor\'s approved change to one shift\'s time texts the person on it, and the next publish does not tell them again', live(async () => {
  const w = world({ pubShifts: told([shift('s1', 'e1')]) });
  const to = { id: 's1', empId: 'e1', date: '2026-11-18', start: '10:00', end: '18:00' };
  const sub = await w.submit(sue, 'schedEdit', { office: 'Manorville', weekKey: WEEK, change: { op: 'update', shift: to, was: shift('s1', 'e1') } });
  assert.equal(sub.r.status, 200, JSON.stringify(sub.r.body));
  const { ep, r } = await w.decide(mia, sub.r.body.record.id, 'approve');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(sentTo(ep), { [ELI]: `Your Pure Dental shift on ${dayLabel('2026-11-18')} has changed. It is now 10:00 AM to 6:00 PM at Manorville. Details: ${SITE}/schedule` });
  const notes = (r.context.bindings.signalRMessages || []).filter(m => m.target === 'notify');
  assert.ok(notes.some(m => m.userId === 'eli@puredental.com' && m.arguments[0].title === 'Your shift changed'));
  const again = await w.publish('updates');
  assert.equal(texts(again.ep).length, 0); assert.equal(again.r.body.notified, 0);
}));
test('a supervisor\'s approved change that hands a shift to someone else sends no text', live(async () => {
  const w = world({ pubShifts: told([shift('s1', 'e1')]) });
  const sub = await w.submit(sue, 'schedEdit', { office: 'Manorville', weekKey: WEEK, change: { op: 'update', shift: { id: 's1', empId: 'p1', date: '2026-11-17', start: '08:00', end: '16:00' }, was: shift('s1', 'e1') } });
  const { ep, r } = await w.decide(mia, sub.r.body.record.id, 'approve');
  assert.equal(r.status, 200); assert.equal(texts(ep).length, 0);
}));

/* ---- request approved or denied ---- */
test('an approved shift offer texts the person who asked', live(async () => {
  const w = world();
  const sub = await w.submit(eli, 'swapOffer', { office: 'Manorville', weekKey: WEEK, shiftId: 's1' });
  const { ep } = await w.decide(mia, sub.r.body.record.id, 'approve');
  assert.deepEqual(sentTo(ep), { [ELI]: `Your Pure Dental shift offer request for ${dayLabel('2026-11-17')} was approved. Details: ${SITE}/requests` });
}));
test('a denied time off request texts the person who asked, with both days when it is more than one', live(async () => {
  const w = world();
  const sub = await w.submit(eli, 'timeoff', { start: '2026-12-01', end: '2026-12-03', hours: 24, type: 'Vacation' });
  assert.equal(sub.r.status, 200, JSON.stringify(sub.r.body));
  const { ep } = await w.decide(mia, sub.r.body.record.id, 'deny');
  assert.deepEqual(sentTo(ep), { [ELI]: `Your Pure Dental time off request for ${dayLabel('2026-12-01')} to ${dayLabel('2026-12-03')} was denied. Details: ${SITE}/requests` });
}));
test('an approved claim texts the person who claimed the shift, and nobody else', live(async () => {
  const w = world({ shifts: [shift('s1', 'e1', { offered: true, offeredBy: 'e1' })] });
  const sub = await w.submit(pat, 'swapAccept', { office: 'Manorville', weekKey: WEEK, shiftId: 's1' });
  assert.equal(sub.r.status, 200, JSON.stringify(sub.r.body));
  const { ep } = await w.decide(mia, sub.r.body.record.id, 'approve');
  assert.deepEqual(sentTo(ep), { [PAT]: `Your Pure Dental shift swap request for ${dayLabel('2026-11-17')} was approved. Details: ${SITE}/requests` });
}));
test('after an approved claim, the next "Publish updates" does not announce the swap again', live(async () => {
  const offered = shift('s1', 'e1', { offered: true, offeredBy: 'e1' });
  const w = world({ shifts: [offered], pubShifts: told([offered]) });
  const sub = await w.submit(pat, 'swapAccept', { office: 'Manorville', weekKey: WEEK, shiftId: 's1' });
  await w.decide(mia, sub.r.body.record.id, 'approve');
  assert.equal(w.week().shifts[0].empId, 'p1');
  const again = await w.publish('updates');
  assert.equal(texts(again.ep).length, 0); assert.equal(again.r.body.notified, 0);
}));
test('an approval that could not be applied sends no text', live(async () => {
  const w = world();
  const sub = await w.submit(eli, 'swapOffer', { office: 'Manorville', weekKey: WEEK, shiftId: 's1' });
  w.week().shifts[0].empId = 'p1';   // the shift went to someone else before the approval
  const { ep, r } = await w.decide(mia, sub.r.body.record.id, 'approve');
  assert.equal(r.body.record.effect, 'failed'); assert.equal(texts(ep).length, 0);
}));
test('a step that is not the last one sends no text', live(async () => {
  const w = world();
  const sub = await w.submit(eli, 'timeoff', { start: '2026-12-01', end: '2026-12-01', hours: 8, type: 'Vacation' });
  assert.equal(texts(sub.ep).length, 0);
}));

/* ---- offer ready ---- */
const candidate = (extra = {}) => ({ id: 'c1', office: 'Manorville', name: 'Cal Cand', role: 'Hygienist', stage: 'offer', email: 'cal@example.com', phone: '(631) 555-0123', offer: { status: 'draft', role: 'Hygienist', payType: 'Hourly', pay: '$41.50', startDate: '2027-01-04' }, ...extra });
const hal = P('h1', 'Hal', { department: 'Human Resources', jobTitle: 'HR Generalist' });
const approveOffer = async ({ cand = candidate(), optIns = ['+16315550123'], emailSent = true } = {}) => {
  const ep = loadEndpoint('applicants', { identity: { email: hal.workEmail }, employees: [hal, mia], support: { users: [], managers: [], approvers: { offer: hal.workEmail } }, optIns,
    cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/applicants') ? { status: 200, body: { Documents: [cand] } } : undefined) });
  require(path.join(SHARED, 'email.js')).sendEmail = async () => (emailSent ? { sent: true } : { sent: false, reason: 'not configured' });
  const r = await ep.call({ method: 'POST', headers: { host: 'portal.test' }, body: { ...cand, _offerAction: 'approve', offer: { ...cand.offer, status: 'sent' } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { ep, r };
};
test('an approved offer texts the candidate the registered wording with their own link', live(async () => {
  const { ep, r } = await approveOffer();
  const token = ep.calls.find(c => c.verb === 'POST' && c.resId.endsWith('/applicants')).body.offer.signToken;
  assert.deepEqual(sentTo(ep), { '+16315550123': `Your offer from Pure Dental for the Hygienist position is ready, and we also emailed it to you. Review it here: ${SITE}/offersign.html?id=c1&token=${token} Reply STOP to opt out.` });
  assert.deepEqual(r.body.textResult, { sent: true });
}));
test('a candidate who has not said yes gets the email and no text', live(async () => {
  const { ep, r } = await approveOffer({ optIns: [] });
  assert.equal(texts(ep).length, 0); assert.deepEqual(r.body.textResult, { sent: false, reason: 'not signed up for texts' });
  assert.equal(r.body.emailResult.sent, true);
}));
test('the offer text says the offer was emailed, so it does not go when the email did not', live(async () => {
  const none = await approveOffer({ cand: candidate({ email: '' }) });
  assert.equal(texts(none.ep).length, 0); assert.deepEqual(none.r.body.textResult, { sent: false, reason: 'the offer email was not sent' });
  const failed = await approveOffer({ emailSent: false });
  assert.equal(texts(failed.ep).length, 0);
}));

/* ---- the switch: the text service's approval ---- */
test('on the live site nothing is sent until the text service has approved the registration, and then it is, with nothing to switch on', live(async () => {
  const waiting = loadEndpoint('schedule', { identity: { email: mia.workEmail }, employees, support, optIns: [ELI], campaign: 'IN_PROGRESS',
    cosmos: async (c) => (c.verb === 'GET' && c.resId.includes('/schedules/docs/') ? { status: 200, body: { id: `${WEEK}__Manorville`, office: 'Manorville', weekKey: WEEK, published: true, shifts: [shift('s1', 'e1')], _etag: '"w"' } } : undefined) });
  const r = await waiting.call({ method: 'POST', headers: { host: 'portal.test' }, body: { action: 'publish', office: 'Manorville', weekKey: WEEK } });
  assert.equal(r.status, 200); assert.equal(texts(waiting).length, 0);
  const w = world();
  assert.equal(texts((await w.publish()).ep).length, 1);
}));
test('the approval question fails safe: no answer from the text service counts as not approved', live(async () => {
  installStubs({ netStatus: 500 });
  const sms = require(path.join(SHARED, 'sms.js'));
  delete process.env.TWILIO_MESSAGING_SERVICE_SID;
  try { assert.equal(await sms.approved(), false); } finally { process.env.TWILIO_MESSAGING_SERVICE_SID = 'MGtest'; }
}));

/* ---- the employee's own answer (the pop-up after sign-in) ---- */
function prefsWorld({ campaign = 'VERIFIED' } = {}) {
  const docs = {};
  const cosmos = async (c) => {
    if (!c.resId.includes('/colls/notices')) return undefined;
    if (c.verb === 'GET') return { status: 200, body: { Documents: Object.values(docs) } };
    if (c.verb === 'POST') { docs[c.body.id] = c.body; return { status: 200, body: c.body }; }
    return undefined;
  };
  const ep = (who = eli) => loadEndpoint('textprefs', { identity: { email: who.workEmail }, employees, support, cosmos, campaign });
  const get = async (who) => (await ep(who).call({ method: 'GET' })).body;
  const post = async (body, who) => { const e = ep(who); const r = await e.call({ method: 'POST', body }); return { ep: e, r }; };
  return { docs, cosmos, get, post };
}
test('someone who has never answered is asked, starting from the number on their record', live(async () => {
  const w = prefsWorld();
  assert.deepEqual(await w.get(), { ask: true, mobile: '631-555-0101' });
}));
test('a yes needs the checkbox and a full number, is saved for the number and the person, sends the confirmation, and ends the asking', live(async () => {
  const w = prefsWorld();
  assert.equal((await w.post({ answer: 'yes', mobile: '6315550101' })).r.status, 400);
  assert.equal((await w.post({ answer: 'yes', mobile: '631555', agree: true })).r.status, 400);
  assert.equal(Object.keys(w.docs).length, 0);
  const { ep, r } = await w.post({ answer: 'yes', mobile: '(631) 555-0188', agree: true });
  assert.equal(r.status, 200);
  assert.equal(w.docs['txt-16315550188'].status, 'yes'); assert.equal(w.docs['txt-16315550188'].source, 'employee pop-up');
  assert.equal(w.docs['emp-eli@puredental.com'].answer, 'yes'); assert.equal(w.docs['emp-eli@puredental.com'].phone, '+16315550188');
  assert.deepEqual(texts(ep).map(t => [t.To, t.Body]), [['+16315550188', 'You are signed up for Pure Dental text updates. Message frequency varies. Message and data rates may apply. Reply HELP for help, STOP to opt out.']]);
  assert.equal((await w.get()).ask, false);
}));
test('a no is saved, is not asked again for two months, and is asked again after that', live(async () => {
  const w = prefsWorld();
  const { ep, r } = await w.post({ answer: 'no' });
  assert.equal(r.status, 200); assert.equal(texts(ep).length, 0);
  assert.equal(w.docs['emp-eli@puredental.com'].answer, 'no');
  assert.equal((await w.get()).ask, false);
  const back = (months, days) => { const d = new Date(); d.setMonth(d.getMonth() - months); d.setDate(d.getDate() - days); return d.toISOString(); };
  w.docs['emp-eli@puredental.com'].at = back(2, -2); assert.equal((await w.get()).ask, false);   // two days short of two months
  w.docs['emp-eli@puredental.com'].at = back(2, 1); assert.equal((await w.get()).ask, true);
}));
test('nobody is asked until the text service has approved, on the live site or off it, and then everyone due is', live(async () => {
  assert.equal((await prefsWorld({ campaign: 'IN_PROGRESS' }).get()).ask, false);
  process.env.NOTIFY_MODE = 'redirect';
  try {
    assert.equal((await prefsWorld({ campaign: 'IN_PROGRESS' }).get()).ask, false);
    assert.equal((await prefsWorld().get()).ask, true);
  } finally { process.env.NOTIFY_MODE = 'live'; }
}));
test('the sign-up page endpoint tells where the registration stands, as the portal reads it', live(async () => {
  const get = async (campaign) => (await loadEndpoint('textsignup', { campaign }).call({ method: 'GET', token: '' })).body;
  assert.deepEqual(await get('IN_PROGRESS'), { registration: 'IN_PROGRESS' });
  assert.deepEqual(await get('VERIFIED'), { registration: 'VERIFIED' });
}));
test('an employee\'s own answer decides their texts: a yes goes to the number they confirmed, a no sends nothing', live(async () => {
  const p = prefsWorld();
  await p.post({ answer: 'yes', mobile: '6315550188', agree: true });          // Eli confirms a number other than the one on file
  await p.post({ answer: 'no' }, pat);                                          // Pat says no, though the number on file once said yes
  p.docs['txt-16315550102'] = { id: 'txt-16315550102', kind: 'text-optin', toEmail: '~text-optins', phone: PAT, status: 'yes' };
  const week = { id: `${WEEK}__Manorville`, office: 'Manorville', weekKey: WEEK, published: true, shifts: [shift('s1', 'e1'), shift('s2', 'p1')], _etag: '"w"' };
  const ep = loadEndpoint('schedule', { identity: { email: mia.workEmail }, employees, support,
    cosmos: async (c) => (c.verb === 'GET' && c.resId.includes('/schedules/docs/') ? { status: 200, body: week } : p.cosmos(c)) });
  const r = await ep.call({ method: 'POST', headers: { host: 'portal.test' }, body: { action: 'publish', office: 'Manorville', weekKey: WEEK } });
  assert.equal(r.status, 200);
  assert.deepEqual(texts(ep).map(t => t.To), ['+16315550188']);
}));
test('the pop-up endpoint needs a sign-in', async () => {
  const r = await loadEndpoint('textprefs', { identity: null }).call({ method: 'GET' });
  assert.equal(r.status, 401);
});

/* ---- a new applicant is emailed their own link to the sign-up page ---- */
function hiring({ stored = [], campaign = 'VERIFIED', optIns = [] } = {}) {
  const docs = Object.fromEntries(stored.map(d => [d.id, d]));
  const ep = loadEndpoint('applicants', { identity: { email: hal.workEmail }, employees: [hal, mia], support: { users: [], managers: [], approvers: { offer: hal.workEmail } }, optIns, campaign,
    cosmos: async (c) => {
      if (!c.resId.includes('/colls/applicants')) return undefined;
      if (c.verb === 'GET') return { status: 200, body: { Documents: Object.values(docs) } };
      if (c.verb === 'POST') { docs[c.body.id] = c.body; return { status: 200, body: c.body }; }
      return undefined;
    } });
  const emails = []; require(path.join(SHARED, 'email.js')).sendEmail = async (m) => { emails.push(m); return { sent: true }; };
  const save = (rec) => ep.call({ method: 'POST', headers: { host: 'portal.test' }, body: rec });
  return { ep, docs, emails, save };
}
const applicant = (extra = {}) => ({ id: 'n1', office: 'Manorville', name: 'Nia New', role: 'Hygienist', stage: 'applied', email: 'nia@example.com', phone: '(631) 555-0144', ...extra });
test('adding an applicant emails them their own link, and the key in it never goes to a browser', live(async () => {
  const h = hiring();
  const r = await h.save(applicant());
  assert.equal(r.status, 200);
  const key = h.docs.n1.textAsk.key;
  assert.match(key, /^[0-9a-f]{48}$/);
  assert.equal(h.emails.length, 1); assert.equal(h.emails[0].to, 'nia@example.com');
  assert.equal(h.emails[0].subject, 'Text updates on your Pure Dental application');
  assert.ok(h.emails[0].html.includes(`https://portal.test/text-updates?id=n1&amp;t=${key}`) || h.emails[0].html.includes(`https://portal.test/text-updates?id=n1&t=${key}`));
  assert.equal(JSON.stringify(r.body).includes(key), false);
  const list = await h.ep.call({ method: 'GET' });
  assert.equal(JSON.stringify(list.body).includes(key), false);
}));
test('an applicant is asked once: a later save sends no second email and keeps their link and answer, whatever the browser sends', live(async () => {
  const h = hiring();
  await h.save(applicant());
  const key = h.docs.n1.textAsk.key;
  h.docs.n1.textAsk = { ...h.docs.n1.textAsk, answer: 'yes', phone: '+16315550144' };
  const r = await h.save(applicant({ notes: 'Called back', textAsk: { key: 'made-up', answer: 'no' } }));
  assert.equal(r.status, 200); assert.equal(h.emails.length, 1);
  assert.deepEqual(h.docs.n1.textAsk, { key, askedAt: h.docs.n1.textAsk.askedAt, answer: 'yes', phone: '+16315550144' });
}));
test('an applicant already on file before this is not emailed on a later save', live(async () => {
  const h = hiring({ stored: [applicant({ id: 'o1' })] });
  await h.save(applicant({ id: 'o1', notes: 'x' }));
  assert.equal(h.emails.length, 0); assert.equal(h.docs.o1.textAsk, undefined);
}));
test('an applicant who cannot be asked yet is asked on a later save: no email on file, or the text service still reviewing', live(async () => {
  const h = hiring();
  await h.save(applicant({ email: '' }));
  assert.equal(h.emails.length, 0); assert.deepEqual(h.docs.n1.textAsk, { pending: true });
  await h.save(applicant());
  assert.equal(h.emails.length, 1); assert.ok(h.docs.n1.textAsk.key);

  const waiting = hiring({ campaign: 'IN_PROGRESS' });
  await waiting.save(applicant());
  assert.equal(waiting.emails.length, 0); assert.deepEqual(waiting.docs.n1.textAsk, { pending: true });
}));
test('the offer text follows the candidate\'s own answer: their yes number gets it, and a no gets none', live(async () => {
  const yes = await approveOffer({ cand: candidate({ textAsk: { key: 'k', answer: 'yes', phone: '+16315550777' } }), optIns: ['+16315550777'] });
  assert.deepEqual(texts(yes.ep).map(t => t.To), ['+16315550777']);
  const no = await approveOffer({ cand: candidate({ textAsk: { key: 'k', answer: 'no', phone: '' } }) });
  assert.equal(texts(no.ep).length, 0); assert.deepEqual(no.r.body.textResult, { sent: false, reason: 'not signed up for texts' });
}));

/* ---- the sign-up page, opened from that link ---- */
function signup(rec) {
  const store = { applicants: { [rec.id]: { ...rec, _etag: '"a1"' } }, notices: {} };
  let v = 1;
  const ep = loadEndpoint('textsignup', { cosmos: async (c) => {
    const m = /\/colls\/(applicants|notices)/.exec(c.resId); if (!m) return undefined;
    const coll = store[m[1]];
    if (c.verb === 'GET') return { status: 200, body: { Documents: Object.values(coll) } };
    if (c.verb === 'POST') {
      const cur = coll[c.body.id];
      if (c.ifMatch && cur && cur._etag !== c.ifMatch) return { status: 412, body: {} };
      coll[c.body.id] = { ...c.body, _etag: '"a' + (++v) + '"' }; return { status: 200, body: coll[c.body.id] };
    }
    return undefined;
  } });
  return { store, post: (body) => ep.call({ method: 'POST', token: '', body }) };
}
const KEY = 'ab'.repeat(24);
const asked = () => applicant({ textAsk: { key: KEY, askedAt: '2026-12-01T00:00:00.000Z' } });
test('a yes from the candidate\'s own link is kept on their application with the number they gave', async () => {
  const s = signup(asked());
  const r = await s.post({ mobile: '(631) 555-0166', agree: true, id: 'n1', t: KEY });
  assert.equal(r.status, 200);
  const a = s.store.applicants.n1.textAsk;
  assert.equal(a.answer, 'yes'); assert.equal(a.phone, '+16315550166'); assert.equal(a.key, KEY); assert.ok(a.answeredAt);
  assert.equal(s.store.notices['txt-16315550166'].status, 'yes');
  assert.equal(s.store.applicants.n1.name, 'Nia New');
});
test('"No thanks!" from the candidate\'s own link is kept on their application', async () => {
  const s = signup(asked());
  const r = await s.post({ answer: 'no', id: 'n1', t: KEY });
  assert.equal(r.status, 200); assert.equal(s.store.applicants.n1.textAsk.answer, 'no'); assert.equal(s.store.applicants.n1.textAsk.phone, '');
});
test('a link with the wrong key changes no application, and the page still works without a link', async () => {
  const s = signup(asked());
  await s.post({ answer: 'no', id: 'n1', t: 'cd'.repeat(24) });
  await s.post({ answer: 'no', id: 'n1', t: '' });
  await s.post({ answer: 'no' });
  assert.equal(s.store.applicants.n1.textAsk.answer, undefined);
  const r = await s.post({ mobile: '6315550166', agree: true });
  assert.equal(r.status, 200); assert.equal(s.store.notices['txt-16315550166'].status, 'yes'); assert.equal(s.store.applicants.n1.textAsk.answer, undefined);
});

/* ---- the Outbox page's "send the pop-up again" ---- */
const ada = P('a1', 'Ada', { department: 'IT', jobTitle: 'Systems' });
const gone = P('g1', 'Gus', { status: 'Terminated' });
const adminSupport = { ...support, users: [{ email: 'ada@puredental.com', admin: true }] };
const optin = (phone) => ({ id: 'txt-' + phone.replace(/\D/g, ''), kind: 'text-optin', toEmail: '~text-optins', phone, status: 'yes' });
const pref = (p, answer, phone = '') => ({ id: 'emp-' + p.workEmail, kind: 'text-pref', toEmail: '~text-optins', email: p.workEmail, answer, at: new Date().toISOString(), phone: answer === 'yes' ? phone : '' });
const emp = (p) => 'emp-' + p.workEmail;
/* the notices store in memory, keyed by each record's id, like the portal's database */
function askWorld(records = []) {
  const docs = Object.fromEntries(records.map(d => [d.id, d]));
  const cosmos = async (c) => {
    if (!c.resId.includes('/colls/notices')) return undefined;
    if (c.verb === 'GET') return { status: 200, body: { Documents: Object.values(docs) } };
    if (c.verb === 'POST') { docs[c.body.id] = c.body; return { status: 200, body: c.body }; }
    return undefined;
  };
  const call = (who, body) => loadEndpoint('outbox', { identity: { email: who.workEmail }, employees: [ada, mia, eli, pat, kim, sue, gone], support: adminSupport, cosmos }).call({ method: 'POST', body });
  const asked = (who) => loadEndpoint('textprefs', { identity: { email: who.workEmail }, employees, support, cosmos });
  return { docs, call, asked, list: async () => (await call(ada, { action: 'textAskList' })).body.people.map(p => p.name) };
}

test('the list is every active employee, A to Z, each marked signed up or not', live(async () => {
  const w = askWorld([optin(ELI), optin(PAT)]);   // Eli and Pat have numbers on file that said yes
  assert.deepEqual(await w.list(), ['Ada Adason', 'Eli Elison', 'Kim Kimson', 'Mia Miason', 'Pat Patson', 'Sue Sueson']);
  const up = (await w.call(ada, { action: 'textAskList' })).body.people.filter(p => p.signedUp).map(p => p.name);
  assert.deepEqual(up, ['Eli Elison', 'Pat Patson']);
  const k = askWorld([pref(kim, 'yes', KIM), optin(KIM)]);   // Kim says yes in the pop-up
  assert.equal((await k.call(ada, { action: 'textAskList' })).body.people.find(p => p.name === 'Kim Kimson').signedUp, true);
}));
test('someone who said no, or whose pop-up yes has no number record, is not signed up; a terminated employee is not listed', live(async () => {
  const w = askWorld([optin(PAT), pref(eli, 'no'), pref(kim, 'yes', KIM)]);   // Kim's yes has no matching number record
  const people = (await w.call(ada, { action: 'textAskList' })).body.people;
  const up = (n) => people.find(p => p.name === n).signedUp;
  assert.equal(up('Eli Elison'), false); assert.equal(up('Kim Kimson'), false); assert.equal(up('Pat Patson'), true);
  assert.ok(!people.some(p => p.name === 'Gus Guson'));
}));
test('"everyone" marks each person who has an answer on record, and someone who is signed up is never marked', live(async () => {
  const w = askWorld([optin(PAT), pref(eli, 'no'), pref(pat, 'yes', PAT)]);
  const r = await w.call(ada, { action: 'askAgain', everyone: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.asked, 5);   // Ada, Eli, Kim, Mia and Sue; Pat is signed up
  const b = w.docs[emp(eli)];
  assert.equal(b.askAgain, true); assert.equal(b.askedAgainBy, 'ada@puredental.com'); assert.equal(b.answer, 'no');
  assert.equal(w.docs[emp(pat)].askAgain, undefined);
  assert.equal(Object.keys(w.docs).filter(id => id.startsWith('emp-')).length, 2);   // nobody without an answer gets a record
}));
test('a marked "no" is asked at the next sign-in even inside two months, and answering clears the mark', live(async () => {
  const w = askWorld([pref(eli, 'no')]);
  assert.equal((await w.asked(eli).call({ method: 'GET' })).body.ask, false);
  await w.call(ada, { action: 'askAgain', emails: ['ELI@puredental.com'] });
  assert.equal((await w.asked(eli).call({ method: 'GET' })).body.ask, true);
  await w.asked(eli).call({ method: 'POST', body: { answer: 'no' } });
  assert.equal(w.docs[emp(eli)].askAgain, undefined);
  assert.equal((await w.asked(eli).call({ method: 'GET' })).body.ask, false);
}));
test('picked people only: the ones picked are marked, signed up or not, and nothing picked is refused', live(async () => {
  const w = askWorld([pref(eli, 'no'), pref(kim, 'no'), pref(pat, 'yes', PAT), optin(PAT)]);
  const r = await w.call(ada, { action: 'askAgain', emails: ['eli@puredental.com', 'pat@puredental.com'] });
  assert.equal(r.status, 200); assert.equal(r.body.asked, 2);
  assert.equal(w.docs[emp(eli)].askAgain, true); assert.equal(w.docs[emp(kim)].askAgain, undefined); assert.equal(w.docs[emp(pat)].askAgain, true);
  assert.equal((await w.call(ada, { action: 'askAgain' })).status, 400);
  assert.equal((await w.call(ada, { action: 'askAgain', emails: [] })).status, 400);
}));
test('a signed-up person who is asked again and says no stops getting texts', live(async () => {
  const w = askWorld([pref(pat, 'yes', PAT), optin(PAT)]);
  await w.call(ada, { action: 'askAgain', emails: ['pat@puredental.com'] });
  assert.equal((await w.asked(pat).call({ method: 'GET' })).body.ask, true);
  await w.asked(pat).call({ method: 'POST', body: { answer: 'no' } });
  assert.equal(w.docs[emp(pat)].answer, 'no'); assert.equal(w.docs[emp(pat)].askAgain, undefined);
  assert.equal((await w.call(ada, { action: 'textAskList' })).body.people.find(p => p.name === 'Pat Patson').signedUp, false);
}));
test('only an administrator can see the list or send the pop-up again', live(async () => {
  const w = askWorld();
  assert.equal((await w.call(mia, { action: 'textAskList' })).status, 403);
  assert.equal((await w.call(eli, { action: 'askAgain', everyone: true })).status, 403);
}));
