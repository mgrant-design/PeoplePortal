/* app.jsx — secure, role-based People Portal shell. Login-gated; nav + views adapt to access. */

const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "style": "clinical",
  "accentHue": 220,
  "density": "regular",
  "lang": "en",
  "rileyVoice": true
}/*EDITMODE-END*/;

function Logo() {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d={ICON.tooth} fill="currentColor" stroke="none" />
    </svg>
  );
}

const FLAG_DEFS = [
  { id: 'scheduler', label: 'Scheduling', group: 'Modules' },
  { id: 'timeclock', label: 'Time clock', group: 'Modules' },
  { id: 'reviews', label: 'Performance reviews', group: 'Modules' },
  { id: 'offboarding', label: 'Offboarding', group: 'Modules' },
  { id: 'offices', label: 'Offices', group: 'Modules' },
  { id: 'reports', label: 'Reports', group: 'Modules' },
  { id: 'ask', label: 'Ask Riley assistant', group: 'Modules' },
  { id: 'askhr', label: 'Ask HR advisor (management)', group: 'Modules' },
  { id: 'library', label: 'Learning Library', group: 'Modules' },
  { id: 'scrubs', label: 'Uniform ordering', group: 'Modules' },
  { id: 'applicants', label: 'Applicant tracking (hiring) — management', group: 'Modules' },
  { id: 'paychex', label: 'Paychex integration — payroll sync, export & pay rules', group: 'Integrations', note: 'Phase 2 · enable when Paychex API is live' },
];
const FLAG_DEFAULTS = window.PD_ACCESS_RULES.FEATURE_DEFAULTS;
const VIEW_FLAG = { ask: 'ask', askhr: 'askhr', library: 'library', scrubs: 'scrubs', timeclock: 'timeclock', reviews: 'reviews', rileysettings: 'ask', scheduler: 'scheduler', offboarding: 'offboarding', offices: 'offices', reports: 'reports', applicants: 'applicants', applicantmail: 'applicants' };

function ComingSoon({ label }) {
  return (
    <div className="fade-in" style={{ display: 'grid', placeItems: 'center', minHeight: '50vh' }}>
      <div className="card" style={{ padding: 'clamp(28px,5vw,48px)', textAlign: 'center', maxWidth: 440 }}>
        <div style={{ width: 52, height: 52, borderRadius: 14, margin: '0 auto 14px', background: 'var(--accent-soft)', color: 'var(--accent-strong)', display: 'grid', placeItems: 'center' }}><Icon name="lock" style={{ width: 26, height: 26 }} /></div>
        <h2 style={{ fontSize: 20 }}>{label} is turned off</h2>
      </div>
    </div>
  );
}

const NAV = [
  { id: 'dashboard', label: 'Dashboard', show: () => true },
  { id: 'applicants', label: 'Applicants', show: a => a.caps.recruiting, flag: 'applicants' },
  { id: 'onboarding', label: 'Onboarding', show: a => a.caps.onboardStatus },
  { id: 'people', label: 'People', show: () => true },
  { id: 'scheduler', label: 'Schedule', show: () => true, flag: 'scheduler' },
  { id: 'timeclock', label: 'Time clock', show: () => true, flag: 'timeclock' },
  { id: 'library', label: 'Learning', show: () => true, flag: 'library' },
  { id: 'scrubs', label: 'Uniforms', show: () => true, flag: 'scrubs' },
  { id: 'reviews', label: 'Reviews', show: () => true, flag: 'reviews' },
  { id: 'reports', label: 'Reports', show: a => a.caps.reports, flag: 'reports' },
  { id: 'rileysettings', label: 'Riley settings', show: a => a.flags.isAdmin, flag: 'ask' },
  { id: 'offboarding', label: 'Offboarding', show: a => a.caps.offboardView, flag: 'offboarding' },
  { id: 'offices', label: 'Offices', show: a => a.caps.offices, flag: 'offices' },
  { id: 'organization', label: 'Organization', show: a => a.caps.manageUsers },
  { id: 'security', label: 'Permissions', show: a => a.caps.manageUsers },
  { id: 'appaccess', label: 'App & report security', show: a => a.caps.manageUsers },
  { id: 'modules', label: 'Modules', show: a => a.caps.manageUsers },
  { id: 'outbox', label: 'Outbox', show: a => a.caps.outbox },
  { id: 'feedback', label: 'Roadmap', show: a => a.caps.feedbackView },
  { id: 'ask', label: 'Ask Riley', show: () => true, flag: 'ask' },
  { id: 'askhr', label: 'Ask HR', show: a => a.caps.askHR, flag: 'askhr' },
];

/* Flat "all pages" nav (the default). Everyday pages render as a single horizontally
   scrollable bar; the management-only pages collapse into an "Admin" dropdown that only
   appears for management-level access (supervisor and up). Built from the same NAV ids. */
const FLAT_MAIN_IDS = ['dashboard', 'applicants', 'onboarding', 'people', 'timeclock', 'scheduler', 'library', 'reviews', 'reports', 'offboarding', 'scrubs', 'feedback'];
const FLAT_ADMIN_IDS = ['security', 'appaccess', 'modules', 'organization', 'offices', 'rileysettings', 'outbox'];

/* Grouped/compressed top nav. Direct items render as a single button; grouped items
   render as a dropdown of their visible children. Built from the same ids/flags as NAV. */
const NAV_GROUPS = [
  { id: 'dashboard', label: 'Home', view: 'dashboard', show: () => true },
  { id: 'g_mywork', label: 'My Work', children: [
    { id: 'scheduler', label: 'Schedule', show: () => true, flag: 'scheduler' },
    { id: 'timeclock', label: 'Time clock', show: () => true, flag: 'timeclock' },
    { id: 'library', label: 'Learning', show: () => true, flag: 'library' },
    { id: 'scrubs', label: 'Uniforms', show: () => true, flag: 'scrubs' },
  ] },
  { id: 'g_people', label: 'People', children: [
    { id: 'people', label: 'People', show: () => true },
    { id: 'applicants', label: 'Applicants', show: a => a.caps.recruiting, flag: 'applicants' },
  ] },
  { id: 'g_manage', label: 'Manage', children: [
    { id: 'onboarding', label: 'Onboarding', show: a => a.caps.onboardStatus },
    { id: 'reviews', label: 'Reviews', show: () => true, flag: 'reviews' },
    { id: 'offboarding', label: 'Offboarding', show: a => a.caps.offboardView, flag: 'offboarding' },
    { id: 'reports', label: 'Reports', show: a => a.caps.reports, flag: 'reports' },
    { id: 'feedback', label: 'Roadmap', show: a => a.caps.feedbackView },
  ] },
  { id: 'g_settings', label: 'Settings', children: [
    { id: 'offices', label: 'Offices', show: a => a.caps.offices, flag: 'offices' },
      { id: 'organization', label: 'Organization', show: a => a.caps.manageUsers },
    { id: 'security', label: 'Permissions', show: a => a.caps.manageUsers },
  { id: 'appaccess', label: 'App & report security', show: a => a.caps.manageUsers },
    { id: 'modules', label: 'Modules', show: a => a.caps.manageUsers },
    { id: 'rileysettings', label: 'Riley settings', show: a => a.flags.isAdmin, flag: 'ask' },
    { id: 'outbox', label: 'Outbox', show: a => a.caps.outbox },
  ] },
];
/* Assistants live in a floating launcher, not the nav bar. */
const ASSISTANTS = [
  { id: 'ask', label: 'Ask Riley', show: () => true, flag: 'ask' },
  { id: 'askhr', label: 'Ask HR', show: a => a.caps.askHR, flag: 'askhr' },
];
function CaretIcon() {
  return <svg className="caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>;
}
function ChatIcon() {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>;
}

/* Admin-only view switcher — preview the portal at a different access level without
   logging out. Mirrors the login-screen dev picker; sets the same override the app
   reads in <App>. Opened by the View as button. */
const VIEW_LEVELS = [
  ['', 'My access', 'Your real permissions (developers: every role at once)'],
  ['admin', 'Admin', 'Everything except pay'],
  ['hr', 'HR & Payroll', 'Company-wide people + payroll'],
  ['leadership', 'Leadership', 'Company-wide view'],
  ['accounting', 'Accounting', 'Payroll + reports'],
  ['manager', 'Manager', 'Own team / direct reports'],
  ['supervisor', 'Supervisor', 'Own team, lighter'],
  ['employee', 'Employee', 'Just their own stuff'],
];

/* The View As menu, top to bottom: your own access; a person to see the portal as; the
   roles, folded away; the phone-size box for checking mobile layouts. */
function ViewSwitcher({ current, onPick, onClose, mobileView, onToggleMobile, people, viewPerson, onPickPerson }) {
  useEffect(() => { const h = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);
  const [q, setQ] = useState('');
  const [rolesOpen, setRolesOpen] = useState(!!current);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? (people || []).filter(p => words.every(w => (p.name + ' ' + p.title).toLowerCase().includes(w))).slice(0, 8) : [];
  const choice = (on, label, sub, onClick, key) => (
    <button key={key} onClick={onClick}
      style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', cursor: 'pointer', borderRadius: 'var(--r-md)', padding: '9px 11px', fontFamily: 'var(--font-body)',
        border: on ? '1.5px solid var(--accent)' : '1px solid var(--line)', background: on ? 'var(--accent-softer)' : 'var(--surface)' }}>
      <span style={{ flex: 1 }}>
        <span style={{ display: 'block', fontWeight: 600, fontSize: 13.5, color: 'var(--ink)' }}>{label}</span>
        {sub && <span style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-3)', marginTop: 1 }}>{sub}</span>}
      </span>
      {on && <Icon name="check" style={{ width: 16, height: 16, color: 'var(--accent-strong)' }} />}
    </button>
  );
  const head = (text) => <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-3)', letterSpacing: '.05em', textTransform: 'uppercase', margin: '14px 2px 6px' }}>{text}</div>;
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 90 }}>
      <div onClick={e => e.stopPropagation()} className="fade-in cust-menu"
        style={{ position: 'fixed', top: 64, right: 'clamp(12px, 2vw, 22px)', width: 'min(300px, 92vw)', background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 16, boxShadow: '0 12px 30px rgba(0,0,0,0.16), 0 30px 70px rgba(0,0,0,0.2)', padding: 16, maxHeight: 'calc(100vh - 80px)', overflowY: 'auto', scrollbarWidth: 'none' }}>
        <div style={{ position: 'relative', marginBottom: 10 }}>
          <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 19, lineHeight: 1.25, textAlign: 'center', padding: '0 22px' }}>View As</div>
          <button onClick={onClose} aria-label="Close" style={{ position: 'absolute', top: -3, right: -3, border: 'none', background: 'none', cursor: 'pointer', color: 'var(--ink-3)', padding: 4 }}><Icon name="x" style={{ width: 16, height: 16 }} /></button>
        </div>

        {choice(!current && !viewPerson, 'My Access', '', () => onPick(''), 'me')}

        {head('A Person')}
        {viewPerson && <div style={{ marginBottom: 6 }}>{choice(true, viewPerson.name, viewPerson.jobTitle || '', () => {}, 'person')}</div>}
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search by Name or Job Title" autoFocus
          style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 'var(--r-md)', border: '1px solid var(--line)', background: 'var(--surface)', color: 'var(--ink)', fontFamily: 'var(--font-body)', fontSize: 13 }} />
        {found.map(p => (
          <button key={p.email} onClick={() => onPickPerson(p.email)}
            style={{ display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer', border: 'none', background: 'none', padding: '7px 4px', fontFamily: 'var(--font-body)', borderBottom: '1px solid var(--line)' }}>
            <span style={{ display: 'block', fontWeight: 600, fontSize: 13, color: 'var(--ink)' }}>{p.name}</span>
            <span style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-3)' }}>{p.title}</span>
          </button>
        ))}
        {words.length > 0 && !found.length && <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 6 }}>No One Found</div>}

        <button onClick={() => setRolesOpen(o => !o)} aria-expanded={rolesOpen}
          style={{ display: 'flex', alignItems: 'center', width: '100%', border: 'none', background: 'none', cursor: 'pointer', padding: 0, fontFamily: 'var(--font-body)' }}>
          <span style={{ flex: 1, textAlign: 'left' }}>{head('A Role')}</span>
          <Icon name="chevron" style={{ width: 14, height: 14, marginTop: 8, color: 'var(--ink-3)', transform: rolesOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }} />
        </button>
        {rolesOpen && <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {VIEW_LEVELS.slice(1).map(([val, label, desc]) => choice(current === val, label, desc, () => onPick(val), val))}
        </div>}

        <div style={{ marginTop: 14 }}>{choice(mobileView, 'Mobile View', '', () => onToggleMobile(!mobileView), 'mobile')}</div>
      </div>
    </div>
  );
}

/* Fetch the caller's scoped roster into window.HRDATA and rebuild rbac's derived data. */
async function loadRoster() {
  const data = await pdApi('/api/roster');
  window.HRDATA = data;
  if (typeof window.PD_REBUILD_HRDATA === 'function') window.PD_REBUILD_HRDATA();
  return data;
}

/* A link opens the portal on the page it is about: /schedule (a text message) on the
   Schedule page, /requests on the panel that lists the person's requests, /todo (the daily
   Google Chat message) on the panel's To Do, and
   /onboarding/<run>/<step> (the onboarding Chat card) on that hire's run at that step.
   The address goes back to the portal's own once it is read, and the page is remembered
   through sign-in. (api/_shared/texts.js and api/_shared/onboardingcard.js write these links.) */
let pdLinkPage = (() => {
  const m = /^\/(schedule|requests|todo)\/?$/.exec(location.pathname) || /^\/(onboarding(?:\/[^/?#]+){0,2})\/?$/.exec(location.pathname);
  let page = m ? decodeURIComponent(m[1]) : null;
  try {
    if (page) { sessionStorage.setItem('pd_link_page', page); history.replaceState(null, '', '/'); }
    else page = sessionStorage.getItem('pd_link_page');
  } catch (e) {}
  return page === 'schedule' || page === 'requests' || page === 'todo' || /^onboarding(\/|$)/.test(page || '') ? page : null;
})();
/* the page a link asked for, handed out once */
function takeLinkPage() {
  const page = pdLinkPage; pdLinkPage = null;
  try { sessionStorage.removeItem('pd_link_page'); } catch (e) {}
  return page;
}
/* 'onboarding/onb-n1/accounts' → { run: 'onb-n1', step: 'accounts' } */
const onboardingLink = (page) => { const p = String(page || '').split('/'); return p[0] === 'onboarding' && p[1] ? { run: p[1], step: p[2] || '' } : null; };

/* who a message to this address stands under in the Outbox: a staff member by their work email */
function outboxKey(email) {
  const at = String(email || '').toLowerCase(), e = at && EMPLOYEES.find(x => [x.workEmail, x.personalEmail].some(v => String(v || '').toLowerCase() === at));
  return e ? String(e.workEmail || at).toLowerCase() : at;
}

function Portal({ me, signedIn, access, realAccess, viewOverride, setViewOverride, viewPerson, people, onPickPerson, onLogout, t, setTweak }) {
  const [linkPage] = useState(takeLinkPage);
  const [view, setView] = useState(linkPage === 'schedule' ? 'scheduler' : /^onboarding/.test(linkPage || '') ? 'onboarding' : 'dashboard');
  const [selectedEmp, setSelectedEmp] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileGroup, setMobileGroup] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const openHelp = () => setHelpOpen(true);
  const closeHelp = () => { setHelpOpen(false); try { localStorage.setItem('pd_help_seen', '1'); } catch (e) {} };
  // feature switches are saved for everyone in the organization settings (admins only)
  const savedFlags = () => {
    const stored = (window.HR && window.HR.flags) || {};
    const out = { ...FLAG_DEFAULTS };
    Object.keys(FLAG_DEFAULTS).forEach(k => { if (typeof stored[k] === 'boolean') out[k] = stored[k]; });
    return out;
  };
  const [flags, setFlags] = useState(savedFlags);
  const [flagSaving, setFlagSaving] = useState(false);
  const setFlag = (id, val) => {
    if (flagSaving) return;
    const n = { ...savedFlags(), [id]: val };
    setFlags(n); setFlagSaving(true);
    // only the switches set away from their defaults are saved, so a later change to a default reaches everyone who never touched it
    const changed = {}; Object.keys(n).forEach(k => { if (FLAG_DEFAULTS[k] !== n[k]) changed[k] = n[k]; });
    saveOrgSection('flags', changed).catch(e => {
      setFlags(savedFlags());
      flash(e.message === 'conflict' ? 'Someone else just changed the modules. Reload and try again.' : 'Couldn’t save the module switch (' + e.message + ')');
    }).finally(() => setFlagSaving(false));
  };
  const flagOn = (id) => flags[id] !== false;
  const [celebs, setCelebs] = useState([]);
  useEffect(() => {
    try {
      const key = 'pd_celeb_' + me.id + '_' + new Date().toDateString();
      if (sessionStorage.getItem(key)) return;
      const c = (typeof getCelebrations === 'function') ? getCelebrations(me) : [];
      if (c.length) { setCelebs(c); sessionStorage.setItem(key, '1'); }
    } catch (e) {}
  }, [me]);
  const [notifOpen, setNotifOpen] = useState(false);
  /* { tab, shiftIds, date }: the request a status on the Schedule page asked to open */
  const [notifTo, setNotifTo] = useState(null);
  useEffect(() => {
    /* the bell is pressed, the panel opens as usual, on Sent, with that request in view */
    const h = (e) => {
      const btn = document.querySelector('.bell-btn');
      if (btn) { btn.classList.remove('bell-press'); void btn.offsetWidth; btn.classList.add('bell-press'); }
      setTimeout(() => { setNotifTo({ tab: 'Sent', shiftIds: (e.detail && e.detail.shiftIds) || [], date: e.detail && e.detail.date }); setNotifOpen(true); }, 208);
    };
    window.addEventListener('pd-open-request', h);
    return () => window.removeEventListener('pd-open-request', h);
  }, []);
  // after sign-in, ask about notifications by text when it is time to (the server decides)
  useEffect(() => {
    if (typeof pdApi !== 'function' || !window.PD_TEXT_POPUP) return;
    pdApi('/api/textprefs').then(r => { if (r && r.ask) window.PD_TEXT_POPUP.open({ mobile: r.mobile }); }).catch(() => {});
  }, []);
  const [openApplicantId, setOpenApplicantId] = useState(null);
  const [openRun, setOpenRun] = useState(null);   // { run, step, n }: the hire a To Do is about
  const [mailOf, setMailOf] = useState(null);   // the applicant whose messages are open
  const [outboxFor, setOutboxFor] = useState('');   // the person the Outbox opens on
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [viewSwitchOpen, setViewSwitchOpen] = useState(false);
  // Tier 3 modules stream in after the dashboard. Until they're ready, any view other
  // than the dashboard shows a brief spinner (see the <main> guard below).
  const [modulesAllReady, setModulesAllReady] = useState(() => !!window.__PD_ALL_DONE);
  useEffect(() => {
    if (modulesAllReady) return;
    let live = true;
    (window.__PD_MODULES_ALL_READY || Promise.resolve()).then(() => { if (live) { window.__PD_ALL_DONE = true; setModulesAllReady(true); } });
    return () => { live = false; };
  }, []);
  // a text's link to the person's requests opens the panel that lists them, once that panel has loaded
  useEffect(() => { if (modulesAllReady && linkPage === 'requests') setNotifOpen(true); }, [modulesAllReady]);
  // the daily Google Chat message's link opens the bell on To Do
  useEffect(() => {
    const todo = () => { setNotifTo({ tab: 'To-Do' }); setNotifOpen(true); };
    if (modulesAllReady && linkPage === 'todo') todo();
    window.addEventListener('pd-open-todo', todo);
    return () => window.removeEventListener('pd-open-todo', todo);
  }, [modulesAllReady]);
  // Only a real admin may preview other access levels (independent of any active preview,
  // so you can always switch back).
  const canSwitchView = !!(realAccess && realAccess.caps && realAccess.caps.manageUsers);
  const applyViewOverride = (val) => {
    setViewSwitchOpen(false);
    if (viewPerson) { Promise.resolve(onPickPerson('')).then(() => setViewOverride(val ? val : null)); return; }
    setViewOverride(val ? val : null);
    setView('dashboard');
    window.scrollTo({ top: 0 });
  };
  // DEV/TEST: clamp the shell to a portrait phone box so mobile layout work has something to
  // iterate against. Adds .pd-mobile-view to <html>; styles.css does the clamping.
  const [mobileView, setMobileView] = useState(false);
  useEffect(() => {
    document.documentElement.classList.toggle('pd-mobile-view', mobileView);
    return () => document.documentElement.classList.remove('pd-mobile-view');
  }, [mobileView]);
  const [navMode, setNavMode] = useState(() => { try { return (loadAppearance(me.id).navMode) || 'all'; } catch (e) { return 'all'; } });
  const [notices, setNotices] = useState([]);
  const notifsLoadedRef = React.useRef(false);
  const refreshNotifs = (after) => {
    if (typeof fetchNotices === 'function') fetchNotices(typeof after === 'number' ? after : 0).then(list => { notifsLoadedRef.current = true; setNotices(list); }).catch(() => {});
  };
  useEffect(() => { refreshNotifs(); }, [me.id]);
  // Poll every 10s so new notifications surface (and ding) without a manual reload, PLUS
  // an immediate re-poll whenever the tab regains focus — which also resets the interval, so
  // the next scheduled poll is a fresh 10s after the catch-up. Polling never pauses (a
  // hidden tab is exactly when an audible ding matters most). This is the pull baseline;
  // true immediate pings also exist via a separate SignalR push layer below.
  useEffect(() => {
    let timer = null;
    const start = () => { if (timer) clearInterval(timer); timer = setInterval(refreshNotifs, 10000); };
    const onFocus = () => { refreshNotifs(); start(); };  // catch up now, then restart the 5-min clock
    start();
    window.addEventListener('focus', onFocus);
    return () => { if (timer) clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [me.id]);
  // Ding on genuinely-NEW "done to you" notifications. A per-user seen-set (persisted) is
  // seeded silently on first load so pre-existing items never ding; thereafter each poll
  // dings once per newly-appeared item, staggered into a little cascade. PDSound.ding
  // self-checks mute, and we refresh the seen-set even when muted so unmuting never dumps a
  // backlog. Fires only when real requests flow (silent in the API-less sandbox).
  const seenNotifRef = React.useRef(null);
  useEffect(() => {
    if (!notifsLoadedRef.current) return;  // skip pre-fetch runs (empty state) so we never persist a false-empty seen-set
    const key = 'pd_seen_notifs_' + me.id;
    // notices ding once when they appear; reactions (social) never ding
    const sigs = notices.filter(n => !n.dismissed && n.category !== 'social').map(n => 'notice:' + n.id);
    let seen = seenNotifRef.current;
    if (seen === null) {
      let stored = null;
      try { stored = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
      if (Array.isArray(stored)) {
        seen = new Set(stored);           // returning session — ding anything new since last time
      } else {
        seenNotifRef.current = new Set(sigs);   // first ever load — seed silently, no dings
        try { localStorage.setItem(key, JSON.stringify(sigs)); } catch (e) {}
        return;
      }
    }
    const quiet = new Set(notices.filter(n => n.quiet).map(n => 'notice:' + n.id));   // back on the list because an applicant was moved back
    const fresh = sigs.filter(s => !seen.has(s) && !quiet.has(s));
    if (fresh.length && window.PDSound && typeof window.PDSound.ding === 'function') {
      fresh.forEach((_, i) => setTimeout(() => window.PDSound.ding(me.id), i * 140));
    }
    const next = new Set(sigs);           // keep only still-present sigs (bounds the set)
    seenNotifRef.current = next;
    try { localStorage.setItem(key, JSON.stringify([...next])); } catch (e) {}
  }, [notices]);
  // Live push: hold a SignalR connection so a notice sent to me arrives & dings the instant
  // it's sent, not on the next 5-min poll. We mark the pushed item seen first so the diff
  // effect above never re-dings it. Null connection (sandbox / offline) just means the poll
  // is the only path — still works, just not instant.
  useEffect(() => {
    if (typeof connectNotifications !== 'function' || !me.workEmail) return;
    let conn = null, stopped = false, bellSoon = null;
    const onNotice = (n) => {
      if (!n || !n.id) return;
      if (seenNotifRef.current instanceof Set) seenNotifRef.current.add('notice:' + n.id);
      setNotices(list => { const i = list.findIndex(x => x.id === n.id); if (i >= 0) { const next = list.slice(); next[i] = n; return next; } return [n, ...list]; });
      if (n.category !== 'social' && window.PDSound && window.PDSound.ding) window.PDSound.ding(me.id);
      /* a published week is the one notice a screen should act on by itself — the schedule
         reloads instead of asking the reader to press Refresh */
      if (n.deepLink && (n.deepLink.view === 'myschedule' || n.deepLink.view === 'scheduler')) {
        try { window.dispatchEvent(new CustomEvent('pd-schedule-changed')); } catch (e) {}
      }
    };
    // Broadcast events (everyone gets these, not just "me") — bridge each into a window
    // CustomEvent so any mounted page can listen without touching the SignalR connection
    // itself, same trick as the 'pd-schedule-changed' dispatch above.
    const extra = {
      'feedback-changed': (p) => { try { window.dispatchEvent(new CustomEvent('pd-feedback-changed', { detail: p })); } catch (e) {} },
      'schedule-changed': (p) => { try { window.dispatchEvent(new CustomEvent('pd-schedule-changed', { detail: p })); } catch (e) {} },
      'roster-changed': (p) => { try { window.dispatchEvent(new CustomEvent('pd-roster-changed', { detail: p })); } catch (e) {} },
      'approvals-changed': (p) => { try { window.dispatchEvent(new CustomEvent('pd-approvals-changed', { detail: p })); } catch (e) {} },
      /* what someone has to do is worked out from the applicant records, so the bell is read again when one changes */
      'applicants-changed': (p) => { try { window.dispatchEvent(new CustomEvent('pd-applicants-changed')); } catch (e) {} clearTimeout(bellSoon); bellSoon = setTimeout(() => refreshNotifs((p && p.at) || 0), 300 + Math.random() * 1200); },
      'onboarding-changed': (p) => { try { window.dispatchEvent(new CustomEvent('pd-onboarding-changed', { detail: p })); } catch (e) {} },
    };
    connectNotifications(me.workEmail, onNotice, extra).then(c => { if (stopped && c) { try { c.stop(); } catch (e) {} } else { conn = c; } });
    return () => { stopped = true; if (conn) { try { conn.stop(); } catch (e) {} } };
  }, [me.id]);
  // Someone else added/edited a roster record (e.g. Directory's manual-add). EMPLOYEES/DIRECTORY
  // are mutable globals rebuilt in place by rbac.jsx (see buildFromHRDATA) rather than React
  // state, so a re-fetch alone won't repaint anything — rosterVersion just forces this
  // component to re-render after the rebuild so pages reading those globals pick up the change.
  const [, setRosterVersion] = useState(0);
  useEffect(() => {
    const onRosterChanged = () => {
      if (!window.PD_GOOGLE_TOKEN) return;
      loadRoster().then(() => { setFlags(savedFlags()); setRosterVersion(v => v + 1); }).catch(() => {});
    };
    window.addEventListener('pd-roster-changed', onRosterChanged);
    return () => window.removeEventListener('pd-roster-changed', onRosterChanged);
  }, []);
  // Mute is session-only — reset to unmuted on each login (Portal mounts post-auth).
  useEffect(() => { if (window.PDSound) window.PDSound.resetMute(); }, []);
  useEffect(() => { if (typeof hydrateAppearance === 'function') hydrateAppearance(me.id); else if (typeof applyAppearance === 'function') applyAppearance(loadAppearance(me.id)); }, [me.id]);
  const notifN = notices.filter(n => !n.read && !n.dismissed && n.category !== 'social').length;
  // Riley's knowledge base and routing rules are saved on the server; an admin's edit on
  // the Riley settings page changes Riley for everyone. (See agentconfig.jsx.)
  const agentCfg = useAgentConfig();
  const { knowledge, routing } = agentCfg;
  const saveKnowledge = agentCfg.saveKnowledge;
  const saveRouting = agentCfg.saveRouting;
  const reviewList = seesAll(access, 'reviews') ? EMPLOYEES.filter(e => e.status === 'Active')
    : access.caps.viewTeam ? pageEmployees(me, access, 'reviews').filter(e => e.id !== me.id && e.status === 'Active') : [me];
  const [toast, setToast] = useState(null);
  // 5s, not 2.6s — some flashes (e.g. an offer-email failure reason) run long enough that
  // the old duration cut them off before they could be read.
  const flash = (m) => { setToast(m); setTimeout(() => setToast(null), 5000); };
  const tcOffices = useMemo(() => Array.from(new Set([me.loc, ...(window.HR.offices || []).map(o => normLoc(o.name))].filter(Boolean))), [me]);
  const tcTeam = seesAll(access, 'timeclock') ? EMPLOYEES.filter(e => e.status === 'Active' && e.id !== me.id) : pageEmployees(me, access, 'timeclock').filter(e => e.id !== me.id && e.status === 'Active');

  const scopedIds = useMemo(() => new Set(scopedEmployees(me, access).map(e => e.id)), [me, access]);
  /* Opening someone's full record is visibility, so See Everyone on 'emprecord' grants it.
     Editing that record is not — canRelations below stays on the reporting chain. */
  const canRecord = (emp) => seesAll(access, 'emprecord') || (access.caps.viewTeam && scopedIds.has(emp.id));

  const scoped = useMemo(() => scopedEmployees(me, access), [me, access]);
  const dashPeople = useMemo(() => pageEmployees(me, access, 'dashboard'), [me, access]);

  // leaving the schedule page with unpublished Builder edits asks first; the edits are kept either way
  const [leaveTo, setLeaveTo] = useState(null);
  const go = (v) => {
    if ((view === 'scheduler' || view === 'myschedule') && v !== 'scheduler' && v !== 'myschedule' && typeof PD_DRAFTS !== 'undefined' && PD_DRAFTS.hasAny()) { setLeaveTo(v); setMenuOpen(false); return; }
    setOutboxFor(''); setView(v); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const [recordTab, setRecordTab] = useState(null);   // the tab a record should open on, when asked
  const [recordFrom, setRecordFrom] = useState(null);   // 'scheduler' when a record was opened from the schedule builder
  const openEmp = (e, from, tab) => { setRecordTab(tab || null); setRecordFrom(from === 'scheduler' ? from : null); setSelectedEmp(e); setView('emprecord'); window.scrollTo({ top: 0 }); };

  /* The browser's Back and Forward move between the portal's pages. Each page opened is a step in the
     browser's history, holding what is needed to open it again; the address stays the portal's own. */
  const place = { view, emp: view === 'emprecord' && selectedEmp ? selectedEmp.id : '', tab: view === 'emprecord' ? recordTab : null, from: view === 'emprecord' ? recordFrom : null,
    mail: view === 'applicantmail' ? mailOf : null, person: view === 'outbox' ? outboxFor : '' };
  const steps = useRef({ at: 0, key: '', emps: {} });
  const placeKey = (p) => JSON.stringify([p.view, p.emp, p.mail && p.mail.id, p.person]);
  useEffect(() => {
    const s = steps.current, key = placeKey(place), first = !s.key;
    if (place.emp) s.emps[place.emp] = selectedEmp;
    if (key === s.key) return;
    s.key = key;
    if (first) s.at = (history.state && history.state.pd && history.state.pd.at) || 0; else s.at += 1;
    history[first ? 'replaceState' : 'pushState']({ pd: { ...place, at: s.at } }, '');
  }, [placeKey(place)]);
  const leavingDrafts = () => (view === 'scheduler' || view === 'myschedule') && typeof PD_DRAFTS !== 'undefined' && PD_DRAFTS.hasAny();
  const onStep = useRef(null);
  onStep.current = (to) => {
    const s = steps.current;
    if (!to || to.at === s.at) return;
    if (!s.leave && to.view !== 'scheduler' && to.view !== 'myschedule' && leavingDrafts()) {   // stay on the page and ask first, as the menu does
      const by = to.at - s.at;
      history.go(-by); setLeaveTo({ by }); return;
    }
    s.leave = false;
    const emp = to.emp ? s.emps[to.emp] || EMPLOYEES.find(e => e.id === to.emp && (e.id === me.id || canRecord(e))) : null;
    const next = to.view === 'emprecord' && !emp ? { ...to, view: 'people', emp: '' } : to;
    s.at = to.at; s.key = placeKey(next);
    if (emp) setSelectedEmp(emp);
    setRecordTab(next.tab || null); setRecordFrom(next.from || null);
    if (next.mail) setMailOf(next.mail);
    setOutboxFor(next.person || ''); setView(next.view); setMenuOpen(false); setLeaveTo(null);
    window.scrollTo({ top: 0 });
  };
  useEffect(() => {
    const h = (e) => onStep.current(e.state && e.state.pd);
    window.addEventListener('popstate', h);
    return () => window.removeEventListener('popstate', h);
  }, []);

  // dashboard tile navigation mapper
  const dashNav = (id) => {
    if (id === 'myschedule') return go('scheduler');
    if (id === 'profile') return go('me');
    if (id === 'resources') return go('ask');
    return go(id);
  };

  const [navMenu, setNavMenu] = useState(null);
  const [asstOpen, setAsstOpen] = useState(false);
  // Nav dropdowns open on hover (desktop) and stay clickable for touch. A short
  // close delay bridges the small gap between the button and its menu so moving
  // the pointer across it doesn't dismiss the menu.
  const navTimer = useRef(null);
  const navflatRef = useRef(null);
  const openNav = (id) => { if (navTimer.current) { clearTimeout(navTimer.current); navTimer.current = null; } setNavMenu(id); };
  const closeNavSoon = () => { if (navTimer.current) clearTimeout(navTimer.current); navTimer.current = setTimeout(() => setNavMenu(null), 160); };
  // Close an open nav dropdown on any click outside a .navgroup (no overlay element,
  // so the menu's own buttons stay clickable).
  useEffect(() => {
    if (!navMenu) return;
    const onDoc = (e) => { if (!e.target.closest || !e.target.closest('.navgroup')) setNavMenu(null); };
    document.addEventListener('click', onDoc);
    return () => document.removeEventListener('click', onDoc);
  }, [navMenu]);
  // Same outside-click close for the topbar assistants dropdown.
  useEffect(() => {
    if (!asstOpen) return;
    const onDoc = (e) => { if (!e.target.closest || !e.target.closest('.asst-topbar')) setAsstOpen(false); };
    document.addEventListener('click', onDoc);
    return () => document.removeEventListener('click', onDoc);
  }, [asstOpen]);
  // Flat "all pages" bar: make it actually scroll. Vertical wheel → horizontal scroll,
  // autoscroll when the pointer nears either edge, and edge fades that show when there's
  // more off-screen. Re-runs when the nav content (mode/access/flags) changes.
  useEffect(() => {
    if (navMode !== 'all') return;
    const el = navflatRef.current;
    if (!el) return;
    const overflowing = () => el.scrollWidth > el.clientWidth + 1;
    const updateFades = () => {
      const ov = overflowing();
      el.classList.toggle('has-more-left', ov && el.scrollLeft > 2);
      el.classList.toggle('has-more-right', ov && el.scrollLeft < el.scrollWidth - el.clientWidth - 2);
    };
    const onWheel = (e) => {
      if (!overflowing()) return;
      const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!d) return;
      el.scrollLeft += d;
      e.preventDefault();
      updateFades();
    };
    let speed = 0, raf = null;
    const tick = () => { if (!speed) { raf = null; return; } el.scrollLeft += speed; updateFades(); raf = requestAnimationFrame(tick); };
    const onMove = (e) => {
      if (!overflowing()) { speed = 0; return; }
      const r = el.getBoundingClientRect();
      const edge = 80;
      if (e.clientX < r.left + edge) speed = -Math.ceil((r.left + edge - e.clientX) / edge * 16);
      else if (e.clientX > r.right - edge) speed = Math.ceil((e.clientX - (r.right - edge)) / edge * 16);
      else speed = 0;
      if (speed && !raf) raf = requestAnimationFrame(tick);
    };
    const onLeave = () => { speed = 0; if (raf) { cancelAnimationFrame(raf); raf = null; } };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('mousemove', onMove);
    el.addEventListener('mouseleave', onLeave);
    el.addEventListener('scroll', updateFades, { passive: true });
    window.addEventListener('resize', updateFades);
    updateFades();
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('mousemove', onMove);
      el.removeEventListener('mouseleave', onLeave);
      el.removeEventListener('scroll', updateFades);
      window.removeEventListener('resize', updateFades);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [navMode, access, flags, view]);

  /* the schedule asks to open someone's record (right-click on a name) */
  const openEmpById = useRef(null);
  openEmpById.current = (id, tab) => {
    const e = EMPLOYEES.find(x => x.id === id);
    if (!e) return;
    if (!canRecord(e)) { flash('You do not have access to that employee record.'); return; }
    openEmp(e, 'scheduler', tab);
  };
  useEffect(() => {
    const h = (ev) => openEmpById.current && openEmpById.current(ev.detail && ev.detail.id, ev.detail && ev.detail.tab);
    window.addEventListener('pd-open-employee', h);
    return () => window.removeEventListener('pd-open-employee', h);
  }, []);

  /* these pages use the full width of the screen instead of the standard column */
  useEffect(() => {
    const wide = ['applicants', 'applicantmail', 'reports', 'scrubs', 'outbox', 'dashboard'].includes(view);
    document.documentElement.classList.toggle('pd-page-wide', wide);
    return () => document.documentElement.classList.remove('pd-page-wide');
  }, [view]);

  const appRule = (id) => window.PD_ACCESS_RULES.appAllowed(id, access, me.emailLower, window.HR && window.HR.appAccess);
  /* admins and HR get the editor tab on the Directory page; the app & report security page can change who */
  const canEditDir = (() => { const r = appRule('diredit'); return r === null ? !!(access.flags.isAdmin || access.flags.isHR) : r; })();
  const showNav = (n) => { const r = appRule(n.id); return r === null ? n.show(access) : r; };
  const renderView = () => {
    if (appRule(view === 'applicantmail' ? 'applicants' : view) === false) return <div className="card fade-in" style={{ padding: 24 }}><b>You do not have access to this page.</b><div style={{ color: 'var(--ink-2)', fontSize: 14, marginTop: 4 }}>Ask an administrator if you need it.</div></div>;
    if (VIEW_FLAG[view] && !flagOn(VIEW_FLAG[view])) return <ComingSoon label={(NAV.find(n => n.id === VIEW_FLAG[view]) || {}).label || 'This feature'} />;
    // Riley settings is admin-only; Applicants needs the recruiting capability; Onboarding its own.
    // a person the admin named for this page gets it even where their role would not
    if (view === 'onboarding' && !access.caps.onboardStatus && appRule(view) !== true && onboardingLink(linkPage)) return <div className="card fade-in" style={{ padding: 'clamp(28px,5vw,44px)', textAlign: 'center' }}><Icon name="lock" style={{ width: 28, height: 28, color: 'var(--ink-3)' }} /><h3 style={{ fontSize: 17, marginTop: 8 }}>No Access</h3></div>;
    let view2 = view === 'applicantmail' ? (mailOf && (access.caps.recruiting || appRule('applicants') === true) ? view : 'dashboard') : appRule(view) === true ? view : (!access.flags.isAdmin && view === 'rileysettings') ? 'dashboard'
      : (!access.caps.outbox && view === 'outbox') ? 'dashboard'
      : (!access.caps.recruiting && view === 'applicants') ? 'dashboard'
      : (!access.caps.onboardStatus && (view === 'onboarding' || view === 'onboardingstatus')) ? 'dashboard'
      : (view === 'newhire' && !(access.caps.recruiting && flagOn('applicants'))) ? 'dashboard' : view;
    if (appRule(view) !== true && view2 === 'feedback' && !access.caps.feedbackView) view2 = 'dashboard';
    switch (view2) {
      case 'dashboard': return <Dashboard me={me} access={access} employees={dashPeople} onNav={dashNav} onOpenEmp={openEmp} />;
      case 'people': return <DirectoryPage canEdit={canEditDir} me={me} access={access} directory={<Directory employees={DIRECTORY} access={access} me={me} onRecord={openEmp} canRecord={canRecord} canSeeInactive={access.caps.seeInactive} title="Directory" />} />;
      case 'emprecord': return <EmployeeRecord initialTab={recordTab} emp={selectedEmp || me} access={access} me={me} canRelations={access.caps.viewAll || (access.caps.viewTeam && scopedIds.has((selectedEmp || me).id))} onBack={() => go(recordFrom || 'people')} backLabel={recordFrom === 'scheduler' ? 'Return to Scheduler' : null} />;
      case 'me': return <Profile emp={me} access={access} onNav={dashNav} />;
      case 'ask': return <AskAgent me={me} knowledge={knowledge} routing={routing} />;
      case 'askhr': return <AskHR me={me} flash={flash} />;
      case 'library': return <LearningLibrary me={me} access={access} flash={flash} />;
      case 'scrubs': return <Scrubs me={me} access={access} flash={flash} />;
      case 'feedback': return <Feedback me={me} access={access} flash={flash} />;
      case 'reviews': return <Reviews me={me} access={access} list={reviewList} flash={flash} />;
      case 'timeclock': return <TimeClock me={me} access={access} offices={tcOffices} teamList={tcTeam} flash={flash} />;
      case 'offboarding': return <Offboarding me={me} access={access} viewOnly={!access.caps.offboard && access.caps.offboardView} onOpenEmp={openEmp} />;
      case 'offices': return <Offices access={access} />;
      case 'outbox': return <Outbox key={'all' + outboxFor} me={me} flash={flash} openPerson={outboxFor} />;
      case 'applicantmail': return <Outbox key={mailOf.id} me={me} flash={flash} applicant={mailOf} />;
      case 'organization': return <OrgEditor access={access} />;
      case 'rileysettings': return <RileySettings knowledge={knowledge} routing={routing} onKnowledge={saveKnowledge} onRouting={saveRouting} canEdit={access.flags.isAdmin} status={agentCfg.status} />;
      case 'applicants': return <Applicants me={me} access={access} paychexOn={flagOn('paychex')} flash={flash} openApplicantId={openApplicantId} onOpenedApplicant={() => setOpenApplicantId(null)} onOpenOutbox={(a) => { setOpenApplicantId(a.id); if (access.caps.outbox && appRule('outbox') !== false) { go('outbox'); setOutboxFor(outboxKey(a.email)); } else { setMailOf({ id: a.id, name: a.name }); go('applicantmail'); } }} />;
      case 'reports': return <Reports access={access} scope={seesAll(access, 'reports') ? EMPLOYEES : pageEmployees(me, access, 'reports')} paychexOn={flagOn('paychex')} me={me} flash={flash} />;
      case 'diredit': return <DirectoryPage canEdit={canEditDir} startOn="editor" me={me} access={access} directory={<Directory employees={DIRECTORY} access={access} me={me} onRecord={openEmp} canRecord={canRecord} canSeeInactive={access.caps.seeInactive} title="Directory" />} />;
      case 'appaccess': return <AppAccessPage me={me} access={access} />;
      case 'security': return <AdminUsers me={me} access={access} flags={flags} flagDefs={FLAG_DEFS} onFlag={setFlag} page="security" />;
      case 'modules': return <AdminUsers me={me} access={access} flags={flags} flagDefs={FLAG_DEFS} onFlag={setFlag} flagSaving={flagSaving} page="modules" />;
      /* one page, two tabs: the published schedule everyone reads, and the builder.
         'myschedule' is kept as a route so older links land on the same page. */
      case 'scheduler':
      case 'myschedule': return <SchedulePage me={me} access={access} />;
      case 'onboarding':
      case 'onboardingstatus': return <OnboardingStatus me={me} access={access} employees={pageEmployees(me, access, 'onboardingstatus')} onApplicants={access.caps.recruiting && flagOn('applicants') ? () => go('applicants') : null} onNewHire={access.caps.recruiting && flagOn('applicants') ? () => go('newhire') : null} onOpenEmp={(e) => { if (canRecord(e)) openEmp(e); }} key={openRun ? openRun.n : 'page'} link={openRun || onboardingLink(linkPage)} flash={flash} />;
      case 'newhire': return <NewHireForm me={me} access={access} offices={(window.HR.offices || []).map(o => o.name)} onBack={() => go('onboarding')} onOpenApplicant={(id) => { setOpenApplicantId(id); go('applicants'); }} />;
      default: return <Dashboard me={me} access={access} employees={dashPeople} onNav={dashNav} onOpenEmp={openEmp} />;
    }
  };

  const navLabel = (n) => n.label;
  // Alphabetize nav items by their displayed label; optionally pin one id (Dashboard) first.
  // Relocate just the two explicitly-placed items, leaving the rest alphabetical:
  // Applicants right after Dashboard, Scheduling right before Directory.
  const reorderNav = (items) => {
    const arr = items.slice();
    const pull = (id) => { const i = arr.findIndex(x => x.id === id); return i >= 0 ? arr.splice(i, 1)[0] : null; };
    const applicants = pull('applicants');
    const scheduler = pull('scheduler');
    if (applicants) { const di = arr.findIndex(x => x.id === 'dashboard'); arr.splice(di + 1, 0, applicants); }
    if (scheduler) { const pi = arr.findIndex(x => x.id === 'people'); if (pi >= 0) arr.splice(pi, 0, scheduler); else arr.push(scheduler); }
    return arr;
  };
  const sortNav = (items, pin) => [...items].sort((a, b) => {
    if (pin) { if (a.id === pin) return -1; if (b.id === pin) return 1; }
    return navLabel(a).localeCompare(navLabel(b));
  });
  const navActive = (id) => {
    if (id === 'onboarding') return view === 'onboarding' || view === 'onboardingstatus' || view === 'newhire';
    if (id === 'people') return view === 'people' || view === 'emprecord';
    if (id === 'applicants') return view === 'applicants' || view === 'applicantmail';
    return view === id;
  };
  // Which grouped category contains the current view — used to auto-open it in the mobile
  // accordion so the menu opens already showing where you are.
  const activeNavGroup = () => {
    const g = NAV_GROUPS.find(g => g.children && g.children.some(c => navActive(c.id)));
    return g ? g.id : null;
  };
  useEffect(() => { if (menuOpen) setMobileGroup(activeNavGroup()); }, [menuOpen]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="mark" onDoubleClick={() => setAppearanceOpen(true)}><Logo /></span>
          <span>Pure Dental<small>People Portal</small></span>
        </div>
        {navMode === 'all' ? (() => {
          const byId = (id) => NAV.find(n => n.id === id);
          const visible = (n) => n && showNav(n) && (!n.flag || flagOn(n.flag));
          const mainItems = FLAT_MAIN_IDS.map(byId).filter(visible);
          const adminItems = FLAT_ADMIN_IDS.map(byId).filter(visible);
          if (adminItems.length === 1) mainItems.push(adminItems.pop());   // one page needs no menu
          const showAdmin = (access.caps.viewTeam || access.caps.viewAll) && adminItems.length > 0;
          const adminOpen = navMenu === 'admin';
          const adminActive = adminItems.some(c => navActive(c.id));
          return (
            <>
              <nav className="navflat" ref={navflatRef}>
                {mainItems.map(n => (
                  <div className="navgroup" key={n.id}>
                    <button className={navActive(n.id) ? 'active' : ''} onClick={() => { setNavMenu(null); go(n.id); }}>{navLabel(n)}</button>
                  </div>
                ))}
              </nav>
              {showAdmin && (
                <div className="navgroup navflat-admin" onMouseEnter={() => openNav('admin')} onMouseLeave={closeNavSoon}>
                  <button className={adminActive ? 'active' : ''} aria-expanded={adminOpen} onClick={() => setNavMenu(adminOpen ? null : 'admin')}>Admin<CaretIcon /></button>
                  {adminOpen && <div className="navgroup-menu navgroup-menu-right fade-in">
                    {adminItems.map(c => <button key={c.id} className={navActive(c.id) ? 'active' : ''} onClick={() => { setNavMenu(null); go(c.id); }}>{navLabel(c)}</button>)}
                  </div>}
                </div>
              )}
              <div className="spacer" />
            </>
          );
        })() : (
          <>
            <nav className="navgroups">
              {NAV_GROUPS.map(g => {
                if (!g.children) {
                  if (!showNav(g) || (g.flag && !flagOn(g.flag))) return null;
                  return <div className="navgroup" key={g.id}>
                    <button className={navActive(g.id) ? 'active' : ''} onClick={() => { setNavMenu(null); go(g.view || g.id); }}>{g.label}</button>
                  </div>;
                }
                const kids = sortNav(g.children.filter(c => showNav(c) && (!c.flag || flagOn(c.flag))));
                if (!kids.length) return null;
                const groupActive = kids.some(c => navActive(c.id));
                const open = navMenu === g.id;
                return <div className="navgroup" key={g.id} onMouseEnter={() => openNav(g.id)} onMouseLeave={closeNavSoon}>
                  <button className={groupActive ? 'active' : ''} aria-expanded={open} onClick={() => setNavMenu(open ? null : g.id)}>{g.label}<CaretIcon /></button>
                  {open && <div className="navgroup-menu fade-in">
                    {kids.map(c => <button key={c.id} className={navActive(c.id) ? 'active' : ''} onClick={() => { setNavMenu(null); go(c.id); }}>{navLabel(c)}</button>)}
                  </div>}
                </div>;
              })}
            </nav>
            <div className="spacer" />
          </>
        )}
        <button className="btn btn-quiet mobile-menu-btn" style={{ padding: 9, display: 'none' }} onClick={() => setMenuOpen(m => !m)} title="Menu"><Icon name="list" /></button>
        {(() => {
          const akids = ASSISTANTS.filter(c => showNav(c) && (!c.flag || flagOn(c.flag)));
          if (!akids.length) return null;
          return (
            <div className="asst-topbar">
              <button className="btn btn-quiet" style={{ padding: 9 }} title="Assistants" onClick={() => { if (akids.length === 1) go(akids[0].id); else setAsstOpen(o => !o); }}><ChatIcon /></button>
              {asstOpen && akids.length > 1 && (
                <div className="asst-topbar-menu fade-in">
                  {akids.map(c => <button key={c.id} onClick={() => { setAsstOpen(false); go(c.id); }}><Icon name="sparkle" style={{ width: 16, height: 16 }} /> {c.label}</button>)}
                </div>
              )}
            </div>
          );
        })()}
        <button className="btn btn-quiet bell-btn" style={{ padding: 9, position: 'relative' }} onClick={() => { setNotifTo(null); setNotifOpen(true); }} title="Notifications">
          <Icon name="bell" />
          {notifN > 0 && <span style={{ position: 'absolute', top: 5, right: 6, minWidth: 15, height: 15, padding: '0 3px', borderRadius: 99, background: 'var(--warn)', color: '#3a2a00', fontSize: 9.5, fontWeight: 800, display: 'grid', placeItems: 'center', border: '1.5px solid var(--surface)' }}>{notifN}</span>}
        </button>
        {canSwitchView && (
          <button className="btn btn-quiet" style={{ padding: '8px 11px', fontSize: 12.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6, ...(viewOverride || viewPerson ? { background: 'var(--accent-softer)', color: 'var(--accent-strong)' } : {}) }}
            onClick={() => setViewSwitchOpen(true)} title="Switch which role you are looking at the portal as">
            <Icon name="shield" style={{ width: 15, height: 15 }} />
            <span>{viewPerson ? 'As ' + viewPerson.name : viewOverride ? 'As ' + ((VIEW_LEVELS.find(v => v[0] === viewOverride) || [])[1] || viewOverride) : 'View as'}</span>
          </button>
        )}
        <button className="userchip" onClick={() => go('me')}
          style={{ border: '1px solid var(--line)', cursor: 'pointer', position: 'relative' }}
          title="My profile">
          {/* always the person signed in, whoever they are viewing as */}
          <div className="meta"><b>{(signedIn || me).name}</b><span>{(realAccess || access).label}</span></div>
          <PhotoAvatar emp={signedIn || me} size={34} />
        </button>
        <button className="btn btn-quiet" style={{ padding: 9 }} onClick={onLogout} title="Sign out"><Icon name="arrowRight" /></button>
      </header>

      {menuOpen && (
        <div className="mobile-nav fade-in">
          {navMode === 'all' ? (() => {
            const byId = (id) => NAV.find(n => n.id === id);
            const visible = (n) => n && showNav(n) && (!n.flag || flagOn(n.flag));
            const mainItems = FLAT_MAIN_IDS.map(byId).filter(visible);
            const adminItems = FLAT_ADMIN_IDS.map(byId).filter(visible);
            if (adminItems.length === 1) mainItems.push(adminItems.pop());   // one page needs no menu
            const showAdmin = (access.caps.viewTeam || access.caps.viewAll) && adminItems.length > 0;
            const adminOpen = mobileGroup === 'admin';
            const adminActive = adminItems.some(c => navActive(c.id));
            return (
              <>
                {mainItems.map(n => (
                  <button key={n.id} className={'mnav-top' + (navActive(n.id) ? ' active' : '')} onClick={() => go(n.id)}>{navLabel(n)}</button>
                ))}
                {showAdmin && (
                  <div className="mnav-acc">
                    <button className={'mnav-top' + (adminActive ? ' active' : '')} aria-expanded={adminOpen} onClick={() => setMobileGroup(adminOpen ? null : 'admin')}>
                      <span>Admin</span>
                      <Icon name="chevron" className="mnav-chev" style={{ transform: adminOpen ? 'rotate(90deg)' : 'none' }} />
                    </button>
                    {adminOpen && (
                      <div className="mnav-children">
                        {adminItems.map(c => <button key={c.id} className={navActive(c.id) ? 'active' : ''} onClick={() => go(c.id)}>{navLabel(c)}</button>)}
                      </div>
                    )}
                  </div>
                )}
              </>
            );
          })() : NAV_GROUPS.map(g => {
            if (!g.children) {
              if (!showNav(g) || (g.flag && !flagOn(g.flag))) return null;
              return <button key={g.id} className={'mnav-top' + (navActive(g.id) ? ' active' : '')} onClick={() => go(g.view || g.id)}>{g.label}</button>;
            }
            const kids = sortNav(g.children.filter(c => showNav(c) && (!c.flag || flagOn(c.flag))));
            if (!kids.length) return null;
            const open = mobileGroup === g.id;
            const groupActive = kids.some(c => navActive(c.id));
            return (
              <div key={g.id} className="mnav-acc">
                <button className={'mnav-top' + (groupActive ? ' active' : '')} aria-expanded={open} onClick={() => setMobileGroup(open ? null : g.id)}>
                  <span>{g.label}</span>
                  <Icon name="chevron" className="mnav-chev" style={{ transform: open ? 'rotate(90deg)' : 'none' }} />
                </button>
                {open && (
                  <div className="mnav-children">
                    {kids.map(c => <button key={c.id} className={navActive(c.id) ? 'active' : ''} onClick={() => go(c.id)}>{navLabel(c)}</button>)}
                  </div>
                )}
              </div>
            );
          })}
          {(() => {
            const kids = ASSISTANTS.filter(c => showNav(c) && (!c.flag || flagOn(c.flag)));
            if (!kids.length) return null;
            const open = mobileGroup === 'assistants';
            const groupActive = kids.some(c => navActive(c.id));
            return (
              <div className="mnav-acc">
                <button className={'mnav-top' + (groupActive ? ' active' : '')} aria-expanded={open} onClick={() => setMobileGroup(open ? null : 'assistants')}>
                  <span>Assistants</span>
                  <Icon name="chevron" className="mnav-chev" style={{ transform: open ? 'rotate(90deg)' : 'none' }} />
                </button>
                {open && (
                  <div className="mnav-children">
                    {kids.map(c => <button key={c.id} className={navActive(c.id) ? 'active' : ''} onClick={() => go(c.id)}>{c.label}</button>)}
                  </div>
                )}
              </div>
            );
          })()}
          {(() => {
            const open = mobileGroup === 'account';
            return (
              <div className="mnav-acc">
                <button className="mnav-top" aria-expanded={open} onClick={() => setMobileGroup(open ? null : 'account')}>
                  <span>Account</span>
                  <Icon name="chevron" className="mnav-chev" style={{ transform: open ? 'rotate(90deg)' : 'none' }} />
                </button>
                {open && (
                  <div className="mnav-children">
                    <button onClick={() => { setMenuOpen(false); openHelp(); }}>Help</button>
                    <button onClick={onLogout}>Sign out</button>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {helpOpen && <HelpPanel view={view} onClose={closeHelp} />}
      {notifOpen && <NotificationsPanel key={notifTo ? 'to' + (notifTo.shiftIds || []).join()+(notifTo.tab || '') + (notifTo.date || '') : 'plain'} openTo={notifTo} me={me} access={access} flash={flash} notices={notices} onSend={(body) => sendNotice(body)} onMarkRead={(id) => { setNotices(list => list.map(n => n.id === id ? { ...n, read: true } : n)); if (typeof markNoticeRead === 'function') markNoticeRead(id).catch(() => {}); }} onMarkUnread={(id) => { setNotices(list => list.map(n => n.id === id ? { ...n, read: false } : n)); if (typeof markNoticeUnread === 'function') markNoticeUnread(id).catch(() => {}); }} onDelete={(id) => { setNotices(list => list.map(n => n.id === id ? { ...n, dismissed: true } : n)); if (typeof deleteNotice === 'function') deleteNotice(id).catch(() => {}); }} onRemove={(id) => { setNotices(list => list.filter(n => n.id !== id)); removeNotice(id).catch(e => { flash('Not deleted (' + ((e && e.message) || 'error') + ')'); refreshNotifs(); }); }} onRestore={(id) => { setNotices(list => list.map(n => n.id === id ? { ...n, dismissed: false } : n)); if (typeof restoreNotice === 'function') restoreNotice(id).catch(() => {}); }} onOpenDeepLink={(dl) => { if (dl && dl.view === 'applicants' && dl.applicantId) { setOpenApplicantId(dl.applicantId); go('applicants'); } else if (dl && (dl.view === 'scheduler' || dl.view === 'myschedule')) { go(dl.view); } else if (dl && dl.view === 'feedback') { go('feedback'); } else if (dl && dl.view === 'onboarding' && dl.run) { setOpenRun({ run: dl.run, step: dl.step || '', n: Date.now() }); go('onboarding'); } setNotifOpen(false); }} onClose={() => { setNotifOpen(false); refreshNotifs(); }} />}
      {appearanceOpen && <AppearanceMenu me={me} onClose={() => setAppearanceOpen(false)} onNav={setNavMode} />}
      {viewSwitchOpen && canSwitchView && <ViewSwitcher current={viewOverride || ''} onPick={applyViewOverride} onClose={() => setViewSwitchOpen(false)} mobileView={mobileView} onToggleMobile={setMobileView} people={people} viewPerson={viewPerson} onPickPerson={(em) => { setViewSwitchOpen(false); return onPickPerson(em); }} />}
      {celebs.length > 0 && <CelebrationOverlay emp={me} celebrations={celebs} onClose={() => setCelebs([])} />}
      <main className="main">{(modulesAllReady || view === 'dashboard') ? renderView() : (
        <div className="fade-in" style={{ display: 'grid', placeItems: 'center', minHeight: '50vh' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, color: 'var(--ink-3)' }}>
            <span className="spin" style={{ width: 26, height: 26, border: '3px solid var(--line)', borderTopColor: 'var(--accent)', borderRadius: '50%' }} />
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>Loading…</div>
          </div>
        </div>
      )}</main>

      {/* Floating bubble is Help (the assistants launcher moved into the topbar). Always available. */}
      <div className="assistant-fab">
        <button className="assistant-fab-btn" title="Help & navigation" onClick={openHelp}><Icon name="help" style={{ width: 20, height: 20 }} /></button>
      </div>

      {leaveTo && <LeaveDraftsDialog onStay={() => setLeaveTo(null)} onLeave={() => { const to = leaveTo; setLeaveTo(null); if (to.by) { steps.current.leave = true; history.go(to.by); return; } setView(to); window.scrollTo({ top: 0 }); }} />}
      {toast && (
        // zIndex 95: above ModalShell's overlay (90) so a flash fired from inside an open
        // modal (e.g. approving an offer from the Applicant Detail view) is still visible —
        // it was previously rendering invisibly behind the modal.
        <div className="fade-in" style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', zIndex: 95, maxWidth: '90vw', background: 'var(--ink)', color: 'var(--surface)', padding: '11px 20px', borderRadius: 'var(--r-pill)', fontSize: 13.5, fontWeight: 600, boxShadow: 'var(--shadow-lg)', display: 'flex', alignItems: 'center', gap: 9 }}>
          <Icon name="check" style={{ width: 16, height: 16, color: 'oklch(0.8 0.13 155)', flex: 'none' }} /> {toast}
        </div>
      )}

      <TweaksPanel>
        <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 16, letterSpacing: '-0.01em', padding: '2px 2px 4px' }}>Preferences</div>
        <TweakSection label="Language" />
        <TweakRadio label="Language" value={t.lang || 'en'} options={(typeof getLanguages === 'function' ? getLanguages() : [{code:'en',name:'English'}]).map(l => l.name)}
          onChange={name => { const L = getLanguages().find(x => x.name === name); if (L) { setTweak('lang', L.code); setLang(L.code); } }} />
        <TweakButton label="Add a language" onClick={() => {
          const name = prompt('Language name (e.g. Français):'); if (!name) return;
          const code = (prompt('2-letter code (e.g. fr):') || '').trim().toLowerCase(); if (!code) return;
          addLanguage(code, name.trim(), {}); setTweak('lang', code); setLang(code);
        }} />
        <TweakSection label="Riley’s voice" />
        <TweakRadio label="Narration" value={t.rileyVoice === false ? 'Off' : 'On'} options={['On', 'Off']} onChange={v => setTweak('rileyVoice', v === 'On')} />
        <TweakSection label="Visual style" />
        <TweakRadio label="Theme" value={t.style} options={['clinical', 'warm', 'modern']} onChange={v => setTweak('style', v)} />
        <TweakColor label="Accent" value={`oklch(0.56 0.12 ${t.accentHue})`}
          options={[195, 220, 250, 280, 160].map(h => `oklch(0.56 0.12 ${h})`)}
          onChange={v => { const m = v.match(/ (\d+(?:\.\d+)?)\)/); if (m) setTweak('accentHue', parseFloat(m[1])); }} />
        <TweakSection label="Layout" />
        <TweakRadio label="Density" value={t.density} options={['compact', 'regular', 'comfy']} onChange={v => setTweak('density', v)} />
      </TweaksPanel>
    </div>
  );
}

function App() {
  const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);
  const [me, setMe] = useState(null);          // set only AFTER the scoped roster is loaded
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [rosterError, setRosterError] = useState('');
  // Admin-only "preview as" override. null = the signed-in user's real access. Seeded from
  // any login-screen dev pick so that choice carries in and stays switchable in-app.
  // "View as a person": the real signed-in person is kept aside while `me` is the person being viewed
  const [realMe, setRealMe] = useState(null);
  const [viewPerson, setViewPerson] = useState(null);
  const keep = useRef({ access: null, people: [] });
  const [viewOverride, setViewOverride] = useState(() => { try { return window.__PD_DEV_VIEW || null; } catch (e) { return null; } });

  useEffect(() => {
    const r = document.documentElement;
    r.setAttribute('data-style', t.style);
    r.setAttribute('data-density', t.density);
    r.style.setProperty('--accent-hue', t.accentHue);
  }, [t.style, t.density, t.accentHue]);

  // The Tweaks visual-style effect above force-sets --accent-hue from the tweak default on
  // mount, which would stomp a returning user's saved accent on the LOGIN screen (pre-sign-in,
  // before hydrateAppearance runs). Re-assert this device's last appearance AFTER it, but only
  // while logged out — once signed in, the me.id hydrate effect below owns the theme.
  useEffect(() => {
    if (!me && typeof applyAppearance === 'function' && typeof loadLastAppearance === 'function') {
      applyAppearance(loadLastAppearance());
    }
  }, [me]);

  useEffect(() => { if (typeof setLang === 'function') setLang(t.lang || 'en'); }, [t.lang]);
  useEffect(() => { window.__rileyVoice = t.rileyVoice !== false; window.__lang = t.lang || 'en'; }, [t.rileyVoice, t.lang]);

  // After Google sign-in: fetch the SCOPED roster from the server using the token,
  // populate window.HRDATA, rebuild rbac's derived data, then enter the app.
  const enterWithToken = async () => {
    setRosterError('');
    setLoadingRoster(true);
    try {
      try { await loadRoster(); }
      catch (err) { err.authRejected = err.status === 401 || err.status === 403; throw err; }
      // identify the signed-in employee from the (now loaded) roster
      const email = (window.__PD_SIGNIN_EMAIL || '').toLowerCase();
      const meEmp = (typeof findByEmail === 'function') ? findByEmail(email) : null;
      if (!meEmp) throw new Error('No roster account found for ' + email);
      // Gate: don't enter the authenticated app until the deferred view modules are ready.
      // The login spinner stays up (loadingRoster is still true) during this wait.
      if (window.__PD_MODULES_READY) await window.__PD_MODULES_READY;
      saveSession(meEmp);
      setRealMe(meEmp);
      setMe(meEmp);
    } catch (e) {
      setRosterError(e.status === 401 ? 'Your sign-in expired. Sign in again.' : (e.message || 'Could not load your roster.'));
      // Only drop the token when the server actually rejected it (stale/invalid) — a
      // network hiccup shouldn't sign someone out of a still-valid session.
      if (e.authRejected) {
        window.PD_GOOGLE_TOKEN = '';
        try { sessionStorage.removeItem('pd_google_token'); } catch (e2) {}
      }
    } finally {
      setLoadingRoster(false);
    }
  };

  // Called by Login on a successful Google sign-in (email already domain-checked there).
  const onSignedIn = (email) => {
    window.__PD_SIGNIN_EMAIL = (email || '').toLowerCase();
    enterWithToken();
  };

  // Restore a same-tab session across a reload: sessionStorage keeps the Google credential
  // (login.jsx writes it), so a refresh doesn't need to bounce through Login again. If the
  // restored token is stale, enterWithToken's /api/roster call 401s and rosterError is set —
  // that just falls through to the normal Login screen, no special handling needed.
  useEffect(() => {
    if (me || window.PD_GOOGLE_TOKEN) return;
    let token = '';
    try { token = sessionStorage.getItem('pd_google_token') || ''; } catch (e) {}
    if (!token) return;
    window.PD_GOOGLE_TOKEN = token;
    const part = token.split('.')[1];
    let email = '';
    try { email = (JSON.parse(decodeURIComponent(escape(window.atob(part.replace(/-/g, '+').replace(/_/g, '/'))))).email || '').toLowerCase(); } catch (e) {}
    if (!email) { try { sessionStorage.removeItem('pd_google_token'); } catch (e) {} return; }
    onSignedIn(email);
  }, []);

  // closing or refreshing the tab with unpublished schedule changes asks first, wherever the person is
  useEffect(() => { window.addEventListener('beforeunload', (e) => { if (typeof PD_DRAFTS !== 'undefined' && PD_DRAFTS.hasAny()) { e.preventDefault(); e.returnValue = ''; } }); }, []);
  const pickPerson = async (email) => {
    setLoadingRoster(true);
    try {
      window.PD_VIEW_AS = email || '';
      await loadRoster();
      const target = findByEmail(email || (realMe && realMe.emailLower));
      if (!target) throw new Error('Could not find that person');
      setViewOverride(null); setViewPerson(email ? target : null); setMe(target);
      window.scrollTo({ top: 0 });
    } catch (e) {
      window.PD_VIEW_AS = viewPerson ? viewPerson.emailLower : '';
      window.alert(e.message || 'Could not switch view');
    } finally { setLoadingRoster(false); }
  };
  const logout = () => { window.PD_VIEW_AS = ''; setViewPerson(null); setRealMe(null); if (typeof PD_DRAFTS !== 'undefined') PD_DRAFTS.clearAll(); saveSession(null); setMe(null); window.PD_GOOGLE_TOKEN = ''; window.__PD_SIGNIN_EMAIL = ''; try { sessionStorage.removeItem('pd_google_token'); } catch (e) {} };
  // an expired sign-in anywhere (request.js) sends the person back to sign-in with this message
  useEffect(() => { window.PD_ON_SIGNED_OUT = (message) => { logout(); setRosterError(message); }; }, []);
  const previewAs = async (emp) => { if (window.__PD_MODULES_READY) await window.__PD_MODULES_READY; saveSession(emp); setMe(emp); window.scrollTo({ top: 0 }); };

  if (!me) {
    return <Login onSignedIn={onSignedIn} loading={loadingRoster} error={rosterError} />;
  }
  // Real access (no override) gates who may use the view switcher. Then apply the
  // override (if any) to derive the access the app actually renders with.
  window.__PD_DEV_VIEW = '';
  if (!viewPerson) {   // while viewing as someone, the roster is theirs, so keep the real person's access and the full people list from before
    keep.current.access = deriveAccess(me);
    keep.current.people = (window.EMPLOYEES || []).filter(e => e.emailLower && e.status !== 'Terminated').map(e => ({ email: e.emailLower, name: e.name, title: e.jobTitle || '' })).sort((a, b) => a.name.localeCompare(b.name));
  }
  const realAccess = keep.current.access || deriveAccess(me);
  window.__PD_DEV_VIEW = viewOverride || '';
  const access = deriveAccess(me);
  return <Portal key={me.id} me={me} signedIn={realMe || me} access={access} realAccess={realAccess} viewOverride={viewOverride} setViewOverride={setViewOverride} viewPerson={viewPerson} people={keep.current.people} onPickPerson={pickPerson} onLogout={() => { if (typeof PD_DRAFTS !== 'undefined' && PD_DRAFTS.hasAny() && !window.confirm('You have unpublished schedule changes. Signing out discards them. Sign out anyway?')) return; logout(); }} t={t} setTweak={setTweak} />;
}

// Tiered boot (see index.html + deferred-loader.js):
//   Tier 2 (__PD_MODULES_READY):     dashboard + appearance — entry gates on this.
//   Tier 3 (__PD_MODULES_ALL_READY): the rest — streams in behind the dashboard; views
//                                    that need it show a brief spinner until it resolves.
const __pdLoad = (typeof window.__PD_LOAD_DEFERRED === 'function') ? window.__PD_LOAD_DEFERRED : (() => Promise.resolve());
window.__PD_MODULES_READY = __pdLoad(window.__PD_DEFERRED_PRIMARY || []);
window.__PD_MODULES_ALL_READY = window.__PD_MODULES_READY.then(() => __pdLoad(window.__PD_DEFERRED_REST || []));
ReactDOM.createRoot(document.getElementById('root')).render(<App />);
