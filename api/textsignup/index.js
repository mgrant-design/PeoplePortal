/* api/textsignup/index.js — the buttons on the public text sign-up page
   (text-updates.html). No Google sign-in: anyone who opens the page can agree to texts for
   the number they type, the same as any public sign-up form.

   POST /api/textsignup  { mobile, agree: true, id?, t? }
        → saves the yes for that number (see _shared/textoptin.js), then sends the opt-in
          confirmation text through the checkpoint in _shared/outbound.js.
   POST /api/textsignup  { answer: 'no', id, t }
        → saves the candidate's no.
        → 200 { ok: true } once the answer is saved. Whether the text itself went out is
          not told to the page: it depends on the sending mode and on the text service.

   GET  /api/textsignup → { registration } — where the portal's registration stands with the
        text service ('VERIFIED' once approved), as the portal itself reads it. The pop-up and
        the email to new applicants start on their own once it is approved.

   id and t are the applicant and their own key from the link Pure Dental emailed them (see
   api/applicants: askAboutTexts). With them, the answer is also kept on that applicant's
   record. Without them the page still works for anyone who opens it.

   The checkbox is checked again here, so a yes is never saved without it. */

const crypto = require('crypto');
const { cosmos, listAll, strip, collPath, cosmosConfigured } = require('../_shared/cosmos');
const optin = require('../_shared/textoptin');
const outbound = require('../_shared/outbound');

/* Keep the answer on the applicant the link belongs to. A link that matches no applicant
   changes nothing. Never throws: the answer for the number itself is already saved. */
async function keepOnApplicant(context, id, key, answer, phone) {
  if (!id || !key) return;
  const coll = collPath('applicants');
  try {
    /* written against the version that was read, and tried once more if someone saved the
       applicant in between, so neither save undoes the other */
    for (let attempt = 0; attempt < 2; attempt++) {
      const raw = (await listAll(coll)).find(d => d.id === String(id));
      const have = raw && raw.textAsk && raw.textAsk.key ? Buffer.from(String(raw.textAsk.key)) : null, got = Buffer.from(String(key));
      if (!have || have.length !== got.length || !crypto.timingSafeEqual(have, got)) return;
      const next = { ...strip(raw), textAsk: { ...raw.textAsk, answer, phone: answer === 'yes' ? phone : '', answeredAt: new Date().toISOString() } };
      const r = await cosmos({ verb: 'POST', resId: coll, path: `/${coll}/docs`, body: next, partitionKey: raw.office, upsert: true, ifMatch: raw._etag });
      if (r.status === 200 || r.status === 201) return;
      if (r.status !== 412) { context.log.warn('text answer not kept on the applicant:', r.status); return; }
    }
  } catch (e) { context.log.warn('text answer not kept on the applicant:', e.message); }
}

module.exports = async function (context, req) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const answer = (status, body) => { context.res = { status, headers, body: JSON.stringify(body) }; };
  if (req.method === 'OPTIONS') { context.res = { status: 204, headers }; return; }
  if (req.method === 'GET') return answer(200, { registration: await outbound.textingStatus() });
  if (req.method !== 'POST') return answer(405, { error: 'Not allowed' });

  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  if (body.answer === 'no') {
    if (cosmosConfigured()) await keepOnApplicant(context, body.id, body.t, 'no', '');
    return answer(200, { ok: true });
  }
  if (body.agree !== true) return answer(400, { error: 'checkbox', message: 'The checkbox is not checked.' });
  const phone = optin.usPhone(body.mobile);
  if (!phone) return answer(400, { error: 'number', message: 'That is not a US mobile number.' });
  if (!cosmosConfigured()) return answer(500, { error: 'save', message: 'We couldn’t save that. Please try again.' });

  const saved = await optin.recordYes(phone, 'candidate page');
  if (!saved.saved) {
    context.log.error('text sign-up not saved:', saved.reason);
    return answer(500, { error: 'save', message: 'We couldn’t save that. Please try again.' });
  }
  await keepOnApplicant(context, body.id, body.t, 'yes', phone);
  if (saved.sendConfirmation) {
    const r = await outbound.sendText({ to: phone, body: optin.CONFIRM_TEXT, why: 'Signed up for texts on the sign-up page' });   // never throws
    context.log('text sign-up confirmation:', JSON.stringify({ sent: !!r.sent, redirected: !!r.redirected, recorded: !!r.recorded, reason: r.reason || '' }));
  } else {
    context.log('text sign-up saved; confirmation text held by the daily limit');
  }
  return answer(200, { ok: true });
};
