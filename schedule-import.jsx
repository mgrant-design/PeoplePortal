/* schedule-import.jsx — one-way migration loader: a roster CSV export into our own week
   documents. Nothing is read from the previous system at runtime; this exists to carry the
   history across once, and is free to be removed after the migration.

   The export is a ROSTER — one row per person-day shift — not a regular-hours profile.
   So this writes actual shifts only; it never touches `regularHours` (those are entered
   by managers).

   CSV columns (verified against a real export):
     Location, Area, Team Member, Start Date, Start Time, End Date, End Time,
     Total Meal Break, Total Rest Break, Total Time, Status, Note, Email, Cost
   Mapping: Location → office via normLoc(); Start Date → shift date (weekKey = its
   Monday); Start/End Time '07:45 AM' → 24h; Total Meal Break '0:30' → breakMins 30;
   Note → note. Total Time is ignored (we recompute, break-subtracted); Cost is ignored
   (no wage data, SCHEDULER.md D2).

   Two matching rules the file forces:
     1. The export's long location strings don't match our short office names — normLoc()
        maps them (including the Totowa spa → New Jersey).
     2. Some rows carry personal (gmail) addresses that can't join our roster on
        workEmail, so we fall back to matching the Team Member name, and REPORT every
        row we still can't resolve rather than dropping it silently. */

/* RFC-4180-ish parser: handles quoted fields and escaped quotes */
function parseCSV(text) {
  const rows = []; let field = '', row = [], q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (field !== '' || row.length) { row.push(field); rows.push(row); row = []; field = ''; } }
    else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/* '07:45 AM' | '7:45 PM' | '19:45' → '07:45' (24h) */
function to24h(raw) {
  const s = String(raw || '').trim();
  let m = s.match(/^(\d{1,2}):(\d{2})\s*([AaPp])\.?[Mm]?\.?$/);
  if (m) {
    let h = Number(m[1]) % 12;
    if (m[3].toLowerCase() === 'p') h += 12;
    return String(h).padStart(2, '0') + ':' + m[2];
  }
  m = s.match(/^(\d{1,2}):(\d{2})$/);
  return m ? String(Number(m[1])).padStart(2, '0') + ':' + m[2] : null;
}
/* '0:30' | '30' | '' → minutes */
function breakToMins(raw) {
  const s = String(raw || '').trim();
  if (!s) return 0;
  const m = s.match(/^(\d+):(\d{2})$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const n = Number(s);
  return isFinite(n) && n > 0 ? Math.round(n) : 0;
}
/* '2026-07-27' | '07/27/2026' → ISO */
function toISODate(raw) {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${String(m[1]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`;
  const d = new Date(s);
  return isNaN(d) ? null : isoDate(d);
}
/* Compare written names without demanding an identical keystroke. NFD splits an accented
   letter into base + combining mark, so dropping the marks lets Guzmán match a roster
   "Guzman". COMPARISON ONLY — nothing stored is rewritten, because how someone spells
   their name is theirs, and if the two differ we ask rather than assume.

   The old version used replace(/[^a-z]/g,'') on the raw string, which DELETED accented
   letters rather than folding them: "Guzmán" became "guzmn", which matches nothing. */
const normName = n => String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');

/* The roster stores first / middle / last but the app's display name is first + last, so
   someone recorded as Jasmine · Carbajal · Stuyvesant shows as "Jasmine Stuyvesant" while
   an export says "Jasmine Carbajal Stuyvesant". Both spellings are indexed so a compound
   surname or a used middle name still finds its person. */
function nameKeys(emp) {
  const f = emp.first || '', m = emp.middle || '', l = emp.last || '';
  return [...new Set([normName(`${f}${l}`), normName(`${f}${m}${l}`)].filter(Boolean))];
}

/* Rows that are not people. An export marks an unfilled shift with a placeholder in the
   team-member column; treating those as "no roster account matches this name" is a
   category error — nobody is going to add **UNALLOCATED** to the roster. They are open
   shifts, which the shift model already supports.

   Deliberately conservative: anything that doesn't clearly look like a placeholder falls
   through to the person path, so a real employee with an unusual name is never silently
   converted into an unassigned shift. */
const PLACEHOLDER_RE = /^\*+.*\*+$|^\s*(unallocated|unassigned|open shift|vacant|tbd|tba)\s*$|^(temp|new|extra|agency|locum)\b.*|.*\b\d{1,2}[:.]\d{2}\s*-\s*\d{1,2}([:.]\d{2})?\s*$/i;
const looksLikePlaceholder = n => { const s = String(n || '').trim(); return !!s && PLACEHOLDER_RE.test(s); };

/* Parse + resolve a roster CSV export against our roster.
   Returns { shifts:[{office, weekKey, shift}], unresolved:[...], weeks:[...], offices:[...] } */
function parseScheduleExport(text) {
  const rows = parseCSV(text);
  if (!rows.length) return { error: 'That file has no rows.' };
  const head = rows[0].map(h => String(h).trim());
  const col = name => head.findIndex(h => h.toLowerCase() === name.toLowerCase());
  const need = ['Location', 'Team Member', 'Start Date', 'Start Time', 'End Time'];
  const missingCols = need.filter(n => col(n) < 0);
  if (missingCols.length) return { error: 'This doesn\'t look like a roster export — missing column(s): ' + missingCols.join(', ') + '.' };

  const iLoc = col('Location'), iArea = col('Area'), iName = col('Team Member');
  const iDate = col('Start Date'), iStart = col('Start Time'), iEnd = col('End Time');
  const iMeal = col('Total Meal Break'), iNote = col('Note'), iEmail = col('Email'), iStatus = col('Status');

  const staff = (typeof EMPLOYEES !== 'undefined' ? EMPLOYEES : []);
  const byEmail = {}; staff.forEach(e => { const k = (e.emailLower || e.workEmail || '').toLowerCase(); if (k) byEmail[k] = e; });
  const byName = {}; staff.forEach(e => { nameKeys(e).forEach(k => { (byName[k] = byName[k] || []).push(e); }); });

  const shifts = [], unresolved = [];
  const weeks = new Set(), offices = new Set();
  /* people the file names who aren't on the roster, collected once each rather than once
     per shift — the list is a worklist, and 40 rows for one missing person is noise */
  const missing = new Map();

  rows.slice(1).forEach((r, n) => {
    if (!r.length || r.every(c => !String(c).trim())) return;
    const line = n + 2; /* 1-based, +1 for the header */
    const rawLoc = String(r[iLoc] || '').trim();
    const person = String(r[iName] || '').trim();
    const date = toISODate(r[iDate]);
    const start = to24h(r[iStart]), end = to24h(r[iEnd]);
    const office = typeof normLoc === 'function' ? normLoc(rawLoc) : rawLoc;

    if (!date || !start || !end) { unresolved.push({ line, person, reason: 'Unreadable date or time', raw: `${r[iDate]} ${r[iStart]}–${r[iEnd]}` }); return; }
    if (timeMins(end) <= timeMins(start)) { unresolved.push({ line, person, reason: 'Shift ends before it starts (overnight shifts aren\'t supported)', raw: `${start}–${end}` }); return; }
    if (!office || office === 'Unassigned') { unresolved.push({ line, person, reason: 'Location doesn\'t match one of our offices', raw: rawLoc }); return; }

    const email = (iEmail >= 0 ? String(r[iEmail] || '').trim().toLowerCase() : '');
    const br = iMeal >= 0 ? breakToMins(r[iMeal]) : 0;
    const note = iNote >= 0 ? String(r[iNote] || '').trim().slice(0, 280) : '';
    const weekKey = weekKeyOf(date);
    const mk = (shift) => {
      if (br > 0) shift.breakMins = br;
      if (note) shift.note = note;
      return { office, weekKey, shift, area: iArea >= 0 ? String(r[iArea] || '').trim() : '', status: iStatus >= 0 ? String(r[iStatus] || '').trim() : '' };
    };
    const push = (shift) => { const en = mk(shift); weeks.add(weekKey); offices.add(office); shifts.push(en); };

    /* 1. not a person — an unfilled shift. Import it as one instead of reporting it as a
          missing employee, which is what it was being called. */
    if (looksLikePlaceholder(person)) {
      push({ id: newShiftId(), empId: '', open: true, date, start, end, note: note || person.trim().slice(0, 280) });
      return;
    }

    /* 2. a person we can identify — email first, then name */
    let emp = email && byEmail[email];
    if (!emp) {
      const hits = byName[normName(person)] || [];
      if (hits.length === 1) emp = hits[0];
      else if (hits.length > 1) { unresolved.push({ line, person, kind: 'ambiguous', reason: 'More than one active employee has this name — no work-email match to break the tie', raw: email || '(no email)' }); return; }
    }
    if (emp) { push({ id: newShiftId(), empId: emp.id, date, start, end }); return; }

    /* 3. genuinely not on the roster — one entry per person, with their shift count, so
          the panel is a worklist rather than a wall of repeats */
    const key = normName(person) || person;
    const cur = missing.get(key) || { key, person: person.trim(), email, office, lines: [], shifts: 0, items: [] };
    cur.items.push(mk({ id: newShiftId(), empId: '', date, start, end }));
    cur.shifts++; if (cur.lines.length < 5) cur.lines.push(line);
    if (!cur.email && email) cur.email = email;
    missing.set(key, cur);
  });

  return {
    shifts, unresolved, missing: [...missing.values()].sort((a, b) => b.shifts - a.shifts),
    weeks: [...weeks].sort(), offices: [...offices].sort(), rowCount: rows.length - 1,
    openCount: shifts.filter(s => s.shift.open).length,
  };
}

/* The worklist as a file, for whoever maintains the roster. A scrollable box is fine for
   five names and useless for forty. */
function downloadMissingCSV(missing, fileName) {
  const esc = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const rows = [['Name', 'Email on file', 'Office', 'Shifts in file', 'First rows'].map(esc).join(',')]
    .concat((missing || []).map(m => [m.person, m.email || '', m.office || '', m.shifts, (m.lines || []).join(' ')].map(esc).join(',')));
  const blob = new Blob([rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = (String(fileName || 'import').replace(/\.csv$/i, '') || 'import') + ' — not on roster.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---- the import screen: pick a file, review what resolved, then load ---- */
/* "Maria Lopes" or "Lopes, Maria" -> first / last, for fixing a roster name from the file */
function splitFileName(n) {
  const t = String(n || '').trim();
  if (t.includes(',')) { const [l, f] = t.split(','); return { first: f.trim(), last: l.trim() }; }
  const p = t.split(/\s+/); return { first: p.slice(0, -1).join(' ') || t, last: p.length > 1 ? p[p.length - 1] : '' };
}
function siLev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
/* roster people ordered by how close their name is to the file's spelling */
function closestPeople(person) {
  const staff = (typeof EMPLOYEES !== 'undefined' ? EMPLOYEES : []).filter(e => e.status !== 'Terminated');
  const k = normName(person);
  return staff.map(e => ({ e, d: Math.min(...[normName(e.name), ...nameKeys(e)].filter(Boolean).map(x => siLev(k, x) / Math.max(k.length, x.length, 1))) }))
    .sort((a, b) => a.d - b.d);
}

function ScheduleImportModal({ offices, flash, onDone, onClose }) {
  const [parsed, setParsed] = useState(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState('merge'); // merge | replace
  const [markPub, setMarkPub] = useState(true);   // weeks already started count as published
  const [result, setResult] = useState(null);
  const [addFor, setAddFor] = useState(null);   // a missing person being added to the roster
  const [added, setAdded] = useState([]);      // names added during this visit
  const [links, setLinks] = useState({});       // missing key -> { empId, fix: 'keep' | 'rename' } chosen by the user
  const linkedItems = parsed && parsed.missing ? parsed.missing.filter(m => links[m.key] && links[m.key].empId) : [];
  const total = parsed && parsed.shifts ? parsed.shifts.length + linkedItems.reduce((n, m) => n + m.items.length, 0) : 0;
  const setLink = (key, patch) => setLinks(cur => ({ ...cur, [key]: { ...(cur[key] || {}), ...patch } }));

  const onFile = (file) => {
    if (!file) return;
    setFileName(file.name); setParsed(null); setResult(null); setLinks({});
    const fr = new FileReader();
    fr.onload = () => { const p = parseScheduleExport(String(fr.result || '')); setParsed(p); if (p.error) flash(p.error, false); };
    fr.onerror = () => flash('Couldn\'t read that file.', false);
    fr.readAsText(file);
  };

  const run = async () => {
    if (!parsed || !parsed.shifts || !total) return;
    setBusy(true);
    try {
      /* matched people whose roster spelling should follow the file */
      for (const m of linkedItems) {
        const l = links[m.key];
        if (l.fix === 'rename' && typeof saveEmpRecord === 'function') {
          const nm = splitFileName(m.person);
          try { await saveEmpRecord({ action: 'update', id: l.empId, patch: nm }); } catch (e) { flash('Couldn\'t rename ' + m.person + ': ' + e.message, false, 6000); }
        }
      }
      const extra = linkedItems.flatMap(m => m.items.map(it => ({ ...it, shift: { ...it.shift, empId: links[m.key].empId } })));
      const allShifts = [...parsed.shifts, ...extra];
      const res = await schedImport({ mode, markPublished: markPub, fileName, shifts: allShifts.map(s => ({ office: s.office, weekKey: s.weekKey, shift: s.shift })), unresolved: parsed.unresolved });
      setResult(res);
      flash(`Imported ${res.written || 0} shift${res.written === 1 ? '' : 's'} into ${(res.weeks || []).length} week document${(res.weeks || []).length === 1 ? '' : 's'}.`);
    } catch (e) { flash('Import failed: ' + e.message, false, 8000); }
    setBusy(false);
  };

  const ok = parsed && !parsed.error;
  return (
    <RegPortal>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'oklch(0.2 0.02 230 / 0.4)', zIndex: 80 }} />
<div className="card fade-in" role="dialog" aria-modal="true" style={{ position: 'fixed', top: '3vh', left: 0, right: 0, margin: '0 auto', zIndex: 81, width: 'min(620px, 94vw)', maxHeight: '90vh', overflowY: 'auto', padding: 0, boxShadow: 'var(--shadow-lg)' }}>
        <div style={{ padding: '16px 20px 12px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.05em', color: 'var(--accent-strong)' }}>Migration</div>
            <h3 style={{ fontSize: 17, margin: '2px 0 0' }}>Import a schedule CSV</h3>
          </div>
          <button onClick={onClose} className="btn btn-quiet" style={{ width: 30, height: 30, padding: 0, flex: 'none', justifyContent: 'center' }}><Icon name="x" style={{ width: 14, height: 14 }} /></button>
        </div>

        <div style={{ padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: 13 }}>
          {!result && (
            <label className="btn btn-ghost" style={{ alignSelf: 'flex-start', cursor: 'pointer' }}>
              <Icon name="upload" /> {fileName || 'Choose a CSV export…'}
              <input type="file" accept=".csv,text/csv" onChange={e => onFile(e.target.files && e.target.files[0])} style={{ display: 'none' }} />
            </label>
          )}

          {ok && !result && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
                {[['Rows read', parsed.rowCount], ['Shifts matched', parsed.shifts.length], ['Couldn\'t match', parsed.unresolved.length], ['Weeks', parsed.weeks.length]].map(([l, n]) => (
                  <div key={l} style={{ padding: '9px 11px', borderRadius: 'var(--r-md)', background: 'var(--surface-2)' }}>
                    <div className="mono" style={{ fontSize: 18, fontWeight: 700, color: l === 'Couldn\'t match' && n ? 'oklch(0.52 0.18 25)' : 'var(--ink)' }}>{n}</div>
                    <div style={{ fontSize: 11, color: 'var(--ink-3)', fontWeight: 600 }}>{l}</div>
                  </div>
                ))}
                <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer', padding: '7px 10px' }}>
                  <input type="checkbox" checked={markPub} onChange={e => setMarkPub(e.target.checked)} style={{ marginTop: 2 }} />
                  <span><b style={{ fontSize: 13 }}>Mark weeks that have already started as published</b><span style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-3)' }}>They show green and nobody is notified. Future weeks stay drafts until you publish them.</span></span>
                </label>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.55 }}>
                Offices: <b>{parsed.offices.join(', ') || '—'}</b><br />
                Weeks: <b className="mono">{parsed.weeks.join(', ') || '—'}</b>
              </div>

              {/* People the file names who aren't on the roster. This is a worklist, not an
                  error: the import still runs, and each person can be added right here. */}
              {parsed.missing.length > 0 && (
                <div style={{ border: '1.5px solid var(--warn)', background: 'var(--warn-soft)', borderRadius: 'var(--r-md)', padding: '11px 13px' }}>
                  <b style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'oklch(0.42 0.11 60)' }}>
                    <Icon name="users" style={{ width: 14, height: 14 }} /> {parsed.missing.length} {parsed.missing.length === 1 ? 'person isn’t' : 'people aren’t'} on the roster
                  </b>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-2)', marginTop: 4, lineHeight: 1.5 }}>
                    Unless you match them, their shifts are left out — everything else imports. Match someone to an existing employee (for a different or misspelled name), or add them to the roster and import again.
                  </div>
                  <div style={{ maxHeight: 190, overflowY: 'auto', marginTop: 9, display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {parsed.missing.map((m, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', background: 'var(--surface)', borderRadius: 'var(--r-sm)', padding: '7px 9px' }}>
                        <span style={{ flex: 1, minWidth: 150, fontSize: 12.5 }}>
                          <b>{m.person}</b>
                          <span style={{ display: 'block', fontSize: 11, color: 'var(--ink-3)' }}>
                            {m.shifts} shift{m.shifts === 1 ? '' : 's'} · {m.office}{m.email ? ' · ' + m.email : ''}
                          </span>
                        </span>
                        {added.includes(m.person)
                          ? <span className="badge badge-ok" style={{ fontSize: 10.5 }}><Icon name="check" /> added</span>
                          : <>
                              <select value={(links[m.key] || {}).empId || ''} onChange={e => setLink(m.key, { empId: e.target.value, fix: 'keep' })} style={{ maxWidth: 210, fontSize: 11.5, padding: '4px 6px', border: '1px solid var(--line)', borderRadius: 'var(--r-sm)', background: 'var(--surface)', color: 'var(--ink)' }}>
                                <option value="">Match to someone on the roster…</option>
                                {(() => { const c = closestPeople(m.person); const opt = x => <option key={x.e.id} value={x.e.id}>{x.e.name}{x.e.location ? ' — ' + x.e.location : ''}</option>;
                                  return <><optgroup label="Closest names">{c.slice(0, 4).map(opt)}</optgroup><optgroup label="Everyone">{[...c].sort((a, b) => (a.e.name || '').localeCompare(b.e.name || '')).map(opt)}</optgroup></>; })()}
                              </select>
                              <button className="btn btn-quiet" style={{ padding: '4px 10px', fontSize: 11.5, fontWeight: 700 }} onClick={() => setAddFor(m)}>Add to roster</button>
                            </>}
                        {(links[m.key] || {}).empId && (() => { const emp = (typeof EMPLOYEES !== 'undefined' ? EMPLOYEES : []).find(x => x.id === links[m.key].empId); const same = emp && normName(emp.name) === normName(m.person); return emp && !same ? (
                          <div style={{ flexBasis: '100%', fontSize: 11.5, background: 'var(--accent-softer)', borderRadius: 'var(--r-sm)', padding: '7px 9px' }}>
                            The file says <b>{m.person}</b>; the roster has <b>{emp.name}</b>. Should the roster name change?
                            <label style={{ display: 'block', marginTop: 4, cursor: 'pointer' }}><input type="radio" checked={links[m.key].fix !== 'rename'} onChange={() => setLink(m.key, { fix: 'keep' })} /> Keep “{emp.name}” (just match the shifts)</label>
                            <label style={{ display: 'block', cursor: 'pointer' }}><input type="radio" checked={links[m.key].fix === 'rename'} onChange={() => setLink(m.key, { fix: 'rename' })} /> Change the roster to “{m.person}” (fixes a misspelling or new name)</label>
                          </div>) : null; })()}
                      </div>
                    ))}
                  </div>
                  <button className="btn btn-quiet" style={{ marginTop: 9, padding: '5px 11px', fontSize: 11.5, fontWeight: 700 }} onClick={() => downloadMissingCSV(parsed.missing, fileName)}>
                    <Icon name="doc" style={{ width: 13, height: 13 }} /> Download as CSV
                  </button>
                </div>
              )}

              {/* rows that couldn't be read at all, or where the name is genuinely ambiguous */}
              {parsed.unresolved.length > 0 && (
                <div style={{ border: '1px solid var(--line)', background: 'var(--surface-2)', borderRadius: 'var(--r-md)', padding: '10px 13px' }}>
                  <b style={{ fontSize: 12.5, color: 'var(--ink-2)' }}>{parsed.unresolved.length} row{parsed.unresolved.length === 1 ? '' : 's'} couldn’t be read</b>
                  <div style={{ maxHeight: 130, overflowY: 'auto', marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {parsed.unresolved.map((u, i) => (
                      <div key={i} style={{ fontSize: 11.5, color: 'var(--ink-2)', lineHeight: 1.45 }}>
                        <span className="mono" style={{ color: 'var(--ink-3)' }}>line {u.line}</span> · <b>{u.person || '(no name)'}</b> — {u.reason}{u.raw ? <span style={{ color: 'var(--ink-3)' }}> ({u.raw})</span> : null}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {[['merge', 'Merge', 'Add these shifts alongside anything already in those weeks'], ['replace', 'Replace', 'Clear each imported week first, then load — use for a clean migration']].map(([id, label, hint]) => (
                  <label key={id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer', padding: '7px 10px', borderRadius: 'var(--r-md)', background: mode === id ? 'var(--accent-softer)' : 'transparent' }}>
                    <input type="radio" name="impmode" checked={mode === id} onChange={() => setMode(id)} style={{ marginTop: 2 }} />
                    <span>
                      <b style={{ fontSize: 13 }}>{label}</b>
                      <span style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-3)' }}>{hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </>
          )}

          {result && (
            <div style={{ border: '1.5px solid oklch(0.6 0.13 150)', background: 'color-mix(in oklab, oklch(0.7 0.13 150) 12%, var(--surface))', borderRadius: 'var(--r-md)', padding: '12px 14px', fontSize: 13, lineHeight: 1.6, color: 'oklch(0.36 0.09 150)' }}>
              <b style={{ display: 'flex', alignItems: 'center', gap: 6 }}><Icon name="check" style={{ width: 15, height: 15 }} /> Import complete</b>
              <div style={{ marginTop: 4 }}><b className="mono">{result.written}</b> shifts written across <b className="mono">{(result.weeks || []).length}</b> week documents.</div>
              {result.logId && <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 4 }}>Receipt saved as <span className="mono">{result.logId}</span>.</div>}
            </div>
          )}
        </div>

        {addFor && (
          <AddEmployeeModal offices={offices} preset={addFor}
            onCreated={() => { setAdded(l => [...l, addFor.person]); setAddFor(null); }}
            onClose={() => setAddFor(null)} />
        )}

        <div style={{ display: 'flex', gap: 8, padding: '13px 20px 16px', borderTop: '1px solid var(--line)' }}>
          <div style={{ flex: 1 }} />
          {result ? <button onClick={onDone} className="btn btn-primary"><Icon name="check" /> Done</button> : (
            <>
              <button onClick={onClose} className="btn btn-ghost">Cancel</button>
              <button disabled={!ok || busy || !total} onClick={run} className="btn btn-primary"><Icon name="upload" /> {busy ? 'Importing…' : `Import ${ok ? total : ''} shifts`}</button>
            </>
          )}
        </div>
      </div>
    </RegPortal>
  );
}

/* ---- client for the import endpoint ---- */
function schedImport(body) {
  return pdApi('/api/scheduleimport', { method: 'POST', body });
}

Object.assign(window, { parseCSV, to24h, breakToMins, toISODate, parseScheduleExport, ScheduleImportModal, schedImport });
