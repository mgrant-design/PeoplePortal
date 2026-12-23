/* Riley's calls the business day before an interview (_shared/interviewcalls.js): off until
   switched on, who is called and when, what she is given to say, and who hears how it went. */
const test = require('node:test'); const assert = require('node:assert');
const path = require('path');
const { installStubs } = require('./helpers/endpoint');
const API = path.join(__dirname, '..'), SHARED = path.join(API, '_shared');
const SET = { RETELL_API_KEY: 'key', RETELL_FROM_NUMBER: '+16315550100', RETELL_AGENT_ID: 'agent_x', INTERVIEW_CALLS: 'on', RETENTION_JOB_SECRET: 's3' };
const withSettings = (over, fn) => async () => {
  const all = { ...SET, ...over }, before = {};
  for (const k of Object.keys(all)) { before[k] = process.env[k]; if (all[k] === undefined) delete process.env[k]; else process.env[k] = all[k]; }
  try { await fn(); } finally { for (const k of Object.keys(before)) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; } }
};
const STAFF = [{ id: 'e1', first: 'Morgan', last: 'Reyes', workEmail: 'morgan@puredental.com', status: 'Active' }, { id: 'e2', first: 'Kit', last: 'Lane', workEmail: 'kit@puredental.com', status: 'Active' }];
const MONDAY = Date.UTC(2027, 0, 4, 15, 0), FRIDAY = Date.UTC(2027, 0, 8, 15, 0);        // 10 AM Eastern
const person = (over = {}, iv = {}) => ({ id: 'ap1', name: 'Priya Nair', email: 'priya@example.com', phone: '631-555-0199', role: 'Billing Specialist', office: 'Remote', stage: 'interview', at: 'vi_f', requestedByEmail: 'Morgan@puredental.com',
  interviews: { vi: { day: '2027-01-05', time: '14:00', interviewers: ['morgan@puredental.com', 'kit@puredental.com'], sentAt: 1, emailedAt: 1, ...iv } }, ...over });

function setup({ people = [person()], live = true } = {}) {
  let list = people;
  const stubs = installStubs({ employees: STAFF, cosmos: async (c) => {
    if (c.verb === 'GET' && c.resId.endsWith('/docs/outbound-mode')) return { status: 200, body: { id: 'outbound-mode', live, channels: { email: live, text: live, call: live, chat: live } } };
    if (c.verb === 'GET' && c.resId.endsWith('/docs/outbound-test')) return { status: 200, body: { id: 'outbound-test', callPhones: ['+16315550111'] } };
    if (c.verb === 'GET' && /\/docs\//.test(c.resId)) return { status: 404, body: {} };
    if (c.verb === 'GET' && c.resId.endsWith('/applicants')) return { status: 200, body: { Documents: list } };
    if (c.verb === 'POST' && c.resId.endsWith('/applicants')) { list = list.map(p => (p.id === c.body.id ? c.body : p)); return { status: 200, body: c.body }; }
    return undefined;
  } });
  const retell = require(path.join(SHARED, 'retell.js')), sent = [];
  retell.signed = () => true;
  retell.callingTime = (now) => now;
  retell.api = async (method, p, body) => { sent.push({ path: p, body }); return { call_id: 'call_iv' }; };
  const context = { log: Object.assign(() => {}, { error() {}, warn() {} }), bindings: {}, res: null };
  return { sent, context, calls: require(path.join(SHARED, 'interviewcalls.js')), one: () => list[0],
    notices: () => stubs.calls.filter(c => c.verb === 'POST' && c.body && c.body.kind === 'notice').map(c => c.body),
    hook: async (call) => { await require(path.join(API, 'retellwebhook', 'index.js'))(context, { headers: {}, rawBody: '{}', body: { event: 'call_analyzed', call } }); return context.res.body; },
    job: async (secret) => { await require(path.join(API, 'interviewcalls', 'index.js'))(context, { headers: { 'x-retention-secret': secret } }); return context.res; } };
}
const ended = (outcome, over = {}, said = {}) => ({ call_id: 'call_iv', direction: 'outbound', from_number: '+16315550100', to_number: '+16315550199', start_timestamp: MONDAY, duration_ms: 20000, disconnection_reason: 'agent_hangup', call_analysis: {}, transcript_object: [],
  retell_llm_dynamic_variables: { first_name: 'Priya', last_name: 'Nair' }, collected_dynamic_variables: { ...(outcome ? { outcome } : {}), ...said },
  metadata: { interview: { applicantId: 'ap1', round: 'vi', for: '2027-01-05 14:00', live: true } }, ...over });

for (const value of [undefined, '', 'off', 'true']) test(`no calls while INTERVIEW_CALLS is ${JSON.stringify(value)}`, withSettings({ INTERVIEW_CALLS: value }, async () => {
  const s = setup();
  assert.deepEqual(await s.calls.run(s.context, MONDAY), { on: false, placed: 0 });
  assert.equal(s.sent.length, 0);
}));
test('the timer must know the secret', withSettings({ INTERVIEW_CALLS: undefined }, async () => {
  const s = setup();
  assert.equal((await s.job('wrong')).status, 401); assert.equal((await s.job('')).status, 401);
  assert.deepEqual((await s.job('s3')).body, { on: false, placed: 0, notPlaced: 0, errors: 0 });
}));
test('Friday covers the weekend and Monday, and nobody is called on a weekend', withSettings({}, async () => {
  const { calls } = setup();
  assert.deepEqual(calls.daysFor('2027-01-04'), ['2027-01-05']);
  assert.deepEqual(calls.daysFor('2027-01-08'), ['2027-01-09', '2027-01-10', '2027-01-11']);
  assert.deepEqual(calls.daysFor('2027-01-09'), []);
  assert.deepEqual(['09:30', '14:00', '12:00', '00:15'].map(calls.sayTime), ['9:30 AM', '2 PM', '12 PM', '12:15 AM']);
}));
test('Riley is given the interview, and rings once however often the timer runs', withSettings({}, async () => {
  const s = setup();
  assert.equal((await s.calls.run(s.context, MONDAY)).placed, 1);
  assert.equal((await s.calls.run(s.context, MONDAY)).placed, 0);
  assert.equal(s.sent.length, 1);
  const { body } = s.sent[0], v = body.retell_llm_dynamic_variables;
  assert.equal(body.to_number, '+16315550199');
  assert.equal(v.call_kind, 'interview'); assert.equal(v.interview_when, 'tomorrow at 2 PM'); assert.equal(v.interview_with, 'Morgan Reyes and Kit Lane'); assert.equal(v.manager_first, 'Morgan');
  assert.match(body.agent_override.agent.voicemail_option.action.text, /confirm your interview/);
}));
test('an interview after the weekend is said by its day', withSettings({}, async () => {
  const s = setup({ people: [person({}, { day: '2027-01-11' })] });
  await s.calls.run(s.context, FRIDAY);
  assert.equal(s.sent[0].body.retell_llm_dynamic_variables.interview_when, 'Monday at 2 PM');
}));
test('nobody is called who is rejected, past that round, was never really emailed, or whose interview is another day; a moved one is called again', withSettings({}, async () => {
  for (const p of [person({ rejected: true }), person({}, { emailedAt: undefined }), person({}, { emailTest: true }), person({ at: 'offer', stage: 'offer' }), person({ firstKind: 'ip' }), person({}, { day: '2027-01-06' }), person({}, { call: { for: '2027-01-05 14:00' } })]) {
    const s = setup({ people: [p] }); await s.calls.run(s.context, MONDAY); assert.equal(s.sent.length, 0);
  }
  const s = setup({ people: [person({}, { call: { for: '2027-01-04 09:00' } })] }); await s.calls.run(s.context, MONDAY); assert.equal(s.sent.length, 1);
}));
test('an applicant with no number goes to the manager', withSettings({}, async () => {
  const s = setup({ people: [person({ phone: '' })] });
  assert.equal((await s.calls.run(s.context, MONDAY)).notPlaced, 1);
  assert.equal(s.notices()[0].toEmail, 'morgan@puredental.com'); assert.equal(s.notices()[0].title, 'Interview Not Confirmed · Priya Nair');
}));
test('the manager hears only when there is something to do', withSettings({}, async () => {
  const cases = [['confirmed', {}, {}, null], ['cannot_make_it', {}, {}, "Can't Make Interview · Priya Nair"], ['try_again', {}, {}, 'Interview Not Confirmed · Priya Nair'],
    ['', { disconnection_reason: 'voicemail_reached' }, {}, 'Interview Not Confirmed · Priya Nair'], ['', { disconnection_reason: 'dial_no_answer' }, {}, 'Interview Not Confirmed · Priya Nair'],
    ['confirmed', {}, { question: 'Is there parking?' }, 'Applicant Question · Priya Nair']];
  for (const [outcome, over, said, title] of cases) {
    const s = setup(); const r = await s.hook(ended(outcome, over, said));
    assert.equal(r.again, undefined, 'never rung again by itself'); assert.equal(r.email, undefined);
    assert.deepEqual(s.notices().map(n => n.title), title ? [title] : []);
    assert.equal(s.sent.length, 0);
    assert.ok(s.one().interviews.vi.call.outcome); assert.equal(s.one().interviews.vi.emailedAt, 1);
    if (said.question) assert.match(s.notices()[0].body, /Is there parking\?/);
  }
}));
test('an answer about an interview that has since moved is not used', withSettings({}, async () => {
  const s = setup({ people: [person({}, { time: '15:00' })] });
  assert.equal((await s.hook(ended('cannot_make_it'))).interview.stale, true); assert.equal(s.notices().length, 0);
}));
test('on Test the test phone rings, and its answer never reaches the manager or the applicant', withSettings({}, async () => {
  const s = setup({ live: false }); await s.calls.run(s.context, MONDAY);
  assert.equal(s.sent[0].body.to_number, '+16315550111');
  await s.hook(ended('cannot_make_it', { metadata: s.sent[0].body.metadata }));
  assert.equal(s.notices().length, 0); assert.equal(s.one().interviews.vi.call.outcome, undefined);
}));
test('a wrong number is not called again', withSettings({}, async () => {
  const s = setup(); assert.equal((await s.hook(ended('wrong_number'))).blocked, true); assert.equal(s.notices().length, 1);
}));
