/* A picture or file attached to an announcement: who may add one, what is accepted, and that nothing is left behind. */
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const { loadEndpoint } = require('./helpers/endpoint');
const SHARED = path.join(__dirname, '..', '_shared');

const P = (id, first, department, jobTitle) => ({ id, first, last: 'Test', workEmail: first.toLowerCase() + '@puredental.com', department, jobTitle, location: 'Manorville', status: 'Active' });
const ada = P('a1', 'Ada', 'IT', 'Systems'), hal = P('h1', 'Hal', 'Human Resources', 'HR Generalist');
const boss = P('m1', 'Mo', 'Front Desk', 'Office Manager'), eli = P('e1', 'Eli', 'Clinical Team', 'Dental Assistant');
const employees = [ada, hal, boss, eli];

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), PDF = Buffer.from('%PDF-1.7\n1 0 obj'), ZIP = Buffer.from('504b030414000600', 'hex');
const b64 = (b) => Buffer.from(b).toString('base64');

/* one settings record and one file store, shared by every session opened on it */
function portal(announcements = []) {
  const files = {}, support = { _etag: '"e1"', users: [{ email: ada.workEmail, admin: true }], managers: [], announcements };
  let staleOnce = false, broken = false;
  const containerClient = (name) => ({
    async createIfNotExists() {},
    getBlockBlobClient: (p) => ({
      async upload(buf, len, o) { files[p] = { container: name, buf: Buffer.from(buf), type: o.blobHTTPHeaders.blobContentType, how: o.blobHTTPHeaders.blobContentDisposition }; },
      async exists() { return !!files[p]; },
      async getProperties() { if (!files[p]) throw new Error('BlobNotFound'); return { contentLength: files[p].buf.length }; },
      async deleteIfExists() { if (broken) throw new Error('storage is down'); delete files[p]; },
    }),
  });
  const session = (who, endpoint) => {
    const ep = loadEndpoint(endpoint, { identity: who && { email: who.workEmail }, employees, support, cosmos: (c) => {
      if (c.verb !== 'POST' || !c.resId.endsWith('/appState')) return undefined;
      if (staleOnce) { staleOnce = false; return { status: 412, body: {} }; }
      support.announcements = JSON.parse(JSON.stringify(c.body.announcements)); return { status: 200, body: c.body };
    } });
    const blobs = require(path.join(SHARED, 'blobs.js')); blobs.containerClient = containerClient;
    blobs.readLink = async (c, owner, p) => (files[p] && files[p].container === c && p.startsWith(owner + '/') ? 'https://files.test/' + p : '');
    return ep;
  };
  return {
    files, support,
    upload: (who, filename, buf, announcementId = 'x1') => session(who, 'announcementfile').call({ method: 'POST', body: { announcementId, filename, contentBase64: b64(buf) } }),
    open: (who, id, more) => session(who, 'announcementfile').call({ method: 'GET', query: { id }, ...more }),
    save: (who, value, previous = support.announcements) => session(who, 'orgconfig').call({ method: 'POST', body: { section: 'announcements', value, previous } }),
    list: async (who) => (await session(who, 'orgconfig').call()).body.announcements,
    failNextSave: () => { staleOnce = true; }, breakDeletes: () => { broken = true; },
  };
}
const ann = (more = {}) => ({ id: 'x1', title: 'Holiday party', body: 'Join us', start: '2026-12-01', end: '', ...more });
async function posted(p, name = 'party.png', buf = PNG, more = {}) {
  const up = await p.upload(hal, name, buf, more.id || 'x1');
  assert.equal(up.status, 200, JSON.stringify(up.body));
  const r = await p.save(hal, [...p.support.announcements, ann({ attachment: up.body.attachment, ...more })]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return up.body.attachment;
}

test('HR and administrators can attach a picture, and every signed-in person can open it', async () => {
  for (const who of [hal, ada]) {
    const p = portal(), up = await p.upload(who, 'party.png', PNG);
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.equal((await p.save(who, [ann({ attachment: up.body.attachment })])).status, 200);
    const [a] = await p.list(eli);
    assert.deepEqual(a.attachment, { kind: 'image', name: 'party.png', size: PNG.length, path: up.body.attachment.path });
    const got = await p.open(eli, 'x1');
    assert.equal(got.status, 200); assert.equal(got.body.url, 'https://files.test/' + a.attachment.path);
  }
});
test('the file itself never goes into the shared settings record', async () => {
  const p = portal(); await posted(p);
  assert.ok(!JSON.stringify(p.support).includes(b64(PNG)));
});
test('staff and managers cannot attach a file, and nothing is stored', async () => {
  for (const who of [eli, boss]) {
    const p = portal(), r = await p.upload(who, 'party.png', PNG);
    assert.equal(r.status, 403, who.first); assert.match(r.body.error, /Only HR or an administrator/); assert.deepEqual(p.files, {});
  }
});
test('someone who is not signed in can neither open nor attach', async () => {
  const p = portal(); await posted(p);
  assert.equal((await p.open(eli, 'x1', { token: '' })).status, 401);
  assert.equal((await p.open(null, 'x1')).status, 401);
  assert.equal((await p.upload(null, 'party.png', PNG)).status, 401);
});
test('files that can run code in a browser, and other types, are refused in plain words', async () => {
  const p = portal();
  for (const name of ['page.html', 'page.htm', 'logo.svg', 'x.xhtml', 'x.xml', 'run.js', 'setup.exe', 'macro.docm', 'party.png.html', 'noextension', '.constructor', 'a.constructor', 'photo.heic', '']) {
    const r = await p.upload(hal, name, PNG);
    assert.equal(r.status, 400, name); assert.match(r.body.error, /^Attach a picture/, name);
  }
  assert.deepEqual(p.files, {});
});
test('a file that is not what its name says is refused', async () => {
  const p = portal(), page = Buffer.from('<html><script>alert(1)</script></html>');
  for (const name of ['a.png', 'a.jpg', 'a.gif', 'a.webp', 'a.pdf', 'a.docx', 'a.xls']) assert.equal((await p.upload(hal, name, page)).status, 400, name);
  assert.equal((await p.upload(hal, 'a.txt', Buffer.from([65, 0, 66]))).status, 400);
  assert.deepEqual(p.files, {});
});
test('an empty file and one over 10 MB are refused, and 10 MB exactly is accepted', async () => {
  const p = portal(), max = 10 * 1024 * 1024;
  assert.match((await p.upload(hal, 'a.png', Buffer.alloc(0))).body.error, /empty/);
  const big = await p.upload(hal, 'a.pdf', Buffer.concat([PDF, Buffer.alloc(max)]));
  assert.equal(big.status, 413); assert.match(big.body.error, /larger than 10 MB/);
  const over = await p.upload(hal, 'a.pdf', Buffer.concat([PDF, Buffer.alloc(max + 1 - PDF.length)]));
  assert.equal(over.status, 413);
  assert.deepEqual(p.files, {});
  assert.equal((await p.upload(hal, 'a.pdf', Buffer.concat([PDF, Buffer.alloc(max - PDF.length)]))).status, 200);
});
test('the server sets each type itself: pictures and PDFs open, everything else only downloads', async () => {
  const p = portal();
  const stored = async (name, buf) => { const r = await p.upload(hal, name, buf); assert.equal(r.status, 200, name); return { ...p.files[r.body.attachment.path], kind: r.body.attachment.kind }; };
  const pic = await stored('My Photo!.PNG', PNG);
  assert.equal(pic.kind, 'image'); assert.equal(pic.type, 'image/png'); assert.equal(pic.how, 'inline; filename="My_Photo_.PNG"');
  const pdf = await stored('menu.pdf', PDF);
  assert.equal(pdf.kind, 'file'); assert.equal(pdf.type, 'application/pdf'); assert.match(pdf.how, /^inline/);
  for (const [name, buf] of [['menu.docx', ZIP], ['notes.txt', '<script>hi</script>'], ['list.csv', 'a,b']]) assert.match((await stored(name, buf)).how, /^attachment/, name);
  assert.deepEqual([...new Set(Object.values(p.files).map(f => f.container))], ['announcementfiles']);
});
test('a name cannot place a file somewhere else or add to the download header', async () => {
  const p = portal();
  const r = await p.upload(hal, '../../photos/e1"\r\nX: y.png', PNG);
  assert.equal(r.status, 200);
  assert.match(r.body.attachment.path, /^x1\/[a-z0-9]+-[A-Za-z0-9._-]+$/); assert.doesNotMatch(p.files[r.body.attachment.path].how, /[\r\n]|"[^"]*"[^"]*"/);
  assert.equal((await p.upload(hal, 'a.png', PNG, '../x')).status, 400);
});

test('changing only the text keeps the attachment, and the browser cannot rewrite what was stored', async () => {
  const p = portal(), at = await posted(p);
  const r = await p.save(hal, [ann({ title: 'New title', attachment: { ...at, name: 'other.png', kind: 'file', size: 1, extra: 'x' } })]);
  assert.equal(r.status, 200);
  assert.equal(p.support.announcements[0].title, 'New title'); assert.deepEqual(p.support.announcements[0].attachment, at); assert.ok(p.files[at.path]);
});
test('an announcement cannot point at a file that was never uploaded, or at another announcement’s', async () => {
  const p = portal(), at = await posted(p), other = (await p.upload(hal, 'b.png', PNG, 'x2')).body.attachment;
  for (const bad of ['x1/abcdefgh12-gone.png', other.path, 'x1/../photos/e1', 'https://evil.test/a.png', '', undefined, 'x1/abcdefgh12-page.html']) {
    const r = await p.save(hal, [ann({ attachment: { name: 'a.png', path: bad } })]);
    assert.equal(r.status, 400, String(bad));
  }
  assert.deepEqual(p.support.announcements[0].attachment, at); assert.ok(p.files[at.path], 'a refused save deletes nothing');
});
test('replacing an attachment deletes the old file', async () => {
  const p = portal(), old = await posted(p), next = (await p.upload(hal, 'menu.pdf', PDF)).body.attachment;
  assert.equal((await p.save(hal, [ann({ attachment: next })])).status, 200);
  assert.equal(p.files[old.path], undefined); assert.ok(p.files[next.path]);
  assert.equal((await p.open(eli, 'x1')).body.url, 'https://files.test/' + next.path);
});
test('removing the attachment, or the whole announcement, deletes the file and leaves no working link', async () => {
  for (const value of [[ann()], []]) {
    const p = portal(), other = await posted(p, 'keep.png', PNG, { id: 'k1' }), at = await posted(p);
    const keep = p.support.announcements.find(a => a.id === 'k1');
    assert.equal((await p.save(hal, [keep, ...value])).status, 200);
    assert.equal(p.files[at.path], undefined); assert.ok(p.files[other.path], 'another announcement keeps its file');
    const gone = await p.open(eli, 'x1');
    assert.equal(gone.status, 404); assert.match(gone.body.error, /no longer there/);
    assert.ok(!p.support.announcements.some(a => a.id === 'x1' && 'attachment' in a));
  }
});
test('a save that loses to someone else’s deletes nothing', async () => {
  const p = portal(), at = await posted(p);
  p.failNextSave();
  assert.equal((await p.save(hal, [])).status, 409); assert.ok(p.files[at.path]);
  assert.equal((await p.save(hal, [], [])).status, 409); assert.ok(p.files[at.path]);
});
test('a file that cannot be deleted does not undo the save', async () => {
  const p = portal(); await posted(p); p.breakDeletes();
  assert.equal((await p.save(hal, [])).status, 200); assert.deepEqual(p.support.announcements, []);
});
test('a file missing from storage answers 404 instead of a broken link', async () => {
  const p = portal(), at = await posted(p); delete p.files[at.path];
  assert.equal((await p.open(eli, 'x1')).status, 404);
});
test('an announcement without an attachment is saved exactly as before', async () => {
  const p = portal();
  assert.equal((await p.save(hal, [ann()])).status, 200);
  assert.deepEqual(Object.keys(p.support.announcements[0]), ['id', 'title', 'body', 'start', 'end', 'by', 'at']);
  assert.equal((await p.open(eli, 'x1')).status, 404);
});
test('the form offers the same types and size the server accepts', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'observances.jsx'), 'utf8');
  const list = (name) => [...new RegExp(`const ${name} = \\[([^\\]]*)\\]`).exec(src)[1].matchAll(/'(\w+)'/g)].map(m => m[1]);
  const server = fs.readFileSync(path.join(SHARED, 'announcement-files.js'), 'utf8');
  const keys = (name) => [...new RegExp(`const ${name} = \\{([^}]*)\\}`).exec(server)[1].matchAll(/(?:^|[,{\s])(\w+): /g)].map(m => m[1]);
  assert.deepEqual(list('ANN_PICTURES').sort(), keys('IMAGES').sort());
  assert.deepEqual(list('ANN_FILES').sort(), keys('DOCS').sort());
  assert.match(src, /const ANN_MAX = 10 \* 1024 \* 1024;/); assert.match(server, /MAX = 10 \* 1024 \* 1024/);
});
