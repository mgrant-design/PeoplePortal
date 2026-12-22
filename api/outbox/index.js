/* api/outbox/index.js — the Messages page (administrators): the four Test/Live switches,
   the test destinations, and every message the portal has sent.

   GET  /api/outbox        → { status, entries, people, me }
        status   the switches ({ live: { email, text, call, chat } }), the test destinations,
                 and the Chat spaces the app is in
        entries  every message, newest first, each with who it was for. A long body is left
                 out here (long: true) and read with ?id=
        people   every active employee, A to Z: the picker
        me       the number Riley rings the signed-in person on for a call back
   GET  /api/outbox?id=…   → { entry }: one message in full
   POST { action: 'setMode', channel, live }      → one channel's switch
   POST { action: 'saveTest', emails?, phones?, callPhones?, chatSpace? } → the test destinations
   POST { action: 'sendTest', channel, email }    → one of Riley's four messages for that person,
        sent where the channel's switch points → { ok, result, entries… }
   POST { action: 'answer', id, text }            → email a typed answer to the caller who asked,
        signed with the sender's first name and last initial
   POST { action: 'callback', id, number }        → Riley rings that number to answer a caller by phone
   POST { action: 'answered', id, answered }      → after a call back: was the question answered
   POST { action: 'textAskList' } → { people: [{ email, name, signedUp }] }
   POST { action: 'askAgain', everyone: true } or { action: 'askAgain', emails: [...] }
        → { ok, asked }: the text pop-up is shown again at those people's next sign-in.
        "everyone" means everyone not signed up. Picked people are asked whether or not they
        are signed up; a signed-up person who answers no there stops getting texts. */

const { handler, resolveCaller, HttpError, requireApp } = require('../_shared/caller');
const db = require('../_shared/cosmos');
const outbound = require('../_shared/outbound');
const onboarding = require('../_shared/onboarding');
const optin = require('../_shared/textoptin');
const rules = require('../_shared/access-rules');
const texts = require('../_shared/texts');

const SHOWN = 300;
const LONG = 4000;
const APP = db.collPath('appState');
const NUMBERS_DOC = 'callback-numbers';     // appState document: the number each person is rung on for a call back
const lower = (v) => String(v || '').trim().toLowerCase();
const nameOf = (e) => `${e.first || ''} ${e.last || ''}`.trim() || e.name || e.workEmail || '';
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* Every active employee, A to Z by name, with signedUp: whether the rule that decides who may
   be texted (textoptin.consentFor) finds a number for them. Someone who said no is not. */
async function activePeople(employees) {
  const agreed = optin.consentFor(await optin.listAnswers());
  return (employees || []).filter(e => rules.isActive(e) && e.workEmail)
    .map(e => ({ email: e.workEmail.toLowerCase(), name: nameOf(e), signedUp: !!agreed({ email: e.workEmail, to: texts.mobileOf(e) }) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.email.localeCompare(b.email));
}

/* Who a saved message was for: the names to show, and the staff it belongs to in the picker. */
function forWhom(entry, employees) {
  const byEmail = {}, byPhone = {}, byName = {};
  (employees || []).forEach(e => {
    [e.workEmail, e.personalEmail].forEach(a => { if (lower(a)) byEmail[lower(a)] = e; });
    const p = outbound.normPhone(texts.mobileOf(e)); if (p) byPhone[p] = e;
    if (nameOf(e)) byName[lower(nameOf(e))] = e;
  });
  const names = [], keys = [];
  /* a message saved before each one named its people: read them from who it was addressed to */
  let people = entry.people, space = entry.space || '';
  if (!people) {
    people = [];
    (entry.intended || []).forEach(t => {
      const sp = /^(.+) space\b/.exec(t), m = /^(.*?) \((.+)\)$/.exec(t);
      if (entry.channel === 'chat') { if (sp) space = sp[1]; return; }
      if (/^cc /.test(t)) return;
      const addr = m ? m[2] : t;
      people.push({ name: m ? m[1] : '', email: /@/.test(addr) ? lower(addr) : '', phone: /@/.test(addr) ? '' : outbound.normPhone(addr) || '' });
    });
  }
  people.forEach(p => {
    const e = byEmail[lower(p.email)] || byPhone[p.phone] || byName[lower(p.name)];
    names.push(p.name || (e ? nameOf(e) : '') || p.email || p.phone || '');
    if (e && e.workEmail) keys.push(lower(e.workEmail));
  });
  const shown = names.filter(Boolean);
  return { who: shown.length > 1 ? `${shown.length} people` : shown[0] || space || (entry.intended || [])[0] || '', space, keys: [...new Set(keys)] };
}

function shape(entry, employees, { full } = {}) {
  const { who, keys, space } = forWhom(entry, employees);
  const body = String(entry.body || '');
  const long = !full && body.length > LONG;
  return {
    id: entry.id, at: entry.at, channel: entry.channel, live: entry.mode === 'live', who, keys,
    names: (entry.people || []).map(p => p.name).filter(Boolean), to: (entry.intended || []),
    space, subject: entry.subject || '', outcome: entry.outcome || '', reason: entry.reason || '', sentTo: entry.sentTo || [],
    body: long ? '' : body, long,
    direction: entry.direction || '', number: entry.number || '', how: entry.how || '', seconds: entry.seconds || 0,
    turns: entry.turns || null, info: entry.info || null, replies: (entry.replies || []).map(r => ({ at: r.at, text: r.text })),
  };
}

async function numbers() {
  const r = await db.cosmos({ verb: 'GET', resId: `${APP}/docs/${NUMBERS_DOC}`, path: `/${APP}/docs/${NUMBERS_DOC}`, partitionKey: NUMBERS_DOC });
  return r && r.status === 200 && r.body && r.body.id === NUMBERS_DOC ? r.body : { id: NUMBERS_DOC, type: NUMBERS_DOC, numbers: {} };
}
/* "Dana A." — first name and last initial */
const signature = (me, email) => { const f = (me && me.first) || String(email).split('@')[0], l = (me && me.last) || ''; return `${f}${l ? ' ' + l[0].toUpperCase() + '.' : ''}`; };

module.exports = handler(['GET', 'POST'], async ({ req, body }) => {
  const c = await resolveCaller(req);
  requireApp(c, 'outbox');
  if (!c.access.caps.manageUsers) throw new HttpError(403, 'Only an administrator can open Messages');
  const myEmail = lower(c.identity.email);

  if (req.method === 'GET') {
    const id = req.query && req.query.id;
    if (id) {
      const entry = await outbound.getEntry(String(id));
      if (!entry) throw new HttpError(404, 'Message not found');
      return { status: 200, body: { entry: shape(entry, c.employees, { full: true }) } };
    }
    let listed = await outbound.listOutbox();
    /* a connected call's words, once the recording is text; a failure here must not stop the page */
    const waiting = listed.filter(e => e.info && e.info.recording).slice(0, 3);
    for (const e of waiting) {
      try { const next = await outbound.pullCallText(e); if (next) listed = listed.map(x => x.id === e.id ? next : x); }
      catch (err) { console.log('call text', e.id, err.message); }
    }
    const entries = listed.map(db.strip).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
    const saved = (await numbers()).numbers[myEmail];
    return { status: 200, body: {
      status: await outbound.status(), entries: entries.slice(0, SHOWN).map(e => shape(e, c.employees)),
      people: (await activePeople(c.employees)).map(p => ({ email: p.email, name: p.name })),
      me: { number: saved || outbound.normPhone(texts.mobileOf(c.me)) || '' },
    } };
  }

  const input = body || {};
  if (input.action === 'setMode') {
    if (typeof input.live !== 'boolean') throw new HttpError(400, 'live must be true or false');
    try { await outbound.setLive(String(input.channel || ''), input.live, c.identity.email); }
    catch (e) { throw new HttpError(400, e.message); }
    return { status: 200, body: { ok: true, status: await outbound.status() } };
  }
  if (input.action === 'saveTest') {
    try { await outbound.saveTestTargets({ emails: input.emails, phones: input.phones, callPhones: input.callPhones, chatSpace: input.chatSpace }, c.identity.email); }
    catch (e) { throw new HttpError(400, e.message); }
    return { status: 200, body: { ok: true, status: await outbound.status() } };
  }
  if (input.action === 'sendTest') {
    if (!outbound.CHANNELS.includes(input.channel)) throw new HttpError(400, 'Unknown channel');
    const person = (c.employees || []).find(e => rules.isActive(e) && lower(e.workEmail) === lower(input.email));
    if (!person) throw new HttpError(404, 'Person not found');
    const result = await onboarding.sendTest(input.channel, person, { employees: c.employees, support: c.support });
    return { status: 200, body: { ok: true, result } };
  }
  if (input.action === 'answer') {
    const text = String(input.text || '').trim();
    if (!text) throw new HttpError(400, 'Type the answer');
    const entry = await outbound.getEntry(String(input.id || ''));
    if (!entry || !entry.info || !entry.info.question) throw new HttpError(404, 'Question not found');
    if (!entry.info.email) throw new HttpError(400, 'No email address was recorded on this call');
    const by = signature(c.me, myEmail);
    const signed = `${text} - ${by}`;
    const sent = await outbound.sendEmail({ to: entry.info.email, toName: entry.info.name, fromName: 'Pure Dental', why: 'Answer to a question from a call',
      subject: 'Your question for Pure Dental', html: `<p>${esc(entry.info.question)}</p><p>${esc(signed).replace(/\n/g, '<br>')}</p>` });
    if (!(sent.sent || sent.recorded)) throw new HttpError(502, 'Not sent: ' + (sent.reason || 'the email service did not take it'));
    const saved = await outbound.updateEntry(entry.id, (e) => ({ ...e, info: { ...e.info, answer: { how: 'email', text: signed, by: myEmail, byName: by, at: new Date().toISOString() } } }));
    return { status: 200, body: { ok: true, entry: shape(saved, c.employees, { full: true }) } };
  }
  if (input.action === 'callback') {
    const number = outbound.normPhone(input.number);
    if (!number) throw new HttpError(400, 'That is not a US phone number');
    const entry = await outbound.getEntry(String(input.id || ''));
    if (!entry || !entry.info || !entry.info.question) throw new HttpError(404, 'Question not found');
    const doc = await numbers();
    doc.numbers = { ...doc.numbers, [myEmail]: number };
    await db.cosmos({ verb: 'POST', resId: APP, path: `/${APP}/docs`, body: doc, partitionKey: NUMBERS_DOC, upsert: true });
    const first = (c.me && c.me.first) || myEmail.split('@')[0];
    const placed = await outbound.placeJoinCall({ kind: 'callback',
      employee: { number, first, name: nameOf(c.me || {}) || first, email: myEmail },
      other: { number: entry.info.number, name: entry.info.name || 'the caller', email: entry.info.email },
      question: entry.info.question, why: 'Call back: ' + (entry.info.name || 'a caller'), metadata: { entryId: entry.id } });
    if (!placed.placed) throw new HttpError(409, placed.reason || 'Not placed');
    return { status: 200, body: { ok: true } };
  }
  if (input.action === 'answered') {
    const entry = await outbound.getEntry(String(input.id || ''));
    if (!entry || !entry.info || !entry.info.question) throw new HttpError(404, 'Question not found');
    if (input.answered !== true) return { status: 200, body: { ok: true, entry: shape(entry, c.employees, { full: true }) } };
    const by = signature(c.me, myEmail);
    const saved = await outbound.updateEntry(entry.id, (e) => ({ ...e, info: { ...e.info, answer: { how: 'call', by: myEmail, byName: by, at: new Date().toISOString() } } }));
    return { status: 200, body: { ok: true, entry: shape(saved, c.employees, { full: true }) } };
  }
  if (input.action === 'textAskList') return { status: 200, body: { people: await activePeople(c.employees) } };
  if (input.action === 'askAgain') {
    const list = await activePeople(c.employees);
    let chosen;
    if (input.everyone === true) chosen = list.filter(p => !p.signedUp);
    else if (Array.isArray(input.emails) && input.emails.length) { const want = new Set(input.emails.map(x => String(x).toLowerCase())); chosen = list.filter(p => want.has(p.email)); }
    else throw new HttpError(400, 'Choose everyone, or pick the people');
    try { await optin.askAgain(chosen.map(p => p.email), c.identity.email); }
    catch (e) { throw new HttpError(500, e.message); }
    return { status: 200, body: { ok: true, asked: chosen.length } };
  }
  throw new HttpError(400, 'Unknown action');
});
