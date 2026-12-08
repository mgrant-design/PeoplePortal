/* api/_shared/notices.js — the one writer of portal notices: saves to the notices
   container (partitioned by recipient) and pushes it live to that one person.
   Where a notice lands is decided by the checkpoint in outbound.js: the real person when
   the portal is Live; otherwise the testers' inboxes, labelled, or the Outbox alone. */

const { cosmos, collPath } = require('./cosmos');
const outbound = require('./outbound');

const NOTICES = collPath('notices');
const CATS = ['action', 'message', 'mention', 'social'];
const LINK_IDS = ['applicantId', 'feedbackId', 'approvalId'];

/* to: recipient email; from: { email, name }; recipient: their roster record, if known;
   toName: the name to show when there is no roster record; why: what set it off, for the Outbox.
   Throws when the database write fails. */
async function writeNotice(context, { to, from = {}, recipient, toName, title, body, deepLink, category = 'action', urgent = false, id, why }) {
  const toEmail = String(to || '').toLowerCase();
  const notice = {
    id: id || 'nt-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    kind: 'notice',
    category: CATS.includes(category) ? category : 'message',
    fromEmail: String(from.email || '').toLowerCase(), fromName: from.name || from.email || '',
    toEmail,
    toName: toName || (recipient ? (recipient.name || `${recipient.first || ''} ${recipient.last || ''}`.trim()) : toEmail),
    office: recipient ? (recipient.loc || recipient.location || 'Unassigned') : '',
    title: String(title || '').slice(0, 200),
    body: String(body || '').slice(0, 2000),
    urgent: !!urgent, read: false,
    createdAt: new Date().toISOString(),
  };
  if (deepLink && typeof deepLink === 'object' && deepLink.view) {
    notice.deepLink = { view: String(deepLink.view).slice(0, 40) };
    LINK_IDS.forEach(k => { if (deepLink[k]) notice.deepLink[k] = String(deepLink[k]).slice(0, 80); });
  }
  const route = await outbound.noticeRoute(toEmail, notice.toName);
  if (route.redirected || route.recorded) await outbound.recordNotice({ to: toEmail, toName: notice.toName, title: notice.title, body: notice.body, route, why });
  if (route.recorded) return { ...notice, recorded: true };
  let first;
  for (const [i, inbox] of route.deliverTo.entries()) {
    const copy = route.redirected
      ? { ...notice, id: `${notice.id}-test-${i + 1}`, toEmail: inbox, title: (route.label + notice.title).slice(0, 200), intendedFor: toEmail, redirected: true }
      : notice;
    const r = await cosmos({ verb: 'POST', resId: NOTICES, path: `/${NOTICES}/docs`, body: copy, partitionKey: inbox, upsert: true });
    if (r.status !== 200 && r.status !== 201) throw new Error('notice write failed: ' + r.status);
    context.bindings.signalRMessages = [...(context.bindings.signalRMessages || []), { userId: inbox, target: 'notify', arguments: [copy] }];
    first = first || copy;
  }
  return first;
}

module.exports = { writeNotice, NOTICES };
