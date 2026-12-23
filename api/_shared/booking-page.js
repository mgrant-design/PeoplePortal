/* api/_shared/booking-page.js — someone's Google Calendar booking page: its open times, read the
   way the page itself reads them. Google has no official way to ask for these, so a change on
   their side makes slots() throw and the caller shows Google's own page instead.

   Each person's page is saved once: { link, also } in userSettings, beside their settings.
   `also` is who else is in those interviews. */

const { cosmos, strip, collPath } = require('./cosmos');

const COLL = collPath('userSettings');
const RPC = 'https://calendar-pa.clients6.google.com/$rpc/google.internal.calendar.v1.AppointmentBookingService/ListAvailableSlots';
const PAGE = 'https://calendar.google.com/calendar/appointments/schedules/';
const ZONE = 'America/New_York';
const WEEKS = 8;
const docId = (empId) => 'booking-' + empId;

/* only Google's own two addresses for these pages are ever opened */
function pageLink(text) {
  let u;
  try { u = new URL(String(text || '').trim()); } catch (e) { return ''; }
  if (u.protocol !== 'https:' || u.port || u.username) return '';
  if (u.hostname === 'calendar.app.google' && /^\/[\w-]{6,60}$/.test(u.pathname)) return u.origin + u.pathname;
  const m = u.hostname === 'calendar.google.com' && /\/appointments\/(?:schedules\/)?([\w-]{20,200})\/?$/.exec(u.pathname);
  return m ? PAGE + m[1] : '';
}

async function load(empId) {
  const r = await cosmos({ verb: 'GET', resId: `${COLL}/docs/${docId(empId)}`, path: `/${COLL}/docs/${docId(empId)}`, partitionKey: empId });
  if (r.status === 404) return null;
  if (r.status !== 200) throw new Error('booking page read failed: ' + r.status);
  const d = strip(r.body);
  return d.kind === 'booking' ? { link: d.link || '', also: d.also || [] } : null;
}
async function save(empId, { link, also }) {
  const doc = { id: docId(empId), empId, kind: 'booking', link, also, updatedAt: new Date().toISOString() };
  const r = await cosmos({ verb: 'POST', resId: COLL, path: `/${COLL}/docs`, body: doc, partitionKey: empId, upsert: true });
  if (r.status !== 200 && r.status !== 201) throw new Error('booking page write failed: ' + r.status);
  return { link, also };
}

const net = (url, o = {}) => fetch(url, { ...o, signal: AbortSignal.timeout(8000) });
const pages = new Map();   // link → { id, key, at }
async function open(link) {
  const had = pages.get(link);
  if (had && Date.now() - had.at < 3600000) return had;
  const r = await net(link), html = await r.text();
  const id = (/\/schedules\/([\w-]{20,200})/.exec(r.url) || [])[1], keys = [...new Set(html.match(/AIza[\w-]{35}/g) || [])];
  if (!r.ok || !id || !keys.length) throw new Error('booking page not readable: ' + r.status);
  const got = { id, keys, at: Date.now() };
  pages.set(link, got);
  return got;
}
/* an instant as an Eastern { day: 'YYYY-MM-DD', time: 'HH:MM' } */
function eastern(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
/* The open times for the coming weeks → [{ day, time, minutes }], oldest first. Throws when they can't be read. */
async function slots(link, now = Date.now()) {
  const page = await open(link), from = Math.floor(now / 1000);
  let last = '';
  for (const key of page.keys) {
    const r = await net(RPC, { method: 'POST', headers: { 'content-type': 'application/json+protobuf', 'x-goog-api-key': key, origin: 'https://calendar.google.com', referer: 'https://calendar.google.com/' },
      body: JSON.stringify([null, null, page.id, null, [[from], [from + WEEKS * 7 * 86400]]]) });
    if (!r.ok) { last = r.status; continue; }
    const rows = ((await r.json()) || [])[0] || [];
    return rows.map(x => { const at = Number(x[0][0][0]) * 1000, minutes = Number(x[0][1]); if (!(at > 0) || !(minutes > 0)) throw new Error('booking page times not understood'); return { at, minutes }; })
      .filter(x => x.at > now).sort((a, b) => a.at - b.at).map(x => ({ ...eastern(x.at), minutes: x.minutes }));
  }
  pages.delete(link);
  throw new Error('booking page times refused: ' + last);
}
/* Google's own page, for showing inside ours */
const embed = async (link) => PAGE + (await open(link)).id + '?gv=true';

module.exports = { pageLink, load, save, slots, embed, eastern };
