/* api/_shared/onboardingcard.js — the Google Chat card for one hire's onboarding, built
   from the mockup board "Google Chat recap card". Posted through outbound.postCard, which
   deletes the hire's previous card, so the space only ever holds the newest one.

   build(run, { base }) → { message (the Chat API body), summary (plain text, for the Outbox) }

   run: {
     id, name, role, office, manager, start ('2027-01-05'),
     steps: [{ key, label, state: 'done' | 'waiting' | 'error', text }]
   }
   A step's text is what shows on the right of its line: "Signed Tue, Dec 15 · 2:14 PM",
   "Waiting on IT/HR", or an error label such as "license · no registry connected".
   Steps are shown top to bottom in the order given. A step in an error state never counts
   as done.

   The card, top to bottom: the striped strip; the name, with role and office under it;
   Manager and Starts side by side; "Progress · 4 of 5 Done" with its bar; one line per
   step, its name on the left and its text on the right; the Open in People Portal button.
   Every word is text, so Chat search finds it. The strip, the bar and the step icons are
   fixed pictures in /chat-card/ with nobody's information in them; Chat loads them from
   `base` without signing in.

   Open in People Portal goes to the first step waiting on a person, else the first that
   isn't done: base + /onboarding/<run>/<step>. */

const TZ = 'America/New_York';
const BLUE = '#1f6594';
const RED = '#9c2e1a';
const GRAY = '#444746';
const ICON = { done: 'check.png', waiting: 'ring.png', error: 'error.png' };
const BUTTON = { red: 46 / 255, green: 123 / 255, blue: 176 / 255, alpha: 1 };   // #2e7bb0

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

function build(run, { base = 'https://peopleportal.puredental.com' } = {}) {
  const root = String(base).replace(/\/+$/, '');
  const pic = (f) => `${root}/chat-card/${f}`;
  const steps = (run.steps || []).filter(s => s && s.label);
  const done = steps.filter(s => s.state === 'done').length;
  // the step the card points at: the first one waiting on a person, else the first not done
  const current = steps.find(s => s.state === 'waiting') || steps.find(s => s.state !== 'done');
  const link = root + '/onboarding/' + encodeURIComponent(run.id) + (current ? '/' + encodeURIComponent(current.key) : '');
  const pct = steps.length ? Math.round(done / steps.length * 20) * 5 : 0;

  const stepRow = (s) => {
    const color = s.state === 'error' ? RED : s === current ? BLUE : '';
    const name = `<b>${esc(s.label)}</b>`;
    return { columns: { columnItems: [
      { horizontalSizeStyle: 'FILL_AVAILABLE_SPACE', horizontalAlignment: 'START', verticalAlignment: 'CENTER', widgets: [{ decoratedText: {
        startIcon: { iconUrl: pic(ICON[s.state] || ICON.waiting), altText: s.state === 'done' ? 'Done' : s.state === 'error' ? 'Error' : 'Waiting' },
        text: color ? `<font color="${color}">${name}</font>` : name,
      } }] },
      { horizontalSizeStyle: 'FILL_MINIMUM_SPACE', horizontalAlignment: 'END', verticalAlignment: 'CENTER', widgets: [{ textParagraph: {
        text: `<font color="${color || GRAY}">${esc(s.text || '')}</font>`,
      } }] },
    ] } };
  };
  const fact = (label, value) => ({ widgets: [{ decoratedText: { topLabel: label, text: `<b>${esc(value || '—')}</b>` } }] });

  const card = {
    sections: [
      { widgets: [
        { image: { imageUrl: pic('stripe.png'), altText: '' } },
        { decoratedText: { text: `<b>${esc(run.name)}</b>`, bottomLabel: [run.role, run.office].filter(Boolean).join(' · ') } },
      ] },
      { widgets: [{ columns: { columnItems: [fact('Manager', run.manager), fact('Starts', day(run.start))] } }] },
      { header: `Progress · ${done} of ${steps.length} Done`, widgets: [
        { image: { imageUrl: pic(`progress-${pct}.png`), altText: `${done} of ${steps.length} done` } },
        ...steps.map(stepRow),
      ] },
      { widgets: [{ buttonList: { buttons: [{ text: 'Open in People Portal', color: BUTTON, onClick: { openLink: { url: link } } }] } }] },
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
