const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const { loadEndpoint } = require('./helpers/endpoint');
const R = require('../_shared/access-rules');

const P = (id, first, extra = {}) => ({ id, first, last: first + 'son', workEmail: first.toLowerCase() + '@puredental.com', department: 'Clinical Team', jobTitle: 'Dental Assistant', location: 'Manorville', status: 'Active', ...extra });
const adm = P('a1', 'Adam'), hal = P('h1', 'Hal', { department: 'Human Resources', jobTitle: 'HR Generalist' }), dee = P('d1', 'Dee'), eve = P('e1', 'Eve');
const roster = [adm, hal, dee, eve];
const support = (extra = {}) => ({ users: [{ email: 'adam@puredental.com', admin: true }, { email: 'hal@puredental.com', hr: true }], managers: [], ...extra });
const acc = (p, s) => R.deriveAccessCore({ me: p, perms: (s.users.find(u => u.email === p.workEmail) || {}), hasReports: false, isListedManager: false });
const allowed = (id, p, settings, s = support()) => R.appAllowed(id, acc(p, s), p.workEmail, settings);

/* ---------- the rule ---------- */
test('with nothing set the rule has no opinion, so the screen\'s own rule applies', () => {
  assert.equal(allowed('reports', hal, undefined), null);
  assert.equal(allowed('reports', dee, { apps: {}, seeEverything: [] }), null);
});
test('several roles on one item: any one of them opens it', () => {
  const s = { apps: { reports: { roles: ['hr', 'leadership'] } } };
  assert.equal(allowed('reports', hal, s), true);    // HR
  assert.equal(allowed('reports', dee, s), false);   // neither
  assert.equal(allowed('reports', adm, s), false);   // admin is not on this item's list
});
test('switching an item off closes it to everyone but developers', () => {
  const s = { apps: { reports: { on: false } }, seeEverything: ['hal@puredental.com'] };
  assert.equal(allowed('reports', hal, s), false);
  assert.equal(allowed('reports', dee, s), false);
  const dev = P('x1', 'Mgrant', { workEmail: 'mgrant@puredental.com' });
  assert.equal(allowed('reports', dev, s), true);
});
test('a named person opens the item their role would not', () => {
  const s = { apps: { reports: { people: [{ email: 'dee@puredental.com', by: 'a', at: 'x' }] } } };
  assert.equal(allowed('reports', dee, s), true); assert.equal(allowed('reports', eve, s), false);
  assert.equal(allowed('reports', hal, s), true);   // roles the item had still work
});
test('"sees everything" opens every item, but not one switched off', () => {
  const s = { apps: { offices: { on: false } }, seeEverything: ['dee@puredental.com'] };
  assert.equal(allowed('reports', dee, s), true); assert.equal(allowed('organization', dee, s), true);
  assert.equal(allowed('offices', dee, s), false);
  assert.equal(allowed('reports', eve, s), null);
});
test('a developer previewing another view is held to that view', () => {
  const dev = P('x1', 'Mgrant', { workEmail: 'mgrant@puredental.com' });
  const a = R.deriveAccessCore({ me: dev, perms: {}, hasReports: false, isListedManager: false, viewAs: 'employee' });
  assert.equal(R.appAllowed('reports', a, dev.workEmail, { apps: { reports: { roles: ['hr'] } } }), false);
});
test('every app has a name, a group and default roles that exist', () => {
  assert.equal(new Set(R.APP_IDS).size, R.APP_IDS.length);
  R.APP_REGISTRY.forEach(a => { assert.ok(a.label && a.group && a.roles.length, a.id); a.roles.forEach(r => assert.ok(R.ROLE_IDS.includes(r), a.id + ' ' + r)); });
});

/* ---------- saving ---------- */
const save = (ep, value, previous) => ep.call({ method: 'POST', body: { section: 'appAccess', value, ...(previous !== undefined ? { previous } : {}) } });
const asEp = (email) => loadEndpoint('orgconfig', { identity: { email }, employees: roster, support: support() });
const wrote = (ep) => ep.calls.find(c => c.verb === 'POST' && /appState/i.test(c.resId || '') || c.verb === 'POST');
const written = (ep) => { const c = ep.calls.filter(x => x.verb === 'POST').pop(); return c && c.body; };

test('only an administrator can save, and the saved list records who named each person', async () => {
  assert.equal((await save(asEp('hal@puredental.com'), { apps: {}, seeEverything: [] })).status, 403);
  const ep = asEp('adam@puredental.com');
  const r = await save(ep, { apps: { reports: { roles: ['hr', 'leadership'], people: ['dee@puredental.com'] } }, seeEverything: ['Hal@PureDental.com'] });
  assert.equal(r.status, 200);
  const doc = written(ep).appAccess;
  assert.deepEqual(doc.apps.reports.roles, ['hr', 'leadership']);
  assert.equal(doc.apps.reports.people[0].email, 'dee@puredental.com'); assert.equal(doc.apps.reports.people[0].by, 'adam@puredental.com');
  assert.equal(doc.seeEverything[0].email, 'hal@puredental.com'); assert.ok(doc.seeEverything[0].at);
});
test('an item left as its default is not saved', async () => {
  const ep = asEp('adam@puredental.com');
  await save(ep, { apps: { reports: { on: true, roles: R.APP_REGISTRY.find(a => a.id === 'reports').roles, people: [] } }, seeEverything: [] });
  assert.deepEqual(written(ep).appAccess.apps, {});
});
test('unknown apps, unknown roles and people who are not on the roster are refused', async () => {
  for (const v of [{ apps: { nope: { on: false } } }, { apps: { reports: { roles: ['wizard'] } } }, { apps: {}, seeEverything: ['ghost@puredental.com'] }, { apps: { reports: { people: ['ghost@puredental.com'] } } }]) {
    const ep = asEp('adam@puredental.com'); assert.equal((await save(ep, v)).status, 400, JSON.stringify(v));
  }
});
test('an administrator cannot lock administrators out of this page', async () => {
  assert.equal((await save(asEp('adam@puredental.com'), { apps: { appaccess: { on: false } } })).status, 400);
  assert.equal((await save(asEp('adam@puredental.com'), { apps: { appaccess: { roles: ['hr'] } } })).status, 400);
});

/* ---------- the server holds the line ---------- */
test('an app switched off, or limited to other roles, answers 403', async () => {
  const off = loadEndpoint('reviews', { identity: { email: 'dee@puredental.com' }, employees: roster, support: support({ appAccess: { apps: { reviews: { on: false } } } }) });
  assert.equal((await off.call({ query: { year: '2026' } })).status, 403);
  const limited = loadEndpoint('timeclock', { identity: { email: 'dee@puredental.com' }, employees: roster, support: support({ appAccess: { apps: { timeclock: { roles: ['hr'] } } } }) });
  assert.equal((await limited.call()).status, 403);
  const open = loadEndpoint('reviews', { identity: { email: 'dee@puredental.com' }, employees: roster, support: support() });
  assert.notEqual((await open.call({ query: { year: '2026' } })).status, 403);
});

/* ---------- the screens ---------- */
test('the menu and the page use the same rule, and the Admin page is listed', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', '..', 'app.jsx'), 'utf8');
  assert.match(app, /PD_ACCESS_RULES\.appAllowed/); assert.match(app, /showNav\(n\)/);
  assert.match(app, /id: 'appaccess'/); assert.match(app, /<AppAccessPage/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', '..', 'orgconfig.jsx'), 'utf8'), /'skills', 'appAccess'\]/);
});
