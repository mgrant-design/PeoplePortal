/* The Learning library: saved between sessions, who owes what by when, and the reminders. */
const test = require('node:test'); const assert = require('node:assert');
const path = require('path');
const { loadEndpoint } = require('./helpers/endpoint');
const SHARED = path.join(__dirname, '..', '_shared');

const P = (id, first, more = {}) => ({ id, first, last: 'Test', workEmail: `${first.toLowerCase()}@puredental.com`, status: 'Active', department: 'Clinical', jobTitle: 'Assistant', startDate: '2020-01-06', ...more });
const hr = P('h1', 'Hana', { department: 'Human Resources', jobTitle: 'HR' });
const boss = P('m1', 'Mo', { jobTitle: 'Office Manager', department: 'Front Desk' });
const eli = P('e1', 'Eli', { managerEmail: 'mo@puredental.com' });
const oz = P('o1', 'Oz', { department: 'Front Desk' });
const STAFF = [hr, boss, eli, oz];

/* one database and one file store, shared by every session opened on it */
function portal(staff = STAFF) {
  const docs = new Map(), files = {}, staged = {}; let n = 0;
  const cosmos = (c) => {
    if (!c.resId.includes('/colls/notices')) return undefined;
    const key = (id) => c.partitionKey + '|' + id;
    if (c.verb === 'GET' && /\/docs\//.test(c.resId)) { const d = docs.get(key(c.resId.split('/docs/')[1])); return d ? { status: 200, body: d } : { status: 404, body: {} }; }
    if (c.verb === 'GET') return { status: 200, body: { Documents: [...docs].filter(([k]) => c.partitionKey === undefined || k.startsWith(c.partitionKey + '|')).map(([, d]) => d) } };
    if (c.verb === 'POST') {
      const had = docs.get(key(c.body.id));
      if (had && !c.upsert) return { status: 409, body: {} };
      if (c.ifMatch && had && had._etag !== c.ifMatch) return { status: 412, body: {} };
      const d = { ...JSON.parse(JSON.stringify(c.body)), _etag: 'e' + (++n) }; docs.set(key(d.id), d); return { status: 200, body: d };
    }
  };
  const containerClient = (name) => ({
    async createIfNotExists() {},
    getBlockBlobClient: (p) => ({
      async exists() { return !!files[p]; },
      async stageBlock(id, buf) { (staged[p] = staged[p] || {})[id] = Buffer.from(buf); },
      async commitBlockList(ids, o) { files[p] = { container: name, type: o.blobHTTPHeaders.blobContentType, buf: Buffer.concat(ids.map(i => { if (!staged[p] || !staged[p][i]) throw new Error('missing block'); return staged[p][i]; })) }; },
      async getProperties() { if (!files[p]) throw new Error('BlobNotFound'); return { contentLength: files[p].buf.length }; },
      async deleteIfExists() { delete files[p]; },
    }),
  });
  /* a fresh session each time: server code reloaded, nothing kept but what was stored */
  const session = (who, endpoint = 'learning') => {
    const ep = loadEndpoint(endpoint, { identity: who && { email: who.workEmail }, employees: staff, cosmos });
    const blobs = require(path.join(SHARED, 'blobs.js')); blobs.containerClient = containerClient;
    blobs.readLink = async (c, owner, p) => (files[p] && p.startsWith(owner + '/') ? 'https://files.test/' + p : '');
    const sent = []; require(path.join(SHARED, 'email.js')).sendEmail = async (m) => { sent.push(m); return { sent: true }; };
    return { ...ep, sent, get: async () => (await ep.call()).body, post: (body) => ep.call({ method: 'POST', body }) };
  };
  const notices = (who) => [...docs.values()].filter(d => d.kind === 'notice' && d.toEmail === who.workEmail);
  return { session, files, docs, notices };
}
const url = (more = {}) => ({ title: 'OSHA', category: 'Compliance', format: 'url', url: 'https://example.com/osha', rules: [], ...more });
const rule = (type, more = {}) => ({ who: { type }, repeat: 'once', due: { days: 30 }, reminders: [7, 1], ...more });
const learning = () => { loadEndpoint('learning', {}); return require(path.join(SHARED, 'learning.js')); };

async function upload(s, filename, buf, id) {
  const start = await s.post({ action: 'uploadStart', id, filename, size: buf.length });
  if (start.status !== 200) return start;
  const size = 4 * 1024 * 1024, count = Math.ceil(buf.length / size);
  for (let i = 0; i < count; i++) assert.equal((await s.post({ action: 'uploadChunk', blobPath: start.body.blobPath, index: i, contentBase64: buf.subarray(i * size, (i + 1) * size).toString('base64') })).status, 200);
  assert.equal((await s.post({ action: 'uploadFinish', blobPath: start.body.blobPath, count })).status, 200);
  return start;
}

/* ---- saved ---- */
test('an uploaded training, with its file, is there in a later session and for somebody else', async () => {
  const p = portal(), deck = Buffer.alloc(9 * 1024 * 1024, 7), s = p.session(hr);
  const up = await upload(s, 'Harassment 2026 (final).pptx', deck);
  const saved = await s.post({ action: 'save', training: { ...url(), id: up.body.id, format: 'powerpoint', url: '', title: 'Harassment', file: { name: 'Harassment 2026 (final).pptx', blobPath: up.body.blobPath } } });
  assert.equal(saved.status, 200);
  const later = await p.session(oz).get();
  assert.deepEqual(later.trainings.map(t => [t.title, t.file.name, t.file.size]), [['Harassment', 'Harassment 2026 (final).pptx', deck.length]]);
  const open = await p.session(oz).post({ action: 'open', id: saved.body.id });
  assert.equal(open.body.url, 'https://files.test/' + up.body.blobPath);
  assert.ok(p.files[up.body.blobPath].buf.equals(deck), 'every piece, in order');
});
test('a training is not saved when its file never reached storage', async () => {
  const p = portal(), s = p.session(hr), start = await s.post({ action: 'uploadStart', filename: 'a.pdf', size: 10 });
  const r = await s.post({ action: 'save', training: { ...url(), id: start.body.id, format: 'document', url: '', file: { name: 'a.pdf', blobPath: start.body.blobPath } } });
  assert.equal(r.status, 400); assert.match(r.body.error, /did not finish uploading/);
  assert.equal((await p.session(hr).get()).trainings.length, 0);
});
test('each format takes its own files or link, and nothing else', async () => {
  const p = portal(), s = p.session(hr), save = (t) => s.post({ action: 'save', training: { ...url(), ...t } });
  for (const [format, link] of [['slides', 'https://docs.google.com/presentation/d/x/edit'], ['video', 'https://youtu.be/x'], ['powerpoint', 'https://x.sharepoint.com/a'], ['document', 'https://docs.google.com/document/d/x'], ['url', 'https://example.com']]) assert.equal((await save({ format, url: link })).status, 200, format);
  assert.equal((await save({ format: 'slides', url: 'https://example.com' })).status, 400);
  assert.equal((await save({ url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await s.post({ action: 'uploadStart', filename: 'a.html', size: 5 })).status, 400);
  const up = await upload(s, 'a.pdf', Buffer.from('pdf'));
  assert.equal((await save({ id: up.body.id, format: 'video', url: '', file: { name: 'a.pdf', blobPath: up.body.blobPath } })).status, 400);
});
test('completions and orientation checkmarks are kept, and a second click adds nothing', async () => {
  const p = portal(), id = (await p.session(hr).post({ action: 'save', training: url({ rules: [rule('everyone')] }) })).body.id;
  await p.session(eli).post({ action: 'complete', id }); await p.session(eli).post({ action: 'complete', id });
  await p.session(eli).post({ action: 'orient', which: 'clinical', item: '0-1', done: true });
  const mine = await p.session(eli).get();
  assert.equal(mine.trainings[0].mine.state, 'done'); assert.deepEqual(Object.keys(mine.orient.clinical), ['0-1']);
  assert.equal(p.docs.get('~learning-people|lp-e1').completions.length, 1);
  assert.equal((await p.session(oz).get()).trainings[0].mine.state, 'todo');
});
test('removing a training takes it out of the library and keeps the record of who finished it', async () => {
  const p = portal(), id = (await p.session(hr).post({ action: 'save', training: url() })).body.id;
  await p.session(eli).post({ action: 'complete', id });
  assert.equal((await p.session(hr).post({ action: 'remove', id })).status, 200);
  assert.equal((await p.session(hr).get()).trainings.length, 0);
  assert.equal(p.docs.get('~learning-people|lp-e1').completions[0].title, 'OSHA');
});

/* ---- who may do what ---- */
test('staff cannot change the library, and see neither assignments nor other people', async () => {
  const p = portal(), id = (await p.session(hr).post({ action: 'save', training: url({ rules: [rule('people', { who: { type: 'people', people: [{ id: 'e1' }] } })] }) })).body.id;
  for (const body of [{ action: 'save', training: url() }, { action: 'remove', id }, { action: 'uploadStart', filename: 'a.pdf', size: 1 }]) assert.equal((await p.session(oz).post(body)).status, 403);
  const seen = await p.session(oz).get();
  assert.equal(JSON.stringify(seen).includes('"e1"'), false);
  assert.deepEqual([seen.people, seen.trainings[0].rules, seen.trainings[0].progress], [[], undefined, undefined]);
});
test('a manager assigns only their own team, by name, and leaves company assignments as they are', async () => {
  const p = portal(), id = (await p.session(hr).post({ action: 'save', training: url({ rules: [rule('everyone'), rule('people', { who: { type: 'people', people: [{ id: 'o1' }] } })] }) })).body.id;
  const s = p.session(boss), save = (rules) => s.post({ action: 'save', training: { id, title: 'Renamed', rules } });
  const people = (id2) => rule('people', { who: { type: 'people', people: [{ id: id2 }] } });
  assert.equal((await save([people('o1')])).status, 403);
  assert.equal((await save([rule('everyone')])).status, 403);
  assert.equal((await save([people('e1')])).status, 200);
  const t = (await p.session(hr).get()).trainings[0];
  assert.equal(t.title, 'OSHA'); assert.equal(t.rules.length, 3);
  const mine = (await p.session(boss).get()).trainings[0];
  assert.equal(JSON.stringify(mine).includes('"o1"'), false, 'who else was asked by name stays private');
  assert.deepEqual(mine.rules.map(r => [r.who.type, r.locked]), [['everyone', true], ['people', false]]);
});
test('a managers-only training is hidden from staff until it is assigned to them', async () => {
  const p = portal(), id = (await p.session(hr).post({ action: 'save', training: url({ managersOnly: true }) })).body.id;
  assert.equal((await p.session(eli).get()).trainings.length, 0);
  assert.equal((await p.session(eli).post({ action: 'open', id })).status, 404);
  await p.session(hr).post({ action: 'save', training: { ...url({ managersOnly: true }), id, rules: [rule('people', { who: { type: 'people', people: [{ id: 'e1' }] } })] } });
  assert.equal((await p.session(eli).get()).trainings.length, 1);
  assert.equal((await p.session(oz).get()).trainings.length, 0);
});

/* ---- who owes what by when ---- */
const at = (d) => d + 'T17:00:00.000Z';
const NEVER = () => false;
test('one training is a one-time task for new hires and a yearly one for everybody', () => {
  const L = learning();
  const t = { id: 'tr-x', rules: [
    { id: 'a', who: { type: 'newhires' }, repeat: 'once', due: { days: 14 }, reminders: [], from: '2027-01-01', at: at('2027-01-01') },
    { id: 'b', who: { type: 'everyone' }, repeat: 'yearly', due: { days: 60 }, reminders: [], from: '2027-01-01', at: at('2027-01-01') }] };
  const fresh = P('n1', 'New', { startDate: '2027-03-01' }), get = (e, done, today) => { const s = L.stand(t, e, done, today, NEVER); return [s.state, s.due || s.next]; };
  assert.deepEqual(get(fresh, [], '2027-03-02'), ['todo', '2027-03-15']);
  assert.deepEqual(get(eli, [], '2027-01-02'), ['todo', '2027-03-02']);
  assert.deepEqual(get(fresh, [at('2027-03-10')], '2027-03-20'), ['done', '2028-03-10']);
  assert.deepEqual(get(fresh, [at('2027-03-10')], '2028-02-20'), ['todo', '2028-03-10']);
  assert.deepEqual(get(fresh, [at('2027-03-10')], '2028-03-11'), ['overdue', '2028-03-10']);
});
test('a yearly date: done early counts, a missed year stays overdue, and one late completion clears it', () => {
  const L = learning(), r = { who: { type: 'everyone' }, repeat: 'yearly', due: { date: '2027-01-15' }, reminders: [], from: '2026-12-01' };
  const get = (done, today) => { const s = L.standOne(r, eli, done.map(at), today, NEVER); return [s.state, s.due || s.next]; };
  assert.deepEqual(get([], '2026-12-02'), ['todo', '2027-01-15']);
  assert.deepEqual(get(['2026-12-10'], '2026-12-20'), ['done', '2028-01-15']);
  assert.deepEqual(get([], '2027-06-01'), ['overdue', '2027-01-15']);
  assert.deepEqual(get(['2027-02-01'], '2027-02-02'), ['done', '2028-01-15']);
  assert.deepEqual(get(['2027-02-01'], '2028-01-10'), ['todo', '2028-01-15']);
  assert.deepEqual(get(['2027-12-20'], '2027-12-21'), ['done', '2029-01-15']);
});
test('someone asked by name must do it again, even if they finished it before', () => {
  const L = learning(), r = { who: { type: 'people', people: [{ id: 'e1', at: at('2027-05-01') }] }, repeat: 'once', due: { days: 7 }, reminders: [], from: '2027-01-01' };
  assert.deepEqual([L.standOne(r, eli, [at('2027-02-01')], '2027-05-02', NEVER)].map(s => [s.state, s.due])[0], ['todo', '2027-05-08']);
  assert.equal(L.standOne(r, eli, [at('2027-05-03')], '2027-05-04', NEVER).state, 'done');
  assert.equal(L.standOne(r, oz, [], '2027-05-04', NEVER), null);
});
test('departments and managers', () => {
  const L = learning(), base = { repeat: 'once', due: { date: '2027-05-01' }, reminders: [], from: '2027-01-01' };
  const d = { ...base, who: { type: 'departments', departments: ['Front Desk'] } }, m = { ...base, who: { type: 'managers' } };
  assert.deepEqual(STAFF.filter(e => L.standOne(d, e, [], '2027-02-01', NEVER)).map(e => e.id), ['m1', 'o1']);
  assert.deepEqual(STAFF.filter(e => L.standOne(m, e, [], '2027-02-01', e2 => e2.id === 'm1')).map(e => e.id), ['m1']);
  assert.equal(L.standOne(d, { ...oz, startDate: '2027-06-01' }, [], '2027-06-02', NEVER), null, 'joined after the date');
});

/* ---- reminders ---- */
test('each person hears once when it is theirs, then once per reminder, and not after finishing', async () => {
  const p = portal();
  const id = (await p.session(hr).post({ action: 'save', training: url({ rules: [rule('people', { who: { type: 'people', people: [{ id: 'e1' }, { id: 'o1' }] } })] }) })).body.id;
  assert.equal(p.notices(eli).length, 1); assert.match(p.notices(eli)[0].title, /^New training: OSHA/);
  assert.equal(p.notices(hr).length, 0);
  const run = async (days) => { const s = p.session(null, 'learningreminders'), L = require(path.join(SHARED, 'learning.js')); const c = { log: { warn() {}, error() {} }, bindings: {} };
    const r = await L.remind(c, { list: await L.trainings(), roster: STAFF, isManager: NEVER, now: Date.now() + days * 86400000 }); assert.deepEqual(r.errors, []); return s.sent.map(m => m.to).sort(); };
  assert.deepEqual(await run(1), []);
  assert.deepEqual(await run(23), ['eli@puredental.com', 'oz@puredental.com']);
  assert.deepEqual(await run(23), [], 'the same day again');
  assert.deepEqual(await run(24), []);
  await p.session(oz).post({ action: 'complete', id });
  assert.deepEqual(await run(30), ['eli@puredental.com'], 'the day the job missed is caught up with one reminder');
  assert.deepEqual(await run(45), [], 'nothing goes out after the due date');
});
test('nobody on leave, gone, or a test person is reminded', async () => {
  const staff = [hr, P('a', 'Leave', { status: 'On Leave' }), P('b', 'Gone', { status: 'Terminated' }), P('c', 'Pretend', { test: true })], p = portal(staff);
  await p.session(hr).post({ action: 'save', training: url({ rules: [rule('everyone')] }) });
  assert.deepEqual(staff.map(e => p.notices(e).length), [1, 0, 0, 0]);
});
test('the daily job needs its secret', async () => {
  const p = portal(), s = p.session(null, 'learningreminders');
  delete process.env.RETENTION_JOB_SECRET;
  assert.equal((await s.call({ method: 'POST', headers: { 'x-retention-secret': '' } })).status, 401);
  process.env.RETENTION_JOB_SECRET = 'right';
  try {
    assert.equal((await s.call({ method: 'POST', headers: { 'x-retention-secret': 'wrong' } })).status, 401);
    assert.equal((await s.call({ method: 'POST', headers: { 'x-retention-secret': 'right' } })).status, 200);
  } finally { delete process.env.RETENTION_JOB_SECRET; }
});
