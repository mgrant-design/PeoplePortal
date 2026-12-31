/* api/_shared/paychex.js — the connection to Paychex Flex (developer.paychex.com), used by the daily read
   (_shared/systems.js) and by what is sent for a new hire (_shared/paychexsend.js).

   PAYCHEX_CLIENT_ID and PAYCHEX_CLIENT_SECRET are the key. A company with a key of its own is added beside
   them as PAYCHEX_CLIENT_ID_2 and PAYCHEX_CLIENT_SECRET_2, then _3, up to _9. One key can also open several
   companies. */

const BASE = 'https://api.paychex.com', WAIT = 15000;
const KEYS = ['', ...[2, 3, 4, 5, 6, 7, 8, 9].map(n => '_' + n)];
const keys = () => KEYS.map(k => ({ id: process.env['PAYCHEX_CLIENT_ID' + k], secret: process.env['PAYCHEX_CLIENT_SECRET' + k] })).filter(k => k.id && k.secret);
const configured = () => keys().length > 0;

/* what went wrong, in Paychex's words. Its messages can repeat the value that was sent, so numbers are taken out.
   refused: Paychex read it and said no. Anything else can work later */
class PaychexError extends Error {
  constructor(message, { status = 0, code = '' } = {}) { super(message); this.status = status; this.code = code; this.refused = [400, 403, 404, 406, 409, 415, 422].includes(status) && code !== 'API-10'; }
}
const cleaned = (t) => String(t || '').replace(/\d[\d-]{2,}\d/g, '•••').replace(/\s+/g, ' ').trim().slice(0, 240);
function problemOf(status, body) {
  const e = (body && Array.isArray(body.errors) && body.errors[0]) || {};
  return new PaychexError(cleaned([e.description, e.resolution].filter(Boolean).join(' ')) || 'Paychex answered ' + status, { status, code: String(e.code || '') });
}

async function signIn(key) {
  const form = new URLSearchParams({ grant_type: 'client_credentials', client_id: key.id, client_secret: key.secret });
  const r = await fetch(BASE + '/auth/oauth/v2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString(), signal: AbortSignal.timeout(WAIT) });
  const token = r.ok ? ((await r.json()) || {}).access_token : '';
  if (!token) throw new PaychexError('Paychex refused the key', { status: r.status });
  return token;
}

/* → what is in the answer's content. Nothing there (404 on a read) is an empty list.
   type: the kind of record, for the calls that need Paychex's own name for it */
async function call(token, method, path, { body, type = 'application/json', id } = {}) {
  let r, got = null;
  try {
    r = await fetch(BASE + path, { method, signal: AbortSignal.timeout(WAIT),
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', ...(body ? { 'Content-Type': type } : {}), ...(id ? { 'X-payx-client-correlationId': id } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    got = await r.json().catch(() => null);   // a finished DELETE or an outage has no JSON in it
  } catch (e) { throw new PaychexError('Paychex didn’t answer'); }
  if (method === 'GET' && r.status === 404) return [];
  /* 207 is an answer with an error in it */
  if (!r.ok || r.status === 207 || (got && Array.isArray(got.errors) && got.errors.length)) throw problemOf(r.ok ? 400 : r.status, got);
  return (got && got.content) || [];
}
const get = (token, path) => call(token, 'GET', path);

/* every company the keys open: [{ id, name, token }], each once */
async function companies() {
  const out = [];
  for (const key of keys()) {
    const token = await signIn(key);
    for (const c of await get(token, '/companies')) if (!out.some(x => x.id === c.companyId)) out.push({ id: c.companyId, name: c.legalName || c.displayId || '', token });
  }
  return out;
}

module.exports = { configured, companies, call, get, PaychexError };
