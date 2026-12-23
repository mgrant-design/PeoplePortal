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
  /* the letter, as paragraphs; `by` is whoever signs it */
  function offerLetterText(a, o, by) {
    const full = o.employmentType === 'Full-time', salary = o.payType === 'Salary', co = 'Pure Management LLC', type = (o.employmentType || '').toLowerCase();
    const day = (iso, wd) => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { ...(wd ? { weekday: 'long' } : {}), month: 'long', day: 'numeric', year: 'numeric' }) : '';
    const m = /^\s*\$?\s*([\d,]+(?:\.\d+)?)\s*(?:(?:\/|per|an|a)?\s*(?:hour|hr|year|yr)\.?)?\s*$/i.exec(o.pay || ''), said = m ? '$' + Number(m[1].replace(/,/g, '')).toLocaleString('en-US', { minimumFractionDigits: salary ? 0 : 2 }) + (salary ? ' per year' : ' per hour') : String(o.pay || 'on file');
    const where = a.office === 'Remote' ? `a ${type} remote position` : `a ${type} position at the ${a.office} office`;
    const sent = o.sentAt || o.approvedAt || Date.now();
    return {
      date: new Date(sent).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' }),
      dear: String(a.first || a.name || '').split(' ')[0],
      body: [
        `${co} is pleased to offer you the position of ${o.role}. Your tentative start date is ${day(o.startDate, true)}, pending a positive background check. This is ${where}, and your ${salary ? 'salary' : 'hourly rate'} will be ${said}. Payroll is biweekly, and direct deposit is available.`,
        (salary ? 'You will receive 40 hours of paid sick time at the beginning of each calendar year.' : 'You will earn paid sick time from your first day, at a rate of one hour for every 30 hours worked, up to 40 hours per calendar year.')
          + (full ? ' Paid vacation is 40 hours after one year, 80 hours after two years and 120 hours after five years.' : ''),
        full && `Medical insurance is available after 90 days of full-time employment. ${co} contributes 50% of the single low option coverage. You may choose any plan, and the company contribution stays the same. Information and enrollment forms will be provided. You will also be eligible for the quarterly profit sharing program after 90 days of employment.`,
        'To accept this offer, please sign this letter online. Once it is signed, we will send you the authorization for your background check and a Paychex link for your onboarding documents. Your first day will include an orientation to our company culture and policies, and time to meet your colleagues.',
        'Please let us know if you have any questions. We look forward to welcoming you to the Pure Management team.',
      ].filter(Boolean),
      start: day(o.startDate, true), pay: said,
      by: (by && by.name) || o.approvedBy || '', title: (by && by.jobTitle) || '',
    };
  }

  const api = { ATS_KINDS: KINDS, ATS_ROUND_KEYS: ROUND_KEYS, atsKind, atsSecond, atsRounds, atsSeq, atsAt, atsReached, offerLetterText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.PD_HIRING_RULES = api;
})();
