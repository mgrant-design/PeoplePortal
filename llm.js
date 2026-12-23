/* llm.js — generic LLM transport wrapper for the People Portal.
   ONE entry point the whole app calls: window.PD_LLM.complete({ system, messages }).
   Riley, Harper, and anything else share this. It POSTs to the portal's own endpoint
   (/api/ai), so the API key never ships to the browser. index.html may set
   window.PD_AI = { endpoint, model, maxTokens } BEFORE this script.

   Server endpoint contract (what the Azure Function must accept/return)
   --------------------------------------------------------------------
   REQUEST  POST <endpoint>  Content-Type: application/json
       { "system": "<string>", "messages": [ { "role":"user|assistant", "content":"…" } ],
         "model": "<string|null>", "max_tokens": <int> }
   RESPONSE 200  application/json — any ONE of these shapes is accepted:
       { "text": "…" }                                  ← simplest, recommended
       { "completion": "…" }
       { "content": [ { "type":"text", "text":"…" } ] }  ← the service's own shape
   The function should attach the API key server-side, call the AI service, and return text.
   It should also enforce auth/domain-lock just like /api/roster. */

window.PD_LLM = (function () {
  'use strict';

  var cfg = Object.assign({
    endpoint: '/api/ai',
    model: null,          // null → let the host/server pick its default
    maxTokens: 1024
  }, window.PD_AI || {});

  // The service requires the first message to be a user turn — drop any leading
  // assistant turns (e.g. Riley's opening greeting) before sending.
  function normalize(messages) {
    var m = (messages || []).filter(function (x) { return x && x.content; });
    while (m.length && m[0].role === 'assistant') m.shift();
    return m;
  }

  async function viaServer(opts) {
    var data = await window.pdApi(cfg.endpoint, {
      method: 'POST',
      body: {
        system: opts.system || '',
        messages: normalize(opts.messages),
        model: opts.model || cfg.model,
        max_tokens: opts.maxTokens || cfg.maxTokens
      }
    });
    return data.text || data.completion ||
      (data.content && data.content[0] && data.content[0].text) || '';
  }

  /* complete(opts) → Promise<string>
     opts: { system?, messages: [{role,content}], model?, maxTokens? }
     A bare string is also accepted as a single user message. */
  async function complete(opts) {
    if (typeof opts === 'string') opts = { messages: [{ role: 'user', content: opts }] };
    return viaServer(opts);
  }

  return { complete: complete, config: cfg };
})();
