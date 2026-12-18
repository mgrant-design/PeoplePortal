/* scheduleread.jsx — THE schedule page everyone reads: your week as day cards (Sunday to
   Saturday, weekends shown when you work them or when you ask), who is in the office on a
   day you pick, open shifts you can claim, and requesting time off, either by picking days
   on the cards or on a calendar. Only weeks a manager has published are shown; the server
   strips other people's shift notes and never sends a draft. The same page stacks into one
   column when it is narrow (a phone, or a narrow window).

   SchedulePage (bottom of this file) is the page itself: this view, plus the Builder as a
   second tab for anyone who may schedule. */

/* ---- Schedule tab logic with no screen parts ---- */
/* the shifts with an offer ('swapOffer') or a claim ('swapAccept') waiting for a manager:
   the ones the server marked on the week, and the viewer's own requests, which cover the
   moment before the week reloads */
function waitingShiftIds(kind, mine, shifts) {
  const mark = kind === 'swapAccept' ? 'claimPending' : 'offerPending';
  return new Set([...mine.filter(r => r.kind === kind).map(r => r.payload.shiftId), ...shifts.filter(s => s[mark]).map(s => s.id)]);
}
/* ---- end of Schedule tab logic ---- */

/* the kinds of time off, as set on the Organization page */
const TIMEOFF_TYPES_NOW = () => ((window.HR && Array.isArray(window.HR.timeoffTypes) && window.HR.timeoffTypes.length) ? window.HR.timeoffTypes : TIMEOFF_TYPES).map(t => (t && t.name) || t);
/* the Sunday a week shows from: the desktop week runs Sunday to Saturday, whatever day the stored week starts on */
const sundayOf = (iso) => addDaysISO(iso, -parseISO(iso).getDay());
/* this week as the desktop shows it: on a Sunday, when the stored week starts Monday, today is in next week's Sunday-first view */
const sundayWeekKey = () => { const k = thisWeekKey(); return isoDate(new Date()) > addDaysISO(sundayOf(k), 6) ? addWeeks(k, 1) : k; };
/* "8:00 AM" */
const FULL_MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const FULL_DAY = { Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday' };
const clock = hm => { const [h, m] = String(hm).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

function ScheduleRead({ me, access }) {
  const OFFICES = useMemo(() => schedOffices(schedAll()), []);
  /* Opens on the office she is scheduled at this week. Two offices in one week is normal,
     so the chips stay and she can add or switch. Falls back to her home office when she
     has no shifts that week, so the page is never blank for a reason she can't see. */
  const [offices, setOffices] = useState(() => (me.loc && OFFICES.includes(me.loc)) ? [me.loc] : OFFICES.slice(0, 1));
  const pickedRef = useRef(false);
  /* Every published shift for the week, across every office — not just the ones selected
     above. This is where "her own shifts across offices", the swap board and time-off
     conflict checks all draw from; the grid below still scopes to `offices`. */
  const [allShifts, setAllShifts] = useState([]);
  const [tick, setTick] = useState(0);
  const [weekKey, setWeekKey] = useState(() => sundayWeekKey());
  const [pickDay, setPickDay] = useState(null);   // the day whose team is shown
  const [pickOffice, setPickOffice] = useState(null);   // the location shown; null = where you work that day
  const [coverMode, setCoverMode] = useState(false);    // picking shifts for a coverage request
  const [coverSel, setCoverSel] = useState([]);         // shift ids picked
  const [hint, setHint] = useState(null);               // { date, text, n } — why a day can't be picked
  const [calOpen, setCalOpen] = useState(false);        // the time-off calendar
  const [typeMenu, setTypeMenu] = useState(false);      // the one question the week view asks: which type
  /* a request on its way: a second click before it lands sends nothing. A ref, because two
     clicks can arrive before the screen redraws. */
  const sendingRef = useRef(false);
  const [sending, setSending] = useState(false);
  const [five, setFive] = useState(() => localStorage.getItem('pd-sched-days') !== '7');   // 5 days or 7, remembered per person
  const setDays = n => { localStorage.setItem('pd-sched-days', String(n)); setFive(n === 5); };
  const [daysFlash, setDaysFlash] = useState(null);
  const [shownN, setShownN] = useState(5);     // shows 5 or 7 on the button for 2 seconds after a click
  const flashTimer = useRef(null);
  const toggleWeekends = () => { const n = five ? 7 : 5; setDays(n); setDaysFlash(n); setShownN(n); clearTimeout(flashTimer.current); flashTimer.current = setTimeout(() => setDaysFlash(null), 2000); };
  /* Week navigation sits centred over the middle day. When the title or the button is in
     the way, it slides only as far as it must; if there's no room at all it sits by the button. */
  React.useLayoutEffect(() => {
    const place = () => {
      const nav = document.querySelector('.wknav'), wk = document.querySelector('.wk'), cov = document.querySelector('.cov'), h1 = document.querySelector('h1');
      if (!nav || !wk || !cov || !h1) return;
      if (wk.classList.contains('nar')) { nav.style.position = 'static'; nav.style.left = ''; return; }
      const box = nav.offsetParent.getBoundingClientRect();
      const r = document.createRange(); r.selectNodeContents(h1.firstChild); const tRight = Math.max(r.getBoundingClientRect().right, h1.querySelector('.h1-who') ? (() => { const q = document.createRange(); q.selectNodeContents(h1.querySelector('.h1-who')); return q.getBoundingClientRect().right; })() : 0);
      const w = nav.offsetWidth, k = wk.getBoundingClientRect(), c = cov.getBoundingClientRect();
      const ideal = k.left + k.width / 2 - w / 2, lo = tRight + 20, hi = c.left - 20 - w;
      if (lo > hi) { nav.style.position = 'static'; nav.style.left = ''; return; }
      nav.style.position = 'absolute';
      nav.style.left = (Math.min(Math.max(ideal, lo), hi) - box.left) + 'px';
    };
    place();
    const ro = new ResizeObserver(place); ro.observe(document.querySelector('.main') || document.body);
    window.addEventListener('resize', place);
    return () => { ro.disconnect(); window.removeEventListener('resize', place); };
  });
  useEffect(() => {
    const away = e => { if (!e.target.closest('.wk') && !e.target.closest('.tp-locsel')) setPickDay(null); if (!e.target.closest('.sb')) setTypeMenu(false); };
    document.addEventListener('click', away);
    return () => document.removeEventListener('click', away);
  }, []);
  const [docs, setDocs] = useState({});           // office → week doc
  const [appr, setAppr] = useState([]);   // my pending offers and claims, from the approvals
  const [loading, setLoading] = useState(true);
  const [confirmClaim, setConfirmClaim] = useState(null); // shift pending claim confirm
  const [toast, setToast] = useState(null);
  /* Narrow: when the five day cards and the header no longer fit side by side, the same page
     stacks instead (a phone, or a narrow window). Measured on .main, which the text-size
     setting zooms; 40px of slack on the way back up so it can't flicker between the two. */
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const host = document.querySelector('.main') || document.body;
    const measure = () => {
      const cs = getComputedStyle(host);
      const w = host.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      setNarrow(n => (n ? w < 720 : w < 680));
    };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(host);
    return () => ro.disconnect();
  }, []);
  /* ok = false shows the message as a refusal, not with the success check */
  const flash = (m, ok = true) => { setToast({ m, ok }); setTimeout(() => setToast(null), 3200); };

  const days = useMemo(() => weekDaysFor(weekKey), [weekKey]);   // the phone layout's week
  /* the desktop week, Sunday to Saturday. When the stored week starts on another day, its
     Sunday lives in the week before, so both weeks are read. */
  const sunKey = sundayOf(weekKey);
  const wkDays = useMemo(() => weekDaysFor(sunKey), [sunKey]);
  const readKeys = sunKey < weekKey ? [addWeeks(weekKey, -1), weekKey] : [weekKey];

  /* every displayed shift, tagged with its office — only weeks a manager has published */
  const shifts = useMemo(() => offices.flatMap(o => ((docs[o] && docs[o].published) ? ((docs[o].shifts) || []).map(s => ({ ...s, _office: o })) : [])), [docs, offices]);
  /* the person's own approved time off for the week on screen */
  const [timeOff, setTimeOff] = useState([]);
  useEffect(() => {
    const get = () => fetchApprovedTimeOff({ from: wkDays[0].date < days[0].date ? wkDays[0].date : days[0].date, to: days[6].date }).then(list => setTimeOff(list.filter(t => t.empId === me.id))).catch(() => setTimeOff([]));
    get();
    window.addEventListener('pd-approvals-changed', get);
    return () => window.removeEventListener('pd-approvals-changed', get);
  }, [weekKey, me.id]);

  const load = () => {
    setLoading(true);
    Promise.all([
      fetchSchedules({ offices, weekKey }).catch(() => []),
      fetchApprovals().catch(() => ({ mine: [] })),
    ]).then(([scheds, a]) => {
      const next = {};
      scheds.forEach(d => { if (Array.isArray(d.shifts)) next[d.office] = d; });
      setDocs(next); setAppr(((a && a.mine) || []).filter(r => r.status === 'pending' && ['swapOffer', 'swapAccept', 'timeoff'].includes(r.kind))); setLoading(false);
    });
  };
  useEffect(load, [offices.join('|'), weekKey]);
  useEffect(() => { const h = () => { load(); setTick(t => t + 1); }; window.addEventListener('pd-approvals-changed', h); return () => window.removeEventListener('pd-approvals-changed', h); }, [offices.join('|'), weekKey]);
  /* live update: a manager published a week, or someone acted on an offer or claim
     anywhere — reload the grid and the cross-office data below */
  useEffect(() => {
    const onPub = () => { load(); setTick(t => t + 1); };
    window.addEventListener('pd-schedule-changed', onPub);
    return () => window.removeEventListener('pd-schedule-changed', onPub);
  }, [offices.join('|'), weekKey]);

  /* her own shifts and the swap board both come from every office, not just the ones on
     screen — someone at Hauppauge on Monday and Garden City on Tuesday has to see both in
     her own strip, and a shift offered at an office she isn't currently viewing still has
     to show up here to be claimed. */
  useEffect(() => {
    let dead = false;
    Promise.all(readKeys.map(k => fetchSchedules({ weekKey: k }).then(list => (list || []).map(d => ({ ...d, weekKey: d.weekKey || k }))))).then(lists => {
      if (dead) return;
      const flat = lists.flat().filter(d => d.published).flatMap(d => (d.shifts || []).map(s => ({ ...s, _office: d.office, _weekKey: d.weekKey })));
      setAllShifts(flat);
      /* first load of the first week decides which office the page opens on */
      if (!pickedRef.current) {
        const her = Array.from(new Set(flat.filter(s => s.empId === me.id).map(s => s._office).filter(Boolean)));
        if (her.length) { pickedRef.current = true; setOffices(her); }
      }
    }).catch(() => { if (!dead) setAllShifts([]); });
    return () => { dead = true; };
  }, [weekKey, me.id, tick]);

  const myShifts = useMemo(() => allShifts.filter(s => s.empId === me.id), [allShifts, me.id]);
  /* teammates' offered shifts + manager-flagged unassigned/up-for-grabs ones — the swap board */
  /* a shift offered by someone whose skills this person lacks is not theirs to take, so it stays off the board */
  // nothing in the past
  const board = useMemo(() => allShifts.filter(s => s.date >= isoDate(new Date()) && (s.offered || s.open) && s.empId !== me.id && !s.skillMismatch), [allShifts, me.id]);
  // a claim waits on its shift for anyone's claim; an offer waits for the owner's manager.
  // The server marks both on the week; the person's own requests cover the moment before it reloads.
  const pendingClaimIds = useMemo(() => waitingShiftIds('swapAccept', appr, [...shifts, ...allShifts]), [appr, shifts, allShifts]);
  /* days covered by a time-off request still waiting for approval */
  const pendingTimeOffDays = useMemo(() => { const out = new Set(); appr.filter(r => r.kind === 'timeoff' && r.payload).forEach(r => { for (let d = r.payload.start; d <= r.payload.end; d = addDaysISO(d, 1)) out.add(d); }); return out; }, [appr]);
  const pendingOfferIds = useMemo(() => waitingShiftIds('swapOffer', appr, [...shifts, ...allShifts]), [appr, shifts, allShifts]);

  const myWeek = useMemo(() => wkDays.map(d => ({
    day: d,
    list: myShifts.filter(s => s.date === d.date).sort((a, b) => timeMins(a.start) - timeMins(b.start)),
  })), [wkDays, myShifts]);

  /* ---- personal actions: offer a shift you can't work, retract it, claim someone else's
          offered/unassigned one. Each is a server write with no local draft — the grid
          always reflects what's actually saved, so a reload after any of these refreshes
          both the office-scoped grid and the cross-office board and time-off data. ---- */
  const refresh = () => { load(); setTick(t => t + 1); };
  const offer = async (s) => {
    try { await submitApproval('swapOffer', { office: s._office, weekKey: s._weekKey || weekKey, shiftId: s.id }); flash('Offer sent to your manager.'); refresh(); }
    catch (e) { flash(e.message, false); }
  };
  const retract = async (s) => {
    try { await schedAction({ action: 'retract', office: s._office, weekKey: s._weekKey || weekKey, shiftId: s.id }); flash('Offer withdrawn — the shift is yours again.'); refresh(); }
    catch (e) { flash(e.message, false); }
  };
  const claim = async (s) => {
    setConfirmClaim(null);
    try { await submitApproval('swapAccept', { office: s._office, weekKey: s._weekKey || weekKey, shiftId: s.id }); flash('Claim sent to your manager.'); refresh(); }
    catch (e) { flash(e.message, false); }
  };
  /* conflict check at claim time: warn, never block */
  const startClaim = (s) => {
    const c = shiftConflicts({ shifts: myShifts, timeOff, empId: me.id, date: s.date, start: s.start, end: s.end });
    if (c.shifts.length || c.timeOff) setConfirmClaim({ shift: s, conflict: c });
    else claim(s);
  };
  return (
    <StepShell icon="grid" title={<>Schedule<span className="h1-who">for {me.name}</span></>}
      aside={<div className={"sched-aside" + (narrow ? " nar" : "")} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', minWidth: 0, flex: '0 1 auto' }}><div className="wknav" style={{ height: 42, display: 'flex', alignItems: 'center' }}><SchedWeekNav weekKey={weekKey} setWeekKey={setWeekKey} label={weekLabel(sunKey)} home={sundayWeekKey()} /></div>
        <div className="cov">
          {!coverMode ? (
            <div className="sb">
              <button className="sb-main" onClick={() => { setCoverMode(true); setCoverSel([]); setCalOpen(false); }}>Request Time Off</button>
            </div>
          ) : null}
          {!coverMode ? null : (<>
            <div className="sb on">
              <button className="sb-go" aria-expanded={typeMenu} onClick={() => {
                if (!coverSel.length) return;
                setTypeMenu(m => !m);
}}>{coverSel.length ? `Request Time Off (${coverSel.length})` : 'Select Days'}</button>
              <button className="sb-cal" aria-label="Calendar" title="Calendar" onClick={() => { setCoverMode(false); setCoverSel([]); setTypeMenu(false); setCalOpen(true); }}><Icon name="calendar" style={{ width: 17, height: 17 }} /></button>
              {typeMenu && <div className="sb-menu fade-in" role="menu">
                <div className="sb-menu-lbl">Type</div>
                {TIMEOFF_TYPES_NOW().map(t => <button key={t} role="menuitem" disabled={sending} onClick={() => {
                  if (sendingRef.current) return;
                  sendingRef.current = true; setSending(true);
                  const picked = allShifts.filter(s => coverSel.includes(s.id));
                  const mins = x => { const [h, m] = String(x).split(':').map(Number); return h * 60 + (m || 0); };
                  /* confirmed at once: the menu closes and the days show "Time off requested" now; the
                     requests go out together behind it. A day the server refuses goes back, with its reason. */
                  const temp = picked.map(s => ({ id: 'sending-' + s.id, kind: 'timeoff', status: 'pending', payload: { start: s.date, end: s.date } }));
                  setAppr(cur => [...cur, ...temp]);
                  setTypeMenu(false); setCoverMode(false); setCoverSel([]);
                  flash(`Time off requested for ${picked.length} ${picked.length === 1 ? 'day' : 'days'}`);
                  sendingRef.current = false; setSending(false);
                  Promise.allSettled(picked.map(s => submitApproval('timeoff', { start: s.date, end: s.date, hours: Math.min(8, (mins(s.end) - mins(s.start)) / 60), type: t, reason: '', coverShifts: [{ office: s._office, weekKey: s._weekKey || weekKey, shiftId: s.id }] })))
                    .then(res => {
                      const bad = res.map((x, i) => x.status === 'rejected' ? temp[i].id : null).filter(Boolean);
                      if (bad.length) { setAppr(cur => cur.filter(r => !bad.includes(r.id))); flash(res.find(x => x.status === 'rejected').reason.message, false); }
                      refresh();
                    });
                }}>{t}</button>)}
              </div>}
            </div>
          </>)}
          <div className="wkend">
            <button className={"wkend-btn" + (coverMode ? " x" : "")} aria-label={coverMode ? "Cancel" : "Show/Hide Weekends"}
              onClick={() => { if (coverMode) { setCoverMode(false); setCoverSel([]); setTypeMenu(false); } else toggleWeekends(); }}>
              <span className={"wkend-face" + (!coverMode && !daysFlash ? " show" : "")}><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ width: 18, height: 18 }}><path d="M10 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z" /><path d="M16 10.9V9.1l-1.8-.4-.5-1.2 1-1.5-1.3-1.3-1.5 1-1.2-.5L10.9 4H9.1l-.4 1.8-1.2.5-1.5-1-1.3 1.3 1 1.5-.5 1.2L4 9.1v1.8l1.8.4.5 1.2-1 1.5 1.3 1.3 1.5-1 1.2.5.4 1.8h1.8l.4-1.8 1.2-.5 1.5 1 1.3-1.3-1-1.5.5-1.2z" /></svg></span>
              <span className={"wkend-face" + (!coverMode && daysFlash ? " show" : "")}><b>{daysFlash || shownN}</b></span>
              <span className={"wkend-face" + (coverMode ? " show" : "")}><Icon name="x" style={{ width: 17, height: 17 }} /></span>
            </button>
            <span className="tip" role="tooltip">{coverMode ? "Cancel" : "Show/Hide Weekends"}</span>
          </div>
          {calOpen && <TimeOffCal myShifts={myShifts} onClose={() => setCalOpen(false)} weekKey={sunKey} onSend={(payload) => {
            /* confirmed at once, like the type menu: the window closes and the days show "Time off
               requested" now; if the server refuses, the days go back and its reason is shown */
            const n = (payload.coverShifts || []).length;
            const temp = { id: 'sending-cal-' + Date.now(), kind: 'timeoff', status: 'pending', payload: { start: payload.start, end: payload.end } };
            setAppr(cur => [...cur, temp]);
            setCalOpen(false);
            flash(n ? `Time off requested · coverage requested for ${n} ${n === 1 ? 'shift' : 'shifts'}` : 'Time off requested');
            submitApproval('timeoff', payload)
              .catch(e => { setAppr(cur => cur.filter(r => r.id !== temp.id)); flash(e.message, false); })
              .then(() => refresh());
          }} />}
        </div>
      </div>}>

      {/* your week, one card a day */}
      {(() => {
        const ROLE_ORDER = ['Dentist', 'Hygienist', 'Dental Assistant', 'Front Desk', 'Office Manager'];
        const rank = r => ROLE_ORDER.indexOf(r) + 1 || 98;
        const todayISO = isoDate(new Date());
        // 5 days: Monday to Friday, plus any weekend day you're scheduled on, so no shift is ever hidden.
        const shownWeek = five ? myWeek.filter(w => { const g = parseISO(w.day.date).getDay(); return (g !== 0 && g !== 6) || w.list.length > 0; }) : myWeek;
        const auto = shownWeek.some(w => w.day.date === todayISO) ? todayISO : shownWeek[0].day.date;
        const picked = pickDay && myWeek.some(w => w.day.date === pickDay) ? pickDay : null;   // a day you clicked
        const sel = picked || auto;
        const selW = myWeek.find(w => w.day.date === sel);
        return (
          <>
            <div className={"wk" + (coverMode ? " picking" : "") + (shownWeek.length > 5 ? " seven" : "") + (narrow ? " nar" : "")} style={{ gridTemplateColumns: `repeat(${shownWeek.length}, minmax(0, 1fr))` }}>
              {shownWeek.map(({ day, list }) => {
                const isToday = day.date === todayISO;
                const to = timeOff.some(t => t.dates.includes(day.date));
                const chosen = list.some(s => coverSel.includes(s.id));
                const cls = 'wk-day' + (list.length ? ' on' : ' off') + (isToday ? ' today' : '') + (to ? ' to' : '') + (!coverMode && day.date === picked ? ' sel' : '') + (coverMode && chosen ? ' cov-on' : '');
                const status = list.map(s => s.offered ? (pendingClaimIds.has(s.id) ? 'Claimed · awaiting approval' : 'Coverage requested') : pendingOfferIds.has(s.id) ? 'Coverage requested' : null).find(Boolean)
                  || (list.length && pendingTimeOffDays.has(day.date) ? 'Time off requested' : null);
                const pickable = list.length > 0 && day.date >= todayISO && !status;
                const click = () => {
                  if (!coverMode) { setPickDay(cur => cur === day.date ? null : day.date); return; }
                  const why = !list.length ? 'Not scheduled' : day.date < todayISO ? 'Already passed' : status ? status : null;
                  if (why) { setHint({ date: day.date, text: why, n: Date.now() }); return; }
                  const ids = list.map(s => s.id);
                  setCoverSel(cur => chosen ? cur.filter(id => !ids.includes(id)) : [...cur, ...ids]);
                };
                const body = (
                  <>
                    {coverMode && list.length > 0 && <span className={'wk-chk' + (pickable ? '' : ' no') + (chosen ? ' on' : '')}>{chosen && <Icon name="check" style={{ width: 12, height: 12 }} />}</span>}
                    {/* Fixed spots: day and date top left · start and end time · status · location (or Off) at the bottom */}
                    <div className="wk-dn"><b>{day.dname.slice(0, 3)}</b><span className="wk-date">{day.month} {day.dnum}</span></div>
                    <div className="wk-t">{list.map(s => (
                      <div key={s.id} className="wk-time"><b>{clock(s.start)}</b><small>Ends {clock(s.end)}</small></div>
                    ))}</div>
                    <div className="wk-bot">
                    <div className="wk-st">
                      {hint && hint.date === day.date ? <span key={hint.n} className="wk-hint" onAnimationEnd={() => setHint(null)}>{hint.text}</span>
                        : status
                          /* every request status opens that request in Sent */
                          ? <button type="button" className="wk-stat wk-link" onClick={e => { e.stopPropagation(); window.dispatchEvent(new CustomEvent('pd-open-request', { detail: { shiftIds: list.map(s => s.id), date: day.date } })); }}>{status}</button>
                        : list.find(s => s._was) ? <span className="wk-chg">Changed · was {shiftRange(list.find(s => s._was)._was)}</span> : null}
                    </div>
                    <div className="wk-loc">{list.length === 0 ? <span className="wk-off">{to ? 'Time off' : 'Off'}</span>
                      : [...new Set(list.map(s => s._office))].map(o => <span key={o}>{o}</span>)}
                      {isToday && !coverMode && <i className="wk-today">Today</i>}</div>
                    </div>
                  </>
                );
                return <div key={day.date} role="button" tabIndex={0} className={cls} onClick={click} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); click(); } }}>{body}</div>;
              })}
            </div>

            {selW && (() => {
              const where = pickOffice || (selW.list[0] && selW.list[0]._office) || me.loc || OFFICES[0];
              const mineThere = selW.list.find(s => s._office === where);
              const crew = allShifts
                .filter(s => s.date === sel && s._office === where && s.empId && s.empId !== me.id && !s.open)
                .map(s => ({ s, p: schedAll().find(e => e.id === s.empId) })).filter(r => r.p)
                .map(r => ({ ...r, role: r.p.department || 'Other' }))
                .sort((a, b) => timeMins(a.s.start) - timeMins(b.s.start) || a.p.name.localeCompare(b.p.name));
              const roles = [...new Set(crew.map(c => c.role))].sort((a, b) => rank(a) - rank(b));
              return (
                <div className={"card tp" + (narrow ? " nar" : "")}>
                  <div className="tp-hd tp-3">
                    <div className="tp-mid">In the Office</div>
                    <div className={"tp-sub" + (sel === todayISO ? " is-today" : "")}>{({ Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' })[selW.day.dname.slice(0, 3)] || selW.day.dname}, {({ Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', May: 'May', Jun: 'June', Jul: 'July', Aug: 'August', Sep: 'September', Oct: 'October', Nov: 'November', Dec: 'December' })[selW.day.month]} {selW.day.dnum}</div>
                    <div className="tp-ttl">
                      <label className="tp-locsel">
                        <span className="tp-locname">{where}</span>
                        <Icon name="chevron" style={{ width: 16, height: 16, transform: 'rotate(90deg)' }} />
                        <select value={where} onChange={e => setPickOffice(e.target.value)} aria-label="Location">
                          {OFFICES.map(o => <option key={o}>{o}</option>)}
                        </select>
                      </label>
                    </div>
                  </div>
                  {crew.length === 0 ? <div className="tp-none">Nobody scheduled</div> : (
                    <div className="tp-roles" style={{ gridTemplateColumns: `repeat(${roles.length}, minmax(0, 1fr))` }}>
                      {roles.map(r => (
                        <div key={r} className="tp-role">
                          <h4>{r}</h4>
                          <div className="tp-list">
                          {crew.filter(c => c.role === r).map(({ s, p }) => (
                            <div key={s.id} className="tp-p"><b>{p.name}</b><span>{clock(s.start)} – {clock(s.end)}</span></div>
                          ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </>
        );
      })()}

      {board.length > 0 && (
        <div className={"card cr-open" + (narrow ? " nar" : "")}>
          <div className="os-hd"><h3>Open Shifts</h3><span>{board.length} {board.length === 1 ? 'shift' : 'shifts'}</span></div>
          {board.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).map(s => {
            const owner = schedAll().find(e => e.id === s.empId);
            const d = weekDaysFor(s.date)[0];
            return (
              <div key={s.id + s._office} className="cr-or">
                <b>{d ? `${d.dname.slice(0, 3)} ${d.month} ${d.dnum}` : s.date}</b>
                <span className="cr-or-t"><b>{clock(s.start)}</b><small>Ends {clock(s.end)}</small></span>
                <span className="cr-or-w">{s._office}</span>
                <span className="cr-or-x">{owner ? owner.department : 'Open'}</span>
                <span className="cr-or-a">{pendingClaimIds.has(s.id) ? <span className="cr-st">Claim pending</span> : <button className="btn btn-ghost cr-btn" onClick={() => startClaim(s)}>Claim</button>}</span>
              </div>
            );
          })}
        </div>
      )}

      {confirmClaim && <ClaimConfirm confirmClaim={confirmClaim} onCancel={() => setConfirmClaim(null)} onClaim={() => claim(confirmClaim.shift)} />}

      {toast && (
        <div className="fade-in" style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', zIndex: 90, background: 'var(--ink)', color: 'var(--surface)', padding: '11px 20px', borderRadius: 'var(--r-pill)', fontSize: 13.5, fontWeight: 600, boxShadow: 'var(--shadow-lg)', display: 'flex', alignItems: 'center', gap: 9 }}>
          <Icon name={toast.ok ? 'check' : 'x'} style={{ width: 16, height: 16, color: toast.ok ? 'oklch(0.8 0.13 155)' : 'var(--warn)' }} /> {toast.m}
        </div>
      )}
    </StepShell>
  );
}


/* claim-time conflict warning — shared by both layouts */
function ClaimConfirm({ confirmClaim, onCancel, onClaim }) {
  return (
    <>
      <div onClick={onCancel} style={{ position: 'fixed', inset: 0, background: 'oklch(0.2 0.02 230 / 0.4)', zIndex: 80 }} />
      <div className="card fade-in" style={{ position: 'fixed', top: '3vh', left: 0, right: 0, margin: '0 auto', maxHeight: '94vh', overflowY: 'auto', zIndex: 81, width: 'min(400px, 92vw)', padding: 20, boxShadow: 'var(--shadow-lg)' }}>
        <h3 style={{ fontSize: 16, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 7 }}><Icon name="bell" style={{ width: 16, height: 16, color: 'var(--warn)' }} /> Heads up — conflict</h3>
        <div style={{ fontSize: 13.5, lineHeight: 1.55, color: 'var(--ink-2)' }}>
          {confirmClaim.conflict.shifts.map(c => <p key={c.id} style={{ margin: '0 0 6px' }}>You already work {shiftRange(c)} on {c.date}.</p>)}
          {confirmClaim.conflict.timeOff && <p style={{ margin: '0 0 6px' }}>You have approved time off on {confirmClaim.shift.date}.</p>}
          <p style={{ margin: 0 }}>You can still claim it — your manager decides.</p>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
          <button onClick={onCancel} className="btn btn-ghost">Never mind</button>
          <button onClick={onClaim} className="btn btn-primary">Claim anyway</button>
        </div>
      </div>
    </>
  );
}

/* the kinds of time off before any are set on the Organization page */
const TIMEOFF_TYPES = ['Vacation', 'Sick', 'Unpaid', 'Bereavement'];
/* Request time off: pick a day or a range on the calendar, then the type, hours and an
   optional reason. Days you are scheduled in the range also get a coverage request. */
function TimeOffCal({ myShifts, onClose, onSend, weekKey }) {
  const types = TIMEOFF_TYPES_NOW();
  const today = isoDate(new Date());
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [start, setStart] = useState(null);
  const [end, setEnd] = useState(null);
  const [type, setType] = useState(types[0]);
  const [hours, setHours] = useState('8');
  const [typed, setTyped] = useState(false);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const last = end || start;
  /* Hours per day (8 at most). The total is that times the days it covers: in a week whose
     schedule is loaded, the days you're scheduled; in any other week, the weekdays. */
  const knownFrom = weekKey, knownTo = addDaysISO(weekKey, 6);
  const daysCounted = (a, b) => {
    let n = 0, all = 0;
    for (let d = a; d <= b; d = addDaysISO(d, 1)) {
      all++;
      if (d >= knownFrom && d <= knownTo) { if (myShifts.some(x => x.date === d)) n++; }
      else { const g = parseISO(d).getDay(); if (g !== 0 && g !== 6) n++; }
    }
    return n || all;
  };
  const setRange = (s, e) => { setStart(s); setEnd(e); };
  /* press on a day, drag across more, let go: that's the range. A plain click still works as before. */
  const drag = useRef(null);   // { anchor, moved }
  const dayAt = (x, y) => { const el = document.elementFromPoint(x, y); return el && el.closest && el.closest('[data-iso]') ? el.closest('[data-iso]').dataset.iso : null; };
  useEffect(() => {
    const up = () => {
      const d = drag.current; drag.current = null;
      if (d && !d.moved) pick(d.anchor);
    };
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  });
  const onGridDown = e => {
    const iso = dayAt(e.clientX, e.clientY); if (!iso) return;
    e.preventDefault();
    if (e.target.releasePointerCapture) try { e.target.releasePointerCapture(e.pointerId); } catch (_) {}
    drag.current = { anchor: iso, moved: false };
  };
  const onGridMove = e => {
    const d = drag.current; if (!d) return;
    const iso = dayAt(e.clientX, e.clientY); if (!iso) return;
    if (iso === d.anchor && !d.moved) return;
    d.moved = true;
    setRange(iso < d.anchor ? iso : d.anchor, iso === d.anchor ? null : (iso < d.anchor ? d.anchor : iso));
  };
  const pick = iso => {
    let s = start, e = end;
    if (!s || e) { s = iso; e = null; } else if (iso < s) { s = iso; } else { e = iso; }
    setStart(s); setEnd(e);
  };
  const first = new Date(month);
  const lead = first.getDay();                                 // Sunday first
  const daysIn = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysIn }, (_, i) => isoDate(new Date(month.getFullYear(), month.getMonth(), i + 1)))];
  const covered = start ? myShifts.filter(s => s.date >= start && s.date <= last && s.date >= today && !s.offered && !s.offerPending) : [];
  const fmtDay = iso => { const d = parseISO(iso); return `${FULL_DAY[DAY_NAMES[d.getDay()].slice(0, 3)]}, ${FULL_MONTH[d.getMonth()]} ${d.getDate()}`; };
  const nDays = start ? daysCounted(start, last) : 0;
  const total = Math.round(Number(hours || 0) * nDays * 2) / 2;
  const sendingRef = useRef(false);   // two quick clicks send one request
  const send = () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    onSend({ start, end: last, hours: total, hoursPerDay: Number(hours), type, reason: reason.trim(), coverShifts: covered.map(s => ({ office: s._office, weekKey: s._weekKey || weekKey, shiftId: s.id })) });
  };
  return (
    ReactDOM.createPortal(<div className="tc-back" onClick={onClose}>
    <div className="card tc" role="dialog" aria-label="Request Time Off" onClick={e => e.stopPropagation()}>
      <div className="tc-top"><h2>Request Time Off</h2><button className="tc-close" aria-label="Close" title="Close" onClick={onClose}><Icon name="x" style={{ width: 16, height: 16 }} /></button></div>
      <div className="tc-body">
      <div className="tc-hd">
        <button className="btn btn-quiet tc-nav" aria-label="Previous month" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() - 1, 1))}><Icon name="chevron" style={{ width: 13, height: 13, transform: 'rotate(180deg)' }} /></button>
        <b>{FULL_MONTH[month.getMonth()]} {month.getFullYear()}</b>
        <button className="btn btn-quiet tc-nav" aria-label="Next month" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() + 1, 1))}><Icon name="chevron" style={{ width: 13, height: 13 }} /></button>
      </div>
      <div className="tc-grid" onPointerDown={onGridDown} onPointerMove={onGridMove}>
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => <span key={d} className="tc-dow">{d}</span>)}
        {cells.map((iso, i) => iso ? (
          <button key={iso} data-iso={iso}
            className={'tc-d' + (iso === today ? ' today' : '') + (start && iso >= start && iso <= last ? ' in' : '') + (iso === start || iso === last ? ' edge' : '')
              + (iso === start ? ' r-first' : '') + (iso === last ? ' r-last' : '') + (i % 7 === 0 ? ' c-first' : '') + (i % 7 === 6 ? ' c-last' : '')
              + (myShifts.some(s => s.date === iso) ? ' work' : '')}>
            {parseISO(iso).getDate()}
          </button>
        ) : <span key={'b' + i} />)}
      </div>
      <div className={"tc-sel" + (start ? "" : " empty")}><span>{start ? (last === start ? fmtDay(start) : `${fmtDay(start)} – ${fmtDay(last)}`) : 'Pick a day, or a first and last day'}</span>{start && total > 0 && <small>{total} {total === 1 ? 'hour' : 'hours'} total</small>}</div>
      <div className="tc-f">
        <label><span>Type</span><select value={type} onChange={e => setType(e.target.value)}>{types.map(t => <option key={t}>{t}</option>)}</select></label>
        <label><span>Hours per day</span><input type="number" min="0.5" max="8" step="0.5" value={hours} onChange={e => { const v = e.target.value; setHours(v === '' ? '' : String(Math.min(8, Number(v)))); }} /></label>
      </div>
      <label className="tc-r"><span>Reason (optional)</span><textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} /></label>
      {covered.length > 0 && <div className="tc-cov">Also requests coverage for your {covered.length === 1 ? 'shift' : 'shifts'} on {covered.map(s => fmtDay(s.date)).join(', ')}</div>}
      {err && <div className="tc-err">{err}</div>}
      </div>
      <div className="tc-btns">
        <button className="btn btn-quiet" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={() => { if (!start) return; if (!(Number(hours) > 0)) { setErr('Enter the hours per day.'); return; } send(); }}>{start ? 'Send Request' : 'Select Days'}</button>
      </div>
    </div>
    </div>, document.body)
  );
}

/* The page: the schedule everyone reads, and the builder for anyone who may schedule.
   With no scheduling permission there is one view and no tab bar. */
function SchedulePage({ me, access }) {
  const canBuild = !!(access && access.caps && access.caps.schedule) && editableOffices(me, access).length > 0;
  const [tab, setTab] = useState(() => { const t = window.PD_RETURN_TAB; window.PD_RETURN_TAB = null; return t === 'builder' ? 'builder' : 'schedule'; });   // coming back from an employee record reopens the builder
  const [leaveTo, setLeaveTo] = useState(null);
  // leaving the Builder with unpublished edits asks first; the edits are kept either way
  const pickTab = (id) => { if (tab === 'builder' && id !== 'builder' && PD_DRAFTS.hasAny()) setLeaveTo(id); else setTab(id); };
  if (!canBuild) return <ScheduleRead me={me} access={access} />;
  const Tab = ({ id, children }) => (
    <button onClick={() => pickTab(id)} style={{ border: 'none', background: 'none', padding: '9px 2px', margin: 0, cursor: 'pointer', fontSize: 14.5, fontWeight: 700, fontFamily: 'var(--font-display)',
      color: tab === id ? 'var(--accent-strong)' : 'var(--ink-3)', borderBottom: '2.5px solid ' + (tab === id ? 'var(--accent)' : 'transparent') }}>{children}</button>
  );
  return (
    <div>
      <div style={{ display: 'flex', gap: 20, borderBottom: '1px solid var(--line)', marginBottom: 18 }}>
        <Tab id="schedule">Schedule</Tab>
        <Tab id="builder">Builder</Tab>
      </div>
      {tab === 'schedule' ? <ScheduleRead me={me} access={access} /> : <Scheduler me={me} access={access} />}
      {leaveTo && <LeaveDraftsDialog onStay={() => setLeaveTo(null)} onLeave={() => { setTab(leaveTo); setLeaveTo(null); }} />}
    </div>
  );
}

Object.assign(window, { ScheduleRead, SchedulePage, TimeOffCal });
