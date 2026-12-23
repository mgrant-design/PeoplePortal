/* api/_shared/retell.js — Riley's phone calls, through Retell.

   signed(raw, signature) → true when a webhook body really came from Retell. Retell signs
     it "v=<ms>,d=<hex HMAC-SHA256 of body + ms>" with the API key, and a signature older
     than five minutes is refused.
   api(method, path, body) → a Retell API call; throws with Retell's answer when it fails.

   callingTime(now, firstDay) → when a live welcome call may ring: `now` inside calling hours
     (weekdays 9 AM to 7 PM Eastern), else the next opening; null when that opening would be
     at or after the hire's first day (`firstDay`, a timestamp), so the call is skipped.
   firstDayAt(start, arrival) → that timestamp, from '2027-01-05' and '8:00 AM' (Eastern).
   nextBusinessDay(now) → the weekday name of the next business day, for Riley to offer.
   configured() → true once the key, the number and Riley's agent are all set.

   Settings: RETELL_API_KEY, RETELL_FROM_NUMBER, RETELL_AGENT_ID. */

const crypto = require('crypto');

const key = () => (process.env.RETELL_API_KEY || '').trim();

function signed(raw, sig) {
  const m = /^v=(\d+),d=([0-9a-f]{64})$/i.exec(String(sig || ''));
  if (!m || !key()) return false;
  if (Math.abs(Date.now() - Number(m[1])) > 5 * 60 * 1000) return false;
  const want = crypto.createHmac('sha256', key()).update(raw + m[1]).digest();
  const got = Buffer.from(m[2], 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

async function api(method, path, body) {
  const r = await fetch('https://api.retellai.com' + path, {
    method,
    headers: { Authorization: 'Bearer ' + key(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Retell ${path} ${r.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

function configured() {
  return !!(key() && (process.env.RETELL_FROM_NUMBER || '').trim() && (process.env.RETELL_AGENT_ID || '').trim());
}

/* ---- calling hours, in Eastern time ---- */
const TZ = 'America/New_York';
const OPEN = 9, CLOSE = 19;          // 9 AM to 7 PM
/* the Eastern wall clock at a timestamp → { y, mo, d, h, mi, dow } (dow 0 = Sunday) */
function eastern(ts) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short', hourCycle: 'h23' })
    .formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}
/* the timestamp of an Eastern wall-clock time */
function fromEastern(y, mo, d, h, mi) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const e = eastern(guess);
  const off = Date.UTC(e.y, e.mo - 1, e.d, e.h, e.mi) - guess;
  const ts = guess - off;
  const e2 = eastern(ts);                                   // across a clock change, settle once more
  return ts - (Date.UTC(e2.y, e2.mo - 1, e2.d, e2.h, e2.mi) - Date.UTC(y, mo - 1, d, h, mi));
}
function firstDayAt(start, arrival) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(start || ''));
  if (!m) return null;
  const t = /^(\d{1,2})(?::(\d{2}))?\s*([AP]M)?/i.exec(String(arrival || '').trim()) || [];
  let h = t[1] ? +t[1] : 8; const mi = t[2] ? +t[2] : 0;
  if (t[3] && /pm/i.test(t[3]) && h < 12) h += 12;
  if (t[3] && /am/i.test(t[3]) && h === 12) h = 0;
  return fromEastern(+m[1], +m[2], +m[3], h, mi);
}
function callingTime(now, firstDay) {
  let at = null;
  for (let i = 0; i < 10 && at === null; i++) {
    const e = eastern(now + i * 86400000);
    if (e.dow === 0 || e.dow === 6) continue;
    const open = fromEastern(e.y, e.mo, e.d, OPEN, 0), close = fromEastern(e.y, e.mo, e.d, CLOSE, 0);
    if (i === 0 && now >= open && now < close) at = now;
    else if (now < open) at = open;
  }
  if (at === null || (firstDay && at >= firstDay)) return null;
  return at;
}

/* the weekday name of the next business day after `now` (Eastern), e.g. 'Monday' */
function nextBusinessDay(now) {
  for (let i = 1; i < 8; i++) {
    const e = eastern(now + i * 86400000);
    if (e.dow !== 0 && e.dow !== 6) return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][e.dow];
  }
  return '';
}

/* 'Tuesday, Dec 29' for '2026-12-29' */
const dayName = (day) => { const d = new Date(day + 'T12:00:00Z'); return Number.isNaN(+d) ? '' : d.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric' }); };

module.exports = { dayName, signed, api, configured, callingTime, firstDayAt, nextBusinessDay };
