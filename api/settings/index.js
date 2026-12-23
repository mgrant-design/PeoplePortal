/* api/settings/index.js — each person's own appearance settings (userSettings, one doc per employee id).
   GET → { settings } (null when none saved). POST <settings object> → saves the caller's own.
   ?booking=1: their Google Calendar booking page, { link, also }, for people who work with
   applicants. An empty link takes it off. */

const { handler, resolveCaller, HttpError } = require('../_shared/caller');
const { cosmos, strip, collPath } = require('../_shared/cosmos');
const pages = require('../_shared/booking-page');

const COLL = collPath('userSettings');

module.exports = handler(['GET', 'POST'], async ({ req, body }) => {
  const c = await resolveCaller(req);
  const empId = c.me.id;

  if (req.query && req.query.booking) {
    if (!c.access.caps.recruiting) throw new HttpError(403, 'Not allowed');
    if (req.method === 'GET') return { status: 200, body: { booking: await pages.load(empId) } };
    const typed = String((body && body.link) || '').trim(), link = pages.pageLink(typed);
    if (typed && !link) throw new HttpError(400, 'That is not a Google Calendar booking page link');
    if (link) { try { await pages.slots(link); } catch (e) { throw new HttpError(400, 'That booking page couldn’t be opened. Check the link.', e); } }
    const staff = new Set(c.employees.map(e => String(e.workEmail || '').toLowerCase()).filter(Boolean));
    const also = [...new Set(((body && Array.isArray(body.also)) ? body.also : []).map(e => String(e).toLowerCase()))].filter(e => staff.has(e) && e !== c.identity.email.toLowerCase());
    return { status: 200, body: { booking: await pages.save(empId, { link, also }) } };
  }

  if (req.method === 'GET') {
    const r = await cosmos({ verb: 'GET', resId: `${COLL}/docs/${empId}`, path: `/${COLL}/docs/${empId}`, partitionKey: empId });
    if (r.status === 404) return { status: 200, body: { settings: null } };
    if (r.status !== 200) throw new Error('settings read failed: ' + r.status);
    return { status: 200, body: { settings: strip(r.body).prefs || null } };
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'settings object required');
  const doc = { id: empId, empId, prefs: body, updatedAt: new Date().toISOString() };
  const up = await cosmos({ verb: 'POST', resId: COLL, path: `/${COLL}/docs`, body: doc, partitionKey: empId, upsert: true });
  if (up.status !== 200 && up.status !== 201) throw new Error('settings write failed: ' + up.status);
  return { status: 200, body: { ok: true } };
});
