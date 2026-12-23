/* hradmin.jsx — Reports (headcount analytics) + Admin (user permissions). */

function BarList({ data, max }) {
  const m = max || Math.max(...data.map(d => d[1]), 1);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
      {data.map(([k, n]) => (
        <div key={k}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}><span style={{ fontWeight: 600 }}>{k}</span><span className="mono" style={{ color: 'var(--ink-3)' }}>{n}</span></div>
          <div style={{ height: 7, borderRadius: 99, background: 'var(--surface-2)', overflow: 'hidden' }}><div style={{ height: '100%', width: `${n / m * 100}%`, background: 'var(--accent)', borderRadius: 99 }} /></div>
        </div>
      ))}
    </div>
  );
}

const GROUP_FIELDS = [['department', 'Department'], ['loc', 'Office'], ['status', 'Status'], ['jobTitle', 'Job title'], ['provider', 'Provider']];

function Reports({ access }) {
  const emps = EMPLOYEES;
  const [groupBy, setGroupBy] = useState('department');
  const [statusF, setStatusF] = useState('Active');
  const [provOnly, setProvOnly] = useState(false);

  const rows = useMemo(() => {
    let list = emps;
    if (statusF !== 'All') list = list.filter(e => e.status === statusF);
    if (provOnly) list = list.filter(e => e.provider);
    const m = {};
    list.forEach(e => {
      let k = e[groupBy];
      if (groupBy === 'provider') k = e.provider ? 'Provider' : 'Non-provider';
      k = k || '—';
      m[k] = (m[k] || 0) + 1;
    });
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [emps, groupBy, statusF, provOnly]);

  const total = rows.reduce((a, b) => a + b[1], 0);
  const active = emps.filter(e => e.status === 'Active');
  const offb = window.HR.offboarding || [];
  const term = emps.filter(e => e.status === 'Terminated').length;
  const groupLabel = (GROUP_FIELDS.find(f => f[0] === groupBy) || [])[1];

  const exportCsv = () => {
    const csv = `${groupLabel},Count\n` + rows.map(r => `"${r[0]}",${r[1]}`).join('\n');
    try {
      const blob = new Blob([csv], { type: 'text/csv' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `report-by-${groupBy}.csv`; a.click();
    } catch (e) {}
  };

  const selStyle = { padding: '8px 12px', borderRadius: 'var(--r-md)', border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', fontSize: 13.5, fontWeight: 600, fontFamily: 'var(--font-body)', cursor: 'pointer', outline: 'none' };

  return (
    <div className="fade-in">
      <h1 style={{ fontSize: 'clamp(22px,3vw,28px)', marginBottom: 4 }}>Reports</h1>

      <div className="statgrid" style={{ marginBottom: 'var(--gap)' }}>
        <StatCard icon="users" label="Active employees" value={active.length} />
        <StatCard icon="star" label="Providers" value={active.filter(e => e.provider).length} tone="ok" />
        <StatCard icon="building" label="Offices" value={new Set(active.map(e => e.loc)).size} />
        <StatCard icon="bell" label="Separations (all-time)" value={term + offb.length} tone="warn" />
      </div>

      {/* builder */}
      <div className="card" style={{ padding: 'var(--pad)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: 18, paddingBottom: 16, borderBottom: '1px solid var(--line-soft)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-3)' }}>Group by</span>
            <select value={groupBy} onChange={e => setGroupBy(e.target.value)} style={selStyle}>{GROUP_FIELDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-3)' }}>Status</span>
            <select value={statusF} onChange={e => setStatusF(e.target.value)} style={selStyle}>{['Active', 'All', 'Terminated', 'Suspended'].map(s => <option key={s}>{s}</option>)}</select>
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: 'var(--ink-2)', cursor: 'pointer' }}>
            <input type="checkbox" checked={provOnly} onChange={e => setProvOnly(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} /> Providers only
          </label>
          <button className="btn btn-ghost" style={{ marginLeft: 'auto' }} onClick={exportCsv}><Icon name="doc" /> Export CSV</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.3fr) minmax(0,1fr)', gap: 'calc(var(--gap) + 8px)', alignItems: 'start' }}>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-3)', marginBottom: 12 }}>Headcount by {groupLabel.toLowerCase()} · {total} total</div>
            <BarList data={rows} />
          </div>
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-3)', marginBottom: 12 }}>Table</div>
            <div style={{ border: '1px solid var(--line)', borderRadius: 'var(--r-md)', overflow: 'hidden' }}>
              {rows.map((r, i) => (
                <div key={r[0]} style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 13px', borderTop: i ? '1px solid var(--line-soft)' : 'none', fontSize: 13.5 }}>
                  <span style={{ fontWeight: 500 }}>{r[0]}</span>
                  <span className="mono" style={{ fontWeight: 600 }}>{r[1]} <span style={{ color: 'var(--ink-3)', fontWeight: 400 }}>· {Math.round(r[1] / total * 100)}%</span></span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {!access.caps.payroll && <div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 16, display: 'flex', gap: 7, alignItems: 'center' }}><Icon name="lock" style={{ width: 14, height: 14 }} /> Compensation & payroll reports are restricted to HR and Accounting.</div>}
    </div>
  );
}

function Toggle({ on, onClick, disabled }) {
  return (
    <button onClick={onClick} disabled={disabled} style={{ width: 38, height: 22, borderRadius: 99, border: 'none', position: 'relative', cursor: disabled ? 'not-allowed' : 'pointer', flex: 'none',
      background: on ? 'var(--accent)' : 'var(--line)', opacity: disabled ? 0.5 : 1, transition: 'background .15s' }}>
      <span style={{ position: 'absolute', top: 2, left: on ? 18 : 2, width: 18, height: 18, borderRadius: '50%', background: '#fff', transition: 'left .15s', boxShadow: 'var(--shadow-sm)' }} />
    </button>
  );
}

const PERM_COLS = [['admin', 'Admin'], ['manager', 'Manager'], ['supervisor', 'Supervisor'], ['canPrint', 'Print'], ['canSuspend', 'Suspend'], ['canTerminate', 'Terminate'], ['canDelete', 'Delete'], ['uniforms', 'Order uniforms']];
/* these are on for everyone until turned off; the rest are off until turned on */
const PERM_ON_BY_DEFAULT = ['uniforms'];
const permOn = (u, k) => (PERM_ON_BY_DEFAULT.includes(k) ? u[k] !== false : !!u[k]);

const SAVE_LABEL = { saving: 'Saving…', saved: 'Saved', error: 'Save failed — retry', conflict: 'Someone else saved — reload' };

/* The dialogue shown when "See Everyone" is switched on for someone: company-wide
   everywhere, or only on the pages picked here. Pages come from SEE_ALL_PAGES (rbac.jsx),
   which lists only the pages whose contents are scoped by the visible-people list. */
function SeeEveryoneModal({ name, pages, onCancel, onSave }) {
  const ALL = (typeof SEE_ALL_PAGES !== 'undefined' ? SEE_ALL_PAGES : []);
  const [mode, setMode] = useState(pages && pages.length ? 'pages' : 'global');
  const [picked, setPicked] = useState(() => new Set(pages || []));
  const flip = id => setPicked(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const Radio = ({ v, children }) => (
    <button onClick={() => setMode(v)} style={{ display: 'flex', alignItems: 'center', gap: 9, background: 'none', border: 'none', padding: '7px 0', cursor: 'pointer', textAlign: 'left', width: '100%', color: 'var(--ink)' }}>
      <span style={{ width: 16, height: 16, borderRadius: '50%', border: '2px solid', borderColor: mode === v ? 'var(--accent)' : 'var(--line)', display: 'grid', placeItems: 'center', flex: 'none' }}>
        {mode === v && <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)' }} />}
      </span>
      <span style={{ fontSize: 13.5, fontWeight: 600 }}>{children}</span>
    </button>
  );
  return ReactDOM.createPortal((
    <div onClick={onCancel} style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'oklch(0.3 0.03 250 / 0.4)', display: 'grid', placeItems: 'start center', overflowY: 'auto', padding: 20 }}>
      <div className="card fade-in" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 460, padding: 'clamp(20px,4vw,28px)', boxShadow: 'var(--shadow-lg)' }}>
        <h2 style={{ fontSize: 18 }}>See Everyone</h2>
        <p style={{ color: 'var(--ink-2)', fontSize: 13.5, marginTop: 6 }}>{name} will see every employee, not only their own reports. This changes what they can see — not what they can change.</p>
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 2 }}>Globally? Or only on certain pages:</div>
          <Radio v="global">Globally — every page</Radio>
          <Radio v="pages">Only on certain pages</Radio>
          {mode === 'pages' && (
            <div style={{ marginTop: 8, paddingLeft: 25, display: 'grid', gap: 2 }}>
              {ALL.map(pg => (
                <button key={pg.id} onClick={() => flip(pg.id)} style={{ display: 'flex', alignItems: 'center', gap: 9, background: 'none', border: 'none', padding: '6px 0', cursor: 'pointer', textAlign: 'left', width: '100%', color: 'var(--ink)' }}>
                  <span style={{ width: 16, height: 16, borderRadius: 4, border: '2px solid', borderColor: picked.has(pg.id) ? 'var(--accent)' : 'var(--line)', background: picked.has(pg.id) ? 'var(--accent)' : 'transparent', display: 'grid', placeItems: 'center', flex: 'none' }}>
                    {picked.has(pg.id) && <Icon name="check" style={{ width: 11, height: 11, color: '#fff' }} />}
                  </span>
                  <span style={{ fontSize: 13.5 }}>{pg.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button className="btn btn-quiet" style={{ flex: 1, justifyContent: 'center' }} onClick={onCancel}>Cancel</button>
          <button className="btn btn-primary" style={{ flex: 1, justifyContent: 'center' }} disabled={mode === 'pages' && !picked.size} onClick={() => onSave(mode === 'global' ? [] : Array.from(picked))}><Icon name="check" /> Apply</button>
        </div>
      </div>
    </div>
  ), document.body);
}

function SchedCheck({ on, label, onClick, disabled }) {
  return (
    <button onClick={onClick} disabled={disabled} style={{ display: 'flex', alignItems: 'center', gap: 9, background: 'none', border: 'none', padding: '6px 0', cursor: disabled ? 'default' : 'pointer', textAlign: 'left', width: '100%', color: 'var(--ink)' }}>
      <span style={{ width: 16, height: 16, borderRadius: 4, border: '2px solid', borderColor: on ? 'var(--accent)' : 'var(--line)', background: on ? 'var(--accent)' : 'transparent', display: 'grid', placeItems: 'center', flex: 'none' }}>
        {on && <Icon name="check" style={{ width: 11, height: 11, color: '#fff' }} />}
      </span>
      <span style={{ fontSize: 13.5 }}>{label}</span>
    </button>
  );
}

function SchedSection({ title, allLabel, all, setAll, items, picked, onFlip, noneNote, canEdit }) {
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, flex: 1 }}>{title}</div>
        <span style={{ fontSize: 12.5, color: 'var(--ink-2)' }}>{allLabel}</span>
        <Toggle on={all} onClick={() => setAll(!all)} disabled={!canEdit} />
      </div>
      {!all && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', columnGap: 12 }}>
          {items.map(v => <SchedCheck key={v} on={picked.has(v)} label={v} onClick={() => onFlip(v)} disabled={!canEdit} />)}
        </div>
      )}
      {!all && !picked.size && <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 4 }}>{noneNote}</div>}
    </div>
  );
}

/* Which offices and teams a person schedules. Nothing picked means their own office;
   ['*'] means all. Offices come from HR.offices, teams from HR.departments; a stored name
   that is no longer in those lists is dropped when the picker opens. */
function SchedulesModal({ name, locations, teams, canEdit, onCancel, onSave }) {
  const OFFICES = ((window.HR && window.HR.offices) || []).map(o => o.name).filter(Boolean);
  const TEAMS = ((window.HR && window.HR.departments) || []).map(d => d.name).filter(Boolean);
  const [allLoc, setAllLoc] = useState((locations || []).includes('*'));
  const [allTeams, setAllTeams] = useState((teams || []).includes('*'));
  const [locs, setLocs] = useState(() => new Set((locations || []).filter(v => OFFICES.includes(v))));
  const [tms, setTms] = useState(() => new Set((teams || []).filter(v => TEAMS.includes(v))));
  const flip = (setter) => (v) => setter(p => { const n = new Set(p); n.has(v) ? n.delete(v) : n.add(v); return n; });
  return ReactDOM.createPortal((
    <div onClick={onCancel} style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'oklch(0.3 0.03 250 / 0.4)', display: 'grid', placeItems: 'start center', overflowY: 'auto', padding: 20 }}>
      <div className="card fade-in" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 560, padding: 'clamp(20px,4vw,28px)', boxShadow: 'var(--shadow-lg)' }}>
        <div className="eyebrow" style={{ marginBottom: 4 }}>Schedules</div>
        <h2 style={{ fontSize: 20 }}>{name}</h2>
        <SchedSection title="Locations" allLabel="All locations" all={allLoc} setAll={setAllLoc} items={OFFICES} picked={locs} onFlip={flip(setLocs)} noneNote="None picked: their own office only." canEdit={canEdit} />
        <SchedSection title="Teams" allLabel="All teams" all={allTeams} setAll={setAllTeams} items={TEAMS} picked={tms} onFlip={flip(setTms)} noneNote="None picked: no team limit." canEdit={canEdit} />
        <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
          <button className="btn btn-quiet" style={{ flex: 1, justifyContent: 'center' }} onClick={onCancel}>{canEdit ? 'Cancel' : 'Close'}</button>
          {canEdit && <button className="btn btn-primary" style={{ flex: 1, justifyContent: 'center' }} onClick={() => onSave(allLoc ? ['*'] : Array.from(locs), allTeams ? ['*'] : Array.from(tms))}><Icon name="check" /> Apply</button>}
        </div>
      </div>
    </div>
  ), document.body);
}

const schedLabel = (list, all, many) => !list || !list.length ? '' : list.includes('*') ? all : list.length === 1 ? list[0] : `${list.length} ${many}`;

function AdminUsers({ me, access, flags, flagDefs, onFlag, flagSaving, page = 'security' }) {
  // Permissions live in the dedicated accessControl store (/api/accesscontrol), one
  // doc per person keyed by email. Rows = every active employee, overlaid with their
  // current overrides; saving writes each person you changed to that store.
  const baseRows = useMemo(() => (window.EMPLOYEES || [])
    .filter(e => e.status === 'Active')
    .map(e => ({ first: e.first, last: e.last, email: (e.workEmail || e.email || '') }))
    .filter(r => r.email)
    .sort((a, b) => (a.last || '').localeCompare(b.last || '') || (a.first || '').localeCompare(b.first || '')), []);
  const [rows, setRows] = useState(baseRows);
  const [saveStatus, setStatus] = useState('idle');
  const [dirty, setDirty] = useState(false);
  /* "See Everyone" is Admin-only — HR and Leadership may open this page to read
     permissions, but the column and its dialogue do not render for them. */
  const canSeeAll = !!(access && access.flags && access.flags.isAdmin);
  const [seeAllRow, setSeeAllRow] = useState(null);   // row index being configured
  const [schedRow, setSchedRow] = useState(null);
  const [q, setQ] = useState('');
  const changed = useRef(new Set());
  /* the uniform admins, who approve and purchase uniform orders and set prices: the same list as Organization > Approvers */
  const savedBuyers = () => PD_UNIFORMS.approversOf(window.HR && window.HR.approvers);
  const [buyers, setBuyers] = useState(savedBuyers);
  const toggleBuyer = (email) => { const e = email.toLowerCase(); setDirty(true); setBuyers(b => (b.includes(e) ? b.filter(x => x !== e) : [...b, e])); };

  /* nothing is editable until the saved permissions load, so a save never sends blanks over them */
  const [loadState, setLoadState] = useState('loading');
  const canEdit = canSeeAll && loadState === 'ready';
  useEffect(() => {
    if (typeof fetchAccessControl !== 'function') { setLoadState('error'); return; }
    let cancelled = false;
    fetchAccessControl().then(overrides => {
      if (cancelled) return;
      const byEmail = {}; (overrides || []).forEach(o => { if (o.email) byEmail[o.email.toLowerCase()] = o; });
      setRows(rs => rs.map(r => ({ ...r, ...(byEmail[r.email.toLowerCase()] || {}) })));
      setLoadState('ready');
    }).catch(() => { if (!cancelled) setLoadState('error'); });
    return () => { cancelled = true; };
  }, []);

  const toggle = (i, col) => {
    setDirty(true);
    setRows(rs => rs.map((r, j) => { if (j !== i) return r; changed.current.add(r.email.toLowerCase()); return { ...r, [col]: !permOn(r, col) }; }));
  };
  /* Switching See Everyone ON asks global-or-pages first; switching it OFF clears both. */
  const toggleSeeAll = (i) => {
    if (rows[i].seeAll) {
      setDirty(true);
      setRows(rs => rs.map((r, j) => { if (j !== i) return r; changed.current.add(r.email.toLowerCase()); return { ...r, seeAll: false, seeAllPages: [] }; }));
    } else setSeeAllRow(i);
  };
  const applySeeAll = (pages) => {
    const i = seeAllRow;
    setDirty(true);
    setRows(rs => rs.map((r, j) => { if (j !== i) return r; changed.current.add(r.email.toLowerCase()); return { ...r, seeAll: true, seeAllPages: pages }; }));
    setSeeAllRow(null);
  };

  /* whether this person's role, with the switches as set on screen, can schedule at all;
     a Schedules setting means nothing without that */
  const canSchedule = (u) => {
    const emp = (typeof findByEmail === 'function') ? findByEmail(u.email) : null;
    if (!emp) return true;
    const email = (u.email || '').toLowerCase();
    const hasReports = (window.EMPLOYEES || []).some(e => (e.managerEmail || '').toLowerCase() === email);
    return !!window.PD_ACCESS_RULES.deriveAccessCore({ me: emp, perms: u, hasReports }).caps.schedule;
  };
  const applySched = (locations, teams) => {
    const i = schedRow;
    setDirty(true);
    setRows(rs => rs.map((r, j) => { if (j !== i) return r; changed.current.add(r.email.toLowerCase()); return { ...r, schedLocations: locations, schedTeams: teams }; }));
    setSchedRow(null);
  };

  const save = async () => {
    if (typeof saveAccessOverride !== 'function') { setStatus('error'); return; }
    setStatus('saving');
    try {
      const toSave = rows.filter(r => changed.current.has(r.email.toLowerCase()));
      for (const r of toSave) {
        await saveAccessOverride({ email: r.email, admin: !!r.admin, manager: !!r.manager, canPrint: !!r.canPrint, canSuspend: !!r.canSuspend, canTerminate: !!r.canTerminate, canDelete: !!r.canDelete, uniforms: permOn(r, 'uniforms'), supervisor: !!r.supervisor, seeAll: !!r.seeAll, seeAllPages: r.seeAllPages || [], schedLocations: r.schedLocations || [], schedTeams: r.schedTeams || [] });
      }
      if (JSON.stringify([...buyers].sort()) !== JSON.stringify(savedBuyers().sort())) {
        const active = new Set(rows.map(r => r.email.toLowerCase()));   // someone who has left comes off the list
        await saveOrgSection('approvers', { ...((window.HR && window.HR.approvers) || {}), uniform: buyers.filter(e => active.has(e)) });
      }
      changed.current.clear();
      setStatus('saved'); setDirty(false);
      setTimeout(() => setStatus(s => (s === 'saved' ? 'idle' : s)), 1600);
    } catch (e) { setStatus(e.message === 'conflict' ? 'conflict' : 'error'); }
  };
  const groups = flagDefs ? [...new Set(flagDefs.map(f => f.group))] : [];
  const COLS = `220px repeat(${PERM_COLS.length + (canSeeAll ? 2 : 1)}, 1fr) 130px`;
  /* The toggles address a row by its index in `rows`, so the search carries the real
     index with each match instead of re-indexing a filtered copy. */
  const shownRows = useMemo(() => {
    const t = q.trim().toLowerCase();
    const all = rows.map((u, i) => ({ u, i }));
    if (!t) return all;
    return all.filter(({ u }) => `${u.first || ''} ${u.last || ''} ${u.email || ''}`.toLowerCase().includes(t));
  }, [rows, q]);

  return (
    <div className="fade-in">
      <h1 style={{ fontSize: 'clamp(22px,3vw,28px)', marginBottom: 4 }}>{page === 'modules' ? 'Modules' : 'Permissions'}</h1>
      <p style={{ color: 'var(--ink-2)', fontSize: 14.5, marginBottom: 16 }}>{page === 'modules' ? 'Phased feature rollout — turn modules on or off.' : 'User access and permissions.'}</p>

      {page === 'modules' && flagDefs && (
        <div>
          {groups.map(g => (
            <div key={g} style={{ marginBottom: 18 }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 10 }}>{g}</div>
              <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                {flagDefs.filter(f => f.group === g).map((f, i) => (
                  <div key={f.id} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px var(--pad)', borderTop: i ? '1px solid var(--line-soft)' : 'none' }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>{f.label}{f.id === 'paychex' && (flags[f.id] === false) && <span className="badge badge-warn">Phase 2</span>}</div>
                      {f.note && <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>{f.note}</div>}
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 600, color: flags[f.id] !== false ? 'var(--ok)' : 'var(--ink-3)' }}>{flags[f.id] !== false ? 'Live' : 'Off'}</span>
                    <Toggle on={flags[f.id] !== false} onClick={() => onFlag(f.id, flags[f.id] === false)} disabled={!!flagSaving} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {page === 'security' && (
      <div>
      {seeAllRow != null && (
        <SeeEveryoneModal
          name={`${rows[seeAllRow].first} ${rows[seeAllRow].last}`.trim() || rows[seeAllRow].email}
          pages={rows[seeAllRow].seeAllPages || []}
          onCancel={() => setSeeAllRow(null)}
          onSave={applySeeAll} />
      )}
      {schedRow != null && (
        <SchedulesModal
          name={`${rows[schedRow].first} ${rows[schedRow].last}`.trim() || rows[schedRow].email}
          locations={rows[schedRow].schedLocations || []}
          teams={rows[schedRow].schedTeams || []}
          onCancel={() => setSchedRow(null)}
          canEdit={canEdit}
          onSave={applySched} />
      )}
      <div style={{ position: 'relative', marginBottom: 12, maxWidth: 340 }}>
        <Icon name="search" style={{ width: 15, height: 15, position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-3)' }} />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name or email"
          style={{ width: '100%', padding: '9px 11px 9px 34px', borderRadius: 'var(--r-md)', border: '1.5px solid var(--line)', fontSize: 13.5, background: 'var(--surface)', color: 'var(--ink)', outline: 'none', fontFamily: 'var(--font-body)' }} />
      </div>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <div style={{ minWidth: canSeeAll ? 1260 : 1150 }}>
            <div style={{ display: 'grid', gridTemplateColumns: COLS, padding: '12px var(--pad)', borderBottom: '1px solid var(--line)', background: 'var(--surface-2)', fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)' }}>
              <div>User</div>
              {PERM_COLS.map(([k, l]) => <div key={k} style={{ textAlign: 'center' }}>{l}</div>)}
              <div style={{ textAlign: 'center' }} title="Approves uniform orders, sends them to the vendor and sets prices">Uniform admin</div>
              {canSeeAll && <div style={{ textAlign: 'center' }}>See Everyone</div>}
              <div style={{ textAlign: 'center' }}>Schedules</div>
            </div>
            {shownRows.map(({ u, i }, n) => (
              <div key={i} style={{ display: 'grid', gridTemplateColumns: COLS, padding: '12px var(--pad)', borderBottom: n < shownRows.length - 1 ? '1px solid var(--line-soft)' : 'none', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Avatar name={`${u.first} ${u.last}`} size={32} />
                  <div style={{ minWidth: 0 }}><div style={{ fontWeight: 600, fontSize: 13.5 }}>{u.last}{u.last && u.first ? ', ' : ''}{u.first}</div><div className="mono" style={{ fontSize: 11, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.email}</div></div>
                </div>
                {PERM_COLS.map(([k]) => <div key={k} style={{ display: 'grid', placeItems: 'center' }}><Toggle on={permOn(u, k)} onClick={() => toggle(i, k)} disabled={!canEdit} /></div>)}
                <div style={{ display: 'grid', placeItems: 'center' }}><Toggle on={buyers.includes(u.email.toLowerCase())} onClick={() => toggleBuyer(u.email)} disabled={!canEdit} /></div>
                {canSeeAll && (
                  <div style={{ display: 'grid', placeItems: 'center', gap: 3 }}>
                    <Toggle on={!!u.seeAll} onClick={() => toggleSeeAll(i)} disabled={!canEdit} />
                    {u.seeAll && (
                      <button onClick={() => setSeeAllRow(i)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 10.5, fontWeight: 600, color: 'var(--accent-strong)' }}>
                        {(u.seeAllPages && u.seeAllPages.length) ? `${u.seeAllPages.length} page${u.seeAllPages.length > 1 ? 's' : ''}` : 'Globally'}
                      </button>
                    )}
                  </div>
                )}
                <div style={{ display: 'grid', placeItems: 'center' }}>
                  {canSchedule(u) ? (
                    <button onClick={() => setSchedRow(i)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 11.5, fontWeight: 600, color: 'var(--accent-strong)', textAlign: 'center', lineHeight: 1.35 }}>
                      <div>{schedLabel(u.schedLocations, 'All locations', 'locations') || 'Own office'}</div>
                      {schedLabel(u.schedTeams, 'All teams', 'teams') && <div style={{ color: 'var(--ink-3)' }}>{schedLabel(u.schedTeams, 'All teams', 'teams')}</div>}
                    </button>
                  ) : <span title="This person’s role can’t schedule. Turn on Manager or Supervisor first." style={{ fontSize: 11, color: 'var(--ink-3)', textAlign: 'center', lineHeight: 1.35 }}>No scheduling access</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {!shownRows.length && <div style={{ padding: '18px var(--pad)', fontSize: 13.5, color: 'var(--ink-3)' }}>No one matches “{q}”.</div>}
      {loadState === 'error' && <div style={{ marginTop: 12, fontSize: 13, fontWeight: 600, color: 'var(--danger)' }}>Couldn’t load the saved permissions. Reload the page before changing anything.</div>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12.5, color: 'var(--ink-3)', display: 'flex', alignItems: 'center', gap: 7 }}><Icon name="shield" style={{ width: 14, height: 14, color: 'var(--accent)' }} /> Changes are logged. Only Admins can grant Delete.</span>
        {saveStatus !== 'idle' && saveStatus !== 'saved' && <span style={{ fontSize: 12.5, fontWeight: 600, color: saveStatus === 'conflict' || saveStatus === 'error' ? 'var(--danger)' : 'var(--ink-3)' }}>{SAVE_LABEL[saveStatus]}</span>}
        {saveStatus === 'saved' && !dirty && <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ok)', display: 'inline-flex', alignItems: 'center', gap: 5 }}><Icon name="check" style={{ width: 13, height: 13 }} /> Saved</span>}
        <button className="btn btn-primary" style={{ marginLeft: 'auto' }} onClick={save} disabled={saveStatus === 'saving' || !dirty}><Icon name="check" /> {saveStatus === 'saving' ? 'Saving…' : 'Save'}</button>
      </div>
      </div>
      )}
    </div>
  );
}

/* Admin > App and report security: for each app and report, an on/off switch, the roles that
   open it (several are fine: any one opens it) and people named for it; plus a list of people
   who open everything. access-rules.js lists the apps; an item left alone keeps its default. */
function PersonAdder({ people, taken, onAdd }) {
  const [v, setV] = useState('');
  return (
    <select value={v} onChange={e => { if (e.target.value) onAdd(e.target.value); setV(''); }}
      style={{ padding: '5px 8px', borderRadius: 'var(--r-md)', border: '1px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', fontFamily: 'var(--font-body)', fontSize: 12.5 }}>
      <option value="">Add a person…</option>
      {people.filter(p => !taken.includes(p.email)).map(p => <option key={p.email} value={p.email}>{p.name}</option>)}
    </select>
  );
}
function PersonChips({ emails, info, nameOf, onRemove }) {
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 6 }}>
      {emails.map(e => (
        <span key={e} className="badge" title={info[e] ? 'Added by ' + info[e].by + ' on ' + String(info[e].at || '').slice(0, 10) : 'Not saved yet'}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          {nameOf(e)}
          <button onClick={() => onRemove(e)} aria-label={'Remove ' + nameOf(e)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--ink-3)', padding: 0, fontSize: 14, lineHeight: 1 }}>×</button>
        </span>
      ))}
    </span>
  );
}
function AppAccessPage({ me, access }) {
  const R = window.PD_ACCESS_RULES;
  const em = (l) => (Array.isArray(l) ? l : []).map(x => String((x && x.email) || x || '').toLowerCase()).filter(Boolean);
  const stored = (window.HR && window.HR.appAccess) || {};
  const info = useMemo(() => {   // who named each person, when (known once saved and reloaded)
    const o = {};
    (stored.seeEverything || []).forEach(x => { if (x && x.email) o[x.email] = x; });
    Object.values(stored.apps || {}).forEach(a => ((a && a.people) || []).forEach(x => { if (x && x.email) o[x.email] = x; }));
    return o;
  }, []);
  const start = () => {
    const apps = {};
    Object.keys(stored.apps || {}).forEach(id => { const a = stored.apps[id] || {}; apps[id] = { on: a.on !== false, roles: Array.isArray(a.roles) ? a.roles.slice() : null, people: em(a.people) }; });
    return { apps, seeEverything: em(stored.seeEverything) };
  };
  const [cfg, setCfg] = useState(start);
  const [status, setStatus] = useState('');
  const people = useMemo(() => (window.EMPLOYEES || []).filter(e => e.status === 'Active' && e.workEmail)
    .map(e => ({ email: e.workEmail.toLowerCase(), name: e.name })).sort((a, b) => a.name.localeCompare(b.name)), []);
  const nameOf = (e) => (people.find(p => p.email === e) || {}).name || e;
  const get = (id) => cfg.apps[id] || { on: true, roles: null, people: [] };
  const set = (id, patch) => { setStatus(''); setCfg(c => ({ ...c, apps: { ...c.apps, [id]: { ...get(id), ...patch } } })); };
  const rolesOf = (reg) => (get(reg.id).roles || reg.roles);
  const flipRole = (reg, role) => {
    const now = rolesOf(reg); const next = now.includes(role) ? now.filter(r => r !== role) : [...now, role];
    set(reg.id, { roles: next });
  };
  const save = async () => {
    setStatus('saving');
    const apps = {};
    Object.keys(cfg.apps).forEach(id => { const a = cfg.apps[id]; apps[id] = { on: a.on, roles: a.roles || undefined, people: a.people }; });
    try { await saveOrgSection('appAccess', { apps, seeEverything: cfg.seeEverything }); setStatus('saved'); }
    catch (e) { setStatus(e.message === 'conflict' ? 'Someone else just changed this. Reload and try again.' : 'Could not save (' + e.message + ')'); }
  };
  const groups = [...new Set(R.APP_REGISTRY.map(a => a.group))];
  const roleName = (r) => (R.APP_ROLES.find(x => x[0] === r) || [])[1] || r;
  const changed = (reg) => { const a = cfg.apps[reg.id]; return !!a && (a.on === false || a.roles || a.people.length); };
  return (
    <div className="fade-in">
      <h1 style={{ fontSize: 'clamp(22px,3vw,28px)', marginBottom: 4 }}>App and report security</h1>
      <p style={{ color: 'var(--ink-2)', fontSize: 14.5, marginBottom: 16 }}>Choose who can open each app and report. Pick one or more roles, or name individual people. Anything you leave alone keeps its normal access.</p>
      <div className="card" style={{ padding: 'var(--pad)', marginBottom: 18 }}>
        <div style={{ fontWeight: 600, fontSize: 14 }}>People who see everything</div>
        <div style={{ fontSize: 12, color: 'var(--ink-3)', margin: '2px 0 10px' }}>Each of these people can open every app and report, including ones added later, unless that item is switched off.</div>
        <PersonChips emails={cfg.seeEverything} info={info} nameOf={nameOf} onRemove={(e) => { setStatus(''); setCfg(c => ({ ...c, seeEverything: c.seeEverything.filter(x => x !== e) })); }} />{' '}
        <PersonAdder people={people} taken={cfg.seeEverything} onAdd={(e) => { setStatus(''); setCfg(c => ({ ...c, seeEverything: [...c.seeEverything, e] })); }} />
      </div>
      {groups.map(g => (
        <div key={g} style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 10 }}>{g}</div>
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            {R.APP_REGISTRY.filter(a => a.group === g).map((reg, i) => {
              const a = get(reg.id);
              return (
                <div key={reg.id} style={{ padding: '14px var(--pad)', borderTop: i ? '1px solid var(--line-soft)' : 'none', opacity: a.on === false ? 0.65 : 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <div style={{ flex: 1, fontWeight: 600, fontSize: 14 }}>{reg.label}{changed(reg) && <span className="badge badge-warn" style={{ marginLeft: 8 }}>Changed</span>}</div>
                    <span style={{ fontSize: 12, fontWeight: 600, color: a.on !== false ? 'var(--ok)' : 'var(--ink-3)' }}>{a.on !== false ? 'On' : 'Off'}</span>
                    <Toggle on={a.on !== false} onClick={() => set(reg.id, { on: a.on === false })} />
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                    {R.APP_ROLES.map(([role, label]) => {
                      const on = rolesOf(reg).includes(role);
                      return (
                        <button key={role} onClick={() => flipRole(reg, role)}
                          style={{ cursor: 'pointer', borderRadius: 99, padding: '4px 11px', fontSize: 12, fontWeight: 600, fontFamily: 'var(--font-body)',
                            border: on ? '1.5px solid var(--accent)' : '1px solid var(--line)', background: on ? 'var(--accent-softer)' : 'var(--surface)', color: on ? 'var(--accent-strong)' : 'var(--ink-3)' }}>{label}</button>
                      );
                    })}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 }}>
                    <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>Also these people:</span>
                    <PersonChips emails={a.people} info={info} nameOf={nameOf} onRemove={(e) => set(reg.id, { people: a.people.filter(x => x !== e) })} />
                    <PersonAdder people={people} taken={a.people} onAdd={(e) => set(reg.id, { people: [...a.people, e] })} />
                    {changed(reg) && <button className="btn btn-quiet" style={{ fontSize: 12 }} onClick={() => setCfg(c => { const apps = { ...c.apps }; delete apps[reg.id]; return { ...c, apps }; })}>Reset to normal</button>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 30 }}>
        <button className="btn btn-primary" onClick={save} disabled={status === 'saving'}>{status === 'saving' ? 'Saving…' : 'Save who can open what'}</button>
        <span style={{ fontSize: 13, color: status === 'saved' ? 'var(--ok)' : 'var(--ink-2)' }}>{status === 'saved' ? 'Saved' : (status !== 'saving' && status) || ''}</span>
      </div>
    </div>
  );
}

Object.assign(window, { AppAccessPage, Reports, AdminUsers, Toggle, SeeEveryoneModal, SchedulesModal });
