/* Ask a Question on the new hire forms: what Riley is told, the call she answers on, the words that come
   back, and a question the facts don't answer. */
const test = require('node:test'); const assert = require('node:assert');
const { installStubs } = require('./helpers/endpoint');
const RUN = { id: 'onb-n1', name: 'Owen Pratt', first: 'Owen', last: 'Pratt', role: 'Dental Assistant', office: 'Manorville', start: '2027-01-11', arrival: '8:00 AM', manager: 'Mia Mgr', personalEmail: 'owen@example.com', mobile: '(631) 555-0148' };
const C = { first: 'Owen', clinical: true, nj: false, pay: { line: '$25.00 an Hour' }, payday: 'Friday', firstPay: '2027-01-29', policies: { handbook: true, privacy: true }, office: { name: 'Manorville', address: '1 Main St', city: 'Manorville', state: 'NY', zip: '11949', phone: '(631) 555-0100' } };
const V = { first: 'Owen', last: 'Pratt', ssn: '000-12-3456', acct: '000987654321', rout: '021000021', dob: '1999-04-02', us: 'U.S. Citizen', ok: {}, skip: {}, signed: {} };

function setup() {
  installStubs({ employees: [], support: {} });
  process.env.RETELL_API_KEY = 'key'; process.env.RETELL_ASK_AGENT_ID = 'agent_a';
  const made = [], mails = [], run = { ...RUN };
  require('../_shared/retell').api = async (m, p, b) => { made.push({ m, p, b }); return { call_id: 'call_1234567890abc', access_token: 'tok', ice_servers: [], transport: 'gateway' }; };
  const ob = require('../_shared/onboarding');
  ob.getRun = async (id) => (id === run.id ? { run } : null); ob.update = async (id, fn) => Object.assign(run, fn(run));
  require('../_shared/outbound').sendEmail = async (m) => { mails.push(m); return { sent: true }; };
  return { riley: require('../_shared/askriley'), made, mails, run };
}
/* a stand-in for the call's own feed */
const feed = (steps) => class { constructor(url, o) { this.url = url; this.o = o; setTimeout(() => steps(this), 5); } close() {} send(m) { if (this.onmessage) this.onmessage({ data: JSON.stringify(m) }); } };
const says = (id, role, content, time_sec) => ({ id, role, content, time_sec });

test('Riley is told about the open page and the first day, and never what they typed', () => {
  const { riley } = setup(), f = riley.facts(RUN, { v: V, c: C, page: 'bank' });
  assert.strictEqual(f.title, 'Pay');
  assert.match(f.text, /first nine numbers at the bottom of a check/); assert.match(f.text, /Monday, January 11, 2027, arriving by 8:00 AM/); assert.match(f.text, /first paycheck is on Friday, January 29, 2027/);
  for (const secret of ['000-12', '3456', '000987654321', '021000021', '1999', '$25']) assert.ok(!f.text.includes(secret), secret);
});
test('in another language Riley knows what the buttons say there', () => {
  const { riley } = setup();
  assert.match(riley.facts(RUN, { v: V, c: C, lang: 'es', page: 'bank' }).text, /Routing Number = Número de ruta/);
  assert.doesNotMatch(riley.facts(RUN, { v: V, c: C, lang: 'en', page: 'bank' }).text, /how they read in/);
});
test('every page of the forms has something Riley can say about it', () => {
  const { riley } = setup(), R = require('../../start-rules.js');
  const v = { ...V, us: 'Permanent Resident', married: 'Yes', dep: 'Yes', itm: 'Yes' };
  for (const q of R.questions(v, { ...C, nj: true })) assert.match(riley.facts(RUN, { v, c: { ...C, nj: true }, page: q.id }).text, /^About the page that is open:\n- /, q.id);
});
test('a question starts a call in the language of the page', async () => {
  const { riley, made, run } = setup();
  const r = await riley.begin(run, { v: V, c: C, lang: 'fil', page: 'cpr' });
  assert.deepStrictEqual([r.call, r.token], ['call_1234567890abc', 'tok']);
  assert.strictEqual(made[0].b.agent_id, 'agent_a'); assert.strictEqual(made[0].b.agent_override.agent.language, 'fil-PH');
  assert.strictEqual(made[0].b.retell_llm_dynamic_variables.language, 'Filipino'); assert.strictEqual(run.asks.n, 1);
  assert.ok(!JSON.stringify(r).includes('"key"'));
});
test('one link can start only so many calls in a day', async () => {
  const { riley, made, run } = setup();
  run.asks = { day: new Date().toISOString().slice(0, 10), n: 40 };
  assert.strictEqual(await riley.begin(run, { v: V, c: C, lang: 'en', page: 'cpr' }), null); assert.strictEqual(made.length, 0);
  run.asks.day = '2020-01-01'; assert.ok(await riley.begin(run, { v: V, c: C, lang: 'en', page: 'cpr' })); assert.strictEqual(run.asks.n, 1);
});
test('the words go only to the page that asked', async () => {
  const { riley, run } = setup(), r = await riley.begin(run, { v: V, c: C, lang: 'en', page: 'bank' });
  assert.strictEqual(await riley.words({ call: r.call, pass: 'x'.repeat(64) }), null);
  assert.strictEqual(await riley.words({ call: '../x', pass: r.pass }), null);
  let used; const Socket = feed(s => { used = s; s.send({ type: 'transcript_snapshot', transcripts: [says('user_0', 'user', 'Where is my', 1)] }); s.send({ type: 'transcript_updated', transcripts: [says('user_0', 'user', 'Where is my routing number?', 1)] }); });
  const w = await riley.words({ call: r.call, pass: r.pass, seen: '' }, { Socket });
  assert.deepStrictEqual([w.asked, w.answer, w.over], ['Where is my routing number?', '', false]);
  assert.match(used.url, /call_1234567890abc$/); assert.strictEqual(used.o.headers.Authorization, 'Bearer key');
  const again = await riley.words({ call: r.call, pass: r.pass, seen: w.at }, { Socket: feed(s => { s.send({ type: 'transcript_snapshot', transcripts: [says('user_0', 'user', 'Where is my routing number?', 1)] }); }), wait: 60 });
  assert.strictEqual(again.at, w.at);
  const end = await riley.words({ call: r.call, pass: r.pass, seen: w.at }, { Socket: feed(s => { s.send({ type: 'transcript_snapshot', transcripts: [says('user_0', 'user', 'Where is my routing number?', 1), says('agent_1', 'agent', 'At the bottom of a check.', 4)] }); s.send({ type: 'call_ended' }); }) });
  assert.deepStrictEqual([end.answer, end.over], ['At the bottom of a check.', true]);
});
test('a question said in two parts reads as one, and a new one replaces the old', () => {
  const { riley } = setup(), m = (...l) => riley.latest(new Map(l.map(x => [x.id, x])));
  assert.strictEqual(m(says('u0', 'user', 'Do I have to', 1), says('u1', 'user', 'get the vaccine?', 3)).asked, 'Do I have to get the vaccine?');
  const w = m(says('u0', 'user', 'One?', 1), says('a0', 'agent', 'Yes.', 2), says('u1', 'user', 'Two?', 3));
  assert.deepStrictEqual(w, { asked: 'Two?', answer: '' });
});
test('a question the facts don’t answer goes to Human Resources, without long numbers', async () => {
  const { riley, mails } = setup(), call = { metadata: { ask: 'onb-n1', lang: 'es' } };
  assert.deepStrictEqual(await riley.passOn(call, { question: 'Can my pay go to 000-12-3456?', their_words: '¿Mi pago puede ir a 000 12 3456?' }), { sent: true });
  assert.strictEqual(mails.length, 1); assert.strictEqual(mails[0].subject, 'Question from Owen Pratt'); assert.deepStrictEqual(mails[0].replyTo, ['owen@example.com']);
  assert.match(mails[0].html, /In Spanish/); assert.doesNotMatch(mails[0].html, /3456/);
  assert.deepStrictEqual(await riley.passOn({ metadata: { ask: 'someone-else' } }, { question: 'Hi?' }), { sent: false });
  assert.deepStrictEqual(await riley.passOn(call, {}), { sent: false }); assert.strictEqual(mails.length, 1);
});
