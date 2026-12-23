/* api/_shared/gchat.js — the People Portal Google Chat app: post a card to a space or a message
   to one person, and delete a card it posted. Only api/_shared/outbound.js calls this.

   The app signs in as the service account the portal already uses for email
   (GOOGLE_SERVICE_ACCOUNT_KEY), with the Chat app scope. The Chat app has to be set up in
   that service account's Google Cloud project and added to each space it posts in; the
   steps are in docs/chat-app-setup.md. */

const SCOPE = 'https://www.googleapis.com/auth/chat.bot';
const API = 'https://chat.googleapis.com/v1/';

const appConfigured = () => !!process.env.GOOGLE_SERVICE_ACCOUNT_KEY;

/* "spaces/AAAA…" from what a person pastes: the space's address in the browser
   (chat.google.com/room/AAAA… or mail.google.com/chat/…/space/AAAA…), or the name itself.
   '' when it isn't one. */
function spaceName(v) {
  const m = /(?:^|\/|#)(?:room|space|spaces)\/([A-Za-z0-9_-]{6,})/.exec(String(v || '').trim());
  return m ? 'spaces/' + m[1] : '';
}

let cachedAuth = null;
function auth() {
  if (cachedAuth) return cachedAuth;
  const { google } = require('googleapis');
  const key = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_KEY);
  cachedAuth = new google.auth.JWT({ email: key.client_email, key: key.private_key, scopes: [SCOPE] });
  return cachedAuth;
}
/* The private chat between one person and the Chat app, started if there isn't one → its space.
   Only that person can start it, so the app asks as them (chat.spaces.create); that permission
   is used for nothing else, and the message itself is posted as the app. Throws. */
async function directSpace(email) {
  const { google } = require('googleapis');
  const key = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_KEY);
  const them = new google.auth.JWT({ email: key.client_email, key: key.private_key, scopes: ['https://www.googleapis.com/auth/chat.spaces.create'], subject: email });
  const r = await them.request({ url: API + 'spaces:setup', method: 'POST', data: { space: { spaceType: 'DIRECT_MESSAGE', singleUserBotDm: true } } });
  return r.data.name;
}
const why = (e) => {
  const s = e && e.response && e.response.status;
  return 'chat ' + (s ? s + ' ' : '') + ((e && e.response && e.response.data && e.response.data.error && e.response.data.error.message) || (e && e.message) || 'failed');
};

/* Post one message to a space. `message` is the Chat API message body ({ text } and/or
   { cardsV2 }). → { posted, name? (the message's name, to delete it later), error? }.
   Never throws. */
async function createMessage(space, message) {
  const sp = spaceName(space);
  if (!sp) return { posted: false, error: 'chat · no space set' };
  if (!appConfigured()) return { posted: false, error: 'chat · no app connected' };
  try {
    const r = await auth().request({ url: API + sp + '/messages', method: 'POST', data: message });
    return { posted: true, name: r.data && r.data.name };
  } catch (e) { return { posted: false, error: why(e) }; }
}

/* Delete a message the app posted, by its name ("spaces/…/messages/…").
   → { deleted, gone? (it was already gone), error? }. Never throws. */
async function deleteMessage(name) {
  if (!/^spaces\/[^/]+\/messages\/[^/]+$/.test(String(name || ''))) return { deleted: false, error: 'chat · no message to delete' };
  if (!appConfigured()) return { deleted: false, error: 'chat · no app connected' };
  try {
    await auth().request({ url: API + name, method: 'DELETE' });
    return { deleted: true };
  } catch (e) {
    if (e && e.response && e.response.status === 404) return { deleted: false, gone: true };
    return { deleted: false, error: why(e) };
  }
}

/* The spaces the app has been added to → [{ name: "spaces/…", displayName }], A to Z.
   Throws when Chat cannot be reached. */
async function listSpaces() {
  const out = [];
  let pageToken = '';
  do {
    const r = await auth().request({ url: API + 'spaces', method: 'GET', params: { pageSize: 200, ...(pageToken ? { pageToken } : {}) } });
    ((r.data && r.data.spaces) || []).forEach(s => { if (s.spaceType === 'SPACE' && s.displayName) out.push({ name: s.name, displayName: s.displayName }); });
    pageToken = (r.data && r.data.nextPageToken) || '';
  } while (pageToken);
  return out.sort((a, b) => a.displayName.localeCompare(b.displayName, 'en', { sensitivity: 'base' }));
}

module.exports = { directSpace, appConfigured, spaceName, createMessage, deleteMessage, listSpaces };
