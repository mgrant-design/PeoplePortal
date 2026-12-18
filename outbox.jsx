/* outbox.jsx — the Outbox page (administrators): the Test mode switch, the test destinations,
   and every message that was redirected or recorded. Server: /api/outbox. */

const OUTBOX_CHANNELS = { email: ['Email', 'mail'], text: ['Text', 'phone'], call: ['Call', 'phone'], chat: ['Chat', 'chat'], notice: ['Notice', 'bell'] };
const OUTBOX_REASONS = { 'not configured': 'Service not connected' };

/* an email's HTML as plain text, keeping each link's address so it can still be opened */
function outboxPlain(html) {
  return String(html || '')
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (m, href, label) => `${label} (${href})`)
    .replace(/<\/(p|div|h\d|li)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
    .split('\n').map(l => l.trim()).filter((l, i, a) => l || (i > 0 && a[i - 1])).join('\n').trim();
}
const outboxWhen = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };

function OutboxEntry({ entry }) {
  const [open, setOpen] = useState(false);
  const ch = OUTBOX_CHANNELS[entry.channel] || [entry.channel, 'doc'];
  const redirected = entry.outcome === 'redirected';
  const text = entry.channel === 'email' ? outboxPlain(entry.body) : String(entry.body || '');
  const reason = OUTBOX_REASONS[entry.reason] || entry.reason;
  const meta = { fontSize: 12, color: 'var(--ink-3)', marginTop: 2 };
  return (
    <div className="card" style={{ padding: 12 }}>
      <button onClick={() => setOpen(o => !o)} aria-expanded={open}
        style={{ display: 'flex', alignItems: 'flex-start', gap: 10, width: '100%', textAlign: 'left', background: 'none', border: 0, padding: 0, color: 'inherit', cursor: 'pointer', font: 'inherit' }}>
        <div style={{ width: 32, height: 32, borderRadius: 'var(--r-md)', flex: 'none', display: 'grid', placeItems: 'center', background: 'var(--accent-soft)', color: 'var(--accent-strong)' }}><Icon name={ch[1]} style={{ width: 17, height: 17 }} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 13.5 }}>{(entry.intended || []).join(', ')}</div>
          <div style={meta}>{[ch[0], entry.why, outboxWhen(entry.at)].filter(Boolean).join(' · ')}</div>
          {entry.subject && <div style={{ ...meta, color: 'var(--ink-2)' }}>{entry.subject}</div>}
          {redirected ? <div style={meta}>Sent to: {(entry.sentTo || []).join(', ')}</div> : reason && reason !== 'Record Only' ? <div style={meta}>{reason}</div> : null}
        </div>
        <span className={'badge ' + (redirected ? 'badge-ok' : 'badge-warn')} style={{ flex: 'none' }}>{redirected ? 'Redirected' : 'Recorded'}</span>
      </button>
      {open && <pre style={{ margin: '10px 0 0', padding: 12, borderRadius: 'var(--r-md)', background: 'var(--surface-2, var(--surface))', border: '1px solid var(--line)', fontSize: 12.5, color: 'var(--ink)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'var(--font-body)' }}>{text}</pre>}
    </div>
  );
}

/* The Chat webhook is write-only: the server reports whether one is saved, never the link. */
function OutboxTestAddresses({ status, onSaved, onCancel, say }) {
  const [emails, setEmails] = useState((status.testEmails || []).join(', '));
  const [phones, setPhones] = useState((status.testPhones || []).join(', '));
  const [chat, setChat] = useState('');
  const [saving, setSaving] = useState(false);
  const fld = { width: '100%', padding: '9px 12px', borderRadius: 'var(--r-md)', fontSize: 13.5, border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none', fontFamily: 'var(--font-body)' };
  const lbl = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 600, color: 'var(--ink-2)', marginBottom: 5 };
  const save = () => {
    setSaving(true);
    const body = { action: 'saveTest', emails, phones };
    if (chat.trim()) body.chat = chat.trim();
    pdApi('/api/outbox', { method: 'POST', body })
      .then(() => { say('Saved'); return onSaved(); })
      .catch(e => say(e.message || 'Not saved'))
      .finally(() => setSaving(false));
  };
  return (
    <div style={{ display: 'grid', gap: 12, marginTop: 14 }}>
      <label><span style={lbl}>Test email addresses</span>
        <input value={emails} onChange={e => setEmails(e.target.value)} placeholder="name@puredental.com, name@puredental.com" style={fld} /></label>
      <label><span style={lbl}>Test mobile numbers</span>
        <input value={phones} onChange={e => setPhones(e.target.value)} placeholder="631-555-0100, 631-555-0101" style={fld} /></label>
      <label><span style={lbl}>Test Chat webhook {status.testChat && <span className="badge badge-ok">Saved</span>}</span>
        <input value={chat} onChange={e => setChat(e.target.value)} placeholder="https://chat.googleapis.com/…" autoComplete="off" style={fld} /></label>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn-primary" disabled={saving} onClick={save}><Icon name="check" /> {saving ? 'Saving…' : 'Save'}</button>
        <button className="btn btn-ghost" disabled={saving} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

/* the popup behind "Send pop-up again": who should see the text pop-up again at their next sign-in */
function OutboxAskAgain({ say, onClose }) {
  const [people, setPeople] = useState(null);
  const [choice, setChoice] = useState('everyone');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    pdApi('/api/outbox', { method: 'POST', body: { action: 'textAskList' } })
      .then(r => setPeople(r.people || [])).catch(e => setError(e.message || 'Could not load the list'));
  }, []);
  const term = q.trim().toLowerCase();
  const shown = (people || []).filter(p => !term || p.name.toLowerCase().includes(term) || p.email.includes(term));
  const chosen = Object.keys(picked).filter(k => picked[k]);
  const ready = choice === 'everyone' ? !!people && people.some(p => !p.signedUp) : chosen.length > 0;
  const send = () => {
    setBusy(true); setError('');
    pdApi('/api/outbox', { method: 'POST', body: choice === 'everyone' ? { action: 'askAgain', everyone: true } : { action: 'askAgain', emails: chosen } })
      .then(r => { say(`The pop-up will show for ${r.asked} ${r.asked === 1 ? 'person' : 'people'} at their next sign-in`); onClose(); })
      .catch(e => { setError(e.message || 'Not sent'); setBusy(false); });
  };
  const fld = { width: '100%', padding: '9px 12px', borderRadius: 'var(--r-md)', fontSize: 13.5, border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none', fontFamily: 'var(--font-body)' };
  const radio = (id, label) => (
    <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14.5, fontWeight: 600, color: 'var(--ink)', cursor: 'pointer' }}>
      <input type="radio" name="ask-who" checked={choice === id} onChange={() => setChoice(id)} style={{ width: 18, height: 18, margin: 0, accentColor: 'var(--accent)' }} />{label}
    </label>
  );
  const note = (t) => <div style={{ padding: 20, textAlign: 'center', color: 'var(--ink-3)', fontSize: 13.5 }}>{t}</div>;
  return ReactDOM.createPortal((
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="ask-title" className="card" style={{ width: 'min(520px,100%)', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 'var(--pad)' }}>
        <h2 id="ask-title" style={{ fontSize: 20, margin: 0 }}>Send the text pop-up again</h2>
        <div style={{ fontSize: 13.5, color: 'var(--ink-2)', marginTop: 4 }}>It shows at their next sign-in.</div>
        <div style={{ display: 'grid', gap: 12, marginTop: 16 }}>
          {radio('everyone', 'Everyone not signed up yet')}
          {radio('select', 'Select recipients')}
        </div>
        {choice === 'select' && (
          <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, marginTop: 14 }}>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label="Search" style={fld} />
            <div style={{ overflowY: 'auto', minHeight: 0, maxHeight: 'min(320px, 40vh)', marginTop: 8, border: '1px solid var(--line)', borderRadius: 'var(--r-md)' }}>
              {!people && !error && note('Loading…')}
              {people && !people.length && note('No active employees')}
              {people && !!people.length && !shown.length && note('No match')}
              {shown.map((p, i) => (
                <label key={p.email} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', cursor: 'pointer', borderTop: i ? '1px solid var(--line)' : 'none' }}>
                  <input type="checkbox" checked={!!picked[p.email]} onChange={e => setPicked(m => ({ ...m, [p.email]: e.target.checked }))} style={{ width: 16, height: 16, margin: 0, flex: 'none', accentColor: 'var(--accent)' }} />
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: 'var(--ink)' }}>{p.name}</span>
                    <span style={{ display: 'block', fontSize: 12.5, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.email}</span>
                  </span>
                  {p.signedUp && <span className="badge badge-ok" style={{ flex: 'none' }}>Signed Up</span>}
                </label>
              ))}
            </div>
          </div>
        )}
        {error && <div role="alert" style={{ marginTop: 12, fontSize: 13.5, color: 'var(--danger, #b42318)' }}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
          <button className="btn btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !ready} onClick={send}>{busy ? 'Sending…' : 'Send'}</button>
        </div>
      </div>
    </div>
  ), document.body);
}

function Outbox({ flash }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [channel, setChannel] = useState('all');
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const say = (m) => { if (typeof flash === 'function') flash(m); };

  const load = () => pdApi('/api/outbox').then(d => { setData(d); setError(''); }).catch(e => setError(e.message || 'Could not load the Outbox'));
  useEffect(() => { load(); }, []);

  const act = (action, done) => {
    setBusy(action);
    pdApi('/api/outbox', { method: 'POST', body: { action } })
      .then(r => { say(done(r)); return load(); })
      .catch(e => say(e.message || 'Failed'))
      .finally(() => setBusy(''));
  };
  const sendSample = () => act('test', (r) => {
    const by = (flag) => [['Email', r.email], ['Text', r.text], ['Chat', r.chat]].filter(x => x[1] && x[1][flag]).map(x => x[0]);
    return [by('redirected').length && 'Redirected: ' + by('redirected').join(', '), by('recorded').length && 'Recorded: ' + by('recorded').join(', ')].filter(Boolean).join(' · ');
  });
  /* turn Test mode on (true) or off (false); off is the one that sends to real people, so it asks first */
  const setTestMode = (testMode) => {
    if (!testMode && !window.confirm('Turn off Test mode? Emails and texts will go to the real recipients.')) return;
    setBusy('mode');
    pdApi('/api/outbox', { method: 'POST', body: { action: 'setTestMode', testMode } })
      .then(() => { say(testMode ? 'Test mode is on' : 'Test mode is off'); return load(); })
      .catch(e => say(e.message || 'Failed'))
      .finally(() => setBusy(''));
  };
  const clear = () => { if (window.confirm('Delete all Outbox messages?')) act('clear', (r) => `Deleted ${r.cleared}`); };

  const title = <h1 style={{ fontSize: 'clamp(22px,3vw,28px)' }}>Outbox</h1>;
  if (error && !data) return <div className="fade-in">{title}<p style={{ color: 'var(--ink-2)', marginTop: 10 }}>{error}</p></div>;
  if (!data) return <div className="fade-in">{title}<p style={{ color: 'var(--ink-3)', marginTop: 10 }}>Loading…</p></div>;

  const st = data.status || {};
  const sv = st.services || {};
  const live = st.mode === 'live';
  const entries = (data.entries || []).filter(e => channel === 'all' || e.channel === channel);
  const th = { textAlign: 'left', fontSize: 11.5, fontWeight: 600, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.04em', padding: '6px 10px 6px 0' };
  const td = { fontSize: 13, padding: '8px 10px 8px 0', borderTop: '1px solid var(--line)', verticalAlign: 'top' };
  const none = <span style={{ color: 'var(--ink-3)' }}>Not set</span>;
  const service = (on) => <span className={'badge ' + (on ? 'badge-ok' : 'badge-warn')}>{on ? 'Connected' : 'Not connected'}</span>;
  const dests = (list) => ((list || []).length ? list.join(', ') : none);
  const chip = (on) => ({ padding: '5px 12px', fontSize: 12.5, borderRadius: 999, border: '1.5px solid ' + (on ? 'var(--accent)' : 'var(--line)'), background: on ? 'var(--accent-soft)' : 'var(--surface)', color: on ? 'var(--accent-strong)' : 'var(--ink-2)', cursor: 'pointer', fontFamily: 'var(--font-body)' });

  return (
    <div className="fade-in">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
        {title}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" disabled={!!busy} onClick={load}><Icon name="refresh" /> Refresh</button>
          <button className="btn btn-ghost" disabled={!!busy} onClick={() => setAsking(true)}><Icon name="chat" /> Send pop-up again</button>
          {!live && <button className="btn btn-primary" disabled={!!busy} onClick={sendSample}><Icon name="mail" /> {busy === 'test' ? 'Sending…' : 'Send sample'}</button>}
        </div>
      </div>

      <div className="card" style={{ padding: 'var(--pad)', marginBottom: 'var(--gap)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span id="test-mode-label" style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-2)' }}>Test mode</span>
          <button role="switch" aria-checked={!live} aria-labelledby="test-mode-label" disabled={!!busy} onClick={() => setTestMode(live)}
            style={{ position: 'relative', width: 40, height: 22, padding: 0, flex: 'none', border: 'none', borderRadius: 999, cursor: busy ? 'default' : 'pointer', background: live ? 'var(--line)' : 'var(--accent)', transition: 'background .15s' }}>
            <span style={{ position: 'absolute', top: 2, left: live ? 2 : 20, width: 18, height: 18, borderRadius: '50%', background: 'var(--surface)', boxShadow: 'var(--shadow-sm, 0 1px 2px rgba(0,0,0,.25))', transition: 'left .15s' }} />
          </button>
        </div>
        {st.mode === 'redirect' && !editing && <>
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12 }}>
            <thead><tr><th style={th}>Channel</th><th style={th}>Test destination</th><th style={th}>Service</th></tr></thead>
            <tbody>
              <tr><td style={td}>Email</td><td style={td}>{dests(st.testEmails)}</td><td style={td}>{service(sv.email)}</td></tr>
              <tr><td style={td}>Notice</td><td style={td}>{dests(st.testEmails)}</td><td style={td}>{service(true)}</td></tr>
              <tr><td style={td}>Text</td><td style={td}>{dests(st.testPhones)}</td><td style={td}>{service(sv.text)}</td></tr>
              <tr><td style={td}>Chat</td><td style={td}>{st.testChat ? 'Test space' : none}</td><td style={td}>{service(st.testChat)}</td></tr>
            </tbody>
          </table>
          <button className="btn btn-ghost" style={{ marginTop: 12 }} onClick={() => setEditing(true)}><Icon name="pen" /> Edit</button>
        </>}
        {st.mode === 'redirect' && editing && <OutboxTestAddresses status={st} say={say} onCancel={() => setEditing(false)} onSaved={() => load().then(() => setEditing(false))} />}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <button style={chip(channel === 'all')} onClick={() => setChannel('all')}>All</button>
        {Object.keys(OUTBOX_CHANNELS).map(k => <button key={k} style={chip(channel === k)} onClick={() => setChannel(k)}>{OUTBOX_CHANNELS[k][0]}</button>)}
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{data.total > (data.entries || []).length ? `${(data.entries || []).length} of ${data.total}` : `${data.total || 0}`} message{data.total === 1 ? '' : 's'}</span>
        {(data.total || 0) > 0 && <button className="btn btn-quiet" disabled={!!busy} onClick={clear}><Icon name="trash" /> {busy === 'clear' ? 'Deleting…' : 'Delete all'}</button>}
      </div>

      <div style={{ display: 'grid', gap: 8 }}>
        {entries.map(e => <OutboxEntry key={e.id} entry={e} />)}
        {!entries.length && <div className="card" style={{ padding: 'var(--pad)', textAlign: 'center', color: 'var(--ink-3)', fontSize: 13.5 }}>No messages</div>}
      </div>
      {asking && <OutboxAskAgain say={say} onClose={() => setAsking(false)} />}
    </div>
  );
}
