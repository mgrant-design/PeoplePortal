/* api/welcometeam/index.js — Welcome to the Team on Home: the new hires who sent a photo and bio (api/meet),
   for everyone signed in, until a month after each one starts.
   GET → { team: [{ empId, name, first, role, office, start, workEmail, answers }] }, newest first */

const { handler, resolveCaller } = require('../_shared/caller');
const ob = require('../_shared/onboarding');
const rules = require('../_shared/onboarding-rules');

module.exports = handler(['GET'], async ({ req }) => {
  const c = await resolveCaller(req), now = Date.now();
  const team = (await ob.listRuns()).filter(r => rules.meetShows(r, now)).map(r => {
    const e = c.employees.find(x => x.id === r.empId);
    return !e || e.status === 'Terminated' ? null : { empId: e.id, name: e.name || `${e.nickname || e.first || ''} ${e.last || ''}`.trim(), first: e.nickname || e.first || '', role: e.jobTitle || r.role, office: e.location || r.office, start: e.startDate || r.start, workEmail: e.workEmail || '', at: r.meet.at, answers: r.meet.answers || {} };
  }).filter(Boolean).sort((a, b) => b.at.localeCompare(a.at));
  return { status: 200, body: { team } };
});
