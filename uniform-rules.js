/* uniform-rules.js — who may order uniforms, what is free, and what an order holds. Shared
   by the Uniforms page and the server (copied into api/_shared by npm run sync and the
   deploy), so the server works out the allowance and the prices itself.
   Everyone may order unless an administrator turns off Uniforms for them on the Permissions
   page. What they choose from goes by job title: dental assistants ('clinical'), front desk
   ('frontdesk') or other staff ('other'). An administrator picks each title's group on the Organization page (Uniforms
   tab, the "uniforms" setting); a title nobody has picked a group for is worked out from the
   title and department, and is other staff when they are neither clinical nor front desk.
   Orders go to the uniform admins (the approvers.uniform setting: the Uniform admin column on
   the Permissions page, and the Organization page's Approvers tab); any one of them approves
   an order, sends it to the vendor, and sets the prices.
   Dental assistants get 2 tops, 2 pants, 2 undershirts and 1 jacket a year full-time, 1 of
   each part-time; the year starts every April 1, and they order from their 90th day.
   Front desk staff get 2 shirts and 2 blazers full-time, 1 of each part-time, once, from the
   day they are hired. A shirt is a blouse for women and a dress shirt for men, long or short
   sleeve, in five colors; blazers are black only. Those are plain and can't be bought beyond the allowance. From their
   90th day they can also buy the full-zip jacket, by payroll deduction.
   Other staff get nothing free; they can buy the full-zip jacket the same way.
   Every item but the shirt and blazer has its own logo and embroidered name, and either can
   be left off. With no full-time or part-time on the record (and for per diem, still open),
   nothing is free for now. */
(function () {
  const CATS = ['top', 'pant', 'layer', 'blouse', 'blazer', 'jacket'];
  const CAT_LABEL = { top: 'Top', pant: 'Pant', layer: 'Undershirt', blouse: 'Shirt', blazer: 'Blazer', jacket: 'Jacket' };
  /* once: the allowance is given one time, not every year */
  const GROUPS = {
    clinical: { id: 'clinical', name: 'Dental assistants', cats: ['top', 'pant', 'layer', 'jacket'], once: false,
      allowance: { 'Full-time': { top: 2, pant: 2, layer: 2, jacket: 1 }, 'Part-time': { top: 1, pant: 1, layer: 1, jacket: 1 } } },
    frontdesk: { id: 'frontdesk', name: 'Front desk', cats: ['blouse', 'blazer', 'jacket'], once: true,
      allowance: { 'Full-time': { blouse: 2, blazer: 2 }, 'Part-time': { blouse: 1, blazer: 1 } } },
    other: { id: 'other', name: 'Other staff', cats: ['jacket'], once: false, allowance: null },
  };
  const FITS = ['Women', 'Men'];
  const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];
  /* light: a dark picture shows on it, not a white one */
  const COLORS = { black: { name: 'Black', hex: '#23262b' }, blue: { name: 'Royal Blue', hex: '#2f4fb0' }, white: { name: 'White', hex: '#ffffff', light: true }, gray: { name: 'Gray', hex: '#8a9099' }, beige: { name: 'Beige', hex: '#dccbab', light: true } };
  const SLEEVES = ['Long sleeve', 'Short sleeve'];
  const LOGOS = {
    pure:   { id: 'pure',   name: 'Pure Dental',                offices: ['manorville', 'wading river'] },
    fes:    { id: 'fes',    name: 'Four Ever Smile',            offices: ['hauppauge', 'garden city'] },
    fesspa: { id: 'fesspa', name: 'Four Ever Smile Dental Spa', offices: ['totowa', 'new jersey'] },
  };
  /* stitched: starts with the office's logo and the person's name on it; the others start plain.
     allowanceOnly: free within the allowance and never sold, with no logo or name.
     colors: the ones it comes in, black and blue when it doesn't say. sleeves: the sleeve is
     chosen too. names: what it is called in each fit. The shirt keeps its first id, blouse, so
     allowances already used and saved prices still count.
     prices are per fit and mirror the staff order form; a uniform admin can change them */
  const PRODUCTS = [
    { id: 'top', name: 'Modern-Fit V-Neck Top', cat: 'top', stitched: true, price: { Women: 11.5, Men: 16.5 }, desc: 'Logo and embroidered name included.' },
    { id: 'pant_s', name: 'Straight-Leg Scrub Pant', cat: 'pant', price: { Women: 17.5, Men: 16.5 }, desc: 'Regular, petite, or tall length.' },
    { id: 'pant_j', name: 'Jogger Scrub Pant', cat: 'pant', price: { Women: 14, Men: 18.5 }, desc: 'Comfort waistband and cuffed ankle.' },
    { id: 'layer', name: 'Long-Sleeve Undershirt', cat: 'layer', price: { Women: 10, Men: 19.5 }, desc: 'Worn under your scrub top.' },
    { id: 'blouse', name: 'Shirt', names: { Women: 'Blouse', Men: 'Dress Shirt' }, cat: 'blouse', colors: ['black', 'blue', 'white', 'gray', 'beige'], sleeves: true, allowanceOnly: true, price: {}, desc: 'For front desk staff. No logo or embroidery.' },
    { id: 'blazer', name: 'Blazer', cat: 'blazer', colors: ['black'], allowanceOnly: true, price: {}, desc: 'For front desk staff. No logo or embroidery.' },
    { id: 'jacket', name: 'Full-Zip Jacket', cat: 'jacket', stitched: true, price: { Women: 23, Men: 23 }, desc: 'Full-zip warm-up. Logo and name included.' },
  ];
  const colorsOf = (p) => p.colors || ['black', 'blue'];
  const nameOf = (p, fit) => (p.names || {})[fit] || p.name;
  const NONE = Object.fromEntries(CATS.map(c => [c, 0]));

  const fail = (status, message) => { const e = new Error(message); e.status = status; return e; };
  const dayAtOffices = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const isoOf = (s) => { const t = String(s || '').trim(); let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t); if (m) return `${m[1]}-${m[2]}-${m[3]}`; m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(t); if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; return ''; };

  const lower = (s) => String(s || '').trim().toLowerCase();
  const isGroup = (g) => Object.prototype.hasOwnProperty.call(GROUPS, g);
  /* prices a uniform admin changed: { product id: { Women, Men } }. One left blank goes by the
     catalog. Always in catalog order, so two copies compare equal. */
  function cleanPrices(v) {
    const from = v && typeof v === 'object' ? v : {}, out = {};
    PRODUCTS.forEach(p => FITS.forEach(f => {
      const raw = (from[p.id] || {})[f];
      if (raw === undefined || raw === null || String(raw).trim() === '') return;
      const n = Math.round(Number(String(raw).replace('$', '')) * 100) / 100;
      if (!(n > 0 && n <= 500)) throw fail(400, `The ${f.toLowerCase()}’s ${p.name} price must be a dollar amount up to $500`);
      if (n !== p.price[f]) out[p.id] = { ...(out[p.id] || {}), [f]: n };
    }));
    return out;
  }
  /* the "uniforms" setting: { titles: { job title: group }, prices }.
     Sorted, so two copies of it compare equal. */
  function cleanSetting(v) {
    const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    const from = o.titles && typeof o.titles === 'object' && !Array.isArray(o.titles) ? o.titles : {}, titles = new Map();
    Object.keys(from).map(k => [lower(k).slice(0, 160), from[k]]).filter(([k]) => k).sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .forEach(([k, g]) => { if (!isGroup(g)) throw fail(400, 'Unknown uniform group for ' + k); titles.set(k, g); });
    // the blouse price used to be kept by itself
    const old = o.blousePrice && !(o.prices && o.prices.blouse) ? { blouse: { Women: o.blousePrice, Men: o.blousePrice } } : {};
    return { titles: Object.fromEntries(titles), prices: cleanPrices({ ...(o.prices || {}), ...old }) };
  }

  /* 'clinical', 'frontdesk' or 'other': the group picked for their job title, or else worked out from
     their title and department */
  function uniformRole(emp, setting) {
    const byTitle = ((setting && setting.titles) || {})[lower(emp && emp.jobTitle)];
    if (isGroup(byTitle)) return byTitle;
    const s = (((emp && emp.jobTitle) || '') + ' ' + ((emp && emp.department) || '')).toLowerCase();
    if (/front desk|reception|treatment coordinator/.test(s)) return 'frontdesk';
    if (/lab|hygien|dent|dds|dmd|doctor|endodont|orthodont|periodont|surgeon|assist|clinical/.test(s)) return 'clinical';
    return 'other';
  }
  const logoForOffice = (loc) => { const l = String(loc || '').toLowerCase(); for (const k in LOGOS) if (LOGOS[k].offices.some(o => l.includes(o))) return k; return 'pure'; };
  /* the first day (YYYY-MM-DD) of the allowance year a moment falls in */
  function cycleStart(ms) { const day = dayAtOffices(ms); const y = Number(day.slice(0, 4)); return day >= `${y}-04-01` ? `${y}-04-01` : `${y - 1}-04-01`; }
  /* the uniform admins' emails; the setting used to hold one address */
  const approversOf = (approvers) => [].concat((approvers && approvers.uniform) || []).map(lower).filter(Boolean);
  /* the logo and name an item starts with */
  const startStitch = (p, emp) => (p.stitched ? { logo: logoForOffice(emp.location), embroideredName: `${emp.first || ''} ${emp.last || ''}`.trim() } : { logo: '', embroideredName: '' });
  /* an ordered item's logo and name; earlier orders kept one of each for the whole order */
  const stitchOf = (it, order) => { const from = it.logo === undefined ? (order || {}) : it; return { logo: (LOGOS[from.logo] || {}).name || '', embroideredName: from.embroideredName || '' }; };
  /* null when no price has been set */
  const priceFor = (p, fit, setting) => { const set = (((setting && setting.prices) || {})[p.id] || {})[fit]; return set || p.price[fit] || null; };

  /* what this person may order now: { role, canOrder, reason, waiting, ninetyDate, caps, used, remaining }.
     reason is 'off' (an administrator turned ordering off for them), 'ninety' (before day 90, with
     nothing to order until then), 'noType' (nothing free: no full-time or part-time on record), or ''.
     waiting: before day 90, when front desk staff can order only their allowance */
  function eligibility(emp, priorOrders, now, setting, allowed = true) {
    const role = uniformRole(emp, setting);
    const start = isoOf(emp && emp.startDate);
    const ninetyDate = start ? addDays(start, 90) : '';
    const today = dayAtOffices(now);
    const g = GROUPS[role], given = (g.allowance || {})[emp.employmentType];
    const caps = { ...NONE, ...given };
    const waiting = !!ninetyDate && today < ninetyDate;
    const from = g.once ? '' : cycleStart(now);
    const used = { ...NONE };
    (priorOrders || []).filter(o => o.status !== 'denied' && o.status !== 'cancelled' && dayAtOffices(Date.parse(o.createdAt)) >= from)
      .forEach(o => (o.items || []).forEach(it => { if (it.cat in used) used[it.cat] += it.companyQty || 0; }));
    const remaining = {}; CATS.forEach(c => { remaining[c] = Math.max(0, caps[c] - used[c]); });
    const reason = !allowed ? 'off' : (waiting && !g.once) ? 'ninety' : (g.allowance && !given) ? 'noType' : '';
    return { role, canOrder: reason !== 'off' && reason !== 'ninety', reason, waiting, ninetyDate, caps, used, remaining, type: emp.employmentType || '' };
  }

  /* why this person can't order this item now: 'off', 'group' (not one of their uniforms),
     'ninety', 'noType', 'used' (allowance used up, and it is never sold), or '' when they can */
  function blockedBy(p, el) {
    if (el.reason === 'off') return 'off';
    if (!GROUPS[el.role].cats.includes(p.cat)) return 'group';
    if (el.waiting && !p.allowanceOnly) return 'ninety';
    if (!p.allowanceOnly) return '';
    return el.reason === 'noType' ? 'noType' : el.remaining[p.cat] > 0 ? '' : 'used';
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
      if (!p || !FITS.includes(r.fit) || !SIZES.includes(r.size) || !Object.prototype.hasOwnProperty.call(COLORS, r.color) || !Number.isInteger(qty) || qty < 1 || qty > 20) throw fail(400, 'An item in the order isn’t in the catalog');
      if (!colorsOf(p).includes(r.color)) throw fail(400, `${p.name} doesn’t come in ${COLORS[r.color].name.toLowerCase()}`);
      if (p.sleeves && !SLEEVES.includes(r.sleeve)) throw fail(400, `Choose long or short sleeves for the ${nameOf(p, r.fit).toLowerCase()}`);
      const why = blockedBy(p, el);
      if (why === 'group') throw fail(400, `${p.name} isn’t one of the ${GROUPS[el.role].name.toLowerCase()} uniforms`);
      if (why === 'ninety') throw fail(403, `${p.name} can be ordered from your 90th day, ${el.ninetyDate}`);
      if (why === 'noType') throw fail(400, `${p.name} can’t be ordered: your record has no full-time or part-time status`);
      if (p.allowanceOnly && qty > left[p.cat]) throw fail(400, el.remaining[p.cat] ? `Your allowance has ${el.remaining[p.cat]} ${p.name.toLowerCase()}${el.remaining[p.cat] === 1 ? '' : 's'} left` : `Your ${p.name.toLowerCase()} allowance is used`);
      const price = priceFor(p, r.fit, setting);
      if (price === null && !p.allowanceOnly) throw fail(400, `${p.name} has no price yet, so it can’t be ordered`);
      const start = startStitch(p, emp);
      const logo = p.allowanceOnly || r.logo === undefined ? start.logo : r.logo;
      if (logo !== '' && !Object.prototype.hasOwnProperty.call(LOGOS, logo)) throw fail(400, 'That logo isn’t on the list');
      const embroideredName = p.allowanceOnly || r.embroideredName === undefined ? start.embroideredName : String(r.embroideredName || '').trim().slice(0, 60);
      const companyQty = Math.min(qty, left[p.cat]); left[p.cat] -= companyQty;
      return { productId: p.id, name: nameOf(p, r.fit), cat: p.cat, fit: r.fit, size: r.size, color: r.color, ...(p.sleeves ? { sleeve: r.sleeve } : {}), logo, embroideredName, qty, price, companyQty, employeeQty: qty - companyQty };
    });
    const employeeTotal = Math.round(items.reduce((s, it) => s + it.employeeQty * it.price, 0) * 100) / 100;
    const payMethod = el.role === 'clinical' && input.payMethod === 'card' ? 'card' : 'payroll';
    return {
      items, employeeTotal, payMethod: employeeTotal > 0 ? payMethod : null,
      office: emp.location || '', jobTitle: emp.jobTitle || '',
    };
  }

  const api = { CATS, CAT_LABEL, GROUPS, FITS, SIZES, COLORS, SLEEVES, LOGOS, PRODUCTS, colorsOf, nameOf, cleanPrices, cleanSetting, approversOf, uniformRole, logoForOffice, cycleStart, startStitch, stitchOf, priceFor, eligibility, blockedBy, buildOrder, dayAtOffices };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PD_UNIFORMS = api;
})();
