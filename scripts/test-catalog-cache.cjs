// Exercise the real Electron merge code against a virtual index. No user files or providers.
// Run with node scripts/test-catalog-cache.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');

const root = path.join(__dirname, '..');
const data = path.join(root, 'data');
const curated = require('../data/catalog.json');
const packages = Array.from({ length: 3000 }, (_, i) => ({
  provider: 'winget', id: `Example.App${i}`, name: `Example Application ${i}`,
}));
packages[1].name = 'Visual Studio Code';
packages[2].name = 'Git';
packages[3].name = 'Node.js';
packages[4].name = 'Ёлка-Тест';
packages.push({ provider: curated[0].provider, id: curated[0].packageId, name: 'duplicate' });
let index = JSON.stringify(packages);
let indexReads = 0;
let metaProbes = 0;
let dataReads = 0;
const stubs = {
  electron: { app: { getAppPath: () => root, getPath: () => root } },
  'electron-store': class {
    constructor({ defaults }) { this.state = defaults; }
    get(key) { return this.state[key]; }
    set(key, value) { this.state[key] = value; }
  },
  'node:fs': {
    existsSync(file) {
      if (file.endsWith('package-index.json') || file === path.join(data, 'icons')) return true;
      if (file.includes('web-meta')) metaProbes++;
      return false;
    },
    readdirSync(dir) {
      assert.equal(dir, path.join(data, 'icons'));
      return fs.readdirSync(dir);
    },
    readFileSync(file) {
      if (file.endsWith('package-index.json')) {
        indexReads++;
        return index;
      }
      assert.equal(path.dirname(file), data);
      dataReads++;
      return fs.readFileSync(file, 'utf8');
    },
    mkdirSync() {},
    writeFileSync() {},
  },
};

const bundle = buildSync({
  stdin: {
    contents: `
      export * from './catalog/merge.ts';
      export { warmMetaCacheFromDisk, saveMetaEntry } from './enrich/meta-cache.ts';
      export { toggleFavorite } from './store/favorites.ts';
    `,
    resolveDir: path.join(root, 'electron'),
  },
  bundle: true, write: false, format: 'cjs', platform: 'node', external: Object.keys(stubs),
  define: { 'import.meta.url': JSON.stringify(require('node:url').pathToFileURL(__filename).href) },
});
const mod = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(
  mod, mod.exports, (id) => stubs[id] ?? require(id),
);
const api = mod.exports;
api.warmMetaCacheFromDisk();
metaProbes = 0;
const installed = new Set(Array.from({ length: 150 }, (_, i) => `Installed.Tool-${i}`));
for (const id of ['Example.App0', 'vscode', 'git', 'node', 'Ёлка']) installed.add(id);
api.setInstalledSet(installed);
const samples = [];
for (let i = 0; i < 5; i++) {
  api.invalidateCatalog('index');
  const start = performance.now();
  api.getCatalog();
  samples.push(performance.now() - start);
}
const median = samples.sort((a, b) => a - b)[2];
console.log(`5 full merges, 3000 packages, 155 installed: median ${median.toFixed(1)} ms, ${indexReads} index reads, ${metaProbes} metadata probes`);
assert.equal(indexReads, 5);
assert.equal(metaProbes, 0);

const reads = dataReads;
const catalog = api.getCatalog();
const find = (i) => api.findApp('winget', packages[i].id);
assert.equal(catalog.apps.length, curated.length + 3000);
assert.equal(catalog.apps[0].name, curated[0].name);
assert.equal(catalog.apps[0].version, require('../data/installers.json')[curated[0].id].version);
assert.ok(catalog.apps.slice(0, curated.length).every((a) => a.iconUrl?.startsWith('getbox-media://local/')));
assert.deepEqual([0, 1, 2, 3, 4, 5].map(i => find(i).isInstalled), [true, true, false, true, false, false]);
assert.equal(dataReads, reads, 'cache hits must not re-read auxiliary JSON');

api.saveMetaEntry({ slug: curated[0].id, iconUrl: 'new-icon', complete: true, fetchedAt: 1 });
api.invalidateCatalog('curated');
assert.equal(api.getCatalog().apps[0].iconUrl, 'new-icon');
assert.equal(find(0), catalog.apps[curated.length], 'curated updates should retain provider rows');
assert.equal(find(2999), catalog.apps.at(-1), 'the last provider package should keep its position');
assert.equal(indexReads, 5, 'curated updates must not re-read the package index');

api.toggleFavorite('winget', packages[5].id);
api.setInstalledSet(new Set([packages[5].id]));
api.invalidateCatalog('curated');
assert.equal(find(5).isFavorite, true);
assert.equal(find(5).isInstalled, true);
assert.equal(find(0).isInstalled, false);

index = '[]';
api.invalidateCatalog('index');
api.invalidateCatalog('curated');
assert.equal(api.getCatalog().apps.length, curated.length);
console.log('Catalog cache checks passed');
