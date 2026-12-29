import fs from 'node:fs';
import path from 'node:path';
import type { Package } from './providers/types.js';
import { getIndexPath } from './paths.js';
import { getEnabledProviders } from './providers/registry.js';
import { getSettings } from './store/settings.js';
import { loadCuratedCatalog } from './providers/catalog.js';

const CATEGORY_RULES: Array<{ pattern: RegExp; category: string }> = [
  { pattern: /chrome|firefox|edge|brave|opera|browser|safari/i, category: 'browsers' },
  { pattern: /git|node|python|java|docker|vscode|visual|studio|code|dev|npm|rust|go-lang|golang/i, category: 'dev' },
  { pattern: /game|steam|epic|minecraft|unity|unreal/i, category: 'games' },
  { pattern: /vlc|spotify|obs|discord|telegram|media|video|audio|music/i, category: 'media' },
  { pattern: /office|word|excel|libre|writer|calc/i, category: 'office' },
  { pattern: /keepass|password|security|vpn|antivirus|malware/i, category: 'security' },
  { pattern: /zip|7z|rar|archiver|everything|putty|util|tool/i, category: 'utils' },
];

export function categorizePackage(pkg: Package): string {
  if (pkg.category) return pkg.category;
  const haystack = `${pkg.id} ${pkg.name} ${pkg.description ?? ''}`;
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(haystack)) return rule.category;
  }
  return 'other';
}

export function loadIndexFromDisk(): Package[] {
  try {
    const p = getIndexPath();
    if (!fs.existsSync(p)) return [];
    const rows = JSON.parse(fs.readFileSync(p, 'utf-8')) as Package[];
    if (!Array.isArray(rows)) return [];
    return rows.filter((pkg) =>
      pkg && typeof pkg.provider === 'string' && typeof pkg.id === 'string' && pkg.id.trim() &&
      typeof pkg.name === 'string' && pkg.name.trim(),
    );
  } catch {
    return [];
  }
}

export function saveIndexToDisk(packages: Package[]): void {
  const p = getIndexPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const temp = p + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(packages));
  fs.renameSync(temp, p);
}

export function isIndexEmptyOrSmall(): boolean {
  const index = loadIndexFromDisk();
  if (index.length < 50) return true;
  // Also migrate indexes created before the expanded bundled catalog, even
  // if the previous Scoop bucket alone was large enough to pass the size check.
  if (!getSettings().enabledProviders.includes('catalog')) return false;
  const indexed = new Set(index.filter((pkg) => pkg.provider === 'catalog').map((pkg) => pkg.id));
  return loadCuratedCatalog().some((pkg) => !indexed.has(pkg.packageId));
}

export type IndexProgressCallback = (msg: string) => void;

export async function buildIndex(onProgress?: IndexProgressCallback): Promise<{ ok: boolean; count: number; message?: string }> {
  const settings = getSettings();
  const order = ['catalog', 'scoop', 'winget', 'chocolatey'];
  const enabled = settings.enabledProviders;
  const sortedIds = [
    ...order.filter((id) => enabled.includes(id)),
    ...enabled.filter((id) => !order.includes(id)),
  ];
  const providers = getEnabledProviders(sortedIds);
  const previous = loadIndexFromDisk();
  const en = settings.language === 'en';
  const unavailable: string[] = [];
  const fallback: string[] = [];

  // Independent sources can be slow. Preserve deterministic source order
  // while fetching concurrently, and keep each manager's last usable list.
  const batches = await Promise.all(providers.map(async (provider) => {
    onProgress?.(`${en ? 'Indexing' : 'Индексация'}: ${provider.displayName}…`);
    try {
      if ((await provider.available()).ok) {
        const rows = provider.listAll ? await provider.listAll() : await provider.search('');
        if (rows.length) return rows;
      }
    } catch (error) {
      console.warn('Index refresh failed for', provider.id, error);
    }
    const saved = previous.filter((pkg) => pkg.provider === provider.id);
    (saved.length ? fallback : unavailable).push(provider.displayName);
    return saved;
  }));

  const allPackages: Package[] = [];
  const seen = new Set<string>();
  for (const batch of batches) {
    for (const pkg of batch) {
      const key = `${pkg.provider}:${pkg.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      allPackages.push({ ...pkg, category: categorizePackage(pkg) });
    }
  }

  if (allPackages.length) saveIndexToDisk(allPackages);
  const count = allPackages.length;
  const message = [
    en ? `Indexed packages: ${count}` : `Пакетов в индексе: ${count}`,
    fallback.length && (en ? 'Saved list: ' : 'Из кэша: ') + fallback.join(', '),
    unavailable.length && (en ? 'Unavailable: ' : 'Недоступны: ') + unavailable.join(', '),
  ].filter(Boolean).join(' · ');
  onProgress?.(message);
  return { ok: count > 0, count, message };
}
