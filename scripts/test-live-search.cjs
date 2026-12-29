// node scripts/test-live-search.cjs — real search code with in-memory cache and providers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { transformSync } = require('esbuild');

function loadModule(file, imports) {
  const source = fs.readFileSync(path.join(__dirname, '../electron', file), 'utf8');
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs' });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, (id) => imports[id] ?? require(id));
  return mod.exports;
}

function loadSearch(providers, enabledProviders = ['catalog', 'winget']) {
  const cache = new Map();
  const imports = {
    'node:fs': {
      existsSync: (key) => cache.has(key),
      readFileSync: (key) => cache.get(key),
      mkdirSync() {},
      writeFileSync: (key, value) => cache.set(key, value),
    },
    './paths.js': { getSearchCacheDir: () => 'virtual' },
    './providers/types.js': { packageKey: (provider, id) => `${provider}:${id}` },
    './providers/registry.js': { getEnabledProviders: () => providers },
    './store/settings.js': { getSettings: () => ({ enabledProviders }) },
  };
  return loadModule('search-cache.ts', imports).searchPackages;
}

const available = async () => ({ ok: true });
const failed = async () => { throw new Error('offline'); };
const offline = [{ available: async () => ({ ok: false }) }, { available: failed }, { available, search: failed }];
const noMatches = { available, search: async () => [] };
const item = { provider: 'catalog', id: 'tool', name: 'Tool' };

test('one successful empty search is enough to report no matches', async () => {
  const search = loadSearch([...offline, noMatches]);
  assert.deepEqual(await search('unknown'), { results: [], fromCache: false, stale: false });
});

test('no active provider answered and there is no cache', async () => {
  for (const providers of [offline, []]) {
    const search = loadSearch(providers);
    assert.deepEqual(await search('unknown'), { results: [], fromCache: false, stale: true });
    assert.deepEqual(await search('  '), { results: [], fromCache: false, stale: false });
  }
});

test('provider failures cannot hide live results and empty searches preserve the fallback', async () => {
  const providers = [...offline, { available, search: async () => [item, item] }];
  const search = loadSearch(providers);
  assert.deepEqual(await search('Tool'), { results: [item], fromCache: false, stale: false });
  const fallback = { results: [item], fromCache: true, stale: true };
  providers.pop();
  assert.deepEqual(await search(' tool '), fallback);
  providers.push(noMatches);
  assert.deepEqual(await search('TOOL'), fallback);
});

function catalogFixture(input) {
  const files = input ?? {
    'catalog.json': [
      { id: 'mail', packageId: 'mail', name: 'Google Mail', category: 'comms', features: [], description: 'Почта', keywords: ['studio'] },
      {
        id: 'code-card', packageId: 'vscode', name: 'Visual Studio Code', category: 'dev',
        description: 'Редактор кода', descriptionEn: 'Fast editing',
        keywords: ['студия', 'open-source'], features: ['Отладчик'], featuresEn: ['C++', 'C#', 'Git support'],
      },
      { id: 'art', packageId: 'art', name: 'Paint.NET', category: 'photo', features: [], description: 'Фото и инструмент для записи экрана' },
    ],
    'categories.json': { dev: 'Разработка' },
    'categories.en.json': { dev: 'Development' },
    'winget-map.json': { 'code-card': 'Microsoft.VisualStudioCode' },
    'installers.json': { art: { wingetId: 'dotPDN.PaintDotNet', direct: false } },
  };
  const api = loadModule('providers/catalog.ts', {
    'node:fs': { readFileSync: (file) => JSON.stringify(files[path.basename(file)]) },
    '../paths.js': { getDataDir: () => 'virtual' },
    '../catalog/search.js': loadModule('catalog/search.ts', {}),
    './install-errors.js': {},
    './cli-progress.js': {},
  });
  return { files, provider: new api.CatalogProvider(), invalidate: api.invalidateCatalogCache };
}

test('bilingual metadata, aliases and provider IDs resolve to the original catalog package', async () => {
  const { provider } = catalogFixture();
  for (const query of [
    'разработка', 'Development', 'VS Code', 'code.card', 'VisualStudioCode', 'Microsoft.VisualStudioCode',
    'отладчик СТУДИЯ', 'fast редактор', 'Git development', 'opensource', 'open source', 'C++', 'C#',
  ]) {
    assert.deepEqual((await provider.search(query)).map((row) => row.id), ['vscode'], query);
  }
  for (const query of ['paint-net', 'paint net', 'paintnet', 'dotPDN.PaintDotNet', 'запись экрана', 'фото и запись']) {
    assert.deepEqual((await provider.search(query)).map((row) => row.id), ['art'], query);
  }
  assert.deepEqual((await provider.search('studio')).map((row) => row.id), ['vscode', 'mail']);
  for (const query of ['AI', 'Go', 'разработка paint', 'C++ почта', '---', 'и', 'для']) {
    assert.deepEqual(await provider.search(query), [], query);
  }
});

test('a catalog revision discards old matches while offline managers retain their fallback', async () => {
  const { files, provider, invalidate } = catalogFixture();
  const external = { ...item, id: 'External.Tool', provider: 'winget' };
  const providers = [provider, { id: 'winget', available, search: async () => [external] }];
  const enabled = ['catalog', 'winget'];
  const search = loadSearch(providers, enabled);
  assert.deepEqual((await search('студия')).results.map((row) => row.id), ['vscode', external.id]);
  files['catalog.json'][1].keywords = ['сборщик'];
  files['categories.en.json'].dev = 'Programming';
  invalidate();
  providers[1].search = failed;
  assert.deepEqual(await search('студия'), { results: [external], fromCache: true, stale: true });
  assert.equal((await search('programming сборщик')).results[0].id, 'vscode');
  enabled.pop();
  providers.pop();
  assert.deepEqual(await search('студия'), { results: [], fromCache: false, stale: false });
});

function bundledCatalog() {
  const files = {};
  for (const name of ['catalog', 'categories', 'categories.en', 'winget-map', 'installers']) {
    files[name + '.json'] = require('../data/' + name + '.json');
  }
  return catalogFixture(files);
}

test('bundled cards rank first for exact names and IDs and match their keywords and both category labels', async () => {
  const { provider, files } = bundledCatalog();
  const expected = new Map();
  const first = new Map();
  for (const card of files['catalog.json']) {
    const identifiers = [card.name, card.id, card.packageId, files['winget-map.json'][card.id]];
    for (const query of identifiers) {
      if (query && !first.has(query)) first.set(query, card.packageId);
    }
    for (const query of [
      ...identifiers, ...(card.keywords ?? []),
      files['categories.json'][card.category], files['categories.en.json'][card.category],
    ]) {
      if (!query) continue;
      if (!expected.has(query)) expected.set(query, []);
      expected.get(query).push(card.packageId);
    }
  }
  for (const [query, ids] of expected) {
    const rows = await provider.search(query);
    if (first.has(query)) assert.equal(rows[0]?.id, first.get(query), query);
    const found = new Set(rows.map((row) => row.id));
    for (const id of ids) assert.ok(found.has(id), `Missing ${id} for "${query}"`);
  }
});

test('short names, localized categories and mixed spellings avoid accidental matches', async () => {
  const { provider, files } = bundledCatalog();
  const ids = async (query) => (await provider.search(query)).map((row) => row.id);
  for (const [query, category] of [['база данных', 'data'], ['игры', 'games']]) {
    const grouped = files['catalog.json'].filter((card) => card.category === category).map((card) => card.packageId);
    assert.deepEqual((await ids(query)).slice(0, grouped.length), grouped, query);
  }
  assert.deepEqual(await ids('база данных'), await ids('базы данных'));
  assert.deepEqual(await ids('3д'), await ids('3D'));
  for (const [query, first] of [
    ['чат гпт', 'chatgpt'], ['питон', 'python'], ['вс код', 'vscode'], ['telegram', 'telegram'],
    ['r', 'r-lang'], ['Git.Git', 'git'],
  ]) assert.equal((await ids(query))[0], first, query);
  assert.ok(!(await ids('r')).includes('crystaldiskinfo'));
  assert.ok(!(await ids('obs')).includes('greenshot'));
  assert.ok(!(await ids('vpn')).includes('mullvad-browser'));
});
