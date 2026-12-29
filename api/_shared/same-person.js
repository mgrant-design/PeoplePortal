/* api/_shared/same-person.js — when two records are the same person. The same email is; so is
   the same phone number with the same name. A name alone, or a phone number alone (a household
   can share one), is only possible. Used when a hire is matched to the roster and when a new
   applicant is checked against the people already rejected. */

const lower = (v) => String(v || '').trim().toLowerCase();
const phoneKey = (v) => { const d = String(v || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? d : ''; };
/* the name without spaces or punctuation, from first and last or else the whole name */
const nameKey = (p) => lower(p.first || p.last ? `${p.first || ''}${p.last || ''}` : p.name).replace(/[^a-z0-9]/g, '');

const isRejected = (a) => !!a.rejected || a.stage === 'rejected';

/* has this person been rejected before? → { match: 'rejected' | 'possible', by, at } or null.
   by: what matched. at: when, in milliseconds, or null when it was not recorded. */
function rejectedBefore(person, applicants) {
  const email = lower(person.email), phone = phoneKey(person.phone), name = nameKey(person);
  const hits = (applicants || []).filter(a => isRejected(a) && !a.test).map(a => {
    const samePhone = !!phone && phoneKey(a.phone) === phone, sameName = !!name && nameKey(a) === name;
    const by = email && lower(a.email) === email ? 'email' : samePhone && sameName ? 'phone and name' : samePhone ? 'phone' : sameName ? 'name' : '';
    return by && { match: by === 'email' || by === 'phone and name' ? 'rejected' : 'possible', by, at: Number(a.rejectedAt) || null };
  }).filter(Boolean);
  const newest = (match) => hits.filter(h => h.match === match).sort((x, y) => (y.at || 0) - (x.at || 0))[0];
  return newest('rejected') || newest('possible') || null;
}

module.exports = { lower, phoneKey, nameKey, rejectedBefore };
