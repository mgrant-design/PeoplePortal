/* api/_shared/startforms.js — the signed new hire forms as one PDF. The government's own blank
   forms (forms/blank.pdf) are filled in from the answers; the pages without an official form
   are drawn here. Positions are in points from the bottom left of each page.

   build({ v, c, start, check }, { hideSsn }) → Buffer
     v      the answers (start-rules.js), with v.sign { t: name } or { d: path, b: box } and v.signedAt
     c      what the portal knows about the hire (start.js context)
     check  the ID check, once the office has done it (Section 2 of the I-9)
     hideSsn  the hire's own copy shows only the last four digits
   A bank account shows only its last four digits on every copy.
     paper  only the official pages, with what is already known on them and the rest left empty, for
            someone who signs by hand (start-paper.js marks them up)
     only   'i9': just that page, for the ID check of someone who signed by hand */

const fs = require('fs');
const path = require('path');
const rules = require('./start-rules');

const FILES = path.join(__dirname, 'forms');
/* pages of forms/blank.pdf */
const SPANISH_W4 = 12, I9 = 0, NY = { hour: 1, exempt: 2, hour_es: 3, exempt_es: 4 }, GEN = { en: [5, 6], es: [7, 8] }, W4 = 9, NJ_W4 = 10, IT2104 = 11;
const TONGUE = { uk: 'Ukrainian', ar: 'Arabic', fa: 'Farsi', fil: 'Filipino' };
const TERMS = ['I authorize Pure Dental to deposit my pay into this account.', 'I own this account, or I have permission to use it.', 'If a deposit is wrong, Pure Dental may take back the incorrect amount.', 'This permission ends after my final paycheck, or sooner if I end it in writing.'];
const HEPB = 'I understand that due to my occupational exposure to blood or other potentially infectious materials I may be at risk of acquiring hepatitis B virus (HBV) infection. I have been given the opportunity to be vaccinated with hepatitis B vaccine, at no charge to myself. However, I decline hepatitis B vaccination at this time. I understand that by declining this vaccine, I continue to be at risk of acquiring hepatitis B, a serious disease. If in the future I continue to have occupational exposure to blood or other potentially infectious materials and I want to be vaccinated with hepatitis B vaccine, I can receive the vaccination series at no charge to me.';

/* '2027-01-05' → '01/05/2027' */
const us = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[2]}/${m[3]}/${m[1]}` : ''; };
const easternDay = (t) => new Date(t).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: '2-digit', day: '2-digit', year: 'numeric' });
/* the standard PDF letters: curly quotes made straight, and an accent they lack taken off its letter */
const plain = (t) => String(t == null ? '' : t).replace(/[‘’ʻ]/g, "'").replace(/[“”]/g, '"').replace(/–/g, '-').replace(/[^\x20-\x7e\xa1-\xff]/g, ch => ch.normalize('NFD').replace(/[^\x20-\x7e]/g, ''));

async function build({ v, c, start, check }, { hideSsn = false, paper = false, only = '' } = {}) {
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
  const NA = (x) => (String(x || '').trim() ? x : paper ? '' : 'N/A');
  const mine = rules.forms(v, c).map(f => f[0]), home = [v.city, [v.state, v.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');

  const ssn = hideSsn ? 'XXX-XX-' + rules.digits(v.ssn).slice(-4) : v.ssn, first = [v.first, (v.middle || '')[0]].filter(Boolean).join(' ');

  /* ---- taxes: the W-4, then the state's own form ---- */
  if (paper && v.lang === 'es') {
    const q = await take(SPANISH_W4), w = (x, y, t, size, max) => put(q, x, y, t, size, font, max);
    w(97, 680, first, 10, 170); w(272, 680, v.last, 10, 170); w(97, 657, [v.street, v.apt].filter(Boolean).join(', '), 10, 340); w(97, 634, home, 10, 340);
    w(97, 54, c.company, 8, 285); w(97, 45, where, 8, 285); w(392, 41, us(start), 9); w(471, 41, c.ein, 9);
  } else {
    const q = await take(W4), o4 = rules.w4of(v), w = (x, y, t, size, max) => put(q, x, y, t, size, font, max);
    const num = (y, k, right) => { const t = plain(o4[k]); if (t) put(q, right - 4 - font.widthOfTextAtSize(t, 10), y, t); };
    w(97, 687, first, 10, 175); w(277, 687, v.last, 10, 190); w(478, 687, ssn);
    w(97, 663, [v.street, v.apt].filter(Boolean).join(', '), 10, 370); w(97, 639, home, 10, 370);
    if (o4.c) cross(q, 115, [626, 614, 602][o4.c]);
    if (o4.two) cross(q, 564, 386);
    num(309, 'a', 482); num(297, 'b', 482); num(267, 't', 576); num(231, 'i', 576); num(195, 'd', 576); num(177, 'e', 576);
    if (o4.ex) cross(q, 564, 129);
    if (o4.nra) w(505, 112, 'Nonresident Alien', 8);
    sign(q, mark('tax'), 98, 91, 15, 330); w(464, 93, when('tax'));
    w(97, 50, c.company, 9, 285); w(97, 39, where, 9, 285); w(392, 39, us(start), 9); w(471, 39, c.ein, 9);
  }
  if (c.nj) {
    const q = await take(NJ_W4), n = rules.njOf(v), w = (x, y, t, size, max) => put(q, x, y, t, size, font, max);
    w(60, 738, ssn); w(62, 718, name, 10, 300); w(70, 698, [v.street, v.apt].filter(Boolean).join(', '), 10, 290); w(52, 678, v.city, 10, 160); w(246, 678, v.state); w(296, 678, v.zip);
    if (!paper) cross(q, 394.6, [724.4, 712.6, 700.9, 689.2][rules.STATUSES.indexOf(rules.filing(v))]);
    if (!paper) w(500, 637, n.a);
    w(500, 655, n.c); w(510, 619, n.x); w(500, 599, n.e);
    w(23, 541, [c.company, where].filter(Boolean).join(', '), 9, 340); w(420, 541, c.ein, 9);
    sign(q, mark('nj'), 26, 565, 14, 330); w(378, 566, when('nj'));
  } else {
    const q = await take(IT2104), n = rules.nyOf(v), w = (x, y, t, size, max) => put(q, x, y, t, size, font, max), city = rules.cityOf(v), side = [523.3, 563.3];
    w(42, 687, first, 10, 210); w(260, 687, v.last, 10, 170); w(436, 687, ssn);
    w(42, 663, v.street, 10, 280); w(332, 663, v.apt); w(42, 640, v.city, 10, 225); w(275, 640, v.state); w(362, 640, v.zip);
    if (!paper) cross(q, ...[[516.5, 673.5], [564.5, 673.5], [564.5, 660.5]][n.m]);
    if (!paper || v.zip) { cross(q, side[city === 'New York City' ? 0 : 1], 624.3); cross(q, side[city === 'Yonkers' ? 0 : 1], 613.3); }
    if (!paper) ['a', 'b', 'x', 'y', 'z'].forEach((k, i) => w(516, [591, 579, 543, 531, 519][i], n[k]));
    sign(q, mark('ny'), 40, 444, 14, 360); w(420, 447, when('ny'));
    cross(q, 184.5, 307.5); if (!paper && +n.a > 14) cross(q, 395.5, 326.5);
    w(497, 308, us(start).replace(/\D/g, '')); w(38, 187, c.company); w(38, 173, where, 9, 380); w(456, 173, c.ein);
  }

  /* ---- Form I-9 ---- */
  const i = v.i9 ? { ...v, ...v.i9 } : v;
  const p = await take(I9), at = (x, y, t, size, max) => put(p, x, y, t, size, font, max);
  at(45, 608, i.last, 10, 150); at(206, 608, i.first, 10, 132); at(350, 608, NA((i.middle || '')[0])); at(422, 608, NA(i.other), 10, 150);
  at(45, 583, i.street, 9, 180); at(236, 583, NA(i.apt), 9, 60); at(308, 583, i.city, 9, 144); at(463, 583, i.state, 9); at(512, 583, i.zip, 9);
  at(45, 557, us(i.dob)); at(266, 557, i.mail, 9, 180); at(458, 557, i.cell);
  [...rules.digits(i.ssn).slice(0, 9)].forEach((d, n) => { if (!hideSsn || n > 4) at(153 + n * 11.7, 557, d); else put(p, 153 + n * 11.7, 557, 'X', 9); });
  const st = ['U.S. Citizen', 'Noncitizen National of the U.S.', 'Permanent Resident', 'Authorized to Work Until a Date'].indexOf(i.us), cn = String(i.cn || '');
  if (st >= 0) cross(p, 183, [524, 512, 500, 488][st]);
  if (st === 2) at(393, 501, cn, 9);
  if (st === 3) { at(392, 488, us(i.wu), 9); at(/^A/i.test(cn) ? 183 : rules.digits(cn).length === 11 && cn.length === 11 ? 279 : 399, 447, cn, 9, 95); }
  sign(p, v.i9 ? v.i9.sign : mark('i9'), 46, 424, 15, 300); at(374, 424, v.i9 ? easternDay(v.i9.at) : when('i9'));
  if (check) {
    const docs = check.docs || [], col = { A: 130, B: 280, C: 424 }, wide = { A: 132, B: 138, C: 150 };
    let a = 0;
    for (const d of docs) {
      const top = d.list === 'A' ? 347 - 73 * a++ : 347, x = col[d.list], w = wide[d.list];
      at(x, top, d.title, 9, w); at(x, top - 18, d.issuer, 9, w); at(x, top - 36, hideSsn && d.ssn ? 'XXX-XX-' + String(d.number).slice(-4) : d.number, 9, w); at(x, top - 54, d.expires ? us(d.expires) : 'N/A', 9, w);
    }
    at(464, 114, us(check.firstDay)); at(40, 84, [check.last + ', ' + check.first, check.title].filter(Boolean).join(', '), 9, 244);
    sign(p, check.sign, 294, 83, 13, 180); at(490, 84, easternDay(check.at), 9);
    at(40, 57, c.company, 9, 195); at(246, 57, where, 9, 320);
  }
  if (only === 'i9') { for (let n = pdf.getPageCount() - 2; n >= 0; n--) pdf.removePage(n); return Buffer.from(await pdf.save()); }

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

  if (paper && c.nj) for (const i of GEN[v.lang === 'es' ? 'es' : 'en']) {
    const q = await take(i); if (i === 6) put(q, 326, 197, name); if (i === 8) put(q, 321, 227, name);
  }
  if (paper) return Buffer.from(await pdf.save());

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
      [['Name', name], ['Employer', c.company + ', doing business as Pure Dental'], ['Address', where], ['Phone', o.phone], ['Pay Rate', c.pay.line], ['Overtime Rate', c.pay.hour ? '$' + c.pay.over + ' an Hour' : ''], ['Pay Schedule', 'Every Two Weeks'], ['Payday', c.payday], ['First Paycheck', us(c.firstPay)]].filter(x => x[1]).forEach(x => row(...x));
      y -= 26;
    }
  }
  head('Direct Deposit', 330);
  [['Name', name], ['Account Type', v.btype], ['Routing Number', v.rout], ['Account Number', v.acctEnd || v.acct ? 'Ends in ' + (v.acctEnd || rules.digits(v.acct).slice(-4)) : ''], ['Amount', 'Full Paycheck']].forEach(x => row(...x));
  y -= 6; TERMS.forEach(t => { put(own, 56, y, t, 10.5); y -= 16; }); line('dd');
  if (mine.includes('pol')) { head('Policies Received', 260); rules.receipts(c).forEach(t => { put(own, 56, y, t, 11); y -= 18; }); line('pol'); }
  if (mine.includes('hep')) { head('Hepatitis B Vaccine', 260); para(HEPB); line('hep'); }
  head('Background Check', 200); para('Pure Dental may obtain a background report about you from HireRight, a consumer reporting agency, for employment purposes.', 10.5); y -= 6; row('Answer', v.bg);
  if (v.bgAt) row('Date', easternDay(v.bgAt));
  return Buffer.from(await pdf.save());
}

/* the pages someone signed by hand, as one PDF. files: [{ data, type }]. Throws for one that can't be opened */
async function join(files) {
  const { PDFDocument } = require('pdf-lib'), pdf = await PDFDocument.create();
  pdf.setTitle('New Hire Forms'); pdf.setAuthor('Pure Dental');
  for (const f of files) {
    if (f.type === 'application/pdf') { const from = await PDFDocument.load(f.data); (await pdf.copyPages(from, from.getPageIndices())).forEach(p => pdf.addPage(p)); continue; }
    const pic = await (f.type === 'image/png' ? pdf.embedPng(f.data) : pdf.embedJpg(f.data)), wide = pic.width > pic.height, size = wide ? [792, 612] : [612, 792];
    const k = Math.min(size[0] / pic.width, size[1] / pic.height), w = pic.width * k, h = pic.height * k;
    pdf.addPage(size).drawImage(pic, { x: (size[0] - w) / 2, y: (size[1] - h) / 2, width: w, height: h });
  }
  return Buffer.from(await pdf.save());
}

module.exports = { join, build, HEPB, TERMS };
