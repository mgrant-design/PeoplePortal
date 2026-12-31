/* api/_shared/same-person.js — when two records are the same person. The same email is; so is
   the same phone number with the same name. A name alone, or a phone number alone (a household
   can share one), is only possible. Used when a hire is matched to the roster and when a new
   applicant is checked against the people already rejected, and against the Do Not Hire list. */

const lower = (v) => String(v || '').trim().toLowerCase();
const phoneKey = (v) => { const d = String(v || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? d : ''; };
/* the name without spaces or punctuation, from first and last or else the whole name */
const nameKey = (p) => lower(p.first || p.last ? `${p.first || ''}${p.last || ''}` : p.name).replace(/[^a-z0-9]/g, '');

const isRejected = (a) => !!a.rejected || a.stage === 'rejected';

/* someone who left and is marked Do Not Hire on their staff record */
const barredStaff = (staff) => (staff || []).filter(e => e.status === 'Terminated' && e.doNotHire === 'Yes')
  .map(e => ({ first: e.first, last: e.last, email: e.personalEmail, email2: e.workEmail, phone: e.mobile, outcome: 'never', rejectedAt: Date.parse(e.termDate || '') || null }));

/* has this person been rejected before? → { match: 'rejected' | 'later' | 'possible', by, at } or null.
   'later' was saved for the future, and carries the applicant's id. never: true is someone on the Do Not
   Hire list, which counts over anything newer.
   by: what matched. at: when, in milliseconds, or null when it was not recorded. */
function rejectedBefore(person, applicants, staff) {
  const email = lower(person.email), phone = phoneKey(person.phone), name = nameKey(person);
  const hits = (applicants || []).filter(a => isRejected(a) && !a.test).concat(barredStaff(staff)).map(a => {
    const samePhone = !!phone && phoneKey(a.phone) === phone, sameName = !!name && nameKey(a) === name;
    const by = email && [a.email, a.email2].some(m => lower(m) === email) ? 'email' : samePhone && sameName ? 'phone and name' : samePhone ? 'phone' : sameName ? 'name' : '';
    const sure = by === 'email' || by === 'phone and name', later = a.outcome === 'later';
    return by && { match: !sure ? 'possible' : later ? 'later' : 'rejected', by, at: Number(a.rejectedAt) || null, ...(a.outcome === 'never' ? { never: true } : {}), ...(later ? { saved: true, id: a.id } : {}) };
  }).filter(Boolean);
  const newest = (list) => list.sort((x, y) => (y.at || 0) - (x.at || 0))[0], sure = hits.filter(h => h.match !== 'possible');
  return newest(sure.filter(h => h.never)) || newest(sure) || newest(hits) || null;
}
/* on the Do Not Hire list for certain */
const neverHire = (person, applicants, staff) => { const b = rejectedBefore(person, applicants, staff); return !!b && b.match === 'rejected' && !!b.never; };

module.exports = { lower, phoneKey, nameKey, rejectedBefore, neverHire };
