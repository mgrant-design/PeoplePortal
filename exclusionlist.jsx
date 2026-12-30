/* exclusionlist.jsx — one exclusion list, for an applicant or a new hire: each time it was looked at, and
   the names on it that match. A match is only a flag: a person looks at it and marks it reviewed. */

function ExclusionList({ excl, list, a, canReview, onReview, onClose, flash }) {
  const R = window.PD_ONBOARDING, [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);
  const last = R.exclLatest(excl), hits = last[list].hits || [], open = R.exclOpen(excl, list), done = (excl.reviewed || {})[list];
  const day = (ms) => new Date(ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), date = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const said = (c) => ({ clear: ['Clear', 'ok'], match: ['Match', 'bad'] }[c[list].status] || ['Not Yet', '']);
  const times = [['Before Offer', excl.before], ['During Onboarding', excl.during], ['Last Check', excl.last]].filter(([, c]) => c && c[list]);
  const review = () => { if (busy) return; setBusy(true); onReview(note).catch(e => { setBusy(false); flash && flash('Couldn’t save (' + ((e && e.message) || 'error') + ')'); }); };
  return (
    <AtsPop title={R.exclName(excl, list)} a={a} size="small" onClose={onClose} footer={canReview && open.length > 0 && <AtsBtn main onClick={review}>{busy ? 'Saving…' : 'Reviewed'}</AtsBtn>}>
      {times.map(([name, c]) => <div className="ob-row" key={name}><div><b>{name}</b><small>{day(c.at)}</small></div><span className={said(c)[1]}>{said(c)[0]}</span></div>)}
      {excl.during && <div className="ob-row"><div><b>Next Check</b><small>{day(R.exclNext(excl))}</small></div><span>Monthly</span></div>}
      {hits.map(h => (
        <div className="ob-row ob-hit" key={h.id}><div><b>{h.name}</b><small>{[h.type, h.where].filter(Boolean).join(' · ')}</small>{(h.dob || h.npi) && <small>{[h.dob && 'Born ' + date(h.dob), h.npi && 'NPI ' + h.npi].filter(Boolean).join(' · ')}</small>}</div><span>{h.since && 'Listed ' + date(h.since)}</span></div>
      ))}
      {done && !open.length && hits.length > 0 && <div className="ob-row"><div><b>Reviewed</b><small>{[done.byName, day(done.at)].filter(Boolean).join(' · ')}</small>{done.note && <small>{done.note}</small>}</div></div>}
      {canReview && open.length > 0 && <div className="ats-fm"><AtsField label="Notes" optional wide><textarea className="ats-fld" value={note} onChange={e => setNote(e.target.value.slice(0, 600))} /></AtsField></div>}
    </AtsPop>
  );
}
