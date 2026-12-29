import { packageKey, type MergedApp, type SearchResult } from './types';

/** Display the local snapshot first and append later CLI hits without moving
 * existing cards under the pointer. The same app may have multiple sources. */
export function mergeSearch(
  query: string,
  localIds: string[] | null,
  live: SearchResult | null,
  indexed: MergedApp[],
  byKey: Map<string, MergedApp>,
  enabled?: string[],
): MergedApp[] {
  const q = query.trim().toLowerCase();
  if (!q || (!localIds && !live)) return [];
  const out: MergedApp[] = [];
  const seen = new Set<string>();
  const add = (app: MergedApp) => {
    if (enabled && !enabled.includes(app.provider)) return;
    const key = packageKey(app.provider, app.id.toLowerCase());
    if (!seen.has(key)) {
      seen.add(key);
      out.push(app);
    }
  };
  for (const id of localIds ?? []) {
    const app = byKey.get(packageKey('catalog', id));
    if (app) add(app);
  }
  const matching: MergedApp[] = [];
  for (const app of indexed) {
    const name = app.name.toLowerCase();
    const id = app.id.toLowerCase();
    if (name === q || id === q) add(app);
    else if (q.length > 1 && (name.includes(q) || id.includes(q))) matching.push(app);
  }
  for (const app of matching) add(app);
  for (const pkg of live?.results ?? []) {
    add(byKey.get(packageKey(pkg.provider, pkg.id)) ?? { ...pkg, isInstalled: false, isFavorite: false });
  }
  return out;
}
