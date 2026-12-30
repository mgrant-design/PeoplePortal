/* api/_shared/signature.js — a signature as a page sends it: { t: a typed name }, or { d: the line that
   was drawn, b: its box }, with only plain drawing commands. → the clean one, or null */
const text = (x) => String(x == null ? '' : x).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

function cleanSign(s) {
  if (s && typeof s.t === 'string' && text(s.t)) return { t: text(s.t) };
  if (s && typeof s.d === 'string' && s.d.length < 60000 && /^M[-MLQ0-9., ]+$/.test(s.d) && Array.isArray(s.b) && s.b.length === 4 && s.b.every(n => Number.isFinite(n) && Math.abs(n) < 5000) && s.b[2] > 0 && s.b[3] > 0) return { d: s.d, b: s.b };
  return null;
}
module.exports = { cleanSign };
