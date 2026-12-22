/* A person marked Test: what Reset removes, and what it must never remove. */
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../_shared/cosmos');

const calls = [];
let docs = {};
db.cosmos = async (c) => {
  calls.push(c);
  if (c.verb === 'GET') { const name = c.resId.split('/').pop(); return { status: 200, body: { Documents: docs[name] || [] } }; }
  return { status: c.verb === 'DELETE' ? 204 : 200, body: c.body || {} };
};
const testPerson = require('../_shared/testperson');
const quiet = { log: Object.assign(() => {}, { warn() {}, error() {} }), bindings: {} };
const rec = { id: 'a1', office: 'Islandia', name: 'Test Person', test: true, at: 'signed', stage: 'hired', employeeId: 'e1', told: { offer: 'x' },
  offer: { status: 'signed', pay: '$20', startDate: '2027-01-04', signature: 'T P', signedAt: 1 } };
const deleted = () => calls.filter(c => c.verb === 'DELETE').map(c => c.resId.split('/').pop()).sort();

test('reset removes the test staff record and its onboarding run, and starts them over', async () => {
  calls.length = 0;
  const next = await testPerson.reset(quiet, rec, { id: 'e1', test: true, hiredFromApplicantId: 'a1' }, 'admin@example.com');
  assert.deepEqual(deleted(), ['e1', 'onb-e1']);
  assert.equal(next.at, 'review');
  assert.deepEqual([next.offer.status, next.offer.pay, next.offer.signature, next.employeeId, next.told], ['draft', '$20', undefined, undefined, undefined]);
});

test('reset never removes a record that is not marked Test, was only linked to, or belonged to a rehire', async () => {
  for (const emp of [{ id: 'e1', hiredFromApplicantId: 'a1' }, { id: 'e1', test: true }, { id: 'e1', test: true, hiredFromApplicantId: 'a1', rehiredAt: '2026-01-01' }]) {
    calls.length = 0;
    await testPerson.reset(quiet, rec, emp, 'admin@example.com');
    assert.deepEqual(deleted(), [], JSON.stringify(emp));
  }
});

test('one step back from Hired leaves the offer waiting for approval, unsigned', async () => {
  const next = await testPerson.testBack(rec);
  assert.deepEqual([next.at, next.stage, next.offer.status, next.offer.signature, next.offer.signedAt], ['approve', 'offer', 'pending_approval', undefined, undefined]);
});
