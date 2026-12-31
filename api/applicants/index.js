/* api/applicants/index.js — read & write the hiring pipeline (Cosmos `applicants` container).
   GET  /api/applicants  → { applicants: [...] } — scoped to what the caller may see.
   GET  /api/applicants?messages=ID → { name, entries }: what the portal sent that applicant and
        what they answered, for anyone who may see the applicant.
   POST /api/applicants  → upsert ONE applicant record (body = the record). Returns { ok, applicant }.

   POST { action: 'checkRejected', people: [{ first, last, email, phone }] } → { results }: for each,
        whether they were rejected before at any office or are on the Do Not Hire list, and when.
        Nothing else about them but, for someone saved for the future, which record is theirs.
   POST { action: 'delete', id }  removes an applicant and their files for good. Administrators, and people
        with Delete on the Permissions page. Someone who was hired is not deleted here.

   Rejecting: rejected true, with outcome 'fit' (not a fit), 'later' (saved for the future) or 'never' (Do
   Not Hire), and _tellThem true to email them. Someone marked 'never' is not emailed.

   The record IS the applicant (parsed name/contact/address, résumé text, stage, feedback,
   notes, offer, working-interview, and a `resumes` list of pointers to PDFs held in Blob
   Storage — see api/resumeupload). Container partition key: /office.

   Admins, HR, leadership and managers can open it. Managers see and write only their own office. */

const crypto = require('crypto');
const { handler, resolveCaller, requireApp } = require('../_shared/caller');
const { normLoc, isActive } = require('../_shared/access-rules');
const { cosmos, listAll, strip, collPath } = require('../_shared/cosmos');
const { logAudit } = require('../_shared/audit');
const outbound = require('../_shared/outbound');
const texts = require('../_shared/texts');
const { siteOrigin } = texts;
const { hireSigned } = require('../_shared/hire');
const { rejectedBefore, neverHire } = require('../_shared/same-person');
const blobs = require('../_shared/blobs');
const testPerson = require('../_shared/testperson');
const screener = require('../_shared/screening-email');
const interviews = require('../_shared/interviews');
const bookingPage = require('../_shared/booking-page');
const exclusions = require('../_shared/exclusions');
const onboardingRules = require('../_shared/onboarding-rules');
const { offerEmail, rejectionEmail } = require('../_shared/hiring-mail');
const { offerNews, hoursNews } = require('../_shared/hiring-news');
const { atsAt, atsReached, letterSaysPay, withoutAmounts, cleanAnswers } = require('../_shared/hiring-rules');
const { broadcast } = require('../_shared/push');
const messages = require('../_shared/messages');

/* The offer approvers are the approvers.offer setting (Organization page, Approvers tab),
   checked here on the server. It is a list — any one person on it may approve and send an
   offer — and an older save that holds a single address still reads as a list of one. */
const nameOf = (e) => e.name || `${e.first || ''} ${e.last || ''}`.trim();
function offerApprover(c, actingEmail) {
  const raw = (((c.support || {}).approvers) || {}).offer;
  const emails = [...new Set((Array.isArray(raw) ? raw : [raw]).map(x => String(x || '').trim().toLowerCase()).filter(Boolean))];
  const emps = emails.map(em => c.employees.find(e => (e.workEmail || '').toLowerCase() === em)).filter(e => e && isActive(e));
  const names = emps.map(nameOf);
  const acting = String(actingEmail || '').toLowerCase();
  const actor = acting ? emps.find(e => (e.workEmail || '').toLowerCase() === acting) : null;
  return {
    emails, emps,
    listed: !!acting && emails.includes(acting),          // is the person making this save one of them
    many: names.length > 1,
    // everyone on the list, "A or B" — for who an offer is waiting on
    name: names.length > 1 ? names.slice(0, -1).join(', ') + ' or ' + names[names.length - 1] : (names[0] || 'the offer approver'),
    // the person who actually acted, falling back to the list
    actor: actor || null,
    actorName: actor ? nameOf(actor) : (names.length > 1 ? names.slice(0, -1).join(', ') + ' or ' + names[names.length - 1] : (names[0] || 'the offer approver')),
  };
}

/* One Chat ping to the onboarding team, through the checkpoint in _shared/outbound.js
   (the Hiring space). Never includes pay. */
async function notifyChat(text, why) {
  const r = await outbound.postChat('hiring', text, { why });
  return { gchat: !!r.posted, simulated: false, errors: r.error ? [r.error] : [], ...(r.skipped ? { skipped: r.skipped } : {}), ...(r.redirected ? { redirected: true } : {}), ...(r.recorded ? { recorded: true } : {}) };
}

/* Offer-step notice: submitted for approval, approved & sent, or declined. */
async function notifyOfferEvent(rec, kind, approverName, many) {
  const declined = rec && rec.offer && rec.offer.status === 'declined' ? rec.offer : null;
  const text = kind === 'declined'
    ? `\u274c *Offer declined* \u2014 ${rec.name || 'Applicant'} (${rec.role || 'role TBD'}, ${rec.office || 'office TBD'}) declined${declined && declined.declineReason ? `: ${declined.declineReason}` : ''}. ${approverName} can revise and re-send, or archive.`
    : kind === 'submitted'
    ? `\ud83d\udcdd *Offer submitted for approval* \u2014 ${rec.name || 'Applicant'} (${rec.role || 'role TBD'}, ${rec.office || 'office TBD'}) is awaiting ${many ? `review from ${approverName}` : `${approverName}'s review`}.`
    : `\ud83d\udce8 *Offer sent* \u2014 ${rec.name || 'Applicant'} (${rec.role || 'role TBD'}, ${rec.office || 'office TBD'}) approved by ${approverName} and sent to the candidate for signature.`;
  return notifyChat(text, kind === 'declined' ? 'Offer declined' : kind === 'submitted' ? 'Offer submitted for approval' : 'Offer approved and sent');
}

/* Pipeline-phase notice: a new applicant entering the pool, or moving stage (screening,
   interview, working interview, offer, hired) or being archived. Keeps the onboarding
   team posted at every phase, not just the offer steps \u2014 this mirrors the original
   design intent before the Chat ping narrowed to offer events only. Skipped when the
   write is itself an offer-flow transition (notifyOfferEvent already covers those,
   including the stage flip to "hired" that happens at approval) to avoid double-posting. */
/* is this save a move to an earlier step: nobody is told about one */
const STEP = ['review', 'call', '1_s', '1_f', 'wi_s', 'wi_h', 'offer', 'approve', 'sent', 'signed'];
const stepOf = (rec) => STEP.indexOf(atsAt(rec).replace(/^(ip|vi)_/, '1_'));
const wentBack = (rec, prevRec) => !!prevRec && !rec.rejected && stepOf(rec) < stepOf(prevRec);
const STAGE_LABEL = { applied: 'Applied', screening: 'Screening', interview: 'First round', working: 'Second round', offer: 'Offer', hired: 'Hired', rejected: 'Archived' };
async function notifyStageEvent(rec, prevRec) {
  if (!prevRec) {
    return notifyChat(`\ud83c\udf1f *New applicant* \u2014 ${rec.name || 'Applicant'} entered the pipeline for ${rec.role || 'role TBD'} (${rec.office || 'office TBD'}).`, 'New applicant');
  }
  if (rec.rejected && !prevRec.rejected) {
    return notifyChat(`\ud83d\udcc1 *Archived* \u2014 ${rec.name || 'Applicant'} (${rec.role || 'role TBD'}, ${rec.office || 'office TBD'}) was archived from ${STAGE_LABEL[rec.rejectedFrom] || rec.rejectedFrom || 'the pipeline'}.`, 'Applicant archived');
  }
  if (wentBack(rec, prevRec)) return undefined;
  if ((prevRec.stage || null) !== (rec.stage || null)) {
    const from = STAGE_LABEL[prevRec.stage] || prevRec.stage || '\u2014';
    const to = STAGE_LABEL[rec.stage] || rec.stage || '\u2014';
    return notifyChat(`\ud83d\udccc *${rec.name || 'Applicant'}* moved: ${from} \u2192 ${to} (${rec.role || 'role TBD'}, ${rec.office || 'office TBD'}).`, 'Applicant moved stage');
  }
}

/* the candidate's one-time page for reviewing and signing or declining the offer */
function offerLink(rec, req) {
  return `${siteOrigin(req)}/offersign.html?id=${encodeURIComponent(rec.id)}&token=${encodeURIComponent(rec.offer.signToken)}`;
}

/* Text the candidate the same link. The text never carries pay. It says the offer was also
   emailed, so it goes only when the email went. */
function textOfferToCandidate(rec, req, emailResult) {
  if (!(emailResult && (emailResult.sent || emailResult.recorded))) return { sent: false, reason: 'the offer email was not sent' };
  // the candidate's own answer on the sign-up page decides: a no sends nothing, a yes goes to the number they gave there
  const ask = rec.textAsk || {};
  if (ask.answer === 'no') return { sent: false, reason: 'not signed up for texts' };
  return outbound.sendText({ to: (ask.answer === 'yes' && ask.phone) || rec.phone, name: rec.name, why: 'Offer sent to the candidate', body: texts.offerReady({ position: rec.offer.role || rec.role || 'open', link: offerLink(rec, req) }) });
}

/* Email the candidate their offer letter, with a button to their own page to sign or decline it:
   no app login, no roster account, just the token. Best-effort like the Chat post; it never
   blocks the save if email isn't configured. approver: { name, jobTitle }. */
function emailOfferToCandidate(rec, req, approver) {
  if (!rec.email) return { sent: false, reason: 'applicant has no email on file' };
  return outbound.sendEmail({ to: rec.email, applicantId: rec.id, why: 'Offer sent to the candidate', ...offerEmail(rec, approver, offerLink(rec, req)), fromName: approver.name });
}

/* Pay is for HR and Accounting only (caps.payroll): the offer's pay and the working
   interview's rate. Everyone else receives records without them, and their saves keep
   whatever pay is stored. */
const PAY_FIELDS = [['offer', 'pay'], ['workingInterview', 'rate']];
/* what goes to someone without pay rights: no amount, only whether one is on file. mine: their own staff
   id, whose interview notes keep the pay they were told */
function withoutPay(rec, mine) {
  const out = { ...rec };
  if (Array.isArray(out.feedback)) out.feedback = out.feedback.map(f => {
    if (!f || !f.answers || !f.answers.pay || (mine && f.byId === mine)) return f;
    const { pay, ...answers } = f.answers;
    return { ...f, answers, payHeld: true };
  });
  PAY_FIELDS.forEach(([part, field]) => {
    if (out[part] && typeof out[part] === 'object') { const { [field]: pay, ...rest } = out[part]; out[part] = { ...rest, payOnFile: !!String(pay || '').trim() }; }
  });
  /* a letter with an amount typed into its wording: the amount is left out, and the wording is then not theirs to change */
  if (out.offer && letterSaysPay(out.offer.letter)) out.offer = { ...out.offer, letter: withoutAmounts(out.offer.letter), letterHeld: true };
  return out;
}
/* the on-file marker is for the screen only and never stored */
function withoutPayMarker(rec) {
  const out = { ...rec };
  PAY_FIELDS.forEach(([part]) => { if (out[part] && typeof out[part] === 'object' && 'payOnFile' in out[part]) { const { payOnFile, letterHeld, ...rest } = out[part]; out[part] = rest; } });
  if (out.offer && typeof out.offer === 'object' && 'letterHeld' in out.offer) { const { letterHeld, ...rest } = out.offer; out.offer = rest; }
  return out;
}
/* interview notes as they are kept: the pay someone else was told stays as it is stored */
function withNotes(rec, stored, { seesPay, mine }) {
  if (!Array.isArray(rec.feedback)) return rec;
  const had = (stored && Array.isArray(stored.feedback) && stored.feedback) || [];
  return { ...rec, feedback: rec.feedback.map(f => {
    if (!f || typeof f !== 'object' || (!f.answers && !f.payHeld)) return f;
    const { answers, payHeld, ...rest } = f, given = { ...(answers || {}) };
    if (!seesPay && f.byId !== mine) {
      const same = had.find(x => x && x.byId === f.byId && x.postedAt === f.postedAt && (x.round || 'ip') === (f.round || 'ip'));
      given.pay = ((same && same.answers) || {}).pay;
    }
    const kept = cleanAnswers(given);
    return kept ? { ...rest, answers: kept } : rest;
  }) };
}
function withStoredPay(rec, stored) {
  const out = withoutPayMarker(withoutPay(rec));
  if (rec.feedback) out.feedback = rec.feedback;   // interview notes are settled by withNotes
  PAY_FIELDS.forEach(([part, field]) => {
    const had = stored && stored[part] && typeof stored[part] === 'object' && field in stored[part];
    if (had && out[part] && typeof out[part] === 'object') out[part] = { ...out[part], [field]: stored[part][field] };
  });
  if (out.offer && typeof out.offer === 'object') {
    const held = stored && stored.offer && letterSaysPay(stored.offer.letter);
    out.offer = { ...out.offer, letter: (held ? stored.offer : rec.offer).letter };
  }
  return out;
}

/* A screening call: Riley rings whoever pressed Call, asks if they're ready, speaks to the
   applicant and connects the two (_shared/outbound.js placeJoinCall). The call has its own
   thread on the Messages page; the applicant keeps its id to show how far it got. */
async function screeningCall({ rec, coll, me, identity, number, log }) {
  const first = me.first || String(identity.email || '').split('@')[0];
  const threadId = 'call-screen-' + crypto.randomBytes(8).toString('hex');
  const placed = await outbound.placeJoinCall({ kind: 'screening', threadId, applicantId: rec.id, about: { name: rec.name || 'Applicant', email: rec.email || '' },
    employee: { number, first, name: nameOf(me) || first, email: identity.email },
    other: { number: rec.phone, name: rec.name, email: rec.email }, role: rec.role,
    why: 'Screening call: ' + (rec.name || 'Applicant') });
  if (!placed.placed) return { status: 409, body: { error: placed.reason || 'Not placed' } };
  rec = await interviews.dropCall(rec, log);   // one planned for later is not needed now
  const next = { ...rec, screening: { ...(rec.screening || {}), entryId: threadId, placedAt: Date.now(), by: nameOf(me) || first, connectedAt: null }, updatedBy: identity.email, updatedAt: new Date().toISOString() };
  const up = await cosmos({ verb: 'POST', resId: coll, path: `/${coll}/docs`, body: next, partitionKey: next.office, upsert: true });
  if (up.status !== 200 && up.status !== 201) throw new Error('applicant save failed: ' + up.status);
  return { status: 200, body: { ok: true, redirected: !!placed.redirected, screening: next.screening } };
}
/* A connected screening call is kept on the applicant, whether or not anyone was still
   watching the call. */
async function markScreened(rec, coll) {
  const next = { ...rec, screening: { ...rec.screening, connectedAt: Date.now() } };
  await cosmos({ verb: 'POST', resId: coll, path: `/${coll}/docs`, body: next, partitionKey: next.office, upsert: true });
  return next;
}
async function settleCalls(docs, coll) {
  const DAY = 86400000;
  return Promise.all(docs.map(async (d) => {
    const s = d.screening;
    if (!s || !s.entryId || s.connectedAt || Date.now() - (s.placedAt || 0) > 7 * DAY) return d;
    try {
      const e = await outbound.getEntry(s.entryId);
      return e && e.info && e.info.live && e.info.live.step === 'connected' ? await markScreened(d, coll) : d;
    } catch (err) { return d; }
  }));
}
/* stored files open through links that last an hour; the record keeps the plain address */
async function withFileLinks(rec) {
  if (!(rec.resumes || []).some(f => f.blobPath)) return rec;
  return { ...rec, resumes: await Promise.all(rec.resumes.map(async (f) => ({ ...f, url: (await blobs.readLink(blobs.RESUMES, rec.id, f.blobPath)) || f.url }))) };
}
/* the exclusion lists, looked at before the offer goes out: once a month at most, unless the name changed or
   a list couldn't be read. → { before, reviewed } */
async function exclusionBefore(rec, offices) {
  const was = rec.exclusion || {}, b = was.before, words = String(rec.name || '').trim().split(/\s+/);
  const first = rec.first || words[0] || '', last = rec.last || words.slice(1).join(' '), name = (first + ' ' + last).trim();
  if (b && b.name === name && b.at > Date.now() - 30 * 864e5 && ![b.fed, b.st].some(l => l.status === 'unreachable')) return was;
  const office = (offices || []).find(o => normLoc(o.name) === normLoc(rec.office)) || {};
  return { ...was, before: { name, ...(await exclusions.check({ first, last, npi: rec.npi || (rec.offer || {}).npi || '' }, office.state)) } };
}
/* what the letter says. Two offers with the same print are the same offer. */
function offerPrint(o) {
  if (!o) return '';
  const said = [o.role, o.employmentType, o.startDate, o.arrival, o.payType, o.pay, o.jobDescription, o.extra, o.managerEmail, (o.attachments || []).map(f => f.blobPath || f.name), ...(o.letter ? [o.letter] : [])];
  return crypto.createHash('sha1').update(JSON.stringify(said.map(v => v || ''))).digest('hex');
}
/* how far that call has got, and whether the two were connected */
async function screeningState(rec, coll) {
  const s = rec.screening || {};
  const entry = s.entryId ? await outbound.getEntry(s.entryId) : null;
  const info = (entry && entry.info) || {};
  const step = info.live ? info.live.step : '';
  if (step === 'connected' && !s.connectedAt) rec = await markScreened(rec, coll);
  return { step, note: info.callBack || null, screening: rec.screening || null };
}

/* The candidate's signing link is made only by approving. Every other save keeps the
   stored link while the offer stays sent, and never takes one from the browser. */
function withStoredLink(rec, stored) {
  if (!rec.offer || typeof rec.offer !== 'object') return rec;
  const { signToken, signTokenExpires, ...offer } = rec.offer;
  const so = stored && stored.offer;
  if (so && so.signToken && so.status === 'sent' && offer.status === 'sent') { offer.signToken = so.signToken; offer.signTokenExpires = so.signTokenExpires; }
  // the candidate's drawn signature is never sent to a browser, so a save keeps the stored one
  if (so && so.signatureImage && offer.status === 'signed') offer.signatureImage = so.signatureImage;
  if (so && so.sentByEmail) offer.sentByEmail = so.sentByEmail; else delete offer.sentByEmail;
  return { ...rec, offer };
}
/* Asking the candidate about texts (textAsk) is the server's: { pending } until they can be
   asked, then { key, askedAt } once the link is emailed, then their answer, saved by
   api/textsignup. A save from a browser never sets or changes it. */
function withStoredTextAsk(rec, stored) {
  const { textAsk: _fromBrowser, ...rest } = rec;
  return stored && stored.textAsk ? { ...rest, textAsk: stored.textAsk } : rest;
}
/* the key in the candidate's link stays out of what browsers receive */
function withoutTextKey(whole) {
  const pick = (whole.screening || {}).pick;   // and so does the one in the link for choosing an interview time
  const rec = pick ? { ...whole, screening: { ...whole.screening, pick: { host: pick.host } } } : whole;
  if (!rec.textAsk || !rec.textAsk.key) return rec;
  const { key, ...textAsk } = rec.textAsk;
  return { ...rec, textAsk };
}
/* The email that asks a new applicant whether they want texts, with their own link to the
   sign-up page. Their answer is theirs to give there; the email only asks. */
function emailTextQuestion(rec, req) {
  const link = `${siteOrigin(req)}/text-updates?id=${encodeURIComponent(rec.id)}&t=${encodeURIComponent(rec.textAsk.key)}`;
  const firstName = (rec.name || '').split(' ')[0] || 'there';
  const html = `
    <p>Hi ${firstName},</p>
    <p>Thank you for applying to Pure Dental.</p>
    <p>Would you like to receive updates on your application via text?</p>
    <p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#3f82b4;color:#fff;border-radius:6px;text-decoration:none;font-weight:600;">Yes or no, answer here</a></p>
    <p>Texts are optional. You do not have to sign up for them to apply.</p>
    <p>Pure Dental</p>`;
  return outbound.sendEmail({ to: rec.email, applicantId: rec.id, why: 'New applicant asked about texts', subject: 'Text updates on your Pure Dental application', html, fromName: 'Pure Dental' });
}
const LOCKED = ['sent', 'signed', 'declined'];
/* an earlier offer as a fresh draft: the letter without anything that happened to it */
const OFFER_HISTORY = ['status', 'submittedAt', 'submittedBy', 'approvedAt', 'approvedBy', 'sentAt', 'sentBy', 'sentByEmail', 'sentPrint', 'signedAt', 'signature', 'signatureImage',
  'signToken', 'signTokenExpires', 'declinedAt', 'declinedBy', 'declineReason', 'declineReasons', 'declineNote'];
function offerAsDraft(o) {
  if (!o) return null;
  const d = { ...o };
  OFFER_HISTORY.forEach(k => { delete d[k]; });
  return { ...d, status: 'draft', createdAt: Date.now() };
}
/* the drawn signature stays in the database and is left out of what browsers receive */
function withoutSignatureImage(rec) {
  if (!rec.offer || !rec.offer.signatureImage) return rec;
  const { signatureImage, ...offer } = rec.offer;
  return { ...rec, offer };
}

/* a record as a browser may have it: no pay without pay rights, no signing link, drawn signature or text key */
async function forBrowser(stored, seesPay, mine) {
  const out = withoutTextKey(withoutSignatureImage(seesPay ? stored : withoutPay(stored, mine)));
  if (out.offer && out.offer.signToken) out.offer = { ...out.offer, signToken: undefined, signTokenExpires: undefined };
  return withFileLinks(out);
}

module.exports = handler(['GET', 'POST'], async ({ context, req, body }) => {
  const c = await resolveCaller(req);
  requireApp(c, 'applicants');
  const { identity, me } = c;
  const viewAll = c.access.caps.viewAll;
  const seesPay = c.access.caps.payroll;
  if (!c.access.caps.recruiting) return { status: 403, body: { error: 'Not allowed to view applicants' } };
  const coll = collPath('applicants');
    const myLoc = normLoc(me.location);
    /* the applicants a team-level caller may see and save */
    const mine = interviews.ownApplicant(me, identity.email);

    /* ---------- READ ---------- */
    if (req.method === 'GET') {
      let docs;
      try { docs = (await listAll(coll)).map(strip); }
      catch (e) { throw new Error('applicants read failed: ' + e.message); }
      docs = docs.filter(d => !d.direct);   // added straight to onboarding: they never applied
      if (!viewAll) docs = docs.filter(mine);
      const about = req.query && req.query.messages;
      if (about) {
        const rec = docs.find(d => d.id === about);
        if (!rec) return { status: 404, body: { error: 'Applicant not found' } };
        logAudit({ subjectType: 'applicant', subjectId: rec.id, action: 'viewed', actorEmail: identity.email, detail: 'Viewed messages' });
        return { status: 200, body: { name: rec.name || '', entries: await messages.forApplicant(rec, { seesPay }) } };
      }
      docs = await settleCalls(docs, coll);
      if (!(req.query && req.query.call)) {
        try {
          for (const next of await interviews.answered(docs)) {
            const up = await cosmos({ verb: 'POST', resId: coll, path: `/${coll}/docs`, body: next, partitionKey: next.office, upsert: true });
            if (up.status === 200 || up.status === 201) docs = docs.map(d => (d.id === next.id && d.office === next.office ? next : d));
          }
        } catch (e) { context.log.warn('applicant replies not read', e); }
      }
      // Never hand the candidate's self-service sign token to anyone browsing the pipeline —
      // it's effectively a bearer credential for accepting/declining that one offer.
      docs = docs.map(d => d.offer && d.offer.signToken ? { ...d, offer: { ...d.offer, signToken: undefined, signTokenExpires: undefined } } : d);
      docs = docs.map(withoutSignatureImage).map(withoutTextKey);
      if (!seesPay) docs = docs.map(d => withoutPay(d, me.id));
      const one = req.query && req.query.call;
      if (one) {
        const rec = docs.find(d => d.id === one);
        if (!rec) return { status: 404, body: { error: 'Applicant not found' } };
        const full = (await listAll(coll)).map(strip).find(d => d.id === one && d.office === rec.office);
        return { status: 200, body: await screeningState(full, coll) };
      }
      // One audit entry per view request (not per record) — enough to answer "who looked
      // at the pool and when" without a write per row on every page load.
      logAudit({ subjectType: 'applicant', subjectId: 'pool', action: 'viewed', actorEmail: identity.email, detail: `Viewed ${docs.length} applicant record(s)` });
      return { status: 200, body: { applicants: await Promise.all(docs.map(withFileLinks)) } };
    }

    /* ---------- WRITE: upsert one applicant ---------- */
    if (body && body.action === 'checkRejected') {
      const people = (Array.isArray(body.people) ? body.people : []).slice(0, 60).map(p => p || {});
      const everyone = await listAll(coll);
      return { status: 200, body: { results: people.map(p => rejectedBefore(p, everyone, c.employees)) } };
    }
    if (body && body.action === 'exclReviewed') {
      if (!(offerApprover(c, identity.email).listed || c.access.flags.isAdmin || c.access.flags.isHR)) return { status: 403, body: { error: 'Only the offer approver, administrators and HR can do that' } };
      const rec = (await listAll(coll)).map(strip).find(d => d.id === body.id), key = body.list === 'st' ? 'st' : 'fed';
      const exclusion = rec && onboardingRules.exclReviewed(rec.exclusion, key, { byName: nameOf(me) || identity.email, note: body.note });
      if (!exclusion) return { status: rec ? 409 : 404, body: { error: rec ? 'There is no match to review' : 'Applicant not found' } };
      const stored = await interviews.save({ ...rec, exclusion, updatedBy: identity.email, updatedAt: new Date().toISOString() });
      broadcast(context, 'applicants-changed', { at: Date.now() });
      await logAudit({ subjectType: 'applicant', subjectId: rec.id, action: 'exclusionReviewed', actorEmail: identity.email });
      return { status: 200, body: { ok: true, applicant: await forBrowser(stored, seesPay) } };
    }
    const APPLICANT_ACTIONS = ['screeningCall', 'screeningSchedule', 'screeningDraft', 'screeningEmail', 'replyRead'];
    if (body && APPLICANT_ACTIONS.includes(body.action)) {
      const rec = (await listAll(coll)).map(strip).find(d => d.id === body.id && (viewAll || mine(d)));
      if (!rec) return { status: 404, body: { error: 'Applicant not found' } };
      const email = String(identity.email || '').toLowerCase(), sender = { name: nameOf(me) || identity.email, email };
      /* what goes back after one of these changes the record */
      const saved = async (next, detail) => {
        const stored = await interviews.save({ ...next, updatedBy: identity.email, updatedAt: new Date().toISOString() });
        broadcast(context, 'applicants-changed', { at: Date.now() });
        if (detail) await logAudit({ subjectType: 'applicant', subjectId: rec.id, action: 'edited', actorEmail: identity.email, detail });
        return forBrowser(stored, seesPay, me.id);
      };
      if (body.action === 'replyRead') {
        const read = String(rec.requestedByEmail || '').toLowerCase() === email ? interviews.readReplies(rec) : null;
        return { status: 200, body: { ok: true, ...(read ? { applicant: await saved(read) } : {}) } };
      }
      if (!interviews.callStands(rec)) return { status: 409, body: { error: 'They are not waiting to be screened' } };
      if (body.action === 'screeningCall') {
        const r = await screeningCall({ rec, coll, me, identity, number: body.number, log: context.log.warn });
        if (r.status === 200) broadcast(context, 'applicants-changed', { at: Date.now() });
        return r;
      }
      if (body.action === 'screeningSchedule') {
        let next;
        try { next = await interviews.planCall({ rec, me, email, day: body.day, time: body.time, number: body.number, threadId: 'call-screen-' + crypto.randomBytes(8).toString('hex'), origin: siteOrigin(req) }); }
        catch (e) { return { status: 409, body: { error: e.message } }; }
        return { status: 200, body: { ok: true, applicant: await saved(next, 'Screening call scheduled') } };
      }
      const booking = !!((await bookingPage.load(me.id)) || {}).link;   // the sender's own booking page: the applicant chooses a time on it
      if (body.action === 'screeningDraft') return { status: 200, body: { ok: true, booking, ...screener.draft(rec, sender, booking) } };
      const next = { ...rec };
      const screeningResult = await screener.send({ rec: next, sender, subject: body.subject, message: body.message, booking, origin: siteOrigin(req) });
      if (!screeningResult.sent) return { status: 409, body: { error: 'Not sent: ' + (screeningResult.reason || 'unknown') } };
      return { status: 200, body: { ok: true, applicant: await saved(await interviews.dropCall(next, context.log.warn), 'Screening email sent'), screeningResult } };
    }
    /* ---------- the Test mark, and what only a marked person may do: administrators ---------- */
    if (body && ['setTest', 'testBack', 'resetTest'].includes(body.action)) {
      if (!c.access.flags.isAdmin) return { status: 403, body: { error: 'Only an administrator can do that' } };
      const by = identity.email;
      if (body.action === 'setTest') {
        const done = await testPerson.setTest(context, { id: body.id, employeeId: body.employeeId }, body.on === true, by);
        broadcast(context, 'applicants-changed', { at: Date.now() });
        return done ? { status: 200, body: { ok: true, ...done, applicant: done.applicant && withoutTextKey(withoutSignatureImage(done.applicant)) } } : { status: 404, body: { error: 'Person not found' } };
      }
      const { rec, emp } = await testPerson.find({ id: body.id });
      if (!rec) return { status: 404, body: { error: 'Applicant not found' } };
      if (!rec.test) return { status: 409, body: { error: 'Only a person marked Test can do that' } };
      if (body.action === 'testBack' && !(rec.offer && rec.offer.status === 'signed')) return { status: 409, body: { error: 'There is no signed offer to step back from' } };
      const next = body.action === 'testBack' ? await testPerson.testBack(rec) : await testPerson.reset(context, rec, emp, by);
      broadcast(context, 'applicants-changed', { at: Date.now() });
      return { status: 200, body: { ok: true, applicant: withoutTextKey(withoutSignatureImage(next)) } };
    }
    if (body && body.action === 'delete') {
      if (!c.access.caps.deleteApplicants) return { status: 403, body: { error: 'Only an administrator, or someone with Delete on the Permissions page, can delete an applicant' } };
      const copies = (await listAll(coll)).map(strip).filter(d => d.id === body.id && !d.direct);
      if (!copies.length || !(viewAll || copies.every(mine))) return { status: 404, body: { error: 'Applicant not found' } };
      if (copies.some(d => d.employeeId || d.hirePending || d.stage === 'hired')) return { status: 409, body: { error: 'They were hired, so their record stays' } };
      for (const d of copies) {
        // a planned call and interviews come off the calendar first; a calendar that doesn't answer doesn't keep the record
        try { const plain = await interviews.dropCall(d, context.log.warn); await interviews.arrange({ rec: { ...plain, rejected: true }, stored: plain, staff: c.employees, offices: (c.support || {}).offices, log: context.log.warn }); }
        catch (e) { context.log.warn('the calendar of a deleted applicant was not cleared', e); }
        const dl = await cosmos({ verb: 'DELETE', resId: `${coll}/docs/${d.id}`, path: `/${coll}/docs/${d.id}`, partitionKey: d.office });
        if (![200, 204, 404].includes(dl.status)) throw new Error('applicant delete failed: ' + dl.status);
      }
      await blobs.removeAll(body.id, context.log.warn);
      await logAudit({ subjectType: 'applicant', subjectId: String(body.id), action: 'deleted', actorEmail: identity.email, detail: 'Applicant deleted' });
      broadcast(context, 'applicants-changed', { at: Date.now() });
      return { status: 200, body: { ok: true } };
    }
    let doc = body;
    if (!doc || typeof doc !== 'object' || !doc.id) {
      return { status: 400, body: { error: 'Body must be an applicant record with an id' } };
    }
    for (const part of ['offer', 'workingInterview']) {
      const v = doc[part];
      if (v != null && (typeof v !== 'object' || Array.isArray(v))) return { status: 400, body: { error: part + ' must be a record' } };
    }

    // One read of the prior record, reused below both to gate offer-status transitions and
    // to diff for the audit log — avoids re-listing the whole container twice per write.
    let prevRec = null;
    // Records are stored per office, so one id can exist at two offices after a move. The
    // copy at this save's office is the stored record; any other copy is removed below.
    let prevUnread = null, copies = [], everyone = [];
    try { everyone = await listAll(coll); copies = everyone.filter(d => d.id === doc.id); } catch (e) { prevUnread = e; }
    // without the stored record there is no stored pay, link or offer to keep, so no save goes through
    if (prevUnread) throw new Error('applicant read failed before a save: ' + prevUnread.message);
    prevRec = copies.find(d => d.office === doc.office) || copies[0] || null;
    // Team-level callers save applicants at their own office and the ones they submitted. A
    // brand-new person sent straight to the offer approver (the Submit a new hire form) may be
    // for any office. The sender on file is the server's to set, never the browser's.
    if (!viewAll) {
      const newHire = !prevRec && doc._offerAction === 'submit';
      const allowed = prevRec
        ? copies.every(mine) && (normLoc(doc.office) === myLoc || doc.office === prevRec.office)
        : (normLoc(doc.office) === myLoc || newHire);
      if (!allowed) return { status: 403, body: { error: 'Applicant is outside your office' } };
      const { requestedByEmail: _re, requestedByName: _rn, ...rest } = doc;
      doc = prevRec
        ? { ...rest, ...('requestedByEmail' in prevRec ? { requestedByEmail: prevRec.requestedByEmail } : {}), ...('requestedByName' in prevRec ? { requestedByName: prevRec.requestedByName } : {}) }
        : { ...rest, requestedByEmail: String(identity.email || '').toLowerCase(), ...(doc.requestedByName ? { requestedByName: doc.requestedByName } : {}) };
    }
    // someone rejected before, at any office, is not added again; Start Over on their own page is the way back
    if (!prevRec) {
      const before = rejectedBefore(doc, everyone, c.employees);
      if (before && before.match === 'rejected') {
        const on = before.at ? ' on ' + new Date(before.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }) : ' before';
        return { status: 409, body: { error: before.never ? `${doc.name || 'This person'} is on the Do Not Hire list` : `${doc.name || 'This person'} was rejected${on} and can’t be added again`, rejectedBefore: before } };
      }
    }
    // Someone who may not see pay cannot set or change it, with one case apart: a brand-new
    // person sent straight to the offer approver (the Submit a new hire form). The pay entered
    // there is kept for HR and is never shown back to the sender.
    const newHireSubmission = !prevRec && doc._offerAction === 'submit';
    // The second case: at the Offer step, whoever drafts the offer enters the pay while the offer
    // is still a draft. Once it waits for approval or has gone out, the pay on file stands.
    const typed = doc.offer && typeof doc.offer === 'object' ? String(doc.offer.pay || '').trim() : '';
    /* moved back to the offer step or earlier, an offer that had gone out is written again by whoever has them;
       a person marked Test can have theirs written again at any step until it is signed */
    const rewritten = !!prevRec && !(prevRec.employeeId || prevRec.hirePending) && (prevRec.test || stepOf(prevRec) <= STEP.indexOf('offer')) && !!doc.offer && !LOCKED.includes(doc.offer.status);
    const draftPay = !seesPay && !newHireSubmission && doc.stage === 'offer' && typed
      && (!prevRec || !prevRec.offer || prevRec.offer.status === 'draft' || rewritten) ? typed : '';
    if (!seesPay) doc = newHireSubmission ? withoutPayMarker(doc) : withStoredPay(doc, prevRec);
    if (draftPay) doc = { ...doc, offer: { ...doc.offer, pay: draftPay } };
    doc = withNotes(doc, prevRec, { seesPay, mine: me.id });
    doc = withStoredLink(doc, prevRec);
    if (doc.offer && typeof doc.offer === 'object') {
      const { letter, ...offer } = doc.offer, words = String(letter || '').trim().slice(0, 12000);
      doc = { ...doc, offer: words ? { ...offer, letter: words } : offer };
    }
    doc = withStoredTextAsk(doc, prevRec);

    // Both offer-flow transitions (submit-for-approval, approve-and-send) are tagged by the
    // client with _offerAction so we know to fire the matching Chat message. Approve is further
    // gated to the approver's identity, checked server-side; submit has no extra gate beyond
    // the normal recruiting-write check above. The tag itself is never persisted.
    const isApproveAction = doc._offerAction === 'approve';
    const isSubmitAction = doc._offerAction === 'submit';
    const isDeclineAction = doc._offerAction === 'declined';
    const approver = offerApprover(c, identity.email);
    const isTheApprover = approver.listed;
    if (isSubmitAction && !approver.emps.length) {
      return { status: 409, body: { error: 'No approver is set for this yet. An admin sets it on the Organization page.' } };
    }
    if (isApproveAction && !isTheApprover) {
      return { status: 403, body: { error: `Only ${approver.name} can approve and send an offer` } };
    }
    if (isApproveAction && !(doc.offer && String(doc.offer.pay || '').trim())) {
      return { status: 400, body: { error: 'Add the pay before the offer goes out' } };
    }
    if ((isApproveAction || isSubmitAction) && !(doc.offer && /^\d{4}-\d{2}-\d{2}$/.test(String(doc.offer.startDate || '')))) {
      return { status: 400, body: { error: 'Add the start date before the offer goes out' } };
    }
    if ((isApproveAction || isSubmitAction) && !doc.test && neverHire(doc, everyone.filter(a => a.id !== doc.id), c.employees)) {
      return { status: 409, body: { error: `${doc.name || 'This person'} is on the Do Not Hire list` } };
    }
    // Once an offer is sent, signed or declined, only the approver changes it. Anyone else's
    // save of the applicant (feedback, notes, stage) goes through with the stored offer kept.
    const storedOffer = (prevRec && prevRec.offer) || null;
    // reopening a rejected applicant starts them over, whoever reopens them: their stored offer
    // becomes an ordinary draft (the letter kept, everything that happened to it dropped), so a
    // new one starts filled in. Someone a signed offer already made an employee stays hired with it (below).
    const reopening = doc._offerAction === 'reopen' && !!(prevRec && prevRec.rejected) && !(prevRec.employeeId || prevRec.hirePending);
    if (reopening) doc = { ...doc, offer: offerAsDraft(storedOffer) };
    else if (storedOffer && LOCKED.includes(storedOffer.status) && !isTheApprover && !rewritten) doc = { ...doc, offer: storedOffer };
    if (doc.offer && doc.offer.status === 'sent' && (!storedOffer || storedOffer.status !== 'sent') && !isApproveAction) {
      return { status: 400, body: { error: 'An offer is sent by approving it' } };
    }
    // Any transition of offer.status beyond draft/pending is the approver's alone — enforced
    // against the stored record, not the client's tag: if the incoming doc's offer.status
    // differs from what's on file and moves into sent/signed, only the approver may write it.
    if (doc.offer && ['sent', 'signed', 'declined'].includes(doc.offer.status) && !isTheApprover) {
      const prevStatus = prevRec && prevRec.offer ? prevRec.offer.status : null;
      if (prevStatus !== doc.offer.status) {
        return { status: 403, body: { error: `Only ${approver.name} can send, sign or decline an offer` } };
      }
    }
    // working interview hours go to HR and Accounting once, when the day is marked sent
    const wi = doc.workingInterview || null;
    const hoursSentNow = !!wi && wi.status === 'sent' && !(prevRec && prevRec.workingInterview && prevRec.workingInterview.status === 'sent');
    if (hoursSentNow && !(wi.date && Number(wi.hours) > 0)) {
      return { status: 400, body: { error: 'Enter the day and the hours worked first' } };
    }
    const { _offerAction, _resend, _tellThem, goodbye: _gb, direct: _dr, hirePending: _hp, employeeId: _eid, ...clean } = withoutPayMarker(doc);
    // once the signature made an employee, the applicant stays hired: a save from a browser that hasn't seen the hire can't move it back
    if (prevRec && prevRec.stage === 'hired' && (prevRec.employeeId || prevRec.hirePending)) {
      clean.stage = 'hired';
      for (const k of ['rejected', 'rejectedAt', 'rejectedFrom']) { if (k in prevRec) clean[k] = prevRec[k]; else delete clean[k]; }
    }
    // the hire marker and the employee link are the server's: a browser never sets or clears them
    const signedNow = !!(doc.offer && doc.offer.status === 'signed') && !(storedOffer && storedOffer.status === 'signed');
    const hireMarks = { ...((prevRec && prevRec.employeeId) ? { employeeId: prevRec.employeeId } : {}),
      ...((signedNow || (prevRec && prevRec.hirePending)) ? { hirePending: true } : {}) };
    const rec = { ...clean, ...hireMarks, updatedBy: identity.email, updatedAt: new Date().toISOString() };
    if (Array.isArray(rec.resumes)) rec.resumes = rec.resumes.map(f => (f && f.blobPath && f.url ? { ...f, url: String(f.url).split('?')[0] } : f));
    /* told: which one-time news has gone out about this person. It is the server's. News already
       told once is not told again when someone is moved back and forward. An offer someone
       sends always goes to the candidate. */
    const told = { ...((prevRec && prevRec.told) || {}) };
    delete rec.told;
    if (prevRec && prevRec.test) rec.test = true; else delete rec.test;   // set only by the action above
    /* why they were rejected, and the email that told them (goodbye), which goes once until they start over */
    if (rec.rejected) rec.outcome = ['later', 'never'].includes(rec.outcome) ? rec.outcome : 'fit'; else delete rec.outcome;
    if (rec.rejected && prevRec && prevRec.goodbye) rec.goodbye = prevRec.goodbye;
    const tellThem = _tellThem === true && !!rec.rejected && rec.outcome !== 'never' && !rec.goodbye;
    if (reopening) Object.keys(told).forEach(k => delete told[k]);
    /* screening and the server's part of each round are the server's too; starting over leaves both behind */
    if (reopening) ['screening', 'interviews', 'workingInterview'].forEach(k => delete rec[k]);
    else {
      if (prevRec && prevRec.screening) rec.screening = { ...prevRec.screening, ...(rec.screening && rec.screening.note !== undefined ? { note: rec.screening.note, notedBy: rec.screening.notedBy, notedAt: rec.screening.notedAt } : {}) };
      else if (rec.screening) delete rec.screening;
      Object.assign(rec, interviews.keepOwned(rec, prevRec));
    }
    if (isApproveAction) { rec.at = 'sent'; rec.offer = { ...rec.offer, sentByEmail: String(identity.email || '').toLowerCase() }; }
    if (!prevRec || (rec.at || rec.stage) !== (prevRec.at || prevRec.stage)) rec.atSince = Date.now();
    else if (prevRec.atSince) rec.atSince = prevRec.atSince;
    /* when they were last moved back, kept until they move on: what is then waiting on someone returns to To Do quietly */
    delete rec.backAt;
    if (wentBack(rec, prevRec)) rec.backAt = Date.now();
    else if (prevRec && prevRec.backAt && stepOf(rec) === stepOf(prevRec)) rec.backAt = prevRec.backAt;
    rec.reached = atsReached(reopening ? null : prevRec, rec, Date.now());
    // Approve-and-send mints the candidate's one-time self-service token here, server-side
    // only — never accepted from the client — so the link mailed out always matches what's
    // actually stored. Valid 14 days; offersign.js clears it the moment it's used.
    const print = offerPrint(rec.offer);
    // the same letter sent again by moving back and forward: the candidate has it and its link still works
    const sameOffer = isApproveAction && !doc._resend && !!(storedOffer && storedOffer.status === 'sent' && storedOffer.signToken
      && storedOffer.sentPrint === print && storedOffer.signTokenExpires > Date.now());
    if (isApproveAction && rec.offer) {
      const link = sameOffer ? { signToken: storedOffer.signToken, signTokenExpires: storedOffer.signTokenExpires }
        : { signToken: crypto.randomBytes(24).toString('hex'), signTokenExpires: Date.now() + 14 * 24 * 60 * 60 * 1000 };
      rec.offer = { ...rec.offer, ...link, sentPrint: print };
    } else if (rec.offer && storedOffer && storedOffer.sentPrint) rec.offer = { ...rec.offer, sentPrint: storedOffer.sentPrint };
    // A new applicant is asked once, by email, whether they want texts. One who cannot be
    // asked yet (no email on file, or the text service has not approved the registration)
    // is marked pending and asked on a later save.
    const toAsk = !prevRec || !!(rec.textAsk && rec.textAsk.pending);
    let askByEmail = false;
    if (toAsk) {
      askByEmail = !!rec.email && !!siteOrigin(req) && await outbound.textingOpen();
      rec.textAsk = askByEmail ? { key: crypto.randomBytes(24).toString('hex'), askedAt: new Date().toISOString() } : { pending: true };
    }
    /* the exclusion lists are looked at before an offer goes out, and are the server's */
    delete rec.exclusion;
    if (prevRec && prevRec.exclusion) rec.exclusion = prevRec.exclusion;
    if (isSubmitAction || isApproveAction) rec.exclusion = await exclusionBefore(rec, (c.support || {}).offices);
    /* which messages this save sets off, marked before it is stored */
    const wasStatus = storedOffer ? storedOffer.status : null;
    const nowStatus = rec.offer ? rec.offer.status : null;
    const submitted = isSubmitAction && nowStatus === 'pending_approval' && (wasStatus !== 'pending_approval' || told.submit !== print);
    const declined = isDeclineAction && nowStatus === 'declined' && wasStatus !== 'declined';
    // sent back to whoever drafted it: the next submission is news to the approver again
    if (_offerAction === 'sendBack' && isTheApprover) delete told.submit;
    const stageKey = 'stage:' + (rec.rejected ? 'rejected' : rec.stage);
    const key = isApproveAction ? 'offer' : submitted ? 'submit' : declined ? 'decline'
      : (!prevRec || (rec.rejected && !prevRec.rejected) || (prevRec.stage !== rec.stage && !wentBack(rec, prevRec))) ? stageKey : '';
    /* an offer message repeats only when it is about the very same letter */
    const repeat = isApproveAction ? sameOffer : key === 'submit' || key === 'decline' ? told[key] === print : !!(key && told[key]);
    const hoursRepeat = !!told.hours;
    if (key) told[key] = key === 'submit' || key === 'decline' || key === 'offer' ? print : told[key] || Date.now();
    if (hoursSentNow) told.hours = told.hours || Date.now();
    rec.told = told;

    const up = await cosmos({ verb: 'POST', resId: coll, path: `/${coll}/docs`, body: rec, partitionKey: rec.office, upsert: true });
    if (up.status !== 200 && up.status !== 201) throw new Error('applicant save failed: ' + up.status);
    if (askByEmail) { try { await emailTextQuestion(rec, req); } catch (e) { context.log.warn('text question email failed', e); } }
    for (const old of copies.filter(d => d.office !== rec.office)) {
      const dl = await cosmos({ verb: 'DELETE', resId: `${coll}/docs/${old.id}`, path: `/${coll}/docs/${old.id}`, partitionKey: old.office });
      if (dl.status !== 200 && dl.status !== 204 && dl.status !== 404) context.log.warn('old applicant copy not removed', old.id, old.office, dl.status);
    }
    // a Chat post or notice about an offer step goes out only when the offer really took that step
    let notify, emailResult, textResult;
    if (isApproveAction) {
      if (!repeat) notify = await notifyOfferEvent(rec, 'approved', approver.actorName, false);
      if (!siteOrigin(req)) emailResult = textResult = { sent: false, reason: 'no site address' };   // the link would not open
      else {
        emailResult = await emailOfferToCandidate(rec, req, { name: approver.actorName, jobTitle: approver.actor && approver.actor.jobTitle });
        textResult = await textOfferToCandidate(rec, req, emailResult);
      }
    }
    else if (submitted) {
      if (!repeat) notify = await notifyOfferEvent(rec, 'submitted', approver.name, approver.many);
    }
    else if (repeat) notify = undefined;
    else if (declined) notify = await notifyOfferEvent(rec, 'declined', approver.actorName, false);
    else notify = await notifyStageEvent(rec, prevRec);

    /* the calendar, the interview emails and a planned call follow what was saved */
    let stored = strip(up.body), interviewResult;
    try {
      if ((stored.screening || {}).callAt && !interviews.callStands(stored)) stored = await interviews.save(await interviews.dropCall(stored, context.log.warn));
      const done = await interviews.arrange({ rec: stored, stored: prevRec && strip(prevRec), staff: c.employees, offices: (c.support || {}).offices, origin: siteOrigin(req), log: context.log.warn });
      interviewResult = done.result;
      if (done.changed) stored = await interviews.save(done.rec);
    } catch (e) { context.log.error('interview not arranged', e); interviewResult = { sent: false, reason: 'error' }; }

    let rejectResult;
    if (tellThem) {
      rejectResult = rec.email ? await outbound.sendEmail({ to: rec.email, toName: rec.name, applicantId: rec.id, why: 'Applicant told they are not moving forward', ...rejectionEmail(rec), fromName: 'Pure Dental' }) : { sent: false, reason: 'no email on file' };
      if (rejectResult.sent) stored = await interviews.save({ ...stored, goodbye: { at: Date.now(), ...(rejectResult.redirected ? { test: true } : {}) } });
    }

    /* the bell: what happened, to whom it concerns */
    const news = { by: { email: identity.email, name: nameOf(me) }, c };
    if (isApproveAction && !repeat) await offerNews(context, rec, 'sent', news);
    if (declined && !repeat) await offerNews(context, rec, 'declined', news);
    if (signedNow) await offerNews(context, rec, 'signed', news);
    const hoursNotice = !hoursSentNow ? undefined : hoursRepeat ? { sent: 0, repeat: true } : { sent: await hoursNews(context, rec, news) };
    broadcast(context, 'applicants-changed', { at: Date.now() });

    // Audit trail: one entry per write, picking the most specific thing that changed.
    // Never includes the applicant's name — subjectId (the record id) is the only
    // reference, so this stays meaningful after the record is hard-deleted at 3 years.
    if (!prevRec) {
      await logAudit({ subjectType: 'applicant', subjectId: rec.id, action: 'created', actorEmail: identity.email, detail: 'Applicant record created' });
    } else if (rec.rejected && !prevRec.rejected) {
      await logAudit({ subjectType: 'applicant', subjectId: rec.id, action: 'rejected', actorEmail: identity.email, detail: 'Rejected from stage: ' + (rec.rejectedFrom || prevRec.stage || 'unknown') });
    } else if ((prevRec.stage || null) !== (rec.stage || null)) {
      await logAudit({ subjectType: 'applicant', subjectId: rec.id, action: 'statusChanged', actorEmail: identity.email, detail: (prevRec.stage || '?') + ' -> ' + (rec.stage || '?') });
    } else {
      await logAudit({ subjectType: 'applicant', subjectId: rec.id, action: 'edited', actorEmail: identity.email, detail: 'Record updated' });
    }

    // a signed offer with no employee yet: create the employee (also the retry after a failure)
    if (stored.hirePending && !stored.employeeId) stored = await hireSigned(context, stored, identity.email);
    return { status: 200, body: { ok: true, applicant: await forBrowser(stored, seesPay, me.id), ...(rejectResult ? { rejectResult: { sent: !!rejectResult.sent, recorded: !!rejectResult.recorded, redirected: !!rejectResult.redirected, reason: rejectResult.reason || '' } } : {}), notify, emailResult, textResult, hoursNotice, interviewResult } };
});
