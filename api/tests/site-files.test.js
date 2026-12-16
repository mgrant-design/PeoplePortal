/* Only the site's own files are uploaded to the website (the "Gather the site's files"
   step in the deploy workflow). This fails when a file or folder appears in the repo that
   the list doesn't account for, so nothing reaches the public site by accident. */
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const WORKFLOW = path.join(ROOT, '.github', 'workflows', 'azure-static-web-apps-nice-mud-064dd7610.yml');

const SITE_FILE = /\.(html|js|jsx|css)$/;
const SITE_EXTRA = ['staticwebapp.config.json', 'version.json'];
const SITE_FOLDERS = ['chat-card'];
/* in the repo, never on the site */
const NOT_SITE_FILES = ['.gitignore', 'gitignore', '.thumbnail'];
const NOT_SITE_FOLDERS = ['.git', '.github', 'api', 'node_modules', 'site'];

test('every file and folder at the top of the repo is either uploaded to the site or kept off it on purpose', () => {
  const unknown = fs.readdirSync(ROOT, { withFileTypes: true }).filter(d => d.isDirectory()
    ? !SITE_FOLDERS.includes(d.name) && !NOT_SITE_FOLDERS.includes(d.name)
    : !SITE_FILE.test(d.name) && !SITE_EXTRA.includes(d.name) && !NOT_SITE_FILES.includes(d.name)).map(d => d.name);
  assert.deepEqual(unknown, []);
});
test('the deploy uploads only the gathered folder, and gathers exactly the site files', () => {
  const wf = fs.readFileSync(WORKFLOW, 'utf8');
  assert.match(wf, /app_location: "site"/);
  assert.ok(wf.includes('cp -- *.html *.js *.jsx *.css staticwebapp.config.json version.json site/'));
  for (const f of SITE_FOLDERS) assert.ok(wf.includes(`cp -r ${f} site/`), f);
});
