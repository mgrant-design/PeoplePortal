/* api/learning/index.js — the Learning library.

   GET → { trainings, orient, can: { manage, company }, people, departments }
         Each training carries `mine` (where the caller stands). Someone who can manage also gets
         its assignments and `progress`, for the people they may see.
   POST { action }
     save         { training }                         add or change a training and its assignments; a new one
                                                       carries newId, so sending it again never adds a second copy
     remove       { id }                               take a training out of the library
     complete     { id }                               the caller finished it
     open         { id }                               a link to its file, good for four hours
     uploadStart  { id?, filename, size }              → { id, blobPath }
     uploadChunk  { blobPath, index, contentBase64 }   one piece of the file (4 MB at most)
     uploadFinish { blobPath, count }                  → { file } to send with save
     orient       { which, item, done }                one orientation checkmark

   Company-wide view (administrators, HR, leadership) edits every training and assigns anybody.
   Managers and supervisors add trainings, edit the ones they added, and assign people on their
   own team by name; they see only the names they may see. */

const crypto = require('crypto');
const { handler, resolveCaller, requireApp, accessFor, HttpError } = require('../_shared/caller');
const { reportingTree, seesAllOn, isActive } = require('../_shared/access-rules');
const blobs = require('../_shared/blobs');
const learning = require('../_shared/learning');

const OOXML = 'application/vnd.openxmlformats-officedocument.';
const TYPES = {
  powerpoint: { pptx: OOXML + 'presentationml.presentation', ppsx: OOXML + 'presentationml.slideshow', ppt: 'application/vnd.ms-powerpoint' },
  video: { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm' },
  document: { pdf: 'application/pdf', docx: OOXML + 'wordprocessingml.document', doc: 'application/msword', txt: 'text/plain' },
};
const ALL_TYPES = Object.assign({}, ...Object.values(TYPES));
const FORMATS = ['powerpoint', 'slides', 'video', 'document', 'url'];
const MAX_FILE = 500 * 1024 * 1024, MAX_CHUNK = 4 * 1024 * 1024;
const TRAINING_ID = /^tr-[a-z0-9]{6,40}$/;
const BLOB_PATH = /^(tr-[a-z0-9]{6,40})\/[a-z0-9]{8,40}-[A-Za-z0-9._-]{1,120}$/;

const clean = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const nameOf = (e) => e.name || `${e.first || ''} ${e.last || ''}`.trim();
const mint = (prefix) => prefix + Date.now().toString(36) + crypto.randomBytes(5).toString('hex');
const extOf = (n) => String(n || '').split('.').pop().toLowerCase();
const blockId = (i) => Buffer.from('b' + String(i).padStart(6, '0')).toString('base64');

function takeUrl(v, format) {
  let u; try { u = new URL(clean(v, 2000)); } catch (e) { throw new HttpError(400, 'Enter a full link, starting with https://'); }
  if (!['https:', 'http:'].includes(u.protocol)) throw new HttpError(400, 'Enter a full link, starting with https://');
  if (format === 'slides' && !(u.hostname === 'docs.google.com' && u.pathname.startsWith('/presentation/'))) throw new HttpError(400, 'Enter a Google Slides link (docs.google.com/presentation/…)');
  return u.href;
}

/* one assignment as sent → as saved. `had` is the saved one it changes, if any. */
function takeRule(r, had, { c, mayAssign, now }) {
  const who = (r && r.who) || {}, type = who.type, out = { type };
  if (type === 'people') {
    const before = new Map((((had || {}).who || {}).people || []).map(p => [p.id, p]));
    const ids = [...new Set((who.people || []).map(p => String((p && p.id) || p)))];
    if (!ids.length) throw new HttpError(400, 'Choose at least one person to assign');
    out.people = ids.map(id => {
      if (before.has(id)) return before.get(id);
      if (!mayAssign.has(id)) throw new HttpError(403, 'You can assign only people on your team');
      return { id, at: now };
    });
  } else if (type === 'departments') {
    out.departments = [...new Set((who.departments || []).map(d => clean(d, 120)).filter(Boolean))];
    if (!out.departments.length) throw new HttpError(400, 'Choose at least one department to assign');
  } else if (!['everyone', 'newhires', 'managers'].includes(type)) throw new HttpError(400, 'Choose who to assign');

  const repeat = type !== 'newhires' && r.repeat === 'yearly' ? 'yearly' : 'once';
  const due = (r && r.due) || {};
  let when;
  if (due.date !== undefined && type !== 'newhires') {
    if (!learning.isDay(due.date)) throw new HttpError(400, 'Choose the due date');
    when = { date: due.date };
  } else {
    const days = Number(due.days);
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new HttpError(400, 'Days to finish must be between 1 and 365');
    when = { days };
  }
  const today = learning.dayOf(now);
  if (when.date && when.date < today && !(had && had.due && had.due.date === when.date)) throw new HttpError(400, 'The due date has already passed');
  return {
    id: (had && had.id) || mint('ru-'), who: out, repeat, due: when,
    reminders: learning.REMINDERS.filter(n => (Array.isArray(r.reminders) ? r.reminders : []).includes(n)),
    from: type === 'newhires' && learning.isDay(r.from) ? r.from : (had && had.from) || today,
    at: (had && had.at) || now, by: (had && had.by) || c.identity.email,
  };
}

module.exports = handler(['GET', 'POST'], async ({ context, req, body }) => {
  const c = await resolveCaller(req);
  requireApp(c, 'library');
  const { me } = c, email = c.identity.email;
  const company = !!c.access.caps.viewAll, manage = company || !!c.access.caps.viewTeam;
  const today = learning.dayOf(Date.now());

  const managers = new Map();
  const isManager = (e) => { if (!managers.has(e.id)) { const { caps } = accessFor(e, c); managers.set(e.id, !!(caps.viewAll || caps.viewTeam)); } return managers.get(e.id); };
  const active = c.employees.filter(isActive);
  const team = !manage ? [] : company ? active : reportingTree(me, active);        // whom the caller may assign
  const seen = manage && seesAllOn(c.access, 'library') ? active : team;            // whose progress the caller sees
  const seenIds = new Set(seen.map(e => e.id));

  const ownRule = (r) => company || (r.by === email && r.who.type === 'people');
  const mayEdit = (t) => company || (manage && t.byEmail === email);
  const standing = (t, emp, person) => learning.stand(t, emp, learning.doneTimes(person, t.id), today, isManager);
  const mineOf = (s) => s && { state: s.state, due: s.due || '', next: s.next || '', completedAt: s.completedAt || '' };
  /* what the caller may open: everything but managers' trainings, plus whatever is assigned to them */
  const visible = (t, s) => manage || !t.managersOnly || !!s;

  const shape = (t, person, everyone) => {
    const s = standing(t, me, person), times = learning.doneTimes(person, t.id);
    const out = {
      id: t.id, title: t.title, category: t.category, format: t.format, url: t.url || '',
      file: t.file ? { name: t.file.name, size: t.file.size } : null, managersOnly: !!t.managersOnly,
      mine: mineOf(s) || (times.length ? { state: 'done', due: '', next: '', completedAt: times[times.length - 1] } : null),
    };
    if (!manage) return out;
    out.canEdit = mayEdit(t); out.addedBy = t.byName || '';
    out.rules = (t.rules || []).map(r => {
      const { by, at, ...rest } = r;
      const shown = r.who.type === 'people' ? { ...rest, who: { type: 'people', people: r.who.people.filter(p => seenIds.has(p.id)).map(p => ({ id: p.id })) } } : rest;
      return { ...shown, locked: !ownRule(r) };
    }).filter(r => r.who.type !== 'people' || r.who.people.length);
    out.progress = seen.map(e => { const p = standing(t, e, everyone[e.id]); return p && { id: e.id, ...mineOf(p) }; }).filter(Boolean);
    return out;
  };

  if (req.method === 'GET') {
    const [all, everyone] = await Promise.all([learning.trainings(), manage ? learning.people() : learning.getPerson(me.id).then(p => ({ [me.id]: p }))]);
    const mine = everyone[me.id];
    const depts = [...((c.support && c.support.departments) || []).map(d => (d && d.name) || d), ...active.map(e => e.department)].map(d => clean(d, 120)).filter(Boolean);
    return { body: {
      trainings: all.filter(t => visible(t, standing(t, me, mine))).sort((a, b) => a.title.localeCompare(b.title)).map(t => shape(t, mine, everyone)),
      orient: (mine && mine.orient) || {}, can: { manage, company },
      people: seen.map(e => ({ id: e.id, name: nameOf(e), title: e.jobTitle || '', assign: company || team.includes(e) })).sort((a, b) => a.name.localeCompare(b.name)),
      departments: company ? [...new Set(depts)].sort((a, b) => a.localeCompare(b)) : [],
    } };
  }

  const input = body || {};
  const needManage = () => { if (!manage) throw new HttpError(403, 'Only managers and above can change the library'); };
  const mustHave = async (id) => {
    const t = TRAINING_ID.test(String(id || '')) ? await learning.getTraining(id) : null;
    if (!t || t.removedAt) throw new HttpError(404, 'That training is no longer in the library');
    return t;
  };
  const container = () => blobs.containerClient(learning.FILES);

  /* ---- the file, in pieces, so a long video gets through ---- */
  if (input.action === 'uploadStart') {
    needManage();
    if (!ALL_TYPES[extOf(input.filename)]) throw new HttpError(400, 'Upload a PowerPoint, PDF, Word or text file, or an MP4 or WebM video');
    if (!(Number(input.size) > 0)) throw new HttpError(400, 'That file is empty');
    if (Number(input.size) > MAX_FILE) throw new HttpError(413, 'That file is larger than 500 MB');
    let id = mint('tr-');
    if (input.id) { const t = await mustHave(input.id); if (!mayEdit(t)) throw new HttpError(403, 'You can change only trainings you added'); id = t.id; }
    await container().createIfNotExists();
    const name = clean(input.filename, 300).replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120);
    return { body: { id, blobPath: `${id}/${mint('')}-${name}` } };
  }
  if (input.action === 'uploadChunk' || input.action === 'uploadFinish') {
    needManage();
    const path = String(input.blobPath || '');
    if (!BLOB_PATH.test(path) || !ALL_TYPES[extOf(path)]) throw new HttpError(400, 'Not an upload in progress');
    const block = container().getBlockBlobClient(path);
    if (await block.exists()) throw new HttpError(409, 'That file is already uploaded');
    if (input.action === 'uploadChunk') {
      const index = Number(input.index), buf = Buffer.from(String(input.contentBase64 || ''), 'base64');
      if (!Number.isInteger(index) || index < 0 || index * MAX_CHUNK >= MAX_FILE) throw new HttpError(400, 'Not a piece of this file');
      if (!buf.length || buf.length > MAX_CHUNK) throw new HttpError(413, 'That piece is the wrong size');
      await block.stageBlock(blockId(index), buf, buf.length);
      return { body: { ok: true } };
    }
    const count = Number(input.count);
    if (!Number.isInteger(count) || count < 1 || (count - 1) * MAX_CHUNK >= MAX_FILE) throw new HttpError(400, 'Not a finished file');
    await block.commitBlockList(Array.from({ length: count }, (_, i) => blockId(i)), { blobHTTPHeaders: { blobContentType: ALL_TYPES[extOf(path)] } });
    return { body: { ok: true } };
  }

  if (input.action === 'save') {
    needManage();
    const t = input.training || {}, now = new Date().toISOString();
    if (t.id && !TRAINING_ID.test(String(t.id))) throw new HttpError(400, 'Not a training');
    const again = !t.id && TRAINING_ID.test(String(t.newId || ''));
    const id = t.id || (again ? t.newId : mint('tr-'));
    const had = t.id || again ? await learning.getTraining(id) : null;
    if (again && had && had.byEmail !== email) throw new HttpError(409, 'That training was not saved. Close this and add it again.');
    if (had && had.removedAt) throw new HttpError(404, 'That training is no longer in the library');
    // a new training only ever brings an id with a file that was uploaded under it
    if (t.id && !had && !(t.file && String(t.file.blobPath || '').startsWith(id + '/'))) throw new HttpError(404, 'That training is no longer in the library');

    let content = null;
    if (!had || mayEdit(had)) {
      const title = clean(t.title, 200), format = t.format;
      if (!title) throw new HttpError(400, 'Give the training a title');
      if (!FORMATS.includes(format)) throw new HttpError(400, 'Choose a format');
      content = { title, category: clean(t.category, 80) || 'Other', format, managersOnly: !!t.managersOnly, url: '', file: null };
      if (t.file) {
        const kept = had && had.file && (!t.file.blobPath || t.file.blobPath === had.file.blobPath) ? had.file : null;
        const path = kept ? kept.blobPath : String(t.file.blobPath || '');
        if (!TYPES[format] || !TYPES[format][extOf(path)]) throw new HttpError(400, 'That file does not match the format chosen');
        if (kept) content.file = kept;
        else {
          if (!BLOB_PATH.test(path) || !path.startsWith(id + '/')) throw new HttpError(400, 'Upload the file again');
          // the training is saved only once its file is really in storage
          let stored; try { stored = await container().getBlockBlobClient(path).getProperties(); } catch (e) { throw new HttpError(400, 'The file did not finish uploading. Upload it again.', e); }
          content.file = { name: clean(t.file.name, 200) || path.split('/')[1], size: stored.contentLength || 0, blobPath: path, uploadedAt: now };
        }
      } else content.url = takeUrl(t.url, format);
    }

    const mayAssign = new Set(team.map(e => e.id));
    const sent = Array.isArray(t.rules) ? t.rules.slice(0, 20) : [];
    let old = null;
    const saved = await learning.changeTraining(id, (cur) => {
      old = cur;
      const rules = (cur && cur.rules) || [], byId = new Map(rules.map(r => [r.id, r]));
      const theirs = sent.filter(r => r && !(r.id && byId.has(r.id) && !ownRule(byId.get(r.id)))).map(r => {
        if (!company && (!r.who || r.who.type !== 'people')) throw new HttpError(403, 'You can assign only people on your team, by name');
        return takeRule(r, byId.get(r.id), { c, mayAssign, now });
      });
      return {
        kind: 'training', createdAt: now, byEmail: email, byName: nameOf(me), ...(cur || {}), ...(content || {}),
        rules: [...rules.filter(r => !ownRule(r)), ...theirs], updatedAt: now, updatedBy: email,
      };
    });
    if (old && old.file && content && (!content.file || content.file.blobPath !== old.file.blobPath)) {
      try { await container().getBlockBlobClient(old.file.blobPath).deleteIfExists(); } catch (e) { context.log.warn('old training file not removed', e); }
    }
    // tell the people it is newly theirs; whoever is left, or missed, hears from the daily run
    try {
      const r = await learning.remind(context, { list: [saved], roster: c.employees, isManager, room: 15000 });
      r.errors.forEach(e => context.log.warn('training notice', e));
    } catch (e) { context.log.warn('training notices failed', e); }
    return { body: { ok: true, id } };
  }

  if (input.action === 'remove') {
    needManage();
    const t = await mustHave(input.id);
    if (!mayEdit(t)) throw new HttpError(403, 'You can remove only trainings you added');
    // kept, with its file, so past completions still say what was completed
    await learning.changeTraining(t.id, (cur) => ({ ...cur, removedAt: new Date().toISOString(), removedBy: email }));
    try { await learning.withdraw(t.id, c.employees); } catch (e) { context.log.warn('training notices not withdrawn', e); }
    return { body: { ok: true } };
  }

  if (input.action === 'open' || input.action === 'complete') {
    const t = await mustHave(input.id), person = await learning.getPerson(me.id);
    if (!visible(t, standing(t, me, person))) throw new HttpError(404, 'That training is no longer in the library');
    if (input.action === 'open') {
      const url = t.file ? await blobs.readLink(learning.FILES, t.id, t.file.blobPath, 240) : t.url;
      if (!url) throw new HttpError(502, 'The file could not be opened. Try again.');
      return { body: { url } };
    }
    const at = new Date().toISOString();
    await learning.changePerson(me.id, (p) => {
      const had = learning.doneTimes(p, t.id), s = standing(t, me, p);
      if (had.length && (!s || s.state === 'done')) return p;      // already done: a second click adds nothing
      return { ...p, completions: [...(p.completions || []), { trainingId: t.id, title: t.title, at, ...(c.viewingAs ? { by: c.viewingAs.by } : {}) }] };
    });
    return { body: { ok: true } };
  }

  if (input.action === 'orient') {
    if (!['clinical', 'clerical'].includes(input.which) || !/^\d{1,2}-\d{1,2}$/.test(String(input.item || ''))) throw new HttpError(400, 'Not an orientation item');
    const saved = await learning.changePerson(me.id, (p) => {
      const o = p.orient || {}, items = { ...(o[input.which] || {}) };
      if (input.done) items[input.item] = items[input.item] || new Date().toISOString(); else delete items[input.item];
      return { ...p, orient: { ...o, [input.which]: items } };
    });
    return { body: { orient: saved.orient } };
  }

  throw new HttpError(400, 'unknown action');
});
