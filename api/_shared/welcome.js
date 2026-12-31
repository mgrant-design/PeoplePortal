/* api/_shared/welcome.js — the welcome email and text a new hire gets when their offer is
   signed, built from the mockup board "Welcome email and text". Email-safe HTML: tables,
   inline styles, system fonts, and PNG icons from /mail-icons/ (most mail apps drop SVG).

   build({ first, role, office, start, arrival, manager, managerTitle }, { base })
     office: the office record ({ name, address, city, state, zip, phone, parking })
     formsLink: the link to their new hire forms, or ''
     meetLink: the link to their photo and bio, for someone with no forms, or ''
     start: '2027-01-05'; arrival: '8:00 AM' or '' when nobody has set one
   → { subject, html, text } */

const { mailLogo } = require('./mail-logo');
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const nb = (s) => esc(s).replace(/ /g, '&nbsp;');
const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();

function dateParts(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12));
  const f = (o) => d.toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
  const n = +m[3];
  const ord = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  return { month: f({ month: 'long' }), day: n, weekday: f({ weekday: 'long' }), short: f({ weekday: 'short', month: 'short', day: 'numeric' }),
    long: f({ weekday: 'long', month: 'long', day: 'numeric' }), nth: n + ord, ymd: m[1] + m[2] + m[3],
    next: new Date(d.getTime() + 864e5).toISOString().slice(0, 10).replace(/-/g, '') };
}

/* "Staff lot, side entrance" → ['Staff lot', 'Side entrance'] */
function twoLines(v) {
  const s = String(v || '').trim();
  const i = s.search(/[,.;·]\s/);
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  return i > 0 ? [cap(s.slice(0, i).trim()), cap(s.slice(i + 1).trim().replace(/\.$/, ''))] : [cap(s.replace(/\.$/, '')), ''];
}

function tile(icon, base, label, main, sub) {
  return `<td width="25%" align="center" valign="top" style="width:25%;padding:0 4px;text-align:center;vertical-align:top;font-family:${FONT}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f2f7fb;border-radius:14px;border-collapse:separate"><tr><td align="center" style="height:128px;padding:14px 8px;text-align:center;vertical-align:middle"><div style="display:inline-block;width:34px;height:34px;border-radius:50%;background:#ffffff;box-shadow:0 1px 4px rgba(30,50,80,.10);line-height:0"><img src="${base}/mail-icons/${icon}.png" width="34" height="34" alt="" style="display:block;width:34px;height:34px;border:0"></div><div style="font-size:11.5px;line-height:15px;font-weight:500;letter-spacing:0.02em;color:#7a848f;margin-top:8px">${label}</div><div style="font-size:15px;line-height:20px;font-weight:600;color:#141a22;margin-top:3px">${main}</div><div style="font-size:13px;line-height:17px;color:#5d6773;margin-top:1px">${sub}</div></td></tr></table></td>`;
}
const pill = (href, text) => `<td style="padding:0 3px"><a href="${esc(href)}" style="display:inline-block;padding:7px 14px;border-radius:999px;background:#eaf3fa;border:1px solid #d3e4f1;color:#1f6594;font-size:13px;line-height:17px;font-weight:600;text-decoration:none">${text}</a></td>`;

const button = (href, text) => `<a href="${esc(href)}" style="display:inline-block;padding:13px 30px;border-radius:999px;background:#2e7bb0;border:1px solid #2e7bb0;color:#ffffff;font-size:16px;line-height:20px;font-weight:600;text-decoration:none">${text}</a>`;

function build(h, { base = 'https://peopleportal.puredental.com' } = {}) {
  const root = String(base).replace(/\/+$/, '');
  const o = h.office || {};
  const named = o.name || h.officeName || '';
  const remote = /remote/i.test(named);
  const officeName = remote ? '' : named;
  const d = dateParts(h.start);
  const where = [o.address, [o.city, [o.state, o.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', ');
  const mapsUrl = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(where || ('Pure Dental ' + officeName));
  const calUrl = d ? 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent('First day at Pure Dental') +
    '&dates=' + d.ymd + '/' + d.next + '&location=' + encodeURIComponent(where || officeName) : '';
  const phone = String(o.phone || '').trim();
  const tel = 'tel:' + phone.replace(/[^\d+]/g, '');
  const [park1, park2] = twoLines(o.parking);

  const tiles = remote ? tile('person', root, 'Who Meets You', esc(h.manager || 'Your manager'), esc(h.managerTitle || '')) : [
    tile('pin', root, 'Where', nb(o.city || officeName), nb([o.state, o.zip].filter(Boolean).join(' '))),
    o.parking ? tile('car', root, 'Parking', esc(park1), esc(park2))
      : tile('phone', root, 'First Day Help', 'Call the Office', `<span style="white-space:nowrap">${esc(phone)}</span>`),
    tile('person', root, 'Who Meets You', esc(h.manager || 'Your manager'), esc(h.managerTitle || '')),
    tile('bag', root, 'What to Bring', 'Photo ID', 'Bank info'),
  ].join('');

  const subject = d ? `Your first day at Pure Dental: ${d.long}` : 'Welcome to Pure Dental';
  const preheader = [officeName && officeName + ' office', h.arrival, h.manager && h.manager + ' will meet you'].filter(Boolean).join(' · ');
  const headline = remote ? nb(h.arrival || (d && d.weekday) || '') : h.arrival ? `Arrive by ${nb(h.arrival)}` : nb(officeName + ' Office');

  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#e8eef4">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#e8eef4;border-collapse:collapse;-webkit-font-smoothing:antialiased"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background:#e8eef4;border-collapse:collapse">
<tr><td style="padding:16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border-radius:20px;border-collapse:separate;overflow:hidden;box-shadow:0 2px 6px rgba(30,50,80,.06),0 14px 36px rgba(30,50,80,.10)">

<tr><td align="center" bgcolor="#2775aa" style="text-align:center;background-color:#2775aa;background-image:repeating-linear-gradient(135deg,transparent 0,transparent 18px,rgba(255,255,255,.07) 18px,rgba(255,255,255,.07) 36px),linear-gradient(150deg,#2f80b6,#1d6191);padding:22px 28px 24px;font-family:${FONT};color:#ffffff">
<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;border-collapse:collapse"><tr>
<td style="vertical-align:middle;padding-right:9px">${mailLogo(base)}</td>
<td style="vertical-align:middle;font-size:13px;line-height:16px;font-weight:600;letter-spacing:0.08em;color:#e1eef8">PURE DENTAL</td>
</tr></table>
<div style="font-size:31px;line-height:37px;font-weight:650;letter-spacing:-0.022em;margin-top:14px;color:#ffffff">Welcome to the team, ${esc(h.first)}.</div>
<div style="font-size:15px;line-height:22px;color:#cfe2f1;margin-top:6px">We&#8217;re so glad you&#8217;re joining us${h.role ? ' as ' + (/^[aeiou]/i.test(h.role) ? 'an ' : 'a ') + esc(h.role) : ''}${officeName ? ' in&nbsp;' + esc(officeName) : ''}.</div>
</td></tr>

<tr><td align="center" style="padding:20px 20px 0;text-align:center">
<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;border-collapse:collapse;font-family:${FONT}"><tr>
${d ? `<td style="vertical-align:middle;padding-right:22px">
<table role="presentation" width="96" cellpadding="0" cellspacing="0" border="0" style="width:96px;border:1px solid #dbe3eb;border-radius:18px;border-collapse:separate;overflow:hidden;text-align:center;box-shadow:0 4px 14px rgba(30,50,80,.10)">
<tr><td bgcolor="#2e7bb0" style="background:#2e7bb0;color:#ffffff;font-size:11px;line-height:26px;font-weight:700;letter-spacing:0.14em">${esc(d.month.toUpperCase())}</td></tr>
<tr><td style="font-size:44px;line-height:50px;font-weight:600;color:#141a22;letter-spacing:-0.02em;padding-top:2px">${d.day}</td></tr>
<tr><td style="font-size:12px;line-height:14px;font-weight:600;color:#6b7581;padding-bottom:11px">${esc(d.weekday)}</td></tr>
</table>
</td>` : ''}
<td style="vertical-align:middle;text-align:center">
<div style="font-size:12px;line-height:15px;font-weight:500;letter-spacing:0.02em;color:#7a848f">Your First Day</div>
<div style="font-size:26px;line-height:32px;font-weight:650;letter-spacing:-0.02em;color:#141a22;margin-top:3px">${headline}</div>
<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:12px auto 0;border-collapse:collapse"><tr>
${calUrl ? pill(calUrl, 'Add to Calendar') : ''}${remote ? '' : pill(mapsUrl, 'Open in Maps')}
</tr></table>
</td>
</tr></table>
</td></tr>

${h.formsLink ? `<tr><td align="center" style="padding:20px 24px 0;text-align:center;font-family:${FONT}">${button(h.formsLink, 'New Hire Paperwork')}<div style="margin-top:8px;font-size:13px;line-height:18px;color:#6b7581">It takes about 5 minutes.</div></td></tr>` : ''}${h.meetLink ? `<tr><td align="center" style="padding:20px 24px 0;text-align:center;font-family:${FONT}">${button(h.meetLink, 'Add Your Photo and Bio')}<div style="margin-top:8px;font-size:13px;line-height:18px;color:#6b7581">It introduces you to the team.</div></td></tr>` : ''}
<tr><td style="padding:20px 16px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr>${tiles}</tr></table>
</td></tr>

<tr><td style="padding:20px 24px 20px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-family:${FONT}"><tr>
<td width="190" style="width:190px;vertical-align:middle;padding-right:18px;border-right:1px solid #e6ecf2">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr>
<td style="vertical-align:middle;padding-right:12px"><div style="width:46px;height:46px;border-radius:50%;background:#e2eef8;color:#1f6594;font-size:15px;line-height:46px;font-weight:700;text-align:center">${esc(initials(h.manager || 'Pure Dental'))}</div></td>
<td style="vertical-align:middle"><div style="font-size:13px;line-height:17px;color:#5d6773">${d ? `See you on the ${d.nth},` : 'See you soon,'}</div><div style="font-size:16px;line-height:21px;font-weight:600;color:#141a22">${esc(h.manager || 'Pure Dental HR')}</div><div style="font-size:12px;line-height:16px;color:#6b7581">${esc(h.managerTitle || '')}</div></td>
</tr></table>
</td>
<td style="vertical-align:middle;padding-left:18px;font-size:14px;line-height:21px;color:#3d4652;text-align:justify;text-align-last:center;hyphens:none">Sign-in details come in a separate email once your accounts are ready. Questions? Just reply. It reaches ${h.manager ? 'me and&nbsp;HR' : '&nbsp;HR'}.</td>
</tr></table>
</td></tr>
${phone ? `
<tr><td align="center" bgcolor="#f2f7fb" style="text-align:center;background:#f2f7fb;border-top:1px solid #e4ebf2;padding:13px 20px;font-family:${FONT};font-size:14px;line-height:20px;color:#3d4652">
<span style="font-weight:600;color:#141a22">Running late or can&#8217;t find us?</span> Call <a href="${esc(tel)}" style="color:#1f6594;font-weight:600;text-decoration:none;white-space:nowrap">${nb(phone)}</a>
</td></tr>` : ''}

</table>
</td></tr>
</table>
</td></tr></table>
</body></html>`;

  const text = `Welcome to Pure Dental, ${h.first}! Your first day${officeName ? ` at the ${officeName} office` : ''}${d ? ` is ${d.short}` : ' is coming up'}. ${h.formsLink ? `Your new hire paperwork is here: ${h.formsLink} ` : ''}We also emailed you the details. Reply STOP to opt out.`;
  return { subject, html, text };
}

/* The sign-in email: the hire's new Google Workspace login, sent to their personal email
   once the portal has made the account. Same look as the welcome email.
   signin({ first, email, password }, { base }) → { subject, html } */
function signin(h, { base = 'https://peopleportal.puredental.com' } = {}) {
  const url = 'https://accounts.google.com/AccountChooser?Email=' + encodeURIComponent(h.email) + '&continue=' + encodeURIComponent('https://mail.google.com/');
  const row = (label, value, mono) => `<tr><td style="padding:12px 16px;border-top:1px solid #e6ecf2;font-size:12px;line-height:15px;font-weight:500;letter-spacing:0.02em;color:#7a848f;width:150px">${label}</td><td style="padding:12px 16px;border-top:1px solid #e6ecf2;font-size:16px;line-height:22px;font-weight:600;color:#141a22;${mono ? "font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;letter-spacing:0.02em" : ''}">${esc(value)}</td></tr>`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#e8eef4">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">Your Pure Dental email and temporary password</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#e8eef4;border-collapse:collapse;-webkit-font-smoothing:antialiased"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background:#e8eef4;border-collapse:collapse">
<tr><td style="padding:16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border-radius:20px;border-collapse:separate;overflow:hidden;box-shadow:0 2px 6px rgba(30,50,80,.06),0 14px 36px rgba(30,50,80,.10)">
<tr><td align="center" bgcolor="#2775aa" style="text-align:center;background-color:#2775aa;background-image:repeating-linear-gradient(135deg,transparent 0,transparent 18px,rgba(255,255,255,.07) 18px,rgba(255,255,255,.07) 36px),linear-gradient(150deg,#2f80b6,#1d6191);padding:22px 28px 24px;font-family:${FONT};color:#ffffff">
<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;border-collapse:collapse"><tr>
<td style="vertical-align:middle;padding-right:9px">${mailLogo(base)}</td>
<td style="vertical-align:middle;font-size:13px;line-height:16px;font-weight:600;letter-spacing:0.08em;color:#e1eef8">PURE DENTAL</td>
</tr></table>
<div style="font-size:31px;line-height:37px;font-weight:650;letter-spacing:-0.022em;margin-top:14px;color:#ffffff">Your sign-in is ready, ${esc(h.first)}.</div>
<div style="font-size:15px;line-height:22px;color:#cfe2f1;margin-top:6px">Your Pure Dental email, calendar and Google&nbsp;Chat.</div>
</td></tr>
<tr><td style="padding:22px 24px 0;font-family:${FONT}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border:1px solid #e6ecf2;border-radius:14px;overflow:hidden;background:#f2f7fb">
${row('Email', h.email)}${row('Temporary Password', h.password, true)}
</table>
</td></tr>
<tr><td align="center" style="padding:22px 24px 8px;font-family:${FONT}">
<a href="${esc(url)}" style="display:inline-block;padding:13px 30px;border-radius:999px;background:#2e7bb0;color:#ffffff;font-size:16px;line-height:20px;font-weight:600;text-decoration:none">Sign In</a>
</td></tr>
<tr><td align="center" style="padding:6px 24px 22px;font-family:${FONT};font-size:14px;line-height:21px;color:#3d4652;text-align:center">You&#8217;ll choose your own password the first time you sign&nbsp;in.</td></tr>
</table>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
  return { subject: 'Your Pure Dental sign-in', html };
}

/* Sent once the new hire forms are signed: their link again, for their signed copy, and the full
   copies of the notices and policies they read.
   signedForms({ first, link, nj, policies: ['Handbook', …], base }) → { subject, html } */
const NJ_NOTICES = [['Earned Sick Leave', 'earned-sick-leave'], ['Family Leave Insurance', 'family-leave-insurance'], ['Whistleblower Act', 'whistleblower-act']];
function signedForms(h, { base = 'https://peopleportal.puredental.com' } = {}) {
  const root = String(base).replace(/\/+$/, '');
  const api = h.link.replace('/start?', '/api/start?');
  const files = [
    ...((h.policies || []).includes('Handbook') ? [['Handbook', api + '&file=handbook']] : []),
    ...((h.policies || []).includes('Patient Privacy') ? [['Patient Privacy Policy', api + '&file=privacy']] : []),
    ...(h.nj ? NJ_NOTICES.map(([t, f]) => [t, `${root}/media/nj/${f}.pdf`]) : []),
  ];
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#e8eef4">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">Your signed copy is ready</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#e8eef4;border-collapse:collapse;-webkit-font-smoothing:antialiased"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background:#e8eef4;border-collapse:collapse">
<tr><td style="padding:16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border-radius:20px;border-collapse:separate;overflow:hidden;box-shadow:0 2px 6px rgba(30,50,80,.06),0 14px 36px rgba(30,50,80,.10)">
<tr><td align="center" bgcolor="#2775aa" style="text-align:center;background-color:#2775aa;background-image:repeating-linear-gradient(135deg,transparent 0,transparent 18px,rgba(255,255,255,.07) 18px,rgba(255,255,255,.07) 36px),linear-gradient(150deg,#2f80b6,#1d6191);padding:22px 28px 24px;font-family:${FONT};color:#ffffff">
<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;border-collapse:collapse"><tr>
<td style="vertical-align:middle;padding-right:9px">${mailLogo(base)}</td>
<td style="vertical-align:middle;font-size:13px;line-height:16px;font-weight:600;letter-spacing:0.08em;color:#e1eef8">PURE DENTAL</td>
</tr></table>
<div style="font-size:31px;line-height:37px;font-weight:650;letter-spacing:-0.022em;margin-top:14px;color:#ffffff">Your forms are signed, ${esc(h.first)}.</div>
</td></tr>
<tr><td align="center" style="padding:26px 24px ${files.length ? 8 : 26}px;font-family:${FONT};text-align:center">${button(h.link, 'Open Your Forms')}${h.meet ? `<div style="margin-top:16px;font-size:15px;line-height:22px;color:#3d4652">One more thing: <a href="${esc(h.link.replace('/start?', '/meet?'))}" style="color:#1f6594;font-weight:600">Add Your Photo and Bio</a></div>` : ''}</td></tr>
${files.length ? `<tr><td align="center" style="padding:10px 24px 24px;font-family:${FONT};font-size:15px;line-height:28px;text-align:center">${files.map(([t, u]) => `<a href="${esc(u)}" style="color:#1f6594;font-weight:600">${t}</a>`).join('<br>')}</td></tr>` : ''}
</table>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
  return { subject: 'Your Signed New Hire Forms', html };
}

module.exports = { build, signin, signedForms };
