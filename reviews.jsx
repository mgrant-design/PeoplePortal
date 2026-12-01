/* reviews.jsx — the yearly performance review: the employee's self-review and the
   manager's review, kept on the server (/api/reviews). The employee sees the manager's
   review once it is shared. HR and leadership set the questions.

   The questions are QUESTION SETS, not one list: each set has a year and who it is for —
   an organization, some departments, or everyone — so the questions can change from one
   year to the next and a team can be reviewed on something different from the rest of the
   company. questionsFor() works out which set a person is reviewed on: the most specific
   one for their year wins (department and organization, then department, then
   organization, then company-wide). Before any set exists, everyone gets the plain list. */

function blankSide() { return { ratings: {}, comments: {}, overall: '', done: false }; }
function reviewStatus(rec) {
  if (!rec) return 'Not started';
  if (rec.shared) return 'Shared';
  if (rec.manager && rec.manager.done) return 'Manager done';
  if (rec.self && rec.self.done) return 'Self-review done';
  return 'In progress';
}
const RSTATUS_TONE = { 'Not started': 'badge-todo', 'In progress': 'badge-prog', 'Self-review done': 'badge-prog', 'Manager done': 'badge-warn', 'Shared': 'badge-ok' };

/* ---- Question sets: who they are for, and which one applies to a person ----
   A person's organization is the one their work email belongs to — the same three
   domains the API allows. A set with no organization is for all of them, and a set with
   no departments is for every department. */
const ORG_NAMES = { puredental: 'Pure Dental', foureversmile: 'Four Ever Smile', puredentallab: 'Pure Dental Lab' };
const REVIEW_ORGS = window.PD_ACCESS_RULES.COMPANY_DOMAINS.map(id => ({ id, name: ORG_NAMES[id.split('.')[0]] || id }));
const orgOf = (emp) => (((emp && (emp.workEmail || emp.email)) || '').split('@')[1] || '').toLowerCase();
const orgLabel = (id) => (REVIEW_ORGS.find(o => o.id === id) || {}).name || id;
const THIS_YEAR = new Date().getFullYear();
const REVIEW_NEXT_YEAR = THIS_YEAR + 1;   // the API takes the year after this one, no further

/* a new set for a year, starting from a list of questions (the standard ones by default) */
function newQuestionSet(year, questions) {
  return { id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: '', year: Number(year), org: '', departments: [], questions: (questions || []).map(q => ({ ...q })) };
}
/* every year that has a set, newest first, always including this one and the one chosen */
function reviewYears(sets, chosen) {
  const ys = new Set([THIS_YEAR, Number(chosen) || THIS_YEAR]);
  (sets || []).forEach(st => { if (Number.isFinite(Number(st.year))) ys.add(Number(st.year)); });
  return [...ys].sort((a, b) => b - a);
}
/* does this set cover this person at all */
function setApplies(st, emp) {
  if (st.org && st.org !== orgOf(emp)) return false;
  const depts = st.departments || [];
  return !depts.length || depts.includes((emp && emp.department) || '');
}
/* the most specific set for this person and year; a tie goes to the one written first */
function pickQuestionSet(sets, emp, year) {
  const matches = (sets || []).filter(st => Number(st.year) === Number(year) && setApplies(st, emp));
  const score = (st) => ((st.departments || []).length ? 2 : 0) + (st.org ? 1 : 0);
  return matches.reduce((best, st) => (!best || score(st) > score(best) ? st : best), null);
}
/* the questions to show: their set's, or the plain list when no sets have been written at all */
function questionsFor(sets, emp, year, plain) {
  const st = pickQuestionSet(sets, emp, year);
  if (st) return st.questions || [];
  return (sets || []).length ? [] : (plain || []);
}

/* rating 1–5 */
function RatingPicker({ value, onChange, disabled }) {
  return (
    <div style={{ display: 'flex', gap: 5 }}>
      {REVIEW_SCALE.map(s => (
        <button key={s.v} disabled={disabled} title={s.label} onClick={() => onChange(s.v)}
          style={{ width: 30, height: 30, borderRadius: 8, flex: 'none', fontWeight: 700, fontSize: 13, cursor: disabled ? 'default' : 'pointer',
            border: '1.5px solid', borderColor: value === s.v ? 'var(--accent)' : 'var(--line)',
            background: value === s.v ? 'var(--accent)' : 'var(--surface)', color: value === s.v ? '#fff' : 'var(--ink-3)' }}>{s.v}</button>
      ))}
    </div>
  );
}

/* ---- Questions editor (HR/exec) ----
   One year at a time: pick the year, then the sets that run in it. A set is who it is for
   (organization / departments / everyone) plus its questions. */

const qInp = { width: '100%', padding: '9px 11px', borderRadius: 'var(--r-md)', fontSize: 13.5, border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none', fontFamily: 'var(--font-body)' };
const qLbl = { display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--ink-3)', marginBottom: 5 };

/* These two are top-level components on purpose: one defined inside the editor is a new
   component on every keystroke, which remounts the box and drops the cursor mid-word. */
function QuestionForm({ draft, setDraft, onSave, onCancel, disabled }) {
  return (
    <div className="card" style={{ padding: 12, marginBottom: 10, borderColor: 'var(--accent)', background: 'var(--accent-softer)' }}>
      <input value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })} placeholder="Category (e.g. Teamwork)" style={{ ...qInp, marginBottom: 8, fontWeight: 600 }} />
      <textarea value={draft.text} onChange={e => setDraft({ ...draft, text: e.target.value })} rows={2} placeholder="The question…" style={{ ...qInp, resize: 'vertical', lineHeight: 1.45 }} />
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 13, cursor: 'pointer' }}>
        <input type="checkbox" checked={draft.rated !== false} onChange={e => setDraft({ ...draft, rated: e.target.checked })} />
        Scored 1 to 5, with a written response <span style={{ color: 'var(--ink-3)' }}>(untick for a written response only)</span>
      </label>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
        <button className="btn btn-quiet" style={{ padding: '6px 12px', fontSize: 13 }} onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" style={{ padding: '6px 14px', fontSize: 13 }} disabled={disabled} onClick={onSave}><Icon name="check" /> Save</button>
      </div>
    </div>
  );
}
function ScopeForm({ draft, setDraft, depts, onSave, onCancel, disabled }) {
  const toggle = (d) => { const cur = draft.departments || []; setDraft({ ...draft, departments: cur.includes(d) ? cur.filter(x => x !== d) : [...cur, d] }); };
  return (
    <div className="card" style={{ padding: 14, marginBottom: 10, borderColor: 'var(--accent)', background: 'var(--accent-softer)' }}>
      <label style={qLbl}>Name</label>
      <input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Hygiene team" style={{ ...qInp, marginBottom: 12, fontWeight: 600 }} />
      <label style={qLbl}>Organization</label>
      <select value={draft.org} onChange={e => setDraft({ ...draft, org: e.target.value })} style={{ ...qInp, marginBottom: 12 }}>
        <option value="">All organizations</option>
        {REVIEW_ORGS.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      <label style={qLbl}>Departments</label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
        {depts.map(d => {
          const on = (draft.departments || []).includes(d);
          return <button key={d} onClick={() => toggle(d)} className="badge" style={{ cursor: 'pointer', border: '1.5px solid', borderColor: on ? 'var(--accent)' : 'var(--line)', background: on ? 'var(--accent)' : 'var(--surface)', color: on ? 'var(--on-accent)' : 'var(--ink-3)' }}>{d}</button>;
        })}
        {!depts.length && <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>No departments on the roster yet.</span>}
      </div>
      <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>{(draft.departments || []).length ? 'For the selected departments only.' : 'No department chosen: for everyone in the organization.'}</div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
        <button className="btn btn-quiet" style={{ padding: '6px 12px', fontSize: 13 }} onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" style={{ padding: '6px 14px', fontSize: 13 }} disabled={disabled || !(draft.name || '').trim()} onClick={onSave}><Icon name="check" /> Save</button>
      </div>
    </div>
  );
}

function ReviewQuestionsEditor({ sets, plain, onChange, year, onYear, years, busy }) {
  const [openSet, setOpenSet] = useState(null);     // the set whose questions are showing
  const [qEdit, setQEdit] = useState(null);         // { setId, index | 'new' }
  const [qDraft, setQDraft] = useState({ category: '', text: '' });
  const [scopeEdit, setScopeEdit] = useState(null); // a set id, or 'new'
  const [scopeDraft, setScopeDraft] = useState(null);

  const depts = ((window.HR && window.HR.departments) || []).map(d => d.name || d).filter(Boolean);
  const yearSets = sets.filter(st => Number(st.year) === Number(year));
  const replaceSet = (id, next) => onChange(sets.map(st => st.id === id ? next : st));
  const otherYears = years.filter(y => Number(y) !== Number(year) && sets.some(st => Number(st.year) === Number(y)));

  const startNew = (questions) => { setScopeEdit('new'); setScopeDraft(newQuestionSet(year, questions)); };
  const saveScope = () => {
    const d = { ...scopeDraft, name: (scopeDraft.name || '').trim(), year: Number(year) };
    if (!d.name) return;
    if (scopeEdit === 'new') { onChange([...sets, d]); setOpenSet(d.id); } else replaceSet(scopeEdit, d);
    setScopeEdit(null); setScopeDraft(null);
  };
  const standard = () => { const st = { ...newQuestionSet(year, REVIEW_QUESTIONS), name: 'Company-wide ' + year }; onChange([...sets, st]); setOpenSet(st.id); };
  const copyFrom = (from) => onChange([...sets, ...sets.filter(st => Number(st.year) === Number(from)).map((st, i) => ({ ...st, id: newQuestionSet(year).id + i, year: Number(year), questions: st.questions.map(q => ({ ...q })) }))]);
  const delSet = (st) => { if (window.confirm('Delete "' + st.name + '" and its ' + st.questions.length + ' questions?')) onChange(sets.filter(x => x.id !== st.id)); };
  const dupSet = (st) => onChange([...sets, { ...st, id: newQuestionSet(year).id, name: st.name + ' (copy)', questions: st.questions.map(q => ({ ...q })) }]);

  const startQ = (st, i) => { setQEdit({ setId: st.id, index: i }); setQDraft(i === 'new' ? { category: '', text: '' } : { ...st.questions[i] }); };
  const saveQ = () => {
    const st = sets.find(x => x.id === qEdit.setId);
    if (!st || !qDraft.text.trim()) return;
    const item = { id: qDraft.id || 'q' + Date.now().toString(36), category: (qDraft.category || '').trim() || 'General', text: qDraft.text.trim(), ...(qDraft.rated === false ? { rated: false } : {}) };
    replaceSet(st.id, { ...st, questions: qEdit.index === 'new' ? [...st.questions, item] : st.questions.map((q, i) => i === qEdit.index ? item : q) });
    setQEdit(null);
  };
  const delQ = (st, i) => replaceSet(st.id, { ...st, questions: st.questions.filter((_, j) => j !== i) });
  const scopeLine = (st) => [st.org ? orgLabel(st.org) : 'All organizations', st.departments.length ? st.departments.join(', ') : 'All departments'].join(' · ');

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-3)' }}>Review year</label>
        <select value={year} onChange={e => onYear(Number(e.target.value))} className="dir-select">{years.map(y => <option key={y} value={y}>{y}</option>)}</select>
        {Number(year) < REVIEW_NEXT_YEAR && <button className="btn btn-quiet" style={{ padding: '6px 12px', fontSize: 13 }} onClick={() => onYear(Number(year) + 1)}><Icon name="plus" /> {Number(year) + 1}</button>}
        <span style={{ flex: 1 }} />
        <button className="btn btn-ghost" disabled={busy} onClick={() => startNew([])}><Icon name="plus" /> New question set</button>
      </div>
      <p style={{ fontSize: 13.5, color: 'var(--ink-2)', marginBottom: 12 }}>Each set is who it is for and its questions. For each person the most specific set wins: their department, then their organization, then the company-wide set.</p>

      {scopeEdit === 'new' && <ScopeForm draft={scopeDraft} setDraft={setScopeDraft} depts={depts} disabled={busy} onSave={saveScope} onCancel={() => { setScopeEdit(null); setScopeDraft(null); }} />}

      {yearSets.length === 0 && scopeEdit !== 'new' && (
        <div className="card" style={{ padding: 28, textAlign: 'center' }}>
          <div style={{ fontSize: 14.5, fontWeight: 600, marginBottom: 4 }}>No questions for {year} yet</div>
          <div style={{ fontSize: 13, color: 'var(--ink-3)', marginBottom: 14 }}>{sets.length ? 'Until you add a set, nobody is asked anything for ' + year + '.' : 'Everyone is being asked the standard questions. Add a set to change that.'}</div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button className="btn btn-primary" disabled={busy} onClick={standard}><Icon name="plus" /> Start from the standard questions</button>
            {otherYears.map(y => <button key={y} className="btn btn-ghost" disabled={busy} onClick={() => copyFrom(y)}>Copy {y}</button>)}
            <button className="btn btn-quiet" onClick={() => startNew([])}>Start empty</button>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {yearSets.map(st => (
          <div key={st.id} className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '12px 14px', display: 'flex', alignItems: 'flex-start', gap: 12, background: 'var(--surface-2)' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 700 }}>{st.name}</div>
                <div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 2 }}>{scopeLine(st)} · {st.questions.length} question{st.questions.length === 1 ? '' : 's'}</div>
              </div>
              <button className="btn btn-quiet" style={{ padding: '5px 10px', fontSize: 12.5 }} onClick={() => { setScopeEdit(st.id); setScopeDraft({ ...st, departments: [...st.departments] }); }}>Who it’s for</button>
              <button className="btn btn-quiet" style={{ padding: '5px 10px', fontSize: 12.5 }} disabled={busy} onClick={() => dupSet(st)}>Duplicate</button>
              <button onClick={() => delSet(st)} disabled={busy} title="Delete this set" style={{ border: 'none', background: 'none', color: 'var(--ink-3)', cursor: 'pointer', padding: 4 }}><Icon name="trash" style={{ width: 14, height: 14 }} /></button>
              <button onClick={() => setOpenSet(openSet === st.id ? null : st.id)} title="Show the questions" style={{ border: 'none', background: 'none', color: 'var(--ink-3)', cursor: 'pointer', padding: 4 }}><Icon name="chevron" style={{ width: 16, height: 16, transform: openSet === st.id ? 'rotate(90deg)' : 'none' }} /></button>
            </div>
            {scopeEdit === st.id && <div style={{ padding: '12px 14px 0' }}><ScopeForm draft={scopeDraft} setDraft={setScopeDraft} depts={depts} disabled={busy} onSave={saveScope} onCancel={() => { setScopeEdit(null); setScopeDraft(null); }} /></div>}
            {openSet === st.id && (
              <div style={{ padding: '12px 14px 14px' }}>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
                  <button className="btn btn-ghost" style={{ padding: '6px 12px', fontSize: 13 }} onClick={() => startQ(st, 'new')}><Icon name="plus" /> Add question</button>
                </div>
                {qEdit && qEdit.setId === st.id && qEdit.index === 'new' && <QuestionForm draft={qDraft} setDraft={setQDraft} disabled={busy} onSave={saveQ} onCancel={() => setQEdit(null)} />}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {st.questions.map((q, i) => (qEdit && qEdit.setId === st.id && qEdit.index === i)
                    ? <QuestionForm key={q.id} draft={qDraft} setDraft={setQDraft} disabled={busy} onSave={saveQ} onCancel={() => setQEdit(null)} />
                    : (
                      <div key={q.id} className="card" style={{ padding: '12px 14px', display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                        <div style={{ flex: 1 }}>
                          <span className="badge badge-prog" style={{ marginBottom: 6 }}>{q.category}</span>
                          {q.rated === false && <span className="badge badge-todo" style={{ marginBottom: 6, marginLeft: 6 }}>Written response only</span>}
                          <div style={{ fontSize: 14, fontWeight: 500 }}>{q.text}</div>
                        </div>
                        <button onClick={() => startQ(st, i)} title="Edit" style={{ border: 'none', background: 'none', color: 'var(--ink-3)', cursor: 'pointer', padding: 4 }}><Icon name="pen" style={{ width: 14, height: 14 }} /></button>
                        <button onClick={() => delQ(st, i)} disabled={busy} title="Delete" style={{ border: 'none', background: 'none', color: 'var(--ink-3)', cursor: 'pointer', padding: 4 }}><Icon name="trash" style={{ width: 14, height: 14 }} /></button>
                      </div>
                    ))}
                  {!st.questions.length && <div style={{ fontSize: 13, color: 'var(--ink-3)', padding: '6px 2px' }}>No questions in this set yet.</div>}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---- Review detail (fill self or manager side) ---- */
function ReviewDetail({ emp, me, access, questions, year, rec, onSave, onShare, onBack, busy, err }) {
  const isSelf = me.id === emp.id;
  const isMgr = access.caps.viewAll || access.caps.viewTeam;
  const editable = isSelf ? 'self' : (isMgr ? 'manager' : null);
  const [self, setSelf] = useState(() => rec && rec.self ? { ...blankSide(), ...rec.self } : blankSide());
  const [mgr, setMgr] = useState(() => rec && rec.manager ? { ...blankSide(), ...rec.manager } : blankSide());
  const side = editable === 'self' ? self : mgr;
  const setSide = editable === 'self' ? setSelf : setMgr;
  const seeManager = isMgr || access.caps.viewAll || (rec && rec.shared);

  const setRating = (qid, v) => setSide(s => ({ ...s, ratings: { ...s.ratings, [qid]: v } }));
  const setComment = (qid, v) => setSide(s => ({ ...s, comments: { ...s.comments, [qid]: v } }));
  const submit = (markDone) => {
    onSave(emp.id, editable, { ...side, done: markDone });
  };

  const cats = [...new Set(questions.map(q => q.category))];
  const avg = (s) => { const vals = questions.filter(q => q.rated !== false).map(q => s.ratings[q.id]).filter(Boolean); return vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1) : '—'; };

  return (
    <div className="fade-in">
      <button className="btn btn-quiet" onClick={onBack} style={{ marginBottom: 14, marginLeft: -10 }}><Icon name="arrowLeft" /> Back</button>
      <div className="card" style={{ padding: 'clamp(18px,3vw,24px)', marginBottom: 'var(--gap)', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <PhotoAvatar emp={emp} size={52} />
        <div style={{ flex: 1, minWidth: 180 }}>
          <h1 style={{ fontSize: 'clamp(19px,2.4vw,24px)' }}>{isSelf ? 'My performance review' : emp.name}</h1>
          <p style={{ color: 'var(--ink-2)', fontSize: 13.5, marginTop: 3 }}>{emp.jobTitle} · {emp.loc} · Review cycle {year}</p>
        </div>
        <div style={{ display: 'flex', gap: 18 }}>
          <div style={{ textAlign: 'center' }}><div style={{ fontSize: 11, color: 'var(--ink-3)', fontWeight: 700, textTransform: 'uppercase' }}>Self</div><div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 22 }}>{avg(self)}</div></div>
          {seeManager && <div style={{ textAlign: 'center' }}><div style={{ fontSize: 11, color: 'var(--ink-3)', fontWeight: 700, textTransform: 'uppercase' }}>Manager</div><div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 22 }}>{avg(mgr)}</div></div>}
        </div>
      </div>

      {editable && <div className="card" style={{ padding: '12px 16px', marginBottom: 'var(--gap)', display: 'flex', alignItems: 'center', gap: 10, background: 'var(--accent-softer)' }}>
        <Icon name="pen" style={{ width: 16, height: 16, color: 'var(--accent-strong)', flex: 'none' }} />
        <span style={{ fontSize: 13.5, fontWeight: 600 }}>You’re completing the {editable === 'self' ? 'self-assessment' : 'manager review'}.</span>
      </div>}

      {cats.map(cat => (
        <div key={cat} style={{ marginBottom: 'var(--gap)' }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.05em', color: 'var(--ink-3)', margin: '0 2px 10px' }}>{cat}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {questions.filter(q => q.category === cat).map(q => (
              <div key={q.id} className="card" style={{ padding: 'var(--pad)' }}>
                <div style={{ fontSize: 14.5, fontWeight: 500, marginBottom: 12 }}>{q.text}</div>
                <div style={{ display: 'grid', gridTemplateColumns: seeManager ? 'repeat(auto-fit,minmax(240px,1fr))' : '1fr', gap: 16 }}>
                  {/* self */}
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--ink-3)', marginBottom: 7 }}>Self-assessment</div>
                    {q.rated !== false && <RatingPicker value={self.ratings[q.id]} onChange={editable === 'self' ? v => setRating(q.id, v) : () => {}} disabled={editable !== 'self'} />}
                    {editable === 'self'
                      ? <textarea value={self.comments[q.id] || ''} onChange={e => setComment(q.id, e.target.value)} rows={q.rated === false ? 4 : 2} placeholder={q.rated === false ? 'Write your response…' : 'Add a written response…'} style={{ width: '100%', marginTop: q.rated === false ? 0 : 8, padding: '8px 10px', borderRadius: 'var(--r-sm)', border: '1px solid var(--line)', fontSize: 13, background: 'var(--surface)', color: 'var(--ink)', outline: 'none', resize: 'vertical', lineHeight: 1.45, fontFamily: 'var(--font-body)' }} />
                      : self.comments[q.id] && <p style={{ fontSize: 13, color: 'var(--ink-2)', marginTop: q.rated === false ? 0 : 7, whiteSpace: 'pre-wrap' }}>{self.comments[q.id]}</p>}
                  </div>
                  {/* manager */}
                  {seeManager && (
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--ink-3)', marginBottom: 7 }}>Manager</div>
                      {q.rated !== false && <RatingPicker value={mgr.ratings[q.id]} onChange={editable === 'manager' ? v => setRating(q.id, v) : () => {}} disabled={editable !== 'manager'} />}
                      {editable === 'manager'
                        ? <textarea value={mgr.comments[q.id] || ''} onChange={e => setComment(q.id, e.target.value)} rows={q.rated === false ? 4 : 2} placeholder={q.rated === false ? 'Write your response…' : 'Add a written response…'} style={{ width: '100%', marginTop: q.rated === false ? 0 : 8, padding: '8px 10px', borderRadius: 'var(--r-sm)', border: '1px solid var(--line)', fontSize: 13, background: 'var(--surface)', color: 'var(--ink)', outline: 'none', resize: 'vertical', lineHeight: 1.45, fontFamily: 'var(--font-body)' }} />
                        : mgr.comments[q.id] && <p style={{ fontSize: 13, color: 'var(--ink-2)', marginTop: q.rated === false ? 0 : 7, whiteSpace: 'pre-wrap' }}>{mgr.comments[q.id]}</p>}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {editable && (
        <div className="card" style={{ padding: 'var(--pad)', marginBottom: 'var(--gap)' }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Overall {editable === 'self' ? 'self-' : ''}summary</div>
          <textarea value={side.overall} onChange={e => setSide(s => ({ ...s, overall: e.target.value }))} rows={3} placeholder="Highlights, goals, and development areas…" style={{ width: '100%', padding: '10px 12px', borderRadius: 'var(--r-md)', border: '1.5px solid var(--line)', fontSize: 14, background: 'var(--surface)', color: 'var(--ink)', outline: 'none', resize: 'vertical', lineHeight: 1.5 }} />
        </div>
      )}

      {!questions.length && <div className="card" style={{ padding: 28, textAlign: 'center', marginBottom: 'var(--gap)', color: 'var(--ink-3)', fontSize: 13.5 }}>No review questions apply to {isSelf ? 'you' : emp.name} for {year} yet.</div>}
      {err && <div style={{ fontSize: 13, color: 'var(--danger)', marginBottom: 10, textAlign: 'right' }}>{err}</div>}
      {editable && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" disabled={busy} onClick={() => submit(false)}><Icon name="check" /> Save draft</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => submit(true)}><Icon name="check" /> Submit</button>
          {editable === 'manager' && (rec && rec.manager && rec.manager.done) && !(rec && rec.shared) && <button className="btn btn-primary" disabled={busy} onClick={() => onShare(emp.id)}><Icon name="mail" /> Share</button>}
        </div>
      )}
      {!editable && <p style={{ fontSize: 12.5, color: 'var(--ink-3)', textAlign: 'center' }}>You have view access to this review.</p>}
    </div>
  );
}

/* ---- Reviews home (role-aware) ---- */
function Reviews({ me, access, list, flash }) {
  const [reviews, setReviews] = useState({});        // empId → this year's review, as the server holds it
  const [questions, setQuestions] = useState(REVIEW_QUESTIONS);   // the plain list, used until sets are written
  const [sets, setSets] = useState([]);
  const [year, setYear] = useState(THIS_YEAR);
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const isHR = access.caps.viewAll;
  const isMgr = access.caps.viewTeam;
  const isLeader = isHR || isMgr;
  const editsQuestions = access.flags.isAdmin || access.flags.isHR || access.flags.isExec;
  const [tab, setTab] = useState('Reviews');
  const [find, setFind] = useState('');

  const load = () => Promise.all([
    pdApi('/api/reviews', { query: { year } }).then(d => { if (d.questions) setQuestions(d.questions); setSets(d.sets || []); setReviews(r => ({ ...r, [me.id]: d.review })); }),
    isLeader ? pdApi('/api/reviews', { query: { team: 1, year } }).then(d => setReviews(r => { const n = { ...r }; (d.reviews || []).forEach(x => { n[x.empId] = x; }); return n; })) : null,
  ]).catch(e => setErr('Couldn’t load reviews: ' + e.message));
  /* another year is another set of reviews: drop the old ones before the new ones arrive */
  useEffect(() => { setReviews({}); setSel(null); load(); }, [year]);
  const years = reviewYears(sets, year);
  const forPerson = (emp) => questionsFor(sets, emp, year, questions);
  const setIdFor = (emp) => { const st = pickQuestionSet(sets, emp, year); return st ? st.id : undefined; };
  /* one change on the server, then the page shows what the server holds */
  const send = (body, okText) => {
    setBusy(true); setErr('');
    return pdApi('/api/reviews', { method: 'POST', body })
      .then(() => { if (okText && flash) flash(okText); return load(); })
      .catch(e => setErr(e.message))
      .finally(() => setBusy(false));
  };
  /* search by name: every word typed must appear in the name, in any order */
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length ? list.filter(e => { const n = String(e.name || '').toLowerCase(); return words.every(w => n.includes(w)); }) : list;
  const personFor = (empId) => (empId === me.id ? me : list.find(e => e.id === empId));
  const save = (empId, side, data) => send({ action: 'save', empId, side, data, year, setId: setIdFor(personFor(empId)) }, data.done ? 'Review submitted.' : 'Draft saved.');
  const share = (empId) => send({ action: 'share', empId, year }, 'Shared with the employee.');
  const saveSets = (next) => send({ action: 'questionSets', sets: next }, 'Questions saved.');

  // employee with no team view → straight to own review
  if (!isLeader) {
    return <ReviewDetail key={JSON.stringify(reviews[me.id] || {})} emp={me} me={me} access={access} questions={forPerson(me)} year={year} rec={reviews[me.id]} onSave={save} onShare={share} onBack={() => {}} busy={busy} err={err} />;
  }
  if (sel) {
    const emp = list.find(e => e.id === sel) || me;
    return <ReviewDetail key={JSON.stringify(reviews[sel] || {})} emp={emp} me={me} access={access} questions={forPerson(emp)} year={year} rec={reviews[sel]} onSave={save} onShare={share} onBack={() => setSel(null)} busy={busy} err={err} />;
  }

  return (
    <div className="fade-in">
      <div style={{ marginBottom: 18 }}>
        <h1 style={{ fontSize: 'clamp(22px,3vw,28px)' }}>Performance reviews</h1>
        <p style={{ color: 'var(--ink-2)', fontSize: 14.5, marginTop: 6 }}>{isHR ? 'Review cycle ' + year + ' · questions by organization, department and year, and who has finished' : 'Your team’s reviews · cycle ' + year}</p>
      </div>

      {err && <div style={{ fontSize: 13, color: 'var(--danger)', marginBottom: 12 }}>{err}</div>}
      {tab === 'Reviews' && (
        <div style={{ position: 'relative', maxWidth: 420, marginBottom: 12 }}>
          <Icon name="search" style={{ position: 'absolute', left: 13, top: '50%', transform: 'translateY(-50%)', width: 16, height: 16, color: 'var(--ink-3)' }} />
          <input value={find} onChange={e => setFind(e.target.value)} placeholder="Search by name…" aria-label="Search reviews by name"
            style={{ width: '100%', padding: '10px 12px 10px 36px', borderRadius: 'var(--r-pill)', fontSize: 14, border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none' }} />
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-3)' }}>Cycle</label>
        <select value={year} onChange={e => setYear(Number(e.target.value))} className="dir-select">{years.map(y => <option key={y} value={y}>{y}</option>)}</select>
      </div>
      {editsQuestions && (
        <div style={{ display: 'flex', gap: 4, marginBottom: 'var(--gap)', borderBottom: '1px solid var(--line)' }}>
          {['Reviews', 'Questions'].map(tb => (
            <button key={tb} onClick={() => setTab(tb)} style={{ border: 'none', background: 'none', padding: '10px 16px', fontSize: 14, fontWeight: 600, cursor: 'pointer', color: tab === tb ? 'var(--accent-strong)' : 'var(--ink-3)', borderBottom: `2px solid ${tab === tb ? 'var(--accent)' : 'transparent'}`, marginBottom: -1 }}>{tb}</button>
          ))}
        </div>
      )}

      {editsQuestions && tab === 'Questions'
        ? <ReviewQuestionsEditor sets={sets} plain={questions} onChange={saveSets} year={year} onYear={setYear} years={years} busy={busy} />
        : (
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="card" style={{ border: 'none', borderRadius: 0, padding: '11px var(--pad)', background: 'var(--surface-2)', display: 'flex', alignItems: 'center', gap: 12, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)' }}>
              <span style={{ flex: 1 }}>Employee</span><span style={{ flex: 'none', width: 130 }} className="dir-loc">Status</span><span style={{ flex: 'none', width: 20 }}></span>
            </div>
            {shown.map((e, i) => {
              const st = reviewStatus(reviews[e.id]);
              return (
                <button key={e.id} onClick={() => setSel(e.id)} style={{ width: '100%', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 14, padding: '11px var(--pad)', border: 'none', borderTop: '1px solid var(--line-soft)', background: 'var(--surface)', cursor: 'pointer' }}
                  onMouseEnter={ev => ev.currentTarget.style.background = 'var(--surface-2)'} onMouseLeave={ev => ev.currentTarget.style.background = 'var(--surface)'}>
                  <PhotoAvatar emp={e} size={38} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 14.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.name}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{e.jobTitle}</div>
                  </div>
                  <span className={`badge ${RSTATUS_TONE[st]}`} style={{ flex: 'none' }}>{st}</span>
                  <Icon name="chevron" style={{ width: 16, height: 16, color: 'var(--ink-3)', flex: 'none' }} />
                </button>
              );
            })}
            {list.length === 0 && <div style={{ padding: 40, textAlign: 'center', color: 'var(--ink-3)' }}>No team members to review.</div>}
            {list.length > 0 && shown.length === 0 && <div style={{ padding: 40, textAlign: 'center', color: 'var(--ink-3)' }}>No one matches “{find.trim()}”.</div>}
          </div>
        )}
    </div>
  );
}

Object.assign(window, { Reviews, reviewStatus });
