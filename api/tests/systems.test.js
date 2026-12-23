/* The daily read of Google, Denticon and Paychex (_shared/systems.js): who is matched, what is
   kept, and who is sent it. */
const test = require('node:test'); const assert = require('node:assert');
const { loadEndpoint } = require('./helpers/endpoint');
const path = require('path');

const p = (id, first, last, dept, title, x) => ({ id, first, last, workEmail: first.toLowerCase() + '@puredental.com', department: dept, jobTitle: title, location: 'Manorville', status: 'Active', ...x });
const PEOPLE = [
  p('h1', 'Hal', 'HR', 'Human Resources', 'HR Generalist'), p('m1', 'Mia', 'Mgr', 'Front Desk', 'Office Manager'),
  p('e1', 'Eli', 'Emp', 'Clinical Team', 'Dental Assistant', { managerEmail: 'mia@puredental.com', personalEmail: 'eli@home.test' }),
  p('d1', 'Dee', 'Doc', 'Clinical Team', 'Dentist', { provider: true, license: 'TYPED-1', managerEmail: 'mia@puredental.com' }),
  p('n1', 'Ann', 'Books', 'Accounting', 'Bookkeeper'), p('s1', 'Sam', 'Same', 'Front Desk', 'Receptionist'), p('s2', 'Sam', 'Same', 'Front Desk', 'Receptionist', { workEmail: 'sam2@puredental.com' }),
];
const USERS = [
  { UserId: 'EEMP', First: 'Eli', Last: 'Emp', Email: 'ELI@home.test', Active: true, LastLogin: '2026-12-20T09:00:00', ProviderId: null },
  { UserId: 'EEMP0', First: 'Eli', Last: 'Emp', Email: 'eli@puredental.com', Active: false, LastLogin: '2024-01-01T09:00:00', ProviderId: null },
  { UserId: 'DDOC', First: 'Dee', Last: 'Doc', Email: '', Active: '1', LastLogin: null, ProviderId: 77 },
  { UserId: 'SSAME', First: 'Sam', Last: 'Same', Email: '', Active: true, LastLogin: '2026-12-01T09:00:00', ProviderId: null },
  { UserId: 'HHR', First: 'Hal', Last: 'Hr', Email: 'someone@else.test', Active: true, LastLogin: '2026-12-01T09:00:00', ProviderId: null },
];
const PROVIDERS = [
  { ProviderId: 77, First: 'D', Last: 'Doc', Email: '', Active: 'Y', Type: 1, Npi: '1234567890', Dea: 'FD1', License: '0555', UserId: '' },
  { ProviderId: 78, First: 'Eli', Last: 'Emp', Email: '', Active: 'Y', Type: 3, Npi: '9999999999', Dea: '', License: '', UserId: '' },
];
const worker = (id, first, last, st, x) => ({ workerId: 'W' + id, employeeId: id, name: { givenName: first, familyName: last }, currentStatus: { statusType: st }, ...x });
const RATES = { W10: [{ rateType: 'HOURLY_RATE', amount: '22.50', effectiveDate: '2025-01-01T00:00:00Z' }, { rateType: 'HOURLY_RATE', amount: '30', effectiveDate: '2999-01-01' }, { rateType: 'HOURLY_RATE', amount: '25', effectiveDate: '2026-02-01T00:00:00Z' }], W11: [{ rateType: 'ANNUAL_SALARY', amount: '180000', effectiveDate: '2026-01-01' }] };

function world({ down = [], refreshedAt = new Date().toISOString(), env = {} } = {}) {
  const stores = { roster: new Map(PEOPLE.map(e => [e.id, { ...e }])), appState: new Map([['roster-support', { id: 'roster-support', type: 'roster-support', users: [], managers: [] }]]), notices: new Map(), accessControl: new Map(), applicants: new Map() };
  const cosmos = async (c) => {
    const m = /colls\/([^/]+)(?:\/docs\/(.+))?$/.exec(c.resId), coll = stores[m[1]] || (stores[m[1]] = new Map());
    if (c.verb === 'GET' && m[2]) return coll.has(m[2]) ? { status: 200, body: coll.get(m[2]) } : { status: 404, body: {} };
    if (c.verb === 'GET') return { status: 200, body: { Documents: [...coll.values()].filter(d => typeof c.partitionKey !== 'string' || (d.toEmail || d.type) === c.partitionKey) } };
    coll.set(c.body.id, JSON.parse(JSON.stringify(c.body))); return { status: 200, body: c.body };
  };
  const asked = [];
  const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
  const fetchStub = async (url) => {
    asked.push(url); const u = String(url);
    if (u.startsWith('https://staff.test')) return down.includes('denticon') ? json({}, 500) : json({ ok: true, refreshedAt, users: USERS, providers: PROVIDERS });
    if (u.endsWith('/token')) return down.includes('paychex') ? json({}, 401) : json({ access_token: 'T' });
    if (u.endsWith('/companies')) return json({ content: [{ companyId: 'C1' }] });
    if (u.includes('/workers?')) return json({ content: [worker('10', 'Eli', 'Emp', 'ACTIVE'), worker('09', 'Eli', 'Emp', 'TERMINATED'), worker('11', 'Dee', 'Doc', 'ACTIVE'), worker('12', 'Sam', 'Same', 'ACTIVE')] });
    const r = /workers\/(\w+)\/compensation\/payrates/.exec(u); return json({ content: (r && RATES[r[1]]) || [] });
  };
  /* one request, as the live site would answer it */
  const as = (who, name) => {
    const ep = loadEndpoint(name, { identity: { email: who.workEmail }, cosmos });
    const ws = require(path.join(__dirname, '..', '_shared', 'workspace.js'));
    ws.configured = () => true;
    ws.listAccounts = async () => { if (down.includes('google')) throw new Error('google · 503'); return [
      { emails: ['eli@puredental.com'], status: 'Active', last: '2026-12-21' }, { emails: ['old@puredental.com', 'mia@puredental.com'], status: 'Suspended', last: '' }]; };
    return ep;
  };
  const job = async (secret = 's9') => {
    Object.assign(process.env, { RETENTION_JOB_SECRET: 's9', DENTICON_STAFF_URL: 'https://staff.test/api/staff?code=x', PAYCHEX_CLIENT_ID: 'a', PAYCHEX_CLIENT_SECRET: 'b', ...env });
    as(PEOPLE[0], 'roster');
    const keep = globalThis.fetch; globalThis.fetch = fetchStub;
    const context = { log: Object.assign(() => {}, { error() {}, warn() {} }), res: null };
    try { await require(path.join(__dirname, '..', 'systems', 'index.js'))(context, { headers: { 'x-retention-secret': secret } }); } finally { globalThis.fetch = keep; }
    return context.res;
  };
  const roster = async (who) => (await as(who, 'roster').call({ method: 'GET' })).body;
  return { stores, job, roster, as, asked, down };
}
const [hal, mia, eli, , ann] = PEOPLE;
const of = (body, id) => body.employees.find(e => e.id === id);

test('only the timer may start the daily read', async () => {
  const w = world(); assert.equal((await w.job('wrong')).status, 401); assert.equal(w.asked.length, 0);
});
test('each person gets their own Google, Denticon and Paychex details', async () => {
  const w = world(), r = await w.job();
  assert.equal(r.status, 200); assert.deepEqual([...r.body.read].sort(), ['denticon', 'google', 'paychex']);
  const b = await w.roster(hal), e = of(b, 'e1').systems;
  assert.deepEqual(e.google, { status: 'Active', last: '2026-12-21' });
  assert.deepEqual(e.denticon, { id: 'EEMP', active: true, last: '2026-12-20' }, 'the login in use, not the old one');
  assert.deepEqual(e.paychex, { id: '10', status: 'Active' });
  assert.deepEqual(of(b, 'm1').systems, { google: { status: 'Suspended', last: '' } }, 'found by an alias');
  assert.deepEqual([...b.systemsRead].sort(), ['denticon', 'google', 'paychex']);
});
test('nobody is guessed at', async () => {
  const w = world(); await w.job(); const b = await w.roster(hal);
  assert.equal(of(b, 's1').systems, undefined); assert.equal(of(b, 's2').systems, undefined, 'two people with one name');
  assert.equal(of(b, 'h1').systems, undefined, 'a login under another email is not matched by name');
});
test('a person listed under the company\'s other address is still them, unless someone has that exact one', () => {
  const { finder } = require('../_shared/systems');
  const ann = { id: 'a', first: 'Ann', last: 'One', workEmail: 'ann@puredental.com' }, bo = { id: 'b', first: 'Bo', last: 'Two', workEmail: 'bo@puredental.com' }, bo2 = { id: 'c', first: 'Bo', last: 'Three', workEmail: 'bo@puredentalimplants.com' };
  const find = finder([ann, bo, bo2]), id = (m) => (find({ emails: [m] }) || {}).id;
  assert.equal(id('Ann@puredentalimplants.com'), 'a'); assert.equal(id('bo@puredentalimplants.com'), 'c'); assert.equal(id('bo@puredental.com'), 'b');
  assert.equal(id('bo@foureversmile.com'), undefined, 'two possible people'); assert.equal(id('ann@example.com'), undefined);
});
test('credentials are filled in for providers, and what is typed stays', async () => {
  const w = world(); await w.job(); const b = await w.roster(hal), d = of(b, 'd1');
  assert.deepEqual([d.npi, d.dea, d.license, d.providerType], ['1234567890', 'FD1', 'TYPED-1', 'Dentist']);
  assert.equal(of(b, 'e1').npi, undefined, 'not a provider');
  assert.equal(w.stores.roster.get('d1').npi, undefined, 'the record itself is not changed');
});
test('a system that fails keeps what it had, and the others are still read', async () => {
  const w = world(); await w.job();
  w.stores.appState.get('systems').done = {}; w.down.push('denticon', 'paychex');
  const r = await w.job(); assert.equal(r.status, 500); assert.equal(r.body.errors, 2);
  const e = of(await w.roster(hal), 'e1').systems; assert.equal(e.denticon.id, 'EEMP'); assert.equal(e.paychex.id, '10');
});
test('systems already read are not read again by a retry, and an old Denticon copy is', async () => {
  const w = world(); await w.job(); w.asked.length = 0; await w.job(); assert.equal(w.asked.length, 0);
  const old = world({ refreshedAt: '2020-01-01T00:00:00Z' }), r = await old.job();
  const late = new Date().getUTCHours() * 60 + new Date().getUTCMinutes() >= 330;
  assert.equal(r.body.again, late);
});
test('a system with no connection saved is passed over', async () => {
  const w = world({ env: { DENTICON_STAFF_URL: '', PAYCHEX_CLIENT_ID: '' } }), r = await w.job();
  assert.equal(r.status, 200); assert.deepEqual(r.body.read, ['google']); assert.deepEqual((await w.roster(hal)).systemsRead, ['google']);
});
test('pay from Paychex goes only to people with pay rights', async () => {
  const w = world(); await w.job();
  const read = async (who, id) => (await w.as(who, 'relations').call({ method: 'GET', query: { empId: id } })).body;
  assert.deepEqual((await read(hal, 'e1')).pay, { amount: '25', type: 'Hourly', since: '2026-02-01' });
  assert.deepEqual((await read(hal, 'd1')).pay, { amount: '180000', type: 'Salary', since: '2026-01-01' });
  assert.equal((await read(mia, 'e1')).pay, undefined);
  for (const who of [hal, mia, eli, ann]) assert.ok(!/180000|paychex-pay|HOURLY/.test(JSON.stringify(await w.roster(who))));
  w.stores.notices.set('pay-e1', { id: 'pay-e1', kind: 'pay', empId: 'e1', toEmail: '~relations:e1', amount: '27', type: 'Hourly', since: '2026-06-01' });
  assert.equal((await read(hal, 'e1')).pay.amount, '27', 'a later pay change made here stands');
});
test('a coworker is not sent anyone else\'s details', async () => {
  const w = world(); await w.job(); const b = await w.roster(eli);
  assert.deepEqual(b.employees.map(e => e.id), ['e1']); assert.ok(!(b.directory || []).some(e => e.systems || e.npi));
});
