/* api/_shared/workspace.js — makes a new hire's Google Workspace account: the user, their
   organizational unit, their groups and their license, through Google's admin APIs.

   Signs in as the service account the portal already uses (GOOGLE_SERVICE_ACCOUNT_KEY),
   acting for a Workspace administrator (GOOGLE_ADMIN_EMAIL). One-time setup by a Workspace
   super admin: Admin console → Security → API controls → Domain-wide delegation → the
   portal's service account → add these scopes:
     https://www.googleapis.com/auth/admin.directory.user
     https://www.googleapis.com/auth/admin.directory.group.member
     https://www.googleapis.com/auth/apps.licensing

   Only the onboarding run makes accounts, and only on the live site: in Test mode nothing is
   created (api/_shared/onboarding.js). The daily read of the Systems card (_shared/systems.js)
   lists them. */

const crypto = require('crypto');

const SCOPES = [
  'https://www.googleapis.com/auth/admin.directory.user',
  'https://www.googleapis.com/auth/admin.directory.group.member',
  'https://www.googleapis.com/auth/apps.licensing',
];
const DIRECTORY = 'https://admin.googleapis.com/admin/directory/v1/';
const LICENSING = 'https://licensing.googleapis.com/apps/licensing/v1/product/Google-Apps/sku/';
const SKU = { 'Business Starter': '1010020027', 'Business Standard': '1010020028' };

const configured = () => !!(process.env.GOOGLE_SERVICE_ACCOUNT_KEY && process.env.GOOGLE_ADMIN_EMAIL);

let cachedAuth = null;
function auth() {
  if (cachedAuth) return cachedAuth;
  const { google } = require('googleapis');
  const key = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_KEY);
  cachedAuth = new google.auth.JWT({ email: key.client_email, key: key.private_key, scopes: SCOPES, subject: process.env.GOOGLE_ADMIN_EMAIL });
  return cachedAuth;
}
const status = (e) => e && e.response && e.response.status;
const why = (e) => 'google · ' + (status(e) ? status(e) + ' ' : '') + String((e && e.response && e.response.data && e.response.data.error && e.response.data.error.message) || (e && e.message) || 'failed').toLowerCase();

/* a temporary password the hire changes the first time they sign in */
function tempPassword() {
  const words = crypto.randomBytes(9).toString('base64').replace(/[+/=]/g, '').slice(0, 10);
  return 'Pd-' + words + '!' + (crypto.randomInt(10, 99));
}

/* plan: { email, first, last, ou, groups: ['clinical@puredental.com'], sku: 'Business Starter' }
   → { outcome: 'created', password } | { outcome: 'exists' } | { outcome: 'failed', reason }.
   Never throws. An account that already exists is left as it is. */
async function createAccount(plan) {
  if (!configured()) return { outcome: 'failed', reason: 'google · no admin connected' };
  const a = auth();
  try {
    await a.request({ url: DIRECTORY + 'users/' + encodeURIComponent(plan.email), method: 'GET' });
    return { outcome: 'exists' };
  } catch (e) {
    if (status(e) !== 404) return { outcome: 'failed', reason: why(e) };
  }
  const password = tempPassword();
  try {
    await a.request({ url: DIRECTORY + 'users', method: 'POST', data: {
      primaryEmail: plan.email, name: { givenName: plan.first, familyName: plan.last },
      password, changePasswordAtNextLogin: true, orgUnitPath: plan.ou || '/',
    } });
  } catch (e) { return { outcome: 'failed', reason: why(e) }; }
  // the account exists now: a group or license that fails is reported, and the account stays
  const problems = [];
  for (const g of plan.groups || []) {
    try { await a.request({ url: DIRECTORY + 'groups/' + encodeURIComponent(g) + '/members', method: 'POST', data: { email: plan.email, role: 'MEMBER' } }); }
    catch (e) { if (status(e) !== 409) problems.push(g + ': ' + why(e)); }
  }
  if (plan.sku && SKU[plan.sku]) {
    try { await a.request({ url: LICENSING + SKU[plan.sku] + '/user', method: 'POST', data: { userId: plan.email } }); }
    catch (e) { if (status(e) !== 409) problems.push('license: ' + why(e)); }
  }
  return { outcome: 'created', password, problems };
}

/* every account → [{ emails: [main address, aliases], status: 'Active' | 'Suspended' | 'Archived',
   last: the day of the last sign-in, or '' for never }] */
async function listAccounts() {
  const out = [], day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
  let page = '';
  do {
    const r = await auth().request({ url: DIRECTORY + 'users', method: 'GET', params: { customer: 'my_customer', maxResults: 500, fields: 'nextPageToken,users(primaryEmail,aliases,suspended,archived,lastLoginTime)', ...(page ? { pageToken: page } : {}) } })
      .catch(e => { throw new Error(why(e)); });
    (r.data.users || []).forEach(u => {
      const at = Date.parse(u.lastLoginTime || '');
      out.push({ emails: [u.primaryEmail, ...(u.aliases || [])], status: u.archived ? 'Archived' : u.suspended ? 'Suspended' : 'Active', last: at > 0 ? day.format(new Date(at)) : '' });
    });
    page = r.data.nextPageToken || '';
  } while (page);
  return out;
}

module.exports = { configured, createAccount, listAccounts, SKU };
