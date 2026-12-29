import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MergedApp, ProfileEntry, QueueJob, ViewMode, AppSettings, ListView, UpdatesState, SelfUpdateState } from './types';
import { packageKey } from './types';
import { I18nProvider } from './i18n/I18nContext';
import { translations, type Locale } from './i18n/translations';
import { categoryLabel, reasonLabel } from './i18n/helpers';
import { buildRecommender, type RelatedData } from './recommend';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { HeroBanner } from './components/HeroBanner';
import { useCatalogSearch } from './useCatalogSearch';
import { usePackageFilter } from './catalogFilter';
import { mergeSearch } from './mergeSearch';
import { SearchFeedback } from './components/SearchFeedback';
import { useVisibleMetadata } from './useVisibleMetadata';
import { groupCatalog } from './groupCatalog';
import { BundleBrowser, BundlePreview } from './components/Bundles';
import { ShelfRow } from './components/ShelfRow';
import { PagedGrid } from './components/PagedGrid';
import { QueuePanel } from './components/QueuePanel';
import { AppModal } from './components/AppModal';
import { EmptyState } from './components/EmptyState';
import { ProviderBanner } from './components/ProviderBanner';
import { BootstrapOverlay } from './components/BootstrapOverlay';
import { MetaLoadingBar } from './components/MetaLoadingBar';
import { ToastContainer } from './components/Toast';
import { ViewSwitcher } from './components/ViewSwitcher';
import { UpdatesView } from './components/UpdatesView';
import { SelfUpdateButton } from './components/SelfUpdateButton';
import { WhatsNew, notesFor } from './components/WhatsNew';
import { AppearanceSettings } from './components/AppearanceSettings';
import { applyAppearance } from './appearance';
import type { MetaProgress } from './types';
import { AppUpdateSettings } from './components/AppUpdateSettings';

/** -1 / 0 / 1 for dotted versions; enough for «is this a newer GetBox». */
function compareVersions(a: string, b: string): number {
  const pa = a.split('-')[0].split('.').map(Number), pb = b.split('-')[0].split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return Math.sign((pa[i] || 0) - (pb[i] || 0));
  return 0;
}

type BootstrapTools = {
  scoop: { status: string; ok: boolean; version?: string; message?: string; uacPending?: boolean };
  winget: { status: string; ok: boolean; version?: string; message?: string; uacPending?: boolean };
  chocolatey: { status: string; ok: boolean; version?: string; message?: string; uacPending?: boolean };
};

export default function App() {
  const [view, setView] = useState<ViewMode>('home');
  const [selectedCategory, setSelectedCategory] = useState<string | undefined>();
  const [apps, setApps] = useState<MergedApp[]>([]);
  const [categories, setCategories] = useState<Record<string, string>>({});
  const [firstProfile, setFirstProfile] = useState<string>();
  const [profiles, setProfiles] = useState<ProfileEntry[]>([]);
  const [related, setRelated] = useState<RelatedData>({ stacks: [], alternatives: [] });
  const [providers, setProviders] = useState<Array<{ id: string; displayName: string; ok: boolean; version?: string; message?: string }>>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [nativeMica, setNativeMica] = useState(false);
  const [selfUpdate, setSelfUpdate] = useState<SelfUpdateState | null>(null);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [whatsNew, setWhatsNew] = useState<{ version: string; previous?: string } | null>(null);
  const [titleSlot, setTitleSlot] = useState<HTMLElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [queueJobs, setQueueJobs] = useState<QueueJob[]>([]);
  const [updatesState, setUpdatesState] = useState<UpdatesState>({ items: [], checking: false, history: [] });
  const [queueOpen, setQueueOpen] = useState(false);
  const [openedApp, setSelectedApp] = useState<MergedApp | null>(null);
  const [featuredId, setFeaturedId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Array<{ id: string; message: string; type: 'error' | 'info' }>>([]);
  const [bootstrapRunning, setBootstrapRunning] = useState(false);
  const [bootstrapVisible, setBootstrapVisible] = useState(false);
  const [bootstrapProgress, setBootstrapProgress] = useState<string | undefined>();
  const [bootstrapTools, setBootstrapTools] = useState<BootstrapTools>({
    scoop: { status: 'pending', ok: false },
    winget: { status: 'pending', ok: false },
    chocolatey: { status: 'pending', ok: false },
  });
  const [metaProgress, setMetaProgress] = useState<MetaProgress | null>(null);
  const [indexBuilding, setIndexBuilding] = useState(false);
  const [indexStatus, setIndexStatus] = useState<string | undefined>();
  const [packageFilter, setPackageFilter] = useState('');
  const [packageSource, setPackageSource] = useState('');
  const [catalogSort, setCatalogSort] = useState('original');
  const content = useRef<HTMLElement>(null);
  const enrichVisible = useVisibleMetadata(setApps);

  useLayoutEffect(() => {
    content.current?.scrollTo(0, 0);
  }, [view, selectedCategory, packageFilter, packageSource, catalogSort]);

  const addToast = useCallback((message: string, type: 'error' | 'info' = 'info') => {
    const id = crypto.randomUUID();
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  const locale: Locale = settings?.language ?? 'ru';
  const t = translations[locale];
  const {
    searchQuery, searchResults, localMatches, searchBadge, handleSearchChange,
    handleSearchSubmit, resetSearch, searchPending, searchFailed,
  } = useCatalogSearch(view, setView, t);
  const { storeApps, indexApps, favorites, installed, byCategory, appsByKey } =
    useMemo(() => groupCatalog(apps), [apps]);
  const packageCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const app of indexApps) counts.set(app.provider, (counts.get(app.provider) ?? 0) + 1);
    return counts;
  }, [indexApps]);
  const source = packageCounts.has(packageSource) ? packageSource : '';
  const filteredPackages = usePackageFilter(indexApps, packageFilter, view === 'packages', source);
  const selectedApp = openedApp && (appsByKey.get(packageKey(openedApp.provider, openedApp.id)) ?? openedApp);

  // Read inside callbacks that must stay stable: the mount effect subscribes to
  // IPC events and must not tear down and resubscribe on every language switch.
  const tRef = useRef(t);
  tRef.current = t;

  const loadCatalog = useCallback(async () => {
    try {
      const data = await window.getbox.getCatalog() as {
        apps: MergedApp[];
        categories: Record<string, string>;
        profiles: ProfileEntry[];
        related?: RelatedData;
        error?: string;
      };
      setApps(data.apps ?? []);
      setCategories(data.categories ?? {});
      setProfiles(data.profiles ?? []);
      setRelated(data.related ?? { stacks: [], alternatives: [] });
      if (data.error) addToast(`${tRef.current.nav.catalog}: ${data.error}`, 'error');
      return !data.error;
    } catch (err) {
      addToast(err instanceof Error ? err.message : tRef.current.toast.catalogError, 'error');
      return false;
    }
  }, [addToast]);

  const loadProviders = useCallback(async () => {
    try {
      const status = await window.getbox.getProvidersStatus();
      setProviders(status);
    } catch {
      setProviders([]);
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const s = await window.getbox.getSettings();
      setSettings(s);
    } catch {
      setSettings(null);
    }
  }, []);

  const patchSettings = useCallback(async (partial: Partial<AppSettings>) => {
    const s = await window.getbox.updateSettings(partial);
    setSettings(s);
  }, []);

  useEffect(() => {
    window.getbox.windowNativeMica().then(setNativeMica, () => setNativeMica(false));
    window.getbox.getAppVersion().then(setAppVersion, () => {});
    window.getbox.getSelfUpdate().then(setSelfUpdate, () => {});
    setTitleSlot(document.getElementById('titlebar-slot'));
    return window.getbox.onSelfUpdateChanged(setSelfUpdate);
  }, []);

  // «Что нового»: once per version after an update; a fresh install just remembers its version.
  const seenChecked = useRef(false);
  useEffect(() => {
    if (!settings || !appVersion || seenChecked.current) return;
    seenChecked.current = true;
    const last = settings.lastSeenVersion;
    if (last && compareVersions(appVersion, last) > 0 && notesFor(appVersion)) {
      setWhatsNew({ version: appVersion, previous: last });
    } else if (last !== appVersion) {
      void window.getbox.updateSettings({ lastSeenVersion: appVersion }).then(setSettings);
    }
  }, [settings, appVersion]);

  const closeWhatsNew = useCallback(() => {
    setWhatsNew(null);
    if (appVersion) void window.getbox.updateSettings({ lastSeenVersion: appVersion }).then(setSettings);
  }, [appVersion]);
  const showWhatsNew = useCallback(() => {
    if (appVersion && notesFor(appVersion)) setWhatsNew({ version: appVersion });
  }, [appVersion]);

  useEffect(() => {
    if (settings) {
      document.documentElement.lang = settings.language;
      applyAppearance(settings, nativeMica);
    }
  }, [settings, nativeMica]);

  const listView: ListView = settings?.listView ?? 'cards';

  const loadBootstrap = useCallback(async () => {
    try {
      const status = await window.getbox.getBootstrapStatus();
      setBootstrapRunning(status.running);
      setBootstrapTools(status.tools);
      setBootstrapVisible(!status.complete || !!status.state.chocoUacPending);
    } catch {
      // bootstrap optional in dev without preload
    }
  }, []);

  const loadQueue = useCallback(async () => {
    try {
      const jobs = await window.getbox.getQueue();
      setQueueJobs(jobs);
    } catch {
      setQueueJobs([]);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    // The local store works while package managers are being detected.
    // Wait a microtask so a StrictMode cleanup can cancel the first request.
    queueMicrotask(() => {
      if (cancelled) return;
      void Promise.all([loadCatalog(), loadSettings(), loadQueue()]).then(() => {
        if (!cancelled) setLoading(false);
      });
      void loadProviders();
      void loadBootstrap();
      void window.getbox.getMetaProgress().then(setMetaProgress, () => {});
    });

    const unsubDirty = window.getbox.onCatalogDirty(() => loadCatalog());
    const unsubQueue = window.getbox.onQueueUpdated((jobs) => setQueueJobs(jobs));
    window.getbox.getUpdates().then(setUpdatesState, () => {});
    const unsubUpdates = window.getbox.onUpdatesChanged(setUpdatesState);
    const unsubToast = window.getbox.onToastError((msg) => addToast(msg, 'error'));
    const unsubIndex = window.getbox.onIndexProgress((msg) => {
      setIndexBuilding(true);
      setIndexStatus(msg);
    });
    const unsubIndexDone = window.getbox.onIndexDone(() => {
      setIndexBuilding(false);
      setIndexStatus(undefined);
    });
    const unsubBootstrapProgress = window.getbox.onBootstrapProgress((msg) => {
      setBootstrapProgress(msg);
      setBootstrapRunning(true);
      setBootstrapVisible(true);
    });
    const unsubBootstrapDone = window.getbox.onBootstrapDone(() => {
      setBootstrapRunning(false);
      setBootstrapProgress(undefined);
      loadBootstrap();
      loadProviders();
    });
    const unsubBootstrapError = window.getbox.onBootstrapError((msg) => {
      setBootstrapRunning(false);
      addToast(msg, 'error');
      loadBootstrap();
      loadProviders();
    });
    const unsubMetaProgress = window.getbox.onMetaProgress((progress) => {
      setMetaProgress(progress);
    });
    const unsubMetaDone = window.getbox.onMetaDone(() => {
      setMetaProgress((p) => (p ? { ...p, running: false, done: p.total } : null));
    });

    return () => {
      cancelled = true;
      unsubDirty();
      unsubQueue();
      unsubUpdates();
      unsubToast();
      unsubIndex();
      unsubIndexDone();
      unsubBootstrapProgress();
      unsubBootstrapDone();
      unsubBootstrapError();
      unsubMetaProgress();
      unsubMetaDone();
    };
  }, [loadCatalog, loadProviders, loadSettings, loadQueue, loadBootstrap, addToast]);

  useEffect(() => {
    if (!loading && view === 'home') enrichVisible(storeApps.slice(0, 40));
  }, [loading, view, storeApps, enrichVisible]);

  const handleInstall = useCallback(async (app: MergedApp) => {
    try {
      await window.getbox.addToQueue(app.provider, app.id, app.name);
      setSelectedApp(null);
      setQueueOpen(true);
    } catch (err) {
      addToast(err instanceof Error ? err.message : t.toast.queueError, 'error');
    }
  }, [addToast, t]);

  const handleCancelJob = useCallback((jobId: string) => {
    void window.getbox.cancelQueueJob(jobId);
  }, []);

  const latestJobs = useRef(queueJobs);
  useLayoutEffect(() => { latestJobs.current = queueJobs; }, [queueJobs]);

  const handleRetryJob = useCallback(
    (app: MergedApp) => {
      const key = packageKey(app.provider, app.id);
      const job = latestJobs.current.find(
        (j) =>
          packageKey(j.provider, j.packageId) === key &&
          (j.status === 'failed' || j.status === 'cancelled'),
      );
      if (job) {
        void window.getbox.retryQueueJob(job.id);
        setSelectedApp(null);
        setQueueOpen(true);
        return;
      }
      void handleInstall(app);
    },
    [handleInstall],
  );

  const handleToggleFavorite = useCallback(async (app: MergedApp) => {
    try {
      const isFav = await window.getbox.toggleFavorite(app.provider, app.id);
      setApps((prev) =>
        prev.map((a) =>
          a.provider === app.provider && a.id === app.id ? { ...a, isFavorite: isFav } : a,
        ),
      );
      setSelectedApp((s) => s?.provider === app.provider && s.id === app.id ? { ...s, isFavorite: isFav } : s);
    } catch (err) {
      addToast(err instanceof Error ? err.message : t.toast.favoriteError, 'error');
    }
  }, [addToast, t]);

  const handleNavigate = useCallback((v: ViewMode, category?: string) => {
    setView(v);
    setFirstProfile(undefined);
    setSelectedCategory(category);
    if (v !== 'search') resetSearch();
    content.current?.scrollTo(0, 0);
  }, [resetSearch]);

  const handleRebuildIndex = useCallback(async () => {
    setIndexBuilding(true);
    try {
      const r = await window.getbox.rebuildIndex();
      addToast(r.message ?? `${tRef.current.nav.packages}: ${r.count}`, r.ok ? 'info' : 'error');
    } catch (err) {
      addToast(err instanceof Error ? err.message : tRef.current.toast.catalogError, 'error');
    } finally {
      setIndexBuilding(false);
      setIndexStatus(undefined);
    }
  }, [addToast]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const [ok] = await Promise.all([loadCatalog(), loadProviders()]);
      if (ok) addToast(t.toast.updated);
    } finally {
      setRefreshing(false);
    }
  }, [loadCatalog, loadProviders, addToast, t]);

  const handleDisableProvider = useCallback(async (providerId: string) => {
    if (!settings) return;
    const next = settings.enabledProviders.filter((p) => p !== providerId);
    const s = await window.getbox.updateSettings({ enabledProviders: next });
    setSettings(s);
    await loadProviders();
    addToast(`${providerId === 'scoop' ? 'Scoop' : providerId} ${t.toast.disabled}`, 'info');
  }, [settings, addToast, loadProviders, t]);

  const handleRetryBootstrap = useCallback(async () => {
    try {
      setBootstrapRunning(true);
      setBootstrapVisible(true);
      await window.getbox.retryBootstrap();
      await loadProviders();
      await loadBootstrap();
      addToast(t.toast.bootstrapRetry, 'info');
    } catch (err) {
      addToast(err instanceof Error ? err.message : t.toast.bootstrapError, 'error');
    }
  }, [addToast, loadProviders, loadBootstrap, t]);

  const handleInstallProfile = useCallback(async (profileId: string, selected: string[]) => {
    try {
      const result = await window.getbox.installProfile(profileId, selected);
      addToast(result.message, result.ok ? 'info' : 'error');
      if (result.ok) setQueueOpen(true);
    } catch (err) {
      addToast(err instanceof Error ? err.message : t.toast.profileError, 'error');
    }
  }, [addToast, t]);

  const handleLanguageChange = useCallback(async (lang: Locale) => {
    if (settings?.language === lang) return;
    const s = await window.getbox.updateSettings({ language: lang });
    setSettings(s);
  }, [settings]);

  const recommender = useMemo(() => buildRecommender(apps, related, profiles), [apps, related, profiles]);
  const recommendations = useMemo(() => recommender.forYou(60), [recommender]);
  const reasonByKey = useMemo(
    () => new Map(recommendations.map((r) => [packageKey(r.app.provider, r.app.id), reasonLabel(t, r.reason, categories)])),
    [recommendations, t, categories],
  );

  const filteredApps = useMemo((): MergedApp[] => {
    switch (view) {
      case 'catalog': {
        const rows = selectedCategory ? byCategory.get(selectedCategory) ?? [] : storeApps;
        if (catalogSort === 'original') return rows;
        if (catalogSort === 'featured') {
          const featured = (app: MergedApp) => Number(!!(app.recommended || app.pickTag));
          return [...rows].sort((a, b) => featured(b) - featured(a));
        }
        const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
        return [...rows].sort((a, b) => collator.compare(a.name, b.name));
      }
      case 'packages': return filteredPackages;
      case 'recommended': return recommendations.map((r) => r.app);
      case 'favorites': return favorites;
      case 'installed': return installed;
      case 'search':
        return mergeSearch(searchQuery, localMatches, searchResults, indexApps, appsByKey, settings?.enabledProviders);
      default: return storeApps;
    }
  }, [view, selectedCategory, byCategory, storeApps, filteredPackages, recommendations, favorites, installed,
    searchQuery, localMatches, searchResults, indexApps, appsByKey, settings?.enabledProviders, catalogSort, locale]);

  const forYouTitle = recommender.personalized ? t.recommend.forYou : t.recommend.startHere;
  const forYouHint = recommender.personalized ? t.recommend.forYouHint : t.recommend.startHereHint;
  const heroPool = storeApps.filter((a) => a.pickTag || a.recommended).slice(0, 5);
  const featured = heroPool.find((a) => a.id === featuredId) ?? heroPool[0] ?? storeApps[0];
  const activeQueueJobs = queueJobs.filter((j) => j.status === 'pending' || j.status === 'running');
  const activeQueueCount = activeQueueJobs.length;
  // Latest job per package for surface UI (includes failed so Retry is visible on cards).
  const activeJobs = new Map<string, QueueJob>();
  for (const j of queueJobs) {
    if (j.status === 'pending' || j.status === 'running' || j.status === 'failed') {
      activeJobs.set(packageKey(j.provider, j.packageId), j);
    }
  }
  const runningPercent = activeQueueJobs.find((j) => j.status === 'running')?.progress?.percent;
  const shelfCategories = Object.keys(categories).filter((id) => byCategory.has(id));

  const sections = [
    { id: 'home', label: t.nav.home },
    { id: 'catalog', label: t.nav.catalog, count: storeApps.length },
    { id: 'profiles', label: t.nav.profiles, count: profiles.length },
    { id: 'packages', label: t.nav.packages, count: indexApps.length },
    { id: 'recommended', label: t.nav.recommended },
    { id: 'favorites', label: t.nav.favorites, count: favorites.length },
    { id: 'installed', label: t.nav.installed, count: installed.length },
    { id: 'updates', label: t.nav.updates, count: updatesState.items.length, highlight: true },
  ] satisfies React.ComponentProps<typeof Sidebar>['sections'];

  return (
    <I18nProvider locale={locale}>
    <div className="app-shell">
      <Sidebar
        view={view}
        categories={categories}
        sections={sections}
        groups={byCategory}
        providers={providers}
        enabledProviderIds={settings?.enabledProviders ?? ['catalog']}
        bootstrapRunning={bootstrapRunning}
        onNavigate={handleNavigate}
        onRefresh={handleRefresh}
        refreshing={refreshing}
        selectedCategory={selectedCategory}
      />
      <div className={`main-area${queueOpen ? ' with-queue' : ''}`}>
        <TopBar
          searchQuery={searchQuery}
          onSearchChange={handleSearchChange}
          onSearchSubmit={handleSearchSubmit}
          searchBadge={view === 'search' && filteredApps.length && (searchPending || searchFailed)
            ? searchPending ? t.search.checking : t.search.local
            : searchBadge}
          queueCount={activeQueueCount}
          queueOpen={queueOpen}
          queuePercent={queueOpen ? undefined : runningPercent}
          onToggleQueue={() => setQueueOpen((o) => !o)}
          language={locale}
          onLanguageChange={handleLanguageChange}
        />
        <main ref={content} className="content-area">
          {loading ? (
            <div className="content-skeleton">
              <div className="skeleton-hero" />
              <div className="skeleton-row">
                {[1, 2, 3, 4].map((i) => <div key={i} className="skeleton-card" />)}
              </div>
            </div>
          ) : (
            <>
              <ProviderBanner
                providers={providers}
                enabledIds={settings?.enabledProviders ?? ['catalog']}
                bootstrapRunning={bootstrapRunning}
                onDisableProvider={handleDisableProvider}
                onRetryBootstrap={handleRetryBootstrap}
              />

              <MetaLoadingBar progress={metaProgress} />

              {view === 'home' && (
                <>
                  {featured ? (
                    <HeroBanner
                      featured={featured}
                      related={heroPool}
                      job={activeJobs.get(packageKey(featured.provider, featured.id))}
                      onInstall={handleInstall}
                      onRetry={handleRetryJob}
                      onCancel={handleCancelJob}
                      onOpen={setSelectedApp}
                      onSelect={(app) => setFeaturedId(app.id)}
                    />
                  ) : (
                    <EmptyState view="home" />
                  )}
                  <ShelfRow
                    title={forYouTitle}
                    hint={forYouHint}
                    apps={recommendations.slice(0, 12).map((r) => r.app)}
                    reasons={reasonByKey}
                    categories={categories}
                    activeJobs={activeJobs}
                    onInstall={handleInstall}
                    onRetry={handleRetryJob}
                    onCancel={handleCancelJob}
                    onOpen={setSelectedApp}
                    onToggleFavorite={handleToggleFavorite}
                    onSeeAll={() => handleNavigate('recommended')}
                  />
                  <BundlePreview profiles={profiles} appsByKey={appsByKey} onBrowse={(id) => {
                    handleNavigate('profiles');
                    setFirstProfile(id);
                  }} />
                  {shelfCategories.map((catId) => (
                    <ShelfRow
                      key={catId}
                      lazy
                      title={categoryLabel(t, catId, categories[catId])}
                      apps={byCategory.get(catId)!}
                      categories={categories}
                      activeJobs={activeJobs}
                      onInstall={handleInstall}
                      onRetry={handleRetryJob}
                      onCancel={handleCancelJob}
                      onOpen={setSelectedApp}
                      onToggleFavorite={handleToggleFavorite}
                      onSeeAll={() => handleNavigate('catalog', catId)}
                    />
                  ))}
                </>
              )}

              {view === 'settings' && settings && (
                <div className="settings-section">
                  <AppearanceSettings settings={settings} onChange={patchSettings} />
                  <AppUpdateSettings settings={settings} state={selfUpdate} onChange={patchSettings} onShowWhatsNew={showWhatsNew} />
                  <h2 className="page-title">{t.settings.title}</h2>
                  <div className="setting-row">
                    <label>
                      <input
                        type="checkbox"
                        checked={settings.quietInstall}
                        onChange={async (e) => {
                          const s = await window.getbox.updateSettings({ quietInstall: e.target.checked });
                          setSettings(s);
                        }}
                      />
                      {t.settings.quietInstall}
                    </label>
                  </div>
                  <div className="setting-row setting-row--lang">
                    <span>{t.settings.language}</span>
                    <div className="lang-switch lang-switch--settings">
                      {(['ru', 'en'] as const).map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          className={`lang-btn${settings.language === lang ? ' active' : ''}`}
                          onClick={() => handleLanguageChange(lang)}
                        >
                          {lang === 'ru' ? t.lang.ru : t.lang.en}
                        </button>
                      ))}
                    </div>
                  </div>
                  {(['catalog', 'scoop', 'winget', 'chocolatey'] as const).map((pid) => (
                    <div key={pid} className="setting-row">
                      <label>
                        <input
                          type="checkbox"
                          checked={settings.enabledProviders.includes(pid)}
                          onChange={async (e) => {
                            const next = e.target.checked
                              ? [...settings.enabledProviders, pid]
                              : settings.enabledProviders.filter((p) => p !== pid);
                            const s = await window.getbox.updateSettings({ enabledProviders: next });
                            setSettings(s);
                          }}
                        />
                        <span className="mono">{pid}</span>
                      </label>
                    </div>
                  ))}
                  <div className="setting-row">
                    <span>{t.settings.remoteCatalog}</span>
                    <input
                      type="text"
                      className="mono"
                      placeholder="https://…"
                      aria-label={t.settings.remoteCatalog}
                      defaultValue={settings.remoteCatalogUrl ?? ''}
                      onBlur={async (e) => {
                        const s = await window.getbox.updateSettings({ remoteCatalogUrl: e.target.value || undefined });
                        setSettings(s);
                      }}
                    />
                  </div>
                  <div className="settings-actions">
                    <button
                      className="btn btn-secondary"
                      disabled={indexBuilding}
                      onClick={handleRebuildIndex}
                    >
                      {t.settings.rebuildIndex}
                    </button>
                    <button
                      className="btn btn-secondary"
                      onClick={async () => {
                        const r = await window.getbox.prewarmMeta();
                        addToast(r.message ?? `Meta: ${r.count}`);
                        const mp = await window.getbox.getMetaProgress();
                        setMetaProgress(mp);
                      }}
                    >
                      {t.settings.prewarmMeta}
                    </button>
                  </div>
                </div>
              )}

              {view === 'updates' && settings && (
                <UpdatesView
                  state={updatesState}
                  apps={apps}
                  jobs={queueJobs}
                  settings={settings}
                  onCheck={() => void window.getbox.checkUpdates().catch(() => addToast(t.toast.updatesError, 'error'))}
                  onUpgrade={(keys) => {
                    void window.getbox.upgradePackages(keys.map(({ provider, packageId }) => ({ provider, packageId })));
                    setQueueOpen(true);
                  }}
                  onRollback={(id) => {
                    void window.getbox.rollbackUpdate(id);
                    setQueueOpen(true);
                  }}
                  onClearHistory={() => void window.getbox.clearUpdateHistory()}
                  onOpen={setSelectedApp}
                  onSettingsChange={(partial) => void patchSettings(partial)}
                />
              )}

              {view === 'profiles' && (
                <BundleBrowser
                  profiles={profiles}
                  firstId={firstProfile}
                  appsByKey={appsByKey}
                  jobs={activeJobs}
                  onInstall={handleInstallProfile}
                  onOpen={setSelectedApp}
                />
              )}

              {view !== 'home' && view !== 'settings' && view !== 'updates' && view !== 'profiles' && (
                <>
                  <div className="list-heading">
                    <h2 className="page-title">
                      {view === 'catalog' && (selectedCategory ? categoryLabel(t, selectedCategory, categories[selectedCategory]) : t.nav.catalog)}
                      {view === 'packages' && t.nav.packages}
                      {view === 'recommended' && forYouTitle}
                      {view === 'favorites' && t.nav.favorites}
                      {view === 'installed' && t.nav.installed}
                      {view === 'search' && t.search.results}
                      {(view !== 'search' || searchResults || filteredApps.length > 0) && <span className="page-count">{filteredApps.length.toLocaleString(locale)}</span>}
                    </h2>
                    {view === 'catalog' && (
                      <select className="catalog-select catalog-sort" value={catalogSort}
                        aria-label={t.packages.sort} onChange={(e) => setCatalogSort(e.target.value)}>
                        <option value="original">{t.packages.original}</option>
                        <option value="byName">{t.packages.byName}</option>
                        <option value="featured">{t.packages.featured}</option>
                      </select>
                    )}
                    {filteredApps.length > 0 && (
                      <ViewSwitcher value={listView} onChange={(v) => void patchSettings({ listView: v })} />
                    )}
                  </div>
                  {view === 'recommended' && <p className="page-hint">{forYouHint}</p>}
                  {view === 'packages' && (
                    <div className="packages-header">
                      <p className="packages-hint">{t.packages.hint}</p>
                      <div className="packages-toolbar">
                        <select className="catalog-select" aria-label={t.nav.providers} value={source}
                          onChange={(e) => setPackageSource(e.target.value)}>
                          <option value="">{t.packages.allProviders}</option>
                          {Array.from(packageCounts, ([id, count]) => (
                            <option key={id} value={id}>
                              {providers.find((item) => item.id === id)?.displayName ?? id} ({count.toLocaleString(locale)})
                            </option>
                          ))}
                        </select>
                        <input
                          type="search"
                          className="packages-filter"
                          aria-label={t.packages.filter}
                          placeholder={t.packages.filter}
                          value={packageFilter}
                          onChange={(e) => setPackageFilter(e.target.value)}
                        />
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={handleRebuildIndex}
                          disabled={indexBuilding}
                        >
                          {indexBuilding ? t.packages.building : t.packages.rebuild}
                        </button>
                      </div>
                      {indexBuilding && indexStatus && (
                        <div className="packages-status">
                          <span className="desc-spinner" aria-hidden />
                          {indexStatus}
                        </div>
                      )}
                    </div>
                  )}
                  {filteredApps.length === 0 ? (
                    view === 'search' ? (
                      <SearchFeedback pending={searchPending} failed={searchFailed} onRetry={handleSearchSubmit} onClear={() => handleSearchChange('')} />
                    ) : view === 'packages' && packageFilter.trim() ? (
                      <div className="empty-state empty-state--compact">
                        <p>{t.packages.nothingFound}</p>
                      </div>
                    ) : (
                      <EmptyState view={view} />
                    )
                  ) : (
                    <PagedGrid
                      apps={filteredApps}
                      categories={categories}
                      activeJobs={activeJobs}
                      onInstall={handleInstall}
                      onRetry={handleRetryJob}
                      onCancel={handleCancelJob}
                      onOpen={setSelectedApp}
                      onToggleFavorite={handleToggleFavorite}
                      onVisibleChange={enrichVisible}
                      reasons={view === 'recommended' ? reasonByKey : undefined}
                      layout={listView}
                    />
                  )}
                </>
              )}
            </>
          )}
        </main>
      </div>

      <QueuePanel
        open={queueOpen}
        jobs={queueJobs}
        onClose={() => setQueueOpen(false)}
        onClearDone={() => window.getbox.clearDoneQueue()}
        onClearAll={() => window.getbox.clearAllQueue()}
        onRetryFailed={() => window.getbox.retryFailedQueue()}
        onCancel={handleCancelJob}
        onRetry={(jobId) => void window.getbox.retryQueueJob(jobId)}
        onDismiss={(jobId) => void window.getbox.dismissQueueJob(jobId)}
      />

      {selectedApp && (
        <AppModal
          app={selectedApp}
          job={activeJobs.get(packageKey(selectedApp.provider, selectedApp.id))}
          onClose={() => setSelectedApp(null)}
          onInstall={handleInstall}
          onRetry={handleRetryJob}
          onCancel={handleCancelJob}
          onToggleFavorite={handleToggleFavorite}
          pairs={recommender.pairsWith(selectedApp)}
          alternatives={recommender.alternativesTo(selectedApp)}
          onOpen={setSelectedApp}
        />
      )}

      <BootstrapOverlay
        visible={bootstrapVisible}
        running={bootstrapRunning}
        progressMessage={bootstrapProgress}
        tools={bootstrapTools}
        onApproveChoco={async () => {
          setBootstrapRunning(true);
          await window.getbox.approveChocolatey();
          await loadBootstrap();
          await loadProviders();
        }}
        onSkipChoco={async () => {
          await window.getbox.skipChocolatey();
          await loadBootstrap();
        }}
        onDismiss={() => setBootstrapVisible(false)}
      />

      {titleSlot && selfUpdate && createPortal(<SelfUpdateButton state={selfUpdate} onShowWhatsNew={showWhatsNew} />, titleSlot)}
      {whatsNew && (
        <WhatsNew version={whatsNew.version} previous={whatsNew.previous} onClose={closeWhatsNew} onNavigate={(v) => handleNavigate(v)} />
      )}

      <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </div>
    </I18nProvider>
  );
}
