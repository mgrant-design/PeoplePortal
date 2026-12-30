/* api/_shared/exclusions.js — the lists of people who may not work for an office that takes Medicaid
   or Medicare: the federal list (OIG) and New York's or New Jersey's Medicaid list. Each is a public
   file. A copy of the names is kept in private storage and read again when it is two days old, so a
   person's name never leaves the portal. A match is only a flag for someone to look at.

   check(person, 'NY') → { at, dob, fed: { status, hits }, st: { list: 'NYS' | 'NJ', status, hits } }
     status: 'clear' | 'match' | 'unreachable'; hits: [{ id, name, type, where, dob, npi, since }]
   person: { first, last, others: ['other last name'], dob: 'YYYY-MM-DD', npi }                        */

const crypto = require('crypto');
const https = require('https');
const zlib = require('zlib');
const { containerClient } = require('./blobs');

const BOX = 'exclusionlists', FRESH = 48 * 36e5;
const URLS = {
  fed: 'https://oig.hhs.gov/exclusions/downloadables/UPDATED.csv',
  ny: 'https://apps.omig.ny.gov/exclusions/tabdelimited.aspx',
  nj: 'https://www.nj.gov/treasury/treasfiles/debarment/Debarment-MEDICAL.txt',
};
const NAMES = { ny: 'NYS', nj: 'NJ' };
const listFor = (state) => (/^(NJ|new jersey)$/i.test(String(state || '').trim()) ? 'nj' : 'ny');

function download(url, hops = 3) {
  return new Promise((resolve, reject) => {
    const rq = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops) { res.resume(); return download(new URL(res.headers.location, url).href, hops - 1).then(resolve, reject); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('status ' + res.statusCode)); }
      const parts = [];
      res.on('data', (d) => parts.push(d)); res.on('error', reject);
      res.on('end', () => resolve(Buffer.concat(parts).toString('latin1')));
    });
    rq.on('error', reject);
    rq.setTimeout(20000, () => rq.destroy(new Error('timeout')));
  });
}

/* ---- reading each file into rows: [words of the name, last name first; name; type; where; born; NPI; since] ---- */
const words = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f'’.]/g, '').toUpperCase().replace(/[^A-Z]+/g, ' ').trim();
const cap = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[^a-z'’])[a-z]/g, c => c.toUpperCase());
const day = (s) => { const m = /^(\d{4})(\d{2})(\d{2})$/.exec(s) || (/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(s || '').trim()) || []).slice(0, 4); return m.length !== 4 || m[0].startsWith('0000') ? '' : m[0].includes('/') ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : `${m[1]}-${m[2]}-${m[3]}`; };
const number = (s) => (/^[1-9]\d{9}$/.test(String(s || '').trim()) ? String(s).trim() : '');
function csv(line) { const out = [], re = /("(?:[^"]|"")*"|[^,]*)(,|$)/y; let m; while ((m = re.exec(line))) { out.push(m[1].startsWith('"') ? m[1].slice(1, -1).replace(/""/g, '"') : m[1]); if (!m[2]) break; } return out; }
const lines = (text) => text.split(/\r?\n/);
const readers = {
  fed: (text) => lines(text).slice(1).map(csv).filter(r => r.length > 14 && r[0]).map(r => [words(`${r[0]} ${r[1]} ${r[2]}`), cap([r[1], r[2], r[0]].filter(Boolean).join(' ')), cap(r[5] || r[4]), [cap(r[10]), r[11]].filter(Boolean).join(', '), day(r[8]), number(r[7]), day(r[14])]),
  // companies stand in the same list; a company's name never reads as someone's last and first name with an NPI or a license
  ny: (text) => lines(text).slice(1).map(l => l.split('\t')).filter(r => r.length > 4 && r[0]).flatMap(r => r[0].split('/').map(n => [words(n), cap(n), cap(r[3]), 'New York', '', number(r[2]), day(r[4])])),
  nj: (text, today) => lines(text).map(l => l.split('\t')).filter(r => r.length > 21 && r[1].trim() && !(day(r[20]) && day(r[20]) < today && r[21].trim() !== 'Y'))
    .map(r => { const n = r[1].replace(/\(.*$/, ''), [last, first] = n.split(',', 2); return [words(n), cap(first ? first + ' ' + last : last), cap((/\((.*?)\)?\s*$/.exec(r[1]) || [])[1]).toUpperCase(), [cap(r[10]), r[11]].filter(Boolean).join(', '), '', number(r[8]), day(r[19])]; }),
};
/* a file that came back far shorter than the list has ever been is a wrong page, not a short list */
const LEAST = { fed: 50000, ny: 5000, nj: 2000 };
function parse(key, text, today = new Date().toISOString().slice(0, 10)) {
  const rows = readers[key](text, today).filter(r => r[0].includes(' '));
  if (rows.length < module.exports.LEAST[key]) throw new Error(`${key} list came back with ${rows.length} names`);
  return rows;
}

/* ---- the kept copy ---- */
const held = {};
async function stored(box, key) {
  try {
    const got = await box.getBlockBlobClient(key + '.json.gz').download(), parts = [];
    for await (const d of got.readableStreamBody) parts.push(Buffer.from(d));
    return JSON.parse(zlib.gunzipSync(Buffer.concat(parts)).toString());
  } catch (e) { if (e && e.statusCode === 404) return null; throw e; }
}
async function read(key, now) {
  if (held[key] && now - held[key].at < FRESH) return held[key];
  const box = containerClient(BOX);
  let list = await stored(box, key).catch(() => null);
  if (!list || now - list.at >= FRESH) {
    list = { at: now, rows: parse(key, await module.exports.download(URLS[key])) };
    const data = zlib.gzipSync(JSON.stringify(list));
    await box.createIfNotExists();
    await box.getBlockBlobClient(key + '.json.gz').uploadData(data, { blobHTTPHeaders: { blobContentType: 'application/gzip' } });
  }
  return (held[key] = list);
}

/* ---- finding someone ----
   The same last and first name, or the same NPI. A birthday or an NPI that both have and that differ
   makes it another person. */
function find(rows, p) {
  const first = words(p.first).split(' ')[0], lasts = [p.last, ...(p.others || [])].map(words).filter(Boolean), npi = number(p.npi);
  const starts = lasts.map(l => `${l} ${first}`), named = (n) => !!first && starts.some(s => n === s || n.startsWith(s + ' '));
  const seen = new Set();
  return rows.filter(([n, , , , dob, no]) => (npi && no ? npi === no : named(n) && !(dob && p.dob && dob !== p.dob)))
    .map(([, name, type, where, dob, no, since]) => ({ id: crypto.createHash('sha256').update([name, dob, no, since].join('|')).digest('hex').slice(0, 16), name, type, where, dob, npi: no, since }))
    .filter(h => !seen.has(h.id) && seen.add(h.id)).slice(0, 8);
}
async function check(person, state, { now = Date.now() } = {}) {
  const look = async (key) => {
    try { const hits = find((await read(key, now)).rows, person); return { status: hits.length ? 'match' : 'clear', ...(hits.length ? { hits } : {}) }; }
    catch (e) { return { status: 'unreachable', reason: String((e && e.message) || e).slice(0, 120) }; }
  };
  const st = listFor(state), [fed, own] = await Promise.all([look('fed'), look(st)]);
  return { at: now, dob: !!person.dob, fed, st: { list: NAMES[st], ...own } };
}

module.exports = { check, find, parse, download, listFor, LEAST };
