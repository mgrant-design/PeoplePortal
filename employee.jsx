/* employee.jsx — Employee Record detail (data-driven). Used for any employee,
   gated by the viewer's access. Tabs: Overview, Employee relations, Documents, Offboarding. */

const EVENT_TYPES = {
  commendation: { label: 'Commendation', cat: 'Positive', hue: 155, icon: 'star' },
  coaching:     { label: 'Coaching note', cat: 'Disciplinary', hue: 220, icon: 'book' },
  verbal:       { label: 'Verbal warning', cat: 'Disciplinary', hue: 75, icon: 'bell' },
  written:      { label: 'Written warning', cat: 'Disciplinary', hue: 45, icon: 'doc' },
  suspension:   { label: 'Suspension', cat: 'Status change', hue: 25, icon: 'lock' },
  transfer:     { label: 'Transfer', cat: 'Status change', hue: 260, icon: 'pin' },
  termination:  { label: 'Termination', cat: 'Status change', hue: 15, icon: 'x' },
  note:         { label: 'General note', cat: 'Positive', hue: 230, icon: 'pen' },
};
const EVENT_ORDER = ['commendation', 'note', 'coaching', 'verbal', 'written', 'suspension', 'transfer', 'termination'];
function evColor(hue, l = 0.96, c = 0.05) { return `oklch(${l} ${c} ${hue})`; }

function MiniDrop({ file, onFile }) {
  const ref = useRef(null);
  const take = async (f) => {
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer()), chunk = 0x8000;
    let bin = '';
    for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    onFile({ name: f.name, contentBase64: btoa(bin) });
  };
  return (
    <div onClick={() => ref.current && ref.current.click()} style={{ cursor: 'pointer', border: '1.5px dashed var(--line)', borderRadius: 'var(--r-md)', padding: '10px 13px', display: 'flex', alignItems: 'center', gap: 10, background: 'var(--surface)' }}>
      <input ref={ref} type="file" accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg" style={{ display: 'none' }} onChange={e => take(e.target.files[0])} />
      <Icon name={file ? 'check' : 'upload'} style={{ width: 17, height: 17, flex: 'none', color: file ? 'var(--ok)' : 'var(--accent)' }} />
      <span style={{ fontSize: 13, color: file ? 'var(--ink)' : 'var(--ink-3)', fontWeight: file ? 600 : 400, flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{file ? file.name : 'Attach a document (optional)'}</span>
    </div>
  );
}

/* today's date on this computer, as YYYY-MM-DD */
function todayIso() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

/* what a transfer can change, in the order it is shown */
const TRANSFER_PARTS = [['department', 'Department'], ['jobTitle', 'Job Title'], ['employmentType', 'Employment Type'], ['location', 'Office'], ['managerEmail', 'Manager']];
const relDay = (d) => new Date(d + 'T00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const payWords = (p) => { if (!p || !p.amount) return ''; const n = Number(p.amount), yearly = p.type === 'Salary'; return '$' + n.toLocaleString('en-US', { minimumFractionDigits: yearly && Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }) + (yearly ? ' per year' : ' per hour'); };

/* Top-level, not inside the form: a component defined in a render is new on every keystroke and loses focus. */
const RelLabel = ({ children }) => <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 6 }}>{children}</div>;
function RelPart({ label, from, to, changed }) {
  const side = { fontSize: 12, fontWeight: 600, color: 'var(--ink-3)' };
  return (
    <div style={{ border: '1.5px solid', borderColor: changed ? 'var(--accent)' : 'var(--line)', borderRadius: 'var(--r-md)', padding: '10px 12px' }}>
      <RelLabel>{label}</RelLabel>
      <div style={{ display: 'grid', gridTemplateColumns: 'max-content minmax(0,1fr)', gap: '8px 10px', alignItems: 'center' }}>
        <span style={side}>From</span>{from}<span style={side}>To</span>{to}
      </div>
    </div>
  );
}

/* emp: whose record this is; old: the scheduled transfer being changed, if one is; pay: what they
   are paid now, sent only to people with pay rights */
function LogEventForm({ emp, access, pay, old, onSave, onCancel }) {
  const was = (old && old.pay) || {};
  const [type, setType] = useState(old ? old.type : 'commendation');
  const [date, setDate] = useState(old ? old.date : todayIso);
  const [title, setTitle] = useState(old ? old.title : '');
  const [notes, setNotes] = useState(old ? old.notes : '');
  const [doc, setDoc] = useState(old && old.doc ? { name: old.doc.name } : null);
  const [needsAck, setNeedsAck] = useState(old ? old.ack === 'awaiting' : true);
  const [to, setTo] = useState(() => { const o = {}; TRANSFER_PARTS.forEach(([k]) => { const m = old && old.moves && old.moves[k]; o[k] = m ? m.to || '-' : ''; }); return o; });
  const [payFrom, setPayFrom] = useState({ amount: (was.from || pay || {}).amount || '', type: (was.from || pay || {}).type || 'Hourly' });
  const [payTo, setPayTo] = useState({ amount: (was.to || {}).amount || '', type: (was.to || pay || {}).type || 'Hourly' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const meta = EVENT_TYPES[type], transfer = type === 'transfer', seesPay = access.caps.payroll;
  const people = useMemo(() => (typeof EMPLOYEES === 'undefined' ? [] : EMPLOYEES).filter(e => e.status === 'Active' && e.workEmail && e.id !== emp.id).sort((a, b) => (a.name || '').localeCompare(b.name || '')), [emp.id]);
  const now = { department: emp.department, jobTitle: emp.jobTitle, employmentType: emp.employmentType, location: emp.location, managerEmail: emp.manager || ((typeof EMPLOYEES === 'undefined' ? [] : EMPLOYEES).find(e => emp.managerEmail && (e.workEmail || '').toLowerCase() === emp.managerEmail.toLowerCase()) || {}).name };
  const inp = { width: '100%', padding: '10px 12px', borderRadius: 'var(--r-md)', fontSize: 14, fontFamily: 'var(--font-body)', border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none' };
  const small = { ...inp, padding: '7px 9px', fontSize: 13.5, minWidth: 0 };
  const plain = (v) => <span style={{ fontSize: 13.5, fontWeight: 600, overflowWrap: 'anywhere' }}>{v || 'None'}</span>;
  const choices = (k) => (k === 'employmentType' ? ['Full-time', 'Part-time', 'Per diem'] : k === 'location' ? [...new Set([...((window.HR && window.HR.offices) || []).map(o => o.name).filter(Boolean), ...listChoices(k)])].sort((a, b) => a.localeCompare(b)) : listChoices(k)).filter(v => v !== (now[k] || ''));
  const save = async () => {
    if (busy) return;
    if (!date) return setErr(transfer ? 'Choose the effective date' : 'Choose the date');
    if (!transfer && !title.trim()) return setErr('Add a title');
    const ev = { type, date, title: title.trim(), notes: notes.trim(), ack: needsAck ? 'awaiting' : 'n/a', ...(doc && doc.contentBase64 ? { doc } : {}) };
    if (transfer) {
      ev.moves = {}; TRANSFER_PARTS.forEach(([k]) => { if (to[k]) ev.moves[k] = to[k] === '-' ? '' : to[k]; });
      if (seesPay && payTo.amount.trim()) ev.pay = { from: payFrom, to: payTo };
      if (!Object.keys(ev.moves).length && !ev.pay && !(old && old.pay && !seesPay)) return setErr('Choose what is changing');
    }
    setBusy(true); setErr('');
    try { await onSave(ev); } catch (e) { setErr(e.message || 'Could not save'); setBusy(false); }
  };
  const payBox = (v, set) => (
    <div style={{ display: 'flex', gap: 6, minWidth: 0 }}>
      <input value={v.amount} inputMode="decimal" placeholder="Amount" onChange={e => set({ ...v, amount: e.target.value })} style={{ ...small, flex: 1 }} />
      <select value={v.type} onChange={e => set({ ...v, type: e.target.value })} style={{ ...small, width: 'auto', flex: 'none', appearance: 'auto' }}><option>Hourly</option><option>Salary</option></select>
    </div>
  );
  return ReactDOM.createPortal((
    <div style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'oklch(0.3 0.03 250 / 0.45)', display: 'grid', placeItems: 'center', padding: 14 }}>
    <div className="card fade-in" style={{ width: '100%', maxWidth: 1100, maxHeight: '100%', overflowY: 'auto', padding: '18px 24px', boxShadow: 'var(--shadow-lg)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <div style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--accent-soft)', color: 'var(--accent-strong)', display: 'grid', placeItems: 'center' }}><Icon name={old ? 'pen' : 'plus'} style={{ width: 18, height: 18 }} /></div>
        <h3 style={{ fontSize: 16.5, flex: 1 }}>{old ? 'Change Transfer' : 'Log an employee-relations event'}</h3>
        <button className="btn btn-quiet" style={{ padding: 7 }} onClick={onCancel} aria-label="Close"><Icon name="x" /></button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,180px),1fr))', gap: 14, marginBottom: 12 }}>
        {!old && <label><RelLabel>Event type</RelLabel>
          <select value={type} onChange={e => { setType(e.target.value); setErr(''); }} style={{ ...inp, appearance: 'auto' }}>
            {EVENT_ORDER.filter(k => k !== 'transfer' || access.caps.viewAll).map(k => <option key={k} value={k}>{EVENT_TYPES[k].label} · {EVENT_TYPES[k].cat}</option>)}
          </select>
        </label>}
        <label><RelLabel>{transfer ? 'Effective Date' : 'Date'}</RelLabel>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} style={inp} />
        </label>
        <label><RelLabel>Title</RelLabel>
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder={transfer ? 'Transfer' : `e.g. ${meta.label} — summary`} style={inp} />
        </label>
      </div>
      {transfer && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,270px),1fr))', gap: 10, marginBottom: 12 }}>
          {TRANSFER_PARTS.map(([k, label]) => (
            <RelPart key={k} label={label} changed={!!to[k]} from={plain(now[k])}
              to={<select aria-label={label + ' to'} value={to[k]} onChange={e => { setTo({ ...to, [k]: e.target.value }); setErr(''); }} style={{ ...small, appearance: 'auto' }}>
                <option value="">No Change</option>
                {k === 'managerEmail'
                  ? <>{emp.managerEmail && <option value="-">No Manager</option>}{people.filter(p => p.workEmail.toLowerCase() !== String(emp.managerEmail || '').toLowerCase()).map(p => <option key={p.id} value={p.workEmail.toLowerCase()}>{p.name}</option>)}</>
                  : choices(k).map(o => <option key={o}>{o}</option>)}
              </select>} />
          ))}
          {seesPay && <RelPart label="Pay" changed={!!payTo.amount.trim()} from={pay ? plain(payWords(pay)) : payBox(payFrom, setPayFrom)} to={payBox(payTo, setPayTo)} />}
        </div>
      )}
      <label style={{ display: 'block', marginBottom: 12 }}><RelLabel>Details</RelLabel>
        <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={transfer ? 2 : 3} placeholder={transfer ? 'Reason and any follow-up…' : 'What happened, context, and any follow-up…'} style={{ ...inp, resize: 'vertical', lineHeight: 1.5 }} />
      </label>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 240px', minWidth: 0 }}><MiniDrop file={doc} onFile={setDoc} /></div>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: 'var(--ink-2)', cursor: 'pointer', whiteSpace: 'nowrap' }}>
          <input type="checkbox" checked={needsAck} onChange={e => setNeedsAck(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} /> Require e-signature
        </label>
        {err && <span role="alert" style={{ fontSize: 13, fontWeight: 600, color: 'var(--danger)' }}>{err}</span>}
        <button className="btn btn-primary" onClick={save}><Icon name="check" /> {busy ? 'Saving…' : 'Save to record'}</button>
      </div>
    </div>
    </div>
  ), document.body);
}

function EventCard({ ev, onEdit, onRemove }) {
  const m = EVENT_TYPES[ev.type] || EVENT_TYPES.note;
  const parts = ev.type === 'transfer' ? TRANSFER_PARTS.filter(([k]) => ev.moves && ev.moves[k]).map(([k, label]) => { const x = ev.moves[k]; return [label, k === 'managerEmail' ? x.fromName || x.from : x.from, k === 'managerEmail' ? x.toName || x.to : x.to]; }) : [];
  if (ev.pay) parts.push(ev.pay.changed ? ['Pay', 'Changed'] : ['Pay', payWords(ev.pay.from), payWords(ev.pay.to)]);
  return (
    <div style={{ display: 'flex', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 'none' }}>
        <div style={{ width: 38, height: 38, borderRadius: '50%', background: evColor(m.hue), color: `oklch(0.42 0.14 ${m.hue})`, display: 'grid', placeItems: 'center', border: `1.5px solid oklch(0.7 0.1 ${m.hue})` }}><Icon name={m.icon} style={{ width: 18, height: 18 }} /></div>
        <div style={{ flex: 1, width: 2, background: 'var(--line)', marginTop: 4 }} />
      </div>
      <div className="card" style={{ padding: 'var(--pad)', flex: 1, minWidth: 0, marginBottom: 'var(--gap)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="badge" style={{ background: evColor(m.hue), color: `oklch(0.4 0.14 ${m.hue})` }}>{m.label}</span>
          <span style={{ fontSize: 12, color: 'var(--ink-3)' }} className="mono">{ev.type === 'transfer' ? 'Effective ' : ''}{relDay(ev.date)}</span>
          {ev.status === 'scheduled' && <span className="badge badge-prog"><Icon name="clock" /> Scheduled</span>}
          {ev.status === 'completed' && <span className="badge badge-ok"><Icon name="check" /> Completed</span>}
          {ev.ack === 'awaiting' && <span className="badge badge-warn"><Icon name="pen" /> Awaiting signature</span>}
          {ev.ack === 'acknowledged' && <span className="badge badge-ok"><Icon name="check" /> Acknowledged</span>}
          {onEdit && <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost" style={{ padding: '6px 14px', fontSize: 13 }} onClick={onEdit}>Change</button>
            <button className="btn btn-ghost" style={{ padding: '6px 14px', fontSize: 13 }} onClick={onRemove}>Remove</button>
          </span>}
        </div>
        <h4 style={{ fontSize: 15.5, marginTop: 10 }}>{ev.title}</h4>
        {parts.length > 0 && <div style={{ display: 'grid', gridTemplateColumns: 'max-content minmax(0,1fr)', gap: '6px 18px', marginTop: 10, fontSize: 13.5 }}>
          {parts.map(([label, a, b]) => <React.Fragment key={label}><span style={{ color: 'var(--ink-3)' }}>{label}</span><span style={{ fontWeight: 600 }}>{b === undefined ? a : <>{a || 'None'} <span style={{ color: 'var(--ink-3)' }}>→</span> {b || 'None'}</>}</span></React.Fragment>)}
        </div>}
        {ev.notes && <p style={{ fontSize: 13.5, color: 'var(--ink-2)', marginTop: 8, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{ev.notes}</p>}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>Logged by {ev.author}</span>
          {ev.doc && <a href={ev.doc.url || undefined} target="_blank" rel="noopener" style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 600, color: 'var(--accent-strong)', background: 'var(--accent-softer)', padding: '4px 10px', borderRadius: 'var(--r-pill)', textDecoration: 'none', overflowWrap: 'anywhere' }}><Icon name="doc" style={{ width: 13, height: 13, flex: 'none' }} /> {ev.doc.name}</a>}
        </div>
      </div>
    </div>
  );
}

const STATUS_TONE = { Active: ['badge-ok', 'check'], Terminated: ['badge-todo', 'x'], Suspended: ['badge-warn', 'lock'], Pending: ['badge-prog', 'clock'] };
/* '2026-12-22' → 'Dec 22, 2026' */
const sysDay = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
/* what each system says about a person, for the Systems and Credentials cards. [label, value] */
function systemRows(emp) {
  const s = emp.systems || {}, g = s.google, d = s.denticon, p = s.paychex;
  const both = (id, state) => [id, state].filter(Boolean).join(' · ');
  return [
    ['Google Account', g && g.status],
    ['Google Last Used', g && (g.last ? sysDay(g.last) : 'Never')],
    ['Denticon ID', d ? both(d.id, d.active ? 'Active' : 'Inactive') : emp.denticonId],
    ['Denticon Last Used', d && (d.last ? sysDay(d.last) : 'Never')],
    ['Paychex ID', p ? both(p.id, p.status) : emp.paychexId],
    ['Windows Login', emp.windowsLogin],
  ].filter(r => r[1]);
}

function Row({ k, v }) {
  if (!v) return null;
  return <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '9px 0', borderBottom: '1px solid var(--line-soft)' }}><span style={{ fontSize: 13, color: 'var(--ink-3)' }}>{k}</span><span style={{ fontSize: 13.5, fontWeight: 600, textAlign: 'right' }}>{v}</span></div>;
}

const REL_FILTERS = ['All', 'Positive', 'Disciplinary', 'Status change'];

/* ---- Skills: what a person is qualified to do, and the day it was last confirmed ----
   A manager (or HR, leadership, an admin) ticks the skills and sets the as-of date. A shift
   the person offers for a swap goes only to people who hold every skill they hold. */
const skillToday = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const skillDay = (iso) => { const d = new Date(String(iso) + 'T12:00:00'); return Number.isNaN(d.getTime()) ? String(iso || '') : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
function SkillsPanel({ emp, canEdit, onSaved }) {
  const catalog = (window.HR && Array.isArray(window.HR.skills)) ? window.HR.skills : window.PD_ACCESS_RULES.DEFAULT_SKILLS;
  const known = new Set(catalog.map(s => s.id));
  const fromEmp = () => { const m = {}; (Array.isArray(emp.skills) ? emp.skills : []).forEach(h => { if (h && known.has(h.id)) m[h.id] = h.asOf || ''; }); return m; };
  const [held, setHeld] = useState(fromEmp);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const stored = JSON.stringify(emp.skills || []);
  useEffect(() => { setHeld(fromEmp()); }, [stored, emp.id]);
  const asList = (m) => Object.keys(m).sort().map(id => ({ id, asOf: m[id] || skillToday() }));
  const dirty = JSON.stringify(asList(held)) !== JSON.stringify(asList(fromEmp()));
  const toggle = (id) => { setDone(false); setHeld(h => { const n = { ...h }; if (id in n) delete n[id]; else n[id] = skillToday(); return n; }); };
  const setDate = (id, v) => { setDone(false); setHeld(h => ({ ...h, [id]: v })); };
  const save = () => {
    setBusy(true); setErr(''); setDone(false);
    pdApi('/api/roster', { method: 'POST', body: { action: 'skills', id: emp.id, skills: asList(held) } })
      .then(r => { if (r && r.employee && onSaved) onSaved(r.employee); setDone(true); })
      .catch(e => setErr((e && e.message) || 'Couldn’t save'))
      .finally(() => setBusy(false));
  };
  return (
    <div className="card" style={{ padding: 'var(--pad)' }}>
      <p style={{ fontSize: 13.5, color: 'var(--ink-2)', margin: '0 0 14px', maxWidth: 640 }}>
        {canEdit ? 'Tick what ' + (emp.first || 'this person') + ' is qualified to do and set the date you confirmed it. ' : ''}
        Shifts {emp.first || 'they'} offer for a swap are shown only to staff who hold every skill {emp.first ? 'they hold' : 'listed here'}.
      </p>
      {catalog.length === 0 && <div style={{ color: 'var(--ink-3)', fontSize: 13.5 }}>No skills have been set up yet. An administrator adds them under Organization.</div>}
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {catalog.map((s, i) => {
          const on = s.id in held;
          return (
            <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 0', borderTop: i ? '1px solid var(--line-soft)' : 'none', flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flex: 1, minWidth: 220, cursor: canEdit ? 'pointer' : 'default' }}>
                <input type="checkbox" checked={on} disabled={!canEdit || busy} onChange={() => toggle(s.id)} style={{ marginTop: 3, width: 16, height: 16, accentColor: 'var(--accent)' }} />
                <span><span style={{ display: 'block', fontSize: 14.5, fontWeight: 600 }}>{s.name}</span>{s.note && <span style={{ display: 'block', fontSize: 12.5, color: 'var(--ink-3)', marginTop: 1 }}>{s.note}</span>}</span>
              </label>
              {on && (canEdit
                ? <label style={{ fontSize: 12.5, color: 'var(--ink-3)', display: 'flex', alignItems: 'center', gap: 8 }}>As of
                    <input type="date" value={held[s.id] || ''} max={skillToday()} disabled={busy} onChange={e => setDate(s.id, e.target.value)}
                      style={{ padding: '7px 10px', borderRadius: 'var(--r-md)', fontSize: 13, border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none', fontFamily: 'var(--font-body)' }} /></label>
                : <span className="mono" style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>as of {skillDay(held[s.id])}</span>)}
            </div>
          );
        })}
      </div>
      {!canEdit && Object.keys(held).length === 0 && catalog.length > 0 && <div style={{ marginTop: 10, color: 'var(--ink-3)', fontSize: 13 }}>No skills on file.</div>}
      {canEdit && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 14, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" disabled={!dirty || busy} onClick={save}><Icon name="check" /> {busy ? 'Saving…' : 'Save skills'}</button>
          {done && !dirty && <span style={{ fontSize: 12.5, color: 'var(--accent-strong)' }}>Saved</span>}
          {err && <span style={{ fontSize: 12.5, color: 'var(--danger)' }}>{err}</span>}
        </div>
      )}
      {emp.skillsBy && <div style={{ marginTop: 12, fontSize: 12, color: 'var(--ink-3)' }}>Last set by {emp.skillsBy}{emp.skillsAt ? ' on ' + skillDay(String(emp.skillsAt).slice(0, 10)) : ''}.</div>}
    </div>
  );
}

function EmployeeRecord({ emp: rawEmp, access, me, canRelations, onBack, backLabel, initialTab }) {
  /* the roster is the source of truth — no override layer to fold in. A save returns
     the updated record and setEmp renders it straight away. */
  const [emp, setEmp] = useState(rawEmp);
  useEffect(() => { setEmp(rawEmp); }, [rawEmp]);
  const [editing, setEditing] = useState(false);
  const canEdit = access && (access.caps.viewAll || (access.caps.viewTeam && (canRelations != null ? canRelations : access.caps.relations))) && (access.caps.viewAll || emp.id !== me.id);
  /* the record itself is edited by HR, leadership and admins; a manager sets the regular hours and availability */
  const canEditRecord = !!(access && access.caps.viewAll);
  const showRelations = canRelations != null ? canRelations : (access && access.caps.relations);
  const mayRead = showRelations && access && (access.caps.viewAll || emp.id !== me.id);   // nobody below HR and leadership reads what is logged about themselves
  const tabs = ['Overview', 'Personal', 'Employment', 'Availability', ...(mayRead ? ['Employee relations'] : []), ...(showRelations ? ['Performance'] : []), 'Skills', 'Documents', ...(access && access.caps.offboardView ? ['Offboarding'] : [])];
  const [tab, setTab] = useState(initialTab && tabs.includes(initialTab) ? initialTab : 'Overview');
  useEffect(() => { if (initialTab && tabs.includes(initialTab)) setTab(initialTab); }, [initialTab, rawEmp.id]);
  const mayHours = !!(access && access.flags && (access.flags.isAdmin || access.flags.isManager || access.flags.isHR));
  const [offStarting, setOffStarting] = useState(false);
  const [offSent, setOffSent] = useState('');
  // a notice already sent through approvals for this person (not denied), so it isn't sent twice
  const [offNotice, setOffNotice] = useState(null);
  useEffect(() => {
    if (!access.caps.offboardView || typeof pdApi !== 'function') return;
    const get = () => pdApi('/api/approvals', { query: { kind: 'offboarding' } })
      .then(d => setOffNotice((d.offboarding || []).find(n => n.empId === rawEmp.id && n.approval !== 'denied') || null)).catch(() => {});
    get();
    window.addEventListener('pd-approvals-changed', get);
    return () => window.removeEventListener('pd-approvals-changed', get);
  }, [rawEmp.id]);
  // what is logged about them, and what they are paid for people with pay rights
  const [events, setEvents] = useState([]);
  const [pay, setPay] = useState(null);
  const [relErr, setRelErr] = useState('');
  const loadRelations = () => pdApi('/api/relations', { query: { empId: rawEmp.id } }).then(d => { setEvents(d.events || []); setPay(d.pay || null); setRelErr(''); }).catch(e => setRelErr(e.message || 'Could not load'));
  useEffect(() => { setEvents([]); setPay(null); if (mayRead) loadRelations(); }, [rawEmp.id]);
  const saveEvent = async (event, id) => {
    const r = await pdApi('/api/relations', { method: 'POST', body: { action: id ? 'change' : 'log', empId: emp.id, ...(id ? { id } : {}), event } });
    if (r.employee) { const next = deriveEmp({ ...emp, ...r.employee }); applyEmpToRoster(next); setEmp(next); }
    setLogging(null); loadRelations();
  };
  const removeEvent = (ev) => pdApi('/api/relations', { method: 'POST', body: { action: 'remove', empId: emp.id, id: ev.id } }).then(loadRelations).catch(e => { setRelErr(e.message || 'Could not remove it'); });
  // this year's review for the Performance tab, as the server holds it
  const [review, setReview] = useState(null);
  useEffect(() => {
    if (!showRelations || typeof pdApi !== 'function') return;
    pdApi('/api/reviews', { query: { empId: emp.id } }).then(d => setReview(d.review || null)).catch(() => setReview(null));
  }, [emp.id]);
  const [logging, setLogging] = useState(null);   // 'new', or the scheduled transfer being changed
  const [filter, setFilter] = useState('All');
  const shown = filter === 'All' ? events : events.filter(e => (EVENT_TYPES[e.type] || EVENT_TYPES.note).cat === filter);
  const off = (window.HR.offboarding || []).find(o => o.empId === emp.id);
  const [stone, sicon] = STATUS_TONE[emp.status] || STATUS_TONE.Active;

  // the files attached to this person's logged events
  const docs = events.filter(e => e.doc).map(e => ({ name: e.doc.name, url: e.doc.url, kind: (EVENT_TYPES[e.type] || EVENT_TYPES.note).label, date: e.date }));

  return (
    <div className="fade-in">
      {editing && <EditRecordModal emp={emp} fields={access.caps.viewAll ? ADMIN_FIELDS : MANAGER_FIELDS} title="Edit employee record" me={me} onSaved={setEmp} onClose={() => setEditing(false)} />}
      {onBack && <button className="btn btn-quiet" onClick={onBack} style={{ marginBottom: 14, marginLeft: -10 }}><Icon name="arrowLeft" /> {backLabel || 'Back'}</button>}
      {/* header */}
      <div className="card" style={{ padding: 'clamp(18px,3vw,26px)', marginBottom: 'var(--gap)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
          <PhotoAvatar emp={emp} size={64} style={{ background: 'linear-gradient(150deg, var(--teal), var(--accent))' }} />
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, rowGap: 6, flexWrap: 'wrap' }}>
              <h1 style={{ fontSize: 'clamp(21px,2.6vw,26px)', whiteSpace: 'nowrap' }}>{emp.name}</h1>
              <span className={`badge ${stone}`}><Icon name={sicon} /> {emp.status}</span>
              {emp.provider && <span className="badge badge-prog"><Icon name="star" /> Provider</span>}
            </div>
            <p style={{ color: 'var(--ink-2)', fontSize: 14.5, marginTop: 4 }}>{emp.jobTitle} · {emp.department} · {emp.loc}</p>
          </div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            {[['Employee ID', emp.id.slice(0, 8)], ['Start date', emp.startDate || '—'], ['Manager', emp.manager || '—']].map(([k, v]) => (
              <div key={k} style={{ whiteSpace: 'nowrap' }}><div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', fontWeight: 700 }}>{k}</div><div style={{ fontSize: 14, fontWeight: 600, marginTop: 3 }}>{v}</div></div>
            ))}
            {emp.hiredFromApplicantId && (access.flags.isAdmin
              ? <PdTestToggle on={emp.test} onChange={(on) => pdApi('/api/applicants', { method: 'POST', body: { action: 'setTest', employeeId: emp.id, on } }).then(() => setEmp(x => ({ ...x, test: on }))).catch(e => window.alert('Couldn’t save (' + e.message + ')'))} />
              : emp.test && <span className="badge badge-prog">Test</span>)}
            {canEditRecord && <button className="btn btn-ghost" onClick={() => setEditing(true)}><Icon name="pen" /> Edit</button>}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 4, marginBottom: 'var(--gap)', borderBottom: '1px solid var(--line)', flexWrap: 'wrap' }}>
        {tabs.map(tb => (
          <button key={tb} onClick={() => setTab(tb)} style={{ border: 'none', background: 'none', padding: '10px 16px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
            color: tab === tb ? 'var(--accent-strong)' : 'var(--ink-3)', borderBottom: `2px solid ${tab === tb ? 'var(--accent)' : 'transparent'}`, marginBottom: -1 }}>{tb}</button>
        ))}
      </div>

      {tab === 'Overview' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', gap: 'var(--gap)' }}>
          <div className="card" style={{ padding: 'var(--pad)' }}>
            <h3 style={{ fontSize: 15, marginBottom: 8 }}>Employment</h3>
            <Row k="Department" v={emp.department} />
            <Row k="Job title" v={emp.jobTitle} />
            <Row k="Location" v={emp.loc} />
            <Row k="Manager" v={emp.manager} />
            <Row k="Start date" v={emp.startDate} />
            <Row k="Orientation" v={emp.orientation} />
            <Row k="Phone ext." v={emp.phoneExt} />
          </div>
          <div className="card" style={{ padding: 'var(--pad)' }}>
            <h3 style={{ fontSize: 15, marginBottom: 8 }}>Contact</h3>
            <Row k="Work email" v={emp.workEmail} />
            <Row k="Phone ext." v={emp.phoneExt} />
            <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 10 }}>Personal contact details are on the Personal tab.</div>
          </div>
          <div className="card" style={{ padding: 'var(--pad)' }}>
            <h3 style={{ fontSize: 15, marginBottom: 8 }}>{emp.provider ? 'Credentials' : 'Systems'}</h3>
            {emp.provider && <>
              <Row k="Provider type" v={emp.providerType} />
              <Row k="License" v={emp.license} />
              <Row k="NPI" v={emp.npi} />
              <Row k="DEA" v={emp.dea} />
            </>}
            {systemRows(emp).map(([k, v]) => <Row key={k} k={k} v={v} />)}
          </div>
        </div>
      )}

      {tab === 'Employee relations' && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 'var(--gap)', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {REL_FILTERS.map(f => (
                <button key={f} onClick={() => setFilter(f)} style={{ border: '1px solid', borderColor: filter === f ? 'var(--accent)' : 'var(--line)', background: filter === f ? 'var(--accent-soft)' : 'var(--surface)', color: filter === f ? 'var(--accent-strong)' : 'var(--ink-2)', borderRadius: 'var(--r-pill)', padding: '6px 14px', fontSize: 13, fontWeight: 600 }}>{f}</button>
              ))}
            </div>
            <button className="btn btn-primary" style={{ marginLeft: 'auto' }} onClick={() => setLogging('new')}><Icon name="plus" /> Log event</button>
          </div>
          {logging && <LogEventForm key={logging.id || 'new'} emp={emp} access={access} pay={pay} old={logging.id ? logging : null} onCancel={() => setLogging(null)} onSave={ev => saveEvent(ev, logging.id)} />}
          {relErr && <div role="alert" style={{ fontSize: 13, fontWeight: 600, color: 'var(--danger)', marginBottom: 12 }}>{relErr}</div>}
          {shown.length === 0 ? <div className="card" style={{ padding: 40, textAlign: 'center', color: 'var(--ink-3)' }}>{filter === 'All' ? 'No events on file.' : `No ${filter.toLowerCase()} events on file.`}</div> : <div>{shown.map(ev => <EventCard key={ev.id} ev={ev} {...(ev.status === 'scheduled' && access.caps.viewAll ? { onEdit: () => setLogging(ev), onRemove: () => removeEvent(ev) } : {})} />)}</div>}
        </div>
      )}

      {tab === 'Performance' && (() => {
        const rec = review;
        const st = (typeof reviewStatus === 'function') ? reviewStatus(rec) : 'Not started';
        const avg = (side) => { if (!rec || !rec[side]) return '—'; const v = Object.values(rec[side].ratings || {}); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : '—'; };
        return (
          <div className="card" style={{ padding: 'var(--pad)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
              <span className="mono" style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>Status: {st}</span>
            </div>
            <div style={{ display: 'flex', gap: 28, marginBottom: 16 }}>
              <div><div style={{ fontSize: 11, color: 'var(--ink-3)', fontWeight: 700, textTransform: 'uppercase' }}>Self avg</div><div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 26 }}>{avg('self')}</div></div>
              <div><div style={{ fontSize: 11, color: 'var(--ink-3)', fontWeight: 700, textTransform: 'uppercase' }}>Manager avg</div><div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 26 }}>{avg('manager')}</div></div>
            </div>
            {rec && rec.manager && rec.manager.overall && <p style={{ fontSize: 13.5, color: 'var(--ink-2)', lineHeight: 1.5, background: 'var(--surface-2)', padding: '12px 14px', borderRadius: 'var(--r-md)' }}>{rec.manager.overall}</p>}
            <p style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 12, display: 'flex', gap: 7, alignItems: 'center' }}><Icon name="bolt" style={{ width: 13, height: 13 }} /> Complete or edit reviews in the Reviews tab.</p>
          </div>
        );
      })()}

      {tab === 'Personal' && <PersonalPanel emp={emp} canEdit={canEditRecord} onSaved={setEmp} />}
      {tab === 'Employment' && <EmploymentPanel emp={emp} pay={access.caps.payroll ? payWords(pay) : undefined} access={access} canEditHours={mayHours && (access.caps.viewAll || emp.id !== me.id)} canEditWork={canEditRecord} onEditWork={() => setEditing(true)} />}
      {tab === 'Availability' && <AvailabilityPanel emp={emp} canEdit={emp.id === me.id || (mayHours && (access.caps.viewAll || emp.id !== me.id))} />}

      {tab === 'Skills' && <SkillsPanel emp={emp} canEdit={!!canEdit} onSaved={setEmp} />}

      {tab === 'Documents' && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {docs.length === 0 ? <div style={{ padding: 40, textAlign: 'center', color: 'var(--ink-3)' }}>No documents on file.</div> : docs.map((d, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px var(--pad)', borderTop: i ? '1px solid var(--line-soft)' : 'none' }}>
              <div style={{ width: 38, height: 38, borderRadius: 'var(--r-md)', flex: 'none', display: 'grid', placeItems: 'center', background: 'var(--accent-soft)', color: 'var(--accent-strong)' }}><Icon name="doc" style={{ width: 19, height: 19 }} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>{d.url ? <a href={d.url} target="_blank" rel="noopener" style={{ fontWeight: 600, fontSize: 14, color: 'var(--accent-strong)', overflowWrap: 'anywhere' }}>{d.name}</a> : <div style={{ fontWeight: 600, fontSize: 14, overflowWrap: 'anywhere' }}>{d.name}</div>}<div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 2 }}>{d.kind}</div></div>
              <span className="mono" style={{ fontSize: 12, color: 'var(--ink-3)' }}>{d.date}</span>
            </div>
          ))}
        </div>
      )}

      {tab === 'Offboarding' && (
        off ? (
          <div className="card" style={{ padding: 'var(--pad)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
              <span className="badge badge-warn"><Icon name="bell" /> {off.status || off.termStatus}</span>
              <span className="mono" style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>Effective {off.effective}</span>
            </div>
            <Row k="Requested by" v={off.requestedBy} />
            <Row k="Manager" v={off.manager} />
            <Row k="Resignation letter" v={off.resignationLetter ? 'Received ' + off.resignationLetter : 'Not received'} />
            <Row k="Exit interview" v={off.exitInterview ? 'Completed ' + off.exitInterview : 'Not conducted'} />
            {off.notes && <p style={{ fontSize: 13, color: 'var(--ink-2)', marginTop: 12, lineHeight: 1.5, background: 'var(--surface-2)', padding: '12px 14px', borderRadius: 'var(--r-md)' }}>{off.notes}</p>}
          </div>
        ) : <div className="card" style={{ padding: 40, textAlign: 'center', color: 'var(--ink-3)' }}>No offboarding record — {emp.first} is currently <b style={{ color: 'var(--ink)' }}>{emp.status}</b>.{offNotice && <div style={{ marginTop: 12, color: 'var(--ink-2)' }}>Offboarding notice ({offNotice.termStatus}, last day {offNotice.effective}) · <b>{offNotice.approval === 'approved' ? 'Approved' : 'Waiting on approval'}</b></div>}{!offNotice && access.caps.offboard && typeof offboardablePeople === 'function' && offboardablePeople(me, access).some(e => e.id === emp.id) && <div style={{ marginTop: 14 }}><button className="btn btn-ghost" onClick={() => setOffStarting(true)}><Icon name="arrowRight" /> Start offboarding</button></div>}
          {offStarting && <OffboardingDialog me={me} access={access} person={emp} onClose={() => setOffStarting(false)} onSent={(m) => { setOffStarting(false); setOffSent(m); }} />}
          {offSent && <div style={{ marginTop: 12, fontSize: 13, fontWeight: 600, color: 'oklch(0.42 0.12 155)' }}>{offSent}</div>}</div>
      )}
    </div>
  );
}

Object.assign(window, { systemRows, EmployeeRecord });
