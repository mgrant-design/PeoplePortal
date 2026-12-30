/* start-rules.js — the new hire forms: which questions a person is asked, what still counts as
   missing, and which forms the one signature goes on. Shared by the page (start.js) and the
   server (copied into api/_shared by npm run sync and the deploy), so both always agree.

   v: the answers. { first, last, …, ok: { question: 1 }, skip: { question: 1 }, signed: { form: time } }
   c: what the portal knows about the hire. { first, clinical, frontdesk, nj, pay, payday, firstPay, policies }
     pay       { hour, rate, over } or null when the pay on the offer is not a plain amount
     payday    'Friday', or '' until an administrator picks it
     firstPay  '2027-01-15', the day of the first paycheck, or '' until the pay dates are set
     policies  { handbook, privacy }: the policies that have a full copy to send */
(function () {
  const PI = 'Personal Information', WE = 'Work Eligibility', TX = 'Tax Forms', LC = 'CPR and Hepatitis B', DD = 'Direct Deposit', RS = 'Read and Sign';
  const PARTS = [PI, WE, TX, LC, DD, RS];
  const YN = ['Yes', 'No'], NUM = ['0', '1', '2', '3', '4', '5', '6', '7', '8'];
  const STATUS = ['U.S. Citizen', 'Permanent Resident', 'Authorized to Work Until a Date', 'Noncitizen National of the U.S.'];
  const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA GU HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VI VA WA WV WI WY'.split(' ');
  const BG = ['Decline', 'Give Permission'], HEP = ['Vaccinated', 'Vaccine Requested', 'Vaccine Declined'];
  const SIZES = ['Women’s ', 'Men’s '].flatMap(w => ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'].map(z => w + z));
  const LANGS = ['en', 'es', 'uk', 'ar', 'fa', 'fil'];
  const POLICIES = ['Handbook', 'Confidentiality', 'Patient Privacy', 'Harassment Prevention'];

  /* each box: [name, label, width in sixths, kind, needed, choices] */
  const ABOUT = [['first', 'First Name', 2, 'text', 1], ['middle', 'Middle Name', 2, 'text'], ['last', 'Last Name', 2, 'text', 1], ['other', 'Other Last Names', 2, 'text'], ['dob', 'Birthday', 2, 'date', 1], ['ssn', 'Social Security Number', 2, 'ssn', 1],
    ['street', 'Street Address', 4, 'text', 1], ['apt', 'Apartment', 2, 'text'], ['city', 'City', 2, 'text', 1], ['state', 'State', 2, 'sel', 1, ['', ...STATES]], ['zip', 'ZIP Code', 2, 'text', 1], ['cell', 'Phone', 3, 'tel', 1], ['mail', 'Email', 3, 'text', 1]];
  /* someone who gets a uniform at the start picks the size here; clinical staff order theirs later */
  const SIZE = ['size', 'Uniform Size', 2, 'usz', 1];
  const about = (c) => (c.frontdesk ? [...ABOUT.map(f => (f[0] === 'cell' || f[0] === 'mail' ? [f[0], f[1], 2, ...f.slice(3)] : f)), SIZE] : ABOUT);
  const fullName = (v) => [v.first, v.middle, v.last].filter(Boolean).join(' ');
  const receipts = (c) => { const p = c.policies || {}; return POLICIES.filter(x => (x === 'Patient Privacy' ? p.privacy : p.handbook)); };

  /* the questions, in order. Each answer decides what still has to be asked. */
  function questions(v, c) {
    const l = [], q = (id, part, t, k, o) => l.push({ id, part, t, k, ...o }), skip = 'Skip for Now';
    q('hello', '', 'Welcome, ' + c.first + '.', 'hello');
    /* signing by hand skips every question */
    if (v.paper) { q('paper', '', 'Paper Forms', 'paper'); q('end', '', '', 'end'); return l; }
    q('bg', RS, 'Background Check', 'pick', { p: 'Pure Dental may obtain a background report about you from HireRight, a consumer reporting agency, for employment purposes.', opts: BG });
    q('photo', '', 'Driver’s License', 'photo', { p: 'Personal information will be filled in automatically from the photo.', skip: 'Type It Instead' });
    q('right', PI, PI, 'facts', { boxes: about(c), skip });
    q('us', WE, WE, 'pick', { opts: STATUS });
    if (/Perm|Until/.test(v.us || '')) q('num', WE, /Perm/.test(v.us) ? 'Permanent Resident Card' : 'Work Authorization', 'boxes', { boxes: /Perm/.test(v.us) ? [['cn', 'USCIS or A-Number', 6, 'text', 1]] : [['wu', 'Expires', 3, 'date', 1], ['cn', 'A-Number, I-94 or Passport', 3, 'text', 1]], skip });
    const wed = v.married === 'Yes', kin = v.dep === 'Yes', later = !!(v.skip || {}).tax;
    q('tax', TX, 'Taxes', 'group', { groups: [[['married', 'Married', YN], ['two', 'Second Job', YN]], [['dep', 'Dependents', YN, 'Children or relatives listed on your tax return.'], ['itm', 'Itemized Deductions', YN, 'Used on your tax return instead of the standard deduction.']]], skip });
    /* only what the first page leaves open */
    if (!later && (wed || kin)) q('tax2', TX, 'Tax Details', 'group', { groups: [...(wed ? [[['joint', 'Taxes Filed Together', YN], ...(v.two === 'Yes' ? [] : [['sw', 'Working Spouse', YN]])]] : []), ...(kin ? [[['kids', 'Dependents Under 17', NUM]], [['deps', 'Other Dependents', NUM]], ...(wed ? [] : [[['hoh', 'Pays Over Half of Home Costs', YN]]])] : [])], skip });
    /* the totals are on last year's return; the forms get what is over the standard deduction */
    if (!later && v.itm === 'Yes') q('tax3', TX, 'Itemized Deductions', 'boxes', { p: 'The total is on last year’s tax return, and an estimate works too.', boxes: [['fitm', 'Federal Total (Schedule A, Line 17)', 6, 'usd', 1], c.nj ? ['nja', 'New Jersey Allowances', 6, 'num'] : ['sitm', 'New York Total (Form IT-196, Line 49)', 6, 'usd', 1]], skip });
    q('emer', PI, 'Emergency Contact', 'boxes', { boxes: [['ename', 'Name', 6, 'text', 1], ['rel', 'Relationship', 3, 'text', 1], ['ephone', 'Phone', 3, 'tel', 1]], skip });
    if (c.clinical) q('cpr', LC, LC, 'boxes', { boxes: [['cp', 'CPR Card Photo', 3, 'file', 1], ['cx', 'CPR Card Expires', 3, 'date', 1], ['hep', 'Hepatitis B Vaccine', 6, 'sel', 1, ['', ...HEP]]], skip });
    q('bank', DD, 'Pay', 'boxes', { pay: true, boxes: [['rout', 'Routing Number', 3, 'dig', 1], ['acct', 'Account Number', 3, 'dig', 1], ['btype', 'Account Type', 6, 'sel', 1, ['', 'Checking', 'Savings']]], skip });
    q('pol', RS, 'Policies', 'pol', { p: receipts(c).length === POLICIES.length ? 'A full copy of each policy will be sent by email.' : '' });
    if (c.nj) q('njn', RS, 'New Jersey Notices', 'pol', { p: 'A full copy of each notice will be sent by email.', nj: true });
    q('sign', RS, 'Review Your Answers and Sign', 'sign');
    q('end', '', '', 'end');
    return l;
  }

  /* the short version of each policy */
  const SHORT={'Handbook':[['Running Late','The manager needs to know ASAP and at least 1 hour before the shift starts.'],['Time Off','Planned time off is requested at least two weeks ahead.'],['Time Clock','Hours are recorded on a computer at work, not on a phone.'],['Cell Phones','Personal phones are for breaks and meals.']],
  'Confidentiality':[['What Is Private','Sales reports, marketing plans, and customer lists are private.'],['Sharing','Company information is only shared with approval from management.'],['Reporting','If someone is sharing company information, the supervisor needs to know.']],
  'Patient Privacy':[['What Is Private','Names, photos, X-rays, appointments, treatment, insurance, and payments are private.'],['Phones','Patient photos are not kept on personal phones or posted online without the patient’s written permission.'],['Reporting','A possible privacy problem is reported to Human Resources right away.']],
  'Harassment Prevention':[['Who Is Protected','The policy protects employees, vendors, visitors, customers, and clients.'],['Reporting','Harassment can be reported to Human Resources or any manager.'],['After a Report','Every report is investigated, and nobody can be punished for making one.']]};
  const POLS=[['Handbook','Schedules, time off, pay, and workplace rules at Pure Dental.'],['Confidentiality','Sales reports, customer lists, and other company information stay private.'],['Patient Privacy','Patient records are only opened when the work requires it.'],['Harassment Prevention','Harassment is not allowed, and nobody can be punished for reporting it.']];
  /* New Jersey hires read these as well */
  const NJN=[['Pay Notice','Pay rate, overtime rate, and payday.'],['Sick Leave','One hour is earned for every 30 hours worked, up to 40 hours a year.'],['Family Leave Insurance','New Jersey pays part of a paycheck during family leave.'],['Whistleblower Protection','Nobody can be punished for reporting something illegal or unsafe.']];
  Object.assign(SHORT,{'Sick Leave':[['Earning Time','One hour of sick leave is earned for every 30 hours worked, up to 40 hours a year.'],['First Use','Sick leave can be used starting 120 days after the first day of work.'],['Covered Reasons','Illness, medical care, care for family, domestic or sexual violence, school meetings, and public health emergencies are covered.'],['Protection','Nobody can be punished for asking for sick leave or using it.']],
  'Family Leave Insurance':[['Amount','New Jersey pays 85% of average weekly wages, up to a yearly limit.'],['Length','Payments last up to 12 weeks in a row, or 56 separate days, in a 12-month period.'],['Covered Reasons','A new child, care for a loved one, and domestic or sexual violence are covered.'],['Applying','Applications are made at myleavebenefits.nj.gov/fli.']],
  'Whistleblower Protection':[['Protection','Nobody can be punished for reporting something they reasonably believe is illegal, fraudulent, or unsafe for patients.'],['Refusing','Nobody can be punished for refusing to take part in it.'],['Reporting to the Government','A supervisor gets a written notice first, unless a supervisor already knows or it is an emergency.']]});

  const LATIN = /^[ -~\u00a0-\u024f\u2018\u2019\u02bb]*$/;   // the government's forms are filled in with English letters
  const digits = (x) => String(x || '').replace(/\D/g, '');
  /* a bank's routing number carries its own check digit */
  const goodRouting = (r) => /^\d{9}$/.test(r) && [...r].reduce((t, d, i) => t + d * [3, 7, 1][i % 3], 0) % 10 === 0;
  /* what is wrong with one box: true when it still needs an answer */
  function boxLacks(f, v) {
    const x = String(v[f[0]] == null ? '' : v[f[0]]).trim();
    if (f[0] === 'ssn') return digits(x).length !== 9 && !(v.ssnEnd && !x);
    if (f[0] === 'acct') return !/^\d{4,17}$/.test(x) && !(v.acctEnd && !x);
    if (!x) return !!f[4];
    if (f[0] === 'rout') return !goodRouting(x);
    if (f[3] === 'usd' || f[3] === 'num') return !/^[\d,]+$/.test(x);
    if (f[3] === 'sel') return !f[5].includes(x);
    if (f[3] === 'date') return !/^(19|20)\d{2}-\d{2}-\d{2}$/.test(x);
    if (f[3] === 'tel') return digits(x).length < 10;
    if (f[0] === 'zip') return !/^\d{5}(-\d{4})?$/.test(x);
    if (f[0] === 'mail') return !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x);
    if (f[0] === 'size') return !SIZES.includes(x);
    return !LATIN.test(x);
  }
  /* the boxes and choices a question still needs */
  function lacks(v, q) {
    if (q.k === 'pick') return q.opts.includes(v[q.id]) ? [] : [q.id];
    if (q.groups) return q.groups.flat().filter(g => !g[2].includes(v[g[0]])).map(g => g[0]);
    if (q.boxes) return q.boxes.filter(f => boxLacks(f, v)).map(f => f[0]);
    return [];
  }

  /* ---- taxes: what the official forms get from the answers. Anything the person changes on a form
     itself is in v.w4, v.ny or v.nj, and wins. ---- */
  const cash = (x) => +digits(x) || 0, money = (x) => { const d = digits(x).slice(0, 7); return d ? (+d).toLocaleString('en-US') : ''; };
  const STATUSES = ['Single', 'Married, Filing Together', 'Married, Filing Separately', 'Head of Household'];
  const fromAnswers = (v) => (v.married === 'Yes' ? (v.joint === 'No' ? STATUSES[2] : STATUSES[1]) : v.hoh === 'Yes' && v.dep === 'Yes' ? STATUSES[3] : STATUSES[0]);
  /* how they file: their answers, unless they marked another box on the W-4 */
  function filing(v) {
    const had = fromAnswers(v), c = (v.w4 || {}).c;
    if (c == null || c === (v.married ? { [STATUSES[1]]: '1', [STATUSES[3]]: '2' }[had] || '0' : '')) return had;
    return c === '1' ? STATUSES[1] : c === '2' ? STATUSES[3] : v.married === 'Yes' ? STATUSES[2] : STATUSES[0];
  }
  /* New York City and Yonkers have their own tax, and the ZIP code says who lives there */
  const cityOf = (v) => (/^(10[0-4]|11[12346]|1100[45])/.test(v.zip || '') ? 'New York City' : /^107(0[1-5]|10)/.test(v.zip || '') ? 'Yonkers' : '');
  /* the 2027 W-4: the box in step 1(c), then each amount by its line */
  const W4_STANDARD = { 0: 16600, 1: 33200, 2: 24925 };
  function w4of(v) {
    const f = fromAnswers(v), jobs = v.two === 'Yes' || (f === STATUSES[1] && v.sw === 'Yes'), kin = v.dep === 'Yes', own = v.w4 || {};
    const o = { c: v.married ? { [STATUSES[1]]: '1', [STATUSES[3]]: '2' }[f] || '0' : '', two: jobs ? '1' : '', a: kin ? money(+v.kids * 2300) : '', b: kin ? money(+v.deps * 500) : '', i: '', d: '', e: '', ex: '', nra: '', ...own };
    if (own.d == null && v.itm === 'Yes') o.d = money(Math.max(0, cash(v.fitm) - (W4_STANDARD[o.c] || W4_STANDARD[0])));
    if (o.t == null) o.t = money(cash(o.a) + cash(o.b));
    return o;
  }
  const njOf = (v) => ({ c: '', a: v.nja || String((v.dep === 'Yes' && (+v.kids || 0) + (+v.deps || 0)) || 0), x: '', e: '', ...v.nj });
  /* New York's worksheet: dependents, two for a head of household with one job, two for a New York City
     resident, and one for every $1,000 of itemized deductions over the state's standard deduction */
  const NY_STANDARD = [8000, 16050, 8000, 11200];
  function nyOf(v) {
    const f = STATUSES.indexOf(filing(v)), city = cityOf(v) === 'New York City', jobs = v.two === 'Yes' || v.sw === 'Yes', kin = v.dep === 'Yes' ? (+v.kids || 0) + (+v.deps || 0) : 0;
    const itm = v.itm === 'Yes' ? Math.floor(Math.max(0, cash(v.sitm) - NY_STANDARD[f]) / 1000) : 0, hoh = f === 3 && !jobs ? 2 : 0, none = f === 0 && !jobs && !kin && !itm;
    return { m: f === 0 || f === 3 ? 0 : f === 2 || v.sw === 'Yes' ? 2 : 1, a: String(none ? 0 : kin + itm + hoh + (city ? 2 : 0)), b: city ? String(none ? 0 : kin + itm + hoh) : '', x: '', y: '', z: '', ...v.ny };
  }
  /* what a line on one of these forms may hold: → the clean value, or null when there is no such line */
  function cleanLine(form, line, x) {
    x = String(x == null ? '' : x);
    const two = (y) => digits(y).slice(0, 2), one = (...l) => (l.includes(x) ? x : null);
    if (form === 'w4') return line === 'c' ? one('0', '1', '2') : ['two', 'ex', 'nra'].includes(line) ? one('', '1') : /^[abtide]$/.test(line) ? money(x) : null;
    if (form === 'nj') return line === 'c' ? x.replace(/[^a-e]/gi, '').slice(0, 1).toUpperCase() : line === 'a' ? two(x) : line === 'x' ? money(x) : line === 'e' ? one('', 'EXEMPT') : null;
    if (form === 'ny') return line === 'm' ? (['0', '1', '2'].includes(x) ? +x : null) : /^[ab]$/.test(line) ? two(x) : /^[xyz]$/.test(line) ? money(x) : null;
    return null;
  }
  /* one line changed on a form: the signature comes off that form, and off the state's when how they file changed */
  function setLine(v, form, line, x) {
    const y = cleanLine(form, line, x);
    if (y === null) return false;
    v[form] = { ...v[form], [line]: y };
    if (form === 'w4' && (line === 'a' || line === 'b')) delete v.w4.t;
    for (const f of form !== 'w4' ? [form] : line === 'c' ? ['tax', 'ny', 'nj'] : ['tax']) delete (v.signed || {})[f];
    return true;
  }
  /* answers that no longer apply are forgotten */
  function tidy(v) {
    if (v.married !== 'Yes') { delete v.joint; delete v.sw; } else delete v.hoh;
    if (v.two === 'Yes') delete v.sw;
    if (v.dep !== 'Yes') { delete v.kids; delete v.deps; delete v.hoh; }
    if (v.itm !== 'Yes') { delete v.fitm; delete v.sitm; delete v.nja; }
  }

  /* the forms the signature goes on: [key, name, ready, one line]. A form still missing an answer is not ready */
  function forms(v, c) {
    const l = questions(v, c), done = (...a) => a.every(id => !l.some(q => q.id === id) || (v.ok || {})[id]), got = receipts(c);
    const taxed = done('right', 'tax', 'tax2', 'tax3'), files = filing(v), end = v.acctEnd || digits(v.acct).slice(-4);
    return [
      ['tax', 'Tax Forms', taxed, [files, cityOf(v)].filter(Boolean).join(', ')],
      ['i9', 'I-9', done('right', 'us', 'num'), v.us || ''],
      c.nj ? ['nj', 'NJ-W4', taxed, files] : ['ny', 'IT-2104', taxed, files],
      ['dd', 'Direct Deposit', done('right', 'bank'), (v.btype || '') + (end ? ' ending in ' + end : '')],
      ...(c.nj ? [['gen', 'Gender Equity Notice', done('right'), '']] : c.pay && c.payday ? [['pay', 'Pay Notice', done('right'), c.pay.line]] : []),
      ...(got.length ? [['pol', 'Policies Received', done('pol'), got.length === POLICIES.length ? 'Handbook, Confidentiality, Patient Privacy, and Harassment Prevention' : got.join(', ')]] : []),
      ...(/Decl/.test(v.hep || '') ? [['hep', 'Hepatitis B Vaccine', done('cpr'), 'Declined']] : []),
    ];
  }
  const unsigned = (v, c) => (v.paper ? ((v.signed || {}).paper ? [] : [['paper', 'Paper Forms', true, '']]) : forms(v, c)).filter(f => f[2] && !(v.signed || {})[f[0]]);
  const asked = (v, c) => questions(v, c).filter(q => q.part);
  const answered = (v, c, q) => (q.id === 'sign' ? Object.keys(v.signed || {}).length > 0 && !unsigned(v, c).length : !!(v.ok || {})[q.id]);
  const missing = (v, c) => asked(v, c).filter(q => q.id !== 'sign' && !answered(v, c, q));

  /* changing an answer takes the signature off the forms it is on, and only those. Once their ID is checked
     the I-9 is finished: v.i9 keeps what they signed on it (the server's copy), and it stays signed */
  const I9 = ['first', 'middle', 'last', 'other', 'dob', 'ssn', 'street', 'apt', 'city', 'state', 'zip', 'cell', 'mail', 'us', 'cn', 'wu'];
  const ALL = ['tax', 'i9', 'nj', 'ny', 'dd', 'pay', 'gen'], TAXES = ['tax', 'nj', 'ny'];
  const TOUCH = { photo: ALL, right: ALL, us: ['i9'], num: ['i9'], tax: TAXES, tax2: TAXES, tax3: TAXES, bank: ['dd'], cpr: ['hep'] };
  /* a changed page: its signatures come off, and the tax forms are filled in again from the answers */
  function unsign(v, id) {
    for (const f of TOUCH[id] || []) if (f !== 'i9' || !v.i9) delete (v.signed || {})[f];
    if (/^tax/.test(id)) { tidy(v); delete v.w4; delete v.ny; delete v.nj; }
  }
  const FIELDS = { bg: ['bg'], photo: ['first', 'middle', 'last', 'dob', 'street', 'apt', 'city', 'state', 'zip'], tax: ['married', 'two', 'dep', 'itm'], tax2: ['joint', 'sw', 'kids', 'deps', 'hoh'], tax3: ['fitm', 'sitm', 'nja'], bank: ['rout', 'acct', 'btype'], right: [...ABOUT.map(f => f[0]), 'size'], us: ['us'], num: ['wu', 'cn'], emer: ['ename', 'rel', 'ephone'], cpr: ['cx', 'hep'] };

  /* where each part stands, for the Onboarding page: [{ key, left, begun }] */
  function parts(v, c) {
    if (v.paper) { const left = (v.signed || {}).paper ? 0 : 1; return PARTS.filter(p => p !== LC || c.clinical).map(key => ({ key, left, begun: !left })); }
    const l = asked(v, c);
    return PARTS.filter(p => l.some(q => q.part === p)).map(p => {
      const mine = l.filter(q => q.part === p);
      return { key: p, left: mine.filter(q => !answered(v, c, q)).length, begun: mine.some(q => answered(v, c, q)) };
    });
  }

  const api = { SHORT, POLS, NJN, I9, NUM, STATUSES, ABOUT, goodRouting, cash, money, filing, cityOf, w4of, njOf, nyOf, setLine, unsign, PARTS, STATUS, STATES, BG, HEP, SIZES, LANGS, POLICIES, FIELDS, TOUCH, questions, lacks, forms, unsigned, asked, answered, missing, parts, receipts, fullName, digits };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PD_START_RULES = api;
})();
