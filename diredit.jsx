/* diredit.jsx — Directory editor: the whole roster as an editable table, for fixing many
   records in one sitting. Admin and HR only (the app registry decides who sees it).

   Cells edit in place and only build up a list of pending changes; nothing is written until
   "Save" is pressed, and then each changed person is saved through the same roster endpoint
   the single-record form uses, so every rule there still applies. Status is deliberately not
   here: deactivating someone needs a signature and a reason, which belong on their record. */

const DE_FIELDS = [
  { k: 'first', label: 'First name', kind: 'text', w: 140 },
  { k: 'last', label: 'Last name', kind: 'text', w: 150 },
  { k: 'nickname', label: 'Nickname', kind: 'text', w: 130 },
  { k: 'department', label: 'Department', kind: 'list', w: 190 },
  { k: 'jobTitle', label: 'Job title', kind: 'list', w: 210 },
  { k: 'location', label: 'Office', kind: 'list', w: 170 },
  { k: 'status', label: 'Status', kind: 'select', options: ['Active', 'On Leave', 'Suspended', 'Terminated'], w: 130 },
  { k: 'leaveType', label: 'Leave type', kind: 'select', options: ['Maternity', 'FMLA', 'Disability', 'Workers Comp'], w: 140 },
  { k: 'employmentType', label: 'Employment', kind: 'select', options: ['Full-time', 'Part-time', 'Per diem'], w: 120 },
  { k: 'mobile', label: 'Cell phone', kind: 'phone', w: 210, min: 190 },
  { k: 'startDate', label: 'Start date', kind: 'date', w: 140 },
  { k: 'termDate', label: 'Term date', kind: 'date', w: 140 },
  { k: 'termReason', label: 'Term reason', kind: 'text', w: 200 },
];
/* a column's width scales with the screen (designed for a 1920px one) and never drops below its floor */
const deColW = f => 'clamp(' + (f.min || Math.round(f.w * 0.62)) + 'px, ' + (f.w / 19.2).toFixed(1) + 'vw, ' + f.w + 'px)';
/* statuses that deactivate someone need a signature, same as on the person's own record */
const DE_SIGNED = ['Terminated', 'Suspended'];
const DE_BULK = DE_FIELDS.filter(f => f.kind !== 'date' && f.k !== 'mobile' && f.k !== 'termReason' && f.kind !== 'text');

function deValue(emp, edits, k) {
  const e = edits[emp.id];
  return e && k in e ? e[k] : (emp[k] || '');
}

function DirectoryEditor({ me, access }) {
  const all = typeof EMPLOYEES === 'undefined' ? [] : EMPLOYEES;
  const [q, setQ] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [dept, setDept] = useState('');
  const [office, setOffice] = useState('');
  const [need, setNeed] = useState('');                 // '' | a quick "needs attention" filter
  const [edits, setEdits] = useState({});               // id → { field: value }
  const [picked, setPicked] = useState({});             // id → true, for the bulk bar
  const [bulkField, setBulkField] = useState('department');
  const [bulkValue, setBulkValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});             // id → message
  const [msg, setMsg] = useState('');
  const [importing, setImporting] = useState(false);
  const [sort, setSort] = useState({ k: 'name', dir: 1 });     // click a column heading to sort by it
  const [sigAsk, setSigAsk] = useState(false);                 // asking for the one signature that covers this save
  const [sigText, setSigText] = useState('');
  const [sigReason, setSigReason] = useState('');
  const [creates, setCreates] = useState([]);           // people the import asked to add: { tmp, line, employee }
  const [createErrors, setCreateErrors] = useState({});
  /* on a smaller screen the least-used columns start hidden so the rest stay readable; the chips above the table bring them back */
  const [hidden, setHidden] = useState(() => {
    const w = window.innerWidth;
    return w < 1250 ? { termDate: true, termReason: true, startDate: true } : w < 1550 ? { termReason: true } : {};
  });
  /* drag a column heading to move it; the order is remembered on this computer */
  const [order, setOrder] = useState(() => {
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem('pd_diredit_cols') || '[]'); } catch (e) {}
    const keys = DE_FIELDS.map(f => f.k);
    return [...saved.filter(k => keys.includes(k)), ...keys.filter(k => !saved.includes(k))];
  });
  const [dragCol, setDragCol] = useState(null);
  const moveCol = (from, to) => {
    if (!from || from === to) return;
    setOrder(cur => { const n = cur.filter(k => k !== from); n.splice(n.indexOf(to), 0, from); try { localStorage.setItem('pd_diredit_cols', JSON.stringify(n)); } catch (e) {} return n; });
  };
  const resetOrder = () => { const n = DE_FIELDS.map(f => f.k); setOrder(n); try { localStorage.removeItem('pd_diredit_cols'); } catch (e) {} };
  const cols = order.map(k => DE_FIELDS.find(f => f.k === k)).filter(f => f && !hidden[f.k]);
  const [tick, setTick] = useState(0);                  // bumped after a save so rows re-read the roster

  /* the lists kept under Organization, else what is already on the roster */
  const listFor = (k) => {
    const kept = k === 'department' ? 'departments' : k === 'jobTitle' ? 'titles' : null;
    const cfg = kept && window.HR && Array.isArray(window.HR[kept]) ? window.HR[kept].map(x => String((x && x.name) || x || '').trim()).filter(Boolean) : [];
    if (cfg.length) return [...new Set(cfg)].sort((a, b) => a.localeCompare(b));
    const set = new Set();
    all.forEach(e => { const v = String(e[k] || '').trim(); if (v && v !== 'Unassigned') set.add(v); });
    return [...set].sort((a, b) => a.localeCompare(b));
  };
  const lists = useMemo(() => ({ department: listFor('department'), jobTitle: listFor('jobTitle'), location: listFor('location') }), [all.length, tick]);
  const onList = (k, v) => !v || !lists[k] || lists[k].includes(v);

  const base = useMemo(() => all.filter(e => showInactive || need === 'noterm' || e.status === 'Active' || e.status === 'On Leave'), [all.length, showInactive, need, tick]);
  const offices = useMemo(() => [...new Set(base.map(e => e.location).filter(Boolean))].sort(), [base]);
  const depts = useMemo(() => [...new Set(base.map(e => e.department).filter(Boolean))].sort(), [base]);

  const NEEDS = [
    ['', 'Everyone'],
    ['employment', 'No employment type', e => !e.employmentType],
    ['mobile', 'No cell phone', e => !e.mobile],
    ['dept', 'No department', e => !e.department],
    ['title', 'No job title', e => !e.jobTitle],
    ['noterm', 'Terminated with no term date', e => e.status === 'Terminated' && !e.termDate],
    ...[['google', 'No Google account'], ['denticon', 'Not matched in Denticon'], ['paychex', 'Not matched in Paychex']]
      .filter(([k]) => ((window.HRDATA || {}).systemsRead || []).includes(k))
      .map(([k, label]) => [k, label, e => e.status !== 'Terminated' && !(e.systems && e.systems[k])]),
    ['offlist', 'Department or title not on the lists', e => !onList('department', e.department) || !onList('jobTitle', e.jobTitle)],
  ];
  const needFn = (NEEDS.find(n => n[0] === need) || [])[2];
  const rows = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return base.filter(e => {
      if (dept && e.department !== dept) return false;
      if (office && e.location !== office) return false;
      if (needFn && !needFn(e)) return false;
      const hay = `${e.name} ${e.nickname || ''} ${e.jobTitle || ''} ${e.department || ''} ${e.workEmail || ''}`.toLowerCase();
      return words.every(w => hay.includes(w));
    }).sort((a, b) => {
      const av = String(sort.k === 'name' ? a.name : a[sort.k] || ''), bv = String(sort.k === 'name' ? b.name : b[sort.k] || '');
      if (!av !== !bv) return av ? -1 : 1;                    // blanks always last
      return av.localeCompare(bv, undefined, { numeric: true }) * sort.dir || (a.name || '').localeCompare(b.name || '');
    });
  }, [base, q, dept, office, need, sort, tick]);

  const setCell = (emp, k, v) => setEdits(cur => {
    const mine = { ...(cur[emp.id] || {}) };
    if (v === (emp[k] || '')) delete mine[k]; else mine[k] = v;
    const next = { ...cur };
    if (Object.keys(mine).length) next[emp.id] = mine; else delete next[emp.id];
    return next;
  });
  const dirtyIds = Object.keys(edits);
  const dirtyCount = dirtyIds.length + creates.length;
  const pickedIds = Object.keys(picked).filter(id => picked[id]);
  const allShown = rows.length > 0 && rows.every(r => picked[r.id]);

  const applyBulk = () => {
    if (!pickedIds.length) return;
    pickedIds.forEach(id => { const emp = all.find(e => e.id === id); if (emp) setCell(emp, bulkField, bulkValue); });
    setMsg(`Set ${DE_FIELDS.find(f => f.k === bulkField).label.toLowerCase()} to “${bulkValue || 'blank'}” on ${pickedIds.length} ${pickedIds.length === 1 ? 'person' : 'people'}. Not saved yet.`);
  };

  const createSig = creates.some(c => DE_SIGNED.includes(c.employee.status));
  const needsSig = createSig || dirtyIds.some(id => { const st = edits[id] && edits[id].status; const emp = all.find(e => e.id === id); return st && emp && st !== emp.status && (DE_SIGNED.includes(st) || DE_SIGNED.includes(emp.status)); });
  const myName = (me && `${me.first || ''} ${me.last || ''}`.trim()) || '';
  const sigOk = !!sigText.trim() && (!myName || deFold(sigText) === deFold(myName));
  const startSave = () => { if (saving || !dirtyCount) return; if (needsSig) { setSigAsk(true); return; } save(); };
  const save = async (signature, reason) => {
    if (saving || !dirtyCount) return;
    setSigAsk(false);
    setSaving(true); setMsg(''); setErrors({});
    let ok = 0; const bad = {}, cbad = {};
    for (const c of creates) {
      try {
        const cSigned = DE_SIGNED.includes(c.employee.status);
        const saved = await saveEmpRecord({ action: 'create', employee: c.employee, ...(cSigned && signature ? { signature } : {}) });
        applyEmpToRoster(deriveEmp(saved));
        ok++;
        setCreates(cur => cur.filter(x => x.tmp !== c.tmp));
      } catch (e) { cbad[c.tmp] = e.message || 'Could not add them'; }
    }
    setCreateErrors(cbad);
    for (const id of dirtyIds) {
      const emp = all.find(e => e.id === id);
      if (!emp) continue;
      try {
        const sgn = signature && edits[id].status && edits[id].status !== emp.status && (DE_SIGNED.includes(edits[id].status) || DE_SIGNED.includes(emp.status));
        const saved = await saveEmpRecord({ action: 'update', id, patch: edits[id], ...(sgn ? { signature, reason } : {}) });
        applyEmpToRoster(deriveEmp({ ...emp, ...saved }));
        ok++;
        setEdits(cur => { const n = { ...cur }; delete n[id]; return n; });
      } catch (e) { bad[id] = e.message || 'Could not save'; }
    }
    setErrors(bad); setSaving(false); setTick(t => t + 1);
    const failed = Object.keys(bad).length + Object.keys(cbad).length;
    setMsg(`Saved ${ok} ${ok === 1 ? 'person' : 'people'}.` + (failed ? ` ${failed} could not be saved — the reason is shown beside them.` : ''));
  };
  const discard = () => { if (!dirtyCount || window.confirm('Throw away every change that has not been saved?')) { setEdits({}); setCreates([]); setCreateErrors({}); setErrors({}); setMsg(''); } };

  const inp = { width: '100%', minWidth: 0, padding: '6px 8px', borderRadius: 'var(--r-sm)', fontSize: 'inherit', border: '1px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', fontFamily: 'var(--font-body)' };
  /* ask for a name, add it to the Organization list, then use it */
  const addNew = async (k, use) => {
    const noun = k === 'department' ? 'department' : 'job title';
    const name = (window.prompt('Name of the new ' + noun + ':') || '').trim();
    if (!name) return;
    try { await addToOrgList(k === 'department' ? 'departments' : 'titles', name); setTick(t => t + 1); use(name); }
    catch (e) { window.alert('Could not add it: ' + (e.message === 'conflict' ? 'the list just changed, try again.' : e.message)); }
  };
  const sortHead = (k, label) => (
    <span onClick={() => setSort(cur => cur.k === k ? { k, dir: -cur.dir } : { k, dir: 1 })} style={{ cursor: 'pointer', userSelect: 'none', color: sort.k === k ? 'var(--accent-strong)' : 'inherit' }} title="Click to sort">
      {label}{sort.k === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
    </span>
  );
  const cell = (emp, f) => {
    const v = deValue(emp, edits, f.k);
    const changed = !!(edits[emp.id] && f.k in edits[emp.id]);
    const st = { ...inp, ...(changed ? { borderColor: 'var(--accent)', background: 'var(--accent-softer)' } : {}), ...(f.kind === 'list' && v && !onList(f.k, v) ? { borderColor: 'var(--warn)' } : {}) };
    if (f.kind === 'phone') return <PhoneInput value={v} style={st} onChange={val => setCell(emp, f.k, val)} />;
    if (f.kind === 'text') return <input value={v} onChange={e => setCell(emp, f.k, e.target.value)} style={st} placeholder="—" />;
    if (f.kind === 'date') return <input type="date" value={v} onChange={e => setCell(emp, f.k, e.target.value)} style={st} />;
    if (f.k === 'leaveType' && deValue(emp, edits, 'status') !== 'On Leave') return <span style={{ color: 'var(--ink-3)', padding: '0 8px' }}>—</span>;
    const opts = f.kind === 'select' ? f.options : lists[f.k];
    const canAdd = f.k === 'department' || f.k === 'jobTitle';
    return (
      <select value={v} onChange={e => { if (e.target.value === '__add') addNew(f.k, name => setCell(emp, f.k, name)); else setCell(emp, f.k, e.target.value); }} style={{ ...st, appearance: 'auto' }}>
        <option value="">—</option>
        {v && !opts.includes(v) && <option value={v}>{v}{f.kind === 'list' ? ' (not on the list)' : ''}</option>}
        {opts.map(o => <option key={o} value={o}>{o}</option>)}
        {canAdd && <option value="__add">+ Add a new {f.k === 'department' ? 'department' : 'job title'}…</option>}
      </select>
    );
  };

  const bulkOpts = (DE_FIELDS.find(f => f.k === bulkField) || {}).options || lists[bulkField] || [];

  return (
    <div className="fade-in">
      <div style={{ marginBottom: 14 }}>
        <p style={{ color: 'var(--ink-2)', fontSize: 14.5, maxWidth: 780 }}>
          Fix many records at once. Change cells in the table, then save — nothing is written until you do. Status changes (terminate, suspend) stay on the person’s own record because they need a signature.
        </p>
      </div>

      <div className="card" style={{ padding: 14, marginBottom: 12, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, title, department…" style={{ ...inp, width: 250 }} />
        <select value={dept} onChange={e => setDept(e.target.value)} style={{ ...inp, width: 'auto', appearance: 'auto' }}>
          <option value="">All departments</option>{depts.map(d => <option key={d}>{d}</option>)}
        </select>
        <select value={office} onChange={e => setOffice(e.target.value)} style={{ ...inp, width: 'auto', appearance: 'auto' }}>
          <option value="">All offices</option>{offices.map(d => <option key={d}>{d}</option>)}
        </select>
        <label className="pd-lab" style={{ fontSize: 13, color: 'var(--ink-2)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} /> Include people who have left
        </label>
        <button className="btn btn-ghost" onClick={() => setImporting(true)} style={{ marginLeft: 'auto' }}><Icon name="plus" /> Import a CSV</button>
        <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>{rows.length} shown</span>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {NEEDS.map(([id, label, fn]) => (
          <button key={id} onClick={() => setNeed(id)} className="btn btn-quiet"
            style={{ fontSize: 12.5, fontWeight: 700, padding: '5px 12px', borderRadius: 'var(--r-pill)', border: '1px solid', borderColor: need === id ? 'var(--accent)' : 'var(--line)', background: need === id ? 'var(--accent-soft)' : 'var(--surface)', color: need === id ? 'var(--accent-strong)' : 'var(--ink-2)' }}>
            {label}{fn ? ` (${base.filter(fn).length})` : ''}
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10, fontSize: 12.5 }}>
        <span className="pd-lab" style={{ color: 'var(--ink-3)', fontWeight: 700 }}>Columns:</span>
        <button className="btn btn-quiet" onClick={resetOrder} style={{ fontSize: 12, padding: '3px 9px' }} title="Put the columns back in their standard order">Reset order</button>
        {DE_FIELDS.map(f => (
          <label key={f.k} className="pd-lab" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 9px', borderRadius: 'var(--r-pill)', border: '1px solid var(--line)', background: hidden[f.k] ? 'var(--surface)' : 'var(--accent-soft)', cursor: 'pointer' }}>
            <input type="checkbox" checked={!hidden[f.k]} onChange={() => setHidden(h => ({ ...h, [f.k]: !h[f.k] }))} /> {f.label}
          </label>
        ))}
      </div>

      <div className="card" style={{ padding: 12, marginBottom: 12, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', background: 'var(--surface-2)' }}>
        <b style={{ fontSize: 13 }}>{pickedIds.length} selected</b>
        <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>Set</span>
        <select value={bulkField} onChange={e => { setBulkField(e.target.value); setBulkValue(''); }} style={{ ...inp, width: 'auto', appearance: 'auto' }}>
          {DE_BULK.map(f => <option key={f.k} value={f.k}>{f.label}</option>)}
        </select>
        <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>to</span>
        <select value={bulkValue} onChange={e => { if (e.target.value === '__add') addNew(bulkField, setBulkValue); else setBulkValue(e.target.value); }} style={{ ...inp, width: 'auto', minWidth: 180, appearance: 'auto' }}>
          <option value="">— blank —</option>{bulkOpts.map(o => <option key={o} value={o}>{o}</option>)}
          {(bulkField === 'department' || bulkField === 'jobTitle') && <option value="__add">+ Add a new {bulkField === 'department' ? 'department' : 'job title'}…</option>}
        </select>
        <button className="btn btn-ghost" disabled={!pickedIds.length} onClick={applyBulk}>Apply to selected</button>
      </div>

      {importing && <DirImport all={all} lists={lists} onClose={() => setImporting(false)} onApply={(changes, newPeople) => {
        changes.forEach(c => { const emp = all.find(e => e.id === c.id); if (emp) setCell(emp, c.k, c.value); });
        if (newPeople.length) setCreates(cur => [...cur, ...newPeople.map((n, i) => ({ tmp: 'n' + Date.now() + i, line: n.line, employee: n.employee }))]);
        setImporting(false);
        setMsg(`Added ${changes.length} change${changes.length === 1 ? '' : 's'}${newPeople.length ? ' and ' + newPeople.length + ' new ' + (newPeople.length === 1 ? 'person' : 'people') : ''} from the file. Look them over, then save.`);
      }} />}

      {msg && <div style={{ marginBottom: 10, padding: '9px 12px', borderRadius: 'var(--r-md)', background: 'var(--accent-softer)', fontSize: 13.5 }}>{msg}</div>}

      {sigAsk && (
        <div onClick={() => setSigAsk(false)} style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'oklch(0.3 0.03 250 / 0.45)', display: 'grid', placeItems: 'start center', padding: '10vh 20px' }}>
          <div className="card fade-in" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 460, padding: 22, boxShadow: 'var(--shadow-lg)' }}>
            <h2 style={{ fontSize: 18 }}>Confirm the status changes</h2>
            <p style={{ fontSize: 13.5, color: 'var(--ink-2)', margin: '8px 0 12px' }}>
              {dirtyIds.filter(id => { const st = edits[id] && edits[id].status; const emp = all.find(e => e.id === id); return st && emp && st !== emp.status; }).length} status change(s) in this save. Terminating or suspending someone needs your signature; one signature covers all of them. No one is notified.
            </p>
            <input value={sigText} onChange={e => setSigText(e.target.value)} placeholder={myName ? 'Type your full name: ' + myName : 'Type your full name'} style={{ ...inp, marginBottom: 8, padding: '9px 10px' }} autoFocus />
            <input value={sigReason} onChange={e => setSigReason(e.target.value)} placeholder="Reason (optional, kept in the audit record)" style={{ ...inp, padding: '9px 10px' }} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
              <button className="btn btn-ghost" onClick={() => setSigAsk(false)}>Cancel</button>
              <button className="btn btn-primary" disabled={!sigOk} onClick={() => save(sigText.trim(), sigReason.trim())}><Icon name="check" /> Sign and save</button>
            </div>
          </div>
        </div>
      )}

      {creates.length > 0 && (
        <div className="card" style={{ padding: 12, marginBottom: 12, border: '1.5px solid var(--accent)', background: 'var(--accent-softer)' }}>
          <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 6 }}>New people to add to the roster ({creates.length}) — created when you save</div>
          {creates.map(c => (
            <div key={c.tmp} style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap', padding: '4px 0', fontSize: 13, borderTop: '1px solid var(--line-soft)' }}>
              <b>{c.employee.first} {c.employee.last}</b>
              <span style={{ color: 'var(--ink-3)' }}>{[c.employee.workEmail, c.employee.location, c.employee.department, c.employee.jobTitle, c.employee.employmentType, c.employee.startDate, c.employee.mobile].filter(Boolean).join(' · ')}</span>
              {createErrors[c.tmp] && <span style={{ color: 'oklch(0.5 0.17 25)' }}>{createErrors[c.tmp]}</span>}
              {createErrors[c.tmp] && <input value={c.employee.workEmail || ''} onChange={e => setCreates(cur => cur.map(x => x.tmp === c.tmp ? { ...x, employee: { ...x.employee, workEmail: e.target.value.trim() } } : x))} placeholder="Correct the work email, then Save" style={{ ...inp, width: 260, flex: 'none' }} />}
              <button className="btn btn-quiet" style={{ marginLeft: 'auto', padding: '2px 8px', fontSize: 12 }} onClick={() => setCreates(cur => cur.filter(x => x.tmp !== c.tmp))}>Remove</button>
            </div>
          ))}
        </div>
      )}

      <div className="card" style={{ padding: 0, overflow: 'auto', maxHeight: '64vh' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 'clamp(11.5px, 0.5vw + 5px, 13px)' }}>
          <thead>
            <tr style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--surface-2)' }}>
              <th style={{ padding: '9px 10px', width: 34, borderBottom: '1px solid var(--line)', position: 'sticky', left: 0, zIndex: 3, background: 'var(--surface-2)' }}>
                <input type="checkbox" checked={allShown} onChange={e => { const on = e.target.checked; setPicked(cur => { const n = { ...cur }; rows.forEach(r => { n[r.id] = on; }); return n; }); }} title="Select everyone shown" />
              </th>
              <th style={{ padding: '9px 10px', textAlign: 'left', borderBottom: '1px solid var(--line)', minWidth: 'clamp(130px, 9vw, 190px)', position: 'sticky', left: 34, zIndex: 3, background: 'var(--surface-2)', fontSize: 11.5, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)' }}>{sortHead('name', 'Name')}</th>
              {cols.map(f => <th key={f.k} draggable onDragStart={() => setDragCol(f.k)} onDragEnd={() => setDragCol(null)} onDragOver={e => { if (dragCol) e.preventDefault(); }} onDrop={e => { e.preventDefault(); moveCol(dragCol, f.k); setDragCol(null); }} title="Drag to move this column" style={{ cursor: 'grab', opacity: dragCol === f.k ? 0.4 : 1, padding: '9px 10px', textAlign: 'left', borderBottom: '1px solid var(--line)', minWidth: deColW(f), fontSize: 11.5, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)' }}>{sortHead(f.k, f.label)}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(emp => (
              <tr key={emp.id} style={{ borderBottom: '1px solid var(--line-soft)', background: edits[emp.id] ? 'var(--accent-softer)' : 'transparent' }}>
                <td style={{ padding: '6px 10px', position: 'sticky', left: 0, zIndex: 1, background: edits[emp.id] ? 'var(--accent-softer)' : 'var(--surface)' }}><input type="checkbox" checked={!!picked[emp.id]} onChange={e => setPicked(cur => ({ ...cur, [emp.id]: e.target.checked }))} /></td>
                <td style={{ padding: '6px 10px', position: 'sticky', left: 34, zIndex: 1, background: edits[emp.id] ? 'var(--accent-softer)' : 'var(--surface)' }}>
                  <div style={{ fontWeight: 600 }}>{pdDisplayName({ first: deValue(emp, edits, 'first'), last: deValue(emp, edits, 'last'), nickname: deValue(emp, edits, 'nickname') }) || emp.name}{emp.status !== 'Active' ? <span className="badge badge-todo" style={{ marginLeft: 6 }}>{emp.status}</span> : null}</div>
                  {errors[emp.id] && <div style={{ fontSize: 12, color: 'oklch(0.5 0.17 25)', marginTop: 2 }}>{errors[emp.id]}</div>}
                </td>
                {cols.map(f => <td key={f.k} style={{ padding: '5px 8px' }}>{cell(emp, f)}</td>)}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={cols.length + 2} style={{ padding: 30, textAlign: 'center', color: 'var(--ink-3)' }}>No one matches.</td></tr>}
          </tbody>
        </table>
      </div>

      <div style={{ position: 'sticky', bottom: 0, display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'flex-end', padding: '12px 0', background: 'var(--bg)' }}>
        <span style={{ fontSize: 13, color: 'var(--ink-3)', marginRight: 'auto' }}>{dirtyCount ? `${dirtyCount} ${dirtyCount === 1 ? 'person has' : 'people have'} unsaved changes${creates.length ? ' (' + creates.length + ' new)' : ''}` : 'No unsaved changes'}</span>
        <button className="btn btn-ghost" disabled={!dirtyCount || saving} onClick={discard}>Discard</button>
        <button className="btn btn-primary" disabled={!dirtyCount || saving} onClick={startSave}><Icon name="check" /> {saving ? 'Saving…' : `Save ${dirtyCount || ''} ${dirtyCount === 1 ? 'person' : 'people'}`}</button>
      </div>
    </div>
  );
}

/* ---- CSV import: match a spreadsheet to the roster and propose changes ----
   Nothing is saved here. Matched changes are handed back to the editor as ordinary pending
   edits, so they can be looked over (and corrected) before the Save button writes them. */
function deParseCSV(text) {
  const rows = []; let field = '', row = [], q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; } else field += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (field !== '' || row.length) { row.push(field); rows.push(row); row = []; field = ''; } }
    else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}
const deFold = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
/* 5/17/2021, 05-17-21, 2021-05-17, May 17 2021 → 2021-05-17, or '' */
function deDate(raw) {
  const t = String(raw || '').trim();
  if (!t) return '';
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
  m = t.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
  if (m) { let y = Number(m[3]); if (y < 100) y += y > 40 ? 1900 : 2000; const mo = Number(m[1]), d = Number(m[2]); if (mo > 12 || d > 31) return ''; return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0'); }
  const dt = new Date(t);
  return isNaN(dt) ? '' : dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
}
const DI_GUESS = {
  email: h => /e-?mail/.test(h) && !/personal/.test(h),
  first: h => /^(first|given)/.test(h),
  last: h => /^(last|sur|family)/.test(h),
  name: h => /^(full ?name|name|employee|team ?member)/.test(h),
  start: h => /(start|hire|hired|date of hire)/.test(h),
  phone: h => /(cell|mobile|phone)/.test(h),
  nickname: h => /(nick|preferred|goes by)/.test(h),
  dept: h => /(department|dept)/.test(h),
  title: h => /(job ?title|title|position)/.test(h),
  office: h => /(office|location|site|clinic)/.test(h),
  status: h => /^(employee ?)?(status|emp(loyee)? status)$/.test(h) || /(^|\s)status$/.test(h),
  termDate: h => /(term(ination)?|separation|last day|end) ?(date|day)?/.test(h) && /(date|day)/.test(h),
  termReason: h => /(term(ination)?|separation|leaving|exit) ?(reason|cause|type)/.test(h) || /reason (for )?(leaving|term)/.test(h),
  leaveType: h => /(leave ?type|type of leave|leave reason)/.test(h),
  employment: h => /(employment|emp\.? ?type|ft ?\/? ?pt|full[- ]?time|part[- ]?time)/.test(h) && !/status/.test(h),
};
/* the things an import can fill in: which column role, which roster field, what to call it */
const IMPORT_FIELDS = [
  { role: 'nickname', k: 'nickname', label: 'Nickname', use: 'Nicknames' },
  { role: 'start', k: 'startDate', label: 'Start date', use: 'Start dates' },
  { role: 'phone', k: 'mobile', label: 'Cell phone', use: 'Cell phones' },
  { role: 'dept', k: 'department', label: 'Department', use: 'Departments' },
  { role: 'title', k: 'jobTitle', label: 'Job title', use: 'Job titles' },
  { role: 'office', k: 'location', label: 'Office', use: 'Offices' },
  { role: 'employment', k: 'employmentType', label: 'Employment', use: 'Employment (FT / PT)' },
  { role: 'status', k: 'status', label: 'Status', use: 'Status' },
  { role: 'leaveType', k: 'leaveType', label: 'Leave type', use: 'Leave types' },
  { role: 'termDate', k: 'termDate', label: 'Term date', use: 'Term dates' },
  { role: 'termReason', k: 'termReason', label: 'Term reason', use: 'Term reasons' },
];
/* one value from the file → { value, note } to use, or { error } when it can't be read */
function normImport(role, raw, lists) {
  const t = String(raw || '').trim();
  if (role === 'start') { const d = deDate(t); return d ? { value: d } : { error: 1 }; }
  if (role === 'phone') { const p = cleanPhone(t); return p ? { value: p } : { error: 1 }; }
  if (role === 'nickname') return { value: t.slice(0, 60) };
  if (role === 'termDate') { const d = deDate(t); return d ? { value: d } : { error: 1 }; }
  if (role === 'termReason') return { value: t.slice(0, 120) };
  if (role === 'status') {
    const f = t.toLowerCase().replace(/[^a-z]/g, '');
    if (/^(act|current|employed)/.test(f)) return { value: 'Active' };
    if (/^(term|resign|separat|fired|discharg|quit|former|inactive|left)/.test(f)) return { value: 'Terminated' };
    if (/^susp/.test(f)) return { value: 'Suspended' };
    if (/(leave|loa|matern|fmla|disab|workerscomp)/.test(f)) return { value: 'On Leave' };
    return { error: 1 };
  }
  if (role === 'leaveType') {
    const f = t.toLowerCase().replace(/[^a-z]/g, '');
    if (/(matern|parental|pregnan)/.test(f)) return { value: 'Maternity' };
    if (/fmla/.test(f)) return { value: 'FMLA' };
    if (/(disab|std|ltd)/.test(f)) return { value: 'Disability' };
    if (/(workers|wc|comp)/.test(f)) return { value: 'Workers Comp' };
    return { error: 1 };
  }
  if (role === 'employment') {
    const f = t.toLowerCase().replace(/[^a-z]/g, '');
    if (/^(perdiem|prn|pd|asneeded)/.test(f)) return { value: 'Per diem' };
    if (/^(ft|full)/.test(f)) return { value: 'Full-time' };
    if (/^(pt|part)/.test(f)) return { value: 'Part-time' };
    return { error: 1 };
  }
  const key = role === 'dept' ? 'department' : role === 'title' ? 'jobTitle' : 'location';
  const hit = (lists[key] || []).find(x => deFold(x) === deFold(t));
  if (hit) return { value: hit };
  if (role === 'office') return { error: 1 };      // an office has to be one we already have
  return { value: t, note: ' (not on the list)' };
}

const DI_NICKS = [['robert', 'bob', 'rob', 'bobby'], ['william', 'bill', 'will', 'billy'], ['elizabeth', 'liz', 'beth', 'betty', 'eliza'], ['katherine', 'catherine', 'kate', 'kathy', 'katie'], ['michael', 'mike'], ['jennifer', 'jen', 'jenny'], ['christopher', 'chris'], ['richard', 'rick', 'rich', 'dick'], ['james', 'jim', 'jimmy'], ['joseph', 'joe'], ['thomas', 'tom'], ['margaret', 'maggie', 'peggy', 'meg'], ['patricia', 'pat', 'patty', 'trish'], ['susan', 'sue', 'suzy'], ['daniel', 'dan', 'danny'], ['matthew', 'matt'], ['anthony', 'tony'], ['samantha', 'sam'], ['alexander', 'alex'], ['nicholas', 'nick'], ['stephanie', 'steph'], ['deborah', 'debbie', 'deb'], ['jonathan', 'jon'], ['john', 'johnny', 'jack']];
function deLev(a, b) {
  const m = a.length, n = b.length; if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
/* how alike two first names are: 3 same, 2 nickname / starts alike / one letter off, 0 different */
function deFirstScore(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 3;
  if (DI_NICKS.some(g => g.includes(a) && g.includes(b))) return 2;
  if (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a))) return 2;
  return deLev(a, b) <= 1 && Math.min(a.length, b.length) >= 4 ? 2 : 0;
}
/* the people on the roster a row might be, best first: the same last name (or one letter off) with a similar first name */
function deCandidates(first, last, all) {
  const f = deFold(first), l = deFold(last);
  if (!l) return [];
  return all.map(e => {
    const el = deFold(e.last), ef = deFold(e.first);
    const ls = el === l ? 3 : (l.length >= 4 && deLev(el, l) <= 1 ? 2 : 0);
    if (!ls) return null;
    const fs2 = deFirstScore(f, ef);
    if (f && !fs2) return null;   // a different first name is not a candidate
    return { e, score: ls * 10 + fs2 + (e.status === 'Active' ? 0.5 : 0) };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 6).map(x => x.e);
}

function DirImport({ all, lists, onClose, onApply }) {
  const [grid, setGrid] = useState(null);                // parsed rows, first row = headers
  const [file, setFile] = useState('');
  const [map, setMap] = useState({});                    // role → column index (as string) or ''
  const [use, setUse] = useState({ nickname: true, start: true, phone: true, dept: true, title: true, office: true, employment: true });
  const [overwrite, setOverwrite] = useState(false);
  const [choices, setChoices] = useState({});        // line → empId | 'skip' | 'new'
  const [ticked, setTicked] = useState({});          // line → true, rows ticked for a bulk choice
  const [newInfo, setNewInfo] = useState({});         // line → { email, office } for a row that becomes a new person
  const [err, setErr] = useState('');

  const load = (f) => {
    if (!f) return;
    setErr(''); setFile(f.name);
    const r = new FileReader();
    r.onload = () => {
      const rows = deParseCSV(String(r.result || '').replace(/^\uFEFF/, '')).filter(x => x.some(c => String(c).trim()));
      if (rows.length < 2) { setErr('That file has no data rows.'); setGrid(null); return; }
      const heads = rows[0].map(h => String(h).trim().toLowerCase());
      const m = {};
      Object.keys(DI_GUESS).forEach(role => { const i = heads.findIndex(DI_GUESS[role]); m[role] = i >= 0 ? String(i) : ''; });
      setGrid(rows); setMap(m); setChoices({});
    };
    r.onerror = () => setErr('Could not read that file.');
    r.readAsText(f);
  };

  /* what an import row would change for one person, honouring merge (blanks only) or replace */
  const changesFor = (emp, vals, skipped) => {
    const out = [];
    IMPORT_FIELDS.forEach(f => {
      const raw = vals[f.role];
      if (!use[f.role] || !raw) return;
      const r = normImport(f.role, raw, lists);
      if (r.error) { skipped.push({ who: emp.name, what: f.label.toLowerCase(), raw }); return; }
      const cur = emp[f.k] || '';
      /* everyone starts as Active, so in Merge a status change from Active still counts as filling a blank */
      const fillable = overwrite || !cur || (f.k === 'status' && cur === 'Active');
      if (r.value !== cur && fillable) out.push({ id: emp.id, who: emp.name, k: f.k, label: f.label, from: cur, value: r.value, note: r.note });
    });
    /* a leave type only makes sense for someone who ends up On Leave */
    const st = out.find(x => x.k === 'status');
    const finalStatus = st ? st.value : emp.status;
    return out.filter(x => x.k !== 'leaveType' || finalStatus === 'On Leave');
  };

  const result = useMemo(() => {
    if (!grid) return null;
    const col = role => (map[role] === '' || map[role] == null ? -1 : Number(map[role]));
    const byEmail = new Map(), byName = new Map();
    all.forEach(e => {
      [e.workEmail, e.personalEmail].forEach(x => { const k = String(x || '').trim().toLowerCase(); if (k) byEmail.set(k, e); });
      const k = deFold((e.first || '') + (e.last || '')); if (k) byName.set(k, byName.has(k) ? 'dup' : e);
    });
    const changes = [], unmatched = [], skipped = [], review = [];
    grid.slice(1).forEach((row, i) => {
      const cell = role => (col(role) >= 0 ? String(row[col(role)] || '').trim() : '');
      const vals = {}; IMPORT_FIELDS.forEach(f => { vals[f.role] = cell(f.role); });
      let first = cell('first'), last = cell('last');
      if (!first && !last && cell('name')) {
        const n = cell('name');
        if (n.includes(',')) { const [l, f] = n.split(','); first = f.trim().split(/\s+/)[0] || ''; last = l.trim(); }
        else { const t = n.split(/\s+/); first = t[0] || ''; last = t.length > 1 ? t[t.length - 1] : ''; }
      }
      const who = cell('email') || cell('name') || (first + ' ' + last).trim() || '(blank)';
      let emp = null, why = 'Not found on the roster';
      const em = cell('email').toLowerCase();
      if (em && byEmail.has(em)) emp = byEmail.get(em);
      if (!emp) {
        const hit = deFold(first + last) && byName.get(deFold(first + last));
        if (hit && hit !== 'dup') emp = hit;
        else if (hit === 'dup') why = 'More than one person has that name';
      }
      if (emp) { changesFor(emp, vals, skipped).forEach(c => changes.push(c)); return; }
      const cands = deCandidates(first, last, all);
      if (who === '(blank)') unmatched.push({ line: i + 2, who, why: 'Empty row' });
      else review.push({ line: i + 2, who, why: cands.length && why === 'Not found on the roster' ? 'No exact match — possible matches' : why, cands, vals, first, last, email: cell('email') });
    });
    return { changes, unmatched, skipped, review, rows: grid.length - 1 };
  }, [grid, map, use, overwrite, all.length]);

  /* the rows you resolved by hand, as changes of the same kind */
  const newFor = (r) => newInfo[r.line] || { email: window.PD_ACCESS_RULES.domainAllowed(r.email) ? r.email.toLowerCase() : '', office: (() => { const o = r.vals.office ? normImport('office', r.vals.office, lists) : null; return o && o.value ? o.value : ''; })() };
  const newProblem = (r) => {
    const n = newFor(r);
    if (!r.first || !r.last) return 'Needs a first and a last name';
    if (!window.PD_ACCESS_RULES.domainAllowed(n.email)) return 'Needs a company work email';
    if (all.some(e => String(e.workEmail || '').toLowerCase() === n.email.toLowerCase())) return 'That email is already on the roster';
    if (!n.office) return 'Pick an office';
    return '';
  };
  const picked = useMemo(() => {
    if (!result) return { changes: [], skipped: [], creates: [] };
    const out = [], skipped = [], creates = [];
    result.review.forEach(r => {
      const c = choices[r.line];
      if (!c || c === 'skip') return;
      if (c === 'new') {
        if (newProblem(r)) return;
        const n = newFor(r), emp = { first: r.first, last: r.last, workEmail: n.email.toLowerCase(), location: n.office };
        IMPORT_FIELDS.forEach(f => {
          if (!use[f.role] || !r.vals[f.role] || f.k === 'location') return;
          const v = normImport(f.role, r.vals[f.role], lists);
          if (v.error) skipped.push({ who: r.first + ' ' + r.last, what: f.label.toLowerCase(), raw: r.vals[f.role] }); else emp[f.k] = v.value;
        });
        creates.push({ line: r.line, employee: emp });
        return;
      }
      const emp = all.find(e => e.id === c);
      if (emp) changesFor(emp, r.vals, skipped).forEach(x => out.push(x));
    });
    return { changes: out, skipped, creates };
  }, [result, choices, newInfo, use, overwrite]);
  const allChanges = result ? [...result.changes, ...picked.changes] : [];
  const newPeople = picked.creates;
  const undecided = result ? result.review.filter(r => !choices[r.line]).length : 0;


  const sel = { padding: '6px 8px', borderRadius: 'var(--r-sm)', border: '1px solid var(--line)', background: 'var(--surface)', fontSize: 13, appearance: 'auto' };
  const heads = grid ? grid[0] : [];
  const pick = (role, label) => (
    <label style={{ fontSize: 12.5, display: 'block' }}><div style={{ fontWeight: 700, color: 'var(--ink-3)', textTransform: 'uppercase', fontSize: 10.5, marginBottom: 3 }}>{label}</div>
      <select value={map[role] || ''} onChange={e => setMap(m => ({ ...m, [role]: e.target.value }))} style={{ ...sel, width: '100%' }}>
        <option value="">— not in the file —</option>
        {heads.map((h, i) => <option key={i} value={String(i)}>{h || '(column ' + (i + 1) + ')'}</option>)}
      </select></label>
  );

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'oklch(0.3 0.03 250 / 0.45)', display: 'grid', placeItems: 'start center', overflowY: 'auto', padding: '4vh 20px' }}>
      <div className="card fade-in" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 820, padding: 24, boxShadow: 'var(--shadow-lg)' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
          <h2 style={{ fontSize: 20, flex: 1 }}>Import a CSV</h2>
          <button className="btn btn-quiet" style={{ padding: 7 }} onClick={onClose}><Icon name="x" /></button>
        </div>
        <p style={{ fontSize: 13.5, color: 'var(--ink-2)', marginBottom: 12 }}>
          Choose a CSV (for example an export from your HR app). Each row is matched to someone on the roster by email, or by name when there is no email. Nothing is saved from here: the matches come back as unsaved changes in the table for you to check.
        </p>
        <input type="file" accept=".csv,text/csv" onChange={e => load(e.target.files && e.target.files[0])} />
        {err && <div style={{ marginTop: 10, color: 'oklch(0.5 0.17 25)', fontSize: 13 }}>{err}</div>}

        {grid && result && (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 13, color: 'var(--ink-3)', marginBottom: 8 }}>{file} — {result.rows} rows. Check that each column was matched to the right thing:</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginBottom: 12 }}>
              {pick('email', 'Email')}{pick('name', 'Full name')}{pick('first', 'First name')}{pick('last', 'Last name')}{pick('nickname', 'Nickname')}{pick('start', 'Start date')}{pick('phone', 'Cell phone')}{pick('dept', 'Department')}{pick('title', 'Job title')}{pick('office', 'Office')}{pick('employment', 'Employment (FT / PT)')}{pick('status', 'Status')}{pick('leaveType', 'Leave type')}{pick('termDate', 'Term date')}{pick('termReason', 'Term reason')}
            </div>
            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 13, marginBottom: 12 }}>
              {IMPORT_FIELDS.map(f => <label key={f.role}><input type="checkbox" checked={!!use[f.role]} onChange={e => setUse(u => ({ ...u, [f.role]: e.target.checked }))} /> {f.use}</label>)}
              <span style={{ display: 'flex', gap: 14, alignItems: 'center', paddingLeft: 12, borderLeft: '1px solid var(--line)' }}>
                <label title="Only fill in what is blank on the roster; never touch a value that is already there"><input type="radio" name="dimode" checked={!overwrite} onChange={() => setOverwrite(false)} /> <b>Merge</b> — fill in blanks only</label>
                <label title="Use the file's value even where the roster already has one"><input type="radio" name="dimode" checked={overwrite} onChange={() => setOverwrite(true)} /> <b>Replace</b> — overwrite what's there</label>
              </span>
            </div>

            {result.review.length > 0 && (
              <div style={{ marginBottom: 14, padding: 12, border: '1.5px solid var(--warn)', borderRadius: 'var(--r-md)', background: 'var(--warn-soft)' }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 8 }}>Needs your decision — {result.review.length} row{result.review.length === 1 ? '' : 's'} could not be matched for certain{undecided ? ` (${undecided} not decided yet; they are left out unless you choose)` : ''}</div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '6px 0 8px' }}>
                  <label style={{ fontSize: 12.5 }}><input type="checkbox" checked={result.review.length > 0 && result.review.every(r => ticked[r.line])} onChange={e => setTicked(Object.fromEntries(e.target.checked ? result.review.map(r => [r.line, true]) : []))} /> Select all</label>
                  <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{result.review.filter(r => ticked[r.line]).length} selected</span>
                  <button className="btn btn-quiet" style={{ fontSize: 12.5, padding: '4px 10px' }} disabled={!result.review.some(r => ticked[r.line])} onClick={() => setChoices(c => { const n = { ...c }; result.review.forEach(r => { if (ticked[r.line]) n[r.line] = 'new'; }); return n; })}>Add selected as new people</button>
                  <button className="btn btn-quiet" style={{ fontSize: 12.5, padding: '4px 10px' }} disabled={!result.review.some(r => ticked[r.line])} onClick={() => setChoices(c => { const n = { ...c }; result.review.forEach(r => { if (ticked[r.line]) n[r.line] = 'skip'; }); return n; })}>Skip selected</button>
                </div>
                {result.review.map(r => {
                  const ch = choices[r.line] || '', n = newFor(r), prob = ch === 'new' ? newProblem(r) : '';
                  const rest = [...all].filter(e => e.status === 'Active' && !r.cands.some(c => c.id === e.id)).sort((x, y) => (x.name || '').localeCompare(y.name || ''));
                  const opt = e => <option key={e.id} value={e.id}>{e.name} — {[e.department, e.location].filter(Boolean).join(', ') || 'no department'}{e.status !== 'Active' ? ' (' + e.status + ')' : ''}{e.mobile ? ' · has phone' : ''}{e.startDate ? ' · has start date' : ''}</option>;
                  return (
                    <div key={r.line} style={{ padding: '7px 0', borderTop: '1px solid var(--line-soft)', fontSize: 13 }}>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                        <input type="checkbox" checked={!!ticked[r.line]} onChange={e => setTicked(t => ({ ...t, [r.line]: e.target.checked }))} title="Select this row" />
                        <div style={{ flex: '1 1 200px' }}><b>{r.who}</b><div style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>Line {r.line} · {r.why}{IMPORT_FIELDS.filter(f => r.vals[f.role]).map(f => ' · ' + f.label.toLowerCase() + ' ' + r.vals[f.role]).join('')}</div></div>
                        <select value={ch} onChange={e => setChoices(c => ({ ...c, [r.line]: e.target.value }))} style={{ ...sel, flex: '1 1 320px' }}>
                          <option value="">— decide —</option>
                          {r.cands.length > 0 && <optgroup label="Possible matches">{r.cands.map(opt)}</optgroup>}
                          <optgroup label="Choose from the roster">{rest.map(opt)}</optgroup>
                          <optgroup label="Or">
                            <option value="new">Create a new roster entry for this person</option>
                            <option value="skip">Skip this row</option>
                          </optgroup>
                        </select>
                      </div>
                      {ch === 'new' && (
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 6, paddingLeft: 4 }}>
                          <input value={n.email} onChange={e => setNewInfo(x => ({ ...x, [r.line]: { ...n, email: e.target.value } }))} placeholder="work email (required)" style={{ ...sel, appearance: 'none', width: 240 }} />
                          <select value={n.office} onChange={e => setNewInfo(x => ({ ...x, [r.line]: { ...n, office: e.target.value } }))} style={sel}>
                            <option value="">— office (required) —</option>{(lists.location || []).map(o => <option key={o} value={o}>{o}</option>)}
                          </select>
                          <span style={{ fontSize: 12, color: prob ? 'oklch(0.5 0.17 25)' : 'var(--ink-3)' }}>{prob || 'Ready — created when you save'}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 6 }}>{allChanges.length} change{allChanges.length === 1 ? '' : 's'}{newPeople.length ? ' and ' + newPeople.length + ' new ' + (newPeople.length === 1 ? 'person' : 'people') : ''} to add ({overwrite ? 'replace' : 'merge, blanks only'})</div>
            <div style={{ maxHeight: 240, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 'var(--r-md)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <tbody>
                  {allChanges.map((c, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid var(--line-soft)' }}>
                      <td style={{ padding: '5px 10px', fontWeight: 600 }}>{c.who}</td>
                      <td style={{ padding: '5px 10px', color: 'var(--ink-3)' }}>{c.label}</td>
                      <td style={{ padding: '5px 10px', color: 'var(--ink-3)' }}>{c.from || '(blank)'}</td>
                      <td style={{ padding: '5px 10px' }}>→ <b>{c.value}</b>{c.note ? <span style={{ color: 'var(--warn)' }}>{c.note}</span> : null}</td>
                    </tr>
                  ))}
                  {newPeople.map((c, i) => (
                    <tr key={'n' + i} style={{ borderBottom: '1px solid var(--line-soft)', background: 'var(--accent-softer)' }}>
                      <td style={{ padding: '5px 10px', fontWeight: 600 }}>{c.employee.first} {c.employee.last}</td>
                      <td style={{ padding: '5px 10px', color: 'var(--ink-3)' }}>New person</td>
                      <td style={{ padding: '5px 10px', color: 'var(--ink-3)' }} colSpan={2}>{[c.employee.workEmail, c.employee.location, c.employee.department, c.employee.jobTitle, c.employee.employmentType, c.employee.startDate, c.employee.mobile].filter(Boolean).join(' · ')}</td>
                    </tr>
                  ))}
                  {!allChanges.length && !newPeople.length && <tr><td style={{ padding: 14, color: 'var(--ink-3)' }}>Nothing to change with these settings.</td></tr>}
                </tbody>
              </table>
            </div>
            {result.skipped.length > 0 && <details style={{ marginTop: 10, fontSize: 12.5 }}><summary>{result.skipped.length} value{result.skipped.length === 1 ? '' : 's'} skipped because they could not be read</summary>
              {result.skipped.map((x, i) => <div key={i} style={{ color: 'var(--ink-2)' }}>{x.who} — {x.what}: “{x.raw}”</div>)}</details>}
            {result.unmatched.length > 0 && <details style={{ marginTop: 8, fontSize: 12.5 }}><summary>{result.unmatched.length} row{result.unmatched.length === 1 ? '' : 's'} not matched to anyone</summary>
              {result.unmatched.map((x, i) => <div key={i} style={{ color: 'var(--ink-2)' }}>Line {x.line}: {x.who} — {x.why}</div>)}</details>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
              <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
              <button className="btn btn-primary" disabled={!allChanges.length && !newPeople.length} onClick={() => onApply(allChanges, newPeople)}><Icon name="check" /> Add {allChanges.length} change{allChanges.length === 1 ? '' : 's'}{newPeople.length ? ' and ' + newPeople.length + ' new ' + (newPeople.length === 1 ? 'person' : 'people') : ''} to the table</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* The Directory page: the directory everyone reads, and for admins and HR a second tab with the editor. */
function DirectoryPage({ directory, canEdit, me, access, startOn }) {
  const [tab, setTab] = useState(canEdit && startOn === 'editor' ? 'editor' : 'directory');
  /* the editor is a wide table, so it takes the full width of the screen */
  useEffect(() => {
    if (tab !== 'editor') return;
    document.documentElement.classList.add('pd-page-wide');
    return () => document.documentElement.classList.remove('pd-page-wide');
  }, [tab]);
  if (!canEdit) return <div className="pd-plain">{directory}</div>;
  const Tab = ({ id, children }) => (
    <button onClick={() => setTab(id)} style={{ border: 'none', background: 'none', padding: '9px 2px', margin: 0, cursor: 'pointer', fontSize: 14.5, fontWeight: 'var(--dw, 700)', letterSpacing: 'var(--dt, normal)', fontFamily: 'var(--font-display)',
      color: tab === id ? 'var(--accent-strong)' : 'var(--ink-3)', borderBottom: '2.5px solid ' + (tab === id ? 'var(--accent)' : 'transparent') }}>{children}</button>
  );
  return (
    <div className="pd-plain">
      <div style={{ display: 'flex', gap: 20, borderBottom: '1px solid var(--line)', marginBottom: 18 }}>
        <Tab id="directory">People</Tab>
        <Tab id="editor">Editor</Tab>
      </div>
      {tab === 'editor' ? <DirectoryEditor me={me} access={access} /> : directory}
    </div>
  );
}

Object.assign(window, { DirectoryEditor, DirectoryPage });
