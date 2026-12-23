/* How Riley's calls end (api/retellwebhook and _shared/outbound.js): each ending is named for
   the Messages page, what she saved is read under her newer call flow's names, a number she
   must not ring again is kept, and a call that reached nobody is tried again a limited
   number of times. */
const test = require('node:test'); const assert = require('node:assert');
const path = require('path');
const { installStubs } = require('./helpers/endpoint');
const API = path.join(__dirname, '..'), SHARED = path.join(API, '_shared');

const withSettings = (settings, fn) => async () => {
  const before = {};
  for (const k of Object.keys(settings)) { before[k] = process.env[k]; if (settings[k] === undefined) delete process.env[k]; else process.env[k] = settings[k]; }
  try { await fn(); } finally { for (const k of Object.keys(before)) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; } }
};
const RETELL = { RETELL_API_KEY: 'key', RETELL_FROM_NUMBER: '+16319644528', RETELL_AGENT_ID: 'agent_x' };
const base = { call_id: 'call_7', direction: 'outbound', from_number: '+16319644528', to_number: '+16315550199', start_timestamp: Date.UTC(2026, 11, 14, 15, 0), duration_ms: 40000, disconnection_reason: 'agent_hangup',
  retell_llm_dynamic_variables: { first_name: 'Eli', last_name: 'Emp', email: 'eli@example.com', phone_number: '(631) 555-0199', start_iso: '2099-01-05', arrival_time: '8:00 AM' },
  collected_dynamic_variables: {}, call_analysis: {}, transcript_object: [] };

/* the webhook, with Retell's signature accepted and its API recorded instead of reached */
function hook({ docs = {}, live = true } = {}) {
  const stubs = installStubs({ cosmos: async (c) => {
    if (c.verb === 'GET' && c.resId.endsWith('/docs/outbound-mode')) return { status: 200, body: { id: 'outbound-mode', live, channels: { email: live, text: live, call: live, chat: live } } };
    for (const id of Object.keys(docs)) if (c.verb === 'GET' && c.resId.endsWith('/docs/' + id)) return { status: 200, body: docs[id] };
    if (c.verb === 'GET' && /\/docs\//.test(c.resId)) return { status: 404, body: {} };
    return undefined;
  } });
  const retell = require(path.join(SHARED, 'retell.js'));
  const sent = [];
  retell.signed = () => true;
  retell.api = async (method, p, body) => { sent.push({ method, path: p, body }); return { call_id: 'call_new' }; };
  retell.callLater = async (c) => { sent.push({ path: 'later', body: c }); return { id: 'camp1' }; };
  const fn = require(path.join(API, 'retellwebhook', 'index.js'));
  return { sent, calls: stubs.calls, post: async (call) => { const context = { log() {}, res: null }; await fn(context, { headers: {}, body: { event: 'call_analyzed', call }, rawBody: '{}' }); return context.res; } };
}
const saved = (h, id) => h.calls.filter(c => c.verb === 'POST' && c.body && c.body.id === id).map(c => c.body).pop();

test('each way a call can end has its own name', () => {
  installStubs({});
  const { callHow } = require(path.join(SHARED, 'outbound.js'));
  const how = (over) => callHow({ ...base, ...over });
  assert.equal(how({}), 'Answered');
  assert.equal(how({ collected_dynamic_variables: { outcome: 'wrong_number' } }), 'Wrong number');
  assert.equal(how({ collected_dynamic_variables: { outcome: 'not_starting' } }), 'Not starting');
  assert.equal(how({ collected_dynamic_variables: { outcome: 'no_response' } }), 'No response');
  assert.equal(how({ collected_dynamic_variables: { outcome: 'try_again' } }), 'Not available');
  assert.equal(how({ disconnection_reason: 'voicemail_reached' }), 'Voicemail');
  assert.equal(how({ call_analysis: { in_voicemail: true } }), 'Voicemail');
  assert.equal(how({ disconnection_reason: 'user_requested_dnc' }), 'Asked not to be called');
  assert.equal(how({ disconnection_reason: 'dial_no_answer' }), 'No answer');
  assert.equal(how({ disconnection_reason: 'inactivity' }), 'No response');
});

test("a question saved under the newer names reaches the Messages page with the person's choice and the address to use", async () => {
  const { calls } = installStubs({ cosmos: async (c) => (c.verb === 'GET' && c.resId.includes('/notices/docs/') ? { status: 404, body: {} } : undefined) });
  const outbound = require(path.join(SHARED, 'outbound.js'));
  const turns = [{ role: 'agent', content: 'What questions can I answer for you?' }, { role: 'user', content: 'Do I need to bring ID?' }, { role: 'user', content: 'email me at eli.new@example.org' }];
  await outbound.recordCall({ ...base, transcript_object: turns, collected_dynamic_variables: { question_or_message: 'Do I need to bring ID?', reply_by: 'email', reply_to: 'eli.new@example.org' } });
  const doc = calls.filter(c => c.verb === 'POST' && c.body && c.body.kind === 'outbox').map(c => c.body)[0];
  assert.deepEqual(doc.info, { name: 'Eli Emp', number: '(631) 555-0199', email: 'eli.new@example.org', question: 'Do I need to bring ID?', message: '', answerBy: 'email' });
  assert.deepEqual(doc.turns.map(t => t.info || ''), ['', 'question', 'email']);
});
test('a call back chosen with a different number keeps that number', async () => {
  const { calls } = installStubs({ cosmos: async (c) => (c.verb === 'GET' && c.resId.includes('/notices/docs/') ? { status: 404, body: {} } : undefined) });
  const outbound = require(path.join(SHARED, 'outbound.js'));
  await outbound.recordCall({ ...base, collected_dynamic_variables: { question_or_message: 'What day is payday?', reply_by: 'call', reply_to: '(631) 555-0142' } });
  const doc = calls.filter(c => c.verb === 'POST' && c.body && c.body.kind === 'outbox').map(c => c.body)[0];
  assert.equal(doc.info.answerBy, 'call'); assert.equal(doc.info.number, '(631) 555-0142'); assert.equal(doc.info.email, '');
});

test('a wrong number is saved so Riley does not call it again, and is not tried again', withSettings(RETELL, async () => {
  const h = hook();
  const r = await h.post({ ...base, collected_dynamic_variables: { outcome: 'wrong_number' } });
  assert.equal(r.status, 200); assert.equal(r.body.blocked, true); assert.equal(r.body.again, undefined);
  const list = saved(h, 'do-not-call');
  assert.equal(list.numbers[0].number, '+16315550199'); assert.equal(list.numbers[0].reason, 'wrong number'); assert.equal(list.numbers[0].name, 'Eli Emp');
  assert.equal(h.sent.length, 0);
  assert.equal(saved(h, 'ob-call-call_7').how, 'Wrong number');
}));
test('someone who asked not to be called is saved the same way', withSettings(RETELL, async () => {
  const h = hook();
  await h.post({ ...base, disconnection_reason: 'user_requested_dnc' });
  assert.equal(saved(h, 'do-not-call').numbers[0].reason, 'asked not to be called');
}));
test('a live call is not placed to a number Riley must not call', withSettings({ ...RETELL, NOTIFY_MODE: 'live' }, async () => {
  installStubs({ cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/docs/do-not-call') ? { status: 200, body: { id: 'do-not-call', numbers: [{ number: '+16315550199', reason: 'wrong number' }] } } : undefined) });
  const retell = require(path.join(SHARED, 'retell.js')); const sent = []; retell.api = async (...a) => { sent.push(a); return { call_id: 'x' }; };
  const outbound = require(path.join(SHARED, 'outbound.js'));
  const r = await outbound.placeCall({ to: '631-555-0199', name: 'Eli Emp', vars: {}, why: 'Welcome call for Eli Emp' });
  assert.deepEqual(r, { placed: false, skipped: true, reason: 'wrong number' }); assert.equal(sent.length, 0);
}));

test('voicemail is tried again later, inside calling hours, as the second of three calls', withSettings(RETELL, async () => {
  const h = hook();
  const r = await h.post({ ...base, disconnection_reason: 'voicemail_reached', metadata: { runId: 'run-e1' } });
  assert.equal(r.body.again.attempt, 2);
  const b = h.sent.find(s => s.path === 'later').body;
  assert.equal(b.to, '+16315550199'); assert.deepEqual(b.metadata, { runId: 'run-e1', attempt: 2 });
  assert.ok(b.at >= Date.now() + 3 * 3600 * 1000 - 1000);
  const hr = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date(b.at)));
  assert.ok(hr >= 9 && hr < 19, 'inside calling hours');
}));
test('the third call that reaches nobody is the last', withSettings(RETELL, async () => {
  const h = hook();
  const r = await h.post({ ...base, disconnection_reason: 'dial_no_answer', metadata: { attempt: 3 } });
  assert.deepEqual(r.body.again, { stopped: 'tried 3 times' }); assert.equal(h.sent.length, 0);
}));
test('nothing is tried again while Call is on Test, or once the first day has come', withSettings(RETELL, async () => {
  let h = hook({ live: false });
  assert.deepEqual((await h.post({ ...base, disconnection_reason: 'voicemail_reached' })).body.again, { stopped: 'Call is on Test' });
  h = hook();
  const soon = { ...base.retell_llm_dynamic_variables, start_iso: new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 10), arrival_time: '12:01 AM' };
  assert.equal((await h.post({ ...base, disconnection_reason: 'voicemail_reached', retell_llm_dynamic_variables: soon })).body.again.stopped, 'no calling hours left before their first day');
  assert.equal(h.sent.length, 0);
}));
test('an answered call, and a call that set its own call back, are not tried again', withSettings(RETELL, async () => {
  let h = hook();
  assert.equal((await h.post(base)).body.again, undefined);
  h = hook();
  const at = new Date(Date.now() + 86400000).toISOString();
  const r = await h.post({ ...base, collected_dynamic_variables: { callback_at: at, outcome: 'try_again' } });
  assert.equal(r.body.again, undefined); assert.equal(h.sent.filter(s => s.path === 'later').length, 1);
}));
test('the next business day is a weekday name', () => {
  installStubs({});
  const { nextBusinessDay } = require(path.join(SHARED, 'retell.js'));
  assert.equal(nextBusinessDay(Date.UTC(2026, 11, 18, 17)), 'Monday');   // a Friday
  assert.equal(nextBusinessDay(Date.UTC(2026, 11, 15, 17)), 'Wednesday'); // a Tuesday
});
