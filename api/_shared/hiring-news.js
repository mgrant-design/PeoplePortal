/* api/_shared/hiring-news.js — what happened to an applicant, told once in the bell to each person
   it concerns and never to whoever did it. What someone has to do is _shared/todo.js. */
const { writeNotice } = require('./notices');
const todo = require('./todo');
const { isActive } = require('./access-rules');

const lower = (v) => String(v || '').trim().toLowerCase();
const nameOf = (e) => e.name || `${e.first || ''} ${e.last || ''}`.trim();

async function tell(context, rec, { to, by, staff, ...notice }) {
  const emails = [...new Set(to.map(lower))].filter(e => e && e !== lower(by && by.email));
  let sent = 0;
  for (const email of emails) {
    const person = staff.find(e => isActive(e) && lower(e.workEmail) === email);
    if (!person) continue;
    try { await writeNotice(context, { to: email, from: by || { name: rec.name }, recipient: person, deepLink: { view: 'applicants', applicantId: rec.id }, ...notice }); sent++; }
    catch (e) { context.log.warn('hiring notice failed', e); }
  }
  return sent;
}
/* whoever sent the offer; an offer from before that was kept is found by their name */
const senderOf = (rec, staff) => lower((rec.offer || {}).sentByEmail) || lower((staff.find(e => nameOf(e) === (rec.offer || {}).approvedBy) || {}).workEmail);

/* what: 'sent', 'signed' or 'declined'; by: { email, name } of the employee who did it, if one
   did; c: { employees, support } */
function offerNews(context, rec, what, { by, c }) {
  const o = rec.offer || {}, staff = c.employees, approvers = todo.offerApprovers(c.support);
  const to = what === 'signed' ? [rec.requestedByEmail, senderOf(rec, staff)]
    : what === 'declined' ? [rec.requestedByEmail].filter(e => !approvers.includes(lower(e)))   // an approver has it in To Do
    : [rec.requestedByEmail];
  return tell(context, rec, { to, by, staff, category: 'message', why: 'Offer ' + what, title: `Offer ${what} · ${rec.name || 'Applicant'}`,
    body: [todo.aboutLine(rec), what === 'declined' ? o.declineReason : ''].filter(Boolean).join(' · ') });
}
/* the second round's hours, for Accounting to pay */
function hoursNews(context, rec, { by, c }) {
  const w = rec.workingInterview || {}, hours = Number(w.hours);
  return tell(context, rec, { to: todo.accounting(c).map(e => e.workEmail), by, staff: c.employees, category: 'action', why: 'Second round hours sent', title: 'Second Round Hours · ' + (rec.name || 'Applicant'),
    body: `${hours} hour${hours === 1 ? '' : 's'} on ${todo.when(w.date)}${rec.office ? ' · ' + rec.office : ''}`, since: Date.now(), line: 'Second round hours to pay: ' + todo.chatLine(rec) });
}

module.exports = { offerNews, hoursNews };
