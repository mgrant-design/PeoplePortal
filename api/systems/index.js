/* api/systems/index.js — POST, once a day from a GitHub Actions timer
   (.github/workflows/systems.yml): reads what Google, Denticon and Paychex say about each
   person for the Systems card (_shared/systems.js). `again` asks the timer to call once more.
   Guarded by the same secret as the daily cleanup, RETENTION_JOB_SECRET. */

const crypto = require('crypto');
const db = require('../_shared/cosmos');
const systems = require('../_shared/systems');

const same = (a, b) => { const h = (v) => crypto.createHash('sha256').update(String(v)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };

module.exports = async function (context, req) {
  const headers = { 'Content-Type': 'application/json' };
  const secret = process.env.RETENTION_JOB_SECRET || '';
  if (!secret || !same((req.headers || {})['x-retention-secret'] || '', secret)) { context.res = { status: 401, headers, body: { error: 'Not authorized' } }; return; }
  try {
    const done = await systems.run((await db.loadRosterAndSupport()).employees);
    done.errors.forEach(e => context.log.error('systems', e));
    context.res = { status: done.errors.length ? 500 : 200, headers, body: { read: done.read, again: done.again, errors: done.errors.length } };
  } catch (e) { context.log.error('systems', e); context.res = { status: 500, headers, body: { error: 'The systems were not read' } }; }
};
