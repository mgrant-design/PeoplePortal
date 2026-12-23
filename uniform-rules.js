/* uniform-rules.js — who may order uniforms, what is free, and what an order holds. Shared
   by the Uniforms page and the server (copied into api/_shared by npm run sync and the
   deploy), so the server works out the allowance and the prices itself.
   Everyone may order unless an administrator turns off Uniforms for them on the Permissions
   page. What they choose from goes by job title: dental assistants ('clinical') or front desk
   ('frontdesk'). An administrator picks each title's group on the Organization page (Uniforms
   tab, the "uniforms" setting); a title nobody has picked a group for is worked out from the
   title and department, and is front desk when nothing in them is clinical.
   Orders go to the uniform approvers (the approvers.uniform setting: the Permissions page and
   the Organization page's Approvers tab); any one of them approves an order and sends it to
   the vendor.
   Every item has its own logo and embroidered name, and either can be left off.
   Full-time dental assistants get 2 tops, 2 pants, 2 undershirts and 1 jacket a year;
   part-time 1 of each; the year starts every April 1. Front desk staff order a blouse and a
   jacket, paid by payroll deduction. Nobody orders before their 90th day. With no full-time or part-time on the
   record (and for per diem, still open), nothing is free for now. */
(function () {
  const CATS = ['top', 'pant', 'layer', 'blouse', 'jacket'];
  const CAT_LABEL = { top: 'Top', pant: 'Pant', layer: 'Undershirt', blouse: 'Blouse', jacket: 'Jacket' };
  const GROUPS = {
    clinical:  { id: 'clinical',  name: 'Dental assistants', cats: ['top', 'pant', 'layer', 'jacket'] },
    frontdesk: { id: 'frontdesk', name: 'Front desk',        cats: ['blouse', 'jacket'] },
  };
  const FITS = ['Women', 'Men'];
  const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];
  const COLORS = { black: { name: 'Black', hex: '#23262b' }, blue: { name: 'Royal Blue', hex: '#2f4fb0' } };
  const LOGOS = {
    pure:   { id: 'pure',   name: 'Pure Dental',                offices: ['manorville', 'wading river'] },
    fes:    { id: 'fes',    name: 'Four Ever Smile',            offices: ['hauppauge', 'garden city'] },
    fesspa: { id: 'fesspa', name: 'Four Ever Smile Dental Spa', offices: ['totowa', 'new jersey'] },
  };
  /* stitched: starts with the office's logo and the person's name on it; the others start plain.
     prices are per fit; they mirror the staff order form. The blouse is not on that form: an
     administrator sets its price, and it can't be ordered until then */
  const PRODUCTS = [
    { id: 'top', name: 'Modern-Fit V-Neck Top', cat: 'top', stitched: true, price: { Women: 11.5, Men: 16.5 }, desc: 'Logo and embroidered name included.' },
    { id: 'pant_s', name: 'Straight-Leg Scrub Pant', cat: 'pant', price: { Women: 17.5, Men: 16.5 }, desc: 'Regular, petite, or tall length.' },
    { id: 'pant_j', name: 'Jogger Scrub Pant', cat: 'pant', price: { Women: 14, Men: 18.5 }, desc: 'Comfort waistband and cuffed ankle.' },
    { id: 'layer', name: 'Long-Sleeve Undershirt', cat: 'layer', price: { Women: 10, Men: 19.5 }, desc: 'Worn under your scrub top.' },
    { id: 'blouse', name: 'Blouse', cat: 'blouse', stitched: true, price: {}, desc: 'For front desk staff.' },
    { id: 'jacket', name: 'Full-Zip Jacket', cat: 'jacket', stitched: true, price: { Women: 23, Men: 23 }, desc: 'Full-zip warm-up. Logo and name included.' },
  ];
  const ALLOWANCE = { 'Full-time': { top: 2, pant: 2, layer: 2, jacket: 1 }, 'Part-time': { top: 1, pant: 1, layer: 1, jacket: 1 } };
  const NONE = { top: 0, pant: 0, layer: 0, blouse: 0, jacket: 0 };

  const fail = (status, message) => { const e = new Error(message); e.status = status; return e; };
  const dayAtOffices = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const isoOf = (s) => { const t = String(s || '').trim(); let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t); if (m) return `${m[1]}-${m[2]}-${m[3]}`; m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(t); if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; return ''; };

  const lower = (s) => String(s || '').trim().toLowerCase();
  const isGroup = (g) => Object.prototype.hasOwnProperty.call(GROUPS, g);
  /* the "uniforms" setting: { titles: { job title: 'clinical' or 'frontdesk' }, blousePrice }.
     Sorted, so two copies of it compare equal. */
  function cleanSetting(v) {
    const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    const from = o.titles && typeof o.titles === 'object' && !Array.isArray(o.titles) ? o.titles : {}, titles = new Map();
    Object.keys(from).map(k => [lower(k).slice(0, 160), from[k]]).filter(([k]) => k).sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .forEach(([k, g]) => { if (!isGroup(g)) throw fail(400, 'Unknown uniform group for ' + k); titles.set(k, g); });
    const blank = o.blousePrice === undefined || o.blousePrice === null || o.blousePrice === '';
    const price = blank ? null : Math.round(Number(o.blousePrice) * 100) / 100;
    if (!blank && !(price > 0 && price <= 500)) throw fail(400, 'The blouse price must be a dollar amount');
    return { titles: Object.fromEntries(titles), blousePrice: price };
  }

  /* 'clinical' or 'frontdesk': the group picked for their job title, or else worked out from
     their title and department */
  function uniformRole(emp, setting) {
    const byTitle = ((setting && setting.titles) || {})[lower(emp && emp.jobTitle)];
    if (isGroup(byTitle)) return byTitle;
    const s = (((emp && emp.jobTitle) || '') + ' ' + ((emp && emp.department) || '')).toLowerCase();
    if (/front desk|reception|treatment coordinator/.test(s)) return 'frontdesk';
    if (/lab|hygien|dent|dds|dmd|doctor|endodont|orthodont|periodont|surgeon|assist|clinical/.test(s)) return 'clinical';
    return 'frontdesk';
  }
  const logoForOffice = (loc) => { const l = String(loc || '').toLowerCase(); for (const k in LOGOS) if (LOGOS[k].offices.some(o => l.includes(o))) return k; return 'pure'; };
  /* the first day (YYYY-MM-DD) of the allowance year a moment falls in */
  function cycleStart(ms) { const day = dayAtOffices(ms); const y = Number(day.slice(0, 4)); return day >= `${y}-04-01` ? `${y}-04-01` : `${y - 1}-04-01`; }
  /* the emails of the people who approve and purchase; the setting used to hold one address */
  const approversOf = (approvers) => [].concat((approvers && approvers.uniform) || []).map(lower).filter(Boolean);
  /* the logo and name an item starts with */
  const startStitch = (p, emp) => (p.stitched ? { logo: logoForOffice(emp.location), embroideredName: `${emp.first || ''} ${emp.last || ''}`.trim() } : { logo: '', embroideredName: '' });
  /* an ordered item's logo and name; earlier orders kept one of each for the whole order */
  const stitchOf = (it, order) => { const from = it.logo === undefined ? (order || {}) : it; return { logo: (LOGOS[from.logo] || {}).name || '', embroideredName: from.embroideredName || '' }; };
  /* null when no price has been set */
  const priceFor = (p, fit, setting) => (p.cat === 'blouse' ? ((setting && setting.blousePrice) || null) : p.price[fit] != null ? p.price[fit] : p.price.Women);

  /* what this person may order now: { role, canOrder, reason, ninetyDate, caps, used, remaining }.
     reason is 'off' (an administrator turned ordering off for them), 'ninety' (before day 90), 'noType' (nothing
     free: no full-time or part-time on record), or '' */
  function eligibility(emp, priorOrders, now, setting, allowed = true) {
    const role = uniformRole(emp, setting);
    const start = isoOf(emp && emp.startDate);
    const ninetyDate = start ? addDays(start, 90) : '';
    const today = dayAtOffices(now);
    const caps = role === 'clinical' ? (ALLOWANCE[emp.employmentType] || NONE) : NONE;
    const from = cycleStart(now);
    const used = { ...NONE };
    (priorOrders || []).filter(o => o.status !== 'denied' && o.status !== 'cancelled' && dayAtOffices(Date.parse(o.createdAt)) >= from)
      .forEach(o => (o.items || []).forEach(it => { if (it.cat in used) used[it.cat] += it.companyQty || 0; }));
    const remaining = {}; CATS.forEach(c => { remaining[c] = Math.max(0, caps[c] - used[c]); });
    const reason = !allowed ? 'off' : (ninetyDate && today < ninetyDate) ? 'ninety' : (role === 'clinical' && !ALLOWANCE[emp.employmentType]) ? 'noType' : '';
    return { role, canOrder: reason !== 'off' && reason !== 'ninety', reason, ninetyDate, caps, used, remaining, type: emp.employmentType || '' };
  }

  /* checks an order and works out each item from the catalog: what is free (companyQty) and
     what the employee pays (employeeQty). Throws an error with a status for anything wrong. */
  function buildOrder(emp, input, priorOrders, now, setting, allowed = true) {
    const el = eligibility(emp, priorOrders, now, setting, allowed);
    if (el.reason === 'off') throw fail(403, 'Uniform ordering is turned off for you. An administrator can turn it on');
    if (el.reason === 'ninety') throw fail(403, `Uniforms can be ordered from your 90th day, ${el.ninetyDate}`);
    const raw = Array.isArray(input && input.items) ? input.items : [];
    if (!raw.length || raw.length > 40) throw fail(400, 'Add at least one item');
    const left = { ...el.remaining };
    const items = raw.map(r => {
      const p = PRODUCTS.find(x => x.id === (r && r.productId));
      const qty = Number(r && r.qty);
      if (!p || !FITS.includes(r.fit) || !SIZES.includes(r.size) || !COLORS[r.color] || !Number.isInteger(qty) || qty < 1 || qty > 20) throw fail(400, 'An item in the order isn’t in the catalog');
      if (!GROUPS[el.role].cats.includes(p.cat)) throw fail(400, `${p.name} isn’t one of the ${GROUPS[el.role].name.toLowerCase()} uniforms`);
      const price = priceFor(p, r.fit, setting);
      if (price === null) throw fail(400, `${p.name} has no price yet, so it can’t be ordered`);
      const start = startStitch(p, emp);
      const logo = r.logo === undefined ? start.logo : r.logo;
      if (logo !== '' && !Object.prototype.hasOwnProperty.call(LOGOS, logo)) throw fail(400, 'That logo isn’t on the list');
      const embroideredName = r.embroideredName === undefined ? start.embroideredName : String(r.embroideredName || '').trim().slice(0, 60);
      const companyQty = Math.min(qty, left[p.cat]); left[p.cat] -= companyQty;
      return { productId: p.id, name: p.name, cat: p.cat, fit: r.fit, size: r.size, color: r.color, logo, embroideredName, qty, price, companyQty, employeeQty: qty - companyQty };
    });
    const employeeTotal = Math.round(items.reduce((s, it) => s + it.employeeQty * it.price, 0) * 100) / 100;
    const payMethod = el.role === 'frontdesk' ? 'payroll' : (input.payMethod === 'card' ? 'card' : 'payroll');
    return {
      items, employeeTotal, payMethod: employeeTotal > 0 ? payMethod : null,
      office: emp.location || '', jobTitle: emp.jobTitle || '',
    };
  }

  const api = { CATS, CAT_LABEL, GROUPS, FITS, SIZES, COLORS, LOGOS, PRODUCTS, ALLOWANCE, cleanSetting, approversOf, uniformRole, logoForOffice, cycleStart, startStitch, stitchOf, priceFor, eligibility, buildOrder, dayAtOffices };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PD_UNIFORMS = api;
})();
