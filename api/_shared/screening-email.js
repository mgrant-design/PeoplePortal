/* screening-email.js — the screening email a remote applicant gets. The wording lives here, so the
   automatic send and the pop-up start from the same draft. It goes out through outbound.js,
   which follows the Email Test/Live switch. */
const outbound = require('./outbound');

const isRemote = (rec) => String((rec && rec.office) || '').toLowerCase() === 'remote';
/* one portal setting: 'auto' sends when the résumé is marked reviewed, 'draft' waits for Send */
const sendMode = (c) => ((((c && c.support) || {}).applicants || {}).screeningSend === 'draft' ? 'draft' : 'auto');

function draft(rec, sender) {
  const first = String(rec.first || rec.name || '').trim().split(/\s+/)[0] || 'there';
  const role = String(rec.role || '').trim();
  return {
    subject: 'Your application to Pure Dental' + (role ? ' · ' + role : ''),
    message: [`Hi ${first},`,
      `Thank you for applying for ${role ? 'the ' + role + ' position' : 'a position'} at Pure Dental. We would like to learn more about you.`,
      'Please reply to this email with a few days and times that work for a short conversation.',
      `Thank you,\n${sender.name}\nPure Dental`].join('\n\n'),
  };
}

const escape = (s) => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const toHtml = (message) => String(message).split(/\n{2,}/).map(p => '<p>' + escape(p).replace(/\n/g, '<br>') + '</p>').join('');

/* Sends it and, when it really went, marks the record: the step moves to its note, and `told`
   remembers it, so a second send goes to the test addresses. Returns the outbound result. */
async function send({ rec, told, sender, subject, message }) {
  if (!rec.email) return { sent: false, reason: 'no email on file' };
  const d = draft(rec, sender);
  const result = await outbound.sendEmail({ to: rec.email, toName: rec.name, test: !!told.screening, why: 'Screening email',
    subject: String(subject || '').trim() || d.subject, html: toHtml(String(message || '').trim() || d.message),
    fromName: sender.name, replyTo: sender.email });
  if (result.sent) {
    const at = Date.now();
    told.screening = told.screening || at;
    rec.screening = { ...(rec.screening || {}), emailedAt: at, by: sender.name, byEmail: sender.email, test: !!result.redirected };
    rec.at = 'note';
    rec.stage = 'screening';
  }
  return result;
}

module.exports = { isRemote, sendMode, draft, send };
