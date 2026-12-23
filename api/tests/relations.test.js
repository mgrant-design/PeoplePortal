const test = require('node:test'); const assert = require('node:assert');
const { loadEndpoint } = require('./helpers/endpoint');

const p = (id, first, last, dept, title, x) => ({ id, first, last, workEmail: first.toLowerCase() + '@puredental.com', department: dept, jobTitle: title, location: 'Manorville', status: 'Active', employmentType: 'Part-time', ...x });
const hal = p('h1', 'Hal', 'HR', 'Human Resources', 'HR Generalist'), mia = p('m1', 'Mia', 'Mgr', 'Front Desk', 'Office Manager'), eli = p('e1', 'Eli', 'Emp', 'Clinical Team', 'Dental Assistant', { managerEmail: 'mia@puredental.com', manager: 'Mia Mgr' });
const lee = p('l1', 'Lee', 'Lead', 'Leadership', 'Regional'), ann = p('n1', 'Ann', 'Books', 'Accounting', 'Bookkeeper'), oz = p('o1', 'Oz', 'Other', 'Clinical Team', 'Dental Assistant'), gus = p('g1', 'Gus', 'Hr', 'Human Resources', 'Benefits');
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(Date.now() + n * 864e5));

/* one small database the endpoints share */
function world({ applicants = [] } = {}) {
  const db = { roster: new Map([hal, mia, eli, lee, ann, oz, gus].map(e => [e.id, { ...e }])), appState: new Map([['roster-support', { id: 'roster-support', type: 'roster-support', users: [], managers: [], offices: [] }]]), notices: new Map(), applicants: new Map(applicants.map(a => [a.id, a])) };
  let failRoster = false;
  const cosmos = async (c) => {
    const m = /colls\/([^/]+)(?:\/docs\/(.+))?$/.exec(c.resId), coll = db[m[1]] || (db[m[1]] = new Map());
    if (c.verb === 'GET' && m[2]) return coll.has(m[2]) ? { status: 200, body: coll.get(m[2]) } : { status: 404, body: {} };
    if (c.verb === 'GET') return { status: 200, body: { Documents: [...coll.values()].filter(d => typeof c.partitionKey !== 'string' || (d.toEmail || d.type) === c.partitionKey) } };
    if (c.verb === 'DELETE') { coll.delete(m[2]); return { status: 204, body: {} }; }
    if (failRoster && m[1] === 'roster') return { status: 500, body: {} };
    coll.set(c.body.id, JSON.parse(JSON.stringify(c.body))); return { status: 200, body: c.body };
  };
  const as = (who, name = 'relations') => loadEndpoint(name, { identity: { email: who.workEmail }, cosmos });
  const post = (who, body) => as(who).call({ method: 'POST', body: { empId: 'e1', action: 'log', ...body } });
  const read = (who, empId = 'e1') => as(who).call({ method: 'GET', query: { empId } });
  /* the calendar reaches the day: the saved transfer is dated today */
  const arrive = () => { const l = db.appState.get('scheduled-transfers'); l.list.forEach(x => { x.on = day(0); db.notices.get(x.id).date = day(0); }); };
  return { db, as, post, read, arrive, fail: (v) => { failRoster = v; }, notices: () => [...db.notices.values()].filter(n => n.kind === 'notice') };
}
const move = (x) => ({ type: 'transfer', date: day(5), title: '', ...x });

test('an event stays on the record, with who logged it taken from their sign-in', async () => {
  const w = world();
  const r = await w.post(mia, { event: { type: 'coaching', date: day(0), title: 'Late', notes: 'Three times', author: 'Someone Else' } });
  assert.equal(r.status, 200);
  const got = (await w.read(hal)).body.events;
  assert.equal(got.length, 1); assert.equal(got[0].title, 'Late'); assert.match(got[0].author, /^Mia Mgr/);
});
test('only the people over someone read or log about them', async () => {
  const w = world();
  for (const who of [eli, oz, ann]) assert.equal((await w.read(who)).status, 403);
  assert.equal((await w.read(mia, 'm1')).status, 403); assert.equal((await w.read(mia, 'o1')).status, 403);
  assert.equal((await w.post(mia, { empId: 'o1', event: { type: 'note', date: day(0), title: 'x' } })).status, 403);
  assert.equal((await w.read(mia)).status, 200);
});
test('a transfer waits for its day, then changes the record and the access that comes with it', async () => {
  const w = world();
  const r = await w.post(hal, { event: move({ moves: { department: 'Human Resources', jobTitle: 'HR Assistant', employmentType: 'Full-time', location: 'Totowa', managerEmail: 'hal@puredental.com' } }) });
  assert.equal(r.status, 200); assert.equal(r.body.event.status, 'scheduled');
  assert.deepEqual(r.body.event.moves.department, { from: 'Clinical Team', to: 'Human Resources' });
  assert.equal(w.db.roster.get('e1').department, 'Clinical Team');
  assert.equal((await w.read(eli, 'o1')).status, 403);
  assert.equal(w.db.roster.get('e1').department, 'Clinical Team');
  w.arrive();
  assert.equal((await w.read(eli, 'o1')).status, 200, 'the first request that day already has the new access');
  const e = w.db.roster.get('e1');
  assert.deepEqual([e.department, e.jobTitle, e.employmentType, e.location, e.managerEmail, e.manager], ['Human Resources', 'HR Assistant', 'Full-time', 'Totowa', 'hal@puredental.com', 'Hal HR']);
  assert.equal((await w.read(hal)).body.events[0].status, 'completed');
  assert.deepEqual(w.db.appState.get('scheduled-transfers').list, []);
});
test('access goes away on the day as well', async () => {
  const w = world();
  await w.post(hal, { empId: 'g1', event: move({ moves: { department: 'Front Desk' } }) });
  assert.equal((await w.read(gus)).status, 200); w.arrive();
  assert.equal((await w.read(gus)).status, 403);
});
test('a date of today or earlier takes effect at once', async () => {
  for (const n of [0, -3]) {
    const w = world(), r = await w.post(hal, { event: move({ date: day(n), moves: { department: 'Front Desk' } }) });
    assert.equal(r.body.event.status, 'completed'); assert.equal(r.body.employee.department, 'Front Desk'); assert.equal(w.db.roster.get('e1').department, 'Front Desk');
  }
});
test('a transfer that could not be saved on its day is tried again, and stops nobody meanwhile', async () => {
  const w = world(); await w.post(hal, { event: move({ moves: { department: 'Front Desk' } }) }); w.arrive();
  w.fail(true); assert.equal((await w.read(hal)).status, 200); assert.equal(w.db.appState.get('scheduled-transfers').list.length, 1);
  w.fail(false); await w.read(hal); assert.equal(w.db.roster.get('e1').department, 'Front Desk');
});
test('HR, leadership and administrators log transfers; a manager does not', async () => {
  const w = world(), ev = move({ moves: { department: 'Front Desk' } });
  assert.equal((await w.post(mia, { event: ev })).status, 403); assert.equal((await w.post(lee, { event: ev })).status, 200);
  assert.equal((await w.post(hal, { event: move({ moves: { department: 'Clinical Team' } }) })).status, 400);
  assert.equal((await w.post(hal, { event: move({ date: '', moves: { department: 'Front Desk' } }) })).status, 400);
  assert.equal((await w.post(hal, { event: move({ moves: { managerEmail: 'eli@puredental.com' } }) })).status, 400);
});
test('pay is seen and changed only with pay rights, never reaches the roster, and Accounting is told', async () => {
  const w = world(), pay = { from: { amount: '$24', type: 'Hourly' }, to: { amount: '26.50', type: 'Hourly' } };
  assert.equal((await w.post(lee, { event: move({ moves: {}, pay }) })).status, 403);
  assert.equal((await w.post(hal, { event: move({ pay: { to: { amount: 'lots' } } }) })).status, 400);
  assert.equal((await w.post(hal, { event: move({ moves: { department: 'Front Desk' }, pay }) })).status, 200);
  const n = w.notices(); assert.deepEqual(n.map(x => x.toEmail), ['ann@puredental.com']); assert.match(n[0].body, /\$24\.00 per hour → \$26\.50 per hour, effective/);
  for (const who of [mia, lee]) { const r = await w.read(who); assert.deepEqual(r.body.events[0].pay, { changed: true }); assert.equal(r.body.pay, undefined); assert.doesNotMatch(JSON.stringify(r.body), /26\.5/); }
  assert.equal((await w.read(hal)).body.pay, null);
  w.arrive(); assert.deepEqual({ ...(await w.read(hal)).body.pay, since: '' }, { amount: '26.5', type: 'Hourly', since: '' });
  assert.doesNotMatch(JSON.stringify([...w.db.roster.values()]), /26\.5/);
  for (const who of [hal, mia, lee, eli]) assert.doesNotMatch(JSON.stringify((await w.as(who, 'roster').call({ method: 'GET' })).body), /26\.5|scheduled-transfers/);
});
test('someone hired through the portal starts from the pay in the offer they signed', async () => {
  const w = world({ applicants: [{ id: 'ap9', office: 'Manorville', offer: { status: 'signed', payType: 'Hourly', pay: '$22' } }] });
  w.db.roster.get('e1').hiredFromApplicantId = 'ap9';
  assert.equal((await w.read(hal)).body.pay.amount, '22');
  const r = await w.post(hal, { event: move({ pay: { from: { amount: '99' }, to: { amount: '23', type: 'Hourly' } } }) });
  assert.deepEqual(r.body.event.pay.from, { amount: '22', type: 'Hourly' });
});
test('a scheduled transfer can be changed or removed, and a completed one cannot', async () => {
  const w = world(), id = (await w.post(hal, { event: move({ moves: { department: 'Front Desk' }, pay: { to: { amount: '30', type: 'Hourly' } } }) })).body.event.id;
  assert.equal((await w.post(mia, { action: 'change', id, event: move({ moves: { department: 'Billing' } }) })).status, 403);
  const kept = await w.post(lee, { action: 'change', id, event: move({ date: day(9), moves: { department: 'Billing' } }) });
  assert.equal(kept.status, 200); assert.deepEqual(kept.body.event.pay, { changed: true });
  assert.equal(w.db.notices.get(id).pay.to.amount, '30'); assert.equal(w.db.appState.get('scheduled-transfers').list[0].on, day(9));
  assert.match(w.notices().at(-1).title, /Pay Change Updated/);
  assert.equal((await w.post(hal, { action: 'remove', id })).status, 200);
  assert.deepEqual((await w.read(hal)).body.events, []); assert.deepEqual(w.db.appState.get('scheduled-transfers').list, []);
  assert.match(w.notices().at(-1).title, /Pay Change Removed/);
  const done = (await w.post(hal, { event: move({ date: day(0), moves: { department: 'Front Desk' } }) })).body.event.id;
  for (const action of ['change', 'remove']) assert.equal((await w.post(hal, { action, id: done, event: move({ moves: { department: 'Billing' } }) })).status, 409);
});
test('an attached file must be one of the kinds that open', async () => {
  const w = world();
  assert.equal((await w.post(hal, { event: { type: 'note', date: day(0), title: 'x', doc: { name: 'run.exe', contentBase64: 'QQ==' } } })).status, 400);
  assert.equal((await w.read(hal)).body.events.length, 0);
});
test('a completed transfer says what the record was on the day, if it was edited while waiting', async () => {
  const w = world(); await w.post(hal, { event: move({ moves: { department: 'Front Desk', managerEmail: 'hal@puredental.com' } }) });
  w.db.roster.get('e1').department = 'Billing'; w.arrive();
  const m = (await w.read(hal)).body.events[0].moves;
  assert.equal(m.department.from, 'Billing'); assert.equal(m.managerEmail.fromName, 'Mia Mgr'); assert.equal(m.managerEmail.toName, 'Hal HR');
});
