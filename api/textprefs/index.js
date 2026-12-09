/* api/textprefs/index.js — the signed-in employee's own answer about notifications by text,
   for the pop-up shown after sign-in (text-popup.js).

   GET  /api/textprefs → { ask, mobile }
        ask: whether to show the pop-up now. True when the person has never answered, or
        said no two months ago or more; false once they have said yes. It is also false
        until the text service has approved the registration, so nobody is asked about
        texts that cannot be delivered yet.
        mobile: the mobile number on their record, to start the field with.
   POST /api/textprefs { answer: 'yes', mobile, agree: true }
        → saves the yes for that number and for the person, then sends the opt-in
          confirmation text through the checkpoint in _shared/outbound.js.
   POST /api/textprefs { answer: 'no' } → saves the no; they are asked again in two months.
        → 200 { ok: true } once the answer is saved.

   The checkbox is checked again here, so a yes is never saved without it. */

const { handler, resolveCaller, HttpError } = require('../_shared/caller');
const optin = require('../_shared/textoptin');
const outbound = require('../_shared/outbound');
const texts = require('../_shared/texts');

module.exports = handler(['GET', 'POST'], async ({ context, req, body }) => {
  const c = await resolveCaller(req);
  const email = c.identity.email;

  if (req.method === 'GET') {
    const open = await outbound.textingOpen();
    const pref = open ? await optin.prefOf(email) : null;
    return { status: 200, body: { ask: open && optin.dueToAsk(pref), mobile: texts.mobileOf(c.me) } };
  }

  const input = body || {};
  if (input.answer === 'no') {
    if (!(await optin.savePref(email, 'no'))) throw new HttpError(500, 'We couldn’t save that. Please try again.');
    return { status: 200, body: { ok: true } };
  }
  if (input.answer !== 'yes') throw new HttpError(400, "answer must be 'yes' or 'no'");
  if (input.agree !== true) throw new HttpError(400, 'The checkbox is not checked.');
  const phone = optin.usPhone(input.mobile);
  if (!phone) throw new HttpError(400, 'That is not a US mobile number.');
  const saved = await optin.recordYes(phone, 'employee pop-up');
  if (!saved.saved || !(await optin.savePref(email, 'yes', phone))) throw new HttpError(500, 'We couldn’t save that. Please try again.');
  if (saved.sendConfirmation) {
    const name = c.me.name || `${c.me.first || ''} ${c.me.last || ''}`.trim();
    const r = await outbound.sendText({ to: phone, name, email, body: optin.CONFIRM_TEXT, why: 'Signed up for texts in the portal' });   // never throws
    context.log('text sign-up confirmation:', JSON.stringify({ sent: !!r.sent, redirected: !!r.redirected, recorded: !!r.recorded, reason: r.reason || '' }));
  }
  return { status: 200, body: { ok: true } };
});
