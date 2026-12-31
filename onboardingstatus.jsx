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
const OB_STRIPE = { background: 'repeating-linear-gradient(135deg,transparent,transparent 18px,rgba(255,255,255,.07) 18px,rgba(255,255,255,.07) 36px),linear-gradient(150deg,var(--accent),var(--accent-strong))' };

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
  const login = !item.kind || item.kind === 'login', note = (run.setup || {}).note;   // an app, or something handed over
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
        {note && <p style={{ margin: '12px 0 0', fontSize: 15, color: 'var(--ink-2)' }}>{(run.setup.byName || 'Manager') + ': ' + note}</p>}
      </div>
      <div style={{ padding: '20px 30px 0', textAlign: 'left' }}>
        {item.kind !== 'item' && <><label className="pd-lab" htmlFor="ob-user" style={{ display: 'block', fontSize: 12.5, fontWeight: 700, color: 'var(--ink-2)', marginBottom: 6 }}>{login ? item.label + ' User Name (Optional)' : 'Phone Number or Extension (Optional)'}</label>
        <input id="ob-user" value={username} onChange={e => setUsername(e.target.value)} style={obField} /></>}
        <label style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 10, padding: '13px 14px', border: '1.5px solid ' + (nudge ? 'var(--danger)' : 'var(--line)'), borderRadius: 12, fontSize: 15, fontWeight: 600, lineHeight: 1.3, cursor: 'pointer' }}>
          <input type="checkbox" checked={agreed} onChange={e => { setAgreed(e.target.checked); setNudge(false); }} style={{ width: 20, height: 20, margin: 0, flex: 'none', accentColor: 'var(--accent)' }} />
          <span>{login ? `I made this account in ${item.label}.` : 'This is ready for them.'}</span>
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
  } else if (what === 'text' || what === 'late') {
    title = what === 'late' ? 'Missing Answer Text' : 'Welcome Text';
    body = <div dir="auto" style={{ background: 'var(--surface-2)', borderRadius: 18, padding: '14px 16px', fontSize: 15, lineHeight: 1.45, whiteSpace: 'pre-wrap', color: 'var(--ink)' }}>{(what === 'late' ? run.late : t).body}</div>;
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
  const steps = OB().stepsFor(run).filter(s => s.key !== 'chat' && !s.hush);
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

/* what goes into Paychex: the signed tax forms, or where the pay goes (on the signed copy, for someone who signed by hand). Marking it done erases the
   account number here, except for its last digits */
function ObPayroll({ run, form, openForms, onClose, onSaved, flash }) {
  const [bank, setBank] = useState(null);
  const onForms = form === 'tax' || !!(run.forms || {}).paper;   // read off the signed copy
  const [busy, setBusy] = useState(false);
  const failed = (e, what) => { setBusy(false); flash && flash(what + ' (' + ((e && e.message) || 'error') + ')'); };
  useEffect(() => { if (!onForms) pdApi('/api/onboarding?id=' + encodeURIComponent(run.id) + '&file=bank').then(r => setBank(r.bank)).catch(e => failed(e, 'Couldn’t open it')); }, []);
  const save = () => {
    setBusy(true);
    pdApi('/api/onboarding', { method: 'POST', body: { action: 'entered', id: run.id, form } }).then(res => onSaved(res.run)).catch(e => failed(e, 'Couldn’t save'));
  };
  const rows = bank ? [['Name', bank.name], ['Account Type', bank.type], ['Routing Number', bank.routing], ['Account Number', bank.account]] : [['Name', ''], ['Account Type', ''], ['Routing Number', ''], ['Account Number', '']];
  return (
    <ObPopup icon="list" onClose={onClose} labelledBy="ob-pay-t">
      <div style={{ padding: '18px 30px 0' }}><h2 id="ob-pay-t" style={{ fontSize: 25, lineHeight: 1.15, margin: '10px 0 0', textWrap: 'balance' }}>{form === 'dd' ? 'Direct Deposit' : 'Tax Forms'}: {run.name}</h2></div>
      {onForms ? null : (
        <div style={{ margin: '18px 30px 0', border: '1px solid var(--line)', borderRadius: 14, textAlign: 'left', fontSize: 15 }}>
          {rows.map(([k, x], i) => <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 14, padding: '10px 14px', borderTop: i ? '1px solid var(--line)' : 'none' }}><span style={{ color: 'var(--ink-2)' }}>{k}</span><b style={{ fontWeight: 600 }}>{x || '\u00a0'}</b></div>)}
        </div>
      )}
      <div style={{ padding: '24px 22px 26px', display: 'grid', gridTemplateColumns: onForms ? '1fr 1fr' : '1fr', gap: 10 }}>
        {onForms && <button onClick={openForms} style={obBig(false)}>View Forms</button>}
        <button onClick={() => !busy && (onForms || bank) && save()} style={obBig(true)}>{busy ? 'Saving…' : 'Entered in Paychex'}</button>
      </div>
    </ObPopup>
  );
}

/* what Paychex has for this hire, part by part. What HR still types there is named; the answers are on the signed forms */
const PAYCHEX_STATE = { sent: ['Accepted', 'ok'], hand: ['Partly Accepted', ''], problem: ['Not Accepted', 'bad'], changed: ['Changed', 'bad'], waiting: ['Not Sent', ''] };
function ObPaychex({ run, onClose, onChanged, flash }) {
  const [busy, setBusy] = useState(false), parts = OB().paychexParts(run);
  const rows = parts.map(x => [x.label, x.state === 'problem' ? x.problem : x.state === 'hand' ? 'Not Included: ' + x.left.join(', ') : '', ...PAYCHEX_STATE[x.state]]);
  const go = () => {
    setBusy(true);
    pdApi('/api/onboarding', { method: 'POST', body: { action: 'paychex', id: run.id } }).then(res => { setBusy(false); onChanged(res.run); })
      .catch(e => { setBusy(false); flash && flash('Couldn’t reach Paychex (' + ((e && e.message) || 'error') + ')'); });
  };
  return <ObNote title="Paychex" name={run.name} rows={rows} onClose={onClose} footer={(run.forms || {}).signedAt && <AtsBtn main onClick={() => !busy && go()}>{parts.some(x => x.state === 'problem' || x.state === 'waiting') ? (busy ? 'Sending…' : 'Send Again') : busy ? 'Checking…' : 'Check Status'}</AtsBtn>} />;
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

/* one thing the portal did, in the small pop-up. rows: [name, line under it, words on the right, 'ok' | 'bad' | ''] */
function ObNote({ title, name, rows, footer, onClose }) {
  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);
  return (
    <AtsPop title={title} a={{ name }} size="small" onClose={onClose} footer={footer}>
      {rows.map(([b, small, end, tone], i) => <div className="ob-row" key={i}><div><b>{b}</b>{small && <small>{small}</small>}</div>{end && <span className={tone || ''}>{end}</span>}</div>)}
    </AtsPop>
  );
}

/* one hire: the steps people do, and under Automatic everything the portal keeps track of by itself */
function ObRun({ run, me, canCheck, focusStep, onChanged, flash }) {
  const { steps, auto, done, of, current } = OB().pageFor(run);
  const [pop, setPop] = useState(null);   // { kind, item }
  const [retrying, setRetrying] = useState(false);
  const saved = (next, msg) => { setPop(null); onChanged(next); if (msg) flash && flash(msg); };
  const retry = () => {
    setRetrying(true);
    pdApi('/api/onboarding', { method: 'POST', body: { action: 'retryAccounts', id: run.id } })
      .then(res => { setRetrying(false); saved(res.run); })
      .catch(e => { setRetrying(false); flash && flash('Couldn’t try again (' + ((e && e.message) || 'error') + ')'); });
  };
  /* the signed forms, or the photo of the CPR card, in a new tab */
  const openFile = (file) => {
    const w = window.open('', '_blank');
    pdApi('/api/onboarding?id=' + encodeURIComponent(run.id) + '&file=' + file)
      .then(f => { const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(f.data), c => c.charCodeAt(0))], { type: f.type })); if (w) w.location = url; else window.location = url; })
      .catch(e => { if (w) w.close(); flash && flash('Couldn’t open it (' + ((e && e.message) || 'error') + ')'); });
  };
  /* what a step opens: [button, what it does]. A finished step opens what was signed */
  const stepOpens = (s) => {
    if (s.key === 'checkid' && run.canId) return [s.state === 'done' ? '' : 'Check', () => setPop({ kind: 'checkid' })];
    if (s.key === 'setup' && (run.canId || run.setup)) return [s.state === 'done' ? '' : 'Choose', () => setPop({ kind: 'setup' })];
    if (s.key === 'meet' && run.meet) return ['', () => setPop({ kind: 'meet' })];
    if (s.key === 'paychex' && canCheck) return [s.state === 'waiting' ? 'Open' : '', () => setPop({ kind: 'paychex' })];
    if (s.payroll && canCheck) return ['Paychex', () => setPop({ kind: 'payroll', form: s.payroll })];
    if (s.file && canCheck) return ['', () => openFile(s.file)];
    return null;
  };
  /* what an automatic item opens, or null when there is nothing more to see */
  const autoOpens = (x) => {
    const note = (rows) => () => setPop({ kind: 'note', title: x.label, rows });
    if (x.key === 'trainings') return note(x.items.map(t => [t.title, '', t.line, t.state === 'done' ? 'ok' : t.state === 'overdue' ? 'bad' : '']));
    if (x.excl) return OB().exclLatest(run.excl) ? () => setPop({ kind: 'excl', list: x.excl }) : null;
    if (x.key === 'npi') return () => setPop({ kind: 'npi' });
    if (x.key === 'email' && run.email && run.email.view) return () => setPop({ kind: 'view', what: 'email' });
    if (x.key === 'text' && run.text && run.text.body) return () => setPop({ kind: 'view', what: 'text' });
    if (x.key === 'late' && run.late && run.late.body) return () => setPop({ kind: 'view', what: 'late' });
    if (x.key === 'chat' && x.state === 'done') return () => setPop({ kind: 'view', what: 'chat' });
    if (x.account && !x.account.auto && !x.account.doneAt && OB().onHold(run)) return null;
    if (x.account && !x.account.auto && (x.account.doneAt || canCheck)) return () => setPop({ kind: 'account', item: x.account });
    if (x.account && x.account.auto && x.account.error) return () => setPop({ kind: 'note', title: x.label, rows: [[x.account.error, '', '', '']], retry: canCheck && !x.account.doneAt });
    if (x.account && x.account.doneAt) return note([[run.workEmail || x.label, OB().stamp(x.account.doneAt), x.account.doneByName, '']]);
    return x.text ? note([[x.text, '', x.state === 'error' ? '' : x.chip, x.state === 'done' ? 'ok' : '']]) : null;
  };
  useEffect(() => {
    if (!focusStep) return;
    if (focusStep === 'accounts') { const next = canCheck && !OB().onHold(run) && (run.accounts || []).find(a => !a.doneAt && !a.auto); if (next) setPop({ kind: 'account', item: next }); return; }
    if (focusStep === 'npi' && run.provider) return setPop({ kind: 'npi' });
    const found = auto.find(x => x.excl && x.key === focusStep);
    if (found) return setPop({ kind: 'excl', list: found.excl });
    const s = steps.find(x => x.key === focusStep), opens = s && stepOpens(s);
    if (opens && opens[0]) opens[1]();
  }, [run.id, focusStep]);
  const half = Math.ceil(auto.length / 2), short = String(run.manager || '').trim().split(/\s+/), who = short[0] ? short[0] + (short[1] ? ' ' + short[short.length - 1][0] + '.' : '') : '';
  return (
    <div className="card ats-box ats-one ob-one">
      <div className="ats-stripe" />
      <div className="ob-top">
        <PhotoAvatar emp={{ id: run.empId, name: run.name }} size={44} style={{ borderRadius: 14, flex: 'none' }} />
        <div><h2 className="pd-name">{run.name}</h2><p>{[run.start && 'Starts ' + obDay(run.start), run.manager && 'Manager: ' + run.manager].filter(Boolean).join(' · ')}</p></div>
        <span className="ats-chip">{done} of {of} Done</span>
      </div>
      {steps.length > 0 && <div className="ats-stages">
        {steps.map(s => {
          const opens = stepOpens(s), button = opens && opens[0];
          return (
            <div key={s.key} className={'ats-sr ' + (s.state === 'done' ? 'done' : s === current ? 'cur' : 'later') + (opens ? ' op' : '')} onClick={opens ? opens[1] : undefined}>
              <div className="ats-sn"><span className="ats-nm">{s.label}{(s.key === 'checkid' || s.key === 'setup') && who && <small>{who}</small>}</span>{s.chip && <span className={'ats-chip' + (s.state === 'done' ? ' ok' : '')}>{s.chip}</span>}</div>
              <div className="ats-nd">{button ? <button type="button" className="ats-nb" onClick={e => { e.stopPropagation(); opens[1](); }}>{button}</button> : <span className="ats-dt" />}</div>
            </div>
          );
        })}
      </div>}
      <div className="ob-auto" style={{ gridTemplateRows: 'auto repeat(' + half + ',minmax(19px,auto))' }}>
        <h3>Automatic</h3>
        {auto.map((x, i) => {
          const opens = autoOpens(x), p = { key: x.key, className: 'ob-au' + (x.state === 'done' ? ' y' : '') + (x.state === 'error' || x.state === 'flag' ? ' bad' : ''), style: { gridColumn: i < half ? 1 : 2, gridRow: i % half + 2 } }, inside = <><i /><b>{x.label}</b><span>{x.chip}</span></>;
          return opens ? <button type="button" {...p} onClick={opens}>{inside}</button> : <div {...p}>{inside}</div>;
        })}
      </div>
      {pop && pop.kind === 'checkid' && <ObCheckId run={run} me={me} onClose={() => setPop(null)} onSaved={onChanged} flash={flash} />}
      {pop && pop.kind === 'setup' && <ObSetup run={run} canEdit={!!run.canId} onClose={() => setPop(null)} onSaved={(next) => saved(next, 'Saved. IT and HR have the list.')} flash={flash} />}
      {pop && pop.kind === 'meet' && <ObMeet run={run} canCheck={canCheck} onClose={() => setPop(null)} onSaved={onChanged} flash={flash} />}
      {pop && pop.kind === 'note' && <ObNote title={pop.title} name={run.name} rows={pop.rows} onClose={() => setPop(null)} footer={pop.retry && <AtsBtn main onClick={() => !retrying && retry()}>{retrying ? 'Trying…' : 'Try Again'}</AtsBtn>} />}
      {pop && pop.kind === 'account' && <ObCheckOff run={run} item={pop.item} onClose={() => setPop(null)} onSaved={(next) => saved(next, pop.item.label + ' marked done.')} flash={flash} />}
      {pop && pop.kind === 'view' && <ObView run={run} what={pop.what} onClose={() => setPop(null)} />}
      {pop && pop.kind === 'excl' && <ExclusionList excl={run.excl} list={pop.list} a={{ name: run.name }} canReview={canCheck} onClose={() => setPop(null)} onReview={(note) => pdApi('/api/onboarding', { method: 'POST', body: { action: 'exclReviewed', id: run.id, list: pop.list, note } }).then(res => saved(res.run))} flash={flash} />}
      {pop && pop.kind === 'payroll' && <ObPayroll run={run} form={pop.form} openForms={() => openFile('forms')} onClose={() => setPop(null)} onSaved={(next) => saved(next)} flash={flash} />}
      {pop && pop.kind === 'paychex' && <ObPaychex run={run} onClose={() => setPop(null)} onChanged={onChanged} flash={flash} />}
      {pop && pop.kind === 'npi' && <ObNpi run={run} canCheck={canCheck} onClose={() => setPop(null)} onSaved={(next, reviewed) => (reviewed ? saved(next, 'NPI marked reviewed.') : onChanged(next))} flash={flash} />}
    </div>
  );
}

function OnboardingStatus({ me, access, employees, onApplicants, onNewHire, onOpenEmp, link, flash }) {
  const [data, setData] = useState(null);   // { runs, canCheck, notStarted }
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(link ? link.run : '');
  const [focus, setFocus] = useState(link ? link.step : '');
  const [starting, setStarting] = useState('');
  const page = useRef(null);
  const load = () => pdApi('/api/onboarding').then(d => { setData(d); setError(''); }).catch(e => setError((e && e.message) || 'error'));
  useEffect(() => { load(); const h = () => load(); window.addEventListener('pd-onboarding-changed', h); return () => window.removeEventListener('pd-onboarding-changed', h); }, []);
  /* the two sides fill the window; a long list scrolls on its own side */
  useEffect(() => {
    const fit = () => {
      const el = page.current; if (!el) return;
      const main = el.closest('.main'), zoom = (main && Number(getComputedStyle(main).zoom)) || 1, under = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 16;
      el.style.setProperty('--ob-h', Math.floor(Math.max(440, (window.innerHeight - el.getBoundingClientRect().top - window.scrollY) / zoom - under)) + 'px');
    };
    fit(); window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit);
  }, [data === null]);
  const runs = useMemo(() => ((data && data.runs) || []).slice().sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999') || a.name.localeCompare(b.name)), [data]);
  const open = runs.find(r => r.id === openId) || (!link && runs[0]) || null;
  const changed = (next) => { if (next) setData(d => ({ ...d, runs: d.runs.map(r => (r.id === next.id ? next : r)) })); };
  const start = (empId) => {
    setStarting(empId);
    pdApi('/api/onboarding', { method: 'POST', body: { action: 'start', empId } })
      .then(res => { setStarting(''); setOpenId(res.run.id); load(); })
      .catch(e => { setStarting(''); flash && flash('Couldn’t start (' + ((e && e.message) || 'error') + ')'); });
  };
  const waiting = (data && data.notStarted) || [], locked = data && link && link.run && !runs.some(r => r.id === link.run) && openId === link.run;

  return (
    <div className="fade-in pd-plain ob-pg" ref={page}>
      <div className="ob-left">
        <div className="ob-head">
          <h1>Onboarding</h1>
          {onApplicants && <button className="btn btn-ghost" onClick={onApplicants}><Icon name="users" /> Applicants</button>}
          {onNewHire && <button className="btn btn-primary" onClick={onNewHire}><Icon name="plus" /> New Hire</button>}
        </div>
        {error && !data && <div className="card" style={{ padding: 24, color: 'var(--danger)' }}>Couldn’t load onboarding ({error})</div>}
        {!data && !error && <div className="card" style={{ padding: 24, color: 'var(--ink-3)' }}>Loading…</div>}
        {data && !runs.length && !waiting.length && <div className="card" style={{ padding: 'clamp(28px,5vw,44px)', textAlign: 'center' }}><h3 style={{ fontSize: 17 }}>No New Hires</h3></div>}
        {data && (runs.length > 0 || waiting.length > 0) && (
          <div className="ob-list">
            {runs.map(r => {
              const { done, of } = OB().pageFor(r);
              return (
                <button key={r.id} onClick={() => { setOpenId(r.id); setFocus(''); }} className="card" aria-pressed={!!open && open.id === r.id}>
                  <PhotoAvatar emp={{ id: r.empId, name: r.name }} size={42} />
                  <div>
                    <b>{r.name}</b>
                    <small>{[r.role, r.office].filter(Boolean).join(' · ')}</small>
                    <div className="ob-bar"><i style={{ width: (of ? Math.round(done / of * 100) : 0) + '%' }} /></div>
                    <span>{done} of {of} Done</span>
                  </div>
                </button>
              );
            })}
            {waiting.length > 0 && (
              <div className="card ob-wait">
                <h3>Not Started · {waiting.length}</h3>
                {waiting.map(h => (
                  <div key={h.empId}><span>{h.name}</span>
                    <button className="btn btn-ghost" onClick={() => !starting && start(h.empId)} style={{ padding: '6px 13px', fontSize: 12.5, borderRadius: 'var(--r-pill)' }}>{starting === h.empId ? 'Starting…' : 'Start Onboarding'}</button></div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {locked && <div className="card" style={{ padding: 'clamp(28px,5vw,44px)', textAlign: 'center', alignSelf: 'start' }}><Icon name="lock" style={{ width: 28, height: 28, color: 'var(--ink-3)' }} /><h3 style={{ fontSize: 17, marginTop: 8 }}>No Access</h3></div>}
      {open && <ObRun key={open.id} run={open} me={me} canCheck={data.canCheck} focusStep={open.id === openId ? focus : ''} onChanged={changed} flash={flash} />}
    </div>
  );
}

/* ---------- New hire: a manager sends a person's details to the offer approver ---------- */
const _pf = { width: '100%', padding: '10px 12px', borderRadius: 'var(--r-md)', fontSize: 14, fontFamily: 'var(--font-body)', border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none' };
function PF({ label, req, children }) {
  return <label style={{ display: 'block' }}><div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 6 }}>{label}{req && <span style={{ color: 'var(--accent)' }}> *</span>}</div>{children}</label>;
}

function NewHireForm({ me, access, offices, onBack, onOpenApplicant }) {
  const straight = !!(access.flags.isAdmin || access.flags.isHR);   // may skip the offer and start onboarding now
  const [quiet, setQuiet] = useState(false);
  const depts = (typeof atsDepts === 'function') ? atsDepts() : [];
  const blank = () => ({ name: '', jobTitle: '', dept: depts[0] || '', type: 'FT', payType: 'Hourly', wage: '', office: (offices.includes(me.loc) ? me.loc : offices[0]) || '', phone: '', email: '', startDate: '' });
  const [f, setF] = useState(blank);
  const set = (k, v) => setF(s => ({ ...s, [k]: v }));
  const [sent, setSent] = useState(null);   // the saved applicant's { id, name }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const managers = straight ? atsManagers(f.managerEmail) : [];
  /* straight to onboarding: their staff record is made and their onboarding starts, with no screening or offer */
  const startNow = async () => {
    if (busy || barred) return;
    if (!ready) return setErr('Fill in every box marked with a star.');
    if (!f.name.trim().includes(' ')) return setErr('Add their last name.');
    if (!f.managerEmail) return setErr('Choose their manager.');
    setBusy('now'); setErr('');
    const { first, last } = newHireApplicant(f, me, 0, '');
    try {
      await pdApi('/api/onboarding', { method: 'POST', body: { action: 'add', hire: { first, last, jobTitle: f.jobTitle, dept: f.dept, office: f.office, startDate: f.startDate, phone: f.phone, email: f.email, provider: !!f.provider, employmentType: f.type === 'PT' ? 'Part-time' : 'Full-time', payType: f.payType, pay: f.wage, managerEmail: f.managerEmail, quiet } } });
      setSent({ name: (first + ' ' + last).trim(), started: true });
    } catch (e) { setErr((e && e.message) || 'It could not be started. Try again.'); }
    setBusy(false);
  };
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
          <h2 style={{ fontSize: 23, marginTop: 14 }}>{sent.started ? 'Onboarding Started' : 'Sent to HR'}</h2>
          <p style={{ color: 'var(--ink-2)', fontSize: 14.5, marginTop: 8 }}><b>{sent.name}</b></p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 22, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost" onClick={() => { setSent(null); setF(blank()); setQuiet(false); }}>Add another</button>
            {onOpenApplicant && !sent.started && <button className="btn btn-ghost" onClick={() => onOpenApplicant(sent.id)}>View applicant</button>}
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
        {straight && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14, marginTop: 14 }}>
          <PF label="Manager"><select value={f.managerEmail || ''} onChange={e => set('managerEmail', e.target.value)} style={{ ..._pf, appearance: 'auto' }}><option value="">—</option>{managers.map(m => <option key={m.id} value={String(m.workEmail).toLowerCase()}>{m.name}</option>)}</select></PF>
          <PF label="Already works here"><span style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, color: 'var(--ink-2)' }}><input type="checkbox" checked={quiet} onChange={e => setQuiet(e.target.checked)} style={{ width: 20, height: 20 }} />No welcome messages, new hire forms or Google account</span></PF>
        </div>}
        {before && <div style={{ marginTop: 14 }}><RejectedNote found={before} /></div>}
        {err && <div style={{ fontSize: 13, color: 'var(--danger)', marginTop: 14 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
          <button className="btn btn-ghost" onClick={onBack}>Cancel</button>
          {straight && <button className="btn btn-ghost btn-lg" disabled={!!busy || barred} title="No screening and no offer" onClick={startNow}>{busy === 'now' ? 'Starting…' : 'Start Onboarding Now'}</button>}
          <button className="btn btn-primary btn-lg" disabled={!ready || busy || barred} onClick={send}><Icon name="mail" /> {busy === true ? 'Sending…' : 'Send to HR'}</button>
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { OnboardingStatus, NewHireForm, hiresInOnboarding, newHireApplicant });
