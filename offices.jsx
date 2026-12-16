/* offices.jsx — view all offices + add a new one. Headcount per office from live data. */

function Offices({ access }) {
  // Offices persist to Cosmos (appState/roster-support) via /api/orgconfig.
  const [offices, saveOffices, saveStatus] = useOrgSection('offices');
  const [adding, setAdding] = useState(false);
  const counts = useMemo(() => { const m = {}; EMPLOYEES.forEach(e => { if (e.status === 'Active') m[e.loc] = (m[e.loc] || 0) + 1; }); return m; }, []);
  const canEdit = access.caps.manageUsers || access.caps.viewAll;

  const [editId, setEditId] = useState(null);
  const add = (f) => { saveOffices([...offices, { id: 'new' + Date.now(), ...f }]); setAdding(false); };
  const update = (f) => { saveOffices(offices.map(o => o.id === editId ? { ...o, ...f } : o)); setEditId(null); };

  return (
    <div className="fade-in">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
        <div>
          <h1 style={{ fontSize: 'clamp(22px,3vw,28px)' }}>Offices</h1>
          <p style={{ color: 'var(--ink-2)', fontSize: 14.5, marginTop: 6 }}>{offices.length} locations · {Object.values(counts).reduce((a, b) => a + b, 0)} active staff across all offices</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {saveStatus === 'saving' && <span className="mono" style={{ fontSize: 12, color: 'var(--ink-3)' }}>Saving…</span>}
          {saveStatus === 'saved' && <span className="mono" style={{ fontSize: 12, color: 'var(--accent-strong)' }}><Icon name="check" style={{ width: 13, height: 13 }} /> Saved</span>}
          {saveStatus === 'conflict' && <span className="mono" style={{ fontSize: 12, color: 'var(--ink-3)' }}>Reload — changed elsewhere</span>}
          {saveStatus === 'error' && <span className="mono" style={{ fontSize: 12, color: 'var(--ink-3)' }}>Saved locally</span>}
          {canEdit && <button className="btn btn-primary" onClick={() => { setEditId(null); setAdding(a => !a); }}><Icon name="plus" /> Add Office</button>}
        </div>
      </div>

      {adding && (
        <div className="card fade-in" style={{ padding: 'var(--pad)', marginBottom: 'var(--gap)', borderColor: 'var(--accent)' }}>
          <OfficeForm title="New Office" submitLabel="Add Office" onCancel={() => setAdding(false)} onSubmit={add} />
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: 'var(--gap)' }}>
        {offices.map(o => {
          const n = counts[normLoc(o.name)] || counts[o.name] || 0;
          if (o.id === editId) return (
            <div key={o.id} className="card fade-in" style={{ padding: 'var(--pad)', borderColor: 'var(--accent)', gridColumn: '1 / -1' }}>
              <OfficeForm title={`Edit ${o.name || 'Office'}`} submitLabel="Save" initial={o} onCancel={() => setEditId(null)} onSubmit={update} />
            </div>
          );
          return (
            <div key={o.id} className="card" style={{ padding: 'var(--pad)' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ width: 42, height: 42, borderRadius: 'var(--r-md)', flex: 'none', display: 'grid', placeItems: 'center', background: 'var(--accent-soft)', color: 'var(--accent-strong)' }}><Icon name="building" style={{ width: 22, height: 22 }} /></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>{o.name}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 2 }}>{[o.city, o.state].filter(Boolean).join(', ') || o.address || '—'}</div>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 14, fontSize: 13, color: 'var(--ink-2)' }}>
                {o.address && <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Icon name="pin" style={{ width: 14, height: 14, color: 'var(--ink-3)', flex: 'none' }} /> {o.address}{o.zip ? ` · ${o.zip}` : ''}</div>}
                {o.phone && <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Icon name="phone" style={{ width: 14, height: 14, color: 'var(--ink-3)', flex: 'none' }} /> {o.phone}</div>}
                {o.email && <div style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}><Icon name="mail" style={{ width: 14, height: 14, color: 'var(--ink-3)', flex: 'none' }} /> <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.email}</span></div>}
                {o.parking && <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><Icon name="car" style={{ width: 14, height: 14, color: 'var(--ink-3)', flex: 'none', marginTop: 2 }} /> {o.parking}</div>}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--line-soft)' }}>
                <span className="badge badge-prog"><Icon name="users" /> {n} active</span>
                {canEdit && <button className="btn btn-quiet" style={{ padding: '6px 10px', fontSize: 12.5 }} onClick={() => { setAdding(false); setEditId(o.id); }}><Icon name="pen" style={{ width: 14, height: 14 }} /> Edit</button>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const OFFICE_BLANK = { name: '', address: '', city: '', state: 'NY', zip: '', phone: '', email: '', parking: '' };

function OfficeForm({ title, submitLabel, initial, onCancel, onSubmit }) {
  const [f, setF] = useState(() => ({ ...OFFICE_BLANK, ...(initial || {}) }));
  const set = (k, v) => setF(s => ({ ...s, [k]: v }));
  const fld = { width: '100%', padding: '10px 12px', borderRadius: 'var(--r-md)', fontSize: 14, border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none', fontFamily: 'var(--font-body)' };
  const lbl = { display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, fontWeight: 600, color: 'var(--ink-3)' };
  const field = (k, label, extra) => (
    <label style={{ ...lbl, ...(extra && extra.wrap) }}>{label}
      <input value={f[k] || ''} onChange={e => set(k, e.target.value)} placeholder={extra && extra.ph} style={fld} />
    </label>
  );
  const submit = () => {
    const out = {}; Object.keys(OFFICE_BLANK).forEach(k => { out[k] = String(f[k] || '').trim(); });
    onSubmit(out);
  };
  return (
    <>
      <h3 style={{ fontSize: 16, marginBottom: 14 }}>{title}</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 12 }}>
        {field('name', 'Office Name')}
        {field('address', 'Address')}
        {field('city', 'City')}
        {field('state', 'State')}
        {field('zip', 'ZIP')}
        {field('phone', 'Phone')}
        {field('email', 'Email')}
      </div>
      <label style={{ ...lbl, marginTop: 12 }}>Parking Note
        <input value={f.parking || ''} onChange={e => set('parking', e.target.value)} placeholder="Optional" style={fld} />
      </label>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
        <button className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" disabled={!String(f.name || '').trim()} onClick={submit}><Icon name="check" /> {submitLabel}</button>
      </div>
    </>
  );
}

Object.assign(window, { Offices });
