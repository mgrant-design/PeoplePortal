/* api/outbox/index.js — the Outbox page: every message the checkpoint in
   _shared/outbound.js redirected to the testers or recorded without sending.
   GET  /api/outbox → { status, total, entries } — status is the current setting
        (Redirect, Record Only or Live) and which test addresses and services are set up.
   POST { action: 'saveTest', emails?, phones?, chat? } → save where redirected messages go.
        Leave `chat` out to keep the saved Chat link; the link is never sent back to a screen.
   POST { action: 'setTestMode', testMode: true|false } → the Test mode switch. On: messages go
        only to the test addresses. Off: they go to the real recipients.
   POST { action: 'textAskList' } → { people: [{ email, name, signedUp }] }: every active
        employee, A to Z, each marked with whether they are signed up for texts.
   POST { action: 'askAgain', everyone: true } or { action: 'askAgain', emails: [...] }
        → { ok, asked }: the text pop-up is shown again at those people's next sign-in.
        "everyone" means everyone not signed up. Picked people are asked whether or not they
        are signed up; a signed-up person who answers no there stops getting texts.
   POST { action: 'clear' } → delete every entry.
   POST { action: 'test' }  → push one sample email, text and Chat post through the
        checkpoint, addressed to a made-up person, to prove where messages land. Refused
        while the portal is Live.
   Administrators only. */

const { handler, resolveCaller, HttpError, requireApp } = require('../_shared/caller');
const { strip } = require('../_shared/cosmos');
const outbound = require('../_shared/outbound');
const optin = require('../_shared/textoptin');
const rules = require('../_shared/access-rules');
const texts = require('../_shared/texts');

const SHOWN = 300;

/* Every active employee, A to Z by name, with signedUp: whether the rule that decides who may
   be texted (textoptin.consentFor) finds a number for them. Someone who said no is not. */
async function activePeople(employees) {
  const agreed = optin.consentFor(await optin.listAnswers());
  const nameOf = (e) => `${e.first || ''} ${e.last || ''}`.trim() || e.name || e.workEmail;
  return (employees || []).filter(e => rules.isActive(e) && e.workEmail)
    .map(e => ({ email: e.workEmail.toLowerCase(), name: nameOf(e), signedUp: !!agreed({ email: e.workEmail, to: texts.mobileOf(e) }) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.email.localeCompare(b.email));
}

module.exports = handler(['GET', 'POST'], async ({ req, body }) => {
  const c = await resolveCaller(req);
  requireApp(c, 'outbox');
  if (!c.access.caps.manageUsers) throw new HttpError(403, 'Only an administrator can open the Outbox');

  if (req.method === 'GET') {
    const entries = (await outbound.listOutbox()).map(strip).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
    return { status: 200, body: { status: await outbound.status(), total: entries.length, entries: entries.slice(0, SHOWN) } };
  }

  const input = body || {};
  if (input.action === 'saveTest') {
    try { await outbound.saveTestTargets({ emails: input.emails, phones: input.phones, chat: input.chat }, c.identity.email); }
    catch (e) { throw new HttpError(400, e.message); }
    return { status: 200, body: { ok: true, status: await outbound.status() } };
  }
  if (input.action === 'setTestMode') {
    if (typeof input.testMode !== 'boolean') throw new HttpError(400, 'testMode must be true or false');
    try { await outbound.setLive(!input.testMode, c.identity.email); }
    catch (e) { throw new HttpError(500, e.message); }
    return { status: 200, body: { ok: true, status: await outbound.status() } };
  }
  if (input.action === 'textAskList') return { status: 200, body: { people: await activePeople(c.employees) } };
  if (input.action === 'askAgain') {
    const list = await activePeople(c.employees);
    let chosen;
    if (input.everyone === true) chosen = list.filter(p => !p.signedUp);
    else if (Array.isArray(input.emails) && input.emails.length) { const want = new Set(input.emails.map(x => String(x).toLowerCase())); chosen = list.filter(p => want.has(p.email)); }
    else throw new HttpError(400, 'Choose everyone, or pick the people');
    try { await optin.askAgain(chosen.map(p => p.email), c.identity.email); }
    catch (e) { throw new HttpError(500, e.message); }
    return { status: 200, body: { ok: true, asked: chosen.length } };
  }
  if (input.action === 'clear') return { status: 200, body: { ok: true, cleared: await outbound.clearOutbox() } };
  if (input.action === 'test') {
    if ((await outbound.currentMode()) === 'live') throw new HttpError(400, 'The portal is Live, so sample messages are switched off.');
    const why = 'Sample message from the Outbox page';
    const sample = { name: 'Sample Employee', email: 'sample.employee@example.com', phone: '+15555550100' };
    const email = await outbound.sendEmail({ to: sample.email, why, fromName: 'People Portal',
      subject: 'Sample message from the People Portal', html: '<p>Hi Sample,</p><p>This is a sample email from the People Portal. If you can read it, redirected emails are reaching the test inbox.</p>' });
    const text = await outbound.sendText({ to: sample.phone, name: sample.name, why, sample: true, body: 'Pure Dental: this is a sample text from the People Portal.' });
    const chat = await outbound.postChat('hiring', 'This is a sample post from the People Portal.', { why });
    return { status: 200, body: { ok: true, email, text, chat } };
  }
  throw new HttpError(400, 'Unknown action');
});
