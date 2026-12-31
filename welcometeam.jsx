/* welcometeam.jsx — Welcome to the Team on Home: the new hires who sent a photo and bio, for everyone, until a
   month after each one starts (api/welcometeam). Pressing one opens their answers. */
function BioAnswers({ answers }) {
  return <dl className="wt-bio">{window.PD_ONBOARDING.BIO.filter(q => (answers || {})[q[0]]).map(([k, name]) => <div key={k}><dt>{name}</dt><dd dir="auto">{answers[k]}</dd></div>)}</dl>;
}
const wtMail = (p) => 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(p.workEmail) + '&su=' + encodeURIComponent('Welcome to the team, ' + p.first + '!');
function wtDay(p) {
  const d = new Date(String(p.start || '') + 'T12:00:00Z'); if (isNaN(d)) return '';
  return (p.start > new Date().toISOString().slice(0, 10) ? 'Starts ' : 'Started ') + d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
}
function WelcomeTeam({ me }) {
  const [team, setTeam] = useState([]), [open, setOpen] = useState(null);
  useEffect(() => {
    let on = true;
    const load = () => pdApi('/api/welcometeam').then(d => { if (on) setTeam(d.team || []); }).catch(() => {});
    load(); window.addEventListener('pd-onboarding-changed', load);
    return () => { on = false; window.removeEventListener('pd-onboarding-changed', load); };
  }, []);
  useEffect(() => { if (!open) return; const h = (e) => e.key === 'Escape' && setOpen(null); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [open]);
  if (!team.length) return null;
  const send = (p) => p.empId !== me.id && p.workEmail && <a className="btn btn-primary" href={wtMail(p)} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}>Send a Welcome</a>;
  return (
    <section className="card wt" aria-labelledby="wt-h">
      <h2 id="wt-h">Welcome to the Team</h2>
      <div className="wt-list">
        {team.map(p => (
          <div key={p.empId} className="wt-one">
            <button type="button" onClick={() => setOpen(p)} aria-label={'About ' + p.name}>
              <PhotoAvatar emp={{ id: p.empId, name: p.name }} size={96} style={{ borderRadius: 22 }} />
              <b>{p.name}</b><span>{[p.role, p.office].filter(Boolean).join(' · ')}</span><small>{wtDay(p)}</small>
            </button>
            {send(p)}
          </div>
        ))}
      </div>
      {open && ReactDOM.createPortal((
        <div className="wt-ov pd-plain" onMouseDown={e => { if (e.target === e.currentTarget) setOpen(null); }}>
          <div className="card wt-pop" role="dialog" aria-modal="true" aria-label={open.name}>
            <button type="button" className="ats-x" aria-label="Close" onClick={() => setOpen(null)}><Icon name="x" /></button>
            <PhotoAvatar emp={{ id: open.empId, name: open.name }} size={150} style={{ borderRadius: 28 }} />
            <h2>{open.name}</h2><p>{[open.role, open.office, wtDay(open)].filter(Boolean).join(' · ')}</p>
            <BioAnswers answers={open.answers} />
            {send(open)}
          </div>
        </div>
      ), document.body)}
    </section>
  );
}
Object.assign(window, { WelcomeTeam, BioAnswers });
