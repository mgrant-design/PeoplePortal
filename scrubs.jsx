/* scrubs.jsx — Uniforms: employees order within their allowance; every order goes to the
   uniform approvers; any one of them approves or denies it, downloads the approved ones and marks them
   sent once the order has gone to the vendor, and sets the prices. Uniform admins and
   administrators can look through every group's uniforms. Orders are approval requests (/api/approvals,
   kind "uniform"); the server works out what is free. */

const _ssel = { padding: '7px 9px', borderRadius: 'var(--r-sm)', fontSize: 12.5, border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', appearance: 'auto', fontFamily: 'var(--font-body)' };

function ColorSwatch({ c, active, onClick }) {
  const col = PD_UNIFORMS.COLORS[c];
  return <button onClick={onClick} title={col.name} style={{ width: 22, height: 22, borderRadius: '50%', background: col.hex, border: active ? '2px solid var(--accent-strong)' : '1.5px solid var(--line)', outline: active ? '2px solid var(--accent-soft)' : 'none', cursor: 'pointer', flex: 'none', padding: 0 }} />;
}

const shirtOn = (c) => (PD_UNIFORMS.COLORS[c].light ? '#23262b' : '#fff');   // the picture's color on that background

/* the saved uniform choices: who orders what, and the prices */
const uniformSetting = () => (window.HR && window.HR.uniforms) || {};
const wearers = (p) => Object.values(PD_UNIFORMS.GROUPS).filter(g => g.cats.includes(p.cat)).map(g => g.name).join(', ');
const dayText = (iso) => fmtDay(Date.parse(iso + 'T12:00:00'));

function ProductCard({ p, me, el, onAdd }) {
  const U = PD_UNIFORMS;
  const [fit, setFit] = useState('Women');
  const [size, setSize] = useState('M');
  const [color, setColor] = useState('black');
  const [sleeve, setSleeve] = useState(U.SLEEVES[0]);
  const [stitch, setStitch] = useState(() => U.startStitch(p, me));
  const [added, setAdded] = useState(false);
  const price = U.priceFor(p, fit, uniformSetting());
  const blocked = U.blockedBy(p, el) || (price === null && !p.allowanceOnly ? 'price' : '');
  const blockedText = { off: 'Ordering is off', group: `${wearers(p)} only`, ninety: `From ${dayText(el.ninetyDate)}`, noType: 'No allowance', used: 'Allowance used', price: 'No price yet' }[blocked];
  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      <div style={{ aspectRatio: '2', background: PD_UNIFORMS.COLORS[color].hex, display: 'grid', placeItems: 'center', borderBottom: '1px solid var(--line-soft)' }}>
        <Icon name="shirt" style={{ width: 34, height: 34, color: shirtOn(color) }} />
      </div>
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
          <span style={{ fontWeight: 600, fontSize: 13.5, lineHeight: 1.2 }}>{U.nameOf(p, fit)}</span>
          <span className="badge" style={{ background: 'var(--surface-2)', color: 'var(--ink-3)', fontSize: 10 }}>{U.CAT_LABEL[p.cat]}</span>
        </div>
        <div className="mono" style={{ fontWeight: 700, fontSize: 14, marginTop: -2 }}>{p.allowanceOnly ? <>Free <span style={{ fontWeight: 400, fontSize: 11, color: 'var(--ink-3)' }}>· within the allowance</span></> : price === null ? 'No price yet' : <>{money(price)} <span style={{ fontWeight: 400, fontSize: 11, color: 'var(--ink-3)' }}>· {fit}</span></>}</div>
        <div style={{ fontSize: 11.5, color: 'var(--ink-3)', lineHeight: 1.4, minHeight: 30 }}>{p.desc}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {U.colorsOf(p).map(c => <ColorSwatch key={c} c={c} active={c === color} onClick={() => setColor(c)} />)}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <select value={fit} onChange={e => setFit(e.target.value)} style={{ ..._ssel, flex: 1 }}>{U.FITS.map(f => <option key={f}>{f}</option>)}</select>
          <select value={size} onChange={e => setSize(e.target.value)} style={{ ..._ssel, flex: 1 }}>{U.SIZES.map(s => <option key={s}>{s}</option>)}</select>
        </div>
        {p.sleeves && <select value={sleeve} aria-label="Sleeve" onChange={e => setSleeve(e.target.value)} style={{ ..._ssel, width: '100%' }}>{U.SLEEVES.map(s => <option key={s}>{s}</option>)}</select>}
        {!p.allowanceOnly && <LogoAndName value={stitch} onChange={setStitch} />}
        <button disabled={!!blocked} className={added ? 'btn btn-ghost' : 'btn btn-primary'} style={{ width: '100%', justifyContent: 'center', padding: '8px', fontSize: 12.5, marginTop: 'auto' }}
          onClick={() => { onAdd(p, { fit, size, color, ...(p.sleeves ? { sleeve } : {}), ...stitch }); setAdded(true); setTimeout(() => setAdded(false), 1100); }}>
          {blocked ? blockedText : added ? <><Icon name="check" style={{ width: 14, height: 14 }} /> Added to cart</> : <><Icon name="plus" style={{ width: 14, height: 14 }} /> Add to cart</>}
        </button>
      </div>
    </div>
  );
}

/* what this person may order, and what is still free this year */
function EligibilityPanel({ me, el, isAdmin }) {
  const U = PD_UNIFORMS;
  const g = U.GROUPS[el.role];
  const box = (tone, children) => <div style={{ borderRadius: 'var(--r-md)', background: tone, padding: '12px 14px', fontSize: 13, color: 'var(--ink-2)' }}>{children}</div>;
  return (
    <div className="card" style={{ padding: 'var(--pad)', marginBottom: 'var(--gap)' }}>
      <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 12 }}>{me.name}{' · ' + U.GROUPS[el.role].name}{el.type ? ' · ' + el.type : ''}</div>
      {el.reason === 'off' ? box('var(--surface-2)', isAdmin ? <>Uniform ordering is turned off for you. Turn it on in the Order uniforms column of the <b>Permissions</b> page.</> : 'Uniform ordering is turned off for you. An administrator can turn it on.')
        : el.reason === 'ninety' ? box('var(--warn-soft)', <>You can order from your 90th day, <b>{dayText(el.ninetyDate)}</b>.</>)
        : el.reason === 'noType' ? box('var(--warn-soft)', 'No free allowance: your record has no full-time or part-time status.')
        : g.allowance && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 13 }}>
            <span style={{ color: 'var(--ink-3)' }}>{g.once ? 'Free, one time' : 'Free this year'}</span>
            {g.cats.filter(c => el.caps[c] > 0).map(c => <span key={c} className="badge" style={{ background: el.remaining[c] > 0 ? 'var(--accent-soft)' : 'var(--surface-2)', color: el.remaining[c] > 0 ? 'var(--accent-strong)' : 'var(--ink-3)', fontSize: 11 }}>{U.CAT_LABEL[c]}s {el.remaining[c]}</span>)}
          </div>
        )}
      {el.role !== 'clinical' && el.canOrder && <div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: g.allowance ? 10 : 0 }}>You can buy the full-zip jacket{el.waiting ? <> from your 90th day, <b>{dayText(el.ninetyDate)}</b>,</> : ''} by payroll deduction.</div>}
    </div>
  );
}

/* one item's brand logo and the name sewn on; either can be left off */
function LogoAndName({ value, onChange }) {
  const U = PD_UNIFORMS;
  const fld = { ..._ssel, width: '100%' };
  const cap = { fontSize: 11, color: 'var(--ink-3)', marginBottom: 3 };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,150px),1fr))', gap: 6 }}>
      <label style={{ display: 'block' }}>
        <div style={cap}>Logo</div>
        <select value={value.logo} onChange={e => onChange({ ...value, logo: e.target.value })} style={fld}>
          <option value="">No logo</option>
          {Object.values(U.LOGOS).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </label>
      <label style={{ display: 'block' }}>
        <div style={cap}>Embroidered name</div>
        <input value={value.embroideredName} maxLength={60} placeholder="No name" onChange={e => onChange({ ...value, embroideredName: e.target.value })} style={fld} />
      </label>
    </div>
  );
}

/* browse: a uniform admin or administrator sees every group's uniforms; they still order only their own */
function UniformStore({ me, el, onAdd, browse }) {
  const U = PD_UNIFORMS;
  const [group, setGroup] = useState(browse ? 'all' : el.role);
  const avail = U.PRODUCTS.filter(p => group === 'all' || U.GROUPS[group].cats.includes(p.cat));
  const [cat, setCat] = useState('all');
  const list = avail.filter(p => cat === 'all' || p.cat === cat);
  const cats = [{ id: 'all', label: 'All' }, ...U.CATS.filter(c => avail.some(p => p.cat === c)).map(c => ({ id: c, label: U.CAT_LABEL[c] + 's' }))];
  if (!el.canOrder && !browse) return null;
  return (
    <div>
      {avail.some(p => p.cat === 'top') && <p style={{ color: 'var(--ink-2)', fontSize: 13.5, marginBottom: 12 }}>Color schedule guideline: <b>Mon/Wed/Fri black</b>, <b>Tues/Thurs/Sat blue</b> · Lab: black or blue.</p>}
      {browse && <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 12 }}>
        <span style={{ color: 'var(--ink-3)' }}>Uniforms for</span>
        <select value={group} onChange={e => { setGroup(e.target.value); setCat('all'); }} style={_ssel}>
          <option value="all">Everyone</option>
          {Object.values(U.GROUPS).map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </label>}
      {cats.length > 2 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 'var(--gap)' }}>
        {cats.map(c => <button key={c.id} onClick={() => setCat(c.id)} className={cat === c.id ? 'btn btn-primary' : 'btn btn-ghost'} style={{ fontSize: 12.5, padding: '7px 14px' }}>{c.label}</button>)}
      </div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(210px,1fr))', gap: 'var(--gap)' }}>
        {list.map(p => <ProductCard key={p.id} p={p} me={me} el={el} onAdd={onAdd} />)}
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginTop: 14, lineHeight: 1.5 }}>Prices vary by Women’s / Men’s fit. <b>XXL and larger sizes may carry an additional charge</b> — please inquire with HR about cost. Embroidery is included free.</div>
    </div>
  );
}

function UniformCart({ me, cart, setCart, el, prior, onSubmit, busy, err }) {
  const U = PD_UNIFORMS;
  const [pay, setPay] = useState('payroll');
  let preview = null, problem = '';
  try { preview = U.buildOrder(me, { items: cart, payMethod: pay }, prior, Date.now(), uniformSetting()); } catch (e) { problem = e.message; }
  const setQty = (i, d) => setCart(c => c.map((it, j) => j === i ? { ...it, qty: Math.max(1, it.qty + d) } : it));
  const restitch = (i, v) => setCart(c => c.map((it, j) => j === i ? { ...it, ...v } : it));
  const remove = (i) => setCart(c => c.filter((_, j) => j !== i));
  if (!cart.length) return <div className="card" style={{ padding: 48, textAlign: 'center', color: 'var(--ink-3)' }}><Icon name="bag" style={{ width: 28, height: 28, margin: '0 auto 10px', display: 'block' }} />Your cart is empty.</div>;
  const items = preview ? preview.items : [];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)', gap: 'var(--gap)', alignItems: 'start' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {cart.map((it, i) => {
          const a = items[i] || {};
          const p = U.PRODUCTS.find(x => x.id === it.productId);
          return (
            <div key={i} className="card" style={{ padding: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ width: 44, height: 44, borderRadius: 'var(--r-md)', flex: 'none', display: 'grid', placeItems: 'center', background: U.COLORS[it.color].hex, border: '1px solid var(--line)' }}><Icon name="shirt" style={{ width: 22, height: 22, color: shirtOn(it.color) }} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>{U.nameOf(p, it.fit)}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>{U.CAT_LABEL[p.cat]} · {it.fit} · {it.size} · {colorName(it.color)}{it.sleeve ? ' · ' + it.sleeve : ''} · {p.allowanceOnly ? 'Free' : money(U.priceFor(p, it.fit, uniformSetting()))}</div>
                <div style={{ marginTop: 5, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {a.companyQty > 0 && <span className="badge badge-ok" style={{ fontSize: 10.5 }}>{a.companyQty} free</span>}
                  {a.employeeQty > 0 && <span className="badge badge-warn" style={{ fontSize: 10.5 }}>{a.employeeQty} you pay</span>}
                </div>
                {!p.allowanceOnly && <div style={{ marginTop: 8 }}><LogoAndName value={{ logo: it.logo, embroideredName: it.embroideredName }} onChange={v => restitch(i, v)} /></div>}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 'none' }}>
                <button className="btn btn-quiet" style={{ padding: 5 }} onClick={() => setQty(i, -1)}>–</button>
                <span className="mono" style={{ minWidth: 18, textAlign: 'center', fontSize: 13 }}>{it.qty}</span>
                <button className="btn btn-quiet" style={{ padding: 5 }} onClick={() => setQty(i, 1)}>+</button>
                <button className="btn btn-quiet" style={{ padding: 5, color: 'var(--accent-strong)' }} onClick={() => remove(i)} title="Remove">×</button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="card" style={{ padding: 'var(--pad)', position: 'sticky', top: 14 }}>
        <h3 style={{ fontSize: 15.5, marginBottom: 12 }}>Review & submit</h3>
        {preview && preview.employeeTotal > 0 && el.role === 'clinical' && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 6 }}>Your part is paid by</div>
            <div style={{ display: 'flex', gap: 7 }}>
              {[['payroll', 'Payroll deduction'], ['card', 'Card']].map(([v, t]) => (
                <label key={v} style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, padding: '9px 11px', border: '1.5px solid', borderColor: pay === v ? 'var(--accent)' : 'var(--line)', borderRadius: 'var(--r-md)', cursor: 'pointer', background: pay === v ? 'var(--accent-softer)' : 'transparent', fontSize: 13, fontWeight: 600 }}>
                  <input type="radio" name="uniformpay" checked={pay === v} onChange={() => setPay(v)} style={{ accentColor: 'var(--accent)' }} /> {t}
                </label>
              ))}
            </div>
          </div>
        )}
        <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <span style={{ fontSize: 13 }}>You pay</span>
          <span style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 22 }}>{money(preview ? preview.employeeTotal : 0)}</span>
        </div>
        {(problem || err) && <div style={{ fontSize: 12.5, color: 'var(--danger)', marginTop: 10 }}>{problem || err}</div>}
        <button className="btn btn-primary btn-lg" disabled={busy || !preview} style={{ width: '100%', justifyContent: 'center', marginTop: 14 }} onClick={() => onSubmit({ items: cart, payMethod: pay })}><Icon name="check" /> Submit order</button>
      </div>
    </div>
  );
}

const ORDER_STATUS = { pending: ['badge-warn', 'Waiting for approval'], approved: ['badge-prog', 'Approved'], denied: ['badge-lock', 'Denied'] };
function OrderCard({ o, children }) {
  const U = PD_UNIFORMS;
  const p = o.payload || {};
  const [st, label] = o.sent ? ['badge-ok', 'Sent'] : (ORDER_STATUS[o.status] || ['badge-todo', o.status]);
  return (
    <div className="card" style={{ padding: 'var(--pad)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, fontSize: 14.5 }}>{o.submittedName}</span>
            <span className={'badge ' + st}>{label}</span>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 2 }}>{p.jobTitle} · {p.office} · ordered {fmtDay(Date.parse(o.createdAt))}{o.sentAt ? ` · sent ${fmtDay(Date.parse(o.sentAt))}` : ''}</div>
        </div>
        {p.employeeTotal > 0 && <div style={{ textAlign: 'right' }}><div className="mono" style={{ fontSize: 11, color: 'var(--ink-3)' }}>{p.payMethod === 'card' ? 'card' : 'payroll deduction'}</div><div style={{ fontWeight: 700 }}>{money(p.employeeTotal)}</div></div>}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
        {(p.items || []).map((it, i) => { const s = U.stitchOf(it, p); return (
          <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '5px 9px', borderRadius: 99, border: '1px solid var(--line)', background: 'var(--surface-2)' }}>
            <span style={{ width: 11, height: 11, borderRadius: '50%', border: '1px solid var(--line)', background: (U.COLORS[it.color] || U.COLORS.black).hex, flex: 'none' }} />
            {it.qty}× {it.name} <span style={{ color: 'var(--ink-3)' }}>({it.fit} {it.size}) · {colorName(it.color)}{it.sleeve ? ' · ' + it.sleeve : ''} · {s.logo || 'No logo'} · {s.embroideredName ? `“${s.embroideredName}”` : 'No name'}</span>
          </span>
        ); })}
      </div>
      {children && <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center' }}>{children}</div>}
    </div>
  );
}
function EmptyState({ msg }) { return <div className="card" style={{ padding: 44, textAlign: 'center', color: 'var(--ink-3)' }}><Icon name="box" style={{ width: 26, height: 26, margin: '0 auto 10px', display: 'block' }} />{msg}</div>; }
function SentSwitch({ on, onChange, disabled }) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, cursor: disabled ? 'default' : 'pointer' }}>
      <input type="checkbox" checked={on} disabled={disabled} onChange={e => onChange(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} /> Sent
    </label>
  );
}

/* what each item costs, for uniform admins and administrators; a price left blank goes back to the standard one */
function UniformPrices({ flash }) {
  const U = PD_UNIFORMS;
  const shown = () => { const s = U.cleanSetting(uniformSetting()); return Object.fromEntries(U.PRODUCTS.map(p => [p.id, Object.fromEntries(U.FITS.map(f => { const n = U.priceFor(p, f, s); return [f, n ? n.toFixed(2) : '']; }))])); };
  const [value, setValue] = useState(shown);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const dirty = JSON.stringify(value) !== JSON.stringify(shown());
  const save = async () => {
    setBusy(true); setErr('');
    try { await saveUniformPrices(U.cleanPrices(value)); setValue(shown()); if (flash) flash('Prices saved.'); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const grid = { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 96px 96px', gap: 12, alignItems: 'center', padding: '11px var(--pad)' };
  return (
    <div style={{ maxWidth: 680 }}>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ ...grid, background: 'var(--surface-2)', fontSize: 12, fontWeight: 700, color: 'var(--ink-3)' }}><span>Item</span>{U.FITS.map(f => <span key={f}>{f}</span>)}</div>
        {U.PRODUCTS.map(p => (
          <div key={p.id} style={{ ...grid, borderTop: '1px solid var(--line-soft)' }}>
            <div><div style={{ fontWeight: 600, fontSize: 13.5 }}>{p.name}</div><div style={{ fontSize: 12, color: 'var(--ink-3)' }}>{wearers(p)}{p.allowanceOnly ? ' · free to staff, price optional' : ''}</div></div>
            {U.FITS.map(f => <input key={f} value={value[p.id][f]} inputMode="decimal" aria-label={`${p.name}, ${f}`} placeholder="0.00" disabled={busy} onChange={e => setValue(v => ({ ...v, [p.id]: { ...v[p.id], [f]: e.target.value } }))} style={{ ..._ssel, width: '100%' }} />)}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 12, marginTop: 14, flexWrap: 'wrap' }}>
        <span style={{ flex: 1, fontSize: 12.5, color: err ? 'var(--danger)' : 'var(--ink-3)' }}>{err || 'New prices apply to orders placed from now on.'}</span>
        <button className="btn btn-primary" disabled={busy || !dirty} onClick={save}>Save prices</button>
      </div>
    </div>
  );
}

/* ---- main ---- */
function Scrubs({ me, access, flash }) {
  const U = PD_UNIFORMS;
  const myEmail = (me.workEmail || '').toLowerCase();
  const decides = U.approversOf(window.HR && window.HR.approvers).includes(myEmail);
  const isApprover = decides || access.flags.isAdmin;   // administrators see every order; only an approver decides
  const [tab, setTab] = useState('store');
  const [cart, setCart] = useState([]);
  const [mine, setMine] = useState([]);
  const [all, setAll] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = () => Promise.all([
    fetchApprovals().then(a => setMine((a.mine || []).filter(r => r.kind === 'uniform'))),
    isApprover ? pdApi('/api/approvals', { query: { kind: 'uniform' } }).then(d => setAll(d.orders || [])) : null,
  ]).catch(e => setErr('Couldn’t load orders: ' + e.message));
  useEffect(() => { load(); const h = () => load(); window.addEventListener('pd-approvals-changed', h); return () => window.removeEventListener('pd-approvals-changed', h); }, []);

  const prior = mine.map(r => ({ status: r.status, createdAt: r.createdAt, items: (r.payload || {}).items || [] }));
  const el = U.eligibility(me, prior, Date.now(), uniformSetting(), access.caps.uniforms);
  const run = (p, okText) => { setBusy(true); setErr(''); return p.then(() => { if (okText && flash) flash(okText); return load(); }).catch(e => { setErr(e.message); throw e; }).finally(() => setBusy(false)); };

  const addToCart = (p, pick) => setCart(c => {
    const i = c.findIndex(x => x.productId === p.id && Object.keys(pick).every(k => x[k] === pick[k]));
    return i >= 0 ? c.map((x, j) => j === i ? { ...x, qty: x.qty + 1 } : x) : [...c, { productId: p.id, ...pick, qty: 1 }];
  });
  const submit = (order) => run(submitApproval('uniform', order), 'Order submitted.').then(() => { setCart([]); setTab('myorders'); }).catch(() => {});
  const decide = (o, decision) => run(decideApproval(o.id, decision), decision === 'approve' ? 'Order approved.' : 'Order denied.').catch(() => {});
  const markSent = (ids, sent) => run(pdApi('/api/approvals', { method: 'POST', body: { action: 'markSent', ids, sent } })).catch(() => {});

  const pending = all.filter(o => o.status === 'pending');
  const toSend = all.filter(o => o.status === 'approved' && !o.sent);
  const sent = all.filter(o => o.status === 'approved' && o.sent);
  const cartCount = cart.reduce((s, it) => s + it.qty, 0);
  const TABS = [
    { id: 'store', label: 'Shop', icon: 'grid' },
    { id: 'cart', label: 'Cart', icon: 'bag', count: cartCount },
    { id: 'myorders', label: 'My orders', icon: 'doc' },
    ...(isApprover ? [
      { id: 'approve', label: 'Pending approval', icon: 'check', count: pending.length },
      { id: 'tosend', label: 'Approved · to send', icon: 'box', count: toSend.length },
      { id: 'sent', label: 'Sent', icon: 'truck' },
      { id: 'prices', label: 'Prices', icon: 'pen' },
    ] : []),
  ];
  const list = (l, msg, actions) => l.length ? <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>{l.map(o => <OrderCard key={o.id} o={o}>{actions && actions(o)}</OrderCard>)}</div> : <EmptyState msg={msg} />;

  const content = () => {
    switch (tab) {
      case 'store': return <><EligibilityPanel me={me} el={el} isAdmin={access.flags.isAdmin} /><UniformStore me={me} el={el} onAdd={addToCart} browse={isApprover} /></>;
      case 'cart': return <><EligibilityPanel me={me} el={el} isAdmin={access.flags.isAdmin} /><UniformCart me={me} cart={cart} setCart={setCart} el={el} prior={prior} onSubmit={submit} busy={busy} err={err} /></>;
      case 'myorders': return list(mine.map(r => ({ ...r, submittedName: r.submittedName })), 'You haven’t ordered uniforms yet.');
      case 'approve': return list(pending, 'No orders waiting for approval.', o => decides && <><button className="btn btn-ghost" disabled={busy} onClick={() => decide(o, 'deny')}>Deny</button><button className="btn btn-primary" disabled={busy} onClick={() => decide(o, 'approve')}><Icon name="check" /> Approve</button></>);
      case 'tosend': return (
        <div>
          <div className="card" style={{ padding: '12px 16px', marginBottom: 'var(--gap)', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13.5, flex: 1 }}><b>{toSend.length}</b> approved order{toSend.length === 1 ? '' : 's'} to send</span>
            <button className="btn btn-ghost" style={{ fontSize: 12.5 }} disabled={!toSend.length} onClick={() => downloadOrders(toSend)}><Icon name="upload" /> Download</button>
            <button className="btn btn-primary" style={{ fontSize: 12.5 }} disabled={busy || !toSend.length} onClick={() => markSent(toSend.map(o => o.id), true)}><Icon name="check" /> Mark all sent</button>
          </div>
          {list(toSend, 'No approved orders to send.', o => <SentSwitch on={false} disabled={busy} onChange={v => markSent([o.id], v)} />)}
        </div>
      );
      case 'sent': return list(sent, 'No orders marked sent yet.', o => <SentSwitch on={true} disabled={busy} onChange={v => markSent([o.id], v)} />);
      case 'prices': return <UniformPrices flash={flash} />;
      default: return null;
    }
  };

  return (
    <div className="fade-in">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 16 }}>
        <h1 style={{ fontSize: 'clamp(22px,3vw,28px)' }}>Uniforms</h1>
      </div>
      <div style={{ display: 'flex', gap: 4, marginBottom: 'var(--gap)', borderBottom: '1px solid var(--line)', flexWrap: 'wrap' }}>
        {TABS.map(tb => (
          <button key={tb.id} onClick={() => setTab(tb.id)} style={{ border: 'none', background: 'none', padding: '10px 14px', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 7,
            color: tab === tb.id ? 'var(--accent-strong)' : 'var(--ink-3)', borderBottom: `2px solid ${tab === tb.id ? 'var(--accent)' : 'transparent'}`, marginBottom: -1 }}>
            <Icon name={tb.icon} style={{ width: 15, height: 15 }} /> {tb.label}
            {tb.count > 0 && <span className="badge" style={{ background: 'var(--accent)', color: '#fff', fontSize: 10.5, padding: '1px 7px' }}>{tb.count}</span>}
          </button>
        ))}
      </div>
      {err && tab !== 'cart' && <div style={{ fontSize: 13, color: 'var(--danger)', marginBottom: 12 }}>{err}</div>}
      {content()}
    </div>
  );
}

Object.assign(window, { Scrubs });
