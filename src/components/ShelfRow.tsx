import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { categoryLabel } from '../i18n/helpers';
import type { MergedApp, QueueJob } from '../types';
import { packageKey } from '../types';
import { CapsuleCard } from './CapsuleCard';
import { IconChevronLeft, IconChevronRight } from './Icons';

interface ShelfRowProps {
  title: string;
  apps: MergedApp[];
  categories: Record<string, string>;
  activeJobs?: Map<string, QueueJob>;
  onInstall: (app: MergedApp) => void;
  onRetry?: (app: MergedApp) => void;
  onCancel?: (jobId: string) => void;
  onOpen: (app: MergedApp) => void;
  onToggleFavorite: (app: MergedApp) => void;
  onSeeAll?: () => void;
  /** Why each app is shown, keyed by packageKey. */
  reasons?: Map<string, string>;
  hint?: string;
  lazy?: boolean;
}

export function ShelfRow({ title, apps, categories, activeJobs, onInstall, onRetry, onCancel, onOpen, onToggleFavorite, onSeeAll, reasons, hint, lazy = false }: ShelfRowProps) {
  const { t } = useI18n();
  const viewportRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(!lazy);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(true);

  const syncArrows = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    setAtStart(el.scrollLeft <= 2);
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    const el = viewportRef.current;
    if (ready || !el) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setReady(true);
    }, { rootMargin: '480px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    syncArrows();
    const el = viewportRef.current;
    if (!el) return;
    const observer = new ResizeObserver(syncArrows);
    observer.observe(el);
    return () => observer.disconnect();
  }, [syncArrows, apps.length, ready]);

  const scrollBy = (direction: -1 | 1) => {
    const el = viewportRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * el.clientWidth + 12, behavior: 'auto' });
  };

  if (apps.length === 0) return null;

  return (
    <section className="shelf" onFocusCapture={ready ? undefined : () => setReady(true)}>
      <div className="shelf-header">
        <h3 className="shelf-title">{title}</h3>
        {!hint && <span className="shelf-count">{apps.length}</span>}
        <div className="shelf-spacer" />
        {!(atStart && atEnd) && (
          <>
            <button type="button" className="shelf-arrow" onClick={() => scrollBy(-1)}
              disabled={atStart} aria-label={t.shelf.scrollLeft}>
              <IconChevronLeft size={16} />
            </button>
            <button type="button" className="shelf-arrow" onClick={() => scrollBy(1)}
              disabled={atEnd} aria-label={t.shelf.scrollRight}>
              <IconChevronRight size={16} />
            </button>
          </>
        )}
        {onSeeAll && (
          <button className="btn btn-ghost btn-sm" onClick={onSeeAll}>
            {t.app.seeAll}
          </button>
        )}
      </div>
      {hint && <p className="shelf-hint">{hint}</p>}
      <div className="shelf-viewport" ref={viewportRef} onScroll={syncArrows} data-placeholder={!ready || undefined}>
        {ready && apps.slice(0, 16).map((app) => (
          <CapsuleCard
            key={`${app.provider}:${app.id}`}
            app={app}
            categoryLabel={app.category ? categoryLabel(t, app.category, categories[app.category]) : undefined}
            reason={reasons?.get(packageKey(app.provider, app.id))}
            job={activeJobs?.get(packageKey(app.provider, app.id))}
            onInstall={onInstall}
            onRetry={onRetry}
            onCancel={onCancel}
            onOpen={onOpen}
            onToggleFavorite={onToggleFavorite}
          />
        ))}
      </div>
    </section>
  );
}
