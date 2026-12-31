/* api/_shared/todo.js — what each person has to do about applicants and new hires, worked out from the records,
   so an item is gone as soon as the work is done. Used by the bell (api/notify) and the noon
   Google Chat message (api/todochat).

   An item reads like a notice: { id, category: 'action', title, body, createdAt, deepLink,
   since, line }. `since` is when it began waiting on them; `line` is its words in the noon
   message, and one without a line is never in it. */

const db = require('./cosmos');
const interviews = require('./interviews');
const { atsAt, ATS_KINDS } = require('./hiring-rules');
const { describeApproval, KIND_LABEL } = require('./approvals-text');
const { currentStep } = require('./approval-flow');
const { easternAt } = require('./retell');
const offboarding = require('./offboarding');
const { exclOpen, paychexWaits, onHold } = require('./onboarding-rules');
const { isActive } = require('./access-rules');
const { accessFor } = require('./caller');

const lower = (v) => String(v || '').trim().toLowerCase();
const ACTIVE = ['screening', 'interview', 'working', 'offer'];   // the stages with something to do
const inOf = (rec) => [(rec.offer && rec.offer.role) || rec.role, rec.office].filter(Boolean);
const aboutLine = (rec) => inOf(rec).join(' · ');
const chatLine = (rec) => [rec.name || 'Applicant', ...inOf(rec)].join(', ');
/* 'Jan 5 · 2:00 PM' */
function when(day, time) {
  const d = new Date(`${day}T${time || '12:00'}:00Z`);
  return isNaN(d) ? '' : d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }) + (time ? ' · ' + d.toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' }) : '');
}
const offerApprovers = (support) => [].concat((((support || {}).approvers) || {}).offer || []).map(lower).filter(Boolean);

/* everything one person still has to do. person: { email, id, canOpen } — canOpen: may they open
   the Applicants page; approver: do they approve offers */
function hiringItems(applicants, person, { approver, now = Date.now() }) {
  const out = [], email = lower(person.email);
  for (const a of applicants) {
    if (a.rejected || !ACTIVE.includes(a.stage)) continue;
    const at = atsAt(a), o = a.offer || {}, s = a.screening || {}, mine = lower(a.requestedByEmail) === email;
    const add = (key, title, body, since, line, made) => out.push({ id: `${key}:${a.id}:${since}`, kind: 'todo', category: 'action', toEmail: email, title: `${title} · ${a.name || 'Applicant'}`, body, since, ...(line && person.canOpen ? { line: `${line}: ${chatLine(a)}` } : {}),
      createdAt: new Date(made || since || now).toISOString(), read: false, deepLink: { view: 'applicants', applicantId: a.id } });
    const already = out.length;
    if (at === 'approve' && approver) add('offer', 'Job offer', aboutLine(a), o.submittedAt || a.atSince || now, 'Job offer to approve');
    if (approver && (exclOpen(a.exclusion, 'fed').length || exclOpen(a.exclusion, 'st').length)) add('excl', 'Exclusion List Match', aboutLine(a), a.exclusion.before.at, 'Exclusion list match to look at');
    if (at === 'sent' && o.status === 'declined' && approver) add('declined', 'Offer declined', [aboutLine(a), o.declineReason].filter(Boolean).join(' · '), o.declinedAt || a.atSince || now, 'Offer declined');
    if (at === 'call' && s.reply && mine) add('reply', 'Reply', aboutLine(a), s.reply.at, 'Reply to read');
    if (mine) interviews.ROUNDS.forEach(r => { const v = interviews.stands(a, r) && interviews.roundOf(a, r); if (v && v.reply && !v.reply.readAt) add('answer-' + r, 'Reply', aboutLine(a), v.reply.at, 'Reply to read'); });
    const m = /^(ip|vi)_f$/.exec(at), v = m && interviews.roundOf(a, m[1]), w = a.workingInterview;
    if (v && v.day && (v.interviewers || []).map(lower).includes(email) && !(a.feedback || []).some(f => (f.round || 'ip') === m[1] && f.byId === person.id))
      add('round', 'First Round · ' + ATS_KINDS[m[1]], [when(v.day, v.time), a.office].filter(Boolean).join(' · '), easternAt(v.day, v.time || '12:00'), 'Feedback to give', v.sentAt);
    if (at === 'wi_h' && w && w.date) {
      const on = easternAt(w.date, w.time || '12:00');
      if (mine || ((w.interviewers || []).map(lower).includes(email) && on > now)) add('second', 'Second Round', [when(w.date, w.time), a.office].filter(Boolean).join(' · '), on, mine ? 'Second round hours to enter' : '', w.sentAt || a.atSince);
    }
    /* moved back to this step: the work is in To Do without being announced, and its wait starts over */
    if (a.backAt) out.slice(already).forEach(n => { if (Date.parse(n.createdAt) < a.backAt) Object.assign(n, { read: true, quiet: true, since: Math.max(n.since, a.backAt) }); });
  }
  return out;
}

/* new hires. The hire's manager checks their ID once every form is signed; forms signed by hand are looked
   over and typed into Paychex by HR */
const ONBOARDING = 'onboarding-run';
function onboardingItems(runs, person, now = Date.now()) {
  const email = lower(person.email), out = [];
  for (const r of runs) {
    const f = r.forms || {}, at = f.signedAt, add = (key, title, line, since = at, step) => out.push({ id: `${key}:${r.id}:${since}`, kind: 'todo', category: 'action', toEmail: email, title: `${title} · ${r.name}`, body: aboutLine(r), since, line: `${line}: ${chatLine(r)}`,
      createdAt: new Date(since).toISOString(), read: false, deepLink: { view: 'onboarding', run: r.id, step: step || (key === 'checkid' ? 'checkid' : 'form-tax') } });
    /* the manager says what they need; then IT and HR have the list. Without a manager on file, HR does both */
    const asked = Date.parse(r.createdAt) || now, left = (r.accounts || []).filter(a => !a.auto && !a.doneAt);
    if (onHold(r) && (r.managerEmail ? lower(r.managerEmail) === email : person.hr)) add('setup', 'Manager Setup', 'New hire waiting for what they need', asked, 'setup');
    if (r.asksSetup && r.setup && left.length && (person.hr || person.it)) add('gear', 'New Hire Setup', `${left.length === 1 ? '1 item' : left.length + ' items'} to set up`, Date.parse(r.setup.at), 'accounts');
    if (person.hr) for (const k of ['fed', 'st']) if (exclOpen(r.excl, k).length) add('excl' + k, 'Exclusion List Match', 'Exclusion list match to look at', (r.excl.last || r.excl.during || r.excl.before).at, 'ex' + k);
    if (!at) continue;
    if (!r.check && lower(r.managerEmail) === email) add('checkid', 'Check ID', 'ID to check');
    const w = person.hr && paychexWaits(r), p = r.paychex || {};
    if (w) add('paychex', ...{ finish: ['Finish in Paychex', 'New hire to finish in Paychex'], problem: ['Not Accepted by Paychex', 'New hire Paychex didn’t accept'], changed: ['Answers Changed', 'Changed answers to enter in Paychex'] }[w], w === 'finish' ? Math.max(at, ...Object.values(p.sent || {})) : p.due || at, 'paychex');
    if (f.paper && person.hr && !((f.entered || {}).tax && (f.entered || {}).dd)) add('paper', 'Paper Forms', 'Paper forms to look over');
  }
  return out;
}

/* someone is leaving: HR and the office manager each have their own part of the list */
function leavingItems(notices, person, employees) {
  const email = lower(person.email), out = [];
  for (const r of notices.filter(offboarding.listed)) {
    const p = r.payload, mine = [...(person.hr ? ['hr'] : []), ...(offboarding.officeManagers(p, employees).includes(email) ? ['om'] : [])], n = mine.reduce((t, k) => t + offboarding.left(r, k).length, 0);
    if (!n) continue;
    const since = offboarding.openedAt(r), name = `${p.first || ''} ${p.last || ''}`.trim(), items = n === 1 ? '1 item' : n + ' items';
    out.push({ id: `leaving:${r.id}:${since}`, kind: 'todo', category: 'action', toEmail: email, title: `Offboarding · ${name}`, body: `${items} left · Last day ${when(p.effective)}`, since, line: `Offboarding, ${items} left: ${[name, p.jobTitle, p.location].filter(Boolean).join(', ')}`,
      createdAt: new Date(since).toISOString(), read: false, deepLink: { view: 'offboarding' } });
  }
  return out;
}
let going = { at: 0, docs: null };
async function leaving({ after = 0 } = {}) {
  if (Date.now() - going.at > 10000 || going.at < after) going = { at: Date.now(), docs: db.queryAll(db.collPath('approvals'), [['kind', '=', 'offboarding'], ['status', '=', 'approved']]).then(docs => docs.map(db.strip)) };
  try { return await going.docs; } catch (e) { going = { at: 0, docs: null }; throw e; }
}

/* ---- reading the records ----
   Every open portal asks for its bell every few seconds, so the applicants are read at most
   once every ten seconds here and shared; `after` (the time a record changed) reads them again
   when what is held is older than that. Answers to emails are looked for every two minutes. */
let held = { at: 0, docs: null }, looked = 0, hires = { at: 0, docs: null };
async function runs({ after = 0 } = {}) {
  if (Date.now() - hires.at > 10000 || hires.at < after) hires = { at: Date.now(), docs: db.listAll(db.collPath('appState'), { partitionKey: ONBOARDING }).then(docs => docs.map(db.strip).filter(d => d.type === ONBOARDING)) };
  try { return await hires.docs; } catch (e) { hires = { at: 0, docs: null }; throw e; }
}
const read = () => db.queryAll(db.collPath('applicants'), [['stage', 'in', ACTIVE]]).then(docs => docs.map(db.strip));
async function applicants({ after = 0, log = () => {} } = {}) {
  if (Date.now() - held.at > 10000 || held.at < after) held = { at: Date.now(), docs: read() };
  let docs;
  try { docs = await held.docs; } catch (e) { held = { at: 0, docs: null }; throw e; }
  if (Date.now() - looked > 120000) {
    looked = Date.now();
    docs = await withAnswers(docs, log);
    held = { ...held, docs: Promise.resolve(docs) };
  }
  return docs;
}
/* the same applicants, with any answer that has come in saved on them */
async function withAnswers(docs, log = () => {}) {
  try {
    for (const next of await interviews.answered(docs)) { await interviews.save(next); docs = docs.map(d => (d.id === next.id && d.office === next.office ? next : d)); }
  } catch (e) { log('applicant replies not read', e); }
  return docs;
}

/* one person's items; c: the resolved caller's { employees, support }; hired: the onboarding runs; gone: approved offboarding notices */
function forPerson(docs, employee, c, hired = [], gone = []) {
  const access = accessFor(employee, c), email = lower(employee.workEmail);
  return hiringItems(docs, { email, id: employee.id, canOpen: access.caps.recruiting }, { approver: offerApprovers(c.support).includes(email) })
    .concat(onboardingItems(hired, { email, hr: access.flags.isHR && !access.flags.isDeveloper, it: access.flags.isAdmin && !access.flags.isDeveloper }))
    .concat(leavingItems(gone, { email, hr: access.flags.isHR && !access.flags.isDeveloper }, c.employees));
}

/* ---- in the bell ----
   What was read or dismissed is kept beside the notices, one small record per item (FLAG). */
const FLAG = 'todo-flag';
const flagId = (id) => 'todo-' + String(id).replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 200);
const isItem = (id) => /^(offer|declined|reply|answer-(ip|vi|wi)|round|second|checkid|setup|gear|leaving|paper|paychex|excl(?:fed|st)?):/.test(String(id || ''));
/* offers and interviews used to be saved as notices of their own; the items stand in for them */
const replaced = (n) => n.category === 'action' && !n.since && !!(n.deepLink && n.deepLink.applicantId) && /^(Job offer|Offer ready for approval|First Round|Second Round)\b/.test(n.title || '') && !/hours/i.test(n.title);
function withItems(stored, items) {
  const flags = {};
  stored.filter(d => d.kind === FLAG).forEach(d => { flags[d.about] = d; });
  return [...stored.filter(d => d.kind !== FLAG && !replaced(d)), ...items.map(n => { const f = flags[n.id]; return f ? { ...n, read: !!f.read, ...(f.dismissed ? { dismissed: true, dismissedAt: f.dismissedAt } : {}), ...(f.removedAt ? { removedAt: f.removedAt } : {}) } : n; })];
}

/* Second Round Hours go to Accounting. The people building the portal hold every role, so they
   count only when Accounting is really theirs. */
const accounting = (c) => c.employees.filter(e => isActive(e) && e.workEmail && accessFor(e, c).flags.isAccounting && !accessFor(e, c).flags.isDeveloper);

/* ---- the noon message ---- */
const TZ = 'America/New_York';
const easternDay = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms));
const easternTime = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
const weekend = (day) => [0, 6].includes(new Date(day + 'T12:00:00Z').getUTCDay());
/* one business day on: the same clock time on the next weekday */
function plusDay(ms) {
  let day = easternDay(ms);
  do { day = new Date(Date.parse(day + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10); } while (weekend(day));
  return easternAt(day, easternTime(ms));
}
/* what someone's message says at `now`: only what has waited more than one business day.
   '' when nothing has. notices: their bell items; approvals: requests waiting on them */
function message(notices, approvals, now) {
  const lines = [
    ...approvals.map(r => ({ since: Date.parse((r.steps[currentStep(r) - 1] || {}).decidedAt || r.createdAt), line: `${KIND_LABEL[r.kind] || 'Request'} to approve: ${describeApproval(r).who}` })),
    ...notices.filter(n => n.category === 'action' && n.line && n.since && !n.dismissed),
  ].filter(x => x.since && plusDay(x.since) < now).sort((x, y) => x.since - y.since).map(x => x.line);
  return lines.length ? (lines.length === 1 ? '1 item is' : lines.length + ' items are') + ' waiting in To Do\n' + lines.join('\n') : '';
}
const waitingOn = (approvals, email) => approvals.filter(r => { const step = r.status === 'pending' && (r.steps || [])[currentStep(r)]; return !!step && (step.who || []).map(lower).includes(email); });

module.exports = { leavingItems, leaving, onboardingItems, runs, hiringItems, applicants, withAnswers, forPerson, accounting, offerApprovers, plusDay, message, waitingOn, easternDay, easternTime, weekend, chatLine, aboutLine, when, isItem, withItems, flagId, FLAG };
