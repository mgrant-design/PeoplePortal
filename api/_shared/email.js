/* api/_shared/email.js — send outbound email as a real Workspace mailbox via the Gmail API.

   Uses a Google Cloud service account with domain-wide delegation, impersonating the
   mailbox that should appear as the sender (GMAIL_SEND_AS). This reuses the Google
   Workspace org already in place for sign-in (api/_shared/auth.js) instead of adding a
   separate email vendor.

   Setup required in Google Workspace admin (one-time, by IT):
     1. Google Cloud Console → create a service account → generate a JSON key.
     2. Workspace Admin Console → Security → API controls → Domain-wide delegation →
        add the service account's Client ID with scope:
          https://www.googleapis.com/auth/gmail.send
          https://www.googleapis.com/auth/gmail.readonly   (reading replies)
     3. Set this env var on the Function App:
          GOOGLE_SERVICE_ACCOUNT_KEY = the full JSON key, as a single-line string
     Mail sends as hr@puredental.com by default; set GMAIL_SEND_AS to override.

   Until GOOGLE_SERVICE_ACCOUNT_KEY is set, sendEmail() resolves with { sent: false,
   reason: 'not configured' } rather than throwing — callers should treat email as
   best-effort, the same way api/applicants treats the Chat webhook. */

const SEND_AS = process.env.GMAIL_SEND_AS || 'hr@puredental.com';

function emailConfigured() {
  return !!process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
}

let cachedClient = null;
function gmailClient() {
  const { google } = require('googleapis');
  if (cachedClient) return cachedClient;
  const key = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_KEY);
  const auth = new google.auth.JWT({
    email: key.client_email,
    key: key.private_key,
    scopes: ['https://www.googleapis.com/auth/gmail.send'],
    subject: SEND_AS,
  });
  cachedClient = google.gmail({ version: 'v1', auth });
  return cachedClient;
}

/* RFC 2822 message, base64url-encoded per the Gmail API's `raw` field. */
function buildRawMessage({ to, cc, from, fromName, replyTo, subject, html }) {
  const headers = [
    `To: ${to}`,
    cc ? `Cc: ${cc}` : null,
    `From: ${fromName ? `"${fromName}" <${from}>` : from}`,
    replyTo ? `Reply-To: ${replyTo}` : null,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset="UTF-8"',
  ].filter(Boolean).join('\r\n');
  const raw = `${headers}\r\n\r\n${html}`;
  return Buffer.from(raw).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/* Send one HTML email. Never throws — returns { sent, reason? } so callers can fall back
   to other notification channels without the whole request failing. `cc` may be a string
   or an array of addresses (e.g. the manager who requested the hire). */
async function sendEmail({ to, cc, subject, html, fromName, replyTo }) {
  if (!to) return { sent: false, reason: 'no recipient' };
  if (!emailConfigured()) return { sent: false, reason: 'not configured' };
  try {
    const gmail = gmailClient();
    const ccStr = Array.isArray(cc) ? cc.filter(Boolean).join(', ') : (cc || '');
    const reply = Array.isArray(replyTo) ? replyTo.filter(Boolean).join(', ') : (replyTo || '');
    const raw = buildRawMessage({ to, cc: ccStr, from: SEND_AS, fromName, replyTo: reply, subject, html });
    const res = await gmail.users.messages.send({ userId: 'me', requestBody: { raw } });
    return { sent: true, ...(res && res.data && res.data.threadId ? { threadId: res.data.threadId } : {}) };
  } catch (e) {
    return { sent: false, reason: e.message };
  }
}

/* ---- reading replies ----
   Uses the gmail.readonly permission with its own sign-in, so sending works without it. Only
   the portal's own mailbox (SEND_AS) is ever read. */
function readerClient() {
  const { google } = require('googleapis');
  const key = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_KEY);
  const auth = new google.auth.JWT({ email: key.client_email, key: key.private_key, scopes: ['https://www.googleapis.com/auth/gmail.readonly'], subject: SEND_AS });
  return { auth, gmail: google.gmail({ version: 'v1', auth }) };
}

let readable = null;   // { ok, at }: asked at most once every five minutes
async function canRead() {
  if (!emailConfigured()) return false;
  if (readable && Date.now() - readable.at < 5 * 60 * 1000) return readable.ok;
  let ok = true;
  try { await readerClient().auth.authorize(); } catch (e) { ok = false; }
  readable = { ok, at: Date.now() };
  return ok;
}

/* the words of a message, without the earlier mail quoted under them */
function plainText(payload) {
  const find = (p, type) => (!p ? null : p.mimeType === type && !p.filename && p.body && p.body.data ? p : (p.parts || []).map(x => find(x, type)).find(Boolean) || null);
  const part = find(payload, 'text/plain') || find(payload, 'text/html');
  if (!part) return '';
  let text = Buffer.from(part.body.data, 'base64').toString('utf8');
  if (part.mimeType === 'text/html') {
    text = text.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '').replace(/<div[^>]*class="?gmail_quote[\s\S]*$/i, '').replace(/<br\s*\/?>|<\/(p|div|li|tr)>/gi, '\n').replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  }
  text = text.replace(/\r/g, '');
  const cuts = [/^On [^\n]*(\n[^\n]*)?wrote:[ \t]*$/m, /^-{2,} ?Original Message ?-{2,}/mi, /^From: [^\n]*\n(Sent|Date): /m, /^>/m].map(re => text.search(re)).filter(i => i > 0);
  return (cuts.length ? text.slice(0, Math.min(...cuts)) : text).trim();
}
const fileNames = (p) => (!p ? [] : [...(p.filename ? [p.filename] : []), ...(p.parts || []).flatMap(fileNames)]);

/* Mail that came back in these threads, except messages already read (`known`, by id).
   → [{ id, threadId, at, from, subject, text, files }]. Bounces and automatic replies are left out. */
async function readReplies({ threads, known, days }) {
  const { gmail } = readerClient();
  const found = [];
  let pageToken;
  do {
    const r = await gmail.users.messages.list({ userId: 'me', q: `-from:${SEND_AS} newer_than:${days}d`, maxResults: 500, ...(pageToken ? { pageToken } : {}) });
    (r.data.messages || []).forEach(m => { if (threads.has(m.threadId) && !known.has(m.id)) found.push(m.id); });
    pageToken = r.data.nextPageToken;
  } while (pageToken);
  const out = [];
  for (const id of found) {
    const { data: m } = await gmail.users.messages.get({ userId: 'me', id, format: 'full' });
    const head = (n) => ((m.payload.headers || []).find(h => h.name.toLowerCase() === n) || {}).value || '';
    const from = head('from');
    if (from.toLowerCase().includes(SEND_AS.toLowerCase()) || /mailer-daemon|postmaster/i.test(from) || !/^(no)?$/i.test(head('auto-submitted').trim())) continue;
    out.push({ id: m.id, threadId: m.threadId, at: Number(m.internalDate) || Date.now(), from, subject: head('subject'), text: plainText(m.payload) || m.snippet || '', files: fileNames(m.payload) });
  }
  return out;
}

module.exports = { sendEmail, emailConfigured, canRead, readReplies, plainText };
