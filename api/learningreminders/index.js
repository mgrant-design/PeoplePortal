/* api/learningreminders/index.js — POST, once a day from a GitHub Actions timer
   (.github/workflows/learning-reminders.yml): tells people about new and upcoming training
   (_shared/learning.js remind). more: true means the time ran out and it should be called
   again. Guarded by the same secret as the daily cleanup, RETENTION_JOB_SECRET. */

const crypto = require('crypto');
const db = require('../_shared/cosmos');
const learning = require('../_shared/learning');
const { accessFor } = require('../_shared/caller');

const same = (a, b) => { const h = (v) => crypto.createHash('sha256').update(String(v)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };

module.exports = async function (context, req) {
  const headers = { 'Content-Type': 'application/json' };
  const secret = process.env.RETENTION_JOB_SECRET || '';
  if (!secret || !same((req.headers || {})['x-retention-secret'] || '', secret)) { context.res = { status: 401, headers, body: { error: 'Not authorized' } }; return; }
  try {
    const { employees, support } = await db.loadRosterAndSupport();
    const flags = (support && support.flags) || {};
    if (flags.library === false) { context.res = { status: 200, headers, body: { sent: 0, more: false, off: true } }; return; }
    const isManager = (e) => { const { caps } = accessFor(e, { employees, support }); return caps.viewAll || caps.viewTeam; };
    const r = await learning.remind(context, { list: await learning.trainings(), roster: employees, isManager });
    r.errors.forEach(e => context.log.error('learningreminders', e));
    context.res = { status: r.errors.length ? 500 : 200, headers, body: { sent: r.sent, more: r.more, errors: r.errors.length } };
  } catch (e) { context.log.error('learningreminders', e); context.res = { status: 500, headers, body: { error: 'The reminders did not go out' } }; }
};
