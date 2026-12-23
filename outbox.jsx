/* outbox.jsx — the Messages page (managers and above; a manager has their own team and applicants):
   the emails, texts, calls and Google Chat posts the portal has sent. Administrators also have a
   Test/Live switch for each of the four, Send test, and the test destinations. Server: /api/outbox. */

const MSG_CHANNELS = [['email', 'Email'], ['text', 'Text'], ['call', 'Call'], ['chat', 'Google Chat']];
const MSG_LABEL = { email: 'Email', text: 'Text', call: 'Call', chat: 'Google Chat' };
const MSG_PHONE = 'M18.3 14.1v2.5a1.7 1.7 0 0 1-1.8 1.7 16.5 16.5 0 0 1-7.2-2.6 16.2 16.2 0 0 1-5-5A16.5 16.5 0 0 1 1.7 3.5 1.7 1.7 0 0 1 3.4 1.7h2.5a1.7 1.7 0 0 1 1.7 1.4c.1.8.3 1.6.6 2.3a1.7 1.7 0 0 1-.4 1.8L6.7 8.3a13.3 13.3 0 0 0 5 5l1.1-1.1a1.7 1.7 0 0 1 1.8-.4c.7.3 1.5.5 2.3.6a1.7 1.7 0 0 1 1.4 1.7z';

const msgSameDay = (d, e) => d.getFullYear() === e.getFullYear() && d.getMonth() === e.getMonth() && d.getDate() === e.getDate();
const msgClock = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const msgDay = (d) => d.toLocaleDateString([], { month: 'short', day: 'numeric' });
/* the list shows the time for today and the date before that; the reader shows both unless it was today */
const msgListWhen = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : msgSameDay(d, new Date()) ? msgClock(d) : msgDay(d); };
const msgReadWhen = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : msgSameDay(d, new Date()) ? msgClock(d) : `${msgDay(d)}, ${msgClock(d)}`; };
const msgFullWhen = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${msgDay(d)}, ${msgClock(d)}`; };
function msgPhone(v) {
  const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(v || '');
}
const msgDayKey = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
/* a day's heading in the list: Today, Yesterday, then the weekday and date */
function msgDayName(iso) {
  const d = new Date(iso), now = new Date();
  if (isNaN(d)) return '';
  if (msgSameDay(d, now)) return 'Today';
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (msgSameDay(d, y)) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}
const msgLength = (s) => (s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} sec` : `${s} sec`);
const msgOpen = (e) => !!(e && e.info && e.info.question && !e.info.answer);   // a question nobody has answered

/* The line under a message's title: where it went. */
function msgSubline(e) {
  const notSent = e.outcome === 'recorded' || e.outcome === 'failed' ? ['Not sent' + (e.reason ? ': ' + e.reason : '')] : [];
  if (e.channel === 'call') return [msgPhone(e.number || (e.to[0] || '').replace(/^.*\(|\)$/g, '')), e.how, e.seconds ? msgLength(e.seconds) : '', ...notSent].filter(Boolean).join(' · ');
  if (e.channel === 'chat') return [e.space ? e.space + ' space' : '', ...notSent].filter(Boolean).join(' · ');
  if (e.channel === 'text') return [e.to.map(t => { const m = /\(([^)]+)\)$/.exec(t); return msgPhone(m ? m[1] : t); }).slice(0, 3).join(', ') + (e.to.length > 3 ? ', …' : ''), ...notSent].filter(Boolean).join(' · ');
  return [(e.direction === 'inbound' ? 'From ' : '') + e.to.filter(t => !/^cc /.test(t)).join(', '), e.subject, ...notSent].filter(Boolean).join(' · ');
}

/* The second line of a row in the list: what the message was. */
function msgDetail(e) {
  const notSent = e.outcome === 'recorded' || e.outcome === 'failed' ? 'Not sent' : '';
  const what = e.channel === 'email' ? e.subject
    : e.channel === 'call' ? [e.how, e.seconds ? msgLength(e.seconds) : ''].filter(Boolean).join(' · ')
    : String(e.body || '').replace(/\s+/g, ' ').slice(0, 90);
  return [notSent, what].filter(Boolean).join(' · ');
}

/* The list by person: whoever a message was for, then its type. Someone in a message to several
   people has it under their own name; a Google Chat space stands under the space's name. */
function msgPeople(entries) {
  const t = (e) => new Date(e.at).getTime() || 0, all = new Map();
  entries.slice().sort((a, b) => t(b) - t(a)).forEach(e => {
    const folks = (e.folks || []).length ? e.folks : [{ key: 'space ' + (e.space || e.who), name: e.space || e.who }];
    folks.forEach(f => { if (!all.has(f.key)) all.set(f.key, { key: f.key, name: f.name, at: e.at, items: [] }); all.get(f.key).items.push(e); });
  });
  return [...all.values()];
}

/* the person picker: a button that opens a search box over the list of names */
function MsgPerson({ people, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const box = useRef(null), list = useRef(null);
  const term = q.trim().toLowerCase();
  const options = [{ email: '', name: 'Everyone' }, ...people].filter(p => !term || p.name.toLowerCase().includes(term) || p.email.includes(term));
  const current = people.find(p => p.email === value);
  useEffect(() => {
    if (!open) return;
    const away = (ev) => { if (box.current && !box.current.contains(ev.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  useEffect(() => { const el = list.current && list.current.children[at]; if (el) el.scrollIntoView({ block: 'nearest' }); }, [at, open]);
  const pick = (p) => { onChange(p.email); setOpen(false); };
  const keys = (ev) => {
    if (ev.key === 'ArrowDown') { ev.preventDefault(); setAt(i => Math.min(options.length - 1, i + 1)); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); setAt(i => Math.max(0, i - 1)); }
    else if (ev.key === 'Enter') { ev.preventDefault(); if (options[at]) pick(options[at]); }
    else if (ev.key === 'Escape') { ev.preventDefault(); setOpen(false); }
  };
  return (
    <div className="msg-person" ref={box}>
      <button type="button" className="msg-field msg-person-btn" aria-haspopup="listbox" aria-expanded={open} aria-label="Person" onClick={() => { setOpen(o => !o); setQ(''); setAt(0); }}>
        <span>{current ? current.name : 'Everyone'}</span>
        <Icon name="chevron" style={{ width: 14, height: 14, flex: 'none', transform: 'rotate(90deg)' }} />
      </button>
      {open && (
        <div className="card msg-person-pop">
          <input className="msg-field" aria-label="Search" placeholder="Search" value={q} autoFocus onChange={e => { setQ(e.target.value); setAt(0); }} onKeyDown={keys} />
          <div className="msg-person-list" role="listbox" aria-label="Person" ref={list}>
            {options.map((p, i) => (
              <button type="button" key={p.email || 'everyone'} role="option" aria-selected={p.email === value} className={'msg-person-opt' + (i === at ? ' at' : '') + (p.email === value ? ' on' : '')} onMouseEnter={() => setAt(i)} onClick={() => pick(p)}>{p.name}</button>
            ))}
            {!options.length && <div className="msg-none">No match</div>}
          </div>
        </div>
      )}
    </div>
  );
}

/* What was recorded for HR on a call, as plain lines. */
function msgSummaryLines(e) {
  const i = e.info || {};
  return [
    `${e.direction === 'inbound' ? 'Call from' : 'Call to'} ${i.name || e.who}, ${msgFullWhen(e.at)}`,
    i.answerBy === 'email' && i.email ? `Email: ${i.email}` : i.number ? `Call-back number: ${msgPhone(i.number)}` : '',
    i.message ? `Message: ${i.message}` : '',
  ].filter(Boolean);
}

/* Who is speaking in each part of a call. A part begins at a line such as "Call back · Dana", and
   its two sides are `riley` (whoever Riley's side is: Riley, or the employee she joined to the
   caller) and `them`. Older lines name them only in their words. */
function msgSpeakers(mark, entry) {
  if (!mark) return { riley: { name: 'Riley', self: true }, them: { name: msgPhone(entry.who), email: (entry.keys || [])[0] } };
  const said = mark.said || {}, m = /^Call back · (.+)$/.exec(mark.text), two = /^(.+?) and (.+)$/.exec(mark.text);
  /* a line from before names were kept: whoever answered by phone is the employee it names */
  const a = (entry.info && entry.info.answer) || {}, staff = (name) => ({ name, email: a.how === 'call' && String(a.byName || '').split(' ')[0] === name ? a.by : '' });
  const riley = said.riley || (two && two[1] !== 'Riley' ? staff(two[1]) : null);
  return { riley: riley || { name: 'Riley', self: true }, them: { ...(said.them || (m ? staff(m[1]) : { name: two ? two[2] : '' })), staff: !!m } };
}
/* One bubble with its author's name under it. Whoever is signed in is on the right, everyone else on the left. */
function MsgSaid({ side, tone, name, call, children }) {
  return (
    <div className={'msg-said msg-said-' + side}>
      <div className={`msg-bub msg-${tone} msg-side-${side}`}>{children}{call && <MsgPhoneMark side={side} tone={tone} />}</div>
      {name && <div className="msg-by">{name}</div>}
    </div>
  );
}

function MsgPhoneMark({ side, tone }) {
  return (
    <span className={'msg-ph msg-ph-' + side + ' msg-' + tone} aria-hidden="true">
      <svg viewBox="0 0 20 20" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={MSG_PHONE} /></svg>
    </span>
  );
}

/* the email exactly as it was sent, in its own frame so its styles stay its own */
function MsgEmail({ html }) {
  const ref = useRef(null);
  const [h, setH] = useState(480);
  const watch = useRef(null);
  const fit = () => { try { const d = ref.current.contentDocument; if (d && d.body) setH(Math.max(d.documentElement.scrollHeight, d.body.scrollHeight)); } catch (e) { /* keeps its height */ } };
  /* the email is as tall as its content, and grows as its pictures arrive */
  const loaded = () => {
    fit();
    try {
      const d = ref.current.contentDocument;
      if (watch.current) watch.current.disconnect();
      watch.current = new ResizeObserver(fit);
      watch.current.observe(d.body);
      Array.from(d.images).forEach(img => img.addEventListener('load', fit));
    } catch (e) { /* keeps its height */ }
  };
  useEffect(() => () => { if (watch.current) watch.current.disconnect(); }, []);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0}</style></head><body>${html}</body></html>`;
  return <iframe ref={ref} title="Email" sandbox="allow-same-origin allow-popups" srcDoc={doc} onLoad={loaded} style={{ display: 'block', width: '100%', height: h, border: 0 }} />;
}

/* the purple question: a link to answering while it is open, plain words once answered */
function MsgQuestion({ entry, onAnswer }) {
  const q = entry.info.question;
  if (entry.info.answer) return <span>{q}</span>;
  return <button type="button" className="msg-q" onClick={onAnswer}>{q}</button>;
}

function MsgAnswerBox({ entry, onDone, onCancel, say, focusRef }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const send = () => {
    setBusy(true);
    pdApi('/api/outbox', { method: 'POST', body: { action: 'answer', id: entry.id, text } })
      .then(r => onDone(r.entry)).catch(e => { say(e.message || 'Not sent'); setBusy(false); });
  };
  return (
    <div className="msg-answer">
      <textarea ref={focusRef} aria-label="Answer" placeholder="Answer" value={text} onChange={e => setText(e.target.value)} />
      <div className="msg-answer-row">
        <button type="button" className="msg-pb" disabled={busy || !text.trim()} onClick={send}>{busy ? 'Sending…' : 'Send'}</button>
        <button type="button" className="msg-gb" disabled={busy} onClick={onCancel}>Cancel</button>
        <span className="msg-answer-to">{entry.info.email}</span>
      </div>
    </div>
  );
}

/* answering by phone: Riley rings the person answering, then joins them to the caller */
function MsgCallBack({ entry, myNumber, onDone, onClose }) {
  const [step, setStep] = useState('ask');
  const [number, setNumber] = useState(msgPhone(myNumber));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState('you');
  const them = entry.info.name || entry.who;
  /* while the call is going, ask how far it has got */
  useEffect(() => {
    if (step !== 'call' || ['connected', 'cant', 'noanswer', 'ended'].includes(live)) return;
    const t = setInterval(() => pdApi('/api/outbox').then(d => {
      const now = (d.entries || []).find(x => x.id === entry.id);
      const l = now && now.info && now.info.live;
      if (l) setLive(l.step);
    }).catch(() => {}), 2000);
    return () => clearInterval(t);
  }, [step, live]);
  const status = { you: 'Calling you', calling: `Calling ${them}`, answered: 'Call answered; Routing now', connected: 'Calls Connected', cant: `${them} can’t talk right now`, noanswer: `${them} didn’t pick up`, ended: 'Call ended' }[live];
  const begin = () => {
    setBusy(true); setError('');
    pdApi('/api/outbox', { method: 'POST', body: { action: 'callback', id: entry.id, number } })
      .then(() => { setLive('you'); setStep('call'); })
      .catch(e => setError(e.message || 'Not placed'))
      .finally(() => setBusy(false));
  };
  const answered = (yes) => {
    setBusy(true);
    pdApi('/api/outbox', { method: 'POST', body: { action: 'answered', id: entry.id, answered: yes } })
      .then(r => onDone(r.entry)).catch(e => { setError(e.message || 'Not saved'); setBusy(false); });
  };
  const q = <div className="msg-bub msg-info msg-pop-q">{entry.info.question}</div>;
  return ReactDOM.createPortal((
    <div className="msg-pop">
      <div role="dialog" aria-modal="true" aria-labelledby="msg-cb-title" className="card msg-pop-card">
        {step === 'ask' && <>
          <b id="msg-cb-title" className="msg-pop-title">{entry.info.name || entry.who} requested a call back for this answer.</b>
          {q}
          <label className="msg-pop-label" htmlFor="msg-cb-number">What number should Riley ring you on?</label>
          <input id="msg-cb-number" className="msg-field" value={number} onChange={e => setNumber(e.target.value)} inputMode="tel" autoComplete="tel" />
          {error && <div role="alert" className="msg-pop-error">{error}</div>}
          <div className="msg-pop-row">
            <button type="button" className="msg-pb" disabled={busy} onClick={begin}>Begin</button>
            <button type="button" className="msg-gb" disabled={busy} onClick={onClose}>Cancel</button>
          </div>
        </>}
        {step === 'call' && <>
          <div className="msg-pop-wait" aria-live="polite"><b id="msg-cb-title" className="msg-pop-title">{status}</b></div>
          {live === 'connected' && <b className="msg-pop-title">Was the question answered?</b>}
          {q}
          {error && <div role="alert" className="msg-pop-error">{error}</div>}
          <div className="msg-pop-row">
            {live === 'connected' ? <>
              <button type="button" className="msg-pb" disabled={busy} onClick={() => answered(true)}>Yes</button>
              <button type="button" className="msg-gb" disabled={busy} onClick={() => answered(false)}>No</button>
            </> : <button type="button" className="msg-gb" onClick={onClose}>Close</button>}
          </div>
        </>}
      </div>
    </div>
  ), document.body);
}

/* box 2: one message */
function MsgReader({ entry, me, myNumber, onChanged, say }) {
  const [summary, setSummary] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [calling, setCalling] = useState(false);
  const box = useRef(null), answerAt = useRef(null), replyAt = useRef(null);
  useEffect(() => { setSummary(false); setAnswering(false); setCalling(false); if (box.current) box.current.scrollTop = 0; }, [entry && entry.id]);
  /* whatever an action shows has to be on screen: the answer box when it opens, the reply once sent */
  useEffect(() => { if (answering && answerAt.current) { answerAt.current.scrollIntoView({ block: 'center', behavior: 'smooth' }); answerAt.current.focus({ preventScroll: true }); } }, [answering, summary]);
  if (!entry) return <div className="card msg-box msg-reader" ref={box}><div className="msg-none">No messages</div></div>;

  const info = entry.info;
  const answer = info && info.answer;
  const startAnswer = () => (info.answerBy === 'email' ? setAnswering(true) : setCalling(true));
  const done = (next) => { setAnswering(false); setCalling(false); onChanged(next); setTimeout(() => { if (replyAt.current) replyAt.current.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 60); };
  const answerBox = answering ? <MsgAnswerBox entry={entry} say={say} focusRef={answerAt} onDone={done} onCancel={() => setAnswering(false)} /> : null;
  const back = info && info.callBack;
  const backText = !back || answer ? '' : back.notPickedUp ? `${back.who || 'They'} didn’t pick up · ${msgReadWhen(back.at)}`
    : back.cantTalk ? `${back.who || 'They'} can’t talk right now · ${msgReadWhen(back.at)}`
    : back.again ? `Riley calls again · ${msgReadWhen(back.again)}` : back.failed ? `Call again not set up · ${back.failed}` : '';
  const sideOf = (p) => (p && p.email && me && p.email.toLowerCase() === me.emailLower ? 'r' : 'l');
  const answeredLine = answer && answer.how === 'call' ? <div className="msg-answered" ref={replyAt}>Answered by {answer.byName} · {msgReadWhen(answer.at)}</div>
    : backText ? <div className="msg-answered">{backText}</div> : null;
  const reply = answer && answer.how === 'email' ? <div className="msg-reply" ref={replyAt}><MsgSaid side={sideOf({ email: answer.by })} tone="staff" name={answer.byName}>{answer.text}</MsgSaid></div> : null;
  const copy = () => {
    const text = [...msgSummaryLines(entry), info.question ? 'Question: ' + info.question : ''].filter(Boolean).join('\n');
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => say('Copied'), () => say('Not copied'));
  };

  let body;
  if (info && summary) {
    body = (
      <div className="msg-sum">
        <div className="msg-sum-box">
          <button type="button" className="msg-copy" onClick={copy}>Copy</button>
          {msgSummaryLines(entry).map((l, i) => <div key={i}>{l}</div>)}
          {info.question && <div>Question: <MsgQuestion entry={entry} onAnswer={startAnswer} /></div>}
          {answeredLine}
        </div>
        {reply && <div className="msg-sum-under">{reply}</div>}
        {answerBox && <div className="msg-sum-under">{answerBox}</div>}
      </div>
    );
  } else if (entry.channel === 'call') {
    const turns = entry.turns || [], first = msgSpeakers(null, entry);
    let on = first;
    body = (
      <div className="msg-bubs msg-bubs-call">
        {turns.map((t, i) => {
          if (t.who === 'mark') { on = msgSpeakers(t, entry); return <div key={i} className="msg-part">{t.text} · {msgReadWhen(t.at)}</div>; }
          const mine = t.who === 'riley', by = mine ? on.riley : on.them;
          const tone = mine ? (by.self ? 'riley' : 'staff') : by.staff ? 'staff' : t.info ? 'info' : 'them';
          const side = sideOf(by);
          const isQ = t.info === 'question' && info && info.question;
          return (
            <React.Fragment key={i}>
              <MsgSaid side={side} tone={tone} name={by.name} call>
                {isQ ? <MsgQuestion entry={{ ...entry, info: { ...info, question: t.text } }} onAnswer={startAnswer} /> : t.text}
              </MsgSaid>
              {isQ && answeredLine}
              {isQ && reply}
              {isQ && answerBox}
            </React.Fragment>
          );
        })}
        {!turns.length && <div className="msg-none">{entry.outcome === 'recorded' || entry.outcome === 'failed' ? '' : 'Nothing was said yet'}</div>}
        {info && info.question && !turns.some(t => t.info === 'question') && <>
          <MsgSaid side={sideOf(first.them)} tone="info" name={first.them.name} call><MsgQuestion entry={entry} onAnswer={startAnswer} /></MsgSaid>
          {answeredLine}{reply}{answerBox}
        </>}
      </div>
    );
  } else if (entry.channel === 'email') {
    body = entry.long ? <div className="msg-none">Loading…</div> : <div className="msg-mail"><div className="msg-mail-frame"><MsgEmail html={entry.body} /></div></div>;
  } else {
    body = (
      <div className="msg-bubs">
        {entry.body && <MsgSaid side="l" tone={entry.channel === 'chat' ? 'card' : 'riley'} name="People Portal">{entry.todo ? <><b>{entry.body.split('\n')[0]}</b>{'\n' + entry.body.split('\n').slice(1).join('\n') + '\n'}<button type="button" className="msg-todo" onClick={() => window.dispatchEvent(new Event('pd-open-todo'))}>Open To Do</button></> : entry.body}</MsgSaid>}
        {(entry.replies || []).map((r, i) => <MsgSaid key={i} side={sideOf({ email: (entry.keys || []).length === 1 ? entry.keys[0] : '' })} tone="them" name={msgPhone(r.who || entry.who)}>{r.text}</MsgSaid>)}
      </div>
    );
  }

  return (
    <div className="card msg-box msg-reader" ref={box}>
      {info && <button type="button" className={'msg-sumbtn' + (summary ? ' on' : '')} aria-pressed={summary} onClick={() => setSummary(s => !s)}>Summary</button>}
      <div className="msg-title">{MSG_LABEL[entry.channel]} · {entry.who} · {msgReadWhen(entry.at)}</div>
      <div className="msg-sub">{msgSubline(entry) || '\u00a0'}</div>
      {body}
      {calling && <MsgCallBack entry={entry} myNumber={myNumber} onDone={done} onClose={() => setCalling(false)} />}
    </div>
  );
}

/* The diagram: each channel runs through its switch to Test or to Live. Drawn once and
   scaled as one picture, so it keeps its shape at any width. */
function MsgDiagram({ live, busy, compact, onSwitch, onSend }) {
  const key = (fn) => (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };
  /* where each part sits, left to right: Send test, the channel, its switch, then Test and Live */
  const g = compact
    ? { w: 330, send: [2, 58], ch: [66, 88], sw: [164, 96, 45], bend: 268, end: [282, 46] }
    : { w: 700, send: [4, 78], ch: [100, 130], sw: [290, 140, 64], bend: 500, end: [560, 136] };
  const swEnd = g.sw[0] + g.sw[1], mid = (p) => p[0] + p[1] / 2;
  return (
    <svg viewBox={`0 0 ${g.w} 216`} className={'msg-dia' + (compact ? ' msg-dia-c' : '')} role="group" aria-label="Test and Live">
      <rect x={g.end[0]} y="40" width={g.end[1]} height="60" rx="12" className="msg-f-test" /><text x={mid(g.end)} y="78" className="msg-t-end">Test</text>
      <rect x={g.end[0]} y="116" width={g.end[1]} height="60" rx="12" className="msg-f-live" /><text x={mid(g.end)} y="154" className="msg-t-end">Live</text>
      {MSG_CHANNELS.map(([id, label], i) => {
        const y = 30 + i * 52, on = !!live[id], tone = on ? 'live' : 'test', to = on ? 146 : 70;
        return (
          <g key={id}>
            <g role="button" tabIndex={0} aria-label={`Send ${label} test`} aria-disabled={busy} className="msg-send" onClick={() => !busy && onSend(id)} onKeyDown={key(() => !busy && onSend(id))}>
              <rect x={g.send[0]} y={y - 14} width={g.send[1]} height="28" rx="14" /><text x={mid(g.send)} y={y + 4.5}>Send test</text>
            </g>
            <rect x={g.ch[0]} y={y - 19} width={g.ch[1]} height="38" rx="10" className={'msg-f-' + tone} />
            <text x={mid(g.ch)} y={y + 6} className="msg-t-ch">{label}</text>
            <path d={`M${g.ch[0] + g.ch[1]} ${y} H${g.sw[0]}`} className={'msg-l-' + tone} />
            <path d={`M${swEnd} ${y} C${g.bend} ${y} ${g.bend} ${to} ${g.end[0]} ${to}`} className={'msg-l-' + tone} />
            <g role="switch" tabIndex={0} aria-checked={on} aria-label={`${label} is Live`} className="msg-sw" onClick={() => !busy && onSwitch(id, !on)} onKeyDown={key(() => !busy && onSwitch(id, !on))}>
              <rect x={g.sw[0]} y={y - 18} width={g.sw[1]} height="36" rx="18" className="msg-sw-track" />
              <rect x={on ? swEnd - 3 - g.sw[2] : g.sw[0] + 3} y={y - 15} width={g.sw[2]} height="30" rx="15" className={'msg-f-' + tone} />
              <text x={g.sw[0] + 3 + g.sw[2] / 2} y={y + 5} className={on ? 'msg-t-off' : 'msg-t-on'}>Test</text>
              <text x={swEnd - 3 - g.sw[2] / 2} y={y + 5} className={on ? 'msg-t-on' : 'msg-t-off'}>Live</text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}

/* the settings behind the gear: where each channel's Test goes, and the text pop-up */
function MsgSettings({ status, onSaved, onAsk, say }) {
  const [editing, setEditing] = useState('');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const rows = [
    ['emails', 'Email', (status.testEmails || []).join(', ')],
    ['phones', 'Text', (status.testPhones || []).map(msgPhone).join(', ')],
    ['callPhones', 'Call', (status.testCallPhones || []).map(msgPhone).join(', ')],
    ['chatSpace', 'Google Chat', status.testChatSpaceName || ''],
  ];
  const start = (k, shown) => { setEditing(k); setValue(k === 'chatSpace' ? (status.testChatSpace || '') : shown); };
  const save = () => {
    setBusy(true);
    pdApi('/api/outbox', { method: 'POST', body: { action: 'saveTest', [editing]: value } })
      .then(r => { onSaved(r.status); setEditing(''); say('Saved'); })
      .catch(e => say(e.message || 'Not saved'))
      .finally(() => setBusy(false));
  };
  return (
    <div className="msg-set">
      <b className="msg-set-title">Test destinations</b>
      {rows.map(([k, label, shown]) => (
        <div className="msg-set-row" key={k}>
          <b>{label}</b>
          {editing === k ? (
            <span className="msg-set-edit">
              {k === 'chatSpace'
                ? <select className="msg-field" aria-label={label} value={value} onChange={e => setValue(e.target.value)} autoFocus>
                    <option value="">None</option>
                    {(status.spaces || []).map(s => <option key={s.name} value={s.name}>{s.displayName}</option>)}
                  </select>
                : <input className="msg-field" aria-label={label} value={value} onChange={e => setValue(e.target.value)} autoFocus onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(''); }} />}
              <button type="button" className="msg-pb" disabled={busy} onClick={save}>Save</button>
              <button type="button" className="msg-gb" disabled={busy} onClick={() => setEditing('')}>Cancel</button>
            </span>
          ) : <button type="button" className="msg-set-val" onClick={() => start(k, shown)}>{shown || <span className="msg-set-empty">None</span>}</button>}
        </div>
      ))}
      <div className="msg-set-row"><b>Text pop-up</b><button type="button" className="msg-gb" onClick={onAsk}>Send again</button></div>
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

/* The page's own styles. Purple marks what Riley recorded for HR, the same purple as on
   her call flow. Test is the quiet shade of the accent and Live the full one. */
function MsgStyles() {
  return <style>{`
:root{--msg-p-bg:#efe5ff;--msg-p-line:#7b4fd6;--msg-p-ink:#4b2a9a;--msg-p-soft:#faf7ff;
  --msg-test:oklch(0.66 calc(var(--accent-chroma) * 0.32) var(--accent-hue));--msg-live:var(--accent)}
[data-theme="dark"]{--msg-p-bg:oklch(0.33 0.09 298);--msg-p-line:oklch(0.68 0.16 298);--msg-p-ink:oklch(0.9 0.06 298);--msg-p-soft:oklch(0.28 0.05 298);
  --msg-test:oklch(0.5 calc(var(--accent-chroma) * 0.3) var(--accent-hue))}
.msg{position:relative;display:grid;grid-template-rows:auto minmax(0,1fr) 46px;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:var(--gap);font-size:14px;color:var(--ink)}
.msg-head{grid-column:1;display:flex;align-items:center;justify-content:space-between;gap:12px;min-width:0}
.msg-box{min-height:0;min-width:0;overflow:auto}
.msg-list{grid-column:1;grid-row:2 / 4;padding:0;display:flex;flex-direction:column;overflow:hidden;container-type:inline-size}
.msg-tools{flex:none;display:grid;gap:8px;padding:10px 12px;border-bottom:1px solid var(--line)}
.msg-chips{display:flex;gap:6px;flex-wrap:wrap}
.msg-tools-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.msg-fb{display:inline-flex;align-items:center;gap:6px;font:inherit;font-size:12.5px;font-weight:700;line-height:1.5;padding:2px 11px;border-radius:var(--r-pill);border:1.5px solid var(--line);background:var(--surface);color:var(--ink-2);cursor:pointer;white-space:nowrap}
.msg-fb:hover{border-color:var(--ink-3)}
.msg-fb.on{background:var(--ink);border-color:var(--ink);color:var(--surface)}
.msg-sort{padding:3px 8px;font-size:13px}
.msg-rows{flex:1;min-height:0;overflow:auto;padding:0 8px 8px}
.msg-group{position:sticky;top:0;z-index:1;padding:10px 12px 5px;background:var(--surface);font-size:12.5px;font-weight:700;color:var(--ink-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.msg-person{position:relative;flex:none;width:260px;max-width:60%}
.msg-person-btn{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;cursor:pointer;text-align:left}
.msg-person-btn span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.msg-person-pop{position:absolute;top:calc(100% + 6px);right:0;z-index:9;width:100%;min-width:240px;padding:8px;box-shadow:var(--shadow-lg);display:flex;flex-direction:column;gap:6px}
.msg-person-pop .msg-field{width:100%;box-sizing:border-box}
.msg-person-list{max-height:min(320px,50vh);overflow:auto}
.msg-person-opt{display:block;width:100%;padding:7px 10px;border:0;border-radius:var(--r-sm);background:none;color:var(--ink);font:inherit;font-size:14px;text-align:left;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.msg-person-opt.at{background:var(--surface-2)}
.msg-person-opt.on{font-weight:700}
.msg-field{font:inherit;font-size:13.5px;color:var(--ink);background:var(--surface);border:1.5px solid var(--line);border-radius:var(--r-sm);padding:7px 10px;outline:none;min-width:0}
.msg-field:focus-visible,.msg-answer textarea:focus-visible{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-ring)}
.msg-one .msg-head{grid-column:1 / 3}
.msg-one .msg-reader,.msg-read .msg-reader{grid-row:2 / 4}
.msg-todo{border:0;background:none;padding:0;font:inherit;font-weight:600;color:var(--accent-strong);text-decoration:underline;text-underline-offset:2px;cursor:pointer}
.msg-search{flex:1;max-width:260px}:is([data-font=terminal],[data-font=bold])[data-textsize=l] .msg-head{gap:8px}:is([data-font=terminal],[data-font=bold])[data-textsize=l] .msg-search{padding-inline:7px;font-size:12.5px}
.msg-p{border-bottom:1px solid var(--line-soft)}
.msg-pr,.msg-kr,.msg-mr{display:flex;align-items:center;gap:9px;width:100%;border:0;border-radius:var(--r-sm);background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.msg-pr{padding:11px 10px;font-size:14.5px}.msg-pr b{font-weight:600;min-width:0}.msg-pr .msg-li-when,.msg-kr em{margin-left:auto}
.msg-kr{padding:7px 10px 7px 32px;font-weight:600}.msg-kr em{font-style:normal;font-weight:400;color:var(--ink-2)}
.msg-mr{align-items:baseline;justify-content:space-between;padding:7px 10px 7px 55px;line-height:1.35}.msg-mr>span:first-child{min-width:0;overflow-wrap:anywhere}
.msg-p.on{padding-bottom:6px}.msg-pr:hover,.msg-kr:hover,.msg-mr:hover{background:var(--surface-2)}.msg-mr.on{background:var(--accent-soft)}
.msg-pr:focus-visible,.msg-kr:focus-visible,.msg-mr:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.msg-drawer .msg-person{position:absolute;left:18px;top:8px;width:220px}.msg-drawer .msg-dia-wrap{padding-top:26px}.msg-drawer .msg-person-pop{top:auto;bottom:calc(100% + 6px)}
.msg-li{display:flex;gap:12px;align-items:center;width:100%;padding:7px 12px;border:0;border-radius:var(--r-sm);background:none;color:inherit;font:inherit;font-size:14px;text-align:left;cursor:pointer}
.msg-li:hover{background:var(--surface-2)}
.msg-li.on{background:var(--accent-soft)}
.msg-li:focus-visible,.msg-fb:focus-visible,.msg-person-btn:focus-visible,.msg-strip:focus-visible,.msg-gear:focus-visible,.msg-sumbtn:focus-visible,.msg-pb:focus-visible,.msg-gb:focus-visible,.msg-q:focus-visible,.msg-copy:focus-visible,.msg-set-val:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.msg-li-type{flex:none;width:100px;display:flex;align-items:center;gap:8px;white-space:nowrap}
.msg-li-mid{flex:1;min-width:0}
.msg-li-who,.msg-li-det{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.msg-li-det{font-size:12.5px;color:var(--ink-2)}
.msg-li-when{flex:none;color:var(--ink-2);white-space:nowrap}
@container (max-width:300px){.msg-li{flex-wrap:wrap;gap:2px 10px}.msg-li-type{width:auto;flex:1}.msg-li-mid{order:3;flex:1 1 100%}.msg-li-when{font-size:12.5px}.msg-tools{padding:8px}.msg-tools-row{flex-wrap:wrap}.msg-fb{font-size:11.5px;padding:1px 7px}.msg-fb .msg-dot{width:7px;height:7px}.msg-sort{width:100%}}
.msg-dot{display:inline-block;flex:none;width:9px;height:9px;border-radius:50%;background:var(--msg-p-line)}
.msg-none{padding:20px;text-align:center;color:var(--ink-3);font-size:13.5px}
.msg-reader{grid-column:2;grid-row:2;padding:18px;position:relative;container-type:inline-size}
.msg-title{font-family:var(--font-display);font-size:calc(18px*var(--dk,1));font-weight:var(--dw,600);letter-spacing:var(--dt,-0.01em);padding-right:100px}
.msg-sub{font-size:13px;color:var(--ink-2);padding-bottom:10px;margin-bottom:14px;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.msg-sumbtn{position:absolute;top:16px;right:18px;font:inherit;font-size:13px;font-weight:700;padding:4px 12px;border-radius:var(--r-sm);border:1.5px solid var(--msg-p-line);background:none;color:var(--msg-p-ink);cursor:pointer}
.msg-sumbtn.on{background:var(--msg-p-line);color:#fff}
.msg-bubs{display:flex;flex-direction:column;gap:8px;font-size:14.5px;line-height:1.5}
.msg-bubs-call{gap:12px;padding:0 9px 9px}
.msg-said{display:flex;flex-direction:column;max-width:70%}
.msg-said-r{align-self:flex-end;align-items:flex-end}
.msg-said-l{align-self:flex-start;align-items:flex-start}
.msg-by{margin-top:2px;padding:0 15px;font-size:12.5px;font-weight:600;line-height:1.4;color:var(--ink-2);overflow-wrap:anywhere}
.msg-bub{position:relative;max-width:100%;box-sizing:border-box;padding:9px 14px;border:2px solid;white-space:pre-wrap;overflow-wrap:anywhere}
.msg-side-r{border-radius:16px 16px 4px 16px}
.msg-side-l{border-radius:16px 16px 16px 4px}
.msg-riley{background:var(--accent);color:var(--on-accent);border-color:var(--accent-strong)}
.msg-them{background:var(--surface-2);color:var(--ink);border-color:color-mix(in srgb,var(--ink-3) 55%,transparent)}
.msg-info{background:var(--msg-p-bg);color:var(--msg-p-ink);border-color:var(--msg-p-line)}
.msg-card{background:var(--accent-soft);color:var(--ink);border-color:var(--accent);padding:14px 18px}
.msg-staff{background:var(--accent-soft);color:var(--ink);border-color:var(--accent)}
.msg-said:has(>.msg-card){max-width:80%}
.msg-ph{position:absolute;bottom:-9px;width:20px;height:20px;border-radius:50%;border-style:solid;border-width:2px;box-sizing:border-box;display:grid;place-items:center}
.msg-ph-r{right:-9px;transform:scaleX(-1)}
.msg-ph-l{left:-9px}
.msg-q{font:inherit;color:var(--msg-p-ink);background:none;border:0;padding:0;text-align:left;cursor:pointer;text-decoration:underline;text-decoration-color:var(--msg-p-line);text-decoration-thickness:2px;text-underline-offset:3px}
.msg-answered{font-size:12.5px;color:var(--ink-2);align-self:flex-start;margin-top:-6px;padding:0 15px}
.msg-part{align-self:center;text-align:center;font-size:12.5px;font-weight:600;color:var(--ink-2);margin-top:4px}
.msg-reply{display:flex;flex-direction:column;font-size:14.5px;line-height:1.5}
.msg-answer{align-self:flex-end;max-width:560px;width:100%}
.msg-answer textarea{display:block;width:100%;box-sizing:border-box;min-height:70px;font:inherit;font-size:14.5px;color:var(--ink);background:var(--surface);border:1.5px solid var(--msg-p-line);border-radius:var(--r-sm);padding:8px 10px;outline:none;resize:vertical}
.msg-answer-row,.msg-pop-row{display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap}
.msg-answer-to{font-size:12.5px;color:var(--ink-2);overflow-wrap:anywhere}
.msg-pb,.msg-gb{font:inherit;font-size:13.5px;font-weight:700;padding:5px 16px;border-radius:var(--r-sm);border:1.5px solid var(--msg-p-line);cursor:pointer;white-space:nowrap}
.msg-pb{background:var(--msg-p-line);color:#fff}
.msg-gb{background:var(--surface);color:var(--msg-p-ink)}
.msg-pb:disabled,.msg-gb:disabled{opacity:.5;cursor:default}
.msg-sum{display:flex;flex-direction:column;align-items:center;padding-top:12px}
.msg-sum-box{position:relative;width:100%;box-sizing:border-box;max-width:560px;padding:16px 84px 16px 18px;border:1.5px solid var(--msg-p-line);border-radius:var(--r-md);background:var(--msg-p-soft);font-size:14.5px;line-height:1.8;overflow-wrap:anywhere}
.msg-sum-box .msg-answered{margin-top:0;padding:0}
.msg-sum-under{width:100%;max-width:560px;margin-top:10px;display:flex;flex-direction:column}
.msg-copy{position:absolute;top:10px;right:10px;font:inherit;font-size:12.5px;font-weight:700;line-height:1.6;padding:1px 10px;border-radius:6px;border:1.5px solid var(--msg-p-line);background:var(--surface);color:var(--msg-p-ink);cursor:pointer}
.msg-mail{display:flex;justify-content:center}
.msg-mail-frame{width:100%;max-width:640px;border:2px solid var(--accent);border-radius:16px;overflow:hidden;background:#e8eef4}
.msg-strip{grid-column:2;grid-row:3;display:flex;align-items:center;gap:26px;padding:0 16px;min-width:0;overflow:hidden;font:inherit;font-size:14px;color:var(--ink);cursor:pointer;text-align:left;border-radius:var(--r-md)}
.msg-si{display:flex;align-items:center;gap:8px;white-space:nowrap}
.msg-chip{font-style:normal;font-weight:700;font-size:12.5px;color:var(--on-accent);border-radius:var(--r-pill);padding:2px 10px}
.msg-chip-test{background:var(--msg-test)}
.msg-chip-live{background:var(--msg-live)}
.msg-chev{flex:none;margin-left:auto;display:grid;place-items:center;color:var(--ink-2);transform:rotate(-90deg);transition:transform .16s}
.msg-chev.up{transform:rotate(90deg)}
.msg-back{position:fixed;inset:0;z-index:7}
.msg-drawer{position:absolute;left:calc((100% - var(--gap)) / 3 + var(--gap));right:0;bottom:calc(46px + var(--gap));z-index:8;padding:18px;box-shadow:var(--shadow-lg);opacity:0;transform:translateY(14px);pointer-events:none;visibility:hidden;transition:opacity .16s,transform .16s,visibility 0s .16s}
.msg-drawer.open{opacity:1;transform:none;pointer-events:auto;visibility:visible;transition:opacity .16s,transform .16s}
.msg-gear{position:absolute;right:8px;top:8px;z-index:2;width:26px;height:26px;padding:0;border-radius:50%;border:1.5px solid var(--line);background:var(--surface);color:var(--ink-2);display:grid;place-items:center;cursor:pointer}
.msg-gear.on{background:var(--ink);border-color:var(--ink);color:var(--surface)}
.msg-dia-wrap{min-height:158px;display:grid;align-items:center}
.msg-dia{display:block;width:100%;font-family:var(--font-body)}
.msg-dia text{text-anchor:middle;font-weight:700;pointer-events:none}
.msg-f-test{fill:var(--msg-test)}
.msg-f-live{fill:var(--msg-live)}
.msg-l-test,.msg-l-live{fill:none;stroke-width:4}
.msg-l-test{stroke:var(--msg-test)}
.msg-l-live{stroke:var(--msg-live)}
.msg-t-end{font-size:22px;fill:var(--on-accent)}
.msg-t-ch{font-size:17.5px;fill:var(--on-accent)}
.msg-t-on{font-size:14px;fill:var(--on-accent)}
.msg-t-off{font-size:14px;fill:var(--ink-2)}
.msg-send,.msg-sw{cursor:pointer;outline:none}
.msg-send[aria-disabled="true"],.msg-sw[aria-disabled="true"]{cursor:default}
.msg-send rect{fill:var(--surface);stroke:var(--line);stroke-width:1.5}
.msg-send:hover rect{fill:var(--surface-2);stroke:var(--ink-3)}
.msg-send text{font-size:12.5px;fill:var(--ink)}
.msg-sw-track{fill:var(--surface);stroke:var(--line);stroke-width:2}
.msg-send:focus-visible rect,.msg-sw:focus-visible .msg-sw-track{stroke:var(--accent);stroke-width:3}
.msg-dia-c .msg-t-end{font-size:14px}
.msg-dia-c .msg-t-ch{font-size:13px}
.msg-dia-c .msg-t-on,.msg-dia-c .msg-t-off{font-size:11.5px}
.msg-dia-c .msg-send text{font-size:10.5px}
@container (max-width:420px){.msg-said{max-width:88%}.msg-title{font-size:calc(16px*var(--dk,1))}}
@media (max-width:900px){
  .msg-head{grid-column:1 / 3}
  .msg-list{grid-row:2}
  .msg-strip{grid-column:1 / 3;gap:10px;padding:0 12px;font-size:13px}
  .msg-chip{font-size:11.5px;padding:1px 7px}
  .msg-si{gap:5px}
  .msg-drawer{left:0}
}
@media (max-width:460px){
  .msg-strip{gap:5px;padding:0 8px;font-size:11.5px}
  .msg-chip{font-size:10.5px;padding:1px 6px}
  .msg-si{gap:4px}
}
.msg-set{position:absolute;inset:18px;overflow:auto;font-size:14.5px}
.msg-set-title{display:block;font-family:var(--font-display);font-size:16px;font-weight:600;line-height:22px}
.msg-set-row{display:flex;gap:12px;align-items:center;min-height:27px;border-bottom:1px solid var(--line-soft);max-width:620px;font-size:14px}
.msg-set-row:last-child{border-bottom:0}
.msg-set-row>b{flex:none;width:100px}
.msg-set-val{font:inherit;color:var(--ink);background:none;border:0;padding:2px 6px;margin-left:-6px;border-radius:6px;text-align:left;cursor:pointer;min-width:0;overflow-wrap:anywhere}
.msg-set-val:hover{background:var(--surface-2)}
.msg-set-empty{color:var(--ink-3)}
.msg-set-edit{display:flex;gap:8px;align-items:center;flex:1;min-width:0}
.msg-set-edit .msg-field{flex:1;padding:1px 8px}
.msg-set .msg-pb,.msg-set .msg-gb{padding:1px 14px;font-size:13px}
.msg-pop{position:fixed;inset:0;z-index:1000;background:rgba(20,25,35,.45);display:grid;place-items:center;padding:20px}
.msg-pop-card{width:380px;max-width:100%;padding:20px;font-size:14.5px;color:var(--ink);box-shadow:var(--shadow-lg)}
.msg-pop-title{display:block;font-family:var(--font-display);font-size:16px;font-weight:600}
.msg-pop-q{max-width:none;margin:10px 0;border-radius:10px;padding:8px 12px}
.msg-pop-label{display:block;font-size:14px;font-weight:700;margin-bottom:4px}
.msg-pop-card .msg-field{display:block;width:100%;box-sizing:border-box}
.msg-pop-line{margin-top:8px;color:var(--ink-2)}
.msg-pop-row{margin-top:14px}
.msg-pop-error{margin-top:8px;font-size:13.5px;color:var(--danger)}
.msg-pop-wait{display:grid;place-items:center;text-align:center;min-height:150px}
`}</style>;
}

/* `applicant` ({ id, name }): the page shows only that applicant's messages, for anyone who may see them.
   `openPerson`: the person whose emails are open when the page comes up */
function Outbox({ me, flash, applicant, openPerson }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [who, setWho] = useState('');            // who Send test goes to: '' is Everyone, else a person's email
  const [search, setSearch] = useState('');
  const [person, setPerson] = useState(applicant ? 'them' : openPerson || '');   // the person open in the list
  const [picked, setPicked] = useState('');      // the open message's id
  const [kind, setKind] = useState(applicant || openPerson ? 'email' : '');   // the type open under them
  const [onlyQ, setOnlyQ] = useState(false);     // only calls with a question nobody has answered
  const [full, setFull] = useState({});          // long messages read in full, by id
  const [open, setOpen] = useState(false);       // the drawer
  const [gear, setGear] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);  // { channel } while "Are you sure?" is up
  const root = useRef(null), drawer = useRef(null), atPerson = useRef(null);
  useEffect(() => { if (atPerson.current) atPerson.current.scrollIntoView({ block: 'nearest' }); }, [!!data]);
  const [height, setHeight] = useState(560);
  const [compact, setCompact] = useState(false);   // a narrow drawer draws the diagram at a size that stays readable
  const say = (m) => { if (typeof flash === 'function') flash(m); };

  const load = () => (applicant ? pdApi('/api/applicants', { query: { messages: applicant.id } }) : pdApi('/api/outbox')).then(d => { setData(d); setError(''); }).catch(e => setError(e.message || 'Could not load Messages'));
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, []);

  /* the page fills the window below the portal's bar and never scrolls as a whole */
  useEffect(() => {
    const fit = () => {
      if (!root.current) return;
      const main = root.current.closest('.main');
      const pad = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      /* the portal's text size scales this page, so the window's room is measured in the page's own scale */
      const box = root.current.getBoundingClientRect();
      const scale = root.current.offsetWidth ? box.width / root.current.offsetWidth : 1;
      setHeight(Math.max(300, Math.floor((window.innerHeight - box.top) / (scale || 1) - pad)));
      if (drawer.current) setCompact(drawer.current.clientWidth < 520);
    };
    fit();
    window.addEventListener('resize', fit);
    /* anything above the page that arrives or changes height moves the page, so it is fitted again */
    const watch = new ResizeObserver(fit);
    watch.observe(document.body);
    return () => { window.removeEventListener('resize', fit); watch.disconnect(); };
  }, [!!data]);

  const term = search.trim().toLowerCase();
  const people = msgPeople(((data && data.entries) || []).filter(e => !onlyQ || msgOpen(e))).filter(p => !term || p.name.toLowerCase().includes(term) || p.key.includes(term));
  const entries = people.reduce((all, p) => all.concat(p.items), []);
  const inOpen = (people.find(p => p.key === person) || { items: [] }).items.filter(e => e.channel === kind);
  const current = entries.find(e => e.id === picked) || inOpen[0] || entries[0] || null;
  const shown = current && full[current.id] ? full[current.id] : current;
  useEffect(() => {
    if (!current || !current.long || full[current.id]) return;
    pdApi('/api/outbox', { query: { id: current.id } }).then(r => setFull(f => ({ ...f, [r.entry.id]: r.entry }))).catch(e => say(e.message || 'Could not load the message'));
  }, [current && current.id]);
  const changed = (entry) => {
    setFull(f => ({ ...f, [entry.id]: entry }));
    setData(d => ({ ...d, entries: d.entries.map(e => (e.id === entry.id ? { ...e, info: entry.info } : e)) }));
  };

  const title = <h1 style={{ fontSize: 'calc(clamp(22px, 3vw, 28px) * var(--dk, 1))' }}>{applicant ? 'Messages · ' + applicant.name : 'Messages'}</h1>;
  if (error && !data) return <div className="fade-in">{title}<p style={{ color: 'var(--ink-2)', marginTop: 10 }}>{error}</p></div>;
  if (!data) return <div className="fade-in">{title}<p style={{ color: 'var(--ink-3)', marginTop: 10 }}>Loading…</p></div>;

  const st = data.status || {}, admin = !applicant && !!data.status;   // the switches and tests are the administrators'
  const live = st.live || {};
  const staff = data.people || [];
  const setSwitch = (channel, on) => {
    setBusy(true);
    pdApi('/api/outbox', { method: 'POST', body: { action: 'setMode', channel, live: on } })
      .then(r => setData(d => ({ ...d, status: r.status })))
      .catch(e => say(e.message || 'Not saved'))
      .finally(() => setBusy(false));
  };
  const sentOk = (r) => r && ['test', 'sent', 'called', 'posted', 'scheduled'].includes(r.outcome);
  const sendTest = async (channel, list) => {
    setBusy(true); setConfirm(null);
    let ok = 0, reason = '';
    for (const email of list) {
      try {
        const r = await pdApi('/api/outbox', { method: 'POST', body: { action: 'sendTest', channel, email } });
        if (sentOk(r.result)) ok++; else reason = reason || (r.result && r.result.reason) || 'not sent';
      } catch (e) { reason = reason || e.message || 'not sent'; }
    }
    const name = MSG_LABEL[channel];
    say(list.length === 1 ? (ok ? `${name} test sent` : `${name} test not sent: ${reason}`) : `${name} test: ${ok} sent${ok < list.length ? `, ${list.length - ok} not sent` : ''}`);
    setBusy(false);
    load();
  };
  const pressSend = (channel) => (who ? sendTest(channel, [who]) : setConfirm({ channel }));

  return (
    <div className={'fade-in msg' + (applicant ? ' msg-one' : admin ? '' : ' msg-read')} ref={root} style={{ height }}>
      <MsgStyles />
      <div className="msg-head">
        {title}
        {!applicant && <><input className="msg-field msg-search" aria-label="Search" placeholder="Search" value={search} onChange={e => setSearch(e.target.value)} />
        <button type="button" className={'msg-fb' + (onlyQ ? ' on' : '')} aria-pressed={onlyQ} onClick={() => { setOnlyQ(v => !v); setPicked(''); }}><i className="msg-dot" aria-hidden="true" />Questions</button></>}
      </div>

      <div className="card msg-box msg-list">
        <div className="msg-rows">
          {people.map(p => {
            const on = p.key === person;
            return (
              <div key={p.key} className={'msg-p' + (on ? ' on' : '')}>
                <button type="button" className="msg-pr" aria-expanded={on} ref={on ? atPerson : null} onClick={() => { setPerson(on ? '' : p.key); setKind(''); }}>
                  <Icon name="chevron" style={{ width: 14, height: 14, flex: 'none', transform: on ? 'rotate(90deg)' : 'none' }} />
                  <b>{p.name}</b>{p.items.some(msgOpen) && <i className="msg-dot" aria-label="Unanswered question" />}<span className="msg-li-when">{msgListWhen(p.at)}</span>
                </button>
                {on && MSG_CHANNELS.map(([id, label]) => {
                  const items = p.items.filter(e => e.channel === id), down = kind === id;
                  if (!items.length) return null;
                  return (
                    <React.Fragment key={id}>
                      <button type="button" className="msg-kr" aria-expanded={down} onClick={() => setKind(down ? '' : id)}>
                        <Icon name="chevron" style={{ width: 12, height: 12, flex: 'none', transform: down ? 'rotate(90deg)' : 'none' }} />
                        <span>{label}</span>{items.some(msgOpen) && <i className="msg-dot" aria-label="Unanswered question" />}<em>{items.length}</em>
                      </button>
                      {down && items.map(e => (
                        <button type="button" key={e.id} aria-current={!!current && e.id === current.id} className={'msg-mr' + (current && e.id === current.id ? ' on' : '')} onClick={() => setPicked(e.id)}>
                          <span>{msgDetail(e) || label}{msgOpen(e) && <> <i className="msg-dot" aria-label="Unanswered question" /></>}</span><span className="msg-li-when">{msgListWhen(e.at)}</span>
                        </button>
                      ))}
                    </React.Fragment>
                  );
                })}
              </div>
            );
          })}
          {!entries.length && <div className="msg-none">No messages</div>}
        </div>
      </div>

      <MsgReader entry={shown} me={me} myNumber={(data.me || {}).number} onChanged={changed} say={say} />
      {admin && <><button type="button" className="card msg-strip" aria-expanded={open} aria-controls="msg-drawer" onClick={() => setOpen(o => !o)}>
        {MSG_CHANNELS.map(([id, label]) => <span className="msg-si" key={id}><b>{label}</b><i className={'msg-chip ' + (live[id] ? 'msg-chip-live' : 'msg-chip-test')}>{live[id] ? 'Live' : 'Test'}</i></span>)}
        <span className={'msg-chev' + (open ? ' up' : '')} aria-hidden="true"><Icon name="chevron" style={{ width: 16, height: 16 }} /></span>
      </button>
      {open && <div className="msg-back" onClick={() => setOpen(false)} />}
      <div id="msg-drawer" ref={drawer} className={'card msg-drawer' + (open ? ' open' : '')} aria-hidden={!open}>
        <button type="button" className={'msg-gear' + (gear ? ' on' : '')} aria-pressed={gear} aria-label="Settings" tabIndex={open ? 0 : -1} onClick={() => setGear(g => !g)}>
          <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="2.6" /><path d="M10 2.2v2M10 15.8v2M2.2 10h2M15.8 10h2M4.5 4.5l1.4 1.4M14.1 14.1l1.4 1.4M4.5 15.5l1.4-1.4M14.1 5.9l1.4-1.4" /></svg>
        </button>
        {!gear && <MsgPerson people={staff} value={who} onChange={setWho} />}
        <div className="msg-dia-wrap" style={{ visibility: gear ? 'hidden' : 'visible' }}>
          <MsgDiagram compact={compact} live={live} busy={busy || !open || gear} onSwitch={setSwitch} onSend={pressSend} />
        </div>
        {gear && <MsgSettings status={st} say={say} onAsk={() => setAsking(true)} onSaved={(status) => setData(d => ({ ...d, status }))} />}
      </div></>}

      {confirm && ReactDOM.createPortal((
        <div className="msg-pop">
          <div role="dialog" aria-modal="true" aria-labelledby="msg-sure" className="card msg-pop-card">
            <b id="msg-sure" className="msg-pop-title">Are you sure?</b>
            <div className="msg-pop-line">{MSG_LABEL[confirm.channel]} test · {staff.length} {staff.length === 1 ? 'person' : 'people'} · {live[confirm.channel] ? 'Live' : 'Test'}</div>
            <div className="msg-pop-row">
              <button type="button" className="msg-pb" onClick={() => sendTest(confirm.channel, staff.map(p => p.email))}>Send test</button>
              <button type="button" className="msg-gb" onClick={() => setConfirm(null)}>Cancel</button>
            </div>
          </div>
        </div>
      ), document.body)}
      {asking && <OutboxAskAgain say={say} onClose={() => setAsking(false)} />}
    </div>
  );
}

