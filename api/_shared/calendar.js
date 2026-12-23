/* api/_shared/calendar.js — the portal's own Google calendar: the interviews and calls it
   schedules, with the people in them invited. Only api/_shared/outbound.js calls this.

   The permission (calendar.events) covers every calendar in the company; this file only ever
   signs in as the portal's own mailbox (GMAIL_SEND_AS), so no one else's calendar is read or
   written. Invitations go on people's calendars without Google sending an email. */

const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const ZONE = 'America/New_York';
const configured = () => !!(process.env.GOOGLE_SERVICE_ACCOUNT_KEY && process.env.GMAIL_SEND_AS);

let cachedAuth = null;
function auth() {
  if (cachedAuth) return cachedAuth;
  const { google } = require('googleapis');
  const key = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_KEY);
  cachedAuth = new google.auth.JWT({ email: key.client_email, key: key.private_key, scopes: ['https://www.googleapis.com/auth/calendar.events'], subject: process.env.GMAIL_SEND_AS });
  return cachedAuth;
}
/* 'YYYY-MM-DD' and 'HH:MM', so many minutes later: the clock time, whatever the zone */
const later = (day, time, minutes) => new Date(Date.parse(`${day}T${time}:00Z`) + minutes * 60000).toISOString().slice(0, 19);

/* Make an event, or change the one with this id. day and time are Eastern; an event lasts an hour unless told.
   meet: give it a Google Meet link. → { id, meet }. Throws when Google refuses it. */
async function put({ id, title, notes, where, day, time, minutes = 60, guests, meet }) {
  const data = { summary: title, description: notes || '', location: where || '', attendees: (guests || []).map(email => ({ email })), guestsCanInviteOthers: true,
    start: { dateTime: `${day}T${time}:00`, timeZone: ZONE }, end: { dateTime: later(day, time, minutes), timeZone: ZONE } };
  const want = (e) => { if (meet && !(e && e.hangoutLink)) data.conferenceData = { createRequest: { requestId: 'pd' + Date.now() + Math.random().toString(36).slice(2, 8), conferenceSolutionKey: { type: 'hangoutsMeet' } } }; };
  const q = '?conferenceDataVersion=1&sendUpdates=none';
  if (id) {
    try {
      const { data: had } = await auth().request({ method: 'GET', url: `${API}/${encodeURIComponent(id)}` });
      if (had && had.status !== 'cancelled') { want(had); const r = await auth().request({ method: 'PATCH', url: `${API}/${encodeURIComponent(id)}${q}`, data }); return { id: r.data.id, meet: r.data.hangoutLink || '' }; }
    } catch (e) { if (!(e.response && [404, 410].includes(e.response.status))) throw e; }   // taken off the calendar by hand: a new one is made
  }
  want(null);
  const r = await auth().request({ method: 'POST', url: API + q, data });
  return { id: r.data.id, meet: r.data.hangoutLink || '' };
}
/* Take an event off. One already gone is fine. */
async function remove(id) {
  try { await auth().request({ method: 'DELETE', url: `${API}/${encodeURIComponent(id)}?sendUpdates=none` }); }
  catch (e) { if (!(e.response && [404, 410].includes(e.response.status))) throw e; }
}

module.exports = { configured, put, remove };
