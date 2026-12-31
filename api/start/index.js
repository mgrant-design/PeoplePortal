/* api/start/index.js — the new hire forms (start.html). No sign-in: the hire holds the long random
   token in the link mailed to them when they signed their offer.

   GET  ?t=<token>               → { c, v, day }   what the page needs, their answers so far, their first day
   GET  ?t=<token>&file=forms    → their signed forms as a PDF, with only the end of their Social Security number
   GET  ?t=<token>&file=handbook | privacy → the full policy
   POST { t, action, … }         → { v, c }
     agree  { lang }             'I Agree' on the first page
     lang   { lang }             the language they read the page in
     answer { id, values, skip } one page of answers. skip saves what is there and moves on
     line   { form, lines }      lines they changed on a tax form itself: form is 'w4', 'ny' or 'nj'
     paper  { on }               sign by hand, or go back to filling out online
     page   { data, name }       one uploaded page or file; unpage { id } takes one away
     finish                      every page is in: they become the signed copy
     photo  { data, name }       the photo of their CPR card, or '' to remove it
     sign   { sign }             { t: their name } or { d: the drawn line, b: its box }: signs every form that is ready
     unsign                      takes the signature off
     payroll                     right after signing: what they answered goes to Paychex (_shared/paychexsend.js)
     ask    { page, lang }       Ask a Question: → what the browser needs to talk with Riley (_shared/askriley.js)
     words  { call, pass, seen } what was said so far, as soon as there is more than `seen`

   The answers are kept in private storage (_shared/startdata.js), never in the browser. */

const crypto = require('crypto');
const { cosmosConfigured, cosmos, listAll, collPath, strip } = require('../_shared/cosmos');
const ob = require('../_shared/onboarding');
const data = require('../_shared/startdata');
const rules = require('../_shared/start-rules');
const outbound = require('../_shared/outbound');
const welcome = require('../_shared/welcome');
const { broadcast } = require('../_shared/push');
const { logAudit } = require('../_shared/audit');
const { siteOrigin } = require('../_shared/texts');
const { cleanSign } = require('../_shared/signature');
const riley = require('../_shared/askriley');
const paychexsend = require('../_shared/paychexsend');

const GONE = 'This link is no longer open. Please reply to the email it came in.';
const PHOTO_MAX = 6 * 1024 * 1024, FILE_MAX = 15 * 1024 * 1024, PAGES_MAX = 40, TEXT_MAX = 120;
class Refused extends Error { constructor(status, message) { super(message); this.status = status; } }
const text = (x) => String(x == null ? '' : x).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX);

/* their answers go onto their staff record, so nothing is typed twice */
async function toRecord(context, run, v, id) {
  const fields = id === 'right'
    ? { middle: v.middle || '', birthdate: v.dob, mobile: v.cell, personalEmail: v.mail, address: [v.street + (v.apt ? ', Apt ' + v.apt : ''), v.city, v.state + ' ' + v.zip].join(', ') }
    : { emergencyName: v.ename, emergencyRelation: v.rel, emergencyPhone: v.ephone };
  try {
    const coll = collPath('roster');
    for (let i = 0; i < 3; i++) {
      const now = (await listAll(coll)).find(e => e.id === run.empId);
      if (!now) throw new Error('no staff record ' + run.empId);
      const r = await cosmos({ verb: 'POST', resId: coll, path: `/${coll}/docs`, body: { ...strip(now), ...fields }, partitionKey: {}, upsert: true, ifMatch: now._etag });
      if (r.status === 200 || r.status === 201) { broadcast(context, 'roster-changed', { id: run.empId, action: 'update' }); return; }
      if (r.status !== 412) throw new Error('staff record not saved: ' + r.status);
    }
  } catch (e) { context.log.error('new hire answers not copied to the staff record', e); }
}

/* the signature line is empty: nothing is signed but an I-9 that is already finished */
const bare = (v) => !Object.keys(v.signed).some(f => f !== 'i9' || !v.i9);
const signedPath = data.signedPath;

module.exports = async function (context, req) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
  const answer = (status, body) => { context.res = { status, headers, body: JSON.stringify(body) }; };
  const file = (f, name) => { context.res = { status: 200, isRaw: true, headers: { ...headers, 'Content-Type': f.type || 'application/pdf', 'Content-Disposition': `inline; filename="${name}"` }, body: f.data }; };
  if (req.method === 'OPTIONS') return answer(204, {});
  if (!cosmosConfigured()) return answer(500, { error: 'Missing Cosmos config' });
  let input = (req.method === 'GET' ? req.query : req.body) || {};
  if (typeof input === 'string') { try { input = JSON.parse(input); } catch (e) { input = {}; } }
  try {
    if (req.method === 'POST' && input.action === 'words') {
      const w = await riley.words(input);
      return w ? answer(200, w) : answer(404, { error: GONE });
    }
    const token = String(input.t || '');
    let run = /^[a-f0-9]{40,}$/.test(token) ? (await ob.listRuns()).find(r => data.holds(r, token)) : null;
    if (!run || !data.open(run)) return answer(404, { error: GONE });
    const all = await data.load(run), c = all.c, first = data.startingAnswers(run, all.applicant, all.employee);
    const page = (v) => ({
      c: { first: c.first, clinical: c.clinical, frontdesk: c.frontdesk, nj: c.nj, company: c.company, pay: c.pay, payday: c.payday, firstPay: c.firstPay, policies: c.policies, ask: riley.configured() },
      v: data.shown(v), emailed: !!((run.forms || {}).emailedAt), meet: !!run.meet,
      day: { start: run.start, arrival: run.arrival || '', manager: run.manager || '', managerTitle: run.managerTitle || '', address: c.office.address || '', city: c.office.city || '', state: c.office.state || '', zip: c.office.zip || '', phone: c.office.phone || '', parking: c.office.parking || '' },
    });

    if (req.method === 'GET') {
      if (input.file === 'handbook' || input.file === 'privacy') {
        const at = ((all.support.newHireForms || {})[input.file] || {}).path, f = at && await data.readFile(at);
        return f ? file(f, input.file === 'handbook' ? 'Handbook.pdf' : 'Patient Privacy Policy.pdf') : answer(404, { error: 'That file isn’t available.' });
      }
      const { v } = await data.readAnswers(run);
      if (input.file === 'paper') {
        const { v } = await data.readAnswers(run), known = Object.fromEntries(['first', 'last', 'street', 'apt', 'city', 'state', 'zip', 'cell', 'mail'].map(k => [k, (v || first)[k] || '']));
        return file({ data: await data.build({ v: { ...known, lang: rules.LANGS.includes(input.lang) ? input.lang : 'en' }, c, start: run.start }, { paper: true }) }, 'New Hire Forms.pdf');
      }
      if (input.file === 'forms' && v && v.paper && (v.signed || {}).paper) {
        const f = await data.readFile(v.files[v.files.length - 1]);
        return f ? file(f, 'New Hire Forms.pdf') : answer(404, { error: 'That file isn’t available.' });
      }
      if (input.file === 'forms') {
        if (!v || !Object.keys(v.signed || {}).length) return answer(404, { error: 'The forms aren’t signed yet.' });
        return file({ data: await data.build({ v, c, start: run.start, check: v.check }, { hideSsn: true }) }, 'New Hire Forms.pdf');
      }
      return answer(200, page(v || first));
    }

    if (input.action === 'payroll') {
      if (paychexsend.waiting(run)) { await paychexsend.send(run.id, { log: context.log }); await ob.refreshCard(context, run.id); broadcast(context, 'onboarding-changed', { id: run.id }); }
      return answer(200, {});
    }

    if (input.action === 'ask') {
      const { v } = await data.readAnswers(run), call = riley.configured() && await riley.begin(run, { v: v || first, c, lang: String(input.lang || ''), page: String(input.page || '') });
      return call ? answer(200, call) : answer(429, { error: 'Questions can’t be answered here right now.' });
    }

    const now = Date.now(), lang = rules.LANGS.includes(input.lang) ? input.lang : '';
    let changed = '', gone = [];
    const next = await data.changeAnswers(run, first, async (was) => {
      gone = [];
      let v = { ...was, ok: { ...was.ok }, skip: { ...was.skip }, signed: { ...was.signed } };
      const unsign = (id) => { rules.unsign(v, id); if (bare(v)) delete v.sign; };
      const held = (id) => JSON.stringify((rules.FIELDS[id] || []).map(k => v[k] || '').concat(id === 'right' ? v.ssn || '' : '', id === 'bank' ? v.acct || '' : ''));
      /* a page that has everything it needs is answered; one that lost an answer is not */
      const settle = (id) => {
        const q = rules.questions(v, c).find(x => x.id === id);
        if (!q) return;
        if (rules.lacks({ ...v, cp: v.cpr ? 'Saved' : '' }, q).length) { delete v.ok[id]; v.skip[id] = 1; } else { v.ok[id] = 1; delete v.skip[id]; }
      };
      if (lang) v.lang = lang;
      if (input.action === 'lang') return v;
      const online = () => { gone.push(...(v.pages || []).map(p => p.path)); delete v.paper; delete v.pages; v.signed = {}; delete v.sign; delete v.check; };
      if (input.action === 'agree') { if (v.paper) online(); return { ...v, agreedAt: v.agreedAt || now }; }
      if (input.action === 'paper') { if (input.on === false) { if (v.paper) online(); } else if (!v.paper) { v.paper = 1; v.signed = {}; delete v.sign; delete v.check; delete v.i9; } return v; }
      if (v.paper) {
        if (input.action === 'page') {
          const m = /^data:(image\/(?:jpeg|png)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(String(input.data || '')), bytes = m && Buffer.from(m[2], 'base64');
          if ((v.pages || []).length >= PAGES_MAX) throw new Refused(400, 'No more files can be added.');
          const f = bytes && bytes.length && bytes.length <= FILE_MAX && { data: bytes, type: m[1] };
          if (!f || !(await data.join([f]).catch(() => null))) throw new Refused(400, 'The file couldn’t be opened. Please try another one.');
          const id = crypto.randomBytes(6).toString('hex'), path = `${run.id}/page-${id}.${{ 'image/jpeg': 'jpg', 'image/png': 'png' }[m[1]] || 'pdf'}`;
          await data.writeFile(path, bytes, m[1]);
          v.pages = [...(v.pages || []), { id, path, type: m[1], name: text(input.name) || 'Signed Forms' }]; v.signed = {}; delete v.sign;
          return v;
        }
        if (input.action === 'unpage') {
          gone.push(...(v.pages || []).filter(p => p.id === input.id).map(p => p.path));
          v.pages = (v.pages || []).filter(p => p.id !== input.id); v.signed = {}; delete v.sign;
          return v;
        }
        if (input.action === 'finish') {
          if (!(v.pages || []).length) throw new Refused(409, 'There is nothing to finish yet.');
          const got = await Promise.all(v.pages.map(async p => ({ type: p.type, data: ((await data.readFile(p.path)) || {}).data })));
          if (got.some(f => !f.data)) throw new Error('an uploaded page is missing');
          const plain = signedPath(run, now);
          await data.writeFile(plain, await data.join(got), 'application/pdf');
          v.files = [...(v.files || []), plain];
          if (v.check) {
            v.check = { ...v.check, over: plain }; v.files.push(signedPath(run, now + 1));
            await data.writeFile(signedPath(run, now + 1), await data.withCheck(got, v, c, run, v.check), 'application/pdf');
          }
          v.sign = { up: 1 }; v.signed = Object.fromEntries(['paper', 'tax', 'i9', 'dd'].map(k => [k, now]));
          changed = 'sign';
          return v;
        }
        throw new Refused(409, 'These forms are being signed on paper.');
      }
      if (!v.agreedAt) throw new Refused(409, 'Please open the first page and press I Agree.');
      if (input.action === 'answer') {
        const id = String(input.id || ''), q = rules.questions(v, c).find(x => x.id === id), given = input.values || {};
        if (!q || !(q.part || id === 'photo') || id === 'sign') throw new Refused(400, 'That page isn’t part of these forms.');
        const before = held(id);
        if (v.i9 && (id === 'us' || id === 'num') && rules.FIELDS[id].some(k => k in given && text(given[k]) !== (v[k] || ''))) throw new Refused(409, 'The I-9 is already finished, so this answer can’t be changed here.');
        for (const k of rules.FIELDS[id] || []) {
          if (!(k in given) || (k === 'size' && !c.frontdesk)) continue;
          if (k === 'ssn') { const n = rules.digits(given.ssn); if (n.length === 9) v.ssn = `${n.slice(0, 3)}-${n.slice(3, 5)}-${n.slice(5)}`; continue; }
          if (k === 'acct') { const n = rules.digits(given.acct); if (n.length >= 4 && n.length <= 17) { v.acct = n; v.acctEnd = n.slice(-4); } continue; }
          v[k] = text(given[k]); if (!v[k]) delete v[k];
        }
        if (id === 'photo') { if (before !== held(id)) unsign(id); return v; }
        if (id === 'pol' || id === 'njn') v.ok[id] = 1; else settle(id);
        if (!v.ok[id] && !input.skip) throw new Refused(400, 'An answer on this page is missing.');
        const after = held(id);
        /* once the number is in Paychex only its end is kept, so a new bank needs the whole number again */
        if (id === 'bank' && before !== after && !v.acct) throw new Refused(400, 'Please type the account number again.');
        if (before !== after) { unsign(id); if (id === 'bg') v.bgAt = now; }
        /* married, dependents and itemized deductions decide what else is asked */
        if (id === 'tax' && before !== after) for (const k of ['tax2', 'tax3']) { const x = rules.questions(v, c).find(y => y.id === k); if (!x || rules.lacks(v, x).length) { delete v.ok[k]; delete v.skip[k]; } }
        /* a different status can need a card, or no longer need one */
        if (id === 'us' && before !== after) { delete v.wu; delete v.cn; delete v.ok.num; delete v.skip.num; }
        changed = v.ok[id] ? id : '';
        return v;
      }
      if (input.action === 'line') {
        const form = String(input.form || ''), lines = Object.entries(input.lines || {}).slice(0, 20);
        if (!lines.length || !lines.every(([k, x]) => rules.setLine(v, form, k, x))) throw new Refused(400, 'That line isn’t on the form.');
        if (bare(v)) delete v.sign;
        return v;
      }
      if (input.action === 'photo') {
        if (!c.clinical) throw new Refused(400, 'That page isn’t part of these forms.');
        const m = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(String(input.data || ''));
        if (!input.data) { delete v.cpr; delete v.cprName; }
        else {
          const bytes = m && Buffer.from(m[2], 'base64');
          if (!bytes || !bytes.length || bytes.length > PHOTO_MAX) throw new Refused(400, 'The photo couldn’t be saved. Please try another one.');
          const at = `${run.id}/cpr-${now}.${{ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[m[1]] || 'pdf'}`;
          await data.writeFile(at, bytes, m[1]);
          v.cpr = at; v.cprName = text(input.name) || 'CPR Card';
        }
        if (v.ok.cpr || v.skip.cpr) settle('cpr');
        return v;
      }
      if (input.action === 'unsign') { v.signed = v.i9 ? { i9: v.i9.at } : {}; delete v.sign; return v; }
      if (input.action === 'sign') {
        const ready = rules.unsigned(v, c);
        if (!ready.length) throw new Refused(409, 'There is nothing to sign yet.');
        v.sign = cleanSign(input.sign);
        if (!v.sign) throw new Refused(400, 'The signature couldn’t be read. Please sign again.');
        for (const f of rules.forms(v, c)) if (f[2] && !(f[0] === 'i9' && v.i9)) v.signed[f[0]] = now;   // one signature, so every form carries the same one
        /* the signed copy is stored before the signature counts */
        const pdf = await data.build({ v, c, start: run.start, check: v.check });
        await data.writeFile(signedPath(run, now), pdf, 'application/pdf');
        v.files = [...(v.files || []), signedPath(run, now)];
        changed = 'sign';
        return v;
      }
      throw new Refused(400, 'Unknown action');
    });

    for (const path of gone) await data.removeFile(path).catch(e => context.log.error('an uploaded page was not removed', e));
    if (changed === 'right' || changed === 'emer') await toRecord(context, run, next, changed);
    const done = data.progress(next, c, run.forms), finished = !!done.signedAt && !(run.forms || {}).signedAt;
    if (input.action !== 'lang' || !run.forms) {
      try {
        const all = changed === 'sign' && done.signedAt ? (r) => paychexsend.signed(r, next, c) : (r) => r;
        const saved = await ob.update(run.id, ({ check, ...r }) => all({ ...r, ...(next.check && check ? { check } : {}), forms: { ...data.progress(next, c, r.forms), ...((r.forms || {}).emailedAt ? { emailedAt: r.forms.emailedAt } : {}) } }));
        run = saved || run;
        if (changed === 'sign' && finished) {
          if (!run.forms.emailedAt) {
            const mail = welcome.signedForms({ first: run.first, meet: !run.meet, link: data.linkOf(run, siteOrigin(req)), nj: c.nj, policies: rules.receipts(c), base: siteOrigin(req) }, { base: siteOrigin(req) });
            const sent = await outbound.sendEmail({ to: next.mail || run.personalEmail, toName: run.name, subject: mail.subject, html: mail.html, fromName: 'Pure Dental', replyTo: [run.managerEmail, ob.HR_MAILBOX].filter(Boolean), why: 'Signed new hire forms for ' + run.name });
            if (sent.sent) run = await ob.update(run.id, (r) => ({ ...r, forms: { ...r.forms, emailedAt: Date.now() } })) || run;
          }
          await ob.refreshCard(context, run.id);
        }
        broadcast(context, 'onboarding-changed', { id: run.id });
      } catch (e) { context.log.error('the onboarding run was not updated from the new hire forms', e); }
    }
    if (changed === 'sign') await logAudit({ subjectType: 'employee', subjectId: run.empId, action: 'newHireFormsSigned', actorEmail: 'new-hire-link', detail: Object.keys(next.signed).join(', ') });
    return answer(200, { ...page(next), ...(changed === 'sign' && paychexsend.waiting(run) ? { payroll: true } : {}) });
  } catch (e) {
    if (e instanceof Refused) return answer(e.status, { error: e.message });
    context.log.error('new hire forms failed', e);
    return answer(500, { error: 'That didn’t save. Please try again.' });
  }
};
