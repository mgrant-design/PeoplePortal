/* orgeditor.jsx — edit shared org-config reference data: departments, titles, managers.
   All persist to Cosmos (appState/roster-support) via /api/orgconfig — the SAME
   useOrgSection hook Offices uses. Departments & titles are simple {id,name} lists;
   managers is the set of work emails that get manager-level access (this list is an
   explicit override — rbac.jsx also treats anyone with direct reports as a manager). */

const _oeFld = { width: '100%', padding: '10px 12px', borderRadius: 'var(--r-md)', fontSize: 14, border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none', fontFamily: 'var(--font-body)' };

function OeSaveStatus({ status }) {
  if (status === 'saving') return <span className="mono" style={{ fontSize: 12, color: 'var(--ink-3)' }}>Saving…</span>;
  if (status === 'saved') return <span className="mono" style={{ fontSize: 12, color: 'var(--accent-strong)' }}><Icon name="check" style={{ width: 13, height: 13 }} /> Saved</span>;
  if (status === 'conflict') return <span className="mono" style={{ fontSize: 12, color: 'var(--ink-3)' }}>Reload — changed elsewhere</span>;
  if (status === 'error') return <span className="mono" style={{ fontSize: 12, color: 'var(--ink-3)' }}>Saved locally</span>;
  return null;
}

/* simple {id,name} list editor — used for both departments and titles */
function NameListEditor({ section, singular, canEdit }) {
  const [items, save, status] = useOrgSection(section);
  const [nf, setNf] = useState('');
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState('');

  const exists = (name) => items.some(x => (x.name || '').trim().toLowerCase() === name.toLowerCase());
  const add = () => { const name = nf.trim(); if (!name || exists(name)) return; save([...items, { id: 'new' + Date.now(), name }]); setNf(''); };
  const rename = (id) => { const name = draft.trim(); if (!name) { setEditing(null); return; } save(items.map(x => x.id === id ? { ...x, name } : x)); setEditing(null); };
  const remove = (id) => save(items.filter(x => x.id !== id));

  return (
    <div>
      {canEdit && (
        <div style={{ display: 'flex', gap: 10, marginBottom: 'var(--gap)' }}>
          <input value={nf} onChange={e => setNf(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} placeholder={`Add ${singular}…`} style={{ ..._oeFld, maxWidth: 340 }} />
          <button className="btn btn-primary" disabled={!nf.trim() || exists(nf.trim())} onClick={add}><Icon name="plus" /> Add</button>
          {exists(nf.trim()) && nf.trim() && <span style={{ alignSelf: 'center', fontSize: 12, color: 'var(--ink-3)' }}>Already exists</span>}
        </div>
      )}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {items.length === 0 && <div style={{ padding: 32, textAlign: 'center', color: 'var(--ink-3)', fontSize: 13.5 }}>No {singular}s yet.</div>}
        {items.map((it, i) => (
          <div key={it.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px var(--pad)', borderTop: i ? '1px solid var(--line-soft)' : 'none' }}>
            {editing === it.id ? (
              <>
                <input autoFocus value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') rename(it.id); if (e.key === 'Escape') setEditing(null); }} style={{ ..._oeFld, flex: 1, padding: '6px 10px' }} />
                <button className="btn btn-primary" style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={() => rename(it.id)}>Save</button>
                <button className="btn btn-ghost" style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={() => setEditing(null)}>Cancel</button>
              </>
            ) : (
              <>
                <span style={{ flex: 1, fontSize: 14, fontWeight: 500 }}>{it.name}{it.note && <span style={{ display: 'block', fontSize: 12, fontWeight: 400, color: 'var(--ink-3)', marginTop: 1 }}>{it.note}</span>}</span>
                {canEdit && <button className="btn btn-quiet" style={{ padding: '6px 10px', fontSize: 12.5 }} onClick={() => { setEditing(it.id); setDraft(it.name); }}><Icon name="pen" style={{ width: 14, height: 14 }} /> Rename</button>}
                {canEdit && <button className="btn btn-quiet" style={{ padding: '6px 11px', fontSize: 15, lineHeight: 1, color: 'var(--accent-strong)' }} onClick={() => remove(it.id)} title="Remove">×</button>}
              </>
            )}
          </div>
        ))}
      </div>
      <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{items.length} {singular}{items.length === 1 ? '' : 's'}</span>
        <OeSaveStatus status={status} />
      </div>
    </div>
  );
}

/* manager-access editor — toggles which roster people get manager-level access */
function ManagersEditor({ canEdit }) {
  const [managers, save, status] = useOrgSection('managers');
  const [q, setQ] = useState('');
  const mgrEmails = useMemo(() => new Set(managers.map(m => (m.email || '').toLowerCase())), [managers]);
  const people = useMemo(() => EMPLOYEES.filter(e => e.status === 'Active' && e.workEmail).sort((a, b) => (a.name || '').localeCompare(b.name || '')), []);
  const list = people.filter(e => !q || (e.name || '').toLowerCase().includes(q.toLowerCase()) || (e.workEmail || '').toLowerCase().includes(q.toLowerCase()) || (e.jobTitle || '').toLowerCase().includes(q.toLowerCase()));

  const toggle = (e) => {
    if (!canEdit) return;
    const email = (e.workEmail || '').toLowerCase(); if (!email) return;
    if (mgrEmails.has(email)) save(managers.filter(m => (m.email || '').toLowerCase() !== email));
    else save([...managers, { email: e.workEmail, name: e.name }]);
  };

  return (
    <div>
      <div className="card" style={{ padding: '11px 15px', marginBottom: 'var(--gap)', background: 'var(--accent-softer)', fontSize: 12.5, color: 'var(--ink-2)' }}>
        <Icon name="shield" style={{ width: 14, height: 14, verticalAlign: '-2px', color: 'var(--accent-strong)' }} /> People toggled on here get <b>manager-level access</b> (team visibility, scheduling, approvals) even without direct reports. Anyone who already manages a reporting tree is a manager automatically.
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 'var(--gap)' }}>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, title, email…" style={{ ..._oeFld, maxWidth: 320, padding: '9px 12px', fontSize: 13 }} />
        <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}><b style={{ color: 'var(--ink-2)' }}>{mgrEmails.size}</b> with manager access</span>
      </div>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {list.length === 0 && <div style={{ padding: 32, textAlign: 'center', color: 'var(--ink-3)', fontSize: 13.5 }}>No matching people.</div>}
        {list.map((e, i) => {
          const on = mgrEmails.has((e.workEmail || '').toLowerCase());
          return (
            <div key={e.id || e.workEmail} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px var(--pad)', borderTop: i ? '1px solid var(--line-soft)' : 'none' }}>
              <PhotoAvatar emp={e} size={34} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>{e.name}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>{e.jobTitle || '—'}{e.loc ? ` · ${e.loc}` : ''}</div>
              </div>
              {on && <span className="badge badge-ok" style={{ fontSize: 10.5 }}>Manager access</span>}
              <Toggle on={on} onClick={() => toggle(e)} disabled={!canEdit} />
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}><OeSaveStatus status={status} /></div>
    </div>
  );
}

function ApPicker({ people, exclude = [], onPick, placeholder, disabled }) {
  return (
    <select value="" disabled={disabled} onChange={ev => ev.target.value && onPick(ev.target.value)} style={{ ..._oeFld, maxWidth: 340, padding: '8px 10px', fontSize: 13 }}>
      <option value="">{placeholder}</option>
      {people.filter(e => !exclude.includes(e.workEmail.toLowerCase())).map(e => <option key={e.workEmail} value={e.workEmail.toLowerCase()}>{e.name}{e.jobTitle ? ` — ${e.jobTitle}` : ''}{e.loc ? ` · ${e.loc}` : ''}</option>)}
    </select>
  );
}
function ApChip({ email, emp, canEdit, onRemove, disabled }) {
  const gone = !emp || !window.PD_ACCESS_RULES.isActive(emp);
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 8px 6px 6px', borderRadius: 'var(--r-pill)', border: '1px solid var(--line)', background: 'var(--surface-2)', fontSize: 13 }}>
      {emp && <PhotoAvatar emp={emp} size={24} />}
      <span style={{ fontWeight: 600 }}>{emp ? `${emp.name}${emp.jobTitle ? ' · ' + emp.jobTitle : ''}` : email}</span>
      {gone && <span className="badge badge-warn" style={{ fontSize: 10.5 }}>No longer active</span>}
      {canEdit && <button onClick={onRemove} disabled={disabled} title="Remove" style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--ink-3)', padding: 0, display: 'grid', placeItems: 'center' }}><Icon name="x" style={{ width: 14, height: 14 }} /></button>}
    </span>
  );
}
function ApRow({ title, note, children, first }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 300px) 1fr', gap: 'var(--gap)', padding: '16px var(--pad)', borderTop: first ? 'none' : '1px solid var(--line-soft)', alignItems: note ? 'start' : 'center' }}>
      <div><div style={{ fontWeight: 700, fontSize: 14 }}>{title}</div>{note && <div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 3 }}>{note}</div>}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>{children}</div>
    </div>
  );
}

/* who approves what: one final approver for time off, and a list for offboarding notices,
   job offers and uniform orders, where any one person decides. The uniform list is also
   the Uniform admin column on the Permissions page. Admins edit;
   others read. */
const NO_APPROVERS = { timeoffFinal: '', offboarding: [], offer: [], uniform: [] };
/* offers and uniforms used to hold one address; read that as a list of one */
const asList = (v) => (Array.isArray(v) ? v : (v ? [v] : []));
function ApproversEditor({ canEdit }) {
  const [value, setValue] = useState(() => { const a = { ...NO_APPROVERS, ...((window.HR && window.HR.approvers) || {}) }; return { ...a, offer: asList(a.offer), uniform: asList(a.uniform) }; });
  const [status, setStatus] = useState('idle');
  const [err, setErr] = useState('');
  const people = useMemo(() => EMPLOYEES.filter(e => window.PD_ACCESS_RULES.isActive(e) && e.workEmail).sort((a, b) => (a.name || '').localeCompare(b.name || '')), []);
  const byEmail = useMemo(() => { const m = {}; EMPLOYEES.forEach(e => { if (e.workEmail) m[e.workEmail.toLowerCase()] = e; }); return m; }, []);
  const saving = status === 'saving';
  const save = async (next) => {
    if (saving) return;
    const before = value;
    setValue(next); setStatus('saving'); setErr('');
    try {
      await saveOrgSection('approvers', next);
      setStatus('saved');
      setTimeout(() => setStatus(s => (s === 'saved' ? 'idle' : s)), 1600);
    } catch (e) { setValue(before); setStatus(e.message === 'conflict' ? 'conflict' : 'error'); setErr(e.message); }
  };
  const chip = (em, onRemove) => <ApChip key={em} email={em} emp={byEmail[em]} canEdit={canEdit} onRemove={onRemove} disabled={saving} />;
  const single = (key, placeholder) => value[key]
    ? chip(value[key], () => save({ ...value, [key]: '' }))
    : (canEdit ? <ApPicker people={people} disabled={saving} placeholder={placeholder} onPick={em => save({ ...value, [key]: em })} /> : <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>Nobody set</span>);
  return (
    <div>
      {canEdit && !people.length && <div className="card" style={{ padding: '11px 15px', marginBottom: 'var(--gap)', fontSize: 12.5, color: 'var(--ink-2)' }}>The roster hasn’t loaded, so there’s nobody to pick yet. Reload the page.</div>}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <ApRow first title="Time off — balance check" note="Every time off request comes here first, to confirm the balance and mark it paid or unpaid. Then it goes to the person's manager.">{single('timeoffFinal', 'Choose a person…')}</ApRow>
        <ApRow title="Offboarding notices" note="Any one person on this list approves or denies.">
          {value.offboarding.map(em => chip(em, () => save({ ...value, offboarding: value.offboarding.filter(x => x !== em) })))}
          {canEdit && <ApPicker people={people} disabled={saving} placeholder={value.offboarding.length ? 'Add another person…' : 'Choose a person…'} exclude={value.offboarding} onPick={em => save({ ...value, offboarding: [...value.offboarding, em] })} />}
          {!canEdit && !value.offboarding.length && <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>Nobody set</span>}
        </ApRow>
        <ApRow title="Job offers" note="Any one person on this list approves and sends an offer.">
          {value.offer.map(em => chip(em, () => save({ ...value, offer: value.offer.filter(x => x !== em) })))}
          {canEdit && <ApPicker people={people} disabled={saving} placeholder={value.offer.length ? 'Add another person…' : 'Choose a person…'} exclude={value.offer} onPick={em => save({ ...value, offer: [...value.offer, em] })} />}
          {!canEdit && !value.offer.length && <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>Nobody set</span>}
        </ApRow>
        <ApRow title="Uniform orders" note="Any one person on this list approves orders, sends them to the vendor and sets prices.">
          {value.uniform.map(em => chip(em, () => save({ ...value, uniform: value.uniform.filter(x => x !== em) })))}
          {canEdit && <ApPicker people={people} disabled={saving} placeholder={value.uniform.length ? 'Add another person…' : 'Choose a person…'} exclude={value.uniform} onPick={em => save({ ...value, uniform: [...value.uniform, em] })} />}
          {!canEdit && !value.uniform.length && <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>Nobody set</span>}
        </ApRow>
      </div>
      <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{canEdit ? 'Changes save as you make them.' : 'Only an administrator can change approvers.'}</span>
        {status === 'error'
          ? <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--danger)' }}>Not saved ({err})</span>
          : <OeSaveStatus status={status} />}
      </div>
    </div>
  );
}

/* People whose manager is recorded two different ways. The profile shows a name, but requests
   go to whoever the manager's email points at — so the two being different means a request
   goes to someone the person does not think is their manager. Each row shows both and fixes it
   in one click, or lets you pick the right person. */
const RL_WHY = {
  disagree: (r) => `Profile says ${r.shown}, but requests go to ${r.emailName}`,
  nowhere: (r) => `Requests go to ${r.email}, who is not an active person on the roster${r.shown ? '; profile says ' + r.shown : ''}`,
  noEmail: (r) => `Profile says ${r.shown}, but no manager is set, so requests have nowhere to go`,
  unnamed: (r) => `Requests go to ${r.emailName}, but the profile shows no manager name`,
};
function ReportingLinesEditor({ canEdit }) {
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState({});
  const [picked, setPicked] = useState({});
  const issues = useMemo(() => window.PD_ACCESS_RULES.reportingIssues(EMPLOYEES), [tick]);
  const fix = async (r, email) => {
    setBusy(r.id); setErr(e => ({ ...e, [r.id]: '' }));
    try {
      const saved = await saveEmpRecord({ action: 'update', id: r.id, patch: { managerEmail: email } });
      const emp = EMPLOYEES.find(e => e.id === r.id) || {};
      applyEmpToRoster(deriveEmp({ ...emp, ...saved }));
      setTick(t => t + 1);
    } catch (e) { setErr(x => ({ ...x, [r.id]: e.message || 'Not saved' })); }
    setBusy('');
  };
  return (
    <div>
      <p style={{ fontSize: 13.5, color: 'var(--ink-2)', margin: '0 0 var(--gap)', maxWidth: 680 }}>Who someone reports to is set by their manager’s email — it decides who approves their requests and whose team they are on. These people have a manager name on their profile that doesn’t match it. Requests already waiting stay with the person they were sent to.</p>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {issues.length === 0 && <div style={{ padding: 32, textAlign: 'center', color: 'var(--ink-3)', fontSize: 13.5 }}>Everyone’s manager name matches their manager email.</div>}
        {issues.map((r, i) => {
          const sel = picked[r.id] || '';
          return (
            <div key={r.id} style={{ padding: '13px var(--pad)', borderTop: i ? '1px solid var(--line-soft)' : 'none' }}>
              <div style={{ fontWeight: 600, fontSize: 14 }}>{r.name}</div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 2 }}>{RL_WHY[r.kind](r)}</div>
              {canEdit && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 9 }}>
                  {r.suggestion && <button className="btn btn-primary" style={{ padding: '6px 12px', fontSize: 12.5 }} disabled={!!busy} onClick={() => fix(r, r.suggestion.email)}>Use {r.suggestion.name}</button>}
                  {r.emailName && <button className="btn btn-ghost" style={{ padding: '6px 12px', fontSize: 12.5 }} disabled={!!busy} onClick={() => fix(r, r.email)}>{r.kind === 'unnamed' ? 'Show ' + r.emailName : 'Keep ' + r.emailName}</button>}
                  <ManagerSelect value={sel} selfId={r.id} style={{ ..._oeFld, maxWidth: 260, padding: '6px 10px', fontSize: 12.5 }} onChange={v => setPicked(p => ({ ...p, [r.id]: v }))} />
                  <button className="btn btn-ghost" style={{ padding: '6px 12px', fontSize: 12.5 }} disabled={!sel || !!busy} onClick={() => fix(r, sel)}>Set</button>
                  {busy === r.id && <span className="mono" style={{ fontSize: 12, color: 'var(--ink-3)' }}>Saving…</span>}
                </div>
              )}
              {err[r.id] && <div style={{ fontSize: 12.5, color: 'var(--danger)', marginTop: 6 }}>{err[r.id]}</div>}
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 10, fontSize: 12, color: 'var(--ink-3)' }}>{issues.length} {issues.length === 1 ? 'person' : 'people'} to check</div>
    </div>
  );
}

/* which uniforms each job title chooses from. Whether one person may order at all is the
   Uniforms switch on the Permissions page. Admins edit; others read. */
function GroupSelect({ value, auto, label, disabled, onChange }) {
  return (
    <select value={value} aria-label={label} disabled={disabled} onChange={ev => onChange(ev.target.value)} style={{ ..._oeFld, width: 250, maxWidth: '100%', padding: '8px 10px', fontSize: 13 }}>
      <option value="">{auto}</option>
      {Object.values(PD_UNIFORMS.GROUPS).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
    </select>
  );
}
function UniformsEditor({ canEdit }) {
  const U = PD_UNIFORMS;
  const [value, setValue] = useState(() => U.cleanSetting(window.HR && window.HR.uniforms));
  const [status, setStatus] = useState('idle');
  const [err, setErr] = useState('');
  const people = useMemo(() => EMPLOYEES.filter(e => window.PD_ACCESS_RULES.isActive(e) && e.workEmail).sort((a, b) => (a.name || '').localeCompare(b.name || '')), []);
  const titles = useMemo(() => {
    const m = new Map();
    const at = (name) => { const k = String(name || '').trim().toLowerCase(); if (!k) return null; if (!m.has(k)) m.set(k, { key: k, name: String(name).trim(), staff: [] }); return m.get(k); };
    ((window.HR && window.HR.titles) || []).forEach(t => at(t.name));
    people.forEach(e => { const t = at(e.jobTitle); if (t) t.staff.push(e); });
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [people]);
  const saving = status === 'saving';
  const save = async (next) => {
    if (saving) return;
    const before = value;
    setErr('');
    try {
      const clean = U.cleanSetting(next);
      setValue(clean); setStatus('saving');
      await saveOrgSection('uniforms', clean);
      setStatus('saved');
      setTimeout(() => setStatus(s => (s === 'saved' ? 'idle' : s)), 1600);
    } catch (e) { setValue(before); setStatus(e.message === 'conflict' ? 'conflict' : 'error'); setErr(e.message); }
  };
  const choose = (key, g) => { const titles = { ...value.titles }; if (g) titles[key] = g; else delete titles[key]; save({ ...value, titles }); };
  /* what a title comes to when nobody has chosen a group for it */
  const autoText = (t) => {
    const found = [...new Set((t.staff.length ? t.staff : [{ jobTitle: t.name }]).map(e => U.uniformRole({ jobTitle: e.jobTitle, department: e.department })))];
    return 'Automatic: ' + (found.length > 1 ? 'depends on department' : U.GROUPS[found[0]].name);
  };
  const head = (t, note) => <div style={{ margin: '0 0 10px' }}><h3 style={{ fontSize: 15.5 }}>{t}</h3><div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 3 }}>{note}</div></div>;
  const row = { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '11px var(--pad)' };
  return (
    <div>
      <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 'calc(var(--gap) * 1.5)' }}>
        <ApRow first title="Dental assistants" note="Free every year. They pay for anything extra."><span style={{ fontSize: 13.5 }}>Full-time: 2 tops, 2 pants, 2 undershirts, 1 jacket. Part-time: 1 of each.</span></ApRow>
        <ApRow title="Front desk" note="Free once, when hired. No logo or name. They can buy the full-zip jacket."><span style={{ fontSize: 13.5 }}>Full-time: 2 shirts, 2 blazers. Part-time: 1 of each.</span></ApRow>
        <ApRow title="Other staff" note="Nothing free. Paid by payroll deduction."><span style={{ fontSize: 13.5 }}>Full-zip jacket</span></ApRow>
        <ApRow title="Prices" note="Set by uniform admins."><span style={{ fontSize: 13.5 }}>On the Uniforms page, under Prices</span></ApRow>
      </div>

      {head('Job titles', 'The title decides which uniforms a person chooses from. Automatic goes by the words in their title and department. To stop one person ordering, turn off Order uniforms on the Permissions page.')}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {titles.map((t, i) => (
          <div key={t.key} style={{ ...row, borderTop: i ? '1px solid var(--line-soft)' : 'none' }}>
            <div style={{ flex: 1, minWidth: 160 }}><div style={{ fontWeight: 600, fontSize: 13.5 }}>{t.name}</div><div style={{ fontSize: 12, color: 'var(--ink-3)' }}>{t.staff.length} {t.staff.length === 1 ? 'person' : 'people'}</div></div>
            <GroupSelect value={value.titles[t.key] || ''} auto={autoText(t)} label={'Uniforms for ' + t.name} disabled={!canEdit || saving} onChange={g => choose(t.key, g)} />
          </div>
        ))}
      </div>
      <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, position: 'sticky', bottom: 0, background: 'var(--bg)', padding: '8px 0' }}>
        <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{canEdit ? 'Changes save as you make them.' : 'Only an administrator can change these.'}</span>
        {status === 'error' ? <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--danger)' }}>Not saved ({err})</span> : <OeSaveStatus status={status} />}
      </div>
    </div>
  );
}

/* what the new hire forms need from the company: the weekday people are paid, for the pay notice, and the
   policies each new hire is emailed. Admins and HR edit. */
function NewHireFormsEditor({ canEdit }) {
  const [value, setValue] = useState(() => ({ ...((window.HR && window.HR.newHireForms) || {}) }));
  const [status, setStatus] = useState('idle');
  const [err, setErr] = useState('');
  const saving = status === 'saving';
  const save = async (next) => {
    if (saving) return;
    const before = value;
    setValue(next); setStatus('saving'); setErr('');
    try {
      const { newHireForms } = await saveOrgSection('newHireForms', next);
      if (window.HR) window.HR.newHireForms = newHireForms;
      setValue(newHireForms); setStatus('saved');
      setTimeout(() => setStatus(s => (s === 'saved' ? 'idle' : s)), 1600);
    } catch (e) { setValue(before); setStatus(e.message === 'conflict' ? 'conflict' : 'error'); setErr('Not saved (' + e.message + ')'); }
  };
  const pick = (key, f) => {
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) { setStatus('error'); setErr('That file is larger than 10 MB'); return; }
    const r = new FileReader();
    r.onload = () => save({ ...value, [key]: { name: f.name, contentBase64: String(r.result).split(',')[1] } });
    r.onerror = () => { setStatus('error'); setErr('That file could not be read'); };
    r.readAsDataURL(f);
  };
  const view = (key) => {
    const w = window.open('', '_blank');
    pdApi('/api/orgconfig', { query: { file: key } })
      .then(f => { const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(f.data), c => c.charCodeAt(0))], { type: f.type })); if (w) w.location = url; else window.location = url; })
      .catch(e => { if (w) w.close(); setStatus('error'); setErr('Couldn’t open it (' + e.message + ')'); });
  };
  /* the weekday people are paid comes from the payday */
  const payday = value.payday || '';
  const typed = (key, title, type, beside) => (
    <ApRow first={key === 'payDate'} title={title}>
      {beside && <span style={{ fontSize: 13.5, color: 'var(--ink-2)' }}>{beside}</span>}
      {canEdit
        ? <input key={value[key] || ''} type={type} inputMode={type === 'text' ? 'numeric' : undefined} defaultValue={value[key] || ''} aria-label={title} onBlur={e => { if (e.target.value !== (value[key] || '')) save({ ...value, [key]: e.target.value }); }} style={{ ..._oeFld, width: 170, maxWidth: '100%', padding: '8px 10px', fontSize: 13 }} />
        : <span style={{ fontSize: 13.5 }}>{value[key] || 'None'}</span>}
    </ApRow>
  );
  const file = (key, title) => (
    <ApRow title={title}>
      {value[key] && (canEdit
        ? <a href="#" onClick={e => { e.preventDefault(); view(key); }} style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--accent-strong)', overflowWrap: 'anywhere' }}>{value[key].name}</a>
        : <span style={{ fontSize: 13.5 }}>{value[key].name}</span>)}
      {canEdit && <label className="btn btn-ghost" style={{ padding: '6px 14px', fontSize: 13, cursor: 'pointer' }}>{value[key] ? 'Replace' : 'Add File'}<input type="file" accept=".pdf" aria-label={title} onChange={e => { pick(key, e.target.files[0]); e.target.value = ''; }} style={{ display: 'none' }} /></label>}
      {!canEdit && !value[key] && <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>None</span>}
    </ApRow>
  );
  return (
    <div>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {typed('payDate', 'Last Payday', 'date', payday)}
        {typed('periodEnd', 'Last Day of That Pay Period', 'date')}
        {typed('ein', 'Employer Identification Number (EIN)', 'text')}
        {file('handbook', 'Employee Handbook')}
        {file('privacy', 'Patient Privacy Policy')}
      </div>
      <div style={{ marginTop: 10, minHeight: 18, display: 'flex', justifyContent: 'flex-end' }}>
        {status === 'error' ? <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--danger)' }}>{err}</span> : <OeSaveStatus status={status} />}
      </div>
    </div>
  );
}

function OrgEditor({ access }) {
  const canEdit = access.caps.manageUsers || access.caps.viewAll;
  const [tab, setTab] = useState('Departments');
  const TABS = ['Departments', 'Titles', 'Managers', 'Time Off Types', 'New Hire Forms', 'Uniforms', 'Approvers', 'Skills', 'Reporting lines'];

  return (
    <div className="fade-in">
      <h1 style={{ fontSize: 'clamp(22px,3vw,28px)' }}>Organization</h1>

      <div style={{ display: 'flex', gap: 4, marginBottom: 'var(--gap)', borderBottom: '1px solid var(--line)' }}>
        {TABS.map(tb => (
          <button key={tb} onClick={() => setTab(tb)} style={{ border: 'none', background: 'none', padding: '10px 16px', fontSize: 14, fontWeight: 600, cursor: 'pointer', color: tab === tb ? 'var(--accent-strong)' : 'var(--ink-3)', borderBottom: `2px solid ${tab === tb ? 'var(--accent)' : 'transparent'}`, marginBottom: -1 }}>{tb}</button>
        ))}
      </div>

      {tab === 'Departments' && <NameListEditor section="departments" singular="department" canEdit={canEdit} />}
      {tab === 'Titles' && <NameListEditor section="titles" singular="title" canEdit={canEdit} />}
      {tab === 'Managers' && <ManagersEditor canEdit={canEdit} />}
      {tab === 'Approvers' && <ApproversEditor canEdit={!!access.flags.isAdmin} />}
      {tab === 'Uniforms' && <UniformsEditor canEdit={!!access.flags.isAdmin} />}
      {tab === 'New Hire Forms' && <NewHireFormsEditor canEdit={!!(access.flags.isAdmin || access.flags.isHR)} />}
      {tab === 'Reporting lines' && <ReportingLinesEditor canEdit={canEdit} />}
      {tab === 'Time Off Types' && (
        <div>
          <p style={{ fontSize: 13.5, color: 'var(--ink-2)', margin: '0 0 var(--gap)', maxWidth: 640 }}>The kinds of time off a person can choose when they request time off. Renaming or removing one does not change requests already sent.</p>
          <NameListEditor section="timeoffTypes" singular="type" canEdit={canEdit} />
        </div>
      )}
      {tab === 'Skills' && (
        <div>
          <p style={{ fontSize: 13.5, color: 'var(--ink-2)', margin: '0 0 var(--gap)', maxWidth: 640 }}>The skills a manager can mark on a person’s Skills tab. A shift someone offers for a swap goes only to people who hold every skill that person holds. Only an administrator changes this list.</p>
          <NameListEditor section="skills" singular="skill" canEdit={!!access.flags.isAdmin} />
        </div>
      )}
    </div>
  );
}

Object.assign(window, { OrgEditor });
