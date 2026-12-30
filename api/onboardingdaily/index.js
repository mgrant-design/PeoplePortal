/* api/onboardingdaily/index.js — POST, once each morning from a GitHub Actions timer
   (.github/workflows/onboarding-daily.yml): the text to a new hire who left a question unanswered
   (_shared/latetext.js). Guarded by the same secret as the daily cleanup, RETENTION_JOB_SECRET. */

const crypto = require('crypto');
const late = require('../_shared/latetext');
const { broadcast } = require('../_shared/push');

const same = (a, b) => { const h = (v) => crypto.createHash('sha256').update(String(v)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };

module.exports = async function (context, req) {
  const headers = { 'Content-Type': 'application/json' };
  const secret = process.env.RETENTION_JOB_SECRET || '';
  if (!secret || !same((req.headers || {})['x-retention-secret'] || '', secret)) { context.res = { status: 401, headers, body: { error: 'Not authorized' } }; return; }
  try {
    const texts = await late.remind(context, { base: process.env.PORTAL_URL || 'https://peopleportal.puredental.com' });
    if (texts) broadcast(context, 'onboarding-changed', {});
    context.res = { status: 200, headers, body: { texts } };
  } catch (e) { context.log.error('onboardingdaily', e); context.res = { status: 500, headers, body: { error: 'The daily onboarding work did not finish' } }; }
};
