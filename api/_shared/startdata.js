/* api/_shared/startdata.js — the new hire forms a hire fills out from the link in their welcome
   email (start.html, api/start). The questions are in start-rules.js.

   What they answer, with their Social Security number and bank account, is kept only in a private storage
   container (FILES), one folder per onboarding run:
     <run id>/answers.json   the answers and the signature
     <run id>/signed-….pdf   the forms as signed
     <run id>/cpr-….jpg      the photo of a CPR card
     <run id>/page-….jpg     each page uploaded by someone who signed by hand
   The answers also hold the ID check (check) and, once it is done, what they signed on the I-9 (i9).
   The run itself carries only where they stand (run.forms), so nothing else in the portal
   ever reads the answers by accident. */

const crypto = require('crypto');
const db = require('./cosmos');
const blobs = require('./blobs');
const rules = require('./start-rules');
const forms = require('./startforms');
const { letterFacts, EMPLOYER } = require('./hiring-rules');
const { uniformRole } = require('./uniform-rules');
const { normLoc } = require('./access-rules');

const FILES = 'onboardingfiles';
const DAY = 864e5, OPEN_DAYS = 30, NO_DATE_DAYS = 90;
const remote = (run) => /remote/i.test(run.office || '');

/* ---- the link ---- */
const newToken = () => crypto.randomBytes(24).toString('hex');
const linkOf = (run, base) => (run.formsLink ? `${String(base).replace(/\/+$/, '')}/start?t=${run.formsLink.token}` : '');
/* the link works until 30 days after the first day */
function open(run, now = Date.now()) {
  if (!run.formsLink && !run.meetLink) return false;
  const start = Date.parse((run.start || '') + 'T12:00:00Z');
  return now < (isNaN(start) ? Date.parse(run.createdAt) + NO_DATE_DAYS * DAY : start + OPEN_DAYS * DAY);
}
/* the link that opens only the photo and bio; the one to the forms opens it too */
const holdsMeet = (run, token) => holds(run, token) || holds({ formsLink: run.meetLink }, token);
function holds(run, token) {
  const a = Buffer.from(String((run.formsLink || {}).token || '')), b = Buffer.from(String(token || ''));
  return a.length > 20 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---- storage ---- */
async function container() {
  const c = blobs.containerClient(FILES);
  await c.createIfNotExists();   // private: opened only through the portal
  return c;
}
async function readFile(path) {
  try { const b = (await container()).getBlockBlobClient(path); const r = await b.download(); const parts = []; for await (const x of r.readableStreamBody) parts.push(x); return { data: Buffer.concat(parts), etag: r.etag, type: r.contentType }; }
  catch (e) { if (e && e.statusCode === 404) return null; throw e; }
}
async function writeFile(path, data, type, conditions) {
  await (await container()).getBlockBlobClient(path).uploadData(data, { blobHTTPHeaders: { blobContentType: type }, ...(conditions ? { conditions } : {}) });
}
const removeFile = async (path) => (await container()).getBlockBlobClient(path).deleteIfExists();
const answersAt = (run) => run.id + '/answers.json';
async function readAnswers(run) {
  const f = await readFile(answersAt(run));
  return f ? { v: JSON.parse(f.data.toString('utf8')), etag: f.etag } : { v: null, etag: null };
}
/* change the answers: fn(answers) → the next ones. Two saves at once both land. */
async function changeAnswers(run, first, fn) {
  for (let i = 0; i < 4; i++) {
    const { v, etag } = await readAnswers(run);
    const next = await fn(v || first);
    try { await writeFile(answersAt(run), Buffer.from(JSON.stringify(next)), 'application/json', etag ? { ifMatch: etag } : { ifNoneMatch: '*' }); return next; }
    catch (e) { if (!e || (e.statusCode !== 412 && e.statusCode !== 409)) throw e; }
  }
  throw new Error('the answers were not saved: too many changes at once');
}

/* ---- what the portal already knows ---- */

/* "12 Birch Lane, Apt 2, Medford, NY 11763" → { street, apt, city, state, zip }. Only an address
   that reads this way fills the boxes; any other one is left for them to type. */
function splitAddress(t) {
  const m = /^(.+?),\s*(?:(?:apt\.?|apartment|unit|suite|#)\s*([\w-]+),\s*)?([^,]+),\s*([A-Za-z]{2})\.?,?\s+(\d{5}(?:-\d{4})?)(?:,?\s*(?:USA|United States))?$/i.exec(String(t || '').trim());
  if (!m || !rules.STATES.includes(m[4].toUpperCase())) return {};
  const s = /^(.*?)[,\s]+(?:apt\.?|apartment|unit|suite|#)\s*([\w-]+)$/i.exec(m[1]);
  return { street: s ? s[1] : m[1], apt: m[2] || (s ? s[2] : ''), city: m[3].trim(), state: m[4].toUpperCase(), zip: m[5] };
}
function startingAnswers(run, applicant, employee) {
  const e = employee || {}, a = applicant || {}, v = { ok: {}, skip: {}, signed: {} };
  const had = { first: run.first, middle: e.middle || a.middle, last: run.last, cell: run.mobile, mail: run.personalEmail, ...splitAddress(a.address || e.address),
    ...(/^\d{4}-\d{2}-\d{2}$/.test(e.birthdate || '') ? { dob: e.birthdate } : {}) };
  for (const [k, x] of Object.entries(had)) if (x) v[k] = String(x);
  return v;
}

/* the pay on their signed offer, as the pay notice needs it; null when it is not a plain amount */
function payOf(applicant) {
  const o = (applicant && applicant.offer) || {}, m = /^\$([\d,]+(?:\.\d+)?)/.exec(letterFacts(applicant || {}, o).pay || '');
  if (!m) return null;
  if (o.payType === 'Salary') return { hour: false, line: '$' + m[1] + ' a Year' };
  if (o.payType && o.payType !== 'Hourly') return null;
  const n = Number(m[1].replace(/,/g, '')), money = (x) => x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return { hour: true, rate: money(n), over: money(Math.ceil(n * 150) / 100), line: `$${money(n)} an Hour` };
}

/* the first paycheck: the payday of the first two-week pay period that ends on or after the first day.
   s.payDate is a real payday, and s.periodEnd the last day of the pay period it paid for */
function firstPay(start, s) {
  const day = (t) => Date.parse(t + 'T12:00:00Z'), a = day(start), b = day(s.periodEnd), p = day(s.payDate);
  if ([a, b, p].some(isNaN)) return '';
  return new Date(p + Math.ceil((a - b) / (14 * DAY)) * 14 * DAY).toISOString().slice(0, 10);
}

/* what the questions and the forms need to know about the hire (start-rules.js, startforms.js) */
function context(run, applicant, employee, support) {
  const s = support || {}, office = (s.offices || []).find(o => normLoc(o.name) === normLoc(run.office)) || { name: run.office };
  const files = s.newHireForms || {};
  return {
    first: run.first, clinical: ['dentist', 'hygienist', 'assistant'].includes(run.kind),
    frontdesk: uniformRole({ jobTitle: run.role, department: (employee && employee.department) || (applicant && applicant.dept) || '' }, s.uniforms) === 'frontdesk',
    nj: /^(nj|new jersey)$/i.test(String(office.state || '').trim()), company: EMPLOYER, office,
    pay: payOf(applicant), payday: files.payday || '', firstPay: firstPay(run.start, files), ein: files.ein || '', policies: { handbook: !!files.handbook, privacy: !!files.privacy },
    preparer: run.manager || '', preparerTitle: run.managerTitle || '',
  };
}

async function load(run) {
  const { employees, support } = await db.loadRosterAndSupport();
  const applicant = (await db.listAll(db.collPath('applicants'))).map(db.strip).find(a => a.id === run.applicantId) || null;
  const employee = employees.find(e => e.id === run.empId) || null;
  return { employees, support: support || {}, applicant, employee, c: context(run, applicant, employee, support) };
}

/* where they stand, kept on the run */
function progress(v, c, had) {
  const left = v.paper ? +!(v.signed || {}).paper : rules.missing(v, c).length, signed = Object.values(v.signed || {});
  const all = !left && signed.length > 0 && !rules.unsigned(v, c).length;
  /* what HR already typed into Paychex counts only for the signature it was read from */
  const entered = Object.fromEntries(Object.entries((had || {}).entered || {}).filter(([f, e]) => e.signed === (v.signed || {})[f]));
  /* the first question they skipped, for the text about it (_shared/latetext.js) */
  const { miss, ...was } = had || {}, late = v.agreedAt && !v.paper && rules.missing(v, c).find(q => (v.skip || {})[q.id]);
  return { ...was, ...(late ? { miss: late.id === 'right' && rules.digits(v.ssn).length !== 9 ? 'ssn' : late.id } : {}), entered, agreedAt: v.agreedAt || '', lang: v.lang || 'en', bg: v.bg || '', parts: rules.parts(v, c), left, signedAt: all ? Math.max(...signed) : 0,
    signed: v.signed || {}, paper: !!v.paper, ...(v.cpr ? { cpr: true } : {}), ...(v.size ? { size: v.size } : {}), at: Date.now() };
}

/* what the page gets back: everything they typed, except their Social Security and account numbers */
function shown(v) {
  const { ssn, acct, cpr, cprName, files, check, pages, i9, px, ...rest } = v;
  return { ...rest, ...(i9 ? { i9: 1 } : {}), ssnEnd: rules.digits(ssn).slice(-4), acctEnd: acct ? rules.digits(acct).slice(-4) : v.acctEnd || '', cp: cpr ? cprName : '', pages: (pages || []).map(p => ({ id: p.id, name: p.name })) };
}

/* ---- Check ID ----
   The manager's half of the I-9. What the hire signed on it is kept beside it, so changing an address or
   a bank later never changes a finished I-9. sign false takes the check off again. → the next answers, with
   the signed copy made again */
const signedPath = (run, at) => `${run.id}/signed-${at}.pdf`;
/* the signed copy of someone who signed by hand: their pages, then the I-9 page with the office's half */
const withCheck = async (pages, v, c, run, check) => forms.join([...pages, { type: 'application/pdf', data: await forms.build({ v: { ...v, signed: {} }, c, start: run.start, check }, { paper: true, only: 'i9' }) }]);
async function idCheck(run, c, first, check) {
  return changeAnswers(run, first, async (was) => {
    const v = { ...was, signed: { ...was.signed } }, now = check ? check.at : Date.now(), before = v.check;
    if (!v.sign || rules.missing(v, c).length || rules.unsigned(v, c).length) throw Object.assign(new Error('not signed'), { code: 'unsigned' });
    delete v.check; delete v.i9;
    if (check) { v.check = check; if (!v.paper) v.i9 = { ...Object.fromEntries(rules.I9.filter(k => v[k]).map(k => [k, v[k]])), sign: v.sign, at: v.signed.i9 }; }
    let made;
    if (v.paper) {
      const by = (before && before.over) || v.files[v.files.length - 1], f = await readFile(by);
      if (!f) throw new Error('the signed pages are missing');
      if (check) v.check = { ...check, over: by };
      made = check ? await withCheck([{ type: 'application/pdf', data: f.data }], v, c, run, check) : f.data;
    } else made = await forms.build({ v, c, start: run.start, check: v.check });
    await writeFile(signedPath(run, now), made, 'application/pdf');
    v.files = [...(v.files || []), signedPath(run, now)];
    return v;
  });
}

module.exports = { signedPath, withCheck, idCheck, FILES, newToken, linkOf, open, holds, holdsMeet, remote, readFile, writeFile, removeFile, join: forms.join, readAnswers, changeAnswers, splitAddress, startingAnswers, payOf, firstPay, context, load, progress, shown, build: forms.build };
