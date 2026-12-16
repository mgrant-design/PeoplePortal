/* api/reviews/index.js — the yearly performance review ("reviews" container, partition key
   /empId, one document per person per year at the offices), and the review questions
   (appState document "review-questions").
   GET                → { review, questions } for the caller; the manager's side is left out
                        until the manager shares it
   GET ?empId=        → { review } for someone the caller may see
   GET ?team=1        → { reviews } for everyone the caller may see, themselves excepted
   POST { action: 'save', empId, side: 'self' | 'manager', data: { ratings, comments, overall, done } }
   POST { action: 'share', empId }      → the manager shares a finished review
   POST { action: 'questions', questions } → HR and leadership set the questions
   POST { action: 'questionSets', sets }   → HR and leadership set the question sets: each is a
                        year plus who it is for (an organization, some departments, or everyone)
                        and its questions. Which set a person is reviewed on is worked out by the
                        page from these; `questions` stays as the list to use when no set applies.
   Every call takes an optional year (query on GET, body on POST); without one it is this year. */

const { handler, resolveCaller, HttpError, requireApp } = require('../_shared/caller');
const { cosmos, queryAll, strip, collPath } = require('../_shared/cosmos');
const { reportingTree, seesAllOn, COMPANY_DOMAINS } = require('../_shared/access-rules');

const REVIEWS = collPath('reviews');
const APP = collPath('appState');
const yearAtOffices = (ms) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric' }).format(new Date(ms)));
const blank = () => ({ ratings: {}, comments: {}, overall: '', done: false });
const ORGS = COMPANY_DOMAINS;   // an organization is a company email domain; the list lives in access-rules.js
const ID = /^[\w-]{1,40}$/;

/* questions as HR wrote them, checked and trimmed; null when the list or any question is not usable */
function cleanQuestionList(list) {
  if (!Array.isArray(list)) return null;
  // rated: false marks a question that takes a written response only; a rated one is the default and carries no flag
  const questions = list.slice(0, 100).map(x => ({ id: String((x && x.id) || '').slice(0, 40), category: String((x && x.category) || '').trim().slice(0, 80), text: String((x && x.text) || '').trim().slice(0, 500), ...(x && x.rated === false ? { rated: false } : {}) }));
  return questions.some(x => !ID.test(x.id) || !x.category || !x.text) ? null : questions;
}
/* question sets: { id, name, year, org: '' | one of ORGS, departments: [names], questions } */
function cleanSets(list, thisYear) {
  if (!Array.isArray(list) || list.length > 200) return null;
  const out = [];
  for (const x of list) {
    const set = x && typeof x === 'object' ? x : {};
    const year = Number(set.year);
    const org = String(set.org || '').toLowerCase();
    const questions = cleanQuestionList(set.questions || []);
    const departments = Array.isArray(set.departments) ? [...new Set(set.departments.map(d => String(d || '').trim().slice(0, 80)).filter(Boolean))].slice(0, 60) : null;
    const name = String(set.name || '').trim().slice(0, 80);
    if (!ID.test(String(set.id || '')) || !name || !Number.isInteger(year) || year < thisYear - 10 || year > thisYear + 1 || (org && !ORGS.includes(org)) || !departments || !questions) return null;
    out.push({ id: String(set.id), name, year, org, departments, questions });
  }
  return new Set(out.map(x => x.id)).size === out.length ? out : null;   // no two sets share an id
}

/* one side of a review, checked and trimmed: ratings 1 to 5 and comments by question id */
function cleanSide(d) {
  const src = d && typeof d === 'object' ? d : {};
  const ratings = {}, comments = {};
  Object.entries(src.ratings || {}).slice(0, 100).forEach(([k, v]) => { const n = Number(v); if (/^[\w-]{1,40}$/.test(k) && Number.isInteger(n) && n >= 1 && n <= 5) ratings[k] = n; });
  Object.entries(src.comments || {}).slice(0, 100).forEach(([k, v]) => { const t = String(v || '').slice(0, 2000); if (/^[\w-]{1,40}$/.test(k) && t) comments[k] = t; });
  return { ratings, comments, overall: String(src.overall || '').slice(0, 5000), done: !!src.done };
}

module.exports = handler(['GET', 'POST'], async ({ req, body }) => {
  const c = await resolveCaller(req);
  requireApp(c, 'reviews');
  const { me, employees, access } = c;
  const thisYear = yearAtOffices(Date.now());
  /* the review year: this year unless the call names another, and never one that makes no sense */
  const yearFrom = (v) => {
    if (v === undefined || v === null || v === '') return thisYear;
    const n = Number(v);
    if (!Number.isInteger(n) || n < thisYear - 10 || n > thisYear + 1) throw new HttpError(400, 'That is not a review year');
    return n;
  };
  let year = yearFrom((req.query || {}).year);
  const everyone = access.caps.viewAll || seesAllOn(access, 'reviews');
  const tree = new Set(reportingTree(me, employees).map(e => e.id));
  const leads = (empId) => empId !== me.id && (everyone || tree.has(empId));
  const idFor = (empId) => `${empId}-${year}`;
  const readReview = async (empId) => {
    const r = await cosmos({ verb: 'GET', resId: `${REVIEWS}/docs/${idFor(empId)}`, path: `/${REVIEWS}/docs/${idFor(empId)}`, partitionKey: empId });
    if (r.status === 404) return null;
    if (r.status !== 200) throw new Error('review read failed: ' + r.status);
    return r.body;
  };
  const readQuestionDoc = async () => {
    const r = await cosmos({ verb: 'GET', resId: `${APP}/docs/review-questions`, path: `/${APP}/docs/review-questions`, partitionKey: 'review-questions' });
    if (r.status === 404) return null;
    if (r.status !== 200) throw new Error('questions read failed: ' + r.status);
    return r.body;
  };
  /* write the questions document, changing only what the caller owns so the list and the sets never overwrite each other */
  const writeQuestionDoc = async (patch) => {
    const cur = await readQuestionDoc();
    const doc = { ...(cur ? strip(cur) : {}), id: 'review-questions', type: 'review-questions', ...patch, updatedBy: c.identity.email, updatedAt: new Date().toISOString() };
    const r = await cosmos({ verb: 'POST', resId: APP, path: `/${APP}/docs`, body: doc, partitionKey: doc.type, upsert: true, ifMatch: cur ? cur._etag : undefined });
    if (r.status === 412) throw new HttpError(409, 'Someone else just changed the questions. Reload and try again.');
    if (r.status !== 200 && r.status !== 201) throw new Error('questions save failed: ' + r.status);
    return doc;
  };
  /* what the employee themselves may see: the manager's side only once shared */
  const forEmployee = (doc) => {
    const r = doc ? strip(doc) : { empId: me.id, year, self: blank(), shared: false };
    if (!r.shared) delete r.manager;
    return { ...r, shared: !!r.shared };
  };

  if (req.method === 'GET') {
    const q = req.query || {};
    if (q.team) {
      const ids = employees.filter(e => leads(e.id)).map(e => e.id);
      const rows = ids.length ? (await queryAll(REVIEWS, [['empId', 'in', ids], ['year', '=', year]])).map(strip) : [];
      return { status: 200, body: { reviews: rows } };
    }
    if (q.empId && String(q.empId) !== me.id) {
      const empId = String(q.empId);
      if (!leads(empId)) throw new HttpError(403, 'Not allowed to see that review');
      const doc = await readReview(empId);
      return { status: 200, body: { review: doc ? strip(doc) : null } };
    }
    const qd = await readQuestionDoc();
    return { status: 200, body: { review: forEmployee(await readReview(me.id)), questions: qd ? qd.questions || null : null, sets: qd && Array.isArray(qd.sets) ? qd.sets : [], year } };
  }

  const input = body || {};
  if (input.year !== undefined) year = yearFrom(input.year);

  if (input.action === 'questions') {
    if (!(access.flags.isAdmin || access.flags.isHR || access.flags.isExec)) throw new HttpError(403, 'Administrators, HR and leadership set the review questions');
    const questions = cleanQuestionList(Array.isArray(input.questions) ? input.questions : null);
    if (!questions) throw new HttpError(400, 'Each question needs a category and its words');
    await writeQuestionDoc({ questions });
    return { status: 200, body: { questions } };
  }

  if (input.action === 'questionSets') {
    if (!(access.flags.isAdmin || access.flags.isHR || access.flags.isExec)) throw new HttpError(403, 'Administrators, HR and leadership set the review questions');
    const sets = cleanSets(input.sets, thisYear);
    if (!sets) throw new HttpError(400, 'Each set needs a name, a year, who it is for (an organization from the list, and departments), and questions with a category and their words');
    await writeQuestionDoc({ sets });
    return { status: 200, body: { sets } };
  }

  const empId = String(input.empId || '');
  if (input.action === 'save') {
    const which = input.side;
    if (which === 'self' ? empId !== me.id : !(which === 'manager' && leads(empId))) throw new HttpError(403, 'Not yours to write');
    // read, change only this side, and write with the version, so the other side's save is never lost
    for (let attempt = 0; attempt < 3; attempt++) {
      const cur = await readReview(empId);
      if (cur && cur.shared) throw new HttpError(409, 'This review has been shared and can’t be changed');
      const next = { ...(cur ? strip(cur) : { id: idFor(empId), empId, year, self: blank(), shared: false }), ...(ID.test(String(input.setId || '')) ? { setId: String(input.setId) } : {}), [which]: cleanSide(input.data), updatedAt: new Date().toISOString(), [which + 'By']: c.identity.email };
      const r = await cosmos({ verb: 'POST', resId: REVIEWS, path: `/${REVIEWS}/docs`, body: next, partitionKey: empId, upsert: !!cur, ifMatch: cur ? cur._etag : undefined });
      if (r.status === 412 || r.status === 409) continue;
      if (r.status !== 200 && r.status !== 201) throw new Error('review save failed: ' + r.status);
      return { status: 200, body: { review: which === 'self' ? forEmployee(r.body) : strip(r.body) } };
    }
    throw new HttpError(409, 'The review changed just now. Try again.');
  }

  if (input.action === 'share') {
    if (!leads(empId)) throw new HttpError(403, 'Not yours to share');
    const cur = await readReview(empId);
    if (!cur || !cur.manager || !cur.manager.done) throw new HttpError(409, 'Finish the manager review before sharing it');
    if (cur.shared) return { status: 200, body: { review: strip(cur) } };
    const r = await cosmos({ verb: 'POST', resId: REVIEWS, path: `/${REVIEWS}/docs`, body: { ...strip(cur), shared: true, sharedBy: c.identity.email, sharedAt: new Date().toISOString() }, partitionKey: empId, upsert: true, ifMatch: cur._etag });
    if (r.status === 412) throw new HttpError(409, 'The review changed just now. Try again.');
    if (r.status !== 200 && r.status !== 201) throw new Error('share failed: ' + r.status);
    return { status: 200, body: { review: strip(r.body) } };
  }

  throw new HttpError(400, "action must be 'save', 'share', 'questions' or 'questionSets'");
});
