/* api/notify/index.js — direct notices from one person to another, pushed live.
   GET  → the caller's own notices, newest first, with what they have to do about applicants
          (_shared/todo.js). ?after=<ms> asks for records no older than that.
   POST { action: 'read' | 'delete' | 'restore', id } → change one of the caller's notices.
   POST { toEmail, title, body, urgent, category, deepLink } → send. Anyone with company-wide
   view can send to anyone; everyone else sends within their own office. */

const { handler, resolveCaller, HttpError } = require('../_shared/caller');
const { cosmos, listAll, strip } = require('../_shared/cosmos');
const { writeNotice, NOTICES } = require('../_shared/notices');
const todo = require('../_shared/todo');

const officeOf = (e) => e.loc || e.location || 'Unassigned';
const nameOf = (e) => e.name || `${e.first || ''} ${e.last || ''}`.trim();

async function myNotice(email, id) {
  if (!id) throw new HttpError(400, 'id is required');
  const r = await cosmos({ verb: 'GET', resId: `${NOTICES}/docs/${id}`, path: `/${NOTICES}/docs/${id}`, partitionKey: email });
  if (r.status !== 200) throw new HttpError(404, 'notice not found');
  const doc = strip(r.body);
  if (doc.toEmail !== email) throw new HttpError(403, 'not your notice');
  return doc;
}

async function saveNotice(doc, partitionKey) {
  const r = await cosmos({ verb: 'POST', resId: NOTICES, path: `/${NOTICES}/docs`, body: doc, partitionKey, upsert: true });
  if (r.status !== 200 && r.status !== 201) throw new Error('notice write failed: ' + r.status);
}

module.exports = handler(['GET', 'POST'], async ({ context, req, body }) => {
  const c = await resolveCaller(req);
  const email = c.identity.email;

  if (req.method === 'GET') {
    let items = [];
    try { items = todo.forPerson(await todo.applicants({ after: Number(req.query && req.query.after) || 0, log: context.log.warn }), c.me, c); }
    catch (e) { context.log.warn('to do not read', e); }
    const notices = todo.withItems((await listAll(NOTICES, { partitionKey: email })).map(strip), items)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return { status: 200, body: { notices } };
  }

  const input = body || {};
  if (['read', 'delete', 'restore'].includes(input.action) && todo.isItem(input.id)) {
    const id = todo.flagId(input.id), r = await cosmos({ verb: 'GET', resId: `${NOTICES}/docs/${id}`, path: `/${NOTICES}/docs/${id}`, partitionKey: email });
    const had = r.status === 200 && r.body && r.body.kind === todo.FLAG ? strip(r.body) : { id, kind: todo.FLAG, about: String(input.id).slice(0, 200), toEmail: email };
    await saveNotice({ ...had, read: true, dismissed: input.action === 'delete' ? true : input.action === 'restore' ? false : !!had.dismissed, ...(input.action === 'delete' ? { dismissedAt: new Date().toISOString() } : {}) }, email);
    return { status: 200, body: { ok: true } };
  }
  if (input.action === 'read') {
    const next = { ...(await myNotice(email, input.id)), read: true };
    await saveNotice(next, email);
    return { status: 200, body: { ok: true, notice: next } };
  }
  if (input.action === 'delete') {
    // soft delete: hidden from the inbox, kept in the database
    const next = { ...(await myNotice(email, input.id)), dismissed: true, dismissedAt: new Date().toISOString() };
    await saveNotice(next, email);
    return { status: 200, body: { ok: true } };
  }
  if (input.action === 'restore') {
    const next = { ...(await myNotice(email, input.id)), dismissed: false };
    delete next.dismissedAt;
    await saveNotice(next, email);
    return { status: 200, body: { ok: true, notice: next } };
  }

  const toEmail = String(input.toEmail || '').toLowerCase();
  if (!toEmail || !(input.title || input.body)) throw new HttpError(400, 'toEmail and a title or body are required');
  const recip = c.employees.find(e => (e.workEmail || '').toLowerCase() === toEmail);
  if (!recip) throw new HttpError(404, 'Recipient not found');
  if (!c.access.caps.viewAll && officeOf(c.me) !== officeOf(recip)) throw new HttpError(403, 'You can only send to people in your office');

  const notice = await writeNotice(context, {
    to: toEmail, from: { email, name: nameOf(c.me) }, recipient: recip,
    title: input.title, body: input.body, deepLink: input.deepLink,
    category: input.category || 'message', urgent: input.urgent, why: 'Notice sent from the Notifications panel',
  });
  return { status: 200, body: { ok: true, notice } };
});
