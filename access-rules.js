/* access-rules.js — the one copy of the rules that turn a roster record and its
   permission flags into an access level and capabilities. Loaded as a plain script by
   index.html and copied into api/_shared/ for the server (deploy workflow, npm run sync). */

(function () {
  const COMPANY_DOMAINS = ['puredental.com', 'foureversmile.com', 'puredentallab.com'];

  const LEVEL_LABELS = { admin: 'Administrator', hr: 'HR & Payroll', leadership: 'Leadership', accounting: 'Accounting', manager: 'Manager', supervisor: 'Supervisor', employee: 'Employee' };

  /* feature switches and their state before an admin saves any */
  const FEATURE_DEFAULTS = { scheduler: true, timeclock: true, reviews: true, offboarding: true, offices: true, reports: true, ask: true, askhr: true, library: true, scrubs: true, applicants: true, paychex: false };

  /* a person who can sign in: anyone on the roster not Terminated or Suspended */
  const INACTIVE_STATUSES = ['Terminated', 'Suspended'];
  function isActive(emp) { return !!emp && !INACTIVE_STATUSES.includes(emp.status); }

  /* does this access see the whole company on a page? company-wide view always does;
     See Everyone does when its page list is empty or names the page */
  function seesAllOn(access, pageId) {
    if (!access) return false;
    if (access.caps && access.caps.viewAll) return true;
    const sa = access.seeAll;
    return !!(sa && sa.on && (!sa.pages.length || sa.pages.indexOf(pageId) >= 0));
  }

  /* me plus everyone below them, following managerEmail down every level */
  function reportingTree(me, employees) {
    const ids = new Set([me.id]);
    const emails = new Set([String(me.workEmail || '').toLowerCase()]);
    let changed = true;
    while (changed) {
      changed = false;
      employees.forEach(e => {
        if (!ids.has(e.id) && e.managerEmail && emails.has(e.managerEmail.toLowerCase())) {
          ids.add(e.id); emails.add(String(e.workEmail || '').toLowerCase()); changed = true;
        }
      });
    }
    return employees.filter(e => ids.has(e.id));
  }

  /* offboarding records about people in me's reporting tree (matched by empId) */
  function offboardingInTree(records, me, employees) {
    const ids = new Set(reportingTree(me, employees).map(e => e.id));
    return records.filter(r => ids.has(r.empId));
  }

  /* work email: first name dot last name; New Jersey hires get the second domain, everyone
     else the first. Letters only; a number is added when the address is taken. */
  function domainForOffice(office) { return /jersey|totowa/i.test(office || '') ? COMPANY_DOMAINS[1] : COMPANY_DOMAINS[0]; }
  function workEmailFor(first, last, office, takenEmails) {
    const PLAIN = { 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ł': 'l', 'đ': 'd', 'ð': 'd', 'þ': 'th' };
    const plain = (s) => String(s || '').toLowerCase().replace(/[øæœßłđðþ]/g, (ch) => PLAIN[ch]).normalize('NFD').replace(/[^a-z]/g, '');
    const taken = new Set((takenEmails || []).map(e => String(e || '').toLowerCase()));
    const local = [plain(first), plain(last)].filter(Boolean).join('.');
    const domain = domainForOffice(office);
    let address = `${local}@${domain}`;
    for (let n = 2; taken.has(address); n++) address = `${local}${n}@${domain}`;
    return address;
  }

  /* folds a roster location into its office name */
  function normLoc(l) {
    const s = (l || '').toLowerCase();
    if (!s) return 'Unassigned';
    if (s.includes('remote')) return 'Remote';
    if (s.includes('hauppauge')) return 'Hauppauge';
    if (s.includes('garden')) return 'Garden City';
    if (s.includes('manorville')) return 'Manorville';
    if (s.includes('wading')) return 'Wading River';
    if (s.includes('islandia')) return 'Islandia';
    if (s.includes('jersey')) return 'New Jersey';
    if (s.includes('totowa')) return 'New Jersey';   /* Four Ever Smile Dental Spa — Totowa, NJ */
    if (s.includes('buffalo')) return 'Buffalo';
    return l;
  }

  /* offices a person may schedule, as folded office names: unset → their own office;
     ['*'] → all; a list → the listed offices that exist */
  function schedulableOffices({ me, perms, allOffices }) {
    const list = perms && Array.isArray(perms.schedLocations) ? perms.schedLocations : [];
    if (!list.length) return [normLoc(me.location)];
    const all = [...new Set(allOffices.map(normLoc))];
    if (list.includes('*')) return all;
    const picked = new Set(list.map(normLoc));
    return all.filter(o => picked.has(o));
  }

  /* a person's scheduling level for one office, from their Schedules setting:
     'edit' for an admin anywhere; for others with scheduling access, the offices in
     schedLocations (['*'] = all), or with none set their own office if they manage or
     supervise; HR and leadership otherwise read ('view'); everyone else sees only their own. */
  function scheduleLevel({ me, perms, flags, caps, office }) {
    const o = normLoc(office);
    if (flags.isAdmin) return 'edit';
    if (caps.schedule) {
      const list = perms && Array.isArray(perms.schedLocations) ? perms.schedLocations : [];
      if (list.length) { if (list.includes('*') || list.some(x => normLoc(x) === o)) return 'edit'; }
      else if ((flags.isManager || flags.isSupervisor) && o === normLoc(me.location)) return 'edit';
    }
    return caps.viewAll ? 'view' : 'none';
  }

  /* the offices (from a list of office names) this person may edit */
  function editableOfficeNames({ me, perms, flags, caps }, offices) {
    return offices.filter(o => scheduleLevel({ me, perms, flags, caps, office: o }) === 'edit');
  }

  /* may this person schedule someone from this department? Unset or ['*'] = any team. */
  function canScheduleTeam({ perms, flags }, department) {
    if (flags.isAdmin) return true;
    const list = perms && Array.isArray(perms.schedTeams) ? perms.schedTeams : [];
    return !list.length || list.includes('*') || list.includes(department);
  }

  function domainAllowed(email) {
    return COMPANY_DOMAINS.includes(String(email || '').toLowerCase().split('@')[1] || '');
  }

  /* REPORTING LINES — a roster record holds a manager two ways: managerEmail, which decides
     who approves their requests and whose team they are on, and manager, the name shown on
     their profile. The name now follows the email whenever the email is saved, but older
     records can hold the two out of step. reportingIssues finds them:
       disagree  the name shown is not the person the email points at
       nowhere   the email is not an active person on the roster
       noEmail   a name is shown but no email, so nothing is routed to anyone
       unnamed   an email with no name shown
     Each carries a suggestion when the name shown matches exactly one active person. */
  const foldName = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/,.*$/, '').replace(/[^a-z0-9]/g, '');
  const fullName = (e) => `${(e && e.first) || ''} ${(e && e.last) || ''}`.trim();
  function reportingIssues(employees) {
    const active = (employees || []).filter(isActive);
    const lower = (v) => String(v || '').trim().toLowerCase();
    const byEmail = {};
    active.forEach(e => { if (lower(e.workEmail)) byEmail[lower(e.workEmail)] = e; });
    const sameName = (text, person) => { const a = foldName(text), b = foldName(fullName(person)); return !!a && !!b && (a === b || a.startsWith(b) || b.startsWith(a)); };
    const out = [];
    active.forEach(e => {
      const text = String(e.manager || '').trim(), email = lower(e.managerEmail);
      if (!text && !email) return;   // nobody on file: nothing to disagree
      const boss = email ? byEmail[email] : null;
      let kind = '';
      if (email && !boss) kind = 'nowhere';
      else if (boss && !text) kind = 'unnamed';
      else if (boss && !sameName(text, boss)) kind = 'disagree';
      else if (!email && text) kind = 'noEmail';
      if (!kind) return;
      const named = text ? active.filter(c => c.id !== e.id && sameName(text, c)) : [];
      out.push({ id: e.id, name: fullName(e), kind, shown: text, email, emailName: boss ? fullName(boss) : '',
        suggestion: named.length === 1 ? { email: lower(named[0].workEmail), name: fullName(named[0]) } : null });
    });
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  /* SKILLS — what a person is qualified to do, kept on their roster record as
     [{ id, asOf: 'YYYY-MM-DD' }]. The list of skills an admin has set up lives in the shared
     settings; until one is saved these three stand in. A shift offered for a swap goes only
     to people who hold every skill its owner holds, so a surgical assistant's shift is
     never taken by someone who cannot assist in surgery. A skill taken off the list stops
     counting for anyone. */
  const DEFAULT_SKILLS = [
    { id: 'clinical-da', name: 'Clinical Dental Assistant', note: 'Assistants for general Dentistry' },
    { id: 'surgical-da', name: 'Surgical Dental Assistant', note: 'Assist with FES Surgeries' },
    { id: 'implant-maintenance', name: 'Implant Maintenance Provider', note: '' },
  ];
  const skillCatalog = (support) => (support && Array.isArray(support.skills) ? support.skills : DEFAULT_SKILLS);
  /* the kinds of time off a person can ask for; set on the Organization page, these four until then */
  const DEFAULT_TIMEOFF_TYPES = ['Vacation', 'Sick', 'Unpaid', 'Bereavement'].map(name => ({ id: name.toLowerCase(), name }));
  const timeoffTypeList = (support) => (support && Array.isArray(support.timeoffTypes) ? support.timeoffTypes : DEFAULT_TIMEOFF_TYPES);
  /* the ids of the listed skills this person holds */
  function heldSkillIds(person, catalog) {
    const known = new Set((catalog || []).map(s => s.id));
    return [...new Set((Array.isArray(person && person.skills) ? person.skills : []).map(h => h && h.id).filter(id => known.has(id)))];
  }
  /* the skills the owner holds that the taker does not: empty means the taker can cover the shift */
  function skillsLacking(taker, owner, catalog) {
    const have = new Set(heldSkillIds(taker, catalog));
    const need = new Set(heldSkillIds(owner, catalog));
    return (catalog || []).filter(s => need.has(s.id) && !have.has(s.id));
  }

  /* DEVELOPERS — until the portal goes live, the people building it hold every role at
     once (administrator, HR & Payroll, leadership, accounting and manager), here and on the
     server, so each part can be seen and tried end to end. The View as button beside the
     profile picture narrows what the page shows to any
     one role. REMOVE THIS LIST BEFORE GO LIVE: with it empty, nothing here changes anyone's access. */
  const DEVELOPERS = ['mgrant@puredental.com', 'ryan.grant@puredental.com'];
  const isDeveloper = (me) => DEVELOPERS.includes(String((me && (me.workEmail || me.email)) || '').trim().toLowerCase());

  /* viewAs: an admin preview level ('leadership', 'hr', 'accounting', 'supervisor',
     'manager', 'admin', or 'employee'); applied before capabilities are derived. */
  function deriveAccessCore({ me, perms, hasReports, isListedManager, viewAs }) {
    perms = perms || {};
    const dept = (me.department || '').toLowerCase();
    const title = (me.jobTitle || '').toLowerCase();

    let isExec = /\b(ceo|chief|coo|cfo|president|owner|principal)\b/.test(title) || ['leadership', 'management team', 'management', 'pure management'].includes(dept);
    let isHR = /human resources|payroll/.test(dept) || /\b(human resources|payroll|people ops)\b/.test(title);
    let isAccounting = /accounting/.test(dept) || /\b(controller|accountant|bookkeeper)\b/.test(title);
    let isSupervisor = (!!perms.supervisor || /\b(supervisor|team lead|lead)\b/.test(title)) && !/\b(manager|director)\b/.test(title) && !hasReports;
    let isManager = (!!perms.manager || !!me.isManager || !!isListedManager || !!hasReports
      || /\b(manager|director)\b/.test(title)) && !isSupervisor;
    let isAdmin = !!perms.admin;
    const developer = isDeveloper(me);
    if (developer) { isExec = isHR = isAccounting = isAdmin = isManager = true; isSupervisor = false; }

    if (viewAs) {
      isExec = viewAs === 'leadership'; isHR = viewAs === 'hr'; isAccounting = viewAs === 'accounting';
      isSupervisor = viewAs === 'supervisor'; isManager = viewAs === 'manager'; isAdmin = viewAs === 'admin';
    }

    const seeAll = { on: !!perms.seeAll, pages: Array.isArray(perms.seeAllPages) ? perms.seeAllPages : [] };
    const level = isAdmin ? 'admin' : isHR ? 'hr' : isExec ? 'leadership' : isAccounting ? 'accounting' : isManager ? 'manager' : isSupervisor ? 'supervisor' : 'employee';

    const viewAll = isAdmin || isHR || isExec;
    const viewTeam = isManager || isSupervisor;
    const caps = {
      viewAll, viewTeam,
      seeInactive: viewAll,
      schedule: isAdmin || isHR || isExec || isManager || isSupervisor,
      onboardStatus: viewAll || isManager || isSupervisor,
      offboard: isAdmin || isHR || (isManager && !isExec),
      offboardView: isAdmin || isHR || isManager || isExec,
      print: !!perms.canPrint || isAdmin || isHR,
      suspend: !!perms.canSuspend || isAdmin || isHR,
      terminate: !!perms.canTerminate || isAdmin || isHR,
      deleteApplicants: !!perms.canDelete || isAdmin,   // delete an applicant for good
      uniforms: perms.uniforms !== false,   // on for everyone until an administrator turns it off
      manageUsers: isAdmin,
      hire: isAdmin || isHR || (isManager && !isExec),
      offices: isAdmin || isHR,
      payroll: isHR || isAccounting,
      reports: isAdmin || isHR || isExec || isManager || isSupervisor || isAccounting,
      relations: isAdmin || isHR || isManager,
      askHR: isAdmin || isHR || isExec || isManager || isSupervisor,
      recruiting: isAdmin || isHR || isExec || isManager,
      outbox: isAdmin || isHR || isExec || isManager,
      feedbackView: true,   // everyone posts requests and edits their own; the rest is for administrators
    };
    return { level, label: LEVEL_LABELS[level], seeAll, flags: { isExec, isHR, isAccounting, isManager, isSupervisor, isAdmin, isDeveloper: developer }, previewing: !!viewAs, caps, perms };
  }

  /* a birth date as month and day only ("03-14"), from "1990-03-14" or "3/14/1990"; managers
     see their team's birthdays this way, without the year */
  function monthDay(v) {
    const s = String(v || '').trim();
    let m = /^\d{4}-(\d{2})-(\d{2})/.exec(s);
    if (m) return m[1] + '-' + m[2];
    m = /^(\d{1,2})\/(\d{1,2})\/\d{2,4}/.exec(s);
    if (m) return m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0');
    return '';
  }
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  /* "03-14" reads "March 14"; a full date is shown as stored */
  function birthdayLabel(v) {
    const m = /^(\d{2})-(\d{2})$/.exec(String(v || ''));
    return m && MONTH_NAMES[+m[1] - 1] ? MONTH_NAMES[+m[1] - 1] + ' ' + (+m[2]) : (v || '');
  }


  /* ---------- who may open each app and report ----------
     Every app and report is listed here once, with the roles that open it today. An admin can
     then, per item: turn it off, change its roles (several are fine: any one of them opens it),
     or name people who may open it. A separate "sees everything" list names people who open all
     of them. An item the admin has not touched keeps these defaults. New apps and reports are
     added to this list, so none can be left out of the Security page. */
  const APP_ROLES = [
    ['admin', 'Administrator'], ['hr', 'HR & Payroll'], ['leadership', 'Leadership'], ['accounting', 'Accounting'],
    ['manager', 'Manager'], ['supervisor', 'Supervisor'], ['everyone', 'Everyone'],
  ];
  const MGMT = ['admin', 'hr', 'leadership', 'manager', 'supervisor'];
  const APP_REGISTRY = [
    { id: 'dashboard', label: 'Home', group: 'Everyone', roles: ['everyone'] },
    { id: 'people', label: 'People', group: 'People', roles: ['everyone'] },
    { id: 'applicants', label: 'Applicants', group: 'People', roles: ['admin', 'hr', 'leadership', 'manager'] },
    { id: 'onboarding', label: 'Onboarding', group: 'People', roles: MGMT },
    { id: 'offboarding', label: 'Offboarding', group: 'People', roles: ['admin', 'hr', 'leadership', 'manager'] },
    { id: 'reviews', label: 'Reviews', group: 'People', roles: ['everyone'] },
    { id: 'scheduler', label: 'Schedule', group: 'My work', roles: ['everyone'] },
    { id: 'timeclock', label: 'Time clock', group: 'My work', roles: ['everyone'] },
    { id: 'library', label: 'Learning', group: 'My work', roles: ['everyone'] },
    { id: 'scrubs', label: 'Uniforms', group: 'My work', roles: ['everyone'] },
    { id: 'ask', label: 'Ask Riley', group: 'My work', roles: ['everyone'] },
    { id: 'askhr', label: 'Ask HR', group: 'Management', roles: MGMT },
    { id: 'reports', label: 'Reports', group: 'Reports', roles: [...MGMT, 'accounting'] },
    { id: 'feedback', label: 'Roadmap', group: 'Everyone', roles: ['everyone'] },
    { id: 'offices', label: 'Offices', group: 'Settings', roles: ['admin', 'hr'] },
    { id: 'diredit', label: 'People editor', group: 'Management', roles: ['admin', 'hr'] },
    { id: 'organization', label: 'Organization', group: 'Settings', roles: ['admin'] },
    { id: 'security', label: 'Permissions', group: 'Settings', roles: ['admin'] },
    { id: 'modules', label: 'Modules', group: 'Settings', roles: ['admin'] },
    { id: 'rileysettings', label: 'Riley settings', group: 'Settings', roles: ['admin'] },
    { id: 'outbox', label: 'Outbox', group: 'Management', roles: ['admin', 'hr', 'leadership', 'manager'] },
    { id: 'appaccess', label: 'App and report security', group: 'Settings', roles: ['admin'] },
  ];
  const APP_IDS = APP_REGISTRY.map(a => a.id);
  const ROLE_IDS = APP_ROLES.map(r => r[0]);
  /* the roles a person holds right now, from their access */
  function rolesHeld(access) {
    const f = (access && access.flags) || {};
    const out = ['everyone'];
    if (f.isAdmin) out.push('admin'); if (f.isHR) out.push('hr'); if (f.isExec) out.push('leadership');
    if (f.isAccounting) out.push('accounting'); if (f.isManager) out.push('manager'); if (f.isSupervisor) out.push('supervisor');
    return out;
  }
  const emailsIn = (list) => (Array.isArray(list) ? list : []).map(x => String((x && x.email) || x || '').trim().toLowerCase()).filter(Boolean);
  /* true / false when the admin's settings decide, null when they have nothing to say (the
     screen's own rule then applies, as before). Developers are never locked out, except while
     previewing another view. */
  function appAllowed(appId, access, email, settings) {
    if (!access) return null;
    if (access.flags && access.flags.isDeveloper && !access.previewing) return true;
    const cfg = settings && settings.apps && settings.apps[appId];
    const em = String(email || '').trim().toLowerCase();
    const everything = emailsIn(settings && settings.seeEverything).includes(em);
    if (!cfg && !everything) return null;
    if (cfg && cfg.on === false) return false;
    if (everything || (cfg && emailsIn(cfg.people).includes(em))) return true;
    const reg = APP_REGISTRY.find(a => a.id === appId);
    const roles = cfg && Array.isArray(cfg.roles) ? cfg.roles : (reg ? reg.roles : []);
    const held = rolesHeld(access);
    return roles.some(r => held.includes(r));
  }

  const api = { APP_ROLES, APP_REGISTRY, APP_IDS, ROLE_IDS, rolesHeld, appAllowed, monthDay, birthdayLabel, COMPANY_DOMAINS, LEVEL_LABELS, FEATURE_DEFAULTS, isActive, seesAllOn, scheduleLevel, editableOfficeNames, canScheduleTeam, reportingTree, offboardingInTree, domainForOffice, workEmailFor, normLoc, schedulableOffices, domainAllowed, deriveAccessCore, DEVELOPERS, isDeveloper, DEFAULT_SKILLS, skillCatalog, DEFAULT_TIMEOFF_TYPES, timeoffTypeList, heldSkillIds, skillsLacking, reportingIssues };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PD_ACCESS_RULES = api;
})();
