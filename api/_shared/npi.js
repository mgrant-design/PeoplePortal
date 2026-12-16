/* api/_shared/npi.js — looks up an NPI number in the free public NPI registry (NPPES).
   Read-only and public, so it runs the same in Test mode.

   lookup('1234567893') → { found: true, first, last, type, states: ['NY'], status: 'Active' }
                        | { found: false }                       (no such number)
                        | { error: 'registry didn’t answer' }    (timeout, network, bad reply) */

const https = require('https');

function getJson(url) {
  return new Promise((resolve, reject) => {
    const rq = https.get(url, { headers: { Accept: 'application/json' } }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error('status ' + res.statusCode));
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    });
    rq.on('error', reject);
    rq.setTimeout(8000, () => rq.destroy(new Error('timeout')));
  });
}

const validNumber = (n) => /^\d{10}$/.test(String(n || '').trim());

async function lookup(number) {
  const n = String(number || '').trim();
  if (!validNumber(n)) return { found: false };
  let body;
  try { body = await getJson('https://npiregistry.cms.hhs.gov/api/?version=2.1&number=' + n); }
  catch (e) { return { error: 'registry didn’t answer' }; }
  const r = body && Array.isArray(body.results) ? body.results[0] : null;
  if (!r) return { found: false };
  const b = r.basic || {};
  const tax = Array.isArray(r.taxonomies) ? r.taxonomies : [];
  const primary = tax.find(t => t.primary) || tax[0] || {};
  const cap = (s) => String(s || '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
  return {
    found: true,
    first: cap(b.first_name), last: cap(b.last_name), middle: cap(b.middle_name),
    type: primary.desc || '',
    states: [...new Set(tax.map(t => t.state).filter(Boolean))],
    status: b.status === 'A' ? 'Active' : (b.status ? 'Inactive' : ''),
  };
}

module.exports = { lookup, validNumber };
