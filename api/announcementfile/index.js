/* api/announcementfile/index.js — the picture or file attached to an announcement.

   GET  ?id=announcementId                          → { url }, a link good for an hour, for anyone signed in
   POST { announcementId, filename, contentBase64 } → { attachment } to send with the announcement's own save
                                                      (section "announcements" of api/orgconfig); HR and administrators

   What may be attached, and how big, is in _shared/announcement-files.js. */

const { handler, resolveCaller, HttpError } = require('../_shared/caller');
const files = require('../_shared/announcement-files');

module.exports = handler(['GET', 'POST'], async ({ req, body }) => {
  const c = await resolveCaller(req);
  if (req.method === 'GET') {
    const id = String((req.query || {}).id || '');
    return { status: 200, body: { url: await files.linkTo(((c.support || {}).announcements || []).find(a => a.id === id)) } };
  }
  const { flags } = c.access, input = body || {};
  if (!flags.isAdmin && !flags.isHR) throw new HttpError(403, 'Only HR or an administrator can attach files to announcements');
  return { status: 200, body: { attachment: await files.store(String(input.announcementId || ''), input.filename, input.contentBase64) } };
});
