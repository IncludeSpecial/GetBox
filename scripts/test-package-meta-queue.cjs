// node scripts/test-package-meta-queue.cjs — exercise the real queue without network, CLI or disk writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { test } = require('node:test');
const { transformSync } = require('esbuild');

test('every package is skipped explicitly or receives a terminal metadata update', async () => {
  const entries = new Map();
  const calls = [];
  const updates = [];
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const provider = {
    id: 'winget',
    async describe(id) {
      calls.push(id);
      await gate;
      if (id === 'broken') throw new Error('provider failed');
      return { description: id };
    },
  };
  const imports = {
    '../providers/registry.js': { getAllProviders: () => [provider] },
    './icon-index.js': {},
    './icons.js': {},
    './meta-cache.js': {
      getMetaFromMemory: (slug) => entries.get(slug),
      localIconUrl: () => 'local-icon',
      saveMetaEntry(entry) {
        if (entry.description === 'unwritable') throw new Error('disk full');
        entries.set(entry.slug, entry);
      },
    },
  };
  const source = fs.readFileSync(path.join(__dirname, '../electron/enrich/package-meta.ts'), 'utf8');
  const { code } = transformSync(source, { loader: 'ts', format: 'cjs' });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, (id) => imports[id]);
  const { enqueuePackageMeta, onPackageMetaUpdate, packageMetaSlug } = mod.exports;
  onPackageMetaUpdate((batch) => updates.push(...batch));
  const enqueue = (...ids) => enqueuePackageMeta(ids.map((id) => ({ id, name: id, provider: 'winget' })));

  entries.set(packageMetaSlug('winget', 'cached'), { complete: true });
  entries.set(packageMetaSlug('winget', 'recent'), { complete: false, fetchedAt: Date.now() });
  entries.set(packageMetaSlug('winget', 'expired'), { complete: false, fetchedAt: 0 });
  assert.deepEqual(enqueue('cached', 'recent', 'cached'), ['winget:cached', 'winget:recent']);
  assert.deepEqual(enqueue('old', 'expired', 'broken'), []);
  assert.deepEqual(enqueue('broken', 'expired'), []);
  assert.deepEqual(calls, ['broken', 'expired'], 'in-flight requests must be shared');

  const many = Array.from({ length: 300 }, (_, i) => String(i));
  assert.deepEqual(enqueue(...many, 'unwritable'), ['winget:old', 'winget:0']);
  release();
  await nextTurn();
  assert.equal(updates.length, 302);
  assert.equal(new Set(updates.map((item) => item.id)).size, 302);
  assert.ok(!calls.includes('old') && !calls.includes('0'));
  for (const id of ['broken', 'unwritable']) {
    assert.deepEqual(updates.find((item) => item.id === id), { id, provider: 'winget' });
  }
  assert.equal(updates.find((item) => item.id === 'expired').description, 'expired');
  assert.deepEqual(enqueue('expired', 'old', 'broken'), ['winget:expired']);
  await nextTurn();
  assert.equal(updates.length, 304, 'evicted and failed requests must be eligible for retry');
});
