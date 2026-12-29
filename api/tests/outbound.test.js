/* The checkpoint every message passes (api/_shared/outbound.js): each of email, text, call
   and Google Chat has its own Test/Live switch, a Test channel reaches only its test
   destination, and every message is saved for the Messages page. */
const test = require('node:test'); const assert = require('node:assert');
const path = require('path');
const { loadEndpoint, installStubs } = require('./helpers/endpoint');
const SHARED = path.join(__dirname, '..', '_shared');

/* the test addresses saved in the Outbox */
const SAVED = ['qa@puredental.com', 'qa2@puredental.com'];
const savedTest = (emails = SAVED) => async (c) => (c.verb === 'GET' && c.resId.endsWith('/appState/docs/outbound-test') ? { status: 200, body: { id: 'outbound-test', type: 'outbound-test', emails } } : undefined);
const dev = { id: 'd1', first: 'Dev', last: 'One', workEmail: require('../_shared/access-rules').DEVELOPERS[0], department: 'IT', jobTitle: 'Developer', location: 'Manorville', status: 'Active' };
const hal = { id: 'h1', first: 'Hal', last: 'HR', workEmail: 'hal@puredental.com', department: 'Human Resources', jobTitle: 'HR Generalist', location: 'Manorville', status: 'Active' };
const sam = { id: 'u1', first: 'Sam', last: 'Sup', workEmail: 'sam@puredental.com', department: 'Clinical Team', jobTitle: 'Team Lead', location: 'Manorville', status: 'Active' };
const eli = { id: 'e1', first: 'Eli', last: 'Emp', workEmail: 'eli@puredental.com', department: 'Clinical Team', jobTitle: 'Dental Assistant', location: 'Manorville', status: 'Active', mobile: '631-555-0199' };
const ada = { id: 'a1', first: 'Ada', last: 'Admin', workEmail: 'ada@puredental.com', department: 'IT', jobTitle: 'Systems', location: 'Manorville', status: 'Active' };
const support = { users: [{ email: 'ada@puredental.com', admin: true }], managers: [], approvers: { timeoffFinal: '', offboarding: [], offer: 'hal@puredental.com' } };

const TWILIO = { TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'tok', TWILIO_FROM: '+15550000000' };
const REAL_CHAT = { APPLICANTS_GCHAT_WEBHOOK: 'https://chat.googleapis.com/v1/spaces/AAAAhiring1/messages?key=k&token=t', SCHEDULE_GCHAT_WEBHOOK: 'https://chat.googleapis.com/v1/spaces/AAAAsched01/messages?key=k&token=t' };
const TEST_CHAT = { REDIRECT_GCHAT_SPACE: 'spaces/AAAAtest01' };
const TEST_PHONES = { REDIRECT_PHONES: '631-555-0001, (631) 555-0002' };
/* run with these settings, then put every setting back */
const withSettings = (settings, fn) => async () => {
  const before = {};
  for (const k of Object.keys(settings)) { before[k] = process.env[k]; if (settings[k] === undefined) delete process.env[k]; else process.env[k] = settings[k]; }
  try { await fn(); } finally { for (const k of Object.keys(before)) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; } }
};
const texts = (ep) => ep.net.filter(c => c.hostname === 'api.twilio.com').map(c => Object.fromEntries(new URLSearchParams(c.body)));
const chats = (ep) => ep.net.filter(c => c.hostname === 'chat.googleapis.com');
const outbox = (ep) => ep.calls.filter(c => c.verb === 'POST' && c.resId.endsWith('/notices') && c.body.kind === 'outbox').map(c => c.body);
const noticeWrites = (ep) => ep.calls.filter(c => c.verb === 'POST' && c.resId.endsWith('/notices') && c.body.kind === 'notice');
/* stand in for Gmail; returns the list of emails "sent" */
const fakeGmail = () => { const sent = []; require(path.join(SHARED, 'email.js')).sendEmail = async (m) => { sent.push(m); return { sent: true }; }; return sent; };

/* ---- the setting ---- */
test('with no setting, or one that is misspelled, the portal redirects; only "live" is Live', () => {
  const mode = (v) => { if (v === undefined) delete process.env.NOTIFY_MODE; else process.env.NOTIFY_MODE = v; installStubs(); return require(path.join(SHARED, 'outbound.js')).mode(); };
  const before = process.env.NOTIFY_MODE;
  try {
    assert.equal(mode(undefined), 'redirect'); assert.equal(mode(''), 'redirect');
    assert.equal(mode('liv'), 'redirect'); assert.equal(mode('on'), 'redirect'); assert.equal(mode('production'), 'redirect');
    assert.equal(mode('Redirect'), 'redirect');
    assert.equal(mode('live'), 'live'); assert.equal(mode(' LIVE '), 'live');
  } finally { process.env.NOTIFY_MODE = before; }
});

/* ---- publishing a schedule ---- */
const weeks = [{ id: '2026-11-02__Manorville', office: 'Manorville', weekKey: '2026-11-02', published: true, shifts: [{ id: 's1', empId: 'e1', date: '2026-11-03', start: '08:00', end: '16:00' }] }];
const publish = async ({ campaign, saved } = {}) => {
  const ep = loadEndpoint('schedule', { identity: { email: sam.workEmail }, employees: [sam, eli], support: { users: [], managers: [] }, optIns: ['+16315550199'], ...(campaign ? { campaign } : {}),
    cosmos: async (c) => {
      if (saved && c.verb === 'GET' && c.resId.endsWith('/appState/docs/outbound-mode')) return saved;
      if (c.verb === 'GET' && c.resId.endsWith('/schedules')) return { status: 200, body: { Documents: weeks } };
      if (c.verb === 'GET' && c.resId.includes('/schedules/docs/')) return { status: 200, body: weeks[0] };
      return undefined;
    } });
  const r = await ep.call({ method: 'POST', headers: { host: 'portal.test' }, body: { action: 'publish', office: 'Manorville', weekKey: '2026-11-02' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { ep, r };
};

const TEST_SPACE = '/v1/spaces/AAAAtest01/messages', SCHEDULE_SPACE = '/v1/spaces/AAAAsched01/messages', HIRING_SPACE = '/v1/spaces/AAAAhiring1/messages';

test('Test: publishing texts only the test phones, adds nothing to the words, and posts only to the test Chat space',
  withSettings({ NOTIFY_MODE: undefined, ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep, r } = await publish();
    const t = texts(ep);
    assert.deepEqual(t.map(x => x.To), ['+16315550001', '+16315550002']);
    assert.ok(t.every(x => x.Body.startsWith('Your Pure Dental schedule for the week of Nov 2 is published. View your shifts: https://portal.test/schedule')));
    assert.deepEqual(chats(ep).map(c => c.path), [TEST_SPACE]);
    assert.match(JSON.parse(chats(ep)[0].body).text, /^(?![\s\S]*TEST)[\s\S]*Schedule published/);
    assert.equal(r.body.notify.test, true);
    const box = outbox(ep);
    assert.deepEqual(box.map(b => b.channel).sort(), ['chat', 'text']);
    const text = box.find(b => b.channel === 'text');
    assert.equal(text.outcome, 'redirected'); assert.equal(text.mode, 'redirect'); assert.deepEqual(text.intended, ['Eli Emp (+16315550199)']); assert.equal(text.why, 'Schedule published');
    assert.deepEqual(text.people, [{ name: 'Eli Emp', email: 'eli@puredental.com', phone: '+16315550199' }]);
  }));

test('Test, before the text service approves: the test phones are not texted either; the text is saved with the reason',
  withSettings({ NOTIFY_MODE: undefined, ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep } = await publish({ campaign: 'IN_PROGRESS' });
    assert.equal(texts(ep).length, 0);
    const text = outbox(ep).find(b => b.channel === 'text');
    assert.equal(text.outcome, 'recorded'); assert.equal(text.reason, 'waiting for the text service to approve'); assert.deepEqual(text.sentTo, []);
    assert.deepEqual(chats(ep).map(c => c.path), [TEST_SPACE]);
  }));

test('a portal notice always goes to the person it is for, whatever the switches say',
  withSettings({ NOTIFY_MODE: 'redirect' }, async () => {
    const { ep, r } = await publish();
    const w = noticeWrites(ep);
    assert.deepEqual(w.map(c => c.partitionKey), ['eli@puredental.com']);
    assert.equal(w[0].body.title, 'Your schedule is published');
    assert.deepEqual((r.context.bindings.signalRMessages || []).filter(m => m.target === 'notify').map(m => m.userId), ['eli@puredental.com']);
    assert.equal(outbox(ep).some(b => b.channel === 'notice'), false);
  }));

test('Test with no test phone or Chat space set: nothing is sent anywhere, and each message is saved with the reason',
  withSettings({ NOTIFY_MODE: 'redirect', ...TWILIO, ...REAL_CHAT }, async () => {
    const { ep } = await publish();
    assert.equal(ep.net.length, 0);
    const box = outbox(ep);
    assert.equal(box.find(b => b.channel === 'text').reason, 'No test number');
    assert.equal(box.find(b => b.channel === 'chat').reason, 'No test Chat space');
    assert.ok(box.every(b => b.outcome === 'recorded'));
  }));

test('Live: publishing texts the employee, posts to the real Chat space, and saves both in full',
  withSettings({ NOTIFY_MODE: 'live', ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep } = await publish();
    assert.deepEqual(texts(ep).map(x => x.To), ['+16315550199']);
    assert.deepEqual(chats(ep).map(c => c.path), [SCHEDULE_SPACE]);
    assert.deepEqual(noticeWrites(ep).map(c => c.partitionKey), ['eli@puredental.com']);
    const box = outbox(ep);
    assert.deepEqual(box.map(b => [b.channel, b.mode, b.outcome]).sort(), [['chat', 'live', 'sent'], ['text', 'live', 'sent']]);
    assert.equal(box.find(b => b.channel === 'text').body, texts(ep)[0].Body);
    assert.deepEqual(box.find(b => b.channel === 'text').sentTo, ['+16315550199']);
  }));

test('a message that could not be saved is never sent the wrong way',
  withSettings({ NOTIFY_MODE: 'redirect', ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const ep = loadEndpoint('schedule', { identity: { email: sam.workEmail }, employees: [sam, eli], support: { users: [], managers: [] }, optIns: ['+16315550199'],
      cosmos: async (c) => {
        if (c.verb === 'POST' && c.body && c.body.kind === 'outbox') return { status: 500, body: {} };
        if (c.verb === 'GET' && c.resId.endsWith('/schedules')) return { status: 200, body: { Documents: weeks } };
        if (c.verb === 'GET' && c.resId.includes('/schedules/docs/')) return { status: 200, body: weeks[0] };
        return undefined;
      } });
    const r = await ep.call({ method: 'POST', headers: { host: 'portal.test' }, body: { action: 'publish', office: 'Manorville', weekKey: '2026-11-02' } });
    assert.equal(r.status, 200);
    assert.deepEqual(texts(ep).map(x => x.To), ['+16315550001', '+16315550002']);
    assert.deepEqual(chats(ep).map(c => c.path), [TEST_SPACE]);
  }));

/* ---- one switch per channel ---- */
const switches = (channels, live) => ({ status: 200, body: { id: 'outbound-mode', type: 'outbound-mode', ...(live === undefined ? {} : { live }), ...(channels ? { channels } : {}) } });
test('each channel follows its own switch: Text on Live and Google Chat on Test',
  withSettings({ NOTIFY_MODE: undefined, ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep } = await publish({ saved: switches({ text: true, chat: false }) });
    assert.deepEqual(texts(ep).map(x => x.To), ['+16315550199']);
    assert.deepEqual(chats(ep).map(c => c.path), [TEST_SPACE]);
  }));
test('a channel whose switch has not been used follows the single switch that came before',
  withSettings({ NOTIFY_MODE: undefined, ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep } = await publish({ saved: switches({ chat: false }, true) });
    assert.deepEqual(texts(ep).map(x => x.To), ['+16315550199']);
    assert.deepEqual(chats(ep).map(c => c.path), [TEST_SPACE]);
  }));
test('with no switch ever used, NOTIFY_MODE decides for all four',
  withSettings({ NOTIFY_MODE: undefined, ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const test = await publish();
    assert.deepEqual(texts(test.ep).map(x => x.To), ['+16315550001', '+16315550002']);
    process.env.NOTIFY_MODE = 'live';
    const real = await publish();
    assert.deepEqual(texts(real.ep).map(x => x.To), ['+16315550199']);
  }));
test('when the switches cannot be read nothing is sent to anyone, and each message is saved as failed',
  withSettings({ NOTIFY_MODE: 'live', ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep } = await publish({ saved: { status: 500, body: {} } });
    assert.equal(chats(ep).length + texts(ep).length, 0);
    assert.deepEqual(outbox(ep).map(b => [b.channel, b.outcome]).sort(), [['chat', 'failed'], ['text', 'failed']]);
    assert.ok(outbox(ep).every(b => /could not be read/.test(b.reason)));
  }));

/* ---- sending an offer to a candidate ---- */
const candidate = () => ({ id: 'c1', office: 'Manorville', name: 'Cal Cand', role: 'Hygienist', stage: 'offer', email: 'cal@example.com', phone: '(631) 555-0123', requestedByEmail: 'sam@puredental.com',
  offer: { status: 'draft', role: 'Hygienist', payType: 'Hourly', pay: '$41.50', startDate: '2027-01-04' } });
const approveOffer = async (testEmails) => {
  const ep = loadEndpoint('applicants', { identity: { email: hal.workEmail }, employees: [hal, sam, ada], support, optIns: ['+16315550123'],
    cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/applicants') ? { status: 200, body: { Documents: [candidate()] } } : savedTest(testEmails)(c)) });
  const emails = fakeGmail();
  const r = await ep.call({ method: 'POST', headers: { host: 'portal.test' }, body: { ...candidate(), _offerAction: 'approve', offer: { ...candidate().offer, status: 'sent' } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { ep, r, emails };
};

test('Test: the candidate\'s offer email and text go to the test destinations, with nothing added',
  withSettings({ NOTIFY_MODE: 'redirect', ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep, r, emails } = await approveOffer();
    assert.equal(emails.length, 1);
    assert.equal(emails[0].to, SAVED.join(', ')); assert.equal(emails[0].cc, undefined);
    assert.match(emails[0].subject, /^Your offer from Pure Dental/);
    assert.doesNotMatch(emails[0].html, /TEST/);
    assert.deepEqual(r.body.emailResult, { sent: true, redirected: true, sentTo: SAVED });
    assert.deepEqual(texts(ep).map(x => x.To), ['+16315550001', '+16315550002']);
    assert.ok(texts(ep)[0].Body.startsWith('Your offer from Pure Dental for the Hygienist position is ready, and we also emailed it to you. Review it here: https://portal.test/offersign.html?id=c1&token='));
    assert.equal(r.body.textResult.redirected, true);
    assert.deepEqual(chats(ep).map(c => c.path), [TEST_SPACE]);
    assert.deepEqual(outbox(ep).map(b => b.channel).sort(), ['chat', 'email', 'text']);
    assert.deepEqual(outbox(ep).find(b => b.channel === 'email').intended, ['cal@example.com']);
    // the saved copy of the email is the whole email, signing link included
    assert.equal(outbox(ep).find(b => b.channel === 'email').body, emails[0].html);
    assert.match(outbox(ep).find(b => b.channel === 'email').body, /offersign\.html\?id=c1&amp;token=/);
  }));

test('Live: the offer email goes to the candidate alone, and is saved in full',
  withSettings({ NOTIFY_MODE: 'live', ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep, emails } = await approveOffer();
    assert.equal(emails[0].to, 'cal@example.com'); assert.equal(emails[0].cc, undefined);
    assert.deepEqual(texts(ep).map(x => x.To), ['+16315550123']);
    assert.deepEqual(chats(ep).map(c => c.path), [HIRING_SPACE]);
    const saved = outbox(ep).find(b => b.channel === 'email');
    assert.equal(saved.mode, 'live'); assert.equal(saved.outcome, 'sent'); assert.equal(saved.body, emails[0].html);
    assert.deepEqual(saved.sentTo, ['cal@example.com']);
  }));

test('Test with no test address saved: the email goes to nobody and waits in the Outbox', withSettings({ NOTIFY_MODE: 'redirect', REDIRECT_EMAILS: 'old@puredental.com' }, async () => {
  const { ep, emails } = await approveOffer([]);
  assert.equal(emails.length, 0);
  const kept = outbox(ep).find(b => b.channel === 'email');
  assert.equal(kept.outcome, 'recorded'); assert.equal(kept.reason, 'No test email'); assert.deepEqual(kept.intended, ['cal@example.com']);
}));

/* ---- a notice one person sends another ---- */
test('a notice one person sends another reaches that person while every channel is on Test', withSettings({ NOTIFY_MODE: 'redirect' }, async () => {
  const ep = loadEndpoint('notify', { identity: { email: ada.workEmail }, employees: [dev, hal, sam, eli, ada], support });
  const r = await ep.call({ method: 'POST', body: { toEmail: 'eli@puredental.com', title: 'Hello', body: 'A note' } });
  assert.equal(r.status, 200);
  assert.deepEqual(noticeWrites(ep).map(c => [c.partitionKey, c.body.title]), [['eli@puredental.com', 'Hello']]);
  assert.equal(outbox(ep).length, 0);
}));

/* ---- the Messages page ---- */
const boxDocs = [
  { id: 'ob-1', kind: 'outbox', at: '2026-12-01T10:00:00.000Z', channel: 'text', mode: 'redirect', outcome: 'redirected', people: [{ name: '', email: '', phone: '+16315550199' }], intended: ['+16315550199'], body: 'older' },
  { id: 'ob-2', kind: 'outbox', at: '2026-12-02T10:00:00.000Z', channel: 'chat', mode: 'live', outcome: 'sent', people: [], space: 'Hiring', intended: ['Hiring space'], body: 'newer' },
  { id: 'ob-3', kind: 'outbox', at: '2026-12-03T10:00:00.000Z', channel: 'email', mode: 'live', outcome: 'sent', people: [{ name: 'Eli Emp', email: 'eli@puredental.com' }, { name: 'Sam Sup', email: 'sam@puredental.com' }], intended: [], subject: 'Hi', body: 'x'.repeat(5000) },
  { id: 'ob-4', kind: 'outbox', at: '2026-12-04T10:00:00.000Z', channel: 'account', outcome: 'recorded', intended: ['eli@puredental.com'], subject: 'Would make a Google Workspace account', body: '' },
];
const outboxPage = (email, extra = {}) => loadEndpoint('outbox', { identity: { email }, employees: [dev, hal, sam, eli, ada], support, ...extra,
  cosmos: async (c) => {
    const custom = extra.cosmos ? await extra.cosmos(c) : undefined;
    if (custom !== undefined) return custom;
    if (c.verb === 'GET' && c.resId.endsWith('/notices') && c.partitionKey === '~outbox') return { status: 200, body: { Documents: boxDocs } };
    const one = c.verb === 'GET' && /\/notices\/docs\/(.+)$/.exec(c.resId);
    if (one) { const d = (extra.docs || boxDocs).find(x => x.id === one[1]); return d ? { status: 200, body: d } : { status: 404, body: {} }; }
    return undefined;
  } });

test('someone below a manager does not open Messages, and only an administrator changes a switch', async () => {
  assert.equal((await outboxPage(eli.workEmail).call({ method: 'GET' })).status, 403);
  assert.equal((await outboxPage(hal.workEmail).call({ method: 'POST', body: { action: 'setMode', channel: 'email', live: true } })).status, 403);
});
test('Messages lists emails, texts, calls and Chat posts newest first, says who each was for, and holds a long body back',
  withSettings({ NOTIFY_MODE: undefined, ...TEST_PHONES, ...TEST_CHAT }, async () => {
    const r = await outboxPage(ada.workEmail, { spaces: [{ name: 'spaces/AAAAtest01', displayName: 'Portal Tests' }] }).call({ method: 'GET' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.entries.map(e => [e.id, e.who]), [['ob-3', '2 people'], ['ob-2', 'Hiring'], ['ob-1', 'Eli Emp']]);
    assert.deepEqual(r.body.entries[0].keys, ['eli@puredental.com', 'sam@puredental.com']);
    assert.deepEqual(r.body.entries[2].keys, ['eli@puredental.com']);
    assert.equal(r.body.entries[0].long, true); assert.equal(r.body.entries[0].body, '');
    assert.equal(r.body.entries[2].body, 'older');
    assert.deepEqual(r.body.status.live, { email: false, text: false, call: false, chat: false });
    assert.deepEqual(r.body.status.testEmails, []);
    assert.deepEqual(r.body.status.testPhones, ['+16315550001', '+16315550002']);
    assert.deepEqual(r.body.status.testCallPhones, ['+16315550001', '+16315550002']);
    assert.equal(r.body.status.testChatSpaceName, 'Portal Tests');
    assert.deepEqual(r.body.people.map(p => p.name), ['Ada Admin', 'Dev One', 'Eli Emp', 'Hal HR', 'Sam Sup']);
  }));
test('a message that never went out is not listed, and one that was written back to is', async () => {
  const m = (id, outcome, x) => ({ id, kind: 'outbox', at: '2026-12-10T10:00:00.000Z', channel: 'text', mode: 'live', outcome, intended: ['Eli Emp (+16315550199)'], people: [{ name: 'Eli Emp', email: 'eli@puredental.com', phone: '+16315550199' }], body: id, ...x });
  const docs = [m('failed', 'failed', { reason: 'no answer' }), m('recorded', 'recorded', { reason: 'not signed up' }), m('answered', 'failed', { replies: [{ sid: 's', at: '2026-12-10T11:00:00.000Z', text: 'hi', from: '+16315550199' }] }), m('sent', 'sent'), m('test', 'redirected'), m('in', 'received', { direction: 'inbound' })];
  const r = await outboxPage(ada.workEmail, { cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/notices') && c.partitionKey === '~outbox' ? { status: 200, body: { Documents: docs } } : undefined) }).call({ method: 'GET' });
  assert.deepEqual(r.body.entries.map(e => e.id).sort(), ['answered', 'in', 'sent', 'test']);
});
test('messages saved before each one named its people still list, and saved notices and account actions do not', async () => {
  const old = [
    { id: 'ob-a', kind: 'outbox', at: '2026-12-10T10:00:00.000Z', channel: 'text', mode: 'redirect', outcome: 'redirected', intended: ['Eli Emp (+16315550199)'], sentTo: ['+16315550001'], body: 'hi' },
    { id: 'ob-b', kind: 'outbox', at: '2026-12-11T10:00:00.000Z', channel: 'notice', outcome: 'redirected', intended: ['Eli Emp (eli@puredental.com)'], subject: 'x', body: '' },
    { id: 'ob-c', kind: 'outbox', at: '2026-12-12T10:00:00.000Z', channel: 'chat', mode: 'redirect', outcome: 'redirected', intended: ['Hiring space'], body: 'post' },
  ];
  const ep = loadEndpoint('outbox', { identity: { email: ada.workEmail }, employees: [eli, ada], support,
    cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/notices') && c.partitionKey === '~outbox' ? { status: 200, body: { Documents: old } } : undefined) });
  const r = await ep.call({ method: 'GET' });
  assert.deepEqual(r.body.entries.map(e => [e.id, e.who, e.space, e.keys]), [['ob-c', 'Hiring', 'Hiring', []], ['ob-a', 'Eli Emp', '', ['eli@puredental.com']]]);
});
test('one message is read in full by its id', async () => {
  const r = await outboxPage(ada.workEmail).call({ method: 'GET', query: { id: 'ob-3' } });
  assert.equal(r.status, 200); assert.equal(r.body.entry.body.length, 5000); assert.equal(r.body.entry.long, false);
  assert.equal((await outboxPage(ada.workEmail).call({ method: 'GET', query: { id: 'nope' } })).status, 404);
});

/* ---- the switches on the Messages page ---- */
const modeDoc = (ep) => ep.calls.filter(c => c.verb === 'POST' && c.resId.endsWith('/appState') && c.body && c.body.id === 'outbound-mode').map(c => c.body);
test('an administrator sets one channel\'s switch, the others stay where they were, and it is saved with who did it',
  withSettings({ NOTIFY_MODE: undefined }, async () => {
    const ep = outboxPage(ada.workEmail, { cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/appState/docs/outbound-mode') ? switches({ chat: true }, false) : undefined) });
    const r = await ep.call({ method: 'POST', body: { action: 'setMode', channel: 'email', live: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const saved = modeDoc(ep);
    assert.deepEqual(saved[0].channels, { email: true, text: false, call: false, chat: true });
    assert.equal(saved[0].updatedBy, 'ada@puredental.com'); assert.equal(saved[0].type, 'outbound-mode');
  }));
test('a switch needs a real channel and a plain true or false', async () => {
  const set = (b) => outboxPage(ada.workEmail).call({ method: 'POST', body: { action: 'setMode', ...b } });
  assert.equal((await set({ channel: 'email', live: 'no' })).status, 400);
  assert.equal((await set({ channel: 'fax', live: true })).status, 400);
});

/* ---- the test destinations saved from the Messages page ---- */
const savedDoc = (ep) => (ep.calls.find(c => c.verb === 'POST' && c.resId.endsWith('/appState')) || {}).body;
test('an administrator saves the test phones, the call phones and the Chat space', withSettings({ NOTIFY_MODE: 'redirect' }, async () => {
  const ep = outboxPage(ada.workEmail);
  const r = await ep.call({ method: 'POST', body: { action: 'saveTest', phones: ['631-555-0001', '(631) 555-0002'], callPhones: '631-555-0003', chatSpace: 'spaces/AAAAtest09' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(savedDoc(ep).phones, ['+16315550001', '+16315550002']);
  assert.deepEqual(savedDoc(ep).callPhones, ['+16315550003']);
  assert.equal(savedDoc(ep).chatSpace, 'spaces/AAAAtest09');
  assert.equal(savedDoc(ep).id, 'outbound-test'); assert.equal(savedDoc(ep).updatedBy, 'ada@puredental.com');
  assert.deepEqual(r.body.status.testPhones, ['+16315550001', '+16315550002']); assert.deepEqual(r.body.status.testCallPhones, ['+16315550003']);
  assert.equal(r.body.status.testChatSpace, 'spaces/AAAAtest09');
}));
test('a bad phone number, an outside email, or something that is not a Chat space is refused in plain words', async () => {
  const save = (b) => outboxPage(ada.workEmail).call({ method: 'POST', body: { action: 'saveTest', ...b } });
  let r = await save({ phones: ['12345'] }); assert.equal(r.status, 400); assert.match(r.body.error, /12345 is not a US phone number/);
  r = await save({ emails: ['someone@gmail.com'] }); assert.equal(r.status, 400); assert.match(r.body.error, /not a company email address/);
  r = await save({ chatSpace: 'Onboarding' }); assert.equal(r.status, 400); assert.match(r.body.error, /not a Google Chat space/);
});
test('saving phones alone keeps the saved Chat space', async () => {
  const ep = outboxPage(ada.workEmail, { cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/appState/docs/outbound-test') ? { status: 200, body: { id: 'outbound-test', type: 'outbound-test', phones: [], chatSpace: 'spaces/AAAAkeep01' } } : undefined) });
  await ep.call({ method: 'POST', body: { action: 'saveTest', phones: ['631-555-0009'] } });
  assert.equal(savedDoc(ep).chatSpace, 'spaces/AAAAkeep01'); assert.deepEqual(savedDoc(ep).phones, ['+16315550009']);
});
test('the saved test destinations are where a Test publish goes, ahead of the settings',
  withSettings({ NOTIFY_MODE: 'redirect', ...TWILIO, ...TEST_PHONES, ...TEST_CHAT }, async () => {
    const ep = loadEndpoint('schedule', { identity: { email: sam.workEmail }, employees: [sam, eli], support: { users: [], managers: [] }, optIns: ['+16315550199'],
      cosmos: async (c) => {
        if (c.verb === 'GET' && c.resId.endsWith('/appState/docs/outbound-test')) return { status: 200, body: { id: 'outbound-test', type: 'outbound-test', emails: [], phones: ['+16315550777'], chatSpace: 'spaces/AAAAsaved1' } };
        if (c.verb === 'GET' && c.resId.endsWith('/schedules')) return { status: 200, body: { Documents: weeks } };
        if (c.verb === 'GET' && c.resId.includes('/schedules/docs/')) return { status: 200, body: weeks[0] };
        return undefined;
      } });
    const r = await ep.call({ method: 'POST', headers: { host: 'portal.test' }, body: { action: 'publish', office: 'Manorville', weekKey: '2026-11-02' } });
    assert.equal(r.status, 200);
    assert.deepEqual(texts(ep).map(x => x.To), ['+16315550777']);
    assert.deepEqual(chats(ep).map(c => c.path), ['/v1/spaces/AAAAsaved1/messages']);
  }));

/* ---- Send test ---- */
const eliFull = { ...eli, startDate: '2026-12-21', managerEmail: 'sam@puredental.com', personalEmail: 'eli@example.com' };
const sendTest = (channel, extra = {}) => {
  const ep = loadEndpoint('outbox', { identity: { email: ada.workEmail }, employees: [dev, hal, sam, eliFull, ada], support: { ...support, offices: [{ name: 'Manorville', address: '1 Main St', city: 'Manorville', state: 'NY' }] }, optIns: ['+16315550199'], cosmos: savedTest(), ...extra });
  const emails = fakeGmail();
  return ep.call({ method: 'POST', headers: { host: 'portal.test' }, body: { action: 'sendTest', channel, email: 'eli@puredental.com' } }).then(r => ({ ep, r, emails }));
};
test('Send test for Email sends that person\'s welcome email where the Email switch points',
  withSettings({ NOTIFY_MODE: 'redirect' }, async () => {
    const { ep, r, emails } = await sendTest('email');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(emails.length, 1); assert.equal(emails[0].to, SAVED.join(', '));
    assert.match(emails[0].html, /Welcome to the team, Eli/);
    assert.equal(r.body.result.outcome, 'test');
    const saved = outbox(ep)[0];
    assert.equal(saved.channel, 'email'); assert.deepEqual(saved.people, [{ name: 'Eli Emp', email: 'eli@example.com' }]);
    assert.equal(ep.calls.some(c => c.verb === 'POST' && c.body && c.body.type === 'onboarding-run'), false);   // no run is made or changed
  }));
test('Send test for Text and for Google Chat send the welcome text and the onboarding card',
  withSettings({ NOTIFY_MODE: 'redirect', ...TWILIO, ...TEST_PHONES, ...TEST_CHAT, ONBOARDING_GCHAT_SPACE: 'spaces/AAAAonb001' }, async () => {
    const t = await sendTest('text');
    assert.deepEqual(texts(t.ep).map(x => x.To), ['+16315550001', '+16315550002']);
    assert.match(texts(t.ep)[0].Body, /Eli/);
    const c = await sendTest('chat');
    assert.deepEqual(chats(c.ep).map(x => [x.method, x.path]), [['POST', TEST_SPACE]]);
    assert.ok(JSON.parse(chats(c.ep)[0].body).cardsV2);
    assert.deepEqual(outbox(c.ep)[0].people, [{ name: 'Eli Emp' }]);
  }));
test('Send test needs a real channel and an active person', async () => {
  const ep = outboxPage(ada.workEmail);
  assert.equal((await ep.call({ method: 'POST', body: { action: 'sendTest', channel: 'fax', email: 'eli@puredental.com' } })).status, 400);
  assert.equal((await ep.call({ method: 'POST', body: { action: 'sendTest', channel: 'email', email: 'nobody@puredental.com' } })).status, 404);
});

/* ---- Riley's calls ---- */
const riley = { call_id: 'call_1', direction: 'outbound', from_number: '+16319644528', to_number: '+16315550199', start_timestamp: Date.UTC(2026, 11, 18, 15, 18), duration_ms: 126700, disconnection_reason: 'agent_hangup',
  retell_llm_dynamic_variables: { first_name: 'Eli', last_name: 'Emp', email: 'eli@example.com', phone_number: '(631) 555-0199' },
  collected_dynamic_variables: { caller_name: 'Eli Emp', callback_number: '(631) 555-0199', question: 'What day is payday?' },
  call_analysis: { in_voicemail: false },
  transcript_object: [
    { role: 'agent', content: 'Hi Eli, this is Riley.' }, { role: 'user', content: 'Great. You know what day payday is? ' },
    { role: 'agent', content: 'What was the question?' }, { role: 'user', content: 'What day is payday? ' },
    { role: 'agent', content: 'Is (631) 555-0199 a good number to call you back on?' }, { role: 'user', content: 'Sure.' },
  ] };
test('a finished call is saved with what was said, and the caller\'s question is marked in their own words', async () => {
  const { calls } = installStubs({ cosmos: async (c) => (c.verb === 'GET' && c.resId.includes('/notices/docs/') ? { status: 404, body: {} } : undefined) });
  const outbound = require(path.join(SHARED, 'outbound.js'));
  assert.equal(await outbound.recordCall(riley), true);
  const doc = calls.filter(c => c.verb === 'POST' && c.body && c.body.kind === 'outbox').map(c => c.body)[0];
  assert.equal(doc.id, 'ob-call-call_1'); assert.equal(doc.channel, 'call'); assert.equal(doc.direction, 'outbound');
  assert.equal(doc.how, 'Answered'); assert.equal(doc.seconds, 127); assert.equal(doc.number, '+16315550199');
  assert.deepEqual(doc.turns.map(t => [t.who, t.info || '']), [['riley', ''], ['them', ''], ['riley', ''], ['them', 'question'], ['riley', ''], ['them', '']]);
  assert.deepEqual(doc.info, { name: 'Eli Emp', number: '(631) 555-0199', email: '', question: 'What day is payday?', message: '', answerBy: 'call' });
  assert.deepEqual(doc.people, [{ name: 'Eli Emp', email: 'eli@example.com', phone: '+16315550199' }]);
});
test('what was said is added to the entry saved when the call was placed, which keeps who it was for', async () => {
  const placed = { id: 'ob-call-call_1', kind: 'outbox', toEmail: '~outbox', channel: 'call', mode: 'redirect', outcome: 'redirected', why: 'Welcome call for Eli Emp', people: [{ name: 'Eli Emp', email: 'eli@example.com', phone: '+16315550199' }], intended: ['Eli Emp (631-555-0199)'], sentTo: ['+16315550001'] };
  const { calls } = installStubs({ cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/notices/docs/ob-call-call_1') ? { status: 200, body: placed } : undefined) });
  const outbound = require(path.join(SHARED, 'outbound.js'));
  await outbound.recordCall({ ...riley, to_number: '+16315550001' });
  const doc = calls.filter(c => c.verb === 'POST' && c.body && c.body.kind === 'outbox').map(c => c.body)[0];
  assert.equal(doc.mode, 'redirect'); assert.equal(doc.why, 'Welcome call for Eli Emp'); assert.deepEqual(doc.people, placed.people);
  assert.equal(doc.turns.length, 6);
});

/* ---- answering a caller's question ---- */
const asked = { id: 'ob-call-call_9', kind: 'outbox', toEmail: '~outbox', at: '2026-12-18T14:52:00.000Z', channel: 'call', mode: 'live', outcome: 'sent', people: [{ name: 'Priya Shah' }], intended: ['Priya Shah'],
  turns: [], info: { name: 'Priya Shah', number: '', email: 'priya@example.com', question: 'Do I need to bring my license on the first day?', message: '', answerBy: 'email' } };
test('a typed answer is emailed to the caller, signed with the first name and last initial, and saved on the call',
  withSettings({ NOTIFY_MODE: 'live' }, async () => {
    const ep = outboxPage(ada.workEmail, { docs: [asked] });
    const emails = fakeGmail();
    const r = await ep.call({ method: 'POST', body: { action: 'answer', id: asked.id, text: 'Yes, please bring your license and a photo ID.' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(emails[0].to, 'priya@example.com');
    assert.match(emails[0].html, /Yes, please bring your license and a photo ID\. - Ada A\./);
    const a = r.body.entry.info.answer;
    assert.equal(a.how, 'email'); assert.equal(a.text, 'Yes, please bring your license and a photo ID. - Ada A.'); assert.equal(a.byName, 'Ada A.'); assert.equal(a.by, 'ada@puredental.com');
    const saved = ep.calls.filter(c => c.verb === 'POST' && c.body && c.body.id === asked.id).pop().body;
    assert.equal(saved.info.answer.byName, 'Ada A.');
  }));
test('an answer needs words, a question, and an email address recorded on the call', async () => {
  const noEmail = { ...asked, id: 'ob-call-call_8', info: { ...asked.info, email: '' } };
  const ep = outboxPage(ada.workEmail, { docs: [asked, noEmail] });
  assert.equal((await ep.call({ method: 'POST', body: { action: 'answer', id: asked.id, text: '  ' } })).status, 400);
  assert.equal((await ep.call({ method: 'POST', body: { action: 'answer', id: 'nope', text: 'x' } })).status, 404);
  assert.equal((await ep.call({ method: 'POST', body: { action: 'answer', id: noEmail.id, text: 'x' } })).status, 400);
});
test('after a call back, Yes saves who answered and when, and No leaves the question unanswered', async () => {
  const ep = outboxPage(ada.workEmail, { docs: [asked] });
  let r = await ep.call({ method: 'POST', body: { action: 'answered', id: asked.id, answered: false } });
  assert.equal(r.status, 200); assert.equal(r.body.entry.info.answer, undefined);
  r = await ep.call({ method: 'POST', body: { action: 'answered', id: asked.id, answered: true } });
  assert.equal(r.status, 200); assert.equal(r.body.entry.info.answer.how, 'call'); assert.equal(r.body.entry.info.answer.byName, 'Ada A.');
});

/* ---- a text someone sends back ---- */
const SID = 'SM' + 'a'.repeat(32);
const replyWorld = (docs, message) => {
  const ep = loadEndpoint('textreply', { cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/notices') && c.partitionKey === '~outbox' ? { status: 200, body: { Documents: docs } } : undefined) });
  require(path.join(SHARED, 'sms.js')).fetchMessage = async (sid) => (sid === SID ? message : null);
  return ep;
};
const sentText = { id: 'ob-t1', kind: 'outbox', toEmail: '~outbox', at: '2026-12-18T15:14:00.000Z', channel: 'text', mode: 'live', outcome: 'sent', people: [{ name: 'Eli Emp', email: 'eli@puredental.com', phone: '+16315550199' }], intended: ['Eli Emp (+16315550199)'], sentTo: ['+16315550199'], body: 'Welcome, Eli!' };
const incoming = { from: '+16315550199', to: '+15550000000', body: 'Thanks! See you then.', inbound: true, at: '2026-12-18T15:20:00.000Z' };
test('a text sent back is read from the text service and saved on the text it answers', withSettings({ ...TWILIO }, async () => {
  const older = { ...sentText, id: 'ob-t0', at: '2026-12-01T15:14:00.000Z' };
  const ep = replyWorld([older, sentText], incoming);
  const r = await ep.call({ method: 'POST', token: '', body: { MessageSid: SID, From: '+19999999999', Body: 'not what the service holds' } });
  assert.equal(r.status, 200); assert.match(r.body, /<Response><\/Response>/);
  const saved = outbox(ep);
  assert.equal(saved.length, 1); assert.equal(saved[0].id, 'ob-t1');
  assert.deepEqual(saved[0].replies, [{ sid: SID, at: incoming.at, text: 'Thanks! See you then.', from: '+16315550199' }]);
}));
test('the same text reported twice is saved once, and a text from a number never texted gets its own entry', withSettings({ ...TWILIO }, async () => {
  const had = { ...sentText, replies: [{ sid: SID, at: incoming.at, text: incoming.body, from: incoming.from }] };
  const again = replyWorld([had], incoming);
  await again.call({ method: 'POST', token: '', body: { MessageSid: SID } });
  assert.equal(outbox(again).length, 0);
  const fresh = replyWorld([], incoming);
  await fresh.call({ method: 'POST', token: '', body: { MessageSid: SID } });
  const doc = outbox(fresh)[0];
  assert.equal(doc.channel, 'text'); assert.equal(doc.direction, 'inbound'); assert.equal(doc.body, ''); assert.equal(doc.replies[0].text, 'Thanks! See you then.');
  assert.deepEqual(doc.people, [{ name: '', email: '', phone: '+16315550199' }]);
}));
test('a made-up report saves nothing: no id, an id the service does not hold, a text that was not to the portal', withSettings({ ...TWILIO }, async () => {
  for (const [body, message] of [[{}, incoming], [{ MessageSid: 'SM' + 'b'.repeat(32) }, incoming], [{ MessageSid: SID }, { ...incoming, to: '+15551112222' }], [{ MessageSid: SID }, { ...incoming, inbound: false }]]) {
    const ep = replyWorld([sentText], message);
    const r = await ep.call({ method: 'POST', token: '', body });
    assert.equal(r.status, 200); assert.equal(outbox(ep).length, 0);
  }
}));
test('Messages shows the replies under a text', async () => {
  const docs = [{ ...sentText, replies: [{ sid: SID, at: incoming.at, text: incoming.body, from: incoming.from }] }];
  const ep = loadEndpoint('outbox', { identity: { email: ada.workEmail }, employees: [eli, ada], support,
    cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/notices') && c.partitionKey === '~outbox' ? { status: 200, body: { Documents: docs } } : undefined) });
  const r = await ep.call({ method: 'GET' });
  assert.deepEqual(r.body.entries[0].replies, [{ id: SID, at: incoming.at, text: 'Thanks! See you then.', who: 'Eli Emp', key: 'eli@puredental.com' }]);
});

/* ---- who reads what on the Messages page ---- */
const boss = { ...eli, id: 'mg1', first: 'Mia', last: 'Mgr', workEmail: 'mia@puredental.com', personalEmail: '', mobile: '', department: 'Front Desk', jobTitle: 'Office Manager', managerEmail: '' };
const mine = { ...eli, id: 'tm1', first: 'Tia', last: 'Team', workEmail: 'tia@puredental.com', personalEmail: 'tia@example.com', mobile: '', managerEmail: 'mia@puredental.com' };
const other = { ...eli, id: 'ot1', first: 'Otto', last: 'Other', workEmail: 'otto@puredental.com', personalEmail: '', mobile: '', managerEmail: '' };
const to = (...es) => es.map(e => ({ name: `${e.first} ${e.last}`, email: e.workEmail }));
const link = 'https://portal.test/offersign.html?id=ap1&amp;token=abc123';
const mixed = [
  { id: 'm1', channel: 'email', why: 'Shift changed', people: to(mine, other), intended: ['tia@puredental.com', 'otto@puredental.com'], subject: 'Shift', body: 'both' },
  { id: 'm2', channel: 'email', why: 'Shift changed', people: to(other), intended: ['otto@puredental.com'], subject: 'Shift', body: 'other' },
  { id: 'm3', channel: 'email', why: 'Google sign-in for Tia Team', people: [{ name: '', email: 'tia@example.com' }], intended: ['tia@example.com'], subject: 'Sign-in', body: '<td>Temporary Password</td><td style="x">Zebra-4417</td>' },
  { id: 'm4', channel: 'email', why: 'Offer sent to the candidate', applicantId: 'ap1', people: [{ name: '', email: 'rae@example.com' }], intended: ['rae@example.com'], subject: 'Your offer', body: `<p>your hourly rate will be $52.00 per hour.</p><a href="${link}">Sign Offer</a>` },
  { id: 'm5', channel: 'email', why: 'Interview email', applicantId: 'ap2', people: [{ name: '', email: 'zed@example.com' }], intended: ['zed@example.com'], subject: 'Interview', body: 'elsewhere' },
  { id: 'm6', channel: 'chat', why: '', space: 'Hiring', people: [], intended: ['Hiring space'], body: 'space' },
  { id: 'm7', channel: 'call', why: '', people: to(other), intended: ['Otto Other'], body: '', info: { question: 'Can I switch offices?', email: 'otto@example.com', answerBy: 'email' } },
].map((d, i) => ({ kind: 'outbox', mode: 'live', outcome: 'sent', at: `2026-12-0${i + 1}T10:00:00.000Z`, ...d }));
const readAs = (who) => loadEndpoint('outbox', { identity: { email: who.workEmail }, employees: [dev, hal, ada, eli, boss, mine, other], support, cosmos: async (c) => {
  if (c.verb === 'GET' && c.resId.endsWith('/applicants')) return { status: 200, body: { Documents: [{ id: 'ap1', name: 'Rae Ng', email: 'rae@example.com', office: boss.location }, { id: 'ap2', name: 'Zed Oh', email: 'zed@example.com', office: 'Another Office' }] } };
  if (c.verb === 'GET' && c.resId.endsWith('/notices') && c.partitionKey === '~outbox') return { status: 200, body: { Documents: mixed } };
  const one = c.verb === 'GET' && /\/notices\/docs\/(.+)$/.exec(c.resId);
  return one ? (mixed.find(d => d.id === one[1]) ? { status: 200, body: mixed.find(d => d.id === one[1]) } : { status: 404, body: {} }) : undefined;
} });
const byId = (r, id) => r.body.entries.find(e => e.id === id);
test('a manager reads only their own team and applicants, and nothing of the switches', async () => {
  const ep = readAs(boss), r = await ep.call({ method: 'GET' });
  assert.equal(r.status, 200); assert.deepEqual(r.body.entries.map(e => e.id), ['m4', 'm3', 'm1']);
  assert.equal(r.body.status, undefined); assert.equal(r.body.people, undefined);
  assert.doesNotMatch(JSON.stringify(r.body), /otto/i);
  assert.equal((await ep.call({ method: 'GET', query: { id: 'm2' } })).status, 404);
  for (const action of ['setMode', 'saveTest', 'sendTest', 'textAskList', 'askAgain']) assert.equal((await ep.call({ method: 'POST', body: { action, channel: 'email', live: true } })).status, 403);
  for (const action of ['answer', 'callback', 'answered']) assert.equal((await ep.call({ method: 'POST', body: { action, id: 'm7', text: 'x', number: '631-555-0100', answered: true } })).status, 404);
});
test('a starting password and a signing link are shown to nobody, and offer pay only to those with pay rights', async () => {
  for (const who of [boss, ada, hal, dev]) {
    const r = await readAs(who).call({ method: 'GET' });
    assert.doesNotMatch(JSON.stringify(r.body), /Zebra|abc123/); assert.match(byId(r, 'm3').body, /Temporary Password.*Hidden/);
    if ([hal, dev].includes(who)) assert.match(byId(r, 'm4').body, /\$52\.00 per hour/); else assert.doesNotMatch(byId(r, 'm4').body, /52/);
  }
});
test('HR reads everyone and still has no switches', async () => {
  const r = await readAs(hal).call({ method: 'GET' });
  assert.equal(r.body.entries.length, 7); assert.equal(r.body.status, undefined);
});
