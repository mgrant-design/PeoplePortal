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
     mono   text is an error label, shown in code style */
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
  function formSteps(f) {
    const parts = f && f.agreedAt ? f.parts || [] : FORM_PARTS.map(key => ({ key, left: 1 }));
    return parts.map(p => {
      const pay = PAYROLL[p.key], sent = pay && ((f && f.entered) || {})[pay], signed = pay && !p.left && !!((f && f.signed) || {})[pay];
      if (sent) return { key: 'form-' + pay, label: p.key, state: 'done', chip: 'In Paychex', text: [sent.byName, when(sent.at)].filter(Boolean).join(' · '), card: 'In Paychex', ...(pay === 'tax' ? { file: 'forms' } : {}) };
      if (signed) return { key: 'form-' + pay, label: p.key, state: 'done', chip: 'Done', text: '', card: 'Done', payroll: pay };
      const sign = p.key === 'Read and Sign', done = sign ? !!f && !!f.signedAt : !p.left;
      return { key: 'form-' + p.key.toLowerCase().replace(/[^a-z]+/g, '-'), label: p.key, state: done ? 'done' : 'pending', chip: done ? (sign ? 'Signed' : 'Done') : p.begun ? 'Started' : 'Not Yet',
        text: sign && done ? when(f.signedAt) : '', card: done ? (sign ? 'Signed ' + when(f.signedAt) : 'Done') : p.begun ? 'Started' : 'Not yet',
        ...(sign && done ? { file: 'forms' } : p.key.startsWith('CPR') && f && f.cpr ? { file: 'cpr' } : {}) };
    });
  }

  function stepsFor(run) {
    const r = run || {};
    const steps = [];
    steps.push({ key: 'offer', label: 'Offer Signed', state: 'done', chip: 'Done', text: when(r.signedAt), card: 'Signed ' + when(r.signedAt) });
    const how = (r.record && r.record.how) || 'created';
    steps.push({ key: 'record', label: 'Employee Record Created', state: 'done', chip: how === 'rehired' ? 'Rehired' : how === 'linked' ? 'Linked' : 'Done', text: r.workEmail || '', card: how === 'rehired' ? 'Rehired' : how === 'linked' ? 'Linked to existing record' : 'Done' });

    const e = r.email || {};
    if (e.outcome === 'sent') steps.push({ key: 'email', label: 'Welcome Email', state: 'done', chip: 'Sent', text: [e.to, time(e.at)].filter(Boolean).join(' · '), card: 'Sent ' + when(e.at) });
    else if (e.outcome === 'test') steps.push({ key: 'email', label: 'Welcome Email', state: 'done', chip: 'Sent', text: 'Test Inbox · ' + time(e.at), card: 'Sent to test inbox ' + when(e.at) });
    else steps.push(err('email', 'Welcome Email', label('email', e.reason)));

    const t = r.text || {};
    if (t.outcome === 'sent') steps.push({ key: 'text', label: 'Welcome Text', state: 'done', chip: 'Sent', text: [t.to, time(t.at)].filter(Boolean).join(' · '), card: 'Sent ' + when(t.at) });
    else if (t.outcome === 'test') steps.push({ key: 'text', label: 'Welcome Text', state: 'done', chip: 'Sent', text: 'Test Phones · ' + time(t.at), card: 'Sent to test phones ' + when(t.at) });
    else if (t.outcome === 'skipped') steps.push({ key: 'text', label: 'Welcome Text', state: 'done', chip: 'Skipped', text: 'Didn’t sign up for texts', card: 'Skipped: didn’t sign up for texts' });
    else steps.push(err('text', 'Welcome Text', label('text', t.reason)));

    if (r.hasForms || r.formsLink) steps.push(...formSteps(r.forms));
    if (r.provider) {
      steps.push(npiStep(r.npi));
      steps.push({ key: 'license', label: 'State License Check', state: 'pending', chip: 'Not Checked', text: '', card: 'Not checked' });
      if (r.kind === 'dentist') steps.push({ key: 'dea', label: 'DEA Check', state: 'pending', chip: 'Not Checked', text: '', card: 'Not checked' });
    }

    const items = r.accounts || [];
    const checked = items.filter(a => a.doneAt).length;
    const all = items.length > 0 && checked === items.length;
    const failed = items.find(a => a.error && !a.doneAt);
    const people = items.some(a => !a.auto && !a.doneAt);
    steps.push({ key: 'accounts', label: 'Accounts', state: all ? 'done' : people ? 'waiting' : failed ? 'error' : 'pending', chip: `${checked} of ${items.length} Done`, text: '',
      card: all ? 'Done' : people ? 'Waiting on IT/HR' : failed ? failed.error : 'Not created', items });

    steps.push(callStep(r.call));

    const c = r.chat || {};
    if (c.outcome === 'posted' || c.outcome === 'test') steps.push({ key: 'chat', label: 'Team Recap in Google Chat', state: 'done', chip: 'Posted', text: 'Card · ' + time(c.at), card: '' });
    else steps.push(err('chat', 'Team Recap in Google Chat', label('chat', c.reason)));
    if ((r.trainings || []).length) steps.push(trainingStep(r.trainings));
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

  /* "7 of 10 done · 1 waiting on IT/HR · 1 flag · 2 errors" */
  function progressLine(steps) {
    const n = (st) => steps.filter(s => s.state === st).length;
    const plural = (k, one, many) => (k ? `${k} ${k === 1 ? one : many}` : '');
    return [`${n('done')} of ${steps.length} done`, plural(n('waiting'), 'waiting on IT/HR', 'waiting on IT/HR'), plural(n('flag'), 'flag', 'flags'), plural(n('error'), 'error', 'errors')].filter(Boolean).join(' · ');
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

  const api = { PAYDAYS, ACCOUNTS, roleKind, accountsFor, stepsFor, currentStep, progressLine, npiDiffs, when, time, stamp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PD_ONBOARDING = api;
})();
