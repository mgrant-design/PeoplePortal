const test = require('node:test'); const assert = require('node:assert');
const { loadEndpoint } = require('./helpers/endpoint');

const HOUR = 60 * 60 * 1000;
const ago = (ms) => new Date(Date.now() - ms).toISOString();
/* the sign-up endpoint over a notices store that keeps what is saved */
function page(first = [], opts = {}) {
  for (const k of ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM']) delete process.env[k];   // each test starts with the text service not set up
  const docs = Object.fromEntries(first.map(d => [d.id, d]));
  const ep = loadEndpoint('textsignup', { ...opts, cosmos: async (c) => {
    if (!c.resId.includes('/colls/notices')) return undefined;
    if (opts.saveStatus && c.verb === 'POST') return { status: opts.saveStatus, body: {} };
    if (c.verb === 'GET') return { status: 200, body: { Documents: Object.values(docs).filter(d => d.toEmail === c.partitionKey) } };
    if (c.verb === 'POST') { docs[c.body.id] = c.body; return { status: 200, body: c.body }; }
    return undefined;
  } });
  const texts = () => ep.net.filter(n => /\/Messages\.json$/.test(n.path)).map(n => Object.fromEntries(new URLSearchParams(n.body)));
  return { ep, docs, texts, confirm: (body) => ep.call({ method: 'POST', token: '', body }) };
}
const textService = () => { process.env.TWILIO_ACCOUNT_SID = 'AC-test'; process.env.TWILIO_AUTH_TOKEN = 'tok'; process.env.TWILIO_FROM = '+15550001111'; };
const optin = (phone, extra = {}) => ({ id: 'txt-' + phone.replace(/\D/g, ''), kind: 'text-optin', toEmail: '~text-optins', phone, status: 'yes', at: ago(40 * 24 * HOUR), source: 'candidate page', confirmations: [], ...extra });

test('Confirm saves the number, the yes and the date, and sends the confirmation text', async () => {
  const p = page(); textService();
  const r = await p.confirm({ mobile: '(631) 555-0123', agree: true });
  assert.equal(r.status, 200); assert.deepEqual(r.body, { ok: true });
  const doc = p.docs['txt-16315550123'];
  assert.equal(doc.phone, '+16315550123'); assert.equal(doc.status, 'yes'); assert.equal(doc.toEmail, '~text-optins');
  assert.ok(Date.now() - Date.parse(doc.at) < 5000);
  const sent = p.texts();
  assert.equal(sent.length, 1); assert.equal(sent[0].To, '+16315550123');
  assert.equal(sent[0].Body, 'You are signed up for Pure Dental text updates. Message frequency varies. Message and data rates may apply. Reply HELP for help, STOP to opt out.');
});
test('the record holds only what the Privacy Policy lists, plus the times a confirmation was sent', async () => {
  const p = page(); textService();
  await p.confirm({ mobile: '6315550123', agree: true });
  assert.deepEqual(Object.keys(p.docs['txt-16315550123']).sort(), ['at', 'confirmations', 'id', 'kind', 'phone', 'source', 'status', 'toEmail']);
});
test('a yes without the checkbox is refused and nothing is saved or sent', async () => {
  for (const agree of [undefined, false, 'true', 1]) {
    const p = page(); textService();
    const r = await p.confirm({ mobile: '6315550123', agree });
    assert.equal(r.status, 400); assert.equal(r.body.error, 'checkbox');
    assert.deepEqual(p.docs, {}); assert.equal(p.texts().length, 0);
  }
});
test('a number that is not a full US number is refused and nothing is saved or sent', async () => {
  for (const mobile of ['', '555-0123', '63155501234', '+44 20 7946 0958', 'call me']) {
    const p = page(); textService();
    const r = await p.confirm({ mobile, agree: true });
    assert.equal(r.status, 400); assert.equal(r.body.error, 'number');
    assert.deepEqual(p.docs, {}); assert.equal(p.texts().length, 0);
  }
});
test('a number written with a leading 1 is the same number', async () => {
  const p = page(); textService();
  await p.confirm({ mobile: '1 (631) 555-0123', agree: true });
  assert.ok(p.docs['txt-16315550123']);
});
test('a failed save tells the page, and no text is sent', async () => {
  const p = page([], { saveStatus: 503 }); textService();
  const r = await p.confirm({ mobile: '6315550123', agree: true });
  assert.equal(r.status, 500); assert.equal(r.body.error, 'save'); assert.equal(p.texts().length, 0);
  assert.equal(/cosmos|503|notices/i.test(JSON.stringify(r.body)), false);
});
test('with no database set up, the page is told the save failed', async () => {
  const p = page([], { configured: false }); textService();
  const r = await p.confirm({ mobile: '6315550123', agree: true });
  assert.equal(r.status, 500); assert.equal(p.texts().length, 0);
});
test('saying yes again keeps the first date', async () => {
  const first = optin('+16315550123');
  const p = page([first]); textService();
  await p.confirm({ mobile: '6315550123', agree: true });
  assert.equal(p.docs['txt-16315550123'].at, first.at);
});
test('one number gets at most three confirmation texts in a day, and the yes is still saved', async () => {
  const p = page([optin('+16315550123', { confirmations: [ago(1 * HOUR), ago(2 * HOUR), ago(3 * HOUR)] })]); textService();
  const r = await p.confirm({ mobile: '6315550123', agree: true });
  assert.equal(r.status, 200); assert.equal(p.texts().length, 0);
  assert.equal(p.docs['txt-16315550123'].confirmations.length, 3);
});
test('confirmation texts older than a day no longer count', async () => {
  const p = page([optin('+16315550123', { confirmations: [ago(25 * HOUR), ago(26 * HOUR), ago(27 * HOUR)] })]); textService();
  await p.confirm({ mobile: '6315550123', agree: true });
  assert.equal(p.texts().length, 1);
  assert.equal(p.docs['txt-16315550123'].confirmations.length, 1);
});
test('the page as a whole sends at most 200 confirmation texts in a day', async () => {
  const many = Array.from({ length: 100 }, (_, i) => optin('+1631555' + String(1000 + i), { confirmations: [ago(HOUR), ago(2 * HOUR)] }));
  const p = page(many); textService();
  const r = await p.confirm({ mobile: '6315550123', agree: true });
  assert.equal(r.status, 200); assert.ok(p.docs['txt-16315550123']); assert.equal(p.texts().length, 0);
});
test('with the text service not set up, the yes is still saved', async () => {
  const p = page();
  const r = await p.confirm({ mobile: '6315550123', agree: true });
  assert.equal(r.status, 200); assert.ok(p.docs['txt-16315550123']); assert.equal(p.texts().length, 0);
});
test('outside Live, the confirmation goes to the test phone and not to the number typed', async () => {
  const p = page(); textService();
  process.env.NOTIFY_MODE = 'redirect'; process.env.REDIRECT_PHONES = '+15550002222';
  try {
    const r = await p.confirm({ mobile: '6315550123', agree: true });
    assert.equal(r.status, 200);
    const sent = p.texts();
    assert.equal(sent.length, 1); assert.equal(sent[0].To, '+15550002222'); assert.match(sent[0].Body, /^\[TEST for \+16315550123\] You are signed up/);
  } finally { process.env.NOTIFY_MODE = 'live'; delete process.env.REDIRECT_PHONES; }
});
test('anything but a POST or the status read is refused', async () => {
  const p = page();
  assert.equal((await p.ep.call({ method: 'PUT', token: '' })).status, 405);
  assert.equal((await p.ep.call({ method: 'DELETE', token: '' })).status, 405);
  assert.equal((await p.ep.call({ method: 'OPTIONS', token: '' })).status, 204);
});
test('the sign-up page needs no sign-in', async () => {
  const p = page(); textService();
  assert.equal((await p.confirm({ mobile: '6315550123', agree: true })).status, 200);
});

/* ---- how the portal signs in to the text service ---- */
const sms = () => { for (const k of Object.keys(require.cache)) if (k.endsWith('/_shared/sms.js')) delete require.cache[k]; return require('../_shared/sms'); };
const clearText = () => { for (const k of Object.keys(process.env)) if (/^TWILIO_/.test(k)) delete process.env[k]; };
test('the text service counts as set up with the portal\'s own key, or with the account token, and not with neither', () => {
  clearText(); Object.assign(process.env, { TWILIO_ACCOUNT_SID: 'AC-test', TWILIO_FROM: '+15550001111' });
  assert.equal(sms().smsConfigured(), false);
  process.env.TWILIO_API_KEY_SID = 'SK-test';
  assert.equal(sms().smsConfigured(), false);                 // a key without its secret is no sign-in
  process.env.TWILIO_API_KEY_SECRET = 'key-secret';
  assert.equal(sms().smsConfigured(), true);
  clearText(); Object.assign(process.env, { TWILIO_ACCOUNT_SID: 'AC-test', TWILIO_FROM: '+15550001111', TWILIO_AUTH_TOKEN: 'tok' });
  assert.equal(sms().smsConfigured(), true);
  clearText();
});
