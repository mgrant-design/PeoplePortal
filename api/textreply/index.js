/* api/textreply/index.js — where the text service reports a text someone sent to the
   portal's number.

   POST /api/textreply  (sent by the text service for each incoming text)
        The text's id (MessageSid) is handed to the checkpoint (_shared/outbound.js), which
        reads the text from the text service and saves it for the Messages page. Nothing in
        the request itself is trusted. The answer is always an empty reply, so the sender
        gets nothing back.

   Public, like retellwebhook: the text service has no Google sign-in. */

const outbound = require('../_shared/outbound');

module.exports = async function (context, req) {
  let sid = '';
  try {
    const b = req.body;
    sid = (b && typeof b === 'object' ? b.MessageSid : new URLSearchParams(String(req.rawBody || b || '')).get('MessageSid')) || '';
  } catch (e) { /* no id */ }
  const saved = sid ? await outbound.recordReply(sid) : false;
  context.log('textreply', sid ? 'saved ' + saved : 'no id');
  context.res = { status: 200, headers: { 'Content-Type': 'text/xml' }, body: '<?xml version="1.0" encoding="UTF-8"?><Response></Response>' };
};
