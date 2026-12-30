/* start-rules.js — the new hire forms: which questions a person is asked, what still counts as
   missing, and which forms the one signature goes on. Shared by the page (start.js) and the
   server (copied into api/_shared by npm run sync and the deploy), so both always agree.

   v: the answers. { first, last, …, ok: { question: 1 }, skip: { question: 1 }, signed: { form: time } }
   c: what the portal knows about the hire. { first, clinical, frontdesk, nj, pay, payday, policies }
     pay       { hour, rate, over } or null when the pay on the offer is not a plain amount
     payday    'Friday', or '' until an administrator picks it
     policies  { handbook, privacy }: the policies that have a full copy to send */
(function () {
  const PI = 'Personal Information', WE = 'Work Eligibility', LC = 'CPR and Hepatitis B', RS = 'Read and Sign';
  const PARTS = [PI, WE, LC, RS];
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
    q('bg', RS, 'Background Check', 'pick', { p: 'Pure Dental may obtain a background report about you from HireRight, a consumer reporting agency, for employment purposes.', opts: BG });
    q('right', PI, PI, 'facts', { boxes: about(c), skip });
    q('us', WE, WE, 'pick', { opts: STATUS });
    if (/Perm|Until/.test(v.us || '')) q('num', WE, /Perm/.test(v.us) ? 'Permanent Resident Card' : 'Work Authorization', 'boxes', { boxes: /Perm/.test(v.us) ? [['cn', 'USCIS or A-Number', 6, 'text', 1]] : [['wu', 'Expires', 3, 'date', 1], ['cn', 'A-Number, I-94 or Passport', 3, 'text', 1]], skip });
    q('emer', PI, 'Emergency Contact', 'boxes', { boxes: [['ename', 'Name', 6, 'text', 1], ['rel', 'Relationship', 3, 'text', 1], ['ephone', 'Phone', 3, 'tel', 1]], skip });
    if (c.clinical) q('cpr', LC, LC, 'boxes', { boxes: [['cp', 'CPR Card Photo', 3, 'file', 1], ['cx', 'CPR Card Expires', 3, 'date', 1], ['hep', 'Hepatitis B Vaccine', 6, 'sel', 1, ['', ...HEP]]], skip });
    q('pol', RS, 'Policies', 'pol', { p: receipts(c).length === POLICIES.length ? 'A full copy of each policy will be sent by email.' : '' });
    if (c.nj) q('njn', RS, 'New Jersey Notices', 'pol', { p: 'A full copy of each notice will be sent by email.', nj: true });
    q('sign', RS, 'Review Your Answers and Sign', 'sign');
    q('end', '', '', 'end');
    return l;
  }

  const LATIN = /^[ -~\u00a0-\u024f\u2018\u2019\u02bb]*$/;   // the government's forms are filled in with English letters
  const digits = (x) => String(x || '').replace(/\D/g, '');
  /* what is wrong with one box: true when it still needs an answer */
  function boxLacks(f, v) {
    const x = String(v[f[0]] == null ? '' : v[f[0]]).trim();
    if (f[0] === 'ssn') return digits(x).length !== 9 && !(v.ssnEnd && !x);
    if (!x) return !!f[4];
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
    if (q.boxes) return q.boxes.filter(f => boxLacks(f, v)).map(f => f[0]);
    return [];
  }

  /* the forms the signature goes on: [key, name, ready, one line]. A form still missing an answer is not ready */
  function forms(v, c) {
    const l = questions(v, c), done = (...a) => a.every(id => !l.some(q => q.id === id) || (v.ok || {})[id]), got = receipts(c);
    return [
      ['i9', 'I-9', done('right', 'us', 'num'), v.us || ''],
      ...(c.nj ? [['gen', 'Gender Equity Notice', done('right'), '']] : c.pay && c.payday ? [['pay', 'Pay Notice', done('right'), c.pay.line]] : []),
      ...(got.length ? [['pol', 'Policies Received', done('pol'), got.length === POLICIES.length ? 'Handbook, Confidentiality, Patient Privacy, and Harassment Prevention' : got.join(', ')]] : []),
      ...(/Decl/.test(v.hep || '') ? [['hep', 'Hepatitis B Vaccine', done('cpr'), 'Declined']] : []),
    ];
  }
  const unsigned = (v, c) => forms(v, c).filter(f => f[2] && !(v.signed || {})[f[0]]);
  const asked = (v, c) => questions(v, c).filter(q => q.part);
  const answered = (v, c, q) => (q.id === 'sign' ? Object.keys(v.signed || {}).length > 0 && !unsigned(v, c).length : !!(v.ok || {})[q.id]);
  const missing = (v, c) => asked(v, c).filter(q => q.id !== 'sign' && !answered(v, c, q));

  /* changing an answer takes the signature off the forms it is on, and only those */
  const TOUCH = { right: ['i9', 'pay', 'gen'], us: ['i9'], num: ['i9'], cpr: ['hep'] };
  const FIELDS = { bg: ['bg'], right: [...ABOUT.map(f => f[0]), 'size'], us: ['us'], num: ['wu', 'cn'], emer: ['ename', 'rel', 'ephone'], cpr: ['cx', 'hep'] };
  const questionOf = (field) => Object.keys(FIELDS).find(id => FIELDS[id].includes(field)) || '';

  /* where each part stands, for the Onboarding page: [{ key, left, begun }] */
  function parts(v, c) {
    const l = asked(v, c);
    return PARTS.filter(p => l.some(q => q.part === p)).map(p => {
      const mine = l.filter(q => q.part === p);
      return { key: p, left: mine.filter(q => !answered(v, c, q)).length, begun: mine.some(q => answered(v, c, q)) };
    });
  }

  const api = { PARTS, STATUS, STATES, BG, HEP, SIZES, LANGS, POLICIES, FIELDS, TOUCH, questions, lacks, forms, unsigned, asked, answered, missing, questionOf, parts, receipts, fullName, digits };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PD_START_RULES = api;
})();
