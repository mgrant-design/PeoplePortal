/* api/retellwebhook/index.js — where Retell reports on Riley's welcome calls.

   POST /api/retellwebhook  (sent by Retell, signed with the Retell API key)
        Acts once per call, on the "call_analyzed" event, using what Riley saved during the
        call (collected_dynamic_variables, named in the call flow's record boxes):
          question / message → one email to HR with the caller's name, call-back number and
                               what they asked or said. Replies go to the address the caller
                               confirmed (reply_email / new_email), or the one on file.
          callback_at        → Riley calls the new hire again at that time (a planned
                               call), with the same details as this call.
          no one reached     voicemail, no answer, no response, or someone else picked up and
                               the hire was not available: Riley tries again, up to two more
                               times, at least three hours later and inside calling hours,
                               and never on or after the first day. Only while Call is Live.
          wrong number, or   the number is saved so Riley does not call it again
          asked to stop        (_shared/outbound.js blockNumber).
          every call       what was said is saved with the call, for the Messages page.
          the run          a call the onboarding run placed (metadata.runId) saves how it went
                           on the run's Welcome Call step: answered, voicemail or no answer.
        A call confirming an interview (metadata.interview) goes to _shared/interviewcalls.js instead.

        Every other event gets 204 and nothing else.

        Calls that connect an employee to someone (metadata.join) also report each transfer
        step, and so does the second agent that speaks to the other person first (its calls
        carry original_call_id). Those move the status the Outbox shows, and that agent's
        words join the thread. Its "cant_talk" function (no event, a function name) tells the
        first call that the person picked up and said not now.

        A question asked on the new hire forms that the facts there don't answer arrives as the function
        "send_question" and goes to HR by email (_shared/askriley.js).

   Public, like textsignup: Retell has no Google sign-in. Its signature is checked instead
   (_shared/retell.js), and emails leave through the checkpoint (_shared/outbound.js).

   Settings (Azure app settings):
     RETELL_API_KEY       checks Retell's signature and schedules the callback
     RETELL_FROM_NUMBER   the number Riley calls from
     RETELL_AGENT_ID      Riley's agent, for the callback
     RILEY_HR_EMAIL       where questions and messages go; unset, the HR mailbox */

const outbound = require('../_shared/outbound');
const retell = require('../_shared/retell');
const onboarding = require('../_shared/onboarding');
const interviewCalls = require('../_shared/interviewcalls');
const interviews = require('../_shared/interviews');
const riley = require('../_shared/askriley');
const { broadcast } = require('../_shared/push');

/* trying again when nobody was reached: how many calls in all, and how long to wait between */
const TRIES = 3, WAIT_MS = 3 * 60 * 60 * 1000;
const AGAIN = ['voicemail', 'no answer', 'no response', 'not available'];

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* where questions go: RILEY_HR_EMAIL, else the HR mailbox the portal writes from */
const hrAddress = () => (process.env.RILEY_HR_EMAIL || onboarding.HR_MAILBOX).trim();
function hrEmail(call, said, known) {
  const rows = [
    ['Called', `${known.first_name || ''} ${known.last_name || ''}`.trim()],
    ['Spoke with', said.caller_name],
    ['Call-back number', said.callback_number || known.phone_number || call.to_number],
    ['Question', said.question || said.question_or_message],
    ['Message', said.message],
    ['Reply to', said.new_email || said.reply_email || (String(said.reply_to || '').includes('@') ? said.reply_to : '')],
  ].filter(([, v]) => v);
  const html = `<p>Riley took this on a welcome call${call.start_timestamp ? ' on ' + esc(new Date(call.start_timestamp).toLocaleString('en-US', { timeZone: 'America/New_York' })) : ''}.</p>`
    + '<table cellpadding="4">' + rows.map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`).join('') + '</table>'
    + (call.recording_url ? `<p><a href="${esc(call.recording_url)}">Listen to the call</a></p>` : '');
  const who = rows[0] ? rows[0][1] : call.to_number;
  return { subject: `${said.question || said.question_or_message ? 'Question' : 'Message'} from Riley's call with ${who}`, html };
}

async function cantTalk(vars) {
  await outbound.callStep(vars.entry_id, 'cant', vars.original_call_id);
  await retell.api('PATCH', '/v2/update-live-call/' + encodeURIComponent(vars.original_call_id), { fields_to_override: { override_dynamic_variables: { cant_talk: 'yes' } } });
  return { ok: true };
}

/* the second agent's own call to the other person */
async function secondPerson(event, call, vars) {
  if (event === 'call_started') await outbound.callStep(vars.entry_id, 'answered', vars.original_call_id);
  if (event === 'call_analyzed' && vars.entry_id) await outbound.threadCall(vars.entry_id, call, 'Riley and ' + (vars.other_name || 'the other person'));
}

/* The employee may have asked to be rung again, or the other person may not have picked up.
   Either is saved on the question it was about (metadata.entryId), for the Outbox. */
async function joinEnded(call, said, known, kind, done) {
  const meta = call.metadata || {};
  const how = outbound.callHow(call);
  let again = null;
  if (said.again_at) {
    const at = Date.parse(said.again_at);
    if (Number.isFinite(at) && at > Date.now() - 10 * 60 * 1000) {
      again = await outbound.placeJoinCall({ kind, at, why: 'Call again, as asked', metadata: { entryId: meta.entryId },
        employee: { number: call.to_number, first: known.manager_first, name: known.manager_first },
        other: { number: known.other_number, name: known.other_name }, role: known.role, question: known.question });
    } else again = { placed: false, reason: `couldn't read a time from "${said.again_at}"` };
    done.again = again;
  }
  if (!meta.entryId) return;
  /* the call is over: if it never got as far as the other person, the Outbox stops waiting */
  await outbound.callStep(meta.entryId, said.outcome === 'declined' ? 'cant' : said.outcome === 'not_picked_up' ? 'noanswer' : 'ended', call.call_id);
  const note = {
    at: new Date(call.end_timestamp || Date.now()).toISOString(),
    notPickedUp: said.outcome === 'not_picked_up', cantTalk: said.outcome === 'declined', who: known.other_name || '',
    again: again && again.scheduled ? again.scheduled : '',
    failed: again && !again.scheduled && !again.placed ? again.reason : '',
    how,
  };
  try { done.note = !!(await outbound.threadCall(meta.entryId, call, 'Call back · ' + (known.manager_first || ''), note)); }
  catch (e) { done.note = { error: e.message }; }
}

module.exports = async function (context, req) {
  const raw = req.rawBody || JSON.stringify(req.body || {});
  if (!retell.signed(raw, req.headers['x-retell-signature'])) {
    context.res = { status: 401, body: '' };
    return;
  }
  const { event, call, name, args } = typeof req.body === 'object' && req.body ? req.body : JSON.parse(raw);
  const vars = (call && call.retell_llm_dynamic_variables) || {};
  if (name === 'send_question' && call) { context.res = { status: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(await riley.passOn(call, args).catch(e => { context.log.error('a new hire’s question was not sent', e); return { sent: false }; })) }; return; }
  if (name === 'cant_talk' && call) { context.res = { status: 200, body: await cantTalk(vars) }; return; }
  if (call && vars.original_call_id) {
    await secondPerson(event, call, vars);
    context.res = { status: 204, body: '' };
    return;
  }
  /* a screening call planned for later has begun: it joins the Messages page and the applicant */
  if (call && call.metadata && call.metadata.join && call.metadata.planned) {
    try {
      if (await outbound.joinRang(call) && call.metadata.join === 'screening') {
        await interviews.callRang(call);
        await outbound.callStep(call.metadata.entryId, 'you', call.call_id);
        broadcast(context, 'applicants-changed', { at: Date.now() });
      }
    } catch (e) { context.log.error('retellwebhook', 'planned call not saved', e); }
  }
  const TRANSFER = { transfer_started: 'calling', transfer_bridged: 'connected', transfer_cancelled: 'noanswer' };
  if (call && call.metadata && call.metadata.join && TRANSFER[event]) {
    await outbound.callStep(call.metadata.entryId, TRANSFER[event], call.call_id);
    context.res = { status: 204, body: '' };
    return;
  }
  if (call && call.metadata && call.metadata.join && event === 'transfer_ended') {
    await outbound.wantCallText(call.metadata.entryId, { to: call.to_number, start: call.start_timestamp || Date.now(), callId: call.call_id, first: vars.manager_first || '', other: vars.other_name || '',
      label: `${vars.manager_first || 'Employee'} and ${vars.other_name || 'the caller'}` });
    context.res = { status: 204, body: '' };
    return;
  }
  if (event !== 'call_analyzed' || !call) { context.res = { status: 204, body: '' }; return; }

  const said = call.collected_dynamic_variables || {};
  const known = call.retell_llm_dynamic_variables || {};
  const done = {};
  /* a call that connects an employee to someone: none of the new-hire follow-ups apply */
  const join = call.metadata && call.metadata.join;
  if (join) {
    if (!call.metadata.entryId) done.saved = await outbound.recordCall(call);
    await joinEnded(call, said, known, join, done);
    context.log('retellwebhook', call.call_id, JSON.stringify(done));
    context.res = { status: 200, headers: { 'Content-Type': 'application/json' }, body: done };
    return;
  }
  done.saved = await outbound.recordCall(call);
  const person = `${known.first_name || ''} ${known.last_name || ''}`.trim();

  /* a call confirming an interview: the manager is told what it came to, and none of the
     new-hire follow-ups apply */
  if (call.metadata && call.metadata.interview) {
    const end = outbound.callHow(call).toLowerCase();
    if (end === 'wrong number' || end === 'asked not to be called') done.blocked = await outbound.blockNumber(call.to_number, end, person);
    try { done.interview = await interviewCalls.finished(context, call); } catch (e) { done.interview = { error: e.message }; }
    context.log('retellwebhook', call.call_id, JSON.stringify(done));
    context.res = { status: 200, headers: { 'Content-Type': 'application/json' }, body: done };
    return;
  }

  if (said.question || said.question_or_message || said.message) {
    const to = hrAddress();
    const { subject, html } = hrEmail(call, said, known);
    done.email = await outbound.sendEmail({ to, subject, html, why: "A question or message from Riley's welcome call", fromName: 'Riley', replyTo: said.new_email || said.reply_email || (String(said.reply_to || '').includes('@') ? said.reply_to : '') || known.email });
  }

  if (said.callback_at) {
    const at = Date.parse(said.callback_at);
    if (Number.isFinite(at) && at > Date.now()) {
      try {
        await retell.callLater({ name: `Riley callback ${person}`.trim(), at, to: call.to_number, vars: known, metadata: call.metadata });
        done.callback = { scheduled: new Date(at).toISOString() };
      } catch (e) {
        done.callback = { error: e.message };
      }
    } else {
      done.callback = { error: `couldn't read a future time from "${said.callback_at}"` };
    }
    /* a callback Riley couldn't schedule goes to HR, so the request isn't lost */
    if (done.callback.error) {
      const who = `${known.first_name || ''} ${known.last_name || ''}`.trim() || call.to_number;
      done.callbackEmail = await outbound.sendEmail({ why: "A callback Riley couldn't schedule",
        to: hrAddress(), fromName: 'Riley',
        subject: `Call ${who} back: Riley couldn't schedule it`,
        html: `<p>${esc(who)} asked Riley to call back ${esc([said.callback_time, said.callback_date].filter(Boolean).join(' on ') || said.callback_at)}, at ${esc(call.to_number)}. Riley couldn't schedule it, so someone needs to.</p>`,
      });
    }
  }

  const how = outbound.callHow(call).toLowerCase();

  /* a number Riley must not ring again */
  if (how === 'wrong number' || how === 'asked not to be called') {
    done.blocked = await outbound.blockNumber(call.to_number, how, person);
  }

  /* nobody reached: try again later, a limited number of times */
  if (!said.callback_at && AGAIN.includes(how) && call.direction !== 'inbound') {
    const tries = Number((call.metadata || {}).attempt) || 1;
    const firstDay = retell.firstDayAt(known.start_iso, known.arrival_time);
    const at = tries < TRIES ? retell.callingTime(Date.now() + WAIT_MS, firstDay) : null;
    if (tries >= TRIES) done.again = { stopped: `tried ${tries} times` };
    else if (at === null) done.again = { stopped: 'no calling hours left before their first day' };
    else if ((await outbound.currentMode('call').catch(() => 'unknown')) !== 'live') done.again = { stopped: 'Call is on Test' };
    else {
      try {
        await retell.callLater({ name: `Riley try ${tries + 1}: ${person || call.to_number}`, at, to: call.to_number, vars: known, metadata: { ...(call.metadata || {}), attempt: tries + 1 } });
        done.again = { scheduled: new Date(at).toISOString(), attempt: tries + 1 };
      } catch (e) { done.again = { error: e.message }; }
    }
  }

  const runId = call.metadata && call.metadata.runId;
  if (runId) {
    try {
      await onboarding.callResult(runId, { how, at: new Date(call.end_timestamp || Date.now()).toISOString(), callId: call.call_id });
      await onboarding.refreshCard(context, runId);
      done.run = how;
    } catch (e) { done.run = { error: e.message }; }
  }

  context.log('retellwebhook', call.call_id, JSON.stringify(done));
  context.res = { status: 200, headers: { 'Content-Type': 'application/json' }, body: done };
};
