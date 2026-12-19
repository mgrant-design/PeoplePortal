/* api/_shared/sms.js — text messages through the text service, using the settings
   TWILIO_ACCOUNT_SID and TWILIO_FROM, plus a sign-in: the portal's own key
   (TWILIO_API_KEY_SID and TWILIO_API_KEY_SECRET), or else the account's main token
   (TWILIO_AUTH_TOKEN). The key is used when both are set, because it can be switched off
   without touching anything else on the account. With no sign-in set, nothing is sent. */

const https = require('https');

/* a US number in any common form → +1XXXXXXXXXX, or '' when it isn't one */
function normPhone(p) {
  const raw = String(p || '').trim();
  if (!raw) return '';
  if (raw.startsWith('+')) { const d = raw.replace(/[^\d]/g, ''); return d.length >= 10 ? '+' + d : ''; }
  const d = raw.replace(/[^\d]/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d[0] === '1') return '+' + d;
  return '';
}

/* login is "name:password" for the text service: the key and its secret, else the account and its token */
const settings = () => {
  const e = process.env;
  const sid = e.TWILIO_ACCOUNT_SID || '';
  const login = (e.TWILIO_API_KEY_SID && e.TWILIO_API_KEY_SECRET) ? `${e.TWILIO_API_KEY_SID}:${e.TWILIO_API_KEY_SECRET}`
    : (e.TWILIO_AUTH_TOKEN ? `${sid}:${e.TWILIO_AUTH_TOKEN}` : '');
  return { sid, login, from: e.TWILIO_FROM || '' };
};
const smsConfigured = () => { const s = settings(); return !!(s.sid && s.login && s.from); };

function post(url, headers, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const rq = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: 'POST', headers: { 'Content-Length': Buffer.byteLength(body), ...headers } },
      (res) => { res.on('data', () => {}); res.on('end', () => resolve(res.statusCode)); });
    rq.on('error', reject);
    rq.setTimeout(8000, () => rq.destroy(new Error('the text service did not answer in time')));
    rq.write(body); rq.end();
  });
}

/* → { sent: true } or { sent: false, reason }. Never throws. */
async function sendSms({ to, body }) {
  const { sid, login, from } = settings();
  if (!(sid && login && from)) return { sent: false, reason: 'not configured' };
  const phone = normPhone(to);
  if (!phone) return { sent: false, reason: 'no mobile number on file' };
  try {
    const status = await post(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
      { Authorization: 'Basic ' + Buffer.from(login).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
      new URLSearchParams({ To: phone, From: from, Body: String(body || '') }).toString());
    return status >= 200 && status < 300 ? { sent: true } : { sent: false, reason: 'the text service answered ' + status };
  } catch (e) { return { sent: false, reason: e.message }; }
}

/* GET a JSON answer from the text service → the parsed body, or null on any failure */
function getJson(url, headers) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const rq = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: 'GET', headers }, (res) => {
      let raw = '';
      res.on('data', (d) => { raw += d; });
      res.on('end', () => { try { resolve(res.statusCode === 200 ? JSON.parse(raw) : null); } catch (e) { resolve(null); } });
    });
    rq.on('error', () => resolve(null));
    rq.setTimeout(8000, () => rq.destroy(new Error('timeout')));
    rq.end();
  });
}

/* Where the portal's registration stands with the text service ('VERIFIED' once approved,
   'IN_PROGRESS' while it is reviewed, 'FAILED' if it is turned down), asked of the service
   itself, so nothing has to be switched on by hand the day it is approved. Until then the
   carriers block every text from the number. The answer is kept for five minutes while
   waiting and six hours once approved. '' when the service could not be asked. */
let registration = { at: 0, status: '' };
async function registrationStatus() {
  const { sid, login } = settings();
  const service = process.env.TWILIO_MESSAGING_SERVICE_SID || '';
  if (!(sid && login && service)) return '';
  if (Date.now() - registration.at < (registration.status === 'VERIFIED' ? 6 * 60 : 5) * 60 * 1000) return registration.status;
  const body = await getJson(`https://messaging.twilio.com/v1/Services/${encodeURIComponent(service)}/Compliance/Usa2p`, { Authorization: 'Basic ' + Buffer.from(login).toString('base64') });
  if (!body || !Array.isArray(body.compliance)) return '';
  const all = body.compliance.map(c => String((c && c.campaign_status) || ''));
  registration = { at: Date.now(), status: all.includes('VERIFIED') ? 'VERIFIED' : (all[0] || 'NONE') };
  return registration.status;
}
/* approved? A failed check counts as not approved, which can only make the portal send less. */
const approved = async () => (await registrationStatus()) === 'VERIFIED';

/* One text as the text service holds it, by its id ("SM…"), or null when it has none by
   that id. → { from, to, body, inbound, at } */
async function fetchMessage(messageSid) {
  const { sid, login } = settings();
  if (!(sid && login) || !/^(SM|MM)[0-9a-f]{32}$/i.test(String(messageSid || ''))) return null;
  const m = await getJson(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages/${messageSid}.json`, { Authorization: 'Basic ' + Buffer.from(login).toString('base64') });
  if (!m || !m.sid) return null;
  const when = Date.parse(m.date_sent || m.date_created || '');
  return { from: normPhone(m.from), to: normPhone(m.to), body: String(m.body || ''), inbound: m.direction === 'inbound', at: new Date(Number.isFinite(when) ? when : Date.now()).toISOString() };
}

module.exports = { sendSms, smsConfigured, approved, registrationStatus, normPhone, fetchMessage };
