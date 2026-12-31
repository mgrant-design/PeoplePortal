/* hiring-rules.js — what the Applicants page and the server must agree on: which step an
   applicant is at, and the words of the offer letter. Loaded by index.html and copied into
   api/_shared/ (deploy workflow, npm run sync). */
(function () {
  const KINDS = { ip: 'In Person', vi: 'Virtual' };
  const ROUND_KEYS = { ip: ['ip_s', 'ip_f'], vi: ['vi_s', 'vi_f'], wi: ['wi_s', 'wi_h'] };
  function atsKind(a) {
    if (KINDS[a.firstKind]) return a.firstKind;
    const had = a.interviews || {};
    if (had.ip) return 'ip';
    if (had.vi) return 'vi';
    return String(a.office || '').toLowerCase() === 'remote' ? 'vi' : 'ip';
  }
  const atsSecond = (a) => a.second !== false;
  const atsRounds = (a) => atsSecond(a) ? [atsKind(a), 'wi'] : [atsKind(a)];
  function atsSeq(a) {
    let q = ['review', 'call'];
    atsRounds(a).forEach(r => { q = q.concat(ROUND_KEYS[r]); });
    return q.concat(['offer', 'approve', 'sent', 'signed']);
  }
  function atsAt(a) {
    const at = String(a.at || '').replace(/^(ip|vi)_/, atsKind(a) + '_');
    if (at && atsSeq(a).includes(at)) return at;
    const st = a.offer && a.offer.status;
    if (st === 'signed' || a.stage === 'hired') return 'signed';
    if (st === 'sent' || st === 'declined') return 'sent';
    if (a.stage === 'offer') return st === 'pending_approval' ? 'approve' : 'offer';
    if (a.stage === 'working') return a.workingInterview ? 'wi_h' : 'wi_s';
    if (a.stage === 'interview') return 'ip_f';
    return a.stage === 'screening' ? 'call' : 'review';
  }
  /* when they first reached each step they are now at or past: moving back drops the later ones */
  function atsReached(prev, next, now) {
    const q = atsSeq(next), ix = q.indexOf(atsAt(next)), had = (prev && prev.reached) || {}, out = {};
    q.slice(0, ix + 1).forEach(k => { if (had[k]) out[k] = had[k]; });
    if (!out[q[ix]]) out[q[ix]] = now;
    return out;
  }
  /* The offer letter. Its wording is `offer.letter` once someone has changed it, else the standard one
     below. Either way the facts are kept as markers ([[pay]], [[start]]…) and filled in from the offer,
     so a changed start date or pay is always the one the letter says, and a kept letter holds no pay. */
  const CO = 'Pure Management LLC', paras = (text) => String(text || '').replace(/\r/g, '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  const letterDay = (iso) => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : '';
  function letterFacts(a, o) {
    const salary = o.payType === 'Salary', type = (o.employmentType || '').toLowerCase();
    const m = /^\s*\$?\s*([\d,]+(?:\.\d+)?)\s*(?:(?:\/|per|an|a)?\s*(?:hour|hr|year|yr)\.?)?\s*$/i.exec(o.pay || ''), pay = m ? '$' + Number(m[1].replace(/,/g, '')).toLocaleString('en-US', { minimumFractionDigits: salary ? 0 : 2 }) + (salary ? ' per year' : ' per hour') : String(o.pay || 'on file');
    return {
      wage: `your ${salary ? 'salary' : 'hourly rate'} will be ${pay}`,
      place: a.office === 'Remote' ? `a ${type} remote position` : `a ${type} position at the ${a.office} office`,
      start: letterDay(o.startDate), pay, role: String(o.role || ''), name: 'Dear ' + String(a.first || a.name || '').split(' ')[0],
    };
  }
  const letterFill = (text, f) => String(text).replace(/\[\[(\w+)\]\]/g, (all, k) => k in f ? f[k] : all);
  /* only a real value becomes a marker: "on file" by itself is just words */
  const letterPack = (text, f) => Object.keys(f).reduce((t, k) => f[k] && f[k] !== 'on file' ? t.split(f[k]).join('[[' + k + ']]') : t, String(text));
  function letterStandard(o) {
    const full = o.employmentType === 'Full-time', salary = o.payType === 'Salary';
    return [
      '[[name]],',
      `${CO} is pleased to offer you the position of [[role]]. Your tentative start date is [[start]], pending a positive background check. This is [[place]], and [[wage]]. Payroll is biweekly, and direct deposit is available.`,
      (salary ? 'You will receive 40 hours of paid sick time at the beginning of each calendar year.' : 'You will earn paid sick time from your first day, at a rate of one hour for every 30 hours worked, up to 40 hours per calendar year.')
        + (full ? ' Paid vacation is 40 hours after one year, 80 hours after two years and 120 hours after five years.' : ''),
      full ? `Medical insurance is available after 90 days of full-time employment. ${CO} contributes 50% of the single low option coverage. You may choose any plan, and the company contribution stays the same. Information and enrollment forms will be provided. You will also be eligible for the quarterly profit sharing program after 90 days of employment.` : '',
      'To accept this offer, please sign this letter online. Once it is signed, we will send you the authorization for your background check and a Paychex link for your onboarding documents. Your first day will include an orientation to our company culture and policies, and time to meet your colleagues.',
      'Please let us know if you have any questions. We look forward to welcoming you to the Pure Management team.',
    ];
  }
  /* what to keep on the offer for the words as typed: nothing when they are the standard ones */
  function letterWords(a, o, typed) {
    const f = letterFacts(a, o), said = paras(letterPack(typed, f)).join('\n\n');
    return letterFill(said, f) === letterFill(letterStandard(o).filter(Boolean).join('\n\n'), f) ? '' : said;
  }
  /* The pay type and the employment type decide which benefits the letter promises. When either changes,
     a changed letter gets the standard paragraph for the new one in place of its own; the rest stays. */
  function letterFollow(was, now) {
    if (!was.letter) return now;
    const old = letterStandard(was), next = letterStandard(now), set = (t) => new Set(t.toLowerCase().match(/[a-z0-9]+/g) || []);
    const near = (p, q) => { const x = set(p), y = set(q); let n = 0; x.forEach(w => { if (y.has(w)) n++; }); return n / Math.max(1, Math.min(x.size, y.size)); };
    let list = paras(was.letter);
    old.forEach((p, i) => {
      if (p === next[i]) return;
      const at = p ? list.reduce((best, q, k) => { const s = near(p, q); return s > .6 && (best < 0 || s > near(p, list[best])) ? k : best; }, -1) : -1;
      if (at >= 0) list.splice(at, 1, ...(next[i] ? [next[i]] : []));
      else if (!p && next[i]) { const before = list.findIndex(q => near(next[i - 1], q) > .6); list.splice(before >= 0 ? before + 1 : Math.min(2, list.length), 0, next[i]); }
    });
    const letter = list.join('\n\n');
    return { ...now, letter: letter === next.filter(Boolean).join('\n\n') ? '' : letter };
  }
  /* an amount typed in by hand, in words the markers don't cover */
  const letterSaysPay = (letter) => /\$\s*\d|\b\d[\d,.]*\s*(?:k\b|dollars|(?:\/|per|an|a)\s*(?:hour|hr|year|yr|week|month))/i.test(String(letter || ''));
  /* words with every amount in them taken out */
  const withoutAmounts = (t) => String(t).replace(/\$\s*\d[\d,.]*k?|\b\d[\d,.]*(?=\s*(?:k\b|dollars|(?:\/|per|an|a)\s*(?:hour|hr|year|yr|week|month)))/gi, '(on file)');
  /* the letter as it reads: `text` is every paragraph from the greeting down; `by` is whoever signs it */
  function offerLetterText(a, o, by) {
    const f = letterFacts(a, o), sent = o.sentAt || o.approvedAt || Date.now(), own = paras(o.letter);
    return {
      date: new Date(sent).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' }),
      dear: String(a.first || a.name || '').split(' ')[0],
      text: (own.length ? own : letterStandard(o).filter(Boolean)).map(p => letterFill(p, f)),
      start: f.start, pay: f.pay,
      by: (by && by.name) || o.approvedBy || '', title: (by && by.jobTitle) || '',
    };
  }

  /* the questions asked in a first round. Each answer is kept with that interviewer's feedback, by its key.
     The answer about pay is seen only by whoever wrote it and the people who may see pay */
  const QUESTIONS = [
    ['heard', 'How did you hear about the position, and what made you apply?'],
    ['stress', 'How do you handle stressful situations or conflicts?'],
    ['tasks', 'When you are balancing multiple tasks, how do you keep yourself organized?'],
    ['goals', 'Where do you see yourself in the next 5 years? What goals or aspirations do you wish to achieve?'],
    ['past', 'How do you feel your previous employment or training can help you in the position?'],
    ['strengths', 'What do you feel are your strengths you can add to our team?'],
    ['others', 'Are you currently applying for other positions?'],
    ['hours', 'What is your schedule availability (full-time or part-time, total hours)? Are there days or times you can’t work?'],
    ['off', 'How do you spend your time off?'],
    ['pay', 'What salary or hourly rate are you looking for?'],
    ['more', 'Is there anything not on your resume you would like us to know?'],
    ['asked', 'What questions did they have?'],
  ];
  /* the answers as they are kept: only these questions and the start date, trimmed; null when there are none */
  function cleanAnswers(given) {
    const out = {};
    if (given && typeof given === 'object') QUESTIONS.forEach(([k]) => { const x = String(given[k] || '').trim().slice(0, 2000); if (x) out[k] = x; });
    if (given && /^\d{4}-\d{2}-\d{2}$/.test(given.start || '')) out.start = given.start;
    return Object.keys(out).length ? out : null;
  }

  const api = { QUESTIONS, cleanAnswers, EMPLOYER: CO, letterFacts, ATS_KINDS: KINDS, ATS_ROUND_KEYS: ROUND_KEYS, atsKind, atsSecond, atsRounds, atsSeq, atsAt, atsReached, offerLetterText, letterWords, letterFollow, letterSaysPay, withoutAmounts };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PD_HIRING_RULES = api;
})();
