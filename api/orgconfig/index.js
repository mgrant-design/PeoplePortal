/* api/orgconfig/index.js — the shared organization settings (appState doc "roster-support").
   GET  → offices, departments, titles, managers, weekStart, refLinks, flags, approvers, uniforms;
          permission grants and offboarding records only for those who may see them.
   GET  ?file=handbook | privacy  → { type, data }: the policy a new hire gets (section newHireForms)
   POST { section, value } → replaces one section. Admins, HR and leadership may save;
        flags (feature switches), approvers and uniforms (each title's group) are admin only (permission grants are saved through
        api/accesscontrol). uniformPrices replaces the prices inside uniforms, for uniform admins and admins. Saves carry the doc's _etag,
        so a stale save answers 409 instead of overwriting someone else's change.
        newHireForms is { payday, handbook, privacy }: a new file arrives as { name, contentBase64 } and is
        kept with the new hire forms (_shared/startdata.js); admins and HR only. */

const { handler, resolveCaller, HttpError } = require('../_shared/caller');
const { cosmos, queryAll, strip, collPath, loadSupportForWrite } = require('../_shared/cosmos');
const { currentStep, whoFor } = require('../_shared/approval-flow');
const { writeNotice } = require('../_shared/notices');
const { broadcast } = require('../_shared/push');
const { describeApproval, KIND_LABEL } = require('../_shared/approvals-text');
const announcementFiles = require('../_shared/announcement-files');
const startdata = require('../_shared/startdata');
const { PAYDAYS } = require('../_shared/onboarding-rules');
const { cleanSetting: cleanUniforms, cleanPrices, approversOf } = require('../_shared/uniform-rules');
const { FEATURE_DEFAULTS, isActive, offboardingInTree, seesAllOn, skillCatalog, DEFAULT_SKILLS, timeoffTypeList, DEFAULT_TIMEOFF_TYPES, APP_IDS, APP_REGISTRY, ROLE_IDS } = require('../_shared/access-rules');

// permission grants are saved through api/accesscontrol only
const SECTIONS = ['offices', 'departments', 'titles', 'managers', 'offboarding', 'refLinks', 'skills', 'timeoffTypes', 'announcements', 'observances'];
const WEEK_STARTS = [0, 1, 2];
const APP = collPath('appState');
const NO_APPROVERS = { timeoffFinal: '', offboarding: [], offer: [], uniform: [] };
const APPROVALS = collPath('approvals');

/* requests with a step still to be decided whose approvers come from a setting that just
   changed go to the new approvers; those on the step it waits on now are told */
async function rerouteWaiting(context, c, before, after) {
  const changed = Object.keys(after).filter(k => JSON.stringify(before[k] || '') !== JSON.stringify(after[k] || ''));
  if (!changed.length) return;
  const from = { email: c.identity.email, name: c.me.name || `${c.me.first || ''} ${c.me.last || ''}`.trim() };
  let moved = false;
  for (const r of await queryAll(APPROVALS, [['status', '=', 'pending']])) {
    const i = currentStep(r);
    // every step still to be decided whose approvers come from a changed setting, not only the current one
    let touched = false;
    const steps = r.steps.map((s) => {
      const source = String(s.source || '');
      if (s.status !== 'pending' || !source.startsWith('setting:') || !changed.includes(source.slice('setting:'.length))) return s;
      let who;
      try { who = whoFor(source, null, after, c.employees); } catch (e) { return s; }   // nobody set now: stays with whoever it waits on
      if (JSON.stringify(who) === JSON.stringify(s.who)) return s;
      touched = true;
      return { ...s, who };
    });
    if (!touched) continue;
    const next = { ...strip(r), steps, waitingOn: i >= 0 ? steps[i].who : [] };
    const up = await cosmos({ verb: 'POST', resId: APPROVALS, path: `/${APPROVALS}/docs`, body: next, partitionKey: next.id, upsert: true, ifMatch: r._etag });
    if (up.status === 412) continue;   // decided meanwhile
    if (up.status !== 200 && up.status !== 201) { context.log.warn('approval not moved to the new approver', next.id, up.status); continue; }
    moved = true;
    if (i < 0 || steps[i] === r.steps[i]) continue;   // the step it waits on now did not change: nobody new to tell
    const d = describeApproval(next);
    for (const to of steps[i].who.filter(e => !r.steps[i].who.includes(e))) {
      try {
        await writeNotice(context, { to, from, recipient: c.employees.find(e => (e.workEmail || '').toLowerCase() === to), title: `${KIND_LABEL[next.kind] || 'Request'} needs your approval`,
          body: [d.who, d.what, d.when].filter(Boolean).join(' · '), category: 'action', deepLink: { view: 'approvals', approvalId: next.id }, why: 'Approvers changed' });
      } catch (e) { context.log.warn('approval notice failed', e); }
    }
  }
  if (moved) broadcast(context, 'approvals-changed', {});
}

/* approvers: { timeoffFinal: email, offboarding: email[], offer: email[], uniform: email[] }, each an active roster person.
   offer and uniform used to be a single address, so a single address is still accepted and saved as a list of one. */
function cleanApprovers(v, employees) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'approvers must be an object');
  const roster = new Set(employees.filter(isActive).map(e => (e.workEmail || '').toLowerCase()).filter(Boolean));
  const one = (x) => {
    const e = String(x || '').trim().toLowerCase();
    if (e && !roster.has(e)) throw new HttpError(400, 'Not an active person on the roster: ' + e);
    return e;
  };
  if (v.offboarding !== undefined && !Array.isArray(v.offboarding)) throw new HttpError(400, 'offboarding approvers must be a list');
  const many = (x) => [...new Set((x === undefined || x === null ? [] : [].concat(x)).map(one).filter(Boolean))];
  return { timeoffFinal: one(v.timeoffFinal), offboarding: [...new Set((v.offboarding || []).map(one).filter(Boolean))], offer: many(v.offer), uniform: many(v.uniform) };
}

/* skills: [{ id, name, note }] with every id and name different */
function cleanSkills(v) {
  if (!Array.isArray(v) || v.length > 100) throw new HttpError(400, 'skills must be a list');
  const out = v.map(x => ({ id: String((x && x.id) || '').trim(), name: String((x && x.name) || '').trim().slice(0, 80), note: String((x && x.note) || '').trim().slice(0, 200) }));
  if (out.some(x => !/^[\w-]{1,40}$/.test(x.id) || !x.name)) throw new HttpError(400, 'Each skill needs a name');
  if (new Set(out.map(x => x.id)).size !== out.length || new Set(out.map(x => x.name.toLowerCase())).size !== out.length) throw new HttpError(400, 'Two skills cannot share a name');
  return out;
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
/* announcements: [{ id, title, body, start, end, by, at, attachment? }]. start/end are YYYY-MM-DD (end may be blank).
   attachment is where its picture or file is stored; _shared/announcement-files.js checks it before the save.
   by and at are kept for an announcement already stored and stamped for a new one. */
function cleanAnnouncements(v, stored, actor) {
  if (!Array.isArray(v) || v.length > 100) throw new HttpError(400, 'announcements must be a list');
  const was = new Map(((Array.isArray(stored) ? stored : [])).map(a => [a && a.id, a]));
  const now = new Date().toISOString();
  const out = v.map((x) => {
    const id = String((x && x.id) || '').trim();
    const title = String((x && x.title) || '').trim().slice(0, 120);
    const body = String((x && x.body) || '').trim().slice(0, 2000);
    const start = String((x && x.start) || '').trim();
    const end = String((x && x.end) || '').trim();
    if (!/^[\w-]{1,60}$/.test(id) || !title) throw new HttpError(400, 'Each announcement needs a title');
    if (!YMD.test(start) || (end && !YMD.test(end))) throw new HttpError(400, 'Dates must be YYYY-MM-DD');
    if (end && end < start) throw new HttpError(400, 'An announcement cannot end before it starts');
    const prior = was.get(id);
    const file = x.attachment && typeof x.attachment === 'object' ? { attachment: { name: x.attachment.name, path: x.attachment.path } } : {};
    return { id, title, body, start, end, by: (prior && prior.by) || actor, at: (prior && prior.at) || now, ...file };
  });
  if (new Set(out.map(x => x.id)).size !== out.length) throw new HttpError(400, 'Announcement ids must be different');
  return out;
}

/* observances: the dental calendar choices. { id, on } approves or hides a built-in date;
   { id, custom: true, name, month, day, endMonth?, endDay?, banner? } is a date the company added. */
function cleanObservances(v) {
  if (!Array.isArray(v) || v.length > 300) throw new HttpError(400, 'observances must be a list');
  const out = v.map((x) => {
    const id = String((x && x.id) || '').trim();
    if (!/^[\w-]{1,60}$/.test(id)) throw new HttpError(400, 'Each date needs an id');
    if (!(x && x.custom)) return { id, on: x && x.on === true };
    const name = String(x.name || '').trim().slice(0, 100);
    const month = Number(x.month), day = Number(x.day);
    if (!name || !(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) throw new HttpError(400, 'A date needs a name, a month and a day');
    const r = { id, custom: true, on: x.on !== false, name, month, day, banner: String(x.banner || '').trim().slice(0, 300) };
    if (x.endMonth || x.endDay) {
      const em = Number(x.endMonth), ed = Number(x.endDay);
      if (!(em >= 1 && em <= 12) || !(ed >= 1 && ed <= 31)) throw new HttpError(400, 'The end date needs a month and a day');
      r.endMonth = em; r.endDay = ed;
    }
    return r;
  });
  if (new Set(out.map(x => x.id)).size !== out.length) throw new HttpError(400, 'Date ids must be different');
  return out;
}

/* timeoffTypes: [{ id, name }], at least one, with every name different */
function cleanTimeoffTypes(v) {
  if (!Array.isArray(v) || !v.length || v.length > 40) throw new HttpError(400, 'Keep at least one kind of time off');
  const out = v.map(x => ({ id: String((x && x.id) || '').trim().slice(0, 40), name: String((x && x.name) || '').trim().slice(0, 40) }));
  if (out.some(x => !x.id || !x.name)) throw new HttpError(400, 'Each kind of time off needs a name');
  if (new Set(out.map(x => x.name.toLowerCase())).size !== out.length) throw new HttpError(400, 'Two kinds of time off cannot share a name');
  return out;
}

/* appAccess: who may open each app and report (access-rules.js lists them).
   Sent as { apps: { id: { on, roles, people: [email] } }, seeEverything: [email] }; saved with who added each named
   person and when. An item left as the default is not saved at all. */
function cleanAppAccess(v, employees, stored, actor) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'appAccess must be an object');
  const roster = new Set(employees.filter(isActive).map(e => (e.workEmail || '').toLowerCase()).filter(Boolean));
  const was = new Map();
  const note = (x) => { const e = String((x && x.email) || '').toLowerCase(); if (e) was.set(e, x); };
  ((stored && stored.seeEverything) || []).forEach(note);
  Object.values((stored && stored.apps) || {}).forEach(a => ((a && a.people) || []).forEach(note));
  const now = new Date().toISOString();
  const people = (list) => {
    if (list === undefined || list === null) return [];
    if (!Array.isArray(list)) throw new HttpError(400, 'people must be a list');
    return [...new Set(list.map(x => String((x && x.email) || x || '').trim().toLowerCase()).filter(Boolean))].map(e => {
      if (!roster.has(e)) throw new HttpError(400, 'Not an active person on the roster: ' + e);
      return was.get(e) || { email: e, by: actor, at: now };
    });
  };
  const apps = {};
  const given = v.apps && typeof v.apps === 'object' && !Array.isArray(v.apps) ? v.apps : {};
  Object.keys(given).forEach(id => {
    if (!APP_IDS.includes(id)) throw new HttpError(400, 'Unknown app or report: ' + id);
    const g = given[id] || {};
    const out = {};
    if (g.on === false) out.on = false;
    if (g.roles !== undefined && g.roles !== null) {
      if (!Array.isArray(g.roles) || g.roles.some(r => !ROLE_IDS.includes(r))) throw new HttpError(400, 'Unknown role for ' + id);
      const reg = APP_REGISTRY.find(a => a.id === id);
      const roles = ROLE_IDS.filter(r => g.roles.includes(r));
      if (JSON.stringify(roles) !== JSON.stringify(ROLE_IDS.filter(r => reg.roles.includes(r)))) out.roles = roles;
    }
    const named = people(g.people);
    if (named.length) out.people = named;
    if (Object.keys(out).length) apps[id] = out;
  });
  if (apps.appaccess && (apps.appaccess.on === false || apps.appaccess.roles)) {
    if (apps.appaccess.on === false || !apps.appaccess.roles.includes('admin')) throw new HttpError(400, 'Administrators must always be able to open this page');
  }
  return { apps, seeEverything: people(v.seeEverything) };
}
/* newHireForms: payDate (a payday), periodEnd (the last day it pays for), payday (its weekday), ein (the
   company's tax number), and the policies a new hire gets, each a PDF */
const POLICY_FILES = ['handbook', 'privacy'], POLICY_MAX = 10 * 1024 * 1024;
function cleanNewHireForms(v, stored) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'newHireForms must be an object');
  const was = stored || {}, out = {}, uploads = [];
  const day = (x) => (/^20\d{2}-\d{2}-\d{2}$/.test(x || '') && !isNaN(Date.parse(x + 'T12:00:00Z')) ? x : '');
  for (const k of ['payDate', 'periodEnd']) if (v[k]) { out[k] = day(v[k]); if (!out[k]) throw new HttpError(400, 'That isn’t a date'); }
  if (out.payDate && out.periodEnd && out.periodEnd > out.payDate) throw new HttpError(400, 'The pay period ends before its payday');
  if (out.payDate) out.payday = new Date(out.payDate + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  else if (v.payday) {
    if (!PAYDAYS.includes(v.payday)) throw new HttpError(400, 'Payday must be a day of the week');
    out.payday = v.payday;
  }
  if (v.ein) {
    const n = String(v.ein).replace(/\D/g, '');
    if (n.length !== 9) throw new HttpError(400, 'An EIN has nine digits');
    out.ein = n.slice(0, 2) + '-' + n.slice(2);
  }
  for (const k of POLICY_FILES) {
    const f = v[k];
    if (!f) continue;
    if (!f.contentBase64) { if (!was[k] || was[k].path !== f.path) throw new HttpError(409, 'Someone else just saved. Reload and try again.'); out[k] = was[k]; continue; }
    const data = Buffer.from(String(f.contentBase64), 'base64');
    if (data.length > POLICY_MAX) throw new HttpError(413, 'That file is larger than 10 MB');
    if (!data.subarray(0, 1024).includes('%PDF-')) throw new HttpError(400, 'Add a PDF');
    const path = `company/${k}-${Date.now()}.pdf`;
    uploads.push([path, data]);
    out[k] = { name: String(f.name || '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(-160) || k + '.pdf', path };
  }
  return { value: out, uploads };
}
/* the same settings as plain emails, so what a screen last saw compares with what is stored */
function plainAppAccess(v) {
  const em = (l) => (Array.isArray(l) ? l : []).map(x => String((x && x.email) || x || '').toLowerCase()).filter(Boolean).sort();
  const o = v && typeof v === 'object' ? v : {};
  const apps = {}; Object.keys(o.apps || {}).sort().forEach(id => { const a = o.apps[id] || {}; apps[id] = { on: a.on === false ? false : undefined, roles: a.roles, people: em(a.people) }; });
  return { apps, seeEverything: em(o.seeEverything) };
}

module.exports = handler(['GET', 'POST'], async ({ context, req, body }) => {
  const c = await resolveCaller(req);
  const { caps, flags } = c.access;

  if (req.method === 'GET') {
    const s = c.support || {};
    const file = (req.query || {}).file;
    if (file) {
      if (!flags.isAdmin && !flags.isHR) throw new HttpError(403, 'Only HR or an administrator can open this');
      const at = POLICY_FILES.includes(file) && ((s.newHireForms || {})[file] || {}).path, f = at && await startdata.readFile(at);
      if (!f) throw new HttpError(404, 'That file isn’t available');
      return { status: 200, body: { type: f.type, data: f.data.toString('base64') } };
    }
    const users = s.users || [];
    return { status: 200, body: {
      offices: s.offices || [], departments: s.departments || [], titles: s.titles || [], managers: s.managers || [],
      users: caps.viewAll ? users : users.filter(u => (u.email || '').toLowerCase() === c.identity.email),
      offboarding: !caps.offboardView ? [] : seesAllOn(c.access, 'offboarding') ? (s.offboarding || []) : offboardingInTree(s.offboarding || [], c.me, c.employees),
      weekStart: Number.isFinite(s.weekStart) ? s.weekStart : 1,
      refLinks: s.refLinks || [],
      skills: skillCatalog(s),
      timeoffTypes: timeoffTypeList(s),
      announcements: s.announcements || [], observances: s.observances || [],
      appAccess: s.appAccess || {},
      flags: s.flags || {},
      uniforms: s.uniforms || {},
      approvers: { ...NO_APPROVERS, ...(s.approvers || {}) },
      newHireForms: s.newHireForms || {},
    } };
  }

  const input = body || {};
  const isPrices = input.section === 'uniformPrices';
  if (isPrices ? !(flags.isAdmin || approversOf((c.support || {}).approvers).includes(c.identity.email.toLowerCase())) : !caps.viewAll) {
    throw new HttpError(403, isPrices ? 'Only a uniform admin can change the prices' : 'Not allowed to edit org config');
  }
  const isWeekStart = input.section === 'weekStart';
  const isFlags = input.section === 'flags';
  const isApprovers = input.section === 'approvers';
  const isSkills = input.section === 'skills';
  const isAppAccess = input.section === 'appAccess';
  const isUniforms = input.section === 'uniforms';
  const isNewHire = input.section === 'newHireForms';
  let uploads = [];
  if (isNewHire) {
    if (!flags.isAdmin && !flags.isHR) throw new HttpError(403, 'Only HR or an administrator can change the new hire forms');
    ({ value: input.value, uploads } = cleanNewHireForms(input.value, c.support && c.support.newHireForms));
  }
  if (isAppAccess) {
    if (!flags.isAdmin) throw new HttpError(403, 'Only an administrator can change who may open apps and reports');
    input.value = cleanAppAccess(input.value, c.employees, c.support && c.support.appAccess, c.identity.email);
  }
  if (input.section === 'timeoffTypes') input.value = cleanTimeoffTypes(input.value);
  if (input.section === 'announcements' || input.section === 'observances') {
    if (!flags.isAdmin && !flags.isHR) throw new HttpError(403, 'Only HR or an administrator can change announcements and the calendar');
    input.value = input.section === 'announcements' ? cleanAnnouncements(input.value, c.support && c.support.announcements, c.identity.email) : cleanObservances(input.value);
  }
  if (isSkills) {
    if (!flags.isAdmin) throw new HttpError(403, 'Only an administrator can change the skills list');
    input.value = cleanSkills(input.value);
  }
  if (isApprovers) {
    if (!flags.isAdmin) throw new HttpError(403, 'Only an administrator can set approvers');
    input.value = cleanApprovers(input.value, c.employees);
  }
  if (isUniforms || isPrices) {
    if (isUniforms && !flags.isAdmin) throw new HttpError(403, 'Only an administrator can change the uniform settings');
    if (!input.value || typeof input.value !== 'object' || Array.isArray(input.value)) throw new HttpError(400, input.section + ' must be an object');
    try { input.value = isPrices ? cleanPrices(input.value) : cleanUniforms(input.value); }
    catch (e) { if (e.status) throw new HttpError(e.status, e.message); throw e; }
  }
  if (isFlags) {
    if (!flags.isAdmin) throw new HttpError(403, 'Only an administrator can turn modules on or off');
    const v = input.value;
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'flags must be an object of module switches');
    const bad = Object.keys(v).filter(k => !Object.prototype.hasOwnProperty.call(FEATURE_DEFAULTS, k) || typeof v[k] !== 'boolean');
    if (bad.length) throw new HttpError(400, 'Unknown module or not true/false: ' + bad.join(', '));
  }
  if (isWeekStart && !WEEK_STARTS.includes(Number(input.value))) throw new HttpError(400, 'weekStart must be 0 (Sunday), 1 (Monday) or 2 (Tuesday)');
  if (!isWeekStart && !isFlags && !isApprovers && !isAppAccess && !isUniforms && !isNewHire && !isPrices && (!SECTIONS.includes(input.section) || !Array.isArray(input.value))) {
    throw new HttpError(400, 'Body must be { section: one of ' + SECTIONS.join('|') + '|flags|approvers|uniforms|newHireForms|uniformPrices|weekStart, value }');
  }

  // appState is partitioned by /type
  const raw = await loadSupportForWrite();
  // the screen sends the section as it last saw it; a different stored value means someone else saved first
  if (Object.prototype.hasOwnProperty.call(input, 'previous')) {
    const norm = (v) => (isWeekStart ? (Number.isFinite(Number(v)) ? Number(v) : 1)
      : isFlags ? { ...FEATURE_DEFAULTS, ...(v && typeof v === 'object' ? v : {}) }
      : isApprovers ? { ...NO_APPROVERS, ...(v && typeof v === 'object' ? v : {}) }
      : isAppAccess ? plainAppAccess(v)
      : isUniforms ? cleanUniforms(v)
      : isNewHire ? { days: ['payday', 'payDate', 'periodEnd', 'ein'].map(k => (v && v[k]) || ''), files: POLICY_FILES.map(k => ((v && v[k]) || {}).path || '') }
      : isPrices ? cleanPrices(v)
      : isSkills ? (Array.isArray(v) ? v : DEFAULT_SKILLS)   // never saved yet reads as the standing list
      : input.section === 'timeoffTypes' ? (Array.isArray(v) ? v : DEFAULT_TIMEOFF_TYPES)
      : (Array.isArray(v) ? v : []));
    const stored = isPrices ? cleanUniforms(raw && raw.uniforms).prices : raw ? raw[input.section] : undefined;
    if (JSON.stringify(norm(stored)) !== JSON.stringify(norm(input.previous))) throw new HttpError(409, 'Someone else just saved. Reload and try again.');
  }
  const isAnnouncements = input.section === 'announcements';
  if (isAnnouncements) input.value = await announcementFiles.settle(input.value, raw && raw.announcements);
  for (const [path, data] of uploads) await startdata.writeFile(path, data, 'application/pdf');
  const base = raw ? strip(raw) : { id: 'roster-support', type: 'roster-support' };
  const change = isPrices ? { uniforms: { ...cleanUniforms(base.uniforms), prices: input.value } } : { [input.section]: isWeekStart ? Number(input.value) : input.value };
  const next = { ...base, type: base.type || 'roster-support', ...change, updatedBy: c.identity.email, updatedAt: new Date().toISOString() };
  const up = await cosmos({ verb: 'POST', resId: APP, path: `/${APP}/docs`, body: next, partitionKey: next.type, upsert: true, ifMatch: raw ? raw._etag : undefined });
  if (up.status === 412) throw new HttpError(409, 'Someone else just saved. Reload and try again.');
  if (up.status !== 200 && up.status !== 201) throw new Error('org config write failed: ' + up.status);
  if (isAnnouncements) await announcementFiles.tidy(context, raw && raw.announcements, input.value);
  // the setting is saved; a failure moving the waiting requests is logged and does not undo that
  if (isApprovers) {
    try { await rerouteWaiting(context, c, { ...NO_APPROVERS, ...((raw && raw.approvers) || {}) }, input.value); }
    catch (e) { context.log.error('moving waiting requests to the new approver failed', e); }
  }
  return { status: 200, body: { ok: true, [input.section]: input.value } };
});
