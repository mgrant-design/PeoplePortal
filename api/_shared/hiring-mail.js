/* api/_shared/hiring-mail.js — the two emails an applicant gets that carry the portal's look:
   the offer, which is the letter itself with a Sign Offer button, and the interview. */
const { offerLetterText } = require('./hiring-rules');
const { mailLogo } = require('./mail-logo');

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const TOP = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#e8eef4;border-collapse:collapse;-webkit-font-smoothing:antialiased"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background:#e8eef4;border-collapse:collapse"><tr><td style="padding:16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border-radius:20px;border-collapse:separate;overflow:hidden;box-shadow:0 2px 6px rgba(30,50,80,.06),0 14px 36px rgba(30,50,80,.10)">
<tr><td align="center" bgcolor="#2775aa" style="text-align:center;background-color:#2775aa;background-image:repeating-linear-gradient(135deg,transparent 0,transparent 18px,rgba(255,255,255,.07) 18px,rgba(255,255,255,.07) 36px),linear-gradient(150deg,#2f80b6,#1d6191);padding:18px 28px;font-family:${FONT};color:#ffffff">
<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;border-collapse:collapse"><tr><td style="vertical-align:middle;padding-right:10px">${mailLogo()}</td><td style="vertical-align:middle;font-size:15px;line-height:18px;font-weight:600;letter-spacing:0.08em;color:#ffffff">PURE DENTAL</td></tr></table></td></tr>`;
const END = '</table></td></tr></table></td></tr></table>';
const say = (html) => `<p style="margin:0 0 14px">${html}</p>`;
const signed = (name, title) => `<p style="margin:0">Sincerely,<br><b style="color:#141a22">${esc(name)}</b>${title ? '<br>' + esc(title) : ''}</p>`;
const words = (html, pad) => `<tr><td style="padding:${pad};font-family:${FONT};font-size:15px;line-height:23px;color:#3d4652;text-align:left">${html}</td></tr>`;

/* by: { name, jobTitle } of the approver who sent it; link: the applicant's own signing page */
function offerEmail(rec, by, link) {
  const t = offerLetterText(rec, rec.offer, by);
  return {
    subject: `Your offer from Pure Dental: ${rec.offer.role || rec.role || ''}`.replace(/: $/, ''),
    html: TOP + words([t.date, ...t.text].map(p => say(esc(p).replace(/\n/g, '<br>'))).join('') + signed(t.by, t.title), '28px 40px 0')
      + `<tr><td align="center" style="padding:26px 24px 30px;font-family:${FONT}"><a href="${esc(link)}" style="display:inline-block;padding:13px 34px;border-radius:999px;background:#2e7bb0;color:#ffffff;font-size:16px;line-height:20px;font-weight:600;text-decoration:none">Sign Offer</a></td></tr>` + END,
  };
}

/* round: 'ip', 'vi' or 'wi'; day '2027-01-05', time '14:00'; meet: the Google Meet link;
   people: the interviewers' staff records; by: the manager's; changed: details sent before changed */
function interviewEmail(rec, { round, day, time, address, meet, people, by, changed }) {
  const on = new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
  const at = new Date('2027-01-04T' + time + ':00Z').toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
  const nameOf = (e) => e.name || `${e.first || ''} ${e.last || ''}`.trim();
  const rows = [['Date', esc(on)], ['Time', esc(at)],
    round === 'vi' ? ['Google Meet', meet ? `<a href="${esc(meet)}" style="color:#1f6594;font-weight:600">${esc(meet)}</a>` : ''] : ['Address', esc(address)],
    ['Meeting With', people.map(p => esc([nameOf(p), p.jobTitle].filter(Boolean).join(', '))).join('<br>')]].filter(x => x[1]);
  const what = esc(`${round === 'wi' ? 'second interview' : 'interview'} for the ${rec.role} position`);
  return {
    subject: `${changed ? 'Updated: ' : ''}Your ${round === 'wi' ? 'second ' : ''}interview at Pure Dental`,
    html: TOP + words(say('Hi ' + esc(rec.first || String(rec.name || '').split(' ')[0] || 'there') + ',') + say(changed ? `The details of your ${what} have changed. Here are the new ones.` : `Your ${what} is scheduled.`)
      + `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:4px 0 18px">${rows.map(([k, x]) => `<tr><td style="padding:3px 22px 3px 0;vertical-align:top;color:#6b7581;white-space:nowrap">${k}</td><td style="padding:3px 0;vertical-align:top;font-weight:600;color:#141a22">${x}</td></tr>`).join('')}</table>`
      + say('If this doesn’t work for you, please reply to this email.') + signed(by ? nameOf(by) : 'Pure Dental', by && by.jobTitle), '28px 40px 30px') + END,
  };
}

/* to someone who is not moving forward */
function rejectionEmail(rec) {
  const role = String(rec.role || '').trim();
  return {
    subject: 'Your application to Pure Dental',
    html: TOP + words(say('Hi ' + esc(rec.first || String(rec.name || '').split(' ')[0] || 'there') + ',')
      + say(`Thank you for your interest in ${role ? 'the ' + esc(role) + ' position at ' : ''}Pure Dental, and for the time you gave us.`)
      + say('Your qualifications were not a match at this time, but we will keep your resume on file.') + say('We wish you the best.') + signed('Pure Dental'), '28px 40px 30px') + END,
  };
}

/* to a new hire's manager: what do they need. link: the hire's Onboarding page */
function setupEmail(run, link) {
  const first = String(run.manager || '').split(' ')[0] || 'there', start = /^\d{4}-\d{2}-\d{2}$/.test(run.start || '') ? new Date(run.start + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }) : '';
  return {
    subject: `What ${run.first || run.name} needs to get started`,
    html: TOP + words(say('Hi ' + esc(first) + ',') + say(`${esc(run.name)} is joining${run.role ? ' as ' + esc(run.role) : ''}${run.office ? ', ' + esc(run.office) : ''}${start ? ', and starts ' + esc(start) : ''}.`)
      + say('Please choose the apps, keys and equipment they need. IT and HR can’t start on those until you do.'), '28px 40px 0')
      + `<tr><td align="center" style="padding:12px 24px 30px;font-family:${FONT}"><a href="${esc(link)}" style="display:inline-block;padding:13px 34px;border-radius:999px;background:#2e7bb0;color:#ffffff;font-size:16px;line-height:20px;font-weight:600;text-decoration:none">Choose What They Need</a></td></tr>` + END,
  };
}

module.exports = { offerEmail, interviewEmail, rejectionEmail, setupEmail };
