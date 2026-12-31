/* api/onboardingdaily/index.js — POST, once each morning from a GitHub Actions timer
   (.github/workflows/onboarding-daily.yml): the text to a new hire who left a question unanswered
   (_shared/latetext.js), the exclusion lists (_shared/exclusions.js), and new hires on their way into Paychex
   (_shared/paychexsend.js). Guarded by the same secret as the daily cleanup, RETENTION_JOB_SECRET. */

const crypto = require('crypto');
const late = require('../_shared/latetext');
const db = require('../_shared/cosmos');
const onboarding = require('../_shared/onboarding');
const paychexsend = require('../_shared/paychexsend');
const { broadcast } = require('../_shared/push');

const same = (a, b) => { const h = (v) => crypto.createHash('sha256').update(String(v)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };

module.exports = async function (context, req) {
  const headers = { 'Content-Type': 'application/json' };
  const secret = process.env.RETENTION_JOB_SECRET || '';
  if (!secret || !same((req.headers || {})['x-retention-secret'] || '', secret)) { context.res = { status: 401, headers, body: { error: 'Not authorized' } }; return; }
  try {
    const texts = await late.remind(context, { base: process.env.PORTAL_URL || 'https://peopleportal.puredental.com' });
    const lists = await onboarding.dailyExclusions(context, await db.loadRosterAndSupport());
    const payroll = await paychexsend.daily(context);
    if (texts || lists) broadcast(context, 'onboarding-changed', {});
    context.res = { status: 200, headers, body: { texts, lists, payroll } };
  } catch (e) { context.log.error('onboardingdaily', e); context.res = { status: 500, headers, body: { error: 'The daily onboarding work did not finish' } }; }
};
