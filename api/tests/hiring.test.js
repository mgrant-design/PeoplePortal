/* The hiring steps that reach outside the applicant record: a scheduled screening call, the
   interview's calendar event and email, what each person has To Do, and the noon Chat message. */
const test = require('node:test'); const assert = require('node:assert');
const path = require('path');
const { loadEndpoint } = require('./helpers/endpoint');
const SHARED = path.join(__dirname, '..', '_shared');

const person = (id, first, last, more) => ({ id, first, last, workEmail: `${first.toLowerCase()}@puredental.com`, status: 'Active', location: 'Manorville', department: 'Front Desk', jobTitle: 'Office Manager', ...more });
const mia = person('m1', 'Mia', 'Mgr'), ivy = person('i1', 'Ivy', 'View', { location: 'Totowa' }), hal = person('h1', 'Hal', 'HR', { department: 'Human Resources', jobTitle: 'HR Generalist' });
const kit = person('k1', 'Kit', 'Count', { department: 'Accounting', jobTitle: 'Accountant' }), deb = person('d1', 'Deb', 'Desk', { jobTitle: 'Receptionist' });
const staff = [mia, ivy, hal, kit, deb];
const support = { users: [], managers: [], approvers: { offer: ['hal@puredental.com'] }, offices: [{ name: 'Manorville', address: '1 Main St', city: 'Manorville', state: 'NY', zip: '11949' }] };
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(Date.now() + n * 864e5));
const someone = (x) => ({ id: 'a1', first: 'Rae', name: 'Rae Ng', role: 'Hygienist', office: 'Manorville', email: 'rae@example.com', phone: '631-555-0199', stage: 'screening', at: 'call', applied: '2026-12-01', requestedByEmail: 'mia@puredental.com', requestedByName: 'Mia M.', ...x });

/* the applicants page's server with the calendar, mail and planned calls recorded; `live` sets every switch */
function setup(first, { who = mia, live = true, notices = [], approvals = [], endpoint = 'applicants', failMeet } = {}) {
  let docs = [first], state = {};
  const ep = loadEndpoint(endpoint, { identity: { email: who.workEmail }, employees: staff, support, cosmos: async (c) => {
    if (c.verb === 'GET' && c.resId.endsWith('/docs/outbound-mode')) return { status: 200, body: { id: 'outbound-mode', live, channels: { email: live, text: live, call: live, chat: live } } };
    if (c.verb === 'GET' && c.resId.endsWith('/docs/outbound-test')) return { status: 200, body: { id: 'outbound-test', emails: ['qa@puredental.com'], callPhones: ['+16315550111'], chatSpace: 'spaces/AAAAtest1' } };
    if (c.verb === 'GET' && c.resId.includes('/docs/todo-chat')) return state.mark ? { status: 200, body: state.mark } : { status: 404, body: {} };
    if (c.verb === 'POST' && c.body && c.body.id === 'todo-chat') { state.mark = c.body; return { status: 200, body: c.body }; }
    if (c.verb === 'GET' && c.resId.endsWith('/applicants')) return { status: 200, body: { Documents: docs } };
    if (c.verb === 'POST' && c.resId.endsWith('/applicants')) { docs = docs.filter(d => d.id !== c.body.id).concat(c.body); return { status: 200, body: c.body }; }
    if (c.verb === 'GET' && c.resId.endsWith('/approvals')) return { status: 200, body: { Documents: approvals } };
    if (c.verb === 'GET' && c.resId.endsWith('/notices')) return { status: 200, body: { Documents: notices.filter(n => !c.partitionKey || n.toEmail === c.partitionKey) } };
    if (c.verb === 'GET' && c.resId.includes('/notices/docs/')) { const n = notices.find(x => c.resId.endsWith('/' + x.id)); return n ? { status: 200, body: n } : { status: 404, body: {} }; }
    if (c.verb === 'POST' && c.resId.endsWith('/notices')) { const i = notices.findIndex(n => n.id === c.body.id); if (i >= 0) notices[i] = c.body; else notices.push(c.body); return { status: 200, body: c.body }; }
    return undefined;
  } });
  const log = { events: [], removed: [], later: [], off: [], mail: [] };
  let n = 0;
  Object.assign(require(path.join(SHARED, 'calendar.js')), { configured: () => true, remove: async (id) => { log.removed.push(id); },
    put: async (e) => { log.events.push(e); return { id: e.id || 'ev' + (++n), meet: e.meet && !failMeet ? 'https://meet.google.com/abc-defg-hij' : '' }; } });
  Object.assign(require(path.join(SHARED, 'retell.js')), { configured: () => true, callLater: async (c) => { log.later.push(c); return { id: 'plan' + log.later.length }; }, callOff: async (id) => { log.off.push(id); }, api: async () => ({ call_id: 'c1' }) });
  Object.assign(require(path.join(SHARED, 'email.js')), { canRead: async () => true, sendEmail: async (m) => { log.mail.push(m); return { sent: true, threadId: 'th' + log.mail.length }; }, readReplies: async () => log.replies || [] });
  Object.assign(process.env, { RETELL_API_KEY: 'k', RETELL_FROM_NUMBER: '+16315550100', RETELL_AGENT_ID: 'agent', PORTAL_URL: 'https://portal.test' });
  return { ...log, log, ep, now: () => docs[0], notices, state, post: (body) => ep.call({ method: 'POST', body }), interviewMail: () => log.mail.filter(m => /interview/i.test(m.subject)) };
}
const book = (rec, kind, x) => ({ ...rec, stage: 'interview', at: kind + '_f', firstKind: kind, interviews: { ...(rec.interviews || {}), [kind]: { day: day(5), time: '14:00', interviewers: ['ivy@puredental.com'], sentAt: Date.now() + Math.random(), ...x } } });

test('a screening call can be scheduled, changed, and is taken back by calling now or emailing', async () => {
  const s = setup(someone());
  const plan = (d, t) => s.post({ action: 'screeningSchedule', id: 'a1', day: d, time: t, number: '631-555-0111' });
  const r = await plan(day(1), '14:30');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.applicant.screening.callAt.day, r.body.applicant.screening.callAt.time], [day(1), '14:30']);
  assert.equal(s.later[0].to, '+16315550111'); assert.equal(s.later[0].vars.other_number, '+16315550199');
  assert.equal(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }).format(s.later[0].at), '14:30');
  assert.deepEqual(s.events[0].guests, ['mia@puredental.com']); assert.equal(s.events[0].title, 'Screening Call · Rae Ng');
  await plan(day(2), '09:00');
  assert.deepEqual(s.off, ['plan1']); assert.equal(s.events[1].id, 'ev1'); assert.equal(s.now().screening.callAt.planId, 'plan2');
  assert.equal((await plan(day(-1), '09:00')).status, 409);
  await s.post({ action: 'screeningEmail', id: 'a1', subject: 'Hi', message: 'Hi' });
  assert.equal(s.now().screening.callAt, undefined); assert.deepEqual(s.off, ['plan1', 'plan2']); assert.deepEqual(s.removed, ['ev1']);
  await plan(day(2), '09:00'); await s.post({ action: 'screeningCall', id: 'a1', number: '631-555-0111' });
  assert.equal(s.now().screening.callAt, undefined); assert.ok(s.now().screening.placedAt); assert.deepEqual(s.off, ['plan1', 'plan2', 'plan3']);
});
test('a scheduled call goes when the applicant is rejected or moved on, and a browser cannot set one', async () => {
  for (const x of [{ rejected: true, rejectedFrom: 'screening' }, { at: 'ip_s', stage: 'interview' }]) {
    const s = setup(someone({ screening: { callAt: { day: day(1), time: '09:00', planId: 'p', eventId: 'e' } } }));
    await s.post({ ...s.now(), ...x });
    assert.deepEqual([s.off, s.removed], [['p'], ['e']]); assert.equal(s.now().screening.callAt, undefined);
  }
  const s = setup(someone()); await s.post(someone({ screening: { callAt: { planId: 'x' } } }));
  assert.equal(s.now().screening, undefined);
});
test('when the scheduled call rings, it joins the Messages page once and the applicant shows it', async () => {
  const rec = someone({ screening: { callAt: { day: day(0), time: '09:00', planId: 'p', threadId: 'call-screen-1', by: 'Mia Mgr' } } });
  const s = setup(rec, { endpoint: 'retellwebhook' });
  require(path.join(SHARED, 'retell.js')).signed = () => true;
  const call = { call_id: 'c9', to_number: '+16315550111', start_timestamp: Date.now(), retell_llm_dynamic_variables: {}, metadata: { join: 'screening', entryId: 'call-screen-1', applicantId: 'a1', planned: { live: true, why: 'Screening call: Rae Ng', about: { name: 'Rae Ng', email: 'rae@example.com' }, applicantId: 'a1', name: 'Mia Mgr', email: 'mia@puredental.com' } } };
  for (const event of ['call_started', 'transfer_started']) await s.post({ event, call });
  assert.equal(s.notices.filter(n => n.id === 'call-screen-1').length, 1);
  assert.equal(s.now().screening.entryId, 'call-screen-1'); assert.equal(s.now().screening.callAt, undefined); assert.equal(s.now().screening.by, 'Mia Mgr');
});

test('an in-person interview is on the interviewer\'s calendar and emailed with the address', async () => {
  const s = setup(someone()); const r = await s.post(book(someone(), 'ip'));
  assert.equal(r.body.interviewResult.sent, true);
  assert.equal(s.events.length, 1); assert.deepEqual(s.events[0].guests, ['ivy@puredental.com']); assert.equal(s.events[0].meet, false); assert.equal(s.events[0].where, '1 Main St, Manorville, NY 11949');
  const m = s.interviewMail()[0]; assert.equal(m.to, 'rae@example.com'); assert.equal(m.subject, 'Your interview at Pure Dental'); assert.match(m.html, /2:00 PM/); assert.match(m.html, /1 Main St/); assert.match(m.html, /Ivy View/);
  const v = s.now().interviews.ip; assert.ok(v.emailedAt); assert.equal(v.eventId, 'ev1'); assert.equal(v.emailTest, false); assert.equal(v.threadId, 'th1');
});
test('a virtual interview carries the Google Meet link; without one the email waits', async () => {
  const s = setup(someone()); await s.post(book(someone(), 'vi'));
  assert.match(s.interviewMail()[0].html, /https:\/\/meet\.google\.com\/abc-defg-hij/); assert.equal(s.now().interviews.vi.meet, 'https://meet.google.com/abc-defg-hij');
  const none = setup(someone(), { failMeet: true }); const r = await none.post(book(someone(), 'vi'));
  assert.equal(r.body.interviewResult.sent, false); assert.equal(none.interviewMail().length, 0);
});
test('saving again sends nothing; a change sends an update on the same event; the other kind replaces it', async () => {
  const s = setup(someone()); await s.post(book(someone(), 'ip'));
  await s.post(s.now()); await s.post({ ...s.now(), role: 'Lead Hygienist' });
  assert.equal(s.interviewMail().length, 1);
  await s.post(book(s.now(), 'ip', { time: '15:00' }));
  assert.equal(s.interviewMail()[1].subject, 'Updated: Your interview at Pure Dental'); assert.equal(s.events[1].id, 'ev1');
  await s.post(book(s.now(), 'vi'));
  assert.deepEqual(s.removed, ['ev1']); assert.equal(s.interviewMail()[2].subject, 'Updated: Your interview at Pure Dental');
  await s.post({ ...s.now(), rejected: true, rejectedFrom: 'interview' });
  assert.equal(s.removed.length, 2); assert.equal(s.interviewMail().length, 3);
});
test('the server keeps its part of a round, and starting over leaves it behind', async () => {
  const s = setup(someone()); await s.post(book(someone(), 'ip'));
  const forged = { ...s.now(), interviews: { ip: { ...s.now().interviews.ip, eventId: 'mine', emailedAt: 1, meet: 'x' } } };
  await s.post(forged); assert.equal(s.now().interviews.ip.eventId, 'ev1'); assert.equal(s.now().interviews.ip.meet, undefined);
  await s.post({ ...s.now(), rejected: true, rejectedFrom: 'interview' });
  await s.post({ ...s.now(), rejected: false, stage: 'applied', at: 'review', _offerAction: 'reopen' });
  assert.equal(s.now().interviews, undefined); assert.deepEqual(Object.keys(s.now().reached), ['review']);
});
test('on Test the test addresses are invited and emailed, and Send once live reaches the applicant', async () => {
  const s = setup(someone(), { live: false }); await s.post(book(someone(), 'ip'));
  assert.deepEqual(s.events[0].guests, ['qa@puredental.com']); assert.equal(s.interviewMail()[0].to, 'qa@puredental.com'); assert.equal(s.now().interviews.ip.emailTest, true);
  const live = setup(s.now()); await live.post({ ...s.now(), interviews: { ip: { ...s.now().interviews.ip, sentAt: Date.now() + 5 } } });
  assert.equal(live.interviewMail()[0].to, 'rae@example.com'); assert.equal(live.interviewMail()[0].subject, 'Your interview at Pure Dental'); assert.equal(live.now().interviews.ip.emailTest, false);
});
test('an interviewer at another office can open and save the person they interview', async () => {
  const rec = book(someone(), 'ip'); const s = setup(rec, { who: { ...ivy } });
  assert.equal((await s.ep.call({ method: 'GET' })).body.applicants.length, 1);
  assert.equal((await s.post({ ...rec, feedback: [{ byId: 'i1', round: 'ip', rating: 5 }] })).status, 200);
  assert.equal((await setup(someone(), { who: ivy }).ep.call({ method: 'GET' })).body.applicants.length, 0);
});
test('a reply to an interview email reaches the manager until they open it', async () => {
  const s = setup(someone()); await s.post(book(someone(), 'ip'));
  s.log.replies = [{ id: 'm1', threadId: 'th1', at: Date.now(), from: 'Rae Ng <rae@example.com>', subject: 'Re', text: 'Can we do 3?', files: [] }];
  const r = await s.ep.call({ method: 'GET' });
  assert.ok(r.body.applicants[0].interviews.ip.reply.at);
  const todo = require(path.join(SHARED, 'todo.js')), items = () => todo.forPerson([s.now()], mia, { employees: staff, support }).filter(n => /^Reply/.test(n.title));
  assert.equal(items().length, 1);
  await s.post({ action: 'replyRead', id: 'a1' });
  assert.ok(s.now().interviews.ip.reply.readAt); assert.equal(items().length, 0);
});

const M = Date.UTC(2027, 0, 4, 15, 0);   // Monday 10 AM Eastern
const items = (rec, who, now = M) => { setup(rec); const t = require(path.join(SHARED, 'todo.js')); return t.hiringItems([rec], { email: who.workEmail, id: who.id, canOpen: who !== deb }, { approver: who === hal, now }); };
test('each step waits on the right person and clears when it is done', () => {
  const iv = { ...someone(), stage: 'interview', at: 'ip_f', interviews: { ip: { day: '2027-01-05', time: '14:00', interviewers: ['ivy@puredental.com', 'deb@puredental.com'], sentAt: 1 } } };
  assert.deepEqual(items(iv, ivy).map(n => [n.title, n.body]), [['First Round · In Person · Rae Ng', 'Jan 5 · 2:00 PM · Manorville']]);
  assert.equal(items({ ...iv, feedback: [{ byId: 'i1', round: 'ip' }] }, ivy).length, 0);
  assert.equal(items(iv, deb)[0].line, undefined, 'someone who cannot open the tracker is not reminded in Chat');
  const offer = someone({ stage: 'offer', at: 'approve', offer: { status: 'pending_approval', role: 'Hygienist', submittedAt: 5 } });
  assert.equal(items(offer, hal).length, 1); assert.equal(items(offer, mia).length, 0);
  assert.deepEqual(items(someone({ stage: 'offer', at: 'sent', offer: { status: 'declined', declineReason: 'Schedule', declinedAt: 5 } }), hal).map(n => n.title), ['Offer declined · Rae Ng']);
  assert.equal(items({ ...offer, rejected: true }, hal).length, 0);
  const wi = someone({ stage: 'working', at: 'wi_h', workingInterview: { date: '2027-01-05', time: '10:00', interviewers: ['ivy@puredental.com'] } });
  assert.equal(items(wi, mia)[0].line, 'Second round hours to enter: Rae Ng, Hygienist, Manorville'); assert.equal(items(wi, ivy).length, 1);
  assert.equal(items(wi, ivy, Date.UTC(2027, 0, 6)).length, 0);
});
test('moving someone back tells nobody, and what is waiting again returns to To Do quietly', async () => {
  const offer = someone({ stage: 'offer', at: 'approve', offer: { status: 'pending_approval', role: 'Hygienist', submittedAt: 5 }, interviews: { ip: { day: '2027-01-05', time: '14:00', interviewers: ['ivy@puredental.com'], sentAt: 1 } }, second: false });
  const s = setup(offer), t = require(path.join(SHARED, 'todo.js')), posts = () => s.notices.filter(n => n.channel === 'chat').length;
  const r = await s.post({ ...offer, stage: 'interview', at: 'ip_f' });
  assert.equal(r.status, 200); assert.equal(r.body.notify, undefined); assert.equal(posts(), 0); assert.equal(s.interviewMail().length, 0);
  assert.ok(s.now().backAt); assert.equal((s.now().told || {})['stage:interview'], undefined);
  const waiting = t.hiringItems([s.now()], { email: ivy.workEmail, id: ivy.id, canOpen: true }, { approver: false });
  assert.deepEqual(waiting.map(n => [n.read, n.quiet, n.since >= s.now().backAt]), [[true, true, true]]);
  await s.post({ ...s.now(), role: 'Hygienist' }); assert.ok(s.now().backAt, 'kept while they stay there');
  const on = await s.post({ ...s.now(), stage: 'offer', at: 'offer', backAt: 1 }); assert.equal(s.now().backAt, undefined); assert.ok(on.body.notify, 'moving forward is still told');
});
test('the noon message holds only what has waited more than one business day', () => {
  setup(someone()); const { message, plusDay } = require(path.join(SHARED, 'todo.js'));
  const fri = Date.UTC(2027, 0, 8, 15, 0), noon = (d) => Date.UTC(2027, 0, d, 17, 0);
  assert.equal(plusDay(fri), Date.UTC(2027, 0, 11, 15, 0));
  const n = { category: 'action', line: 'Reply to read: Rae Ng', since: fri };
  assert.equal(message([n], [], noon(10)), ''); assert.equal(message([n], [], noon(11)), '1 item is waiting in To Do\nReply to read: Rae Ng');
  assert.equal(message([{ ...n, dismissed: true }], [], noon(12)), '');
  const off = { kind: 'timeoff', status: 'pending', submittedName: 'Deb Desk', createdAt: new Date(fri - 864e5).toISOString(), payload: { start: '2027-02-01', end: '2027-02-02' }, steps: [{ who: ['mia@puredental.com'], status: 'pending' }] };
  assert.equal(message([n], [off], noon(11)), '2 items are waiting in To Do\nTime off to approve: Deb Desk\nReply to read: Rae Ng');
});

const noonJob = async (live) => {
  const rec = someone({ stage: 'offer', at: 'approve', offer: { status: 'pending_approval', role: 'Hygienist', submittedAt: M - 7 * 864e5 } });
  const s = setup(rec, { endpoint: 'todochat', live }); process.env.RETENTION_JOB_SECRET = 's3';
  const private_ = []; require(path.join(SHARED, 'gchat.js')).directSpace = async (email) => { private_.push(email); return 'spaces/AAAAdirect1'; };
  const was = Date.now; let at = Date.UTC(2027, 0, 5, 17, 1); Date.now = () => at;
  const run = (key = 's3') => s.ep.call({ method: 'POST', headers: { 'x-retention-secret': key } });
  try {
    assert.equal((await run('no')).status, 401);
    at = Date.UTC(2027, 0, 5, 16, 30); assert.equal((await run()).body.early, true); assert.equal(s.ep.net.length, 0);
    at = Date.UTC(2027, 0, 5, 17, 1); const done = await run(); assert.equal(done.body.sent, 1, JSON.stringify(done.body)); assert.equal((await run()).body.sent, 0);
  } finally { Date.now = was; }
  return { net: s.ep.net, private_, box: s.notices.filter(n => n.kind === 'outbox') };
};
test('at noon on Live each person gets one private message, once a day', async () => {
  const { net, private_, box } = await noonJob(true);
  assert.deepEqual(private_, ['hal@puredental.com']); assert.equal(net.length, 1); assert.equal(net[0].path, '/v1/spaces/AAAAdirect1/messages');
  assert.equal(JSON.parse(net[0].body).text, '1 item is waiting in To Do\nJob offer to approve: Rae Ng, Hygienist, Manorville\n<https://portal.test/todo|Open To Do>');
  assert.equal(box[0].todo, true);
});
test('at noon on Test it goes to the test space only, naming who it was for', async () => {
  const { net, private_ } = await noonJob(false);
  assert.deepEqual(private_, []); assert.equal(net.length, 1); assert.equal(net[0].path, '/v1/spaces/AAAAtest1/messages'); assert.match(JSON.parse(net[0].body).text, /^\*Hal HR\*\n1 item is waiting/);
});

test('the bell shows what is waiting, remembers what was read or dismissed, and hides the older saved copies', async () => {
  const rec = someone({ stage: 'offer', at: 'approve', offer: { status: 'pending_approval', role: 'Hygienist', submittedAt: 5 } });
  const old = { id: 'nt-1', kind: 'notice', category: 'action', toEmail: 'hal@puredental.com', title: 'Job offer · Rae Ng', createdAt: '2026-12-01', deepLink: { view: 'applicants', applicantId: 'a1' } };
  const s = setup(rec, { who: hal, endpoint: 'notify', notices: [old] });
  const bell = async () => (await s.ep.call({ method: 'GET' })).body.notices;
  let list = await bell(); assert.equal(list.length, 1); assert.equal(list[0].read, false); assert.match(list[0].id, /^offer:a1:5$/);
  await s.post({ action: 'read', id: list[0].id }); list = await bell(); assert.equal(list.length, 1); assert.equal(list[0].read, true);
  await s.post({ action: 'delete', id: list[0].id }); assert.equal((await bell())[0].dismissed, true);
  await s.post({ action: 'restore', id: list[0].id }); assert.ok(!(await bell())[0].dismissed);
  { const gone = list[0].id; await s.post({ action: 'delete', id: gone }); await s.post({ action: 'remove', id: gone }); assert.ok(!(await bell()).some(n => n.id === gone), 'deleted from History'); }
});
test('offer news goes to the manager and to whoever sent it, never to whoever did it', async () => {
  const told = (r) => (r.context.bindings.signalRMessages || []).filter(m => m.target === 'notify').map(m => [m.userId, m.arguments[0].title, m.arguments[0].category]);
  const rec = someone({ stage: 'offer', at: 'approve', offer: { status: 'pending_approval', role: 'Hygienist', pay: '40', employmentType: 'Full-time', startDate: '2027-02-01' } });
  const s = setup(rec, { who: hal });
  const sent = await s.post({ ...rec, at: 'sent', offer: { ...rec.offer, status: 'sent', approvedBy: 'Hal HR', approvedAt: Date.now(), sentAt: Date.now() }, _offerAction: 'approve' });
  assert.equal(sent.status, 200, JSON.stringify(sent.body)); assert.deepEqual(told(sent), [['mia@puredental.com', 'Offer sent · Rae Ng', 'message']]);
  const m = s.mail.find(x => /^Your offer/.test(x.subject)); assert.match(m.html, /Dear Rae/); assert.match(m.html, /\$40\.00 per hour/); assert.match(m.html, />Sign Offer</); assert.equal(m.cc, undefined);
  const page = setup(s.now(), { endpoint: 'offersign' });
  const signed = await page.post({ id: 'a1', token: s.now().offer.signToken, decision: 'signed', signature: 'Rae Ng' });
  assert.equal(signed.status, 200); assert.deepEqual(told(signed).map(t => t[0]).sort(), ['hal@puredental.com', 'mia@puredental.com']);
});

/* the offer letter's own wording */
const { offerLetterText, letterWords, letterFollow } = require('../_shared/hiring-rules');
const offered = (x) => ({ role: 'Hygienist', employmentType: 'Full-time', payType: 'Hourly', pay: '52', startDate: '2027-01-11', managerEmail: 'mia@puredental.com', status: 'draft', ...x });
test('a changed letter keeps its words and still follows the start date, the pay and the benefits', () => {
  const a = someone(), o = offered(), read = (x) => offerLetterText(a, x).text.join('\n\n'), typed = read(o).replace('Payroll is biweekly,', 'Your schedule is Monday to Thursday. Payroll is biweekly,');
  assert.equal(letterWords(a, o, read(o)), '', 'the standard letter is not kept as a copy');
  const own = { ...o, letter: letterWords(a, o, typed) };
  assert.equal(read(own), typed); assert.doesNotMatch(own.letter, /52|January/);
  assert.match(read({ ...own, pay: '55', startDate: '2027-02-01' }), /February 1, 2027.*\$55\.00 per hour\. Your schedule is Monday/);
  const part = letterFollow(own, { ...own, employmentType: 'Part-time' });
  assert.match(read(part), /part-time position.*Your schedule is Monday/); assert.doesNotMatch(read(part), /Medical insurance|vacation/);
  assert.equal(read(letterFollow(part, { ...part, employmentType: 'Full-time' })), typed);
  assert.match(read(letterFollow(own, { ...own, payType: 'Salary', pay: '90000' })), /your salary will be \$90,000 per year\. Your schedule[^]*40 hours of paid sick time at the beginning/);
});
test('the offer email carries the changed words', async () => {
  const o = offered({ status: 'pending_approval' }), s = setup(someone({ stage: 'offer', at: 'approve', offer: o }), { who: hal });
  const r = await s.post({ ...s.now(), offer: { ...o, status: 'sent', letter: '[[name]],\n\nCome work with us from [[start]].\nBring lunch & a <smile>.' }, _offerAction: 'approve' });
  assert.equal(r.status, 200);
  const mail = s.mail.find(m => /Your offer/.test(m.subject));
  assert.match(mail.html, /Dear Rae,<\/p>.*Come work with us from Monday, January 11, 2027\.<br>Bring lunch &amp; a &lt;smile&gt;\./); assert.doesNotMatch(mail.html, /Medical insurance/);
});
test('an amount typed into the letter is hidden from someone without pay rights, and their save keeps it', async () => {
  const letter = '[[name]],\n\nYour pay rises to $58 after 90 days.', s = setup(someone({ stage: 'offer', at: 'offer', offer: offered({ letter }) }));
  const seen = (await s.ep.call({ method: 'GET' })).body; const rec = (seen.applicants || seen).find(x => x.id === 'a1');
  assert.equal(rec.offer.pay, undefined); assert.doesNotMatch(rec.offer.letter, /58/); assert.equal(rec.offer.letterHeld, true);
  await s.post({ ...rec, phone: '631-555-0100' });
  assert.equal(s.now().phone, '631-555-0100'); assert.equal(s.now().offer.letter, letter); assert.equal('letterHeld' in s.now().offer, false);
});
test('an offer that went out can be written again after moving back, and at any step for a person marked Test', async () => {
  const sent = { status: 'sent', role: 'Hygienist', pay: '40', employmentType: 'Full-time', startDate: '2027-02-01', sentAt: 5, signToken: 'x' }, draft = { status: 'draft', role: 'Hygienist', pay: '45', employmentType: 'Part-time', startDate: '2027-02-08' };
  const save = async (over) => { const rec = someone({ stage: 'offer', at: 'offer', offer: sent, ...over }), s = setup(rec, { who: mia }); const r = await s.post({ ...rec, at: 'approve', offer: { ...draft, status: 'pending_approval' }, _offerAction: 'submit' }); assert.equal(r.status, 200, JSON.stringify(r.body)); return s.now().offer; };
  assert.deepEqual([(await save({})).status, (await save({})).employmentType, (await save({})).pay], ['pending_approval', 'Part-time', '45']);
  assert.equal((await save({ at: 'sent', test: true })).status, 'pending_approval');
  assert.equal((await save({ at: 'sent' })).status, 'sent', 'an offer that is out is still only the approver\'s');
});
