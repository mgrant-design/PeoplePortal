/* api/meet/index.js — a new hire's photo and bio (meet.html). No sign-in: the hire holds the token from the
   link to their new hire forms, or one of its own when they have no forms (startdata.holdsMeet).

   GET  ?t=<token>                      → { first, name, role, office, lang, answers, photo, sent }
   POST { t, answers, photo?, lang? }   → { ok }  photo: a small JPEG as a data URL; left out, the last one stays

   The photo becomes their profile photo (the `photos` container, named by employee id). The answers are kept
   on their onboarding run (run.meet), and Home shows both to everyone (api/welcometeam). The first time, HR
   gets a notice and the Onboarding card is posted again. */

const { cosmosConfigured, loadRosterAndSupport } = require('../_shared/cosmos');
const { accessFor } = require('../_shared/caller');
const { isActive } = require('../_shared/access-rules');
const ob = require('../_shared/onboarding');
const data = require('../_shared/startdata');
const rules = require('../_shared/onboarding-rules');
const { LANGS } = require('../_shared/start-rules');
const blobs = require('../_shared/blobs');
const { writeNotice } = require('../_shared/notices');
const { broadcast } = require('../_shared/push');

const GONE = 'This link is no longer open. Please reply to the email it came in.';
const MAX_BYTES = 400 * 1024;
const missing = (e) => e && (e.statusCode === 404 || /NotFound/.test(e.code || e.message || ''));

async function photoOf(empId) {
  try { return 'data:image/jpeg;base64,' + (await blobs.containerClient('photos').getBlockBlobClient(empId).downloadToBuffer()).toString('base64'); }
  catch (e) { if (missing(e)) return ''; throw e; }
}

module.exports = async function (context, req) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
  const answer = (status, body) => { context.res = { status, headers, body: JSON.stringify(body) }; };
  if (req.method === 'OPTIONS') return answer(204, {});
  if (!cosmosConfigured()) return answer(500, { error: 'Missing Cosmos config' });
  let input = (req.method === 'GET' ? req.query : req.body) || {};
  if (typeof input === 'string') { try { input = JSON.parse(input); } catch (e) { input = {}; } }
  try {
    const token = String(input.t || '');
    const run = /^[a-f0-9]{40,}$/.test(token) ? (await ob.listRuns()).find(r => data.holdsMeet(r, token)) : null;
    if (!run || !data.open(run)) return answer(404, { error: GONE });
    if (req.method === 'GET') {
      return answer(200, { first: run.first, name: run.name, role: run.role, office: run.office, lang: (run.forms || {}).lang || 'en', answers: (run.meet || {}).answers || {}, sent: !!run.meet, photo: run.meet ? await photoOf(run.empId) : '' });
    }
    const { employees, support } = await loadRosterAndSupport(), emp = employees.find(e => e.id === run.empId);
    if (!emp || emp.status === 'Terminated') return answer(404, { error: GONE });
    const answers = rules.cleanBio(input.answers);
    if (!Object.keys(answers).length) return answer(400, { error: 'Please answer at least one question.' });
    if (input.photo) {
      const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(input.photo)), bytes = m && Buffer.from(m[1], 'base64');
      if (!bytes || bytes.length > MAX_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8) return answer(400, { error: 'The photo couldn’t be saved. Please try another one.' });
      const c = blobs.containerClient('photos');
      await c.createIfNotExists();
      await c.getBlockBlobClient(run.empId).uploadData(bytes, { blobHTTPHeaders: { blobContentType: 'image/jpeg' } });
    } else if (!run.meet || !(await photoOf(run.empId))) return answer(400, { error: 'Please add a photo.' });
    const first = !run.meet, now = new Date().toISOString();
    await ob.update(run.id, (r) => ({ ...r, meet: { ...(r.meet || {}), at: (r.meet || {}).at || now, answers, ...(LANGS.includes(input.lang) ? { lang: input.lang } : {}) } }));
    if (first) {
      const c = { employees, support: support || {} };
      for (const e of employees.filter(x => isActive(x) && x.workEmail)) {
        const { flags } = accessFor(e, c);
        if (!flags.isHR || flags.isDeveloper) continue;
        try { await writeNotice(context, { to: e.workEmail, from: { name: run.name }, recipient: e, category: 'message', title: 'Photo and Bio · ' + run.name, body: run.test ? 'Sent by a test person, so it isn’t on Home.' : 'Now on Home under Welcome to the Team.', deepLink: { view: 'onboarding' }, why: 'Photo and bio sent' }); }
        catch (err) { context.log.warn('photo and bio notice failed', err); }
      }
      await ob.refreshCard(context, run.id);
    }
    broadcast(context, 'onboarding-changed', { id: run.id });
    return answer(200, { ok: true });
  } catch (e) {
    context.log.error('photo and bio failed', e);
    return answer(500, { error: 'That didn’t save. Please try again.' });
  }
};
