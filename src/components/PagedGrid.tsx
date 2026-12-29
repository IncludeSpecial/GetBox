import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { categoryLabel } from '../i18n/helpers';
import type { ListView, MergedApp, QueueJob } from '../types';
import { listIdentity, packageKey } from '../types';
import { CapsuleCard } from './CapsuleCard';
import { AppListRow, AppTable } from './AppRows';

const PAGE_SIZE = 48;

/** Index packages have no curated category worth showing, so name their source instead. */
function metaLabel(
  app: MergedApp,
  t: Parameters<typeof categoryLabel>[0],
  categories: Record<string, string>,
): string | undefined {
  if (app.provider !== 'catalog') return app.provider;
  return app.category ? categoryLabel(t, app.category, categories[app.category]) : undefined;
}

interface PagedGridProps {
  apps: MergedApp[];
  categories: Record<string, string>;
  activeJobs?: Map<string, QueueJob>;
  onInstall: (app: MergedApp) => void;
  onRetry?: (app: MergedApp) => void;
  onCancel?: (jobId: string) => void;
  onOpen: (app: MergedApp) => void;
  onToggleFavorite: (app: MergedApp) => void;
  onVisibleChange?: (visibleApps: MergedApp[]) => void;
  /** Why each app is shown, keyed by packageKey. */
  reasons?: Map<string, string>;
  layout?: ListView;
}

export function PagedGrid({
  apps,
  categories,
  activeJobs,
  onInstall,
  onRetry,
  onCancel,
  onOpen,
  onToggleFavorite,
  onVisibleChange,
  reasons,
  layout = 'cards',
}: PagedGridProps) {
  const { t } = useI18n();
  const listId = listIdentity(apps);
  const [pagination, setPagination] = useState({ listId, page: 1 });
  const lastVisible = useRef<MergedApp[]>([]);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Reset before notifying the caller so an old page count never requests
  // hundreds of packages from a newly filtered list.
  const page = pagination.listId === listId ? pagination.page : 1;
  if (pagination.listId !== listId) setPagination({ listId, page });
  const visible = useMemo(() => apps.slice(0, page * PAGE_SIZE), [apps, page]);
  const hasMore = visible.length < apps.length;

  const loadMore = useCallback(() => {
    setPagination((prev) => ({ ...prev, page: prev.page + 1 }));
  }, []);

  useEffect(() => {
    if (!onVisibleChange) return;
    // Metadata and favorite changes replace app objects. They do not make a
    // new package visible and must not trigger another metadata request.
    const previous = lastVisible.current;
    if (previous.length === visible.length && visible.every((app, index) =>
      app.provider === previous[index].provider && app.id === previous[index].id,
    )) return;
    lastVisible.current = visible;
    onVisibleChange(visible);
  }, [visible, onVisibleChange]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore();
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
    // The sentinel element is remounted when the layout changes.
  }, [hasMore, loadMore, layout]);

  return (
    <div className="paged-grid-wrap">
      {layout === 'table' ? (
        <>
          <AppTable
            apps={visible}
            activeJobs={activeJobs}
            metaLabel={(app) => metaLabel(app, t, categories)}
            onInstall={onInstall}
            onRetry={onRetry}
            onCancel={onCancel}
            onOpen={onOpen}
            onToggleFavorite={onToggleFavorite}
          />
          {hasMore && <div ref={sentinelRef} className="grid-sentinel" />}
        </>
      ) : layout === 'list' ? (
        <div className="app-list">
          {visible.map((app) => (
            <AppListRow
              key={`${app.provider}:${app.id}`}
              app={app}
              metaLabel={metaLabel(app, t, categories)}
              reason={reasons?.get(packageKey(app.provider, app.id))}
              job={activeJobs?.get(packageKey(app.provider, app.id))}
              onInstall={onInstall}
              onRetry={onRetry}
              onCancel={onCancel}
              onOpen={onOpen}
              onToggleFavorite={onToggleFavorite}
            />
          ))}
          {hasMore && <div ref={sentinelRef} className="grid-sentinel" />}
        </div>
      ) : (
        <div className={`paged-grid${layout === 'tiles' ? ' paged-grid--tiles' : ''}`}>
          {visible.map((app) => (
            <CapsuleCard
              key={`${app.provider}:${app.id}`}
              app={app}
              tile={layout === 'tiles'}
              categoryLabel={metaLabel(app, t, categories)}
              reason={reasons?.get(packageKey(app.provider, app.id))}
              job={activeJobs?.get(packageKey(app.provider, app.id))}
              onInstall={onInstall}
              onRetry={onRetry}
              onCancel={onCancel}
              onOpen={onOpen}
              onToggleFavorite={onToggleFavorite}
            />
          ))}
          {hasMore && <div ref={sentinelRef} className="grid-sentinel" />}
        </div>
      )}
      {hasMore && (
        <button className="btn btn-secondary load-more-btn" onClick={loadMore}>
          {t.app.loadMore} ({apps.length - visible.length} {t.app.remaining})
        </button>
      )}
    </div>
  );
}
