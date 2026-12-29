import fs from 'node:fs';
import type {
  InstallOptions,
  InstallResult,
  Package,
  PackageDetails,
  PackageProvider,
  ProviderStatus,
  UpdateInfo,
} from './types.js';
import { getRuntimePaths, testChocolatey, runCmd } from '../bootstrap/runtime.js';
import { runCliWithProgress } from './cli-progress.js';
import { cleanQuery } from './shell-args.js';
import { classifyError } from './install-errors.js';
import { parseChocoOutdated } from '../updates/parse.js';

const INFO_LABEL = /^\s*(Summary|Description|Software Site|Title)\s*:\s*(.*)$/i;

// --limit-output emits ID|version. Ignore headers, warnings and summaries rather
// than ever exposing those lines to the queue as installable package IDs.
const PACKAGE_ROW = /^([a-z0-9_][a-z0-9_.-]{0,99})\s*\|\s*(\d+(?:\.\d+){0,3}(?:-[a-z0-9.-]+)?(?:\+[a-z0-9.-]+)?)$/i;

function parsePackages(output: string): Package[] {
  const packages = new Map<string, Package>();
  for (const line of output.split('\n')) {
    const match = PACKAGE_ROW.exec(line.trim());
    if (!match) continue;
    const [, id, version] = match;
    const key = id.toLowerCase();
    if (!packages.has(key)) packages.set(key, { provider: 'chocolatey', id, name: id, version });
  }
  return [...packages.values()];
}

/**
 * `choco info` prints an indented block per field. Summary is one line and reads
 * better on a card; the Description block is the fallback when there is none.
 */
export function parseInfoOutput(out: string): PackageDetails | undefined {
  const fields: Record<string, string> = {};
  const lines = out.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const match = INFO_LABEL.exec(lines[i]);
    if (!match) continue;
    const key = match[1].toLowerCase();
    if (fields[key]) continue;
    let value = match[2].trim();
    if (key === 'description') {
      for (let j = i + 1; j < lines.length; j++) {
        if (!lines[j].trim() || INFO_LABEL.test(lines[j])) break;
        value += ' ' + lines[j].trim();
      }
    }
    if (value) fields[key] = value;
  }

  const description = fields.summary || fields.description;
  const homepage = fields['software site'];
  if (!description && !homepage) return undefined;
  return { description: description?.slice(0, 600), homepage };
}

export class ChocolateyProvider implements PackageProvider {
  id = 'chocolatey';
  displayName = 'Chocolatey';

  private chocoExe(): string {
    const bundled = getRuntimePaths().chocolatey;
    if (fs.existsSync(bundled)) return bundled;
    return 'choco';
  }

  async available(): Promise<ProviderStatus> {
    const check = await testChocolatey();
    if (check.ok) return { ok: true, version: check.version };
    return {
      ok: false,
      message: 'Chocolatey не установлен. Разрешите UAC при первом запуске GetBox.',
    };
  }

  async search(query: string): Promise<Package[]> {
    const q = cleanQuery(query);
    if (!q || !(await this.available()).ok) return [];
    try {
      return parsePackages(await runCmd(this.chocoExe(), ['search', q, '--limit-output', '--no-color'], 60000));
    } catch {
      return [];
    }
  }

  async listAll(): Promise<Package[]> {
    const status = await this.available();
    if (!status.ok) return [];
    // Chocolatey 2.7 rejects a page size above 100. Request pages in
    // order, with a total time limit, so a slow feed cannot stall startup.
    const [major, minor] = (status.version ?? '').replace(/^v/i, '').split('.').map(Number);
    const order = major > 2 || (major === 2 && minor >= 5) ? '--order-by=Popularity' : '--order-by-popularity';
    const pageSize = 100;
    const maxResults = 1000;
    const deadline = Date.now() + 90000;
    const packages = new Map<string, Package>();
    for (let page = 0; page < maxResults / pageSize; page++) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const before = packages.size;
      const output = await runCmd(this.chocoExe(), [
        'search', `--page=${page}`, `--page-size=${pageSize}`, order, '--limit-output', '--no-color',
      ], remaining);
      const rows = parsePackages(output);
      for (const row of rows) {
        const key = row.id.toLowerCase();
        if (!packages.has(key)) packages.set(key, row);
        if (packages.size >= maxResults) break;
      }
      // Some private feeds ignore --page or return fewer than 100 entries.
      if (packages.size === before || packages.size >= maxResults || rows.length < pageSize) break;
    }
    return [...packages.values()];
  }

  async describe(packageId: string): Promise<PackageDetails | undefined> {
    if (!(await this.available()).ok) return undefined;
    try {
      return parseInfoOutput(await runCmd(this.chocoExe(), ['info', packageId], 45000));
    } catch {
      return undefined;
    }
  }

  async install(packageId: string, opts: InstallOptions): Promise<InstallResult> {
    const args = ['install', packageId, '-y'];
    if (opts.quiet) args.push('--force');
    return this.run(packageId, args, opts);
  }

  async upgrade(packageId: string, opts: InstallOptions): Promise<InstallResult> {
    return this.run(packageId, ['upgrade', packageId, '-y'], opts);
  }

  async installVersion(packageId: string, version: string, opts: InstallOptions): Promise<InstallResult> {
    return this.run(packageId, ['install', packageId, '--version', version, '--allow-downgrade', '--force', '-y'], opts);
  }

  async listUpgrades(): Promise<UpdateInfo[]> {
    if (!(await this.available()).ok) return [];
    const out = await runCmd(this.chocoExe(), ['outdated', '--limit-output'], 120000);
    return parseChocoOutdated(out).map((u) => ({ ...u, provider: this.id }));
  }

  private async run(packageId: string, args: string[], opts: InstallOptions): Promise<InstallResult> {
    try {
      const { code, output } = await runCliWithProgress(this.chocoExe(), args, {
        timeout: 600000,
        onProgress: opts.onProgress,
        signal: opts.signal,
      });
      if (code !== 0) {
        return { ok: false, errorCode: 'installer', message: `Ошибка choco: ${packageId}`, detail: output.slice(-500) };
      }
      return { ok: true, message: `Установлено: ${packageId}`, detail: output.slice(-500) };
    } catch (err) {
      const c = classifyError(err);
      return { ok: false, errorCode: c.code, message: c.code === 'cancelled' ? 'Установка отменена' : `Ошибка choco: ${packageId}`, detail: c.detail || c.message };
    }
  }

  async listInstalled(): Promise<Set<string>> {
    const status = await this.available();
    if (!status.ok) return new Set();
    try {
      // From 2.0 onward list is local-only and the old switch was removed.
      const legacy = /^v?[01]\./i.test(status.version ?? '');
      const args = ['list', ...(legacy ? ['--local-only'] : []), '--limit-output', '--no-color'];
      const out = await runCmd(this.chocoExe(), args, 60000);
      return new Set(parsePackages(out).map(({ id }) => id));
    } catch {
      return new Set();
    }
  }
}
