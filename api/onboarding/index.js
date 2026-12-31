/* api/onboarding/index.js — the Onboarding page's runs.

   GET  → { runs, canCheck, notStarted: [{ empId, name }] }
          runs the caller may see: everyone's for company-wide view or See Everyone on the
          Onboarding page, otherwise the hires in the caller's reporting tree.
   GET  ?id=<run>&file=forms | cpr  → { type, data }: the hire's signed forms, or the photo of their CPR
          card. Administrators and HR only; each opening is written to the audit log.
          Each run carries `trainings`: what is assigned to the hire in Learning and where they
          stand today, for a caller who may see that hire's trainings.
   GET  ?id=<run>&file=check → { hire, hireAt, paper, check }: the ID check, and the hire's signature once every
          form is signed. For the hire's manager, administrators and HR.
   GET  ?id=<run>&file=bank  → { bank: { name, type, routing, account } }: where the hire's pay goes, for
          Paychex. Administrators and HR only, written to the audit log.
   POST { action: 'checkId', id, values, sign }   the ID the hire showed on the first day: the office's half of the
                                                I-9. sign: null takes it off again. The hire's manager,
                                                administrators and HR
   POST (IT/HR: administrators and HR)
     { action: 'check', id, item, username? }  marks one account made; saves who and when
     { action: 'npiCheck', id }                 looks the NPI up again (the one on the staff record now)
     { action: 'npiReviewed', id, note? }       a person looked at a mismatch; saves who, when and the note
     { action: 'exclReviewed', id, list, note? } a person looked at the names found on an exclusion list ('fed' or 'st')
     { action: 'entered', id, form }            a tax form ('tax') or direct deposit ('dd') is in Paychex; the
                                                account number is then erased except for its last digits
     { action: 'paychex', id }                  sends what Paychex doesn't have yet, and looks up where the new hire stands there
     { action: 'retryAccounts', id }            tries again to make the accounts the portal makes itself (Google)
     { action: 'start', empId }                 starts a run for a hire signed before runs existed
     { action: 'add', hire }                    adds someone straight to onboarding, with no screening and no offer:
                                                makes their staff record and starts their run. hire.quiet: they already
                                                work here, so no welcome messages, forms or Google account
     { action: 'meetHide', id, hidden }         takes a hire's photo and bio off Home, or puts them back
   POST { action: 'setup', id, picks, other, note }   the apps, keys and equipment a hire needs, which starts IT and HR's
                                                list. The hire's manager, administrators and HR
   Every change posts the hire's Chat card again and broadcasts onboarding-changed. */

const { handler, resolveCaller, accessFor, HttpError } = require('../_shared/caller');
const db = require('../_shared/cosmos');
const { reportingTree, seesAllOn, appAllowed, normLoc, isActive } = require('../_shared/access-rules');
const ob = require('../_shared/onboarding');
const learning = require('../_shared/learning');
const startdata = require('../_shared/startdata');
const paychexsend = require('../_shared/paychexsend');
const rules = require('../_shared/start-rules');
const { logAudit } = require('../_shared/audit');
const { broadcast } = require('../_shared/push');
const crypto = require('crypto');
const { writeNotice } = require('../_shared/notices');
const { hireSigned } = require('../_shared/hire');
const { rejectedBefore, phoneKey, nameKey } = require('../_shared/same-person');

const nameOf = (e) => e.name || `${e.first || ''} ${e.last || ''}`.trim();
const canCheck = (c) => !!(c.access.flags.isAdmin || c.access.flags.isHR);
const canId = (c, run) => canCheck(c) || (!!run.managerEmail && run.managerEmail === String(c.identity.email || '').toLowerCase());
const stepRules = require('../_shared/onboarding-rules');
const { easternDay } = require('../_shared/todo');
const { cleanSign } = require('../_shared/signature');

const forPage = (c, run) => ({ ...ob.forPage(run, canCheck(c)), ...(canId(c, run) ? { canId: true } : {}) });

function visible(c, runs) {
  if (seesAllOn(c.access, 'onboardingstatus')) return runs;
  const ids = new Set(reportingTree(c.me, c.employees).map(e => e.id));
  return runs.filter(r => ids.has(r.empId));
}

/* runs, each with the hire's assigned trainings. The same people see them here as in Learning:
   everyone's with company-wide view, otherwise the caller's own reporting tree. Onboarding
   still opens when the trainings can't be read. */
async function withTrainings(context, c, runs) {
  if (!runs.length || appAllowed('library', c.access, c.identity.email, c.support && c.support.appAccess) === false) return runs;
  try {
    const [all, people] = await Promise.all([learning.trainings(), learning.people()]);
    const everyone = seesAllOn(c.access, 'library'), tree = new Set(reportingTree(c.me, c.employees).map(e => e.id));
    const isManager = (e) => { const { caps } = accessFor(e, c); return !!(caps.viewAll || caps.viewTeam); };
    const today = learning.dayOf(Date.now());
    return runs.map(run => {
      const emp = c.employees.find(e => e.id === run.empId);
      if (!emp || !(everyone || tree.has(emp.id))) return run;
      const trainings = all.map(t => { const s = learning.stand(t, emp, learning.doneTimes(people[emp.id], t.id), today, isManager); return s && { id: t.id, title: t.title, state: s.state, due: s.due || '', completedAt: s.completedAt || '' }; })
        .filter(Boolean).sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || a.title.localeCompare(b.title));
      return { ...run, trainings };
    });
  } catch (e) { context.log.warn('trainings not read for onboarding', e); return runs; }
}

module.exports = handler(['GET', 'POST'], async ({ context, req, body }) => {
  const c = await resolveCaller(req);
  if (!c.access.caps.onboardStatus) throw new HttpError(403, 'No access to onboarding');

  if (String(req.method).toUpperCase() === 'GET') {
    const { id, file } = req.query || {};
    if (file === 'check') {
      const got = await ob.getRun(String(id || ''));
      if (!got || !canId(c, got.run)) throw new HttpError(403, 'Only the hire’s manager, administrators and HR can check the ID');
      const { v } = await startdata.readAnswers(got.run), all = !!((got.run.forms || {}).signedAt && v && v.sign), k = v && v.check;
      if (k) await logAudit({ subjectType: 'employee', subjectId: got.run.empId, action: 'idCheckOpened', actorEmail: c.identity.email });
      return { body: { hire: all && !v.paper ? (v.i9 ? v.i9.sign : v.sign) : null, hireAt: all ? (v.i9 ? v.i9.at : v.signed.i9) : 0, paper: all && !!v.paper,
        check: k ? { values: { ...k.values, ...(k.values.js ? { js: '•••-••-' + k.values.js.slice(-4) } : {}) }, sign: k.sign, at: k.at, byName: [k.first, k.last].filter(Boolean).join(' ') } : null } };
    }
    if (file) {
      if (!canCheck(c)) throw new HttpError(403, 'Only administrators and HR can open new hire forms');
      const got = await ob.getRun(String(id || '')), { v } = got ? await startdata.readAnswers(got.run) : {};
      if (file === 'bank') {
        if (!v || !v.acct || !(v.signed || {}).dd) throw new HttpError(404, 'There is no account number to show');
        await logAudit({ subjectType: 'employee', subjectId: got.run.empId, action: 'bankAccountOpened', actorEmail: c.identity.email });
        return { body: { bank: { name: rules.fullName(v), type: v.btype, routing: v.rout, account: v.acct } } };
      }
      const at = v && (file === 'cpr' ? v.cpr : file === 'forms' ? (v.files || []).slice(-1)[0] : '');
      const f = at && await startdata.readFile(at);
      if (!f) throw new HttpError(404, 'That file isn’t available');
      await logAudit({ subjectType: 'employee', subjectId: got.run.empId, action: file === 'cpr' ? 'cprCardOpened' : 'newHireFormsOpened', actorEmail: c.identity.email });
      return { body: { type: f.type, data: f.data.toString('base64') } };
    }
    const runs = visible(c, await ob.listRuns()).map(r => forPage(c, r));
    const have = new Set(runs.map(r => r.empId));
    const notStarted = canCheck(c)
      ? c.employees.filter(e => e.hiredFromApplicantId && e.status !== 'Terminated' && !have.has(e.id)).map(e => ({ empId: e.id, name: nameOf(e) }))
      : [];
    return { body: { runs: await withTrainings(context, c, runs), canCheck: canCheck(c), notStarted } };
  }

  const input = body || {};
  if (!canCheck(c) && input.action !== 'checkId' && input.action !== 'setup') throw new HttpError(403, 'Only IT/HR can change onboarding steps');
  const by = c.identity.email;
  const byName = nameOf(c.me);
  const done = async (id) => {
    const run = await ob.refreshCard(context, id);
    broadcast(context, 'onboarding-changed', { id });
    const [next] = await withTrainings(context, c, [run || (await ob.getRun(id) || {}).run].filter(Boolean).map(r => forPage(c, r)));
    return { body: { run: next } };
  };
  const mustExist = async (id) => {
    const got = await ob.getRun(String(id || ''));
    if (!got) throw new HttpError(404, 'Onboarding run not found');
    return got.run;
  };

  if (input.action === 'check') {
    const run = await mustExist(input.id);
    const item = (run.accounts || []).find(a => a.key === input.item);
    if (!item) throw new HttpError(400, 'No such account on this run');
    if (item.auto) throw new HttpError(400, 'The portal makes this account itself');
    if (item.doneAt) throw new HttpError(409, 'Already marked done');
    if (stepRules.onHold(run)) throw new HttpError(409, 'This waits until the manager says what they need');
    const username = String(input.username || '').trim().slice(0, 120);
    const at = new Date().toISOString();
    await ob.update(run.id, (r) => ({ ...r, accounts: (r.accounts || []).map(a => (a.key === item.key && !a.doneAt ? { ...a, doneAt: at, doneBy: by, doneByName: byName, ...(username ? { username } : {}) } : a)) }));
    return done(run.id);
  }

  if (input.action === 'checkId') {
    const run = await mustExist(input.id);
    if (!canId(c, run)) throw new HttpError(403, 'Only the hire’s manager, administrators and HR can check the ID');
    const now = Date.now(), given = input.values || {}, t = (x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, 60);
    let check = null;
    if (input.sign) {
      const values = Object.fromEntries(['idd', ...stepRules.idBoxes(given.idd).map(b => b[0])].map(k => [k, t(given[k])]));
      if (values.js) values.js = values.js.replace(/\D/g, '').replace(/^(\d{3})(\d{2})(\d{4})$/, '$1-$2-$3');
      if (stepRules.idLacks(values, easternDay(now)).length) throw new HttpError(400, 'An answer about the ID is missing');
      const sign = cleanSign(input.sign);
      if (!sign) throw new HttpError(400, 'The signature couldn’t be read. Please sign again.');
      check = { values, docs: stepRules.idDocs(values), firstDay: values.fd, first: c.me.first || '', last: c.me.last || '', title: c.me.jobTitle || '', sign, at: now, by };
    }
    const all = await startdata.load(run);
    try { await startdata.idCheck(run, all.c, startdata.startingAnswers(run, all.applicant, all.employee), check); }
    catch (e) { if (e && e.code === 'unsigned') throw new HttpError(409, 'The new hire hasn’t signed everything yet'); throw e; }
    await ob.update(run.id, ({ check: was, ...r }) => ({ ...r, ...(check ? { check: { at: new Date(now).toISOString(), by, byName } } : {}) }));
    await logAudit({ subjectType: 'employee', subjectId: run.empId, action: check ? 'idChecked' : 'idCheckRemoved', actorEmail: by });
    return done(run.id);
  }

  if (input.action === 'setup') {
    const run = await mustExist(input.id);
    if (!canId(c, run)) throw new HttpError(403, 'Only the hire’s manager, administrators and HR can choose what they need');
    if (!run.asksSetup) throw new HttpError(409, 'This new hire started before Manager Setup');
    const offered = stepRules.setupChoices(run).flatMap(g => g[1].map(x => x[0])), t = (x, n) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n);
    const picks = [...new Set(Array.isArray(input.picks) ? input.picks.map(String) : [])].filter(k => offered.includes(k)), other = t(input.other, 120), note = String(input.note || '').trim().slice(0, 600);
    const setup = { at: new Date().toISOString(), by, byName, picks, other, note };
    const saved = await ob.update(run.id, (r) => ({ ...r, setup, accounts: stepRules.setupItems(r, setup) }));
    await logAudit({ subjectType: 'employee', subjectId: run.empId, action: 'managerSetup', actorEmail: by });
    /* the first time, the people who make or hand these over are told */
    if (!run.setup && saved && (saved.accounts || []).some(a => !a.auto && !a.doneAt)) {
      const team = c.employees.filter(e => isActive(e) && e.workEmail && e.workEmail.toLowerCase() !== by).filter(e => { const { flags } = accessFor(e, c); return (flags.isHR || flags.isAdmin) && !flags.isDeveloper; });
      for (const e of team) {
        try { await writeNotice(context, { to: e.workEmail, from: { email: by, name: byName }, recipient: e, category: 'message', title: 'New Hire Setup · ' + run.name, body: saved.accounts.filter(a => !a.auto).map(a => a.label).join(', '), deepLink: { view: 'onboarding' }, why: 'New hire setup' }); }
        catch (err) { context.log.warn('setup notice failed', err); }
      }
    }
    return done(run.id);
  }

  if (input.action === 'meetHide') {
    const run = await mustExist(input.id);
    if (!run.meet) throw new HttpError(409, 'They haven’t sent a photo and bio yet');
    await ob.update(run.id, (r) => ({ ...r, meet: { ...r.meet, hidden: input.hidden !== false } }));
    return done(run.id);
  }

  if (input.action === 'add') {
    const h = input.hire || {}, t = (x, n = 120) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n), email = t(h.email, 160).toLowerCase();
    const first = t(h.first), last = t(h.last), role = t(h.jobTitle), phone = t(h.phone, 40), office = t(h.office), managerEmail = t(h.managerEmail, 160).toLowerCase();
    if (!first || !last || !role || !office || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !phoneKey(phone) || !/^20\d{2}-\d{2}-\d{2}$/.test(h.startDate || '')) throw new HttpError(400, 'A first and last name, position, office, start date, phone number and personal email are needed');
    const boss = c.employees.find(e => (e.workEmail || '').toLowerCase() === managerEmail && managerEmail);
    if (!boss || !isActive(boss)) throw new HttpError(400, 'Choose their manager');
    const coll = db.collPath('applicants'), who = { first, last, email, phone };
    const before = rejectedBefore(who, await db.listAll(coll), c.employees);
    if (before && before.match === 'rejected') throw new HttpError(409, before.never ? `${first} ${last} is on the Do Not Hire list` : `${first} ${last} was rejected before and can’t be added again`);
    const here = c.employees.find(e => isActive(e) && ((e.personalEmail || '').toLowerCase() === email || (phoneKey(e.mobile) === phoneKey(phone) && nameKey(e) === nameKey(who))));
    if (here) throw new HttpError(409, `${nameOf(here)} is already in the Directory`);
    const now = Date.now();
    const rec = { id: 'ap' + now.toString(36) + crypto.randomBytes(4).toString('hex'), direct: true, addedBy: byName, ...(h.quiet === true ? { quiet: true } : {}), first, last, name: `${first} ${last}`, email, phone, role, dept: t(h.dept), office, provider: h.provider === true,
      stage: 'hired', at: 'signed', atSince: now, hiredAt: now, hirePending: true, applied: easternDay(now), source: 'Added to Onboarding', requestedByEmail: by, requestedByName: byName, feedback: [], notes: [],
      offer: { status: 'signed', signedAt: now, signedVia: 'added to onboarding', role, startDate: h.startDate, employmentType: ['Full-time', 'Part-time', 'Per diem'].includes(h.employmentType) ? h.employmentType : 'Full-time', payType: h.payType === 'Salary' ? 'Salary' : 'Hourly', pay: t(h.pay, 40), managerEmail },
      updatedBy: by, updatedAt: new Date(now).toISOString() };
    const up = await db.cosmos({ verb: 'POST', resId: coll, path: `/${coll}/docs`, body: rec, partitionKey: office, upsert: false });
    if (up.status !== 200 && up.status !== 201) throw new Error('new hire not saved: ' + up.status);
    const linked = await hireSigned(context, rec, by);
    if (!linked.employeeId) {
      await db.cosmos({ verb: 'DELETE', resId: `${coll}/docs/${rec.id}`, path: `/${coll}/docs/${rec.id}`, partitionKey: office });
      throw new HttpError(502, 'Their staff record couldn’t be made. Please try again.');
    }
    await logAudit({ subjectType: 'employee', subjectId: linked.employeeId, action: 'addedToOnboarding', actorEmail: by });
    const got = await ob.getRun(ob.runId(linked.employeeId));
    broadcast(context, 'onboarding-changed', {});
    return { body: { empId: linked.employeeId, run: got ? forPage(c, got.run) : null } };
  }

  if (input.action === 'npiCheck') {
    const run = await mustExist(input.id);
    if (!run.provider) throw new HttpError(400, 'Only providers have an NPI check');
    const emp = c.employees.find(e => e.id === run.empId) || {};
    const office = ((c.support && c.support.offices) || []).find(o => normLoc(o.name) === normLoc(run.office)) || {};
    const result = await ob.checkNpi(run, emp.npi || (run.npi && run.npi.number), office.state || 'NY');
    await ob.update(run.id, (r) => ({ ...r, npi: result }));
    return done(run.id);
  }

  if (input.action === 'npiReviewed') {
    const run = await mustExist(input.id);
    if (!run.npi || run.npi.status !== 'mismatch') throw new HttpError(409, 'There is no mismatch to review');
    const note = String(input.note || '').trim().slice(0, 600);
    const at = new Date().toISOString();
    await ob.update(run.id, (r) => ({ ...r, npi: { ...r.npi, reviewedAt: at, reviewedBy: by, reviewedByName: byName, ...(note ? { note } : {}) } }));
    return done(run.id);
  }

  if (input.action === 'exclReviewed') {
    const run = await mustExist(input.id), key = input.list === 'st' ? 'st' : 'fed';
    const next = stepRules.exclReviewed(run.excl, key, { byName, note: input.note });
    if (!next) throw new HttpError(409, 'There is no match to review');
    await ob.update(run.id, (r) => ({ ...r, excl: stepRules.exclReviewed(r.excl, key, { byName, note: input.note }) || r.excl }));
    await logAudit({ subjectType: 'employee', subjectId: run.empId, action: 'exclusionReviewed', actorEmail: by });
    return done(run.id);
  }

  if (input.action === 'entered') {
    const run = await mustExist(input.id), form = String(input.form || '');
    if (!['tax', 'dd'].includes(form)) throw new HttpError(400, "form must be 'tax' or 'dd'");
    const { v } = await startdata.readAnswers(run), signed = ((v && v.signed) || {})[form];
    if (!signed) throw new HttpError(409, 'That form isn’t signed');
    if (!(await paychexsend.inPaychex(run, form, signed, { by, byName }))) throw new HttpError(409, 'The bank account just changed. Reload and try again.');
    await logAudit({ subjectType: 'employee', subjectId: run.empId, action: form === 'dd' ? 'directDepositInPaychex' : 'taxFormsInPaychex', actorEmail: by });
    return done(run.id);
  }

  if (input.action === 'paychex') {
    const run = await mustExist(input.id);
    if (!run.paychex) throw new HttpError(409, 'Nothing has been sent to Paychex for this new hire');
    await paychexsend.send(run.id, { asked: true });
    await logAudit({ subjectType: 'employee', subjectId: run.empId, action: 'paychexTriedAgain', actorEmail: by });
    return done(run.id);
  }

  if (input.action === 'retryAccounts') {
    const run = await mustExist(input.id);
    const accounts = await ob.setupAuto(run);
    await ob.update(run.id, (r) => ({ ...r, accounts: (r.accounts || []).map(a => accounts.find(x => x.key === a.key && x.auto) || a) }));
    return done(run.id);
  }

  if (input.action === 'start') {
    const emp = c.employees.find(e => e.id === String(input.empId || ''));
    if (!emp || !emp.hiredFromApplicantId) throw new HttpError(404, 'No hire with that id');
    const applicant = (await db.listAll(db.collPath('applicants'))).map(db.strip).find(a => a.id === emp.hiredFromApplicantId) || { id: emp.hiredFromApplicantId };
    const run = await ob.startRun(context, { applicant, employee: emp, how: emp.rehiredAt ? 'rehired' : 'created', employees: c.employees, support: c.support });
    broadcast(context, 'onboarding-changed', { id: run.id });
    return { body: { run: forPage(c, run) } };
  }

  throw new HttpError(400, "action must be 'check', 'checkId', 'npiCheck', 'npiReviewed', 'exclReviewed', 'entered', 'paychex', 'retryAccounts', 'setup', 'meetHide', 'add' or 'start'");
});
