const test = require('node:test'); const assert = require('node:assert');
const { loadEndpoint } = require('./helpers/endpoint');

const P = (id, first, extra = {}) => ({ id, first, last: first + 'son', workEmail: first.toLowerCase() + '@puredental.com', department: 'Clinical Team', jobTitle: 'Dental Assistant', location: 'Manorville', status: 'Active', ...extra });
const hal = P('h1', 'Hal', { department: 'Human Resources', jobTitle: 'HR Generalist' });
const dee = P('d1', 'Dee');
const gus = P('g1', 'Gus', { status: 'Terminated' });
const roster = [hal, dee, gus];
const as = (email) => loadEndpoint('roster', { identity: { email }, employees: roster, support: { users: [{ email: 'hal@puredental.com', admin: true }], managers: [] } });
const view = (ep, who, extra = {}) => ep.call({ headers: { 'x-view-as': who }, ...extra });

test('an admin viewing as an employee gets exactly that person\'s own view of the roster', async () => {
  const plain = await as('hal@puredental.com').call();
  const r = await view(as('hal@puredental.com'), 'dee@puredental.com');
  assert.equal(r.status, 200);
  assert.ok(plain.body.employees.length > r.body.employees.length, 'the employee sees fewer people than the admin');
  assert.deepEqual(r.body.employees.map(e => e.id), ['d1']);
});
test('viewing as someone, an admin can act as them, with that person\'s permissions', async () => {
  // a change the person may make goes through, saved as them
  const mgr = P('m1', 'Mia', { jobTitle: 'Office Manager', department: 'Front Desk' });
  const eli = P('e1', 'Eli', { managerEmail: 'mia@puredental.com' });
  const docs = {};
  const cosmos = async (c) => {
    if (!c.resId.includes('/colls/approvals')) return undefined;
    if (c.verb === 'GET' && c.resId.endsWith('/colls/approvals')) return { status: 200, body: { Documents: Object.values(docs) } };
    if (c.verb === 'POST') { if (!c.upsert && docs[c.body.id]) return { status: 409, body: {} }; docs[c.body.id] = { ...c.body, _etag: '"1"' }; return { status: 200, body: docs[c.body.id] }; }
    return undefined;
  };
  const ep = loadEndpoint('approvals', { identity: { email: 'hal@puredental.com' }, employees: [hal, mgr, eli], cosmos,
    support: { users: [{ email: 'hal@puredental.com', admin: true }], managers: [], approvers: { timeoffFinal: 'hal@puredental.com' } } });
  const r = await view(ep, 'eli@puredental.com', { method: 'POST', body: { action: 'submit', kind: 'timeoff', payload: { start: '2099-01-06', end: '2099-01-06', hours: 8, type: 'Vacation' } } });
  assert.equal(r.status, 200);
  assert.equal(r.body.record.submittedBy, 'eli@puredental.com');
  // a change the person may not make is refused for that reason, not for viewing as them
  const no = await view(as('hal@puredental.com'), 'dee@puredental.com', { method: 'POST', body: { action: 'update', id: 'd1', patch: { jobTitle: 'Boss' } } });
  assert.equal(no.status, 403);
  assert.doesNotMatch(no.body.error || '', /viewing as/i);
});
test('someone who is not an admin cannot view as another person', async () => {
  assert.equal((await view(as('dee@puredental.com'), 'hal@puredental.com')).status, 403);
});
test('only an active person on the roster can be viewed', async () => {
  for (const who of ['gus@puredental.com', 'nobody@puredental.com']) assert.equal((await view(as('hal@puredental.com'), who)).status, 400, who);
});
test('the screens: a person picker in the view switcher, and the header is sent only while viewing', () => {
  const fs = require('fs'), path = require('path');
  const app = fs.readFileSync(path.join(__dirname, '..', '..', 'app.jsx'), 'utf8');
  assert.match(app, /View as a person/); assert.match(app, /window\.PD_VIEW_AS = email/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', '..', 'request.js'), 'utf8'), /X-View-As/);
});
