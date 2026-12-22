/* api/resumeupload/index.js — store a résumé PDF, or an offer attachment, in Azure Blob Storage.
   POST /api/resumeupload  { applicantId, filename, contentBase64 }
        → uploads the PDF into the `parsedresumes` blob container and returns a pointer:
          { name, blobPath, url, uploadedAt }
   The pointer is what the applicant record (api/applicants) keeps in its `resumes` list.

   Only people who can recruit may upload. The raw bytes live in Blob Storage, and only the
   pointer goes in the applicant record.

   Requires one Function-app setting: AZURE_STORAGE_CONNECTION_STRING (the storage account's
   connection string). The container is created on first use if it doesn't exist.

   NOTE: the container is created PRIVATE. This endpoint returns the blob's url as the
   pointer, but opening that url directly needs a signed link — that read/download step is
   NOT built here. */

const { handler, resolveCaller, HttpError } = require('../_shared/caller');
const blobs = require('../_shared/blobs');

const TYPES = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', txt: 'text/plain', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const MAX = 10 * 1024 * 1024;
const RESUMES = 'parsedresumes';

function safeName(n) {
  return (n || 'resume.pdf').replace(/[^a-z0-9._-]+/gi, '_').replace(/_+/g, '_').slice(-120);
}

module.exports = handler(['POST'], async ({ req, body }) => {
  const c = await resolveCaller(req);
  if (!c.access.caps.recruiting) throw new HttpError(403, 'Only people who can recruit can upload résumés');
  const input = body || {};
  if (!input.contentBase64 || !input.applicantId) throw new HttpError(400, 'Body must be { applicantId, filename, contentBase64 }');
  const buf = Buffer.from(input.contentBase64, 'base64');
  if (buf.length > MAX) throw new HttpError(413, 'That file is larger than 10 MB');
  // kind 'offer': a document that goes to the candidate with their offer
  const offerFile = input.kind === 'offer';
  const type = TYPES[String(input.filename || '').split('.').pop().toLowerCase()];
  if (offerFile && !type) throw new HttpError(400, 'Attach a PDF, Word, text or image file');
  const container = blobs.containerClient(offerFile ? blobs.OFFER_FILES : RESUMES);
  await container.createIfNotExists();
  const name = safeName(input.filename);
  const blobPath = `${input.applicantId}/${Date.now()}-${name}`;
  const block = container.getBlockBlobClient(blobPath);
  await block.upload(buf, buf.length, { blobHTTPHeaders: { blobContentType: offerFile ? type : 'application/pdf' } });
  return { status: 200, body: { name: input.filename || name, blobPath, url: block.url, uploadedAt: new Date().toISOString() } };
});
