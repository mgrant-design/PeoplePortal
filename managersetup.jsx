/* managersetup.jsx — two pop-ups on the Onboarding page: what a new hire needs, chosen by their manager
   (Manager Setup), and the photo and bio they sent. The choices and questions are in onboarding-rules.js. */

/* what was ticked stays when the pop-up is closed and opened again. Kept only while the page is open */
const obSetupTyped = {};
function ObSetup({ run, canEdit, onClose, onSaved, flash }) {
  const R = window.PD_ONBOARDING, had = run.setup;
  const [v, setV] = useState(obSetupTyped[run.id] || (had ? { picks: had.picks || [], other: had.other || '', note: had.note || '' } : { picks: R.setupUsual(run), other: '', note: '' }));
  const [busy, setBusy] = useState(false);
  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);
  const set = (patch) => setV(was => { const next = { ...was, ...patch }; obSetupTyped[run.id] = next; return next; });
  const flip = (k) => set({ picks: v.picks.includes(k) ? v.picks.filter(x => x !== k) : [...v.picks, k] });
  /* something already made or handed over can't be taken off */
  const given = (k) => (run.accounts || []).some(a => a.key === k && a.doneAt);
  const save = () => {
    setBusy(true);
    pdApi('/api/onboarding', { method: 'POST', body: { action: 'setup', id: run.id, ...v } })
      .then(res => { delete obSetupTyped[run.id]; onSaved(res.run); })
      .catch(e => { setBusy(false); flash && flash('Couldn’t save (' + ((e && e.message) || 'error') + ')'); });
  };
  return (
    <AtsPop title="Manager Setup" a={{ name: run.name, role: run.role, office: run.office }} size="mid" onClose={onClose}
      footer={canEdit && <AtsBtn main onClick={() => !busy && save()}>{busy ? 'Saving' : 'Save'}</AtsBtn>}>
      <p className="ob-ask">What does {run.first || run.name} need? {had ? '' : 'IT and HR start on this once it is saved.'}</p>
      <div className="ob-gear">
        {R.setupChoices(run).map(([group, list]) => (
          <fieldset key={group}><legend>{group}</legend>
            {list.map(([k, label]) => <label key={k}><input type="checkbox" checked={v.picks.includes(k) || given(k)} disabled={!canEdit || given(k)} onChange={() => flip(k)} />{label}</label>)}
          </fieldset>
        ))}
      </div>
      <div className="ats-fm">
        <AtsField label="Anything Else" wide optional><input className="ats-fld" maxLength={120} value={v.other} readOnly={!canEdit} onChange={e => set({ other: e.target.value })} /></AtsField>
        <AtsField label="Notes for IT and HR" wide optional><textarea className="ats-fld" maxLength={600} value={v.note} readOnly={!canEdit} onChange={e => set({ note: e.target.value })} /></AtsField>
      </div>
    </AtsPop>
  );
}

/* the photo and answers as Home shows them; HR can take them down */
function ObMeet({ run, canCheck, onClose, onSaved, flash }) {
  const m = run.meet || {}, [busy, setBusy] = useState(false);
  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);
  const flip = () => {
    setBusy(true);
    pdApi('/api/onboarding', { method: 'POST', body: { action: 'meetHide', id: run.id, hidden: !m.hidden } }).then(res => { setBusy(false); onSaved(res.run); })
      .catch(e => { setBusy(false); flash && flash('Couldn’t save (' + ((e && e.message) || 'error') + ')'); });
  };
  return (
    <AtsPop title="Photo and Bio" a={{ name: run.name }} size="small" onClose={onClose} footer={canCheck && <AtsBtn onClick={() => !busy && flip()}>{m.hidden ? 'Put Back on Home' : 'Take Off Home'}</AtsBtn>}>
      <PhotoAvatar emp={{ id: run.empId, name: run.name }} size={120} style={{ margin: '0 auto 14px', display: 'block', borderRadius: 24 }} />
      <BioAnswers answers={m.answers} />
    </AtsPop>
  );
}
Object.assign(window, { ObSetup, ObMeet });
