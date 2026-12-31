/* The onboarding run: a signed offer starts it, every step is real or waits on a person,
   IT/HR check accounts off, and the page and the Chat card read the same steps. */
const test = require('node:test'); const assert = require('node:assert');
const path = require('path');
const { loadEndpoint, installStubs, makeContext } = require('./helpers/endpoint');
const SHARED = path.join(__dirname, '..', '_shared');
const R = require('../../onboarding-rules.js');

const hal = { id: 'h1', first: 'Hal', last: 'HR', workEmail: 'hal@puredental.com', department: 'Human Resources', jobTitle: 'HR Generalist', location: 'Manorville', status: 'Active' };
const mia = { id: 'm1', first: 'Mia', last: 'Mgr', workEmail: 'mia@puredental.com', department: 'Front Desk', jobTitle: 'Office Manager', location: 'Manorville', status: 'Active' };
const eli = { id: 'e1', first: 'Eli', last: 'Emp', workEmail: 'eli@puredental.com', department: 'Front Desk', jobTitle: 'Receptionist', location: 'Riverhead', status: 'Active' };
const newb = { id: 'n1', first: 'Jordan', last: 'Alvarez', workEmail: 'jordan.alvarez@puredental.com', jobTitle: 'Dental Hygienist', department: 'Hygiene', location: 'Manorville',
  managerEmail: 'mia@puredental.com', status: 'Active', provider: true, providerType: 'Hygienist', hiredFromApplicantId: 'a1', createdAt: '2026-12-15T21:12:00.000Z' };
const applicant = { id: 'a1', office: 'Manorville', name: 'Jordan Alvarez', first: 'Jordan', last: 'Alvarez', email: 'jordan@example.com', phone: '(631) 555-0199', provider: true,
  offer: { status: 'signed', role: 'Dental Hygienist', startDate: '2027-01-05', signedAt: Date.parse('2026-12-15T21:12:00Z') } };
const support = { users: [{ email: 'hal@puredental.com', hr: true }], managers: [],
  offices: [{ name: 'Manorville', address: '1 Main St', city: 'Manorville', state: 'NY', zip: '11949', phone: '(631) 555-0100', parking: 'Staff lot, side entrance' }] };

/* runs kept in memory, saves honour If-Match */
function store() {
  const docs = {}; let n = 0;
  const cosmos = async (c) => {
    if (!c.resId.includes('/colls/appState')) return undefined;
    const run = c.body && c.body.type === 'onboarding-run';
    if (c.verb === 'GET' && c.resId.endsWith('/colls/appState') && c.partitionKey === 'onboarding-run') return { status: 200, body: { Documents: Object.values(docs) } };
    if (c.verb === 'GET' && /\/docs\/onb-/.test(c.resId)) { const id = c.resId.split('/').pop(); return docs[id] ? { status: 200, body: docs[id] } : { status: 404, body: {} }; }
    if (c.verb === 'POST' && run) {
      const cur = docs[c.body.id];
      if (!c.upsert && cur) return { status: 409, body: {} };
      if (c.ifMatch && cur && cur._etag !== c.ifMatch) return { status: 412, body: {} };
      docs[c.body.id] = { ...c.body, _etag: '"v' + (++n) + '"' };
      return { status: 201, body: docs[c.body.id] };
    }
    return undefined;
  };
  return { docs, cosmos };
}

async function started(st, extra = {}) {
  installStubs({ employees: [hal, mia, eli, newb], support, cosmos: st.cosmos, ...extra });
  const ob = require(path.join(SHARED, 'onboarding.js'));
  return ob.startRun(makeContext(), { applicant, employee: newb, how: 'created', employees: [hal, mia, eli, newb], support });
}

test('the account checklist follows the role', () => {
  assert.equal(R.roleKind({ provider: true, role: 'Associate Dentist' }), 'dentist');
  assert.equal(R.roleKind({ provider: true, role: 'Dr. Priya Shah' }), 'dentist');
  assert.equal(R.roleKind({ provider: true, role: 'Dental Hygienist' }), 'hygienist');
  assert.equal(R.roleKind({ role: 'Insurance Specialist' }), 'insurance');
  assert.equal(R.roleKind({ role: 'Coordinator', department: 'Billing' }), 'insurance');
  assert.equal(R.roleKind({ role: 'Front Desk Coordinator' }), 'frontdesk');
  assert.deepEqual(R.accountsFor('hygienist').map(a => a.label), ['Google Workspace', 'Denticon']);
  assert.deepEqual(R.accountsFor('dentist').map(a => a.label), ['Google Workspace', 'Denticon', 'DoseSpot']);
});

test('a step in an error state never counts as done', () => {
  const steps = R.stepsFor({ provider: true, kind: 'dentist', email: { outcome: 'sent', to: 'x@y.com', at: '2026-12-16T14:02:00Z' }, text: { outcome: 'failed', reason: 'not configured' },
    npi: { status: 'match', number: '1234567893' }, accounts: [{ key: 'g', label: 'G', doneAt: 'x' }], chat: { outcome: 'posted', at: 'x' } });
  assert.deepEqual(steps.map(s => s.key), ['offer', 'record', 'email', 'text', 'exfed', 'exst', 'npi', 'license', 'dea', 'accounts', 'call', 'chat']);
  assert.deepEqual(steps.filter(s => s.state === 'error').map(s => s.text), ['text · not configured']);
  assert.equal(steps.find(s => s.key === 'call').chip, 'Not Yet');
  for (const k of ['license', 'dea']) assert.equal(steps.find(s => s.key === k).chip, 'Not Checked');
  assert.equal(R.pageFor({ accounts: [], email: { outcome: 'failed' }, text: { outcome: 'skipped' } }).auto.find(s => s.key === 'email').state, 'error');
  assert.equal(R.currentStep(steps).key, 'text');
});

test('a signed offer starts one run: welcome email and text, NPI check, accounts and the Chat card', async () => {
  const st = store();
  const run = await started(st);
  assert.equal(run.id, 'onb-n1'); assert.equal(run.kind, 'hygienist'); assert.equal(run.manager, 'Mia Mgr'); assert.equal(run.start, '2027-01-05');
  assert.deepEqual(run.accounts.map(a => a.key), ['google', 'denticon']);
  assert.equal(run.email.outcome, 'failed'); assert.equal(run.email.reason, 'not configured');   // no mailbox in tests
  assert.equal(run.text.outcome, 'skipped');                                                    // never said yes to texts
  assert.equal(run.npi.status, 'none');
  assert.equal(run.chat.outcome, 'failed'); assert.match(run.chat.reason, /^chat · /);
  const steps = R.stepsFor(run);
  assert.equal(steps.find(s => s.key === 'email').text, 'email · not configured');
  assert.equal(steps.find(s => s.key === 'npi').card, 'No NPI given');
  const again = await started(st);
  assert.equal(Object.keys(st.docs).length, 1); assert.equal(again.id, 'onb-n1');
});

test('IT/HR check an account off with who and when; a manager sees the run but cannot change it', async () => {
  const st = store();
  await started(st);
  const asHal = loadEndpoint('onboarding', { identity: { email: hal.workEmail }, employees: [hal, mia, eli, newb], support, cosmos: st.cosmos });
  assert.equal((await asHal.call({ method: 'POST', body: { action: 'check', id: 'onb-n1', item: 'denticon' } })).status, 409);   // on hold until the manager has chosen
  assert.equal((await asHal.call({ method: 'POST', body: { action: 'setup', id: 'onb-n1', picks: ['denticon'] } })).status, 200);
  const r = await asHal.call({ method: 'POST', body: { action: 'check', id: 'onb-n1', item: 'denticon', username: 'jalvarez' } });
  assert.equal(r.status, 200);
  const item = r.body.run.accounts.find(a => a.key === 'denticon');
  assert.equal(item.doneByName, 'Hal HR'); assert.equal(item.username, 'jalvarez'); assert.ok(item.doneAt);
  assert.equal((await asHal.call({ method: 'POST', body: { action: 'check', id: 'onb-n1', item: 'denticon' } })).status, 409);
  assert.ok((r.context.bindings.signalRMessages || []).some(m => m.target === 'onboarding-changed'));

  const asMia = loadEndpoint('onboarding', { identity: { email: mia.workEmail }, employees: [hal, mia, eli, newb], support, cosmos: st.cosmos });
  const seen = await asMia.call({ method: 'GET' });
  assert.equal(seen.status, 200); assert.deepEqual(seen.body.runs.map(x => x.id), ['onb-n1']); assert.equal(seen.body.canCheck, false);
  assert.equal((await asMia.call({ method: 'POST', body: { action: 'check', id: 'onb-n1', item: 'google' } })).status, 403);
});

test('an NPI that does not match is flagged for a person, and reviewing it saves who, when and the note', async () => {
  const st = store();
  await started(st);
  installStubs({ employees: [hal, mia, eli, newb], support, cosmos: st.cosmos });
  const ob = require(path.join(SHARED, 'onboarding.js'));
  await ob.update('onb-n1', (r) => ({ ...r, npi: { status: 'mismatch', number: '1234567893', diffs: [{ field: 'License State', ours: 'NY', registry: 'NJ' }] } }));
  const asHal = loadEndpoint('onboarding', { identity: { email: hal.workEmail }, employees: [hal, mia, eli, newb], support, cosmos: st.cosmos });
  const flagged = R.stepsFor(st.docs['onb-n1']).find(s => s.key === 'npi');
  assert.equal(flagged.state, 'flag'); assert.equal(flagged.text, '1234567893 · license state NY ≠ NJ');
  const r = await asHal.call({ method: 'POST', body: { action: 'npiReviewed', id: 'onb-n1', note: 'Moving from NJ' } });
  assert.equal(r.status, 200);
  const step = R.stepsFor(r.body.run).find(s => s.key === 'npi');
  assert.equal(step.state, 'done'); assert.equal(r.body.run.npi.note, 'Moving from NJ'); assert.equal(r.body.run.npi.reviewedByName, 'Hal HR');
});

test('the registry is compared on name, type, license state and status', () => {
  const ours = { first: 'Jordan', last: 'Alvarez', type: 'Hygienist', state: 'NY' };
  assert.deepEqual(R.npiDiffs(ours, { first: 'Jordan', last: 'Alvarez', type: 'Dental Hygienist', states: ['NY'], status: 'Active' }), []);
  assert.deepEqual(R.npiDiffs(ours, { first: 'Jordan', last: 'Alvarez', type: 'Dental Hygienist', states: ['NJ'], status: 'Active' }).map(d => d.field), ['License State']);
  assert.deepEqual(R.npiDiffs(ours, { first: 'Sam', last: 'Alvarez', type: 'Dentist', states: ['NY'], status: 'Inactive' }).map(d => d.field), ['Name', 'Type', 'Status']);
});

test('the welcome email has the day, the office, who meets them and what to bring', () => {
  installStubs();
  const w = require(path.join(SHARED, 'welcome.js'));
  const m = w.build({ first: 'Jordan', role: 'Dental Hygienist', office: support.offices[0], start: '2027-01-05', manager: 'Mia Mgr', managerTitle: 'Office Manager' }, { base: 'https://p.test' });
  assert.equal(m.subject, 'Your first day at Pure Dental: Tuesday, January 5');
  for (const s of ['Welcome to the team, Jordan.', 'as a Dental Hygienist in&nbsp;Manorville', 'JANUARY', 'Tuesday', 'Staff lot', 'Side entrance', 'Mia Mgr', 'Office Manager', 'Photo ID', 'See you on the 5th,', 'https://p.test/mail-icons/car.png', 'tel:6315550100'])
    assert.ok(m.html.includes(s), s);
  assert.ok(!m.html.includes('<svg'), 'no SVG in email');
  const noPark = w.build({ first: 'Jordan', office: { ...support.offices[0], parking: '' }, start: '2027-01-05' }, { base: 'https://p.test' });
  assert.ok(noPark.html.includes('First Day Help') && noPark.html.includes('Call the Office'));
  assert.equal(m.text, 'Welcome to Pure Dental, Jordan! Your first day at the Manorville office is Tue, Jan 5. We also emailed you the details. Reply STOP to opt out.');
});

test('the portal makes the Google account itself: live it tries, and says why when it cannot; nobody can mark it done by hand', async () => {
  const st = store();
  const run = await started(st);
  const g = run.accounts.find(a => a.key === 'google');
  assert.equal(g.auto, true); assert.equal(g.error, 'google · no admin connected'); assert.ok(!g.doneAt);
  const asHal = loadEndpoint('onboarding', { identity: { email: hal.workEmail }, employees: [hal, mia, eli, newb], support, cosmos: st.cosmos });
  assert.equal((await asHal.call({ method: 'POST', body: { action: 'check', id: 'onb-n1', item: 'google' } })).status, 400);
  assert.equal((await asHal.call({ method: 'POST', body: { action: 'retryAccounts', id: 'onb-n1' } })).status, 200);
});
test('in Test mode no Google account is made: what would be made goes to the Outbox', async () => {
  const st = store();
  const outbox = [];
  const prev = process.env.NOTIFY_MODE; process.env.NOTIFY_MODE = 'redirect';
  try {
    const run = await started(st, { cosmos: async (c) => {
      if (c.resId.includes('/colls/notices') && c.verb === 'POST' && c.body && c.body.kind === 'outbox') { outbox.push(c.body); return { status: 201, body: c.body }; }
      return st.cosmos(c);
    } });
    const g = run.accounts.find(a => a.key === 'google');
    assert.equal(g.test, true); assert.ok(!g.doneAt); assert.ok(!g.error);
    const entry = outbox.find(o => o.channel === 'account');
    assert.ok(entry); assert.match(entry.body, /jordan\.alvarez@puredental\.com/); assert.match(entry.body, /clinical@puredental\.com, hygiene@puredental\.com/);
    const acc = R.stepsFor(run).find(s => s.key === 'accounts');
    assert.equal(acc.chip, 'On Hold');
    assert.equal(R.stepsFor({ ...run, setup: { at: '2027-01-01T00:00:00Z' } }).find(s => s.key === 'accounts').chip, '0 of 2 Done');
  } finally { process.env.NOTIFY_MODE = prev; }
});
test('the sign-in email has the work email, the temporary password and a Sign In button', () => {
  installStubs();
  const w = require(path.join(SHARED, 'welcome.js'));
  const m = w.signin({ first: 'Jordan', email: 'jordan.alvarez@puredental.com', password: 'Pd-abc123!42' });
  assert.equal(m.subject, 'Your Pure Dental sign-in');
  for (const s of ['Your sign-in is ready, Jordan.', 'jordan.alvarez@puredental.com', 'Pd-abc123!42', '>Sign In</a>', 'choose your own password']) assert.ok(m.html.includes(s), s);
});

test('the Welcome Call step shows how the call went', () => {
  const step = (call) => R.stepsFor({ call, accounts: [{ key: 'g', label: 'G', doneAt: 'x' }] }).find(s => s.key === 'call');
  assert.equal(step({ outcome: 'test', to: '6315550100', phones: 2, at: '2026-12-16T14:02:00Z' }).chip, 'Called');
  assert.equal(step({ outcome: 'test', to: '6315550100', phones: 2, at: 'x', result: { how: 'voicemail' } }).chip, 'Voicemail');
  assert.equal(step({ outcome: 'called', to: '6315550100', at: 'x', result: { how: 'answered' } }).chip, 'Answered');
  assert.equal(step({ outcome: 'scheduled', to: '6315550100', for: '2026-12-21T14:00:00Z' }).state, 'pending');
  assert.equal(step({ outcome: 'skipped' }).chip, 'Skipped');
  assert.equal(step({ outcome: 'failed', reason: 'not configured' }).text, 'call · not configured');
});

test('a live welcome call rings only weekdays 9 AM to 7 PM Eastern, and never on or after the first day', () => {
  const retell = require('../_shared/retell');
  const at = (s) => Date.parse(s);
  // Friday 2:00 PM Eastern → now
  assert.equal(retell.callingTime(at('2026-12-18T19:00:00Z')), at('2026-12-18T19:00:00Z'));
  // Friday 10:00 PM Eastern → Monday 9:00 AM Eastern
  assert.equal(retell.callingTime(at('2026-12-19T03:00:00Z')), at('2026-12-21T14:00:00Z'));
  // Tuesday 7:30 AM Eastern → 9:00 AM that day
  assert.equal(retell.callingTime(at('2026-12-22T12:30:00Z')), at('2026-12-22T14:00:00Z'));
  // summer time: Monday 8:00 PM EDT → Tuesday 9:00 AM EDT
  assert.equal(retell.callingTime(at('2026-07-07T00:00:00Z')), at('2026-07-07T13:00:00Z'));
  // signed Saturday night, starts Monday 8:00 AM → the next opening is after that, so no call
  assert.equal(retell.firstDayAt('2026-12-21', '8:00 AM'), at('2026-12-21T13:00:00Z'));
  assert.equal(retell.callingTime(at('2026-12-20T02:00:00Z'), retell.firstDayAt('2026-12-21', '8:00 AM')), null);
  assert.equal(retell.firstDayAt('2026-12-21', '1:30 PM'), at('2026-12-21T18:30:00Z'));
});
