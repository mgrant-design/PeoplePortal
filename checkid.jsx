/* checkid.jsx — Check ID: the office's half of the I-9. On the first day the hire's manager types in the ID
   the hire showed and signs (api/onboarding, checkId). The boxes come from onboarding-rules.js.
   The new hire's own signature is on the left once they have signed every form. */

/* what was typed stays when the pop-up is closed and opened again. Kept only while the page is open */
const obIdTyped = {};
const OB_EYE = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></svg>;

/* a signature on its line: a name in the signature font, or the line that was drawn */
function ObInk({ sign }) {
  if (sign.d) return <svg className="ink" preserveAspectRatio="xMidYMax" viewBox={sign.b.join(' ')} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label="Signature"><path d={sign.d} /></svg>;
  return <span className="ink sn" role="img" aria-label="Signature">{sign.t}</span>;
}

/* on a touchscreen the signature is drawn with a finger */
function ObPad({ name, onDone }) {
  const [lines, setLines] = useState([]), [no, setNo] = useState(0), now = useRef(null);
  const spot = (e) => { const q = e.currentTarget.getBoundingClientRect(); return [Math.round((e.clientX - q.left) * 10) / 10, Math.round((e.clientY - q.top) * 10) / 10]; };
  const d = lines.map(l => (l.length < 3 ? 'M' + l[0] + 'L' + (l[1] || [l[0][0] + .1, l[0][1]])
    : 'M' + l[0] + l.slice(1, -1).map((q, i) => 'Q' + q + ' ' + [(q[0] + l[i + 2][0]) / 2, (q[1] + l[i + 2][1]) / 2].map(z => Math.round(z * 10) / 10)).join('') + 'L' + l[l.length - 1])).join('');
  const down = (e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); now.current = [spot(e)]; setLines(x => [...x, now.current]); };
  const move = (e) => {
    const l = now.current; if (!l) return;
    const q = spot(e), p = l[l.length - 1];
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 1.5) { now.current = [...l, q]; setLines(x => [...x.slice(0, -1), now.current]); }
  };
  const save = () => {
    const pts = lines.flat(), len = lines.reduce((t, l) => t + l.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - l[i][0], q[1] - l[i][1]), 0), 0);
    if (len < 80) return setNo(n => n + 1);
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), x = Math.min(...xs) - 4, y = Math.min(...ys) - 4;
    onDone({ d, b: [x, y, Math.max(...xs) - x + 4, Math.max(...ys) - y + 4].map(Math.round) });
  };
  return (
    <div className="ob-draw">
      <b>{name}</b>
      <div className="ob-pad" onPointerDown={down} onPointerMove={move} onPointerUp={() => { now.current = null; }} onPointerCancel={() => { now.current = null; }}>
        <svg fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg><i key={no} className={no ? 'no' : ''} />
      </div>
      <div className="ob-padb"><AtsBtn onClick={() => onDone(null)}>Back</AtsBtn><span /><AtsBtn onClick={() => setLines([])}>Clear</AtsBtn><AtsBtn main onClick={save}>Save</AtsBtn></div>
    </div>
  );
}

function ObCheckId({ run, me, onClose, onSaved, flash }) {
  const R = window.PD_ONBOARDING, today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const [info, setInfo] = useState(null);           // { hire, paper, check }
  const [v, setV] = useState(obIdTyped[run.id] || { fd: run.start || '' });
  const [need, setNeed] = useState({ keys: [], n: 0 });
  const [drawing, setDrawing] = useState(false), [eye, setEye] = useState(false), [busy, setBusy] = useState(false);
  const name = [me.first, me.last].filter(Boolean).join(' ') || me.name, box = useRef(null);
  const failed = (what) => (e) => { setBusy(false); flash && flash(what + ' (' + ((e && e.message) || 'error') + ')'); };
  const read = () => pdApi('/api/onboarding?id=' + encodeURIComponent(run.id) + '&file=check').then(r => { setInfo(r); if (r.check) setV(r.check.values); });
  useEffect(() => { read().catch(failed('Couldn’t open it')); }, []);
  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);
  const done = !!(info && info.check), boxes = R.idBoxes(v.idd);
  const set = (k, x) => setV(was => { const next = { ...was, [k]: x }; obIdTyped[run.id] = next; return next; });
  const send = (sign) => {
    setBusy(true);
    pdApi('/api/onboarding', { method: 'POST', body: { action: 'checkId', id: run.id, values: v, sign } })
      .then(res => { if (sign) delete obIdTyped[run.id]; else { const { js, ...rest } = v; obIdTyped[run.id] = rest; setV(rest); } setInfo(i => ({ ...i, check: sign ? { sign, values: v } : null })); setBusy(false); onSaved(res.run); })
      .catch(failed('Couldn’t save'));
  };
  /* what is still missing shows itself: an empty box, or the new hire's empty line */
  const press = (e) => {
    if (busy || !info) return;
    const keys = R.idLacks(v, today).concat(info.hire || info.paper ? [] : ['hire']);
    if (keys.length) { setNeed(x => ({ keys, n: x.n + 1 })); const el = box.current && box.current.querySelector('[name="' + keys[0] + '"]'); if (el) el.focus(); return; }
    if (/touch|pen/.test(e.nativeEvent.pointerType || '')) setDrawing(true); else send({ t: name });
  };
  const cls = (k) => 'ats-fld' + (need.keys.includes(k) && need.n ? ' nd' + need.n % 2 : '');
  const field = ([k, label, w, kind]) => {
    const p = { name: k, className: cls(k), value: v[k] || '', onChange: (e) => set(k, e.target.value), autoComplete: 'off' };
    const span = { gridColumn: 'span ' + w };
    if (kind === 'state') return <label key={k} style={span}><span>{label}</span><select {...p} disabled={done}><option value="" />{Object.keys(OB_STATES).map(s => <option key={s}>{s}</option>)}</select></label>;
    if (kind === 'ssn') return (
      <label key={k} style={span} className="ob-ssn"><span>{label}</span>
        <input {...p} type={eye || done ? 'text' : 'password'} inputMode="numeric" readOnly={done} maxLength={11} onChange={e => { const n = e.target.value.replace(/\D/g, '').slice(0, 9); set(k, [n.slice(0, 3), n.slice(3, 5), n.slice(5)].filter(Boolean).join('-')); }} />
        {!done && <button type="button" aria-label="Show Number" onPointerDown={() => setEye(true)} onPointerUp={() => setEye(false)} onPointerLeave={() => setEye(false)} onClick={e => e.preventDefault()}>{OB_EYE}</button>}
      </label>
    );
    return <label key={k} style={span}><span>{label}</span><input {...p} type={kind === 'text' ? 'text' : 'date'} readOnly={done} maxLength={60} /></label>;
  };
  return (
    <AtsPop title="Check ID" a={{ name: run.name }} size="small" onClose={onClose}>
      {drawing ? <ObPad name={name} onDone={sign => { setDrawing(false); if (sign) send(sign); }} /> : (
        <div className="ats-fm ob-id" ref={box}>
          <label style={{ gridColumn: 'span 6' }}><span>ID Shown</span>
            <select name="idd" className={cls('idd')} value={v.idd || ''} disabled={done} onChange={e => set('idd', e.target.value)}><option value="" />{R.IDS.map(x => <option key={x}>{x}</option>)}</select></label>
          {boxes.map(field)}
          <div className="ob-sig"><span>New Hire’s Signature</span>
            <div key={need.keys.includes('hire') ? need.n : 0} className={'ob-line' + (need.keys.includes('hire') ? ' no' : '')}>{info && (info.hire ? <ObInk sign={info.hire} /> : info.paper ? <em>Signed on Paper</em> : null)}</div></div>
          <div className="ob-sig"><span>Your Signature</span>
            <div className="ob-line">{done ? <button type="button" className="ss" aria-label="Remove Signature" onClick={() => !busy && send(null)}><ObInk sign={info.check.sign} /></button> : <button type="button" className="btn ats-sm btn-primary" onClick={press}>Sign</button>}</div></div>
        </div>
      )}
    </AtsPop>
  );
}
Object.assign(window, { ObCheckId });
