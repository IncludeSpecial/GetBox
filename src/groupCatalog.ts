import { isStoreApp } from './i18n/helpers';
import { packageKey, type MergedApp } from './types';

/** Share the same lookup and buckets between navigation, shelves and search. */
export function groupCatalog(apps: MergedApp[]) {
  const storeApps: MergedApp[] = [];
  const indexApps: MergedApp[] = [];
  const favorites: MergedApp[] = [];
  const installed: MergedApp[] = [];
  const byCategory = new Map<string, MergedApp[]>();
  const appsByKey = new Map<string, MergedApp>();
  for (const app of apps) {
    appsByKey.set(packageKey(app.provider, app.id), app);
    if (app.isFavorite) favorites.push(app);
    if (app.isInstalled) installed.push(app);
    if (!isStoreApp(app)) {
      indexApps.push(app);
      continue;
    }
    storeApps.push(app);
    if (app.category) {
      const group = byCategory.get(app.category);
      if (group) group.push(app);
      else byCategory.set(app.category, [app]);
    }
  }
  return { storeApps, indexApps, favorites, installed, byCategory, appsByKey };
}
