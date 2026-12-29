const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const { loadEndpoint } = require('./helpers/endpoint');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const U = require('../../uniform-rules.js');

const NOW = Date.parse('2026-11-17T15:00:00Z');
const P = (id, first, extra = {}) => ({ id, first, last: first + 'son', workEmail: first.toLowerCase() + '@puredental.com', department: 'Clinical Team', jobTitle: 'Dental Assistant', location: 'Manorville', status: 'Active', startDate: '2025-01-06', employmentType: 'Full-time', ...extra });
const eli = P('e1', 'Eli', { managerEmail: 'mia@puredental.com' });
const pip = P('p1', 'Pip', { employmentType: 'Part-time' });
const bea = P('b1', 'Bea', { employmentType: '' });
const fay = P('f1', 'Fay', { department: 'Front Desk', jobTitle: 'Front Desk Coordinator' });
const new1 = P('n1', 'Ned', { startDate: '2026-10-01' });
const acc = P('a1', 'Abe', { department: 'Accounting', jobTitle: 'Accountant' });
const top = (qty = 1, extra = {}) => ({ productId: 'top', fit: 'Women', size: 'M', color: 'black', qty, ...extra });
const item = (productId, qty = 1, extra = {}) => ({ productId, fit: 'Women', size: 'M', color: 'black', ...(productId === 'blouse' ? { sleeve: 'Long sleeve' } : {}), qty, ...extra });
const order = (items, extra = {}) => ({ items, payMethod: 'payroll', ...extra });

test('a full-time clinical employee gets 2 tops, 2 pants, 2 undershirts and 1 jacket; more is on them', () => {
  const o = U.buildOrder(eli, order([top(3), item('pant_s', 2), item('layer', 2), item('jacket', 1)]), [], NOW);
  const by = Object.fromEntries(o.items.map(i => [i.productId, [i.companyQty, i.employeeQty]]));
  assert.deepEqual(by, { top: [2, 1], pant_s: [2, 0], layer: [2, 0], jacket: [1, 0] });
  assert.equal(o.employeeTotal, 11.5);
});
test('a part-time employee gets 1 of each', () => {
  const o = U.buildOrder(pip, order([top(2)]), [], NOW);
  assert.deepEqual([o.items[0].companyQty, o.items[0].employeeQty], [1, 1]);
});
test('with no full-time or part-time on record, nothing is free for now', () => {
  const o = U.buildOrder(bea, order([top(1)]), [], NOW);
  assert.deepEqual([o.items[0].companyQty, o.items[0].employeeQty], [0, 1]);
  assert.equal(U.eligibility(bea, [], NOW).reason, 'noType');
  assert.equal(U.eligibility(P('d1', 'Dot', { employmentType: 'Per diem' }), [], NOW).reason, 'noType');
});
test('front desk staff get 2 shirts and 2 blazers full-time, 1 of each part-time, once, plain and never sold', () => {
  const o = U.buildOrder(fay, order([{ ...item('blouse', 2), logo: 'pure', embroideredName: 'Fay' }, item('blazer', 2)]), [], NOW);
  assert.deepEqual(o.items.map(i => [i.companyQty, i.employeeQty, i.logo, i.embroideredName]), [[2, 0, '', ''], [2, 0, '', '']]);
  assert.deepEqual([o.employeeTotal, o.payMethod], [0, null]);
  assert.throws(() => U.buildOrder(fay, order([item('blouse', 3)]), [], NOW), (e) => e.status === 400 && /2 shirts left/.test(e.message));
  assert.throws(() => U.buildOrder(fay, order([item('blazer', 1), item('blazer', 2)]), [], NOW), (e) => e.status === 400);
  const part = { ...fay, employmentType: 'Part-time' };
  assert.equal(U.buildOrder(part, order([item('blouse', 1), item('blazer', 1)]), [], NOW).items.length, 2);
  assert.throws(() => U.buildOrder(part, order([item('blazer', 2)]), [], NOW), (e) => e.status === 400);
  assert.throws(() => U.buildOrder({ ...fay, employmentType: '' }, order([item('blouse', 1)]), [], NOW), (e) => e.status === 400 && /full-time or part-time/.test(e.message));
  const years = [{ status: 'approved', createdAt: '2024-05-01T15:00:00Z', items: [{ cat: 'blouse', companyQty: 2 }] }];
  assert.throws(() => U.buildOrder(fay, order([item('blouse', 1)]), years, NOW), (e) => e.status === 400 && /allowance is used/.test(e.message));
  assert.equal(U.buildOrder(fay, order([item('blazer', 1)]), years, NOW).items[0].companyQty, 1);
  assert.throws(() => U.buildOrder(eli, order([item('blouse', 1)]), [], NOW), (e) => e.status === 400);
  assert.throws(() => U.buildOrder(fay, order([top(1)]), [], NOW), (e) => e.status === 400);
});
test('front desk staff buy the full-zip jacket with a logo and name, by payroll deduction, from day 90; the allowance starts at hire', () => {
  const o = U.buildOrder(fay, order([item('jacket', 1)], { payMethod: 'card' }), [], NOW);
  assert.deepEqual([o.items[0].companyQty, o.items[0].employeeQty, o.employeeTotal, o.payMethod, o.items[0].logo, o.items[0].embroideredName], [0, 1, 23, 'payroll', 'pure', 'Fay Fayson']);
  const hired = { ...fay, startDate: '2026-11-10' };
  assert.equal(U.buildOrder(hired, order([item('blouse', 2), item('blazer', 2)]), [], NOW).items.length, 2);
  assert.throws(() => U.buildOrder(hired, order([item('jacket', 1)]), [], NOW), (e) => e.status === 403 && /90/.test(e.message));
});
test('front desk shirts come in five colors with a sleeve, a blouse for women and a dress shirt for men; blazers are black only', () => {
  for (const color of ['blue', 'black', 'white', 'gray', 'beige']) for (const sleeve of ['Long sleeve', 'Short sleeve']) {
    const [w, m] = ['Women', 'Men'].map(fit => U.buildOrder(fay, order([item('blouse', 1, { color, sleeve, fit })]), [], NOW).items[0]);
    assert.deepEqual([w.name, m.name, w.color, w.sleeve, w.cat], ['Blouse', 'Dress Shirt', color, sleeve, 'blouse']);
  }
  const no = (it, words, who = fay) => assert.throws(() => U.buildOrder(who, order([it]), [], NOW), (e) => e.status === 400 && words.test(e.message));
  no(item('blouse', 1, { sleeve: undefined }), /long or short sleeves/); no(item('blouse', 1, { sleeve: 'None' }), /long or short sleeves/);
  no(item('blazer', 1, { color: 'blue' }), /doesn’t come in royal blue/); no(item('blouse', 1, { color: 'constructor' }), /catalog/);
  no(top(1, { color: 'white' }), /doesn’t come in white/, eli);   // scrubs stay black and blue
  assert.equal(U.buildOrder(eli, order([top(1, { color: 'blue' })]), [], NOW).items[0].color, 'blue');
  assert.equal('sleeve' in U.buildOrder(fay, order([item('blazer', 1)]), [], NOW).items[0], false);
});
test('the download for the vendor names the color and the sleeve', () => {
  const ctx = { PD_UNIFORMS: U, window: {}, Object, String, Number, Date, Array };
  require('vm').runInNewContext(read('scrubs-data.jsx') + ';this.csv = ordersCsv;', ctx);
  const payload = U.buildOrder(fay, order([item('blouse', 1, { color: 'beige', sleeve: 'Short sleeve', fit: 'Men' }), item('blazer', 1)]), [], NOW);
  const [head, shirt, blazer] = ctx.csv([{ createdAt: '2026-11-17T15:00:00Z', submittedName: 'Fay', payload }]).split('\n').map(l => l.slice(1, -1).split('","'));
  const at = (row, col) => row[head.indexOf(col)];
  assert.deepEqual(['Item', 'Color', 'Sleeve', 'Qty'].map(c => at(shirt, c)), ['Dress Shirt', 'Beige', 'Short sleeve', '1']);
  assert.deepEqual(['Item', 'Color', 'Sleeve', 'Qty'].map(c => at(blazer, c)), ['Blazer', 'Black', '', '1']);
});
test('a uniform admin\'s prices replace the catalog ones, and a blank price goes back to it', () => {
  const setting = U.cleanSetting({ prices: { top: { Women: '$12.50', Men: '' }, jacket: { Women: 23 }, cape: { Women: 5 } } });
  assert.deepEqual(setting.prices, { top: { Women: 12.5 } });
  assert.equal(U.buildOrder(eli, order([top(3)]), [], NOW, setting).employeeTotal, 12.5);
  assert.equal(U.buildOrder(eli, order([top(3, { fit: 'Men' })]), [], NOW, setting).employeeTotal, 16.5);
  for (const bad of ['lots', -1, 0, 501]) assert.throws(() => U.cleanPrices({ top: { Women: bad } }), (e) => e.status === 400);
  assert.deepEqual(U.cleanSetting({ blousePrice: 20 }).prices, { blouse: { Women: 20, Men: 20 } });   // kept by itself before
});
test('what each person can and can\'t order is worked out item by item', () => {
  const by = (emp, ...a) => { const el = U.eligibility(emp, [], NOW, ...a); return Object.fromEntries(U.PRODUCTS.map(p => [p.id, U.blockedBy(p, el)])); };
  assert.deepEqual(by(fay), { top: 'group', pant_s: 'group', pant_j: 'group', layer: 'group', blouse: '', blazer: '', jacket: '' });
  assert.deepEqual([by(eli).top, by(eli).blazer, by(new1).top, by({ ...fay, startDate: '2026-11-10' }).jacket, by(fay, {}, false).blouse], ['', 'group', 'ninety', 'ninety', 'off']);
});
test('ordering before day 90 is refused, and so is ordering by someone it is turned off for', () => {
  assert.throws(() => U.buildOrder(new1, order([top(1)]), [], NOW), (e) => e.status === 403 && /90/.test(e.message));
  assert.throws(() => U.buildOrder(eli, order([top(1)]), [], NOW, {}, false), (e) => e.status === 403 && /turned off/.test(e.message));
});
test('the job title decides which uniforms a person chooses from, and an administrator can pick the group for a title', () => {
  assert.deepEqual([eli, fay, acc].map(e => U.uniformRole(e)), ['clinical', 'frontdesk', 'other']);
  assert.equal(U.uniformRole(acc, { titles: { accountant: 'clinical' } }), 'clinical');
  assert.equal(U.uniformRole(acc, { titles: { accountant: 'constructor' } }), 'other');
  assert.throws(() => U.buildOrder(acc, order([top(1)]), [], NOW), (e) => e.status === 400);
  assert.throws(() => U.buildOrder(acc, order([item('blouse', 1)]), [], NOW), (e) => e.status === 400);   // nothing free for other staff
  const o = U.buildOrder(acc, order([item('jacket', 1)], { payMethod: 'card' }), [], NOW);
  assert.deepEqual([o.items[0].companyQty, o.employeeTotal, o.payMethod], [0, 23, 'payroll']);
  assert.throws(() => U.buildOrder({ ...acc, startDate: '2026-11-10' }, order([item('jacket', 1)]), [], NOW), (e) => e.status === 403);
});
test('each item has its own logo and embroidered name, and either can be left off', () => {
  const o = U.buildOrder(eli, order([top(1, { logo: 'fes', embroideredName: ' Dr. E ' }), top(1, { logo: '', embroideredName: '' }), top(1), item('pant_s', 1)]), [], NOW);
  assert.deepEqual(o.items.map(i => [i.logo, i.embroideredName]), [['fes', 'Dr. E'], ['', ''], ['pure', 'Eli Elison'], ['', '']]);
  assert.throws(() => U.buildOrder(eli, order([top(1, { logo: 'acme' })]), [], NOW), (e) => e.status === 400);
  assert.deepEqual(U.stitchOf({}, { logo: 'pure', embroideredName: 'Eli' }), { logo: 'Pure Dental', embroideredName: 'Eli' });   // an order from before
  assert.deepEqual(U.stitchOf(o.items[1], o), { logo: '', embroideredName: '' });
});
test('the allowance resets every April 1: last year\'s orders do not count', () => {
  const prior = (iso) => [{ status: 'approved', createdAt: iso, items: [{ cat: 'top', companyQty: 2 }] }];
  assert.equal(U.buildOrder(eli, order([top(1)]), prior('2026-03-31T15:00:00Z'), NOW).items[0].companyQty, 1);
  assert.equal(U.buildOrder(eli, order([top(1)]), prior('2026-04-02T15:00:00Z'), NOW).items[0].companyQty, 0);
  assert.equal(U.buildOrder(eli, order([top(1)]), [{ ...prior('2026-04-02T15:00:00Z')[0], status: 'denied' }], NOW).items[0].companyQty, 1);
});
test('prices and items come from the catalog, never from the browser', () => {
  const o = U.buildOrder(eli, order([{ ...top(3), price: 0.01, name: 'Free top' }]), [], NOW);
  assert.equal(o.items[0].price, 11.5); assert.equal(o.items[0].name, 'Modern-Fit V-Neck Top');
  assert.throws(() => U.buildOrder(eli, order([item('cape', 1)]), [], NOW), (e) => e.status === 400);
  assert.throws(() => U.buildOrder(eli, order([{ ...top(1), size: 'Huge' }]), [], NOW), (e) => e.status === 400);
  assert.throws(() => U.buildOrder(eli, order([]), [], NOW), (e) => e.status === 400);
});

/* the order flow, through the approvals */
const denise = P('d9', 'Denise', { department: 'Operations', jobTitle: 'Operations Manager' });
const mia = P('m1', 'Mia', { department: 'Front Desk', jobTitle: 'Office Manager' });
const ada = P('a9', 'Ada', { department: 'IT', jobTitle: 'Systems' });
const people = [eli, pip, denise, mia, ada];
function world(approvers = { uniform: 'denise@puredental.com' }, uniforms, grants = []) {
  const store = { approvals: {} }; let v = 1;
  const cosmos = async (c) => {
    const m = /\/colls\/(approvals)(\/docs\/([^/]+))?$/.exec(c.resId);
    if (!m) return undefined;
    const coll = store.approvals;
    if (c.verb === 'GET' && m[3]) return coll[m[3]] ? { status: 200, body: coll[m[3]] } : { status: 404, body: {} };
    if (c.verb === 'GET') return { status: 200, body: { Documents: Object.values(coll) } };
    if (c.verb === 'POST') { const cur = coll[c.body.id]; if (!c.upsert && cur) return { status: 409, body: {} }; if (c.ifMatch && cur && cur._etag !== c.ifMatch) return { status: 412, body: {} }; coll[c.body.id] = { ...c.body, _etag: '"v' + (++v) + '"' }; return { status: 200, body: coll[c.body.id] }; }
    return undefined;
  };
  const ep = (who) => loadEndpoint('approvals', { identity: { email: who.workEmail }, employees: people, support: { users: [{ email: 'ada@puredental.com', admin: true }, ...grants], managers: [], approvers, uniforms }, cosmos });
  const call = async (who, req) => { const real = Date.now; Date.now = () => NOW; try { return await ep(who).call(req); } finally { Date.now = real; } };
  return { store, submit: (who, payload) => call(who, { method: 'POST', body: { action: 'submit', kind: 'uniform', payload } }), decide: (who, id, decision) => call(who, { method: 'POST', body: { action: 'decide', id, decision } }),
    list: (who) => call(who, { method: 'GET', query: { kind: 'uniform' } }), sent: (who, ids, sent = true) => call(who, { method: 'POST', body: { action: 'markSent', ids, sent } }) };
}
const told = (r) => (r.context.bindings.signalRMessages || []).filter(m => m.target === 'notify').map(m => m.userId);

test('an order goes to the uniform approver alone, not the employee\'s manager, and the server works out what is free', async () => {
  const w = world();
  const r = await w.submit(eli, order([{ ...top(3), price: 0 }]));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(told(r), ['denise@puredental.com']);
  const p = r.body.record.payload;
  assert.deepEqual([p.items[0].companyQty, p.items[0].employeeQty, p.items[0].price, p.employeeTotal], [2, 1, 11.5, 11.5]);
});
test('ordering is on for everyone until it is turned off for them on the Permissions page', async () => {
  assert.equal((await world().submit(ada, order([item('jacket', 1)]))).status, 200);
  const off = (uniforms) => world(undefined, undefined, [{ email: 'eli@puredental.com', uniforms }]).submit(eli, order([top(1)]));
  assert.equal((await off(false)).status, 403);
  assert.equal((await off(true)).status, 200);
  assert.equal((await off(undefined)).status, 200);
  assert.equal((await world(undefined, { titles: { systems: 'clinical' } }).submit(ada, order([top(1)]))).status, 200);
});
test('the Permissions page has a Uniforms switch, and turning it off is saved', async () => {
  const src = read('hradmin.jsx');
  assert.match(src, /\['uniforms', 'Order uniforms'\]/); assert.match(src, /uniforms: permOn\(r, 'uniforms'\)/);
  let doc;
  const ep = loadEndpoint('accesscontrol', { identity: { email: ada.workEmail }, employees: people, support: { users: [], managers: [] }, accessDocs: [{ id: 'ada@puredental.com', email: 'ada@puredental.com', admin: true }], cosmos: async (c) => {
    if (c.verb === 'POST' && /accessControl/.test(c.resId)) { doc = c.body; return { status: 200, body: c.body }; }
  } });
  const r = await ep.call({ method: 'POST', body: { email: 'eli@puredental.com', uniforms: false } });
  assert.equal(r.status, 200); assert.equal(doc.uniforms, false);
});
test('only an administrator saves the uniform settings, and a bad group or price is refused', async () => {
  const hal = P('h1', 'Hal', { department: 'Human Resources', jobTitle: 'HR Generalist' });
  const docs = {};
  const save = (who, value, previous) => loadEndpoint('orgconfig', { identity: { email: who.workEmail }, employees: [...people, hal], support: { users: [{ email: 'ada@puredental.com', admin: true }], managers: [] }, accessDocs: [{ id: 'ada@puredental.com', email: 'ada@puredental.com', admin: true }], cosmos: async (c) => {
    if (!/\/colls\/appState/.test(c.resId)) return undefined;
    if (c.verb === 'GET') return { status: 200, body: { Documents: Object.values(docs) } };
    if (c.verb === 'POST') { docs[c.body.id] = { ...c.body, _etag: '"2"' }; return { status: 200, body: c.body }; }
  } }).call({ method: 'POST', body: { section: 'uniforms', value, ...(previous !== undefined ? { previous } : {}) } });
  const good = { titles: { 'Front Desk Coordinator': 'frontdesk', Accountant: 'clinical' }, prices: { blouse: { Women: '19.999' } } };
  assert.equal((await save(hal, good)).status, 403);
  assert.equal((await save(ada, { titles: { x: 'boss' } })).status, 400);
  assert.equal((await save(ada, { prices: { top: { Women: 'lots' } } })).status, 400);
  assert.equal((await save(ada, [])).status, 400);
  assert.equal((await save(ada, good, {})).status, 200);
  const stored = docs['roster-support'].uniforms;
  assert.deepEqual(stored, { titles: { accountant: 'clinical', 'front desk coordinator': 'frontdesk' }, prices: { blouse: { Women: 20 } } });
  assert.equal((await save(ada, { titles: {} }, {})).status, 409);   // from an old copy
  assert.equal((await save(ada, { titles: {} }, stored)).status, 200);
});
test('uniform admins and administrators set the prices, which leaves the job title groups alone', async () => {
  const hal = P('h1', 'Hal', { department: 'Human Resources', jobTitle: 'HR Generalist' });
  const docs = { 'roster-support': { id: 'roster-support', type: 'roster-support', _etag: '"1"', approvers: { uniform: ['denise@puredental.com'] }, uniforms: { titles: { accountant: 'clinical' } }, offices: [{ name: 'Manorville' }] } };
  const post = (who, section, value, previous) => loadEndpoint('orgconfig', { identity: { email: who.workEmail }, employees: [...people, hal], support: { users: [], managers: [], approvers: { uniform: ['denise@puredental.com'] } }, accessDocs: [{ id: 'ada@puredental.com', email: 'ada@puredental.com', admin: true }], cosmos: async (c) => {
    if (!/\/colls\/appState/.test(c.resId)) return undefined;
    if (c.verb === 'GET') return { status: 200, body: { Documents: Object.values(docs) } };
    if (c.verb === 'POST') { docs[c.body.id] = { ...c.body, _etag: '"2"' }; return { status: 200, body: c.body }; }
  } }).call({ method: 'POST', body: { section, value, ...(previous !== undefined ? { previous } : {}) } });
  for (const who of [eli, mia, hal]) assert.equal((await post(who, 'uniformPrices', { top: { Women: 1 } })).status, 403, who.first);
  assert.equal((await post(denise, 'uniformPrices', { top: { Women: 'x' } })).status, 400);
  assert.equal((await post(denise, 'uniformPrices', [])).status, 400);
  assert.equal((await post(denise, 'uniforms', { titles: {} })).status, 403);   // the groups stay with administrators
  assert.equal((await post(denise, 'uniformPrices', { top: { Women: 12 } }, {})).status, 200);
  assert.deepEqual(docs['roster-support'].uniforms, { titles: { accountant: 'clinical' }, prices: { top: { Women: 12 } } });
  assert.deepEqual(docs['roster-support'].offices, [{ name: 'Manorville' }]);
  assert.equal((await post(ada, 'uniformPrices', { top: { Women: 13 } }, {})).status, 409);   // from an old copy
  assert.equal((await post(ada, 'uniformPrices', { top: { Women: 13 } }, { top: { Women: 12 } })).status, 200);
});
test('several people can approve and purchase: all are told, any one decides, and each can mark it sent', async () => {
  const w = world({ uniform: ['denise@puredental.com', 'mia@puredental.com'] });
  const r = await w.submit(eli, order([top(1)])); const id = r.body.record.id;
  assert.deepEqual(told(r).sort(), ['denise@puredental.com', 'mia@puredental.com']);
  assert.equal((await w.list(denise)).status, 200); assert.equal((await w.list(mia)).status, 200); assert.equal((await w.list(pip)).status, 403);
  assert.equal((await w.decide(ada, id, 'approve')).status, 403);   // an admin who is not on the list
  assert.equal((await w.decide(mia, id, 'approve')).status, 200);
  assert.equal((await w.decide(denise, id, 'deny')).status, 409);   // already decided
  assert.equal((await w.sent(denise, [id])).status, 200); assert.equal(w.store.approvals[id].sent, true);
});
test('with no uniform approver chosen, an order is refused and nothing is saved', async () => {
  const w = world({});
  assert.equal((await w.submit(eli, order([top(1)]))).status, 409);
  assert.deepEqual(Object.keys(w.store.approvals), []);
});
test('an earlier order this year uses up the allowance, unless it was denied', async () => {
  const w = world();
  const first = await w.submit(eli, order([top(2)]));
  const second = await w.submit(eli, order([top(1)]));
  assert.equal(second.body.record.payload.items[0].companyQty, 0);
  await w.decide(denise, first.body.record.id, 'deny');
  const third = await w.submit(eli, order([top(1)]));
  assert.equal(third.body.record.payload.items[0].companyQty, 1);
});
test('the approver lists the orders and marks approved ones sent, and back; nobody else can', async () => {
  const w = world();
  const a = await w.submit(eli, order([top(1)])); const b = await w.submit(pip, order([top(1)]));
  await w.decide(denise, a.body.record.id, 'approve');
  assert.equal((await w.list(mia)).status, 403);
  assert.deepEqual((await w.list(denise)).body.orders.map(o => o.id).sort(), [a.body.record.id, b.body.record.id].sort());
  assert.equal((await w.list(ada)).status, 200);   // admins see them too
  assert.equal((await w.sent(mia, [a.body.record.id])).status, 403);
  const r = await w.sent(denise, [a.body.record.id, b.body.record.id]);
  assert.equal(r.status, 200);
  assert.equal(w.store.approvals[a.body.record.id].sent, true);
  assert.ok(!w.store.approvals[b.body.record.id].sent, 'a pending order is not marked sent');
  await w.sent(denise, [a.body.record.id], false);
  assert.equal(w.store.approvals[a.body.record.id].sent, false);
});

test('the uniform approvers are chosen on the Organization and Permissions pages, and one address saves as a list', async () => {
  assert.match(read('orgeditor.jsx'), /value\.uniform\.map/); assert.match(read('hradmin.jsx'), /saveOrgSection\('approvers'/);
  const support = { users: [{ email: 'ada@puredental.com', admin: true }], managers: [] };
  const docs = { 'roster-support': { id: 'roster-support', type: 'roster-support', _etag: '"1"' } };
  const ep = loadEndpoint('orgconfig', { identity: { email: ada.workEmail }, employees: people, support, accessDocs: [{ id: 'ada@puredental.com', email: 'ada@puredental.com', admin: true }], cosmos: async (c) => {
    if (!/\/colls\/appState/.test(c.resId)) return undefined;
    if (c.verb === 'GET') return { status: 200, body: { Documents: Object.values(docs) } };
    if (c.verb === 'POST') { docs[c.body.id] = { ...c.body, _etag: '"2"' }; return { status: 200, body: c.body }; }
  } });
  const r = await ep.call({ method: 'POST', body: { section: 'approvers', value: { timeoffFinal: '', offboarding: [], offer: '', uniform: 'Denise@puredental.com' } } });
  assert.equal(r.status, 200); assert.deepEqual(docs['roster-support'].approvers.uniform, ['denise@puredental.com']);
  const both = await ep.call({ method: 'POST', body: { section: 'approvers', value: { ...docs['roster-support'].approvers, uniform: ['denise@puredental.com', 'Mia@puredental.com', 'mia@puredental.com'] } } });
  assert.equal(both.status, 200); assert.deepEqual(docs['roster-support'].approvers.uniform, ['denise@puredental.com', 'mia@puredental.com']);
});
test('Scrubs is called Uniforms wherever a person sees it, and the page shows only what is real', () => {
  const app = read('app.jsx'), page = read('scrubs.jsx'), data = read('scrubs-data.jsx'), dash = read('dashboard.jsx');
  assert.doesNotMatch(app, /label: 'Scrubs/); assert.match(app, /label: 'Uniforms'/);
  for (const s of ['Staff Scrub Orders', 'Shop Scrubs', 'PRODUCT PHOTO COMING SOON', 'Reset demo', 'eligibility review', 'Analytics', 'Mark delivered', 'Upload invoice', 'CID', 'Charge a card at checkout', 'Goes to your manager'])
    assert.ok(!page.includes(s) && !data.includes(s), s);
  assert.doesNotMatch(dash, /scrubs allowance|clinical wear/i);
  assert.match(page, /'Sent'/); assert.match(page, /markSent/);
});
test('full-time or part-time comes from the person\'s record, never from their employee number', () => {
  const rb = read('reportbuilder.jsx');
  assert.doesNotMatch(rb, /hashId\(e\.id \+ 'ft'\)/);
  assert.match(rb, /employmentType/);
});
