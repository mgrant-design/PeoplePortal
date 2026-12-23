/* screening-email.js — the screening email, for a manager who writes instead of calling. The
   pop-up starts from the draft here. It goes out through outbound.js,
   which follows the Email Test/Live switch. */
const outbound = require('./outbound');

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

/* Sends it and, when it really went, marks the record with what was sent; `told` remembers it,
   so a second send goes to the test addresses. Returns the outbound result. */
async function send({ rec, told, sender, subject, message }) {
  if (!rec.email) return { sent: false, reason: 'no email on file' };
  const d = draft(rec, sender);
  // the answer comes to the portal's mailbox, and so to the Outbox; to the sender only while the portal cannot read it
  const reads = await outbound.canReadReplies();
  const text = { subject: String(subject || '').trim() || d.subject, message: String(message || '').trim() || d.message };
  const result = await outbound.sendEmail({ to: rec.email, toName: rec.name, applicantId: rec.id, test: !!told.screening, why: 'Screening email',
    subject: text.subject, html: toHtml(text.message), fromName: sender.name, replyTo: reads ? undefined : sender.email });
  if (result.sent) {
    const at = Date.now();
    told.screening = told.screening || at;
    const { reply: _earlier, threadId: _thread, ...had } = rec.screening || {};
    rec.screening = { ...had, ...text, ...(result.threadId ? { threadId: result.threadId } : {}), emailedAt: at, by: sender.name, byEmail: sender.email, test: !!result.redirected };
    rec.at = 'call';
    rec.stage = 'screening';
  }
  return result;
}

module.exports = { draft, send };
