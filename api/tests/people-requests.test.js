/* rejecting with a choice, Do Not Hire, interview questions, deleting applicants, adding someone straight to
   onboarding, Manager Setup, photo and bio, and the offboarding checklist */
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const { loadEndpoint, installStubs, makeContext } = require('./helpers/endpoint');
const API = path.join(__dirname, '..');
const P = (id, first, last, x) => ({ id, first, last, workEmail: `${first}.${last}@puredental.com`.toLowerCase(), status: 'Active', location: 'Manorville', ...x });
const hal = P('h1', 'Hal', 'Reed', { department: 'Human Resources', jobTitle: 'HR Generalist' }), ada = P('a1', 'Ada', 'Admin', { department: 'IT', jobTitle: 'Systems' });
const mia = P('m1', 'Mia', 'Torres', { department: 'Front Desk', jobTitle: 'Office Manager', managerEmail: 'hal.reed@puredental.com' }), ned = P('n9', 'Ned', 'Far', { jobTitle: 'Office Manager', location: 'Islandia' });
const eli = P('e1', 'Eli', 'Stone', { jobTitle: 'Dental Assistant', department: 'Clinical Team', managerEmail: 'mia.torres@puredental.com', personalEmail: 'eli@example.com', mobile: '(631) 555-0101' });
const tom = P('t1', 'Tom', 'Gone', { status: 'Terminated', personalEmail: 'tom@example.com', mobile: '(631) 555-0109', doNotHire: 'Yes' });
const support = { users: [{ email: 'ada.admin@puredental.com', admin: true }], managers: [], offices: [{ name: 'Manorville', state: 'NY' }], approvers: { offer: ['hal.reed@puredental.com'], offboarding: ['hal.reed@puredental.com'], timeoffFinal: '' } };

/* everything kept in memory, shared by every endpoint of one test */
function world({ applicants = [], roster = [hal, ada, mia, ned, eli, tom], runs = [] } = {}) {
  let n = 0; const T = { roster: {}, applicants: {}, appState: {}, approvals: {}, notices: {} }, files = {}, mails = [];
  const put = (k, d) => { T[k][d.id] = { ...d, _etag: `"${++n}"` }; return T[k][d.id]; };
  roster.forEach(d => put('roster', d)); applicants.forEach(d => put('applicants', d)); runs.forEach(d => put('appState', d)); put('appState', { id: 'roster-support', type: 'roster-support', ...support });
  const cosmos = async (c) => {
    const m = /\/colls\/([^/]+)(?:\/docs\/(.+))?/.exec(c.resId), k = m[1]; if (!T[k]) return undefined;
    if (c.verb === 'GET') return m[2] ? (T[k][m[2]] ? { status: 200, body: T[k][m[2]] } : { status: 404, body: {} }) : { status: 200, body: { Documents: Object.values(T[k]).filter(d => (c.partitionKey === 'onboarding-run' ? d.type === 'onboarding-run' : k !== 'notices' || !c.partitionKey || d.toEmail === c.partitionKey)) } };
    if (c.verb === 'DELETE') { delete T[k][m[2]]; return { status: 204, body: {} }; }
    const had = T[k][c.body.id];
    if (c.upsert === false && had) return { status: 409, body: {} };
    if (c.ifMatch && had && had._etag !== c.ifMatch) return { status: 412, body: {} };
    return { status: 201, body: put(k, c.body) };
  };
  const patch = () => {
    const blobs = require(path.join(API, '_shared', 'blobs.js')), gone = () => Object.assign(new Error('BlobNotFound'), { statusCode: 404 });
    blobs.containerClient = (box) => ({ createIfNotExists: async () => {}, async *listBlobsFlat({ prefix = '' } = {}) { for (const f of Object.keys(files)) if (f.startsWith(`${box}/${prefix}`)) yield { name: f.slice(box.length + 1) }; },
      getBlockBlobClient: (p) => { const f = `${box}/${p}`; return { deleteIfExists: async () => { delete files[f]; }, upload: async (d) => { files[f] = Buffer.from(d); }, uploadData: async (d) => { files[f] = Buffer.from(d); }, downloadToBuffer: async () => { if (!files[f]) throw gone(); return files[f]; }, generateSasUrl: async () => 'https://files.test/' + f }; } });
    require(path.join(API, '_shared', 'outbound.js')).sendEmail = async (m) => { mails.push(m); return { sent: true }; };
  };
  const as = (who, name) => async (req) => { const ep = loadEndpoint(name, { identity: { email: who.workEmail }, support, cosmos }); patch(); return ep.call({ query: {}, ...req }); };
  const post = (who, name, body) => as(who, name)({ method: 'POST', body }), get = (who, name, query = {}) => as(who, name)({ method: 'GET', query });
  const open = async (req) => { installStubs({ support, cosmos }); patch(); const ctx = makeContext(); await require(path.join(API, 'meet', 'index.js'))(ctx, { headers: {}, query: {}, ...req }); return { status: ctx.res.status, body: JSON.parse(ctx.res.body) }; };
  return { T, files, mails, post, get, open };
}
const app = (x = {}) => ({ id: 'c1', office: 'Manorville', name: 'Cal Cand', first: 'Cal', last: 'Cand', email: 'cal@example.com', phone: '(631) 555-0123', role: 'Hygienist', stage: 'applied', at: 'review', feedback: [], requestedByEmail: mia.workEmail, ...x });
const reject = (outcome, more = {}) => ({ ...app(), rejected: true, rejectedAt: Date.UTC(2026, 11, 3, 17), rejectedFrom: 'applied', outcome, _tellThem: true, ...more });

/* ---- rejecting ---- */
test('rejecting someone as not a fit or saving them emails them once; Do Not Hire never does', async () => {
  for (const [outcome, sent] of [['fit', 1], ['later', 1], ['never', 0]]) {
    const w = world({ applicants: [app()] }), r = await w.post(mia, 'applicants', reject(outcome));
    assert.equal(r.status, 200); assert.equal(w.mails.length, sent, outcome); assert.equal(w.T.applicants.c1.outcome, outcome); assert.equal('_tellThem' in w.T.applicants.c1, false);
    if (sent) { assert.equal(w.mails[0].to, 'cal@example.com'); assert.match(w.mails[0].html, /not a match at this time, but we will keep your resume on file/); }
    await w.post(mia, 'applicants', { ...w.T.applicants.c1, outcome: 'fit', _tellThem: true });
    assert.equal(w.mails.length, Math.max(sent, 1), 'a second save does not send it again');
  }
});
test('nobody is emailed when the box is not ticked, and a browser cannot claim the email went', async () => {
  const w = world({ applicants: [app()] });
  await w.post(mia, 'applicants', reject('fit', { _tellThem: undefined, goodbye: { at: 1 } }));
  assert.equal(w.mails.length, 0); assert.equal(w.T.applicants.c1.goodbye, undefined);
});
test('someone saved for the future can be added again; someone on the Do Not Hire list cannot, whether they applied or worked here', async () => {
  const again = { ...app(), id: 'c2' };
  assert.equal((await world({ applicants: [{ ...reject('later'), _tellThem: undefined }] }).post(mia, 'applicants', again)).status, 200);
  const r = await world({ applicants: [reject('never')] }).post(mia, 'applicants', again);
  assert.equal(r.status, 409); assert.match(r.body.error, /Do Not Hire/);
  assert.equal((await world().post(mia, 'applicants', { ...again, name: 'Tom Gone', first: 'Tom', last: 'Gone', email: 'tom@example.com' })).status, 409);
});
test('an offer cannot go to someone on the Do Not Hire list, and they cannot be added to the roster or reactivated', async () => {
  const offer = { status: 'sent', pay: '$30', startDate: '2027-01-04', role: 'Hygienist' }, c = { ...app({ email: 'tom@example.com' }), stage: 'offer', at: 'approve', offer: { ...offer, status: 'pending_approval' } };
  const w = world({ applicants: [c] });
  assert.equal((await w.post(hal, 'applicants', { ...c, at: 'sent', offer, _offerAction: 'approve' })).status, 409);
  assert.equal((await w.post(hal, 'roster', { action: 'create', employee: { first: 'Tom', last: 'Gone', workEmail: 'tom.gone2@puredental.com', location: 'Manorville', mobile: '6315550109' } })).status, 409);
  assert.equal((await w.post(hal, 'roster', { action: 'update', id: 't1', patch: { status: 'Active' }, signature: 'Hal Reed' })).status, 409);
  assert.equal((await w.post(hal, 'roster', { action: 'update', id: 't1', patch: { doNotHire: '' } })).status, 200);
  assert.equal((await w.post(hal, 'roster', { action: 'update', id: 'e1', patch: { doNotHire: 'Yes' } })).status, 400);
});
test('only the people who edit records see who is on the Do Not Hire list', async () => {
  const w = world({ roster: [hal, mia, { ...tom, managerEmail: mia.workEmail }] });
  assert.match(JSON.stringify((await w.get(hal, 'roster')).body), /doNotHire/); assert.doesNotMatch(JSON.stringify((await w.get(mia, 'roster')).body), /doNotHire/);
});
test('after three years a Do Not Hire entry keeps only who they are', async () => {
  process.env.RETENTION_JOB_SECRET = 's';
  const old = Date.now() - 4 * 366 * 864e5, w = world({ applicants: [reject('never', { rejectedAt: old, resumeText: 'long', offer: { pay: '1' } }), { ...reject('fit', { rejectedAt: old }), id: 'c3' }] });
  installStubs({ support, cosmos: async (c) => { const m = /colls\/applicants(?:\/docs\/(.+))?/.exec(c.resId); if (!m) return undefined; if (c.verb === 'GET') return { status: 200, body: { Documents: Object.values(w.T.applicants) } }; if (c.verb === 'DELETE') { delete w.T.applicants[m[1]]; return { status: 204 }; } w.T.applicants[c.body.id] = c.body; return { status: 201, body: c.body }; } });
  await require(path.join(API, 'retentionCleanup', 'index.js'))(makeContext(), { method: 'POST', headers: { 'x-retention-secret': 's' }, query: {} });
  assert.deepEqual(Object.keys(w.T.applicants), ['c1']); assert.equal(w.T.applicants.c1.email, 'cal@example.com');
  assert.equal(w.T.applicants.c1.resumeText, undefined); assert.equal(w.T.applicants.c1.offer, undefined);
});

/* ---- interview questions ---- */
test('the pay an interviewer was told is theirs and for the people who see pay, and nobody else can wipe it', async () => {
  const note = { byId: 'm1', by: 'Mia T.', round: 'ip', rating: 4, comment: '', postedAt: 5, answers: { heard: 'Indeed', pay: '$25', nonsense: 'x' } }, w = world({ applicants: [app({ stage: 'interview', at: 'ip_f' })] });
  await w.post(mia, 'applicants', { ...w.T.applicants.c1, feedback: [note] });
  assert.deepEqual(w.T.applicants.c1.feedback[0].answers, { heard: 'Indeed', pay: '$25' });
  const seen = async (who) => (await w.get(who, 'applicants')).body.applicants[0];
  assert.equal((await seen(mia)).feedback[0].answers.pay, '$25'); assert.equal((await seen(hal)).feedback[0].answers.pay, '$25');
  const a = await seen(ada); assert.equal(a.feedback[0].answers.pay, undefined); assert.equal(a.feedback[0].payHeld, true);
  await w.post(ada, 'applicants', { ...a, feedback: [{ ...a.feedback[0], answers: { ...a.feedback[0].answers, pay: '$99' } }] });
  assert.equal(w.T.applicants.c1.feedback[0].answers.pay, '$25'); assert.equal('payHeld' in w.T.applicants.c1.feedback[0], false);
});

/* ---- deleting ---- */
test('an administrator, or someone given Delete, erases an applicant and their files; a manager cannot, and a hire stays', async () => {
  const w = world({ applicants: [app(), app({ id: 'c4', stage: 'hired', employeeId: 'e1' })] }); process.env.AZURE_STORAGE_CONNECTION_STRING = 'x';
  try {
    w.files['parsedresumes/c1/r.pdf'] = Buffer.from('r'); w.files['parsedresumes/c10/r.pdf'] = Buffer.from('r');
    assert.equal((await w.post(mia, 'applicants', { action: 'delete', id: 'c1' })).status, 403); assert.equal((await w.post(ada, 'applicants', { action: 'delete', id: 'c4' })).status, 409);
    assert.equal((await w.post(ada, 'applicants', { action: 'delete', id: 'c1' })).status, 200);
    assert.deepEqual(Object.keys(w.T.applicants), ['c4']); assert.deepEqual(Object.keys(w.files), ['parsedresumes/c10/r.pdf']);
  } finally { delete process.env.AZURE_STORAGE_CONNECTION_STRING; }
});

/* ---- straight to onboarding, and Manager Setup ---- */
const hire = (x = {}) => ({ first: 'Jo', last: 'Park', jobTitle: 'Receptionist', dept: 'Front Desk', office: 'Manorville', startDate: '2027-01-11', phone: '(631) 555-0188', email: 'jo@example.com', payType: 'Hourly', pay: '$24', managerEmail: mia.workEmail, ...x });
const runOf = (w) => Object.values(w.T.appState).find(d => d.type === 'onboarding-run');
test('HR adds someone straight to onboarding: staff record, forms and welcome, and they are not listed as an applicant', async () => {
  const w = world();
  assert.equal((await w.post(mia, 'onboarding', { action: 'add', hire: hire() })).status, 403);
  assert.equal((await w.post(hal, 'onboarding', { action: 'add', hire: hire({ managerEmail: '' }) })).status, 400);
  assert.equal((await w.post(hal, 'onboarding', { action: 'add', hire: hire({ email: 'eli@example.com' }) })).status, 409);
  assert.equal((await w.post(hal, 'onboarding', { action: 'add', hire: hire({ email: 'tom@example.com' }) })).status, 409);
  const r = await w.post(hal, 'onboarding', { action: 'add', hire: hire() }), run = runOf(w), e = w.T.roster[r.body.empId];
  assert.equal(r.status, 200); assert.equal(e.workEmail, 'jo.park@puredental.com'); assert.equal(e.managerEmail, mia.workEmail); assert.equal('pay' in e, false);
  assert.ok(run.formsLink); assert.equal(run.addedBy, 'Hal Reed'); assert.ok(w.mails.some(m => m.to === 'jo@example.com')); assert.ok(w.mails.some(m => m.to === mia.workEmail && /setup/.test(m.html)));
  assert.deepEqual((await w.get(hal, 'applicants')).body.applicants, []); assert.doesNotMatch(JSON.stringify(r.body), /\$24/);
});
test('someone who already works here gets no messages, forms or Google account', async () => {
  const w = world(); await w.post(hal, 'onboarding', { action: 'add', hire: hire({ quiet: true }) });
  const run = runOf(w); assert.equal(run.formsLink, undefined); assert.equal(run.meetLink, undefined); assert.equal(run.accounts.some(a => a.auto), false); assert.equal(w.mails.some(m => m.to === 'jo@example.com'), false);
});
test('the manager chooses what a hire needs, then IT and HR have it to do', async () => {
  const w = world(); await w.post(hal, 'onboarding', { action: 'add', hire: hire() }); const id = runOf(w).id;
  const todo = async (who) => (await w.get(who, 'notify')).body.notices.filter(n => n.kind === 'todo').map(n => n.title);
  assert.deepEqual(await todo(mia), ['Manager Setup · Jo Park']); assert.deepEqual(await todo(hal), []);
  assert.equal((await w.post(ned, 'onboarding', { action: 'setup', id, picks: [] })).status, 403);
  assert.equal((await w.post(mia, 'onboarding', { action: 'setup', id, picks: ['nexhealth', 'officekey', 'laptop', 'made-up'], other: 'Badge', note: 'Before Monday' })).status, 200);
  assert.deepEqual(runOf(w).accounts.map(a => a.key), ['google', 'nexhealth', 'officekey', 'other']);   // no laptop for a receptionist
  assert.deepEqual(await todo(mia), []); assert.deepEqual(await todo(hal), ['New Hire Setup · Jo Park']); assert.deepEqual(await todo(ada), ['New Hire Setup · Jo Park']);
  await w.post(ada, 'onboarding', { action: 'check', id, item: 'officekey' });
  await w.post(mia, 'onboarding', { action: 'setup', id, picks: [] });
  assert.deepEqual(runOf(w).accounts.map(a => a.key), ['google', 'officekey']); assert.ok(runOf(w).accounts[1].doneAt); assert.deepEqual(await todo(hal), []);
});

/* ---- photo and bio ---- */
const JPG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]).toString('base64');
test('a new hire sends a photo and bio from their link; everyone sees it on Home until HR takes it off', async () => {
  const w = world(); await w.post(hal, 'onboarding', { action: 'add', hire: hire({ startDate: new Date().toISOString().slice(0, 10) }) });
  const run = runOf(w), t = run.formsLink.token, send = (b) => w.open({ method: 'POST', body: { t, ...b } });
  assert.equal((await w.open({ method: 'GET', query: { t: 'f'.repeat(48) } })).status, 404);
  assert.equal((await send({ answers: { work: 'Hi' } })).status, 400); assert.equal((await send({ answers: {}, photo: JPG })).status, 400); assert.equal((await send({ answers: { work: 'Hi' }, photo: 'data:image/jpeg;base64,AAAA' })).status, 400);
  assert.equal((await send({ answers: { work: 'Ten years', bad: 'x' }, photo: JPG })).status, 200);
  assert.ok(w.files['photos/' + run.empId]);
  assert.ok(Object.values(w.T.notices).some(n => n.toEmail === hal.workEmail && /Photo and Bio · Jo Park/.test(n.title)));
  const home = async () => (await w.get(eli, 'welcometeam')).body.team;
  assert.deepEqual((await home()).map(p => [p.name, p.answers]), [['Jo Park', { work: 'Ten years' }]]); assert.doesNotMatch(JSON.stringify(await home()), /jo@example|555-0188|token/);
  assert.equal((await send({ answers: { work: 'Eleven years' } })).status, 200);   // the photo stays
  assert.equal((await w.post(mia, 'onboarding', { action: 'meetHide', id: run.id })).status, 403);
  await w.post(hal, 'onboarding', { action: 'meetHide', id: run.id, hidden: true }); assert.deepEqual(await home(), []);
});
test('Home shows a new hire for a month after they start, and never a test person', () => {
  const R = require('../../onboarding-rules.js'), r = { meet: { at: '2027-01-02T12:00:00Z' }, start: '2027-01-11' }, on = (d) => Date.parse(d + 'T12:00:00Z');
  assert.equal(R.meetShows(r, on('2027-02-09')), true); assert.equal(R.meetShows(r, on('2027-02-11')), false); assert.equal(R.meetShows({ ...r, test: true }, on('2027-01-12')), false);
});
test('the photo and bio page has its address, its files and every line in every language', () => {
  const ROOT = path.join(API, '..'), W = require('../../start-words.js'), R = require('../../onboarding-rules.js');
  assert.ok(JSON.parse(fs.readFileSync(path.join(ROOT, 'staticwebapp.config.json'), 'utf8')).routes.some(r => r.route === '/meet' && r.rewrite === '/meet.html'));
  for (const [, f] of fs.readFileSync(path.join(ROOT, 'meet.html'), 'utf8').matchAll(/(?:src|href)="\/([\w.-]+)"/g)) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  const js = fs.readFileSync(path.join(ROOT, 'meet.js'), 'utf8'); for (const [, f] of js.matchAll(/'\/(media\/portrait\/[\w.]+)'/g)) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  for (const s of [...R.BIO.flatMap(q => [q[1], q[2]]), 'Introduce Yourself, Jo.', 'Add Your Photo and Bio', 'Send', 'Please add a photo.']) for (const l of ['es', 'uk', 'ar', 'fa', 'fil']) if (s !== 'Send' || l !== 'en') assert.notEqual(W.say(s, l), s, l + ': ' + s);
});

/* ---- offboarding ---- */
const leave = (x = {}) => ({ action: 'submit', kind: 'offboarding', payload: { empId: 'e1', termStatus: 'Terminated', effective: '2027-01-15', notes: '', ...x } });
test('an approved offboarding notice opens a checklist: HR and the office manager each do their own', async () => {
  const w = world(), pdf = { name: 'Letter.pdf', contentBase64: Buffer.from('%PDF-1.7 x').toString('base64') };
  const s = await w.post(mia, 'approvals', leave({ doNotHire: true, files: [pdf] })), id = s.body.record.id, item = (who, key, values, done = true) => w.post(who, 'approvals', { action: 'offboardItem', id, item: key, values, done });
  assert.equal(s.status, 200); assert.doesNotMatch(JSON.stringify(w.T.approvals), /contentBase64/);
  assert.equal((await item(hal, 'fsa', { has: 'No' })).status, 404);   // not until it is approved
  assert.equal((await w.post(hal, 'approvals', { action: 'decide', id, decision: 'approve' })).status, 200);
  assert.equal(w.T.roster.e1.doNotHire, 'Yes');
  assert.equal((await item(mia, 'health', { has: 'No' })).status, 403); assert.equal((await item(ned, 'uniform', { has: 'No' })).status, 403);
  assert.equal((await item(hal, 'health', { has: 'Yes' })).status, 400);   // the cost is still needed
  assert.equal((await item(hal, 'health', { has: 'Yes', cost: '$210' })).status, 200); assert.equal((await item(mia, 'uniform', { has: 'Yes' })).status, 200);
  const seen = async (who) => (await w.get(who, 'approvals', { kind: 'offboarding' })).body.offboarding[0];
  assert.match(JSON.stringify(await seen(hal)), /\$210/);
  for (const who of [mia, ada]) { const o = await seen(who); assert.doesNotMatch(JSON.stringify(o), /\$210/); assert.equal(o.checklist.find(i => i.key === 'health').held, true); assert.equal('path' in o.attachments[0], false); }
  assert.match((await w.get(mia, 'approvals', { kind: 'offboardingFile', id, n: 0 })).body.url, /offboardingfiles/); assert.equal((await w.get(ned, 'approvals', { kind: 'offboardingFile', id, n: 0 })).status, 404);
  const todo = async (who) => (await w.get(who, 'notify')).body.notices.filter(n => /^leaving/.test(n.id)).map(n => n.body);
  assert.deepEqual([await todo(hal), await todo(mia), await todo(ned)], [['8 items left · Last day Jan 15'], ['3 items left · Last day Jan 15'], []]);
  assert.equal((await item(mia, 'uniform', {}, false)).status, 200); assert.deepEqual(await todo(mia), ['4 items left · Last day Jan 15']);
});
test('a resignation letter still to come is on the list, and older notices have no list', async () => {
  const O = require('../_shared/offboarding'), keys = (p) => O.itemsFor(p).map(i => i.key);
  assert.ok(keys({ termStatus: 'Resigned' }).includes('letter')); assert.ok(!keys({ termStatus: 'Resigned', resignationLetter: '2027-01-02' }).includes('letter')); assert.ok(!keys({ termStatus: 'Terminated' }).includes('letter'));
  assert.equal(O.listed({ kind: 'offboarding', status: 'approved', payload: {} }), false);
});
