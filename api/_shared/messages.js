/* api/_shared/messages.js — a saved message as a screen shows it, for the Messages page
   (api/outbox) and for one applicant's messages (api/applicants). `folks` ({ key, name, to }) is
   who it stands under in the list and where it went for them; a Google Chat space's posts have
   none and stand under the space.

   Deleting in the Outbox hides a message and keeps it: the saved entry gets a line in `deleted`
     { who, at, by, byName, replies, parts }
   where `who` is the person it was deleted under ('' when it was for one person or a space), and
   `replies` and `parts` count what had come in by then. Something new from that person brings the
   message back. One answer to a text is deleted on its own (`deleted` on the reply). */
const outbound = require('./outbound');
const texts = require('./texts');
const { withoutAmounts } = require('./hiring-rules');

const LONG = 4000;                 // a body longer than this is read on its own, by id
const lower = (v) => String(v || '').trim().toLowerCase();
const nameOf = (e) => `${e.first || ''} ${e.last || ''}`.trim() || e.name || e.workEmail || '';

/* how to find an employee: by address, by phone, by name */
function lookup(employees) {
  const byEmail = {}, byPhone = {}, byName = {};
  (employees || []).forEach(e => {
    [e.workEmail, e.personalEmail].forEach(a => { if (lower(a)) byEmail[lower(a)] = e; });
    const p = outbound.normPhone(texts.mobileOf(e)); if (p) byPhone[p] = e;
    if (nameOf(e)) byName[lower(nameOf(e))] = e;
  });
  return { byEmail, byPhone, byName };
}
/* The people a message went to. One saved before messages named their people is read from who
   it was addressed to. */
function peopleOf(entry) {
  if (entry.people) return { people: entry.people, space: entry.space || '' };
  let space = entry.space || ''; const people = [];
  (entry.intended || []).forEach(t => {
    const sp = /^(.+) space\b/.exec(t), m = /^(.*?) \((.+)\)$/.exec(t);
    if (entry.channel === 'chat') { if (sp) space = sp[1]; return; }
    if (/^cc /.test(t)) return;
    const addr = m ? m[2] : t;
    people.push({ name: m ? m[1] : '', email: /@/.test(addr) ? lower(addr) : '', phone: /@/.test(addr) ? '' : outbound.normPhone(addr) || '' });
  });
  return { people, space };
}
/* Who a saved message was for: the names to show, and the staff it belongs to in the picker. */
function forWhom(entry, employees) {
  const { byEmail, byPhone, byName } = lookup(employees);
  const names = [], keys = [], folks = [];
  const { people, space } = peopleOf(entry);
  people.forEach(p => {
    const e = byEmail[lower(p.email)] || byPhone[p.phone] || byName[lower(p.name)];
    names.push(p.name || (e ? nameOf(e) : '') || p.email || p.phone || '');
    if (e && e.workEmail) keys.push(lower(e.workEmail));
    // one row per person on the Messages page, whichever address or number a message used
    const key = (e && lower(e.workEmail)) || lower(p.email) || p.phone || lower(p.name);
    if (key && !folks.some(f => f.key === key)) folks.push({ key, name: (e ? nameOf(e) : p.name) || p.email || p.phone, to: (/^(text|call)$/.test(entry.channel) ? p.phone : p.email) || p.email || p.phone || '', ...(e ? { staff: true, office: e.location || '' } : {}) });
  });
  const shown = names.filter(Boolean);
  /* a screening call rings the manager and is about the applicant: it stands under the applicant */
  const about = entry.applicantId && entry.channel === 'call' && /^Screening call/.test(entry.why || '') && entry.info && (entry.info.email || entry.info.name) ? entry.info : null;
  if (about) folks.splice(0, folks.length, { key: lower(about.email) || lower(about.name), name: about.name || about.email, to: about.number || '' });
  return { who: shown.length > 1 ? `${shown.length} people` : shown[0] || space || (entry.intended || [])[0] || '', space, folks: space ? [] : folks, keys: [...new Set(keys)] };
}

/* An applicant's signing and sign-up links and a new hire's starting password are theirs alone,
   so nobody reads them here. Pay in an offer is for those with pay rights. */
const OWN_LINK = /https?:\/\/[^\s"'<>]*[?&;](?:t|token)=[^\s"'<>]*/g;
const withoutOwnLinks = (body) => String(body || '').replace(/ href="([^"]*)"/g, (all, url) => (url.match(OWN_LINK) ? '' : all)).replace(OWN_LINK, '');
const readable = (entry, seesPay) => {
  const body = withoutOwnLinks(outbound.withoutPassword(entry.body));
  return !seesPay && /^Offer sent/.test(entry.why || '') ? withoutAmounts(body) : body;
};

/* What someone who does not see everyone may read → fn(entry): the entry, the entry with only
   their own people on it, or null. `team` is their employees, `applicants` the ones they work with. */
function onlyFor({ team, applicants, employees }) {
  const ids = new Set(team.map(e => e.id)), { byEmail, byPhone, byName } = lookup(employees);
  return (entry) => {
    if (applicants.some(rec => isAbout(entry, rec))) return entry;
    const { people } = peopleOf(entry);
    const kept = people.filter(p => { const e = p.email || p.phone ? byEmail[lower(p.email)] || byPhone[p.phone] : byName[lower(p.name)]; return e && ids.has(e.id); });
    if (!kept.length) return null;
    if (kept.length === people.length) return entry;
    const phones = kept.map(p => p.phone).filter(Boolean);
    return { ...entry, people: kept, intended: kept.map(p => p.name ? `${p.name} (${p.email || p.phone})` : p.email || p.phone), sentTo: [], replies: (entry.replies || []).filter(r => phones.includes(r.from)) };
  };
}

/* ---- deleted messages ---- */
const parts = (entry) => (entry.turns || []).filter(t => t.who === 'mark').length;
/* the saved line for a message deleted under `who`, as it stands now */
const deletion = (entry, who, by) => ({ who, ...by, replies: (entry.replies || []).length, parts: parts(entry) });
/* is it hidden from the list for this person? `list`: every saved message, to see whether an
   email it is in one conversation with has come in since */
function hiddenFor(entry, key, list) {
  const mine = (e) => (e.deleted || []).filter(d => !d.who || d.who === key).pop(), d = mine(entry);
  if (!d) return false;
  if (entry.channel === 'email') return !(entry.threadId && (list || []).some(e => e.threadId === entry.threadId && e.direction === 'inbound' && !mine(e)));
  return !(entry.replies || []).slice(d.replies).some(r => !r.deleted) && parts(entry) <= d.parts;
}

/* → what a screen shows, or null when all of it is deleted */
function shape(entry, employees, { full, seesPay, list } = {}) {
  const { who, keys, space, folks: all } = forWhom(entry, employees);
  const replies = (entry.replies || []).filter(r => !r.deleted).map(r => {
    const f = forWhom({ ...entry, people: [(entry.people || []).find(p => p.phone && p.phone === r.from) || { phone: r.from }] }, employees);
    const key = all.length === 1 ? all[0].key : (f.folks[0] || {}).key;
    return { id: r.sid || '', at: r.at, text: r.text, who: f.who, key: all.some(x => x.key === key) ? key : '' };
  });
  /* `gone`: the message is deleted for them, and an answer of theirs is still there */
  const folks = all.map(f => !hiddenFor(entry, f.key, list) ? f : replies.some(r => !r.key || r.key === f.key) ? { ...f, gone: true } : null).filter(Boolean);
  if (all.length ? !folks.length : hiddenFor(entry, '', list)) return null;
  const body = readable(entry, seesPay);
  const long = !full && body.length > LONG;
  return {
    id: entry.id, thread: entry.threadId || '', at: entry.at, channel: entry.channel, ...(entry.applicantId ? { applicant: true } : {}), live: entry.mode === 'live', who, keys, folks, ...(entry.todo ? { todo: true } : {}),
    names: (entry.people || []).map(p => p.name).filter(Boolean), to: (entry.intended || []),
    space, subject: entry.subject || '', outcome: entry.outcome || '', reason: entry.reason || '', sentTo: entry.sentTo || [],
    body: long ? '' : body, long,
    direction: entry.direction || '', number: entry.number || '', how: entry.how || '', seconds: entry.seconds || 0,
    turns: entry.turns || null, info: entry.info || null, replies,
  };
}

/* What was sent to an applicant about their application, and nothing else: once hired, the
   same address also gets mail that is only theirs. */
const APPLICANT_WHY = ['Screening email', 'Interview email', 'Offer sent to the candidate', 'New applicant asked about texts'];
function isAbout(entry, rec) {
  if (entry.applicantId) return entry.applicantId === rec.id;
  if (rec.screening && rec.screening.entryId === entry.id) return entry.channel === 'call' && /^Screening call/.test(entry.why || '');
  if (!APPLICANT_WHY.includes(entry.why)) return false;
  const mail = lower(rec.email), phones = [rec.phone, (rec.textAsk || {}).phone].map(outbound.normPhone).filter(Boolean);
  return (entry.people || []).some(p => (mail && lower(p.email) === mail) || (p.phone && phones.includes(p.phone)));
}
/* one applicant's messages, newest first, in full */
async function forApplicant(rec, { seesPay } = {}) {
  await outbound.collectReplies();
  const list = await outbound.listOutbox(), name = rec.name || rec.email || '';
  return list.filter(e => isAbout(e, rec)).sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))
    .map(e => shape(e, [], { full: true, seesPay, list })).filter(Boolean)
    .map(m => { const f = m.folks[0] || {}; return { ...m, who: name, folks: [{ key: 'them', name, to: f.to || '', ...(f.gone ? { gone: true } : {}) }], replies: m.replies.map(r => ({ ...r, key: 'them' })), info: null }; });
}

module.exports = { shape, forApplicant, onlyFor, forWhom, deletion };
