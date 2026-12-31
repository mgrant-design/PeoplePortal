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
    deleteIfExists: async () => { delete files[p]; },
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
  await s.post({ action: 'answer', id: 'tax', values: { married: 'No', two: 'No', dep: 'No', itm: 'No' } });
  await s.post({ action: 'answer', id: 'bank', values: { rout: '021000021', acct: '000987654321', btype: 'Checking' } });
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
  assert.deepEqual(keys({}), ['tax', 'i9', 'ny', 'dd']);
  assert.deepEqual(keys({ payday: 'Friday' }), ['tax', 'i9', 'ny', 'dd', 'pay']);
  assert.deepEqual(keys({ payday: 'Friday', nj: true }), ['tax', 'i9', 'nj', 'dd', 'gen']);
  assert.deepEqual(keys({ policies: { handbook: true } }), ['tax', 'i9', 'ny', 'dd', 'pol']);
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

/* ---- taxes, direct deposit and the license ---- */
test('the tax forms are filled in from the answers', () => {
  const c = { first: 'Owen', policies: {} }, one = { married: 'No', two: 'No', dep: 'No', itm: 'No', zip: '11763' };
  assert.deepEqual([R.filing(one), R.w4of(one).c, R.nyOf(one).a, R.nyOf(one).b], ['Single', '0', '0', '']);
  const wed = { married: 'Yes', two: 'No', dep: 'Yes', itm: 'No', joint: 'Yes', sw: 'Yes', kids: '2', deps: '1', zip: '07512' }, w = R.w4of(wed);
  assert.deepEqual([w.c, w.two, w.a, w.b, w.t], ['1', '1', '4,600', '500', '5,100']);
  assert.equal(R.njOf(wed).a, '3');
  const hoh = { married: 'No', two: 'No', dep: 'Yes', itm: 'Yes', hoh: 'Yes', kids: '1', deps: '0', fitm: '31,000', sitm: '30,500', zip: '10001' };
  assert.deepEqual([R.w4of(hoh).c, R.w4of(hoh).d, R.nyOf(hoh).a, R.nyOf(hoh).b], ['2', '6,075', '24', '22']);
  assert.deepEqual(R.questions(wed, c).map(q => q.id).filter(x => /^tax/.test(x)), ['tax', 'tax2']);
  assert.deepEqual(R.questions(hoh, c).map(q => q.id).filter(x => /^tax/.test(x)), ['tax', 'tax2', 'tax3']);
  assert.deepEqual(R.questions(one, c).map(q => q.id).filter(x => /^tax/.test(x)), ['tax']);
});
test('a line changed on the W-4 is kept, takes the signature off that form, and goes when the tax answers change', async () => {
  const s = setup(); await fill(s); await s.post({ action: 'sign', sign: { t: 'Owen James Pratt' } });
  const r = await s.post({ action: 'line', form: 'w4', lines: { e: '25' } });
  assert.equal(r.status, 200); assert.equal(s.saved().w4.e, '25'); assert.ok(!s.saved().signed.tax); assert.ok(s.saved().signed.i9);
  assert.equal((await s.post({ action: 'line', form: 'w4', lines: { zzz: '1' } })).status, 400);
  assert.equal((await s.post({ action: 'line', form: 'i9', lines: { c: '1' } })).status, 400);
  await s.post({ action: 'answer', id: 'tax', values: { married: 'No', two: 'Yes', dep: 'No', itm: 'No' } });
  assert.ok(!s.saved().w4); assert.ok(!s.saved().signed.ny);
});
test('a routing number is checked, and the account number never comes back', async () => {
  assert.ok(R.goodRouting('021000021')); assert.ok(!R.goodRouting('021000022'));
  const s = setup(); await s.post({ action: 'agree', lang: 'en' });
  assert.equal((await s.post({ action: 'answer', id: 'bank', values: { rout: '021000022', acct: '000987654321', btype: 'Checking' } })).status, 400);
  const r = await s.post({ action: 'answer', id: 'bank', values: { rout: '021000021', acct: '000987654321', btype: 'Checking' } });
  assert.equal(r.status, 200); assert.equal(r.body.v.acctEnd, '4321'); assert.doesNotMatch(r.raw, /000987654321/); assert.doesNotMatch(JSON.stringify(s.docs), /987654321/);
});
test('once direct deposit is in Paychex the account number is erased, and a new bank needs it again', async () => {
  const s = setup({ identity: { email: 'hal@puredental.com', name: 'Hal HR' } }); await fill(s);
  const ep = require(path.join(API, 'onboarding', 'index.js'));
  const call = async (req) => { const ctx = makeContext(); await ep(ctx, { headers: { 'x-google-token': 'x' }, query: {}, ...req }); return { status: ctx.res.status, body: typeof ctx.res.body === 'string' ? JSON.parse(ctx.res.body) : ctx.res.body }; };
  const put = (form) => call({ method: 'POST', body: { action: 'entered', id: 'onb-n1', form } });
  assert.equal((await put('dd')).status, 409);
  await s.post({ action: 'sign', sign: { t: 'Owen James Pratt' } });
  assert.deepEqual((await call({ method: 'GET', query: { id: 'onb-n1', file: 'bank' } })).body.bank, { name: 'Owen James Pratt', type: 'Checking', routing: '021000021', account: '000987654321' });
  assert.equal((await put('dd')).status, 200);
  assert.ok(!('acct' in s.saved())); assert.equal(s.saved().acctEnd, '4321');
  assert.equal((await call({ method: 'GET', query: { id: 'onb-n1', file: 'bank' } })).status, 404);
  assert.equal(s.docs.appState['onb-n1'].forms.entered.dd.byName, 'Hal HR');
  assert.ok((await s.get()).body.v.signed.dd);
  assert.equal((await s.post({ action: 'answer', id: 'bank', values: { rout: '011401533', btype: 'Savings' } })).status, 400);
  assert.equal((await s.post({ action: 'answer', id: 'bank', values: { rout: '011401533', acct: '12345678', btype: 'Savings' } })).status, 200);
  assert.ok(!s.docs.appState['onb-n1'].forms.entered.dd);
});
test('the first paycheck is the payday of the pay period the first day falls in', () => {
  const { firstPay } = require('../_shared/startdata.js'), s = { payDate: '2027-01-01', periodEnd: '2026-12-26' };
  assert.equal(firstPay('2027-01-05', s), '2027-01-15');
  assert.equal(firstPay('2027-01-09', s), '2027-01-15');
  assert.equal(firstPay('2027-01-10', s), '2027-01-29');
  assert.equal(firstPay('2027-01-10', { payDate: '2027-01-01' }), '');
});
test('HR sets the pay dates and the tax number', async () => {
  setup({ identity: { email: 'hal@puredental.com', name: 'Hal HR' } });
  const ep = require(path.join(API, 'orgconfig', 'index.js'));
  const put = async (value) => { const ctx = makeContext(); await ep(ctx, { method: 'POST', headers: { 'x-google-token': 'x' }, query: {}, body: { section: 'newHireForms', value } }); return { status: ctx.res.status, body: typeof ctx.res.body === 'string' ? JSON.parse(ctx.res.body) : ctx.res.body }; };
  assert.deepEqual((await put({ payDate: '2027-01-01', periodEnd: '2026-12-26', ein: '000000000' })).body.newHireForms, { payDate: '2027-01-01', periodEnd: '2026-12-26', payday: 'Friday', ein: '00-0000000' });
  assert.equal((await put({ payDate: '2027-01-01', periodEnd: '2027-01-09' })).status, 400);
  assert.equal((await put({ ein: '123' })).status, 400);
});
test('the barcode on the back of a license fills in who they are and where they live', () => {
  const { licenseOf } = require('../../start-scan.js');
  assert.deepEqual(licenseOf('@\n\x1e\rANSI 636001080002DL00410278ZN03190008DLDAQ000000000\nDCSPRATT\nDDEN\nDACOWEN\nDADJAMES\nDBB04021999\nDAG12 MIDDLE ROAD APT 2B\nDAIMEDFORD\nDAJNY\nDAK117630000'),
    { first: 'Owen', middle: 'James', last: 'Pratt', dob: '1999-04-02', street: '12 Middle Road', apt: '2B', city: 'Medford', state: 'NY', zip: '11763' });
  assert.equal(licenseOf('not a license'), null);
});
test('signing on paper: the packet, the uploaded pages, and the signed copy', async () => {
  const s = setup(), { PDFDocument } = require('pdf-lib'), png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const packet = await s.get({ file: 'paper', lang: 'en' });
  assert.equal((await PDFDocument.load(packet.body)).getPageCount(), 3);
  let r = await s.post({ action: 'paper' });
  assert.ok(r.body.v.paper);
  assert.equal((await s.post({ action: 'finish' })).status, 409);
  assert.equal((await s.post({ action: 'page', name: 'x.pdf', data: 'data:application/pdf;base64,' + Buffer.from('not a pdf').toString('base64') })).status, 400);
  await s.post({ action: 'page', name: 'one.png', data: png });
  r = await s.post({ action: 'page', name: 'two.png', data: png });
  assert.deepEqual(r.body.v.pages.map(p => p.name), ['one.png', 'two.png']); assert.doesNotMatch(r.raw, /page-/);
  r = await s.post({ action: 'unpage', id: r.body.v.pages[0].id });
  assert.equal(Object.keys(s.files).filter(f => /page-/.test(f)).length, 1);
  assert.equal((await s.post({ action: 'finish' })).status, 200);
  const run = s.docs.appState['onb-n1'];
  assert.ok(run.forms.signedAt && run.forms.paper); assert.equal(run.forms.left, 0); assert.equal(s.mails.length, 1);
  assert.equal((await PDFDocument.load((await s.get({ file: 'forms' })).body)).getPageCount(), 1);
  /* going back online takes the pages away and asks everything again */
  r = await s.post({ action: 'agree', lang: 'en' });
  assert.ok(!r.body.v.paper && !r.body.v.pages.length && !Object.keys(r.body.v.signed).length);
  assert.equal(Object.keys(s.files).filter(f => /page-/.test(f)).length, 0); assert.equal(s.docs.appState['onb-n1'].forms.signedAt, 0);
});

/* ---- Check ID and the text about a skipped answer ---- */
const ID = { idd: 'Driver’s License / ID and Social Security Card', ii: 'NY', in: '123456789', ix: '2031-04-02', js: '000-12-3456', fd: '2027-01-05' };
const manager = { id: 'm1', first: 'Mia', last: 'Mgr', workEmail: 'mia@puredental.com', jobTitle: 'Office Manager', status: 'Active' };
function office(s, who) {
  s.docs.roster.m1 = { ...manager, _etag: '"1"' }; s.docs.roster.n1.managerEmail = manager.workEmail; s.docs.appState['onb-n1'].managerEmail = manager.workEmail;
  const c = { identity: { email: who.workEmail }, me: who, employees: [hr, s.docs.roster.m1, s.docs.roster.n1], support: s.docs.appState['roster-support'], access: { caps: { onboardStatus: true, ...(who === hr ? { viewAll: true } : { viewTeam: true }) }, flags: { isHR: who === hr } } };
  const caller = require(path.join(API, '_shared', 'caller.js')); caller.resolveCaller = async () => c;
  require(path.join(API, '_shared', 'onboarding.js')).refreshCard = async () => null;
  delete require.cache[require.resolve('../onboarding/index.js')];
  const h = require('../onboarding/index.js');
  return async (req) => { const ctx = makeContext(); await h(ctx, { headers: {}, query: {}, method: 'GET', ...req }); return { status: ctx.res.status, body: typeof ctx.res.body === 'string' ? JSON.parse(ctx.res.body) : ctx.res.body }; };
}
const check = (call, values = ID, sign = { t: 'Mia Mgr' }) => call({ method: 'POST', body: { action: 'checkId', id: 'onb-n1', values, sign } });
const steps = (s) => Object.fromEntries(require('../../onboarding-rules.js').pageFor({ hasForms: true, ...s.docs.appState['onb-n1'] }).steps.map(x => [x.key, x.chip]));

test('the hire’s manager checks the ID once every form is signed, and the I-9 is made again with it', async () => {
  const s = setup(), T = require('../_shared/todo.js'), mine = () => T.onboardingItems([s.docs.appState['onb-n1']], { email: manager.workEmail });
  await fill(s);
  const call = office(s, manager);
  assert.equal((await check(call)).status, 409); assert.equal(mine().length, 0);
  await s.post({ action: 'sign', sign: { t: 'Owen James Pratt' } });
  assert.deepEqual(mine().map(n => [n.title, n.deepLink.step]), [['Check ID · Owen Pratt', 'checkid']]); assert.equal(steps(s).checkid, 'To-Do Sent');
  const seen = await call({ query: { id: 'onb-n1', file: 'check' } });
  assert.deepEqual(seen.body.hire, { t: 'Owen James Pratt' }); assert.equal(seen.body.check, null);
  assert.equal((await check(call, { ...ID, ix: '2020-01-01' })).status, 400, 'an ID that ran out');
  const before = s.saved().files.length, r = await check(call);
  assert.equal(r.status, 200); assert.equal(r.body.run.check.byName, 'Mia Mgr'); assert.equal(r.body.run.canId, true); assert.equal(r.body.run.formsLink, undefined);
  assert.equal(s.saved().files.length, before + 1); assert.equal(steps(s).checkid, 'Done'); assert.equal(mine().length, 0);
  assert.deepEqual(s.saved().check.docs.map(d => [d.list, d.title]), [['B', 'Driver’s License / ID Card'], ['C', 'Social Security Card']]);
  assert.equal((await call({ query: { id: 'onb-n1', file: 'check' } })).body.check.values.js, '•••-••-3456');
  assert.doesNotMatch(JSON.stringify(s.docs.appState['onb-n1']), /3456/); assert.doesNotMatch(String((await s.get()).raw), /000-12|3456\D.*check/);
});
test('a finished I-9 keeps what was signed on it', async () => {
  const s = setup(); await fill(s); await s.post({ action: 'sign', sign: { t: 'Owen James Pratt' } });
  const call = office(s, manager); await check(call);
  assert.equal((await s.post({ action: 'answer', id: 'us', values: { us: 'Permanent Resident' } })).status, 409);
  const moved = await s.post({ action: 'answer', id: 'right', values: { ...PERSON, street: '9 Elm Road' } });
  assert.equal(moved.status, 200); assert.deepEqual(Object.keys(moved.body.v.signed), ['i9', ...Object.keys(moved.body.v.signed).filter(k => k !== 'i9')]); assert.equal(moved.body.v.signed.tax, undefined); assert.equal(moved.body.v.i9, 1);
  assert.equal(s.saved().i9.street, '12 Birch Lane'); assert.equal(s.saved().street, '9 Elm Road'); assert.equal(steps(s).checkid, '');
  await s.post({ action: 'sign', sign: { t: 'Owen Pratt' } });
  assert.equal(steps(s).checkid, 'Done'); assert.equal(s.saved().i9.sign.t, 'Owen James Pratt');
  assert.equal((await check(call, {}, null)).status, 200); assert.equal(s.saved().i9, undefined); assert.equal(steps(s).checkid, 'To-Do Sent');
});
test('only the hire’s manager and HR can check the ID', async () => {
  const s = setup(); await fill(s); await s.post({ action: 'sign', sign: { t: 'Owen James Pratt' } });
  const call = office(s, manager); s.docs.appState['onb-n1'].managerEmail = 'someone@puredental.com';
  assert.equal((await check(call)).status, 403); assert.equal((await call({ query: { id: 'onb-n1', file: 'check' } })).status, 403);
  assert.equal((await check(office(s, hr))).status, 200);
});
test('forms signed by hand: HR looks them over, and the ID check adds the office’s page', async () => {
  const s = setup(), { PDFDocument } = require('pdf-lib'), T = require('../_shared/todo.js');
  const doc = await PDFDocument.create(); doc.addPage(); doc.addPage();
  await s.post({ action: 'paper' }); await s.post({ action: 'page', data: 'data:application/pdf;base64,' + Buffer.from(await doc.save()).toString('base64'), name: 'signed.pdf' }); await s.post({ action: 'finish' });
  assert.equal(steps(s)['form-tax'], 'Signed on Paper');
  const items = () => T.onboardingItems([s.docs.appState['onb-n1']], { email: 'hal@puredental.com', hr: true }).map(n => n.title);
  assert.deepEqual(items(), ['Paper Forms · Owen Pratt']);
  const call = office(s, hr); assert.equal((await call({ query: { id: 'onb-n1', file: 'check' } })).body.paper, true);
  assert.equal((await check(call)).status, 200);
  const last = s.saved().files.slice(-1)[0]; assert.equal((await PDFDocument.load(s.files[last].data)).getPageCount(), 3);
  for (const form of ['tax', 'dd']) assert.equal((await call({ method: 'POST', body: { action: 'entered', id: 'onb-n1', form } })).status, 200);
  assert.deepEqual(items(), []);
  assert.equal((await check(call, {}, null)).status, 200); assert.equal((await PDFDocument.load(s.files[s.saved().files.slice(-1)[0]].data)).getPageCount(), 2);
});
test('someone who skipped a question gets one text the next morning, in their language', async () => {
  const s = setup(), sent = []; require('../_shared/outbound.js').sendText = async (m) => { sent.push(m); return { sent: true }; };
  delete require.cache[require.resolve('../_shared/latetext.js')];
  const L = require('../_shared/latetext.js'), go = (now) => L.remind(makeContext(), { base: 'https://p.test', now });
  await s.post({ action: 'agree', lang: 'es' }); await s.post({ action: 'answer', id: 'right', values: { ...PERSON, ssn: '' }, skip: true });
  assert.equal(s.docs.appState['onb-n1'].forms.miss, 'ssn');
  assert.equal(await go(Date.now() + 36e5), 0); assert.equal(await go(Date.now() + 20 * 36e5), 1); assert.equal(await go(Date.now() + 44 * 36e5), 0);
  assert.match(sent[0].body, /falta un dato.*Número de Seguro Social.*https:\/\/p\.test\/start\?t=a+/); assert.equal(sent[0].to, PERSON.cell);
  const run = s.docs.appState['onb-n1']; assert.equal(run.late.outcome, 'sent'); assert.doesNotMatch(JSON.stringify(run.late), new RegExp(TOKEN));
  await s.post({ action: 'answer', id: 'right', values: PERSON }); assert.equal(s.docs.appState['onb-n1'].forms.miss, undefined);
});

/* ---- Paychex: a stand-in that answers the way developer.paychex.com says it does ---- */
function flex({ refuse = {}, companies = [{ companyId: 'C1', legalName: 'One' }], had = [], deductions = ['Total Number of Allowances'], lose = false } = {}) {
  const w = { workers: [...had], rates: [], federal: null, states: [], banks: [], asked: [], refuse, down: false, lose };
  const answer = (status, body) => ({ ok: status < 400, status, json: async () => body }), content = (x, status = 200) => answer(status, { content: x });
  w.fetch = async (url, o = {}) => {
    const u = new URL(url), m = o.method || 'GET', at = u.pathname, body = o.body && at !== '/auth/oauth/v2/token' ? JSON.parse(o.body) : null;
    w.asked.push([m, at, body, o.headers]);
    if (w.down) throw new Error('down');
    if (at === '/auth/oauth/v2/token') return answer(200, { access_token: 'T' });
    if (at === '/companies') return content(companies);
    const part = { workers: 'person', payrates: 'pay', federaltax: 'tax', statetaxes: 'state', directdeposits: 'dd' }[at.split('/').pop()];
    if (m !== 'GET' && w.refuse[part]) return answer(w.refuse[part][0], { errors: [{ code: 'X', description: w.refuse[part][1] }] });
    if (part === 'person' && m === 'GET') return w.workers.length ? content(w.workers) : answer(404, { errors: [{ code: 'API-43' }] });
    if (part === 'person') { w.workers = body.map(b => ({ ...b, workerId: 'W1', currentStatus: { statusType: 'IN_PROGRESS' } })); if (w.lose) { w.lose = false; throw new Error('lost'); } return content(w.workers, 201); }
    if (at === '/workers/W1') return content(w.workers);
    if (part === 'pay') { if (m === 'GET') return content(w.rates); w.rates.push(body); return content([body], 201); }
    if (part === 'tax') { w.federal = body; return content([body]); }
    if (part === 'dd') { if (m === 'GET') return content(w.banks); w.banks.push(body); return content([body], 201); }
    if (part === 'state') {
      if (m === 'GET') return content(w.states);
      for (const op of body) {
        const [, , id, field, slot] = op.path.split('/');
        if (op.op === 'add' && !field) w.states.push({ workerTaxId: 'S' + id, ...op.value, workerTaxDeductions: deductions.map((n, i) => ({ workerTaxDeductionId: 'D' + i, workerTaxDeductionName: n, quantity: 0 })) });
        else { const row = w.states.find(r => r.workerTaxId === id); if (slot) row.workerTaxDeductions.find(d => d.workerTaxDeductionId === slot).quantity = op.value; else row[field] = op.value; }
      }
      return content(w.states);
    }
    return answer(404, {});
  };
  return w;
}
const HAND = R.fullName(PERSON);
async function toPaychex(w, opt = {}, mode = 'on') {
  const keep = globalThis.fetch; globalThis.fetch = w.fetch;
  Object.assign(process.env, { PAYCHEX_CLIENT_ID: 'a', PAYCHEX_CLIENT_SECRET: 'b', PAYCHEX_SEND: mode });
  const s = setup({ identity: { email: 'hal@puredental.com', name: 'Hal HR' }, ...opt });
  const drop = ['onboarding/index.js', '_shared/paychexsend.js', '_shared/paychex.js', '_shared/systems.js'].map(f => path.join(API, f));
  for (const k of Object.keys(require.cache)) if (drop.includes(k)) delete require.cache[k];
  delete require.cache[path.join(API, 'start', 'index.js')];
  const P = require('../_shared/paychexsend.js');
  const start = require('../start/index.js'), ep = require('../onboarding/index.js');
  const via = (h, headers) => async (req) => { const ctx = makeContext(); await h(ctx, { headers, query: {}, method: 'POST', ...req }); return { status: ctx.res.status, body: typeof ctx.res.body === 'string' ? JSON.parse(ctx.res.body) : ctx.res.body }; };
  const hire = via(start, {}), desk = via(ep, { 'x-google-token': 'x' });
  Object.assign(s, { P, post: (body) => hire({ body: { t: TOKEN, ...body } }), desk: (body) => desk({ body: { id: 'onb-n1', ...body } }), run: () => s.docs.appState['onb-n1'],
    sign: async () => { const r = await s.post({ action: 'sign', sign: { t: HAND } }); if (r.body.payroll) await s.post({ action: 'payroll' }); return r; },
    todo: (hrToo = true) => require('../_shared/todo.js').onboardingItems([s.run()], { email: 'hal@puredental.com', hr: hrToo }).map(n => [n.title.split(' · ')[0], n.deepLink.step]),
    chips: () => steps(s), parts: () => Object.fromEntries(require('../../onboarding-rules.js').paychexParts(s.run()).map(x => [x.key, x.state])),
    end: () => { globalThis.fetch = keep; for (const k of ['PAYCHEX_CLIENT_ID', 'PAYCHEX_CLIENT_SECRET', 'PAYCHEX_SEND']) delete process.env[k]; } });
  return s;
}
const paychexTest = (name, fn) => test('Paychex: ' + name, async () => { const open = []; try { await fn(async (...a) => { const s = await toPaychex(...a); open.push(s); return s; }); } finally { open.reverse().forEach(s => s.end()); } });

paychexTest('everything a new hire signed is sent, and the account number is erased here', async (go) => {
  const w = flex(), s = await go(w); await fill(s); await s.sign();
  const p = w.workers[0];
  assert.deepEqual([p.name, p.birthDate, p.hireDate, p.legalId, p.workerType], [{ givenName: 'Owen', familyName: 'Pratt', middleName: 'J' }, '1999-04-02T00:00:00Z', '2027-01-05T00:00:00Z', { legalIdType: 'SSN', legalIdValue: '000123456' }, 'EMPLOYEE']);
  assert.deepEqual(p.communications.map(c => [c.type, c.usageType]), [['STREET_ADDRESS', undefined], ['PHONE', 'PERSONAL']], 'an email or a work mobile would make Paychex invite them');
  assert.doesNotMatch(JSON.stringify(w.asked), /owen@example/);
  assert.deepEqual(w.rates, [{ rateNumber: 'RATE_1', rateType: 'HOURLY_RATE', amount: '25.00' }]);
  assert.deepEqual([w.federal.filingStatus, w.federal.taxesWithheld, w.federal.multipleJobs, w.federal.dependentsAmount], ['SINGLE_OR_MARRIED_FILING_SEPARATELY', 'true', 'false', '0']);
  assert.deepEqual([w.states.length, w.states[0].countrySubdivisionCode, w.states[0].isResidentState, w.states[0].stateAllocationPercent], [1, 'NY', true, 100]);
  assert.deepEqual(w.banks, [{ paymentType: 'PERCENTAGE', value: '100', accountType: 'CHECKING', routingNumber: '021000021', accountNumber: '000987654321' }]);
  assert.ok(!('acct' in s.saved())); assert.equal(s.saved().acctEnd, '4321');
  assert.doesNotMatch(JSON.stringify(s.docs), /000-?12-?3456|987654321|021000021/);
  assert.equal(s.chips()['form-dd'], 'In Paychex'); assert.equal(s.chips().paychex, 'To-Do Sent');
  assert.deepEqual(s.todo(), [['Finish in Paychex', 'paychex']]); assert.deepEqual(s.todo(false), []);
  assert.deepEqual(s.run().paychex.left, { state: ['Filing Status'] });
});
paychexTest('nothing is sent while sending is off, and HR types it in as before', async (go) => {
  const w = flex(), s = await go(w, {}, ''); await fill(s); const r = await s.sign();
  assert.equal(r.body.payroll, undefined); assert.equal(w.asked.length, 0); assert.equal(s.run().paychex, undefined); assert.ok(!('paychex' in s.chips()));
  assert.equal(await s.P.daily(makeContext()), 0); assert.equal((await s.desk({ action: 'paychex' })).status, 409);
});
paychexTest('on test, only a test person is sent', async (go) => {
  const w = flex(), s = await go(w, {}, 'test'); await fill(s); await s.sign(); assert.equal(w.asked.length, 0);
  const t = await go(w, { run: { test: true } }, 'test'); await fill(t); await t.sign(); assert.equal(w.workers.length, 1);
});
paychexTest('the To-Do is gone once HR has activated them', async (go) => {
  const w = flex(), s = await go(w); await fill(s); await s.sign();
  w.workers[0].currentStatus.statusType = 'ACTIVE'; assert.equal(await s.P.daily(makeContext()), 1);
  assert.equal(s.chips().paychex, 'Active'); assert.deepEqual(s.todo(), []); assert.equal(await s.P.daily(makeContext()), 0);
});
paychexTest('a refused part goes to HR, is not sent by itself again, and goes through when the hire signs a new one', async (go) => {
  const w = flex({ refuse: { dd: [400, 'Account 000987654321 is not valid'] } }), s = await go(w); await fill(s); await s.sign();
  assert.deepEqual(s.parts(), { person: 'sent', pay: 'sent', tax: 'sent', state: 'hand', dd: 'problem' });
  assert.equal(s.run().paychex.problems.dd, 'Account ••• is not valid'); assert.deepEqual(s.todo(), [['Not Accepted by Paychex', 'paychex']]); assert.ok(s.saved().acct);
  const n = w.asked.filter(a => a[0] === 'POST' && a[1].endsWith('directdeposits')).length; await s.P.daily(makeContext());
  assert.equal(w.asked.filter(a => a[0] === 'POST' && a[1].endsWith('directdeposits')).length, n);
  w.refuse = {}; await s.post({ action: 'answer', id: 'bank', values: { rout: '011401533', acct: '12345678', btype: 'Savings' } }); await s.sign();
  assert.equal(w.banks.length, 1); assert.equal(w.banks[0].accountType, 'SAVINGS'); assert.equal(w.workers.length, 1); assert.equal(w.rates.length, 1); assert.deepEqual(s.todo(), [['Finish in Paychex', 'paychex']]);
});
paychexTest('an outage is tried again the next morning, and HR can press Send Again', async (go) => {
  const w = flex(), s = await go(w); await fill(s); w.down = true; await s.sign();
  assert.equal(s.parts().person, 'problem'); w.down = false; await s.P.daily(makeContext()); assert.equal(w.banks.length, 1);
  const x = flex({ refuse: { person: [400, 'No'] } }), t = await go(x); await fill(t); await t.sign(); x.refuse = {};
  const r = await t.desk({ action: 'paychex' }); assert.equal(r.status, 200); assert.equal(x.workers.length, 1); assert.equal(r.body.run.paychex.workerId, 'W1');
});
paychexTest('an answer that got lost never adds the person twice', async (go) => {
  const w = flex({ lose: true }), s = await go(w); await fill(s); await s.sign(); await s.P.daily(makeContext());
  assert.equal(w.asked.filter(a => a[0] === 'POST' && a[1] === '/companies/C1/workers').length, 1); assert.equal(s.run().paychex.workerId, 'W1'); assert.equal(w.banks.length, 1);
});
paychexTest('someone Paychex already has is not added again', async (go) => {
  const w = flex({ had: [{ workerId: 'OLD', currentStatus: { statusType: 'TERMINATED' } }] }), s = await go(w); await fill(s); await s.sign();
  assert.match(s.run().paychex.problems.person, /already in Paychex/); assert.equal(w.workers.length, 1); assert.equal(w.banks.length, 0);
  for (const form of ['tax', 'dd']) assert.equal((await s.desk({ action: 'entered', form })).status, 200);
  assert.deepEqual(s.todo(), []); assert.equal(s.chips().paychex, 'In Paychex');
});
paychexTest('a bank changed after Paychex has it waits for HR, and only the bank', async (go) => {
  const w = flex(), s = await go(w); await fill(s); await s.sign();
  await s.post({ action: 'answer', id: 'bank', values: { rout: '011401533', acct: '12345678', btype: 'Savings' } }); await s.sign();
  assert.equal(w.banks.length, 1); assert.deepEqual(s.run().paychex.changed, ['dd']); assert.deepEqual(s.todo(), [['Answers Changed', 'paychex']]); assert.ok(s.saved().acct);
  assert.equal((await s.desk({ action: 'entered', form: 'dd' })).status, 200); assert.deepEqual(s.run().paychex.changed, []); assert.ok(!s.saved().acct);
  assert.deepEqual(s.todo(), [['Finish in Paychex', 'paychex']]);
  await s.post({ action: 'answer', id: 'emer', values: { ename: 'Dana Pratt', rel: 'Parent', ephone: '(631) 555-0191' } }); await s.sign(); assert.deepEqual(s.run().paychex.changed, []);
});
paychexTest('a manager sees that something was not accepted, and not what Paychex said', async (go) => {
  const w = flex({ refuse: { dd: [400, 'Routing number not found'] } }), s = await go(w); await fill(s); await s.sign();
  const ob = require('../_shared/onboarding.js'); assert.match(JSON.stringify(ob.forPage(s.run(), true)), /Routing number/); assert.doesNotMatch(JSON.stringify(ob.forPage(s.run(), false)), /Routing number|Filing Status/);
});
paychexTest('with several companies, it is the one that pays the rest of the office', async () => {
  const { companyFor } = require('../_shared/paychexsend.js'), list = [{ id: 'A' }, { id: 'B' }], run = { empId: 'n1', office: 'Manorville' };
  const staff = [{ id: 'x', location: 'Manorville' }, { id: 'y', location: 'Manorville' }, { id: 'z', location: 'Medford' }];
  assert.equal(companyFor(run, list, staff, { x: 'B', y: 'B', z: 'A' }).id, 'B');
  assert.throws(() => companyFor(run, list, staff, { x: 'B', y: 'A' }), /isn’t known/); assert.throws(() => companyFor(run, list, staff, {}), /isn’t known/);
  assert.equal(companyFor(run, [{ id: 'A' }], [], {}).id, 'A');
});
paychexTest('the state form: New York City, New Jersey, and living in another state', async (go) => {
  const { stateOf, federalOf } = require('../_shared/paychexsend.js'), base = { married: 'No', two: 'No', dep: 'Yes', itm: 'No', hoh: 'Yes', kids: '1', deps: '0', zip: '10001' };
  const ny = stateOf(base, {}); assert.deepEqual(ny.lines.map(l => [l[1], l[2]]), [['Allowances', 5], ['New York City Allowances', 3]]); assert.deepEqual(ny.left, ['New York City Resident']);
  assert.deepEqual([stateOf({ ...base, dep: 'No', hoh: '' }, { nj: true }).status, stateOf(base, { nj: true }).status], ['SINGLE_MARRIED_CIVIL_UNION_SEP', '']);
  assert.equal(federalOf({ ...base, w4: { ex: '1' } }).body.taxesWithheld, 'false'); assert.equal(federalOf(base).body.dependentsAmount, '2300');
  const w = flex(), s = await go(w, { office: 'Paramus', state: 'NJ' }); await fill(s); await s.post({ action: 'answer', id: 'njn', values: {} }); await s.sign(); assert.equal(w.states.length, 0); assert.deepEqual(s.run().paychex.left, { state: ['State Taxes'] });
});
