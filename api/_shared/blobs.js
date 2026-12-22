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
    return await containerClient(container).getBlockBlobClient(path).generateSasUrl({ permissions: require('@azure/storage-blob').BlobSASPermissions.parse('r'), expiresOn: new Date(Date.now() + minutes * 60000) });
  } catch (e) { return ''; }
}
const RESUMES = 'parsedresumes', OFFER_FILES = 'offerfiles';

module.exports = { containerClient, readLink, RESUMES, OFFER_FILES };
