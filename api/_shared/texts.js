/* api/_shared/texts.js — the notification texts, word for word as registered with the text
   service. A text with other wording is outside that registration, so every endpoint
   builds its text here and nowhere else. Only the parts in ${} change per person. */

const { dayLabel } = require('./approvals-text');

/* '09:00' → '9:00 AM' */
function clock(t) {
  const [h, m] = String(t || '').split(':').map(Number);
  if (isNaN(h)) return String(t || '');
  return `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

/* the portal's address for links in texts and emails: the PORTAL_URL setting, else the
   address the request came in on. '' when neither is known, and then no link is sent. */
function siteOrigin(req) {
  const host = (req && req.headers && (req.headers['x-forwarded-host'] || req.headers.host)) || '';
  return String(process.env.PORTAL_URL || (host ? `https://${host}` : '')).replace(/\/+$/, '');
}
/* where a text's link opens (app.jsx reads the same words from the address) */
const PAGES = { schedule: '/schedule', requests: '/requests', todo: '/todo' };
const pageLink = (req, page) => { const o = siteOrigin(req); return o ? o + PAGES[page] : ''; };

/* the mobile number on a person's record */
const mobileOf = (e) => (e && (e.mobile || e.personalPhone || e.phone || e.cell)) || '';

/* the requests that get a text when they are decided, and what the text calls them */
const REQUEST_TYPE = { timeoff: 'time off', swapOffer: 'shift offer', swapAccept: 'shift swap' };
/* the day or days a request is for, as the text says them */
function requestWhen(record) {
  const p = record.payload || {};
  if (record.kind === 'timeoff') return p.start === p.end || !p.end ? dayLabel(p.start) : `${dayLabel(p.start)} to ${dayLabel(p.end)}`;
  return dayLabel((p.shift || {}).date);
}

const schedulePublished = ({ weekKey, link }) => `Your Pure Dental schedule for the week of ${dayLabel(weekKey)} is published. View your shifts: ${link}`;
const shiftChanged = ({ date, start, end, office, link }) => `Your Pure Dental shift on ${dayLabel(date)} has changed. It is now ${clock(start)} to ${clock(end)} at ${office}. Details: ${link}`;
const requestDecided = ({ type, when, outcome, link }) => `Your Pure Dental ${type} request for ${when} was ${outcome}. Details: ${link}`;
const offerReady = ({ position, link }) => `Your offer from Pure Dental for the ${position} position is ready, and we also emailed it to you. Review it here: ${link} Reply STOP to opt out.`;

module.exports = { clock, siteOrigin, pageLink, mobileOf, REQUEST_TYPE, requestWhen, schedulePublished, shiftChanged, requestDecided, offerReady };
