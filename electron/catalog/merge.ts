import fs from 'node:fs';
import path from 'node:path';
import type { MergedApp, PickEntry, ProfileEntry, RelatedData } from '../providers/types.js';
import { createInstalledMatcher, packageKey } from '../providers/types.js';
import { loadCuratedCatalog, peekCatalogInstalledCache, versionOf } from '../providers/catalog.js';
import { peekScoopInstalledCache } from '../providers/scoop.js';
import { loadIndexFromDisk } from '../index-builder.js';
import { getDataDir } from '../paths.js';
import { getSettings } from '../store/settings.js';
import { getFavorites } from '../store/favorites.js';
import { getMetaFromMemory, getDescriptionForLang, appNeedsMetaEnrich, isMetaPendingForSlug, isPrewarmRunning, type MetaLang } from '../enrich/meta-cache.js';
import { resolveBrandColor } from '../enrich/icons.js';
import { packageBrandColor } from '../enrich/icon-index.js';
import { packageMetaSlug } from '../enrich/package-meta.js';

function resolveLang(): MetaLang {
  return getSettings().language === 'en' ? 'en' : 'ru';
}

function resolveMeta(slug: string, logoSlug?: string) {
  return getMetaFromMemory(slug) ?? (logoSlug ? getMetaFromMemory(logoSlug) : undefined);
}

function resolveAppDescription(
  meta: ReturnType<typeof getMetaFromMemory>,
  lang: MetaLang,
  fallback?: string,
  overlay?: string,
): string | undefined {
  const base = overlay?.trim() || fallback?.trim();
  const resolved = getDescriptionForLang(meta, lang, base);
  return resolved?.trim() || base;
}

function isCuratedMetaPending(
  entry: { id: string; logoSlug?: string; wikiTitle?: string; description?: string; provider: string },
  _meta: ReturnType<typeof getMetaFromMemory>,
  _lang: MetaLang,
): boolean {
  if (entry.provider !== 'catalog') return false;
  if (isMetaPendingForSlug(entry.id) || (entry.logoSlug && isMetaPendingForSlug(entry.logoSlug))) return true;
  if (isPrewarmRunning() && appNeedsMetaEnrich(entry)) return true;
  return false;
}

type InvalidateReason = 'favorites' | 'index' | 'installed' | 'curated';

interface Catalog {
  apps: MergedApp[];
  categories: Record<string, string>;
  profiles: ProfileEntry[];
  related: RelatedData;
}

let cache: Catalog | null = null;
let curatedDirty = false;
let installedSetLive: Set<string> = new Set();

export function invalidateCatalog(reason: InvalidateReason): void {
  if (reason === 'curated') curatedDirty = true;
  else cache = null;
}

export function setInstalledSet(installed: Set<string>): void {
  installedSetLive = installed;
  invalidateCatalog('installed');
}

export function peekInstalledSet(): Set<string> {
  if (installedSetLive.size > 0) return installedSetLive;
  const scoop = peekScoopInstalledCache();
  const catalog = peekCatalogInstalledCache();
  return new Set([...scoop, ...catalog]);
}

interface LocalizedPick {
  why: string;
  tag: string;
  descriptionOverlay?: string;
}

function localizePick(pick: PickEntry | undefined, lang: MetaLang): LocalizedPick | undefined {
  if (!pick) return undefined;
  if (lang !== 'en') return pick;
  return {
    why: pick.whyEn ?? pick.why,
    tag: pick.tagEn ?? pick.tag,
    descriptionOverlay: pick.descriptionOverlayEn ?? pick.descriptionOverlay,
  };
}

function loadPicks(): PickEntry[] {
  try {
    return JSON.parse(fs.readFileSync(path.join(getDataDir(), 'picks.json'), 'utf-8')) as PickEntry[];
  } catch {
    return [];
  }
}

function loadProfiles(): ProfileEntry[] {
  try {
    return JSON.parse(fs.readFileSync(path.join(getDataDir(), 'profiles.json'), 'utf-8')) as ProfileEntry[];
  } catch {
    return [];
  }
}

const EMPTY_RELATED: RelatedData = { stacks: [], alternatives: [] };

function loadRelated(): RelatedData {
  try {
    return JSON.parse(fs.readFileSync(path.join(getDataDir(), 'related.json'), 'utf-8')) as RelatedData;
  } catch {
    return EMPTY_RELATED;
  }
}

function loadCategories(): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(path.join(getDataDir(), 'categories.json'), 'utf-8')) as Record<string, string>;
  } catch {
    return {};
  }
}

function mergeApps(previous?: MergedApp[]): MergedApp[] {
  const lang = resolveLang();
  const curated = loadCuratedCatalog();
  const favorites = getFavorites();
  const isInstalled = createInstalledMatcher(peekInstalledSet());
  const picks = loadPicks();
  const pickMap = new Map(picks.map((p) => [p.packageRef, p]));

  const appsMap = new Map<string, MergedApp>();

  for (const entry of curated) {
    const key = packageKey(entry.provider, entry.packageId);
    const pick = localizePick(pickMap.get(key), lang);
    const meta = resolveMeta(entry.id, entry.logoSlug);
    // Keep the bundled text and its translation in sync, even with an older
    // Wikipedia entry cached on this PC.
    const localized = lang === 'en' ? entry.descriptionEn : entry.description;
    const description = pick?.descriptionOverlay ?? localized;
    appsMap.set(key, {
      id: entry.packageId,
      provider: entry.provider,
      name: entry.name,
      version: versionOf(entry.id),
      description: description ?? entry.description,
      category: entry.category,
      features: lang === 'en' ? entry.featuresEn ?? entry.features : entry.features,
      wikiTitle: entry.wikiTitle,
      logoSlug: entry.logoSlug,
      recommended: entry.recommended,
      curatedId: entry.id,
      isInstalled: isInstalled(entry.packageId, entry.name),
      isFavorite: favorites.has(key),
      enrichedDescription: description ?? resolveAppDescription(meta, lang, entry.description),
      iconUrl: meta?.iconUrl,
      brandColor: resolveBrandColor({ id: entry.id, logoSlug: entry.logoSlug, simpleSlug: entry.simpleSlug, name: entry.name }),
      pickTag: pick?.tag,
      pickWhy: pick?.why,
      metaPending: isCuratedMetaPending(entry, meta, lang),
    });
  }

  // Prewarm only touches the bundled entries. Their keys and order are stable
  // until a full invalidation, so keep the already merged provider rows.
  if (previous) return [...appsMap.values(), ...previous.slice(appsMap.size)];

  const enabled = new Set(getSettings().enabledProviders);
  for (const pkg of loadIndexFromDisk()) {
    if (!enabled.has(pkg.provider)) continue;
    const key = packageKey(pkg.provider, pkg.id);
    if (appsMap.has(key)) continue;
    // Provider packages are enriched under their own slug, resolved on demand.
    const meta = resolveMeta(packageMetaSlug(pkg.provider, pkg.id), pkg.logoSlug);
    appsMap.set(key, {
      ...pkg,
      isInstalled: isInstalled(pkg.id, pkg.name),
      isFavorite: favorites.has(key),
      enrichedDescription: resolveAppDescription(meta, lang, pkg.description),
      iconUrl: meta?.iconUrl,
      brandColor: packageBrandColor(pkg.id, pkg.name),
    });
  }

  return [...appsMap.values()];
}

export function getCatalog(): Catalog {
  if (!cache) {
    cache = {
      apps: mergeApps(),
      categories: loadCategories(),
      profiles: loadProfiles(),
      related: loadRelated(),
    };
  } else if (curatedDirty) {
    cache = { ...cache, apps: mergeApps(cache.apps) };
  }
  curatedDirty = false;
  return cache;
}

export function getAppsByCategory(category: string): MergedApp[] {
  return getCatalog().apps.filter((a) => a.category === category);
}

export function getRecommendedApps(): MergedApp[] {
  const { apps } = getCatalog();
  const picks = loadPicks();
  const pickRefs = new Set(picks.map((p) => p.packageRef));
  return apps.filter((a) => {
    const key = packageKey(a.provider, a.id);
    return pickRefs.has(key) || a.recommended;
  });
}

export function getFavoriteApps(): MergedApp[] {
  return getCatalog().apps.filter((a) => a.isFavorite);
}

export function getInstalledApps(): MergedApp[] {
  return getCatalog().apps.filter((a) => a.isInstalled);
}

export function findApp(provider: string, packageId: string): MergedApp | undefined {
  const key = packageKey(provider, packageId);
  return getCatalog().apps.find((a) => packageKey(a.provider, a.id) === key);
}

