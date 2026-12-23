/* Deleting in the Outbox hides a message for everyone and keeps it saved (_shared/messages.js). */
const test = require('node:test'); const assert = require('node:assert');
const { loadEndpoint } = require('./helpers/endpoint');

const p = (id, first, dept, title, x) => ({ id, first, last: 'Test', workEmail: first.toLowerCase() + '@puredental.com', department: dept, jobTitle: title, location: 'Manorville', status: 'Active', ...x });
const ada = p('a1', 'Ada', 'IT', 'Systems'), hal = p('h1', 'Hal', 'Human Resources', 'HR Generalist'), mia = p('m1', 'Mia', 'Front Desk', 'Office Manager');
const eli = p('e1', 'Eli', 'Clinical Team', 'Dental Assistant', { managerEmail: mia.workEmail, mobile: '(631) 555-0111' }), sam = p('s1', 'Sam', 'Clinical Team', 'Dental Assistant', { managerEmail: mia.workEmail, mobile: '(631) 555-0122' });
const E1 = { name: 'Eli Test', email: eli.workEmail, phone: '+16315550111' }, S1 = { name: 'Sam Test', email: sam.workEmail, phone: '+16315550122' }, CAL = { name: 'Cal Cand', email: 'cal@example.com' };
const msg = (id, channel, people, x) => ({ id, kind: 'outbox', toEmail: '~outbox', channel, mode: 'live', outcome: 'sent', at: '2026-12-01T10:00:00.000Z', why: '', people, intended: people.map(q => q.name), sentTo: [], subject: '', body: id, ...x });
const cal = { id: 'c1', office: 'Manorville', name: 'Cal Cand', role: 'Hygienist', stage: 'interview', email: 'cal@example.com', phone: '(631) 555-0133' };

function world(docs) {
  const box = new Map(docs.map(d => [d.id, d]));
  const cosmos = async (c) => {
    if (c.resId.endsWith('/applicants') && c.verb === 'GET') return { status: 200, body: { Documents: [cal] } };
    if (!/\/notices/.test(c.resId)) return undefined;
    const one = /\/docs\/(.+)$/.exec(c.resId);
    if (c.verb === 'GET') return one ? (box.has(one[1]) ? { status: 200, body: box.get(one[1]) } : { status: 404, body: {} }) : { status: 200, body: { Documents: c.partitionKey === '~outbox' ? [...box.values()] : [] } };
    if (c.verb === 'DELETE') { box.delete(one[1]); return { status: 204, body: {} }; }
    box.set(c.body.id, JSON.parse(JSON.stringify(c.body))); return { status: 200, body: c.body };
  };
  const as = (who, name = 'outbox') => loadEndpoint(name, { identity: { email: who.workEmail }, employees: [ada, hal, mia, eli, sam], support: { users: [{ email: ada.workEmail, admin: true }], managers: [{ email: mia.workEmail }] }, cosmos });
  const list = async (who = ada) => (await as(who).call({ method: 'GET' })).body.entries;
  return { box, as, list, del: (body, who = ada) => as(who).call({ method: 'POST', body: { action: 'delete', ...body } }), get: async (id, who = ada) => (await as(who).call({ method: 'GET', query: { id } })).status };
}

test('only an administrator deletes', async () => {
  const w = world([msg('t1', 'text', [E1])]);
  for (const who of [hal, mia, eli]) assert.equal((await w.del({ id: 't1' }, who)).status, 403);
  assert.equal((await w.list()).length, 1);
  assert.equal((await w.del({ id: 'nope' })).status, 404);
});
test('a deleted message is gone for everyone, and stays saved with who deleted it and when', async () => {
  const w = world([msg('t1', 'text', [E1]), msg('t2', 'text', [E1])]);
  assert.equal((await w.del({ id: 't1' })).status, 200);
  for (const who of [ada, hal, mia]) { assert.deepEqual((await w.list(who)).map(e => e.id), ['t2']); assert.equal(await w.get('t1', who), 404); }
  const kept = w.box.get('t1');
  assert.equal(kept.body, 't1'); assert.equal(kept.deleted[0].by, ada.workEmail); assert.equal(kept.deleted[0].byName, 'Ada Test'); assert.ok(Date.parse(kept.deleted[0].at));
  assert.ok(!JSON.stringify(await w.list()).includes('deleted'));
});
test('a text to several people is deleted only under the person it was opened from', async () => {
  const w = world([msg('t1', 'text', [E1, S1])]);
  assert.equal((await w.del({ id: 't1' })).status, 400);
  await w.del({ id: 't1', who: eli.workEmail });
  assert.deepEqual((await w.list())[0].folks.map(f => f.key), [sam.workEmail]);
  await w.del({ id: 't1', who: sam.workEmail });
  assert.deepEqual(await w.list(), []);
});
test('an answer that was there stays, and is deleted on its own; a new one brings the text back', async () => {
  const w = world([msg('t1', 'text', [E1], { replies: [{ sid: 'r1', at: '2026-12-01T11:00:00.000Z', text: 'ok', from: E1.phone }] })]);
  await w.del({ id: 't1' });
  let e = (await w.list())[0]; assert.equal(e.folks[0].gone, true); assert.equal(e.replies.length, 1);
  await w.del({ id: 't1', reply: 'r1' });
  assert.deepEqual(await w.list(), []); assert.equal(w.box.get('t1').replies[0].text, 'ok'); assert.equal(w.box.get('t1').replies[0].deleted.by, ada.workEmail);
  w.box.get('t1').replies.push({ sid: 'r2', at: '2026-12-02T11:00:00.000Z', text: 'wait', from: E1.phone });
  e = (await w.list())[0]; assert.equal(e.folks[0].gone, undefined); assert.deepEqual(e.replies.map(r => r.text), ['wait']);
});
test('an email is deleted with its whole conversation, and a new answer brings all of it back', async () => {
  const inbound = (id) => msg(id, 'email', [CAL], { why: 'Screening email', direction: 'inbound', outcome: 'received', threadId: 'T' });
  const w = world([msg('m1', 'email', [CAL], { why: 'Screening email', threadId: 'T' }), inbound('m2'), msg('m3', 'email', [CAL], { why: 'Interview email', threadId: 'U' })]);
  await w.del({ id: 'm2' });
  assert.deepEqual((await w.list()).map(e => e.id), ['m3']);
  const theirs = async () => (await w.as(hal, 'applicants').call({ method: 'GET', query: { messages: 'c1' } })).body.entries.map(e => e.id).sort();
  assert.deepEqual(await theirs(), ['m3'], 'gone from the applicant\'s messages too');
  w.box.set('m4', inbound('m4'));
  assert.deepEqual((await w.list()).map(e => e.id).sort(), ['m1', 'm2', 'm3', 'm4']); assert.equal(await w.get('m1'), 200);
  assert.deepEqual(await theirs(), ['m1', 'm2', 'm3', 'm4']);
  await w.del({ id: 'm1' }); assert.deepEqual((await w.list()).map(e => e.id), ['m3']);
});
test('a call and a Google Chat post are deleted one at a time, and a later call back brings the call back', async () => {
  const chat = (id) => msg(id, 'chat', [], { space: 'Onboarding', intended: ['Onboarding space'] });
  const w = world([msg('k1', 'call', [E1], { turns: [{ who: 'riley', text: 'Hi' }] }), msg('k2', 'call', [E1]), chat('g1'), chat('g2')]);
  await w.del({ id: 'k1' }); await w.del({ id: 'g1' });
  assert.deepEqual((await w.list()).map(e => e.id).sort(), ['g2', 'k2']);
  w.box.get('k1').turns.push({ who: 'mark', text: 'Call back · Ada' });
  assert.deepEqual((await w.list()).map(e => e.id).sort(), ['g2', 'k1', 'k2']);
});
test('the list knows who is an employee and who is an applicant', async () => {
  const w = world([msg('t1', 'text', [E1]), msg('m1', 'email', [CAL]), msg('m2', 'email', [{ name: 'Una Known', email: 'una@example.com' }])]);
  const by = Object.fromEntries((await w.list()).map(e => [e.id, e.folks[0]]));
  assert.deepEqual([by.t1.staff, by.t1.office, by.t1.to], [true, 'Manorville', E1.phone]);
  assert.deepEqual([by.m1.applicant, by.m1.office, by.m1.to], [true, 'Manorville', 'cal@example.com']);
  assert.deepEqual([by.m2.staff, by.m2.applicant], [undefined, undefined]);
});
