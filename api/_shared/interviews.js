/* api/_shared/interviews.js — what goes with an applicant's interviews and scheduled screening call.

   When a round is scheduled the interviewer has it on their Google calendar (with a Google Meet
   link when it is virtual) and the applicant is emailed the date, time, place and who they are
   meeting. When any of that changes, the same calendar event moves and the applicant is emailed
   again. A round that no longer stands comes off the calendar.

   A round keeps these for itself; a browser never sets them (OWNED):
     eventId, meet        the calendar event and its Google Meet link
     print                the details the applicant was last told
     emailedAt, emailTest when, and whether that went to the test addresses
     threadId, reply      the email's thread, and the answer: { id, at, readAt }
     call                 Riley's call confirming it (_shared/interviewcalls.js)

   A screening call for later is `screening.callAt`: { day, time, planId, eventId, by, byEmail }. */

const db = require('./cosmos');
const { normLoc } = require('./access-rules');
const outbound = require('./outbound');
const retell = require('./retell');
const { interviewEmail } = require('./hiring-mail');
const { atsKind, atsSecond, atsAt, ATS_KINDS } = require('./hiring-rules');

const ROUNDS = ['ip', 'vi', 'wi'];
const OWNED = ['eventId', 'meet', 'print', 'emailedAt', 'emailTest', 'threadId', 'reply', 'call'];
const lower = (v) => String(v || '').trim().toLowerCase();
const nameOf = (e) => e.name || `${e.first || ''} ${e.last || ''}`.trim();
const staffBy = (staff, email) => staff.find(e => lower(e.workEmail) === lower(email)) || null;
const roundOf = (rec, r) => (r === 'wi' ? rec.workingInterview : (rec.interviews || {})[r]) || null;
/* does this person interview them */
const interviewedBy = (rec, email) => ROUNDS.some(r => ((roundOf(rec, r) || {}).interviewers || []).some(e => lower(e) === email));
/* the applicants someone at the team level works with: at their office, or ones they submitted or interview */
const ownApplicant = (me, email) => { const at = normLoc(me.location), mail = lower(email); return (d) => normLoc(d.office) === at || lower(d.requestedByEmail) === mail || interviewedBy(d, mail); };
const withRound = (rec, r, v) => (r === 'wi' ? { ...rec, workingInterview: v } : { ...rec, interviews: { ...(rec.interviews || {}), [r]: v } });
const without = (v, keys) => { const out = { ...v }; keys.forEach(k => { delete out[k]; }); return out; };
const bothTimes = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v.day || v.date || '') && /^\d{2}:\d{2}$/.test(v.time || '');
/* is this round one the applicant has now: not rejected, and the kind they are having */
const stands = (rec, r) => !rec.rejected && (r === 'wi' ? atsSecond(rec) : atsKind(rec) === r);

/* a browser's save, with the server's own part of each round put back as it is stored */
function keepOwned(rec, stored) {
  let out = rec;
  ROUNDS.forEach(r => {
    const v = roundOf(rec, r);
    if (!v || typeof v !== 'object') return;
    const had = (stored && roundOf(stored, r)) || {}, next = without(v, OWNED);
    OWNED.forEach(k => { if (had[k] !== undefined) next[k] = had[k]; });
    if (Array.isArray(next.interviewers)) next.interviewers = next.interviewers.map(lower).filter(Boolean);
    out = withRound(out, r, next);
  });
  return out;
}

const addressOf = (offices, name) => { const o = (offices || []).find(x => x.name === name) || {}; return [o.address, o.city, [o.state, o.zip].filter(Boolean).join(' ')].filter(Boolean).join(', '); };
const portal = (origin, rec) => [rec.role, rec.office].filter(Boolean).join(' · ') + (origin ? '\n' + origin : '');

/* After a save: calendar and email follow the rounds. `stored` is the record before it.
   → { rec, changed, result?: { sent, reason?, redirected? } } */
async function arrange({ rec, stored, staff, offices, origin, log = () => {}, now = Date.now() }) {
  let next = rec, result;
  for (const r of ROUNDS) {
    const had = stored && roundOf(stored, r), v = roundOf(next, r);
    if (!v || !stands(rec, r)) {
      const event = (had && had.eventId) || (v && v.eventId);
      if (!event) continue;
      try { await outbound.removeEvent(event); if (v) next = withRound(next, r, without(v, ['eventId', 'meet', 'print'])); } catch (e) { log('interview not taken off the calendar', e.message); }
      continue;
    }
    const day = v.day || v.date, people = (v.interviewers || []).map(e => staffBy(staff, e)).filter(Boolean);
    if (!v.sentAt || !bothTimes(v) || !people.length || retell.easternAt(day, v.time) <= now) continue;
    const address = r === 'vi' ? '' : addressOf(offices, rec.office), print = JSON.stringify([day, v.time, v.interviewers, address]);
    const pressed = !had || had.sentAt !== v.sentAt, news = v.print !== print;
    const onlyTest = v.emailTest && pressed && (await outbound.currentMode('email')) === 'live';
    if (!(news && (pressed || v.emailedAt)) && !(pressed && !v.emailedAt) && !onlyTest) continue;

    const other = r === 'wi' ? null : roundOf(next, r === 'ip' ? 'vi' : 'ip'), title = r === 'wi' ? 'Second Round Interview' : `First Round Interview · ${ATS_KINDS[r]}`;
    let kept = v;
    try {
      const event = await outbound.putEvent({ id: v.eventId, title: `${title} · ${rec.name || 'Applicant'}`, notes: portal(origin, rec), where: address, day, time: v.time, ...(v.minutes ? { minutes: v.minutes } : {}), guests: people.map(p => lower(p.workEmail)), meet: r === 'vi' });
      if (event) kept = { ...kept, eventId: event.id, ...(r === 'vi' ? { meet: event.meet } : {}) };
    } catch (e) { log('interview not put on the calendar', e.message); }
    if (!rec.email) result = { sent: false, reason: 'no email on file' };
    else if (r === 'vi' && !kept.meet) result = { sent: false, reason: 'Google did not give a Meet link' };
    else {
      const by = staffBy(staff, rec.requestedByEmail), reads = await outbound.canReadReplies();
      const told = [v, other].some(x => x && x.emailedAt && !(x.emailTest && onlyTest));
      const mail = interviewEmail(rec, { round: r, day, time: v.time, address, meet: kept.meet, people, by, changed: told });
      result = await outbound.sendEmail({ to: rec.email, toName: rec.name, applicantId: rec.id, why: 'Interview email', ...mail, fromName: by ? nameOf(by) : 'Pure Dental', replyTo: reads || !by ? undefined : by.workEmail });
      if (result.sent) kept = { ...without(kept, ['reply', 'threadId', 'call']), print, emailedAt: now, emailTest: !!result.redirected, ...(result.threadId ? { threadId: result.threadId } : {}) };
    }
    next = withRound(next, r, kept);
  }
  return { rec: next, changed: next !== rec, result };
}

/* ---- the screening call for later ---- */
/* Plan it: Riley rings `number` then and connects the applicant, and it is on the manager's
   calendar. Throws a plain-words Error when it can't be planned. → the record */
async function planCall({ rec, me, email, day, time, number, threadId, origin }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '') || !/^\d{2}:\d{2}$/.test(time || '')) throw new Error('A day and a time are needed');
  const at = retell.easternAt(day, time);
  if (!(at > Date.now())) throw new Error('That time has passed');
  const had = (rec.screening || {}).callAt || null, name = nameOf(me) || String(email).split('@')[0], first = me.first || name.split(' ')[0];
  const placed = await outbound.placeJoinCall({ kind: 'screening', at: Math.max(at, Date.now() + 70000), threadId, applicantId: rec.id, about: { name: rec.name || 'Applicant', email: rec.email || '' }, metadata: { applicantId: rec.id },
    employee: { number, first, name, email }, other: { number: rec.phone, name: rec.name, email: rec.email }, role: rec.role, why: 'Screening call: ' + (rec.name || 'Applicant') });
  if (!placed.planId) throw new Error(placed.reason || 'The call was not scheduled');
  if (had && had.planId) {
    try { await outbound.callOff(had.planId); }
    catch (e) { await outbound.callOff(placed.planId).catch(() => {}); throw new Error('The earlier call could not be changed'); }
  }
  let event = null;
  try { event = await outbound.putEvent({ id: had && had.eventId, title: `Screening Call · ${rec.name || 'Applicant'}`, notes: portal(origin, rec), day, time, guests: [lower(email)] }); } catch (e) { /* the call stands without it */ }
  return { ...rec, screening: { ...(rec.screening || {}), callAt: { day, time, planId: placed.planId, threadId, ...(event ? { eventId: event.id } : had && had.eventId ? { eventId: had.eventId } : {}), by: name, byEmail: lower(email) } } };
}
/* Take it back: Riley won't ring, and it comes off the calendar. → the record without it */
async function dropCall(rec, log = () => {}) {
  const had = (rec.screening || {}).callAt;
  if (!had) return rec;
  for (const take of [() => had.planId && outbound.callOff(had.planId), () => outbound.removeEvent(had.eventId)]) { try { await take(); } catch (e) { log('scheduled call not taken back', e.message); } }
  return { ...rec, screening: without(rec.screening, ['callAt']) };
}
/* it only stands while they are waiting to be screened */
const callStands = (rec) => !rec.rejected && atsAt(rec) === 'call';

const APPLICANTS = db.collPath('applicants');
async function save(rec) {
  const r = await db.cosmos({ verb: 'POST', resId: APPLICANTS, path: `/${APPLICANTS}/docs`, body: rec, partitionKey: rec.office, upsert: true });
  if (r.status !== 200 && r.status !== 201) throw new Error('applicant save failed: ' + r.status);
  return rec;
}
/* A scheduled call has started ringing (api/retellwebhook): the applicant shows it as called. */
async function callRang(call) {
  const m = call.metadata || {};
  const rec = (await db.listAll(APPLICANTS)).map(db.strip).find(a => a.id === m.applicantId);
  if (!rec) return null;
  const plan = (rec.screening || {}).callAt || {};
  return save({ ...rec, screening: { ...without(rec.screening || {}, plan.threadId === m.entryId ? ['callAt'] : []), entryId: m.entryId, placedAt: call.start_timestamp || Date.now(), by: plan.by || (rec.screening || {}).by || '', connectedAt: null } });
}

/* ---- answers ---- */
/* Marks applicants whose answer to the screening email or an interview email has reached the
   Outbox → those that changed. An interview keeps the newest answer, unread until it is opened. */
async function answered(docs) {
  const threads = (d) => [(d.screening || {}).reply ? '' : (d.screening || {}).threadId, ...ROUNDS.map(r => (stands(d, r) && (roundOf(d, r) || {}).threadId) || '')].filter(Boolean);
  const waiting = docs.filter(d => threads(d).length);
  if (!waiting.length) return [];
  await outbound.collectReplies();
  const got = (await outbound.listOutbox()).filter(e => e.direction === 'inbound' && e.threadId).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return waiting.map(d => {
    let next = d;
    const s = d.screening || {}, first = s.threadId && !s.reply && got.find(e => e.threadId === s.threadId);
    if (first) next = { ...next, screening: { ...s, reply: { at: Date.parse(first.at), id: first.id } } };
    ROUNDS.forEach(r => {
      const v = roundOf(d, r), last = v && v.threadId && stands(d, r) && got.filter(e => e.threadId === v.threadId).pop();
      if (last && !(v.reply && v.reply.id === last.id)) next = withRound(next, r, { ...v, reply: { at: Date.parse(last.at), id: last.id } });
    });
    return next === d ? null : next;
  }).filter(Boolean);
}
/* the manager has opened the answers → the record, or null when there was nothing unread */
function readReplies(rec, now = Date.now()) {
  let next = rec;
  ROUNDS.forEach(r => { const v = roundOf(rec, r); if (v && v.reply && !v.reply.readAt) next = withRound(next, r, { ...v, reply: { ...v.reply, readAt: now } }); });
  return next === rec ? null : next;
}

module.exports = { ROUNDS, roundOf, ownApplicant, withRound, stands, keepOwned, arrange, planCall, dropCall, callStands, callRang, answered, readReplies, save };
