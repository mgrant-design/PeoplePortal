/* api/_shared/startforms.js — the signed new hire forms as one PDF. The government's own blank
   forms (forms/blank.pdf) are filled in from the answers; the pages without an official form
   are drawn here. Positions are in points from the bottom left of each page.

   build({ v, c, start, check }, { hideSsn }) → Buffer
     v      the answers (start-rules.js), with v.sign { t: name } or { d: path, b: box } and v.signedAt
     c      what the portal knows about the hire (start.js context)
     check  the ID check, once the office has done it (Section 2 of the I-9)
     hideSsn  the hire's own copy shows only the last four digits */

const fs = require('fs');
const path = require('path');
const rules = require('./start-rules');

const FILES = path.join(__dirname, 'forms');
/* pages of forms/blank.pdf */
const I9 = 0, NY = { hour: 1, exempt: 2, hour_es: 3, exempt_es: 4 }, GEN = { en: [5, 6], es: [7, 8] };
const TONGUE = { uk: 'Ukrainian', ar: 'Arabic', fa: 'Farsi', fil: 'Filipino' };
const HEPB = 'I understand that due to my occupational exposure to blood or other potentially infectious materials I may be at risk of acquiring hepatitis B virus (HBV) infection. I have been given the opportunity to be vaccinated with hepatitis B vaccine, at no charge to myself. However, I decline hepatitis B vaccination at this time. I understand that by declining this vaccine, I continue to be at risk of acquiring hepatitis B, a serious disease. If in the future I continue to have occupational exposure to blood or other potentially infectious materials and I want to be vaccinated with hepatitis B vaccine, I can receive the vaccination series at no charge to me.';

/* '2027-01-05' → '01/05/2027' */
const us = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[2]}/${m[3]}/${m[1]}` : ''; };
const easternDay = (t) => new Date(t).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: '2-digit', day: '2-digit', year: 'numeric' });
/* the standard PDF letters: curly quotes made straight, and an accent they lack taken off its letter */
const plain = (t) => String(t == null ? '' : t).replace(/[‘’ʻ]/g, "'").replace(/[“”]/g, '"').replace(/–/g, '-').replace(/[^\x20-\x7e\xa1-\xff]/g, ch => ch.normalize('NFD').replace(/[^\x20-\x7e]/g, ''));

async function build({ v, c, start, check }, { hideSsn = false } = {}) {
  const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
  const blank = await PDFDocument.load(fs.readFileSync(path.join(FILES, 'blank.pdf')));
  const pdf = await PDFDocument.create();
  pdf.setTitle('New Hire Forms'); pdf.setAuthor('Pure Dental');
  const [font, bold] = [await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold)];
  const ink = require('@pdf-lib/fontkit').create(fs.readFileSync(path.join(FILES, 'signature.ttf')));
  const black = rgb(.07, .07, .07);
  const take = async (i) => { const [p] = await pdf.copyPages(blank, [i]); pdf.addPage(p); return p; };
  const put = (p, x, y, t, size = 10, f = font, max) => {
    t = plain(t); if (!t) return;
    while (max && size > 5 && f.widthOfTextAtSize(t, size) > max) size -= .25;
    p.drawText(t, { x, y, size, font: f, color: black });
  };
  const cross = (p, x, y) => { for (const [a, b] of [[1, 7], [7, 1]]) p.drawLine({ start: { x: x + 1, y: y + a }, end: { x: x + 7, y: y + b }, thickness: 1.3, color: black }); };
  const box = (p, x, y, on) => { p.drawRectangle({ x: x + 1.5, y: y + 1.5, width: 9, height: 9, borderWidth: .8, borderColor: black }); if (on) cross(p, x + 2, y + 2); };
  /* a signature standing on a line: a typed name in the signature font, or what was drawn */
  const sign = (p, s, x, y, high, max = 220) => {
    if (!s) return;
    if (s.t) {
      const t = [...String(s.t)].every(ch => ink.hasGlyphForCodePoint(ch.codePointAt(0))) ? String(s.t) : plain(s.t);
      const run = ink.layout(t), em = ink.unitsPerEm, k = Math.min(high * 1.5, max / (run.advanceWidth / em)) / em;
      let from = 0;
      run.glyphs.forEach((g, i) => {
        const at = run.positions[i], d = g.path.scale(k, -k).toSVG();
        if (d) p.drawSvgPath(d, { x: x + 3 + (from + at.xOffset) * k, y: y + 1 + at.yOffset * k, color: black });
        from += at.xAdvance;
      });
      return;
    }
    const [bx, by, w, h] = s.b, k = Math.min(max / w, high * 1.4 / h);
    p.drawSvgPath(s.d, { x: x + 3 - bx * k, y: y + h * k + by * k, scale: k, borderColor: black, borderWidth: 2.6 * k });
  };
  const has = (key) => !!(v.signed || {})[key], when = (key) => (has(key) ? easternDay(v.signed[key]) : ''), mark = (key) => (has(key) ? v.sign : null);
  const name = rules.fullName(v), o = c.office || {}, where = [o.address, o.city, [o.state, o.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const NA = (x) => (String(x || '').trim() ? x : 'N/A');
  const mine = rules.forms(v, c).map(f => f[0]);

  /* ---- Form I-9 ---- */
  const p = await take(I9), at = (x, y, t, size, max) => put(p, x, y, t, size, font, max);
  at(45, 608, v.last, 10, 150); at(206, 608, v.first, 10, 132); at(350, 608, NA((v.middle || '')[0])); at(422, 608, NA(v.other), 10, 150);
  at(45, 583, v.street, 9, 180); at(236, 583, NA(v.apt), 9, 60); at(308, 583, v.city, 9, 144); at(463, 583, v.state, 9); at(512, 583, v.zip, 9);
  at(45, 557, us(v.dob)); at(266, 557, v.mail, 9, 180); at(458, 557, v.cell);
  [...rules.digits(v.ssn).slice(0, 9)].forEach((d, i) => { if (!hideSsn || i > 4) at(153 + i * 11.7, 557, d); else put(p, 153 + i * 11.7, 557, 'X', 9); });
  const st = ['U.S. Citizen', 'Noncitizen National of the U.S.', 'Permanent Resident', 'Authorized to Work Until a Date'].indexOf(v.us), cn = String(v.cn || '');
  if (st >= 0) cross(p, 183, [524, 512, 500, 488][st]);
  if (st === 2) at(393, 501, cn, 9);
  if (st === 3) { at(392, 488, us(v.wu), 9); at(/^A/i.test(cn) ? 183 : rules.digits(cn).length === 11 && cn.length === 11 ? 279 : 399, 447, cn, 9, 95); }
  sign(p, mark('i9'), 46, 424, 15, 300); at(374, 424, when('i9'));
  if (check) {
    const docs = check.docs || [], col = { A: 130, B: 280, C: 424 }, wide = { A: 132, B: 138, C: 150 };
    let a = 0;
    for (const d of docs) {
      const top = d.list === 'A' ? 347 - 73 * a++ : 347, x = col[d.list], w = wide[d.list];
      at(x, top, d.title, 9, w); at(x, top - 18, d.issuer, 9, w); at(x, top - 36, d.number, 9, w); at(x, top - 54, d.expires ? us(d.expires) : 'N/A', 9, w);
    }
    at(464, 114, us(check.firstDay)); at(40, 84, [check.last + ', ' + check.first, check.title].filter(Boolean).join(', '), 9, 244);
    sign(p, check.sign, 294, 83, 13, 180); at(490, 84, easternDay(check.at), 9);
    at(40, 57, c.company, 9, 195); at(246, 57, where, 9, 320);
  }

  /* ---- New York's pay notice, and the Spanish one too for someone who reads Spanish ---- */
  const pay = async (es) => {
    const k = c.pay.hour ? 'hour' : 'exempt', q = await take(NY[k + (es ? '_es' : '')]), w = (x, y, t, size, max) => put(q, x, y, t, size, font, max);
    const G = {
      hour: { co: 468, dba: 411, ph: 314, ma: 255, te: 199, given: [155, 137], rate: [304, 492], none: [295, [455, 437, 420, 402, 384]], day: [387, 368], every: [295, [329, 312, 294]], over: [304, 260], lang: [[519, 410], [519, 379], [656, 381]], name: [522, 306], sign: [522, 262], date: [[523, 231], [553, 231], [583, 231]], by: [522, 196] },
      exempt: { co: 462, dba: 404, ph: 306, ma: 247, te: 192, given: [149, 132], rate: [298, 459], none: [295, [365, 347, 329, 312, 294]], day: [387, 276], every: [295, [237, 219, 202]], lang: [[519, 417], [519, 386], [659, 388]], name: [522, 313], sign: [522, 268], date: [[523, 238], [553, 238], [583, 238]], by: [522, 203] },
      hour_es: { co: 466, dba: 409, ph: 311, ma: 252, te: 197, given: [153, 136], rate: [304, 489], none: [295, [450, 432, 415, 397, 379]], day: [407, 363], every: [295, [326, 309, 291]], over: [304, 257], own: [540, 390], name: [522, 338], sign: [522, 294], date: [[523, 263], [553, 263], [583, 263]], by: [522, 229] },
      exempt_es: { co: 462, dba: 405, ph: 311, ma: 255, te: 203, given: [159, 142], rate: [56, 67], none: [291, [426, 408, 391, 373, 355]], day: [404, 337], every: [291, [298, 281, 263]], own: [648, 414], name: [518, 363], sign: [518, 319], date: [[519, 288], [549, 288], [580, 288]], by: [518, 253] },
    }[k + (es ? '_es' : '')];
    const tel = rules.digits(o.phone).slice(-10), tongue = TONGUE[v.lang];
    w(58, G.co, c.company, 10, 200); w(58, G.dba, 'Pure Dental', 10, 200); w(58, G.ph, where, 10, 205); w(58, G.ma, where, 10, 205);
    if (tel.length === 10) { w(63, G.te, tel.slice(0, 3)); w(100, G.te, tel.slice(3, 6)); w(140, G.te, tel.slice(6)); }
    G.given.forEach((y, i) => box(q, 53, y, !i));
    w(...G.rate, c.pay.hour ? c.pay.rate : c.pay.line, 10, 170); G.none[1].forEach((y, i) => box(q, G.none[0], y, !i));
    w(...G.day, es ? { Monday: 'Lunes', Tuesday: 'Martes', Wednesday: 'Miércoles', Thursday: 'Jueves', Friday: 'Viernes' }[c.payday] : c.payday);
    G.every[1].forEach((y, i) => box(q, G.every[0], y, i === 1));
    if (G.over && c.pay.over) w(...G.over, c.pay.over);
    if (es) w(...G.own, 'español');
    else { box(q, ...G.lang[0], !tongue && v.lang !== 'es'); box(q, ...G.lang[1], !!tongue); if (tongue) w(...G.lang[2], tongue); }
    w(...G.name, name, 10, 225); sign(q, mark('pay'), ...G.sign, 18, 225);
    if (has('pay')) when('pay').split('/').forEach((t, i) => w(...G.date[i], t));
    w(...G.by, [c.preparer, c.preparerTitle].filter(Boolean).join(', '), 10, 225);
  };
  if (mine.includes('pay')) { await pay(false); if (v.lang === 'es') await pay(true); }

  /* ---- our own pages ---- */
  let own = null, y = 0;
  const page = () => { own = pdf.addPage([612, 792]); y = 736; };
  const room = (n) => { if (!own || y < n) page(); };
  const head = (t, n) => { room(n); put(own, 56, y, t, 16, bold); y -= 26; };
  const row = (a, b) => { put(own, 56, y, a, 11); put(own, 220, y, b, 11, bold, 330); y -= 18; };
  const para = (t, size = 9.5) => { let line = ''; for (const word of [...plain(t).split(' '), null]) { if (word === null || font.widthOfTextAtSize(line + ' ' + word, size) > 500) { put(own, 56, y, line, size); y -= size * 1.4; line = word || ''; } else line += (line ? ' ' : '') + word; } };
  const line = (key) => {
    y -= 40; for (const [a, b] of [[56, 380], [420, 556]]) own.drawLine({ start: { x: a, y }, end: { x: b, y }, thickness: .8, color: black });
    sign(own, mark(key), 58, y + 1, 20, 300); put(own, 422, y + 4, when(key), 11); put(own, 56, y - 13, 'Signature', 9); put(own, 420, y - 13, 'Date', 9); y -= 56;
  };
  if (c.nj) {
    const es = v.lang === 'es', [one, two] = GEN[es ? 'es' : 'en'];
    await take(one); const q = await take(two);
    put(q, ...(es ? [321, 227] : [326, 197]), name); sign(q, mark('gen'), ...(es ? [110, 226] : [105, 196]), 15, 160); put(q, ...(es ? [262, 184] : [265, 153]), when('gen'));
    if (c.pay && c.payday) {
      head('Pay Notice', 400);
      [['Name', name], ['Employer', c.company + ', doing business as Pure Dental'], ['Address', where], ['Phone', o.phone], ['Pay Rate', c.pay.line], ['Overtime Rate', c.pay.hour ? '$' + c.pay.over + ' an Hour' : ''], ['Pay Schedule', 'Every Two Weeks'], ['Payday', c.payday]].filter(x => x[1]).forEach(x => row(...x));
      y -= 26;
    }
  }
  if (mine.includes('pol')) { head('Policies Received', 260); rules.receipts(c).forEach(t => { put(own, 56, y, t, 11); y -= 18; }); line('pol'); }
  if (mine.includes('hep')) { head('Hepatitis B Vaccine', 260); para(HEPB); line('hep'); }
  head('Background Check', 200); para('Pure Dental may obtain a background report about you from HireRight, a consumer reporting agency, for employment purposes.', 10.5); y -= 6; row('Answer', v.bg);
  if (v.bgAt) row('Date', easternDay(v.bgAt));
  return Buffer.from(await pdf.save());
}

module.exports = { build, HEPB };
