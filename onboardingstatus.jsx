/* onboardingstatus.jsx — the people hired through a signed offer, from their saved staff
   records. A hire appears when the candidate signs and stays until 30 days after starting. */

/* ---- Onboarding logic with no screen parts ---- */
/* employees: the staff records this person may see. today: 'YYYY-MM-DD'. */
function hiresInOnboarding(employees, today) {
  const cutoff = new Date(today + 'T12:00:00Z'); cutoff.setUTCDate(cutoff.getUTCDate() - 30);
  const oldest = cutoff.toISOString().slice(0, 10);
  return (employees || [])
    .filter(e => e.hiredFromApplicantId && e.status !== 'Terminated' && (!e.startDate || e.startDate >= oldest))
    .map(e => ({
      id: e.id, name: e.name, jobTitle: e.jobTitle || '', loc: e.loc || '', workEmail: e.workEmail || '', provider: !!e.provider,
      employmentType: e.employmentType || '', startDate: e.startDate || '',
      hiredOn: String(e.rehiredAt || e.createdAt || '').slice(0, 10),
      started: !!e.startDate && e.startDate <= today,
    }))
    .sort((a, b) => (a.startDate || '9999').localeCompare(b.startDate || '9999') || a.name.localeCompare(b.name));
}
/* The applicant the New hire form saves: at the Offer stage, with the offer already
   submitted to the offer approver. f: the form. at: the time in milliseconds. */
function newHireApplicant(f, me, at, id) {
  const name = String(f.name || '').trim().replace(/\s+/g, ' ');
  const cut = name.lastIndexOf(' ');
  const who = (me.first || '') + ' ' + ((me.last || '')[0] || '') + '.';
  const role = String(f.jobTitle || '').trim();
  return {
    id, name, first: cut > 0 ? name.slice(0, cut) : name, last: cut > 0 ? name.slice(cut + 1) : '',
    role, dept: f.dept || '', office: f.office || '', source: 'Submitted by ' + who,
    email: String(f.email || '').trim(), phone: String(f.phone || '').trim(), provider: !!f.provider,
    stage: 'offer', rating: 0, applied: new Date(at).toISOString().slice(0, 10), feedback: [], notes: [],
    requestedByEmail: String(me.workEmail || '').toLowerCase(), requestedByName: who,
    offer: { status: 'pending_approval', role, employmentType: f.type === 'PT' ? 'Part-time' : 'Full-time', startDate: f.startDate || '',
      payType: f.payType || 'Hourly', pay: String(f.wage || '').trim(), jobDescription: '', extra: '', attachments: [],
      createdAt: at, submittedAt: at, submittedBy: who },
    _offerAction: 'submit',
  };
}
/* ---- end of Onboarding logic ---- */

function obDay(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00Z');
  return isNaN(d) ? '' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/* ---------- the onboarding run: a hire's steps, from api/onboarding ---------- */
const OB = () => window.PD_ONBOARDING;
const OB_STEP_ICON = { offer: 'pen', record: 'users', email: 'mail', text: 'chat', npi: 'shield', license: 'shield', dea: 'shield', accounts: 'list', call: 'phone', chat: 'comment', trainings: 'book', 'form-personal-information': 'users', 'form-work-eligibility': 'shield', 'form-cpr-and-hepatitis-b': 'shield', 'form-read-and-sign': 'pen' };
const obTone = (s) => (s.state === 'error' ? 'error' : s.state === 'done' ? 'ok' : 'neutral');
const OB_CHIP = {
  ok: { background: 'var(--ok-soft)', color: 'var(--ok)' },
  error: { background: 'var(--danger-soft)', color: 'var(--danger)' },
  neutral: { background: 'var(--surface-2)', color: 'var(--ink-2)', border: '1px solid var(--line)' },
};
const obChip = (text, tone) => <span style={{ display: 'inline-flex', alignItems: 'center', padding: '4px 11px', borderRadius: 'var(--r-pill)', fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', ...OB_CHIP[tone] }}>{text}</span>;
const OB_STRIPE = { background: 'repeating-linear-gradient(135deg,transparent,transparent 18px,rgba(255,255,255,.07) 18px,rgba(255,255,255,.07) 36px),linear-gradient(150deg,var(--accent),var(--accent-strong))' };

function ObDot({ step, line }) {
  const tone = obTone(step);
  const look = tone === 'error' ? { background: 'var(--danger-soft)', color: 'var(--danger)', border: '1.5px solid var(--danger)' }
    : step.state === 'done' ? { background: 'var(--ok)', color: '#fff' }
    : { background: 'var(--surface)', color: 'var(--ink-2)', border: '1.5px solid var(--line-strong, var(--line))' };
  const icon = step.state === 'done' ? 'check' : OB_STEP_ICON[step.key] || 'dots';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 'none' }}>
      <div style={{ width: 32, height: 32, borderRadius: '50%', display: 'grid', placeItems: 'center', boxSizing: 'border-box', ...look }}>
        {tone === 'error'
          ? <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" style={{ width: 15, height: 15 }} aria-hidden="true"><circle cx="10" cy="10" r="6.5" /><path d="M5.5 14.5l9-9" /></svg>
          : <Icon name={icon} style={{ width: 16, height: 16 }} />}
      </div>
      {line && <div style={{ flex: 1, width: 2, minHeight: 14, background: step.state === 'done' ? 'var(--ok)' : 'var(--line)' }} />}
    </div>
  );
}

/* the pop-up frame from the mockups: striped top, an icon tile, then the body */
function ObPopup({ icon, iconColor, onClose, labelledBy, children }) {
  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);
  return ReactDOM.createPortal((
    <div className="pd-plain" onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div role="dialog" aria-modal="true" aria-labelledby={labelledBy} onClick={e => e.stopPropagation()} style={{ width: 'min(460px,100%)', maxHeight: '92vh', overflowY: 'auto', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 26, boxShadow: '0 24px 60px rgba(0,0,0,.18)', textAlign: 'center' }}>
        <div style={{ height: 112, position: 'relative', borderRadius: '26px 26px 0 0', ...OB_STRIPE }}>
          <button onClick={onClose} aria-label="Close" style={{ position: 'absolute', top: 12, right: 12, width: 34, height: 34, borderRadius: 999, border: 'none', background: 'rgba(255,255,255,.18)', color: '#fff', display: 'grid', placeItems: 'center', cursor: 'pointer' }}><Icon name="x" style={{ width: 16, height: 16 }} /></button>
        </div>
        <div style={{ width: 76, height: 76, borderRadius: 26, background: 'var(--surface)', boxShadow: '0 8px 24px rgba(0,0,0,.1)', display: 'grid', placeItems: 'center', margin: '-38px auto 0', position: 'relative', color: iconColor || 'var(--accent-strong)' }}><Icon name={icon} style={{ width: 34, height: 34 }} /></div>
        {children}
      </div>
    </div>
  ), document.body);
}
const obBig = (primary) => ({ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 58, padding: '10px 14px', borderRadius: 16, font: '600 15px var(--font-body)', cursor: 'pointer',
  ...(primary ? { background: 'var(--accent)', color: '#fff', border: '1.5px solid var(--accent)' } : { background: 'var(--surface)', color: 'var(--ink)', border: '1.5px solid var(--line)' }) });
const obField = { width: '100%', boxSizing: 'border-box', padding: '13px 14px', borderRadius: 12, font: '16px var(--font-body)', border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none' };

/* IT/HR checks off one account */
function ObCheckOff({ run, item, onClose, onSaved, flash }) {
  const [username, setUsername] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [nudge, setNudge] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = () => {
    if (!agreed) { setNudge(true); return; }
    setBusy(true);
    pdApi('/api/onboarding', { method: 'POST', body: { action: 'check', id: run.id, item: item.key, username } })
      .then(res => onSaved(res.run))
      .catch(e => { setBusy(false); flash && flash('Couldn’t save (' + ((e && e.message) || 'error') + ')'); });
  };
  if (item.doneAt) return (
    <ObPopup icon="check" iconColor="var(--ok)" onClose={onClose} labelledBy="ob-co-t">
      <div style={{ padding: '18px 30px 30px' }}>
        <h2 id="ob-co-t" style={{ fontSize: 25, lineHeight: 1.15, margin: '10px 0 0' }}>{item.label}: Done</h2>
        <p style={{ margin: '14px 0 0', fontSize: 15, color: 'var(--ink-2)' }}>{[item.doneByName, OB().stamp(item.doneAt)].filter(Boolean).join(' · ')}{item.username ? ' · ' + item.username : ''}</p>
        <button onClick={onClose} style={{ ...obBig(false), width: '100%', marginTop: 24 }}>Close</button>
      </div>
    </ObPopup>
  );
  return (
    <ObPopup icon="list" onClose={onClose} labelledBy="ob-co-t">
      <div style={{ padding: '18px 30px 0' }}>
        <h2 id="ob-co-t" style={{ fontSize: 25, lineHeight: 1.15, margin: '10px 0 0', textWrap: 'balance' }}>{item.label}: {run.name}</h2>
        <ul style={{ display: 'inline-block', textAlign: 'left', margin: '16px 0 0', paddingLeft: 22, fontSize: 15, lineHeight: 1.6, color: 'var(--ink-2)' }}>
          {String(item.detail || '').split(' · ').filter(Boolean).map(l => <li key={l}>{l}</li>)}
        </ul>
      </div>
      <div style={{ padding: '20px 30px 0', textAlign: 'left' }}>
        <label className="pd-lab" htmlFor="ob-user" style={{ display: 'block', fontSize: 12.5, fontWeight: 700, color: 'var(--ink-2)', marginBottom: 6 }}>{item.label} User Name (Optional)</label>
        <input id="ob-user" value={username} onChange={e => setUsername(e.target.value)} style={obField} />
        <label style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 10, padding: '13px 14px', border: '1.5px solid ' + (nudge ? 'var(--danger)' : 'var(--line)'), borderRadius: 12, fontSize: 15, fontWeight: 600, lineHeight: 1.3, cursor: 'pointer' }}>
          <input type="checkbox" checked={agreed} onChange={e => { setAgreed(e.target.checked); setNudge(false); }} style={{ width: 20, height: 20, margin: 0, flex: 'none', accentColor: 'var(--accent)' }} />
          <span>I made this account in {item.label}.</span>
        </label>
      </div>
      <div style={{ padding: '24px 22px 26px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button onClick={onClose} style={obBig(false)}><span>Not Yet</span><span style={{ fontSize: 12, fontWeight: 500 }}>Leave It Waiting</span></button>
        <button onClick={save} disabled={busy} style={obBig(true)}><span>{nudge ? 'Box Not Checked!' : busy ? 'Saving…' : 'Mark Done'}</span><span style={{ fontSize: 12, fontWeight: 500 }}>{nudge ? 'Check the Box' : 'Saves Name and Time'}</span></button>
      </div>
    </ObPopup>
  );
}

const OB_STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico' };

/* View: the welcome email, the welcome text, or the Chat card, as the hire or the team got it */
function ObView({ run, what, onClose }) {
  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);
  const e = run.email || {}; const t = run.text || {};
  let title = '', body = null;
  if (what === 'email') {
    title = e.view.subject;
    body = <iframe title="Welcome Email" srcDoc={e.view.html} sandbox="" style={{ width: '100%', height: '70vh', border: 'none', borderRadius: 12, background: '#e8eef4' }} />;
  } else if (what === 'text') {
    title = 'Welcome Text';
    body = <div style={{ background: 'var(--surface-2)', borderRadius: 18, padding: '14px 16px', fontSize: 15, lineHeight: 1.45, whiteSpace: 'pre-wrap', color: 'var(--ink)' }}>{t.body}</div>;
  } else {
    title = 'Team Recap in Google Chat';
    body = <ObCardPreview run={run} />;
  }
  return ReactDOM.createPortal((
    <div className="pd-plain" onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={ev => ev.stopPropagation()} className="card" style={{ width: what === 'email' ? 'min(680px,100%)' : 'min(560px,100%)', maxHeight: '92vh', overflowY: 'auto', padding: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <h3 style={{ flex: 1, fontSize: 17, margin: 0 }}>{title}</h3>
          <button onClick={onClose} aria-label="Close" className="btn btn-quiet" style={{ padding: 6 }}><Icon name="x" style={{ width: 16, height: 16 }} /></button>
        </div>
        {body}
      </div>
    </div>
  ), document.body);
}

/* the Chat card as Google Chat draws it (mockup board "Chat Card"), from the same steps */
function ObCardPreview({ run }) {
  const steps = OB().stepsFor(run).filter(s => s.key !== 'chat');
  const done = steps.filter(s => s.state === 'done').length;
  const current = OB().currentStep(steps);
  const dayOf = (iso) => { const d = new Date(String(iso || '') + 'T12:00:00Z'); return isNaN(d) ? '—' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); };
  const font = { fontFamily: 'Roboto, Arial, sans-serif', color: '#1f1f1f' };
  return (
    <div style={{ ...font, background: '#fff', padding: '4px 0' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <div style={{ width: 32, height: 32, borderRadius: '50%', background: '#1f6594', color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 15 }}>P</div>
        <div style={{ fontSize: 14 }}><span style={{ fontWeight: 500 }}>People Portal</span> <span style={{ fontSize: 11, fontWeight: 500, color: '#444746', border: '1px solid #c4c7c5', borderRadius: 4, padding: '0 4px', marginLeft: 4 }}>App</span> <span style={{ fontSize: 12, color: '#444746', marginLeft: 6 }}>{OB().time(run.chat && run.chat.at)}</span></div>
      </div>
      <div style={{ margin: '10px 0 0 42px', border: '1px solid #dadce0', borderRadius: 12, overflow: 'hidden' }}>
        <div style={{ height: 14, background: 'repeating-linear-gradient(135deg,#2e7bb0 0 10px,#3a88bd 10px 20px)' }} />
        <div style={{ padding: '12px 16px 10px' }}>
          <div style={{ fontSize: 16, fontWeight: 500 }}>{run.name}</div>
          <div style={{ fontSize: 14, color: '#444746', marginTop: 2 }}>{[run.role, run.office].filter(Boolean).join(' · ')}</div>
        </div>
        <div style={{ borderTop: '1px solid #e3e3e3', padding: '10px 16px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div><div style={{ fontSize: 12, color: '#444746' }}>Manager</div><div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>{run.manager || '—'}</div></div>
          <div><div style={{ fontSize: 12, color: '#444746' }}>Starts</div><div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>{dayOf(run.start)}</div></div>
        </div>
        <div style={{ borderTop: '1px solid #e3e3e3', padding: '10px 16px 4px' }}>
          <div style={{ fontSize: 14, fontWeight: 500 }}>Progress · {done} of {steps.length} Done</div>
          <div style={{ height: 8, borderRadius: 999, background: '#e9edf2', overflow: 'hidden', margin: '8px 0 6px' }}><div style={{ height: '100%', width: Math.round(done / steps.length * 100) + '%', background: '#2e8a57', borderRadius: 999 }} /></div>
          {steps.map(s => {
            const err = s.state === 'error'; const cur = current && current.key === s.key && !err;
            const mark = s.state === 'done' ? { bg: '#2e8a57', border: 'none', t: '✓' } : err ? { bg: '#9c2e1a', border: 'none', t: '×' } : { bg: '#fff', border: '3px solid #2e7bb0', t: '' };
            return (
              <div key={s.key} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '5px 0' }}>
                <span style={{ flex: 'none', width: 24, height: 24, borderRadius: '50%', boxSizing: 'border-box', display: 'grid', placeItems: 'center', background: mark.bg, border: mark.border, color: '#fff', fontSize: 13, fontWeight: 800 }}>{mark.t}</span>
                <div style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, color: err ? '#9c2e1a' : cur ? '#1f6594' : '#1f1f1f' }}>{s.label}</div>
                <div style={{ flex: 'none', fontSize: 12, color: err ? '#9c2e1a' : cur ? '#1f6594' : '#444746', textAlign: 'right' }}>{s.card}</div>
              </div>
            );
          })}
        </div>
        <div style={{ borderTop: '1px solid #e3e3e3', padding: '10px 16px 12px', display: 'flex', justifyContent: 'center' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', height: 40, padding: '0 24px', borderRadius: 999, background: '#2e7bb0', color: '#fff', fontWeight: 500, fontSize: 14 }}>Open in People Portal</span>
        </div>
      </div>
    </div>
  );
}

/* what goes into Paychex: the signed tax forms, or where the pay goes. Marking it done erases the
   account number here, except for its last digits */
function ObPayroll({ run, form, openForms, onClose, onSaved, flash }) {
  const [bank, setBank] = useState(null);
  const [busy, setBusy] = useState(false);
  const failed = (e, what) => { setBusy(false); flash && flash(what + ' (' + ((e && e.message) || 'error') + ')'); };
  useEffect(() => { if (form === 'dd') pdApi('/api/onboarding?id=' + encodeURIComponent(run.id) + '&file=bank').then(r => setBank(r.bank)).catch(e => failed(e, 'Couldn’t open it')); }, []);
  const save = () => {
    setBusy(true);
    pdApi('/api/onboarding', { method: 'POST', body: { action: 'entered', id: run.id, form } }).then(res => onSaved(res.run)).catch(e => failed(e, 'Couldn’t save'));
  };
  const rows = bank ? [['Name', bank.name], ['Account Type', bank.type], ['Routing Number', bank.routing], ['Account Number', bank.account]] : [['Name', ''], ['Account Type', ''], ['Routing Number', ''], ['Account Number', '']];
  return (
    <ObPopup icon="list" onClose={onClose} labelledBy="ob-pay-t">
      <div style={{ padding: '18px 30px 0' }}><h2 id="ob-pay-t" style={{ fontSize: 25, lineHeight: 1.15, margin: '10px 0 0', textWrap: 'balance' }}>{form === 'dd' ? 'Direct Deposit' : 'Tax Forms'}: {run.name}</h2></div>
      {form === 'dd' && (
        <div style={{ margin: '18px 30px 0', border: '1px solid var(--line)', borderRadius: 14, textAlign: 'left', fontSize: 15 }}>
          {rows.map(([k, x], i) => <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 14, padding: '10px 14px', borderTop: i ? '1px solid var(--line)' : 'none' }}><span style={{ color: 'var(--ink-2)' }}>{k}</span><b style={{ fontWeight: 600 }}>{x || '\u00a0'}</b></div>)}
        </div>
      )}
      <div style={{ padding: '24px 22px 26px', display: 'grid', gridTemplateColumns: form === 'tax' ? '1fr 1fr' : '1fr', gap: 10 }}>
        {form === 'tax' && <button onClick={openForms} style={obBig(false)}>View Forms</button>}
        <button onClick={() => !busy && (form === 'tax' || bank) && save()} style={obBig(true)}>{busy ? 'Saving…' : 'Entered in Paychex'}</button>
      </div>
    </ObPopup>
  );
}

/* the NPI registry's answer next to the staff record */
function ObNpi({ run, canCheck, onClose, onSaved, flash }) {
  const n = run.npi || {};
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const act = (action) => {
    setBusy(action);
    pdApi('/api/onboarding', { method: 'POST', body: { action, id: run.id, note } })
      .then(res => { setBusy(''); onSaved(res.run, action === 'npiReviewed'); })
      .catch(e => { setBusy(''); flash && flash('Couldn’t save (' + ((e && e.message) || 'error') + ')'); });
  };
  const reg = n.registry || {};
  const ours = n.ours || {};
  const diff = new Set((n.diffs || []).map(d => d.field));
  const stateName = (v) => String(v || '').split(/,\s*/).map(c => OB_STATES[c] || c).join(', ');
  const rows = [
    ['Name', `${ours.first || run.first || ''} ${ours.last || run.last || ''}`.trim(), [reg.first, reg.middle && reg.middle[0] + '.', reg.last].filter(Boolean).join(' ')],
    ['Type', ours.type || '', reg.type || ''],
    ['License State', stateName(ours.state || ''), stateName((reg.states || []).join(', '))],
    ['Status', '—', reg.status || (n.status === 'mismatch' && !n.registry ? 'Not Found' : '')],
  ];
  const cols = { display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8, padding: '10px 14px' };
  return (
    <ObPopup icon="shield" iconColor="oklch(0.55 0.12 70)" onClose={onClose} labelledBy="ob-npi-t">
      <div style={{ padding: '18px 30px 0' }}>
        <h2 className="pd-name" id="ob-npi-t" style={{ fontSize: 25, lineHeight: 1.15, margin: '10px 0 0' }}>{n.number ? 'NPI ' + n.number : 'No NPI'}</h2>
      </div>
      {n.number && (
        <div style={{ margin: '18px 30px 0', border: '1px solid var(--line)', borderRadius: 14, textAlign: 'left', fontSize: 14, overflow: 'hidden' }}>
          <div style={{ ...cols, padding: '9px 14px', background: 'var(--surface-2)', fontSize: 12.5, fontWeight: 700, color: 'var(--ink-2)' }} className="pd-lab"><span>Checked</span><span>Our Record</span><span>Registry</span></div>
          {rows.map(([f, o, r]) => {
            const bad = diff.has(f) || (f === 'Name' && diff.has('NPI'));
            return <div key={f} style={{ ...cols, borderTop: '1px solid var(--line)', background: bad ? 'var(--warn-soft)' : 'transparent' }}><span className="pd-lab" style={{ fontWeight: 600 }}>{f}</span><span>{o || '—'}</span><span style={{ fontWeight: bad ? 700 : 600, color: bad ? 'oklch(0.45 0.11 70)' : 'var(--ok)' }}>{r || '—'}</span></div>;
          })}
        </div>
      )}
      {canCheck && n.status === 'mismatch' && !n.reviewedAt && (
        <div style={{ padding: '16px 30px 0' }}>
          <input value={note} onChange={e => setNote(e.target.value)} aria-label="Notes (Optional)" placeholder="Type Notes Here (Optional)" style={obField} />
        </div>
      )}
      {canCheck && (
        <div style={{ padding: '22px 22px 0', display: 'grid', gridTemplateColumns: n.status === 'mismatch' && !n.reviewedAt ? '1fr 1fr' : '1fr', gap: 10 }}>
          <button onClick={() => act('npiCheck')} disabled={!!busy} style={obBig(false)}><span>{busy === 'npiCheck' ? 'Checking…' : 'Check Again'}</span></button>
          {n.status === 'mismatch' && !n.reviewedAt && <button onClick={() => act('npiReviewed')} disabled={!!busy} style={obBig(true)}><span>Reviewed</span><span style={{ fontSize: 12, fontWeight: 500 }}>Saves Name and Note</span></button>}
        </div>
      )}
      <p style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--ink-3)', margin: 0, padding: '16px 30px 24px' }}>{['NPPES', n.at && OB().stamp(n.at)].filter(Boolean).join(' · ')}{n.reviewedAt ? ' · Reviewed by ' + n.reviewedByName + (n.note ? ': “' + n.note + '”' : '') : ''}</p>
    </ObPopup>
  );
}

/* one hire's run, as the mockup board "Onboarding page — a hire's run" */
function ObRun({ run, canCheck, focusStep, onChanged, flash }) {
  const steps = OB().stepsFor(run);
  const done = steps.filter(s => s.state === 'done').length;
  const [checking, setChecking] = useState(null);   // the account item in the pop-up
  const [npiOpen, setNpiOpen] = useState(false);
  const [payroll, setPayroll] = useState('');       // 'tax' or 'dd'
  const focusRef = useRef(null);
  useEffect(() => {
    if (!focusStep) return;
    if (focusRef.current) focusRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (canCheck && focusStep === 'accounts') { const next = (run.accounts || []).find(a => !a.doneAt && !a.auto && !a.test); if (next) setChecking(next); }
    if (focusStep === 'npi' && run.provider) setNpiOpen(true);
  }, [run.id, focusStep]);
  const saved = (next, msg) => { setChecking(null); setNpiOpen(false); setPayroll(''); onChanged(next); if (msg) flash && flash(msg); };
  const [retrying, setRetrying] = useState(false);
  const retry = () => {
    setRetrying(true);
    pdApi('/api/onboarding', { method: 'POST', body: { action: 'retryAccounts', id: run.id } })
      .then(res => { setRetrying(false); onChanged(res.run); })
      .catch(e => { setRetrying(false); flash && flash('Couldn’t try again (' + ((e && e.message) || 'error') + ')'); });
  };
  const sub = [run.role, run.office, run.start && 'Starts ' + obDay(run.start), run.manager && 'Manager: ' + run.manager].filter(Boolean).join(' · ');
  const [viewing, setViewing] = useState('');
  const canView = (k) => (k === 'email' && run.email && run.email.view) || (k === 'text' && run.text && run.text.body) || (k === 'chat' && run.chat && (run.chat.outcome === 'posted' || run.chat.outcome === 'test'));
  /* the signed forms, or the photo of the CPR card, in a new tab */
  const openFile = (file) => {
    const w = window.open('', '_blank');
    pdApi('/api/onboarding?id=' + encodeURIComponent(run.id) + '&file=' + file)
      .then(f => { const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(f.data), c => c.charCodeAt(0))], { type: f.type })); if (w) w.location = url; else window.location = url; })
      .catch(e => { if (w) w.close(); flash && flash('Couldn’t open it (' + ((e && e.message) || 'error') + ')'); });
  };
  const action = (s) => {
    if (s.payroll && canCheck) return <a href="#" onClick={e => { e.preventDefault(); setPayroll(s.payroll); }} style={{ color: 'var(--accent-strong)', fontWeight: 600 }}>Enter in Paychex</a>;
    if (s.file && canCheck) return <>{s.text && ' · '}<a href="#" onClick={e => { e.preventDefault(); openFile(s.file); }} style={{ color: 'var(--accent-strong)', fontWeight: 600 }}>View</a></>;
    if (canView(s.key)) return <> · <a href="#" onClick={e => { e.preventDefault(); setViewing(s.key); }} style={{ color: 'var(--accent-strong)', fontWeight: 600 }}>View</a></>;
    if (s.key === 'npi' && (s.state !== 'done' || canCheck)) return <> · <a href="#" onClick={e => { e.preventDefault(); setNpiOpen(true); }} style={{ color: 'var(--accent-strong)', fontWeight: 600 }}>{s.state === 'flag' ? 'Review' : canCheck ? 'Check Again' : 'View'}</a></>;
    return null;
  };
  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden', borderRadius: 26 }}>
      <div style={{ height: 72, ...OB_STRIPE }} />
      <div style={{ padding: '0 clamp(18px,3vw,28px) 26px' }}>
        <div style={{ marginTop: -36, position: 'relative', width: 'fit-content', borderRadius: 26, boxShadow: '0 8px 24px rgba(0,0,0,.1)' }}><PhotoAvatar emp={{ id: run.empId, name: run.name }} size={72} style={{ borderRadius: 26 }} /></div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '12px 18px', marginTop: 12 }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <h2 className="pd-name" style={{ margin: 0, fontSize: 26, lineHeight: 1.15 }}>{run.name}</h2>
            <div style={{ color: 'var(--ink-2)', fontSize: 14.5 }}>{sub}</div>
          </div>
          {obChip(`${done} of ${steps.length} Done`, 'neutral')}
        </div>
        <div style={{ marginTop: 24, display: 'flex', flexDirection: 'column' }}>
          {steps.map((s, i) => {
            const focused = focusStep === s.key;
            return (
              <div key={s.key} ref={focused ? focusRef : null} style={{ display: 'flex', gap: 14, ...(focused ? { margin: '0 -10px', padding: '8px 10px 0', borderRadius: 14, background: 'var(--accent-softer)' } : {}) }}>
                <ObDot step={s} line={i < steps.length - 1} />
                <div style={{ flex: 1, minWidth: 0, paddingBottom: 18 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}>
                    <div className="pd-lab" style={{ fontWeight: 700, color: s.state === 'error' ? 'var(--ink-2)' : 'var(--ink)' }}>{s.label}</div>
                    {obChip(s.chip, s.key === 'accounts' ? 'neutral' : obTone(s))}
                  </div>
                  {s.text && <div style={s.mono ? { fontFamily: 'var(--font-mono, ui-monospace, monospace)', fontSize: 13, color: 'var(--danger)', marginTop: 2 } : { color: 'var(--ink-2)', fontSize: 14 }}>{s.text}{action(s)}</div>}
                  {!s.text && action(s) && <div style={{ color: 'var(--ink-2)', fontSize: 14 }}>{action(s)}</div>}
                  {s.key === 'accounts' && (
                    <div style={{ marginTop: 10, border: '1px solid var(--line)', borderRadius: 14, overflow: 'hidden' }}>
                      {(s.items || []).map((a, j) => (
                        <div key={a.key} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 14px', padding: '12px 14px', borderTop: j ? '1px solid var(--line)' : 'none' }}>
                          <div style={{ flex: 'none', width: 24, height: 24, borderRadius: 7, boxSizing: 'border-box', display: 'grid', placeItems: 'center', ...(a.doneAt ? { background: 'var(--accent)', color: '#fff' } : { border: '1.5px solid var(--ink-3)', background: 'var(--surface)' }) }}>{a.doneAt && <Icon name="check" style={{ width: 14, height: 14 }} />}</div>
                          <div style={{ flex: 1, minWidth: 200 }}><div style={{ fontWeight: 600 }}>{a.label}</div><div style={{ fontSize: 13, color: 'var(--ink-3)' }}>{a.detail}</div></div>
                          {a.doneAt
                            ? (a.auto
                                ? <span style={{ fontSize: 13, color: 'var(--ok)', fontWeight: 600 }}>{[a.doneByName, OB().stamp(a.doneAt)].filter(Boolean).join(' · ')}</span>
                                : <button className="btn btn-quiet pd-read" onClick={() => setChecking(a)} style={{ fontSize: 13, color: 'var(--ok)', fontWeight: 600, padding: '4px 6px' }}>{[a.doneByName, OB().stamp(a.doneAt)].filter(Boolean).join(' · ')}</button>)
                            : a.test
                              ? <span style={{ fontSize: 13, color: 'var(--ink-2)', fontWeight: 600 }}>Not Created</span>
                              : a.auto
                                ? <>
                                    {a.error && <span style={{ fontFamily: 'var(--font-mono, ui-monospace, monospace)', fontSize: 13, color: 'var(--danger)' }}>{a.error}</span>}
                                    {canCheck && <button className="btn btn-ghost" disabled={retrying} onClick={retry} style={{ borderRadius: 'var(--r-pill)' }}>{retrying ? 'Trying…' : 'Try Again'}</button>}
                                  </>
                                : <>
                                    <span style={{ fontSize: 13, color: 'var(--ink-2)', fontWeight: 600 }}>Waiting on IT/HR</span>
                                    {canCheck && <button className="btn btn-primary" onClick={() => setChecking(a)} style={{ borderRadius: 'var(--r-pill)' }}>Mark Done</button>}
                                  </>}
                          {a.doneAt && a.error && <div style={{ flexBasis: '100%', fontFamily: 'var(--font-mono, ui-monospace, monospace)', fontSize: 13, color: 'var(--danger)', paddingLeft: 38 }}>{a.error}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                  {s.key === 'trainings' && (
                    <div style={{ marginTop: 10, border: '1px solid var(--line)', borderRadius: 14, overflow: 'hidden' }}>
                      {s.items.map((t, j) => (
                        <div key={t.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 14px', padding: '12px 14px', borderTop: j ? '1px solid var(--line)' : 'none' }}>
                          <div style={{ flex: 'none', width: 24, height: 24, borderRadius: 7, boxSizing: 'border-box', display: 'grid', placeItems: 'center', ...(t.state === 'done' ? { background: 'var(--accent)', color: '#fff' } : { border: '1.5px solid var(--ink-3)', background: 'var(--surface)' }) }}>{t.state === 'done' && <Icon name="check" style={{ width: 14, height: 14 }} />}</div>
                          <div style={{ flex: 1, minWidth: 200, fontWeight: 600 }}>{t.title}</div>
                          <span style={{ fontSize: 13, fontWeight: 600, color: t.state === 'done' ? 'var(--ok)' : t.state === 'overdue' ? 'var(--danger)' : 'var(--ink-2)' }}>{t.line}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {checking && <ObCheckOff run={run} item={checking} onClose={() => setChecking(null)} onSaved={(next) => saved(next, checking.label + ' marked done.')} flash={flash} />}
      {viewing && <ObView run={run} what={viewing} onClose={() => setViewing('')} />}
      {payroll && <ObPayroll run={run} form={payroll} openForms={() => openFile('forms')} onClose={() => setPayroll('')} onSaved={(next) => saved(next)} flash={flash} />}
      {npiOpen && <ObNpi run={run} canCheck={canCheck} onClose={() => setNpiOpen(false)} onSaved={(next, reviewed) => (reviewed ? saved(next, 'NPI marked reviewed.') : onChanged(next))} flash={flash} />}
    </div>
  );
}

function OnboardingStatus({ me, access, employees, onApplicants, onNewHire, onOpenEmp, link, flash }) {
  const [data, setData] = useState(null);   // { runs, canCheck, notStarted }
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(link ? link.run : '');
  const [focus, setFocus] = useState(link ? link.step : '');
  const [starting, setStarting] = useState('');
  const load = () => pdApi('/api/onboarding').then(d => { setData(d); setError(''); }).catch(e => setError((e && e.message) || 'error'));
  useEffect(() => { load(); const h = () => load(); window.addEventListener('pd-onboarding-changed', h); return () => window.removeEventListener('pd-onboarding-changed', h); }, []);
  const runs = useMemo(() => ((data && data.runs) || []).slice().sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999') || a.name.localeCompare(b.name)), [data]);
  const open = runs.find(r => r.id === openId) || (!link && runs[0]) || null;
  const changed = (next) => { if (next) setData(d => ({ ...d, runs: d.runs.map(r => (r.id === next.id ? next : r)) })); };
  const start = (empId) => {
    setStarting(empId);
    pdApi('/api/onboarding', { method: 'POST', body: { action: 'start', empId } })
      .then(res => { setStarting(''); setOpenId(res.run.id); load(); })
      .catch(e => { setStarting(''); flash && flash('Couldn’t start (' + ((e && e.message) || 'error') + ')'); });
  };

  return (
    <div className="fade-in pd-plain">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
        <h1 style={{ fontSize: 'clamp(22px,3vw,28px)' }}>Onboarding</h1>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {onApplicants && <button className="btn btn-ghost" onClick={onApplicants}><Icon name="users" /> Applicants</button>}
          {onNewHire && <button className="btn btn-primary" onClick={onNewHire}><Icon name="plus" /> New Hire</button>}
        </div>
      </div>

      {error && !data && <div className="card" style={{ padding: 24, color: 'var(--danger)' }}>Couldn’t load onboarding ({error})</div>}
      {!data && !error && <div className="card" style={{ padding: 24, color: 'var(--ink-3)' }}>Loading…</div>}
      {data && link && link.run && !runs.some(r => r.id === link.run) && openId === link.run && (
        <div className="card" style={{ padding: 'clamp(28px,5vw,44px)', textAlign: 'center', marginBottom: 16 }}><Icon name="lock" style={{ width: 28, height: 28, color: 'var(--ink-3)' }} /><h3 style={{ fontSize: 17, marginTop: 8 }}>No Access</h3></div>
      )}
      {data && !runs.length && !(data.notStarted || []).length && (
        <div className="card" style={{ padding: 'clamp(28px,5vw,44px)', textAlign: 'center' }}><h3 style={{ fontSize: 17 }}>No New Hires</h3></div>
      )}
      {data && (runs.length > 0 || (data.notStarted || []).length > 0) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
          <div style={{ flex: '1 1 300px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {runs.map(r => {
              const steps = OB().stepsFor(r);
              const done = steps.filter(s => s.state === 'done').length;
              const sel = open && open.id === r.id;
              return (
                <button key={r.id} onClick={() => { setOpenId(r.id); setFocus(''); }} className="card"
                  style={{ display: 'flex', gap: 12, alignItems: 'center', textAlign: 'left', cursor: 'pointer', padding: '14px 16px', borderRadius: 18, border: sel ? '2px solid var(--accent)' : '1px solid var(--line)' }}>
                  <PhotoAvatar emp={{ id: r.empId, name: r.name }} size={42} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700 }}>{r.name}</div>
                    <div style={{ fontSize: 13, color: 'var(--ink-3)' }}>{[r.role, r.office].filter(Boolean).join(' · ')}</div>
                    <div style={{ marginTop: 8, height: 6, borderRadius: 9, background: 'var(--surface-2)' }}><div style={{ width: Math.round(done / steps.length * 100) + '%', height: 6, borderRadius: 9, background: 'var(--accent)' }} /></div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-2)', marginTop: 5 }}>{OB().progressLine(steps)}</div>
                  </div>
                </button>
              );
            })}
            {(data.notStarted || []).length > 0 && (
              <div className="card" style={{ padding: '12px 14px', borderRadius: 18 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink-3)', letterSpacing: '.05em', textTransform: 'uppercase', marginBottom: 6 }}>Not Started · {data.notStarted.length}</div>
                {data.notStarted.map(h => (
                  <div key={h.empId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0' }}>
                    <span style={{ flex: 1, fontWeight: 600, fontSize: 14 }}>{h.name}</span>
                    <button className="btn btn-ghost" disabled={!!starting} onClick={() => start(h.empId)} style={{ padding: '6px 13px', fontSize: 12.5, borderRadius: 'var(--r-pill)' }}>{starting === h.empId ? 'Starting…' : 'Start Onboarding'}</button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div style={{ flex: '999 1 600px', minWidth: 0 }}>
            {open && <ObRun key={open.id} run={open} canCheck={data.canCheck} focusStep={open.id === openId ? focus : ''} onChanged={changed} flash={flash} />}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- New hire: a manager sends a person's details to the offer approver ---------- */
const _pf = { width: '100%', padding: '10px 12px', borderRadius: 'var(--r-md)', fontSize: 14, fontFamily: 'var(--font-body)', border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none' };
function PF({ label, req, children }) {
  return <label style={{ display: 'block' }}><div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 6 }}>{label}{req && <span style={{ color: 'var(--accent)' }}> *</span>}</div>{children}</label>;
}

function NewHireForm({ me, access, offices, onBack, onOpenApplicant }) {
  const depts = (typeof atsDepts === 'function') ? atsDepts() : [];
  const blank = () => ({ name: '', jobTitle: '', dept: depts[0] || '', type: 'FT', payType: 'Hourly', wage: '', office: (offices.includes(me.loc) ? me.loc : offices[0]) || '', phone: '', email: '', startDate: '' });
  const [f, setF] = useState(blank);
  const set = (k, v) => setF(s => ({ ...s, [k]: v }));
  const [sent, setSent] = useState(null);   // the saved applicant's { id, name }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ready = f.name.trim() && f.jobTitle.trim() && f.email.trim() && f.phone.trim() && f.startDate && f.office;

  const typed = newHireApplicant(f, me, 0, '');
  const before = useRejectedCheck([typed])(typed);
  const barred = !!before && before.match === 'rejected';

  const send = async () => {
    if (!ready || busy || barred) return;
    setBusy(true); setErr('');
    const rec = newHireApplicant(f, me, Date.now(), 'ap' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
    try {
      await pdApi('/api/applicants', { method: 'POST', body: rec });
      setSent({ id: rec.id, name: rec.name });
    } catch (e) { setErr((e && e.message) || 'It could not be sent. Try again.'); }
    setBusy(false);
  };

  if (sent) {
    return (
      <div className="fade-in pd-plain" style={{ maxWidth: 560, margin: '8px auto' }}>
        <div className="card" style={{ padding: 'clamp(26px,5vw,40px)', textAlign: 'center' }}>
          <div style={{ width: 64, height: 64, margin: '0 auto', borderRadius: '50%', background: 'var(--ok-soft)', color: 'var(--ok)', display: 'grid', placeItems: 'center' }}><Icon name="check" style={{ width: 34, height: 34 }} /></div>
          <h2 style={{ fontSize: 23, marginTop: 14 }}>Sent to HR</h2>
          <p style={{ color: 'var(--ink-2)', fontSize: 14.5, marginTop: 8 }}><b>{sent.name}</b></p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 22, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost" onClick={() => { setSent(null); setF(blank()); }}>Add another</button>
            {onOpenApplicant && <button className="btn btn-ghost" onClick={() => onOpenApplicant(sent.id)}>View applicant</button>}
            <button className="btn btn-primary" onClick={onBack}>Done</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fade-in pd-plain">
      <button className="btn btn-quiet" onClick={onBack} style={{ marginBottom: 14, marginLeft: -10 }}><Icon name="arrowLeft" /> Back</button>
      <h1 style={{ fontSize: 'clamp(22px,3vw,28px)', marginBottom: 18 }}>New hire</h1>
      <div className="card" style={{ padding: 'var(--pad)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
          <PF label="Full name" req><input value={f.name} onChange={e => set('name', e.target.value)} style={_pf} /></PF>
          <PF label="Position" req><input value={f.jobTitle} onChange={e => set('jobTitle', e.target.value)} style={_pf} /></PF>
          <PF label="Clinical provider"><input type="checkbox" checked={!!f.provider} onChange={e => set('provider', e.target.checked)} style={{ width: 20, height: 20 }} /></PF>
          <PF label="Department"><select value={f.dept} onChange={e => set('dept', e.target.value)} style={{ ..._pf, appearance: 'auto' }}>{depts.map(d => <option key={d}>{d}</option>)}</select></PF>
          <PF label="Employment type" req><select value={f.type} onChange={e => set('type', e.target.value)} style={{ ..._pf, appearance: 'auto' }}><option value="FT">Full-time</option><option value="PT">Part-time</option></select></PF>
          <PF label="Home office" req><select value={f.office} onChange={e => set('office', e.target.value)} style={{ ..._pf, appearance: 'auto' }}>{offices.map(o => <option key={o}>{o}</option>)}</select></PF>
          <PF label="Start date" req><input type="date" value={f.startDate} onChange={e => set('startDate', e.target.value)} style={_pf} /></PF>
          <PF label="Phone" req><input value={f.phone} onChange={e => set('phone', e.target.value)} style={_pf} /></PF>
          <PF label="Personal email" req><input value={f.email} onChange={e => set('email', e.target.value)} style={_pf} /></PF>
          <PF label="Pay type"><select value={f.payType} onChange={e => set('payType', e.target.value)} style={{ ..._pf, appearance: 'auto' }}><option>Hourly</option><option>Salary</option></select></PF>
          <PF label={f.payType === 'Salary' ? 'Annual salary' : 'Hourly rate'}><input value={f.wage} onChange={e => set('wage', e.target.value)} placeholder={f.payType === 'Salary' ? '$95,000' : '$38.00 / hr'} style={_pf} /></PF>
        </div>
        {before && <div style={{ marginTop: 14 }}><RejectedNote found={before} /></div>}
        {err && <div style={{ fontSize: 13, color: 'var(--danger)', marginTop: 14 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
          <button className="btn btn-ghost" onClick={onBack}>Cancel</button>
          <button className="btn btn-primary btn-lg" disabled={!ready || busy || barred} onClick={send}><Icon name="mail" /> {busy ? 'Sending…' : 'Send to HR'}</button>
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { OnboardingStatus, NewHireForm, hiresInOnboarding, newHireApplicant });
