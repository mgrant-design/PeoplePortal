const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const { loadEndpoint } = require('./helpers/endpoint');
const R = require('../_shared/access-rules');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');

const P = (id, first, extra = {}) => ({ id, first, last: first + 'son', workEmail: first.toLowerCase() + '@puredental.com', department: 'Clinical Team', jobTitle: 'Dental Assistant', location: 'Manorville', status: 'Active', ...extra });
const hal = P('h1', 'Hal', { department: 'Human Resources', jobTitle: 'HR Generalist' });
const mia = P('m1', 'Mia', { department: 'Front Desk', jobTitle: 'Office Manager' });
const bob = P('b1', 'Bob', { jobTitle: 'Chief Operating Officer', department: 'Leadership', managerEmail: 'hal@puredental.com', manager: 'Hal Halson' });
const kay = P('k1', 'Kay', { last: 'Kaye, DDS', jobTitle: 'CEO', department: 'Leadership' });
const gone = P('g1', 'Gus', { status: 'Terminated' });
const eli = P('e1', 'Eli', { managerEmail: 'mia@puredental.com', manager: 'Mia Miason' });
const roster = [hal, mia, bob, kay, gone, eli];

/* ---------- the list: who has the manager recorded two ways ---------- */
test('a manager name that matches the email is fine, including a suffix after a comma', () => {
  assert.deepEqual(R.reportingIssues([mia, eli]), []);
  const ceo = P('c1', 'Cy', { last: 'Cee, DDS' });
  assert.deepEqual(R.reportingIssues([ceo, P('d1', 'Dee', { managerEmail: ceo.workEmail, manager: 'Cy Cee' })]), []);
  assert.deepEqual(R.reportingIssues([P('x1', 'Xo', { managerEmail: '', manager: '' })]), []);   // nobody on file is not a mismatch
});
test('the profile name disagreeing with the email is found, with the person the name points to', () => {
  const me = P('t1', 'Tess', { manager: 'Mia Miason', managerEmail: 'hal@puredental.com' });
  const [r] = R.reportingIssues([hal, mia, me]);
  assert.equal(r.kind, 'disagree'); assert.equal(r.shown, 'Mia Miason'); assert.equal(r.emailName, 'Hal Halson');
  assert.deepEqual(r.suggestion, { email: 'mia@puredental.com', name: 'Mia Miason' });
});
test('an email that points at no active person, a name with no email, and an email with no name', () => {
  const nowhere = P('t1', 'Tess', { manager: 'Gus Gusson', managerEmail: 'gus@puredental.com' });   // Gus has left
  const noEmail = P('t2', 'Tom', { manager: 'Mia Miason', managerEmail: '' });
  const unnamed = P('t3', 'Tia', { manager: '', managerEmail: 'mia@puredental.com' });
  const by = Object.fromEntries(R.reportingIssues([hal, mia, gone, nowhere, noEmail, unnamed]).map(r => [r.id, r]));
  assert.equal(by.t1.kind, 'nowhere'); assert.equal(by.t1.suggestion, null);    // the named person is not active either
  assert.equal(by.t2.kind, 'noEmail'); assert.equal(by.t2.suggestion.email, 'mia@puredental.com');
  assert.equal(by.t3.kind, 'unnamed'); assert.equal(by.t3.emailName, 'Mia Miason');
});
test('no suggestion when the name matches nobody or more than one person', () => {
  const twin = P('w1', 'Mia', { workEmail: 'mia.two@puredental.com' });   // two active people named Mia Miason
  const lost = P('t1', 'Tess', { manager: 'Mia Miason', managerEmail: 'hal@puredental.com' });
  assert.equal(R.reportingIssues([hal, mia, twin, lost])[0].suggestion, null);
  assert.equal(R.reportingIssues([hal, P('t2', 'Tom', { manager: 'Nobody Known', managerEmail: 'hal@puredental.com' })])[0].suggestion, null);
});
test('people who have left are not listed', () => {
  assert.deepEqual(R.reportingIssues([hal, P('t1', 'Tess', { status: 'Terminated', manager: 'Mia Miason', managerEmail: 'hal@puredental.com' })]), []);
});

/* ---------- saving a manager: the name always comes from the email ---------- */
const as = (email) => loadEndpoint('roster', { identity: { email }, employees: roster, support: { users: [{ email: 'hal@puredental.com' }], managers: [] } });
const update = (ep, id, patch) => ep.call({ method: 'POST', body: { action: 'update', id, patch } });
const wrote = (ep) => ep.calls.find(c => c.verb === 'POST' && c.resId.endsWith('/roster'));
test('choosing a manager sets the email and fills in the name from that person', async () => {
  const ep = as('hal@puredental.com');
  const r = await update(ep, 'e1', { managerEmail: 'Kay@PureDental.com' });
  assert.equal(r.status, 200);
  assert.equal(wrote(ep).body.managerEmail, 'kay@puredental.com'); assert.equal(wrote(ep).body.manager, 'Kay Kaye, DDS');
});
test('a name typed on its own is not accepted, so it cannot drift from the email', async () => {
  const ep = as('hal@puredental.com');
  const r = await update(ep, 'e1', { manager: 'Somebody Else' });
  assert.equal(r.status, 400); assert.equal(wrote(ep), undefined);   // nothing it recognises to update
  const both = as('hal@puredental.com');
  await update(both, 'e1', { managerEmail: 'mia@puredental.com', manager: 'Somebody Else' });
  assert.equal(wrote(both).body.manager, 'Mia Miason');   // the typed name is ignored
});
test('clearing the manager clears the name too', async () => {
  const ep = as('hal@puredental.com');
  assert.equal((await update(ep, 'e1', { managerEmail: '' })).status, 200);
  assert.equal(wrote(ep).body.managerEmail, ''); assert.equal(wrote(ep).body.manager, '');
});
test('the manager must be an active person on the roster, and never the person themselves', async () => {
  for (const bad of ['nobody@puredental.com', 'gus@puredental.com', 'eli@puredental.com']) {
    const ep = as('hal@puredental.com'); const r = await update(ep, 'e1', { managerEmail: bad });
    assert.equal(r.status, 400, bad); assert.equal(wrote(ep), undefined);
  }
});
test('a manager still cannot change who someone reports to', async () => {
  const ep = as('mia@puredental.com');
  assert.equal((await update(ep, 'e1', { managerEmail: 'hal@puredental.com' })).status, 403); assert.equal(wrote(ep), undefined);
});
test('a new person is created with the manager named from the email', async () => {
  const ep = as('hal@puredental.com');
  const r = await ep.call({ method: 'POST', body: { action: 'create', employee: { first: 'New', last: 'Hire', workEmail: 'new.hire@puredental.com', location: 'Manorville', managerEmail: 'mia@puredental.com' } } });
  assert.equal(r.status, 200); assert.equal(wrote(ep).body.manager, 'Mia Miason');
  const bad = as('hal@puredental.com');
  assert.equal((await bad.call({ method: 'POST', body: { action: 'create', employee: { first: 'N', last: 'H', workEmail: 'n.h@puredental.com', location: 'Manorville', managerEmail: 'typo@puredental.com' } } })).status, 400);
});
test('fixing one person leaves the rest of their record alone', async () => {
  const ep = as('hal@puredental.com');
  await update(ep, 'b1', { managerEmail: 'kay@puredental.com' });
  const doc = wrote(ep).body;
  assert.equal(doc.jobTitle, 'Chief Operating Officer'); assert.equal(doc.workEmail, 'bob@puredental.com'); assert.equal(doc.manager, 'Kay Kaye, DDS');
});

/* ---------- the screens ---------- */
test('the edit form picks the manager from a list instead of a text box, and managers cannot change it', () => {
  const e = read('editrecord.jsx');
  assert.match(e, /\{ k: 'managerEmail', label: 'Manager', person: true \}/);
  assert.match(e, /<ManagerSelect value=\{form\[f\.k\]\}/); assert.match(e, /function ManagerSelect/);
  assert.match(e, /'workEmail', 'managerEmail'\]\.includes/);
  assert.doesNotMatch(e, /\{ k: 'manager', label: 'Manager' \}/);
});
test('Organization has a Reporting lines tab that lists and fixes the mismatches', () => {
  const o = read('orgeditor.jsx');
  assert.match(o, /'Skills', 'Reporting lines'\]/); assert.match(o, /reportingIssues\(EMPLOYEES\)/);
  assert.match(o, /patch: \{ managerEmail: email \}/);
});
