/* api/retellwebhook/index.js — where Retell reports on Riley's welcome calls.

   POST /api/retellwebhook  (sent by Retell, signed with the Retell API key)
        Acts once per call, on the "call_analyzed" event, using what Riley saved during the
        call (collected_dynamic_variables, named in the call flow's record boxes):
          question / message → one email to HR with the caller's name, call-back number and
                               what they asked or said. Replies go to the address the caller
                               confirmed (reply_email / new_email), or the one on file.
          callback_at        → Riley calls the new hire again at that time (a scheduled
                               Retell batch call), with the same details as this call.
          every call       what was said is saved with the call, for the Messages page.
          the run          a call the onboarding run placed (metadata.runId) saves how it went
                           on the run's Welcome Call step: answered, voicemail or no answer.
        Every other event gets 204 and nothing else.

   Public, like textsignup: Retell has no Google sign-in. Its signature is checked instead
   (_shared/retell.js), and emails leave through the checkpoint (_shared/outbound.js).

   Settings (Azure app settings):
     RETELL_API_KEY       checks Retell's signature and schedules the callback
     RETELL_FROM_NUMBER   the number Riley calls from
     RETELL_AGENT_ID      Riley's agent, for the callback
     RILEY_HR_EMAIL       where questions and messages go; until it's set, no email is sent */

const outbound = require('../_shared/outbound');
const retell = require('../_shared/retell');
const onboarding = require('../_shared/onboarding');

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function hrEmail(call, said, known) {
  const rows = [
    ['Called', `${known.first_name || ''} ${known.last_name || ''}`.trim()],
    ['Spoke with', said.caller_name],
    ['Call-back number', said.callback_number || known.phone_number || call.to_number],
    ['Question', said.question],
    ['Message', said.message],
    ['Reply to', said.new_email || said.reply_email],
  ].filter(([, v]) => v);
  const html = `<p>Riley took this on a welcome call${call.start_timestamp ? ' on ' + esc(new Date(call.start_timestamp).toLocaleString('en-US', { timeZone: 'America/New_York' })) : ''}.</p>`
    + '<table cellpadding="4">' + rows.map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`).join('') + '</table>'
    + (call.recording_url ? `<p><a href="${esc(call.recording_url)}">Listen to the call</a></p>` : '');
  const who = rows[0] ? rows[0][1] : call.to_number;
  return { subject: `${said.question ? 'Question' : 'Message'} from Riley's call with ${who}`, html };
}

module.exports = async function (context, req) {
  const raw = req.rawBody || JSON.stringify(req.body || {});
  if (!retell.signed(raw, req.headers['x-retell-signature'])) {
    context.res = { status: 401, body: '' };
    return;
  }
  const { event, call } = typeof req.body === 'object' && req.body ? req.body : JSON.parse(raw);
  if (event !== 'call_analyzed' || !call) { context.res = { status: 204, body: '' }; return; }

  const said = call.collected_dynamic_variables || {};
  const known = call.retell_llm_dynamic_variables || {};
  const done = {};
  done.saved = await outbound.recordCall(call);

  if (said.question || said.message) {
    const to = (process.env.RILEY_HR_EMAIL || '').trim();
    const { subject, html } = hrEmail(call, said, known);
    done.email = await outbound.sendEmail({ to, subject, html, why: "A question or message from Riley's welcome call", fromName: 'Riley', replyTo: said.new_email || said.reply_email || known.email });
  }

  if (said.callback_at) {
    const at = Date.parse(said.callback_at);
    if (Number.isFinite(at) && at > Date.now()) {
      try {
        await retell.api('POST', '/create-batch-call', {
          name: `Riley callback ${known.first_name || ''} ${known.last_name || ''}`.trim(),
          from_number: process.env.RETELL_FROM_NUMBER,
          trigger_timestamp: at,
          tasks: [{ to_number: call.to_number, override_agent_id: process.env.RETELL_AGENT_ID, retell_llm_dynamic_variables: known, metadata: call.metadata }],
        });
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
        to: (process.env.RILEY_HR_EMAIL || '').trim(), fromName: 'Riley',
        subject: `Call ${who} back: Riley couldn't schedule it`,
        html: `<p>${esc(who)} asked Riley to call back ${esc([said.callback_time, said.callback_date].filter(Boolean).join(' on ') || said.callback_at)}, at ${esc(call.to_number)}. Riley couldn't schedule it, so someone needs to.</p>`,
      });
    }
  }

  const runId = call.metadata && call.metadata.runId;
  if (runId) {
    const a = call.call_analysis || {};
    const how = a.in_voicemail ? 'voicemail' : /^dial_|no_answer|busy/.test(call.disconnection_reason || '') ? 'no answer' : 'answered';
    try {
      await onboarding.callResult(runId, { how, at: new Date(call.end_timestamp || Date.now()).toISOString(), callId: call.call_id });
      await onboarding.refreshCard(context, runId);
      done.run = how;
    } catch (e) { done.run = { error: e.message }; }
  }

  context.log('retellwebhook', call.call_id, JSON.stringify(done));
  context.res = { status: 200, headers: { 'Content-Type': 'application/json' }, body: done };
};
