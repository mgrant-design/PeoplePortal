/* api/_shared/calltext.js — what two people said after Riley connected them.

   Retell stops listening once Riley leaves, but the call stays on Riley's Twilio trunk, which
   records it. Twilio Voice Intelligence turns the recording into text.

   collect(job) → where one call has got to. job: { to, start, sid? }
     { done: false, job }   the recording or its text is not ready: keep the job and ask again
     { done: true, turns }  [{ who: 'riley'|'them', text }] said after Riley connected them,
                            'riley' being the employee's side
   Called when the Outbox is read (api/outbox), so nothing runs on a timer. */

const SERVICE = 'people-portal-calls';

function login() {
  const e = process.env;
  const sid = e.TWILIO_ACCOUNT_SID || '';
  const who = e.TWILIO_API_KEY_SID && e.TWILIO_API_KEY_SECRET ? `${e.TWILIO_API_KEY_SID}:${e.TWILIO_API_KEY_SECRET}` : `${sid}:${e.TWILIO_AUTH_TOKEN || ''}`;
  return { sid, auth: 'Basic ' + Buffer.from(who).toString('base64') };
}
async function twilio(url, form) {
  const r = await fetch(url, { method: form ? 'POST' : 'GET',
    headers: { Authorization: login().auth, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined });
  const text = await r.text();
  if (!r.ok) throw new Error(`Twilio ${r.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

async function service() {
  const list = await twilio('https://intelligence.twilio.com/v2/Services?PageSize=50');
  const found = (list.services || []).find(s => s.unique_name === SERVICE);
  return (found || await twilio('https://intelligence.twilio.com/v2/Services', { UniqueName: SERVICE, LanguageCode: 'en-US' })).sid;
}

/* the recording of the employee's side of the call: the call Riley placed to their number
   closest to when Retell says it started */
async function recordingSid(job) {
  const api = `https://api.twilio.com/2010-04-01/Accounts/${login().sid}`;
  const calls = (await twilio(`${api}/Calls.json?To=${encodeURIComponent(job.to)}&From=${encodeURIComponent(process.env.RETELL_FROM_NUMBER.trim())}&PageSize=10`)).calls || [];
  const gap = (c) => Math.abs(Date.parse(c.start_time) - job.start);
  const call = calls.filter(c => gap(c) < 2 * 60 * 1000).sort((a, b) => gap(a) - gap(b))[0];
  if (!call) return null;
  const rec = ((await twilio(`${api}/Calls/${call.sid}/Recordings.json`)).recordings || [])[0];
  return rec && rec.status === 'completed' ? rec.sid : null;
}

/* Twilio's sentences → turns after Riley's "Calling them now". Which channel is the employee:
   the one without Riley's own words. */
function turnsAfterConnect(sentences) {
  const all = sentences.slice().sort((a, b) => Number(a.start_time) - Number(b.start_time));
  const rileys = all.find(s => /people portal|calling them now/i.test(s.transcript));
  let from = 0;
  all.forEach((s, i) => { if (/calling them now/i.test(s.transcript)) from = i + 1; });
  return all.slice(from).filter(s => String(s.transcript || '').trim())
    .map(s => ({ who: rileys && s.media_channel === rileys.media_channel ? 'them' : 'riley', text: String(s.transcript).trim() }));
}

async function collect(job) {
  if (!job.sid) {
    const rec = await recordingSid(job);
    if (!rec) return { done: false, job };
    const t = await twilio('https://intelligence.twilio.com/v2/Transcripts', { ServiceSid: await service(), Channel: JSON.stringify({ media_properties: { source_sid: rec } }) });
    return { done: false, job: { ...job, sid: t.sid } };
  }
  const t = await twilio('https://intelligence.twilio.com/v2/Transcripts/' + job.sid);
  if (t.status === 'failed' || t.status === 'error') return { done: true, turns: [] };
  if (t.status !== 'completed') return { done: false, job };
  const s = await twilio(`https://intelligence.twilio.com/v2/Transcripts/${job.sid}/Sentences?PageSize=500`);
  return { done: true, turns: turnsAfterConnect(s.sentences || []) };
}

module.exports = { collect, turnsAfterConnect };
