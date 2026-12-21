/* observances.jsx — the Home page extras: announcements, thank-you banners and the dental calendar.

   Announcements and the calendar choices live in the shared org settings (sections
   "announcements" and "observances", see api/orgconfig). Everyone reads them; only HR and
   administrators change them (the server checks this too).

   The dental dates below are a built-in list. A date shows nowhere until HR approves it
   ("Review the dental calendar"). Each year's date is worked out from its rule, so nothing
   has to be typed in again every year. Dates with a `banner` also put a thank-you banner
   at the top of Home while they last. */

const OBS_BUILTIN = [
  { id: 'feb-gum', name: 'Gum Disease Awareness Month', rule: { t: 'month', m: 2 }, blurb: 'A good month to remind patients that healthy gums matter as much as healthy teeth.' },
  { id: 'mar-assist', name: 'Dental Assistants Recognition Week', rule: { t: 'week', m: 3, n: 1 }, banner: 'Thank you to our dental assistants! You keep every appointment running smoothly and every patient comfortable. We appreciate you.', emoji: '\u{1F499}' },
  { id: 'mar-appr', name: 'Employee Appreciation Day', rule: { t: 'nth', m: 3, n: 1, dow: 5 }, banner: 'Happy Employee Appreciation Day! Thank you for everything you do for our patients and for each other.', emoji: '\u{1F31F}' },
  { id: 'mar-dentist', name: 'Dentist Day', rule: { t: 'day', m: 3, d: 6 }, banner: 'Happy Dentist Day! Thank you to our dentists for the skill, care and leadership you bring to every patient, every day.', emoji: '\u{1F9B7}' },
  { id: 'mar-woh', name: 'World Oral Health Day', rule: { t: 'day', m: 3, d: 20 }, blurb: 'Recognized worldwide by the FDI World Dental Federation.' },
  { id: 'apr-cancer', name: 'Oral Cancer Awareness Month', rule: { t: 'month', m: 4 }, blurb: 'Oral cancer screenings save lives.' },
  { id: 'apr-hyg', name: 'Dental Hygienist Week', rule: { t: 'week', m: 4, n: 2 }, banner: 'Thank you to our dental hygienists! Your gentle care and patient education change smiles and lives. We appreciate you.', emoji: '\u{1FAA5}' },
  { id: 'apr-admin', name: 'Administrative Professionals Week', rule: { t: 'lastweek', m: 4 }, banner: 'Thank you to our administrative professionals! You keep everything organized and running. We appreciate you.', emoji: '\u{1F4CB}' },
  { id: 'may-recep', name: 'National Receptionist\u2019s Day', rule: { t: 'day', m: 5, d: 12 }, banner: 'Thank you to our front desk team! You are the first smile our patients see, and you make every visit welcoming.', emoji: '\u{1F60A}' },
  { id: 'may-rcweek', name: 'Root Canal Awareness Week', rule: { t: 'week', m: 5, n: 2 }, blurb: 'A friendly reminder that a root canal relieves pain, not causes it.' },
  { id: 'may-rcday', name: 'Root Canal Day', rule: { t: 'nth', m: 5, n: 2, dow: 3 } },
  { id: 'smile-month', name: 'National Smile Month', rule: { t: 'range', m: 5, d: 11, em: 6, ed: 11 }, blurb: 'The Oral Health Foundation raises awareness of important oral health issues. dentalhealth.org/smilemonth' },
  { id: 'jun-love', name: 'National I Love My Dentist Day', rule: { t: 'day', m: 6, d: 2 }, banner: 'Happy I Love My Dentist Day! Thank you to our dentists. We love working with you.', emoji: '\u{1F9B7}' },
  { id: 'jun-div', name: 'Dental Diversity Month', rule: { t: 'month', m: 6 }, blurb: 'We celebrate the dentists, hygienists and dental professionals of all backgrounds who bring their unique perspectives and experiences to the operatory every single day. Representation matters, in the waiting room and behind the drill.' },
  { id: 'jul-letter', name: 'Write a Letter Appreciation Week', rule: { t: 'range', m: 7, d: 1, em: 7, ed: 7 }, blurb: 'Write a note to thank a teammate.' },
  { id: 'aug-fresh', name: 'National Fresh Breath Day', rule: { t: 'day', m: 8, d: 6 } },
  { id: 'aug-fairy', name: 'Tooth Fairy Day', rule: { t: 'day', m: 8, d: 22 } },
  { id: 'sep-gum', name: 'Gum Care Month', rule: { t: 'month', m: 9 } },
  { id: 'oct-hyg', name: 'Dental Hygiene Month', rule: { t: 'month', m: 10 } },
  { id: 'oct-smile', name: 'World Smile Day', rule: { t: 'nth', m: 10, n: 1, dow: 5 } },
  { id: 'oct-boss', name: 'Boss\u2019s Day', rule: { t: 'boss', m: 10, d: 16 }, banner: 'Happy Boss\u2019s Day! Thank you to our leaders and managers for guiding and supporting our teams.', emoji: '\u{1F44F}' },
  { id: 'nov-tmj', name: 'TMJ Awareness Month', rule: { t: 'month', m: 11 } },
  { id: 'nov-mouth', name: 'Mouth Cancer Awareness Month', rule: { t: 'month', m: 11 } },
  { id: 'dec-hand', name: 'Hand Washing Awareness Month', rule: { t: 'month', m: 12 }, blurb: 'A reminder to practice good handwashing!' },
];

const OBS_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const OBS_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* the first and last day (local dates) an observance covers in a year; weeks run Sunday to Saturday */
function obsSpan(rule, y) {
  const D = (m, d) => new Date(y, m - 1, d);
  const addDays = (dt, n) => new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + n);
  switch (rule.t) {
    case 'month': return [D(rule.m, 1), D(rule.m + 1, 0)];
    case 'day': return [D(rule.m, rule.d), D(rule.m, rule.d)];
    case 'range': { const e = D(rule.em, rule.ed); return [D(rule.m, rule.d), e < D(rule.m, rule.d) ? new Date(y + 1, rule.em - 1, rule.ed) : e]; }
    case 'nth': { const first = D(rule.m, 1); const d = D(rule.m, 1 + ((rule.dow - first.getDay() + 7) % 7) + (rule.n - 1) * 7); return [d, d]; }
    case 'week': { const first = D(rule.m, 1); const s = D(rule.m, 1 + ((7 - first.getDay()) % 7) + (rule.n - 1) * 7); return [s, addDays(s, 6)]; }
    case 'lastweek': { const last = D(rule.m + 1, 0); const sat = addDays(last, -((last.getDay() + 1) % 7)); return [addDays(sat, -6), sat]; }
    case 'boss': { const d = D(rule.m, rule.d); const w = d.getDay(); return [w === 6 ? addDays(d, -1) : w === 0 ? addDays(d, 1) : d, w === 6 ? addDays(d, -1) : w === 0 ? addDays(d, 1) : d]; }
    default: return [D(1, 1), D(1, 1)];
  }
}

/* every built-in and company date with this year's span; `on` is whether HR approved it */
function obsAll(saved, y) {
  const list = Array.isArray(saved) ? saved : [];
  const on = new Map(list.filter(x => !x.custom).map(x => [x.id, x.on === true]));
  const built = OBS_BUILTIN.map(o => ({ ...o, on: on.get(o.id) === true }));
  const custom = list.filter(x => x.custom).map(x => ({
    id: x.id, name: x.name, custom: true, on: x.on !== false, banner: x.banner || '', emoji: '\u{1F499}', rule: x.endMonth ? { t: 'range', m: x.month, d: x.day, em: x.endMonth, ed: x.endDay } : { t: 'day', m: x.month, d: x.day },
  }));
  return [...built, ...custom].map(o => { const [start, end] = obsSpan(o.rule, y); return { ...o, start, end }; });
}
const obsDay = (dt) => new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
function obsFmt(dt) { return `${OBS_MONTHS[dt.getMonth()].slice(0, 3)} ${dt.getDate()}`; }
function obsWhen(o) {
  if (o.rule.t === 'month') return OBS_MONTHS[o.start.getMonth()];
  return o.start.getTime() === o.end.getTime() ? `${OBS_DAYS[o.start.getDay()]}, ${obsFmt(o.start)}` : `${obsFmt(o.start)} to ${obsFmt(o.end)}`;
}
const obsIso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

/* one org section kept in state; a save shows the server's copy (which carries who posted and when) */
function useHomeSection(section) {
  const [value, setValue] = useState(() => (window.HR && Array.isArray(window.HR[section]) ? window.HR[section] : []));
  const [status, setStatus] = useState('idle');
  const save = useCallback(async (next) => {
    setStatus('saving');
    try {
      const r = await saveOrgSection(section, next);
      const saved = r && Array.isArray(r[section]) ? r[section] : next;
      if (window.HR) window.HR[section] = saved;
      setValue(saved); setStatus('saved');
      setTimeout(() => setStatus(s => (s === 'saved' ? 'idle' : s)), 1600);
    } catch (e) {
      setValue(window.HR && Array.isArray(window.HR[section]) ? window.HR[section] : []);
      setStatus(e.message === 'conflict' ? 'conflict' : 'error');
    }
  }, [section]);
  return [value, save, status];
}

const obsInput = { width: '100%', padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 'var(--r-sm)', fontSize: 13, background: 'var(--surface)', fontFamily: 'inherit' };
const obsLabel = { fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 5 };
function ObsStatus({ status }) {
  return (<>
    {status === 'saving' && <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>Saving…</span>}
    {status === 'saved' && <span style={{ fontSize: 11.5, color: 'var(--accent-strong)' }}>Saved</span>}
    {status === 'conflict' && <span style={{ fontSize: 11.5, color: 'oklch(0.5 0.16 25)' }}>Someone else saved. Reload.</span>}
    {status === 'error' && <span style={{ fontSize: 11.5, color: 'oklch(0.5 0.16 25)' }}>Could not save</span>}
  </>);
}

/* thank-you banners for the approved dates that are on today */
function DashBanners() {
  const [saved] = useHomeSection('observances');
  const t = obsDay(new Date());
  const live = obsAll(saved, t.getFullYear()).filter(o => o.on && o.banner && t >= o.start && t <= o.end);
  if (!live.length) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--gap)', marginBottom: 'var(--gap)' }}>
      {live.map(o => (
        <div key={o.id} className="card" style={{ padding: 'var(--pad)', display: 'flex', alignItems: 'center', gap: 16, background: 'var(--accent-soft)', border: '1px solid var(--accent)' }}>
          <div style={{ fontSize: 34, lineHeight: 1, flex: 'none' }}>{o.emoji || '\u{1F499}'}</div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 18, color: 'var(--accent-strong)' }}>{o.name}</div>
            <div style={{ fontSize: 14, color: 'var(--ink)', marginTop: 3, lineHeight: 1.5 }}>{o.banner}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function DashAnnouncements({ access }) {
  const [list, save, status] = useHomeSection('announcements');
  const canEdit = !!(access && access.flags && (access.flags.isAdmin || access.flags.isHR));
  const [form, setForm] = useState(null);
  const today = obsIso(new Date());
  const live = list.filter(a => a.start <= today && (!a.end || a.end >= today)).sort((a, b) => (b.start || '').localeCompare(a.start || ''));
  const other = list.filter(a => !live.includes(a)).sort((a, b) => (b.start || '').localeCompare(a.start || ''));
  if (!live.length && !canEdit) return null;

  const put = () => {
    if (!String(form.title).trim()) return;
    const item = { ...form, title: form.title.trim(), body: String(form.body || '').trim(), id: form.id || 'a' + Date.now().toString(36) };
    save(form.id ? list.map(a => (a.id === form.id ? { ...a, ...item } : a)) : [...list, item]);
    setForm(null);
  };
  const row = (a, dim) => (
    <div key={a.id} style={{ padding: '12px 4px', borderTop: '1px solid var(--line-soft)', opacity: dim ? 0.65 : 1 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 14.5, flex: 1 }}>{a.title}</div>
        {canEdit && <>
          <button className="btn btn-quiet" style={{ padding: 5 }} title="Edit" onClick={() => setForm({ ...a })}><Icon name="pen" style={{ width: 13, height: 13 }} /></button>
          <button className="btn btn-quiet" style={{ padding: 5 }} title="Remove" onClick={() => { if (window.confirm('Remove this announcement?')) save(list.filter(x => x.id !== a.id)); }}><Icon name="trash" style={{ width: 13, height: 13 }} /></button>
        </>}
      </div>
      {a.body && <div style={{ fontSize: 13.5, color: 'var(--ink-2)', marginTop: 4, lineHeight: 1.55, whiteSpace: 'pre-line' }}>{a.body}</div>}
      <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 5 }}>
        {dim ? (a.start > today ? `Starts ${a.start}` : `Ended ${a.end}`) : `Posted ${a.start}${a.end ? ` · shows until ${a.end}` : ''}`}
      </div>
    </div>
  );

  return (
    <div className="card" style={{ padding: 'var(--pad)', marginBottom: 'var(--gap)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <div style={{ width: 30, height: 30, borderRadius: 'var(--r-md)', display: 'grid', placeItems: 'center', background: 'var(--accent-soft)', color: 'var(--accent-strong)', flex: 'none' }}><Icon name="bell" style={{ width: 16, height: 16 }} /></div>
        <h3 style={{ fontSize: 16, flex: 1 }}>Announcements</h3>
        <ObsStatus status={status} />
        {canEdit && !form && <button className="btn btn-primary" style={{ padding: '6px 12px', fontSize: 12.5 }} onClick={() => setForm({ title: '', body: '', start: today, end: '' })}><Icon name="plus" style={{ width: 13, height: 13 }} /> Post an announcement</button>}
      </div>

      {form && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '10px 0 14px' }}>
          <label><div style={obsLabel}>Title</div><input style={obsInput} value={form.title} maxLength={120} onChange={e => setForm({ ...form, title: e.target.value })} autoFocus /></label>
          <label><div style={obsLabel}>Message</div><textarea style={{ ...obsInput, minHeight: 90, resize: 'vertical' }} value={form.body} maxLength={2000} onChange={e => setForm({ ...form, body: e.target.value })} /></label>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 150px' }}><div style={obsLabel}>Show from</div><input type="date" style={obsInput} value={form.start} onChange={e => setForm({ ...form, start: e.target.value })} /></label>
            <label style={{ flex: '1 1 150px' }}><div style={obsLabel}>Show until (optional)</div><input type="date" style={obsInput} value={form.end || ''} onChange={e => setForm({ ...form, end: e.target.value })} /></label>
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button className="btn btn-ghost" onClick={() => setForm(null)}>Cancel</button>
            <button className="btn btn-primary" disabled={!form.title.trim() || !form.start || (form.end && form.end < form.start)} onClick={put}><Icon name="check" /> Post</button>
          </div>
        </div>
      )}

      {live.length ? live.map(a => row(a, false)) : <p style={{ fontSize: 13, color: 'var(--ink-3)', margin: '8px 0 0' }}>No announcements right now.</p>}
      {canEdit && other.length > 0 && (<>
        <div style={{ ...obsLabel, marginTop: 14 }}>Scheduled and past (only HR and administrators see these)</div>
        {other.map(a => row(a, true))}
      </>)}
    </div>
  );
}

/* the approve-or-hide list and the company's own dates, for HR and administrators */
function CalendarReview({ saved, save, onClose }) {
  const y = new Date().getFullYear();
  const all = obsAll(saved, y);
  const [nd, setNd] = useState(null);
  const setOn = (o, on) => {
    const rest = (saved || []).filter(x => x.id !== o.id);
    if (o.custom) save([...rest, { ...(saved || []).find(x => x.id === o.id), on }]);
    else save([...rest, { id: o.id, on }]);
  };
  const setAll = (on) => save([...(saved || []).filter(x => x.custom).map(x => ({ ...x, on })), ...OBS_BUILTIN.map(o => ({ id: o.id, on }))]);
  const addCustom = () => {
    if (!nd.name.trim() || !nd.month || !nd.day) return;
    save([...(saved || []), { id: 'c' + Date.now().toString(36), custom: true, on: true, name: nd.name.trim(), month: +nd.month, day: +nd.day, banner: nd.banner.trim(), ...(nd.endMonth && nd.endDay ? { endMonth: +nd.endMonth, endDay: +nd.endDay } : {}) }]);
    setNd(null);
  };
  const sorted = all.slice().sort((a, b) => a.start - b.start || a.end - b.end);
  return ReactDOM.createPortal((
    <div className="fade-in" onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'oklch(0.2 0.03 250 / 0.45)', display: 'grid', placeItems: 'start center', overflowY: 'auto', padding: '4vh 16px' }}>
      <div onClick={e => e.stopPropagation()} className="card" style={{ width: 'min(720px, 96vw)', maxHeight: '92vh', overflowY: 'auto', padding: 'var(--pad)', boxShadow: 'var(--shadow-lg)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
          <h3 style={{ fontSize: 18, flex: 1 }}>The dental calendar</h3>
          <button className="btn btn-ghost" onClick={onClose}>Done</button>
        </div>
        <p style={{ fontSize: 13, color: 'var(--ink-2)', margin: '0 0 12px', lineHeight: 1.5 }}>Tick the dates that should show on Home. Each year&rsquo;s dates are worked out automatically. A star means that date also puts a thank-you banner at the top of Home while it lasts. These are the dates for {y}; please check them against the ADA, ADHA and ADAA before approving, since the sponsors sometimes move them.</p>
        <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          <button className="btn btn-quiet" style={{ fontSize: 12.5 }} onClick={() => setAll(true)}>Approve all</button>
          <button className="btn btn-quiet" style={{ fontSize: 12.5 }} onClick={() => setAll(false)}>Hide all</button>
        </div>
        {sorted.map(o => (
          <label key={o.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 4px', borderTop: '1px solid var(--line-soft)', cursor: 'pointer' }}>
            <input type="checkbox" checked={o.on} onChange={e => setOn(o, e.target.checked)} style={{ marginTop: 3 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 13.5 }}>{o.banner ? '\u2605 ' : ''}{o.name}{o.custom && <span className="badge" style={{ marginLeft: 8, fontSize: 10.5 }}>Ours</span>}</div>
              <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>{obsWhen(o)}</div>
            </div>
            {o.custom && <button type="button" className="btn btn-quiet" style={{ padding: 5 }} title="Remove" onClick={ev => { ev.preventDefault(); save((saved || []).filter(x => x.id !== o.id)); }}><Icon name="trash" style={{ width: 13, height: 13 }} /></button>}
          </label>
        ))}
        <div style={{ borderTop: '1px solid var(--line-soft)', marginTop: 6, paddingTop: 12 }}>
          {!nd ? <button className="btn btn-quiet" style={{ fontSize: 12.5 }} onClick={() => setNd({ name: '', month: '', day: '', endMonth: '', endDay: '', banner: '' })}><Icon name="plus" style={{ width: 13, height: 13 }} /> Add our own date</button> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label><div style={obsLabel}>Name</div><input style={obsInput} value={nd.name} onChange={e => setNd({ ...nd, name: e.target.value })} /></label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {[['month', 'Month'], ['day', 'Day'], ['endMonth', 'Ends in month (optional)'], ['endDay', 'Ends on day']].map(([k, l]) => (
                  <label key={k} style={{ flex: '1 1 110px' }}><div style={obsLabel}>{l}</div>
                    {k.endsWith('onth') ? <select style={obsInput} value={nd[k]} onChange={e => setNd({ ...nd, [k]: e.target.value })}><option value="">—</option>{OBS_MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
                      : <input type="number" min="1" max="31" style={obsInput} value={nd[k]} onChange={e => setNd({ ...nd, [k]: e.target.value })} />}
                  </label>
                ))}
              </div>
              <label><div style={obsLabel}>Thank-you banner message (optional)</div><input style={obsInput} value={nd.banner} maxLength={300} onChange={e => setNd({ ...nd, banner: e.target.value })} /></label>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button className="btn btn-ghost" onClick={() => setNd(null)}>Cancel</button>
                <button className="btn btn-primary" disabled={!nd.name.trim() || !nd.month || !nd.day} onClick={addCustom}><Icon name="check" /> Add</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  ), document.body);
}

/* what is on now and what is coming in the next six weeks */
function DashComingUp({ access }) {
  const [saved, save, status] = useHomeSection('observances');
  const [review, setReview] = useState(false);
  const canEdit = !!(access && access.flags && (access.flags.isAdmin || access.flags.isHR));
  const t = obsDay(new Date());
  const horizon = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 42);
  const all = obsAll(saved, t.getFullYear()).concat(obsAll(saved, t.getFullYear() + 1).filter(o => o.start < horizon && o.start.getFullYear() > t.getFullYear()));
  const on = all.filter(o => o.on && o.end >= t && o.start <= horizon).sort((a, b) => a.start - b.start);
  const now = on.filter(o => o.start <= t), soon = on.filter(o => o.start > t);
  if (!on.length && !canEdit) return null;
  const line = (o, isNow) => (
    <div key={o.id + o.start.getFullYear()} style={{ padding: '9px 2px', borderTop: '1px solid var(--line-soft)' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <div style={{ fontWeight: 600, fontSize: 13.5, flex: 1 }}>{o.name}</div>
        <span className={'badge ' + (isNow ? 'badge-ok' : '')} style={{ fontSize: 11 }}>{isNow ? 'Now' : obsWhen(o)}</span>
      </div>
      {isNow && <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>{obsWhen(o)}</div>}
      {o.blurb && <div style={{ fontSize: 12.5, color: 'var(--ink-2)', marginTop: 3, lineHeight: 1.45 }}>{o.blurb}</div>}
    </div>
  );
  return (
    <div className="card" style={{ padding: 'var(--pad)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <div style={{ width: 30, height: 30, borderRadius: 'var(--r-md)', display: 'grid', placeItems: 'center', background: 'var(--accent-soft)', color: 'var(--accent-strong)', flex: 'none', fontSize: 16 }}>{'\u{1F9B7}'}</div>
        <h3 style={{ fontSize: 16, flex: 1 }}>Coming up in dentistry</h3>
        <ObsStatus status={status} />
        {canEdit && <button className="btn btn-quiet" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => setReview(true)}><Icon name="pen" style={{ width: 13, height: 13 }} /> Review the dental calendar</button>}
      </div>
      {on.length === 0 && <p style={{ fontSize: 13, color: 'var(--ink-3)', margin: '8px 0 0' }}>Nothing is approved to show yet. Use &ldquo;Review the dental calendar&rdquo; to choose the dates.</p>}
      {now.map(o => line(o, true))}
      {soon.map(o => line(o, false))}
      {review && <CalendarReview saved={saved} save={save} onClose={() => setReview(false)} />}
    </div>
  );
}

Object.assign(window, { DashBanners, DashAnnouncements, DashComingUp, OBS_BUILTIN, obsSpan, obsAll });
