/* api/_shared/learning.js — the Learning library: what is saved, who has to do what by when,
   and the reminders.

   Saved in the notices container under two partitions of its own, which no person's inbox reads:
     LIBRARY  one document per training: its details, its file or link, and its assignments
     PEOPLE   one document per person: what they completed, orientation checkmarks, and which
              reminders they have had
   Uploaded files are in the private `training` blob container, under the training's id.

   A training holds any number of assignments (rules), so one training can be a one-time task
   for new hires and a yearly one for everybody:
     { id, who: { type: 'everyone' | 'newhires' | 'managers' | 'departments' | 'people',
                  departments: [name], people: [{ id, at }] },
       repeat: 'once' | 'yearly', due: { days } | { date }, reminders: [days before],
       from: 'YYYY-MM-DD', at, by }
   Days are calendar days in New York. */

const db = require('./cosmos');
const outbound = require('./outbound');
const { writeNotice } = require('./notices');
const { isActive } = require('./access-rules');

const COLL = db.collPath('notices');
const LIBRARY = '~learning', PEOPLE = '~learning-people';
const FILES = 'training';
const BASE = process.env.PORTAL_URL || 'https://peopleportal.puredental.com';
const REOPEN = 30;                              // a yearly training opens again this many days before it is due
const REMINDERS = [30, 14, 7, 3, 1, 0];

/* ---- days ---- */
const dayOf = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d + 'T12:00:00Z')) && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d;
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
/* the same date n years on; February 29 becomes February 28 */
const addYears = (d, n) => { const out = (Number(d.slice(0, 4)) + n) + d.slice(4); return isDay(out) ? out : out.slice(0, 8) + '28'; };
const later = (a, b) => (a > b ? a : b);
/* a roster start date as YYYY-MM-DD, from that or from 3/14/2026; '' when there is none */
function startOf(emp) {
  const s = String((emp && emp.startDate) || '').trim();
  if (isDay(s.slice(0, 10))) return s.slice(0, 10);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  const d = m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : '';
  return isDay(d) ? d : '';
}
const longDay = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });

/* ---- where one person stands on one assignment ----
   done: their completion times for this training, oldest first. isManager(emp) → boolean.
   → null when the assignment is not theirs, else { state: 'todo' | 'overdue' | 'done', due, next?, completedAt?, start } */
function standOne(rule, emp, done, today, isManager) {
  const who = rule.who || {};
  const started = startOf(emp);
  let start = later(rule.from, started), counts = done;
  if (who.type === 'newhires') { if (!started || started < rule.from) return null; }
  else if (who.type === 'managers') { if (!isManager(emp)) return null; }
  else if (who.type === 'departments') { if (!(who.departments || []).includes(emp.department)) return null; }
  else if (who.type === 'people') {
    const p = (who.people || []).find(x => x.id === emp.id);
    if (!p) return null;
    start = dayOf(p.at);
    // asked for by name: what they did before being asked does not count
    if (rule.repeat === 'once') counts = done.filter(t => t >= p.at);
  } else if (who.type !== 'everyone') return null;

  const last = counts[counts.length - 1];
  const open = (due) => ({ state: today > due ? 'overdue' : 'todo', due, start, ...(last ? { completedAt: last } : {}) });
  const date = rule.due.date;

  if (rule.repeat === 'once') {
    if (last) return { state: 'done', completedAt: last, start };
    if (!date) return open(addDays(start, rule.due.days));
    return start > date ? null : open(date);    // joined after the date had passed
  }

  let due, met = false;                         // met: something they did counts toward the current year
  if (!date) {
    const again = last && addYears(dayOf(last), 1), first = addDays(rule.from, rule.due.days);
    met = !!again && again > rule.from;
    due = again ? later(again, first) : addDays(start, rule.due.days);
  } else {
    const dateFrom = (d) => { let n = 0; while (addYears(date, n) < d) n++; return addYears(date, n); };   // the first yearly date on or after a day
    due = dateFrom(start);
    for (const t of counts) {
      const d = dayOf(t);
      if (d > due) { due = dateFrom(addDays(d, REOPEN + 1)); met = true; }        // late: covers every date missed so far
      else if (d > addYears(due, -1)) { due = addYears(due, 1); met = true; }     // in time for this one
    }
  }
  return met && today < addDays(due, -REOPEN) ? { state: 'done', completedAt: last, next: due, start } : open(due);
}

/* The one that matters most when several assignments cover the same person: the open one due
   first, else the one that comes round soonest. null = not assigned. */
function stand(training, emp, done, today, isManager) {
  const all = (training.rules || []).map(r => { const s = standOne(r, emp, done, today, isManager); return s && { ...s, rule: r }; }).filter(Boolean);
  const open = all.filter(s => s.state !== 'done').sort((a, b) => a.due.localeCompare(b.due));
  if (open.length) return open[0];
  return all.sort((a, b) => (a.next || '9').localeCompare(b.next || '9'))[0] || null;
}

const doneTimes = (person, trainingId) => ((person && person.completions) || []).filter(c => c.trainingId === trainingId).map(c => c.at).sort();

/* ---- saved documents ---- */
async function read(id, key) {
  const r = await db.cosmos({ verb: 'GET', resId: `${COLL}/docs/${id}`, path: `/${COLL}/docs/${id}`, partitionKey: key });
  if (r.status === 404) return { doc: null, etag: null };
  if (r.status !== 200) throw new Error('learning read failed: ' + r.status);
  return { doc: r.body && r.body.id === id ? db.strip(r.body) : null, etag: (r.body && r.body._etag) || null };
}
/* Change one document: fn(current or null) → the next one. Saved only if nobody changed it in
   between; on a clash it reads again and tries again. */
async function change(id, key, fn) {
  for (let i = 0; i < 5; i++) {
    const { doc, etag } = await read(id, key);
    const next = { ...(await fn(doc)), id, toEmail: key };
    const r = await db.cosmos({ verb: 'POST', resId: COLL, path: `/${COLL}/docs`, body: next, partitionKey: key, ...(doc ? { upsert: true, ifMatch: etag || undefined } : {}) });
    if (r.status === 200 || r.status === 201) return next;
    if (r.status !== 412 && r.status !== 409) throw new Error('learning save failed: ' + r.status);
  }
  throw new Error('learning save failed: too many changes at once');
}
const list = async (key) => (await db.listAll(COLL, { partitionKey: key })).map(db.strip).filter(d => d.toEmail === key);
const personId = (empId) => 'lp-' + String(empId).replace(/[\/\\?#]/g, '_');

const trainings = async () => (await list(LIBRARY)).filter(t => t.kind === 'training' && !t.removedAt);
const getTraining = async (id) => { const { doc } = await read(id, LIBRARY); return doc && doc.kind === 'training' ? doc : null; };
const changeTraining = (id, fn) => change(id, LIBRARY, fn);
const people = async () => { const out = {}; (await list(PEOPLE)).forEach(p => { out[p.empId] = p; }); return out; };
const getPerson = async (empId) => (await read(personId(empId), PEOPLE)).doc;
const changePerson = (empId, fn) => change(personId(empId), PEOPLE, (p) => ({ ...fn(p || { completions: [], sent: {} }), kind: 'learning-person', empId }));

/* ---- reminders ----
   A person hears once that a training is theirs (portal notice), then once for each reminder
   chosen on the assignment (portal notice and email). A day the job missed is caught up with
   one reminder, not several. What was sent is saved before it goes, so nobody hears twice.
   Nobody on leave is reminded. */
const NONE = 999;
const escape = (s) => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const plural = (n) => `${n} day${n === 1 ? '' : 's'}`;

function nextMessage(training, s, before, today) {
  if (!s || s.state === 'done' || today < s.start) return null;
  const left = daysBetween(today, s.due);
  const reached = (s.rule.reminders || []).filter(r => r >= left);
  const mark = reached.length ? Math.min(...reached) : NONE;
  const when = left < 0 ? `This was due ${longDay(s.due)}.` : left === 0 ? 'This is due today.' : `Due ${longDay(s.due)}, in ${plural(left)}.`;
  if (before === undefined) return { mark, stage: 'new', title: (s.completedAt ? 'Training due again: ' : 'New training: ') + training.title, body: when };
  if (left < 0 || mark >= before) return null;
  return { mark, stage: String(mark), email: true, title: 'Training reminder: ' + training.title, body: when };
}

/* → { sent, more, errors }. `room` is how many milliseconds it may take; more: true means some
   are left for the next run. */
async function remind(context, { list: some, roster, isManager, now = Date.now(), room = 25000 }) {
  const began = Date.now(), today = dayOf(now), out = { sent: 0, more: false, errors: [] };
  const todo = some.filter(t => (t.rules || []).length);
  if (!todo.length) return out;
  const saved = await people();
  const staff = roster.filter(e => isActive(e) && e.status !== 'On Leave' && !e.test && e.workEmail);
  const one = async (emp) => {
    const mine = saved[emp.id], msgs = [];
    for (const t of todo) {
      const s = stand(t, emp, doneTimes(mine, t.id), today, isManager), key = s && s.due ? t.id + '|' + s.due : '';
      const m = nextMessage(t, s, mine && mine.sent ? mine.sent[key] : undefined, today);
      if (m) msgs.push({ ...m, key, id: `lr-${t.id}-${emp.id}-${s.due}-${m.stage}` });
    }
    if (!msgs.length) return;
    await changePerson(emp.id, (p) => {
      const sent = { ...(p.sent || {}) };
      Object.keys(sent).forEach(k => { if (k.split('|')[1] < addDays(today, -400)) delete sent[k]; });
      msgs.forEach(m => { sent[m.key] = m.mark; });
      return { ...p, sent };
    });
    for (const m of msgs) {
      await writeNotice(context, { id: m.id, to: emp.workEmail, from: { name: 'Learning' }, recipient: emp, title: m.title, body: m.body, category: 'action', deepLink: { view: 'library' }, why: 'Training', live: false });
      if (m.email) {
        const html = `<p>Hi ${escape(emp.nickname || emp.first || 'there')},</p><p><b>${escape(m.title.replace('Training reminder: ', ''))}</b></p><p>${escape(m.body)}</p><p><a href="${escape(BASE)}">Open the People Portal</a> and choose Learning.</p><p>Pure Dental</p>`;
        const r = await outbound.sendEmail({ to: emp.workEmail, toName: emp.name || `${emp.first || ''} ${emp.last || ''}`.trim(), subject: m.title, html, fromName: 'Pure Dental', why: 'Training reminder' });
        if (!r.sent && !r.recorded) out.errors.push('email: ' + (r.reason || 'not sent'));
      }
      out.sent++;
    }
  };
  for (let i = 0; i < staff.length; i += 10) {
    if (Date.now() - began > room) { out.more = true; break; }
    await Promise.all(staff.slice(i, i + 10).map(emp => one(emp).catch(e => out.errors.push(`${emp.id}: ${e.message}`))));
  }
  return out;
}

/* A training taken out of the library: its notices leave the bell of everyone who got one.
   They stay saved, marked removed, like any notice a person removes. */
async function withdraw(trainingId, roster, room = 20000) {
  const began = Date.now(), saved = await people(), todo = [];
  for (const emp of roster) {
    const sent = (saved[emp.id] && saved[emp.id].sent) || {}, key = String(emp.workEmail || '').toLowerCase();
    if (!key) continue;
    for (const [k, mark] of Object.entries(sent)) {
      const [id, due] = k.split('|');
      if (id === trainingId) ['new', ...REMINDERS.filter(n => n >= mark)].forEach(stage => todo.push({ key, id: `lr-${id}-${emp.id}-${due}-${stage}` }));
    }
  }
  const one = async ({ id, key }) => {
    const { doc, etag } = await read(id, key);
    if (!doc || doc.removedAt) return;
    const r = await db.cosmos({ verb: 'POST', resId: COLL, path: `/${COLL}/docs`, body: { ...doc, read: true, removedAt: new Date().toISOString() }, partitionKey: key, upsert: true, ifMatch: etag || undefined });
    if (![200, 201, 412].includes(r.status)) throw new Error('notice not removed: ' + r.status);
  };
  for (let i = 0; i < todo.length && Date.now() - began < room; i += 10) await Promise.all(todo.slice(i, i + 10).map(one));
}

module.exports = { withdraw, LIBRARY, PEOPLE, FILES, REMINDERS, dayOf, isDay, addDays, addYears, startOf, standOne, stand, doneTimes, trainings, getTraining, changeTraining, people, getPerson, changePerson, nextMessage, remind };
