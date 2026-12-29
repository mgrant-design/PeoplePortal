/* helpguides.jsx — the full written guides shown in Help. Keep these in step with the app:
   when a screen or button changes, change its guide in the same commit. Each guide is a list of
   blocks: ['h', heading] ['p', text] ['ul', [items]] ['ol', [items]] ['tip', text] ['warn', text]
   ['table', [[header cells], [row cells]...]]. **text** is bold. */

const HELP_GUIDES = [
  { id: 'scheduling', label: 'Scheduling', icon: 'calendar', pages: ['scheduler', 'schedule'],
    summary: 'Your own schedule, swaps and time off, and building, importing and publishing schedules as a manager.',
    updated: '2026-12-22',
    video: { src: '/media/scheduling-training.mp4', title: 'Scheduling training video (about 3½ minutes)' },
    sections: [
      { title: 'Your own schedule (the Schedule tab)', blocks: [
        ['p', 'The **Schedule** tab is **your** schedule. It shows only your own shifts, never anyone else’s.'],
        ['ul', ['Use the week arrows to move between weeks, the calendar to jump to a date, and the weekend button to show or hide Saturday and Sunday.', 'You only see shifts your manager has **published**. If something looks missing, it may not be published yet.', 'Managers and supervisors also have the **Schedule builder** tab, where they see everybody.']],
      ] },
      { title: 'Swaps, open shifts and time off', blocks: [
        ['h', 'Offer a shift you can’t work'],
        ['p', 'Open the shift and choose **Offer this shift**. Its status shows **Coverage requested** until a manager decides. Changed your mind? Choose **Withdraw offer**.'],
        ['h', 'Claim an open or offered shift'],
        ['p', 'Open and offered shifts show a **Claim** button. If it clashes with another shift or approved time off you’ll see a warning and can still claim it. Claims go to your manager for approval. Shifts that match your skills may be suggested to you first.'],
        ['h', 'Request time off'],
        ['p', 'Choose **Request time off**, pick the dates, type and a reason. Your manager approves or declines it. Approved time off shows on the builder as striped days.'],
      ] },
      { title: 'The Schedule builder (managers)', blocks: [
        ['p', 'Managers and supervisors open **Scheduling → Schedule builder**. It lists every person in the offices you manage, one column per day. Everything you build is a **draft** until you publish. The builder uses the full width of the window, so it reads best on a wide screen.'],
        ['table', [['Control', 'What it does'],
          ['Week / 2 weeks / Month', 'How many days show. It opens on 2 weeks and remembers your choice on that computer. Text shrinks automatically as more days appear.'],
          ['Arrows and calendar', 'Move forward and back, or jump to a date.'],
          ['Office and role filters', 'Narrow the grid to one office or one role.'],
          ['Roles list', 'Click one or more roles on the left to work on just those. The rest fold away until you click Show all.'],
          ['Search', 'Find a person by name.'],
          ['View', 'By area (the default) shows one block per department and office, with each shift tile carrying the person’s name. By department and By team member list the names down the left side instead.'],
          ['Sort', 'Sort the side list by hours worked to spot overtime.']]],
        ['warn', '**Editing and publishing apply to one week.** When two weeks or a month is on screen, the week you are editing is underlined in blue. Click a day in another week to switch to editing that week.'],
      ] },
      { title: 'Adding, editing and moving shifts', blocks: [
        ['ol', ['**Add:** click the **+** in an empty day. Set the start, end, an unpaid break and an optional note. You can repeat the shift daily or weekly.', '**Open shift:** leave the person blank and the shift lands in the **Unassigned** lane as an open shift anyone eligible can claim.', '**Edit:** click a shift to change its times, note or person, or to delete it.', '**Move:** drag a shift to another day or another person.', '**Up for grabs:** mark a shift so anyone can take it. **Options** can mark every shift up for grabs at once.']],
        ['tip', 'Overnight shifts (ending after midnight) aren’t supported. Split them into two shifts.'],
      ] },
      { title: 'Building faster', blocks: [
        ['table', [['Tool', 'Use it to'],
          ['Copy last week', 'Bring last week’s shifts into the week you’re editing.'],
          ['Fill empties from regular hours', 'Fill only the empty days, using each person’s regular hours.'],
          ['Build from regular hours', 'Build the whole week from each person’s regular hours (set per person under Regular hours).'],
          ['Save as template / Load template', 'Save a good week for an office and load it later.'],
          ['Import CSV', 'Load shifts from a CSV export. **Merge** adds alongside what’s there; **Replace** clears each imported week first.']]],
        ['h', 'If a name in the import isn’t on the roster'],
        ['p', 'The import lists those people. For each one you can **match them to an existing employee** (the closest spellings are listed first) or **Add to roster** if they are genuinely new, including as Suspended or Terminated. When the file’s spelling differs from the roster, it asks whether to **keep** the roster name or **change** it to the file’s spelling. Matched people’s shifts import straight away.'],
      ] },
      { title: 'Colours, warnings and the summary bar', blocks: [
        ['table', [['Look', 'Meaning'],
          ['Green', 'Published: the team can see it.'],
          ['Gray', 'Unpublished draft: only managers can see it yet.'],
          ['Amber', 'Open or up for grabs.'],
          ['Purple', 'Offered for a swap or coverage.'],
          ['Coloured bar at the bottom of a block', 'The person’s role colour.'],
          ['Red warning', 'Over the weekly hours limit (overtime).'],
          ['Striped day', 'Approved time off.']]],
        ['p', 'The **summary bar** along the bottom counts empty days, unpublished and published shifts, open shifts, shifts up for grabs, overtime warnings and approved time off. **Click a count to highlight exactly those shifts** on the grid.'],
      ] },
      { title: 'Publishing', blocks: [
        ['ol', ['Build or fix the week. Nothing is visible to the team yet.', 'Check the summary bar for empty days, open shifts and overtime.', 'Click **Publish** and choose whether to notify **everyone with a shift** or **only people whose shifts changed**.', 'Published shifts turn green and the team can see them.']],
        ['ul', ['Publishing applies to the week underlined in blue.', 'Changing a shift in an already-published week turns it gray until you publish again.', '**Supervisors** editing a published week send each change to their manager for approval instead of publishing it themselves.']],
      ] },
      { title: 'Opening someone’s record', blocks: [
        ['ul', ['Click a person’s name (in the list on the left) to see a small card: their hours this week against their regular hours, overtime limit and availability. **View profile** opens their record on the **Employment** tab, where their regular working hours are kept. Use **Return to Scheduler** at the top of the record to come back.', 'A person’s **Availability** (People → their record → Availability) is checked when you add a shift. If the shift is outside it you get a warning, never a block.', 'People with a nickname show as “Daniel Brooks (Dan)”.', 'People on leave or who have left don’t appear in the builder. HR sets their status in the Directory editor.']],
      ] },
      { title: 'Troubleshooting', blocks: [
        ['table', [['Question', 'Answer'],
          ['My team can’t see the schedule.', 'It’s probably still a draft (gray). Publish the week.'],
          ['I published but another week still looks gray.', 'Publishing covers only the underlined week. Click a day in the other week and publish it too.'],
          ['Someone is missing from the builder.', 'Check their office, their status (On Leave and Terminated people are hidden) and that you manage that office.'],
          ['I can’t edit a published week.', 'Supervisors send changes to a manager for approval. Managers can edit directly.'],
          ['An import skipped some rows.', 'The import lists them: unreadable dates or times, an unknown office, an overnight shift, or a person not on the roster. Match or add the person and import again.'],
          ['I want something added or changed.', 'Open **Roadmap → Suggest an update** and describe it. It goes straight to the team.']]],
      ] },
    ] },
  { id: 'learning', label: 'Learning', icon: 'book', pages: ['library'],
    summary: 'Finishing your trainings, and adding, assigning and tracking them as a manager.',
    updated: '2026-12-23',
    sections: [
      { title: 'Your trainings', blocks: [
        ['p', '**Assigned to you** lists what you still have to finish, soonest first. Below it is the whole library, by category.'],
        ['ol', ['Choose **Open**. An uploaded video plays on the page; everything else opens in a new tab or downloads.', 'When you have finished it, come back and choose **Mark complete**.']],
        ['p', 'You get a notice in the bell when a training is assigned to you, and reminders in the bell and by email before it is due.'],
      ] },
      { title: 'Adding a training', blocks: [
        ['p', 'Managers and supervisors can add trainings. Choose **Add training**, then a format:'],
        ['table', [['Format', 'What it takes'], ['PowerPoint', 'A .pptx, .ppsx or .ppt file, or a link'], ['Google Slides', 'A Google Slides link. Share the slides with everyone at the company first.'], ['Video', 'An .mp4, .m4v or .webm file, or a link such as YouTube'], ['Document', 'A PDF, Word or text file, or a link such as a Google Doc'], ['Web link', 'Any web address']]],
        ['p', 'Files can be up to 500 MB. Wait for the “saved” message before you close the page.'],
        ['tip', 'Turn on **Only managers and people it is assigned to can see it** for something like conflict resolution, so the rest of the staff do not see it in the library.'],
      ] },
      { title: 'Assigning it', blocks: [
        ['p', 'A training can have several assignments, each with its own people, due date and reminders. Choose **Add assignment** for each one.'],
        ['table', [['Assign to', 'Who gets it'], ['New hires', 'Everyone whose start date is on or after the day you choose, due that many days after they start'], ['All employees', 'Everyone, including people who join later'], ['Departments', 'Everyone in the departments you pick'], ['Managers and supervisors', 'Anyone with a team'], ['Specific people', 'Only the people you name']]],
        ['p', '**Example: sexual harassment prevention or OSHA.** Add one assignment for New hires, 14 days to finish, and a second for All employees, Every year.'],
        ['p', '**Example: conflict resolution.** Add one assignment for Specific people and type their names. Someone you name has to complete it even if they did it before.'],
        ['p', 'Administrators, HR and leadership can assign anyone. Managers and supervisors assign people on their own team by name, and can edit only the trainings they added.'],
      ] },
      { title: 'Due dates, every year, and reminders', blocks: [
        ['ul', ['**In a number of days** counts from the day it is assigned, or from the start date for someone who joins later.', '**On a date** is the same date for everyone. People who join after that date are not included in a one-time assignment.', '**Every year, in a number of days:** after the first time, each person’s next one is due a year after they last finished.', '**Every year, on a date:** due on that date each year. Finishing any time in the year before it counts.', 'A yearly training opens again 30 days before it is due.']],
        ['tip', 'When a rule says training must be repeated within a year of the last one, choose **In a number of days**. With a fixed date, someone who finishes early can go longer than a year.'],
        ['p', 'Reminders go out each morning on the days you pick. People on leave are not reminded.'],
      ] },
      { title: 'Seeing who has finished', blocks: [
        ['p', 'Each assigned training shows how many people are done and how many are overdue. Choose that count to see the names, overdue first. Managers see their own team; HR, leadership and administrators see everyone.'],
        ['p', 'A new hire’s trainings are also the last step on their **Onboarding** checklist, with each due date and what is done. The hire marks them complete in Learning.'],
        ['p', '**Remove training** takes it out of the library for everyone, along with its notices in the bell. The record of who completed it is kept.'],
      ] },
    ] },
];

function HelpRich({ text }) {
  const parts = String(text).split(/\*\*(.+?)\*\*/g);
  return <>{parts.map((t, i) => i % 2 ? <b key={i}>{t}</b> : <React.Fragment key={i}>{t}</React.Fragment>)}</>;
}

function HelpBlock({ b }) {
  const [kind, v] = b;
  const small = { fontSize: 13, lineHeight: 1.55, color: 'var(--ink-2)' };
  if (kind === 'h') return <div style={{ fontWeight: 700, fontSize: 13.5, margin: '12px 0 2px' }}>{v}</div>;
  if (kind === 'p') return <p style={{ ...small, margin: '6px 0' }}><HelpRich text={v} /></p>;
  if (kind === 'ul' || kind === 'ol') { const L = kind; return <L style={{ ...small, margin: '6px 0', paddingLeft: 20 }}>{v.map((x, i) => <li key={i} style={{ margin: '3px 0' }}><HelpRich text={x} /></li>)}</L>; }
  if (kind === 'tip' || kind === 'warn') return <div style={{ ...small, margin: '8px 0', padding: '8px 11px', borderRadius: 'var(--r-sm)', borderLeft: '4px solid ' + (kind === 'warn' ? 'var(--warn)' : 'var(--accent)'), background: kind === 'warn' ? 'var(--warn-soft)' : 'var(--accent-softer)' }}><HelpRich text={v} /></div>;
  if (kind === 'table') return (
    <table style={{ width: '100%', borderCollapse: 'collapse', margin: '8px 0', fontSize: 12.5 }}>
      <tbody>{v.map((r, ri) => <tr key={ri}>{r.map((c, ci) => { const C = ri === 0 ? 'th' : 'td'; return <C key={ci} style={{ border: '1px solid var(--line)', padding: '5px 8px', textAlign: 'left', verticalAlign: 'top', background: ri === 0 ? 'var(--surface-2)' : 'transparent', color: ri === 0 ? 'var(--ink)' : 'var(--ink-2)', fontWeight: ri === 0 || ci === 0 ? 600 : 400, width: ci === 0 ? '36%' : 'auto' }}><HelpRich text={c} /></C>; })}</tr>)}</tbody>
    </table>);
  return null;
}

function HelpGuide({ guide, onBack }) {
  const [open, setOpen] = useState(0);
  return (
    <div>
      <button className="btn btn-quiet" onClick={onBack} style={{ marginBottom: 8, padding: '5px 10px' }}><Icon name="arrowLeft" /> All help</button>
      <h3 style={{ fontSize: 17, marginBottom: 2 }}>{guide.label} guide</h3>
      <div style={{ fontSize: 11.5, color: 'var(--ink-3)', marginBottom: 10 }}>Last updated {guide.updated}</div>
      {guide.video && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-3)', marginBottom: 6 }}>{guide.video.title}</div>
          <video controls preload="metadata" src={guide.video.src} style={{ width: '100%', borderRadius: 'var(--r-md)', background: '#000' }} />
        </div>
      )}
      {guide.sections.map((s, i) => (
        <div key={i} style={{ border: '1px solid var(--line)', borderRadius: 'var(--r-md)', marginBottom: 7, overflow: 'hidden' }}>
          <button onClick={() => setOpen(open === i ? -1 : i)} style={{ width: '100%', textAlign: 'left', padding: '10px 12px', background: open === i ? 'var(--surface-2)' : 'var(--surface)', border: 0, cursor: 'pointer', fontWeight: 600, fontSize: 13.5, color: 'var(--ink)', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span>{i + 1}. {s.title}</span><span style={{ color: 'var(--ink-3)' }}>{open === i ? '–' : '+'}</span>
          </button>
          {open === i && <div style={{ padding: '2px 14px 12px' }}>{s.blocks.map((b, bi) => <HelpBlock key={bi} b={b} />)}</div>}
        </div>
      ))}
    </div>
  );
}

Object.assign(window, { HELP_GUIDES, HelpGuide });
