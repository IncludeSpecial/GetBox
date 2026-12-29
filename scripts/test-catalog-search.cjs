// node scripts/test-catalog-search.cjs — real React hooks, no Electron, providers or network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { createRequire } = require('node:module');
const { transformSync } = require('esbuild');
const { act, createElement, StrictMode, useState } = require('react');
const { createRoot } = require('react-dom/client');

// Only the hook's debounce clock is virtual. React's own scheduler is untouched.
const timers = new Set();
function schedule(callback, delay) {
  assert.ok(delay > 0);
  timers.add(callback);
  return callback;
}
function flushTimers() {
  act(() => {
    for (const callback of [...timers]) {
      if (timers.delete(callback)) callback();
    }
  });
}
function load(file) {
  const filename = path.join(__dirname, '../src', file);
  const source = fs.readFileSync(filename, 'utf8');
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs' });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', 'setTimeout', 'clearTimeout', code)(
    mod, mod.exports, (id) => id === './types' ? load('types.ts') : createRequire(filename)(id), schedule, (callback) => timers.delete(callback),
  );
  return mod.exports;
}
const { useCatalogSearch } = load('useCatalogSearch.ts');
const { usePackageFilter } = load('catalogFilter.ts');
const { translations } = load('i18n/translations.ts');

function mount(t) {
  // The component renders null, so the root only needs event and focus stubs.
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const requests = [];
  const local = [];
  const document = { nodeType: 9, addEventListener() {}, removeEventListener() {} };
  globalThis.window = document.defaultView = {
    document, HTMLIFrameElement: class {},
    getbox: {
      searchLocal: (query) => new Promise((resolve) => local.push({ query, resolve })),
      search: (query) => new Promise((resolve, reject) => requests.push({ query, resolve, reject })),
    },
  };
  const root = createRoot({
    nodeType: 1, tagName: 'DIV', ownerDocument: document, addEventListener() {}, removeEventListener() {},
  });
  const ui = {
    requests, local,
    change: (query) => act(() => ui.handleSearchChange(query)),
    submit: () => act(() => ui.handleSearchSubmit()),
    navigate: (view) => act(() => { ui.setView(view); ui.resetSearch(); }),
    render: (props) => act(() => root.render(createElement(StrictMode, null, createElement(Harness, props)))),
  };
  function Harness({ apps = [], filter = '', active = false, source = '', locale = 'ru' }) {
    const [view, setView] = useState('favorites');
    const search = useCatalogSearch(view, setView, translations[locale]);
    const matches = usePackageFilter(apps, filter, active, source);
    Object.assign(ui, { view, setView, matches }, search);
    return null;
  }
  t.after(() => {
    act(() => root.unmount());
    delete globalThis.window;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    assert.equal(timers.size, 0, 'unmount must discard the pending debounce');
  });
  ui.render({});
  return ui;
}

test('debounce, immediate submit, duplicate Enter and unmount', (t) => {
  const ui = mount(t);
  ui.change('   ');
  ui.submit();
  assert.equal(ui.view, 'favorites');
  ui.change('s');
  ui.change('st');
  ui.change(' sta ');
  assert.equal(ui.requests.length, 0);
  flushTimers();
  assert.equal(ui.view, 'search');
  assert.ok(ui.searchPending);
  ui.change('steam');
  ui.submit();
  ui.change('  steam  ');
  ui.submit();
  flushTimers();
  assert.deepEqual(ui.requests.map((r) => r.query), ['sta', 'steam']);
  ui.change('cancel on unmount');
  assert.equal(timers.size, 1);
});

test('stale responses cannot replace newer results, even during debounce', async (t) => {
  const ui = mount(t);
  ui.change('a');
  ui.submit();
  ui.change('ab');
  await act(async () => ui.requests[0].resolve({ results: [{ id: 'old' }] }));
  assert.equal(ui.searchResults, null);
  assert.ok(ui.searchPending);
  flushTimers();
  ui.change('abc');
  ui.submit();
  const latest = { results: [{ id: 'abc' }], fromCache: true, stale: true };
  await act(async () => ui.requests[2].resolve(latest));
  await act(async () => ui.requests[1].reject(new Error('late failure')));
  assert.equal(ui.searchResults, latest);
  assert.equal(ui.searchFailed, false);
  assert.equal(ui.searchBadge, translations.ru.search.stale);
  ui.render({ locale: 'en' });
  assert.equal(ui.searchBadge, translations.en.search.stale);
  ui.change('');
  assert.equal(ui.view, 'favorites');
  assert.equal(ui.searchBadge, undefined);
});

test('navigation cancels scheduled searches and ignores in-flight replies', async (t) => {
  const ui = mount(t);
  ui.change('first');
  ui.navigate('catalog');
  flushTimers();
  assert.equal(ui.requests.length, 0);
  ui.change('second');
  ui.submit();
  ui.navigate('settings');
  await act(async () => ui.requests[0].resolve({ results: [{ id: 'second' }] }));
  assert.equal(ui.view, 'settings');
  assert.equal(ui.searchQuery, '');
  assert.equal(ui.searchResults, null);
  assert.equal(ui.searchPending, false);
});

test('retry distinguishes failed IPC and unavailable providers from a successful empty search', async (t) => {
  const ui = mount(t);
  ui.change('example');
  ui.submit();
  await act(async () => ui.requests[0].reject(new Error('IPC failed')));
  assert.ok(ui.searchFailed);
  assert.equal(ui.searchPending, false);
  ui.submit();
  assert.ok(ui.searchPending);
  await act(async () => ui.requests[1].resolve({ results: [], fromCache: false, stale: true }));
  assert.ok(ui.searchFailed);
  assert.equal(ui.searchResults, null);
  ui.submit();
  await act(async () => ui.requests[2].resolve({ results: [], fromCache: false, stale: false }));
  assert.equal(ui.searchFailed, false);
  assert.equal(ui.searchPending, false);
  assert.deepEqual(ui.searchResults.results, []);
});

test('package filter preserves the index, reuses matches and updates on index changes', (t) => {
  const ui = mount(t);
  const a = { id: 'org.first', name: 'Alpha' };
  const b = { id: 'org.second', name: 'Beta' };
  const apps = Object.freeze([b, a]);
  ui.render({ apps, active: false });
  assert.deepEqual(ui.matches, []);
  ui.render({ apps, active: true });
  assert.deepEqual(ui.matches, [a, b]);
  ui.render({ apps, active: true, filter: '  PHa ' });
  assert.deepEqual(ui.matches, [a]);
  const previous = ui.matches;
  ui.render({ apps, active: true, filter: 'pha' });
  assert.equal(ui.matches, previous);
  ui.render({ apps, active: true, filter: 'ORG.SeC' });
  assert.deepEqual(ui.matches, [b]);
  ui.render({ apps: [a], active: true, filter: 'ORG.SeC' });
  assert.deepEqual(ui.matches, []);
});

test('source selector filters matching IDs and can be cleared without losing the query', (t) => {
  const ui = mount(t);
  const a = { provider: 'scoop', id: 'editor', name: 'Editor' };
  const b = { provider: 'winget', id: 'Org.Editor', name: 'Editor Pro' };
  const apps = [b, a];
  const base = { apps, active: true, filter: 'EDITOR' };
  ui.render({ ...base, source: 'winget' });
  assert.deepEqual(ui.matches, [b]);
  ui.render({ ...base, source: 'scoop' });
  assert.deepEqual(ui.matches, [a]);
  ui.render(base);
  assert.deepEqual(ui.matches, [a, b]);
});

test('local matches arrive while CLI calls are pending, and stale snapshots are dropped', async (t) => {
  const ui = mount(t);
  ui.change('fire');
  ui.submit();
  const first = ui.local[0];
  ui.change('чат гпт');
  ui.submit();
  await act(async () => ui.local[1].resolve(['chatgpt']));
  assert.deepEqual(ui.localMatches, ['chatgpt']);
  assert.ok(ui.searchPending);
  await act(async () => first.resolve(['firefox']));
  assert.deepEqual(ui.localMatches, ['chatgpt']);
  await act(async () => ui.requests[1].reject(new Error('offline')));
  assert.ok(ui.searchFailed);
  assert.deepEqual(ui.localMatches, ['chatgpt']);
  ui.navigate('home');
  assert.equal(ui.localMatches, null);
});

test('local and live results keep stable order, skip duplicates and honor source preferences', () => {
  const { mergeSearch } = load('mergeSearch.ts');
  const app = (provider, id, name) => ({ provider, id, name, isFavorite: true });
  const curated = app('catalog', 'code', 'VS Code');
  const exact = app('scoop', 'code', 'code');
  const raw = app('winget', 'Org.Code', 'Code App');
  const liveHit = app('winget', 'New.Code', 'New Code');
  const byKey = new Map([['catalog:code', curated], ['winget:Org.Code', raw]]);
  const live = { results: [curated, { ...raw, id: 'org.code' }, liveHit] };
  const search = (results, sources) => mergeSearch(' code ', ['code'], results, [raw, exact], byKey, sources);
  assert.deepEqual(search(null), [curated, exact, raw]);
  assert.deepEqual(search(live).map((a) => a.id), ['code', 'code', 'Org.Code', 'New.Code']);
  assert.deepEqual(search(live, ['catalog']), [curated]);
  assert.equal(search(live)[2], raw);
});
