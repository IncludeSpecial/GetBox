import { app, BrowserWindow, ipcMain, shell, protocol, Menu, clipboard } from 'electron';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { initProviders, getAllProviders, setCatalogRemoteUrl } from './providers/registry.js';
import { warmMetaCacheFromDisk, enrichMeta, prewarmMeta, maybeAutoPrewarm, getMetaCompleteness, getMetaProgress, type MetaProgress } from './enrich/meta-cache.js';
import { enqueuePackageMeta, onPackageMetaUpdate, type PackageMetaRequest } from './enrich/package-meta.js';
import { getCatalog, invalidateCatalog, setInstalledSet, findApp } from './catalog/merge.js';
import { searchPackages } from './search-cache.js';
import { installQueue } from './queue/install-queue.js';
import { updates } from './updates/updates.js';
import { selfUpdater } from './self-update/self-update.js';
import { installLogging, logDir } from './log.js';
import { buildReport } from './diagnostics.js';
import { SMOKE, runSmoke } from './smoke.js';
import { buildIndex, isIndexEmptyOrSmall } from './index-builder.js';
import { getSettings, updateSettings } from './store/settings.js';
import { toggleFavorite, isFavorite } from './store/favorites.js';
import { registerMediaProtocol } from './protocol.js';
import { catalogIdsBySource, loadCuratedCatalog, localCatalogMatches } from './providers/catalog.js';
import fs from 'node:fs';
import { getDataDir } from './paths.js';
import type { UpdateInfo } from './providers/types.js';
import { planProfileInstall } from './catalog/profiles.js';
import {
  bootstrapRuntime,
  isBootstrapComplete,
  shouldRetryBootstrap,
  loadRuntimeState,
  retryBootstrap,
  approveChocolatey,
  skipChocolatey,
  testScoop,
  testWinget,
  testChocolatey,
} from './bootstrap/runtime.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'getbox-media',
    privileges: {
      standard: true,
      secure: true,
      bypassCSP: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

installLogging();

let mainWindow: BrowserWindow | null = null;
let bootstrapRunning = false;

// One GetBox at a time: a second launch brings the open window forward instead of
// running a second queue against the same settings (and locking the exe during an update).
const singleInstance = SMOKE || app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

let runningBuild: ReturnType<typeof buildIndex> | undefined;

/** Startup and manual refresh can overlap. Share the work and publish one result. */
function runIndexBuild() {
  runningBuild ??= publishIndex().finally(() => { runningBuild = undefined; });
  return runningBuild;
}

async function publishIndex() {
  try {
    const result = await buildIndex((msg) => sendToRenderer('index:progress', msg));
    invalidateCatalog('index');
    sendToRenderer('catalog:onDirty');
    sendToRenderer('index:done', result.count);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    sendToRenderer('index:done', 0);
    sendToRenderer('toast:error', message);
    return { ok: false, count: 0, message };
  }
}

async function refreshAfterBootstrap() {
  // A previous scan may have started before this source was available.
  if (runningBuild) await runningBuild;
  await Promise.all([runIndexBuild(), refreshInstalledInBackground()]);
}

async function startBootstrap(): Promise<void> {
  if (bootstrapRunning || isBootstrapComplete()) return;
  bootstrapRunning = true;
  try {
    const state = await bootstrapRuntime(
      (msg) => sendToRenderer('bootstrap:progress', msg),
      true,
    );
    sendToRenderer('bootstrap:done', state);
    await refreshAfterBootstrap();
  } catch (err) {
    sendToRenderer('bootstrap:error', err instanceof Error ? err.message : String(err));
  } finally {
    bootstrapRunning = false;
  }
}

function resolvePreloadPath(): string {
  const candidates = ['preload.cjs', 'preload.js', 'preload.mjs'];
  for (const name of candidates) {
    const p = path.join(__dirname, name);
    if (fs.existsSync(p)) return p;
  }
  return path.join(__dirname, 'preload.cjs');
}

/** Only web links leave the app: file:, ms-*, search-ms: and friends can launch local programs. */
function isWebUrl(url: string): boolean {
  try {
    const scheme = new URL(url).protocol;
    return scheme === 'https:' || scheme === 'http:';
  } catch {
    return false;
  }
}

function createWindow(): void {
  const preloadPath = resolvePreloadPath();
  if (process.env.VITE_DEV_SERVER_URL) {
    console.log('[GetBox] preload:', preloadPath);
  }
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#0a1118',
    // Multi-size .ico keeps the taskbar icon crisp on Windows.
    icon: path.join(getDataDir(), process.platform === 'win32' ? 'logo.ico' : 'logo.png'),
    frame: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      // The preload only needs contextBridge + ipcRenderer, both available in the sandbox.
      sandbox: true,
    },
    title: 'GetBox',
    show: false,
  });

  if (SMOKE) runSmoke(mainWindow);
  mainWindow.on('maximize', () => sendToRenderer('window:state', { maximized: true }));
  mainWindow.on('unmaximize', () => sendToRenderer('window:state', { maximized: false }));

  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    console.error('[GetBox] did-fail-load:', code, desc, url);
  });

  mainWindow.webContents.on('preload-error', (_e, preload, err) => {
    console.error('[GetBox] preload-error:', preload, err);
  });

  // The renderer is the app UI only: links leave for the browser, nothing navigates in place.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && url.startsWith(devUrl)) return;
    event.preventDefault();
    if (isWebUrl(url)) void shell.openExternal(url);
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.webContents.on('did-finish-load', applyAppearance);
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = null; });
}

/** Mica needs Windows 11 22H2+ (build 22621); elsewhere the theme falls back to a painted backdrop. */
function supportsMica(): boolean {
  if (process.platform !== 'win32') return false;
  const build = Number(os.release().split('.')[2]);
  return Number.isFinite(build) && build >= 22621;
}

function applyAppearance(): void {
  if (!mainWindow) return;
  const { uiScale, theme } = getSettings();
  mainWindow.webContents.setZoomFactor(uiScale);
  if (!supportsMica()) return;
  const mica = theme === 'mica';
  mainWindow.setBackgroundColor(mica ? '#00000000' : '#0a1118');
  mainWindow.setBackgroundMaterial(mica ? 'mica' : 'none');
}

function queueUpgrades(items: UpdateInfo[]): void {
  installQueue.addMany(
    items
      .filter((u) => !installQueue.isQueued(u.provider, u.packageId))
      .map((u) => ({
        provider: u.provider,
        packageId: u.packageId,
        name: u.name,
        kind: 'upgrade' as const,
        fromVersion: u.installed,
        toVersion: u.available,
        catalogId: u.catalogId,
      })),
  );
}

function sendToRenderer(channel: string, ...args: unknown[]): void {
  mainWindow?.webContents.send(channel, ...args);
}

function publishMetaProgress(progress: MetaProgress): void {
  sendToRenderer('meta:progress', progress);
  // Starting the next chunk only changes its label. The previous chunk's
  // completion already requested a snapshot with pending states for all apps.
  if (progress.current) return;
  invalidateCatalog('curated');
  sendToRenderer('catalog:onDirty');
}

let installedRevision = 0;

async function refreshInstalledInBackground(): Promise<void> {
  const revision = ++installedRevision;
  const aliases = catalogIdsBySource();
  const allInstalled = new Set<string>();
  await Promise.all(getAllProviders().map(async (provider) => {
    try {
      const items = await provider.listInstalled();
      for (const item of items) {
        allInstalled.add(item);
        const catalogId = aliases.get(`${provider.id}:${item.toLowerCase()}`);
        if (catalogId) allInstalled.add(catalogId);
      }
    } catch {
      // An unavailable manager must not hide other sources' installed apps.
    }
  }));
  if (revision !== installedRevision) return;
  setInstalledSet(allInstalled);
  sendToRenderer('catalog:onDirty');
}

function setupIpc(): void {
  ipcMain.handle('catalog:get', () => {
    try {
      return getCatalog();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[GetBox] catalog:get failed:', message);
      return { apps: [], categories: {}, profiles: [], error: message };
    }
  });

  ipcMain.handle('search:local', (_e, query: string) =>
    getSettings().enabledProviders.includes('catalog') ? localCatalogMatches(query) : [],
  );
  ipcMain.handle('search:query', (_e, query: string) => searchPackages(query));

  ipcMain.handle('meta:enrich', async (_e, items: Array<{ slug: string; wikiTitle?: string; logoSlug?: string }>) => {
    // The renderer only knows the resolved media URL, so pull the icon sources
    // (simpleSlug, explicit iconUrl) straight from the curated catalog.
    const curated = new Map(loadCuratedCatalog().map((entry) => [entry.id, entry]));
    return enrichMeta(
      items.map((item) => {
        const entry = curated.get(item.slug);
        return {
          ...item,
          logoSlug: item.logoSlug ?? entry?.logoSlug,
          simpleSlug: entry?.simpleSlug,
          iconUrl: entry?.iconUrl,
          homepage: entry?.homepage,
          name: entry?.name,
        };
      }),
    );
  });

  ipcMain.handle('meta:prewarm', () => prewarmMeta(publishMetaProgress));

  ipcMain.handle('meta:enrichPackages', (_e, items: PackageMetaRequest[]) => enqueuePackageMeta(items));

  ipcMain.handle('meta:progress', () => getMetaProgress());
  ipcMain.handle('meta:completeness', () => getMetaCompleteness());

  ipcMain.handle('queue:get', () => installQueue.getJobs());

  ipcMain.handle('queue:add', (_e, provider: string, packageId: string, name: string) => {
    installQueue.add(provider, packageId, name);
  });

  ipcMain.handle('queue:addMany', (_e, items: Array<{ provider: string; packageId: string; name: string }>) => {
    installQueue.addMany(items);
  });

  ipcMain.handle('queue:clearDone', () => installQueue.clearDone());
  ipcMain.handle('queue:clearAll', () => installQueue.clearAll());
  ipcMain.handle('queue:retryFailed', () => installQueue.retryFailed());
  ipcMain.handle('queue:cancel', (_e, jobId: string) => installQueue.cancel(jobId));
  ipcMain.handle('queue:dismiss', (_e, jobId: string) => installQueue.dismiss(jobId));
  ipcMain.handle('queue:retryJob', (_e, jobId: string) => installQueue.retryJob(jobId));

  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('selfUpdate:get', () => selfUpdater.getState());
  ipcMain.handle('selfUpdate:check', () => selfUpdater.check(true));
  ipcMain.handle('selfUpdate:restart', () => {
    if (!selfUpdater.apply(true)) return false;
    app.quit();
    return true;
  });
  ipcMain.handle('selfUpdate:onQuit', (_e, on: boolean) => selfUpdater.setApplyOnQuit(Boolean(on)));
  // Opens the release page of a version (or of the pending update); only this repo's releases.
  ipcMain.handle('selfUpdate:openRelease', (_e, version?: string) => {
    const v = typeof version === 'string' && /^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version) ? version : selfUpdater.getState().latest;
    if (v) void shell.openExternal(`https://github.com/IncludeSpecial/GetBox/releases/tag/v${v}`);
  });

  ipcMain.handle('diagnostics:copyReport', async () => {
    clipboard.writeText(await buildReport());
    return true;
  });
  ipcMain.handle('diagnostics:openLogs', () => {
    fs.mkdirSync(logDir(), { recursive: true });
    return shell.openPath(logDir());
  });

  ipcMain.handle('updates:get', () => updates.getState());
  ipcMain.handle('updates:check', () => updates.check());
  ipcMain.handle('updates:clearHistory', () => updates.clearHistory());
  // The renderer names packages; versions come from our own state, never from IPC.
  ipcMain.handle('updates:upgrade', (_e, keys: Array<{ provider: string; packageId: string }>) => {
    const items = updates.getState().items.filter((u) =>
      keys.some((k) => k.provider === u.provider && k.packageId === u.packageId),
    );
    queueUpgrades(items);
    return items.length;
  });
  ipcMain.handle('updates:rollback', (_e, historyId: string) => {
    const entry = updates.getState().history.find((h) => h.id === historyId);
    if (!entry || !entry.ok || entry.kind !== 'upgrade' || !entry.from) return false;
    if (installQueue.isQueued(entry.provider, entry.packageId)) return false;
    installQueue.add(entry.provider, entry.packageId, entry.name, {
      kind: 'rollback',
      fromVersion: entry.to,
      toVersion: entry.from,
      catalogId: entry.catalogId,
    });
    return true;
  });

  ipcMain.handle('index:rebuild', () => runIndexBuild());

  ipcMain.handle('providers:status', async () => {
    const providers = getAllProviders();
    return Promise.all(
      providers.map(async (p) => ({
        id: p.id,
        displayName: p.displayName,
        ...(await p.available()),
      })),
    );
  });

  ipcMain.handle('settings:get', () => getSettings());
  ipcMain.handle('window:nativeMica', () => supportsMica());
  ipcMain.handle('settings:update', (_e, partial) => {
    const prev = getSettings();
    const next = updateSettings(partial);
    setCatalogRemoteUrl(next.remoteCatalogUrl);
    if (next.uiScale !== prev.uiScale || next.theme !== prev.theme) applyAppearance();
    if (next.autoCheckUpdates !== prev.autoCheckUpdates) updates.schedule();
    if ((partial.language && partial.language !== prev.language) || partial.enabledProviders) {
      invalidateCatalog('index');
      sendToRenderer('catalog:onDirty');
    }
    return next;
  });

  ipcMain.handle('favorites:toggle', (_e, provider: string, packageId: string) => {
    return toggleFavorite(provider, packageId);
  });

  ipcMain.handle('favorites:is', (_e, provider: string, packageId: string) => {
    return isFavorite(provider, packageId);
  });

  ipcMain.handle('profiles:install', (_e, profileId: string, selected?: string[]) => {
    const en = getSettings().language === 'en';
    const profile = getCatalog().profiles.find((p) => p.id === profileId);
    const items = profile && planProfileInstall(
      profile, selected, findApp, (provider, id) => installQueue.isQueued(provider, id),
    );
    if (!items) return { ok: false, message: en ? 'Invalid bundle selection' : 'Проверьте состав набора' };
    if (!items.length) return { ok: false, message: en ? 'No new apps to install' : 'Нет новых программ для установки' };
    installQueue.addMany(items);
    const label = en ? 'Added to queue' : 'Добавлено в очередь';
    return { ok: true, message: `${label}: ${items.length}` };
  });

  ipcMain.handle('shell:openExternal', (_e, url: string) => {
    if (!isWebUrl(url)) throw new Error(`Blocked external URL: ${String(url).slice(0, 200)}`);
    return shell.openExternal(url);
  });

  ipcMain.handle('bootstrap:status', async () => {
    const state = loadRuntimeState();
    const [scoop, winget, chocolatey] = await Promise.all([
      testScoop(),
      testWinget(),
      testChocolatey(),
    ]);
    return {
      state,
      complete: isBootstrapComplete(),
      running: bootstrapRunning,
      tools: {
        scoop: { status: state.scoop, ok: scoop.ok, version: scoop.version, message: state.messages?.scoop },
        winget: { status: state.winget, ok: winget.ok, version: winget.version, message: state.messages?.winget },
        chocolatey: {
          status: state.chocolatey,
          ok: chocolatey.ok,
          version: chocolatey.version,
          message: state.messages?.chocolatey,
          uacPending: state.chocoUacPending,
        },
      },
    };
  });

  ipcMain.handle('bootstrap:retry', async () => {
    const state = await retryBootstrap((msg) => sendToRenderer('bootstrap:progress', msg));
    sendToRenderer('bootstrap:done', state);
    await refreshAfterBootstrap();
    return state;
  });

  ipcMain.handle('bootstrap:approveChoco', async () => {
    const state = await approveChocolatey((msg) => sendToRenderer('bootstrap:progress', msg));
    sendToRenderer('bootstrap:done', state);
    await refreshAfterBootstrap();
    return state;
  });

  ipcMain.handle('bootstrap:skipChoco', () => {
    const state = skipChocolatey();
    sendToRenderer('bootstrap:done', state);
    return state;
  });

  ipcMain.handle('window:minimize', () => {
    mainWindow?.minimize();
  });

  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });

  ipcMain.handle('window:close', () => {
    mainWindow?.close();
  });

  ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false);
}

app.whenReady().then(async () => {
  if (!singleInstance) return;
  // Drop the default File/Edit/View menu — chrome lives in the custom title bar.
  Menu.setApplicationMenu(null);

  initProviders();
  const settings = getSettings();
  setCatalogRemoteUrl(settings.remoteCatalogUrl);

  warmMetaCacheFromDisk();
  registerMediaProtocol();
  setupIpc();

  onPackageMetaUpdate((updates) => {
    invalidateCatalog('index');
    sendToRenderer('meta:packages', updates);
  });

  installQueue.on('updated', (jobs) => sendToRenderer('queue:updated', jobs));
  installQueue.on('job-finished', (job) => updates.record(job));
  updates.on('changed', (state) => sendToRenderer('updates:changed', state));
  selfUpdater.on('changed', (state) => sendToRenderer('selfUpdate:changed', state));
  app.on('will-quit', () => selfUpdater.onQuit());
  updates.on('auto-install', (items: UpdateInfo[]) => queueUpgrades(items));
  installQueue.on('installed-changed', () => {
    refreshInstalledInBackground();
  });

  createWindow();
  // The smoke run only checks that the app starts and renders; nothing that needs the network.
  if (SMOKE) return;
  updates.schedule(true);
  selfUpdater.schedule(true);

  if (shouldRetryBootstrap()) {
    startBootstrap();
  }

  // Background tasks — don't block first paint
  setImmediate(async () => {
    if (!bootstrapRunning && (process.argv.includes('--index-rebuild') || isIndexEmptyOrSmall())) {
      runIndexBuild();
    }

    if (process.argv.includes('--prewarm-meta')) {
      prewarmMeta(publishMetaProgress)
        .then(() => sendToRenderer('meta:done'))
        .catch((err) => sendToRenderer('toast:error', err instanceof Error ? err.message : String(err)));
    } else {
      maybeAutoPrewarm(publishMetaProgress)
        .then((didPrewarm) => {
          if (didPrewarm) sendToRenderer('meta:done');
        })
        .catch(() => {});
    }

    refreshInstalledInBackground();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
