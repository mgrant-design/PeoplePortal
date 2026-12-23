/* offersign.js — the page an offer email opens, where the applicant signs or declines. Plain JS
   (no React/Babel) on purpose: they have no Google account and no app session, so it must not
   need sign-in or the rest of the app. */
(function () {
  const params = new URLSearchParams(location.search);
  const id = params.get('id') || '', token = params.get('token') || '';
  const card = document.getElementById('card'), $ = (x) => document.getElementById(x);
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  async function api(method, body) {
    const res = await fetch('/api/offersign' + (method === 'GET' ? ('?id=' + encodeURIComponent(id) + '&token=' + encodeURIComponent(token)) : ''), {
      method, headers: { 'Content-Type': 'application/json' }, body: method === 'POST' ? JSON.stringify({ id, token, ...body }) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }

  /* a finger or mouse drawing box; image() gives a PNG, or undefined when nothing was drawn */
  function drawingPad(canvas) {
    const ctx = canvas.getContext('2d');
    let last = null, inked = false;
    const at = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * canvas.width / r.width, (e.clientY - r.top) * canvas.height / r.height]; };
    canvas.onpointerdown = (e) => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); last = at(e); };
    canvas.onpointermove = (e) => {
      if (!last) return;
      const p = at(e);
      ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.strokeStyle = '#141a22';
      ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...p); ctx.stroke();
      last = p; inked = true;
    };
    canvas.onpointerup = canvas.onpointercancel = () => { last = null; };
    return { clear() { ctx.clearRect(0, 0, canvas.width, canvas.height); inked = false; }, image() { return inked ? canvas.toDataURL('image/png') : undefined; } };
  }

  const head = (title) => '<header><div class="of-mark"><b><svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M8 2.2c-2.2 0-3.7 1.7-3.7 4 0 1.4.4 2.6.6 4 .3 1.9.2 4 .9 6.2.3 1 .8 1.9 1.6 1.9 1 0 1.1-1.2 1.3-2.4.2-1.1.4-2.3 1.3-2.3s1.1 1.2 1.3 2.3c.2 1.2.3 2.4 1.3 2.4.8 0 1.3-.9 1.6-1.9.7-2.2.6-4.3.9-6.2.2-1.4.6-2.6.6-4 0-2.3-1.5-4-3.7-4-1 0-1.8.4-2 .4s-1-.4-2-.4Z"/></svg></b>PURE DENTAL</div><h1>' + esc(title) + '</h1></header>';
  const done = (title, text) => { card.innerHTML = head(title) + '<div class="of-done">' + esc(text) + '</div>'; };

  function offer({ offer: o, declineReasons }) {
    const rows = [['Position', o.role], ['Office', o.office], ['Employment Type', o.employmentType], ['Start Date', o.start], ['Pay', o.pay]].filter(r => r[1]);
    card.innerHTML = head('Sign Your Offer')
      + '<article class="of-sum"><dl>' + rows.map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + esc(v) + '</dd></div>').join('') + '</dl>'
      + (o.attachments || []).map(f => '<p class="of-more"><a href="' + esc(f.url) + '" target="_blank" rel="noopener">' + esc(f.name) + '</a></p>').join('') + '</article>'
      + '<footer>'
      + '<div class="of-pane" id="sign"><p>I accept the position described in my offer letter dated ' + esc(o.letterDate) + '.</p>'
      + '<label>Full Legal Name<input id="name" autocomplete="name" /></label>'
      + (o.provider ? '<label>NPI Number <em>(optional)</em><input id="npi" inputmode="numeric" maxlength="12" /><small><a href="https://npiregistry.cms.hhs.gov/search" target="_blank" rel="noopener">Look Up Your NPI</a></small></label>' : '')
      + '<details class="of-hand"><summary><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 3 5 5-5 5" /></svg>Sign by Hand</summary><canvas id="pad" width="1120" height="240" aria-label="Signature"></canvas><button type="button" class="of-clear" id="clear">Clear</button></details></div>'
      + '<div class="of-pane" id="decline" hidden><label>Reason<select id="why"><option value="">—</option>' + (declineReasons || []).map(r => '<option>' + esc(r) + '</option>').join('') + '</select></label>'
      + '<label>Notes <em id="opt">(optional)</em><textarea id="note" rows="2" maxlength="600"></textarea></label></div>'
      + '<div class="of-err" id="err" role="alert"></div>'
      + '<div class="of-act"><button type="button" class="gh" id="other">Decline</button><button type="button" id="go">Sign</button></div></footer>';

    const pad = drawingPad($('pad')), say = (t) => { $('err').textContent = t; };
    let signing = true, busy = false;
    $('clear').onclick = pad.clear;
    card.oninput = () => say('');
    $('why').onchange = () => { $('opt').hidden = $('why').value === 'Other'; };
    $('other').onclick = () => {
      if (busy) return;
      signing = !signing; say('');
      $('sign').hidden = !signing; $('decline').hidden = signing;
      $('other').textContent = signing ? 'Decline' : 'Back'; $('go').textContent = signing ? 'Sign' : 'Decline';
    };
    $('go').onclick = async () => {
      if (busy) return;
      const name = $('name').value.trim(), why = $('why').value, note = $('note').value.trim(), npi = $('npi') ? $('npi').value.trim() : '';
      if (signing && !name) return say('Type your full legal name');
      if (!signing && !why) return say('Choose a reason');
      if (!signing && why === 'Other' && !note) return say('Add a note');
      busy = true; say('');
      try {
        await api('POST', signing ? { decision: 'signed', signature: name, signatureImage: pad.image(), ...(npi ? { npi } : {}) } : { decision: 'declined', declineReason: why, declineNote: note });
        if (signing) done('Welcome to the team, ' + o.first + '.', 'Your offer is signed. Details about your first day come in a separate email.');
        else done('Offer Declined', 'Thank you for letting us know.');
      } catch (e) { busy = false; say(e.message); }
    };
  }

  api('GET').then(offer).catch(e => done('Your Offer', e.message));
})();
