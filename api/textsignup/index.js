/* api/textsignup/index.js — the Confirm button on the public text sign-up page
   (text-updates.html). No Google sign-in: anyone who opens the page can agree to texts for
   the number they type, the same as any public sign-up form.

   POST /api/textsignup  { mobile, agree: true }
        → saves the yes for that number (see _shared/textoptin.js), then sends the opt-in
          confirmation text through the checkpoint in _shared/outbound.js.
        → 200 { ok: true } once the answer is saved. Whether the text itself went out is
          not told to the page: it depends on the sending mode and on the text service.

   The checkbox is checked again here, so a yes is never saved without it. */

const { cosmosConfigured } = require('../_shared/cosmos');
const optin = require('../_shared/textoptin');
const outbound = require('../_shared/outbound');

module.exports = async function (context, req) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const answer = (status, body) => { context.res = { status, headers, body: JSON.stringify(body) }; };
  if (req.method === 'OPTIONS') { context.res = { status: 204, headers }; return; }
  if (req.method !== 'POST') return answer(405, { error: 'Not allowed' });

  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  if (body.agree !== true) return answer(400, { error: 'checkbox', message: 'The checkbox is not checked.' });
  const phone = optin.usPhone(body.mobile);
  if (!phone) return answer(400, { error: 'number', message: 'That is not a US mobile number.' });
  if (!cosmosConfigured()) return answer(500, { error: 'save', message: 'We couldn’t save that. Please try again.' });

  const saved = await optin.recordYes(phone, 'candidate page');
  if (!saved.saved) {
    context.log.error('text sign-up not saved:', saved.reason);
    return answer(500, { error: 'save', message: 'We couldn’t save that. Please try again.' });
  }
  if (saved.sendConfirmation) {
    const r = await outbound.sendText({ to: phone, body: optin.CONFIRM_TEXT, why: 'Signed up for texts on the sign-up page' });   // never throws
    context.log('text sign-up confirmation:', JSON.stringify({ sent: !!r.sent, redirected: !!r.redirected, recorded: !!r.recorded, reason: r.reason || '' }));
  } else {
    context.log('text sign-up saved; confirmation text held by the daily limit');
  }
  return answer(200, { ok: true });
};
