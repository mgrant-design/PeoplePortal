/* api/_shared/outbound.js — the one checkpoint every message passes before it leaves the
   portal: emails, text messages, Google Chat posts and portal notices. Nothing else may
   call the email, text or Chat services (api/tests/no-copies.test.js holds that line).

   The NOTIFY_MODE setting decides what happens to a message:
     Redirect     (the default) really sent, but only to the test inbox, phones and Chat
                  space, labelled with who it would have gone to.
     Record Only  saved to the Outbox and never sent.
     Live         goes to the real person. Only the live site sets this.
   A missing or misspelled NOTIFY_MODE means Redirect, and a Redirect with no test address
   for that kind of message is recorded instead — so nothing reaches a real person unless
   NOTIFY_MODE is exactly "live".

   Where redirected messages go — the test addresses saved from the Outbox page (one
   document in appState, see TEST_DOC), else these settings, else for email the DEVELOPERS list:
     email and portal notices → REDIRECT_EMAILS (comma-separated)
     text messages            → REDIRECT_PHONES (comma-separated)
     Google Chat              → REDIRECT_GCHAT_WEBHOOK
     Google Chat app cards    → REDIRECT_GCHAT_SPACE (the test space's address)

   Every redirected or recorded message is also saved to the Outbox for the Outbox page.
   Outbox entries live in the notices container under their own partition (OUTBOX_KEY), which
   no person's inbox reads, so no new container is needed. Live messages are not saved there. */

const https = require('https');
const db = require('./cosmos');
const email = require('./email');
const sms = require('./sms');
const gchat = require('./gchat');
const optin = require('./textoptin');
const rules = require('./access-rules');
const retell = require('./retell');

const NOTICES = db.collPath('notices');
const OUTBOX_KEY = '~outbox';                 // the notices partition that holds Outbox entries
const APP = db.collPath('appState');
const TEST_DOC = 'outbound-test';             // appState document (partition /type) holding the saved test addresses
const MODE_LABEL = { live: 'Live', redirect: 'Redirect', record: 'Record Only' };
/* the Chat spaces the portal posts to, and the setting that holds each one's address */
const CHAT_SPACES = { hiring: { setting: 'APPLICANTS_GCHAT_WEBHOOK', label: 'Hiring' }, schedule: { setting: 'SCHEDULE_GCHAT_WEBHOOK', label: 'Schedule' } };
/* the spaces the Chat app posts cards in (api/_shared/gchat.js), and the setting that holds each one's address */
const APP_SPACES = { onboarding: { setting: 'ONBOARDING_GCHAT_SPACE', label: 'Onboarding' } };

function mode() {
  const raw = String(process.env.NOTIFY_MODE || '').toLowerCase().replace(/[^a-z]/g, '');
  if (raw === 'live') return 'live';
  if (raw === 'recordonly' || raw === 'record') return 'record';
  return 'redirect';
}

/* The Test mode switch on the Outbox page. Its saved answer decides; until someone has
   used the switch, the NOTIFY_MODE setting decides, as before. A read that fails counts as
   Test mode, which can only make the portal send less. Never cached, so a change takes
   effect on the next message, and turning Test mode on is never late. */
const MODE_DOC = 'outbound-mode';
async function currentMode() {
  let r;
  try { r = await db.cosmos({ verb: 'GET', resId: `${APP}/docs/${MODE_DOC}`, path: `/${APP}/docs/${MODE_DOC}`, partitionKey: MODE_DOC }); }
  catch (e) { return 'redirect'; }
  if (r && r.status === 200 && r.body && r.body.id === MODE_DOC) return r.body.live === true ? 'live' : 'redirect';
  if (r && (r.status === 404 || r.status === 200)) return mode();   // nobody has used the switch yet
  return 'redirect';
}
/* Turn Test mode off (live: true) or on (live: false). Throws a plain-words Error if it could not be saved. */
async function setLive(live, by) {
  const doc = { id: MODE_DOC, type: MODE_DOC, live: live === true, updatedBy: by, updatedAt: new Date().toISOString() };
  const r = await db.cosmos({ verb: 'POST', resId: APP, path: `/${APP}/docs`, body: doc, partitionKey: MODE_DOC, upsert: true });
  if (r.status !== 200 && r.status !== 201) throw new Error('Test mode could not be saved');
}

const listOf = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,;\n]/)).map(x => String(x || '').trim()).filter(Boolean);

/* The saved test addresses, read at most once every 20 seconds. A failed read counts as
   nothing saved, which can only make the portal send less. */
let saved = { at: 0, doc: null };
async function savedTest() {
  if (Date.now() - saved.at < 20000) return saved.doc;
  let doc = null;
  try {
    const r = await db.cosmos({ verb: 'GET', resId: `${APP}/docs/${TEST_DOC}`, path: `/${APP}/docs/${TEST_DOC}`, partitionKey: TEST_DOC });
    if (r.status === 200 && r.body && r.body.id === TEST_DOC) doc = r.body;
  } catch (e) { /* nothing saved */ }
  saved = { at: Date.now(), doc };
  return doc;
}
/* → { emails, phones, chat, chatSpace } — where redirected messages go right now */
async function testTargets() {
  const doc = (await savedTest()) || {};
  const pick = (savedList, setting) => (listOf(savedList).length ? listOf(savedList) : listOf(process.env[setting]));
  const emails = pick(doc.emails, 'REDIRECT_EMAILS').map(x => x.toLowerCase());
  return {
    emails: [...new Set(emails.length ? emails : rules.DEVELOPERS)],
    phones: [...new Set(pick(doc.phones, 'REDIRECT_PHONES').map(sms.normPhone).filter(Boolean))],
    chat: String(doc.chat || process.env.REDIRECT_GCHAT_WEBHOOK || '').trim(),
    chatSpace: gchat.spaceName(doc.chatSpace || process.env.REDIRECT_GCHAT_SPACE),
  };
}
/* Save the test addresses (the Outbox page, administrators). `chat` undefined keeps the
   saved Chat address; '' removes it. Throws a plain-words Error on a bad value. */
async function saveTestTargets({ emails, phones, chat }, by) {
  const cur = (await savedTest()) || {};
  const next = { id: TEST_DOC, type: TEST_DOC, emails: cur.emails || [], phones: cur.phones || [], chat: cur.chat || '', updatedBy: by, updatedAt: new Date().toISOString() };
  if (emails !== undefined) {
    next.emails = [...new Set(listOf(emails).map(x => x.toLowerCase()))];
    const bad = next.emails.find(x => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x) || !rules.domainAllowed(x));
    if (bad) throw new Error(`${bad} is not a company email address`);
  }
  if (phones !== undefined) {
    const bad = listOf(phones).find(x => !sms.normPhone(x));
    if (bad) throw new Error(`${bad} is not a US mobile number`);
    next.phones = [...new Set(listOf(phones).map(sms.normPhone))];
  }
  if (chat !== undefined) {
    const link = String(chat || '').trim();
    if (link && !/^https:\/\/chat\.googleapis\.com\/\S+$/.test(link)) throw new Error('That is not a Google Chat webhook link. It starts with https://chat.googleapis.com/');
    next.chat = link;
  }
  const r = await db.cosmos({ verb: 'POST', resId: APP, path: `/${APP}/docs`, body: next, partitionKey: TEST_DOC, upsert: true });
  if (r.status !== 200 && r.status !== 201) throw new Error('The test addresses could not be saved');
  saved = { at: Date.now(), doc: next };
}

/* Save one Outbox entry. Never throws: a message is never lost or sent wrong because the
   Outbox could not be written. */
async function record(entry) {
  const doc = {
    id: 'ob-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), kind: 'outbox', toEmail: OUTBOX_KEY,
    at: new Date().toISOString(), mode: await currentMode(),
    ...entry,
    subject: String(entry.subject || '').slice(0, 300),
    body: String(entry.body || '').slice(0, 8000),
  };
  try {
    const r = await db.cosmos({ verb: 'POST', resId: NOTICES, path: `/${NOTICES}/docs`, body: doc, partitionKey: OUTBOX_KEY, upsert: true });
    return r.status === 200 || r.status === 201;
  } catch (e) { return false; }
}

const people = (list) => list.filter(Boolean).join(', ');
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

/* ---- email ---- */
/* → { sent, reason?, redirected?, recorded? }. Never throws. `why` names what set it off. */
async function sendEmail({ to, cc, subject, html, fromName, replyTo, why }) {
  if (!to) return { sent: false, reason: 'no recipient' };
  const m = await currentMode();
  if (m === 'live') return email.sendEmail({ to, cc, subject, html, fromName, replyTo });
  const ccList = Array.isArray(cc) ? cc.filter(Boolean) : (cc ? [cc] : []);
  const entry = { channel: 'email', why: why || '', intended: [to, ...ccList.map(a => 'cc ' + a)], subject, body: html };
  const targets = m === 'redirect' ? (await testTargets()).emails : [];
  if (!targets.length) {
    const reason = m === 'record' ? 'Record Only' : 'No test email';
    await record({ ...entry, outcome: 'recorded', reason, sentTo: [] });
    return { sent: false, recorded: true, reason };
  }
  const banner = `<p style="padding:10px 14px;background:#fff4d6;border:1px solid #e2c36b;border-radius:6px;font-size:13px;"><b>TEST</b> — this would have gone to ${escapeHtml(to)}${ccList.length ? ', with a copy to ' + escapeHtml(people(ccList)) : ''}.</p>`;
  const r = await email.sendEmail({ to: targets.join(', '), subject: '[TEST] ' + subject, html: banner + html, fromName });
  await record({ ...entry, outcome: r.sent ? 'redirected' : 'recorded', reason: r.sent ? '' : r.reason, sentTo: r.sent ? targets : [] });
  return r.sent ? { sent: true, redirected: true, sentTo: targets } : { sent: false, recorded: true, reason: r.reason };
}

/* ---- text messages ---- */
/* Who may be texted, read fresh for each send. A text goes only to a number that has said
   yes: that is what the registration with the text service allows. An employee's own answer
   in the portal's pop-up decides for them: a yes sends to the number they confirmed there,
   a no sends nothing. A failed read counts as nobody, which can only make the portal send less. */
async function consent() {
  let docs = [];
  try { docs = await optin.listAnswers(); } catch (e) { /* nobody */ }
  return optin.consentFor(docs);
}
const NO_YES = 'not signed up for texts';
const NOT_APPROVED = 'waiting for the text service to approve';

/* May the portal ask people whether they want texts (the pop-up after sign-in, the email to
   a new applicant)? Once the text service has approved the registration, which the portal
   checks for itself, so the asking starts on its own that day and never before. */
const textingOpen = () => sms.approved();
/* where the registration stands, for the sign-up page's status answer */
const textingStatus = () => sms.registrationStatus();

/* One text each to a list of people: recipients are [{ to, name, email? }] (email for an
   employee). Only people who have said yes get it; `noYes` counts the rest. In Redirect the test phones get one text each naming
   who it would have gone to, not one per person, and only once the text service has approved. `sample` is the Outbox page's sample text,
   which is for a made-up person and only ever reaches the testers.
   → { sent: how many real people were texted, noYes, errors: [], redirected?, recorded? }. Never throws. */
async function sendTexts({ recipients, body, why, sample }) {
  const all = (recipients || []).map(r => (typeof r === 'string' ? { to: r } : r)).filter(r => r && (r.to || r.email));
  const out = { sent: 0, noYes: 0, errors: [] };
  if (!all.length) return out;
  const m = await currentMode();
  const numberFor = sample && m !== 'live' ? null : await consent();
  const list = numberFor ? all.map(r => ({ ...r, to: numberFor(r) })).filter(r => r.to) : all;
  out.noYes = all.length - list.length;
  if (m === 'live') {
    if (!list.length) return out;
    if (!sms.smsConfigured()) return { ...out, skipped: 'not configured' };
    if (!(await sms.approved())) return { ...out, skipped: NOT_APPROVED };
    for (const r of list) {
      const res = await sms.sendSms({ to: r.to, body });
      if (res.sent) out.sent++; else out.errors.push('sms ' + res.reason);
    }
    return out;
  }
  const naming = (rs) => rs.map(r => (r.name ? `${r.name} (${r.to || r.email})` : String(r.to || r.email)));
  if (!list.length) {
    await record({ channel: 'text', why: why || '', intended: naming(all), subject: '', body, outcome: 'recorded', reason: NO_YES, sentTo: [] });
    return { ...out, recorded: true, reason: NO_YES };
  }
  const intended = naming(list);
  const entry = { channel: 'text', why: why || '', intended, subject: '', body, ...(out.noYes ? { notSignedUp: naming(all.filter(r => !numberFor(r))) } : {}) };
  /* Until the text service has approved the registration, a text to ANY number, a test phone
     included, is only turned away by the carriers, so none is attempted: it is recorded. */
  if (m === 'redirect' && !(await sms.approved())) {
    await record({ ...entry, outcome: 'recorded', reason: NOT_APPROVED, sentTo: [] });
    return { ...out, recorded: true, reason: NOT_APPROVED };
  }
  const targets = m === 'redirect' ? (await testTargets()).phones : [];
  if (!targets.length) {
    const reason = m === 'record' ? 'Record Only' : 'No test number';
    await record({ ...entry, outcome: 'recorded', reason, sentTo: [] });
    return { ...out, recorded: true, reason };
  }
  const label = intended.length === 1 ? `[TEST for ${intended[0]}] ` : `[TEST for ${intended.length} people: ${people(list.slice(0, 3).map(r => r.name || r.to))}${intended.length > 3 ? ', …' : ''}] `;
  const reached = [];
  for (const phone of targets) {
    const res = await sms.sendSms({ to: phone, body: label + body });
    if (res.sent) reached.push(phone); else out.errors.push('sms ' + res.reason);
  }
  await record({ ...entry, outcome: reached.length ? 'redirected' : 'recorded', reason: reached.length ? '' : (out.errors[0] || ''), sentTo: reached });
  return reached.length ? { ...out, redirected: true, sentTo: reached } : { ...out, recorded: true, reason: out.errors[0] || '' };
}

/* one text to one person → { sent, reason?, redirected?, recorded? } */
async function sendText({ to, name, email, body, why, sample }) {
  if (!sms.normPhone(to) && !email) return { sent: false, reason: 'no mobile number on file' };
  const r = await sendTexts({ recipients: [{ to, name, email }], body, why, sample });
  if (r.noYes) return { sent: false, reason: NO_YES };
  if ((await currentMode()) === 'live') return r.sent ? { sent: true } : { sent: false, reason: r.skipped || String(r.errors[0] || 'not sent').replace(/^sms /, '') };
  if (r.redirected) return { sent: true, redirected: true, sentTo: r.sentTo };
  if (r.recorded) return { sent: false, recorded: true, reason: r.reason || 'Recorded' };
  return { sent: false, reason: 'not sent' };
}

/* ---- phone calls (Riley's welcome call, through Retell) ---- */
/* One call to one person → { placed, scheduled?, redirected?, sentTo?, recorded?, skipped?, reason?, callIds? }.
   Never throws. `vars` are what Riley says (the call flow's details), `metadata` comes back
   with the call's result, `firstDay` is the hire's first-day timestamp.
     Live      rings the person, inside calling hours only (_shared/retell.js callingTime):
               outside them the call is scheduled for the next opening, and when that would
               be at or after their first day it is skipped.
     Redirect  rings the test phones right away, any hour, with the same details.
     Record    saved to the Outbox and not placed. */
async function placeCall({ to, name, vars, why, metadata, firstDay }) {
  if (!retell.configured()) return { placed: false, reason: 'not configured' };
  const m = await currentMode();
  const who = name ? `${name} (${to || 'no number'})` : String(to || '');
  const entry = { channel: 'call', why: why || '', intended: [who], subject: "Riley's welcome call", body: Object.entries(vars || {}).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n') };
  const from = process.env.RETELL_FROM_NUMBER.trim(), agent = process.env.RETELL_AGENT_ID.trim();
  const ring = (num) => retell.api('POST', '/v2/create-phone-call', { from_number: from, to_number: num, override_agent_id: agent, retell_llm_dynamic_variables: vars, metadata });
  if (m === 'live') {
    const num = sms.normPhone(to);
    if (!num) return { placed: false, reason: 'no mobile number on file' };
    const now = Date.now(), at = retell.callingTime(now, firstDay);
    if (at === null) return { placed: false, skipped: true, reason: 'no calling hours left before their first day' };
    try {
      if (at > now + 60000) {
        await retell.api('POST', '/create-batch-call', { name: "Riley's welcome call: " + (name || num), from_number: from, trigger_timestamp: at,
          tasks: [{ to_number: num, override_agent_id: agent, retell_llm_dynamic_variables: vars, metadata }] });
        return { placed: false, scheduled: new Date(at).toISOString() };
      }
      const c = await ring(num);
      return { placed: true, callIds: [c.call_id] };
    } catch (e) { return { placed: false, reason: e.message }; }
  }
  const targets = m === 'redirect' ? (await testTargets()).phones : [];
  if (!targets.length) {
    const reason = m === 'record' ? 'Record Only' : 'No test number';
    await record({ ...entry, outcome: 'recorded', reason, sentTo: [] });
    return { placed: false, recorded: true, reason };
  }
  const reached = [], callIds = [], errors = [];
  for (const phone of targets) {
    try { const c = await ring(phone); reached.push(phone); callIds.push(c.call_id); }
    catch (e) { errors.push(e.message); }
  }
  await record({ ...entry, outcome: reached.length ? 'redirected' : 'recorded', reason: reached.length ? '' : (errors[0] || ''), sentTo: reached });
  return reached.length ? { placed: true, redirected: true, sentTo: reached, callIds } : { placed: false, recorded: true, reason: errors[0] || 'not placed' };
}

/* ---- Google Chat ---- */
function postJson(urlStr, body) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(urlStr); } catch (e) { return reject(new Error('bad url')); }
    const payload = JSON.stringify(body);
    const rq = https.request({ hostname: url.hostname, path: url.pathname + url.search, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } },
      (res) => { res.on('data', () => {}); res.on('end', () => resolve(res.statusCode)); });
    rq.on('error', reject);
    rq.setTimeout(8000, () => rq.destroy(new Error('Chat did not answer in time')));
    rq.write(payload); rq.end();
  });
}
async function post(address, text) {
  try {
    const status = await postJson(address, { text });
    return status >= 200 && status < 300 ? { posted: true } : { posted: false, error: 'gchat ' + status };
  } catch (e) { return { posted: false, error: 'gchat ' + e.message }; }
}

const chatConfigured = (space) => !!(CHAT_SPACES[space] && process.env[CHAT_SPACES[space].setting]);

/* Post to one of the portal's Chat spaces ('hiring' or 'schedule').
   → { posted, error?, skipped?, redirected?, recorded? }. Never throws. */
async function postChat(space, text, { why } = {}) {
  const def = CHAT_SPACES[space];
  if (!def) return { posted: false, error: 'unknown Chat space ' + space };
  const real = process.env[def.setting] || '';
  const m = await currentMode();
  if (m === 'live') return real ? post(real, text) : { posted: false, skipped: 'no Chat address set' };
  const entry = { channel: 'chat', why: why || '', intended: [`${def.label} space${real ? '' : ' (no address set yet)'}`], subject: '', body: text };
  const target = m === 'redirect' ? (await testTargets()).chat : '';
  if (!target) {
    const reason = m === 'record' ? 'Record Only' : 'No test Chat space';
    await record({ ...entry, outcome: 'recorded', reason, sentTo: [] });
    return { posted: false, recorded: true, skipped: reason };
  }
  const r = await post(target, `🧪 *TEST* — this would have been posted in the ${def.label} space:\n${text}`);
  await record({ ...entry, outcome: r.posted ? 'redirected' : 'recorded', reason: r.posted ? '' : r.error, sentTo: r.posted ? ['the test Chat space'] : [] });
  return r.posted ? { posted: true, redirected: true } : { ...r, recorded: true };
}

/* Post a card through the Chat app in one of its spaces ('onboarding'), and delete the card
   it replaces, so a space never holds two cards for the same thing. The new card is posted
   before the old one is deleted, so a failed post leaves the old card where it was.
   `message` is the Chat API message body ({ cardsV2 }); `summary` is plain text for the
   Outbox; `replaces` is the name of the card posted last time.
   In Test mode the card goes to the test space with a TEST line at the top.
   → { posted, message? (the new card's name, to pass as `replaces` next time), error?,
       redirected?, recorded? }. Never throws. */
async function postCard(space, message, { why, summary, replaces } = {}) {
  const def = APP_SPACES[space];
  if (!def) return { posted: false, error: 'unknown Chat space ' + space };
  const real = gchat.spaceName(process.env[def.setting]);
  const m = await currentMode();
  const swap = async (target, body) => {
    const r = await gchat.createMessage(target, body);
    if (r.posted && replaces) await gchat.deleteMessage(replaces);
    return r.posted ? { posted: true, message: r.name } : { posted: false, error: r.error };
  };
  if (m === 'live') return real ? swap(real, message) : { posted: false, error: 'chat · no space set' };
  const entry = { channel: 'chat', why: why || '', intended: [`${def.label} space${real ? '' : ' (no address set yet)'}`], subject: '', body: summary || '' };
  const target = m === 'redirect' ? (await testTargets()).chatSpace : '';
  if (!target) {
    const reason = m === 'record' ? 'Record Only' : 'No test Chat space';
    await record({ ...entry, outcome: 'recorded', reason, sentTo: [] });
    return { posted: false, recorded: true, error: m === 'record' ? '' : 'chat · no test space set' };
  }
  const r = await swap(target, withTestLine(message, def.label));
  await record({ ...entry, outcome: r.posted ? 'redirected' : 'recorded', reason: r.posted ? '' : r.error, sentTo: r.posted ? ['the test Chat space'] : [] });
  return r.posted ? { ...r, redirected: true } : { ...r, recorded: true };
}
/* the same card, with a first section that says it's a test and where it was meant to go */
function withTestLine(message, label) {
  const line = { widgets: [{ textParagraph: { text: `<b>TEST</b> · meant for the ${label} space` } }] };
  return { ...message, cardsV2: (message.cardsV2 || []).map(c => ({ ...c, card: { ...c.card, sections: [line, ...((c.card && c.card.sections) || [])] } })) };
}

/* ---- portal notices (api/_shared/notices.js asks before it writes one) ----
   → { deliverTo: [emails whose inbox gets it], label: a prefix for the title, redirected, recorded } */
async function noticeRoute(toEmail, toName) {
  const to = String(toEmail || '').toLowerCase();
  const m = await currentMode();
  if (m === 'live') return { deliverTo: [to], label: '' };
  if (m === 'record') return { deliverTo: [], label: '', recorded: true, reason: 'Record Only' };
  const testers = (await testTargets()).emails;
  if (testers.includes(to)) return { deliverTo: [to], label: '' };          // already a tester: theirs as written
  if (!testers.length) return { deliverTo: [], label: '', recorded: true, reason: 'No test email' };
  return { deliverTo: testers, label: `[TEST for ${toName || to}] `, redirected: true };
}
const recordNotice = ({ to, toName, title, body, route, why }) => record({
  channel: 'notice', why: why || '', intended: [toName && toName !== to ? `${toName} (${to})` : to], subject: title, body,
  outcome: route.redirected ? 'redirected' : 'recorded', reason: route.reason || '', sentTo: route.deliverTo,
});

/* Something the portal would have done on the live site but, in Test mode, only shows:
   saved to the Outbox (e.g. making a Google account). Never throws. */
const recordAction = ({ why, intended, subject, body }) => record({ channel: 'account', why: why || '', intended: intended || [], subject, body, outcome: 'recorded', reason: 'Test mode', sentTo: [] });

/* ---- the Outbox page ---- */
const listOutbox = async () => (await db.listAll(NOTICES, { partitionKey: OUTBOX_KEY })).filter(d => d.kind === 'outbox');
async function clearOutbox() {
  let cleared = 0;
  for (const d of await listOutbox()) {
    const r = await db.cosmos({ verb: 'DELETE', resId: `${NOTICES}/docs/${d.id}`, path: `/${NOTICES}/docs/${d.id}`, partitionKey: OUTBOX_KEY });
    if (r.status === 200 || r.status === 204) cleared++;
  }
  return cleared;
}
/* the current setup; the Chat address itself is never given out, only whether one is set */
async function status() {
  const m = await currentMode();
  const t = await testTargets();
  return {
    mode: m, modeLabel: MODE_LABEL[m],
    testEmails: t.emails, testPhones: t.phones, testChat: !!t.chat, testChatSpace: !!t.chatSpace,
    services: { email: email.emailConfigured(), text: sms.smsConfigured(), chatHiring: chatConfigured('hiring'), chatSchedule: chatConfigured('schedule'),
      chatApp: gchat.appConfigured(), chatOnboarding: !!gchat.spaceName(process.env.ONBOARDING_GCHAT_SPACE) },
  };
}

module.exports = { mode, currentMode, setLive, status, recordAction, textingOpen, textingStatus, sendEmail, sendText, sendTexts, placeCall, postChat, postCard, chatConfigured, noticeRoute, recordNotice, saveTestTargets, listOutbox, clearOutbox, normPhone: sms.normPhone, textConfigured: sms.smsConfigured, MODE_LABEL };
