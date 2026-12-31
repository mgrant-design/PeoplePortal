/* applicants.jsx — Applicant Tracking (ATS). Manager+ only.
   A list of the people in play beside the one selected, with a row for each stage. The work
   is done from those rows: review, screening call, interviews, and the offer, which is
   drafted here, approved by the offer approver and signed by the candidate, which creates
   the employee.
*/

const ATS_STAGES = [
  { id: 'applied',   label: 'New Applicant', header: 'Applicants', badge: 'badge-todo' },
  { id: 'screening', label: 'Screening Call', badge: 'badge-prog' },
  { id: 'interview', label: 'First Round', badge: 'badge-prog' },
  { id: 'working',   label: 'Second Round', badge: 'badge-prog' },
  { id: 'offer',     label: 'Offer Sent', badge: 'badge-warn' },
  { id: 'hired',     label: 'Offer Signed', badge: 'badge-ok' },
];
const ATS_IDX = {}; ATS_STAGES.forEach((s, i) => ATS_IDX[s.id] = i);
const ATS_SOURCES = ['Indeed', 'LinkedIn', 'Referral', 'Careers page', 'ZipRecruiter', 'Walk-in', 'Other'];
const ATS_DEPTS = ['Payroll', 'Human Resources', 'Operations', 'Front Desk', 'Clinical Team', 'Hygiene', 'Lab', 'Marketing', 'Insurance', 'Accounting', 'Billing', 'Providers', 'Patient Experience', 'Management'];
/* Live departments from org config (Organization screen / Cosmos appState); falls back to the list above. */
function atsDepts() {
  const live = ((typeof window !== 'undefined' && window.HR && window.HR.departments) || []).map(d => d.name).filter(Boolean);
  return live.length ? live : ATS_DEPTS;
}
/* Deterministic role + department guess from résumé text (no AI), mirroring pdfparse's philosophy. */
function atsGuessRoleDept(text) {
  const t = (text || '').toLowerCase();
  const rules = [
    { re: /registered dental hygienist|dental hygienist|\brdh\b|hygienist/, role: 'Hygienist', dept: 'Hygiene' },
    { re: /associate dentist|\bdentist\b|\bdds\b|\bdmd\b|doctor of dental/, role: 'Dentist', dept: 'Providers' },
    { re: /dental assistant|\brda\b|\bdanb\b/, role: 'Dental Assistant', dept: 'Clinical Team' },
    { re: /treatment coordinator|front desk|receptionist|patient coordinator|scheduling coordinator/, role: 'Receptionist/Treatment Coordinator', dept: 'Front Desk' },
    { re: /insurance coordinator|insurance verification|benefits coordinator|eligibility/, role: 'Insurance Coordinator', dept: 'Insurance' },
    { re: /billing coordinator|billing specialist|accounts receivable|claims specialist|\bar\b specialist/, role: 'Billing Coordinator', dept: 'Billing' },
    { re: /office manager/, role: 'Office Manager', dept: 'Management' },
    { re: /practice manager|operations manager|regional manager/, role: 'Manager', dept: 'Operations' },
    { re: /lab technician|dental lab|ceramist|crown and bridge/, role: 'Lab Technician', dept: 'Lab' },
    { re: /marketing coordinator|marketing specialist|social media/, role: 'Marketing Coordinator', dept: 'Marketing' },
    { re: /customer service representative|patient experience|patient relations/, role: 'Customer Service Representative', dept: 'Patient Experience' },
    { re: /\bnurse\b|\brn\b|\blpn\b/, role: 'Nurse', dept: 'Clinical Team' },
    { re: /payroll/, role: '', dept: 'Payroll' },
    { re: /human resources|\bhr\b generalist|recruiter/, role: '', dept: 'Human Resources' },
    { re: /accountant|accounting|bookkeep/, role: '', dept: 'Accounting' },
  ];
  const live = new Set(atsDepts());
  for (const r of rules) if (r.re.test(t)) return { role: r.role, dept: live.has(r.dept) ? r.dept : '' };
  return { role: '', dept: '' };
}

function atsRoleKey({ provider, role, dept }) {
  if (/hygien|\bRDH\b/i.test(role || '')) return 'hygienist';
  if (provider) return /\b(dds|dmd|dentist|doctor|associate dentist|provider)\b/i.test(role || '') ? 'dentist' : 'hygienist';
  if (/insur|billing/i.test((dept || '') + (role || ''))) return 'insurance';
  return 'frontdesk';
}
function titleFromFile(fn) {
  return (fn || '').replace(/\.[a-z]+$/i, '').replace(/resume|cv|_|-/gi, ' ').replace(/\s+/g, ' ').trim()
    .split(' ').slice(0, 3).map(w => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : '').join(' ').trim();
}
/* Send a raw résumé PDF to Blob Storage via /api/resumeupload; returns a pointer
   { name, blobPath, url, uploadedAt } to store in the applicant record. */
async function uploadResume(file, applicantId, kind) {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = ''; const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return pdApi('/api/resumeupload', { method: 'POST', body: { applicantId, filename: file.name, contentBase64: btoa(bin), ...(kind ? { kind } : {}) } });
}
function atsFmt(d) {
  const p = (typeof pdParseDate === 'function') ? pdParseDate(d) : null;
  if (!p) return d || '—';
  return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][p.mo - 1] + ' ' + p.d;
}
/* the first name for a button or message; a record with no name still draws */
function atsFirst(name) { return String(name || '').trim().split(' ')[0] || 'the candidate'; }
/* the calendar day of a saved time, or nothing when there is no time */
function atsDay(ms) { const d = new Date(ms); return ms && !isNaN(d) ? d.toISOString().slice(0, 10) : ''; }
/* average of interviewer ratings, falling back to the single rating field */
function avgRating(a) {
  const f = (a.feedback || []).filter(x => x.rating);
  if (f.length) return Math.round(f.reduce((s, x) => s + x.rating, 0) / f.length);
  return a.rating || 0;
}

/* role-based job-description templates attached to the offer */
const JD_TEMPLATES = {
  hygienist: 'Registered Dental Hygienist — deliver prophylaxis, periodontal therapy, and patient education; take and interpret radiographs; chart findings in Open Dental / Denticon; uphold infection-control and OSHA standards; partner with the dentist on treatment plans.',
  dentist: 'Associate Dentist — provide comprehensive diagnostic, restorative, and surgical care; develop and present treatment plans; supervise and mentor clinical staff; maintain accurate records and EPCS e-prescribing; uphold quality, safety, and patient-experience standards.',
  frontdesk: 'Front Desk Coordinator — greet and check in patients, manage the provider schedule, verify insurance and eligibility, handle phones and recalls in NexHealth, collect payments, and keep the front office running smoothly.',
  insurance: 'Insurance & Billing Specialist — submit and follow up on claims, post payments, manage AR and appeals, verify eligibility and benefits, and resolve patient billing questions in Denticon.',
};
/* the people who approve offers, set by an admin on the Organization page's Approvers tab.
   Any one of them may approve and send an offer. An older save holds one address, so a
   single address reads as a list of one. `email` is the first of them, for code that
   only needs to know whether anyone is set; `name` is "A or B". */
/* everyone at the company by name, job and office: a manager's own staff list holds only the people who report to them */
const atsEveryone = () => (window.DIRECTORY || []).filter(e => String(e.status || '').toLowerCase() !== 'terminated');
const atsByEmail = (email) => { const v = String(email || '').toLowerCase(); return (v && (window.DIRECTORY || []).find(e => e.emailLower === v)) || null; };
function offerApprover() {
  const raw = (window.HR && window.HR.approvers && window.HR.approvers.offer) || [];
  const emails = [...new Set((Array.isArray(raw) ? raw : [raw]).map(x => String(x || '').trim().toLowerCase()).filter(Boolean))];
  const names = emails.map(em => { const e = atsByEmail(em); return e ? e.name : ''; }).filter(Boolean);
  const name = names.length > 1 ? names.slice(0, -1).join(', ') + ' or ' + names[names.length - 1] : (names[0] || 'the offer approver');
  return { emails, email: emails[0] || '', name, many: names.length > 1 };
}
/* is this person one of the offer approvers */
const isOfferApprover = (me) => offerApprover().emails.includes(String((me && me.workEmail) || '').toLowerCase());

/* Why a candidate turned an offer down. A fixed list rather than free text, because the
   point of capturing it is to be able to count it later — "we lost four people on pay
   this quarter" is a decision you can act on; four differently-worded sentences aren't.
   "Other" still takes notes, so nothing is forced into the wrong box. */
const OFFER_DECLINE_REASONS = [
  'Wage/Salary',
  'Schedule',
  'Benefits package (including PTO, Med/Dental, 401K)',
  'Poor cultural fit',
  'Limited growth potential',
  'Accepted another offer',
  'Stayed at current job',
  'Personal or family reasons',
  'Other',
];

/* Google Drive is not connected — attachments are local uploads only. */

/* Attach a document to an offer. Local upload only — there is no Drive integration
   behind this, so there are no Drive tabs pretending otherwise. */
function AttachPicker({ ownerId, onPick, onClose }) {
  const [state, setState] = useState('');
  const onFile = (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    setState('Uploading');
    uploadResume(f, ownerId, 'offer').then(r => onPick({ name: f.name, blobPath: r.blobPath }))
      .catch(err => setState((err && err.message) || 'Not uploaded'));
  };

  return (
    <AtsPop title="Attach a Document" size="small" onClose={onClose}>
        <label style={{ display: 'block', cursor: 'pointer' }}>
          <input type="file" accept=".pdf,.doc,.docx,.txt,.png,.jpg" onChange={onFile} style={{ display: 'none' }} />
          <div style={{ border: '1.5px dashed var(--line)', borderRadius: 'var(--r-md)', padding: '26px 18px', textAlign: 'center', background: 'var(--surface-2)' }}>
            <Icon name="upload" style={{ width: 24, height: 24, color: 'var(--accent)', margin: '0 auto 8px', display: 'block' }} />
            <div style={{ fontWeight: 600, fontSize: 14 }}>Drop a file or choose from this device</div>
            <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 3 }}>{state || 'PDF, Word, or image'}</div>
          </div>
        </label>
    </AtsPop>
  );
}
/* an earlier offer as a fresh draft: the letter (role, dates, pay, description, attachments)
   without anything that happened to it (submitted, approved, sent, signed, declined) */
const OFFER_HISTORY = ['status', 'submittedAt', 'submittedBy', 'approvedAt', 'approvedBy', 'sentAt', 'sentBy', 'signedAt', 'signature', 'signatureImage',
  'signToken', 'signTokenExpires', 'declinedAt', 'declinedBy', 'declineReason', 'declineReasons', 'declineNote'];
function offerAsDraft(o) {
  if (!o) return null;
  const d = { ...o };
  OFFER_HISTORY.forEach(k => { delete d[k]; });
  return { ...d, status: 'draft', createdAt: Date.now() };
}
function draftOffer(a) {
  const start = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  return { status: 'draft', role: a.role, startDate: start, payType: atsRoleKey(a) === 'dentist' ? 'Salary' : 'Hourly', pay: '', jobDescription: JD_TEMPLATES[atsRoleKey(a)] || '', extra: '', attachments: [], createdAt: Date.now() };
}


/* ------- small UI bits ------- */
function Stars({ value = 0, onChange }) {
  if (!onChange) {
    return (
      <span style={{ display: 'inline-flex', gap: 2 }}>
        {[1, 2, 3, 4, 5].map(n => (
          <span key={n} style={{ lineHeight: 0, color: n <= value ? 'var(--warn)' : 'var(--line)' }}>
            <Icon name="star" style={{ width: 16, height: 16 }} />
          </span>
        ))}
      </span>
    );
  }
  return (
    <div style={{ display: 'inline-flex', gap: 2 }}>
      {[1, 2, 3, 4, 5].map(n => (
        <button key={n} onClick={() => onChange(n === value ? 0 : n)}
          style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', lineHeight: 0, color: n <= value ? 'var(--warn)' : 'var(--line)' }} title={`${n} / 5`}>
          <Icon name="star" style={{ width: 16, height: 16 }} />
        </button>
      ))}
    </div>
  );
}

const atsFld = { width: '100%', padding: '10px 12px', borderRadius: 'var(--r-md)', fontSize: 14, fontFamily: 'var(--font-body)', border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none' };
function AF({ label, req, children, hint }) {
  return <label style={{ display: 'block' }}><div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 6 }}>{label}{req && <span style={{ color: 'var(--accent)' }}> *</span>}</div>{children}{hint && <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 5 }}>{hint}</div>}</label>;
}

function ModalShell({ onClose, width = 560, children }) {
  return ReactDOM.createPortal((
    <div className="fade-in pd-plain" onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'oklch(0.2 0.03 250 / 0.45)', display: 'grid', placeItems: 'start center', overflowY: 'auto', padding: '4vh 16px' }}>
      <div onClick={e => e.stopPropagation()} className="card" style={{ width: `min(${width}px, 96vw)`, maxHeight: '92vh', overflowY: 'auto', padding: 0, boxShadow: 'var(--shadow-lg)' }}>
        {children}
      </div>
    </div>
  ), document.body);
}

/* ------- Add / Import applicant ------- */
const blankDraft = (offices) => ({ _id: 'd' + Math.random().toString(36).slice(2, 8), id: 'ap' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), _file: null, first: '', last: '', role: '', dept: 'Front Desk', office: offices[0] || 'Manorville', source: 'Indeed', email: '', phone: '', address: '', years: '', provider: false, resumeText: '', fileName: '', parsing: false, parsed: false, noText: false });
const draftReady = (d) => d.first.trim() && d.last.trim() && d.email.trim() && d.role.trim();

const atsStaff = () => atsEveryone().sort((x, y) => String(x.name).localeCompare(String(y.name)));
const atsReferral = (a) => a.source === 'Referral' && a.referredByName ? 'Referred by ' + a.referredByName : '';

/* people about to be added, checked against everyone rejected before at any office. → a function
   that gives what was found for one of them. The server refuses them as well. */
const rejKey = (p) => [p.first, p.last, p.email, p.phone].map(v => String(v || '').trim().toLowerCase()).join('|');
const checkRejected = (people) => pdApi('/api/applicants', { method: 'POST', body: { action: 'checkRejected', people: people.map(p => ({ first: p.first, last: p.last, email: p.email, phone: p.phone })) } })
  .then(d => Object.fromEntries(people.map((p, i) => [rejKey(p), (d.results || [])[i] || null])));
function useRejectedCheck(people) {
  const [known, setKnown] = useState({});
  const asked = people.filter(p => (p.email || '').trim() || (p.phone || '').trim() || ((p.first || '').trim() && (p.last || '').trim()));
  const keys = asked.map(rejKey).join('\n');
  useEffect(() => {
    const unread = asked.filter(p => !(rejKey(p) in known));
    if (!unread.length) return;
    let off = false;
    const t = setTimeout(() => checkRejected(unread).then(found => { if (!off) setKnown(k => ({ ...k, ...found })); }).catch(() => {}), 400);
    return () => { off = true; clearTimeout(t); };
  }, [keys]);
  return (p) => known[rejKey(p)] || null;
}
function RejectedNote({ found, onOpen }) {
  if (!found) return null;
  if (found.never) return <div className="ats-mt" role="alert" style={found.match === 'rejected' ? { background: 'var(--danger-soft)', color: 'var(--danger)', fontWeight: 600 } : { background: 'var(--warn-soft)' }}>
    {found.match === 'rejected' ? 'On the Do Not Hire list. They can’t be added.' : `Possible match: someone with this ${found.by === 'name' ? 'name' : 'phone number'} is on the Do Not Hire list.`}
  </div>;
  const on = found.at ? ' on ' + new Date(found.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ' before', no = found.match === 'rejected';
  return <div className="ats-mt" role="alert" style={no ? { background: 'var(--danger-soft)', color: 'var(--danger)', fontWeight: 600 } : { background: 'var(--warn-soft)' }}>
    {no ? `Rejected${on}. They can’t be added again.` : found.match === 'later' ? `Saved for the future${on}.` : `Possible match: someone with this ${found.by === 'name' ? 'name' : 'phone number'} was ${found.saved ? 'saved for the future' : 'rejected'}${on}.`}
    {found.match === 'later' && onOpen && <> <a href="#" className="ats-ln" onClick={e => { e.preventDefault(); onOpen(found.id); }}>Open Their Record</a></>}
  </div>;
}

function DraftCard({ d, before, offices, onChange, onRemove, onOpen }) {
  const [showText, setShowText] = useState(false);
  const set = (k, v) => onChange(d._id, { [k]: v });
  return (
    <div className="card" style={{ padding: 0, border: '1px solid var(--line)', overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: 'var(--surface-2)', borderBottom: '1px solid var(--line-soft)' }}>
        <Icon name="doc" style={{ width: 15, height: 15, color: 'var(--accent-strong)', flex: 'none' }} />
        <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.parsing ? 'Parsing résumé…' : (d.fileName || 'Manual entry')}</span>
        {d.parsing && <span className="spin" style={{ width: 15, height: 15, border: '2px solid var(--line)', borderTopColor: 'var(--accent)', borderRadius: '50%', display: 'block', flex: 'none' }} />}
        {d.parsed && !d.parsing && <span className="badge badge-ok" style={{ fontSize: 9.5, flex: 'none' }}><Icon name="sparkle" /> Parsed</span>}
        {d.noText && !d.parsing && <span className="badge badge-warn" style={{ fontSize: 9.5, flex: 'none' }}>No text — enter manually</span>}
        {!d.parsing && !draftReady(d) && !d.noText && <span className="badge badge-todo" style={{ fontSize: 9.5, flex: 'none' }}>Needs review</span>}
        <button className="btn btn-quiet" style={{ padding: 6, flex: 'none' }} onClick={() => onRemove(d._id)} title="Remove"><Icon name="x" style={{ width: 14, height: 14 }} /></button>
      </div>
      <div style={{ padding: 14 }}>
        <div className="ats-fm c3">
          <AtsField label="First Name"><input className="ats-fld" value={d.first} onChange={e => set('first', e.target.value)} /></AtsField>
          <AtsField label="Last Name"><input className="ats-fld" value={d.last} onChange={e => set('last', e.target.value)} /></AtsField>
          <AtsField label="Phone" optional><input className="ats-fld" value={d.phone} onChange={e => set('phone', e.target.value)} /></AtsField>
          <AtsField label="Email"><input className="ats-fld" value={d.email} onChange={e => set('email', e.target.value)} /></AtsField>
          <div className="s2"><AtsField label="Address" optional><input className="ats-fld" value={d.address} onChange={e => set('address', e.target.value)} /></AtsField></div>
          <AtsField label="Job Title"><input className="ats-fld" list="ats-titles" value={d.role} onChange={e => set('role', e.target.value)} /></AtsField>
          <AtsField label="Department"><select className="ats-fld" value={d.dept} onChange={e => set('dept', e.target.value)}>{atsDepts().map(x => <option key={x}>{x}</option>)}</select></AtsField>
          <AtsField label="Office"><select className="ats-fld" value={d.office} onChange={e => set('office', e.target.value)}>{offices.map(o => <option key={o}>{o}</option>)}</select></AtsField>
          <AtsField label="Source"><select className="ats-fld" value={d.source} onChange={e => set('source', e.target.value)}>{ATS_SOURCES.map(x => <option key={x}>{x}</option>)}</select></AtsField>
          <div style={{ visibility: d.source === 'Referral' ? 'visible' : 'hidden' }}><AtsField label="Referred By" optional><select className="ats-fld" value={d.referredBy || ''} onChange={e => set('referredBy', e.target.value)}><option value="">—</option>{atsStaff().map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></AtsField></div>
          <label className="ats-ck"><input type="checkbox" checked={d.provider} onChange={e => set('provider', e.target.checked)} />Clinical provider</label>
        </div>
        <datalist id="ats-titles">{atsTitles().map(t => <option key={t} value={t} />)}</datalist>
        <RejectedNote found={before} onOpen={onOpen && before && onOpen(before.id)} />
        {atsInDirectory(d) && <div className="ats-mt">{atsInDirectory(d)}</div>}
        {d.resumeText && (
          <div style={{ marginTop: 12 }}>
            <button className="btn btn-quiet" style={{ fontSize: 12.5, padding: '4px 0', color: 'var(--accent-strong)' }} onClick={() => setShowText(v => !v)}><Icon name="chevron" style={{ width: 13, height: 13, transform: showText ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }} /> {showText ? 'Hide text' : 'Show text'}</button>
            {showText && <pre style={{ marginTop: 8, maxHeight: 200, overflow: 'auto', background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 'var(--r-md)', padding: '10px 12px', fontSize: 11.5, lineHeight: 1.5, whiteSpace: 'pre-wrap', fontFamily: 'var(--font-mono)', color: 'var(--ink-2)', margin: '8px 0 0' }}>{d.resumeText}</pre>}
          </div>
        )}
      </div>
    </div>
  );
}

function AddApplicant({ offices, onSave, onClose, onOpen, flash }) {
  const [drafts, setDrafts] = useState([]);
  const [drag, setDrag] = useState(false);
  const [manual, setManual] = useState(false);
  const [err, setErr] = useState('');
  const update = (id, patch) => setDrafts(ds => ds.map(d => d._id === id ? { ...d, ...patch } : d));
  const remove = (id) => setDrafts(ds => { const next = ds.filter(d => d._id !== id); if (next.length === 0) setManual(false); return next; });
  const addManual = () => { setManual(true); setDrafts(ds => [...ds, blankDraft(offices)]); };

  const ingest = (fileList) => {
    const files = Array.from(fileList || []).filter(f => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
    if (!files.length) { if (flash) flash('Drop PDF résumés to parse'); return; }
    files.forEach(file => {
      const base = blankDraft(offices);
      base.fileName = file.name;
      base._file = file;
      if (!window.PD_RESUME) { setDrafts(ds => [...ds, base]); return; }
      base.parsing = true;
      setDrafts(ds => [...ds, base]);
      window.PD_RESUME.parseFile(file).then(res => {
        const f = res.fields || {};
        const g = atsGuessRoleDept(res.text || '');
        update(base._id, { first: f.first || '', last: f.last || '', email: f.email || '', phone: f.phone || '', address: f.address || '', role: g.role || '', dept: g.dept || base.dept, resumeText: res.text || '', parsing: false, parsed: !res.empty, noText: !!res.empty });
      }).catch(() => update(base._id, { parsing: false, noText: true }));
    });
  };
  const onFile = (e) => { ingest(e.target.files); e.target.value = ''; };
  const onDrop = (e) => { e.preventDefault(); setDrag(false); ingest(e.dataTransfer.files); };

  const parsingCount = drafts.filter(d => d.parsing).length;
  const ready = drafts.length > 0 && parsingCount === 0 && drafts.every(draftReady);
  const before = useRejectedCheck(drafts.filter(d => !d.parsing));
  const barred = drafts.filter(d => (before(d) || {}).match === 'rejected');

  return (
    <AtsPop title="Add Applicants" size="wide" onClose={onClose} footer={<><span className={'ats-say' + (err ? ' bad' : '')} role="alert">{err}</span><AtsBtn main onClick={() => { if (!ready) return setErr(parsingCount ? 'Résumés are still being read' : 'First name, last name, email and job title are needed'); if (barred.length) return setErr(`Remove ${barred.map(d => (d.first + ' ' + d.last).trim()).join(', ')}: rejected before`); onSave(drafts); }}>Add</AtsBtn></>}>
        {!manual && (
          <label onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop} style={{ display: 'block', cursor: 'pointer', marginBottom: drafts.length ? 16 : 0 }}>
            <input type="file" accept=".pdf" multiple onChange={onFile} style={{ display: 'none' }} />
            <div style={{ border: `1.5px dashed ${drag ? 'var(--accent)' : 'var(--line)'}`, borderRadius: 'var(--r-md)', padding: '16px 18px', textAlign: 'center', background: drag ? 'var(--accent-soft)' : 'var(--surface-2)', transition: '.15s' }}>
              <Icon name="upload" style={{ width: 26, height: 26, color: 'var(--accent)', margin: '0 auto 10px', display: 'block' }} />
              <div style={{ fontWeight: 600, fontSize: 14.5 }}>Drop résumé PDFs here to build the pool</div>
            </div>
          </label>
        )}

        {drafts.length > 0 && (
          <>
            <div className="ats-count">{drafts.length} applicant{drafts.length === 1 ? '' : 's'} to review{parsingCount ? ` · parsing ${parsingCount}…` : ''}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {drafts.map(d => <DraftCard key={d._id} d={d} before={before(d)} offices={offices} onChange={update} onRemove={remove} onOpen={onOpen} />)}
            </div>
          </>
        )}
        {!manual && <AtsBtn onClick={addManual}>Add Manually</AtsBtn>}
    </AtsPop>
  );
}

/* ------- where each person is ------- */
/* `at` is the piece of work the applicant is waiting on. Everyone has a screening call, then a
   first round (virtual or in person, `firstKind`), then a second round on site with the manager,
   which is on unless it is switched off for this person (`second`). `stage` follows `at`, for
   the server and the other screens that read it. */
const { ATS_KINDS, ATS_ROUND_KEYS, atsKind, atsSecond, atsRounds, atsSeq, atsAt, offerLetterText, letterWords, letterFollow, QUESTIONS } = window.PD_HIRING_RULES;   // hiring-rules.js, shared with the server
const ATS_ROUNDS = { ip: 'First Round', vi: 'First Round', wi: 'Second Round' };
const atsStageOf = (at) => at === 'review' ? 'applied' : at === 'call' ? 'screening' : /^(ip|vi)_/.test(at) ? 'interview' : /^wi_/.test(at) ? 'working' : at === 'signed' ? 'hired' : 'offer';
const atsColumn = (at) => at === 'review' ? 0 : at === 'call' ? 1 : /^(ip|vi)_/.test(at) ? 2 : /^wi_/.test(at) ? 3 : at === 'offer' || at === 'approve' ? 4 : 5;
const atsRemote = (a) => String(a.office || '').toLowerCase() === 'remote';
const atsIsRejected = (a) => !!a.rejected || a.stage === 'rejected';
/* how a rejected applicant is kept: [outcome, its name, the line under it] */
const ATS_OUTCOMES = [['fit', 'Not a Fit', 'They can’t be added again.'], ['later', 'Save for Future', 'They stay in the list under Saved for Future.'], ['never', 'Do Not Hire', 'They can’t be added or rehired, and they are not emailed.']];
const atsOutcome = (a) => atsIsRejected(a) ? (ATS_OUTCOMES.some(o => o[0] === a.outcome) ? a.outcome : 'fit') : '';
const ATS_REJECTED = { fit: 'Rejected', later: 'Saved for Future', never: 'Do Not Hire' };
const atsFeedbackFor = (a, r) => (a.feedback || []).filter(f => (f.round || 'ip') === r);
const atsInterviewers = (a, r) => (((a.interviews || {})[r] || {}).interviewers || []);
/* people who manage someone, or are titled as a manager; `keep` stays listed whatever they are */
function atsManagers(keep) {
  const email = (v) => String(v || '').toLowerCase();
  const all = atsEveryone(), leads = new Set(all.flatMap(e => [e.managerEmail, e.manager]).map(email).filter(Boolean));
  return all.filter(e => e.workEmail
    && (leads.has(email(e.workEmail)) || leads.has(email(e.name)) || /manager/i.test(e.jobTitle || '') || email(e.workEmail) === email(keep)))
    .sort((x, y) => String(x.name).localeCompare(String(y.name)));
}
/* whoever added them, when they manage people at that office */
function atsAdder(a) {
  const e = atsManagers().find(m => String(m.workEmail).toLowerCase() === String(a.requestedByEmail || '').toLowerCase() && (atsRemote(a) || normLoc(m.loc) === normLoc(a.office)));
  return e ? String(e.workEmail).toLowerCase() : '';
}
function atsTitles() {
  return ((window.HR && window.HR.titles) || []).map(t => typeof t === 'string' ? t : t && t.name).filter(Boolean);
}
const atsPersonName = (email) => { const e = atsByEmail(email); return e ? e.name : email; };
/* someone being added who is already in the directory */
function atsInDirectory(d) {
  const name = (d.first + ' ' + d.last).trim().toLowerCase(), email = String(d.email || '').trim().toLowerCase();
  if (!name && !email) return '';
  const e = (window.DIRECTORY || []).find(x => (email && [x.email, x.personalEmail, x.workEmail].some(v => String(v || '').toLowerCase() === email)) || (name && String(x.name || '').toLowerCase() === name));
  return e ? ['In Directory', e.name, e.jobTitle || e.role, e.loc || e.location, e.status].filter(Boolean).join(' · ') : '';
}
/* a virtual interview that has not started yet: when it does, or 0 */
function atsStartsAt(a) {
  const v = atsAt(a) === 'vi_f' && !atsIsRejected(a) ? (a.interviews || {}).vi : null;
  const t = v && v.day && v.time ? +new Date(v.day + 'T' + v.time) : 0;
  return t > Date.now() ? t : 0;
}
const atsStamp = (ms) => atsFmt(atsDay(ms));
function atsDays(a) {
  const from = a.atSince || Date.parse(a.updatedAt || a.applied || '') || Date.now();
  return Math.max(0, Math.floor((Date.now() - from) / 864e5));
}
/* what the list says they are waiting for, and on whom */
function atsWaiting(a) {
  const at = atsAt(a), by = a.requestedByName || '—', m = /^(ip|vi)_f$/.exec(at);
  if (atsIsRejected(a)) return [{ later: 'Saved', never: 'Do Not Hire' }[atsOutcome(a)] || 'Rejected', a.rejectedAt ? atsStamp(a.rejectedAt) : ''];
  if (at === 'review') return ['Résumé', by];
  if (at === 'call') { const s = a.screening || {}; return s.reply ? ['Reply', by] : s.emailedAt && !s.connectedAt ? ['Reply', a.name] : ['Call', by]; }
  if (/_s$/.test(at)) return ['Schedule', by];
  if (m) { const n = atsInterviewers(a, m[1]).length; if (atsStartsAt(a)) return ['Interview', atsFmt(a.interviews.vi.day)]; return ['Feedback', n ? n + (n === 1 ? ' interviewer' : ' interviewers') : by]; }
  if (at === 'wi_h') return ['Hours', by];
  if (at === 'offer') return ['Offer', by];
  if (at === 'approve') return ['Approval', offerApprover().name];
  if (at === 'sent') return a.offer && a.offer.status === 'declined' ? ['Declined', a.name] : ['Signature', a.name];
  return ['Signed', atsStamp(a.offer && a.offer.signedAt)];
}

/* ------- pop-ups ------- */
function AtsPop({ title, a, size, onClose, footer, narrow, extra, children }) {
  return ReactDOM.createPortal((
    <div className="ats-ov" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" className={'card ats-pop pd-plain' + (narrow ? ' narrow' : ' ' + (size || 'mid'))}>
        <div className="ats-ph"><div className="ats-ti"><b>{title}</b>{a && <i>{[a.name, a.role, a.office].filter(Boolean).join(' · ')}</i>}</div>{extra}<button type="button" className="ats-x" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
        {children && <div className="ats-pb">{children}</div>}
        {footer && <div className="ats-pf">{footer}</div>}
      </div>
    </div>
  ), document.body);
}
const AtsBtn = ({ main, onClick, children }) => <button type="button" className={'btn ats-sm ' + (main ? 'btn-primary' : 'btn-ghost')} onClick={onClick}>{children}</button>;
const AtsField = ({ label, wide, optional, hint, children }) => <label className={wide ? 'w' : ''}><span>{label}{optional && <em> (optional)</em>}</span>{children}{hint && <small>{hint}</small>}</label>;

function AtsSure({ title, yes, onYes, onClose, children }) {
  return <AtsPop narrow title={title} onClose={onClose} footer={<><AtsBtn main onClick={onYes}>{yes}</AtsBtn></>}>{children}</AtsPop>;
}

/* rejecting someone, or changing how a rejected person is kept. The email goes once: it starts ticked for
   someone being rejected now, and off for one who turned the offer down */
function AtsReject({ a, onSave, onClose }) {
  const had = atsOutcome(a), told = !!a.goodbye;
  const [outcome, setOutcome] = useState(had || 'fit');
  const [email, setEmail] = useState(!had && !!a.email && !(a.offer && a.offer.status === 'declined'));
  const mails = outcome !== 'never' && !told && !!a.email;
  return (
    <AtsPop title={had ? 'Change' : 'Reject'} a={a} size="small" onClose={onClose} footer={<AtsBtn main onClick={() => onSave(outcome, mails && email)}>{had ? 'Save' : 'Reject'}</AtsBtn>}>
      <div className="ats-opts" role="radiogroup" aria-label="How to keep them">
        {ATS_OUTCOMES.map(([id, name, line]) => <button type="button" key={id} role="radio" aria-checked={outcome === id} onClick={() => setOutcome(id)}><b>{name}</b><span>{line}</span></button>)}
      </div>
      <div className="ats-tell">
        {told ? 'Emailed · ' + atsStamp(a.goodbye.at) : !a.email ? 'No email on file' : <label className="ats-ck" style={mails ? undefined : { visibility: 'hidden' }}><input type="checkbox" checked={email} onChange={e => setEmail(e.target.checked)} />Email {atsFirst(a.name)}</label>}
        <p style={mails && email ? undefined : { visibility: 'hidden' }}>“Your qualifications were not a match at this time, but we will keep your resume on file.”</p>
      </div>
    </AtsPop>
  );
}

function AtsDetails({ a, offices, onSave, onDelete, onClose }) {
  const parts = String(a.name || '').trim().split(' ');
  const [f, setF] = useState({ first: a.first || parts[0] || '', last: a.last || parts.slice(1).join(' '), role: a.role || '', dept: a.dept || '', office: a.office || offices[0] || '', phone: a.phone || '', email: a.email || '', address: a.address || '', provider: !!a.provider });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }));
  const pick = (k, list) => <select className="ats-fld" value={f[k]} onChange={set(k)}>{[...new Set([f[k], ...list])].map(x => <option key={x} value={x}>{x}</option>)}</select>;
  const save = () => { if (!f.first.trim() || !f.role.trim()) return setErr('First name and job title are needed'); onSave({ ...f, name: (f.first + ' ' + f.last).trim() }); };
  return (
    <AtsPop title="Applicant Details" a={a} size="wide" onClose={onClose} footer={<>{onDelete && <AtsBtn onClick={onDelete}>Delete</AtsBtn>}<AtsBtn main onClick={save}>Save</AtsBtn></>}>
      <div className="ats-fm">
        <AtsField label="First Name"><input className="ats-fld" value={f.first} onChange={set('first')} /></AtsField>
        <AtsField label="Last Name"><input className="ats-fld" value={f.last} onChange={set('last')} /></AtsField>
        <AtsField label="Job Title">{pick('role', atsTitles())}</AtsField>
        <AtsField label="Department">{pick('dept', atsDepts())}</AtsField>
        <AtsField label="Office">{pick('office', offices)}</AtsField>
        <AtsField label="Phone"><input className="ats-fld" value={f.phone} onChange={set('phone')} /></AtsField>
        <AtsField label="Email" wide><input className="ats-fld" value={f.email} onChange={set('email')} /></AtsField>
        <AtsField label="Address" wide><input className="ats-fld" value={f.address} onChange={set('address')} /></AtsField>
        <label className="ats-ck w"><input type="checkbox" checked={f.provider} onChange={e => setF(x => ({ ...x, provider: e.target.checked }))} />Clinical provider</label>
      </div>
      {err && <div role="alert" className="ats-err">{err}</div>}
    </AtsPop>
  );
}

function AtsResume({ a, onAdvance, onReject, onClose }) {
  const files = a.resumes || [];
  return (
    <AtsPop title="Résumé" a={a} onClose={onClose} footer={files.length || (atsAt(a) === 'review' && !atsIsRejected(a)) ? <>{files.map((f, i) => <a key={i} className="btn btn-ghost ats-sm" href={f.url} target="_blank" rel="noreferrer">{f.name || 'Open File'}</a>)}<span className="ats-sp" />{atsAt(a) === 'review' && !atsIsRejected(a) && <><AtsBtn onClick={onReject}>Reject</AtsBtn><AtsBtn main onClick={onAdvance}>Advance</AtsBtn></>}</> : null}>
      <div className="ats-pre">{a.resumeText || a.resume || 'No résumé on file'}</div>
    </AtsPop>
  );
}

/* reaching out: it opens on the call, and Email Instead swaps it for the email */
/* a screening call set for later, until it is made */
const atsCallAt = (s) => s.callAt && !s.connectedAt ? ('Call ' + atsFmt(s.callAt.day)).replace(/ /g, '\u00a0') + ' · ' + new Date(s.callAt.day + 'T' + s.callAt.time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '\u00a0') : '';
/* the call side always opens fresh: earlier calls are on the card and in the Outbox, and only a call still to come shows here */
function AtsReach({ a, me, post, onConnected, onSent, onClose }) {
  const sc = a.screening || {}, open = atsAt(a) === 'call' && !atsIsRejected(a);
  const ahead = !!sc.callAt && !sc.connectedAt && new Date(sc.callAt.day + 'T' + sc.callAt.time) > new Date();
  const [email, setEmail] = useState(!!sc.emailedAt && !sc.connectedAt);
  const [number, setNumber] = useState(me.mobile || me.phone || '');
  const old = (a.before || {}).screening || {};
  const [mail, setMail] = useState({ subject: sc.subject || '', message: sc.message || '' }), [picks, setPicks] = useState(!!sc.pick);   // picks: the email has a button to choose a time
  const [plan, setPlan] = useState(false), [day, setDay] = useState(ahead ? sc.callAt.day : ''), [time, setTime] = useState(ahead ? sc.callAt.time : '');
  const [step, setStep] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { if (email && open && !sc.emailedAt) post({ action: 'screeningDraft', id: a.id }).then(d => { setPicks(!!d.booking); setMail({ subject: old.subject || d.subject || '', message: old.message || d.message || '' }); }).catch(e => setError((e && e.message) || 'No draft')); }, [email]);
  const over = ['cant', 'noanswer', 'ended'].includes(step);
  useEffect(() => {
    if (!step || over) return;
    const t = setInterval(() => pdApi('/api/applicants?call=' + encodeURIComponent(a.id)).then(r => {
      if (r.step === 'connected') return onConnected(r.screening);   // the notes come up
      if (r.step) setStep(r.step);
    }).catch(() => {}), 1300);
    return () => clearInterval(t);
  }, [step]);
  const run = (fn) => () => { if (busy) return; setBusy(true); setError(''); fn().catch(e => setError((e && e.message) || 'Not sent')).finally(() => setBusy(false)); };
  const begin = run(() => pdApi('/api/applicants', { method: 'POST', body: { action: 'screeningCall', id: a.id, number } }).then(() => setStep('you')));
  const send = run(() => post({ action: 'screeningEmail', id: a.id, ...mail }).then(d => onSent(d.applicant)));
  const schedule = run(() => !day || !time ? Promise.reject(new Error('A day and a time are needed')) : new Date(day + 'T' + time) <= new Date() ? Promise.reject(new Error('That time has passed'))
    : post({ action: 'screeningSchedule', id: a.id, day, time, number }).then(d => onSent(d.applicant)));
  const set = (k) => (e) => setMail(x => ({ ...x, [k]: e.target.value }));
  const status = { you: 'Calling you', calling: `Calling ${a.name}`, answered: 'Call answered; Routing now', cant: `${a.name} can’t talk right now`, noanswer: `${a.name} didn’t pick up`, ended: 'Call ended' }[step];
  const button = !open ? null : email ? (sc.emailedAt ? null : <AtsBtn main onClick={send}>Send</AtsBtn>) : step && !over ? null : plan ? <AtsBtn main onClick={schedule}>Schedule</AtsBtn> : <><AtsBtn onClick={() => { setError(''); setStep(''); setPlan(true); }}>Schedule</AtsBtn><AtsBtn main onClick={begin}>Call</AtsBtn></>;
  const name = a.first || String(a.name || '').split(' ')[0];
  return (
    <AtsPop title={email ? 'Screening Email' : plan ? 'Schedule Call' : 'Screening Call'} a={a} size={email ? 'mid' : 'small'} onClose={onClose}
      footer={<>{open && !email && !plan && (!step || over) && <AtsBtn onClick={() => { setError(''); setStep(''); setEmail(true); }}>Email Instead</AtsBtn>}<span className={'ats-say' + (error ? ' bad' : '')} role="status">{error || (email ? (sc.emailedAt ? 'Emailed · ' + atsStamp(sc.emailedAt) : '') : status || (plan || !ahead ? '' : atsCallAt(sc)))}</span>{button}</>}>
      {email && (sc.emailedAt || !open) ? <div className="ats-read"><b>{mail.subject}</b><i>To {a.email}</i><div className="ats-pre">{mail.message}</div>{picks && <div className="ats-pick"><span>Choose a Time</span></div>}</div>
        : <div className="ats-fm ats-scr">
          {email ? <>
            <div className="w ats-to"><span>To</span>{a.email || '—'}</div>
            <AtsField label="Subject" wide><input className="ats-fld" value={mail.subject} onChange={set('subject')} /></AtsField>
            <AtsField label="Message" wide><textarea className="ats-fld" value={mail.message} onChange={set('message')} /></AtsField>
            {picks && <div className="w ats-pick"><span>Choose a Time</span></div>}
          </> : <>{plan && <><AtsField label="Call Date"><input type="date" className="ats-fld" value={day} onChange={e => setDay(e.target.value)} /></AtsField><AtsField label="Call Time"><input type="time" className="ats-fld" value={time} onChange={e => setTime(e.target.value)} /></AtsField></>}<AtsField label="Your Phone Number" wide hint={`Riley will call you first, then ${name}, when you’re ready. ${name} will only see Riley’s number on their Caller ID.`}><input className="ats-fld ats-tel" value={number} readOnly={!open || (!!step && !over)} onChange={e => setNumber(e.target.value)} /></AtsField></>}
        </div>}
    </AtsPop>
  );
}

/* the notes from the call: optional, and they keep themselves */
function AtsBack({ a, onNote, onAdvance, onClose }) {
  const sc = a.screening || {}, open = atsAt(a) === 'call' && !atsIsRejected(a);
  const [note, setNote] = useState(sc.note || ((a.before || {}).screening || {}).note || '');
  const changed = note.trim() !== (sc.note || '');
  const who = sc.notedAt ? [sc.notedBy, atsStamp(sc.notedAt)].filter(Boolean).join(' · ') : '';
  return (
    <AtsPop title="Screening Call" a={a} onClose={() => { if (changed) onNote(note.trim()); onClose(); }}
      footer={<><span className="ats-say">{who}</span>{open && <AtsBtn main onClick={() => onAdvance(note.trim(), changed)}>Advance</AtsBtn>}</>}>
      <div className="ats-fm ats-scr back"><AtsField label="Call Notes" optional wide><textarea className="ats-fld" value={note} onChange={e => setNote(e.target.value)} /></AtsField></div>
    </AtsPop>
  );
}

/* the average as stars, filled part way when it falls between two */
function AvgStars({ value }) {
  const row = (color) => <span style={{ display: 'inline-flex', gap: 2, color }}>{[1, 2, 3, 4, 5].map(n => <Icon key={n} name="star" style={{ width: 14, height: 14, flex: 'none' }} />)}</span>;
  const whole = Math.floor(value), w = whole * 16 + (value - whole) * 14;
  return <span className="ats-avg" role="img" aria-label={value.toFixed(1) + ' of 5 stars'}>{row('var(--line)')}<span style={{ width: w }}>{row('var(--warn)')}</span></span>;
}

function AtsSchedule({ a, round, onSend, onClose }) {
  const second = round === 'wi';
  const [kind, setKind] = useState(second ? 'wi' : round);
  const old = a.before || {}, was = second ? a.workingInterview || old.workingInterview || {} : (a.interviews || {})[round] || (old.interviews || {})[round] || {};
  const [day, setDay] = useState(was.day || was.date || '');
  const [time, setTime] = useState(was.time || '');
  const [who, setWho] = useState(second ? [(was.interviewers || [])[0] || atsAdder(a)] : [(was.interviewers || [])[0] || '']);
  const [err, setErr] = useState('');
  const staff = second ? atsManagers(who[0])
    : atsEveryone().filter(e => e.workEmail && (atsRemote(a) || normLoc(e.loc) === normLoc(a.office))).sort((x, y) => String(x.name).localeCompare(String(y.name)));
  const send = () => {
    const interviewers = [...new Set(who.filter(Boolean))];
    if (!day || !time) return setErr('A day and a time are needed');
    if (!interviewers.length) return setErr(second ? 'Choose the manager' : 'Choose an interviewer');
    onSend({ kind, day, time, interviewers });
  };
  return (
    <AtsPop title={ATS_ROUNDS[round] + ' Interview'} a={a} onClose={onClose} footer={<><AtsBtn main onClick={send}>Send</AtsBtn></>}>
      <div className="ats-fm">
        <AtsField label="Interview Date"><input type="date" className="ats-fld" value={day} onChange={e => setDay(e.target.value)} /></AtsField>
        <AtsField label="Interview Time"><input type="time" className="ats-fld" value={time} onChange={e => setTime(e.target.value)} /></AtsField>
        {!second && <AtsField label="Interview Type"><select className="ats-fld" value={kind} onChange={e => setKind(e.target.value)}>{Object.keys(ATS_KINDS).map(k => <option key={k} value={k}>{ATS_KINDS[k]}</option>)}</select></AtsField>}
        {who.map((v, i) => (
          <AtsField key={i} label={second ? 'Manager' : 'Interviewer'}><select className="ats-fld" value={v} onChange={e => setWho(w => w.map((x, j) => j === i ? e.target.value : x))}>
            <option value="">—</option>{staff.map(s => <option key={s.id} value={String(s.workEmail).toLowerCase()}>{s.name}</option>)}
          </select></AtsField>
        ))}
      </div>
      {err && <div role="alert" className="ats-err">{err}</div>}
    </AtsPop>
  );
}

function AtsHours({ a, canPay, onSave, onClose }) {
  const wi = a.workingInterview || {}, old = (a.before || {}).workingInterview || {};
  const [date, setDate] = useState(wi.date || wi.day || '');
  const [hours, setHours] = useState(wi.hours || old.hours || '');
  const [rate, setRate] = useState(wi.rate || old.rate || '');
  const [err, setErr] = useState('');
  const save = () => { if (!date || !(Number(hours) > 0)) return setErr('Enter the day and the hours worked first'); onSave({ date, hours, ...(canPay ? { rate } : {}) }); };
  return (
    <AtsPop title="Second Round Hours" a={a} onClose={onClose} footer={<><AtsBtn main onClick={save}>Save</AtsBtn></>}>
      <div className={'ats-fm' + (canPay ? ' c3' : '')}>
        <AtsField label="Date Worked"><input type="date" className="ats-fld" value={date} onChange={e => setDate(e.target.value)} /></AtsField>
        <AtsField label="Hours Worked"><input className="ats-fld" inputMode="decimal" value={hours} onChange={e => setHours(e.target.value.replace(/[^0-9.]/g, ''))} /></AtsField>
        {canPay && <AtsField label="Hourly Rate"><input className="ats-fld" value={rate} onChange={e => setRate(e.target.value)} /></AtsField>}
      </div>
      {err && <div role="alert" className="ats-err">{err}</div>}
    </AtsPop>
  );
}

/* what was typed and not posted yet, kept while the portal is open, so closing the pop-up loses nothing */
const ATS_NOTES = {};
/* the answers someone wrote down, under their feedback */
function AtsAnswers({ f }) {
  const got = f.answers || {}, rows = QUESTIONS.filter(([k]) => got[k] || (k === 'pay' && f.payHeld));
  if (!rows.length && !got.start) return null;
  return (
    <details className="ats-qa"><summary>Interview Questions</summary>
      <dl>{got.start && <div><dt>Estimated Start Date</dt><dd>{atsFmt(got.start)}</dd></div>}
        {rows.map(([k, t]) => <div key={k}><dt>{t}</dt><dd>{got[k] || 'On file'}</dd></div>)}</dl>
    </details>
  );
}
function AtsFeedback({ a, round, me, onPost, onClose }) {
  const list = atsFeedbackFor(a, round), asks = round !== 'wi', slot = a.id + ' ' + round;
  /* their own from today opens to be corrected; otherwise what they said before a Start Over */
  const today = list.filter(f => f.byId === me.id && Date.now() - (f.postedAt || 0) < 864e5).slice(-1)[0];
  const mine = ATS_NOTES[slot] || today || ((a.before || {}).feedback || []).find(f => f.byId === me.id && (f.round || 'ip') === round && !list.some(x => x.byId === me.id)) || {};
  const [rating, setRating] = useState(mine.rating || 0);
  const [comment, setComment] = useState(mine.comment || '');
  const [answers, setAnswers] = useState(mine.answers || {});
  const hold = (patch) => { ATS_NOTES[slot] = { rating, comment, answers, ...patch }; };
  const answer = (k) => (e) => { const next = { ...answers, [k]: e.target.value }; setAnswers(next); hold({ answers: next }); };
  const said = Object.values(answers).some(x => String(x || '').trim());
  const got = new Set(list.map(f => f.byId));
  const waiting = atsInterviewers(a, round).filter(em => { const e = atsByEmail(em); return !e || !got.has(e.id); });
  return (
    <AtsPop title="Interview Feedback" a={a} size={asks ? 'wide' : 'mid'} onClose={onClose}
      footer={<><AtsBtn main onClick={() => { if (rating || comment.trim() || said) { delete ATS_NOTES[slot]; onPost(rating, comment.trim(), answers); } }}>Post</AtsBtn></>}>
      {list.map((f, i) => <div key={i} className="ats-cm"><b><span>{f.by}{f.role ? ' · ' + f.role : ''}</span>{f.rating ? <Stars value={f.rating} /> : null}</b>{f.comment}<AtsAnswers f={f} /></div>)}
      {waiting.map(em => <div key={em} className="ats-cm"><b><span>{atsPersonName(em)}</span><i>Not answered</i></b></div>)}
      {asks && <div className="ats-fm ats-mine ats-ask">
        <h3 className="w">Interview Questions</h3>
        {QUESTIONS.map(([k, t]) => <AtsField key={k} label={t}><textarea className="ats-fld" maxLength={2000} value={answers[k] || ''} onChange={answer(k)} /></AtsField>)}
        <AtsField label="Estimated Start Date" wide><input type="date" className="ats-fld" value={answers.start || ''} onChange={answer('start')} /></AtsField>
      </div>}
      <div className="ats-fm ats-mine"><div className="w ats-gp"><span>Rating</span><Stars value={rating} onChange={v => { setRating(v); hold({ rating: v }); }} /></div><AtsField label="Comments" wide><textarea className="ats-fld" value={comment} onChange={e => { setComment(e.target.value); hold({ comment: e.target.value }); }} /></AtsField></div>
    </AtsPop>
  );
}

/* ------- the offer ------- */
/* the letter's wording, typed straight onto the page; the box grows with it, so the whole letter scrolls as one */
function LetterWords({ text, onChange }) {
  const [words, setWords] = useState(text), box = useRef(null);
  React.useLayoutEffect(() => { const b = box.current; if (!b) return; b.style.height = '0'; b.style.height = b.scrollHeight + 3 + 'px'; }, [words]);
  return <textarea ref={box} aria-label="Letter" value={words} onChange={e => { setWords(e.target.value); onChange(e.target.value); }} />;
}
/* the letter, written from the offer. Benefits follow the employment type, and sick time follows how they are paid (the handbook's policy). */
function OfferLetterPage({ a, o, me, onWords }) {
  const signer = atsStaff().find(e => e.name === o.approvedBy) || (isOfferApprover(me) ? me : atsByEmail(offerApprover().email)), t = offerLetterText(a, o, signer);
  return (
    <article className="ats-letter">
      <header>PURE DENTAL</header>
      <p>{t.date}</p>
      {onWords ? <LetterWords text={t.text.join('\n\n')} onChange={onWords} /> : t.text.map((p, i) => <p key={i}>{p}</p>)}
      <footer><p>Sincerely,<b>{t.by}</b><i>{t.title}</i></p>
        {o.status === 'signed' && <p>Accepted<b className="sg">{o.signature}</b><i>{atsStamp(o.signedAt)}</i></p>}
        {o.status === 'declined' && <p>Declined<b>{o.declineReason || 'No reason given'}</b><i>{o.declineNote}</i></p>}</footer>
    </article>
  );
}
/* the offer itself, above a letter that can no longer be changed */
function OfferFacts({ o, manager }) {
  const time = /^\d{2}:\d{2}$/.test(o.arrival || '') ? new Date('2027-01-04T' + o.arrival).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : o.arrival;
  const rows = [['Job Title', o.role], ['Employment Type', o.employmentType], ['Manager', manager ? atsPersonName(manager) : ''], ['Start Date', o.startDate ? atsFmt(o.startDate) : ''], ['Arrival Time', time], [o.payType === 'Salary' ? 'Salary' : 'Hourly Rate', o.pay ? (/^\d/.test(String(o.pay).trim()) ? '$' : '') + o.pay : o.payOnFile ? 'On File' : '']];
  return <dl className="ats-facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}</dl>;
}
function OfferLetter({ a, me, canPay, isApprover, onSave, onSubmit, onApprove, onSendBack, onSign, onDecline, onRevise, onClose }) {
  const at = atsAt(a), again = ['sent', 'signed', 'declined'].includes((a.offer || {}).status) && (at === 'offer' || (a.test && (at === 'approve' || at === 'sent')));   // written again: it starts from what was sent
  const [stored] = useState(() => (again ? offerAsDraft(a.offer) : a.offer || draftOffer(a)));
  const [o, setO] = useState(stored);
  const [sig, setSig] = useState('');
  const [declining, setDeclining] = useState(false);
  const [dReason, setDReason] = useState('');
  const [dNote, setDNote] = useState('');
  const [err, setErr] = useState('');
  const [blank, setBlank] = useState(false);   // every word was deleted
  const [reading, setReading] = useState(false);   // the offer itself comes first, then the letter written from it
  const editable = again || (at === 'offer' || at === 'approve') && o.status !== 'declined' && (isApprover || !['sent', 'signed'].includes(stored.status));
  // the offer can't go out without pay: an amount typed here, or one on file that this person may not see
  const noPay = !o || !(o.pay || o.payOnFile);
  /* changing the start date, the pay or the wording makes a new letter: it has to be sent and signed again */
  const set = (k, v) => setO(x => {
    const next = k === 'payType' || k === 'employmentType' ? letterFollow(x, { ...x, [k]: v }) : { ...x, [k]: v };
    return (k === 'startDate' || k === 'pay' || k === 'letter') && ['sent', 'signed'].includes(x.status) ? { ...offerAsDraft(next) } : next;
  });
  const email = (v) => String(v || '').toLowerCase();
  const met = ((a.workingInterview || {}).interviewers || [])[0];   // who they met at the second round
  const managerEmail = o.managerEmail || met || atsAdder(a);
  const managers = atsManagers(managerEmail);
  const go = (fn) => () => {
    if (!String(o.role || '').trim()) return setErr('Add a job title');
    if (!o.employmentType) return setErr('Choose an employment type');
    if (noPay) return setErr('Add pay');
    if (!o.startDate) return setErr('Add a start date');
    if (!managerEmail) return setErr('Choose a manager');
    if (blank) return setErr('The letter is empty');
    setErr(''); fn({ ...o, managerEmail });
  };
  const changed = JSON.stringify(o) !== JSON.stringify(stored);
  const close = () => { if (editable && at !== 'sent' && JSON.stringify(o) !== JSON.stringify(stored)) onSave(o); onClose(); };
  const approver = offerApprover();
  let footer = null;
  if (editable && !reading) footer = <><span className="ats-say bad" role="alert">{err}</span>{at === 'approve' && isApprover && <AtsBtn onClick={() => onSendBack(o)}>Send Back</AtsBtn>}<AtsBtn main onClick={go(() => setReading(true))}>Review</AtsBtn></>;
  else if (editable && !(at === 'sent' && isApprover && !changed)) footer = <>
    <AtsBtn onClick={() => { setBlank(false); setErr(''); setReading(false); }}>Edit</AtsBtn>
    {at === 'approve' && isApprover && <AtsBtn onClick={() => onSendBack(o)}>Send Back</AtsBtn>}
    {isApprover ? <AtsBtn main onClick={go(onApprove)}>Send</AtsBtn> : (at === 'offer' || a.test) && approver.email ? <AtsBtn main onClick={go(onSubmit)}>Submit</AtsBtn> : null}
  </>;
  else if (at === 'sent' && (a.offer || {}).status === 'sent' && isApprover) footer = declining ? <>
    <AtsBtn onClick={() => setDeclining(false)}>Back</AtsBtn>
    <AtsBtn main onClick={() => { if (!dReason || (dReason === 'Other' && !dNote.trim())) return setErr('Choose a reason'); onDecline(dReason, dNote.trim()); }}>Save</AtsBtn>
  </> : <>
    {again && <AtsBtn onClick={() => { setErr(''); setReading(false); }}>Edit</AtsBtn>}
    <AtsBtn onClick={() => setDeclining(true)}>Declined</AtsBtn>
    <AtsBtn onClick={go(x => onApprove(x, true))}>Resend</AtsBtn>
    <span className="ats-sp" />
    <input className="ats-fld" aria-label="Candidate’s full legal name" placeholder="Full legal name" value={sig} onChange={e => setSig(e.target.value)} />
    <AtsBtn main onClick={() => { if (!sig.trim()) return setErr('Type their name'); onSign(sig.trim()); }}>Sign</AtsBtn>
  </>;
  else if (o.status === 'declined' && isApprover) footer = <AtsBtn main onClick={onRevise}>Revise</AtsBtn>;
  return (
    <AtsPop title={editable && !reading ? 'Offer' : 'Offer Letter'} a={a} size={editable && !reading ? 'wide' : 'wide paper'} onClose={close} footer={footer}>
      {editable && !reading ? (
        <div className="ats-fm c3 ats-offer">
          <h3 className="w"><span>Position</span></h3>
          <AtsField label="Job Title"><input className="ats-fld" value={o.role || ''} onChange={e => set('role', e.target.value)} /></AtsField>
          <AtsField label="Employment Type"><select className="ats-fld" value={o.employmentType || ''} onChange={e => set('employmentType', e.target.value)}><option value="">—</option><option>Full-time</option><option>Part-time</option><option>Per diem</option></select></AtsField>
          <AtsField label="Manager"><select className="ats-fld" value={managerEmail} onChange={e => set('managerEmail', e.target.value)}><option value="">—</option>{managers.map(m => <option key={m.id} value={email(m.workEmail)}>{m.name}</option>)}</select></AtsField>
          <AtsField label="Start Date"><input type="date" className="ats-fld" value={o.startDate || ''} onChange={e => set('startDate', e.target.value)} /></AtsField>
          <AtsField label="Arrival Time"><input className="ats-fld" value={o.arrival || ''} onChange={e => set('arrival', e.target.value)} /></AtsField>
          <h3 className="w"><span>Pay</span></h3>
          <AtsField label="Pay Type"><select className="ats-fld" value={o.payType || 'Hourly'} onChange={e => set('payType', e.target.value)}><option>Hourly</option><option>Salary</option></select></AtsField>
          <AtsField label={o.payType === 'Salary' ? 'Salary' : 'Hourly Rate'}><input className="ats-fld" value={o.pay || ''} onChange={e => set('pay', e.target.value)} placeholder={!o.pay && o.payOnFile ? 'On file' : ''} /></AtsField>
        </div>
      ) : (
        !declining && <>{!editable && <OfferFacts o={o} manager={managerEmail} />}<OfferLetterPage a={a} o={o} me={me} onWords={editable && !o.letterHeld ? (typed) => { setBlank(!typed.trim()); set('letter', letterWords(a, o, typed)); } : null} /></>
      )}
      {declining && <div className="ats-fm">
        <AtsField label="Reason" wide><select className="ats-fld" value={dReason} onChange={e => setDReason(e.target.value)}><option value="">—</option>{OFFER_DECLINE_REASONS.map(r => <option key={r} value={r}>{r}</option>)}</select></AtsField>
        <AtsField label="Notes" wide><textarea className="ats-fld" value={dNote} onChange={e => setDNote(e.target.value.slice(0, 600))} /></AtsField>
      </div>}
      {err && !(editable && !reading) && <div role="alert" className="ats-err">{err}</div>}
    </AtsPop>
  );
}

/* ------- the person: one row per stage ------- */
function atsRows(a, approver) {
  const at = atsAt(a), q = atsSeq(a), ix = q.indexOf(at), by = a.requestedByName || '—';
  const remote = atsRemote(a), o = a.offer || {}, s = a.screening || {}, wi = a.workingInterview || {};
  const rows = [];
  const add = (name, keys, cur, done) => {
    const last = keys[keys.length - 1], on = keys.includes(at), state = on ? 'cur' : ix > q.indexOf(last) ? 'done' : 'later';
    rows.push({ key: name, name, state, ...(on ? cur() : state === 'done' ? done() : {}) });
  };
  add('New Applicant', ['review'],
    () => ({ text: [by, atsReferral(a) || a.source, atsFmt(a.applied)].filter(Boolean).join(' · '), pop: 'resume', button: ['Review', 'resume'] }),
    () => ({ chip: ['Reviewed', 'ok'], text: [by, atsReferral(a), atsFmt(a.applied)].filter(Boolean).join(' · '), pop: 'resume' }));
  const did = [s.emailedAt && ['Emailed', s.emailedAt], s.placedAt && ['Called', s.placedAt]].filter(Boolean).sort((x, y) => x[1] - y[1]).map(x => x[0] + ' ' + atsStamp(x[1])).join(' · ');
  const set = atsCallAt(s), kept = s.note ? ['Notes', 'ok'] : null, reply = s.reply ? 'Replied ' + atsStamp(s.reply.at) : '';
  const record = s.emailedAt && !s.connectedAt ? 'reach' : s.placedAt ? 'back' : '';
  add('Screening', ['call'],
    () => ({ chip: s.note ? ['Notes', 'ok'] : null, text: [did, set].filter(Boolean).join(' · ') || by, pop: record || 'reach', reply, button: s.emailedAt && !s.connectedAt ? null : ['Begin', 'reach'] }),
    () => ({ chip: kept || (did ? ['Done', 'ok'] : null), text: did || by, pop: record, reply }));
  const kind = atsKind(a), iv = (a.interviews || {})[kind] || {}, got = atsFeedbackFor(a, kind), n = atsInterviewers(a, kind).length;
  const when = [ATS_KINDS[kind], iv.day ? atsFmt(iv.day) : '', iv.time && new Date('2027-01-04T' + iv.time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })].filter(Boolean).join(' · ');
  const avg = got.filter(f => f.rating);
  const answered = iv.reply ? 'Replied ' + atsStamp(iv.reply.at) : '';
  add(ATS_ROUNDS[kind], ATS_ROUND_KEYS[kind],
    () => /_s$/.test(at) ? { text: by, button: ['Schedule', 'sched_' + kind] }
      : { chip: [n ? `${got.length} of ${n} In` : `${got.length} In`, n && got.length >= n ? 'ok' : ''], text: when, reply: answered, ...(atsStartsAt(a) ? {} : { pop: 'fb_' + kind, button: ['Feedback', 'fb_' + kind] }) },
    () => iv.sentAt || got.length
      ? { chip: [n ? `${got.length} of ${n} In` : 'Done', 'ok'], text: when, reply: answered, stars: avg.length ? avg.reduce((t, f) => t + f.rating, 0) / avg.length : 0, pop: 'fb_' + kind }
      : { text: by });
  if (!atsSecond(a)) rows.push({ key: ATS_ROUNDS.wi, name: ATS_ROUNDS.wi, state: ix > q.indexOf(kind + '_f') ? 'done' : 'later', off: true, second: true });
  else {
    const met = wi.date || wi.day;
    add(ATS_ROUNDS.wi, ATS_ROUND_KEYS.wi,
      () => at === 'wi_s' ? { text: by, button: ['Schedule', 'sched_wi'] }
        : { chip: wi.status === 'sent' ? ['Hours Sent', 'ok'] : null, text: [...(wi.interviewers || []).map(atsPersonName), atsFmt(met), wi.status === 'sent' ? wi.hours + ' hours' : ''].filter(v => v && v !== '—').join(' · '), button: ['Hours', 'hours'] },
      () => ({ chip: wi.status === 'sent' ? ['Hours Sent', 'ok'] : met ? ['Done'] : null, text: wi.date && wi.hours ? atsFmt(wi.date) + ' · ' + wi.hours + ' hours' : '' }));
    rows[rows.length - 1].second = true;
  }
  const money = o.pay || (o.payOnFile ? 'Pay on file' : '');
  add('Offer Sent', ['offer', 'approve'],
    () => at === 'offer' ? { text: by, pop: 'letter', button: ['Offer', 'letter'] }
      : { text: [offerApprover().name, o.submittedAt ? atsStamp(o.submittedAt) : ''].filter(Boolean).join(' · '), pop: 'letter', button: approver ? ['Approve', 'letter'] : a.test ? ['Offer', 'letter'] : ['Approval Pending'] },
    () => ({ chip: ['Sent', 'ok'], text: [o.approvedBy, atsStamp(o.sentAt || o.approvedAt), money].filter(v => v && v !== '—').join(' · '), pop: 'letter' }));
  rows[rows.length - 1].match = ['fed', 'st'].filter(k => window.PD_ONBOARDING.exclOpen(a.exclusion, k).length);
  const signed = () => ({ chip: ['Signed', 'ok'], text: [a.name, atsStamp(o.signedAt)].join(' · '), pop: 'letter', green: true });
  add('Offer Signed', ['sent', 'signed'],
    () => at === 'signed' ? signed()
      : o.status === 'declined' ? { chip: ['Declined', 'warn'], text: [o.declineReason, atsStamp(o.declinedAt)].filter(Boolean).join(' · '), pop: 'letter', button: ['Offer', 'letter'] }
      : { text: a.name, pop: 'letter', button: approver || a.test ? ['Offer', 'letter'] : ['Signature Pending'] },
    signed);
  return rows;
}

/* what they press next: the reply to read, Advance after the call, otherwise the step's own button */
function atsDue(a) { const s = a.screening || {}; return atsAt(a) !== 'call' ? 'button' : s.connectedAt ? 'advance' : s.reply ? 'reply' : 'button'; }
function AtsPerson({ a, needed, approver, onPop, onBack, onAdvance, onReject, onReopen, onSecond, onOutbox, admin, onTest, onReset }) {
  const at = atsAt(a), rejected = atsIsRejected(a);
  const signed = !!(a.offer && a.offer.status === 'signed');
  const initials = String(a.name || '').split(' ').map(x => x[0]).slice(0, 2).join('');
  const rows = atsRows(a, approver), due = needed ? atsDue(a) : '';
  return (
    <div className="card ats-box ats-one">
      <div className="ats-stripe" />
      <div className="ats-top">
        <div className="ats-tl">
          <div className="ats-av">{initials}</div>
          <div><h2>{a.name}</h2><p>{[a.role, a.office].filter(Boolean).join(' · ')}</p></div>
          {admin ? <PdTestToggle on={a.test} onChange={onTest} /> : a.test && <span className="ats-chip warn">Test</span>}
          {signed && a.employeeId
            ? <AtsBtn onClick={() => window.dispatchEvent(new CustomEvent('pd-open-employee', { detail: { id: a.employeeId } }))}>Directory</AtsBtn>
            : <AtsBtn onClick={() => onPop('edit')}>Edit</AtsBtn>}
          {rejected ? <button type="button" className={'ats-chip ats-chb' + (atsOutcome(a) === 'never' ? ' warn' : '')} title="Change" onClick={onReject}>{ATS_REJECTED[atsOutcome(a)]}</button> : !signed && <AtsBtn onClick={onReject}>Reject</AtsBtn>}
        </div>
        <div className="ats-ctr">
          <div className="ats-ct"><div>{[a.email, a.phone].filter(Boolean).join(' · ')}</div><div>{a.address}</div></div>
        </div>
      </div>
      <div className="ats-stages">
        {rows.map(r => (
          <div key={r.key} className={'ats-sr ' + r.state + (r.pop ? ' op' : '') + (r.off ? ' off' : '')} onClick={r.pop ? () => onPop(r.pop) : undefined}>
            <div className="ats-sn"><span className="ats-nm">{r.name}{r.second && <button type="button" role="switch" aria-checked={!r.off} aria-label="Second Round" className={'ats-sw' + (r.off ? '' : ' on')} onClick={e => { e.stopPropagation(); if (!rejected && at !== 'signed') onSecond(); }}><i /></button>}</span>{r.chip && <span className={'ats-chip ' + (r.chip[1] || '')}>{r.chip[0]}</span>}</div>
            <div className="ats-tx">{r.text || '\u00a0'}{r.reply && <> · <a href="#" className={'ats-ln' + (due === 'reply' ? ' ats-due' : '')} onClick={e => { e.preventDefault(); e.stopPropagation(); onOutbox(); }}>{r.reply}</a></>}{r.stars ? <AvgStars value={r.stars} /> : null}{(r.match || []).map(k => <React.Fragment key={k}> · <a href="#" className="ats-ln" onClick={e => { e.preventDefault(); e.stopPropagation(); onPop('excl_' + k); }}>{window.PD_ONBOARDING.exclName(a.exclusion, k).replace('Check', 'Match')}</a></React.Fragment>)}</div>
            <div className="ats-nd">
              {r.button && !rejected
                ? r.button[1]
                  ? <button type="button" className={'ats-nb' + (due === 'button' ? ' ats-due' : '')} onClick={e => { e.stopPropagation(); onPop(r.button[1]); }}>{r.button[0]}</button>
                  : <button type="button" className="ats-nb wait" disabled>{r.button[0]}</button>
                : <span className={'ats-dt' + (r.green ? ' sg' : '')} />}
            </div>
          </div>
        ))}
      </div>
      {(at !== 'signed' || (admin && a.test)) && <div className="ats-ft">
        {rejected ? atsOutcome(a) !== 'never' && <AtsBtn onClick={onReopen}>Start Over</AtsBtn> : <>
          {at !== 'review' ? <AtsBtn onClick={onBack}>Back</AtsBtn> : <span />}
          {admin && a.test && a.employeeId && <AtsBtn onClick={onReset}>Reset</AtsBtn>}
          {at !== 'signed' && <button type="button" className={'btn ats-sm btn-primary' + (due === 'advance' ? ' ats-due' : '')} onClick={onAdvance}>Advance</button>}
        </>}
      </div>}
    </div>
  );
}


/* ------- metrics: where hiring stands, worked out from the records -------
   Open positions and what each source costs are not kept anywhere yet, so those show a dash. */
const MX_DATES = { 'Last 30 Days': () => Date.now() - 30 * 864e5, 'Last 90 Days': () => Date.now() - 90 * 864e5, 'This Year': () => new Date(new Date().getFullYear(), 0, 1).getTime(), 'Last 12 Months': () => Date.now() - 366 * 864e5 };
const MX_STAGES = ['New Applicant', 'Screening', 'First Round', 'Second Round', 'Offer Sent', 'Offer Signed'];
const mxAvg = (l) => l.length ? l.reduce((t, n) => t + n, 0) / l.length : null;
const mxDays = (n) => n === null ? '—' : Math.round(n) === 1 ? '1 day' : Math.round(n) + ' days';
const mxMoney = (n) => n === null ? '—' : '$' + (n >= 1000 ? Math.round(n).toLocaleString('en-US') : (Math.round(n * 100) / 100).toFixed(2));
const mxPct = (l, ok) => l.length ? Math.round(l.filter(ok).length / l.length * 100) + '%' : '—';
function mxFilters() { return { dates: 'Last 12 Months', office: '', role: '' }; }
/* one applicant as Metrics counts them: the stages they reached and the days each took, how they
   left and why, and how long they stayed once hired. What nobody recorded is null, never guessed. */
function mxPerson(a) {
  const at = {}, o = a.offer || {}, s = a.screening || {}, here = atsColumn(atsAt(a)), DAY = 864e5, pay = Number(String(o.pay || '').replace(/[^0-9.]/g, ''));
  const mark = (k, ms) => { if (ms && !(at[k] <= ms)) at[k] = ms; };
  mark(0, Date.parse(a.applied));
  Object.entries(a.reached || {}).forEach(([k, ms]) => mark(k === 'signed' ? 6 : atsColumn(k), ms));
  const days = MX_STAGES.map((_, k) => { const next = [1, 2, 3, 4, 5, 6].find(n => n > k && at[n]); return at[k] && next ? Math.max(0, (at[next] - at[k]) / DAY) : null; });
  const rejected = atsIsRejected(a), noReply = rejected && atsAt(a) === 'call' && s.emailedAt && !s.reply && !s.connectedAt, declined = o.status === 'declined';
  const signed = o.status === 'signed' ? o.signedAt : 0, e = signed && a.employeeId ? (window.EMPLOYEES || []).find(x => x.id === a.employeeId) : null;
  return { a, role: a.role, office: a.office, source: a.source || '', applied: at[0] || 0, reached: here, days, second: atsSecond(a) && here >= 3, rating: atsStars(a), years: Number(a.years) || 0,
    offered: o.sentAt || 0, pay: pay || null, signed, known: !!e, left: e && /terminated/i.test(e.status || '') ? Date.parse(e.termDate || '') || Date.now() : 0,
    out: declined || noReply ? 'them' : rejected ? 'us' : '', at: declined ? o.declinedAt : a.rejectedAt || 0, why: declined ? o.declineReason : noReply ? 'No Reply' : '',
    waited: declined && o.sentAt ? (o.declinedAt - o.sentAt) / DAY : noReply && a.rejectedAt ? (a.rejectedAt - s.emailedAt) / DAY : null };
}
/* people whose last day is coming up: approved offboarding notices, and last days on staff records */
function useMxGaps() {
  const [notices, setNotices] = useState([]);
  useEffect(() => { let on = true; pdApi('/api/approvals', { query: { kind: 'offboarding' } }).then(d => { if (on) setNotices(d.offboarding || []); }).catch(() => {}); return () => { on = false; }; }, []);
  return useMemo(() => {
    const staff = window.EMPLOYEES || [], out = new Map(), today = new Date(); today.setHours(0, 0, 0, 0);
    const add = (e, day) => { const on = Date.parse(day + 'T12:00:00'); if (e && on >= +today) out.set(e.id, { role: e.jobTitle || '', office: e.location || '', on }); };
    staff.forEach(e => { if (e.termDate) add(e, e.termDate); });
    notices.filter(n => n.approval === 'approved').forEach(n => add(staff.find(e => e.id === n.empId), n.effective));
    return [...out.values()];
  }, [notices]);
}
function MetricsFilters({ f, setF, list }) {
  const of = (k) => [...new Set([...list.map(p => p[k]), f[k]].filter(Boolean))].sort();
  const pick = (k, label, opts) => <select className="ats-fld" aria-label={label} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })}>{k !== 'dates' && <option value="">{label}</option>}{opts.map(o => <option key={o}>{o}</option>)}</select>;
  return <>{pick('dates', 'Dates', Object.keys(MX_DATES))}{pick('office', 'All Offices', of('office'))}{pick('role', 'All Job Titles', of('role'))}</>;
}
function Metrics({ f, list, onOpen }) {
  const from = MX_DATES[f.dates](), here = (p) => (!f.office || p.office === f.office) && (!f.role || p.role === f.role);
  const live = list.filter(a => here(a) && !a.test), past = live.map(mxPerson), coming = useMxGaps();
  const playing = live.filter(a => !atsIsRejected(a) && atsAt(a) !== 'signed');
  // the stages: everyone who applied in these dates, those still in play included
  const cohort = past.filter(p => p.applied >= from);
  const strip = MX_STAGES.map((name, k) => ({ name, n: cohort.filter(p => k === 5 ? p.signed : p.reached >= (k === 4 ? 5 : k) && !(k === 3 && !p.second)).length, days: mxAvg(cohort.map(p => p.days[k]).filter(d => d != null)) }));
  const day = (ms) => atsFmt(new Date(ms).toISOString().slice(0, 10));
  const gaps = coming.filter(here).sort((a, b) => a.on - b.on);
  // waiting on us: not the ones who owe us a reply or a signature
  const quiet = playing.filter(a => !(atsAt(a) === 'call' && (a.screening || {}).emailedAt && !(a.screening || {}).reply) && atsAt(a) !== 'sent')
    .map(a => ({ a, days: Math.floor((Date.now() - (((a.screening || {}).reply && atsAt(a) === 'call' && a.screening.reply.at) || a.atSince || Date.now())) / 864e5) })).sort((x, y) => y.days - x.days).slice(0, 4);
  const gone = past.filter(p => p.out && p.at >= from), gaveUp = mxAvg(gone.map(p => p.waited).filter(Boolean));
  const why = (by) => { const c = {}; gone.filter(p => p.out === by).forEach(p => { if (p.why) c[p.why] = (c[p.why] || 0) + 1; }); return Object.entries(c).sort((x, y) => y[1] - x[1]).slice(0, 3); };
  const offers = past.filter(p => p.offered && p.offered >= from && (p.signed || p.out)), jobs = [...new Set(offers.map(p => p.role))].map(role => { const l = offers.filter(p => p.role === role); return { role, n: l.length, yes: mxAvg(l.filter(p => p.signed).map(p => p.pay).filter(Boolean)), no: mxAvg(l.filter(p => !p.signed).map(p => p.pay).filter(Boolean)), pct: mxPct(l, p => p.signed) }; }).sort((a, b) => b.n - a.n);
  // hires old enough to have reached 90 days
  const hires = past.filter(p => p.signed >= from), aged = hires.filter(p => p.known && p.signed <= Date.now() - 90 * 864e5), stayed = (p) => !p.left || p.left - p.signed >= 90 * 864e5;
  const sources = [...new Set(cohort.map(p => p.source).filter(Boolean))].map(source => { const l = aged.filter(p => p.source === source), kept = l.filter(stayed).length; return { source, hires: hires.filter(p => p.source === source).length, aged: l.length, kept }; }).sort((a, b) => b.kept - a.kept || b.hires - a.hires);
  const signs = [['Rated 4 or Higher', p => p.rating >= 4], ['Second Round', p => p.second], ['2 Years or More', p => p.years >= 2]];
  const none = (l) => l.length ? null : <div className="mx-r"><span>—</span></div>;
  return <>
    <div className="card mx-strip">{strip.map((s, i) => <div key={s.name} className={(i === 0 ? 'first' : '') + (i === 5 ? 'last' : '')}><b>{s.n}<small>{mxDays(s.days)}</small></b><i><span className="ats-dot" /></i><strong>{s.name}</strong></div>)}</div>
    <div className="mx-cols">
      <section className="card">
        <h2>Staffing Needs</h2>
        <div className="mx-t mx-open"><div className="mx-h"><span>Open Positions</span><span>Closest</span><span>Open · Fill</span></div>
          {none([])}</div>
        <div className="mx-t mx-gap"><div className="mx-h"><span>Gaps Coming Up</span></div>
          {gaps.map((g, i) => <div key={i} className="mx-r"><span>{g.role} · {g.office}</span><b>{day(g.on)}</b></div>)}{none(gaps)}</div>
      </section>
      <section className="card">
        <h2>Lost Applicants</h2>
        <div className="mx-t"><div className="mx-h"><span>Longest Silence</span><span>Gave Up After {mxDays(gaveUp).replace('d', 'D')}</span></div>
          <div className="mx-2">{quiet.map(q => <div key={q.a.id} className="mx-r"><button type="button" onClick={() => onOpen(q.a.id)}>{q.a.name}</button><b>{q.days ? mxDays(q.days) : 'Today'}</b></div>)}{none(quiet)}</div></div>
        <div className="mx-t mx-2">{[['We Said No', 'us'], ['They Said No', 'them']].map(([t, k]) => <div key={k}><div className="mx-h"><span>{t}</span></div>{why(k).map(([w, n]) => <div key={w} className="mx-r"><span>{w}</span><b>{n}</b></div>)}{none(why(k))}</div>)}</div>
        <div className="mx-t mx-4"><div className="mx-h"><span>Pay Against Acceptance</span><span>Signed</span><span>Declined</span><span>Accepted</span></div>
          {jobs.map(j => <div key={j.role} className="mx-r"><span>{j.role}</span><span>{mxMoney(j.yes)}</span><span>{mxMoney(j.no)}</span><b>{j.pct}</b></div>)}{none(jobs)}</div>
      </section>
      <section className="card">
        <h2>Hire Retention</h2>
        <div className="mx-t mx-4"><div className="mx-h"><span>Cost per Hire That Stayed</span><span>Hires</span><span>90 Days</span><span>Cost</span></div>
          {sources.map(x => <div key={x.source} className="mx-r"><span>{x.source}</span><span>{x.hires}</span><span>{x.aged ? x.kept + ' of ' + x.aged : '—'}</span><b>—</b></div>)}{none(sources)}</div>
        <div className="mx-t mx-3"><div className="mx-h"><span>Still Here After 90 Days</span><span>With</span><span>Without</span></div>
          {signs.map(([t, is]) => <div key={t} className="mx-r"><span>{t}</span><b>{mxPct(aged.filter(is), stayed)}</b><span>{mxPct(aged.filter(p => !is(p)), stayed)}</span></div>)}</div>
      </section>
    </div>
  </>;
}

/* ------- the order of the list ------- */
const ATS_SORTS = [['wait', 'Oldest'], ['stars', 'Star Rating'], ['new', 'Newest'], ['name', 'Name']];
/* the average of every rating their interviewers gave, 0 when there is none */
function atsStars(a) { const r = (a.feedback || []).map(f => f.rating).filter(Boolean); return r.length ? r.reduce((t, n) => t + n, 0) / r.length : 0; }
function atsSorted(list, by) {
  const word = (k) => (a, b) => String(a[k] || '').localeCompare(String(b[k] || ''), 'en', { sensitivity: 'base' });
  const first = { stars: (a, b) => atsStars(b) - atsStars(a), new: (a, b) => String(b.applied || '').localeCompare(String(a.applied || '')), name: word('name') }[by] || (() => 0);
  return list.slice().sort((a, b) => first(a, b) || atsDays(b) - atsDays(a) || word('name')(a, b));
}
/* a panel under its pill: shut by a press anywhere else, or Escape */
function useAtsPanel() {
  const [open, setOpen] = useState(false), box = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (e.key ? e.key === 'Escape' : !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', away);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', away); };
  }, [open]);
  return [open, setOpen, box];
}
/* is the next piece of work this person's to do */
function atsMine(a, me) {
  const at = atsAt(a), s = a.screening || {}, mine = String(me.workEmail || '').toLowerCase(), m = /^(ip|vi)_f$/.exec(at), same = (e) => String(e || '').toLowerCase() === mine;
  if (at === 'signed' || at === 'sent' || atsIsRejected(a) || atsStartsAt(a) || (at === 'call' && s.emailedAt && !s.connectedAt && !s.reply)) return false;
  if (at === 'approve') return offerApprover().emails.some(same);
  if (m && atsInterviewers(a, m[1]).length) return atsInterviewers(a, m[1]).some(same) && !atsFeedbackFor(a, m[1]).some(f => f.byId === me.id);
  return same(a.requestedByEmail);
}
const ATS_STAGE_NAMES = ['New Applicant', 'Screening', 'First Round', 'Second Round', 'Offer Sent', 'Offer Signed'];
const atsFits = (a, f, me) => (!f.office || a.office === f.office) && (!f.role || a.role === f.role) && (f.stage === '' || (atsAt(a) !== 'signed' && !atsIsRejected(a) && atsColumn(atsAt(a)) === Number(f.stage))) && (!f.mine || atsMine(a, me)) && (!f.test || !!a.test);
const ATS_NO_FILTER = { mine: false, test: false, office: '', role: '', stage: '' };
function AtsFilter({ value, list, onChange }) {
  const [open, setOpen, box] = useAtsPanel();
  const n = Object.values(value).filter(Boolean).length, set = (k, v) => onChange({ ...value, [k]: v });
  const pick = (k, label, options) => <label><span>{label}</span><select className="ats-fld" value={value[k]} onChange={e => set(k, e.target.value)}><option value="">All</option>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>;
  const from = (k) => [...new Set([...list.map(a => a[k]), value[k]].filter(Boolean))].sort((x, y) => x.localeCompare(y)).map(x => [x, x]);
  return (
    <div className="ats-sort" ref={box}>
      <button type="button" className={'ats-sortb' + (n ? ' set' : '')} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M2 4h12M4.5 8h7M7 12h2" /></svg>
        <span><i className={n ? '' : 'on'}>Filter</i><i className={n ? 'on' : ''}>Filter · {n || 5}</i></span>
      </button>
      {open && <div className="card ats-sortm ats-filt" role="dialog" aria-label="Filter">
        <button type="button" role="switch" aria-checked={value.mine} onClick={() => set('mine', !value.mine)}>Action Needed</button>
        <button type="button" role="switch" aria-checked={value.test} onClick={() => set('test', !value.test)}>Test</button>
        {pick('office', 'Office', from('office'))}
        {pick('role', 'Job Title', from('role'))}
        {pick('stage', 'Stage', ATS_STAGE_NAMES.map((t, i) => [String(i), t]))}
      </div>}
    </div>
  );
}
function AtsSort({ value, onChange }) {
  const [open, setOpen, box] = useAtsPanel();
  return (
    <div className="ats-sort" ref={box}>
      <button type="button" className="ats-sortb" aria-haspopup="menu" aria-expanded={open} aria-label={'Sort: ' + ATS_SORTS.find(s => s[0] === value)[1]} onClick={() => setOpen(o => !o)}>
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 13V3M2.5 5.5 5 3l2.5 2.5M11 3v10M8.5 10.5 11 13l2.5-2.5" /></svg>
        <span>{ATS_SORTS.map(([id, label]) => <i key={id} className={id === value ? 'on' : ''}>{label}</i>)}</span>
      </button>
      {open && <div className="card ats-sortm" role="menu" aria-label="Sort">
        {ATS_SORTS.map(([id, label]) => <button type="button" key={id} role="menuitemradio" aria-checked={id === value} onClick={() => { onChange(id); setOpen(false); }}>{label}</button>)}
      </div>}
    </div>
  );
}

/* ------- the page ------- */
/* a virtual interview starts while the page is open: its Feedback comes up for whoever is interviewing, as the notes do on a screening call */
function AtsStarts({ list, person, onStart }) {
  const soonest = Math.min(...list.map(atsStartsAt).filter(Boolean)), theirs = person ? atsStartsAt(person) : 0, told = useRef(onStart);
  told.current = onStart;
  useEffect(() => {
    if (!Number.isFinite(soonest)) return;
    let t; const wait = () => { t = setTimeout(() => Date.now() < soonest ? wait() : told.current(theirs === soonest), Math.min(Math.max(soonest - Date.now(), 0) + 50, 36e5)); };
    wait(); return () => clearTimeout(t);
  }, [soonest, theirs]);
  return null;
}
function Applicants({ me, access, flash, openApplicantId, onOpenedApplicant, onOpenOutbox }) {
  const offices = useMemo(() => Array.from(new Set([...(window.HR.offices || []).map(o => o.name), me.loc, 'Remote'].filter(Boolean))), [me]);
  const [list, setList] = useState(null);
  const [sel, setSel] = useState(null);
  const [pop, setPop] = useState(null), [, setStarted] = useState(0);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const listRef = useRef(null);
  const [sort, setSort] = useState('wait');
  const [only, setOnly] = useState(ATS_NO_FILTER);
  useEffect(() => { if (listRef.current) listRef.current.scrollTop = 0; }, [sort, only]);
  const [hiredOpen, setHiredOpen] = useState(false);
  const [tab, setTab] = useState('Applicants'), [mf, setMf] = useState(mxFilters);
  const [rejectedOpen, setRejectedOpen] = useState(false), [savedOpen, setSavedOpen] = useState(false);
  const page = useRef(null);
  const latest = useRef([]);
  latest.current = list || [];

  /* read again when an applicant changes anywhere, but never over a save made since, or under an open pop-up */
  const saves = useRef(0), alive = useRef(true), held = useRef(false), shut = useRef(true);
  shut.current = !pop && !adding;
  const read = () => {
    if (!shut.current) { held.current = true; return; }
    held.current = false;
    const at = saves.current;
    pdApi('/api/applicants').then(d => { if (alive.current && at === saves.current) setList(Array.isArray(d.applicants) ? d.applicants : []); }).catch(() => { if (alive.current) setList(l => l || []); });
  };
  useEffect(() => {
    let soon;
    const later = () => { clearTimeout(soon); soon = setTimeout(read, 500 + Math.random() * 1000); };
    read();
    window.addEventListener('pd-applicants-changed', later);
    return () => { alive.current = false; clearTimeout(soon); window.removeEventListener('pd-applicants-changed', later); };
  }, []);
  useEffect(() => { if (shut.current && held.current) read(); }, [pop, adding]);
  useEffect(() => {
    if (openApplicantId && list) { setSel(openApplicantId); if (onOpenedApplicant) onOpenedApplicant(); }
  }, [openApplicantId, list]);

  /* the page fills the window exactly, and the list shows whole rows */
  useEffect(() => {
    const fit = () => {
      const el = page.current, g = listRef.current;
      if (!el) return;
      // the text-size setting zooms the main column, so window pixels are turned back into page pixels
      const main = el.closest('.main'), zoom = (main && Number(getComputedStyle(main).zoom)) || 1;
      const under = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 16;
      const top = el.getBoundingClientRect().top + window.scrollY;
      el.style.setProperty('--ats-h', Math.floor(Math.max(440, (window.innerHeight - top) / zoom - under)) + 'px');
      const head = g && g.querySelector('.ats-cols');
      if (!head) return;
      const room = g.clientHeight - head.offsetHeight - 6, n = Math.max(1, Math.floor(room / 50));
      g.style.setProperty('--rh', (room / n) + 'px');
      g.style.scrollPaddingTop = (head.offsetHeight + 6) + 'px';
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [list === null, tab]);
  useEffect(() => { const on = tab === 'Applicants' && listRef.current && listRef.current.querySelector('.ats-li.on'); if (on) on.scrollIntoView({ block: 'nearest' }); }, [tab]);

  const post = (rec) => { saves.current++; return pdApi('/api/applicants', { method: 'POST', body: rec }).finally(() => { saves.current++; }); };
  const put = (next) => setList(cur => (cur || []).map(a => a.id === next.id ? next : a));
  /* save one record; the server's copy replaces the screen's when it answers */
  const commitOne = async (next) => {
    const { _tellThem, ...seen } = next;
    put(seen);
    try {
      const d = await post(next); if (d.applicant) put({ ...d.applicant });
      const told = d.rejectResult;
      if (told && flash) flash(told.sent ? 'Emailed ' + atsFirst(next.name) + (told.redirected ? ' · Test mode' : '') : told.recorded ? 'Email saved, not sent' : 'Email not sent: ' + (told.reason || 'unknown'));
      if (d.interviewResult && !d.interviewResult.sent && !d.interviewResult.recorded && flash) flash('Interview email not sent: ' + (d.interviewResult.reason || 'unknown'));
      return d;
    }
    catch (e) { if (flash) flash('Couldn’t save to the server (' + ((e && e.message) || 'error') + ')'); return null; }
  };
  const find = (id) => latest.current.find(a => a.id === id);
  const update = (id, patch) => { const r = find(id); return r ? commitOne({ ...r, ...patch }) : null; };
  const move = (r, at, patch) => commitOne({ ...r, ...patch, at, stage: atsStageOf(at), ...(at === 'offer' && !r.offer ? { offer: draftOffer(r) } : {}) });
  const forward = (r, patch) => {
    const next = { ...r, ...patch }, q = atsSeq(next);
    let to = q[q.indexOf(atsAt(r)) + 1];
    // already signed and unchanged: nothing is sent or signed a second time
    if (to === 'sent' && next.offer && next.offer.status === 'signed') to = 'signed';
    if (to) move(next, to);
  };
  const back = (r) => {
    const q = atsSeq(r), met = (k) => k === 'wi_h' ? !!(r.workingInterview || {}).date : !!((r.interviews || {})[atsKind(r)] || {}).sentAt;
    let i = q.indexOf(atsAt(r)) - 1;
    if (i > 0 && /_(f|h)$/.test(q[i]) && !met(q[i])) i--;   // a round that was never scheduled goes back to scheduling
    if (i >= 0) move(r, q[i]);
  };
  const advance = (r) => {
    const at = atsAt(r);
    if (at === 'offer' || at === 'approve' || at === 'sent') return r.offer && r.offer.status === 'signed' ? forward(r) : setPop('letter');
    const q = atsSeq(r), to = q.slice(q.indexOf(at)).find(k => atsColumn(k) > atsColumn(at));
    if (to) move(r, to);
  };

  const reject = (r, outcome, tell) => {
    const was = atsIsRejected(r);
    update(r.id, { outcome, ...(was ? {} : { rejected: true, rejectedAt: Date.now(), rejectedFrom: r.stage }), ...(tell ? { _tellThem: true } : {}) });
    if (!was) setSel(null);
  };
  const removeOne = async (r) => {
    saves.current++;
    try { await pdApi('/api/applicants', { method: 'POST', body: { action: 'delete', id: r.id } }); setSel(null); setList(cur => (cur || []).filter(a => a.id !== r.id)); if (flash) flash(r.name + ' was deleted'); }
    catch (e) { if (flash) flash('Not deleted: ' + ((e && e.message) || 'error')); }
    finally { saves.current++; }
  };
  /* switching the second round off while they are waiting on it moves them on to the offer */
  const setSecond = (r, on) => {
    const next = { ...r, second: on };
    return !on && /^wi_/.test(atsAt(r)) ? move(next, 'offer') : commitOne(next);
  };
  /* the Test mark and what goes with it are done by the server */
  const testAction = async (body) => {
    try { const d = await post(body); if (d.applicant) put({ ...d.applicant }); }
    catch (e) { if (flash) flash('Couldn’t save to the server (' + ((e && e.message) || 'error') + ')'); }
  };
  const who = () => me.first + ' ' + ((me.last || '')[0] || '') + '.';
  const submitOffer = async (r, offer) => {
    setPop(null);
    const next = { ...r, at: 'approve', stage: 'offer', offer: { ...offer, status: 'pending_approval', submittedAt: Date.now(), submittedBy: who() } };
    put(next);
    try {
      const data = await post({ ...next, _offerAction: 'submit' });
      if (data.applicant) put(data.applicant);
      const n = data.notify;
      if (flash) flash(n && (n.redirected || n.recorded) ? 'Sent to ' + offerApprover().name + ' for approval · Test mode' : 'Sent to ' + offerApprover().name + ' for approval');
    } catch (e) { put(r); if (flash) flash('Couldn’t send it for approval (' + ((e && e.message) || 'error') + ')'); }
  };
  // Also "resend": approving an offer that is already out mints a fresh link and sends it again.
  const approveOffer = async (r, offer, resend) => {
    setPop(null);
    const next = { ...r, at: 'sent', stage: 'offer', offer: { ...offer, status: 'sent', approvedAt: Date.now(), approvedBy: me.name, sentAt: Date.now(), sentBy: me.name } };
    put(next);
    try {
      const data = await post({ ...next, _offerAction: 'approve', ...(resend ? { _resend: true } : {}) });
      const em = data.emailResult, tx = data.textResult;
      const emailNote = em && em.redirected ? ' Email: redirected.' : em && em.recorded ? ' Email: recorded.' : em && em.sent ? ' Emailed to the candidate.'
        : em && em.reason === 'not configured' ? ' Candidate email not sent — email sending isn’t set up yet.'
        : em && em.reason === 'applicant has no email on file' ? ' Candidate email not sent — no email address on file for them.'
        : em ? ' Candidate email failed to send (' + em.reason + ').' : '';
      const textNote = tx && tx.redirected ? ' Text: redirected.' : tx && tx.recorded ? ' Text: recorded.' : tx && tx.sent ? ' Texted to them as well.'
        : tx && tx.reason === 'no mobile number on file' ? ' No text sent — no mobile number on file for them.'
        : tx && tx.reason === 'not signed up for texts' ? ' No text sent — they haven’t signed up for texts.' : '';
      if (flash) flash('Offer approved.' + emailNote + textNote);
      if (data.applicant) put(data.applicant);
    } catch (e) { put(r); if (flash) flash('Couldn’t send the offer (' + ((e && e.message) || 'error') + ')'); }
  };
  const signOffer = (r, signature) => {
    setPop(null);
    move(r, 'signed', { offer: { ...r.offer, status: 'signed', signedAt: Date.now(), signature }, hiredAt: Date.now() });   // the server creates the employee
    if (flash) flash('Offer signed — onboarding started');
  };
  // the hours go to HR and Accounting; the row and the toast change only after the server confirms
  const sendWIHours = async (id, extra) => {
    const r = find(id); if (!r) return;
    const next = { ...r, workingInterview: { ...(r.workingInterview || {}), ...extra, status: 'sent', sentAt: Date.now() } };
    forward(next);
  };
  const postFeedback = (r, round, rating, comment, answers) => {
    const now = Date.now();
    const entry = { byId: me.id, by: who(), role: me.jobTitle, round, rating, comment, ...(answers && Object.values(answers).some(x => String(x || '').trim()) ? { answers } : {}), postedAt: now, at: atsFmt(new Date().toISOString().slice(0, 10)) };
    const arr = (r.feedback || []).slice();
    const i = arr.map(f => f.byId === me.id && (f.round || 'ip') === round).lastIndexOf(true);
    if (i >= 0 && now - (arr[i].postedAt || 0) < 24 * 60 * 60 * 1000) arr[i] = entry; else arr.push(entry);   // a day to correct it, then it stands
    const people = atsInterviewers(r, round).map(em => (atsByEmail(em) || {}).id), inAll = people.length > 0 && people.every(id => arr.some(f => f.byId === id && (f.round || 'ip') === round));
    if (inAll && atsAt(r) === round + '_f') forward(r, { feedback: arr }); else update(r.id, { feedback: arr });
  };
  const addApplicant = async (drafts) => {
    const today = new Date().toISOString().slice(0, 10);
    setAdding(false);
    const built = [];
    for (const f of (Array.isArray(drafts) ? drafts : [drafts])) {
      const name = (f.first + ' ' + f.last).trim();
      const id = f.id || ('ap' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      let resumes = [];
      if (f._file) {
        try { resumes = [await uploadResume(f._file, id)]; }
        catch (e) { if (flash) flash('Résumé PDF didn’t upload for ' + (name || 'applicant') + ' (' + ((e && e.message) || 'error') + ')'); }
      }
      built.push({
        id, first: f.first, last: f.last, name, address: f.address || '',
        role: f.role, dept: f.dept, office: f.office, source: f.source, ...(f.source === 'Referral' && f.referredBy ? { referredBy: f.referredBy, referredByName: (atsStaff().find(s => s.id === f.referredBy) || {}).name } : {}), email: f.email, phone: f.phone,
        years: f.years ? parseInt(f.years, 10) || undefined : undefined, provider: !!f.provider,
        resume: (f.resumeText || '').replace(/\s+/g, ' ').trim().slice(0, 240), resumeText: f.resumeText || '', resumes,
        stage: 'applied', at: 'review', atSince: Date.now(), rating: 0, applied: today, feedback: [], notes: [],
        // who asked for this hire — kept apart from updatedBy so the offer step can always copy the right manager
        requestedByEmail: (me.workEmail || '').toLowerCase(), requestedByName: who(),
      });
    }
    setList(cur => [...built, ...(cur || [])]);
    if (built[0]) setSel(built[0].id);
    built.forEach(rec => post(rec).catch(e => {
      if (e && e.body && e.body.rejectedBefore) { setList(cur => (cur || []).filter(a => a.id !== rec.id)); if (flash) flash(e.message); return; }
      if (flash) flash('Couldn’t save to the server (' + ((e && e.message) || 'error') + ')');
    }));
  };

  if (list === null) return <div className="fade-in" style={{ display: 'grid', placeItems: 'center', minHeight: '40vh', color: 'var(--ink-3)' }}><span className="spin" style={{ width: 22, height: 22, border: '2px solid var(--line)', borderTopColor: 'var(--accent)', borderRadius: '50%', display: 'block' }} /></div>;

  const mineToo = (a) => [a.requestedByEmail, ...['ip', 'vi'].flatMap(k => atsInterviewers(a, k)), ...((a.workingInterview || {}).interviewers || [])].some(e => String(e || '').toLowerCase() === (me.workEmail || '').toLowerCase());
  const scoped = access.caps.viewAll ? list : list.filter(a => normLoc(a.office) === me.loc || mineToo(a));
  const term = search.trim().toLowerCase();
  const found = scoped.filter(a => atsFits(a, only, me) && (term ? [a.name, a.role, a.office].join(' ').toLowerCase().includes(term) : true));
  const isHired = (a) => !atsIsRejected(a) && atsAt(a) === 'signed';
  const shown = atsSorted(found.filter(a => !isHired(a) && !atsIsRejected(a)), sort);
  const hired = found.filter(isHired).sort((a, b) => ((b.offer || {}).signedAt || 0) - ((a.offer || {}).signedAt || 0));
  const hiredShown = hiredOpen || !!term;
  const gone = found.filter(atsIsRejected).sort((a, b) => (b.rejectedAt || 0) - (a.rejectedAt || 0));
  const savedFor = gone.filter(a => atsOutcome(a) === 'later'), rejected = gone.filter(a => atsOutcome(a) !== 'later'), savedShown = savedOpen || !!term;
  const rejectedShown = rejectedOpen || !!term;
  const person = scoped.find(a => a.id === sel) || shown[0] || hired[0] || savedFor[0] || rejected[0] || null;
  const round = pop && /^(sched|fb)_/.test(pop) ? pop.split('_')[1] : '';
  const close = () => setPop(null);
  const openPop = (k) => {
    setPop(k);
  };
  const canPay = access.caps.payroll;
  const unread = (a) => [...Object.values(a.interviews || {}), a.workingInterview].some(v => v && v.reply && !v.reply.readAt);
  const listRow = (a) => {
            const col = atsColumn(atsAt(a)), w = atsWaiting(a), d = atsDays(a), done = isHired(a) || atsIsRejected(a);
            return (
              <button type="button" key={a.id} className={'ats-gr ats-li' + (person && a.id === person.id ? ' on' : '')} onClick={() => setSel(a.id)}>
                <span className="ats-who"><b>{a.name}{a.test && <em className="ats-chip warn">Test</em>}</b><i>{[a.role, a.office].filter(Boolean).join(' · ')}</i></span>
                {[0, 1, 2, 3, 4, 5].map(k => <span key={k} className={'ats-st' + (k === 0 ? ' first' : '') + (k === 5 ? ' last' : '') + (k < col ? ' past' : k === col ? ' cur' : '') + (k === 3 && !atsSecond(a) ? ' skip' : '')}><span className="ats-dot" /></span>)}
                <span className="ats-wait"><b>{w[0]}</b><i>{w[1]}</i></span>
                <span className="ats-days">{done ? '' : sort === 'stars' ? (atsStars(a) ? <span className="ats-lv" aria-label={atsStars(a).toFixed(1) + ' of 5 stars'}>{atsStars(a).toFixed(1)}<Icon name="star" /></span> : '—') : !d ? 'Today' : done ? '' : d ? d + (d === 1 ? ' day' : ' days') : 'Today'}</span>
              </button>
            );
  };

  return (
    <div className={'fade-in ats-pg pd-plain' + (tab === 'Metrics' ? ' mx' : '')} ref={page}>
      <div className="ats-hd">
        <h1 className="ats-tabs">{['Applicants', 'Metrics'].map(t => <button key={t} type="button" data-t={t} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>{t}</button>)}</h1>
        {tab === 'Metrics' ? <MetricsFilters f={mf} setF={setMf} list={list} /> : <>
        <AtsFilter value={only} list={scoped} onChange={f => { setOnly(f); if (person && !atsFits(person, f, me)) setSel(null); else if (person) setSel(person.id); }} />
        <AtsSort value={sort} onChange={v => { if (person) setSel(person.id); setSort(v); }} />
        <input className="ats-fld" placeholder="Search" aria-label="Search" value={search} onChange={e => setSearch(e.target.value)} />
        <button type="button" className="btn btn-primary ats-sm" onClick={() => setAdding(true)}>Add</button></>}
      </div>
      {tab === 'Metrics' ? <Metrics f={mf} list={scoped} onOpen={(id) => { setSearch(''); setSel(id); setTab('Applicants'); }} /> : <>
      <div className="card ats-box ats-list">
        <div className="ats-grid" ref={listRef}>
          <div className="ats-gr ats-cols"><span>Person</span><span>New</span><span>Screening</span><span>First</span><span>Second</span><span>Sent</span><span>Signed</span><span>Waiting</span><span>{sort === 'stars' ? 'Stars' : 'Days'}</span></div>
          {shown.map(listRow)}
          {!shown.length && <div className="ats-none">No applicants</div>}
          <button type="button" className="ats-gr ats-hired" aria-expanded={hiredShown} onClick={() => setHiredOpen(o => !o)}>
            <span><Icon name="chevron" style={{ width: 14, height: 14, transform: hiredShown ? 'rotate(90deg)' : 'none' }} />Hired · {hired.length}</span>
          </button>
          {hiredShown && hired.map(listRow)}
          {savedFor.length > 0 && <button type="button" className="ats-gr ats-hired" aria-expanded={savedShown} onClick={() => setSavedOpen(o => !o)}>
            <span><Icon name="chevron" style={{ width: 14, height: 14, transform: savedShown ? 'rotate(90deg)' : 'none' }} />Saved for Future · {savedFor.length}</span>
          </button>}
          {savedShown && savedFor.map(listRow)}
          <button type="button" className="ats-gr ats-hired" aria-expanded={rejectedShown} onClick={() => setRejectedOpen(o => !o)}>
            <span><Icon name="chevron" style={{ width: 14, height: 14, transform: rejectedShown ? 'rotate(90deg)' : 'none' }} />Rejected · {rejected.length}</span>
          </button>
          {rejectedShown && rejected.map(listRow)}
        </div>
      </div>
      {person ? <AtsPerson a={person} approver={isOfferApprover(me)} needed={only.mine && atsMine(person, me)} onPop={openPop} onBack={() => atsAt(person) === 'signed' ? testAction({ action: 'testBack', id: person.id }) : back(person)} onAdvance={() => advance(person)} onReject={() => setPop('reject')}
        admin={!!(access.flags && access.flags.isAdmin)} onTest={(on) => testAction({ action: 'setTest', id: person.id, on })} onReset={() => setPop('surereset')} onOutbox={() => { if (unread(person)) post({ action: 'replyRead', id: person.id }).catch(() => {}); onOpenOutbox(person); }}
        onSecond={() => setSecond(person, !atsSecond(person))}
        onReopen={() => { const { screening, interviews, workingInterview, ...r } = person; commitOne({ ...r, feedback: [], before: { ...(r.before || {}), ...(screening ? { screening } : {}), ...(interviews ? { interviews } : {}), ...(workingInterview ? { workingInterview } : {}), ...((r.feedback || []).length ? { feedback: r.feedback } : {}) }, offer: offerAsDraft(person.offer), rejected: false, rejectedAt: null, rejectedFrom: null, stage: 'applied', at: 'review', _offerAction: 'reopen' }); }} />
        : <div className="card ats-box ats-one" />}</>}

      {adding && <AddApplicant offices={offices} onSave={addApplicant} onClose={() => setAdding(false)} flash={flash} onOpen={(id) => scoped.some(a => a.id === id) ? () => { setAdding(false); setSearch(''); setOnly(ATS_NO_FILTER); setSavedOpen(true); setSel(id); } : null} />}
      {person && pop === 'surereset' && <AtsSure title="Are you sure?" yes="Reset" onClose={close} onYes={() => { close(); testAction({ action: 'resetTest', id: person.id }); }} />}
      {person && pop === 'edit' && <AtsDetails a={person} offices={offices} onClose={close} onSave={(f) => { close(); update(person.id, f); }} onDelete={access.caps.deleteApplicants && !isHired(person) && !person.employeeId ? () => setPop('suredelete') : null} />}
      {person && pop === 'suredelete' && <AtsSure title={`Delete ${person.name}?`} yes="Delete" onClose={close} onYes={() => { close(); removeOne(person); }}>Their record and files are erased for good{atsIsRejected(person) ? ', and they can be added again' : ''}.</AtsSure>}
      {person && pop === 'reject' && <AtsReject key={person.id} a={person} onClose={close} onSave={(outcome, tell) => { close(); reject(person, outcome, tell); }} />}
      {person && pop === 'resume' && <AtsResume a={person} onClose={close} onAdvance={() => { close(); forward(person); }} onReject={() => setPop('reject')} />}
      <AtsStarts list={scoped} person={person} onStart={(theirs) => { setStarted(n => n + 1); const r = theirs && find(person.id); if (r && !pop && !adding && atsAt(r) === 'vi_f' && atsMine(r, me)) setPop('fb_vi'); }} />
      {person && pop === 'reach' && <AtsReach key={person.id} a={person} me={me} post={post} onClose={close}
        onSent={(next) => { close(); if (next) put(next); }}
        onConnected={(screening) => { const r = find(person.id); if (r) commitOne({ ...r, screening: { ...(r.screening || {}), ...screening } }); setPop('back'); }} />}
      {person && pop === 'back' && <AtsBack key={person.id} a={person} onClose={close}
        onNote={(note) => { const r = find(person.id); if (r) commitOne({ ...r, screening: { ...(r.screening || {}), note, notedBy: who(), notedAt: Date.now() } }); }}
        onAdvance={(note, changed) => { close(); const r = find(person.id); if (r) forward(r, changed ? { screening: { ...(r.screening || {}), note, notedBy: who(), notedAt: Date.now() } } : {}); }} />}
      {person && /^sched_/.test(pop || '') && <AtsSchedule a={person} round={round} onClose={close} onSend={({ kind, day, time, interviewers }) => {
        close();
        if (kind === 'wi') return forward(person, { workingInterview: { ...(person.workingInterview || {}), status: 'scheduled', date: day, time, interviewers, sentAt: Date.now() } });
        move({ ...person, firstKind: kind, interviews: { ...(person.interviews || {}), [kind]: { day, time, interviewers, sentAt: Date.now() } } }, kind + '_f');
      }} />}
      {person && pop === 'hours' && <AtsHours a={person} canPay={canPay} onClose={close} onSave={(extra) => { close(); sendWIHours(person.id, extra); }} />}
      {person && /^fb_/.test(pop || '') && <AtsFeedback a={person} round={round} me={me} onClose={close} onPost={(rating, comment, answers) => { close(); postFeedback(person, round, rating, comment, answers); }} />}
      {person && /^excl_/.test(pop || '') && <ExclusionList excl={person.exclusion} list={pop.slice(5)} a={person} canReview={isOfferApprover(me) || !!(access.flags && (access.flags.isAdmin || access.flags.isHR))} onClose={close} flash={flash}
        onReview={(note) => post({ action: 'exclReviewed', id: person.id, list: pop.slice(5), note }).then(d => { put(d.applicant); close(); })} />}
      {person && pop === 'letter' && <OfferLetter a={person} me={me} canPay={canPay} isApprover={isOfferApprover(me)} onClose={close}
        onSave={(offer) => update(person.id, { offer })}
        onSubmit={(offer) => submitOffer(person, offer)}
        onApprove={(offer, resend) => approveOffer(person, offer, resend)}
        onSendBack={(offer) => { close(); move(person, 'offer', { offer: { ...offer, status: 'draft' }, _offerAction: 'sendBack' }); }}
        onSign={(signature) => signOffer(person, signature)}
        onDecline={(reason, note) => { close(); commitOne({ ...person, offer: { ...person.offer, status: 'declined', declineReason: reason, declineNote: note, declinedAt: Date.now(), declinedBy: me.name }, _offerAction: 'declined' }); }}
        onRevise={() => { close(); move(person, 'offer', { offer: { ...offerAsDraft(person.offer) } }); }} />}
    </div>
  );
}

