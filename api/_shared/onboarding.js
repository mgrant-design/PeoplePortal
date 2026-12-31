/* api/_shared/onboarding.js — a hire's onboarding run. A signed offer starts one
   (api/_shared/hire.js); the Onboarding page reads and updates it (api/onboarding).

   Runs are saved in the appState container under their own partition (TYPE), one document
   per hire, id 'onb-<employee id>', written create-only so a hire never gets two.
   What each step shows is worked out by onboarding-rules.js, shared with the page.

   Every step does something real or waits on a person:
     welcome email and text  through outbound (Test mode sends them to the test inbox and phones)
     welcome call            Riley, through outbound: calling hours when live, the test phones
                             right away in Test mode; how the call went comes back from
                             api/retellwebhook (callResult)
     NPI check               the public NPI registry (providers only)
     accounts                a checklist IT/HR checks off; each check saves who and when
     Chat card               posted through the Chat app; each change replaces the last card */

const db = require('./cosmos');
const outbound = require('./outbound');
const npi = require('./npi');
const exclusions = require('./exclusions');
const welcome = require('./welcome');
const card = require('./onboardingcard');
const { setupEmail } = require('./hiring-mail');
const workspace = require('./workspace');
const rules = require('./onboarding-rules');
const { normLoc } = require('./access-rules');
const retell = require('./retell');
const startdata = require('./startdata');

const APP = db.collPath('appState');
const TYPE = 'onboarding-run';
const BASE = process.env.PORTAL_URL || 'https://peopleportal.puredental.com';
const HR_MAILBOX = process.env.GMAIL_SEND_AS || 'hr@puredental.com';
const lower = (v) => String(v || '').trim().toLowerCase();
const nameOf = (e) => (e ? e.name || `${e.first || ''} ${e.last || ''}`.trim() : '');

const runId = (empId) => 'onb-' + String(empId).replace(/[\/\\?#]/g, '_');

async function getRun(id) {
  const r = await db.cosmos({ verb: 'GET', resId: `${APP}/docs/${id}`, path: `/${APP}/docs/${id}`, partitionKey: TYPE });
  if (r && r.status === 200 && r.body && r.body.type === TYPE) return { run: db.strip(r.body), etag: r.body._etag };
  if (r && r.status === 404) return null;
  if (!r || r.status !== 200) throw new Error('onboarding run read failed: ' + (r && r.status));
  return null;
}
async function listRuns() {
  return (await db.listAll(APP, { partitionKey: TYPE })).map(db.strip).filter(d => d.type === TYPE);
}

/* Change a run: fn(run) → the next run. Saved with the run's etag; on a clash it reads
   again and tries again, so two changes at once both land. → the saved run */
async function update(id, fn) {
  for (let i = 0; i < 4; i++) {
    const got = await getRun(id);
    if (!got) return null;
    const next = { ...fn(got.run), id: got.run.id, type: TYPE, updatedAt: new Date().toISOString() };
    const r = await db.cosmos({ verb: 'POST', resId: APP, path: `/${APP}/docs`, body: next, partitionKey: TYPE, upsert: true, ifMatch: got.etag });
    if (r.status === 200 || r.status === 201) return db.strip(r.body);
    if (r.status !== 412) throw new Error('onboarding run save failed: ' + r.status);
  }
  throw new Error('onboarding run save failed: too many changes at once');
}

/* ---- the steps that do something ---- */

async function sendWelcomeEmail(run, office) {
  const at = new Date().toISOString();
  if (!run.personalEmail) return { outcome: 'failed', reason: 'no personal email', at };
  const msg = welcome.build({ first: run.first, role: run.role, office, officeName: run.office, start: run.start, arrival: run.arrival || '', manager: run.manager, managerTitle: run.managerTitle, formsLink: startdata.linkOf(run, BASE), meetLink: run.meetLink ? `${BASE}/meet?t=${run.meetLink.token}` : '' }, { base: BASE });
  const r = await outbound.sendEmail({
    to: run.personalEmail, toName: run.name, subject: msg.subject, html: msg.html, fromName: run.manager || 'Pure Dental',
    replyTo: [run.managerEmail, HR_MAILBOX].filter(Boolean), why: 'Welcome email for ' + run.name,
  });
  // the email as sent, so the Onboarding page can show it (View)
  const view = { subject: msg.subject, html: outbound.withoutPassword(msg.html) };
  if (r.sent && r.redirected) return { outcome: 'test', to: run.personalEmail, at, view };
  if (r.sent) return { outcome: 'sent', to: run.personalEmail, at, view };
  return { outcome: 'failed', reason: r.reason || 'not sent', at };
}

/* the hire's manager is asked what they need; it is also in their To Do. Never throws */
async function askManager(run) {
  if (!run.managerEmail) return null;
  try { return await outbound.sendEmail({ to: run.managerEmail, toName: run.manager, ...setupEmail(run, `${BASE}/onboarding/${encodeURIComponent(run.id)}/setup`), fromName: 'Pure Dental', replyTo: HR_MAILBOX, why: 'What ' + run.name + ' needs' }); }
  catch (e) { return null; }
}

async function sendWelcomeText(run) {
  const at = new Date().toISOString();
  const { text } = welcome.build({ first: run.first, officeName: run.office, office: { name: run.office }, start: run.start, formsLink: startdata.linkOf(run, BASE) });
  const kept = outbound.withoutPassword(text);   // the link is only for them
  const r = await outbound.sendText({ to: run.mobile, name: run.name, body: text, why: 'Welcome text for ' + run.name });
  if (r.sent && r.redirected) return { outcome: 'test', to: run.mobile, phones: (r.sentTo || []).length, at, body: kept };
  if (r.sent) return { outcome: 'sent', to: run.mobile, at, body: kept };
  if (/not signed up/.test(r.reason || '')) return { outcome: 'skipped', at };
  return { outcome: 'failed', reason: r.reason || 'not sent', at };
}

/* What Riley says on the welcome call: the same details as the welcome email. */
function callDetails(run, office) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(run.start || '');
  const day = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)) : null;
  const fmt = (o) => (day ? day.toLocaleDateString('en-US', { timeZone: 'UTC', ...o }) : '');
  const phone = String(run.mobile || '').replace(/\D/g, '').slice(-10);
  return {
    first_name: run.first || '', last_name: run.last || '',
    start_weekday: fmt({ weekday: 'long' }), start_date: fmt({ month: 'long', day: 'numeric' }),
    arrival_time: run.arrival || '', office: run.office || '',
    office_address: [office.address, office.city, office.state].filter(Boolean).join(', '),
    parking_note: office.parking || '', manager: run.manager || '',
    phone_number: phone.length === 10 ? `(${phone.slice(0, 3)}) ${phone.slice(3, 6)}-${phone.slice(6)}` : '',
    email: run.personalEmail || '',
    next_business_day: retell.nextBusinessDay(Date.now()),
    start_iso: m ? m[0] : '',
  };
}

async function placeWelcomeCall(run, office, { forRun = true } = {}) {
  const at = new Date().toISOString();
  // Riley's welcome call is about arriving at an office
  if (/remote/i.test(run.office || '')) return { outcome: 'skipped', reason: 'remote hire', at };
  const r = await outbound.placeCall({ to: run.mobile, name: run.name, email: run.personalEmail, vars: callDetails(run, office || { name: run.office }),
    why: 'Welcome call for ' + run.name, metadata: forRun ? { runId: run.id } : {}, firstDay: retell.firstDayAt(run.start, run.arrival) });
  if (r.placed && r.redirected) return { outcome: 'test', to: run.mobile, phones: (r.sentTo || []).length, callIds: r.callIds, at };
  if (r.placed) return { outcome: 'called', to: run.mobile, callIds: r.callIds, at };
  if (r.scheduled) return { outcome: 'scheduled', to: run.mobile, for: r.scheduled, at };
  if (r.skipped) return { outcome: 'skipped', reason: r.reason, at };
  return { outcome: 'failed', reason: r.reason || 'not placed', at };
}

/* How a welcome call went, from api/retellwebhook. Keeps the latest call's result. */
async function callResult(id, result) {
  return update(id, (r) => ({ ...r, call: { ...(r.call || {}), result } }));
}

/* The hire's Google Workspace account. On the live site the portal makes it and emails the
   hire their sign-in; while Email is on Test it only saves what it would make.
   → the account item, updated */
async function setupGoogle(run, item) {
  const at = new Date().toISOString();
  const domain = String(run.workEmail || '').split('@')[1] || 'puredental.com';
  const plan = { email: run.workEmail, first: run.first, last: run.last, ou: item.ou, groups: (item.groups || []).map(g => g + '@' + domain), sku: item.sku };
  const { test, error, doneAt, doneBy, doneByName, ...base } = item;
  if (!plan.email) return { ...base, error: 'google · no work email', triedAt: at };
  let way;
  try { way = run.test ? 'test' : await outbound.currentMode('email'); } catch (e) { return { ...base, error: 'google · ' + e.message, triedAt: at }; }
  if (way !== 'live') {
    await outbound.recordAction({ why: 'Google account for ' + run.name, intended: [plan.email],
      subject: 'Would make a Google Workspace account',
      body: [plan.email, 'OU ' + plan.ou, 'Groups ' + plan.groups.join(', '), plan.sku].join('\n') });
    return { ...base, test: true, testAt: at };
  }
  const r = await workspace.createAccount(plan);
  if (r.outcome === 'exists') return { ...base, doneAt: at, doneByName: 'Already existed' };
  if (r.outcome === 'failed') return { ...base, error: r.reason, triedAt: at };
  const mail = welcome.signin({ first: run.first, email: plan.email, password: r.password }, { base: BASE });
  const sent = await outbound.sendEmail({ to: run.personalEmail, subject: mail.subject, html: mail.html, fromName: 'Pure Dental', replyTo: [run.managerEmail, HR_MAILBOX].filter(Boolean), why: 'Google sign-in for ' + run.name });
  const problems = (r.problems || []).concat(sent.sent ? [] : ['sign-in email not sent: ' + (sent.reason || 'not sent')]);
  return { ...base, doneAt: at, doneByName: 'People Portal', ...(problems.length ? { error: 'google · ' + problems.join(' · ').replace(/google · /g, '') } : {}) };
}
async function setupAuto(run) {
  const out = [];
  for (const item of run.accounts || []) out.push(item.key === 'google' && item.auto && !item.doneAt ? await setupGoogle(run, item) : item);
  return out;
}

/* A signed tax form ('tax') or direct deposit ('dd') is in Paychex. The account number is then erased here, except for
   its last digits. signed: the signature it was read from; a newer one answers false and nothing is marked */
async function inPaychex(run, form, signed, { by, byName }) {
  let same = true;
  if (form === 'dd') await startdata.changeAnswers(run, {}, (v) => {
    same = (v.signed || {}).dd === signed;
    if (!same) return v;
    const { acct, ...rest } = v; return rest;
  });
  if (same) await update(run.id, (r) => ({ ...r, forms: { ...r.forms, entered: { ...(r.forms || {}).entered, [form]: { at: new Date().toISOString(), by, byName, signed } } } }));
  return same;
}

/* number: the NPI on file. officeState: 'NY'. → run.npi */
async function checkNpi(run, number, officeState) {
  const at = new Date().toISOString();
  const n = String(number || '').trim();
  if (!n) return { status: 'none', at };
  const found = await npi.lookup(n);
  if (found.error) return { status: 'unreachable', number: n, at };
  if (!found.found) return { status: 'mismatch', number: n, at, diffs: [{ field: 'NPI', ours: n, registry: 'Not found' }], registry: null };
  const ours = { first: run.first, last: run.last, type: run.kind === 'dentist' ? 'Dentist' : 'Hygienist', state: officeState || '' };
  const diffs = rules.npiDiffs(ours, found);
  return { status: diffs.length ? 'mismatch' : 'match', number: n, at, diffs, ours, registry: found };
}

/* the exclusion lists, looked at with what is known about them by now. office: { state } */
const checkExclusions = (run, office, known = {}, now) => exclusions.check({ first: known.first || run.first, last: known.last || run.last, others: [known.other || '', known.first ? run.last : ''].filter(Boolean), dob: known.dob || '', npi: (run.npi || {}).number || known.npi || '' }, (office || {}).state, { now });
/* Each morning: the check during onboarding, made again once the forms have their birthday, and
   everyone still working here again a month after the last one. → how many were looked at */
async function dailyExclusions(context, { employees, support, now = Date.now() }) {
  const offices = (support && support.offices) || []; let looked = 0;
  for (const run of await listRuns()) {
    const emp = employees.find(e => e.id === run.empId), x = run.excl || {};
    if (!emp || emp.status === 'Terminated') continue;
    const bad = (c) => !c || [c.fed, c.st].some(l => l.status === 'unreachable');
    const unborn = !!x.during && !x.during.dob && !x.last && !!(run.forms || {}).agreedAt, first = !x.during || (!x.last && bad(x.during));
    const monthly = !first && (rules.exclNext(x) <= now || (x.last && bad(x.last)));
    if (!first && !unborn && !monthly) continue;
    const { v } = (run.forms || {}).agreedAt ? await startdata.readAnswers(run) : {};
    if (!first && !monthly && !(v && v.dob)) continue;
    const got = await checkExclusions(run, offices.find(o => normLoc(o.name) === normLoc(run.office)), { ...(v || {}), npi: emp.npi || '' }, now);
    await update(run.id, (r) => ({ ...r, excl: { ...(r.excl || {}), [monthly ? 'last' : 'during']: got } }));
    looked++;
  }
  return looked;
}

/* the card's steps: the run's steps, less the card itself */
function cardFor(run) {
  const steps = rules.stepsFor(run).filter(s => s.key !== 'chat' && !s.hush)
    .map(s => ({ key: s.key, label: s.label, state: s.state === 'flag' ? 'waiting' : s.state, text: s.card }));
  return card.build({ id: run.id, name: run.name, role: run.role, office: run.office, manager: run.manager, start: run.start, steps }, { base: BASE });
}

/* post the run's card, replacing the last one → run.chat */
async function postCard(run, { replace = true } = {}) {
  const { message, summary } = cardFor(run);
  const r = await outbound.postCard('onboarding', message, { why: 'Onboarding card for ' + run.name, summary, about: run.name, replaces: replace ? run.chat && run.chat.message : undefined });
  const at = new Date().toISOString();
  if (r.posted) return { outcome: r.redirected ? 'test' : 'posted', message: r.message, at };
  // a card that could not be posted leaves the last one in place, so its name is kept
  return { outcome: 'failed', reason: r.error || (r.recorded ? 'recorded only' : 'not posted'), message: run.chat && run.chat.message, at };
}

/* After any change: post the card again and save where it is. Never throws. */
async function refreshCard(context, id) {
  try {
    const got = await getRun(id);
    if (!got) return null;
    const chat = await postCard(got.run);
    return await update(id, (r) => ({ ...r, chat }));
  } catch (e) {
    if (context && context.log && context.log.error) context.log.error('onboarding card update failed', e);
    return null;
  }
}

/* ---- starting a run ---- */

/* applicant: the signed applicant. employee: the record hireSigned made or found.
   how: 'created' | 'linked' | 'rehired'. → the run (an existing one if this hire already has one).
   Throws only when the run can't be saved. */
async function startRun(context, { applicant, employee, how, employees, support }) {
  const id = runId(employee.id);
  const existing = await getRun(id);
  if (existing) return existing.run;
  const people = employees || [];
  const offices = (support && support.offices) || [];
  const officeName = applicant.office || employee.location || '';
  const office = offices.find(o => normLoc(o.name) === normLoc(officeName)) || { name: officeName };
  const mgr = people.find(e => lower(e.workEmail) && lower(e.workEmail) === lower(employee.managerEmail));
  const offer = applicant.offer || {};
  const role = offer.role || applicant.role || employee.jobTitle || '';
  const provider = !!(employee.provider || applicant.provider);
  const kind = rules.roleKind({ provider, providerType: employee.providerType, role, department: employee.department || applicant.dept });
  const run = {
    id, type: TYPE, empId: employee.id, applicantId: applicant.id,
    name: nameOf(employee) || applicant.name || '', first: employee.first || applicant.first || '', last: employee.last || applicant.last || '',
    role, office: office.name || officeName, start: offer.startDate || employee.startDate || '', arrival: offer.arrival || '8:00 AM',
    manager: nameOf(mgr) || employee.manager || '', managerEmail: lower(employee.managerEmail), managerTitle: (mgr && mgr.jobTitle) || '',
    provider, kind, workEmail: employee.workEmail || '', personalEmail: applicant.email || employee.personalEmail || '', mobile: applicant.phone || employee.mobile || '',
    test: !!employee.test,
    signedAt: offer.signedAt ? new Date(offer.signedAt).toISOString() : new Date().toISOString(),
    record: { how: how || 'created', at: employee.createdAt || employee.rehiredAt || new Date().toISOString() },
    accounts: rules.accountsFor(kind), createdAt: new Date().toISOString(),
  };
  /* someone who already works here (quiet) gets no welcome messages, forms or Google account, only the setup */
  if (applicant.direct) run.addedBy = applicant.addedBy || 'HR';
  if (applicant.quiet) { run.quiet = true; run.accounts = run.accounts.filter(a => !a.auto); }
  run.asksSetup = true;
  if (!run.quiet) run.asksMeet = true;
  /* the link to their new hire forms. The forms are for people working at an office in the
     United States, so someone hired as Remote gets none */
  if (!startdata.remote(run) && !run.quiet) run.formsLink = { token: startdata.newToken() };
  else if (!run.quiet) run.meetLink = { token: startdata.newToken() };   // the photo and bio, which everyone else reaches from their forms
  const c = await db.cosmos({ verb: 'POST', resId: APP, path: `/${APP}/docs`, body: run, partitionKey: TYPE, upsert: false });
  if (c.status === 409) { const won = await getRun(id); if (won) return won.run; }
  if (c.status !== 200 && c.status !== 201) throw new Error('onboarding run create failed: ' + c.status);

  const email = run.quiet ? undefined : await sendWelcomeEmail(run, office);
  const text = run.quiet ? undefined : await sendWelcomeText(run);
  await askManager(run);
  const during = await checkExclusions({ ...run, npi: { number: employee.npi || applicant.npi || offer.npi } }, office);
  const npiResult = provider ? await checkNpi(run, employee.npi || applicant.npi || offer.npi, office.state || 'NY') : undefined;
  const accounts = await setupAuto(run);
  const call = run.quiet ? undefined : await placeWelcomeCall(run, office);
  await update(id, (r) => ({ ...r, ...(run.quiet ? {} : { email, text, call }), accounts: r.setup ? r.accounts : accounts, excl: { ...(applicant.exclusion || {}), during }, ...(npiResult ? { npi: npiResult } : {}) }));
  return (await refreshCard(context, id)) || (await getRun(id) || {}).run;
}

/* ---- Send test (the Messages page) ---- */

/* One of Riley's four messages for one person, sent the way that channel's switch points:
   the welcome email, the welcome text, the welcome call or the onboarding card. A person
   with an onboarding run gets that run's details; anyone else gets the same details taken
   from their staff record. The run itself is not changed.
   → what the send answered ({ outcome, reason?, … }) */
async function sendTest(channel, employee, { employees, support }) {
  const offices = (support && support.offices) || [];
  const got = await getRun(runId(employee.id));
  let run = got && got.run;
  if (!run) {
    const mgr = (employees || []).find(e => lower(e.workEmail) && lower(e.workEmail) === lower(employee.managerEmail));
    const role = employee.jobTitle || '';
    const provider = !!employee.provider;
    const kind = rules.roleKind({ provider, providerType: employee.providerType, role, department: employee.department });
    run = {
      id: runId(employee.id), empId: employee.id, name: nameOf(employee), first: employee.first || '', last: employee.last || '',
      role, office: employee.location || employee.loc || '', start: employee.startDate || '', arrival: '8:00 AM',
      manager: nameOf(mgr) || employee.manager || '', managerEmail: lower(employee.managerEmail), managerTitle: (mgr && mgr.jobTitle) || '',
      provider, kind, workEmail: employee.workEmail || '', personalEmail: employee.personalEmail || employee.workEmail || '',
      mobile: employee.mobile || employee.personalPhone || employee.phone || employee.cell || '',
      accounts: rules.accountsFor(kind),
    };
  }
  const office = offices.find(o => normLoc(o.name) === normLoc(run.office)) || { name: run.office };
  if (channel === 'email') { const { view, ...r } = await sendWelcomeEmail(run, office); return r; }
  if (channel === 'text') { const r = await sendWelcomeText(run); return r.outcome === 'skipped' ? { ...r, reason: 'not signed up for texts' } : r; }
  if (channel === 'call') return placeWelcomeCall(run, office, { forRun: false });
  if (channel === 'chat') return postCard(run, { replace: false });
  throw new Error('unknown channel ' + channel);
}

/* a run as the portal's pages get it: the link opens the hire's own forms, so it stays here. What Paychex said about
   their taxes and bank account is only for administrators and HR (hr) */
const forPage = (run, hr) => {
  if (!run) return run;
  const { formsLink, meetLink, paychex, ...rest } = run;
  return { ...rest, ...(formsLink ? { hasForms: true } : {}), ...(paychex ? { paychex: hr ? paychex : rules.paychexShown(paychex) } : {}) };
};

module.exports = { inPaychex, forPage, HR_MAILBOX, TYPE, runId, getRun, listRuns, update, startRun, refreshCard, checkNpi, dailyExclusions, cardFor, setupAuto, callDetails, callResult, sendTest };
