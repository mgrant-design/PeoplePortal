const test = require('node:test'); const assert = require('node:assert');
const path = require('path');
const { installStubs } = require('./helpers/endpoint');
const SHARED = path.join(__dirname, '..', '_shared');

function load(mode, testPhones) {
  installStubs();
  Object.assign(process.env, { RETELL_API_KEY: 'k', RETELL_FROM_NUMBER: '+16315550100', RETELL_AGENT_ID: 'agent', NOTIFY_MODE: mode, REDIRECT_PHONES: testPhones || '' });
  const retell = require(path.join(SHARED, 'retell.js')); const sent = [];
  retell.callLater = async (c) => { sent.push({ url: 'later', body: c }); return { id: 'camp1' }; };
  retell.api = async (method, url, body) => { sent.push({ url, body }); return { call_id: 'c1' }; };
  return { outbound: require(path.join(SHARED, 'outbound.js')), sent };
}
const call = { kind: 'callback', employee: { number: '(631) 555-0111', first: 'Dana', name: 'Dana Alvarez' }, other: { number: '(631) 555-0122', name: 'Sam' }, question: 'Where do I park?' };

test('live: rings the employee and hands Riley the other number', async () => {
  const { outbound, sent } = load('live');
  const r = await outbound.placeJoinCall(call);
  assert.strictEqual(r.placed, true, r.reason);
  const b = sent[0].body;
  assert.strictEqual(b.to_number, '+16315550111');
  assert.strictEqual(b.retell_llm_dynamic_variables.other_number, '+16315550122');
  assert.strictEqual(b.retell_llm_dynamic_variables.call_kind, 'callback');
  assert.strictEqual(b.retell_llm_dynamic_variables.question, 'Where do I park');
  assert.strictEqual(b.agent_override.agent.voicemail_option.action.type, 'hangup');
  assert.strictEqual(b.metadata.join, 'callback');
});
test('test mode: the other person is a test number, never the real one', async () => {
  const { outbound, sent } = load('redirect', '+16315550111,+16315550199');
  const r = await outbound.placeJoinCall(call);
  assert.strictEqual(r.redirected, true);
  assert.strictEqual(sent[0].body.retell_llm_dynamic_variables.other_number, '+16315550199');
});
test('test mode with only the employee\'s own number places nothing', async () => {
  const { outbound, sent } = load('redirect', '+16315550111');
  const r = await outbound.placeJoinCall(call);
  assert.strictEqual(r.placed, false);
  assert.strictEqual(sent.length, 0);
});
test('a later time is scheduled, not placed now', async () => {
  const { outbound, sent } = load('live');
  const r = await outbound.placeJoinCall({ ...call, at: Date.now() + 10 * 60 * 1000 });
  assert.ok(r.scheduled, r.reason); assert.strictEqual(r.planId, 'camp1');
  assert.strictEqual(sent.length, 1); assert.strictEqual(sent[0].url, 'later'); assert.strictEqual(sent[0].body.to, '+16315550111');
});
test('a call back about a question adds no entry of its own', async () => {
  const { outbound } = load('live');
  let saved = 0; const db = require(path.join(SHARED, 'cosmos.js')); const was = db.cosmos;
  db.cosmos = async (o) => { if (o.verb === 'POST') saved++; return was(o); };
  await outbound.placeJoinCall({ ...call, metadata: { entryId: 'e1' } });
  db.cosmos = was;
  assert.strictEqual(saved, 0);
});
test('a connecting call\'s status only moves forward, and a new call starts again', async () => {
  const { outbound } = load('live');
  const db = require(path.join(SHARED, 'cosmos.js')); const was = db.cosmos;
  let doc = { id: 'e1', info: {} };
  db.cosmos = async (o) => { if (o.verb === 'GET') return { status: 200, body: { ...doc, kind: 'outbox' } }; if (o.verb === 'POST') { doc = o.body; return { status: 200, body: o.body }; } return was(o); };
  await outbound.callStep('e1', 'you', 'a'); await outbound.callStep('e1', 'connected', 'a'); await outbound.callStep('e1', 'answered', 'a');
  assert.strictEqual(doc.info.live.step, 'connected');
  await outbound.callStep('e1', 'you', 'b');
  assert.strictEqual(doc.info.live.step, 'you');
  db.cosmos = was;
});
test('the text of a connected call starts after Riley connects them, with the employee on our side', () => {
  const { turnsAfterConnect } = require(path.join(SHARED, 'calltext.js'));
  const s = (start_time, media_channel, transcript) => ({ start_time, media_channel, transcript });
  assert.deepStrictEqual(turnsAfterConnect([s(1, 2, "It's Riley, from the People Portal."), s(4, 1, 'Yes.'), s(5, 2, 'Calling them now!'), s(20, 1, 'Hi Sam.'), s(22, 2, 'Hello.')]),
    [{ who: 'riley', text: 'Hi Sam.' }, { who: 'them', text: 'Hello.' }]);
});
test('each part of a call back says whose words are under it', async () => {
  const { outbound } = load('live');
  const db = require(path.join(SHARED, 'cosmos.js')), calltext = require(path.join(SHARED, 'calltext.js')); const was = db.cosmos, collect = calltext.collect;
  let doc = { id: 'e1', turns: [], info: { question: 'Where do I park', callBy: { email: 'dana@example.org', name: 'Dana A.' } } };
  db.cosmos = async (o) => { if (o.verb === 'GET') return { status: 200, body: { ...doc, kind: 'outbox' } }; if (o.verb === 'POST') { doc = o.body; return { status: 200, body: o.body }; } return was(o); };
  const said = (id, vars) => ({ call_id: id, start_timestamp: 1, retell_llm_dynamic_variables: vars, transcript_object: [{ role: 'agent', content: 'Hi' }, { role: 'user', content: 'Hello' }] });
  await outbound.threadCall('e1', said('c1', { manager_first: 'Dana', other_name: 'Sam Lee' }), 'Call back · Dana');
  await outbound.threadCall('e1', said('c2', { other_name: 'Sam Lee', original_call_id: 'c1' }), 'Riley and Sam Lee');
  await outbound.wantCallText('e1', { start: Date.now(), callId: 'c1', first: 'Dana', other: 'Sam Lee', label: 'Dana and Sam Lee' });
  calltext.collect = async () => ({ done: true, turns: [{ who: 'riley', text: 'Hi Sam.' }] });
  await outbound.pullCallText(doc);
  db.cosmos = was; calltext.collect = collect;
  const dana = { name: 'Dana A.', email: 'dana@example.org' };
  assert.deepStrictEqual(doc.turns.filter(t => t.who === 'mark').map(t => t.said), [{ them: dana }, { them: { name: 'Sam Lee' } }, { riley: dana, them: { name: 'Sam Lee' } }]);
});
