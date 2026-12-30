/* api/_shared/outbound.js — the one checkpoint every message passes before it leaves the
   portal: emails, text messages, Riley's calls and Google Chat posts. Nothing else may
   call the email, text or Chat services (api/tests/no-copies.test.js holds that line).

   Each of the four channels has its own switch on the Messages page (MODE_DOC):
     Live   goes to the real person or space.
     Test   really sent, but only to that channel's test destination.
   Until a channel's switch has been used, the single switch that came before it decides,
   and before that the NOTIFY_MODE setting ("live" is Live, anything else is Test). A Test
   channel with no test destination saves the message and sends nothing.

   The switches decide for every message: nothing goes to a test destination while its channel
   is Live. When the switches cannot be read, the message is not sent and is saved as failed.

   Test destinations — saved from the Messages page (one document in appState, see TEST_DOC).
   Email has only those. The others can also come from these settings:
     text, call   → REDIRECT_PHONES (comma-separated)
     Google Chat  → REDIRECT_GCHAT_SPACE (the test space's address)

   Every message, Test or Live, is saved in full for the Messages page. Entries live in the
   notices container under their own partition (OUTBOX_KEY), which no person's inbox reads.
   Portal notices are not messages: they always go to the person they are for. */

const db = require('./cosmos');
const email = require('./email');
const sms = require('./sms');
const gchat = require('./gchat');
const optin = require('./textoptin');
const rules = require('./access-rules');
const retell = require('./retell');
const calltext = require('./calltext');
const calendar = require('./calendar');

const NOTICES = db.collPath('notices');
const OUTBOX_KEY = '~outbox';                 // the notices partition that holds Outbox entries
const APP = db.collPath('appState');
const TEST_DOC = 'outbound-test';             // appState document (partition /type) holding the saved test addresses
const CHANNELS = ['email', 'text', 'call', 'chat'];
const BODY_MAX = 400000;                    // a saved message's longest body, well under the database's limit for one document
/* the Chat spaces the portal posts to, and the setting that holds each one's address */
const CHAT_SPACES = { hiring: { setting: 'APPLICANTS_GCHAT_WEBHOOK', label: 'Hiring' }, schedule: { setting: 'SCHEDULE_GCHAT_WEBHOOK', label: 'Schedule' } };
/* the spaces the Chat app posts cards in (api/_shared/gchat.js), and the setting that holds each one's address */
const APP_SPACES = { onboarding: { setting: 'ONBOARDING_GCHAT_SPACE', label: 'Onboarding' } };

function mode() {
  const raw = String(process.env.NOTIFY_MODE || '').toLowerCase().replace(/[^a-z]/g, '');
  if (raw === 'live') return 'live';
  return 'redirect';
}

/* The four switches on the Messages page: { email, text, call, chat }, each true when Live.
   A read that fails is tried once more, then throws. Never cached, so a change takes effect
   on the next message. */
const MODE_DOC = 'outbound-mode', UNREAD = 'The Test and Live switches could not be read';
async function readModeDoc() {
  const r = await db.cosmos({ verb: 'GET', resId: `${APP}/docs/${MODE_DOC}`, path: `/${APP}/docs/${MODE_DOC}`, partitionKey: MODE_DOC });
  if (r && r.status === 200 && r.body && r.body.id === MODE_DOC) return r.body;
  if (r && (r.status === 404 || r.status === 200)) return null;   // nobody has used a switch yet
  throw new Error('mode read failed');
}
async function modes() {
  let doc;
  try { doc = await readModeDoc(); } catch (e) {
    try { doc = await readModeDoc(); } catch (e2) { throw new Error(UNREAD); }
  }
  const before = doc ? doc.live === true : mode() === 'live';
  const ch = (doc && doc.channels) || {};
  const out = {};
  CHANNELS.forEach(c => { out[c] = typeof ch[c] === 'boolean' ? ch[c] : before; });
  return out;
}
/* 'live' or 'redirect' for one channel */
async function currentMode(channel) {
  if (!CHANNELS.includes(channel)) throw new Error('unknown channel ' + channel);
  return (await modes())[channel] ? 'live' : 'redirect';
}
/* true when the channel is Live, false on Test, null when the switches cannot be read */
async function isLive(channel) {
  try { return (await currentMode(channel)) === 'live'; } catch (e) { return null; }
}
/* the message is saved as failed: with no switch to go by, it is sent to nobody */
const unsent = (entry) => record({ ...entry, live: true, outcome: 'failed', reason: UNREAD, sentTo: [] });
/* Set one channel's switch. Throws a plain-words Error if it could not be saved. */
async function setLive(channel, live, by) {
  if (!CHANNELS.includes(channel)) throw new Error('Unknown channel');
  let cur;
  try { cur = await readModeDoc(); } catch (e) { throw new Error('The switch could not be saved'); }
  const now = await modes();
  const doc = { ...(cur || {}), id: MODE_DOC, type: MODE_DOC, channels: { ...now, [channel]: live === true }, updatedBy: by, updatedAt: new Date().toISOString() };
  const r = await db.cosmos({ verb: 'POST', resId: APP, path: `/${APP}/docs`, body: doc, partitionKey: MODE_DOC, upsert: true });
  if (r.status !== 200 && r.status !== 201) throw new Error('The switch could not be saved');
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
/* → { emails, phones, callPhones, chatSpace } — each channel's test destination right now */
async function testTargets() {
  const doc = (await savedTest()) || {};
  const pick = (savedList, setting) => (listOf(savedList).length ? listOf(savedList) : listOf(process.env[setting]));
  const phones = [...new Set(pick(doc.phones, 'REDIRECT_PHONES').map(sms.normPhone).filter(Boolean))];
  const callPhones = [...new Set(listOf(doc.callPhones).map(sms.normPhone).filter(Boolean))];
  return {
    emails: [...new Set(listOf(doc.emails).map(x => x.toLowerCase()))],
    phones,
    callPhones: callPhones.length ? callPhones : phones,
    chatSpace: gchat.spaceName(doc.chatSpace || process.env.REDIRECT_GCHAT_SPACE || doc.chat || process.env.REDIRECT_GCHAT_WEBHOOK),
  };
}
/* Save test destinations (the Messages page, administrators). Only the ones given change.
   Throws a plain-words Error on a bad value. */
async function saveTestTargets({ emails, phones, callPhones, chatSpace }, by) {
  const cur = (await savedTest()) || {};
  const next = { ...cur, id: TEST_DOC, type: TEST_DOC, updatedBy: by, updatedAt: new Date().toISOString() };
  if (emails !== undefined) {
    next.emails = [...new Set(listOf(emails).map(x => x.toLowerCase()))];
    const bad = next.emails.find(x => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x) || !rules.domainAllowed(x));
    if (bad) throw new Error(`${bad} is not a company email address`);
  }
  const numbers = (v) => {
    const bad = listOf(v).find(x => !sms.normPhone(x));
    if (bad) throw new Error(`${bad} is not a US phone number`);
    return [...new Set(listOf(v).map(sms.normPhone))];
  };
  if (phones !== undefined) next.phones = numbers(phones);
  if (callPhones !== undefined) next.callPhones = numbers(callPhones);
  if (chatSpace !== undefined) {
    const sp = gchat.spaceName(chatSpace);
    if (chatSpace && !sp) throw new Error('That is not a Google Chat space');
    next.chatSpace = sp;
  }
  const r = await db.cosmos({ verb: 'POST', resId: APP, path: `/${APP}/docs`, body: next, partitionKey: TEST_DOC, upsert: true });
  if (r.status !== 200 && r.status !== 201) throw new Error('Not saved');
  saved = { at: Date.now(), doc: next };
}

/* a new hire's starting password, and the link to their forms, are never kept or shown: only they get them */
const withoutPassword = (body) => String(body || '').replace(/(Temporary Password<\/td>\s*<td[^>]*>)[^<]*/gi, '$1Hidden').replace(/(\/start\?t=)[a-f0-9]+/gi, '$1hidden');
/* Save one message for the Messages page. `live` says which way its channel's switch
   pointed. `id` is given for a call, so its transcript can be added to the same entry.
   Never throws: a message is never lost or sent wrong because it could not be saved. */
async function record({ id, live, ...entry }) {
  const doc = {
    id: id || 'ob-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), kind: 'outbox', toEmail: OUTBOX_KEY,
    at: new Date().toISOString(), mode: live ? 'live' : 'redirect',
    ...entry,
    subject: String(entry.subject || '').slice(0, 300),
    body: withoutPassword(entry.body).slice(0, BODY_MAX),
  };
  try {
    const r = await db.cosmos({ verb: 'POST', resId: NOTICES, path: `/${NOTICES}/docs`, body: doc, partitionKey: OUTBOX_KEY, upsert: true });
    return r.status === 200 || r.status === 201;
  } catch (e) { return false; }
}

/* ---- email ---- */
/* → { sent, reason?, redirected?, recorded? }. Never throws. `why` names what set it off,
   `toName` is the person's name when the caller knows it. */
async function sendEmail({ to, toName, cc, subject, html, fromName, replyTo, why, applicantId }) {
  if (!to) return { sent: false, reason: 'no recipient' };
  const live = await isLive('email');
  const ccList = Array.isArray(cc) ? cc.filter(Boolean) : (cc ? [cc] : []);
  const entry = { live, channel: 'email', why: why || '', people: [{ name: toName || '', email: String(to).toLowerCase() }], intended: [to, ...ccList.map(a => 'cc ' + a)], subject, body: html, ...(applicantId ? { applicantId } : {}) };
  if (live === null) { await unsent(entry); return { sent: false, reason: UNREAD }; }
  const thread = (r) => (r.sent && r.threadId ? { threadId: r.threadId } : {});   // what its answers are found by
  if (live) {
    const r = await email.sendEmail({ to, cc, subject, html, fromName, replyTo });
    await record({ ...entry, ...thread(r), outcome: r.sent ? 'sent' : 'failed', reason: r.sent ? '' : (r.reason || ''), sentTo: r.sent ? [to, ...ccList] : [] });
    return r;
  }
  const targets = (await testTargets()).emails;
  if (!targets.length) {
    const reason = 'No test email';
    await record({ ...entry, outcome: 'recorded', reason, sentTo: [] });
    return { sent: false, recorded: true, reason };
  }
  const r = await email.sendEmail({ to: targets.join(', '), subject, html, fromName });
  await record({ ...entry, ...thread(r), outcome: r.sent ? 'redirected' : 'recorded', reason: r.sent ? '' : r.reason, sentTo: r.sent ? targets : [] });
  return r.sent ? { sent: true, redirected: true, sentTo: targets, ...thread(r) } : { sent: false, recorded: true, reason: r.reason };
}

/* ---- answers to those emails ----
   An answer that reached the portal's mailbox is saved as a message of its own, for the person
   the email was for. Asked of Google at most once every 30 seconds. Never throws. */
const canReadReplies = () => email.canRead();
const REPLY_DAYS = 60;
const escHtml = (s) => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
let collected = { at: 0, run: null };
function collectReplies() {
  if (Date.now() - collected.at > 30000) collected = { at: Date.now(), run: readNewReplies().catch(e => { console.log('email replies', e.message); }) };
  return collected.run;
}
async function readNewReplies() {
  const all = (await db.listAll(NOTICES, { partitionKey: OUTBOX_KEY })).filter(d => d.kind === 'outbox' && d.channel === 'email' && d.threadId);
  const since = new Date(Date.now() - REPLY_DAYS * 86400000).toISOString();
  const threads = new Map(all.filter(d => d.direction !== 'inbound' && String(d.at) > since).map(d => [d.threadId, d]));
  if (!threads.size || !(await email.canRead())) return;
  const known = new Set(all.map(d => d.mailId).filter(Boolean));
  for (const m of await email.readReplies({ threads, known, days: REPLY_DAYS })) {
    const sent = threads.get(m.threadId);
    const words = escHtml(m.text).replace(/\n/g, '<br>') + (m.files.length ? `<p>Attached: ${escHtml(m.files.join(', '))}</p>` : '');
    await record({ id: 'ob-mail-' + m.id, at: new Date(m.at).toISOString(), live: sent.mode === 'live', channel: 'email', direction: 'inbound', why: sent.why || '', people: sent.people || [],
      intended: [m.from], subject: m.subject, body: `<div style="font:15px/1.6 Arial,sans-serif;color:#222;background:#fff;padding:22px 26px">${words}</div>`,
      outcome: 'received', reason: '', sentTo: [], threadId: m.threadId, mailId: m.id, ...(sent.applicantId ? { applicantId: sent.applicantId } : {}) });
  }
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
   employee). Only people who have said yes get it; `noYes` counts the rest. In Test the test
   phones get one text each, not one per person, and only once the text service has approved.
   → { sent: how many real people were texted, noYes, errors: [], redirected?, recorded? }. Never throws. */
async function sendTexts({ recipients, body, why }) {
  const all = (recipients || []).map(r => (typeof r === 'string' ? { to: r } : r)).filter(r => r && (r.to || r.email));
  const out = { sent: 0, noYes: 0, errors: [] };
  if (!all.length) return out;
  const live = await isLive('text');
  const numberFor = await consent();
  const list = all.map(r => ({ ...r, to: numberFor(r) })).filter(r => r.to);
  out.noYes = all.length - list.length;
  const naming = (rs) => rs.map(r => (r.name ? `${r.name} (${r.to || r.email})` : String(r.to || r.email)));
  const peopleOf = (rs) => rs.map(r => ({ name: r.name || '', email: String(r.email || '').toLowerCase(), phone: sms.normPhone(r.to) || '' }));
  if (live === null) {
    if (list.length) await unsent({ channel: 'text', why: why || '', people: peopleOf(list), intended: naming(list), subject: '', body });
    return { ...out, errors: [UNREAD] };
  }
  if (live) {
    if (!list.length) return out;
    if (!sms.smsConfigured()) return { ...out, skipped: 'not configured' };
    if (!(await sms.approved())) return { ...out, skipped: NOT_APPROVED };
    const reached = [];
    for (const r of list) {
      const res = await sms.sendSms({ to: r.to, body });
      if (res.sent) { out.sent++; reached.push(r.to); } else out.errors.push('sms ' + res.reason);
    }
    await record({ live, channel: 'text', why: why || '', people: peopleOf(list), intended: naming(list), subject: '', body, outcome: reached.length ? 'sent' : 'failed', reason: reached.length ? '' : (out.errors[0] || ''), sentTo: reached });
    return out;
  }
  if (!list.length) {
    await record({ live, channel: 'text', why: why || '', people: peopleOf(all), intended: naming(all), subject: '', body, outcome: 'recorded', reason: NO_YES, sentTo: [] });
    return { ...out, recorded: true, reason: NO_YES };
  }
  const intended = naming(list);
  const entry = { live, channel: 'text', why: why || '', people: peopleOf(list), intended, subject: '', body, ...(out.noYes ? { notSignedUp: naming(all.filter(r => !numberFor(r))) } : {}) };
  /* Until the text service has approved the registration, a text to ANY number, a test phone
     included, is only turned away by the carriers, so none is attempted: it is saved. */
  if (!(await sms.approved())) {
    await record({ ...entry, outcome: 'recorded', reason: NOT_APPROVED, sentTo: [] });
    return { ...out, recorded: true, reason: NOT_APPROVED };
  }
  const targets = (await testTargets()).phones;
  if (!targets.length) {
    const reason = 'No test number';
    await record({ ...entry, outcome: 'recorded', reason, sentTo: [] });
    return { ...out, recorded: true, reason };
  }
  const reached = [];
  for (const phone of targets) {
    const res = await sms.sendSms({ to: phone, body });
    if (res.sent) reached.push(phone); else out.errors.push('sms ' + res.reason);
  }
  await record({ ...entry, outcome: reached.length ? 'redirected' : 'recorded', reason: reached.length ? '' : (out.errors[0] || ''), sentTo: reached });
  return reached.length ? { ...out, redirected: true, sentTo: reached } : { ...out, recorded: true, reason: out.errors[0] || '' };
}

/* one text to one person → { sent, reason?, redirected?, recorded? } */
async function sendText({ to, name, email, body, why }) {
  if (!sms.normPhone(to) && !email) return { sent: false, reason: 'no mobile number on file' };
  const r = await sendTexts({ recipients: [{ to, name, email }], body, why });
  if (r.noYes) return { sent: false, reason: NO_YES };
  if (r.redirected) return { sent: true, redirected: true, sentTo: r.sentTo };
  if (r.recorded) return { sent: false, recorded: true, reason: r.reason || 'Recorded' };
  return r.sent ? { sent: true } : { sent: false, reason: r.skipped || String(r.errors[0] || 'not sent').replace(/^sms /, '') };
}

/* A text someone sent back to the portal's number (api/textreply). The portal is told only
   the text's id, and reads the text itself from the text service, so nobody can make one up.
   The reply is saved on the newest text that went to that number; a text from a number the
   portal never texted gets an entry of its own. → true when saved. Never throws. */
async function recordReply(messageSid) {
  try {
    const m = await sms.fetchMessage(messageSid);
    if (!m || !m.inbound || !m.from || m.to !== sms.normPhone(process.env.TWILIO_FROM)) return false;
    const reply = { sid: String(messageSid), at: m.at, text: m.body, from: m.from };
    const sent = (await db.listAll(NOTICES, { partitionKey: OUTBOX_KEY })).filter(d => d.kind === 'outbox' && d.channel === 'text')
      .filter(d => (d.sentTo || []).includes(m.from) || (d.people || []).some(p => p.phone === m.from))
      .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0];
    if (sent && (sent.replies || []).some(r => r.sid === reply.sid)) return true;
    const doc = sent ? { ...db.strip(sent), replies: [...(sent.replies || []), reply] }
      : { id: 'ob-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), at: m.at, mode: 'live', channel: 'text', direction: 'inbound', why: '', people: [{ name: '', email: '', phone: m.from }], intended: [m.from], subject: '', body: '', outcome: 'received', reason: '', sentTo: [], replies: [reply] };
    const r = await db.cosmos({ verb: 'POST', resId: NOTICES, path: `/${NOTICES}/docs`, body: { ...doc, kind: 'outbox', toEmail: OUTBOX_KEY }, partitionKey: OUTBOX_KEY, upsert: true });
    return r.status === 200 || r.status === 201;
  } catch (e) { return false; }
}

/* ---- phone calls (Riley, through Retell) ---- */
const callEntryId = (callId) => 'ob-call-' + String(callId).replace(/[\/\\?#]/g, '_');
/* One call to one person → { placed, scheduled?, redirected?, sentTo?, recorded?, skipped?, reason?, callIds? }.
   Never throws. `vars` are what Riley says (the call flow's details), `metadata` comes back
   with the call's result, `firstDay` is the hire's first-day timestamp (or an interview's start).
   `voicemail` replaces the welcome call's voicemail message; `applicantId` files it under an applicant.
     Live  rings the person, inside calling hours only (_shared/retell.js callingTime):
           outside them the call is scheduled for the next opening, and when that would
           be at or after their first day it is skipped.
     Test  rings the test phones right away, any hour, with the same details.
   Each call that rings is saved; what was said is added when Retell reports it (recordCall). */
async function placeCall({ to, name, email: personEmail, vars, why, metadata, firstDay, applicantId, voicemail }) {
  if (!retell.configured()) return { placed: false, reason: 'not configured' };
  const live = await isLive('call');
  const who = name ? `${name} (${to || 'no number'})` : String(to || '');
  const entry = { live, channel: 'call', why: why || '', people: [{ name: name || '', email: String(personEmail || '').toLowerCase(), phone: sms.normPhone(to) || '' }], intended: [who], subject: '', body: '', direction: 'outbound', ...(applicantId ? { applicantId } : {}) };
  if (live === null) { await unsent(entry); return { placed: false, reason: UNREAD }; }
  const from = process.env.RETELL_FROM_NUMBER.trim(), agent = process.env.RETELL_AGENT_ID.trim();
  const own = voicemail ? { agent_override: { agent: { voicemail_option: { action: { type: 'static_text', text: voicemail } } } } } : {};
  const ring = (num) => retell.api('POST', '/v2/create-phone-call', { from_number: from, to_number: num, override_agent_id: agent, ...own, retell_llm_dynamic_variables: vars, metadata });
  if (live) {
    const num = sms.normPhone(to);
    if (!num) return { placed: false, reason: 'no mobile number on file' };
    const stop = await blocked(num);
    if (stop) return { placed: false, skipped: true, reason: stop.reason || 'not to be called' };
    const now = Date.now(), at = retell.callingTime(now, firstDay);
    if (at === null) return { placed: false, skipped: true, reason: 'no calling hours left before their first day' };
    try {
      if (at > now + 60000) {
        await retell.callLater({ name: (voicemail ? "Riley's interview call: " : "Riley's welcome call: ") + (name || num), at, to: num, vars, metadata, voicemail });
        return { placed: false, scheduled: new Date(at).toISOString() };
      }
      const c = await ring(num);
      await record({ ...entry, id: callEntryId(c.call_id), callId: c.call_id, outcome: 'sent', reason: '', sentTo: [num] });
      return { placed: true, callIds: [c.call_id] };
    } catch (e) { return { placed: false, reason: e.message }; }
  }
  const targets = (await testTargets()).callPhones;
  if (!targets.length) {
    const reason = 'No test number';
    await record({ ...entry, outcome: 'recorded', reason, sentTo: [] });
    return { placed: false, recorded: true, reason };
  }
  const reached = [], callIds = [], errors = [];
  for (const phone of targets) {
    try {
      const c = await ring(phone); reached.push(phone); callIds.push(c.call_id);
      await record({ ...entry, id: callEntryId(c.call_id), callId: c.call_id, outcome: 'redirected', reason: '', sentTo: [phone] });
    } catch (e) { errors.push(e.message); }
  }
  if (!reached.length) await record({ ...entry, outcome: 'recorded', reason: errors[0] || '', sentTo: [] });
  return reached.length ? { placed: true, redirected: true, sentTo: reached, callIds } : { placed: false, recorded: true, reason: errors[0] || 'not placed' };
}

/* ---- connecting an employee to someone ----
   Riley rings the employee, asks if they're ready, dials the other person, joins the two and
   leaves. The other person sees Riley's number.
     kind      'callback' (answering a caller's question) or 'screening'
     employee  { number, first, name, email }: rung on the number they gave
     other     { number, name, email }: dialled once the employee says yes
     at        a later time to place it: one they picked, or asked to be rung again at
   While Call is on Test, the other person is a test call number that is not the employee's own.
   Voicemail on the employee's phone is hung up on: the welcome-call message is not for them.
   → { placed, redirected?, callId? } | { scheduled, planId } | { placed: false, reason }. Never throws. */
const JOIN_OVERRIDE = { agent: { voicemail_option: { action: { type: 'hangup' } },
  webhook_events: ['call_analyzed', 'transfer_started', 'transfer_bridged', 'transfer_cancelled', 'transfer_ended'] } };

/* How far a connecting call has got, saved on the entry it is about (info.live) for the Outbox
   to show while it happens: you → calling → answered → connected | cant | noanswer | ended.
   Reports can arrive out of order, so a call's step only moves forward. */
const STEPS = { you: 0, calling: 1, answered: 2, ended: 3, noanswer: 4, cant: 5, connected: 5 };
async function callStep(entryId, step, callId) {
  if (!entryId) return null;
  return updateEntry(entryId, (e) => {
    const was = e.info && e.info.live;
    if (was && was.callId === callId && STEPS[was.step] >= STEPS[step]) return e;
    return { ...e, info: { ...e.info, live: { step, at: new Date().toISOString(), callId } } };
  });
}
async function placeJoinCall({ kind, employee, other, role, question, why, metadata, at, threadId, about, applicantId }) {
  if (threadId) metadata = { ...(metadata || {}), entryId: threadId };
  if (!retell.configured()) return { placed: false, reason: "Riley's calls are not set up" };
  const num = sms.normPhone(employee && employee.number);
  if (!num) return { placed: false, reason: 'That is not a US phone number' };
  const live = await isLive('call');
  if (live === null) return { placed: false, reason: UNREAD };
  let theirs = sms.normPhone(other && other.number);
  if (live) {
    if (!theirs) return { placed: false, reason: 'No phone number for ' + ((other && other.name) || 'them') };
    const stop = await blocked(theirs);
    if (stop) return { placed: false, reason: 'Riley must not call their number (' + (stop.reason || 'on the list') + ')' };
  } else {
    theirs = ((await testTargets()).callPhones || []).find(n => n !== num);
    if (!theirs) return { placed: false, reason: 'Call is on Test: add a test call number that is not yours' };
  }
  const vars = {
    call_kind: kind, cant_talk: 'no', entry_id: (metadata && metadata.entryId) || '', first_name: employee.first || '', manager_first: employee.first || '',
    other_name: (other && other.name) || 'the caller', other_number: theirs, role: role || '',
    question: String(question || '').trim().replace(/[.?!\s]+$/, ''),
    note_place: kind === 'screening' ? 'their applicant page in the People Portal' : 'the Outbox page of the People Portal',
  };
  const call = { to_number: num, override_agent_id: process.env.RETELL_AGENT_ID.trim(), agent_override: JOIN_OVERRIDE, retell_llm_dynamic_variables: vars, metadata: { ...(metadata || {}), join: kind } };
  const from = process.env.RETELL_FROM_NUMBER.trim();
  try {
    if (at && at > Date.now() + 60000) {
      /* a planned call has no entry on the Messages page until it rings (joinRang) */
      const plan = await retell.callLater({ name: `Riley ${kind === 'screening' ? 'screening call' : 'call again'}: ` + (employee.name || num), at, to: num, vars, voicemail: false,
        metadata: { ...call.metadata, ...(threadId ? { planned: { live, why: why || '', about: about || null, applicantId: applicantId || '', name: employee.name || '', email: String(employee.email || '').toLowerCase() } } : {}) } });
      return { placed: false, scheduled: new Date(at).toISOString(), planId: plan.id };
    }
    const c = await retell.api('POST', '/v2/create-phone-call', { from_number: from, ...call });
    /* a call back about a saved question has no entry of its own: its words join that thread (threadCall) */
    if (threadId || !(metadata && metadata.entryId)) await recordJoin({ id: threadId || callEntryId(c.call_id), callId: c.call_id, num, live, why, about, applicantId, name: employee.name, email: employee.email });
    try { await callStep(metadata && metadata.entryId, 'you', c.call_id); } catch (e) { /* the call is placed either way */ }
    return { placed: true, callId: c.call_id, ...(live ? {} : { redirected: true }) };
  } catch (e) { return { placed: false, reason: e.message }; }
}

/* the entry a connecting call has on the Messages page */
const recordJoin = ({ id, callId, num, live, why, about, applicantId, name, email: theirs, at }) => record({ ...(about ? { info: about } : {}), ...(applicantId ? { applicantId } : {}), ...(at ? { at } : {}), live, channel: 'call', why: why || '',
  people: [{ name: name || '', email: String(theirs || '').toLowerCase(), phone: num }], intended: [`${name || 'Employee'} (${num})`], subject: '', body: '', direction: 'outbound', id, callId, outcome: live ? 'sent' : 'redirected', reason: '', sentTo: [num] });
/* A planned connecting call has started: its entry is made the first time Retell reports on it.
   → true when this was that first time */
async function joinRang(call) {
  const m = call.metadata || {}, p = m.planned;
  if (!p || !m.entryId || (await getEntry(m.entryId))) return false;
  await recordJoin({ ...p, id: m.entryId, callId: call.call_id, num: call.to_number, at: new Date(call.start_timestamp || Date.now()).toISOString() });
  return true;
}
/* Take back a call planned for later. Throws when Retell would not. */
const callOff = (planId) => retell.callOff(planId);

/* ---- numbers Riley must not call again (a wrong number, or someone who asked her to stop) ---- */
const BLOCK_DOC = 'do-not-call';
async function blockedNumbers() {
  try {
    const r = await db.cosmos({ verb: 'GET', resId: `${APP}/docs/${BLOCK_DOC}`, path: `/${APP}/docs/${BLOCK_DOC}`, partitionKey: BLOCK_DOC });
    return r.status === 200 && r.body && r.body.id === BLOCK_DOC ? (r.body.numbers || []) : [];
  } catch (e) { return []; }
}
/* → the saved { number, reason, name, at } for a number Riley must not call, or null */
async function blocked(number) {
  const num = sms.normPhone(number);
  return (num && (await blockedNumbers()).find(n => n.number === num)) || null;
}
/* Save a number Riley must not call again. Never throws. → true when saved */
async function blockNumber(number, reason, name) {
  const num = sms.normPhone(number);
  if (!num) return false;
  try {
    const numbers = (await blockedNumbers()).filter(n => n.number !== num).concat({ number: num, reason: reason || '', name: name || '', at: new Date().toISOString() });
    const r = await db.cosmos({ verb: 'POST', resId: APP, path: `/${APP}/docs`, body: { id: BLOCK_DOC, type: BLOCK_DOC, numbers }, partitionKey: BLOCK_DOC, upsert: true });
    return r.status === 200 || r.status === 201;
  } catch (e) { return false; }
}

/* How a finished call ended, in the words the Messages page shows. Riley saves `outcome`
   at the record boxes of her call flow; the rest comes from how Retell says the call ended. */
const ENDED = { wrong_number: 'Wrong number', not_starting: 'Not starting', not_picked_up: 'Not picked up', no_response: 'No response', try_again: 'Not available', voicemail: 'Voicemail',
  confirmed: 'Confirmed', cannot_make_it: "Can't make it" };
function callHow(call) {
  const said = (call && call.collected_dynamic_variables) || {}, why = String((call && call.disconnection_reason) || '');
  if (ENDED[said.outcome]) return ENDED[said.outcome];
  if (why === 'user_requested_dnc') return 'Asked not to be called';
  if ((call.call_analysis || {}).in_voicemail || why === 'voicemail_reached') return 'Voicemail';
  if (/^dial_|no_answer|busy/.test(why)) return 'No answer';
  if (why === 'inactivity') return 'No response';
  return 'Answered';
}

/* What was recorded for HR on a call, and which of the caller's own words carry it. */
const digits = (v) => String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
const wordsOf = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9@. ]+/g, ' ').split(/\s+/).filter(w => w.length > 2);
function sameWords(said, recorded) {
  const want = wordsOf(recorded), have = new Set(wordsOf(said));
  if (want.length < 2) return false;
  return want.filter(w => have.has(w)).length / want.length >= 0.7;
}
/* Add what was said on a call to its saved entry, from Retell's report when the call ends
   (api/retellwebhook). A call the portal did not place gets its entry here. Never throws. */
async function recordCall(call) {
  try {
    const id = callEntryId(call.call_id);
    const got = await db.cosmos({ verb: 'GET', resId: `${NOTICES}/docs/${id}`, path: `/${NOTICES}/docs/${id}`, partitionKey: OUTBOX_KEY });
    const had = got && got.status === 200 && got.body && got.body.id === id ? db.strip(got.body) : null;
    const said = call.collected_dynamic_variables || {};
    const known = call.retell_llm_dynamic_variables || {};
    const inbound = call.direction === 'inbound';
    const theirNumber = inbound ? call.from_number : call.to_number;
    const name = said.caller_name || `${known.first_name || ''} ${known.last_name || ''}`.trim();
    /* Riley's newer call flow saves one question-or-message, how to answer it (reply_by) and
       the number or address to use (reply_to); the older one saved them under separate names */
    const question = String(said.question || said.question_or_message || '').trim(), message = String(said.message || '').trim();
    const replyTo = String(said.reply_to || '').trim(), by = String(said.reply_by || said.answer_by || '').trim().toLowerCase();
    const replyEmail = String(said.new_email || said.reply_email || (replyTo.includes('@') ? replyTo : '')).trim();
    const number = String(said.callback_number || (replyTo && !replyTo.includes('@') ? replyTo : '')).trim();
    let askedAt = -1;
    const turns = (call.transcript_object || []).filter(t => t && (t.role === 'agent' || t.role === 'user') && String(t.content || '').trim())
      .map(t => ({ who: t.role === 'agent' ? 'riley' : 'them', text: String(t.content).trim() }));
    turns.forEach((t, i) => { if (t.who === 'them' && question && sameWords(t.text, question)) askedAt = i; });
    turns.forEach((t, i) => {
      if (t.who !== 'them') return;
      if (i === askedAt) t.info = 'question';
      else if (message && sameWords(t.text, message)) t.info = 'message';
      else if (replyEmail && t.text.toLowerCase().replace(/\s+/g, '').includes(replyEmail.toLowerCase())) t.info = 'email';
      else if (number && digits(number).length === 10 && digits(t.text).includes(digits(number))) t.info = 'number';
    });
    const how = callHow(call);
    const info = (question || message) ? { name, number: number || known.phone_number || '', email: replyEmail || (by === 'email' ? known.email || '' : ''), question, message,
      answerBy: by === 'email' || by === 'call' ? by : (replyEmail ? 'email' : 'call') } : null;
    const doc = {
      ...(had || { id, kind: 'outbox', toEmail: OUTBOX_KEY, channel: 'call', mode: 'live', why: '', outcome: 'sent', reason: '', subject: '', body: '',
        people: [{ name, email: String(known.email || '').toLowerCase(), phone: sms.normPhone(theirNumber) || '' }], intended: [name || theirNumber], sentTo: [theirNumber] }),
      id, kind: 'outbox', toEmail: OUTBOX_KEY,
      at: new Date(call.start_timestamp || Date.now()).toISOString(),
      callId: call.call_id, direction: inbound ? 'inbound' : 'outbound', number: theirNumber || '', how, seconds: Math.round((call.duration_ms || 0) / 1000),
      turns, ...(info ? { info: { ...((had && had.info) || {}), ...info } } : {}),
    };
    const r = await db.cosmos({ verb: 'POST', resId: NOTICES, path: `/${NOTICES}/docs`, body: doc, partitionKey: OUTBOX_KEY, upsert: true });
    return r.status === 200 || r.status === 201;
  } catch (e) { return false; }
}

/* the employee on a joined call: whoever asked for the call back, or the manager a screening call rings */
const staffOn = (e, first) => { const p = (e.info && e.info.callBy) || (e.applicantId && (e.people || [])[0]) || {}; return { name: p.name || first || '', email: p.email || '' }; };
/* Add a call back's words to the entry it was about, under a line saying who Riley rang.
   The line's `said` names who the words under it belong to, for each side of the call.
   `note` is saved as info.callBack. Told twice about one call, it adds it once. */
async function threadCall(entryId, call, label, note) {
  const turns = (call.transcript_object || []).filter(t => t && (t.role === 'agent' || t.role === 'user') && String(t.content || '').trim())
    .map(t => ({ who: t.role === 'agent' ? 'riley' : 'them', text: String(t.content).trim(), callId: call.call_id }));
  const at = new Date(call.start_timestamp || Date.now()).toISOString(), known = call.retell_llm_dynamic_variables || {};
  return updateEntry(entryId, (e) => ((e.turns || []).some(t => t.callId === call.call_id) ? e : {
    ...e, turns: [...(e.turns || []), { who: 'mark', text: label, at, callId: call.call_id, said: { them: known.original_call_id ? { name: known.other_name || '' } : staffOn(e, known.manager_first) } }, ...turns], info: note ? { ...e.info, callBack: note } : e.info,
  }));
}

/* The connected call has ended: its recording is to be turned into text (calltext.js). */
async function wantCallText(entryId, job) {
  if (!entryId) return null;
  return updateEntry(entryId, (e) => ({ ...e, info: { ...e.info, recording: job } }));
}
/* Move one entry's recording along; its words join the thread when they are ready. Given up
   on after a day. */
async function pullCallText(entry) {
  const job = entry.info && entry.info.recording;
  if (!job) return entry;
  const r = Date.now() - job.start > 86400000 ? { done: true, turns: [] } : await calltext.collect(job);
  if (!r.done && r.job === job) return entry;
  return updateEntry(entry.id, (e) => {
    if (!r.done) return { ...e, info: { ...e.info, recording: r.job } };
    const { recording, ...info } = e.info;
    const turns = r.turns.map(t => ({ ...t, callId: job.callId }));
    return { ...e, info, turns: turns.length ? [...(e.turns || []), { who: 'mark', text: job.label, at: new Date(job.start).toISOString(), said: { riley: staffOn(e, job.first), them: { name: job.other || '' } } }, ...turns] : e.turns };
  });
}

/* ---- Google Chat (all through the Chat app, api/_shared/gchat.js) ---- */
const realSpace = (def) => gchat.spaceName(process.env[def.setting]);
const chatConfigured = (space) => !!(CHAT_SPACES[space] && realSpace(CHAT_SPACES[space]) && gchat.appConfigured());
/* Post text to one of the portal's Chat spaces ('hiring' or 'schedule').
   → { posted, error?, skipped?, redirected?, recorded? }. Never throws. */
async function postChat(space, text, { why, about } = {}) {
  const def = CHAT_SPACES[space];
  if (!def) return { posted: false, error: 'unknown Chat space ' + space };
  const real = realSpace(def);
  const live = await isLive('chat');
  const entry = { live, channel: 'chat', why: why || '', people: about ? [{ name: about }] : [], space: def.label, intended: [`${def.label} space`], subject: '', body: text };
  if (live === null) { await unsent(entry); return { posted: false, error: UNREAD }; }
  if (live) {
    if (!real) return { posted: false, skipped: 'no Chat address set' };
    const r = await gchat.createMessage(real, { text });
    await record({ ...entry, outcome: r.posted ? 'sent' : 'failed', reason: r.posted ? '' : r.error, sentTo: r.posted ? [`${def.label} space`] : [] });
    return r.posted ? { posted: true } : { posted: false, error: r.error };
  }
  const target = (await testTargets()).chatSpace;
  if (!target) {
    const reason = 'No test Chat space';
    await record({ ...entry, outcome: 'recorded', reason, sentTo: [] });
    return { posted: false, recorded: true, skipped: reason };
  }
  const r = await gchat.createMessage(target, { text });
  await record({ ...entry, outcome: r.posted ? 'redirected' : 'recorded', reason: r.posted ? '' : r.error, sentTo: r.posted ? ['the test Chat space'] : [] });
  return r.posted ? { posted: true, redirected: true } : { posted: false, error: r.error, recorded: true };
}

/* Post a card in one of the Chat app's spaces ('onboarding'), and delete the card
   it replaces, so a space never holds two cards for the same thing. The new card is posted
   before the old one is deleted, so a failed post leaves the old card where it was.
   `message` is the Chat API message body ({ cardsV2 }); `summary` is the card as plain text,
   for the Messages page; `about` is the person the card is about; `replaces` is the name of
   the card posted last time.
   → { posted, message? (the new card's name, to pass as `replaces` next time), error?,
       redirected?, recorded? }. Never throws. */
async function postCard(space, message, { why, summary, about, replaces } = {}) {
  const def = APP_SPACES[space];
  if (!def) return { posted: false, error: 'unknown Chat space ' + space };
  const real = realSpace(def);
  const live = await isLive('chat');
  const swap = async (target, body) => {
    const r = await gchat.createMessage(target, body);
    if (r.posted && replaces) await gchat.deleteMessage(replaces);
    return r.posted ? { posted: true, message: r.name } : { posted: false, error: r.error };
  };
  const entry = { live, channel: 'chat', why: why || '', people: about ? [{ name: about }] : [], space: def.label, intended: [`${def.label} space`], subject: '', body: summary || '' };
  if (live === null) { await unsent(entry); return { posted: false, error: UNREAD }; }
  if (live) {
    if (!real) return { posted: false, error: 'chat · no space set' };
    const r = await swap(real, message);
    await record({ ...entry, outcome: r.posted ? 'sent' : 'failed', reason: r.posted ? '' : r.error, sentTo: r.posted ? [`${def.label} space`] : [] });
    return r;
  }
  const target = (await testTargets()).chatSpace;
  if (!target) {
    const reason = 'No test Chat space';
    await record({ ...entry, outcome: 'recorded', reason, sentTo: [] });
    return { posted: false, recorded: true, error: 'chat · no test space set' };
  }
  const r = await swap(target, message);
  await record({ ...entry, outcome: r.posted ? 'redirected' : 'recorded', reason: r.posted ? '' : r.error, sentTo: r.posted ? ['the test Chat space'] : [] });
  return r.posted ? { ...r, redirected: true } : { ...r, recorded: true };
}

/* One private Google Chat message to one person, from the portal's Chat app. `link` ({ label, url })
   goes under it. On Test it goes to the test space, with the person's name on it.
   → { posted, redirected?, recorded?, error? }. Never throws. */
async function chatPerson({ to, name, text, link, why, todo }) {
  const live = await isLive('chat');
  const entry = { live, channel: 'chat', why: why || '', people: [{ name: name || '', email: String(to || '').toLowerCase() }], intended: [name ? `${name} (${to})` : String(to)], subject: '', body: text, ...(todo ? { todo: true } : {}) };
  if (live === null) { await unsent(entry); return { posted: false, error: UNREAD }; }
  const words = text + (link ? `\n<${link.url}|${link.label}>` : '');
  const target = live ? '' : (await testTargets()).chatSpace;
  if (!live && !target) {
    const reason = 'No test Chat space';
    await record({ ...entry, outcome: 'recorded', reason, sentTo: [] });
    return { posted: false, recorded: true, error: reason };
  }
  let r;
  try { r = live ? await gchat.createMessage(await gchat.directSpace(to), { text: words }) : await gchat.createMessage(target, { text: `*${name || to}*\n${words}` }); }
  catch (e) { r = { posted: false, error: 'chat ' + ((e && e.message) || 'failed') }; }
  await record({ ...entry, outcome: r.posted ? (live ? 'sent' : 'redirected') : (live ? 'failed' : 'recorded'), reason: r.posted ? '' : r.error, sentTo: r.posted ? [live ? String(to) : 'the test Chat space'] : [] });
  return { posted: !!r.posted, ...(live ? {} : { redirected: !!r.posted }), ...(r.posted ? {} : { error: r.error }) };
}

/* ---- the portal's calendar ----
   An event on the portal's own calendar with these people invited (calendar.js put). It follows
   the Email switch: on Test the test addresses are invited in their place. Null when the
   calendar isn't set up. Throws when Google refuses it. */
async function putEvent(event) {
  if (!calendar.configured()) return null;
  return calendar.put({ ...event, guests: (await currentMode('email')) === 'live' ? event.guests : (await testTargets()).emails });
}
const removeEvent = async (id) => (id && calendar.configured() ? calendar.remove(id) : null);

/* Something the portal only shows instead of doing while Email is on Test (making a Google
   account). Saved, and not listed on the Messages page. Never throws. */
const recordAction = ({ why, intended, subject, body }) => record({ live: false, channel: 'account', why: why || '', intended: intended || [], subject, body, outcome: 'recorded', reason: 'Test', sentTo: [] });

/* ---- the Messages page ---- */
const MESSAGE_CHANNELS = ['email', 'text', 'call', 'chat'];
const listOutbox = async () => (await db.listAll(NOTICES, { partitionKey: OUTBOX_KEY })).filter(d => d.kind === 'outbox' && MESSAGE_CHANNELS.includes(d.channel));
async function getEntry(id) {
  const r = await db.cosmos({ verb: 'GET', resId: `${NOTICES}/docs/${id}`, path: `/${NOTICES}/docs/${id}`, partitionKey: OUTBOX_KEY });
  return r && r.status === 200 && r.body && r.body.kind === 'outbox' ? db.strip(r.body) : null;
}
/* Change a saved entry: fn(entry) → the next entry. → the saved entry, or null when it is gone. */
async function updateEntry(id, fn) {
  const cur = await getEntry(id);
  if (!cur) return null;
  const next = { ...fn(cur), id: cur.id, kind: 'outbox', toEmail: OUTBOX_KEY };
  const r = await db.cosmos({ verb: 'POST', resId: NOTICES, path: `/${NOTICES}/docs`, body: next, partitionKey: OUTBOX_KEY, upsert: true });
  if (r.status !== 200 && r.status !== 201) throw new Error('Not saved');
  return db.strip(r.body || next);
}

/* the switches and the test destinations, for the Messages page; the Chat app's spaces are
   read from Google at most once every five minutes */
let spacesRead = { at: 0, list: [] };
async function status() {
  const t = await testTargets();
  if (gchat.appConfigured() && Date.now() - spacesRead.at > 300000) {
    try { spacesRead = { at: Date.now(), list: await gchat.listSpaces() }; } catch (e) { /* keeps the last list */ }
  }
  const spaces = spacesRead.list;
  const found = spaces.find(s => s.name === t.chatSpace);
  return {
    live: await modes(),
    testEmails: t.emails, testPhones: t.phones, testCallPhones: t.callPhones,
    testChatSpace: t.chatSpace, testChatSpaceName: found ? found.displayName : '',
    spaces,
  };
}

module.exports = { withoutPassword, chatPerson, putEvent, removeEvent, joinRang, callOff, canReadReplies, collectReplies, mode, modes, currentMode, setLive, status, recordAction, textingOpen, textingStatus, sendEmail, sendText, sendTexts, placeCall, placeJoinCall, callStep, wantCallText, pullCallText, threadCall, recordCall, callHow, blocked, blockNumber, recordReply, postChat, postCard, chatConfigured, saveTestTargets, listOutbox, getEntry, updateEntry, normPhone: sms.normPhone, textConfigured: sms.smsConfigured, CHANNELS };
