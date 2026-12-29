import { useMemo } from 'react';
import type { MergedApp } from './types';

/** Sort once per index revision and only while the package browser is open. */
export function usePackageFilter(indexApps: MergedApp[], filter: string, active: boolean, source = '') {
  const rows = useMemo(() => {
    if (!active) return [];
    return indexApps
      .map((app) => ({ app, name: app.name.toLowerCase(), id: app.id.toLowerCase() }))
      .sort((a, b) => a.app.name.localeCompare(b.app.name));
  }, [indexApps, active]);

  const query = filter.trim().toLowerCase();
  return useMemo(() => {
    const matches: MergedApp[] = [];
    for (const { app, name, id } of rows) {
      if (source && app.provider !== source) continue;
      if (!query || name.includes(query) || id.includes(query)) matches.push(app);
    }
    return matches;
  }, [rows, query, source]);
}
