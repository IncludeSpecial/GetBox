// Offline coverage of the catalog, bundle queue boundary and package index.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { transformSync } = require('esbuild');
const { latestManifest, toEntry } = require('./refresh-installers.cjs');

function load(file, mocks = {}) {
  const src = fs.readFileSync(path.join(__dirname, '../electron', file + '.ts'), 'utf8');
  const { code } = transformSync(src, { loader: 'ts', format: 'cjs' });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, (id) => mocks[id] ?? require(id));
  return mod.exports;
}

test('a bundle can queue a subset, never arbitrary, duplicate, installed or pending packages', () => {
  const { planProfileInstall } = load('catalog/profiles');
  const profile = { packages: ['one', 'two', 'three', 'four'].map((packageId) => ({ provider: 'catalog', packageId })) };
  const plan = (selected) => planProfileInstall(
    profile, selected,
    (provider, id) => ({ name: id.toUpperCase(), isInstalled: id === 'two' }),
    (provider, id) => id === 'three',
  );
  assert.deepEqual(plan(undefined).map((item) => item.name), ['ONE', 'FOUR']);
  assert.deepEqual(plan(['four', 'two', 'four']), [{ provider: 'catalog', packageId: 'four', name: 'FOUR' }]);
  assert.deepEqual(plan([]), []);
  for (const invalid of [null, 'one', ['one', 'unknown'], [1], [{}]]) assert.equal(plan(invalid), null);
  assert.equal(planProfileInstall(profile, ['one'], () => undefined, () => false), null);
});

test('all bundled profiles resolve their exact package IDs against the local catalog', () => {
  const { planProfileInstall } = load('catalog/profiles');
  const apps = new Map(require('../data/catalog.json').map((app) => [app.packageId, app]));
  for (const profile of require('../data/profiles.json')) {
    const jobs = planProfileInstall(profile, undefined, (provider, id) => apps.get(id), () => false);
    assert.deepEqual(jobs.map((job) => job.packageId), profile.packages.map((pkg) => pkg.packageId), profile.id);
  }
});

test('installation detection ignores short substrings and compares complete IDs case-insensitively', () => {
  const { createInstalledMatcher } = load('providers/types');
  const matches = createInstalledMatcher(new Set(['git', 'Mozilla.Firefox', 'vscode', 'go', 'vim']));
  assert.ok(matches('mozilla.firefox', 'Firefox'));
  assert.ok(matches('git', 'Git for Windows'));
  assert.ok(matches('code', 'Visual Studio Code'));
  for (const title of ['GitHub Desktop', 'GitKraken', 'Google Chrome', 'Neovim', 'Visual Studio Code Insiders']) {
    assert.equal(matches('another', title), false, title);
  }
});

test('version lookup preserves trailing zeros and requires the requested manifest hash', () => {
  const row = { id: 'Example.Tool', latest_version: '8.70' };
  const data = (hash) => Buffer.from('vD:\n  - v: 8.70\n    rP: manifests/tool.yaml\n    s256H: ' + hash);
  const hash = '1'.repeat(64);
  assert.deepEqual(latestManifest(data(hash), row), { v: '8.70', rP: 'manifests/tool.yaml', s256H: hash });
  assert.throws(() => latestManifest(data(hash), { ...row, latest_version: '8.7' }), /no manifest/);
  assert.throws(() => latestManifest(data('invalid'), row), /SHA256/);
});

test('direct installers require HTTPS and a hash, and dependencies are left to WinGet', () => {
  const hash = 'AB'.repeat(32);
  const entry = (overrides = {}, root = {}) => toEntry('Example.Tool', '1', {
    InstallerType: 'msi', Scope: 'machine', ...root,
    Installers: [{ Architecture: 'x64', InstallerUrl: 'https://example.org/setup.msi', InstallerSha256: hash, ...overrides }],
  });
  assert.equal(entry().sha256, hash.toLowerCase());
  assert.equal(entry().scope, 'machine');
  assert.equal(entry({ InstallerType: 'zip' }).direct, false);
  assert.equal(entry({ InstallerUrl: 'http://example.org/setup.msi' }).direct, false);
  assert.equal(entry({}, { Dependencies: { PackageDependencies: [{ PackageIdentifier: 'Vendor.Runtime' }] } }).direct, false);
  assert.throws(() => entry({ InstallerSha256: 'not-a-hash' }), /SHA256/);
  assert.throws(() => entry({ Architecture: 'arm64' }), /x64-compatible/);
});

test('WinGet inventory keeps its empty query and parses localized, full-width rows', async () => {
  const calls = [];
  const output = [
    '   -\rИмя         ИД         Версия',
    '---------------------------------',
    'My app      App.Tool   8.70',
    'Full Length Vendor.App 1.0',
    'Other       Bad…Id.X   1.0',
    '2 packages found.',
  ].join('\r\n');
  const { WingetProvider, parseWingetList } = load('providers/winget', {
    'node:child_process': {
      execFile(exe, args, opts, callback) {
        calls.push({ exe, args, opts });
        callback(null, { stdout: output });
      },
    },
    '../bootstrap/runtime.js': { getRuntimePaths: () => ({ winget: 'test/winget.exe' }) },
    './cli-progress.js': {}, './shell-args.js': {}, './install-errors.js': {}, '../updates/parse.js': {},
  });
  assert.deepEqual(parseWingetList('no results'), []);
  const rows = await new WingetProvider().listAll();
  assert.deepEqual(rows.map(({ name, id, version }) => [name, id, version]), [
    ['My app', 'App.Tool', '8.70'], ['Full Length', 'Vendor.App', '1.0'],
  ]);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, ['search', '--query', '', '--source', 'winget', '--disable-interactivity']);
  assert.equal(calls[0].opts.shell, undefined);
});

function indexFixture(previous, providers) {
  const files = new Map([['index.json', JSON.stringify(previous)]]);
  const api = load('index-builder', {
    'node:fs': {
      existsSync: (file) => files.has(file),
      readFileSync: (file) => files.get(file),
      mkdirSync() {},
      writeFileSync: (file, value) => files.set(file, value),
      renameSync(from, to) {
        assert.equal(from, 'index.json.tmp');
        files.set(to, files.get(from));
        files.delete(from);
      },
    },
    './paths.js': { getIndexPath: () => 'index.json' },
    './providers/registry.js': { getEnabledProviders: (ids) => ids.map((id) => providers[id]) },
    './store/settings.js': { getSettings: () => ({ language: 'en', enabledProviders: Object.keys(providers) }) },
    './providers/catalog.js': { loadCuratedCatalog: () => [{ packageId: 'new' }] },
  });
  return api;
}

test('refresh migrates stale catalogs, deduplicates and keeps only enabled managers’ last usable rows', async () => {
  const row = (provider, id) => ({ provider, id, name: id });
  const previous = Array.from({ length: 60 }, (_, i) => row('scoop', String(i)));
  previous.push(row('chocolatey', 'disabled'), row('winget', 'old'), null, { id: 'bad' });
  const manager = (id, rows) => ({ id, displayName: id, available: async () => ({ ok: true }), listAll: async () => rows });
  const index = indexFixture(previous, {
    winget: manager('winget', [row('winget', 'fresh'), row('winget', 'fresh')]),
    scoop: manager('scoop', []),
    catalog: manager('catalog', [row('catalog', 'new')]),
  });
  assert.equal(index.isIndexEmptyOrSmall(), true);
  const progress = [];
  const result = await index.buildIndex((message) => progress.push(message));
  assert.equal(result.ok, true);
  assert.equal(result.count, 62);
  assert.match(result.message, /Saved list: scoop/);
  assert.equal(progress.at(-1), result.message);
  const rows = index.loadIndexFromDisk();
  assert.deepEqual(rows.map((pkg) => pkg.id), ['new', ...previous.slice(0, 60).map((pkg) => pkg.id), 'fresh']);
  assert.equal(index.isIndexEmptyOrSmall(), false);
});
