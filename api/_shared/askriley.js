/* api/_shared/askriley.js — Ask a Question on the new hire forms (start.html). The new hire presses the
   button and asks out loud; Riley answers out loud, and the words show on the page. One question a call.

   configured()                          → true once Retell's key and this agent are set
   begin(run, { v, c, lang, page })      → what the browser needs to join the call: { call, pass, token, ice }
   words({ call, pass, seen })           → { asked, answer, over, at }, as soon as there is more than `seen`
   passOn(call, args)                    → a question the facts don't answer goes to Human Resources by email

   Riley knows only facts(): what these forms ask, the short policies, and this person's first day. The
   answers they typed are never sent, and Retell keeps no recording and no words of these calls.

   Settings: RETELL_API_KEY, RETELL_ASK_AGENT_ID. */

const crypto = require('crypto');
const retell = require('./retell');
const outbound = require('./outbound');
const onboarding = require('./onboarding');
const rules = require('./start-rules');
const { say } = require('./start-words');

const agent = () => (process.env.RETELL_ASK_AGENT_ID || '').trim();
const key = () => (process.env.RETELL_API_KEY || '').trim();
const configured = () => !!(agent() && key());
/* each language of the page, for Riley's hearing and her voice */
const TONGUES = { en: ['en-US', 'English'], es: ['es-419', 'Spanish'], uk: ['uk-UA', 'Ukrainian'], ar: ['ar-SA', 'Arabic'], fa: ['fa-IR', 'Persian'], fil: ['fil-PH', 'Filipino'] };
const A_DAY = 40;

/* only the page that began a call can read its words */
const passFor = (call) => crypto.createHmac('sha256', key()).update('ask:' + call).digest('hex');
const mayRead = (call, pass) => { const a = Buffer.from(passFor(call)), b = Buffer.from(String(pass || '')); return a.length === b.length && crypto.timingSafeEqual(a, b); };

/* ---- what Riley knows ---- */
const ALWAYS = [
  'Every answer is saved as each page is finished. The same link in the email opens the forms again on the page where they left off.',
  'The link keeps working until 30 days after the first day of work. It works on a phone, a tablet, or a computer.',
  'The forms take about 5 minutes. It helps to have a driver’s license and bank information nearby.',
  '"Skip for Now" leaves a page for later. Skipped pages are listed on the last page, and each one has an "Add" button.',
  'The back button on the phone or in the browser goes back one page.',
  'The button at the top left changes the language of the page. The official government forms are only partly available in other languages, so some of them stay in English.',
  'Signing by hand is possible: "Use Paper Forms" on the first page downloads the forms to print, sign, and upload.',
  'One signature at the end signs all of the forms. The name can be typed or drawn.',
  'Any answer can be changed later with "Change Something" on the last page. A changed answer takes the signature off only the forms it is on, and those are signed again.',
  'After signing, a copy of the signed forms is sent by email, and "Download" on the last page opens it.',
  'The answers are kept in private storage. Only the people at Pure Dental who handle hiring paperwork can open them. The Social Security number shows on the page as dots.',
];
const PAGES = {
  hello: ['"I Agree" means agreeing to fill out and sign the forms electronically. "Use Paper Forms" is there for anyone who would rather sign by hand.'],
  paper: ['"Download Forms" opens the forms to print. The pages to sign are marked with yellow tags.', '"Upload Signed Copy" takes photos or a scanned PDF of the signed pages. "Fill Out Online" goes back to the online forms.'],
  bg: ['The background report comes from HireRight, a company that prepares background reports for employers.', 'It is a choice. "I Agree" gives permission and "Decline" does not, and the forms continue either way.'],
  photo: ['The photo is of the back of the driver’s license, where the barcode is. The barcode fills in the name, birthday, and address.', 'The picture is read on the phone or computer and is not saved.', '"Type It Instead" skips the photo.'],
  right: ['The Social Security number is needed for the tax forms and the I-9.', 'Other Last Names means last names used before, such as a name before marriage. It can be left empty.', 'The names are typed in English letters because the government forms need them.', '"Edit" opens the information to change it.'],
  us: ['This is for Form I-9, the government form that shows a person may work in the United States.', 'U.S. Citizen: a citizen by birth or naturalization. Permanent Resident: someone with a green card. Authorized to Work Until a Date: someone with a work permit or visa that ends on a date. Noncitizen National of the U.S.: mostly people born in American Samoa.'],
  num: ['The USCIS number or A-Number is on the front of a green card or work permit. It has 7 to 9 digits, and may start with the letter A.', 'The I-94 number can be found on the government website i94.cbp.dhs.gov.', 'Only one of these numbers is needed: the A-Number, the I-94 number, or a foreign passport number.'],
  tax: ['These answers fill in the federal W-4 and the state tax form, which decide how much tax is taken from each paycheck.', 'Married means legally married today.', 'Second Job means having another job at the same time as this one.', 'A dependent is a child or relative a person supports and lists on their tax return.', 'Itemized deductions are listed one by one on a tax return, such as mortgage interest, instead of taking the standard deduction.', 'A new W-4 can be filled out at any time, so these answers can be changed later.'],
  tax2: ['Taxes Filed Together means a married couple sends in one tax return for both of them.', 'Dependents Under 17 counts children who are under 17 at the end of the year. Other Dependents counts everyone else on the tax return.', 'Pays Over Half of Home Costs is about rent or mortgage, utilities, and food for a home shared with a dependent.'],
  tax3: ['The federal total is on Schedule A, line 17, of last year’s tax return. An estimate works too.'],
  emer: ['The emergency contact is the person the office calls if something happens at work. It can be anyone, such as a parent, a friend, or a spouse.'],
  cpr: ['The hepatitis B vaccine is free, and it is a choice. Someone who does not want it signs a short statement, and can still ask for the vaccine later at no cost.', 'Vaccinated means the vaccine was already given. Vaccine Requested means Pure Dental arranges it at no cost.', 'The expiration date is printed on the CPR card. The photo can be of the card or a PDF of the certificate.'],
  bank: ['The routing number is the first nine numbers at the bottom of a check. The account number is the next number on the check. The bank’s app shows both.', 'The whole paycheck goes into this one account.', 'The pay rate is on the offer letter.'],
  pol: ['"Read" opens a short version of each policy, and the full copy is sent by email. Reading them does not sign anything.'],
  njn: ['"Read" opens each notice, and the full copy is sent by email.'],
  sign: ['Each form has a "Read" button that opens it. One signature here signs all of them.', 'Pages that still need an answer are listed first, and each has an "Add" button.', 'The lines on the W-4 can be changed right on the form.'],
  end: ['The forms are done. "Download" opens the signed copy, and "Change Something" opens any part again.'],
};
const longDay = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? new Date(s + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
const place = (o) => [o.address, o.city, [o.state, o.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');

/* the names on the page, in the language they read it in */
function names(q, page, lang) {
  if (lang === 'en') return [];
  const texts = [...PAGES[page] || [], ...ALWAYS].flatMap(t => [...t.matchAll(/"([^"]+)"/g)].map(m => m[1]));
  const boxes = [q.t, ...(q.opts || []), ...(q.boxes || []).map(f => f[1]), ...(q.boxes || []).flatMap(f => (f[3] === 'sel' && f[5].length < 9 ? f[5] : [])), ...(q.groups || []).flat().map(g => g[1])];
  return [...new Set([...texts, ...boxes])].filter(Boolean).map(t => [t, say(t, lang)]).filter(([a, b]) => a !== b).map(([a, b]) => `${a} = ${b}`);
}
function facts(run, { v, c, lang = 'en', page }) {
  const l = rules.questions(v, c), q = l.find(x => x.id === page) || l[0], o = c.office || {}, remote = /remote/i.test(run.office || ''), day = longDay(run.start), paid = longDay(c.firstPay);
  const short = (t) => (rules.SHORT[t] || []).map(x => `${x[0]}: ${x[1]}`).join(' ');
  const first = [
    day && `The first day of work is ${day}${run.arrival ? `, arriving by ${run.arrival}` : ''}.`,
    !remote && (o.address || o.city) && `The office is Pure Dental ${o.name || run.office}, ${place(o)}.`,
    !remote && o.parking && `Parking: ${o.parking}`,
    o.phone && `The office phone number is ${o.phone}.`,
    run.role && `The job is ${run.role}.`,
    run.manager && `The manager is ${run.manager}${run.managerTitle ? `, ${run.managerTitle}` : ''}.`,
    'On the first day the office looks at original identity documents for the I-9. Each person chooses which ones from the official list, which is at uscis.gov/i-9.',
    c.payday && `Payday is every other ${c.payday}.`, paid && `The first paycheck is on ${paid}.`,
    c.frontdesk ? 'The uniform size is chosen on the Personal Information page. No uniform is ordered yet.' : c.clinical ? 'Uniforms are ordered in the People Portal, starting on the 90th day of work.' : '',
  ].filter(Boolean);
  const read = c.nj ? rules.NJN.map(x => x[0]) : [], line = (t) => '- ' + t;
  const said = names(q, q.id, lang);
  return { title: q.t || (q.id === 'end' ? 'All Done' : 'New Hire Forms'), text: [
    'About the page that is open:', ...[q.p, ...PAGES[q.id] || []].filter(Boolean).map(line),
    ...((q.groups || []).flat().filter(g => g[3]).map(g => line(`${g[1]}: ${g[3]}`))),
    '', 'About the forms:', ...ALWAYS.map(line),
    '', 'About the other pages:', ...l.filter(x => x.id !== q.id).flatMap(x => PAGES[x.id] || []).map(line),
    '', 'First day and pay:', ...first.map(line),
    '', 'Policies, in short:', ...[...rules.receipts(c), ...read].map(t => [t, short(t)]).filter(x => x[1]).map(x => line(`${x[0]}. ${x[1]}`)),
    ...(said.length ? ['', `Names on the page, and how they read in ${TONGUES[lang][1]}:`, ...said.map(line)] : []),
  ].join('\n') };
}

/* ---- the call ---- */
async function begin(run, { v, c, lang, page }) {
  const day = new Date().toISOString().slice(0, 10), was = (run.asks || {}).day === day ? run.asks.n : 0;
  if (was >= A_DAY) return null;
  const t = TONGUES[lang] ? lang : 'en', know = facts(run, { v, c, lang: t, page }), phone = (c.office || {}).phone;
  const r = await retell.api('POST', '/v3/create-web-call', {
    agent_id: agent(), agent_override: { agent: { language: TONGUES[t][0] } }, metadata: { ask: run.id, lang: t },
    retell_llm_dynamic_variables: { first_name: run.first || 'The new hire', language: TONGUES[t][1], office_phone: phone ? ` at ${phone}` : '', page: know.title, facts: know.text },
  });
  await onboarding.update(run.id, (now) => ({ ...now, asks: { day, n: ((now.asks || {}).day === day ? now.asks.n : 0) + 1 } }));
  return { call: r.call_id, pass: passFor(r.call_id), token: r.access_token, ice: r.ice_servers, transport: r.transport };
}

/* the last question and the answer to it, out of everything said so far */
function latest(items) {
  const l = [...items.values()].filter(x => (x.role === 'user' || x.role === 'agent') && String(x.content || '').trim() && !/^\(.*\)$/.test(x.content)).sort((a, b) => a.time_sec - b.time_sec);
  const last = l.map(x => x.role).lastIndexOf('user');
  let from = last; while (from > 0 && l[from - 1].role === 'user') from--;
  const text = (a) => a.map(x => x.content.trim()).join(' ');
  return last < 0 ? { asked: '', answer: '' } : { asked: text(l.slice(from, last + 1)), answer: text(l.slice(last + 1)) };
}
/* waits on the call's own feed until there is something the page doesn't show yet */
function words({ call, pass, seen }, { wait = 20000, Socket = WebSocket } = {}) {
  if (!/^call_\w{10,60}$/.test(String(call || '')) || !mayRead(call, pass)) return Promise.resolve(null);
  return new Promise((done) => {
    const items = new Map(), ws = new Socket('wss://api.retellai.com/v2/monitor-call/' + call, { headers: { Authorization: 'Bearer ' + key() } });
    let over = false, settle = 0;
    const end = () => { clearTimeout(late); clearTimeout(settle); ws.onmessage = ws.onclose = null; try { ws.close(); } catch (e) { /* closed already */ } const w = latest(items); done({ ...w, over, at: w.asked + '\n' + w.answer }); };
    const late = setTimeout(end, wait);
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(String(e.data)); } catch (x) { return; }
      for (const x of m.transcripts || []) items.set(x.id, x);
      if (m.type === 'call_ended') { over = true; return end(); }
      const w = latest(items);
      if (w.asked + '\n' + w.answer !== String(seen || '\n') && !settle) settle = setTimeout(end, 120);
    };
    /* 4004: the call hasn't begun, or it is over */
    ws.onclose = (e) => { over = e.code !== 4004; clearTimeout(settle); settle = setTimeout(end, e.code === 4004 ? 600 : 0); };
    ws.onerror = () => {};
  });
}

/* ---- a question the facts don't answer ---- */
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const hide = (s) => String(s || '').replace(/\d(?:[\s.-]?\d){7,}/g, '•••').slice(0, 600);   // no Social Security or bank number travels by email
async function passOn(call, args) {
  const got = await onboarding.getRun(String(((call || {}).metadata || {}).ask || '')), run = got && got.run, question = hide((args || {}).question).trim();
  if (!run || !question) return { sent: false };
  const lang = call.metadata.lang, theirs = lang !== 'en' && hide(args.their_words).trim();
  const rows = [['Question', question], ...(theirs ? [[`In ${(TONGUES[lang] || TONGUES.en)[1]}`, theirs]] : []), ['Email', run.personalEmail], ['Phone', run.mobile], ['First Day', longDay(run.start)]].filter(x => x[1]);
  const to = (process.env.RILEY_HR_EMAIL || onboarding.HR_MAILBOX).trim();
  const r = await outbound.sendEmail({
    to, subject: `Question from ${run.name}`, fromName: 'Pure Dental', replyTo: [run.personalEmail].filter(Boolean), why: 'A question from the new hire forms',
    html: `<p>${esc(run.name)} asked this on the new hire forms. A reply to this email goes to ${esc(run.first || run.name)}.</p><table cellpadding="4">${rows.map(([k, x]) => `<tr><td><b>${esc(k)}</b></td><td>${esc(x)}</td></tr>`).join('')}</table>`,
  });
  return { sent: !!(r && r.sent) };
}

module.exports = { configured, begin, words, passOn, facts, latest, TONGUES };
