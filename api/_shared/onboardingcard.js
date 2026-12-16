/* api/_shared/onboardingcard.js — the Google Chat card for one hire's onboarding, built
   from the mockup board "Google Chat recap card". Posted through outbound.postCard, which
   deletes the hire's previous card, so the space only ever holds the newest one.

   build(run, { base }) → { message (the Chat API body), summary (plain text, for the Outbox) }

   run: {
     id, name, role, office, manager, start ('2027-01-05'),
     steps: [{ key, label, state: 'done' | 'waiting' | 'error', text }]
   }
   A step's text is what shows under its name: "Signed Tue, Dec 15 · 2:14 PM",
   "Waiting on IT/HR", or an error label such as "license · no registry connected".
   Steps are shown top to bottom in the order given. A step in an error state never counts
   as done.

   Open in People Portal goes to the first step that isn't done: base + /onboarding/<run>/<step>. */

const TZ = 'America/New_York';
const BLUE = '#1f6594';
const RED = '#9c2e1a';
const ICON = { done: 'check_circle', waiting: 'pending', error: 'error' };

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* "Mon, Jan 5" from '2027-01-05' */
function day(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return '';
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}
/* "Tue, Dec 15 · 2:14 PM" from a timestamp, in the offices' time zone */
function when(ts) {
  const d = new Date(ts);
  if (isNaN(d)) return '';
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: TZ }) + ' · ' +
    d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
}

function build(run, { base = '' } = {}) {
  const steps = (run.steps || []).filter(s => s && s.label);
  const done = steps.filter(s => s.state === 'done').length;
  const current = steps.find(s => s.state !== 'done');
  const link = String(base).replace(/\/+$/, '') + '/onboarding/' + encodeURIComponent(run.id) + (current ? '/' + encodeURIComponent(current.key) : '');

  const stepRow = (s) => {
    const isCurrent = s === current;
    const color = s.state === 'error' ? RED : isCurrent ? BLUE : '';
    const name = `<b>${esc(s.label)}</b>`;
    return { decoratedText: {
      startIcon: { materialIcon: { name: ICON[s.state] || ICON.waiting } },
      text: color ? `<font color="${color}">${name}</font>` : name,
      ...(s.text ? { bottomLabel: String(s.text) } : {}),
    } };
  };
  const fact = (label, value) => ({ widgets: [{ decoratedText: { topLabel: label, text: `<b>${esc(value || '—')}</b>` } }] });

  const card = {
    header: { title: String(run.name || ''), subtitle: [run.role, run.office].filter(Boolean).join(' · ') },
    sections: [
      { widgets: [{ columns: { columnItems: [fact('Manager', run.manager), fact('Starts', day(run.start))] } }] },
      { header: `Progress · ${done} of ${steps.length} Done`, widgets: steps.map(stepRow) },
      { widgets: [{ buttonList: { buttons: [{ text: 'Open in People Portal', onClick: { openLink: { url: link } } }] } }] },
    ],
  };

  const summary = [
    `${run.name} · ${[run.role, run.office].filter(Boolean).join(' · ')}`,
    `Manager ${run.manager || '—'} · Starts ${day(run.start) || '—'}`,
    `${done} of ${steps.length} Done`,
    ...steps.map(s => `${s.state === 'done' ? '✓' : s.state === 'error' ? '×' : '…'} ${s.label}${s.text ? ' · ' + s.text : ''}`),
    link,
  ].join('\n');

  return { message: { cardsV2: [{ cardId: 'onboarding-' + run.id, card }] }, summary };
}

module.exports = { build, day, when };
