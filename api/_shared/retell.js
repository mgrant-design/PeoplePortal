/* api/_shared/retell.js — Riley's phone calls, through Retell.

   signed(raw, signature) → true when a webhook body really came from Retell. Retell signs
     it "v=<ms>,d=<hex HMAC-SHA256 of body + ms>" with the API key, and a signature older
     than five minutes is refused.
   api(method, path, body) → a Retell API call; throws with Retell's answer when it fails.

   Setting: RETELL_API_KEY. */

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

module.exports = { signed, api };
