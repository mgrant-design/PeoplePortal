/* api/todochat/index.js — POST, from a GitHub Actions timer on weekdays
   (.github/workflows/todo-chat.yml): one private Google Chat message at noon Eastern to each
   person with something in To Do that has waited more than one business day
   (_shared/todo.js message). Nothing overdue, no message.

   It does nothing before noon, and once a day's messages are out it does nothing until the next
   weekday. Whoever has had today's message is remembered, so nobody gets it twice.
   Where messages go follows the Google Chat switch in the Outbox (_shared/outbound.js).
   Guarded by the same secret as the daily cleanup, RETENTION_JOB_SECRET. */

const crypto = require('crypto');
const db = require('../_shared/cosmos');
const outbound = require('../_shared/outbound');
const todo = require('../_shared/todo');
const { isActive } = require('../_shared/access-rules');
const { pageLink } = require('../_shared/texts');

const APP = db.collPath('appState'), NOTICES = db.collPath('notices'), APPROVALS = db.collPath('approvals');
const DOC = 'todo-chat';
const ROOM = 25000;   // a request may run 45 seconds; what is left is sent by the next one (more: true)
const same = (a, b) => { const h = (v) => crypto.createHash('sha256').update(String(v)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };

async function sentToday(day) {
  const r = await db.cosmos({ verb: 'GET', resId: `${APP}/docs/${DOC}`, path: `/${APP}/docs/${DOC}`, partitionKey: DOC });
  return r.status === 200 && r.body && r.body.id === DOC && r.body.day === day ? r.body : { id: DOC, type: DOC, day, sent: [] };
}
async function remember(doc) {
  const r = await db.cosmos({ verb: 'POST', resId: APP, path: `/${APP}/docs`, body: db.strip(doc), partitionKey: DOC, upsert: true });
  if (r.status !== 200 && r.status !== 201) throw new Error('not remembered: ' + r.status);
}

async function run(context, req, now) {
  const day = todo.easternDay(now), out = { sent: 0, errors: [] };
  if (todo.weekend(day) || todo.easternTime(now) < '12:00') return { ...out, early: true };
  const mark = await sentToday(day);
  if (mark.done) return out;
  const roster = await db.loadRosterAndSupport(), c = { employees: roster.employees, support: roster.support || {} };
  const docs = await todo.withAnswers(await todo.applicants({ after: now, log: context.log.warn }), context.log.warn);
  const hired = await todo.runs({ after: now }), gone = await todo.leaving({ after: now });
  const pending = await db.queryAll(APPROVALS, [['status', '=', 'pending']]);
  const people = c.employees.filter(e => isActive(e) && e.workEmail && !mark.sent.includes(e.workEmail.toLowerCase()));
  const texts = [];
  for (let i = 0; i < people.length; i += 10) {
    await Promise.all(people.slice(i, i + 10).map(async (person) => {
      const email = person.workEmail.toLowerCase(), stored = (await db.listAll(NOTICES, { partitionKey: email })).map(db.strip);
      const text = todo.message(todo.withItems(stored, todo.forPerson(docs, person, c, hired, gone)), todo.waitingOn(pending, email), now);
      if (text) texts.push({ email, person, text });
    }));
  }
  for (const { email, person, text } of texts) {
    if (Date.now() - now > ROOM) return { ...out, more: true };
    mark.sent.push(email);
    await remember(mark);                               // first, so a run that stops half way repeats nobody
    const r = await outbound.chatPerson({ to: email, name: person.name || `${person.first || ''} ${person.last || ''}`.trim(), text, link: { label: 'Open To Do', url: pageLink(req, 'todo') }, why: 'To Do reminder', todo: true });
    if (r.posted || r.recorded) out.sent++; else out.errors.push(r.error || 'not sent');
  }
  await remember({ ...mark, done: true });
  return out;
}

module.exports = async function (context, req) {
  const headers = { 'Content-Type': 'application/json' };
  const secret = process.env.RETENTION_JOB_SECRET || '';
  if (!secret || !same((req.headers || {})['x-retention-secret'] || '', secret)) { context.res = { status: 401, headers, body: { error: 'Not authorized' } }; return; }
  try {
    const done = await run(context, req, Date.now());
    done.errors.forEach(e => context.log.error('todochat', e));
    context.res = { status: done.errors.length ? 500 : 200, headers, body: { sent: done.sent, early: !!done.early, more: !!done.more, errors: done.errors.length } };
  } catch (e) { context.log.error('todochat', e); context.res = { status: 500, headers, body: { error: 'The messages did not go out' } }; }
};
