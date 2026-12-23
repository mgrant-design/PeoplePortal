/* empdetails.jsx — the Personal, Employment and Availability tabs of an employee record, and the
   helpers the scheduler's name card shares with them.

   Modelled on how Deputy lays a person out: personal details kept apart from work details, the
   regular working hours as a table, and recurring availability day by day.

   Regular hours and availability both live on the person's regular-hours document
   (api/reghours). Personal details live on the roster record (api/roster). */

const ED_DAYS = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']];

/* "08:00" → "8:00 AM" */
function edTime(t) {
  const m = String(t || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '';
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}
/* "8:00" → "08:00", what a time box wants */
const edPad = (t) => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})$/); return m ? m[1].padStart(2, '0') + ':' + m[2] : ''; };
const edHrs = (h) => { const n = Math.round(h * 100) / 100; const w = Math.floor(n), m = Math.round((n - w) * 60); return m ? `${w}h ${m}m` : `${w}h`; };

async function saveAvailability(id, availability) {
  return (await pdApi('/api/reghours', { method: 'POST', body: { action: 'availability', id, availability } })).profile;
}

/* one day's availability in words */
function availLabel(day) {
  if (!day || day.type === 'all' || !day.type) return 'Available all day every week';
  if (day.type === 'off') return 'Unavailable';
  return `Available ${edTime(day.start)} to ${edTime(day.end)} every week`;
}
/* a whole week in one line, for the scheduler card */
function availSummary(profile) {
  const a = profile && profile.availability;
  if (!a || !a.days) return 'Available all days';
  const days = ED_DAYS.map(([k]) => a.days[k] || { type: 'all' });
  if (days.every(d => d.type === 'all')) return 'Available all days';
  const off = ED_DAYS.filter(([k], i) => days[i].type === 'off').map(([k, l]) => l.slice(0, 3));
  const part = ED_DAYS.filter(([k], i) => days[i].type === 'hours').map(([k, l], i) => l.slice(0, 3));
  return [off.length ? 'Unavailable ' + off.join(', ') : '', part.length ? 'Limited hours ' + part.join(', ') : ''].filter(Boolean).join(' · ');
}
/* does a shift fall outside what the person said they can work? Returns a sentence or ''. */
function availConflictText(index, emp, date, start, end) {
  const p = typeof regHoursFor === 'function' ? regHoursFor(index, emp) : null;
  const a = p && p.availability;
  if (!a || !a.days || !date) return '';
  const d = parseISO(date);
  const key = REG_DOW[(d.getDay() + 6) % 7];
  const day = a.days[key];
  if (!day || day.type === 'all') return '';
  if (day.type === 'off') return `${emp.name} is unavailable on ${REG_DOW_LABEL[key]}s.`;
  const mins = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  if (start && end && (mins(start) < mins(day.start) || mins(end) > mins(day.end))) return `${emp.name} is only available ${edTime(day.start)} to ${edTime(day.end)} on ${REG_DOW_LABEL[key]}s.`;
  return '';
}

/* the person's regular-hours document, fetched once per visit to the tab */
function useRegProfile(emp) {
  const [profile, setProfile] = useState(null);
  const [state, setState] = useState('loading');   // loading | ready | error
  useEffect(() => {
    let live = true;
    setState('loading');
    fetchRegHours().then(list => {
      if (!live) return;
      setProfile(regHoursFor(regHoursIndex(list), emp));
      setState('ready');
    }).catch(() => { if (live) setState('error'); });
    return () => { live = false; };
  }, [emp.id]);
  return [profile, setProfile, state];
}

const edInput = { width: '100%', padding: '8px 10px', borderRadius: 'var(--r-md)', fontSize: 14, border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none', fontFamily: 'var(--font-body)' };
const edLabel = { fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 4 };

function EdSection({ title, sub, action, children }) {
  return (
    <section style={{ marginBottom: 28 }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, marginBottom: 10, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 180 }}>
          <h2 style={{ fontSize: 19 }}>{title}</h2>
          {sub && <div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 2 }}>{sub}</div>}
        </div>
        {action}
      </div>
      <div style={{ background: 'var(--surface-2)', borderRadius: 'var(--r-lg)', padding: 'var(--pad)' }}>{children}</div>
    </section>
  );
}
/* labelled values in columns, like the work-details strip */
function EdFacts({ items }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: '14px 20px' }}>
      {items.map(([k, v]) => (
        <div key={k} style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12, color: 'var(--ink-3)', marginBottom: 3 }}>{k}</div>
          <div style={{ fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' }}>{v || <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}>Not set</span>}</div>
        </div>
      ))}
    </div>
  );
}

/* ================= Personal ================= */
function PersonalPanel({ emp, canEdit, onSaved }) {
  const FIELDS = ['personalEmail', 'mobile', 'address', 'emergencyName', 'emergencyRelation', 'emergencyPhone'];
  const blank = () => Object.fromEntries(FIELDS.map(k => [k, emp[k] || '']));
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (!editing) setForm(blank()); }, [emp, editing]);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const save = async () => {
    const patch = {};
    FIELDS.forEach(k => { if ((form[k] || '') !== (emp[k] || '')) patch[k] = form[k] || ''; });
    if (!Object.keys(patch).length) { setEditing(false); return; }
    setBusy(true); setErr('');
    try {
      const saved = await saveEmpRecord({ action: 'update', id: emp.id, patch });
      onSaved && onSaved(applyEmpToRoster(deriveEmp({ ...emp, ...saved })));
      setEditing(false);
    } catch (e) { setErr(e.message || 'Could not save'); }
    setBusy(false);
  };
  const fld = (k, label, node) => <label key={k} style={{ display: 'block', minWidth: 0 }}><div style={edLabel}>{label}</div>{node}</label>;
  const txt = (k) => <input style={edInput} value={form[k]} onChange={e => set(k, e.target.value)} />;
  const phone = (k) => <PhoneInput value={form[k]} style={edInput} onChange={v => set(k, v)} />;
  const bday = emp.birthdate ? PD_ACCESS_RULES.birthdayLabel(emp.birthdate) : '';
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 24, flex: 1 }}>Personal</h1>
        {canEdit && !editing && <button className="btn btn-primary" onClick={() => setEditing(true)}><Icon name="pen" /> Edit</button>}
        {editing && <>
          <button className="btn btn-ghost" disabled={busy} onClick={() => { setEditing(false); setErr(''); }}>Cancel</button>
          <button className="btn btn-primary" disabled={busy} onClick={save}><Icon name="check" /> {busy ? 'Saving…' : 'Save'}</button>
        </>}
      </div>
      {err && <div style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 10 }}>{err}</div>}

      <EdSection title="Personal details">
        <EdFacts items={[['Name', `${emp.first || ''} ${emp.last || ''}`.trim()], ['Preferred name', emp.nickname || ''], ['Date of birth', bday]]} />
      </EdSection>

      <EdSection title="Contact">
        {!editing
          ? <EdFacts items={[['Personal email', emp.personalEmail], ['Mobile', emp.mobile], ['Home address', emp.address], ['Emergency contact', [emp.emergencyName, emp.emergencyRelation && `(${emp.emergencyRelation})`].filter(Boolean).join(' ')], ['Emergency phone', emp.emergencyPhone]]} />
          : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12 }}>
              {fld('personalEmail', 'Personal email', txt('personalEmail'))}
              {fld('mobile', 'Mobile', phone('mobile'))}
              {fld('address', 'Home address', txt('address'))}
              {fld('emergencyName', 'Emergency contact', txt('emergencyName'))}
              {fld('emergencyRelation', 'Relationship', txt('emergencyRelation'))}
              {fld('emergencyPhone', 'Emergency phone', phone('emergencyPhone'))}
            </div>}
      </EdSection>
      <p style={{ fontSize: 12, color: 'var(--ink-3)', display: 'flex', gap: 7, alignItems: 'center' }}><Icon name="lock" style={{ width: 13, height: 13 }} /> Personal details are visible only to the person, their managers and HR.</p>
    </div>
  );
}

/* ================= Employment ================= */
function EmploymentPanel({ emp, pay, access, canEditHours, onEditWork, canEditWork }) {
  const [profile, setProfile, state] = useRegProfile(emp);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const offices = useMemo(() => ((window.HR && window.HR.offices) || []).map(o => o.name).filter(Boolean), []);
  const home = emp.loc || emp.location || '';
  const total = profile ? regHoursWeekTotal(profile) : 0;
  const ot = profile && Number(profile.overtimeThreshold) > 0 ? Number(profile.overtimeThreshold) : DEFAULT_OT_THRESHOLD;

  const startEdit = () => {
    const base = profile ? JSON.parse(JSON.stringify(profile)) : blankRegHours(emp);
    REG_DOW.forEach(k => { if (base.days[k]) base.days[k] = { ...base.days[k], start: edPad(base.days[k].start), end: edPad(base.days[k].end) }; });
    setDraft(base); setEditing(true); setMsg('');
  };
  const setDay = (k, patch) => setDraft(d => ({ ...d, days: { ...d.days, [k]: patch === null ? null : { ...(d.days[k] || {}), ...patch } } }));
  const toggle = (k) => setDraft(d => ({ ...d, days: { ...d.days, [k]: d.days[k] ? null : { start: '09:00', end: '17:00', breakMins: DEFAULT_MEAL_BREAK, office: '' } } }));
  const save = async () => {
    setBusy(true); setMsg('');
    try {
      const sane = { ...draft, days: Object.fromEntries(REG_DOW.map(k => { const d = draft.days[k]; return [k, d && d.start && d.end ? { ...d, start: d.start, end: d.end } : null]; })) };
      const saved = await saveRegHours(sane);
      setProfile(saved); setEditing(false); setMsg('Regular hours saved.');
    } catch (e) { setMsg(e.message || 'Could not save'); }
    setBusy(false);
  };

  const rows = REG_DOW.filter(k => profile && profile.days && profile.days[k]);
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 24, flex: 1 }}>Employment details</h1>
        {canEditWork && <button className="btn btn-primary" onClick={onEditWork}><Icon name="pen" /> Edit</button>}
      </div>

      <EdSection title="Work details">
        <EdFacts items={[['Job title', emp.jobTitle], ['Department', emp.department], ['Works at', home], ['Manager', emp.manager], ['Hired on', emp.startDate], ['Employment type', emp.employmentType], ...(pay === undefined ? [] : [['Pay', pay]]), ['Status', emp.status + (emp.status === 'On Leave' && emp.leaveType ? ' (' + emp.leaveType + ')' : '')], ['Orientation', emp.orientation]]} />
      </EdSection>

      <EdSection title="Regular working hours" sub="The standing week this person normally works. The scheduler uses it to build weeks and to check overtime."
        action={canEditHours && !editing && state === 'ready' ? <button className="btn btn-ghost" onClick={startEdit}><Icon name="pen" /> {profile ? 'Edit hours' : 'Set regular hours'}</button> : null}>
        {state === 'loading' && <div style={{ color: 'var(--ink-3)', fontSize: 13 }}>Loading…</div>}
        {state === 'error' && <div style={{ color: 'var(--ink-3)', fontSize: 13 }}>Regular hours could not be loaded.</div>}
        {state === 'ready' && !editing && (<>
          <EdFacts items={[['Work period', 'Weekly'], ['Hours per period', profile ? edHrs(total) : ''], ['Overtime after', `${ot} hours${ot === DEFAULT_OT_THRESHOLD ? ' (standard)' : ''}`]]} />
          <div style={{ borderTop: '1px dashed var(--line)', margin: '16px 0 4px' }} />
          {rows.length === 0
            ? <div style={{ fontSize: 13.5, color: 'var(--ink-3)', padding: '10px 0' }}>No regular hours set yet.</div>
            : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
                  <thead><tr style={{ textAlign: 'left' }}>{['Day', 'Shift time', 'Total break time', 'Area', 'Total hours'].map(h => <th key={h} style={{ padding: '8px 10px 8px 0', fontSize: 12, color: 'var(--ink)', fontWeight: 700 }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {rows.map(k => { const d = profile.days[k]; return (
                      <tr key={k} style={{ borderTop: '1px solid var(--line-soft)' }}>
                        <td style={{ padding: '10px 10px 10px 0', color: 'var(--ink-2)' }}>{REG_DOW_LABEL[k].slice(0, 3)}</td>
                        <td style={{ padding: '10px 10px 10px 0' }}>{edTime(d.start)} – {edTime(d.end)}</td>
                        <td style={{ padding: '10px 10px 10px 0' }}>{Number(d.breakMins) ? `${d.breakMins}m (meal)` : 'None'}</td>
                        <td style={{ padding: '10px 10px 10px 0', color: 'var(--ink-2)' }}>{d.office || home}{profile.role ? ' · ' + profile.role : ''}</td>
                        <td style={{ padding: '10px 0', fontWeight: 600 }}>{edHrs(shiftHrs({ start: d.start, end: d.end, breakMins: d.breakMins }))}</td>
                      </tr>
                    ); })}
                  </tbody>
                </table>
              </div>
            )}
          {msg && <div style={{ fontSize: 12.5, color: 'var(--accent-strong)', marginTop: 8 }}>{msg}</div>}
        </>)}
        {state === 'ready' && editing && draft && (<>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
              <thead><tr style={{ textAlign: 'left' }}>{['Works', 'Day', 'Start', 'End', 'Meal break (min)', 'Office'].map(h => <th key={h} style={{ padding: '6px 10px 8px 0', fontSize: 12, fontWeight: 700 }}>{h}</th>)}</tr></thead>
              <tbody>
                {REG_DOW.map(k => { const d = draft.days[k]; return (
                  <tr key={k} style={{ borderTop: '1px solid var(--line-soft)', opacity: d ? 1 : 0.6 }}>
                    <td style={{ padding: '8px 10px 8px 0' }}><input type="checkbox" checked={!!d} onChange={() => toggle(k)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} /></td>
                    <td style={{ padding: '8px 10px 8px 0' }}>{REG_DOW_LABEL[k]}</td>
                    <td style={{ padding: '8px 10px 8px 0' }}>{d ? <input type="time" style={{ ...edInput, width: 130 }} value={d.start || ''} onChange={e => setDay(k, { start: e.target.value })} /> : ''}</td>
                    <td style={{ padding: '8px 10px 8px 0' }}>{d ? <input type="time" style={{ ...edInput, width: 130 }} value={d.end || ''} onChange={e => setDay(k, { end: e.target.value })} /> : ''}</td>
                    <td style={{ padding: '8px 10px 8px 0' }}>{d ? <input type="number" min="0" max="480" step="5" style={{ ...edInput, width: 90 }} value={d.breakMins == null ? '' : d.breakMins} onChange={e => setDay(k, { breakMins: e.target.value === '' ? 0 : Number(e.target.value) })} /> : ''}</td>
                    <td style={{ padding: '8px 0' }}>{d ? <select style={{ ...edInput, appearance: 'auto', minWidth: 150 }} value={d.office || ''} onChange={e => setDay(k, { office: e.target.value })}><option value="">{home ? home + ' (home)' : 'Home office'}</option>{offices.filter(o => o !== home).map(o => <option key={o} value={o}>{o}</option>)}</select> : ''}</td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14, fontSize: 13.5 }}>Overtime after
            <input type="number" min="1" max="168" style={{ ...edInput, width: 90 }} value={draft.overtimeThreshold} onChange={e => setDraft(d => ({ ...d, overtimeThreshold: Number(e.target.value) || DEFAULT_OT_THRESHOLD }))} /> hours a week
          </label>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
            {msg && <span style={{ marginRight: 'auto', fontSize: 12.5, color: 'var(--danger)' }}>{msg}</span>}
            <button className="btn btn-ghost" disabled={busy} onClick={() => { setEditing(false); setMsg(''); }}>Cancel</button>
            <button className="btn btn-primary" disabled={busy} onClick={save}><Icon name="check" /> {busy ? 'Saving…' : 'Save'}</button>
          </div>
        </>)}
      </EdSection>
    </div>
  );
}

/* ================= Availability ================= */
function AvailabilityPanel({ emp, canEdit }) {
  const [profile, setProfile, state] = useRegProfile(emp);
  const [open, setOpen] = useState(null);    // the day being edited
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const avail = (profile && profile.availability) || null;
  const dayOf = (k) => (avail && avail.days && avail.days[k]) || { type: 'all' };

  const edit = (k) => { const d = dayOf(k); setDraft({ type: d.type || 'all', start: edPad(d.start) || '09:00', end: edPad(d.end) || '17:00' }); setOpen(k); setErr(''); };
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const days = Object.fromEntries(ED_DAYS.map(([k]) => [k, k === open ? (draft.type === 'hours' ? { type: 'hours', start: draft.start, end: draft.end } : { type: draft.type }) : dayOf(k)]));
      const saved = await saveAvailability(emp.emailLower || (emp.workEmail || '').toLowerCase(), { days, note: (avail && avail.note) || '' });
      setProfile(saved); setOpen(null);
    } catch (e) { setErr(e.message || 'Could not save'); }
    setBusy(false);
  };

  return (
    <div>
      <h1 style={{ fontSize: 24, marginBottom: 6 }}>Availability</h1>
      <div style={{ fontSize: 13, color: 'var(--ink-3)', marginBottom: 18 }}>
        {avail && avail.updatedBy ? `Last updated by ${avail.updatedBy}${avail.updatedAt ? ' on ' + String(avail.updatedAt).slice(0, 10) : ''}.` : 'Not set yet, so this person is treated as available all day, every day.'}
      </div>
      <h3 style={{ fontSize: 14, color: 'var(--ink-2)', marginBottom: 10 }}>Recurring</h3>
      {state === 'loading' && <div style={{ color: 'var(--ink-3)', fontSize: 13 }}>Loading…</div>}
      {state === 'error' && <div style={{ color: 'var(--ink-3)', fontSize: 13 }}>Availability could not be loaded.</div>}
      {state === 'ready' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 760 }}>
          {ED_DAYS.map(([k, label]) => {
            const d = dayOf(k);
            const dot = d.type === 'off' ? 'oklch(0.58 0.19 25)' : d.type === 'hours' ? 'oklch(0.7 0.14 75)' : 'oklch(0.62 0.15 150)';
            return (
              <div key={k} style={{ background: 'var(--surface-2)', borderRadius: 'var(--r-lg)', padding: '14px 18px' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{label}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-2)', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 7, height: 7, borderRadius: '50%', background: dot }} />{availLabel(d)}</div>
                  </div>
                  {canEdit && open !== k && <button className="btn btn-quiet" style={{ padding: '4px 10px', fontSize: 12.5 }} onClick={() => edit(k)}>Edit</button>}
                </div>
                {open === k && draft && (
                  <div style={{ marginTop: 12, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
                    {[['all', 'Available all day'], ['hours', 'Only certain hours'], ['off', 'Unavailable']].map(([v, l]) => (
                      <label key={v} style={{ fontSize: 13.5, display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}><input type="radio" name={'av' + k} checked={draft.type === v} onChange={() => setDraft(x => ({ ...x, type: v }))} /> {l}</label>
                    ))}
                    {draft.type === 'hours' && <span style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                      <input type="time" style={{ ...edInput, width: 130 }} value={draft.start} onChange={e => setDraft(x => ({ ...x, start: e.target.value }))} /> to
                      <input type="time" style={{ ...edInput, width: 130 }} value={draft.end} onChange={e => setDraft(x => ({ ...x, end: e.target.value }))} />
                    </span>}
                    <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
                      {err && <span style={{ fontSize: 12.5, color: 'var(--danger)' }}>{err}</span>}
                      <button className="btn btn-ghost" disabled={busy} onClick={() => setOpen(null)}>Cancel</button>
                      <button className="btn btn-primary" disabled={busy} onClick={save}><Icon name="check" /> {busy ? 'Saving…' : 'Save'}</button>
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

Object.assign(window, { PersonalPanel, EmploymentPanel, AvailabilityPanel, saveAvailability, availLabel, availSummary, availConflictText, useRegProfile, edTime, edHrs });
