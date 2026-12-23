/* profile.jsx — the signed-in user's own profile, with photo upload/display. */

/* a picked image, scaled so its longer side is at most 320 px, as a JPEG data URL */
function shrinkPhoto(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error('That file could not be read'));
    r.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('That file is not an image'));
      img.onload = () => {
        const k = Math.min(1, 320 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);   // JPEG has no transparency; see-through areas become white, not black
        g.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}

function PhotoUploader({ emp, size = 96 }) {
  const ref = useRef(null);
  const photo = usePhoto(emp);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const onPick = (file) => {
    if (!file) return;
    setBusy(true); setErr('');
    shrinkPhoto(file).then(url => window.PD_PHOTOS.upload(emp.id, url))
      .catch(e => setErr('Your photo wasn’t saved (' + ((e && e.message) || 'error') + ')'))
      .finally(() => setBusy(false));
  };
  return (
    <div style={{ flex: 'none' }}>
    <div style={{ position: 'relative', width: size, height: size, opacity: busy ? 0.6 : 1 }}>
      <input ref={ref} type="file" accept="image/*" style={{ display: 'none' }} onChange={e => { onPick(e.target.files[0]); e.target.value = ''; }} />
      {photo
        ? <img src={photo} alt={emp.name} style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover' }} />
        : <div className="avatar" style={{ width: size, height: size, fontSize: size * 0.34, background: 'linear-gradient(150deg, var(--teal), var(--accent))' }}>{emp.name.split(' ').map(w => w[0]).slice(0, 2).join('')}</div>}
      <button onClick={() => ref.current && ref.current.click()} disabled={busy} title="Change photo"
        style={{ position: 'absolute', bottom: 0, right: 0, width: 30, height: 30, borderRadius: '50%', border: '2.5px solid var(--surface)', background: 'var(--accent)', color: '#fff', display: 'grid', placeItems: 'center', cursor: 'pointer', boxShadow: 'var(--shadow-sm)' }}>
        <Icon name={photo ? 'pen' : 'plus'} style={{ width: 15, height: 15 }} />
      </button>
    </div>
    {err && <div style={{ fontSize: 11.5, color: 'var(--warn)', marginTop: 6, maxWidth: 180 }}>{err}</div>}
    </div>
  );
}

function Field2({ k, v }) {
  return <div><div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', fontWeight: 700 }}>{k}</div><div style={{ fontSize: 14, fontWeight: 600, marginTop: 3 }}>{v || '—'}</div></div>;
}

/* A person's Google Calendar booking page, for people who work with applicants: their screening
   emails get a button to choose a time from it. `also`: who else is in those interviews. */
function BookingCard({ emp }) {
  const [link, setLink] = useState(''), [also, setAlso] = useState([]), [say, setSay] = useState(''), [bad, setBad] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { pdApi('/api/settings', { query: { booking: 1 } }).then(r => { if (r.booking) { setLink(r.booking.link); setAlso(r.booking.also); } }).catch(() => {}); }, []);
  const people = (window.EMPLOYEES || []).filter(e => e.status === 'Active' && e.workEmail && e.id !== emp.id).sort((a, b) => a.name.localeCompare(b.name));
  const mail = (e) => String(e.workEmail).toLowerCase();
  const save = () => {
    if (busy) return;
    setBusy(true); setBad(false); setSay('Saving');
    pdApi('/api/settings', { method: 'POST', query: { booking: 1 }, body: { link, also } })
      .then(r => { setLink(r.booking.link); setAlso(r.booking.also); setSay('Saved'); }).catch(e => { setBad(true); setSay((e && e.message) || 'Not saved'); }).finally(() => setBusy(false));
  };
  const cap = { fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', fontWeight: 700, marginBottom: 5 };
  const box = { width: '100%', borderRadius: 'var(--r-md)', border: '1.5px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', fontSize: 14, fontFamily: 'var(--font-body)' };
  return (
    <div className="card" style={{ padding: 'var(--pad)' }}>
      <h3 style={{ fontSize: 15, marginBottom: 16 }}>Interview Booking</h3>
      <label style={{ display: 'block', marginBottom: 14 }}><div style={cap}>Google Booking Page Link</div>
        <input value={link} onChange={e => { setLink(e.target.value); setSay(''); }} style={{ ...box, padding: '9px 11px', outline: 'none' }} /></label>
      <div style={cap}>Also Invite</div>
      <div style={{ ...box, height: 132, overflowY: 'auto', padding: 4 }}>{people.map(p => (
        <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '6px 8px', cursor: 'pointer' }}>
          <input type="checkbox" checked={also.includes(mail(p))} onChange={e => { const on = e.target.checked; setSay(''); setAlso(l => on ? [...l, mail(p)] : l.filter(x => x !== mail(p))); }} style={{ margin: 0, flex: 'none' }} />{p.name}
        </label>
      ))}</div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 14 }}>
        <button className="btn btn-primary" onClick={save}>Save</button>
        {say && <span role="status" style={{ fontSize: 13, fontWeight: 600, color: bad ? 'var(--danger, #b3261e)' : 'var(--ink-2)' }}>{say}</span>}
      </div>
    </div>
  );
}

/* Read-only by design: employees don't edit their own roster record. Changes go
   through HR/managers via the directory, which writes /api/roster. */
function Profile({ emp, access, onNav }) {
  const hasPhoto = !!usePhoto(emp);
  const [photoNudge, setPhotoNudge] = useState(true);
  return (
    <div className="fade-in">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 18, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 'clamp(22px,3vw,28px)' }}>My profile</h1>
      </div>

      {photoNudge && !hasPhoto && (
        <div className="card" style={{ padding: '14px var(--pad)', display: 'flex', alignItems: 'center', gap: 14, marginBottom: 'var(--gap)', borderColor: 'var(--accent)', background: 'var(--accent-softer)' }}>
          <Icon name="upload" style={{ width: 22, height: 22, color: 'var(--accent-strong)', flex: 'none' }} />
          <div style={{ flex: 1 }}><div style={{ fontWeight: 700, fontSize: 14.5 }}>Add a profile photo</div></div>
          <button className="btn btn-quiet" onClick={() => setPhotoNudge(false)}><Icon name="x" /></button>
        </div>
      )}

      <div className="card" style={{ padding: 'clamp(20px,3.5vw,30px)', marginBottom: 'var(--gap)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 22, flexWrap: 'wrap' }}>
          <PhotoUploader emp={emp} />
          <div style={{ flex: 1, minWidth: 220 }}>
            <h2 style={{ fontSize: 24 }}>{emp.name}</h2>
            <p style={{ color: 'var(--ink-2)', fontSize: 15.5, marginTop: 4 }}>{emp.jobTitle}</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              <span className="badge badge-ok"><Icon name="check" /> {emp.status}</span>
              <span className="badge badge-todo"><Icon name="pin" /> {emp.loc}</span>
              <span className="badge badge-prog">{access.label}</span>
              {emp.provider && <span className="badge badge-prog"><Icon name="star" /> Provider</span>}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <a href={`mailto:${emp.workEmail}`} className="btn btn-ghost" style={{ textDecoration: 'none' }}><Icon name="mail" /> {emp.workEmail}</a>
            {emp.phoneExt && <div className="btn btn-ghost" style={{ pointerEvents: 'none' }}><Icon name="phone" /> Ext. {emp.phoneExt}</div>}
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 'var(--gap)' }}>
        <div className="card" style={{ padding: 'var(--pad)' }}>
          <h3 style={{ fontSize: 15, marginBottom: 16 }}>Personal</h3>
          <div style={{ display: 'grid', gap: 14 }}>
            <Field2 k="Mobile" v={emp.mobile} />
            <Field2 k="Personal email" v={emp.personalEmail} />
            <Field2 k="Date of birth" v={emp.birthdate} />
            <Field2 k="Home address" v={emp.address} />
            <Field2 k="Emergency contact" v={emp.emergencyName ? `${emp.emergencyName}${emp.emergencyPhone ? ' · ' + emp.emergencyPhone : ''}` : ''} />
          </div>
        </div>
        <div className="card" style={{ padding: 'var(--pad)' }}>
          <h3 style={{ fontSize: 15, marginBottom: 16 }}>Employment</h3>
          <div style={{ display: 'grid', gap: 14 }}>
            <Field2 k="Department" v={emp.department} />
            <Field2 k="Manager" v={emp.manager} />
            <Field2 k="Start date" v={emp.startDate} />
            <Field2 k="Orientation" v={emp.orientation} />
          </div>
        </div>
        <div className="card" style={{ padding: 'var(--pad)' }}>
          <h3 style={{ fontSize: 15, marginBottom: 16 }}>{emp.provider ? 'Credentials' : 'Systems'}</h3>
          <div style={{ display: 'grid', gap: 14 }}>
            {emp.provider && <Field2 k="Provider type" v={emp.providerType} />}
            {emp.provider && <Field2 k="NPI" v={emp.npi} />}
            {emp.provider && <Field2 k="License" v={emp.license} />}
            {systemRows(emp).map(([k, v]) => <Field2 key={k} k={k} v={v} />)}
          </div>
        </div>
        {access.caps.recruiting && <BookingCard emp={emp} />}
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 'var(--gap)' }}>
        <button className="btn btn-ghost" onClick={() => onNav('scheduler')}><Icon name="calendar" /> Schedule</button>
      </div>
    </div>
  );
}

Object.assign(window, { Profile });
