/* api/offersign/index.js — candidate-facing offer accept/decline, reached by an emailed
   link, NOT a Google sign-in. No roster account, no app login — a candidate authenticates
   purely by holding the long random token mailed to them when the offer approver approves and
   sends the offer (see api/applicants: isApproveAction).

   GET  /api/offersign?id=<applicantId>&token=<token>  → { offer summary }, token-gated
   POST /api/offersign  { id, token, decision: 'signed'|'declined', signature?,
                           declineReason?, declineNote? }
        → records the candidate's own decision, exactly like the manual "Record signature
          received" / "Candidate declined" path the approver already has, then fires the same
          onboarding-team notification.

   Token is single-use: cleared from the record once a decision is recorded, and this
   endpoint always re-checks the LIVE record (never trust a decision made against a stale
   token). A request against an offer that is no longer 'sent' (already signed/declined,
   or reverted to draft) is rejected — the link can't be replayed. */

const { cosmos, listAll, strip, collPath, cosmosConfigured, loadRosterAndSupport } = require('../_shared/cosmos');
const { hireSigned } = require('../_shared/hire');
const blobs = require('../_shared/blobs');
const { logAudit } = require('../_shared/audit');
const { offerNews } = require('../_shared/hiring-news');
const { atsReached, offerLetterText } = require('../_shared/hiring-rules');
const { broadcast } = require('../_shared/push');

const OFFER_DECLINE_REASONS = [
  'Wage/Salary', 'Schedule', 'Benefits package (including PTO, Med/Dental, 401K)',
  'Poor cultural fit', 'Limited growth potential', 'Accepted another offer',
  'Stayed at current job', 'Personal or family reasons', 'Other',
];

/* The same Chat ping api/applicants sends, through the checkpoint in _shared/outbound.js. */
const outbound = require('../_shared/outbound');
async function notifyOfferEvent(rec, kind) {
  const text = kind === 'declined'
    ? `❌ *Offer declined (by candidate)* — ${rec.name || 'Applicant'} (${rec.role || 'role TBD'}, ${rec.office || 'office TBD'}) declined via the emailed offer link${rec.offer && rec.offer.declineReason ? `: ${rec.offer.declineReason}` : ''}.`
    : `✅ *Offer signed (by candidate)* — ${rec.name || 'Applicant'} (${rec.role || 'role TBD'}, ${rec.office || 'office TBD'}) accepted and e-signed via the emailed offer link. Ready for onboarding (orientation, Paychex, schedule).`;
  await outbound.postChat('hiring', text, { why: kind === 'declined' ? 'Candidate declined the offer' : 'Candidate signed the offer' });   // best-effort, never throws
}

module.exports = async function (context, req) {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
  if (req.method === 'OPTIONS') { context.res = { status: 204, headers }; return; }
  if (!cosmosConfigured()) { context.res = { status: 500, headers, body: JSON.stringify({ error: 'Missing Cosmos config' }) }; return; }

  const coll = collPath('applicants');
  const id = (req.method === 'GET' ? req.query.id : (req.body || {}).id) || '';
  const token = (req.method === 'GET' ? req.query.token : (req.body || {}).token) || '';
  if (!id || !token) { context.res = { status: 400, headers, body: JSON.stringify({ error: 'Missing id or token' }) }; return; }

  let docs;
  try { docs = (await listAll(coll)).map(strip); }
  catch (e) { context.log.error('offer link read failed', e); context.res = { status: 500, headers, body: JSON.stringify({ error: 'We couldn’t open your offer. Please try again.' }) }; return; }
  const rec = docs.find(d => d.id === id);
  const o = rec && rec.offer;
  // a rejected applicant, or one moved back from Offer Sent, cannot answer until it is sent again
  const valid = rec && o && !rec.rejected && (!rec.at || rec.at === 'sent') && o.status === 'sent' && o.signToken && o.signToken === token
    && (!o.signTokenExpires || Date.now() < o.signTokenExpires);
  if (!valid) { context.res = { status: 404, headers, body: JSON.stringify({ error: 'This offer link is invalid, expired, or already used.' }) }; return; }

  if (req.method === 'GET') {
    const attachments = [], t = offerLetterText(rec, o);
    for (const f of o.attachments || []) {
      const url = await blobs.readLink(blobs.OFFER_FILES, rec.id, f.blobPath, 120);
      if (url) attachments.push({ name: f.name, url });
    }
    context.res = { status: 200, headers, body: JSON.stringify({
      offer: {
        first: t.dear, role: o.role, office: rec.office, employmentType: o.employmentType, start: t.start, pay: t.pay,
        letterDate: t.date, attachments, provider: !!rec.provider,
      },
      declineReasons: OFFER_DECLINE_REASONS,
    }) };
    return;
  }

  // POST — record the candidate's decision
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const decision = body.decision;
  if (decision !== 'signed' && decision !== 'declined') {
    context.res = { status: 400, headers, body: JSON.stringify({ error: 'decision must be signed or declined' }) }; return;
  }

  let nextOffer;
  if (decision === 'signed') {
    const signature = String(body.signature || '').trim();
    if (!signature) { context.res = { status: 400, headers, body: JSON.stringify({ error: 'Signature (typed full legal name) is required' }) }; return; }
    // an optional drawn signature: a small PNG image from the page's drawing box
    const drawn = body.signatureImage;
    if (drawn != null && !(typeof drawn === 'string' && drawn.length <= 300000 && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(drawn))) {
      context.res = { status: 400, headers, body: JSON.stringify({ error: 'The drawn signature couldn’t be read. Clear it and draw it again.' }) }; return;
    }
    // a provider's NPI number, optional: ten digits, or left blank
    const npi = String(body.npi || '').replace(/\D/g, '');
    if (body.npi && String(body.npi).trim() && (!rec.provider || npi.length !== 10)) { context.res = { status: 400, headers, body: JSON.stringify({ error: 'An NPI number is 10 digits. Check it, or leave it blank.' }) }; return; }
    nextOffer = { ...o, status: 'signed', signature, ...(npi ? { npi } : {}), ...(drawn ? { signatureImage: drawn } : {}), signedAt: Date.now(), signedVia: 'candidate-email-link', signToken: null, signTokenExpires: null };
  } else {
    const declineReason = body.declineReason;
    if (!OFFER_DECLINE_REASONS.includes(declineReason)) { context.res = { status: 400, headers, body: JSON.stringify({ error: 'A valid decline reason is required' }) }; return; }
    if (declineReason === 'Other' && !String(body.declineNote || '').trim()) { context.res = { status: 400, headers, body: JSON.stringify({ error: 'Please specify a reason' }) }; return; }
    nextOffer = { ...o, status: 'declined', declineReason, declineNote: String(body.declineNote || '').trim().slice(0, 600), declinedAt: Date.now(), declinedBy: 'Candidate (self-service link)', signToken: null, signTokenExpires: null };
  }

  const nextRec = { ...rec, offer: nextOffer, at: decision === 'signed' ? 'signed' : 'sent', atSince: Date.now(), stage: decision === 'signed' ? 'hired' : rec.stage, ...(decision === 'signed' ? { hirePending: true } : {}), hiredAt: decision === 'signed' ? Date.now() : rec.hiredAt, updatedBy: 'candidate-self-service', updatedAt: new Date().toISOString() };
  nextRec.reached = atsReached(rec, nextRec, Date.now());
  const up = await cosmos({ verb: 'POST', resId: coll, path: `/${coll}/docs`, body: nextRec, partitionKey: nextRec.office, upsert: true });
  if (up.status !== 200 && up.status !== 201) { context.log.error('offer answer save failed', up.status); context.res = { status: 500, headers, body: JSON.stringify({ error: 'We couldn’t save your answer. Please try again.' }) }; return; }

  // the signature starts onboarding: the employee record is created from the offer
  if (decision === 'signed') await hireSigned(context, nextRec, 'candidate-self-service');
  await notifyOfferEvent(nextRec, decision);
  try { const c = await loadRosterAndSupport(); await offerNews(context, nextRec, decision, { c: { employees: c.employees, support: c.support || {} } }); }
  catch (e) { context.log.warn('offer news failed', e); }
  broadcast(context, 'applicants-changed', { at: Date.now() });
  await logAudit({ subjectType: 'applicant', subjectId: rec.id, action: decision === 'signed' ? 'offerSignedByCandidate' : 'offerDeclinedByCandidate', actorEmail: 'candidate', detail: decision === 'signed' ? 'Candidate accepted & e-signed via emailed link' : 'Candidate declined via emailed link: ' + nextOffer.declineReason });

  context.res = { status: 200, headers, body: JSON.stringify({ ok: true, decision }) };
};
