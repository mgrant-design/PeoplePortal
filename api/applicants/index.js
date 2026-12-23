/* api/applicants/index.js — read & write the hiring pipeline (Cosmos `applicants` container).
   GET  /api/applicants  → { applicants: [...] } — scoped to what the caller may see.
   GET  /api/applicants?messages=ID → { name, entries }: what the portal sent that applicant and
        what they answered, for anyone who may see the applicant.
   POST /api/applicants  → upsert ONE applicant record (body = the record). Returns { ok, applicant }.

   The record IS the applicant (parsed name/contact/address, résumé text, stage, feedback,
   notes, offer, working-interview, and a `resumes` list of pointers to PDFs held in Blob
   Storage — see api/resumeupload). Container partition key: /office.

   Admins, HR, leadership and managers can open it. Managers see and write only their own office. */

const crypto = require('crypto');
const { handler, resolveCaller, accessFor, requireApp } = require('../_shared/caller');
const { dayLabel } = require('../_shared/approvals-text');
const { normLoc, isActive } = require('../_shared/access-rules');
const { cosmos, listAll, strip, collPath } = require('../_shared/cosmos');
const { logAudit } = require('../_shared/audit');
const outbound = require('../_shared/outbound');
const texts = require('../_shared/texts');
const { siteOrigin } = texts;
const { writeNotice } = require('../_shared/notices');
const { hireSigned } = require('../_shared/hire');
const blobs = require('../_shared/blobs');
const testPerson = require('../_shared/testperson');
const screener = require('../_shared/screening-email');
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
async function notifyChat(text, why, test) {
  const r = await outbound.postChat('hiring', text, { why, test });
  return { gchat: !!r.posted, simulated: false, errors: r.error ? [r.error] : [], ...(r.skipped ? { skipped: r.skipped } : {}), ...(r.redirected ? { redirected: true } : {}), ...(r.recorded ? { recorded: true } : {}) };
}

/* Offer-step notice: submitted for approval, approved & sent, or declined. */
async function notifyOfferEvent(rec, kind, approverName, many, test) {
  const declined = rec && rec.offer && rec.offer.status === 'declined' ? rec.offer : null;
  const text = kind === 'declined'
    ? `\u274c *Offer declined* \u2014 ${rec.name || 'Applicant'} (${rec.role || 'role TBD'}, ${rec.office || 'office TBD'}) declined${declined && declined.declineReason ? `: ${declined.declineReason}` : ''}. ${approverName} can revise and re-send, or archive.`
    : kind === 'submitted'
    ? `\ud83d\udcdd *Offer submitted for approval* \u2014 ${rec.name || 'Applicant'} (${rec.role || 'role TBD'}, ${rec.office || 'office TBD'}) is awaiting ${many ? `review from ${approverName}` : `${approverName}'s review`}.`
    : `\ud83d\udce8 *Offer sent* \u2014 ${rec.name || 'Applicant'} (${rec.role || 'role TBD'}, ${rec.office || 'office TBD'}) approved by ${approverName} and sent to the candidate for signature.`;
  return notifyChat(text, kind === 'declined' ? 'Offer declined' : kind === 'submitted' ? 'Offer submitted for approval' : 'Offer approved and sent', test);
}

/* Pipeline-phase notice: a new applicant entering the pool, or moving stage (screening,
   interview, working interview, offer, hired) or being archived. Keeps the onboarding
   team posted at every phase, not just the offer steps \u2014 this mirrors the original
   design intent before the Chat ping narrowed to offer events only. Skipped when the
   write is itself an offer-flow transition (notifyOfferEvent already covers those,
   including the stage flip to "hired" that happens at approval) to avoid double-posting. */
const STAGE_LABEL = { applied: 'Applied', screening: 'Screening', interview: 'First round', working: 'Second round', offer: 'Offer', hired: 'Hired', rejected: 'Archived' };
async function notifyStageEvent(rec, prevRec, test) {
  if (!prevRec) {
    return notifyChat(`\ud83c\udf1f *New applicant* \u2014 ${rec.name || 'Applicant'} entered the pipeline for ${rec.role || 'role TBD'} (${rec.office || 'office TBD'}).`, 'New applicant');
  }
  if (rec.rejected && !prevRec.rejected) {
    return notifyChat(`\ud83d\udcc1 *Archived* \u2014 ${rec.name || 'Applicant'} (${rec.role || 'role TBD'}, ${rec.office || 'office TBD'}) was archived from ${STAGE_LABEL[rec.rejectedFrom] || rec.rejectedFrom || 'the pipeline'}.`, 'Applicant archived');
  }
  if ((prevRec.stage || null) !== (rec.stage || null)) {
    const from = STAGE_LABEL[prevRec.stage] || prevRec.stage || '\u2014';
    const to = STAGE_LABEL[rec.stage] || rec.stage || '\u2014';
    return notifyChat(`\ud83d\udccc *${rec.name || 'Applicant'}* moved: ${from} \u2192 ${to} (${rec.role || 'role TBD'}, ${rec.office || 'office TBD'}).`, 'Applicant moved stage', test);
  }
}

/* the candidate's one-time page for reviewing and signing or declining the offer */
function offerLink(rec, req) {
  return `${siteOrigin(req)}/offersign.html?id=${encodeURIComponent(rec.id)}&token=${encodeURIComponent(rec.offer.signToken)}`;
}

/* Text the candidate the same link. The text never carries pay. It says the offer was also
   emailed, so it goes only when the email went. */
function textOfferToCandidate(rec, req, emailResult, test) {
  if (!(emailResult && (emailResult.sent || emailResult.recorded))) return { sent: false, reason: 'the offer email was not sent' };
  // the candidate's own answer on the sign-up page decides: a no sends nothing, a yes goes to the number they gave there
  const ask = rec.textAsk || {};
  if (ask.answer === 'no') return { sent: false, reason: 'not signed up for texts' };
  return outbound.sendText({ to: (ask.answer === 'yes' && ask.phone) || rec.phone, name: rec.name, why: 'Offer sent to the candidate', test, body: texts.offerReady({ position: rec.offer.role || rec.role || 'open', link: offerLink(rec, req) }) });
}

/* Email the candidate a one-time link to review and sign/decline the offer themselves —
   no app login, no roster account, just the token. Fires once per approve-and-send;
   best-effort like the Chat webhook, never blocks the save if email isn't configured. */
async function emailOfferToCandidate(rec, req, approver, test) {
  if (!rec.email) return { sent: false, reason: 'applicant has no email on file' };
  const link = offerLink(rec, req);
  const firstName = (rec.name || '').split(' ')[0] || 'there';
  // The letter itself carries pay (that's its job); this notice email does not, matching
  // the "pay stays in the offer letter, nowhere else" rule.
  const atOffice = rec.office && !/remote/i.test(rec.office) ? ` at our ${rec.office} office` : '';
  const html = `
    <p>Hi ${firstName},</p>
    <p>Congratulations — Pure Dental would like to offer you the <b>${rec.offer.role || rec.role || 'position'}</b> role${atOffice}.</p>
    <p>Please review the full offer and let us know your decision here:</p>
    <p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#3f82b4;color:#fff;border-radius:6px;text-decoration:none;font-weight:600;">Review &amp; respond to your offer</a></p>
    <p>This link is unique to you — please don't forward it. If you have questions, just reply to this email.</p>
    <p>Welcome to the team,<br>${approver.name}<br>Pure Dental</p>`;
  // CC the manager who requested this hire, so they see the offer go out without being
  // on the candidate-facing thread's reply-all by default.
  const cc = rec.requestedByEmail && rec.requestedByEmail !== approver.email ? rec.requestedByEmail : undefined;
  return outbound.sendEmail({ to: rec.email, cc, test, applicantId: rec.id, why: 'Offer sent to the candidate', subject: `Your offer from Pure Dental — ${rec.offer.role || rec.role || ''}`, html, fromName: approver.name });
}

/* Pay is for HR and Accounting only (caps.payroll): the offer's pay and the working
   interview's rate. Everyone else receives records without them, and their saves keep
   whatever pay is stored. */
const PAY_FIELDS = [['offer', 'pay'], ['workingInterview', 'rate']];
/* what goes to someone without pay rights: no amount, only whether one is on file */
function withoutPay(rec) {
  const out = { ...rec };
  PAY_FIELDS.forEach(([part, field]) => {
    if (out[part] && typeof out[part] === 'object') { const { [field]: pay, ...rest } = out[part]; out[part] = { ...rest, payOnFile: !!String(pay || '').trim() }; }
  });
  return out;
}
/* the on-file marker is for the screen only and never stored */
function withoutPayMarker(rec) {
  const out = { ...rec };
  PAY_FIELDS.forEach(([part]) => { if (out[part] && typeof out[part] === 'object' && 'payOnFile' in out[part]) { const { payOnFile, ...rest } = out[part]; out[part] = rest; } });
  return out;
}
function withStoredPay(rec, stored) {
  const out = withoutPayMarker(withoutPay(rec));
  PAY_FIELDS.forEach(([part, field]) => {
    const had = stored && stored[part] && typeof stored[part] === 'object' && field in stored[part];
    if (had && out[part] && typeof out[part] === 'object') out[part] = { ...out[part], [field]: stored[part][field] };
  });
  return out;
}

/* A screening call: Riley rings whoever pressed Call, asks if they're ready, speaks to the
   applicant and connects the two (_shared/outbound.js placeJoinCall). The call has its own
   thread on the Messages page; the applicant keeps its id to show how far it got. */
async function screeningCall({ rec, coll, me, identity, number }) {
  const first = me.first || String(identity.email || '').split('@')[0];
  const threadId = 'call-screen-' + crypto.randomBytes(8).toString('hex');
  const placed = await outbound.placeJoinCall({ kind: 'screening', threadId, applicantId: rec.id, about: { name: rec.name || 'Applicant' },
    employee: { number, first, name: nameOf(me) || first, email: identity.email },
    other: { number: rec.phone, name: rec.name, email: rec.email }, role: rec.role,
    why: 'Screening call: ' + (rec.name || 'Applicant') });
  if (!placed.placed) return { status: 409, body: { error: placed.reason || 'Not placed' } };
  const next = { ...rec, screening: { ...(rec.screening || {}), entryId: threadId, placedAt: Date.now(), by: nameOf(me) || first, connectedAt: null }, updatedBy: identity.email, updatedAt: new Date().toISOString() };
  const up = await cosmos({ verb: 'POST', resId: coll, path: `/${coll}/docs`, body: next, partitionKey: next.office, upsert: true });
  if (up.status !== 200 && up.status !== 201) throw new Error('applicant save failed: ' + up.status);
  return { status: 200, body: { ok: true, redirected: !!placed.redirected, screening: next.screening } };
}
/* A connected screening call is kept on the applicant and moves them to the note, whether or
   not anyone was still watching the call. */
async function markScreened(rec, coll) {
  const next = { ...rec, screening: { ...rec.screening, connectedAt: Date.now() }, ...(rec.at === 'call' ? { at: 'note', atSince: Date.now() } : {}) };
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
/* what the letter says. Two offers with the same print are the same offer. */
function offerPrint(o) {
  if (!o) return '';
  const said = [o.role, o.employmentType, o.startDate, o.arrival, o.payType, o.pay, o.jobDescription, o.extra, o.managerEmail, (o.attachments || []).map(f => f.blobPath || f.name)];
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

/* Interviewers (and the manager, for the second round) are told in the portal when a round is
   scheduled, and again when the day, time or people change. */
const ROUNDS = { ip: 'First Round · In Person', vi: 'First Round · Virtual', wi: 'Second Round' };
function roundOf(rec, r) {
  const v = r === 'wi' ? rec.workingInterview : rec.interviews && rec.interviews[r];
  if (!v || !v.sentAt || !(v.interviewers || []).length) return null;
  const day = v.day || v.date;
  return { day, time: v.time, interviewers: v.interviewers, print: JSON.stringify([day, v.time, v.interviewers]) };
}
async function tellInterviewers(context, rec, told, c, identity) {
  for (const r of Object.keys(ROUNDS)) {
    const now = roundOf(rec, r);
    if (!now || told['schedule:' + r] === now.print) continue;
    for (const email of now.interviewers) {
      const who = c.employees.find(e => isActive(e) && String(e.workEmail || '').toLowerCase() === String(email).toLowerCase());
      if (!who) continue;
      try {
        await writeNotice(context, { to: who.workEmail.toLowerCase(), from: { email: identity.email, name: nameOf(c.me) }, recipient: who,
          title: ROUNDS[r] + ' · ' + (rec.name || 'Applicant'), body: [dayLabel(now.day), now.time, rec.office].filter(Boolean).join(' · '),
          deepLink: { view: 'applicants', applicantId: rec.id }, why: 'Interview scheduled' });
      } catch (e) { context.log.warn('interview notice failed', e); }
    }
  }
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
function withoutTextKey(rec) {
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
const OFFER_HISTORY = ['status', 'submittedAt', 'submittedBy', 'approvedAt', 'approvedBy', 'sentAt', 'sentBy', 'signedAt', 'signature', 'signatureImage',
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

module.exports = handler(['GET', 'POST'], async ({ context, req, body }) => {
  const c = await resolveCaller(req);
  requireApp(c, 'applicants');
  const { identity, me } = c;
  const viewAll = c.access.caps.viewAll;
  const seesPay = c.access.caps.payroll;
  if (!c.access.caps.recruiting) return { status: 403, body: { error: 'Not allowed to view applicants' } };
  const coll = collPath('applicants');
    const myLoc = normLoc(me.location);
    /* an applicant a team-level caller may see and save: one at their office, or one they submitted */
    const mine = (d) => normLoc(d.office) === myLoc || String(d.requestedByEmail || '').toLowerCase() === String(identity.email || '').toLowerCase();

    /* ---------- READ ---------- */
    if (req.method === 'GET') {
      let docs;
      try { docs = (await listAll(coll)).map(strip); }
      catch (e) { throw new Error('applicants read failed: ' + e.message); }
      if (!viewAll) docs = docs.filter(mine);
      const about = req.query && req.query.messages;
      if (about) {
        const rec = docs.find(d => d.id === about);
        if (!rec) return { status: 404, body: { error: 'Applicant not found' } };
        logAudit({ subjectType: 'applicant', subjectId: rec.id, action: 'viewed', actorEmail: identity.email, detail: 'Viewed messages' });
        return { status: 200, body: { name: rec.name || '', entries: await messages.forApplicant(rec) } };
      }
      docs = await settleCalls(docs, coll);
      if (!(req.query && req.query.call)) {
        try {
          for (const next of await screener.answered(docs)) {
            const up = await cosmos({ verb: 'POST', resId: coll, path: `/${coll}/docs`, body: next, partitionKey: next.office, upsert: true });
            if (up.status === 200 || up.status === 201) docs = docs.map(d => (d.id === next.id && d.office === next.office ? next : d));
          }
        } catch (e) { context.log.warn('applicant replies not read', e); }
      }
      // Never hand the candidate's self-service sign token to anyone browsing the pipeline —
      // it's effectively a bearer credential for accepting/declining that one offer.
      docs = docs.map(d => d.offer && d.offer.signToken ? { ...d, offer: { ...d.offer, signToken: undefined, signTokenExpires: undefined } } : d);
      docs = docs.map(withoutSignatureImage).map(withoutTextKey);
      if (!seesPay) docs = docs.map(withoutPay);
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
    if (body && body.action === 'screeningCall') {
      const rec = (await listAll(coll)).map(strip).find(d => d.id === body.id && (viewAll || mine(d)));
      if (!rec) return { status: 404, body: { error: 'Applicant not found' } };
      return screeningCall({ rec, coll, me, identity, number: body.number });
    }
    /* ---------- the screening email: its draft, and Send from the pop-up ---------- */
    if (body && (body.action === 'screeningDraft' || body.action === 'screeningEmail')) {
      const rec = (await listAll(coll)).map(strip).find(d => d.id === body.id && (viewAll || mine(d)));
      if (!rec) return { status: 404, body: { error: 'Applicant not found' } };
      if (!screener.isRemote(rec) || rec.rejected) return { status: 409, body: { error: 'The screening email is for remote applicants still in play' } };
      const sender = { name: nameOf(me) || identity.email, email: String(identity.email || '').toLowerCase() };
      if (body.action === 'screeningDraft') return { status: 200, body: { ok: true, ...screener.draft(rec, sender) } };
      const told = { ...(rec.told || {}) };
      const next = { ...rec };
      const screeningResult = await screener.send({ rec: next, told, sender, subject: body.subject, message: body.message });
      let stored = rec;
      if (screeningResult.sent) {
        next.told = told;
        if (next.at !== rec.at) next.atSince = Date.now();
        next.updatedBy = identity.email; next.updatedAt = new Date().toISOString();
        const up = await cosmos({ verb: 'POST', resId: coll, path: `/${coll}/docs`, body: next, partitionKey: next.office, upsert: true });
        if (up.status !== 200 && up.status !== 201) throw new Error('applicant save failed: ' + up.status);
        stored = strip(up.body);
        await logAudit({ subjectType: 'applicant', subjectId: rec.id, action: 'edited', actorEmail: identity.email, detail: 'Screening email sent' });
      }
      const out = withoutTextKey(withoutSignatureImage(seesPay ? stored : withoutPay(stored)));
      if (out.offer && out.offer.signToken) out.offer = { ...out.offer, signToken: undefined, signTokenExpires: undefined };
      return { status: 200, body: { ok: true, applicant: await withFileLinks(out), screeningResult } };
    }
    /* ---------- the Test mark, and what only a marked person may do: administrators ---------- */
    if (body && ['setTest', 'testBack', 'resetTest'].includes(body.action)) {
      if (!c.access.flags.isAdmin) return { status: 403, body: { error: 'Only an administrator can do that' } };
      const by = identity.email;
      if (body.action === 'setTest') {
        const done = await testPerson.setTest(context, { id: body.id, employeeId: body.employeeId }, body.on === true, by);
        return done ? { status: 200, body: { ok: true, ...done, applicant: done.applicant && withoutTextKey(withoutSignatureImage(done.applicant)) } } : { status: 404, body: { error: 'Person not found' } };
      }
      const { rec, emp } = await testPerson.find({ id: body.id });
      if (!rec) return { status: 404, body: { error: 'Applicant not found' } };
      if (!rec.test) return { status: 409, body: { error: 'Only a person marked Test can do that' } };
      if (body.action === 'testBack' && !(rec.offer && rec.offer.status === 'signed')) return { status: 409, body: { error: 'There is no signed offer to step back from' } };
      const next = body.action === 'testBack' ? await testPerson.testBack(rec) : await testPerson.reset(context, rec, emp, by);
      return { status: 200, body: { ok: true, applicant: withoutTextKey(withoutSignatureImage(next)) } };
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
    let prevUnread = null, copies = [];
    try { copies = (await listAll(coll)).filter(d => d.id === doc.id); } catch (e) { prevUnread = e; }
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
    // Someone who may not see pay cannot set or change it, with one case apart: a brand-new
    // person sent straight to the offer approver (the Submit a new hire form). The pay entered
    // there is kept for HR and is never shown back to the sender.
    const newHireSubmission = !prevRec && doc._offerAction === 'submit';
    // The second case: at the Offer step, whoever drafts the offer enters the pay while the offer
    // is still a draft. Once it waits for approval or has gone out, the pay on file stands.
    const typed = doc.offer && typeof doc.offer === 'object' ? String(doc.offer.pay || '').trim() : '';
    const draftPay = !seesPay && !newHireSubmission && doc.stage === 'offer' && typed
      && (!prevRec || !prevRec.offer || prevRec.offer.status === 'draft') ? typed : '';
    if (!seesPay) doc = newHireSubmission ? withoutPayMarker(doc) : withStoredPay(doc, prevRec);
    if (draftPay) doc = { ...doc, offer: { ...doc.offer, pay: draftPay } };
    doc = withStoredLink(doc, prevRec);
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
    // Once an offer is sent, signed or declined, only the approver changes it. Anyone else's
    // save of the applicant (feedback, notes, stage) goes through with the stored offer kept.
    const storedOffer = (prevRec && prevRec.offer) || null;
    // reopening a rejected applicant starts them over, whoever reopens them: their stored offer
    // becomes an ordinary draft (the letter kept, everything that happened to it dropped), so a
    // new one starts filled in. Someone a signed offer already made an employee stays hired with it (below).
    const reopening = doc._offerAction === 'reopen' && !!(prevRec && prevRec.rejected) && !(prevRec.employeeId || prevRec.hirePending);
    if (reopening) doc = { ...doc, offer: offerAsDraft(storedOffer) };
    else if (storedOffer && LOCKED.includes(storedOffer.status) && !isTheApprover) doc = { ...doc, offer: storedOffer };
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
    const { _offerAction, _resend, hirePending: _hp, employeeId: _eid, ...clean } = withoutPayMarker(doc);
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
    /* told: which one-time messages have gone out for this person. It is the server's. A message
       already sent once goes to the test destinations the next time (someone moved back and
       forward again), never to the real recipient. */
    const told = { ...((prevRec && prevRec.told) || {}) };
    delete rec.told;
    if (prevRec && prevRec.test) rec.test = true; else delete rec.test;   // set only by the action above
    if (reopening) Object.keys(told).forEach(k => delete told[k]);
    /* screening is the server's too (the call action above) */
    if (prevRec && prevRec.screening) rec.screening = { ...prevRec.screening, ...(rec.screening && rec.screening.note !== undefined ? { note: rec.screening.note, notedBy: rec.screening.notedBy, notedAt: rec.screening.notedAt } : {}) };
    if (isApproveAction) rec.at = 'sent';
    // marking the résumé reviewed sends a remote applicant the screening email, unless the portal is set to wait for Send
    let screeningResult;
    const wasNew = !!prevRec && (prevRec.at ? prevRec.at === 'review' : (prevRec.stage || 'applied') === 'applied');
    if (wasNew && rec.at === 'call' && !rec.rejected && screener.isRemote(rec) && screener.sendMode(c) === 'auto') {
      screeningResult = await screener.send({ rec, told, sender: { name: nameOf(me) || identity.email, email: String(identity.email || '').toLowerCase() } });
    }
    if (!prevRec || (rec.at || rec.stage) !== (prevRec.at || prevRec.stage)) rec.atSince = Date.now();
    else if (prevRec.atSince) rec.atSince = prevRec.atSince;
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
      rec.offer = { ...rec.offer, ...link, sentPrint: print, testOnly: sameOffer };   // testOnly shows as Sent · Test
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
    /* which messages this save sets off, marked before it is stored */
    const wasStatus = storedOffer ? storedOffer.status : null;
    const nowStatus = rec.offer ? rec.offer.status : null;
    const submitted = isSubmitAction && nowStatus === 'pending_approval' && (wasStatus !== 'pending_approval' || told.submit !== print);
    const declined = isDeclineAction && nowStatus === 'declined' && wasStatus !== 'declined';
    // sent back to whoever drafted it: the next submission is news to the approver again
    if (_offerAction === 'sendBack' && isTheApprover) delete told.submit;
    const stageKey = 'stage:' + (rec.rejected ? 'rejected' : rec.stage);
    const key = isApproveAction ? 'offer' : submitted ? 'submit' : declined ? 'decline'
      : (!prevRec || (rec.rejected && !prevRec.rejected) || prevRec.stage !== rec.stage) ? stageKey : '';
    /* an offer message repeats only when it is about the very same letter */
    const repeat = isApproveAction ? sameOffer : key === 'submit' || key === 'decline' ? told[key] === print : !!(key && told[key]);
    const hoursRepeat = !!told.hours;
    if (key) told[key] = key === 'submit' || key === 'decline' || key === 'offer' ? print : told[key] || Date.now();
    if (hoursSentNow) told.hours = told.hours || Date.now();
    const toldBefore = { ...((prevRec && prevRec.told) || {}) };
    for (const r of Object.keys(ROUNDS)) { const v = roundOf(rec, r); if (v) told['schedule:' + r] = v.print; }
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
      notify = await notifyOfferEvent(rec, 'approved', approver.actorName, false, repeat);
      if (!siteOrigin(req)) emailResult = textResult = { sent: false, reason: 'no site address' };   // the link would not open
      else {
        emailResult = await emailOfferToCandidate(rec, req, { name: approver.actorName, email: String(identity.email || '').toLowerCase() }, repeat);
        textResult = await textOfferToCandidate(rec, req, emailResult, repeat);
      }
    }
    else if (submitted) {
      notify = await notifyOfferEvent(rec, 'submitted', approver.name, approver.many, repeat);
      // every approver is told in the portal (except the one who just submitted it); a
      // notice failure never fails the submission
      for (const who of repeat ? [] : approver.emps.filter(e => (e.workEmail || '').toLowerCase() !== String(identity.email || '').toLowerCase())) {
        try {
          await writeNotice(context, { to: (who.workEmail || '').toLowerCase(), from: { email: identity.email, name: nameOf(me) }, recipient: who,
            title: 'Job offer · ' + (rec.name || 'Applicant'),
            body: [(rec.offer && rec.offer.role) || rec.role, rec.office].filter(Boolean).join(' · '),
            deepLink: { view: 'applicants', applicantId: rec.id }, why: 'Offer submitted for approval' });
        } catch (e) { context.log.warn('offer notice failed', e); }
      }
    }
    else if (declined) notify = await notifyOfferEvent(rec, 'declined', approver.actorName, false, repeat);
    else notify = await notifyStageEvent(rec, prevRec, repeat);

    await tellInterviewers(context, rec, toldBefore, c, identity);

    let hoursNotice;
    if (hoursSentNow && hoursRepeat) hoursNotice = { sent: 0, repeat: true };
    else if (hoursSentNow) {
      const hours = Number(wi.hours);
      const to = c.employees.filter(e => isActive(e) && e.workEmail && accessFor(e, c).caps.payroll && e.workEmail.toLowerCase() !== identity.email);
      let sent = 0;
      for (const person of to) {
        try {
          await writeNotice(context, { to: person.workEmail, from: { email: identity.email, name: nameOf(me) }, recipient: person,
            title: 'Second round hours — ' + (rec.name || 'Applicant'),
            body: `${rec.name || 'Applicant'} worked ${hours} hour${hours === 1 ? '' : 's'} on ${dayLabel(wi.date)} at ${rec.office || 'office TBD'}.`,
            deepLink: { view: 'applicants', applicantId: rec.id }, why: 'Second round hours sent' });
          sent++;
        } catch (e) { context.log.warn('hours notice failed', e); }
      }
      hoursNotice = { sent };
    }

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

    // Strip the sign token out of what goes back to the browser — same reasoning as the
    // GET path above; the approver's own client doesn't need the bearer value either.
    // a signed offer with no employee yet: create the employee (also the retry after a failure)
    let stored = strip(up.body);
    if (stored.hirePending && !stored.employeeId) stored = await hireSigned(context, stored, identity.email);
    const outApplicant = withoutTextKey(withoutSignatureImage(seesPay ? stored : withoutPay(stored)));
    if (outApplicant.offer && outApplicant.offer.signToken) outApplicant.offer = { ...outApplicant.offer, signToken: undefined, signTokenExpires: undefined };
    return { status: 200, body: { ok: true, applicant: await withFileLinks(outApplicant), notify, emailResult, textResult, hoursNotice, screeningResult } };
});
