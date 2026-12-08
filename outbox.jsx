/* outbox.jsx — the Outbox page (administrators). Shows the portal's sending setting
   (Redirect, Record Only or Live), where test messages go, and every message that was
   redirected to the testers or recorded without sending. Server: /api/outbox. */

const OUTBOX_CHANNELS = { email: ['Email', 'mail'], text: ['Text', 'phone'], chat: ['Chat', 'chat'], notice: ['Notice', 'bell'] };
const OUTBOX_MODE_HELP = {
  redirect: 'Messages are really sent, but only to the test inbox, phones and Chat space below. No employee or candidate receives anything.',
  record: 'Nothing is sent to anyone. Every message is saved in the list below.',
  live: 'Messages go to the real people. Nothing new is added to this list.',
};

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
  return (
    <div className="card" style={{ padding: 12 }}>
      <button onClick={() => setOpen(o => !o)} aria-expanded={open}
        style={{ display: 'flex', alignItems: 'flex-start', gap: 10, width: '100%', textAlign: 'left', background: 'none', border: 0, padding: 0, color: 'inherit', cursor: 'pointer', font: 'inherit' }}>
        <div style={{ width: 32, height: 32, borderRadius: 'var(--r-md)', flex: 'none', display: 'grid', placeItems: 'center', background: 'var(--accent-soft)', color: 'var(--accent-strong)' }}><Icon name={ch[1]} style={{ width: 17, height: 17 }} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: 13.5 }}>{ch[0]} meant for {(entry.intended || []).join(', ') || 'nobody'}</div>
          <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 2 }}>{[entry.why, entry.subject].filter(Boolean).join(' · ') || text.slice(0, 90)}</div>
          <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 2 }}>
            {outboxWhen(entry.at)}
            {redirected ? ' · sent instead to ' + (entry.sentTo || []).join(', ') : ' · not sent' + (entry.reason ? ' (' + entry.reason + ')' : '')}
          </div>
        </div>
        <span className={'badge ' + (redirected ? 'badge-ok' : 'badge-warn')} style={{ flex: 'none' }}>{redirected ? 'Redirected' : 'Recorded only'}</span>
      </button>
      {open && <pre style={{ margin: '10px 0 0', padding: 12, borderRadius: 'var(--r-md)', background: 'var(--surface-2, var(--surface))', border: '1px solid var(--line)', fontSize: 12.5, color: 'var(--ink)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'var(--font-body)' }}>{(entry.subject ? entry.subject + '\n\n' : '') + text}</pre>}
    </div>
  );
}

/* Where redirected messages go. The Chat link is write-only: the server says whether one
   is saved but never sends it back, so the box is empty until a new link is pasted. */
function OutboxTestAddresses({ status, onSaved, say }) {
  const [emails, setEmails] = useState((status.testEmails || []).join(', '));
  const [phones, setPhones] = useState((status.testPhones || []).join(', '));
  const [chat, setChat] = useState('');
  const [saving, setSaving] = useState(false);
  const fld = { width: '100%', padding: '9px 12px', borderRadius: 'var(--r-md)', fontSize: 13.5, border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', outline: 'none', fontFamily: 'var(--font-body)' };
  const lbl = { display: 'block', fontSize: 12.5, fontWeight: 600, color: 'var(--ink-2)', marginBottom: 5 };
  const save = () => {
    setSaving(true);
    const body = { action: 'saveTest', emails, phones };
    if (chat.trim()) body.chat = chat.trim();
    pdApi('/api/outbox', { method: 'POST', body })
      .then(() => { setChat(''); say('Test addresses saved.'); return onSaved(); })
      .catch(e => say(e.message || 'The test addresses could not be saved.'))
      .finally(() => setSaving(false));
  };
  return (
    <div style={{ display: 'grid', gap: 12, marginTop: 14 }}>
      <label><span style={lbl}>Test email addresses (emails and portal notices)</span>
        <input value={emails} onChange={e => setEmails(e.target.value)} placeholder="name@puredental.com, name@puredental.com" style={fld} /></label>
      <label><span style={lbl}>Test mobile numbers (text messages)</span>
        <input value={phones} onChange={e => setPhones(e.target.value)} placeholder="631-555-0100, 631-555-0101" style={fld} /></label>
      <label><span style={lbl}>Test Chat space webhook link{status.testChat ? ' (one is saved; paste a new link only to replace it)' : ''}</span>
        <input value={chat} onChange={e => setChat(e.target.value)} placeholder="https://chat.googleapis.com/…" autoComplete="off" style={fld} /></label>
      <div><button className="btn btn-primary" disabled={saving} onClick={save}><Icon name="check" /> {saving ? 'Saving…' : 'Save test addresses'}</button></div>
    </div>
  );
}

function Outbox({ flash }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [channel, setChannel] = useState('all');
  const [editing, setEditing] = useState(false);
  const say = (m) => { if (typeof flash === 'function') flash(m); };

  const load = () => pdApi('/api/outbox').then(d => { setData(d); setError(''); }).catch(e => setError(e.message || 'The Outbox could not be loaded.'));
  useEffect(() => { load(); }, []);

  const act = (action, done) => {
    setBusy(action);
    pdApi('/api/outbox', { method: 'POST', body: { action } })
      .then(r => { say(done(r)); return load(); })
      .catch(e => say(e.message || 'That did not work.'))
      .finally(() => setBusy(''));
  };
  const sendSample = () => act('test', (r) => {
    const went = [r.email && r.email.redirected && 'email', r.text && r.text.redirected && 'text', r.chat && r.chat.redirected && 'Chat'].filter(Boolean);
    return went.length ? 'Sample ' + went.join(', ') + ' sent to the test addresses. The rest were recorded below.' : 'Nothing was sent. The sample messages were recorded below.';
  });
  const clear = () => { if (window.confirm('Delete every message in the Outbox? This cannot be undone.')) act('clear', (r) => `Deleted ${r.cleared} message${r.cleared === 1 ? '' : 's'} from the Outbox.`); };

  if (error && !data) return <div className="fade-in"><h1 style={{ fontSize: 'clamp(22px,3vw,28px)' }}>Outbox</h1><p style={{ color: 'var(--ink-2)', marginTop: 10 }}>{error}</p></div>;
  if (!data) return <div className="fade-in"><h1 style={{ fontSize: 'clamp(22px,3vw,28px)' }}>Outbox</h1><p style={{ color: 'var(--ink-3)', marginTop: 10 }}>Loading…</p></div>;

  const st = data.status || {};
  const sv = st.services || {};
  const live = st.mode === 'live';
  const entries = (data.entries || []).filter(e => channel === 'all' || e.channel === channel);
  const row = { display: 'flex', gap: 10, fontSize: 13, padding: '7px 0', borderTop: '1px solid var(--line)' };
  const name = { width: 150, flex: 'none', color: 'var(--ink-3)' };
  const missing = { color: 'oklch(0.55 0.15 25)' };
  const chip = (on) => ({ padding: '5px 12px', fontSize: 12.5, borderRadius: 999, border: '1.5px solid ' + (on ? 'var(--accent)' : 'var(--line)'), background: on ? 'var(--accent-soft)' : 'var(--surface)', color: on ? 'var(--accent-strong)' : 'var(--ink-2)', cursor: 'pointer', fontFamily: 'var(--font-body)' });

  return (
    <div className="fade-in">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 18 }}>
        <div>
          <h1 style={{ fontSize: 'clamp(22px,3vw,28px)' }}>Outbox</h1>
          <p style={{ color: 'var(--ink-2)', fontSize: 14.5, marginTop: 6 }}>Every email, text, Chat post and notice the portal held back from real people.</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-ghost" disabled={!!busy} onClick={load}><Icon name="refresh" /> Refresh</button>
          {!live && <button className="btn btn-primary" disabled={!!busy} onClick={sendSample}><Icon name="mail" /> {busy === 'test' ? 'Sending…' : 'Send sample messages'}</button>}
        </div>
      </div>

      <div className="card" style={{ padding: 'var(--pad)', marginBottom: 'var(--gap)', borderColor: live ? 'oklch(0.55 0.15 25)' : 'var(--accent)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className={'badge ' + (live ? 'badge-warn' : 'badge-ok')} style={{ fontSize: 13 }}>{st.modeLabel}</span>
          <span style={{ fontSize: 13.5, color: 'var(--ink-2)' }}>{OUTBOX_MODE_HELP[st.mode]}</span>
        </div>
        {st.mode === 'redirect' && <div style={{ marginTop: 12 }}>
          <div style={row}><span style={name}>Emails and notices</span><span>{(st.testEmails || []).length ? st.testEmails.join(', ') : <span style={missing}>No test email address is set, so these are recorded only.</span>}{(st.testEmails || []).length > 0 && !sv.email && <span style={missing}> · The email service is not set up yet, so emails are recorded only.</span>}</span></div>
          <div style={row}><span style={name}>Text messages</span><span>{(st.testPhones || []).length ? st.testPhones.join(', ') : <span style={missing}>No test mobile number is set, so texts are recorded only.</span>}{(st.testPhones || []).length > 0 && !sv.text && <span style={missing}> · The text service is not set up yet, so texts are recorded only.</span>}</span></div>
          <div style={row}><span style={name}>Google Chat</span><span>{st.testChat ? 'The test Chat space' : <span style={missing}>No test Chat space is set, so Chat posts are recorded only.</span>}</span></div>
        </div>}
        {!live && <div style={{ marginTop: 12 }}>
          <button className="btn btn-ghost" onClick={() => setEditing(v => !v)}><Icon name="pen" /> {editing ? 'Close' : 'Change test addresses'}</button>
          {editing && <OutboxTestAddresses status={st} say={say} onSaved={() => load().then(() => setEditing(false))} />}
        </div>}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <button style={chip(channel === 'all')} onClick={() => setChannel('all')}>All</button>
        {Object.keys(OUTBOX_CHANNELS).map(k => <button key={k} style={chip(channel === k)} onClick={() => setChannel(k)}>{OUTBOX_CHANNELS[k][0]}</button>)}
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{data.total > (data.entries || []).length ? `Newest ${(data.entries || []).length} of ${data.total}` : `${data.total || 0} message${data.total === 1 ? '' : 's'}`}</span>
        {(data.total || 0) > 0 && <button className="btn btn-quiet" disabled={!!busy} onClick={clear}><Icon name="trash" /> {busy === 'clear' ? 'Deleting…' : 'Delete all'}</button>}
      </div>

      <div style={{ display: 'grid', gap: 8 }}>
        {entries.map(e => <OutboxEntry key={e.id} entry={e} />)}
        {!entries.length && <div className="card" style={{ padding: 'var(--pad)', textAlign: 'center', color: 'var(--ink-3)', fontSize: 13.5 }}>{channel === 'all' ? 'No messages yet. Publish a schedule or send an offer, and what would have gone out appears here.' : 'No messages of this kind yet.'}</div>}
      </div>
    </div>
  );
}
