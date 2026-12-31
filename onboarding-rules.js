/* onboarding-rules.js — a hire's onboarding run: which steps it has, and what each step
   shows. Shared by the Onboarding page and the server (copied into api/_shared by npm run
   sync and the deploy), so the page, the Chat card and the server always agree.

   A run is saved by the server (api/_shared/onboarding.js) when an offer is signed. This
   file only reads it: stepsFor(run) → [{ key, label, state, chip, text, card, mono }]
     state  'done' | 'waiting' | 'flag' | 'error'. Only 'done' counts as done, so a run
            with an error step never reads as all done.
     chip   the badge on the page ("Sent", "Mismatch", "1 of 2 Done")
     text   the line under the step's name on the page
     card   the text on the right of the step's line on the Chat card
     mono   text is an error label, shown in code style
     auto   the portal does it by itself, or it is kept track of beside the steps: it stands under
            Automatic on the page and is not counted there
     hush   never on the Chat card, which the whole team reads */
(function () {
  const TZ = 'America/New_York';

  /* Which accounts a hire needs, by role. Carried over from the old account rules; to be
     confirmed with IT. An account marked auto is made by the portal (Google Workspace);
     the rest are made by a person. An account item on a run can carry:
       doneAt, doneByName   made (by a person, or 'People Portal')
       test                 the Email switch was on Test, so the account was not made
       error                the portal tried and could not ('google · no admin connected') */
  const ACCOUNTS = {
    dentist: [
      { key: 'google', label: 'Google Workspace', detail: 'OU /Clinical/Providers · clinical@, providers@ · Business Standard', auto: true, ou: '/Clinical/Providers', groups: ['clinical', 'providers'], sku: 'Business Standard' },
      { key: 'denticon', label: 'Denticon', detail: 'Provider — Doctor · Linked to NPI' },
      { key: 'dosespot', label: 'DoseSpot', detail: 'Clinician (EPCS) · Schedules II–V' },
    ],
    hygienist: [
      { key: 'google', label: 'Google Workspace', detail: 'OU /Clinical/Hygiene · clinical@, hygiene@ · Business Starter', auto: true, ou: '/Clinical/Hygiene', groups: ['clinical', 'hygiene'], sku: 'Business Starter' },
      { key: 'denticon', label: 'Denticon', detail: 'Clinical — Hygienist · Linked to NPI' },
    ],
    assistant: [
      { key: 'google', label: 'Google Workspace', detail: 'OU /Clinical · clinical@ · Business Starter', auto: true, ou: '/Clinical', groups: ['clinical'], sku: 'Business Starter' },
      { key: 'denticon', label: 'Denticon', detail: 'Clinical' },
    ],
    frontdesk: [
      { key: 'google', label: 'Google Workspace', detail: 'OU /FrontOffice · frontdesk@ · Business Starter', auto: true, ou: '/FrontOffice', groups: ['frontdesk'], sku: 'Business Starter' },
      { key: 'denticon', label: 'Denticon', detail: 'Front Office' },
      { key: 'nexhealth', label: 'NexHealth', detail: 'Front Desk Role' },
    ],
    insurance: [
      { key: 'google', label: 'Google Workspace', detail: 'OU /Billing · billing@, insurance@ · Business Starter', auto: true, ou: '/Billing', groups: ['billing', 'insurance'], sku: 'Business Starter' },
      { key: 'denticon', label: 'Denticon', detail: 'Billing & Insurance' },
      { key: 'nexhealth', label: 'NexHealth', detail: 'Billing Role' },
    ],
  };

  /* A provider whose title says dentist, DDS, DMD or doctor is a dentist; any other provider
     is a hygienist. Dental assistants and sterilization are clinical. Insurance or billing in the department or title means insurance.
     Everyone else is front desk. */
  function roleKind({ provider, providerType, role, department }) {
    const title = String(role || '');
    if (provider) return /dentist|\bdds\b|\bdmd\b|doctor|^dr\.?\s/i.test(title) || providerType === 'Dentist' ? 'dentist' : 'hygienist';
    if (/insurance|billing/i.test(String(department || '') + ' ' + title)) return 'insurance';
    if (/dental\s*assist|steriliz/i.test(title) || (/assist/i.test(title) && /clinical/i.test(String(department || '')))) return 'assistant';
    return 'frontdesk';
  }
  const accountsFor = (kind) => (ACCOUNTS[kind] || ACCOUNTS.frontdesk).map(a => ({ ...a }));

  /* "Tue, Dec 15 · 4:12 PM" */
  function when(ts) {
    const d = new Date(ts);
    if (!ts || isNaN(d)) return '';
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: TZ }) + ' · ' +
      d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
  }
  /* "9:02 AM" */
  function time(ts) {
    const d = new Date(ts);
    return !ts || isNaN(d) ? '' : d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
  }
  /* "Wed, Dec 16, 9:40 AM" */
  function stamp(ts) {
    const d = new Date(ts);
    if (!ts || isNaN(d)) return '';
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: TZ }) + ', ' + time(ts);
  }
  const label = (channel, reason) => {
    const r = String(reason || 'not sent').trim();
    return r.startsWith(channel + ' · ') ? r : channel + ' · ' + r.toLowerCase();
  };
  const err = (key, name, text) => ({ key, label: name, state: 'error', chip: 'Error', text, card: text, mono: true });

  /* the Welcome Call step, from run.call: { outcome: 'called' | 'test' | 'scheduled' | 'skipped' | 'failed',
     to, phones, for, reason, at, result: { how, at } }, where how is how the call ended in lower case
     ('answered', 'voicemail', 'no answer', 'no response', 'wrong number', 'not starting', …) */
  function callStep(c) {
    const name = 'Welcome Call';
    if (!c) return { key: 'call', label: name, state: 'pending', chip: 'Not Yet', text: '', card: 'Not called yet' };
    const res = c.result || {};
    const how = res.how ? res.how.charAt(0).toUpperCase() + res.how.slice(1) : '';
    if (c.outcome === 'called') return { key: 'call', label: name, state: 'done', chip: how || 'Called', text: [c.to, time(c.at)].filter(Boolean).join(' · '), card: (how || 'Called') + ' ' + when(res.at || c.at) };
    if (c.outcome === 'test') return { key: 'call', label: name, state: 'done', chip: how || 'Called', text: 'Test Phones · ' + time(c.at), card: 'Called test phones ' + when(c.at) };
    if (c.outcome === 'scheduled') return { key: 'call', label: name, state: 'pending', chip: 'Scheduled', text: c.to + ' · ' + stamp(c.for), card: 'Scheduled for ' + stamp(c.for) };
    if (c.outcome === 'skipped') {
      const why = /calling hours/.test(c.reason || '') || !c.reason ? 'No calling hours left before their first day' : c.reason.charAt(0).toUpperCase() + c.reason.slice(1);
      return { key: 'call', label: name, state: 'done', chip: 'Skipped', text: why, card: 'Skipped: ' + why.charAt(0).toLowerCase() + why.slice(1) };
    }
    return err('call', name, label('call', c.reason));
  }

  /* the NPI step, from run.npi: { status: 'match' | 'mismatch' | 'unreachable' | 'none', number, diffs, reviewedByName, reviewedAt } */
  function npiStep(n) {
    const name = 'NPI Check';
    n = n || { status: 'none' };
    if (n.status === 'match') return { key: 'npi', label: name, state: 'done', chip: 'Matched', text: [n.number, when(n.at)].filter(Boolean).join(' · '), card: 'Matched' };
    if (n.status === 'mismatch' && n.reviewedAt) return { key: 'npi', label: name, state: 'done', chip: 'Reviewed', text: [n.number, n.reviewedByName, stamp(n.reviewedAt)].filter(Boolean).join(' · '), card: 'Reviewed by ' + (n.reviewedByName || 'HR') };
    if (n.status === 'mismatch') return { key: 'npi', label: name, state: 'flag', chip: 'Mismatch', text: [n.number, ...(n.diffs || []).map(d => `${d.field.toLowerCase()} ${d.ours || '—'} ≠ ${d.registry || '—'}`)].join(' · '), card: 'Doesn’t match: look at it' };
    if (n.status === 'unreachable') return { ...err('npi', name, 'npi · registry didn’t answer'), card: 'Registry didn’t answer' };
    return { key: 'npi', label: name, state: 'waiting', chip: 'No NPI', text: 'Waiting on HR', card: 'No NPI given' };
  }

  /* the new hire forms, from run.forms: { agreedAt, parts: [{ key, left, begun }], signedAt, bg, cpr }.
     Each part is done once every question in it is answered; Read and Sign once every form is signed */
  const FORM_PARTS = ['Personal Information', 'Work Eligibility', 'Tax Forms', 'Direct Deposit', 'Read and Sign'];
  /* what HR types into Paychex, by the form it is on */
  const PAYROLL = { 'Tax Forms': 'tax', 'Direct Deposit': 'dd' };
  const NOT_BEGUN = { state: 'pending', chip: '', text: '', card: 'Not yet' };
  function formSteps(f) {
    const parts = f && (f.agreedAt || f.paper) ? f.parts || [] : FORM_PARTS.map(key => ({ key, left: 1 }));
    return parts.map(p => {
      const pay = PAYROLL[p.key], sent = pay && ((f && f.entered) || {})[pay], signed = pay && !p.left && !!((f && f.signed) || {})[pay];
      if (sent) return { key: 'form-' + pay, label: p.key, state: 'done', chip: 'In Paychex', text: [sent.byName, when(sent.at)].filter(Boolean).join(' · '), card: 'In Paychex', ...(pay === 'tax' ? { file: 'forms' } : {}) };
      if (signed) return { key: 'form-' + pay, label: p.key, state: 'done', chip: f.paper ? 'Signed on Paper' : 'Done', text: '', card: f.paper ? 'Signed on paper' : 'Done', payroll: pay };
      const sign = p.key === 'Read and Sign', done = sign ? !!f && !!f.signedAt : !p.left, key = 'form-' + p.key.toLowerCase().replace(/[^a-z]+/g, '-');
      if (!done) return { ...NOT_BEGUN, key, label: p.key, ...(p.begun ? { chip: p.left + ' Left', card: p.left + ' left' } : {}) };
      return { key, label: p.key, state: 'done', chip: !sign ? 'Done' : f.emailedAt ? 'Copy Emailed' : 'Signed', text: sign ? when(f.signedAt) : '', card: sign ? 'Signed ' + when(f.signedAt) : 'Done',
        ...(sign ? { file: 'forms' } : p.key.startsWith('CPR') && f && f.cpr ? { file: 'cpr' } : {}) };
    });
  }

  /* ---- Paychex: what was sent when they signed, from run.paychex (api/_shared/paychexsend.js):
     { due, workerId, activeAt, sent: { part: when }, left: { part: [what is typed there by hand] }, problems: { part: what
       Paychex said }, changed: [parts answered differently since], in: { tax, dd: who marked that form as in Paychex } }.
     Someone who signed before sending was turned on has none ---- */
  const PAYCHEX_PARTS = [['person', 'Personal Information'], ['pay', 'Pay Rate'], ['tax', 'Federal Taxes'], ['state', 'State Taxes'], ['dd', 'Direct Deposit']];
  /* where each part stands: 'sent' | 'hand' | 'problem' | 'changed' | 'waiting' */
  function paychexParts(r) {
    const p = r.paychex || {}, typed = (form) => !!(p.in || {})[form] && p.in[form].by !== 'portal', both = typed('tax') && typed('dd');
    return PAYCHEX_PARTS.map(([key, label]) => {
      const left = (p.left || {})[key] || [], problem = (p.problems || {})[key] || '', sent = !!(p.sent || {})[key];
      const state = (p.changed || []).includes(key) ? 'changed' : both || (key === 'dd' && typed('dd')) || ((key === 'tax' || key === 'state') && typed('tax')) ? 'sent' : problem ? 'problem' : sent ? (left.length ? 'hand' : 'sent') : 'waiting';
      return { key, label, state, left, problem };
    });
  }
  /* what is waiting on HR: 'problem' | 'changed' | 'finish', or '' */
  function paychexWaits(r) {
    const p = r.paychex, f = r.forms || {};
    if (!p || !f.signedAt) return '';
    const parts = paychexParts(r), has = (s) => parts.some(x => x.state === s);
    if (has('changed')) return 'changed';
    if (p.activeAt || (!p.workerId && parts.every(x => x.state === 'sent'))) return '';
    return has('problem') ? 'problem' : has('waiting') ? '' : 'finish';
  }
  function paychexStep(r) {
    const step = { key: 'paychex', label: 'Paychex', text: '' }, w = paychexWaits(r), p = r.paychex;
    if (w === 'changed') return { ...step, state: 'waiting', chip: 'Answers Changed', card: 'Waiting on HR' };
    if (w === 'problem') return { ...step, state: 'waiting', chip: 'Not Accepted', card: 'Waiting on HR' };
    if (w === 'finish') return { ...step, state: 'waiting', chip: 'To-Do Sent', card: 'Waiting on HR' };
    if (p.activeAt) return { ...step, state: 'done', chip: 'Active', text: when(p.activeAt), card: 'Active' };
    if (paychexParts(r).every(x => x.state === 'sent')) return { ...step, state: 'done', chip: 'In Paychex', card: 'In Paychex' };
    return { ...step, ...NOT_BEGUN, ...((r.forms || {}).signedAt ? { chip: 'Sending', card: 'Sending' } : {}) };
  }
  /* the same without what Paychex said, for a manager */
  const paychexShown = (p) => ({ ...p, left: {}, problems: Object.fromEntries(Object.keys(p.problems || {}).map(k => [k, 'Not Accepted'])) });

  /* ---- Check ID: the office's half of the I-9, done by the hire's manager on the first day, from run.check
     { at, byName }. It waits on the manager once every form is signed ---- */
  function checkStep(r) {
    const f = r.forms || {}, step = { key: 'checkid', label: 'Check ID', who: r.manager || '' };
    if (r.check && f.signedAt) return { ...step, state: 'done', chip: 'Done', text: [r.check.byName, when(r.check.at)].filter(Boolean).join(' · '), card: 'Done' };
    if (f.signedAt) return { ...step, state: 'waiting', chip: r.managerEmail ? 'To-Do Sent' : '', text: '', card: r.manager ? 'Waiting on ' + r.manager : 'Waiting' };
    return { ...step, ...NOT_BEGUN };
  }
  const LICENSE = 'Driver’s License / ID and ';
  const IDS = [LICENSE + 'Social Security Card', LICENSE + 'Birth Certificate', 'U.S. Passport', 'Permanent Resident Card', 'Work Permit Card', 'Foreign Passport with I-94'];
  /* the boxes for the ID that was shown: [name, label, width in sixths, kind] */
  function idBoxes(shown) {
    const state = ['ii', 'State', 2, 'state'], num = (t, w) => ['in', t, w, 'text'], exp = (w) => ['ix', 'Expires', w, 'until'], day = (w) => ['fd', 'First Day of Work', w, 'date'];
    if (shown === IDS[0]) return [state, num('License / ID Number', 2), exp(2), ['js', 'Social Security Number', 3, 'ssn'], day(3)];
    if (shown === IDS[1]) return [state, num('License / ID Number', 2), exp(2), ['ji', 'City or State', 2, 'text'], ['jn', 'Certificate Number', 2, 'text'], day(2)];
    if (shown === IDS[5]) return [['ii', 'Country', 2, 'text'], num('Passport Number', 2), exp(2), ['jn', 'I-94 Number', 2, 'text'], ['jx', 'I-94 Expires', 2, 'until'], day(2)];
    return IDS.includes(shown) ? [num(/Passport/.test(shown) ? 'Passport Number' : 'Card Number', 3), exp(3), day(6)] : [day(6)];
  }
  /* the boxes still missing an answer. An ID that ran out can't be accepted, so its date counts as missing */
  function idLacks(v, today) {
    const bad = ([k, , , kind]) => {
      const x = String(v[k] || '').trim();
      if (kind === 'ssn') return x.replace(/\D/g, '').length !== 9;
      if (kind === 'date' || kind === 'until') return !/^20\d{2}-\d{2}-\d{2}$/.test(x) || (kind === 'until' && x < today);
      if (kind === 'state') return !/^[A-Z]{2}$/.test(x);
      return !x;
    };
    return (IDS.includes(v.idd) ? [] : ['idd']).concat(idBoxes(v.idd).filter(bad).map(b => b[0]));
  }
  /* what goes in Lists A, B and C on the I-9 */
  function idDocs(v) {
    const license = { list: 'B', title: 'Driver’s License / ID Card', issuer: v.ii, number: v.in, expires: v.ix }, a = (title, issuer) => ({ list: 'A', title, issuer, number: v.in, expires: v.ix });
    switch (IDS.indexOf(v.idd)) {
      case 0: return [license, { list: 'C', title: 'Social Security Card', issuer: 'Social Security Administration', number: v.js, expires: '', ssn: true }];
      case 1: return [license, { list: 'C', title: 'Birth Certificate', issuer: v.ji, number: v.jn, expires: '' }];
      case 2: return [a('U.S. Passport', 'U.S. Department of State')];
      case 3: return [a('Permanent Resident Card', 'USCIS')];
      case 4: return [a('Employment Authorization Card', 'USCIS')];
      case 5: return [a('Foreign Passport', v.ii), { list: 'A', title: 'Form I-94', issuer: 'U.S. Customs and Border Protection', number: v.jn, expires: v.jx }];
      default: return [];
    }
  }

  /* their answer about the background check, and the text about an answer they skipped (run.late:
     { outcome: 'sent' | 'test' | 'skipped' | 'failed', at, body, reason }) */
  function bgStep(f) {
    const bg = (f && f.bg) || '';
    return { key: 'bg', label: 'Background Check', auto: true, hush: true, state: 'pending', chip: /Give/.test(bg) ? 'Permission Given' : bg ? 'Declined' : 'Not Yet', text: '', card: '' };
  }
  function lateStep(r) {
    const l = r.late, name = 'Missing Answer Text', base = { key: 'late', label: name, auto: true, hush: true, card: '' };
    if (l && l.outcome === 'failed') return { ...err('late', name, label('text', l.reason)), auto: true, hush: true };
    if (l) return { ...base, state: 'done', chip: l.outcome === 'skipped' ? 'Skipped' : 'Sent', text: l.outcome === 'skipped' ? 'Didn’t sign up for texts' : when(l.at) };
    return r.forms && r.forms.miss ? { ...base, state: 'pending', chip: 'Scheduled', text: '' } : null;
  }

  /* ---- the exclusion lists. excl: { before, during, last, reviewed: { fed, st } }. Each check is
     { at, fed: { status, hits }, st: { list: 'NYS' | 'NJ', status, hits } } (api/_shared/exclusions.js), and
     reviewed says who looked at which names on the list: { at, byName, note, ids } ---- */
  const LISTS = ['fed', 'st'];
  const exclLatest = (x) => (x && (x.last || x.during || x.before)) || null;
  const exclName = (x, key) => (key === 'fed' ? 'Federal' : ((exclLatest(x) || {}).st || {}).list || 'NYS') + ' Exclusion List Check';
  /* the names on the list that nobody has looked at yet */
  function exclOpen(x, key) {
    const last = exclLatest(x), seen = (((x && x.reviewed) || {})[key] || {}).ids || [];
    return (((last && last[key]) || {}).hits || []).filter(h => !seen.includes(h.id));
  }
  /* a month after the last check: the day a list is looked at again */
  function exclNext(x) {
    const last = exclLatest(x); if (!last) return 0;
    const d = new Date(last.at), want = d.getUTCDate(); d.setUTCMonth(d.getUTCMonth() + 1);
    if (d.getUTCDate() !== want) d.setUTCDate(0);
    return d.getTime();
  }
  /* the same, once someone has looked: null when there is nothing to look at */
  function exclReviewed(x, key, { byName, note }) {
    const open = exclOpen(x, key), was = ((x && x.reviewed) || {})[key] || {}, words = String(note || '').trim().slice(0, 600);
    return open.length ? { ...x, reviewed: { ...(x.reviewed || {}), [key]: { at: Date.now(), byName, ...(words ? { note: words } : {}), ids: [...(was.ids || []), ...open.map(h => h.id)] } } } : null;
  }
  function exclStep(x, key) {
    const last = (exclLatest(x) || {})[key] || {}, base = { key: 'ex' + key, label: exclName(x, key), excl: key, auto: true, hush: true, text: '', card: '' };
    if (exclOpen(x, key).length) return { ...base, state: 'flag', chip: 'Match' };
    if (last.status === 'match') return { ...base, state: 'done', chip: 'Reviewed' };
    return last.status === 'clear' ? { ...base, state: 'done', chip: 'Clear' } : { ...base, state: 'pending', chip: 'Not Yet' };
  }

  /* ---- Manager Setup: what the hire's manager says they need, from run.setup { at, byName, picks, other, note }.
     Only a run with asksSetup has the step. Until it is saved, the list of accounts and equipment is on hold ---- */
  const SETUP = [
    ['Apps', [['denticon', 'Denticon'], ['nexhealth', 'NexHealth'], ['dosespot', 'DoseSpot']]],
    ['Financing', [['lendingclub', 'Lending Club / Happens'], ['carecredit', 'CareCredit'], ['cherry', 'Cherry'], ['proceed', 'Proceed']]],
    ['Keys', [['officekey', 'Office Key'], ['doorkey', 'Door Security Key (MV/HP)'], ['safe', 'Safe Access'], ['fob', 'GC Key Fob']]],
    ['Equipment', [['headset', 'Headset'], ['phone', 'Phone Number or Extension'], ['laptop', 'Laptop'], ['printer', 'Printer'], ['scanner', 'Scanner']]],
  ];
  /* laptops are for managers and remote workers */
  const laptopFor = (r) => /\b(manager|director|chief|ceo|coo|cfo)\b/i.test(r.role || '') || /remote/i.test(r.office || '');
  const setupChoices = (r) => SETUP.map(([group, list]) => [group, list.filter(([k]) => k !== 'laptop' || laptopFor(r))]);
  /* the apps the job usually needs, ticked to begin with */
  const setupUsual = (r) => accountsFor(r.kind).filter(a => !a.auto).map(a => a.key);
  /* what IT and HR then have to make or hand over. Anything already done stays on the list */
  function setupItems(r, { picks, other }) {
    const had = r.accounts || [], usual = accountsFor(r.kind);
    const made = SETUP.flatMap(([group, list]) => list.map(([key, label]) => ({ key, label, detail: (usual.find(a => a.key === key) || {}).detail || '', kind: key === 'phone' ? 'phone' : group === 'Apps' || group === 'Financing' ? 'login' : 'item' })))
      .concat(other ? [{ key: 'other', label: other, detail: '', kind: 'login' }] : []);
    return had.filter(a => a.auto).concat(made.filter(m => picks.includes(m.key) || m.key === 'other' || had.some(a => a.key === m.key && a.doneAt))
      .map(m => { const was = had.find(a => a.key === m.key); return was && was.doneAt ? was : m; }));
  }
  const onHold = (r) => !!r.asksSetup && !r.setup;
  function setupStep(r) {
    const step = { key: 'setup', label: 'Manager Setup', who: r.manager || '' };
    if (r.setup) return { ...step, state: 'done', chip: 'Done', text: [r.setup.byName, when(r.setup.at)].filter(Boolean).join(' · '), card: 'Done' };
    return { ...step, state: 'waiting', chip: r.managerEmail ? 'To-Do Sent' : '', text: '', card: r.manager ? 'Waiting on ' + r.manager : 'Waiting' };
  }

  /* ---- Photo and Bio, from run.meet { at, answers: { key: words }, hidden }. The hire answers from their link ---- */
  const BIO = [
    ['work', 'Professional Background', 'Tell us about your professional background. Where have you worked previously, what do you enjoy doing most in your role, or what excited you about joining us?'],
    ['drive', 'What Motivates You', 'What drives you at work: solving tough problems, helping others, learning new skills, or hitting big goals?'],
    ['hacks', 'Productivity Hacks', 'Share your favorite time-saving tip, favorite app, or daily routine that keeps you on track.'],
    ['likes', 'Book, Podcast or Show', 'What’s the best book, podcast, or show you’ve enjoyed recently? We’re always looking for great recommendations!'],
    ['life', 'Life Outside of Work', 'Hidden talents, hobbies, pets, family, or favorite weekend activities: whatever makes you, you.'],
  ];
  function cleanBio(given) {
    const out = {};
    BIO.forEach(([k]) => { const x = String((given || {})[k] || '').replace(/\r/g, '').trim().slice(0, 1500); if (x) out[k] = x; });
    return out;
  }
  function meetStep(r) {
    const step = { key: 'meet', label: 'Photo and Bio' }, m = r.meet;
    if (!m) return { ...step, ...NOT_BEGUN };
    return { ...step, state: 'done', chip: m.hidden ? 'Taken Down' : 'Posted', text: when(m.at), card: m.hidden ? 'Taken down' : 'Posted' };
  }
  /* on Home from when they send it until a month after they start */
  const DAY = 864e5;
  function meetShows(r, now) {
    if (!r.meet || r.meet.hidden || r.test) return false;
    const at = Date.parse(r.meet.at), start = Date.parse((r.start || '') + 'T12:00:00Z');
    return now < Math.max(at, isNaN(start) ? at : start) + 30 * DAY;
  }

  function stepsFor(run) {
    const r = run || {};
    const steps = [];
    const add = (s) => steps.push({ ...s, auto: true });
    if (r.addedBy) add({ key: 'offer', label: 'Added to Onboarding', state: 'done', chip: 'Done', text: [r.addedBy, when(r.signedAt)].filter(Boolean).join(' · '), card: 'By ' + r.addedBy });
    else add({ key: 'offer', label: 'Offer Signed', state: 'done', chip: 'Done', text: when(r.signedAt), card: 'Signed ' + when(r.signedAt) });
    const how = (r.record && r.record.how) || 'created';
    add({ key: 'record', label: 'Employee Record Created', state: 'done', chip: how === 'rehired' ? 'Rehired' : how === 'linked' ? 'Linked' : 'Done', text: r.workEmail || '', card: how === 'rehired' ? 'Rehired' : how === 'linked' ? 'Linked to existing record' : 'Done' });

    if (r.asksSetup) steps.push(setupStep(r));
    /* someone who already works here gets no welcome messages */
    const quiet = !!r.quiet;
    const e = r.email || {};
    if (quiet);
    else if (e.outcome === 'sent') add({ key: 'email', label: 'Welcome Email', state: 'done', chip: 'Sent', text: [e.to, time(e.at)].filter(Boolean).join(' · '), card: 'Sent ' + when(e.at) });
    else if (e.outcome === 'test') add({ key: 'email', label: 'Welcome Email', state: 'done', chip: 'Sent', text: 'Test Inbox · ' + time(e.at), card: 'Sent to test inbox ' + when(e.at) });
    else add(err('email', 'Welcome Email', label('email', e.reason)));

    const t = r.text || {};
    if (quiet);
    else if (t.outcome === 'sent') add({ key: 'text', label: 'Welcome Text', state: 'done', chip: 'Sent', text: [t.to, time(t.at)].filter(Boolean).join(' · '), card: 'Sent ' + when(t.at) });
    else if (t.outcome === 'test') add({ key: 'text', label: 'Welcome Text', state: 'done', chip: 'Sent', text: 'Test Phones · ' + time(t.at), card: 'Sent to test phones ' + when(t.at) });
    else if (t.outcome === 'skipped') add({ key: 'text', label: 'Welcome Text', state: 'done', chip: 'Skipped', text: 'Didn’t sign up for texts', card: 'Skipped: didn’t sign up for texts' });
    else add(err('text', 'Welcome Text', label('text', t.reason)));

    if (r.hasForms || r.formsLink) {
      steps.push(...formSteps(r.forms), ...(r.paychex ? [paychexStep(r)] : []), checkStep(r));
      add(bgStep(r.forms));
      const late = lateStep(r);
      if (late) add(late);
    }
    if (r.asksMeet || r.meet) steps.push(meetStep(r));
    LISTS.forEach(k => add(exclStep(r.excl, k)));
    if (r.provider) {
      add(npiStep(r.npi));
      add({ key: 'license', label: 'State License Check', state: 'pending', chip: 'Not Checked', text: '', card: 'Not checked' });
      if (r.kind === 'dentist') add({ key: 'dea', label: 'DEA Check', state: 'pending', chip: 'Not Checked', text: '', card: 'Not checked' });
    }

    const items = r.accounts || [], held = onHold(r);
    const checked = items.filter(a => a.doneAt).length;
    const all = items.length > 0 && checked === items.length;
    const failed = items.find(a => a.error && !a.doneAt);
    const people = items.some(a => !a.auto && !a.doneAt);
    if (held) add({ key: 'accounts', label: 'Accounts', state: 'pending', chip: 'On Hold', text: '', card: r.manager ? 'Waiting on ' + r.manager : 'On hold', items });
    else if (items.length) add({ key: 'accounts', label: 'Accounts', state: all ? 'done' : people ? 'waiting' : failed ? 'error' : 'pending', chip: `${checked} of ${items.length} Done`, text: '',
      card: all ? 'Done' : people ? 'Waiting on IT/HR' : failed ? failed.error : 'Not created', items });

    if (!quiet) add(callStep(r.call));

    const c = r.chat || {};
    if (c.outcome === 'posted' || c.outcome === 'test') add({ key: 'chat', label: 'Team Recap in Google Chat', state: 'done', chip: 'Posted', text: 'Card · ' + time(c.at), card: '' });
    else add(err('chat', 'Team Recap in Google Chat', label('chat', c.reason)));
    if ((r.trainings || []).length) add(trainingStep(r.trainings));
    return steps;
  }

  /* the Trainings step, from run.trainings: [{ title, state: 'todo' | 'overdue' | 'done', due, completedAt }].
     The server adds them as the page asks (they are not saved on the run), so the page always
     shows today's. No step when nothing is assigned, and none on the Chat card. */
  function trainingStep(list) {
    const day = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const done = list.filter(t => t.state === 'done').length, late = list.filter(t => t.state === 'overdue').length;
    return { key: 'trainings', label: 'Trainings', state: done === list.length ? 'done' : late ? 'flag' : 'pending',
      chip: `${done} of ${list.length} Done`, text: '', card: '',
      items: list.map(t => ({ ...t, line: t.state === 'done' ? 'Done ' + when(t.completedAt) : (t.state === 'overdue' ? 'Overdue since ' : 'Due ') + day(t.due) })) };
  }

  /* the step a link or a card points at: the first one waiting on a person, else the first not done */
  function currentStep(steps) {
    return steps.find(s => s.state === 'waiting' || s.state === 'flag') || steps.find(s => s.state !== 'done') || null;
  }

  /* the page: the steps people do on one side, everything else under Automatic, each account on its own.
     Someone hired as Remote has no forms, so what is automatic is what gets counted */
  const NAMES = { record: 'Employee Record', chat: 'Google Chat Recap' };
  const LOGINS = { google: 'Google Account', denticon: 'Denticon Login', nexhealth: 'NexHealth Login', dosespot: 'DoseSpot Login' };
  const ORDER = ['offer', 'record', 'google', 'email', 'text', 'chat', 'npi', 'exfed', 'exst', 'bg', 'license', 'dea', 'denticon', 'nexhealth', 'dosespot', 'call', 'late', 'trainings'];
  function pageFor(run) {
    const all = stepsFor(run), steps = all.filter(s => !s.auto), held = onHold(run), place = (k) => { const i = ORDER.indexOf(k); return i < 0 ? ORDER.indexOf('call') - .5 : i; };
    const account = (a) => ({ key: a.key, label: LOGINS[a.key] || a.label, account: a, state: a.doneAt ? 'done' : a.error ? 'error' : 'pending', chip: a.doneAt ? (a.kind === 'item' ? 'Given' : a.kind === 'phone' ? 'Set Up' : 'Created') : a.error ? 'Error' : a.test ? 'Not Created' : held && !a.auto ? 'On Hold' : 'Not Yet', text: a.error || '', mono: !!a.error });
    const auto = all.filter(s => s.auto).flatMap(s => (s.key === 'accounts' ? s.items.map(account) : [{ ...s, label: NAMES[s.key] || s.label }]))
      .sort((a, b) => place(a.key) - place(b.key));
    const counted = steps.length ? steps : auto, done = counted.filter(s => s.state === 'done').length;
    return { steps, auto, done, of: counted.length, current: steps.find(s => s.state !== 'done') || null };
  }

  /* Compare our record with the NPI registry's answer → [{ field, ours, registry }] that differ.
     ours: { first, last, type: 'Dentist' | 'Hygienist', state: 'NY' }.
     registry: { first, last, type (taxonomy description), states: ['NY', …], status }. */
  function npiDiffs(ours, registry) {
    const fold = (v) => String(v || '').toLowerCase().replace(/[^a-z]/g, '');
    const out = [];
    const nameOk = fold(ours.last) === fold(registry.last) && (fold(registry.first).startsWith(fold(ours.first)) || fold(ours.first).startsWith(fold(registry.first)));
    if (!nameOk) out.push({ field: 'Name', ours: `${ours.first || ''} ${ours.last || ''}`.trim(), registry: `${registry.first || ''} ${registry.last || ''}`.trim() });
    if (ours.type && registry.type && !fold(registry.type).includes(fold(ours.type))) out.push({ field: 'Type', ours: ours.type, registry: registry.type });
    const states = registry.states || [];
    if (ours.state && states.length && !states.includes(ours.state)) out.push({ field: 'License State', ours: ours.state, registry: states.join(', ') });
    if (registry.status && registry.status !== 'Active') out.push({ field: 'Status', ours: '—', registry: registry.status });
    return out;
  }

  /* the days payday can be, for the pay notice (Organization page, New Hire Forms) */
  const PAYDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  const api = { SETUP, setupChoices, setupUsual, setupItems, onHold, BIO, cleanBio, meetShows, paychexParts, paychexWaits, paychexShown, PAYDAYS, ACCOUNTS, IDS, idBoxes, idLacks, idDocs, roleKind, accountsFor, stepsFor, currentStep, pageFor, exclLatest, exclName, exclOpen, exclNext, exclReviewed, npiDiffs, when, time, stamp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PD_ONBOARDING = api;
})();
