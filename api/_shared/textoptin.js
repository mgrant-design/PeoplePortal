/* api/_shared/textoptin.js — who has agreed to text messages. Consent belongs to a phone
   number, so there is one record per number: the number, the answer, and the date of the
   answer. That is everything the Privacy Policy on /privacy says the portal collects.

   Records live in the notices container under their own partition (OPTIN_KEY), which no
   person's inbox reads, the same way the Outbox does, so no new container is needed.

   `confirmations` holds the times a confirmation text was handed to the sender for that
   number. It is only there to hold the limits below, so the public sign-up page cannot be
   used to text one phone over and over or to run up the bill. */

const db = require('./cosmos');

const NOTICES = db.collPath('notices');
const OPTIN_KEY = '~text-optins';
const DAY = 24 * 60 * 60 * 1000;
const PER_NUMBER_A_DAY = 3;      // confirmation texts to one number in 24 hours
const ALL_NUMBERS_A_DAY = 200;   // confirmation texts from the sign-up page in 24 hours

/* the opt-in confirmation, word for word as registered with the text service */
const CONFIRM_TEXT = 'You are signed up for Pure Dental text updates. Message frequency varies. Message and data rates may apply. Reply HELP for help, STOP to opt out.';

/* a US mobile number in any common form → +1XXXXXXXXXX, or '' when it isn't one */
function usPhone(p) {
  const d = String(p || '').replace(/[^\d]/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d[0] === '1') return '+' + d;
  return '';
}
const idFor = (phone) => 'txt-' + phone.replace(/[^\d]/g, '');
const recent = (times, now) => (times || []).filter(t => now - Date.parse(t) < DAY);

const listAnswers = async () => (await db.listAll(NOTICES, { partitionKey: OPTIN_KEY })).map(db.strip);
const listOptIns = async () => (await listAnswers()).filter(d => d.kind === 'text-optin');

/* ---- an employee's answer in the portal's pop-up ----
   One record per employee: { id: 'emp-' + email, kind: 'text-pref', email, answer: 'yes' | 'no',
   at, phone }. A yes also records the number above, like every other yes. A no is asked
   again after ASK_AGAIN_MONTHS. */
const ASK_AGAIN_MONTHS = 2;
const prefId = (email) => 'emp-' + String(email || '').toLowerCase();
async function prefOf(email) {
  const id = prefId(email);
  return (await listAnswers()).find(d => d.kind === 'text-pref' && d.id === id) || null;
}
/* is it time to ask this person? never answered, or said no ASK_AGAIN_MONTHS ago or more */
function dueToAsk(pref, now = Date.now()) {
  if (!pref) return true;
  if (pref.askAgain === true) return true;   // an administrator sent the pop-up again (askAgain below)
  if (pref.answer !== 'no') return false;
  const again = new Date(pref.at); again.setMonth(again.getMonth() + ASK_AGAIN_MONTHS);
  return now >= again.getTime();
}
/* → true when saved */
async function savePref(email, answer, phone, now = Date.now()) {
  const doc = { id: prefId(email), kind: 'text-pref', toEmail: OPTIN_KEY, email: String(email || '').toLowerCase(), answer, at: new Date(now).toISOString(), phone: answer === 'yes' ? usPhone(phone) : '' };
  try {
    const r = await db.cosmos({ verb: 'POST', resId: NOTICES, path: `/${NOTICES}/docs`, body: doc, partitionKey: OPTIN_KEY, upsert: true });
    return r.status === 200 || r.status === 201;
  } catch (e) { return false; }
}

/* Who may be texted, from the records listAnswers() returned. The function it gives takes a
   person { email?, to } and returns the number to text them at, or '' when they have not
   agreed. An employee's own pop-up answer decides for them: a yes goes to the number they
   confirmed, a no sends nothing. Anyone else, or an employee who never answered, goes by
   the number in `to`. A number counts only if it has a yes record. */
function consentFor(docs) {
  const yes = new Set(docs.filter(d => d.kind === 'text-optin' && d.status === 'yes').map(d => d.phone));
  const prefs = new Map(docs.filter(d => d.kind === 'text-pref').map(d => [d.email, d]));
  return (r) => {
    const pref = r.email ? prefs.get(String(r.email).toLowerCase()) : null;
    const phone = pref ? (pref.answer === 'yes' ? pref.phone : '') : usPhone(r.to);
    return phone && yes.has(phone) ? phone : '';
  };
}

/* The Outbox page's "send the pop-up again": mark these employees so the pop-up shows at
   their next sign-in. Someone who never answered is asked at their next sign-in anyway, so
   only people with an answer on record need the mark. Their answer stays as it is until they
   answer again, which also clears the mark. Throws if a mark could not be saved. */
async function askAgain(emails, by, now = Date.now()) {
  const prefs = new Map((await listAnswers()).filter(d => d.kind === 'text-pref').map(d => [d.email, d]));
  const marks = (emails || []).map(e => prefs.get(String(e).toLowerCase())).filter(Boolean)
    .map(pref => ({ ...pref, askAgain: true, askedAgainBy: String(by || ''), askedAgainAt: new Date(now).toISOString() }));
  for (let i = 0; i < marks.length; i += 10) {
    const done = await Promise.all(marks.slice(i, i + 10).map(doc => db.cosmos({ verb: 'POST', resId: NOTICES, path: `/${NOTICES}/docs`, body: doc, partitionKey: OPTIN_KEY, upsert: true })));
    if (done.some(r => r.status !== 200 && r.status !== 201)) throw new Error('The pop-up could not be sent to everyone');
  }
}

/* has this number said yes? (for the code that sends texts) */
async function optedIn(phone) {
  const p = usPhone(phone);
  if (!p) return false;
  return (await listOptIns()).some(d => d.phone === p && d.status === 'yes');
}

/* Record a yes for a number. `source` names where the person answered.
   → { saved, phone, sendConfirmation } — sendConfirmation is false once a limit is reached.
   The first date a number said yes is kept when it says yes again. Throws nothing. */
async function recordYes(phone, source, now = Date.now()) {
  const p = usPhone(phone);
  if (!p) return { saved: false, reason: 'not a US mobile number' };
  let docs;
  try { docs = await listOptIns(); } catch (e) { return { saved: false, reason: 'could not read' }; }
  const cur = docs.find(d => d.phone === p) || null;
  const mine = recent(cur && cur.confirmations, now);
  const everyone = docs.reduce((n, d) => n + recent(d.confirmations, now).length, 0);
  const sendConfirmation = mine.length < PER_NUMBER_A_DAY && everyone < ALL_NUMBERS_A_DAY;
  const stamp = new Date(now).toISOString();
  const doc = {
    id: idFor(p), kind: 'text-optin', toEmail: OPTIN_KEY, phone: p, status: 'yes',
    at: cur && cur.status === 'yes' && cur.at ? cur.at : stamp,
    source: (cur && cur.status === 'yes' && cur.source) || source || '',
    confirmations: sendConfirmation ? [...mine, stamp] : mine,
  };
  try {
    const r = await db.cosmos({ verb: 'POST', resId: NOTICES, path: `/${NOTICES}/docs`, body: doc, partitionKey: OPTIN_KEY, upsert: true });
    if (r.status !== 200 && r.status !== 201) return { saved: false, reason: 'could not save' };
  } catch (e) { return { saved: false, reason: 'could not save' }; }
  return { saved: true, phone: p, sendConfirmation };
}

module.exports = { usPhone, optedIn, recordYes, listOptIns, listAnswers, consentFor, askAgain, prefOf, dueToAsk, savePref, ASK_AGAIN_MONTHS, CONFIRM_TEXT, OPTIN_KEY, PER_NUMBER_A_DAY, ALL_NUMBERS_A_DAY };
