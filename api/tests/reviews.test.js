const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const { loadEndpoint } = require('./helpers/endpoint');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const P = (id, first, extra = {}) => ({ id, first, last: first + 'son', workEmail: first.toLowerCase() + '@puredental.com', department: 'Clinical Team', jobTitle: 'Dental Assistant', location: 'Manorville', status: 'Active', ...extra });
const mia = P('m1', 'Mia', { department: 'Front Desk', jobTitle: 'Office Manager' });
const eli = P('e1', 'Eli', { managerEmail: 'mia@puredental.com' });
const pat = P('p1', 'Pat', { managerEmail: 'mia@puredental.com' });
const rex = P('r1', 'Rex', { department: 'Front Desk', jobTitle: 'Office Manager', location: 'Islandia' });
const hal = P('h1', 'Hal', { department: 'Human Resources', jobTitle: 'HR Generalist' });
const employees = [mia, eli, pat, rex, hal];

function world() {
  const store = { reviews: {}, appState: {} };
  let v = 1;
  const cosmos = async (c) => {
    const m = /\/colls\/(reviews|appState)(\/docs\/([^/]+))?$/.exec(c.resId);
    if (!m) return undefined;
    const coll = store[m[1]];
    if (c.verb === 'GET' && m[3]) return coll[m[3]] ? { status: 200, body: coll[m[3]] } : { status: 404, body: {} };
    if (c.verb === 'GET') return { status: 200, body: { Documents: Object.values(coll) } };
    if (c.verb === 'POST') {
      const cur = coll[c.body.id];
      if (!c.upsert && cur) return { status: 409, body: {} };
      if (c.ifMatch && cur && cur._etag !== c.ifMatch) return { status: 412, body: {} };
      coll[c.body.id] = { ...c.body, _etag: '"v' + (++v) + '"' }; return { status: 200, body: coll[c.body.id] };
    }
    return undefined;
  };
  const ep = (who) => loadEndpoint('reviews', { identity: { email: who.workEmail }, employees, support: { users: [], managers: [] }, cosmos });
  return { store, cosmos, act: (who, body) => ep(who).call({ method: 'POST', body }), get: (who, query = {}) => ep(who).call({ method: 'GET', query }) };
}
const side = (rating, extra = {}) => ({ ratings: { q1: rating }, comments: { q1: 'note ' + rating }, overall: 'overall ' + rating, done: false, ...extra });

test('a saved draft is still there on the next visit', async () => {
  const w = world();
  assert.equal((await w.act(eli, { action: 'save', empId: 'e1', side: 'self', data: side(4) })).status, 200);
  const back = await w.get(eli);
  assert.equal(back.body.review.self.ratings.q1, 4); assert.equal(back.body.review.self.overall, 'overall 4');
});
test('an employee does not see the manager\'s review until the manager shares it', async () => {
  const w = world();
  await w.act(mia, { action: 'save', empId: 'e1', side: 'manager', data: side(3, { done: true }) });
  const before = await w.get(eli);
  assert.equal(before.body.review.manager, undefined); assert.equal(before.body.review.shared, false);
  assert.equal((await w.act(mia, { action: 'share', empId: 'e1' })).status, 200);
  const after = await w.get(eli);
  assert.equal(after.body.review.manager.ratings.q1, 3); assert.equal(after.body.review.shared, true);
});
test('the employee\'s and the manager\'s saves never overwrite each other', async () => {
  const w = world();
  await w.act(eli, { action: 'save', empId: 'e1', side: 'self', data: side(5) });
  await w.act(mia, { action: 'save', empId: 'e1', side: 'manager', data: side(2) });
  await w.act(eli, { action: 'save', empId: 'e1', side: 'self', data: side(4) });
  const r = (await w.get(mia, { empId: 'e1' })).body.review;
  assert.equal(r.self.ratings.q1, 4); assert.equal(r.manager.ratings.q1, 2);
});
test('only the person writes their self-review, and only their manager, HR or leadership the manager review', async () => {
  const w = world();
  assert.equal((await w.act(pat, { action: 'save', empId: 'e1', side: 'self', data: side(1) })).status, 403);
  assert.equal((await w.act(eli, { action: 'save', empId: 'e1', side: 'manager', data: side(5) })).status, 403);
  assert.equal((await w.act(rex, { action: 'save', empId: 'e1', side: 'manager', data: side(1) })).status, 403);
  assert.equal((await w.act(hal, { action: 'save', empId: 'e1', side: 'manager', data: side(3) })).status, 200);
  assert.equal((await w.get(pat, { empId: 'e1' })).status, 403);
});
test('a review is shared only once the manager has finished it, and a shared review is not changed afterwards', async () => {
  const w = world();
  await w.act(mia, { action: 'save', empId: 'e1', side: 'manager', data: side(3) });
  assert.equal((await w.act(mia, { action: 'share', empId: 'e1' })).status, 409);
  await w.act(mia, { action: 'save', empId: 'e1', side: 'manager', data: side(3, { done: true }) });
  await w.act(mia, { action: 'share', empId: 'e1' });
  assert.equal((await w.act(mia, { action: 'save', empId: 'e1', side: 'manager', data: side(1, { done: true }) })).status, 409);
  assert.equal((await w.act(eli, { action: 'save', empId: 'e1', side: 'self', data: side(1) })).status, 409);
});
test('a manager sees their team\'s reviews in one list', async () => {
  const w = world();
  await w.act(eli, { action: 'save', empId: 'e1', side: 'self', data: side(4) });
  await w.act(pat, { action: 'save', empId: 'p1', side: 'self', data: side(2) });
  assert.deepEqual((await w.get(mia, { team: 1 })).body.reviews.map(r => r.empId).sort(), ['e1', 'p1']);
  assert.deepEqual((await w.get(rex, { team: 1 })).body.reviews, []);
});
test('HR and leadership save the review questions for everyone; others cannot', async () => {
  const w = world();
  const qs = [{ id: 'q1', category: 'Teamwork', text: 'Works well with others.' }];
  assert.equal((await w.act(mia, { action: 'questions', questions: qs })).status, 403);
  assert.equal((await w.act(hal, { action: 'questions', questions: qs })).status, 200);
  assert.deepEqual((await w.get(eli)).body.questions, qs);
  assert.equal((await w.act(hal, { action: 'questions', questions: [{ id: 'q1', category: '', text: '' }] })).status, 400);
});

test('the reviews page reads and writes the server, Back keeps what was saved, and the question box keeps focus while typing', () => {
  const src = read('reviews.jsx');
  assert.match(src, /pdApi\('\/api\/reviews'/);
  assert.doesNotMatch(src, /function loadReviews|persistReviews/);
  assert.doesNotMatch(src, /const Form = \(\) =>/, 'a component defined inside another remounts on each keystroke and drops focus');
  assert.doesNotMatch(read('app.jsx'), /pd_review_questions/);
});
test('the employee record\'s Performance tab shows the saved review', () => {
  const src = read('employee.jsx');
  assert.match(src, /pdApi\('\/api\/reviews', \{ query: \{ empId: emp\.id \} \}\)/);
  assert.doesNotMatch(src, /loadReviews/);
});

/* ---- question sets: a year, who it is for, and its questions ---- */
const THIS = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric' }).format(new Date()));
const qset = (id, patch = {}) => ({ id, name: 'Set ' + id, year: THIS, org: '', departments: [], questions: [{ id: id + 'q1', category: 'Teamwork', text: 'Works well with others.' }], ...patch });

test('HR and leadership save question sets; everyone gets them back, and others cannot save', async () => {
  const w = world();
  const sets = [qset('all'), qset('hyg', { name: 'Hygiene', departments: ['Hygiene'], org: 'foureversmile.com' })];
  assert.equal((await w.act(mia, { action: 'questionSets', sets })).status, 403);
  assert.equal((await w.act(hal, { action: 'questionSets', sets })).status, 200);
  assert.deepEqual((await w.get(eli)).body.sets, sets);
  assert.equal((await w.get(eli)).body.year, THIS);
});
test('a question set that is not usable is refused, and nothing is saved', async () => {
  const w = world();
  const bad = [
    qset('a', { name: '' }), qset('a', { org: 'gmail.com' }), qset('a', { year: THIS + 5 }), qset('a', { year: 'soon' }),
    qset('a', { departments: 'Hygiene' }), qset('a', { questions: [{ id: 'q', category: '', text: 'x' }] }),
  ];
  for (const s of bad) assert.equal((await w.act(hal, { action: 'questionSets', sets: [s] })).status, 400, JSON.stringify(s).slice(0, 60));
  assert.equal((await w.act(hal, { action: 'questionSets', sets: [qset('a'), qset('a')] })).status, 400);   // two sets with one id
  assert.equal((await w.act(hal, { action: 'questionSets', sets: 'none' })).status, 400);
  assert.deepEqual((await w.get(eli)).body.sets, []);
});
test('saving the sets keeps the plain question list, and saving the list keeps the sets', async () => {
  const w = world();
  const qs = [{ id: 'q1', category: 'Teamwork', text: 'Works well with others.' }];
  await w.act(hal, { action: 'questions', questions: qs });
  await w.act(hal, { action: 'questionSets', sets: [qset('all')] });
  let r = (await w.get(eli)).body;
  assert.deepEqual(r.questions, qs); assert.equal(r.sets.length, 1);
  await w.act(hal, { action: 'questions', questions: [{ id: 'q2', category: 'Growth', text: 'Keeps learning.' }] });
  r = (await w.get(eli)).body;
  assert.equal(r.sets.length, 1); assert.equal(r.questions[0].id, 'q2');
});
test('a review belongs to a year: another year is its own review, and this year is the default', async () => {
  const w = world();
  await w.act(eli, { action: 'save', empId: 'e1', side: 'self', data: side(5) });
  await w.act(eli, { action: 'save', empId: 'e1', year: THIS - 1, side: 'self', data: side(2) });
  assert.equal((await w.get(eli)).body.review.self.ratings.q1, 5);
  assert.equal((await w.get(eli, { year: THIS - 1 })).body.review.self.ratings.q1, 2);
  assert.equal((await w.get(eli, { year: THIS - 2 })).body.review.self.ratings.q1, undefined);
  assert.deepEqual(Object.keys(w.store.reviews).sort(), [`e1-${THIS}`, `e1-${THIS - 1}`].sort());
});
test('a year that makes no sense is refused', async () => {
  const w = world();
  assert.equal((await w.get(eli, { year: 'last' })).status, 400);
  assert.equal((await w.get(eli, { year: THIS + 3 })).status, 400);
  assert.equal((await w.act(eli, { action: 'save', empId: 'e1', year: 1999, side: 'self', data: side(3) })).status, 400);
});
test('a review remembers which question set it was written against', async () => {
  const w = world();
  await w.act(eli, { action: 'save', empId: 'e1', side: 'self', setId: 'hyg', data: side(4) });
  await w.act(eli, { action: 'save', empId: 'e1', side: 'self', setId: 'bad id!', data: side(4) });   // ignored, not stored
  assert.equal(w.store.reviews[`e1-${THIS}`].setId, 'hyg');
});

/* ---- which question set a person is reviewed on (the page's own rule, run as written) ---- */
function pageRules() {
  const vm = require('vm');
  const src = read('reviews.jsx');
  const start = src.indexOf('const ORG_NAMES'), end = src.indexOf('/* rating 1–5 */');
  const box = { window: { PD_ACCESS_RULES: require('../_shared/access-rules') } }; vm.createContext(box);
  vm.runInContext(src.slice(start, end) + '\n;this.out = { questionsFor, pickQuestionSet, reviewYears, newQuestionSet, orgOf };', box);
  return box.out;
}
test('the most specific question set for a person and year wins', () => {
  const R = pageRules();
  const set = (id, patch) => ({ id, name: id, year: 2027, org: '', departments: [], questions: [{ id: id + '1', category: 'c', text: id }], ...patch });
  const sets = [
    set('all'), set('hyg', { departments: ['Hygiene'] }), set('fes', { org: 'foureversmile.com' }),
    set('fesHyg', { org: 'foureversmile.com', departments: ['Hygiene'] }), set('old', { year: 2026 }),
  ];
  const text = (emp, yr = 2027) => (R.questionsFor(sets, emp, yr, [{ text: 'plain' }])[0] || {}).text;
  const pd = (department) => ({ workEmail: 'x@puredental.com', department });
  const fes = (department) => ({ workEmail: 'x@foureversmile.com', department });
  assert.equal(text(pd('Front Desk')), 'all');
  assert.equal(text(pd('Hygiene')), 'hyg');                 // department beats company-wide
  assert.equal(text(fes('Front Desk')), 'fes');             // organization beats company-wide
  assert.equal(text(fes('Hygiene')), 'fesHyg');             // both beats either alone
  assert.equal(text(pd('Hygiene'), 2026), 'old');           // another year has its own sets
  assert.equal(text(pd('Hygiene'), 2030), undefined);       // sets exist but none for that year: nothing, not the plain list
  assert.equal(text(pd('Hygiene'), 2030) === undefined && R.questionsFor([], pd('Hygiene'), 2030, [{ text: 'plain' }])[0].text, 'plain');   // no sets at all: the plain list
});
test('a set for another organization does not reach this one, and years list newest first', () => {
  const R = pageRules();
  const sets = [{ id: 'f', year: 2026, org: 'foureversmile.com', departments: [], questions: [{ text: 'f' }] }];
  assert.equal(R.pickQuestionSet(sets, { workEmail: 'a@puredental.com' }, 2026), null);
  assert.equal(R.pickQuestionSet(sets, { workEmail: 'a@foureversmile.com' }, 2026).id, 'f');
  const ys = R.reviewYears([{ year: 2024 }, { year: 2026 }], 2027);
  assert.deepEqual(ys, [...ys].sort((a, b) => b - a)); assert.ok(ys.includes(2024) && ys.includes(2027));
});

test('an administrator can set the review questions and question sets', async () => {
  const adminUser = P('a1', 'Ada', { department: 'IT', jobTitle: 'Systems' });
  const emps = [...employees, adminUser];
  const w = world();
  w.store.appState['roster-support'] = { id: 'roster-support', type: 'roster-support', users: [{ email: adminUser.workEmail, admin: true }], managers: [] };
  const ep = () => loadEndpoint('reviews', { identity: { email: adminUser.workEmail }, employees: emps, support: { users: [{ email: adminUser.workEmail, admin: true }], managers: [] }, cosmos: w.cosmos });
  assert.equal((await ep().call({ method: 'POST', body: { action: 'questionSets', sets: [qset('all')] } })).status, 200);
  assert.equal((await ep().call({ method: 'POST', body: { action: 'questions', questions: [{ id: 'q1', category: 'c', text: 't' }] } })).status, 200);
});

/* ---- the 2026 questions: fourteen scored with a written response, four written only ---- */
test('the standard 2026 questions are fourteen scored and four written-only', () => {
  const vm = require('vm');
  const box = {}; vm.createContext(box);
  vm.runInContext(read('data.jsx').match(/const REVIEW_QUESTIONS = \[[\s\S]*?\n\];/)[0] + '\n;this.q = REVIEW_QUESTIONS;', box);
  const q = box.q;
  assert.equal(q.length, 18);
  assert.deepEqual(q.filter(x => x.rated !== false).map(x => x.id), Array.from({ length: 14 }, (_, i) => 'q' + (i + 1)));
  assert.deepEqual(q.filter(x => x.rated === false).map(x => x.id), ['q15', 'q16', 'q17', 'q18']);
  assert.equal(q[0].category, 'Time Management'); assert.equal(q[0].text, 'Manages time and attendance well.');
  assert.equal(q[17].category, 'Overall Assessment'); assert.equal(q[17].text, 'Describe areas of performance that need improvement.');
  assert.equal(new Set(q.map(x => x.id)).size, 18);
});
test('a written-only question keeps its flag when saved; a scored one carries none', async () => {
  const w = world();
  const qs = [{ id: 'q1', category: 'Teamwork', text: 'Scored.' }, { id: 'q2', category: 'Overall Assessment', text: 'Written only.', rated: false }];
  assert.equal((await w.act(hal, { action: 'questions', questions: qs })).status, 200);
  assert.deepEqual((await w.get(eli)).body.questions, qs);
  assert.equal((await w.act(hal, { action: 'questionSets', sets: [qset('a', { questions: qs })] })).status, 200);
  assert.deepEqual((await w.get(eli)).body.sets[0].questions, qs);
});

test('the reviews list can be searched by name, every word in any order', () => {
  const src = read('reviews.jsx');
  assert.match(src, /Search by name/); assert.match(src, /words\.every\(w => n\.includes\(w\)\)/);
  assert.match(src, /\{shown\.map\(\(e, i\) =>/);   // the list shown is the filtered one
});
test('a developer has the same powers as an administrator on the review questions', async () => {
  const d = P('d1', 'Ryan', { workEmail: 'ryan.grant@puredental.com', department: 'IT', jobTitle: 'Developer' });
  const w = world();
  const ep = loadEndpoint('reviews', { identity: { email: d.workEmail }, employees: [...employees, d], support: { users: [], managers: [] }, cosmos: w.cosmos });
  assert.equal((await ep.call({ method: 'POST', body: { action: 'questionSets', sets: [qset('all')] } })).status, 200);
});
