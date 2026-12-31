/* api/_shared/paychexsend.js — what a new hire answered, sent to Paychex once every form is signed, so nobody
   types it in again.

   The person is added as "in progress", which is as far as Paychex lets another system go. HR finishes and
   activates them there, and gets a To-Do for it. Paychex invites a new person to fill out its own forms when it
   is given an email or a work mobile, so neither is sent: only the address and a personal phone.

   PAYCHEX_SEND decides who is sent: "on" everyone, "test" only test people, anything else nobody.

   Where it stands is on the run (run.paychex), with no answers in it:
     due       when they signed. at: the last try. busy: a try under way
     company, workerId, activeAt
     adding    when adding the person began, so an answer that got lost never adds them twice
     sent      { part: when }
     left      { part: [what HR still types there] }   names of things only, never the answers
     problems  { part: what Paychex said }. later: { part: 1 } for one that is tried again by itself
     changed   parts Paychex has that were answered differently since
     in        { tax, dd: { at, by, byName } }: that form is in Paychex, sent or typed in by HR
   The parts are in onboarding-rules.js. A part Paychex already has is never sent again: a changed answer
   waits for HR, because a changed bank account is a common fraud. What tells a changed answer is a short mark
   of each part, kept with the answers themselves (v.px). */

const crypto = require('crypto');
const paychex = require('./paychex');
const startdata = require('./startdata');
const systems = require('./systems');
const ob = require('./onboarding');
const rules = require('./start-rules');
const { normLoc } = require('./access-rules');
const { broadcast } = require('./push');

const PARTS = ['person', 'pay', 'tax', 'state', 'dd'];
const BUSY = 2 * 60000, BUDGET = 28000;   // a request may run 45 seconds
const { PaychexError } = paychex;
const no = (message) => new PaychexError(message, { status: 400 });

const mode = () => String(process.env.PAYCHEX_SEND || '').trim().toLowerCase();
const sends = (run) => paychex.configured() && !startdata.remote(run) && (mode() === 'on' || (mode() === 'test' && !!run.test));
/* the parts Paychex doesn't have. What HR typed in by hand counts */
const FORMS = { tax: ['tax', 'state'], dd: ['dd'] };
function missing(run) {
  const p = run.paychex || {}, typed = Object.keys(p.in || {}).flatMap(f => FORMS[f]);
  return typed.length === 3 && !p.workerId ? [] : PARTS.filter(k => !(p.sent || {})[k] && !typed.includes(k));
}

/* ---- what each part says ---- */
const plain = (x) => String(rules.cash(x)), day = (d) => d + 'T00:00:00Z';
const same = (a, b) => rules.digits(a).slice(-4) === rules.digits(b).slice(-4);

function personOf(run, v, employee) {
  const phone = rules.digits(v.cell).slice(-10), zip = String(v.zip).split('-'), kind = { 'Full-time': 'FULL_TIME', 'Part-time': 'PART_TIME' }[(employee || {}).employmentType];
  return {
    workerType: 'EMPLOYEE', workerCorrelationId: run.id.slice(0, 60),
    name: { givenName: v.first, familyName: v.last, ...(v.middle ? { middleName: v.middle[0] } : {}) },   // one letter is all Paychex takes
    birthDate: day(v.dob), ...(run.start ? { hireDate: day(run.start) } : {}), ...(kind ? { employmentType: kind } : {}),
    legalId: { legalIdType: 'SSN', legalIdValue: rules.digits(v.ssn) },
    communications: [
      { type: 'STREET_ADDRESS', streetLineOne: v.street, ...(v.apt ? { streetLineTwo: 'Apt ' + v.apt } : {}), city: v.city, countrySubdivisionCode: v.state, postalCode: zip[0], ...(zip[1] ? { postalCodeExtension: zip[1] } : {}), countryCode: 'US' },
      { type: 'PHONE', usageType: 'PERSONAL', dialCountry: '1', dialArea: phone.slice(0, 3), dialNumber: phone.slice(3) },
    ],
  };
}
/* the pay on the signed offer; null when it is not one plain amount */
function rateOf(applicant) {
  const p = startdata.payOf(applicant), m = p && /\$([\d,.]+)/.exec(p.line);
  return m ? { rateNumber: 'RATE_1', rateType: p.hour ? 'HOURLY_RATE' : 'ANNUAL_SALARY', amount: m[1].replace(/,/g, '') } : null;
}
const FEDERAL = { 0: 'SINGLE_OR_MARRIED_FILING_SEPARATELY', 1: 'MARRIED_FILING_JOINTLY', 2: 'HEAD_OF_HOUSEHOLD' };
function federalOf(v) {
  const w = rules.w4of(v);
  return { body: { filingStatus: FEDERAL[w.c], multipleJobs: w.two ? 'true' : 'false', dependentsAmount: plain(w.t), otherIncome: plain(w.i), deductionsAmount: plain(w.d), extraWithholdingAmount: plain(w.e), taxesWithheld: w.ex ? 'false' : 'true' },
    left: w.nra ? ['Nonresident Alien'] : [] };
}
/* Paychex's names for a state's filing status. One that isn't here is left for HR */
const STATE_STATUS = { NJ: { Single: 'SINGLE_MARRIED_CIVIL_UNION_SEP', 'Married, Filing Separately': 'SINGLE_MARRIED_CIVIL_UNION_SEP' } };
/* the state form. lines: [the allowance's name in Paychex, the name here, how many] */
function stateOf(v, c) {
  if (c.nj) {
    const f = rules.njOf(v);
    return { code: 'NJ', status: f.c ? '' : STATE_STATUS.NJ[rules.filing(v)] || '', extra: rules.cash(f.x), exempt: !!f.e, lines: [[/allowance/i, 'Allowances', +f.a || 0]], left: f.c ? ['Rate Table Letter'] : [] };
  }
  const f = rules.nyOf(v), city = rules.cityOf(v);
  return { code: 'NY', status: '', extra: rules.cash(f.x), exempt: false,
    lines: [[/^(?!.*(city|nyc|yonkers)).*allowance/i, 'Allowances', +f.a || 0], ...(f.b ? [[/(city|nyc).*allowance|allowance.*(city|nyc)/i, 'New York City Allowances', +f.b || 0]] : [])],
    left: [...(city ? [city + ' Resident'] : []), ...(rules.cash(f.y) ? ['New York City Extra Amount'] : []), ...(rules.cash(f.z) ? ['Yonkers Extra Amount'] : [])] };
}
const accountOf = (v) => ({ paymentType: 'PERCENTAGE', value: '100', accountType: v.btype === 'Savings' ? 'SAVINGS' : 'CHECKING', routingNumber: v.rout, accountNumber: rules.digits(v.acct) });

/* the marks of what was answered. Pay isn't one of the answers */
function marksOf(run, v, c) {
  const mark = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
  return { person: mark(personOf(run, v)), tax: mark(federalOf(v)), state: mark([v.state, stateOf(v, c), rules.filing(v)]), dd: mark([v.btype, v.rout, v.acctEnd || rules.digits(v.acct).slice(-4)]) };
}
const remember = (run, marks) => startdata.changeAnswers(run, {}, (v) => ({ ...v, px: { ...v.px, ...marks } }));

/* ---- the company ----
   With one company it is that one. With several it is the one that pays everybody else at the office, from the
   daily read; an office paid by two companies is left to HR */
function companyFor(run, list, employees, paidBy) {
  if (list.length === 1) return list[0];
  const near = new Set(employees.filter(e => e.id !== run.empId && normLoc(e.location) === normLoc(run.office) && paidBy[e.id]).map(e => paidBy[e.id]));
  const found = near.size === 1 && list.find(c => near.has(c.id));
  if (!found) throw no('The Paychex company for ' + run.office + ' isn’t known');
  return found;
}

/* ---- sending one part ---- → [what HR still types there] */
const at = (id, path) => `/workers/${encodeURIComponent(id)}${path}`;
const SEND = {
  /* the person: looked for first, so someone Paychex already has is never added again */
  async person({ run, v, co, employee, keep, asked }) {
    const q = new URLSearchParams({ givenname: v.first, familyname: v.last, legallastfour: rules.digits(v.ssn).slice(-4) }), began = (run.paychex || {}).adding;
    const had = await paychex.get(co.token, `/companies/${encodeURIComponent(co.id)}/workers?${q}`), open = had.filter(w => (w.currentStatus || {}).statusType === 'IN_PROGRESS');
    if (began && had.length === 1 && open.length === 1) { await keep({ workerId: open[0].workerId, company: co.id }); return []; }
    if (had.length) throw no('Someone with this name and Social Security number is already in Paychex');
    if (began && !asked) throw no('Paychex didn’t confirm that the person was added');
    const now = Date.now();
    await keep({ adding: now, company: co.id });
    let made;
    try {
      made = (await paychex.call(co.token, 'POST', `/companies/${encodeURIComponent(co.id)}/workers`, { body: [personOf(run, v, employee)], type: 'application/vnd.paychex.workers.v1+json', id: crypto.createHash('sha256').update(run.id + now).digest('hex').slice(0, 36) }))[0];
    } catch (e) { if (e.status && e.status < 500) await keep({ adding: 0 }); throw e; }   // an answer means nobody was added
    if (!made || !made.workerId) throw no('Paychex didn’t confirm that the person was added');
    await keep({ workerId: made.workerId, adding: 0 });
    return [];
  },
  async pay({ applicant, token, id }) {
    const rate = rateOf(applicant);
    if (!rate) return ['Pay Rate'];
    const path = at(id, '/compensation/payrates');
    const had = await paychex.get(token, path);
    if (had.length) return had.some(x => Number(x.amount) === Number(rate.amount) && x.rateType === rate.rateType) ? [] : ['Pay Rate'];
    await paychex.call(token, 'POST', path, { body: rate });
    return [];
  },
  async tax({ v, token, id }) {
    const { body, left } = federalOf(v);
    await paychex.call(token, 'PATCH', at(id, '/federaltax'), { body });
    return left;
  },
  async state({ v, c, token, id }) {
    const f = stateOf(v, c), path = at(id, '/statetaxes'), left = [...f.left];
    /* living in one state and working in the other needs both, which HR sets up */
    if (v.state !== f.code) return ['State Taxes'];
    const patch = (body) => paychex.call(token, 'PATCH', path, { body, type: 'application/json-patch+json' });
    const values = { isResidentState: true, stateAllocationPercent: 100, taxStatusType: f.exempt ? 'EXEMPT_FROM_WITHOLDING' : 'WITHHOLD', ...(f.status ? { filingStatusType: f.status } : {}), ...(f.extra ? { additionalAmount: f.extra } : {}) };
    let rows = await paychex.get(token, path); const others = rows.filter(r => r.countrySubdivisionCode !== f.code && (r.isResidentState || Number(r.stateAllocationPercent)));
    const row = rows.find(r => r.countrySubdivisionCode === f.code), spot = (r, k) => `/workerTaxes/${r.workerTaxId}/${k}`;
    await patch([
      ...others.flatMap(r => [{ op: 'replace', path: spot(r, 'isResidentState'), value: false }, { op: 'replace', path: spot(r, 'stateAllocationPercent'), value: 0 }]),
      ...(row ? Object.entries(values).map(([k, value]) => ({ op: ['isResidentState', 'stateAllocationPercent', 'taxStatusType'].includes(k) ? 'replace' : 'add', path: spot(row, k), value }))
        : [{ op: 'add', path: '/workerTaxes/' + f.code, value: { countrySubdivisionCode: f.code, regulationType: 'INCOME_TAX', ...values } }]),
    ]);
    if (!f.status) left.unshift('Filing Status');
    /* the allowances only exist once the state does */
    rows = await paychex.get(token, path);
    const mine = ((rows.find(r => r.countrySubdivisionCode === f.code)) || {}), slots = mine.workerTaxDeductions || [], ops = [];
    for (const [named, name, count] of f.lines) {
      const hit = slots.filter(d => named.test(d.workerTaxDeductionName || ''));
      if (hit.length !== 1) left.push(name);
      else if (Number(hit[0].quantity) !== count) ops.push({ op: 'replace', path: spot(mine, 'workerTaxDeductions/' + hit[0].workerTaxDeductionId + '/quantity'), value: count });
    }
    if (ops.length) await patch(ops);
    return left;
  },
  async dd({ v, token, id }) {
    const path = at(id, '/directdeposits');
    if (!v.acct) throw no('The account number isn’t in the portal anymore');
    if (!(await paychex.get(token, path)).some(d => same(d.accountNumber, v.acct) && same(d.routingNumber, v.rout))) await paychex.call(token, 'POST', path, { body: accountOf(v) });
    return [];
  },
};

/* ---- a try ----
   Sends every part Paychex doesn't have, each saved as soon as Paychex took it, then looks up where the person stands.
   asked: a person pressed the button, so a part that was refused is tried again. → the run */
async function send(id, { asked = false, log = console } = {}) {
  const now = Date.now();
  let run = await ob.update(id, (r) => (r.paychex && !(r.paychex.busy > now - BUSY) ? { ...r, paychex: { ...r.paychex, busy: now } } : r));
  if (!run || !run.paychex || run.paychex.busy !== now) return run;
  const keep = async (more) => { run = await ob.update(id, (r) => ({ ...r, paychex: { ...r.paychex, ...more } })) || run; };
  const without = (o, k) => { const { [k]: gone, ...rest } = o || {}; return rest; };
  const failed = async (part, e) => {
    if (!(e instanceof PaychexError)) { log.error('sending to Paychex failed', e); e = new PaychexError('The portal couldn’t send this'); }
    const p = run.paychex;
    await keep({ problems: { ...p.problems, [part]: e.message }, later: e.refused ? without(p.later, part) : { ...p.later, [part]: 1 } });
  };
  try {
    const all = await startdata.load(run), { v } = await startdata.readAnswers(run), sigs = (v && v.signed) || {}, ready = v && !v.paper && (run.forms || {}).signedAt, marks = ready ? marksOf(run, v, all.c) : {};
    /* a part that was refused waits for a new signature or for the button */
    const todo = missing(run).filter(k => asked || !(run.paychex.problems || {})[k] || (run.paychex.later || {})[k]);
    let co = null, list = null;
    const connect = async () => { list = list || await paychex.companies(); return co = (run.paychex.company && list.find(x => x.id === run.paychex.company)) || companyFor(run, list, all.employees, list.length > 1 ? await systems.payCompanies() : {}); };
    if (ready) for (const part of todo) {
      if (Date.now() - now > BUDGET) { await keep({ later: { ...run.paychex.later, [part]: 1 } }); break; }
      if (part !== 'person' && !run.paychex.workerId) break;
      try {
        await connect();
        const left = await SEND[part]({ run, v, c: all.c, applicant: all.applicant, employee: all.employee, co, token: co.token, id: run.paychex.workerId, keep, asked });
        if (marks[part]) await remember(run, { [part]: marks[part] });
        const p = run.paychex;
        await keep({ sent: { ...p.sent, [part]: Date.now() }, left: { ...without(p.left, part), ...(left.length ? { [part]: left } : {}) }, problems: without(p.problems, part), later: without(p.later, part) });
      } catch (e) { await failed(part, e); }
    }
    /* the Tax Forms and Direct Deposit steps say In Paychex, and the account number is erased here */
    const p = run.paychex, has = (...k) => k.every(x => (p.sent || {})[x] && !(p.left || {})[x]), by = { by: 'portal', byName: 'People Portal' };
    if (ready) for (const [form, parts] of Object.entries(FORMS)) if (has(...parts) && !(p.in || {})[form] && sigs[form]) await inPaychex(run, form, sigs[form], by);
    if (p.workerId && !p.activeAt) {
      try {
        await connect();
        const w = (await paychex.get(co.token, at(p.workerId, '')))[0];
        if (((w || {}).currentStatus || {}).statusType === 'ACTIVE') await keep({ activeAt: Date.now() });
      } catch (e) { log.error('a new hire was not looked up in Paychex', e.message); }
    }
  } catch (e) { await failed(missing(run)[0] || 'person', e); }
  finally { await keep({ busy: 0, at: Date.now() }); }
  return run;
}

/* a form is in Paychex, sent or typed in by HR. → false when it was signed again in the meantime */
async function inPaychex(run, form, signed, who) {
  if (!(await ob.inPaychex(run, form, signed, who))) return false;
  if (!run.paychex) return true;
  const { v } = await startdata.readAnswers(run), typed = who.by !== 'portal';
  if (typed && !v.paper) {
    const all = await startdata.load(run), marks = marksOf(run, v, all.c), parts = form === 'tax' ? ['person', 'tax', 'state'] : ['dd'];
    await remember(run, Object.fromEntries(parts.map(k => [k, marks[k]])));
    await ob.update(run.id, (r) => ({ ...r, paychex: { ...r.paychex, changed: (r.paychex.changed || []).filter(k => !parts.includes(k)) } }));
  }
  await ob.update(run.id, (r) => ({ ...r, paychex: { ...r.paychex, in: { ...r.paychex.in, [form]: { at: new Date().toISOString(), ...who } } } }));
  return true;
}

/* the run as every form is signed (v: the answers, c: the hire). Paychex gets what it doesn't have; what it has and was answered
   differently is marked changed, and a form with nothing changed still says In Paychex. Someone HR already typed in isn't sent */
function signed(run, v, c, now = Date.now()) {
  if (v.paper || (!run.paychex && (!sends(run) || Object.keys((run.forms || {}).entered || {}).length))) return run;
  const p = run.paychex || {}, marks = marksOf(run, v, c), changed = Object.keys(v.px || {}).filter(k => v.px[k] !== marks[k]), entered = { ...(run.forms || {}).entered };
  for (const [form, who] of Object.entries(p.in || {})) if (!FORMS[form].some(k => changed.includes(k))) entered[form] = { ...who, signed: v.signed[form] };
  const left = missing({ ...run, paychex: p });
  return { ...run, forms: { ...run.forms, entered }, paychex: { ...p, due: now, changed, later: { ...p.later, ...Object.fromEntries(left.map(k => [k, 1])) } } };
}
/* is there something for Paychex to get now? */
const waiting = (run) => !!(run.paychex && (run.forms || {}).signedAt && missing(run).some(k => (run.paychex.later || {})[k]));

/* Each morning: whatever hasn't gone through, and whether HR has activated the ones that have. → how many were looked at */
async function daily(context) {
  let looked = 0;
  if (!paychex.configured()) return looked;
  for (const r of await ob.listRuns()) {
    if (!r.paychex || r.paychex.activeAt || !(r.forms || {}).signedAt) continue;
    if (!r.paychex.workerId && !Object.keys(r.paychex.later || {}).length) continue;
    await send(r.id, { log: context.log }); await ob.refreshCard(context, r.id); looked++;
  }
  if (looked) broadcast(context, 'onboarding-changed', {});
  return looked;
}

module.exports = { send, signed, waiting, inPaychex, daily, sends, missing, marksOf, companyFor, personOf, rateOf, federalOf, stateOf };
