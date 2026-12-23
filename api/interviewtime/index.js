/* api/interviewtime/index.js — the page an applicant opens from the screening email to choose their
   interview time. No sign-in: they hold the long random token mailed to them.

   GET  ?id=&token=                  → { days: { 'YYYY-MM-DD': ['HH:MM', …] }, minutes, booked, today }
                                       or { embed } when Google's list can't be read
   POST { id, token, day, time }     → books it, or moves the one they have. The time is checked
                                       again first; one just taken answers 409 with the new days.

   The times are the open ones on the booking page of whoever sent the email. Booking makes it
   their first round interview, a virtual one: the calendar event, the Google Meet link and the
   email follow it the same way as one a manager schedules (_shared/interviews.js). */

const { listAll, strip, collPath, cosmosConfigured, loadRosterAndSupport } = require('../_shared/cosmos');
const { atsAt, atsReached } = require('../_shared/hiring-rules');
const { siteOrigin } = require('../_shared/texts');
const { logAudit } = require('../_shared/audit');
const { broadcast } = require('../_shared/push');
const { easternAt } = require('../_shared/retell');
const interviews = require('../_shared/interviews');
const pages = require('../_shared/booking-page');

const lower = (v) => String(v || '').trim().toLowerCase();
const GONE = 'This link is no longer open. Please reply to the email it came in.';
const round = (rec) => (rec.interviews || {}).vi || null;
/* they may choose while they wait to be screened, and change it until it begins */
const mayChange = (rec) => atsAt(rec) === 'call' || (atsAt(rec) === 'vi_f' && !!(round(rec) || {}).picked && easternAt(round(rec).day, round(rec).time) > Date.now());

module.exports = async function (context, req) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const answer = (status, body) => { context.res = { status, headers, body: JSON.stringify(body) }; };
  if (req.method === 'OPTIONS') return answer(204, {});
  if (!cosmosConfigured()) return answer(500, { error: 'Missing Cosmos config' });
  const input = (req.method === 'GET' ? req.query : req.body) || {};
  const id = String(input.id || ''), token = String(input.token || '');
  if (!id || !token) return answer(400, { error: GONE });
  try {
    const docs = (await listAll(collPath('applicants'))).map(strip), rec = docs.find(d => d.id === id);
    const pick = rec && rec.screening && rec.screening.pick;
    if (!pick || pick.token !== token || !(Date.now() < pick.expires) || rec.rejected || !mayChange(rec)) return answer(404, { error: GONE });
    const { employees, support } = await loadRosterAndSupport();
    const host = employees.find(e => lower(e.workEmail) === lower(pick.host)), page = host && await pages.load(host.id);
    if (!page || !page.link) return answer(404, { error: GONE });

    const mine = atsAt(rec) === 'vi_f' ? round(rec) : null, people = [...new Set([lower(host.workEmail), ...page.also.map(lower)])];
    /* open on Google's page, and not already given to someone else here */
    const read = async () => {
      const taken = new Set(docs.filter(d => d.id !== id && interviews.stands(d, 'vi') && round(d) && (round(d).interviewers || []).some(e => people.includes(lower(e)))).map(d => round(d).day + ' ' + round(d).time));
      return (await pages.slots(page.link)).filter(s => !taken.has(s.day + ' ' + s.time));
    };
    const view = (list) => ({ days: list.reduce((o, s) => { (o[s.day] = o[s.day] || []).push(s.time); return o; }, {}), minutes: (mine && mine.minutes) || (list[0] || {}).minutes || 30,
      booked: mine ? { day: mine.day, time: mine.time } : null, today: pages.eastern(Date.now()).day });
    let open;
    try { open = await read(); }
    catch (e) {
      context.log.error('booking page not read', e);
      if (req.method === 'GET') { try { return answer(200, { embed: await pages.embed(page.link) }); } catch (x) { /* the message below */ } }
      return answer(502, { error: 'The times couldn’t be loaded. Please try again.' });
    }
    if (req.method === 'GET') return answer(200, view(open));

    const slot = open.find(s => s.day === input.day && s.time === input.time);
    if (!slot) return answer(409, { error: 'That time was just taken. Please choose another.', ...view(open) });
    let next = { ...rec, firstKind: 'vi', at: 'vi_f', stage: 'interview', updatedAt: new Date().toISOString(),
      interviews: { ...(rec.interviews || {}), vi: { ...(mine || {}), day: slot.day, time: slot.time, minutes: slot.minutes, interviewers: people, picked: true, sentAt: Date.now() } } };
    if (atsAt(rec) !== 'vi_f') next.atSince = Date.now();
    delete next.backAt;
    next.reached = atsReached(rec, next, Date.now());
    next = await interviews.save(await interviews.dropCall(next, context.log.warn));
    const done = await interviews.arrange({ rec: next, stored: rec, staff: employees, offices: (support || {}).offices, origin: siteOrigin(req), log: context.log.warn });
    if (done.changed) next = await interviews.save(done.rec);
    if (!(round(next) || {}).eventId) context.log.error('a chosen interview time is not on the calendar', id);
    broadcast(context, 'applicants-changed', { at: Date.now() });
    await logAudit({ subjectType: 'applicant', subjectId: id, action: 'edited', actorEmail: rec.email || 'applicant', detail: `Chose their interview time: ${slot.day} ${slot.time}` });
    return answer(200, { booked: { day: slot.day, time: slot.time }, minutes: slot.minutes, emailed: !!(done.result && done.result.sent) });
  } catch (e) {
    context.log.error('interview time failed', e);
    return answer(500, { error: 'Something went wrong. Please try again.' });
  }
};
