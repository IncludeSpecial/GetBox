import { useEffect, useRef } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { categoryLabel } from '../i18n/helpers';
import type { ViewMode, MergedApp } from '../types';
import { NavIcon, IconSettings, IconRefresh, IconChevronRight } from './Icons';

interface ProviderInfo {
  id: string;
  displayName: string;
  ok: boolean;
  version?: string;
  message?: string;
}

interface SidebarProps {
  view: ViewMode;
  categories: Record<string, string>;
  sections: { id: ViewMode; label: string; count?: number; highlight?: boolean }[];
  groups: Map<string, MergedApp[]>;
  providers: ProviderInfo[];
  enabledProviderIds: string[];
  bootstrapRunning?: boolean;
  onNavigate: (view: ViewMode, category?: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
  selectedCategory?: string;
}

export function Sidebar({
  view,
  categories,
  sections,
  groups,
  providers,
  enabledProviderIds,
  bootstrapRunning,
  onNavigate,
  onRefresh,
  refreshing,
  selectedCategory,
}: SidebarProps) {
  const { t } = useI18n();
  const nav = useRef<HTMLElement>(null);

  useEffect(() => {
    nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [view, selectedCategory]);

  function providerStatusLabel(p: ProviderInfo): string | undefined {
    if (p.ok && p.version) return p.version;
    if (!p.ok && bootstrapRunning && p.id !== 'catalog') return t.bootstrap.configuring;
    if (!p.ok && p.message) return t.provider.unavailable;
    return undefined;
  }

  const visibleProviders = providers.filter((p) => enabledProviderIds.includes(p.id));
  const browsing = view === 'catalog';
  const available = visibleProviders.filter((p) => p.ok).length;

  return (
    <aside className="sidebar">
      <nav ref={nav} className="sidebar-nav" aria-label={t.nav.section}>
        {sections.map(({ id, label, count, highlight }) => {
          const active = view === id && !(browsing && selectedCategory);
          return (
            <button key={id} type="button" className="nav-item" aria-current={active ? 'page' : undefined}
              onClick={() => onNavigate(id)}>
              <NavIcon name={id} />
              <span className="nav-label">{label}</span>
              {!!count && <span className={highlight ? 'nav-count nav-count--badge' : 'nav-count'}>{count}</span>}
            </button>
          );
        })}
        <h2 className="nav-section-title">{t.nav.categories}</h2>
        <div className="nav-categories">
          {Object.entries(categories).map(([id, label]) => {
            const group = groups.get(id);
            return group && (
              <button key={id} type="button" className="nav-item nav-item--sub"
                aria-current={browsing && selectedCategory === id ? 'page' : undefined}
                onClick={() => onNavigate('catalog', id)}>
                <NavIcon name={id} />
                <span className="nav-label">{categoryLabel(t, id, label)}</span>
                <span className="nav-count">{group.length}</span>
              </button>
            );
          })}
        </div>
      </nav>
      <div className="sidebar-footer">
        {visibleProviders.length > 0 && (
          <details className="provider-details">
            <summary className="nav-item">
              <span className={`status-dot ${available === visibleProviders.length ? 'ok' : 'pending'}`} />
              <span className="nav-label">{t.nav.providers}</span>
              <span>{available}/{visibleProviders.length}</span>
              <IconChevronRight size={14} />
            </summary>
            {visibleProviders.map((p) => {
              const state = p.ok ? 'ok' : bootstrapRunning && p.id !== 'catalog' ? 'pending' : 'fail';
              return (
                <div key={p.id} className="provider-status" title={p.message}>
                  <span className={`status-dot ${state}`} />
                  <span className="provider-label">{p.displayName}</span>
                  <span className="provider-version">{providerStatusLabel(p)}</span>
                </div>
              );
            })}
          </details>
        )}
        <div className="sidebar-actions">
          <button type="button" className="nav-item" aria-current={view === 'settings' ? 'page' : undefined}
            onClick={() => onNavigate('settings')}>
            <IconSettings size={18} />
            <span className="nav-label">{t.nav.settings}</span>
          </button>
          <button type="button" className="btn-icon" disabled={refreshing} aria-busy={refreshing} onClick={onRefresh} title={t.nav.refresh} aria-label={t.nav.refresh}>
            <IconRefresh size={17} />
          </button>
        </div>
      </div>
    </aside>
  );
}
