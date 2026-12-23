/* library.jsx — the Learning page: trainings to open and complete, and, for managers, adding a
   training (a file or a link), its assignments and who has finished. Everything is saved by
   /api/learning, which also works out what each person owes and when; reminders go out from
   api/learningreminders. Also the clerical and clinical orientation timelines. */

const learnCall = (body) => pdApi('/api/learning', { method: 'POST', body });

/* format id → what it is called, its icon, the files it takes, and whether it can be a link */
const LEARN_FORMATS = [
  { id: 'powerpoint', label: 'PowerPoint', icon: 'grid', files: ['pptx', 'ppsx', 'ppt'], link: true },
  { id: 'slides', label: 'Google Slides', icon: 'grid', files: null, link: true },
  { id: 'video', label: 'Video', icon: 'bolt', files: ['mp4', 'm4v', 'webm'], link: true },
  { id: 'document', label: 'Document', icon: 'doc', files: ['pdf', 'docx', 'doc', 'txt'], link: true },
  { id: 'url', label: 'Web link', icon: 'link', files: null, link: true },
];
const learnFormat = (id) => LEARN_FORMATS.find(f => f.id === id) || LEARN_FORMATS[4];
const LEARN_WHO = [['newhires', 'New hires'], ['everyone', 'All employees'], ['departments', 'Departments'], ['managers', 'Managers and supervisors'], ['people', 'Specific people']];
const LEARN_REMIND = [[30, '30 days before'], [14, '14 days before'], [7, '7 days before'], [3, '3 days before'], [1, 'The day before'], [0, 'On the due date']];
const LEARN_MAX = 500 * 1024 * 1024, LEARN_CHUNK = 4 * 1024 * 1024;
const FINDER_ICON = { video: 'bolt', link: 'link', article: 'doc', webinar: 'calendar', course: 'book' };
const FINDER_LABEL = { video: 'Video', link: 'Link', article: 'Article', webinar: 'Webinar', course: 'Course' };

const learnToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/* a day (2026-12-23) or a moment, as Dec 23, 2026 */
const learnDay = (v) => (v ? new Date(v.length === 10 ? v + 'T12:00:00' : v).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const learnSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

/* one assignment in words */
function learnRuleText(r, nameOf) {
  const w = r.who, days = (n) => `${n} day${n === 1 ? '' : 's'}`;
  const who = w.type === 'people' ? w.people.map(p => nameOf(p.id)).join(', ') : w.type === 'departments' ? w.departments.join(', ') : (LEARN_WHO.find(x => x[0] === w.type) || [])[1];
  const due = w.type === 'newhires' ? `within ${days(r.due.days)} of starting` : r.due.date
    ? (r.repeat === 'yearly' ? 'by ' + new Date(r.due.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) : 'by ' + learnDay(r.due.date))
    : `within ${days(r.due.days)}`;
  return `${who}: ${r.repeat === 'yearly' ? 'every year' : 'one time'}, ${due}`;
}

/* Send a file in pieces. onPart(0…1) as they land. → { id, file } for the save. */
async function learnUpload(file, trainingId, onPart) {
  const { id, blobPath } = await learnCall({ action: 'uploadStart', id: trainingId, filename: file.name, size: file.size });
  const count = Math.ceil(file.size / LEARN_CHUNK);
  const asBase64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => no(new Error('The file could not be read')); r.readAsDataURL(blob); });
  for (let index = 0; index < count; index++) {
    const contentBase64 = await asBase64(file.slice(index * LEARN_CHUNK, (index + 1) * LEARN_CHUNK));
    for (let tries = 1; ; tries++) {
      try { await learnCall({ action: 'uploadChunk', blobPath, index, contentBase64 }); break; }
      catch (e) { if (tries >= 3 || (e.status >= 400 && e.status < 500)) throw e; await new Promise(ok => setTimeout(ok, 1000 * tries)); }
    }
    onPart((index + 1) / count);
  }
  await learnCall({ action: 'uploadFinish', blobPath, count });
  return { id, file: { name: file.name, blobPath } };
}

function LearnChip({ on, disabled, onClick, children }) {
  return (
    <button type="button" aria-pressed={!!on} disabled={disabled} onClick={onClick}
      style={{ border: '1.5px solid', borderColor: on ? 'var(--accent)' : 'var(--line)', background: on ? 'var(--accent-soft)' : 'var(--surface)', color: on ? 'var(--ink)' : 'var(--ink-2)', borderRadius: 'var(--r-pill)', padding: '5px 12px', fontSize: 12.5, fontWeight: 600, fontFamily: 'var(--font-body)', cursor: disabled ? 'default' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>{children}</button>
  );
}
const learnLabel = { fontSize: 14, fontWeight: 700, color: 'var(--ink)', marginBottom: 6, textAlign: 'center' };
const learnChips = { display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' };

/* names found by typing, kept as chips */
function LearnPeoplePick({ people, value, onChange }) {
  const [q, setQ] = useState('');
  const has = new Set(value.map(p => p.id));
  const byId = new Map(people.map(p => [p.id, p]));
  const found = q.trim() ? people.filter(p => p.assign && !has.has(p.id) && (p.name + ' ' + p.title).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];
  const add = (p) => { onChange([...value, { id: p.id }]); setQ(''); };
  return (
    <div>
      {value.length > 0 && <div style={{ ...learnChips, marginBottom: 8 }}>
        {value.map(p => { const name = (byId.get(p.id) || {}).name || 'Unknown'; return <LearnChip key={p.id} on onClick={() => onChange(value.filter(x => x.id !== p.id))}><span>{name}</span><Icon name="x" style={{ width: 11, height: 11 }} /></LearnChip>; })}
      </div>}
      <input className="ats-fld" aria-label="Find a person" placeholder="Type a name" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); add(found[0]); } }} style={{ width: '100%' }} />
      {q.trim() && <div style={{ border: '1px solid var(--line)', borderRadius: 'var(--r-sm)', marginTop: 4, overflow: 'hidden' }}>
        {found.map(p => <button type="button" key={p.id} className="copy-item" onClick={() => add(p)} style={{ width: '100%', textAlign: 'left', border: 'none', background: 'none', padding: '7px 10px', cursor: 'pointer', fontSize: 13, fontFamily: 'var(--font-body)', color: 'var(--ink)' }}><b>{p.name}</b> <span style={{ color: 'var(--ink-3)' }}>{p.title}</span></button>)}
        {!found.length && <div style={{ padding: '7px 10px', fontSize: 13, color: 'var(--ink-3)' }}>No match</div>}
      </div>}
    </div>
  );
}

/* one assignment: who, how often, due, reminders */
function LearnRule({ rule, onChange, onRemove, data }) {
  const set = (patch) => onChange({ ...rule, ...patch });
  const type = rule.who.type, byDate = rule.due.date !== undefined;
  const setType = (t) => onChange({ ...rule, who: { type: t, people: [], departments: [] }, ...(t === 'newhires' ? { repeat: 'once', due: { days: rule.due.days || 30 }, from: rule.from || learnToday() } : {}) });
  const flip = (list, v) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v]);
  return (
    <div style={{ border: '1.5px solid var(--line)', borderRadius: 'var(--r-md)', padding: 14, background: 'var(--surface-2)' }}>
      <div className="ats-fm">
        <label><span>Assign to</span>
          <select className="ats-fld" value={type} onChange={e => setType(e.target.value)}>{LEARN_WHO.filter(w => data.can.company || w[0] === 'people').map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        {type === 'newhires'
          ? <label><span>Starting on or after</span><input type="date" className="ats-fld" value={rule.from || ''} onChange={e => set({ from: e.target.value })} /></label>
          : <label><span>How often</span><select className="ats-fld" value={rule.repeat} onChange={e => set({ repeat: e.target.value })}><option value="once">One time</option><option value="yearly">Every year</option></select></label>}
      </div>
      {type === 'people' && <div style={{ marginTop: 12 }}><LearnPeoplePick people={data.people} value={rule.who.people} onChange={people => set({ who: { ...rule.who, people } })} /></div>}
      {type === 'departments' && <div style={{ ...learnChips, marginTop: 12 }}>
        {[...new Set([...data.departments, ...rule.who.departments])].map(d => <LearnChip key={d} on={rule.who.departments.includes(d)} onClick={() => set({ who: { ...rule.who, departments: flip(rule.who.departments, d) } })}>{d}</LearnChip>)}
      </div>}
      <div className="ats-fm" style={{ marginTop: 12 }}>
        {type !== 'newhires' && <label><span>Due</span><select className="ats-fld" value={byDate ? 'date' : 'days'} onChange={e => set({ due: e.target.value === 'date' ? { date: '' } : { days: 30 } })}><option value="days">In a number of days</option><option value="date">On a date</option></select></label>}
        {byDate
          ? <label><span>{rule.repeat === 'yearly' ? 'First due date' : 'Due date'}</span><input type="date" className="ats-fld" value={rule.due.date} onChange={e => set({ due: { date: e.target.value } })} /></label>
          : <label><span>{type === 'newhires' ? 'Days to finish after starting' : 'Days to finish'}</span><input type="number" min="1" max="365" className="ats-fld" value={rule.due.days} onChange={e => set({ due: { days: e.target.value === '' ? '' : +e.target.value } })} /></label>}
      </div>
      <div style={{ ...learnLabel, marginTop: 12 }}>Reminders</div>
      <div style={learnChips}>
        {LEARN_REMIND.map(([n, l]) => <LearnChip key={n} on={rule.reminders.includes(n)} onClick={() => set({ reminders: flip(rule.reminders, n) })}>{l}</LearnChip>)}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}><button type="button" className="btn btn-quiet" style={{ padding: '5px 10px', fontSize: 12.5 }} onClick={onRemove}>Remove</button></div>
    </div>
  );
}

const learnNewRule = (company) => ({ key: Math.random().toString(36).slice(2), who: { type: company ? 'everyone' : 'people', people: [], departments: [] }, repeat: 'once', due: { days: 30 }, reminders: [7, 1] });

/* ---- add or change a training ---- */
function LearnForm({ training, data, cats, onClose, onSaved, onRemoved, flash }) {
  const t = training || {}, locked = !!training && !t.canEdit;
  const [d, setD] = useState({ title: t.title || '', category: t.category || 'Compliance', format: t.format || 'powerpoint', url: t.url || '', managersOnly: !!t.managersOnly, how: t.id && !t.file ? 'link' : 'file' });
  const [file, setFile] = useState(null);          // a file just picked
  const [kept, setKept] = useState(t.file || null); // the file already saved
  const [rules, setRules] = useState((t.rules || []).filter(r => !r.locked).map(r => ({ ...r, key: r.id, who: { people: [], departments: [], ...r.who } })));
  const fixed = (t.rules || []).filter(r => r.locked);
  const [part, setPart] = useState(null);          // null, or how much of the file has gone up
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [asking, setAsking] = useState(false);
  const fileRef = useRef(null), uploaded = useRef(null);
  const newId = useRef('tr-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));   // the same on every try, so trying again never adds a second copy
  const fmt = learnFormat(d.format), useFile = !!fmt.files && d.how === 'file';
  const names = new Map(data.people.map(p => [p.id, p.name])), nameOf = (id) => names.get(id) || 'Unknown';
  const set = (patch) => { setErr(''); setD(x => ({ ...x, ...patch })); };

  const pick = (f) => {
    if (!f) return;
    const ext = f.name.split('.').pop().toLowerCase();
    if (!fmt.files.includes(ext)) { setErr(`Choose a ${fmt.files.map(x => '.' + x).join(', ')} file`); return; }
    if (f.size > LEARN_MAX) { setErr('That file is larger than 500 MB'); return; }
    if (!f.size) { setErr('That file is empty'); return; }
    setErr(''); setFile(f); uploaded.current = null;
    if (!d.title.trim()) set({ title: f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') });
  };
  const problem = () => {
    if (!locked) {
      if (!d.title.trim()) return 'Give the training a title';
      if (!d.category.trim()) return 'Name the category';
      if (useFile && !file && !(kept && fmt.files.includes(kept.name.split('.').pop().toLowerCase()))) return 'Choose a file';
      if (!useFile && !d.url.trim()) return 'Enter the link';
    }
    for (const r of rules) {
      if (r.who.type === 'people' && !r.who.people.length) return 'Choose at least one person to assign';
      if (r.who.type === 'departments' && !r.who.departments.length) return 'Choose at least one department to assign';
      if (r.who.type === 'newhires' && !r.from) return 'Choose the start date new hires are counted from';
      if (r.due.date !== undefined ? !r.due.date : !(r.due.days >= 1 && r.due.days <= 365)) return r.due.date !== undefined ? 'Choose the due date' : 'Days to finish must be between 1 and 365';
    }
    return '';
  };
  const save = async () => {
    const p = problem(); if (p) { setErr(p); return; }
    setBusy(true); setErr('');
    try {
      let sendFile = null;
      if (useFile && file) {
        if (!uploaded.current) { setPart(0); uploaded.current = await learnUpload(file, t.id || undefined, setPart); }
        sendFile = uploaded.current.file;
      } else if (useFile && kept) sendFile = { name: kept.name };
      const out = { id: t.id || (sendFile && uploaded.current && uploaded.current.id) || undefined, newId: newId.current, title: d.title, category: d.category, format: d.format, managersOnly: d.managersOnly, url: useFile ? '' : d.url.trim(), file: sendFile,
        rules: rules.map(({ key, locked: _l, ...r }) => r) };
      await learnCall({ action: 'save', training: out });
      await onSaved(`“${locked ? t.title : d.title.trim()}” saved`);
    } catch (e) { setErr(e.message); setBusy(false); setPart(null); }
  };
  const remove = async () => {
    setBusy(true);
    try { await learnCall({ action: 'remove', id: t.id }); await onRemoved(`“${t.title}” removed`); }
    catch (e) { setAsking(false); setErr(e.message); setBusy(false); }
  };

  return ReactDOM.createPortal((
    <div className="ats-ov">
      <div className="card ats-pop" style={{ maxWidth: 'calc(100vw - 48px)' }} role="dialog" aria-modal="true" aria-label={training ? 'Edit training' : 'Add training'}>
        <div className="ats-ph"><span>{training ? (locked ? t.title : 'Edit training') : 'Add training'}</span><button type="button" className="btn btn-quiet" aria-label="Close" disabled={busy} style={{ padding: 8 }} onClick={onClose}><Icon name="x" /></button></div>
        <div className="ats-pb">
          {!locked && <>
            <div className="ats-fm">
              <label><span>Title</span><input className="ats-fld" value={d.title} maxLength={200} onChange={e => set({ title: e.target.value })} /></label>
              <label><span>Category</span>{d.newCat
                ? <input className="ats-fld" autoFocus placeholder="New category" value={d.category} maxLength={80} onChange={e => set({ category: e.target.value })} />
                : <select className="ats-fld" value={d.category} onChange={e => (e.target.value === '+' ? set({ newCat: true, category: '' }) : set({ category: e.target.value }))}>{cats.map(c => <option key={c}>{c}</option>)}<option value="+">New category…</option></select>}</label>
            </div>
            <div style={{ ...learnLabel, marginTop: 14 }}>Format</div>
            <div style={learnChips}>{LEARN_FORMATS.map(f => <LearnChip key={f.id} on={d.format === f.id} onClick={() => { set({ format: f.id }); setFile(null); uploaded.current = null; }}><Icon name={f.icon} style={{ width: 13, height: 13 }} />{f.label}</LearnChip>)}</div>
            {fmt.files && <div style={{ ...learnChips, marginTop: 12 }}><LearnChip on={d.how === 'file'} onClick={() => set({ how: 'file' })}>Upload a file</LearnChip><LearnChip on={d.how === 'link'} onClick={() => set({ how: 'link' })}>Use a link</LearnChip></div>}
            {useFile ? (
              <div style={{ marginTop: 10 }} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!busy) pick(e.dataTransfer.files[0]); }}>
                <input ref={fileRef} type="file" aria-label="Training file" accept={fmt.files.map(x => '.' + x).join(',')} style={{ display: 'none' }} onChange={e => { pick(e.target.files[0]); e.target.value = ''; }} />
                <button type="button" disabled={busy} onClick={() => fileRef.current.click()} style={{ width: '100%', border: '1.5px dashed var(--line)', borderRadius: 'var(--r-md)', padding: 16, background: 'var(--surface-2)', color: 'var(--ink-2)', fontFamily: 'var(--font-body)', fontSize: 13.5, cursor: 'pointer' }}>
                  {file ? <b>{file.name} · {learnSize(file.size)}</b> : kept ? <span><b>{kept.name}</b> · Replace</span> : <span><Icon name="upload" style={{ width: 16, height: 16, verticalAlign: '-3px', marginRight: 6 }} />Drop or choose a file ({fmt.files.map(x => '.' + x).join(', ')})</span>}
                </button>
                {part !== null && <div style={{ marginTop: 8 }}><div role="progressbar" aria-valuenow={Math.round(part * 100)} aria-valuemin="0" aria-valuemax="100" style={{ height: 6, borderRadius: 'var(--r-pill)', background: 'var(--line)', overflow: 'hidden' }}><div style={{ height: '100%', width: `${part * 100}%`, background: 'var(--accent)', transition: 'width .3s' }} /></div><div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 4 }}>{part < 1 ? `Uploading ${Math.round(part * 100)}%` : 'Saving'}</div></div>}
              </div>
            ) : <input className="ats-fld" aria-label="Link" type="url" placeholder={d.format === 'slides' ? 'https://docs.google.com/presentation/…' : 'https://…'} value={d.url} onChange={e => set({ url: e.target.value })} style={{ width: '100%', marginTop: 10 }} />}
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, marginTop: 14, cursor: 'pointer' }}><input type="checkbox" checked={d.managersOnly} onChange={e => set({ managersOnly: e.target.checked })} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} />Only managers and people it is assigned to can see it</label>
          </>}
          <h3 style={{ fontSize: 15, margin: locked ? '0 0 10px' : '20px 0 10px' }}>Assignments</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {fixed.map(r => <div key={r.id} style={{ fontSize: 13.5, color: 'var(--ink-2)' }}><Icon name="lock" style={{ width: 13, height: 13, verticalAlign: '-2px', marginRight: 6 }} />{learnRuleText(r, nameOf)}</div>)}
            {rules.map((r, i) => <LearnRule key={r.key} rule={r} data={data} onChange={n => { setErr(''); setRules(rs => rs.map((x, j) => (j === i ? n : x))); }} onRemove={() => { setErr(''); setRules(rs => rs.filter((_, j) => j !== i)); }} />)}
          </div>
          <button type="button" className="btn btn-ghost" style={{ marginTop: 10, padding: '7px 14px', fontSize: 13 }} onClick={() => setRules(rs => [...rs, learnNewRule(data.can.company)])}><Icon name="plus" />Add assignment</button>
        </div>
        <div className="ats-pf" style={{ alignItems: 'center' }}>
          {training && !locked && !asking && <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => setAsking(true)}>Remove training</button>}
          {asking && <><span style={{ fontSize: 13 }}>Remove it for everyone?</span><button type="button" className="btn btn-ghost" disabled={busy} onClick={remove}>Remove</button><button type="button" className="btn btn-quiet" disabled={busy} onClick={() => setAsking(false)}>Keep</button></>}
          <span role="alert" style={{ flex: 1, fontSize: 13, fontWeight: 600, color: 'var(--danger)' }}>{err}</span>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  ), document.body);
}

/* an uploaded video plays here; every other format opens in its own tab */
function LearnVideo({ title, url, onClose }) {
  const [failed, setFailed] = useState(false);
  return ReactDOM.createPortal((
    <div className="ats-ov" onClick={onClose}>
      <div className="card ats-pop" style={{ maxWidth: 'calc(100vw - 48px)' }} role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="ats-ph"><span>{title}</span><button type="button" className="btn btn-quiet" aria-label="Close" style={{ padding: 8 }} onClick={onClose}><Icon name="x" /></button></div>
        {failed ? <div role="alert" style={{ padding: 'var(--pad)', textAlign: 'center' }}>This video could not be played. Close it and open it again.</div>
          : <video controls autoPlay src={url} onError={() => setFailed(true)} style={{ width: '100%', maxHeight: 'calc(100dvh - 140px)', background: 'black', display: 'block' }} />}
      </div>
    </div>
  ), document.body);
}

/* ---- Orientation timeline viewer ---- */
function OrientationTimeline({ which, onBack, saved, onSaved, flash }) {
  const data = which === 'clinical' ? CLINICAL_TIMELINE : CLERICAL_TIMELINE;
  const [done, setDone] = useState(saved || {});
  const toggle = async (id) => {
    const on = !done[id];
    setDone(d => ({ ...d, [id]: on }));
    try { onSaved((await learnCall({ action: 'orient', which, item: id, done: on })).orient); }
    catch (e) { setDone(d => ({ ...d, [id]: !on })); flash && flash('Not saved: ' + e.message); }
  };
  const total = data.reduce((a, w) => a + w.items.length, 0);
  const completed = Object.values(done).filter(Boolean).length;
  const pct = Math.round(completed / total * 100);

  return (
    <div className="fade-in">
      <button className="btn btn-quiet" onClick={onBack} style={{ marginBottom: 14, marginLeft: -10 }}><Icon name="arrowLeft" /> Back</button>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 18, flexWrap: 'wrap' }}>
        <div style={{ width: 48, height: 48, borderRadius: 13, background: 'var(--accent-soft)', color: 'var(--accent-strong)', display: 'grid', placeItems: 'center', flex: 'none' }}><Icon name={which === 'clinical' ? 'tooth' : 'doc'} style={{ width: 25, height: 25 }} /></div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <h1 style={{ fontSize: 'clamp(20px,2.6vw,26px)' }}>{which === 'clinical' ? 'Clinical Staff' : 'Administrative / Front Desk'} orientation</h1>
          <p style={{ color: 'var(--ink-2)', fontSize: 14, marginTop: 3 }}>{which === 'clinical' ? 'Dental assistant 11-week training timeline' : 'Front desk 6-week orientation timeline'} · {completed}/{total} complete</p>
        </div>
        <ProgressRing value={pct} size={58} stroke={6}><span style={{ fontSize: 14 }}>{pct}%</span></ProgressRing>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap)' }}>
        {data.map((w, wi) => {
          const wkItems = w.items.map((_, ii) => `${wi}-${ii}`);
          const wkDone = wkItems.filter(id => done[id]).length;
          return (
            <div key={w.wk} className="card" style={{ padding: 'var(--pad)' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
                <span className="eyebrow">{w.wk}</span>
                <h3 style={{ fontSize: 16, flex: 1 }}>{w.focus}</h3>
                <span className="mono" style={{ fontSize: 11.5, color: wkDone === w.items.length ? 'var(--ok)' : 'var(--ink-3)' }}>{wkDone}/{w.items.length}</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {w.items.map((it, ii) => {
                  const id = `${wi}-${ii}`;
                  return (
                    <label key={id} style={{ display: 'flex', alignItems: 'flex-start', gap: 11, padding: '8px 10px', borderRadius: 'var(--r-md)', background: done[id] ? 'var(--ok-soft)' : 'var(--surface-2)', cursor: 'pointer' }}>
                      <input type="checkbox" checked={!!done[id]} onChange={() => toggle(id)} style={{ marginTop: 2, width: 16, height: 16, accentColor: 'var(--accent)', flex: 'none' }} />
                      <span style={{ fontSize: 13.5, lineHeight: 1.4, textDecoration: done[id] ? 'line-through' : 'none', color: done[id] ? 'var(--ink-3)' : 'var(--ink)' }}>{it}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---- Training source-finder bot ---- */
function SourceFinder({ onAdd, existingTitles, flash }) {
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState(null);
  const [added, setAdded] = useState({});
  const [live, setLive] = useState(true);

  const run = async (text) => {
    const q = (text || topic).trim(); if (!q || busy) return;
    setTopic(q); setBusy(true); setResults(null); setAdded({});
    const out = trainingSourceFallback(q);
    setLive(false); setResults(out); setBusy(false);
  };

  const fmtType = (f) => { const s = (f || '').toLowerCase(); return ['article', 'webinar', 'video', 'course'].includes(s) ? s : 'link'; };
  const add = async (r, i) => {
    const dup = existingTitles.has((r.title || '').toLowerCase());
    try { await onAdd({ title: r.title, category: 'Leadership & Management', format: 'url', url: r.url || '', managersOnly: true, rules: [] }); }
    catch (e) { flash && flash('Not added: ' + e.message); return; }
    setAdded(a => ({ ...a, [i]: true }));
    flash && flash(dup ? `Added another copy of “${r.title}”` : `Added “${r.title}” to the library`);
  };

  const inp = { flex: 1, padding: '12px 15px', borderRadius: 'var(--r-pill)', fontSize: 14, border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none' };
  return (
    <div className="fade-in">
      <div className="card" style={{ padding: 'var(--pad)', marginBottom: 'var(--gap)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <div style={{ width: 40, height: 40, borderRadius: '50%', flex: 'none', display: 'grid', placeItems: 'center', background: 'linear-gradient(150deg, var(--teal), var(--accent-strong))', color: '#fff' }}><Icon name="search" style={{ width: 19, height: 19 }} /></div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15.5 }}>Training source finder</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={topic} onChange={e => setTopic(e.target.value)} onKeyDown={e => e.key === 'Enter' && run()} placeholder="e.g. coaching, difficult conversations, delegation…" disabled={busy} style={inp} />
          <button className="btn btn-primary" onClick={() => run()} disabled={busy} style={{ padding: '12px 17px' }}>{busy ? <Icon name="refresh" className="spin" /> : <Icon name="arrowRight" />}</button>
        </div>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 12 }}>
          {MGMT_TOPICS.slice(0, 8).map(tp => (
            <button key={tp} onClick={() => run(tp)} disabled={busy} style={{ border: '1px solid var(--line)', background: 'var(--surface)', borderRadius: 'var(--r-pill)', padding: '5px 12px', fontSize: 12, color: 'var(--ink-2)', cursor: busy ? 'default' : 'pointer', fontWeight: 600 }}>{tp}</button>
          ))}
        </div>
      </div>

      {busy && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--ink-3)', fontSize: 13.5, padding: '10px 2px' }}>
          <Icon name="refresh" className="spin" style={{ width: 16, height: 16 }} /> Searching reputable training providers…
        </div>
      )}

      {results && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 2px 12px', fontSize: 12.5, color: 'var(--ink-3)' }}>
            <span>{results.length} suggestions for “<b style={{ color: 'var(--ink-2)' }}>{topic}</b>”</span>
            {!live && <span className="badge badge-todo" style={{ fontSize: 9.5 }}>offline list</span>}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(300px,1fr))', gap: 'var(--gap)' }}>
            {results.map((r, i) => (
              <div key={i} className="card" style={{ padding: 'var(--pad)', display: 'flex', flexDirection: 'column', gap: 9 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="badge" style={{ fontSize: 9.5, padding: '1px 7px', background: 'var(--accent-soft)', color: 'var(--accent-strong)' }}><Icon name={FINDER_ICON[fmtType(r.format)]} style={{ width: 11, height: 11 }} /> {FINDER_LABEL[fmtType(r.format)]}</span>
                  <span style={{ fontSize: 11.5, color: 'var(--ink-3)', fontWeight: 600 }}>{r.provider}</span>
                </div>
                <div style={{ fontWeight: 700, fontSize: 14.5, lineHeight: 1.3 }}>{r.title}</div>
                <div style={{ fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.45, flex: 1 }}>{r.why}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
                  {added[i]
                    ? <span className="badge badge-ok" style={{ flex: 1, justifyContent: 'center' }}><Icon name="check" /> Added to library</span>
                    : <button className="btn btn-primary" style={{ flex: 1, padding: '8px 12px', fontSize: 13 }} onClick={() => add(r, i)}><Icon name="plus" /> Add to library</button>}
                  {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost" style={{ padding: '8px 11px', fontSize: 13 }} title="Preview source"><Icon name="link" /></a>}
                </div>
              </div>
            ))}
          </div>
          <p style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 14, display: 'flex', gap: 7, alignItems: 'center', lineHeight: 1.5 }}>
            <Icon name="shield" style={{ width: 14, height: 14, flex: 'none' }} /> Suggestions favor established providers. Confirm each link and licensing before assigning.
          </p>
        </>
      )}
    </div>
  );
}

/* where someone stands, as a badge */
function LearnState({ s }) {
  if (!s) return null;
  if (s.state === 'overdue') return <span className="badge" style={{ flex: 'none', background: 'var(--danger-soft)', color: 'var(--danger)' }}>Overdue since {learnDay(s.due)}</span>;
  if (s.state === 'todo') return <span className="badge badge-warn" style={{ flex: 'none' }}>Due {learnDay(s.due)}</span>;
  return <span className="badge badge-ok" style={{ flex: 'none' }}><Icon name="check" />Done {learnDay(s.completedAt)}{s.next ? ` · next ${learnDay(s.next)}` : ''}</span>;
}

function LearnRow({ t, data, opened, busy, onOpen, onComplete, onEdit }) {
  const [more, setMore] = useState(false);
  const f = learnFormat(t.format), s = t.mine, open = !!s && s.state !== 'done';
  const names = new Map(data.people.map(p => [p.id, p.name])), nameOf = (id) => names.get(id) || 'Unknown';
  const all = t.progress || [], done = all.filter(p => p.state === 'done').length, late = all.filter(p => p.state === 'overdue').length;
  const rank = { overdue: 0, todo: 1, done: 2 };
  const small = { padding: '7px 14px', fontSize: 13, flex: 'none' };
  return (
    <div className="card" style={{ padding: '12px var(--pad)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <div style={{ width: 38, height: 38, borderRadius: 'var(--r-md)', flex: 'none', display: 'grid', placeItems: 'center', background: 'var(--accent-soft)', color: 'var(--accent-strong)' }}><Icon name={f.icon} style={{ width: 19, height: 19 }} /></div>
        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 14.5 }}>{t.title}</div>
          <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>{f.label}{t.file ? ` · ${learnSize(t.file.size)}` : ''}{data.can.manage && t.managersOnly ? ' · Managers only' : ''}</div>
          {(t.rules || []).map(r => <div key={r.id} style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 2 }}>{learnRuleText(r, nameOf)}</div>)}
        </div>
        <LearnState s={s} />
        <button type="button" className={'btn ' + (open && !opened ? 'btn-primary' : 'btn-ghost')} style={small} disabled={busy} onClick={() => onOpen(t)}>Open</button>
        {(open || !s) && opened && <button type="button" className="btn btn-primary" style={small} disabled={busy} onClick={() => onComplete(t)}>Mark complete</button>}
        {data.can.manage && all.length > 0 && <button type="button" className="btn btn-quiet" aria-expanded={more} style={{ ...small, color: late ? 'var(--danger)' : undefined }} onClick={() => setMore(m => !m)}>{done} of {all.length} done{late ? `, ${late} overdue` : ''}</button>}
        {data.can.manage && <button type="button" className="btn btn-quiet" style={small} onClick={() => onEdit(t)}>{t.canEdit ? 'Edit' : 'Assign'}</button>}
      </div>
      {more && <div style={{ borderTop: '1px solid var(--line-soft)', marginTop: 12, paddingTop: 8, maxHeight: 320, overflowY: 'auto' }}>
        {[...all].sort((a, b) => rank[a.state] - rank[b.state] || nameOf(a.id).localeCompare(nameOf(b.id))).map(p => <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 0', fontSize: 13.5 }}><span style={{ flex: 1 }}>{nameOf(p.id)}</span><LearnState s={p} /></div>)}
      </div>}
    </div>
  );
}

/* ---- main Learning Library ---- */
function LearningLibrary({ me, access, flash }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('Library');
  const [orient, setOrient] = useState(null);
  const [form, setForm] = useState(null);       // null, {} to add, or { training }
  const [video, setVideo] = useState(null);
  const [opened, setOpened] = useState({});
  const [busyId, setBusyId] = useState('');
  const load = useCallback(async () => {
    try { const d = await pdApi('/api/learning'); setData(d); setErr(''); }
    catch (e) { setErr(e.message); }
  }, [me.id]);
  useEffect(() => { load(); }, [load]);

  const openIt = async (t) => {
    const here = t.format === 'video' && t.file;
    // opened now, while the click still counts, or the browser blocks the new tab
    const w = here ? null : window.open('', '_blank');
    if (w) w.opener = null;
    setBusyId(t.id);
    try {
      const { url } = await learnCall({ action: 'open', id: t.id });
      if (here) setVideo({ title: t.title, url }); else if (w) w.location.replace(url); else { flash && flash('Allow pop-ups for the portal to open this training.'); return; }
      setOpened(o => ({ ...o, [t.id]: true }));
    } catch (e) { if (w) w.close(); flash && flash('Not opened: ' + e.message); }
    finally { setBusyId(''); }
  };
  const complete = async (t) => {
    setBusyId(t.id);
    try { await learnCall({ action: 'complete', id: t.id }); await load(); flash && flash(`“${t.title}” complete`); }
    catch (e) { flash && flash('Not saved: ' + e.message); }
    finally { setBusyId(''); }
  };
  const afterForm = async (message) => { await load(); setForm(null); flash && flash(message); };

  if (!data) return err
    ? <div className="card fade-in" role="alert" style={{ padding: 'var(--pad)' }}><b>Learning could not be loaded.</b><div style={{ color: 'var(--ink-2)', fontSize: 14, margin: '4px 0 12px' }}>{err}</div><button type="button" className="btn btn-ghost" onClick={load}>Try again</button></div>
    : <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--ink-3)', fontSize: 13.5, padding: 20 }}><Icon name="refresh" className="spin" style={{ width: 16, height: 16 }} />Loading</div>;
  if (orient) return <OrientationTimeline which={orient} onBack={() => setOrient(null)} saved={data.orient[orient]} onSaved={o => setData(d => ({ ...d, orient: o }))} flash={flash} />;

  const manage = data.can.manage, list = data.trainings;
  const due = list.filter(t => t.mine && t.mine.state !== 'done').sort((a, b) => a.mine.due.localeCompare(b.mine.due));
  const byCat = {};
  list.forEach(t => { (byCat[t.category] = byCat[t.category] || []).push(t); });
  const cats = [...new Set([...LIBRARY_CATEGORIES, ...list.map(t => t.category)])];
  const sections = [...(due.length ? [['Assigned to you', due]] : []), ...Object.entries(byCat).sort((a, b) => a[0].localeCompare(b[0]))];

  return (
    <div className="fade-in">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 16 }}>
        <div>
          <h1 style={{ fontSize: 'clamp(22px,3vw,28px)' }}>Learning Library</h1>
          <p style={{ color: 'var(--ink-2)', fontSize: 14.5, marginTop: 6 }}>{list.length} training{list.length === 1 ? '' : 's'} · {due.length} due for you</p>
        </div>
        {manage && <button type="button" className="btn btn-primary" onClick={() => setForm({})}><Icon name="plus" /> Add training</button>}
      </div>
      {err && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13.5, marginBottom: 12 }}>Not refreshed: {err}</div>}

      <div style={{ display: 'flex', gap: 4, marginBottom: 'var(--gap)', borderBottom: '1px solid var(--line)', flexWrap: 'wrap' }}>
        {['Library', 'Orientation timelines', ...(manage ? ['Find training'] : [])].map(tb => (
          <button key={tb} onClick={() => setTab(tb)} style={{ border: 'none', background: 'none', padding: '10px 16px', fontSize: 14, fontWeight: 600, cursor: 'pointer', color: tab === tb ? 'var(--accent-strong)' : 'var(--ink-3)', borderBottom: `2px solid ${tab === tb ? 'var(--accent)' : 'transparent'}`, marginBottom: -1, display: 'flex', alignItems: 'center', gap: 7 }}>{tb === 'Find training' && <Icon name="search" style={{ width: 15, height: 15 }} />}{tb}</button>
        ))}
      </div>

      {tab === 'Find training' ? (
        <SourceFinder onAdd={async (t) => { await learnCall({ action: 'save', training: t }); await load(); }} existingTitles={new Set(list.map(x => x.title.toLowerCase()))} flash={flash} />
      ) : tab === 'Orientation timelines' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', gap: 'var(--gap)' }}>
          {[['clinical', 'Clinical Staff', 'tooth', 'Dental assistants · 11 weeks'], ['clerical', 'Administrative / Front Desk', 'doc', 'Front desk · 6 weeks']].map(([w, t, ic, s]) => (
            <button key={w} className="card" onClick={() => setOrient(w)} style={{ textAlign: 'left', padding: 'var(--pad)', cursor: 'pointer', border: '1px solid var(--line)' }} onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--accent)'} onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--line)'}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 44, height: 44, borderRadius: 'var(--r-md)', background: 'var(--accent-soft)', color: 'var(--accent-strong)', display: 'grid', placeItems: 'center', flex: 'none' }}><Icon name={ic} style={{ width: 22, height: 22 }} /></div>
                <div><div style={{ fontWeight: 600, fontSize: 16 }}>{t}</div><div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 2 }}>{s}</div></div>
                <Icon name="arrowRight" style={{ width: 18, height: 18, color: 'var(--accent)', marginLeft: 'auto' }} />
              </div>
            </button>
          ))}
        </div>
      ) : !list.length ? (
        <div className="card" style={{ padding: 'clamp(28px,5vw,44px)', textAlign: 'center', color: 'var(--ink-3)' }}><Icon name="book" style={{ width: 28, height: 28, display: 'block', margin: '0 auto 8px' }} />No trainings yet</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'calc(var(--gap) + 4px)' }}>
          {sections.map(([cat, items]) => (
            <section key={cat}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '0 2px 12px' }}>
                <h3 style={{ fontSize: 14, textTransform: 'uppercase', letterSpacing: '.05em', color: 'var(--ink-3)', fontFamily: 'var(--font-body)' }}>{cat}</h3>
                <div style={{ flex: 1, height: 1, background: 'var(--line)' }} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {items.map(t => <LearnRow key={t.id} t={t} data={data} opened={!!opened[t.id]} busy={busyId === t.id} onOpen={openIt} onComplete={complete} onEdit={x => setForm({ training: x })} />)}
              </div>
            </section>
          ))}
        </div>
      )}
      {form && <LearnForm training={form.training} data={data} cats={cats} onClose={() => setForm(null)} onSaved={afterForm} onRemoved={afterForm} flash={flash} />}
      {video && <LearnVideo title={video.title} url={video.url} onClose={() => setVideo(null)} />}
    </div>
  );
}

Object.assign(window, { LearningLibrary, OrientationTimeline });
