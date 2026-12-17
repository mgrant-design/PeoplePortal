/* Time off that asks for coverage: the shifts are offered to coworkers only once the time off
   is approved, and the person who asked sees where each coverage request stands in Sent. */
const test = require('node:test'); const assert = require('node:assert');
const { loadEndpoint } = require('./helpers/endpoint');

const P = (id, first, extra = {}) => ({ id, first, last: first + 'son', workEmail: first.toLowerCase() + '@puredental.com', department: 'Clinical Team', jobTitle: 'Dental Assistant', location: 'Manorville', status: 'Active', ...extra });
const mia = P('m1', 'Mia', { department: 'Front Desk', jobTitle: 'Office Manager' });
const amy = P('a1', 'Amy', { department: 'Human Resources', jobTitle: 'HR Director' });
const eli = P('e1', 'Eli', { managerEmail: 'mia@puredental.com' });
const pat = P('p1', 'Pat', { managerEmail: 'mia@puredental.com' });
const employees = [mia, amy, eli, pat];
const support = { users: [], managers: [], offices: [{ name: 'Manorville' }], approvers: { timeoffFinal: 'amy@puredental.com' } };
const WEEK = '2099-01-05';   // far ahead, so the shifts are never in the past
const shift = (id, empId, date, extra = {}) => ({ id, empId, date, start: '08:00', end: '16:00', pub: true, ...extra });

function world(shifts) {
  const store = { approvals: {}, schedules: { [`${WEEK}__Manorville`]: { id: `${WEEK}__Manorville`, office: 'Manorville', weekKey: WEEK, published: true, shifts, _etag: '"w1"' } } };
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
      if (!c.upsert && cur) return { status: 409, body: {} };
      coll[c.body.id] = { ...c.body, _etag: '"v' + (++v) + '"' }; return { status: 200, body: coll[c.body.id] };
    }
    return undefined;
  };
  const ep = (who) => loadEndpoint('approvals', { identity: { email: who.workEmail }, employees, support, cosmos });
  const submit = (who, kind, payload) => ep(who).call({ method: 'POST', body: { action: 'submit', kind, payload } });
  const decide = (who, id, extra = {}) => ep(who).call({ method: 'POST', body: { action: 'decide', id, decision: 'approve', ...extra } });
  const mine = async (who) => (await ep(who).call({ method: 'GET' })).body.mine;
  const week = () => store.schedules[`${WEEK}__Manorville`];
  const cancel = (who, id) => ep(who).call({ method: 'POST', body: { action: 'cancel', id } });
  return { store, submit, decide, mine, week, cancel };
}
const at = (shiftId) => ({ office: 'Manorville', weekKey: WEEK, shiftId });
const TO = (extra = {}) => ({ start: '2099-01-06', end: '2099-01-07', hours: 16, hoursPerDay: 8, type: 'Vacation', reason: '', coverShifts: [at('s1'), at('s2')], ...extra });

test('time off goes to the balance check first, who chooses paid or unpaid, then the manager', async () => {
  const w = world([shift('s1', 'e1', '2099-01-06'), shift('s2', 'e1', '2099-01-07')]);
  const sub = await w.submit(eli, 'timeoff', TO());
  assert.equal(sub.status, 200);
  assert.deepEqual(sub.body.record.steps.map(s => s.who), [['amy@puredental.com'], ['mia@puredental.com']]);
  assert.deepEqual(sub.body.record.steps[0].options, ['paid', 'unpaid']);
  assert.deepEqual(sub.body.record.payload.coverShifts, [at('s1'), at('s2')]);
  assert.equal(sub.body.record.payload.hoursPerDay, 8);
});
test('the shifts are offered only once the time off is fully approved', async () => {
  const w = world([shift('s1', 'e1', '2099-01-06'), shift('s2', 'e1', '2099-01-07')]);
  const id = (await w.submit(eli, 'timeoff', TO())).body.record.id;
  await w.decide(amy, id, { option: 'paid' });
  assert.ok(w.week().shifts.every(s => !s.offered));   // still waiting on the manager
  const r = await w.decide(mia, id);
  assert.equal(r.status, 200);
  assert.ok(w.week().shifts.every(s => s.offered && s.offeredBy === 'e1'));
  const offers = Object.values(w.store.approvals).filter(x => x.kind === 'swapOffer');
  assert.equal(offers.length, 2);
  assert.ok(offers.every(o => o.status === 'approved' && o.submittedBy === 'eli@puredental.com' && o.payload.forTimeOff === id));
});
test('denied time off offers nothing', async () => {
  const w = world([shift('s1', 'e1', '2099-01-06'), shift('s2', 'e1', '2099-01-07')]);
  const id = (await w.submit(eli, 'timeoff', TO())).body.record.id;
  await w.decide(amy, id, { option: 'paid' });
  await w.decide(mia, id, { decision: 'deny' });
  assert.ok(w.week().shifts.every(s => !s.offered));
  assert.equal(Object.values(w.store.approvals).filter(x => x.kind === 'swapOffer').length, 0);
});
test('coverage can be asked only for the sender\'s own shifts on the days asked off', async () => {
  const w = world([shift('s1', 'e1', '2099-01-06'), shift('s2', 'p1', '2099-01-07'), shift('s3', 'e1', '2099-01-09')]);
  assert.equal((await w.submit(eli, 'timeoff', TO({ coverShifts: [at('s2')] }))).status, 403);
  assert.equal((await w.submit(eli, 'timeoff', TO({ coverShifts: [at('s3')] }))).status, 400);
  assert.equal((await w.submit(eli, 'timeoff', TO({ coverShifts: [at('nope')] }))).status, 404);
  assert.equal((await w.submit(eli, 'timeoff', TO({ coverShifts: [at('s1')] }))).status, 200);
});
test('Sent shows where a coverage request stands: open, claimed, then covered', async () => {
  const w = world([shift('s1', 'e1', '2099-01-06')]);
  const id = (await w.submit(eli, 'timeoff', TO({ end: '2099-01-06', hours: 8, coverShifts: [at('s1')] }))).body.record.id;
  await w.decide(amy, id, { option: 'paid' });
  await w.decide(mia, id);
  const stage = async () => (await w.mine(eli)).find(r => r.kind === 'swapOffer');
  assert.equal((await stage()).stage, 'open');
  const claim = (await w.submit(pat, 'swapAccept', at('s1'))).body.record.id;
  const claimed = await stage();
  assert.equal(claimed.stage, 'claimed'); assert.equal(claimed.claimedName, 'Pat Patson');
  await w.decide(mia, claim);
  const covered = await stage();
  assert.equal(covered.stage, 'covered'); assert.equal(covered.claimedName, 'Pat Patson');
});

test('one request per day: a day already asked off cannot be asked again until that request is cancelled', async () => {
  const w = world([shift('s1', 'e1', '2099-01-06')]);
  const one = { start: '2099-01-06', end: '2099-01-06', hours: 8, type: 'Vacation' };
  const first = await w.submit(eli, 'timeoff', one);
  assert.equal(first.status, 200);
  const again = await w.submit(eli, 'timeoff', one);
  assert.equal(again.status, 409); assert.match(again.body.error, /already asked for time off/);
  // a range that takes in that day is refused too
  assert.equal((await w.submit(eli, 'timeoff', { start: '2099-01-05', end: '2099-01-07', hours: 24, type: 'Vacation' })).status, 409);
  // another person's request for the same day is theirs
  assert.equal((await w.submit(pat, 'timeoff', one)).status, 200);
  // once cancelled, the day can be asked again
  assert.equal((await w.cancel(eli, first.body.record.id)).status, 200);
  assert.equal((await w.submit(eli, 'timeoff', one)).status, 200);
});
test('the same request sent twice in the same moment is saved once', async () => {
  const w = world([shift('s1', 'e1', '2099-01-06')]);
  const one = { start: '2099-01-06', end: '2099-01-06', hours: 8, type: 'Vacation' };
  const [a, b] = await Promise.all([w.submit(eli, 'timeoff', one), w.submit(eli, 'timeoff', one)]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.equal(Object.values(w.store.approvals).filter(r => r.kind === 'timeoff').length, 1);
});
