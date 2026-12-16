/* The onboarding card in Google Chat: the Chat app (api/_shared/gchat.js), posting a card
   that replaces the hire's previous one (outbound.postCard), and the card itself
   (api/_shared/onboardingcard.js). */
const test = require('node:test'); const assert = require('node:assert');
const path = require('path');
const { installStubs } = require('./helpers/endpoint');
const SHARED = path.join(__dirname, '..', '_shared');

/* run with these settings, then put every setting back */
const withSettings = (settings, fn) => async () => {
  const before = {};
  for (const k of Object.keys(settings)) { before[k] = process.env[k]; if (settings[k] === undefined) delete process.env[k]; else process.env[k] = settings[k]; }
  try { await fn(); } finally { for (const k of Object.keys(before)) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; } }
};
const SPACES = { ONBOARDING_GCHAT_SPACE: 'https://chat.google.com/room/AAAAreal01?cls=7', REDIRECT_GCHAT_SPACE: 'https://mail.google.com/chat/u/0/#chat/space/AAAAtest01' };

/* the checkpoint, with the Chat app replaced by one that records what it was asked to do */
function world({ failPost = false } = {}) {
  const { calls } = installStubs();
  const gchat = require(path.join(SHARED, 'gchat.js'));
  const did = [];
  let n = 0;
  gchat.createMessage = async (space, message) => {
    did.push({ post: gchat.spaceName(space), message });
    if (failPost) return { posted: false, error: 'chat 500 failed' };
    n++; return { posted: true, name: `${gchat.spaceName(space)}/messages/m${n}` };
  };
  gchat.deleteMessage = async (name) => { did.push({ delete: name }); return { deleted: true }; };
  const outbound = require(path.join(SHARED, 'outbound.js'));
  const outbox = () => calls.filter(c => c.verb === 'POST' && c.body && c.body.kind === 'outbox').map(c => c.body);
  return { outbound, did, outbox };
}
const card = { cardsV2: [{ cardId: 'onboarding-r1', card: { header: { title: 'Jordan Alvarez' }, sections: [{ widgets: [] }] } }] };

/* ---- reading a space's address ---- */
test('a space is read from its browser address or its name, and anything else is no space', () => {
  installStubs();
  const { spaceName } = require(path.join(SHARED, 'gchat.js'));
  assert.equal(spaceName('https://chat.google.com/room/AAAAbc12_-x?cls=7'), 'spaces/AAAAbc12_-x');
  assert.equal(spaceName('https://mail.google.com/chat/u/0/#chat/space/AAAAbc12'), 'spaces/AAAAbc12');
  assert.equal(spaceName('spaces/AAAAbc12'), 'spaces/AAAAbc12');
  assert.equal(spaceName(''), ''); assert.equal(spaceName('https://chat.googleapis.com/v1/spaces'), '');
  assert.equal(spaceName('Onboarding'), '');
});
test('with no app key, posting and deleting say so as error labels and reach nothing', withSettings({ GOOGLE_SERVICE_ACCOUNT_KEY: undefined }, async () => {
  installStubs();
  const gchat = require(path.join(SHARED, 'gchat.js'));
  assert.deepEqual(await gchat.createMessage('spaces/AAAAbc12', card), { posted: false, error: 'chat · no app connected' });
  assert.deepEqual(await gchat.createMessage('', card), { posted: false, error: 'chat · no space set' });
  assert.deepEqual(await gchat.deleteMessage('spaces/AAAAbc12/messages/m1'), { deleted: false, error: 'chat · no app connected' });
}));

/* ---- Live ---- */
test('Live: the card goes to the Onboarding space, then the card it replaces is deleted', withSettings({ NOTIFY_MODE: 'live', ...SPACES }, async () => {
  const w = world();
  const r = await w.outbound.postCard('onboarding', card, { why: 'onboarding', replaces: 'spaces/AAAAreal01/messages/old' });
  assert.deepEqual(r, { posted: true, message: 'spaces/AAAAreal01/messages/m1' });
  assert.deepEqual(w.did.map(d => d.post || 'delete ' + d.delete), ['spaces/AAAAreal01', 'delete spaces/AAAAreal01/messages/old']);
  assert.equal(w.did[0].message, card);
  assert.deepEqual(w.outbox(), []);
}));
test('Live: a failed post keeps the old card, and a first card deletes nothing', withSettings({ NOTIFY_MODE: 'live', ...SPACES }, async () => {
  const bad = world({ failPost: true });
  const r = await bad.outbound.postCard('onboarding', card, { replaces: 'spaces/AAAAreal01/messages/old' });
  assert.deepEqual(r, { posted: false, error: 'chat 500 failed' });
  assert.equal(bad.did.some(d => d.delete), false);
  const ok = world();
  await ok.outbound.postCard('onboarding', card, {});
  assert.equal(ok.did.some(d => d.delete), false);
}));
test('Live: with no Onboarding space set, nothing is posted and the error label says why', withSettings({ NOTIFY_MODE: 'live', ...SPACES, ONBOARDING_GCHAT_SPACE: undefined }, async () => {
  const w = world();
  assert.deepEqual(await w.outbound.postCard('onboarding', card, {}), { posted: false, error: 'chat · no space set' });
  assert.deepEqual(w.did, []);
}));

/* ---- Test mode ---- */
test('Test mode: the card goes to the test space with a TEST line on top, and the Outbox lists it', withSettings({ NOTIFY_MODE: 'redirect', ...SPACES }, async () => {
  const w = world();
  const r = await w.outbound.postCard('onboarding', card, { why: 'onboarding', summary: 'Jordan Alvarez · 4 of 5 Done', replaces: 'spaces/AAAAtest01/messages/old' });
  assert.deepEqual(r, { posted: true, message: 'spaces/AAAAtest01/messages/m1', redirected: true });
  assert.equal(w.did[0].post, 'spaces/AAAAtest01');
  const sections = w.did[0].message.cardsV2[0].card.sections;
  assert.equal(sections[0].widgets[0].textParagraph.text, '<b>TEST</b> · meant for the Onboarding space');
  assert.equal(sections.length, 2);
  assert.equal(card.cardsV2[0].card.sections.length, 1);   // the card it was given is left as it was
  assert.deepEqual(w.did[1], { delete: 'spaces/AAAAtest01/messages/old' });
  const box = w.outbox();
  assert.equal(box.length, 1); assert.equal(box[0].channel, 'chat'); assert.equal(box[0].outcome, 'redirected');
  assert.deepEqual(box[0].intended, ['Onboarding space']); assert.equal(box[0].body, 'Jordan Alvarez · 4 of 5 Done');
}));
test('Test mode never posts to the real space, even with no test space set', withSettings({ NOTIFY_MODE: 'redirect', ...SPACES, REDIRECT_GCHAT_SPACE: undefined }, async () => {
  const w = world();
  const r = await w.outbound.postCard('onboarding', card, { summary: 's' });
  assert.deepEqual(r, { posted: false, recorded: true, error: 'chat · no test space set' });
  assert.deepEqual(w.did, []);
  assert.equal(w.outbox()[0].outcome, 'recorded');
}));
test('Record Only: nothing is posted or deleted, and the Outbox keeps the card', withSettings({ NOTIFY_MODE: 'record', ...SPACES }, async () => {
  const w = world();
  const r = await w.outbound.postCard('onboarding', card, { summary: 's', replaces: 'spaces/AAAAreal01/messages/old' });
  assert.equal(r.posted, false); assert.equal(r.recorded, true);
  assert.deepEqual(w.did, []);
  assert.equal(w.outbox()[0].reason, 'Record Only');
}));

/* ---- the card ---- */
const run = {
  id: 'r1', name: 'Jordan Alvarez', role: 'Dental Hygienist', office: 'Manorville', manager: 'Dana Brooks', start: '2027-01-05',
  steps: [
    { key: 'offer', label: 'Offer', state: 'done', text: 'Signed Tue, Dec 15 · 2:14 PM' },
    { key: 'welcome', label: 'Welcome Email and Text', state: 'done', text: 'Sent Wed, Dec 16 · 8:30 AM' },
    { key: 'license', label: 'State License', state: 'error', text: 'license · no registry connected' },
    { key: 'denticon', label: 'Denticon', state: 'waiting', text: 'Waiting on IT/HR' },
  ],
};
const stepCols = (w) => w.columns.columnItems;
test('the card: strip, then name with role and office, then manager and start date side by side', () => {
  installStubs();
  const { build } = require(path.join(SHARED, 'onboardingcard.js'));
  const { message } = build(run, { base: 'https://peopleportal.puredental.com/' });
  const c = message.cardsV2[0];
  assert.equal(c.cardId, 'onboarding-r1');
  assert.equal(c.card.header, undefined);
  const top = c.card.sections[0].widgets;
  assert.equal(top[0].image.imageUrl, 'https://peopleportal.puredental.com/chat-card/stripe.png');
  assert.deepEqual(top[1].decoratedText, { text: '<b>Jordan Alvarez</b>', bottomLabel: 'Dental Hygienist · Manorville' });
  const cols = c.card.sections[1].widgets[0].columns.columnItems.map(i => i.widgets[0].decoratedText);
  assert.deepEqual(cols.map(d => [d.topLabel, d.text]), [['Manager', '<b>Dana Brooks</b>'], ['Starts', '<b>Tue, Jan 5</b>']]);
});
test('progress: the count, the bar to the nearest 5%, and one line per step with its text on the right', () => {
  installStubs();
  const { build } = require(path.join(SHARED, 'onboardingcard.js'));
  const { message } = build(run, { base: 'https://p.test' });
  const steps = message.cardsV2[0].card.sections[2];
  assert.equal(steps.header, 'Progress · 2 of 4 Done');   // an error is never done
  assert.equal(steps.widgets[0].image.imageUrl, 'https://p.test/chat-card/progress-50.png');
  const rows = steps.widgets.slice(1);
  assert.deepEqual(rows.map(w => stepCols(w)[0].widgets[0].decoratedText.startIcon.iconUrl.split('/').pop()), ['check.png', 'check.png', 'error.png', 'ring.png']);
  assert.deepEqual(rows.map(w => stepCols(w)[1].horizontalAlignment), ['END', 'END', 'END', 'END']);
  assert.equal(stepCols(rows[0])[1].widgets[0].textParagraph.text, '<font color="#444746">Signed Tue, Dec 15 · 2:14 PM</font>');
  const third = build({ ...run, steps: [run.steps[0], run.steps[3], { ...run.steps[3], key: 'b' }] }, { base: 'https://p.test' });
  assert.equal(third.message.cardsV2[0].card.sections[2].widgets[0].image.imageUrl, 'https://p.test/chat-card/progress-35.png');
});
test('the button opens the first step waiting on a person, else the first not done, and that step stands out', () => {
  installStubs();
  const { build } = require(path.join(SHARED, 'onboardingcard.js'));
  const { message, summary } = build(run, { base: 'https://peopleportal.puredental.com/' });
  const sections = message.cardsV2[0].card.sections;
  const button = sections[3].widgets[0].buttonList.buttons[0];
  assert.equal(button.text, 'Open in People Portal');
  assert.equal(button.onClick.openLink.url, 'https://peopleportal.puredental.com/onboarding/r1/denticon');
  assert.equal(stepCols(sections[2].widgets[3])[0].widgets[0].decoratedText.text, '<font color="#9c2e1a"><b>State License</b></font>');
  assert.equal(stepCols(sections[2].widgets[4])[0].widgets[0].decoratedText.text, '<font color="#1f6594"><b>Denticon</b></font>');
  const errorsOnly = build({ ...run, steps: run.steps.slice(0, 3) }, { base: 'https://p.test' });
  assert.equal(errorsOnly.message.cardsV2[0].card.sections[3].widgets[0].buttonList.buttons[0].onClick.openLink.url, 'https://p.test/onboarding/r1/license');
  assert.ok(summary.includes('× State License · license · no registry connected'));
  const allDone = build({ ...run, steps: run.steps.map(s => ({ ...s, state: 'done' })) }, { base: 'https://p.test' });
  assert.equal(allDone.message.cardsV2[0].card.sections[3].widgets[0].buttonList.buttons[0].onClick.openLink.url, 'https://p.test/onboarding/r1');
  const waiting = build({ ...run, steps: [run.steps[0], run.steps[3]] }, { base: 'https://p.test' });
  assert.equal(stepCols(waiting.message.cardsV2[0].card.sections[2].widgets[2])[0].widgets[0].decoratedText.text, '<font color="#1f6594"><b>Denticon</b></font>');
});
test('every picture the card uses is in the portal', () => {
  installStubs();
  const fs = require('fs');
  const { build } = require(path.join(SHARED, 'onboardingcard.js'));
  const dir = path.join(__dirname, '..', '..', 'chat-card');
  for (let p = 0; p <= 100; p += 5) assert.ok(fs.existsSync(path.join(dir, `progress-${p}.png`)), `progress-${p}.png`);
  const urls = JSON.stringify(build(run, { base: 'https://p.test' }).message).match(/https:\/\/p\.test\/chat-card\/[\w.-]+/g);
  for (const u of urls) assert.ok(fs.existsSync(path.join(dir, u.split('/').pop())), u);
});
test('names are written as text, never as markup', () => {
  installStubs();
  const { build } = require(path.join(SHARED, 'onboardingcard.js'));
  const { message } = build({ ...run, name: 'J <b>', manager: '<b>Dana</b>', steps: [{ key: 'x', label: 'A <i>&</i>', state: 'done', text: '<x>' }] }, {});
  const s = message.cardsV2[0].card.sections;
  assert.equal(s[0].widgets[1].decoratedText.text, '<b>J &lt;b&gt;</b>');
  assert.equal(s[1].widgets[0].columns.columnItems[0].widgets[0].decoratedText.text, '<b>&lt;b&gt;Dana&lt;/b&gt;</b>');
  assert.equal(stepCols(s[2].widgets[1])[0].widgets[0].decoratedText.text, '<b>A &lt;i&gt;&amp;&lt;/i&gt;</b>');
  assert.equal(stepCols(s[2].widgets[1])[1].widgets[0].textParagraph.text, '<font color="#444746">&lt;x&gt;</font>');
});
test('times are written out in the offices\' time zone', () => {
  installStubs();
  const { when, day } = require(path.join(SHARED, 'onboardingcard.js'));
  assert.equal(when('2026-12-15T19:14:00Z'), 'Tue, Dec 15 · 2:14 PM');
  assert.equal(day('2027-01-05'), 'Tue, Jan 5');
  assert.equal(when('not a time'), ''); assert.equal(day(''), '');
});

/* ---- the address Google Chat calls ---- */
test('the Chat app\'s event address answers every event with nothing', async () => {
  const fn = require(path.join(__dirname, '..', 'chatevents', 'index.js'));
  const ctx = {};
  await fn(ctx, { method: 'POST', body: { type: 'ADDED_TO_SPACE', space: { name: 'spaces/x' } } });
  assert.equal(ctx.res.status, 200); assert.deepEqual(ctx.res.body, {});
});
