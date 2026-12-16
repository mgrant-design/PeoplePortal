const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const { loadEndpoint } = require('./helpers/endpoint');
const R = require('../_shared/access-rules');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');

const P = (id, first, extra = {}) => ({ id, first, last: first + 'son', workEmail: first.toLowerCase() + '@puredental.com', department: 'Clinical Team', jobTitle: 'Dental Assistant', location: 'Manorville', status: 'Active', ...extra });
const held = (...ids) => ids.map(id => ({ id, asOf: '2026-06-01' }));
const hal = P('h1', 'Hal', { department: 'Human Resources', jobTitle: 'HR Generalist' });
const ada = P('a1', 'Ada', { department: 'IT', jobTitle: 'Systems' });
const mia = P('m1', 'Mia', { department: 'Front Desk', jobTitle: 'Office Manager' });
const eli = P('e1', 'Eli', { managerEmail: 'mia@puredental.com', skills: held('clinical-da', 'surgical-da') });   // offers shifts; holds two skills
const pat = P('p1', 'Pat', { managerEmail: 'mia@puredental.com', skills: held('clinical-da') });                     // holds only one of them
const sue = P('s1', 'Sue', { managerEmail: 'mia@puredental.com', skills: held('clinical-da', 'surgical-da', 'implant-maintenance') });   // holds more
const ned = P('n1', 'Ned', { managerEmail: 'mia@puredental.com' });                                                  // holds none
const oz = P('o1', 'Oz', { location: 'Totowa', managerEmail: 'rex@puredental.com' });
const employees = [hal, ada, mia, eli, pat, sue, ned, oz];
const baseSupport = { users: [{ email: 'ada@puredental.com', admin: true }], managers: [], offices: [{ name: 'Manorville' }, { name: 'Totowa' }], approvers: {} };

/* ---------- the rule itself ---------- */
test('a shift can be covered by someone who holds every skill its owner holds', () => {
  const cat = R.DEFAULT_SKILLS;
  const lack = (taker, owner) => R.skillsLacking(taker, owner, cat).map(s => s.id);
  assert.deepEqual(lack(sue, eli), []);                       // holds more than needed
  assert.deepEqual(lack(eli, eli), []);                       // exactly the same
  assert.deepEqual(lack(pat, eli), ['surgical-da']);          // missing one
  assert.deepEqual(lack(ned, eli), ['clinical-da', 'surgical-da']);
  assert.deepEqual(lack(ned, ned), []);                       // an owner with no skills can be covered by anyone
  assert.deepEqual(lack(eli, ned), []);
});
test('a skill that is not on the list counts for nothing', () => {
  const owner = { skills: held('surgical-da', 'retired-skill') };
  assert.deepEqual(R.heldSkillIds(owner, R.DEFAULT_SKILLS), ['surgical-da']);
  assert.deepEqual(R.skillsLacking({ skills: [] }, owner, [{ id: 'clinical-da', name: 'C' }]).map(s => s.id), []);   // the list no longer has it
});
test('the three starting skills are the ones asked for, and a saved list replaces them', () => {
  assert.deepEqual(R.DEFAULT_SKILLS.map(s => s.name), ['Clinical Dental Assistant', 'Surgical Dental Assistant', 'Implant Maintenance Provider']);
  assert.equal(R.skillCatalog({}), R.DEFAULT_SKILLS);
  assert.deepEqual(R.skillCatalog({ skills: [{ id: 'x', name: 'X' }] }), [{ id: 'x', name: 'X' }]);
  assert.deepEqual(R.skillCatalog({ skills: [] }), []);
});

/* ---------- the list of skills: admins only ---------- */
const org = (email, extra = {}) => loadEndpoint('orgconfig', { identity: { email }, employees, support: baseSupport, ...extra });
const savedSupport = (ep) => ep.calls.find(c => c.verb === 'POST' && c.resId.endsWith('/appState'));
test('everyone gets the skills list, which starts as the three standing skills', async () => {
  const r = await org(pat.workEmail).call({ method: 'GET' });
  assert.deepEqual(r.body.skills.map(s => s.id), ['clinical-da', 'surgical-da', 'implant-maintenance']);
});
test('only an administrator can change the list, and each skill needs its own name', async () => {
  const add = { section: 'skills', value: [...R.DEFAULT_SKILLS, { id: 'new1', name: 'Sedation Assistant' }] };
  const hr = org(hal.workEmail); assert.equal((await hr.call({ method: 'POST', body: add })).status, 403); assert.equal(savedSupport(hr), undefined);
  const admin = org(ada.workEmail); assert.equal((await admin.call({ method: 'POST', body: add })).status, 200);
  assert.equal(savedSupport(admin).body.skills.length, 4);
  for (const bad of [[{ id: 'a', name: '' }], [{ id: 'a', name: 'X' }, { id: 'b', name: 'x' }], [{ id: 'a', name: 'X' }, { id: 'a', name: 'Y' }], [{ id: 'bad id!', name: 'X' }], 'none']) {
    assert.equal((await org(ada.workEmail).call({ method: 'POST', body: { section: 'skills', value: bad } })).status, 400, JSON.stringify(bad));
  }
});
test('the first save of the list works even though it was never saved before', async () => {
  const ep = org(ada.workEmail);
  const r = await ep.call({ method: 'POST', body: { section: 'skills', value: R.DEFAULT_SKILLS.slice(0, 2), previous: R.DEFAULT_SKILLS } });
  assert.equal(r.status, 200);
});

/* ---------- a manager sets a person's skills ---------- */
const roster = (email, support = baseSupport) => loadEndpoint('roster', { identity: { email }, employees, support });
const setSkills = (ep, id, skills) => ep.call({ method: 'POST', body: { action: 'skills', id, skills } });
const wroteRoster = (ep) => ep.calls.find(c => c.verb === 'POST' && c.resId.endsWith('/roster'));
test('a manager sets the skills and as-of dates of their own team member, and it is stamped', async () => {
  const ep = roster(mia.workEmail);
  const r = await setSkills(ep, 'p1', [{ id: 'clinical-da', asOf: '2026-09-15' }, { id: 'surgical-da', asOf: '2026-10-01' }]);
  assert.equal(r.status, 200);
  const doc = wroteRoster(ep).body;
  assert.deepEqual(doc.skills, [{ id: 'clinical-da', asOf: '2026-09-15' }, { id: 'surgical-da', asOf: '2026-10-01' }]);
  assert.equal(doc.skillsBy, 'Mia Miason'); assert.ok(doc.skillsAt);
  assert.equal(doc.jobTitle, 'Dental Assistant');   // nothing else on the record moved
});
test('a missing as-of date is today, and skills can be cleared', async () => {
  const ep = roster(mia.workEmail);
  await setSkills(ep, 'p1', [{ id: 'clinical-da' }]);
  assert.equal(wroteRoster(ep).body.skills[0].asOf, new Date().toISOString().slice(0, 10));
  const clear = roster(mia.workEmail); assert.equal((await setSkills(clear, 'e1', [])).status, 200); assert.deepEqual(wroteRoster(clear).body.skills, []);
});
test('only managers and above set skills, only for their own team, and never their own', async () => {
  const mgr = roster(mia.workEmail);
  assert.equal((await setSkills(mgr, 'o1', held('clinical-da'))).status, 403);          // not on her team
  assert.equal((await setSkills(mgr, 'm1', held('clinical-da'))).status, 403);          // herself
  assert.equal(wroteRoster(mgr), undefined);
  const staff = roster(pat.workEmail); assert.equal((await setSkills(staff, 'p1', held('clinical-da'))).status, 403);
  assert.equal((await setSkills(roster(hal.workEmail), 'o1', held('clinical-da'))).status, 200);   // HR, anyone
});
test('a skill must be on the list, once, with a real date', async () => {
  for (const bad of [[{ id: 'made-up' }], [{ id: 'clinical-da' }, { id: 'clinical-da' }], [{ id: 'clinical-da', asOf: 'soon' }], [{ id: 'clinical-da', asOf: '2026-13-45' }], 'all']) {
    const ep = roster(mia.workEmail); assert.equal((await setSkills(ep, 'p1', bad)).status, 400, JSON.stringify(bad)); assert.equal(wroteRoster(ep), undefined);
  }
  const custom = roster(mia.workEmail, { ...baseSupport, skills: [{ id: 'sedation', name: 'Sedation Assistant' }] });
  assert.equal((await setSkills(custom, 'p1', [{ id: 'sedation' }])).status, 200);
  assert.equal((await setSkills(roster(mia.workEmail, { ...baseSupport, skills: [{ id: 'sedation', name: 'Sedation Assistant' }] }), 'p1', [{ id: 'clinical-da' }])).status, 400);   // no longer on the list
});
test('the roster sends the skills list with the people', async () => {
  const r = await roster(hal.workEmail).call({ method: 'GET' });
  assert.deepEqual(r.body.skills.map(s => s.id), R.DEFAULT_SKILLS.map(s => s.id));
  assert.deepEqual(r.body.employees.find(e => e.id === 'e1').skills, held('clinical-da', 'surgical-da'));
});

/* ---------- swaps: only people with the offerer's skills can take an offered shift ---------- */
const WEEK = '2026-11-16';
const shift = (id, empId, extra = {}) => ({ id, empId, date: '2026-11-17', start: '08:00', end: '16:00', pub: true, ...extra });
function world(shifts, support = baseSupport) {
  const store = { approvals: {}, schedules: { [`${WEEK}__Manorville`]: { id: `${WEEK}__Manorville`, office: 'Manorville', weekKey: WEEK, published: true, shifts, _etag: '"w1"' } } };
  let v = 1;
  const cosmos = async (c) => {
    const m = /\/colls\/(approvals|schedules)(\/docs\/([^/]+))?$/.exec(c.resId);
    if (!m) return undefined;
    const coll = store[m[1]];
    if (c.verb === 'GET' && m[3]) return coll[m[3]] ? { status: 200, body: coll[m[3]] } : { status: 404, body: {} };
    if (c.verb === 'GET') return { status: 200, body: { Documents: Object.values(coll) } };
    if (c.verb === 'POST') {
      const cur = coll[c.body.id];
      if (c.ifMatch && cur && cur._etag !== c.ifMatch) return { status: 412, body: {} };
      coll[c.body.id] = { ...c.body, _etag: '"v' + (++v) + '"' }; return { status: 200, body: coll[c.body.id] };
    }
    return undefined;
  };
  const ep = (name, who) => loadEndpoint(name, { identity: { email: who.workEmail }, employees, support, cosmos });
  return {
    store,
    claim: (who, shiftId = 's1') => ep('approvals', who).call({ method: 'POST', body: { action: 'submit', kind: 'swapAccept', payload: { office: 'Manorville', weekKey: WEEK, shiftId } } }),
    read: (who) => ep('schedule', who).call({ method: 'GET', query: { office: 'Manorville', weekKey: WEEK } }),
  };
}
const offered = (extra = {}) => [shift('s1', 'e1', { offered: true, offeredBy: 'e1', ...extra })];

test('someone without the offerer\'s skills cannot claim an offered shift, and is told which skill', async () => {
  const w = world(offered());
  const r = await w.claim(pat);
  assert.equal(r.status, 403); assert.match(r.body.error, /Surgical Dental Assistant/); assert.doesNotMatch(r.body.error, /Clinical Dental Assistant/);
  assert.deepEqual(Object.keys(w.store.approvals), []);
  const none = await w.claim(ned); assert.equal(none.status, 403); assert.match(none.body.error, /Clinical Dental Assistant, Surgical Dental Assistant/);
});
test('someone who holds every skill the offerer holds can claim it, including someone who holds more', async () => {
  assert.equal((await world(offered()).claim(sue)).status, 200);
  const same = P('x1', 'Xan', { managerEmail: 'mia@puredental.com', skills: held('clinical-da', 'surgical-da') });
  employees.push(same);
  try { assert.equal((await world(offered()).claim(same)).status, 200); } finally { employees.pop(); }
});
test('an offerer with no skills on file can be covered by anyone', async () => {
  assert.equal((await world([shift('s1', 'n1', { offered: true, offeredBy: 'n1' })]).claim(pat)).status, 200);
});
test('a shift the manager has marked up for grabs is not held to skills', async () => {
  assert.equal((await world([shift('s1', 'e1', { open: true })]).claim(ned)).status, 200);
});
test('when an admin takes a skill off the list, it stops being required', async () => {
  const support = { ...baseSupport, skills: [{ id: 'clinical-da', name: 'Clinical Dental Assistant' }] };   // surgical is gone
  assert.equal((await world(offered(), support).claim(pat)).status, 200);
});

/* ---------- swaps: only those people see the offer ---------- */
const flagsOf = (r, id = 's1') => { const s = r.body.schedules[0].shifts.find(x => x.id === id); return { offered: s.offered, offeredBy: s.offeredBy, skillMismatch: s.skillMismatch, empId: s.empId }; };
test('staff without the skills see an ordinary shift, with no sign it is offered', async () => {
  const w = world(offered());
  const seen = flagsOf(await w.read(pat));
  assert.deepEqual(seen, { offered: undefined, offeredBy: undefined, skillMismatch: undefined, empId: 'e1' });   // still on the posted schedule
  assert.equal((await w.read(ned)).body.schedules[0].shifts.length, 1);
});
test('staff with the skills see the offer', async () => {
  const w = world(offered());
  assert.equal(flagsOf(await w.read(sue)).offered, true);
  assert.equal(flagsOf(await w.read(eli)).offered, true);   // and the owner always sees their own
});
test('a waiting offer or claim is hidden from those without the skills too', async () => {
  const w = world([shift('s1', 'e1')]);
  w.store.approvals['a1'] = { id: 'a1', kind: 'swapOffer', status: 'pending', payload: { office: 'Manorville', weekKey: WEEK, shiftId: 's1' } };
  assert.equal(flagsOf(await w.read(pat)).offerPending, undefined);
  const s = (await w.read(pat)).body.schedules[0].shifts[0]; assert.equal(s.offerPending, undefined); assert.equal(s.claimPending, undefined);
  assert.equal((await w.read(sue)).body.schedules[0].shifts[0].offerPending, true);
});
test('a manager still sees the offer, marked so their own swap board can leave it off', async () => {
  const w = world(offered());
  const seen = flagsOf(await w.read(mia));
  assert.equal(seen.offered, true); assert.equal(seen.skillMismatch, true);
});

/* ---------- the screens ---------- */
test('the employee record has a Skills tab, set by those who may edit, and Organization lists the skills for admins', () => {
  const emp = read('employee.jsx');
  assert.match(emp, /'Performance'\] : \[\]\), 'Skills', 'Documents'/);
  assert.match(emp, /action: 'skills'/); assert.match(emp, /<SkillsPanel emp=\{emp\} canEdit=\{!!canEdit\}/);
  assert.match(emp, /type="date"/); assert.doesNotMatch(emp, /const Form = \(\) =>/);
  const org = read('orgeditor.jsx');
  assert.match(org, /'Approvers', 'Skills'/); assert.match(org, /section="skills" singular="skill" canEdit=\{!!access\.flags\.isAdmin\}/);
  assert.match(read('orgconfig.jsx'), /'approvers', 'skills'(, 'appAccess')?\]/);
});
test('the swap board leaves off offers the person lacks the skills for', () => {
  assert.match(read('scheduleread.jsx'), /!s\.skillMismatch\)/);
});
