import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { packageKey, type MergedApp } from './types';

type SetApps = Dispatch<SetStateAction<MergedApp[]>>;
interface Metadata { iconUrl?: string; description?: string }

function applyMetadata(app: MergedApp, meta: Metadata, pending = false) {
  const iconUrl = meta.iconUrl ?? app.iconUrl;
  const enrichedDescription = meta.description ?? app.enrichedDescription;
  if (app.iconUrl === iconUrl && app.enrichedDescription === enrichedDescription &&
      !!app.metaPending === pending) return app;
  return { ...app, iconUrl, enrichedDescription, metaPending: pending };
}

/** A batch can arrive after a catalog switch. Only copy rows which actually changed. */
function patchRows(setApps: SetApps, updates: Map<string, Metadata>, pending = false) {
  if (!updates.size) return;
  setApps((apps) => {
    let next: MergedApp[] | undefined;
    apps.forEach((app, index) => {
      const match = updates.get(packageKey(app.provider, app.id));
      if (!match) return;
      const updated = applyMetadata(app, match, pending);
      if (updated === app) return;
      next ??= apps.slice();
      next[index] = updated;
    });
    return next ?? apps;
  });
}

export function useVisibleMetadata(setApps: SetApps) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const requested = useRef(new Set<string>());
  useEffect(() => {
    const unsubscribe = window.getbox.onPackageMeta((updates) => {
      patchRows(setApps, new Map(updates.map((u) => [packageKey(u.provider, u.id), u])));
    });
    return () => {
      clearTimeout(timer.current);
      unsubscribe();
    };
  }, [setApps]);

  return useCallback((visible: MergedApp[]) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      // A growing page includes all earlier rows. Only send new requests.
      const missing = visible.filter((app) => {
        if (app.metaPending || (app.iconUrl && app.enrichedDescription)) return false;
        if (app.provider === 'catalog' && !app.wikiTitle && !app.logoSlug) return false;
        const key = packageKey(app.provider, app.id);
        if (requested.current.has(key)) return false;
        requested.current.add(key);
        return true;
      });
      const packages = missing.filter((a) => a.provider !== 'catalog');
      if (packages.length) {
        const batch = new Map(packages.map((a) => [packageKey(a.provider, a.id), {}]));
        patchRows(setApps, batch, true);
        void window.getbox.enrichPackages(packages.map(({ provider, id, name }) => ({ provider, id, name })))
          .then((skipped) => {
            // Evictions can include items from earlier requests.
            for (const key of skipped) requested.current.delete(key);
            patchRows(setApps, new Map(skipped.map((key) => [key, {}])));
          }, () => {
            for (const key of batch.keys()) requested.current.delete(key);
            patchRows(setApps, batch);
          });
      }

      const curated = missing.filter((a) => a.provider === 'catalog');
      for (let i = 0; i < curated.length; i += 20) {
        const chunk = curated.slice(i, i + 20);
        try {
          const enriched = await window.getbox.enrichMeta(chunk.map((a) => ({
            slug: a.curatedId ?? a.id, wikiTitle: a.wikiTitle, logoSlug: a.logoSlug, description: a.description,
          }))) as (Metadata & { slug: string })[];
          const bySlug = new Map(enriched.map((entry) => [entry.slug, entry]));
          const updates = new Map<string, Metadata>();
          for (const app of chunk) {
            const meta = bySlug.get(app.curatedId ?? app.id);
            if (meta) updates.set(packageKey(app.provider, app.id), meta);
          }
          patchRows(setApps, updates);
        } catch {
          for (const app of chunk) requested.current.delete(packageKey(app.provider, app.id));
        }
      }
    }, 200);
  }, [setApps]);
}
