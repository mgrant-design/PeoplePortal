/* The checkpoint every message passes (api/_shared/outbound.js): unless NOTIFY_MODE is
   exactly "live", no email, text, Chat post or portal notice reaches a real person. */
const test = require('node:test'); const assert = require('node:assert');
const path = require('path');
const { loadEndpoint, installStubs } = require('./helpers/endpoint');
const SHARED = path.join(__dirname, '..', '_shared');

const DEVS = ['mgrant@puredental.com', 'ryan.grant@puredental.com'];
const dev = { id: 'd1', first: 'Dev', last: 'One', workEmail: DEVS[0], department: 'IT', jobTitle: 'Developer', location: 'Manorville', status: 'Active' };
const hal = { id: 'h1', first: 'Hal', last: 'HR', workEmail: 'hal@puredental.com', department: 'Human Resources', jobTitle: 'HR Generalist', location: 'Manorville', status: 'Active' };
const sam = { id: 'u1', first: 'Sam', last: 'Sup', workEmail: 'sam@puredental.com', department: 'Clinical Team', jobTitle: 'Team Lead', location: 'Manorville', status: 'Active' };
const eli = { id: 'e1', first: 'Eli', last: 'Emp', workEmail: 'eli@puredental.com', department: 'Clinical Team', jobTitle: 'Dental Assistant', location: 'Manorville', status: 'Active', mobile: '631-555-0199' };
const ada = { id: 'a1', first: 'Ada', last: 'Admin', workEmail: 'ada@puredental.com', department: 'IT', jobTitle: 'Systems', location: 'Manorville', status: 'Active' };
const support = { users: [{ email: 'ada@puredental.com', admin: true }], managers: [], approvers: { timeoffFinal: '', offboarding: [], offer: 'hal@puredental.com' } };

const TWILIO = { TWILIO_ACCOUNT_SID: 'ACtest', TWILIO_AUTH_TOKEN: 'tok', TWILIO_FROM: '+15550000000' };
const REAL_CHAT = { APPLICANTS_GCHAT_WEBHOOK: 'https://realchat.test/hiring', SCHEDULE_GCHAT_WEBHOOK: 'https://realchat.test/schedule' };
const TEST_CHAT = { REDIRECT_GCHAT_WEBHOOK: 'https://testchat.test/space' };
const TEST_PHONES = { REDIRECT_PHONES: '631-555-0001, (631) 555-0002' };
/* run with these settings, then put every setting back */
const withSettings = (settings, fn) => async () => {
  const before = {};
  for (const k of Object.keys(settings)) { before[k] = process.env[k]; if (settings[k] === undefined) delete process.env[k]; else process.env[k] = settings[k]; }
  try { await fn(); } finally { for (const k of Object.keys(before)) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; } }
};
const texts = (ep) => ep.net.filter(c => c.hostname === 'api.twilio.com').map(c => Object.fromEntries(new URLSearchParams(c.body)));
const chats = (ep) => ep.net.filter(c => /chat\.test$/.test(c.hostname));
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
    assert.equal(mode('Record Only'), 'record'); assert.equal(mode('record_only'), 'record'); assert.equal(mode('recordonly'), 'record');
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

test('Redirect: publishing texts only the test phones, names who it was for, and posts only to the test Chat space',
  withSettings({ NOTIFY_MODE: undefined, ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep, r } = await publish();
    const t = texts(ep);
    assert.deepEqual(t.map(x => x.To), ['+16315550001', '+16315550002']);
    assert.ok(t.every(x => x.Body.startsWith('[TEST for Eli Emp (+16315550199)] Your Pure Dental schedule for the week of Nov 2 is published. View your shifts: https://portal.test/schedule')));
    assert.deepEqual(chats(ep).map(c => c.hostname), ['testchat.test']);
    assert.match(JSON.parse(chats(ep)[0].body).text, /TEST.*would have been posted in the Schedule space[\s\S]*Schedule published/);
    assert.equal(r.body.notify.test, true);
    const box = outbox(ep);
    assert.deepEqual(box.map(b => b.channel).sort(), ['chat', 'notice', 'text']);
    const text = box.find(b => b.channel === 'text');
    assert.equal(text.outcome, 'redirected'); assert.deepEqual(text.intended, ['Eli Emp (+16315550199)']); assert.equal(text.why, 'Schedule published');
  }));

test('Redirect, before the text service approves: the test phones are not texted either; the text is recorded with the reason',
  withSettings({ NOTIFY_MODE: undefined, ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep } = await publish({ campaign: 'IN_PROGRESS' });
    assert.equal(texts(ep).length, 0);
    const text = outbox(ep).find(b => b.channel === 'text');
    assert.equal(text.outcome, 'recorded'); assert.equal(text.reason, 'waiting for the text service to approve'); assert.deepEqual(text.sentTo, []);
    assert.deepEqual(chats(ep).map(c => c.hostname), ['testchat.test']);
  }));

test('Redirect: the published-schedule notice lands in the testers\' inboxes, labelled, and not in the employee\'s',
  withSettings({ NOTIFY_MODE: 'redirect' }, async () => {
    const { ep, r } = await publish();
    const w = noticeWrites(ep);
    assert.deepEqual(w.map(c => c.partitionKey), DEVS);
    assert.ok(w.every(c => c.body.title === '[TEST for Eli Emp] Your schedule is published' && c.body.intendedFor === 'eli@puredental.com'));
    assert.deepEqual((r.context.bindings.signalRMessages || []).filter(m => m.target === 'notify').map(m => m.userId), DEVS);
  }));

test('Redirect with no test phone or Chat space set: nothing is sent anywhere, and each message is recorded with the reason',
  withSettings({ NOTIFY_MODE: 'redirect', ...TWILIO, ...REAL_CHAT }, async () => {
    const { ep } = await publish();
    assert.equal(ep.net.length, 0);
    const box = outbox(ep);
    assert.equal(box.find(b => b.channel === 'text').reason, 'No test number');
    assert.equal(box.find(b => b.channel === 'chat').reason, 'No test Chat space');
    assert.ok(box.filter(b => b.channel !== 'notice').every(b => b.outcome === 'recorded'));
  }));

test('Record Only: publishing sends nothing at all, writes no notice, and records every message',
  withSettings({ NOTIFY_MODE: 'Record Only', ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep, r } = await publish();
    assert.equal(ep.net.length, 0);
    assert.equal(noticeWrites(ep).length, 0);
    assert.equal((r.context.bindings.signalRMessages || []).filter(m => m.target === 'notify').length, 0);
    const box = outbox(ep);
    assert.deepEqual(box.map(b => b.channel).sort(), ['chat', 'notice', 'text']);
    assert.ok(box.every(b => b.outcome === 'recorded' && b.reason === 'Record Only' && b.sentTo.length === 0));
  }));

test('Live: publishing texts the employee, posts to the real Chat space, and writes their notice; the Outbox is untouched',
  withSettings({ NOTIFY_MODE: 'live', ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep } = await publish();
    assert.deepEqual(texts(ep).map(x => x.To), ['+16315550199']);
    assert.equal(texts(ep)[0].Body.includes('TEST'), false);
    assert.deepEqual(chats(ep).map(c => c.hostname), ['realchat.test']);
    assert.deepEqual(noticeWrites(ep).map(c => c.partitionKey), ['eli@puredental.com']);
    assert.equal(outbox(ep).length, 0);
  }));

test('a failed Outbox write never turns a redirected message into a real one',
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
    assert.deepEqual(chats(ep).map(c => c.hostname), ['testchat.test']);
  }));

/* ---- sending an offer to a candidate ---- */
const candidate = () => ({ id: 'c1', office: 'Manorville', name: 'Cal Cand', role: 'Hygienist', stage: 'offer', email: 'cal@example.com', phone: '(631) 555-0123', requestedByEmail: 'sam@puredental.com',
  offer: { status: 'draft', role: 'Hygienist', payType: 'Hourly', pay: '$41.50' } });
const approveOffer = async () => {
  const ep = loadEndpoint('applicants', { identity: { email: hal.workEmail }, employees: [hal, sam, ada], support, optIns: ['+16315550123'],
    cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/applicants') ? { status: 200, body: { Documents: [candidate()] } } : undefined) });
  const emails = fakeGmail();
  const r = await ep.call({ method: 'POST', headers: { host: 'portal.test' }, body: { ...candidate(), _offerAction: 'approve', offer: { ...candidate().offer, status: 'sent' } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { ep, r, emails };
};

test('Redirect: the candidate\'s offer email and text go to the testers, with the candidate named and the manager\'s copy dropped',
  withSettings({ NOTIFY_MODE: 'redirect', ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep, r, emails } = await approveOffer();
    assert.equal(emails.length, 1);
    assert.equal(emails[0].to, DEVS.join(', ')); assert.equal(emails[0].cc, undefined);
    assert.match(emails[0].subject, /^\[TEST\] Your offer from Pure Dental/);
    assert.match(emails[0].html, /TEST<\/b> — this would have gone to cal@example\.com, with a copy to sam@puredental\.com/);
    assert.deepEqual(r.body.emailResult, { sent: true, redirected: true, sentTo: DEVS });
    assert.deepEqual(texts(ep).map(x => x.To), ['+16315550001', '+16315550002']);
    assert.ok(texts(ep)[0].Body.startsWith('[TEST for Cal Cand (+16315550123)] Your offer from Pure Dental for the Hygienist position is ready, and we also emailed it to you. Review it here: https://portal.test/offersign.html?id=c1&token='));
    assert.equal(r.body.textResult.redirected, true);
    assert.deepEqual(chats(ep).map(c => c.hostname), ['testchat.test']);
    assert.deepEqual(outbox(ep).map(b => b.channel).sort(), ['chat', 'email', 'text']);
    assert.deepEqual(outbox(ep).find(b => b.channel === 'email').intended, ['cal@example.com', 'cc sam@puredental.com']);
  }));

test('Record Only: an approved offer emails and texts nobody, and the answer says each was recorded',
  withSettings({ NOTIFY_MODE: 'record', ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep, r, emails } = await approveOffer();
    assert.equal(emails.length, 0); assert.equal(ep.net.length, 0);
    assert.equal(r.body.emailResult.sent, false); assert.equal(r.body.emailResult.recorded, true);
    assert.equal(r.body.textResult.sent, false); assert.equal(r.body.textResult.recorded, true);
    assert.equal(r.body.notify.gchat, false); assert.equal(r.body.notify.recorded, true);
    assert.equal(outbox(ep).length, 3);
    // the Outbox copy of the email carries the signing link, so the offer can still be tried
    assert.match(outbox(ep).find(b => b.channel === 'email').body, /offersign\.html\?id=c1&token=/);
  }));

test('Live: the offer email goes to the candidate with the manager copied',
  withSettings({ NOTIFY_MODE: 'live', ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep, emails } = await approveOffer();
    assert.equal(emails[0].to, 'cal@example.com'); assert.equal(emails[0].cc, 'sam@puredental.com');
    assert.equal(emails[0].subject.includes('TEST'), false);
    assert.deepEqual(texts(ep).map(x => x.To), ['+16315550123']);
    assert.deepEqual(chats(ep).map(c => c.hostname), ['realchat.test']);
  }));

test('REDIRECT_EMAILS replaces the built-in test inboxes', withSettings({ NOTIFY_MODE: 'redirect', REDIRECT_EMAILS: 'qa@puredental.com' }, async () => {
  const { emails } = await approveOffer();
  assert.equal(emails[0].to, 'qa@puredental.com');
}));

/* ---- a notice one person sends another ---- */
const sendNotice = (from, toEmail) => {
  const ep = loadEndpoint('notify', { identity: { email: from.workEmail }, employees: [dev, hal, sam, eli, ada], support });
  return ep.call({ method: 'POST', body: { toEmail, title: 'Hello', body: 'A note' } }).then(r => ({ ep, r }));
};
test('Redirect: a notice addressed to a tester is delivered to them as written', withSettings({ NOTIFY_MODE: 'redirect' }, async () => {
  const { ep, r } = await sendNotice(ada, DEVS[0]);
  assert.equal(r.status, 200);
  assert.deepEqual(noticeWrites(ep).map(c => [c.partitionKey, c.body.title]), [[DEVS[0], 'Hello']]);
  assert.equal(outbox(ep).length, 0);
}));
test('Redirect: a notice addressed to anyone else goes to the testers instead', withSettings({ NOTIFY_MODE: 'redirect' }, async () => {
  const { ep, r } = await sendNotice(ada, 'eli@puredental.com');
  assert.equal(r.status, 200);
  assert.deepEqual(noticeWrites(ep).map(c => c.partitionKey), DEVS);
  assert.equal(noticeWrites(ep).some(c => c.partitionKey === 'eli@puredental.com'), false);
  assert.equal(outbox(ep)[0].channel, 'notice'); assert.deepEqual(outbox(ep)[0].intended, ['Eli Emp (eli@puredental.com)']);
}));

/* ---- the Outbox page ---- */
const boxDocs = [
  { id: 'ob-1', kind: 'outbox', at: '2026-12-01T10:00:00.000Z', channel: 'text', outcome: 'recorded', intended: ['Eli Emp'], body: 'older' },
  { id: 'ob-2', kind: 'outbox', at: '2026-12-02T10:00:00.000Z', channel: 'chat', outcome: 'redirected', intended: ['Hiring space'], body: 'newer' },
];
const outboxPage = (email, extra = {}) => loadEndpoint('outbox', { identity: { email }, employees: [dev, hal, sam, eli, ada], support,
  cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/notices') && c.partitionKey === '~outbox' ? { status: 200, body: { Documents: boxDocs } } : undefined), ...extra });

test('only an administrator opens the Outbox', async () => {
  assert.equal((await outboxPage(sam.workEmail).call({ method: 'GET' })).status, 403);
  assert.equal((await outboxPage(hal.workEmail).call({ method: 'POST', body: { action: 'clear' } })).status, 403);
});
test('the Outbox lists the newest message first and reports the setting and the test addresses',
  withSettings({ NOTIFY_MODE: undefined, ...TEST_PHONES, ...TEST_CHAT }, async () => {
    const r = await outboxPage(ada.workEmail).call({ method: 'GET' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.entries.map(e => e.id), ['ob-2', 'ob-1']);
    assert.equal(r.body.status.modeLabel, 'Redirect');
    assert.deepEqual(r.body.status.testEmails, DEVS);
    assert.deepEqual(r.body.status.testPhones, ['+16315550001', '+16315550002']);
    assert.equal(r.body.status.testChat, true);
    assert.equal(JSON.stringify(r.body).includes('testchat.test'), false);   // the Chat address itself stays on the server
  }));
/* ---- the Test mode switch on the Outbox page ---- */
const switchSaid = (live) => ({ status: 200, body: { id: 'outbound-mode', type: 'outbound-mode', live } });
const modeDoc = (ep) => ep.calls.filter(c => c.verb === 'POST' && c.resId.endsWith('/appState') && c.body && c.body.id === 'outbound-mode').map(c => c.body);
test('an administrator turns Test mode off and on from the Outbox page, and the answer is saved with who gave it',
  withSettings({ NOTIFY_MODE: undefined }, async () => {
    const ep = outboxPage(ada.workEmail);
    let r = await ep.call({ method: 'POST', body: { action: 'setTestMode', testMode: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await ep.call({ method: 'POST', body: { action: 'setTestMode', testMode: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const saved = modeDoc(ep);
    assert.deepEqual(saved.map(d => d.live), [true, false]);
    assert.ok(saved.every(d => d.updatedBy === 'ada@puredental.com' && d.type === 'outbound-mode'));
  }));
test('only an administrator can use the Test mode switch, and it needs a plain true or false', async () => {
  const set = (who, testMode) => outboxPage(who).call({ method: 'POST', body: { action: 'setTestMode', testMode } });
  assert.equal((await set(hal.workEmail, false)).status, 403); assert.equal((await set(sam.workEmail, false)).status, 403);
  const r = await set(ada.workEmail, 'no'); assert.equal(r.status, 400);
  assert.equal(modeDoc(outboxPage(hal.workEmail)).length, 0);
});
test('the page is told the answer: Test mode off reads as Live', withSettings({ NOTIFY_MODE: undefined }, async () => {
  const get = async (saved) => (await outboxPage(ada.workEmail, { cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/appState/docs/outbound-mode') ? saved : undefined) }).call({ method: 'GET' })).body.status.mode;
  assert.equal(await get(undefined), 'redirect'); assert.equal(await get(switchSaid(true)), 'live'); assert.equal(await get(switchSaid(false)), 'redirect');
}));
test('the saved switch decides over NOTIFY_MODE: off with nothing set sends for real, on with "live" set does not',
  withSettings({ NOTIFY_MODE: undefined, ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const real = await publish({ saved: switchSaid(true) });
    assert.deepEqual(texts(real.ep).map(x => x.To), ['+16315550199']); assert.equal(outbox(real.ep).length, 0);
    process.env.NOTIFY_MODE = 'live';
    const test = await publish({ saved: switchSaid(false) });
    assert.deepEqual(texts(test.ep).map(x => x.To), ['+16315550001', '+16315550002']);
    assert.ok(texts(test.ep).every(x => x.Body.startsWith('[TEST for Eli Emp')));
  }));
test('a switch that cannot be read counts as Test mode, even with NOTIFY_MODE set to live',
  withSettings({ NOTIFY_MODE: 'live', ...TWILIO, ...REAL_CHAT, ...TEST_CHAT, ...TEST_PHONES }, async () => {
    const { ep } = await publish({ saved: { status: 500, body: {} } });
    assert.ok(texts(ep).every(x => x.Body.startsWith('[TEST for Eli Emp')));
    assert.deepEqual(chats(ep).map(c => c.hostname), ['testchat.test']);
  }));
test('with the switch off the sample messages are refused, as they are for Live', withSettings({ NOTIFY_MODE: undefined }, async () => {
  const ep = outboxPage(ada.workEmail, { cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/appState/docs/outbound-mode') ? switchSaid(true) : undefined) });
  assert.equal((await ep.call({ method: 'POST', body: { action: 'test' } })).status, 400);
}));

/* ---- the test addresses saved from the Outbox page ---- */
const savedDoc = (ep) => (ep.calls.find(c => c.verb === 'POST' && c.resId.endsWith('/appState')) || {}).body;
test('an administrator saves the test phones and Chat link, and the link is never sent back', withSettings({ NOTIFY_MODE: 'redirect' }, async () => {
  const ep = outboxPage(ada.workEmail);
  const r = await ep.call({ method: 'POST', body: { action: 'saveTest', phones: ['631-555-0001', '(631) 555-0002'], chat: 'https://chat.googleapis.com/v1/spaces/AAA/messages?key=k&token=t' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(savedDoc(ep).phones, ['+16315550001', '+16315550002']);
  assert.equal(savedDoc(ep).id, 'outbound-test'); assert.equal(savedDoc(ep).updatedBy, 'ada@puredental.com');
  assert.deepEqual(r.body.status.testPhones, ['+16315550001', '+16315550002']); assert.equal(r.body.status.testChat, true);
  assert.equal(JSON.stringify(r.body).includes('googleapis'), false);
}));
test('a bad phone number, an outside email, or a link that is not a Chat webhook is refused in plain words', async () => {
  const save = (b) => outboxPage(ada.workEmail).call({ method: 'POST', body: { action: 'saveTest', ...b } });
  let r = await save({ phones: ['12345'] }); assert.equal(r.status, 400); assert.match(r.body.error, /12345 is not a US mobile number/);
  r = await save({ emails: ['someone@gmail.com'] }); assert.equal(r.status, 400); assert.match(r.body.error, /not a company email address/);
  r = await save({ chat: 'https://example.com/hook' }); assert.equal(r.status, 400); assert.match(r.body.error, /not a Google Chat webhook link/);
});
test('saving phones alone keeps the saved Chat link', async () => {
  const ep = outboxPage(ada.workEmail, { cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/appState/docs/outbound-test') ? { status: 200, body: { id: 'outbound-test', type: 'outbound-test', phones: [], chat: 'https://chat.googleapis.com/v1/spaces/KEEP' } } : undefined) });
  await ep.call({ method: 'POST', body: { action: 'saveTest', phones: ['631-555-0009'] } });
  assert.equal(savedDoc(ep).chat, 'https://chat.googleapis.com/v1/spaces/KEEP'); assert.deepEqual(savedDoc(ep).phones, ['+16315550009']);
});
test('the saved test addresses are where a redirected publish goes, ahead of the settings',
  withSettings({ NOTIFY_MODE: 'redirect', ...TWILIO, ...TEST_PHONES, ...TEST_CHAT }, async () => {
    const ep = loadEndpoint('schedule', { identity: { email: sam.workEmail }, employees: [sam, eli], support: { users: [], managers: [] }, optIns: ['+16315550199'],
      cosmos: async (c) => {
        if (c.verb === 'GET' && c.resId.endsWith('/appState/docs/outbound-test')) return { status: 200, body: { id: 'outbound-test', type: 'outbound-test', emails: [], phones: ['+16315550777'], chat: 'https://savedchat.test/space' } };
        if (c.verb === 'GET' && c.resId.endsWith('/schedules')) return { status: 200, body: { Documents: weeks } };
        if (c.verb === 'GET' && c.resId.includes('/schedules/docs/')) return { status: 200, body: weeks[0] };
        return undefined;
      } });
    const r = await ep.call({ method: 'POST', headers: { host: 'portal.test' }, body: { action: 'publish', office: 'Manorville', weekKey: '2026-11-02' } });
    assert.equal(r.status, 200);
    assert.deepEqual(texts(ep).map(x => x.To), ['+16315550777']);
    assert.deepEqual(chats(ep).map(c => c.hostname), ['savedchat.test']);
  }));
test('sample messages go through the checkpoint to the test addresses', withSettings({ NOTIFY_MODE: 'redirect', ...TWILIO, ...TEST_PHONES, ...TEST_CHAT }, async () => {
  const ep = outboxPage(ada.workEmail);
  const emails = fakeGmail();
  const r = await ep.call({ method: 'POST', body: { action: 'test' } });
  assert.equal(r.status, 200);
  assert.equal(emails[0].to, DEVS.join(', '));
  assert.deepEqual(texts(ep).map(x => x.To), ['+16315550001', '+16315550002']);
  assert.deepEqual(chats(ep).map(c => c.hostname), ['testchat.test']);
}));
test('sample messages are refused while the portal is Live', withSettings({ NOTIFY_MODE: 'live', ...TWILIO, ...REAL_CHAT }, async () => {
  const ep = outboxPage(ada.workEmail);
  const r = await ep.call({ method: 'POST', body: { action: 'test' } });
  assert.equal(r.status, 400); assert.equal(ep.net.length, 0);
}));
test('Delete all removes every Outbox message', async () => {
  const ep = outboxPage(ada.workEmail);
  const r = await ep.call({ method: 'POST', body: { action: 'clear' } });
  assert.deepEqual(r.body, { ok: true, cleared: 2 });
  assert.deepEqual(ep.calls.filter(c => c.verb === 'DELETE').map(c => [c.resId.split('/').pop(), c.partitionKey]), [['ob-1', '~outbox'], ['ob-2', '~outbox']]);
});

/* ---- the nightly cleanup's dry run ---- */
const DAY = 24 * 60 * 60 * 1000;
const oldApplicant = { id: 'old1', office: 'Manorville', name: 'Old Cand', rejected: true, rejectedAt: Date.now() - 4 * 365 * DAY };
const recentApplicant = { id: 'new1', office: 'Manorville', name: 'New Cand', rejected: true, rejectedAt: Date.now() - 30 * DAY };
const cleanup = (query) => {
  const ep = loadEndpoint('retentionCleanup', { identity: null, employees: [eli], support: { users: [], managers: [] },
    cosmos: async (c) => (c.verb === 'GET' && c.resId.endsWith('/applicants') ? { status: 200, body: { Documents: [oldApplicant, recentApplicant] } } : c.verb === 'DELETE' ? { status: 204, body: {} } : undefined) });
  return ep.call({ method: 'POST', query, headers: { 'x-retention-secret': 'test-secret' }, token: '' }).then(r => ({ ep, r }));
};
const withSecret = (fn) => withSettings({ RETENTION_JOB_SECRET: 'test-secret' }, fn);
const writes = (ep) => ep.calls.filter(c => c.verb === 'DELETE' || c.verb === 'POST');

test('the cleanup\'s dry run reports what it would delete and deletes nothing', withSecret(async () => {
  const { ep, r } = await cleanup({ dryRun: '1' });
  assert.equal(r.status, 200); assert.equal(r.body.dryRun, true);
  assert.deepEqual(r.body.applicantIds, ['old1']);
  assert.match(r.body.summary, /^DRY RUN.*nothing was deleted: would delete 1 applicant,/);
  assert.deepEqual(writes(ep), []);
}));
test('a dry run on a pretend date shows what that day would remove', withSecret(async () => {
  const future = new Date(Date.now() + 3 * 365.25 * DAY).toISOString().slice(0, 10);
  const { ep, r } = await cleanup({ dryRun: '1', asOf: future });
  assert.deepEqual(r.body.applicantIds, ['old1', 'new1']); assert.equal(r.body.asOf, future);
  assert.deepEqual(writes(ep), []);
}));
test('a pretend date is refused without a dry run, so it can never delete a real record', withSecret(async () => {
  const { ep, r } = await cleanup({ asOf: '2099-01-01' });
  assert.equal(r.status, 400); assert.deepEqual(writes(ep), []);
}));
test('a real run still deletes what has expired', withSecret(async () => {
  const { ep, r } = await cleanup({});
  assert.equal(r.status, 200); assert.equal(r.body.dryRun, undefined);
  assert.deepEqual(ep.calls.filter(c => c.verb === 'DELETE').map(c => c.resId.split('/').pop()), ['old1']);
}));
