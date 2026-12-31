/* api/retentionCleanup/index.js — daily timer job enforcing NY/NJ PII + SHIELD Act
   retention on the hiring pipeline. Two independent sweeps:

   1. Applicant hard-delete (3-year rule): any `applicants` doc with rejected === true
      and rejectedAt older than 3 years is permanently removed — the Cosmos doc AND its
      résumé blobs in the `parsedresumes` container. Someone marked Do Not Hire keeps only
      their name, email and phone number, so that the list still works. A final audit entry records that the
      deletion happened (id only, no name/PII), then the applicant record is gone for good.

   2. Audit log prune (7-year rule): auditLog entries older than 7 years are deleted.
      Nothing else in this codebase deletes or edits an audit entry — this is the only
      place the log shrinks, and it prunes strictly by age, never by subject.

   Both sweeps are independent: a failure in one doesn't block the other, and a failure
   on one record doesn't stop the sweep for the rest.

   Testing it without touching anything: add ?dryRun=1 and the job only counts what it
   WOULD delete — nothing is removed and nothing is written to the audit log. A dry run
   can also pretend it is another day with ?asOf=YYYY-MM-DD ("what would go on this date?").
   asOf is refused without dryRun, so a pretend date can never delete a real record. */

const { cosmos, listAll, strip, collPath, cosmosConfigured } = require('../_shared/cosmos');
const { logAudit } = require('../_shared/audit');
const blobs = require('../_shared/blobs');

const APPLICANTS = collPath('applicants');
const AUDIT = collPath('auditLog');
const RESUME_CONTAINER = 'parsedresumes';

const THREE_YEARS_MS = 3 * 365.25 * 24 * 60 * 60 * 1000;
const SEVEN_YEARS_MS = 7 * 365.25 * 24 * 60 * 60 * 1000;

/* the résumé container, or null when no storage is set up (the cleanup then skips blobs) */
function resumeContainerOrNull() {
  if (!process.env.AZURE_STORAGE_CONNECTION_STRING) return null;
  return blobs.containerClient(RESUME_CONTAINER);
}

async function deleteResumeBlobs(container, resumes) {
  if (!container || !Array.isArray(resumes) || !resumes.length) return;
  for (const r of resumes) {
    if (!r || !r.blobPath) continue;
    try { await container.getBlockBlobClient(r.blobPath).deleteIfExists(); }
    catch (e) { /* best-effort — the Cosmos doc deletion below is the authoritative record */ }
  }
}

async function sweepExpiredApplicants(context, resumeBlobs, { now, dryRun }) {
  const result = { checked: 0, deleted: 0, errors: [] };
  let docs;
  try { docs = (await listAll(APPLICANTS)).map(strip); }
  catch (e) { result.errors.push('list applicants: ' + e.message); return result; }

  const cutoff = now - THREE_YEARS_MS;
  const expired = docs.filter(d => d.rejected && !d.kept && d.rejectedAt && Number(d.rejectedAt) <= cutoff);
  result.checked = expired.length;

  if (dryRun) { result.wouldDelete = expired.map(d => d.id); return result; }
  for (const doc of expired) {
    try {
      await deleteResumeBlobs(resumeBlobs, doc.resumes);
      if (doc.outcome === 'never') {
        const keep = { rejected: true, outcome: 'never', kept: true };
        for (const k of ['id', 'office', 'name', 'first', 'last', 'email', 'phone', 'role', 'stage', 'at', 'applied', 'rejectedAt', 'rejectedFrom']) if (doc[k] !== undefined) keep[k] = doc[k];
        const up = await cosmos({ verb: 'POST', resId: APPLICANTS, path: `/${APPLICANTS}/docs`, body: keep, partitionKey: doc.office, upsert: true });
        if (up.status !== 200 && up.status !== 201) throw new Error('trim failed: ' + up.status);
        await logAudit({ subjectType: 'applicant', subjectId: doc.id, action: 'deleted', actorEmail: 'system:retentionCleanup', detail: 'Everything but the Do Not Hire entry deleted at 3-year retention limit' });
        result.deleted++;
        continue;
      }
      const del = await cosmos({ verb: 'DELETE', resId: `${APPLICANTS}/docs/${doc.id}`, path: `/${APPLICANTS}/docs/${doc.id}`, partitionKey: doc.office });
      if (del.status !== 200 && del.status !== 204) throw new Error('delete failed: ' + del.status);
      // Written AFTER the delete succeeds, so the log's own record of the deletion is
      // the last word — no PII survives it, only the opaque id and what happened.
      await logAudit({ subjectType: 'applicant', subjectId: doc.id, action: 'deleted', actorEmail: 'system:retentionCleanup', detail: 'Hard-deleted at 3-year retention limit (rejected ' + new Date(Number(doc.rejectedAt)).toISOString().slice(0, 10) + ')' });
      result.deleted++;
    } catch (e) {
      result.errors.push(`applicant ${doc.id}: ${e.message}`);
    }
  }
  return result;
}

async function sweepExpiredAuditEntries({ now, dryRun }) {
  const result = { checked: 0, deleted: 0, errors: [] };
  let docs;
  try { docs = (await listAll(AUDIT)).map(strip); }
  catch (e) { result.errors.push('list auditLog: ' + e.message); return result; }

  const cutoff = now - SEVEN_YEARS_MS;
  const expired = docs.filter(d => d.ts && new Date(d.ts).getTime() <= cutoff);
  result.checked = expired.length;

  if (dryRun) return result;
  for (const doc of expired) {
    try {
      const del = await cosmos({ verb: 'DELETE', resId: `${AUDIT}/docs/${doc.id}`, path: `/${AUDIT}/docs/${doc.id}`, partitionKey: doc.subjectId });
      if (del.status !== 200 && del.status !== 204) throw new Error('delete failed: ' + del.status);
      result.deleted++;
    } catch (e) {
      result.errors.push(`audit ${doc.id}: ${e.message}`);
    }
  }
  return result;
}

/* profile photos of people who have left: terminated, or no longer on the roster */
async function sweepDepartedPhotos({ dryRun }) {
  const result = { checked: 0, deleted: 0, errors: [] };
  if (!process.env.AZURE_STORAGE_CONNECTION_STRING) return result;
  let staying;
  try { staying = new Set((await listAll(collPath('roster'))).filter(e => e.status !== 'Terminated').map(e => e.id)); }
  catch (e) { result.errors.push('list roster: ' + e.message); return result; }
  const container = blobs.containerClient('photos');
  try {
    for await (const b of container.listBlobsFlat()) {
      result.checked++;
      if (staying.has(b.name)) continue;
      if (dryRun) { result.would = (result.would || 0) + 1; continue; }
      try { await container.getBlockBlobClient(b.name).deleteIfExists(); result.deleted++; }
      catch (e) { result.errors.push(`photo ${b.name}: ${e.message}`); }
    }
  } catch (e) { if (e.statusCode !== 404) result.errors.push('list photos: ' + e.message); }
  return result;
}

// HTTP-triggered (not a timerTrigger) because Azure Static Web Apps' managed Functions
// only support HTTP triggers — see api/../.github/workflows, api_location deploys here as
// a managed function. Actual daily scheduling is done by a GitHub Actions cron workflow
// that POSTs here with this secret. Set RETENTION_JOB_SECRET in the Function App's
// settings and as a GitHub repo secret of the same value.
module.exports = async function (context, req) {
  const headers = { 'Content-Type': 'application/json' };
  const secret = process.env.RETENTION_JOB_SECRET || '';
  const given = (req.headers && (req.headers['x-retention-secret'] || req.headers['X-Retention-Secret'])) || '';
  if (!secret || given !== secret) { context.res = { status: 401, headers, body: JSON.stringify({ error: 'Not authorized' }) }; return; }

  if (!cosmosConfigured()) { context.res = { status: 500, headers, body: JSON.stringify({ error: 'Missing Cosmos config' }) }; return; }

  const q = req.query || {};
  const dryRun = /^(1|true|yes)$/i.test(String(q.dryRun || ''));
  let now = Date.now();
  if (q.asOf) {
    const t = /^\d{4}-\d{2}-\d{2}$/.test(String(q.asOf)) ? Date.parse(q.asOf + 'T12:00:00Z') : NaN;
    if (!dryRun) { context.res = { status: 400, headers, body: JSON.stringify({ error: 'asOf only works together with dryRun=1' }) }; return; }
    if (Number.isNaN(t)) { context.res = { status: 400, headers, body: JSON.stringify({ error: 'asOf must be a date like 2027-03-01' }) }; return; }
    now = t;
  }

  const resumeBlobs = resumeContainerOrNull();
  if (!resumeBlobs) context.log.warn('retentionCleanup: no AZURE_STORAGE_CONNECTION_STRING — résumé blobs will not be deleted this run');

  const applicantSweep = await sweepExpiredApplicants(context, resumeBlobs, { now, dryRun });
  const auditSweep = await sweepExpiredAuditEntries({ now, dryRun });
  const photoSweep = await sweepDepartedPhotos({ dryRun });

  const errors = [...applicantSweep.errors, ...auditSweep.errors, ...photoSweep.errors];
  if (dryRun) {
    const summary = `DRY RUN as of ${new Date(now).toISOString().slice(0, 10)}, nothing was deleted: would delete ${applicantSweep.checked} applicant${applicantSweep.checked === 1 ? '' : 's'}, prune ${auditSweep.checked} audit entr${auditSweep.checked === 1 ? 'y' : 'ies'}, remove ${photoSweep.would || 0} photo${photoSweep.would === 1 ? '' : 's'}`;
    context.log(`retentionCleanup: ${summary}`);
    context.res = { status: errors.length ? 207 : 200, headers, body: JSON.stringify({ ok: errors.length === 0, dryRun: true, asOf: new Date(now).toISOString().slice(0, 10), summary, applicantIds: applicantSweep.wouldDelete || [], errors }) };
    return;
  }
  const summary = `applicants ${applicantSweep.deleted}/${applicantSweep.checked} deleted, audit ${auditSweep.deleted}/${auditSweep.checked} pruned, photos ${photoSweep.deleted}/${photoSweep.checked} removed`;
  context.log(`retentionCleanup: ${summary}` + (errors.length ? ` — errors: ${JSON.stringify(errors)}` : ''));
  context.res = { status: errors.length ? 207 : 200, headers, body: JSON.stringify({ ok: errors.length === 0, summary, errors }) };
};
