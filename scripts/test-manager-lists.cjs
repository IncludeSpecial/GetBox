// node scripts/test-manager-lists.cjs — only in-memory CLI output and Scoop buckets.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { transformSync } = require('esbuild');

function provider(file, runtime, fileSystem) {
  const source = fs.readFileSync(path.join(__dirname, '../electron/providers', file + '.ts'), 'utf8');
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs' });
  const mocks = {
    'node:fs': fileSystem,
    'node:child_process': { execFile: () => assert.fail('Unexpected CLI call') },
    '../bootstrap/runtime.js': runtime,
    './cli-progress.js': {},
    './shell-args.js': { cleanQuery: (query) => query.trim() },
    './install-errors.js': {},
    '../updates/parse.js': {},
    '../paths.js': {},
  };
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', 'process', code)(
    mod, mod.exports, (id) => mocks[id] ?? require(id), { env: { SCOOP: 'system' } },
  );
  return mod.exports;
}

function chocolatey(version, output) {
  const calls = [];
  const { ChocolateyProvider } = provider('chocolatey', {
    getRuntimePaths: () => ({ chocolatey: 'bundled/choco.exe' }),
    testChocolatey: async () => ({ ok: !!version, version }),
    async runCmd(exe, args) {
      calls.push({ exe, args });
      if (typeof output === 'function') return output(args);
      if (output instanceof Error) throw output;
      return output;
    },
  }, { existsSync: () => true });
  return { manager: new ChocolateyProvider(), calls };
}

test('Chocolatey stops after a short popular page and parses only ID|version records', async () => {
  const { manager, calls } = chocolatey('2.5.1', [
    'Chocolatey v2.5.1', 'Name|Version', '', 'Warning: old source', '7zip|24.9.0',
    'Git.install|2.50.0.1', 'git.install|2.50.0.1', 'nodejs-lts|22.0.0-beta.3+build',
    'vlc 3.0.23 [Approved]', '--force|1.0', 'a&b|1.0', '|3.0', 'bad|', 'abc|1.0|2.0',
    '3 packages found.', 'See the log for details.',
  ].join('\r\n'));
  const rows = await manager.listAll();
  assert.deepEqual(rows.map(({ id, version }) => [id, version]), [
    ['7zip', '24.9.0'], ['Git.install', '2.50.0.1'], ['nodejs-lts', '22.0.0-beta.3+build'],
  ]);
  assert.ok(rows.every((row) => row.provider === 'chocolatey' && row.name === row.id));
  assert.equal(calls.length, 1);
  const [{ exe, args }] = calls;
  assert.equal(exe, 'bundled/choco.exe');
  assert.equal(args[0], 'search');
  for (const flag of ['--page=0', '--page-size=100', '--order-by=Popularity', '--limit-output']) {
    assert.ok(args.includes(flag));
  }
  assert.ok(!args.some((arg) => /^--(?:accept|source)|^-y$/.test(arg)));
});

test('Chocolatey supports legacy sorting, separate text searches and manager failures', async () => {
  const { manager, calls } = chocolatey('2.4.3', 'git|2.49.0\n1 package found.');
  assert.equal((await manager.listAll())[0].id, 'git');
  assert.ok(calls[0].args.includes('--order-by-popularity'));
  assert.deepEqual(await manager.search('  '), []);
  assert.equal((await manager.search('git')).length, 1);
  assert.deepEqual(calls[1].args.slice(0, 2), ['search', 'git']);
  const absent = chocolatey(undefined);
  assert.deepEqual(await absent.manager.listAll(), []);
  assert.equal(absent.calls.length, 0);
  const offline = chocolatey('2.5.0', new Error('offline'));
  await assert.rejects(offline.manager.listAll(), /offline/);
  assert.equal(offline.calls.length, 1);
});

function scoop(buckets, status = { ok: true, bundled: true }) {
  const root = status.bundled ? 'bundled' : 'system';
  const tree = { [root]: { buckets } };
  const lookup = (file) => file.split(path.sep).reduce((dir, key) => dir[key], tree);
  const stats = { reads: 0, pending: 0, max: 0 };
  const { ScoopProvider } = provider('scoop', {
    getRuntimePaths: () => ({ scoop: 'bundled' }),
    testScoop: async () => status,
  }, {
    promises: {
      async readdir(dir) {
        return Object.entries(lookup(dir)).map(([name, value]) => ({
          name,
          isFile: () => typeof value === 'string',
          isDirectory: () => value !== null && typeof value === 'object',
        }));
      },
      async lstat(file) {
        return { isFile: () => true, size: Buffer.byteLength(lookup(file)) };
      },
      async readFile(file) {
        stats.reads++;
        stats.max = Math.max(stats.max, ++stats.pending);
        await nextTurn();
        stats.pending--;
        return lookup(file);
      },
    },
  });
  return { manager: new ScoopProvider(), stats };
}

test('Scoop reads active modern and legacy buckets, sharing metadata with describe()', async () => {
  const manifest = JSON.stringify({ version: '2.0', description: 'Tool' });
  const buckets = {
    extras: { bucket: { 'git.json': manifest, tools: { 'curl.json': manifest } }, 'stray.json': manifest },
    main: { bucket: {
      'Git.json': '\uFEFF' + JSON.stringify({ version: '2.50.1', description: ['Version', 'control'], homepage: 'https://git-scm.com' }),
      'broken.json': '{', 'symlink.json': null, 'huge.json': ' '.repeat(600000), 'invalid.json': '{}',
      'config.json': '{"version":"1.0","settings":[]}',
      'problem&tool.json': manifest, 'package.json': manifest, '--help.json': manifest,
    } },
    old: { 'nodejs-lts.JSON': manifest, '.git': { 'ignored.json': manifest }, deprecated: { 'obsolete.json': manifest } },
  };
  const { manager, stats } = scoop(buckets);
  const rows = await manager.listAll();
  assert.deepEqual(rows.map(({ id, sourceUrl }) => [id, sourceUrl]), [
    ['Git', 'main'], ['curl', 'extras'], ['nodejs-lts', 'old'],
  ]);
  assert.equal(rows[0].version, '2.50.1');
  assert.equal(rows[0].description, 'Version control');
  assert.deepEqual(await manager.describe('main/git'), { description: 'Version control', homepage: 'https://git-scm.com' });
  assert.equal(stats.reads, 6);
  buckets.main.bucket['git-new.json'] = manifest;
  assert.ok((await manager.listAll()).some((row) => row.id === 'git-new'));
});

test('Scoop limits concurrent manifest reads and honors the active system installation', async () => {
  const files = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [
    `app${i}.json`, JSON.stringify({ version: 'nightly', description: 'Test' }),
  ]));
  const { manager, stats } = scoop({ main: { bucket: files } }, { ok: true, bundled: false });
  assert.equal((await manager.listAll()).length, 60);
  assert.ok(stats.max > 1 && stats.max <= 8);
  assert.deepEqual(await scoop({}, { ok: false }).manager.listAll(), []);
  assert.deepEqual(await scoop({}).manager.listAll(), []);
});

test('Chocolatey installed inventory uses local list semantics for each CLI generation', async () => {
  for (const version of ['v1.4.0', '2.5.0']) {
    const { manager, calls } = chocolatey(version, 'Chocolatey v2.5.0\nGit|2.50.0\n1 packages installed.');
    assert.deepEqual([...(await manager.listInstalled())], ['Git']);
    assert.equal(calls[0].args[0], 'list');
    assert.equal(calls[0].args.includes('--local-only'), version.startsWith('v1'));
  }
});

test('Chocolatey pages through popular packages and stops on a repeated or partial page', async () => {
  const page = (start, n = 100) => Array.from({ length: n }, (_, i) => 'app-' + (start + i) + '|1.0').join('\n');
  const pages = [page(0), page(99), page(199, 3)];
  const short = chocolatey('2.7.3', (args) => pages[Number(args[1].slice(7))]);
  const rows = await short.manager.listAll();
  assert.equal(rows.length, 202);
  assert.equal(rows.at(-1).id, 'app-201');
  assert.equal(short.calls.length, 3);
  assert.ok(short.calls.every(({ args }) => args.includes('--page-size=100')));
  const repeated = chocolatey('2.7.3', page(0));
  assert.equal((await repeated.manager.listAll()).length, 100);
  assert.equal(repeated.calls.length, 2);
  const large = chocolatey('2.7.3', (args) => page(Number(args[1].slice(7)) * 100));
  assert.equal((await large.manager.listAll()).length, 1000);
  assert.equal(large.calls.length, 10);
});
