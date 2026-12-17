/* scheduleread.jsx — THE schedule: the published week for every office, everyone's shifts,
   readable by everyone, plus the personal actions that used to live on a separate page —
   your note, offering a shift you can't work, claiming an offered one, and requesting time off.
   It is a clone of the builder (scheduler.jsx) with every editing control removed, so the
   grid, week/office/view controls and phone layout match exactly. Only weeks a manager has
   published are ever shown; the server strips other people's shift notes and never sends a
   draft.

   It is a clone on purpose: the builder is not modified to serve two jobs.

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
  const [weekKey, setWeekKey] = useState(() => thisWeekKey());
  const [view, setView] = useState('dept');
  const [pickDay, setPickDay] = useState(null);   // the day whose team is shown
  const [pickOffice, setPickOffice] = useState(null);   // the location shown; null = where you work that day
  const [coverMode, setCoverMode] = useState(false);    // picking shifts for a coverage request
  const [coverSel, setCoverSel] = useState([]);         // shift ids picked
  const [hint, setHint] = useState(null);               // { date, text, n } — why a day can't be picked
  const [calOpen, setCalOpen] = useState(false);        // the time-off calendar
  const [typeMenu, setTypeMenu] = useState(false);      // the one question the week view asks: which type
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
  const [dept, setDept] = useState('');           // '' = every department
  const [collapsed, setCollapsed] = useState({}); // 'office|dept' → true
  const [boOpen, setBoOpen] = useState(false);
  const [confirmClaim, setConfirmClaim] = useState(null); // shift pending claim confirm
  const [toast, setToast] = useState(null);
  /* phone layout (see useSchedFit in schedgrid.jsx): which day is showing */
  const fit = useSchedFit();
  const narrow = fit.narrow;
  const [mDay, setMDay] = useState(null);       // ISO date | null = auto (today, else Mon)
  /* ok = false shows the message as a refusal, not with the success check */
  const flash = (m, ok = true) => { setToast({ m, ok }); setTimeout(() => setToast(null), 3200); };

  const days = useMemo(() => weekDaysFor(weekKey), [weekKey]);   // the phone layout's week
  /* the desktop week, Sunday to Saturday. When the stored week starts on another day, its
     Sunday lives in the week before, so both weeks are read. */
  const sunKey = sundayOf(weekKey);
  const wkDays = useMemo(() => weekDaysFor(sunKey), [sunKey]);
  const readKeys = sunKey < weekKey ? [addWeeks(weekKey, -1), weekKey] : [weekKey];
  /* on a Sunday, when the stored week starts Monday, today belongs to next week's Sunday-first view */
  useEffect(() => { if (!narrow) setWeekKey(sundayWeekKey()); }, []);
  const search = '';
  const roster = useMemo(() => {
    let r = offices.flatMap(o => officeRoster(o, schedAll()));
    if (dept) r = r.filter(p => p.dept === dept);
    return r;
  }, [offices, dept]);
  const multi = offices.length > 1;
  const allRoster = useMemo(() => offices.flatMap(o => officeRoster(o, schedAll())), [offices]);
  /* every department present across the selected offices — "only the Dental Assistants
     in the offices I pick", which the name-only search box could never do */
  const DEPTS = useMemo(() => [...new Set(allRoster.map(p => p.dept).filter(Boolean))].sort(), [allRoster]);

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
  const myNext = useMemo(() => {
    const today = isoDate(new Date());
    return myShifts.slice().sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).find(s => s.date >= today) || null;
  }, [myShifts]);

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
  /* the offer/withdraw/claim-pending controls rendered under the viewer's own shift chip */
  const myShiftActions = (s) => {
    if (s.empId !== me.id) return null;
    if (s.offered) {
      return pendingClaimIds.has(s.id)
        ? <span style={{ display: 'block', marginTop: 5, fontSize: 10.5, color: 'var(--ink-3)' }}>claim awaiting manager</span>
        : <button onClick={(e) => { e.stopPropagation(); retract(s); }} className="btn btn-quiet" style={{ marginTop: 5, padding: '3px 9px', fontSize: 11, width: '100%', justifyContent: 'center' }}>Withdraw offer</button>;
    }
    if (pendingOfferIds.has(s.id)) return <span style={{ display: 'block', marginTop: 5, fontSize: 10.5, color: 'var(--ink-3)' }}>offer awaiting manager</span>;
    if (!s.open) return <button onClick={(e) => { e.stopPropagation(); offer(s); }} className="btn btn-ghost" style={{ marginTop: 5, padding: '3px 9px', fontSize: 11, width: '100%', justifyContent: 'center' }}>Can’t work — offer it</button>;
    return <span style={{ display: 'block', marginTop: 5, fontSize: 10.5, fontWeight: 700, color: 'oklch(0.45 0.12 65)' }}>Up for grabs — yours until a claim is approved</span>;
  };


  /* ---- row groups ----
     Dept view: one group per office+department ("Clinical Team — Islandia").
     Membership = everyone whose HOME office is that office (so unscheduled people
     have a row to click) PLUS anyone with a shift AT that office this week, even
     if their home is elsewhere — each row shows only that office's shifts. */
  const rows = useMemo(() => {
    const list = roster;
    if (view === 'person') {
      const seen = new Set();
      const people = list.filter(p => seen.has(p.id) ? false : seen.add(p.id)).sort((a, b) => a.name.localeCompare(b.name));
      return [{ office: null, dept: null, people }];
    }
    const all = schedAll();
    const q = search.trim().toLowerCase();
    const groups = {};
    const put = (office, p) => {
      const k = office + '|' + p.dept;
      groups[k] = groups[k] || { office, dept: p.dept, people: [] };
      if (!groups[k].people.some(x => x.id === p.id)) groups[k].people.push(p);
    };
    list.forEach(p => put(p.office, p));
    /* guests: scheduled at an office that isn't their home */
    shifts.forEach(s => {
      if (!s.empId) return;
      const e = all.find(x => x.id === s.empId);
      if (!e || (e.loc || e.location) === s._office) return;
      if (q && !(e.name || '').toLowerCase().includes(q)) return;
      const d = e.department || 'Unassigned';
      if (dept && d !== dept) return;   /* guests obey the department filter too */
      put(s._office, { id: e.id, name: e.name, dept: d, office: s._office });
    });
    return Object.values(groups)
      .sort((a, b) => a.dept.localeCompare(b.dept) || a.office.localeCompare(b.office))
      .map(g => ({ ...g, people: g.people.sort((a, b) => a.name.localeCompare(b.name)) }));
  }, [roster, view, shifts, dept]);

  /* dept view rows show only that group's office; person view shows all selected */
  const cellShifts = (pid, date, office) => shifts.filter(s => s.empId === pid && s.date === date && (!office || s._office === office));

  const openLane = useMemo(() => shifts.filter(s => !s.empId), [shifts]);
  const openOn = (date) => openLane.filter(s => s.date === date);
  /* approved time off — shown only on the person's own row */
  const boFor = (pid, date) => pid === me.id && timeOff.some(t => t.dates.includes(date));
  const colTemplate = `${fit.name}px repeat(7, minmax(${fit.day}px, 1fr))`;

  const toggleOffice = (o) => setOffices(cur => cur.length === OFFICES.length ? [o] : cur.includes(o) ? (cur.length > 1 ? cur.filter(x => x !== o) : cur) : [...cur, o]);

  /* ================= PHONE LAYOUT =================
     A separate render path, reached only when useSchedFit() says the week grid cannot fit. The desktop
     return below is untouched: same state, same handlers. One axis at a
     time — a week strip picks the day, the body lists that day's people in one column.
     Everything here is namespaced .schm-* in styles.css so it cannot reach the desktop. */
  if (narrow) {
    const today = isoDate(new Date());
    const dayISO = mDay && days.some(d => d.date === mDay) ? mDay
      : (days.some(d => d.date === today) ? today : days[0].date);
    const dayShifts = (pid, office) => cellShifts(pid, dayISO, office);
    const nOn = iso => shifts.filter(s => s.date === iso && !s.open).length;
    const nOpenOn = iso => shifts.filter(s => s.date === iso && (s.open || s.offered)).length;
    const dayGroups = rows.map(g => {
      const people = g.people.map(p => ({ p, list: dayShifts(p.id, g.office) }));
      return { ...g, on: people.filter(x => x.list.length), off: people.filter(x => !x.list.length) };
    }).filter(g => g.on.length || g.off.length);
    const dayTotal = dayGroups.reduce((a, g) => a + g.on.reduce((b, x) => b + x.list.filter(s => !s.open).length, 0), 0);
    const dayHrs = Math.round(dayGroups.reduce((a, g) => a + g.on.reduce((b, x) => b + x.list.reduce((c, s) => c + (s.open ? 0 : shiftHrs(s)), 0), 0), 0) * 10) / 10;

    return (
      <StepShell icon="grid" title="Schedule">

        {/* Week: name, back, forward, refresh, time off. No menus anywhere on this
           screen — nothing here writes to the schedule except your own offer or claim. */}
        <SchedWeekRow weekKey={weekKey} setWeekKey={setWeekKey} onRefresh={load} />

        <div className="schm-acts">
          <button onClick={() => setBoOpen(true)}>Request time off</button>
        </div>

        <SchedOfficeChips OFFICES={OFFICES} offices={offices} setOffices={setOffices} toggleOffice={toggleOffice} />

        <SchedViewChips view={view} setView={setView} />

        {/* a button per department becomes a wall once there are more than a few, and this
            screen already stacks several control rows — one picker instead */}
        <SchedRolePick DEPTS={DEPTS} dept={dept} setDept={setDept} />

        <div className="schr-next">
          {myNext ? (
            <>
              <span className="schr-next-lbl">Your next shift</span>
              <b>{myNext.date === isoDate(new Date()) ? 'Today' : myNext.date} · {shiftRange(myNext)}</b>
              <span className="mono">{shiftHrs(myNext)}h · {myNext._office}</span>
            </>
          ) : <span className="schr-next-lbl">Nothing scheduled for you this week</span>}
        </div>

        {/* the week, as seven tap targets — the second axis without rendering it */}
        <SchedDayStrip days={days} dayISO={dayISO} today={today} nOn={nOn} nOpenOn={nOpenOn} setMDay={setMDay} />

        <div className="schm-status">
          <span className="mono schm-status-tot">{dayTotal} today · {dayHrs}h</span>
        </div>

        {openOn(dayISO).length > 0 && (
          <div className="schm-group">
            <div className="schm-group-head" style={{ background: 'var(--warn-soft)', color: 'oklch(0.42 0.11 60)' }}>
              <Icon name="bell" style={{ width: 13, height: 13, flex: 'none' }} />
              <span>Unassigned</span>
              <small>{openOn(dayISO).length} unassigned</small>
            </div>
            {openOn(dayISO).map(s2 => (
              <div key={s2.id} className="schm-row" style={{ borderLeftColor: 'var(--warn)' }}>
                <span className="schm-row-txt">
                  <span className="schm-row-name">Unassigned</span>
                  <span className="schm-row-time mono">{shiftRange(s2)}</span>
                  <span className="schm-row-sub">{shiftHrs(s2)}h{multi ? ' · ' + s2._office : ''}</span>
                  {s2.note && <span className="schm-row-note"><Icon name="chat" style={{ width: 11, height: 11, flex: 'none' }} /> {s2.note}</span>}
                </span>
              </div>
            ))}
          </div>
        )}

        {loading ? <div className="schm-empty">Loading…</div> : dayGroups.length === 0 ? (
          <div className="schm-empty">No one on the roster for this selection.</div>
        ) : dayGroups.map(g => {
          const gk = g.office + '|' + g.dept;
          const closed = !!collapsed[gk];
          const hue = deptHue(g.dept || 'Unassigned');
          return (
            <div className="schm-group" key={gk || 'all'}>
              <button className="schm-group-head" onClick={() => setCollapsed(c => ({ ...c, [gk]: !closed }))}
                style={{ background: `color-mix(in oklab, oklch(0.65 0.1 ${hue}) 8%, var(--surface))`, color: `color-mix(in oklab, oklch(0.5 0.13 ${hue}) 70%, var(--ink))` }}>
                <Icon name="chevron" style={{ width: 13, height: 13, flex: 'none', transform: closed ? 'none' : 'rotate(90deg)', transition: 'transform .12s' }} />
                <span>{g.dept ? `${g.dept}${multi ? ' — ' + g.office : ''}` : (multi ? offices.length + ' offices' : offices[0])}</span>
                <small>{g.on.length} on{g.off.length ? ` · ${g.off.length} off` : ''}</small>
              </button>
              {!closed && (
                <>
                  {g.on.map(({ p, list }) => list.map(s => {
                    const bo = boFor(p.id, dayISO);
                    const mine = p.id === me.id;
                    return (
                      <div key={s.id} className="schm-row"
                        style={{ borderLeftColor: s.open ? 'var(--warn)' : s.offered ? 'oklch(0.6 0.16 320)' : s.pub ? 'oklch(0.55 0.14 150)' : `oklch(0.58 0.14 ${hue})` }}>
                        <Avatar name={p.name} size={38} style={{ background: `linear-gradient(150deg, oklch(0.7 0.1 ${deptHue(p.dept)}), oklch(0.55 0.12 ${deptHue(p.dept)}))` }} />
                        <span className="schm-row-txt">
                          <span className="schm-row-name">{p.name}{mine ? ' · you' : ''}</span>
                          <span className="schm-row-time mono">{shiftRange(s)}</span>
                          <span className="schm-row-sub">
                            {s.open ? (s.empId ? 'Up for grabs' : 'Unassigned') : s.offered ? 'Offered for swap' : `${shiftHrs(s)}h`}
                            {multi ? ` · ${s._office}` : ''}{bo ? ' · time off' : ''}
                          </span>
                          {s.note && <span className="schm-row-note"><Icon name="chat" style={{ width: 11, height: 11, flex: 'none' }} /> {s.note}</span>}
                          {mine && myShiftActions(s)}
                        </span>
                      </div>
                    );
                  }))}
                  {g.off.length > 0 && (
                    <div className="schm-off">
                      {g.off.map(({ p }) => (
                        <span key={p.id} className={boFor(p.id, dayISO) ? 'bo' : ''}
                          title={boFor(p.id, dayISO) ? 'Approved time off — this person can’t work this day' : 'Not scheduled'}>
                          {p.name}{boFor(p.id, dayISO) ? ' ⃰' : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}

        {board.length > 0 && (
          <div className="schm-group">
            <div className="schm-group-head" style={{ background: 'oklch(0.96 0.04 320)', color: 'oklch(0.45 0.15 320)' }}>
              <Icon name="refresh" style={{ width: 13, height: 13, flex: 'none' }} />
              <span>Up for grabs this week</span>
            </div>
            {board.sort((a, b) => a.date.localeCompare(b.date)).map(s => {
              const owner = schedAll().find(e => e.id === s.empId);
              const claimed = pendingClaimIds.has(s.id);
              return (
                <div key={s.id + s._office} className="schm-row">
                  <span className="schm-row-txt">
                    <span className="schm-row-name">{s.date} · {shiftRange(s)}</span>
                    <span className="schm-row-sub">{s.empId ? `${owner ? owner.name + "'s shift, " : ''}up for grabs` : 'Unassigned'} · {s._office}</span>
                  </span>
                  {claimed ? <span className="badge badge-warn" style={{ fontSize: 10.5 }}>claim pending</span> :
                    <button className="btn btn-primary" style={{ padding: '4px 13px', fontSize: 12 }} onClick={() => startClaim(s)}>Claim</button>}
                </div>
              );
            })}
          </div>
        )}

        {toast && (
          <div className="fade-in" style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', zIndex: 95, background: 'var(--ink)', color: 'var(--surface)', padding: '11px 20px', borderRadius: 'var(--r-pill)', fontSize: 13.5, fontWeight: 600, boxShadow: 'var(--shadow-lg)', display: 'flex', alignItems: 'center', gap: 9 }}>
            <Icon name={toast.ok ? 'check' : 'x'} style={{ width: 16, height: 16, color: toast.ok ? 'oklch(0.8 0.13 155)' : 'var(--warn)' }} /> {toast.m}
          </div>
        )}

        {boOpen && <TimeOffDialog flash={flash} onClose={() => setBoOpen(false)} />}
        {confirmClaim && <ClaimConfirm confirmClaim={confirmClaim} onCancel={() => setConfirmClaim(null)} onClaim={() => claim(confirmClaim.shift)} />}
      </StepShell>
    );
  }

  return (
    <StepShell icon="grid" title={<>Schedule<span className="h1-who">for {me.name}</span></>}
      aside={<div className="sched-aside" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', minWidth: 0, flex: '0 1 auto' }}><div className="wknav" style={{ height: 42, display: 'flex', alignItems: 'center' }}><SchedWeekNav weekKey={weekKey} setWeekKey={setWeekKey} label={weekLabel(sunKey)} home={sundayWeekKey()} /></div>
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
                {TIMEOFF_TYPES_NOW().map(t => <button key={t} role="menuitem" onClick={async () => {
                  const picked = allShifts.filter(s => coverSel.includes(s.id));
                  const mins = x => { const [h, m] = String(x).split(':').map(Number); return h * 60 + (m || 0); };
                  try {
                    for (const s of picked) await submitApproval('timeoff', { start: s.date, end: s.date, hours: Math.min(8, (mins(s.end) - mins(s.start)) / 60), type: t, reason: '', coverShifts: [{ office: s._office, weekKey: s._weekKey || weekKey, shiftId: s.id }] });
                    flash(`Time off requested for ${picked.length} ${picked.length === 1 ? 'day' : 'days'}`);
                  } catch (e) { flash(e.message, false); }
                  setTypeMenu(false); setCoverMode(false); setCoverSel([]);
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
          {calOpen && <TimeOffCal myShifts={myShifts} onClose={() => setCalOpen(false)} onSent={(n) => { flash(n ? `Time off requested · coverage requested for ${n} ${n === 1 ? 'shift' : 'shifts'}` : 'Time off requested'); setCalOpen(false); }} weekKey={sunKey} />}
        </div>
      </div>}>

      {/* her week first — one line per day, short enough that the office grid stays in view */}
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
        const offerCtl = s => {
          if (s.date < todayISO) return null;
          const stop = fn => e => { e.stopPropagation(); fn(s); };
          if (s.offered) return pendingClaimIds.has(s.id) ? <span className="cr-st">Claimed · awaiting approval</span> : <button className="btn btn-quiet cr-btn" onClick={stop(retract)}>Cancel request</button>;
          if (pendingOfferIds.has(s.id)) return <span className="cr-st">Coverage requested</span>;
          return <button className="btn btn-ghost cr-btn" onClick={stop(offer)}>Request coverage</button>;
        };
        return (
          <>
            <div className={"wk" + (coverMode ? " picking" : "") + (shownWeek.length > 5 ? " seven" : "")} style={{ gridTemplateColumns: `repeat(${shownWeek.length}, minmax(0, 1fr))` }}>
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
                      : [...new Set(list.map(s => s._office))].map(o => <span key={o} className={o !== me.loc ? 'away' : ''}>{o}</span>)}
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
                <div className="card tp">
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
        <div className="card cr-open">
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

      {boOpen && <TimeOffDialog flash={flash} onClose={() => setBoOpen(false)} />}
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

/* the bell's time-off request form, opened from the Schedule tab */
/* Monday-to-Friday days from start to end, both included (YYYY-MM-DD) */
function weekdaysBetween(start, end) {
  let n = 0;
  for (let t = Date.parse(start + 'T00:00:00Z'), last = Date.parse(end + 'T00:00:00Z'); t <= last; t += 86400000) {
    const dow = new Date(t).getUTCDay();
    if (dow !== 0 && dow !== 6) n++;
  }
  return n;
}

/* a time-off request: first and last day, hours, type and an optional reason */
const TIMEOFF_TYPES = ['Vacation', 'Sick', 'Unpaid', 'Bereavement'];
function TimeOffForm({ onDone, onCancel, flash }) {
  const [f, setF] = useState({ type: 'Vacation', start: '', end: '', hours: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const inp = { width: '100%', padding: '9px 11px', borderRadius: 'var(--r-md)', border: '1.5px solid var(--line)', fontSize: 13.5, background: 'var(--surface)', color: 'var(--ink)', outline: 'none', fontFamily: 'var(--font-body)' };
  const lab = { fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--ink-3)', marginBottom: 5 };
  const days = f.start && f.end && f.end >= f.start ? Math.round((Date.parse(f.end) - Date.parse(f.start)) / 86400000) + 1 : 0;
  // hours follow the dates (8 for each weekday) until the person types their own
  const setDates = (patch) => setF(cur => { const n = { ...cur, ...patch }; const h = n.start && n.end && n.end >= n.start ? weekdaysBetween(n.start, n.end) * 8 : 0; return cur.hoursTyped ? n : { ...n, hours: h ? String(h) : '' }; });
  const endBeforeStart = f.start && f.end && f.end < f.start;
  const ok = days > 0 && Number(f.hours) > 0 && !busy;
  const [err, setErr] = useState('');
  const send = () => {
    setBusy(true); setErr('');
    submitApproval('timeoff', { start: f.start, end: f.end, hours: Number(f.hours), type: f.type, reason: f.reason.trim() })
      .then(() => { flash && flash('Time-off request sent to your manager.'); onDone && onDone(); })
      .catch(e => { setBusy(false); setErr('Couldn’t send the request: ' + ((e && e.message) || 'error')); });
  };
  return (
    <div className="card" style={{ padding: 14, marginBottom: 12, borderColor: 'var(--accent)', background: 'var(--accent-softer)' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9, marginBottom: 9 }}>
        <label><div style={lab}>First day</div><input type="date" value={f.start} onChange={e => setDates({ start: e.target.value, end: f.end || e.target.value })} style={inp} /></label>
        <label><div style={lab}>Last day</div><input type="date" value={f.end} min={f.start || undefined} onChange={e => setDates({ end: e.target.value })} style={inp} /></label>
        <label><div style={lab}>Type</div>
          <select value={f.type} onChange={e => setF({ ...f, type: e.target.value })} style={{ ...inp, appearance: 'auto' }}>{TIMEOFF_TYPES_NOW().map(t => <option key={t}>{t}</option>)}</select></label>
        <label><div style={lab}>Hours</div><input type="number" min="1" step="0.5" value={f.hours} onChange={e => setF({ ...f, hours: e.target.value, hoursTyped: e.target.value !== '' })} style={inp} /></label>
      </div>
      {endBeforeStart && <div style={{ fontSize: 12, color: 'var(--danger)', marginBottom: 8 }}>The last day is before the first day.</div>}
      {days > 0 && !(Number(f.hours) > 0) && <div style={{ fontSize: 12, color: 'var(--danger)', marginBottom: 8 }}>Enter the hours.</div>}
      <textarea value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} rows={2} placeholder="Reason (optional)" style={{ ...inp, resize: 'vertical' }} />
      {err && <div style={{ fontSize: 12.5, color: 'var(--danger)', marginTop: 9 }}>{err}</div>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
        <button className="btn btn-quiet" style={{ padding: '6px 12px', fontSize: 13 }} onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" style={{ padding: '6px 14px', fontSize: 13 }} disabled={!ok} onClick={send}><Icon name="check" /> {busy ? 'Sending…' : 'Send request'}</button>
      </div>
    </div>
  );
}

function TimeOffDialog({ flash, onClose }) {
  return (
    <>
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'oklch(0.2 0.02 230 / 0.4)', zIndex: 80 }} />
      <div className="fade-in" style={{ position: 'fixed', top: '3vh', left: 0, right: 0, margin: '0 auto', maxHeight: '94vh', overflowY: 'auto', zIndex: 81, width: 'min(440px, calc(100vw - 32px))' }}>
        <h3 style={{ fontSize: 16, margin: '0 0 8px', color: '#fff' }}>Request time off</h3>
        <TimeOffForm flash={flash} onCancel={onClose} onDone={onClose} />
      </div>
    </>
  );
}

/* Request time off: pick a day or a range on the calendar, then the type, hours and an
   optional reason. Days you are scheduled in the range also get a coverage request. */
function TimeOffCal({ myShifts, onClose, onSent, weekKey }) {
  const types = TIMEOFF_TYPES_NOW();
  const today = isoDate(new Date());
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [start, setStart] = useState(null);
  const [end, setEnd] = useState(null);
  const [type, setType] = useState(types[0]);
  const [hours, setHours] = useState('8');
  const [typed, setTyped] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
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
  const send = async () => {
    setBusy(true); setErr('');
    try {
      await submitApproval('timeoff', { start, end: last, hours: total, hoursPerDay: Number(hours), type, reason: reason.trim(), coverShifts: covered.map(s => ({ office: s._office, weekKey: s._weekKey || weekKey, shiftId: s.id })) });
      onSent(covered.length);
    } catch (e) { setBusy(false); setErr('Couldn’t send the request: ' + ((e && e.message) || 'error')); }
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
        <button className="btn btn-primary" disabled={busy} onClick={() => { if (!start) return; if (!(Number(hours) > 0)) { setErr('Enter the hours per day.'); return; } send(); }}>{busy ? 'Sending…' : start ? 'Send Request' : 'Select Days'}</button>
      </div>
    </div>
    </div>, document.body)
  );
}

/* The page: the schedule everyone reads, and the builder for anyone who may schedule.
   With no scheduling permission there is one view and no tab bar. */
function SchedulePage({ me, access }) {
  const canBuild = !!(access && access.caps && access.caps.schedule) && editableOffices(me, access).length > 0;
  const [tab, setTab] = useState('schedule');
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

Object.assign(window, { ScheduleRead, SchedulePage, TimeOffForm, TimeOffCal });
