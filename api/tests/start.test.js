/* The new hire forms: the link in the welcome email opens them, answers are saved a page at a time, the
   Social Security number never comes back, and one signature makes the signed copy. */
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const { Readable } = require('stream');
const { installStubs, makeContext } = require('./helpers/endpoint');
const API = path.join(__dirname, '..');
const R = require('../../start-rules.js');
const TOKEN = 'a'.repeat(48);
const hr = { id: 'h1', first: 'Hal', last: 'HR', workEmail: 'hal@puredental.com', department: 'Human Resources', jobTitle: 'HR Generalist', status: 'Active' };

function setup({ role = 'Dental Assistant', kind = 'assistant', office = 'Manorville', state = 'NY', settings = {}, start = '2027-01-05', identity = null, run: more = {} } = {}) {
  const docs = { appState: {}, roster: {}, applicants: {} }, files = {}, mails = []; let n = 0;
  const run = { id: 'onb-n1', type: 'onboarding-run', empId: 'n1', applicantId: 'a1', name: 'Owen Pratt', first: 'Owen', last: 'Pratt', role, kind, office, start, arrival: '8:00 AM', manager: 'Mia Mgr',
    personalEmail: 'owen@example.com', mobile: '(631) 555-0148', createdAt: new Date().toISOString(), formsLink: { token: TOKEN }, accounts: [], _etag: '"1"', ...more };
  docs.appState[run.id] = run;
  docs.roster.n1 = { id: 'n1', first: 'Owen', last: 'Pratt', jobTitle: role, status: 'Active', _etag: '"1"' };
  docs.applicants.a1 = { id: 'a1', office, first: 'Owen', last: 'Pratt', address: '12 Birch Lane, Medford, NY 11763', offer: { payType: 'Hourly', pay: '25', role } };
  const support = { users: [{ email: 'hal@puredental.com', hr: true }], managers: [], offices: [{ name: office, address: '1 Main St', city: office, state, zip: '11949', phone: '(631) 555-0100' }], newHireForms: settings };
  docs.appState['roster-support'] = { id: 'roster-support', type: 'roster-support', ...support, _etag: '"1"' };
  const wire = installStubs({ identity, employees: [hr, docs.roster.n1], support, cosmos: async (c) => {
    const k = Object.keys(docs).find(x => c.resId.includes('/colls/' + x)); if (!k) return undefined;
    if (c.verb === 'GET') { const id = /\/docs\/(.+)$/.exec(c.resId); return id ? (docs[k][id[1]] ? { status: 200, body: docs[k][id[1]] } : { status: 404, body: {} }) : { status: 200, body: { Documents: (k === 'roster' ? [hr] : []).concat(Object.values(docs[k])).filter(d => c.partitionKey !== 'onboarding-run' || d.type === 'onboarding-run') } }; }
    const cur = docs[k][c.body.id];
    if (c.ifMatch && cur && cur._etag !== c.ifMatch) return { status: 412, body: {} };
    docs[k][c.body.id] = { ...c.body, _etag: '"v' + (++n) + '"' };
    return { status: 201, body: docs[k][c.body.id] };
  } });
  require(path.join(API, '_shared', 'blobs.js')).containerClient = () => ({ createIfNotExists: async () => {}, getBlockBlobClient: (p) => ({
    download: async () => { if (!files[p]) throw Object.assign(new Error('none'), { statusCode: 404 }); return { etag: files[p].etag, contentType: files[p].type, readableStreamBody: Readable.from([files[p].data]) }; },
    uploadData: async (d, o) => { const c = o.conditions || {}, f = files[p]; if ((c.ifMatch && (!f || f.etag !== c.ifMatch)) || (c.ifNoneMatch === '*' && f)) throw Object.assign(new Error('changed'), { statusCode: 412 }); files[p] = { data: Buffer.from(d), etag: '"' + (++n) + '"', type: o.blobHTTPHeaders.blobContentType }; },
  }) });
  require(path.join(API, '_shared', 'outbound.js')).sendEmail = async (m) => { mails.push(m); return { sent: true }; };
  const handler = require(path.join(API, 'start', 'index.js'));
  const call = async (req) => { const ctx = makeContext(); await handler(ctx, { headers: {}, query: {}, ...req }); return { status: ctx.res.status, headers: ctx.res.headers, raw: ctx.res.body, body: typeof ctx.res.body === 'string' ? JSON.parse(ctx.res.body) : ctx.res.body }; };
  return { docs, files, mails, wire, get: (q = {}) => call({ method: 'GET', query: { t: TOKEN, ...q } }), post: (body) => call({ method: 'POST', body: { t: TOKEN, ...body } }),
    saved: () => JSON.parse(files['onb-n1/answers.json'].data) };
}
const PERSON = { first: 'Owen', middle: 'James', last: 'Pratt', dob: '1999-04-02', ssn: '000-12-3456', street: '12 Birch Lane', city: 'Medford', state: 'NY', zip: '11763', cell: '(631) 555-0148', mail: 'owen@example.com' };
async function fill(s, { hep = 'Vaccine Declined', clinical = true } = {}) {
  await s.post({ action: 'agree', lang: 'en' });
  await s.post({ action: 'answer', id: 'bg', values: { bg: R.BG[1] } });
  await s.post({ action: 'answer', id: 'right', values: PERSON });
  await s.post({ action: 'answer', id: 'us', values: { us: 'U.S. Citizen' } });
  await s.post({ action: 'answer', id: 'emer', values: { ename: 'Dana Pratt', rel: 'Parent', ephone: '(631) 555-0190' } });
  if (clinical) { await s.post({ action: 'photo', data: 'data:image/jpeg;base64,' + Buffer.from('photo').toString('base64'), name: 'card.jpg' }); await s.post({ action: 'answer', id: 'cpr', values: { cx: '2028-06-30', hep } }); }
  return s.post({ action: 'answer', id: 'pol', values: {} });
}

test('a wrong link opens nothing', async () => {
  const s = setup();
  for (const t of ['', 'b'.repeat(48), 'short']) { const r = await s.get({ t }); assert.ok(r.status >= 400, t); assert.doesNotMatch(String(r.raw), /Owen|Pratt/); }
});
test('the link stops working 30 days after the first day', async () => {
  const s = setup({ start: '2020-01-05', run: { createdAt: '2019-12-20T00:00:00.000Z' } });
  assert.ok((await s.get()).status >= 400);
});
test('it opens with what the application already has', async () => {
  const r = await setup().get();
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.v.first, r.body.v.last, r.body.v.street, r.body.v.city, r.body.v.state, r.body.v.zip, r.body.v.mail], ['Owen', 'Pratt', '12 Birch Lane', 'Medford', 'NY', '11763', 'owen@example.com']);
  assert.equal(r.body.day.start, '2027-01-05');
});
test('nothing is saved before they agree', async () => {
  const s = setup();
  assert.ok((await s.post({ action: 'answer', id: 'right', values: PERSON })).status >= 400);
  assert.deepEqual(s.files, {});
});
test('the Social Security number is kept with the forms only and never sent back', async () => {
  const s = setup(); await fill(s);
  assert.equal(s.saved().ssn, '000-12-3456');
  const r = await s.get();
  assert.equal(r.body.v.ssnEnd, '3456');
  assert.doesNotMatch(r.raw, /000-?12-?3456/);
  assert.doesNotMatch(JSON.stringify(s.docs), /000-?12-?3456/);
});
test('their details and emergency contact go to the staff record', async () => {
  const s = setup(); await fill(s);
  const e = s.docs.roster.n1;
  assert.deepEqual([e.middle, e.birthdate, e.mobile, e.address, e.emergencyName, e.emergencyRelation, e.emergencyPhone],
    ['James', '1999-04-02', '(631) 555-0148', '12 Birch Lane, Medford, NY 11763', 'Dana Pratt', 'Parent', '(631) 555-0190']);
});
test('signing waits for every answer, then makes the signed copy and emails the link once', async () => {
  const s = setup();
  await s.post({ action: 'agree', lang: 'en' });
  assert.ok((await s.post({ action: 'sign', sign: { t: 'Owen James Pratt' } })).status >= 400);
  await fill(s);
  assert.equal((await s.post({ action: 'sign', sign: { t: 'Owen James Pratt' } })).status, 200);
  const pdf = Object.entries(s.files).find(([k]) => k.endsWith('.pdf'));
  assert.equal(pdf[1].data.slice(0, 5).toString(), '%PDF-');
  assert.equal(s.mails.length, 1);
  assert.equal(s.mails[0].to, 'owen@example.com');
  assert.doesNotMatch(JSON.stringify(s.mails[0]), /3456/);
  assert.ok(s.docs.appState['onb-n1'].forms.signedAt);
  const got = await s.get({ file: 'forms' });
  assert.equal(got.status, 200); assert.equal(got.headers['Content-Type'], 'application/pdf');
});
test('changing an answer takes the signature off the forms it is on, and signing again does not email twice', async () => {
  const s = setup(); await fill(s); await s.post({ action: 'sign', sign: { t: 'Owen James Pratt' } });
  const r = await s.post({ action: 'answer', id: 'us', values: { us: 'Noncitizen National of the U.S.' } });
  assert.equal(r.body.v.signed.i9, undefined); assert.ok(r.body.v.signed.hep);
  assert.equal(s.docs.appState['onb-n1'].forms.signedAt || '', '');
  await s.post({ action: 'sign', sign: { t: 'Owen James Pratt' } });
  assert.equal(s.mails.length, 1);
});
test('an answer that is not on the list is refused', async () => {
  const s = setup(); await s.post({ action: 'agree', lang: 'en' });
  assert.ok((await s.post({ action: 'answer', id: 'us', values: { us: 'Something Else' } })).status >= 400);
});
test('skipping leaves the page to come back to', async () => {
  const s = setup(); await s.post({ action: 'agree', lang: 'en' });
  await s.post({ action: 'answer', id: 'emer', values: { ename: 'Dana Pratt' }, skip: true });
  const r = await s.get();
  assert.ok(R.missing(r.body.v, r.body.c).some(q => q.id === 'emer'));
  assert.equal(r.body.v.ename, 'Dana Pratt');
});
test('the pay notice needs a payday, and the policies need their files', () => {
  const pay = { hour: true, rate: '25.00', over: '37.50', line: '$25.00 an Hour' }, keys = c => R.forms({ us: 'U.S. Citizen' }, { first: 'Owen', pay, policies: {}, ...c }).map(f => f[0]);
  assert.deepEqual(keys({}), ['i9']);
  assert.deepEqual(keys({ payday: 'Friday' }), ['i9', 'pay']);
  assert.deepEqual(keys({ payday: 'Friday', nj: true }), ['i9', 'gen']);
  assert.deepEqual(keys({ policies: { handbook: true } }), ['i9', 'pol']);
});
test('only administrators and HR open the signed forms, and the page never gets the link', async () => {
  const s = setup({ identity: { email: 'hal@puredental.com', name: 'Hal HR' } }); await fill(s); await s.post({ action: 'sign', sign: { t: 'Owen James Pratt' } });
  const ep = require(path.join(API, 'onboarding', 'index.js'));
  const call = async (query) => { const ctx = makeContext(); await ep(ctx, { method: 'GET', headers: { 'x-google-token': 'x' }, query }); return ctx.res; };
  const f = await call({ id: 'onb-n1', file: 'forms' });
  assert.equal(f.status, 200); assert.equal((typeof f.body === 'string' ? JSON.parse(f.body) : f.body).type, 'application/pdf');
  const list = await call({}); assert.equal(list.status, 200);
  assert.doesNotMatch(JSON.stringify(list.body), new RegExp(TOKEN)); assert.match(JSON.stringify(list.body), /hasForms/);
});
test('the page has a web address, its files exist, and every language has every line', () => {
  const ROOT = path.join(API, '..');
  assert.ok(JSON.parse(fs.readFileSync(path.join(ROOT, 'staticwebapp.config.json'), 'utf8')).routes.some(r => r.route === '/start' && r.rewrite === '/start.html'));
  const html = fs.readFileSync(path.join(ROOT, 'start.html'), 'utf8');
  for (const [, f] of html.matchAll(/(?:src|href)="\/([\w.-]+)"/g)) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  const src = fs.readFileSync(path.join(ROOT, 'start-words.js'), 'utf8');
  const rows = src.slice(src.indexOf('const WORDS=`') + 13, src.indexOf('`.trim()')).trim().split('\n').map(l => l.split('|'));
  assert.ok(rows.length > 100);
  assert.deepEqual(rows.filter(r => r.length !== 6 || r.some(x => !x.trim())).map(r => r[0]), []);
});
test('HR sets the payday and the policy files, and new hires then get the pay notice and the policies', async () => {
  const s = setup({ identity: { email: 'hal@puredental.com', name: 'Hal HR' } });
  const ep = require(path.join(API, 'orgconfig', 'index.js'));
  const call = async (req) => { const ctx = makeContext(); await ep(ctx, { headers: { 'x-google-token': 'x' }, query: {}, ...req }); return { status: ctx.res.status, body: typeof ctx.res.body === 'string' ? JSON.parse(ctx.res.body) : ctx.res.body }; };
  const put = (value) => call({ method: 'POST', body: { section: 'newHireForms', value } });
  const b64 = (t) => Buffer.from(t).toString('base64');
  assert.equal((await put({ payday: 'Someday' })).status, 400);
  assert.equal((await put({ handbook: { name: 'h.pdf', contentBase64: b64('not one') } })).status, 400);
  const r = await put({ payday: 'Friday', handbook: { name: 'Handbook 2026.pdf', contentBase64: b64('%PDF-1.7 handbook') } });
  assert.equal(r.status, 200); assert.equal(r.body.newHireForms.handbook.name, 'Handbook 2026.pdf');
  assert.doesNotMatch(JSON.stringify(s.docs.appState['roster-support']), /contentBase64/);
  assert.equal(Buffer.from((await call({ method: 'GET', query: { file: 'handbook' } })).body.data, 'base64').toString(), '%PDF-1.7 handbook');
  assert.equal((await call({ method: 'GET', query: { file: 'privacy' } })).status, 404);
  const got = r.body.newHireForms;
  const page = setup({ settings: got }); page.files[got.handbook.path] = s.files[got.handbook.path];
  const v = (await page.get()).body;
  assert.equal(v.c.payday, 'Friday'); assert.deepEqual(v.c.policies, { handbook: true, privacy: false });
  assert.equal((await page.get({ file: 'handbook' })).status, 200);
});
test('only HR and administrators change the new hire forms', async () => {
  setup({ identity: { email: 'mia@puredental.com', name: 'Mia' } });
  const ep = require(path.join(API, 'orgconfig', 'index.js')); const ctx = makeContext();
  await ep(ctx, { method: 'POST', headers: { 'x-google-token': 'x' }, query: {}, body: { section: 'newHireForms', value: { payday: 'Friday' } } });
  assert.equal(ctx.res.status, 403);
});
