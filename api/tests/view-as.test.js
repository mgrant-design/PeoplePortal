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
test('viewing as someone is read-only', async () => {
  const ep = as('hal@puredental.com');
  const r = await view(ep, 'dee@puredental.com', { method: 'POST', body: { action: 'update', id: 'd1', patch: { jobTitle: 'Boss' } } });
  assert.equal(r.status, 403);
  assert.equal(ep.calls.find(c => c.verb === 'POST' && c.resId.endsWith('/roster')), undefined);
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
