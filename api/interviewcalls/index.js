/* api/interviewcalls/index.js — POST, once each weekday from a GitHub Actions timer
   (.github/workflows/interview-calls.yml): Riley calls the applicants whose interview is the
   next business day (_shared/interviewcalls.js). Places no calls until INTERVIEW_CALLS is "on".
   Guarded by the same secret as the daily cleanup, RETENTION_JOB_SECRET. */

const crypto = require('crypto');
const calls = require('../_shared/interviewcalls');

const same = (a, b) => { const h = (v) => crypto.createHash('sha256').update(String(v)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
module.exports = async function (context, req) {
  const headers = { 'Content-Type': 'application/json' };
  const secret = process.env.RETENTION_JOB_SECRET || '';
  if (!secret || !same((req.headers || {})['x-retention-secret'] || '', secret)) { context.res = { status: 401, headers, body: { error: 'Not authorized' } }; return; }
  try {
    const done = await calls.run(context);
    (done.errors || []).forEach(e => context.log.error('interviewcalls', e));
    context.res = { status: done.errors && done.errors.length ? 500 : 200, headers, body: { on: done.on, placed: done.placed, notPlaced: done.notPlaced || 0, errors: (done.errors || []).length } };
  } catch (e) { context.log.error('interviewcalls', e); context.res = { status: 500, headers, body: { error: 'The calls did not run' } }; }
};
