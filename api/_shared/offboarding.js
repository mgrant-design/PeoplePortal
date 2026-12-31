/* api/_shared/offboarding.js — what has to be done when someone leaves, and who does each thing. The list opens
   when the offboarding notice is approved, and is kept on the notice (the approvals container):
     checklist { <item>: { values: { field: answer }, doneAt, doneBy, doneByName } }

   Each item belongs to HR ('hr') or the office manager ('om'). Administrators and HR may do any of them; an office
   manager does the ones that are theirs. An amount is seen and typed only by people who may see pay.

   A field is [name, label, kind]: 'yn' (Yes or No), 'day', 'pay' (an amount or hours to pay out or deduct). */

const { isActive, normLoc } = require('./access-rules');

const ITEMS = [
  { key: 'letter', team: 'hr', label: 'Resignation Letter', fields: [['on', 'Received', 'day']] },
  { key: 'health', team: 'hr', label: 'Health Insurance', fields: [['has', 'Has Health Insurance', 'yn'], ['cost', 'Remaining Cost to Deduct This Month', 'pay']] },
  { key: 'cobra', team: 'hr', label: 'COBRA', fields: [['has', 'Will Go on COBRA', 'yn']], help: 'Nu Era Cobra: Chris Pallas, pcfs16@aol.com or 631.928.4496' },
  { key: 'aflac', team: 'hr', label: 'Aflac', fields: [['has', 'Has Aflac', 'yn'], ['cost', 'Remaining Cost to Deduct This Month', 'pay']], help: 'They contact Aflac themselves to end or continue the plan. Aflac Customer Solutions Center: 1.800.992.3522' },
  { key: 'k401', team: 'hr', label: '401k', fields: [['has', 'Has a 401k', 'yn'], ['move', 'Will Transfer It', 'yn']], help: 'USB Financial Services, Vania Markarian: 1.800.654.6162 Ext 241. Paychex 401k: 1.800.472.0072' },
  { key: 'fsa', team: 'hr', label: 'FSA Card', fields: [['has', 'Has an FSA Card', 'yn']], help: 'The card ends on the last day. They can still submit for reimbursement for services up to and including that day. Participant Line: 1.877.244.1771' },
  { key: 'vacation', team: 'hr', label: 'Vacation Time', fields: [['cost', 'Remaining Time to Pay Out', 'pay']] },
  { key: 'sick', team: 'hr', label: 'Sick and Personal Time', fields: [['cost', 'Remaining Time to Pay Out', 'pay']] },
  { key: 'exit', team: 'hr', label: 'Exit Interview', fields: [['on', 'Completed', 'day']] },
  { key: 'dol', team: 'hr', label: 'Record of Employment Form', fields: [['on', 'Department of Labor Form (NY/NJ) Given', 'day']] },
  { key: 'vendors', team: 'om', label: 'Vendor Logins', fields: [['has', 'Has Vendor Logins', 'yn']], help: 'Collect or change any logins they have.' },
  { key: 'financing', team: 'om', label: 'Financing Company Logins', fields: [['has', 'Has Financing Logins', 'yn']], help: 'Collect or change any logins they have.' },
  { key: 'uniform', team: 'om', label: 'Uniforms', fields: [['has', 'Front Desk or Assistant Uniform to Give Back', 'yn']] },
  { key: 'cover', team: 'om', label: 'Coverage or Replacement', fields: [['on', 'Started', 'day']] },
];
/* the letter is on the list only for someone who resigned and hadn't given it when the notice was sent */
const itemsFor = (p) => ITEMS.filter(i => i.key !== 'letter' || (p.termStatus === 'Resigned' && !p.resignationLetter));
const lower = (v) => String(v || '').trim().toLowerCase();
const isDay = (x) => /^20\d{2}-\d{2}-\d{2}$/.test(x);

/* the office managers for someone who is leaving: whoever has that title at their office, else their manager */
function officeManagers(p, employees) {
  const here = employees.filter(e => isActive(e) && e.workEmail && e.id !== p.empId && /office manager/i.test(e.jobTitle || '') && normLoc(e.location) === normLoc(p.location)).map(e => lower(e.workEmail));
  return here.length ? here : [lower(p.managerEmail)].filter(Boolean);
}
/* a notice whose list is open; one from before there was a list has none */
const listed = (r) => !!r && r.kind === 'offboarding' && r.status === 'approved' && !!(r.payload && r.payload.list);
const left = (r, team) => itemsFor(r.payload).filter(i => i.team === team && !((r.checklist || {})[i.key] || {}).doneAt);
const openedAt = (r) => Date.parse(((r.steps || []).slice(-1)[0] || {}).decidedAt || r.createdAt);

/* who: { email, hr (HR or an administrator), pay (may see pay) } → may they do this item */
const mayDo = (item, r, who, employees) => who.hr || (item.team === 'om' && officeManagers(r.payload, employees).includes(lower(who.email)));

/* the list as one person sees it */
function shown(r, who, employees) {
  if (!listed(r)) return null;
  const byEmail = new Map(employees.map(e => [lower(e.workEmail), e.name || `${e.first || ''} ${e.last || ''}`.trim()]));
  const om = officeManagers(r.payload, employees).map(e => byEmail.get(e) || e).join(', ');
  return itemsFor(r.payload).map(i => {
    const had = (r.checklist || {})[i.key] || {}, values = { ...(had.values || {}) }, held = !who.pay && i.fields.some(f => f[2] === 'pay' && values[f[0]]);
    if (!who.pay) i.fields.forEach(f => { if (f[2] === 'pay') delete values[f[0]]; });
    return { key: i.key, label: i.label, team: i.team, who: i.team === 'hr' ? 'HR' : om || 'Office Manager', fields: i.fields.filter(f => who.pay || f[2] !== 'pay'), ...(i.help ? { help: i.help } : {}), values, ...(held ? { held: true } : {}), mine: mayDo(i, r, who, employees), doneAt: had.doneAt || '', doneByName: had.doneByName || '' };
  });
}

/* one item answered. → the item as it is kept; throws the words to show when an answer is missing */
function answer(item, had, given, { done, who, now }) {
  const values = { ...((had && had.values) || {}) };
  for (const [k, , kind] of item.fields) {
    if (!(k in (given || {})) || (kind === 'pay' && !who.pay)) continue;
    const x = String(given[k] || '').trim().slice(0, 60);
    values[k] = kind === 'yn' ? (['Yes', 'No'].includes(x) ? x : '') : kind === 'day' ? (isDay(x) ? x : '') : x;
    if (!values[k]) delete values[k];
  }
  if (done) {
    /* a cost or a transfer matters only when they have it */
    const need = item.fields.filter(f => f[2] !== 'pay' || who.pay).find(([k]) => !values[k] && !(k !== 'has' && values.has === 'No'));
    if (need) return { missing: need[1] };
  }
  return { item: { values, ...(done ? { doneAt: new Date(now).toISOString(), doneBy: who.email, doneByName: who.name } : {}) } };
}

module.exports = { ITEMS, itemsFor, officeManagers, listed, left, openedAt, mayDo, shown, answer };
