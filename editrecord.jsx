/* editrecord.jsx — editing an employee record. Manager-and-above only.

   Edits POST to /api/roster and write the Cosmos roster directly — that roster is the
   source of truth, so there is no override layer and nothing to merge: the server
   returns the saved record and the caller renders it. The old localStorage-override
   model is gone rather than left alongside.

   Employees do NOT edit their own record; My profile is read-only and SELF_FIELDS is
   gone with it. Changes go through a manager. */

/* one employee record write. action 'update' patches by id; 'create' makes a new one. */
async function saveEmpRecord(body) {
  return (await pdApi('/api/roster', { method: 'POST', body })).employee;
}

/* The server returns the raw Cosmos document. Everything on screen reads the DERIVED
   fields that rbac.jsx builds on top of it (name from first+last, loc via normLoc,
   emailLower) — hand a raw doc straight to a setState and the name and office go blank.
   Same derivation as buildFromHRDATA(), kept identical on purpose. */
function deriveEmp(doc) {
  return {
    ...doc,
    loc: typeof normLoc === 'function' ? normLoc(doc.location) : doc.location,
    name: typeof pdDisplayName === 'function' ? pdDisplayName(doc) : `${doc.first || ''} ${doc.last || ''}`.trim(),
    emailLower: (doc.workEmail || '').toLowerCase(),
  };
}

/* Keep the in-memory roster in step, so the directory and every other view show the
   change without a reload. EMPLOYEES is repopulated in place by rbac.jsx, so patching
   the entry keeps the same array reference every module already holds. */
function applyEmpToRoster(emp) {
  if (typeof EMPLOYEES === 'undefined') return emp;
  const i = EMPLOYEES.findIndex(e => e.id === emp.id);
  if (i >= 0) EMPLOYEES[i] = { ...EMPLOYEES[i], ...emp };
  else EMPLOYEES.push(emp);
  return emp;
}

/* Statuses that deactivate someone. Kept in step with SIGNED_STATUSES in api/roster. */
const SIGNED_STATUSES = ['Terminated', 'Suspended'];

/* Same fold as the server's: NFD splits an accented letter into base + combining mark, so
   dropping the marks compares Guzmán and Guzman as equal. COMPARISON ONLY — the name as
   written is never modified. */
const foldNameClient = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

const ADMIN_FIELDS = [
  { k: 'first', label: 'First name', nameOnly: true },
  { k: 'last', label: 'Last name', nameOnly: true },
  { k: 'nickname', label: 'Nickname', nameOnly: true },
  { k: 'jobTitle', label: 'Job title', pick: 'jobTitle' },
  { k: 'department', label: 'Department', pick: 'department' },
  { k: 'location', label: 'Office / location', pick: 'location' },
  { k: 'managerEmail', label: 'Manager', person: true },
  { k: 'workEmail', label: 'Work email' },
  { k: 'mobile', label: 'Mobile phone', phone: true },
  { k: 'startDate', label: 'Start date' },
  { k: 'employmentType', label: 'Employment type', options: ['', 'Full-time', 'Part-time', 'Per diem'] },
  { k: 'status', label: 'Status', options: ['Active', 'On Leave', 'Suspended', 'Terminated'] },
  { k: 'leaveType', label: 'Leave type', options: ['', 'Maternity', 'FMLA', 'Disability', 'Workers Comp'], leaveOnly: true },
  { k: 'termDate', label: 'Term date', date: true, termOnly: true },
  { k: 'termReason', label: 'Term reason', termOnly: true },
  { k: 'doNotHire', label: 'Do Not Hire', options: ['', 'Yes'], termOnly: true },
];
/* managers can't change the fields that decide access and who someone is */
/* a manager edits their team's contact details, not who reports to whom */
const MANAGER_FIELDS = ADMIN_FIELDS.filter(f => !['jobTitle', 'department', 'workEmail', 'managerEmail'].includes(f.k) && !f.termOnly && !f.leaveOnly && !f.nameOnly);

/* Who someone reports to, chosen from the active people on the roster. Top-level, not inside
   the modal: a component defined in a render is new on every keystroke and loses focus. The
   value is the manager's email, which is what approvals and teams follow; the name shown on
   the profile is filled in from that person when it is saved. */
function ManagerSelect({ value, selfId, style, onChange }) {
  const people = useMemo(() => (typeof EMPLOYEES === 'undefined' ? [] : EMPLOYEES)
    .filter(e => e.status === 'Active' && e.workEmail && e.id !== selfId)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '')), [selfId]);
  const v = String(value || '').toLowerCase();
  const known = people.some(e => e.workEmail.toLowerCase() === v);
  return (
    <select value={v} onChange={e => onChange(e.target.value)} style={{ ...style, appearance: 'auto' }}>
      <option value="">No manager</option>
      {v && !known && <option value={v}>{v} (not an active person on the roster)</option>}
      {people.map(e => <option key={e.id} value={e.workEmail.toLowerCase()}>{e.name}{e.jobTitle ? ' — ' + e.jobTitle : ''}</option>)}
    </select>
  );
}

/* A drop-down of the values already in use on the roster (departments, job titles, offices),
   so the same thing is always spelled the same way. The person's current value is always
   offered, and 'Other…' lets an admin type one that isn't listed yet. */
/* Adds a department or job title to the lists kept under Organization. When no list has been
   kept yet the drop-down is showing what is on the roster, so the new list starts from that and
   the new name is added to it — otherwise saving one name would hide everything else. */
async function addToOrgList(section, name) {
  const clean = String(name || '').trim();
  if (!clean) return;
  const cur = ((window.HR && window.HR[section]) || []).map(x => ({ ...x }));
  if (cur.some(x => String(x.name || '').trim().toLowerCase() === clean.toLowerCase())) return;
  let base = cur;
  if (!base.length && typeof EMPLOYEES !== 'undefined') {
    const key = section === 'departments' ? 'department' : 'jobTitle';
    const seen = new Set();
    EMPLOYEES.forEach(e => { const v = String(e[key] || '').trim(); if (v && v !== 'Unassigned') seen.add(v); });
    base = [...seen].sort((x, y) => x.localeCompare(y)).map((n, i) => ({ id: 'seed' + Date.now() + i, name: n }));
  }
  await saveOrgSection(section, [...base, { id: 'new' + Date.now(), name: clean }]);
}

function listChoices(field) {
  /* departments and job titles come from the lists kept under Organization, when there are any */
  const kept = field === 'department' ? 'departments' : field === 'jobTitle' ? 'titles' : null;
  const cfg = kept && window.HR && Array.isArray(window.HR[kept]) ? window.HR[kept].map(x => String((x && x.name) || x || '').trim()).filter(Boolean) : [];
  if (cfg.length) return [...new Set(cfg)].sort((a, b) => a.localeCompare(b));
  const key = field === 'location' ? e => e.location || e.loc : e => e[field];
  const set = new Set();
  (typeof EMPLOYEES === 'undefined' ? [] : EMPLOYEES).forEach(e => { const v = String(key(e) || '').trim(); if (v && v !== 'Unassigned') set.add(v); });
  return [...set].sort((a, b) => a.localeCompare(b));
}

function ListSelect({ field, value, style, onChange }) {
  const options = useMemo(() => listChoices(field), [field]);
  const section = field === 'department' ? 'departments' : field === 'jobTitle' ? 'titles' : null;
  const noun = field === 'department' ? 'department' : 'job title';
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [extra, setExtra] = useState([]);       // names added during this edit, so they show at once
  const v = value || '';
  const commit = async () => {
    const name = draft.trim();
    if (!name || busy) return;
    setBusy(true); setErr('');
    try { await addToOrgList(section, name); setExtra(x => [...x, name]); onChange(name); setAdding(false); setDraft(''); }
    catch (e) { setErr(e.message === 'conflict' ? 'The list just changed — try again.' : (e.message || 'Could not add it')); }
    setBusy(false);
  };
  if (adding) return (
    <div>
      <div style={{ display: 'flex', gap: 6 }}>
        <input autoFocus value={draft} placeholder={'New ' + noun + ' name'} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit(); } if (e.key === 'Escape') setAdding(false); }} style={{ ...style, flex: 1, minWidth: 0 }} />
        <button type="button" className="btn btn-primary" disabled={!draft.trim() || busy} onClick={commit} style={{ padding: '6px 12px', fontSize: 12.5 }}>{busy ? 'Adding…' : 'Add'}</button>
        <button type="button" className="btn btn-ghost" onClick={() => { setAdding(false); setErr(''); }} style={{ padding: '6px 10px', fontSize: 12.5 }}>Cancel</button>
      </div>
      {err && <div style={{ fontSize: 12, color: 'oklch(0.5 0.17 25)', marginTop: 4 }}>{err}</div>}
    </div>
  );
  const shown = [...new Set([...options, ...extra])].sort((a, b) => a.localeCompare(b));
  return (
    <select value={v} onChange={e => { if (e.target.value === '__add') setAdding(true); else onChange(e.target.value); }} style={{ ...style, appearance: 'auto' }}>
      <option value="">— none —</option>
      {v && !shown.includes(v) && <option value={v}>{v}</option>}
      {shown.map(o => <option key={o} value={o}>{o}</option>)}
      {section && <option value="__add">+ Add a new {noun}…</option>}
    </select>
  );
}

/* ---- phone numbers ----
   Typed as digits, stored and shown as a phone number: "+1 (555) 123-4567" for the US and
   Canada, "+63 917 123 4567" for the Philippines. The text service reads the stored form
   (it needs the leading + and the digits), so the format is one this app already accepts. */
const PHONE_COUNTRIES = [
  { cc: '1', short: 'US', name: 'United States / Canada', len: 10 },
  { cc: '63', short: 'PH', name: 'Philippines', len: 10 },
  { cc: '52', short: 'MX', name: 'Mexico', len: 10 },
  { cc: '91', short: 'IN', name: 'India', len: 10 },
  { cc: '44', short: 'UK', name: 'United Kingdom', len: 10 },
];
/* a stored or typed number → { cc, digits } (digits are the national part). A number with no
   country code is taken as US when it has 10 digits, or 11 beginning with 1. */
function parsePhone(raw) {
  const text = String(raw || '').trim();
  const all = text.replace(/\D/g, '');
  if (!all) return { cc: '1', digits: '' };
  if (text.startsWith('+')) {
    const hit = [...PHONE_COUNTRIES].sort((a, b) => b.cc.length - a.cc.length).find(c => all.startsWith(c.cc));
    return hit ? { cc: hit.cc, digits: all.slice(hit.cc.length) } : { cc: '1', digits: all, unknown: true };
  }
  if (all.length === 11 && all[0] === '1') return { cc: '1', digits: all.slice(1) };
  if (all.length === 11 && all.startsWith('09')) return { cc: '63', digits: all.slice(1) };   // a Philippines number written the local way
  return { cc: '1', digits: all };
}
function formatPhone(cc, digits) {
  const d = String(digits || '').replace(/\D/g, '');
  if (!d) return '';
  if (cc === '1') {
    const a = d.slice(0, 3), b = d.slice(3, 6), c = d.slice(6, 10);
    return '+1 ' + (d.length <= 3 ? a : d.length <= 6 ? '(' + a + ') ' + b : '(' + a + ') ' + b + '-' + c);
  }
  if (d.length <= 3) return '+' + cc + ' ' + d;
  if (d.length <= 6) return '+' + cc + ' ' + d.slice(0, 3) + ' ' + d.slice(3);
  return '+' + cc + ' ' + d.slice(0, 3) + ' ' + d.slice(3, 6) + ' ' + d.slice(6);
}
/* any text a person or a spreadsheet gives us → the stored form, or '' when it is not a usable number */
function cleanPhone(raw, defaultCc) {
  const p = parsePhone(raw);
  const cc = /^\s*\+/.test(String(raw || '')) ? p.cc : (defaultCc || p.cc);
  const c = PHONE_COUNTRIES.find(x => x.cc === cc);
  const want = c ? c.len : 10;
  const d = p.digits.slice(0, 15);
  if (cc === '1' && /^[01]/.test(d)) return '';   // no US area code starts with 0 or 1
  return d.length >= want ? formatPhone(cc, d.slice(0, want)) : '';
}
function PhoneInput({ value, style, onChange }) {
  const p = parsePhone(value);
  const c = PHONE_COUNTRIES.find(x => x.cc === p.cc) || PHONE_COUNTRIES[0];
  const full = p.digits.length >= c.len;
  return (
    <div style={{ display: 'flex', gap: 6 }}>
      <select value={p.cc} onChange={e => onChange(formatPhone(e.target.value, p.digits.slice(0, 10)))} style={{ ...style, width: 74, minWidth: 0, flex: 'none', padding: '6px 4px', appearance: 'auto' }} title="Country code">
        {PHONE_COUNTRIES.map(x => <option key={x.cc} value={x.cc} title={x.name}>{x.short} +{x.cc}</option>)}
      </select>
      <input inputMode="numeric" value={formatPhone(p.cc, p.digits).replace(/^\+\d+\s?/, '')} placeholder="digits only"
        onChange={e => onChange(formatPhone(p.cc, e.target.value.replace(/\D/g, '').slice(0, c.len)))}
        style={{ ...style, flex: 1, minWidth: 0, ...(p.digits && !full ? { borderColor: 'var(--warn)' } : {}) }} title={p.digits && !full ? 'Not a full number yet' : ''} />
    </div>
  );
}

function EditRecordModal({ emp, fields, title, me, onSaved, onClose }) {
  const [form, setForm] = useState(() => { const o = {}; fields.forEach(f => o[f.k] = f.person ? String(emp[f.k] || '').toLowerCase() : (emp[f.k] || '')); return o; });
  const set = (k, v) => setForm(s => ({ ...s, [k]: v }));
  const inp = { width: '100%', padding: '10px 12px', borderRadius: 'var(--r-md)', fontSize: 14, border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none', fontFamily: 'var(--font-body)' };
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  /* Deactivating someone asks for a signature first. It is friction, not security — the
     server knows who you are from your Google token — so its job is to make the action
     deliberate and leave a record naming who did it. The server re-checks the match; the
     client asking is just so you find out before the request, not after. */
  const [signing, setSigning] = useState(null);   // { to } once a signature is needed
  const [signature, setSignature] = useState('');
  const [reason, setReason] = useState('');
  const myName = (me && `${me.first || ''} ${me.last || ''}`.trim()) || '';
  const signOk = !!signature.trim() && (!myName || foldNameClient(signature) === foldNameClient(myName));

  const changedPatch = () => {
    const patch = {};
    fields.forEach(f => { const was = f.person ? String(emp[f.k] || '').toLowerCase() : (emp[f.k] || ''); if ((form[f.k] || '') !== was) patch[f.k] = form[f.k]; });
    return patch;
  };

  const commit = async (patch, extra) => {
    setSaving(true); setErr('');
    try {
      const saved = await saveEmpRecord({ action: 'update', id: emp.id, patch, ...(extra || {}) });
      onSaved && onSaved(applyEmpToRoster(deriveEmp({ ...emp, ...saved })));
      onClose();
    } catch (e) { setErr(e.message); setSaving(false); }
  };

  /* send only what actually changed, so a save never rewrites fields the form didn't touch */
  const save = async () => {
    if (saving) return;
    const patch = changedPatch();
    if (!Object.keys(patch).length) { onClose(); return; }
    const statusChange = patch.status && patch.status !== emp.status;
    if (statusChange && (SIGNED_STATUSES.includes(patch.status) || SIGNED_STATUSES.includes(emp.status))) { setErr(''); setSigning({ to: patch.status }); return; }
    commit(patch);
  };

  /* ---- signature step: replaces the form until it is signed or backed out of ---- */
  if (signing) {
    const isTerm = signing.to === 'Terminated';
    const isReactivate = !SIGNED_STATUSES.includes(signing.to);
    return (
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'oklch(0.3 0.03 250 / 0.45)', display: 'grid', placeItems: 'start center', overflowY: 'auto', padding: 20 }}>
        <div className="card fade-in" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 480, padding: 'clamp(20px,4vw,28px)', boxShadow: 'var(--shadow-lg)', maxHeight: '88vh', overflowY: 'auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <div style={{ width: 40, height: 40, borderRadius: 'var(--r-md)', background: isTerm ? 'color-mix(in oklab, oklch(0.6 0.19 25) 14%, var(--surface))' : 'var(--warn-soft)', color: isTerm ? 'oklch(0.5 0.17 25)' : 'oklch(0.45 0.12 60)', display: 'grid', placeItems: 'center', flex: 'none' }}><Icon name="bell" style={{ width: 20, height: 20 }} /></div>
            <div style={{ flex: 1 }}>
              <h2 style={{ fontSize: 18 }}>{isReactivate ? 'Reactivate' : isTerm ? 'Terminate' : 'Suspend'} {emp.name}?</h2>
              <p style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 2 }}>{emp.jobTitle}{emp.loc ? ' · ' + emp.loc : ''}</p>
            </div>
          </div>

          <div style={{ fontSize: 13, lineHeight: 1.55, color: 'var(--ink-2)', marginBottom: 14 }}>
            This sets their status to <b>{signing.to}</b>{isTerm ? ', which removes them from schedules and the active roster' : isReactivate ? ', so they can sign in and appear on schedules again' : ''}. Sign your name to confirm — it is recorded against this change.
          </div>

          <label style={{ display: 'block', marginBottom: 12 }}>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 5 }}>Sign your name{myName ? ` — type “${myName}”` : ''}</div>
            <input autoFocus value={signature} onChange={e => setSignature(e.target.value)} placeholder={myName || 'Your full name'} style={{ ...inp, fontFamily: 'var(--font-display)', fontSize: 16 }} />
          </label>

          <label style={{ display: 'block', marginBottom: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 5 }}>Reason</div>
            <textarea value={reason} onChange={e => setReason(e.target.value.slice(0, 1000))} rows="3" style={{ ...inp, resize: 'vertical', fontFamily: 'inherit' }} />
          </label>

          {err && (
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 12, padding: '10px 12px', borderRadius: 'var(--r-md)', border: '1.5px solid oklch(0.6 0.16 25)', background: 'color-mix(in oklab, oklch(0.6 0.19 25) 10%, var(--surface))', fontSize: 12.5, lineHeight: 1.5, color: 'oklch(0.45 0.16 25)' }}>
              <Icon name="bell" style={{ width: 15, height: 15, flex: 'none', marginTop: 1 }} /> {err}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button className="btn btn-ghost" onClick={() => { setSigning(null); setSignature(''); setErr(''); }}>Back</button>
            <button className="btn btn-primary" disabled={!signOk || saving}
              style={ signOk && !saving ? { background: isTerm ? 'oklch(0.55 0.17 25)' : 'oklch(0.6 0.14 65)', borderColor: 'transparent' } : undefined}
              onClick={() => commit(changedPatch(), { signature: signature.trim(), reason: reason.trim() })}>
              <Icon name="check" /> {saving ? 'Saving…' : isReactivate ? 'Reactivate' : isTerm ? 'Terminate' : 'Suspend'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'oklch(0.3 0.03 250 / 0.45)', display: 'grid', placeItems: 'start center', overflowY: 'auto', padding: 20 }}>
      <div className="card fade-in" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 1100, padding: 'clamp(20px,4vw,28px)', boxShadow: 'var(--shadow-lg)', maxHeight: '100%', overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          <div style={{ width: 40, height: 40, borderRadius: 'var(--r-md)', background: 'var(--accent-soft)', color: 'var(--accent-strong)', display: 'grid', placeItems: 'center', flex: 'none' }}><Icon name="pen" style={{ width: 20, height: 20 }} /></div>
          <div style={{ flex: 1 }}><h2 style={{ fontSize: 19 }}>{title}</h2><p style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{emp.name}</p></div>
          <button className="btn btn-quiet" style={{ padding: 7 }} onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="pd-form2 pd-form-wide">
          {fields.filter(f => (!f.termOnly || form.status === 'Terminated') && (!f.leaveOnly || form.status === 'On Leave')).map(f => (
            <label key={f.k} style={{ display: 'block', gridColumn: f.k === 'address' ? '1 / -1' : 'auto' }}>
              <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 5 }}>{f.label}</div>
              {f.phone
                ? <PhoneInput value={form[f.k]} style={inp} onChange={v => set(f.k, v)} />
                : f.person
                ? <ManagerSelect value={form[f.k]} selfId={emp.id} style={inp} onChange={v => set(f.k, v)} />
                : f.pick
                ? <ListSelect field={f.pick} value={form[f.k]} style={inp} onChange={v => set(f.k, v)} />
                : f.options
                ? <select value={form[f.k]} onChange={e => set(f.k, e.target.value)} style={{ ...inp, appearance: 'auto' }}>{f.options.map(o => <option key={o}>{o}</option>)}</select>
                : <input type={f.date ? 'date' : 'text'} value={form[f.k]} onChange={e => set(f.k, e.target.value)} style={inp} />}
            </label>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginTop: 16, padding: '10px 12px', borderRadius: 'var(--r-md)', background: 'var(--accent-softer)', fontSize: 12.5, color: 'var(--ink-2)' }}>
          <Icon name="link" style={{ width: 15, height: 15, color: 'var(--accent)', flex: 'none' }} />
          Saves straight to the employee record. Everyone sees the change immediately.
        </div>
        {err && (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginTop: 10, padding: '10px 12px', borderRadius: 'var(--r-md)', border: '1.5px solid oklch(0.6 0.16 25)', background: 'color-mix(in oklab, oklch(0.6 0.19 25) 10%, var(--surface))', fontSize: 12.5, lineHeight: 1.5, color: 'oklch(0.45 0.16 25)' }}>
            <Icon name="bell" style={{ width: 15, height: 15, flex: 'none', marginTop: 1 }} /> {err}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={saving} onClick={save}><Icon name="check" /> {saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}

/* ---- adding someone to the roster ----
   The work email is split into a name part and a domain, because it is the key the whole
   app joins on — auth, scheduling, notices and regular-hours profiles all resolve people
   by it — so a typo is expensive and a free-text box invites one. The domain follows the
   office they're being HIRED at, which is how addresses are assigned here; it stays a
   picker because that rule decides the address once and afterwards the stored email is
   the record of it. (Checked against the live roster: current addresses do NOT track
   present-day location — people keep their address when they move — so the office is a
   sensible default and a terrible inference.) */
const EMAIL_DOMAINS = window.PD_ACCESS_RULES.COMPANY_DOMAINS;
const domainForOffice = window.PD_ACCESS_RULES.domainForOffice;

/* `preset` prefills from a name the import couldn't resolve: { person, email, office }.
   The name is split on the LAST space, which is right for "Diana Guzmán" and a guess for
   "Jasmine Carbajal Stuyvesant" — so the split is shown in editable fields rather than
   applied silently, and whoever is adding them fixes it if it's wrong. */
function AddEmployeeModal({ offices, preset, onCreated, onClose }) {
  const [f, setF] = useState(() => {
    const base = { first: '', last: '', local: '', domain: 'puredental.com', location: '', department: '', jobTitle: '', employmentType: 'Full-time', startDate: '', mobile: '', managerEmail: '', status: 'Active', termDate: '', termReason: '', leaveType: '', signature: '' };
    if (!preset) return base;
    const parts = String(preset.person || '').trim().split(/\s+/);
    const first = parts.shift() || '';
    const last = parts.join(' ');
    const office = preset.office || '';
    /* only reuse the address from the file when it is already a company one — the rows
       that fail to match are frequently the ones carrying a personal address */
    const em = String(preset.email || '').toLowerCase();
    const dom = em.includes('@') ? em.split('@')[1] : '';
    const company = EMAIL_DOMAINS.includes(dom);
    return { ...base, first, last, location: office,
      local: company ? em.split('@')[0] : '',
      domain: company ? dom : domainForOffice(office) };
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => setF(s => ({ ...s, [k]: v }));
  const pickOffice = (v) => setF(s => ({ ...s, location: v, domain: domainForOffice(v) }));
  const inp = { width: '100%', padding: '10px 12px', borderRadius: 'var(--r-md)', fontSize: 14, border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none', fontFamily: 'var(--font-body)' };
  const lbl = { fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 5 };
  const needSig = ['Terminated', 'Suspended'].includes(f.status);
  const ok = f.first.trim() && f.last.trim() && f.local.trim() && f.location && (!needSig || f.signature.trim());

  const create = async () => {
    if (!ok || saving) return;
    setSaving(true); setErr('');
    try {
      const employee = {
        first: f.first.trim(), last: f.last.trim(),
        workEmail: `${f.local.trim().replace(/@.*$/, '')}@${f.domain}`,
        location: f.location, department: f.department.trim(), jobTitle: f.jobTitle.trim(),
        employmentType: f.employmentType, startDate: f.startDate, mobile: f.mobile.trim(),
        managerEmail: f.managerEmail.trim().toLowerCase(),
        status: f.status,
      };
      if (f.status === 'Terminated') { if (f.termDate) employee.termDate = f.termDate; if (f.termReason.trim()) employee.termReason = f.termReason.trim(); }
      if (f.status === 'On Leave' && f.leaveType) employee.leaveType = f.leaveType;
      const signed = ['Terminated', 'Suspended'].includes(f.status);
      const saved = await saveEmpRecord({ action: 'create', employee, ...(signed ? { signature: f.signature.trim() } : {}) });
      onCreated && onCreated(applyEmpToRoster(deriveEmp(saved)));
      onClose();
    } catch (e) { setErr(e.message); setSaving(false); }
  };

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'oklch(0.3 0.03 250 / 0.45)', display: 'grid', placeItems: 'start center', overflowY: 'auto', padding: '3vh 20px 24px' }}>
      <div className="card fade-in" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 560, padding: 'clamp(20px,4vw,28px)', boxShadow: 'var(--shadow-lg)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          <div style={{ width: 40, height: 40, borderRadius: 'var(--r-md)', background: 'var(--accent-soft)', color: 'var(--accent-strong)', display: 'grid', placeItems: 'center', flex: 'none' }}><Icon name="users" style={{ width: 20, height: 20 }} /></div>
          <div style={{ flex: 1 }}><h2 style={{ fontSize: 19 }}>Add someone to the roster</h2><p style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>For people who never came through onboarding</p></div>
          <button className="btn btn-quiet" style={{ padding: 7 }} onClick={onClose}><Icon name="x" /></button>
        </div>

        <div className="pd-form2">
          <label><div style={lbl}>First name *</div><input autoFocus value={f.first} onChange={e => set('first', e.target.value)} style={inp} /></label>
          <label><div style={lbl}>Last name *</div><input value={f.last} onChange={e => set('last', e.target.value)} style={inp} /></label>

          <label style={{ gridColumn: '1 / -1' }}>
            <div style={lbl}>Work email *</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input value={f.local} onChange={e => set('local', e.target.value)} placeholder="first.last" style={{ ...inp, flex: 1 }} />
              <span style={{ color: 'var(--ink-3)', fontWeight: 700 }}>@</span>
              <select value={f.domain} onChange={e => set('domain', e.target.value)} style={{ ...inp, width: 'auto', appearance: 'auto' }}>
                {EMAIL_DOMAINS.map(d => <option key={d}>{d}</option>)}
              </select>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 5, lineHeight: 1.45 }}>
              Required — it's what signs them in and links them to their schedule. Someone without a company address yet can't be added until they have one.
            </div>
          </label>

          <label><div style={lbl}>Office *</div>
            <select value={f.location} onChange={e => pickOffice(e.target.value)} style={{ ...inp, appearance: 'auto' }}>
              <option value="">— pick —</option>
              {(offices || []).map(o => <option key={o}>{o}</option>)}
            </select>
          </label>
          <label><div style={lbl}>Department</div><ListSelect field="department" value={f.department} style={inp} onChange={v => set('department', v)} /></label>
          <label><div style={lbl}>Job title</div><ListSelect field="jobTitle" value={f.jobTitle} style={inp} onChange={v => set('jobTitle', v)} /></label>
          <label><div style={lbl}>Employment type</div>
            <select value={f.employmentType} onChange={e => set('employmentType', e.target.value)} style={{ ...inp, appearance: 'auto' }}>
              {['Full-time', 'Part-time', 'Per diem'].map(t => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label><div style={lbl}>Start date</div><input type="date" value={f.startDate} onChange={e => set('startDate', e.target.value)} style={inp} /></label>
          <label><div style={lbl}>Status</div>
            <select value={f.status} onChange={e => set('status', e.target.value)} style={{ ...inp, appearance: 'auto' }}>
              {['Active', 'On Leave', 'Suspended', 'Terminated'].map(t => <option key={t}>{t}</option>)}
            </select>
          </label>
          {f.status === 'On Leave' && <label><div style={lbl}>Leave type</div>
            <select value={f.leaveType} onChange={e => set('leaveType', e.target.value)} style={{ ...inp, appearance: 'auto' }}>
              {['', 'Maternity', 'FMLA', 'Disability', 'Workers Comp'].map(t => <option key={t} value={t}>{t || '— pick —'}</option>)}
            </select>
          </label>}
          {f.status === 'Terminated' && <>
            <label><div style={lbl}>Term date</div><input type="date" value={f.termDate} onChange={e => set('termDate', e.target.value)} style={inp} /></label>
            <label><div style={lbl}>Term reason</div><input value={f.termReason} onChange={e => set('termReason', e.target.value)} style={inp} /></label>
          </>}
          {needSig && <label style={{ gridColumn: '1 / -1' }}><div style={lbl}>Your signature * (type your full name)</div>
            <input value={f.signature} onChange={e => set('signature', e.target.value)} style={inp} />
            <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 5 }}>Adding someone as {f.status.toLowerCase()} needs your signature. No one is notified.</div>
          </label>}
          <label style={{ gridColumn: '1 / -1' }}><div style={lbl}>Mobile</div><PhoneInput value={f.mobile} style={inp} onChange={v => set('mobile', v)} /></label>
          <label style={{ gridColumn: '1 / -1' }}><div style={lbl}>Manager's work email</div><input value={f.managerEmail} onChange={e => set('managerEmail', e.target.value)} placeholder="optional — sets who they report to" style={inp} /></label>
        </div>

        {err && (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginTop: 14, padding: '10px 12px', borderRadius: 'var(--r-md)', border: '1.5px solid oklch(0.6 0.16 25)', background: 'color-mix(in oklab, oklch(0.6 0.19 25) 10%, var(--surface))', fontSize: 12.5, lineHeight: 1.5, color: 'oklch(0.45 0.16 25)' }}>
            <Icon name="bell" style={{ width: 15, height: 15, flex: 'none', marginTop: 1 }} /> {err}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!ok || saving} onClick={create}><Icon name="check" /> {saving ? 'Adding…' : 'Add to roster'}</button>
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { addToOrgList, listChoices, PHONE_COUNTRIES, parsePhone, formatPhone, cleanPhone, PhoneInput, saveEmpRecord, deriveEmp, applyEmpToRoster, EditRecordModal, AddEmployeeModal, ADMIN_FIELDS, MANAGER_FIELDS, domainForOffice });
