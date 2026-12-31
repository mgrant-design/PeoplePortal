/* api/_shared/blobs.js — a blob container in the storage account named by
   AZURE_STORAGE_CONNECTION_STRING. */

function containerClient(name) {
  const conn = process.env.AZURE_STORAGE_CONNECTION_STRING || '';
  if (!conn) throw new Error('Missing AZURE_STORAGE_CONNECTION_STRING');
  const { BlobServiceClient } = require('@azure/storage-blob');
  return BlobServiceClient.fromConnectionString(conn).getContainerClient(name);
}

/* A link to one stored file that works for a short time; the containers are private. A record
   only ever opens files filed under its own id. '' when there is no file or no storage. */
async function readLink(container, ownerId, blobPath, minutes = 60) {
  const path = String(blobPath || '');
  if (!path.startsWith(ownerId + '/') || path.includes('..')) return '';
  try {
    return await module.exports.containerClient(container).getBlockBlobClient(path).generateSasUrl({ permissions: require('@azure/storage-blob').BlobSASPermissions.parse('r'), expiresOn: new Date(Date.now() + minutes * 60000) });
  } catch (e) { return ''; }
}
const RESUMES = 'parsedresumes', OFFER_FILES = 'offerfiles';
/* every file kept for one applicant; a file that can't be removed is logged */
async function removeAll(ownerId, log = () => {}) {
  if (!process.env.AZURE_STORAGE_CONNECTION_STRING || !/^[\w-]+$/.test(String(ownerId || ''))) return;
  for (const name of [RESUMES, OFFER_FILES]) {
    try { const c = module.exports.containerClient(name); for await (const b of c.listBlobsFlat({ prefix: ownerId + '/' })) await c.getBlockBlobClient(b.name).deleteIfExists(); }
    catch (e) { if (e.statusCode !== 404) log('files not removed from ' + name, e); }
  }
}

module.exports = { containerClient, readLink, removeAll, RESUMES, OFFER_FILES };
