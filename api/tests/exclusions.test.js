const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { Readable } = require('stream');
const API = path.join(__dirname, '..');
const X = require('../_shared/exclusions.js');
const R = require('../_shared/onboarding-rules.js');
Object.assign(X.LEAST, { fed: 1, ny: 1, nj: 1 });

const FILES = {
  fed: 'LASTNAME,FIRSTNAME,MIDNAME,BUSNAME,GENERAL,SPECIALTY,UPIN,NPI,DOB,ADDRESS,CITY,STATE,ZIP,EXCLTYPE,EXCLDATE,REINDATE,WAIVERDATE,WVRSTATE\n"","","","ACME, INC","OTHER","","","0000000000","","1 MAIN ST","TROY","NY","12180","1128a1","20200319","00000000","00000000",""\n"DE LA CRUZ","MARIA","A","","DENTAL PRACTICE","DENTIST","","1234567893","19800102","1 MAIN ST","TROY","NY","12180","1128a1","20200319","00000000","00000000",""\n',
  ny: 'PROVIDER_NAME\tLICENSE_NUMBER\tNPI_Number\tPROVIDER_TYPE\tEXCLUSION_EFFECTIVE_DATE\nPRATT          OWEN\t\t\tDental Assistant\t07/26/2016\nVOSS ELENA/ELENA VOSS DDS PC\t012\t1407487887\tDentist\t04/21/2022\n',
  nj: ['\tITO, NED J. (DMD)', 'HELD, SAM (RN)'].map((n, i) => (i ? '\t' + n : n) + '\t\t\t\t\t\t\t\t1 ELM ST\tNEWARK\tNJ\t07101\t\tMEDICAL\tDEBARMENT\tK\t54\t7540\t3/15/2001\t' + (i ? '1/1/2005' : '') + '\t' + (i ? 'N' : 'Y') + '\t\t\t').join('\n'),
};
function lists(files = FILES) {
  const kept = {}, blobs = require('../_shared/blobs.js'); let read = 0;
  blobs.containerClient = () => ({ createIfNotExists: async () => {}, getBlockBlobClient: (p) => ({ download: async () => { if (!kept[p]) throw Object.assign(new Error('no'), { statusCode: 404 }); return { readableStreamBody: Readable.from([kept[p]]) }; }, uploadData: async (d) => { kept[p] = d; } }) });
  delete require.cache[require.resolve('../_shared/exclusions.js')];
  const m = require('../_shared/exclusions.js'); Object.assign(m.LEAST, { fed: 1, ny: 1, nj: 1 });
  m.download = async (url) => { read++; const k = /oig/.test(url) ? 'fed' : /omig/.test(url) ? 'ny' : 'nj'; if (files[k] == null) throw new Error('status 503'); return files[k]; };
  return { m, read: () => read, kept };
}

test('each list is read: people only on the federal one, and nothing New Jersey has let run out', () => {
  assert.deepEqual(X.parse('fed', FILES.fed).map(r => r.slice(1)), [['Maria A De La Cruz', 'Dentist', 'Troy, NY', '1980-01-02', '1234567893', '2020-03-19']]);
  assert.deepEqual(X.parse('ny', FILES.ny).map(r => r[0]), ['PRATT OWEN', 'VOSS ELENA', 'ELENA VOSS DDS PC']);
  const nj = X.parse('nj', FILES.nj, '2026-12-30'); assert.deepEqual(nj.map(r => [r[1], r[2], r[6]]), [['Ned J. Ito', 'DMD', '2001-03-15']]);
  X.LEAST.ny = 5000; assert.throws(() => X.parse('ny', FILES.ny), /3 names/); X.LEAST.ny = 1;
});
test('the same name is a match, and a different birthday or NPI is another person', () => {
  const fed = X.parse('fed', FILES.fed), find = (p) => X.find(fed, p).length;
  assert.equal(find({ first: 'María', last: 'de la Cruz' }), 1); assert.equal(find({ first: 'Maria', last: 'De La Cruz', dob: '1980-01-02' }), 1);
  assert.equal(find({ first: 'Maria', last: 'De La Cruz', dob: '1999-04-02' }), 0); assert.equal(find({ first: 'Maria', last: 'De La Cruz', npi: '1999999999' }), 0);
  assert.equal(find({ first: 'Mary', last: 'Stone', npi: '1234567893' }), 1, 'the same NPI under another name');
  assert.equal(find({ first: 'Maria', last: 'Stone', others: ['De La Cruz'] }), 1, 'an earlier last name'); assert.equal(find({ first: 'Mar', last: 'De La Cruz' }), 0);
});
test('a list is downloaded once and kept; New Jersey offices use New Jersey’s; one that can’t be read says so', async () => {
  const w = lists(), a = await w.m.check({ first: 'Owen', last: 'Pratt' }, 'NY');
  assert.equal(a.fed.status, 'clear'); assert.deepEqual([a.st.list, a.st.status, a.st.hits[0].name], ['NYS', 'match', 'Pratt Owen']);
  await w.m.check({ first: 'Ann', last: 'Lee' }, 'NY'); assert.equal(w.read(), 2);
  const nj = await w.m.check({ first: 'Ned', last: 'Ito' }, 'NJ'); assert.deepEqual([nj.st.list, nj.st.status], ['NJ', 'match']);
  await w.m.check({ first: 'Ann', last: 'Lee' }, 'NY', { now: Date.now() + 3 * 864e5 }); assert.equal(w.read(), 5, 'two days old is read again');
  assert.equal((await lists({ ...FILES, fed: null }).m.check({ first: 'Ann', last: 'Lee' }, 'NY')).fed.status, 'unreachable');
});
test('the steps: Clear, Match until someone looks, and a name already looked at stays quiet next month', () => {
  const at = Date.parse('2026-12-31T15:00:00Z'), hit = { id: 'h1', name: 'Pratt Owen' }, c = (st, when = at) => ({ at: when, fed: { status: 'clear' }, st: { list: 'NJ', ...st } });
  const chips = (excl) => R.pageFor({ excl }).auto.filter(s => s.excl).map(s => [s.label, s.chip, s.state]);
  assert.deepEqual(chips(undefined), [['Federal Exclusion List Check', 'Not Yet', 'pending'], ['NYS Exclusion List Check', 'Not Yet', 'pending']]);
  let x = { before: c({ status: 'match', hits: [hit] }) };
  assert.deepEqual(chips(x), [['Federal Exclusion List Check', 'Clear', 'done'], ['NJ Exclusion List Check', 'Match', 'flag']]);
  assert.equal(R.exclReviewed(x, 'fed', { byName: 'Hal' }), null);
  x = R.exclReviewed(x, 'st', { byName: 'Hal HR', note: ' Another person ' }); assert.equal(x.reviewed.st.note, 'Another person');
  x.during = c({ status: 'match', hits: [hit] }); assert.equal(chips(x)[1][1], 'Reviewed');
  x.last = c({ status: 'match', hits: [hit, { id: 'h2', name: 'Pratt Owen' }] }); assert.equal(chips(x)[1][1], 'Match');
  assert.equal(new Date(R.exclNext(x)).toISOString().slice(0, 10), '2027-01-31'); assert.equal(new Date(R.exclNext({ during: c({}, Date.parse('2027-01-31T12:00:00Z')) })).toISOString().slice(0, 10), '2027-02-28');
  assert.ok(R.stepsFor({ excl: x }).filter(s => s.excl).every(s => s.hush), 'never on the Chat card');
});
test('each morning: during onboarding, again with their birthday, then once a month while they work here', async () => {
  const ob = require('../_shared/onboarding.js'), sd = require('../_shared/startdata.js'), ex = require('../_shared/exclusions.js');
  const db = require('../_shared/cosmos.js'), run = { id: 'onb-e1', type: 'onboarding-run', empId: 'e1', first: 'Owen', last: 'Pratt', office: 'Islandia', _etag: '"1"' };
  const store = { [run.id]: run }, asked = [];
  db.cosmos = async ({ verb, path: p, body }) => { const id = p.split('/').pop(); if (verb === 'GET') return store[id] ? { status: 200, body: store[id] } : { status: 404, body: {} }; const b = typeof body === 'string' ? JSON.parse(body) : body; store[b.id] = { ...b, _etag: '"2"' }; return { status: 200, body: store[b.id] }; };
  db.listAll = async () => Object.values(store); let born = '';
  sd.readAnswers = async () => ({ v: { first: 'Owen', last: 'Pratt', dob: born } });
  ex.check = async (p, state, { now }) => { asked.push([p.dob, state]); return { at: now, dob: !!p.dob, fed: { status: 'clear' }, st: { list: 'NYS', status: 'clear' } }; };
  const T = Date.parse('2026-12-30T15:00:00Z'), day = 864e5, go = (d, status = 'Active') => ob.dailyExclusions({}, { employees: [{ id: 'e1', status }], support: { offices: [{ name: 'Islandia', state: 'NY' }] }, now: T + d * day });
  assert.equal(await go(0), 1); assert.equal(await go(1), 0);
  store[run.id].forms = { agreedAt: 1 }; assert.equal(await go(1), 0, 'no birthday yet'); born = '1999-04-02';
  assert.equal(await go(2), 1); assert.equal(store[run.id].excl.during.dob, true); assert.equal(await go(3), 0);
  assert.equal(await go(33, 'Terminated'), 0); assert.equal(await go(33), 1); assert.equal(store[run.id].excl.last.at, T + 33 * day); assert.equal(await go(40), 0); assert.equal(await go(65), 1);
  assert.deepEqual(asked.map(a => a[1]), ['NY', 'NY', 'NY', 'NY']);
});
