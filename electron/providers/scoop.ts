import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import { homedir } from 'node:os';
import type {
  InstallOptions,
  InstallResult,
  Package,
  PackageDetails,
  PackageProvider,
  ProviderStatus,
  UpdateInfo,
} from './types.js';
import { getRuntimePaths, testScoop, loadRuntimeState } from '../bootstrap/runtime.js';
import { runCliWithProgress } from './cli-progress.js';
import { cleanQuery, shellCommand } from './shell-args.js';
import { classifyError } from './install-errors.js';
import { parseScoopStatus } from '../updates/parse.js';
import { getAppDataDir } from '../paths.js';
import path from 'node:path';

const execFileAsync = promisify(execFile);

const INSTALLED_CACHE_TTL = 20 * 60 * 1000;
let installedCache: { data: Set<string>; at: number } | null = null;

function getScoopExe(): string | null {
  const shim = getRuntimePaths().scoopShim;
  if (fs.existsSync(shim)) return shim;
  return null;
}

async function resolveScoopExe(): Promise<{ exe: string; env?: Record<string, string> } | null> {
  const bundled = getScoopExe();
  const paths = getRuntimePaths();
  const bundledEnv = { SCOOP: paths.scoop, SCOOP_GLOBAL: paths.scoopGlobal };
  if (bundled) return { exe: bundled, env: bundledEnv };

  const check = await testScoop();
  if (check.ok) return { exe: 'scoop' };

  return null;
}

async function runScoop(args: string[], timeout = 60000): Promise<string> {
  const resolved = await resolveScoopExe();
  if (!resolved) throw new Error('Scoop runtime not ready');
  const { stdout } = await execFileAsync(shellCommand(resolved.exe, args), [], {
    timeout,
    windowsHide: true,
    shell: true,
    env: { ...process.env, ...resolved.env },
  });
  return stdout;
}

function installedCachePath(): string {
  return path.join(getAppDataDir(), 'installed-scoop.json');
}

const MANIFEST_INDEX_TTL = 60 * 60 * 1000;
const MANIFEST_BATCH_SIZE = 8;
const MAX_MANIFEST_BYTES = 512 * 1024;
interface ManifestFile {
  id: string;
  bucket: string;
  path: string;
  metadata?: Promise<(PackageDetails & { version: string }) | undefined>;
}

let manifestIndex: { files: Promise<Map<string, ManifestFile>>; at: number } | null = null;

async function directoryEntries(dir: string): Promise<fs.Dirent[]> {
  try {
    return await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** Match the active Scoop installation. Another installation's buckets may not be usable. */
async function scanManifests(): Promise<Map<string, ManifestFile>> {
  const files = new Map<string, ManifestFile>();
  const status = await testScoop();
  if (!status.ok) return files;
  const root = status.bundled === false
    ? process.env.SCOOP || path.join(process.env.USERPROFILE || homedir(), 'scoop')
    : getRuntimePaths().scoop;
  const bucketsDir = path.join(root, 'buckets');
  const buckets = (await directoryEntries(bucketsDir))
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort((a, b) => Number(b === 'main') - Number(a === 'main') || a.localeCompare(b, 'en'));

  for (const bucket of buckets) {
    const base = path.join(bucketsDir, bucket);
    const top = await directoryEntries(base);
    // Modern buckets keep manifests below bucket/, legacy ones at the root.
    const nested = top.find((entry) => entry.name.toLowerCase() === 'bucket');
    if (nested && !nested.isDirectory()) continue;
    const dirs = [nested ? path.join(base, nested.name) : base];
    for (const dir of dirs) {
      const entries = dir === base ? top : await directoryEntries(dir);
      for (const entry of entries) {
        if (entry.name.startsWith('.') || /^(deprecated|node_modules|package(-lock)?\.json)$/i.test(entry.name)) continue;
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          dirs.push(file);
        } else if (entry.isFile() && /^[a-z0-9_][a-z0-9_.+-]*\.json$/i.test(entry.name)) {
          // Keep the bare ID used by search, favorites, and the installer.
          const id = entry.name.slice(0, -5);
          const key = id.toLowerCase();
          if (!files.has(key)) files.set(key, { id, bucket, path: file });
        }
      }
    }
  }
  return files;
}

function getManifests(rebuild = false): Promise<Map<string, ManifestFile>> {
  if (rebuild || !manifestIndex || Date.now() - manifestIndex.at >= MANIFEST_INDEX_TTL) {
    manifestIndex = { files: scanManifests(), at: Date.now() };
  }
  return manifestIndex.files;
}

async function parseManifest(file: string): Promise<(PackageDetails & { version: string }) | undefined> {
  try {
    const info = await fs.promises.lstat(file);
    if (!info.isFile() || info.size > MAX_MANIFEST_BYTES) return undefined;
    const text = await fs.promises.readFile(file, 'utf8');
    const raw = JSON.parse(text.replace(/^\uFEFF/, '')) as Record<string, unknown>;
    if (typeof raw?.version !== 'string' || !raw.version.trim() || raw.version.length > 128) return undefined;
    // Repository configuration can carry a version too, particularly in flat buckets.
    if (!raw.homepage && !raw.description && !raw.url && !raw.architecture && !raw.installer && !raw.depends) return undefined;
    const description = Array.isArray(raw.description)
      ? raw.description.filter((value) => typeof value === 'string').join(' ')
      : raw.description;
    return {
      version: raw.version.trim(),
      description: typeof description === 'string' ? description.trim().slice(0, 600) : undefined,
      homepage: typeof raw.homepage === 'string' ? raw.homepage.trim() : undefined,
    };
  } catch {
    return undefined;
  }
}

function metadata(file: ManifestFile) {
  return file.metadata ??= parseManifest(file.path);
}

function loadInstalledFromDisk(): Set<string> | null {
  try {
    const p = installedCachePath();
    if (!fs.existsSync(p)) return null;
    const raw = JSON.parse(fs.readFileSync(p, 'utf-8')) as { items: string[]; at: number };
    if (Date.now() - raw.at > INSTALLED_CACHE_TTL) return null;
    return new Set(raw.items);
  } catch {
    return null;
  }
}

function saveInstalledToDisk(items: Set<string>): void {
  fs.mkdirSync(getAppDataDir(), { recursive: true });
  fs.writeFileSync(
    installedCachePath(),
    JSON.stringify({ items: [...items], at: Date.now() }),
  );
}

export class ScoopProvider implements PackageProvider {
  id = 'scoop';
  displayName = 'Scoop';

  async available(): Promise<ProviderStatus> {
    const check = await testScoop();
    if (check.ok) {
      const suffix = check.bundled === false ? ' (системный)' : '';
      return { ok: true, version: check.version ? `${check.version}${suffix}` : undefined };
    }
    const state = loadRuntimeState();
    if (state.scoop === 'pending') {
      return { ok: false, message: 'Scoop настраивается…' };
    }
    return {
      ok: false,
      message: state.messages?.scoop ?? 'Не удалось установить Scoop. Нажмите «Повторить настройку».',
    };
  }

  async search(query: string): Promise<Package[]> {
    if (!(await this.available()).ok) return [];
    try {
      const q = cleanQuery(query);
      if (!q) return [];
      const out = await runScoop(['search', q], 30000);
      return this.parseSearchOutput(out);
    } catch {
      return [];
    }
  }

  parseSearchOutput(out: string): Package[] {
    const lines = out.split('\n').filter((l) => l.trim());
    const results: Package[] = [];
    let headerPassed = false;
    for (const line of lines) {
      if (line.includes('Name') && line.includes('Version')) {
        headerPassed = true;
        continue;
      }
      if (!headerPassed || line.startsWith('-') || line.startsWith('Results')) continue;
      const parts = line.trim().split(/\s+/);
      if (parts.length < 2) continue;
      results.push({
        id: parts[0],
        provider: this.id,
        name: parts[0],
        version: parts[1],
        sourceUrl: parts[parts.length - 1] || 'main',
      });
    }
    return results;
  }

  async listAll(): Promise<Package[]> {
    const files = [...(await getManifests(true)).values()];
    const packages: Package[] = [];
    for (let i = 0; i < files.length; i += MANIFEST_BATCH_SIZE) {
      const batch = files.slice(i, i + MANIFEST_BATCH_SIZE);
      const details = await Promise.all(batch.map(metadata));
      for (const [j, { id, bucket }] of batch.entries()) {
        const manifest = details[j];
        if (!manifest) continue;
        packages.push({
          id, name: id, provider: this.id, sourceUrl: bucket,
          version: manifest.version, description: manifest.description,
        });
      }
    }
    return packages;
  }

  async describe(packageId: string): Promise<PackageDetails | undefined> {
    const file = (await getManifests()).get(packageId.split('/').pop()!.toLowerCase());
    if (!file) return undefined;
    const details = await metadata(file);
    if (!details?.description && !details?.homepage) return undefined;
    return { description: details.description, homepage: details.homepage };
  }

  async install(packageId: string, opts: InstallOptions): Promise<InstallResult> {
    const args = ['install', packageId];
    if (opts.quiet) args.push('-g');
    return this.run(packageId, args, opts);
  }

  async upgrade(packageId: string, opts: InstallOptions): Promise<InstallResult> {
    return this.run(packageId, ['update', packageId], opts);
  }

  /** Scoop keeps earlier versions on disk until `scoop cleanup`, so a reset switches back offline. */
  async installVersion(packageId: string, version: string, opts: InstallOptions): Promise<InstallResult> {
    return this.run(packageId, ['reset', `${packageId}@${version}`], opts);
  }

  async listUpgrades(): Promise<UpdateInfo[]> {
    if (!(await this.available()).ok) return [];
    const out = await runScoop(['status'], 120000);
    return parseScoopStatus(out).map((u) => ({ ...u, provider: this.id }));
  }

  private async run(packageId: string, args: string[], opts: InstallOptions): Promise<InstallResult> {
    try {
      const resolved = await resolveScoopExe();
      if (!resolved) throw new Error('Scoop runtime not ready');
      const { code, output } = await runCliWithProgress(resolved.exe, args, {
        timeout: 300000,
        env: resolved.env,
        onProgress: opts.onProgress,
        signal: opts.signal,
      });
      installedCache = null;
      if (code !== 0) {
        return { ok: false, errorCode: 'installer', message: `Ошибка установки ${packageId}`, detail: output.slice(-500) };
      }
      return { ok: true, message: `Установлено: ${packageId}`, detail: output.slice(-500) };
    } catch (err) {
      const c = classifyError(err);
      return { ok: false, errorCode: c.code, message: c.code === 'cancelled' ? 'Установка отменена' : `Ошибка установки ${packageId}`, detail: c.detail || c.message };
    }
  }

  async listInstalled(): Promise<Set<string>> {
    if (installedCache && Date.now() - installedCache.at < INSTALLED_CACHE_TTL) {
      return installedCache.data;
    }
    const disk = loadInstalledFromDisk();
    if (disk) {
      installedCache = { data: disk, at: Date.now() };
      return disk;
    }
    if (!(await this.available()).ok) return new Set();
    try {
      const out = await runScoop(['list'], 30000);
      const items = new Set<string>();
      let headerPassed = false;
      for (const line of out.split('\n')) {
        if (line.includes('Name') && line.includes('Version')) {
          headerPassed = true;
          continue;
        }
        if (!headerPassed || line.startsWith('-')) continue;
        const name = line.trim().split(/\s+/)[0];
        if (name) items.add(name);
      }
      installedCache = { data: items, at: Date.now() };
      saveInstalledToDisk(items);
      return items;
    } catch {
      return disk ?? new Set();
    }
  }
}

export function peekScoopInstalledCache(): Set<string> {
  if (installedCache) return installedCache.data;
  return loadInstalledFromDisk() ?? new Set();
}
