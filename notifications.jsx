/* notifications.jsx — the bell panel, in four tabs, To-Do first:
     Inbox    messages, mentions and reactions
     Sent     requests this person sent that nobody has answered yet, one row per batch, and the messages they wrote
     To-Do    approvals waiting on this person, and notices that need them to act
     History  finished: their requests that were approved, denied or cancelled, and notices they dismissed (to restore);
              Delete takes one off for good
   The alert sound lives behind the settings button. Colors and fonts follow the theme. */

/* Empty-state: no "0 notifications" noise — just a soft, satisfied kaomoji that
   quietly exhales. Lines pick at random (never the same twice in a row) and start
   on a fresh one every time the panel reopens, so it never feels like a fixed loop.
   Color is mixed only 20% toward ink from the panel background — present but barely
   there. A breath-pause between fades keeps it calm, not blinky. */
const ZEN_LINES = [
  { face: '(っ˘ ³˘)っ ♡', msg: 'all caught up' },
  { face: '( ˶• ᵕ •˶ )', msg: 'nothing needs you right now' },
  { face: '(っ˘ω˘ς )', msg: 'quiet everywhere — phew' },
  { face: '( ˶ᵔ ᵕ ᵔ˶ )', msg: "you're all clear" },
  { face: '( ´ ˘ ` )ﾉ゛', msg: 'smooth sailing' },
  { face: '( ˶˘ ᵕ ˘˶ )', msg: 'inbox at peace' },
  { face: '( ˶ˆ ꒳ ˆ˵ )', msg: 'all tidy' },
  { face: '✧ ( ˶• ᵕ •˶ ) ✧', msg: 'sparkling clean' },
  { face: '(っ ˶• ᵕ •˶ )っ', msg: 'easy breezy' },
  { face: '( ´ - ᵕ - ` )', msg: 'taking a breather' },
  { face: '( ˶• ‿ •˶ )', msg: 'calm and clear' },
  { face: '＼( ˶• ᵕ •˶ )／', msg: 'nothing on the list' },
  { face: '＼( ˶ˆ ᵕ ˆ˶ )／', msg: 'huzzah!' },
  { face: '＼( ˶> ᵕ <˶ )／', msg: 'caught up, woo' },
  { face: '( ˶ᵔ ‿ ᵔ˶ )', msg: 'all settled' },
  { face: '·˚ ✧ ( ˶• ᵕ •˶ ) ✧ ˚·', msg: 'pristine' },
  { face: '( ˘ ω ˘ )ｽﾔ', msg: 'resting easy' },
  { face: '( ˶• ᴗ •˶ )b', msg: 'handled' },
  { face: '(づ ´ ᵕ ` )づ', msg: 'soft and silent' },
  { face: '˚ ✧ ( ˶˃ ᵕ ˂˶ ) ✧ ˚', msg: 'shiny and done' },
  { face: '( ´ ˘ ` )づ', msg: 'sending calm' },
  { face: '( ˶ˆ ‿ ˆ˶ )', msg: 'at ease' },
  { face: '( ˶ˆ ᵕ ˆ˶ )♡', msg: 'content' },
  { face: '＼( ´ ᵕ ` )／', msg: 'free as a breeze' },
  { face: '( ｡ᵕ ‿ ᵕ ｡)', msg: 'light as air' },
  { face: '✦ ( ˶• ﻌ •˶ ) ✦', msg: 'all quiet on deck' },
  { face: '( ´ ◡ ` )つ', msg: 'clear skies' },
  { face: '( ˙ ᵕ ˙ )', msg: 'nothing pending' },
  { face: '｡ ✧ ( ˶˘ ᵕ ˘˶ ) ✧ ｡', msg: 'peaceful' },
  { face: '(っ ˶ˆ ᵕ ˆ˶ )っ ♡', msg: 'phew, all done' },
];

function ZenEmpty({ isMgr, onCompose }) {
  const [i, setI] = useState(() => Math.floor(Math.random() * ZEN_LINES.length));
  const [show, setShow] = useState(true);
  useEffect(() => {
    let outT, swapT;
    const loop = () => {
      // hold the current line ~15s, fade it out, breathe, then fade in a fresh one
      outT = setTimeout(() => {
        setShow(false);
        swapT = setTimeout(() => {
          setI(v => { let n = v; while (n === v && ZEN_LINES.length > 1) n = Math.floor(Math.random() * ZEN_LINES.length); return n; });
          setShow(true);
          loop();
        }, 1500);  // 0.8s fade-out + ~0.7s calm pause before the next appears
      }, 15000);
    };
    loop();
    return () => { clearTimeout(outT); clearTimeout(swapT); };
  }, []);
  const soft = 'color-mix(in oklch, var(--surface), var(--ink) 20%)';
  const softer = 'color-mix(in oklch, var(--surface), var(--ink) 28%)';
  const cur = ZEN_LINES[i];
  return (
    <div style={{ margin: 'auto', textAlign: 'center', padding: '24px 20px', userSelect: 'none', maxWidth: 300 }}>
      <div style={{ opacity: show ? 1 : 0, transition: 'opacity .8s ease' }}>
        <div style={{ fontSize: 30, letterSpacing: '.03em', color: soft, lineHeight: 1.2, whiteSpace: 'nowrap' }}>{cur.face}</div>
        <div style={{ fontSize: 13, marginTop: 13, color: soft, fontWeight: 500, letterSpacing: '.01em' }}>{cur.msg}</div>
      </div>
      <div style={{ marginTop: 24, display: 'flex', gap: 18, justifyContent: 'center', flexWrap: 'wrap' }}>
        {onCompose && (
          <button onClick={onCompose} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: softer, textDecoration: 'underline', textUnderlineOffset: 3, fontFamily: 'var(--font-body)' }}>send a message</button>
        )}
      </div>
    </div>
  );
}

function MessageComposer({ me, access, onSend, onCancel }) {
  const people = useMemo(() => (typeof window !== 'undefined' && window.EMPLOYEES ? window.EMPLOYEES : [])
    .filter(e => e && e.status === 'Active' && e.id !== me.id && ((typeof seesAll === 'function' ? seesAll(access, 'notifications') : access.caps.viewAll) || e.loc === me.loc) && e.workEmail)
    .sort((a, b) => a.name.localeCompare(b.name)), [me, access]);
  const [to, setTo] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [urgent, setUrgent] = useState(false);
  const inp = { width: '100%', padding: '9px 11px', borderRadius: 'var(--r-md)', border: '1.5px solid var(--line)', fontSize: 13.5, background: 'var(--surface)', color: 'var(--ink)', outline: 'none', fontFamily: 'var(--font-body)' };
  const selected = people.find(p => p.workEmail === to);
  const q = query.trim().toLowerCase();
  const filtered = q ? people.filter(p => p.name.toLowerCase().includes(q)) : people;
  return (
    <div className="card" style={{ padding: 14, marginBottom: 12, borderColor: 'var(--accent)', background: 'var(--accent-softer)' }}>
      <label style={{ display: 'block', marginBottom: 9, position: 'relative' }}>
        <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--ink-3)', marginBottom: 5 }}>To</div>
        <input
          value={selected ? selected.name + (selected.loc ? ' · ' + selected.loc : '') : query}
          onChange={e => { setTo(''); setQuery(e.target.value); setOpen(true); }}
          onFocus={() => { if (selected) { setTo(''); setQuery(''); } setOpen(true); }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder="Type a name…" style={inp} autoComplete="off"
        />
        {open && (
          <div style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 5, background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--r-md)', boxShadow: 'var(--shadow-md)', maxHeight: 220, overflowY: 'auto' }}>
            {filtered.length === 0
              ? <div style={{ padding: '9px 11px', fontSize: 13, color: 'var(--ink-3)' }}>No match</div>
              : filtered.map(p => (
                <button key={p.id} type="button" onMouseDown={e => e.preventDefault()} onClick={() => { setTo(p.workEmail); setQuery(''); setOpen(false); }} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 11px', fontSize: 13.5, border: 'none', background: 'none', color: 'var(--ink)', cursor: 'pointer' }} onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'} onMouseLeave={e => e.currentTarget.style.background = 'none'}>{p.name}{p.loc ? ' · ' + p.loc : ''}</button>
              ))}
          </div>
        )}
      </label>
      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Subject" style={{ ...inp, marginBottom: 9 }} />
      <textarea value={body} onChange={e => setBody(e.target.value)} rows={3} placeholder="Message" style={{ ...inp, resize: 'vertical' }} />
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 13, cursor: 'pointer' }}>
        <input type="checkbox" checked={urgent} onChange={e => setUrgent(e.target.checked)} /> Mark urgent
      </label>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
        <button className="btn btn-quiet" style={{ padding: '6px 12px', fontSize: 13 }} onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" style={{ padding: '6px 14px', fontSize: 13 }} disabled={!to || (!title.trim() && !body.trim())} onClick={() => onSend({ toEmail: to, title, body, urgent })}><Icon name="check" /> Send</button>
      </div>
    </div>
  );
}

const NOTIF_TABS = ['To-Do', 'Inbox', 'Sent', 'History'];
const SENT_GROUP = { swapOffer: 'Coverage Requests', swapAccept: 'Shifts You Asked For', timeoff: 'Time Off', schedEdit: 'Schedule Changes', uniform: 'Uniform Orders', offboarding: 'Offboarding Notices', offer: 'Job Offers' };

/* "Dec 15" today's year, "Dec 15, 2025" otherwise; "" when there's no time */
function noticeDay(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const o = { month: 'short', day: 'numeric', timeZone: 'America/New_York' };
  if (d.getFullYear() !== new Date().getFullYear()) o.year = 'numeric';
  return d.toLocaleDateString('en-US', o);
}
/* a notice that asks this person to approve a job offer, including ones written before notices had categories */
const isOfferNotice = (n) => !!(n.deepLink && n.deepLink.view === 'applicants' && /^(Job offer|Offer ready for approval)/.test(n.title || ''));

/* The requests this person sent, as rows: shift offers with the same office, hours, status
   and approver become one row covering all their days. → [{ kind, records, ... }] */
function sentRows(mine) {
  const rows = [];
  const byKey = new Map();
  mine.forEach(r => {
    const p = r.payload || {}; const s = p.shift || p;
    const step = approvalStep(r);
    const who = step >= 0 ? r.steps[step].who.join(',') : '';
    const key = r.kind === 'swapOffer' ? ['swapOffer', s.office, s.start, s.end, r.status, r.stage || '', r.effect || '', who].join('|') : r.id;
    if (!byKey.has(key)) { const row = { key, kind: r.kind, records: [] }; byKey.set(key, row); rows.push(row); }
    byKey.get(key).records.push(r);
  });
  rows.forEach(row => row.records.sort((a, b) => String(((a.payload || {}).shift || a.payload || {}).date || '').localeCompare(String(((b.payload || {}).shift || b.payload || {}).date || ''))));
  return rows;
}
/* a coverage request stays in Sent until a coworker's claim is approved or it is taken back */
const stillActive = (r) => r.status === 'pending' || (r.kind === 'swapOffer' && r.status === 'approved' && (r.stage === 'open' || r.stage === 'claimed'));
/* where a sent request stands, as data: "Keith Vibert, your manager · no answer yet", "Approved", "Denied" */
function sentStatus(r) {
  if (r.status === 'approved' && r.effect === 'failed') return 'Approved · not applied';
  if (r.kind === 'swapOffer' && r.status === 'approved' && r.stage === 'open') return 'Approved · open for coworkers';
  if (r.kind === 'swapOffer' && r.status === 'approved' && r.stage === 'claimed') return `Claimed by ${r.claimedName || 'a coworker'} · waiting for approval`;
  if (r.kind === 'swapOffer' && r.status === 'approved' && r.stage === 'covered') return `Covered by ${r.claimedName || 'a coworker'}`;
  if (r.status === 'approved') return 'Approved' + (r.kind === 'timeoff' && r.paid === false ? ' · unpaid' : '');
  if (r.status === 'denied') return 'Denied';
  if (r.status === 'cancelled') return 'Cancelled';
  // however many steps it goes through, the person who asked sees one approval
  return approvalStep(r) < 0 ? '' : 'Waiting for approval';
}

/* an opened message: answer whoever wrote it, or mark it unread again */
function MessageOpen({ canReply, onReply, onUnread }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  const send = () => {
    if (busy) return;
    if (!text.trim()) { box.current.focus(); return; }
    setBusy(true); onReply(text.trim()).catch(() => setBusy(false));   // it stays open, with the words, when it isn't sent
  };
  const btn = { padding: '6px 13px', fontSize: 12.5, borderRadius: 'var(--r-pill)', minWidth: 104, justifyContent: 'center' };
  return (
    <div style={{ padding: '2px 12px 14px 32px' }}>
      {canReply && <textarea ref={box} value={text} onChange={e => setText(e.target.value)} rows={3} maxLength={2000} aria-label="Reply" placeholder="Reply" style={{ display: 'block', width: '100%', marginBottom: 10, padding: '9px 11px', borderRadius: 'var(--r-md)', border: '1.5px solid var(--line)', fontSize: 13.5, background: 'var(--surface)', color: 'var(--ink)', fontFamily: 'var(--font-body)', outline: 'none', resize: 'none' }} />}
      <div style={{ display: 'flex', justifyContent: 'center', gap: 8 }}>
        <button className="btn btn-ghost" style={btn} onClick={onUnread}>Mark Unread</button>
        {canReply && <button className="btn btn-primary" style={btn} onClick={send}>Reply</button>}
      </div>
    </div>
  );
}

function NotificationsPanel({ me, access, onClose, flash, notices = [], onSend, onMarkRead, onMarkUnread, onDelete, onRemove, onRestore, onOpenDeepLink, openTo }) {
  /* openTo: { tab, shiftIds } opens on that tab and brings that request into view */
  const [tab, setTab] = useState((openTo && !openTo.delay && openTo.tab) || 'Inbox');
  useEffect(() => {   // opened from a link: land on Inbox as usual, then move to the tab asked for
    if (!openTo || !openTo.delay) return;
    const t = setTimeout(() => setTab(openTo.tab), openTo.delay);
    return () => clearTimeout(t);
  }, []);
  const [composing, setComposing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sndChoice, setSndChoice] = useState(() => (window.PDSound ? window.PDSound.getChoice(me.id) : 1));
  const [sndMuted, setSndMuted] = useState(() => (window.PDSound ? window.PDSound.isMuted() : false));
  const sndNames = window.PDSound ? window.PDSound.names() : ['Sound 1', 'Sound 2'];
  const pickSnd = (n) => { if (!window.PDSound) return; window.PDSound.setMuted(false); window.PDSound.setChoice(me.id, n); setSndMuted(false); setSndChoice(n); window.PDSound.preview(n); };
  const muteSnd = () => { if (!window.PDSound) return; window.PDSound.setMuted(true); setSndMuted(true); };
  const myEmail = String(me.workEmail || me.email || '').toLowerCase();
  const live = notices.filter(n => !n.dismissed);
  const dismissed = notices.filter(n => n.dismissed);
  const catOf = (n) => n.category || 'message';
  // approvals waiting on this person, and requests they sent; reloaded when any changes
  const [appr, setAppr] = useState({ toApprove: [], mine: [] });
  const [apprLoaded, setApprLoaded] = useState(false);
  const [apprAsOf, setApprAsOf] = useState('');   // when the approvals on screen were requested
  const reloadApprovals = () => { if (typeof fetchApprovals === 'function') { const asked = new Date().toISOString(); fetchApprovals().then(a => { setAppr({ toApprove: a.toApprove || [], mine: a.mine || [] }); setApprAsOf(asked); setApprLoaded(true); }).catch(e => flash && flash('Couldn’t load approvals (' + ((e && e.message) || 'no backend') + ')')); } };
  useEffect(() => { reloadApprovals(); const h = () => reloadApprovals(); window.addEventListener('pd-approvals-changed', h); return () => window.removeEventListener('pd-approvals-changed', h); }, []);
  const decide = (record, decision, note, option) => decideApproval(record.id, decision, note, option)
    .then((res) => { reloadApprovals(); flash && flash(decision === 'deny' ? 'Request denied.' : (res && res.record && res.record.effect === 'failed') ? 'Approved, but nothing was changed — the schedule changed after the request was sent. It needs to be sent again.' : 'Approved.'); })
    .catch(e => { reloadApprovals(); flash && flash('Couldn’t save the decision (' + ((e && e.message) || 'error') + ')'); });
  // takes back every request in a sent row (a batch of offered shifts is one row)
  const cancelSent = (row) => Promise.allSettled(row.records.filter(r => r.status === 'pending' || r.stage === 'open').map(r => r.status === 'pending' ? cancelApproval(r.id) : schedAction({ action: 'retract', office: (r.payload || {}).office, weekKey: (r.payload || {}).weekKey, shiftId: (r.payload || {}).shiftId })))
    .then(res => { reloadApprovals(); const bad = res.filter(x => x.status === 'rejected'); flash && flash(bad.length ? 'Couldn’t cancel (' + ((bad[0].reason && bad[0].reason.message) || 'error') + ')' : 'Request cancelled.');
      // opened from a link on the schedule to deal with this one request: once it's cancelled, close
      if (!bad.length && openTo && openTo.shiftIds && onClose) onClose(); });
  // the messages this person wrote, reloaded after each one
  const [wrote, setWrote] = useState([]);
  const reloadWrote = () => fetchSentMessages().then(setWrote).catch(e => flash && flash('Couldn’t load your sent messages (' + ((e && e.message) || 'error') + ')'));
  useEffect(() => { reloadWrote(); }, []);
  // takes a finished request off History (a batch of offered shifts is one row)
  const clearRow = (row) => Promise.allSettled(row.records.map(r => clearApproval(r.id))).then(res => {
    const bad = res.find(x => x.status === 'rejected');
    reloadApprovals(); if (bad && flash) flash('Not deleted (' + ((bad.reason && bad.reason.message) || 'error') + ')');
  });
  const pendingIds = new Set(appr.toApprove.map(r => r.id));
  // approvals waiting here show as their rows, so their notices stay out of To Do
  const aboutApproval = (n) => !!(n.deepLink && n.deepLink.approvalId);
  const offerNotices = live.filter(isOfferNotice);
  const otherToDo = live.filter(n => catOf(n) === 'action' && !aboutApproval(n) && !isOfferNotice(n));
  // a request notice whose approval no longer waits on this person is done: mark it read
  useEffect(() => {
    if (!apprLoaded || !onMarkRead) return;
    // only notices older than the approvals list, so one that just arrived isn't judged against a stale list
    live.filter(n => catOf(n) === 'action' && aboutApproval(n) && !n.read && (n.createdAt || '') < apprAsOf && !pendingIds.has(n.deepLink.approvalId)).forEach(n => onMarkRead(n.id));
  }, [apprLoaded, apprAsOf, appr, notices]);
  const inbox = live.filter(n => !isOfferNotice(n) && (catOf(n) === 'message' || catOf(n) === 'mention' || catOf(n) === 'social'));
  const sent = sentRows(appr.mine);
  const counts = {
    'Inbox': inbox.filter(n => !n.read && catOf(n) !== 'social').length,
    'Sent': sent.filter(row => stillActive(row.records[0])).length,
    'To-Do': appr.toApprove.length + offerNotices.length + otherToDo.length,
    'History': 0,
  };

  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);

  const [openId, setOpenId] = useState('');   // the message open in the Inbox
  const reply = (n, body) => Promise.resolve(onSend({ toEmail: n.fromEmail, title: /^re:/i.test(n.title || '') ? n.title : 'Re: ' + (n.title || 'Your message'), body, replyTo: n.id }))
    .then(() => { setOpenId(''); reloadWrote(); flash && flash('Message sent.'); }, err => { flash && flash((err && err.message) || 'Send failed.'); throw err; });
  const open = (n) => { if (!n.read && onMarkRead) onMarkRead(n.id); if (n.deepLink && n.deepLink.view !== 'approvals' && onOpenDeepLink) onOpenDeepLink(n.deepLink); };
  const iconBtn = (active) => ({ width: 32, height: 32, borderRadius: 'var(--r-md)', border: 'none', display: 'grid', placeItems: 'center', cursor: 'pointer', padding: 0, flex: 'none', background: active ? 'var(--accent-softer)' : 'transparent', color: active ? 'var(--accent-strong)' : 'var(--ink-3)' });
  const pill = (primary) => ({ flex: 'none', padding: '6px 13px', fontSize: 12.5, borderRadius: 'var(--r-pill)' });
  const groupHead = (title, count, extra) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '2px 4px 8px' }}>
      <div style={{ flex: 1, fontSize: 11.5, fontWeight: 700, color: 'var(--ink-3)', letterSpacing: '.05em', textTransform: 'uppercase' }}>{title}{count != null ? ` · ${count}` : ''}</div>
      {extra}
    </div>
  );
  const list = (children) => <div style={{ border: '1px solid var(--line)', borderRadius: 'var(--r-lg)', overflow: 'hidden', background: 'var(--surface)' }}>{children}</div>;
  const rowStyle = (i, unread, clickable) => ({ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 12px', borderTop: i ? '1px solid var(--line)' : 'none', background: unread ? 'var(--accent-softer)' : 'transparent', cursor: clickable ? 'pointer' : 'default' });
  const dot = (on) => <div style={{ width: 8, flex: 'none' }}>{on && <div style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)' }} />}</div>;
  const lines = (main, subs) => (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--ink)' }}>{main}</div>
      {subs.filter(Boolean).map((t, i) => <div key={i} style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 2 }}>{t}</div>)}
    </div>
  );
  const fromLine = (n) => { const f = String(n.fromEmail || '').toLowerCase(); return f && f !== myEmail ? (n.fromName || n.fromEmail) : ''; };
  const dismissBtn = (n) => <button onClick={(e) => { e.stopPropagation(); onDelete && onDelete(n.id); }} aria-label="Dismiss" title="Dismiss" style={{ ...iconBtn(false), width: 26, height: 26 }}><Icon name="x" style={{ width: 14, height: 14 }} /></button>;

  /* one notice as a row: title, then body, sender (when it isn't you) and day */
  const noticeRow = (n, i, { action, history } = {}) => {
    const social = catOf(n) === 'social';
    const unread = !n.read && !social && !history;
    const opens = !history && catOf(n) === 'message' && !n.deepLink, isOpen = opens && openId === n.id;
    const row = (
      <div key={n.id} aria-expanded={opens ? isOpen : undefined} onClick={history ? undefined : () => { open(n); if (opens) setOpenId(isOpen ? '' : n.id); }} style={{ ...rowStyle(i, unread, !history), opacity: social ? 0.85 : 1 }}>
        {dot(unread)}
        {lines(n.title || '(no subject)', [[n.body].filter(Boolean).join(''), [fromLine(n), noticeDay(n.createdAt)].filter(Boolean).join(' · ')])}
        {n.urgent && <span className="badge badge-todo" style={{ flex: 'none' }}>Urgent</span>}
        {action}
        {history
          ? <div style={{ flex: 'none', display: 'flex', gap: 6 }}>
            <button onClick={() => onRestore && onRestore(n.id)} className="btn btn-ghost" style={pill()}>Restore</button>
            <button onClick={() => onRemove && onRemove(n.id)} className="btn btn-ghost" style={pill()}>Delete</button>
          </div>
          : dismissBtn(n)}
      </div>
    );
    return !isOpen ? row : <div key={n.id}>{row}<MessageOpen canReply={!!fromLine(n)} onReply={(body) => reply(n, body)} onUnread={() => { setOpenId(''); onMarkUnread && onMarkUnread(n.id); }} /></div>;
  };
  /* a job offer waiting for approval: the candidate's name, then role · office · day */
  const offerRow = (n, i) => {
    const name = String(n.title || '').replace(/^(Job offer|Offer ready for approval)\s*[·—-]\s*/, '');
    // older notices wrote "Name (Role, Office) has an offer ready…"; newer ones write "Role · Office"
    const m = /\(([^)]*)\)/.exec(n.body || '');
    const detail = m ? m[1].split(/,\s*/).join(' · ') : (n.body || '');
    return (
      <div key={n.id} onClick={() => open(n)} style={rowStyle(i, !n.read, true)}>
        {dot(!n.read)}
        {lines(name, [[detail, noticeDay(n.createdAt)].filter(Boolean).join(' · ')])}
        <button className="btn btn-primary" style={pill(true)} onClick={(e) => { e.stopPropagation(); open(n); }}>Review</button>
        {dismissBtn(n)}
      </div>
    );
  };
  /* one Sent row: a single request, or a batch of shift offers shown as one span of days */
  const sentRow = (row, i) => {
    const rs = row.records; const first = rs[0]; const last = rs[rs.length - 1];
    const d0 = describeApproval(first); const d1 = describeApproval(last);
    const p = first.payload || {}; const s = p.shift || p;
    const times = s.start ? pdTime12(s.start) + (s.end ? '–' + pdTime12(s.end) : '') : '';
    const dayOf = (d) => String(d.when || '').split(',')[0];
    let main, sub;
    if (row.kind === 'swapOffer' || row.kind === 'swapAccept' || row.kind === 'schedEdit') {
      const span = rs.length > 1 ? `${dayOf(d0)} – ${dayOf(d1)}` : dayOf(d0);
      main = [s.office, span].filter(Boolean).join(' · ');
      sub = [rs.length > 1 ? `${rs.length} shifts` : '', times].filter(Boolean).join(' · ');
    } else {
      main = d0.what;
      sub = [d0.when, d0.detail].filter(Boolean).join(' · ');
    }
    const note = (first.steps || []).map(x => x.note).filter(Boolean).pop();
    const pending = first.status === 'pending' || first.stage === 'open';   // Cancel: not once a coworker has claimed it
    return (
      <div key={row.key} style={rowStyle(i, false, false)} className={openTo && openTo.shiftIds && row.records.some(r => { const p = r.payload || {}; return openTo.shiftIds.includes(p.shiftId) || (p.coverShiftIds || []).some(id => openTo.shiftIds.includes(id)) || (r.kind === 'timeoff' && openTo.date && p.start <= openTo.date && openTo.date <= (p.end || p.start)); }) ? 'sent-focus' : undefined}
        ref={el => { if (el && el.classList.contains('sent-focus') && !el.dataset.shown) { el.dataset.shown = '1'; setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 450); } }}>
        {dot(false)}
        {lines(main, [sub, sentStatus(first), note ? `“${note}”` : ''])}
        {pending && typeof cancelApproval === 'function' && <button onClick={() => cancelSent(row)} className="btn btn-ghost" style={pill()}>Cancel</button>}
        {!stillActive(first) && <button onClick={() => clearRow(row)} className="btn btn-ghost" style={pill()}>Delete</button>}
      </div>
    );
  };
  const wroteRow = (n, i) => (
    <div key={n.id} style={rowStyle(i, false, false)}>
      {dot(false)}
      {lines(n.title || '(no subject)', [n.body, [n.toName, noticeDay(n.createdAt)].filter(Boolean).join(' · ')])}
      {n.urgent && <span className="badge badge-todo" style={{ flex: 'none' }}>Urgent</span>}
    </div>
  );
  const empty = (text) => <div style={{ display: 'grid', placeItems: 'center', minHeight: 260, fontSize: 15, fontWeight: 700, color: 'var(--ink-2)' }}>{text}</div>;

  // Sent: requests still waiting on someone, one group per kind; finished ones go to History
  const groupByKind = (rows) => { const out = []; rows.forEach(row => { let g = out.find(x => x.kind === row.kind); if (!g) { g = { kind: row.kind, rows: [] }; out.push(g); } g.rows.push(row); }); return out; };
  const sentGroups = groupByKind(sent.filter(row => stillActive(row.records[0])));
  const finishedGroups = groupByKind(sent.filter(row => !stillActive(row.records[0]) && !row.records.every(r => r.clearedAt)));

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 85, background: 'oklch(0.3 0.03 250 / 0.4)', display: 'flex', justifyContent: 'flex-end' }}>
      <div onClick={e => { e.stopPropagation(); setSettingsOpen(false); }} className="fade-in" style={{ width: 'min(440px, 94vw)', height: '100%', background: 'var(--surface)', boxShadow: 'var(--shadow-lg)', display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 18px 12px' }}>
          <Icon name="bell" style={{ width: 19, height: 19, color: 'var(--accent)' }} />
          <h2 style={{ fontSize: 18, flex: 1 }}>Notifications</h2>
          <button onClick={(e) => { e.stopPropagation(); setSettingsOpen(o => !o); }} aria-label="Notification settings" title="Settings" style={iconBtn(settingsOpen)}>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ width: 17, height: 17 }}><path d="M10 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z" /><path d="M16 10.9V9.1l-1.8-.4-.5-1.2 1-1.5-1.3-1.3-1.5 1-1.2-.5L10.9 4H9.1l-.4 1.8-1.2.5-1.5-1-1.3 1.3 1 1.5-.5 1.2L4 9.1v1.8l1.8.4.5 1.2-1 1.5 1.3 1.3 1.5-1 1.2.5.4 1.8h1.8l.4-1.8 1.2-.5 1.5 1 1.3-1.3-1-1.5.5-1.2z" /></svg>
          </button>
          <button onClick={onClose} aria-label="Close" style={iconBtn(false)}><Icon name="x" style={{ width: 16, height: 16 }} /></button>
        </div>
        {settingsOpen && (
          <div onClick={e => e.stopPropagation()} style={{ position: 'absolute', top: 54, right: 56, width: 250, background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 'var(--r-lg)', boxShadow: 'var(--shadow-lg)', padding: 12, zIndex: 3 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-3)', letterSpacing: '.05em', textAlign: 'center', textTransform: 'uppercase' }}>Alert Sound</div>
            <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
              {sndNames.map((name, i) => { const on = !sndMuted && sndChoice === i + 1; return <button key={name} onClick={() => pickSnd(i + 1)} className={on ? 'btn btn-primary' : 'btn btn-ghost'} style={{ flex: 1, padding: '7px 4px', fontSize: 12.5, justifyContent: 'center' }}>{name}</button>; })}
              <button onClick={muteSnd} className={sndMuted ? 'btn btn-primary' : 'btn btn-ghost'} style={{ flex: 1, padding: '7px 4px', fontSize: 12.5, justifyContent: 'center' }}>Off</button>
            </div>
          </div>
        )}
        <div role="tablist" style={{ margin: '0 14px', padding: 4, background: 'var(--surface-2, var(--line-soft))', borderRadius: 'var(--r-lg)', display: 'flex', gap: 4 }}>
          {NOTIF_TABS.map(t => {
            const on = t === tab; const c = counts[t];
            return (
              <button key={t} role="tab" aria-selected={on} onClick={() => setTab(t)} style={{ transition: 'background .2s ease, color .2s ease', flex: 1, height: 34, border: 'none', borderRadius: 'var(--r-md)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 13, fontWeight: on ? 700 : 600, cursor: 'pointer', background: on ? 'var(--accent)' : 'transparent', color: on ? 'var(--on-accent)' : 'var(--ink-2)' }}>
                {t}
                {c > 0 && <span style={{ minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9, boxSizing: 'border-box', display: 'inline-grid', placeItems: 'center', fontSize: 11, fontWeight: 700, background: on ? 'var(--on-accent)' : 'var(--accent-softer)', color: on ? 'var(--accent-strong)' : 'var(--accent-strong)' }}>{c}</span>}
              </button>
            );
          })}
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
          {tab === 'Inbox' && <>
            {inbox.length > 0 && <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '2px 4px 10px' }}>
              <button className="btn btn-primary" style={pill(true)} onClick={() => setComposing(c => !c)}><Icon name="plus" /> New Message</button>
            </div>}
            {composing && <MessageComposer me={me} access={access} onCancel={() => setComposing(false)} onSend={(body) => { setComposing(false); Promise.resolve(onSend && onSend(body)).then(() => { reloadWrote(); flash && flash('Message sent.'); }).catch(err => flash && flash((err && err.message) || 'Send failed.')); }} />}
            {inbox.length ? list(inbox.map((n, i) => noticeRow(n, i))) : (!composing && <div style={{ display: 'flex', minHeight: 320 }}><ZenEmpty isMgr={access.caps.viewAll || access.caps.viewTeam} onCompose={() => setComposing(true)} /></div>)}
          </>}

          {tab === 'Sent' && (sentGroups.length || wrote.length ? <>{sentGroups.map(g => (
            <div key={g.kind} style={{ marginBottom: 18 }}>
              {groupHead(SENT_GROUP[g.kind] || (APPROVAL_KIND_LABEL[g.kind] || 'Requests'), g.rows.length)}
              {list(g.rows.map(sentRow))}
            </div>
          ))}
            {wrote.length > 0 && <div style={{ marginBottom: 18 }}>
              {groupHead('Messages', wrote.length)}
              {list(wrote.map(wroteRow))}
            </div>}
          </> : empty('Nothing Sent'))}

          {tab === 'To-Do' && (counts['To-Do'] ? <>
            {appr.toApprove.length > 0 && <div style={{ marginBottom: 18 }}>
              {groupHead('Requests to Approve', appr.toApprove.length)}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{appr.toApprove.map(r => <ApprovalRow key={r.id} record={r} onDecide={decide} />)}</div>
            </div>}
            {offerNotices.length > 0 && <div style={{ marginBottom: 18 }}>
              {groupHead('Job Offers to Approve', offerNotices.length)}
              {list(offerNotices.map(offerRow))}
            </div>}
            {otherToDo.length > 0 && <div style={{ marginBottom: 18 }}>
              {groupHead('Needs You', otherToDo.length)}
              {list(otherToDo.map((n, i) => noticeRow(n, i)))}
            </div>}
          </> : empty('Nothing to Do'))}

          {tab === 'History' && (finishedGroups.length || dismissed.length ? <>
            {finishedGroups.map(g => (
              <div key={g.kind} style={{ marginBottom: 18 }}>
                {groupHead(SENT_GROUP[g.kind] || (APPROVAL_KIND_LABEL[g.kind] || 'Requests'), g.rows.length)}
                {list(g.rows.map(sentRow))}
              </div>
            ))}
            {dismissed.length > 0 && <div style={{ marginBottom: 18 }}>
              {groupHead('Dismissed', dismissed.length)}
              {list(dismissed.map((n, i) => noticeRow(n, i, { history: true })))}
            </div>}
          </> : empty('Nothing Here Yet'))}
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { NotificationsPanel });
