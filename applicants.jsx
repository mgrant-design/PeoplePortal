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
  { id: 'offer',     label: 'Offer Pending Approval', badge: 'badge-warn' },
  { id: 'hired',     label: 'Offer Sent', badge: 'badge-ok' },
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
function offerApprover() {
  const raw = (window.HR && window.HR.approvers && window.HR.approvers.offer) || [];
  const emails = [...new Set((Array.isArray(raw) ? raw : [raw]).map(x => String(x || '').trim().toLowerCase()).filter(Boolean))];
  const names = emails.map(em => { const e = typeof findByEmail === 'function' ? findByEmail(em) : null; return e ? e.name : ''; }).filter(Boolean);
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
    <ModalShell onClose={onClose} width={520}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 'var(--pad)', borderBottom: '1px solid var(--line-soft)' }}>
        <h2 style={{ fontSize: 18 }}>Attach a document</h2>
        <button className="btn btn-quiet" style={{ padding: 8 }} onClick={onClose}><Icon name="x" /></button>
      </div>
      <div style={{ padding: 'var(--pad)' }}>
        <label style={{ display: 'block', cursor: 'pointer' }}>
          <input type="file" accept=".pdf,.doc,.docx,.txt,.png,.jpg" onChange={onFile} style={{ display: 'none' }} />
          <div style={{ border: '1.5px dashed var(--line)', borderRadius: 'var(--r-md)', padding: '26px 18px', textAlign: 'center', background: 'var(--surface-2)' }}>
            <Icon name="upload" style={{ width: 24, height: 24, color: 'var(--accent)', margin: '0 auto 8px', display: 'block' }} />
            <div style={{ fontWeight: 600, fontSize: 14 }}>Drop a file or choose from this device</div>
            <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 3 }}>{state || 'PDF, Word, or image'}</div>
          </div>
        </label>
      </div>
    </ModalShell>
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
    <div className="fade-in" onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'oklch(0.2 0.03 250 / 0.45)', display: 'grid', placeItems: 'start center', overflowY: 'auto', padding: '4vh 16px' }}>
      <div onClick={e => e.stopPropagation()} className="card" style={{ width: `min(${width}px, 96vw)`, maxHeight: '92vh', overflowY: 'auto', padding: 0, boxShadow: 'var(--shadow-lg)' }}>
        {children}
      </div>
    </div>
  ), document.body);
}

/* ------- Add / Import applicant ------- */
const blankDraft = (offices) => ({ _id: 'd' + Math.random().toString(36).slice(2, 8), id: 'ap' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), _file: null, first: '', last: '', role: '', dept: 'Front Desk', office: offices[0] || 'Manorville', source: 'Indeed', email: '', phone: '', address: '', years: '', provider: false, resumeText: '', fileName: '', parsing: false, parsed: false, noText: false });
const draftReady = (d) => d.first.trim() && d.last.trim() && d.email.trim() && d.role.trim();

function DraftCard({ d, offices, onChange, onRemove }) {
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
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <AF label="First name" req><input value={d.first} onChange={e => set('first', e.target.value)} style={atsFld} /></AF>
          <AF label="Last name" req><input value={d.last} onChange={e => set('last', e.target.value)} style={atsFld} /></AF>
          <AF label="Email" req><input value={d.email} onChange={e => set('email', e.target.value)} style={atsFld} /></AF>
          <AF label="Cell phone"><input value={d.phone} onChange={e => set('phone', e.target.value)} style={atsFld} /></AF>
        </div>
        <div style={{ marginTop: 12 }}><AF label="Address"><input value={d.address} onChange={e => set('address', e.target.value)} style={atsFld} /></AF></div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
          <AF label="Job Title" req><input list="ats-titles" value={d.role} onChange={e => set('role', e.target.value)} style={atsFld} /></AF>
          <AF label="Department"><select value={d.dept} onChange={e => set('dept', e.target.value)} style={{ ...atsFld, appearance: 'auto' }}>{atsDepts().map(x => <option key={x}>{x}</option>)}</select></AF>
          <AF label="Office"><select value={d.office} onChange={e => set('office', e.target.value)} style={{ ...atsFld, appearance: 'auto' }}>{offices.map(o => <option key={o}>{o}</option>)}</select></AF>
          <AF label="Source"><select value={d.source} onChange={e => set('source', e.target.value)} style={{ ...atsFld, appearance: 'auto' }}>{ATS_SOURCES.map(s => <option key={s}>{s}</option>)}</select></AF>
        </div>
        <datalist id="ats-titles">{atsTitles().map(t => <option key={t} value={t} />)}</datalist>
        {atsInDirectory(d) && <div className="ats-mt">{atsInDirectory(d)}</div>}
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, cursor: 'pointer', fontSize: 13.5, fontWeight: 600 }}>
          <input type="checkbox" checked={d.provider} onChange={e => set('provider', e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} /> Clinical provider (needs NPI / license)
        </label>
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

function AddApplicant({ offices, onSave, onClose, flash }) {
  const [drafts, setDrafts] = useState([]);
  const [drag, setDrag] = useState(false);
  const [manual, setManual] = useState(false);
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

  return (
    <ModalShell onClose={onClose} width={720}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 'var(--pad)', borderBottom: '1px solid var(--line-soft)' }}>
        <div>
          <h2 style={{ fontSize: 19 }}>Add applicants</h2>
        </div>
        <button className="btn btn-quiet" style={{ padding: 8 }} onClick={onClose}><Icon name="x" /></button>
      </div>
      <div style={{ padding: 'var(--pad)' }}>
        {!manual && (
          <label onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop} style={{ display: 'block', cursor: 'pointer', marginBottom: drafts.length ? 16 : 0 }}>
            <input type="file" accept=".pdf" multiple onChange={onFile} style={{ display: 'none' }} />
            <div style={{ border: `1.5px dashed ${drag ? 'var(--accent)' : 'var(--line)'}`, borderRadius: 'var(--r-md)', padding: '26px 18px', textAlign: 'center', background: drag ? 'var(--accent-soft)' : 'var(--surface-2)', transition: '.15s' }}>
              <Icon name="upload" style={{ width: 26, height: 26, color: 'var(--accent)', margin: '0 auto 10px', display: 'block' }} />
              <div style={{ fontWeight: 600, fontSize: 14.5 }}>Drop résumé PDFs here to build the pool</div>
            </div>
          </label>
        )}

        {drafts.length > 0 && (
          <>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-2)', margin: '4px 0 10px' }}>{drafts.length} applicant{drafts.length === 1 ? '' : 's'} to review{parsingCount ? ` · parsing ${parsingCount}…` : ''}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {drafts.map(d => <DraftCard key={d._id} d={d} offices={offices} onChange={update} onRemove={remove} />)}
            </div>
          </>
        )}
        <button className="btn btn-ghost" style={{ marginTop: 14 }} onClick={addManual}><Icon name="plus" /> Add manually</button>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: 'var(--pad)', borderTop: '1px solid var(--line-soft)' }}>
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={!ready} onClick={() => onSave(drafts)}><Icon name="plus" /> Add {drafts.length > 1 ? drafts.length + ' applicants' : 'applicant'}</button>
      </div>
    </ModalShell>
  );
}

/* ------- where each person is ------- */
/* `at` is the piece of work the applicant is waiting on. Everyone has a screening call, then a
   first round (virtual or in person, `firstKind`), then a second round on site with the manager,
   which is on unless it is switched off for this person (`second`). `stage` follows `at`, for
   the server and the other screens that read it. */
const ATS_ROUNDS = { ip: 'First Round', vi: 'First Round', wi: 'Second Round' };
const ATS_ROUND_KEYS = { ip: ['ip_s', 'ip_f'], vi: ['vi_s', 'vi_f'], wi: ['wi_s', 'wi_h'] };
const ATS_KINDS = { ip: 'In Person', vi: 'Virtual' };
function atsKind(a) {
  if (ATS_KINDS[a.firstKind]) return a.firstKind;
  const had = a.interviews || {};
  if (had.ip) return 'ip';
  if (had.vi) return 'vi';
  return atsRemote(a) ? 'vi' : 'ip';
}
const atsSecond = (a) => a.second !== false;
const atsRounds = (a) => atsSecond(a) ? [atsKind(a), 'wi'] : [atsKind(a)];
function atsSeq(a) {
  let q = ['review', 'call', 'note'];
  atsRounds(a).forEach(r => { q = q.concat(ATS_ROUND_KEYS[r]); });
  return q.concat(['offer', 'approve', 'sent', 'signed']);
}
function atsAt(a) {
  const at = String(a.at || '').replace(/^(ip|vi)_/, atsKind(a) + '_');
  if (at && atsSeq(a).includes(at)) return at;
  const st = a.offer && a.offer.status;
  if (st === 'signed' || a.stage === 'hired') return 'signed';
  if (st === 'sent' || st === 'declined') return 'sent';
  if (a.stage === 'offer') return st === 'pending_approval' ? 'approve' : 'offer';
  if (a.stage === 'working') return a.workingInterview ? 'wi_h' : 'wi_s';
  if (a.stage === 'interview') return 'ip_f';
  return a.stage === 'screening' ? 'call' : 'review';
}
const atsStageOf = (at) => at === 'review' ? 'applied' : at === 'call' || at === 'note' ? 'screening' : /^(ip|vi)_/.test(at) ? 'interview' : /^wi_/.test(at) ? 'working' : at === 'signed' ? 'hired' : 'offer';
const atsColumn = (at) => at === 'review' ? 0 : at === 'call' || at === 'note' ? 1 : /^(ip|vi)_/.test(at) ? 2 : /^wi_/.test(at) ? 3 : at === 'offer' || at === 'approve' ? 4 : 5;
const atsRemote = (a) => String(a.office || '').toLowerCase() === 'remote';
const atsIsRejected = (a) => !!a.rejected || a.stage === 'rejected';
const atsFeedbackFor = (a, r) => (a.feedback || []).filter(f => (f.round || 'ip') === r);
const atsInterviewers = (a, r) => (((a.interviews || {})[r] || {}).interviewers || []);
/* is the work at this step finished, so Advance needs no question */
function atsDone(a, at) {
  if (at === 'review') return true;
  if (at === 'call') return !!(a.screening && a.screening.connectedAt);
  if (at === 'wi_h') return !!(a.workingInterview && a.workingInterview.status === 'sent');
  const m = /^(ip|vi)_f$/.exec(at);
  if (m) { const n = atsInterviewers(a, m[1]).length; return n > 0 && atsFeedbackFor(a, m[1]).length >= n; }
  return false;
}
/* people who manage someone, or are titled as a manager; `keep` stays listed whatever they are */
function atsManagers(keep) {
  const email = (v) => String(v || '').toLowerCase();
  const leads = new Set((window.EMPLOYEES || []).map(e => email(e.managerEmail)).filter(Boolean));
  return (window.EMPLOYEES || []).filter(e => e.workEmail && String(e.status || '').toLowerCase() !== 'terminated'
    && (leads.has(email(e.workEmail)) || /manager/i.test(e.jobTitle || '') || email(e.workEmail) === email(keep)))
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
const atsPersonName = (email) => { const e = typeof findByEmail === 'function' ? findByEmail(email) : null; return e ? e.name : email; };
/* someone being added who is already in the directory */
function atsInDirectory(d) {
  const name = (d.first + ' ' + d.last).trim().toLowerCase(), email = String(d.email || '').trim().toLowerCase();
  if (!name && !email) return '';
  const e = (window.EMPLOYEES || []).find(x => (email && [x.email, x.personalEmail, x.workEmail].some(v => String(v || '').toLowerCase() === email)) || (name && String(x.name || '').toLowerCase() === name));
  return e ? ['In Directory', e.name, e.jobTitle || e.role, e.loc || e.location, e.status].filter(Boolean).join(' · ') : '';
}
const atsStamp = (ms) => atsFmt(atsDay(ms));
function atsDays(a) {
  const from = a.atSince || Date.parse(a.updatedAt || a.applied || '') || Date.now();
  return Math.max(0, Math.floor((Date.now() - from) / 864e5));
}
/* what the list says they are waiting for, and on whom */
function atsWaiting(a) {
  const at = atsAt(a), by = a.requestedByName || '—', m = /^(ip|vi)_f$/.exec(at);
  if (atsIsRejected(a)) return ['Rejected', a.rejectedAt ? atsStamp(a.rejectedAt) : ''];
  if (at === 'review') return ['Résumé', by];
  if (at === 'call') return [atsRemote(a) ? 'Email' : 'Call', by];
  if (at === 'note') { const s = a.screening || {}; return !atsRemote(a) || !s.emailedAt || s.note ? ['Note', by] : ['Reply', s.reply ? by : a.name]; }
  if (/_s$/.test(at)) return ['Schedule', by];
  if (m) { const n = atsInterviewers(a, m[1]).length; return ['Feedback', n ? n + (n === 1 ? ' interviewer' : ' interviewers') : by]; }
  if (at === 'wi_h') return ['Hours', by];
  if (at === 'offer') return ['Offer', by];
  if (at === 'approve') return ['Approval', offerApprover().name];
  if (at === 'sent') return a.offer && a.offer.status === 'declined' ? ['Declined', a.name] : ['Signature', a.name];
  return ['Signed', atsStamp(a.offer && a.offer.signedAt)];
}

/* ------- pop-ups ------- */
function AtsPop({ title, onClose, footer, narrow, children }) {
  return ReactDOM.createPortal((
    <div className="ats-ov" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" className={'card ats-pop' + (narrow ? ' narrow' : '')}>
        <div className="ats-ph"><span>{title}</span><button type="button" className="btn btn-ghost ats-sm" onClick={onClose}>Close</button></div>
        {children && <div className="ats-pb">{children}</div>}
        {footer && <div className="ats-pf">{footer}</div>}
      </div>
    </div>
  ), document.body);
}
const AtsBtn = ({ main, onClick, children }) => <button type="button" className={'btn ats-sm ' + (main ? 'btn-primary' : 'btn-ghost')} onClick={onClick}>{children}</button>;
const AtsField = ({ label, wide, children }) => <label className={wide ? 'w' : ''}><span>{label}</span>{children}</label>;

function AtsSure({ title, yes, onYes, onClose }) {
  return <AtsPop narrow title={title} onClose={onClose} footer={<><AtsBtn onClick={onClose}>Cancel</AtsBtn><AtsBtn main onClick={onYes}>{yes}</AtsBtn></>} />;
}

function AtsDetails({ a, offices, onSave, onClose }) {
  const parts = String(a.name || '').trim().split(' ');
  const [f, setF] = useState({ first: a.first || parts[0] || '', last: a.last || parts.slice(1).join(' '), role: a.role || '', dept: a.dept || '', office: a.office || offices[0] || '', phone: a.phone || '', email: a.email || '', address: a.address || '', provider: !!a.provider });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }));
  const pick = (k, list) => <select className="ats-fld" value={f[k]} onChange={set(k)}>{[...new Set([f[k], ...list])].map(x => <option key={x} value={x}>{x}</option>)}</select>;
  const save = () => { if (!f.first.trim() || !f.role.trim()) return setErr('First name and job title are needed'); onSave({ ...f, name: (f.first + ' ' + f.last).trim() }); };
  return (
    <AtsPop title={'Details · ' + a.name} onClose={onClose} footer={<><AtsBtn onClick={onClose}>Cancel</AtsBtn><AtsBtn main onClick={save}>Save</AtsBtn></>}>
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

function AtsResume({ a, onClose }) {
  const files = a.resumes || [];
  return (
    <AtsPop title={'Résumé · ' + a.name} onClose={onClose} footer={files.length ? files.map((f, i) => <a key={i} className="btn btn-ghost ats-sm" href={f.url} target="_blank" rel="noreferrer">{f.name || 'Open File'}</a>) : null}>
      <div className="ats-pre">{a.resumeText || a.resume || 'No résumé on file'}</div>
    </AtsPop>
  );
}

/* Riley rings you, speaks to the applicant, and connects you */
function AtsCall({ a, me, onConnected, onClose }) {
  const [number, setNumber] = useState(me.mobile || me.phone || '');
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const begin = () => {
    if (busy) return;
    setBusy(true); setError('');
    pdApi('/api/applicants', { method: 'POST', body: { action: 'screeningCall', id: a.id, number } })
      .then(r => { setStep('you'); onConnected(r.screening, false); })
      .catch(e => setError(e.message || 'Not placed'))
      .finally(() => setBusy(false));
  };
  useEffect(() => {
    if (!step || ['connected', 'cant', 'noanswer', 'ended'].includes(step)) return;
    const t = setInterval(() => pdApi('/api/applicants?call=' + encodeURIComponent(a.id)).then(r => {
      if (r.step) { setStep(r.step); if (r.step === 'connected') onConnected(r.screening, true); }
    }).catch(() => {}), 2000);
    return () => clearInterval(t);
  }, [step]);
  const them = a.name;
  const status = { you: 'Calling you', calling: `Calling ${them}`, answered: 'Call answered; Routing now', connected: 'Calls Connected', cant: `${them} can’t talk right now`, noanswer: `${them} didn’t pick up`, ended: 'Call ended' }[step];
  return (
    <AtsPop title={'Screening Call · ' + a.name} onClose={onClose}
      footer={step ? null : <><AtsBtn onClick={onClose}>Cancel</AtsBtn><AtsBtn main onClick={begin}>Begin</AtsBtn></>}>
      {step ? <div className="ats-status" aria-live="polite">{status}</div>
        : <div className="ats-fm"><AtsField label="Your Number" wide><input className="ats-fld" value={number} onChange={e => setNumber(e.target.value)} inputMode="tel" autoComplete="tel" /></AtsField></div>}
      {error && <div role="alert" className="ats-err">{error}</div>}
    </AtsPop>
  );
}

function AtsNote({ a, onSave, onClose }) {
  const [note, setNote] = useState((a.screening && a.screening.note) || '');
  return (
    <AtsPop title={'Screening · ' + a.name} onClose={onClose}
      footer={<><AtsBtn onClick={onClose}>Cancel</AtsBtn><AtsBtn main onClick={() => onSave(note.trim())}>Save</AtsBtn></>}>
      <textarea className="ats-fld" aria-label="Note" placeholder="Note" value={note} onChange={e => setNote(e.target.value)} />
    </AtsPop>
  );
}

function AtsSchedule({ a, round, onSend, onClose }) {
  const second = round === 'wi';
  const [kind, setKind] = useState(second ? 'wi' : round);
  const was = second ? a.workingInterview || {} : (a.interviews || {})[round] || {};
  const [day, setDay] = useState(was.day || was.date || '');
  const [time, setTime] = useState(was.time || '');
  const [who, setWho] = useState(second ? [(was.interviewers || [])[0] || atsAdder(a)] : [0, 1, 2].map(i => (was.interviewers || [])[i] || ''));
  const [err, setErr] = useState('');
  const staff = second ? atsManagers(who[0])
    : (window.EMPLOYEES || []).filter(e => e.workEmail && String(e.status || '').toLowerCase() !== 'terminated' && (atsRemote(a) || normLoc(e.loc) === normLoc(a.office))).sort((x, y) => String(x.name).localeCompare(String(y.name)));
  const send = () => {
    const interviewers = [...new Set(who.filter(Boolean))];
    if (!day || !time) return setErr('A day and a time are needed');
    if (!interviewers.length) return setErr(second ? 'Choose the manager' : 'Choose an interviewer');
    onSend({ kind, day, time, interviewers });
  };
  return (
    <AtsPop title={ATS_ROUNDS[round] + ' · ' + a.name} onClose={onClose} footer={<><AtsBtn onClick={onClose}>Cancel</AtsBtn><AtsBtn main onClick={send}>Send</AtsBtn></>}>
      <div className="ats-fm">
        {!second && <AtsField label="Type" wide><select className="ats-fld" value={kind} onChange={e => setKind(e.target.value)}>{Object.keys(ATS_KINDS).map(k => <option key={k} value={k}>{ATS_KINDS[k]}</option>)}</select></AtsField>}
        <AtsField label="Day"><input type="date" className="ats-fld" value={day} onChange={e => setDay(e.target.value)} /></AtsField>
        <AtsField label="Time"><input type="time" className="ats-fld" value={time} onChange={e => setTime(e.target.value)} /></AtsField>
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
  const wi = a.workingInterview || {};
  const [date, setDate] = useState(wi.date || wi.day || '');
  const [hours, setHours] = useState(wi.hours || '');
  const [rate, setRate] = useState(wi.rate || '');
  const [err, setErr] = useState('');
  const save = () => { if (!date || !(Number(hours) > 0)) return setErr('Enter the day and the hours worked first'); onSave({ date, hours, ...(canPay ? { rate } : {}) }); };
  return (
    <AtsPop title={'Second Round · ' + a.name} onClose={onClose} footer={<><AtsBtn onClick={onClose}>Cancel</AtsBtn><AtsBtn main onClick={save}>Save</AtsBtn></>}>
      <div className="ats-fm">
        <AtsField label="Day"><input type="date" className="ats-fld" value={date} onChange={e => setDate(e.target.value)} /></AtsField>
        <AtsField label="Hours"><input className="ats-fld" inputMode="decimal" value={hours} onChange={e => setHours(e.target.value.replace(/[^0-9.]/g, ''))} /></AtsField>
        {canPay && <AtsField label="Rate"><input className="ats-fld" value={rate} onChange={e => setRate(e.target.value)} /></AtsField>}
      </div>
      {err && <div role="alert" className="ats-err">{err}</div>}
    </AtsPop>
  );
}

function AtsFeedback({ a, round, me, onPost, onClose }) {
  const list = atsFeedbackFor(a, round);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const got = new Set(list.map(f => f.byId));
  const waiting = atsInterviewers(a, round).filter(em => { const e = typeof findByEmail === 'function' ? findByEmail(em) : null; return !e || !got.has(e.id); });
  return (
    <AtsPop title={'Interview Feedback · ' + a.name} onClose={onClose}
      footer={<><AtsBtn onClick={onClose}>Cancel</AtsBtn><AtsBtn main onClick={() => { if (rating || comment.trim()) onPost(rating, comment.trim()); }}>Post</AtsBtn></>}>
      {list.map((f, i) => <div key={i} className="ats-cm"><b><span>{f.by}{f.role ? ' · ' + f.role : ''}</span>{f.rating ? <Stars value={f.rating} /> : null}</b>{f.comment}</div>)}
      {waiting.map(em => <div key={em} className="ats-cm"><b><span>{atsPersonName(em)}</span><i>Not answered</i></b></div>)}
      <div className="ats-mine"><Stars value={rating} onChange={setRating} /><textarea className="ats-fld" aria-label="Your feedback" placeholder="Your feedback" value={comment} onChange={e => setComment(e.target.value)} /></div>
    </AtsPop>
  );
}

/* ------- the offer ------- */
function OfferLetter({ a, canPay, isApprover, onSave, onSubmit, onApprove, onSendBack, onSign, onDecline, onRevise, onClose }) {
  const saved = a.offer || draftOffer(a);
  // only a stored file is an attachment (older drafts carry a file name with nothing behind it)
  const stored = { ...saved, attachments: (saved.attachments || []).filter(f => f.blobPath) };
  const [o, setO] = useState(stored);
  const [sig, setSig] = useState('');
  const [declining, setDeclining] = useState(false);
  const [dReason, setDReason] = useState('');
  const [dNote, setDNote] = useState('');
  const [picker, setPicker] = useState(false);
  const [err, setErr] = useState('');
  const at = atsAt(a);
  const editable = (at === 'offer' || at === 'approve') && o.status !== 'declined' && (isApprover || !['sent', 'signed'].includes(stored.status));
  // the offer can't go out without pay: an amount typed here, or one on file that this person may not see
  const noPay = !o || !(o.pay || o.payOnFile);
  /* changing the start date or the pay makes a new letter: it has to be sent and signed again */
  const set = (k, v) => setO(x => {
    const next = { ...x, [k]: v };
    return (k === 'startDate' || k === 'pay') && ['sent', 'signed'].includes(x.status) ? { ...offerAsDraft(next) } : next;
  });
  const email = (v) => String(v || '').toLowerCase();
  const met = ((a.workingInterview || {}).interviewers || [])[0];   // who they met at the second round
  const managerEmail = o.managerEmail || met || atsAdder(a);
  const managers = atsManagers(managerEmail);
  const go = (fn) => () => {
    if (noPay) return setErr('Add pay to send');
    if (!o.startDate) return setErr('Add a start date to send');
    if (!managerEmail) return setErr('Choose a manager to send');
    fn({ ...o, managerEmail });
  };
  const close = () => { if (editable && JSON.stringify(o) !== JSON.stringify(stored)) onSave(o); onClose(); };
  const approver = offerApprover();
  let footer = null;
  if (editable) footer = <>
    <span className="ats-sp" />
    {at === 'approve' && isApprover && <AtsBtn onClick={() => onSendBack(o)}>Send Back</AtsBtn>}
    {isApprover ? <AtsBtn main onClick={go(onApprove)}>Send</AtsBtn> : at === 'offer' && approver.email ? <AtsBtn main onClick={go(onSubmit)}>Submit</AtsBtn> : null}
  </>;
  else if (at === 'sent' && o.status === 'sent' && isApprover) footer = declining ? <>
    <AtsBtn onClick={() => setDeclining(false)}>Cancel</AtsBtn>
    <AtsBtn main onClick={() => { if (!dReason || (dReason === 'Other' && !dNote.trim())) return setErr('Choose a reason'); onDecline(dReason, dNote.trim()); }}>Save</AtsBtn>
  </> : <>
    <AtsBtn onClick={() => setDeclining(true)}>Declined</AtsBtn>
    <AtsBtn onClick={go(x => onApprove(x, true))}>Resend</AtsBtn>
    <span className="ats-sp" />
    <input className="ats-fld" aria-label="Candidate’s full legal name" placeholder="Full legal name" value={sig} onChange={e => setSig(e.target.value)} />
    <AtsBtn main onClick={() => { if (!sig.trim()) return setErr('Type their name'); onSign(sig.trim()); }}>Sign</AtsBtn>
  </>;
  else if (o.status === 'declined' && isApprover) footer = <AtsBtn main onClick={onRevise}>Revise</AtsBtn>;
  return (
    <AtsPop title={'Offer · ' + a.name} onClose={close} footer={footer}>
      {editable ? (
        <div className="ats-fm">
          <AtsField label="Job Title"><input className="ats-fld" value={o.role || ''} onChange={e => set('role', e.target.value)} /></AtsField>
          <AtsField label="Employment Type"><select className="ats-fld" value={o.employmentType || ''} onChange={e => set('employmentType', e.target.value)}><option value="">—</option><option>Full-time</option><option>Part-time</option><option>Per diem</option></select></AtsField>
          <AtsField label="Manager"><select className="ats-fld" value={managerEmail} onChange={e => set('managerEmail', e.target.value)}><option value="">—</option>{managers.map(m => <option key={m.id} value={email(m.workEmail)}>{m.name}</option>)}</select></AtsField>
          <AtsField label="Start"><input type="date" className="ats-fld" value={o.startDate || ''} onChange={e => set('startDate', e.target.value)} /></AtsField>
          <AtsField label="Arrival"><input className="ats-fld" value={o.arrival || ''} onChange={e => set('arrival', e.target.value)} /></AtsField>
          <AtsField label="Pay Type"><select className="ats-fld" value={o.payType || 'Hourly'} onChange={e => set('payType', e.target.value)}><option>Hourly</option><option>Salary</option></select></AtsField>
          <AtsField label="Pay"><input className="ats-fld" value={o.pay || ''} onChange={e => set('pay', e.target.value)} placeholder={!o.pay && o.payOnFile ? 'On file' : ''} /></AtsField>
          <AtsField label="Job Description" wide><textarea className="ats-fld" value={o.jobDescription || ''} onChange={e => set('jobDescription', e.target.value)} /></AtsField>
          <AtsField label="Additional Details" wide><textarea className="ats-fld" value={o.extra || ''} onChange={e => set('extra', e.target.value)} /></AtsField>
          <div className="w ats-files">
            {(o.attachments || []).map((f, i) => <span key={i} className="ats-chip">{f.name}<button type="button" aria-label={'Remove ' + f.name} onClick={() => set('attachments', o.attachments.filter((_, j) => j !== i))}>×</button></span>)}
            <AtsBtn onClick={() => setPicker(true)}>Attach</AtsBtn>
          </div>
        </div>
      ) : (
        <>
          {o.status === 'declined' && <div className="ats-mt">Declined · {o.declineReason || 'No reason given'}{o.declineNote ? ' · ' + o.declineNote : ''}</div>}
          {o.status === 'signed' && <div className="ats-mt">Signed · {o.signature} · {atsStamp(o.signedAt)}</div>}
          <dl className="ats-dl">
            <dt>Job Title</dt><dd>{o.role}</dd>
            <dt>Start</dt><dd>{atsFmt(o.startDate)}{o.arrival ? ' · ' + o.arrival : ''}</dd>
            {canPay && o.pay && <><dt>Pay</dt><dd>{o.pay}</dd></>}
          </dl>
          <div className="ats-pre">{o.jobDescription}{o.extra ? '\n\n' + o.extra : ''}</div>
        </>
      )}
      {declining && <div className="ats-fm">
        <AtsField label="Reason" wide><select className="ats-fld" value={dReason} onChange={e => setDReason(e.target.value)}><option value="">—</option>{OFFER_DECLINE_REASONS.map(r => <option key={r} value={r}>{r}</option>)}</select></AtsField>
        <AtsField label="Notes" wide><textarea className="ats-fld" value={dNote} onChange={e => setDNote(e.target.value.slice(0, 600))} /></AtsField>
      </div>}
      {err && <div role="alert" className="ats-err">{err}</div>}
      {picker && <AttachPicker ownerId={a.id} onPick={(att) => { set('attachments', [...(o.attachments || []), att]); setPicker(false); }} onClose={() => setPicker(false)} />}
    </AtsPop>
  );
}

/* the screening email, filled in from the server's draft; the portal sends it */
function AtsMail({ a, post, onSent, onClose }) {
  const [f, setF] = useState({ subject: '', message: '' });
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.value }));
  useEffect(() => {
    post({ action: 'screeningDraft', id: a.id }).then(d => setF({ subject: d.subject || '', message: d.message || '' }))
      .catch(e => setErr((e && e.message) || 'No draft'));
  }, []);
  const send = () => {
    if (busy) return;
    if (!a.email) return setErr('No email on file');
    setBusy(true); setErr('');
    post({ action: 'screeningEmail', id: a.id, subject: f.subject, message: f.message })
      .then(d => { if (d.screeningResult && d.screeningResult.sent) return onSent(d.applicant); setBusy(false); setErr('Not sent: ' + ((d.screeningResult || {}).reason || 'unknown')); })
      .catch(e => { setBusy(false); setErr((e && e.message) || 'Not sent'); });
  };
  return (
    <AtsPop title={'Screening Email · ' + a.name} onClose={onClose} footer={<>{err && <span role="alert">{err}</span>}<AtsBtn onClick={onClose}>Cancel</AtsBtn><AtsBtn main onClick={send}>Send</AtsBtn></>}>
      <div className="ats-fm ats-mail">
        <AtsField label="To" wide><input className="ats-fld" value={a.email || ''} readOnly /></AtsField>
        <AtsField label="Subject" wide><input className="ats-fld" value={f.subject} onChange={set('subject')} /></AtsField>
        <AtsField label="Message" wide><textarea className="ats-fld" rows={9} value={f.message} onChange={set('message')} /></AtsField>
      </div>
    </AtsPop>
  );
}

/* ------- the person: one row per stage ------- */
function atsRows(a) {
  const at = atsAt(a), q = atsSeq(a), ix = q.indexOf(at), by = a.requestedByName || '—';
  const remote = atsRemote(a), o = a.offer || {}, s = a.screening || {}, told = a.told || {}, wi = a.workingInterview || {};
  const rows = [];
  const add = (name, keys, cur, done) => {
    const last = keys[keys.length - 1], on = keys.includes(at), state = on ? 'cur' : ix > q.indexOf(last) ? 'done' : 'later';
    rows.push({ key: name, name, state, ...(on ? cur() : state === 'done' ? done() : {}) });
  };
  add('New Applicant', ['review'],
    () => ({ text: [by, a.source, atsFmt(a.applied)].filter(Boolean).join(' · '), pop: 'resume', button: ['Review', 'resume'] }),
    () => ({ chip: ['Reviewed', 'ok'], text: [by, atsFmt(a.applied)].filter(Boolean).join(' · '), pop: 'resume' }));
  const reached = remote ? s.emailedAt : s.placedAt;
  const called = [s.by || by, reached ? atsStamp(reached) : ''].filter(Boolean).join(' · ');
  const reply = s.reply ? 'Replied ' + atsStamp(s.reply.at) : '';
  add(remote ? 'Screening Email' : 'Screening Call', ['call', 'note'],
    () => at === 'call'
      ? { text: [by, remote ? a.email : a.phone].filter(Boolean).join(' · '), button: [remote ? 'Email' : 'Call', remote ? 'email' : 'call'] }
      : { chip: [s.note ? 'Noted' : remote ? (s.emailedAt ? (s.test ? 'Sent · Test' : 'Sent') : 'Not Sent') : s.connectedAt ? 'Called' : 'No Note', s.note || s.connectedAt || s.emailedAt ? 'ok' : ''], text: called, reply, pop: 'note', button: ['Note', 'note'] },
    () => ({ chip: [!remote ? 'Called' : s.reply ? 'Answered' : s.emailedAt ? 'Sent' : 'Done', 'ok'], text: called || by, reply, pop: 'note' }));
  const kind = atsKind(a), iv = (a.interviews || {})[kind] || {}, got = atsFeedbackFor(a, kind), n = atsInterviewers(a, kind).length;
  const when = [ATS_KINDS[kind], iv.day ? atsFmt(iv.day) : '', iv.time].filter(Boolean).join(' · ');
  const avg = got.filter(f => f.rating);
  add(ATS_ROUNDS[kind], ATS_ROUND_KEYS[kind],
    () => /_s$/.test(at) ? { text: by, button: ['Schedule', 'sched_' + kind] }
      : { chip: [n ? `${got.length} of ${n} In` : `${got.length} In`, n && got.length >= n ? 'ok' : ''], text: when, pop: 'fb_' + kind, button: ['Feedback', 'fb_' + kind] },
    () => iv.sentAt || got.length
      ? { chip: [n ? `${got.length} of ${n} In` : 'Done', 'ok'], text: [when, avg.length ? (avg.reduce((t, f) => t + f.rating, 0) / avg.length).toFixed(1) + ' average' : ''].filter(Boolean).join(' · '), pop: 'fb_' + kind }
      : { chip: ['None'] });
  if (!atsSecond(a)) rows.push({ key: ATS_ROUNDS.wi, name: ATS_ROUNDS.wi, state: ix > q.indexOf(kind + '_f') ? 'done' : 'later', off: true, second: true });
  else {
    const met = wi.date || wi.day;
    add(ATS_ROUNDS.wi, ATS_ROUND_KEYS.wi,
      () => at === 'wi_s' ? { text: by, button: ['Schedule', 'sched_wi'] }
        : { chip: wi.status === 'sent' ? ['Hours Sent', 'ok'] : null, text: [...(wi.interviewers || []).map(atsPersonName), atsFmt(met), wi.status === 'sent' ? wi.hours + ' hours' : ''].filter(v => v && v !== '—').join(' · '), button: ['Hours', 'hours'] },
      () => ({ chip: wi.status === 'sent' ? ['Hours Sent', 'ok'] : met ? ['Done'] : ['None'], text: wi.date && wi.hours ? atsFmt(wi.date) + ' · ' + wi.hours + ' hours' : '' }));
    rows[rows.length - 1].second = true;
  }
  const money = o.pay || (o.payOnFile ? 'Pay on file' : '');
  add('Offer Pending Approval', ['offer', 'approve'],
    () => at === 'offer' ? { text: by, pop: 'letter', button: ['Offer', 'letter'] }
      : { text: [offerApprover().name, o.submittedAt ? atsStamp(o.submittedAt) : ''].filter(Boolean).join(' · '), pop: 'letter', button: ['Offer', 'letter'] },
    () => ({ chip: ['Approved', 'ok'], text: [o.approvedBy, atsStamp(o.approvedAt), money].filter(v => v && v !== '—').join(' · '), pop: 'letter' }));
  const signed = () => ({ chip: ['Signed', 'ok'], text: [a.name, atsStamp(o.signedAt)].join(' · '), pop: 'letter', green: true });
  add('Offer Sent', ['sent', 'signed'],
    () => at === 'signed' ? signed()
      : o.status === 'declined' ? { chip: ['Declined', 'warn'], text: [o.declineReason, atsStamp(o.declinedAt)].filter(Boolean).join(' · '), pop: 'letter', button: ['Offer', 'letter'] }
      : { chip: o.testOnly ? ['Sent · Test', 'warn'] : ['Sent', 'ok'], text: [a.name, atsStamp(o.sentAt)].join(' · '), pop: 'letter', button: ['Offer', 'letter'] },
    signed);
  if (told.offer && at === 'approve') rows.forEach(r => { if (r.key === 'Offer Pending Approval') r.text += ' · Test send'; });
  return rows;
}

function AtsPerson({ a, onPop, onBack, onAdvance, onReject, onReopen, onSecond, onMessages, admin, onTest, onReset }) {
  const at = atsAt(a), rejected = atsIsRejected(a);
  const signed = !!(a.offer && a.offer.status === 'signed');
  const initials = String(a.name || '').split(' ').map(x => x[0]).slice(0, 2).join('');
  const rows = atsRows(a);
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
        </div>
        <div className="ats-ctr">
          <div className="ats-ct"><div>{[a.email, a.phone].filter(Boolean).join(' · ')}</div><div>{a.address}</div></div>
          {rejected ? <span className="ats-chip">Rejected</span> : !signed && <AtsBtn onClick={onReject}>Reject</AtsBtn>}
        </div>
      </div>
      <div className="ats-stages">
        {rows.map(r => (
          <div key={r.key} className={'ats-sr ' + r.state + (r.pop ? ' op' : '') + (r.off ? ' off' : '')} onClick={r.pop ? () => onPop(r.pop) : undefined}>
            <div className="ats-sn"><span className="ats-nm">{r.name}{r.second && <button type="button" role="switch" aria-checked={!r.off} aria-label="Second Round" className={'ats-sw' + (r.off ? '' : ' on')} onClick={e => { e.stopPropagation(); if (!rejected && at !== 'signed') onSecond(); }}><i /></button>}</span>{r.chip && <span className={'ats-chip ' + (r.chip[1] || '')}>{r.chip[0]}</span>}</div>
            <div className="ats-tx">{r.text || '\u00a0'}{r.reply && <> · <a href="#" className="ats-ln" onClick={e => { e.preventDefault(); e.stopPropagation(); onMessages(); }}>{r.reply}</a></>}</div>
            <div className="ats-nd">
              {r.button && !rejected
                ? <button type="button" className="ats-nb" onClick={e => { e.stopPropagation(); onPop(r.button[1]); }}>{r.button[0]}</button>
                : <span className={'ats-dt' + (r.green ? ' sg' : '')} />}
            </div>
          </div>
        ))}
      </div>
      {(at !== 'signed' || (admin && a.test)) && <div className="ats-ft">
        {rejected ? <AtsBtn onClick={onReopen}>Reopen</AtsBtn> : <>
          {at !== 'review' ? <AtsBtn onClick={onBack}>Back</AtsBtn> : <span />}
          {admin && a.test && a.employeeId && <AtsBtn onClick={onReset}>Reset</AtsBtn>}
          {at !== 'signed' && <AtsBtn main onClick={onAdvance}>Advance</AtsBtn>}
        </>}
      </div>}
    </div>
  );
}

/* ------- the page ------- */
function Applicants({ me, access, flash, openApplicantId, onOpenedApplicant, onMessages }) {
  const offices = useMemo(() => Array.from(new Set([...(window.HR.offices || []).map(o => o.name), me.loc, 'Remote'].filter(Boolean))), [me]);
  const [list, setList] = useState(null);
  const [sel, setSel] = useState(null);
  const [pop, setPop] = useState(null);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const listRef = useRef(null);
  const [hiredOpen, setHiredOpen] = useState(false);
  const page = useRef(null);
  const latest = useRef([]);
  latest.current = list || [];

  useEffect(() => {
    let alive = true;
    pdApi('/api/applicants').then(d => { if (alive) setList(Array.isArray(d.applicants) ? d.applicants : []); }).catch(() => { if (alive) setList([]); });
    return () => { alive = false; };
  }, []);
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
  }, [list === null]);

  const post = (rec) => pdApi('/api/applicants', { method: 'POST', body: rec });
  const put = (next) => setList(cur => (cur || []).map(a => a.id === next.id ? next : a));
  /* save one record; the server's copy replaces the screen's when it answers */
  const commitOne = async (next) => {
    put(next);
    try {
      const d = await post(next); if (d.applicant) put({ ...d.applicant });
      if (d.screeningResult && !d.screeningResult.sent && flash) flash('Screening email not sent: ' + (d.screeningResult.reason || 'unknown'));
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
  const back = (r) => { const q = atsSeq(r), i = q.indexOf(atsAt(r)); if (i > 0) move(r, q[i - 1]); };
  const advance = (r) => {
    const at = atsAt(r);
    if (at === 'note') return forward(r);
    if (at === 'offer' || at === 'approve' || at === 'sent') return r.offer && r.offer.status === 'signed' ? forward(r) : setPop('letter');
    if (atsDone(r, at)) return forward(r);
    return setPop('sure');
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
    try {
      await pdApi('/api/applicants', { method: 'POST', body: next });
      put(next);
      if (flash) flash(`${next.workingInterview.hours}h sent to Accounting for ${atsFirst(r.name)}`);
    } catch (e) { if (flash) flash('Couldn’t send the hours (' + ((e && e.message) || 'error') + ')'); }
  };
  const postFeedback = (r, round, rating, comment) => {
    const now = Date.now();
    const entry = { byId: me.id, by: who(), role: me.jobTitle, round, rating, comment, postedAt: now, at: atsFmt(new Date().toISOString().slice(0, 10)) };
    const arr = (r.feedback || []).slice();
    const i = arr.map(f => f.byId === me.id && (f.round || 'ip') === round).lastIndexOf(true);
    if (i >= 0 && now - (arr[i].postedAt || 0) < 24 * 60 * 60 * 1000) arr[i] = entry; else arr.push(entry);   // a day to correct it, then it stands
    update(r.id, { feedback: arr });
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
        role: f.role, dept: f.dept, office: f.office, source: f.source, email: f.email, phone: f.phone,
        years: f.years ? parseInt(f.years, 10) || undefined : undefined, provider: !!f.provider,
        resume: (f.resumeText || '').replace(/\s+/g, ' ').trim().slice(0, 240), resumeText: f.resumeText || '', resumes,
        stage: 'applied', at: 'review', atSince: Date.now(), rating: 0, applied: today, feedback: [], notes: [],
        // who asked for this hire — kept apart from updatedBy so the offer step can always copy the right manager
        requestedByEmail: (me.workEmail || '').toLowerCase(), requestedByName: who(),
      });
    }
    setList(cur => [...built, ...(cur || [])]);
    if (built[0]) setSel(built[0].id);
    built.forEach(rec => post(rec).catch(e => { if (flash) flash('Couldn’t save to the server (' + ((e && e.message) || 'error') + ')'); }));
  };

  if (list === null) return <div className="fade-in" style={{ display: 'grid', placeItems: 'center', minHeight: '40vh', color: 'var(--ink-3)' }}><span className="spin" style={{ width: 22, height: 22, border: '2px solid var(--line)', borderTopColor: 'var(--accent)', borderRadius: '50%', display: 'block' }} /></div>;

  const scoped = access.caps.viewAll ? list : list.filter(a => normLoc(a.office) === me.loc || (a.requestedByEmail || '').toLowerCase() === (me.workEmail || '').toLowerCase());
  const term = search.trim().toLowerCase();
  // the rejected are found by searching; the list itself holds the people still in play
  const found = scoped.filter(a => term ? [a.name, a.role, a.office].join(' ').toLowerCase().includes(term) : !atsIsRejected(a));
  const isHired = (a) => !atsIsRejected(a) && atsAt(a) === 'signed';
  const shown = found.filter(a => !isHired(a)).sort((a, b) => atsDays(b) - atsDays(a) || String(a.name).localeCompare(String(b.name)));
  const hired = found.filter(isHired).sort((a, b) => ((b.offer || {}).signedAt || 0) - ((a.offer || {}).signedAt || 0));
  const hiredShown = hiredOpen || !!term;
  const person = scoped.find(a => a.id === sel) || shown[0] || hired[0] || null;
  const round = pop && /^(sched|fb)_/.test(pop) ? pop.split('_')[1] : '';
  const close = () => setPop(null);
  const openPop = (k) => {
    setPop(k);
  };
  const canPay = access.caps.payroll;
  const listRow = (a) => {
            const col = atsColumn(atsAt(a)), w = atsWaiting(a), d = atsDays(a), done = isHired(a);
            return (
              <button type="button" key={a.id} className={'ats-gr ats-li' + (person && a.id === person.id ? ' on' : '')} onClick={() => setSel(a.id)}>
                <span className="ats-who"><b>{a.name}</b><i>{[a.role, a.office].filter(Boolean).join(' · ')}</i></span>
                {[0, 1, 2, 3, 4, 5].map(k => <span key={k} className={'ats-st' + (k === 0 ? ' first' : '') + (k === 5 ? ' last' : '') + (k < col ? ' past' : k === col ? ' cur' : '') + (k === 3 && !atsSecond(a) ? ' skip' : '')}><span className="ats-dot" /></span>)}
                <span className="ats-wait"><b>{w[0]}</b><i>{w[1]}</i></span>
                <span className={'ats-days' + (!done && d >= 4 ? ' long' : '')}>{done ? '' : d ? d + (d === 1 ? ' day' : ' days') : 'Today'}</span>
              </button>
            );
  };

  return (
    <div className="fade-in ats-pg" ref={page}>
      <div className="ats-hd">
        <h1>Applicants</h1>
        <input className="ats-fld" placeholder="Search" aria-label="Search" value={search} onChange={e => setSearch(e.target.value)} />
        <button type="button" className="btn btn-primary ats-sm" onClick={() => setAdding(true)}>Add</button>
      </div>
      <div className="card ats-box ats-list">
        <div className="ats-grid" ref={listRef}>
          <div className="ats-gr ats-cols"><span>Person</span><span>New</span><span>Screening</span><span>First</span><span>Second</span><span>Approval</span><span>Sent</span><span>Waiting</span><span>Days</span></div>
          {shown.map(listRow)}
          <button type="button" className="ats-gr ats-hired" aria-expanded={hiredShown} onClick={() => setHiredOpen(o => !o)}>
            <span><Icon name="chevron" style={{ width: 14, height: 14, transform: hiredShown ? 'rotate(90deg)' : 'none' }} />Hired · {hired.length}</span>
          </button>
          {hiredShown && hired.map(listRow)}
        </div>
      </div>
      {person ? <AtsPerson a={person} onPop={openPop} onBack={() => atsAt(person) === 'signed' ? testAction({ action: 'testBack', id: person.id }) : back(person)} onAdvance={() => advance(person)} onReject={() => setPop('surerj')}
        admin={!!(access.flags && access.flags.isAdmin)} onTest={(on) => testAction({ action: 'setTest', id: person.id, on })} onReset={() => setPop('surereset')} onMessages={() => onMessages(person)}
        onSecond={() => { if (atsSecond(person) && (person.workingInterview || {}).status === 'scheduled') setPop('suresec'); else setSecond(person, !atsSecond(person)); }}
        onReopen={() => { commitOne({ ...person, offer: offerAsDraft(person.offer), rejected: false, rejectedAt: null, rejectedFrom: null, stage: 'applied', at: 'review', _offerAction: 'reopen' }); }} />
        : <div className="card ats-box ats-one" />}

      {adding && <AddApplicant offices={offices} onSave={addApplicant} onClose={() => setAdding(false)} flash={flash} />}
      {person && pop === 'sure' && <AtsSure title="Are you sure?" yes="Advance" onClose={close} onYes={() => { close(); forward(person); }} />}
      {person && pop === 'surerj' && <AtsSure title="Are you sure?" yes="Reject" onClose={close} onYes={() => { close(); update(person.id, { rejected: true, rejectedAt: Date.now(), rejectedFrom: person.stage }); setSel(null); }} />}
      {person && pop === 'suresec' && <AtsSure title="Are you sure?" yes="Turn Off" onClose={close} onYes={() => { close(); setSecond(person, false); }} />}
      {person && pop === 'surereset' && <AtsSure title="Are you sure?" yes="Reset" onClose={close} onYes={() => { close(); testAction({ action: 'resetTest', id: person.id }); }} />}
      {person && pop === 'edit' && <AtsDetails a={person} offices={offices} onClose={close} onSave={(f) => { close(); update(person.id, f); }} />}
      {person && pop === 'resume' && <AtsResume a={person} onClose={close} />}
      {person && pop === 'email' && <AtsMail a={person} post={post} onClose={close} onSent={(next) => { close(); if (next) put(next); }} />}
      {person && pop === 'call' && <AtsCall a={person} me={me} onClose={close} onConnected={(screening, connected) => {
        const r = find(person.id); if (!r) return;
        if (connected) move({ ...r, screening }, 'note'); else put({ ...r, screening });
      }} />}
      {person && pop === 'note' && <AtsNote a={person} onClose={close}
        onSave={(note) => { close(); update(person.id, { screening: { ...(person.screening || {}), note, notedBy: who(), notedAt: Date.now() } }); }} />}
      {person && /^sched_/.test(pop || '') && <AtsSchedule a={person} round={round} onClose={close} onSend={({ kind, day, time, interviewers }) => {
        close();
        if (kind === 'wi') return forward(person, { workingInterview: { ...(person.workingInterview || {}), status: 'scheduled', date: day, time, interviewers, sentAt: Date.now() } });
        move({ ...person, firstKind: kind, interviews: { ...(person.interviews || {}), [kind]: { day, time, interviewers, sentAt: Date.now() } } }, kind + '_f');
      }} />}
      {person && pop === 'hours' && <AtsHours a={person} canPay={canPay} onClose={close} onSave={(extra) => { close(); sendWIHours(person.id, extra); }} />}
      {person && /^fb_/.test(pop || '') && <AtsFeedback a={person} round={round} me={me} onClose={close} onPost={(rating, comment) => { close(); postFeedback(person, round, rating, comment); }} />}
      {person && pop === 'letter' && <OfferLetter a={person} canPay={canPay} isApprover={isOfferApprover(me)} onClose={close}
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

Object.assign(window, { Applicants, ATS_STAGES, atsRoleKey });
