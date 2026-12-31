/* api/_shared/announcement-files.js — the picture or file attached to an announcement.

   The file itself is in the private `announcementfiles` blob container, filed under the
   announcement's id. The announcement (in the shared org settings) keeps only
   attachment: { kind: 'image' | 'file', name, size, path }. */

const crypto = require('crypto');
const blobs = require('./blobs');
const { HttpError } = require('./caller');

const FILES = 'announcementfiles', MAX = 10 * 1024 * 1024;
const OOXML = 'application/vnd.openxmlformats-officedocument.';
/* what may be attached. Web pages and SVG drawings are left out on purpose: a browser runs code inside them. */
const IMAGES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const DOCS = {
  pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8',
  doc: 'application/msword', docx: OOXML + 'wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: OOXML + 'spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: OOXML + 'presentationml.presentation',
};
const PATH = /^([\w-]{1,60})\/[a-z0-9]{8,40}-[A-Za-z0-9._-]{1,120}$/;
const extOf = (n) => (/\.([a-z0-9]+)$/i.exec(String(n || '')) || ['', ''])[1].toLowerCase();
const typeOf = (ext) => (Object.hasOwn(IMAGES, ext) ? IMAGES[ext] : Object.hasOwn(DOCS, ext) ? DOCS[ext] : '');
const cleanName = (n) => String(n || '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(-160);

/* the first bytes say what a file really is, whatever its name says */
function looksLike(ext, buf) {
  const starts = (hex) => buf.subarray(0, hex.length / 2).toString('hex') === hex;
  switch (ext) {
    case 'png': return starts('89504e470d0a1a0a');
    case 'jpg': case 'jpeg': return starts('ffd8ff');
    case 'gif': return starts('474946383761') || starts('474946383961');
    case 'webp': return starts('52494646') && buf.subarray(8, 12).toString('latin1') === 'WEBP';
    case 'pdf': return buf.subarray(0, 1024).includes('%PDF-');
    case 'docx': case 'xlsx': case 'pptx': return starts('504b0304');
    case 'doc': case 'xls': case 'ppt': return starts('d0cf11e0a1b11ae1');
    default: return !buf.includes(0);   // plain text has no zero bytes
  }
}

/* store one file under the announcement it is for → the attachment to save on it. Offboarding notices keep
   their files the same way, in a container of their own */
async function store(announcementId, filename, contentBase64, container = FILES) {
  if (!/^[\w-]{1,60}$/.test(announcementId)) throw new HttpError(400, 'Not an announcement');
  const name = cleanName(filename), ext = extOf(name), type = typeOf(ext);
  if (!type) throw new HttpError(400, 'Attach a picture (JPG, PNG, GIF or WebP), or a PDF, Word, Excel, PowerPoint, text or CSV file');
  const sent = String(contentBase64 || '');
  if (sent.length > Math.ceil(MAX / 3) * 4 + 4) throw new HttpError(413, 'That file is larger than 10 MB');
  const buf = Buffer.from(sent, 'base64');
  if (!buf.length) throw new HttpError(400, 'That file is empty');
  if (buf.length > MAX) throw new HttpError(413, 'That file is larger than 10 MB');
  if (!looksLike(ext, buf)) throw new HttpError(400, `That file is not really a .${ext} file, so it can’t be attached`);
  const safe = name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120);
  const path = `${announcementId}/${Date.now().toString(36)}${crypto.randomBytes(5).toString('hex')}-${safe}`;
  const kind = Object.hasOwn(IMAGES, ext) ? 'image' : 'file';
  const box = blobs.containerClient(container);
  await box.createIfNotExists();
  // pictures and PDFs open in the browser; everything else is only ever downloaded
  const how = kind === 'image' || ext === 'pdf' ? 'inline' : 'attachment';
  await box.getBlockBlobClient(path).upload(buf, buf.length, { blobHTTPHeaders: { blobContentType: type, blobContentDisposition: `${how}; filename="${safe}"` } });
  return { kind, name, size: buf.length, path };
}

/* The announcements about to be saved, with each attachment checked: one already saved stays
   as it is, and a new one counts only once its file is really in storage. */
async function settle(list, stored) {
  const was = new Map((Array.isArray(stored) ? stored : []).map(a => [a.id, a.attachment]));
  return Promise.all(list.map(async (a) => {
    if (!a.attachment) return a;
    const path = String(a.attachment.path || ''), had = was.get(a.id);
    if (had && had.path === path) return { ...a, attachment: had };
    const ext = extOf(path), m = PATH.exec(path);
    if (!m || m[1] !== a.id || !typeOf(ext)) throw new HttpError(400, 'Attach the file again');
    let props;
    try { props = await blobs.containerClient(FILES).getBlockBlobClient(path).getProperties(); }
    catch (e) { throw new HttpError(400, 'The file did not finish uploading. Attach it again.', e); }
    return { ...a, attachment: { kind: Object.hasOwn(IMAGES, ext) ? 'image' : 'file', name: cleanName(a.attachment.name) || path.split('/')[1], size: props.contentLength || 0, path } };
  }));
}

/* after a save: delete the files no announcement points to any more */
async function tidy(context, before, after) {
  const paths = (l) => (Array.isArray(l) ? l : []).map(a => a && a.attachment && a.attachment.path).filter(Boolean);
  const kept = new Set(paths(after));
  for (const p of paths(before)) {
    if (kept.has(p)) continue;
    try { await blobs.containerClient(FILES).getBlockBlobClient(p).deleteIfExists(); }
    catch (e) { context.log.warn('old announcement file not removed', e); }
  }
}

/* a link to an announcement's file that works for an hour */
async function linkTo(announcement) {
  const at = announcement && announcement.attachment;
  if (!at) throw new HttpError(404, 'That attachment is no longer there');
  if (!(await blobs.containerClient(FILES).getBlockBlobClient(at.path).exists())) throw new HttpError(404, 'That attachment is no longer there');
  const url = await blobs.readLink(FILES, announcement.id, at.path);
  if (!url) throw new HttpError(502, 'The attachment could not be opened. Try again.');
  return url;
}

module.exports = { FILES, MAX, store, settle, tidy, linkTo };
