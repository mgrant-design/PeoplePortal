/* The server's libraries must load on the Node version the live site runs. */
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const API = path.join(__dirname, '..'); const ROOT = path.join(API, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(API, 'package.json'), 'utf8'));
const runtime = Number(/node:(\d+)/.exec(JSON.parse(fs.readFileSync(path.join(ROOT, 'staticwebapp.config.json'), 'utf8')).platform.apiRuntime)[1]);

test('every library the server lists is one its code loads', () => {
  const code = fs.readdirSync(API, { withFileTypes: true }).filter(d => d.isDirectory() && !['node_modules', 'tests'].includes(d.name))
    .flatMap(d => fs.readdirSync(path.join(API, d.name)).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(path.join(API, d.name, f), 'utf8'))).join('\n');
  for (const name of Object.keys(pkg.dependencies)) assert.ok(code.includes(`require('${name}')`), name + ' is listed but never loaded');
});
test('the library versions are fixed by a lock file, and each one allows the live site\'s Node version', () => {
  const lock = JSON.parse(fs.readFileSync(path.join(API, 'package-lock.json'), 'utf8'));
  const tooNew = Object.entries(lock.packages).filter(([name, p]) => {
    const m = /^>=\s*(\d+)/.exec((p.engines && p.engines.node) || '');
    return name && m && Number(m[1]) > runtime;
  }).map(([name, p]) => `${name.replace(/^.*node_modules\//, '')}@${p.version} needs Node ${p.engines.node}`);
  assert.deepEqual(tooNew, []);
});
test('a build installs exactly the locked versions on the live Node version and checks each library loads before anything is deployed', () => {
  const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'azure-static-web-apps-nice-mud-064dd7610.yml'), 'utf8');
  assert.match(wf, new RegExp(`node-version: '?${runtime}'?`));
  assert.match(wf, /npm ci/);
  const check = wf.indexOf('Check the API libraries load'), deploy = wf.indexOf('Build And Deploy');
  assert.ok(check > 0 && check < deploy);
  for (const name of Object.keys(pkg.dependencies)) assert.ok(wf.includes(`require('${name}')`), name);
});
test('installed libraries are never committed', () => {
  assert.match(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8'), /^node_modules\/?$/m);
});
test('every deploy compiles each screen file, and runs the tests, before anything goes live', () => {
  const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'azure-static-web-apps-nice-mud-064dd7610.yml'), 'utf8');
  const deploy = wf.indexOf('Build And Deploy');
  const compile = wf.indexOf('Compile the screens'), tests = wf.indexOf('Run the tests');
  assert.ok(compile > 0 && compile < deploy, 'compile step before the deploy');
  assert.ok(tests > 0 && tests < deploy, 'test step before the deploy');
  assert.match(wf, /@babel\/core@7/); assert.match(wf, /@babel\/preset-react@7/);
});

test('the server asks for exactly the live site\'s Node major, so the build cannot choose a newer one', () => {
  /* The Azure build chooses the API's Node itself. On 2026-12-15 it began building with Node 22 while the
     site's apiRuntime still said node:18, and every /api address answered 500. The runtime setting, the
     server's engines range and the workflow's Node now all name the same major. */
  const lock = JSON.parse(fs.readFileSync(path.join(API, 'package-lock.json'), 'utf8'));
  assert.equal(pkg.engines.node, `${runtime}.x`);
  assert.equal(lock.packages[''].engines.node, `${runtime}.x`);
});

test('package.json names no entry file that is missing', () => {
  /* The Azure Functions worker loads the file named by "main" as the app's entry point and fails every
     function with "Worker was unable to load entry point" when it does not exist. This API is one folder
     per function with a function.json, so it has no root entry file and no "main". From 2026-12-15 every
     /api address answered 500 for this reason. */
  assert.ok(!pkg.main || fs.existsSync(path.join(API, pkg.main)), `package.json "main" points to ${pkg.main}, which does not exist`);
});
