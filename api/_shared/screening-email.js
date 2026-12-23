/* screening-email.js — the screening email, for a manager who writes instead of calling. The
   pop-up starts from the draft here. It goes out through outbound.js,
   which follows the Email Test/Live switch. When the sender has a booking page saved, the email
   has a button to choose a time (api/interviewtime) and does not ask for days and times. */
const crypto = require('crypto');
const outbound = require('./outbound');

function draft(rec, sender, booking) {
  const first = String(rec.first || rec.name || '').trim().split(/\s+/)[0] || 'there';
  const role = String(rec.role || '').trim();
  return {
    subject: 'Your application to Pure Dental' + (role ? ' · ' + role : ''),
    message: [`Hi ${first},`,
      `Thank you for applying for ${role ? 'the ' + role + ' position' : 'a position'} at Pure Dental. We would like to learn more about you.`,
      booking ? 'Please use the button below to choose a time for your interview.' : 'Please reply to this email with a few days and times that work for a short conversation.',
      `Thank you,\n${sender.name}\nPure Dental`].join('\n\n'),
  };
}

const escape = (s) => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const toHtml = (message) => String(message).split(/\n{2,}/).map(p => '<p>' + escape(p).replace(/\n/g, '<br>') + '</p>').join('');

/* Sends it and, when it really went, marks the record with what was sent; `told` remembers it,
   so a second send goes to the test addresses. Returns the outbound result. */
const button = (link) => `<p style="margin:26px 0;text-align:center"><a href="${escape(link)}" style="display:inline-block;padding:13px 34px;border-radius:999px;background:#2e7bb0;color:#ffffff;font-size:16px;line-height:20px;font-weight:600;text-decoration:none">Choose a Time</a></p>`;
async function send({ rec, told, sender, subject, message, booking, origin }) {
  if (!rec.email) return { sent: false, reason: 'no email on file' };
  const d = draft(rec, sender, booking);
  const pick = booking && origin ? { token: crypto.randomBytes(24).toString('hex'), host: sender.email, expires: Date.now() + 60 * 86400000 } : null;
  const link = pick && `${origin}/interview-time?id=${encodeURIComponent(rec.id)}&token=${pick.token}`;
  // the answer comes to the portal's mailbox, and so to the Outbox; to the sender only while the portal cannot read it
  const reads = await outbound.canReadReplies();
  const text = { subject: String(subject || '').trim() || d.subject, message: String(message || '').trim() || d.message };
  const result = await outbound.sendEmail({ to: rec.email, toName: rec.name, applicantId: rec.id, test: !!told.screening, why: 'Screening email',
    subject: text.subject, html: toHtml(text.message) + (link ? button(link) : ''), fromName: sender.name, replyTo: reads ? undefined : sender.email });
  if (result.sent) {
    const at = Date.now();
    told.screening = told.screening || at;
    const { reply: _earlier, threadId: _thread, pick: _pick, ...had } = rec.screening || {};
    rec.screening = { ...had, ...text, ...(result.threadId ? { threadId: result.threadId } : {}), ...(pick ? { pick } : {}), emailedAt: at, by: sender.name, byEmail: sender.email, test: !!result.redirected };
    rec.at = 'call';
    rec.stage = 'screening';
  }
  return result;
}

module.exports = { draft, send };
