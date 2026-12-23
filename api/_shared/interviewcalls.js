/* api/_shared/interviewcalls.js — Riley calls an applicant the business day before their
   interview to confirm it.

   Off until the INTERVIEW_CALLS setting is "on"; unset or anything else places no calls.
   An applicant is called only once their interview email has gone out (`emailedAt` on the
   round), because Riley refers them to it.

   run(context, now)          places the day's calls (api/interviewcalls, once each weekday)
   finished(context, call)    what the call came to (api/retellwebhook): saved on the round, and
                              the manager is told when the applicant can't come, wasn't reached,
                              or asked something. While Call is on Test the answer came from a
                              test phone, so nothing is saved on the applicant and nobody is told.

   Every call leaves through the checkpoint (_shared/outbound.js), so it follows the Call switch. */

const db = require('./cosmos');
const outbound = require('./outbound');
const retell = require('./retell');
const { isActive } = require('./access-rules');
const { writeNotice } = require('./notices');

const APPLICANTS = db.collPath('applicants');
const ROUNDS = ['ip', 'vi', 'wi'];
const ROUND_NAMES = { ip: 'First Round', vi: 'First Round', wi: 'Second Round' };
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const on = () => String(process.env.INTERVIEW_CALLS || '').trim().toLowerCase() === 'on';

const nameOf = (e) => e.name || `${e.first || ''} ${e.last || ''}`.trim();
const firstOf = (name) => String(name || '').trim().split(/\s+/)[0] || '';
const today = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(now));
const plus = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const weekday = (day) => new Date(day + 'T12:00:00Z').getUTCDay();
/* '14:30' → '2:30 PM', '14:00' → '2 PM' */
function sayTime(t) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
  return m ? `${+m[1] % 12 || 12}${m[2] === '00' ? '' : ':' + m[2]} ${+m[1] < 12 ? 'AM' : 'PM'}` : '';
}
/* the interview days a call on `day` is for: every day up to and including the next business
   day, so Friday covers the weekend and Monday. Nothing on a weekend. */
function daysFor(day) {
  if ([0, 6].includes(weekday(day))) return [];
  const out = [];
  let d = day;
  do { d = plus(d, 1); out.push(d); } while ([0, 6].includes(weekday(d)));
  return out;
}
const roundOf = (rec, r) => (r === 'wi' ? rec.workingInterview : (rec.interviews || {})[r]) || null;
const printOf = (v) => [v.day || v.date, v.time].join(' ');
const withRound = (rec, r, v) => (r === 'wi' ? { ...rec, workingInterview: v } : { ...rec, interviews: { ...(rec.interviews || {}), [r]: v } });
async function save(rec) {
  const r = await db.cosmos({ verb: 'POST', resId: APPLICANTS, path: `/${APPLICANTS}/docs`, body: rec, partitionKey: rec.office, upsert: true });
  if (r.status !== 200 && r.status !== 201) throw new Error('applicant save failed: ' + r.status);
}

/* the rounds to call about on `day` that have not been called about at that day and time */
function due(applicants, day) {
  const days = daysFor(day);
  return applicants.filter(a => !a.rejected).flatMap(rec => ROUNDS.map(round => ({ rec, round, v: roundOf(rec, round) })))
    .filter(({ v }) => v && v.emailedAt && v.time && (v.interviewers || []).length && days.includes(v.day || v.date) && !(v.call && v.call.for === printOf(v)));
}
function lines(rec, v, manager, staff, day) {
  const on = v.day || v.date;
  const people = v.interviewers.map(e => staff.find(s => String(s.workEmail || '').toLowerCase() === String(e).toLowerCase())).filter(Boolean).map(nameOf);
  const [first, ...rest] = String(rec.name || '').trim().split(/\s+/);
  return { call_kind: 'interview', cant_talk: 'no', first_name: first || '', last_name: rest.join(' '), email: rec.email || '', phone_number: rec.phone || '', role: rec.role || '',
    interview_when: `${on === plus(day, 1) ? 'tomorrow' : WEEKDAYS[weekday(on)]} at ${sayTime(v.time)}`,
    interview_with: people.length > 1 ? people.slice(0, -1).join(', ') + ' and ' + people[people.length - 1] : people[0] || 'our team',
    manager_first: firstOf(manager ? nameOf(manager) : '') || 'our team' };
}
const managerOf = (rec, staff) => staff.find(e => isActive(e) && e.workEmail && String(e.workEmail).toLowerCase() === String(rec.requestedByEmail || '').toLowerCase()) || null;

async function tell(context, rec, round, v, manager, title, extra) {
  if (!manager) return false;
  await writeNotice(context, { to: manager.workEmail, from: { name: 'Riley' }, recipient: manager, title: `${title} · ${rec.name || 'Applicant'}`,
    body: [ROUND_NAMES[round], retell.dayName(v.day || v.date), sayTime(v.time), extra].filter(Boolean).join(' · '), deepLink: { view: 'applicants', applicantId: rec.id }, why: 'Interview call' });
  return true;
}

async function run(context, now = Date.now()) {
  if (!on()) return { on: false, placed: 0 };
  const day = today(now), done = { on: true, placed: 0, notPlaced: 0, errors: [] };
  const [applicants, staff] = await Promise.all([db.listAll(APPLICANTS), db.listAll(db.collPath('roster'))]);
  const live = (await outbound.currentMode('call')) === 'live';
  const latest = {};                                        // a second round on the same person builds on the first's save
  for (const { rec: found, round, v } of due(applicants.map(db.strip), day)) {
    try {
      const rec = latest[found.id] || found, manager = managerOf(rec, staff);
      const mark = (call) => { latest[found.id] = withRound(rec, round, { ...v, call: { for: printOf(v), at: new Date(now).toISOString(), ...call } }); return save(latest[found.id]); };
      await mark({});                                       // saved first, so a second run can't ring them twice
      const vars = lines(rec, v, manager, staff, day);
      const r = await outbound.placeCall({ to: rec.phone, name: rec.name, email: rec.email, vars, why: 'Interview confirmation', applicantId: rec.id,
        metadata: { interview: { applicantId: rec.id, round, for: printOf(v), live } }, firstDay: retell.firstDayAt(v.day || v.date, sayTime(v.time)), voicemail: VOICEMAIL });
      if (r.placed || r.scheduled) { done.placed++; continue; }
      done.notPlaced++;
      await mark({ outcome: 'not_called', reason: r.reason || '' });
      if (live) await tell(context, rec, round, v, manager, 'Interview Not Confirmed', 'Riley could not call: ' + (r.reason || 'unknown'));
    } catch (e) { done.errors.push(`${found.id}: ${e.message}`); }
  }
  return done;
}

/* left on voicemail instead of the welcome call's message */
const VOICEMAIL = "Hi {{first_name}}! This is Riley, from Pure Dental, calling to confirm your interview {{interview_when}}. The details are in the email we sent. If you can't make it, just reply to that email. Have a great day!";

async function finished(context, call) {
  const about = call.metadata.interview, said = call.collected_dynamic_variables || {}, how = outbound.callHow(call);
  if (!about.live) return { test: true, how };
  const rec = (await db.listAll(APPLICANTS)).map(db.strip).find(a => a.id === about.applicantId);
  const v = rec && roundOf(rec, about.round);
  if (!v || printOf(v) !== about.for) return { stale: true, how };   // moved or taken off since the call was placed
  await save(withRound(rec, about.round, { ...v, call: { ...(v.call || {}), for: about.for, outcome: how, answeredAt: new Date(call.end_timestamp || Date.now()).toISOString() } }));
  const question = String(said.question || '').trim(), asked = question ? 'Asked: ' + question : '';
  const manager = managerOf(rec, await db.listAll(db.collPath('roster')));
  const title = how === 'Confirmed' ? (question ? 'Applicant Question' : '') : how === "Can't make it" ? "Can't Make Interview" : 'Interview Not Confirmed';
  if (rec.rejected || !title) return { how };
  return { how, told: await tell(context, rec, about.round, v, manager, title, [title === 'Interview Not Confirmed' ? how : '', asked].filter(Boolean).join(' · ')) };
}

module.exports = { run, finished, due, daysFor, sayTime, on };
